// Places along the way: wayside shrines, waystations and campsites, roadside inns, fishing huts, a
// lighthouse on the coast. Small, many, each drawn from its own parameters and story; living ones hold
// food and a bed for the night, abandoned ones still a little.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, DIRS } from './core.js';
import { makePalette, Decay, biomeGroup } from './palette.js';
import { storyFor } from './story.js';
import { levelSite, tower, surfaceFor } from './arch.js';
import { houseSpec, placeHouse } from './houses.js';
import { chestFor } from './below.js';

const chest = (plan, x, y, z, table, story, rng) => { const b = chestFor(story, rng.f()); plan.op(x, y, z, x, y, z, c => c.set(x, y, z, b), 2); plan.mark(x, y, z, { t: 'chest', table, kind: plan.kind, rotten: b !== B.chest }); };

export function planShrine(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8701, seed), biome = T.biome(site.x, site.z);
  const story = plan.story = storyFor('waystone', rng.sub(1), { biome }), P = makePalette(rng.sub(2), biome, story, {});
  const x = site.x + Math.floor(H(site.id, 1, 2, 3) * 5) - 2, z = site.z + Math.floor(H(site.id, 4, 5, 6) * 5) - 2, g = T.ground(x, z), tended = rng.chance(0.4), form = rng.wpick({ post: 2, niche: 2, cairn: 1, arch: 1 });
  const fl = [B.red_flower, B.yellow_flower, B.bluebell, B.meadow_daisy].filter(Boolean);
  const lx = rng.int(1, 3), lz = rng.int(1, 3);   // the levelled pad: its own size
  levelSite(plan, x - lx, z - lz, x + lx, z + lz, g, { margin: 1, clear: 4, top: null, found: (a, q, b) => P.rough(a, q, b), surface: surfaceFor(biomeGroup(biome)) });
  // every form drawn from parameters: post height, niche width and depth, cairn spread and height, arch span
  const ph = rng.int(2, 4), nw = rng.pick([1, 1, 2]), nh = rng.int(2, 4), cr = rng.int(1, 2), ch = rng.int(1, 3), span = rng.pick([1, 1, 2]), ah = rng.int(3, 4), apron = rng.range(0.8, 2.6), stones = rng.range(0.1, 0.45);
  plan.op(x - 4, g, z - 4, x + 4, g + 7, z + 4, c => {
    if (form === 'post') { for (let q = 1; q <= ph; q++) c.set(x, g + q, z, P.W.log); c.set(x, g + ph + 1, z, P.W.slab); c.set(x + 1, g + 1, z, B.lore_tablet); }
    else if (form === 'niche') { c.box(x - nw, g + 1, z, x + nw, g + nh, z, P.S.main[0]); c.set(x, g + 2, z, B.candle ?? B.torch); if (nh > 2) c.set(x, g + nh + 1, z, P.S.slab); c.set(x, g + 1, z + 1, B.lore_tablet); }
    else if (form === 'cairn') { for (let a = -cr; a <= cr; a++) for (let b = -cr; b <= cr; b++) { const d = Math.abs(a) + Math.abs(b); for (let q = 1; q <= Math.max(1, ch + 1 - d); q++) if (d <= cr + 1 - (q > 1 ? 1 : 0)) c.set(x + a, g + q, z + b, P.rough(x + a, g + q, z + b)); } c.set(x, g + ch + 2, z, B.candle ?? B.torch); }
    else { for (const s of [-span, span]) for (let q = 1; q <= ah; q++) c.set(x + s, g + q, z, P.S.main[0]); for (let a = -span; a <= span; a++) c.set(x + a, g + ah + 1, z, a === 0 ? P.trim(x + a, g + ah + 1, z) : P.S.slab); c.set(x, g + 1, z, B.lore_tablet); }
    // the ground round it: a worn apron of its own size and a few fallen stones and offerings, never twice alike
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const d = Math.hypot(a, b), hh = H(x + a, 7, z + b, P.seed + site.id); if (d <= apron + 0.3 && hh < 0.7) c.soft(x + a, g, z + b, hh < 0.35 ? B.gravel : P.rough(x + a, g, z + b)); else if (d > 1.5 && d <= 4.2 && hh < stones) c.soft(x + a, g + 1, z + b, hh < stones * 0.5 ? P.rough(x + a, g + 1, z + b) : P.S.slab); }
    if (tended) { c.soft(x - 1, g + 1, z - 1, fl[Math.floor(H(x, 1, z, P.seed) * fl.length)]); c.soft(x + 1, g + 1, z - 1, B.flower_pot ?? fl[0]); }
  });
  plan.mark(form === 'niche' ? x : form === 'cairn' ? x : x + (form === 'post' ? 1 : 0), g + 1, form === 'niche' ? z + 1 : z, { t: 'lore', kind: 'shrine', tended });
  if (rng.chance(0.5)) chest(plan, x - 2, g + 1, z + 1, 'cellar', story, rng);   // a little food left for travellers
  site.r = 5; plan.palette = P;
  return plan;
}

export function planWaystation(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8801, seed), biome = T.biome(site.x, site.z);
  const story = plan.story = storyFor('waystone', rng.sub(1), { biome, living: !!site.living }), P = makePalette(rng.sub(2), biome, story, {});
  const x = site.x + Math.floor(H(site.id, 1, 2, 7) * 7) - 3, z = site.z + Math.floor(H(site.id, 4, 5, 7) * 7) - 3, g = T.ground(x, z), lit = story.living || rng.chance(0.25), shelter = rng.wpick({ lean_to: 3, tent: 2, none: 1 });
  // parameters: the pad, the ring, the seats round it, the shelter's size and side, the bedroll
  const lx = rng.int(2, 5), lz = rng.int(2, 5), ringR = rng.int(1, 2), nSeat = rng.int(1, 4), seatA = rng.f() * 6.283, sw = rng.int(1, 3), sd = rng.pick([-1, 1]), tl = rng.int(2, 4), bedA = rng.f() * 6.283;
  levelSite(plan, x - lx, z - lz, x + lx, z + lz, g, { margin: 1, clear: 5, top: null, found: (a, q, b) => P.rough(a, q, b), surface: surfaceFor(biomeGroup(biome)) });
  plan.op(x - 6, g, z - 6, x + 6, g + 5, z + 6, c => {
    // the fire ring with a pot, log seats, a bedroll
    for (let a = -ringR; a <= ringR; a++) for (let b = -ringR; b <= ringR; b++) if ((a || b) && Math.abs(a) + Math.abs(b) <= ringR + (ringR > 1 ? 1 : 0)) c.set(x + a, g, z + b, P.rough(x + a, g, z + b));
    c.set(x, g + 1, z, lit ? B.campfire ?? B.torch : B.campfire_out ?? B.cobblestone);
    c.set(x + 1, g + 1, z + 1, B.cooking_pot ?? B.barrel);
    for (let k = 0; k < nSeat; k++) { const a = seatA + k * 6.283 / nSeat, r = ringR + 1.5; c.soft(Math.round(x + Math.cos(a) * r), g + 1, Math.round(z + Math.sin(a) * r), P.W.log); }
    c.soft(Math.round(x + Math.cos(bedA) * 2.5), g + 1, Math.round(z + Math.sin(bedA) * 2.5), B.white_carpet ?? B.white_wool);   // the bedroll
    const wz = z + sd * (ringR + 2);
    if (shelter === 'lean_to') { for (let a = -sw; a <= sw; a++) { c.set(x + a, g + 1, wz, P.W.fence); c.set(x + a, g + 2, wz, P.W.fence); c.set(x + a, g + 3, wz, P.W.planks); c.set(x + a, g + 3, wz - sd, P.W.slab); } }
    else if (shelter === 'tent') { const cl = B.canvas ?? B.white_wool; for (let a = -1; a <= 1; a++) for (let l = 0; l < tl; l++) c.set(x + 3 + a, g + 3 - Math.abs(a), wz + sd * l, cl); }
  });
  chest(plan, x - 1, g + 1, z - sd * 2, 'cellar', story, rng);
  plan.mark(x, g + 1, z + 2, { t: 'bed', kind: 'waystation' });
  site.r = 8; plan.palette = P;
  return plan;
}

// a roadside inn: a big two-storey house (common room with hearth and tables, kitchen, rooms upstairs),
// a stable and a hitching rail, a sign post; living ones are the innkeeper's (trade food, rent a bed)
export function planInn(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8901, seed), biome = T.biome(site.x, site.z), group = biomeGroup(biome);
  const story = plan.story = storyFor('settlement', rng.sub(1), { biome, living: !!site.living, ruined: !site.living }), P = makePalette(rng.sub(2), biome, story, {});
  const D = new Decay(P, rng, story), surf = surfaceFor(group), x = site.x, z = site.z, door = site.facing ?? rng.int(0, 3);
  const spec = houseSpec(rng.sub(3), 'tavern', P, story);
  spec.rooms = [['hall', 'kitchen'], ['bedroom', 'bedroom']]; spec.floors = 2; spec.chimney = 1; spec.porch = 2;
  const s = placeHouse(plan, spec, x, z, T.ground(x, z), door, { P, D, story, rng: rng.sub(4), seed: P.seed, ground: surf, work: story.living ? B.smoke_oven ?? B.kiln : null, role: 'inn' });
  // stable to one side
  const [dx, dz] = DIRS[(door + 2) & 3], sx = x + dx * ((s.x1 - s.x0) / 2 + 6) | 0, sz = z + dz * ((s.z1 - s.z0) / 2 + 6) | 0;
  const st = houseSpec(rng.sub(5), 'barn', P, story); st.w = 8; st.d = 6; st.rooms = [['stable']];
  placeHouse(plan, st, sx, sz, T.ground(sx, sz), door, { P, D, story, rng: rng.sub(6), seed: P.seed + 7, ground: surf, role: 'stable' });
  // the sign post by the road
  const [fx, fz] = DIRS[door], px = (door < 2 ? (fx > 0 ? s.x1 + 3 : s.x0 - 3) : x + 3), pz = (door < 2 ? z + 3 : (fz > 0 ? s.z1 + 3 : s.z0 - 3));
  plan.op(px - 1, -64, pz - 1, px + 1, 400, pz + 1, c => { const g = c.ground(px, pz); for (let q = 1; q <= 3; q++) c.set(px, g + q, pz, P.W.fence); c.set(px + 1, g + 3, pz, P.banner(true)); });
  plan.inn = { living: story.living, door: [s.x0, s.y, s.z0] };
  site.r = Math.max(s.x1 - s.x0, s.z1 - s.z0) + 14; plan.palette = P;
  return plan;
}

export function planFishingHut(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9001, seed), biome = T.biome(site.x, site.z);
  const story = plan.story = storyFor('homestead', rng.sub(1), { biome, living: !!site.living, ruined: !site.living }), P = makePalette(rng.sub(2), biome, story, {});
  const D = new Decay(P, rng, story), door = rng.int(0, 3);
  const spec = houseSpec(rng.sub(3), 'hut', P, story); spec.rooms = [['cottage']]; spec.stilts = true;
  // the hut stands on the shore, never on open water (Leif 2026-11-28: only piers and docks on posts go out over the water): among the
  // cells round the site, the dry footprint nearest the water; the jetty below reaches out from it
  let x = site.x + Math.floor(H(site.id, 1, 2, 9) * 7) - 3, z = site.z + Math.floor(H(site.id, 3, 4, 9) * 7) - 3;
  { const hw = (spec.w >> 1) + 1, hd = (spec.d >> 1) + 1, dry = (a, b) => { for (let i = -hw; i <= hw; i += 2) for (let j = -hd; j <= hd; j += 2) if (T.water(a + i, b + j) > T.ground(a + i, b + j)) return false; return true; };
    const wetNear = (a, b) => { let best = 99; for (let i = -12; i <= 12; i += 2) for (let j = -12; j <= 12; j += 2) if (T.water(a + i, b + j) > T.ground(a + i, b + j)) best = Math.min(best, Math.abs(i) + Math.abs(j)); return best; };
    let pick = null, bs = 1e9;
    for (let i = -10; i <= 10; i += 2) for (let j = -10; j <= 10; j += 2) { const a = x + i, b = z + j; if (!dry(a, b)) continue; const sc = wetNear(a, b) * 2 + Math.abs(i) * 0.3 + Math.abs(j) * 0.3; if (sc < bs) { bs = sc; pick = [a, b]; } }
    if (pick) { x = pick[0]; z = pick[1]; } }
  // the jetty: its side, length, width, pile spacing, and a drying rack sometimes
  const jSide = rng.pick([1, 2, 3]), jLen = rng.int(7, 15), jW = rng.int(0, 1), pile = rng.int(2, 4), rack = rng.chance(0.5);
  const boatL = rng.int(0, 5), boatA = rng.int(0, 3), boatD = rng.int(5, 8);   // an upturned boat on the shore, sometimes
  const g = Math.max(T.ground(x, z), T.water(x, z)) + 2;
  const s = placeHouse(plan, spec, x, z, g, door, { P, D, story, rng: rng.sub(4), seed: P.seed, ground: B.sand, role: 'fishing_hut' });
  // a jetty out over the water
  const [fx, fz] = DIRS[(door + jSide) & 3];
  plan.op(x - 17, g - 6, z - 17, x + 17, g + 4, z + 17, c => { for (let k = 4; k <= jLen; k++) for (let w = 0; w <= jW; w++) { const px = x + fx * k + (fx ? 0 : w), pz = z + fz * k + (fz ? 0 : w); c.set(px, g, pz, P.W.planks); if (k % pile === 0 && w === 0) for (let q = c.ground(px, pz); q < g; q++) c.set(px, q, pz, P.W.log); if (rack && w === 0 && k > 5 && k < 9) { c.set(px, g + 1, pz, P.W.fence); c.set(px, g + 2, pz, k === 7 ? (B.white_wool ?? P.W.fence) : P.W.fence); } } const ex = x + fx * jLen, ez = z + fz * jLen; c.set(ex, g + 1, ez, B.barrel); });
  if (boatL >= 2) { const [bx, bz] = DIRS[boatA], ox = x + bx * boatD, oz = z + bz * boatD; plan.op(ox - 6, g - 12, oz - 6, ox + 6, g + 6, oz + 6, c => { for (let k = -(boatL >> 1); k <= boatL - (boatL >> 1); k++) for (const w of [-1, 0, 1]) { const px = ox + (bx ? w : k), pz = oz + (bz ? w : k), gg = Math.max(c.ground(px, pz), c.T.water ? c.T.water(px, pz) : -1); c.set(px, gg + 1, pz, w === 0 ? P.W.planks : P.W.slab); } }, 2); }
  chest(plan, s.x0 + 1, g + 1, s.z0 + 1, 'kitchen', story, rng);
  site.r = 16; plan.palette = P;
  return plan;
}

export function planLighthouse(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9101, seed), biome = T.biome(site.x, site.z);
  const story = plan.story = storyFor('watchtower', rng.sub(1), { biome, living: !!site.living }), P = makePalette(rng.sub(2), biome, story, { roof: 'slate' });
  const D = new Decay(P, rng, story), x = site.x + Math.floor(H(site.id, 1, 2, 11) * 5) - 2, z = site.z + Math.floor(H(site.id, 3, 4, 11) * 5) - 2, g = T.ground(x, z), h = rng.int(14, 28), r = rng.int(2, 4), shape = rng.pick(['round', 'round', 'oct', 'square']), pad = rng.int(1, 3);
  levelSite(plan, x - r - pad, z - r - pad, x + r + pad, z + r + pad, g, { margin: 2, clear: 4, top: null, found: (a, q, b) => P.rough(a, q, b) });
  tower(plan, { cx: x, cz: z, y: g, h, r, shape, roof: 'cone', P, D, floorH: 5, machi: false, door: [rng.int(0, 3)], stairs: true, windows: true, R: P.R, seed: P.seed, roofLoss: story.living ? 0 : 0.3 * story.severity, roofLift: 2, roofOver: -1 });
  const burning = story.living || rng.chance(0.3);
  plan.op(x - 1, g + h + 1, z - 1, x + 1, g + h + 3, z + 1, c => { c.set(x, g + h + 2, z, burning ? (B.glow_lamp ?? B.campfire) : B.campfire_out ?? B.cobblestone); });
  site.r = r + 8; plan.palette = P;
  return plan;
}
