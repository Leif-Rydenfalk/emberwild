// The Pile block (ids 32400-32409; 32400 used, the rest kept): a low heap of mixed goods that keeps things nobody
// had room for (src/pile.js). Walk over it (not solid), a slight heap to look at, opens like a chest, never
// despawns, disappears when emptied; breaking it first empties it into the inventory (src/pile.js breakPile).
import { registerBlock as R } from '../blocks.js';
import { addPainter } from '../textures.js';
import { BE_TYPES, UI_SCREENS, HOOKS } from '../registry.js';

// heaped goods: sacking, planks, a glint of metal, a red cloth, straw; darker towards the bottom of the side
const GOODS = [[150, 112, 72], [176, 132, 82], [120, 84, 52], [196, 196, 204], [160, 48, 40], [214, 186, 110], [92, 120, 64], [110, 80, 120]];
function heap(side) {
  return (img, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4, blob = ((x >> 2) * 7 + (y >> 2) * 13 + Math.floor(r() * 2)) % GOODS.length, c = GOODS[blob];
      const f = (side ? 0.62 + (1 - y / 16) * 0.38 : 0.86 + r() * 0.2) * (r() < 0.12 ? 0.75 : 1);
      img[i] = Math.min(255, c[0] * f); img[i + 1] = Math.min(255, c[1] * f); img[i + 2] = Math.min(255, c[2] * f); img[i + 3] = 255;
    }
  };
}
addPainter('pile_top', heap(false));
addPainter('pile_side', heap(true));
R(32400, 'pile', {
  orient: false, tex: { top: 'pile_top', side: 'pile_side', bottom: 'pile_side' }, shape: 'boxes',
  boxes: [[0, 0, 0, 16, 3, 16], [2, 3, 3, 13, 5, 14], [5, 5, 4, 11, 7, 10]], solid: false, opaque: false, filter: 0,
  hardness: 0.4, sound: 'wood', ui: 'pile', drop: 0, display: 'Pile',
  // never destroys things: empties into the inventory first; what does not fit keeps the pile (and opens it)
  onBreak: ({ x, y, z, game }) => game.breakPile?.(x, y, z) ?? true,
});
BE_TYPES.pile = () => ({ items: new Array(27).fill(null) });
UI_SCREENS.pile = (game, be, x, y, z) => game.ui?.pileScreen?.(be, x, y, z);

// a book stack (Leif 2026-11-27): any books gather into one slot, up to 64, each book keeping all its data; its icon
// is drawn per contents by ui.js (a leaning pile of spines); here only the item and a plain fallback picture
import { registerItem as I } from '../blocks.js';
addPainter('item_book_stack', (img, r) => {
  img.fill(0);   // item icons start clear (the tile starts white: it showed as a white square in the slot)
  const spines = [[122, 42, 36], [42, 74, 122], [74, 106, 42], [106, 58, 122], [138, 106, 36]];
  for (let k = 0; k < 5; k++) { const c = spines[k], y0 = 12 - k * 2; for (let y = y0; y < y0 + 2; y++) for (let x = 2 + (k & 1); x < 14 - (k & 1); x++) { const i = (y * 16 + x) * 4, f = 0.85 + r() * 0.2; img[i] = c[0] * f; img[i + 1] = c[1] * f; img[i + 2] = c[2] * f; img[i + 3] = 255; } }
});
I(32401, 'book_stack', { icon: 'item_book_stack', maxStack: 1, bundle: true, bookStack: true, display: 'Books' });

// papers (Leif: "papers and scripts forming books forming book piles forming bookshelves"): small written things
// that gather into a folio (32402); a book crafted from them keeps them inside (ui.js craftOnce). 32403-32407.
import { BY_NAME as BN } from '../blocks.js';
const sheet = (ink, mark) => (img, r) => {
  img.fill(0);
  for (let y = 3; y < 14; y++) for (let x = 3; x < 13; x++) { const i = (y * 16 + x) * 4, f = 0.9 + r() * 0.1; img[i] = 236 * f; img[i + 1] = 226 * f; img[i + 2] = 196 * f; img[i + 3] = 255; }
  for (const [x, y] of mark) { const i = (y * 16 + x) * 4; img[i] = ink[0]; img[i + 1] = ink[1]; img[i + 2] = ink[2]; }
};
const lines = (ys, x0 = 4, x1 = 11) => ys.flatMap(y => Array.from({ length: x1 - x0 + 1 }, (_, k) => [x0 + k, y]));
const PAPERS = [
  ['scroll', [60, 40, 30], lines([5, 7, 9, 11]), 'Scroll'],
  ['note', [40, 40, 60], lines([6, 8], 4, 9), 'Note'],
  ['letter', [60, 30, 30], [...lines([5], 4, 8), ...lines([8, 10], 4, 11)], 'Letter'],
  ['sketch', [70, 70, 70], [[5, 10], [6, 9], [7, 8], [8, 7], [9, 8], [10, 9], [6, 11], [9, 11]], 'Sketch'],
  ['map_fragment', [60, 90, 60], [[4, 6], [5, 6], [6, 7], [7, 7], [8, 8], [9, 10], [10, 10], [6, 11], [11, 5]], 'Map Fragment'],
];
PAPERS.forEach(([n, ink, mark, display], i) => { addPainter('item_' + n, sheet(ink, mark)); I(32403 + i, n, { icon: 'item_' + n, maxStack: 64, paper: true, display }); });
addPainter('item_folio', (img, r) => {
  img.fill(0);
  for (let y = 3; y < 14; y++) for (let x = 2; x < 14; x++) { const i = (y * 16 + x) * 4, edge = y === 3 || y === 13 || x === 2 || x === 13, f = 0.9 + r() * 0.1; img[i] = (edge ? 90 : 150) * f; img[i + 1] = (edge ? 60 : 110) * f; img[i + 2] = (edge ? 36 : 70) * f; img[i + 3] = 255; }
  for (let x = 4; x < 12; x++) { const i = (8 * 16 + x) * 4; img[i] = 236; img[i + 1] = 226; img[i + 2] = 196; }
});
I(32402, 'folio', { icon: 'item_folio', maxStack: 1, bundle: true, folio: true, display: 'Folio' });
// papers from paper: ink for a note, coal for a sketch, string for a scroll; a book from any three papers and leather,
// the papers living on inside it (ui.js craftOnce keeps them in stack.papers). Registered through HOOKS.recipes
// (run once by recipes.js finalizeRecipes): recipes.js imports this content, so it cannot be imported here.
HOOKS.recipes.push(({ shapeless }) => {
  if (BN.paper !== undefined) {
    if (BN.ink_sac !== undefined) shapeless([BN.paper, BN.ink_sac], BN.note, 1);
    if (BN.coal !== undefined) shapeless([BN.paper, BN.coal], BN.sketch, 1);
    if (BN.string !== undefined) shapeless([BN.paper, BN.paper, BN.string], BN.scroll, 1);
  }
  const P = ['paper', 'note', 'letter', 'scroll', 'sketch', 'map_fragment'].map(n => BN[n]).filter(v => v !== undefined);
  if (BN.book !== undefined && BN.leather !== undefined) shapeless([P, P, P, BN.leather], BN.book, 1);
});

// food containers (Leif: "food should be able to be grouped together too ... like books"): a basket holds food (64,
// the soonest to spoil on top, eaten first from the hand), a provision crate holds baskets (64). 32408-32409.
const weave = (light, dark) => (img, r) => {
  img.fill(0);
  for (let y = 6; y < 15; y++) { const w = 4 + Math.round((y - 6) * 0.15); for (let x = 2 + (y > 12 ? 1 : 0); x < 14 - (y > 12 ? 1 : 0); x++) { const i = (y * 16 + x) * 4, c = (x + y) % 3 === 0 ? dark : light, f = 0.9 + r() * 0.15; img[i] = c[0] * f; img[i + 1] = c[1] * f; img[i + 2] = c[2] * f; img[i + 3] = 255; void w; } }
  for (let x = 4; x < 12; x++) { const i = (3 * 16 + x) * 4; img[i] = dark[0]; img[i + 1] = dark[1]; img[i + 2] = dark[2]; img[i + 3] = 255; }
  for (let y = 3; y < 6; y++) for (const x of [4, 11]) { const i = (y * 16 + x) * 4; img[i] = dark[0]; img[i + 1] = dark[1]; img[i + 2] = dark[2]; img[i + 3] = 255; }
};
addPainter('item_basket', weave([196, 150, 84], [120, 84, 40]));
addPainter('item_provision_crate', (img, r) => {
  img.fill(0);
  for (let y = 4; y < 15; y++) for (let x = 2; x < 14; x++) { const i = (y * 16 + x) * 4, edge = y === 4 || y === 14 || x === 2 || x === 13 || y === 9, f = 0.88 + r() * 0.15, c = edge ? [96, 64, 32] : [168, 120, 70]; img[i] = c[0] * f; img[i + 1] = c[1] * f; img[i + 2] = c[2] * f; img[i + 3] = 255; }
});
I(32408, 'basket', { icon: 'item_basket', maxStack: 1, bundle: true, basket: true, display: 'Basket' });
I(32409, 'provision_crate', { icon: 'item_provision_crate', maxStack: 1, bundle: true, crate: true, display: 'Provision Crate' });
HOOKS.recipes.push(({ shaped, shapeless }) => {
  // a woven basket from sticks and wheat (or reeds), a food sack from leather or wool; a crate from planks and sticks
  for (const w of ['wheat', 'reed_stalk', 'bamboo'].map(n => BN[n]).filter(v => v !== undefined)) if (BN.stick !== undefined) shaped(['W W', 'SWS'], { W: w, S: BN.stick }, BN.basket, 1);
  for (const l of ['leather', 'white_wool'].map(n => BN[n]).filter(v => v !== undefined)) if (BN.string !== undefined) shaped(['L L', 'LSL'], { L: l, S: BN.string }, BN.basket, 1);
  if (BN.oak_planks !== undefined && BN.stick !== undefined) shaped(['SPS', 'P P', 'SPS'], { S: BN.stick, P: BN.oak_planks }, BN.provision_crate, 1);
});

// family containers (Leif: "food auto groups when you press food together ... we need this for more things that can
// group together naturally"): pressing one thing onto a different thing of the same family puts both in a free
// container of that family (ui.js bundleClick). 32410-32420. `holds` is the family, `cap` how many things fit,
// `look` the shape ui.js draws around the contents (sack, tube, cone, rack, ring, cloth).
const FAMILY_BOXES = [
  [32410, 'food_bunch', 'food', 64, 'cloth', [120, 150, 70], 'Food Bunch'],
  [32411, 'quiver', 'arrows', 64, 'tube', [130, 84, 46], 'Quiver'],
  [32412, 'seed_pouch', 'seeds', 64, 'sack', [150, 130, 80], 'Seed Pouch'],
  [32413, 'bouquet', 'flowers', 64, 'cone', [230, 220, 190], 'Bouquet'],
  [32414, 'ore_sack', 'ores', 64, 'sack', [110, 96, 82], 'Ore Sack'],
  [32415, 'gem_pouch', 'gems', 64, 'sack', [70, 60, 120], 'Gem Pouch'],
  [32416, 'flask_rack', 'flasks', 64, 'rack', [150, 104, 58], 'Flask Rack'],
  [32417, 'purse', 'coins', 64, 'sack', [150, 40, 40], 'Purse'],
  [32418, 'key_ring', 'keys', 64, 'ring', [190, 170, 90], 'Key Ring'],
  [32419, 'scrap_sack', 'scraps', 64, 'sack', [96, 90, 80], 'Scrap Sack'],
  [32420, 'map_case', 'maps', 64, 'tube', [96, 70, 50], 'Map Case'],
];
const shapePaint = (look, c) => (img, r) => {
  img.fill(0);
  const put = (x, y, k = 1) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4, f = (0.88 + r() * 0.15) * k; img[i] = Math.min(255, c[0] * f); img[i + 1] = Math.min(255, c[1] * f); img[i + 2] = Math.min(255, c[2] * f); img[i + 3] = 255; };
  if (look === 'tube') { for (let y = 2; y < 15; y++) for (let x = 5; x < 11; x++) put(x, y, x === 5 || x === 10 ? 0.7 : 1); for (let x = 4; x < 12; x++) put(x, 2, 0.6); }
  else if (look === 'cone') { for (let y = 6; y < 15; y++) { const w = Math.max(1, Math.round((15 - y) * 0.6)); for (let x = 8 - w; x <= 7 + w; x++) put(x, y, x === 8 - w ? 0.75 : 1); } }
  else if (look === 'rack') { for (let x = 2; x < 14; x++) { put(x, 8, 0.7); put(x, 14, 0.7); } for (const x of [2, 13]) for (let y = 8; y < 15; y++) put(x, y, 0.6); }
  else if (look === 'ring') { for (let a = 0; a < 40; a++) { const t = a / 40 * Math.PI * 2; put(Math.round(8 + Math.cos(t) * 4), Math.round(8 + Math.sin(t) * 4)); } }
  else { for (let y = 6; y < 15; y++) for (let x = 3; x < 13; x++) if (Math.hypot(x - 7.5, (y - 10.5) * 1.2) < 5.6) put(x, y, y > 11 ? 0.8 : 1); for (let x = 6; x < 10; x++) put(x, 5, 0.6); }
};
for (const [id, name, holds, cap, look, tint, display] of FAMILY_BOXES) {
  addPainter('item_' + name, shapePaint(look, tint));
  I(id, name, { icon: 'item_' + name, maxStack: 1, bundle: true, holds, cap, look, lookTint: tint, display });
}

// bookshelves hold real books (src/shelves.js): right-click opens one (books, book stacks, folios); a placed one starts
// with its 3 books, a generated one is filled with random books on first open or break; breaking drops its books
// and the shelf itself. The enchanting table counts the books (ui.js enchantScreen).
import { BLOCKS as BL } from '../blocks.js';
import { shelfBooks, placedShelf, SHELF_SLOTS, shelfLook, isPlainShelf } from '../shelves.js';
if (BN.bookshelf !== undefined) {
  const d = BL[BN.bookshelf];
  d.drop = BN.bookshelf; delete d.dropN; d.display = 'Bookshelf';
  // placing: the shelf item in hand carries its books (stack.books: crafted from them, or taken down with them)
  d.onPlace = ({ x, y, z, game }) => { const p = game.player, st = p?.inv?.[p.sel]; placedShelf(game, x, y, z, st && st.id === BN.bookshelf ? st : null); };
  d.onBreak = ({ x, y, z, game }) => { try { shelfBooks(game, x, y, z); } catch { /* no block entities here */ } return true; };
  // Leif: right-click opens a shelf only with an empty hand or while sneaking; with anything else in hand the click
  // places normally (a bookshelf against a bookshelf builds a wall). sneakUse: main.js lets a sneaking click reach onUse.
  d.sneakUse = true;
  d.onUse = ({ x, y, z, game, stack }) => {
    if (stack && !game.player?.sneak) return false;
    if (!game.ui?.chestScreen) return false;
    const books = shelfBooks(game, x, y, z), slots = [...books, ...new Array(Math.max(0, SHELF_SLOTS - books.length)).fill(null)];
    (game.ui.shelfScreen || game.ui.chestScreen).call(game.ui, slots, 'Bookshelf', { accepts: 'books', onClose: () => { const be = game.blockEntity(x, y, z, 'bookshelf'); be.items = slots.filter(Boolean); be.filled = true; shelfLook(game, x, y, z); } });
    return true;
  };
}
// taking a shelf down keeps its books in the shelf item (an emptied shelf comes down empty and places empty)
HOOKS.blockDrop.unshift((game, x, y, z, id) => {
  if (!isPlainShelf(id) || !game.blockEntities) return undefined;
  const be = game.blockEntities.get(game.beKey(x, y, z)); if (!be) return undefined;
  const books = (be.items || []).filter(Boolean); be.items = [];
  return { books };
});
if (BN.arcane_table !== undefined) BL[BN.arcane_table].display = 'Enchanting Table';
