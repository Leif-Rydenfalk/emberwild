// Building kit for the underworld planners: materials, rock mantles, carved halls and domes, pillars, lights,
// chests, cages, tablets and gate passages. Every op is a pure function of world position plus the voxel it
// writes (the natural rock or cave already there), so sections cut the same blocks as one big build.
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { H } from '../structgen/core.js';

export const id = (...names) => { for (const n of names) if (n !== undefined && n !== null && B[n] !== undefined) return B[n]; return B.stone; };
let FLUID = null, SOFTNAT = null;
// what a mantle may fill: air, fluids, soft cave cover (plants, vines, snow), never ore or built blocks
function initOpen() {
  {
    FLUID = new Uint8Array(65536);
    for (const b of BLOCKS) if (b && (b.liquid || b.fluid || /^(water|lava)(_flow_\d|_fall)?$/.test(b.name))) FLUID[b.id] = 1;
    SOFTNAT = new Uint8Array(65536);
    for (const n of ['hanging_vines', 'glow_fungus', 'glowcap', 'pale_glowcap', 'brown_mushroom', 'red_mushroom', 'faint_moss', 'wall_fungus', 'lantern_root', 'crystal_cluster', 'tall_grass', 'fern', 'glowberry_vine', 'dead_bush', 'giant_fungus_stem', 'giant_fungus_cap']) if (B[n] !== undefined) SOFTNAT[B[n]] = 1;
  }
}
export function isOpen(v) {
  if (v === 0) return true;
  if (!FLUID) initOpen();
  return v > 0 && (FLUID[v] === 1 || SOFTNAT[v] === 1);
}
export const isFluid = v => { if (!FLUID) initOpen(); return v > 0 && FLUID[v] === 1; };

// materials for a site from its band family (names resolved once per site)
export function materials(fam, o = {}) {
  const M = {
    rock: id(o.rock || fam.rock, 'stone'), wall: id(o.wall || fam.wall, 'stone_bricks'), trim: id(o.trim || fam.trim, 'polished_duskstone'),
    floor: id(o.floor || fam.floor, 'polished_duskstone'), light: id(o.light || fam.light, 'old_lantern'),
    fence: id('oak_fence', 'duskwood_fence', 'iron_bars'), plank: id('oak_planks'), log: id('oak_log'), slab: id('stone_slab'),
    stair: id('stone_brick_stairs_0'), chest: id('chest'), cage: id('spawner_cage', 'iron_bars'), bars: id('iron_bars'), chain: id('iron_chain'),
    torch: id('torch'), water: id('water'), lava: id('lava'), tablet: id('lore_tablet', 'stone_bricks'),
  };
  return Object.assign(M, o.extra || {});
}

// L0: fill the site's envelope with rock wherever the natural caves left air or fluid (the site sits in
// solid ground, sealed from aquifers and lava); corners rounded so it reads as rock, not a box
export function mantle(plan, x0, y0, z0, x1, y1, z1, rock, seed) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rx = (x1 - x0) / 2 + 0.5, rz = (z1 - z0) / 2 + 0.5;
  plan.op(x0, y0, z0, x1, y1, z1, c => {
    for (let y = c.y0; y <= c.y1; y++) for (let z = c.z0; z <= c.z1; z++) for (let x = c.x0; x <= c.x1; x++) {
      const u = Math.abs(x - cx) / rx, w = Math.abs(z - cz) / rz;
      if (u > 0.82 && w > 0.82 && u + w > 1.7 + H(x, y, z, seed) * 0.15) continue;   // rounded corners
      if (isOpen(c.get(x, y, z))) c.set(x, y, z, rock);
    }
  }, 0);
}
// a carved box (interior air) with optional floor / wall / ceiling materials (a cut room in the rock)
export function room(plan, x0, y0, z0, x1, y1, z1, M, o = {}) {
  const L = o.L ?? 1;
  plan.op(x0 - 1, y0 - 1, z0 - 1, x1 + 1, y1 + 1, z1 + 1, c => {
    for (let y = c.y0; y <= c.y1; y++) for (let z = c.z0; z <= c.z1; z++) for (let x = c.x0; x <= c.x1; x++) {
      const edge = x < x0 || x > x1 || z < z0 || z > z1, below = y < y0, above = y > y1;
      if (below) { if (o.floor !== undefined) c.set(x, y, z, o.floor); continue; }
      if (above) { if (o.ceil !== undefined) c.set(x, y, z, o.ceil); continue; }
      if (edge) { if (o.wall !== undefined) c.set(x, y, z, typeof o.wall === 'function' ? o.wall(x, y, z) : o.wall); continue; }
      c.set(x, y, z, o.fill ?? 0);
    }
  }, L);
}
// a domed cavern hall: elliptic plan, flat floor at y, vault rising to y + h at the centre (h at the walls: wallH)
export function dome(plan, cx, y, cz, rx, rz, h, o = {}) {
  const wallH = o.wallH ?? Math.max(4, Math.round(h * 0.45)), seed = o.seed || 0, L = o.L ?? 1, floor = o.floor;
  plan.op(cx - rx, y - 1, cz - rz, cx + rx, y + h, cz + rz, c => {
    c.cols(cx - rx, cz - rz, cx + rx, cz + rz, (x, z) => {
      const e = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2;
      const jag = (H(x >> 2, 7, z >> 2, seed) - 0.5) * 0.12;
      if (e > 1 + jag) return;
      const top = y + Math.round(wallH + (h - wallH) * Math.sqrt(Math.max(0, 1 - e)) + (H(x, 3, z, seed) - 0.5) * 2);
      for (let q = Math.max(c.y0, y); q <= Math.min(c.y1, top); q++) c.set(x, q, z, 0);
      if (floor !== undefined && c.inside(x, y - 1, z)) c.set(x, y - 1, z, typeof floor === 'function' ? floor(x, y - 1, z) : floor);
    });
  }, L);
}
// a square pillar from y0 to y1 (inclusive) of half-width w (0 = 1x1, 1 = 3x3)
export function pillar(plan, x, z, y0, y1, mat, w = 0, L = 1) { plan.op(x - w, y0, z - w, x + w, y1, z + w, c => c.box(x - w, y0, z - w, x + w, y1, z + w, mat), L); }
export function put(plan, x, y, z, b, L = 2) { if (b !== undefined) plan.op(x, y, z, x, y, z, c => c.set(x, y, z, b), L); }
// a lamp on a post (fence + lantern), standing on the floor at y
export function postLamp(plan, x, y, z, M, h = 1) { plan.op(x, y, z, x, y + h, z, c => { for (let q = 0; q < h; q++) c.set(x, y + q, z, M.fence); c.set(x, y + h, z, M.light); }, 2); }
export function chest(plan, x, y, z, M, table, ctx) { put(plan, x, y, z, M.chest); plan.mark(x, y, z, { t: 'chest', table, tier: ctx.tier, under: ctx.kind }); }
export function cage(plan, x, y, z, M, mob, alt) { put(plan, x, y, z, M.cage, 3); plan.mark(x, y, z, { t: 'cage', mob, alt: alt && alt.length ? alt.filter(m => m !== mob) : undefined }); }
export function tablet(plan, x, y, z, M) { put(plan, x, y, z, M.tablet); plan.mark(x, y, z, { t: 'tablet' }); }
// a sound emitter for the sound builder (echoing hall, forge, water, wind, hum, silence)
export function sound(plan, x, y, z, tag, r = 24) { (plan.sounds || (plan.sounds = [])).push({ x, y, z, tag, r }); }

// gate passages: straight from the centre (or `from` blocks in) out through the envelope to each gate, 3 wide,
// 4 high; where the floor is open (a lake, a chasm, a cave) it becomes a causeway or bridge
export function gatePassages(plan, ctx, M, o = {}) {
  const { x, y, z, rx, rz } = ctx, deck = o.deck ?? M.floor, rail = o.rail;
  const runs = [[1, 0, rx + 5], [-1, 0, rx + 5], [0, 1, rz + 5], [0, -1, rz + 5]];   // out past the mantle (pad 3): the routes start at the gate (r + 1)
  for (const [dx, dz, len] of runs) {
    const from = o.from ? Math.max(0, len - o.from) : 0;
    const ax = x + dx * from, az = z + dz * from, bx = x + dx * len, bz = z + dz * len;
    const x0 = Math.min(ax, bx) - (dz ? 1 : 0), x1 = Math.max(ax, bx) + (dz ? 1 : 0), z0 = Math.min(az, bz) - (dx ? 1 : 0), z1 = Math.max(az, bz) + (dx ? 1 : 0);
    plan.op(x0, y - 2, z0, x1, y + 4, z1, c => {
      for (let zz = c.z0; zz <= c.z1; zz++) for (let xx = c.x0; xx <= c.x1; xx++) {
        for (let q = Math.max(y, c.y0); q <= Math.min(y + 3, c.y1); q++) c.set(xx, q, zz, 0);
        if (c.inside(xx, y + 4, zz) && isFluid(c.get(xx, y + 4, zz))) c.set(xx, y + 4, zz, M.rock);
        if (c.inside(xx, y - 1, zz)) { const v = c.get(xx, y - 1, zz); if (isOpen(v)) c.set(xx, y - 1, zz, deck); }
        if (c.inside(xx, y - 2, zz)) { const v = c.get(xx, y - 2, zz); if (isOpen(v)) c.set(xx, y - 2, zz, deck); }
        const side = dx ? (zz === z - 1 || zz === z + 1) : (xx === x - 1 || xx === x + 1);
        if (rail && side && c.inside(xx, y, zz) && isOpen(c.get(xx, y - 3, zz)) && ((xx + zz) & 3) === 0) c.set(xx, y, zz, rail);
      }
    }, 3);
  }
}
// scatter: n points inside an ellipse (cx, cz, rx, rz) on a grid of step, away from the centre lanes
export function scatter(rng, cx, cz, rx, rz, n, o = {}) {
  const out = [], lane = o.lane ?? 3, tries = n * 12, min = o.min ?? 6;
  for (let t = 0; t < tries && out.length < n; t++) {
    const a = rng.f() * 6.283, d = Math.sqrt(rng.f()) * (o.max ?? 0.8);
    const x = Math.round(cx + Math.cos(a) * rx * d), z = Math.round(cz + Math.sin(a) * rz * d);
    if (Math.abs(x - cx) <= lane || Math.abs(z - cz) <= lane) continue;
    if (out.some(p => Math.abs(p[0] - x) < min && Math.abs(p[1] - z) < min)) continue;
    out.push([x, z]);
  }
  return out;
}
