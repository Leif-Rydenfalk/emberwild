// The relic places: dark-fantasy set pieces seen from far off and read up close (README "Lore canon"; Leif 2026-11-29:
// "take inspiration from dark fantasy lore and art ... the art and the feel and ambience and the landscape"; art
// reference docs/art/reference: sharp spires, a dark catholic vibe, haunted valleys of dead gnarled trees and bones).
//   fallen_colossus    a king's statue 25-45 high, broken at the chest, chained, its crowned head fallen at its feet
//   god_bones          the ribs and skull of something that fell from the sky, half sunk in a hill, a dead grove round it
//   black_spire        a jagged black needle 40-64 high the Hunger raised in one night, a bell in its throat, ash at its foot
//   lone_belfry        a lonely bell tower on the heights, a needle roof, its cemetery of leaning stones round it
//   candle_ossuary     a half-sunk chapel of skulls, candles burning in rows, an altar tablet
//   pilgrim_graves     a road of graves with staffs, offerings and wick-posts (our own grave marker: a post with a ring)
//   hollow_god_shrine  standing stones round an eclipse floor and a faceless idol; withered grove, ash ground
//   thorn_crown        a crown of thorn-trunks curling over a throne where a crowned skeleton sits
//   crag_needles       sheer stone needles 30-70 high with dark spire-pines on their ledges, a cairn on the tallest
//   chasm_bridge       a rift torn through the land, its old arched bridge broken in the middle
// Every one builds from precomputed voxels grouped by 16 x 16 column (one op each), so a section query only walks its
// own cells. Story lines come from src/lore/voice.js (tablets and gravestones read them through loreAt).
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, DIRS } from './core.js';
import { levelSite } from './arch.js';
import { INSCRIPTIONS, EPITAPHS } from '../lore/voice.js';

export const RELIC_KINDS = ['fallen_colossus', 'god_bones', 'black_spire', 'lone_belfry', 'candle_ossuary', 'pilgrim_graves', 'hollow_god_shrine', 'thorn_crown', 'crag_needles', 'chasm_bridge'];
// radius of everything each kind writes (tested), used by the siting tables in structures.js
export const RELIC_R = { fallen_colossus: 34, god_bones: 34, black_spire: 22, lone_belfry: 18, candle_ossuary: 12, pilgrim_graves: 20, hollow_god_shrine: 20, thorn_crown: 16, crag_needles: 30, chasm_bridge: 40 };

// a voxel buffer: cells keyed by position, flushed into plan ops per 16 x 16 column (hard sets layer 1, soft decor layer 2)
export class Vox {
  constructor(plan, r) { this.plan = plan; this.cx = plan.site.x; this.cz = plan.site.z; this.r = r; this.m = new Map(); }
  set(x, y, z, b, soft = false) {
    if (b === undefined || b === null || Math.abs(x - this.cx) > this.r || Math.abs(z - this.cz) > this.r) return;
    this.m.set(x + ',' + y + ',' + z, [x, y, z, b, soft]);
  }
  soft(x, y, z, b) { const k = x + ',' + y + ',' + z; if (!this.m.has(k)) this.set(x, y, z, b, true); }
  has(x, y, z) { const c = this.m.get(x + ',' + y + ',' + z); return c && c[3] ? c[3] : 0; }
  flush() {
    const groups = new Map();
    for (const c of this.m.values()) { const k = Math.floor(c[0] / 16) + ':' + Math.floor(c[2] / 16); let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(c); }
    for (const g of groups.values()) {
      let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
      for (const c of g) { x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); z0 = Math.min(z0, c[2]); x1 = Math.max(x1, c[0]); y1 = Math.max(y1, c[1]); z1 = Math.max(z1, c[2]); }
      const hard = g.filter(c => !c[4]), soft = g.filter(c => c[4]);
      if (hard.length) this.plan.op(x0, y0, z0, x1, y1, z1, ctx => { for (const c of hard) ctx.set(c[0], c[1], c[2], c[3]); }, 1);
      if (soft.length) this.plan.op(x0, y0, z0, x1, y1, z1, ctx => { for (const c of soft) ctx.soft(c[0], c[1], c[2], c[3]); }, 2);
    }
  }
}
// a local frame facing one of the four directions: a along, s to the side
export const frame = (cx, cz, d) => { const [fx, fz] = DIRS[d]; return (a, s) => [cx + a * fx - s * fz, cz + a * fz + s * fx]; };
const pick = (arr, h) => arr[Math.floor(h * arr.length) % arr.length];
const story = (kind, rng, extra = []) => {
  const lines = INSCRIPTIONS[kind] || [];
  const a = rng.int(0, lines.length - 1);
  return { kind, title: null, lines: [...extra, lines[a], lines[(a + 1) % lines.length]].filter(Boolean), flags: {}, living: false, lootHints: [], state: 'ruined', severity: 0.6 };
};

// ---- shared props ----
// a gnarled dead tree: a leaning, twisting trunk and a few crooked bare branches (the haunted valley's trees)
function deadTree(v, x, g, z, h, seed) {
  let px = x, pz = z; const lean = H(x, 1, z, seed) * 6.283, lx = Math.cos(lean), lz = Math.sin(lean);
  for (let k = 1; k <= h; k++) {
    v.set(Math.round(px), g + k, Math.round(pz), B.dead_wood);
    if (k > 2 && H(x, k, z, seed + 1) < 0.35) { px += lx * 0.7; pz += lz * 0.7; v.set(Math.round(px), g + k, Math.round(pz), B.dead_wood); }
    if (k > h * 0.45 && H(x, k, z, seed + 2) < 0.4) {   // a crooked branch: out, then up and out again
      const a = H(x, k, z, seed + 3) * 6.283, bl = 2 + Math.floor(H(x, k, z, seed + 4) * 3);
      for (let s = 1; s <= bl; s++) v.soft(Math.round(px + Math.cos(a) * s), g + k + (s >> 1), Math.round(pz + Math.sin(a) * s), B.dead_wood);
    }
  }
  const tx = Math.round(px), tz = Math.round(pz);
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1]]) if (H(tx, a, tz + b, seed + 5) < 0.6) v.soft(tx + a, g + h + 1, tz + b, B.dead_wood);
}
// a dark spire-pine: tall, narrow, layered dark green tiers to a sharp tip (the reference's black-green conifers)
function spirePine(v, x, g, z, h, seed) {
  const leaf = B.pine_leaves ?? B.leaves, log = B.pine_log ?? B.dead_wood;
  for (let k = 1; k < h; k++) v.set(x, g + k, z, log);
  for (let k = 3; k <= h + 1; k++) {
    const up = (k - 3) / Math.max(1, h - 2), tier = (k % 3), r = Math.max(0, Math.round((1 - up) * 2.6 - (tier === 0 ? 1 : 0)));
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if ((a || b || k >= h) && Math.abs(a) + Math.abs(b) <= r + (r > 1 ? 0 : 1) && H(x + a, k, z + b, seed) < 0.92) v.soft(x + a, g + k, z + b, leaf);
  }
  v.soft(x, g + h + 2, z, leaf);
}
// a wick-post (our grave and wayside marker): a stone post crowned by a ring, a candle at its foot
function wickPost(v, x, g, z, d, seed) {
  const [fx, fz] = DIRS[d], side = (s) => [x - s * fz, z + s * fx];
  for (let k = 1; k <= 3; k++) v.set(x, g + k, z, B.stone_brick_wall ?? B.cobblestone_wall ?? B.colossus_stone);
  for (const [s, y] of [[-1, 4], [1, 4], [-1, 5], [1, 5], [0, 6]]) { const [a, b] = side(s); v.set(a, g + y, b, B.colossus_stone); }
  v.set(x, g + 4, z, B.colossus_stone);
  if (H(x, 9, z, seed) < 0.6) { const [a, b] = side(1); v.soft(a, g + 1, b, B.white_candle_1_lit ?? B.candle); }
}
// a grave: a mound, a stone at its head that may lean (a stair block tilted into the ground reads as leaning), an offering
function grave(v, x, g, z, d, seed, i) {
  const [fx, fz] = DIRS[d], h = (k) => H(x, k, z, seed + i);
  for (let a = 0; a < 2; a++) v.set(x + fx * a, g, z + fz * a, h(1) < 0.5 ? B.coarse_dirt ?? B.dirt : B.podzol ?? B.dirt);
  const hx = x - fx, hz = z - fz, form = h(2);
  if (form < 0.45) v.set(hx, g + 1, hz, B.gravestone);
  else if (form < 0.7) wickPost(v, hx, g, hz, d, seed + i);
  else if (form < 0.85) v.set(hx, g + 1, hz, B.pilgrim_staff);
  else { v.set(hx, g + 1, hz, B['stone_brick_stairs_' + ((d + 2) % 4)] ?? B.gravestone); }   // a stone sunk and leaning
  const off = h(3);
  if (off < 0.3) v.soft(x + fx, g + 1, z + fz, B.offering_bowl);
  else if (off < 0.5) v.soft(x + fx, g + 1, z + fz, B.white_candle_2_lit ?? B.candle);
  else if (off < 0.6) v.soft(x, g + 1, z, B.skull_candle);
  else if (off < 0.7) v.soft(x, g + 1, z, B.withered_shrub);
}
// ash and dead ground in a ragged disc
function blight(v, T, cx, cz, r0, r1, seed) {
  for (let x = cx - r1; x <= cx + r1; x++) for (let z = cz - r1; z <= cz + r1; z++) {
    const d = Math.hypot(x - cx, z - cz), h = H(x, 3, z, seed); if (d > r1 || d < r0) continue;
    if (h < 0.75 - (d - r0) / (r1 - r0 + 1) * 0.6) { const g = T.ground(x, z); if (T.water(x, z) > g) continue; v.set(x, g, z, h < 0.3 ? B.ashsoil : h < 0.5 ? B.coarse_dirt ?? B.ashsoil : B.podzol ?? B.ashsoil); if (h < 0.06) v.soft(x, g + 1, z, B.black_thorns); else if (h > 0.7 && h < 0.73) v.soft(x, g + 1, z, B.bone_pile); }
  }
}
function grove(v, T, cx, cz, r0, r1, n, seed, kind = 'dead') {
  for (let k = 0; k < n; k++) {
    const a = H(k, 1, 2, seed) * 6.283, d = r0 + H(k, 3, 4, seed) * (r1 - r0), x = Math.round(cx + Math.cos(a) * d), z = Math.round(cz + Math.sin(a) * d), g = T.ground(x, z);
    if (T.water(x, z) > g) continue;
    if (kind === 'dead') deadTree(v, x, g, z, 4 + Math.floor(H(k, 5, 6, seed) * 6), seed + k); else spirePine(v, x, g, z, 9 + Math.floor(H(k, 5, 6, seed) * 10), seed + k);
  }
}
const lowest = (T, cx, cz, r) => { let m = 1e9; for (let a = -r; a <= r; a += Math.max(1, r)) for (let b = -r; b <= r; b += Math.max(1, r)) m = Math.min(m, T.ground(cx + a, cz + b)); return m; };
const decayed = (x, y, z, seed, p) => H(x, y, z, seed + 77) < p;

// ---- the kinds ----
export function planFallenColossus(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9601, seed), v = new Vox(plan, RELIC_R.fallen_colossus);
  plan.story = story('fallen_colossus', rng);
  const d = rng.int(0, 3), S = rng.pick([2, 2, 3]), at = frame(site.x, site.z, d), g = lowest(T, site.x, site.z, 4 * S), sd = seed + site.id;
  const stone = (x, y, z) => decayed(x, y, z, sd, 0.06) ? B.mossy_cobblestone : H(x, y, z, sd) < 0.12 ? B.mossy_stone_bricks : B.colossus_stone;
  const box = (a0, h0, s0, a1, h1, s1, b) => { for (let a = a0; a <= a1; a++) for (let s = s0; s <= s1; s++) { const [x, z] = at(a, s); for (let y = g + h0; y <= g + h1; y++) v.set(x, y, z, typeof b === 'function' ? b(x, y, z) : b); } };
  const pose = rng.pick(['standing', 'standing', 'kneeling']);
  // plinth, sunk and cracked
  box(-3 * S, -4, -4 * S, 3 * S, 1, 4 * S, (x, y, z) => decayed(x, y, z, sd, 0.08) ? B.cobblestone : B.stone_bricks);
  const legTop = pose === 'standing' ? 10 * S : 4 * S;
  // legs (a knee on the plinth when kneeling), banded with chained stone
  for (const s of [-2 * S, 2 * S]) {
    if (pose === 'kneeling' && s > 0) { box(-S, 2, s - S + 1, S * 3, 2 + S, s + S - 1, stone); box(-S, 2, s - S + 1, 0, legTop, s + S - 1, stone); }
    else box(-S + 1, 2, s - S + 1, S - 1, legTop, s + S - 1, stone);
    box(-S + 1, legTop - 3 * S, s - S + 1, S - 1, legTop - 3 * S, s + S - 1, B.chained_stone);
  }
  // hips, torso broken jaggedly at the chest
  const hip = legTop + 1, chest = hip + 7 * S;
  box(-S, hip, -3 * S, S, hip + 2 * S, 3 * S, stone);
  for (let a = -S; a <= S; a++) for (let s = -3 * S + 1; s <= 3 * S - 1; s++) {
    const top = chest - Math.floor(H(a, s, 5, sd) * 3 * S) - (Math.abs(s) > 2 * S ? S : 0); const [x, z] = at(a, s);
    for (let y = g + hip + 2 * S; y <= g + top; y++) v.set(x, y, z, stone(x, y, z));
    if (H(a, s, 6, sd) < 0.25) v.soft(x, g + top + 1, z, B.moss_block);
  }
  // one arm raised and snapped at the elbow; the other hangs, its hand chained to the plinth
  box(-S + 1, chest - 3 * S, 3 * S, S - 1, chest + 2 * S, 4 * S - 1, stone);
  box(-S + 1, hip - 2 * S, -4 * S + 1, S - 1, chest - 2 * S, -3 * S, stone);
  for (let k = 0; k < 2 * S + 2; k++) { const [x, z] = at(2 + k, -4 * S); v.set(x, g + 2 + Math.max(0, hip - 2 * S - 2 - k), z, B.iron_chain); }
  // chains from the shoulders down to iron stakes in the ground, both sides
  for (const s of [-1, 1]) for (let k = 0; k <= 4 * S + 4; k++) { const [x, z] = at(-S - k, s * (3 * S + Math.floor(k / 2))); v.set(x, g + Math.max(2, chest - 2 * S - k), z, B.iron_chain); }
  // the head on the ground before it, tipped on its side, its crown of thorns and gold still on
  const hd = 2 * S + 1, ha = 6 * S + 2, hs = rng.int(-2, 2);
  for (let a = 0; a <= hd; a++) for (let s = 0; s <= hd; s++) for (let h = 0; h <= hd; h++) {
    const [x, z] = at(ha + a, hs + s), gy = T.ground(x, z) - 1;
    const face = a === 0 && h > 0 && h < hd; v.set(x, gy + h, z, face && s > 0 && s < hd && (s === 1 || s === hd - 1) && h === Math.floor(hd * 0.6) ? B.colossus_face : stone(x, gy + h, z));
  }
  // the crown on the side it fell on: a gold band with thorn points
  for (let a = 0; a <= hd; a++) for (let h = 0; h <= hd; h++) if (h === 0 || h === hd || a === 0 || a === hd || (a + h) % 3 === 0) { const [x, z] = at(ha + a, hs + hd + 1); v.soft(x, T.ground(x, z) - 1 + h, z, B.colossus_crown); }
  for (let a = 0; a <= hd; a += 2) { const [x, z] = at(ha + a, hs + hd + 2); v.soft(x, T.ground(x, z) + 1, z, B.black_thorns); }
  plan.mark(...(() => { const [x, z] = at(-3 * S - 1, 0); return [x, g + 2, z]; })(), { t: 'lore', kind: 'colossus', altar: true });
  { const [x, z] = at(-3 * S - 1, 0); v.set(x, g + 2, z, B.lore_tablet); }
  // fallen rubble round the foot, moss, a few offerings
  for (let k = 0; k < 18 + 6 * S; k++) { const a = rng.range(0, 6.283), r = rng.range(4 * S, 9 * S), x = Math.round(site.x + Math.cos(a) * r), z = Math.round(site.z + Math.sin(a) * r), gy = T.ground(x, z); v.set(x, gy + 1, z, rng.chance(0.3) ? B.mossy_cobblestone : B.colossus_stone); if (rng.chance(0.3)) v.soft(x, gy + 2, z, B.moss_block); }
  grove(v, T, site.x, site.z, 10 * S, Math.min(RELIC_R.fallen_colossus - 3, 13 * S), 4 + S, sd, rng.chance(0.5) ? 'dead' : 'pine');
  site.r = RELIC_R.fallen_colossus; v.flush();
  return plan;
}

export function planGodBones(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9602, seed), v = new Vox(plan, RELIC_R.god_bones), sd = seed + site.id;
  plan.story = story('god_bones', rng); plan.story.ruin = 'evil';   // a place of the Hunger: dread rises here (magic/polarity.js)
  const d = rng.int(0, 3), at = frame(site.x, site.z, d), L = rng.int(22, 30), sink = rng.int(2, 5), bone = B.ancient_bone_block;
  blight(v, T, site.x, site.z, 0, 24, sd);
  // the spine: a wave that dives into the hill and comes up again
  for (let a = -L >> 1; a <= L >> 1; a++) {
    const [x, z] = at(a, 0), gy = T.ground(x, z), y = gy + Math.round(Math.sin(a * 0.25) * 2) - sink + 3;
    for (let s = -1; s <= 1; s++) { const [xx, zz] = at(a, s); if (y > gy - 2) v.set(xx, y, zz, bone); }
    // ribs every third vertebra: tall arches that curl over the spine, one side broken off now and then
    if (a % 3 === 0 && Math.abs(a) < L / 2 - 3) {
      const rh = Math.round(12 + Math.cos(a / L * 3.1) * 6), rw = Math.round(rh * 0.55);
      for (const side of [-1, 1]) {
        if (H(a, side, 1, sd) < 0.2) continue;
        const keep = H(a, side, 2, sd) < 0.3 ? 0.6 : 1;
        for (let t = 0; t <= 20 * keep; t++) { const th = t / 20 * Math.PI * 0.9, s = Math.round(Math.sin(th) * rw) * side, h = Math.round((1 - Math.cos(th)) * rh * 0.5 + Math.sin(th) * 2), [rx, rz] = at(a, s); v.set(rx, y + h, rz, bone); }
      }
    }
  }
  // the skull at the head end, half buried, horns curling back
  const [kx, kz] = at((L >> 1) + 4, 0), ky = T.ground(kx, kz) - 3;
  for (let a = -3; a <= 4; a++) for (let s = -3; s <= 3; s++) for (let h = 0; h <= 6; h++) {
    if ((a / 4) ** 2 + (s / 3.4) ** 2 + ((h - 3) / 3.5) ** 2 > 1) continue;
    const [x, z] = at((L >> 1) + 4 + a, s), eye = a === 3 && Math.abs(s) === 1 && h === 4;
    if (!eye) v.set(x, ky + h, z, bone);
  }
  for (const side of [-1, 1]) for (let t = 0; t < 9; t++) { const [x, z] = at((L >> 1) + 3 - t, side * (3 + Math.round(Math.sin(t * 0.4) * 2))); v.set(x, ky + 6 + Math.round(t * 0.7), z, bone); }
  grove(v, T, site.x, site.z, 14, 30, 9, sd, 'dead');
  const [tx, tz] = at(-(L >> 1) - 3, 2), tg = T.ground(tx, tz);
  v.set(tx, tg + 1, tz, B.lore_tablet); plan.mark(tx, tg + 1, tz, { t: 'lore', kind: 'bones' });
  for (let k = 0; k < 5; k++) { const [x, z] = at(-(L >> 1) - 2 + k, 3 + (k & 1)), gy = T.ground(x, z); v.soft(x, gy + 1, z, k & 1 ? B.skull_candle : B.offering_bowl); }
  site.r = RELIC_R.god_bones; v.flush();
  return plan;
}

export function planBlackSpire(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9603, seed), v = new Vox(plan, RELIC_R.black_spire), sd = seed + site.id;
  plan.story = story('black_spire', rng); plan.story.ruin = 'evil';   // a place of the Hunger: dread rises here (magic/polarity.js)
  const Hh = rng.int(40, 64), R0 = rng.range(3.5, 5.5), g = lowest(T, site.x, site.z, 5), tw = rng.range(0, 6.283);
  blight(v, T, site.x, site.z, 0, 20, sd);
  for (let k = -6; k <= Hh; k++) {
    const t = Math.max(0, k) / Hh, r = R0 * (1 - t) ** 1.25 + 0.6 + (k < 4 ? (4 - k) * 0.35 : 0);
    // three fins twisting up the needle
    for (let x = -8; x <= 8; x++) for (let z = -8; z <= 8; z++) {
      const a = Math.atan2(z, x), dd = Math.hypot(x, z), fin = Math.max(0, Math.cos((a - tw - t * 2.4) * 3)) ** 6 * (1.8 * (1 - t));
      if (dd <= r + fin + (H(x, k, z, sd) - 0.5) * 0.8) v.set(site.x + x, g + k, site.z + z, H(x, k, z, sd + 1) < 0.08 ? B.obsidian : B.spire_stone);
    }
  }
  // the throat: an opening two-thirds up with the bell hanging in it, soul light behind
  const ty = g + Math.round(Hh * 0.62), [fx, fz] = DIRS[rng.int(0, 3)];
  for (let k = 0; k < 4; k++) for (let s = -1; s <= 1; s++) for (let q = -3; q <= 3; q++) v.set(site.x + fx * q - fz * s, ty + k, site.z + fz * q + fx * s, 0);
  v.set(site.x, ty + 3, site.z, B.iron_chain); v.set(site.x, ty + 2, site.z, B.funeral_bell); v.set(site.x - fz, ty, site.z + fx, B.soul_lantern ?? B.skull_candle);
  // the foot: an iron-barred door, skull candles, chained stones
  for (let k = 1; k <= 3; k++) v.set(site.x + fx * Math.round(R0 + 1), g + k, site.z + fz * Math.round(R0 + 1), k === 3 ? B.spire_stone : B.iron_bars);
  for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283, x = Math.round(site.x + Math.cos(a) * (R0 + 4)), z = Math.round(site.z + Math.sin(a) * (R0 + 4)), gy = T.ground(x, z); v.set(x, gy + 1, z, k % 2 ? B.chained_stone : B.spire_stone); v.soft(x, gy + 2, z, k % 2 ? B.skull_candle : B.black_thorns); }
  const lx = site.x + fx * Math.round(R0 + 3), lz = site.z + fz * Math.round(R0 + 3), lg = T.ground(lx, lz);
  v.set(lx, lg + 1, lz, B.lore_tablet); plan.mark(lx, lg + 1, lz, { t: 'lore', kind: 'spire', altar: true });
  grove(v, T, site.x, site.z, 11, 20, 7, sd, 'dead');
  site.r = RELIC_R.black_spire; v.flush();
  return plan;
}

export function planLoneBelfry(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9604, seed), v = new Vox(plan, RELIC_R.lone_belfry), sd = seed + site.id;
  plan.story = story('lone_belfry', rng, [EPITAPHS[rng.int(0, EPITAPHS.length - 1)]]);
  const g = lowest(T, site.x, site.z, 3), Ht = rng.int(18, 27), roof = rng.int(10, 15), x0 = site.x - 2, z0 = site.z - 2, x1 = site.x + 2, z1 = site.z + 2, broken = rng.int(0, 3);
  levelSite(plan, x0 - 1, z0 - 1, x1 + 1, z1 + 1, g, { margin: 2, clear: 4, top: null, found: () => B.cobblestone, surface: B.podzol ?? B.grass });
  for (let y = g - 4; y <= g + Ht; y++) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    const edge = x === x0 || x === x1 || z === z0 || z === z1; if (!edge && y > g) continue;
    const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
    const open = y >= g + Ht - 3 && !corner;                         // the belfry openings
    const door = y > g && y <= g + 2 && x === site.x && z === z0;
    const slit = !corner && y % 5 === 0 && y > g + 3 && (x === site.x || z === site.z);
    const gone = broken === 0 && x === x1 && y > g + Ht * 0.6 && H(x, y, z, sd) < 0.5;
    if (open || door || gone) continue;
    v.set(x, y, z, slit ? B.iron_bars : H(x, y, z, sd) < 0.25 ? B.mossy_stone_bricks : H(x, y, z, sd + 1) < 0.12 ? B.cracked_stone_bricks : B.stone_bricks);
  }
  // the bell under a needle roof (a dark slate spire that rises sharp, the reference's spires)
  v.set(site.x, g + Ht - 1, site.z, B.iron_chain); v.set(site.x, g + Ht - 2, site.z, B.funeral_bell);
  for (let k = 0; k <= roof; k++) { const r = Math.max(0, Math.round(3 * (1 - k / roof) ** 1.6)); for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) if (Math.max(Math.abs(x), Math.abs(z)) === r) v.set(site.x + x, g + Ht + 1 + k, site.z + z, B.slate_tiles ?? B.spire_stone); }
  v.set(site.x, g + Ht + roof + 2, site.z, B.iron_bars);
  // its cemetery: rows of graves, stones leaning, a low broken wall, dead trees and spire-pines
  let i = 0;
  for (let row = 0; row < 3; row++) for (let col = -3; col <= 3; col++) {
    if (rng.chance(0.3)) continue;
    const x = site.x + col * 2 + (row & 1), z = site.z + 6 + row * 3; if (Math.hypot(x - site.x, z - site.z) > RELIC_R.lone_belfry - 3) continue;
    const gy = T.ground(x, z); if (T.water(x, z) > gy) continue;
    grave(v, x, gy, z, 2, sd, i++);
  }
  for (let a = -9; a <= 9; a++) for (const z of [site.z + 4, site.z + 15]) if (H(a, z, 1, sd) < 0.65) { const x = site.x + a, gy = T.ground(x, z); v.set(x, gy + 1, z, H(a, z, 2, sd) < 0.3 ? B.mossy_cobblestone : B.cobblestone); }
  grove(v, T, site.x, site.z, 9, 16, 5, sd, rng.chance(0.5) ? 'dead' : 'pine');
  v.set(site.x + 1, g + 1, z0 + 1, B.lore_tablet); plan.mark(site.x + 1, g + 1, z0 + 1, { t: 'lore', kind: 'belfry' });
  site.r = RELIC_R.lone_belfry; v.flush();
  return plan;
}

export function planCandleOssuary(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9605, seed), v = new Vox(plan, RELIC_R.candle_ossuary), sd = seed + site.id;
  plan.story = story('candle_ossuary', rng);
  const g = lowest(T, site.x, site.z, 4), fl = g - 3, hw = rng.int(3, 4), hl = rng.int(5, 7), d = rng.pick([0, 2]), [fx, fz] = DIRS[d];
  const at = frame(site.x, site.z, d);
  levelSite(plan, site.x - hl - 1, site.z - hl - 1, site.x + hl + 1, site.z + hl + 1, g, { margin: 2, clear: 7, top: null, found: () => B.cobblestone, surface: B.podzol ?? B.grass });
  for (let a = -hl; a <= hl; a++) for (let s = -hw; s <= hw; s++) {
    const [x, z] = at(a, s), wall = Math.abs(a) === hl || Math.abs(s) === hw;
    v.set(x, fl - 1, z, B.bone_bricks ?? B.stone_bricks);
    for (let y = fl; y <= g + 4; y++) {
      if (!wall) { v.set(x, y, z, 0); continue; }
      const door = a === -hl && Math.abs(s) <= 0 && y <= fl + 2;
      v.set(x, y, z, door ? 0 : y < g ? B.ossuary_wall : H(x, y, z, sd) < 0.3 ? B.bone_bricks ?? B.stone_bricks : B.mossy_stone_bricks);
    }
    // the roof: a steep pitch of slate with a broken hole letting a shaft of light in
    const ridge = g + 5 + (hw - Math.abs(s)); if (!(Math.abs(a) < 2 && s === 1)) v.set(x, ridge, z, B.slate_tiles ?? B.stone_bricks);
  }
  // steps down to the door
  for (let k = 0; k < 4; k++) { const [x, z] = at(-hl - 1 - k, 0); for (let y = fl + k; y <= g + 3; y++) v.set(x, y, z, 0); v.set(x, fl + k - 1, z, B.stone_bricks); }
  // inside: shelves of skulls with candles along both walls, the altar at the far end
  for (let a = -hl + 1; a <= hl - 2; a++) for (const s of [-hw + 1, hw - 1]) { const [x, z] = at(a, s); v.set(x, fl, z, B.bone_bricks ?? B.stone_bricks); v.set(x, fl + 1, z, (a & 1) ? B.skull_candle : B.white_candle_3_lit ?? B.skull_candle); }
  const [ax, az] = at(hl - 1, 0);
  v.set(ax, fl, az, B.altar_stone ?? B.stone_bricks); v.set(ax, fl + 1, az, B.lore_tablet); plan.mark(ax, fl + 1, az, { t: 'lore', kind: 'ossuary', altar: true });
  for (const s of [-1, 1]) { const [x, z] = at(hl - 1, s); v.set(x, fl, z, B.bone_pile ?? B.bone_bricks); v.set(x, fl + 1, z, B.skull_candle); }
  if (rng.chance(0.6)) { const [x, z] = at(hl - 2, -hw + 2); v.set(x, fl, z, B.chest); plan.mark(x, fl, z, { t: 'chest', table: 'relic', kind: 'candle_ossuary' }); }
  void fx; void fz;
  site.r = RELIC_R.candle_ossuary; v.flush();
  return plan;
}

export function planPilgrimGraves(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9606, seed), v = new Vox(plan, RELIC_R.pilgrim_graves), sd = seed + site.id;
  const ep = rng.int(0, EPITAPHS.length - 1);
  plan.story = story('pilgrim_graves', rng, [EPITAPHS[ep], EPITAPHS[(ep + 5) % EPITAPHS.length]]);
  const d = rng.int(0, 3), at = frame(site.x, site.z, d), n = rng.int(4, 9), bend = rng.range(-0.25, 0.25);
  // the worn path the pilgrims walked, graves to one side where they lay down
  for (let a = -18; a <= 18; a++) {
    const s0 = Math.round(Math.sin(a * 0.12) * 2 + a * bend);
    for (let s = s0 - 1; s <= s0; s++) { const [x, z] = at(a, s), gy = T.ground(x, z); if (T.water(x, z) > gy) continue; if (H(x, 1, z, sd) < 0.8) v.set(x, gy, z, H(x, 2, z, sd) < 0.5 ? B.gravel : B.coarse_dirt ?? B.gravel); }
    const k = a + 16; if (k % 4 === 0 && k / 4 < n) { const s = s0 + 3, [x, z] = at(a, s), gy = T.ground(x, z); if (T.water(x, z) <= gy) { grave(v, x, gy, z, (d + 2) % 4 === 0 ? 0 : d, sd, k); plan.mark(x, gy + 1, z, { t: 'lore', kind: 'grave' }); } }
  }
  // the first wick-post where the road meets the graves; dead trees and a spire-pine or two
  { const [x, z] = at(-19, 0), gy = T.ground(x, z); wickPost(v, x, gy, z, d, sd); }
  grove(v, T, site.x, site.z, 8, 18, 5, sd, rng.chance(0.6) ? 'dead' : 'pine');
  site.r = RELIC_R.pilgrim_graves; v.flush();
  return plan;
}

export function planHollowGodShrine(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9607, seed), v = new Vox(plan, RELIC_R.hollow_god_shrine), sd = seed + site.id;
  plan.story = story('hollow_god_shrine', rng); plan.story.ruin = 'evil';   // a place of the Hunger: dread rises here (magic/polarity.js)
  const g = T.ground(site.x, site.z), R = rng.int(7, 9), n = rng.int(7, 11);
  levelSite(plan, site.x - 4, site.z - 4, site.x + 4, site.z + 4, g, { margin: 2, clear: 12, top: null, found: () => B.spire_stone, surface: B.ashsoil });
  blight(v, T, site.x, site.z, 4, 19, sd);
  // the eclipse floor
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) { const dd = Math.hypot(x, z); if (dd <= 4.4) v.set(site.x + x, g, site.z + z, dd < 1.5 ? B.eclipse_stone : dd < 3.2 ? B.spire_stone : B.colossus_stone); }
  // the standing stones, some fallen
  for (let k = 0; k < n; k++) {
    const a = k / n * 6.283, x = Math.round(site.x + Math.cos(a) * R), z = Math.round(site.z + Math.sin(a) * R), gy = T.ground(x, z), h = rng.int(3, 6);
    if (rng.chance(0.25)) { for (let q = 0; q < h; q++) v.set(Math.round(x + Math.cos(a) * q), T.ground(Math.round(x + Math.cos(a) * q), Math.round(z + Math.sin(a) * q)) + 1, Math.round(z + Math.sin(a) * q), B.colossus_stone); continue; }
    for (let q = 1; q <= h; q++) v.set(x, gy + q, z, q === h && rng.chance(0.4) ? B.colossus_face : B.colossus_stone);
    if (rng.chance(0.4)) v.soft(x, gy + h + 1, z, B.skull_candle);
  }
  // the faceless idol: a robed figure on the eclipse, its head a smooth stone with no face, hands chained
  const ih = rng.int(7, 9);
  for (let q = 1; q <= ih; q++) { const r = q < 3 ? 1 : q < ih - 2 ? (q % 2 ? 1 : 0) : 0; for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) v.set(site.x + x, g + q, site.z + z, B.colossus_stone); }
  for (const s of [-1, 1]) { v.set(site.x + s * 2, g + ih - 3, site.z, B.colossus_stone); v.set(site.x + s * 2, g + ih - 4, site.z, B.iron_chain); v.set(site.x + s * 2, g + ih - 5, site.z, B.iron_chain); }
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) v.set(site.x + x, g + ih + 1, site.z + z, B.colossus_stone);
  v.set(site.x, g + ih + 2, site.z, B.colossus_stone);
  v.set(site.x + 3, g + 1, site.z, B.lore_tablet); plan.mark(site.x + 3, g + 1, site.z, { t: 'lore', kind: 'forgotten_god', altar: true });
  if (rng.chance(0.5)) { v.set(site.x - 3, g + 1, site.z, B.chest); plan.mark(site.x - 3, g + 1, site.z, { t: 'chest', table: 'relic', kind: 'hollow_god_shrine' }); }
  for (const [a, b] of [[-3, 0], [0, 3], [0, -3]]) v.soft(site.x + a, g + 1, site.z + b, rng.chance(0.5) ? B.offering_bowl : B.black_candle_2_lit ?? B.skull_candle);
  grove(v, T, site.x, site.z, 12, 19, 9, sd, 'dead');
  site.r = RELIC_R.hollow_god_shrine; v.flush();
  return plan;
}

export function planThornCrown(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9608, seed), v = new Vox(plan, RELIC_R.thorn_crown), sd = seed + site.id;
  plan.story = story('thorn_crown', rng); plan.story.ruin = 'evil';   // a place of the Hunger: dread rises here (magic/polarity.js)
  const g = T.ground(site.x, site.z), R = rng.int(6, 8), n = rng.int(7, 10), Hc = rng.int(9, 13);
  levelSite(plan, site.x - 3, site.z - 3, site.x + 3, site.z + 3, g, { margin: 2, clear: 14, top: null, found: () => B.colossus_stone, surface: B.podzol ?? B.ashsoil });
  blight(v, T, site.x, site.z, 2, 15, sd);
  // the crown: thorn-trunks rising from a ring and curling in over the throne, thorns on every one
  for (let k = 0; k < n; k++) {
    const a0 = k / n * 6.283 + rng.range(-0.15, 0.15);
    for (let t = 0; t <= Hc; t++) {
      const f = t / Hc, r = R - Math.sin(f * 2.2) * R * 0.55, a = a0 + f * 0.6, x = Math.round(site.x + Math.cos(a) * r), z = Math.round(site.z + Math.sin(a) * r), y = T.ground(x, z) + 1 + t - (f > 0.8 ? Math.round((f - 0.8) * 10) : 0);
      v.set(x, y, z, B.dead_wood);
      if (H(k, t, 1, sd) < 0.45) v.soft(x + (H(k, t, 2, sd) < 0.5 ? 1 : -1), y, z, B.black_thorns);
      if (H(k, t, 3, sd) < 0.3) v.soft(x, y, z + (H(k, t, 4, sd) < 0.5 ? 1 : -1), B.black_thorns);
    }
  }
  // the throne and its king: stone steps, a high back, bones crowned in gold
  const [fx, fz] = DIRS[rng.int(0, 3)];
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) v.set(site.x + x, g + 1, site.z + z, B.colossus_stone);
  v.set(site.x, g + 2, site.z, B.colossus_stone);
  for (let q = 2; q <= 5; q++) for (const s of [-1, 0, 1]) v.set(site.x - fx + -fz * s, g + q, site.z - fz + fx * s, q === 5 && s === 0 ? B.colossus_crown : B.colossus_stone);
  v.set(site.x, g + 3, site.z, B.bone_pile ?? B.ancient_bone_block); v.set(site.x, g + 4, site.z, B.ash_skull ?? B.skull_candle); v.soft(site.x, g + 5, site.z, B.colossus_crown);
  if (rng.chance(0.6)) { v.set(site.x - fx * 2 + fz * 2, g + 2, site.z - fz * 2 - fx * 2, B.chest); plan.mark(site.x - fx * 2 + fz * 2, g + 2, site.z - fz * 2 - fx * 2, { t: 'chest', table: 'relic', kind: 'thorn_crown' }); }
  v.set(site.x + fx * 2, g + 2, site.z + fz * 2, B.lore_tablet); plan.mark(site.x + fx * 2, g + 2, site.z + fz * 2, { t: 'lore', kind: 'thorns', altar: true });
  grove(v, T, site.x, site.z, 10, 15, 5, sd, 'dead');
  site.r = RELIC_R.thorn_crown; v.flush();
  return plan;
}

export function planCragNeedles(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9609, seed), v = new Vox(plan, RELIC_R.crag_needles), sd = seed + site.id;
  plan.story = { kind: 'crag_needles', lines: ['the road ends at the edge', 'stand here, and see where they all went'], flags: {}, living: false, lootHints: [], state: 'wild', severity: 0.2 };
  const n = rng.int(3, 7), rocks = [B.stone, B.andesite ?? B.stone, B.tuff ?? B.stone, B.granite ?? B.stone];
  let tallest = null;
  for (let k = 0; k < n; k++) {
    const a = rng.range(0, 6.283), dd = k === 0 ? 0 : rng.range(6, 20), cx = Math.round(site.x + Math.cos(a) * dd), cz = Math.round(site.z + Math.sin(a) * dd);
    const R0 = k === 0 ? rng.range(4, 6.5) : rng.range(2, 4.5), Hn = Math.round((k === 0 ? rng.range(42, 70) : rng.range(22, 46))), g = lowest(T, cx, cz, Math.ceil(R0)) - 3, rock = rocks[k % rocks.length];
    if (!tallest || Hn > tallest.h) tallest = { x: cx, z: cz, g, h: Hn, r: R0 };
    for (let y = 0; y <= Hn; y++) {
      const t = y / Hn, r = R0 * (1 - t ** 1.7) + 0.5, ledge = y > 6 && H(k, y, 1, sd) < 0.12;
      for (let x = -Math.ceil(R0 + 2); x <= Math.ceil(R0 + 2); x++) for (let z = -Math.ceil(R0 + 2); z <= Math.ceil(R0 + 2); z++) {
        const dd2 = Math.hypot(x, z) + (H(cx + x, y >> 2, cz + z, sd) - 0.5) * 1.4;   // vertical grooves (the sheer fluted faces)
        if (dd2 > r + (ledge ? 1.2 : 0)) continue;
        const X = cx + x, Z = cz + z, top = dd2 > r - 1 && H(X, y + 1, Z, sd + 3) < 0.1;
        v.set(X, g + y, Z, top && y > 3 ? B.moss_block ?? rock : H(X, y, Z, sd + 2) < 0.1 ? B.cobblestone : rock);
      }
      if (ledge && H(k, y, 2, sd) < 0.6) { const la = H(k, y, 3, sd) * 6.283, lx = Math.round(cx + Math.cos(la) * (r + 0.6)), lz = Math.round(cz + Math.sin(la) * (r + 0.6)); spirePine(v, lx, g + y, lz, 5 + Math.floor(H(k, y, 4, sd) * 5), sd + y); }
    }
    // scree at the foot
    for (let q = 0; q < 10; q++) { const qa = rng.range(0, 6.283), qr = R0 + rng.range(1, 4), x = Math.round(cx + Math.cos(qa) * qr), z = Math.round(cz + Math.sin(qa) * qr); v.soft(x, T.ground(x, z) + 1, z, rng.chance(0.5) ? B.cobblestone : B.gravel); }
    if (H(k, 9, 9, sd) < 0.7) spirePine(v, cx, g + Hn, cz, 4 + Math.floor(H(k, 8, 8, sd) * 4), sd + k * 31);
  }
  // the vantage: a cairn and a pilgrim's staff on the tallest needle's top, the lonely figure's place
  { const t = tallest; v.set(t.x + 1, t.g + t.h + 1, t.z, B.cobblestone); v.set(t.x + 1, t.g + t.h + 2, t.z, B.mossy_cobblestone); v.set(t.x - 1, t.g + t.h + 1, t.z, B.pilgrim_staff); }
  grove(v, T, site.x, site.z, 10, 28, 10, sd, 'pine');
  site.r = RELIC_R.crag_needles; v.flush();
  return plan;
}

export function planChasmBridge(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9610, seed), v = new Vox(plan, RELIC_R.chasm_bridge), sd = seed + site.id;
  plan.story = { kind: 'chasm_bridge', lines: ['the bridge of the last crossing', 'they cut it behind them', 'the mist remembers the bottom'], flags: {}, living: false, lootHints: [], state: 'ruined', severity: 0.4 };
  const d = rng.int(0, 3), at = frame(site.x, site.z, d), L = rng.int(28, 38), W = rng.int(3, 5), depth = rng.int(22, 40), g = T.ground(site.x, site.z);
  // the rift: a jagged slot, wider at the top, its floor in shadow (moss and gravel at the bottom)
  for (let a = -L; a <= L; a++) {
    const taper = 1 - (Math.abs(a) / L) ** 3, w0 = W * taper + Math.sin(a * 0.3 + sd) * 1.2, off = Math.round(Math.sin(a * 0.09 + sd * 0.01) * 3);
    if (w0 < 0.6) continue;
    for (let s = -Math.ceil(w0 + 3); s <= Math.ceil(w0 + 3); s++) {
      const [x, z] = at(a, s + off), gy = T.ground(x, z), dd = Math.abs(s);
      const deep = Math.round(depth * taper);
      for (let y = gy - deep; y <= gy + 2; y++) {
        const wide = w0 + Math.max(0, (y - (gy - deep)) / Math.max(1, deep)) ** 2 * 2.5 + (H(x, y >> 1, z, sd) - 0.5);
        if (dd <= wide) v.set(x, y, z, y === gy - deep ? (H(x, y, z, sd) < 0.5 ? B.gravel : B.moss_block ?? B.gravel) : 0);
        else if (dd <= wide + 1 && y < gy && H(x, y, z, sd + 5) < 0.06) v.soft(x, y, z, B.hanging_vines ?? B.moss_block);
      }
    }
  }
  // the bridge across the middle: an arch of stone bricks with a parapet, its middle span fallen
  const span = Math.ceil(W + 5), gap = rng.int(1, 3);
  for (let s = -span - 2; s <= span + 2; s++) {
    if (Math.abs(s) < gap) continue;
    const arch = Math.round(Math.sqrt(Math.max(0, 1 - (s / (span + 2)) ** 2)) * 4);
    for (let a = -1; a <= 1; a++) {
      const [x, z] = at(a, s), y = g + arch - 3;
      v.set(x, y, z, H(x, y, z, sd) < 0.25 ? B.mossy_stone_bricks : B.stone_bricks);
      v.set(x, y - 1, z, B.stone_bricks);
      if (Math.abs(a) === 1 && H(x, s, z, sd) < 0.8) v.set(x, y + 1, z, (s % 4 === 0 ? B.balustrade_post : B.stone_balustrade) ?? B.stone_brick_wall);   // a balustrade (src/content/arcane.js)
    }
  }
  for (const s of [-span - 3, span + 3]) { const [x, z] = at(2, s), gy = T.ground(x, z); wickPost(v, x, gy, z, d, sd); }
  { const [x, z] = at(-2, -span - 3), gy = T.ground(x, z); v.set(x, gy + 1, z, B.lore_tablet); plan.mark(x, gy + 1, z, { t: 'lore', kind: 'chasm' }); }
  grove(v, T, site.x, site.z, 14, 36, 12, sd, rng.chance(0.7) ? 'pine' : 'dead');
  site.r = RELIC_R.chasm_bridge; v.flush();
  return plan;
}

export const RELIC_PLANNERS = {
  fallen_colossus: planFallenColossus, god_bones: planGodBones, black_spire: planBlackSpire, lone_belfry: planLoneBelfry, candle_ossuary: planCandleOssuary,
  pilgrim_graves: planPilgrimGraves, hollow_god_shrine: planHollowGodShrine, thorn_crown: planThornCrown, crag_needles: planCragNeedles, chasm_bridge: planChasmBridge,
};
export const RELIC_ELEMENTS = Object.fromEntries(RELIC_KINDS.map(k => [k, { footprint: [Math.round(RELIC_R[k] * 0.5), RELIC_R[k]], needs: { dry: true }, relations: ['marks', 'overlooks'], joins: { blight: true }, living: 0 }]));
