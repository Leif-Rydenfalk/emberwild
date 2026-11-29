// A castle's estate (Leif: "a huge castle, you would think, has so many different things around it, markets and
// paths ... make it feel designed and planned"). Planned round the castle after it is built, scaled by its size
// and wealth, in the state of its story:
//   - the glacis: the ground round the walls cleared of trees (and the flora pass told to keep it clear: clearDisc)
//   - the village at its foot (town.js with the castle given: layout2d grows it toward the gate, market square
//     before the gate; a town under a large or huge castle)
//   - round them: a mill on the nearest water (else a windmill on a rise), a fishpond in a low flat, the chapel and
//     its graveyard, a training field, the gallows on a hill, watchtowers and beacon posts on the high points, a
//     quarry where the stone came from, the woodcutters' camp at the forest edge, a hunting lodge out in the
//     woods, orchards and pastures by the village, wells, boundary stones at the estate's edge
//   - paths from every place to the village lanes or the gate, stepping at most one block
// A fallen or occupied castle keeps its estate's layout, decayed: the village burned or empty, the mill's wheel
// broken, fields gone to grass, the beacon cold. The realm's roads reach the castle through the road system.
import { BY_NAME as B } from '../blocks.js';
import { Rand, H, DIRS } from './core.js';
import { makePalette, biomeGroup } from './palette.js';
import { surfaceFor } from './arch.js';
import { derive } from './params.js';
import { buildType } from './buildings.js';
import { planTown } from './town.js';

// how far an estate reaches beyond the castle's own footprint (land.js adds it to the site's foot)
export const ESTATE_R = { small: 70, medium: 95, large: 115, huge: 125 };

export function buildEstate(plan, site, T, seed, o) {
  const { P, story, gateDir, castleR, half } = o, rng = new Rand(site.id | 0, 7401, seed), size = site.size || 'medium';
  const living = !!story.living && site.state !== 'occupied', cx = site.x, cz = site.z;
  const ER = castleR + ESTATE_R[size], biome = site.biome || T.biome(cx, cz), surf = surfaceFor(biomeGroup(biome));
  const gy = (x, z) => T.ground(x, z), wet = (x, z) => T.water(x, z) > T.ground(x, z);
  const [gdx, gdz] = DIRS[gateDir];
  const gate = [cx + gdx * (half + 2), cz + gdz * (half + 2)];
  // ---- the glacis: trees and brush cleared round the walls ----
  const clearR = castleR + 16;
  site.clear = clearR;
  plan.op(cx - clearR, gy(cx, cz) - 30, cz - clearR, cx + clearR, gy(cx, cz) + 60, cz + clearR, c => c.cols(Math.max(c.x0, cx - clearR), Math.max(c.z0, cz - clearR), Math.min(c.x1, cx + clearR), Math.min(c.z1, cz + clearR), (x, z) => {
    const d = Math.hypot(x - cx, z - cz); if (d > clearR || d < castleR - 2) return;
    const g = c.ground(x, z);
    for (let y = g + 1; y <= g + 34; y++) { const v = c.get(x, y, z); if (v > 0 && CLEARABLE().has(v)) c.set(x, y, z, 0); }
  }), 0);
  // ---- the village at the castle's foot, growing toward the gate ----
  const cls = size === 'large' || size === 'huge' ? 'town' : 'village', Rv = cls === 'town' ? 60 : 44;
  const vx = Math.round(gate[0] + gdx * Rv * 0.7), vz = Math.round(gate[1] + gdz * Rv * 0.7);
  const vstate = site.state === 'held' ? 'held' : site.state === 'rebuilding' || site.state === 'besieged' ? 'rebuilding' : 'fallen';
  const vsite = { type: 'settlement', kind: vstate === 'fallen' ? 'village_ruin' : 'settlement', x: vx, z: vz, y: gy(vx, vz), id: (site.id * 31 + 5) | 0, size: cls, living: vstate !== 'fallen', state: vstate === 'rebuilding' ? 'rebuilding' : undefined,
    heraldry: story.heraldry, biome, foot: Math.max(40, ER - Math.round(Math.hypot(vx - cx, vz - cz)) - 4), castleGiven: { x: cx, z: cz, r: castleR, half, gate, facing: gateDir, size } };
  let village = null;
  try { village = planTown(vsite, T, seed); plan.merge(village); } catch (e) { village = null; }
  const L = village?.layout;
  // ---- places round the estate ----
  const taken = [];
  const free = (x, z, r) => {
    if (Math.hypot(x - cx, z - cz) < castleR + r + 10 || Math.hypot(x - cx, z - cz) > ER - r - 4) return false;
    if (taken.some(([a, b, q]) => Math.hypot(a - x, b - z) < q + r + 6)) return false;
    if (L) { const { x0, z0, N, mask } = L.grid; for (let b = -r; b <= r; b += 2) for (let a = -r; a <= r; a += 2) { const i = x + a - x0, j = z + b - z0; if (i >= 0 && j >= 0 && i < N && j < N && mask[j * N + i] !== 0 && mask[j * N + i] !== 8) return false; } }
    for (const [a, b] of [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]]) if (wet(x + a, z + b)) return false;
    return true;
  };
  const cands = [];
  for (let k = 0; k < 40; k++) for (const f of [0.35, 0.55, 0.75, 0.92]) { const a = k / 40 * 6.283 + H(k, 1, site.id | 0, 7) * 0.12, d = castleR + 14 + (ER - castleR - 14) * f; const x = Math.round(cx + Math.cos(a) * d), z = Math.round(cz + Math.sin(a) * d); cands.push({ x, z, d, h: gy(x, z), a }); }
  const slope = (x, z, r) => { const hs = [gy(x - r, z - r), gy(x + r, z - r), gy(x - r, z + r), gy(x + r, z + r)]; return Math.max(...hs) - Math.min(...hs); };
  const pick = (r, score) => { let best = null, bs = -1e9; for (const c of cands) { if (!free(c.x, c.z, r)) continue; const s = score(c); if (s > bs) { bs = s; best = c; } } if (best) taken.push([best.x, best.z, r]); return best; };
  const places = [];
  const hStory = Object.assign({}, story, { living, severity: living ? 0 : Math.max(0.5, story.severity || 0.5), age: living ? 'weathered' : 'ruined', flags: living ? {} : Object.assign({}, story.flags) });
  const typed = (type, at, extra = {}) => {
    const r2 = new Rand((site.id * 17 + places.length * 131) | 0, 7402, seed), p = derive(type, { cls: 'village', wealth: living ? 0.6 : 0.4, ward: 'green', group: biomeGroup(biome), edge: 0.7 }, r2.sub(1));
    Object.assign(p, extra); if (o.gothic) { p.gothic = true; if (p.roofMat && p.roofMat !== 'flat' && p.roofMat !== 'thatch') p.roofMat = 'slate'; } p.yd = 0; p.yard = (extra.yard || []);
    const door = Math.abs(cx - at.x) > Math.abs(cz - at.z) ? (cx > at.x ? 0 : 1) : (cz > at.z ? 2 : 3);   // facing the castle
    const w = door < 2 ? p.d : p.w, d = door < 2 ? p.w : p.d, x0 = at.x - (w >> 1), z0 = at.z - (d >> 1);
    const plot = { x0, z0, x1: x0 + w - 1, z1: z0 + d - 1, b: [x0, z0, x0 + w - 1, z0 + d - 1], door };
    const HP = makePalette(r2.sub(2), biome, hStory, { stone: P.stoneK, wood: P.woodK, roof: o.gothic ? 'slate' : undefined });
    const hs = [gy(x0, z0), gy(x0 + w - 1, z0), gy(x0, z0 + d - 1), gy(x0 + w - 1, z0 + d - 1)].sort((a, b) => a - b);
    const rec = buildType(plan, plot, p, { P: HP, biome, story: hStory, rng: r2.sub(3), seed: HP.seed, surf, y: Math.round((hs[1] + hs[2]) / 2), T });
    places.push({ type, x: at.x, z: at.z, rec, door }); return rec;
  };
  // the mill: on the nearest water if there is any, else a windmill on a rise
  const wc = cands.filter(c => [[6, 0], [-6, 0], [0, 6], [0, -6]].some(([a, b]) => wet(c.x + a, c.z + b)));
  const millAt = wc.length ? (() => { for (const c of wc.sort((p, q) => p.d - q.d)) if (free(c.x, c.z, 6)) { taken.push([c.x, c.z, 6]); return c; } return null; })() : null;
  if (millAt) typed('watermill', millAt, { yard: ['wheel'] }); else { const m = pick(5, c => c.h - slope(c.x, c.z, 4) * 3); if (m) typed('windmill', m); }
  // the chapel and its graveyard, near the village
  const ch = pick(9, c => -Math.hypot(c.x - vx, c.z - vz) - slope(c.x, c.z, 7) * 4); if (ch) { typed('chapel', ch, o.gothic ? { yard: ['graves'], tower: 1 } : { yard: ['graves'] }); }
  // watchtowers and beacons on the high points
  const nT = { small: 1, medium: 2, large: 3, huge: 3 }[size];
  for (let k = 0; k < nT; k++) { const t = pick(4, c => c.h + c.d * 0.05); if (t) typed('watchtower', t); }
  for (let k = 0; k < (size === 'small' ? 1 : 2); k++) { const b = pick(2, c => c.h + c.d * 0.1); if (b) beacon(plan, b, P, living); }
  // a training field, the gallows on a knoll, a fishpond in a low flat
  const tf = pick(9, c => -slope(c.x, c.z, 8) * 5 - Math.abs(c.d - (castleR + 40)) * 0.2); if (tf) trainingField(plan, tf, P, living);
  const gl = pick(3, c => c.h - Math.hypot(c.x - gate[0], c.z - gate[1]) * 0.05); if (gl) gallows(plan, gl, P, living);
  const fp = pick(7, c => -c.h - slope(c.x, c.z, 6) * 4); if (fp) fishpond(plan, fp, P, living, site.id);
  // the quarry where the castle's stone came from: on the steepest rise
  const q = pick(7, c => slope(c.x, c.z, 6) * 2 + c.h * 0.2); if (q) quarry(plan, q, P, living, site.id);
  // woodcutters at the estate's edge, the hunting lodge further out
  const wcamp = pick(6, c => c.d); if (wcamp) { typed('carpenter', wcamp, { yard: [] }); logStacks(plan, wcamp, P, site.id); }
  const lodge = pick(6, c => c.d * 1.2 - c.h * 0.1); if (lodge) typed(size === 'small' ? 'cottage' : 'longhouse', lodge);
  // orchards and a pasture by the village, wells on the way
  for (let k = 0; k < (size === 'small' ? 1 : 2); k++) { const o2 = pick(7, c => -Math.hypot(c.x - vx, c.z - vz) - slope(c.x, c.z, 6) * 3); if (o2) typed(k ? 'garden' : 'orchard', o2); }
  for (let k = 0; k < 2; k++) { const w = pick(2, c => -Math.abs(c.d - (castleR + 25))); if (w) typed('well', w); }
  // boundary stones round the estate
  const nb = 8; for (let k = 0; k < nb; k++) { const a = k / nb * 6.283 + 0.3, x = Math.round(cx + Math.cos(a) * (ER - 4)), z = Math.round(cz + Math.sin(a) * (ER - 4)); if (!wet(x, z)) boundaryStone(plan, x, z, P, site.id + k); }
  // ---- paths: every place to the nearest village lane point (or the gate), stepping at most one block ----
  const lanePts = []; if (L) for (const l of L.lanes) for (const pt of l.pts) lanePts.push(pt);
  lanePts.push(gate);
  for (const [px, pz] of taken) { const pl = { x: px, z: pz };
    let best = gate, bd = 1e9; for (const p2 of lanePts) { const d = Math.hypot(p2[0] - pl.x, p2[1] - pl.z); if (d < bd) { bd = d; best = p2; } }
    if (bd < 4 || bd > ER * 1.5) continue;
    estatePath(plan, [pl.x, pl.z], best, P, living, (site.id + px * 7 + pz) | 0);
  }
  plan.estate = { r: ER, village: village?.town || null, layout: L || null, places: places.map(p => ({ type: p.type, x: p.x, z: p.z })), extras: taken.length };
  return plan.estate;
}

let CLR = null;
function CLEARABLE() {
  if (CLR) return CLR;
  CLR = new Set();
  for (const [n, id] of Object.entries(B)) if (/_log$|_leaves$|^tall_grass$|flower|^bluebell$|bush|sapling|^reeds$|^vine/.test(n) && !/planks/.test(n)) CLR.add(id);
  return CLR;
}
// a path between two points: gently swaying, each cell at most a block above or below the last, cleared above
function estatePath(plan, a, b, P, living, salt) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.ceil(L)), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
  const pts = []; for (let k = 0; k <= n; k++) { const t = k / n, sw = Math.sin(t * Math.PI) * Math.sin(t * 6 + salt) * Math.min(4, L / 10); pts.push([Math.round(a[0] + (b[0] - a[0]) * t - uz * sw), Math.round(a[1] + (b[1] - a[1]) * t + ux * sw)]); }
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const T = plan.T, y0 = T.ground(a[0], a[1]);
  plan.op(x0 - 1, y0 - 40, z0 - 1, x1 + 1, y0 + 40, z1 + 1, c => {
    let prev = c.ground(pts[0][0], pts[0][1]);
    for (const [x, z] of pts) {
      if (c.T.water && c.T.water(x, z) > c.ground(x, z)) { continue; }
      const g = c.ground(x, z), t = Math.max(prev - 1, Math.min(prev + 1, g));
      for (let q = g + 1; q < t; q++) c.set(x, q, z, B.dirt);
      const h = H(x, 3, z, salt);
      c.set(x, t, z, !living && h < 0.4 ? (B.grass ?? B.dirt) : h < 0.7 ? (B.trodden_path ?? B.gravel) : (B.coarse_dirt ?? B.gravel));
      for (let q = t + 1; q <= t + 2; q++) { const v = c.get(x, q, z); if (v > 0 && CLEARABLE().has(v)) c.set(x, q, z, 0); }
      prev = t;
    }
  }, 1);
}
function beacon(plan, at, P, living) {
  const { x, z } = at;
  plan.op(x - 1, at.h - 2, z - 1, x + 1, at.h + 6, z + 1, c => { const g = c.ground(x, z); for (let q = g + 1; q <= g + 3; q++) c.set(x, q, z, P.rough(x, q, z)); c.set(x, g + 4, z, living ? (B.campfire ?? B.torch) : (B.campfire_out ?? B.cobblestone)); for (const [a, b] of [[1, 0], [-1, 0], [0, 1]]) c.soft(x + a, g + 1, z + b, P.rough(x + a, g + 1, z + b)); }, 2);
}
function trainingField(plan, at, P, living) {
  const { x, z } = at, w = 9, d = 6;
  plan.op(x - w, at.h - 4, z - d, x + w, at.h + 5, z + d, c => c.cols(x - w, z - d, x + w, z + d, (a, b) => {
    const g = c.ground(a, b), edge = Math.abs(a - x) === w || Math.abs(b - z) === d;
    for (let q = g + 1; q <= g + 3; q++) { const v = c.get(a, q, b); if (v > 0 && CLEARABLE().has(v)) c.set(a, q, b, 0); }
    if (edge) { if ((a + b) % 9 !== 0 && (living || H(a, 1, b, 3) < 0.5)) c.set(a, g + 1, b, P.W.fence); return; }
    c.set(a, g, b, H(a, 2, b, 5) < 0.5 ? (B.coarse_dirt ?? B.dirt) : (B.trodden_path ?? B.gravel));
    if (a === x + w - 2 && (b - z) % 3 === 0) { c.set(a, g + 1, b, P.W.fence); if (living || H(a, 3, b, 7) < 0.4) c.set(a, g + 2, b, B.straw_bale); }   // butts
    if (a === x - w + 2 && (b - z) % 2 === 0) { c.set(a, g + 1, b, P.W.fence); c.set(a, g + 2, b, P.W.fence); }   // pells
  }), 2);
}
function gallows(plan, at, P, living) {
  const { x, z } = at;
  plan.op(x - 2, at.h - 2, z - 1, x + 2, at.h + 6, z + 1, c => { const g = c.ground(x, z); for (const a of [-1, 1]) for (let q = g + 1; q <= g + 4; q++) c.set(x + a * 1, q, z, P.W.log); c.set(x, g + 4, z, P.W.log); c.set(x, g + 3, z, P.chain); c.set(x, g, z, B.gravel); c.soft(x + 2, g + 1, z, B.bone_pile ?? B.gravel); }, 2);
}
function fishpond(plan, at, P, living, salt) {
  const { x, z } = at, rx = 4 + Math.floor(H(salt, 1, 2, 3) * 3), rz = 3 + Math.floor(H(salt, 3, 4, 5) * 2);
  plan.op(x - rx - 1, at.h - 4, z - rz - 1, x + rx + 1, at.h + 4, z + rz + 1, c => c.cols(x - rx - 1, z - rz - 1, x + rx + 1, z + rz + 1, (a, b) => {
    const e = ((a - x) / (rx + 0.5)) ** 2 + ((b - z) / (rz + 0.5)) ** 2, g = c.ground(a, b);
    if (e > 1.35) return;
    if (e > 1) { c.set(a, g, b, H(a, 1, b, salt) < 0.5 ? P.rough(a, g, b) : (B.mud ?? B.dirt)); for (let q = g + 1; q <= g + 2; q++) c.set(a, q, b, 0); return; }
    const depth = e < 0.4 ? 2 : 1;
    c.set(a, g - depth, b, B.mud ?? B.dirt);
    for (let q = g - depth + 1; q <= g; q++) c.set(a, q, b, living ? B.water : (H(a, q, b, salt) < 0.5 ? B.water : (B.mud ?? B.dirt)));
    for (let q = g + 1; q <= g + 2; q++) c.set(a, q, b, 0);
    if (!living && e > 0.7 && H(a, 2, b, salt) < 0.3 && B.reeds !== undefined) c.set(a, g + 1, b, B.reeds);
  }), 2);
}
function quarry(plan, at, P, living, salt) {
  const { x, z } = at, rx = 5 + Math.floor(H(salt, 5, 6, 7) * 3), rz = 4 + Math.floor(H(salt, 7, 8, 9) * 2), depth = 4 + Math.floor(H(salt, 9, 1, 2) * 3);
  plan.op(x - rx - 2, at.h - depth - 4, z - rz - 2, x + rx + 2, at.h + 14, z + rz + 2, c => c.cols(x - rx - 2, z - rz - 2, x + rx + 2, z + rz + 2, (a, b) => {
    const g = c.ground(a, b), m = Math.max(Math.abs(a - x) / rx, Math.abs(b - z) / rz);
    if (m > 1.2) return;
    if (m > 1) { if (H(a, 3, b, salt) < 0.35) c.set(a, g + 1, b, P.S.main[0]); return; }   // cut blocks stacked round the rim
    const floor = g - Math.round(depth * (1 - Math.floor(m * 3) / 3));   // terraces stepping down
    for (let q = floor + 1; q <= g + 12; q++) c.set(a, q, b, 0);
    c.set(a, floor, b, H(a, 4, b, salt) < 0.15 ? B.gravel : (B.stone ?? P.S.rough[0]));
  }), 2);
}
function logStacks(plan, at, P, salt) {
  const { x, z } = at;
  plan.op(x - 8, at.h - 3, z - 8, x + 8, at.h + 4, z + 8, c => { for (let k = 0; k < 4; k++) { const a = x + Math.round((H(salt, k, 1, 3) - 0.5) * 12), b = z + Math.round((H(salt, k, 2, 3) - 0.5) * 12), g = c.ground(a, b); for (let t = 0; t < 3; t++) { c.soft(a + t, g + 1, b, P.W.log); if (t < 2) c.soft(a + t, g + 2, b, P.W.log); } c.soft(a, g + 1, b + 2, P.W.log); } }, 2);
}
function boundaryStone(plan, x, z, P, salt) {
  plan.op(x, plan.T.ground(x, z) - 2, z, x, plan.T.ground(x, z) + 4, z, c => { const g = c.ground(x, z); c.set(x, g + 1, z, P.trim(x, g + 1, z)); if (H(x, 1, z, salt) < 0.6) c.set(x, g + 2, z, P.S.slab); }, 2);
}
