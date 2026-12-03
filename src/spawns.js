// Natural spawning: per-realm, per-biome tables with weights, group sizes, light, moon and structure rules.
// Pure logic (no three.js): pickSpawn() chooses from a table for a spot context; spawnTick() runs the attempts
// against a live Entities. Mobs stay rare and bound to their biome, as animals and monsters are in real life.
// entities.js spawning() delegates here once its hook lands (`spawning() { return spawnTick(this); }`); until
// then the 'spawns' system adds only the new roster, at a low rate, next to the old built-in spawner.
import { BLOCKS, BY_NAME as B, blockOf } from './blocks.js';
import { hash3 } from './noise.js';
import { system, HOOKS } from './registry.js';
import { sites } from './sitescan.js';
import { dangerMul, DANGER, SPAWN_MAX_BLOCK_LIGHT, balanceSpawns, PACK_SPREAD, MOB_CAPS as CAPS } from './balance.js';
import { FAMILY, SPAWN_ROWS as BIOME_ROWS, EMBER_SPAWN_ROWS, EMBER_QUIET } from './terrain/biomes.js';

export const SEA = 120;
export const DEEP_SHADE = 4;   // sky light at or under this is dark even at noon (light, not height, keeps monsters away)
export const SHADE_OPEN = 0.45;   // a floor seeing less than this share of the sky lies in shadow: ravines, gorges, pits
const WALL_MIN = 8;               // only walls this much above the floor shade it (houses, trees and bumps do not)
const SHADE_DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([x, z]) => { const l = Math.hypot(x, z); return [x / l, z / l]; });
// Sky light in the voxel world falls straight down, so a ravine floor reads 15 although it lies in shadow (Leif
// v0.53.60, standing in one: "there should spawn monsters here ... light fights evil and darkness"). This asks how
// much of the sky the floor at (x, y, z) sees past the walls round it: true = walled in, as dark as night.
export function deepShade(w, x, y, z) {
  let open = 0;
  const need = SHADE_OPEN * SHADE_DIRS.length;
  for (const [dx, dz] of SHADE_DIRS) {
    let slope = 0;
    for (const d of [2, 4, 7, 11, 16, 23]) {
      const h = topTerrain(w, Math.floor(x + dx * d), Math.floor(z + dz * d), y + 64, y + WALL_MIN) - y;
      if (h >= WALL_MIN && h / d > slope) slope = h / d;
    }
    open += 1 - slope / Math.hypot(1, slope);
    if (open > need) return false;
  }
  return true;
}
// Only the land itself shades: trunks, canopies, giant caps and anything built never count as a wall, so forests and
// villages stay lit at noon (round 3 review: leaves counted, and half of every rainforest floor spawned monsters by day)
const TERRAIN = /^(stone|grass|dirt|bedrock|sand|red_sand|gravel|sandstone|red_sandstone|clay|mud|obsidian|snow_block|snowy_grass|ice|packed_ice|moss_block|deep_moss|duskstone|cinderstone|ashsoil|magma_rock|palestone|riftstone|gloomrock|umbral_stone|abyssal_basalt|primeval_stone|tidestone|dark_tidestone|spore_turf|violet_turf|fungal_turf|withered_grass|scorched_earth|blighted_soil|andesite|granite|diorite|tuff|calcite|marble|black_marble|aether_stone|deep_rock|coarse_dirt|podzol|wet_sand|forest_floor|needle_floor|frosted_needle_floor|packed_mud|ember_turf|glimmer_turf|glowmoss_block|blue_ice|rime_ice|ancient_bone_block|dripstone_block)$|_clay$|_ore$/;
const terrain = new Map();
export function isTerrain(id) {
  let t = terrain.get(id);
  if (t === undefined) { const b = id > 0 ? blockOf(id) : null; terrain.set(id, t = !!b?.solid && TERRAIN.test(b.name)); }
  return t;
}
// the highest natural ground block of the column in [low, from]; below low when there is none
function topTerrain(w, x, z, from, low) {
  let y = topWithin(w, x, z, from, low);
  while (y >= low && !isTerrain(w.get(x, y, z))) {
    const next = topWithin(w, x, z, y - 1, low);
    if (next >= y) return low - 1;   // an unloaded column answers -1 for ever: below y = -1 this looped and froze the game
    y = next;
  }
  return y;
}
export const MOON_FULL = [1, 0.75, 0.5, 0.25, 0, 0.25, 0.5, 0.75];   // phase 0 = full moon, 4 = new moon
const SNOWY = ['snowy_tundra', 'snowy_peaks'];
const WATERS = ['ocean', 'deep_ocean', 'river'];

// entry: { type, w, n:[min,max], base (old built-in roster), biomes, notBiomes, structure, cave (true only caves,
//   false only surface), deep, slimeChunk, moon (weight x moon fullness), night (surface only at night), anyLight,
//   ground: [block names], cap (max of this type within 48), swap: { biome: [type, chance] }, minDanger (dangerAt at the spot),
//   structures: [kinds] (any of them), darkMoon (weight x 0.25..1, most at the new moon), room (headroom in blocks a tall
//   mob needs: README "Horror monsters"), capR (the radius cap counts within, default 48) }
export const SPAWNS = {
  overworld: {
    monster: [
      { type: 'mirewalker', w: 95, n: [1, 1], base: true, swap: { desert: ['dune_walker', 0.8] } },
      { type: 'bone_archer', w: 80, n: [1, 1], base: true, swap: { snowy_tundra: ['frost_archer', 0.8], snowy_peaks: ['frost_archer', 0.8], swamp: ['bog_archer', 0.3] } },
      { type: 'crawler', w: 100, n: [1, 1], base: true },
      { type: 'bloomer', w: 60, n: [1, 1], base: true },
      { type: 'voidling', w: 8, n: [1, 1], base: true },
      { type: 'bog_crone', w: 3, n: [1, 1], biomes: ['swamp'], cave: false, cap: 1 },
      { type: 'gel_cube_l', w: 40, n: [1, 1], biomes: ['swamp'], cave: false, moon: true, cap: 3 },
      { type: 'gel_cube_l', w: 25, n: [1, 1], deep: true, slimeChunk: true, cap: 3 },
      { type: 'vein_crawler', w: 120, n: [1, 2], structure: 'mine', cave: true, cap: 4 },
      { type: 'reaver', w: 400, n: [1, 1], structure: 'raider_camp', anyLight: true, cave: false, cap: 4 },
      { type: 'gale_wisp', w: 200, n: [1, 1], structure: 'vault', anyLight: true, cave: true, cap: 2 },
    ],
    water: [
      { type: 'tidewalker', w: 10, n: [1, 1], biomes: WATERS, cap: 3 },
      { type: 'tide_sentinel', w: 300, n: [1, 1], structure: 'citadel', anyLight: true, cap: 5 },
    ],
    creature: [
      { type: 'woolback', w: 12, n: [1, 3], base: true, ground: ['grass'] },
      { type: 'snoutling', w: 10, n: [1, 3], base: true, ground: ['grass'] },
      { type: 'cluckling', w: 10, n: [1, 3], base: true, ground: ['grass'] },
    ],
  },
  ember: {
    monster: [
      { type: 'ember_haggler', w: 120, n: [2, 4], solid: true, structure: 'bastion', cap: 6 },   // per-biome rows: terrain/biomes.js EMBER_SPAWN_ROWS
    ],
    lava: [],
  },
  void: { monster: [{ type: 'voidling', w: 10, n: [1, 1], base: true, ground: ['palestone'] }] },
};
const DIM_KEY = ['overworld', 'ember', 'void'];
// other packages (WP3 animals, mods) add their own rows
balanceSpawns(SPAWNS);   // classic overworld weights (balance.js CLASSIC.spawnWeights)
export function addSpawn(dim, cat, entry) { entry.added ??= true; ((SPAWNS[dim] ||= {})[cat] ||= []).push(entry); return entry; }
// v9 biomes: classic per-biome rows for the new biomes and the Ember Realm's five biomes (terrain/biomes.js)
for (const [cat, row] of BIOME_ROWS) addSpawn('overworld', cat, { ...row });
for (const e of SPAWNS.ember.monster) if (e.type !== 'voidling') e.notBiomes = [...(e.notBiomes || []), ...EMBER_QUIET];
for (const [cat, row] of EMBER_SPAWN_ROWS) addSpawn('ember', cat, { ...row });

export function moonPhase(g) {
  const m = g?.weather?.moonPhase ?? g?.sky?.moonPhase;
  if (typeof m === 'function') return m.call(g.weather || g.sky) | 0;
  if (typeof m === 'number') return m | 0;
  return Math.floor((g?.ticks || 0) / 24000) % 8;
}
export function difficulty(g) { return g?.rules?.difficulty ?? g?.difficulty ?? 'normal'; }
export function slimeChunk(x, z, seed = 0) { return hash3(Math.floor(x / 16), 0, Math.floor(z / 16), (seed | 0) + 7717) < 0.1; }

// does this entry apply to the spot? returns its effective weight (0 = no)
export function weightOf(en, ctx) {
  if (en.biomes && !en.biomes.includes(ctx.biome) && !(FAMILY[ctx.biome] && en.biomes.includes(FAMILY[ctx.biome]))) return 0;   // a variant inherits its parent's rows
  if (en.notBiomes && en.notBiomes.includes(ctx.biome)) return 0;
  if (en.structure && en.structure !== ctx.structure) return 0;
  if (en.structures && !en.structures.includes(ctx.structure)) return 0;
  if (en.night && ctx.night === false && !ctx.cave) return 0;   // surface only at night (caves any time unless cave: false)
  if (en.cave === true && !ctx.cave) return 0;
  if (en.cave === false && ctx.cave) return 0;
  if (en.deep && !ctx.deep) return 0;
  if (en.slimeChunk && !ctx.slimeChunk) return 0;
  if (en.solid && !ctx.solid) return 0;
  if (en.ground && !en.ground.includes(ctx.ground)) return 0;
  if (en.minDanger && !((ctx.danger ?? 1) >= en.minDanger)) return 0;   // forest predators (mobs/forest.js): none in the gentle land round spawn
  if (!en.anyLight && ctx.dark === false && ctx.cat !== 'creature') return 0;
  let w = en.w;
  if (en.moon) w *= ctx.night === false ? 0 : MOON_FULL[((ctx.moon | 0) % 8 + 8) % 8];
  if (en.darkMoon) w *= 0.25 + 0.75 * (1 - MOON_FULL[((ctx.moon | 0) % 8 + 8) % 8]);
  return w;
}
// ctx: { cat ('monster', 'water', 'lava', 'creature'), biome, structure, cave, deep, slimeChunk, solid, ground, dark, night, moon, difficulty }
export function pickSpawn(list, ctx, rand = Math.random) {
  if (!list) return null;
  const monster = ctx.cat !== 'creature';
  if (monster && (ctx.difficulty === 'peaceful' || ctx.biome === 'mushroom_isles')) return null;   // the mushroom isles are quiet
  let tot = 0; const ws = list.map(e => { const w = weightOf(e, ctx); tot += w; return w; });
  if (tot <= 0) return null;
  let r = rand() * tot, i = 0;
  for (; i < list.length - 1; i++) { r -= ws[i]; if (r < 0) break; }
  while (ws[i] <= 0) i--;
  const en = list[i];
  let type = en.type;
  const sw = en.swap?.[ctx.biome];
  if (sw && rand() < sw[1]) type = sw[0];
  const [a, b] = en.n || [1, 1];
  return { type, n: a + Math.floor(rand() * (b - a + 1)), entry: en, base: !!en.base && type === en.type };
}

const solidAt = (w, x, y, z) => { const b = w.get(x, y, z); return b > 0 && BLOCKS[b]?.solid; };
// find where a mob could stand near column x,z (relative to the player's height; never a fixed world height)
// world.top(x, z, from) for a spot search that only takes a top within [low, from]: the sections below low are not
// walked (flying high, every attempt walked the column to the ground to be turned away: ent.sp.spot up to 7 ms a tick on
// Leif's M1). Any answer below low (or none) is -1e9; the caller turns both away, as it did world.top's
export function topWithin(w, x, z, from, low) {
  if (!(low > -1) || typeof w.column !== 'function') return w.top(x, z, from);
  x = Math.floor(x); z = Math.floor(z);
  const c = w.column(x >> 4, z >> 4); if (!c) return -1;
  const lx = x & 15, lz = z & 15, f = Math.floor(from);
  for (let cy = Math.floor(f / 16), c0 = Math.floor(low / 16); cy >= c0; cy--) {
    const sec = c.secs.get(cy); if (!sec) continue;
    const yTop = Math.min(cy * 16 + 15, f);
    if (sec.d === null) { if (sec.id > 0 && blockOf(sec.id).solid) return yTop; continue; }
    for (let y = yTop, y0 = Math.max(cy * 16, Math.floor(low)); y >= y0; y--) { const b = sec.get(lx + (lz << 4) + ((y & 15) << 8)); if (b > 0 && blockOf(b).solid) return y; }
  }
  return -1e9;
}
export function findSpot(g, x, z, rand = Math.random) {
  const w = g.world, p = g.player, dim = w.dim;
  if (dim === 1) {
    const yy = Math.floor(p.pos.y + (rand() - 0.5) * 30);
    if (w.get(x, yy, z) !== 0 || w.get(x, yy + 1, z) !== 0) return null;
    const below = w.get(x, yy - 1, z);
    if (below === B.lava) return { y: yy - 1, lava: true, cave: false };
    return { y: yy - 1, solid: below > 0 && !!BLOCKS[below]?.solid, cave: false, ground: BLOCKS[below]?.name };
  }
  let y = topWithin(w, x, z, p.pos.y + 40, p.pos.y - 40);
  if (!(y > -Infinity) || Math.abs(y - p.pos.y) > 40) return null;
  if (dim === 2) return w.get(x, y + 1, z) === 0 ? { y, ground: BLOCKS[w.get(x, y, z)]?.name, solid: true, cave: false } : null;
  let cave = false;
  if (rand() < 0.5) {
    const yy = Math.floor(p.pos.y + (rand() - 0.5) * 24);
    if (!(solidAt(w, x, yy - 1, z) && w.get(x, yy, z) === 0 && w.get(x, yy + 1, z) === 0 && !w.skyExposed(x, yy, z))) return null;
    y = yy - 1; cave = true;
  }
  const ground = w.get(x, y, z);
  if (ground === B.water) {                                 // open water: spawn inside it, two deep at least
    if (w.get(x, y - 1, z) !== B.water) return null;
    return { y: y - 2, water: true, cave, ground: 'water' };
  }
  if (ground <= 0 || BLOCKS[ground]?.liquid) return null;
  if (w.get(x, y + 1, z) !== 0 || w.get(x, y + 2, z) !== 0) return null;
  return { y, cave, solid: true, ground: BLOCKS[ground]?.name };
}

// is there room for a body `h` tall standing in the cell at y (nothing solid from y to y + h)?
export function headroom(w, x, y, z, h) { for (let k = 0; k < Math.ceil(h); k++) { const b = w.get(x, y + k, z); if (b > 0 && BLOCKS[b]?.solid) return false; } return true; }
export function spotContext(g, x, z, spot) { return spotPlace(g, x, z, spotLight(g, x, z, spot)); }
// the cheap part of a spot's context: time, light, the spot itself (spawnTick decides the category from it first and
// asks for the place only for attempts that can still spawn: at day nearly every attempt was a creature turned away
// by its cap after a cold structureAt, 4 ms on ops-1; performance round 3). The light is read only where darkness counts
export function spotLight(g, x, z, spot) {
  const w = g.world, dim = w.dim;
  const night = (g.daylight ?? 1) < 0.35;
  const ctx = {
    dim, biome: undefined, structure: undefined, cave: !!spot.cave,
    deep: spot.y < SEA - 80, slimeChunk: undefined, solid: !!spot.solid, ground: spot.ground,
    night, moon: moonPhase(g), difficulty: difficulty(g), dark: true,
  };
  // classic (1.18+): monsters only where block light is 0; the light engine's value when it has one, else torches nearby
  if (dim === 0) {
    // Leif: "there should spawn monsters here, not up and down like in Minecraft; here it's based on light": deep
    // daytime shade (a roofed floor's low sky light, or a ravine floor walled in: deepShade) is as dark as night;
    // any torch there clears it
    const dayside = !(spot.cave || night || spot.water);
    const sl = dayside && w.skyLightAt ? w.skyLightAt(x, spot.y + 1, z) : -1;
    const shade = dayside && ((sl >= 0 && sl <= DEEP_SHADE) || (spot.solid && (w.column || w.top) && deepShade(w, x, spot.y + 1, z)));
    if (dayside && !shade) ctx.dark = false;
    else {
      const bl = w.blockLightAt ? w.blockLightAt(x, spot.y + 1, z) : -1;
      const lit = bl >= 0 ? bl > SPAWN_MAX_BLOCK_LIGHT : !!(w.lightNear?.(x, spot.y + 1, z, 6));
      ctx.dark = !lit;
    }
  }
  return ctx;
}
// the place part: biome, structure, slime chunk (generator lookups; done once per context)
// the structure kind of every column of a chunk, from the sites worker (sitescan.js kinds; round 4). kindKnown: the kind
// (or null), undefined while the chunk's table is being asked for, NO_WORKER when there is no worker (look it up here)
export const NO_WORKER = Symbol('no worker');
const KINDS = new Map(), ASKED = new Set(), kkey = (cx, cz) => cx * 1048576 + cz;
export function noteKinds(cx, cz, kinds) { if (!kinds) return; if (KINDS.size > 6000) KINDS.delete(KINDS.keys().next().value); KINDS.set(kkey(cx, cz), kinds); }
export function chunkKinds(cx, cz) { return KINDS.get(kkey(cx, cz)) || null; }
export function kindKnown(g, x, z) {
  x = Math.floor(x); z = Math.floor(z);
  const cx = x >> 4, cz = z >> 4, k = kkey(cx, cz), t = KINDS.get(k);
  if (t) return t[(x & 15) + ((z & 15) << 4)] ?? null;
  if (ASKED.has(k)) return undefined;
  if (!sites.kinds(g, cx, cz, (r) => { ASKED.delete(k); noteKinds(cx, cz, r); })) return NO_WORKER;
  ASKED.add(k); return undefined;
}
// known: the structure kind at (x, z) already looked up elsewhere (the sites worker: populate.js, round 4), else undefined
export function spotPlace(g, x, z, ctx, known = undefined) {
  if (ctx.structure !== undefined) return ctx;
  const t0 = performance.now(), dim = ctx.dim, col = dim === 0 ? g.gen?.column?.(x, z) : null;
  g.budget?.rec?.('spot.column', performance.now() - t0, true);   // (round 4: ent.sp.ctx reached 105-182 ms on debian; which half)
  if (known !== undefined) { ctx.biome = col?.biome ?? g.gen?.biomeAt?.(dim, x, z); ctx.structure = known; ctx.slimeChunk = slimeChunk(x, z, g.seed); return ctx; }
  const t1 = performance.now(), st = g.gen?.structureAt?.(dim, x, z); g.budget?.rec?.('spot.structure', performance.now() - t1, true);
  ctx.biome = col?.biome ?? g.gen?.biomeAt?.(dim, x, z); ctx.structure = st ? (typeof st === 'string' ? st : st.kind || st.type) : null;
  ctx.slimeChunk = slimeChunk(x, z, g.seed);
  return ctx;
}

// Danger grows with distance from where you woke and with depth below the surface. Around spawn the world is
// gentle: no hostiles within ~200 blocks (even at night), a trickle up to ~600, full strength from ~3 km out or
// a few hundred blocks down, and beyond that mobs get tougher. 0 = safe, 1 = normal, up to 3 = brutal.
export function dangerAt(g, x, y, z) {
  const sp = g.worldSpawn || [0, 64, 0];
  const d = Math.hypot(x - sp[0], z - sp[2]);
  const surf = g.gen?.lodSample ? g.gen.lodSample(g.world.dim, x, z).h : sp[1];
  const depth = Math.max(0, surf - y);
  if (g.world.dim !== 0) return 1 + Math.min(2, d / 4000);                 // other realms are dangerous from the start
  const reach = d < 200 ? 0 : Math.min(1, (d - 200) / 2800);              // 0 at the spawn ring, 1 at 3 km
  const deep = Math.min(1, depth / 400);                                    // 0 at the surface, 1 at 400 down
  const far = d > 3000 ? Math.min(1, (d - 3000) / 12000) : 0;               // beyond 3 km and far below: harder still
  const below = depth > 400 ? Math.min(1, (depth - 400) / 2000) : 0;
  return Math.min(3, Math.max(reach, deep) + far + below);
}

// the place field's say on a monster spawn here (HOOKS.spawnMul; 1 when nothing is registered = classic)
export function spawnMul(g, x, y, z) { let m = 1; for (const f of HOOKS.spawnMul) { const v = f(g, x, y, z); if (v > 0) m *= v; } return m; }

export function spawnTick(E, opts = {}) {
  const g = E.game, w = g.world, p = g.player, rand = opts.rand || Math.random;
  const onlyNew = !!opts.onlyNew;
  if (!onlyNew) E._spawnsDelegated = true;
  E._spT = (E._spT || 0) + 1;
  if (E._spT < (onlyNew ? 40 : CAPS.every)) return 0;
  E._spT = 0;
  const t00 = g.tickBy ? performance.now() : 0;
  const dim = w.dim, key = DIM_KEY[dim] || 'overworld', T = SPAWNS[key] || {};
  // classic per-player caps, scaled by the loaded area (classic: cap x chunks / 289); danger still thins hostiles near spawn
  const rd = Math.max(2, Math.min(16, g.settings?.rd ?? 8)), chunks = (2 * rd + 1) ** 2, area = Math.min(1, chunks / 289);
  const kind = e => (e.def.hostile ? 'monster' : e.def.ai === 'fish' ? 'water_ambient' : e.def.ambient ? 'ambient' : e.def.aquatic || /squid|dolphin|inkling|tidesong/.test(e.type) ? 'water' : 'creature');
  const count = { monster: 0, creature: 0, water: 0, water_ambient: 0, ambient: 0 }; for (const e of E.list) if (!e.dead) count[kind(e)]++;
  const hostile = count.monster, passive = count.creature;
  const hostCap = Math.round(CAPS.monster * area * (dim === 0 ? Math.max(0.15, Math.min(1, dangerAt(g, p.pos.x, p.pos.y, p.pos.z))) : 1));
  let made = 0;
  // nothing to do when every category is full: no spot searches, no biome lookups (the cost at sea and in caves)
  const full = c => (c === 'monster' ? hostile >= hostCap : c === 'creature' ? passive >= CAPS.creature * area : c === 'water' ? count.water + count.water_ambient >= (CAPS.water + CAPS.water_ambient) * area : count.ambient >= CAPS.ambient * area);
  if (!onlyNew && ['monster', 'creature', 'water', 'ambient'].every(full)) return 0;
  // the attempts' cost by part into tickBy (ent.sp.spot / ctx / make; performance round 3): ent.spawning was 3.5 ms a tick on debian
  const TB = g.tickBy, BG = g.budget, lapT = TB ? (k, t0) => { const t = performance.now(); TB['ent.sp.' + k] = (TB['ent.sp.' + k] || 0) + t - t0; BG?.rec('ent.sp.' + k, t - t0, true); return t; } : (k, t0) => t0;   // (and into the budget report: round 4)
  if (TB) lapT('head', t00);
  for (let attempt = 0; attempt < (onlyNew ? 1 : CAPS.attempts(chunks)); attempt++) {
    const a = rand() * 6.283, r = 24 + rand() * 32;
    const x = Math.floor(p.pos.x + Math.cos(a) * r), z = Math.floor(p.pos.z + Math.sin(a) * r);
    let tq = TB ? performance.now() : 0;
    if (!w.loadedAt(x, z)) { lapT('pre', tq); continue; }
    if (E.list.filter(e => Math.abs(e.pos.x - x) < 24 && Math.abs(e.pos.z - z) < 24 && Math.abs(e.pos.y - p.pos.y) < 32).length >= 6) { lapT('pre', tq); continue; }
    tq = lapT('pre', tq);
    const spot = findSpot(g, x, z, rand); tq = lapT('spot', tq); if (!spot) continue;
    if (dim === 0 && !w.loadedAt(x, z, spot.y + 1)) continue;
    const ctx = spotLight(g, x, z, spot); tq = lapT('ctx', tq);   // the place (biome, structure) only once the attempt can still spawn
    let cat = spot.water ? 'water' : spot.lava ? 'lava' : ctx.dark ? 'monster' : 'creature';
    if (!spot.water && !spot.lava && cat && T.ambient && rand() < CAPS.ambientShare) cat = 'ambient';   // bats under ground, birds by day, owls and fireflies by night (rows choose by cave / biome)
    const danger = dangerAt(g, x, spot.y + 1, z);
    // monsters thin out toward spawn: none at danger 0, all at danger >= 1 (cages and bosses spawn elsewhere)
    // a home's good field keeps monsters off a little beyond its light, a dark field draws them (src/magic/aura.js)
    if (cat === 'monster' && rand() > Math.min(1, danger * spawnMul(g, x, spot.y + 1, z))) cat = null;
    // the place's structure kind from the sites worker's chunk table (round 4: a cold structureAt here was spot.structure
    // 128 ms on debian); an attempt in a chunk whose table is on its way is let go
    const kn = dim === 0 ? kindKnown(g, x, z) : NO_WORKER; if (kn === undefined) continue;
    const known = kn === NO_WORKER ? undefined : kn;
    if (cat === 'creature' && (spot.cave || ctx.night || dim !== 0)) cat = spotPlace(g, x, z, ctx, known).structure ? 'monster' : null;
    if (!cat || !T[cat]) continue;
    if (cat === 'monster' && hostile + made >= hostCap) continue;
    if (cat === 'creature' && (passive >= CAPS.creature * area || (g.ticks || 0) % CAPS.creatureEvery > CAPS.every)) continue;   // classic: animals mostly come with new land (chunk spawns), a top-up every 400 ticks
    if (cat === 'water' && count.water + count.water_ambient >= (CAPS.water + CAPS.water_ambient) * area) continue;
    if (cat === 'ambient' && count.ambient >= CAPS.ambient * area) continue;
    ctx.cat = cat; ctx.danger = danger;
    spotPlace(g, x, z, ctx, known);
    const pick = pickSpawn(T[cat], ctx, rand); tq = lapT('ctx', tq);
    if (!pick || (onlyNew && pick.base)) continue;
    if (pick.entry.cap && E.list.filter(e => e.type === pick.type && Math.hypot(e.pos.x - x, e.pos.y - spot.y, e.pos.z - z) < (pick.entry.capR || 48)).length >= pick.entry.cap) continue;
    let px = x, pz = z;
    for (let k = 0; k < pick.n; k++) {
      // classic pack: each member walks up to 6 from the last and must find its own floor and room (balance.js PACK_SPREAD)
      if (k) { px += Math.floor(rand() * PACK_SPREAD) - Math.floor(rand() * PACK_SPREAD); pz += Math.floor(rand() * PACK_SPREAD) - Math.floor(rand() * PACK_SPREAD); }
      const fy = spot.y, under = w.get(px, fy, pz), a0 = w.get(px, fy + 1, pz), a1 = w.get(px, fy + 2, pz);
      if (k && !(under > 0 && BLOCKS[under]?.solid && !BLOCKS[under].liquid && (a0 === 0 || (a0 > 0 && !BLOCKS[a0].solid && !BLOCKS[a0].liquid)) && (a1 === 0 || (a1 > 0 && !BLOCKS[a1].solid)))) continue;
      if (k && pick.entry && !pick.entry.anyLight && cat === 'monster' && w.blockLightAt?.(px, fy + 1, pz) > SPAWN_MAX_BLOCK_LIGHT) continue;
      if (pick.entry.room > 2 && !headroom(w, px, fy + 1, pz, pick.entry.room)) continue;   // a tall one needs the room to stand
      const sx = px + 0.5, sz = pz + 0.5;
      const tm = TB ? performance.now() : 0;
      const e = E.spawn(pick.type, sx, spot.y + 1, sz);
      if (e) {
        made++; e.def.onSpawn?.(E, e, ctx);
        // past normal danger, hostiles come tougher: more health, harder hits, a chance of armour-like ward
        if (e.def.hostile && danger > 1) { const m = dangerMul(danger); e.health = Math.round(e.health * m); e.dmgMul = m; if (rand() < (danger - 1) * DANGER.wardChance) e.fx?.add('ward', 1, 1e9); }
      }
      lapT('make', tm);
    }
  }
  return made;
}

system({ name: 'spawns', tick(g) { if (g.entities && !g.entities._spawnsDelegated) spawnTick(g.entities, { onlyNew: true }); } });
