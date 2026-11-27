// The drowned citadel (ocean-monument analogue): the palace of a sea kingdom from before the Sundering,
// standing on the deep ocean floor. Classic layout in our stone: a wide base on stilts (58 x 58), a ring of
// flooded halls, two wings that rise into the elders' chambers, the tall core chamber in the middle with
// eight gold blocks sealed in dark tidestone, and the penthouse at the back where the third elder keeps
// watch. Tide lanterns light it; kelp has taken the courts. Classic: no chests, the gold is the prize, the
// elders' weariness keeps miners slow (mobs/realm.js), tide sentinels spawn throughout.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, SKIP } from './core.js';
import { storyFor } from './story.js';

export function planCitadel(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9301, seed);
  plan.story = storyFor('citadel', rng.sub(1), { ruined: true });
  const cx = site.x + Math.floor(H(site.id, 1, 2, 21) * 7) - 3, cz = site.z + Math.floor(H(site.id, 3, 4, 21) * 7) - 3, floor = T.ground(cx, cz), y = floor + 2 + Math.floor(H(site.id, 5, 6, 21) * 3), sea = Math.max(T.water(cx, cz), y + 26);
  const front = rng.int(0, 3), HW = 28 + Math.floor(H(site.id, 7, 8, 21) * 3), decay = rng.range(0.03, 0.12);
  const BR = B.tidestone_bricks, ST = B.tidestone, DK = B.dark_tidestone, LT = B.tide_lantern, W = B.water;
  // the sea's own damage: 1-3 great breaches (collapsed corners, a staved-in roof), each citadel its own
  const nb = 2 + Math.floor(H(site.id, 9, 1, 21) * 3), breaches = Array.from({ length: nb }, (_, k) => [cx + (H(site.id, k, 11, 21) - 0.5) * 2 * HW, y + H(site.id, k, 12, 21) * 22, cz + (H(site.id, k, 13, 21) - 0.5) * 2 * HW, 8 + H(site.id, k, 14, 21) * 9]);
  const breached = (x, q, z) => breaches.some(([bx, by, bz, r]) => (x - bx) ** 2 + (q - by) ** 2 * 1.4 + (z - bz) ** 2 < r * r);
  const wall = (x, q, z) => breached(x, q, z) ? SKIP : H(x, q, z, plan.id) < decay ? W : (H(x, q, z, plan.id + 1) < 0.25 ? ST : BR);
  // rotate a local (a: across, b: depth from the front) into world
  const toW = (a, b) => front === 0 ? [cx + HW - b, cz + a] : front === 1 ? [cx - HW + b, cz - a] : front === 2 ? [cx + a, cz + HW - b] : [cx - a, cz - HW + b];
  const rect = (a0, b0, a1, b1) => { const [x0, z0] = toW(a0, b0), [x1, z1] = toW(a1, b1); return [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]; };
  // a hollow block: shell of tidestone, interior flooded; optional trim course and lantern ceiling
  const hall = (a0, b0, a1, b1, q0, q1, L = 1) => {
    const [x0, z0, x1, z1] = rect(a0, b0, a1, b1);
    plan.op(x0, q0, z0, x1, q1, z1, c => c.box(x0, q0, z0, x1, q1, z1, (x, q, z) => {
      const e = x === x0 || x === x1 || z === z0 || z === z1 || q === q0 || q === q1;
      if (!e) return breached(x, q, z) ? SKIP : W;
      if (q === q1 && (x - x0) % 4 === 2 && (z - z0) % 4 === 2) return LT;
      if (q === q0 + 1 && !(q === q1)) return DK;   // trim course
      return wall(x, q, z);
    }), L);
    return [x0, z0, x1, z1];
  };
  // clear the water column over the site of any sand bars, legs down to the sea floor
  const [bx0, bz0, bx1, bz1] = rect(-HW, 0, HW, 2 * HW);
  plan.op(bx0, floor - 4, bz0, bx1, y, bz1, c => c.cols(bx0, bz0, bx1, bz1, (x, z) => {
    const g = c.ground(x, z), leg = ((x - bx0) % 7 === 0) && ((z - bz0) % 7 === 0);
    for (let q = g + 1; q < y; q++) c.set(x, q, z, leg ? (q === y - 1 ? DK : BR) : breached(x, q, z) ? SKIP : W);
  }), 0);
  // the base: floor plate and the ring of halls round the court
  plan.op(bx0, y, bz0, bx1, y, bz1, c => c.box(bx0, y, bz0, bx1, y, bz1, (x, q, z) => (((x - bx0) % 8 === 4) && ((z - bz0) % 8 === 4)) ? LT : (H(x, q, z, plan.id + 2) < 0.2 ? DK : BR)), 0);
  for (const [a0, b0, a1, b1] of [[-HW, 0, HW, 8], [-HW, 2 * HW - 8, HW, 2 * HW], [-HW, 8, -HW + 8, 2 * HW - 8], [HW - 8, 8, HW, 2 * HW - 8]]) hall(a0, b0, a1, b1, y, y + 7);
  // doorways between ring halls and into the court; the great arch at the front
  plan.op(bx0, y + 1, bz0, bx1, y + 6, bz1, c => {
    for (let k = -HW + 4; k <= HW - 4; k += 8) for (const b of [8, 2 * HW - 8]) { const [x, z] = toW(k, b); c.box(x - 1, y + 1, z - 1, x + 1, y + 3, z + 1, W); }
    for (let k = 12; k <= 2 * HW - 12; k += 8) for (const a of [-HW + 8, HW - 8]) { const [x, z] = toW(a, k); c.box(x - 1, y + 1, z - 1, x + 1, y + 3, z + 1, W); }
    for (let a = -2; a <= 2; a++) for (let q = y + 1; q <= y + 5; q++) { const [x, z] = toW(a, 0); c.set(x, q, z, W); const [x2, z2] = toW(a, 1); c.set(x2, q, z2, W); }
  }, 2);
  // the wings: two towers rising from the ring's sides into the elders' chambers
  const wings = [];
  for (const s of [-1, 1]) {
    const a0 = s < 0 ? -HW + 1 : HW - 13, a1 = a0 + 12;
    wings.push(hall(a0, 16, a1, 30, y + 7, y + 14));
    const [ex0, ez0, ex1, ez1] = hall(a0 + 2, 18, a1 - 2, 28, y + 14, y + 19);
    plan.mark((ex0 + ex1) >> 1, y + 16, (ez0 + ez1) >> 1, { t: 'spawn', mob: 'elder_sentinel', home: true });
  }
  // the core chamber: tall, pillared, with the gold sealed in dark tidestone at its heart
  const [k0, kz0, k1, kz1] = hall(-9, 20, 9, 38, y, y + 17);
  const kc = [(k0 + k1) >> 1, (kz0 + kz1) >> 1];
  plan.op(k0, y, kz0, k1, y + 17, kz1, c => {
    for (const [a, b] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) for (let q = y + 1; q < y + 17; q++) c.set(kc[0] + a, q, kc[1] + b, (q - y) % 4 === 0 ? LT : DK);
    for (let a = -2; a <= 1; a++) for (let b = -2; b <= 1; b++) for (let q = y + 1; q <= y + 4; q++) c.set(kc[0] + a, q, kc[1] + b, DK);
    for (let a = -1; a <= 0; a++) for (let b = -1; b <= 0; b++) for (let q = y + 2; q <= y + 3; q++) c.set(kc[0] + a, q, kc[1] + b, B.gold_block);   // eight gold blocks
  }, 2);
  // the penthouse at the back, the third elder's seat, with a window over the court
  const [p0, pz0, p1, pz1] = hall(-7, 2 * HW - 18, 7, 2 * HW - 6, y + 7, y + 21);
  plan.mark((p0 + p1) >> 1, y + 15, (pz0 + pz1) >> 1, { t: 'spawn', mob: 'elder_sentinel', home: true });
  plan.op(p0, y + 7, pz0, p1, y + 21, pz1, c => { const [wx, wz] = toW(0, 2 * HW - 18); for (let a = -2; a <= 2; a++) for (let q = y + 12; q <= y + 15; q++) { const [x, z] = front < 2 ? [wx, wz + a] : [wx + a, wz]; c.set(x, q, z, W); } }, 2);
  // the drowned court: kelp, gravel drifts, a broken statue plinth (the sea king), loose sand to brush
  plan.op(bx0 + 9, y, bz0 + 9, bx1 - 9, y + 4, bz1 - 9, c => c.cols(bx0 + 9, bz0 + 9, bx1 - 9, bz1 - 9, (x, z) => {
    const h = H(x, 3, z, plan.id);
    if (h < 0.06) c.soft(x, y + 1, z, B.kelp ?? W, true); else if (h < 0.09) c.set(x, y + 1, z, B.loose_gravel ?? B.gravel);
  }), 2);
  // sponge rooms: one to three of the ring halls hold wet tide sponges grown on their ceilings and walls
  const sp = B.wet_tide_sponge ?? B.moss_block, nR = rng.int(1, 3);
  for (let k = 0; k < nR; k++) {
    const side = rng.int(0, 3), along = rng.int(-HW + 6, HW - 6);
    const [hx, hz] = side === 0 ? toW(along, 4) : side === 1 ? toW(along, 2 * HW - 4) : side === 2 ? toW(-HW + 4, 12 + Math.abs(along) % 34) : toW(HW - 4, 12 + Math.abs(along) % 34);
    plan.op(hx - 3, y + 1, hz - 3, hx + 3, y + 6, hz + 3, c => { for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const h = H(hx + a, 1, hz + b, plan.id + k); if (h < 0.55) c.set(hx + a, y + 6, hz + b, sp); if (h > 0.9) c.set(hx + a, y + 5, hz + b, sp); } }, 2);
    plan.mark(hx, y + 6, hz, { t: 'room', room: 'sponge' });
  }
  plan.mark(kc[0], y + 2, kc[1], { t: 'treasure', what: 'gold_core' });
  plan.elders = [...plan.markers.entries()].filter(([, m]) => m.mob === 'elder_sentinel').map(([k]) => k.split(',').map(Number));
  site.r = HW + 6; plan.sea = sea;
  return plan;
}

// ---------- shipwrecks: every classic variant (upright, on its side, upside down, bow half, stern half, with
// or without masts; on the sea floor or beached), with the classic supply, map and treasure chests ----------
// Story: traders and war galleys the Sundering's storms drove down; the charts still lead to what they buried.
export function planShipwreck(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9501, seed);
  plan.story = storyFor('shipwreck', rng.sub(1), { ruined: true });
  const pal = rng.pick([['oak_planks', 'oak_log', 'oak_fence'], ['pine_planks', 'pine_log', 'oak_fence'], ['birch_planks', 'birch_log', 'oak_fence'], ['duskwood_planks', 'duskwood_log', 'oak_fence'], ['amberwood_planks', 'amberwood_log', 'oak_fence']]).map(n => B[n] ?? B.oak_planks);
  const [PL, LG, FN] = pal, L = rng.int(18, 28), w = rng.int(3, 4), Hh = 6;
  const variant = rng.wpick({ upright: 4, sideways: 2, upside_down: 2, bow_half: 1.5, stern_half: 1.5 }), masts = variant === 'upright' ? rng.int(0, 2) : rng.int(0, 1);
  const alongX = rng.chance(0.5), cx = site.x, cz = site.z, floor = T.ground(cx, cz), wet = (x, z) => T.water(x, z) > T.ground(x, z);
  plan.variant = variant + (masts ? '_masted' : '');
  // the hull in local coordinates: a (0..L along, bow at L), b (-w..w across), c (0..Hh up)
  const cells = new Map(), put = (a, b, c, blk) => cells.set(a + ',' + b + ',' + c, blk);
  for (let a = 0; a <= L; a++) {
    const taper = a > L - 5 ? L - a : a < 3 ? 3 - a : 0, half = Math.max(1, w - Math.ceil(taper / 2)), deck = 4;
    for (let b = -half; b <= half; b++) {
      put(a, b, 0, PL);                                                       // keel and bottom
      if (Math.abs(b) === half) for (let c = 1; c <= deck; c++) put(a, b, c, (c === 1 && a % 4 === 0) ? LG : PL);   // sides with ribs
      if (Math.abs(b) < half && (a % 5 !== 2 || a < 4 || a > L - 4)) put(a, b, deck, PL);   // the deck, with hatches
    }
    if (a <= 5) for (let b = -half; b <= half; b++) for (let c = deck + 1; c <= Hh; c++) if (Math.abs(b) === half || c === Hh || a === 0 || a === 5) put(a, b, c, PL);   // the stern cabin
    if (a >= L - 2) put(a, 0, deck + 1, LG);                                  // bowsprit stump
  }
  for (let k = 0; k < masts; k++) { const ma = Math.round(L * (k ? 0.65 : 0.4)); for (let c = 5; c <= 5 + rng.int(5, 10); c++) put(ma, 0, c, LG); }
  // chests: supply below deck amidships, map in the stern cabin, treasure in the bow
  const chests = [[Math.round(L / 2), 1, 1, 'shipwreck_supply'], [2, 0, 5, 'shipwreck_map'], [L - 4, 0, 1, 'shipwreck_treasure']];
  // the variant: cut a half, turn it on its side or over, settle it into the floor
  const cut = Math.round(L / 2) - rng.int(0, 2), keep = a => variant === 'bow_half' ? a >= cut : variant === 'stern_half' ? a <= cut + 2 : true;
  const tf = (a, b, c) => variant === 'sideways' ? [a, c - w, w - b] : variant === 'upside_down' ? [a, b, Hh - c] : [a, b, c];
  const sink = variant === 'upright' ? rng.int(0, 2) : rng.int(1, 3);
  const toW = (a, b) => alongX ? [cx - (L >> 1) + a, cz + b] : [cx + b, cz - (L >> 1) + a];
  const voxels = [];
  for (const [k, blk] of cells) { const [a, b, c] = k.split(',').map(Number); if (!keep(a)) continue; if (H(a, b, c, plan.id) < 0.12) continue; const [ta, tb, tc] = tf(a, b, c); voxels.push([ta, tb, tc, blk]); }
  const R = Math.max(L, 2 * w + Hh) + 4;
  plan.op(cx - R, floor - 6, cz - R, cx + R, floor + 24, cz + R, c => {
    for (const [a, b, cc, blk] of voxels) { const [x, z] = toW(a, b), g = c.ground(x, z); c.set(x, g - sink + cc + 1, z, blk); }
  });
  // inside the hull the sea (or air on a beach) fills the hollow: carve the interior of the kept part
  plan.op(cx - R, floor - 6, cz - R, cx + R, floor + 24, cz + R, c => {
    for (let a = 1; a < L; a++) { if (!keep(a)) continue; for (let b = -w + 1; b <= w - 1; b++) for (let cc = 1; cc <= 3; cc++) { if (cells.has(a + ',' + b + ',' + cc)) continue; const [ta, tb, tc] = tf(a, b, cc), [x, z] = toW(ta, tb), g = c.ground(x, z), q = g - sink + tc + 1; c.set(x, q, z, wet(x, z) && q <= T.water(x, z) ? B.water : 0); } }
  }, 1);
  for (const [a, b, cc, table] of chests) {
    if (!keep(a)) continue;
    const [ta, tb, tc] = tf(a, b, cc), [x, z] = toW(ta, tb), y = T.ground(x, z) - sink + tc + 1;
    plan.op(x, y, z, x, y, z, c => c.set(x, y, z, B.chest), 2);
    plan.mark(x, y, z, { t: 'chest', table, kind: 'shipwreck' });
  }
  site.r = R;
  return plan;
}
