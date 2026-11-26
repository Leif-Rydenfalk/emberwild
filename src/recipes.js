// Shaped and shapeless crafting, smelting and fuel. Mods push into RECIPES / SMELT at runtime.
import { BY_NAME as B, ITEMS } from './blocks.js';
import './gameplay_blocks.js';

export const RECIPES = [];
export const SMELT = {};
export const FUEL = {};

const PLANKS = [B.oak_planks, B.birch_planks, B.pine_planks];
const LOGS = [B.oak_log, B.birch_log, B.pine_log];

// pattern: array of strings; key: char -> id or [ids]
export function shaped(pattern, key, out, n = 1, src = 'core') { RECIPES.push({ pattern, key, out, n, src }); }
export function shapeless(ins, out, n = 1, src = 'core') { RECIPES.push({ shapeless: ins, out, n, src }); }

LOGS.forEach((l, i) => shapeless([l], PLANKS[i], 4));
shaped(['P', 'P'], { P: PLANKS }, B.stick, 4);
shaped(['PP', 'PP'], { P: PLANKS }, B.crafting_table);
shaped(['C', 'S'], { C: B.coal, S: B.stick }, B.torch, 4);
const TOOL_PAT = {
  pickaxe: ['MMM', ' S ', ' S '], axe: ['MM', 'MS', ' S'], shovel: ['M', 'S', 'S'], sword: ['M', 'M', 'S'], hoe: ['MM', ' S', ' S'],
};
[[PLANKS, 'wooden'], [[B.cobblestone], 'stone'], [B.iron_ingot, 'iron'], [B.skycrystal, 'skycrystal']].forEach(([m, t]) => {
  for (const k in TOOL_PAT) shaped(TOOL_PAT[k], { M: m, S: B.stick }, B[`${t}_${k}`]);
});
[[B.iron_ingot, 'iron'], [B.skycrystal, 'skycrystal']].forEach(([m, t]) => {
  shaped(['MMM', 'M M'], { M: m }, B[`${t}_helmet`]);
  shaped(['M M', 'MMM', 'MMM'], { M: m }, B[`${t}_chestplate`]);
  shaped(['MMM', 'M M', 'M M'], { M: m }, B[`${t}_leggings`]);
  shaped(['M M', 'M M'], { M: m }, B[`${t}_boots`]);
});
shaped(['CCC', 'C C', 'CCC'], { C: B.cobblestone }, B.kiln);
shaped(['PPP', 'P P', 'PPP'], { P: PLANKS }, B.chest);
shaped(['WWW', 'PPP'], { W: [43, 44, 45, 46, 47, 48, 49, 50, 51], P: PLANKS }, B.bed);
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
shaped(['PPP', 'BBB', 'PPP'], { P: PLANKS, B: B.book }, B.bookshelf);
shaped([' B ', 'DOD', 'OOO'], { B: B.book, D: B.skycrystal, O: B.obsidian }, B.arcane_table);
shaped(['DD', 'DD'], { D: B.sunshard_dust }, B.glow_lamp);
shaped(['P', 'T'], { P: B.pumpkin, T: B.torch }, B.jack_lantern);
shaped(['SXS', 'XSX', 'SXS'], { S: B.spore_sac, X: B.sand }, B.blastkeg);
shaped(['WWW'], { W: B.wheat }, B.bread);
shaped(['SS', 'SS'], { S: B.string }, B.white_wool);
shapeless([B.white_wool, B.red_flower], B.red_wool);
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

const matches = (k, id) => Array.isArray(k) ? k.includes(id) : k === id;

// grid: array of item ids (0 empty), w x w. Returns {out, n} or null.
export function matchRecipe(grid, w) {
  let minx = w, miny = w, maxx = -1, maxy = -1;
  const ids = [];
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const id = grid[y * w + x];
    if (!id) continue;
    ids.push(id);
    minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  }
  if (!ids.length) return null;
  const gw = maxx - minx + 1, gh = maxy - miny + 1;
  for (const r of RECIPES) {
    if (r.shapeless) {
      if (r.shapeless.length !== ids.length) continue;
      const left = ids.slice();
      let ok = true;
      for (const k of r.shapeless) { const j = left.findIndex(id => matches(k, id)); if (j < 0) { ok = false; break; } left.splice(j, 1); }
      if (ok) return r;
      continue;
    }
    const ph = r.pattern.length, pw = Math.max(...r.pattern.map(s => s.length));
    if (pw !== gw || ph !== gh) continue;
    for (const mirror of [false, true]) {
      let ok = true;
      for (let y = 0; y < gh && ok; y++) for (let x = 0; x < gw && ok; x++) {
        const ch = (r.pattern[y][mirror ? pw - 1 - x : x] || ' ');
        const id = grid[(y + miny) * w + x + minx];
        if (ch === ' ') { if (id) ok = false; }
        else if (!id || !matches(r.key[ch], id)) ok = false;
      }
      if (ok) return r;
    }
  }
  return null;
}
export const itemName = (id) => ITEMS[id]?.display || '?';
