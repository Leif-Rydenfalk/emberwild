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
import { planTown } from './town.js';
import { TYPES, CLASS, derive } from './params.js';
import { buildType, marketStall, STALL_GOODS } from './buildings.js';
import { plantGardens } from './garden.js';
import { WORKSTATIONS as WS } from '../gameplay_blocks.js';
import { settleAround } from './settlement.js';
import { SITE_RULES } from '../siterules.js';
import { household, fitHousehold } from './rooms.js';
import { vineyard } from './vineyard.js';
import { WILD_FRUIT_RULE } from '../siterules.js';
import { composeYard, YARD_MIX5 } from './yard.js';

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
  // towns and cities: a 2D plan first (wards, lanes, walls, plots with parametric buildings), then blocks
  if (site.size === 'town' || site.size === 'city') return planTown(site, T, seed);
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
  // ---- lanes: 2-4 winding roads out from the plaza ----
  const nRoads = size === 'hamlet' ? rng.int(2, 3) : rng.int(3, 5), a0 = rng.f() * 6.283, lanes = [];
  for (let k = 0; k < (size === 'city' ? 0 : nRoads); k++) {
    let a = a0 + k * 6.283 / nRoads + rng.range(-0.4, 0.4), x = cx + Math.cos(a) * pr, z = cz + Math.sin(a) * pr;
    const pts = [[Math.round(x), Math.round(z)]], len = R - pr + rng.int(0, 8);
    for (let s = 0; s < len; s += 3) { a += rng.range(-0.25, 0.25); x += Math.cos(a) * 3; z += Math.sin(a) * 3; pts.push([Math.round(x), Math.round(z)]); }
    // side streets off the main roads in towns and cities
    // (cities get the street grid instead)
    if (size === 'town' && pts.length > 8) for (let b = 3; b < pts.length - 3; b += rng.int(5, 7)) { let sa = a + rng.pick([-1.5, 1.5]), sx = pts[b][0], sz = pts[b][1]; const sp = [pts[b].slice()]; for (let t = 0; t < R * (size === 'city' ? 0.7 : 0.45); t += 3) { sa += rng.range(-0.15, 0.15); sx += Math.cos(sa) * 3; sz += Math.sin(sa) * 3; if (Math.hypot(sx - cx, sz - cz) > R) break; sp.push([Math.round(sx), Math.round(sz)]); } if (sp.length > 3) lanes.push({ pts: sp, a: sa, branch: true }); }
    lanes.push({ pts, a });
    // a branch lane sometimes
    if (rng.chance(0.65) && pts.length > 6) { const m = pts[Math.floor(pts.length / 2)]; let b = a + rng.pick([-1.3, 1.3]), bx = m[0], bz = m[1]; const bp = [m.slice()]; for (let s = 0; s < len * 0.5; s += 3) { b += rng.range(-0.2, 0.2); bx += Math.cos(b) * 3; bz += Math.sin(b) * 3; bp.push([Math.round(bx), Math.round(bz)]); } lanes.push({ pts: bp, a: b, branch: true }); }
  }
  // a slot along a river: the main lane follows the bank, a few paces up from the water
  if (site.river && site.river.length >= 2) {
    const [[ax, az], [bx, bz]] = site.river, L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L, nz = (bx - ax) / L;
    const sd = Math.sign((cx - ax) * nx + (cz - az) * nz) || 1, pts = [];
    for (let t = 0; t <= L; t += 3) { const x = Math.round(ax + (bx - ax) * t / L + nx * sd * 7), z = Math.round(az + (bz - az) * t / L + nz * sd * 7); if (Math.hypot(x - cx, z - cz) <= R + 10) pts.push([x, z]); }
    if (pts.length > 3) lanes.unshift({ pts, a: Math.atan2(bz - az, bx - ax), river: true });
  }
  // reserve lane cells so plots keep off the street
  for (const L of lanes) for (const [x, z] of L.pts) occ.add(box(x - 1, y0 - 20, z - 1, x + 1, y0 + 30, z + 1), 'lane');
  // ---- the market round the plaza: every village has one (Leif: markets are central), stalls by trade ----
  {
    const n = size === 'hamlet' ? rng.int(2, 3) : rng.int(4, 7), goods = Object.keys(STALL_GOODS);
    for (let k = 0, made = 0; k < n * 4 && made < n; k++) {
      const a = rng.f() * 6.283, ring = pr + 3 + Math.floor(k / n) * 2, sx = Math.round(cx + Math.cos(a) * ring), sz = Math.round(cz + Math.sin(a) * ring);
      const bb = box(sx - 2, y0, sz - 1, sx + 2, y0 + 4, sz + 1);
      if (!occ.test(bb, 1)) continue;
      made++;
      const awn = rng.pick(['red_wool', 'yellow_wool', 'blue_wool', 'white_wool', 'green_wool', 'orange_wool'].map(n2 => B[n2]).filter(Boolean)), kind = rng.pick(goods);
      occ.add(Object.assign(bb, { kind }), 'stall');
      marketStall(plan, sx, sz, gy(sx, sz), true, kind, P, living, awn, P.seed + k);
    }
  }
  // ---- buildings along the lanes ----
  const roles = [];
  const vWealth = (() => { const wr = new Rand(site.id, 7209, seed), C = CLASS[size] || CLASS.village; return wr.range(C.wealth[0], C.wealth[1]) + (living ? 0.1 : 0) * 0; })();
  const nB = site.size ? { hamlet: rng.int(5, 10), village: rng.int(15, 30), town: rng.int(40, 70), city: rng.int(90, 140) }[size] : Math.round((R / 40) * rng.int(7, 14));
  roles.push('smithy'); if (size !== 'hamlet') roles.push('windmill', 'bakery'); if (rng.chance(0.8)) roles.push('chapel'); if (rng.chance(0.6)) roles.push('tavern'); if (rng.chance(0.6)) roles.push('granary');
  // the rest from the village's own mix of building types (each built by its type's grammar, params.js / buildings.js)
  const MIX = size === 'hamlet' ? { cottage: 5, hut: 4, longhouse: 1.5, farmhouse: 2.5, garden: 0.8, well: 0.4, barn: 0.8, windmill: 0.4, granary: 0.4 }
    : { villa: vWealth > 0.55 ? 1 : 0.3, cottage: 5, hut: 3, jettied_cottage: 1, townhouse: 1, longhouse: 1.5, farmhouse: 2, shop: 1.2, bakery: 0.7, carpenter: 0.6, weaver: 0.5, potter: 0.5, herbalist: 0.5, cooper: 0.4, butcher: 0.4, tannery: 0.4, well: 0.5, garden: 0.8, ruin: 0.5, barn: 0.8, stable: 0.4, windmill: 0.8, granary: 0.5, orchard: 0.5 };
  for (let k = roles.length; k < nB; k++) roles.push(rng.wpick(MIX));
  rng.shuffle(roles);
  const trades = rng.shuffle(['butchery', 'tannery', 'mason', 'weaver', 'fletcher', 'cartographer', 'library', 'dock', 'farmhouse']);
  const houses = [];
  const plague = !living && (F.boarded || F.greyRing), burnt = !living && F.burn;
  // districts (towns and cities): the market round the square, craftsmen in one quarter, the temple
  // quarter, homes, and (cities) the poor quarter at the edge; the docks go by the water (below)
  const dA = rng.f() * 6.283, temple = { done: false };
  const districtRole = (x, z) => {
    const d = Math.hypot(x - cx, z - cz) / R, sec = Math.floor((((Math.atan2(z - cz, x - cx) - dA) % 6.283 + 6.283) % 6.283) / 1.5708);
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
      const role = big ? districtRole(px, pz) : roles[0];
      const type = role === 'shop' ? 'workshop_house' : TYPES[role] ? role : 'cottage';
      const spec = role === 'chapel' ? null : derive(type, { cls: size === 'hamlet' ? 'hamlet' : 'village', wealth: vWealth, ward: 'green', wardWealth: 0, core: Math.hypot(px - cx, pz - cz) < R * 0.4, group, edge: Math.min(1, Math.hypot(px - cx, pz - cz) / R) }, rng.sub(100 + houses.length));
      if (spec) { spec.yd = Math.min(spec.yd, 3); if (!spec.yd) spec.yard = []; }
      // (siteRules 5) a home is big enough to live in: a bed, a fire, a table and the walk between them (7 x 7 at least)
      if (spec && SITE_RULES.v >= 5 && DWELL.test(type)) { spec.w = Math.max(spec.w, 7); spec.d = Math.max(spec.d, 7); spec.fh = Math.max(spec.fh || 4, 4); }
      const depth = spec ? Math.max(spec.w, spec.d + spec.yd) : 16;
      const off = (depth >> 1) + 4 + rng.int(0, 2);
      const hx = Math.round(px + nx * off), hz = Math.round(pz + nz * off);
      if (Math.hypot(hx - cx, hz - cz) > R + 4) continue;
      // door faces the lane
      const door = Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? 1 : 0) : (nz > 0 ? 3 : 2);
      const half = (depth >> 1) + 1;
      const bb = box(hx - half, y0 - 20, hz - half, hx + half, y0 + 30, hz + half);
      if (!occ.test(bb, 1)) { if (roles.length > 1) roles.push(roles.shift()); continue; }   // too big here: try the next building
      { let wetPlot = false; for (let xx = hx - half; xx <= hx + half && !wetPlot; xx += 2) for (let zz = hz - half; zz <= hz + half; zz += 2) { const w = T.water(xx, zz); if (w >= 0 && w > T.ground(xx, zz)) { wetPlot = true; break; } }
        if (wetPlot) { if (roles.length > 1) roles.push(roles.shift()); continue; } }   // nature first: no house on a river or lake
      // floor follows the land at the plot: median of five samples
      const hs = [gy(hx, hz), gy(hx - half, hz - half), gy(hx + half, hz - half), gy(hx - half, hz + half), gy(hx + half, hz + half)].sort((a, b) => a - b);
      const fy = hs[2];
      const ob = occ.add(bb, role);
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
      const HD = new Decay(HP, hr, hStory);
      const trade = role === 'smithy' ? 'smithy' : role === 'tavern' ? 'tavern' : role === 'granary' ? 'granary' : (trades.length && hr.chance(0.6) ? trades.shift() : role);
      const wRoll = hr.f(), wPick = stationFor(trade, hr);   // drawn whatever the state (a restored village keeps its layout)
      const ctx = { P: HP, D: HD, story: hStory, rng: hr, seed: HP.seed, ground: surf, work: living || wRoll < 0.3 ? wPick : null, role };
      let s;
      if (role === 'chapel') s = chapel(plan, hx, hz, fy, door, ctx);
      else {
        // the building at the front of its plot (long side along the lane), the yard behind
        const [ddx, ddz] = DIRS[door], fw = door < 2 ? spec.w : spec.w, bd = spec.d, ex = door < 2 ? bd : fw, ez = door < 2 ? fw : bd;
        const bx0 = hx - (ex >> 1) + (ddx ? Math.round(ddx * spec.yd / 2) : 0), bz0 = hz - (ez >> 1) + (ddz ? Math.round(ddz * spec.yd / 2) : 0);
        const b = [bx0, bz0, bx0 + ex - 1, bz0 + ez - 1];
        const plot = { b, door, x0: Math.min(b[0], ddx < 0 ? b[2] + 1 : b[0] - (ddx > 0 ? spec.yd : 0)), x1: Math.max(b[2], ddx < 0 ? b[2] + spec.yd : b[2]), z0: Math.min(b[1], ddz > 0 ? b[1] - spec.yd : b[1]), z1: Math.max(b[3], ddz < 0 ? b[3] + spec.yd : b[3]) };
        // (siteRules 5) a dwelling's rooms come from who lives there: a household of its own stream, fitted to the plot
        if (SITE_RULES.v >= 5 && DWELL.test(type) && (spec.mass === 'block' || spec.mass === 'L')) fitHousehold(spec, household(new Rand(site.id, 7311 + houses.length, seed), { role: type, trade: TRADE5[trade] ?? TRADE5[type], wealth: spec.wealth }), spec.floors || 1);
        s = buildType(plan, plot, spec, { P, biome, story: hStory, rng: hr, seed: HP.seed, surf, y: fy, T, work: ctx.work });
        s.type = type;
      }
      s.trade = trade; s.role = role;
      houses.push(s);
      // path from the door to the lane
      const [ddx, ddz] = DIRS[door];
      const dx0 = ddx ? (ddx > 0 ? s.x1 + 1 : s.x0 - 1) : (s.x0 + s.x1) >> 1, dz0 = ddz ? (ddz > 0 ? s.z1 + 1 : s.z0 - 1) : (s.z0 + s.z1) >> 1;
      path(plan, dx0, dz0, px, pz, null, P, living, 1);
      s.occBox = ob; s.doorPath = [dx0, dz0, px, pz];
      if (plague && hStory.flags.boarded) plan.op(dx0 - 2, fy - 2, dz0 - 2, dx0 + 2, fy + 1, dz0 + 2, c => { for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const r = Math.hypot(a, b); if (r > 1.5 && r < 2.6) { const g = c.ground(dx0 + a, dz0 + b); c.set(dx0 + a, g, dz0 + b, B.gravel); } } }, 2);
    }
  }
  // ---- a refuge dug under one house in the war or the plague: rooms, stores, beds, two levels ----
  { const rr = rng.sub(60), hs2 = houses.filter(h => h.cellarInfo); if (hs2.length && rr.chance(living ? 0.15 : 0.4)) { const h = rr.pick(hs2), ci = h.cellarInfo;
    const lv = complex(plan, (ci.x0 + ci.x1) >> 1, (ci.z0 + ci.z1) >> 1, ci.cy - 11, P, story, rr.sub(61), { role: 'refuge', levels: rr.int(1, 2), w: rr.int(22, 32), d: rr.int(20, 30) });
    connectDown(plan, ci.x0, ci.z1 - 2, ci.cy - 1, lv, P, rng, 'refuge', [ci.x1, h.y + 1, ci.z0]); } }
  // ---- lanes on the land (after the plots so paths run up to doors) ----
  for (const L of lanes) for (let k = 0; k + 1 < L.pts.length; k++) path(plan, L.pts[k][0], L.pts[k][1], L.pts[k + 1][0], L.pts[k + 1][1], null, P, living, 1);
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
      if (c.wet(x, z)) return;   // nature first: no field over a river or lake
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
  // ---- (siteRules 5) each dwelling's own yard between the plots: a kitchen garden, the woodpile, the privy, joined by paths to
  // its door or the lane; the village meets the rest (the plaza well for water, the fields for food) ----
  if (SITE_RULES.v >= 5) villageYards(plan, houses, lanes, occ, { site, seed, surf, cx, cz, R, fields: occ.list.some(o => o.tag === 'field') });
  // ---- an old vineyard at the edge of some villages (its own stream: nothing else moves) ----
  if (SITE_RULES.v >= WILD_FRUIT_RULE) {
    const vr = new Rand(site.id, 7511, seed);
    if (vr.chance(0.4)) for (let k = 0; k < 8; k++) {
      const a = vr.f() * 6.283, d = R * vr.range(0.85, 1.15), along = vr.chance(0.5), rows = vr.int(3, 4), len = vr.int(6, 9);
      const x0 = Math.round(cx + Math.cos(a) * d), z0 = Math.round(cz + Math.sin(a) * d), x1 = x0 + (along ? len : rows * 2) - 1, z1 = z0 + (along ? rows * 2 : len) - 1;
      const bb = box(x0, y0 - 20, z0, x1, y0 + 20, z1);
      if (!occ.test(bb, 1)) continue;
      occ.add(bb, 'vineyard');
      vineyard(plan, { x0, z0, rows, len, along, living, seed: P.seed });
      break;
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
    const a0 = rng.f() * 6.283; let sx = 0, sz = 0, ok = false;
    for (let k = 0; k < 12 && !ok; k++) { const a = a0 + k * 0.52, d = pr + 2 + (k >> 2) * 3; sx = Math.round(cx + Math.cos(a) * d); sz = Math.round(cz + Math.sin(a) * d); ok = occ.test(box(sx - 1, y0, sz - 1, sx + 1, y0 + 3, sz + 1)); }   // a free corner by the square
    if (ok) {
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
  plantGardens(plan, houses.filter(h => h.floors !== undefined), P, living, P.seed);
  // a living village keeps its bellward (the classic golem) by the bell: it spawns once, with the chunk
  if (living) plan.mark(cx + 1, y0 + 1, cz + 1, { t: 'spawn', mob: 'guard', n: 1, home: true });
  plan.houses = houses; plan.occ = occ; plan.palette = P;
  // the town record the villagers' economy reads (README Structures): buildings with role, box, door
  const ROLE = { villa: 'house', cottage: 'house', hut: 'house', townhouse: 'house', longhouse: 'house', farmhouse: 'house', homestead: 'house', smithy: 'smithy', chapel: 'temple', tavern: 'inn', inn: 'inn', granary: 'mill', barn: 'barn', shop: 'market stall',
    weaver: 'weaver', tannery: 'tannery', library: 'scriptorium', mason: 'house', butchery: 'bakery', fletcher: 'house', cartographer: 'scriptorium', dock: 'house' };
  const buildings = houses.map(h => ({ role: ROLE[h.trade] || ROLE[h.role] || TYPES[h.type]?.role || 'house', box: [h.x0, h.y, h.z0, h.x1, h.y + (h.floors || 1) * (h.fh || 4) + 4, h.z1], door: [h.door, h.doorAt || null] }));
  for (const o of occ.list) if (o.tag === 'field') buildings.push({ role: 'field', box: [o.x0, y0, o.z0, o.x1, y0 + 2, o.z1], door: null });
  for (const o of occ.list) if (o.tag === 'stall') buildings.push({ role: 'market stall' + (o.kind ? ' ' + o.kind : ''), goods: o.kind, box: [o.x0, o.y0, o.z0, o.x1, o.y1, o.z1], door: null });
  site.town = { size, state: living ? 'thriving' : story.rebuilding ? 'rebuilding' : 'fallen', buildings, centre: [cx, y0, cz] };
  plan.town = site.town;
  // the edge of the village (settlement.js): farms with animals, pens, a coop, a stable with horses and a wagon, a mine, a park
  // with a statue or fountain, flower beds, lamps, a graveyard, lanes to the plaza; every village its own style
  { const outer = (site.foot ?? R + 30) - 3, inner = R + 4; if (outer - inner >= 9) { try { settleAround(plan, site, T, seed, { P, story, cls: 'village', inner, outer, living, gateDir: lanes.length ? (() => { const e = lanes[0].pts[lanes[0].pts.length - 1]; return Math.abs(e[0] - cx) > Math.abs(e[1] - cz) ? (e[0] > cx ? 0 : 1) : (e[1] > cz ? 2 : 3); })() : 0, gate: lanes.length ? lanes[0].pts[lanes[0].pts.length - 1].slice() : [cx + pr + 2, cz], occ, surf, budget: size === 'hamlet' ? 0.6 : 1, wall: false }); } catch (e) { plan.settlementError = String(e && e.message || e); } } }
  return plan;
}

// a filled pit: bone piles, gravel and soul silt under stones, a few plain markers
// (siteRules 5) the dwellings that get rooms with a purpose, and the trade each village trade means
const DWELL = /^(hut|cottage|jettied_cottage|longhouse|townhouse|merchant_house|workshop_house|bakery|butcher|fletcher|tannery|dyer|weaver|carpenter|cooper|potter|apothecary|herbalist|villa|farmhouse|cartographer|fishmonger)$/;
const TRADE5 = { butchery: 'butcher', butcher: 'butcher', tannery: 'tanner', mason: 'mason', weaver: 'weaver', fletcher: 'fletcher', cartographer: 'cartographer', farmhouse: 'farmer', longhouse: 'farmer', bakery: 'baker', carpenter: 'carpenter', potter: 'potter', herbalist: 'herbalist', dyer: 'weaver', cooper: 'carpenter', workshop_house: 'carpenter' };
// the cells a village path() lays from (x0, z0) to (x1, z1) (castle.js path: the line and a cell beside it)
function pathCells(x0, z0, x1, z1, out) { const n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0), 1); for (let k = 0; k <= n; k++) { const x = Math.round(x0 + (x1 - x0) * k / n), z = Math.round(z0 + (z1 - z0) * k / n); out.push([x, z], [x + 1, z], [x, z + 1]); } return out; }
function villageYards(plan, houses, lanes, occ, o) {
  const ways = [];
  for (const L of lanes) for (let k = 0; k + 1 < L.pts.length; k++) pathCells(L.pts[k][0], L.pts[k][1], L.pts[k + 1][0], L.pts[k + 1][1], ways);
  for (const h of houses) if (h.doorPath) pathCells(...h.doorPath, ways);
  const WK = (x, z) => (x + 32768) * 65536 + (z + 32768), wayKeys = new Set(ways.map(([x, z]) => WK(x, z))), wayY = new Map();   // (another yard's path: the height it was laid at)
  houses.forEach((h, i) => {
    const hs = h.hs; if (!hs || !hs.household || !hs.entrance) return;
    const story = hs.story || {}, flags = story.flags || {};
    const prep = y => {
      // other plots, the plaza, the stalls, the fields, the other yards: not for this yard's parts (its paths may cross the lanes)
      const X1 = y.X0 + y.N - 1, Z1 = y.Z0 + y.N - 1;
      for (const b of occ.list) { if (b === h.occBox || b.x1 < y.X0 || b.x0 > X1 || b.z1 < y.Z0 || b.z0 > Z1) continue; y.each(Math.max(b.x0, y.X0), Math.max(b.z0, y.Z0), Math.min(b.x1, X1), Math.min(b.z1, Z1), (x, z, k) => { if (y.own[k] === -1 || y.own[k] === -5) y.own[k] = -2; }); }
      // every house's way up to its door (houses.js approach: stairs where the land rises) and its front step
      for (const o2 of houses) { const e = o2.hs?.entrance; if (!e || o2 === h) continue; for (const [x, z] of e.corridor.concat([[e.x, e.z]])) y.each(x - 1, z - 1, x + 1, z + 1, (xx, zz, k) => { if (y.own[k] === -1 || y.own[k] === -5) y.own[k] = -2; }); }
      // the house's own plot beyond its walls (its workyard, buildings.js yard)
      if (h.plot && (h.params?.yard || []).length) y.each(h.plot.x0, h.plot.z0, h.plot.x1, h.plot.z1, (x, z, k) => { if (y.own[k] === -1) y.own[k] = -2; });
      // inside the village's ring (a palisade stands at R + 6)
      y.each(y.X0, y.Z0, y.X0 + y.N - 1, y.Z0 + y.N - 1, (x, z, k) => { if (Math.hypot(x - o.cx, z - o.cz) > o.R + 3 && y.own[k] === -1) y.own[k] = -2; });
      // the lanes and the paths to the doors: walked on and joined, never built over (nor laid again)
      y.each(y.X0, y.Z0, y.X0 + y.N - 1, y.Z0 + y.N - 1, (x, z, k) => { if (wayKeys.has(WK(x, z)) && !y.wet[k]) { y.path[k] = 1; y.ext[k] = 1; const wy = wayY.get(WK(x, z)); if (wy !== undefined) y.Y[k] = wy; if (y.own[k] === -1) y.own[k] = -2; } });
    };
    const needs = ['heat', 'waste'].concat(o.fields ? [] : ['grow']);
    const yard = composeYard(plan, { house: hs, cx: (hs.x0 + hs.x1) >> 1, cz: (hs.z0 + hs.z1) >> 1, R: 14, P: hs.P, D: hs.D, story, rng: new Rand(o.site.id, 7401 + i, o.seed), surf: o.surf, living: !!story.living, burned: !!flags.burn, seed: hs.P.seed, needs, met: ['water'].concat(o.fields ? ['grow'] : []), noLane: true, prep, village: true, tries: 12 }, YARD_MIX5.village);
    // the next yards keep off this one's parts and join its paths
    for (const m of yard.mods) occ.add(box(m.x0 - 1, hs.y - 20, m.z0 - 1, m.x1 + 1, hs.y + 20, m.z1 + 1), 'yard');
    for (const cells of yard.paths) for (const k of cells) { const key = WK(yard.X0 + ((k / yard.N) | 0), yard.Z0 + k % yard.N); if (!wayKeys.has(key)) { wayKeys.add(key); wayY.set(key, yard.Y[k]); } }
    h.yard = yard; (plan.villageYards || (plan.villageYards = [])).push(yard);
  });
}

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
