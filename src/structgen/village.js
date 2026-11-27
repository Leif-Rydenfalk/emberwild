// Villages: a plaza with a well (and, where people still live, the hearth bell), winding lanes that follow
// the land, plots along the lanes facing the street, a chapel, a smithy, a tavern or granary, market stalls,
// fields and a barn at the edge, sometimes a palisade. Most villages are dead: the story burns some houses,
// nails plague doors shut and rings them with grey gravel, digs a plague pit beyond the last field, greys
// the crops. A living hamlet (rare) gets doors, lit lanterns, tended crops, one bed per villager and one
// workstation per house that matches the house's trade.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, Occ, DIRS, H, box } from './core.js';
import { makePalette, Decay, biomeGroup } from './palette.js';
import { storyFor } from './story.js';
import { levelSite, surfaceFor, vines, curtain, tower } from './arch.js';
import { houseSpec, placeHouse, chapel } from './houses.js';
import { well, path, planCastle } from './castle.js';
import { cistern, complex, connectDown } from './below.js';
import { WORKSTATIONS as WS } from '../gameplay_blocks.js';

// trade stations: the list of every profession station (resolved by name; missing ones are skipped)
const STATIONS = ['blast_kiln', 'smoke_oven', 'cartography_table', 'brewing_stand', 'composter', 'barrel', 'fletching_table', 'cauldron', 'lectern', 'stonecutter', 'loom', 'smithing_table', 'grindstone', 'anvil'];
const ROLE_STATION = { smithy: ['blast_kiln', 'smithing_table', 'grindstone', 'anvil'], chapel: ['brewing_stand'], library: ['lectern'], farmhouse: ['composter'], barn: ['composter'], dock: ['barrel'],
  butchery: ['smoke_oven'], tannery: ['cauldron'], mason: ['stonecutter'], weaver: ['loom'], fletcher: ['fletching_table'], cartographer: ['cartography_table'], tavern: ['barrel', 'smoke_oven'], granary: ['composter'] };
export function stationFor(role, rng) {
  const names = (ROLE_STATION[role] || STATIONS).filter(n => B[n] !== undefined);
  const all = names.length ? names : STATIONS.concat(Object.keys(WS || {})).filter(n => B[n] !== undefined);
  return all.length ? B[rng.pick(all)] : B.crafting_table;
}

export function planVillage(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7201, seed);
  const biome = site.biome || T.biome(site.x, site.z), group = biomeGroup(biome);
  const living = !!site.living || !!site.restore;   // restore: the same town, rebuilt and lived in
  const story = plan.story = storyFor(living ? 'settlement' : 'village_ruin', rng.sub(1), { biome, living, ruined: !living });
  if (site.heraldry !== undefined) story.heraldry = site.heraldry;   // the realm's banner
  if (site.state === 'rebuilding') { story.rebuilding = true; story.severity *= 0.5; story.age = 'weathered'; }
  const P = makePalette(rng.sub(2), biome, story, {});
  const D = new Decay(P, rng, story), sev = story.severity, F = story.flags;
  const occ = new Occ(8), surf = surfaceFor(group);
  // settlement sizes: hamlet (5-10 buildings), village (15-40), town (40-120, walled), city (120+, walled,
  // a castle beside it from the landmark layer); states: fallen, rebuilding (scaffolds), living
  const size = site.size || 'village';
  const R = site.size ? { hamlet: 26, village: 44, town: 72, city: 110 }[size] : (site.r || 40);
  const cx = site.x, cz = site.z, y0 = site.y ?? T.ground(cx, cz);
  site.r = R + 16;
  const gy = (x, z) => T.ground(x, z);
  // ---- plaza ----
  const big = size === 'town' || size === 'city';
  const pr = size === 'city' ? rng.int(10, 13) : size === 'town' ? rng.int(7, 9) : rng.int(4, 7);   // towns and cities: a market square
  occ.add(box(cx - pr, y0, cz - pr, cx + pr, y0 + 6, cz + pr), 'plaza');
  levelSite(plan, cx - pr, cz - pr, cx + pr, cz + pr, y0, { margin: 2, clear: 6, surface: surf, top: null, found: (x, y, z) => P.rough(x, y, z) });
  const plazaMat = rng.pick([B.cobblestone, B.gravel, B.trodden_path, P.S.main[0]]);
  plan.op(cx - pr, y0, cz - pr, cx + pr, y0, cz + pr, c => c.cols(cx - pr, cz - pr, cx + pr, cz + pr, (x, z) => {
    const d = Math.hypot(x - cx, z - cz); if (d > pr + 0.3) return;
    const h = H(x, 1, z, P.seed);
    c.set(x, y0, z, d > pr - 1 ? P.S.rough[0] : h < 0.25 ? B.gravel : h < (living ? 0.3 : 0.45) ? B.mossy_cobblestone : plazaMat);
  }));
  // centre: the hearth bell where people live; a broken bell or a well where they do not
  const wellAt = rng.chance(0.5) ? [cx + rng.pick([-3, 3]), cz] : [cx, cz + rng.pick([-3, 3])];
  // rolls drawn whatever the state, so a fallen town and its restored self share one layout
  const bellRoll = rng.f(), lampRolls = [rng.f(), rng.f()];
  if (living) { plan.put(cx, y0 + 1, cz, B.hearth_bell ?? B.dusk_bell); plan.put(cx, y0, cz, P.S.trim); }
  else if (F.brokenBell || bellRoll < 0.4) { plan.put(cx, y0 + 1, cz, B.dusk_bell); plan.put(cx + 1, y0 + 1, cz, P.W.log); }
  well(plan, wellAt[0], wellAt[1], y0, P, story);
  { const cisR = rng.sub(31), roll = rng.f(); if (roll < (living ? 0.25 : 0.5)) cistern(plan, wellAt[0], wellAt[1], y0, P, story, cisR); }   // same draws whatever the state
  for (const [a, b] of [[-pr + 1, -pr + 1], [pr - 1, pr - 1]]) if (living || lampRolls.shift() < 0.4) { plan.put(cx + a, y0 + 1, cz + b, P.W.fence); plan.put(cx + a, y0 + 2, cz + b, living ? P.lantern : P.W.fence); }
  // ---- organic growth (cities): the castle at the heart on the highest central ground, the market square
  // before its gate, lanes grown outward by branching walkers that follow the contours (never straight for
  // long), forks, dead ends and little squares where lanes meet; importance (width) falls with each branch
  function growCity() {
    // the castle: highest ground within a short walk of the square
    let best = null;
    for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283, d = pr + 34, x = Math.round(cx + Math.cos(a) * d), z = Math.round(cz + Math.sin(a) * d), g = gy(x, z), w = T.water(x, z); if (w > g) continue; if (!best || g > best.g) best = { x, z, g, a }; }
    if (best) {
      const cs = { type: 'castle', kind: 'castle', x: best.x, z: best.z, y: best.g, id: (plan.id * 13 + 7) | 0, size: 'medium', state: living ? 'held' : story.rebuilding ? 'rebuilding' : 'fallen', living, heraldry: story.heraldry,
        facing: Math.abs(cx - best.x) > Math.abs(cz - best.z) ? (cx > best.x ? 0 : 1) : (cz > best.z ? 2 : 3) };
      const cp = planCastle(cs, T, seed);
      plan.merge(cp); plan.castle = { x: cs.x, z: cs.z, size: cs.size };
      const cr = Math.max(cp.bb.x1 - cp.bb.x0, cp.bb.z1 - cp.bb.z0) >> 1;
      occ.add(box(cs.x - Math.min(cr, 40), y0 - 30, cs.z - Math.min(cr, 40), cs.x + Math.min(cr, 40), y0 + 60, cs.z + Math.min(cr, 40)), 'castle');
    }
    // walkers: start round the square, away from the castle
    const cells = new Set(), key = (x, z) => (x >> 1) + ',' + (z >> 1), walkers = [];
    const ca = best ? Math.atan2(best.z - cz, best.x - cx) : 0;
    const starts = rng.int(4, 6);
    for (let k = 0; k < starts; k++) { const a = ca + Math.PI * (0.35 + 1.3 * (k + 0.5) / starts) + rng.range(-0.2, 0.2); walkers.push({ x: cx + Math.cos(a) * (pr + 1), z: cz + Math.sin(a) * (pr + 1), a, lvl: 0, pts: [], since: 0 }); }
    let budget = Math.round(R * (size === 'city' ? 30 : 12)), squares = 0;
    while (walkers.length && budget > 0) {
      walkers.sort((p, q) => Math.hypot(p.x - cx, p.z - cz) - Math.hypot(q.x - cx, q.z - cz));   // grow ring by ring: the inner lanes first
      const w = walkers.shift();
      for (let step = 0; step < 6 && budget > 0; step++, budget--) {
        // follow the contour: of three headings take the one whose ground changes least, bend every few steps
        const g0 = gy(Math.round(w.x), Math.round(w.z));
        const cand = [-0.35, 0, 0.35].map(d => { const a = w.a + d + rng.range(-0.08, 0.08), nx = w.x + Math.cos(a) * 3, nz = w.z + Math.sin(a) * 3; return [Math.abs(gy(Math.round(nx), Math.round(nz)) - g0) + (d === 0 && w.since > 3 ? 1.5 : 0) + Math.abs(d) * 0.3, a, nx, nz]; });
        cand.sort((p, q) => p[0] - q[0]);
        const [cost, a, nx, nz] = cand[0];
        const x = Math.round(nx), z = Math.round(nz), d = Math.hypot(x - cx, z - cz);
        if (d > R || T.water(x, z) > gy(x, z) || cost > 4) { w.dead = true; break; }   // edge, water, cliff: a dead end
        w.since = Math.abs(a - w.a) < 0.05 ? w.since + 1 : 0; w.a = a; w.x = nx; w.z = nz;
        const k = key(x, z);
        if (cells.has(k) && w.pts.length > 2) { w.pts.push([x, z]); w.joined = true; if (squares < 8 && rng.chance(0.3)) { squares++; plan.squares = (plan.squares || []).concat([[x, z]]); } break; }   // met another lane: a junction
        cells.add(k); w.pts.push([x, z]);
        // forks: a side lane now and then (less often for minor lanes), off to either side
        if (w.pts.length > 3 && rng.chance(w.lvl === 0 ? 0.16 : w.lvl === 1 ? 0.1 : 0.05) && w.lvl < 3) walkers.push({ x: nx, z: nz, a: a + rng.pick([-1, 1]) * rng.range(1.0, 1.6), lvl: w.lvl + 1, pts: [[x, z]], since: 0 });
      }
      if (!w.dead && !w.joined && budget > 0 && w.pts.length < (w.lvl === 0 ? 60 : w.lvl === 1 ? 30 : 14)) walkers.push(w);
      else if (w.pts.length > 2) lanes.push({ pts: w.pts, a: w.a, lvl: w.lvl, branch: w.lvl > 0 });
    }
    for (const w of walkers) if (w.pts.length > 2) lanes.push({ pts: w.pts, a: w.a, lvl: w.lvl, branch: w.lvl > 0 });
    // plots fill the core first: lanes in order of their start's distance from the square
    lanes.sort((p, q) => Math.hypot(p.pts[0][0] - cx, p.pts[0][1] - cz) - Math.hypot(q.pts[0][0] - cx, q.pts[0][1] - cz));
  }
  // ring walls round a grown city: the old core's wall and, outside it, the newer outer wall; gates where
  // lanes pass, towers along the ring
  function ringWalls() {
    const rings = [Math.round(R * 0.5), R + 8], Dd = new Decay(P, rng, story);
    const laneAt = new Set(); for (const L of lanes) for (const [x, z] of L.pts) laneAt.add((x >> 1) + ',' + (z >> 1));
    rings.forEach((WR, ri) => {
      if (ri === 1 && !rng.chance(0.7)) return;   // the outer wall is not always built
      const h = ri ? 7 : 6, n = Math.round(WR * 6.283);
      plan.op(cx - WR - 2, y0 - 30, cz - WR - 2, cx + WR + 2, y0 + 30, cz + WR + 2, c => {
        for (let k = 0; k < n; k++) {
          const a = k / n * 6.283, x = Math.round(cx + Math.cos(a) * WR), z = Math.round(cz + Math.sin(a) * WR);
          if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
          let gate = false; for (let o = -2; o <= 2 && !gate; o++) for (let p = -2; p <= 2 && !gate; p++) if (laneAt.has(((x + o) >> 1) + ',' + ((z + p) >> 1))) gate = true;
          const g = c.ground(x, z);
          for (let q = g - 1; q <= g + h + 1; q++) {
            let b = q <= g + h ? P.stone(x, q, z) : ((k & 1) ? P.stone(x, q, z) : 0);
            if (gate && q > g && q <= g + 4) b = 0;
            if (!Dd.keep(x, q, z, g + h + 1, g)) b = 0;
            c.set(x, q, z, b);
          }
        }
      }, 1);
      const nt = Math.max(6, Math.round(WR / 12));
      for (let k = 0; k < nt; k++) { const a = k / nt * 6.283 + 0.2, tx = Math.round(cx + Math.cos(a) * WR), tz = Math.round(cz + Math.sin(a) * WR); if (laneAt.has((tx >> 1) + ',' + (tz >> 1))) continue; tower(plan, { cx: tx, cz: tz, y: gy(tx, tz), h: h + 4, r: 2, shape: rng.pick(['round', 'square']), roof: P.R.name === 'flat' ? 'flat' : 'cone', P, D: Dd, door: [], stairs: false, R: P.R, banner: P.banner(true), seed: P.seed + tx * 3 + tz, roofLoss: living ? 0 : 0.4 * sev }); }
    });
    site.r = Math.max(site.r, R + 16);
  }
  // ---- lanes: 2-4 winding roads out from the plaza ----
  const nRoads = size === 'city' ? rng.int(5, 7) : size === 'town' ? rng.int(4, 5) : rng.int(2, 4), a0 = rng.f() * 6.283, lanes = [];
  for (let k = 0; k < (size === 'city' ? 0 : nRoads); k++) {
    let a = a0 + k * 6.283 / nRoads + rng.range(-0.4, 0.4), x = cx + Math.cos(a) * pr, z = cz + Math.sin(a) * pr;
    const pts = [[Math.round(x), Math.round(z)]], len = R - pr + rng.int(0, 8);
    for (let s = 0; s < len; s += 3) { a += rng.range(-0.25, 0.25); x += Math.cos(a) * 3; z += Math.sin(a) * 3; pts.push([Math.round(x), Math.round(z)]); }
    // side streets off the main roads in towns and cities
    // (cities get the street grid instead)
    if (size === 'town' && pts.length > 8) for (let b = 3; b < pts.length - 3; b += rng.int(5, 7)) { let sa = a + rng.pick([-1.5, 1.5]), sx = pts[b][0], sz = pts[b][1]; const sp = [pts[b].slice()]; for (let t = 0; t < R * (size === 'city' ? 0.7 : 0.45); t += 3) { sa += rng.range(-0.15, 0.15); sx += Math.cos(sa) * 3; sz += Math.sin(sa) * 3; if (Math.hypot(sx - cx, sz - cz) > R) break; sp.push([Math.round(sx), Math.round(sz)]); } if (sp.length > 3) lanes.push({ pts: sp, a: sa, branch: true }); }
    lanes.push({ pts, a });
    // a branch lane sometimes
    if (rng.chance(0.4) && pts.length > 6) { const m = pts[Math.floor(pts.length / 2)]; let b = a + rng.pick([-1.3, 1.3]), bx = m[0], bz = m[1]; const bp = [m.slice()]; for (let s = 0; s < len * 0.5; s += 3) { b += rng.range(-0.2, 0.2); bx += Math.cos(b) * 3; bz += Math.sin(b) * 3; bp.push([Math.round(bx), Math.round(bz)]); } lanes.push({ pts: bp, a: b, branch: true }); }
  }
  // a slot along a river: the main lane follows the bank, a few paces up from the water
  if (site.river && site.river.length >= 2) {
    const [[ax, az], [bx, bz]] = site.river, L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L, nz = (bx - ax) / L;
    const sd = Math.sign((cx - ax) * nx + (cz - az) * nz) || 1, pts = [];
    for (let t = 0; t <= L; t += 3) { const x = Math.round(ax + (bx - ax) * t / L + nx * sd * 7), z = Math.round(az + (bz - az) * t / L + nz * sd * 7); if (Math.hypot(x - cx, z - cz) <= R + 10) pts.push([x, z]); }
    if (pts.length > 3) lanes.unshift({ pts, a: Math.atan2(bz - az, bx - ax), river: true });
  }
  // cities grow: a castle at the heart, lanes branching outward from its gate and the square (growCity)
  if (size === 'city') growCity();
  // reserve lane cells so plots keep off the street
  for (const L of lanes) for (const [x, z] of L.pts) occ.add(box(x - 1, y0 - 20, z - 1, x + 1, y0 + 30, z + 1), 'lane');
  // ---- buildings along the lanes ----
  const roles = [];
  const nB = site.size ? { hamlet: rng.int(5, 10), village: rng.int(15, 30), town: rng.int(40, 70), city: rng.int(90, 140) }[size] : Math.round((R / 40) * rng.int(7, 14));
  roles.push('smithy'); if (rng.chance(0.8)) roles.push('chapel'); if (rng.chance(0.6)) roles.push('tavern'); if (rng.chance(0.6)) roles.push('granary');
  for (let k = roles.length; k < nB; k++) roles.push(rng.wpick({ cottage: 5, hut: 3, townhouse: 2, longhouse: 1.5, farmhouse: 2, shop: 1.5 }));
  rng.shuffle(roles);
  const trades = rng.shuffle(['butchery', 'tannery', 'mason', 'weaver', 'fletcher', 'cartographer', 'library', 'dock', 'farmhouse']);
  const houses = [];
  const plague = !living && (F.boarded || F.greyRing), burnt = !living && F.burn;
  // districts (towns and cities): the market round the square, craftsmen in one quarter, the temple
  // quarter, homes, and (cities) the poor quarter at the edge; the docks go by the water (below)
  const dA = rng.f() * 6.283, temple = { done: false };
  const districtRole = (x, z, L) => {
    const d = Math.hypot(x - cx, z - cz) / R, sec = Math.floor((((Math.atan2(z - cz, x - cx) - dA) % 6.283 + 6.283) % 6.283) / 1.5708);
    if (size === 'city') {   // districts emerge from growth: market by the square, craftsmen on the main lanes, huts at the edge
      if (d < 0.3) return rng.wpick({ shop: 4, tavern: 1.5, townhouse: 3 });
      if (!temple.done && d < 0.6 && gy(x, z) >= y0 + 3) { temple.done = true; return 'chapel'; }   // the temple on a rise
      if (d > 0.8) return rng.wpick({ hut: 5, cottage: 3, farmhouse: 1 });
      if (L && L.lvl === 0) return rng.wpick({ smithy: 3, shop: 2, granary: 1.5, longhouse: 1.5, tavern: 1 });
      return rng.wpick({ townhouse: 3, cottage: 4, longhouse: 1.5 });
    }
    if (d < 0.38) return rng.wpick({ shop: 4, tavern: 1.5, townhouse: 3 });
    if (size === 'city' && d > 0.82) return rng.wpick({ hut: 5, cottage: 2 });
    if (sec === 0) return rng.wpick({ smithy: 3, shop: 2, granary: 1.5, longhouse: 1.5 });
    if (sec === 1 && !temple.done) { temple.done = true; return 'chapel'; }
    return rng.wpick({ townhouse: 4, cottage: 3, farmhouse: 1, longhouse: 1.5 });
  };
  for (const L of lanes) {
    for (let i = 2, tries = 0; i < L.pts.length - 1 && (big ? houses.length < nB : roles.length); tries++, i += (tries & 1) ? 0 : rng.int(1, 2)) {
      const [px, pz] = L.pts[i], [qx, qz] = L.pts[Math.min(L.pts.length - 1, i + 1)];
      const tx = qx - px, tz = qz - pz, side = (tries & 1) ? -1 : 1;
      // perpendicular to the lane
      let nx = -tz * side, nz = tx * side; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      const role = big ? districtRole(px, pz, L) : roles[0];
      const spec = role === 'chapel' ? null : houseSpec(rng.sub(100 + houses.length), role, P, story);
      const depth = spec ? Math.max(spec.w, spec.d) : 16;
      const off = (depth >> 1) + 4 + rng.int(0, 2);
      const hx = Math.round(px + nx * off), hz = Math.round(pz + nz * off);
      if (Math.hypot(hx - cx, hz - cz) > R + 4) continue;
      // door faces the lane
      const door = Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? 1 : 0) : (nz > 0 ? 3 : 2);
      const half = (depth >> 1) + 1;
      const bb = box(hx - half, y0 - 20, hz - half, hx + half, y0 + 30, hz + half);
      if (!occ.test(bb, 1)) continue;
      // floor follows the land at the plot: median of five samples
      const hs = [gy(hx, hz), gy(hx - half, hz - half), gy(hx + half, hz - half), gy(hx - half, hz + half), gy(hx + half, hz + half)].sort((a, b) => a - b);
      const fy = hs[2];
      occ.add(bb, role);
      roles.shift();
      const hr = rng.sub(300 + houses.length);
      const hStory = Object.assign({}, story);
      // each house gets its own share of the village's fate
      const sevR = hr.range(0.5, 1.3), burnR = hr.f(), plagueR = hr.f();
      if (!living) {
        hStory.severity = Math.min(1, sev * sevR);
        hStory.flags = Object.assign({}, F, { burn: burnt && burnR < 0.6 ? 1 : 0, boarded: plague && plagueR < 0.55 });
        hStory.age = hStory.severity > 0.7 ? 'ruined' : 'weathered';
      }
      // a dormant village being rebuilt by its folk (src/villagers/revive.js): the same house, as it stood before the
      // fate (all draws above are made first, so the layout is the ruin's own)
      if (site.restore) Object.assign(hStory, { living: true, severity: 0, age: 'pristine', flags: {} });
      const HP = makePalette(hr.sub(1), biome, hStory, { stone: P.stoneK, wood: hr.chance(0.85) ? P.woodK : undefined, roof: hr.chance(0.7) ? P.roofK : undefined });
      if (size === 'city' && spec) spec.style = Math.hypot(hx - cx, hz - cz) < R * 0.45 ? hr.pick(['stone', 'stone', 'mixed']) : hr.pick(['timber', 'plank', 'timber']);   // the old core in stone, the outskirts in timber
      const HD = new Decay(HP, hr, hStory);
      const trade = role === 'smithy' ? 'smithy' : role === 'tavern' ? 'tavern' : role === 'granary' ? 'granary' : (trades.length && hr.chance(0.6) ? trades.shift() : role);
      const ctx = { P: HP, D: HD, story: hStory, rng: hr, seed: HP.seed, ground: surf, work: living ? stationFor(trade, hr) : (hr.chance(0.3) ? stationFor(trade, hr) : null), role };
      let s;
      if (role === 'chapel') s = chapel(plan, hx, hz, fy, door, ctx);
      else s = placeHouse(plan, spec, hx, hz, fy, door, ctx);
      s.trade = trade; s.role = role;
      houses.push(s);
      // path from the door to the lane
      const [ddx, ddz] = DIRS[door];
      const dx0 = ddx ? (ddx > 0 ? s.x1 + 1 : s.x0 - 1) : (s.x0 + s.x1) >> 1, dz0 = ddz ? (ddz > 0 ? s.z1 + 1 : s.z0 - 1) : (s.z0 + s.z1) >> 1;
      path(plan, dx0, dz0, px, pz, null, P, living, 1);
      if (plague && hStory.flags.boarded) plan.op(dx0 - 2, fy - 2, dz0 - 2, dx0 + 2, fy + 1, dz0 + 2, c => { for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const r = Math.hypot(a, b); if (r > 1.5 && r < 2.6) { const g = c.ground(dx0 + a, dz0 + b); c.set(dx0 + a, g, dz0 + b, B.gravel); } } }, 2);
    }
  }
  // ---- a refuge dug under one house in the war or the plague: rooms, stores, beds, two levels ----
  { const rr = rng.sub(60), hs2 = houses.filter(h => h.cellarInfo); if (hs2.length && rr.chance(living ? 0.15 : 0.4)) { const h = rr.pick(hs2), ci = h.cellarInfo;
    const lv = complex(plan, (ci.x0 + ci.x1) >> 1, (ci.z0 + ci.z1) >> 1, ci.cy - 11, P, story, rr.sub(61), { role: 'refuge', levels: rr.int(1, 2), w: rr.int(22, 32), d: rr.int(20, 30) });
    connectDown(plan, ci.x0, ci.z1 - 2, ci.cy - 1, lv, P, rng, 'refuge', [ci.x1, h.y + 1, ci.z0]); } }
  // ---- lanes on the land (after the plots so paths run up to doors) ----
  for (const L of lanes) for (let k = 0; k + 1 < L.pts.length; k++) path(plan, L.pts[k][0], L.pts[k][1], L.pts[k + 1][0], L.pts[k + 1][1], null, P, living, 1);
  // ---- market stalls round the plaza ----
  if (big || rng.chance(0.7)) {
    const n = size === 'city' ? rng.int(10, 16) : size === 'town' ? rng.int(6, 10) : rng.int(2, 4);
    for (let k = 0, made = 0; k < n * 4 && made < n; k++) {
      const a = rng.f() * 6.283, ring = pr + 3 + (k >= n * 2 ? 4 : 0), sx = Math.round(cx + Math.cos(a) * ring), sz = Math.round(cz + Math.sin(a) * ring);
      const bb = box(sx - 2, y0, sz - 1, sx + 2, y0 + 4, sz + 1);
      if (!occ.test(bb, 1)) continue;
      occ.add(bb, 'stall'); made++;
      const awn = rng.pick(['red_wool', 'yellow_wool', 'blue_wool', 'white_wool', 'green_wool', 'orange_wool'].map(n => B[n]).filter(Boolean));
      const g = gy(sx, sz);
      plan.op(sx - 2, g, sz - 1, sx + 2, g + 4, sz + 1, c => {
        for (const [a2, b2] of [[-2, -1], [2, -1], [-2, 1], [2, 1]]) for (let q = 1; q <= 3; q++) c.set(sx + a2, g + q, sz + b2, P.W.fence);
        for (let a2 = -2; a2 <= 2; a2++) for (let b2 = -1; b2 <= 1; b2++) if (living || H(sx + a2, 4, sz + b2, P.seed) > 0.4 * sev + 0.2) c.set(sx + a2, g + 4, sz + b2, ((a2 + 10) & 1) ? awn : B.white_wool ?? awn);
        for (let a2 = -1; a2 <= 1; a2++) c.set(sx + a2, g + 1, sz, living ? (a2 === 0 ? B.barrel : P.W.slab) : (H(sx + a2, 1, sz, P.seed) < 0.5 ? P.W.slab : 0));
      });
    }
  }
  // ---- fields and a barn at the edge ----
  const nF = rng.int(1, 4);
  for (let k = 0; k < nF; k++) {
    const a = rng.f() * 6.283, d = R * rng.range(0.7, 1.05), fx = Math.round(cx + Math.cos(a) * d), fz = Math.round(cz + Math.sin(a) * d);
    const fw = rng.int(3, 6), fd = rng.int(4, 8);
    const bb = box(fx - fw - 1, y0 - 20, fz - fd - 1, fx + fw + 1, y0 + 20, fz + fd + 1);
    if (!occ.test(bb, 1)) continue;
    occ.add(bb, 'field');
    const crop = rng.pick([['wheat_', 4], ['carrots_', 4], ['potatoes_', 4], ['beetroots_', 4]]);
    plan.op(bb.x0, y0 - 20, bb.z0, bb.x1, y0 + 20, bb.z1, c => c.cols(bb.x0, bb.z0, bb.x1, bb.z1, (x, z) => {
      const g = c.ground(x, z), edge = x === bb.x0 || x === bb.x1 || z === bb.z0 || z === bb.z1;
      for (let q = g + 1; q <= g + 4; q++) c.set(x, q, z, 0);
      if (edge) { c.set(x, g, z, P.W.log); if (living && (x + z) % 4 === 0) c.set(x, g + 1, z, P.W.fence); return; }
      if (x === fx) { c.set(x, g, z, F.blight ? B.dirt : B.water); return; }
      if (living) { c.set(x, g, z, B.farmland); const st = 1 + Math.floor(H(x, 2, z, P.seed) * 3); c.set(x, g + 1, z, B[crop[0] + st] ?? B.wheat_1); }
      else { const tilled = !F.blight && H(x, 3, z, P.seed) < 0.55; c.set(x, g, z, tilled ? B.farmland : B.dirt); const h = H(x, 4, z, P.seed); if (h < 0.12 && tilled) c.set(x, g + 1, z, B[crop[0] + '0'] ?? 0); else if (h < 0.35) c.set(x, g + 1, z, F.blight ? (B.withered_shrub ?? B.dead_bush ?? 0) : (B.tall_grass ?? 0)); }
    }), 1);
    if (k === 0 && rng.chance(0.6)) {
      const spec = houseSpec(rng.sub(700), 'barn', P, story);
      const bx = fx + (fw + 4 + (spec.w >> 1)) * (rng.chance(0.5) ? 1 : -1), bz = fz;
      const half = (Math.max(spec.w, spec.d) >> 1) + 1;
      const b2 = box(bx - half, y0 - 20, bz - half, bx + half, y0 + 30, bz + half);
      if (occ.test(b2, 2)) { occ.add(b2, 'barn'); const hr = rng.sub(701); const s = placeHouse(plan, spec, bx, bz, gy(bx, bz), rng.int(0, 3), { P, D, story, rng: hr, seed: P.seed + 701, ground: surf, work: living ? stationFor('barn', hr) : null, role: 'barn' }); houses.push(s); }
    }
  }
  // ---- the dead: a plague pit beyond the fields; a mass grave after a siege ----
  if (!living && (F.graves || F.pit)) {
    for (let t = 0; t < 6; t++) {
      const a = rng.f() * 6.283, d = R + rng.int(4, 12), px = Math.round(cx + Math.cos(a) * d), pz = Math.round(cz + Math.sin(a) * d);
      const bb = box(px - 4, y0 - 20, pz - 3, px + 4, y0 + 10, pz + 3);
      if (!occ.test(bb, 1)) continue;
      occ.add(bb, 'pit');
      plaguePit(plan, px, pz, P, rng.sub(800), F.pit);
      break;
    }
  }
  // ---- palisade (sometimes) with gaps where the lanes leave ----
  if (rng.chance(group === 'north' || group === 'dark' ? 0.5 : 0.25)) {
    const PR = R + 6;
    plan.op(cx - PR - 1, y0 - 30, cz - PR - 1, cx + PR + 1, y0 + 30, cz + PR + 1, c => {
      for (let k = 0; k < 720; k++) {
        const a = k / 720 * 6.283, x = Math.round(cx + Math.cos(a) * PR), z = Math.round(cz + Math.sin(a) * PR);
        if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
        if (lanes.some(L => { const e = L.pts[L.pts.length - 1]; return Math.hypot(e[0] - x, e[1] - z) < 4 || L.pts.some(([lx, lz]) => Math.abs(lx - x) <= 1 && Math.abs(lz - z) <= 1); })) continue;
        const g = c.ground(x, z), hh = 3 + (H(x, 0, z, P.seed) < 0.3 ? 1 : 0);
        for (let q = 1; q <= hh; q++) if (living || H(x, q, z, P.seed + 2) > sev * 0.5) c.set(x, g + q, z, q === hh ? P.W.fence : P.W.log);
      }
    }, 1);
  }
  // ---- the market square's fountain ----
  if (big) plan.op(cx - 2, y0, cz - 2, cx + 2, y0 + 4, cz + 2, c => {
    for (let a = -2; a <= 2; a++) for (let b2 = -2; b2 <= 2; b2++) { const e = Math.abs(a) === 2 || Math.abs(b2) === 2; c.set(cx + a, y0, cz + b2, P.trim(cx + a, y0, cz + b2)); c.set(cx + a, y0 + 1, cz + b2, e ? P.S.slab : (living || story.flags.flood ? B.water : 0)); }
    for (let q = y0 + 1; q <= y0 + 3; q++) c.set(cx, q, cz, q === y0 + 3 ? (living ? B.water : P.S.slab) : P.S.trim);
  }, 2);
  // ---- docks: piers into the nearest water, a crane, barrels, a warehouse ----
  let dock = null;
  if (big) for (let r = Math.round(R * 0.5); r <= R + 30 && !dock; r += 4) for (let k = 0; k < 24; k++) {
    const a = k / 24 * 6.283, x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r);
    if (T.water(x, z) > T.ground(x, z)) { dock = { x, z, a, wl: T.water(x, z) }; break; }
  }
  if (dock) {
    const n = rng.int(2, 4), ux = Math.cos(dock.a), uz = Math.sin(dock.a), vx = -uz, vz = ux;
    for (let k = 0; k < n; k++) {
      const o = (k - (n - 1) / 2) * 7, sx = Math.round(dock.x + vx * o - ux * 2), sz = Math.round(dock.z + vz * o - uz * 2), L = rng.int(8, 16);
      plan.op(sx - 20, dock.wl - 20, sz - 20, sx + 20, dock.wl + 5, sz + 20, c => {
        for (let t = 0; t <= L; t++) for (let w = -1; w <= 1; w++) {
          const x = Math.round(sx + ux * t + vx * w), z = Math.round(sz + uz * t + vz * w);
          c.set(x, dock.wl + 1, z, P.W.planks); c.set(x, dock.wl + 2, z, 0);
          if (t % 4 === 0 && Math.abs(w) === 1) { for (let q = c.ground(x, z) + 1; q <= dock.wl; q++) c.set(x, q, z, P.W.log); c.set(x, dock.wl + 2, z, P.W.fence); }
        }
        const ex = Math.round(sx + ux * L), ez = Math.round(sz + uz * L);
        if (k === 0) { for (let q = 2; q <= 5; q++) c.set(ex, dock.wl + q, ez, P.W.log); for (let t = 1; t <= 3; t++) c.set(Math.round(ex + ux * t), dock.wl + 5, Math.round(ez + uz * t), P.W.fence); c.set(Math.round(ex + ux * 3), dock.wl + 4, Math.round(ez + uz * 3), P.chain); }
        else c.soft(Math.round(sx + ux * (L - 1) + vx), dock.wl + 2, Math.round(sz + uz * (L - 1) + vz), B.barrel);
      }, 2);
    }
    plan.dock = dock;
  }
  // ---- town walls: a curtain round the town with gatehouses where the main roads leave ----
  if (size === 'city') ringWalls();
  if (size === 'town') {
    const WR = R + 10, Dd = new Decay(P, rng, story);
    const gates = lanes.filter(L => !L.branch).map(L => Math.atan2(L.pts[L.pts.length - 1][1] - cz, L.pts[L.pts.length - 1][0] - cx));
    const sides = [[cx - WR, cz - WR, cx + WR, cz - WR, 3], [cx + WR, cz - WR, cx + WR, cz + WR, 0], [cx - WR, cz + WR, cx + WR, cz + WR, 2], [cx - WR, cz - WR, cx - WR, cz + WR, 1]];
    const wy = y0, wh = size === 'city' ? 9 : 7;
    for (const [ax, az, bx, bz, out] of sides) {
      // a gate on this side if a road leaves through it
      const ang = Math.atan2([0, 0, 1, -1][out], [1, -1, 0, 0][out]); const hasGate = gates.some(g => Math.abs(((g - ang + 9.42) % 6.283) - 3.14) < 0.6);
      const mid = out < 2 ? cz : cx;
      curtain(plan, { ax, az, bx, bz, out, y: wy, h: wh, t: 3, P, D: Dd, string: 4, buttress: 9, slitEvery: 6, gate: hasGate ? [mid - 1, mid + 1] : null, gateH: 4 });
      if (hasGate) for (const sg of [-1, 1]) { const [tx, tz] = out < 2 ? [ax, mid + sg * 4] : [mid + sg * 4, az]; tower(plan, { cx: tx, cz: tz, y: wy, h: wh + 4, r: 3, shape: 'square', roof: P.R.name === 'flat' ? 'flat' : 'pyramid', P, D: Dd, door: [out ^ 1], stairs: true, R: P.R, banner: P.banner(true), seed: P.seed + tx + tz, roofLoss: living ? 0 : 0.4 * sev }); }
    }
    for (const [tx, tz] of [[cx - WR, cz - WR], [cx + WR, cz - WR], [cx - WR, cz + WR], [cx + WR, cz + WR]]) tower(plan, { cx: tx, cz: tz, y: wy, h: wh + 5, r: 3, shape: 'round', roof: P.R.name === 'flat' ? 'flat' : 'cone', P, D: Dd, door: [], stairs: true, R: P.R, seed: P.seed + tx * 3 + tz, roofLoss: living ? 0 : 0.4 * sev });
    site.r = WR + 8;
  }
  // rebuilding: scaffolds against some houses
  if (story.rebuilding) for (const s2 of houses) if (rng.chance(0.35)) plan.op(s2.x0 - 1, s2.y, s2.z0 - 1, s2.x1 + 1, s2.y + 8, s2.z1 + 1, c => { for (let x = s2.x0 - 1; x <= s2.x1 + 1; x += 3) for (let q = s2.y + 1; q <= s2.y + 6; q++) c.soft(x, q, s2.z0 - 1, (q - s2.y) % 3 === 0 ? P.W.slab : P.W.fence); }, 2);
  // ---- overgrowth on dead villages ----
  if (!living && F.overgrow) for (const s of houses) if (rng.chance(0.4)) vines(plan, s.x0 - 1, s.y + (s.fh || 4) - 1, s.z0 + 1, rng.int(2, 3));
  // someone still tends a shrine in the dead village: lit candles, fresh flowers, the stones swept
  if (!living && rng.chance(0.35)) {
    const a = rng.f() * 6.283, sx = Math.round(cx + Math.cos(a) * (pr + 2)), sz = Math.round(cz + Math.sin(a) * (pr + 2));
    if (occ.test(box(sx - 1, y0, sz - 1, sx + 1, y0 + 3, sz + 1))) {
      occ.add(box(sx - 1, y0, sz - 1, sx + 1, y0 + 3, sz + 1), 'shrine');
      const g = gy(sx, sz), fl = [B.red_flower, B.yellow_flower, B.bluebell ?? B.red_flower, B.meadow_daisy ?? B.yellow_flower].filter(Boolean);
      plan.op(sx - 1, g, sz - 1, sx + 1, g + 2, sz + 1, c => {
        for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) { c.set(sx + p, g, sz + q, B.gravel); c.box(sx + p, g + 1, sz + q, sx + p, g + 2, sz + q, 0); }
        c.set(sx, g + 1, sz, P.S.main[0]); c.set(sx, g + 2, sz, B.candle ?? B.torch);
        c.set(sx - 1, g + 1, sz, B.flower_pot ?? fl[0]); c.set(sx + 1, g + 1, sz, fl[Math.floor(H(sx, 1, sz, P.seed) * fl.length)]);
        c.set(sx, g + 1, sz + 1, B.lore_tablet);
      }, 2);
      plan.mark(sx, gy(sx, sz) + 1, sz + 1, { t: 'lore', kind: plan.kind, tended: true });
      plan.scenes = (plan.scenes || []).concat('tended_shrine');
    }
  }
  // lore: one scratched board, maybe
  if (rng.chance(0.5)) { const lx = cx + pr - 1, lz = cz - pr + 2; plan.put(lx, y0 + 1, lz, B.lore_tablet); plan.mark(lx, y0 + 1, lz, { t: 'lore', kind: plan.kind }); }
  plan.houses = houses; plan.occ = occ; plan.palette = P;
  // the town record the villagers' economy reads (README Structures): buildings with role, box, door
  const ROLE = { cottage: 'house', hut: 'house', townhouse: 'house', longhouse: 'house', farmhouse: 'house', homestead: 'house', smithy: 'smithy', chapel: 'temple', tavern: 'inn', inn: 'inn', granary: 'mill', barn: 'barn', shop: 'market stall',
    weaver: 'weaver', tannery: 'tannery', library: 'scriptorium', mason: 'house', butchery: 'bakery', fletcher: 'house', cartographer: 'scriptorium', dock: 'house' };
  const buildings = houses.map(h => ({ role: ROLE[h.trade] || ROLE[h.role] || 'house', box: [h.x0, h.y, h.z0, h.x1, h.y + (h.floors || 1) * (h.fh || 4) + 4, h.z1], door: [h.door, h.doorAt || null] }));
  for (const o of occ.list) if (o.tag === 'field') buildings.push({ role: 'field', box: [o.x0, y0, o.z0, o.x1, y0 + 2, o.z1], door: null });
  for (const o of occ.list) if (o.tag === 'stall') buildings.push({ role: 'market stall', box: [o.x0, o.y0, o.z0, o.x1, o.y1, o.z1], door: null });
  site.town = { size, state: living ? 'thriving' : story.rebuilding ? 'rebuilding' : 'fallen', buildings, centre: [cx, y0, cz] };
  plan.town = site.town;
  return plan;
}

// a filled pit: bone piles, gravel and soul silt under stones, a few plain markers
export function plaguePit(plan, x, z, P, rng, deep = true) {
  const w = rng.int(3, 7), d = rng.int(2, 4), fenceEvery = rng.pick([2, 3, 4, 5]), stones = rng.range(0.08, 0.3), th = rng.f() * Math.PI, ns = rng.int(0, 1 << 30), ca = Math.cos(th), sa = Math.sin(th), R = Math.max(w, d) + 2;
  plan.op(x - R, -64, z - R, x + R, 400, z + R, c => c.cols(x - R, z - R, x + R, z + R, (px, pz) => {
    const u = (px - x) * ca + (pz - z) * sa, v = -(px - x) * sa + (pz - z) * ca;
    const g = c.ground(px, pz), e = (u / (w + 0.5)) ** 2 + (v / (d + 0.5)) ** 2 + (H(px >> 1, 0, pz >> 1, ns) - 0.5) * 0.6;
    if (e > 1.25) return;
    if (e <= 1) {
      for (let q = g - (deep ? 2 : 1); q <= g; q++) c.set(px, q, pz, H(px, q, pz, P.seed) < 0.4 ? (B.ancient_bone_block ?? B.gravel) : H(px, q, pz, P.seed + 1) < 0.5 ? (B.soul_silt ?? B.gravel) : B.gravel);
      if (H(px, 1, pz, P.seed + 2 + x) < stones) c.set(px, g + 1, pz, P.S.rough[0]);
      if (H(px, 2, pz, P.seed + 3) < 0.15) c.set(px, g + 1, pz, B.bone_pile ?? 0);
    } else if (((px + pz) % fenceEvery) === 0) c.set(px, g + 1, pz, P.W.fence);
  }), 1);
}
