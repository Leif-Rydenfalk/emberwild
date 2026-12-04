// Shaped and shapeless crafting, smelting and fuel. Mods push into RECIPES / SMELT at runtime.
import { craftProps, realItem, normalize, applyWoodLooks } from './itemprops.js';
import { BY_NAME as B, ITEMS } from './blocks.js';
import './gameplay_blocks.js';
import { balanceFuel, balanceSmelt } from './balance.js';
import { tag, ensureTags, isTagArray, familyOutput, planksOf, flowerDye, fuelFactor, craftedMaterial } from './materials.js';
import { addRecipes as addBuildingRecipes } from './building.js';
import { SMELT_XP, craftEnchant, grind } from './enchant.js';
import { TABLES as COOK } from './cooking.js';
import * as CLASSIC from './classic/parity.js';
import { HOOKS } from './registry.js';
import { tailCopy } from './magic/essence.js';

export const RECIPES = [];
export const SMELT = {};
export const FUEL = {};
// classic per-input cooking info { xp, s: stations } and per-output experience (src/classic/parity.js fills both)
export const SMELT_INFO = {};
export const SMELT_XP_BY_OUT = SMELT_XP;
COOK.info = SMELT_INFO; COOK.xp = SMELT_XP;

// Material tags (src/materials.js): a key value may be a tag array (tag('planks')): any member of the tag fits,
// the way the classic game accepts any planks, any cobble-like, any wool. Tag arrays are live id arrays, so
// older code that reads keys as id lists keeps working.
const PLANKS = tag('planks'), LOGS = tag('log'), COBBLE = tag('cobble'), WOOL = tag('wool'), COAL = tag('coal');

// Generic id lists written by packages (planks, logs, wool, coal) become tags at registration, and the classic
// "any X" ingredients of named outputs too; exact-id recipes stay exact (and win over tag recipes, see matchRecipe).
const TAGIFY_OUT = {
  kiln: { C: 'cobble' }, brewing_stand: { C: 'cobble' }, bow: { x: 'fibre' }, fishing_rod: { T: 'fibre' }, loom: { S: 'fibre' },
  candle: { S: 'fibre' }, composter: { S: 'wooden_slab' }, lectern: { S: 'wooden_slab' }, barrel: { S: 'wooden_slab' }, campfire: { C: 'coal', L: 'log' },
  stone_pickaxe: { M: 'cobble' }, stone_axe: { M: 'cobble' }, stone_shovel: { M: 'cobble' }, stone_sword: { M: 'cobble' }, stone_hoe: { M: 'cobble' }, smoke_oven: { L: 'log' },
};
function tagify(v) {
  if (!Array.isArray(v) || isTagArray(v)) return v;
  if (v.includes(B.oak_planks) && v.length > 1 && v.every(id => /_planks$/.test(ITEMS[id]?.name || ''))) return PLANKS;
  if (v.includes(B.oak_log) && v.length > 1 && v.every(id => /_log$/.test(ITEMS[id]?.name || ''))) return LOGS;
  if (v.includes(43) && v.includes(51)) return WOOL;
  if (v.includes(B.coal) && v.includes(B.charcoal) && v.length === 2) return COAL;
  return v;
}
function convert(key, out) {
  const t = TAGIFY_OUT[ITEMS[out]?.name];
  for (const k in key) { key[k] = tagify(key[k]); if (t?.[k]) key[k] = tag(t[k]); }
  return key;
}
// pattern: array of strings; key: char -> id or [ids] or tag; o.resolve(ids) -> output id (or null: no match)
const WOOD_SHAPE = { resolve(ids) { return familyOutput(this.out, ids); } };
const woodShape = (vals, out) => vals.includes(PLANKS) && /^(oak|wooden)_/.test(ITEMS[out]?.name || '') ? WOOD_SHAPE : null;
// classic patterns may carry blank border rows/columns (' # ' spyglass): trimmed, the grid is matched by its extent
function trimPattern(p) {
  const w = Math.max(...p.map(r => r.length)); let rows = p.map(r => r.padEnd(w));
  while (rows.length && !rows[0].trim()) rows.shift(); while (rows.length && !rows[rows.length - 1].trim()) rows.pop();
  let a = 0, b = w; while (a < b && rows.every(r => r[a] === ' ')) a++; while (b > a && rows.every(r => r[b - 1] === ' ')) b--;
  rows = rows.map(r => r.slice(a, b));
  return rows.join('|') === p.join('|') ? p : rows;
}
export function shaped(pattern, key, out, n = 1, src = 'core', o) { pattern = trimPattern(pattern); if (!o?._ref) key = convert(key, out); RECIPES.push(Object.assign({ pattern, key, out, n, src }, o || woodShape(Object.values(key), out))); }
export function shapeless(ins, out, n = 1, src = 'core', o) { ins = ins.map(tagify); RECIPES.push(Object.assign({ shapeless: ins, out, n, src }, o || woodShape(ins, out))); }

// any log (log, bark, hewn log, cane bundle) -> 4 planks of its own family
shapeless([LOGS], B.oak_planks, 4, 'core', { resolve: ids => planksOf(ids.find(Boolean)) ?? null });
shaped(['P', 'P'], { P: PLANKS }, B.stick, 4);
shaped(['PP', 'PP'], { P: PLANKS }, B.crafting_table);
shaped(['C', 'S'], { C: COAL, S: B.stick }, B.torch, 4);
const TOOL_PAT = {
  pickaxe: ['MMM', ' S ', ' S '], axe: ['MM', 'MS', ' S'], shovel: ['M', 'S', 'S'], sword: ['M', 'M', 'S'], hoe: ['MM', ' S', ' S'],
};
[[PLANKS, 'wooden'], [COBBLE, 'stone'], [B.iron_ingot, 'iron'], [B.skycrystal, 'skycrystal']].forEach(([m, t]) => {
  for (const k in TOOL_PAT) shaped(TOOL_PAT[k], { M: m, S: B.stick }, B[`${t}_${k}`]);
});
[[B.iron_ingot, 'iron'], [B.skycrystal, 'skycrystal']].forEach(([m, t]) => {
  shaped(['MMM', 'M M'], { M: m }, B[`${t}_helmet`]);
  shaped(['M M', 'MMM', 'MMM'], { M: m }, B[`${t}_chestplate`]);
  shaped(['MMM', 'M M', 'M M'], { M: m }, B[`${t}_leggings`]);
  shaped(['M M', 'M M'], { M: m }, B[`${t}_boots`]);
});
shaped(['CCC', 'C C', 'CCC'], { C: COBBLE }, B.kiln);
shaped(['PPP', 'P P', 'PPP'], { P: PLANKS }, B.chest);
shaped(['WWW', 'PPP'], { W: WOOL, P: PLANKS }, B.bed);
shaped(['PP', 'PP', 'PP'], { P: PLANKS }, B.oak_door, 3);
shaped(['S S', 'SSS', 'S S'], { S: B.stick }, B.ladder, 3);
if (B.snowball) shaped(['SS', 'SS'], { S: B.snowball }, B.snow_block);
shaped(['SPS', 'SPS'], { S: B.stick, P: PLANKS }, B.oak_fence, 3);
shaped(['MMM'], { M: B.stone_bricks }, B.stone_slab, 6);
shaped(['MMM'], { M: PLANKS }, B.oak_slab, 6);
shaped(['M  ', 'MM ', 'MMM'], { M: PLANKS }, B.oak_stairs_0, 4);
shaped(['M  ', 'MM ', 'MMM'], { M: B.cobblestone }, B.cobblestone_stairs_0, 4);
shaped(['M  ', 'MM ', 'MMM'], { M: B.stone_bricks }, B.stone_brick_stairs_0, 4);
shaped(['GGG', 'GGG'], { G: B.glass }, B.glass_pane, 16);
shaped(['SS', 'SS'], { S: B.stone }, B.stone_bricks, 4);
shaped(['SS', 'SS'], { S: B.sand }, B.sandstone);
shaped(['I I', ' I '], { I: B.iron_ingot }, B.bucket);
shapeless([B.iron_ingot, B.flint], B.flint_striker);
shaped([' Sx', 'S x', ' Sx'], { S: B.stick, x: B.string }, B.bow);
shaped(['F', 'S', 'E'], { F: B.flint, S: B.stick, E: B.feather }, B.arrow, 4);
shaped(['RRR'], { R: B.reed_stalk }, B.paper, 3);
shapeless([B.paper, B.paper, B.paper, B.leather], B.book);
shaped(['PPP', 'BBB', 'PPP'], { P: PLANKS, B: B.enchanted_book !== undefined ? [B.book, B.enchanted_book] : B.book }, B.bookshelf);   // Leif: a shelf of enchanted books keeps them (ui.js craftOnce, stack.books)
shaped([' B ', 'DOD', 'OOO'], { B: B.book, D: B.skycrystal, O: B.obsidian }, B.arcane_table);
shaped(['DD', 'DD'], { D: B.sunshard_dust }, B.glow_lamp);
shaped(['P', 'T'], { P: B.pumpkin, T: B.torch }, B.jack_lantern);
shaped(['SXS', 'XSX', 'SXS'], { S: B.spore_sac, X: B.sand }, B.blastkeg);
shaped(['WWW'], { W: B.wheat }, B.bread);
shaped(['SS', 'SS'], { S: B.string }, B.white_wool);
shapeless([B.white_wool, B.red_flower], B.red_wool);   // the dye-free classic shortcuts stay exact
shapeless([B.white_wool, B.yellow_flower], B.yellow_wool);
shapeless([B.white_wool, B.azurite], B.blue_wool);
shapeless([B.white_wool, B.coal], B.black_wool);
shapeless([B.white_wool, B.wheat_seeds], B.lime_wool);
shapeless([B.white_wool, B.ember_quartz], B.orange_wool);
shapeless([B.blue_wool, B.red_flower], B.purple_wool);
shapeless([B.blue_wool, B.wheat_seeds], B.cyan_wool);
[[B.iron_ingot, B.iron_block], [B.gold_ingot, B.gold_block], [B.skycrystal, B.skycrystal_block], [B.azurite, B.azurite_block]].forEach(([i, b]) => {
  shaped(['III', 'III', 'III'], { I: i }, b); shapeless([b], i, 9);
});
shaped(['QQ', 'QQ'], { Q: B.ember_quartz }, B.quartz_block);
shaped(['GGG', 'GAG', 'GGG'], { G: B.gold_ingot, A: B.apple }, B.golden_apple);
shapeless([B.ember_core, B.azurite, B.ember_core], B.void_eye);
shaped(['OOO', 'OEO', 'OOO'], { O: B.obsidian, E: B.void_eye }, B.riftstone, 4);
shapeless([B.gravel, B.gravel, B.gravel], B.flint);
shapeless([B.bone], B.white_wool);
shaped(['BBB', ' I ', 'III'], { B: B.iron_block, I: B.iron_ingot }, B.anvil);
shaped(['SPS', 'W W'], { S: B.stick, P: B.stone_slab, W: PLANKS }, B.grindstone);
shaped(['II', 'PP', 'PP'], { I: B.iron_ingot, P: PLANKS }, B.smithing_table);
shaped(['FF', 'PP', 'PP'], { F: B.flint, P: PLANKS }, B.fletching_table);
shaped(['SS', 'PP'], { S: B.string, P: PLANKS }, B.loom);
shaped(['S S', 'S S', 'SSS'], { S: B.oak_slab }, B.composter);
shaped(['PP', 'WW', 'WW'], { P: B.paper, W: PLANKS }, B.cartography_table);
shaped(['SSS', ' B ', ' S '], { S: B.oak_slab, B: B.bookshelf }, B.lectern);
shaped(['PSP', 'P P', 'PSP'], { P: PLANKS, S: B.oak_slab }, B.barrel);
shaped(['GGG', 'GSG', 'OOO'], { G: B.glass, S: B.triad_star, O: B.obsidian }, B.beacon);
shaped(['EEE', 'EEE', 'EEE'], { E: B.lumen_shard }, B.lumen_block); shapeless([B.lumen_block], B.lumen_shard, 9);

Object.assign(SMELT, {
  [B.iron_ore]: B.iron_ingot, [B.gold_ore]: B.gold_ingot, [B.sand]: B.glass, [B.cobblestone]: B.stone, [B.clay]: B.bricks,
  [B.raw_meat]: B.cooked_meat, [B.raw_chicken]: B.cooked_chicken, [B.oak_log]: B.coal, [B.birch_log]: B.coal, [B.pine_log]: B.coal,
  [B.cactus]: B.lime_wool, [B.stone]: B.stone_bricks,
});
Object.assign(FUEL, { [B.coal]: 8, [B.lava_bucket]: 100, [B.stick]: 0.5, [B.blastkeg]: 0, [B.bookshelf]: 1.5, [B.oak_sapling]: 0.5 });
for (const p of [...PLANKS, ...LOGS, B.crafting_table, B.chest, B.ladder, B.oak_fence]) FUEL[p] = 1.5;

// lists: tag arrays carry their Set; plain lists get one cached (rebuilt if the list's length changes)
const setOf = k => k.set || (k._sn === k.length ? k._s : (k._sn = k.length, k._s = new Set(k)));
const matches = (k, id) => Array.isArray(k) ? (k.length < 4 ? k.includes(id) : setOf(k).has(id)) : k === id;
// exact: every key is one id (a specific recipe); generic recipes (lists, tags) only win when no exact one fits
function isExact(r) {
  if (r.shapeless) {
    for (let i = 0; i < r.shapeless.length; i++) if (Array.isArray(r.shapeless[i])) return false;
    return true;
  }
  const key = r.key;
  for (const k in key) if (Array.isArray(key[k])) return false;
  return true;
}
function cellsOf(r) {
  if (r.shapeless) return r.shapeless.length;
  let n = 0;
  const p = r.pattern;
  for (let y = 0; y < p.length; y++) {
    const row = p[y];
    for (let x = 0; x < row.length; x++) if (row.charCodeAt(x) !== 32) n++;
  }
  return n;
}
function reqIdOf(r) {
  if (r.shapeless) return r.shapeless[0];
  for (const row of r.pattern) for (let i = 0; i < row.length; i++) { const ch = row[i]; if (ch !== ' ') return r.key[ch]; }
  return undefined;
}

// recipes by cell count, split into exact (indexed by a required item id for O(1) lookup) and generic,
// preserving RECIPES priority order via _ord. Supports O(1) append, prepend (promoteLast), and removal (removeRecipeAt).
let IDX = null, idxLen = 0, idxFirst = null, idxMinOrd = 0, idxMaxOrd = 0;
export function invalidateRecipes() { IDX = null; idxLen = 0; idxFirst = null; idxMinOrd = 0; idxMaxOrd = 0; }
function indexOne(r, ord, prepend = false) {
  if (r._cells === undefined) { r._cells = cellsOf(r); r._exact = isExact(r); r._req = r._exact ? reqIdOf(r) : undefined; }
  r._ord = ord;
  const b = (IDX[r._cells] ||= { byItem: new Map(), generic: [] });
  if (r._exact && typeof r._req === 'number') {
    let arr = b.byItem.get(r._req);
    if (!arr) b.byItem.set(r._req, arr = []);
    if (prepend) arr.unshift(r); else arr.push(r);
  } else {
    if (prepend) b.generic.unshift(r); else b.generic.push(r);
  }
}
function ensureIdx() {
  const len = RECIPES.length, first = RECIPES[0];
  if (!IDX || len < idxLen || first !== idxFirst) {
    IDX = []; idxLen = 0; idxFirst = first; idxMinOrd = 0; idxMaxOrd = 0;
  }
  while (idxLen < len) { indexOne(RECIPES[idxLen], idxMaxOrd++, false); idxLen++; }
}
function bucket(n) {
  ensureIdx();
  return IDX[n] || null;
}
// O(1) move of the just-appended last recipe to RECIPES[0] without rebuilding IDX
export function promoteLast() {
  if (RECIPES.length < 2) return;
  const r = RECIPES.pop();
  const wasIndexed = IDX && idxLen > RECIPES.length && RECIPES[0] === idxFirst;
  if (wasIndexed) {
    const b = IDX[r._cells];
    if (b) {
      const list = (r._exact && typeof r._req === 'number') ? b.byItem.get(r._req) : b.generic;
      if (list) { const j = list.lastIndexOf(r); if (j >= 0) list.splice(j, 1); }
    }
    RECIPES.unshift(r);
    idxFirst = r;
    indexOne(r, --idxMinOrd, true);
  } else if (IDX && idxLen === RECIPES.length && RECIPES[0] === idxFirst) {
    RECIPES.unshift(r);
    idxFirst = r;
    idxLen++;
    indexOne(r, --idxMinOrd, true);
  } else {
    RECIPES.unshift(r);
    invalidateRecipes();
  }
}
// O(1) removal of RECIPES[i] without rebuilding IDX
export function removeRecipeAt(i) {
  if (i < 0 || i >= RECIPES.length) return;
  const r = RECIPES[i];
  const canPatch = IDX && i < idxLen && RECIPES[0] === idxFirst;
  RECIPES.splice(i, 1);
  if (canPatch) {
    const b = IDX[r._cells];
    if (b) {
      const list = (r._exact && typeof r._req === 'number') ? b.byItem.get(r._req) : b.generic;
      if (list) { const j = list.indexOf(r); if (j >= 0) list.splice(j, 1); }
    }
    idxLen--;
    idxFirst = RECIPES[0];
  } else {
    invalidateRecipes();
  }
}
// grid: array of item ids (0 empty), w x w. Returns the recipe ({out, n, ...}) or null. A recipe with a
// resolver (family planks, family shapes, flower dyes) comes back as a copy with its resolved `out`.
export function matchRecipe(grid, w) {
  finalizeRecipes();
  let minx = w, miny = w, maxx = -1, maxy = -1;
  const ids = [];
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const id = grid[y * w + x];
    if (!id) continue;
    ids.push(id);
    minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  }
  if (!ids.length) return null;
  const b = bucket(ids.length);
  if (!b) return null;
  const gw = maxx - minx + 1, gh = maxy - miny + 1;
  // 1. Exact recipes: only inspect buckets whose required item id appears in the grid, keeping earliest RECIPES order (_ord)
  let best = null, bestOrd = 1e9;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    let dup = false; for (let j = 0; j < i; j++) if (ids[j] === id) { dup = true; break; }
    if (dup) continue;
    const list = b.byItem.get(id);
    if (!list) continue;
    for (let k = 0; k < list.length; k++) {
      const r = list[k];
      if (r._ord >= bestOrd) break;   // list is in ascending _ord
      if (!fits(r, grid, w, ids, minx, miny, gw, gh)) continue;
      let hit = r;
      if (r.resolve) { const out = r.resolve(ids); if (out === null || out === undefined) continue; if (out !== r.out) hit = Object.assign(Object.create(r), { out }); }
      best = hit; bestOrd = r._ord;
      break;
    }
  }
  if (best) return best;
  // 2. Generic (tag / list) recipes: first match in RECIPES order
  for (let k = 0; k < b.generic.length; k++) {
    const r = b.generic[k];
    if (!fits(r, grid, w, ids, minx, miny, gw, gh)) continue;
    let hit = r;
    if (r.resolve) { const out = r.resolve(ids); if (out === null || out === undefined) continue; if (out !== r.out) hit = Object.assign(Object.create(r), { out }); }
    return hit;
  }
  return null;
}
function fits(r, grid, w, ids, minx, miny, gw, gh) {
  if (r.shapeless) {
    const sh = r.shapeless;
    if (sh.length !== ids.length) return false;
    if (sh.length === 1) return matches(sh[0], ids[0]);
    const left = ids.slice();
    for (let i = 0; i < sh.length; i++) {
      const k = sh[i];
      let j = -1;
      for (let m = 0; m < left.length; m++) if (matches(k, left[m])) { j = m; break; }
      if (j < 0) return false;
      left.splice(j, 1);
    }
    return true;
  }
  const pat = r.pattern, ph = pat.length;
  let pw = r._pw;
  if (pw === undefined) {
    pw = 0;
    for (let y = 0; y < ph; y++) if (pat[y].length > pw) pw = pat[y].length;
    r._pw = pw;
  }
  if (pw !== gw || ph !== gh) return false;
  const key = r.key;
  for (let mirror = 0; mirror < 2; mirror++) {
    let ok = true;
    for (let y = 0; y < gh && ok; y++) {
      const row = pat[y], rlen = row.length, gy = (y + miny) * w + minx;
      for (let x = 0; x < gw && ok; x++) {
        const px = mirror ? pw - 1 - x : x;
        const ch = px < rlen ? row[px] : ' ';
        const id = grid[gy + x];
        if (ch === ' ') { if (id) ok = false; }
        else if (!id || !matches(key[ch], id)) ok = false;
      }
    }
    if (ok) return true;
  }
  return false;
}
// does this one recipe take this grid (ignores priority and resolvers)
export function recipeFits(r, grid, w) {
  let minx = w, miny = w, maxx = -1, maxy = -1; const ids = [];
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const id = grid[y * w + x]; if (!id) continue; ids.push(id); minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  return ids.length > 0 && fits(r, grid, w, ids, minx, miny, maxx - minx + 1, maxy - miny + 1);
}
// the crafted stack for a grid of stacks (null when nothing matches): tools, weapons and armour carry the
// material they were made of (stack.mat, src/materials.js); everything else is a plain stack
// Stacks in crafting (Leif 2026-11-28): a container in the grid (a book stack, a bundle, a basket) crafts with the
// thing on its top, and crafting takes one unit out of it (an enchanting table from a book stack consumes one book);
// a stack of individuals gives its top unit with its own essence. gridUnit is what one slot offers the recipe.
const isHolder = st => Array.isArray(st?.items) && st.items.some(Boolean);
export function gridUnit(st) {
  if (!st) return null;
  if (isHolder(st)) { const items = st.items.filter(Boolean); return gridUnit(items[items.length - 1]); }
  return realItem(st.units ? tailCopy(st, 1) : { ...st, n: 1 });   // a look-alike wood is its own wood again here (fir planks: fir stairs)
}
// take one unit from every slot (containers stay, emptied ones too); -> the units taken (copies, n 1, all data kept)
export function consumeGrid(grid, raw = false) {
  const taken = [];
  const takeFrom = (st) => {
    if (isHolder(st) && !raw) {
      const i = st.items.map(Boolean).lastIndexOf(true), top = st.items[i];
      const u = takeFrom(top); if (!(top.n > 0)) st.items.splice(i, 1);
      return u;
    }
    const u = st.units ? tailCopy(st, 1) : { ...JSON.parse(JSON.stringify(st)), n: 1 }; st.n--; return u;
  };
  for (let i = 0; i < grid.length; i++) {
    const st = grid[i]; if (!st) continue;
    taken.push(takeFrom(st));
    if (!(st.n > 0)) grid[i] = null;
  }
  return taken;
}
// Smelting a stack (Leif: "smelting an ore stack gives a smelted stack, each unit's properties kept"): a kiln input
// that is a bundle / pouch of ores smelts its top ore, one by one, into one output stack (each product keeps its
// ore's essence through essence.js addSmelted). -> { st: the stack that is smelted next (live), take(): use one up } | null
export function smeltSource(inp) {
  if (!inp) return null;
  if (!isHolder(inp)) return SMELT[inp.id] !== undefined ? { st: inp, take() { inp.n--; return inp.n > 0; } } : null;
  const items = inp.items, i = items.map(x => !!x).lastIndexOf(true), top = items[i];
  if (!top || Array.isArray(top.items) || SMELT[top.id] === undefined) return null;
  return { st: top, take() { top.n--; if (!(top.n > 0)) items.splice(i, 1); return true; } };   // the bundle itself stays
}
export function craftResult(stacks, w) {
  // the grid as the recipe sees it: containers by their top unit; a container itself only when no unit recipe fits
  let units = stacks.map(gridUnit), r = matchRecipe(units.map(s => s?.id || 0), w);
  if (!r && stacks.some(isHolder)) { units = stacks.map(s => s ? { ...s, n: 1 } : null); r = matchRecipe(stacks.map(s => s?.id || 0), w); if (r) units.raw = true; }
  if (!r) return stacks.some(isHolder) ? null : repairResult(units);
  // properties (src/itemprops.js, Leif 2026-11-30): a recipe may make its output blessed (r.props), ask an ingredient
  // to carry one (r.want), and a property every ingredient shares passes through
  const cp = craftProps(r, units, r.out); if (!cp.ok) return null;
  const st = { id: r.out, n: r.n };
  if (cp.pr) st.pr = cp.pr;
  const mat = craftedMaterial(r.out, units.filter(Boolean)); if (mat) st.mat = mat;
  if (ITEMS[r.out]?.durability) st.dmg = 0;
  craftEnchant(st, units);   // enchanted inputs pass their enchantments on (a powerful home adds more: aura.js hook)
  for (const f of HOOKS.craft) f(st, units);   // the inputs' essence and the place it was made in (src/magic/aura.js); enchantments (enchant.js craftEnchant)
  if (units.raw) st.rawGrid = true;
  return normalize(st);   // fir planks come out as spruce-kind planks of fir wood (src/itemprops.js WOOD_LOOKS)
}
// Classic repair in the grid (Leif 2026-12-01: "i cant join two items in my ivnentoyr by placingthem in the crafting
// grid like ai can in minecraft like hte shovels and bows"): exactly two damageable items of the same kind, anywhere in
// the 2x2 or 3x3 grid and nothing else, make one: what is left of both plus 5% of the full durability (capped at
// full). As in the classic game every enchantment comes off except curses (kept at the higher level), and no
// experience comes back (that is the grindstone). The first item (reading order) keeps its own record: material,
// essence, name, deeds. -> the repaired stack, or null
export function repairResult(units) {
  const xs = (units || []).filter(Boolean); if (xs.length !== 2) return null;
  const [a, b] = xs, d = ITEMS[a.id];
  if (a.id !== b.id || !d?.durability || (d.maxStack || 1) > 1 || a.n !== 1 || b.n !== 1) return null;
  const g = grind(a, b); if (!g?.result) return null;
  const st = g.result; st.n = 1; if (!st.ench) delete st.ench; delete st.rawGrid;
  if (a.deeds || b.deeds) { const dd = { ...(a.deeds || {}) }; for (const [k, v] of Object.entries(b.deeds || {})) dd[k] = (dd[k] || 0) + v; st.deeds = dd; }   // what both did (dig, kill) stays with the joined one
  return st;
}
export const itemName = (id) => ITEMS[id]?.display || '?';

// every log of every wood family smelts to charcoal (classic: logs, not planks), and charcoal is fuel
export function registerLogSmelting() {
  for (const id in ITEMS) {
    const d = ITEMS[id];
    if (d && d.isBlock && /(_log|_stem|_wood)$/.test(d.name) && !/stripped_/.test(d.name) && B.charcoal) SMELT[id] = B.charcoal;
  }
  if (B.charcoal) FUEL[B.charcoal] = 8;
  balanceSmelt(SMELT, B);   // raw metal and ore blocks to ingots (src/balance.js)
  balanceFuel(FUEL, B);   // classic burn times by name (src/balance.js); TNT is no fuel
}
registerLogSmelting();

// ---------------------------------------------------------------- finalize (after every package, flora and import block exists)
// Runs once per registry size (main.js calls it at boot; matchRecipe calls it lazily, so tests and mods are
// covered): refreshes the tags, adds the WP7 building recipes, the stone family sets, flower dyes, and smelting
// and fuel by material. Every step only adds what is missing, so it is idempotent.
let finN = -1, finT = -1e9, finR = -1;
const api = () => ({ matchRecipe, recipeFits, invalidateRecipes, promoteLast, removeRecipeAt, shaped, shapeless, RECIPES, SMELT, SMELT_INFO, SMELT_XP_BY_OUT, FUEL });
export let CLASSIC_STATS = null;
const now = () => globalThis.performance?.now?.() ?? Date.now();
// force: check the registry now (otherwise at most once a second: counting the registry is the only cost)
// classic 9 <-> 1 storage blocks, by name, for every pair that exists (raw ores, metals, gems, coal, slime-like...)
const STORAGE = [['raw_iron', 'raw_iron_block'], ['raw_gold', 'raw_gold_block'], ['raw_copper', 'raw_copper_block'], ['copper_ingot', 'copper_block'],
  ['coal', 'coal_block'], ['verdant', 'verdant_block'], ['emerald', 'emerald_block'], ['glimmer_dust', 'glimmer_block'], ['redstone', 'redstone_block'],
  ['embersteel_ingot', 'embersteel_block'], ['wheat', 'hay_bale'], ['bone_meal', 'bone_block'], ['dried_kelp', 'dried_kelp_block'], ['slime_ball', 'slime_block'],
  ['iron_nugget', 'iron_ingot'], ['gold_nugget', 'gold_ingot'], ['amethyst_shard', 'amethyst_block']];
function addStorageBlocks() {
  for (const [i, b] of STORAGE) {
    const ii = B[i], bb = B[b]; if (ii === undefined || bb === undefined) continue;
    if (!RECIPES.some(r => r.out === bb && r.pattern && r.pattern.join('') === 'III' + 'III' + 'III')) shaped(['III', 'III', 'III'], { I: ii }, bb, 1, 'storage');
    if (!RECIPES.some(r => r.out === ii && r.shapeless && r.shapeless.length === 1)) shapeless([bb], ii, 9, 'storage');
  }
}
let lateDone = 0;
export function finalizeRecipes(force = false) {
  // packages that recipes.js itself imports register their recipes here, once (HOOKS.recipes)
  while (lateDone < HOOKS.recipes.length) { try { HOOKS.recipes[lateDone]({ shaped, shapeless, recipes: RECIPES }); } catch (e) { console.error(e); } lateDone++; }
  if (!force && finN >= 0 && now() - finT < 1000) return false;
  finT = now();
  const n = Object.keys(B).length; if (n === finN && RECIPES.length === finR) return false;
  if (n === finN && finR >= 0 && RECIPES.length > finR) {   // only recipes were added (packages load late): check just those
    if (!globalThis.__ewNoClassic) CLASSIC_STATS = CLASSIC.apply(api(), { since: finR });
    finR = RECIPES.length; invalidateRecipes(); return true;
  }
  finN = n; ensureTags(); applyWoodLooks();
  addBuildingRecipes({ shaped, shapeless, RECIPES, SMELT, FUEL });
  addStoneFamilies();
  addStorageBlocks();
  if (B.red_dye !== undefined && !RECIPES.some(r => r.src === 'materials:dye')) shapeless([tag('flower')], B.red_dye, 1, 'materials:dye', { resolve: ids => flowerDye(ids[0]) ?? null });
  materialSmeltAndFuel();
  for (const r of RECIPES) delete r._cells;   // key lists may have changed
  invalidateRecipes();
  // the classic game's recipes, smelting, stonecutting and fuel win (src/classic); globalThis.__ewNoClassic skips (audits)
  if (!globalThis.__ewNoClassic) CLASSIC_STATS = CLASSIC.apply(api());
  addCopperAlternatives();
  addCoins();
  finR = RECIPES.length;
  return true;
}

// Every stone family gets the classic set where its forms exist (names from the registry, importer included):
// polished (2x2), bricks (2x2 of polished, else of the stone), tiles (2x2 of bricks), cut (2x2), chiseled/carved
// (2 slabs), pillar (2 high), cracked (smelt), smooth (smelt), mossy (+ vine or moss), slabs, stairs and walls
// for every form. The stonecutter (src/stonecut.js) derives its 1:1 cuts and 1 -> 2 slabs from the same names.
// shape base names that differ from the block (the importer's STONE_MATS): stone -> plain_stone_*, stone_bricks -> stone_slab
const SHAPE_BASE = { stone: 'plain_stone' }, SLAB_OF = { stone_bricks: 'stone_slab' };
const stemOf = n => n.replace(/_bricks$/, '_brick').replace(/_tiles$/, '_tile').replace(/_block$/, '');
export function stoneForms(n) {
  const s = SHAPE_BASE[n] || stemOf(n), self = SHAPE_BASE[n] ? s : n, pick = (...c) => c.find(x => x && B[x] !== undefined && !ITEMS[B[x]].hidden && x !== n);
  return {
    slab: SLAB_OF[n] ? pick(SLAB_OF[n]) : pick(self + '_slab', s + '_slab'),
    stairs: pick(self + '_stairs_0', s + '_stairs_0', n + '_stairs_0'), wall: pick(self + '_wall', s + '_wall', n + '_wall'),
  };
}
function addStoneFamilies() {
  const produced = new Set(RECIPES.map(r => r.out)), src = 'stone';
  const ok = o => o !== undefined && !produced.has(o) && !ITEMS[o]?.hidden;
  const S = (pat, key, on, k = 1) => { const o = B[on]; if (!ok(o) || Object.values(key).some(v => v === undefined)) return; shaped(pat, key, o, k, src); produced.add(o); };
  const L = (ins, on, k = 1) => { const o = B[on]; if (!ok(o) || ins.some(v => v === undefined)) return; shapeless(ins, o, k, src); produced.add(o); };
  const smelt = (a, b) => { if (B[a] !== undefined && B[b] !== undefined && SMELT[B[a]] === undefined) SMELT[B[a]] = B[b]; };
  const forms = tag('stone').map(id => ITEMS[id]).filter(d => d && d.isBlock && d.shape === 'cube' && !d.hidden).map(d => d.name);
  for (const n of ['copper_block', 'tarnished_copper', 'weathered_copper', 'verdigris_copper', 'red_sand']) if (B[n] !== undefined) forms.push(n);
  const MOSS = tag('moss');
  for (const n of forms) {
    const st = stemOf(n), base = !/^(polished|smooth|cut|chiseled|carved|cracked|mossy|cobbled)_/.test(n) && !/_(bricks|tiles|pillar)$/.test(n);
    const root = n.replace(/_?stone$/, '');
    if (base) {
      S(['SS', 'SS'], { S: B[n] }, 'polished_' + n, 4);
      const pol = B['polished_' + n] !== undefined ? B['polished_' + n] : B[n];
      for (const b of [n + '_bricks', root && root + '_bricks']) if (b && b !== n) S(['SS', 'SS'], { S: pol }, b, 4);
      const br = [n + '_bricks', root + '_bricks'].find(b => B[b] !== undefined);
      if (br) for (const t of [n + '_tiles', root + '_tiles']) S(['SS', 'SS'], { S: B[br] }, t, 4);
      S(['SS', 'SS'], { S: B[n] }, 'cut_' + st, 4);
      smelt(n, 'smooth_' + n); smelt(n, 'smooth_' + st);
    }
    smelt(n, 'cracked_' + n);
    L([B[n], MOSS], 'mossy_' + n);
    const f = stoneForms(n);
    for (const p of ['chiseled_', 'carved_']) S(['S', 'S'], { S: B[f.slab] ?? B[n] }, p + n, 1);
    for (const p of [n + '_pillar', st + '_pillar', root + '_pillar']) S(['S', 'S'], { S: B[n] }, p, 2);
    if (f.slab) S(['MMM'], { M: B[n] }, f.slab, 6);
    if (f.stairs) S(['M  ', 'MM ', 'MMM'], { M: B[n] }, f.stairs, 4);
    if (f.wall) S(['MMM', 'MMM'], { M: B[n] }, f.wall, 6);
  }
  S(['SS', 'SS'], { S: B.red_sand }, 'red_sandstone', 1);
}

// smelting and fuel by tag: every sand melts to glass, every log burns to charcoal; wood fuel by material
// (dense, resinous woods burn up to 10% longer; oak is the classic number), wool and saplings classic
function materialSmeltAndFuel() {
  for (const id of tag('sand')) if (B.glass !== undefined) SMELT[id] ??= B.glass;
  for (const id of tag('log')) if (B.charcoal !== undefined && SMELT[id] === undefined) SMELT[id] = B.charcoal;
  const r2 = v => +v.toFixed(2);
  // classic first (Leif: the game's systems exactly as the classic one, advanced systems later): every log and planks
  // burns 1.5 items; materials.fuelFactor (+-10% by density) is kept for that later round
  for (const id of tag('log')) FUEL[id] = 1.5;
  for (const id of tag('planks')) FUEL[id] = 1.5;
  for (const id of tag('wooden_slab')) FUEL[id] ??= 0.75;
  for (const id of tag('wool')) FUEL[id] ??= 0.5;
  for (const id of tag('carpet')) FUEL[id] ??= 0.335;
  for (const id of tag('sapling')) FUEL[id] ??= 0.5;
  balanceSmelt(SMELT, B);
  balanceFuel(FUEL, B);   // the classic table by name still wins
}

// Copper is common in our worlds (Leif: "copper should be a commonly used block, and copper weapons too"): where the
// classic game asks for iron in a plain metal part, copper does too, a little less generously where it would be
// cheaper. Distinct grids from the classic ones (the classic recipes stay exactly as they are). Classic names,
// mapped through the importer's item map (src/classic/parity.js idOf); entries whose items are missing are skipped.
// [pattern | null (shapeless), key | ins, output, count]
export const COPPER_ALT = [
  [['# #', ' # '], { '#': 'copper_ingot' }, 'bucket', 1],
  [[' #', '# '], { '#': 'copper_ingot' }, 'shears', 1],
  [null, ['copper_ingot', 'flint'], 'flint_and_steel', 1],
  [['X X', 'X#X', 'X X'], { X: 'copper_ingot', '#': 'stick' }, 'rail', 12],
  [['XXX', 'X#X', 'XXX'], { X: 'copper_nugget', '#': 'torch' }, 'lantern', 1],
  [['XXX', 'X#X', 'XXX'], { X: 'copper_nugget', '#': 'soul_torch' }, 'soul_lantern', 1],
  [['N', 'I', 'N'], { N: 'copper_nugget', I: 'copper_ingot' }, 'chain', 1],
  [['###', '###'], { '#': 'copper_ingot' }, 'iron_bars', 12],
  [['# #', '# #', '###'], { '#': 'copper_ingot' }, 'cauldron', 1],
  [['I I', 'ICI', ' I '], { I: 'copper_ingot', C: 'chest' }, 'hopper', 1],
  [['# #', '###'], { '#': 'copper_ingot' }, 'minecart', 1],
  [['@@', '##', '##'], { '@': 'copper_ingot', '#': '#planks' }, 'smithing_table', 1],
  [['I', 'S', '#'], { I: 'copper_ingot', S: 'stick', '#': '#planks' }, 'tripwire_hook', 2],
  [['##'], { '#': 'copper_ingot' }, 'heavy_weighted_pressure_plate', 1],
  [['#$#', 'X&X', ' # '], { '#': 'stick', $: 'copper_ingot', X: 'string', '&': 'tripwire_hook' }, 'crossbow', 1],
  [['WoW', 'WWW', ' W '], { W: '#planks', o: 'copper_ingot' }, 'shield', 1],
];
// our own names (not classic items): the kitchen's metal pot and knife
const COPPER_OWN = [[['ISI', 'I I', 'III'], { I: 'copper_ingot', S: 'stick' }, 'cooking_pot', 1]];
function addCopperAlternatives() {
  if (B.copper_ingot === undefined || RECIPES.some(r => r.src === 'copper')) return;
  const val = v => v[0] === '#' ? CLASSIC.tagOf(v).ours : CLASSIC.idOf(v);
  for (const [p, k, o, n] of COPPER_ALT) {
    const out = CLASSIC.idOf(o, 'out'); if (!out) continue;
    if (p) { const key = Object.fromEntries(Object.entries(k).map(([c, v]) => [c, val(v)])); if (Object.values(key).some(v => !v || (Array.isArray(v) && !v.length))) continue; shaped(p, key, out, n, 'copper', {}); }
    else { const ins = k.map(val); if (ins.some(v => !v)) continue; shapeless(ins, out, n, 'copper', {}); }
  }
  for (const [p, k, o, n] of COPPER_OWN) { const key = Object.fromEntries(Object.entries(k).map(([c, v]) => [c, B[v]])); if (B[o] !== undefined && Object.values(key).every(v => v !== undefined)) shaped(p, key, B[o], n, 'copper', {}); }
  invalidateRecipes();
}

// coins (src/content/coins.js): 3 nuggets mint 4 coins, 4 coins melt back to 3 nuggets
function addCoins() {
  for (const [c, nug] of [['copper_coin', 'copper_nugget'], ['gold_coin', 'gold_nugget']]) {
    if (B[c] === undefined || B[nug] === undefined || RECIPES.some(r => r.src === 'coins' && r.out === B[c])) continue;
    shapeless([B[nug], B[nug], B[nug]], B[c], 4, 'coins', {});
    shapeless([B[c], B[c], B[c], B[c]], B[nug], 3, 'coins', {});
  }
  invalidateRecipes();
}
