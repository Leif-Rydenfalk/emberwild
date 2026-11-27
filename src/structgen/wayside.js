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
  const x = site.x, z = site.z, g = T.ground(x, z), tended = rng.chance(0.4), form = rng.wpick({ post: 2, niche: 2, cairn: 1, arch: 1 });
  const fl = [B.red_flower, B.yellow_flower, B.bluebell, B.meadow_daisy].filter(Boolean);
  levelSite(plan, x - 2, z - 2, x + 2, z + 2, g, { margin: 1, clear: 4, top: null, found: (a, q, b) => P.rough(a, q, b), surface: surfaceFor(biomeGroup(biome)) });
  plan.op(x - 2, g, z - 2, x + 2, g + 5, z + 2, c => {
    if (form === 'post') { for (let q = 1; q <= 3; q++) c.set(x, g + q, z, P.W.log); c.set(x, g + 4, z, P.W.slab); c.set(x + 1, g + 1, z, B.lore_tablet); }
    else if (form === 'niche') { c.box(x - 1, g + 1, z, x + 1, g + 3, z, P.S.main[0]); c.set(x, g + 2, z, 0); c.set(x, g + 2, z, B.candle ?? B.torch); c.set(x, g + 1, z + 1, B.lore_tablet); }
    else if (form === 'cairn') { for (let k = 0; k < 9; k++) { const a = k % 3 - 1, b = Math.floor(k / 3) - 1; c.set(x + a, g + 1, z + b, P.rough(x + a, g + 1, z + b)); } c.set(x, g + 2, z, P.rough(x, g + 2, z)); c.set(x, g + 3, z, B.candle ?? B.torch); }
    else { for (const s of [-1, 1]) for (let q = 1; q <= 3; q++) c.set(x + s, g + q, z, P.S.main[0]); c.set(x, g + 4, z, P.trim(x, g + 4, z)); c.set(x - 1, g + 4, z, P.S.slab); c.set(x + 1, g + 4, z, P.S.slab); c.set(x, g + 1, z, B.lore_tablet); }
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
  const x = site.x, z = site.z, g = T.ground(x, z), lit = story.living || rng.chance(0.25), shelter = rng.wpick({ lean_to: 3, tent: 2, none: 1 });
  levelSite(plan, x - 4, z - 4, x + 4, z + 4, g, { margin: 2, clear: 5, top: null, found: (a, q, b) => P.rough(a, q, b), surface: surfaceFor(biomeGroup(biome)) });
  plan.op(x - 4, g, z - 4, x + 4, g + 5, z + 4, c => {
    // the fire ring with a pot, log seats, a bedroll
    for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) c.set(x + a, g, z + b, P.rough(x + a, g, z + b));
    c.set(x, g + 1, z, lit ? B.campfire ?? B.torch : B.campfire_out ?? B.cobblestone);
    c.set(x + 1, g + 1, z + 1, B.cooking_pot ?? B.barrel);
    c.set(x - 2, g + 1, z, P.W.log); c.set(x + 2, g + 1, z - 1, P.W.log);
    c.set(x, g + 1, z + 2, B.white_carpet ?? B.white_wool);   // the bedroll
    if (shelter === 'lean_to') { for (let a = -2; a <= 2; a++) { c.set(x + a, g + 1, z - 3, P.W.fence); c.set(x + a, g + 2, z - 3, P.W.fence); c.set(x + a, g + 3, z - 3, P.W.planks); c.set(x + a, g + 3, z - 2, P.W.slab); } }
    else if (shelter === 'tent') { const cl = B.canvas ?? B.white_wool; for (let a = -1; a <= 1; a++) for (let l = 2; l <= 4; l++) c.set(x + 3 + a, g + 3 - Math.abs(a), z - 3 + l, cl); }
  });
  chest(plan, x - 1, g + 1, z - 2, 'cellar', story, rng);
  plan.mark(x, g + 1, z + 2, { t: 'bed', kind: 'waystation' });
  site.r = 7; plan.palette = P;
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
  const D = new Decay(P, rng, story), x = site.x, z = site.z, door = rng.int(0, 3);
  const spec = houseSpec(rng.sub(3), 'hut', P, story); spec.rooms = [['cottage']]; spec.stilts = true;
  const g = Math.max(T.ground(x, z), T.water(x, z)) + 2;
  const s = placeHouse(plan, spec, x, z, g, door, { P, D, story, rng: rng.sub(4), seed: P.seed, ground: B.sand, role: 'fishing_hut' });
  // a jetty out over the water
  const [fx, fz] = DIRS[(door + 1) & 3];
  plan.op(x - 14, g - 6, z - 14, x + 14, g + 3, z + 14, c => { for (let k = 4; k <= 12; k++) { const px = x + fx * k, pz = z + fz * k; c.set(px, g, pz, P.W.planks); if (k % 3 === 0) for (let q = c.ground(px, pz); q < g; q++) c.set(px, q, pz, P.W.log); } const ex = x + fx * 12, ez = z + fz * 12; c.set(ex, g + 1, ez, B.barrel); });
  chest(plan, s.x0 + 1, g + 1, s.z0 + 1, 'kitchen', story, rng);
  site.r = 16; plan.palette = P;
  return plan;
}

export function planLighthouse(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9101, seed), biome = T.biome(site.x, site.z);
  const story = plan.story = storyFor('watchtower', rng.sub(1), { biome, living: !!site.living }), P = makePalette(rng.sub(2), biome, story, { roof: 'slate' });
  const D = new Decay(P, rng, story), x = site.x, z = site.z, g = T.ground(x, z), h = rng.int(16, 26), r = rng.int(3, 4);
  levelSite(plan, x - r - 1, z - r - 1, x + r + 1, z + r + 1, g, { margin: 2, clear: 4, top: null, found: (a, q, b) => P.rough(a, q, b) });
  tower(plan, { cx: x, cz: z, y: g, h, r, shape: 'round', roof: 'cone', P, D, floorH: 5, machi: false, door: [rng.int(0, 3)], stairs: true, windows: true, R: P.R, seed: P.seed, roofLoss: story.living ? 0 : 0.3 * story.severity, roofLift: 2, roofOver: -1 });
  const burning = story.living || rng.chance(0.3);
  plan.op(x - 1, g + h + 1, z - 1, x + 1, g + h + 3, z + 1, c => { c.set(x, g + h + 2, z, burning ? (B.glow_lamp ?? B.campfire) : B.campfire_out ?? B.cobblestone); });
  site.r = r + 8; plan.palette = P;
  return plan;
}
