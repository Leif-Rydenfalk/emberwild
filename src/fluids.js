// WP1 fluids: flow levels, falling columns, the two-source rule, lava/water products, waterlogging,
// currents and bubble columns. Pure logic over the World interface (get/set, -1 = unloaded), so it runs
// in node tests. Block ids come from content/fluids.js through def fields: def.fluid ('water'|'lava'),
// def.flow (0 source, 1..7 flowing, 8 falling), def.bubble (1 rise, -1 sink).
import { BLOCKS, ITEMS, BY_NAME as B } from './blocks.js';
import * as OR from './orient.js';
import * as core from './core/core.js';
import { raycast, RAY_LIQUID_OR_SOLID } from './physics.js';
import { system } from './registry.js';

const H4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const dimOf = (game) => (typeof game.world.dim === 'number' ? game.world.dim : 0);

export function maxLevel(fluid, dim) { return fluid === 'lava' ? (dim === 1 ? 7 : 3) : 7; }
export function tickDelay(fluid, dim) { return fluid === 'lava' ? (dim === 1 ? 10 : 30) : 5; }
function slopeReach(fluid, dim) { return fluid === 'lava' && dim !== 1 ? 2 : 4; }

let IDS = null;
export function idFor(fluid, level) {
  if (!IDS) IDS = {
    water: [B.water, ...[1, 2, 3, 4, 5, 6, 7].map(k => B['water_flow_' + k]), B.water_fall],
    lava: [B.lava, ...[1, 2, 3, 4, 5, 6, 7].map(k => B['lava_flow_' + k]), B.lava_fall],
  };
  return IDS[fluid][level];
}
export const fluidOf = (id) => (id > 0 && BLOCKS[id]?.fluid) || null;
// aquatic plants (kelp, seagrass, reef fans / sprigs, sea pickles) stand in water: the worker draws water around them
// (worker.js AQ) and the player swims in it (Leif 2026-11-29: "sometimes water turns into air while swimming" - the
// head in a seagrass cell counted as air: no swimming, no under-water view)
export const AQUATIC = /^(kelp|seagrass|tall_seagrass(_top)?|sea_pickle|\w+_reef_(fan|sprig))$/;
export const isAquatic = (d) => !!d && !!(d.aquatic || AQUATIC.test(d.name || ''));
export const levelOf = (id) => BLOCKS[id]?.flow ?? 0;
export const isSource = (id) => !!fluidOf(id) && levelOf(id) === 0;

// ---------- waterlogging: a sparse side table keyed dim:x,y,z ----------
export const waterlogged = new Set();
const wkey = (dim, x, y, z) => dim + ':' + x + ',' + y + ',' + z;
export function canWaterlog(def) { return !!def && !def.liquid && (def.waterlog === true || (def.waterlog !== false && (!!def.stairs || def.shape === 'boxes' || def.name === 'glass_pane' || /fence|slab|ladder|wall|trapdoor/.test(def.name)))); }
export function isWaterlogged(game, x, y, z) { return waterlogged.has(wkey(dimOf(game), x, y, z)); }
export function setWaterlogged(game, x, y, z, on) {
  const k = wkey(dimOf(game), x, y, z);
  if (on) { if (!canWaterlog(BLOCKS[game.world.get(x, y, z)])) return false; waterlogged.add(k); queue(game, x, y, z, 1); }
  else { waterlogged.delete(k); for (const [dx, dz] of H4) if (fluidOf(game.world.get(x + dx, y, z + dz))) queue(game, x + dx, y, z + dz, 5); }
  return true;
}

// the fluid a cell holds: { fluid, level } or null; a waterlogged block counts as a water source
export function fluidAt(game, x, y, z) {
  const id = game.world.get(x, y, z);
  if (id < 0) return null;
  const f = fluidOf(id);
  if (f) return { fluid: f, level: levelOf(id), id };
  if (waterlogged.size && isWaterlogged(game, x, y, z)) return { fluid: 'water', level: 0, id, logged: true };
  return null;
}

// can `fluid` move into a cell holding id (air, plants, torches, fire, thinner flow of the same fluid)?
function passable(id, fluid) {
  if (id < 0) return false;
  if (id === 0) return true;
  const d = BLOCKS[id]; if (!d) return false;
  if (d.fluid) return d.fluid === fluid && d.flow !== 0;
  if (fluid === 'water' && (d.aquatic || d.name === 'kelp')) return false;   // water plants live in water: flowing water must not wash them out (server-mp load test: oceans shed thousands of kelp drops)
  return !!d.replaceable || d.fire || d.shape === 'cross' || d.name === 'torch';
}
function washAway(game, x, y, z, id) {
  const d = BLOCKS[id];
  if (id > 0 && !d.fluid && !d.fire && d.drop && d.hardness >= 0 && game.entities?.dropItem) game.entities.dropItem(d.drop, 1, x + 0.5, y + 0.5, z + 0.5);
}

// ---------- scheduling with dedupe ----------
// dedupe per scheduler queue (a new world or realm gets a new game.sched and starts clean)
const QUEUED = new WeakMap();
const queuedOf = (game) => { const q = game.sched || game; let s = QUEUED.get(q); if (!s) QUEUED.set(q, (s = new Set())); return s; };
function queue(game, x, y, z, delay) {
  const k = x + ',' + y + ',' + z;
  const queued = queuedOf(game);
  if (queued.has(k)) return;
  queued.add(k); game.schedule(x, y, z, delay, 'fluid');
}

// lava next to water hardens: source -> obsidian, flowing -> cobblestone; over ashsoil beside packed ice -> basalt
export function lavaContact(game, x, y, z) {
  if (!waterlogged.size && core.useWasm() && core.hasFluids()) {
    const r = core.fluidsLavaContact(game.world, x, y, z, BLOCKS, B, OR, idFor);
    if (r !== null) {
      if (r.hardened) { harden(game, x, y, z, r.mat); return true; }
      return false;
    }
  }
  const w = game.world, id = w.get(x, y, z);
  if (fluidOf(id) !== 'lava') return false;
  if (w.get(x, y - 1, z) === B.ashsoil) for (const [dx, dz] of H4) if (w.get(x + dx, y, z + dz) === B.packed_ice) { harden(game, x, y, z, B.abyssal_basalt); return true; }
  for (const [dx, dy, dz] of N6) {
    if (dy < 0) continue;   // water below is handled by the falling rule (stone)
    if (fluidAt(game, x + dx, y + dy, z + dz)?.fluid === 'water') { harden(game, x, y, z, levelOf(id) === 0 ? B.obsidian : B.cobblestone); return true; }
  }
  return false;
}
function harden(game, x, y, z, b) {
  game.world.set(x, y, z, b);
  game.audio?.play?.('fuse');
  game.particles?.burst?.(x + 0.5, y + 1, z + 0.5, 0xcccccc, 8);
}

// distance (in steps) to the nearest place the fluid can drop through, MC-style slope finding
function slopeDist(game, x, y, z, depth, from, max, fluid) {
  let best = 1000;
  for (let i = 0; i < 4; i++) {
    if (from >= 0 && i === (from ^ 1)) continue;
    const nx = x + H4[i][0], nz = z + H4[i][1], t = game.world.get(nx, y, nz);
    if (!passable(t, fluid)) continue;
    if (passable(game.world.get(nx, y - 1, nz), fluid)) return depth;
    if (depth < max) { const d = slopeDist(game, nx, y, nz, depth + 1, i, max, fluid); if (d < best) best = d; }
  }
  return best;
}

// one scheduled update of a fluid cell
export function tickFluid(game, x, y, z) {
  if (!waterlogged.size && core.useWasm() && core.hasFluids()) {
    const res = core.fluidsTick(game.world, x, y, z, dimOf(game), BLOCKS, B, OR, idFor);
    if (res !== null) {
      const { nOps, ops } = res, w = game.world;
      for (let i = 0; i < nOps; i++) {
        const o = i * 6, kind = ops[o], ox = ops[o + 1], oy = ops[o + 2], oz = ops[o + 3], nid = ops[o + 4], oid = ops[o + 5];
        if (kind === 1) w.set(ox, oy, oz, nid);
        else if (kind === 2) { washAway(game, ox, oy, oz, oid); w.set(ox, oy, oz, nid); }
        else if (kind === 3) harden(game, ox, oy, oz, nid);
      }
      return;
    }
  }
  const w = game.world, dim = dimOf(game);
  const id = w.get(x, y, z);
  if (id < 0) return;
  let f = fluidAt(game, x, y, z);
  if (!f) return;
  const fluid = f.fluid, max = maxLevel(fluid, dim);
  if (fluid === 'lava' && lavaContact(game, x, y, z)) return;
  let level = f.level;
  // bubble columns sit in water sources: rise over ashsoil, sink over magma rock
  if (fluid === 'water' && level === 0 && !f.logged) {
    const below = w.get(x, y - 1, z), bb = BLOCKS[below]?.bubble;
    const want = below === B.ashsoil || (B.soul_silt !== undefined && below === B.soul_silt) || bb === 1 ? B.bubble_rise : below === B.magma_rock || bb === -1 ? B.bubble_sink : B.water;   // soul silt lifts too (classic soul sand)
    if (want !== id) { w.set(x, y, z, want); return; }
  }
  if (level !== 0) {
    // recompute from the neighbours: fed from above -> falling; else one weaker than the strongest side
    let nl = 99, sources = 0;
    const up = fluidAt(game, x, y + 1, z);
    if (up && up.fluid === fluid) nl = 8;
    else {
      for (const [dx, dz] of H4) {
        const n = fluidAt(game, x + dx, y, z + dz);
        if (!n || n.fluid !== fluid) continue;
        if (n.level === 0) sources++;
        const l = n.level === 8 ? 0 : n.level;
        if (l + 1 < nl) nl = l + 1;
      }
      if (fluid === 'water' && sources >= 2) {
        const below = w.get(x, y - 1, z), bd = BLOCKS[below];
        if (below >= 0 && ((bd && bd.solid && !bd.liquid) || isSource(below) || fluidAt(game, x, y - 1, z)?.level === 0)) nl = 0;
      }
    }
    if (nl > max && !(up && up.fluid === fluid)) { w.set(x, y, z, 0); return; }
    if (nl !== level) { w.set(x, y, z, idFor(fluid, nl)); level = nl; f = { fluid, level }; }
  }
  // down first
  const by = y - 1, below = w.get(x, by, z);
  if (below < 0) { queuedOf(game).delete(x + ',' + y + ',' + z); queue(game, x, y, z, 100); return; }
  if (fluid === 'lava' && fluidOf(below) === 'water') { harden(game, x, by, z, B.stone); return; }
  if (passable(below, fluid)) {
    if (fluidOf(below) !== fluid) washAway(game, x, by, z, below);
    if (below !== idFor(fluid, 8)) w.set(x, by, z, idFor(fluid, 8));
    // a pool feeding a hole keeps spreading sideways only when it is fed by 3+ sources
    let src = 0; for (const [dx, dz] of H4) if (fluidAt(game, x + dx, y, z + dz)?.level === 0 && fluidAt(game, x + dx, y, z + dz).fluid === fluid) src++;
    if (src < 3) return;
  } else if (level !== 0 && fluidOf(below) === fluid) return;   // flowing fluid resting on its own kind stays put
  // sideways
  const next = level === 8 ? 1 : level + 1;
  if (next > max) return;
  const dist = [1000, 1000, 1000, 1000];
  let best = 1000;
  const reach = slopeReach(fluid, dim);
  for (let i = 0; i < 4; i++) {
    const nx = x + H4[i][0], nz = z + H4[i][1], t = w.get(nx, y, nz);
    if (t < 0) { queue(game, x, y, z, 100); continue; }   // resume when that section loads
    if (!passable(t, fluid)) continue;
    dist[i] = passable(w.get(nx, y - 1, nz), fluid) ? 0 : slopeDist(game, nx, y, nz, 1, i, reach, fluid);
    if (dist[i] < best) best = dist[i];
  }
  for (let i = 0; i < 4; i++) {
    const nx = x + H4[i][0], nz = z + H4[i][1], t = w.get(nx, y, nz);
    if (!passable(t, fluid) || (best < 1000 && dist[i] !== best)) continue;
    if (fluidOf(t) === fluid) { const tl = levelOf(t); if (tl === 8 || tl <= next) continue; }
    else washAway(game, nx, y, nz, t);
    w.set(nx, y, nz, idFor(fluid, next));
  }
}

// flow direction at a cell (for currents): sum of level gradients toward weaker or empty neighbours
export function flowVector(game, x, y, z) {
  if (!waterlogged.size && core.useWasm() && core.hasFluids()) {
    const r = core.fluidsFlowVector(game.world, x, y, z, BLOCKS, B, OR, idFor);
    if (r !== undefined) return r;
  }
  const f = fluidAt(game, x, y, z);
  if (!f) return null;
  const me = f.level === 8 ? 0 : f.level;
  let vx = 0, vz = 0;
  for (const [dx, dz] of H4) {
    const n = fluidAt(game, x + dx, y, z + dz);
    let d;
    if (n && n.fluid === f.fluid) d = n.level === 8 ? 0 : n.level;
    else if (passable(game.world.get(x + dx, y, z + dz), f.fluid)) d = me + 1;
    else continue;
    vx += dx * (d - me); vz += dz * (d - me);
  }
  const l = Math.hypot(vx, vz);
  return { x: l ? vx / l : 0, z: l ? vz / l : 0, down: f.level === 8, fluid: f.fluid, level: f.level, id: f.id };
}

// push a body (player, mob, drop) that stands in moving fluid; returns true when it was pushed
export function applyCurrent(game, body, strength) {
  const x = Math.floor(body.pos.x), y = Math.floor(body.pos.y + 0.2), z = Math.floor(body.pos.z);
  const id = game.world.get(x, y, z);
  if (id <= 0) return false;
  const d = BLOCKS[id];
  if (d.bubble) {
    const top = game.world.get(x, y + 1, z) === 0;
    if (d.bubble > 0) body.vel.y = Math.min(top ? 1.0 : 0.7, body.vel.y + (top ? 0.1 : 0.06));
    else body.vel.y = Math.max(-0.3, body.vel.y - 0.03);
    if (body.air !== undefined) body.air = Math.min(300, body.air + 4);   // classic: both kinds of column give air
    return true;
  }
  if (!d.fluid) return false;
  const v = flowVector(game, x, y, z);
  if (!v || (!v.x && !v.z && !v.down)) return false;
  const s = strength ?? (v.fluid === 'lava' ? (dimOf(game) === 1 ? 0.007 : 0.0023) : 0.014);
  body.vel.x += v.x * s; body.vel.z += v.z * s;
  if (v.down) body.vel.y -= s;
  return true;
}

// an empty bucket fills only from a source (or empties a waterlogged block); flowing water slips through
const bucket = ITEMS[B.bucket];
if (bucket && !bucket.onUse) bucket.onUse = ({ game }) => {
  const p = game.player, dir = game.target?.().dir;
  if (!dir || !game.camera) return;
  const lh = raycast(game.world, game.camera.position, dir, 5, RAY_LIQUID_OR_SOLID);
  if (!lh) return;
  let fluid = lh.def.fluid;
  if (!fluid && isWaterlogged(game, lh.x, lh.y, lh.z)) { setWaterlogged(game, lh.x, lh.y, lh.z, false); fluid = 'water'; }
  else if (!fluid || lh.def.flow !== 0) return;
  else game.world.set(lh.x, lh.y, lh.z, 0);
  p.consumeHeld(); p.give(fluid === 'water' ? B.water_bucket : B.lava_bucket, 1);
  game.audio?.play('splash');
};

export const Fluids = system({
  name: 'fluids',
  onNeighbor(game, x, y, z, old, b, isNb) {
    const w = game.world, id = isNb ? w.get(x, y, z) : b;
    if (!isNb && waterlogged.size && isWaterlogged(game, x, y, z) && !canWaterlog(BLOCKS[id])) {
      waterlogged.delete(wkey(dimOf(game), x, y, z));
      if (id === 0) { w.set(x, y, z, B.water); return; }   // a broken waterlogged block leaves its water
    }
    const f = id > 0 && BLOCKS[id]?.fluid;
    if (f) {
      if (f === 'lava' && lavaContact(game, x, y, z)) return;
      queue(game, x, y, z, tickDelay(f, dimOf(game)));
    } else if (waterlogged.size && isWaterlogged(game, x, y, z)) queue(game, x, y, z, 5);
  },
  onScheduled(game, x, y, z, kind) {
    if (kind !== 'fluid') return;
    queuedOf(game).delete(x + ',' + y + ',' + z);
    tickFluid(game, x, y, z);
  },
  tick(game) {
    const p = game.player, ents = game.entities;
    if (p && !p.flying && !p.dead) applyCurrent(game, p);
    if (!ents) return;
    for (const e of ents.list || []) if (!e.dead && !e.def?.flyer) applyCurrent(game, e);
    for (const d of ents.drops || []) applyCurrent(game, d);
  },
  save() { return { wl: [...waterlogged] }; },
  load(o) { waterlogged.clear(); for (const k of o?.wl || []) waterlogged.add(k); },
});
