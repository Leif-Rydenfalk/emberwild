// Registration of the pantry and the menu (blocks 36000-36259, items 36400-36839): crops, ingredients, preserves,
// the drying rack and the crock, the menu dishes, the new feasts' portions and the plates the dishes are set down on.
// Called by src/content/kitchen.js before install(), in a fixed order, on both the main thread and the worker.
import { registerBlock as R, registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';
import { bowlPainter } from './paint.js';
import { CROPS, ITEMS_LIST } from './pantry.js';
import { MENU_RECIPES, MENU_FEASTS } from './menu.js';
import { ITEM_ART, DISH_ART2, cropArt2, BLOCK_ART } from './menuart.js';

const hexRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const P = (name, fn) => addPainter(name, paint(fn));
const C = cols => cols.map(h => [...hexRgb(h), 255]);
const title = n => n.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const noLog = { waterlog: false };
export const MENU_IDS = { crops: 36000, stations: [36116, 36117, 36118, 36119, 36156], feasts: 36120, plates: 36160, items: 36400, dishes: 36600, portions: 36800 };
export const PLATE_KINDS = new Set(['plate', 'skewer', 'toast', 'pie', 'loaf', 'roll']);
export const isPlated = r => PLATE_KINDS.has(r.art?.k);

let done = false;
export function registerMenu() {
  if (done) return; done = true;
  // ---- crops: four stages each
  for (const c of CROPS) {
    for (let s = 0; s < 4; s++) P(`k${c.name}_${s}`, cropArt2(s, c));
    for (let s = 0; s < 4; s++) R(c.base + s, `${c.name}_${s}`, { shape: 'cross', hardness: 0, sound: 'grass', tex: `k${c.name}_${s}`, crop: s, anim: c.art === 'vine' || c.art === 'colony' ? 0 : 1, display: title(c.name.replace(/_bush|_tree|vine$/, m => m === 'vine' ? 'vine' : '')).trim(), hidden: s > 0, kitchenCrop: c.name, kcKind: c.art, kcSeed: c.plant, menuCrop: true });
  }
  // ---- stations
  P('krack_side', BLOCK_ART.rack_side); P('krack_top', BLOCK_ART.rack_top);
  P('krack_full_side', (px, r) => { BLOCK_ART.rack_side(px, r); for (const [x, c] of [[4, '#7a3020'], [7, '#c8a070'], [10, '#7a8a48']]) for (let y = 4; y < 9; y++) px(x, y, hexRgb(c).concat(255)); });
  P('kcrock_side', BLOCK_ART.crock_side(null)); P('kcrock_top', BLOCK_ART.crock_top(0)); P('kcrock_sealed_top', BLOCK_ART.crock_top(1)); P('kcrock_ready_top', BLOCK_ART.crock_top(2)); P('kcrock_ready_side', BLOCK_ART.crock_side('#e8c860'));
  const rack = { ...noLog, shape: 'boxes', boxes: [[1, 0, 1, 15, 16, 15]], hardness: 0.6, tool: 'axe', sound: 'wood', ui: 'kitchen_rack', orient: false };
  R(36116, 'drying_rack', { ...rack, tex: { top: 'krack_top', side: 'krack_side', bottom: 'krack_top' }, icon: 'item_drying_rack', display: 'Drying Rack' });
  R(36117, 'drying_rack_full', { ...rack, tex: { top: 'krack_top', side: 'krack_full_side', bottom: 'krack_top' }, drop: 36116, hidden: true, display: 'Drying Rack' });
  const crock = { ...noLog, shape: 'boxes', boxes: [[2, 0, 2, 14, 14, 14]], hardness: 1.2, tool: 'pick', sound: 'stone', ui: 'kitchen_crock', orient: false };
  R(36118, 'crock', { ...crock, tex: { top: 'kcrock_top', side: 'kcrock_side', bottom: 'kcrock_side' }, display: 'Crock' });
  R(36119, 'crock_sealed', { ...crock, tex: { top: 'kcrock_sealed_top', side: 'kcrock_side', bottom: 'kcrock_side' }, drop: 36118, hidden: true, display: 'Crock' });
  R(36156, 'crock_ready', { ...crock, tex: { top: 'kcrock_ready_top', side: 'kcrock_ready_side', bottom: 'kcrock_side' }, drop: 36118, hidden: true, display: 'Crock' });
  // ---- items: seeds, produce, preserves, breads, drinks, the dark and the holy pantry
  const plants = {}; for (const c of CROPS) plants[c.plant] = c.base;
  for (const d of ITEMS_LIST) {
    const { id, name, art, col, ...o } = d;
    if (name === 'drying_rack') continue;   // the rack is a block (its icon is painted below)
    if (art && ITEM_ART[art]) P('item_' + name, ITEM_ART[art](C(col || ['#a08060'])));
    const extra = {};
    if (plants[name] !== undefined) extra.kitchenPlants = plants[name];
    if (o.cures) { extra.cures = o.cures; extra.menuCures = o.cures; }
    I(id, name, { ...o, ...extra, display: o.display || title(name) });
  }
  P('item_drying_rack', ITEM_ART.rack([]));
  // ---- menu dishes (36600+): bowls take the shared bowl, plates and flasks their own art
  const FOOD = { maxStack: 1, kitchenFood: true, servedIn: 'bowl' };
  MENU_RECIPES.forEach((r, i) => {
    const k = r.art?.k || 'bowl', cols = r.art?.col || ['#a08060'];
    if (k === 'bowl') addPainter('item_' + r.key, bowlPainter(hexRgb(cols[0])));
    else P('item_' + r.key, DISH_ART2[k](C(cols)));
    const servedIn = r.container === null ? null : typeof r.container === 'string' ? r.container : 'bowl';
    I(MENU_IDS.dishes + i, r.key, { ...FOOD, servedIn, kitchenRecipe: r.key, ...(isPlated(r) ? { plated: true } : {}), ...(k === 'flask' ? { ownIcon: true } : {}), ...(r.dry ? { dry: true } : {}), ...(r.soul ? { soul: r.soul } : {}), display: title(r.key) });
  });
  // ---- feast portions (36800+); the feast blocks themselves come from content/kitchen.js (feastBase 36120+)
  MENU_FEASTS.forEach((f, i) => {
    if (f.container) addPainter('item_' + f.portion, bowlPainter(hexRgb(f.col[0])));
    else P('item_' + f.portion, ITEM_ART.wedge(C(f.col)));
    I(MENU_IDS.portions + i, f.portion, { ...FOOD, servedIn: f.container ? 'bowl' : null, feastPortion: f.name, ...(f.container ? {} : { plated: true }), display: title(f.portion) });
  });
  // ---- plates (36160+): a plated menu dish or a hand-served portion set down on a block
  const plated = [...MENU_RECIPES.filter(isPlated).map(r => r.key), ...MENU_FEASTS.filter(f => !f.container).map(f => f.portion)];
  plated.forEach((n, i) => R(MENU_IDS.plates + i, 'placed_' + n, { ...noLog, orient: false, tex: { top: 'item_' + n, side: 'kboard_side', bottom: 'kboard_side' }, shape: 'boxes', boxes: [[2, 0, 2, 14, 3, 14]], hardness: 0.3, sound: 'wool', drop: 0, ui: 'kitchen_plate', placedDish: n, hidden: true, display: 'Served ' + n.replace(/_/g, ' ') }));
}
