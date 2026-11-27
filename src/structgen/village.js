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
import { levelSite, surfaceFor, vines } from './arch.js';
import { houseSpec, placeHouse, chapel } from './houses.js';
import { well, path } from './castle.js';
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
  const living = !!site.living;
  const story = plan.story = storyFor(living ? 'settlement' : 'village_ruin', rng.sub(1), { biome, living, ruined: !living });
  const P = makePalette(rng.sub(2), biome, story, {});
  const D = new Decay(P, rng, story), sev = story.severity, F = story.flags;
  const occ = new Occ(8), surf = surfaceFor(group);
  const cx = site.x, cz = site.z, R = site.r || 40, y0 = site.y ?? T.ground(cx, cz);
  const gy = (x, z) => T.ground(x, z);
  // ---- plaza ----
  const pr = rng.int(4, 7);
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
  if (living) { plan.put(cx, y0 + 1, cz, B.hearth_bell ?? B.dusk_bell); plan.put(cx, y0, cz, P.S.trim); }
  else if (F.brokenBell || rng.chance(0.4)) { plan.put(cx, y0 + 1, cz, B.dusk_bell); plan.put(cx + 1, y0 + 1, cz, P.W.log); }
  well(plan, wellAt[0], wellAt[1], y0, P, story);
  if (rng.chance(living ? 0.25 : 0.5)) cistern(plan, wellAt[0], wellAt[1], y0, P, story, rng.sub(31));
  for (const [a, b] of [[-pr + 1, -pr + 1], [pr - 1, pr - 1]]) if (living || rng.chance(0.4)) { plan.put(cx + a, y0 + 1, cz + b, P.W.fence); plan.put(cx + a, y0 + 2, cz + b, living ? P.lantern : P.W.fence); }
  // ---- lanes: 2-4 winding roads out from the plaza ----
  const nRoads = rng.int(2, 4), a0 = rng.f() * 6.283, lanes = [];
  for (let k = 0; k < nRoads; k++) {
    let a = a0 + k * 6.283 / nRoads + rng.range(-0.4, 0.4), x = cx + Math.cos(a) * pr, z = cz + Math.sin(a) * pr;
    const pts = [[Math.round(x), Math.round(z)]], len = R - pr + rng.int(0, 8);
    for (let s = 0; s < len; s += 3) { a += rng.range(-0.25, 0.25); x += Math.cos(a) * 3; z += Math.sin(a) * 3; pts.push([Math.round(x), Math.round(z)]); }
    lanes.push({ pts, a });
    // a branch lane sometimes
    if (rng.chance(0.4) && pts.length > 6) { const m = pts[Math.floor(pts.length / 2)]; let b = a + rng.pick([-1.3, 1.3]), bx = m[0], bz = m[1]; const bp = [m.slice()]; for (let s = 0; s < len * 0.5; s += 3) { b += rng.range(-0.2, 0.2); bx += Math.cos(b) * 3; bz += Math.sin(b) * 3; bp.push([Math.round(bx), Math.round(bz)]); } lanes.push({ pts: bp, a: b, branch: true }); }
  }
  // reserve lane cells so plots keep off the street
  for (const L of lanes) for (const [x, z] of L.pts) occ.add(box(x - 1, y0 - 20, z - 1, x + 1, y0 + 30, z + 1), 'lane');
  // ---- buildings along the lanes ----
  const roles = [];
  const nB = Math.round((R / 40) * rng.int(7, 14));
  roles.push('smithy'); if (rng.chance(0.8)) roles.push('chapel'); if (rng.chance(0.6)) roles.push('tavern'); if (rng.chance(0.6)) roles.push('granary');
  for (let k = roles.length; k < nB; k++) roles.push(rng.wpick({ cottage: 5, hut: 3, townhouse: 2, longhouse: 1.5, farmhouse: 2, shop: 1.5 }));
  rng.shuffle(roles);
  const trades = rng.shuffle(['butchery', 'tannery', 'mason', 'weaver', 'fletcher', 'cartographer', 'library', 'dock', 'farmhouse']);
  const houses = [];
  const plague = !living && (F.boarded || F.greyRing), burnt = !living && F.burn;
  for (const L of lanes) {
    for (let i = 2, tries = 0; i < L.pts.length - 1 && roles.length; tries++, i += (tries & 1) ? 0 : rng.int(1, 2)) {
      const [px, pz] = L.pts[i], [qx, qz] = L.pts[Math.min(L.pts.length - 1, i + 1)];
      const tx = qx - px, tz = qz - pz, side = (tries & 1) ? -1 : 1;
      // perpendicular to the lane
      let nx = -tz * side, nz = tx * side; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      const role = roles[0];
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
      if (!living) {
        hStory.severity = Math.min(1, sev * hr.range(0.5, 1.3));
        hStory.flags = Object.assign({}, F, { burn: burnt && hr.chance(0.6) ? 1 : 0, boarded: plague && hr.chance(0.55) });
        hStory.age = hStory.severity > 0.7 ? 'ruined' : 'weathered';
      }
      // a dormant village being rebuilt by its folk (src/villagers/revive.js): the same house, as it stood before the
      // fate (all draws above are made first, so the layout is the ruin's own)
      if (site.restore) Object.assign(hStory, { living: true, severity: 0, age: 'pristine', flags: {} });
      const HP = makePalette(hr.sub(1), biome, hStory, { stone: P.stoneK, wood: hr.chance(0.85) ? P.woodK : undefined, roof: hr.chance(0.7) ? P.roofK : undefined });
      const HD = new Decay(HP, hr, hStory);
      const trade = role === 'smithy' ? 'smithy' : role === 'tavern' ? 'tavern' : role === 'granary' ? 'granary' : (trades.length && hr.chance(0.6) ? trades.shift() : role);
      const ctx = { P: HP, D: HD, story: hStory, rng: hr, seed: HP.seed, ground: surf, work: living ? stationFor(trade, hr) : (hr.chance(0.3) ? stationFor(trade, hr) : null), role };
      let s;
      if (role === 'chapel') s = chapel(plan, hx, hz, fy, door, ctx);
      else s = placeHouse(plan, spec, hx, hz, fy, door, ctx);
      houses.push(s);
      // path from the door to the lane
      const [ddx, ddz] = DIRS[door];
      const dx0 = ddx ? (ddx > 0 ? s.x1 + 1 : s.x0 - 1) : (s.x0 + s.x1) >> 1, dz0 = ddz ? (ddz > 0 ? s.z1 + 1 : s.z0 - 1) : (s.z0 + s.z1) >> 1;
      path(plan, dx0, dz0, px, pz, null, P, living, 1);
      if (plague && hStory.flags.boarded) plan.op(dx0 - 2, fy - 2, dz0 - 2, dx0 + 2, fy + 1, dz0 + 2, c => { for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const r = Math.hypot(a, b); if (r > 1.5 && r < 2.6) { const g = c.ground(dx0 + a, dz0 + b); c.set(dx0 + a, g, dz0 + b, B.gravel); } } }, 2);
    }
  }
  // ---- a refuge dug under one house in the war or the plague: rooms, stores, beds, two levels ----
  { const hs2 = houses.filter(h => h.cellarInfo); if (hs2.length && rng.chance(living ? 0.15 : 0.4)) { const h = rng.pick(hs2), ci = h.cellarInfo;
    const lv = complex(plan, (ci.x0 + ci.x1) >> 1, (ci.z0 + ci.z1) >> 1, ci.cy - 11, P, story, rng.sub(61), { role: 'refuge', levels: rng.int(1, 2), w: rng.int(22, 32), d: rng.int(20, 30) });
    connectDown(plan, ci.x0, ci.z1 - 2, ci.cy - 1, lv, P, rng, 'refuge', [ci.x1, h.y + 1, ci.z0]); } }
  // ---- lanes on the land (after the plots so paths run up to doors) ----
  for (const L of lanes) for (let k = 0; k + 1 < L.pts.length; k++) path(plan, L.pts[k][0], L.pts[k][1], L.pts[k + 1][0], L.pts[k + 1][1], null, P, living, 1);
  // ---- market stalls round the plaza ----
  if (rng.chance(0.7)) {
    const n = rng.int(2, 4);
    for (let k = 0; k < n; k++) {
      const a = rng.f() * 6.283, sx = Math.round(cx + Math.cos(a) * (pr + 3)), sz = Math.round(cz + Math.sin(a) * (pr + 3));
      const bb = box(sx - 2, y0, sz - 1, sx + 2, y0 + 4, sz + 1);
      if (!occ.test(bb, 1)) continue;
      occ.add(bb, 'stall');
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
  // ---- overgrowth on dead villages ----
  if (!living && F.overgrow) for (const s of houses) if (rng.chance(0.4)) vines(plan, s.x0 - 1, s.y + (s.fh || 4) - 1, s.z0 + 1, rng.int(2, 3));
  // lore: one scratched board, maybe
  if (rng.chance(0.5)) { const lx = cx + pr - 1, lz = cz - pr + 2; plan.put(lx, y0 + 1, lz, B.lore_tablet); plan.mark(lx, y0 + 1, lz, { t: 'lore', kind: plan.kind }); }
  plan.houses = houses; plan.occ = occ; plan.palette = P;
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
