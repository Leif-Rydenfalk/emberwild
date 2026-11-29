// Magical architecture (Leif 2026-11-29: "fences and walls and bridges like this; flying castles; magical structures";
// docs/art/reference/07-fences-bridges-flying.jpg: a worn flagstone stair lined with stone balustrades leading to a long
// gothic curtain wall with a pointed-arch gate, spikes and a crowned finial, sheer crags, a blue moon, mist).
//   sky_castle        a floating island (an inverted cone of rock with hanging roots, a waterfall falling into mist, runes
//                     glowing on its underside) carrying a spired castle or a chapel on a balustraded flagstone terrace;
//                     a spiral stair of levitating slabs winds down to the ground, smaller islands float round it, linked
//                     by bridges of levitating slabs; soul braziers burn on the terraces. Rare, seen from far (the far 1:1
//                     renderer meshes it like any structgen site: src/lod/structures.js siteSections)
//   levitating_rings  tilted rings of floating stone turning round a rune circle, a floating rune core
//   arcane_obelisk    a rune-banded obelisk on a stepped plinth, stones orbiting it at three heights
//   arcane_portal     a ruined pointed-arch portal of rune stone on a flagstone dais, its shards floating in the arch
//   gothic_gate       a long gothic curtain wall across the land (spiked merlons, buttress pinnacles) with a pointed-arch
//                     gate under a crowned finial; a flagstone road through it lined with balustrades and soul braziers
//   crag_stair        the pilgrim stair (ref 07 itself): a broad flagstone stair between balustrades up a sheer crag, landings
//                     with soul braziers, a balustraded brink terrace, a gothic curtain wall and gate across the top, a chapel
// Shared pieces: balRail (balustrade with posts), archGate (a pointed-arch opening), used by gothic.js ramps and the
// relic chasm bridge too. Blocks: src/content/arcane.js. Everything is a pure function of position (Vox per 16 x 16
// column, or plan ops), so chunk sections, columns and the far renderer see the same blocks.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, DIRS } from './core.js';
import { Vox, frame } from './relics.js';
import { makePalette } from './palette.js';
import { gothicMats, spire, roseWindow, crag } from './gothic.js';

export const ARCANE_KINDS = ['sky_castle', 'levitating_rings', 'arcane_obelisk', 'arcane_portal', 'gothic_gate', 'crag_stair'];
// radius of everything each kind writes (tested), used by the siting table in structures.js
export const ARCANE_R = { sky_castle: 58, levitating_rings: 12, arcane_obelisk: 10, arcane_portal: 12, gothic_gate: 34, crag_stair: 40 };
const b = (n, f = 0) => (B[n] !== undefined ? B[n] : f);
const STORY = {
  sky_castle: ['it rose the night the Heart went dark', 'they would not come down', 'the stair is the only way, and it is long'],
  levitating_rings: ['the stones remember how to turn', 'do not stand in the middle', 'it hums when the moon is full'],
  arcane_obelisk: ['the needle that holds the sky', 'read it from the top', 'the stones go round, and round'],
  arcane_portal: ['it opened once', 'what came through is still here', 'the arch is waiting for its keystone'],
  gothic_gate: ['the march wall', 'none pass after dark', 'the crown on the gate was a king'],
  crag_stair: ['the pilgrim stair', 'count the steps on the way down', 'the braziers were lit for someone'],
};
const story = (kind, rng) => { const L = STORY[kind]; const a = rng.int(0, L.length - 1); return { kind, title: null, lines: [L[a], L[(a + 1) % L.length]], flags: {}, living: false, lootHints: [], state: 'ruined', severity: 0.4 }; };

// ---- shared pieces ----
// one balustrade cell of a run: a post at the ends and every `every`, a balustrade between (they connect like walls)
export function balRail(i, n, every = 4) { return i === 0 || i === n - 1 || i % every === 0 ? B.balustrade_post : B.stone_balustrade; }
// a pointed-arch opening through a wall: (s, q) in the wall's frame, s across the gate (0 the centre), q up from the sill.
// w half width (1: 3 wide), h the jamb height: open below h, then the head narrows one per course to a point
export function archOpen(s, q, w = 1, h = 4) { const as = Math.abs(s); return q < h ? as <= w : as <= w - (q - h + 1); }
// a soul brazier on a short post (or on the ground)
function brazier(v, x, y, z, post = true) { if (post) v.set(x, y, z, B.balustrade_post); v.set(x, y + (post ? 1 : 0), z, B.soul_brazier); }

// a floating island: an inverted cone of rock under a flat top at y = top, radius ~R with a wavy outline, hanging roots
// under the rim, glowing runes on its underside, grass and dirt on top. Returns { rOf, top, R, depth }
function island(v, cx, cz, top, R, sd, o = {}) {
  const D = o.depth ?? Math.round(R * 1.7), s1 = H(1, 2, 3, sd) * 6.28, s2 = H(4, 5, 6, sd) * 6.28, s3 = H(7, 8, 9, sd) * 6.28;
  const rOf = (x, z) => { const a = Math.atan2(z - cz, x - cx); return R * (0.9 + 0.07 * Math.sin(3 * a + s1) + 0.05 * Math.sin(5 * a + s2) + 0.03 * Math.sin(9 * a + s3)); };
  const grass = o.surf ?? B.grass, rock = [B.stone, b('andesite', B.stone), B.aether_stone, b('tuff', B.stone), B.aether_stone];
  const RR = Math.ceil(R * 1.06) + 1;
  for (let dz = -RR; dz <= RR; dz++) for (let dx = -RR; dx <= RR; dx++) {
    const x = cx + dx, z = cz + dz, d = Math.hypot(dx, dz), rr = rOf(x, z);
    if (d > rr) continue;
    const t = d / rr, dep = Math.max(2, Math.round(D * Math.pow(1 - t, 0.75) * (0.85 + 0.3 * H(x >> 1, 1, z >> 1, sd)) + (t > 0.85 ? 0 : 2)));
    const bot = top - dep;
    for (let y = bot; y <= top; y++) {
      let blk;
      if (y === top) blk = grass;
      else if (y > top - 3) blk = B.dirt;
      else { const u = H(x >> 1, y >> 2, z >> 1, sd + 3) + (y < top - D * 0.5 ? 0.25 : 0); blk = rock[Math.min(4, Math.floor(u * 3.4))]; }
      if (y === bot && H(x, y, z, sd + 11) < 0.07) blk = B.rune_stone;   // runes glowing on the underside, seen from below
      v.set(x, y, z, blk);
    }
    if (t > 0.3 && H(x, 4, z, sd) < 0.22) { const L = 1 + Math.floor(H(x, 5, z, sd) * (t > 0.7 ? 7 : 4)); for (let q = 1; q <= L; q++) v.soft(x, bot - q, z, B.hanging_roots); }
  }
  // the deepest point: a rune keystone at the tip
  v.set(cx, top - D - 1, cz, B.rune_stone);
  return { rOf, top, R, depth: D };
}
// a waterfall off an island's rim at angle a: a spring pool in the turf, a lip of stone, a veil of falling mist below the
// rim fraying into spray far down
function waterfall(v, I, cx, cz, a, sd) {
  const r = I.R * 0.9, ex = Math.round(cx + Math.cos(a) * r), ez = Math.round(cz + Math.sin(a) * r);
  const ox = Math.round(Math.cos(a)), oz = Math.round(Math.sin(a));
  for (const [px, pz] of [[ex, ez], [ex - ox, ez - oz], [ex - oz, ez + ox], [ex - ox - oz, ez - oz + ox]]) { v.set(px, I.top, pz, B.water); v.set(px, I.top - 1, pz, B.stone); }
  // the veil hangs just outside the rim, two wide, from the top down past the island's tip
  const len = I.depth + 18;
  for (let k = 1; k <= 3; k++) {
    const fx = ex + ox * k, fz = ez + oz * k;
    if (Math.hypot(fx - cx, fz - cz) <= I.rOf(fx, fz)) continue;
    for (const [px, pz] of [[fx, fz], [fx - oz, fz + ox]]) for (let q = 0; q <= len; q++) {
      const thin = q > len * 0.6 ? (q - len * 0.6) / (len * 0.4) : 0;
      if (H(px, I.top - q, pz, sd + 21) < thin * 0.85) continue;
      v.soft(px, I.top - q, pz, B.mist_fall);
    }
    break;
  }
}
// levitating slabs from (ax, ay, az) to (bx, by, bz): 3 wide flagstone slabs one long with a gap between, a rune stone
// hanging under every third, a soul brazier at each end
function slabBridge(v, ax, ay, az, bx, by, bz, sd) {
  const L = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az))), ux = (bx - ax) / L, uz = (bz - az) / L, sx = -uz, sz = ux;
  for (let k = 0; k <= L; k++) {
    if (k % 3 === 2) continue;   // the gap between slabs
    const y = Math.round(ay + (by - ay) * k / L), x = ax + ux * k, z = az + uz * k;
    for (let w = -1; w <= 1; w++) {
      const px = Math.round(x + sx * w), pz = Math.round(z + sz * w);
      v.set(px, y, pz, B.flagstone);
      if (k % 3 === 0 && w === 0 && k % 6 === 0) v.set(px, y - 1, pz, B.rune_stone);
    }
  }
}

// ---- sky_castle ----
export function planSkyCastle(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9701, seed), sd = (seed + site.id * 7) | 0, cx = site.x, cz = site.z;
  plan.story = story('sky_castle', rng);
  const g = T.ground(cx, cz), R = rng.int(15, 20), top = Math.min(300, g + rng.int(46, 66));
  const chapel = rng.chance(0.3), gd = rng.int(0, 3), [gx, gz] = DIRS[gd], ga = Math.atan2(gz, gx);
  const P = makePalette(rng.sub(2), T.biome(cx, cz), { living: false, age: 'weathered' }, { roof: 'slate', stone: rng.chance(0.6) ? 'dusk' : 'grey' });
  const M = gothicMats(P, true);
  const v = new Vox(plan, ARCANE_R.sky_castle);
  const I = island(v, cx, cz, top, R, sd);
  waterfall(v, I, cx, cz, ga + Math.PI * (0.6 + rng.f() * 0.8), sd);
  // satellite islands: a chapel or a brazier shrine, linked by slab bridges
  const sats = [];
  for (let n = rng.int(1, 2), k = 0; k < n; k++) {
    const a = ga + Math.PI * (k === 0 ? 0.75 : 1.3) + rng.range(-0.25, 0.25), rs = rng.int(5, 7), dist = R + rng.int(15, 20);
    const sx = Math.round(cx + Math.cos(a) * dist), sz = Math.round(cz + Math.sin(a) * dist), st = top + rng.int(-6, 6);
    const S = island(v, sx, sz, st, rs, sd + 100 + k, { depth: Math.round(rs * 2.2) });
    sats.push({ x: sx, z: sz, top: st, r: rs, a, I: S, chapel: k === 0 });
    const e0 = I.rOf(cx + Math.cos(a) * R, cz + Math.sin(a) * R) - 1, e1 = dist - rs * 0.9 + 1;
    slabBridge(v, Math.round(cx + Math.cos(a) * e0), top, Math.round(cz + Math.sin(a) * e0), Math.round(cx + Math.cos(a) * e1), st, Math.round(cz + Math.sin(a) * e1), sd + k);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) v.set(sx + dx, st, sz + dz, B.flagstone);
    if (k === 0) v.set(sx, st, sz, B.rune_stone);
    for (const [px, pz] of [[sx + 2, sz + 2], [sx - 2, sz - 2], [sx + 2, sz - 2], [sx - 2, sz + 2]]) if (k > 0 || H(px, 1, pz, sd) < 0.5) brazier(v, px, st + 1, pz);
  }
  // the terrace: flagstone round the castle, the balustrade round the rim (open where the stair and bridges leave)
  const hs = chapel ? 3 : Math.floor(R * 0.5), openA = [ga, ...sats.map(s => s.a)];
  const near = (a) => openA.some(o => { let d = Math.abs(a - o) % (Math.PI * 2); if (d > Math.PI) d = Math.PI * 2 - d; return d < 0.16; });
  const RR = Math.ceil(R * 1.06) + 1;
  for (let dz = -RR; dz <= RR; dz++) for (let dx = -RR; dx <= RR; dx++) {
    const x = cx + dx, z = cz + dz, d = Math.hypot(dx, dz), rr = I.rOf(x, z), m = Math.max(Math.abs(dx), Math.abs(dz));
    if (d > rr) continue;
    const a = Math.atan2(dz, dx);
    if (d > rr - 1.3) { if (!near(a)) v.set(x, top + 1, z, Math.round((a + 3.2) * rr) % 5 === 0 ? B.balustrade_post : B.stone_balustrade); v.set(x, top, z, B.flagstone); continue; }
    if (m <= hs + 2 || (Math.abs(gx ? dz : dx) <= 1 && (gx ? dx * gx : dz * gz) > 0)) v.set(x, top, z, H(x, 2, z, sd) < 0.85 ? B.flagstone_path : B.mossy_cobblestone);
  }
  // braziers on the terrace corners
  for (const [a2, d2] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) brazier(v, cx + a2 * (hs + 3), top + 1, cz + d2 * (hs + 3));
  // the jetty from the gate out to the stair head, then the spiral of levitating slabs down to the ground
  const Rs = R + 4, turn = rng.chance(0.5) ? 1 : -1;
  for (let k = hs + 1; k <= Rs; k++) for (let w = -1; w <= 1; w++) { const x = cx + gx * k - gz * w, z = cz + gz * k + gx * w; v.set(x, top, z, B.flagstone); if (k > R * 1.05 && Math.abs(w) === 1) v.set(x, top + 1, z, k === Rs ? B.balustrade_post : B.stone_balustrade); }
  let landed = null;
  for (let k = 1; k < 400; k++) {
    const a = ga + turn * k * (2 / Rs), y = top - k;
    const x = Math.round(cx + Math.cos(a) * Rs), z = Math.round(cz + Math.sin(a) * Rs), gr = T.ground(x, z);
    if (y <= gr + 1) { landed = [x, gr, z]; break; }
    for (const rr2 of [Rs - 1, Rs, Rs + 1]) { const px = Math.round(cx + Math.cos(a) * rr2), pz = Math.round(cz + Math.sin(a) * rr2); v.set(px, y, pz, B.flagstone); }
    if (k % 8 === 0) v.set(x, y - 1, z, B.rune_stone);
    if (k % 24 === 12) { const px = Math.round(cx + Math.cos(a) * (Rs + 2)), pz = Math.round(cz + Math.sin(a) * (Rs + 2)); v.set(px, y, pz, B.flagstone); v.set(px, y + 1, pz, B.soul_brazier); }
  }
  if (landed) { const [x, gr, z] = landed; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) v.set(x + dx, gr, z + dz, B.flagstone); brazier(v, x + 2, gr + 1, z, true); brazier(v, x - 2, gr + 1, z, true); }
  v.flush();
  // the castle (or chapel): spires from gothic.js on the island's top
  if (chapel) {
    spire(plan, { cx, cz, y: top + 1, h: rng.int(14, 20), r: 2, P, M, lit: true, seed: sd, roofH: 16, footing: false });
    roseWindow(plan, cx + gx * 3, top + 9, cz + gz * 3, gx === 0, 2, P, true);
  } else {
    const wh = rng.int(7, 9), d2 = new Vox(plan, ARCANE_R.sky_castle);
    for (let s = -hs; s <= hs; s++) for (const side of [-1, 1]) for (const ax of [0, 1]) {
      const x = ax ? cx + s : cx + side * hs, z = ax ? cz + side * hs : cz + s;
      const out = ax ? [0, side] : [side, 0], isGate = out[0] === gx && out[1] === gz, along = s;
      for (let q = 1; q <= wh; q++) {
        if (isGate && archOpen(along, q - 1, 1, 4)) { d2.set(x, top + q, z, 0); continue; }
        d2.set(x, top + q, z, q === 1 || q === wh || q === 5 ? P.trim(x, top + q, z) : P.stone(x, top + q, z));
      }
      if (isGate && Math.abs(along) <= 1 && along !== 0) d2.set(x, top + 6, z, P.trim(x, top + 6, z));
      d2.set(x, top + wh + 1, z, (s + hs) % 2 === 0 ? B.spiked_merlon : 0);
      if (isGate && along === 0) { d2.set(x, top + wh + 1, z, P.trim(x, top + wh + 1, z)); d2.set(x, top + wh + 2, z, B.crowned_finial); d2.set(x, top + 7, z, B.gothic_tracery); }
    }
    for (let dz = -hs + 1; dz < hs; dz++) for (let dx = -hs + 1; dx < hs; dx++) d2.set(cx + dx, top, cz + dz, B.flagstone);
    for (const s of [-2, 2]) brazier(d2, cx + gx * (hs + 1) - gz * s, top + 1, cz + gz * (hs + 1) + gx * s, false);
    d2.flush();
    for (const [a2, d3] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) spire(plan, { cx: cx + a2 * hs, cz: cz + d3 * hs, y: top + 1, h: wh + rng.int(4, 8), r: 1, P, M, lit: true, seed: sd + a2 * 3 + d3, roofH: 10, footing: false });
    spire(plan, { cx, cz, y: top + 1, h: rng.int(18, 26), r: 2, P, M, lit: true, seed: sd, roofH: 18, footing: false });
  }
  // the chapel on the first satellite: a slim spire
  const s0 = sats.find(s => s.chapel);
  if (s0) spire(plan, { cx: s0.x, cz: s0.z, y: s0.top + 1, h: rng.int(7, 10), r: 1, P, M, lit: true, seed: sd + 9, roofH: 9, footing: false });
  site.r = ARCANE_R.sky_castle; plan.sky = { top, R, chapel, sats: sats.length, landed: !!landed };
  return plan;
}

// ---- levitating_rings ----
export function planLevitatingRings(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9711, seed), sd = (seed + site.id * 13) | 0, cx = site.x, cz = site.z;
  plan.story = story('levitating_rings', rng);
  const v = new Vox(plan, ARCANE_R.levitating_rings), g = T.ground(cx, cz);
  for (let dz = -7; dz <= 7; dz++) for (let dx = -7; dx <= 7; dx++) {
    const d = Math.hypot(dx, dz); if (d > 7.3) continue;
    const x = cx + dx, z = cz + dz, gg = T.ground(x, z);
    for (let q = gg + 1; q < g; q++) v.set(x, q, z, B.stone);
    v.set(x, g, z, Math.abs(d - 5) < 0.55 ? B.rune_stone : H(x, 1, z, sd) < 0.12 ? B.mossy_cobblestone : B.flagstone);
    for (let q = g + 1; q <= g + 3; q++) if (gg >= q) v.set(x, q, z, 0);
  }
  for (const [a, d] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) brazier(v, cx + a * 7, g + 1, cz + d * 7);
  // the core: a short floating column of rune stone
  for (let q = 7; q <= 9; q++) v.set(cx, g + q, cz, B.rune_stone);
  // the rings: each a circle of radius r tilted about its own axis, its stones a block apart
  for (const [r, h, tilt, yaw] of [[3, 8, rng.range(0.3, 0.7), rng.f() * 3.14], [5, 9, rng.range(-0.5, 0.5), rng.f() * 3.14], [7, 11, rng.range(0.2, 0.45), rng.f() * 3.14]]) {
    const n = Math.round(r * 6.28);
    for (let k = 0; k < n; k++) {
      if (H(k, r, 3, sd) < 0.12) continue;   // a missing stone now and then
      const t = k / n * 6.28, lx = Math.cos(t) * r, lz = Math.sin(t) * r, ly = lz * Math.sin(tilt), lz2 = lz * Math.cos(tilt);
      const x = Math.round(cx + lx * Math.cos(yaw) - lz2 * Math.sin(yaw)), z = Math.round(cz + lx * Math.sin(yaw) + lz2 * Math.cos(yaw));
      v.set(x, g + h + Math.round(ly), z, k % 5 === 0 ? B.rune_stone : B.aether_stone);
    }
  }
  site.r = ARCANE_R.levitating_rings; v.flush();
  return plan;
}

// ---- arcane_obelisk ----
export function planArcaneObelisk(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9721, seed), sd = (seed + site.id * 17) | 0, cx = site.x, cz = site.z;
  plan.story = story('arcane_obelisk', rng);
  const v = new Vox(plan, ARCANE_R.arcane_obelisk), g = T.ground(cx, cz), h = rng.int(12, 18);
  // stepped plinth: 7 x 7 flags, 5 x 5, then the 3 x 3 foot
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const x = cx + dx, z = cz + dz, m = Math.max(Math.abs(dx), Math.abs(dz)), gg = T.ground(x, z);
    for (let q = gg + 1; q < g; q++) v.set(x, q, z, B.stone);
    v.set(x, g, z, B.flagstone);
    if (m <= 2) v.set(x, g + 1, z, m === 2 ? B.flagstone_slab : B.flagstone);
    if (m === 3 && Math.abs(dx) === 3 && Math.abs(dz) === 3) brazier(v, x, g + 1, z);
    for (let q = g + (m <= 2 ? 2 : 1); q <= g + 4; q++) if (gg >= q) v.set(x, q, z, 0);
  }
  // the shaft: 3 x 3 to two thirds, then one wide, rune bands every four, a crowned finial on top
  const body = Math.round(h * 0.65);
  for (let q = 2; q <= h; q++) {
    const wide = q <= body, rune = q % 4 === 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!wide && (dx || dz)) continue;
      v.set(cx + dx, g + q, cz + dz, rune && (dx === 0 || dz === 0) ? B.rune_stone : (dx && dz ? B.stone_bricks : B.aether_stone));
    }
  }
  v.set(cx, g + h + 1, cz, B.crowned_finial);
  // orbiting stones at three heights
  for (const [r, q, n] of [[4, 5, 6], [5, 9, 8], [4, body + 3, 5]]) {
    const ph = H(r, q, 1, sd) * 6.28;
    for (let k = 0; k < n; k++) { const t = ph + k / n * 6.28; v.set(Math.round(cx + Math.cos(t) * r), g + q + (k & 1), Math.round(cz + Math.sin(t) * r), k % 3 === 0 ? B.rune_stone : B.aether_stone); }
  }
  site.r = ARCANE_R.arcane_obelisk; v.flush();
  return plan;
}

// ---- arcane_portal ----
export function planArcanePortal(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9731, seed), sd = (seed + site.id * 19) | 0, cx = site.x, cz = site.z;
  plan.story = story('arcane_portal', rng);
  const v = new Vox(plan, ARCANE_R.arcane_portal), g = T.ground(cx, cz), d = rng.int(0, 3), at = frame(cx, cz, d);
  // the dais: 5 deep, 9 wide, two steps of flagstone stairs on the approach sides
  for (let a = -4; a <= 4; a++) for (let s = -5; s <= 5; s++) {
    const [x, z] = at(a, s), gg = T.ground(x, z);
    for (let q = gg + 1; q < g + 1; q++) v.set(x, q, z, B.stone);
    if (Math.abs(a) <= 3) v.set(x, g + 1, z, B.flagstone);
    else v.set(x, g + 1, z, B['flagstone_stairs_' + (a > 0 ? [1, 0, 3, 2][d] : [0, 1, 2, 3][d])] ?? B.flagstone_slab);
    for (let q = g + 2; q <= g + 4; q++) if (gg >= q) v.set(x, q, z, 0);
  }
  // the arch: jambs at s = +-3, a pointed head closing to a peak; rune stone and dark ashlar, broken on one side
  const broken = rng.chance(0.6) ? (rng.chance(0.5) ? 1 : -1) : 0, Hh = 7;
  const cells = [];
  for (let q = 0; q < Hh; q++) cells.push([-3, q], [3, q]);
  cells.push([-3, Hh], [3, Hh], [-2, Hh + 1], [2, Hh + 1], [-1, Hh + 2], [1, Hh + 2], [0, Hh + 3]);
  for (const [s, q] of cells) {
    const [x, z] = at(0, s), y = g + 2 + q;
    if (broken && Math.sign(s) === broken && q > 3 + Math.floor(H(s, q, 1, sd) * 3)) continue;
    v.set(x, y, z, q % 3 === 1 ? B.rune_stone : b('polished_duskstone', B.stone_bricks));
  }
  if (!broken) { const [x, z] = at(0, 0); v.set(x, g + 2 + Hh + 4, z, B.crowned_finial); }
  // shards floating inside the arch and the fallen pieces of the broken side
  for (let k = 0; k < 7; k++) { const s = Math.round(H(k, 1, 0, sd) * 4 - 2), q = 1 + Math.floor(H(k, 2, 0, sd) * (Hh + 1)), [x, z] = at(Math.round(H(k, 3, 0, sd) * 2 - 1), s); v.set(x, g + 2 + q, z, k % 3 ? B.aether_stone : B.rune_stone); }
  if (broken) for (let k = 0; k < 4; k++) { const [x, z] = at(rng.int(-3, 3), broken * rng.int(5, 8)); v.soft(x, T.ground(x, z) + 1, z, b('polished_duskstone', B.stone_bricks)); }
  for (const s of [-5, 5]) { const [x, z] = at(-3, s); brazier(v, x, g + 2, z, false); }
  site.r = ARCANE_R.arcane_portal; v.flush();
  return plan;
}

// a gothic curtain wall across the frame `at` at a = a0, a0 + 1 (two thick), s from -L to L, its foot at g and its top at
// g + wh: footing into the ground, a string course, spiked merlons, crumbling ends, buttress piers with spikes, a pointed-
// arch gate (3 wide) at s = 0 under a raised gable with tracery and a crowned finial (ref 07). Used by gothic_gate and
// crag_stair.
function gothicWall(v, T, at0, a0, L, g, wh, P, sd) {
  const at = (a, s2) => at0(a0 + a, s2), top = g + wh;
  // the wall: two thick along s, its top level, footing into the ground; a string course; spiked merlons on the outer row
  for (let s = -L; s <= L; s++) {
    const end = L - Math.abs(s), ruin = end < 4 ? Math.round((4 - end) * 2 + H(s, 1, 0, sd) * 3) : 0;   // the ends crumble
    for (const a of [0, 1]) {
      const [x, z] = at(a, s), gg = T.ground(x, z), t2 = top - ruin;
      for (let y = Math.min(gg, g) - 2; y <= t2; y++) {
        const q = y - g;
        if (Math.abs(s) <= 1 && q >= 1 && archOpen(s, q - 1, 1, 5)) { v.set(x, y, z, 0); continue; }
        v.set(x, y, z, y === t2 || q === 4 ? P.trim(x, y, z) : P.stone(x, y, z));
      }
      if (!ruin && a === 0 && (s & 1) === 0) v.set(x, t2 + 1, z, B.spiked_merlon);
      if (!ruin && a === 1 && (s & 1) === 1 && Math.abs(s) > 4) v.set(x, t2 + 1, z, B.spiked_merlon);
    }
    // buttress piers every 6 on both faces, each crowned by a pinnacle with a spike
    if (Math.abs(s) % 6 === 3 && end > 4) for (const a of [-1, 2]) {
      const [x, z] = at(a, s), gg = T.ground(x, z);
      for (let y = gg - 1; y <= top - 2; y++) v.set(x, y, z, P.stone(x, y, z));
      v.set(x, top - 1, z, P.trim(x, top - 1, z)); v.set(x, top, z, P.S.wall ?? P.trim(x, top, z)); v.set(x, top + 1, z, b('iron_bars', 0));
    }
  }
  // the gatehouse: a raised gable over the arch, tracery, a crowned finial on its peak, pinnacles at its shoulders
  for (const a of [0, 1]) for (let s = -3; s <= 3; s++) {
    const [x, z] = at(a, s), rise = 4 - Math.abs(s);
    for (let q = 1; q <= rise; q++) v.set(x, top + q, z, P.stone(x, top + q, z));
    if (Math.abs(s) === 3) { v.set(x, top + 1, z, P.trim(x, top + 1, z)); v.set(x, top + 2, z, P.trim(x, top + 2, z)); v.set(x, top + 3, z, b('iron_bars', 0)); }
  }
  { const [x, z] = at(0, 0); v.set(x, top + 5, z, B.crowned_finial); v.set(x, g + 7, z, B.gothic_tracery); const [x2, z2] = at(1, 0); v.set(x2, g + 7, z2, B.gothic_tracery); }
}

// ---- gothic_gate: the march wall ----
export function planGothicGate(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9741, seed), sd = (seed + site.id * 23) | 0, cx = site.x, cz = site.z;
  plan.story = story('gothic_gate', rng);
  const v = new Vox(plan, ARCANE_R.gothic_gate), g = T.ground(cx, cz), d = rng.int(0, 3), at = frame(cx, cz, d);
  const P = makePalette(rng.sub(2), T.biome(cx, cz), { living: false, age: 'weathered' }, { roof: 'slate', stone: rng.chance(0.65) ? 'dusk' : 'grey' });
  const L = rng.int(20, 30), wh = rng.int(8, 10), top = g + wh;
  gothicWall(v, T, at, 0, L, g, wh, P, sd);
  // the road through the gate: flagstone, lined by balustrades, soul braziers at the gate
  const Lr = rng.int(14, 22);
  for (let a = -Lr; a <= Lr + 1; a++) {
    if (a === 0 || a === 1) { for (let w = -1; w <= 1; w++) { const [x, z] = at(a, w); v.set(x, g, z, B.flagstone_path); } continue; }
    const fade = Math.abs(a) > Lr - 3 ? 0.45 : 0.08;
    for (let w = -2; w <= 2; w++) {
      const [x, z] = at(a, w), gg = T.ground(x, z);
      if (Math.abs(w) <= 1) { if (H(x, 3, z, sd) > fade) v.set(x, gg, z, B.flagstone_path); for (let q = gg + 1; q <= gg + 3; q++) v.soft(x, q, z, 0); continue; }
      const off = Math.abs(a) - 2;
      if (off >= 1 && Math.abs(a) <= Lr - 2) v.set(x, gg + 1, z, balRail(off - 1, Lr - 3));
    }
  }
  for (const a of [-1, 2]) for (const w of [-2, 2]) { const [x, z] = at(a, w); brazier(v, x, g + 1, z, true); }
  site.r = ARCANE_R.gothic_gate; v.flush();
  return plan;
}

// ---- crag_stair: the pilgrim stair (ref 07 itself) ----
// a sheer crag rising out of the land, a broad stair of worn flagstone climbing its face between stone balustrades on
// capped posts, landings every few flights with soul braziers on their posts, a balustraded terrace along the brink, and
// across the crag top a gothic curtain wall with a pointed-arch gate under a crowned finial; beyond it a flagstone court
// and a slim chapel spire. The frame: a along the climb (a < 0 the stair, 0 the brink), s across.
export function planCragStair(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9751, seed), sd = (seed + site.id * 29) | 0, cx = site.x, cz = site.z;
  plan.story = story('crag_stair', rng);
  const d = rng.int(0, 3), at = frame(cx, cz, d), g = T.ground(cx, cz), rise = rng.int(12, 18), top = g + rise;
  const P = makePalette(rng.sub(2), T.biome(cx, cz), { living: false, age: 'weathered' }, { roof: 'slate', stone: rng.chance(0.6) ? 'dusk' : 'grey' });
  const M = gothicMats(P, true), Pd = rng.int(12, 15), L = rng.int(10, 13), wa = rng.int(4, 6), wh = rng.int(7, 9);
  // the crag: a rectangle a 0..Pd, s -L..L, its brink at `top` (crag() lays it on layer 0, so the stair cuts through it)
  { const [ax, az] = at(0, -L), [bx, bz] = at(Pd, L);
    crag(plan, { x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz), y: top, pad: 1, M, seed: sd + 5, surf: B.grass, flare: 5 }); }
  const v = new Vox(plan, ARCANE_R.crag_stair);
  // the terrace along the brink: flags, a balustrade on the edge (open where the stair arrives), braziers at the stair head
  for (let s2 = -L; s2 <= L; s2++) for (let a = 0; a < wa; a++) {
    const [x, z] = at(a, s2);
    v.set(x, top, z, Math.abs(s2) <= 2 || H(x, 3, z, sd) < 0.8 ? B.flagstone : B.mossy_cobblestone);
    for (let q = 1; q <= 4; q++) v.set(x, top + q, z, 0);
    if (a === 0 && Math.abs(s2) > 2) v.set(x, top + 1, z, Math.abs(s2) === 3 || Math.abs(s2) === L || (s2 + L) % 4 === 0 ? B.balustrade_post : B.stone_balustrade);
  }
  for (const s2 of [-3, 3]) { const [x, z] = at(0, s2); v.set(x, top + 2, z, B.soul_brazier); }
  // the stair: 5 wide, down from the brink one step per cell, a two-cell landing after every `fl` steps, a stone body under
  // it to the ground, side walls carrying the balustrades; it ends where it meets the land
  const fl = rng.int(5, 7), stair = B['flagstone_stairs_' + d] ?? B.flagstone_slab;   // high side toward the climb (+a)
  let y = top, k = 0, run = 0, steps = 0, foot = null;
  const cell = (a, yy, landing, post) => {
    for (let s2 = -3; s2 <= 3; s2++) {
      const [x, z] = at(a, s2), gg = T.ground(x, z), side = Math.abs(s2) === 3;
      for (let q = Math.min(gg, yy) - 1; q < yy; q++) v.set(x, q, z, side ? P.stone(x, q, z) : P.rough(x, q, z));
      if (side) { v.set(x, yy, z, P.trim(x, yy, z)); v.set(x, yy + 1, z, post ? B.balustrade_post : B.stone_balustrade); if (post && landing) v.set(x, yy + 2, z, B.soul_brazier); }
      else v.set(x, yy, z, landing ? (H(x, 7, z, sd) < 0.85 ? B.flagstone : B.mossy_cobblestone) : stair);
      for (let q = yy + (side ? 2 + (post && landing ? 1 : 0) : 1); q <= yy + 5; q++) v.set(x, q, z, 0);
    }
  };
  while (k < 30) {
    k++;
    const a = -k, [x, z] = at(a, 0), gg = T.ground(x, z);
    if (y <= gg + 1) { cell(a, Math.max(gg, y), true, true); foot = gg; break; }   // the foot: a landing on the land, posts with braziers
    if (run === fl) { cell(a, y, true, true); k++; cell(-k, y, true, false); run = 0; continue; }
    cell(a, y, false, k % 4 === 0); y--; run++; steps++;
  }
  // the wall across the crag top with its gate on the stair's line, a flag road through it to the court
  gothicWall(v, T, at, wa, L, top, wh, P, sd);
  for (let a = wa + 2; a <= Pd - 1; a++) for (let s2 = -2; s2 <= 2; s2++) { const [x, z] = at(a, s2); v.set(x, top, z, Math.abs(s2) <= 1 ? B.flagstone_path : B.flagstone); for (let q = 1; q <= 3; q++) v.soft(x, top + q, z, 0); }
  for (let s2 = -1; s2 <= 1; s2++) for (const a of [wa, wa + 1]) { const [x, z] = at(a, s2); v.set(x, top, z, B.flagstone_path); }
  v.flush();
  const [chx, chz] = at(Pd - 3, rng.chance(0.5) ? 5 : -5);
  spire(plan, { cx: chx, cz: chz, y: top + 1, h: rng.int(9, 13), r: 1, P, M, lit: true, seed: sd + 9, roofH: 10, footing: false });
  site.r = ARCANE_R.crag_stair; plan.stair = { top, steps, k, rise, foot, d };
  return plan;
}

export const ARCANE_PLANNERS = { sky_castle: planSkyCastle, levitating_rings: planLevitatingRings, arcane_obelisk: planArcaneObelisk, arcane_portal: planArcanePortal, gothic_gate: planGothicGate, crag_stair: planCragStair };
export const ARCANE_ELEMENTS = Object.fromEntries(ARCANE_KINDS.map(k => [k, { footprint: [Math.round(ARCANE_R[k] * 0.5), ARCANE_R[k]], needs: { dry: true }, relations: ['marks', 'overlooks'], joins: {}, living: 0 }]));
