// The menu: the new dishes of the cooking pot (soups, stews, drinks, assembled plates), the skillet and the oven, and
// the new feasts. Every entry is our own dish with a real-sounding name; effects are strong and named (Leif
// 2026-11-29: "more food effects, and evil and good. Powerful"). Append-only: item ids are positions
// (pot dishes 36600+, feast portions 36800+, feast blocks 36120+, placed plates 36160+).
//   needs    the pot recipe shape (src/kitchen/recipes.js): [names] | { any: [names], n } | { re, n }
//   dry      assembled in the pot without water, served by hand; drink: served into a glass flask
//   effects  [{ key, ticks, level }]: always given (chance 1), scaled a little by the portion's food
//   soul     { pol, tier }: pol +1 holy / -1 evil, tier 1..3 (src/kitchen/powers.js: what it does to you)
//   secret   hidden in the recipe book until a tavern cook's notes teach it
//   art      the plated / bowl / flask look (src/kitchen/menuart.js)
const s = sec => Math.round(sec * 20);
const E = (key, sec, level = 1) => ({ key, ticks: s(sec), base: 6, level });
const BEEF = ['raw_beef', 'steak', 'minced_beef', 'beef_patty'], CHICKEN = ['raw_chicken', 'cooked_chicken', 'chicken_cuts', 'cooked_chicken_cuts'];
const MUTTON = ['mutton', 'cooked_mutton'], FISH = ['silverfin', 'rosefin', 'fish_slice', 'cooked_silverfin', 'cooked_rosefin', 'cooked_fish_slice', 'dried_fish', 'smoked_fish'];
const POTATO = ['potato', 'baked_potato'], HERB = ['thyme', 'sage', 'dill', 'mint', 'dried_herbs'], SWEET = ['sugar', 'honey_bottle', 'honeycomb'];
const MEAT = [...BEEF, ...CHICKEN, ...MUTTON, 'raw_meat', 'cooked_meat', 'raw_rabbit', 'cooked_rabbit', 'ham', 'smoked_ham', 'bacon', 'cooked_bacon', 'sausage', 'jerky'];
const SHROOM = ['chanterelle', 'morel', 'dried_mushrooms', 'brown_mushroom'];
const BREAD = ['bread', 'rye_bread', 'barley_bread', 'flatbread', 'bun'], CHEESE = ['cheese', 'aged_cheese'], PICKLE = ['pickles', 'pickled_onions', 'pickled_beets', 'sauerkraut', 'pickled_peppers', 'pickled_turnips'];
const DARK_MEAT = ['pale_husk', 'raw_meat', 'raw_beef', 'mutton', 'blood_pudding'];
const DRY = { dry: true, container: null }, DRINK = { drink: true, container: 'glass_flask' };
const HOLY1 = { pol: 1, tier: 1 }, HOLY2 = { pol: 1, tier: 2 }, HOLY3 = { pol: 1, tier: 3 }, EVIL1 = { pol: -1, tier: 1 }, EVIL2 = { pol: -1, tier: 2 }, EVIL3 = { pol: -1, tier: 3 };

// art: { k: 'bowl' | 'flask' | 'plate' | 'skewer' | 'toast' | 'pie' | 'loaf' | 'roll', col: [main, accent, ...] }
export const MENU_RECIPES = [
  // ---- hearty soups and stews (the good table)
  { key: 'leek_and_potato_soup', needs: [['leek'], POTATO, ['milk_bucket', 'butter']], effects: [E('comfort', 180), E('sated', 300)], art: { k: 'bowl', col: ['#e8e4c0', '#7ab858'] } },
  { key: 'garlic_broth', needs: [{ any: ['garlic', 'roasted_garlic'], n: 2 }, ['bone', 'chicken_cuts', 'raw_chicken']], effects: [E('ward', 120), E('mend', 20)], art: { k: 'bowl', col: ['#e8d8a8', '#f8f4e4'] } },
  { key: 'barley_stew', needs: [['barley'], [...BEEF, ...MUTTON], ['carrot', 'turnip', 'leek']], effects: [E('nourishment', 240), E('might', 120)], art: { k: 'bowl', col: ['#8a5a34', '#e6c870'] } },
  { key: 'oat_porridge', needs: [{ any: ['oats'], n: 2 }, ['milk_bucket', 'honey_bottle', 'blackcurrants', 'gooseberries', 'raisins', 'sugar']], effects: [E('sated', 360), E('comfort', 120)], art: { k: 'bowl', col: ['#e8dcb8', '#5a3a6a'] } },
  { key: 'turnip_stew', needs: [['turnip'], POTATO, ['onion', 'leek']], effects: [E('comfort', 200), E('sated', 200)], art: { k: 'bowl', col: ['#d8c0b0', '#a04a90'] } },
  { key: 'corn_chowder', needs: [['corn', 'roasted_corn'], ['milk_bucket', 'butter'], POTATO], effects: [E('comfort', 240), E('sated', 240)], art: { k: 'bowl', col: ['#f0dc90', '#f4c030'] } },
  { key: 'bean_stew', needs: [{ any: ['beans'], n: 2 }, ['onion', 'garlic'], ['tomato', 'tomato_sauce', 'red_pepper']], effects: [E('nourishment', 300)], art: { k: 'bowl', col: ['#a85a38', '#e8c080'] } },
  { key: 'pepper_pot', needs: [['red_pepper', 'roasted_pepper'], MEAT, ['onion', 'garlic']], effects: [E('comfort', 300), E('fire_ward', 120), E('might', 60)], art: { k: 'bowl', col: ['#c83a1c', '#f08a40'] } },
  { key: 'mushroom_soup', needs: [{ any: ['chanterelle', 'morel', 'dried_mushrooms'], n: 2 }, ['milk_bucket', 'butter']], effects: [E('night_sight', 120), E('nourishment', 180)], art: { k: 'bowl', col: ['#c8a878', '#f0a020'] } },
  { key: 'forest_stew', needs: [['chanterelle'], ['morel'], ['raw_rabbit', 'cooked_rabbit', ...CHICKEN]], effects: [E('night_sight', 180), E('swift', 120), E('nourishment', 240)], art: { k: 'bowl', col: ['#8a6a40', '#f0a020'] } },
  { key: 'herb_chicken_soup', needs: [CHICKEN, HERB, ['carrot', 'leek']], effects: [E('mend', 30), E('comfort', 300)], art: { k: 'bowl', col: ['#e8c870', '#6a9a50'] } },
  { key: 'minted_lamb_stew', needs: [MUTTON, ['mint'], POTATO], effects: [E('swift', 180), E('nourishment', 240)], art: { k: 'bowl', col: ['#8a5038', '#4ac060'] } },
  { key: 'fishermans_stew', needs: [{ any: FISH, n: 2 }, ['dill', 'dried_herbs'], POTATO], effects: [E('water_breath', 240), E('nourishment', 240)], art: { k: 'bowl', col: ['#e0c8a0', '#7ab848'] } },
  { key: 'saffron_rice', needs: [['rice'], ['saffron'], ['onion', 'garlic']], effects: [E('luck', 300), E('sated', 240)], art: { k: 'bowl', col: ['#f4b020', '#e04a10'] } },
  { key: 'ginger_soup', needs: [['ginger'], [...CHICKEN, ...FISH, ...BEEF], ['garlic', 'onion']], effects: [E('mend', 40), E('comfort', 360)], cures: 0.6, art: { k: 'bowl', col: ['#e8c070', '#d8b060'] } },
  { key: 'plum_compote', needs: [{ any: ['plum', 'prunes'], n: 2 }, SWEET], effects: [E('haste', 150)], art: { k: 'bowl', col: ['#7a2a6a', '#c060a0'] } },
  { key: 'cherry_soup', needs: [{ any: ['cherries'], n: 2 }, ['milk_bucket'], SWEET], effects: [E('swift', 150), E('haste', 60)], art: { k: 'bowl', col: ['#d83048', '#f8d0d8'] } },
  { key: 'hunters_stew', needs: [['raw_rabbit', 'cooked_rabbit', 'raw_meat', 'cooked_meat', ...MUTTON], SHROOM, ['thyme', 'sage', 'dried_herbs'], ['garlic', 'onion']], effects: [E('might', 180), E('nourishment', 300), E('night_sight', 60)], art: { k: 'bowl', col: ['#6a3a20', '#a8885a'] } },
  { key: 'royal_consomme', needs: [BEEF, ['saffron'], ['gold_nugget', 'gold_ingot'], ['thyme', 'sage']], effects: [E('absorption', 120, 2), E('mend', 30, 2), E('nourishment', 360), E('luck', 240)], secret: true, art: { k: 'bowl', col: ['#d8a040', '#f8e080'] } },
  { key: 'harvest_soup', needs: [['corn', 'roasted_corn'], ['beans'], ['pumpkin_slice', 'pumpkin'], ['leek', 'onion']], effects: [E('nourishment', 360), E('comfort', 240)], art: { k: 'bowl', col: ['#e8a040', '#7ab848'] } },
  { key: 'pease_pudding', needs: [{ any: ['beans'], n: 3 }, ['ham', 'smoked_ham', 'bacon']], effects: [E('sated', 480), E('ward', 60)], art: { k: 'bowl', col: ['#c8b860', '#d06a5a'] } },
  // ---- drinks (served into a glass flask)
  { key: 'mulled_cider', needs: [{ any: ['apple', 'cider'], n: 2 }, SWEET, ['ginger', 'saffron']], ...DRINK, effects: [E('comfort', 360), E('mend', 15)], art: { k: 'flask', col: ['#c87830'] } },
  { key: 'mint_tea', needs: [['mint'], SWEET], ...DRINK, effects: [E('swift', 150), E('haste', 90)], art: { k: 'flask', col: ['#8ad080'] } },
  { key: 'herbal_tea', needs: [{ any: HERB, n: 2 }], ...DRINK, effects: [E('mend', 20)], cures: 0.9, art: { k: 'flask', col: ['#a8a060'] } },
  { key: 'spiced_wine', needs: [['red_wine', 'grapes'], ['ginger', 'saffron', 'sugar']], ...DRINK, effects: [E('comfort', 300), E('ward', 120), E('might', 60)], art: { k: 'flask', col: ['#8a1830'] } },
  { key: 'honey_milk', needs: [['milk_bucket'], ['honey_bottle']], ...DRINK, effects: [E('comfort', 240), E('sated', 120)], cures: 0.5, art: { k: 'flask', col: ['#f8ecc0'] } },
  { key: 'ginger_tonic', needs: [['ginger'], ['honey_bottle', 'sugar'], ['mint', 'angelica']], ...DRINK, effects: [E('haste', 180), E('fire_ward', 120)], art: { k: 'flask', col: ['#e8c060'] } },
  // ---- holy meals (they push the soul toward the light; strongest cooked at a shrine)
  { key: 'pilgrims_broth', needs: [['angelica'], ['bone', ...CHICKEN], ['onion', 'leek', 'barley']], effects: [E('mend', 30), E('comfort', 300)], soul: HOLY1, art: { k: 'bowl', col: ['#f0e8c0', '#f8f4d8'] } },
  { key: 'vigil_soup', needs: [['angelica'], ['garlic', 'roasted_garlic'], ['barley', 'oats', 'rye'], ['blessed_salt']], effects: [E('ward', 240), E('night_sight', 240), E('mend', 30)], soul: HOLY2, art: { k: 'bowl', col: ['#f8f0d0', '#e8d890'] } },
  { key: 'angels_porridge', needs: [['angelica'], { any: ['oats', 'barley'], n: 2 }, ['honey_bottle', 'milk_bucket']], effects: [E('sated', 480), E('mend', 20)], soul: HOLY1, art: { k: 'bowl', col: ['#fff4d8', '#f0e0a0'] } },
  { key: 'sunrise_tea', needs: [['angelica'], ['honey_bottle'], ['saffron']], ...DRINK, effects: [E('glow', 120), E('luck', 300), E('swift', 120)], soul: HOLY2, cures: 1, art: { k: 'flask', col: ['#f8d860'] } },
  { key: 'saints_supper', needs: [['blessed_bread', 'sacred_loaf'], FISH, ['angelica'], ['gold_nugget', 'gold_ingot']], ...DRY, effects: [E('absorption', 240, 2), E('ward', 300), E('mend', 40, 2)], soul: HOLY3, secret: true, art: { k: 'plate', col: ['#f0d090', '#d8a070', '#7ac868', '#f8d040'] } },
  // ---- dark meals (power with a price: the shadow grows, the dread comes, the hunger for more)
  { key: 'gravecap_broth', needs: [['deathcap'], ['bone'], ['grave_salt']], effects: [E('night_sight', 300), E('might', 240)], soul: EVIL1, art: { k: 'bowl', col: ['#5a5a48', '#d8e0b0'] } },
  { key: 'mandrake_stew', needs: [['mandrake_root'], DARK_MEAT, ['nightshade_berries', 'deathcap']], effects: [E('might', 300, 2), E('night_sight', 600), E('ward', 300)], soul: EVIL2, art: { k: 'bowl', col: ['#3a2420', '#6a4a2a'] } },
  { key: 'dread_pottage', needs: [['mandrake_root'], ['deep_truffle'], ['grave_salt'], ['deathcap', 'nightshade_berries']], effects: [E('might', 600, 2), E('night_sight', 1200), E('absorption', 300, 2), E('swift', 300)], soul: EVIL3, secret: true, art: { k: 'bowl', col: ['#1a1020', '#5a3a5a'] } },
  { key: 'black_mass_wine', needs: [['nightshade_berries', 'nightshade_wine'], ['grave_salt'], ['red_wine', 'grapes']], ...DRINK, effects: [E('invis', 120), E('night_sight', 600), E('swift', 180)], soul: EVIL2, secret: true, art: { k: 'flask', col: ['#2a0818'] } },
  { key: 'husk_and_truffle', needs: [['pale_husk'], ['deep_truffle'], ['mandrake_root', 'grave_salt']], ...DRY, effects: [E('might', 360, 2), E('ward', 240)], soul: EVIL2, art: { k: 'plate', col: ['#5a4a3a', '#2a1a28', '#8a5a3a'] } },
  // ---- plates (assembled without water)
  { key: 'bubble_and_squeak', needs: [POTATO, ['cabbage', 'cabbage_leaf', 'sauerkraut'], ['onion', 'leek']], ...DRY, effects: [E('comfort', 200)], art: { k: 'plate', col: ['#d8b070', '#7ac050', '#a8743a'] } },
  { key: 'ploughmans_lunch', needs: [BREAD, CHEESE, PICKLE, ['apple', 'pear']], ...DRY, effects: [E('nourishment', 300), E('sated', 300)], art: { k: 'plate', col: ['#c89a50', '#f0b830', '#5a9a30', '#d83a30'] } },
  { key: 'stuffed_peppers', needs: [['red_pepper'], ['rice', 'barley'], ['minced_beef', 'mutton', 'sausage']], ...DRY, effects: [E('nourishment', 240), E('fire_ward', 90)], art: { k: 'plate', col: ['#e0301c', '#f0ecdc', '#7a4020'] } },
  { key: 'herb_roast_chicken', needs: [['cooked_chicken', 'cooked_chicken_cuts'], ['thyme', 'sage', 'dried_herbs'], ['garlic', 'roasted_garlic']], ...DRY, effects: [E('mend', 30), E('nourishment', 300)], art: { k: 'plate', col: ['#c88040', '#6a9a50', '#f0ece0'] } },
  { key: 'garlic_toast', needs: [BREAD, ['garlic', 'roasted_garlic'], ['butter']], ...DRY, effects: [E('ward', 120), E('comfort', 120)], art: { k: 'toast', col: ['#e0b060', '#f8e070', '#f0ece0'] } },
  { key: 'cheese_board', needs: [['aged_cheese'], ['grapes', 'raisins', 'pear'], BREAD], ...DRY, effects: [E('luck', 180), E('sated', 300)], art: { k: 'plate', col: ['#f0b830', '#6a2a7a', '#c89a50'] } },
  { key: 'sausage_and_mash', needs: [['sausage', 'smoked_sausage'], ['baked_potato', 'potato'], ['onion', 'butter']], ...DRY, effects: [E('nourishment', 360), E('might', 60)], art: { k: 'plate', col: ['#8a4024', '#f0e0b0', '#a8743a'] } },
  { key: 'fish_and_chips', needs: [['cooked_fish_slice', 'cooked_silverfin', 'cooked_rosefin', 'smoked_fish'], ['baked_potato']], ...DRY, effects: [E('nourishment', 240), E('water_breath', 90)], art: { k: 'plate', col: ['#d8a050', '#f0d070', '#7ab848'] } },
  { key: 'lamb_skewers', needs: [['cooked_mutton'], ['red_pepper', 'roasted_pepper'], ['onion']], ...DRY, effects: [E('might', 150), E('swift', 60)], art: { k: 'skewer', col: ['#8a4a2a', '#e0301c', '#e8d8b0'] } },
  { key: 'pickle_plate', needs: [{ any: PICKLE, n: 2 }, CHEESE], ...DRY, effects: [E('sated', 600)], art: { k: 'plate', col: ['#5a9a30', '#a02040', '#f0b830'] } },
  { key: 'corn_bread', needs: [['corn', 'roasted_corn'], ['wheat_flour', 'wheat'], ['egg', 'butter']], ...DRY, effects: [E('sated', 300)], art: { k: 'loaf', col: ['#f0c040', '#c89040'] } },
  { key: 'mushroom_toast', needs: [BREAD, ['fried_chanterelles', 'fried_morels', 'chanterelle', 'morel'], ['butter', 'garlic']], ...DRY, effects: [E('night_sight', 120), E('comfort', 120)], art: { k: 'toast', col: ['#e0b060', '#e08a18', '#7a5a30'] } },
  { key: 'stuffed_cabbage', needs: [['cabbage', 'cabbage_leaf'], ['rice', 'barley'], ['minced_beef', 'sausage', 'mutton'], ['tomato', 'tomato_sauce']], ...DRY, effects: [E('nourishment', 300), E('ward', 60)], art: { k: 'roll', col: ['#7ac050', '#c06050'] } },
  { key: 'fruit_crumble', needs: [{ any: ['blackcurrants', 'gooseberries', 'cherries', 'plum', 'pear', 'apple'], n: 2 }, ['oats', 'wheat_flour'], ['butter', 'sugar']], ...DRY, effects: [E('comfort', 240), E('haste', 60)], art: { k: 'pie', col: ['#d8a860', '#6a2a5a'] } },
  { key: 'honey_glazed_carrots', needs: [{ any: ['carrot'], n: 2 }, ['honey_bottle'], ['butter', 'thyme']], ...DRY, effects: [E('night_sight', 90), E('mend', 10)], art: { k: 'plate', col: ['#f08a20', '#f8c030', '#6a9a50'] } },
  { key: 'blessed_bread_and_salt', needs: [['blessed_bread', 'sacred_loaf'], ['blessed_salt']], ...DRY, effects: [E('mend', 20)], soul: HOLY2, art: { k: 'loaf', col: ['#f0d090', '#fff8e0'] } },
].map(r => ({ menu: true, ...r }));

// skillet and oven results (input name -> output name) for the new items
export const MENU_SKILLET = { raw_sausage: 'sausage', chanterelle: 'fried_chanterelles', morel: 'fried_morels', red_pepper: 'roasted_pepper', corn: 'roasted_corn', garlic: 'roasted_garlic', dough: 'flatbread', raw_blood_pudding: 'blood_pudding' };
export const MENU_SMELT = { raw_sausage: 'sausage', corn: 'roasted_corn', red_pepper: 'roasted_pepper', garlic: 'roasted_garlic', raw_blood_pudding: 'blood_pudding', chanterelle: 'fried_chanterelles', morel: 'fried_morels' };
// cutting board: knives for the new produce and cuts
export const MENU_CUTS = {
  corn: [['corn_seeds', 2]], red_pepper: [['pepper_seeds', 2]], cucumber: [['cucumber_seeds', 2]], leek: [['leek_seeds', 1]], turnip: [['turnip_seeds', 2]],
  barley: [['barley_seeds', 1], ['straw', 1]], oats: [['oat_seeds', 1], ['straw', 1]], rye: [['rye_seeds', 1], ['straw', 1]], garlic: [['garlic', 2]],
  pale_husk: [['raw_blood_pudding', 1]], steak: [['minced_beef', 2]],
  saffron: [['saffron_corm', 1]], ginger: [['ginger', 2]],
};

// feasts: placeable, 4 servings; group: the feast's good also reaches the pets, followers and folk around the table
export const MENU_FEASTS = [
  { name: 'harvest_feast', portion: 'harvest_feast_plate', servings: 4, container: 'bowl', ingredients: ['roasted_corn', 'barley_bread', 'pumpkin', 'beans', 'leek', 'baked_potato', 'cooked_chicken'], effects: [E('nourishment', 600), E('comfort', 480), E('sated', 600)], group: true, col: ['#e09a40', '#7ab848'] },
  { name: 'lords_banquet', portion: 'banquet_plate', servings: 4, container: 'bowl', ingredients: ['steak', 'smoked_ham', 'saffron', 'red_wine', 'aged_cheese', 'gold_nugget', 'bread'], effects: [E('might', 480, 2), E('ward', 480), E('absorption', 240, 2), E('nourishment', 600)], group: true, col: ['#8a3a20', '#f0c040'] },
  { name: 'fishermans_platter', portion: 'fishermans_plate', servings: 4, container: null, ingredients: ['smoked_fish', 'smoked_fish', 'cooked_fish_slice', 'dill', 'pickles', 'rye_bread'], effects: [E('water_breath', 600), E('nourishment', 360), E('luck', 300)], group: true, col: ['#c88850', '#7ab848'] },
  { name: 'hunters_spread', portion: 'hunters_plate', servings: 4, container: null, ingredients: ['jerky', 'smoked_sausage', 'cooked_rabbit', 'fried_morels', 'roasted_pepper', 'flatbread'], effects: [E('might', 360), E('swift', 300), E('night_sight', 300)], group: true, col: ['#6a3a20', '#e0301c'] },
  { name: 'honey_cake', portion: 'honey_cake_slice', servings: 4, container: null, ingredients: ['wheat_flour', 'honey_bottle', 'honey_bottle', 'egg', 'butter', 'milk_bucket'], effects: [E('comfort', 480), E('haste', 180), E('mend', 15)], col: ['#e8b040', '#fff0c0'] },
  { name: 'cherry_pie', portion: 'cherry_pie_slice', servings: 4, container: null, ingredients: ['pie_crust', 'cherries', 'cherries', 'cherries', 'sugar', 'egg'], effects: [E('swift', 240), E('comfort', 240)], col: ['#d8a860', '#c81830'] },
  { name: 'feast_of_lights', portion: 'feast_of_lights_plate', servings: 4, container: 'bowl', ingredients: ['sacred_loaf', 'angelica', 'angelica', 'blessed_salt', 'honey_bottle', 'smoked_fish', 'gold_nugget'], effects: [E('mend', 60, 2), E('ward', 600, 2), E('glow', 300), E('nourishment', 600)], soul: HOLY3, group: true, secret: true, col: ['#f8f0c8', '#f0c040'] },
  { name: 'black_banquet', portion: 'black_banquet_plate', servings: 4, container: 'bowl', ingredients: ['mandrake_root', 'deep_truffle', 'grave_salt', 'blood_pudding', 'nightshade_wine', 'pale_husk', 'deathcap'], effects: [E('might', 900, 3), E('night_sight', 1800), E('absorption', 600, 2), E('swift', 600, 2)], soul: EVIL3, group: true, secret: true, col: ['#2a1020', '#8a1028'] },
  { name: 'cheese_wheel', portion: 'cheese_wheel_wedge', servings: 4, container: null, ingredients: ['aged_cheese', 'aged_cheese', 'aged_cheese', 'aged_cheese'], effects: [E('sated', 600), E('ward', 60)], col: ['#f0b830', '#c88010'] },
].map(f => ({ menu: true, ...f }));
