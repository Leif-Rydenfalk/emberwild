// Villager work, crafting, clearing, and autonomous settlement expansion powered by Rust/WASM
// (core/src/villagers.rs via src/core/core.js). Falls back cleanly to pure JS if WASM is not loaded.
//
// Responsibilities:
//   - Batch utility scheduling & spatial peer/task assignment (villScheduleBatch, villSpatialAssign)
//   - Fast local 3D voxel A* pathing (villPathFind)
//   - Spiral flatness site search (villFindSite)
//   - Procedural expansion build jobs: walls, yards, watch posts, workshops, farm terraces, paths, clear plots
//   - Real village crafting (wood + stone -> craft stock) and plot clearing chores
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import {
  hasVillagers, villScheduleBatch, villSpatialAssign,
  villPathGrid, villPathFind, villSiteGrid, villFindSite, villPlanStructure, villSurveyScan,
  hasVillThreat, villThreatCompute, villThreatSafest, villThreatPatrol,
} from '../core/core.js';
import { groundAt } from './build.js';
import { chooseAction, tickNeeds, freshNeeds, isGuard } from './needs.js';
import { astar } from './path.js';

// ---------- Enum mirrors (must match core/src/villagers.rs) ----------
export const ACTION_NAMES = [
  'wander', 'flee', 'defend', 'sleep', 'shelter', 'eat', 'rest', 'work',
  'farm', 'chop', 'mine', 'build', 'haul', 'cook', 'repair', 'light',
  'craft', 'clear', 'socialize', 'trade_folk',
];
export const ACTION_IDS = Object.fromEntries(ACTION_NAMES.map((n, i) => [n, i]));

export const PROF_IDS = {
  none: 0, farmer: 1, shepherd: 2, fisherman: 3, butcher: 4, mason: 5,
  toolsmith: 6, weaponsmith: 7, armorer: 8, fletcher: 9, leatherworker: 10,
  cleric: 11, librarian: 12, cartographer: 13,
};

export const PLAN_KINDS = {
  wall: 0, yard: 1, watch_post: 2, path: 3, clear_plot: 4, workshop: 5, farm_terrace: 6, gatehouse: 7, silo: 8,
};

// Survey bitmask flags (match core/src/villagers.rs)
export const SURV_TREE = 1 << 0;
export const SURV_ROCK = 1 << 1;
export const SURV_BRUSH = 1 << 2;
export const SURV_DARK = 1 << 3;

// Site grid flags (match core/src/villagers.rs)
const SITE_NATURAL = 1 << 0;
const SITE_LIQUID = 1 << 1;
const SITE_CLAIMED = 1 << 2;
const SITE_TAKEN = 1 << 3;
const SITE_SOLID_ABOVE = 1 << 4;

// Voxel path cell codes (match core/src/villagers.rs)
const CELL_AIR = 0;
const CELL_FLOOR = 1;
const CELL_DOOR = 2;
const CELL_HAZARD = 3;
const CELL_WALL = 4;
const CELL_AVOID = 5;

const nameOf = id => BLOCKS[id]?.name || '';
const isNaturalGround = id => /^(grass|dirt|snowy_grass|coarse_dirt|podzol|sand|red_sand|gravel|mud)$/.test(nameOf(id));
const isDoor = id => !!BLOCKS[id]?.door || /door/.test(nameOf(id));
const isFullFloor = id => {
  const d = BLOCKS[id];
  if (!d || !d.solid || d.liquid || /fence|wall/.test(d.name)) return false;
  return d.shape !== 'boxes' || (d.boxes || []).some(b => b[0] <= 0 && b[2] <= 0 && b[3] >= 16 && b[5] >= 16);
};
const isBrush = id => id > 0 && (/tall_grass|fern|flower|shrub|bush|dead_bush|mushroom|vine|snow_layer|bramble/.test(nameOf(id)) || (BLOCKS[id]?.replaceable && !BLOCKS[id]?.liquid));

// ---------- Biome & prosperity palette mapping for Rust abstract block roles ----------
export function paletteFor(biome = 'plains', prosperity = 0.4) {
  const b = String(biome || 'plains').toLowerCase();
  const cold = /pine|taiga|snow|tundra|frost/.test(b);
  const birch = /birch|meadow/.test(b);
  const arid = /desert|savanna|mesa|badlands/.test(b);
  const lush = prosperity >= 0.55;

  const log = (cold ? B.pine_log : birch ? B.birch_log : B.oak_log) ?? B.oak_log;
  const plank = (cold ? B.pine_planks : birch ? B.birch_planks : B.oak_planks) ?? B.oak_planks;
  const stoneBase = (arid ? B.sandstone : lush ? B.stone_bricks : B.cobblestone) ?? B.cobblestone;
  const stoneBrick = (arid ? B.sandstone : B.stone_bricks ?? B.cobblestone) ?? stoneBase;
  const slab = B.oak_slab ?? B.stone_slab ?? plank;
  const fence = B.oak_fence ?? B.cobblestone_wall ?? plank;
  const doorBot = B.oak_door_b ?? B.oak_door ?? 0;
  const doorTop = B.oak_door_t ?? 0;
  const torch = B.torch ?? B.lantern ?? 0;
  const lantern = (lush ? (B.lantern ?? B.old_lantern) : (B.old_lantern ?? B.lantern)) ?? torch;
  const chest = B.chest ?? B.barrel ?? plank;
  const craftStation = B.crafting_table ?? B.smithing_table ?? B.anvil ?? plank;
  const hearth = B.campfire ?? B.kiln ?? torch;
  const path = B.trodden_path ?? B.gravel ?? B.cobblestone;
  const bridge = plank ?? B.cobblestone;
  const farmland = B.farmland ?? B.dirt;
  const water = B.water ?? 0;
  const crop = B.wheat_0 ?? B.carrots_0 ?? 0;
  const ladder = B.ladder ?? 0;

  return [
    0,            // 0  ROLE_CLEAR
    stoneBase,    // 1  ROLE_STONE_BASE
    stoneBrick,   // 2  ROLE_STONE_BRICK
    log,          // 3  ROLE_LOG
    plank,        // 4  ROLE_PLANK
    slab,         // 5  ROLE_SLAB
    fence,        // 6  ROLE_FENCE
    doorBot,      // 7  ROLE_DOOR_BOT
    doorTop,      // 8  ROLE_DOOR_TOP
    torch,        // 9  ROLE_TORCH
    lantern,      // 10 ROLE_LANTERN
    chest,        // 11 ROLE_CHEST
    craftStation, // 12 ROLE_CRAFT_STATION
    hearth,       // 13 ROLE_HEARTH
    path,         // 14 ROLE_PATH
    bridge,       // 15 ROLE_BRIDGE
    farmland,     // 16 ROLE_FARMLAND
    water,        // 17 ROLE_WATER
    crop,         // 18 ROLE_CROP
    ladder,       // 19 ROLE_LADDER
  ];
}

// ---------- 1. Batch Utility Scheduler & Spatial Assignment (Rust/WASM with JS fallback) ----------
const CTX_BUF = new Float32Array(24);
let FOLK_BUF = new Float32Array(64 * 16);
let POS_BUF = new Float32Array(64 * 4);
let TASK_BUF = new Float32Array(64 * 5);

const NEED_CODE = { wood: 1, stone: 2, craft: 3 };

// entries: [{ v, e, threat, place, others, full, carryNeeded, inside, hurt }]
// tasks:   [{ x, y, z, actName, priority, ref }]
export function scheduleVillageBatch(sCtx, entries, tasks = [], dt = 10) {
  const n = entries.length;
  if (!n) return { wasm: false, assigned: 0 };

  if (hasVillagers()) {
    if (FOLK_BUF.length < n * 16) FOLK_BUF = new Float32Array(n * 16);
    if (POS_BUF.length < n * 4) POS_BUF = new Float32Array(n * 4);
    const m = tasks.length;
    if (TASK_BUF.length < m * 5) TASK_BUF = new Float32Array(Math.max(1, m) * 5);

    CTX_BUF.fill(0);
    CTX_BUF[0] = sCtx.time ?? 6000;
    CTX_BUF[1] = sCtx.dusk ? 1 : 0;
    CTX_BUF[2] = sCtx.food || 0;
    CTX_BUF[3] = sCtx.wood || 0;
    CTX_BUF[4] = sCtx.stone || 0;
    CTX_BUF[5] = sCtx.craft || 0;
    CTX_BUF[6] = sCtx.raw || 0;
    CTX_BUF[7] = sCtx.build ? 1 : 0;
    CTX_BUF[8] = NEED_CODE[sCtx.buildNeeds] || 0;
    CTX_BUF[9] = sCtx.fields || 0;
    CTX_BUF[10] = sCtx.trees || 0;
    CTX_BUF[11] = sCtx.rocks || 0;
    CTX_BUF[12] = sCtx.dark || 0;
    CTX_BUF[13] = sCtx.torches ? 1 : 0;
    CTX_BUF[14] = sCtx.damaged || 0;
    CTX_BUF[15] = sCtx.pot ? 1 : 0;
    CTX_BUF[16] = sCtx.seats || 0;
    CTX_BUF[17] = sCtx.clearSpots || 0;
    CTX_BUF[18] = sCtx.craftNeed ? 1 : 0;
    CTX_BUF[19] = dt;
    CTX_BUF[20] = sCtx.buildStepsLeft || 0;
    CTX_BUF[21] = sCtx.storm > 0 ? Math.min(1, sCtx.storm) : 0;

    for (let i = 0; i < n; i++) {
      const it = entries[i], v = it.v;
      const nd = v.n || (v.n = freshNeeds(v.seed));
      const b = i * 16;
      FOLK_BUF[b] = nd.food;
      FOLK_BUF[b + 1] = nd.rest;
      FOLK_BUF[b + 2] = nd.safety;
      FOLK_BUF[b + 3] = nd.comfort;
      FOLK_BUF[b + 4] = nd.work;
      FOLK_BUF[b + 5] = nd.company;
      FOLK_BUF[b + 6] = PROF_IDS[v.prof || 'none'] ?? 0;
      const flags = (v.baby ? 1 : 0) | (v.simple ? 2 : 0) | (isGuard(v) ? 4 : 0)
        | (v.work ? 8 : 0) | (v.want ? 16 : 0) | (it.hurt ? 32 : 0) | (it.inside ? 64 : 0);
      FOLK_BUF[b + 7] = flags;
      FOLK_BUF[b + 8] = ACTION_IDS[v.act?.name || 'wander'] ?? 0;
      FOLK_BUF[b + 9] = it.threat || 0;
      FOLK_BUF[b + 10] = it.place ?? 0.5;
      FOLK_BUF[b + 11] = it.others || 0;
      FOLK_BUF[b + 12] = it.full || 0;
      FOLK_BUF[b + 13] = it.carryNeeded ? 1 : 0;
      const bm = bestMastery(v);
      FOLK_BUF[b + 14] = bm.actId;
      FOLK_BUF[b + 15] = bm.tier;
    }

    const res = villScheduleBatch(CTX_BUF, FOLK_BUF, n);
    if (res) {
      for (let i = 0; i < n; i++) {
        const it = entries[i], v = it.v, nd = v.n, nb = i * 6;
        nd.food = res.needs[nb];
        nd.rest = res.needs[nb + 1];
        nd.safety = res.needs[nb + 2];
        nd.comfort = res.needs[nb + 3];
        nd.work = res.needs[nb + 4];
        nd.company = res.needs[nb + 5];
        const actId = res.acts[i * 2];
        it.chosen = ACTION_NAMES[actId] || 'wander';
        it.score = res.acts[i * 2 + 1] / 1000;

        const pb = i * 4, pos = it.e?.pos;
        POS_BUF[pb] = pos?.x || 0;
        POS_BUF[pb + 1] = pos?.y || 0;
        POS_BUF[pb + 2] = pos?.z || 0;
        POS_BUF[pb + 3] = actId;
      }

      for (let t = 0; t < m; t++) {
        const tk = tasks[t], tb = t * 5;
        TASK_BUF[tb] = tk.x;
        TASK_BUF[tb + 1] = tk.y;
        TASK_BUF[tb + 2] = tk.z;
        TASK_BUF[tb + 3] = ACTION_IDS[tk.actName] ?? -1;
        TASK_BUF[tb + 4] = tk.priority ?? 1;
      }

      const sp = villSpatialAssign(POS_BUF, n, TASK_BUF, m, 3, 4.0);
      if (sp) {
        for (let i = 0; i < n; i++) {
          entries[i].othersOut = sp.peers[i * 2];
          const pi = sp.peers[i * 2 + 1];
          entries[i].peer = pi >= 0 ? entries[pi].e : null;
          const ti = sp.tasks[i];
          entries[i].task = ti >= 0 ? tasks[ti] : null;
        }
        return { wasm: true, assigned: sp.assigned };
      }
      return { wasm: true, assigned: 0 };
    }
  }

  // Pure JS fallback when WASM is unavailable
  const used = new Uint8Array(tasks.length);
  let assigned = 0;
  for (let i = 0; i < n; i++) {
    const it = entries[i], v = it.v;
    v.n ||= freshNeeds(v.seed);
    tickNeeds(v.n, { act: v.act?.name, threat: it.threat || 0, place: it.place ?? 0.5, others: it.others || 0 }, dt);
    const pick = chooseAction(v, { ...sCtx, threat: it.threat || 0, inside: !!it.inside, hurt: !!it.hurt, full: it.full || 0, carry: !!it.carryNeeded, others: it.others || 0 });
    it.chosen = pick.name;
    it.score = pick.score;
    it.othersOut = it.others || 0;
    it.peer = null;
    let bestT = -1, bestV = -Infinity;
    const pos = it.e?.pos || { x: 0, y: 0, z: 0 };
    for (let t = 0; t < tasks.length; t++) {
      if (used[t] || tasks[t].actName !== pick.name) continue;
      const tk = tasks[t];
      const d = Math.hypot(tk.x - pos.x, (tk.y - pos.y) * 2, tk.z - pos.z);
      const val = (tk.priority ?? 1) * 12 - d;
      if (val > bestV) { bestV = val; bestT = t; }
    }
    if (bestT >= 0) { used[bestT] = 1; it.task = tasks[bestT]; assigned++; }
    else it.task = null;
  }
  return { wasm: false, assigned };
}

// ---------- 2. Fast Local 3D Voxel A* Pathfinder (Rust/WASM with JS fallback) ----------
export function rustAstar(get, from, goal, maxExp = 600, reach = 1, avoid = null) {
  if (!hasVillagers()) return astar(get, from, goal, maxExp, reach + 0.5, avoid);
  const [sx, sy, sz] = from, [gx, gy, gz] = goal;
  const minX = Math.min(sx, gx) - 6, maxX = Math.max(sx, gx) + 6;
  const minZ = Math.min(sz, gz) - 6, maxZ = Math.max(sz, gz) + 6;
  const minY = Math.min(sy, gy) - 4, maxY = Math.max(sy, gy) + 5;
  const px = maxX - minX + 1, py = maxY - minY + 1, pz = maxZ - minZ + 1;
  // Cap local volume so packing stays tiny (far goals fall back to sparse astar)
  if (px > 40 || pz > 40 || py > 18 || px * py * pz > 18000) {
    return astar(get, from, goal, maxExp, reach + 0.5, avoid);
  }
  const grid = villPathGrid(px, py, pz);
  if (!grid) return astar(get, from, goal, maxExp, reach + 0.5, avoid);

  let o = 0;
  for (let y = 0; y < py; y++) {
    const wy = minY + y;
    for (let z = 0; z < pz; z++) {
      const wz = minZ + z;
      for (let x = 0; x < px; x++) {
        const wx = minX + x;
        const id = get(wx, wy, wz);
        let code = CELL_AIR;
        if (id < 0 || BLOCKS[id]?.liquid) code = CELL_HAZARD;
        else if (id > 0) {
          if (isDoor(id)) code = CELL_DOOR;
          else if (isFullFloor(id)) code = CELL_FLOOR;
          else if (BLOCKS[id]?.solid) code = CELL_WALL;
        }
        if (code === CELL_AIR && avoid && avoid.size) {
          const k = ((wx + 32768) * 65536 + (wz + 32768)) * 512 + (wy + 128);
          if (avoid.has(k)) code = CELL_AVOID;
        }
        grid[o++] = code;
      }
    }
  }

  const r = villPathFind(sx - minX, sy - minY, sz - minZ, gx - minX, gy - minY, gz - minZ, maxExp, reach);
  if (!r || !r.count) return null;
  const out = [];
  for (let i = 0; i < r.count; i++) {
    out.push([r.waypoints[i * 3] + minX, r.waypoints[i * 3 + 1] + minY, r.waypoints[i * 3 + 2] + minZ]);
  }
  if (r.partial) out.partial = true;
  return out;
}

// ---------- 3. Site Grid & Fast Site Finder (Rust/WASM with JS fallback) ----------
export function fillSiteGrid(w, claims, bell, taken = [], r = 30, ticks = 0) {
  const ox = Math.floor(bell[0]) - r, oz = Math.floor(bell[2]) - r;
  const size = r * 2 + 1;
  const get = (x, y, z) => w.get(x, y, z);

  const g = hasVillagers() ? villSiteGrid(ox, oz, size, size) : { heights: new Int16Array(size * size), flags: new Uint8Array(size * size) };
  const { heights, flags } = g;
  heights.fill(-32768);
  flags.fill(0);

  for (let lz = 0; lz < size; lz++) {
    const wz = oz + lz;
    for (let lx = 0; lx < size; lx++) {
      const wx = ox + lx;
      const idx = lz * size + lx;
      const gy = groundAt(get, wx, wz, bell[1] + 14);
      if (gy === -Infinity) continue;
      heights[idx] = gy;
      const groundId = w.get(wx, gy, wz);
      const upId = w.get(wx, gy + 1, wz);
      let fl = 0;
      if (isNaturalGround(groundId)) fl |= SITE_NATURAL;
      if (BLOCKS[groundId]?.liquid || BLOCKS[upId]?.liquid) fl |= SITE_LIQUID;
      if (upId > 0 && BLOCKS[upId]?.solid && !isBrush(upId)) fl |= SITE_SOLID_ABOVE;
      if (claims && (claims.player(w, wx, gy, wz) || claims.player(w, wx, gy + 1, wz) || claims.claimed(w, wx, wz, 2, ticks))) fl |= SITE_CLAIMED;
      for (let ti = 0; ti < taken.length; ti++) {
        const b = taken[ti];
        if (wx >= b.x0 - 2 && wx <= b.x1 + 2 && wz >= b.z0 - 2 && wz <= b.z1 + 2) { fl |= SITE_TAKEN; break; }
      }
      flags[idx] = fl;
    }
  }
  return { ox, oz, size, heights, flags, wasm: hasVillagers() };
}

export function findExpansionSite(w, claims, bell, foot, { taken = [], r0 = 8, r1 = 28, seed = 1, ticks = 0 } = {}) {
  const grid = fillSiteGrid(w, claims, bell, taken, Math.min(34, r1 + 4), ticks);
  if (grid.wasm) {
    return villFindSite(Math.floor(bell[0]), Math.floor(bell[2]), foot, r0, r1, seed >>> 0);
  }
  // Pure JS fallback over the same grid
  const half = Math.max(1, foot >> 1);
  let best = null, bestScore = Infinity;
  for (let r = Math.max(4, r0); r <= r1; r += 3) {
    const n = Math.max(8, Math.round(r * 0.85));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + r * 0.37 + seed * 0.011;
      const wx = Math.round(bell[0] + Math.cos(a) * r), wz = Math.round(bell[2] + Math.sin(a) * r);
      let minY = Infinity, maxY = -Infinity, cy = 0, ok = true;
      for (let dx = -(half + 1); dx <= half + 1 && ok; dx++) for (let dz = -(half + 1); dz <= half + 1 && ok; dz++) {
        const lx = wx + dx - grid.ox, lz = wz + dz - grid.oz;
        if (lx < 0 || lz < 0 || lx >= grid.size || lz >= grid.size) { ok = false; break; }
        const idx = lz * grid.size + lx, gy = grid.heights[idx], fl = grid.flags[idx];
        if (gy === -32768 || (fl & (SITE_LIQUID | SITE_CLAIMED | SITE_TAKEN))) { ok = false; break; }
        if (Math.abs(dx) <= half && Math.abs(dz) <= half) {
          if (!(fl & SITE_NATURAL) || (fl & SITE_SOLID_ABOVE)) { ok = false; break; }
          if (gy < minY) minY = gy; if (gy > maxY) maxY = gy;
          if (dx === 0 && dz === 0) cy = gy;
        }
      }
      if (!ok || maxY - minY > 2) continue;
      const sc = (maxY - minY) * 20 + r;
      if (sc < bestScore) {
        bestScore = sc;
        const dx = bell[0] - wx, dz = bell[2] - wz;
        const door = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 1) : (dz > 0 ? 2 : 3);
        best = { x: wx, y: cy, z: wz, door };
      }
    }
  }
  return best;
}

// ---------- 4. Procedural Expansion Build Job Planner (Rust/WASM with JS fallback) ----------
export function planExpansionJob(g, s, kind, opts = {}) {
  const kindId = PLAN_KINDS[kind];
  if (kindId === undefined || !s?.bell || !g?.world) return null;
  const w = g.world, claims = opts.claims || g.villagers?.claims;
  const taken = opts.taken || [];
  const foot = kind === 'workshop' ? 9 : kind === 'farm_terrace' ? 7 : kind === 'yard' ? 7 : kind === 'gatehouse' ? 7 : kind === 'silo' ? 7 : kind === 'watch_post' ? 5 : 5;

  let cx = opts.x, cy = opts.y, cz = opts.z;
  let dx = opts.dx ?? 1, dz = opts.dz ?? 0;
  let p0 = opts.p0 ?? (kind === 'wall' ? 5 : kind === 'yard' ? 3 : kind === 'watch_post' ? 5 : kind === 'clear_plot' ? 3 : 4);
  let p1 = opts.p1 ?? (kind === 'wall' ? 4 : 0);

  if (kind === 'path') {
    cx = opts.from?.[0] ?? s.bell[0];
    cy = opts.from?.[1] ?? (s.bell[1] - 1);
    cz = opts.from?.[2] ?? s.bell[2];
    p0 = opts.to?.[0] ?? (cx + 12);
    p1 = opts.to?.[2] ?? cz;
    dx = p0 - cx; dz = p1 - cz;
    fillSiteGrid(w, claims, s.bell, [], 34, g.ticks | 0);
  } else if (cx === undefined || cz === undefined) {
    const site = findExpansionSite(w, claims, s.bell, foot, { taken, r0: opts.r0 ?? 10, r1: opts.r1 ?? 28, seed: opts.seed ?? ((s.vx?.jobs?.length || 0) * 19 + 7), ticks: g.ticks | 0 });
    if (!site) return null;
    cx = site.x; cy = site.y; cz = site.z;
    dx = cx - s.bell[0]; dz = cz - s.bell[2];
  } else {
    fillSiteGrid(w, claims, s.bell, taken, 32, g.ticks | 0);
    if (cy === undefined) cy = groundAt((ax, ay, az) => w.get(ax, ay, az), cx, cz, s.bell[1] + 10);
    if (cy === -Infinity) return null;
  }

  const pal = paletteFor(opts.biome || 'plains', s.vx?.prosperity ?? 0.4);
  const steps = [];
  if (hasVillagers()) {
    const plan = villPlanStructure(kindId, cx, cy, cz, dx, dz, p0, p1);
    if (plan && plan.count > 0) {
      for (let i = 0; i < plan.count; i++) {
        const b = i * 4;
        const x = plan.steps[b], y = plan.steps[b + 1], z = plan.steps[b + 2], role = plan.steps[b + 3];
        const blk = pal[role] ?? 0;
        if (role !== 0 && !blk) continue;
        if (w.get(x, y, z) === blk) continue;
        steps.push([x, y, z, blk]);
      }
    }
  } else {
    // Minimal JS fallback when WASM is off
    const r = Math.max(2, Math.min(4, p0));
    const wallBlk = pal[1] || B.cobblestone, postBlk = pal[3] || B.oak_log, pathBlk = pal[14] || B.gravel;
    if (kind === 'clear_plot') {
      for (let ox = -r; ox <= r; ox++) for (let oz = -r; oz <= r; oz++) for (let yy = cy + 3; yy >= cy + 1; yy--) if (w.get(cx + ox, yy, cz + oz) !== 0) steps.push([cx + ox, yy, cz + oz, 0]);
    } else if (kind === 'path') {
      const n = Math.max(2, Math.max(Math.abs(p0 - cx), Math.abs(p1 - cz)));
      for (let k = 1; k < n; k++) steps.push([Math.round(cx + (p0 - cx) * k / n), cy, Math.round(cz + (p1 - cz) * k / n), pathBlk]);
    } else {
      for (let ox = -r; ox <= r; ox++) for (let oz = -r; oz <= r; oz++) {
        if (Math.abs(ox) === r || Math.abs(oz) === r) steps.push([cx + ox, cy + 1, cz + oz, ox === r && oz === r ? postBlk : wallBlk]);
      }
    }
  }
  if (!steps.length) return null;

  const half = Math.max(2, foot >> 1);
  const box = kind === 'path' || kind === 'clear_plot' ? null : { x0: cx - half, z0: cz - half, x1: cx + half, z1: cz + half, y: cy };
  return {
    id: `exp:${kind}:${s.id}:${(s.vx?.jobs?.length || 0)}:${g.ticks | 0}`,
    kind: 'expand',
    role: kind,
    box,
    y: cy,
    door: box ? [cx, cy + 1, cz] : null,
    steps,
    i: 0,
    ap: 0,
    placed: 0,
    skipped: 0,
    scaffold: [],
    done: false,
    beds: 0,
  };
}

// ---------- Autonomous Settlement Expansion Progression ----------
export const EXPAND = { retry: 1600, maxWalls: 4, maxWatch: 2, maxTerraces: 2 };
export function chooseExpansion(s) {
  const vx = s?.vx;
  if (!vx || !vx.founded || s.dormant || vx.econ) return null;
  if ((vx.jobs || []).some(j => (j.kind === 'expand' || j.kind === 'house') && !j.done)) return null;
  const adults = (s.folk || []).filter(v => v.alive && !v.baby).length;
  const houses = (vx.jobs || []).filter(j => j.done && j.kind === 'house').length;
  const doneOf = role => (vx.jobs || []).filter(j => j.done && j.kind === 'expand' && j.role === role).length;
  const p = vx.prosperity || 0;

  const bulk = (vx.stock?.wood || 0) + (vx.stock?.stone || 0) + (vx.stock?.raw || 0);
  if (adults >= 3 && houses >= 1 && doneOf('yard') < 1) return 'yard';
  if (adults >= 4 && doneOf('yard') >= 1 && bulk >= 80 && doneOf('wall') < 2 && doneOf('silo') < 1) return 'silo';
  if (adults >= 4 && doneOf('farm_terrace') < Math.min(EXPAND.maxTerraces, 1 + Math.floor(adults / 6))) return 'farm_terrace';
  if (adults >= 5 && p >= 0.42 && doneOf('workshop') < 1) return 'workshop';
  if (adults >= 5 && doneOf('watch_post') < Math.min(EXPAND.maxWatch, 1 + Math.floor(adults / 9))) return 'watch_post';
  if (adults >= 6 && p >= 0.48 && doneOf('wall') < Math.min(EXPAND.maxWalls, 1 + Math.floor((adults - 4) / 2))) return 'wall';
  if (adults >= 6 && doneOf('wall') >= 2 && doneOf('gatehouse') < 1) return 'gatehouse';
  if (adults >= 4 && doneOf('yard') >= 1 && bulk >= 80 && doneOf('silo') < 1) return 'silo';
  return null;
}

export function planNextExpansion(g, s, { claims, taken = [], biome = 'plains' } = {}) {
  const vx = s?.vx;
  if (!vx || (g.ticks | 0) < (vx.nextExpand || 0)) return null;
  const kind = chooseExpansion(s);
  if (!kind) return null;
  vx.nextExpand = (g.ticks | 0) + EXPAND.retry;
  const job = planExpansionJob(g, s, kind, { claims, taken, biome });
  if (!job) return null;
  vx.jobs.push(job);
  if (kind === 'farm_terrace' && job.box) {
    (vx.fields ||= []).push({ x: (job.box.x0 + job.box.x1) >> 1, y: job.y, z: (job.box.z0 + job.box.z1) >> 1 });
  }
  g.events?.emit?.('folk', 'expand', s.id, kind, job.id);
  return job;
}

// ---------- Real Crafting & Clearing Chores ----------
export const CRAFT_WOOD = 2, CRAFT_STONE = 2, CRAFT_OUT = 3;
export function doCraft(stock) {
  if (!stock || (stock.wood || 0) < CRAFT_WOOD || (stock.stone || 0) < CRAFT_STONE) return 0;
  stock.wood -= CRAFT_WOOD;
  stock.stone -= CRAFT_STONE;
  stock.craft = (stock.craft || 0) + CRAFT_OUT;
  return CRAFT_OUT;
}

export function findClearSpot(w, claims, at, r = 20, tries = 16, rnd = Math.random) {
  for (let k = 0; k < tries; k++) {
    const x = Math.round(at[0] + (rnd() * 2 - 1) * r), z = Math.round(at[2] + (rnd() * 2 - 1) * r);
    const y = groundAt((a, b, c) => w.get(a, b, c), x, z, at[1] + 8);
    if (y === -Infinity) continue;
    const up = w.get(x, y + 1, z);
    if (isBrush(up) && claims?.free(w, x, y + 1, z) !== false) return [x, y + 1, z];
  }
  return null;
}

export function doClear(w, claims, at) {
  const [x, y, z] = at;
  const id = w.get(x, y, z);
  if (id <= 0 || claims?.free(w, x, y, z) === false) return { wood: 0, stone: 0 };
  if (!isBrush(id) && !/_log$/.test(nameOf(id))) return { wood: 0, stone: 0 };
  w.set(x, y, z, 0);
  claims?.mark?.(x, y, z);
  return { wood: /_log$/.test(nameOf(id)) ? 2 : 1, stone: 0 };
}

// ---------- 5. Fast Rust/WASM Village Terrain Survey (1:1 parity with JS fallback) ----------
// O(1) block-class LUT: bit 0 = natural ground, bit 1 = log, bit 2 = surface rock, bit 3 = brush, bit 4 = light>=10, bit 5 = solid+opaque
const BCLASS = new Uint8Array(65536);
const BCLASS_OK = new Uint8Array(65536);
function blockClass(id) {
  if (id <= 0 || id >= 65536) return 0;
  if (BCLASS_OK[id]) return BCLASS[id];
  const d = BLOCKS[id];
  let c = 0;
  if (d) {
    const n = d.name || '';
    if (isNaturalGround(id)) c |= 1;
    if (/_log$/.test(n) && !d.leaves) c |= 2;
    if (/^(stone|cobblestone|sandstone|granite|andesite|diorite|tuff|duskstone|slate|cobbled_duskstone|red_sandstone)$/.test(n)) c |= 4;
    if (isBrush(id)) c |= 8;
    if ((d.light || 0) >= 10) c |= 16;
    if (d.solid && d.opaque) c |= 32;
  }
  BCLASS[id] = c; BCLASS_OK[id] = 1;
  return c;
}

export function surveyVillageFast(w, claims, bell, taken = [], { r = 20, maxTrees = 4, maxRocks = 2, maxClear = 4, maxDark = 2 } = {}) {
  const bx = Math.floor(bell[0]), by = Math.floor(bell[1]), bz = Math.floor(bell[2]);
  const ox = bx - r, oz = bz - r, size = r * 2 + 1;
  const get = (x, y, z) => w.get(x, y, z);
  const useW = hasVillagers();
  const grid = useW ? villSiteGrid(ox, oz, size, size) : { heights: new Int16Array(size * size), flags: new Uint8Array(size * size), kinds: new Uint8Array(size * size) };
  const heights = grid.heights, kinds = grid.kinds || new Uint8Array(size * size);
  heights.fill(-32768);
  kinds.fill(0);

  // Fill compact 2D surface height + resource bitmask grid
  for (let lz = 0; lz < size; lz++) {
    const wz = oz + lz;
    for (let lx = 0; lx < size; lx++) {
      const wx = ox + lx, idx = lz * size + lx;
      const gy = groundAt(get, wx, wz, by + 10);
      if (gy === -Infinity) continue;
      heights[idx] = gy;
      const gId = w.get(wx, gy, wz), uId = w.get(wx, gy + 1, wz);
      const gc = blockClass(gId), uc = blockClass(uId);
      let k = 0;
      const freeUp = !claims || claims.free(w, wx, gy + 1, wz);
      const freeG = !claims || claims.free(w, wx, gy, wz);
      if ((uc & 2) && (gc & 1) && freeUp) k |= SURV_TREE;
      if ((gc & 4) && freeG && !taken.some(b => wx >= b.x0 - 2 && wx <= b.x1 + 2 && wz >= b.z0 - 2 && wz <= b.z1 + 2)) k |= SURV_ROCK;
      if ((uc & 8) && freeUp) k |= SURV_BRUSH;
      if (uId === 0 && (gc & 32) && freeUp && (Math.abs(wx - bx) <= 10 && Math.abs(wz - bz) <= 10) && !(uc & 16)) {
        // Check immediate 4-block cardinal neighbours for a bright torch/lantern
        let lit = false;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
          if (blockClass(w.get(wx + dx, gy + 1, wz + dz)) & 16) { lit = true; break; }
        }
        if (!lit) k |= SURV_DARK;
      }
      kinds[idx] = k;
    }
  }

  const out = { trees: [], rocks: [], clear: [], dark: [], wasm: false };
  if (useW && grid.kinds) {
    const res = villSurveyScan(bx, bz, maxTrees, maxRocks, maxClear, maxDark);
    if (res) {
      out.wasm = true;
      for (let i = 0; i < res.count; i++) {
        const b = i * 4, pos = [res.items[b], res.items[b + 1], res.items[b + 2]], tag = res.items[b + 3];
        if (tag === 0) out.trees.push(pos);
        else if (tag === 1) out.rocks.push(pos);
        else if (tag === 2) out.clear.push(pos);
        else if (tag === 3) out.dark.push(pos);
      }
      return out;
    }
  }
  // Exact 1:1 pure JS fallback (identical clockwise Chebyshev ring scan order as Rust survey_scan)
  const maxR = Math.floor(size / 2) + 1;
  let nt = 0, nr = 0, nc = 0, nd = 0;
  for (let rr = 1; rr <= maxR; rr++) {
    if (nt >= maxTrees && nr >= maxRocks && nc >= maxClear && nd >= maxDark) break;
    for (let side = 0; side < 4; side++) {
      const steps = rr * 2;
      for (let s = 0; s < steps; s++) {
        const dx = side === 0 ? -rr + s : side === 1 ? rr : side === 2 ? rr - s : -rr;
        const dz = side === 0 ? -rr : side === 1 ? -rr + s : side === 2 ? rr : rr - s;
        const wx = bx + dx, wz = bz + dz, lx = wx - ox, lz = wz - oz;
        if (lx < 0 || lz < 0 || lx >= size || lz >= size) continue;
        const idx = lz * size + lx, gy = heights[idx];
        if (gy === -32768) continue;
        const k = kinds[idx]; if (!k) continue;
        if ((k & SURV_TREE) && nt < maxTrees) { out.trees.push([wx, gy + 1, wz]); nt++; }
        if ((k & SURV_ROCK) && nr < maxRocks) { out.rocks.push([wx, gy, wz]); nr++; }
        if ((k & SURV_BRUSH) && nc < maxClear) { out.clear.push([wx, gy + 1, wz]); nc++; }
        if ((k & SURV_DARK) && nd < maxDark) { out.dark.push([wx, gy + 1, wz]); nd++; }
      }
    }
  }
  return out;
}

// ---------- 6. Apprenticeship & Work Mastery Growth ----------
export const MASTERY_SKILLS = ['farm', 'chop', 'mine', 'build', 'craft', 'clear'];
export const MASTERY_PROF = { farm: 'farmer', chop: 'fletcher', mine: 'mason', build: 'mason', craft: 'toolsmith', clear: 'farmer' };

export function masteryTier(v, skill) {
  const xp = v?.mastery?.[skill] || 0;
  return xp >= 30 ? 3 : xp >= 15 ? 2 : xp >= 5 ? 1 : 0;
}

export function bestMastery(v) {
  let skill = null, xp = 0;
  const m = v?.mastery;
  if (m) {
    for (let i = 0; i < MASTERY_SKILLS.length; i++) {
      const k = MASTERY_SKILLS[i];
      if ((m[k] || 0) > xp) { xp = m[k]; skill = k; }
    }
  }
  const tier = xp >= 30 ? 3 : xp >= 15 ? 2 : xp >= 5 ? 1 : 0;
  return { skill, actId: skill ? (ACTION_IDS[skill] || 0) : 0, tier, xp };
}

export function gainMastery(v, skill, amount = 1, nearMaster = false) {
  if (!v || !MASTERY_SKILLS.includes(skill)) return 0;
  const m = v.mastery || (v.mastery = {});
  m[skill] = Math.min(100, (m[skill] || 0) + (nearMaster ? amount * 2 : amount));
  return masteryTier(v, skill);
}

export function masteryWait(baseTicks, v, skill) {
  const t = masteryTier(v, skill);
  return Math.max(4, Math.round(baseTicks * (1 - 0.15 * t)));
}

export function masteryBonus(v, skill) {
  return masteryTier(v, skill);
}

export function tryApprentice(v, master, skill) {
  if (!v || v.baby || v.simple || v.prof || !master || master === v) return { apprenticed: false, promoted: null };
  if (masteryTier(master, skill) < 2) return { apprenticed: false, promoted: null };
  gainMastery(v, skill, 1, true);
  let promoted = null;
  if ((v.mastery?.[skill] || 0) >= 10) {
    const prof = master.prof || MASTERY_PROF[skill] || null;
    if (prof) { v.prof = prof; promoted = prof; }
  }
  return { apprenticed: true, promoted };
}

// ---------- 7. Hauler Supply Chain Pickup ----------
export function transferToHauler(hauler, folkList, haulerPos, maxDist = 8) {
  if (!hauler || !folkList?.length || !haulerPos) return 0;
  const hInv = hauler.inv || (hauler.inv = { wood: 0, stone: 0, raw: 0 });
  if (hInv.wood + hInv.stone + hInv.raw >= 18) return 0;
  let best = null, bestLoad = 5, bestDist = maxDist;
  for (let i = 0; i < folkList.length; i++) {
    const it = folkList[i], o = it.v || it, pos = it.pos || it.e?.pos;
    if (!o || o === hauler || !o.alive || o.baby || o.act?.name === 'haul' || !o.inv || !pos) continue;
    const load = (o.inv.wood || 0) + (o.inv.stone || 0) + (o.inv.raw || 0);
    if (load < 6) continue;
    const d = Math.hypot(pos.x - haulerPos.x, pos.z - haulerPos.z);
    if (d <= maxDist && (load > bestLoad || (load === bestLoad && d < bestDist))) {
      best = o; bestLoad = load; bestDist = d;
    }
  }
  if (!best) return 0;
  const oi = best.inv;
  const moved = (oi.wood || 0) + (oi.stone || 0) + (oi.raw || 0);
  hInv.wood += oi.wood || 0;
  hInv.stone += oi.stone || 0;
  hInv.raw += oi.raw || 0;
  if (oi.crops) {
    hInv.crops ||= {};
    for (const [k, n] of Object.entries(oi.crops)) if (n > 0) hInv.crops[k] = (hInv.crops[k] || 0) + n;
    oi.crops = {};
  }
  oi.wood = 0; oi.stone = 0; oi.raw = 0;
  return moved;
}

// ---------- 8. Rust/WASM 2D Village Threat, Light & Guard-Coverage Safe-Zone Heatmap (1:1 parity) ----------
export function computeVillageThreatField(bell, { lights = [], mobs = [], guards = [], r = 18 } = {}) {
  const bx = Math.floor(bell[0]), bz = Math.floor(bell[2]);
  const ox = bx - r, oz = bz - r, w = r * 2 + 1, h = r * 2 + 1;
  const lArr = new Float32Array(lights.length * 3);
  for (let i = 0; i < lights.length; i++) { lArr[i * 3] = lights[i][0]; lArr[i * 3 + 1] = lights[i][1]; lArr[i * 3 + 2] = lights[i][2] ?? 10; }
  const mArr = new Float32Array(mobs.length * 3);
  for (let i = 0; i < mobs.length; i++) { mArr[i * 3] = mobs[i][0]; mArr[i * 3 + 1] = mobs[i][1]; mArr[i * 3 + 2] = mobs[i][2] ?? 1; }
  const gArr = new Float32Array(guards.length * 3);
  for (let i = 0; i < guards.length; i++) { gArr[i * 3] = guards[i][0]; gArr[i * 3 + 1] = guards[i][1]; gArr[i * 3 + 2] = guards[i][2] ?? 8; }

  if (hasVillThreat()) {
    const res = villThreatCompute(ox, oz, w, h, lArr, mArr, gArr);
    if (res) return { ...res, wasm: true };
  }

  // Exact 1:1 f32 JS fallback
  const f = Math.fround;
  const field = new Float32Array(w * h);
  for (let lz = 0; lz < h; lz++) {
    const wz = f(oz + lz), row = lz * w;
    for (let lx = 0; lx < w; lx++) {
      const wx = f(ox + lx);
      let danger = f(0);
      for (let i = 0; i < mobs.length; i++) {
        const b = i * 3, dx = f(wx - mArr[b]), dz = f(wz - mArr[b + 1]), d2 = f(f(dx * dx) + f(dz * dz));
        if (d2 < 196) danger = f(danger + f(mArr[b + 2] * f(1 - f(f(Math.sqrt(d2)) / 14))));
      }
      let light = f(0);
      for (let i = 0; i < lights.length; i++) {
        const b = i * 3, rad = lArr[b + 2]; if (rad <= 0) continue;
        const dx = f(wx - lArr[b]), dz = f(wz - lArr[b + 1]), d2 = f(f(dx * dx) + f(dz * dz));
        if (d2 < f(rad * rad)) light = f(light + f(1 - f(f(Math.sqrt(d2)) / rad)));
      }
      if (light > 1) light = f(1);
      let gcov = f(0);
      for (let i = 0; i < guards.length; i++) {
        const b = i * 3, rad = gArr[b + 2]; if (rad <= 0) continue;
        const dx = f(wx - gArr[b]), dz = f(wz - gArr[b + 1]), d2 = f(f(dx * dx) + f(dz * dz));
        if (d2 < f(rad * rad)) gcov = f(gcov + f(1 - f(f(Math.sqrt(d2)) / rad)));
      }
      if (gcov > 1) gcov = f(1);
      field[row + lx] = f(f(danger * f(1 - f(f(0.35) * gcov))) + f(f(1 - light) * f(0.25)));
    }
  }
  return { field, w, h, ox, oz, wasm: false };
}

export function findSafeFleeSpot(tf, fx, fz, maxR = 16) {
  if (!tf) return null;
  if (tf.wasm && hasVillThreat()) return villThreatSafest(fx, fz, maxR);
  const f = Math.fround, maxR2 = f(f(maxR) * f(maxR));
  let bestCost = Infinity, bestX = fx, bestZ = fz, bestHeat = 0, found = false;
  for (let lz = 0; lz < tf.h; lz++) {
    const wz = f(tf.oz + lz), dz = f(wz - f(fz));
    if (f(dz * dz) > maxR2) continue;
    const row = lz * tf.w;
    for (let lx = 0; lx < tf.w; lx++) {
      const wx = f(tf.ox + lx), dx = f(wx - f(fx)), d2 = f(f(dx * dx) + f(dz * dz));
      if (d2 > maxR2) continue;
      const heat = tf.field[row + lx];
      const cost = f(heat + f(f(0.015) * f(Math.sqrt(d2))));
      if (cost < bestCost) { bestCost = cost; bestX = wx; bestZ = wz; bestHeat = heat; found = true; }
    }
  }
  return found ? { x: bestX, z: bestZ, heat: bestHeat } : null;
}

export function findGuardPatrolSpot(tf, bx, bz, rMin = 6, rMax = 18) {
  if (!tf) return null;
  if (tf.wasm && hasVillThreat()) return villThreatPatrol(bx, bz, rMin, rMax);
  const f = Math.fround, rMin2 = f(f(rMin) * f(rMin)), rMax2 = f(f(rMax) * f(rMax));
  let bestHeat = -1, bestX = bx, bestZ = bz, found = false;
  for (let lz = 0; lz < tf.h; lz++) {
    const wz = f(tf.oz + lz), dz = f(wz - f(bz));
    if (f(dz * dz) > rMax2) continue;
    const row = lz * tf.w;
    for (let lx = 0; lx < tf.w; lx++) {
      const wx = f(tf.ox + lx), dx = f(wx - f(bx)), d2 = f(f(dx * dx) + f(dz * dz));
      if (d2 < rMin2 || d2 > rMax2) continue;
      const heat = tf.field[row + lx];
      if (heat > bestHeat) { bestHeat = heat; bestX = wx; bestZ = wz; found = true; }
    }
  }
  return found ? { x: bestX, z: bestZ, heat: bestHeat } : null;
}
