// Power from what you build: ONE function for the whole game (Leif 2026-11-29: "there are no hardcoded structures
// like this ... whatever you build is what you need to build to create magic and power. You build a chimney, and the
// more powerful blocks you place, that decides it ... Your decoration, and the more powerful something looks, the
// more powerful it is ... the more decorated the room is that you sleep in, the better stats you have every night.
// Golden blocks around your bed and piles of diamonds in the chests give you a boost ... The place with the most
// wealth where you sleep is considered your main base").
//
//  placePower(g, x, y, z, r = 6) -> { power 0..1, polarity -1..1, wealth, art, comfort, craft, light, heat, shelves,
//            food, dark, holy, plants, variety, symmetry, encl, height, n, built }  (each 0..1 but n/built counts)
//    what is built round a spot and how it looks, never a named pattern: the value of the blocks (gold, skycrystal,
//    verdant, embersteel and iron blocks, marble, quartz, obsidian, polished and chiseled stone), art and decoration
//    (paintings, banners, carpets, item frames, statues, stained glass, flower pots, lanterns, chandeliers, candles,
//    plants), comfort (beds, wool, carpets, benches), craftsmanship (how many different built blocks, mirror symmetry,
//    how closed in, how high the room), heat and fire, shelves and libraries, food stores (pantries, barrels, hay and
//    the food in the chests), wealth in the chests (skycrystal, gold, verdant, lumen), and the dark path (spawner
//    cages, skulls, bones, chains and monsters kept alive near: a dungeon). The ground and wild nature never count.
//    Experience is power too: the player's lifetime experience amplifies a real build (xp 0..1, log curve).
//    Polarity: holy things and the area field's light against skulls, cages, kept monsters and its dark.
//  The forge, the enchanting hall, the brewing hall and the mill read its power as one more term (src/works/machines.js
//  'deco'); the bed reads it every night (a rested boon, src/works/index.js); homeBase(g) is the richest place you
//  have slept: the kingdom's seat. A bare spot in the open is 0 (classic).
// Pure core placeScan(get, x, y, z, r, extra) for node tests; the game wrapper is in src/works/index.js.
import { BLOCKS, ITEMS } from '../blocks.js';
import { powerOf } from '../magic/emanation.js';

export const PP = { R: 6, DY0: -2, DY1: 5 };
const NATURAL = /^(air|dirt|coarse_dirt|grass|grass_block|tall_grass|short_grass|podzol|mud|stone|sand|red_sand|gravel|loose_gravel|clay|snow|snow_block|ice|water|water_.*|lava|lava_.*|bedrock|deepslate|tuff|andesite|diorite|granite|netherrack|basalt|cobbled_deepslate|moss_block|mycelium|farmland|.*_ore|.*_leaves|.*_log|vine|seagrass|kelp|fern|large_fern|dead_bush|bush|cave_.*|crystal_bud_.*)$/;
// what one block is to a place (cached per id): weights per category
const cats = new Map();
export function placeCat(id) {
  if (!(id > 0)) return null;
  let c = cats.get(id); if (c !== undefined) return c;
  const d = BLOCKS[id], n = d?.name || '';
  if (!d || NATURAL.test(n) || /^grass|_grass$|^wild_|^tall_|flower_field/.test(n)) { cats.set(id, null); return null; }
  c = { w: 0, art: 0, comfort: 0, light: 0, heat: 0, shelf: 0, food: 0, dark: 0, holy: 0, plant: 0 };
  // value: the emanation table's wealth, lifted for the classic precious blocks
  c.w = Math.min(4, 20 * powerOf(id));
  if (/^(gold_block|skycrystal_block|verdant_block|embersteel_block|beacon|sunshard|netherite_block)$|^raw_gold_block$/.test(n)) c.w = Math.max(c.w, 3);
  else if (/^(iron_block|copper_block|azurite_block|lapis_block|amethyst_block|lumen_block)$|_copper$/.test(n)) c.w = Math.max(c.w, 1.5);
  else if (/marble|quartz|calcite|palestone|obsidian|^polished_|^chiseled_|gilded|^lumen_bricks/.test(n)) c.w = Math.max(c.w, 0.5);
  if (/painting|banner|item_frame|statue|bust|tapestry|stained_glass|glazed|mosaic|vase|chandelier|flower_pot|_pot$|trim_|carved_|chiseled_/.test(n)) c.art = 1;
  if (/carpet|^bed$|_bed$|_wool$|bench|chair|stool|sofa|couch|throne|cushion|curtain/.test(n)) c.comfort = 1;
  if (/lantern|torch|candle|chandelier|lamp|glowstone|^lumen_|sconce/.test(n) && !/jack_lantern/.test(n)) c.light = 1;
  if (/^fire_\d|^campfire$|brazier|^lava$|_lit$|fireplace|hearth$/.test(n)) c.heat = 1;
  if (/bookshelf|_shelf$|weapon_rack|lectern/.test(n)) c.shelf = 1;
  if (/pantry_shelf|^barrel$|hay_bale|^hay|cake|honey_block|drying_rack_full|larder|crate/.test(n)) c.food = 1;
  if (/spawner|cage|skull|^bone_|_bone_block$|bone_pile|soul_anchor|^chain$|iron_bars|gallows|blood_/.test(n)) c.dark = 1;
  if (/^(beacon|altar_stone|sunshard)$|^candle|_candle$|^lumen_|holy|shrine|sanctum/.test(n) && !/skull/.test(n)) c.holy = 1;
  if (/flower|tulip|rose|poppy|dandelion|orchid|lily|potted|sapling|azalea/.test(n)) c.plant = 1;
  cats.set(id, c);
  return c;
}
export const clearPlaceCats = () => cats.clear();
const sat = (x, h) => 1 - Math.exp(-Math.max(0, x) / h);

// the pure scan: get(x, y, z) -> id. extra: { chests: [items...], monsters: n, field: { good, dark }, xp: 0..1 (the player's lifetime experience) }
export function placeScan(get, x, y, z, r = PP.R, extra = null) {
  const o = { w: 0, art: 0, comfort: 0, light: 0, heat: 0, shelf: 0, food: 0, dark: 0, holy: 0, plant: 0, built: 0, n: 0 };
  const kinds = new Map(), artKinds = new Map(); let sym = 0, symN = 0;
  for (let dy = PP.DY0; dy <= PP.DY1; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const id = get(x + dx, y + dy, z + dz); o.n++;
    const c = placeCat(id); if (!c) continue;
    const near = Math.max(Math.abs(dx), Math.abs(dz)) <= r / 2 ? 1 : 0.6;
    o.built++; kinds.set(id, (kinds.get(id) || 0) + 1);
    for (const k of ['w', 'comfort', 'light', 'heat', 'shelf', 'food', 'dark', 'holy', 'plant']) if (c[k]) o[k] += c[k] * near;
    if (c.art || c.plant) artKinds.set(id, (artKinds.get(id) || 0) + near * (c.art ? 1 : 0.5));
    // mirror symmetry across the spot (x and z): a built block whose mirror is built too
    if (dx > 0) { symN++; if (placeCat(get(x - dx, y + dy, z + dz))) sym++; }
    if (dz > 0) { symN++; if (placeCat(get(x + dx, y + dy, z - dz))) sym++; }
  }
  // the room: how closed in (8 rays out, 1 up) and how high its ceiling
  let encl = 0;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) for (let k = 1; k <= r; k++) { const b = get(x + dx * k, y + 1, z + dz * k); if (b > 0 && BLOCKS[b]?.solid !== false && !BLOCKS[b]?.replaceable) { encl++; break; } }
  let height = 0; for (let k = 2; k <= 12; k++) { const b = get(x, y + k, z); if (b > 0 && !BLOCKS[b]?.replaceable) { height = k; break; } }
  if (height) encl++;
  // what the chests hold, and monsters kept near
  let chestW = 0, chestF = 0;
  for (const st of extra?.chests || []) { const d = ITEMS[st?.id]; if (!d) continue; const nm = d.name || '', k = st.n || 1;
    if (/^skycrystal(_block)?$|^verdant(_block)?$|^gold_(ingot|block)$|^embersteel_(ingot|block)$|^lumen_shard$|^sunshard$/.test(nm)) chestW += k * (/_block$/.test(nm) ? 9 : 1) * (/skycrystal|verdant|embersteel|sunshard/.test(nm) ? 1 : 0.4);
    if (d.food) chestF += k; }
  // art: every painting, banner, frame, carpet, statue and plant adds; more of one kind counts less each time, and
  // many kinds together count more (Leif: "you don't have to place any specific combinations; just all combined they help")
  let artSum = 0; for (const c of artKinds.values()) artSum += 3 * sat(c, 3);
  o.art = artSum * (1 + 0.1 * Math.min(6, Math.max(0, artKinds.size - 1)));
  const variety = sat(Math.max(0, kinds.size - 2), 10), symmetry = symN && o.built >= 8 ? sym / symN : 0;
  const out = {
    wealth: +sat(o.w + chestW / 8, 24).toFixed(3), art: +sat(o.art, 8).toFixed(3), comfort: +sat(o.comfort, 8).toFixed(3),
    light: +sat(o.light, 6).toFixed(3), heat: +sat(o.heat, 3).toFixed(3), shelves: +sat(o.shelf, 12).toFixed(3), food: +sat(o.food + chestF / 32, 8).toFixed(3),
    dark: +sat(o.dark + 1.5 * (extra?.monsters || 0), 6).toFixed(3), holy: +sat(o.holy, 6).toFixed(3), plants: +sat(o.plant, 6).toFixed(3),
    variety: +variety.toFixed(3), symmetry: +symmetry.toFixed(3), encl: +(encl / 9).toFixed(3), height: +sat(height, 5).toFixed(3), n: o.n, built: o.built,
  };
  out.craft = +(sat(o.built, 60) * (0.45 * out.variety + 0.25 * out.symmetry + 0.3 * out.encl) + 0.1 * out.height * out.encl).toFixed(3);
  const sum = 0.9 * out.wealth + 0.55 * out.art + 0.3 * out.comfort + 0.6 * out.craft + 0.2 * out.light + 0.2 * out.heat + 0.35 * out.shelves + 0.25 * out.food + 0.35 * out.dark + 0.25 * out.holy;
  // experience is power too (Leif): the player's lifetime experience amplifies what is built (never builds by itself)
  out.xp = +Math.max(0, Math.min(1, extra?.xp || 0)).toFixed(3);
  out.power = +sat(sum + 0.3 * out.xp * Math.min(1, sum / 0.5), 1.6).toFixed(3);
  const f = extra?.field || {};
  out.polarity = +Math.max(-1, Math.min(1, 0.6 * (out.holy + 0.3 * out.light) - 0.8 * out.dark + 0.5 * ((f.good || 0) - (f.dark || 0)))).toFixed(3);
  return out;
}

// ---- the nightly boon of the room you sleep in: [[effect, level, ticks]] by its power (bounded; 0 = classic)
export function restedOf(pp) {
  const P = pp?.power || 0, fx = [];
  if (P < 0.15) return fx;
  fx.push(['absorption', 1, Math.round(2400 + 6000 * P)]);
  fx.push(['mend', 1, Math.round(200 + 600 * P)]);
  if (P >= 0.4) fx.push(['luck', 1, Math.round(6000 * P)]);
  if (P >= 0.6) fx.push([pp.polarity < -0.25 ? 'might' : 'ward', 1, 3600]);
  return fx;
}
export const restedWord = P => P >= 0.6 ? 'Restored like a lord' : P >= 0.4 ? 'Well rested' : P >= 0.15 ? 'Rested' : '';
