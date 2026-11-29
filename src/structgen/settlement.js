// The settlement round a structure (Leif 2026-11-28: "there should be no alone structure: if there's a house, who lived there and
// how did they survive? Always put things around things"). settleAround plans the life round a core (castle, manor, ruined
// tower, outpost, village, homestead) in a ring between the core's own extent and the site's footprint: farms with animals, pens,
// a stable with horses and a wagon, a hen coop, workshops, a market with an infinite well, a mine mouth with rails, a park with
// statues and a fountain, flower beds, hedgerows, lamp posts, a graveyard, lanes from every place to the gate, bridges where a
// lane meets water, an enclosure with gates by class. The style (style.js) decides the look: good, evil, peasant or royal.
// Evil places darken their ground (evil_decor.evilGround) and swap flowers for bones, cages and soul fire.
// Everything is drawn in a fixed order from one Rand, so a place is the same every time and its layout survives its fate.
import { BY_NAME as B } from '../blocks.js';
import { Rand, H, box } from './core.js';
import { styleFor, makeStyle } from './style.js';
import { park, statue, flowerBed, hedge, lampPost, bench, lane, bridge, tree, wellInfinite, fountainAt } from './beauty.js';
import { typedBuilding, typedHalf, pen, coop, wagon, stable, farm, mineMouth, market, enclosure, graveyard, ANIMALS } from './economy.js';
import { evilGround, evilWither } from './evil_decor.js';
import { secretWays } from './secret.js';

// o: { P, story, cls: castle|manor|ruin|outpost|village|homestead, inner (radius the core already fills), outer (the last radius
// anything may touch), living, gateDir (0..3, where the way in lies), gate ([x,z] the lanes lead to), blocked(x,z,r) -> true when
// a spot is taken by the core's own works, salt, style (force), evil (force), budget (0.3..1.5 scale) }
export function settleAround(plan, site, T, seed, o) {
  const { P, story } = o, cls = o.cls || 'castle', cx = site.x, cz = site.z, inner = Math.max(6, o.inner | 0), outer = Math.max(inner + 8, o.outer | 0);
  const rng = new Rand(site.id | 0, 7701 + (o.salt | 0), seed), living = o.living ?? !!story?.living;
  const styleName = o.style || styleFor(site, story, { cls, evil: o.evil });
  const S = makeStyle(styleName, P, living), salt = (P.seed + 4321 + (o.salt | 0)) | 0;
  const biome = site.biome || T.biome(cx, cz);
  const gy = (x, z) => T.ground(x, z), wet = (x, z) => T.water(x, z) > T.ground(x, z);
  const gateDir = o.gateDir ?? rng.int(0, 3), gate = o.gate || [cx + [1, -1, 0, 0][gateDir] * inner, cz + [0, 0, 1, -1][gateDir] * inner];
  const band = outer - inner, budget = (o.budget ?? 1) * Math.min(1.6, band / 30);
  const ctx = { T, P, biome, story, living, seed, surf: o.surf ?? B.grass, cls: cls === 'castle' ? 'village' : 'hamlet', wealth: S.royal ? 0.7 : S.peasant ? 0.25 : 0.5, salt, stoneK: S.evil ? 'dusk' : undefined };
  const op0 = plan.ops.length, t0 = (typeof performance !== 'undefined' ? performance.now() : 0);
  // ---- candidate spots: rings of angular samples through the band, dry, not blocked, not too steep ----
  const taken = [];
  const slope = (x, z, r) => { const hs = [gy(x - r, z - r), gy(x + r, z - r), gy(x - r, z + r), gy(x + r, z + r), gy(x, z)]; return Math.max(...hs) - Math.min(...hs); };
  const free = (x, z, r) => {
    const d = Math.hypot(x - cx, z - cz); if (d < inner + r + 2 || d > outer - r - 2) return false;
    if (o.blocked && o.blocked(x, z, r)) return false;
    if (taken.some(([a, b2, q]) => Math.hypot(a - x, b2 - z) < q + r + 3)) return false;
    if (o.occ && !o.occ.test(box(x - r, gy(x, z) - 4, z - r, x + r, gy(x, z) + 8, z + r), 1)) return false;
    for (let a = -r - 1; a <= r + 1; a += 2) for (let b2 = -r - 1; b2 <= r + 1; b2 += 2) if (wet(x + a, z + b2)) return false;   // nature first: no plot over a stream or pond (a 3-wide stream cannot slip between samples)
    return true;
  };
  const cands = [];
  const nA = Math.max(16, Math.round(outer / 3));
  for (let k = 0; k < nA; k++) for (const f of [0.2, 0.42, 0.64, 0.86]) { const a = k / nA * 6.283 + H(k, 1, site.id | 0, salt) * (6.283 / nA), d = inner + 3 + (band - 6) * f; const x = Math.round(cx + Math.cos(a) * d), z = Math.round(cz + Math.sin(a) * d); cands.push({ x, z, d, a, h: gy(x, z), gd: Math.hypot(x - gate[0], z - gate[1]) }); }
  const pick = (r, score) => { let best = null, bs = -1e9; for (const c of cands) { if (!free(c.x, c.z, r)) continue; const s = score(c) - slope(c.x, c.z, Math.min(r, 6)) * 2; if (s > bs) { bs = s; best = c; } } if (best) { taken.push([best.x, best.z, r]); return best; } return null; };
  const faceCore = at => Math.abs(cx - at.x) > Math.abs(cz - at.z) ? (cx > at.x ? 0 : 1) : (cz > at.z ? 2 : 3);
  const places = [];
  const add = (type, at, extra) => places.push(Object.assign({ type, x: at.x, z: at.z }, extra || {}));
  // ---- the dark's ground first (layer 0 so everything stands on it): blight spreading from the core ----
  if (S.evil) evilGround(plan, cx, cz, outer, salt, { inner: Math.max(0, inner - 10), level: living ? 0.8 : 0.55, S });
  // ---- the market square before the gate (castles, manors, villages of some size) ----
  let marketAt = null;
  if ((cls === 'castle' || cls === 'manor' || cls === 'outpost') && budget > 0.5) {
    const r = cls === 'outpost' ? 4 : 5;
    marketAt = pick(r + 2, c => -c.gd * 1.5 - Math.abs(c.d - (inner + 10)) * 0.5);
    if (marketAt) { market(plan, marketAt.x, marketAt.z, r, S, P, salt, { n: cls === 'outpost' ? 2 : 3 + rng.int(0, 3) }); add('market', marketAt); }
  }
  // ---- farms: fields with animals round them, a farmhouse by the biggest ----
  const nFarm = Math.max(1, Math.round(budget * (cls === 'ruin' ? 1 : cls === 'homestead' ? 1 : 2.4)));
  for (let k = 0; k < nFarm; k++) {
    const fr = 6 + rng.int(0, 3), at = pick(fr + 1, c => -slope(c.x, c.z, 5) * 3 + c.d * 0.08 + (wetNear(c.x, c.z, 12) ? 4 : 0));
    if (!at) break;
    const f = farm(plan, at.x, at.z, S, salt + k, { fw: fr - 2, fd: fr });
    add('farm', at, { box: [f.x0, f.z0, f.x1, f.z1] });
    if (k === 0 && cls !== 'homestead' && budget > 0.6) { const fh = pick(typedHalf('farmhouse'), c => -Math.hypot(c.x - at.x, c.z - at.z)); if (fh) { const rec = typedBuilding(plan, 'farmhouse', fh.x, fh.z, faceCore(fh), ctx, { yard: ['garden'], yd: 4 }); add('farmhouse', fh, { rec }); } }
  }
  // ---- pens with animals, a hen coop ----
  const nPen = Math.max(1, Math.round(budget * 2.2));
  const animals = rng.shuffle(Object.keys(ANIMALS).filter(a => a !== 'horse'));
  for (let k = 0; k < nPen; k++) {
    const pw = 3 + rng.int(0, 3), pd = 3 + rng.int(0, 2), at = pick(Math.max(pw, pd) + 1, c => -slope(c.x, c.z, 4) * 3 - Math.abs(c.d - (inner + band * 0.5)) * 0.1);
    if (!at) break;
    const animal = animals[k % animals.length];
    pen(plan, at.x - pw, at.z - pd, at.x + pw, at.z + pd, S, salt + 11 + k, { animal, n: 2 + rng.int(0, 3) });
    add('pen', at, { animal });
  }
  if (budget > 0.5 && !S.evil) { const at = pick(4, c => -slope(c.x, c.z, 3) * 2); if (at) { coop(plan, at.x, at.z, S, salt + 31); add('coop', at); } }
  // ---- the stable with its horses, hitching posts and wagon; a second wagon on the way in ----
  if (budget > 0.45 && cls !== 'homestead') { const at = pick(typedHalf('stable') + 2, c => -c.gd * 0.6 - slope(c.x, c.z, 6) * 3); if (at) { stable(plan, at.x, at.z, faceCore(at), S, ctx); add('stable', at, { horses: living ? 2 : 0 }); } }
  { const at = pick(4, c => -c.gd); if (at) { wagon(plan, at.x, at.z, rng.chance(0.5), S, salt + 41); add('wagon', at); } }
  // ---- the mine: into the steepest rise, else a shaft; its rails run toward the lane ----
  if (budget > 0.4 && cls !== 'homestead' && rng.chance(cls === 'ruin' ? 0.5 : 0.85)) {
    const at = pick(8, c => slope(c.x, c.z, 6) * 2 + c.d * 0.1);
    if (at) { let best = 0, bh = -1e9; for (let d = 0; d < 4; d++) { const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][d], hh = gy(at.x + dx * 10, at.z + dz * 10) - gy(at.x, at.z); if (hh > bh) { bh = hh; best = d; } } const m = mineMouth(plan, at.x, at.z, best, S, salt + 51, { len: Math.min(14, Math.max(8, Math.round((outer - at.d) * 0.8))) }); add('mine', at, { facing: best, adit: m.hill }); }
  }
  // ---- workshops: the trades a settlement needs, each with its yard (buildings.js) ----
  const trades = S.evil ? ['smithy', 'armourer', 'fletcher', 'tannery', 'masons_yard'] : S.royal ? ['smithy', 'carpenter', 'masons_yard', 'cooper', 'bakery', 'weaver', 'glassblower'] : S.peasant ? ['smithy', 'carpenter', 'potter', 'bakery', 'weaver'] : ['smithy', 'carpenter', 'cooper', 'bakery', 'tannery', 'potter', 'weaver'];
  const nW = Math.round(budget * (cls === 'castle' ? 3 : cls === 'manor' ? 2 : cls === 'ruin' ? 1 : 2));
  rng.shuffle(trades);
  for (let k = 0; k < nW && k < trades.length; k++) { const t = trades[k], at = pick(typedHalf(t) + 1, c => -c.gd * 0.8 - slope(c.x, c.z, 5) * 3); if (!at) break; const rec = typedBuilding(plan, t, at.x, at.z, faceCore(at), ctx); add(t, at, { rec }); }
  // ---- homes for the folk who work here (castles and manors): cottages and huts along the way ----
  const nH = Math.round(budget * (cls === 'castle' ? 3 : cls === 'manor' ? 2 : cls === 'ruin' ? 2 : 0));
  for (let k = 0; k < nH; k++) { const t = S.peasant || cls === 'ruin' ? (rng.chance(0.5) ? 'hut' : 'cottage') : rng.chance(0.3) ? 'longhouse' : 'cottage', at = pick(typedHalf(t) + 1, c => -c.gd * 0.5 - slope(c.x, c.z, 5) * 3); if (!at) break; const rec = typedBuilding(plan, t, at.x, at.z, faceCore(at), ctx); add(t, at, { rec }); }
  // ---- beauty: a park with a statue or fountain, flower beds, a gazebo; the dark's field of stakes ----
  if (budget > 0.45) { const pr = cls === 'castle' ? 7 + rng.int(0, 3) : 5 + rng.int(0, 2), at = pick(pr + 1, c => -c.gd * 0.7 - slope(c.x, c.z, pr) * 4); if (at) { park(plan, at.x, at.z, pr, pr - rng.int(0, 2), S, salt + 61); add('park', at); } }
  if (!S.evil) for (let k = 0; k < Math.round(budget * 3); k++) { const at = pick(3, c => -c.gd * 0.3 - slope(c.x, c.z, 2) * 4); if (!at) break; flowerBed(plan, at.x - 2, at.z - 1, at.x + 2, at.z + 1, S, salt + 71 + k); add('flowerbed', at); }
  // statues at the way in (royal and good castles, the dark's monoliths at the outpost gate)
  if ((S.royal || S.evil || cls === 'castle') && budget > 0.4) { for (const s of [-1, 1]) { const px = gate[0] + (gateDir < 2 ? 0 : s * 4) + (gateDir < 2 ? [1, -1][gateDir] * 5 : 0), pz = gate[1] + (gateDir < 2 ? s * 4 : [1, 1, 1, -1][gateDir] * 5); if (!wet(px, pz) && (!o.blocked || !o.blocked(px, pz, 2))) { statue(plan, px, pz, S, S.evil ? (s < 0 ? 'monolith' : 'gargoyle') : S.royal ? (s < 0 ? 'king' : 'knight') : 'knight', gateDir, salt + 81 + s); taken.push([px, pz, 2]); } } }
  // ---- the graveyard beyond the fields (nearly always round a gothic castle: they keep their dead close) ----
  if (budget > 0.5 && rng.chance(S.evil || o.gothic ? 0.92 : 0.6)) { const at = pick(5, c => c.d * 0.3 - slope(c.x, c.z, 4) * 3); if (at) { graveyard(plan, at.x - 4, at.z - 3, at.x + 4, at.z + 3, S, salt + 91, { dense: !!o.gothic }); add('graveyard', at); } }
  // ---- a well on the way, an orchard of trees, hedgerows along the fields ----
  if (!marketAt) { const at = pick(2, c => -Math.abs(c.d - (inner + band * 0.4))); if (at) { wellInfinite(plan, at.x, at.z, gy(at.x, at.z), S, salt + 101); add('well', at); } }
  if (!S.evil && budget > 0.5) { const at = pick(6, c => c.d * 0.2 - slope(c.x, c.z, 5) * 2); if (at) { for (let a = -4; a <= 4; a += 4) for (let b2 = -4; b2 <= 4; b2 += 4) if (H(a, 2, b2, salt + at.x) < 0.85) tree(plan, at.x + a, at.z + b2, S, salt + 111, 'fruit'); add('orchard', at); } }
  for (const p of places) if (p.type === 'farm' && S.hedge && rng.chance(0.6)) { const [x0, z0, x1, z1] = p.box; hedge(plan, [[x0 - 2, z0 - 2], [x1 + 2, z0 - 2], [x1 + 2, z1 + 2]], S, salt + 121 + p.x, { gapEvery: 9 }); }
  // ---- lanes: every place to the gate (or to the nearest earlier lane point), lamps along the way in; a bridge where the way crosses water ----
  const lanePts = [gate.slice()];
  const laneSegs = [];   // the lanes as segments (plan.settlement.laneSegs: the gothic wood, castle.js, keeps off them)
  const sorted = taken.slice().sort((p, q) => Math.hypot(p[0] - gate[0], p[1] - gate[1]) - Math.hypot(q[0] - gate[0], q[1] - gate[1]));
  for (const [px, pz, pr] of sorted) {
    let best = gate, bd = 1e9; for (const q of lanePts) { const d = Math.hypot(q[0] - px, q[1] - pz); if (d < bd) { bd = d; best = q; } }
    if (bd < 3) continue;
    const a = [px, pz], b2 = best;
    // water between? a bridge spans it, the lane meets the bridge at both banks
    let wetOn = 0; const n = Math.ceil(bd); for (let t = 0; t <= n; t++) { const x = Math.round(a[0] + (b2[0] - a[0]) * t / n), z = Math.round(a[1] + (b2[1] - a[1]) * t / n); if (wet(x, z)) wetOn++; }
    if (wetOn >= 2 && wetOn <= 14) bridge(plan, a[0], a[1], b2[0], b2[1], S, salt + 131);
    laneSegs.push([a[0], a[1], b2[0], b2[1]]);
    lane(plan, a, b2, S, salt + 141 + px, { lampEvery: S.lamp && (S.royal || cls === 'castle') ? 9 : 0, wide: S.royal ? 2 : 1 });
    lanePts.push(a);
    void pr;
  }
  // lamps and a bench at the gate itself
  if (S.lamp) for (const s of [-1, 1]) lampPost(plan, gate[0] + (gateDir < 2 ? 0 : s * 3), gate[1] + (gateDir < 2 ? s * 3 : 0), S, salt + 151, { variant: S.royal ? 2 : 1, dir: gateDir });
  if (!S.evil && !S.peasant) bench(plan, gate[0] + (gateDir < 2 ? [2, -2][gateDir] : 2), gate[1] + (gateDir < 2 ? 2 : [0, 0, 2, -2][gateDir]), gateDir ^ 1, S, salt);
  // ---- the enclosure (by class and chance) with gates where the lanes leave ----
  const wallR = outer - 3; let walled = false;
  if (o.wall ?? (cls === 'outpost' || (cls === 'castle' && rng.chance(0.5)) || (cls === 'manor' && rng.chance(0.6)) || (cls === 'village' && rng.chance(0.3)))) {
    walled = true;
    const gaps = [Math.atan2(gate[1] - cz, gate[0] - cx) + Math.PI];   // the far side opens toward the land beyond
    for (const p of places) if (p.type === 'farm' || p.type === 'mine') gaps.push(Math.atan2(p.z - cz, p.x - cx));
    enclosure(plan, cx, cz, wallR, S, salt + 161, gaps.slice(0, 3), { gapW: 0.1 });
  }
  // ---- the dark shows its power: cages, stakes, bone heaps and soul fires along the lanes ----
  if (S.evil) { evilFurniture(plan, lanePts, S, salt + 171, living); evilWither(plan, cx, cz, outer, salt); }
  // ---- secret ways between the cellars (secret.js): hidden doors behind paintings, a hidden armoury or hoard, an escape shaft ----
  if (cls !== 'outpost' && cls !== 'ruin' && (plan.cellars || []).length >= 2) { try { secretWays(plan, P, story || { living, flags: {} }, rng.sub(99), { cx, cz, outer, max: cls === 'castle' ? 2 : 1, living }); } catch (e) { plan.secretError = String(e && e.message || e); } }
  let reach = 0; for (let i = op0; i < plan.ops.length; i++) { const q = plan.ops[i]; reach = Math.max(reach, Math.abs(q.x0 - cx), Math.abs(q.x1 - cx), Math.abs(q.z0 - cz), Math.abs(q.z1 - cz)); }
  plan.settlement = { style: styleName, cls, inner, outer, gate, places: places.map(p => ({ type: p.type, x: p.x, z: p.z, animal: p.animal, horses: p.horses, adit: p.adit })), lanes: lanePts.length - 1, taken: taken.length, spots: taken.map(t => t.slice()), laneSegs, wallR: walled ? wallR : 0, reach, ops: plan.ops.length - op0, ms: +((typeof performance !== 'undefined' ? performance.now() : 0) - t0).toFixed(1) };
  // the economy record: the town system (src/villagers) reads buildings with role, box and door
  if (site.town && site.town.buildings) for (const p of places) if (p.rec) site.town.buildings.push({ role: p.rec.role || p.type, box: [p.rec.x0, p.rec.y, p.rec.z0, p.rec.x1, p.rec.y + 8, p.rec.z1], door: [p.rec.door, p.rec.doorAt || null] });
  return plan.settlement;
  function wetNear(x, z, r) { for (const [a, b2] of [[r, 0], [-r, 0], [0, r], [0, -r]]) if (wet(x + a, z + b2)) return true; return false; }
}

// cages with a captive (spawner markers the fate system reads), stakes with skulls, bone heaps, soul fires, a black banner post
function evilFurniture(plan, lanePts, S, salt, living) {
  lanePts.forEach(([x, z], i) => {
    if (i === 0) return;
    const u = H(x, 181, z, salt), ox = x + 3, oz = z - 2;
    if (u < 0.3) {   // a cage
      plan.op(ox - 1, -64, oz - 1, ox + 1, 400, oz + 1, c => { if (c.wet(ox, oz)) return; const g = c.ground(ox, oz); for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) for (let q = 1; q <= 3; q++) if (a || b2 || q === 3) c.soft(ox + a, g + q, oz + b2, q === 3 ? S.planks : S.cage); c.soft(ox, g + 1, oz, living ? 0 : pickAt2(S.bones, ox, oz, salt)); }, 2);
      if (living) plan.mark(ox, plan.T.ground(ox, oz) + 1, oz, { t: 'cage', mob: H(x, 182, z, salt) < 0.5 ? 'reaver' : 'bones' });
    } else if (u < 0.55) plan.op(ox, -64, oz, ox, 400, oz, c => { if (c.wet(ox, oz)) return; const g = c.ground(ox, oz); c.soft(ox, g + 1, oz, S.post); c.soft(ox, g + 2, oz, S.post); c.soft(ox, g + 3, oz, S.skull || S.post); }, 2);
    else if (u < 0.75 && S.soulFire) plan.op(ox - 1, -64, oz - 1, ox + 1, 400, oz + 1, c => { if (c.wet(ox, oz)) return; const g = c.ground(ox, oz); c.soft(ox, g + 1, oz, S.soulFire); c.soft(ox + 1, g + 1, oz, pickAt2(S.bones, ox + 1, oz, salt)); }, 2);
    else plan.op(ox, -64, oz, ox + 1, 400, oz, c => { if (c.wet(ox, oz)) return; const g = c.ground(ox, oz); for (let q = 1; q <= 4; q++) c.soft(ox, g + q, oz, S.wall); c.soft(ox + 1, g + 4, oz, S.banner(true)); c.soft(ox + 1, g + 3, oz, S.banner(true)); }, 2);
  });
}
const pickAt2 = (list, x, z, s) => list.length ? list[Math.floor(H(x, 183, z, s) * list.length)] : 0;
