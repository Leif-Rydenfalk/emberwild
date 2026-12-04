// The orchard table (Leif 2026-12-03: "all of the placable foods and beutiful edible looking graphics"): pies, cakes
// and boards of the new fruit, set down and served by the portion. Pure data, node-safe, append-only:
// blocks 37100+ (4 stages each), placed slices 37150+, portion items 37200+.
//   look   'pie' / 'cake': a quarter is gone from the block with each slice
//          'board' / 'basket': four heaps, one fewer with each serving
const s = sec => Math.round(sec * 20);
const E = (key, sec, level = 1) => ({ key, ticks: s(sec), base: 6, level });
const feast = (name, portion, look, ingredients, effects, col, soul) => ({ name, portion, look, servings: 4, container: null, ingredients, effects, col, menu: true, ...(soul ? { soul } : {}) });
export const ORCHARD_FEASTS = [
  feast('strawberry_cream_cake', 'strawberry_cake_slice', 'cake', ['dough', 'strawberry', 'strawberry', 'strawberry', 'milk_bucket', 'sugar', 'egg'], [E('comfort', 420), E('mend', 10)], ['#f8ecd8', '#e02838']),
  feast('bilberry_pie', 'bilberry_pie_slice', 'pie', ['pie_crust', 'bilberry', 'bilberry', 'bilberry', 'sugar'], [E('night_sight', 300), E('comfort', 240)], ['#d8a050', '#34408a']),
  feast('fig_quince_tart', 'fig_quince_slice', 'pie', ['pie_crust', 'fig', 'fig', 'quince', 'quince', 'honey_bottle'], [E('nourishment', 360), E('haste', 180)], ['#c8883c', '#a83868']),
  feast('mourning_tart', 'mourning_slice', 'pie', ['pie_crust', 'cinderberry', 'cinderberry', 'nightshade_berries', 'blackcurrants'], [E('night_sight', 600), E('fire_ward', 300), E('ward', 180)], ['#4a2c24', '#ff7a1a'], { pol: -1, tier: 1 }),
  feast('orchard_board', 'orchard_morsel', 'board', ['apple', 'pear', 'plum', 'cherries', 'cheese', 'bread'], [E('nourishment', 420), E('sated', 300)], ['#a87a44', '#f0b830']),
  feast('berry_basket', 'basket_handful', 'basket', ['strawberry', 'raspberry', 'bilberry', 'elderberry', 'fig', 'gooseberries'], [E('comfort', 300), E('swift', 180)], ['#c89a58', '#d03060']),
];
// eaten slice by slice: the quarters of a round pie or cake still on the dish
export const QUARTERS = h => [[1, 0, 1, 8, h, 8], [8, 0, 1, 15, h, 8], [8, 0, 8, 15, h, 15], [1, 0, 8, 8, h, 15]];
export const PIE_NAMES = /(_pie|_tart|_cake)$|^pumpkin_pie_feast$/;
export function feastBoxes(f, stage) {
  if (f.look === 'board') return [[1, 0, 1, 15, 1, 15], ...[[2, 1, 2, 7, 5, 7], [9, 1, 2, 14, 4, 7], [9, 1, 9, 14, 6, 14], [2, 1, 9, 7, 4, 14]].slice(stage)];
  if (f.look === 'basket') return [[2, 0, 2, 14, 5, 14], ...[[3, 5, 3, 8, 9, 8], [8, 5, 3, 13, 8, 8], [8, 5, 8, 13, 10, 13], [3, 5, 8, 8, 8, 13]].slice(stage)];
  if (f.look === 'pie' || f.look === 'cake' || (!f.look && PIE_NAMES.test(f.name))) return QUARTERS(f.look === 'cake' || /_cake$/.test(f.name) ? 8 : 5).slice(stage);
  return null;
}
