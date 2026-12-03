// WP3 farming: crop growth (light 9+, hydrated farmland within 4), trampling, bone meal, the composter,
// saplings of every wood, leaf decay, mushroom/vine/bamboo/kelp growth, cake, berry picking and food
// effects (saturation, bowls, poisoning). Node-safe: no three.js, no document; tests drive it with
// test/fakeworld.mjs. Ids come from src/content/farming.js, which calls install() after registering.
import { BLOCKS, ITEMS, BY_NAME as B } from './blocks.js';
import { system, HOOKS, UI_SCREENS, BE_TYPES } from './registry.js';
import { EFFECTS } from './effects.js';
import { mulberry, seedFromString } from './noise.js';
import { speciesFor, PROFILES } from './flora/species.js';
import { growTree } from './flora/grow.js';
import { FAMILY } from './flora/materials.js';
import { extraBoneMeal } from './flora/interact.js';   // every other plant type (flowers, tufts, mushrooms, vines, bushes)

// ---------- tables ----------
// crop kind -> rules. scale converts the genre's per-age odds to our 4-stage ids (8 ages -> 0.5).
export const CROP_KINDS = {
  wheat: { soil: 'farmland', scale: 0.5, light: 9, bm: 'ages8' },
  carrots: { soil: 'farmland', scale: 0.5, light: 9, bm: 'ages8' },
  potatoes: { soil: 'farmland', scale: 0.5, light: 9, bm: 'ages8' },
  beetroots: { soil: 'farmland', scale: 2 / 3, light: 9, bm: 'beet' },
  melon_stem: { soil: 'farmland', scale: 0.5, light: 9, bm: 'ages8', fruit: 'melon' },
  pumpkin_stem: { soil: 'farmland', scale: 0.5, light: 9, bm: 'ages8', fruit: 'pumpkin' },
  bramble: { soil: 'ground', fixed: 0.2, light: 9, bm: 'one' },
  cocoa: { soil: 'log', fixed: 0.2, light: 0, bm: 'one' },
  cinder_bulbs: { soil: 'ashsoil', fixed: 0.1, light: 0, bm: null },
};
export const CROP = [];        // block id -> { kind, stage, stages, base }
function buildCropTable() {
  CROP.length = 0;
  const add = (base, n, kind) => { for (let s = 0; s < n; s++) CROP[base + s] = { kind, stage: s, stages: n, base, rule: CROP_KINDS[kind] }; };
  add(B.wheat_0, 4, 'wheat'); add(B.carrots_0, 4, 'carrots'); add(B.potatoes_0, 4, 'potatoes'); add(B.beetroots_0, 4, 'beetroots');
  add(B.melon_stem_0, 4, 'melon_stem'); add(B.pumpkin_stem_0, 4, 'pumpkin_stem'); add(B.bramble_bush_0, 4, 'bramble');
  add(B.cocoa_0, 3, 'cocoa'); add(B.cinder_bulbs_0, 4, 'cinder_bulbs');
}

// composting odds by item (the genre's five tiers); level 0 always takes a layer
export const COMPOST = {};
function buildCompost() {
  const set = (names, p) => { for (const n of names) if (B[n] !== undefined) COMPOST[B[n]] = p; };
  set(['wheat_seeds', 'beetroot_seeds', 'melon_seeds', 'pumpkin_seeds', 'tall_grass', 'kelp', 'dried_kelp', 'bramble_berries', 'oak_sapling', 'rooted_seedling', 'wood_fern', 'withered_shrub'], 0.3);
  set(['melon_slice', 'reed_stalk', 'cactus', 'hanging_vines', 'bamboo'], 0.5);
  set(['wheat', 'carrot', 'potato', 'beetroot', 'apple', 'cocoa_beans', 'pumpkin', 'melon', 'red_mushroom', 'brown_mushroom', 'red_flower', 'yellow_flower', 'bluebell', 'meadow_daisy', 'pond_lily', 'glowcap', 'cinder_bulb', 'poisonous_potato'], 0.65);
  set(['baked_potato', 'bread', 'cookie', 'straw_bale', 'cap_block'], 0.85);
  set(['cake_0', 'pumpkin_pie'], 1);
  for (const d of BLOCKS) if (d && (d.leaves || /_leaves(_\d+)?$/.test(d.name)) && COMPOST[d.id] === undefined) COMPOST[d.id] = 0.3;
  for (const d of Object.values(ITEMS)) if (d && (d.saplingOf || d.floraSapling) && COMPOST[d.id] === undefined) COMPOST[d.id] = 0.3;
}
export const compostChance = id => COMPOST[id] || 0;
// returns the new level (0-7) after offering one compostable item at `level`
export function composterAdd(level, chance, rng = Math.random) {
  if (!(chance > 0) || level >= 7) return level;
  if (level === 0 || rng() < chance) return level + 1;
  return level;
}

// ---------- world queries ----------
export const isWater = id => id === B.water || (id > 0 && !!BLOCKS[id] && (BLOCKS[id].water === true || (BLOCKS[id].liquid && BLOCKS[id].name.startsWith('water'))));
export const isFarmland = id => id === B.farmland || id === B.farmland_wet;
export const isLog = id => id > 0 && !!BLOCKS[id] && !BLOCKS[id].leaves && /_log$/.test(BLOCKS[id].name);
export const isLeaves = id => id > 0 && !!BLOCKS[id] && (BLOCKS[id].leaves === true || /_leaves(_\d+)?$/.test(BLOCKS[id].name));
const isSoil = id => id === B.grass || id === B.dirt || isFarmland(id) || id === B.snowy_grass || id === B.moss_block || id === B.leaf_litter || id === B.mud;

// light level 0-15 at a voxel: the engine's value when the World exposes one (world.lightAt), else open
// sky = 15 (crops grow at night under the sky, as in the genre) and otherwise the nearest emitter minus
// its taxicab distance (no occlusion; a cheap estimate used only under cover).
export function lightAt(world, x, y, z) {
  if (world.lightAt) { const v = world.lightAt(x, y, z); if (v >= 0) return v; }
  if (world.skyExposed(x, y, z)) return 15;
  let best = 0;
  for (let dy = -6; dy <= 6; dy++) for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
    const m = Math.abs(dx) + Math.abs(dy) + Math.abs(dz); if (m > 6) continue;
    const b = world.get(x + dx, y + dy, z + dz);
    if (b > 0 && BLOCKS[b]?.light) { const v = BLOCKS[b].light - m; if (v > best) { best = v; if (best >= 14) return best; } }
  }
  return best;
}
// farmland is hydrated by water within 4 blocks horizontally, at its level or one above (or by rain)
export function hydrated(world, x, y, z, game) {
  for (let dy = 0; dy <= 1; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (isWater(world.get(x + dx, y + dy, z + dz))) return true;
  const wx = game?.weather;
  if (wx && (wx.raining === true || wx.state === 'rain' || wx.state === 'thunder') && world.skyExposed(x, y + 1, z)) return true;
  return false;
}
// the genre's growth points: 1 + soil under the 3x3 (dry 1, wet 3, side cells quartered), halved for
// crops of the same kind on both axes or on a diagonal
export function growthPoints(world, x, y, z, id) {
  const kind = CROP[id]?.kind;
  let f = 1;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const s = world.get(x + dx, y - 1, z + dz);
    let g = s === B.farmland_wet ? 3 : s === B.farmland ? 1 : 0;
    if (dx || dz) g /= 4;
    f += g;
  }
  const same = (dx, dz) => CROP[world.get(x + dx, y, z + dz)]?.kind === kind;
  const ew = same(-1, 0) || same(1, 0), ns = same(0, -1) || same(0, 1);
  if ((ew && ns) || same(-1, -1) || same(1, -1) || same(1, 1) || same(-1, 1)) f /= 2;
  return f;
}
export const growChance = (points, scale = 1) => scale / (Math.floor(25 / points) + 1);

// ---------- random ticks ----------
const RT = [];                     // block id -> (game, x, y, z, id, rng) => true when handled
const rand = () => Math.random();
function setB(game, x, y, z, id) { game.world.set(x, y, z, id); }
function drop(game, id, n, x, y, z) { if (id && n > 0) game.entities?.dropItem?.(id, n, x + 0.5, y + 0.5, z + 0.5); }

export function cropTick(game, x, y, z, id, rng = rand) {
  const w = game.world, c = CROP[id]; if (!c) return false;
  const r = c.rule, below = w.get(x, y - 1, z);
  if (r.soil === 'farmland' && !isFarmland(below)) return true;
  if (r.soil === 'ashsoil' && below !== B.ashsoil) return true;
  if (r.soil === 'log' && !cocoaSupport(w, x, y, z)) return true;
  if (r.light && lightAt(w, x, y, z) < r.light) return true;
  const p = r.fixed ?? growChance(growthPoints(w, x, y, z, id), r.scale);
  if (c.stage < c.stages - 1) { if (rng() < p) setB(game, x, y, z, id + 1); }
  else if (r.fruit && rng() < p) {
    const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][(rng() * 4) | 0];
    const fruit = B[r.fruit], here = w.get(x + dx, y, z + dz), ground = w.get(x + dx, y - 1, z + dz);
    const nearFruit = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => w.get(x + a, y, z + b) === fruit);
    if (!nearFruit && here === 0 && (isSoil(ground) || ground === B.sand)) setB(game, x + dx, y, z + dz, fruit);
  }
  return true;
}
const JUNGLE = new Set(['canopy', 'mahogany', 'kapok']);
function cocoaSupport(w, x, y, z) {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const d = BLOCKS[w.get(x + dx, y, z + dz)]; if (d && isLog(d.id) && JUNGLE.has(d.family || d.name.replace(/_log$/, ''))) return true; }
  return false;
}
export function farmlandTick(game, x, y, z, id, rng = rand) {
  const w = game.world, above = w.get(x, y + 1, z);
  if (above > 0 && BLOCKS[above]?.solid && BLOCKS[above]?.opaque) { setB(game, x, y, z, B.dirt); return true; }
  if (hydrated(w, x, y, z, game)) { if (id !== B.farmland_wet) setB(game, x, y, z, B.farmland_wet); }
  else if (id === B.farmland_wet) { if (rng() < 1 / 7) setB(game, x, y, z, B.farmland); }
  else if (!CROP[above] || CROP[above].rule.soil !== 'farmland') setB(game, x, y, z, B.dirt);
  return true;
}
function saplingTick(game, x, y, z, id, rng = rand) {
  if (lightAt(game.world, x, y + 1, z) >= 9 && rng() < 1 / 14) growSapling(game, x, y, z, rng);
  return true;
}
function bambooTick(game, x, y, z, id, rng = rand) {
  const w = game.world;
  if (w.get(x, y + 1, z) !== 0 || lightAt(w, x, y + 1, z) < 9 || rng() > 1 / 3) return true;
  if (id === B.bamboo_shoot) { setB(game, x, y, z, B.bamboo); return true; }
  let h = 1; while (h < 16 && w.get(x, y - h, z) === B.bamboo) h++;
  if (h < 12 + (Math.abs(x * 31 + z * 17) % 5)) setB(game, x, y + 1, z, B.bamboo);
  return true;
}
function kelpTick(game, x, y, z, id, rng = rand) {
  const w = game.world;
  if (!isWater(w.get(x, y + 1, z)) || rng() > 0.14) return true;
  let h = 1; while (h < 26 && w.get(x, y - h, z) === B.kelp) h++;
  if (h < 2 + (Math.abs(x * 13 + z * 7) % 24)) setB(game, x, y + 1, z, B.kelp);
  return true;
}
function mushroomTick(game, x, y, z, id, rng = rand) {
  const w = game.world;
  if (rng() > 1 / 25) return false;
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (w.get(x + dx, y + dy, z + dz) === id && ++n >= 5) return true;
  const tx = x + ((rng() * 3) | 0) - 1, ty = y + ((rng() * 2) | 0) - ((rng() * 2) | 0), tz = z + ((rng() * 3) | 0) - 1;
  const g = w.get(tx, ty - 1, tz);
  if (w.get(tx, ty, tz) === 0 && g > 0 && BLOCKS[g].solid && BLOCKS[g].opaque && !w.skyExposed(tx, ty, tz) && lightAt(w, tx, ty, tz) < 13) setB(game, tx, ty, tz, id);
  return true;
}
function vineTick(game, x, y, z, id, rng = rand) {
  const w = game.world;
  if (rng() > 0.25 || w.get(x, y - 1, z) !== 0) return false;
  let len = 1; while (len < 9 && w.get(x, y + len, z) === id) len++;
  if (len < 8) setB(game, x, y - 1, z, id);
  return true;
}

// ---------- bone meal ----------
const ri = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
// stage after one dose for a crop at stage s (4 stage ids standing for the genre's 8 or 4 ages)
export function boneMealStage(kind, s, stages, rng = rand) {
  const bm = CROP_KINDS[kind]?.bm;
  if (bm === 'ages8') return Math.min(stages - 1, Math.floor(Math.min(7, s * 2 + ri(rng, 2, 5)) / 2));
  if (bm === 'beet') return Math.min(stages - 1, s + Math.floor(ri(rng, 2, 5) / 3));
  if (bm === 'one') return Math.min(stages - 1, s + 1);
  return s;
}
// returns true when the dose was used up
export function applyBoneMeal(game, x, y, z, rng = rand) {
  const w = game.world, id = w.get(x, y, z), d = BLOCKS[id], c = CROP[id];
  if (c) {
    if (!c.rule.bm) return false;
    if (c.stage < c.stages - 1) { setB(game, x, y, z, c.base + boneMealStage(c.kind, c.stage, c.stages, rng)); return true; }
    if (c.rule.fruit) { cropTick(game, x, y, z, id, () => 0); return true; }
    return false;
  }
  if (d?.saplingOf || id === B.oak_sapling) { if (rng() < 0.45) growSapling(game, x, y, z, rng); return true; }
  if (id === B.bamboo || id === B.bamboo_shoot) { let top = y; while (w.get(x, top + 1, z) === B.bamboo) top++; if (w.get(x, top + 1, z) !== 0) return false; if (id === B.bamboo_shoot && top === y) setB(game, x, y, z, B.bamboo); for (let k = 1; k <= ri(rng, 1, 2); k++) if (w.get(x, top + k, z) === 0) setB(game, x, top + k, z, B.bamboo); return true; }
  if (id === B.kelp) { let top = y; while (w.get(x, top + 1, z) === B.kelp) top++; if (!isWater(w.get(x, top + 1, z))) return false; setB(game, x, top + 1, z, B.kelp); return true; }
  if (id === B.grass && w.get(x, y + 1, z) === 0) {
    for (let k = 0; k < 64; k++) {
      let px = x, py = y + 1, pz = z;
      for (let s = 0; s < k / 16; s++) { px += ri(rng, -1, 1); py += ri(rng, -1, 1) * ri(rng, 0, 2) >> 1; pz += ri(rng, -1, 1); }
      if (w.get(px, py - 1, pz) === B.grass && w.get(px, py, pz) === 0) setB(game, px, py, pz, rng() < 0.125 ? (rng() < 0.5 ? B.red_flower : B.yellow_flower) : B.tall_grass);
    }
    return true;
  }
  return extraBoneMeal(game, x, y, z, rng);
}

// ---------- saplings and trees ----------
export const SAPLING_OF_LEAVES = [];   // leaves block id -> sapling id (block or flora item) for drops
const CORE_WOOD = {};                  // wood -> { log, leaves, sapling }
export function buildSaplings() {   // again on the first tick: flora woods register after this content
  for (const [wood, log, leaves] of [['birch', 37, 38], ['pine', 40, 41], ['amberwood', 137, 138], ['duskwood', 140, 141], ['canopy', 143, 144], ['gloam', 180, 181], ['elder', 182, 183], ['veil', 184, 185]]) {
    CORE_WOOD[wood] = { log, leaves, sapling: B[wood + '_sapling'] };
    SAPLING_OF_LEAVES[leaves] = B[wood + '_sapling'];
  }
  CORE_WOOD.oak = { log: B.oak_log, leaves: B.oak_leaves, sapling: B.oak_sapling };
  SAPLING_OF_LEAVES[B.oak_leaves] = B.oak_sapling;
  for (const d of BLOCKS) if (d?.leaves && d.family && B[d.family + '_sapling'] !== undefined && !SAPLING_OF_LEAVES[d.id]) SAPLING_OF_LEAVES[d.id] = B[d.family + '_sapling'];
  // main.js breakBlock can read this instead of always dropping oak saplings (see the WP3 hook note)
  for (const [lv, s] of SAPLING_OF_LEAVES.entries()) if (s && BLOCKS[lv]) BLOCKS[lv].saplingDrop = s;
}
export const leafSapling = id => SAPLING_OF_LEAVES[id] ?? (BLOCKS[id]?.family && B[BLOCKS[id].family + '_sapling']) ?? B.oak_sapling;
const spCache = new Map();
// a species of the world's flora generator whose wood is `fam`, so saplings grow the trees the world has
export function speciesForFamily(seed, fam) {
  const k = seed + '|' + fam;
  if (spCache.has(k)) return spCache.get(k);
  let found = null;
  outer: for (const kind of Object.keys(PROFILES)) {
    if (!PROFILES[kind].trees?.some(t => t[2].includes(fam))) continue;
    for (let v = 0; v < 8; v++) { const S = speciesFor(seed, kind, {}, v); if (S && S.family === fam && S.log && S.shape !== 'giant') { found = S; break outer; } }
  }
  if (found || FAMILY.oak || Object.keys(FAMILY).length) spCache.set(k, found);   // do not cache before flora registered
  return found;
}
export function saplingFamily(game, x, y, z) {
  const id = game.world.get(x, y, z), d = BLOCKS[id];
  if (id === B.oak_sapling) return 'oak';
  if (d?.saplingOf === 'flora') return game.blockEntities?.get(game.beKey?.(x, y, z))?.family || 'oak';
  return d?.saplingOf || null;
}
export function growSapling(game, x, y, z, rng = rand) {
  const w = game.world, fam = saplingFamily(game, x, y, z); if (!fam) return false;
  for (let k = 1; k <= 4; k++) { const b = w.get(x, y + k, z); if (b !== 0 && !isLeaves(b)) return false; }
  const S = speciesForFamily(game.seed ?? 1, fam);
  const edits = [[x, y, z, 0]];
  if (S) {
    const r = mulberry(seedFromString(`${x},${y},${z}`) ^ ((rng() * 1e9) | 0));
    growTree((tx, ty, tz, id) => edits.push([tx, ty, tz, id]), (tx, ty, tz) => (tx === x && ty === y && tz === z ? 0 : w.get(tx, ty, tz)), x, y, z, S, r);
  } else {
    const f = CORE_WOOD[fam] || (FAMILY[fam] ? { log: FAMILY[fam].log, leaves: FAMILY[fam].leaves } : CORE_WOOD.oak);
    simpleTree(w, edits, x, y, z, f.log, f.leaves, fam === 'pine' ? 'cone' : fam === 'canopy' ? 'tall' : 'round', rng);
  }
  game.blockEntities?.delete?.(game.beKey?.(x, y, z));
  w.setMany(edits);
  return true;
}
function simpleTree(w, edits, x, y, z, log, leaves, shape, rng) {
  const h = shape === 'tall' ? ri(rng, 8, 12) : ri(rng, 4, 6);
  for (let k = 0; k < h; k++) edits.push([x, y + k, z, log]);
  const top = y + h;
  for (let dy = -3; dy <= 1; dy++) {
    const r = shape === 'cone' ? Math.max(0, 2 - Math.floor((dy + 3) / 2)) : dy >= 0 ? 1 : 2;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) === r && Math.abs(dz) === r && r > 0 && rng() < 0.5) continue;
      if ((dx || dz || dy >= 0) && w.get(x + dx, top + dy, z + dz) === 0) edits.push([x + dx, top + dy, z + dz, leaves]);
    }
  }
}

// ---------- leaf decay ----------
// a leaf survives while a log is reachable through leaves within 6 steps (the genre's distance 7 rule)
export function logWithin(world, x, y, z, max = 6) {
  const seen = new Set([x + ',' + y + ',' + z]); let q = [[x, y, z]];
  for (let d = 1; d <= max && q.length; d++) {
    const nq = [];
    for (const [cx, cy, cz] of q) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = cx + dx, ny = cy + dy, nz = cz + dz, k = nx + ',' + ny + ',' + nz;
      if (seen.has(k)) continue; seen.add(k);
      const b = world.get(nx, ny, nz);
      if (b < 0 || isLog(b)) return true;     // unloaded counts as supported: never decay across a section edge
      if (isLeaves(b)) nq.push([nx, ny, nz]);
    }
    q = nq;
  }
  return false;
}
export function decayLeaf(game, x, y, z, rng = rand) {
  const id = game.world.get(x, y, z); if (!isLeaves(id)) return false;
  setB(game, x, y, z, 0);
  const s = leafSapling(id);
  if (rng() < (BLOCKS[id].name === 'canopy_leaves' ? 0.025 : 0.05)) drop(game, s, 1, x, y, z);
  if (id === B.oak_leaves && rng() < 0.005) drop(game, B.apple, 1, x, y, z);
  if (rng() < 0.02) drop(game, B.stick, ri(rng, 1, 2), x, y, z);
  return true;
}

// ---------- composter ----------
export function composterLevel(id) { return id === B.composter ? 0 : BLOCKS[id]?.compost ?? -1; }
const composterId = l => (l === 0 ? B.composter : B['composter_' + l]);
export function useComposter(game, x, y, z, stack, rng = rand) {
  const w = game.world, lvl = composterLevel(w.get(x, y, z)); if (lvl < 0) return false;
  const p = game.player;
  if (lvl === 8) { setB(game, x, y, z, B.composter); drop(game, B.bone_meal, 1, x, y + 0.6, z); game.audio?.play?.('pop'); return true; }
  const ch = stack ? compostChance(stack.id) : 0;
  if (lvl >= 7 || !ch) return false;
  const nl = composterAdd(lvl, ch, rng);
  if (p && p.mode !== 'creative') p.consumeHeld?.();
  game.particles?.burst?.(x + 0.5, y + 1, z + 0.5, 0x6aa040, 6, 0.1);
  if (nl !== lvl) { setB(game, x, y, z, composterId(nl)); if (nl === 7) game.schedule?.(x, y, z, 20, 'compost'); }
  return true;
}

// ---------- food ----------
export const poisonName = () => (EFFECTS.poison ? 'poison' : 'decay');      // WP4 owns poison; decay is the stand-in
export const hungerName = () => (EFFECTS.hunger ? 'hunger' : 'queasy');
export function onEat(game, id, prevSat, rng = rand) {
  const d = ITEMS[id], p = game.player; if (!d || !p) return;
  if (d.sat !== undefined && prevSat !== undefined) p.saturation = Math.min(p.food, prevSat + d.food * d.sat * 2);
  if (d.bowl && p.mode !== 'creative') { if (p.give(B.bowl, 1) > 0) game.entities?.dropItem?.(B.bowl, 1, p.pos.x, p.pos.y + 1, p.pos.z); }
  if (d.name === 'honey_bottle' && B.glass_bottle !== undefined) p.give(B.glass_bottle, 1);
  for (const [eff, lvl, t, ch] of d.poison || []) if (rng() < ch) p.fx?.add(eff === 'poison' ? poisonName() : eff === 'hunger' ? hungerName() : eff, lvl, t);
  for (const c of d.cures || []) if (p.fx?.on) delete p.fx.on[c === 'poison' ? poisonName() : c];
}
// cake: one bite per use (2 hunger, 0.1 modifier), 7 bites
export function eatCake(game, x, y, z) {
  const w = game.world, id = w.get(x, y, z), b = BLOCKS[id]?.cake, p = game.player;
  if (b === undefined || !p || (p.food >= 20 && p.mode !== 'creative')) return false;
  p.food = Math.min(20, p.food + 2); p.saturation = Math.min(p.food, p.saturation + 0.4);
  setB(game, x, y, z, b >= 6 ? 0 : id + 1);
  game.audio?.play?.('eat'); if (game.ui) game.ui.lastStats = null;
  return true;
}
export function pickBerries(game, x, y, z, rng = rand) {
  const id = game.world.get(x, y, z), c = CROP[id];
  if (!c || c.kind !== 'bramble' || c.stage < 2) return false;
  drop(game, B.bramble_berries, c.stage === 3 ? ri(rng, 2, 3) : ri(rng, 1, 2), x, y, z);
  setB(game, x, y, z, c.base + 1); game.audio?.play?.('pop');
  return true;
}

// ---------- trampling ----------
export function trample(game, x, y, z) {
  const w = game.world; if (!isFarmland(w.get(x, y, z))) return false;
  const a = w.get(x, y + 1, z);
  if (CROP[a] || (a > 0 && BLOCKS[a]?.shape === 'cross')) { const d = BLOCKS[a]; setB(game, x, y + 1, z, 0); for (const h of HOOKS.cropLost) h(game, x, y + 1, z); if (d.drop) drop(game, d.drop, 1, x, y + 1, z); }
  setB(game, x, y, z, B.dirt);
  return true;
}
// fall bookkeeping: anything heavier than the genre's 0.512 volume tramples when landing after
// falling more than half a block, with odds (fall - 0.5)
function landCheck(game, o, w, h, rng) {
  const st = o._wp3 ||= { top: o.pos.y, air: false };
  if (!o.onGround) { if (!st.air) { st.air = true; st.top = o.pos.y; } else st.top = Math.max(st.top, o.pos.y); return; }
  if (!st.air) return;
  st.air = false;
  const fall = st.top - o.pos.y;
  if (fall > 0.5 && w * w * h > 0.512 && rng() < fall - 0.5) {
    const fx = Math.floor(o.pos.x), fy = Math.floor(o.pos.y - 0.2), fz = Math.floor(o.pos.z);
    if (isFarmland(game.world.get(fx, fy, fz))) trample(game, fx, fy, fz);
  }
}

// ---------- planting from items ----------
function plantOn(game, hit, stack) {
  const d = ITEMS[stack.id], w = game.world; if (!hit) return false;
  const base = d.plants, kind = CROP[base]?.kind;
  if (kind === 'cocoa') {
    if (hit.n[1] !== 0 || !cocoaSupport(w, hit.x + hit.n[0], hit.y, hit.z + hit.n[2])) return false;
    const x = hit.x + hit.n[0], z = hit.z + hit.n[2]; if (w.get(x, hit.y, z) !== 0) return false;
    setB(game, x, hit.y, z, base);
    for (const h of HOOKS.sow) h(game, x, hit.y, z, base);
  } else {
    if (hit.n[1] !== 1 || w.get(hit.x, hit.y + 1, hit.z) !== 0) return false;
    const soil = CROP_KINDS[kind]?.soil;
    if (soil === 'farmland' && !isFarmland(hit.id)) return false;
    if (soil === 'ashsoil' && hit.id !== B.ashsoil) return false;
    if (soil === 'ground' && !isSoil(hit.id)) return false;
    setB(game, hit.x, hit.y + 1, hit.z, base);
    for (const h of HOOKS.sow) h(game, hit.x, hit.y + 1, hit.z, base);
  }
  game.audio?.place?.('grass');
  if (game.player?.mode !== 'creative') game.player?.consumeHeld?.();
  return true;
}
function plantSapling(game, hit, stack) {
  const w = game.world; if (!hit || hit.n[1] !== 1 || !isSoil(hit.id) || w.get(hit.x, hit.y + 1, hit.z) !== 0) return false;
  setB(game, hit.x, hit.y + 1, hit.z, B.rooted_seedling);
  const be = game.blockEntity?.(hit.x, hit.y + 1, hit.z, 'seedling'); if (be) be.family = ITEMS[stack.id].floraSapling;
  game.audio?.place?.('grass');
  if (game.player?.mode !== 'creative') game.player?.consumeHeld?.();
  return true;
}
function plantKelp(game, hit) {
  const w = game.world; if (!hit || hit.n[1] !== 1) return false;
  const tgt = w.get(hit.x, hit.y + 1, hit.z);
  if (!isWater(tgt) || !(BLOCKS[hit.id]?.solid || hit.id === B.kelp)) return false;
  setB(game, hit.x, hit.y + 1, hit.z, B.kelp);
  if (game.player?.mode !== 'creative') game.player?.consumeHeld?.();
  return true;
}
// what using `stack` on `hit` should do instead of eating it (shared with the eating shim below)
export function useOnBlock(game, hit, stack) {
  if (!hit || !stack) return false;
  const d = ITEMS[stack.id]; if (!d) return false;
  if (composterLevel(hit.id) >= 0 && !game.player?.sneak) return useComposter(game, hit.x, hit.y, hit.z, stack);
  if (d.plants !== undefined) return plantOn(game, hit, stack);
  if (d.floraSapling) return plantSapling(game, hit, stack);
  if (stack.id === B.kelp) return plantKelp(game, hit);
  if (stack.id === B.bone_meal) {
    const used = applyBoneMeal(game, hit.x, hit.y, hit.z);
    if (used) { game.particles?.burst?.(hit.x + 0.5, hit.y + 0.6, hit.z + 0.5, 0x8aff6a, 10, 0.15); if (game.player?.mode !== 'creative') game.player?.consumeHeld?.(); }
    return used;
  }
  return false;
}

// ---------- install ----------
let installed = false;
export function install() {
  if (installed) return; installed = true;
  buildCropTable(); buildCompost(); buildSaplings();
  EFFECTS.queasy ??= { glyph: 'ᛜ', color: '#7a9a3a' };
  for (const id of CROP.keys()) if (CROP[id] && CROP[id].kind !== 'wheat') RT[id] = cropTick;
  for (let s = 0; s < 4; s++) RT[B.wheat_0 + s] = cropTick;
  RT[B.farmland] = RT[B.farmland_wet] = farmlandTick;
  for (const d of BLOCKS) if (d?.saplingOf) RT[d.id] = saplingTick;
  RT[B.bamboo] = RT[B.bamboo_shoot] = bambooTick;
  RT[B.kelp] = kelpTick;
  RT[B.red_mushroom] = RT[B.brown_mushroom] = mushroomTick;
  for (const n of ['hanging_vines', 'hanging_vine', 'glow_vine']) if (B[n] !== undefined) RT[B[n]] = vineTick;
  // items: everything that plants, composts or fertilises goes through useOnBlock (item onUse runs before
  // block UIs in main.js use(), so composting a seed works too)
  const onUse = ({ game, hit, stack }) => { useOnBlock(game, hit, stack); };
  for (const d of Object.values(ITEMS)) if (d && !d.isBlock && (d.plants !== undefined || d.floraSapling || d.name === 'bone_meal')) d.onUse = onUse;
  // foods that plant (carrot, potato, berries): main.js can ask this before starting to eat (hook note)
  for (const d of Object.values(ITEMS)) if (d?.food && d.plants !== undefined) d.useOnBlock = ({ game, hit, stack }) => useOnBlock(game, hit, stack);
  BLOCKS[B.kelp].onUse = (o) => { if (o.hit !== undefined) onUse(o); };   // item path only (block path has no hit)
  for (let b = 0; b < 7; b++) BLOCKS[B.cake_0 + b].onUse = ({ x, y, z, game }) => { eatCake(game, x, y, z); };
  for (let s = 0; s < 4; s++) BLOCKS[B.bramble_bush_0 + s].onUse = ({ x, y, z, game }) => { pickBerries(game, x, y, z); };
  UI_SCREENS.composter = (game, be, x, y, z) => { useComposter(game, x, y, z, game.player?.held()); };
  BE_TYPES.seedling = () => ({ family: 'oak' });
  BLOCKS[B.rooted_seedling].onBreak = ({ x, y, z, game }) => {
    const fam = saplingFamily(game, x, y, z), it = B[fam + '_sapling'];
    if (game.player?.mode !== 'creative' && it !== undefined) drop(game, it, 1, x, y, z);
  };
  // extra harvest drops the single def.drop cannot express
  const extra = (base, fn) => { for (let s = 0; s < 4; s++) if (BLOCKS[base + s]) BLOCKS[base + s].onBreak = ({ x, y, z, game }) => { if (game.player?.mode !== 'creative') fn(game, x, y, z, s); }; };
  extra(B.beetroots_0, (g, x, y, z, s) => { if (s === 3) drop(g, B.beetroot_seeds, ri(Math.random, 1, 4), x, y, z); });
  extra(B.potatoes_0, (g, x, y, z, s) => { if (s === 3 && Math.random() < 0.02) drop(g, B.poisonous_potato, 1, x, y, z); });
  ITEMS[B.raw_chicken].poison ||= [['hunger', 1, 600, 0.3]];
  if (B.honey_bottle !== undefined) Object.assign(ITEMS[B.honey_bottle], { sat: ITEMS[B.honey_bottle].sat ?? 0.1, cures: ['poison'] });
  import('./recipes.js').then(addRecipes).catch(e => console.error('wp3 recipes', e));
}
export function addRecipes({ shaped, shapeless, SMELT, FUEL }) {
  const PL = [B.oak_planks, B.birch_planks, B.pine_planks].filter(x => x !== undefined);
  shapeless([B.bone], B.bone_meal, 3, 'wp3');
  shapeless([B.reed_stalk], B.sugar, 1, 'wp3');
  shapeless([B.melon_slice], B.melon_seeds, 1, 'wp3');
  shapeless([B.pumpkin], B.pumpkin_seeds, 4, 'wp3');
  shaped(['MMM', 'MMM', 'MMM'], { M: B.melon_slice }, B.melon, 1, 'wp3');
  shaped(['P P', ' P '], { P: PL }, B.bowl, 4, 'wp3');
  shapeless([B.beetroot, B.beetroot, B.beetroot, B.beetroot, B.beetroot, B.beetroot, B.bowl], B.beetroot_soup, 1, 'wp3');
  shapeless([B.red_mushroom, B.brown_mushroom, B.bowl], B.mushroom_stew, 1, 'wp3');
  shapeless([B.cooked_rabbit, B.carrot, B.baked_potato, B.brown_mushroom, B.bowl], B.rabbit_stew, 1, 'wp3');
  shapeless([B.pumpkin, B.sugar, B.egg], B.pumpkin_pie, 1, 'wp3');
  shaped(['WCW'], { W: B.wheat, C: B.cocoa_beans }, B.cookie, 8, 'wp3');
  shaped(['MMM', 'SES', 'WWW'], { M: B.milk_bucket, S: B.sugar, E: B.egg, W: B.wheat }, B.cake_0, 1, 'wp3');
  shaped([' G ', 'GCG', ' G '], { G: B.gold_ingot, C: B.carrot }, B.golden_carrot, 1, 'wp3');
  shaped([' I', 'I '], { I: B.iron_ingot }, B.shears, 1, 'wp3');
  shaped(['  S', ' ST', 'S T'], { S: B.stick, T: B.string }, B.fishing_rod, 1, 'wp3');
  shaped(['SS ', 'SS ', '  S'], { S: B.string }, B.lead, 2, 'wp3');
  shaped(['HH', 'HH'], { H: B.rabbit_hide }, B.leather, 1, 'wp3');
  Object.assign(SMELT, { [B.potato]: B.baked_potato, [B.raw_beef]: B.steak, [B.raw_rabbit]: B.cooked_rabbit, [B.silverfin]: B.cooked_silverfin, [B.rosefin]: B.cooked_rosefin, [B.kelp]: B.dried_kelp });
  FUEL[B.bamboo] = 0.25;
  for (const d of Object.values(ITEMS)) if (d && (d.saplingOf || d.floraSapling)) FUEL[d.id] = 0.5;
}

// ---------- the system ----------
export const farmingSystem = system({
  name: 'wp3.farming',
  randomTick(game, x, y, z, id) { const f = RT[id]; return f ? f(game, x, y, z, id) === true : false; },
  onNeighbor(game, x, y, z, old, b, isNb) {
    if (isNb || !isLog(old) || isLog(b) || !game.schedule) return;
    const w = game.world;
    for (let dy = -4; dy <= 4; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++)
      if (isLeaves(w.get(x + dx, y + dy, z + dz))) game.schedule(x + dx, y + dy, z + dz, 10 + ((Math.random() * 80) | 0), 'leafcheck');
  },
  onScheduled(game, x, y, z, kind) {
    if (kind === 'leafcheck') { if (isLeaves(game.world.get(x, y, z)) && !logWithin(game.world, x, y, z)) decayLeaf(game, x, y, z); }
    else if (kind === 'compost') { if (game.world.get(x, y, z) === B.composter_7) setB(game, x, y, z, B.composter_8); }
  },
  tick(game) {
    const p = game.player; if (!p) return;
    if (!game._wp3sap) { game._wp3sap = true; buildSaplings(); }
    if (!game._wp3eat && game.events?.on) { game._wp3eat = true; game.events.on('eat', id => onEat(game, id, game._wp3sat)); }
    game._wp3sat = p.saturation;
    const q = p.fx?.level?.('queasy'); if (q) p.exhaustion += 0.005 * q;
    if (!p.flying) landCheck(game, p, p.w || 0.6, p.h || 1.8, Math.random);
    for (const e of game.entities?.list || []) if (!e.def?.fly && !e.dead) landCheck(game, e, e.w, e.h, Math.random);
    eatingShim(game);
  },
});
// Until main.js asks items before starting to eat (see hooks), cancel the bite when a held food has a
// block or entity use under the crosshair (planting carrots, feeding animals), and do that use instead.
function eatingShim(game) {
  if (!game.eating || game.eating > 3 || !game.target) return;
  const s = game.player.held(), d = s && ITEMS[s.id]; if (!d?.food) return;
  const { hit, ent } = game.target();
  if (ent && d.onUseEntity) { game.eating = 0; d.onUseEntity({ game, ent, stack: s }); game.swing = 6; return; }
  if (hit && (d.plants !== undefined || composterLevel(hit.id) >= 0) && useOnBlock(game, hit, s)) { game.eating = 0; game.swing = 6; }
}
