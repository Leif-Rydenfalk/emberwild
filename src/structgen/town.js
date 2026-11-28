// Towns and cities in 3D from their 2D plan: the castle at the heart (planned first, its footprint handed to
// the layout), then layout2d's wards, lanes, squares, walls, plots and fields turned into blocks; every
// plot's building built by its type's grammar from its parameter set (buildings.js). The 2D plan stays on
// the plan (plan.layout) for maps, the economy and renders (bench/structgen-layout.mjs).
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, DIRS, H } from './core.js';
import { makePalette, Decay, biomeGroup } from './palette.js';
import { storyFor } from './story.js';
import { surfaceFor, tower, vines } from './arch.js';
import { planCastle } from './castle.js';
import { layout2d, M } from './layout2d.js';
import { CLASS } from './params.js';
import { buildType, fountain, well, marketStall, STALL_GOODS } from './buildings.js';
import { plantGardens } from './garden.js';

const CULTURE = { temperate: 'hearth', birch: 'hearth', north: 'reaver', dark: 'hush', desert: 'dune', savanna: 'dune', jungle: 'root', wet: 'mire' };
// a burg (layout2d's contract) from a structure site; the world plan's burgs pass their own fields
export function burgFromSite(site, T, seed, extra = {}) {
  const biome = site.biome || T.biome(site.x, site.z), group = biomeGroup(biome);
  return Object.assign({ id: site.id, seed, x: site.x, z: site.z, cls: site.size || 'town', group, culture: site.culture || CULTURE[group], population: site.population, wealth: site.wealth, entries: site.entries, river: site.river, walls: site.walls }, extra);
}

// listeners for finished town records (the chunk workers relay them to the main thread: worker.js 'town')
const TOWN_LISTENERS = [];
export function onTownPlan(fn) { TOWN_LISTENERS.push(fn); }

export function planTown(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7203, seed);
  const biome = site.biome || T.biome(site.x, site.z), group = biomeGroup(biome);
  const living = !!site.living || !!site.restore;
  const story = plan.story = storyFor(living ? 'settlement' : 'village_ruin', rng.sub(1), { biome, living, ruined: !living });
  if (site.heraldry !== undefined) story.heraldry = site.heraldry;
  if (site.state === 'rebuilding') { story.rebuilding = true; story.severity *= 0.5; story.age = 'weathered'; }
  const P = makePalette(rng.sub(2), biome, story, {});
  const sev = story.severity, F = story.flags, surf = surfaceFor(group);
  const size = site.size || 'town', C = CLASS[size] || CLASS.town;
  const cx = site.x, cz = site.z;
  const gy = (x, z) => T.ground(x, z);
  // ---- the castle: on the highest ground near the centre, planned first ----
  const castleRoll = rng.f(), castleSize = rng.pick(size === 'city' ? ['medium', 'medium', 'medium', 'large'] : ['small', 'small', 'medium']), cid = (site.id * 13 + 7) | 0;
  let castle = null;
  // the plan's castle placement (plan2d burgContract: a castle burg inside the town's footprint) when there is one
  let planCastle0 = null;
  try { const P2 = T.gen?.plan; if (P2) { const bg = P2.query('burgs', site.x - 4, site.z - 4, site.x + 4, site.z + 4).find(b => (b.params.siteId | 0) === (site.id | 0)); const K = bg && P2.burgContract?.(P2, bg); if (K?.castle) planCastle0 = K.castle; } } catch (e) { planCastle0 = null; }
  if ((castleRoll < C.castle || planCastle0) && !site.castleGiven) {
    const Rc = (C.R[0] + C.R[1]) / 2;
    let best = null;
    for (let z = cz - Rc * 0.3; z <= cz + Rc * 0.3; z += 6) for (let x = cx - Rc * 0.3; x <= cx + Rc * 0.3; x += 6) {
      const g = gy(x, z) - Math.hypot(x - cx, z - cz) * 0.05; if (T.water(x, z) > gy(x, z)) continue;
      if (!best || g > best.g) best = { x: Math.round(x), z: Math.round(z), g };
    }
    if (planCastle0) best = { x: Math.round(planCastle0.x), z: Math.round(planCastle0.z), g: gy(planCastle0.x, planCastle0.z) };
    if (best) {
      // the gate faces the lower side, toward the centre when the castle stands off it
      const facing = Math.abs(cx - best.x) + Math.abs(cz - best.z) > 6 ? (Math.abs(cx - best.x) > Math.abs(cz - best.z) ? (cx > best.x ? 0 : 1) : (cz > best.z ? 2 : 3)) : rng.int(0, 3);
      const cs = { type: 'castle', kind: 'castle', x: best.x, z: best.z, y: gy(best.x, best.z), id: cid, size: castleSize, state: living ? 'held' : story.rebuilding ? 'rebuilding' : 'fallen', living, heraldry: story.heraldry, facing };
      const cp = planCastle(cs, T, seed);
      plan.merge(cp);
      const [fdx, fdz] = DIRS[facing];
      // footprint: the castle's extent in the other three directions; the gate where the approach leaves
      // footprint by size (not measured from this plan: a held and a fallen castle differ in their outworks,
      // and a town and its restored self must share one layout)
      const r = { small: 24, medium: 33, large: 44 }[castleSize] || 33;
      castle = { x: cs.x, z: cs.z, r, half: Math.round(r * 0.8), size: castleSize, facing, gate: [cs.x + fdx * (r + 1), cs.z + fdz * (r + 1)] };
      plan.castle = { x: cs.x, z: cs.z, size: castleSize };
    }
  }
  // an estate's village (estate.js): the castle is already planned; the village grows toward its gate
  if (site.castleGiven) { castle = site.castleGiven; plan.castle = null; }
  // ---- the 2D plan ----
  // everything stays inside the site's footprint (chunks find a structure by its footprint: nothing may be cut off)
  const maxR = (site.foot || { hamlet: 48, village: 70, town: 100, city: 140 }[size] || 100) - 6;
  const L = layout2d(burgFromSite(site, T, seed, { cls: size, castle, group, maxR }), { height: gy, water: (x, z) => T.water(x, z) });
  plan.layout = L;
  const R = L.R, y0 = L.y0;
  site.r = Math.max(site.r || 0, Math.min(R + 24, maxR));
  // ---- lanes and squares: paved by importance, worn where the town is dead ----
  const { x0, z0, N, mask } = L.grid;
  const mat = { [M.main]: [P.S.rough[0], B.gravel, P.S.main[0]], [M.street]: [B.gravel, P.S.rough[0], B.trodden_path ?? B.gravel], [M.alley]: [B.trodden_path ?? B.gravel, B.gravel, B.coarse_dirt ?? B.dirt], [M.square]: [P.S.main[0], P.S.rough[0], B.gravel], [M.gate]: [P.S.rough[0], P.S.rough[0], B.gravel] };
  const rich = L.wealth;
  // walkable streets: the lane surface is the land's height, then lowered where needed so no two neighbouring street
  // cells differ by more than one block (two chamfer sweeps); cut or filled to that surface, 3 blocks of headroom
  const SURF = new Int16Array(N * N).fill(-32768), isLane = k => !!mat[mask[k]] || mask[k] === M.bridge;
  // bridges: the deck a block over the water, pinned; the banks ramp up to it (raised, never more than a block a step)
  const isBridge = k => mask[k] === M.bridge, PIN = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) if (isBridge(k)) { const x = x0 + (k % N), z = z0 + Math.floor(k / N); SURF[k] = Math.max(Math.round(T.water(x, z)) + 2, Math.round(L.grid.h[k]) + 1); PIN[k] = 1; }
  for (let k = 0; k < N * N; k++) if (isLane(k) && !PIN[k]) SURF[k] = Math.round(L.grid.h[k]);

  for (let pass = 0; pass < 2; pass++) for (let j0 = 0; j0 < N; j0++) for (let i0 = 0; i0 < N; i0++) {
    const i = pass ? N - 1 - i0 : i0, j = pass ? N - 1 - j0 : j0, k = j * N + i; if (SURF[k] === -32768 || PIN[k]) continue;
    for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const a = i + di, b2 = j + dj; if (a < 0 || b2 < 0 || a >= N || b2 >= N) continue; const q = SURF[b2 * N + a]; if (q !== -32768 && SURF[k] > q + 1) SURF[k] = q + 1; }
  }
  for (let pass = 0; pass < 4; pass++) for (let j0 = 0; j0 < N; j0++) for (let i0 = 0; i0 < N; i0++) {
    const i = pass & 1 ? N - 1 - i0 : i0, j = pass & 1 ? N - 1 - j0 : j0, k = j * N + i; if (SURF[k] === -32768 || PIN[k]) continue;
    for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const a = i + di, b2 = j + dj; if (a < 0 || b2 < 0 || a >= N || b2 >= N) continue; const q = SURF[b2 * N + a]; if (q !== -32768 && SURF[k] < q - 1) SURF[k] = q - 1; }
  }  plan.laneSurface = (x, z) => { const i = x - x0, j = z - z0; return i < 0 || j < 0 || i >= N || j >= N || SURF[j * N + i] === -32768 ? null : SURF[j * N + i]; };
  plan.op(x0, y0 - 40, z0, x0 + N - 1, y0 + 60, z0 + N - 1, c => c.cols(Math.max(c.x0, x0), Math.max(c.z0, z0), Math.min(c.x1, x0 + N - 1), Math.min(c.z1, z0 + N - 1), (x, z) => {
    const k = (z - z0) * N + (x - x0), v = mask[k];
    if (v === M.bridge) {   // a timber (or, in a rich town, stone) bridge: deck, piers every 4 to the bed, railings at the sides
      const y = SURF[k], g = c.ground(x, z), stone = rich > 0.6, side = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b2]) => { const i = x + a - x0, j = z + b2 - z0; return i < 0 || j < 0 || i >= N || j >= N || (mask[j * N + i] !== M.bridge && !mat[mask[j * N + i]]); });
      c.set(x, y, z, stone ? P.S.main[0] : P.W.planks);
      if ((x + z) % 4 === 0 || (stone && side)) for (let q = g + 1; q < y; q++) c.set(x, q, z, stone ? P.stone(x, q, z) : P.W.log);
      for (let q = y + 1; q <= y + 3; q++) c.set(x, q, z, 0);
      if (side && (living || H(x, 9, z, P.seed) < 0.6)) c.set(x, y + 1, z, stone ? (P.S.wall ?? P.W.fence) : P.W.fence);
      return;
    }
    const m = mat[v]; if (!m) return;
    const g = c.ground(x, z); if (T.water(x, z) > g) return;
    const y = SURF[k], h = H(x, 1, z, P.seed + 11);
    for (let q = g + 1; q < y; q++) c.set(x, q, z, P.rough(x, q, z));   // embankment
    if (!living && h < 0.25 + sev * 0.25) { c.set(x, y, z, h < 0.12 ? (B.mossy_cobblestone ?? m[1]) : surf); }
    else c.set(x, y, z, h < 0.5 + rich * 0.4 ? m[0] : h < 0.85 ? m[1] : m[2]);
    for (let q = y + 1; q <= Math.max(g, y) + 3; q++) c.set(x, q, z, 0);   // cutting and headroom
  }), 0);
  // ---- buildings: every plot by its type's grammar ----
  const houses = [], plague = !living && (F.boarded || F.greyRing), burnt = !living && F.burn;
  for (const pl of L.plots) {
    const p = pl.params, [bx0, bz0, bx1, bz1] = pl.b;
    const hr = new Rand((site.id * 131 + pl.index * 7919) | 0, 7205, seed);
    const hs = [gy(bx0, bz0), gy(bx1, bz0), gy(bx0, bz1), gy(bx1, bz1), gy((bx0 + bx1) >> 1, (bz0 + bz1) >> 1)].sort((a, b) => a - b);
    const fy = hs[2];
    const hStory = Object.assign({}, story);
    const sevR = hr.range(0.5, 1.3), burnR = hr.f(), plagueR = hr.f();
    if (!living) {
      hStory.severity = Math.min(1, sev * sevR + (p.ruin ? 1 : 0));
      hStory.flags = Object.assign({}, F, { burn: burnt && burnR < 0.6 ? 1 : 0, boarded: (plague && plagueR < 0.55) || pl.hook?.express === 'boarded' });
      hStory.age = hStory.severity > 0.7 ? 'ruined' : 'weathered';
    }
    if (site.restore) Object.assign(hStory, { living: true, severity: 0, age: 'pristine', flags: {} });
    if (p.ruin && living && !site.restore) Object.assign(hStory, { living: false, severity: 1, age: 'ruined', flags: { roofLoss: 0.9 } });
    const rec = buildType(plan, pl, p, { P, biome, story: hStory, rng: hr, seed: P.seed + pl.index * 31, surf, y: fy, T });
    rec.ward = pl.wardType; rec.trade = p.type;
    houses.push(rec);
    // story hooks the plan holds: a sealed vault, a cellar into old tunnels, a lore tablet
    if (pl.hook) {
      const hx = (bx0 + bx1) >> 1, hz = (bz0 + bz1) >> 1;
      if (pl.hook.express === 'vault' || pl.hook.express === 'cellar') plan.mark(hx, fy + 1, hz, { t: 'chest', table: pl.hook.express === 'vault' ? 'treasury' : 'cellar', kind: plan.kind, hook: pl.hook.text });
      plan.mark(hx, fy + 1, hz + 1, { t: 'lore', kind: plan.kind, hook: pl.hook.text });
    }
  }
  // ---- walls: ring curtains along the plan's wall lines, towers along them, gatehouses on the roads ----
  const Dw = new Decay(P, rng.sub(5), story);
  for (const W of L.walls) {
    const h = W.kind === 'outer' ? 7 : 6 + (size === 'city' ? 2 : 0), n = W.pts.length, gates = W.gates;
    let bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9; for (const [x, z] of W.pts) { bx0 = Math.min(bx0, x); bz0 = Math.min(bz0, z); bx1 = Math.max(bx1, x); bz1 = Math.max(bz1, z); }
    const seg = [];
    for (let k = 0; k < n; k++) { const [ax, az] = W.pts[k], [bx, bz] = W.pts[(k + 1) % n], len = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) * 2)); for (let t = 0; t <= len; t++) { const x = Math.round(ax + (bx - ax) * t / len), z = Math.round(az + (bz - az) * t / len); if (!seg.length || seg[seg.length - 1][0] !== x || seg[seg.length - 1][1] !== z) seg.push([x, z]); } }
    const isGate = (x, z) => gates.some(g => Math.hypot(g.x - x, g.z - z) < 3);
    plan.op(bx0 - 2, y0 - 40, bz0 - 2, bx1 + 2, y0 + 60, bz1 + 2, c => {
      for (const [x, z] of seg) {
        if (x < c.x0 - 1 || x > c.x1 + 1 || z < c.z0 - 1 || z > c.z1 + 1) continue;
        const g = c.ground(x, z), gate = isGate(x, z);
        if (T.water(x, z) > g + 1) continue;
        for (const [ox, oz] of [[0, 0], [1, 0], [0, 1]]) {
          const X = x + ox, Z = z + oz;
          for (let q = g - 2; q <= g + h + 1; q++) {
            const hh = h + (H(X >> 2, 1, Z >> 2, P.seed + 5) < 0.2 ? -1 : 0);   // the wall top steps and sags along its length
            let v = q <= g + hh ? P.stone(X, q, Z) : q === g + hh + 1 && ((X + Z) & 1) && H(X, q, Z, P.seed + 6) < 0.85 ? P.stone(X, q, Z) : 0;
            if (gate && q > g && q <= g + 4) v = 0;
            if (!Dw.keep(X, q, Z, g + h + 1, g)) v = 0;
            c.set(X, q, Z, v);
          }
        }
      }
    }, 1);
    // towers every ~22 blocks along the line (not on gates), gatehouse towers either side of each gate
    const every = Math.max(8, Math.round(22 / (2 * Math.PI * (W.rad.reduce((a, b) => a + b, 0) / W.rad.length) / n)));
    for (let k = 0; k < n; k += every) { const [tx, tz] = W.pts[k]; if (isGate(tx, tz) || gates.some(g => Math.hypot(g.x - tx, g.z - tz) < 8)) continue; tower(plan, { cx: tx, cz: tz, y: gy(tx, tz), h: h + 4, r: 2, shape: H(tx, 1, tz, P.seed) < 0.5 ? 'round' : 'square', roof: P.R.name === 'flat' ? 'flat' : H(tx, 2, tz, P.seed) < 0.6 ? 'cone' : 'flat', P, D: Dw, door: [], stairs: false, R: P.R, banner: P.banner(true), seed: P.seed + tx * 3 + tz, roofLoss: living ? 0 : 0.4 * sev, machi: size === 'city' }); }
    for (const g of gates) {
      const a = g.a + Math.PI / 2;
      for (const sd of [-1, 1]) { const tx = Math.round(g.x + Math.cos(a) * 4 * sd), tz = Math.round(g.z + Math.sin(a) * 4 * sd); tower(plan, { cx: tx, cz: tz, y: gy(tx, tz), h: h + 5, r: 2, shape: 'square', roof: P.R.name === 'flat' ? 'flat' : 'pyramid', P, D: Dw, door: [], stairs: false, slits: true, R: P.R, banner: P.banner(true), seed: P.seed + tx + tz * 7, roofLoss: living ? 0 : 0.4 * sev, machi: true }); }
    }
  }
  // ---- fields round the edge ----
  for (const f of L.fields) {
    plan.op(f.x0, y0 - 30, f.z0, f.x1, y0 + 30, f.z1, c => c.cols(f.x0, f.z0, f.x1, f.z1, (x, z) => {
      if (c.wet(x, z)) return;   // a field never covers a river or lake
      const g = c.ground(x, z), edge = x === f.x0 || x === f.x1 || z === f.z0 || z === f.z1, ditch = f.alongX ? z === ((f.z0 + f.z1) >> 1) : x === ((f.x0 + f.x1) >> 1);
      for (let q = g + 1; q <= g + 3; q++) c.set(x, q, z, 0);
      if (edge) { c.set(x, g, z, B.trodden_path ?? B.dirt); if (living && (x + z) % 5 === 0) c.set(x, g + 1, z, P.W.fence); return; }
      if (ditch) { c.set(x, g, z, F.blight || !living ? B.dirt : B.water); return; }
      if (f.crop === 'cane') {   // cane by the water: a channel every third row, cane on its banks, sand between
        const row = f.alongX ? z - f.z0 : x - f.x0;
        if (edge) { c.set(x, g, z, B.sand ?? B.dirt); return; }
        if (row % 3 === 0) { c.set(x, g, z, living ? B.water : B.mud ?? B.dirt); return; }
        c.set(x, g, z, B.sand ?? B.dirt);
        if (B.reeds !== undefined && H(x, 2, z, P.seed) < (living ? 0.85 : 0.3)) { const h = living ? 1 + Math.floor(H(x, 3, z, P.seed) * 3) : 1; for (let q = 1; q <= h; q++) c.set(x, g + q, z, B.reeds); }
        return;
      }
      if (f.crop === 'pasture') {   // a fenced pasture, grazed grass, a haystack; broken fences where no one keeps it
        if (edge) { c.set(x, g, z, surf); if (H(x, 7, z, P.seed) < (living ? 0.96 : 0.55)) c.set(x, g + 1, z, P.W.fence); return; }
        c.set(x, g, z, surf); if (H(x, 8, z, P.seed) < (living ? 0.03 : 0.25)) c.set(x, g + 1, z, B.tall_grass ?? 0);
        if (x === f.x0 + 2 && z === f.z0 + 2) { c.set(x, g + 1, z, B.straw_bale); if (living) c.set(x, g + 2, z, B.straw_bale); }
        return;
      }
      const crop = f.crop === 'pumpkin' ? null : f.crop === 'carrot' ? 'carrots_' : f.crop === 'potato' ? 'potatoes_' : f.crop === 'beetroot' ? 'beetroots_' : 'wheat_';
      if (living && H(x, 5, z, P.seed) < 0.07) { c.set(x, g, z, B.coarse_dirt ?? B.dirt); if (H(x, 6, z, P.seed) < 0.5) c.set(x, g + 1, z, B.tall_grass ?? 0); return; }   // bare patches and weeds: rows are never perfect
      if (living) { c.set(x, g, z, B.farmland); if (crop) c.set(x, g + 1, z, B[crop + (1 + Math.floor(H(x, 2, z, P.seed) * 3))] ?? B.wheat_1); else if (H(x, 3, z, P.seed) < 0.15) c.set(x, g + 1, z, B.pumpkin); }
      else { const tilled = !F.blight && H(x, 3, z, P.seed) < 0.5; c.set(x, g, z, tilled ? B.farmland : B.dirt); if (H(x, 4, z, P.seed) < 0.3) c.set(x, g + 1, z, B.tall_grass ?? 0); }
    }), 1);
  }
  // ---- fish weirs in the shallows and drying racks on the bank, where the town meets water ----
  {
    const shore = []; for (let j = 2; j < N - 2; j += 3) for (let i = 2; i < N - 2; i += 3) { const k = j * N + i; if (mask[k] !== M.water) continue; for (const [a, b2] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const q = (j + b2) * N + i + a; if (mask[q] === M.free || mask[q] === M.field || mask[q] === M.yard) { shore.push([x0 + i, z0 + j, x0 + i + a, z0 + j + b2]); break; } } }
    const nW = Math.min(shore.length, size === 'city' ? 4 : size === 'town' ? 3 : 2);
    for (let k = 0; k < nW; k++) {
      const [wx, wz, bx, bz] = shore[Math.floor(H(k, 3, site.id | 0, 501) * shore.length)], ux = Math.sign(wx - bx), uz = Math.sign(wz - bz), wl = Math.round(T.water(wx, wz));
      plan.op(wx - 8, wl - 6, wz - 8, wx + 8, wl + 3, wz + 8, c => {
        // a V of stakes pointing downstream with a basket trap at its point
        for (let t = 0; t <= 5; t++) for (const sd of [-1, 1]) { const x = wx + ux * t + (ux ? 0 : sd * (5 - t)), z = wz + uz * t + (uz ? 0 : sd * (5 - t)); if (c.T.water(x, z) <= c.ground(x, z)) continue; for (let q = c.ground(x, z) + 1; q <= wl + 1; q++) if ((t + sd) % 2 === 0 || q > wl) c.set(x, q, z, P.W.fence); }
        c.set(wx + ux * 6, wl, wz + uz * 6, B.barrel);
      }, 2);
      plan.op(bx - 4, gy(bx, bz) - 2, bz - 4, bx + 4, gy(bx, bz) + 4, bz + 4, c => {   // the drying rack on the bank: posts, a pole, fish and nets
        const g = c.ground(bx, bz), ax = uz ? 1 : 0, az = ux ? 1 : 0;
        for (let t = -2; t <= 2; t++) { const x = bx + ax * t, z = bz + az * t, gg = c.ground(x, z); if (Math.abs(t) === 2) { c.set(x, gg + 1, z, P.W.fence); c.set(x, gg + 2, z, P.W.fence); } c.set(x, gg + 3, z, P.W.fence); if (Math.abs(t) < 2 && (living || H(x, 1, z, 7) < 0.4)) c.set(x, gg + 2, z, B.white_wool); }
      }, 2);
    }
  }
  // ---- the market square: stalls round its rim, a fountain or a market cross; small squares get a well ----
  const stalls = [];
  const sq = L.square, nSt = size === 'city' ? rng.int(14, 20) : size === 'town' ? rng.int(9, 13) : rng.int(5, 8), awnings = ['red_wool', 'yellow_wool', 'blue_wool', 'white_wool', 'green_wool', 'orange_wool'].map(n => B[n]).filter(Boolean);
  for (let k = 0; k < nSt; k++) {
    const a = k / nSt * 6.283 + rng.range(-0.1, 0.1), rr = sq.r - 2, sx = Math.round(sq.x + Math.cos(a) * rr), sz = Math.round(sq.z + Math.sin(a) * rr), awn = rng.pick(awnings), alongX = Math.abs(Math.sin(a)) > 0.7;
    if (stalls.some(s => Math.abs(s[0] - sx) < 4 && Math.abs(s[1] - sz) < 4)) continue;
    const kind = rng.pick(Object.keys(STALL_GOODS));
    stalls.push([sx, sz, kind]);
    marketStall(plan, sx, sz, gy(sx, sz), alongX, kind, P, living, awn, P.seed + k);
  }
  const g0 = { plan, HP: P, living, y: gy(sq.x, sq.z), base: { seed: P.seed + 3 } };
  if (rng.f() < 0.6) fountain(g0, sq.x, sq.z, Math.max(2, Math.min(4, sq.r - 5)));
  else plan.op(sq.x, g0.y, sq.z, sq.x, g0.y + 5, sq.z, c => { for (let q = 1; q <= 4; q++) c.set(sq.x, g0.y + q, sq.z, q === 4 ? P.trim(sq.x, q, sq.z) : (P.S.wall ?? P.trim(sq.x, q, sq.z))); }, 2);   // a market cross
  for (const s of L.squares.slice(1)) { const g1 = { plan, HP: P, living, y: gy(s.x, s.z), base: { seed: P.seed + s.x * 7 + s.z } }; if (H(s.x, 1, s.z, P.seed) < 0.5) well(g1, s.x, s.z); else fountain(g1, s.x, s.z, 2); }
  // ---- rebuilding: scaffolds against some houses; dead towns: vines ----
  if (story.rebuilding) for (const h of houses) if (H(h.x0, 7, h.z0, P.seed) < 0.3 && h.floors) plan.op(h.x0 - 1, h.y, h.z0 - 1, h.x1 + 1, h.y + 8, h.z1 + 1, c => { for (let x = h.x0 - 1; x <= h.x1 + 1; x += 3) for (let q = 1; q <= 6; q++) c.soft(x, h.y + q, h.z0 - 1, q === 3 || q === 6 ? P.W.slab : P.W.fence); }, 2);
  if (!living && F.overgrow) for (const h of houses) if (H(h.x0, 9, h.z0, P.seed) < 0.4) vines(plan, h.x0 - 1, h.y + (h.fh || 4) - 1, h.z0 + 1, 2 + (H(h.x1, 1, h.z1, 3) < 0.5 ? 1 : 0));
  plantGardens(plan, houses.filter(h => h.floors !== undefined), P, living, P.seed);
  plan.houses = houses; plan.palette = P;
  // ---- the town record for the economy (README Structures): role, box, door ----
  const buildings = houses.filter(h => h.floors !== undefined).map(h => ({ role: h.role, type: h.type, ward: h.ward, box: [h.x0, h.y, h.z0, h.x1, h.y + Math.max(1, h.floors) * (h.fh || 4) + 4, h.z1], door: [h.door, h.doorAt || null] }));
  for (const f of L.fields) buildings.push({ role: f.crop === 'pasture' ? 'pasture' : 'field', crop: f.crop, box: [f.x0, y0, f.z0, f.x1, y0 + 2, f.z1], door: null });
  for (const f of L.fields) if (f.crop === 'cane' || f.crop === 'wheat') { const cx2 = f.x0 - 1, cz2 = f.z0 - 1; if (living && H(f.x0, 3, f.z0, P.seed) < 0.35) plan.mark(cx2, gy(cx2, cz2) + 1, cz2, { t: 'cart', cart: 'mine_cart', load: f.crop === 'cane' ? 'reeds' : 'wheat' }); }   // a grain or cane cart at the field's corner
  for (const f of L.fields) if (f.crop === 'pasture' && living) plan.mark((f.x0 + f.x1) >> 1, y0 + 1, (f.z0 + f.z1) >> 1, { t: 'spawn', mob: H(f.x0, 1, f.z0, P.seed) < 0.5 ? 'sheep' : 'cow', n: 2 + ((f.x1 - f.x0) >> 3), passive: true });   // livestock (the mobs system spawns them)
  for (const [sx, sz, kind] of stalls) buildings.push({ role: 'market stall ' + kind, goods: kind, box: [sx - 2, gy(sx, sz), sz - 2, sx + 2, gy(sx, sz) + 4, sz + 2], door: null });
  site.town = plan.town = { size, state: living ? 'thriving' : story.rebuilding ? 'rebuilding' : 'fallen', buildings, centre: [sq.x, y0, sq.z], name: L.name, ruler: L.ruler, culture: L.culture, wealth: L.wealth, population: L.pop, hooks: L.hooks.map(h => h.text) };
  if (site.restore) site.town.state = 'thriving';
  if (!site.restore && !site.castleGiven) for (const fn of TOWN_LISTENERS) try { fn(site, site.town, seed); } catch (e) { /* a listener's trouble is not the planner's */ }
  return plan;
}

// the plan's 'layout' sub-layer (plan2d: gen.plan.sub('layout', burg)): one settlement layout for review maps and the
// 3D build alike, from the plan's burg contract (class, population, wealth, culture, entries, river, castle)
export function layoutSublayer(plan, b, contract, env) {
  // ~3 s on real terrain: never on a page's main thread (workers and offline tools only; a tool may set plan.layoutOnMain)
  if (typeof document !== 'undefined' && !plan.layoutOnMain) return null;
  const B = contract(plan, b); if (!B) return null;
  return layout2d(B, env(plan));
}
