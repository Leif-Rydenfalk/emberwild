// Small places with a story: a lone homestead (hut, croft or farmstead with field, pen and woodpile), a
// burned farmstead, a battlefield, a siege camp, a plague pit. Each is drawn from wide ranges and its
// story, so even two battlefields differ in size, graves, wreckage and banners.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, Occ, DIRS, H, box } from './core.js';
import { makePalette, Decay, biomeGroup } from './palette.js';
import { storyFor } from './story.js';
import { chestFor } from './below.js';
import { surfaceFor } from './arch.js';
import { houseSpec, placeHouse } from './houses.js';
import { well } from './castle.js';
import { plaguePit, stationFor } from './village.js';
import { wagon } from './economy.js';
import { makeStyle } from './style.js';
import { SITE_RULES } from '../siterules.js';
import { composeYard, YARD_MIX, YARD_MIX5, YARD_R } from './yard.js';
import { household, composeHouse } from './rooms.js';

export function planHomestead(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7601, seed);
  const biome = T.biome(site.x, site.z), group = biomeGroup(biome);
  const burned = site.kind === 'burned_farmstead';
  const story = plan.story = storyFor(burned ? 'burned_farmstead' : 'homestead', rng.sub(1), { biome, living: !!site.living, ruined: !site.living, fate: burned ? 'fire' : undefined });
  // a vacant home: whole, quiet, ready for someone (a bed, a hearth, a chest, a bench, a garden, a fence)
  if (site.vacant) { story.living = false; story.state = 'abandoned'; story.fate = 'abandoned'; story.severity = 0.05; story.age = 'pristine'; story.flags = { overgrow: 0 }; story.vacant = true; }
  if (burned) { story.fate = 'fire'; story.flags.burn = 1; story.flags.roofLoss = 1; story.flags.ashField = true; story.severity = Math.max(story.severity, 0.8); story.age = 'ruined'; story.living = false; }
  const P = makePalette(rng.sub(2), biome, story, {});
  const D = new Decay(P, rng, story), F = story.flags, living = story.living, surf = surfaceFor(group);
  const occ = new Occ(8), cx = site.x, cz = site.z;
  const role = site.starter ? 'farmhouse' : site.vacant ? rng.wpick({ cottage: 3, farmhouse: 2, townhouse: 1 }) : rng.wpick({ hut: 2.5, cottage: 3, farmhouse: 2.5, longhouse: 1.5, villa: 0.8 });
  if (site.vacant) plan.forceTeach = ['cold_kiln', 'workbench'];
  // a starter farmstead (near spawn) always shows the basics: a cold kiln with ore, a workbench, the plot
  if (site.starter) plan.forceTeach = ['cold_kiln', 'workbench'];
  const spec = houseSpec(rng.sub(3), role, P, story);
  // worlds since siteRules 5: the house is composed round its household, a room for each need (rooms.js)
  if (SITE_RULES.v >= 5) composeHouse(spec, household(rng.sub(31), { role, farm: true, trade: 'farmer' }), rng.sub(32));
  // the door faces the side whose land lies nearest the floor (Leif 2026-12-01: "how do they evne get up"), the draw breaks ties
  const door0 = rng.int(0, 3), hw0 = Math.max(spec.w, spec.d) >> 1, gy0 = T.ground(cx, cz);
  const door = [0, 1, 2, 3].map(d => { const [dx, dz] = DIRS[d]; let e = 0; for (let k = 3; k <= 7; k += 2) e += Math.abs(T.ground(cx + dx * (hw0 + k), cz + dz * (hw0 + k)) - gy0); return [e + (d === door0 ? -0.5 : 0), d]; }).sort((a, b) => a[0] - b[0])[0][1];
  const hr = rng.sub(4);
  const s = placeHouse(plan, spec, cx, cz, T.ground(cx, cz), door, { P, D, story, rng: hr, seed: P.seed, ground: surf, work: living ? stationFor(role === 'farmhouse' ? 'farmhouse' : 'any', hr) : null, role: 'homestead' });
  occ.add(box(s.x0 - 3, s.y, s.z0 - 3, s.x1 + 3, s.y + 20, s.z1 + 3), 'house');
  site.r = Math.max(s.x1 - s.x0, s.z1 - s.z0) + 12;
  if (SITE_RULES.v >= 2) return farmsteadYard(plan, site, s, { P, D, story, rng, surf, living, burned, cx, cz });   // worlds since siteRules 2: the yard as modules
  // a field beside it, a pen, a woodpile, maybe a well, a shed, haystacks
  const side = (door + rng.pick([2, 3])) & 3, [dx, dz] = DIRS[side];
  const fw = rng.int(2, 6), fd = rng.int(3, 7), hx = (s.x1 - s.x0 + 1) >> 1, hz = (s.z1 - s.z0 + 1) >> 1;
  const fx = cx + dx * (hx + fw + 5 + rng.int(0, 4)) + (dx ? 0 : rng.int(-3, 3)), fz = cz + dz * (hz + fd + 5 + rng.int(0, 4)) + (dz ? 0 : rng.int(-3, 3));
  const bb = box(fx - fw - 1, s.y - 20, fz - fd - 1, fx + fw + 1, s.y + 20, fz + fd + 1);
  if (occ.test(bb)) {
    occ.add(bb, 'field');
    plan.op(bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1, c => c.cols(bb.x0, bb.z0, bb.x1, bb.z1, (x, z) => {
      if (c.wet(x, z)) return;   // nature first
      const g = c.ground(x, z), edge = x === bb.x0 || x === bb.x1 || z === bb.z0 || z === bb.z1;
      for (let q = g + 1; q <= g + 3; q++) c.set(x, q, z, 0);
      if (edge) { if (((x + z) & 1) === 0 || living) c.set(x, g + 1, z, burned ? 0 : P.W.fence); return; }
      if (burned || F.ashField) { c.set(x, g, z, H(x, 1, z, P.seed) < 0.5 ? B.gravel : B.dirt); return; }
      if (x === fx && !F.blight) { c.set(x, g, z, B.water); return; }
      if (living) { c.set(x, g, z, B.farmland); c.set(x, g + 1, z, B['wheat_' + (1 + Math.floor(H(x, 2, z, P.seed) * 3))] ?? B.wheat_1); }
      else {
        // an abandoned plot still shows the idea: tilled rows by the water, a few sprouts gone wild
        const tilled = H(x, 5, z, P.seed) < 0.6;
        c.set(x, g, z, tilled ? B.farmland : B.dirt);
        const h = H(x, 3, z, P.seed);
        if (h < 0.15 && tilled) c.set(x, g + 1, z, B.wheat_0 ?? 0); else if (h < 0.4) c.set(x, g + 1, z, F.blight ? (B.withered_shrub ?? 0) : (B.tall_grass ?? 0));
      }
    }), 1);
    // the farmer's chest by the plot: seeds and the old hoe (the hint, not the harvest)
    if (site.starter || rng.chance(0.65)) {
      const kx = bb.x0 - 1, kz = fz, g = T.ground(kx, kz), cb = chestFor(story, rng.f());
      plan.op(kx, g + 1, kz, kx, g + 1, kz, c => c.set(kx, g + 1, kz, cb), 2);
      plan.mark(kx, g + 1, kz, { t: 'chest', table: 'scene:farm', scene: 'farm', kind: plan.kind, rotten: cb !== B.chest });
      (plan.teach || (plan.teach = [])).push({ name: 'farm_plot', x: kx, y: g + 1, z: kz, story: story.event || story.fate });
    }
  }
  // woodpile against a wall, charred when burned
  {
    const [wx, wz] = DIRS[(door + 1) & 3], px = wx ? (wx > 0 ? s.x1 + 1 : s.x0 - 1) : s.x0 + 1, pz = wz ? (wz > 0 ? s.z1 + 1 : s.z0 - 1) : s.z0 + 1;
    plan.op(px - 1, s.y, pz - 1, px + 1, s.y + 3, pz + 1, c => { for (let k = 0; k < 3; k++) { const x = px + (wx ? 0 : k), z = pz + (wz ? 0 : k); c.soft(x, s.y + 1, z, burned ? (B.charred_planks ?? P.W.log) : P.W.log); if (k < 2) c.soft(x, s.y + 2, z, burned ? 0 : P.W.log); } }, 2);
  }
  // a few of: animal pen, shed, haystacks, scarecrow, cart (each instance draws its own set and places)
  for (const extra of rng.shuffle(['pen', 'shed', 'hay', 'scarecrow', 'cart', 'pen']).slice(0, rng.int(1, 4))) {
    for (let t = 0; t < 6; t++) {
      const a = rng.f() * 6.283, d = Math.max(hx, hz) + rng.int(5, 12), ex = Math.round(cx + Math.cos(a) * d), ez = Math.round(cz + Math.sin(a) * d);
      const w = extra === 'pen' ? rng.int(3, 6) : extra === 'shed' ? rng.int(2, 3) : 1, dd = extra === 'pen' ? rng.int(3, 6) : extra === 'shed' ? rng.int(2, 3) : 1;
      const eb = box(ex - w, s.y - 20, ez - dd, ex + w, s.y + 20, ez + dd);
      if (!occ.test(eb, 1)) continue;
      occ.add(eb, extra);
      if (extra === 'shed') { const sp = { w: w * 2 + 1, d: dd * 2 + 1, floors: 1, fh: 4, style: rng.pick(['plank', 'plank', 'stone']), roof: P.R.name === 'flat' ? 'flat' : 'gable', rooms: [['store']], chimney: 0, porch: 0, winEvery: 4, over: rng.pick([0, 1]), axisX: rng.chance(0.5), role: 'shed' }; placeHouse(plan, sp, ex, ez, T.ground(ex, ez), rng.int(0, 3), { P, D, story, rng: rng.sub(60 + t), seed: P.seed + 61 + t, ground: surf, role: 'shed' }); break; }
      plan.op(eb.x0, eb.y0, eb.z0, eb.x1, eb.y1, eb.z1, c => c.cols(eb.x0, eb.z0, eb.x1, eb.z1, (x, z) => {
        const g = c.ground(x, z), edge = x === eb.x0 || x === eb.x1 || z === eb.z0 || z === eb.z1;
        if (extra === 'pen') { if (edge && !(x === ex && z === eb.z0) && (living || H(x, 1, z, P.seed) > 0.3)) c.soft(x, g + 1, z, P.W.fence); else if (!edge && H(x, 2, z, P.seed) < 0.3) c.set(x, g, z, B.dirt); else if (!edge && living && x === eb.x0 + 1 && z === eb.z1 - 1) c.soft(x, g + 1, z, B.water_trough ?? B.straw_bale); }
        else if (extra === 'hay') { c.soft(x, g + 1, z, burned ? (B.charred_planks ?? B.straw_bale) : B.straw_bale); if (H(x, 3, z, P.seed) < 0.5) c.soft(x, g + 2, z, burned ? 0 : B.straw_bale); }
        else if (extra === 'scarecrow') { c.soft(x, g + 1, z, P.W.fence); c.soft(x, g + 2, z, P.W.fence); c.soft(x, g + 3, z, burned ? 0 : (B.pumpkin ?? B.straw_bale)); }
        else if (extra === 'cart') { /* the wagon below */ }
      }), 2);
      // the homestead's beasts (the parity populate system spawns them in their pen) and its wagon
      if (extra === 'pen' && living) plan.mark(ex, T.ground(ex, ez) + 1, ez, { t: 'spawn', mob: rng.pick(['sheep', 'cow', 'pig', 'chicken']), n: rng.int(2, 4), passive: true });
      if (extra === 'cart') wagon(plan, ex, ez, rng.chance(0.5), makeStyle('peasant', P, living), P.seed + 7, { kind: burned ? 'planks' : rng.pick(['hay', 'barrels', 'covered']) });
      break;
    }
  }
  if (rng.chance(0.35)) { const [a, b] = DIRS[door]; const wx = cx + a * 7 + (a ? 0 : 4), wz = cz + b * 7 + (b ? 0 : 4); if (occ.test(box(wx - 2, s.y, wz - 2, wx + 2, s.y + 4, wz + 2))) well(plan, wx, wz, T.ground(wx, wz), P, story); }
  // ash ground and dead trees round a burned house
  if (burned) plan.op(cx - 12, s.y - 10, cz - 12, cx + 12, s.y + 10, cz + 12, c => c.cols(cx - 12, cz - 12, cx + 12, cz + 12, (x, z) => {
    const d = Math.hypot(x - cx, z - cz) + H(x, 0, z, P.seed) * 4; if (d > 12) return;
    const g = c.ground(x, z), t = c.get(x, g, z);
    if (t === B.grass || t === B.snowy_grass || t === B.leaf_litter) c.set(x, g, z, H(x, 1, z, P.seed) < 0.5 ? B.gravel : B.dirt);
    if (H(x, 2, z, P.seed) < 0.012) for (let q = 1; q <= 3 + (H(x, 3, z, P.seed) * 3 | 0); q++) c.set(x, g + q, z, B.charred_planks ?? P.W.log);
  }), 2);
  if (!living && rng.chance(0.3)) { plan.put(s.x0 - 2, T.ground(s.x0 - 2, s.z0 - 2) + 1, s.z0 - 2, B.lore_tablet); plan.mark(s.x0 - 2, T.ground(s.x0 - 2, s.z0 - 2) + 1, s.z0 - 2, { t: 'lore', kind: plan.kind }); }
  if (site.vacant) { plan.home = { door: [s.x0, s.y, s.z0], x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, y: s.y }; plan.mark(s.x0 + 1, s.y + 1, s.z0 + 1, { t: 'home' }); }
  plan.palette = P;
  return plan;
}

// the farmstead's yard (structgen/yard.js): field, pens, garden, shed, well, woodpile, hay and a lamp as modules on graded
// ground round the house, every gate and door joined to the front step by paths, a lane out of the yard
function farmsteadYard(plan, site, s, o) {
  const { P, D, story, rng, surf, living, burned, cx, cz } = o;
  const M = SITE_RULES.v >= 5 ? YARD_MIX5 : YARD_MIX;   // (siteRules 5: the well, the privy and the woodpile always asked for)
  const mix = burned ? M.burned : site.vacant ? M.vacant : site.starter ? M.starter : M.farmstead;
  const needs = SITE_RULES.v >= 5 && !burned ? ['water', 'heat', 'grow', 'waste'] : null;
  const yard = composeYard(plan, { house: s, cx, cz, R: YARD_R, P, D, story, rng: rng.sub(9), surf, living, burned, seed: P.seed, needs }, mix);
  site.r = Math.max(site.r, YARD_R + 2);
  // the farmer's chest just inside the field's gate: seeds and the old hoe (the hint, not the harvest)
  const field = yard.mods.find(m => m.name === 'field');
  if (field && (site.starter || rng.chance(0.65) || (SITE_RULES.v >= 5 && living))) {   // (siteRules 5: a working farm keeps its tools by the field)
    const [kx, kz] = field.chestAt, ky = field.y + 1, cb = chestFor(story, rng.f());
    plan.op(kx, ky, kz, kx, ky, kz, c => c.set(kx, ky, kz, cb), 2);
    plan.mark(kx, ky, kz, { t: 'chest', table: 'scene:farm', scene: 'farm', kind: plan.kind, rotten: cb !== B.chest });
    (plan.teach || (plan.teach = [])).push({ name: 'farm_plot', x: kx, y: ky, z: kz, story: story.event || story.fate });
  }
  // ash ground and burned stumps round a burned house (off the modules and the paths)
  if (burned) {
    const R = 12;
    plan.op(cx - R, s.y - 12, cz - R, cx + R, s.y + 12, cz + R, c => c.cols(cx - R, cz - R, cx + R, cz + R, (x, z) => {
      const d = Math.hypot(x - cx, z - cz) + H(x, 0, z, P.seed) * 4; if (d > R) return;
      const k = yard.k(x, z); if (k < 0 || yard.own[k] !== -1 || yard.path[k] || yard.bank[k] >= 0 || yard.wet[k]) return;
      const g = yard.at(x, z), t = c.get(x, g, z);
      if (t === B.grass || t === B.snowy_grass || t === B.leaf_litter) c.set(x, g, z, H(x, 1, z, P.seed) < 0.5 ? B.gravel : B.dirt);
      if (H(x, 2, z, P.seed) < 0.012) for (let q = 1; q <= 3 + (H(x, 3, z, P.seed) * 3 | 0); q++) c.set(x, g + q, z, B.charred_planks ?? P.W.log);
    }), 2);
  }
  // a lore tablet beside the front step of an empty home
  if (!living && rng.chance(0.3)) {
    const e = yard.start, lx = e.x + (DIRS[s.door][0] ? 0 : 1), lz = e.z + (DIRS[s.door][1] ? 0 : 1), k = yard.k(lx, lz);
    if (k >= 0 && yard.own[k] === -1 && !yard.path[k] && !yard.wet[k]) { const ly = yard.at(lx, lz) + 1; plan.put(lx, ly, lz, B.lore_tablet); plan.mark(lx, ly, lz, { t: 'lore', kind: plan.kind }); }
  }
  if (site.vacant) { plan.home = { door: [s.x0, s.y, s.z0], x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, y: s.y }; plan.mark(s.x0 + 1, s.y + 1, s.z0 + 1, { t: 'home' }); }
  plan.palette = P;
  return plan;
}

// battlefield: an open stretch with bones, broken banners on poles, burial mounds in rows, a wrecked engine
export function planBattlefield(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7701, seed);
  const biome = T.biome(site.x, site.z), story = plan.story = storyFor('battlefield', rng.sub(1), { biome });
  const P = makePalette(rng.sub(2), biome, story, {});
  const cx = site.x, cz = site.z, R = rng.int(16, 34), axis = rng.f() * Math.PI;
  site.r = R + 4;
  const ban = [B.banner_crimson_x, B.banner_azure_x, B.banner_gold_x, B.banner_sable_x].filter(Boolean);
  const sideA = ban.length ? rng.pick(ban) : B.red_wool, sideB = ban.length ? rng.pick(ban) : B.blue_wool;
  plan.op(cx - R, -64, cz - R, cx + R, 400, cz + R, c => c.cols(cx - R, cz - R, cx + R, cz + R, (x, z) => {
    const d = Math.hypot(x - cx, z - cz) / R; if (d > 1) return;
    const g = c.ground(x, z), h = H(x, 1, z, P.seed), t = c.get(x, g, z);
    // churned ground
    if ((t === B.grass || t === B.snowy_grass) && h < 0.35 * (1 - d)) c.set(x, g, z, h < 0.12 ? B.gravel : B.dirt);
    const above = c.get(x, g + 1, z);
    if (above !== 0 && above !== B.tall_grass && above !== -1) return;
    const k = H(x, 2, z, P.seed);
    if (k < 0.012 * (1.2 - d)) c.set(x, g + 1, z, B.bone_pile ?? B.ancient_bone_block);
    else if (k < 0.016 * (1.2 - d)) { c.set(x, g + 1, z, P.W.fence); c.set(x, g + 2, z, P.W.fence); if (H(x, 3, z, P.seed) < 0.5) c.set(x, g + 3, z, (Math.cos(axis) * (x - cx) + Math.sin(axis) * (z - cz)) > 0 ? sideA : sideB); }
    else if (k < 0.02 * (1.2 - d)) c.set(x, g + 1, z, B.weapon_rack ?? P.W.fence);
  }), 2);
  // burial mounds in rows at one edge
  const n = rng.int(4, 12), ma = axis + Math.PI / 2, mx = Math.round(cx + Math.cos(ma) * R * 0.7), mz = Math.round(cz + Math.sin(ma) * R * 0.7);
  plan.op(mx - 10, -64, mz - 10, mx + 10, 400, mz + 10, c => {
    for (let k = 0; k < n; k++) {
      const x = mx + (k % 4) * 3 - 5, z = mz + Math.floor(k / 4) * 4 - 4, g = c.ground(x, z);
      c.set(x, g + 1, z, B.dirt); c.set(x, g + 1, z + 1, B.dirt); c.set(x, g + 2, z, P.S.wall);
    }
  }, 2);
  // a wrecked siege engine: charred frame with a fallen arm
  const ex = Math.round(cx - Math.cos(axis) * R * 0.5), ez = Math.round(cz - Math.sin(axis) * R * 0.5), along = rng.chance(0.5);
  plan.op(ex - 4, -64, ez - 4, ex + 4, 400, ez + 4, c => {
    const g = c.ground(ex, ez), ch = B.charred_planks ?? P.W.log;
    for (const [a, b] of [[-2, -1], [2, -1], [-2, 1], [2, 1]]) { const x = ex + (along ? a : b), z = ez + (along ? b : a); for (let q = 1; q <= 3; q++) if (H(x, q, z, P.seed) > 0.25) c.set(x, g + q, z, ch); }
    for (let a = -2; a <= 2; a++) c.set(ex + (along ? a : 0), g + 3, ez + (along ? 0 : a), ch);
    for (let a = 0; a < 6; a++) c.soft(ex + (along ? 0 : a) + 1, g + 1, ez + (along ? a : 0) + 1, P.W.log);
  }, 2);
  if (rng.chance(0.5)) { const g = T.ground(mx, mz - 6); plan.put(mx, g + 1, mz - 6, B.lore_tablet); plan.mark(mx, g + 1, mz - 6, { t: 'lore', kind: 'battlefield' }); }
  plan.palette = P;
  return plan;
}

// siege camp: tent frames in rows, a log palisade arc facing the old target, cold fires, a ram and ladders
export function planSiegeCamp(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7801, seed);
  const biome = T.biome(site.x, site.z), story = plan.story = storyFor('siege_camp', rng.sub(1), { biome });
  const P = makePalette(rng.sub(2), biome, story, {});
  const R = rng.int(14, 22); site.r = R + 4;
  siegeCampInto(plan, site.x, site.z, rng.f() * 6.283, R, P, rng);
  if (rng.chance(0.4)) { const g = T.ground(site.x, site.z); const cb = chestFor(story, rng.f()); plan.put(site.x, g + 1, site.z, cb); plan.mark(site.x, g + 1, site.z, { t: 'chest', table: 'siege_camp', kind: 'siege_camp', rotten: cb !== B.chest }); }
  plan.palette = P;
  return plan;
}
// the camp itself, usable inside other plans (a castle whose story left its besiegers' camp outside)
export function siegeCampInto(plan, cx, cz, face, R, P, rng) {
  const occ = new Occ(8);
  const cloth = [B.canvas, B.red_wool, B.white_wool, B.brown_wool, B.gray_wool].filter(Boolean);
  const nt = rng.int(4, 9);
  for (let k = 0; k < nt; k++) {
    const a = rng.f() * 6.283, d = rng.range(3, R - 4), tx = Math.round(cx + Math.cos(a) * d), tz = Math.round(cz + Math.sin(a) * d), al = rng.chance(0.5), L = rng.int(3, 6);
    const bb = box(tx - 3, -64, tz - 3, tx + (al ? L : 3), 400, tz + (al ? 3 : L));
    if (!occ.test(bb, 1)) continue;
    occ.add(bb, 'tent');
    const cl = rng.pick(cloth), torn = rng.range(0.1, 0.6);
    plan.op(bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1, c => {
      const g = c.ground(tx, tz);
      for (let l = 0; l < L; l++) for (let o = -2; o <= 2; o++) {
        const x = tx + (al ? l : o), z = tz + (al ? o : l), k2 = 2 - Math.abs(o);
        if (l === 0 || l === L - 1) { if (o === 0) for (let q = 1; q <= 3; q++) c.set(x, g + q, z, P.W.fence); }
        if (H(x, k2, z, P.seed) > torn) c.set(x, g + 1 + k2, z, cl);
      }
      for (let l = 0; l < L; l++) c.set(tx + (al ? l : 0), g + 3, tz + (al ? 0 : l), P.W.fence);
    }, 2);
  }
  // palisade arc toward the target
  plan.op(cx - R - 2, -64, cz - R - 2, cx + R + 2, 400, cz + R + 2, c => {
    for (let k = -40; k <= 40; k++) {
      const a = face + k / 40 * 1.1, x = Math.round(cx + Math.cos(a) * R), z = Math.round(cz + Math.sin(a) * R);
      if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
      const g = c.ground(x, z); for (let q = 1; q <= 3; q++) if (H(x, q, z, P.seed) > 0.25) c.set(x, g + q, z, q === 3 ? P.W.fence : P.W.log);
    }
    // cold fire pits
    for (let k = 0; k < 3; k++) { const a = H(k, 1, 1, P.seed) * 6.283, x = Math.round(cx + Math.cos(a) * 4), z = Math.round(cz + Math.sin(a) * 4); if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) { const g = c.ground(x, z); c.set(x, g + 1, z, B.campfire_out ?? B.cobblestone); } }
    // a ram: a log on a fence frame pointed at the target
    const rx = Math.round(cx + Math.cos(face) * (R - 4)), rz = Math.round(cz + Math.sin(face) * (R - 4)), al = Math.abs(Math.cos(face)) > Math.abs(Math.sin(face));
    for (let l = -2; l <= 2; l++) { const x = rx + (al ? l : 0), z = rz + (al ? 0 : l); if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) { const g = c.ground(x, z); c.set(x, g + 2, z, P.W.log); if (l === -2 || l === 2) c.set(x, g + 1, z, P.W.fence); } }
  }, 2);
}

export function planPlaguePit(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7901, seed);
  const biome = T.biome(site.x, site.z), story = plan.story = storyFor('plague_pit', rng.sub(1), { biome });
  const P = makePalette(rng.sub(2), biome, story, {});
  const occ = new Occ(8), cx = site.x, cz = site.z;
  // one to three pits, scattered; the cart that brought them; a marker post with a grey cloth; graves
  const n = rng.int(1, 3);
  for (let k = 0; k < n; k++) {
    const a = rng.f() * 6.283, d = k ? rng.int(7, 13) : 0, px = Math.round(cx + Math.cos(a) * d), pz = Math.round(cz + Math.sin(a) * d);
    if (!occ.test(box(px - 7, 0, pz - 5, px + 7, 400, pz + 5))) continue;
    occ.add(box(px - 7, 0, pz - 5, px + 7, 400, pz + 5), 'pit');
    plaguePit(plan, px, pz, P, rng.sub(3 + k), rng.chance(0.7));
  }
  const ca = rng.f() * 6.283, cd = rng.int(7, 12), kx = Math.round(cx + Math.cos(ca) * cd), kz = Math.round(cz + Math.sin(ca) * cd), al = rng.chance(0.5);
  const ma = ca + rng.range(1, 5), mx = Math.round(cx + Math.cos(ma) * rng.int(6, 10)), mz = Math.round(cz + Math.sin(ma) * rng.int(6, 10)), mh = rng.int(2, 4);
  const graves = rng.int(0, 8), ga = rng.f() * 6.283, gx = Math.round(cx + Math.cos(ga) * 11), gz = Math.round(cz + Math.sin(ga) * 11);
  site.r = 18;
  plan.op(cx - 18, -64, cz - 18, cx + 18, 400, cz + 18, c => {
    const g = c.ground(kx, kz);
    c.soft(kx, g + 1, kz, B.barrel); c.soft(kx + (al ? 1 : 0), g + 1, kz + (al ? 0 : 1), P.W.slab); c.soft(kx - (al ? 1 : 0), g + 1, kz - (al ? 0 : 1), P.W.fence);
    const mg = c.ground(mx, mz); for (let q = 1; q <= mh; q++) c.soft(mx, mg + q, mz, P.W.fence); c.soft(mx, mg + mh, mz + 1, B.light_gray_wool ?? B.white_wool);
    for (let k = 0; k < graves; k++) { const x = gx + (k % 4) * 2, z = gz + (k >> 2) * 3, q = c.ground(x, z); c.set(x, q + 1, z, B.dirt); c.soft(x, q + 2, z, H(x, k, z, P.seed) < 0.5 ? P.S.wall : P.W.fence); }
  }, 2);
  if (rng.chance(0.6)) { const lx = cx + rng.int(-6, 6), lz = cz + rng.pick([-7, 7]), g = T.ground(lx, lz); plan.put(lx, g + 1, lz, B.lore_tablet); plan.mark(lx, g + 1, lz, { t: 'lore', kind: 'plague_pit' }); }
  plan.palette = P;
  return plan;
}
