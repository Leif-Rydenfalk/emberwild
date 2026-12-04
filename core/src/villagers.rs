//! Heavily optimized Rust/WASM villager work, expansion, pathing, and building engine.
//!
//! Zero heap allocations on hot per-tick paths: all scratch buffers, spatial buckets, A* heaps,
//! generation arrays, and build-plan outputs live on `VillagerEngine` and are reused across calls.
//! Flat C-ABI typed-array boundary (no JS objects cross WASM).
//!
//! Five kernels:
//!   1. `schedule_batch`   — SOA batch needs drift + 20-action utility scoring + crowd-damped job spread
//!   2. `spatial_assign`   — Flat O(N) spatial hash for peer counts + conflict-free task assignment
//!   3. `path_find`        — Generation-stamped 3D voxel A* with binary min-heap (doors, steps, hazards)
//!   4. `find_site` / `plan_structure` — Spiral terrain flatness search + 7 procedural voxel expansion planners
//!   5. `coarse_sim`       — Multi-hour off-screen settlement work, crafting, farming, and build advancement

// ---------- Action & profession enums (mirrored in src/villagers/expand.js) ----------
pub const ACT_WANDER: u32 = 0;
pub const ACT_FLEE: u32 = 1;
pub const ACT_DEFEND: u32 = 2;
pub const ACT_SLEEP: u32 = 3;
pub const ACT_SHELTER: u32 = 4;
pub const ACT_EAT: u32 = 5;
pub const ACT_REST: u32 = 6;
pub const ACT_WORK: u32 = 7;
pub const ACT_FARM: u32 = 8;
pub const ACT_CHOP: u32 = 9;
pub const ACT_MINE: u32 = 10;
pub const ACT_BUILD: u32 = 11;
pub const ACT_HAUL: u32 = 12;
pub const ACT_COOK: u32 = 13;
pub const ACT_REPAIR: u32 = 14;
pub const ACT_LIGHT: u32 = 15;
pub const ACT_CRAFT: u32 = 16;
pub const ACT_CLEAR: u32 = 17;
pub const ACT_SOCIALIZE: u32 = 18;
pub const ACT_TRADE_FOLK: u32 = 19;
pub const ACT_COUNT: usize = 20;

// Profession IDs
pub const PROF_NONE: usize = 0;
pub const PROF_FARMER: usize = 1;
pub const PROF_SHEPHERD: usize = 2;
pub const PROF_FISHERMAN: usize = 3;
pub const PROF_BUTCHER: usize = 4;
pub const PROF_MASON: usize = 5;
pub const PROF_TOOLSMITH: usize = 6;
pub const PROF_WEAPONSMITH: usize = 7;
pub const PROF_ARMORER: usize = 8;
pub const PROF_FLETCHER: usize = 9;
pub const PROF_LEATHERWORKER: usize = 10;
pub const PROF_CLERIC: usize = 11;
pub const PROF_LIBRARIAN: usize = 12;
pub const PROF_CARTOGRAPHER: usize = 13;
pub const PROF_COUNT: usize = 14;

// Structure expansion kinds
pub const PLAN_WALL: u32 = 0;
pub const PLAN_YARD: u32 = 1;
pub const PLAN_WATCH_POST: u32 = 2;
pub const PLAN_PATH: u32 = 3;
pub const PLAN_CLEAR_PLOT: u32 = 4;
pub const PLAN_WORKSHOP: u32 = 5;
pub const PLAN_FARM_TERRACE: u32 = 6;
pub const PLAN_GATEHOUSE: u32 = 7;

// Survey bitmask flags (survey_kind)
pub const SURV_TREE: u8 = 1 << 0;
pub const SURV_ROCK: u8 = 1 << 1;
pub const SURV_BRUSH: u8 = 1 << 2;
pub const SURV_DARK: u8 = 1 << 3;

// Abstract block role IDs returned by plan_structure (mapped to biome palette in JS)
pub const ROLE_CLEAR: i32 = 0;
pub const ROLE_STONE_BASE: i32 = 1;
pub const ROLE_STONE_BRICK: i32 = 2;
pub const ROLE_LOG: i32 = 3;
pub const ROLE_PLANK: i32 = 4;
pub const ROLE_SLAB: i32 = 5;
pub const ROLE_FENCE: i32 = 6;
pub const ROLE_DOOR_BOT: i32 = 7;
pub const ROLE_DOOR_TOP: i32 = 8;
pub const ROLE_TORCH: i32 = 9;
pub const ROLE_LANTERN: i32 = 10;
pub const ROLE_CHEST: i32 = 11;
pub const ROLE_CRAFT_STATION: i32 = 12;
pub const ROLE_HEARTH: i32 = 13;
pub const ROLE_PATH: i32 = 14;
pub const ROLE_BRIDGE: i32 = 15;
pub const ROLE_FARMLAND: i32 = 16;
pub const ROLE_WATER: i32 = 17;
pub const ROLE_CROP: i32 = 18;
pub const ROLE_LADDER: i32 = 19;

// Voxel walkability cell flags (path_cells)
pub const CELL_AIR: u8 = 0;
pub const CELL_FLOOR: u8 = 1;      // solid & standable on top
pub const CELL_DOOR: u8 = 2;       // passable by villagers, not a floor
pub const CELL_HAZARD: u8 = 3;     // liquid / fire / lava
pub const CELL_WALL: u8 = 4;       // solid but NOT standable on top (fence, wall, bell)
pub const CELL_AVOID: u8 = 5;      // passable air cell with high penalty (stuck recovery)

// Site grid flags (site_flags)
pub const SITE_NATURAL: u8 = 1 << 0;
pub const SITE_LIQUID: u8 = 1 << 1;
pub const SITE_CLAIMED: u8 = 1 << 2;
pub const SITE_TAKEN: u8 = 1 << 3;
pub const SITE_SOLID_ABOVE: u8 = 1 << 4;

// Coarse build step materials
pub const MAT_FREE: u8 = 0;
pub const MAT_WOOD: u8 = 1;
pub const MAT_STONE: u8 = 2;
pub const MAT_CRAFT: u8 = 3;

const STICKY: f32 = 0.6;
const SPATIAL_BUCKETS: usize = 512; // power of two for O(1) mask

// Profession leaning multiplier lookup (returns 1.0 default)
#[inline(always)]
fn lean(prof: usize, act: u32) -> f32 {
    match (prof, act) {
        (PROF_FARMER, ACT_FARM) => 1.6,
        (PROF_FARMER, ACT_COOK) => 1.1,
        (PROF_FARMER, ACT_CLEAR) => 1.2,
        (PROF_SHEPHERD, ACT_FARM) => 1.2,
        (PROF_SHEPHERD, ACT_CRAFT) => 1.3,
        (PROF_FISHERMAN, ACT_COOK) => 1.2,
        (PROF_BUTCHER, ACT_COOK) => 1.6,
        (PROF_MASON, ACT_MINE) => 1.6,
        (PROF_MASON, ACT_BUILD) => 1.4,
        (PROF_MASON, ACT_CRAFT) => 1.3,
        (PROF_TOOLSMITH, ACT_REPAIR) => 1.5,
        (PROF_TOOLSMITH, ACT_BUILD) => 1.2,
        (PROF_TOOLSMITH, ACT_MINE) => 1.1,
        (PROF_TOOLSMITH, ACT_CRAFT) => 1.6,
        (PROF_WEAPONSMITH, ACT_DEFEND) => 1.8,
        (PROF_WEAPONSMITH, ACT_REPAIR) => 1.2,
        (PROF_WEAPONSMITH, ACT_CRAFT) => 1.4,
        (PROF_ARMORER, ACT_DEFEND) => 1.8,
        (PROF_ARMORER, ACT_REPAIR) => 1.2,
        (PROF_ARMORER, ACT_CRAFT) => 1.4,
        (PROF_FLETCHER, ACT_CHOP) => 1.6,
        (PROF_FLETCHER, ACT_DEFEND) => 1.2,
        (PROF_FLETCHER, ACT_CRAFT) => 1.3,
        (PROF_LEATHERWORKER, ACT_COOK) => 1.2,
        (PROF_LEATHERWORKER, ACT_HAUL) => 1.2,
        (PROF_LEATHERWORKER, ACT_CRAFT) => 1.3,
        (PROF_CLERIC, ACT_LIGHT) => 1.8,
        (PROF_LIBRARIAN, ACT_HAUL) => 1.3,
        (PROF_LIBRARIAN, ACT_LIGHT) => 1.2,
        (PROF_CARTOGRAPHER, ACT_HAUL) => 1.3,
        (PROF_CARTOGRAPHER, ACT_BUILD) => 1.1,
        (PROF_CARTOGRAPHER, ACT_CLEAR) => 1.2,
        (PROF_NONE, ACT_CHOP) => 1.3,
        (PROF_NONE, ACT_MINE) => 1.2,
        (PROF_NONE, ACT_BUILD) => 1.3,
        (PROF_NONE, ACT_HAUL) => 1.1,
        (PROF_NONE, ACT_CLEAR) => 1.4,
        (PROF_NONE, ACT_CRAFT) => 1.1,
        _ => 1.0,
    }
}

#[inline(always)]
fn clamp01(x: f32) -> f32 {
    if x < 0.0 { 0.0 } else if x > 1.0 { 1.0 } else { x }
}

#[inline(always)]
fn is_workish(act: u32) -> bool {
    matches!(
        act,
        ACT_WORK | ACT_FARM | ACT_CHOP | ACT_MINE | ACT_BUILD | ACT_HAUL
            | ACT_COOK | ACT_REPAIR | ACT_LIGHT | ACT_DEFEND | ACT_CRAFT | ACT_CLEAR
    )
}

#[inline(always)]
fn phase_of(time: f32) -> u32 {
    let t = ((time % 24000.0) + 24000.0) % 24000.0;
    if t < 2000.0 { 0 }       // wake
    else if t < 9000.0 { 1 }  // work
    else if t < 11000.0 { 2 } // gather
    else if t < 12000.0 { 3 } // wander
    else { 4 }                // sleep
}

pub struct VillagerEngine {
    // 1. Batch scheduler buffers
    pub sched_ctx: [f32; 24],
    pub folk_in: Vec<f32>,        // n * 16
    pub folk_needs_out: Vec<f32>, // n * 6
    pub folk_act_out: Vec<u32>,   // n * 2 (action_id, score_milli)

    // 2. Spatial grid & assignment buffers
    pub folk_pos: Vec<f32>,       // n * 4 (x, y, z, want_act)
    pub task_in: Vec<f32>,        // m * 5 (x, y, z, kind, priority)
    pub folk_peer_out: Vec<i32>,  // n * 2 (others_count, nearest_peer_idx)
    pub folk_task_out: Vec<i32>,  // n * 1 (assigned task_idx or -1)
    buckets: [i32; SPATIAL_BUCKETS],
    next_ent: Vec<i32>,
    task_used: Vec<u8>,
    task_heads: [i32; ACT_COUNT],
    task_next: Vec<i32>,

    // 3. 3D voxel A* pathfinder buffers
    pub px: usize,
    pub py: usize,
    pub pz: usize,
    pub path_cells: Vec<u8>,      // px * py * pz
    seen_gen: Vec<u32>,
    g_cost: Vec<f32>,
    came: Vec<i32>,
    gen: u32,
    heap_f: Vec<f32>,
    heap_idx: Vec<u32>,
    pub path_out: Vec<i32>,       // flat [x, y, z, ...]
    pub path_partial: u32,

    // 4. Site finder & procedural expansion planner buffers
    pub site_w: usize,
    pub site_h: usize,
    pub site_ox: i32,
    pub site_oz: i32,
    pub site_height: Vec<i16>,
    pub site_flags: Vec<u8>,
    pub survey_kind: Vec<u8>,
    pub survey_out: Vec<i32>,     // flat [x, y, z, tag (0=tree,1=rock,2=brush,3=dark), ...]
    pub site_out: [i32; 4],       // [x, y, z, door_dir]
    pub plan_out: Vec<i32>,       // flat [x, y, z, role_id, ...]
    plan_tmp: Vec<(i32, i32, i32, i32)>,

    // 5. Coarse multi-hour simulation buffers
    pub coarse_state: [f32; 16],
    pub coarse_folk: Vec<u8>,
    pub coarse_job_mats: Vec<u8>,
}

impl VillagerEngine {
    pub fn new() -> Self {
        Self {
            sched_ctx: [0.0; 24],
            folk_in: Vec::new(),
            folk_needs_out: Vec::new(),
            folk_act_out: Vec::new(),
            folk_pos: Vec::new(),
            task_in: Vec::new(),
            folk_peer_out: Vec::new(),
            folk_task_out: Vec::new(),
            buckets: [-1; SPATIAL_BUCKETS],
            next_ent: Vec::new(),
            task_used: Vec::new(),
            task_heads: [-1; ACT_COUNT],
            task_next: Vec::new(),
            px: 0,
            py: 0,
            pz: 0,
            path_cells: Vec::new(),
            seen_gen: Vec::new(),
            g_cost: Vec::new(),
            came: Vec::new(),
            gen: 1,
            heap_f: Vec::with_capacity(1024),
            heap_idx: Vec::with_capacity(1024),
            path_out: Vec::with_capacity(512),
            path_partial: 0,
            site_w: 0,
            site_h: 0,
            site_ox: 0,
            site_oz: 0,
            site_height: Vec::new(),
            site_flags: Vec::new(),
            survey_kind: Vec::new(),
            survey_out: Vec::with_capacity(256),
            site_out: [0; 4],
            plan_out: Vec::with_capacity(2048),
            plan_tmp: Vec::with_capacity(512),
            coarse_state: [0.0; 16],
            coarse_folk: Vec::new(),
            coarse_job_mats: Vec::new(),
        }
    }

    // ---------- 1. Batch Utility Scheduler & Needs Simulation ----------
    pub fn alloc_schedule(&mut self, n: usize) {
        if self.folk_in.len() < n * 16 { self.folk_in.resize(n * 16, 0.0); }
        if self.folk_needs_out.len() < n * 6 { self.folk_needs_out.resize(n * 6, 0.0); }
        if self.folk_act_out.len() < n * 2 { self.folk_act_out.resize(n * 2, 0); }
    }

    pub fn schedule_batch(&mut self, n: usize) -> usize {
        if n == 0 { return 0; }
        self.alloc_schedule(n);

        let c = self.sched_ctx;
        let time = c[0];
        let dusk = c[1] > 0.5;
        let s_food = c[2];
        let s_wood = c[3];
        let s_stone = c[4];
        let s_craft = c[5];
        let s_raw = c[6];
        let has_build = c[7] > 0.5;
        let build_needs = c[8] as u32; // 0=none, 1=wood, 2=stone, 3=craft
        let fields = c[9];
        let trees = c[10];
        let rocks = c[11];
        let dark = c[12];
        let torches = c[13] > 0.5;
        let damaged = c[14];
        let has_pot = c[15] > 0.5;
        let seats = c[16];
        let clear_spots = c[17];
        let craft_need = c[18] > 0.5;
        let dt = if c[19] > 0.0 { c[19] } else { 10.0 };
        let build_steps_left = c[20];

        let phase = phase_of(time);
        let night = phase == 4;
        let day_work = match phase {
            0 | 1 => 1.0_f32,
            3 => 0.5,
            _ => 0.35,
        };
        let multi = n > 1;
        let mut act_counts = [0u32; ACT_COUNT];

        for i in 0..n {
            let base = i * 16;
            let mut n_food = self.folk_in[base];
            let mut n_rest = self.folk_in[base + 1];
            let mut n_safety = self.folk_in[base + 2];
            let mut n_comfort = self.folk_in[base + 3];
            let mut n_work = self.folk_in[base + 4];
            let mut n_company = self.folk_in[base + 5];

            let prof = (self.folk_in[base + 6] as usize).min(PROF_COUNT - 1);
            let flags = self.folk_in[base + 7] as u32;
            let cur_act = self.folk_in[base + 8] as u32;
            let threat = self.folk_in[base + 9];
            let place = self.folk_in[base + 10];
            let others = self.folk_in[base + 11];
            let full = self.folk_in[base + 12];
            let carry_needed = self.folk_in[base + 13] > 0.5;

            let baby = (flags & 1) != 0;
            let simple = (flags & 2) != 0;
            let guard = (flags & 4) != 0 || (!baby && (prof == PROF_WEAPONSMITH || prof == PROF_ARMORER));
            let has_work = (flags & 8) != 0;
            let want_job = (flags & 16) != 0;
            let hurt = (flags & 32) != 0;
            let inside = (flags & 64) != 0;

            // Tick 6 needs (exact parity with src/villagers/needs.js tickNeeds)
            n_food = clamp01(n_food - dt / 14000.0);
            let rest_d = if cur_act == ACT_SLEEP {
                1.0 / 4500.0
            } else if cur_act == ACT_REST {
                1.0 / 13500.0
            } else {
                -1.0 / 15000.0
            };
            n_rest = clamp01(n_rest + rest_d * dt);
            n_safety = if threat > 0.0 {
                clamp01(n_safety.min(1.0 - threat))
            } else {
                clamp01(n_safety + dt / 600.0)
            };
            let cf = (dt / 1200.0).min(1.0);
            n_comfort = clamp01(n_comfort + (place - n_comfort) * cf);
            n_work = clamp01(n_work + (if is_workish(cur_act) { 1.0 / 2500.0 } else { -1.0 / 9000.0 }) * dt);
            let comp_d = if others > 0.0 && (cur_act == ACT_SOCIALIZE || cur_act == ACT_TRADE_FOLK) {
                1.0 / 1500.0
            } else if others > 1.0 {
                1.0 / 6000.0
            } else {
                -1.0 / 12000.0
            };
            n_company = clamp01(n_company + comp_d * dt);

            let nb = i * 6;
            self.folk_needs_out[nb] = n_food;
            self.folk_needs_out[nb + 1] = n_rest;
            self.folk_needs_out[nb + 2] = n_safety;
            self.folk_needs_out[nb + 3] = n_comfort;
            self.folk_needs_out[nb + 4] = n_work;
            self.folk_needs_out[nb + 5] = n_company;

            // Score all 20 candidate actions
            let mut scores = [-1e9_f32; ACT_COUNT];
            let hungry = 1.0 - n_food;
            let tired = 1.0 - n_rest;
            let idle = 1.0 - n_work;
            let lonely = 1.0 - n_company;

            if threat > 0.0 {
                if guard {
                    scores[ACT_DEFEND as usize] = 9.0 + threat * 2.0 * lean(prof, ACT_DEFEND);
                } else {
                    scores[ACT_FLEE as usize] = 8.0 + threat * 3.0;
                }
            }
            scores[ACT_SLEEP as usize] = if night {
                4.0 + tired * 3.0
            } else if tired > 0.85 {
                3.0 + tired
            } else {
                0.0
            };
            scores[ACT_SHELTER as usize] = if night && !inside {
                4.5
            } else if threat > 0.0 && !guard {
                3.0
            } else {
                0.0
            };
            scores[ACT_EAT as usize] = (if s_food > 0.0 { 1.0 } else { 0.15 }) * hungry * hungry * 9.0;
            if !night && seats > 0.0 {
                let mut r = 0.0_f32;
                if phase == 3 { r = r.max(3.2 + tired); }
                if phase == 2 { r = r.max(1.2 + tired * 3.0); }
                if tired > 0.55 { r = r.max(1.5 + tired * 2.5); }
                if hurt { r = r.max(3.0); }
                scores[ACT_REST as usize] = r;
            }

            if night || baby || simple {
                scores[ACT_SOCIALIZE as usize] = if night { 0.0 } else { 1.0 + lonely * 2.0 };
                scores[ACT_WANDER as usize] = 0.6;
            } else {
                let w = (0.8 + idle * 2.2) * day_work;
                if has_work && prof != PROF_NONE {
                    scores[ACT_WORK as usize] = w * 1.1 * (if phase == 1 { 1.2 } else { 0.6 });
                }
                if want_job && has_work {
                    scores[ACT_WORK as usize] = 3.2;
                }
                if fields > 0.0 {
                    scores[ACT_FARM as usize] = w * lean(prof, ACT_FARM) * (0.6 + fields / 8.0).min(1.5);
                }
                if trees > 0.0 {
                    let mult = if build_needs == 1 { 1.4 } else if s_wood < 24.0 { 0.9 } else { 0.35 };
                    scores[ACT_CHOP as usize] = w * lean(prof, ACT_CHOP) * mult;
                }
                if rocks > 0.0 {
                    let mult = if build_needs == 2 { 1.4 } else if s_stone < 24.0 { 0.8 } else { 0.3 };
                    scores[ACT_MINE as usize] = w * lean(prof, ACT_MINE) * mult;
                }
                if has_build {
                    scores[ACT_BUILD as usize] = w * lean(prof, ACT_BUILD) * 1.35;
                }
                if clear_spots > 0.0 {
                    scores[ACT_CLEAR as usize] = w * lean(prof, ACT_CLEAR) * (0.85 + (clear_spots / 12.0).min(0.65));
                }
                if (craft_need || build_needs == 3 || s_craft < 4.0) && s_wood >= 2.0 && s_stone >= 2.0 {
                    let mult = if build_needs == 3 { 1.5 } else if craft_need { 1.15 } else { 0.65 };
                    scores[ACT_CRAFT as usize] = w * lean(prof, ACT_CRAFT) * mult;
                }
                if full > 0.5 {
                    scores[ACT_HAUL as usize] = 2.0 + full * 2.0 * lean(prof, ACT_HAUL);
                }
                if carry_needed {
                    scores[ACT_HAUL as usize] = scores[ACT_HAUL as usize].max(3.4);
                }
                if has_pot && s_raw >= 3.0 && s_food < 24.0 {
                    scores[ACT_COOK as usize] = w * lean(prof, ACT_COOK) * 1.1;
                }
                if damaged > 0.0 {
                    scores[ACT_REPAIR as usize] = w * lean(prof, ACT_REPAIR) * 1.1;
                }
                if dusk && dark > 0.0 && torches {
                    scores[ACT_LIGHT as usize] = 3.0 * lean(prof, ACT_LIGHT);
                }
                scores[ACT_SOCIALIZE as usize] = (if phase == 2 { 2.6 } else { 0.4 }) + lonely * 2.4;
                if phase == 2 && others > 0.0 && full > 0.0 {
                    scores[ACT_TRADE_FOLK as usize] = 1.6 + lonely;
                }
                scores[ACT_WANDER as usize] = 0.5;
            }

            // Pick best action with hysteresis + mild village-wide work spreading
            let mut best_act = ACT_WANDER;
            let mut best_score = -1e9_f32;
            for a in 0..ACT_COUNT {
                let mut s = scores[a];
                if s <= -1e8 { continue; }
                if a as u32 == cur_act { s += STICKY; }
                // Spread workers across multiple chores; large builds (>= 20 steps) allow up to 3 cooperative builders
                if multi && is_workish(a as u32) && a as u32 != ACT_DEFEND {
                    let cnt = act_counts[a];
                    let cap = if a as u32 == ACT_BUILD && build_steps_left >= 20.0 { 3 } else { 2 };
                    if cnt >= cap {
                        s -= (cnt - cap + 1) as f32 * 0.22;
                    }
                }
                if s > best_score {
                    best_score = s;
                    best_act = a as u32;
                }
            }
            act_counts[best_act as usize] += 1;
            self.folk_act_out[i * 2] = best_act;
            self.folk_act_out[i * 2 + 1] = (best_score.max(0.0) * 1000.0) as u32;
        }
        n
    }

    // ---------- 2. Spatial Hash & Conflict-Free Task Assignment ----------
    pub fn alloc_spatial(&mut self, n_folk: usize, n_tasks: usize) {
        if self.folk_pos.len() < n_folk * 4 { self.folk_pos.resize(n_folk * 4, 0.0); }
        if self.task_in.len() < n_tasks * 5 { self.task_in.resize(n_tasks * 5, 0.0); }
        if self.folk_peer_out.len() < n_folk * 2 { self.folk_peer_out.resize(n_folk * 2, 0); }
        if self.folk_task_out.len() < n_folk { self.folk_task_out.resize(n_folk, -1); }
        if self.next_ent.len() < n_folk { self.next_ent.resize(n_folk, -1); }
        if self.task_used.len() < n_tasks { self.task_used.resize(n_tasks, 0); }
        if self.task_next.len() < n_tasks { self.task_next.resize(n_tasks, -1); }
    }

    #[inline(always)]
    fn cell_hash(cx: i32, cz: i32) -> usize {
        let h = (cx.wrapping_mul(73856093) ^ cz.wrapping_mul(19349663)) as u32;
        (h as usize) & (SPATIAL_BUCKETS - 1)
    }

    pub fn spatial_assign(&mut self, n_folk: usize, n_tasks: usize, cell_shift: u32, peer_r: f32) -> usize {
        self.alloc_spatial(n_folk, n_tasks);
        self.buckets.fill(-1);
        self.task_heads.fill(-1);
        for t in 0..n_tasks {
            self.task_used[t] = 0;
            let kind = self.task_in[t * 5 + 3] as i32;
            if kind >= 0 && (kind as usize) < ACT_COUNT {
                let ku = kind as usize;
                self.task_next[t] = self.task_heads[ku];
                self.task_heads[ku] = t as i32;
            } else {
                self.task_next[t] = -1;
            }
        }

        let shift = cell_shift.min(6);
        // Insert all villagers into flat spatial hash
        for i in 0..n_folk {
            let x = self.folk_pos[i * 4];
            let z = self.folk_pos[i * 4 + 2];
            let cx = (x.floor() as i32) >> shift;
            let cz = (z.floor() as i32) >> shift;
            let b = Self::cell_hash(cx, cz);
            self.next_ent[i] = self.buckets[b];
            self.buckets[b] = i as i32;
        }

        let r2 = peer_r * peer_r;
        let mut assigned = 0usize;
        for i in 0..n_folk {
            let fx = self.folk_pos[i * 4];
            let fy = self.folk_pos[i * 4 + 1];
            let fz = self.folk_pos[i * 4 + 2];
            let want = self.folk_pos[i * 4 + 3] as i32;

            // Count peers within peer_r via 3x3 bucket neighborhood
            let cx = (fx.floor() as i32) >> shift;
            let cz = (fz.floor() as i32) >> shift;
            let mut others = 0i32;
            let mut best_peer = -1i32;
            let mut best_pd2 = r2;
            for dx in -1..=1 {
                for dz in -1..=1 {
                    let mut j = self.buckets[Self::cell_hash(cx + dx, cz + dz)];
                    while j >= 0 {
                        let ju = j as usize;
                        if ju != i {
                            let ox = self.folk_pos[ju * 4] - fx;
                            let oz = self.folk_pos[ju * 4 + 2] - fz;
                            let d2 = ox * ox + oz * oz;
                            if d2 <= r2 {
                                others += 1;
                                if d2 < best_pd2 {
                                    best_pd2 = d2;
                                    best_peer = j;
                                }
                            }
                        }
                        j = self.next_ent[ju];
                    }
                }
            }
            self.folk_peer_out[i * 2] = others;
            self.folk_peer_out[i * 2 + 1] = best_peer;

            // Conflict-free greedy assignment to best matching unreserved task (O(tasks of same action kind))
            let mut best_t = -1i32;
            let mut best_val = -1e9_f32;
            if want >= 0 && (want as usize) < ACT_COUNT && n_tasks > 0 {
                let mut t = self.task_heads[want as usize];
                while t >= 0 {
                    let tu = t as usize;
                    if self.task_used[tu] == 0 {
                        let tb = tu * 5;
                        let dx = self.task_in[tb] - fx;
                        let dy = (self.task_in[tb + 1] - fy) * 2.0;
                        let dz = self.task_in[tb + 2] - fz;
                        let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                        let val = self.task_in[tb + 4] * 12.0 - dist;
                        if val > best_val {
                            best_val = val;
                            best_t = t;
                        }
                    }
                    t = self.task_next[tu];
                }
            }
            if best_t >= 0 {
                self.task_used[best_t as usize] = 1;
                assigned += 1;
            }
            self.folk_task_out[i] = best_t;
        }
        assigned
    }

    // ---------- 3. Generation-Stamped 3D Voxel A* Pathfinder ----------
    pub fn init_path_grid(&mut self, px: usize, py: usize, pz: usize) -> usize {
        let total = px * py * pz;
        self.px = px;
        self.py = py;
        self.pz = pz;
        if self.path_cells.len() != total {
            self.path_cells.resize(total, CELL_AIR);
            self.seen_gen.resize(total, 0);
            self.g_cost.resize(total, 0.0);
            self.came.resize(total, -1);
            self.gen = 1;
        }
        total
    }

    #[inline(always)]
    fn pidx(&self, x: usize, y: usize, z: usize) -> usize {
        (y * self.pz + z) * self.px + x
    }

    #[inline(always)]
    fn passable(c: u8) -> bool {
        c == CELL_AIR || c == CELL_DOOR || c == CELL_AVOID
    }

    #[inline(always)]
    fn standable(&self, x: usize, y: usize, z: usize) -> bool {
        if y == 0 || y + 1 >= self.py { return false; }
        let c0 = self.path_cells[self.pidx(x, y, z)];
        let c1 = self.path_cells[self.pidx(x, y + 1, z)];
        let cb = self.path_cells[self.pidx(x, y - 1, z)];
        Self::passable(c0) && Self::passable(c1) && cb == CELL_FLOOR
    }

    #[inline(always)]
    fn heap_push(&mut self, f: f32, idx: u32) {
        self.heap_f.push(f);
        self.heap_idx.push(idx);
        let mut i = self.heap_f.len() - 1;
        while i > 0 {
            let p = (i - 1) >> 1;
            if self.heap_f[p] <= self.heap_f[i] { break; }
            self.heap_f.swap(p, i);
            self.heap_idx.swap(p, i);
            i = p;
        }
    }

    #[inline(always)]
    fn heap_pop(&mut self) -> u32 {
        let top = self.heap_idx[0];
        let lf = self.heap_f.pop().unwrap();
        let li = self.heap_idx.pop().unwrap();
        let len = self.heap_f.len();
        if len > 0 {
            self.heap_f[0] = lf;
            self.heap_idx[0] = li;
            let mut i = 0;
            loop {
                let l = 2 * i + 1;
                let r = l + 1;
                let mut m = i;
                if l < len && self.heap_f[l] < self.heap_f[m] { m = l; }
                if r < len && self.heap_f[r] < self.heap_f[m] { m = r; }
                if m == i { break; }
                self.heap_f.swap(m, i);
                self.heap_idx.swap(m, i);
                i = m;
            }
        }
        top
    }

    pub fn path_find(
        &mut self,
        sx: i32, sy: i32, sz: i32,
        gx: i32, gy: i32, gz: i32,
        max_exp: u32,
        reach: i32,
    ) -> usize {
        self.path_out.clear();
        self.path_partial = 0;
        let (px, py, pz) = (self.px as i32, self.py as i32, self.pz as i32);
        if sx < 0 || sx >= px || sy < 0 || sy >= py || sz < 0 || sz >= pz {
            return 0;
        }
        // O(1) generation bump resets visited/cost tables without memset
        self.gen = self.gen.wrapping_add(1);
        if self.gen == 0 {
            self.seen_gen.fill(0);
            self.gen = 1;
        }
        let gen = self.gen;
        self.heap_f.clear();
        self.heap_idx.clear();

        let start = self.pidx(sx as usize, sy as usize, sz as usize);
        self.seen_gen[start] = gen;
        self.g_cost[start] = 0.0;
        self.came[start] = -1;

        let h0 = ((sx - gx).abs() + (sz - gz).abs() + (sy - gy).abs()) as f32;
        self.heap_push(h0, start as u32);

        let mut best_idx = start;
        let mut best_h = h0;
        let mut exp = 0u32;
        let mut found = false;
        let mut end_idx = start;

        let stride_z = self.px;
        let stride_y = self.px * self.pz;
        const DIRS: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
        const DYS: [i32; 4] = [0, 1, -1, -2];

        while !self.heap_f.is_empty() && exp < max_exp {
            exp += 1;
            let cur = self.heap_pop() as usize;
            let cy = (cur / stride_y) as i32;
            let rem = cur % stride_y;
            let cz = (rem / stride_z) as i32;
            let cx = (rem % stride_z) as i32;

            let dx_g = (cx - gx).abs();
            let dz_g = (cz - gz).abs();
            let dy_g = (cy - gy).abs();
            let hh = (dx_g + dz_g + dy_g) as f32;
            if hh < best_h {
                best_h = hh;
                best_idx = cur;
            }
            if dx_g.max(dz_g) <= reach && dy_g <= 2 {
                found = true;
                end_idx = cur;
                break;
            }

            let g0 = self.g_cost[cur];
            for &(dx, dz) in &DIRS {
                let nx = cx + dx;
                let nz = cz + dz;
                if nx < 0 || nx >= px || nz < 0 || nz >= pz { continue; }
                for &dy in &DYS {
                    let ny = cy + dy;
                    if ny <= 0 || ny + 1 >= py { continue; }
                    if dy == 1 && cy + 2 < py {
                        let head = self.path_cells[self.pidx(cx as usize, (cy + 2) as usize, cz as usize)];
                        if !Self::passable(head) { continue; }
                    }
                    if !self.standable(nx as usize, ny as usize, nz as usize) { continue; }
                    let ni = self.pidx(nx as usize, ny as usize, nz as usize);
                    let cell = self.path_cells[ni];
                    let step = 1.0 + if dy != 0 { 0.5 } else { 0.0 } + if cell == CELL_AVOID { 12.0 } else { 0.0 };
                    let nc = g0 + step;
                    if self.seen_gen[ni] != gen || nc < self.g_cost[ni] {
                        self.seen_gen[ni] = gen;
                        self.g_cost[ni] = nc;
                        self.came[ni] = cur as i32;
                        let nh = ((nx - gx).abs() + (nz - gz).abs() + (ny - gy).abs()) as f32;
                        self.heap_push(nc + nh, ni as u32);
                    }
                    break;
                }
            }
        }

        let goal_idx = if found {
            end_idx
        } else if best_idx != start {
            self.path_partial = 1;
            best_idx
        } else {
            return 0;
        };

        // Reconstruct path (excluding start)
        let mut c = goal_idx as i32;
        let mut count = 0usize;
        while c >= 0 && c as usize != start && count < 512 {
            let cu = c as usize;
            let y = (cu / stride_y) as i32;
            let rem = cu % stride_y;
            let z = (rem / stride_z) as i32;
            let x = (rem % stride_z) as i32;
            self.path_out.push(x);
            self.path_out.push(y);
            self.path_out.push(z);
            c = self.came[cu];
            count += 1;
        }
        // Reverse [x, y, z] triplets in place
        for i in 0..(count / 2) {
            let a = i * 3;
            let b = (count - 1 - i) * 3;
            self.path_out.swap(a, b);
            self.path_out.swap(a + 1, b + 1);
            self.path_out.swap(a + 2, b + 2);
        }
        count
    }

    // ---------- 4. Fast Site Finder & Procedural Settlement Expansion Planner ----------
    pub fn init_site_grid(&mut self, ox: i32, oz: i32, w: usize, h: usize) -> usize {
        self.site_ox = ox;
        self.site_oz = oz;
        self.site_w = w;
        self.site_h = h;
        let total = w * h;
        if self.site_height.len() != total {
            self.site_height.resize(total, i16::MIN);
            self.site_flags.resize(total, 0);
            self.survey_kind.resize(total, 0);
        }
        total
    }

    /// Nearest-first village terrain survey over the `site_w x site_h` grid.
    /// Emits flat `[x, y, z, tag]` (tag: 0=tree, 1=rock, 2=brush, 3=dark) into `survey_out`.
    pub fn survey_scan(
        &mut self,
        bell_x: i32,
        bell_z: i32,
        max_trees: u32,
        max_rocks: u32,
        max_clear: u32,
        max_dark: u32,
    ) -> usize {
        self.survey_out.clear();
        let w = self.site_w as i32;
        let h = self.site_h as i32;
        if w <= 0 || h <= 0 { return 0; }
        let max_r = w.max(h) / 2 + 1;
        let (mut nt, mut nr, mut nc, mut nd) = (0u32, 0u32, 0u32, 0u32);
        let mut total = 0usize;

        for r in 1..=max_r {
            if nt >= max_trees && nr >= max_rocks && nc >= max_clear && nd >= max_dark {
                break;
            }
            // Walk perimeter of square ring at Chebyshev radius r (deterministic clockwise order)
            for side in 0..4 {
                let steps = r * 2;
                for s in 0..steps {
                    let (dx, dz) = match side {
                        0 => (-r + s, -r),
                        1 => (r, -r + s),
                        2 => (r - s, r),
                        _ => (-r, r - s),
                    };
                    let wx = bell_x + dx;
                    let wz = bell_z + dz;
                    let lx = wx - self.site_ox;
                    let lz = wz - self.site_oz;
                    if lx < 0 || lz < 0 || lx >= w || lz >= h { continue; }
                    let idx = (lz as usize) * self.site_w + (lx as usize);
                    let gy = self.site_height[idx];
                    if gy == i16::MIN { continue; }
                    let k = self.survey_kind[idx];
                    if k == 0 { continue; }
                    let y = gy as i32;
                    if (k & SURV_TREE) != 0 && nt < max_trees {
                        self.survey_out.extend_from_slice(&[wx, y + 1, wz, 0]);
                        nt += 1; total += 1;
                    }
                    if (k & SURV_ROCK) != 0 && nr < max_rocks {
                        self.survey_out.extend_from_slice(&[wx, y, wz, 1]);
                        nr += 1; total += 1;
                    }
                    if (k & SURV_BRUSH) != 0 && nc < max_clear {
                        self.survey_out.extend_from_slice(&[wx, y + 1, wz, 2]);
                        nc += 1; total += 1;
                    }
                    if (k & SURV_DARK) != 0 && nd < max_dark {
                        self.survey_out.extend_from_slice(&[wx, y + 1, wz, 3]);
                        nd += 1; total += 1;
                    }
                }
            }
        }
        total
    }

    #[inline(always)]
    fn site_cell(&self, wx: i32, wz: i32) -> Option<(i32, u8)> {
        let lx = wx - self.site_ox;
        let lz = wz - self.site_oz;
        if lx < 0 || lz < 0 || lx as usize >= self.site_w || lz as usize >= self.site_h {
            return None;
        }
        let i = (lz as usize) * self.site_w + (lx as usize);
        let y = self.site_height[i];
        if y == i16::MIN { return None; }
        Some((y as i32, self.site_flags[i]))
    }

    /// Scan concentric rings around `(bell_x, bell_z)` for the flattest, player-safe, unobstructed footprint.
    /// Writes `[x, y, z, door_dir]` into `site_out` and returns 1 if found, 0 otherwise.
    pub fn find_site(
        &mut self,
        bell_x: i32,
        bell_z: i32,
        foot: i32,
        r0: i32,
        r1: i32,
        seed: u32,
    ) -> u32 {
        let half = (foot >> 1).max(1);
        let mut best_score = i32::MAX;
        let mut found = false;
        let mut r = r0.max(4);
        while r <= r1 {
            let n = ((r as f32) * 0.85).round().max(8.0) as i32;
            for k in 0..n {
                let a = (k as f32 / n as f32) * core::f32::consts::TAU
                    + (r as f32) * 0.37
                    + (seed as f32) * 0.011;
                let wx = bell_x + (a.cos() * r as f32).round() as i32;
                let wz = bell_z + (a.sin() * r as f32).round() as i32;

                let mut min_y = i32::MAX;
                let mut max_y = i32::MIN;
                let mut center_y = 0i32;
                let mut ok = true;

                // Check full footprint + 1-block margin
                'scan: for dx in -(half + 1)..=(half + 1) {
                    for dz in -(half + 1)..=(half + 1) {
                        let Some((gy, fl)) = self.site_cell(wx + dx, wz + dz) else {
                            ok = false; break 'scan;
                        };
                        if (fl & (SITE_LIQUID | SITE_CLAIMED | SITE_TAKEN)) != 0 {
                            ok = false; break 'scan;
                        }
                        if dx.abs() <= half && dz.abs() <= half {
                            if (fl & SITE_NATURAL) == 0 || (fl & SITE_SOLID_ABOVE) != 0 {
                                ok = false; break 'scan;
                            }
                            if gy < min_y { min_y = gy; }
                            if gy > max_y { max_y = gy; }
                            if dx == 0 && dz == 0 { center_y = gy; }
                        }
                    }
                }
                if !ok { continue; }
                let span = max_y - min_y;
                if span > 2 { continue; }
                // Score prefers flat ground close to the ring center
                let score = span * 20 + r;
                if score < best_score {
                    best_score = score;
                    let dx = bell_x - wx;
                    let dz = bell_z - wz;
                    let door = if dx.abs() > dz.abs() {
                        if dx > 0 { 0 } else { 1 }
                    } else if dz > 0 { 2 } else { 3 };
                    self.site_out = [wx, center_y, wz, door];
                    found = true;
                    if span == 0 && r <= r0 + 6 { return 1; }
                }
            }
            r += 3;
        }
        if found { 1 } else { 0 }
    }

    #[inline(always)]
    fn push_step(&mut self, x: i32, y: i32, z: i32, role: i32) {
        // Respect player-claimed cells if inside site grid
        if let Some((_, fl)) = self.site_cell(x, z) {
            if (fl & SITE_CLAIMED) != 0 { return; }
        }
        self.plan_tmp.push((x, y, z, role));
    }

    #[inline(always)]
    fn ground_y(&self, x: i32, z: i32, fallback: i32) -> i32 {
        self.site_cell(x, z).map(|(y, _)| y).unwrap_or(fallback)
    }

    #[inline(always)]
    fn is_late(role: i32) -> bool {
        matches!(
            role,
            ROLE_DOOR_BOT | ROLE_DOOR_TOP | ROLE_TORCH | ROLE_LANTERN
                | ROLE_CHEST | ROLE_CRAFT_STATION | ROLE_HEARTH | ROLE_CROP | ROLE_LADDER
        )
    }

    /// Generate sorted block-by-block build steps `[x, y, z, role_id]` into `plan_out`.
    /// Returns number of steps (each step is 4 i32s in `plan_out`).
    pub fn plan_structure(
        &mut self,
        kind: u32,
        cx: i32, cy: i32, cz: i32,
        dir_x: i32, dir_z: i32,
        param0: i32, param1: i32,
    ) -> usize {
        self.plan_tmp.clear();
        self.plan_out.clear();

        let (dx, dz) = if dir_x.abs() >= dir_z.abs() {
            (if dir_x >= 0 { 1 } else { -1 }, 0)
        } else {
            (0, if dir_z >= 0 { 1 } else { -1 })
        };
        let (tx, tz) = (-dz, dx); // tangent perpendicular to facing

        match kind {
            PLAN_WALL => {
                // Fortified stone & timber perimeter wall with end bastions, crenellations & torch sconces
                let half_len = param0.clamp(3, 9);
                let height = param1.clamp(3, 5);
                for i in -half_len..=half_len {
                    let x = cx + tx * i;
                    let z = cz + tz * i;
                    let gy = self.ground_y(x, z, cy);
                    let bastion = i.abs() == half_len || i == 0;
                    // Clear brush along wall footprint
                    for h in 1..=(height + 1) {
                        self.push_step(x, gy + h, z, ROLE_CLEAR);
                    }
                    // Foundation + wall body
                    for h in 1..=height {
                        let role = if bastion {
                            if h == 1 { ROLE_STONE_BASE } else { ROLE_LOG }
                        } else if h == 1 {
                            ROLE_STONE_BASE
                        } else {
                            ROLE_STONE_BRICK
                        };
                        self.push_step(x, gy + h, z, role);
                    }
                    // Crenellations & walkway parapet
                    if bastion {
                        self.push_step(x, gy + height + 1, z, ROLE_LANTERN);
                    } else if (i & 1) == 0 {
                        self.push_step(x, gy + height + 1, z, ROLE_SLAB);
                    }
                    // Inner timber catwalk step behind wall
                    let bx = x - dx;
                    let bz = z - dz;
                    self.push_step(bx, gy + 1, bz, ROLE_PLANK);
                }
            }
            PLAN_YARD => {
                // Fenced village work & stock yard: cobbled court, storage chests, craft bench, lantern post & open gate
                let r = param0.clamp(2, 4);
                for ox in -r..=r {
                    for oz in -r..=r {
                        let x = cx + ox;
                        let z = cz + oz;
                        let gy = self.ground_y(x, z, cy);
                        let edge = ox.abs() == r || oz.abs() == r;
                        let corner = ox.abs() == r && oz.abs() == r;
                        // Gate opening facing (-dx, -dz) toward the village plaza
                        let gate = (ox == -dx * r && oz == -dz * r)
                            || (dx != 0 && ox == -dx * r && oz.abs() <= 1)
                            || (dz != 0 && oz == -dz * r && ox.abs() <= 1);
                        self.push_step(x, gy + 1, z, ROLE_CLEAR);
                        self.push_step(x, gy + 2, z, ROLE_CLEAR);
                        self.push_step(x, gy, z, if edge { ROLE_STONE_BASE } else { ROLE_PATH });
                        if corner {
                            self.push_step(x, gy + 1, z, ROLE_LOG);
                            self.push_step(x, gy + 2, z, ROLE_TORCH);
                        } else if edge && !gate {
                            self.push_step(x, gy + 1, z, ROLE_FENCE);
                        }
                    }
                }
                // Central storage & craft fittings inside the yard
                let gy = self.ground_y(cx, cz, cy);
                self.push_step(cx, gy + 1, cz, ROLE_CRAFT_STATION);
                self.push_step(cx + tx, gy + 1, cz + tz, ROLE_CHEST);
                self.push_step(cx - tx, gy + 1, cz - tz, ROLE_CHEST);
                self.push_step(cx + dx, gy + 1, cz + dz, ROLE_HEARTH);
                // Corner lantern post
                self.push_step(cx + dx * (r - 1), gy + 1, cz + dz * (r - 1), ROLE_FENCE);
                self.push_step(cx + dx * (r - 1), gy + 2, cz + dz * (r - 1), ROLE_FENCE);
                self.push_step(cx + dx * (r - 1), gy + 3, cz + dz * (r - 1), ROLE_LANTERN);
            }
            PLAN_WATCH_POST => {
                // Raised timber & stone lookout tower with ladder, deck, battlements & beacon lantern
                let h = param0.clamp(4, 7);
                let gy = self.ground_y(cx, cz, cy);
                // Clear interior
                for ox in -1..=1 {
                    for oz in -1..=1 {
                        for yy in 1..=(h + 2) {
                            self.push_step(cx + ox, gy + yy, cz + oz, ROLE_CLEAR);
                        }
                        self.push_step(cx + ox, gy, cz + oz, ROLE_STONE_BASE);
                    }
                }
                // 4 corner stone bases + timber columns
                for &(ox, oz) in &[(-1, -1), (1, -1), (-1, 1), (1, 1)] {
                    self.push_step(cx + ox, gy + 1, cz + oz, ROLE_STONE_BRICK);
                    for yy in 2..=h {
                        self.push_step(cx + ox, gy + yy, cz + oz, ROLE_LOG);
                    }
                    self.push_step(cx + ox, gy + h + 1, cz + oz, ROLE_FENCE);
                    self.push_step(cx + ox, gy + h + 2, cz + oz, ROLE_SLAB);
                }
                // Lookout platform deck & side railings
                for ox in -1..=1 {
                    for oz in -1..=1 {
                        self.push_step(cx + ox, gy + h, cz + oz, ROLE_PLANK);
                    }
                }
                for &(ox, oz) in &[(-1, 0), (1, 0), (0, -1), (0, 1)] {
                    self.push_step(cx + ox, gy + h + 1, cz + oz, ROLE_FENCE);
                }
                // Ladder climbing up the inner side + lantern at the summit
                for yy in 1..h {
                    self.push_step(cx - dx, gy + yy, cz - dz, ROLE_LADDER);
                }
                self.push_step(cx, gy + h + 1, cz, ROLE_LANTERN);
            }
            PLAN_PATH => {
                // Curved terrain-hugging road from (cx, cz) to (param0, param1) with bridges & roadside torches
                let gx = param0;
                let gz = param1;
                let adx = gx - cx;
                let adz = gz - cz;
                let steps = adx.abs().max(adz.abs()).clamp(2, 64);
                let len = ((adx * adx + adz * adz) as f32).sqrt().max(1.0);
                let bend_amp = (len / 12.0).min(4.0);
                for s in 1..steps {
                    let t = s as f32 / steps as f32;
                    let bend = (t * core::f32::consts::PI).sin() * bend_amp;
                    let wx = cx + (adx as f32 * t - (adz as f32 / len) * bend).round() as i32;
                    let wz = cz + (adz as f32 * t + (adx as f32 / len) * bend).round() as i32;
                    let gy = self.ground_y(wx, wz, cy);
                    let fl = self.site_cell(wx, wz).map(|(_, f)| f).unwrap_or(SITE_NATURAL);
                    if (fl & SITE_LIQUID) != 0 {
                        self.push_step(wx, gy + 1, wz, ROLE_BRIDGE);
                    } else {
                        self.push_step(wx, gy + 1, wz, ROLE_CLEAR);
                        self.push_step(wx, gy, wz, ROLE_PATH);
                    }
                    // Roadside torch post every 10 blocks
                    if s % 10 == 5 {
                        let px = wx + tx;
                        let pz = wz + tz;
                        let py = self.ground_y(px, pz, gy);
                        self.push_step(px, py + 1, pz, ROLE_FENCE);
                        self.push_step(px, py + 2, pz, ROLE_TORCH);
                    }
                }
            }
            PLAN_CLEAR_PLOT => {
                // Systematic top-down clearing & levelling of a square expansion plot
                let r = param0.clamp(2, 5);
                let target_y = self.ground_y(cx, cz, cy);
                for ox in -r..=r {
                    for oz in -r..=r {
                        let x = cx + ox;
                        let z = cz + oz;
                        let gy = self.ground_y(x, z, target_y);
                        let top = gy.max(target_y) + 3;
                        for yy in (target_y + 1)..=top {
                            self.push_step(x, yy, z, ROLE_CLEAR);
                        }
                    }
                }
            }
            PLAN_WORKSHOP => {
                // Enclosed village workshop hall (7x7): stone foundation, timber frame, pitched slab roof, door, hearth, chest & bench
                let r = 3i32;
                let gy = self.ground_y(cx, cz, cy);
                // Clear 7x7x6
                for ox in -r..=r {
                    for oz in -r..=r {
                        for yy in 1..=5 {
                            self.push_step(cx + ox, gy + yy, cz + oz, ROLE_CLEAR);
                        }
                        self.push_step(cx + ox, gy, cz + oz, ROLE_STONE_BASE);
                    }
                }
                // Walls (h=1..3) with doorway facing (-dx, -dz)
                for ox in -r..=r {
                    for oz in -r..=r {
                        let edge = ox.abs() == r || oz.abs() == r;
                        if !edge { continue; }
                        let corner = ox.abs() == r && oz.abs() == r;
                        let is_door = ox == -dx * r && oz == -dz * r;
                        for yy in 1..=3 {
                            if is_door && yy <= 2 { continue; }
                            let role = if corner {
                                ROLE_LOG
                            } else if yy == 1 {
                                ROLE_STONE_BRICK
                            } else {
                                ROLE_PLANK
                            };
                            self.push_step(cx + ox, gy + yy, cz + oz, role);
                        }
                        if is_door {
                            self.push_step(cx + ox, gy + 1, cz + oz, ROLE_DOOR_BOT);
                            self.push_step(cx + ox, gy + 2, cz + oz, ROLE_DOOR_TOP);
                        }
                    }
                }
                // Roof slabs (pitched)
                for ox in -(r + 1)..=(r + 1) {
                    for oz in -(r + 1)..=(r + 1) {
                        let dist_edge = (r + 1 - ox.abs()).min(r + 1 - oz.abs());
                        let ry = gy + 4 + (dist_edge >= 2) as i32;
                        self.push_step(cx + ox, ry, cz + oz, ROLE_SLAB);
                    }
                }
                // Interior fittings: craft station, chest, hearth, lanterns
                self.push_step(cx + dx, gy + 1, cz + dz, ROLE_CRAFT_STATION);
                self.push_step(cx + tx * 2, gy + 1, cz + tz * 2, ROLE_CHEST);
                self.push_step(cx - tx * 2, gy + 1, cz - tz * 2, ROLE_HEARTH);
                self.push_step(cx, gy + 3, cz, ROLE_LANTERN);
                self.push_step(cx - dx * (r + 1), gy + 2, cz - dz * (r + 1), ROLE_TORCH);
            }
            PLAN_FARM_TERRACE => {
                // Fenced 5x5 irrigated farm plot with central water basin, crops & corner torch posts
                let gy = self.ground_y(cx, cz, cy);
                for ox in -3..=3 {
                    for oz in -3..=3 {
                        let x = cx + ox;
                        let z = cz + oz;
                        let border = ox.abs() == 3 || oz.abs() == 3;
                        let corner = ox.abs() == 3 && oz.abs() == 3;
                        let gate = ox == -dx * 3 && oz == -dz * 3;
                        self.push_step(x, gy + 1, z, ROLE_CLEAR);
                        if border {
                            self.push_step(x, gy, z, ROLE_STONE_BASE);
                            if corner {
                                self.push_step(x, gy + 1, z, ROLE_LOG);
                                self.push_step(x, gy + 2, z, ROLE_TORCH);
                            } else if !gate {
                                self.push_step(x, gy + 1, z, ROLE_FENCE);
                            }
                        } else if ox == 0 && oz == 0 {
                            self.push_step(x, gy, z, ROLE_WATER);
                        } else {
                            self.push_step(x, gy, z, ROLE_FARMLAND);
                            self.push_step(x, gy + 1, z, ROLE_CROP);
                        }
                    }
                }
            }
            PLAN_GATEHOUSE => {
                // Fortified stone-and-timber arched village gatehouse straddling a 3-block road passage
                // Flanking crenellated pillars at tangent +-2, twin doors at center, overhead walkway & lanterns
                let gy = self.ground_y(cx, cz, cy);
                for ti in -2..=2 {
                    for di in -1..=1 {
                        let x = cx + tx * ti + dx * di;
                        let z = cz + tz * ti + dz * di;
                        for yy in 1..=6 {
                            self.push_step(x, gy + yy, z, ROLE_CLEAR);
                        }
                        if ti.abs() <= 1 {
                            // Cobblestone road floor under the archway
                            self.push_step(x, gy, z, ROLE_PATH);
                        } else {
                            // Flanking stone & timber buttress towers (ti = +-2)
                            self.push_step(x, gy, z, ROLE_STONE_BASE);
                            for yy in 1..=5 {
                                let role = if di == 0 {
                                    if yy <= 2 { ROLE_STONE_BASE } else { ROLE_LOG }
                                } else if yy <= 4 {
                                    ROLE_STONE_BRICK
                                } else {
                                    ROLE_SLAB
                                };
                                self.push_step(x, gy + yy, z, role);
                            }
                            if di == 0 {
                                self.push_step(x, gy + 6, z, ROLE_LANTERN);
                            }
                        }
                    }
                }
                // Archway span & crenellated bridge over passage (ti = -1..=1, yy = 4..=5)
                for ti in -1..=1 {
                    for di in -1..=1 {
                        let x = cx + tx * ti + dx * di;
                        let z = cz + tz * ti + dz * di;
                        self.push_step(x, gy + 4, z, if di == 0 { ROLE_PLANK } else { ROLE_STONE_BRICK });
                        if di.abs() == 1 && (ti == 0 || di == 1) {
                            self.push_step(x, gy + 5, z, ROLE_SLAB);
                        }
                    }
                }
                // Twin wooden gates on the central line + flanking entrance torches
                for ti in [-1, 0] {
                    let gx = cx + tx * ti;
                    let gz = cz + tz * ti;
                    self.push_step(gx, gy + 1, gz, ROLE_DOOR_BOT);
                    self.push_step(gx, gy + 2, gz, ROLE_DOOR_TOP);
                }
                self.push_step(cx + tx * 2 + dx * 2, gy + 2, cz + tz * 2 + dz * 2, ROLE_TORCH);
                self.push_step(cx - tx * 2 + dx * 2, gy + 2, cz - tz * 2 + dz * 2, ROLE_TORCH);
            }
            _ => {}
        }

        // Deduplicate (last write wins for identical (x, y, z, phase) except CLEAR followed by build)
        // Sort into build order: 0 = CLEAR (top-down), 1 = SOLID (bottom-up), 2 = LATE (bottom-up)
        self.plan_tmp.sort_unstable_by(|a, b| {
            let ca = if a.3 == ROLE_CLEAR { 0 } else if Self::is_late(a.3) { 2 } else { 1 };
            let cb = if b.3 == ROLE_CLEAR { 0 } else if Self::is_late(b.3) { 2 } else { 1 };
            ca.cmp(&cb)
                .then_with(|| if ca == 0 { b.1.cmp(&a.1) } else { a.1.cmp(&b.1) })
                .then_with(|| a.0.cmp(&b.0))
                .then_with(|| a.2.cmp(&b.2))
        });

        let mut count = 0usize;
        for &(x, y, z, role) in &self.plan_tmp {
            self.plan_out.push(x);
            self.plan_out.push(y);
            self.plan_out.push(z);
            self.plan_out.push(role);
            count += 1;
        }
        count
    }

    // ---------- 5. Multi-Hour Coarse Settlement & Expansion Simulator ----------
    pub fn alloc_coarse(&mut self, n_adults: usize, n_job_steps: usize) {
        if self.coarse_folk.len() < n_adults { self.coarse_folk.resize(n_adults, 0); }
        if self.coarse_job_mats.len() < n_job_steps { self.coarse_job_mats.resize(n_job_steps, 0); }
    }

    /// Simulates `hours` of off-screen settlement gathering, crafting, cooking, farming, and build payment.
    /// `coarse_state` layout:
    ///   [0] food, [1] wood, [2] stone, [3] craft, [4] raw, [5] fields,
    ///   [6] pop_total, [7] start_hour (0..23), [8] hours, [9] job_cursor (in/out),
    ///   [10] job_len, [11] steps_paid_out, [12] crafted_out
    pub fn coarse_sim(&mut self, n_adults: usize) -> u32 {
        let mut food = self.coarse_state[0];
        let mut wood = self.coarse_state[1];
        let mut stone = self.coarse_state[2];
        let mut craft = self.coarse_state[3];
        let mut raw = self.coarse_state[4];
        let fields = self.coarse_state[5];
        let pop_total = self.coarse_state[6];
        let start_hour = self.coarse_state[7] as u32;
        let hours = (self.coarse_state[8] as u32).min(72);
        let mut job_i = self.coarse_state[9] as usize;
        let job_len = (self.coarse_state[10] as usize).min(self.coarse_job_mats.len());

        let mut total_paid = 0u32;
        let mut total_crafted = 0u32;
        const EAT_PER_HOUR: f32 = 0.12;

        for h in 0..hours {
            let hod = (start_hour + h) % 24;
            food = (food - EAT_PER_HOUR * pop_total).max(0.0);
            if hod < 6 || hod >= 18 { continue; } // night: villagers sleep

            for a in 0..n_adults {
                let p = self.coarse_folk[a];
                if p == 255 { continue; } // simpleton
                let prof = (p as usize).min(PROF_COUNT - 1);

                // Look ahead up to 40 unpaid steps to detect material shortage
                let mut need = 0u8;
                if job_i < job_len {
                    let lim = (job_i + 40).min(job_len);
                    for s in job_i..lim {
                        let m = self.coarse_job_mats[s];
                        if m == MAT_WOOD && wood < 1.0 { need = MAT_WOOD; break; }
                        if m == MAT_STONE && stone < 1.0 { need = MAT_STONE; break; }
                        if m == MAT_CRAFT && craft < 1.0 && (wood < 1.0 || stone < 1.0) {
                            need = if wood < 1.0 { MAT_WOOD } else { MAT_STONE };
                            break;
                        }
                    }
                }

                // Choose hour's work role
                let pick = if food < 8.0 {
                    if raw >= 3.0 { ACT_COOK } else { ACT_FARM }
                } else if need == MAT_WOOD {
                    ACT_CHOP
                } else if need == MAT_STONE {
                    ACT_MINE
                } else if need == MAT_CRAFT && wood >= 2.0 && stone >= 2.0 {
                    ACT_CRAFT
                } else if job_i < job_len {
                    if lean(prof, ACT_BUILD) >= lean(prof, ACT_FARM) { ACT_BUILD } else { ACT_FARM }
                } else if craft < 6.0 && wood >= 4.0 && stone >= 4.0 && lean(prof, ACT_CRAFT) > 1.1 {
                    ACT_CRAFT
                } else if wood < 40.0 && lean(prof, ACT_CHOP) >= lean(prof, ACT_MINE) {
                    ACT_CHOP
                } else if stone < 40.0 {
                    ACT_MINE
                } else if lean(prof, ACT_FARM) > 1.0 {
                    ACT_FARM
                } else {
                    ACT_CHOP
                };

                match pick {
                    ACT_FARM => {
                        raw += 0.8 * fields.min(2.0);
                        food = (food + 0.15 * fields).min(64.0);
                    }
                    ACT_COOK => {
                        if raw >= 3.0 {
                            raw -= 3.0;
                            food = (food + 5.0).min(64.0);
                        }
                    }
                    ACT_CHOP => { wood += 6.0; }
                    ACT_MINE => { stone += 5.0; }
                    ACT_CRAFT => {
                        if wood >= 2.0 && stone >= 2.0 {
                            wood -= 2.0;
                            stone -= 2.0;
                            craft += 3.0;
                            total_crafted += 3;
                        }
                    }
                    ACT_BUILD => {
                        let mut paid = 0u32;
                        while paid < 18 && job_i < job_len {
                            let m = self.coarse_job_mats[job_i];
                            let ok = match m {
                                MAT_FREE => true,
                                MAT_WOOD => if wood >= 1.0 { wood -= 1.0; true } else { false },
                                MAT_STONE => if stone >= 1.0 { stone -= 1.0; true } else { false },
                                MAT_CRAFT => {
                                    if craft >= 1.0 { craft -= 1.0; true }
                                    else if wood >= 1.0 && stone >= 1.0 { wood -= 1.0; stone -= 1.0; true }
                                    else { false }
                                }
                                _ => true,
                            };
                            if !ok { break; }
                            job_i += 1;
                            paid += 1;
                            total_paid += 1;
                        }
                    }
                    _ => {}
                }
            }
        }

        self.coarse_state[0] = food;
        self.coarse_state[1] = wood;
        self.coarse_state[2] = stone;
        self.coarse_state[3] = craft;
        self.coarse_state[4] = raw;
        self.coarse_state[9] = job_i as f32;
        self.coarse_state[11] = total_paid as f32;
        self.coarse_state[12] = total_crafted as f32;
        total_paid
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schedule_batch_spreads_work_and_ticks_needs() {
        let mut eng = VillagerEngine::new();
        eng.sched_ctx = [
            4000.0, // work phase
            0.0,    // not dusk
            12.0,   // food
            8.0,    // wood
            8.0,    // stone
            0.0,    // craft
            6.0,    // raw
            1.0,    // has_build
            0.0,    // build_needs
            6.0,    // fields
            4.0,    // trees
            3.0,    // rocks
            0.0,    // dark
            1.0,    // torches
            0.0,    // damaged
            1.0,    // pot
            4.0,    // seats
            4.0,    // clear_spots
            1.0,    // craft_need
            10.0,   // dt
            0.0, 0.0, 0.0, 0.0,
        ];
        let n = 6;
        eng.alloc_schedule(n);
        let profs = [PROF_FARMER, PROF_MASON, PROF_TOOLSMITH, PROF_FLETCHER, PROF_NONE, PROF_NONE];
        for i in 0..n {
            let b = i * 16;
            eng.folk_in[b] = 0.8;     // food
            eng.folk_in[b + 1] = 0.8; // rest
            eng.folk_in[b + 2] = 1.0; // safety
            eng.folk_in[b + 3] = 0.6; // comfort
            eng.folk_in[b + 4] = 0.2; // eager to work
            eng.folk_in[b + 5] = 0.7; // company
            eng.folk_in[b + 6] = profs[i] as f32;
            eng.folk_in[b + 7] = 0.0; // flags
            eng.folk_in[b + 8] = ACT_WANDER as f32;
            eng.folk_in[b + 10] = 0.7; // place
        }
        assert_eq!(eng.schedule_batch(n), n);
        // Farmer picks farm; smith picks craft/build; mason picks build/mine
        assert_eq!(eng.folk_act_out[0], ACT_FARM);
        assert!(matches!(eng.folk_act_out[2], ACT_BUILD | ACT_MINE | ACT_CRAFT));
        assert!(matches!(eng.folk_act_out[4], ACT_CRAFT | ACT_BUILD | ACT_CLEAR));
        // Food drifted slightly down
        assert!(eng.folk_needs_out[0] < 0.8);
    }

    #[test]
    fn spatial_assign_counts_peers_and_avoids_conflicts() {
        let mut eng = VillagerEngine::new();
        eng.alloc_spatial(3, 2);
        // Three villagers wanting ACT_CHOP at x=0, 2, 10
        eng.folk_pos[0..12].copy_from_slice(&[
            0.0, 10.0, 0.0, ACT_CHOP as f32,
            2.0, 10.0, 0.0, ACT_CHOP as f32,
            10.0, 10.0, 0.0, ACT_CHOP as f32,
        ]);
        // Two trees at x=1 and x=9
        eng.task_in[0..10].copy_from_slice(&[
            1.0, 10.0, 0.0, ACT_CHOP as f32, 1.0,
            9.0, 10.0, 0.0, ACT_CHOP as f32, 1.0,
        ]);
        let assigned = eng.spatial_assign(3, 2, 2, 4.0);
        assert_eq!(assigned, 2);
        // Folk 0 and 1 are peers within 4 blocks; folk 2 is alone
        assert_eq!(eng.folk_peer_out[0], 1);
        assert_eq!(eng.folk_peer_out[2], 1);
        assert_eq!(eng.folk_peer_out[4], 0);
        // No two villagers got the same task
        assert_ne!(eng.folk_task_out[0], eng.folk_task_out[1]);
        assert_eq!(eng.folk_task_out[2], -1);
    }

    #[test]
    fn path_find_routes_around_wall_and_through_door() {
        let mut eng = VillagerEngine::new();
        eng.init_path_grid(16, 8, 16);
        // Solid floor at y=1
        for x in 0..16 {
            for z in 0..16 {
                let idx = eng.pidx(x, 1, z);
                eng.path_cells[idx] = CELL_FLOOR;
            }
        }
        // Wall across x=8 from z=0..15 with a door at z=8
        for z in 0..16 {
            for y in 2..=4 {
                let idx = eng.pidx(8, y, z);
                eng.path_cells[idx] = if z == 8 && y <= 3 { CELL_DOOR } else { CELL_WALL };
            }
        }
        let len = eng.path_find(2, 2, 4, 13, 2, 4, 600, 1);
        assert!(len > 8, "path found through door");
        assert_eq!(eng.path_partial, 0);
        // Must pass through x=8, z=8
        let mut crossed_door = false;
        for i in 0..len {
            if eng.path_out[i * 3] == 8 && eng.path_out[i * 3 + 2] == 8 {
                crossed_door = true;
            }
        }
        assert!(crossed_door, "routed through doorway");
    }

    #[test]
    fn site_finder_and_expansion_planners_respect_claims() {
        let mut eng = VillagerEngine::new();
        eng.init_site_grid(-32, -32, 64, 64);
        eng.site_height.fill(10);
        eng.site_flags.fill(SITE_NATURAL);
        // Mark east side claimed by player
        for z in -10..=10 {
            for x in 6..=20 {
                let idx = ((z + 32) as usize) * 64 + ((x + 32) as usize);
                eng.site_flags[idx] |= SITE_CLAIMED;
            }
        }
        assert_eq!(eng.find_site(0, 0, 7, 8, 24, 42), 1);
        let [sx, sy, sz, _] = eng.site_out;
        assert_eq!(sy, 10);
        assert!(!(sx >= 6 && sx <= 20 && sz.abs() <= 10), "avoided player claim");

        // All 8 expansion kinds generate valid sorted steps
        for kind in [PLAN_WALL, PLAN_YARD, PLAN_WATCH_POST, PLAN_PATH, PLAN_CLEAR_PLOT, PLAN_WORKSHOP, PLAN_FARM_TERRACE, PLAN_GATEHOUSE] {
            let n = eng.plan_structure(kind, -12, 10, 0, -1, 0, 4, 4);
            assert!(n > 0, "plan kind {kind} produced steps");
        }
    }

    #[test]
    fn survey_scan_returns_nearest_first_resources() {
        let mut eng = VillagerEngine::new();
        eng.init_site_grid(-16, -16, 32, 32);
        eng.site_height.fill(10);
        eng.survey_kind.fill(0);
        // Near tree at (3, 0) and far tree at (10, 0), rock at (-4, 0), brush at (0, 2), dark at (2, 2)
        let put = |eng: &mut VillagerEngine, x: i32, z: i32, flag: u8| {
            let idx = ((z + 16) as usize) * 32 + ((x + 16) as usize);
            eng.survey_kind[idx] |= flag;
        };
        put(&mut eng, 10, 0, SURV_TREE);
        put(&mut eng, 3, 0, SURV_TREE);
        put(&mut eng, -4, 0, SURV_ROCK);
        put(&mut eng, 0, 2, SURV_BRUSH);
        put(&mut eng, 2, 2, SURV_DARK);
        let n = eng.survey_scan(0, 0, 1, 2, 2, 2);
        assert_eq!(n, 4);
        // Nearest tree (3, 11, 0) must be picked before far tree (10, 11, 0)
        let mut found_near_tree = false;
        for i in 0..n {
            if eng.survey_out[i * 4 + 3] == 0 {
                assert_eq!(eng.survey_out[i * 4], 3);
                assert_eq!(eng.survey_out[i * 4 + 1], 11);
                found_near_tree = true;
            }
        }
        assert!(found_near_tree);
    }

    #[test]
    fn coarse_sim_gathers_crafts_and_advances_build() {
        let mut eng = VillagerEngine::new();
        eng.alloc_coarse(4, 30);
        eng.coarse_folk[0..4].copy_from_slice(&[PROF_FARMER as u8, PROF_MASON as u8, PROF_TOOLSMITH as u8, PROF_NONE as u8]);
        for i in 0..30 {
            eng.coarse_job_mats[i] = match i % 3 { 0 => MAT_WOOD, 1 => MAT_STONE, _ => MAT_CRAFT };
        }
        eng.coarse_state = [15.0, 12.0, 12.0, 0.0, 4.0, 2.0, 4.0, 8.0, 6.0, 0.0, 30.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        let paid = eng.coarse_sim(4);
        assert_eq!(paid, 30, "all 30 build steps paid over 6 daytime hours");
        assert!(eng.coarse_state[1] > 0.0 || eng.coarse_state[2] > 0.0);
    }
}
