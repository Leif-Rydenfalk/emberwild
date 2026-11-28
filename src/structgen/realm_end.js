// The Void (End) isles, more to find: pale groves (stalk forests, blooms, glowcaps, crystal clusters), henges (rings of
// violet pillars round a lens altar), gateways (a bedrock-framed arch, marked for the game to wire) and obsidian
// watch spires with a cage and a chest. They sit on the drifting isles; surfaces are found by scanning the chunk.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, SKIP } from './core.js';

const id = (n, f) => B[n] ?? (f !== undefined ? (typeof f === 'string' ? B[f] ?? 0 : f) : 0);
const K = () => ({
  stalk: id('pale_stalk', 'pale_pillar'), bloom: id('pale_bloom'), cap: id('pale_glowcap', 'lumen_block'), clus: id('crystal_cluster'), bud: id('crystal_bud_large'), obs: id('obsidian'),
  vp: id('violet_pale_pillar', 'pale_pillar'), vt: id('violet_pale_tiles', 'pale_bricks'), brick: id('pale_bricks'), crack: id('cracked_pale_bricks', 'pale_bricks'), slab: id('pale_brick_slab', 'pale_bricks'),
  bed: id('bedrock', 'obsidian'), portal: id('void_portal'), lens: id('lumen_block', 'lens_shard'), rod: id('void_rod', 'pale_pillar'), cage: id('spawner_cage'), chain: id('iron_chain', 'iron_bars'),
  flame: id('pale_flame'), crys: id('void_crystal'), stone: id('palestone'),
});
const solid = v => v !== SKIP && v !== 0 && v !== B.water && v !== B.lava;
// surface scanner for an op context
const topper = (c, y0) => (x, z) => { for (let y = y0 + 24; y > y0 - 30; y--) { const v = c.get(x, y, z); if (v === SKIP) continue; if (solid(v)) return y; } return -1e9; };

export function planVoidGrove(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8701, seed), k = K();
  const cx = site.x, cz = site.z, R = 18, y0 = site.top > 0 ? site.top : (site.y ?? 80);
  site.r = R;
  plan.story = { kind: 'void_grove', lines: ['it grows toward nothing', 'the stalks hum when the light is gone'], flags: {}, living: false, lootHints: [], state: 'ruined' };
  const n = 10 + rng.int(0, 10), pts = [];
  for (let i = 0; i < n; i++) { const a = rng.f() * 6.283, d = Math.sqrt(rng.f()) * (R - 2); pts.push({ x: Math.round(cx + Math.cos(a) * d), z: Math.round(cz + Math.sin(a) * d), h: rng.int(3, 9), t: rng.f(), s: rng.int(0, 9999) }); }
  plan.op(cx - R, y0 - 30, cz - R, cx + R, y0 + 40, cz + R, c => {
    const top = topper(c, y0);
    for (const p of pts) {
      if (p.x < c.x0 || p.x > c.x1 || p.z < c.z0 || p.z > c.z1) continue;
      const g = top(p.x, p.z); if (g < -1e8) continue;
      if (p.t < 0.6) {   // a stalk with side branches
        for (let q = 1; q <= p.h; q++) c.set(p.x, g + q, p.z, k.stalk);
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (H(p.x + a, p.s, p.z + b, 3) < 0.5) { const bh = 2 + Math.floor(H(a, p.s, b, 4) * (p.h - 2)); c.set(p.x + a, g + bh, p.z + b, k.stalk); c.set(p.x + a, g + bh + 1, p.z + b, k.stalk); if (H(a, b, p.s, 5) < 0.5) c.set(p.x + a, g + bh + 2, p.z + b, k.cap); }
        c.set(p.x, g + p.h + 1, p.z, k.cap);
      } else if (p.t < 0.8) { c.set(p.x, g + 1, p.z, k.bloom); c.set(p.x + 1, g + 1, p.z, H(p.x, 1, p.z, 7) < 0.5 ? k.bloom : k.cap); }
      else { c.set(p.x, g + 1, p.z, k.clus); c.set(p.x + 1, g + 1, p.z, k.bud); c.set(p.x, g + 1, p.z + 1, k.bud); }
    }
  }, 2);
  return plan;
}

// a henge: a ring of violet pillars (some fallen) round a lens altar
export function planVoidHenge(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8702, seed), k = K();
  const cx = site.x, cz = site.z, R = 9, y0 = site.top > 0 ? site.top : (site.y ?? 80);
  site.r = R + 2;
  plan.story = { kind: 'void_henge', lines: ['twelve stood here; the count is wrong now'], flags: {}, living: false, lootHints: [], state: 'ruined' };
  plan.op(cx - R - 2, y0 - 30, cz - R - 2, cx + R + 2, y0 + 24, cz + R + 2, c => {
    const g = topper(c, y0)(cx, cz); if (g < -1e8) return;
    const set = (x, y, z, b) => { if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) c.set(x, y, z, b); };
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * 6.283, px = Math.round(cx + Math.cos(a) * R), pz = Math.round(cz + Math.sin(a) * R), h = H(i, 1, 2, site.id) < 0.25 ? 1 : 4 + Math.floor(H(i, 2, 3, site.id) * 3);
      for (let q = 1; q <= h; q++) set(px, g + q, pz, q === h && h > 2 ? k.vt : k.vp);
      if (h === 1) { set(px + 1, g + 1, pz, k.crack); }
    }
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.max(Math.abs(a), Math.abs(b)) === 2) set(cx + a, g, cz + b, k.vt);
    set(cx, g + 1, cz, k.brick); set(cx, g + 2, cz, k.lens); set(cx + 1, g + 1, cz, k.flame); set(cx - 1, g + 1, cz, k.flame);
    plan.mark(cx, g + 3, cz, { t: 'chest', table: 'void_ship', kind: 'void_henge' });
    set(cx, g + 3, cz, B.chest);
  }, 2);
  return plan;
}

// a gateway: a tall bedrock arch with a portal tile, the way to the far isles (the game wires the jump on the marker)
export function planVoidGateway(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8703, seed), k = K();
  const cx = site.x, cz = site.z, y0 = site.top > 0 ? site.top : (site.y ?? 80);
  site.r = 6;
  plan.story = { kind: 'void_gateway', lines: ['a door that opens on the far side of nothing'], flags: {}, living: false, lootHints: [], state: 'ruined' };
  plan.op(cx - 5, y0 - 30, cz - 5, cx + 5, y0 + 24, cz + 5, c => {
    const g = topper(c, y0)(cx, cz); if (g < -1e8) return;
    const set = (x, y, z, b) => { if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) c.set(x, y, z, b); };
    // an arch of bedrock round a standing portal column: step in and the gateway takes you (src/systems/end_gateway.js)
    set(cx, g, cz, k.bed);
    for (const sg of [-1, 1]) for (let q = 0; q <= 3; q++) set(cx + sg, g + q, cz, k.bed);
    for (let a = -1; a <= 1; a++) set(cx + a, g + 4, cz, k.bed);
    for (let q = 1; q <= 3; q++) { set(cx, g + q, cz, k.portal); }
    for (const sg of [-1, 1]) { set(cx + sg * 2, g + 1, cz + 0, k.vp); set(cx + sg * 2, g + 2, cz, k.vp); set(cx + sg * 2, g + 3, cz, k.flame); }
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.max(Math.abs(a), Math.abs(b)) === 2) set(cx + a, g, cz + b, (a + b) & 1 ? k.crack : k.vt);
    plan.mark(cx, g + 1, cz, { t: 'gateway' });
  }, 2);
  return plan;
}
