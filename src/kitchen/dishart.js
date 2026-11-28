// Kitchen art: plated dishes, remade food items and crop stages (Leif 2026-11-28: "remade textures for crops and
// food to look a lot more edible and delicious"). Every painter is (px, r) on a 16x16 tile, node-safe and
// deterministic. Light comes from the top left; every body has a lit rim, a dark underside and a glint.
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), 255];
const WHITE = hex('#fffbe8'), PLATE = hex('#ece6da'), PLATE_DK = hex('#b8b0a2');

// a shaded ball/ellipse: bright top-left, dark underside, outline, glint
export function ball(px, r, c, cx, cy, rx, ry, glint = true) {
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
    const dx = (x - cx) / rx, dy = (y - cy) / ry, d = dx * dx + dy * dy;
    if (d > 1) continue;
    const light = 1.12 - (dx * 0.35 + dy * 0.5) * 0.55 - (d > 0.72 ? 0.22 : 0);
    px(x, y, sh(c, Math.max(0.5, light + (r() - 0.5) * 0.08)));
  }
  if (glint) px(Math.round(cx - rx * 0.4), Math.round(cy - ry * 0.45), sh(c, 1.6));
}
const plate = (px) => { for (let x = 1; x < 15; x++) { px(x, 13, PLATE); px(x, 14, PLATE_DK); } for (let x = 2; x < 14; x++) px(x, 12, sh(PLATE, 1.05)); };
// horizontal wavy layer: [colour, thickness, wave amplitude]
function stack(px, r, layers, x0 = 2, x1 = 14, bottom = 12) {
  let y = bottom;
  for (const [c, t, w = 0] of layers) {
    for (let k = 0; k < t; k++) { y--; for (let x = x0; x < x1; x++) { const off = w ? Math.round(Math.sin(x * 1.3 + y) * w) : 0; px(x, y + (k === 0 ? off : 0), sh(c, (k === t - 1 ? 1.12 : k === 0 ? 0.82 : 1) + (r() - 0.5) * 0.1)); } }
  }
  return y;
}
const BUN = hex('#d8963a'), BUN_PALE = hex('#e8c078'), LETT = hex('#6cc040'), TOM = hex('#e0402c'), PAT = hex('#6a3a1e'), CHEES = hex('#f4c030'),
  BREAD = hex('#e0b060'), HAM = hex('#e89080'), ONION = hex('#e8d0e0'), EGG = hex('#fff6e0');
function topBun(px, r, y0) {   // dome with sesame
  for (let y = y0 - 4; y < y0; y++) { const half = 6 - (y0 - 1 - y) * 0.9; for (let x = 8 - half; x < 8 + half; x++) px(x, y, sh(BUN, 0.85 + (y0 - y) * 0.08 - (x > 10 ? 0.12 : 0) + (r() - 0.5) * 0.08)); }
  for (const [x, y] of [[5, y0 - 3], [8, y0 - 4], [10, y0 - 2], [7, y0 - 2], [11, y0 - 3]]) px(x, y, BUN_PALE);
}
function burger(extra = []) {
  return (px, r) => {
    const layers = [[BUN, 2, 0], [PAT, 2, 0.5], ...extra, [LETT, 1, 0.8], [TOM, 1, 0], [BUN, 1, 0]];
    layers.length = 0;
    layers.push([hex('#c07a2a'), 2, 0], [PAT, 2, 0.5]);
    for (const e of extra) layers.push(e);
    layers.push([TOM, 1, 0], [LETT, 1, 0.9]);
    const y = stack(px, r, layers);
    topBun(px, r, y);
  };
}
function sandwich(fill) {
  return (px, r) => {
    const layers = [[BREAD, 2, 0], ...fill, [BREAD, 2, 0]];
    stack(px, r, layers, 2, 14, 13);
    for (let x = 2; x < 14; x++) px(x, 12 - layers.reduce((a, l) => a + l[1], 0) + 1, sh(BREAD, 1.2));
  };
}
const food = {
  hamburger: burger(),
  cheeseburger: burger([[CHEES, 1, 1.2]]),
  chicken_sandwich: sandwich([[hex('#e8b070'), 2, 0.5], [LETT, 1, 0.9], [TOM, 1, 0]]),
  bacon_sandwich: sandwich([[hex('#b8402c'), 1, 1], [LETT, 1, 0.9], [hex('#e8b0a0'), 1, 1], [TOM, 1, 0]]),
  ham_sandwich: sandwich([[HAM, 2, 0.6], [CHEES, 1, 1.2], [LETT, 1, 0.9]]),
  egg_sandwich: sandwich([[EGG, 2, 0.3], [hex('#f0b020'), 1, 0], [LETT, 1, 0.9]]),
  sandwich: sandwich([[hex('#c07050'), 2, 0.5], [LETT, 1, 0.9]]),
  burger_platter_burger: burger([[CHEES, 1, 1.2], [hex('#f0e0a0'), 1, 0.5]]),
  mutton_wrap: (px, r) => { for (let k = 0; k < 11; k++) { const x = 3 + k, y = 12 - k * 0.55; for (let t = -2; t <= 2; t++) px(x, y + t, sh(hex('#e8c88a'), 0.85 + (t < 0 ? 0.2 : 0) + (r() - 0.5) * 0.1)); } for (let k = 1; k < 6; k++) { px(2 + k, 9 - k * 0.5, LETT); px(3 + k, 9 - k * 0.5, hex('#a85a3a')); } },
  egg_roll: (px, r) => { for (let k = 0; k < 12; k++) for (let t = -2; t <= 2; t++) px(2 + k, 11 - k * 0.45 + t, sh(hex('#d8a04a'), 0.8 + (t < 0 ? 0.3 : 0) + (r() - 0.5) * 0.12)); px(3, 11, EGG); px(2, 11, hex('#9ac850')); },
  fish_roll: (px, r) => { for (let x = 3; x < 13; x++) for (let y = 5; y < 13; y++) { const edge = y === 5 || y === 12 || x === 3 || x === 12; px(x, y, edge ? hex('#1c2a1c') : sh(WHITE, 0.9 + (r() - 0.5) * 0.1)); } for (let x = 5; x < 11; x++) for (let y = 7; y < 11; y++) px(x, y, (x + y) % 5 ? hex('#f08a60') : hex('#7ac048')); },
  meat_pie: (px, r) => { for (let y = 5; y < 13; y++) for (let x = 1; x < 15; x++) { const d = ((x - 7.5) / 7) ** 2 + ((y - 9) / 4.2) ** 2; if (d < 1) px(x, y, sh(d > 0.72 ? hex('#a86a2a') : hex('#d89a48'), 0.85 + (r() - 0.5) * 0.15 + (y < 8 ? 0.15 : 0))); } for (let x = 5; x < 11; x += 2) px(x, 8, hex('#7a4018')); },
  fruit_salad: (px, r) => { plate(px); for (const [x, y, c] of [[4, 10, '#d83a30'], [8, 9, '#8ad040'], [11, 10, '#e0286a'], [6, 7, '#f06a30'], [10, 7, '#f0e040']]) ball(px, r, hex(c), x, y, 2.4, 2.4); },
  garden_salad: (px, r) => { plate(px); for (const [x, y, c] of [[4, 10, '#6cc040'], [8, 8, '#8ad050'], [11, 10, '#5ab038'], [6, 6, '#6cc040']]) ball(px, r, hex(c), x, y, 3, 2.4, false); ball(px, r, TOM, 9, 10, 1.7, 1.7); ball(px, r, hex('#f08a20'), 5, 9, 1.3, 1.3); ball(px, r, ONION, 11, 8, 1.3, 1.3, false); },
  bacon_and_eggs: (px, r) => { plate(px); ball(px, r, EGG, 6, 9, 4.5, 3.2, false); ball(px, r, hex('#f4b414'), 6, 9, 1.9, 1.7); for (let k = 0; k < 3; k++) for (let x = 9; x < 15; x++) px(x, 6 + k * 2 + Math.round(Math.sin(x)), k % 2 ? hex('#8a2a1a') : hex('#c8503a')); },
  steak_and_potatoes: (px, r) => { plate(px); ball(px, r, hex('#8a4a2a'), 5, 9, 4, 3); for (let x = 3; x < 8; x += 2) px(x, 8, hex('#3a1a0a')); ball(px, r, hex('#e8c878'), 11, 9, 2.6, 2.6); ball(px, r, hex('#f0dca0'), 11, 10, 1.4, 1.4, false); },
  stuffed_potato: (px, r) => { plate(px); ball(px, r, hex('#c8984a'), 8, 9, 6.5, 3.8); for (let x = 5; x < 12; x++) px(x, 7, sh(hex('#fff0c0'), 0.95 + (r() - 0.5) * 0.1)); for (const x of [6, 8, 10]) px(x, 6, hex('#7ac048')); px(7, 6, CHEES); px(9, 6, hex('#c8402c')); },
  honey_ham_slice: (px, r) => { plate(px); ball(px, r, hex('#d07048'), 8, 9, 6, 3.4); for (let k = 0; k < 10; k++) px(4 + (r() * 8 | 0), 7 + (r() * 3 | 0), hex('#f8c030')); px(11, 7, hex('#fff0a0')); },
  rice_roll_piece: (px, r) => { for (const [cx, cy] of [[5, 10], [11, 10]]) { for (let y = cy - 3; y <= cy + 2; y++) for (let x = cx - 3; x <= cx + 2; x++) { const rim = y === cy - 3 || y === cy + 2 || x === cx - 3 || x === cx + 2; px(x, y, rim ? hex('#1c2a1c') : sh(WHITE, 0.92 + (r() - 0.5) * 0.1)); } px(cx - 1, cy - 1, hex('#f08a60')); px(cx, cy, hex('#7ac048')); px(cx - 1, cy, hex('#f08a20')); } },
  pumpkin_pie_wedge: (px, r) => { for (let y = 4; y < 13; y++) for (let x = 2; x < 2 + (y - 3) * 1.4 && x < 14; x++) { const top = y < 7; px(x, y, sh(top ? hex('#f0a838') : hex('#d8a860'), 0.85 + (r() - 0.5) * 0.15 + (x < 5 ? 0.1 : 0))); } for (let x = 2; x < 14; x++) px(x, 12, hex('#a86a2a')); px(6, 5, WHITE); px(7, 5, WHITE); },
  apple_pie_slice: (px, r) => { for (let y = 4; y < 13; y++) for (let x = 2; x < 2 + (y - 3) * 1.4 && x < 14; x++) px(x, y, sh(y < 6 ? hex('#d8a050') : (x + y) % 3 ? hex('#e8c070') : hex('#c8903a'), 0.85 + (r() - 0.5) * 0.15)); for (let x = 3; x < 12; x += 3) px(x, 5, hex('#8a4a18')); },
  berry_pie_slice: (px, r) => { for (let y = 4; y < 13; y++) for (let x = 2; x < 2 + (y - 3) * 1.4 && x < 14; x++) px(x, y, sh(y < 6 ? hex('#d8a860') : (x * 3 + y) % 4 ? hex('#a0204a') : hex('#d04068'), 0.85 + (r() - 0.5) * 0.15)); for (let x = 2; x < 14; x++) px(x, 12, hex('#b88038')); },
};
export const DISH_ART = food;

// soup and stew bowls: the fill colour of each recipe
export const BOWL_FILL = {
  tomato_soup: [208, 70, 48], onion_soup: [196, 140, 70], cabbage_soup: [150, 190, 100], mutton_stew: [150, 90, 56], rabbit_hotpot: [160, 100, 60],
  bone_broth: [212, 184, 140], fish_chowder: [236, 224, 200], spaghetti: [214, 120, 60], carbonara: [238, 214, 150], veggie_pasta: [220, 96, 56],
  mac_and_cheese: [244, 190, 60], rice_pudding: [244, 236, 214], hot_cocoa: [110, 62, 38], spiced_curry: [220, 150, 40], shepherds_pie_portion: [220, 176, 112],
  beef_stew: [140, 76, 44], chicken_soup: [226, 190, 100], vegetable_soup: [160, 130, 60], fish_stew: [200, 110, 70], pumpkin_soup: [230, 140, 40],
  fried_rice: [226, 200, 130], mushroom_rice: [190, 160, 120], pasta_with_meatballs: [190, 90, 50], noodle_soup: [220, 190, 130], ratatouille: [196, 70, 50],
  wheat_porridge: [226, 200, 150], cabbage_rolls: [120, 176, 80], tomato_sauce: [200, 50, 36], roast_portion: [190, 120, 60], stuffed_pumpkin_portion: [224, 140, 40],
};

// ---------------------------------------------------------------- remade food and ingredient items
export const FOOD_ART = {
  tomato: (px, r) => { ball(px, r, hex('#e63a26'), 8, 9.5, 5.6, 5); px(8, 4, hex('#3a9a2a')); for (const [x, y] of [[6, 4], [10, 4], [7, 5], [9, 5]]) px(x, y, hex('#4aae38')); px(8, 3, hex('#2a7a20')); },
  onion: (px, r) => { ball(px, r, hex('#e0b060'), 8, 10, 4.8, 4.6); for (let k = 0; k < 5; k++) px(5 + k * 0.8, 8 + k * 0.4, hex('#f4d890')); for (let y = 2; y < 6; y++) { px(8, y, hex('#6ac048')); px(7 + (y % 2), y, hex('#4aa038')); } px(8, 14, hex('#f0e8d0')); px(7, 15, hex('#f0e8d0')); },
  cabbage: (px, r) => { ball(px, r, hex('#78c850'), 8, 9, 6.2, 5.6); for (let k = 0; k < 4; k++) for (let a = 0; a < 3; a += 0.3) px(8 + Math.cos(a + k * 1.5) * (1 + k * 1.1), 9 + Math.sin(a + k * 1.5) * (0.8 + k), hex('#b0e888')); for (let y = 5; y < 13; y++) px(8, y, hex('#dff8b8')); },
  cabbage_leaf: (px, r) => { for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) { const d = Math.hypot((x - 8) * 0.9, (y - 8.5) * 0.8); if (d < 5.6) px(x, y, sh(hex('#7ac850'), (d > 4.6 ? 0.75 : 1.05) + (r() - 0.5) * 0.14)); } for (let y = 4; y < 14; y++) { px(8, y, hex('#e4f8c0')); if (y % 3 === 0) { px(7, y - 1, hex('#c0ec98')); px(9, y - 1, hex('#c0ec98')); } } },
  rice_panicle: (px, r) => { for (let y = 5; y < 15; y++) px(7 + (y > 9 ? 1 : 0), y, hex('#88a040')); for (let k = 0; k < 14; k++) { const t = k / 13; ball(px, r, hex('#eed068'), 8 + Math.sin(t * 2.5) * 4 - 1, 2 + t * 7, 1.1, 1.3, false); } for (let k = 0; k < 6; k++) px(9 + (r() * 3 | 0), 3 + k, hex('#f8e890')); },
  rice: (px, r) => { for (let k = 0; k < 22; k++) { const x = 4 + (r() * 8 | 0), y = 6 + (r() * 7 | 0); px(x, y, sh(WHITE, 0.9 + r() * 0.15)); px(x + 1, y, sh(hex('#e8e0cc'), 0.9 + r() * 0.1)); } },
  bun: (px, r) => { ball(px, r, hex('#dc9a42'), 8, 9, 6.4, 5); for (const [x, y] of [[5, 6], [8, 5], [10, 7], [7, 8], [11, 9], [6, 10]]) px(x, y, BUN_PALE); },
  cheese: (px, r) => { for (let y = 4; y < 13; y++) for (let x = 2; x < 2 + (y - 3) * 1.5 && x < 14; x++) px(x, y, sh(CHEES, (y < 6 ? 1.12 : 0.92) + (r() - 0.5) * 0.1)); for (let x = 2; x < 13; x++) px(x, 12, sh(CHEES, 0.7)); for (const [x, y] of [[5, 8], [8, 10], [7, 6]]) { px(x, y, hex('#b88010')); px(x + 1, y, hex('#d8a020')); } },
  wheat_flour: (px, r) => { for (let y = 5; y < 14; y++) for (let x = 4 - (y > 11 ? 0 : 0); x < 12; x++) px(x, y, sh(hex('#f0e6cc'), 0.92 + (r() - 0.5) * 0.1 - (x > 9 ? 0.1 : 0))); for (let x = 4; x < 12; x++) px(x, 5, hex('#c89a5a')); px(7, 8, hex('#c89a5a')); px(8, 8, hex('#c89a5a')); },
  beef_patty: (px, r) => { ball(px, r, hex('#7a4020'), 8, 9, 6.4, 4.4); for (let k = 0; k < 7; k++) px(4 + (r() * 8 | 0), 7 + (r() * 4 | 0), hex('#3a1a0a')); for (let k = 0; k < 4; k++) px(5 + (r() * 6 | 0), 7 + (r() * 3 | 0), hex('#a8643a')); },
  minced_beef: (px, r) => { for (let k = 0; k < 56; k++) px(3 + (r() * 10 | 0), 5 + (r() * 8 | 0), sh(hex('#c84a3e'), 0.7 + r() * 0.55)); for (let k = 0; k < 8; k++) px(3 + (r() * 10 | 0), 5 + (r() * 8 | 0), hex('#f0b0a0')); },
  bacon: (px, r) => { for (let x = 1; x < 15; x++) for (let y = 5; y < 12; y++) px(x, y + Math.round(Math.sin(x * 0.7) * 1.2), y % 3 === 0 ? hex('#f4c8b8') : sh(hex('#c8483a'), 0.85 + (r() - 0.5) * 0.15)); },
  cooked_bacon: (px, r) => { for (let x = 1; x < 15; x++) for (let y = 5; y < 12; y++) px(x, y + Math.round(Math.sin(x * 0.7) * 1.2), y % 3 === 0 ? hex('#e8b070') : sh(hex('#8a3018'), 0.85 + (r() - 0.5) * 0.2)); },
  fried_egg: (px, r) => { ball(px, r, hex('#fffaf0'), 8, 8.5, 6.6, 5.4, false); for (let x = 2; x < 14; x++) px(x, 14, hex('#c8a050')); ball(px, r, hex('#f6b416'), 7.5, 8, 2.6, 2.4); },
  pumpkin_slice: (px, r) => { for (let y = 3; y < 13; y++) for (let x = 2; x < 14 - (y - 3) * 0.6; x++) px(x, y, y < 5 ? hex('#a86a14') : sh(hex('#f4a830'), 0.9 + (r() - 0.5) * 0.12 + (x % 3 === 0 ? 0.06 : 0))); for (let k = 0; k < 4; k++) px(4 + k * 2, 8 + (k % 2), hex('#e8d890')); },
  ham: (px, r) => { ball(px, r, hex('#d8685a'), 7, 8, 5.4, 5); ball(px, r, hex('#f4a89a'), 6, 7, 2.2, 2, false); px(13, 12, hex('#f4ecdc')); px(12, 11, hex('#f4ecdc')); px(14, 13, hex('#f4ecdc')); },
  smoked_ham: (px, r) => { ball(px, r, hex('#8a4020'), 7, 8, 5.4, 5); ball(px, r, hex('#c07a4a'), 6, 7, 2.2, 2, false); px(13, 12, hex('#f4ecdc')); px(12, 11, hex('#f4ecdc')); px(14, 13, hex('#f4ecdc')); },
  fish_slice: (px, r) => { for (let y = 5; y < 12; y++) for (let x = 3; x < 13; x++) px(x, y, (x + y * 2) % 5 === 0 ? hex('#fde0d0') : sh(hex('#f08a68'), 0.9 + (r() - 0.5) * 0.15)); },
  cooked_fish_slice: (px, r) => { for (let y = 5; y < 12; y++) for (let x = 3; x < 13; x++) px(x, y, (x + y * 2) % 5 === 0 ? hex('#f8ecd0') : sh(hex('#d8a468'), 0.9 + (r() - 0.5) * 0.15)); },
  pie_crust: (px, r) => { for (let y = 4; y < 13; y++) for (let x = 1; x < 15; x++) { const d = Math.hypot((x - 7.5) / 7, (y - 8.5) / 4); if (d < 1) px(x, y, sh(d > 0.78 ? hex('#c8883a') : hex('#f0d090'), 0.9 + (r() - 0.5) * 0.12)); } for (let a = 0; a < 6.3; a += 0.5) px(7.5 + Math.cos(a) * 6.4, 8.5 + Math.sin(a) * 3.6, hex('#a86a24')); },
  dough: (px, r) => { ball(px, r, hex('#f4e4c4'), 8, 9, 6.2, 4.6); px(6, 7, hex('#fff8e8')); },
  raw_pasta: (px, r) => { for (let k = 0; k < 5; k++) for (let x = 3; x < 13; x++) px(x, 4 + k * 2 + Math.round(Math.sin(x * 0.9 + k)), sh(hex('#f4de98'), 0.85 + (k % 2) * 0.15)); },
};

// ---------------------------------------------------------------- crops, remade (stage 0 sprout .. 3 ripe)
export function cropArt(s, leaf, fruit, kind) {
  const L = c => sh(c, 1);
  return (px, r) => {
    const h = 4 + s * 3;
    if (kind === 'bush') {   // tomato vine on a stake
      for (let y = 15; y > 15 - h - 1; y--) px(8, y, hex('#8a6a3a'));
      for (let k = 0; k < 4 + s * 2; k++) { const y = 15 - 2 - k * 1.4, side = k % 2 ? 1 : -1; for (let t = 1; t <= 2 + (s > 1 ? 1 : 0); t++) px(8 + side * t, y + (t > 1 ? 1 : 0), sh(L(leaf), 0.8 + r() * 0.4)); }
      if (s === 3) for (const [x, y] of [[5, 7], [11, 9], [6, 11], [10, 5], [5, 13]]) ball(px, r, fruit, x, y, 1.8, 1.8);
      else if (s === 2) for (const [x, y] of [[6, 9], [10, 11]]) ball(px, r, hex('#8ad040'), x, y, 1.3, 1.3, false);
    } else if (kind === 'bulb') {   // onions: green stalks, round bulbs at the soil
      for (let k = 0; k < 5; k++) { const x0 = 2 + k * 3; for (let y = 14; y > 14 - h - (k % 2) * 2; y--) px(x0 + ((y + k) % 5 === 0 ? 1 : 0), y, sh(L(leaf), 0.8 + r() * 0.35)); }
      if (s >= 2) for (let k = 0; k < 3; k++) ball(px, r, s === 3 ? fruit : sh(fruit, 0.8), 3.5 + k * 4.5, 14, 2.4, 1.9);
    } else if (kind === 'head') {   // cabbages: wrapped round heads
      const R = 1.5 + s * 1.7;
      ball(px, r, sh(leaf, 0.9), 8, 14 - R * 0.7, R * 1.15 + 1.5, R * 0.8 + 1.2, false);
      if (s >= 2) { ball(px, r, fruit, 8, 14 - R * 0.8, R, R * 0.8); for (let a = 0; a < 2.6; a += 0.35) px(8 + Math.cos(a + 0.5) * R * 0.5, 14 - R * 0.8 + Math.sin(a + 0.5) * R * 0.4, hex('#d8f4b0')); }
    } else {   // rice: arching grain stalks
      for (let k = 0; k < 6; k++) { const x0 = 2 + k * 2.4; for (let y = 15; y > 15 - h - (k % 2); y--) px(x0 + Math.sin((15 - y) * 0.25 + k) * (s > 1 ? 1.4 : 0.6), y, sh(L(leaf), 0.8 + r() * 0.35)); }
      if (s === 3) for (let k = 0; k < 6; k++) { const x0 = 2 + k * 2.4; for (let t = 0; t < 4; t++) px(x0 + t * 0.7 + 1, 3 + t * 1.2 + (k % 2), sh(fruit, 0.9 + r() * 0.25)); }
    }
  };
}
