// The pantry (Leif 2026-11-29: "all food like in Farmer's Delight. More food and more food effects, and evil and good.
// Powerful."): the new crops, ingredients, preserves and simple foods. Pure data, node-safe, append-only (ids are
// positions in these lists: blocks 36000-36115 crops, items 36400-36599).
//   CROPS     29 crops on farmland, rich soil, dark ground or as bushes and dwarf fruit trees; four stages each
//   ITEMS     seeds, produce, cuts, preserves, breads, drinks and the cursed and holy ingredients, with their food,
//             classic-style eat effects (eatFx: [effect, level, ticks, chance]) and their soul ({ pol, tier }:
//             pol -1 evil .. +1 holy, read by src/kitchen/powers.js)
//   RULES     ingredient vectors for the pot (src/kitchen/ingredients.js puts these first)
const s = sec => Math.round(sec * 20);

// crop: [block base name, plant item, harvest item, [min, max], extra drop [item, chance] | null, leaf, fruit, art kind,
//        soil, [min light, max light], pick (harvest by use, back to stage 1), soul, wild pool]
// soil: farmland (and rich farmland), shroom (dirt, rich soil, podzol, mycelium, moss, farmland), orchard (grass, dirt,
// farmland, rich soil). wild: a biome pattern for seeds found in tall grass, or 'evil' / 'holy' places.
export const CROPS = [
  ['barley', 'barley_seeds', 'barley', [1, 2], ['barley_seeds', 0.6], '#9ab858', '#e6c870', 'grain', 'farmland', [9, 15], false, null, /plain|meadow|steppe|savanna|field/],
  ['oats', 'oat_seeds', 'oats', [1, 2], ['oat_seeds', 0.6], '#8ab060', '#e8dca0', 'grain', 'farmland', [9, 15], false, null, /plain|meadow|taiga|hill|moor/],
  ['rye', 'rye_seeds', 'rye', [1, 2], ['rye_seeds', 0.6], '#7aa058', '#c8a868', 'grain', 'farmland', [8, 15], false, null, /taiga|hill|moor|tundra|cold/],
  ['corn', 'corn_seeds', 'corn', [1, 2], ['corn_seeds', 0.5], '#5aa83a', '#f4d040', 'stalk', 'farmland', [10, 15], false, null, /plain|savanna|jungle|field/],
  ['garlic', 'garlic', 'garlic', [2, 4], null, '#9ac870', '#f0ece0', 'bulb', 'farmland', [9, 15], false, null, /plain|meadow|hill/],
  ['leeks', 'leek_seeds', 'leek', [1, 2], ['leek_seeds', 0.5], '#5ab060', '#e8f0d0', 'stalk', 'farmland', [9, 15], false, null, /meadow|forest|plain/],
  ['turnips', 'turnip_seeds', 'turnip', [1, 3], ['turnip_seeds', 0.5], '#6ab050', '#e8d8e8', 'bulb', 'farmland', [8, 15], false, null, /taiga|hill|moor|plain/],
  ['peppers', 'pepper_seeds', 'red_pepper', [1, 3], ['pepper_seeds', 0.5], '#4a9a3a', '#e0301c', 'bush', 'farmland', [10, 15], false, null, /savanna|desert|jungle|badland|mesa/],
  ['beans', 'beans', 'beans', [2, 4], null, '#5ab040', '#7ab848', 'stalk', 'farmland', [9, 15], false, null, /plain|forest|meadow|jungle/],
  ['cucumbers', 'cucumber_seeds', 'cucumber', [1, 3], ['cucumber_seeds', 0.5], '#4aa83a', '#3a8a2a', 'bush', 'farmland', [9, 15], false, null, /swamp|river|plain|jungle/],
  ['thyme', 'thyme', 'thyme', [1, 3], null, '#6a9a50', '#b8a0d0', 'herb', 'farmland', [9, 15], false, null, /hill|meadow|mountain|savanna/],
  ['sage', 'sage', 'sage', [1, 3], null, '#8aa888', '#a0b8a0', 'herb', 'farmland', [9, 15], false, null, /hill|savanna|desert|meadow/],
  ['mint', 'mint', 'mint', [1, 3], null, '#4ac060', '#7ae090', 'herb', 'farmland', [8, 15], false, null, /river|swamp|forest|meadow/],
  ['dill', 'dill', 'dill', [1, 3], null, '#7ab848', '#e8e060', 'herb', 'farmland', [9, 15], false, null, /plain|beach|coast|meadow/],
  ['mustard', 'mustard_seeds', 'mustard_seeds', [2, 4], null, '#7ab040', '#f0d020', 'herb', 'farmland', [9, 15], false, null, /plain|field|meadow/],
  ['saffron', 'saffron_corm', 'saffron', [1, 1], ['saffron_corm', 0.7], '#6a9a48', '#a040c0', 'herb', 'farmland', [11, 15], false, null, /desert|savanna|badland|mesa|steppe/],
  ['ginger', 'ginger', 'ginger', [1, 3], null, '#5ab040', '#d8b060', 'bulb', 'farmland', [9, 15], false, null, /jungle|swamp|bamboo/],
  ['chanterelles', 'chanterelle', 'chanterelle', [1, 3], null, '#8a7a50', '#f0a020', 'shroom', 'shroom', [0, 11], false, null, /forest|taiga|birch|dark/],
  ['morels', 'morel', 'morel', [1, 2], null, '#7a6a48', '#a8885a', 'shroom', 'shroom', [0, 11], false, null, /forest|taiga|dark|old/],
  ['deathcaps', 'deathcap', 'deathcap', [1, 2], null, '#6a6a50', '#d8e0b0', 'shroom', 'shroom', [0, 9], false, { pol: -1, tier: 1 }, 'evil'],
  ['blackcurrant_bush', 'blackcurrants', 'blackcurrants', [2, 3], null, '#3a7a30', '#2a1a3a', 'shrub', 'orchard', [8, 15], true, null, /forest|taiga|meadow/],
  ['gooseberry_bush', 'gooseberries', 'gooseberries', [2, 3], null, '#4a8a38', '#a8d070', 'shrub', 'orchard', [8, 15], true, null, /forest|plain|hill/],
  ['grapevine', 'grapevine_cutting', 'grapes', [2, 4], null, '#5a9a3a', '#6a2a7a', 'vine', 'orchard', [10, 15], true, null, /savanna|hill|plain|mediterr/],
  ['pear_tree', 'pear', 'pear', [1, 3], null, '#4a8a3a', '#d8d050', 'tree', 'orchard', [9, 15], true, null, /forest|plain|meadow/],
  ['plum_tree', 'plum', 'plum', [1, 3], null, '#4a7a3a', '#6a2a6a', 'tree', 'orchard', [9, 15], true, null, /forest|hill|meadow/],
  ['cherry_tree', 'cherries', 'cherries', [2, 4], null, '#4a8a40', '#c81830', 'tree', 'orchard', [9, 15], true, null, /forest|cherry|hill|meadow/],
  ['angelica', 'angelica', 'angelica', [1, 2], null, '#7ac868', '#f8f4d8', 'herb', 'farmland', [12, 15], false, { pol: 1, tier: 1 }, 'holy'],
  ['mandrakes', 'mandrake_root', 'mandrake_root', [1, 2], null, '#3a5a38', '#8a5a3a', 'bulb', 'farmland', [0, 7], false, { pol: -1, tier: 2 }, 'evil'],
  ['nightshade_bush', 'nightshade_berries', 'nightshade_berries', [2, 3], null, '#2a4a30', '#1a1028', 'shrub', 'orchard', [0, 9], true, { pol: -1, tier: 1 }, 'evil'],
].map(([name, plant, crop, n, extra, leaf, fruit, art, soil, light, pick, soul, wild], i) => ({ name, plant, crop, n, extra, leaf, fruit, art, soil, light, pick, soul, wild, base: 36000 + i * 4 }));
export const CROP_BY = Object.fromEntries(CROPS.map(c => [c.name, c]));

// items: [name, opts]. Food items carry food/sat; eatFx are rolled on eating (main.js); soul is the polarity they carry;
// returns: the container handed back (drinks); art: the painter kind in src/kitchen/menuart.js; col: its colours
const fx = (k, sec, lvl = 1, ch = 1) => [k, lvl, s(sec), ch];
const EVIL1 = { pol: -1, tier: 1 }, EVIL2 = { pol: -1, tier: 2 }, HOLY1 = { pol: 1, tier: 1 }, HOLY2 = { pol: 1, tier: 2 };
export const ITEMS_LIST = [
  // seeds and plantable produce
  ['barley_seeds', { art: 'seeds', col: ['#c8a860'] }], ['oat_seeds', { art: 'seeds', col: ['#d8c890'] }], ['rye_seeds', { art: 'seeds', col: ['#a88850'] }],
  ['corn_seeds', { art: 'seeds', col: ['#f0c830'] }], ['leek_seeds', { art: 'seeds', col: ['#3a3a30'] }], ['turnip_seeds', { art: 'seeds', col: ['#7a4a3a'] }],
  ['pepper_seeds', { art: 'seeds', col: ['#f0e0a0'] }], ['cucumber_seeds', { art: 'seeds', col: ['#f0ecd0'] }], ['saffron_corm', { art: 'bulb', col: ['#a8885a', '#6a9a48'] }],
  // produce
  ['barley', { art: 'sheaf', col: ['#e6c870', '#a89040'] }], ['oats', { art: 'sheaf', col: ['#e8dca0', '#b0a060'] }], ['rye', { art: 'sheaf', col: ['#c8a868', '#8a6a38'] }],
  ['corn', { food: 3, sat: 0.4, art: 'cob', col: ['#f4d040', '#6ab040'] }], ['garlic', { food: 1, sat: 0.2, art: 'garlic', col: ['#f4f0e4', '#c8b8a0'] }],
  ['leek', { food: 1, sat: 0.4, art: 'leek', col: ['#eef4dc', '#5ab060'] }], ['turnip', { food: 2, sat: 0.5, art: 'root', col: ['#f0e8e8', '#a04a90', '#6ab050'] }],
  ['red_pepper', { food: 2, sat: 0.4, art: 'pepper', col: ['#e0301c', '#4a9a3a'] }], ['beans', { food: 1, sat: 0.4, art: 'pod', col: ['#7ab848', '#5a9a30'] }],
  ['cucumber', { food: 2, sat: 0.3, art: 'cucumber', col: ['#3a8a2a', '#8ad060'] }],
  ['thyme', { art: 'sprig', col: ['#6a9a50', '#b8a0d0'] }], ['sage', { art: 'sprig', col: ['#8aa888', '#c0d0c0'] }], ['mint', { food: 1, sat: 0.1, art: 'sprig', col: ['#4ac060', '#90f0a0'] }],
  ['dill', { art: 'sprig', col: ['#7ab848', '#e8e060'] }], ['mustard_seeds', { art: 'seeds', col: ['#e8c020'] }], ['saffron', { art: 'threads', col: ['#e04a10', '#f0a020'] }],
  ['ginger', { art: 'root', col: ['#d8b060', '#b08840', '#d8c890'] }],
  ['chanterelle', { food: 2, sat: 0.4, art: 'shroom', col: ['#f0a020', '#f8d070'] }], ['morel', { food: 2, sat: 0.5, art: 'morel', col: ['#a8885a', '#6a5030'] }],
  ['deathcap', { food: 1, sat: 0.1, art: 'shroom', col: ['#d8e0b0', '#f4f4e4'], poison: [['poison', 2, s(12), 1]], soul: EVIL1 }],
  ['blackcurrants', { food: 2, sat: 0.2, art: 'berries', col: ['#2a1a3a', '#5a3a6a'] }], ['gooseberries', { food: 2, sat: 0.2, art: 'berries', col: ['#a8d070', '#e0f0b0'] }],
  ['grapes', { food: 2, sat: 0.3, art: 'grapes', col: ['#6a2a7a', '#a050b0'] }], ['pear', { food: 4, sat: 0.3, art: 'pear', col: ['#d8d050', '#a8b030'] }],
  ['plum', { food: 3, sat: 0.3, art: 'fruit', col: ['#6a2a6a', '#a050a0'] }], ['cherries', { food: 2, sat: 0.2, art: 'cherries', col: ['#c81830', '#ff6070'] }],
  ['angelica', { food: 1, sat: 0.3, art: 'sprig', col: ['#7ac868', '#f8f4d8'], soul: HOLY1, eatFx: [fx('mend', 4)] }],
  ['mandrake_root', { food: 2, sat: 0.2, art: 'mandrake', col: ['#8a5a3a', '#3a5a38'], soul: EVIL2, eatFx: [fx('night_sight', 30), fx('hunger', 20)] }],
  ['nightshade_berries', { food: 1, sat: 0.1, art: 'berries', col: ['#1a1028', '#4a2a5a'], soul: EVIL1, poison: [['poison', 1, s(5), 0.6]] }],
  // cuts and kitchen basics
  ['butter', { food: 1, sat: 0.2, art: 'butter', col: ['#f8e070'] }], ['raw_sausage', { food: 2, sat: 0.3, meat: true, art: 'sausage', col: ['#d87060'], poison: [['hunger', 1, 300, 0.2]] }],
  ['sausage', { food: 6, sat: 0.7, meat: true, art: 'sausage', col: ['#8a4024'] }], ['flatbread', { food: 4, sat: 0.5, art: 'flat', col: ['#e8c880'] }],
  ['rye_bread', { food: 5, sat: 0.7, art: 'loaf', col: ['#8a5a30'], eatFx: [fx('sated', 60)] }], ['barley_bread', { food: 5, sat: 0.6, art: 'loaf', col: ['#c89850'] }],
  ['oatcakes', { food: 4, sat: 0.6, art: 'cakes', col: ['#d8b878'], eatFx: [fx('sated', 90)] }],
  ['roasted_corn', { food: 5, sat: 0.6, art: 'cob', col: ['#e0a830', '#7a9a40'] }], ['roasted_pepper', { food: 4, sat: 0.6, art: 'pepper', col: ['#a83018', '#4a7a2a'], eatFx: [fx('comfort', 60)] }],
  ['roasted_garlic', { food: 3, sat: 0.5, art: 'garlic', col: ['#e0b870', '#a87840'], eatFx: [fx('ward', 30)] }],
  ['fried_chanterelles', { food: 5, sat: 0.6, art: 'pile', col: ['#e08a18', '#f8c060'], eatFx: [fx('night_sight', 30)] }],
  ['fried_morels', { food: 5, sat: 0.7, art: 'pile', col: ['#7a5a30', '#c8a070'], eatFx: [fx('night_sight', 45)] }],
  // preserves (drying rack, smoking over a fire, the crock)
  ['jerky', { food: 5, sat: 0.6, meat: true, art: 'jerky', col: ['#7a3020'], eatFx: [fx('sated', 120)] }],
  ['dried_fish', { food: 4, sat: 0.5, art: 'fillet', col: ['#c8a070'], eatFx: [fx('water_breath', 20)] }],
  ['smoked_fish', { food: 6, sat: 0.8, art: 'fillet', col: ['#a86030'], eatFx: [fx('water_breath', 40)] }],
  ['smoked_sausage', { food: 7, sat: 0.8, meat: true, art: 'sausage', col: ['#6a2a18'], eatFx: [fx('might', 30)] }],
  ['raisins', { food: 2, sat: 0.3, art: 'pile', col: ['#4a2030', '#7a4050'], eatFx: [fx('haste', 30)] }],
  ['prunes', { food: 3, sat: 0.3, art: 'pile', col: ['#3a1a30', '#6a3a5a'] }],
  ['dried_apple', { food: 3, sat: 0.4, art: 'rings', col: ['#e8c878', '#c84030'] }],
  ['dried_herbs', { art: 'bundle', col: ['#7a8a48', '#a8a060'] }], ['dried_mushrooms', { food: 2, sat: 0.4, art: 'pile', col: ['#a88050', '#d8b080'] }],
  ['pickles', { food: 2, sat: 0.4, art: 'jar', col: ['#5a9a30', '#c8d8a0'], eatFx: [fx('sated', 60)] }],
  ['sauerkraut', { food: 3, sat: 0.5, art: 'jar', col: ['#e8e0a0', '#c8d8a0'], eatFx: [fx('sated', 90)] }],
  ['pickled_onions', { food: 2, sat: 0.4, art: 'jar', col: ['#f0e0f0', '#d8c8b0'], eatFx: [fx('ward', 30)] }],
  ['pickled_beets', { food: 2, sat: 0.5, art: 'jar', col: ['#a02040', '#d07090'], eatFx: [fx('mend', 4)] }],
  ['pickled_peppers', { food: 3, sat: 0.4, art: 'jar', col: ['#e0401c', '#f0c0a0'], eatFx: [fx('fire_ward', 30)] }],
  ['pickled_turnips', { food: 3, sat: 0.4, art: 'jar', col: ['#e8a0d0', '#f0e0e8'] }],
  ['aged_cheese', { food: 4, sat: 0.8, art: 'wedge', col: ['#f0b830', '#c88010'], eatFx: [fx('sated', 120)] }],
  // drinks from the crock (a bottle comes back)
  ['red_wine', { food: 1, sat: 0.2, art: 'bottle', col: ['#6a1028'], returns: true, eatFx: [fx('comfort', 120), fx('ward', 60), fx('slow', 10, 1, 0.3)] }],
  ['cider', { food: 2, sat: 0.2, art: 'bottle', col: ['#e8b040'], returns: true, eatFx: [fx('comfort', 90), fx('swift', 60)] }],
  ['mead', { food: 2, sat: 0.3, art: 'bottle', col: ['#f0c040'], returns: true, eatFx: [fx('comfort', 120), fx('might', 60), fx('slow', 10, 1, 0.3)] }],
  ['barley_ale', { food: 2, sat: 0.3, art: 'bottle', col: ['#c08020'], returns: true, eatFx: [fx('might', 90), fx('sated', 60), fx('slow', 10, 1, 0.4)] }],
  // the dark pantry (The Deep, cursed places, dread magic) and the holy one
  // blessed and cursed are properties, not items (Leif 2026-11-30, src/itemprops.js): these three old ids are aliases,
  // hidden; every stack of one becomes salt or bread with the property (load, give, trades, loot)
  ['grave_salt', { art: 'salt', col: ['#4a4a5a', '#7a6a8a'], soul: EVIL1, alias: { of: 'salt', pr: { cursed: 1 } }, hidden: true }],
  ['deep_truffle', { food: 3, sat: 0.6, art: 'truffle', col: ['#2a1a28', '#5a3a5a'], soul: EVIL2, eatFx: [fx('night_sight', 60)] }],
  ['raw_blood_pudding', { food: 1, sat: 0.2, meat: true, art: 'sausage', col: ['#5a1018'], soul: EVIL1, poison: [['hunger', 1, 300, 0.5]] }],
  ['blood_pudding', { food: 6, sat: 0.8, meat: true, art: 'sausage', col: ['#2a0810'], soul: EVIL1, eatFx: [fx('might', 120), fx('night_sight', 120)] }],
  ['blessed_salt', { art: 'salt', col: ['#f8f4e8', '#f0e0a0'], soul: HOLY1, alias: { of: 'salt', pr: { blessed: 1 } }, hidden: true }],
  ['blessed_bread', { food: 5, sat: 0.7, art: 'loaf', col: ['#f0d090', '#fff0b0'], soul: HOLY1, eatFx: [fx('mend', 6)], alias: { of: 'bread', pr: { blessed: 1 } }, hidden: true }],
  ['sacred_loaf', { food: 7, sat: 0.9, art: 'loaf', col: ['#f8d870', '#fff8d0'], soul: HOLY2, eatFx: [fx('mend', 10), fx('absorption', 60)] }],
  ['angelica_cordial', { food: 1, sat: 0.2, art: 'bottle', col: ['#e8f0c0'], returns: true, soul: HOLY1, cures: ['poison'], eatFx: [fx('mend', 6)] }],
  ['nightshade_wine', { food: 1, sat: 0.1, art: 'bottle', col: ['#1a0820'], returns: true, soul: EVIL1, eatFx: [fx('night_sight', 300), fx('invis', 30, 1, 0.5)] }],
  // the cook's notes: a tavern cook's handwritten recipes (teaches dishes, the secret ones first)
  ['cooks_notes', { art: 'notes', col: ['#e8dcc0', '#6a4a2a'], maxStack: 16 }],
  ['drying_rack', { art: 'rack', col: ['#a87a44'] }],
  ['grapevine_cutting', { art: 'cutting', col: ['#7a5230', '#5a9a3a'], display: 'Grapevine Cutting' }],
].map(([name, o], i) => ({ name, id: 36400 + i, ...o }));
export const ITEM_BY = Object.fromEntries(ITEMS_LIST.map(d => [d.name, d]));

// ingredient vectors for the pot: [test, category, vector] (src/kitchen/ingredients.js V shape)
export const PANTRY_RULES = [
  [/^deathcap$/, 'mushroom', { nut: 1, sat: 0.2, asp: { poison: 0.45, dark: 0.12, sight: 0.05 }, col: '#d8e0b0', sweet: -0.3 }],
  [/^mandrake_root$/, 'veg', { nut: 2, sat: 0.3, cook: 1.3, asp: { dark: 0.2, sight: 0.06, might: 0.05 }, col: '#6a4a2a', sweet: -0.4 }],
  [/^nightshade/, 'fruit', { nut: 1, sat: 0.1, asp: { dark: 0.14, poison: 0.12, sight: 0.04 }, col: '#2a1838', sweet: 0.1 }],
  [/^grave_salt$/, 'mineral', { nut: 0, sat: 0, asp: { dark: 0.18, binding: 0.08, decay: 0.04 }, col: '#4a4a5a', vol: 0.2 }],
  [/^deep_truffle$/, 'mushroom', { nut: 3, sat: 0.6, cook: 1.2, asp: { dark: 0.16, might: 0.06, nourish: 0.05 }, col: '#2a1a28' }],
  [/blood_pudding/, 'meat', { nut: 5, sat: 0.7, asp: { might: 0.08, dark: 0.08, warmth: 0.04 }, col: '#3a0a10' }],
  [/^angelica/, 'herb', { nut: 0.8, sat: 0.3, asp: { light: 0.16, mend: 0.06, cleanse: 0.12 }, col: '#e8f0c0', sweet: 0.1, vol: 0.5 }],
  [/^blessed_salt$/, 'mineral', { nut: 0, sat: 0, asp: { light: 0.15, cleanse: 0.1, binding: 0.05 }, col: '#f8f4e8', vol: 0.2 }],
  [/blessed_bread|sacred_loaf/, 'grain', { nut: 4.5, sat: 0.6, asp: { light: 0.12, mend: 0.04, binding: 0.2 }, col: '#f0d090', sweet: 0.1 }],
  [/^(barley|oats|rye)$/, 'grain', { nut: 1.6, sat: 0.5, cook: 1.8, asp: { binding: 0.25, nourish: 0.06 }, col: '#d8c088', vol: 1.2 }],
  [/_seeds$|saffron_corm/, 'grain', { nut: 0.4, sat: 0.2, asp: { binding: 0.05, nourish: 0.02 }, col: '#b09060', vol: 0.3 }],
  [/^(rye|barley)_bread$|oatcakes|flatbread/, 'grain', { nut: 4, sat: 0.6, asp: { binding: 0.2, nourish: 0.05 }, col: '#c89a50' }],
  [/^(roasted_)?corn$/, 'veg', { nut: 2.5, sat: 0.5, cook: 1.5, asp: { nourish: 0.05, warmth: 0.02 }, col: '#f4d040', sweet: 0.3, vol: 1.1 }],
  [/garlic/, 'veg', { nut: 0.8, sat: 0.3, cook: 1.4, asp: { ward: 0.08, mend: 0.03, cleanse: 0.04 }, col: '#f0ece0', sweet: -0.3, vol: 0.5 }],
  [/^leek$/, 'veg', { nut: 1.5, sat: 0.4, cook: 1.4, asp: { warmth: 0.04, nourish: 0.03 }, col: '#d8e8b0' }],
  [/turnip/, 'veg', { nut: 2, sat: 0.5, cook: 1.5, asp: { binding: 0.1, nourish: 0.04 }, col: '#e8d8e0', vol: 1.1 }],
  [/pepper/, 'veg', { nut: 1.5, sat: 0.4, cook: 1.3, asp: { warmth: 0.14, might: 0.03 }, col: '#e0301c', sweet: 0.1 }],
  [/^beans$/, 'veg', { nut: 1.5, sat: 0.6, cook: 1.8, asp: { nourish: 0.06, binding: 0.1 }, col: '#a87048' }],
  [/cucumber|^pickles$/, 'veg', { nut: 1.5, sat: 0.3, asp: { chill: 0.04, cleanse: 0.03 }, col: '#6ab040' }],
  [/sauerkraut/, 'veg', { nut: 2.5, sat: 0.5, asp: { ward: 0.04, nourish: 0.04 }, col: '#e8e0a0', sweet: -0.2 }],
  [/^pickled_/, 'veg', { nut: 2, sat: 0.4, asp: { ward: 0.03 }, col: '#c8a080', sweet: -0.2 }],
  [/^thyme$/, 'herb', { nut: 0.3, sat: 0.2, asp: { ward: 0.06, warmth: 0.03 }, col: '#6a9a50', vol: 0.3 }],
  [/^sage$/, 'herb', { nut: 0.3, sat: 0.2, asp: { lore: 0.04, mend: 0.04 }, col: '#8aa888', vol: 0.3 }],
  [/^mint$/, 'herb', { nut: 0.4, sat: 0.2, asp: { swift: 0.07, chill: 0.03 }, col: '#4ac060', sweet: 0.1, vol: 0.3 }],
  [/^dill$/, 'herb', { nut: 0.3, sat: 0.2, asp: { breath: 0.07 }, col: '#7ab848', vol: 0.3 }],
  [/^mustard_seeds$/, 'herb', { nut: 0.3, sat: 0.2, asp: { warmth: 0.07, might: 0.02 }, col: '#e8c020', vol: 0.3 }],
  [/^saffron$/, 'herb', { nut: 0.2, sat: 0.3, asp: { luck: 0.1, light: 0.04, warmth: 0.03 }, col: '#e04a10', vol: 0.2, amp: 0.15 }],
  [/^ginger$/, 'herb', { nut: 0.6, sat: 0.3, asp: { warmth: 0.12, mend: 0.03, cleanse: 0.04 }, col: '#d8b060', vol: 0.4 }],
  [/dried_herbs/, 'herb', { nut: 0.2, sat: 0.2, asp: { ward: 0.04, mend: 0.03, warmth: 0.03 }, col: '#7a8a48', vol: 0.2 }],
  [/chanterelle/, 'mushroom', { nut: 2.2, sat: 0.5, cook: 1.4, asp: { sight: 0.06, nourish: 0.05 }, col: '#f0a020' }],
  [/morel/, 'mushroom', { nut: 2.4, sat: 0.6, cook: 1.4, asp: { sight: 0.08, might: 0.03 }, col: '#a8885a' }],
  [/dried_mushrooms/, 'mushroom', { nut: 2, sat: 0.5, cook: 1.3, asp: { sight: 0.04, nourish: 0.05 }, col: '#a88050' }],
  [/blackcurrant|gooseberr|cherries|grapes|raisins|prunes/, 'fruit', { nut: 1.5, sat: 0.3, asp: { mend: 0.03, swift: 0.02 }, col: '#6a2a5a', sweet: 0.5 }],
  [/^pear$|^plum$|dried_apple/, 'fruit', { nut: 2.5, sat: 0.3, asp: { mend: 0.03, haste: 0.02 }, col: '#c8b040', sweet: 0.5 }],
  [/^butter$/, 'dairy', { nut: 1, sat: 0.6, asp: { binding: 0.15, warmth: 0.03 }, col: '#f8e070', vol: 0.4 }],
  [/aged_cheese/, 'dairy', { nut: 3.5, sat: 0.8, asp: { binding: 0.15, nourish: 0.05 }, col: '#f0b830' }],
  [/sausage|jerky/, 'meat', { nut: 5, sat: 0.7, asp: { might: 0.05, warmth: 0.05, binding: 0.08 }, col: '#8a4024' }],
  [/(dried|smoked)_fish/, 'fish', { nut: 4.5, sat: 0.6, asp: { breath: 0.06 }, col: '#c8a070' }],
  [/^(red_wine|cider|mead|barley_ale)$/, 'sweet', { nut: 1, sat: 0.2, asp: { warmth: 0.06, comfort: 0.04 }, col: '#a04050', sweet: 0.4, vol: 0.8 }],
];

// drying rack (sun and wind) and smoking (the rack over a fire): input name -> output name
export const DRY = { raw_beef: 'jerky', steak: 'jerky', minced_beef: 'jerky', raw_meat: 'jerky', silverfin: 'dried_fish', rosefin: 'dried_fish', fish_slice: 'dried_fish', grapes: 'raisins', plum: 'prunes', apple: 'dried_apple', thyme: 'dried_herbs', sage: 'dried_herbs', dill: 'dried_herbs', mint: 'dried_herbs', chanterelle: 'dried_mushrooms', morel: 'dried_mushrooms', brown_mushroom: 'dried_mushrooms', kelp: 'dried_kelp' };
export const SMOKE = { ...DRY, silverfin: 'smoked_fish', rosefin: 'smoked_fish', fish_slice: 'smoked_fish', dried_fish: 'smoked_fish', raw_sausage: 'smoked_sausage', sausage: 'smoked_sausage', ham: 'smoked_ham' };
export const RACK_TICKS = { dry: 2400, smoke: 1200 };   // two minutes in the sun, one over a fire
// the crock: [inputs (names, n each), needs salt, output name, n, ticks]. Brine pickles, the rest ferments
export const CROCK = [
  [['cucumber'], true, 'pickles', 2], [['cabbage'], true, 'sauerkraut', 2], [['cabbage_leaf'], true, 'sauerkraut', 1], [['onion'], true, 'pickled_onions', 2],
  [['beetroot'], true, 'pickled_beets', 2], [['red_pepper'], true, 'pickled_peppers', 2], [['turnip'], true, 'pickled_turnips', 2],
  [['milk_bucket'], true, 'aged_cheese', 3, 'bucket'], [['cheese'], false, 'aged_cheese', 1],
  [['grapes'], false, 'red_wine', 1], [['apple'], false, 'cider', 1], [['honey_bottle'], false, 'mead', 1, 'glass_flask'], [['barley'], false, 'barley_ale', 1],
  [['nightshade_berries'], false, 'nightshade_wine', 1], [['angelica'], false, 'angelica_cordial', 1],
].map(([ins, salt, out, n, back]) => ({ ins, salt, out, n, back: back || null }));
export const CROCK_TICKS = 3600;   // three minutes sealed
