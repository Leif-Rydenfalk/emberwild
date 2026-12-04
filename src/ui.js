// Pixel UI: HUD, inventory/crafting/chest/kiln/arcane screens, title/pause/settings/death, chat, lore books.
import { markOf, drawMark, propName, normalizeGive } from './itemprops.js';
import { ITEMS, BLOCKS, BY_NAME as B, TIERS, TEX } from './blocks.js';
import { TILE, COLS, ICON_STYLED } from './textures.js';
import { matchRecipe, SMELT, FUEL, RECIPES, craftResult, consumeGrid, smeltSource } from './recipes.js';
import { statDef } from './materials.js';
import { ADV, BY_ID } from './advancements.js';
import { BY_NAME } from './blocks.js';
import { ENCHANTS, ENCH_BY_KEY, rollEnchants, enchantName, anvilCombine, grind, countBookshelves, migrateStack, applyOffer, nextSeed, enchantability, sigil, roman, playerGrowth, growField, luckField, canTable } from './enchant.js';
import { price, takeAmount } from './trades.js';
import { STAGE_LABELS, canUseCredit, recordDebt, repayDebt, debtOf, creditLimit, activeCommission, commissionBlueprint, placeCommission, collectCommission } from './villagers/respect.js';
import { stampBought } from './magic/identity.js';   // bought gear: the villager's own make, one of a kind per sale
import { EFFECTS } from './effects.js';
import { RULES } from './rules.js';
import { SERVICES } from './registry.js';   // SERVICES.playerPreview: the inventory's player model (src/mobs/art/preview.js)
import { stationTitle } from './works/ui.js';   // a station's name, meter and next block (powered builds)
import { auraTip, imbue, enchantFieldAt, bookOffersAt } from './magic/aura.js';
import { CATEGORIES as BOOK_KINDS, QUALITY_GLYPH, RARITY_GLYPH, readBook } from './magic/books.js';
import { canMerge, mixInto, tailCopy } from './magic/essence.js';
import { freshTip } from './magic/freshness.js';   // similar things bundle; each item keeps its essence (units)
import { PILE_PAGE, tidyPile, pileEmpty } from './pile.js';
import { itemRarity, itemQuality, qualitySummary, QUALITY_NAMES, RARITY_NAMES5 } from './stacking.js';
import { itemLines } from './tiplines.js';
import * as MW from './magic/wire.js';   // magic/lore wiring: rune-weave, deep trade price, abilities screen
import { GRAPHICS_PRESETS, GRAPHICS_ORDER } from './settings_baseline.js';
import { effectRows, barTints } from './effectsview.js';
import { areaStats } from './areastats.js';
import * as Profile from './profile.js';   // "Who are you?" and the shared worlds on the title
import { openReader } from './reader.js';   // notes, scrolls, letters, books: measured pages (loreScreen)
import { menuNav } from './menukit.js';   // keyboard / gamepad between a menu's buttons (no look of its own)
import { spineSpec, spineIcon, openShelf } from './shelfui.js';
import { startSway, liquidColor } from './invsway.js';
import { backupRows, restoreAt, restoreWhenReady } from './backups.js';
import { enchantPower, tableLore, shelfFromBooks, isPlainShelf } from './shelves.js';
import { craftEntries, smeltEntries, potEntries, bookList, haveOf, CATS, newlyUnlocked, entryKey } from './recipebook.js';
import { UI_SCREENS } from './registry.js';
import { ING_SLOTS as POT_ING_SLOTS } from './kitchen/pot.js';
// tooltip lines -> compact coloured rows
const renderLines = (lines, tint) => (lines || []).map(l => `<div class="tl${l.dim ? ' dim' : ''}${l.cls ? ' ' + l.cls : ''}" style="color:${l.color || tint || 'inherit'}">${esc(l.text)}</div>`).join('');
import { isBasket, isCrate, roomIn, sortBasket, foodWarmth, counted, FAMILY_CONTAINER, freeContainer } from './stacking.js';
import { isFolio, leafCount, isBookStack, containerFor, bookMeta, sortBooks, CAT_COLOR, RARITY_COLOR, CAPACITY } from './stacking.js';
import { familyOf as famOf, bundleFamily as bunFam, bundleAccepts, splitMixed, FAMILY_GLYPH, dishJoins, joinDish, splitDish, isDish } from './stacking.js';

const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
const $ = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function sprite(rows, pal, scale = 1) {
  const c = document.createElement('canvas'); c.width = rows[0].length; c.height = rows.length;
  const g = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (pal[ch]) { g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1); } }));
  return c.toDataURL();
}
// the HUD meters (Leif 2026-11-28: "classic meters as stylised pixel icons, no numbers"): 9x9 pixel art with a dark
// outline, a lit top-left face (h), a shaded bottom-right face (s); half = the right half dimmed (e)
const HEART = ['.##...##.', '#ha##haa#', '#haaaaaa#', '#aaaaaas#', '.#aaaass#', '..#aass#.', '...#as#..', '....#....', '.........'];
const half = (rows) => rows.map(r => r.slice(0, 5) + r.slice(5).replace(/[ahs]/g, 'e'));
const FOOD = ['....###..', '...#hbb#.', '..#hbbbs#', '..#bbbbs#', '..#bbss#.', '...#ss#..', '..#w##...', '.#w#.....', '.##......'];
const SHIRT = ['##.....##', '#h##.##a#', '#haa#aas#', '#haaaaas#', '.#aaaass#', '.#aaaass#', '.#aasss#.', '..#####..', '.........'];
const heartPal = (a, h, s, o) => ({ '#': o, a, h, s, e: '#2a0c14' });
const ICONS = {
  heart: sprite(HEART, heartPal('#e8203a', '#ff8a9a', '#a0101e', '#2a0608')), heartHalf: sprite(half(HEART), heartPal('#e8203a', '#ff8a9a', '#a0101e', '#2a0608')),
  heartEmpty: sprite(HEART, { '#': '#1a0406', a: '#2e0c12', h: '#3a1218', s: '#20080c' }),
  // hearts by state (classic: green while poisoned, black while withering) and green food while hungry
  heartPoison: sprite(HEART, heartPal('#6ab02a', '#b0e860', '#3a7014', '#0c2008')), heartPoisonHalf: sprite(half(HEART), heartPal('#6ab02a', '#b0e860', '#3a7014', '#0c2008')),
  heartWither: sprite(HEART, heartPal('#2a2a2e', '#4a4a52', '#141416', '#000')), heartWitherHalf: sprite(half(HEART), heartPal('#2a2a2e', '#4a4a52', '#141416', '#000')),
  food: sprite(FOOD, { '#': '#2a1000', b: '#c8702a', h: '#f0a858', s: '#8a4414', w: '#f0e8d0' }),
  foodHalf: sprite(FOOD.map(r => r.slice(0, 5) + r.slice(5).replace(/[bhs]/g, 'e')), { '#': '#2a1000', b: '#c8702a', h: '#f0a858', s: '#8a4414', e: '#3a2010', w: '#f0e8d0' }),
  foodHunger: sprite(FOOD, { '#': '#102a00', b: '#7aa02a', h: '#b0d060', s: '#4a6a14', w: '#d0e0a0' }),
  foodHungerHalf: sprite(FOOD.map(r => r.slice(0, 5) + r.slice(5).replace(/[bhs]/g, 'e')), { '#': '#102a00', b: '#7aa02a', h: '#b0d060', s: '#4a6a14', e: '#2a3010', w: '#d0e0a0' }),
  foodEmpty: sprite(FOOD, { '#': '#1a0a00', b: '#2e1a0c', h: '#3a2410', s: '#20100a', w: '#2e1a0c' }),
  armor: sprite(SHIRT, { '#': '#141418', a: '#c8ccd8', h: '#f4f6ff', s: '#7a7e90' }),
  armorHalf: sprite(SHIRT.map(r => r.slice(0, 5) + r.slice(5).replace(/[ahs]/g, 'e')), { '#': '#141418', a: '#c8ccd8', h: '#f4f6ff', s: '#7a7e90', e: '#2a2a32' }),
  armorEmpty: sprite(SHIRT, { '#': '#2a2a32', a: '#000', h: '#000', s: '#000' }),
  bubble: sprite(['.#####.', '#ha...#', '#a....#', '#.....#', '#.....#', '#....s#', '.#####.'], { '#': '#2a60ff', a: '#cfe8ff', h: '#fff', s: '#1a3aa0' }),
  bubblePop: sprite(['#..#..#', '.......', '#.....#', '.......', '#.....#', '.......', '#..#..#'], { '#': '#9ac8ff' }),
  // menu glyphs drawn as pixels (font glyphs like U+26F6 are missing on many systems and showed as boxes)
  full: sprite(['###.###', '#.....#', '#.....#', '.......', '#.....#', '#.....#', '###.###'], { '#': '#f2ecdf' }),
  keys: sprite(['#########', '#.#.#.#.#', '#########', '#.#.#.#.#', '#########', '#..###..#', '#########'], { '#': '#f2ecdf' }),
  again: sprite(['#......', '###....', '#####..', '#######', '#####..', '###....', '#......'], { '#': '#f2ecdf' }),   // go on
  home: sprite(['...#...', '..###..', '.#####.', '#######', '.#...#.', '.#.#.#.', '.#.#.#.'], { '#': '#f2ecdf' }),
  keep: sprite(['.#####.', '#.....#', '#######', '#..#..#', '#.###.#', '#.....#', '#######'], { '#': '#ffb347' }),   // a kept chest
  skull: sprite(['.#####.', '#######', '#..#..#', '#..#..#', '#######', '.##.##.', '.#.#.#.'], { '#': '#f2ecdf' }),
  sort: sprite(['#......', '###....', '.......', '#####..', '.......', '#######', '.......'], { '#': '#f2ecdf' }),
  undo: sprite(['..#....', '.##....', '#######', '.##...#', '..#...#', '......#', '..#####'], { '#': '#ffb347' }),
  bin: sprite(['..###..', '#######', '.#####.', '.#.#.#.', '.#.#.#.', '.#.#.#.', '.#####.'], { '#': '#ff5a5a' }),
};
// colour-blind aids: a shape for every dye colour, so wool, dye, glass and carpet read without hue
const COLOR_SHAPES = [['light_gray', '░'], ['light_blue', '◇'], ['white', '○'], ['orange', '◐'], ['magenta', '✿'], ['yellow', '☀'], ['lime', '♣'], ['pink', '♥'],
  ['gray', '▒'], ['cyan', '≈'], ['purple', '♦'], ['blue', '▼'], ['brown', '■'], ['green', '♠'], ['red', '▲'], ['black', '●']];
export const colorShape = (name) => { for (const [c, g] of COLOR_SHAPES) if (name === c || name.startsWith(c + '_')) return g; return null; };
// durability colour: classic green -> red, or (deutan/protan palette) blue -> orange, which both read apart
export const durColor = (f, pal) => (pal && pal !== 'off' ? `hsl(${30 + f * 180},90%,55%)` : `hsl(${f * 120},90%,50%)`);
// dye colours (the importer's HEX16), the base of a dyed bundle's sack
const DYE_HEX = { white: '#e9ecec', light_gray: '#8e8e86', gray: '#3e4447', black: '#141519', brown: '#724728', red: '#a12722', orange: '#f07613', yellow: '#f8c527',
  lime: '#70b919', green: '#546d1b', cyan: '#158991', light_blue: '#3aafd9', blue: '#35399d', purple: '#792aac', magenta: '#bd44b3', pink: '#ed8dac' };
// a bundle's family as one glyph on the sack
// icon post-process (Leif: "the UI and icons need to look and feel more vibrant"): saturation and contrast up, a
// soft light from the top, and a 1px outline in a darkened shade of the edge pixel, so every icon reads on any
// background. Pure pixel math on the 32x32 icon (done once per icon, cached); strength 0 leaves the art untouched.
export function vividPixels(px, W, H, strength = 1, outline = true) {
  if (!(strength > 0)) return px;
  const sat = 1 + 0.28 * strength, con = 1 + 0.12 * strength, src = new Uint8ClampedArray(px);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4; if (src[i + 3] < 8) continue;
    let r = src[i], gg = src[i + 1], b = src[i + 2];
    const l = 0.299 * r + 0.587 * gg + 0.114 * b;
    r = l + (r - l) * sat; gg = l + (gg - l) * sat; b = l + (b - l) * sat;                 // saturation
    r = (r - 128) * con + 128; gg = (gg - 128) * con + 128; b = (b - 128) * con + 128;      // contrast
    const top = 1 + 0.1 * strength * Math.max(0, 1 - y / (H * 0.45));                     // light from above
    px[i] = r * top; px[i + 1] = gg * top; px[i + 2] = b * top;
  }
  if (!outline) return px;   // the atlas already outlined this icon (textures.js ICON_STYLED): no second ring
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {   // the outline: empty pixels next to the art
    const i = (y * W + x) * 4; if (src[i + 3] >= 8) continue;
    let best = -1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = (ny * W + nx) * 4; if (src[j + 3] >= 128) { best = j; break; } }
    if (best < 0) continue;
    px[i] = src[best] * 0.22; px[i + 1] = src[best + 1] * 0.22; px[i + 2] = src[best + 2] * 0.22; px[i + 3] = Math.round(210 * Math.min(1, strength));
  }
  return px;
}
function vividIcon(g, size, strength, outline = true) {
  if (!(strength > 0) || !g.getImageData) return;
  try { const img = g.getImageData(0, 0, size, size); if (!img?.data) return; vividPixels(img.data, size, size, strength, outline); g.putImageData(img, 0, 0); } catch {}
}
const glyph = (k) => `<img class="glyph" src="${ICONS[k]}" alt="">`;
const hash = (n) => { let h = (n | 0) * 2654435761 >>> 0; h ^= h >>> 15; return (h * 2246822519 >>> 0) % 1000; };
// what kind of life a thing shows in a slot (style.css): eyes blink, sun dials and compasses turn, flasks bubble,
// soul-touched things smoke, lights pulse
const ANIMS = ['a-eye', 'a-spin', 'a-bubble', 'a-smoke', 'a-glow'];
function slotAnim(st) {
  const d = ITEMS[st.id]; if (!d) return '';
  const n = String(d.name || '');
  if (/eye|pearl/.test(n)) return 'a-eye';
  if (/compass|dial|clock|chart/.test(n)) return 'a-spin';
  if (d.potion !== undefined || /potion|flask|elixir|brew|splash|lingering/.test(n)) return 'a-bubble';
  if (/soul|wither|skull|void|wail|rift|cursed|evil|hollow|dread|totem/.test(n)) return 'a-smoke';
  if ((d.light | 0) >= 8 || /torch|lantern|glow|ember_core|glimmer|lamp|candle|star|beacon/.test(n)) return 'a-glow';
  return '';
}
// the UI frames (Leif 2026-11-28: "a lot more stylised and medieval"): crisp pixel-art 9-slices painted once and handed to
// style.css as CSS variables (--f-stone carved stone with iron studs, --f-wood planks with brass nails, --f-parch aged
// parchment, --f-slot an iron-bound recess, --f-gold a gilt frame); 15x15 each, 5px slices, a flat centre that stretches
function frame(pal, rule) {
  const rows = [];
  for (let y = 0; y < 15; y++) { let r = ''; for (let x = 0; x < 15; x++) r += rule(x, y, Math.min(x, y, 14 - x, 14 - y)); rows.push(r); }
  return sprite(rows, pal);
}
const FRAMES = {
  stone: frame({ o: '#0b0910', h: '#9a95ac', d: '#2a2733', m: '#5a5668', l: '#75708a', g: '#1c1a24', i: '#d8dce8', r: '#33303f', c: '#2f2b3a' }, (x, y, e) => {
    const stud = [[2, 2], [12, 2], [2, 12], [12, 12]].find(([sx, sy]) => Math.abs(x - sx) <= 1 && Math.abs(y - sy) <= 1);
    if (stud) return (x === stud[0] && y === stud[1]) || x < stud[0] || y < stud[1] ? 'i' : 'r';   // an iron stud, lit top-left
    if (e === 0) return 'o';
    if (e === 1) return x <= y && x < 14 - y || y < x && y < 14 - x ? (y === 1 || x === 1 ? 'h' : 'd') : 'd';
    if (e === 4) return y === 4 || x === 4 ? 'g' : 'l';
    if (e >= 5) return 'c';
    const along = (y <= 3 || y >= 11) ? x : y;   // masonry: alternating stones along each edge
    return (along % 6 === 0) ? 'd' : (along % 6 < 3) === (e === 2) ? 'm' : 'l';
  }),
  wood: frame({ o: '#1a0e06', h: '#c89a5e', d: '#4a2c14', m: '#8a5a2c', l: '#a8703a', g: '#5a3818', n: '#e0b050', s: '#7a4a10', c: '#7a4c22' }, (x, y, e) => {
    if ([[2, 2], [12, 2], [2, 12], [12, 12]].some(([sx, sy]) => x === sx && y === sy)) return 'n';
    if ([[3, 3], [13, 3], [3, 13], [13, 13]].some(([sx, sy]) => x === sx && y === sy)) return 's';
    if (e === 0) return 'o';
    if (e === 1) return (y === 1 || x === 1) && !(x === 1 && y > 12) && !(y === 1 && x > 12) ? 'h' : 'd';
    if (e === 4) return 'g';
    if (e >= 5) return 'c';
    const along = (y <= 3 || y >= 11) ? x : y;
    return along % 5 === 2 ? 'm' : 'l';
  }),
  parch: frame({ o: '#3a2410', d: '#a88a58', m: '#e8dcc0', l: '#f4ecd8', s: '#d0bc90', c: '#ecdfc4' }, (x, y, e) => {
    if (e === 0) return (x + y) % 7 === 0 ? 'd' : 'o';
    if (e === 1) return 'd';
    if (e >= 5) return 'c';
    return (x * 3 + y * 5) % 11 === 0 ? 's' : e === 2 ? 'm' : 'l';
  }),
  slot: frame({ o: '#000', d: '#07060a', l: '#4a4460', m: '#2a2636', i: '#5a5668', c: '#17141f' }, (x, y, e) => {
    if (e === 0) return 'o';
    if (e === 1) return (y === 1 || x === 1) ? 'd' : 'l';
    if (e === 2) return (y === 2 || x === 2) ? 'm' : 'i';
    if (e >= 5) return 'c';
    return 'c';
  }),
  gold: frame({ o: '#2a1a04', h: '#fff0a0', d: '#8a5a1a', m: '#e8b850', l: '#ffd870', c: '#00000000' }, (x, y, e) => {
    if (e === 0) return 'o';
    if (e === 1) return (y === 1 || x === 1) ? 'h' : 'd';
    if (e === 2) return (x + y) % 4 === 0 ? 'l' : 'm';
    if (e === 3) return 'd';
    return 'c';
  }),
};
const installFrames = () => { const st = globalThis.document?.documentElement?.style; if (!st?.setProperty) return; for (const k in FRAMES) st.setProperty('--f-' + k, `url("${FRAMES[k]}")`); };
// a fake empty-handed output marker: slots whose array is a preview (anvil, grindstone) are never watched or keyed
const HOLD_MS = 600;   // hold-over time that ties two things of a family into a bundle
const PREVIEW = Object.assign(() => false, { preview: true });
const OUT = Object.assign(() => false, { output: true });   // real output slots (kiln): take only
// creative tabs: icon item name + test; the last one is the search tab
const TABS = [
  ['grass', d => d.isBlock && d.shape === 'cube'],
  ['torch', d => d.isBlock && d.shape !== 'cube'],
  ['iron_pickaxe', d => !d.isBlock && !!d.tool],
  ['iron_sword', d => !d.isBlock && (!!d.damage || !!d.armor) && !d.tool],
  ['bread', d => !!d.food],
  ['stick', d => !d.isBlock && !d.tool && !d.damage && !d.armor && !d.food],
];

// two stacks may merge only when every field besides the count matches (food profiles, potions, trims, names)
// (essence never keeps stackables apart: similar things always bundle and each item keeps its own essence in the
// stack's run list, splits take the top items; src/magic/essence.js units)
const sameExtra = (a, b) => canMerge(a, b);

// Box-shaped blocks as icons (Leif 2026-12-01: "the ui doesnt hold up at all to the graphics"): a lantern, bell,
// chain, flower pot, button, gate or painting was drawn as a full-width short cube of its texture. Now every box is
// drawn as its own little iso prism (top, front, side; the world's face shades), the whole shape scaled to fill the
// slot. Full-footprint single boxes (slabs, farmland, beds) keep the cube path. Pure geometry: test/icons.test.mjs.
export function boxyIcon(boxes) {
  if (!Array.isArray(boxes) || !boxes.length) return false;
  if (boxes.length > 1) return true;
  const [x0, , z0, x1, , z1] = boxes[0]; return x1 - x0 < 16 || z1 - z0 < 16;
}
// the iso layout of a set of boxes in a size x size icon: scale k and the projection P(x, y, z) -> [sx, sy]
export function boxLayout(boxes, size = 32) {
  let a = [16, 16, 16], b = [0, 0, 0];
  for (const bx of boxes) for (let i = 0; i < 3; i++) { a[i] = Math.min(a[i], bx[i]); b[i] = Math.max(b[i], bx[i + 3]); }
  const w = b[0] - a[0], h = b[1] - a[1], d = b[2] - a[2], m = size * 0.94;
  const k = Math.min(1.9 * size / 32, m / Math.max(1, w + d), m / Math.max(1, 0.5 * (w + d) + h));
  const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], ox = size / 2, oy = size / 2 + 0.5;
  const P = (x, y, z) => [ox + k * ((x - c[0]) - (z - c[2])), oy + k * (0.5 * (x - c[0]) + 0.5 * (z - c[2]) - (y - c[1]))];
  return { k, P, min: a, max: b };
}
function drawBoxes(g, atlas, def, tileXY) {
  const boxes = def.boxes.slice().sort((p, q) => (p[0] + p[2]) - (q[0] + q[2]) || p[1] - q[1]);   // back to front
  const { k, P } = boxLayout(boxes, 32);
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = 16; const t = tmp.getContext('2d'); t.imageSmoothingEnabled = false;
  // one face: the tile's sub-rect (u, v, w, h), shaded on its own (cut-outs stay clear), mapped by the affine (a b c d e f)
  const face = (tile, u, v, w, h, shade, m) => {
    if (w <= 0 || h <= 0) return;
    const [tx, ty] = tileXY(tile); t.clearRect(0, 0, 16, 16); t.globalCompositeOperation = 'source-over'; t.drawImage(atlas, tx + u, ty + v, w, h, 0, 0, w, h);
    if (shade) { t.globalCompositeOperation = 'source-atop'; t.fillStyle = `rgba(0,0,0,${shade})`; t.fillRect(0, 0, w, h); }
    g.save(); g.setTransform(...m); g.drawImage(tmp, 0, 0, w, h, 0, 0, w, h); g.restore();
  };
  for (const [x0, y0, z0, x1, y1, z1] of boxes) {
    const T = P(x0, y1, z0), F = P(x0, y1, z1), S = P(x1, y1, z1);
    face(def.tiles.front ?? def.tiles.side, x0, 16 - y1, x1 - x0, y1 - y0, 0.2, [k, 0.5 * k, 0, k, F[0], F[1]]);              // +z face: u = x, v = 16 - y
    face(def.tiles.side, 16 - z1, 16 - y1, z1 - z0, y1 - y0, 0.38, [k, -0.5 * k, 0, k, S[0], S[1]]);                         // +x face: u = 16 - z
    face(def.tiles.top, x0, z0, x1 - x0, z1 - z0, 0, [k, 0.5 * k, -k, 0.5 * k, T[0], T[1]]);                                 // top: u = x, v = z
  }
}

export class UI {
  constructor(game) {
    this.game = game;
    this.root = document.getElementById('ui');
    this.iconCache = {};
    this.cursor = null;
    this.screen = null;
    this.chatOpen = false;
    installFrames();   // the pixel-art 9-slice frames for style.css
    this.buildHUD();
    this.cursorEl = $('div', 'cursor-stack'); document.body.appendChild(this.cursorEl);
    startSway(this);
    document.addEventListener('mousemove', e => { this.cursorEl.style.left = e.clientX - 18 + 'px'; this.cursorEl.style.top = e.clientY - 18 + 'px'; });
    // the tooltip follows the pointer (mouse or finger) and stays on screen
    const at = e => { this.mx = e.clientX; this.my = e.clientY; if (this.tooltip.style.display === 'block') this.placeTip(); };
    document.addEventListener('pointermove', at); document.addEventListener('pointerdown', at);
    this.tooltip = $('div', 'tooltip'); document.body.appendChild(this.tooltip);
    this.ledger = { dropped: 0, used: 0, made: 0 };   // items that legitimately left or entered the slots (drops, crafting)
    // Auto GUI scale follows the window (touch devices have their own fit in mobile.js)
    globalThis.addEventListener?.('resize', () => { const g = this.game; if (!g.touch && g.settings) document.documentElement.style.setProperty('--gui', this.guiScale(g.settings.gui)); });
  }
  // one soft click for every slot action, never stacked when many happen at once (shift-drag, gather)
  // UI sounds (Leif: "play sounds for clicks in the UI menus"): ui_click for buttons, tabs, sliders and the title;
  // ui_toggle (on high, off low); slot_pick / slot_place, soft thumps pitched by the thing's family; never stacked
  clickSfx(name = 'ui_click', o = {}) {
    const t = performance.now(); if (t - (this.lastSfx || 0) < 35) return; this.lastSfx = t;
    const A = this.game.audio; if (!A) return;
    if (name === 'click') name = 'ui_click';
    if (A.sfx) A.sfx(name, o); else A.play?.(name);
  }
  // ---------- a container in hand acts as its next thing (Leif: "I can eat a food bunch and that means I eat the
  // item that's next"): the top of its top, down through nested containers
  // a container's selected thing (the wheel picks it, Leif: "scroll through the books in the book bundle"), else its top
  selIndex(node) { const n = node?.items?.length || 0; if (!n) return -1; const s = node.sel; return Number.isInteger(s) && s >= 0 && s < n ? s : n - 1; }
  // the wheel over a container (or in hand) moves its selection; nothing moves, no slot changes
  cycleSel(box, dir) {
    const n = box?.items?.length || 0; if (n < 2) return null;
    const cur = this.selIndex(box), k = ((cur - Math.sign(dir || 1)) % n + n) % n;   // wheel down = deeper into the pile
    box.sel = k; this.lastSfx = 0; this.clickSfx('ui_click');
    const it = box.items[k]; this.refresh(); return it;
  }
  // the wheel with a container in hand: move its selection and say what is picked (a book by its title)
  wheelHeld(dy) {
    const p = this.game.player, box = p.held(); if (!box?.items?.length) return false;
    const it = this.cycleSel(box, dy); if (!it) return false;
    const name = it.name || it.book?.title || ITEMS[it.id]?.display || '';
    const el = this.hud.querySelector('.held-name'); if (el) { el.textContent = name + (it.n > 1 ? ` ×${it.n}` : ''); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show', 'sel-pop'); this.lastHeld = 'sel:' + name; }
    return true;
  }
  nextOf(box) {
    let node = box; if (!Array.isArray(node?.items) || !node.items.length) return null;
    for (let d = 0; d < 6; d++) {
      const k = this.selIndex(node), it = node.items[k]; if (!it) return null;
      if (Array.isArray(it.items)) { if (!it.items.length) return null; node = it; continue; }
      return { node, k, item: it };
    }
    return null;
  }
  // after an action used the next thing: write back what is left of it (or what it turned into), unwrap emptied free
  // containers on the way up; returns the box, or null when an emptied free box is gone from the hand
  settleNext(box, nx, after) {
    const p = this.game.player;
    if (after !== nx.item) {   // it became something else (a bucket emptied, a flask drunk): that goes back in, else to the inventory
      nx.node.items.splice(nx.k, 1);
      if (after && after.n > 0) { if (bundleAccepts(nx.node, after)) nx.node.items.push(after); else { const { id, n, ...ex } = after; const left = p.give(id, n, Object.keys(ex).length ? ex : null); if (left > 0) this.overflow([{ ...after, n: left }]); } }
    } else if (!(after.n > 0)) nx.node.items.splice(nx.k, 1);
    const prune = (b) => { for (let j = b.items.length - 1; j >= 0; j--) { const x = b.items[j]; if (Array.isArray(x.items)) { prune(x); if (!x.items.length && freeContainer(x)) b.items.splice(j, 1); } } };
    prune(box);
    return box.items.length || !freeContainer(box) ? box : null;
  }
  // run an action with the next thing of the held container in the hand, then put everything right (null: not a container)
  withNextInHand(fn) {
    const p = this.game.player, box = p.inv[p.sel]; if (!box || !this.isBundle(box)) return null;
    const nx = this.nextOf(box); if (!nx) return null;
    p.inv[p.sel] = nx.item;
    let r; try { r = fn(nx.item); } finally {
      p.inv[p.sel] = this.settleNext(box, nx, p.inv[p.sel]);
      this.refresh();
    }
    return r;
  }
  // the bow takes its arrow from a quiver first (offhand, then hotbar, then inventory), in take-out order
  quiverArrow() {
    const p = this.game.player, spots = [[p.offhand, 0], ...p.inv.map((_, i) => [p.inv, i])];
    for (const [arr, i] of spots) {
      const q = arr?.[i]; if (!q || ITEMS[q.id]?.holds !== 'arrows') continue;
      const nx = this.nextOf(q); if (!nx) continue;
      const one = this.takeTop(nx.item, 1); if (!(nx.item.n > 0)) nx.node.items.splice(nx.k, 1);
      if (!q.items.length && freeContainer(q)) arr[i] = null;
      this.refresh(); return one;
    }
    return null;
  }
  // the thump for a slot action: picked up when the hand was empty and now holds something, else placed
  slotSfx(before, after, st) {
    const d = st && ITEMS[st.id], f = st ? famOf(st.id) || (d?.isBlock ? 'block' : d?.tool || d?.damage ? 'tool' : null) : null;
    this.clickSfx(!before && after ? 'slot_pick' : 'slot_place', { family: f });
  }
  // every button, tab, slider and the title answer a click with the UI click (and wake the audio on the first one)
  bindUiSounds() {
    if (this._uiSounds || !globalThis.document?.addEventListener) return; this._uiSounds = true;
    const SEL = 'button, .btn, .ench-btn, .ctab, .sort-btn, .pile-pg, .book-btn, .creative-btn, .title-hardcore, .trade-row, .beacon-fx, .crumb, .title-screen';
    document.addEventListener('pointerdown', (e) => {
      const el = e.target?.closest?.(SEL); if (!el) return;
      try { this.game.audio?.start?.(); } catch {}
      if (!el.classList?.contains('tog')) this.clickSfx('ui_click');
    }, true);
    document.addEventListener('change', (e) => { if (e.target?.type === 'range') this.clickSfx('ui_click'); }, true);   // a slider let go
  }

  // ---------- icons ----------
  // mark: a property's small mark over the item's own picture (blessed, cursed: src/itemprops.js); same look otherwise
  icon(id, ench, tint, mark) {
    const k = id + (ench ? 'e' : '') + (tint ? tint : '') + (mark ? '~' + mark : '');
    if (this.iconCache[k]) return this.iconCache[k];
    const def = ITEMS[id], atlas = this.game.atlasCanvas;
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    const tileXY = t => [(t % COLS) * TILE, Math.floor(t / COLS) * TILE];
    const iso = def && def.isBlock && (def.shape === 'cube' || def.shape === 'liquid' || def.shape === 'portal' || (def.shape === 'boxes' && !def.icon2d && !def.door && def.name !== 'torch' && def.name !== 'ladder' && def.name !== 'glass_pane'));
    if (iso && def.shape === 'boxes' && boxyIcon(def.boxes)) drawBoxes(g, atlas, def, tileXY);   // its real boxes (a lantern, a bell, a fence), not a squashed cube
    else if (iso) {
      const [tx, ty] = tileXY(def.tiles.top), [sx, sy] = tileXY(def.tiles.side), [fx, fy] = tileXY(def.tiles.front);
      const hgt = def.boxes ? Math.max(...def.boxes.map(b => b[4])) / 16 : 1;
      g.save(); g.setTransform(1, 0.5, -1, 0.5, 16, 2 + (1 - hgt) * 16); g.drawImage(atlas, tx, ty, 16, 16, 0, 0, 16, 16); g.restore();
      g.save(); g.setTransform(1, 0.5, 0, 1, 0, 10 + (1 - hgt) * 16); g.drawImage(atlas, fx, fy, 16, 16 * hgt, 0, 0, 16, 16 * hgt);
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(0, 0, 16, 16 * hgt); g.restore();   // = the world's face shades: front 0.8
      g.save(); g.setTransform(1, -0.5, 0, 1, 16, 18 + (1 - hgt) * 16); g.drawImage(atlas, sx, sy, 16, 16 * hgt, 0, 0, 16, 16 * hgt);
      g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, 0, 16, 16 * hgt); g.restore();   // side 0.62
    } else if (def) {
      const [ix, iy] = tileXY(def.icon);
      g.drawImage(atlas, ix, iy, 16, 16, 0, 0, 32, 32);
    }
    if (tint) {   // potion and trim colours
      g.save(); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.55; g.fillStyle = tint; g.fillRect(0, 0, 32, 32); g.restore();
    }
    if (ench) {
      g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(180,90,255,0.35)'; g.fillRect(0, 0, 32, 32);
    }
    if (ench) g.globalCompositeOperation = 'source-over';
    const flat = !(def && def.isBlock && (def.shape === 'cube' || def.shape === 'liquid' || def.shape === 'portal' || (def.shape === 'boxes' && !def.icon2d && !def.door && def.name !== 'torch' && def.name !== 'ladder' && def.name !== 'glass_pane')));
    const styled = flat && def && ICON_STYLED.has(TEX.names[def.icon]);   // already outlined at bake time
    if (mark) drawMark(g, mark, 32);
    vividIcon(g, 32, this.game.settings?.iconPop ?? 1, !styled);   // more colour and contrast, a top light and a dark outline: reads on any background
    (this.iconCanvases ||= {})[k] = c;
    return (this.iconCache[k] = c.toDataURL());
  }
  // the item's icon as a canvas (for composing: bundle sacks)
  iconCanvas(id) { this.icon(id); return this.iconCanvases?.[id + ''] || null; }
  clearIcons() { this._iconEpoch = (this._iconEpoch | 0) + 1; this.iconCache = {}; this.iconCanvases = {}; this.tintCache = {}; this.bundleCanvases = new Map(); }

  // ---------- bundle icons: a sack showing what it holds ----------
  // the 1-3 most numerous things inside, most first
  bundleTop(st) {
    const by = new Map(); for (const x of st.items || []) by.set(x.id, (by.get(x.id) || 0) + (x.items ? 1 : x.n));
    return [...by].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3);
  }
  // signature: kind (dye), the top things in order and a fill step 0..4; equal signatures share one icon
  bundleSig(st) {
    if (!st?.items?.length || !this.isBundle(st)) return '';
    const fill = Math.min(4, Math.round(Math.min(1, this.bundleCount(st) / 64) * 4));
    return `b${st.id}:${this.bundleTop(st).map(t => t[0]).join('.')}:${fill}`;
  }
  // the colour a thing shows: seeds and grain read as straw, ores and ingots as metal, otherwise the most
  // saturated quarter of its icon (a flower's petals, not its stem)
  thingTint(id) {
    const c = (this.tintCache ||= {}); if (c[id]) return c[id];
    const n = ITEMS[id]?.name || '';
    if (/seed|wheat|straw|hay|grain/.test(n)) return (c[id] = [200, 168, 90]);
    if (/gold/.test(n) && /ingot|nugget|ore|raw/.test(n)) return (c[id] = [232, 192, 80]);
    if (/copper/.test(n) && /ingot|nugget|ore|raw/.test(n)) return (c[id] = [200, 120, 80]);
    if (/ingot|nugget|_ore$|^raw_/.test(n)) return (c[id] = [184, 188, 200]);
    let rgb = [150, 110, 70];
    try {
      const atlas = this.game.atlasCanvas, def = ITEMS[id];
      if (atlas && def) {
        const t = def.isBlock && def.tiles ? def.tiles.top : def.icon, x = (t % COLS) * TILE, y = Math.floor(t / COLS) * TILE;
        const px = atlas.getContext('2d').getImageData(x, y, TILE, TILE).data, all = [];
        for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { const r = px[i], g = px[i + 1], b = px[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b); all.push([mx ? (mx - mn) / mx : 0, r, g, b]); }
        if (all.length) { all.sort((a, b) => b[0] - a[0]); const top = all.slice(0, Math.max(1, all.length >> 2)); rgb = [1, 2, 3].map(k => Math.round(top.reduce((a, q) => a + q[k], 0) / top.length)); }
      }
    } catch {}
    return (c[id] = rgb);
  }
  // sack base colour: its dye when dyed, else burlap leaning toward what fills it most
  bundleBase(st) {
    const d = ITEMS[st.id], top = this.bundleTop(st);
    if (d?.lookTint) { const tint = top.length ? this.thingTint(top[0][0]) : d.lookTint; return d.lookTint.map((v, k) => Math.round(v * 0.7 + tint[k] * 0.3)); }   // a family container keeps its own colour
    if (d?.color && DYE_HEX[d.color]) return [1, 3, 5].map(i => parseInt(DYE_HEX[d.color].slice(i, i + 2), 16));
    const burlap = [150, 112, 72], tint = top.length ? this.thingTint(top[0][0]) : burlap;
    return burlap.map((v, k) => Math.round(v * 0.55 + tint[k] * 0.45));
  }
  bundleCanvas(st) {
    const sig = this.bundleSig(st); if (!sig) return null;
    const cc = (this.bundleCanvases ||= new Map()); if (cc.has(sig)) return cc.get(sig);
    const top = this.bundleTop(st), fill = +sig.split(':')[2] / 4, base = this.bundleBase(st);
    const rgb = (m, a = 1) => `rgba(${base.map(v => Math.max(0, Math.min(255, Math.round(v * m)))).join(',')},${a})`;
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    // things peeking out of the open top: the most numerous biggest and in front, the others behind at the sides
    const peek = (id, x, y, s) => { const t = this.iconCanvas(id); if (t) g.drawImage(t, x, y, s, s); };
    if (top[1]) peek(top[1][0], 5, 1, 11); if (top[2]) peek(top[2][0], 16, 1, 11);
    peek(top[0][0], 9, -1, 14);
    const look = ITEMS[st.id]?.look;
    if (look && look !== 'sack') {   // the family containers: a quiver or map case tube, a bouquet's cone, a rack, a key ring, a cloth bunch
      const t = ITEMS[st.id].lookTint || [150, 110, 70], col = (m, a = 1) => `rgba(${t.map(v => Math.max(0, Math.min(255, Math.round(v * m)))).join(',')},${a})`;
      g.fillStyle = col(1);
      if (look === 'tube') { g.fillRect(10, 12, 12, 19); g.fillStyle = col(0.7); g.fillRect(10, 12, 2, 19); g.fillRect(9, 11, 14, 3); }
      else if (look === 'cone') { g.beginPath(); g.moveTo(6, 14); g.lineTo(26, 14); g.lineTo(16, 31); g.closePath(); g.fill(); g.fillStyle = col(0.8); g.fillRect(14, 20, 4, 2); }
      else if (look === 'rack') { g.fillStyle = col(0.75); g.fillRect(3, 22, 26, 3); g.fillRect(3, 29, 26, 2); g.fillRect(3, 22, 2, 9); g.fillRect(27, 22, 2, 9); }
      else if (look === 'ring') { g.strokeStyle = col(1.1); g.lineWidth = 2; g.beginPath(); g.arc(16, 22, 7, 0, Math.PI * 2); g.stroke(); }
      else if (look === 'cloth') { g.beginPath(); g.ellipse(16, 24, 12, 7, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = col(0.75); g.fillRect(13, 15, 6, 3); g.fillStyle = col(1.2, 0.6); g.fillRect(7, 21, 4, 2); }
      g.strokeStyle = 'rgba(20,12,6,0.85)'; g.lineWidth = 1;
      cc.set(sig, c); return c;
    }
    if (isBasket(st) || isCrate(st)) {   // a woven basket (or a slatted crate) with the food heaped above its rim
      const wood = isCrate(st) ? [150, 104, 58] : [196, 150, 84], dark = wood.map(v => v * 0.6), col = (c) => `rgb(${c.map(v => Math.round(v)).join(',')})`;
      g.fillStyle = col(wood); g.beginPath(); g.moveTo(5, 17); g.lineTo(27, 17); g.lineTo(24, 30); g.lineTo(8, 30); g.closePath(); g.fill();
      g.fillStyle = col(dark);
      if (isCrate(st)) { g.fillRect(5, 17, 22, 2); g.fillRect(6, 23, 20, 1); g.fillRect(8, 29, 16, 1); g.fillRect(9, 17, 1, 13); g.fillRect(22, 17, 1, 13); }
      else for (let y = 18; y < 30; y += 2) for (let x = 7 + (y & 2); x < 25; x += 4) g.fillRect(x, y, 2, 1);   // the weave
      g.fillStyle = col(dark.map(v => v * 0.8)); g.fillRect(4, 16, 24, 2);   // the rim
      g.strokeStyle = 'rgba(20,12,6,0.9)'; g.lineWidth = 1; g.strokeRect(4.5, 16.5, 23, 13.5);
      cc.set(sig, c); return c;
    }
    // body: wider and rounder the fuller it is
    const w = 9 + fill * 4, cx = 16, cy = 22, h = 8 + fill * 1.5;
    g.fillStyle = rgb(1); g.beginPath(); g.ellipse(cx, cy, w, h, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgb(0.72); g.beginPath(); g.ellipse(cx + 2, cy + 3, w - 2, h - 3, 0, 0, Math.PI); g.fill();   // shade
    g.fillStyle = rgb(1.25, 0.8); g.fillRect(cx - w + 3, cy - 3, 3, 3);                                         // highlight
    g.fillStyle = rgb(0.85); g.fillRect(9, 12, 14, 3);                                                          // neck
    g.fillStyle = '#3a2614'; g.fillRect(10, 14, 12, 2);                                                         // tie
    g.strokeStyle = 'rgba(20,12,6,0.9)'; g.lineWidth = 1; g.beginPath(); g.ellipse(cx, cy, w, h, 0, 0, Math.PI * 2); g.stroke();
    cc.set(sig, c);
    return c;
  }
  // a book stack: a leaning pile of spines (colour = category) in a glow of the rarest book's colour; one icon per signature
  bookSig(st) {
    const bs = (st.items || []).slice(-6).map(x => { const m = bookMeta(x); return m.cat[0] + m.rarity; }).join('');
    const top = Math.max(0, ...(st.items || []).map(x => bookMeta(x).rarity)), size = Math.min(6, Math.ceil(this.bundleCount(st) / 11));
    return `k${st.id}:${bs}:${top}:${size}`;
  }
  bookStackIcon(st) {
    const sig = this.bookSig(st), k = 'K' + sig; if (this.iconCache[k]) return this.iconCache[k];
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    const books = (st.items || []).slice(-6), top = Math.max(0, ...books.map(x => bookMeta(x).rarity)), n = Math.max(1, +sig.split(':')[3]);
    if (top > 0) { g.fillStyle = RARITY_COLOR[top] + '55'; g.fillRect(2, 30 - n * 4 - 4, 28, n * 4 + 4); }   // the rarest book glows
    for (let j = 0; j < n; j++) {
      const m = bookMeta(books[j % books.length] || {}), y = 28 - (j + 1) * 4, lean = (j % 2 ? 2 : -1) + (j === n - 1 ? 2 : 0), w = 22 - (j % 3) * 2;
      g.fillStyle = '#1a120a'; g.fillRect(16 - w / 2 + lean - 1, y - 1, w + 2, 5);
      g.fillStyle = CAT_COLOR[m.cat] || '#6a4a2a'; g.fillRect(16 - w / 2 + lean, y, w, 3);
      g.fillStyle = '#e8dcc0'; g.fillRect(16 + w / 2 + lean - 3, y, 2, 3);   // page edges
      if (m.rarity > 1) { g.fillStyle = RARITY_COLOR[m.rarity]; g.fillRect(16 - w / 2 + lean + 2, y + 1, 3, 1); }   // a gilt band
    }
    return (this.iconCache[k] = c.toDataURL());
  }
  bundleIcon(st) {
    const sig = this.bundleSig(st); if (!sig) return null;
    const k = 'B' + sig; if (this.iconCache[k]) return this.iconCache[k];
    const c = this.bundleCanvas(st); return (this.iconCache[k] = c ? c.toDataURL() : null);
  }

  slotEl(stack, extraCls = '') {
    const s = $('div', 'slot ' + extraCls);
    this.fillSlot(s, stack);
    return s;
  }
  // what a slot's look depends on: the whole stack, the icon set and the colour-blind palette (grid redraws skip equal keys)
  fillKey(st) { return (st ? JSON.stringify(st) : '') + '|' + (this._iconEpoch | 0) + '|' + (this.game.settings?.cbPalette ?? ''); }
  fillSlot(el, stack) {
    el._fk = undefined;   // filled from outside a grid redraw (drag previews...): the next redraw rebuilds it
    el.innerHTML = '';
    el.classList.toggle('ench', !!stack?.ench);
    el._stack = stack;
    el.classList.toggle('liq', false);
    if (el._spine) for (let k = 1; k <= 3; k++) el.classList.toggle('sp' + k, !!stack && spineSpec(stack).power === k);
    { const rar = stack ? itemRarity(stack) : 0; for (let k = 2; k <= 4; k++) el.classList.toggle('rar' + k, rar === k); }
    // grid slots own their hover handlers (hover key target, drag-split, tooltip); plain slots get a tooltip here
    if (!el._grid) { el.onmouseenter = () => this.showTip(el._stack, el); el.onmouseleave = () => this.hideTip(); }
    if (!stack) return;
    const img = $('img'); img.src = ITEMS[stack.id]?.iconOf?.(stack) || (stack.items?.length && this.isBundle(stack) ? (isBookStack(stack) ? this.bookStackIcon(stack) : this.bundleIcon(stack)) : null) || this.icon(stack.id, !!stack.ench, ITEMS[stack.id]?.tintOf?.(stack), markOf(stack)); img.draggable = false; el.appendChild(img);
    if (el._spine) img.src = spineIcon(stack);   // on an open bookshelf a thing stands as its spine (src/shelfui.js)
    // living items (Leif 2026-11-28: "animated items inside the inventory, like the eye of ender blinking"): the kind of
    // life a thing has is a class on the slot (style.css a-*); the glint, smoke and bubbles are an overlay masked by the icon
    const anim = slotAnim(stack);
    for (const k of ANIMS) el.classList.toggle(k, anim === k);
    { const liq = liquidColor(ITEMS[stack.id]?.name); el.classList.toggle('liq', !!liq); if (liq && el.dataset) el.dataset.liq = liq; }   // src/invsway.js sloshes it
    if (anim || stack.ench) { el.style.setProperty?.('--ico', `url("${img.src}")`); el.style.setProperty?.('--ad', ((hash(stack.id * 7 + (el._animSeed ||= (Math.random() * 97) | 0)) % 37) / 10).toFixed(1) + 's'); }
    if (stack.ench || anim === 'a-smoke' || anim === 'a-bubble') el.appendChild($('i', 'fx' + (stack.ench ? ' glint' : '') + (anim === 'a-smoke' ? ' smoke' : anim === 'a-bubble' ? ' bubbles' : '')));
    if (stack.n > 1) el.appendChild($('span', 'count', stack.n));
    else if (stack.items) {
      el.appendChild($('span', 'count badge', this.bundleCount(stack)));   // how many things are inside
      const nx = this.isBundle(stack) && this.nextOf(stack);   // what comes out (and is used) next, small in the corner
      if (nx) { const im = $('img', 'nx'); im.src = this.icon(nx.item.id); im.draggable = false; el.appendChild(im); }
      const f = this.isBundle(stack) && this.bundleFamily(stack); if (f) el.appendChild($('span', 'fam', FAMILY_GLYPH[f] || ''));
    }
    // rare and better things wear a thin border of their colour; a tiny pip tells their quality
    const q = itemQuality(stack);
    if (q !== null && q !== 1) el.appendChild($('span', 'qpip q' + q));
    const d = statDef(stack);   // per-stack material stats (durability within +-10% of the tier)
    if (d?.durability && stack.dmg) {
      const f = 1 - stack.dmg / d.durability, bar = $('div', 'dur'), fill = $('div');
      fill.style.width = f * 100 + '%'; fill.style.background = durColor(f, this.game.settings?.cbPalette); bar.appendChild(fill); el.appendChild(bar);
      if (f < 0.25) bar.classList.add('low');   // striped when nearly worn out (colour-blind aids)
    }
    if (stack.items) {   // how full a bundle is: a strap gauge under the sack (hatched under the colour-blind aids)
      const bar = $('div', 'bfill'), fill = $('div'); fill.style.width = Math.min(1, this.bundleCount(stack) / 64) * 100 + '%'; bar.appendChild(fill); el.appendChild(bar);
    }
  }
  // every item's own numbers, compact and glyph-first, each only once known (tried, or read in a book):
  // speed, food and its effects, how good it is, where it came from and who made it, what it has done, what it holds
  statLines(st, d, knows) {
    const p = this.game.player, K = p.knowledge || {}, out = [];
    if (d.attackSpeed && knows('hit')) out.push(`⟳${d.attackSpeed}`);
    const readHerb = (K.herbs || []).includes(st.id);
    if ((d.food || d.sat) && (knows('eat') || readHerb)) { if (d.sat) out.push(`◇${d.sat}`); for (const [fx, lv] of d.eatFx || []) if (EFFECTS[fx]) out.push(`<span style="color:${EFFECTS[fx].color}">${EFFECTS[fx].glyph}${lv > 1 ? lv : ''}</span>`); }
    const q = st.mat?.q ?? st.ess?.q; if (typeof q === 'number' && q > 0 && (knows('hit') || knows('dig') || knows('wear') || knows('eat'))) out.push('✦'.repeat(Math.min(3, Math.max(1, Math.round(q * 30)))));
    const ORIGIN = { cave: '⛰', deep: '▼', place: '⌂', craft: '⚒', mixed: '≈', sea: '≋', sky: '☁', wild: '♣', ruin: '▞', trade: '⚖' };
    const o = st.ess?.o; if (o) out.push(`${ORIGIN[o] || o[0]}${st.ess.t ? '·'.repeat(Math.min(3, st.ess.t)) : ''}`);   // where it came from: a memory, always shown
    if (st.by) out.push(`⚒${esc(String(st.by).slice(0, 12))}`);
    if (st.deeds) { const D = { dig: '⛏', kill: '⚔', hit: 'ᛏ', block: '⛨', walk: '∿' }; for (const k in st.deeds) if (st.deeds[k] > 0) out.push(`${D[k] || k[0]}${st.deeds[k]}`); }
    if (st.papers?.length) out.push(`▭${st.papers.length}`);
    if (Array.isArray(st.items) && st.items.length) { const n = leafCount(st); out.push(`Σ${n}`); }
    return out.length ? `<div class="dim stats">${out.join(' ')}</div>` : '';
  }
  // what a held tool or weapon has done (Leif: "every single item should have stats")
  wireDeeds() {
    const g = this.game; if (this.deedsWired || !g.events?.on) return; this.deedsWired = true;
    const add = (k) => { const s = g.player?.held?.(); if (s && ITEMS[s.id]?.durability) (s.deeds ||= {})[k] = (s.deeds[k] || 0) + 1; };
    g.events.on('mine', () => add('dig')); g.events.on('kill', () => add('kill'));
  }
  hideTip(now = false) {
    clearTimeout(this.tipHide); if (now || !this.tipPinned) this.hideSub?.();
    // a bundle's tooltip is pinned beside its slot so its icons can be clicked: it waits a moment for the pointer
    if (this.tipPinned && !now) { this.tipHide = setTimeout(() => this.hideTip(true), 300); return; }
    this.tipPinned = null; this.tooltip.classList?.remove('pin'); this.tooltip.style.display = 'none';
  }
  // take one exact stack out of a bundle (a click on its icon in the pinned tooltip)
  // the container at the tooltip's current level (a path of indices down from the slot's stack)
  tipNode(root) { let n = root; for (const k of this.tipPath || []) { n = n?.items?.[k]; if (!n?.items) return root; } return n; }
  // read a book where it lies (inside a book stack in a chest or on a shelf): what it teaches is learnt, it stays put
  readInPlace(st) {
    const n = readBook(this.game.player, st.book);
    this.toast(n > 0 ? `▤ +${n}` : '▤ ✓'); this.clickSfx('page'); this.lastStats = null; this.reshowTip?.();
    return n;
  }
  reshowTip() { const t = this.tipPinned; if (!t) return; const st = t.arr[t.i]; if (st) this.showTip(st, t.el, true); }
  // a compact view of a container's contents at the current level: spines for books (colour = category, glow =
  // rarity, pips = quality), icons with counts for the rest; containers inside are marked and open on a click
  containerView(root) {
    const node = this.tipNode(root), trail = [], sk = this.selIndex(node);   // the selected one (wheel) is lit
    { let n = root; trail.push(n); for (const k of this.tipPath || []) { n = n?.items?.[k]; if (n) trail.push(n); } }
    const back = (this.tipPath || []).length ? `<span class="crumb">◂ ${trail.map(x => esc(ITEMS[x.id]?.display || '?')).join(' ▸ ')}</span>` : '';   // the way down: Crate ▸ Basket
    if (isBasket(node) || ITEMS[node.id]?.holds === 'food') {   // the pantry: warmest first (it is eaten first), a warm/fresh glow and effect badges each
      const now = this.game.ticks | 0;
      const cells = node.items.map((x, k) => [x, k]).reverse().map(([x, k], j) => {
        const warm = foodWarmth(x, now);   // food never goes off: a glow for warm and fresh, nothing for plain
        const fx = [...(ITEMS[x.id]?.eatFx || []).map(e => e[0]), ...((x.food?.effects || []).map(e => e.key))].slice(0, 3);
        const badges = fx.map(f => `<b style="color:${EFFECTS[f]?.color || '#fff'}">${EFFECTS[f]?.glyph || '•'}</b>`).join('');
        return `<span class="bt food w${warm}${k === sk ? ' next' : ''}" data-k="${k}"><img src="${ITEMS[x.id]?.iconOf?.(x) || this.icon(x.id, false, undefined, markOf(x))}">${x.n > 1 ? `<i>${x.n}</i>` : ''}${warm ? `<em class="fw">${warm >= 2 ? '♨' : '❀'}</em>` : ''}${badges ? `<s class="fx">${badges}</s>` : ''}</span>`;
      }).join('');
      return `<div class="bundle-tip pantry">${back}${cells}</div>`;
    }
    if (isBookStack(node)) {
      return `<div class="bundle-tip books">${back}${node.items.map((x, k) => {
        if (isFolio(x)) return `<span class="bt spine sub folio${k === sk ? ' sel' : ''}" data-k="${k}" style="--c:#a8845a;--g:#e8dcc0"><i class="q">${leafCount(x)}</i></span>`;
        const m = bookMeta(x); return `<span class="bt spine r${m.rarity}${x.papers?.length ? ' has' : ''}${k === sk ? ' sel' : ''}" data-k="${k}" style="--c:${CAT_COLOR[m.cat] || '#4a5a7a'};--g:${RARITY_COLOR[m.rarity]}">${m.quality ? `<i class="q">${'•'.repeat(m.quality)}</i>` : ''}</span>`;
      }).join('')}</div>`;
    }
    return `<div class="bundle-tip">${back}${node.items.map((x, k) => `<span class="bt${x.items?.length ? ' sub' : ''}${k === sk ? ' sel' : ''}" data-k="${k}"><img src="${x.items?.length && !isBookStack(x) ? this.bundleIcon(x) || this.icon(x.id) : this.icon(x.id)}">${(x.items ? leafCount(x) : x.n) > 1 ? `<i>${x.items ? leafCount(x) : x.n}</i>` : ''}</span>`).join('')}</div>`;
  }
  // take one thing out of a container (at any depth): into the hand, one unit of it (right), or straight into the
  // inventory (shift); emptied free containers on the way unwrap, crafted ones stay
  takeFromBundle(slot, k, path = [], o = {}) {
    const b = slot?.arr[slot.i]; if (!b || !this.isBundle(b) || (this.cursor && !o.toInv)) return false;
    let node = b; const chain = [b]; for (const j of path) { node = node?.items?.[j]; if (!node?.items) return false; chain.push(node); }
    if (!node.items?.[k]) return false;
    const r = this.watch('bundle:take', () => {   // shift-take: taken out on purpose, it stays loose (never straight back in)
      const x = node.items[k];
      let got;
      if (o.one && x.n > 1) got = this.takeTop(x, 1); else got = node.items.splice(k, 1)[0];
      if (o.toInv) { const left = this.toInv(got, false); if (left > 0) { if (node.items.includes(x)) x.n += left; else node.items.splice(k, 0, got); } }
      else this.cursor = got;
      for (let c = chain.length - 1; c > 0; c--) if (!chain[c].items.length && freeContainer(chain[c])) chain[c - 1].items.splice(chain[c - 1].items.indexOf(chain[c]), 1);   // an emptied wrapping inside unwraps
      if (!b.items.length && freeContainer(b)) slot.arr[slot.i] = null;
      slot.onChange?.(); return true;
    }, [slot.arr]);
    if (path.length && node.items.length) { this.tipPath = path; }
    this.hideTip(true); this.clickSfx(); this.refresh(); this.drawCursor();
    return r;
  }
  // hold right-click on a bundle: everything inside goes into the inventory (what does not fit stays in the bundle)
  spillBundle(slot) {
    return this.watch('bundle:spill', () => {
      const b = slot.arr[slot.i]; if (!this.isBundle(b)) return false;
      for (let j = (b.items || []).length - 1; j >= 0; j--) { const x = b.items[j]; this.toInv(x, false); if (!x.n) b.items.splice(j, 1); }
      if (!b.items.length && freeContainer(b)) slot.arr[slot.i] = null;
      slot.onChange?.(); this.clickSfx('pop'); this.refresh(); this.drawCursor(); this.screen?.redraw?.();
      return true;
    }, [slot.arr]);
  }
  // classic: next to the pointer, flipped left / up when it would leave the screen
  placeTip() {
    const t = this.tooltip, W = globalThis.innerWidth || 1e4, H = globalThis.innerHeight || 1e4, w = t.offsetWidth || 0, h = t.offsetHeight || 0, pad = 4;
    let x, y;
    if (this.tipPinned && this.tipEl?.getBoundingClientRect) { const r = this.tipEl.getBoundingClientRect(); x = r.right - 2; y = r.top; if (x + w > W - pad) x = r.left - w + 2; }
    else if (this.mx === undefined && this.tipEl) { const r = this.tipEl.getBoundingClientRect(); x = r.right + 8; y = r.top; }
    else { x = this.mx + 14; y = this.my - 18; if (x + w > W - pad) x = this.mx - 14 - w; }
    x = Math.max(pad, Math.min(x, W - w - pad)); y = Math.max(pad, Math.min(y, H - h - pad));
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }
  showTip(stack, el, keepPath = false) {
    if (!stack || this.cursor) { this.hideTip(); return; }   // nothing to read while a stack is carried (classic)
    if (!keepPath || this.tipRoot !== stack) { this.tipPath = []; this.tipRoot = stack; }
    if (!statDef(stack)) return;
    const pin = !!(stack.items?.length && this.isBundle(stack) && this.hoverSlot && this.hoverSlot.arr[this.hoverSlot.i] === stack && this.screen);
    this.tipPinned = pin ? this.hoverSlot : null; this.tooltip.classList?.toggle('pin', pin); clearTimeout(this.tipHide);
    if (pin && !this.tooltip._wired) {
      this.tooltip._wired = true;
      this.tooltip.onmouseenter = () => clearTimeout(this.tipHide);
      this.tooltip.onmouseleave = () => { this.hideSub(); this.hideTip(true); };
      this.tooltip.onmousedown = (e) => {
        if (!this.tipPinned) return;
        if (e.target?.closest?.('.crumb')) { e.preventDefault?.(); this.tipPath.pop(); this.reshowTip(); return; }   // back up one level
        const t = e.target?.closest?.('.bt'); if (!t) return; e.preventDefault?.();
        const node = this.tipNode(this.tipPinned.arr[this.tipPinned.i]), ch = node?.items?.[+t.dataset.k];
        if (ch?.items?.length && !e.shiftKey) { this.tipPath.push(+t.dataset.k); this.reshowTip(); return; }   // into a folio inside a book stack
        this.hideSub();
        if (e.button === 2 && ch && famOf(ch.id) === 'books' && ch.book) { this.readInPlace(ch); return; }   // read it where it is
        this.takeFromBundle(this.tipPinned, +t.dataset.k, this.tipPath.slice(), { one: e.button === 2, toInv: !!e.shiftKey });
      };
      this.tooltip.oncontextmenu = (e) => e.preventDefault?.();
      // hovering one thing inside shows that individual's own full tooltip beside the container's
      this.tooltip.onmouseover = (e) => {
        const t = e.target?.closest?.('.bt'); if (!t || !this.tipPinned) { this.hideSub(); return; }
        const node = this.tipNode(this.tipPinned.arr[this.tipPinned.i]), ch = node?.items?.[+t.dataset.k];
        if (ch) this.showSub(ch); else this.hideSub();
      };
    }
    this.tooltip.innerHTML = this.tipHTML(stack, true); this.tooltip.style.display = 'block'; this.tipEl = el;
    this.placeTip();
  }
  showSub(st) {
    let s = this.subTip; if (!s) { s = this.subTip = $('div', 'tooltip sub-tip'); document.body.appendChild(s); }
    s.innerHTML = this.tipHTML(st, false); s.style.display = 'block';
    const r = this.tooltip.getBoundingClientRect?.() || { right: 0, top: 0, left: 0 }, W = globalThis.innerWidth || 1e4, w = s.offsetWidth || 0;
    s.style.left = (r.right + 4 + w > W ? Math.max(4, r.left - w - 4) : r.right + 4) + 'px'; s.style.top = r.top + 'px';
  }
  hideSub() { if (this.subTip) this.subTip.style.display = 'none'; }
  // the whole tooltip of one stack as html (also used for a single thing inside a container)
  tipHTML(stack, withContents = true) {
    const d = statDef(stack); if (!d) return '';
    const p = this.game.player, tried = p.tried || {}, knows = (k) => tried[k]?.has?.(stack.id);
    const kn = p.knownEnch || new Set();
    // header: kind glyph, the name in its rarity's colour, the quality badge
    const rar = itemRarity(stack), qual = itemQuality(stack), fam = famOf(stack.id);
    const kind = fam === 'books' ? '▤' : fam ? (FAMILY_GLYPH[fam] || '') : d.armor ? '⛨' : d.tool ? '⛏' : d.damage ? '⚔' : d.food ? '◆' : d.isBlock ? '▦' : '';
    const sh = this.game.settings?.cbAids ? colorShape(d.name) : null;
    let h = `<div class="tip-head"><b class="rar r${rar}">${kind ? `<span class="kind">${kind}</span> ` : ''}${sh ? sh + ' ' : ''}${esc(propName(stack, d))}</b>${qual !== null ? `<span class="qbadge q${qual}" title="${QUALITY_NAMES[qual]}">${'◆'.repeat(qual + 1)}</span>` : ''}</div>`;
    if (withContents && stack.items?.length && this.isBundle(stack)) h += this.containerView(stack);
    if (stack.items?.length) h += this.qualityBar(stack);
    if (fam === 'books') h += this.bookLines(stack);
    // classic numbers only: the thing's own stats without its aura (the mystical part is told in words below)
    h += this.statRows(stack, statDef({ ...stack, ess: undefined, aura: undefined, units: undefined }) || d, knows);
    // state, every effect in words, the unit that comes out first, a container's contents (src/tiplines.js)
    h += renderLines(itemLines(stack, d, { now: this.game.ticks | 0, look: this.unitLook?.get(stack) || 0 }));
    // flasks and tipped arrows read through the shared lines
    const t = d.potion !== undefined ? null : d.tipOf?.(stack); if (t) h += t.lines ? renderLines(t.lines, t.tint) : `<div style="color:${t.tint}">${esc(t.glyphs)}</div>`;
    if (d.mod) h += `<div class="mod">${esc(d.mod)}</div>`;
    return h;
  }
  // the numbers that say how good it is: each known stat with an arrow against the classic thing of its kind
  // (green up, red down) and a second against what is held or worn in its place; '?' until it is known
  statRows(st, d, knows) {
    const base = ITEMS[st.id] || {}, p = this.game.player, rows = [];
    const same = (() => {   // what it would replace: the worn piece of its slot, or the held thing of its kind
      const plain = (x) => statDef({ ...x, ess: undefined, aura: undefined, units: undefined });   // classic numbers on both sides
      if (d.armor) { const w = p.armor?.[d.armor.slot]; return w && w !== st ? plain(w) : null; }
      const h = p.held?.(); if (!h || h === st) return null; const hd = plain(h);
      return hd && ((d.tool && hd.tool === d.tool) || (!d.tool && d.damage && hd.damage && !hd.tool)) ? hd : null;
    })();
    const arrow = (v, b, cls = '') => { if (!(b > 0) || !(v > 0)) return ''; const r = v / b; return r > 1.01 ? `<span class="up${cls}">▲</span>` : r < 0.99 ? `<span class="down${cls}">▼</span>` : ''; };
    const row = (g, known, v, b, sv, fmt = (x) => +(+x).toFixed(2)) => rows.push(known ? `${g}${fmt(v)}${arrow(v, b)}${sv !== undefined ? arrow(v, sv, ' vs') : ''}` : `${g}?`);
    if (d.damage) row('Damage ', knows('hit'), d.damage, base.damage, same?.damage);
    if (d.speed && d.tool) row('Speed ', knows('dig'), d.speed, base.speed, same?.speed);
    if (d.armor) row('Armour ', knows('wear'), d.armor.points, base.armor?.points, same?.armor?.points);
    if (d.armor?.toughness) row('Toughness ', knows('wear'), d.armor.toughness, base.armor?.toughness, same?.armor?.toughness);
    if (d.durability && (d.durability !== base.durability || same)) rows.push(`Durability${arrow(d.durability, base.durability)}${same ? arrow(d.durability, same.durability, ' vs') : ''}`);   // the count itself is in the state lines
    return rows.length ? `<div class="stat-rows">${rows.join(' ')}</div>` : '';
  }
  // a container's overall quality: average and best, and how its things spread over worn..masterwork
  qualityBar(st) {
    const q = qualitySummary(st); if (!q.n) return '';
    const seg = q.dist.map((c, k) => c ? `<i class="q${k}" style="flex:${c}"></i>` : '').join('');
    return `<div class="qsum"><span class="qbadge q${Math.round(q.avg)}">⌀${'◆'.repeat(Math.round(q.avg) + 1)}</span> <span class="qbadge q${q.best}">★${'◆'.repeat(q.best + 1)}</span><div class="qbar">${seg}</div></div>`;
  }
  // a book: its kind in its colour, rarity and quality words kept to glyphs, its pages and what they teach
  bookLines(st) {
    const m = bookMeta(st), b = st.book, p = this.game.player, col = CAT_COLOR[m.cat] || '#c8c0b0';
    let h = `<div class="dim"><span style="color:${col}">▤ ${esc(BOOK_KINDS[m.cat]?.display || m.cat)}</span> <span class="rar r${m.rarity}">${RARITY_NAMES5[m.rarity]}</span></div>`;
    const pages = b?.pages || [];
    if (pages.length) {
      const K = p.knowledge || {}, known = (x) => b.cat === 'enchant' ? p.knownEnch?.has?.(x) : b.cat === 'recipes' ? p.known?.has?.(x) : [K.lore, K.charts, K.mobs, K.herbs, K.potions, K.aspects].some(a => a?.includes?.(x));
      const glyphOf = (x) => b.cat === 'enchant' ? esc(ENCH_BY_KEY[x]?.name || x) + ' ' : (b.cat === 'recipes' || b.cat === 'herbalism') && ITEMS[x] ? `<img class="pg" src="${this.icon(x)}">` : '▫';
      const learnt = pages.filter(known).length;
      h += `<div class="dim teaches">▭${pages.length} ${pages.slice(0, 8).map(x => `<span class="${known(x) ? 'kn' : 'unk'}">${glyphOf(x)}</span>`).join('')}${pages.length > 8 ? '…' : ''} ${learnt === pages.length ? '✓' : `${learnt}/${pages.length}`}</div>`;
    }
    if (st.papers?.length) h += `<div class="dim">${st.papers.map(x => `<img class="pg" src="${this.icon(x.id)}">`).join('')}</div>`;
    return h;
  }


  // ---------- HUD ----------
  buildHUD() {
    const h = this.hud = $('div', 'hud');
    h.innerHTML = `<div class="crosshair"></div><div class="vignette"></div><div class="hurt"></div><div class="portal-fx"></div><div class="water-fx"></div>
      <div class="bossbar"><div class="bname"></div><div class="bbar"><div></div></div></div>
      <div class="tr-stack"><div class="adv-toasts"></div><div class="fx-slot"></div><div class="pickups"></div></div><div class="toasts"></div><div class="chapter-card"><div class="t"></div><div class="s"></div></div>
      <div class="debug"></div><div class="chat"><div class="log"></div><input class="chat-in" maxlength="200" spellcheck="false"></div>
      <div class="bottom"><div class="stats"><div class="row left"><div class="armor"></div><div class="hearts"></div></div><div class="row right"><div class="bubbles"></div><div class="foods"></div></div></div>
      <div class="xp"><div class="xpfill"></div><span class="lvl"></span></div><div class="hotbar"></div><div class="held-name"></div></div>`;
    this.root.appendChild(h);
    this.hotbar = h.querySelector('.hotbar');
    for (let i = 0; i < 9; i++) this.hotbar.appendChild($('div', 'slot'));
    this.chatLog = h.querySelector('.log'); this.chatIn = h.querySelector('.chat-in');
    this.chatIn.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { const v = this.chatIn.value.trim(); this.closeChat(); if (v) this.game.command(v); }
      if (e.key === 'Escape') this.closeChat();
    });
  }
  refresh() {
    const p = this.game.player;
    if (p?.inv) { const seen = (p.seen ||= new Set()); const add = (x) => { if (!x) return; if (Array.isArray(x.items)) x.items.forEach(add); else seen.add(x.id); }; p.inv.forEach(add); (p.offhand || []).forEach(add); add(this.cursor); this.checkUnlocks(p); }   // the recipe book unlocks by what you have held
    const now = globalThis.performance?.now?.() || 0;
    [...this.hotbar.children].forEach((el, i) => { this.fillSlot(el, p.inv[i]); el.classList.toggle('sel', i === p.sel); el.classList.toggle('pop', now - (this.pops?.[i] || -1e9) < 300); });
    if (!this.offEl) { this.offEl = $('div', 'slot off-hud'); this.hotbar.parentElement.appendChild(this.offEl); }
    this.fillSlot(this.offEl, p.offhand?.[0]); this.offEl.style.visibility = p.offhand?.[0] ? 'visible' : 'hidden';
    if (this.screen?.redraw) this.screen.redraw();
    const name = this.hud.querySelector('.held-name'), s = p.inv[p.sel];
    // the name pops on every switch to a filled slot (also between two slots of the same thing), like classic
    const label = s ? (s.name || ITEMS[s.id].display) : '', key = p.sel + ':' + label;
    if (key !== this.lastHeld) { this.lastHeld = key; name.textContent = label; name.classList.remove('show'); void name.offsetWidth; if (label) name.classList.add('show'); }
  }
  // optional (off by default, as classic): a placed stack that runs out is refilled from the rest of the inventory
  refillHeld(prev) {
    const p = this.game.player;
    if (!prev || !this.game.settings?.refill || p.mode === 'creative' || p.inv[p.sel] || this.screen) return false;
    const match = s => s && s.id === prev.id && sameExtra(s, prev);
    let j = -1; for (let i = 9; i < 36 && j < 0; i++) if (match(p.inv[i])) j = i;
    for (let i = 0; i < 9 && j < 0; i++) if (i !== p.sel && match(p.inv[i])) j = i;
    if (j < 0) return false;
    p.inv[p.sel] = p.inv[j]; p.inv[j] = null; this.refresh(); return true;
  }
  // pick block: the hotbar slot that holds it, else swap it in from the main inventory, else (creative) a new one
  pickBlock(id) {
    const p = this.game.player, inv = p.inv, has = (s) => s && s.id === id && !s.ench;
    const hot = inv.findIndex((s, k) => k < 9 && has(s));
    if (hot >= 0) { p.sel = hot; this.refresh(); return 'select'; }
    // classic slot choice: the selected one if empty, else the first empty hotbar slot, else the selected one
    let t = inv[p.sel] ? inv.findIndex((s, k) => k < 9 && !s) : p.sel; if (t < 0) t = p.sel;
    const main = inv.findIndex((s, k) => k >= 9 && k < 36 && has(s));
    if (main >= 0) { [inv[t], inv[main]] = [inv[main], inv[t]]; p.sel = t; this.refresh(); this.clickSfx(); return 'swap'; }
    if (p.mode === 'creative' && ITEMS[id]) {
      if (inv[t]) { const free = inv.findIndex((s, k) => k >= 9 && k < 36 && !s); if (free >= 0) inv[free] = inv[t]; }   // keep what was there
      inv[t] = { id, n: 1, ...(ITEMS[id].durability ? { dmg: 0 } : {}) }; p.sel = t; this.refresh(); return 'new';
    }
    return null;
  }
  hudTick() {
    const p = this.game.player, h = this.hud, creative = p.mode === 'creative';
    h.querySelector('.stats').style.visibility = creative ? 'hidden' : 'visible';
    h.querySelector('.xp').style.visibility = creative ? 'hidden' : 'visible';
    const row = (n, full, half, empty, cls) => { let s = ''; for (let i = 0; i < 10; i++) { const v = n - i * 2; s += `<img class="${cls}" src="${v >= 2 ? full : v === 1 ? half : empty}">`; } return s; };
    const tint = barTints(p.fx);
    const hk = Math.ceil(p.health) + '|' + p.food + '|' + p.armorPoints() + '|' + Math.ceil(p.air / 30) + '|' + (p.hurtTime > 0) + '|' + tint.hearts + tint.food;
    if (hk !== this.lastStats) {
      this.lastStats = hk;
      const HT = tint.hearts === 'poison' ? [ICONS.heartPoison, ICONS.heartPoisonHalf] : tint.hearts === 'wither' ? [ICONS.heartWither, ICONS.heartWitherHalf] : [ICONS.heart, ICONS.heartHalf];
      h.querySelector('.hearts').innerHTML = row(Math.ceil(p.health), HT[0], HT[1], ICONS.heartEmpty, 'h' + (p.health <= 4 ? ' low' : '') + (tint.hearts ? ' ' + tint.hearts : ''));
      h.querySelector('.foods').innerHTML = tint.food ? row(p.food, ICONS.foodHunger, ICONS.foodHungerHalf, ICONS.foodEmpty, 'f hunger') : row(p.food, ICONS.food, ICONS.foodHalf, ICONS.foodEmpty, 'f');
      const ap = p.armorPoints();
      h.querySelector('.armor').innerHTML = ap ? row(ap, ICONS.armor, ICONS.armorHalf, ICONS.armorEmpty, 'a') : '';
      const b = Math.ceil(p.air / 30), pop = (this.lastAir ?? b) > b;   // the bubble that just went bursts for a frame
      this.lastAir = b;
      h.querySelector('.bubbles').innerHTML = p.headInWater || p.air < 300 ? Array.from({ length: Math.max(0, b) }, () => `<img src="${ICONS.bubble}">`).join('') + (pop && b < 10 ? `<img class="pop" src="${ICONS.bubblePop}">` : '') : '';
    }
    this.effectsHud(p, h);
    h.querySelector('.xpfill').style.width = (p.xp / p.xpNeed()) * 100 + '%';
    h.querySelector('.lvl').textContent = p.level > 0 ? p.level : '';
    h.querySelector('.water-fx').style.opacity = p.headInWater ? 1 : 0;
    h.querySelector('.portal-fx').style.opacity = Math.min(1, p.portalTime / 60);
    const boss = this.game.entities.list.find(e => (e.def.boss || (e.def.mini && e.pos.distanceTo(p.pos) < 48)) && !e.dead);
    const bb = h.querySelector('.bossbar');
    bb.style.display = boss ? 'block' : 'none';
    if (boss) { const f = boss.health / boss.def.health; bb.querySelector('.bname').textContent = boss.def.display + (this.game.settings?.cbAids ? ' ' + Math.ceil(f * 100) : ''); bb.querySelector('.bbar div').style.width = f * 100 + '%'; }
    this.applyAccess();
    this.powerCue(); this.deathArrow(); this.wireDeeds(); this.areaTick(); this.hookPotBook();
    if (this.game.settingsRefreshed) { this.game.settingsRefreshed = false; this.toast('⚙ ✦'); }   // the settings baseline was applied (once)
    // after a load: tidy the inventory once the ground by the feet is there (a pile may be needed)
    if (this.needMigrate && this.game.world?.get?.(Math.floor(p.pos.x), Math.floor(p.pos.y), Math.floor(p.pos.z)) >= 0) { this.needMigrate = false; this.migrateInventory(); }
    if (this.debugOn) {
      const g = this.game, pp = p.pos;
      const col = g.world.dim === 0 ? g.gen.column(Math.floor(pp.x), Math.floor(pp.z)) : null;
      h.querySelector('.debug').innerHTML = `Emberwild ${esc(g.version)} &nbsp; ${g.fps | 0} fps<br>XYZ: ${pp.x.toFixed(2)} / ${pp.y.toFixed(2)} / ${pp.z.toFixed(2)}<br>
        Chunk: ${Math.floor(pp.x / 16)}, ${Math.floor(pp.z / 16)} &nbsp; loaded ${g.world.chunks.size}<br>Realm: ${['Overworld', 'Ember Realm', 'Void Isles'][g.world.dim]} ${col ? '&nbsp; Biome: ' + col.biome : ''}<br>
        Facing: ${['south', 'east', 'north', 'west'][((Math.round(-p.yaw / (Math.PI / 2)) % 4) + 4) % 4]} &nbsp; Day ${Math.floor(g.ticks / 24000) + 1}, ${((g.time / 1000 + 6) % 24).toFixed(1)}h<br>
        Mobs: ${g.entities.list.length} &nbsp; Mods: ${g.mods.loaded.size} &nbsp; Seed: ${g.seed}<br>
        Streaming: ring ${g.world.rdCur} / ${g.world.rd} &nbsp; workers ${g.world.workers.length} &nbsp; in flight ${g.world.stats.inflight} &nbsp; upload queue ${g.world.inbox.length}<br>
        Meshed ${g.world.stats.meshed} chunks &nbsp; ${g.world.stats.meshMs.toFixed(1)} ms/chunk &nbsp; draw calls ${g.renderer.info.render.calls} &nbsp; tris ${(g.renderer.info.render.triangles / 1000) | 0}k${g.world.genStatsHTML?.() || ''}${(() => { try { return g.perf?.spikes?.html?.() || ''; } catch { return ''; } })()}`;   // generation stats (world.js)
    }
  }
  // colour-blind aids: the glimmer level of the trace under the crosshair as a number (the trace only changes hue)
  powerCue() {
    const g = this.game, on = !!g.settings?.cbAids;
    let el = this.cueEl; if (!el && !on) return;
    if (!el) { el = this.cueEl = $('div', 'power-cue'); this.hud.appendChild(el); }
    let txt = '';
    if (on && this.glim) {
      const hit = g.target?.()?.hit;
      if (hit && this.glim.kindOf(hit.id) === 'trace') txt = '▮' + (this.glim.ST(g).wire.get(hit.x + ',' + hit.y + ',' + hit.z) || 0);
    } else if (on && !this.glimLoading) { this.glimLoading = true; import('./systems/parity/glimmer.js').then(m => (this.glim = m)).catch(() => {}); }
    if (el.textContent !== txt) el.textContent = txt;
  }
  // colour-blind options as body classes (style.css: hatching, deutan/protan-safe hues)
  applyAccess() {
    const s = this.game.settings || {}, k = (s.cbAids ? 'a' : '') + (s.cbPalette || 'off');
    if (k === this.accessKey || !globalThis.document?.body?.classList) return;
    this.accessKey = k; const c = document.body.classList;
    c.toggle('cb-aids', !!s.cbAids); c.toggle('cb-deut', s.cbPalette === 'deut'); c.toggle('cb-prot', s.cbPalette === 'prot');
    this.lastStats = null; this.refresh?.();
  }
  // classic active effects, top right: a glyph tile per effect (gold border good, red bad), its level, a timer bar and
  // the time left, blinking in the last 10 s; the screen edge darkens under gloom or blindness, greens under poison
  effectsHud(p, h) {
    this.pickupInit();
    const rows = effectRows(p.fx, (this.fxMax ||= {}));
    for (const k in this.fxMax) if (!p.fx?.on?.[k]) delete this.fxMax[k];   // gone: the next one starts a fresh bar
    const sig = rows.map(r => r.key + r.level + r.time + (r.blink ? '!' : '')).join();
    if (sig !== this.lastFx) {
      this.lastFx = sig;
      let el = h.querySelector('.fx-hud'); if (!el) { el = $('div', 'fx-hud'); (h.querySelector('.fx-slot') || h).appendChild(el); }
      el.innerHTML = rows.map(r => `<div class="fxi ${r.bad ? 'bad' : 'good'}${r.blink ? ' blink' : ''}"><span class="g" style="color:${r.color}">${r.glyph}</span><span class="nm">${esc(r.name)}${r.roman ? ' ' + r.roman : ''}</span><em>${r.time}</em><b><u style="width:${Math.round(r.frac * 100)}%"></u></b></div>`).join('');   // the name in English, the glyph only beside it
    }
    const on = p.fx?.on || {}, c = h.classList;
    c?.toggle('fx-gloom', !!(on.gloom || on.blindness)); c?.toggle('fx-poison', !!(on.poison || on.decay));
    if (this.screen?.fxPanel) this.screen.fxPanel(rows);
  }
  // the inventory's left-side list: each effect with its name, level, time and what it does; hover for the same
  fxPanelEl() {
    const el = $('div', 'fx-panel');
    let sig = '';
    const draw = (rows) => {
      const s = rows.map(r => r.key + r.level + r.time).join(); if (s === sig) return; sig = s;
      el.innerHTML = ''; el.style.display = rows.length ? '' : 'none';
      for (const r of rows) {
        const row = $('div', `fxp ${r.bad ? 'bad' : 'good'}${r.blink ? ' blink' : ''}`, `<span class="g" style="color:${r.color}">${r.glyph}</span><span class="n">${esc(r.name)}${r.roman ? ' ' + r.roman : ''}</span><em>${r.time}</em>`);
        row.onmouseenter = () => { this.tooltip.innerHTML = renderLines([{ text: `${r.glyph} ${r.name}${r.roman ? ' ' + r.roman : ''}`, color: r.color }, { text: r.what, color: r.bad ? '#ff6a5a' : '#7cf07c' }, { text: `${r.time} left`, dim: true }]); this.tooltip.style.display = 'block'; this.placeTip(); };
        row.onmouseleave = () => this.hideTip(true);
        el.appendChild(row);
      }
    };
    return { el, draw };
  }
  // the Area panel (B): numbers for the player's spot (comfort, magic, haunt, luck, crafting odds), live while open
  toggleArea(on = !this.areaOn) { this.areaOn = on; let el = this.areaEl; if (!el) { el = this.areaEl = $('div', 'area-panel'); this.hud.appendChild?.(el); } el.style.display = on ? 'block' : 'none'; this.areaT = 0; }
  areaTick() {
    if (!this.areaOn || !this.areaEl) return; if ((this.areaT = (this.areaT || 0) - 1) > 0) return; this.areaT = 20;
    this.areaEl.innerHTML = '<b>Area</b>' + areaStats(this.game).map(r => `<div class="ar"><span>${esc(r.label)}</span><em>${esc(String(r.value))}</em>${r.hint ? `<i>${esc(r.hint)}</i>` : ''}</div>`).join('');
  }
  setDebug(on) { this.debugOn = on; this.hud.querySelector('.debug').style.display = on ? 'block' : 'none'; }
  hurtFlash() { const e = this.hud.querySelector('.hurt'); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
  toast(msg, cls = '') {
    const t = $('div', 'toast ' + cls, esc(msg)); this.hud.querySelector('.toasts').appendChild(t);
    const ms = /\blore\b/.test(cls) ? Math.min(9000, 3500 + 45 * String(msg).length) : 3500;   // a lore line stays long enough to read (objectlore, claims)
    setTimeout(() => t.classList.add('out'), ms); setTimeout(() => t.remove(), ms + (ms > 3500 ? 1300 : 700));
  }
  chat(msg, cls = '') {
    const l = $('div', 'line ' + cls, esc(msg)); this.chatLog.appendChild(l);
    while (this.chatLog.children.length > 60) this.chatLog.firstChild.remove();
    this.chatLog.scrollTop = 1e9;
    setTimeout(() => l.classList.add('fade'), 9000);
  }
  openChat(prefix = '') {
    this.chatOpen = true; this.hud.querySelector('.chat').classList.add('open');
    this.chatIn.value = prefix; document.exitPointerLock();
    setTimeout(() => this.chatIn.focus(), 0);
  }
  closeChat() { this.chatOpen = false; this.hud.querySelector('.chat').classList.remove('open'); this.chatIn.blur(); this.game.lock(); }
  chapterCard(t, s) {
    const c = this.hud.querySelector('.chapter-card');
    c.querySelector('.t').textContent = t; c.querySelector('.s').textContent = s;
    c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
  }
  questUpdate() {}
  // classic pickup text ('+12 Cobblestone', '+1 Iron Ore'): bottom of the top-right stack; repeated pickups of the same
  // thing within 2.5 s merge into one line and its timer restarts; at most 4 lines, oldest fade first
  pickupInit() {
    if (this._pkOn || !this.game?.events?.on) return; this._pkOn = true;
    this.game.events.on('pickup', (id, n) => this.pickupText(id, n));
  }
  pickupText(id, n) {
    const box = this.hud?.querySelector?.('.pickups'); const d = ITEMS[id]; if (!box || !d || !(n > 0)) return;
    const name = d.display || String(d.name || id).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const lines = (this._pk ||= new Map()); let L = lines.get(id);
    if (!L || !L.el.parentElement) {
      const el = $('div', 'pk', `<img src="${this.icon(id)}"><span class="pn"></span><span class="pt">${esc(name)}</span>`); box.appendChild(el);
      L = { el, n: 0 }; lines.set(id, L);
      while (box.children.length > 4) { const o = box.firstChild; for (const [k, v] of lines) if (v.el === o) lines.delete(k); o.remove(); }
    }
    L.n += n; L.el.querySelector('.pn').textContent = `+${L.n}`; L.el.classList.remove('out'); void L.el.offsetWidth;
    L.el.classList.add('bump'); setTimeout(() => L.el.classList.remove('bump'), 160);
    clearTimeout(L.t1); clearTimeout(L.t2);
    L.t1 = setTimeout(() => L.el.classList.add('out'), 2500);
    L.t2 = setTimeout(() => { L.el.remove(); if (lines.get(id) === L) lines.delete(id); }, 3100);
  }
  // a small panel slides in from the top-right corner, like a remembered milestone, then leaves
  advancementToast(a) {
    const id = BY_NAME[a.icon] ?? BY_NAME.grass;
    const head = { task: '', goal: '', challenge: '' }[a.kind];
    const t = $('div', 'adv-toast ' + a.kind, `<img src="${this.icon(id)}"><div><div class="ah">${head}</div><div class="at">${esc(a.title)}</div></div>`);
    this.hud.querySelector('.adv-toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 5000); setTimeout(() => t.remove(), 5600);
  }
  advancementsScreen() {
    const g = this.game, adv = g.adv, box = $('div', 'panel adv-screen');
    const tree = $('div', 'adv-tree'), vis = new Set(adv.visible().map(a => a.id));
    const depth = (a) => (a.parent ? depth(BY_ID[a.parent]) + 1 : 0);
    const kids = (id) => ADV.filter(a => a.parent === id && vis.has(a.id));
    const row = (a) => {
      const earned = adv.has(a.id), el = $('div', 'adv-node ' + (earned ? 'earned ' : 'next ') + a.kind);
      el.style.marginLeft = `calc(var(--gui) * ${depth(a) * 12}px)`;
      el.innerHTML = `<img src="${this.icon(BY_NAME[a.icon] ?? BY_NAME.grass)}"><div><b>${earned ? esc(a.title) : '???'}</b>${earned ? `<div class="dim">${esc(a.desc)}</div>` : ''}</div>`;
      tree.appendChild(el);
      for (const k of kids(a.id)) row(k);
    };
    row(BY_ID.root);
    box.append(tree);
    const back = $('button', 'btn', 'Done'); back.onclick = () => this.close(); box.appendChild(back);
    this.show(box, { dark: true });
  }

  // ---------- screens ----------
  get open() { return !!this.screen; }
  // hand a stack back to the player with every field it carries (enchantments, damage, names, food profiles, trims)
  giveBack(st) {
    if (!st || !(st.n > 0)) return;
    const { id, n, ...extra } = st, left = this.game.player.give(id, n, Object.keys(extra).length ? extra : null);
    if (left) this.overflow([{ ...st, n: left }]);   // no room: a pile at the feet, never thrown away (src/pile.js)
  }
  // every item that leaves the slots for the world goes through here, so the watchdog knows the drop was meant
  dropOut(st, k = st.n) {
    if (!st || !(k > 0)) return;
    const things = st.items ? leafCount(st) : k;   // a container counts as every leaf it holds
    this.game.dropStack(this.takeTop(JSON.parse(JSON.stringify(st)), k));   // the top k (the caller takes them off st)
    this.lostOk = (this.lostOk || 0) + things; this.ledger.dropped += things;
  }
  close() {
    if (!this.screen) return;
    this.drag = null; this.shiftDrag = false; this.hoverSlot = null; this.lastClick = null; this.lastSort = null;   // a drag must never outlive its screen
    if (this.cursor) { const c = this.cursor; this.cursor = null; this.giveBack(c); }
    this.screen.onClose?.();
    // a container was open: save and back the world up to the server now (chests are as precious as the inventory)
    const g = this.game, isBox = this._boxOpen; this._boxOpen = false;
    if (isBox && g.meta && g.world?.serverBackup && Date.now() - (g._boxBk || 0) > 15000) { g._boxBk = Date.now(); Promise.resolve(g.saveWorld?.()).then(() => g.world.serverBackup(g.meta, true)).catch(() => {}); }
    if (isBox) g.saveProfile?.(true);   // what you took out of a chest is yours everywhere (src/profile.js)
    if (!this.screen.dark && !this.screen.titleScreen) { this.lastSfx = 0; this.clickSfx('ui_close'); }
    this.screen.el.remove(); this.screen = null; this.watchArrs = null; this.hideTip(); this.drawCursor();
    if (this.game.playing) this.game.lock();
  }
  // Esc: one step back (options -> pause), otherwise close; the death and title screens stay
  escape() {
    const s = this.screen; if (!s || s.death) return false;
    if (s.titleScreen && !s.back) { const p = s.el?.querySelector?.('.title-pop'); if (p && Profile.currentName()) { p.remove(); return true; } return false; }   // Esc closes the title's Worlds / name pop; options opened from the title step back to it
    if (s.back) s.back(); else this.close();
    return true;
  }
  show(el, opts = {}) {
    const arrs = this.buildArrs; this.buildArrs = null;   // the new screen's slots (built before the old one closes)
    if (this.screen) this.close();
    const wrap = $('div', 'screen-wrap' + (opts.dark ? ' dark' : '')); wrap.appendChild(el);
    // a click outside the panel throws the carried stack (right: one), like classic
    wrap.addEventListener('mousedown', (e) => {
      if (e.target !== wrap || !this.cursor || opts.titleScreen) return;
      e.preventDefault();
      this.watch('drop:outside', () => { const c = this.cursor, k = e.button === 2 ? 1 : c.n; this.dropOut(c, k); c.n -= k; if (c.n <= 0) this.cursor = null; });
      this.clickSfx('pop'); this.drawCursor();
    });
    wrap.addEventListener('contextmenu', (e) => e.preventDefault());
    this.root.appendChild(wrap);
    this.screen = { el: wrap, ...opts };
    this.watchArrs = arrs; this.bindSlotKeys(); this.bindUiSounds();
    if (!opts.dark && !opts.titleScreen) { this.lastSfx = 0; this.clickSfx('ui_open'); }   // a container or the inventory opening   // hover keys work from the first frame, not only after a click
    document.exitPointerLock?.();
    return this.screen;
  }
  bindSlotKeys() {
    if (this._slotKeys) return; this._slotKeys = true;
    addEventListener('mouseup', () => {
      this.shiftDrag = false; if (this.drag) this.finishDrag();
      const sp = this.spillHold; if (sp) { this.spillHold = null; clearTimeout(sp.timer); sp.slot.el.classList.remove('spilling'); if (!sp.fired) this.clickSlot(sp.slot.arr, sp.slot.i, { button: 2, shiftKey: false }, sp.slot.filter, sp.slot.onChange); }
    });
    addEventListener('keydown', (e) => {
      if (!this.screen || this.chatOpen || e.target?.tagName === 'INPUT') return;
      if (this.screen.paletteKey?.(e)) { e.preventDefault?.(); return; }
      const h = this.hoverSlot; if (!h) return;
      if (this.slotKey(h, e)) e.preventDefault?.();
    });
  }
  // keys over the hovered slot: 1-9 swap with that hotbar slot, F with the offhand, Q drops one (Ctrl+Q the stack)
  slotKey(h, e) {
    const p = this.game.player, code = e.code;
    if (h.filter?.preview || this.cursor) return false;   // classic: keys act on slots only with an empty hand
    const swapWith = (arr, j, label) => this.watch('key:' + label, () => {
      if (!arr || (arr === h.arr && j === h.i)) return false;
      const a = h.arr[h.i], b = arr[j];
      if (!a && !b) return false;
      if (b && h.filter && !h.filter(b, h.i)) return false;   // armour slot, fuel slot, output slot: only what fits there
      h.arr[h.i] = b; arr[j] = a; h.onChange?.(); this.afterChange(); return true;
    });
    if (/^Digit[1-9]$/.test(code)) return swapWith(p.inv, +code.slice(5) - 1, code.slice(5));
    if (code === 'KeyF') return swapWith(p.offhand, 0, 'F');
    if (code === 'KeyQ' && h.arr[h.i]) return this.watch('key:Q', () => {
      const st = h.arr[h.i], k = e.ctrlKey ? st.n : 1; this.dropOut(st, k); st.n -= k; if (st.n <= 0) h.arr[h.i] = null;
      h.onChange?.(); this.afterChange(); return true;
    });
    return false;
  }
  afterChange() { this.clickSfx(); this.refresh(); this.drawCursor(); }
  drawCursor() {
    this.bindSlotKeys();
    this.cursorEl._grid = true;   // the carried stack never shows a tooltip of its own
    this.fillSlot(this.cursorEl, this.cursor);
    this.cursorEl.style.display = this.cursor ? 'block' : 'none';
    // the tooltip always describes what is under the pointer now (and hides while a stack is carried)
    const h = this.hoverSlot;
    if (this.cursor) this.hideTip(); else if (h && this.screen) { if (h.arr[h.i]) this.showTip(h.arr[h.i], h.el); else this.hideTip(); }
  }

  // small loose things can be tied together into one slot
  // Leif 2026-11-27: one family per bundle (src/stacking.js); beds, blocks, tools, armour never go in
  bundleable(st) { if (!st || this.isBundle(st)) return false; const f = famOf(st.id); return !!f && (!st.ench || f === 'books'); }
  bundleCount(b) { return (b.items || []).reduce((a, x) => a + x.n, 0); }
  isBundle(x) { return !!x && ((BY_NAME.gathered_bundle !== undefined && x.id === BY_NAME.gathered_bundle) || !!ITEMS[x.id]?.bundle); }   // dyed bundles (def.bundle) too
  // put up to the bundle's room (64 things in all) of a loose stack into it; returns how many went in
  bundlePut(b, st) {
    b.items ||= [];
    if (!bundleAccepts(b, st)) return 0;   // another family, or no family: refused (the click swaps instead)
    const room = counted(b) ? roomIn(b) : CAPACITY - this.bundleCount(b), k = Math.min(room, st.n); if (k <= 0) return 0;
    if (isBookStack(b)) { for (let j = 0; j < k; j++) { b.items.push(tailCopy(st, 1)); st.n--; } b.items = sortBooks(b.items); return k; }   // each book keeps all its data (the top one each time)
    if (!st.items && Array.isArray(st.dishes)) {   // a stack of mixed dishes carries one recipe per portion: moved by the dish rules, the top ones first
      const same = b.items.find(x => !x.items && dishJoins(x, st)); if (same) joinDish(same, st, k); else if (k < st.n) b.items.push(splitDish(st, k)); else { b.items.push({ ...st }); st.n = 0; }
    } else {
      const same = !st.items && b.items.find(x => x.id === st.id && !x.items && canMerge(x, st)); if (same) { mixInto(same, st, k); same.n += k; } else b.items.push(tailCopy(st, k));
      st.n -= k;
    }
    if (isBasket(b)) sortBasket(b, this.game.ticks | 0);   // the food that spoils soonest on top: eaten first
    return k;
  }
  // pour bundle `from` into bundle `to` (all of it, or only its last stack); emptied stacks leave `from`
  bundleMerge(to, from, one = false) {
    let moved = 0; const list = from.items || [];
    for (let j = list.length - 1; j >= 0; j--) {
      moved += this.bundlePut(to, list[j]);
      if (!list[j].n) list.splice(j, 1);
      if (one || this.bundleCount(to) >= 64) break;
    }
    return moved;
  }
  // returns true if the click was a bundle action. A bundle's tie is not an item: the watchdog counts only
  // what is inside, so a bundle that empties may vanish while every thing in it is conserved.
  bundleClick(arr, i, e) {
    const s = arr[i], c = this.cursor;
    if (BY_NAME.gathered_bundle === undefined) return false;
    const isB = (x) => this.isBundle(x), p = this.game.player;
    const roomy = (b, not) => b && b !== not && isB(b) && this.bundleCount(b) < 64 && (!not || !bunFam(b) || bunFam(b) === bunFam(not));   // same family only
    if (e.shiftKey && !c && s && arr === p.inv && this.screen?.own) {
      // shift on a bundle: pour it into the first other bundle in the inventory with room
      if (isB(s)) {
        const to = p.inv.find(b => roomy(b, s)); if (!to) return false;
        this.bundleMerge(to, s); if (!this.bundleCount(s) && freeContainer(s)) arr[i] = null;
        return true;
      }
      return false;
    }
    if (e.shiftKey) return false;
    if (c && isB(s) && isB(c) && bundleAccepts(s, c)) { this.bundlePut(s, c); if (c.n <= 0) this.cursor = null; return true; }   // a folio into a book stack
    if (isB(c) && isB(s) && (!bunFam(c) || !bunFam(s) || bunFam(c) === bunFam(s))) {   // two families never pour together: swap
      // held bundle onto a bundle: left pours everything (up to 64), right moves one stack
      if (!this.bundleMerge(s, c, e.button === 2)) return true;
      if (!this.bundleCount(c) && freeContainer(c)) this.cursor = null;
      return true;
    }
    // Leif 2026-11-27: a plain click onto a different item always swaps (classic). Bundling only: onto an existing
    // bundle (left: all, right: one), a held bundle pulling one stack in (right), pickup grouping, and the
    // hold-over gesture (finishDrag). Nothing here ever creates a bundle.
    // Leif: "food auto groups when you press food together ... we need this for more things that group naturally":
    // a thing pressed onto a different thing of its family puts both into a free container of that family
    // (book stack, folio, food bunch, quiver, pouch, bouquet, rack, purse, key ring, sack, map case). The same kind
    // still stacks as before; another family swaps.
    if (e.button === 0 && c && s && !isB(c) && !isB(s) && this.bundleable(c) && this.bundleable(s) && famOf(c.id) === famOf(s.id) && !this.stacks(s, c)) {
      const cid = containerFor(famOf(c.id));
      if (cid !== undefined) {
        const box = { id: cid, n: 1, items: [] }, k = this.bundlePut(box, s);
        if (s.n > 0) { s.n += k; return false; }   // the slot's stack alone is more than the container holds: plain swap
        this.bundlePut(box, c); arr[i] = box; if (c.n <= 0) this.cursor = null;   // what does not fit stays in hand
        return true;
      }
    }
    if (e.button === 0 && isB(c) && isBookStack(c) && s && !isB(s) && bundleAccepts(c, s)) { this.bundlePut(c, s); if (s.n <= 0) arr[i] = null; return true; }
    if (c && isB(s) && !isB(c) && this.bundleable(c) && bundleAccepts(s, c)) {   // another family: plain swap
      if (e.button === 2) { const one = { ...c, n: 1 }; if (this.bundlePut(s, one)) c.n--; } else this.bundlePut(s, c);
      if (c.n <= 0) this.cursor = null;
      return true;
    }
    if (e.button === 2 && isB(c) && s && !isB(s) && this.bundleable(s) && bundleAccepts(c, s)) { this.bundlePut(c, s); if (s.n <= 0) arr[i] = null; return true; }
    if (e.button === 2 && isB(s) && !c) {          // take the selected (else the top) stack back out
      const k = this.selIndex(s), last = k >= 0 ? s.items.splice(k, 1)[0] : null; if (last) this.cursor = last;
      if (!s.items?.length && freeContainer(s)) arr[i] = null;
      return true;
    }
    return false;
  }
  // Generic slot click on container arr[i]. filter(stack, i) restricts what goes in.
  // item watchdog: counts every item in open slots + cursor around each click; a drop without a craft is
  // restored on the spot and reported to the server (Leif lost 6 wool on 2026-11-26 and we could not see why)
  countItems(extra = []) {
    let n = 0; const add = (s) => { if (s) n += leafCount(s); };   // a container counts as every leaf inside it, all the way down
    const p = this.game.player; for (const s of p.inv) add(s); for (const s of p.armor || []) add(s); for (const s of p.offhand || []) add(s);
    for (const arr of new Set([...(this.watchArrs || []), ...extra])) if (arr !== p.inv && arr !== p.armor && arr !== p.offhand) for (const s of arr) add(s);
    add(this.cursor); return n;
  }
  // every slot mutation runs inside watch(); meant losses (drops, crafting inputs) are declared through this.lostOk
  watch(label, fn, extra = []) {
    const p = this.game.player, arrs = [p.inv, p.armor, p.offhand, ...(this.watchArrs || []), ...extra].filter((a, k, all) => a && all.indexOf(a) === k);
    const before = this.countItems(extra), copies = arrs.map(a => JSON.parse(JSON.stringify(a))), cur = this.cursor ? JSON.parse(JSON.stringify(this.cursor)) : null;
    const snap = JSON.stringify({ inv: p.inv, cursor: this.cursor });
    const outer = this.lostOk || 0; this.lostOk = 0;
    let r;
    try { r = fn(); } finally {
      const ok = this.lostOk; this.lostOk = outer + ok;
      const after = this.countItems(extra);
      if (after < before - ok && !this.crafting) {
        arrs.forEach((a, k) => { for (let i = 0; i < a.length; i++) a[i] = copies[k][i]; });   // undo: nothing may vanish
        this.cursor = cur; this.lostOk = outer; this.refresh(); this.drawCursor(); this.screen?.redraw?.();
        this.itemLoss = (this.itemLoss || 0) + 1;
        globalThis.fetch?.('/api/errors', { method: 'POST', body: JSON.stringify({ t: Date.now(), kind: 'item-loss', label, before, after, ok, ver: this.game.version, snap }), keepalive: true })?.catch?.(() => {});
        console.log('EW-ERROR item-loss', label, before, '->', after);
      }
    }
    return r;
  }
  // may b join stack a? same thing, nothing enchanted or worn; extras alike (essence runs and dish recipes may differ)
  stacks(a, b) {
    if (!a || !b || a.id !== b.id || a.ench || b.ench || ITEMS[a.id]?.durability || a.items || b.items) return false;
    return sameExtra(a, b) || dishJoins(a, b) || ((ITEMS[a.id]?.maxStack || 64) > 1 && canMerge(a, b));
  }
  // move k from src onto dst, each item keeping its own essence / each portion its own recipe
  joinInto(dst, src, k) { if (!(k > 0)) return 0; if (isDish(dst.id)) return joinDish(dst, src, k); mixInto(dst, src, k); dst.n += k; src.n -= k; return k; }
  // the top k of st as a new stack (st keeps the rest)
  takeTop(st, k) { if (isDish(st.id)) return splitDish(st, k); const t = tailCopy(st, k); st.n -= k; return t; }
  clickSlot(arr, i, e, filter, onChange) { return this.watch('click:' + (e.button === 2 ? 'right' : 'left') + (e.shiftKey ? '+shift' : ''), () => this._clickSlot(arr, i, e, filter, onChange), filter?.preview ? [] : [arr]); }   // the clicked array is always watched
  _clickSlot(arr, i, e, filter, onChange) {
    if (filter?.preview) return;
    if ((!filter || filter.bundles) && this.bundleClick(arr, i, e)) { this.clickSfx(); onChange?.(); this.refresh(); this.drawCursor(); return; }
    const s = arr[i], c = this.cursor, fits = st => !filter || filter(st, i);
    const same = (a, b) => this.stacks(a, b);
    const max = st => ITEMS[st.id].maxStack || 64;
    if (e.shiftKey && s && this.screen) {
      const p = this.game.player;
      if (this.screen.quickMove) this.screen.quickMove(arr, i);
      else if (arr === p.inv) this.invQuickMove(arr, i, arr, i, false);   // screens without slots of their own (trading, beacon)
      onChange?.(); this.afterChange(); return;
    }
    if (c && !fits(c)) {
      // nothing goes in (output slots, wrong item): the slot's stack may still join the one carried, like classic
      if (!same(s, c) || c.n + s.n > max(c)) return;
      this.joinInto(c, s, s.n); arr[i] = null;
    } else if (e.button === 2) {
      if (!c) { if (!s) return; this.cursor = this.takeTop(s, Math.ceil(s.n / 2)); if (!s.n) arr[i] = null; }
      else if (!s) { arr[i] = this.takeTop(c, 1); }
      else if (same(s, c)) { if (s.n >= max(s)) return; this.joinInto(s, c, 1); }
      else { arr[i] = c; this.cursor = s; }   // classic: right-click on a different stack swaps them
      if (this.cursor && this.cursor.n <= 0) this.cursor = null;
    } else {
      if (!c) { if (!s) return; this.cursor = s; arr[i] = null; }
      else if (!s) { arr[i] = c; this.cursor = null; }
      else if (same(s, c)) { const k = Math.min(c.n, max(s) - s.n); if (k <= 0) return; this.joinInto(s, c, k); if (!c.n) this.cursor = null; }
      else { arr[i] = c; this.cursor = s; }
    }
    this.slotSfx(c, this.cursor, c || this.cursor || arr[i]);
    onChange?.(); this.refresh(); this.drawCursor();
  }
  grid(arr, start, n, cols, filter, onChange, cls = '') {
    const g = $('div', 'grid ' + cls); g.style.gridTemplateColumns = `repeat(${cols}, var(--slot))`;
    if (!filter?.preview) (this.buildArrs ||= new Set()).add(arr);   // previews (anvil result) are not items yet
    const els = [];
    for (let k = 0; k < n; k++) {
      const i = start + k, el = $('div', 'slot');
      el._grid = true; this.fillSlot(el, arr[i]); el._fk = this.fillKey(arr[i]);
      const slot = { arr, i, filter, onChange, el };
      el.onmousedown = (e) => {
        e.preventDefault?.();
        if (filter?.preview) return;
        const p = this.game.player;
        if (e.button === 1 && !arr[i] && !this.cursor && (arr === p.inv || this.screen?.pools?.includes(arr))) { if (arr === p.inv) this.sortInventory(); else if (this.screen.pools.length > 1) this.sortStores(this.screen.pools); else this.sortRange(arr, 0, arr.length); this.screen?.redraw?.(); return; }   // middle-click on empty space sorts
        if (e.button === 1) { if (p.mode === 'creative' && arr[i] && !this.cursor) { this.cursor = { ...arr[i], n: ITEMS[arr[i].id].maxStack || 64 }; this.drawCursor(); } return; }
        const now = performance.now();
        // double-click: gather every matching stack onto the cursor (shift: move them all)
        if (e.button === 0 && this.lastClick && this.lastClick.arr === arr && this.lastClick.i === i && now - this.lastClick.t < 300 && this.cursor) {
          this.lastClick = null;
          this.watch('gather', () => this.gather(this.cursor, e.shiftKey));
          onChange?.(); this.afterChange(); return;
        }
        this.lastClick = { arr, i, t: now };
        // right-click held on a bundle (empty hand): spill it into the inventory after 0.6 s; a quick right-click
        // takes the top stack out as before
        if (e.button === 2 && !this.cursor && !filter && this.isBundle(arr[i]) && e.isTrusted) {
          const sp = this.spillHold = { slot, fired: false, timer: setTimeout(() => { sp.fired = true; el.classList.remove('spilling'); this.spillBundle(slot); }, HOLD_MS) };
          el.classList.add('spilling'); return;
        }
        // a carried stack may become a drag-split; touch taps (synthetic, no mouseup follows) place at once
        if (this.cursor && !e.shiftKey && (e.button === 0 || e.button === 2) && e.isTrusted) { this.drag = { button: e.button, stack: this.cursor, total: this.cursor.n, slots: [slot] }; this.holdOver(slot); return; }
        if (e.shiftKey && e.button === 0) this.shiftDrag = true;
        this.clickSlot(arr, i, e, filter, onChange);
      };
      el.onmouseenter = (e) => {
        this.hoverSlot = slot;
        const d = this.drag;
        if (d && d.stack === this.cursor && !d.slots.some(s => s.arr === arr && s.i === i) && d.slots.length < d.total) {
          const st = arr[i], c = d.stack;
          if ((!filter || filter(c, i)) && (!st || this.stacks(st, c))) { d.slots.push(slot); this.previewDrag(); }
        }
        if (d && d.stack === this.cursor) this.holdOver(slot);
        if (this.shiftDrag && (e?.buttons & 1) && arr[i]) this.clickSlot(arr, i, { shiftKey: true, button: 0 }, filter, onChange);
        if (!this.drag) this.showTip(arr[i], el);
      };
      el.onmouseleave = () => { if (this.hoverSlot === slot) this.hoverSlot = null; if (this.drag?.hold?.slot === slot) this.holdOver(null); this.hideTip(); };
      // wheel: scroll items one by one toward the other side
      el.onwheel = (e) => {
        e.preventDefault?.(); if (filter?.preview || this.cursor || !e.deltaY) return;
        const st = arr[i];
        // over a container: scroll its selection (shown in the pinned contents view); nothing moves (Leif)
        if (st && this.isBundle(st) && st.items?.length) { this.cycleSel(st, e.deltaY); if (this.hoverSlot?.arr === arr && this.hoverSlot.i === i) this.showTip(st, el, true); return; }
        // Shift over a stack of individuals: look through its units like books (tiplines.js runLines ctx.look)
        if (st && e.shiftKey && Array.isArray(st.units)) { const m = (this.unitLook ||= new WeakMap()); m.set(st, (m.get(st) || 0) + (e.deltaY > 0 ? 1 : -1)); this.showTip(st, el, true); return; }
        this.watch('wheel', () => this.wheelSlot(slot));
      };
      el.oncontextmenu = e => e.preventDefault();
      g.appendChild(el); els.push([el, i]);
    }
    // only slots whose stack changed are rebuilt (a refresh after each click, a reopened inventory: Leif 2026-11-30
    // "the inventory takes a while to open; it should be instant"); the key covers the whole stack, icons and palette
    g.redraw = () => { for (const [el, i] of els) { const st = arr[i], k = this.fillKey(st); if (el._fk === k) { el._stack = st; continue; } this.fillSlot(el, st); el._fk = k; } };
    return g;
  }
  wheelSlot({ arr, i, onChange }) {
    const st = arr[i]; if (!st || !this.screen?.quickMove) return;
    const tmp = [tailCopy(st, 1)]; this.screen.quickMove(tmp, 0, arr, i);
    if (tmp[0] && tmp[0].n > 0) return;   // nowhere to go
    st.n--; if (!st.n) arr[i] = null;
    onChange?.(); this.afterChange();
  }
  // the hold-over gesture: a carried small thing held ~0.6 s over a different thing of its family ties them into a
  // bundle on release (the slot shows a growing sack); releasing sooner is the plain classic swap
  holdable(c, s) {
    if (!c || !s || this.isBundle(c) || this.isBundle(s) || (c.id === s.id && famOf(c.id) !== 'books') || !this.bundleable(c) || !this.bundleable(s)) return false;
    const f = this.familyOf(c.id); return !!f && f === this.familyOf(s.id);
  }
  holdOver(slot) {
    const d = this.drag; if (!d) return;
    if (d.hold && d.hold.slot !== slot) { d.hold.slot.el.classList.remove('bundling'); d.hold = null; }
    if (!slot || d.hold || slot.filter || !this.holdable(d.stack, slot.arr[slot.i])) return;
    d.hold = { slot, t0: performance.now() }; slot.el.classList.add('bundling');
  }
  holdBundle(slot) {
    const s = slot.arr[slot.i], c = this.cursor, BUN = containerFor(famOf(c?.id));
    if (BUN === undefined || !this.holdable(c, s)) return false;
    const b = { id: BUN, n: 1, items: [] }, k = this.bundlePut(b, s);
    if (s.n > 0) { s.n += k; return false; }   // the target alone does not fit: plain swap instead
    slot.arr[slot.i] = b; this.bundlePut(b, c);
    if (c.n <= 0) this.cursor = null;
    slot.onChange?.(); this.clickSfx(); this.refresh(); this.drawCursor();
    return true;
  }
  // classic drag-split: left spreads the held stack evenly over the slots dragged across, right drops one in each
  previewDrag() { const d = this.drag; d.slots.forEach(s => s.el.classList.add('drag-over')); }
  finishDrag() { return this.watch('drag', () => this._finishDrag(), (this.drag?.slots || []).map(s => s.arr).filter(a => !a.preview)); }
  _finishDrag() {
    const d = this.drag; this.drag = null;
    (globalThis.document?.querySelectorAll?.(".drag-over") || []).forEach(el => el.classList.remove('drag-over'));
    if (d?.hold) d.hold.slot.el.classList.remove('bundling');
    if (!d || d.stack !== this.cursor) return;   // the screen closed or the stack changed hands meanwhile
    if (d.hold && performance.now() - d.hold.t0 >= HOLD_MS && this.holdBundle(d.hold.slot)) return;
    if (d.slots.length <= 1) { const s = d.slots[0]; this.clickSlot(s.arr, s.i, { button: d.button, shiftKey: false }, s.filter, s.onChange); return; }
    const c = d.stack, max = ITEMS[c.id].maxStack || 64;
    const per = d.button === 2 ? 1 : Math.max(1, Math.floor(c.n / d.slots.length));
    for (const s of d.slots) {
      if (c.n <= 0) break;
      if (s.filter && !s.filter(c, s.i)) continue;
      const st = s.arr[s.i];
      if (st && !this.stacks(st, c)) continue;   // changed meanwhile
      const room = st ? max - st.n : max, k = Math.min(per, room, c.n);
      if (k <= 0) continue;
      if (st) this.joinInto(st, c, k); else s.arr[s.i] = this.takeTop(c, k);
      s.onChange?.();
    }
    if (c.n <= 0) this.cursor = null;
    this.slotSfx(c, this.cursor, c); this.refresh(); this.drawCursor();
  }
  // pull every stack of the cursor's kind from the open screen's slots onto the cursor (or quick-move them all)
  gather(c, move) {
    if (!c) return;
    if (this.isBundle(c)) {   // a bundle on the hand pulls in every other bundle's contents (up to 64)
      for (const arr of [...(this.screen?.pools || []), this.game.player.inv]) for (let i = 0; i < arr.length && this.bundleCount(c) < 64; i++) {
        const b = arr[i]; if (!b || b === c || !this.isBundle(b)) continue;
        this.bundleMerge(c, b); if (!this.bundleCount(b) && freeContainer(b)) arr[i] = null;
      }
      return;
    }
    const max = ITEMS[c.id].maxStack || 64;
    const p = this.game.player, pools = [...(this.screen?.pools || []), p.inv];
    for (const arr of pools) for (let i = 0; i < arr.length && c.n < max; i++) {
      const st = arr[i]; if (!st || st === c) continue;
      if (!this.stacks(c, st)) continue;
      const k = Math.min(max - c.n, st.n); this.joinInto(c, st, k); if (!st.n) arr[i] = null;
    }
    if (move && this.screen?.quickMove) { const tmp = [c]; this.screen.quickMove(tmp, 0, p.inv, 0); this.cursor = tmp[0] && tmp[0].n > 0 ? tmp[0] : null; }
  }
  // ---------- families, pickup grouping, sorting ----------
  // the family a small thing belongs to (bundles group by it): flowers, seeds, ores/nuggets/ingots/gems, saplings, mushrooms
  familyOf(id) { return famOf(id); }

  // a bundle's family: the one every thing inside shares (null when mixed)
  bundleFamily(b) { return bunFam(b); }
  // picked up from the ground: same items merge into their loose stacks first (classic); then into a bundle that
  // already holds that thing or its family; a thing that would open a new slot beside a loose stack of its family
  // (main inventory) starts a family bundle there. Returns what did not fit (the caller leaves it on the ground).
  pickup(id, n, extra) {
    const p = this.game.player, d = ITEMS[id], fam0 = famOf(id), BUN = containerFor(fam0);
    // essence, material and freshness are each unit's own data (bundles keep them); a book keeps all of its in a book stack
    const plain = !extra || Object.keys(extra).every(k => ['ess', 'm', 'units', 'fr', 'pr'].includes(k)) || fam0 === 'books' || fam0 === 'food';
    if (!d || !plain || BUN === undefined || this.game.settings?.autoBundle === false || !this.bundleable({ ...(extra || {}), id, n }) || this.isBundle({ id })) return p.give(id, n, extra);
    const max = d.maxStack || 64, fam = this.familyOf(id), st = { ...(extra || {}), id, n };
    for (let i = 0; i < 36 && st.n; i++) { const s = p.inv[i]; if (s && s.id === id && !s.ench && !s.items && s.n < max && canMerge(s, st)) { const k = Math.min(st.n, max - s.n); mixInto(s, st, k); s.n += k; st.n -= k; } }
    const into = (pred) => { for (let i = 0; i < 36 && st.n; i++) { const b = p.inv[i]; if (this.isBundle(b) && pred(b)) { const k = this.bundlePut(b, st); if (k) this.stowed(i, id, b); } } };
    into(b => (b.items || []).some(x => x.id === id));
    if (fam) into(b => b.items?.length && this.bundleFamily(b) === fam);
    if (st.n && fam && !p.inv.some(s => !s)) { /* full: nothing to save, give() leaves the rest */ }
    else if (st.n && fam && fam !== 'food') {   // food only joins a basket you already have (no basket springs up on its own)
      const j = p.inv.findIndex((s, k) => k >= 9 && k < 36 && s && !s.items && (fam === 'books' || (!s.ench && s.id !== id && Object.keys(s).length <= 3)) && this.familyOf(s.id) === fam);
      if (j >= 0) {
        const loose = p.inv[j], b = { id: BUN, n: 1, items: [] };
        const k0 = this.bundlePut(b, { ...loose }); 
        if (k0 === loose.n) { p.inv[j] = b; this.bundlePut(b, st); this.stowed(j, id, b); }
      }
    }
    const { id: _i, n: _n, ...ex } = st.n ? tailCopy(st, st.n) : st;   // what is left keeps only its own units' data
    const left = st.n ? p.give(id, st.n, Object.keys(ex).length ? ex : null) : 0;
    this.refresh();
    return left;
  }
  // a thing went into a bundle: the bundle pops, a small cue shows it flying in
  stowed(i, id, b) {
    (this.pops ||= {})[i] = performance.now();
    if (!this.hud?.appendChild) return;
    let el = this.stowEl; if (!el) { el = this.stowEl = $('div', 'stow-cue'); this.hud.appendChild(el); }
    el.innerHTML = `<img class="from" src="${this.icon(id)}"><img class="to" src="${this.bundleIcon(b) || this.icon(b.id)}">`;
    el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  }
  // sort order: tools and weapons, armour, blocks by material, food, plants, ores/ingots/gems, misc; then by name
  sortKey(s) {
    const d = ITEMS[s.id] || {}, fam = this.familyOf(s.id);
    const cat = !d.isBlock && (d.tool || d.damage) ? 0 : d.armor ? 1 : d.isBlock && d.shape !== 'cross' && !fam ? 2 : d.food ? 3 : fam && fam !== 'ores' || d.shape === 'cross' ? 4 : fam === 'ores' ? 5 : this.isBundle(s) ? 6 : 7;
    const mat = cat === 2 ? (d.tool || '') + '|' + (d.sound || '') : cat === 0 ? (d.tool || 'weapon') : '';   // blocks by what mines them, then their sound (stone, wood, earth...)
    return [cat, mat, (d.display || d.name || '').toLowerCase(), s.id, -(s.n || 0)];
  }
  // sort arr[from, to): merge partial stacks of the same thing, then order by sortKey; one click undoes it
  sortRange(arr, from, to) {
    return this.watch('sort', () => {
      const before = JSON.parse(JSON.stringify(arr.slice(from, to)));
      const list = arr.slice(from, to).filter(Boolean);
      const merged = [];
      for (const s of list) {
        const max = ITEMS[s.id]?.maxStack || 64;
        if (max > 1) for (const m of merged) { if (!s.n) break; if (m.n < max && this.stacks(m, s)) this.joinInto(m, s, Math.min(s.n, max - m.n)); }
        if (s.n > 0) merged.push(s);
      }
      const cmp = (a, b) => { const x = this.sortKey(a), y = this.sortKey(b); for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1; return 0; };
      merged.sort(cmp);
      for (let i = from; i < to; i++) arr[i] = merged[i - from] || null;
      this.lastSort = { arr, from, to, before, after: JSON.stringify(arr.slice(from, to)) };
      this.clickSfx(); this.refresh(); this.drawCursor();
      return true;
    });
  }
  // a double chest sorts as one 54-slot store (undo restores both halves)
  sortStores(stores) {
    const all = [].concat(...stores);
    return this.watch('sort', () => {
      const before = stores.map(a => JSON.parse(JSON.stringify(a)));
      const tmp = all.slice(); const r = this.sortRange(tmp, 0, tmp.length);
      let k = 0; for (const a of stores) for (let i = 0; i < a.length; i++) a[i] = tmp[k++];
      this.lastSort = { multi: stores, before, after: JSON.stringify(stores), arr: stores, from: 0, to: 0 };
      this.refresh(); return r;
    }, stores);
  }
  canUndoSort() {
    const u = this.lastSort; if (u?.multi) return JSON.stringify(u.multi) === u.after; return !!u && JSON.stringify(u.arr.slice(u.from, u.to)) === u.after; }
  undoSort() {
    if (!this.canUndoSort()) { this.lastSort = null; return false; }
    const u = this.lastSort; this.lastSort = null;
    if (u.multi) return this.watch('unsort', () => { u.multi.forEach((a, k) => { for (let i = 0; i < a.length; i++) a[i] = u.before[k][i]; }); this.clickSfx(); this.refresh(); this.drawCursor(); return true; }, u.multi);
    return this.watch('unsort', () => { for (let i = u.from; i < u.to; i++) u.arr[i] = u.before[i - u.from]; this.clickSfx(); this.refresh(); this.drawCursor(); return true; });
  }
  // the player's inventory: main part, and the hotbar too when the option says so
  sortInventory() { const p = this.game.player; return this.sortRange(p.inv, this.game.settings?.sortHotbar ? 0 : 9, 36); }
  // a small glyph button: sorts; right after a sort it is an undo
  sortButton(doSort) {
    const b = $('div', 'slot sort-btn', glyph('sort'));
    const mine = () => this.lastSort?.btn === b && this.canUndoSort();   // each button undoes only its own sort
    const draw = () => { const u = mine(); b.innerHTML = glyph(u ? 'undo' : 'sort'); b.classList.toggle('undo', u); };
    b.onmousedown = (e) => { e.preventDefault?.(); if (this.cursor) return; if (mine()) this.undoSort(); else { doSort(); if (this.lastSort) this.lastSort.btn = b; } draw(); };
    b.redraw = draw;
    return b;
  }
  playerInvSection(redraws) {
    const p = this.game.player, sec = $('div', 'inv-main');
    const main = this.grid(p.inv, 9, 27, 9), hot = this.grid(p.inv, 0, 9, 9, null, null, 'hot');
    const sb = this.sortButton(() => this.sortInventory()), head = $('div', 'inv-head'); head.append($('div', 'label', 'Inventory'), sb);
    sec.append(head, main, hot);
    redraws.push(main.redraw, hot.redraw, sb.redraw);
    return sec;
  }
  moveInto(stack, arr, from, to, mergeOnly = false, bundle = true) {
    const max = ITEMS[stack.id].maxStack || 64;
    // Leif: "when I shift-click and move things, it should auto move into bundles too": a matching family container
    // already in the destination takes the thing first (quiver for arrows, basket or bunch for food...), then stacks
    if (bundle && stack.n > 0 && this.game.settings?.autoBundle !== false && !Array.isArray(stack.items)) for (let i = from; i < to && stack.n > 0; i++) { const b = arr[i]; if (b && b !== stack && this.isBundle(b) && bundleAccepts(b, stack)) this.bundlePut(b, stack); }
    for (let i = from; i < to && stack.n; i++) { const s = arr[i]; if (s && s !== stack && s.n < max && this.stacks(s, stack)) this.joinInto(s, stack, Math.min(stack.n, max - s.n)); }
    if (!mergeOnly && bundle) this.tieInto(stack, arr, from, to);
    if (!mergeOnly) for (let i = from; i < to && stack.n; i++) if (!arr[i]) { arr[i] = { ...stack }; stack.n = 0; }
    return stack.n;
  }
  // Leif 2026-12-03: "when you quick move ... bundles should be created automatically": a different loose thing of the
  // same family lying in the destination is tied with the moved one into a new free container, in the partner's slot.
  // Only where things are stored: a screen's stores (chest, pile, packs) and the main inventory; never the hotbar,
  // armour, offhand or a machine's slots, which must keep reading the thing itself.
  tieInto(stack, arr, from = 0, to = arr.length) {
    if (this.game.settings?.autoBundle === false || !(stack.n > 0) || stack.items || !this.bundleable(stack)) return false;
    const inv = arr === this.game.player.inv;
    if (inv) from = Math.max(from, 9); else if (!this.screen?.pools?.includes(arr) || this.screen.noTie) return false;
    const fam = famOf(stack.id), cid = containerFor(fam); if (cid === undefined) return false;
    for (let i = from; i < to; i++) {
      const s = arr[i];
      if (!s || s === stack || s.items || !this.bundleable(s) || famOf(s.id) !== fam) continue;
      if (s.id === stack.id && !(fam === 'books' && (ITEMS[s.id].maxStack || 64) <= 1)) continue;   // the same thing just stacks
      // carried fuel and things with different kiln uses stay loose, so shift-click still sends them to the kiln
      if (inv && (FUEL[s.id] !== undefined || FUEL[stack.id] !== undefined || (SMELT[s.id] === undefined) !== (SMELT[stack.id] === undefined))) continue;
      const box = { id: cid, n: 1, items: [] };
      if (this.bundlePut(box, { ...s }) !== s.n || !this.bundlePut(box, stack)) continue;   // the partner alone fills it: leave both
      arr[i] = box; if (arr === this.game.player.inv) this.stowed(i, stack.id, box);
      return true;
    }
    return false;
  }

  // is this the store of a thrower, spout or funnel? They act on the thing in the slot, so nothing is tied there
  feedsMachine(contents) {
    const g = this.game;
    for (const [k, be] of g.blockEntities || []) if (be.items === contents) {
      const [x, y, z] = k.slice(k.indexOf(':') + 1).split(',').map(Number);
      return /^(thrower|dropper|funnel)$/.test(BLOCKS[g.world.get(x, y, z)]?.circuit || '');
    }
    return false;
  }
  // how many of this stack the inventory can still take (the way player.give fills it)
  roomFor(st) {
    const max = ITEMS[st.id]?.maxStack || 64, { id, n, ...extra } = st, plain = !Object.keys(extra).length && max > 1;
    let room = 0; for (let i = 0; i < 36; i++) { const s = this.game.player.inv[i]; if (!s) room += max; else if (plain && s.id === id && !s.ench && s.n < max) room += max - s.n; }
    return room;
  }
  // shift-click from the player's own slots (no container): armour to its slot, a shield to the offhand,
  // otherwise between hotbar and main inventory
  invQuickMove(arr, i, src = arr, si = i, armour = true) {
    const p = this.game.player, s = arr[i]; if (!s) return;
    const d = ITEMS[s.id];
    if (armour && src === p.inv) {
      if (d.armor && !p.armor[d.armor.slot]) { p.armor[d.armor.slot] = s; arr[i] = null; this.lastStats = null; return; }
      if (/shield|totem/.test(d.name) && p.offhand && !p.offhand[0]) { p.offhand[0] = s; arr[i] = null; return; }
    }
    // main -> hotbar still goes into a matching bundle already there (it acts as its next thing), but never makes one
    const left = src === p.inv ? (si < 9 ? this.moveInto(s, p.inv, 9, 36) : this.moveInto(s, p.inv, 0, 9)) : this.toInv(s);
    if (!left) arr[i] = null;
    if (src === p.armor) this.lastStats = null;
  }
  // into the player's inventory from a container: main inventory first, then the hotbar (merging first everywhere)
  toInv(s, bundle = true) {
    const p = this.game.player; this.moveInto(s, p.inv, 0, 36, true, bundle);
    if (s.n) this.moveInto(s, p.inv, 9, 36, false, bundle); if (s.n) this.moveInto(s, p.inv, 0, 9, false, bundle);
    return s.n;
  }
  // shift-crafted things: into a family bundle, onto their stacks, tied with a loose partner, else the classic give
  stowCrafted(made) {
    if (!this.bundleable(made)) return this.giveBack(made);
    const { id, n, ...extra } = made, a = normalizeGive(id, Object.keys(extra).length ? extra : null);
    const st = { ...(a ? a.extra : extra), id: a ? a.id : id, n };
    this.moveInto(st, this.game.player.inv, 0, 36, true); this.tieInto(st, this.game.player.inv);
    this.giveBack(st);
  }

  craftingScreen(size, title) {
    // built once and shown again while nothing it was built from changed (Leif 2026-11-30: "the inventory takes a
    // while to open; it should be instant"): the same DOM, the same player preview (its GL context and shaders), only
    // the slots whose stacks changed are redrawn
    const cacheKey = [title, this.game.player.mode, this.game.player.skinSeed || 0, RECIPES.length, this._iconEpoch | 0].join('|');
    const cc = (this._craftCache ||= {})[size];
    if (cc && cc.p === this.game.player && cc.key === cacheKey) return this.reshowCraft(cc);
    if (cc) { cc.scr.preview?.dispose?.(); this._craftCache[size] = null; }
    const p = this.game.player, w = size, grid = new Array(w * w).fill(null), out = [null];
    const panel = $('div', 'panel'), redraws = [];
    const top = $('div', 'craft-row');
    const recompute = () => { out[0] = craftResult(grid, w); outEl.redraw(); };   // crafted gear carries its material (stack.mat)
    const g = this.grid(grid, 0, w * w, w, null, recompute);
    const outEl = $('div', 'grid out'); const oslot = this.slotEl(null, 'big'); outEl.appendChild(oslot);
    outEl.redraw = () => this.fillSlot(oslot, out[0]);
    const craftOnce = () => {
      const res0 = out[0]; if (!res0) return null;
      const { rawGrid, craftCost, ...res } = res0;
      // crafting enchanted things costs a few levels (enchant.js craftEnchant); not enough: nothing is made
      if (craftCost && p.mode !== 'creative') { if ((p.level | 0) < craftCost) { this.toast?.(`Needs ${craftCost} levels of experience`); return null; } p.spendLevels ? p.spendLevels(craftCost) : (p.level -= craftCost); }
      // one unit from every slot; a book stack or bundle gives its top unit (recipes.js consumeGrid, Leif: stacks in crafting)
      const taken = consumeGrid(grid, !!rawGrid), used = taken.length;
      // papers that go into a book live on inside it (Leif: "a book made from lore notes contains them")
      const kept = famOf(res.id) === 'books' ? taken.filter(g => g && famOf(g.id) === 'papers' && (ITEMS[g.id].name !== 'paper' || Object.keys(g).some(k => k !== 'id' && k !== 'n'))) : [];
      // a bookshelf keeps the books it was made of when any is more than a plain book (shelves.js placedShelf)
      const bookUnits = isPlainShelf(res.id) ? taken.filter(g => g && famOf(g.id) === 'books') : [];
      const books = bookUnits.some(b => Object.keys(b).some(k => k !== 'id' && k !== 'n')) ? shelfFromBooks(bookUnits) : null;
      this.lostOk = (this.lostOk || 0) + used; this.ledger.used += used; this.ledger.made += res.n;
      this.game.events?.emit('craft', res.id, res.n);
      const maker = ITEMS[res.id].durability && this.game.playerName && !res.by ? { by: this.game.playerName } : {};   // tools and armour remember who made them (a repaired one keeps its maker)
      return { ...res, ...(kept.length ? { papers: kept } : {}), ...(books ? { books } : {}), ...(ITEMS[res.id].durability && res.dmg === undefined ? { dmg: 0 } : {}), ...maker };
    };
    // the result slot: a click takes one craft onto the hand, shift crafts as many as the inventory can hold
    const take = (e) => this.watch('craft' + (e.shiftKey ? '+shift' : ''), () => {
      if (!out[0]) return;
      if (e.shiftKey) {
        let guard = 64;
        while (out[0] && guard-- && this.roomFor(out[0]) >= out[0].n) { const m = craftOnce(); if (!m) break; this.stowCrafted(m); recompute(); }
      } else {
        const r = out[0];
        if (this.cursor && famOf(r.id) === 'books' && grid.some(g => g && famOf(g.id) === 'papers' && ITEMS[g.id].name !== 'paper')) return;   // a book with papers inside is its own: an empty hand takes it
        const { rawGrid: _rg, craftCost: _cc, ...rr } = r;
        if (this.cursor && (this.cursor.id !== r.id || !sameExtra(this.cursor, { ...rr, ...(ITEMS[r.id].durability ? { dmg: 0 } : {}) }) || this.cursor.n + r.n > (ITEMS[r.id].maxStack || 64))) return;
        const made = craftOnce(); if (!made) return;
        if (this.cursor) { mixInto(this.cursor, made, made.n); this.cursor.n += made.n; } else this.cursor = made;
        recompute();
      }
      this.clickSfx(); g.redraw(); this.refresh(); this.drawCursor();
    });
    oslot.onmousedown = (e) => { e.preventDefault?.(); if (e.button !== 1) take(e); };
    top.append(g, $('div', 'arrow', '&#10140;'), outEl);
    redraws.push(g.redraw, outEl.redraw);
    let armorSec = null;
    if (size === 2) {
      // each armour slot takes only its own piece (also for drags, number keys and shift-clicks)
      armorSec = this.grid(p.armor, 0, 4, 1, (s, k) => ITEMS[s.id].armor?.slot === k, () => { this.lastStats = null; }, 'armor-col');
      [...armorSec.children].forEach(el => el.classList.add('armor-slot'));
      redraws.push(armorSec.redraw);
      const off = this.grid(p.offhand, 0, 1, 1, null, null, 'offhand');
      redraws.push(off.redraw); armorSec.appendChild(off);
    }
    const head = $('div', 'craft-head');
    if (armorSec) { const pv = $('div', 'avatar'); pv.innerHTML = `<div class="av-head"></div><div class="av-body"></div><div class="av-legs"></div>`; head.append(armorSec, pv); }
    const craftBox = $('div', 'craft-box'); craftBox.append($('div', 'label', title), top); head.appendChild(craftBox);
    panel.append(head, this.playerInvSection(redraws));
    const fxp = size === 2 ? this.fxPanelEl() : null;   // the player's own inventory: active effects listed on the left
    if (size === 2 && p.mode === 'creative') {   // back to the creative tabs
      const b = $('div', 'slot book-btn creative-btn'); b.appendChild(Object.assign($('img'), { src: this.icon(BY_NAME.grass ?? 1) }));
      b.onmousedown = (e) => { e.preventDefault(); this.creativeScreen(); }; head.appendChild(b);
    }
    let holder = panel; if (fxp) { holder = $('div', 'inv-holder'); holder.append(fxp.el, panel); }
    const arrs = this.buildArrs, scr = this.show(holder);
    let shownEl = holder, pulse = null;
    // the recipe book: everything this grid can make that you have met an ingredient of; a click lays it out
    // (its list is drawn when it is first opened, not with every inventory)
    { const ents = craftEntries(w), bk = this.recipeBookEl(ents, { lazy: true, station: () => grid, apply: (e) => { this.layOut(e.r, grid, w); recompute(); g.redraw(); } }); bk.el.classList.add('hidden');
      const bookBtn = $('div', 'slot book-btn'); bookBtn.appendChild(Object.assign($('img'), { src: this.icon(BY_NAME.book) }));
      bookBtn.onmousedown = (e) => { e.preventDefault(); bk.el.classList.toggle('hidden'); bookBtn.classList.remove('pulse'); if (!bk.el.classList.contains('hidden')) bk.draw(); this.lastSfx = 0; this.clickSfx('page'); };   // the recipe book turns a page
      pulse = () => { if (ents.some(e => p.recipesNew?.has?.(entryKey(e)))) bookBtn.classList.add('pulse'); if (!bk.el.classList.contains('hidden')) bk.draw(); };   // pulses until opened
      pulse(); head.appendChild(bookBtn);
      const wrapBook = $('div', 'inv-holder'); wrapBook.append(bk.el); const par = holder.parentElement; if (holder === panel && par?.insertBefore) { par.insertBefore(wrapBook, holder); wrapBook.appendChild(panel); shownEl = wrapBook; } else if (holder !== panel) holder.insertBefore?.(bk.el, holder.firstChild);
      scr.recipeBook = bk; }
    if (fxp) { scr.fxPanel = fxp.draw; fxp.draw(effectRows(p.fx, (this.fxMax ||= {}))); }
    scr.redraw = () => redraws.forEach(f => f());
    // the player preview: the player model in the avatar box turning to follow the pointer (src/mobs/art/preview.js;
    // loaded on demand so the mob art installs after the mob packages, not when the UI loads)
    if (armorSec) {
      const pv = head.querySelector('.avatar');
      const PlayerPreview = SERVICES.playerPreview;
      if (PlayerPreview && pv) { try { scr.preview = new PlayerPreview(pv, { seed: p.skinSeed || 0 }); } catch (err) { console.warn('player preview', err); } }
      const tick0 = scr.tick; scr.tick = () => { tick0?.(); scr.preview?.draw(this.mx, this.my); };
    }
    scr.quickMove = (arr, i, src = arr, si = i) => {
      const s = arr[i]; if (!s) return;
      if (src === p.inv) this.invQuickMove(arr, i, src, si, size === 2);
      else { const left = this.toInv(s); if (!left) arr[i] = null; if (src === grid) recompute(); if (src === p.armor) this.lastStats = null; }
    };
    scr.own = size === 2;   // the player's own inventory (bundle shortcuts)
    // the preview stays alive with the cached screen (dropped when the screen is rebuilt)
    scr.onClose = () => { for (let i = 0; i < grid.length; i++) { const s = grid[i]; grid[i] = null; this.giveBack(s); } out[0] = null; };
    this._craftCache[size] = { p, key: cacheKey, scr, el: shownEl, arrs: arrs ? [...arrs] : [], opened: () => { pulse?.(); if (fxp) fxp.draw(effectRows(p.fx, (this.fxMax ||= {}))); } };
  }
  reshowCraft(cc) {
    this.buildArrs = new Set(cc.arrs);
    const s = this.show(cc.el); cc.scr.el = s.el; this.screen = cc.scr;
    cc.scr.redraw(); cc.opened();
    return cc.scr;
  }
  inventory() { if (this.game.player.mode === 'creative') this.creativeScreen(); else this.craftingScreen(2, 'Crafting'); }
  // first id of each key that the player actually holds enough of; null when the recipe cannot be laid out
  recipePlan(r, w) {
    const inv = this.game.player.inv, have = {};
    // loose stacks and what lies in bundles, pouches, baskets and book stacks (Leif: the book pulls from them)
    const walk = (s) => { if (!s || s.ench) return; if (Array.isArray(s.items)) s.items.forEach(walk); else have[s.id] = (have[s.id] || 0) + s.n; };
    for (const s of inv) walk(s);
    const need = [];
    if (r.shapeless) r.shapeless.forEach((k, i) => need.push([i % w, Math.floor(i / w), k]));
    else r.pattern.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ' ') need.push([x, y, r.key[ch]]); }));
    const plan = [];
    for (const [x, y, k] of need) {
      const opts = Array.isArray(k) ? k : [k];
      const id = opts.find(o => (have[o] || 0) > 0);
      if (id === undefined) return null;
      have[id]--; plan.push([x, y, id]);
    }
    return plan;
  }
  canLayOut(r, w) { return !!this.recipePlan(r, w); }
  layOut(r, grid, w) {
    const p = this.game.player;
    for (let i = 0; i < grid.length; i++) if (grid[i]) { const st = grid[i]; grid[i] = null; this.giveBack(st); }
    const plan = this.recipePlan(r, w); if (!plan) return;
    for (const [x, y, id] of plan) {
      const i = y * w + x, u = p.takeOne ? p.takeOne(id) : (p.take(id, 1), { id, n: 1 }); if (!u) continue;   // each unit keeps its data
      if (grid[i] && sameExtra(grid[i], u)) grid[i].n++; else if (grid[i]) this.giveBack(u); else grid[i] = u;
    }
    this.game.ui?.refresh?.();
  }

  // ---------- the recipe book (src/recipebook.js): tabs, search, 'can make now', click to fill, missing in red ----------
  recipeBookEl(entries, o = {}) {
    const p = this.game.player, el = $('div', 'rbook'), tabs = $('div', 'rb-tabs'), list = $('div', 'rb-list'), search = $('input', 'rb-search');
    search.placeholder = 'Search'; search.spellcheck = false; search.addEventListener?.('keydown', e => { if (e.key !== 'Escape') e.stopPropagation?.(); });
    const st = (this.rbState ||= { tab: 'All', craftableOnly: false });
    const only = $('button', 'btn small rb-only tog', '');
    const draw = () => {
      tabs.innerHTML = ''; for (const c of CATS) { const t = $('button', 'btn small rb-tab' + (st.tab === c ? ' on' : ''), esc(c)); t.onclick = () => { st.tab = c; draw(); }; tabs.appendChild(t); }
      only.textContent = st.craftableOnly ? 'Can make now: ON' : 'Can make now: OFF';
      const have = haveOf(p.inv, p.offhand, ...(o.station ? [o.station()] : []));
      const rows = bookList(entries, { seenIds: p.seen, known: p.known, have, tab: st.tab, query: search.value || '', craftableOnly: st.craftableOnly });
      list.innerHTML = '';
      for (const e of rows.slice(0, 240)) {
        const isNew = p.recipesNew?.has?.(entryKey(e));
        const cell = this.slotEl({ id: e.out, n: e.n }, 'rb-entry' + (e.ok ? '' : ' cant') + (isNew ? ' new' : ''));
        cell.onmouseenter = () => {
          if (p.recipesNew?.delete?.(entryKey(e))) cell.classList.remove('new');   // seen now
          const L = [{ text: e.name + (e.n > 1 ? ` ×${e.n}` : ''), color: '#ffe08a' }, ...e.parts.map(g => ({ text: `${g.got >= g.n ? '✓' : '✗'} ${g.n} × ${g.ids.slice(0, 3).map(id => ITEMS[id]?.display || '?').join(' or ')}${g.ids.length > 3 ? ' or …' : ''}`, color: g.got >= g.n ? '#7cf07c' : '#ff6a5a' }))];
          if (e.effects?.length) L.push({ text: 'Eating gives: ' + e.effects.join(', '), color: '#e8c070' });
          if (e.fuel?.length) L.push({ text: 'Fuel: ' + e.fuel.map(id => ITEMS[id]?.display).join(', '), dim: true });
          this.tooltip.innerHTML = renderLines(L); this.tooltip.style.display = 'block'; this.placeTip();
        };
        cell.onmouseleave = () => this.hideTip(true);
        cell.onmousedown = (ev) => { ev.preventDefault?.(); if (o.apply) { this.watch('book', () => o.apply(e)); this.clickSfx('page'); this.refresh(); draw(); } };
        list.appendChild(cell);
      }
      if (!rows.length) list.appendChild($('div', 'dim rb-empty', st.craftableOnly ? 'Nothing you can make right now.' : 'Hold an ingredient to learn what it makes.'));
    };
    only.onclick = () => { st.craftableOnly = !st.craftableOnly; draw(); };
    search.oninput = draw;
    const head = $('div', 'rb-head'); head.append(search, only);
    el.append(tabs, head, list); if (!o.lazy) draw();
    return { el, draw };
  }
  // the cooking pot (kitchen package) gets the same recipe book: named dishes, what goes in, what eating them gives
  hookPotBook() {
    const f = UI_SCREENS.kitchen_pot; if (!f || f.withBook) return;
    const ui = this, w = function (game, be, ...rest) { const r = f.call(this, game, be, ...rest); if (ui.screen && be?.slots) ui.attachRecipeBook(ui.screen, potEntries(), { station: () => be.slots, apply: (e) => { ui.fillFrom(e, be.slots, 0, POT_ING_SLOTS); ui.screen?.redraw?.(); } }); return r; };
    w.withBook = true; w.audioOpen = f.audioOpen; UI_SCREENS.kitchen_pot = w;
  }
  // classic unlocking: collecting a thing (or making it) unlocks every recipe it is part of, with a toast; the first
  // check on a save only marks what is already open (no flood of toasts)
  checkUnlocks(p) {
    const sig = (p.seen?.size || 0) + '|' + (p.known?.size || 0); if (sig === this.unlockSig) return; this.unlockSig = sig;
    p.recipesNew ||= new Set();
    if (!p.recipesDone) { p.recipesDone = new Set(); newlyUnlocked(p.recipesDone, p.seen, p.known); return; }
    const fresh = newlyUnlocked(p.recipesDone, p.seen, p.known); if (!fresh.length) return;
    for (const e of fresh) p.recipesNew.add(entryKey(e));
    this.recipeToast(fresh);
    for (const b of this.root?.querySelectorAll?.('.book-btn') || []) b.classList?.add('pulse');
  }
  // 'New Recipes Unlocked!' top right with the items' icons; more unlocks soon after join the same toast
  recipeToast(entries) {
    const box = this.hud?.querySelector?.('.adv-toasts'); if (!box) return;
    let t = this.rtoast; const now = performance.now();
    if (!t || now - this.rtoastAt > 4000 || !t.parentElement) {
      t = this.rtoast = $('div', 'adv-toast recipe-toast', '<div><div class="ah">New Recipes Unlocked!</div><div class="ri"></div></div>'); box.appendChild?.(t); this.rtoastN = 0;
      setTimeout(() => t.classList.add('out'), 5000); setTimeout(() => { t.remove(); if (this.rtoast === t) this.rtoast = null; }, 5600);
    }
    this.rtoastAt = now;
    const ri = t.querySelector?.('.ri'); if (!ri) return;
    for (const e of entries) { this.rtoastN++; if (this.rtoastN <= 6) ri.innerHTML += `<img src="${this.icon(e.out)}" title="${esc(e.name)}">`; }
    const more = t.querySelector?.('.rmore'); if (this.rtoastN > 6) { if (more) more.textContent = `+${this.rtoastN - 6}`; else ri.innerHTML += `<span class="rmore">+${this.rtoastN - 6}</span>`; }
    this.lastSfx = 0; this.clickSfx('page');
  }
  // a recipe book button and its panel at the left of a screen's panel
  attachRecipeBook(scr, entries, o = {}) {
    const book = this.recipeBookEl(entries, { lazy: true, ...o }); book.el.classList.add('hidden');   // the list is drawn when the book opens
    const btn = $('div', 'slot book-btn'); btn.appendChild(Object.assign($('img'), { src: this.icon(BY_NAME.book) }));
    btn.onmousedown = (e) => { e.preventDefault?.(); book.el.classList.toggle('hidden'); btn.classList.remove('pulse'); if (!book.el.classList.contains('hidden')) book.draw(); this.lastSfx = 0; this.clickSfx('page'); };
    if (entries.some(e => this.game.player.recipesNew?.has?.(entryKey(e)))) btn.classList.add('pulse');   // something new in here
    const panel = scr.el.children?.[0]; if (panel) { if (scr.el.insertBefore) { const holder = $('div', 'inv-holder'); scr.el.insertBefore(holder, panel); holder.append(book.el, panel); } if (panel.insertBefore) panel.insertBefore(btn, panel.firstChild); else panel.appendChild(btn); }
    const old = scr.redraw; scr.redraw = () => { old?.(); if (!book.el.classList.contains('hidden')) book.draw(); };
    scr.recipeBook = book; return book;
  }
  // move what a recipe needs from the inventory into station slots (furnace input, pot ingredients)
  fillFrom(entry, slots, from, to) {
    const p = this.game.player;
    for (const g of entry.groups) {
      let need = g.n;
      for (const id of g.ids) {
        while (need > 0 && p.count(id) > 0) {
          let i = -1; for (let k = from; k < to; k++) if (slots[k] && slots[k].id === id && slots[k].n < (ITEMS[id].maxStack || 64)) { i = k; break; }
          if (i < 0) for (let k = from; k < to; k++) if (!slots[k]) { i = k; break; }
          if (i < 0) return;
          const u = p.takeOne ? p.takeOne(id) : (p.take(id, 1), { id, n: 1 }); if (!u) break;   // out of bundles too, with its data
          if (slots[i]) { mixInto(slots[i], u, 1); slots[i].n++; } else slots[i] = u; need--;
        }
        if (need <= 0) break;
      }
    }
  }
  // ---------- piles (src/pile.js) ----------
  // stacks nobody has room for: into a pile by the feet (counted as leaving the slots); a plain drop only when no pile can stand anywhere
  overflow(stacks) {
    const list = stacks.filter(s => s && s.n > 0); if (!list.length) return;
    const things = list.reduce((a, s) => a + leafCount(s), 0);
    if (this.game.stash?.(list.map(s => ({ ...s })))) { this.lostOk = (this.lostOk || 0) + things; this.ledger.piled = (this.ledger.piled || 0) + things; return; }
    for (const s of list) this.dropOut(s, s.n);
  }
  // a pile is shown with a small cue: its icon falling into place
  pileNotice() {
    if (!this.hud?.appendChild || BY_NAME.pile === undefined) return;
    const t = $('div', 'toast pile-toast', `<img src="${this.icon(BY_NAME.pile)}">▼`); this.hud.querySelector('.toasts')?.appendChild(t);
    setTimeout(() => t.classList.add('out'), 3000); setTimeout(() => t.remove(), 3700);
  }
  // after a load (and when rules change): every bundle holds one family, no stack is over its size; whatever comes
  // out goes back into the inventory, the rest into a pile at the feet. Nothing stays hidden, nothing is lost.
  tidyStacks(arrs) {
    const out = [];
    const fix = (arr) => {
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i]; if (!s) continue;
        if (this.isBundle(s)) { out.push(...splitMixed(s)); if (!s.items?.length) { /* an empty bundle stays a bundle */ } continue; }
        const max = ITEMS[s.id]?.maxStack || 64;
        while (s.n > max) { const k = Math.min(max, s.n - max); out.push(this.takeTop(s, k)); }
      }
    };
    for (const a of arrs) if (a) fix(a);
    return out;
  }
  migrateInventory() {
    const p = this.game.player;
    return this.watch('migrate', () => {
      const out = this.tidyStacks([p.inv, p.armor, p.offhand]);
      if (!out.length) return 0;
      const left = [];
      for (const s of out) { const { id, n, ...ex } = s; const l = p.give(id, n, Object.keys(ex).length ? ex : null); if (l > 0) left.push({ ...s, n: l }); }
      this.overflow(left);
      this.refresh();
      return out.length;
    });
  }
  // a pile opens like a chest, a page of 27 at a time; arrows turn the pages; sort works on the whole pile; an
  // emptied pile disappears when closed
  pileScreen(be, x, y, z) {
    const items = be.items || (be.items = []); tidyPile(be);
    const panel = $('div', 'panel pile'), redraws = [];
    let page = 0, g = null;
    const pages = () => Math.max(1, Math.ceil(items.length / PILE_PAGE));
    const nav = $('div', 'pile-nav'), prev = $('div', 'slot pile-pg', '◀'), next = $('div', 'slot pile-pg', '▶'), num = $('span', 'pile-num');
    const holder = $('div', 'pile-grid');
    const grow = () => { if (items.slice(-PILE_PAGE).every(Boolean)) items.push(...new Array(PILE_PAGE).fill(null)); };   // always room for one more
    const build = () => {
      grow(); page = Math.max(0, Math.min(page, pages() - 1));
      holder.innerHTML = ''; g = this.grid(items, page * PILE_PAGE, PILE_PAGE, 9, null, grow); holder.appendChild(g);
      (this.watchArrs ||= new Set()).add(items);
      num.textContent = pages() > 1 ? `${page + 1}/${pages()}` : '';
      prev.style.visibility = page > 0 ? 'visible' : 'hidden'; next.style.visibility = page < pages() - 1 ? 'visible' : 'hidden';
    };
    prev.onmousedown = (e) => { e.preventDefault?.(); page--; build(); this.clickSfx(); };
    next.onmousedown = (e) => { e.preventDefault?.(); page++; build(); this.clickSfx(); };
    const sort = this.sortButton(() => { this.sortRange(items, 0, items.length); build(); });
    nav.append(prev, num, next, sort);
    const head = $('div', 'inv-head'); head.append($('div', 'label', ''), nav);
    panel.append(head, holder, this.playerInvSection(redraws));
    build();
    const scr = this.show(panel);
    scr.redraw = () => { g?.redraw(); redraws.forEach(f => f()); };
    scr.pools = [items];
    scr.quickMove = (arr, i, src = arr) => {
      const s = arr[i]; if (!s) return;
      if (src === items) { if (!this.toInv(s)) arr[i] = null; return; }
      this.moveInto(s, items, 0, items.length, true); this.tieInto(s, items);
      while (s.n > 0) { let j = items.indexOf(null); if (j < 0) { j = items.length; items.push(...new Array(PILE_PAGE).fill(null)); } items[j] = { ...s }; s.n = 0; }
      arr[i] = null; build();
    };
    scr.onClose = () => { tidyPile(be); if (pileEmpty(be)) this.game.removePile?.(x, y, z); };
    this.game.audio?.play?.('chest');
  }
  // where the last death pile lies: an arrow by the hotbar turns toward it, with the distance
  deathArrow() {
    const g = this.game, dp = g.meta?.deathPile, p = g.player;
    let el = this.arrowEl;
    const show = dp && p && !p.dead && (g.world?.dim ?? 0) === dp.dim;
    if (!show) { if (el) el.style.display = 'none'; return; }
    const id = g.world?.get?.(dp.x, dp.y, dp.z);
    if (id >= 0 && id !== BY_NAME.pile) { g.meta.deathPile = null; if (el) el.style.display = 'none'; return; }   // emptied: done
    const dx = dp.x + 0.5 - p.pos.x, dz = dp.z + 0.5 - p.pos.z, dist = Math.hypot(dx, dz);
    if (!el) { el = this.arrowEl = $('div', 'death-arrow', '<span class="a">▲</span><span class="d"></span>'); this.hud.appendChild?.(el); }
    if (dist < 2) { el.style.display = 'none'; return; }
    const fx = -Math.sin(p.yaw || 0), fz = -Math.cos(p.yaw || 0), rx = Math.cos(p.yaw || 0), rz = -Math.sin(p.yaw || 0);
    const rel = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
    el.style.display = 'flex';
    const a = el.querySelector?.('.a'), d = el.querySelector?.('.d');
    if (a) a.style.transform = `rotate(${rel}rad)`; if (d) d.textContent = Math.round(dist);
  }
  // one chest (27 slots) or a double chest: stores = [left, right], each the 27 slots of its own block entity
  // opts.accepts: a family name (a pantry shelf takes only 'food'); things of it, and containers of it, go in
  chestScreen(contents, title = 'Chest', opts = {}) {
    this._boxOpen = true;   // close() backs the world up to the server
    const stores = Array.isArray(contents[0]) ? contents : [contents];
    const fits = opts.accepts ? Object.assign((st) => { const f = famOf(st.id), d = ITEMS[st.id]; return f === opts.accepts || d?.holds === opts.accepts || (opts.accepts === 'food' && (d?.basket || (d?.crate && (st.items || []).every(b => (b.items || []).every(x => famOf(x.id) === 'food'))))) || (opts.accepts === 'books' && (d?.bookStack || d?.folio)); }, { bundles: true }) : null;   // grouping and pouring work on it too
    { // old mixed bundles and oversized stacks in the chest: what comes out goes into the chest's free slots, else a pile
      const out = this.tidyStacks(stores), left = [];
      for (const s of out) { let l = s.n; for (const a of stores) { if (l <= 0) break; l = this.moveInto(s, a, 0, a.length); } if (l > 0) left.push({ ...s, n: l }); }
      if (left.length) this.overflow(left);
    }
    const panel = $('div', 'panel' + (stores.length > 1 ? ' double-chest' : '')), redraws = [];
    const gs = stores.map(arr => this.grid(arr, 0, arr.length, 9, fits, null, 'chest-part'));
    redraws.push(...gs.map(g => g.redraw));
    // the chest's own sort: both halves of a double chest as one
    const csort = this.sortButton(() => { if (stores.length === 1) this.sortRange(stores[0], 0, stores[0].length); else this.sortStores(stores); });
    const chead = $('div', 'inv-head'); chead.append($('div', 'label', title), csort); redraws.push(csort.redraw);
    panel.append(chead, ...gs, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.pools = stores;   // double-click gathers from the chest too
    scr.noTie = this.feedsMachine(contents);
    // into the chest: top up matching stacks in both halves first, then the first free slot (left half first)
    const intoChest = (s) => { for (const a of stores) this.moveInto(s, a, 0, a.length, true); for (const a of stores) this.tieInto(s, a); for (const a of stores) if (s.n) this.moveInto(s, a, 0, a.length); return s.n; };
    scr.quickMove = (arr, i, src = arr, si = i) => {
      const s = arr[i]; if (!s) return;
      if (!stores.includes(src) && fits && !fits(s)) return this.invQuickMove(arr, i, src, si, false);   // not for this shelf: hotbar <-> main as usual
      const left = stores.includes(src) ? this.toInv(s) : intoChest(s); if (!left) arr[i] = null;
    };
    scr.onClose = opts.onClose;
    this.game.audio.play('chest');
  }

  shelfScreen(slots, title, opts) { openShelf(this, slots, title, opts); }

  kilnScreen(k) {
    const panel = $('div', 'panel'), redraws = [], p = this.game.player;
    const slots = k.slots;
    const inG = this.grid(slots, 0, 1, 1), fuelG = this.grid(slots, 1, 1, 1, s => FUEL[s.id] !== undefined), outG = this.grid(slots, 2, 1, 1, OUT, () => payXp());
    // stored smelting XP is paid out as the output is taken (share of the stack taken)
    let had = slots[2]?.n || 0;
    const payXp = () => { const now = slots[2]?.n || 0; if (now < had && k.xp) { const x = now ? Math.floor(k.xp * (had - now) / had) : k.xp; if (x > 0) { (this.game.xpOrbs ? this.game.xpOrbs(x) : p.addXp(x)); k.xp -= x; } } had = now; };
    const flame = $('div', 'flame'), prog = $('div', 'prog');
    const mid = $('div', 'kiln-mid');
    const col = $('div', 'kiln-col'); col.append(inG, flame, fuelG);
    mid.append(col, prog, outG);
    // fuel left as a flame that burns down, cooking as an arrow that fills; both glow while the kiln works
    const gauges = () => {
      if ((slots[2]?.n || 0) > had) had = slots[2].n;
      const f = k.burnMax ? Math.max(0, Math.min(1, k.burn / k.burnMax)) : 0, pr = Math.max(0, Math.min(1, k.progress / (k.need || 200)));   // a great furnace needs less (src/magic/forge.js)
      flame.style.setProperty('--f', f); prog.style.setProperty('--p', pr);
      flame.classList.toggle('lit', f > 0); prog.classList.toggle('lit', pr > 0);
    };
    // a forge names itself (Hot kiln, Forge, Great furnace, Hellforge ...) with a meter to its next name and the block
    // that would help most (src/works/ui.js stationTitle); it follows the kiln as you build round it
    let kt = stationTitle(this, k.forge, 'Kiln'), ktSig = '';
    const titleUp = () => { const s = k.forge ? `${k.forge.nm}|${k.forge.m}|${k.forge.nx}` : ''; if (s !== ktSig) { ktSig = s; const t2 = stationTitle(this, k.forge, 'Kiln'); kt.replaceWith(t2); kt = t2; } };
    redraws.push(inG.redraw, fuelG.redraw, outG.redraw, gauges, titleUp);
    panel.append(kt, mid, this.playerInvSection(redraws));
    const scr = this.show(panel);
    this.attachRecipeBook(scr, smeltEntries(), { station: () => slots, apply: (e) => { this.fillFrom(e, slots, 0, 1); scr.redraw?.(); } });   // smelting: click puts the input in
    scr.redraw = () => redraws.forEach(f => f());
    // per frame: the gauges move; the slots are redrawn only when the kiln changed them (keeps hover and tooltips)
    let sig = '';
    scr.tick = () => { gauges(); titleUp(); const n = JSON.stringify(slots); if (n !== sig) { sig = n; inG.redraw(); fuelG.redraw(); outG.redraw(); } };
    scr.quickMove = (arr, i, src = arr, si = i) => {
      const s = arr[i]; if (!s) return; let left;
      if (src === slots) { left = this.toInv(s); if (!left) arr[i] = null; if (si === 2) payXp(); return; }
      if (SMELT[s.id] !== undefined) left = this.moveInto(s, slots, 0, 1);
      else if (Array.isArray(s.items) && smeltSource(s)) { if (slots[0]) return; slots[0] = s; arr[i] = null; return; }   // a bundle of ores smelts whole
      else if (FUEL[s.id] !== undefined) left = this.moveInto(s, slots, 1, 2);
      else return this.invQuickMove(arr, i, src, si, false);   // neither: hotbar <-> main, like classic
      if (!left) arr[i] = null;
    };
  }

  enchantScreen(bookshelves) {
    const panel = $('div', 'panel'), redraws = [], p = this.game.player, g = this.game;
    // classic ring count (2 away, two high, open space between); main.js passes its own count as a fallback
    const hit = g.target?.()?.hit;
    // the classic ring of shelves, each counted by its books (src/shelves.js): more and better books, a stronger table
    let ep = null;
    if (hit && g.world && ITEMS[g.world.get(hit.x, hit.y, hit.z)]?.ui === 'enchant') { ep = enchantPower(g, hit.x, hit.y, hit.z); bookshelves = Math.round(ep.power); }
    const slots = [null, null];
    let offers = [];
    const hall = hit && ep && SERVICES.works?.hall ? (() => { try { return SERVICES.works.hall(g, hit.x, hit.y, hit.z, ep); } catch (e) { console.error(e); return null; } })() : null;
    const opts = $('div', 'ench-opts');
    const lapIcon = this.icon(B.azurite);
    const reroll = () => {
      if (slots[0]) migrateStack(slots[0]);
      // the stack (its material sets enchantability) and the place's aura field (home-aura builder)
      let field = hit && g.aura?.at ? enchantFieldAt(g, hit.x, hit.y + 1, hit.z) : null;   // the field and the base around the table
      if (hall) field = hall.field(field);   // the hall round the ring: more shelves, crystal and relic shelves, the room (src/works)
      const grow = playerGrowth(p, ep?.magic || 0);   // Leif: power grows with play (what you enchanted, magic near, your level)
      offers = slots[0] && canTable(slots[0]) ? rollEnchants(slots[0], bookshelves, g.enchantSeed, luckField(growField(field, grow), ep?.luck)) : [];
      opts.innerHTML = '';
      for (let k = 0; k < 3; k++) {
        const o = offers.find(x => x.slot === k);
        if (!o) { opts.appendChild($('div', 'ench-btn off', '<span class="glyphs">&nbsp;</span>')); continue; }
        const can = p.mode === 'creative' || (p.level >= o.level && (slots[1]?.n || 0) >= o.cost);
        const lap = `<img src="${lapIcon}" style="height:1em;image-rendering:pixelated;vertical-align:middle">`.repeat(o.cost);
        const b = $('button', 'ench-btn' + (can ? '' : ' off'), `<span class="en">${esc(enchantName(o.hint.key, o.hint.lvl))}</span><span class="lap">${lap}</span><span class="cost">${o.level}</span>`);
        // the classic clue: one of the enchantments that will come, named only if this player has met it
        const h = o.hint, known = p.knownEnch?.has(h.key);
        const clue = `<span class="glyphs">${esc(o.glyphs)}</span>`;   // Leif: no "... and more": the rest stays a mystery (runes on hover)
        const en = b.querySelector('.en');
        if (en) { const plain = en.innerHTML; b.onmouseenter = () => { en.innerHTML = clue; }; b.onmouseleave = () => { en.innerHTML = plain; }; }
        b.onclick = () => {
          if (!can || !slots[0]) return;
          slots[0] = applyOffer(slots[0], o, BY_NAME.enchanted_book);
          // the last step of the forge chain: a strong thing enchanted in a place of power (src/magic/forge.js)
          if (hit && SERVICES.forge?.enchantStep) try { const pl = SERVICES.power?.at?.(g, hit.x + 0.5, hit.y + 1, hit.z + 0.5, p), fp = enchantFieldAt(g, hit.x, hit.y + 1, hit.z)?.power || 0; SERVICES.forge.enchantStep(slots[0], fp, pl, k2 => ENCH_BY_KEY[k2]?.max || 1, g.enchantSeed); } catch (e) { console.error(e); }
          if (p.mode !== 'creative') { p.spendLevels ? p.spendLevels(o.cost) : (p.level -= o.cost); slots[1].n -= o.cost; if (!slots[1].n) slots[1] = null; }
          g.enchantSeed = nextSeed(g.enchantSeed);
          for (const ek in slots[0].ench) p.knownEnch?.add(ek);
          p.pot ||= { v: 1, pts: 0, by: {} }; p.pot.ench = (p.pot.ench || 0) + 1;   // the table remembers your hand (enchant.js growthOf)
          g.audio.play('enchant'); g.events.emit('flag', 'enchanted');
          reroll(); scr.redraw(); this.refresh();
        };
        opts.appendChild(b);
      }
      // an empty book can be written here instead: one offer per kind this table can write (aura builder's
      // bookOffersAt); category glyph in its colour, rarity and quality glyphs, lapis and levels like the classic offers
      bopts.innerHTML = '';
      const empty = slots[0] && ITEMS[slots[0].id]?.name === 'book' && !slots[0].ench && !slots[0].book;
      const bo = empty && hit ? (bookOffersAt(g, hit.x, hit.y, hit.z, bookshelves, g.enchantSeed) || []) : [];
      for (const o of bo) {
        const can = p.mode === 'creative' || (p.level >= o.levels && (slots[1]?.n || 0) >= o.lapis);
        const bk = o.result?.book || {}, col = BOOK_KINDS[o.cat]?.color || '#c8c0b0';
        const lap = `<img src="${lapIcon}" style="height:1em;image-rendering:pixelated;vertical-align:middle">`.repeat(o.lapis);
        const b = $('button', 'ench-btn book-offer' + (can ? '' : ' off'), `<span class="en" style="color:${col}">${esc(BOOK_KINDS[o.cat]?.display || o.cat)} · ${['common', 'uncommon', 'rare', 'legendary'][bk.r | 0]} · ${['worn', 'fair', 'fine', 'masterwork'][bk.q | 0]}</span><span class="lap">${lap}</span><span class="cost">${o.levels}</span>`);
        b.onclick = () => {
          if (!can || !slots[0]) return;
          if (p.mode !== 'creative') { p.spendLevels ? p.spendLevels(o.levels) : (p.level -= o.levels); slots[1].n -= o.lapis; if (!slots[1].n) slots[1] = null; }
          if (slots[0].n > 1) { slots[0].n--; this.giveBack(o.result); } else slots[0] = o.result;   // one book of a stack is written
          g.enchantSeed = nextSeed(g.enchantSeed);
          g.audio.play('enchant'); g.events.emit('flag', 'book_written');
          reroll(); scr.redraw(); this.refresh();
        };
        bopts.appendChild(b);
      }
      weave();
    };
    const bopts = $('div', 'ench-opts book-opts');
    // rune-weave: the generated enchantment (Rust magic.rs via src/magic/wire.js), shaped by a catalyst; cost in levels + lapis
    const wopts = $('div', 'ench-opts weave-opts'); let catalyst = 0;
    const weave = () => {
      wopts.innerHTML = '';
      const st = slots[0], d = st && ITEMS[st.id];
      if (!MW.loaded() || !st || !d || ITEMS[st.id].name === 'enchanted_book' || !MW.mods().P.available()) return;
      const sel = $('select', 'weave-cat'); MW.catalysts().forEach((c, i) => { const op = $('option', '', esc(c)); op.value = i; sel.appendChild(op); }); sel.value = catalyst;
      sel.onchange = () => { catalyst = +sel.value; weave(); };
      const e = MW.previewEnchant(g, st, catalyst, 2, d), c = MW.enchantCost(e);
      if (!e) return;
      const can = p.mode === 'creative' || (p.level >= c.levels && (slots[1]?.n || 0) >= c.lapis);
      const b = $('button', 'ench-btn weave-offer' + (can ? '' : ' off'), `<span class="en">✦ ${esc(e.title)} · ${esc(e.primary)}${e.secondary ? '/' + esc(e.secondary) : ''}${e.forgotten !== null ? ' · Forgotten' : ''}</span> <span class="dim">${e.runes.map(r => r.glyph).join('')} potency ${e.potency} · instability ${e.instability}${e.curses.length ? ' · ' + e.curses.length + ' curse' : ''}${e.synergies.length ? ' · ' + esc(e.synergies[0].name) : ''} · ${c.levels} lv</span>`);
      b.onclick = () => {
        if (!can || !slots[0]) return;
        if (p.mode !== 'creative') { p.spendLevels ? p.spendLevels(c.levels) : (p.level -= c.levels); slots[1].n -= c.lapis; if (!slots[1].n) slots[1] = null; }
        MW.applyEnchant(g, slots[0], catalyst, 2, d);
        g.enchantSeed = nextSeed(g.enchantSeed); g.audio.play('enchant'); g.events.emit('flag', 'enchanted');
        reroll(); scr.redraw(); this.refresh();
      };
      const ab = $('button', 'ench-btn weave-abil', 'Abilities'); ab.onclick = () => this.abilityScreen(st);
      wopts.append(sel, b, ab);
    };
    const itemG = this.grid(slots, 0, 1, 1, s => enchantability(ITEMS[s.id]) > 0 || ITEMS[s.id].name === 'enchanted_book', reroll);
    const lapG = this.grid(slots, 1, 1, 1, s => s.id === B.azurite, reroll);
    // the table's lore, and your own level on a gilt plaque (the HUD shows no number; here it is what the offers cost against)
    const shelf = $('div', 'dim ench-power', `<img src="${this.icon(B.bookshelf)}" style="height:1.4em;image-rendering:pixelated;vertical-align:middle"> ${esc(tableLore(ep ? ep.power : bookshelves, ep?.luck || 0, playerGrowth(p, ep?.magic || 0)))}<span class="plvl" title="your level">${p.level | 0}</span>`);
    const row = $('div', 'ench-row'); const left = $('div', 'ench-left'); left.append(itemG, lapG); const col = $('div', 'ench-cols'); col.append(opts, bopts, wopts); row.append(left, col);
    redraws.push(itemG.redraw, lapG.redraw);
    if (hall?.rec?.S > 0) panel.append(stationTitle(this, hall.rec));   // a Study, a Library, a Holy hall ... and its meter
    panel.append(shelf, row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr) => {
      const s = arr[i]; if (!s) return; let l;
      if (src === slots) l = this.toInv(s);
      else if (s.id === B.azurite) l = this.moveInto(s, slots, 1, 2);
      else if (enchantability(ITEMS[s.id]) > 0 || ITEMS[s.id].name === 'enchanted_book') { if (slots[0]) return; slots[0] = tailCopy(s, 1); s.n--; l = s.n; }   // one item at a time
      else return this.invQuickMove(arr, i, src, i, false);
      if (!l) arr[i] = null; reroll();
    };
    scr.onClose = () => { for (const s of slots) this.giveBack(s); };
    reroll();
  }

  // abilities of a held/enchanted stack, and the tradition's ability tree for its school (Rust magic.rs; src/magic/wire.js)
  abilityScreen(stack = this.game.player.held?.()) {
    const g = this.game, panel = $('div', 'panel abilities'), m = MW.abilityModel(g, stack);
    panel.append($('h3', '', 'Abilities'));
    if (!m.ready) { panel.append($('div', 'dim', 'The weave is still waking…')); return this.show(panel); }
    const row = (a, extra = '') => $('div', 'abil-row', `<b>${esc(a.name)}</b> <span class="dim">${esc(a.kind)}${a.trigger ? ' · ' + esc(a.trigger) : ''} · ${esc(a.shape)} · ${a.cost} ${esc(a.resource)} · cd ${a.cooldown}s · power ${a.power}${a.mods.length ? ' · ' + esc(a.mods.join(', ')) : ''}${extra}</span>`);
    panel.append($('div', 'dim', stack?.pe ? `${esc(stack.pe.t)} · ${esc(m.school)}` : 'This item carries no woven enchantment.'));
    for (const a of m.own) panel.append(row(a));
    panel.append($('h4', '', `Tradition: ${esc(m.tradition || '—')}`));
    for (const a of m.tree) panel.append(row(a, a.prereq.length ? ` · needs #${a.prereq.join(', #')}` : ''));
    if (m.nearestRuin && m.nearestRuin.distance < 1e6) panel.append($('div', 'dim', `Nearest ruin: dynasty ${m.nearestRuin.index}, ${Math.round(m.nearestRuin.distance)} blocks`));
    return this.show(panel);
  }

  // two inputs and a name; the price is in levels and only shows as a number (X: too expensive)
  anvilScreen() {
    const g = this.game, p = g.player, panel = $('div', 'panel'), redraws = [];
    const slots = [null, null], out = [null];
    let res = null;
    const name = $('input', 'anvil-name'); name.maxLength = 30; name.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });   // Esc still closes
    const cost = $('div', 'anvil-cost');
    const recompute = () => {
      for (const s of slots) migrateStack(s);
      res = slots[0] ? anvilCombine(slots[0], slots[1], name.value === (slots[0].name || '') ? undefined : name.value, p.mode === 'creative') : null;
      out[0] = res && !res.tooExpensive && (p.level >= res.cost || p.mode === 'creative') ? res.result : null;
      cost.textContent = res ? (res.tooExpensive ? '✕' : res.cost) : '';
      cost.className = 'anvil-cost' + (res && (res.tooExpensive || (p.level < res.cost && p.mode !== 'creative')) ? ' bad' : '');
      outG.redraw();
    };
    name.oninput = recompute;
    const a = this.grid(slots, 0, 1, 1, null, () => { if (slots[0] && !name.value) name.value = slots[0].name || ''; recompute(); });
    const b = this.grid(slots, 1, 1, 1, null, recompute);
    const outG = this.grid(out, 0, 1, 1, PREVIEW);
    // the result is taken onto the hand (shift: straight into the inventory); inputs are used up
    [...outG.children][0].onmousedown = (e) => {
      e.preventDefault?.(); if (!out[0] || e.button === 1 || this.cursor || (e.shiftKey && this.roomFor(out[0]) < out[0].n)) return;
      this.watch('anvil', () => {
        const r = out[0], mended = (r.dmg ?? 0) < (slots[0]?.dmg ?? 0), used = (slots[0]?.n || 0) + (slots[1] ? Math.min(slots[1].n, res.use || 0) : 0);
        this.lostOk = (this.lostOk || 0) + used; this.ledger.used += used; this.ledger.made += r.n;
        if (p.mode !== 'creative') { if (p.spendLevels) p.spendLevels(res.cost); else p.level -= res.cost; }
        slots[0] = null;
        if (slots[1]) { slots[1].n -= res.use; if (slots[1].n <= 0) slots[1] = null; }
        out[0] = null;
        if (mended && g.aura?.at) imbue(r, g.aura.at(p.pos.x, p.pos.y + 1, p.pos.z), 0.5);   // mended here: takes a little of the place
        if (e.shiftKey) this.giveBack(r); else this.cursor = r;
      });
      name.value = ''; g.audio.play('enchant'); g.events.emit('anvil');
      a.redraw(); b.redraw(); recompute(); this.drawCursor(); this.refresh();
    };
    const row = $('div', 'craft-row'); row.append(a, $('div', 'arrow', '+'), b, $('div', 'arrow', '&#10140;'), outG, cost);
    redraws.push(a.redraw, b.redraw, outG.redraw);
    panel.append(name, row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr) => { const st = arr[i]; if (!st) return; const l = src === slots ? this.toInv(st) : this.moveInto(st, slots, slots[0] ? 1 : 0, 2); if (!l) arr[i] = null; recompute(); };
    scr.onClose = () => { for (const st of slots) this.giveBack(st); };
  }
  // two of the same (merge + repair) or one: every enchantment but curses comes off, some experience comes back
  grindstoneScreen() {
    const g = this.game, p = g.player, panel = $('div', 'panel'), redraws = [];
    const slots = [null, null], out = [null];
    let res = null;
    const recompute = () => { for (const s of slots) migrateStack(s); res = slots[0] || slots[1] ? grind(slots[0], slots[1]) : null; out[0] = res?.result || null; outG.redraw(); };
    const ok = s => !!s.ench || !!ITEMS[s.id]?.durability;
    const inA = this.grid(slots, 0, 1, 1, ok, recompute), inB = this.grid(slots, 1, 1, 1, ok, recompute);
    const outG = this.grid(out, 0, 1, 1, PREVIEW);
    [...outG.children][0].onmousedown = (e) => {
      e.preventDefault?.(); if (!out[0] || e.button === 1 || this.cursor || (e.shiftKey && this.roomFor(out[0]) < out[0].n)) return;
      this.watch('grind', () => {
        const r = out[0]; let used = 0;
        for (let k = 0; k < 2; k++) if (slots[k]) { slots[k].n -= 1; used++; if (slots[k].n <= 0) slots[k] = null; }
        this.lostOk = (this.lostOk || 0) + used; this.ledger.used += used; this.ledger.made += r.n;
        out[0] = null;
        if (e.shiftKey) this.giveBack(r); else this.cursor = r;
      });
      if (res.xp) (this.game.xpOrbs ? this.game.xpOrbs(res.xp) : p.addXp(res.xp));
      g.audio.play('kiln'); g.events.emit('grind');
      inA.redraw(); inB.redraw(); recompute(); this.drawCursor(); this.refresh();
    };
    const col = $('div', 'ench-left'); col.style.flexDirection = 'column'; col.append(inA, inB);
    const row = $('div', 'craft-row'); row.append(col, $('div', 'arrow', '&#10140;'), outG);
    redraws.push(inA.redraw, inB.redraw, outG.redraw);
    panel.append(row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr) => { const st = arr[i]; if (!st) return; const l = src === slots ? this.toInv(st) : ok(st) ? this.moveInto(st, slots, slots[0] ? 1 : 0, 2) : st.n; if (!l) arr[i] = null; recompute(); };
    scr.onClose = () => { for (const st of slots) this.giveBack(st); };
  }
  // no words from the folk: just what they want and what they give (plus leadership honours, credit & commissions)
  tradeScreen(v) {
    const g = this.game, p = g.player, panel = $('div', 'panel trade'), redraws = [];
    const list = $('div', 'trade-list');
    const roman = n => ['', 'I', 'II', 'III', 'IV', 'V'][n] || String(n);
    const draw = () => {
      list.innerHTML = '';
      const stage = v._respectStage || 0, grateful = v._grateful || 0;
      const sid = v.sid || null;
      const debt = sid ? debtOf(g, sid) : 0, cLim = sid ? creditLimit(g, sid) : 0;
      const allOffers = [...(v.offers || []), ...(v._extraOffers || [])];
      allOffers.forEach((o) => {
        MW.tradeStock(g, v, o, allOffers.indexOf(o), ITEMS[o.take.id]?.maxStack);
        const cost = MW.tradeCost(price(o, v.rep || 0, o.hero || 0, { stage, grateful }), o, v), out = o.uses >= o.max;
        const outN = takeAmount(o, stage, grateful);
        const isEmerald = BY_NAME.lumen_shard !== undefined && o.give.id === BY_NAME.lumen_shard;
        const have1 = p.count(o.give.id), short = Math.max(0, cost - have1);
        const onCredit = !out && isEmerald && short > 0 && canUseCredit(g, sid, short);
        const tag = o.specialTag ? ` special-${o.specialTag}` : '';
        const row = $('div', 'trade-row' + (out ? ' out' : '') + tag + (onCredit ? ' credit' : ''));
        const takeStack = outN === o.take.n ? o.take : { ...o.take, n: outN };
        row.append(this.slotEl({ id: o.give.id, n: cost }), ...(o.give2 ? [this.slotEl(o.give2)] : []), $('div', 'arrow', out ? '&#10006;' : '&#10140;'), this.slotEl(takeStack));
        if (o.specialTag) {
          const badge = { saved: '★', deed: '⚔', leader: '♛', caravan: '◈' }[o.specialTag] || '★';
          row.append($('span', 'trade-tag', badge));
        }
        if (onCredit) row.append($('span', 'trade-credit-note', `+${short} credit`));
        row.onclick = () => {
          if (out || (o.give2 && p.count(o.give2.id) < o.give2.n)) { g.audio.play('click'); return; }
          const curHave = p.count(o.give.id), curShort = Math.max(0, cost - curHave);
          if (curShort > 0) {
            if (!(isEmerald && canUseCredit(g, sid, curShort))) { g.audio.play('click'); return; }
            if (curHave > 0) p.take(o.give.id, curHave);
            recordDebt(g, sid, curShort);
          } else {
            p.take(o.give.id, cost);
          }
          if (o.give2) p.take(o.give2.id, o.give2.n);
          const ench = o.take.ench ?? o.ench;   // offers keep the enchantment on the item (or on the offer, older saves)
          const bought = { ...o.take, n: outN, ...(ench ? { ench: { ...ench } } : {}) };
          this.giveBack(stampBought(migrateStack(bought), v, o));
          o.uses++; v.xp = (v.xp || 0) + (o.xp || 2); v.rep = (v.rep || 0) + 1; { const tx = 3 + Math.floor(Math.random() * 4); this.game.xpOrbs ? this.game.xpOrbs(tx) : p.addXp(tx); }   // classic: 3-6 XP per trade
          g.events.emit('trade', v, o);
          g.entities.villagerLevel?.(v);
          g.audio.play('pop'); draw(); this.refresh();
        };
        list.appendChild(row);
      });
      // Commissions (B.8): order or collect a named masterwork item
      const comm = activeCommission(g, v);
      if (comm) {
        const ready = (g.ticks | 0) >= comm.due;
        const cRow = $('div', 'trade-row trade-comm' + (ready ? ' ready' : ' out'));
        cRow.append($('span', 'trade-comm-txt', ready ? `♛ Collect: ${comm.name}` : `⏳ Crafting: ${comm.name}`));
        if (ready) cRow.onclick = () => { if (collectCommission(g, v)) { draw(); this.refresh(); } };
        list.appendChild(cRow);
      } else {
        const bp = commissionBlueprint(v, stage);
        if (bp && BY_NAME.lumen_shard !== undefined) {
          const cRow = $('div', 'trade-row trade-comm');
          cRow.append(this.slotEl({ id: BY_NAME.lumen_shard, n: bp.cost }), $('div', 'arrow', '&#10140;'), $('span', 'trade-comm-txt', `Order: ${bp.label}`));
          cRow.onclick = () => { const r = placeCommission(g, v); if (r.ok) { draw(); this.refresh(); } else g.audio.play('click'); };
          list.appendChild(cRow);
        }
      }
      // Debt repayment row (B.7)
      if (debt > 0 && BY_NAME.lumen_shard !== undefined) {
        const dRow = $('div', 'trade-row trade-debt');
        const canPay = Math.min(debt, p.count(BY_NAME.lumen_shard));
        dRow.append($('span', 'trade-comm-txt', `Debt: ${debt}/${cLim} ◈` + (canPay > 0 ? ` — Click to repay ${canPay}` : '')));
        if (canPay > 0) dRow.onclick = () => { p.take(BY_NAME.lumen_shard, canPay); repayDebt(g, sid, canPay); g.audio.play('pop'); draw(); this.refresh(); };
        list.prepend(dRow);
      }
      // Subtle leadership / Grateful banner when respected
      if (stage > 0 || grateful > 0 || v._savedByPlayer || v.honourCaravan) {
        const parts = [];
        if (v.honourCaravan) parts.push('◈ Honour Caravan');
        else if (stage > 0) parts.push(STAGE_LABELS[stage]);
        if (grateful > 0) parts.push(`ᛦ Grateful ${roman(grateful)}`);
        if (v._savedByPlayer && v.name) parts.push(`★ ${v.name}`);
        list.prepend($('div', 'trade-honor', parts.join('  ·  ')));
      }
      const bar = $('div', 'trade-xp'), fill = $('div'); fill.style.width = Math.min(100, ((v.xp || 0) / ([10, 70, 150, 250, 250][v.tier] || 250)) * 100) + '%'; bar.appendChild(fill); list.prepend(bar);
    };
    draw();
    panel.append(list, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => { redraws.forEach(f => f()); };
    g.audio.mob('villager', 'idle', 1);
  }

  // powers as glyphs; one ingot or gem pays for the choice
  beaconScreen(be, lv) {
    const g = this.game, p = g.player, panel = $('div', 'panel beacon-ui'), redraws = [];
    const pay = [null];
    const tiers = [['swift', 'haste'], ['ward', 'leap'], ['might'], ['mend']];
    let pick = be.primary, pick2 = be.secondary;
    const rows = $('div', 'beacon-rows');
    const draw = () => {
      rows.innerHTML = '';
      tiers.forEach((list, i) => {
        const row = $('div', 'beacon-row' + (i < lv ? '' : ' off'));
        for (const n of list) {
          const b = $('button', 'beacon-fx' + ((i < 3 ? pick : pick2) === n ? ' on' : ''), EFFECTS[n].glyph);
          b.style.color = EFFECTS[n].color;
          b.onclick = () => { if (i >= lv) return; if (i < 3) pick = n; else pick2 = n; g.audio.play('click'); draw(); };
          row.appendChild(b);
        }
        if (i === 3 && pick && lv >= 4) { const b = $('button', 'beacon-fx' + (pick2 === pick ? ' on' : ''), EFFECTS[pick].glyph + EFFECTS[pick].glyph); b.style.color = EFFECTS[pick].color; b.onclick = () => { pick2 = pick; draw(); }; row.appendChild(b); }
        rows.appendChild(row);
      });
    };
    const payG = this.grid(pay, 0, 1, 1, s => [BY_NAME.iron_ingot, BY_NAME.gold_ingot, BY_NAME.skycrystal, BY_NAME.lumen_shard].includes(s.id));
    const ok = $('button', 'btn small', '&#10003;');
    ok.onclick = () => {
      if (!pay[0] || !pick) { g.audio.play('click'); return; }
      pay[0].n--; if (!pay[0].n) pay[0] = null;
      be.primary = pick; be.secondary = lv >= 4 ? pick2 : null;
      g.audio.play('enchant'); g.tickBeacons(); this.close();
    };
    draw(); redraws.push(payG.redraw);
    const foot = $('div', 'craft-row'); foot.append(payG, ok);
    panel.append(rows, foot, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.onClose = () => this.giveBack(pay[0]);
  }

  // creative: icon tabs by kind, a search tab, the survival inventory tab; no words
  creativeScreen() {
    const panel = $('div', 'panel wide creative-ui'), p = this.game.player, redraws = [];
    const search = $('input', 'search'); search.placeholder = '⌕'; search.spellcheck = false;
    const list = $('div', 'grid creative'); list.style.gridTemplateColumns = 'repeat(9, var(--slot))';
    const tabs = $('div', 'ctabs');
    const all = Object.keys(ITEMS).map(Number).filter(id => { const d = ITEMS[id]; return d && !d.hidden && id !== 0 && d.name !== 'water' && d.name !== 'lava' && !d.name.endsWith('portal'); });
    this.creativeTab ??= 0;
    const tabEls = [];
    const fill = () => {
      list.innerHTML = '';
      const q = search.value.trim().toLowerCase(), t = this.creativeTab, test = TABS[t]?.[1];
      tabEls.forEach((el, k) => el.classList.toggle('on', k === t));
      for (const id of all) {
        const d = ITEMS[id];
        if (q ? !(d.display.toLowerCase().includes(q) || d.name.includes(q)) : test && !test(d)) continue;
        const el = this.slotEl({ id, n: 1 });
        el.onmousedown = (e) => {
          e.preventDefault?.();
          const max = d.maxStack || 64, c = this.cursor;
          // classic: a click with a stack in hand throws it away, unless it is the same thing (then one more)
          if (c && !e.shiftKey) { if (c.id === id && !c.ench && e.button !== 2) c.n = Math.min(max, c.n + 1); else this.cursor = null; }
          else if (e.shiftKey) { this.cursor = null; this.moveInto({ id, n: max, ...(d.durability ? { dmg: 0 } : {}) }, p.inv, 0, 36); this.refresh(); }   // a full stack straight into the inventory
          else this.cursor = { id, n: e.button === 1 ? max : 1, ...(d.durability ? { dmg: 0 } : {}) };
          this.clickSfx(); this.drawCursor(); this.hideTip();
        };
        const enter = el.onmouseenter; el.onmouseenter = () => { this.paletteHover = id; enter(); };
        const leave = el.onmouseleave; el.onmouseleave = () => { if (this.paletteHover === id) this.paletteHover = null; leave(); };
        list.appendChild(el);
      }
    };
    const tab = (iconId, onPick) => { const el = $('div', 'slot ctab'); el._grid = true; el.appendChild(Object.assign($('img'), { src: this.icon(iconId) })); el.onmousedown = (e) => { e.preventDefault?.(); onPick(); this.clickSfx(); }; tabs.appendChild(el); return el; };
    TABS.forEach(([n], k) => tabEls.push(tab(BY_NAME[n] ?? 1, () => { this.creativeTab = k; search.value = ''; fill(); })));
    tabEls.push(tab(BY_NAME.book ?? 1, () => { this.creativeTab = TABS.length; fill(); setTimeout(() => search.focus?.(), 0); }));   // search: everything
    tab(BY_NAME.chest ?? 1, () => this.craftingScreen(2, 'Crafting')).classList.add('inv-tab');   // armour, offhand, crafting
    search.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });   // Esc still closes
    search.oninput = () => { if (search.value) { this.creativeTab = TABS.length; } fill(); };
    fill();
    const trash = $('div', 'slot trash', glyph('bin'));
    trash._grid = true;
    trash.onmousedown = (e) => { e.preventDefault?.(); if (e.shiftKey && !this.cursor) { for (let i = 0; i < 36; i++) p.inv[i] = null; this.refresh(); } this.cursor = null; this.clickSfx(); this.drawCursor(); };   // shift: clear all
    const foot = $('div', 'creative-foot'); foot.append(this.playerInvSection(redraws), trash);
    panel.append(tabs, search, list, foot);
    const scr = this.show(panel);
    scr.own = true;
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr, si = i) => this.invQuickMove(arr, i, src, si, true);
    // number keys over a palette item put a full stack in that hotbar slot
    scr.paletteKey = (e) => {
      const id = this.paletteHover; if (id == null || !/^Digit[1-9]$/.test(e.code)) return false;
      const d = ITEMS[id]; p.inv[+e.code.slice(5) - 1] = { id, n: d.maxStack || 64, ...(d.durability ? { dmg: 0 } : {}) }; this.afterChange(); return true;
    };
    scr.onClose = () => { this.paletteHover = null; };
  }

  // a note, scroll, letter or book (src/reader.js): word-wrapped to the page's measured width, as many lines as fit
  loreScreen(L, key) { return openReader(this, L && typeof L === 'object' && !Array.isArray(L) ? L : { text: L }, key); }

  // ---------- menus ----------
  // the front page (Leif 2026-11-30: "a simple 'Loading engine...', then no image, just the UI, and then you press
  // Start and then the world loads. Simple. Intuitive. Powerful."): the name in plain pixel text on a plain dark
  // background, then plain pixel text buttons. No world is loaded or drawn behind it; Start begins loading it.
  title(worlds, onPlay) {
    this.hud.style.display = 'none';
    const el = $('div', 'title-screen classic plain');
    el.innerHTML = `<div class="logo">EMBERWILD</div>`;
    const btns = $('div', 'title-btns'); el.appendChild(btns);
    el.appendChild($('div', 'title-ver', esc(this.game.version)));
    // a new world may be begun hardcore (one life, hard, the end is spectating) and with cheats: two text toggles
    let hard = false, cheats = false;
    const play = () => {
      const w = worlds[0] || { name: 'Emberwild', seed: String((Math.random() * 1e9) | 0), mode: 'survival', isNew: true, cheats };
      if (w.isNew && hard) { w.hardcore = true; RULES.newHardcore = true; }   // rules.js load() picks it up for the fresh world
      onPlay(w);
    };
    const btn = (html, f, cls = '') => { const b = $('button', 'btn' + (cls ? ' ' + cls : ''), html); b.onclick = (e) => { e.stopPropagation?.(); el.querySelector('.title-pop')?.remove?.(); f(b); }; btns.appendChild(b); return b; };
    btn('Start', play, 'title-start');
    this.titleProfiles(el, worlds, onPlay, btns);
    btn('Options', () => this.settings(() => this.title(worlds, onPlay), { titleScreen: true }));
    if (worlds[0] && !worlds[0].isNew) btn('Backups', () => this.backupsScreen(() => this.title(worlds, onPlay), worlds[0].name, () => onPlay(worlds[0])));
    if (!worlds[0]) {
      btn('Hardcore: Off', (b) => { hard = !hard; b.textContent = 'Hardcore: ' + (hard ? 'On' : 'Off'); b.classList.toggle('on', hard); this.clickSfx(); }, 'title-hc');
      btn('Cheats: Off', (b) => { cheats = !cheats; b.textContent = 'Cheats: ' + (cheats ? 'On' : 'Off'); b.classList.toggle('on', cheats); this.clickSfx(); }, 'title-ch');   // Allow Cheats for the new world (src/cheats.js)
    }
    this.show(el, { dark: true, titleScreen: true });
    menuNav(el, this);
    // the title's buttons sound too: hovers and clicks hook in now (audio/moments.js), the audio wakes on the first press
    // (a browser allows sound only after a gesture; before this it woke only at Start, so the title was silent)
    { const A = this.game.audio; try { A?.moments?.attach?.(this.game); } catch {}
      const wake = () => { removeEventListener('pointerdown', wake, true); removeEventListener('keydown', wake, true); try { A?.start?.(); } catch {} };
      if (A && !A.ctx) { addEventListener('pointerdown', wake, true); addEventListener('keydown', wake, true); } }
  }
  // the title's two corners: who you are (your name is your id: inventory, armour, XP follow you into any
  // world) and every world on the server (shared saves; the newer of server and browser copy is played)
  // (Worlds is a plain text button in the title's list when the title gives its list)
  titleProfiles(el, worlds, onPlay, plates = null) {
    const g = this.game, stop = (f) => (e) => { e.stopPropagation?.(); f(e); };
    const who = $('button', 'title-who'), wl = plates ? $('button', 'btn title-worlds', 'Worlds') : $('div', 'title-who title-worlds', 'Worlds');
    const label = () => { who.textContent = Profile.currentName() || 'Who are you?'; };
    label(); el.append(who); (plates || el).appendChild(wl);
    // a pop closes by its Back button (last, CSS order), a click beside it or Esc (escape()); the first "Who are you?" stays until a name is given
    const pop = (title) => { el.querySelector('.title-pop')?.remove(); const p = $('div', 'title-pop panel'); p.onclick = (e) => e.stopPropagation?.(); p.appendChild($('div', 'label center', title));
      if (Profile.currentName()) { const bk = $('button', 'btn title-pop-back', 'Back'); bk.onclick = stop(() => { this.clickSfx(); p.remove(); }); p.appendChild(bk); }
      if (plates?.parentNode === el) el.insertBefore(p, plates); else el.appendChild(p); return p; };   // in the button column's place, never over it (style.css hides the column while a pop is open)
    el.addEventListener('click', () => { if (Profile.currentName()) el.querySelector('.title-pop')?.remove(); });
    const choose = async () => {
      const p = pop('Who are you?'), list = $('div', 'title-pop-list'); p.appendChild(list);
      const pick = async (n) => { n = Profile.cleanName(n); if (!n) return; this.clickSfx(); p.remove(); await g.selectPlayer?.(n); label(); };
      const row = $('div', 'title-pop-row'), inp = document.createElement('input'); inp.className = 'title-pop-input'; inp.placeholder = 'your name'; inp.maxLength = 32;
      const ok = $('button', 'btn', 'OK'); ok.onclick = () => pick(inp.value); inp.onkeydown = (e) => { e.stopPropagation?.(); if (e.key === 'Enter') pick(inp.value); };
      row.append(inp, ok); p.appendChild(row);
      list.textContent = '…';
      const names = await Profile.listProfiles(); list.textContent = '';
      for (const n of names) { const b = $('button', 'btn' + (n.name.toLowerCase() === Profile.currentName().toLowerCase() ? ' on' : ''), esc(n.name)); b.onclick = () => pick(n.name); list.appendChild(b); }
      if (!names.length) list.appendChild($('div', 'title-pop-note', 'no players yet'));
      setTimeout(() => inp.focus?.(), 0);
    };
    const open = async () => {
      const p = pop('Worlds'), list = $('div', 'title-pop-list'); p.appendChild(list); list.textContent = '…';
      const srv = await Profile.listServerWorlds(), all = new Map();
      for (const w of worlds) all.set(w.name, { name: w.name, t: w.played || 0, local: w });
      for (const w of srv) { const e = all.get(w.name); if (!e) all.set(w.name, { name: w.name, t: w.t, server: true }); else if (w.t > e.t) Object.assign(e, { t: w.t, server: true }); }
      list.textContent = '';
      for (const w of [...all.values()].sort((a, b) => b.t - a.t)) {
        const b = $('button', 'btn', `${esc(w.name)} <span class="title-pop-note">${w.t ? new Date(w.t).toLocaleDateString() : ''}${w.server ? ' · server' : ''}</span>`);
        b.onclick = async () => { this.clickSfx(); b.disabled = true; const m = w.server ? await g.openServerWorld?.(w.name) : w.local; p.remove(); if (m) onPlay(m); };
        list.appendChild(b);
      }
      if (!all.size) list.appendChild($('div', 'title-pop-note', 'no worlds yet'));
      // a new world: a name, then it begins (a fresh seed, survival)
      const row = $('div', 'title-pop-row title-new'), inp = document.createElement('input'); inp.className = 'title-pop-input'; inp.placeholder = 'a new world'; inp.maxLength = 32;
      const go = $('button', 'btn', 'New'); go.title = 'Begin a new world';
      const begin = () => { const n = String(inp.value || '').trim().slice(0, 32); if (!n) { inp.focus?.(); return; } this.clickSfx(); p.remove(); onPlay({ name: n, seed: String((Math.random() * 1e9) | 0), mode: 'survival', isNew: true, cheats: false }); };
      go.onclick = begin; inp.onkeydown = (e) => { e.stopPropagation?.(); if (e.key === 'Enter') begin(); };
      row.append(inp, go); p.appendChild(row);
    };
    who.onclick = stop(choose); wl.onclick = stop(open);
    if (!Profile.currentName()) choose();
  }
  // plain pixel text buttons (Leif 2026-11-30: "No UI. No image. No graphics. Just pixelated text buttons")
  pause() {
    const box = $('div', 'panel menu');
    const b = (t, f, cls = '') => { const x = $('button', 'btn ' + cls, t); x.onclick = f; box.appendChild(x); return x; };
    b('Return', () => this.close());
    b('Options', () => this.settings(() => this.pause()));
    b('Fullscreen', () => { this.game.toggleFullscreen(); });
    b('Report', () => this.game.shots ? this.game.shots.openReport() : this.game.ensureShots?.().then(s => s?.openReport()));   // src/shots.js: screenshot + what's wrong to the builders (Ctrl+B; touch players use this)
    b('Leave', () => this.game.quitToTitle());
    this.show(box, { dark: true, pause: true }); menuNav(box, this);
  }
  modsScreen() {
    const box = $('div', 'panel menu wide'), m = this.game.mods;
    box.appendChild($('div', 'label center', 'Mods (hot reload)'));
    const list = $('div', 'mod-list');
    const draw = () => {
      list.innerHTML = '';
      for (const [f, info] of m.loaded) list.appendChild($('div', 'mod-row', `<b>${esc(f)}</b> <span class="dim">v${info.version} &middot; loaded ${new Date(info.at).toLocaleTimeString()} &middot; ${info.blocks} blocks, ${info.recipes} recipes</span>${info.error ? `<div class="err">${esc(info.error)}</div>` : ''}`));
      for (const [f, err] of m.errors) list.appendChild($('div', 'mod-row', `<b>${esc(f)}</b><div class="err">${esc(err)}</div>`));
      if (!m.loaded.size && !m.errors.size) list.innerHTML = '<div class="dim">No mods in /mods/index.json</div>';
    };
    draw();
    box.append(list, $('div', 'dim', 'Drop a .js file into mods/ and list it in mods/index.json. Changes are picked up within 2 seconds while you play.'));
    const r = $('button', 'btn', 'Reload all now'); r.onclick = async () => { await m.poll(true); draw(); };
    const back = $('button', 'btn', 'Done'); back.onclick = () => this.pause();
    box.append(r, back);
    this.show(box, { dark: true, back: () => this.pause() });
  }
  // the world's backups, newest first (src/backups.js): pick one, confirm, it comes back. `play` set = from the title,
  // where the world is loaded first and restored once the player stands in it
  async backupsScreen(back, name, play = null) {
    const g = this.game, box = $('div', 'panel menu wide'), list = $('div', 'title-pop-list bk-list'), say = (m) => { this.toast(m); this.say?.(m); };
    box.appendChild($('div', 'label center', 'Backups: ' + esc(name)));
    box.appendChild($('div', 'dim center', 'Restoring puts blocks and chests back as they were. You and your inventory stay as you are.'));
    box.appendChild(list); list.textContent = '…';
    const done = $('button', 'btn', 'Back'); done.onclick = () => { this.clickSfx(); back(); }; box.appendChild(done);
    this.show(box, { dark: true, back, titleScreen: !!play }); menuNav(box, this);
    const got = backupRows(await g.world?.backups?.(name).catch(() => []));
    list.textContent = '';
    if (!got.length) list.appendChild($('div', 'dim center', 'No backups yet (or the server cannot be reached).'));
    for (const r of got) {
      const b = $('button', 'btn', `${esc(r.label)} <span class="dim">${esc(r.note)}</span>`);
      b.onclick = () => {
        this.clickSfx();
        if (!b.sure) { b.sure = true; b.innerHTML = 'Restore ' + esc(r.label) + '? Click again'; return; }
        const after = (t) => say(t ? 'World restored from ' + new Date(t).toLocaleString() + '. The world before it is in Backups.' : 'That backup could not be restored; nothing changed.');
        const fail = (e) => { console.error('restore backup', e); say('The restore failed: ' + String(e?.message || e)); };
        if (play) { play(); restoreWhenReady(g, name, r.t).then(after, fail); }
        else { this.close(); say('Restoring…'); restoreAt(g, r.t).then(after, fail); }
      };
      list.appendChild(b);
    }
  }
  settings(back, opts = {}) {
    const g = this.game, s = g.settings;
    const box = $('div', 'panel menu wide');
    box.appendChild($('div', 'label center', 'Options'));
    const slider = (label, key, min, max, step, fmt) => {
      const row = $('div', 'opt'); const lab = $('span', '', ''); const inp = $('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = s[key];
      const upd = () => (lab.textContent = `${label}: ${fmt ? fmt(+inp.value) : inp.value}`);
      inp.oninput = () => { s[key] = +inp.value; upd(); g.applySettings(); };
      upd(); row.append(lab, inp); box.appendChild(row);
    };
    // (the Performance / Looks switch is gone: one look, Leif 2026-11-29; Graphics below only scales cost)
    // NO GRAPHICS SETTINGS (Leif 2026-11-29: "I want one graphic setting and that's nothing ... it must be set automatically
    // for me"): resolution, render distance, brightness, bloom, film, clouds, tiers, far view, fog, grass, leaves, shadows,
    // AO, reflections, vignette, particles, night and frame cap are all set per device (settings_baseline.js autoGraphics)
    slider('FOV', 'fov', 50, 110, 1);
    slider('Mouse Sensitivity', 'sens', 0.2, 3, 0.05, v => Math.round(v * 100) + '%');
    slider('Sound', 'vol', 0, 1, 0.05, v => Math.round(v * 100) + '%');
    slider('Music', 'music', 0, 1, 0.05, v => Math.round(v * 100) + '%');
    { // the tape character (audio/tape.js, Leif 2026-11-29): close, loud like the ear hears, a whisper of old VHS tape;
      // on by default (settings.tape), the amount (settings.tapeAmt, 0..1, 0.5 = the composed default) glides, never jumps
      if (typeof s.tapeAmt !== 'number') s.tapeAmt = 0.85;
      const x = $('button', 'btn small tape-on tog', ''), u = () => (x.textContent = `Tape Character: ${s.tape !== false ? 'ON' : 'OFF'}`);
      x.onclick = () => { s.tape = s.tape === false; u(); g.applySettings(); g.saveSettings?.(); this.lastSfx = 0; this.clickSfx('ui_toggle', { on: s.tape }); };   // lastSfx 0: the pointerdown click just played, the toggle still sounds
      u(); box.appendChild(x);
      const rv = $('button', 'btn small reverb-on tog', ''), ru = () => (rv.textContent = `Big Reverb: ${s.reverb !== false ? 'ON' : 'OFF (dry)'}`);
      rv.onclick = () => { s.reverb = s.reverb === false; ru(); g.applySettings(); g.saveSettings?.(); this.lastSfx = 0; this.clickSfx('ui_toggle', { on: s.reverb }); };
      ru(); box.appendChild(rv);
      slider('Tape Amount', 'tapeAmt', 0, 1, 0.05, v => v < 0.05 ? 'none' : v <= 0.35 ? 'faint' : v <= 0.65 ? 'subtle' : v <= 0.85 ? 'worn' : 'old tape');
    }
    { // the music player (audio/player.js under audio/director.js): on/off (settings.musicOn, off by default), the mode
      // (settings.musicMode: dynamic by the situation / shuffle / off) and a small panel: the track now playing, skip
      const P = g.audio?.player, D = g.audio?.director;
      const x = $('button', 'btn small music-on tog', ''), u = () => (x.textContent = `♪ Music ${s.musicOn ? 'ON' : 'OFF'}`);
      x.onclick = () => { s.musicOn = !s.musicOn; if (s.musicOn && !(s.music > 0)) s.music = 0.35; u(); g.applySettings(); g.saveSettings?.(); this.lastSfx = 0; this.clickSfx('ui_toggle', { on: s.musicOn }); };
      u(); box.appendChild(x);
      const MODES = ['dynamic', 'shuffle', 'off'], LABEL = { dynamic: 'Dynamic (by the situation)', shuffle: 'Shuffle', off: 'Off' }, m = $('button', 'btn small tog', ''), um = () => (m.textContent = `Music Mode: ${LABEL[MODES.includes(s.musicMode) ? s.musicMode : 'dynamic']}`);
      m.onclick = () => { s.musicMode = MODES[(MODES.indexOf(MODES.includes(s.musicMode) ? s.musicMode : 'dynamic') + 1) % MODES.length]; um(); g.saveSettings?.(); this.clickSfx(); };
      um(); box.appendChild(m);
      const row = $('div', 'opt music-player'), lab = $('span', '', ''), skip = $('button', 'btn small', '⏭ Skip');
      const ul = () => { const t = P?.title, st = D?.state?.(); lab.textContent = !s.musicOn ? '♪ (music off)' : t ? `♪ ${t.replace(/\s*\(.*$/, '')}` : st?.next ? `♪ next: ${st.next.replace(/\s*\(.*$/, '')} in ${st.gap}s` : `♪ silence${st ? ' (' + st.situation + ')' : ''}`; };
      skip.onclick = () => { if (!s.musicOn) return; D?.next?.(); this.clickSfx(); setTimeout(ul, 50); };
      if (P) { P.onChange = () => ul(); }
      ul(); row.append(lab, skip); box.appendChild(row);
    }
    // classic steps: Auto (0: the largest whole scale that fits the window) and 1..the largest that fits
    slider('GUI Scale', 'gui', 0, g.touch ? 4 : this.maxGui(), g.touch ? 0.5 : 1, v => v || '~');
    const tog = (label, key, def = false) => { const x = $('button', 'btn tog', ''); const on = () => (s[key] ?? def); const u = () => (x.textContent = `${label}: ${on() ? 'ON' : 'OFF'}`); x.onclick = () => { s[key] = !on(); u(); g.applySettings(); this.applyAccess(); this.lastSfx = 0; this.clickSfx('ui_toggle', { on: on() }); }; u(); box.appendChild(x); };
    tog('View Bobbing', 'bob');
    tog('Send Screenshots', 'shots', true);   // src/shots.js: what you see goes to the builders with the frame data (dev build: on)
    tog('Hotbar Refill', 'refill', false);      // classic has none: off unless chosen
    tog('Auto Bundles', 'autoBundle', true);    // picked-up small things go into a bundle of their family
    tog('Sort Hotbar', 'sortHotbar', false);    // the sort button leaves the hotbar alone unless chosen
    tog('Colour Aids', 'cbAids', false);   // shapes and patterns wherever colour alone carries meaning
    { const P = [['off', 'Classic'], ['deut', 'Deutan'], ['prot', 'Protan']], x = $('button', 'btn', '');
      const u = () => (x.textContent = `Palette: ${(P.find(q => q[0] === (s.cbPalette || 'off')) || P[0])[1]}`);
      x.onclick = () => { const i = P.findIndex(q => q[0] === (s.cbPalette || 'off')); s.cbPalette = P[(i + 1) % P.length][0]; u(); this.applyAccess(); this.clickSfx(); };
      u(); box.appendChild(x); }
    // world rule (saved with the world, same as /gamerule keepInventory): Leif 2026-11-26 wants it on for now
    if (g.playing) {
      const x = $('button', 'btn', ''), u = () => (x.innerHTML = `Keep Inventory: ${RULES.get('keepInventory') ? 'ON' : 'OFF'}`);
      x.onclick = () => { RULES.set('keepInventory', !RULES.get('keepInventory')); g.saveDirty = true; u(); this.clickSfx(); }; u(); box.appendChild(x);
    }
    g.mobileOptions?.(slider, tog);   // mobile hook: touch look, frame cap, post, aim
    if (g.optionsScreen) { const k = $('button', 'btn', 'Controls'); k.onclick = () => g.optionsScreen(); box.appendChild(k); }
    if (g.meta?.name && !opts.titleScreen) { const k = $('button', 'btn', 'Backups'); k.onclick = () => { this.clickSfx(); this.backupsScreen(() => this.settings(back, opts), g.meta.name); }; box.appendChild(k); }
    const leave = () => { g.saveSettings(); back(); };
    const done = $('button', 'btn', 'Done'); done.onclick = leave; box.appendChild(done);
    this.show(box, { dark: true, back: leave, ...opts }); menuNav(box, this);   // Esc saves and steps back, like Done (opts.titleScreen: opened from the title, the world behind stays asleep)
  }
  // minimal: the cause, the score, two text buttons that wake after a second (no accidental respawn mid-click)
  death(cause, score) {
    const box = $('div', 'death');
    // the score as a row of glowing orbs, more the further you got (no number: Leif 2026-11-28)
    const orbs = Math.min(12, Math.ceil(Math.log2((score | 0) + 1)));
    box.innerHTML = `<div class="dt">You Perished</div><div class="ds">${esc(cause)}</div><div class="ds score" title="${score | 0}">${'<i class="orb"></i>'.repeat(orbs)}</div>`;
    const r = $('button', 'btn', 'Respawn'); r.onclick = () => { this.close(); this.game.respawn(); };
    const q = $('button', 'btn', 'Title Screen'); q.onclick = () => this.game.quitToTitle();
    r.disabled = q.disabled = true; setTimeout(() => { r.disabled = q.disabled = false; }, 1000);
    box.append(r, q);
    this.show(box, { dark: true, death: true }); menuNav(box, this);
  }
  // the largest whole GUI scale that still fits the window (classic: 320 x 240 per step)
  maxGui() { return Math.max(1, Math.min(6, Math.floor(Math.min((globalThis.innerWidth || 1280) / 320, (globalThis.innerHeight || 720) / 240)))); }
  guiScale(v) { return v ? Math.min(v, this.maxGui()) : this.maxGui(); }

}
