//! Fluids simulation (`tickFluid`, `slopeDist`, `lavaContact`, `flowVector`)
//! 1:1 Rust/WASM port of src/fluids.js.
//!
//! Flat C ABI, zero JS callbacks during simulation:
//! - Direct-mapped 16x16x16 base-id section cache (4096 slots, O(1) gen clear, recycled 8 KB buffers).
//! - Pre-checks all sections in the fluid's reachable bounding box; pauses with STATUS_NEED_SECTION on miss.
//! - If any inspected cell is UNLOADED (< 0), returns STATUS_UNLOADED before any world mutation so JS
//!   handles chunk-boundary retries and dynamic mock `loaded` predicates 1:1 identically.
//! - Emits a compact op list (at most 6 ops per tick: SET / WASH_SET / HARDEN) that JS applies cleanly.
#![allow(static_mut_refs)]

const N: usize = 65536;
const SV: usize = 4096;
const SLOTS: usize = 16 * 16 * 16;
const UNLOADED: u16 = 0xFFFF;

pub const STATUS_OK: i32 = 0;
pub const STATUS_NEED_SECTION: i32 = 1;
pub const STATUS_UNLOADED: i32 = 2;

const FLUID_NONE: u8 = 0;
const FLUID_WATER: u8 = 1;
const FLUID_LAVA: u8 = 2;

const F_PASS_WATER: u8 = 1;
const F_PASS_LAVA: u8 = 2;
const F_SOLID_NONLIQ: u8 = 4;
const F_BUBBLE_RISE: u8 = 8;
const F_BUBBLE_SINK: u8 = 16;

// Special block id indices (special[28])
// 0..9: water[0..9], 9..18: lava[0..9]
const S_OBSIDIAN: usize = 18;
const S_COBBLESTONE: usize = 19;
const S_STONE: usize = 20;
const S_ABYSSAL_BASALT: usize = 21;
const S_ASHSOIL: usize = 22;
const S_PACKED_ICE: usize = 23;
const S_SOUL_SILT: usize = 24;
const S_MAGMA_ROCK: usize = 25;
const S_BUBBLE_RISE: usize = 26;
const S_BUBBLE_SINK: usize = 27;
const NUM_SPECIAL: usize = 28;

// Output op kinds (6 i32 per op: [kind, x, y, z, new_id, old_id])
const OP_SET: i32 = 1;
const OP_WASH_SET: i32 = 2;
const OP_HARDEN: i32 = 3;
const MAX_OPS: usize = 8;

const H4: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
const N6: [(i32, i32, i32); 6] = [
    (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1),
];

#[inline(always)]
fn slot_of(cx: i32, cy: i32, cz: i32) -> usize {
    ((cx & 15) | ((cy & 15) << 4) | ((cz & 15) << 8)) as usize
}

struct Slot {
    tag: (i32, i32, i32),
    gen: u32,
    kind: u8, // 0 = empty, 1 = uniform, 2 = raw, 3 = unloaded
    uni: u16,
    data: Option<Box<[u16; SV]>>,
}

pub struct FluidsWorld {
    base: Vec<u16>,
    fluid: Vec<u8>,
    flow: Vec<u8>,
    flags: Vec<u8>,
    special: [u16; NUM_SPECIAL],
    stage: Vec<u16>,
    gen: u32,
    slots: Vec<Slot>,
    pool: Vec<Box<[u16; SV]>>,
}

pub struct FluidsState {
    w: FluidsWorld,
    out_ops: [i32; MAX_OPS * 6],
    out_meta: [i32; 4], // [status, arg1/op_count/miss_cx, miss_cy, miss_cz]
    out_flow: [f64; 6], // [has_flow, vx, vz, down, fluid_code, level]
}

static mut FLUIDS: *mut FluidsState = core::ptr::null_mut();

fn fluids() -> &'static mut FluidsState {
    unsafe {
        if FLUIDS.is_null() {
            let slots = (0..SLOTS)
                .map(|_| Slot { tag: (0, 0, 0), gen: 0, kind: 0, uni: 0, data: None })
                .collect();
            FLUIDS = Box::into_raw(Box::new(FluidsState {
                w: FluidsWorld {
                    base: (0..N as u32).map(|i| i as u16).collect(),
                    fluid: vec![0; N],
                    flow: vec![0; N],
                    flags: vec![0; N],
                    special: [UNLOADED; NUM_SPECIAL],
                    stage: vec![0; SV],
                    gen: 1,
                    slots,
                    pool: Vec::new(),
                },
                out_ops: [0; MAX_OPS * 6],
                out_meta: [0; 4],
                out_flow: [0.0; 6],
            }));
        }
        &mut *FLUIDS
    }
}

impl FluidsWorld {
    fn clear_world(&mut self) {
        self.gen = self.gen.wrapping_add(1);
        if self.gen == 0 {
            for s in &mut self.slots {
                s.gen = 0;
                s.kind = 0;
                if let Some(d) = s.data.take() { self.pool.push(d); }
            }
            self.gen = 1;
        }
    }

    #[inline(always)]
    fn has_section(&self, cx: i32, cy: i32, cz: i32) -> bool {
        let s = &self.slots[slot_of(cx, cy, cz)];
        s.gen == self.gen && s.kind != 0 && s.tag == (cx, cy, cz)
    }

    #[inline(always)]
    fn check_box(&self, x0: i32, x1: i32, y0: i32, y1: i32, z0: i32, z1: i32) -> Option<(i32, i32, i32)> {
        let (cx0, cx1) = (x0 >> 4, x1 >> 4);
        let (cy0, cy1) = (y0 >> 4, y1 >> 4);
        let (cz0, cz1) = (z0 >> 4, z1 >> 4);
        for cy in cy0..=cy1 {
            for cz in cz0..=cz1 {
                for cx in cx0..=cx1 {
                    if !self.has_section(cx, cy, cz) {
                        return Some((cx, cy, cz));
                    }
                }
            }
        }
        None
    }

    fn put_uniform(&mut self, cx: i32, cy: i32, cz: i32, raw_id: u16) {
        let id = if raw_id == UNLOADED { UNLOADED } else { self.base[raw_id as usize] };
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if let Some(d) = s.data.take() { self.pool.push(d); }
        s.tag = (cx, cy, cz);
        s.gen = self.gen;
        s.kind = if id == UNLOADED { 3 } else { 1 };
        s.uni = id;
    }

    fn put_unloaded(&mut self, cx: i32, cy: i32, cz: i32) {
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if let Some(d) = s.data.take() { self.pool.push(d); }
        s.tag = (cx, cy, cz);
        s.gen = self.gen;
        s.kind = 3;
        s.uni = UNLOADED;
    }

    fn put_raw(&mut self, cx: i32, cy: i32, cz: i32, map_base: bool) {
        let mut buf = self.pool.pop().unwrap_or_else(|| Box::new([0u16; SV]));
        if map_base {
            for i in 0..SV {
                let v = self.stage[i];
                buf[i] = if v == UNLOADED { UNLOADED } else { self.base[v as usize] };
            }
        } else {
            buf.copy_from_slice(&self.stage[..SV]);
        }
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if let Some(old) = s.data.replace(buf) { self.pool.push(old); }
        s.tag = (cx, cy, cz);
        s.gen = self.gen;
        s.kind = 2;
        s.uni = 0;
    }

    fn set_cell(&mut self, x: i32, y: i32, z: i32, raw_id: i32) {
        let (cx, cy, cz) = (x >> 4, y >> 4, z >> 4);
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if s.gen != self.gen || s.kind == 0 || s.tag != (cx, cy, cz) { return; }
        let id = if raw_id < 0 || raw_id >= N as i32 { UNLOADED } else { self.base[raw_id as usize] };
        let idx = ((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) as usize;
        if s.kind == 1 || s.kind == 3 {
            if s.uni == id { return; }
            let mut buf = self.pool.pop().unwrap_or_else(|| Box::new([0u16; SV]));
            buf.fill(s.uni);
            buf[idx] = id;
            s.data = Some(buf);
            s.kind = 2;
        } else if let Some(d) = s.data.as_mut() {
            d[idx] = id;
        }
    }

    #[inline(always)]
    fn get_cell(&self, x: i32, y: i32, z: i32) -> i32 {
        let (cx, cy, cz) = (x >> 4, y >> 4, z >> 4);
        let s = &self.slots[slot_of(cx, cy, cz)];
        if s.gen != self.gen || s.tag != (cx, cy, cz) { return -1; }
        match s.kind {
            1 => s.uni as i32,
            2 => {
                let d = s.data.as_ref().unwrap();
                let v = d[((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) as usize];
                if v == UNLOADED { -1 } else { v as i32 }
            }
            _ => -1,
        }
    }

    #[inline(always)]
    fn fluid_of(&self, id: i32) -> u8 {
        if id <= 0 || (id as usize) >= N { return FLUID_NONE; }
        self.fluid[id as usize]
    }

    #[inline(always)]
    fn flow_of(&self, id: i32) -> i32 {
        if id < 0 || (id as usize) >= N { return 0; }
        self.flow[id as usize] as i32
    }

    #[inline(always)]
    fn passable(&self, id: i32, fl: u8) -> bool {
        if id < 0 || (id as usize) >= N { return false; }
        if id == 0 { return true; }
        let mask = if fl == FLUID_WATER { F_PASS_WATER } else { F_PASS_LAVA };
        (self.flags[id as usize] & mask) != 0
    }

    #[inline(always)]
    fn id_for(&self, fl: u8, level: i32) -> i32 {
        let base_idx = if fl == FLUID_WATER { 0 } else { 9 };
        self.special[base_idx + (level as usize)] as i32
    }

    /// Check lava contact; returns Ok(Some(new_block_id)) if hardened, Ok(None) if not, Err(()) if unloaded neighbor.
    fn check_lava_contact(&self, x: i32, y: i32, z: i32, id: i32) -> Result<Option<i32>, ()> {
        if self.fluid_of(id) != FLUID_LAVA { return Ok(None); }
        let below = self.get_cell(x, y - 1, z);
        if below < 0 { return Err(()); }
        let ash = self.special[S_ASHSOIL];
        let ice = self.special[S_PACKED_ICE];
        if ash != UNLOADED && below == ash as i32 && ice != UNLOADED {
            for &(dx, dz) in &H4 {
                let nb = self.get_cell(x + dx, y, z + dz);
                if nb < 0 { return Err(()); }
                if nb == ice as i32 {
                    return Ok(Some(self.special[S_ABYSSAL_BASALT] as i32));
                }
            }
        }
        for &(dx, dy, dz) in &N6 {
            if dy < 0 { continue; }
            let nb = self.get_cell(x + dx, y + dy, z + dz);
            if nb < 0 { return Err(()); }
            if self.fluid_of(nb) == FLUID_WATER {
                let mat = if self.flow_of(id) == 0 {
                    self.special[S_OBSIDIAN] as i32
                } else {
                    self.special[S_COBBLESTONE] as i32
                };
                return Ok(Some(mat));
            }
        }
        Ok(None)
    }

    /// Recursive 4-way MC-style slope finding (1:1 port of src/fluids.js slopeDist).
    /// Returns Err(()) if any inspected cell is unloaded.
    fn slope_dist(&self, x: i32, y: i32, z: i32, depth: i32, from: i32, max_d: i32, fl: u8) -> Result<i32, ()> {
        let mut best = 1000;
        for i in 0..4i32 {
            if from >= 0 && i == (from ^ 1) { continue; }
            let (dx, dz) = H4[i as usize];
            let (nx, nz) = (x + dx, z + dz);
            let t = self.get_cell(nx, y, nz);
            if t < 0 { return Err(()); }
            if !self.passable(t, fl) { continue; }
            let tb = self.get_cell(nx, y - 1, nz);
            if tb < 0 { return Err(()); }
            if self.passable(tb, fl) { return Ok(depth); }
            if depth < max_d {
                let d = self.slope_dist(nx, y, nz, depth + 1, i, max_d, fl)?;
                if d < best { best = d; }
            }
        }
        Ok(best)
    }
}

#[inline(always)]
fn push_op(ops: &mut [i32; MAX_OPS * 6], count: &mut usize, kind: i32, x: i32, y: i32, z: i32, new_id: i32, old_id: i32) {
    let o = *count * 6;
    ops[o] = kind;
    ops[o + 1] = x;
    ops[o + 2] = y;
    ops[o + 3] = z;
    ops[o + 4] = new_id;
    ops[o + 5] = old_id;
    *count += 1;
}

// ================================================================ C ABI exports

#[no_mangle] pub extern "C" fn fluids_base_ptr() -> *mut u16 { fluids().w.base.as_mut_ptr() }
#[no_mangle] pub extern "C" fn fluids_fluid_ptr() -> *mut u8 { fluids().w.fluid.as_mut_ptr() }
#[no_mangle] pub extern "C" fn fluids_flow_ptr() -> *mut u8 { fluids().w.flow.as_mut_ptr() }
#[no_mangle] pub extern "C" fn fluids_flags_ptr() -> *mut u8 { fluids().w.flags.as_mut_ptr() }
#[no_mangle] pub extern "C" fn fluids_special_ptr() -> *mut u16 { fluids().w.special.as_mut_ptr() }
#[no_mangle] pub extern "C" fn fluids_stage_ptr() -> *mut u16 { fluids().w.stage.as_mut_ptr() }
#[no_mangle] pub extern "C" fn fluids_ops_ptr() -> *const i32 { fluids().out_ops.as_ptr() }
#[no_mangle] pub extern "C" fn fluids_meta_ptr() -> *const i32 { fluids().out_meta.as_ptr() }
#[no_mangle] pub extern "C" fn fluids_flow_out_ptr() -> *const f64 { fluids().out_flow.as_ptr() }

#[no_mangle] pub extern "C" fn fluids_clear_world() { fluids().w.clear_world(); }
#[no_mangle] pub extern "C" fn fluids_put_uniform(cx: i32, cy: i32, cz: i32, raw_id: u32) { fluids().w.put_uniform(cx, cy, cz, raw_id as u16); }
#[no_mangle] pub extern "C" fn fluids_put_unloaded(cx: i32, cy: i32, cz: i32) { fluids().w.put_unloaded(cx, cy, cz); }
#[no_mangle] pub extern "C" fn fluids_put_raw(cx: i32, cy: i32, cz: i32, map_base: u32) { fluids().w.put_raw(cx, cy, cz, map_base != 0); }
#[no_mangle] pub extern "C" fn fluids_set_cell(x: i32, y: i32, z: i32, raw_id: i32) { fluids().w.set_cell(x, y, z, raw_id); }

/// 1:1 port of src/fluids.js `lavaContact(game, x, y, z)` (when waterlogged is empty).
/// Returns STATUS_OK (meta[1] = 1 if hardened, op[0] has OP_HARDEN), STATUS_NEED_SECTION, or STATUS_UNLOADED.
#[no_mangle]
pub extern "C" fn fluids_lava_contact(x: i32, y: i32, z: i32) -> i32 {
    let st = fluids();
    if let Some((mcx, mcy, mcz)) = st.w.check_box(x - 1, x + 1, y - 1, y + 1, z - 1, z + 1) {
        st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
        return STATUS_NEED_SECTION;
    }
    let id = st.w.get_cell(x, y, z);
    if id < 0 {
        st.out_meta = [STATUS_UNLOADED, 0, 0, 0];
        return STATUS_UNLOADED;
    }
    match st.w.check_lava_contact(x, y, z, id) {
        Err(()) => {
            st.out_meta = [STATUS_UNLOADED, 0, 0, 0];
            STATUS_UNLOADED
        }
        Ok(Some(mat)) => {
            let mut n = 0usize;
            push_op(&mut st.out_ops, &mut n, OP_HARDEN, x, y, z, mat, id);
            st.out_meta = [STATUS_OK, 1, 0, 0];
            STATUS_OK
        }
        Ok(None) => {
            st.out_meta = [STATUS_OK, 0, 0, 0];
            STATUS_OK
        }
    }
}

/// 1:1 port of src/fluids.js `tickFluid(game, x, y, z)` (when waterlogged is empty).
/// Returns STATUS_OK with op count in meta[1], STATUS_NEED_SECTION, or STATUS_UNLOADED.
#[no_mangle]
pub extern "C" fn fluids_tick(x: i32, y: i32, z: i32, dim: i32) -> i32 {
    let st = fluids();
    // Pre-check the cell's own section first so non-fluid cells return immediately in O(1)
    if let Some((mcx, mcy, mcz)) = st.w.check_box(x, x, y, y, z, z) {
        st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
        return STATUS_NEED_SECTION;
    }
    let id = st.w.get_cell(x, y, z);
    if id < 0 {
        st.out_meta = [STATUS_UNLOADED, 0, 0, 0];
        return STATUS_UNLOADED;
    }
    let fl = st.w.fluid_of(id);
    if fl == FLUID_NONE {
        st.out_meta = [STATUS_OK, 0, 0, 0];
        return STATUS_OK;
    }

    let reach = if fl == FLUID_LAVA && dim != 1 { 2 } else { 4 };
    let r1 = reach + 1;
    if let Some((mcx, mcy, mcz)) = st.w.check_box(x - r1, x + r1, y - 1, y + 1, z - r1, z + r1) {
        st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
        return STATUS_NEED_SECTION;
    }

    let w = &st.w;
    let ops = &mut st.out_ops;
    let mut n_ops = 0usize;

    let max_lvl = if fl == FLUID_LAVA { if dim == 1 { 7 } else { 3 } } else { 7 };

    // 1. Lava contact
    if fl == FLUID_LAVA {
        match w.check_lava_contact(x, y, z, id) {
            Err(()) => { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
            Ok(Some(mat)) => {
                push_op(ops, &mut n_ops, OP_HARDEN, x, y, z, mat, id);
                st.out_meta = [STATUS_OK, n_ops as i32, 0, 0];
                return STATUS_OK;
            }
            Ok(None) => {}
        }
    }

    let mut level = w.flow_of(id);

    // 2. Bubble columns in water sources
    if fl == FLUID_WATER && level == 0 {
        let below = w.get_cell(x, y - 1, z);
        if below < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
        let ash = w.special[S_ASHSOIL];
        let ss = w.special[S_SOUL_SILT];
        let mag = w.special[S_MAGMA_ROCK];
        let bf = if (below as usize) < N { w.flags[below as usize] } else { 0 };
        let want = if (ash != UNLOADED && below == ash as i32)
            || (ss != UNLOADED && below == ss as i32)
            || (bf & F_BUBBLE_RISE) != 0
        {
            w.special[S_BUBBLE_RISE] as i32
        } else if (mag != UNLOADED && below == mag as i32) || (bf & F_BUBBLE_SINK) != 0 {
            w.special[S_BUBBLE_SINK] as i32
        } else {
            w.special[0] as i32 // B.water
        };
        if want != id {
            push_op(ops, &mut n_ops, OP_SET, x, y, z, want, id);
            st.out_meta = [STATUS_OK, n_ops as i32, 0, 0];
            return STATUS_OK;
        }
    }

    // 3. Recompute flowing level from neighbors
    if level != 0 {
        let mut nl: i32 = 99;
        let mut sources: i32 = 0;
        let up = w.get_cell(x, y + 1, z);
        if up < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
        let up_same = w.fluid_of(up) == fl;
        if up_same {
            nl = 8;
        } else {
            for &(dx, dz) in &H4 {
                let nb = w.get_cell(x + dx, y, z + dz);
                if nb < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
                if w.fluid_of(nb) != fl { continue; }
                let nb_lvl = w.flow_of(nb);
                if nb_lvl == 0 { sources += 1; }
                let l = if nb_lvl == 8 { 0 } else { nb_lvl };
                if l + 1 < nl { nl = l + 1; }
            }
            if fl == FLUID_WATER && sources >= 2 {
                let below = w.get_cell(x, y - 1, z);
                if below < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
                let solid_nonliq = (below as usize) < N && (w.flags[below as usize] & F_SOLID_NONLIQ) != 0;
                let below_src = w.fluid_of(below) != FLUID_NONE && w.flow_of(below) == 0;
                if solid_nonliq || below_src { nl = 0; }
            }
        }
        if nl > max_lvl && !up_same {
            push_op(ops, &mut n_ops, OP_SET, x, y, z, 0, id);
            st.out_meta = [STATUS_OK, n_ops as i32, 0, 0];
            return STATUS_OK;
        }
        if nl != level {
            push_op(ops, &mut n_ops, OP_SET, x, y, z, w.id_for(fl, nl), id);
            level = nl;
        }
    }

    // 4. Down first
    let by = y - 1;
    let below = w.get_cell(x, by, z);
    if below < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
    if fl == FLUID_LAVA && w.fluid_of(below) == FLUID_WATER {
        push_op(ops, &mut n_ops, OP_HARDEN, x, by, z, w.special[S_STONE] as i32, below);
        st.out_meta = [STATUS_OK, n_ops as i32, 0, 0];
        return STATUS_OK;
    }
    if w.passable(below, fl) {
        let fall_id = w.id_for(fl, 8);
        if w.fluid_of(below) != fl {
            push_op(ops, &mut n_ops, OP_WASH_SET, x, by, z, fall_id, below);
        } else if below != fall_id {
            push_op(ops, &mut n_ops, OP_SET, x, by, z, fall_id, below);
        }
        let mut src = 0;
        for &(dx, dz) in &H4 {
            let nb = w.get_cell(x + dx, y, z + dz);
            if nb < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
            if w.fluid_of(nb) == fl && w.flow_of(nb) == 0 { src += 1; }
        }
        if src < 3 {
            st.out_meta = [STATUS_OK, n_ops as i32, 0, 0];
            return STATUS_OK;
        }
    } else if level != 0 && w.fluid_of(below) == fl {
        st.out_meta = [STATUS_OK, n_ops as i32, 0, 0];
        return STATUS_OK;
    }

    // 5. Sideways spread with slope finding
    let next = if level == 8 { 1 } else { level + 1 };
    if next > max_lvl {
        st.out_meta = [STATUS_OK, n_ops as i32, 0, 0];
        return STATUS_OK;
    }
    let mut dist = [1000i32; 4];
    let mut best = 1000i32;
    let mut nb_ids = [0i32; 4];
    for i in 0..4 {
        let (dx, dz) = H4[i];
        let (nx, nz) = (x + dx, z + dz);
        let t = w.get_cell(nx, y, nz);
        if t < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
        nb_ids[i] = t;
        if !w.passable(t, fl) { continue; }
        let tb = w.get_cell(nx, y - 1, nz);
        if tb < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
        let d = if w.passable(tb, fl) {
            0
        } else {
            match w.slope_dist(nx, y, nz, 1, i as i32, reach, fl) {
                Ok(v) => v,
                Err(()) => { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
            }
        };
        dist[i] = d;
        if d < best { best = d; }
    }

    let next_id = w.id_for(fl, next);
    for i in 0..4 {
        let t = nb_ids[i];
        if !w.passable(t, fl) || (best < 1000 && dist[i] != best) { continue; }
        let (dx, dz) = H4[i];
        let (nx, nz) = (x + dx, z + dz);
        if w.fluid_of(t) == fl {
            let tl = w.flow_of(t);
            if tl == 8 || tl <= next { continue; }
            push_op(ops, &mut n_ops, OP_SET, nx, y, nz, next_id, t);
        } else {
            push_op(ops, &mut n_ops, OP_WASH_SET, nx, y, nz, next_id, t);
        }
    }

    st.out_meta = [STATUS_OK, n_ops as i32, 0, 0];
    STATUS_OK
}

/// 1:1 port of src/fluids.js `flowVector(game, x, y, z)` (when waterlogged is empty).
/// out_flow = [has_flow, vx, vz, down, fluid_code, id_or_level_packed]
#[no_mangle]
pub extern "C" fn fluids_flow_vector(x: i32, y: i32, z: i32) -> i32 {
    let st = fluids();
    if let Some((mcx, mcy, mcz)) = st.w.check_box(x - 1, x + 1, y, y, z - 1, z + 1) {
        st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
        return STATUS_NEED_SECTION;
    }
    let w = &st.w;
    let id = w.get_cell(x, y, z);
    if id < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
    let fl = w.fluid_of(id);
    if fl == FLUID_NONE {
        st.out_flow[0] = 0.0;
        st.out_meta = [STATUS_OK, 0, 0, 0];
        return STATUS_OK;
    }
    let lvl = w.flow_of(id);
    let me = if lvl == 8 { 0 } else { lvl };
    let mut vx = 0i32;
    let mut vz = 0i32;
    for &(dx, dz) in &H4 {
        let nb = w.get_cell(x + dx, y, z + dz);
        if nb < 0 { st.out_meta = [STATUS_UNLOADED, 0, 0, 0]; return STATUS_UNLOADED; }
        let d = if w.fluid_of(nb) == fl {
            let nl = w.flow_of(nb);
            if nl == 8 { 0 } else { nl }
        } else if w.passable(nb, fl) {
            me + 1
        } else {
            continue;
        };
        vx += dx * (d - me);
        vz += dz * (d - me);
    }
    let vxf = vx as f64;
    let vzf = vz as f64;
    let l = vxf.hypot(vzf);
    st.out_flow = [
        1.0,
        if l != 0.0 { vxf / l } else { 0.0 },
        if l != 0.0 { vzf / l } else { 0.0 },
        if lvl == 8 { 1.0 } else { 0.0 },
        fl as f64,
        ((lvl as i32) | (id << 8)) as f64,
    ];
    st.out_meta = [STATUS_OK, 0, 0, 0];
    STATUS_OK
}
