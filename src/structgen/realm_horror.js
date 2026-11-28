// Ember Realm horror decoration: skeleton piles, ribcages, skull cairns, chained corpses (bone heaps), gibbets and soul
// fire, scattered over the surface; density scales with the site's evil level (0..1, the region's evil). Plus the
// fortress makeover (planned into the ember fortress: spawner towers, chained lamps, battlements, bone heaps).
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, SKIP } from './core.js';
import { storyFor } from './story.js';

const id = (n, f) => B[n] ?? (f !== undefined ? (typeof f === 'string' ? B[f] ?? 0 : f) : 0);
const M = () => ({
  bone: id('bone_pile', 'ancient_bone_block'), block: id('ancient_bone_block', 'bone_block'), chain: id('iron_chain', 'iron_bars'), bars: id('iron_bars'),
  fence: id('ember_brick_fence', 'iron_bars'), brick: id('ember_bricks'), crack: id('cracked_ember_bricks', 'ember_bricks'), fire: id('campfire'), silt: id('soul_silt', 'ashsoil'),
  lamp: id('ember_lantern'), wall: id('ember_brick_wall', 'ember_bricks'), weep: id('weeping_obsidian', 'obsidian'), cage: id('spawner_cage'), chis: id('chiseled_ember_bricks', 'ember_bricks'),
});
const solid = v => v !== SKIP && v !== 0 && v !== B.lava && v !== B.water && v !== B.bedrock;

// the ember boneyard: a field of the war's dead
export function planEmberBoneyard(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8601, seed), K = M();
  const cx = site.x, cz = site.z, R = 22, evil = Math.max(0, Math.min(1, site.evil ?? rng.f()));
  site.r = R;
  plan.story = { kind: 'ember_boneyard', lines: ['they did not all fall in battle', 'the chains are newer than the bones'], flags: {}, living: false, lootHints: [], state: 'ruined' };
  const n = 4 + Math.round(evil * 14), things = [];
  for (let i = 0; i < n; i++) {
    const a = rng.f() * 6.283, d = Math.sqrt(rng.f()) * (R - 3), x = Math.round(cx + Math.cos(a) * d), z = Math.round(cz + Math.sin(a) * d);
    const r = rng.f(); things.push({ x, z, t: r < 0.3 ? 'heap' : r < 0.45 ? 'ribs' : r < 0.6 ? 'cairn' : r < 0.78 ? 'corpse' : r < 0.9 ? 'gibbet' : 'fire', s: rng.int(0, 99999) });
  }
  const y0 = site.y ?? 58;
  plan.op(cx - R, y0 - 40, cz - R, cx + R, y0 + 40, cz + R, c => {
    const top = (x, z) => { for (let y = y0 + 30; y > y0 - 30; y--) { const v = c.get(x, y, z); if (v === SKIP) continue; if (solid(v)) return y; if (v === B.lava) return -1e9; } return -1e9; };
    for (const t of things) {
      if (t.x < c.x0 || t.x > c.x1 || t.z < c.z0 || t.z > c.z1) continue;
      const g = top(t.x, t.z); if (g < -1e8) continue;
      const set = (dx, dy, dz, b) => { const x = t.x + dx, z = t.z + dz; if (b) c.set(x, g + dy, z, b); };
      const u = (k) => H(t.x, k, t.z, t.s);
      if (t.t === 'heap') { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const h = 3 - Math.abs(a) - Math.abs(b); for (let q = 1; q <= Math.min(2, h - 1 + (u(a * 3 + b + 9) < 0.4 ? 1 : 0)); q++) set(a, q, b, q === 1 && u(q + a) < 0.5 ? K.block : K.bone); } }
      else if (t.t === 'ribs') { for (let a = -3; a <= 3; a += 2) { for (let q = 1; q <= 3; q++) { set(a, q, -2 + (q === 3 ? 1 : 0), K.block); set(a, q, 2 - (q === 3 ? 1 : 0), K.block); } set(a, 4, 0, K.block); set(a, 1, 0, K.bone); } for (let a = -3; a <= 3; a++) set(a, 1, 0, a % 2 ? K.bone : K.block); }
      else if (t.t === 'cairn') { for (let q = 1; q <= 3; q++) set(0, q, 0, q === 3 ? K.bone : K.block); set(1, 1, 0, K.bone); set(0, 1, 1, K.bone); set(-1, 1, 0, K.bone); set(0, 4, 0, K.fire && u(1) < 0.4 ? K.fire : 0); }
      else if (t.t === 'corpse') { for (let q = 1; q <= 5; q++) set(0, q, 0, K.fence); set(1, 5, 0, K.fence); set(2, 5, 0, K.fence); for (let q = 2; q <= 4; q++) set(2, q, 0, K.chain); set(2, 1, 0, K.bone); set(2, 2, 0, K.block); set(3, 1, 0, K.bone); set(-1, 1, 1, K.bone); }
      else if (t.t === 'gibbet') { for (let q = 1; q <= 6; q++) set(0, q, 0, K.fence); set(1, 6, 0, K.fence); for (let q = 3; q <= 5; q++) set(1, q, 0, K.chain); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { if (Math.abs(a) + Math.abs(b) === 0) continue; } set(1, 2, 0, K.bars); set(2, 2, 0, K.bars); set(0, 2, 0, 0); for (const [a, b] of [[1, 0], [1, 1], [1, -1]]) { set(a + 1, 1, b, K.bars); } set(1, 1, 0, K.bone); set(1, 2, 0, K.bone); }
      else { set(0, 1, 0, K.silt); set(0, 2, 0, K.fire); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) set(a, 1, b, u(a + b + 5) < 0.7 ? K.bone : 0); }
    }
  }, 2);
  return plan;
}

// the fortress makeover, added to a planned ember fortress: four spawner towers at the hall's corners, chained lamps and
// bone heaps in the arms, battlements and weeping obsidian over the corridors
export function makeoverFortress(plan, cx, cz, y0, o) {
  const K = M(), { R, HH, ARM, pid } = o;
  const at = (x, y, z, b) => { if (b) plan.op(x, y, z, x, y, z, c => c.set(x, y, z, b), 2); };
  // corner towers on the hall roof: a cage (classic blaze spawner) in each, ringed by walls and lamps
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const tx = cx + sx * (R - 2), tz = cz + sz * (R - 2);
    plan.mark(tx, y0 + HH + 1, tz, { t: 'cage', mob: 'lampwraith' });
    plan.op(tx - 2, y0 + HH, tz - 2, tx + 2, y0 + HH + 6, tz + 2, c => c.box(tx - 2, y0 + HH, tz - 2, tx + 2, y0 + HH + 6, tz + 2, (x, y, z) => {
      const e = Math.max(Math.abs(x - tx), Math.abs(z - tz)), dy = y - y0 - HH;
      if (dy === 0) return K.chis; if (dy === 6) return e <= 2 && (x + z) % 2 ? K.wall : 0;
      if (e === 2) return dy <= 3 ? (dy === 2 && (x + z) % 2 ? K.bars : K.brick) : (dy === 4 || dy === 5) && (x + z) % 2 ? K.wall : 0;
      if (e === 0 && dy === 1) return K.cage; if (e === 1 && dy === 1 && Math.abs(x - tx) + Math.abs(z - tz) === 2) return K.lamp; return 0;
    }), 2);
  }
  // each arm: hanging chains with lamps, bone heaps and weeping obsidian beneath the roof line
  for (let dir = 0; dir < 4; dir++) for (let d = 14; d < ARM - 4; d += 6) {
    const px = dir < 2 ? cx + (dir ? -d : d) : cx, pz = dir < 2 ? cz : cz + (dir === 2 ? d : -d);
    for (let q = 4; q >= 3; q--) at(px, y0 + q, pz, K.chain); at(px, y0 + 2, pz, K.lamp);
    const sx = dir < 2 ? 0 : 1, sz = dir < 2 ? 1 : 0, s = H(px, 3, pz, pid) < 0.5 ? 1 : -1;
    if (H(px, 5, pz, pid) < 0.7) { at(px + sx * s, y0 + 1, pz + sz * s, K.bone); if (H(px, 6, pz, pid) < 0.4) at(px + sx * s, y0 + 2, pz + sz * s, K.block); }
    if (H(px, 7, pz, pid) < 0.4) at(px, y0 + 4 - 1, pz + (dir < 2 ? 1 : 0), K.weep);
    // battlement merlons on the roof edge
    for (const o2 of [-3, 3]) at(px + sx * o2, y0 + 6, pz + sz * o2, K.wall);
  }
  // the dead around the hall: bone heaps on the dais steps, soul fire at the gate
  for (let k = 0; k < 10; k++) { const a = H(k, 1, 7, pid) * 6.283, r = 4 + H(k, 2, 7, pid) * (R - 6), x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r); at(x, y0 + 1, z, k % 3 ? K.bone : K.block); }
}
