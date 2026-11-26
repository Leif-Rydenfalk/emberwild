// Procedural 16x16 pixel-art atlas. Every texture is painted in code from a seeded RNG, so the
// game ships no image files and a mod can add a texture by giving a painter.
import { TEX } from './blocks.js';
import { mulberry, seedFromString } from './noise.js';

export const TILE = 16, COLS = 32;
const painters = {};

function px(img, x, y, c) {
  if (x < 0 || y < 0 || x > 15 || y > 15) return;
  const i = (y * 16 + x) * 4;
  img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255;
}
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
const shade = (c, f) => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f), c[3] ?? 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255];
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];

function noisy(img, r, base, v = 0.12) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, shade(base, 1 - v + r() * v * 2));
}
function speckle(img, r, col, n, size = 2) {
  for (let k = 0; k < n; k++) {
    const x = (r() * 15) | 0, y = (r() * 15) | 0;
    for (let i = 0; i < size; i++) px(img, x + (i & 1), y + (i >> 1), shade(col, 0.85 + r() * 0.3));
  }
}
function ore(base, col) {
  return (img, r) => {
    painters.stone(img, r);
    for (let k = 0; k < 5; k++) {
      const cx = 2 + (r() * 12) | 0, cy = 2 + (r() * 12) | 0;
      for (let i = 0; i < 4; i++) {
        const x = cx + ((r() * 3) | 0) - 1, y = cy + ((r() * 3) | 0) - 1;
        px(img, x, y, shade(col, 0.8 + r() * 0.4));
        px(img, x + 1, y, shade(col, 1.15));
      }
    }
  };
}
function planks(col) {
  return (img, r) => {
    for (let y = 0; y < 16; y++) {
      const row = y >> 2, off = (row * 7) % 16;
      for (let x = 0; x < 16; x++) {
        let c = shade(col, 0.92 + r() * 0.12 + (((x + off) % 16) < 1 ? -0.25 : 0));
        if (y % 4 === 3) c = shade(col, 0.62);
        if (r() < 0.04) c = shade(col, 0.8);
        px(img, x, y, c);
      }
    }
  };
}
function logSide(bark, dark, birch) {
  return (img, r) => {
    for (let x = 0; x < 16; x++) {
      const stripe = 0.85 + ((x * 7) % 5) * 0.05;
      for (let y = 0; y < 16; y++) {
        let c = shade(bark, stripe + r() * 0.1);
        if (birch && r() < 0.08) { for (let k = 0; k < 3; k++) px(img, x + k, y, dark); continue; }
        if (!birch && r() < 0.06) c = dark;
        px(img, x, y, c);
      }
    }
  };
}
function logTop(ring, bark) {
  return (img, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      let c = d > 6.5 ? shade(bark, 0.9 + r() * 0.1) : shade(ring, (Math.floor(d) % 2 ? 0.85 : 1) + r() * 0.06);
      px(img, x, y, c);
    }
  };
}
function leaves(col) {
  return (img, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (r() < 0.18) { px(img, x, y, [0, 0, 0, 0]); continue; }
      px(img, x, y, shade(col, 0.7 + r() * 0.5));
    }
  };
}
function bricks(col, mortar, bw = 8, bh = 4) {
  return (img, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const row = Math.floor(y / bh), off = row % 2 ? bw / 2 : 0;
      const m = y % bh === bh - 1 || (x + off) % bw === bw - 1;
      px(img, x, y, m ? shade(mortar, 0.9 + r() * 0.15) : shade(col, 0.85 + r() * 0.25));
    }
  };
}
function plant(stem, flower, kind) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    if (kind === 'grass') {
      for (let b = 0; b < 7; b++) {
        const x = 1 + b * 2 + ((r() * 2) | 0), h = 6 + (r() * 9) | 0;
        for (let y = 15; y > 15 - h; y--) px(img, x + ((15 - y) > h * 0.6 && b % 2 ? 1 : 0), y, shade(stem, 0.75 + r() * 0.4));
      }
      return;
    }
    for (let y = 7; y < 16; y++) px(img, 7 + (y % 5 === 0 ? 1 : 0), y, shade(stem, 0.9 + r() * 0.2));
    px(img, 6, 11, stem); px(img, 5, 10, stem); px(img, 9, 12, stem); px(img, 10, 11, stem);
    if (kind === 'flower') {
      for (let y = 2; y < 7; y++) for (let x = 5; x < 10; x++) if (Math.abs(x - 7) + Math.abs(y - 4) < 3) px(img, x, y, shade(flower, 0.85 + r() * 0.3));
      px(img, 7, 4, [255, 230, 120, 255]);
    } else if (kind === 'mushroom') {
      for (let y = 4; y < 9; y++) for (let x = 3; x < 13; x++) if ((x - 7.5) ** 2 / 25 + (y - 8) ** 2 / 16 < 1) px(img, x, y, shade(flower, 0.85 + r() * 0.3));
      if (flower[0] > 150) { px(img, 5, 6, [255, 255, 255, 255]); px(img, 9, 5, [255, 255, 255, 255]); px(img, 11, 7, [255, 255, 255, 255]); }
      for (let y = 9; y < 16; y++) { px(img, 7, y, [230, 220, 200, 255]); px(img, 8, y, [210, 200, 180, 255]); }
    }
  };
}
function tool(kind, headCol) {
  const stick = [137, 96, 52, 255], stickD = [90, 60, 30, 255];
  return (img) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    for (let i = 0; i < 10; i++) px(img, 2 + i, 13 - i, i % 2 ? stick : stickD);
    const h = headCol, hd = shade(headCol, 0.65), hl = shade(headCol, 1.3);
    if (kind === 'pickaxe') { for (let i = 0; i < 9; i++) { px(img, 4 + i, 2 + Math.round(Math.abs(i - 4) ** 1.4 * 0.35), h); px(img, 4 + i, 3 + Math.round(Math.abs(i - 4) ** 1.4 * 0.35), hd); } px(img, 8, 2, hl); }
    else if (kind === 'axe') { for (let y = 1; y < 8; y++) for (let x = 8; x < 14; x++) if (x - 8 < 6 - Math.abs(y - 4) * 0.6) px(img, x, y, x === 8 ? hd : y === 1 ? hl : h); }
    else if (kind === 'shovel') { for (let y = 1; y < 6; y++) for (let x = 10; x < 15; x++) if (Math.abs(x - 12) + Math.abs(y - 3) < 3) px(img, x, y, y === 1 ? hl : h); px(img, 10, 5, hd); }
    else if (kind === 'sword') {
      for (let i = 0; i < 10; i++) { px(img, 5 + i, 10 - i, i > 8 ? hl : h); px(img, 6 + i, 10 - i, hd); px(img, 5 + i, 9 - i, hl); }
      for (let i = -2; i <= 2; i++) px(img, 4 + i, 11 + i, [80, 60, 40, 255]);
      for (let i = 0; i < 4; i++) px(img, 1 + i, 14 - i, stick);
    } else if (kind === 'hoe') { for (let x = 7; x < 13; x++) { px(img, x, 2, h); px(img, x, 3, hd); } px(img, 7, 4, hd); }
  };
}
function armor(slot, col) {
  return (img) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const c = col, d = shade(col, 0.65), l = shade(col, 1.3);
    const shapes = [
      ['................', '................', '...##########...', '..############..', '..##########ll..', '..###......###..', '..###......###..', '..##........##..'],
      ['..###....###....', '.####....####...', '.############...', '.############...', '..##########....', '..##########....', '..##########....', '..##########....', '..##########....', '...########.....'],
      ['...##########...', '...##########...', '...####..####...', '...###....###...', '...###....###...', '...###....###...', '...###....###...', '...###....###...', '...###....###...'],
      ['................', '................', '..###......###..', '..###......###..', '..###......###..', '.####......####.', '.####......####.'],
    ][slot];
    const oy = slot === 3 ? 6 : slot === 0 ? 2 : 3;
    shapes.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '#') px(img, x, y + oy, (x + y) % 5 === 0 ? l : y === shapes.length - 1 ? d : c);
      else if (ch === 'l') px(img, x, y + oy, l);
    }));
  };
}
function itemShape(pattern, cols) {
  return (img) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    pattern.forEach((row, y) => [...row].forEach((ch, x) => { if (cols[ch]) px(img, x, y, cols[ch]); }));
  };
}
function gem(col) {
  return itemShape([
    '................', '................', '.....######.....', '....#llllll#....', '...#ll####ll#...', '..#l########d#..', '..#####hh###d#..', '...#########d...',
    '....#######d....', '.....#####d.....', '......###d......', '.......#d.......', '................', '................', '................', '................',
  ], { '#': col, l: shade(col, 1.35), d: shade(col, 0.6), h: [255, 255, 255, 255] });
}
function ingot(col) {
  return itemShape([
    '................', '................', '................', '................', '................', '......llllll....', '....ll######d...', '..ll########dd..',
    '.l#########ddd..', '.##########ddd..', '.ddddddddddd....', '................', '................', '................', '................', '................',
  ], { '#': col, l: shade(col, 1.3), d: shade(col, 0.65) });
}
function blob(col, spots) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) if ((x - 7.5) ** 2 + (y - 8) ** 2 < 30) px(img, x, y, shade(col, 0.8 + r() * 0.3 + (y < 6 ? 0.25 : 0)));
    if (spots) for (let k = 0; k < 5; k++) px(img, 4 + (r() * 8) | 0, 4 + (r() * 8) | 0, spots);
  };
}

const C = {
  stone: hex('#8a8f99'), dirt: hex('#8b5a35'), grass: hex('#5bbf3c'), sand: hex('#f0d98a'), water: hex('#2f7fff'),
  oak: hex('#c4924f'), birch: hex('#e8d9a6'), pine: hex('#7a5232'), snow: hex('#f4fbff'), cinder: hex('#9a3a3a'),
  pale: hex('#ece6b4'),
};

Object.assign(painters, {
  stone: (i, r) => { noisy(i, r, C.stone, 0.1); speckle(i, r, shade(C.stone, 0.75), 9); speckle(i, r, shade(C.stone, 1.15), 5, 1); },
  cobblestone: (i, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const cx = Math.floor((x + (Math.floor(y / 5) % 2) * 3) / 5), cy = Math.floor(y / 5);
      const edge = (x + (cy % 2) * 3) % 5 === 0 || y % 5 === 0;
      const t = ((cx * 13 + cy * 7) % 5) / 5;
      px(i, x, y, edge ? shade(C.stone, 0.55) : shade(C.stone, 0.8 + t * 0.35 + r() * 0.08));
    }
  },
  mossy_cobblestone: (i, r) => { painters.cobblestone(i, r); speckle(i, r, hex('#4ea83a'), 14); },
  dirt: (i, r) => { noisy(i, r, C.dirt, 0.12); speckle(i, r, shade(C.dirt, 0.7), 10, 1); speckle(i, r, hex('#a87850'), 6, 1); },
  grass_top: (i, r) => { noisy(i, r, C.grass, 0.18); speckle(i, r, hex('#8af25a'), 8, 1); },
  grass_side: (i, r) => {
    painters.dirt(i, r);
    for (let x = 0; x < 16; x++) { const h = 3 + ((r() * 3) | 0); for (let y = 0; y < h; y++) px(i, x, y, shade(C.grass, 0.85 + r() * 0.3)); }
  },
  snowy_grass_side: (i, r) => {
    painters.dirt(i, r);
    for (let x = 0; x < 16; x++) { const h = 3 + ((r() * 3) | 0); for (let y = 0; y < h; y++) px(i, x, y, shade(C.snow, 0.92 + r() * 0.08)); }
  },
  snow_block: (i, r) => noisy(i, r, C.snow, 0.04),
  ice: (i, r) => { noisy(i, r, [150, 200, 255, 200], 0.06); for (let k = 0; k < 4; k++) { const x = (r() * 12) | 0, y = (r() * 12) | 0; for (let d = 0; d < 4; d++) px(i, x + d, y + d, [230, 245, 255, 220]); } },
  sand: (i, r) => { noisy(i, r, C.sand, 0.07); speckle(i, r, shade(C.sand, 0.85), 10, 1); },
  gravel: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade([130, 124, 120], 0.6 + r() * 0.6)); },
  clay: (i, r) => noisy(i, r, hex('#a4aabf'), 0.06),
  sandstone: (i, r) => { noisy(i, r, hex('#e8cf88'), 0.05); for (let x = 0; x < 16; x++) { px(i, x, 5, shade(C.sand, 0.85)); px(i, x, 11, shade(C.sand, 0.85)); } },
  sandstone_top: (i, r) => noisy(i, r, hex('#eed693'), 0.05),
  bedrock: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade([90, 90, 96], 0.3 + r() * 0.9)); },
  obsidian: (i, r) => { noisy(i, r, hex('#1e1430'), 0.2); speckle(i, r, hex('#4a2e7a'), 8, 2); },
  oak_planks: planks(C.oak), birch_planks: planks(C.birch), pine_planks: planks(C.pine),
  oak_log: logSide(hex('#6b4a2b'), hex('#4a3220')), oak_log_top: logTop(C.oak, hex('#6b4a2b')),
  birch_log: logSide(hex('#ece8dc'), hex('#3a3632'), true), birch_log_top: logTop(C.birch, hex('#ece8dc')),
  pine_log: logSide(hex('#4a3020'), hex('#2e1e14')), pine_log_top: logTop(C.pine, hex('#4a3020')),
  oak_leaves: leaves(hex('#3fae2a')), birch_leaves: leaves(hex('#7fcf4a')), pine_leaves: leaves(hex('#2f7a4a')),
  glass: (i) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const edge = x === 0 || y === 0 || x === 15 || y === 15;
      px(i, x, y, edge ? [220, 240, 255, 255] : (x - y === 3 || x - y === 4) && x > 6 && x < 12 ? [255, 255, 255, 180] : [0, 0, 0, 0]);
    }
  },
  water: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, [40 + r() * 20, 110 + r() * 30, 240, 170]); },
  lava: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const t = r(); px(i, x, y, t > 0.8 ? [255, 240, 120, 255] : t > 0.4 ? [255, 140, 20, 255] : [220, 70, 10, 255]); } },
  coal_ore: ore(C.stone, [30, 30, 34]), iron_ore: ore(C.stone, hex('#e0b08a')), gold_ore: ore(C.stone, hex('#ffd83a')),
  azurite_ore: ore(C.stone, hex('#2a5cff')), skycrystal_ore: ore(C.stone, hex('#5ff2ff')),
  crafting_top: (i, r) => { planks(C.oak)(i, r); for (let k = 2; k < 14; k++) { px(i, k, 2, [70, 45, 25, 255]); px(i, k, 13, [70, 45, 25, 255]); px(i, 2, k, [70, 45, 25, 255]); px(i, 13, k, [70, 45, 25, 255]); px(i, 7, k, [90, 60, 30, 255]); px(i, k, 7, [90, 60, 30, 255]); } },
  crafting_side: (i, r) => { planks(C.oak)(i, r); for (let x = 3; x < 6; x++) for (let y = 4; y < 12; y++) px(i, x, y, [150, 150, 160, 255]); for (let x = 9; x < 13; x++) px(i, x, 5, [110, 70, 40, 255]); },
  crafting_front: (i, r) => { painters.crafting_side(i, r); for (let y = 3; y < 13; y++) px(i, 11, y, [180, 130, 70, 255]); },
  kiln_side: (i, r) => painters.cobblestone(i, r),
  kiln_top: (i, r) => { noisy(i, r, shade(C.stone, 0.9), 0.06); },
  kiln_front: (i, r) => { painters.cobblestone(i, r); for (let y = 8; y < 14; y++) for (let x = 4; x < 12; x++) px(i, x, y, [25, 20, 20, 255]); },
  kiln_front_lit: (i, r) => { painters.cobblestone(i, r); for (let y = 8; y < 14; y++) for (let x = 4; x < 12; x++) px(i, x, y, r() > 0.5 ? [255, 180, 40, 255] : [255, 100, 20, 255]); },
  chest_side: (i, r) => { planks(hex('#b07a3a'))(i, r); for (let x = 0; x < 16; x++) { px(i, x, 0, [60, 40, 20, 255]); px(i, x, 15, [60, 40, 20, 255]); px(i, x, 5, [60, 40, 20, 255]); } },
  chest_top: (i, r) => { planks(hex('#b07a3a'))(i, r); for (let k = 0; k < 16; k++) { px(i, k, 0, [60, 40, 20, 255]); px(i, k, 15, [60, 40, 20, 255]); px(i, 0, k, [60, 40, 20, 255]); px(i, 15, k, [60, 40, 20, 255]); } },
  chest_front: (i, r) => { painters.chest_side(i, r); for (let y = 4; y < 8; y++) for (let x = 7; x < 9; x++) px(i, x, y, [220, 220, 230, 255]); },
  torch: (i) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 6; y < 16; y++) { px(i, 7, y, [120, 80, 40, 255]); px(i, 8, y, [100, 65, 30, 255]); } px(i, 7, 5, [255, 220, 80, 255]); px(i, 8, 5, [255, 170, 40, 255]); px(i, 7, 4, [255, 250, 200, 255]); px(i, 8, 4, [255, 210, 80, 255]); },
  tall_grass: plant(hex('#5fcf3a'), null, 'grass'),
  red_flower: plant(hex('#3f9a2a'), hex('#ff3a4a'), 'flower'), yellow_flower: plant(hex('#3f9a2a'), hex('#ffe03a'), 'flower'),
  red_mushroom: plant(hex('#3f9a2a'), hex('#e83a3a'), 'mushroom'), brown_mushroom: plant(hex('#3f9a2a'), hex('#a07850'), 'mushroom'),
  reeds: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (const x of [3, 8, 12]) for (let y = 0; y < 16; y++) px(i, x, y, y % 5 === 0 ? [150, 210, 100, 255] : shade(hex('#8ad04a'), 0.8 + r() * 0.3)); },
  oak_sapling: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 9; y < 16; y++) px(i, 7, y, [110, 75, 40, 255]); for (let y = 2; y < 11; y++) for (let x = 3; x < 13; x++) if ((x - 7.5) ** 2 + (y - 6) ** 2 < 16 && r() > 0.25) px(i, x, y, shade(hex('#3fae2a'), 0.8 + r() * 0.4)); },
  cactus_side: (i, r) => { noisy(i, r, hex('#2f9a3a'), 0.1); for (let y = 0; y < 16; y++) { px(i, 0, y, hex('#1f6a2a')); px(i, 15, y, hex('#1f6a2a')); if (y % 4 === 1) { px(i, 4, y, [240, 240, 200, 255]); px(i, 11, y + 2, [240, 240, 200, 255]); } } },
  cactus_top: (i, r) => { noisy(i, r, hex('#3faa4a'), 0.08); for (let k = 0; k < 16; k++) { px(i, k, 0, hex('#1f6a2a')); px(i, k, 15, hex('#1f6a2a')); px(i, 0, k, hex('#1f6a2a')); px(i, 15, k, hex('#1f6a2a')); } },
  bricks: bricks(hex('#b4513a'), hex('#d8c8b8')), stone_bricks: bricks(hex('#8e939c'), hex('#5c6068'), 8, 8),
  ember_bricks: bricks(hex('#4a1820'), hex('#200a10')),
  bookshelf: (i, r) => {
    planks(C.oak)(i, r);
    const cols = [hex('#c03a3a'), hex('#3a6ac0'), hex('#3ab05a'), hex('#c0a03a'), hex('#8a3ac0')];
    for (const y0 of [1, 9]) for (let x = 1; x < 15; x++) { const c = cols[(x * 3 + y0) % 5]; for (let y = y0; y < y0 + 6; y++) px(i, x, y, shade(c, y === y0 ? 1.2 : 0.9)); }
  },
  glow_lamp: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); px(i, x, y, d > 6.5 ? [120, 80, 40, 255] : shade(hex('#ffd870'), 0.9 + r() * 0.2 - d * 0.02)); } },
  farmland: (i, r) => { noisy(i, r, hex('#5a3820'), 0.1); for (let y = 1; y < 16; y += 4) for (let x = 0; x < 16; x++) px(i, x, y, hex('#3e2614')); },
  wheat_0: (i, r) => crop(i, r, 0), wheat_1: (i, r) => crop(i, r, 1), wheat_2: (i, r) => crop(i, r, 2), wheat_3: (i, r) => crop(i, r, 3),
  bed_top: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, y < 5 ? shade([240, 240, 240], 0.95 + r() * 0.05) : shade(hex('#d0303a'), 0.9 + r() * 0.15)); },
  bed_side: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, y > 9 ? [110, 75, 40, 255] : y > 6 ? [240, 240, 240, 255] : shade(hex('#d0303a'), 0.9 + r() * 0.1)); },
  arcane_top: (i, r) => { noisy(i, r, hex('#c0303a'), 0.1); for (let k = 0; k < 16; k++) { px(i, k, 0, hex('#2a1838')); px(i, k, 15, hex('#2a1838')); px(i, 0, k, hex('#2a1838')); px(i, 15, k, hex('#2a1838')); } for (let k = 4; k < 12; k++) px(i, k, 8, [255, 230, 120, 255]); },
  arcane_side: (i, r) => { noisy(i, r, hex('#2a1838'), 0.15); for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) px(i, x, y, shade(hex('#c0303a'), 0.9 + r() * 0.1)); speckle(i, r, hex('#5ff2ff'), 3, 1); },
  lore_tablet: (i, r) => { painters.stone_bricks(i, r); for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) px(i, x, y, shade(hex('#3a3050'), 0.9 + r() * 0.1)); for (let y = 4; y < 12; y += 2) for (let x = 4; x < 12; x++) if (r() > 0.35) px(i, x, y, [120, 240, 255, 255]); },
  ember_portal: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, [150 + r() * 100, 40 + r() * 60, 255, 190]); },
  void_portal: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, r() > 0.93 ? [255, 255, 255, 255] : [10, 40 + r() * 30, 60 + r() * 40, 235]); },
  cinderstone: (i, r) => { noisy(i, r, C.cinder, 0.18); speckle(i, r, hex('#5a1a1a'), 12, 1); speckle(i, r, hex('#c05040'), 6, 1); },
  sunshard: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const t = r(); px(i, x, y, t > 0.7 ? [255, 250, 200, 255] : t > 0.3 ? [255, 210, 110, 255] : [200, 140, 60, 255]); } },
  ashsoil: (i, r) => { noisy(i, r, hex('#5a4438'), 0.15); for (let k = 0; k < 4; k++) { const x = 2 + (r() * 11) | 0, y = 2 + (r() * 11) | 0; px(i, x, y, [30, 20, 18, 255]); px(i, x + 2, y, [30, 20, 18, 255]); px(i, x + 1, y + 2, [30, 20, 18, 255]); } },
  ember_quartz_ore: (i, r) => { painters.cinderstone(i, r); speckle(i, r, [245, 240, 230, 255], 7, 3); },
  quartz_block: (i, r) => noisy(i, r, hex('#efe9e0'), 0.03),
  magma_rock: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const crack = ((x * 5 + y * 3) % 7 === 0) || r() < 0.08; px(i, x, y, crack ? [255, 150, 30, 255] : shade(hex('#5a2010'), 0.8 + r() * 0.4)); } },
  palestone: (i, r) => { noisy(i, r, C.pale, 0.06); speckle(i, r, shade(C.pale, 0.8), 8, 1); },
  riftstone: (i, r) => { noisy(i, r, hex('#1a3a3a'), 0.12); for (let k = 4; k < 12; k++) { px(i, k, 4, hex('#5ff2c0')); px(i, k, 11, hex('#5ff2c0')); px(i, 4, k, hex('#5ff2c0')); px(i, 11, k, hex('#5ff2c0')); } px(i, 7, 7, [255, 255, 255, 255]); px(i, 8, 8, [255, 255, 255, 255]); },
  void_crystal: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.abs(x - 7.5) + Math.abs(y - 7.5); px(i, x, y, d < 8 ? shade(hex('#d070ff'), 1.3 - d * 0.06 + r() * 0.1) : [0, 0, 0, 0]); } },
  pumpkin_side: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade(hex('#f08a1a'), (x % 4 === 0 ? 0.75 : 1) * (0.9 + r() * 0.15))); },
  pumpkin_top: (i, r) => { painters.pumpkin_side(i, r); for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) px(i, x, y, hex('#5a7a2a')); },
  jack_front: (i, r) => { painters.pumpkin_side(i, r); const f = [255, 230, 90, 255]; for (const [x, y] of [[4, 5], [5, 5], [10, 5], [11, 5], [4, 6], [11, 6]]) px(i, x, y, f); for (let x = 3; x < 13; x++) px(i, x, 10, f); for (let x = 4; x < 12; x++) px(i, x, 11, f); },
  blastkeg_side: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, y > 5 && y < 10 ? [240, 240, 230, 255] : shade(hex('#d03030'), 0.85 + r() * 0.2)); for (let x = 3; x < 13; x++) px(i, x, 7, [40, 40, 40, 255]); },
  blastkeg_top: (i, r) => { noisy(i, r, hex('#d03030'), 0.1); px(i, 7, 7, [40, 40, 40, 255]); px(i, 8, 8, [40, 40, 40, 255]); },
  ladder: (i) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 0; y < 16; y++) { px(i, 2, y, [140, 100, 55, 255]); px(i, 13, y, [140, 100, 55, 255]); } for (const y of [2, 6, 10, 14]) for (let x = 2; x < 14; x++) px(i, x, y, [170, 125, 70, 255]); },
  door_bottom: (i, r) => { planks(C.oak)(i, r); for (let k = 0; k < 16; k++) { px(i, 0, k, [90, 60, 30, 255]); px(i, 15, k, [90, 60, 30, 255]); px(i, k, 15, [90, 60, 30, 255]); } px(i, 12, 3, [60, 60, 60, 255]); },
  door_top: (i, r) => { planks(C.oak)(i, r); for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) px(i, x, y, (x === 7 || x === 8 || y === 7 || y === 8) ? [110, 75, 40, 255] : [200, 230, 255, 160]); for (let k = 0; k < 16; k++) { px(i, 0, k, [90, 60, 30, 255]); px(i, 15, k, [90, 60, 30, 255]); px(i, k, 0, [90, 60, 30, 255]); } },
  iron_block: (i, r) => { noisy(i, r, hex('#dcdce4'), 0.04); for (let k = 0; k < 16; k++) { px(i, k, 0, [255, 255, 255, 255]); px(i, k, 15, [150, 150, 160, 255]); } },
  gold_block: (i, r) => { noisy(i, r, hex('#ffd030'), 0.06); for (let k = 0; k < 16; k++) { px(i, k, 0, [255, 250, 180, 255]); px(i, k, 15, [200, 140, 20, 255]); } },
  skycrystal_block: (i, r) => { noisy(i, r, hex('#5ff2ff'), 0.06); for (let k = 0; k < 16; k++) { px(i, k, 0, [220, 255, 255, 255]); px(i, k, 15, [30, 170, 190, 255]); } },
  azurite_block: (i, r) => { noisy(i, r, hex('#2a5cff'), 0.1); },
  // items
  item_stick: itemShape(['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''].map((_, y) => '.'.repeat(Math.max(0, 14 - y)) + (y > 1 && y < 14 ? '#d' : '')), { '#': [160, 115, 60, 255], d: [100, 70, 35, 255] }),
  item_coal: blob([45, 45, 50, 255], [90, 90, 100, 255]), item_iron_ingot: ingot(hex('#dcdce4')), item_gold_ingot: ingot(hex('#ffd030')),
  item_azurite: gem(hex('#2a5cff')), item_skycrystal: gem(hex('#5ff2ff')), item_ember_quartz: gem(hex('#f0ece0')),
  item_ember_core: blob(hex('#ff8a20'), [255, 240, 140, 255]), item_void_eye: blob(hex('#2fd0a0'), [10, 30, 30, 255]),
  item_flint: blob([60, 60, 70, 255]), item_spore_sac: blob(hex('#7adf4a'), [40, 120, 30, 255]), item_sunshard_dust: blob(hex('#ffd870'), [255, 255, 220, 255]),
  item_flint_striker: (i, r) => { tool('shovel', [70, 70, 80, 255])(i, r); },
  item_string: itemShape(['', '', '...##.......', '.....##.....', '.......#....', '.......#....', '......#.....', '.....#......', '.....#......', '......##....', '........#...', '........#...', '.......#....', '', '', ''], { '#': [240, 240, 240, 255] }),
  item_feather: itemShape(['', '...........##.', '..........###.', '.........####.', '........####..', '.......####...', '......####....', '.....####.....', '....####......', '...###........', '..##..........', '.#............', '#.............'], { '#': [245, 245, 245, 255] }),
  item_arrow: (i) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let n = 0; n < 11; n++) px(i, 3 + n, 12 - n, [140, 100, 55, 255]); px(i, 13, 2, [200, 200, 210, 255]); px(i, 12, 2, [200, 200, 210, 255]); px(i, 13, 3, [200, 200, 210, 255]); px(i, 2, 12, [240, 240, 240, 255]); px(i, 3, 13, [240, 240, 240, 255]); px(i, 2, 13, [240, 240, 240, 255]); },
  item_bow: (i) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let n = 0; n < 12; n++) { const t = n / 11; px(i, Math.round(2 + t * 11 + Math.sin(t * Math.PI) * 3), Math.round(13 - t * 11 + Math.sin(t * Math.PI) * 3), [140, 95, 50, 255]); } for (let n = 0; n < 11; n++) px(i, 2 + n, 13 - n, [230, 230, 230, 255]); },
  item_bone: itemShape(['', '', '', '..........##', '.........###', '........##', '.......##', '......##', '.....##', '....##', '...##', '.###', '.##'], { '#': [240, 235, 220, 255] }),
  item_leather: blob(hex('#a0603a')), item_wheat_seeds: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let n = 0; n < 9; n++) px(i, 4 + (r() * 8) | 0, 5 + (r() * 7) | 0, [120, 200, 60, 255]); },
  item_wheat: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let n = 0; n < 12; n++) { px(i, 3 + n, 14 - n, [200, 170, 60, 255]); if (n > 5) { px(i, 4 + n, 14 - n, [230, 200, 80, 255]); px(i, 2 + n, 13 - n, [230, 200, 80, 255]); } } },
  item_bread: itemShape(['', '', '', '', '', '....######....', '..##########..', '.############.', '.##l##l##l###.', '.############.', '..##########..', '', '', '', '', ''], { '#': hex('#c08a3a'), l: hex('#f0c070') }),
  item_apple: itemShape(['', '.......d', '.......d', '....##.##', '..########', '.###l######', '.##l#######', '.##########', '.##########', '..########', '...######', '....#..#'], { '#': hex('#e02a2a'), l: [255, 200, 200, 255], d: [90, 60, 30, 255] }),
  item_golden_apple: itemShape(['', '.......d', '.......d', '....##.##', '..########', '.###l######', '.##l#######', '.##########', '.##########', '..########', '...######', '....#..#'], { '#': hex('#ffd030'), l: [255, 255, 220, 255], d: [90, 60, 30, 255] }),
  item_raw_meat: blob(hex('#e05a6a'), [255, 220, 220, 255]), item_cooked_meat: blob(hex('#8a4a2a'), [200, 140, 80, 255]),
  item_raw_chicken: blob(hex('#f0c0b0'), [255, 230, 220, 255]), item_cooked_chicken: blob(hex('#d08a40'), [240, 190, 110, 255]),
  item_bucket: itemShape(['', '', '', '..##########', '..#........#', '..##########', '..##########', '...########', '...########', '....######', '....######', '', ''], { '#': [190, 190, 200, 255] }),
  item_water_bucket: itemShape(['', '', '', '..##########', '..#wwwwwwww#', '..##########', '..##########', '...########', '...########', '....######', '....######'], { '#': [190, 190, 200, 255], w: [60, 120, 255, 255] }),
  item_lava_bucket: itemShape(['', '', '', '..##########', '..#wwwwwwww#', '..##########', '..##########', '...########', '...########', '....######', '....######'], { '#': [190, 190, 200, 255], w: [255, 120, 20, 255] }),
  item_book: itemShape(['', '', '...#########', '..#lllllllll#', '..#l#######l#', '..#l#######l#', '..#l#######l#', '..#l#######l#', '..#l#######l#', '..#lllllllll#', '...#########'], { '#': hex('#8a3a2a'), l: hex('#f0e8d0') }),
  item_paper: itemShape(['', '', '...########', '...#llllll#', '...#l####l#', '...#llllll#', '...#l####l#', '...#llllll#', '...########'], { '#': [230, 230, 220, 255], l: [250, 250, 245, 255] }),
  item_reed_stalk: (i, r) => painters.reeds(i, r),
  item_oak_door: (i, r) => { planks(C.oak)(i, r); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (x < 4 || x > 11) px(i, x, y, [0, 0, 0, 0]); },
  item_heart_of_dawn: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 6) px(i, x, y, shade(hex('#ffb040'), 1.4 - d * 0.1 + r() * 0.1)); } },
});
function crop(img, r, s) {
  for (let k = 0; k < img.length; k++) img[k] = 0;
  const h = 4 + s * 3.5;
  for (const x of [2, 5, 8, 11, 14]) for (let y = 15; y > 15 - h; y--) px(img, x, y, s === 3 ? (y < 15 - h + 4 ? [220, 190, 70, 255] : [180, 160, 60, 255]) : shade(hex('#5fcf3a'), 0.8 + r() * 0.3));
}
['pickaxe', 'axe', 'shovel', 'sword', 'hoe'].forEach(k => [[200, 150, 90], [130, 130, 140], [230, 230, 240], [95, 242, 255]].forEach((c, ti) => { painters[`tool_${k}_${ti}`] = tool(k, [...c, 255]); }));
[0, 1, 2, 3].forEach(s => [[220, 220, 230], [95, 242, 255]].forEach((c, ai) => { painters[`armor_${s}_${ai}`] = armor(s, [...c, 255]); }));
['white', 'red', 'orange', 'yellow', 'lime', 'cyan', 'blue', 'purple', 'black'].forEach((n, k) => {
  const col = ['#f4f4f4', '#d8303a', '#f8902a', '#ffe040', '#7ae04a', '#2ac0c8', '#3050e0', '#9a40d0', '#24242a'][k];
  painters[n + '_wool'] = (i, r) => { noisy(i, r, hex(col), 0.08); for (let y = 0; y < 16; y += 3) for (let x = (y % 2) * 2; x < 16; x += 4) px(i, x, y, shade(hex(col), 0.85)); };
});

// ---- v3 worldgen blocks and relics ----
function oreOn(baseName, col) {
  return (img, r) => {
    painters[baseName](img, r);
    for (let k = 0; k < 5; k++) {
      const cx = 2 + (r() * 12) | 0, cy = 2 + (r() * 12) | 0;
      for (let i = 0; i < 4; i++) { const x = cx + ((r() * 3) | 0) - 1, y = cy + ((r() * 3) | 0) - 1; px(img, x, y, shade(col, 0.8 + r() * 0.4)); px(img, x + 1, y, shade(col, 1.15)); }
    }
  };
}
function turfSide(top, h0 = 3) {
  return (i, r) => { painters.dirt(i, r); for (let x = 0; x < 16; x++) { const h = h0 + ((r() * 3) | 0); for (let y = 0; y < h; y++) px(i, x, y, shade(top, 0.85 + r() * 0.3)); } };
}
function cracked(baseFn, dark) {
  return (i, r) => {
    baseFn(i, r);
    for (let k = 0; k < 3; k++) { let x = (r() * 16) | 0, y = (r() * 16) | 0; for (let s = 0; s < 6; s++) { px(i, x, y, dark); x += r() < 0.5 ? 1 : 0; y += r() < 0.6 ? 1 : -1; } }
  };
}
function mossy(baseFn) { return (i, r) => { baseFn(i, r); for (let k = 0; k < 18; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; px(i, x, y, shade(hex('#4e9a36'), 0.8 + r() * 0.4)); if (r() < 0.5) px(i, x + 1, y, shade(hex('#3e8a2e'), 0.9)); } }; }
function pillar(col, edge) { return (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const e = x < 2 || x > 13; const groove = x === 5 || x === 10; px(i, x, y, shade(e ? edge : col, (groove ? 0.82 : 1) * (0.92 + r() * 0.12))); } for (let x = 0; x < 16; x++) { px(i, x, 0, shade(edge, 0.9)); px(i, x, 15, shade(edge, 0.8)); } }; }
function pillarTop(col, edge) { return (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); px(i, x, y, shade(d > 6 ? edge : col, (d | 0) % 3 === 0 ? 0.88 : 1 + r() * 0.06)); } }; }
function clayBand(col) { return (i, r) => { noisy(i, r, hex(col), 0.05); for (let x = 0; x < 16; x++) if (r() < 0.3) px(i, x, (r() * 16) | 0, shade(hex(col), 0.9)); }; }
function smallPlant(fn) { return (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; fn(i, r); }; }
const LUMEN = hex('#d8c99a'), LUMEN_M = hex('#8a7a58'), PALE = hex('#e6e0c0'), PALE_M = hex('#a8a080'), DUSK = hex('#3c3c48');

Object.assign(painters, {
  duskstone: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade(DUSK, 0.85 + r() * 0.25 - (y % 4 === 0 ? 0.08 : 0))); speckle(i, r, hex('#55556a'), 6, 1); },
  cobbled_duskstone: (i, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const cy = Math.floor(y / 4), edge = (x + (cy % 2) * 2) % 4 === 0 || y % 4 === 0;
      px(i, x, y, edge ? shade(DUSK, 0.55) : shade(DUSK, 0.95 + r() * 0.2));
    }
  },
  dusk_coal_ore: oreOn('duskstone', [20, 20, 24]), dusk_iron_ore: oreOn('duskstone', hex('#e0b08a')), dusk_gold_ore: oreOn('duskstone', hex('#ffd83a')),
  dusk_azurite_ore: oreOn('duskstone', hex('#2a6cff')), dusk_skycrystal_ore: oreOn('duskstone', hex('#5ff2ff')),
  red_sand: (i, r) => { noisy(i, r, hex('#c8743a'), 0.08); speckle(i, r, hex('#a85a2a'), 10, 1); },
  fired_clay: clayBand('#a46a48'), rust_clay: clayBand('#a84a2c'), cream_clay: clayBand('#dcc29a'), umber_clay: clayBand('#6a4a36'), rose_clay: clayBand('#c0766a'),
  mud: (i, r) => { noisy(i, r, hex('#4a3e36'), 0.1); speckle(i, r, hex('#3a2e28'), 10, 2); },
  moss_block: (i, r) => { noisy(i, r, hex('#4c8a2e'), 0.16); speckle(i, r, hex('#6aaa3a'), 10, 1); },
  mossy_stone_bricks: (i, r) => mossy(painters.stone_bricks)(i, r),
  cracked_stone_bricks: (i, r) => cracked(painters.stone_bricks, hex('#4a4e56'))(i, r),
  amberwood_log: logSide(hex('#7a6a5a'), hex('#544638')), amberwood_log_top: logTop(hex('#d0803a'), hex('#7a6a5a')),
  amberwood_planks: planks(hex('#c8703a')), amberwood_leaves: leaves(hex('#8aa83a')),
  duskwood_log: logSide(hex('#3e2c1e'), hex('#24180e')), duskwood_log_top: logTop(hex('#5a4028'), hex('#3e2c1e')),
  duskwood_planks: planks(hex('#4e3520')), duskwood_leaves: leaves(hex('#2a6a24')),
  canopy_log: logSide(hex('#5a4a2a'), hex('#3a4a20')), canopy_log_top: logTop(hex('#b08a50'), hex('#5a4a2a')),
  canopy_planks: planks(hex('#b07850')), canopy_leaves: leaves(hex('#2f9a26')),
  gloam_log: (i, r) => { logSide(hex('#2a3a4a'), hex('#1a2430'))(i, r); for (let k = 0; k < 6; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, hex('#6af0e0')); },
  gloam_log_top: logTop(hex('#3a5a6a'), hex('#2a3a4a')),
  gloam_leaves: (i, r) => { leaves(hex('#3aa8b8'))(i, r); for (let k = 0; k < 8; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, [190, 255, 240, 255]); },
  elder_log: logSide(hex('#5a4630'), hex('#3a6a2a')), elder_log_top: logTop(hex('#8a6a40'), hex('#5a4630')), elder_leaves: leaves(hex('#22702a')),
  veil_log: logSide(hex('#d8d0e8'), hex('#7a6a9a'), true), veil_log_top: logTop(hex('#c8b8e0'), hex('#d8d0e8')),
  veil_leaves: (i, r) => { leaves(hex('#a070d0'))(i, r); for (let k = 0; k < 5; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, hex('#f0c0ff')); },
  hanging_vines: smallPlant((i, r) => { for (const x0 of [2, 6, 9, 13]) { let x = x0; for (let y = 0; y < 16 - ((r() * 6) | 0); y++) { px(i, x, y, shade(hex('#3a8a2a'), 0.75 + r() * 0.4)); if (r() < 0.2) x += r() < 0.5 ? 1 : -1; if (r() < 0.25) px(i, x + 1, y, hex('#4ea83a')); } } }),
  leaf_litter: (i, r) => { noisy(i, r, hex('#6a5030'), 0.12); for (let k = 0; k < 22; k++) { const c = [hex('#a8682a'), hex('#c89038'), hex('#7a8a30'), hex('#8a4a20')][(r() * 4) | 0]; const x = (r() * 15) | 0, y = (r() * 15) | 0; px(i, x, y, c); px(i, x + 1, y, shade(c, 0.85)); } },
  leaf_litter_side: turfSide(hex('#8a6030'), 2),
  withered_shrub: smallPlant((i, r) => { const c = hex('#8a6a3a'); for (let y = 8; y < 16; y++) px(i, 7, y, c); for (let k = 0; k < 4; k++) { let x = 7, y = 9 + k; const dx = k % 2 ? 1 : -1; for (let s = 0; s < 4 + (r() * 3 | 0); s++) { x += dx; y -= r() < 0.6 ? 1 : 0; px(i, x, y, shade(c, 0.85 + r() * 0.3)); } } }),
  wood_fern: smallPlant((i, r) => { const c = hex('#3f9a3a'); for (const [x0, dx] of [[7, -1], [8, 1], [7, 0]]) { let x = x0; for (let y = 15; y > 3; y--) { px(i, x, y, shade(c, 0.8 + r() * 0.3)); if (y % 2) { px(i, x - 1, y, shade(c, 0.9)); px(i, x + 1, y, shade(c, 0.9)); } if (y % 3 === 0) x += dx; } } }),
  bluebell: plant(hex('#3f9a2a'), hex('#4a6aff'), 'flower'), meadow_daisy: plant(hex('#3f9a2a'), hex('#f4f4f0'), 'flower'),
  pond_lily: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); const notch = x > 7 && Math.abs(y - 7.5) < 1.2; px(i, x, y, d < 7.5 && !notch ? shade(hex('#2f8a2a'), 0.85 + r() * 0.25) : [0, 0, 0, 0]); } },
  packed_ice: (i, r) => { noisy(i, r, hex('#9ec4f8'), 0.05); for (let k = 0; k < 5; k++) { const x = (r() * 12) | 0, y = (r() * 12) | 0; for (let d = 0; d < 4; d++) px(i, x + d, y + (d >> 1), [220, 236, 255, 255]); } },
  trodden_path: (i, r) => { noisy(i, r, hex('#94724a'), 0.12); speckle(i, r, hex('#7a5a38'), 8, 1); speckle(i, r, hex('#a8a098'), 4, 1); },
  trodden_path_side: turfSide(hex('#94724a'), 2),
  old_lantern: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 4; y < 16; y++) for (let x = 4; x < 12; x++) { const e = x === 4 || x === 11 || y === 4 || y === 15; px(i, x, y, e ? [60, 56, 52, 255] : shade(hex('#ffc860'), 0.9 + r() * 0.2)); } px(i, 7, 3, [60, 56, 52, 255]); px(i, 8, 3, [60, 56, 52, 255]); },
  dusk_bell: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 2; y < 14; y++) { const w = 2 + ((y - 2) * 0.45) | 0; for (let x = 8 - w; x < 8 + w; x++) px(i, x, y, shade(hex('#7a6a4a'), 0.8 + r() * 0.3 + (x < 8 - w + 2 ? 0.25 : 0))); } for (let x = 3; x < 13; x++) px(i, x, 14, hex('#4a4030')); },
  reading_stand: (i, r) => { planks(C.oak)(i, r); for (let y = 0; y < 16; y++) { px(i, 4, y, shade(C.oak, 0.6)); px(i, 11, y, shade(C.oak, 0.6)); } },
  reading_stand_top: (i, r) => { planks(C.oak)(i, r); for (let y = 3; y < 13; y++) for (let x = 2; x < 14; x++) px(i, x, y, x === 7 || x === 8 ? hex('#6a3a2a') : shade(hex('#e8dcc0'), 0.92 + r() * 0.08)); for (let y = 5; y < 12; y += 2) for (let x = 3; x < 13; x++) if (x !== 7 && x !== 8 && r() > 0.4) px(i, x, y, hex('#8a7a6a')); },
  vault_seal: (i, r) => { noisy(i, r, hex('#2a2836'), 0.1); for (let k = 0; k < 16; k++) { px(i, k, k, hex('#7a5ac0')); px(i, 15 - k, k, hex('#7a5ac0')); } for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) if (Math.hypot(x - 7.5, y - 7.5) < 2.8) px(i, x, y, shade(hex('#b090ff'), 0.85 + r() * 0.3)); },
  lumen_bricks: bricks(LUMEN, LUMEN_M), cracked_lumen_bricks: (i, r) => cracked(bricks(LUMEN, LUMEN_M), shade(LUMEN_M, 0.7))(i, r),
  mossy_lumen_bricks: (i, r) => mossy(bricks(LUMEN, LUMEN_M))(i, r),
  lumen_pillar: pillar(LUMEN, LUMEN_M), lumen_pillar_top: pillarTop(LUMEN, LUMEN_M),
  cracked_ember_bricks: (i, r) => cracked(bricks(hex('#4a1820'), hex('#200a10')), hex('#ff6a20'))(i, r),
  ember_lantern: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const e = x < 2 || x > 13 || y < 2 || y > 13; px(i, x, y, e ? hex('#3a1418') : shade(hex('#ff8a30'), 0.85 + r() * 0.3)); } },
  pale_bricks: bricks(PALE, PALE_M), cracked_pale_bricks: (i, r) => cracked(bricks(PALE, PALE_M), shade(PALE_M, 0.7))(i, r),
  pale_pillar: pillar(PALE, PALE_M), pale_pillar_top: pillarTop(PALE, PALE_M),
  thatch: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade(hex('#c8a24a'), (y % 4 === 3 ? 0.7 : 0.88) + r() * 0.22)); for (let k = 0; k < 14; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, hex('#e8c870')); },
  mud_bricks: bricks(hex('#9a6a4a'), hex('#c8a88a'), 8, 4),
  carved_sandstone: (i, r) => { painters.sandstone(i, r); for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) if (x === 4 || x === 11 || y === 4 || y === 11 || (x === 7 || x === 8) && (y === 7 || y === 8)) px(i, x, y, shade(hex('#c8a868'), 0.9)); },
  straw_bale: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade(hex('#d8b448'), 0.85 + r() * 0.25)); for (let x = 0; x < 16; x++) { px(i, x, 4, hex('#8a5a2a')); px(i, x, 11, hex('#8a5a2a')); } },
  straw_bale_top: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade(hex('#d8b448'), 0.8 + r() * 0.3 - (Math.hypot(x - 7.5, y - 7.5) | 0) % 3 * 0.05)); },
  dusk_tiles: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const m = x % 8 === 7 || y % 8 === 7; px(i, x, y, m ? shade(DUSK, 0.5) : shade(DUSK, 1.05 + r() * 0.12)); } px(i, 3, 3, hex('#7a5ac0')); px(i, 11, 11, hex('#7a5ac0')); },
  cap_block: (i, r) => { noisy(i, r, hex('#c83a3a'), 0.08); for (let k = 0; k < 6; k++) { const x = (r() * 13) | 0, y = (r() * 13) | 0; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) px(i, x + a, y + b, [245, 240, 230, 255]); } },
  cap_stem: (i, r) => { noisy(i, r, hex('#e8e0cc'), 0.05); for (let y = 0; y < 16; y += 3) for (let x = 0; x < 16; x++) if (r() < 0.3) px(i, x, y, hex('#c8c0a8')); },
  spore_turf: (i, r) => { noisy(i, r, hex('#8a6a8a'), 0.15); speckle(i, r, hex('#c0a0c8'), 8, 1); speckle(i, r, hex('#5a4a5a'), 6, 1); },
  spore_turf_side: turfSide(hex('#8a6a8a')),
  glowmoss_block: (i, r) => { noisy(i, r, hex('#2a6a68'), 0.18); for (let k = 0; k < 14; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, [140, 255, 230, 255]); },
  violet_turf: (i, r) => { noisy(i, r, hex('#8a5aa8'), 0.16); speckle(i, r, hex('#c890e0'), 8, 1); },
  violet_turf_side: turfSide(hex('#8a5aa8')),
  deep_moss: (i, r) => { noisy(i, r, hex('#2e5a24'), 0.2); speckle(i, r, hex('#4a8a34'), 10, 1); speckle(i, r, hex('#1e3a18'), 6, 1); },
  deep_moss_side: turfSide(hex('#2e5a24'), 4),
  glowcap: plant(hex('#4a8a8a'), hex('#6af0e0'), 'mushroom'),
  item_keeper_token: itemShape(['', '', '.....######', '....#llllll#', '...#ll#hh#ll#', '...#l#h..h#l#', '...#l#h..h#l#', '...#ll#hh#ll#', '....#llllll#', '.....######'], { '#': hex('#8a7a4a'), l: hex('#c8b070'), h: hex('#5ff2ff') }),
  item_old_coin: itemShape(['', '', '', '', '.....#####', '....#lllll#', '...#ll###ll#', '...#l#####l#', '...#ll###ll#', '....#lllll#', '.....#####'], { '#': hex('#9a7a3a'), l: hex('#d8b858') }),
  item_lens_shard: itemShape(['', '', '........##', '.......#ll#', '......#llh#', '.....#llll#', '....#llll#', '...#lll#', '..#ll#', '..##'], { '#': hex('#c8b070'), l: [180, 240, 255, 255], h: [255, 255, 255, 255] }),
  item_ember_sigil: itemShape(['', '', '......##', '.....#ll#', '....#lhhl#', '...#lh##hl#', '...#lh##hl#', '....#lhhl#', '.....#ll#', '......##'], { '#': hex('#4a1820'), l: hex('#c84a20'), h: hex('#ffc040') }),
  item_faded_letter: itemShape(['', '', '..##########', '..#llllllll#', '..#l##.#l#l#', '..#llllllll#', '..#l#.##l.l#', '..#llllllll#', '..##########'], { '#': hex('#b8a888'), l: hex('#e8dcc0') }),
  item_tarnished_key: itemShape(['', '', '', '..###', '.#l.l#', '.#...#########', '.#l.l#.#.#..#', '..###..#.#', '', ''], { '#': hex('#7a6a4a'), l: hex('#a8946a') }),
});

// ---- v3 structure blocks ----
const TIDE = hex('#4aa89a'), ASH = hex('#2e2a30');
Object.assign(painters, {
  spawner_cage: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const bar = x % 4 === 0 || y % 4 === 0 || x === 15 || y === 15; px(i, x, y, bar ? shade(hex('#3a3a48'), 0.8 + r() * 0.4) : [40, 10, 60, 90]); } px(i, 7, 7, hex('#c060ff')); px(i, 8, 8, hex('#c060ff')); },
  mine_track: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (const y of [1, 5, 9, 13]) for (let x = 1; x < 15; x++) { px(i, x, y, shade(hex('#7a5232'), 0.85 + r() * 0.2)); px(i, x, y + 1, shade(hex('#5a3a22'), 0.9)); } for (let y = 0; y < 16; y++) { px(i, 3, y, hex('#9a9aa8')); px(i, 12, y, hex('#9a9aa8')); } },
  silk_web: (i) => { for (let k = 0; k < i.length; k++) i[k] = 0; const c = [235, 235, 240, 220]; for (let k = 0; k < 16; k++) { px(i, k, k, c); px(i, 15 - k, k, c); px(i, 7, k, c); px(i, k, 8, c); } for (const rr of [3, 6]) for (let a = 0; a < 24; a++) px(i, Math.round(7.5 + Math.cos(a / 24 * 6.283) * rr), Math.round(7.5 + Math.sin(a / 24 * 6.283) * rr), c); },
  tidestone: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const t = Math.sin(x * 0.7 + y * 0.4) * 0.5 + 0.5; px(i, x, y, shade(mix(TIDE, hex('#2a6a7a'), t), 0.9 + r() * 0.15)); } },
  tidestone_bricks: bricks(hex('#5ab8a8'), hex('#2a6a6a'), 8, 8),
  dark_tidestone: (i, r) => { noisy(i, r, hex('#1e3e40'), 0.12); for (let k = 0; k < 16; k++) { px(i, k, 0, hex('#14282a')); px(i, 0, k, hex('#14282a')); } },
  tide_lantern: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); px(i, x, y, d > 6 ? hex('#3a8a8a') : shade(hex('#d8fff4'), 0.9 + r() * 0.1 - (((x + y) & 3) === 0 ? 0.15 : 0))); } },
  ashen_bricks: bricks(ASH, hex('#161418'), 8, 4), cracked_ashen_bricks: (i, r) => cracked(bricks(ASH, hex('#161418'), 8, 4), hex('#0a080c'))(i, r),
  gilded_ashen_bricks: (i, r) => { bricks(ASH, hex('#161418'), 8, 4)(i, r); for (let k = 0; k < 10; k++) { const x = (r() * 15) | 0, y = (r() * 15) | 0; px(i, x, y, hex('#ffd030')); px(i, x + 1, y, hex('#e8a820')); } },
  hush_vein: (i, r) => { noisy(i, r, hex('#0e1a24'), 0.2); for (let k = 0; k < 4; k++) { let x = (r() * 16) | 0, y = (r() * 16) | 0; for (let s = 0; s < 8; s++) { px(i, x, y, shade(hex('#30d8e8'), 0.7 + r() * 0.5)); x += ((r() * 3) | 0) - 1; y += ((r() * 3) | 0) - 1; } } },
  hush_bloom: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 8; y < 16; y++) px(i, 7, y, hex('#1a3a4a')); for (let y = 2; y < 9; y++) for (let x = 3; x < 13; x++) if ((x - 7.5) ** 2 / 20 + (y - 5.5) ** 2 / 9 < 1) px(i, x, y, shade(hex('#40e0f0'), 0.6 + r() * 0.5)); },
  duskstone_bricks: bricks(hex('#40404c'), hex('#22222a'), 8, 8), polished_duskstone: (i, r) => { noisy(i, r, hex('#4a4a58'), 0.04); for (let k = 0; k < 16; k++) { px(i, k, 0, hex('#5a5a6a')); px(i, k, 15, hex('#30303a')); } },
  painted_tile: (i, r) => { noisy(i, r, hex('#b86a40'), 0.06); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.abs(x - 7.5) + Math.abs(y - 7.5); if ((d | 0) % 4 === 0) px(i, x, y, hex('#3a2418')); if (d < 2) px(i, x, y, hex('#e8c890')); } },
  painted_urn: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 2; y < 16; y++) { const w = y < 4 ? 3 : y < 13 ? 5 - Math.abs(y - 8) * 0.3 : 3; for (let x = Math.round(8 - w); x < Math.round(8 + w); x++) px(i, x, y, (y === 7 || y === 10) ? hex('#3a2418') : shade(hex('#b86a40'), 0.85 + r() * 0.2)); } },
  rift_frame_side: (i, r) => { noisy(i, r, hex('#2a4a48'), 0.1); for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) px(i, x, y, shade(hex('#5ff2c0'), 0.6 + r() * 0.2)); },
  rift_frame_top: (i, r) => { noisy(i, r, hex('#2a4a48'), 0.1); for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) px(i, x, y, hex('#14201f')); },
  rift_frame_eyed_top: (i, r) => { painters.rift_frame_top(i, r); for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) if (Math.hypot(x - 7.5, y - 7.5) < 3) px(i, x, y, shade(hex('#2fd0a0'), 0.9 + r() * 0.3)); px(i, 7, 7, [10, 30, 30, 255]); },
  canvas: (i, r) => { noisy(i, r, hex('#d8ccb0'), 0.06); for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x++) px(i, x, y, hex('#b8a888')); },
  stone_lever: (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 0; y < 12; y++) px(i, 7 + (y < 4 ? 1 : 0), y, hex('#7a5232')); for (let y = 11; y < 16; y++) for (let x = 4; x < 12; x++) px(i, x, y, shade(C.stone, 0.85 + r() * 0.2)); },
  item_potsherd: itemShape(['', '', '', '....#####', '...#lllll#', '..#ll#l#ll#', '..#l#l#l#l#', '..#ll###ll#', '...#lllll#', '....#####'], { '#': hex('#6a3a20'), l: hex('#c87a48') }),
  item_tide_scale: gem(hex('#4ad8c0')),
  item_drift_wings: itemShape(['', '.##........##.', '#ll#......#ll#', '#lll#....#lll#', '#llll#..#llll#', '.#llll##llll#.', '..#lll##lll#', '...#ll##ll#', '....#l##l#', '.....####'], { '#': hex('#6a4a8a'), l: hex('#d8c0f0') }),
  item_hush_echo: blob(hex('#20a8c0'), [10, 30, 40, 255]),
});

export function addPainter(name, fn) { painters[name] = fn; }

// Paints every registered texture name into the atlas canvas; returns the canvas.
export function buildAtlas(canvas) {
  const rows = Math.ceil(TEX.names.length / COLS) || 1;
  canvas = canvas || document.createElement('canvas');
  canvas.width = COLS * TILE; canvas.height = Math.max(rows, 32) * TILE;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const id = ctx.createImageData(16, 16);
  TEX.names.forEach((n, k) => {
    const img = id.data;
    img.fill(255);
    const r = mulberry(seedFromString(n));
    const p = painters[n];
    if (p) p(img, r);
    else noisy(img, r, [(seedFromString(n) & 255), (seedFromString(n) >> 8) & 255, (seedFromString(n) >> 16) & 255, 255], 0.2);
    ctx.putImageData(id, (k % COLS) * TILE, Math.floor(k / COLS) * TILE);
  });
  return canvas;
}
export function tileUV(t) {
  return [(t % COLS) / COLS, Math.floor(t / COLS)];
}
