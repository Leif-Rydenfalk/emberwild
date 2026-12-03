// Drinks (Leif 2026-12-03: "i want beer and brewery and drinks in the game made in cauldrons and barrels to hold it. also
// wine. for trade."): the mug and the drinks, items 37750-37756. Pure data and painters (the worker registers them too);
// rules in src/drinks.js, the cauldron and the barrel in src/drinks_game.js. Red Wine is the kitchen's own item.
import { registerItem as I, ITEMS, BY_NAME as B } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const art = (rows, pal) => (img, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => {
  if (!pal[ch]) return; const i = (y * 16 + x) * 4, c = pal[ch], f = 0.92 + r() * 0.16;
  img[i] = c[0] * f; img[i + 1] = c[1] * f; img[i + 2] = c[2] * f; img[i + 3] = 255;
}));
const MUG = ['', '', '', '...ffffff', '...wddddw', '...wwwwwwhh', '...iiiiiih.h', '...wwwwwwh.h', '...wwwwwwhh', '...iiiiii', '...wwwwww', '....wwww'];
const mug = (froth, drink) => art(MUG, { w: hex('#8a5a30'), h: hex('#6a4020'), i: hex('#9a9aa4'), f: hex(froth), d: hex(drink) });
const BOTTLE = ['', '', '......cc', '......gg', '......gg', '.....gllg', '....gllllg', '....gllllg', '....gpppg', '....gpppg', '....gllllg', '....gllllg', '.....gggg'];
const bottle = (liquid, label) => art(BOTTLE, { c: hex('#a87a44'), g: hex('#b8d8d0'), l: hex(liquid), p: hex(label) });
addPainter('item_mug', mug('#6a4020', '#3a2410'));
addPainter('item_ale', mug('#f4eccc', '#c88a20'));
addPainter('item_flat_ale', mug('#a88040', '#7a5a20'));
addPainter('item_young_wine', bottle('#a8305a', '#e8e0c8'));
addPainter('item_aged_wine', bottle('#58081c', '#d8b050'));
addPainter('item_vintage_wine', bottle('#3a0418', '#f4d060'));
addPainter('item_vinegar', bottle('#c8b878', '#9a9a80'));

const SIP = 'Easy does it: a third drink in two minutes makes your head swim';
const drink = (id, name, display, kind, food, eatFx, returns, note, color) => I(id, name, { display, maxStack: 16, drink: kind, food, sat: 0.2, regen: true, returns, eatFx,
  tipOf: () => ({ lines: [{ text: note, color }, { text: SIP, color: '#a8a090' }] }) });
const sec = s => s * 20;
I(37750, 'mug', { display: 'Mug', maxStack: 16, tipOf: () => ({ lines: [{ text: 'Draws ale from a barrel', color: '#c8a870' }] }) });
drink(37751, 'ale', 'Mug of Ale', 'beer', 2, [['comfort', 1, sec(90), 1]], 'mug', 'Brewed from grain; best within a week', '#e8b850');
drink(37752, 'flat_ale', 'Flat Ale', 'beer', 1, [['comfort', 1, sec(30), 1]], 'mug', 'Kept too long: thin and flat', '#a89060');
drink(37753, 'young_wine', 'Young Wine', 'wine', 1, [['comfort', 1, sec(45), 1]], true, 'Sharp and new: leave it in the barrel and it improves', '#d86080');
drink(37754, 'aged_wine', 'Aged Wine', 'wine', 2, [['comfort', 1, sec(150), 1], ['ward', 1, sec(45), 1]], true, 'Three weeks and more in the barrel: worth good money', '#d8b050');
drink(37755, 'vintage_wine', 'Vintage Wine', 'wine', 2, [['comfort', 1, sec(240), 1], ['ward', 1, sec(90), 1]], true, 'Sixty days in the dark: what lords pay for', '#f4d060');
I(37756, 'vinegar', { display: 'Vinegar', maxStack: 16, drink: 'sour', tipOf: () => ({ lines: [{ text: 'Drink that turned. A cook will still buy it', color: '#c8b878' }] }) });
// the kitchen's Red Wine is the wine a barrel gives in its second and third week
if (B.red_wine !== undefined) Object.assign(ITEMS[B.red_wine], { drink: 'wine', regen: true, maxStack: 16 });
