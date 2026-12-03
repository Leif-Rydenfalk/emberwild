// Parity content: blocks and items for the classic mechanics the parity package adds (src/systems/parity).
// Ids: blocks 300-399, items 1680-1729 then 1470-1499. APPEND ONLY: never reorder, never reuse an id.
// Worker-safe (no DOM, no three.js): registered on both threads through content/index.js.
import { registerBlock as R, registerItem as I, BY_NAME as B, BLOCKS, tex as TEXI } from '../blocks.js';
import { addPainter, painterFor } from '../textures.js';
import { BED_DIRS } from '../blocks.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
export const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, shade(pal[ch], 0.92 + r() * 0.16)); })));
export const fillPaint = (c, v = 0.12, extra) => paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(c, 1 - v + r() * v * 2)); extra?.(px, r); });
const HANDLE = hex('#6a4a2a'), GOLD = hex('#e8c040'), GOLD_D = hex('#a07818'), IRON = hex('#8a8a94'), IRON_D = hex('#4a4a54');

const TOOL_ART = {
  pickaxe: ['', '...mmmmmmm', '..mdddddddm', '.........mm', '........h.dm', '.......h...dm', '......h.....m', '.....h', '....h', '...h', '..h', '.h'],
  axe: ['', '.......mm', '......mddm', '.....mdddm', '.....mdddh', '......mdh', '.......h', '......h', '.....h', '....h', '...h', '..h', '.h'],
  shovel: ['', '..........mm', '.........mddm', '........mdddm', '........mddm', '........hmm', '.......h', '......h', '.....h', '....h', '...h', '..h', '.h'],
  sword: ['', '.............mm', '............mdm', '...........mdm', '..........mdm', '.........mdm', '........mdm', '.......mdm', '..d...mdm', '...d.mdm', '....ddm', '....hd', '...h..d', '..h', '.h'],
  hoe: ['', '......mmmmm', '.....mddddh', '.........h', '........h', '.......h', '......h', '.....h', '....h', '...h', '..h', '.h'],
};
const ARMOR_ART = [
  ['', '', '', '....mmmmmmmm', '...mddddddddm', '...md......dm', '...md......dm', '...m........m'],
  ['', '', '...mm......mm', '..mddm....mddm', '..mdddmmmmdddm', '...mddddddddm', '....mddddddm', '....mddddddm', '....mddddddm', '....mddddddm', '....mmmmmmmm'],
  ['', '', '', '....mmmmmmmm', '....mddddddm', '....mddmmddm', '....mdm..mdm', '....mdm..mdm', '....mdm..mdm', '....mmm..mmm'],
  ['', '', '', '', '', '', '', '...mdm....mdm', '...mdm....mdm', '..mddm....mddm', '..mmmm....mmmm'],
];
const KINDS5 = ['pickaxe', 'axe', 'shovel', 'sword', 'hoe'], SLOTS4 = ['helmet', 'chestplate', 'leggings', 'boots'];
const TOOL_OF = { pickaxe: 'pick', axe: 'axe', shovel: 'shovel', sword: 'sword', hoe: 'hoe' };
const P = {};
KINDS5.forEach(k => { P['item_golden_' + k] = art(TOOL_ART[k], { m: GOLD, d: GOLD_D, h: HANDLE }); });
SLOTS4.forEach((s, i) => { P['item_golden_' + s] = art(ARMOR_ART[i], { m: GOLD, d: GOLD_D }); });
P.item_mace = art(['', '.........mmm', '........mdddm', '........mdddm', '.........mmmh', '..........h', '.........h', '........h', '.......h', '......h', '.....h', '....h', '...h', '..h'], { m: IRON, d: IRON_D, h: HANDLE });
const ANV = hex('#5a5a66'), CRACK = hex('#23232a');
const anvilTop = k => paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(ANV, 0.92 + r() * 0.16)); for (let x = 2; x < 14; x++) px(x, 7, shade(ANV, 1.4)); for (let i = 0; i < k * 7; i++) { const x = (r() * 14 + 1) | 0, y = (r() * 14 + 1) | 0; px(x, y, CRACK); px(x + 1, y + (r() < 0.5 ? 1 : 0), CRACK); } });
const anvilSide = k => paint((px, r) => { for (let y = 0; y < 16; y++) { const w = y < 5 ? 8 : y < 10 ? 3 : 6; for (let x = 8 - w; x < 8 + w; x++) px(x, y, shade(ANV, 0.85 + r() * 0.25 + (y === 0 ? 0.4 : 0))); } for (let i = 0; i < k * 4; i++) { const x = (r() * 12 + 2) | 0, y = (r() * 4) | 0; px(x, y, CRACK); px(x, y + 1, CRACK); } });
P.chipped_anvil_top = anvilTop(1); P.chipped_anvil_side = anvilSide(1); P.damaged_anvil_top = anvilTop(2); P.damaged_anvil_side = anvilSide(2);
const OBS = hex('#1c1028'), GLOW = hex('#c070ff');
for (let c = 1; c <= 4; c++) P['soul_anchor_top_' + c] = paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); px(x, y, d < 1 + c * 1.5 ? shade(GLOW, 0.7 + r() * 0.4) : shade(OBS, 0.8 + r() * 0.4)); } });
P.rift_gateway = paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, r() < 0.06 ? hex('#e8d8ff') : shade(hex('#0a0614'), 0.7 + r() * 0.6)); });
P.item_drawn_chart = art(['', '..pppppppppp', '..pwwgwwbbwp', '..pwggwwbbwp', '..pwgggwwbbp', '..pwwgwwrwwp', '..pwwwwwwwwp', '..pwbbwwggwp', '..pwbbwwgwwp', '..pppppppppp'], { p: hex('#8a6a3a'), w: hex('#e8dcb8'), g: hex('#5a8a3a'), b: hex('#3a6ab0'), r: hex('#b03020') });
// glimmer circuit parts (medieval: rune-cut stone, brass, dark wood)
const glimTorch = lit => paint((px) => { for (let y = 6; y < 16; y++) { px(7, y, y > 13 ? hex('#3a2a1c') : hex('#6a5a48')); px(8, y, y > 13 ? hex('#2a1a10') : hex('#4a3a28')); } px(7, 5, lit ? hex('#ffd070') : hex('#5a3a30')); px(8, 5, lit ? hex('#e08030') : hex('#4a2a20')); px(7, 4, lit ? hex('#fff0c0') : hex('#3a2a20')); px(8, 4, lit ? hex('#ffc060') : hex('#3a2020')); });
P.glimmer_torch_off = glimTorch(false);
P.glimmer_trace_on = paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const line = x === 7 || x === 8 || y === 7 || y === 8; if (line || r() < 0.08) px(x, y, line ? hex('#ffd060') : hex('#f09030')); } });
P.stone_lever_on = paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(hex('#8a8a8a'), 0.85 + r() * 0.3)); for (let y = 2; y < 6; y++) for (let x = 6; x < 10; x++) px(x, y, hex('#e0a050')); });
P.ram_head_front = fillPaint(hex('#a87a44'), 0.1, (px) => { for (let k = 0; k < 16; k++) { px(k, 0, hex('#5a3a1a')); px(k, 15, hex('#5a3a1a')); px(0, k, hex('#5a3a1a')); px(15, k, hex('#5a3a1a')); } });
P.sticky_ram_head_front = fillPaint(hex('#7ab04a'), 0.12);
P.ram_head_side = fillPaint(hex('#8a6a40'), 0.1, (px) => { for (let y = 0; y < 16; y++) { px(7, y, hex('#5a5a60')); px(8, y, hex('#7a7a80')); } });
P.dropper_front = fillPaint(hex('#7a7a80'), 0.1, (px) => { for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) px(x, y, hex('#1a1a20')); });
P.crafter_top = fillPaint(hex('#8a6a40'), 0.1, (px) => { for (let k = 2; k < 14; k++) { px(k, 5, hex('#3a2a1a')); px(k, 10, hex('#3a2a1a')); px(5, k, hex('#3a2a1a')); px(10, k, hex('#3a2a1a')); } });
P.crafter_front = fillPaint(hex('#6a6a70'), 0.1, (px) => { for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) px(x, y, (x + y) % 3 ? hex('#3a2a1a') : hex('#e0a050')); });
P.hush_sensor_top = fillPaint(hex('#1a3a40'), 0.15, (px, r) => { for (let k = 0; k < 10; k++) px((r() * 16) | 0, (r() * 16) | 0, hex('#40d0c0')); });
P.hush_sensor_side = fillPaint(hex('#14262a'), 0.15);
// tracks (timber trackway like mine_track; gilded = gold-capped runners, detector = a pressure board, trigger = iron pins)
const SLEEP = hex('#6a4426'), RUN = hex('#563820'), PIN = hex('#8a8690');
const track = (runner, mid) => paint((px, r) => { for (const y of [1, 5, 9, 13]) for (let x = 1; x < 15; x++) { px(x, y, shade(SLEEP, 0.9 + r() * 0.2)); px(x, y + 1, shade(SLEEP, 0.75)); } for (let y = 0; y < 16; y++) for (const x of [3, 11]) { px(x, y, runner); px(x + 1, y, shade(runner, 0.8)); } if (mid) for (let y = 2; y < 14; y += 3) px(7, y, mid), px(8, y, mid); for (const y of [2, 6, 10, 14]) { px(4, y, PIN); px(12, y, PIN); } });
P.gilded_track = track(hex('#d8b040'), hex('#f0d060')); P.detector_track = track(RUN, hex('#a03020')); P.trigger_track = track(hex('#7a7a84'), hex('#c04040'));
P.mine_track_curve = paint((px, r) => { for (let a = 0; a < 40; a++) { const t = a / 40 * Math.PI / 2; for (const rr of [4, 12]) { const x = Math.round(15 - Math.cos(t) * rr), y = Math.round(15 - Math.sin(t) * rr); px(x, y, RUN); px(x - 1, y, shade(RUN, 0.8)); } for (const rr of [6, 10]) if (a % 8 === 0) { const x = Math.round(15 - Math.cos(t) * rr), y = Math.round(15 - Math.sin(t) * rr); px(x, y, SLEEP); } } });
P.item_mine_cart = art(['', '', '', '', '', '..m..........m', '..mddddddddddm', '..mddddddddddm', '..mddddddddddm', '...mmmmmmmmmm', '....w......w', '...www....www', '....w......w'], { m: hex('#6a6a74'), d: hex('#4a3a2a'), w: hex('#2a2a30') });
P.item_chest_cart = art(['', '', '', '....cccccc', '....cbbbbc', '..m.cbbbbc...m', '..mddddddddddm', '..mddddddddddm', '..mddddddddddm', '...mmmmmmmmmm', '....w......w', '...www....www'], { m: hex('#6a6a74'), d: hex('#4a3a2a'), w: hex('#2a2a30'), c: hex('#6a4a2a'), b: hex('#a87a44') });
P.item_funnel_cart = art(['', '', '', '...iiiiiiii', '....iiiiii', '..m...ii.....m', '..mddddddddddm', '..mddddddddddm', '..mddddddddddm', '...mmmmmmmmmm', '....w......w', '...www....www'], { m: hex('#6a6a74'), d: hex('#4a3a2a'), w: hex('#2a2a30'), i: hex('#8a8a94') });
P.item_blastkeg_cart = art(['', '', '', '....rrrrrr', '....rwwwwr', '..m.rrrrrr...m', '..mddddddddddm', '..mddddddddddm', '..mddddddddddm', '...mmmmmmmmmm', '....w......w', '...www....www'], { m: hex('#6a6a74'), d: hex('#4a3a2a'), w: hex('#2a2a30'), r: hex('#b03020') });
P.item_boat = art(['', '', '', '', '', '', '.p............p', '.pp..........pp', '..pppppppppppp', '..pddddddddddp', '...pppppppppp', '....pppppppp'], { p: hex('#a87a44'), d: hex('#6a4a2a') });
P.item_chest_boat = art(['', '', '', '.....cccc', '.....cbbc', '.....cccc', '.p............p', '.pp..........pp', '..pppppppppppp', '..pddddddddddp', '...pppppppppp', '....pppppppp'], { p: hex('#a87a44'), d: hex('#6a4a2a'), c: hex('#6a4a2a'), b: hex('#d8b040') });
P.item_fungus_on_a_stick = art(['', '..........rrr', '.........rrrrr', '..........rrr', '.........s.f', '........s...f', '.......s....f', '......s', '.....s', '....s', '...s', '..s'], { r: hex('#c03028'), s: hex('#6a4a2a'), f: hex('#d8d8d8') });
const bard = c => art(['', '', '', '.......mm', '......mddm', '.mmmmmddddm', 'mddddddddm', 'mddddddddm', '.mddddddm', '.mm....mm', '.m......m'], { m: shade(c, 1.2), d: c });
P.item_scute = art(['', '', '', '....gggggg', '...gGGGGGGg', '...gGgGGgGg', '...gGGGGGGg', '....gGGGGg', '.....gggg'], { g: hex('#3a5a2a'), G: hex('#6a9a4a') });
P.item_turtle_shell = art(['', '', '', '...gggggggggg', '..gGGgGGgGGgg', '..gGGGGGGGGGg', '..gg......ggg', '..g........g'], { g: hex('#3a5a2a'), G: hex('#6a9a4a') });
P.item_leather_barding = bard(hex('#8a5a34')); P.item_iron_barding = bard(hex('#9a9aa4')); P.item_golden_barding = bard(hex('#e8c040')); P.item_skycrystal_barding = bard(hex('#60d0e0'));
P.rift_chest_top = fillPaint(hex('#1c1028'), 0.15, (px) => { for (let k = 4; k < 12; k++) { px(k, 7, hex('#c070ff')); px(7, k, hex('#c070ff')); } });
P.rift_chest_side = fillPaint(hex('#1c1028'), 0.15, (px) => { for (let x = 0; x < 16; x++) px(x, 5, hex('#3a2050')); });
P.rift_chest_front = fillPaint(hex('#1c1028'), 0.15, (px) => { for (let x = 0; x < 16; x++) px(x, 5, hex('#3a2050')); for (let y = 4; y < 8; y++) for (let x = 7; x < 9; x++) px(x, y, hex('#e0b0ff')); });
// crystals, the conduit, hush shrieker / catalyst, trial cage, heads, stew
const CRY = hex('#b090f0'), CRY_D = hex('#7050b0');
P.budding_crystal = fillPaint(CRY_D, 0.15, (px, r) => { for (let k = 0; k < 12; k++) { const x = (r() * 14 + 1) | 0, y = (r() * 14 + 1) | 0; px(x, y, hex('#f0d8ff')); px(x + 1, y, CRY); } });
for (const [n, h] of [['crystal_bud_small', 4], ['crystal_bud_medium', 7], ['crystal_bud_large', 11]]) P[n] = paint((px, r) => { for (let y = 15; y > 15 - h; y--) for (const x of [6, 7, 8, 9]) if (Math.abs(x - 7.5) < 2.2 - (15 - y) / (h + 2) * 2) px(x, y, shade(CRY, 0.8 + r() * 0.4)); });
P.conduit = paint((px, r) => { for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) { const e = x === 3 || x === 12 || y === 3 || y === 12; px(x, y, e ? hex('#8a6a3a') : shade(hex('#3ab0c0'), 0.8 + r() * 0.4)); } px(7, 7, hex('#f0f8ff')); px(8, 8, hex('#f0f8ff')); });
P.hush_shrieker_top = fillPaint(hex('#1a3036'), 0.15, (px) => { for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) if (Math.hypot(x - 7.5, y - 7.5) < 3.5) px(x, y, hex('#d8e8d0')); });
P.hush_shrieker_side = fillPaint(hex('#1a3036'), 0.15, (px) => { for (let x = 0; x < 16; x++) px(x, 8, hex('#40d0c0')); });
P.hush_catalyst_top = fillPaint(hex('#e8e0d0'), 0.1, (px) => { for (let k = 5; k < 11; k++) { px(k, 7, hex('#40d0c0')); px(7, k, hex('#40d0c0')); } });
P.hush_catalyst_side = fillPaint(hex('#1a3036'), 0.15, (px) => { for (let y = 0; y < 5; y++) for (let x = 0; x < 16; x++) px(x, y, hex('#e8e0d0')); });
P.trial_cage = paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (x % 5 === 0 || y % 5 === 0 || x === 15 || y === 15) px(x, y, shade(hex('#7a6a50'), 0.8 + r() * 0.3)); for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) px(x, y, hex('#e08030')); });
const head = (c, e) => paint((px, r) => { for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(x, y, shade(hex(c), 0.85 + r() * 0.3)); for (const [x, y] of [[4, 6], [5, 6], [10, 6], [11, 6]]) px(x, y, hex(e)); for (let x = 6; x < 10; x++) px(x, 10, hex(e)); });
P.mirewalker_head = head('#4a6a3a', '#1a1a1a'); P.bone_archer_skull = head('#c8c4b8', '#2a2a2a'); P.bloomer_head = head('#5aa040', '#102010'); P.crawler_head = head('#3a2a2a', '#c02020');
P.item_mystery_stew = art(['', '', '', '', '', '', '..wwwwwwwwwww', '..wrgygrbgrw', '...wbrrgyrw', '....wwwwwww', '.....wwwww'], { w: hex('#8a6a3a'), r: hex('#c03020'), g: hex('#5a8a3a'), y: hex('#e0c040'), b: hex('#8a5a34') });
for (const [n, f] of Object.entries(P)) addPainter(n, f);

// ---------------------------------------------------------------- items 1680-1729
KINDS5.forEach((k, i) => I(1680 + i, 'golden_' + k, { tool: TOOL_OF[k], display: 'Golden ' + k[0].toUpperCase() + k.slice(1) }));       // 1680-1684
SLOTS4.forEach((s, i) => I(1685 + i, 'golden_' + s, { armor: { slot: i, points: 0 }, display: 'Golden ' + s[0].toUpperCase() + s.slice(1) }));   // 1685-1688
I(1689, 'mace', { display: 'Mace' });
I(1690, 'drawn_chart', { display: 'Chart' });
// vehicles and riding gear (systems/parity/vehicles.js)
I(1691, 'mine_cart', { maxStack: 1, vehicle: 'cart', display: 'Mine Cart' });
I(1692, 'chest_cart', { maxStack: 1, vehicle: 'cart', cart: 'chest', display: 'Mine Cart with Chest' });
I(1693, 'funnel_cart', { maxStack: 1, vehicle: 'cart', cart: 'funnel', display: 'Mine Cart with Funnel' });
I(1694, 'blastkeg_cart', { maxStack: 1, vehicle: 'cart', cart: 'keg', display: 'Mine Cart with Blastkeg' });
I(1695, 'boat', { maxStack: 1, vehicle: 'boat', display: 'Boat' });
I(1696, 'chest_boat', { maxStack: 1, vehicle: 'boat', boat: 'chest', display: 'Boat with Chest' });
I(1697, 'fungus_on_a_stick', { durability: 100, display: 'Fungus on a Stick' });
['leather', 'iron', 'golden', 'skycrystal'].forEach((m, i) => I(1698 + i, m + '_barding', { maxStack: 1, barding: [3, 5, 7, 11][i], display: m[0].toUpperCase() + m.slice(1) + ' Barding' }));   // 1698-1701 horse armour   // a filled map: stack.map is its id (systems/parity/navigate.js)   // heavy smash weapon: numbers in balance.js ITEM_STATS / MACE
I(1702, 'scute', { display: 'Scute' });   // turtles (systems/parity/fauna.js)
I(1703, 'turtle_shell', { maxStack: 1, armor: { slot: 0, points: 2, toughness: 0 }, durability: 275, display: 'Turtle Shell' });

// ---------------------------------------------------------------- blocks 300-399
const ANVIL_BOXES = [[2, 0, 2, 14, 4, 14], [5, 4, 4, 11, 10, 12], [0, 10, 3, 16, 16, 13]];
R(300, 'chipped_anvil', { tex: { top: 'chipped_anvil_top', side: 'chipped_anvil_side', bottom: 'chipped_anvil_top' }, shape: 'boxes', boxes: ANVIL_BOXES, hardness: 5, tool: 'pick', ui: 'anvil', gravity: true, orient: true, anvilWear: 1, display: 'Chipped Anvil' });
R(301, 'damaged_anvil', { tex: { top: 'damaged_anvil_top', side: 'damaged_anvil_side', bottom: 'damaged_anvil_top' }, shape: 'boxes', boxes: ANVIL_BOXES, hardness: 5, tool: 'pick', ui: 'anvil', gravity: true, orient: true, anvilWear: 2, display: 'Damaged Anvil' });
// soul anchor charge 1-4 (charge 0 is the importer's soul_anchor); light 3/7/11/15 like the classic respawn anchor
for (let c = 1; c <= 4; c++) R(301 + c, 'soul_anchor_' + c, { tex: { top: 'soul_anchor_top_' + c, side: 'obsidian', bottom: 'obsidian' }, hardness: 50, tool: 'pick', tier: 3, light: [0, 3, 7, 11, 15][c], drop: B.soul_anchor ?? 0, anchorCharge: c, hidden: true, display: 'Soul Anchor' });   // 302-305
R(306, 'rift_gateway', { tex: 'rift_gateway', solid: false, opaque: false, filter: 0, light: 15, hardness: -1, drop: 0, hidden: true, display: 'Rift Gateway' });

// glimmer circuits (systems/parity/glimmer.js): the importer's parts face the player; on-states and new parts here
for (const n of ['glimmer_relay', 'glimmer_gauge', 'tuned_hush_sensor']) if (B[n] !== undefined) BLOCKS[B[n]].orient = true;   // before registerOrientations (both threads)
const defOf = n => (B[n] !== undefined ? BLOCKS[B[n]] : null), like = (n, o) => Object.assign({}, defOf(n) ? { shape: defOf(n).shape, boxes: defOf(n).boxes, solid: defOf(n).solid, opaque: defOf(n).opaque, filter: defOf(n).filter, hardness: defOf(n).hardness, sound: defOf(n).sound } : {}, o);
R(307, 'glimmer_trace_on', like('glimmer_trace', { tex: 'glimmer_trace_on', replaceable: true, drop: B.glimmer_dust ?? 0, hidden: true, circuit: 'trace', display: 'Glimmer Trace' }));
R(308, 'glimmer_torch_off', like('glimmer_torch', { tex: 'glimmer_torch_off', icon: 'torch', light: 0, drop: B.glimmer_torch ?? 0, hidden: true, circuit: 'torch', display: 'Glimmer Torch' }));
R(309, 'stone_lever_on', like('stone_lever', { tex: 'stone_lever_on', drop: B.stone_lever ?? 0, hidden: true, lever: true, display: 'Lever' }));
R(310, 'ram_head', { tex: { top: 'ram_head_side', side: 'ram_head_side', front: 'ram_head_front' }, hardness: 1.5, tool: 'pick', drop: 0, orient: 6, hidden: true, ramHead: 'ram_block', display: 'Ram' });
R(311, 'sticky_ram_head', { tex: { top: 'ram_head_side', side: 'ram_head_side', front: 'sticky_ram_head_front' }, hardness: 1.5, tool: 'pick', drop: 0, orient: 6, hidden: true, ramHead: 'sticky_ram_block', display: 'Sticky Ram' });
R(312, 'dropper', { tex: { top: 'cobblestone', side: 'cobblestone', front: 'dropper_front' }, hardness: 3.5, tool: 'pick', ui: 'chest', circuit: 'dropper', display: 'Spout' });
R(313, 'auto_crafter', { tex: { top: 'crafter_top', side: 'oak_planks', bottom: 'oak_planks', front: 'crafter_front' }, hardness: 1.5, tool: 'pick', ui: 'crafter', orient: 6, circuit: 'crafter', display: 'Crafting Press' });
R(314, 'hush_sensor', { tex: { top: 'hush_sensor_top', side: 'hush_sensor_side', bottom: 'hush_sensor_side' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 8, 16]], hardness: 1.5, sound: 'wool', light: 1, circuit: 'sensor', display: 'Hush Sensor' });
R(315, 'tuned_hush_sensor', { tex: { top: 'hush_sensor_top', side: 'hush_sensor_side', bottom: 'hush_sensor_side', front: 'crafter_front' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 8, 16], [6, 8, 0, 10, 12, 2]], hardness: 1.5, sound: 'wool', light: 1, orient: true, circuit: 'sensor', tuned: true, display: 'Tuned Hush Sensor' });

// tracks (systems/parity/vehicles.js): mine_track and every track face along an axis (dir 0/1 z, 2/3 x)
if (B.mine_track !== undefined) BLOCKS[B.mine_track].orient = true;
const FLAT = [[0, 0, 0, 16, 1, 16]], RAMP = [[0, 0, 0, 16, 2, 4], [0, 0, 4, 16, 6, 8], [0, 0, 8, 16, 10, 12], [0, 0, 12, 16, 14, 16]];   // rises toward +z (dir 0)
const T = (id, n, tex, o) => R(id, n, Object.assign({ tex, shape: 'boxes', boxes: FLAT, solid: false, opaque: false, filter: 0, hardness: 0.7, tool: 'pick', sound: 'stone', orient: true }, o));
T(316, 'mine_track_curve', 'mine_track_curve', { rail: { kind: 'plain', curve: true }, drop: B.mine_track ?? 0, hidden: true, display: 'Mine Track' });
T(317, 'mine_track_slope', 'mine_track', { rail: { kind: 'plain', slope: true }, boxes: RAMP, drop: B.mine_track ?? 0, hidden: true, display: 'Mine Track' });
T(318, 'gilded_track', 'gilded_track', { rail: { kind: 'powered' }, display: 'Gilded Track' });
T(319, 'gilded_track_slope', 'gilded_track', { rail: { kind: 'powered', slope: true }, boxes: RAMP, drop: 318, hidden: true, display: 'Gilded Track' });
T(320, 'detector_track', 'detector_track', { rail: { kind: 'detector' }, display: 'Pressure Track' });
T(321, 'detector_track_slope', 'detector_track', { rail: { kind: 'detector', slope: true }, boxes: RAMP, drop: 320, hidden: true, display: 'Pressure Track' });
T(322, 'trigger_track', 'trigger_track', { rail: { kind: 'trigger' }, display: 'Trigger Track' });
T(323, 'trigger_track_slope', 'trigger_track', { rail: { kind: 'trigger', slope: true }, boxes: RAMP, drop: 322, hidden: true, display: 'Trigger Track' });
if (B.mine_track !== undefined) BLOCKS[B.mine_track].rail = { kind: 'plain' };

// the rift chest (ender chest analogue): one private store (systems/parity/build.js)
R(324, 'rift_chest', { tex: { top: 'rift_chest_top', side: 'rift_chest_side', front: 'rift_chest_front' }, shape: 'boxes', boxes: [[1, 0, 1, 15, 14, 15]], opaque: false, filter: 0, hardness: 22.5, tool: 'pick', tier: 0, light: 7, ui: 'rift_chest', drop: B.obsidian ?? 36, dropN: [8, 8], display: 'Rift Chest' });

// wall mounts (systems/parity/place.js): the base hugs the wall on its +z side, facing variants turn it (dir = wall side)
if (B.ladder !== undefined) BLOCKS[B.ladder].orient = true;
const W = (id, n, base, box, o) => { const b = B[base] !== undefined ? BLOCKS[B[base]] : {}; R(id, n, Object.assign({ tex: b.tiles ? undefined : base, shape: 'boxes', boxes: [box], solid: false, opaque: false, filter: 0, hardness: b.hardness ?? 0, sound: b.sound || 'wood', light: b.light || 0, drop: B[base] ?? 0, orient: true, wallMount: true, hidden: true, display: b.display }, o)); };
W(325, 'side_torch', 'torch', [7, 3, 13, 9, 13, 16], { tex: 'torch', icon: 'torch' });
W(326, 'glimmer_side_torch', 'glimmer_torch', [7, 3, 13, 9, 13, 16], { tex: 'torch', icon: 'torch', circuit: 'torch', light: 7 });
W(327, 'glimmer_side_torch_off', 'glimmer_torch', [7, 3, 13, 9, 13, 16], { tex: 'glimmer_torch_off', icon: 'torch', circuit: 'torch', light: 0 });
W(328, 'wooden_side_button', 'wooden_button', [5, 6, 14, 11, 10, 16], { tex: 'oak_planks', button: { ticks: 30 } });
W(329, 'stone_side_button', 'stone_button', [5, 6, 14, 11, 10, 16], { tex: 'stone', button: { ticks: 20 } });
W(330, 'stone_side_lever', 'stone_lever', [6, 4, 12, 10, 12, 16], { tex: 'cobblestone', lever: true });
W(331, 'stone_side_lever_on', 'stone_lever', [6, 4, 12, 10, 12, 16], { tex: 'stone_lever_on', lever: true });

// coloured beds (systems/parity/place.js places them): 15 colours beyond the red bed, 8 ids each (foot / head x 4 ways),
// ids 680-759 then 880-919. Tiles are the bed's own painters with the red recoloured.
export const BED_COLORS = ['white', 'light_gray', 'gray', 'black', 'brown', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
const BED_HEX = { white: '#e8e8e8', light_gray: '#9d9d97', gray: '#4c5458', black: '#26262c', brown: '#835432', orange: '#f08020', yellow: '#f0c83a', lime: '#80c71f', green: '#5e7c16', cyan: '#169c9c', light_blue: '#3ab3da', blue: '#3c44aa', purple: '#8932b8', magenta: '#c74ebd', pink: '#f38baa' };
const recolor = (name, c) => (img, r, k) => {
  const f = painterFor(name); if (f) f(img, r, k);
  const t = hex(c);
  for (let i = 0; i < img.length; i += 4) { const R0 = img[i], G0 = img[i + 1], B0 = img[i + 2]; if (img[i + 3] && R0 > 90 && R0 > G0 * 1.6 && R0 > B0 * 1.5) { const l = R0 / 172; img[i] = Math.min(255, t[0] * l); img[i + 1] = Math.min(255, t[1] * l); img[i + 2] = Math.min(255, t[2] * l); } }
};
export const COLOR_BEDS = {};   // colour -> item id (the foot)
// two orientable bases per colour (ids 332-361): the foot (its end tile faces away from the head) and the head;
// orient.js makes the facings, frotTable keeps the classic top-texture turn; systems/parity/place.js sets def.bed
BED_COLORS.forEach((c, ci) => {
  const foot = 332 + ci * 2, head = foot + 1;
  for (const part of ['foot_top', 'head_top', 'side', 'foot_end']) addPainter(c + '_bed_' + part, recolor('bed_' + part, BED_HEX[c]));
  addPainter('item_' + c + '_bed', recolor('bed_icon', BED_HEX[c]));
  const name = c.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ') + ' Bed';
  const common = { shape: 'boxes', boxes: [[0, 0, 0, 16, 9, 16]], hardness: 0.2, sound: 'wool', ui: 'bed', drop: foot, display: name, color: c, orient: true, bedColor: c };
  // foot facing f: its head lies opposite (bed dir = opp(f)); top turn ROT[bed dir] = [0, 2, 3, 1]
  R(foot, c + '_cot', Object.assign({ tex: { top: c + '_bed_foot_top', side: c + '_bed_side', bottom: 'oak_planks', front: c + '_bed_foot_end' }, icon: 'item_' + c + '_bed', frotTable: [2, 0, 1, 3], frot: 2, bedPart: 0 }, common));
  R(head, c + '_cot_head', Object.assign({ tex: { top: c + '_bed_head_top', side: c + '_bed_side', bottom: 'oak_planks', front: 'bed_head_end' }, icon: 'item_' + c + '_bed', frotTable: [0, 2, 3, 1], bedPart: 1, hidden: true, creative: false }, common));
  COLOR_BEDS[c] = foot;
});
void BED_DIRS;

// ids 362-399 are the last of this range (680-759 is flora's, 880+ magic's)
R(362, 'budding_crystal', { tex: 'budding_crystal', hardness: 1.5, tool: 'pick', sound: 'glass', light: 1, drop: 0, gentle: false, display: 'Budding Crystal' });
R(363, 'crystal_bud_small', { shape: 'cross', tex: 'crystal_bud_small', hardness: 1.5, sound: 'glass', light: 1, drop: 0, budStage: 0, display: 'Small Crystal Bud' });
R(364, 'crystal_bud_medium', { shape: 'cross', tex: 'crystal_bud_medium', hardness: 1.5, sound: 'glass', light: 2, drop: 0, budStage: 1, display: 'Medium Crystal Bud' });
R(365, 'crystal_bud_large', { shape: 'cross', tex: 'crystal_bud_large', hardness: 1.5, sound: 'glass', light: 4, drop: 0, budStage: 2, display: 'Large Crystal Bud' });
R(366, 'conduit', { tex: 'conduit', shape: 'boxes', boxes: [[5, 5, 5, 11, 11, 11]], solid: false, opaque: false, filter: 0, hardness: 3, tool: 'pick', light: 15, sound: 'glass', display: 'Conduit' });
R(367, 'hush_shrieker', { tex: { top: 'hush_shrieker_top', side: 'hush_shrieker_side', bottom: 'hush_shrieker_side' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 8, 16]], hardness: 3, sound: 'wool', drop: 0, xp: 5, display: 'Hush Shrieker' });
R(368, 'hush_catalyst', { tex: { top: 'hush_catalyst_top', side: 'hush_catalyst_side', bottom: 'hush_catalyst_side' }, hardness: 3, sound: 'wool', light: 6, drop: 0, xp: 5, display: 'Hush Catalyst' });
R(369, 'trial_cage', { tex: 'trial_cage', opaque: false, cutout: true, filter: 0, hardness: 50, tool: 'pick', drop: 0, light: 4, display: 'Trial Cage' });
const HEAD = [[4, 0, 4, 12, 8, 12]];
[['mirewalker_head', 'Mirewalker Head'], ['bone_archer_skull', 'Bone Archer Skull'], ['bloomer_head', 'Bloomer Head'], ['crawler_head', 'Crawler Head']].forEach(([n, d], i) =>
  R(370 + i, n, { tex: n, shape: 'boxes', boxes: HEAD, solid: true, opaque: false, filter: 0, hardness: 1, sound: 'stone', armor: { slot: 0, points: 0, toughness: 0 }, head: true, display: d }));   // 370-373
// mystery stew (suspicious stew): one item per flower effect, items 1704-1713
export const STEW_FX = [['night_sight', 100], ['saturation', 7], ['fire_ward', 80], ['weakness', 180], ['mend', 160], ['leap', 120], ['poison', 240], ['decay', 160], ['blindness', 160]];
STEW_FX.forEach(([fx, t], i) => I(1704 + i, 'mystery_stew_' + fx, { food: 6, sat: 0.6, maxStack: 1, icon: 'item_mystery_stew', eatFx: [[fx, 1, t, 1]], bowl: true, stew: fx, display: 'Mystery Stew' }));   // 1704-1712

// candles (systems/parity/wonders.js): 1-4 on one cell, lit with a striker (light 3 per candle), put out by use;
// the old candle (building.js) stays the lit single candle so old worlds keep their light
const CANDLE_BOXES = [[[7, 0, 7, 9, 6, 9]], [[4, 0, 6, 6, 6, 8], [9, 0, 7, 11, 5, 9]], [[4, 0, 6, 6, 6, 8], [9, 0, 6, 11, 5, 8], [6, 0, 9, 8, 4, 11]], [[4, 0, 5, 6, 6, 7], [9, 0, 5, 11, 5, 7], [5, 0, 9, 7, 5, 11], [9, 0, 9, 11, 4, 11]]];
if (B.candle !== undefined) Object.assign(BLOCKS[B.candle], { candles: 1, lit: true, light: 3 });
for (let n = 1; n <= 4; n++) for (const lit of [false, true]) {
  if (n === 1 && lit) continue;
  const id = 374 + (n - 1) * 2 + (lit ? 1 : 0) - (n > 1 ? 1 : 0);
  R(id, `candle_${n}${lit ? '_lit' : ''}`, { tex: lit ? 'candle_lit' : 'candle_unlit', icon: lit ? 'candle_icon' : 'candle_icon_unlit', icon2d: true, shape: 'boxes', boxes: CANDLE_BOXES[n - 1], solid: false, opaque: false, filter: 0, hardness: 0.1, sound: 'wool', light: lit ? 3 * n : 0, drop: B.candle ?? 0, dropN: [n, n], candles: n, lit, hidden: true, display: 'Candle' });   // 374-380
}

// ---------------------------------------------------------------- ids 29700-30199 (lead 2026-11-27; orient: false here,
// facings occupy 4000-28600). 29700-29827: 16 dyed candles x (1-4 candles) x (unlit, lit)
export const CANDLE_COLORS = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
const CANDLE_HEX = { white: '#eef0f0', light_gray: '#9d9d97', gray: '#4c5458', black: '#26262c', brown: '#835432', red: '#b02e26', orange: '#f08020', yellow: '#f8d03d', lime: '#80c71f', green: '#5e7c16', cyan: '#169c9c', light_blue: '#3ab3da', blue: '#3c44aa', purple: '#8932b8', magenta: '#c74ebd', pink: '#f38baa' };
const waxTint = (c, base = 'candle_unlit') => (img, r, k) => { const f = painterFor(base); if (f) f(img, r, k); const t = hex(c); for (let i = 0; i < img.length; i += 4) { if (!img[i + 3]) continue; const R0 = img[i], G0 = img[i + 1], B0 = img[i + 2], flame = R0 > 200 && G0 > 120 && B0 < 120; if (flame) continue; const l = (R0 + G0 + B0) / 3 / 200; img[i] = Math.min(255, t[0] * l); img[i + 1] = Math.min(255, t[1] * l); img[i + 2] = Math.min(255, t[2] * l); } };
export const COLOR_CANDLES = {};   // colour -> [ids by (n-1)*2 + lit]
CANDLE_COLORS.forEach((c, ci) => {
  addPainter(c + '_candle', waxTint(CANDLE_HEX[c])); addPainter(c + '_candle_lit', waxTint(CANDLE_HEX[c], 'candle_lit')); addPainter(c + '_candle_icon', waxTint(CANDLE_HEX[c], 'candle_icon_unlit')); addPainter(c + '_candle_icon_lit', waxTint(CANDLE_HEX[c], 'candle_icon'));
  const ids = [];
  for (let n = 1; n <= 4; n++) for (const lit of [0, 1]) {
    const id = 29700 + ci * 8 + (n - 1) * 2 + lit;
    R(id, n === 1 && !lit ? c + '_candle' : `${c}_candle_${n}${lit ? '_lit' : ''}`, { tex: lit ? c + '_candle_lit' : c + '_candle', icon: lit ? c + '_candle_icon_lit' : c + '_candle_icon', icon2d: true, shape: 'boxes', boxes: CANDLE_BOXES[n - 1], solid: false, opaque: false, filter: 0, hardness: 0.1, sound: 'wool', light: lit ? 3 * n : 0, drop: 29700 + ci * 8, dropN: [n, n], candles: n, lit: !!lit, candleColor: c, orient: false, hidden: !(n === 1 && !lit), display: c.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ') + ' Candle' });
    ids.push(id);
  }
  COLOR_CANDLES[c] = ids;
});

export const PARITY_IDS = { blocks: [300, 399], items: [[1680, 1729], [1470, 1499]], note: '680-759 flora compounds, 880+ magic', high: [29700, 30199] };
export const PB = B;
