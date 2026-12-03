// WP4 Alchemy and stations: content registration (blocks 820-859, items 1570-1639), painters, block entities,
// station screens and the alchemy system (thrown flasks, lingering clouds, drinking, mob effects, rimewalk,
// ember wart growth). Imported by content/index.js, so the worker registers the same ids; nothing here touches
// `document` or three.js at import time (screens build their DOM only when opened).
import { registerBlock as R, registerItem as I, BY_NAME as B, ITEMS, BLOCKS } from '../blocks.js';
import { addPainter, MEDIEVAL } from '../textures.js';
import { system, BE_TYPES, BE_TICK, UI_SCREENS } from '../registry.js';
import { FX_CTX, EFFECTS } from '../effects.js';
import { raycast } from '../physics.js';
import * as BR from '../brewing.js';
import * as CK from '../cooking.js';
import { smeltEntries } from '../recipebook.js';
import * as SM from '../smithing.js';
import { cuts } from '../stonecut.js';
import { CAMPFIRE_BOXES } from './campfire_model.js';
import { canMerge, mixInto, tailCopy } from '../magic/essence.js';   // similar things bundle; each item keeps its essence

// ---------------------------------------------------------------- painters
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const fill = (px, r, c, v = 0.12) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(c, 1 - v + r() * v * 2)); };
const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, shade(pal[ch], 0.92 + r() * 0.16)); })));
const STONE = hex('#7a7a80'), DARKST = hex('#3a3a40'), OAK = hex('#a87a44'), LOG = hex('#6a4a2a'), EMBER = hex('#ff7a20');
const STEEL = hex('#5a2a2e'), STEEL_HI = hex('#a04a40'), HANDLE = hex('#6a4a2a'), GLASS = hex('#c8e0f0');

const RING = ['#55525a', '#6a666e', '#7e7a80', '#46434b'].map(hex);   // dark fieldstone
function campfireTop(px, r, lit, fire = ['#ff7a20', '#c83c10', '#ffb030', '#5a1c0c']) {
  const crack = hex(fire[0]);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    const rim = x < 3 || x > 12 || z < 3 || z > 12, log = (x >= 4 && x <= 6) || (x >= 9 && x <= 11);
    let c;
    if (rim) c = shade(RING[(r() * 4) | 0], (x === 0 || z === 0 || x === 15 || z === 15 ? 0.8 : 1) * (0.92 + r() * 0.16));
    else if (log) {                                   // charred bark, the grain running along the log, a few live cracks
      c = shade(lit ? hex('#3c2618') : hex('#2c2826'), (x === 5 || x === 10 ? 1.25 : 0.85) + r() * 0.2);
      if (lit && r() < 0.13) c = shade(crack, 0.8 + r() * 0.35);
    } else c = lit ? shade(hex(fire[(r() * 4) | 0]), 0.9 + r() * 0.2) : shade(hex(r() < 0.25 ? '#8a8480' : '#4a4442'), 0.85 + r() * 0.3);
    px(x, z, c);
  }
}
function campfireSide(px, r, lit, ember = EMBER) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let c;
    if (y >= 12) c = shade(RING[(x + ((y / 2) | 0) * 3) % 4], (y === 12 ? 1.2 : y === 15 ? 0.7 : 1) * (0.9 + r() * 0.2));
    else { c = shade(lit ? hex('#4a2e1a') : hex('#332e2b'), (y === 9 ? 1.3 : y === 11 ? 0.75 : 1) * (0.85 + r() * 0.3)); if (lit && y === 11 && r() < 0.35) c = shade(ember, 0.7 + r() * 0.4); }
    px(x, y, c);
  }
}

const SOUL_EMBERS = ['#38b8e8', '#1868a8', '#90e8ff', '#0c2c4c'];

const P = {
  brewing_top: (i, r) => MEDIEVAL.brewing_top(i, r),
  brewing_side: (i, r) => MEDIEVAL.brewing_side(i, r),
  item_brewing_stand: art(['', '.......y', '......yyy', '.......y', '.......y', '..g....y....g', '.ggg...y...ggg', '.gpg...y...gpg', '.gpg...y...gpg', '..g..sssss..g', '....sssssss', '...sssssssss'], { y: hex('#e0b040'), g: GLASS, p: hex('#8a40c0'), s: STONE }),
  blast_top: (i, r) => MEDIEVAL.blast_top(i, r),
  blast_side: (i, r) => MEDIEVAL.blast_side(i, r),
  blast_front: (i, r) => MEDIEVAL.blast_front(i, r),
  blast_front_lit: (i, r) => MEDIEVAL.blast_front_lit(i, r),
  oven_top: (i, r) => MEDIEVAL.oven_top(i, r),
  oven_side: (i, r) => MEDIEVAL.oven_side(i, r),
  oven_front: (i, r) => MEDIEVAL.oven_front(i, r),
  oven_front_lit: (i, r) => MEDIEVAL.oven_front_lit(i, r),
  // campfire: the top is read at (x, z) by every box top (stones round the rim, bark on the two upper logs, coals between);
  // the sides at height (rows 12-15 the stones, rows 9-11 the upper logs). No painted flames: src/flamefield.js.
  campfire_top: paint((px, r) => campfireTop(px, r, true)),
  campfire_side: paint((px, r) => campfireSide(px, r, true)),
  soul_campfire_top: paint((px, r) => campfireTop(px, r, true, SOUL_EMBERS)),
  soul_campfire_side: paint((px, r) => campfireSide(px, r, true, hex(SOUL_EMBERS[0]))),
  campfire_out_top: paint((px, r) => campfireTop(px, r, false)),
  campfire_out_side: paint((px, r) => campfireSide(px, r, false)),
  stonecutter_top: paint((px, r) => { fill(px, r, STONE, 0.1); for (let x = 1; x < 15; x++) px(x, 7, hex('#d0d0d8')); for (let x = 3; x < 13; x++) px(x, 8, hex('#9a9aa0')); }),
  stonecutter_side: paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (y > 6) px(x, y, shade(y > 9 ? OAK : STONE, 0.85 + r() * 0.25)); for (let y = 1; y < 7; y++) for (let x = 5; x < 11; x++) if (Math.hypot(x - 7.5, y - 6.5) < 5.2) px(x, y, hex('#c8c8d0')); }),
  rime_ice: paint((px, r) => { fill(px, r, hex('#c4e4ff'), 0.06); for (let k = 0; k < 10; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; px(x, y, [255, 255, 255, 255]); px(x + 1, y, hex('#e8f4ff')); } }),
  buried_slag: paint((px, r) => { fill(px, r, hex('#4a3030'), 0.12); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (Math.abs(d - 5) < 0.8 || Math.abs(d - 2) < 0.6) px(x, y, shade(hex('#7a4a3a'), 0.9 + r() * 0.2)); } }),
  buried_slag_top: paint((px, r) => { fill(px, r, hex('#5a3a34'), 0.12); for (let k = 0; k < 8; k++) px((r() * 16) | 0, (r() * 16) | 0, hex('#8a5a40')); }),
  embersteel_block: paint((px, r) => { fill(px, r, STEEL, 0.08); for (let k = 0; k < 16; k++) { px(k, 0, STEEL_HI); px(0, k, STEEL_HI); px(k, 15, shade(STEEL, 0.6)); px(15, k, shade(STEEL, 0.6)); } }),
  item_glass_flask: art(['', '', '......bb', '......gg', '......gg', '.....g..g', '....g....g', '...g......g', '...g......g', '...g......g', '....g....g', '.....gggg'], { b: hex('#8a6a3a'), g: GLASS }),
  item_potion: art(['', '', '......bb', '......gg', '......gg', '.....gllg', '....gllllg', '...gllllllg', '...gllhllllg'.slice(0, 11), '...gllllllg', '....gllllg', '.....gggg'], { b: hex('#8a6a3a'), g: GLASS, l: hex('#c04ae0'), h: [255, 255, 255, 255] }),
  item_splash_potion: art(['', '', '......bb', '......gg..gg', '......gggg.g', '.....gllg..g', '....gllllgg', '...gllllllg', '...gllllllg', '...gllllllg', '....gllllg', '.....gggg'], { b: hex('#8a6a3a'), g: GLASS, l: hex('#e04a8a') }),
  item_lingering_potion: art(['', '......bb', '......gg', '......gg', '....gglggg', '...gllllllg', '..gllllllllg', '..gllllllllg', '..gllllllllg', '..gllllllllg', '...gllllllg', '....gggggg'], { b: hex('#8a6a3a'), g: GLASS, l: hex('#6a4ae0') }),
  item_tipped_arrow: paint((px) => { for (let n = 0; n < 11; n++) px(3 + n, 12 - n, [140, 100, 55, 255]); for (const [x, y] of [[13, 2], [12, 2], [13, 3], [12, 3], [11, 3]]) px(x, y, hex('#c04ae0')); px(2, 12, [240, 240, 240, 255]); px(3, 13, [240, 240, 240, 255]); px(2, 13, [240, 240, 240, 255]); }),
  item_ember_wart: art(['', '', '', '.....rr', '....rRRr..rr', '....rRRr.rRRr', '.....rr..rRRr', '......d...rr', '......d...d', '...rr.d..d', '..rRRrd.d', '..rRRr.dd', '...rr..d', '.......d'], { r: hex('#a02020'), R: hex('#e04030'), d: hex('#5a1a10') }),
  item_ember_dust: art(['', '', '', '', '.......o', '.....ooOo', '....oOOOoo', '...oOOyOOo', '..ooOyyyOoo', '..oOOOyOOOo', '...ooOOOoo', '.....ooo'], { o: hex('#c05010'), O: EMBER, y: hex('#ffe070') }),
  item_soured_cap: art(['', '', '', '....pppppp', '...pPPPPPPp', '..pPPwPPwPPp', '..pPPPPPPPPp', '...pppppppp', '......ss', '......ss', '......ss', '.....ssss'], { p: hex('#5a2a4a'), P: hex('#8a3a6a'), w: hex('#c8e070'), s: hex('#d8c8b0') }),
  item_gilded_slice: art(['', '', '', '', '...........g', '.........ggG', '.......ggGGr', '.....ggGGGrr', '...ggGGGGrr', '..gGGGGGrr', '..grrrrrr', '...rrrr'], { g: hex('#c09020'), G: hex('#ffe060'), r: hex('#ff5a5a') }),
  item_rift_breath: art(['', '', '......bb', '......gg', '......gg', '.....gvvg', '....gvVvvg', '...gvvvVvvg', '...gvVvvvvg', '...gvvvvVvg', '....gvvvvg', '.....gggg'], { b: hex('#5a3a6a'), g: GLASS, v: hex('#9a50d0'), V: hex('#e0b0ff') }),
  item_embersteel_scrap: art(['', '', '', '', '....ddd', '...dSSSd.dd', '..dSSHSSdSSd', '..dSSSSSSSSd', '...dSSSSSSd', '....dSSSd', '.....ddd'], { d: shade(STEEL, 0.6), S: STEEL, H: STEEL_HI }),
  item_embersteel_ingot: art(['', '', '', '', '', '.....HHHHHHH', '....HSSSSSSSd', '...HSSSSSSSd', '..HSSSSSSSd', '..dddddddd'], { H: STEEL_HI, S: STEEL, d: shade(STEEL, 0.55) }),
  item_upgrade_template: (i, r) => MEDIEVAL.upgrade_template(i, r),
};
const TRIM_COLORS = { tide: '#3ab0c0', ember: '#ff7a20', hush: '#40d0c0', keeper: '#d8c890', dusk: '#7a60c0', vault: '#e0e0f0' };
for (const [k, c] of Object.entries(TRIM_COLORS)) P['item_trim_' + k] = (i, r) => MEDIEVAL.trim(k, c)(i, r);
for (let s = 0; s < 4; s++) P['ember_wart_' + s] = paint((px, r) => { const h = 3 + s * 3; for (const x of [3, 7, 11]) for (let y = 15; y > 15 - h; y--) px(x + ((y + x) % 3 === 0 ? 1 : 0), y, shade(hex(s === 3 ? '#e03020' : '#902018'), 0.8 + r() * 0.4)); if (s === 3) for (const x of [3, 7, 11]) { px(x - 1, 15 - h, hex('#ff5a3a')); px(x + 1, 15 - h, hex('#ff5a3a')); } });
// embersteel tool and armour icons (same silhouettes as the other tiers, dark ember metal)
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
KINDS5.forEach(k => { P['item_embersteel_' + k] = art(TOOL_ART[k], { m: STEEL_HI, d: STEEL, h: HANDLE }); });
SLOTS4.forEach((s, i) => { P['item_embersteel_' + s] = art(ARMOR_ART[i], { m: STEEL_HI, d: STEEL }); });
for (const [n, f] of Object.entries(P)) addPainter(n, f);

// ---------------------------------------------------------------- blocks (820-859)
R(820, 'brewing_stand', { tex: { top: 'brewing_top', side: 'brewing_side', bottom: 'brewing_top' }, shape: 'boxes', boxes: [[1, 0, 1, 15, 2, 15], [7, 2, 7, 9, 14, 9]], hardness: 0.5, tool: 'pick', light: 1, ui: 'brewing', icon: 'item_brewing_stand', icon2d: true, display: 'Brewing Stand' });
for (let s = 0; s < 4; s++) R(821 + s, 'ember_wart_' + s, { shape: 'cross', hardness: 0, sound: 'grass', tex: 'ember_wart_' + s, drop: 1575, dropN: s === 3 ? [2, 4] : undefined, anim: 1, display: 'Ember Wart', wart: s });
R(825, 'blast_kiln', { tex: { top: 'blast_top', side: 'blast_side', front: 'blast_front' }, hardness: 3.5, tool: 'pick', ui: 'blast_kiln', display: 'Ore Kiln' });
R(826, 'blast_kiln_lit', { tex: { top: 'blast_top', side: 'blast_side', front: 'blast_front_lit' }, hardness: 3.5, tool: 'pick', light: 13, drop: 825, ui: 'blast_kiln', display: 'Ore Kiln' });
R(827, 'smoke_oven', { tex: { top: 'oven_top', side: 'oven_side', front: 'oven_front' }, hardness: 3.5, tool: 'pick', ui: 'smoke_oven', display: 'Smoke Oven' });
R(828, 'smoke_oven_lit', { tex: { top: 'oven_top', side: 'oven_side', front: 'oven_front_lit' }, hardness: 3.5, tool: 'pick', light: 13, drop: 827, ui: 'smoke_oven', display: 'Smoke Oven' });
// `ui` on the campfire only keeps a held raw food from being eaten when you click the fire; onUse does the work
R(829, 'campfire', { tex: { top: 'campfire_top', side: 'campfire_side', bottom: 'campfire_out_top' }, shape: 'boxes', boxes: CAMPFIRE_BOXES, hardness: 2, tool: 'axe', sound: 'wood', light: 15, damage: 1, ui: 'campfire', drop: 1001, dropN: [2, 2], display: 'Campfire' });
R(830, 'campfire_out', { tex: { top: 'campfire_out_top', side: 'campfire_out_side', bottom: 'campfire_out_top' }, shape: 'boxes', boxes: CAMPFIRE_BOXES, hardness: 2, tool: 'axe', sound: 'wood', ui: 'campfire', drop: 1001, dropN: [2, 2], display: 'Campfire' });
R(831, 'stonecutter', { tex: { top: 'stonecutter_top', side: 'stonecutter_side', bottom: 'oak_planks' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 9, 16]], hardness: 3.5, tool: 'pick', ui: 'stonecutter', display: 'Stonecutter' });
R(832, 'rime_ice', { opaque: false, translucent: true, filter: 2, hardness: 0.5, sound: 'glass', drop: 0, slip: 0.98, display: 'Rime Ice' });
R(833, 'buried_slag', { tex: { top: 'buried_slag_top', side: 'buried_slag' }, hardness: 30, tool: 'pick', tier: 3, display: 'Buried Slag' });
R(834, 'embersteel_block', { hardness: 50, tool: 'pick', tier: 3, display: 'Block of Embersteel' });

// ---------------------------------------------------------------- items (1570-1639)
const potionTip = s => ({ tint: BR.tintOf(s?.dmg | 0), glyphs: BR.glyphsOf(s?.dmg | 0) });
I(1570, 'glass_flask', { display: 'Glass Flask', maxStack: 16 });
I(1571, 'potion', { display: 'Flask', maxStack: 1, potion: 0, tintOf: s => BR.tintOf(s?.dmg | 0), tipOf: potionTip });
I(1572, 'splash_potion', { display: 'Splash Flask', maxStack: 1, potion: 1, tintOf: s => BR.tintOf(s?.dmg | 0), tipOf: potionTip });
I(1573, 'lingering_potion', { display: 'Lingering Flask', maxStack: 1, potion: 2, tintOf: s => BR.tintOf(s?.dmg | 0), tipOf: potionTip });
I(1574, 'tipped_arrow', { display: 'Tipped Arrow', potion: 3, tintOf: s => BR.tintOf(s?.dmg | 0), tipOf: potionTip });
I(1575, 'ember_wart', { display: 'Ember Wart', places: 821 });
I(1576, 'ember_dust', { display: 'Ember Dust' });
I(1577, 'soured_cap', { display: 'Soured Cap' });
I(1578, 'gilded_slice', { display: 'Gilded Slice' });
I(1579, 'rift_breath', { display: 'Rift Breath' });
I(1580, 'embersteel_scrap', { display: 'Embersteel Scrap' });
I(1581, 'embersteel_ingot', { display: 'Embersteel Ingot' });
I(1582, 'upgrade_template', { display: 'Emberforge Template' });
Object.keys(TRIM_COLORS).forEach((k, i) => I(1583 + i, 'trim_' + k, { display: 'Trim Template', trimPattern: k }));   // 1583-1588
// top tier: Embersteel, one step above skycrystal; fireproof as a dropped item (read by the drop code once hooked)
const EMBER_TIER = { name: 'embersteel', speed: 9, dur: 2031, dmg: 4, tier: 4 };
KINDS5.forEach((k, ki) => {
  const tool = { pickaxe: 'pick', axe: 'axe', shovel: 'shovel', sword: 'sword', hoe: 'hoe' }[k];
  const base = { pickaxe: 2, axe: 3, shovel: 1.5, sword: 4, hoe: 1 }[k];
  I(1590 + ki, 'embersteel_' + k, { tool, speed: EMBER_TIER.speed, tier: EMBER_TIER.tier, durability: EMBER_TIER.dur, damage: base + EMBER_TIER.dmg, fireproof: true, display: 'Embersteel ' + k[0].toUpperCase() + k.slice(1) });
});
SLOTS4.forEach((s, si) => I(1595 + si, 'embersteel_' + s, { armor: { slot: si, points: [3, 8, 6, 3][si], toughness: 3, knockResist: 0.1 }, durability: [407, 592, 555, 481][si], fireproof: true, display: 'Embersteel ' + s[0].toUpperCase() + s.slice(1) }));
export const ALCHEMY_IDS = { blocks: [820, 834], items: [1570, 1598] };

// ---------------------------------------------------------------- recipes (runtime, after every module evaluated)
// recipes.js imports gameplay_blocks.js, which imports this file: a static import here would run recipes.js
// before the workstation blocks exist. So the recipe module is fetched once everything has evaluated.
let recipesDone = false;
export function registerAlchemyRecipes(m) {
  if (recipesDone || !m?.RECIPES) return false;
  recipesDone = true;
  const { SMELT, FUEL, shaped, shapeless } = m;
  CK.useTables(SMELT, FUEL);
  const LOGS = [B.oak_log, B.birch_log, B.pine_log].filter(x => x !== undefined);
  const src = 'alchemy';
  shaped(['G G', ' G '], { G: B.glass }, B.glass_flask, 3, src);
  shaped([' E ', 'CCC'], { E: B.ember_core, C: B.cobblestone }, B.brewing_stand, 1, src);
  shapeless([B.ember_core], B.ember_dust, 2, src);
  shapeless([B.red_mushroom, B.brown_mushroom, B.reed_stalk], B.soured_cap, 1, src);
  shapeless([B.apple, B.gold_ingot], B.gilded_slice, 2, src);
  shaped(['III', 'IKI', 'SSS'], { I: B.iron_ingot, K: B.kiln, S: B.stone }, B.blast_kiln, 1, src);
  shaped([' L ', 'LKL', ' L '], { L: LOGS, K: B.kiln }, B.smoke_oven, 1, src);
  shaped([' S ', 'SCS', 'LLL'], { S: B.stick, C: B.coal, L: LOGS }, B.campfire, 1, src);
  shaped([' I ', 'SSS'], { I: B.iron_ingot, S: B.stone }, B.stonecutter, 1, src);
  shapeless([B.embersteel_scrap, B.embersteel_scrap, B.embersteel_scrap, B.embersteel_scrap, B.gold_ingot, B.gold_ingot, B.gold_ingot, B.gold_ingot], B.embersteel_ingot, 1, src);
  shaped(['EEE', 'EEE', 'EEE'], { E: B.embersteel_ingot }, B.embersteel_block, 1, src); shapeless([B.embersteel_block], B.embersteel_ingot, 9, src);
  shaped(['DTD', 'DCD', 'DDD'], { D: B.skycrystal, T: B.upgrade_template, C: B.cinderstone }, B.upgrade_template, 2, src);
  const TRIM_BASE = { tide: 'tidestone', ember: 'ember_bricks', hush: 'hush_vein', keeper: 'stone_bricks', dusk: 'duskstone', vault: 'palestone' };
  for (const k in TRIM_BASE) if (B[TRIM_BASE[k]] !== undefined) shaped(['DTD', 'DCD', 'DDD'], { D: B.skycrystal, T: B['trim_' + k], C: B[TRIM_BASE[k]] }, B['trim_' + k], 2, src);
  SMELT[B.buried_slag] = B.embersteel_scrap;
  if (FUEL[B.ember_core] === undefined) FUEL[B.ember_core] = 12;
  return true;
}
export function loadAlchemyRecipes() { return import('../recipes.js').then(m => { registerAlchemyRecipes(m); return m; }); }
// main thread: as soon as the module graph is done (the worker never needs recipes)
if (typeof document !== 'undefined') queueMicrotask(() => loadAlchemyRecipes().catch(e => console.error(e)));

// ---------------------------------------------------------------- block entities
BE_TYPES.brewing = BR.newStand;
BE_TYPES.blast_kiln = CK.newKiln;
BE_TYPES.smoke_oven = CK.newKiln;
BE_TYPES.campfire = CK.newCampfire;
const swapLit = (game, x, y, z, lit, off, on) => { const id = game.world.get(x, y, z); if (lit && id === off) game.world.set(x, y, z, on); if (!lit && id === on) game.world.set(x, y, z, off); };
BE_TICK.brewing = (game, be, x, y, z) => {
  const ev = BR.standTick(be);
  if (ev === 'done') { game.audio?.play('splash'); game.particles?.burst(x + 0.5, y + 0.9, z + 0.5, 0xc070ff, 10, 0.05); }
  if (be.brew > 0 && Math.random() < 0.15) (game.particles?.mist ? game.particles.mist(x + 0.5, y + 0.9, z + 0.5, 0xd0a0ff) : game.particles?.spark(x + 0.5, y + 0.9, z + 0.5, 0xd0a0ff));   // the brew's vapour
};
const kilnTicker = (station, off, on) => (game, be, x, y, z) => {
  const { lit } = CK.kilnTick(be, station, { bucket: B.bucket });
  swapLit(game, x, y, z, lit, B[off], B[on]);
  if (lit && Math.random() < 0.12) game.particles?.spark(x + 0.5, y + 1, z + 0.5, station === 'oven' ? 0x9a9a9a : 0xff9a40);
};
BE_TICK.blast_kiln = kilnTicker('blast', 'blast_kiln', 'blast_kiln_lit');
BE_TICK.smoke_oven = kilnTicker('oven', 'smoke_oven', 'smoke_oven_lit');
BE_TICK.campfire = (game, be, x, y, z) => {
  const w = game.world, id = w.get(x, y, z);
  if (id !== B.campfire && id !== B.campfire_out) return;
  const lit = id === B.campfire;
  if (lit && !CK.campfireBurn(be)) { w.set(x, y, z, B.campfire_out); game.audio?.play('fuse'); game.particles?.burst?.(x + 0.5, y + 0.5, z + 0.5, 0x9a9a9a, 8, 0.04); return; }   // the fuel is spent: it goes out
  for (const out of CK.campfireTick(be, lit)) game.entities?.dropItem(out, 1, x + 0.5, y + 0.6, z + 0.5);
  if (lit && Math.random() < 0.25) {
    const below = BLOCKS[Math.max(0, w.get(x, y - 1, z))]?.name, hgt = CK.smokeHeight(below);
    // a rising column of slow sparks: grey smoke, taller over a straw bale
    const pr = game.particles; if (pr?.add && pr.burst) { for (let k = 0; k < 2; k++) pr.spark(x + 0.3 + Math.random() * 0.4, y + 0.6 + Math.random() * hgt * 0.15, z + 0.3 + Math.random() * 0.4, k ? 0x8a8a8a : 0xbababa); }
  }
};
// campfire: raw food goes on, a shovel puts it out, a striker lights it again
function campfireUse({ x, y, z, game, stack }) {
  const p = game.player, d = stack && ITEMS[stack.id], w = game.world, id = w.get(x, y, z);
  const be = game.blockEntity(x, y, z, 'campfire');
  if (d?.tool === 'shovel' && id === B.campfire) { w.set(x, y, z, B.campfire_out); game.audio?.play('fuse'); p.damageHeld?.(1); return; }
  if (d?.name === 'flint_striker' && id === B.campfire_out && !((be.fuel ?? CK.CAMPFIRE_FUEL_START) > 0)) { game.ui?.toast?.('Nothing to burn: throw wood or coal on it first'); return; }
  if (d?.name === 'flint_striker' && id === B.campfire_out) { w.set(x, y, z, B.campfire); game.audio?.play('ignite'); p.damageHeld?.(1); return; }
  if (stack && CK.campfireFuel(be, stack.id)) { if (p.mode !== 'creative') p.consumeHeld(); game.audio?.place?.('wood'); if (id === B.campfire) game.particles?.burst?.(x + 0.5, y + 0.5, z + 0.5, 0xff9a40, 6, 0.05); return; }   // wood or coal thrown on keeps it burning
  if (stack && CK.campfireAdd(be, stack.id)) { if (p.mode !== 'creative') p.consumeHeld(); game.audio?.place?.('wood'); }
}
const placeBE = type => ({ x, y, z, game }) => game.blockEntity(x, y, z, type);
Object.assign(BLOCKS[B.campfire], { onUse: campfireUse, onPlace: placeBE('campfire') });
Object.assign(BLOCKS[B.campfire_out], { onUse: campfireUse, onPlace: placeBE('campfire') });
for (const n of ['blast_kiln', 'smoke_oven']) BLOCKS[B[n]].onPlace = placeBE(n);
BLOCKS[B.brewing_stand].onPlace = placeBE('brewing');

// ---------------------------------------------------------------- item use: flasks, drinking, throwing, dipping
const state = { flights: [], clouds: [], drink: null };
export const ALCHEMY_STATE = state;
function openIfStation(game, hit) {
  if (hit && hit.def?.ui && !game.player.sneak) { game.openBlockUI(hit.def, hit.x, hit.y, hit.z); return true; }
  return false;
}
function lookDir(game) {
  const t = game.target?.(); if (t?.dir) return t.dir;
  const p = game.player, cp = Math.cos(p.pitch || 0);
  return { x: -Math.sin(p.yaw) * cp, y: Math.sin(p.pitch || 0), z: -Math.cos(p.yaw) * cp };
}
ITEMS[B.glass_flask].onUse = ({ game, hit }) => {
  if (openIfStation(game, hit)) return;
  const p = game.player, cam = game.camera?.position || { x: p.pos.x, y: p.pos.y + 1.6, z: p.pos.z };
  const lh = raycast(game.world, cam, lookDir(game), 5, d => d.liquid || d.solid);
  let got = null;
  if (lh?.def?.name === 'water') got = [B.potion, { dmg: BR.code('water') }];
  else if (lh?.def?.name === 'void_crystal' && game.world.dim === 2) got = [B.rift_breath, null];
  if (!got) return;
  p.consumeHeld(); const left = p.give(got[0], 1, got[1]); if (left && !game.stash?.([{ id: got[0], n: 1, ...(got[1] || {}) }])) game.dropStack?.({ id: got[0], n: 1, ...(got[1] || {}) });
  game.audio?.play('splash');
};
// drinking is a hold action (32 ticks): main.js calls onUse every few ticks while the button is held
ITEMS[B.potion].onUse = ({ game, hit }) => {
  if (openIfStation(game, hit)) return;
  const p = game.player;
  if (!state.drink || state.drink.slot !== p.sel) state.drink = { slot: p.sel, start: game.ticks, last: game.ticks };
  state.drink.last = game.ticks;
};
function tickDrink(game) {
  const d = state.drink; if (!d) return;
  const p = game.player, s = p.inv[p.sel];
  if (p.sel !== d.slot || s?.id !== B.potion || game.ticks - d.last > 8) { state.drink = null; return; }
  const t = game.ticks - d.start;
  if (t % 4 === 0) { game.audio?.play('swim'); game.particles?.burst(p.pos.x - Math.sin(p.yaw) * 0.4, p.pos.y + 1.4, p.pos.z - Math.cos(p.yaw) * 0.4, parseInt(BR.tintOf(s.dmg | 0).slice(1), 16), 3, 0.04); }
  if (t >= 32) {
    BR.applyCode(p.fx, s.dmg | 0, 1, BR.FORM_DUR[0] * (1 + 0.15 * Math.min(3, s.bh | 0)));   // brewed in a hall (src/works: stack.bh) lasts longer
    if (p.mode !== 'creative') p.inv[p.sel] = { id: B.glass_flask, n: 1 };
    game.audio?.play('burp'); state.drink = null; game.ui?.refresh?.(); game.events?.emit('flag', 'brewed');
  }
}
function throwFlask({ game, hit, stack }) {
  if (openIfStation(game, hit)) return;
  const p = game.player;
  // sneak-use a lingering flask to tip up to 8 arrows from the inventory
  if (p.sneak && stack.id === B.lingering_potion) {
    const n = Math.min(8, p.count(B.arrow)); if (!n) return;
    p.take(B.arrow, n); const c = stack.dmg | 0;
    if (p.mode !== 'creative') p.inv[p.sel] = { id: B.glass_flask, n: 1 };
    const left = p.give(B.tipped_arrow, n, { dmg: c }); if (left && !game.stash?.([{ id: B.tipped_arrow, n: left, dmg: c }])) game.dropStack?.({ id: B.tipped_arrow, n: left, dmg: c });
    game.audio?.play('splash'); game.ui?.refresh?.(); return;
  }
  const cam = game.camera?.position || { x: p.pos.x, y: p.pos.y + 1.6, z: p.pos.z }, d = lookDir(game);
  state.flights.push({ x: cam.x + d.x * 0.5, y: cam.y + d.y * 0.5, z: cam.z + d.z * 0.5, vx: d.x * 0.5, vy: d.y * 0.5 + 0.1, vz: d.z * 0.5, c: stack.dmg | 0, form: BR.formOf(stack.id), age: 0 });
  if (p.mode !== 'creative') p.consumeHeld();
  game.useCd = 10; game.audio?.play('bow');
}
ITEMS[B.splash_potion].onUse = throwFlask;
ITEMS[B.lingering_potion].onUse = throwFlask;

// apply one code to a target (player or mob)
export function dose(game, t, c, scale = 1, durMul = 1) {
  if (!t?.fx) return 0;
  const n = BR.applyCode(t.fx, c, scale, durMul);
  if (BR.kindOf(c).key === 'water' && t.burn) t.burn = 0;
  return n;
}
export function splashAt(game, x, y, z, c, form = 1, direct = null) {
  const targets = [game.player, ...(game.entities?.list || [])];
  for (const [t, s] of BR.splashTargets(x, y, z, targets, direct)) dose(game, t, c, s, BR.FORM_DUR[1]);
  if (form === 2) state.clouds.push(BR.makeCloud(x, y, z, c));
  game.particles?.burst(x, y, z, parseInt(BR.tintOf(c).slice(1), 16), 30, 0.2);
  game.audio?.brk?.('glass');
}
// tipped arrow hit (called by the arrow hook in entities.js)
export function arrowHit(game, target, c) { return dose(game, target, c, 1, BR.FORM_DUR[3]); }
function tickFlights(game) {
  const w = game.world;
  for (let i = state.flights.length - 1; i >= 0; i--) {
    const f = state.flights[i]; f.age++;
    let impact = null, direct = null;
    const steps = 3;
    for (let k = 0; k < steps && !impact; k++) {
      f.x += f.vx / steps; f.y += f.vy / steps; f.z += f.vz / steps;
      const b = w.get(Math.floor(f.x), Math.floor(f.y), Math.floor(f.z));
      if (b < 0) { impact = 'lost'; break; }
      if (b > 0 && BLOCKS[b]?.solid) { impact = 'block'; break; }
      for (const e of game.entities?.list || []) {
        if (e.dead) continue;
        const hw = (e.w || 0.6) / 2;
        if (Math.abs(f.x - e.pos.x) < hw + 0.1 && Math.abs(f.z - e.pos.z) < hw + 0.1 && f.y >= e.pos.y - 0.1 && f.y <= e.pos.y + (e.h || 1.8) + 0.1) { impact = 'mob'; direct = e; break; }
      }
    }
    f.vy -= 0.05; f.vx *= 0.99; f.vy *= 0.99; f.vz *= 0.99;
    if (!impact && f.age % 1 === 0) { const P = game.particles, h = parseInt(BR.tintOf(f.c).slice(1), 16); P?.mist ? P.mist(f.x, f.y, f.z, h, 1, 0.05) : P?.spark(f.x, f.y, f.z, h); }
    if (impact || f.age > 200) {
      state.flights.splice(i, 1);
      if (impact && impact !== 'lost') splashAt(game, f.x, f.y, f.z, f.c, f.form, direct);
    }
  }
}
function tickClouds(game) {
  const targets = [game.player, ...(game.entities?.list || [])];
  for (let i = state.clouds.length - 1; i >= 0; i--) {
    const cl = state.clouds[i], { hits, alive } = BR.cloudStep(cl, targets, game.ticks);
    for (const t of hits) dose(game, t, cl.c, 0.5, BR.FORM_DUR[2]);
    if (game.ticks % 2 === 0) { const a = Math.random() * 6.283, rr = Math.random() * cl.r; const P = game.particles, h = parseInt(BR.tintOf(cl.c).slice(1), 16); P?.mist ? P.mist(cl.x + Math.cos(a) * rr, cl.y + 0.1, cl.z + Math.sin(a) * rr, h, 1, 0.1) : P?.spark(cl.x + Math.cos(a) * rr, cl.y + 0.1, cl.z + Math.sin(a) * rr, h); }
    if (!alive) state.clouds.splice(i, 1);
  }
}
// rimewalk boots: still water under and around the player freezes to rime ice that melts again
function tickRimewalk(game) {
  const p = game.player, lv = p.armor?.[3]?.ench?.rimewalk || 0;
  if (!lv || !p.onGround || game.ticks % 2) return;
  const w = game.world, r = 2 + lv, px = Math.floor(p.pos.x), py = Math.floor(p.pos.y) - 1, pz = Math.floor(p.pos.z);
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (dx * dx + dz * dz > r * r) continue;
    const x = px + dx, z = pz + dz;
    if (w.get(x, py, z) === B.water && w.get(x, py + 1, z) === 0) { w.set(x, py, z, B.rime_ice); game.schedule?.(x, py, z, 60 + ((Math.random() * 60) | 0), 'rime_melt'); }
  }
}

// ---------------------------------------------------------------- the alchemy system
let initFor = null;
function init(game) {
  if (initFor === game) return; initFor = game;
  if (!recipesDone) loadAlchemyRecipes().catch(e => console.error(e));
  // golden apples give golden hearts (absorption) as well as their instant health
  game.events?.on?.('eat', id => { if (id === B.golden_apple) game.player.fx.add('absorption', 1, 2400); });
  // ember wart falls from ashsoil now and then (the realm's own patches come with worldgen)
  game.events?.on?.('mine', (was, x, y, z) => {
    if (game.player?.mode === 'creative') return;
    if (was === B.ashsoil && Math.random() < 0.06) game.entities?.dropItem(B.ember_wart, 1, x + 0.5, y + 0.5, z + 0.5);
    // until worldgen places buried slag, magma rock in the Ember Realm hides a scrap now and then
    if (was === B.magma_rock && game.world.dim === 1 && Math.random() < 0.015) game.entities?.dropItem(B.embersteel_scrap, 1, x + 0.5, y + 0.5, z + 0.5);
  });
}
export const ALCHEMY = system({
  name: 'alchemy',
  tick(game) {
    FX_CTX.game = game;
    init(game);
    // mob effects tick in entities.js tick (one owner, so timers do not run twice)
    if (state.flights.length) tickFlights(game);
    if (state.clouds.length) tickClouds(game);
    tickDrink(game);
    tickRimewalk(game);
  },
  randomTick(game, x, y, z, id) {
    const d = BLOCKS[id];
    if (d?.wart !== undefined) {
      if (d.wart < 3 && game.world.get(x, y - 1, z) === B.ashsoil && Math.random() < 0.1) game.world.set(x, y, z, id + 1);
      return true;
    }
    if (id === B.rime_ice && Math.random() < 0.3) { game.world.set(x, y, z, B.water); return true; }
    return false;
  },
  onScheduled(game, x, y, z, kind) {
    if (kind !== 'rime_melt' || game.world.get(x, y, z) !== B.rime_ice) return;
    const p = game.player, on = Math.floor(p.pos.x) === x && Math.floor(p.pos.z) === z && Math.floor(p.pos.y) - 1 === y;
    if (on && p.armor?.[3]?.ench?.rimewalk) game.schedule(x, y, z, 40, 'rime_melt'); else game.world.set(x, y, z, B.water);
  },
  save() { return { clouds: state.clouds.map(c => ({ ...c, dose: {} })) }; },
  load(o) { state.flights = []; state.drink = null; state.clouds = (o?.clouds || []).map(c => ({ ...c, dose: {} })); },
});

// ---------------------------------------------------------------- screens (DOM only when opened)
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
function css() {
  if (document.getElementById('alc-css')) return;
  const s = el('style'); s.id = 'alc-css';
  s.textContent = `.alc-row{display:flex;gap:14px;align-items:center;justify-content:center;margin:6px 0 10px}
.alc-col{display:flex;flex-direction:column;align-items:center;gap:6px}
.alc-bar{width:8px;height:44px;background:rgba(0,0,0,.45);position:relative;border:1px solid rgba(255,255,255,.15)}
.alc-bar i{position:absolute;left:0;right:0;bottom:0;height:calc(var(--v,0)*100%);background:var(--c,#c070ff)}
.alc-hbar{width:44px;height:6px;background:rgba(0,0,0,.45);position:relative;border:1px solid rgba(255,255,255,.15)}
.alc-hbar i{position:absolute;left:0;top:0;bottom:0;width:calc(var(--v,0)*100%);background:var(--c,#ff9a40)}
.alc-bottles{display:flex;gap:10px}
.alc-glyph{font-size:22px;opacity:.75;text-align:center;letter-spacing:4px}
.alc-cuts{display:grid;grid-template-columns:repeat(4,var(--slot));gap:2px;max-height:calc(var(--slot)*3 + 6px);overflow:auto;min-width:calc(var(--slot)*4 + 6px)}
.alc-cuts .slot{cursor:pointer}.alc-cuts .slot.sel{outline:2px solid #ffd870}
.alc-tint{position:absolute;inset:0;mix-blend-mode:multiply;pointer-events:none}`;
  document.head.appendChild(s);
}
const giveBack = (game, slots) => { const p = game.player; for (let i = 0; i < slots.length; i++) { const s = slots[i]; if (!s) continue; const { id, n, ...extra } = s; const l = p.give(id, n, Object.keys(extra).length ? extra : null); if (l) game.dropStack({ ...s, n: l }); slots[i] = null; } };
// a take-only output slot: the cursor gets the result, then onTake runs
function outputSlot(ui, arr, i, onTake) {
  const g = ui.grid(arr, i, 1, 1, () => false);
  [...g.children][0].onmousedown = (e) => {
    e.preventDefault(); const s = arr[i]; if (!s) return;
    const c = ui.cursor;
    if (c && !(c.id === s.id && !c.dmg && !s.dmg && !c.ench && canMerge(c, s) && c.n + s.n <= (ITEMS[s.id].maxStack || 64))) return;
    if (c) { mixInto(c, s, s.n); c.n += s.n; } else ui.cursor = s;
    arr[i] = null; onTake?.(s, e); ui.drawCursor(); ui.refresh(); ui.screen?.redraw?.();
  };
  return g;
}
function screenShell(ui, glyph, body, redraws, quickMove, onClose) {
  css();
  const panel = el('div', 'panel');
  panel.append(el('div', 'alc-glyph', glyph), body, ui.playerInvSection(redraws));
  const scr = ui.show(panel);
  scr.redraw = () => redraws.forEach(f => f());
  scr.tick = scr.redraw;
  if (quickMove) scr.quickMove = quickMove;
  if (onClose) scr.onClose = onClose;
  return scr;
}
const bar = (cls, color) => { const b = el('div', cls), i = el('i'); b.style.setProperty('--c', color); b.append(i); b.set = v => b.style.setProperty('--v', Math.max(0, Math.min(1, v))); return b; };

UI_SCREENS.brewing = (game, be) => {
  const ui = game.ui, p = game.player, s = be.slots, redraws = [];
  const isBottle = st => BR.formOf(st.id) >= 0 && BR.formOf(st.id) <= 2;
  const bottles = el('div', 'alc-bottles');
  for (let i = 0; i < 3; i++) { const g = ui.grid(s, i, 1, 1, isBottle); bottles.append(g); redraws.push(g.redraw); }
  const ing = ui.grid(s, 3, 1, 1, st => BR.formOf(st.id) < 0);   // ember dust is fuel and an ingredient
  const fuel = ui.grid(s, 4, 1, 1, st => BR.isFuel(st.id));
  const brewBar = bar('alc-bar', '#c070ff'), fuelBar = bar('alc-hbar', '#ff9a40');
  const left = el('div', 'alc-col'); left.append(fuel, fuelBar);
  const mid = el('div', 'alc-col'); const top = el('div', 'alc-row'); top.append(ing, brewBar); mid.append(top, bottles);
  const body = el('div', 'alc-row'); body.append(left, mid);
  redraws.push(ing.redraw, fuel.redraw, () => { brewBar.set(be.brew ? 1 - be.brew / BR.BREW_TICKS : 0); fuelBar.set(be.fuel / BR.FUEL_CHARGES); });
  const scr = screenShell(ui, 'Brewing Stand', body, redraws, (arr, i) => {
    const st = arr[i]; let l;
    if (arr === s) l = ui.moveInto(st, p.inv, 0, 36);
    else if (isBottle(st)) { l = st.n; for (let k = 0; k < 3 && l; k++) if (!s[k]) { s[k] = tailCopy({ ...st, n: l }, 1); l--; } }
    else if (BR.isFuel(st.id) && (!s[4] || s[4].n < 64)) l = ui.moveInto(st, s, 4, 5);
    else l = ui.moveInto(st, s, 3, 4);
    if (!l) arr[i] = null; else st.n = l;
  });
  scr.redraw();
};
function kilnScreen(station, glyph) {
  return (game, be) => {
    const ui = game.ui, p = game.player, s = be.slots, redraws = [];
    const inG = ui.grid(s, 0, 1, 1, st => CK.recipeFor(station, st.id) !== null);
    const fuelG = ui.grid(s, 1, 1, 1, st => CK.TABLES.fuel[st.id] !== undefined);
    const outG = outputSlot(ui, s, 2, () => { const xp = CK.takeXp(be); if (xp) (game.xpOrbs ? game.xpOrbs(xp) : p.addXp(xp)); });
    const flame = bar('alc-bar', '#ff8a30'), prog = bar('alc-hbar', '#e8e8e8');
    const col = el('div', 'alc-col'); col.append(inG, flame, fuelG);
    const body = el('div', 'alc-row'); body.append(col, prog, outG);
    redraws.push(inG.redraw, fuelG.redraw, outG.redraw, () => { flame.set(be.burnMax ? be.burn / be.burnMax : 0); prog.set(be.progress / (be.need || CK.FAST_TICKS)); });
    const scr = screenShell(ui, glyph, body, redraws, (arr, i) => {
      const st = arr[i]; let l;
      if (arr === s) { l = ui.moveInto(st, p.inv, 0, 36); if (i === 2 && !l) { const xp = CK.takeXp(be); if (xp) (game.xpOrbs ? game.xpOrbs(xp) : p.addXp(xp)); } }
      else if (CK.recipeFor(station, st.id) !== null) l = ui.moveInto(st, s, 0, 1);
      else if (CK.TABLES.fuel[st.id] !== undefined) l = ui.moveInto(st, s, 1, 2);
      else l = st.n;
      if (!l) arr[i] = null;
    });
    // the recipe book here too, with only what this oven can cook: a click puts the input in
    ui.attachRecipeBook?.(scr, smeltEntries().filter(e => CK.recipeFor(station, e.groups[0].ids[0]) !== null),
      { station: () => s, apply: (e) => { ui.fillFrom(e, s, 0, 1); scr.redraw?.(); } });
    scr.redraw();
  };
}
UI_SCREENS.blast_kiln = kilnScreen('blast', 'Blast Kiln');
UI_SCREENS.smoke_oven = kilnScreen('oven', 'Smoke Oven');

UI_SCREENS.smithing = (game) => {
  const ui = game.ui, p = game.player, slots = [null, null, null], out = [null], redraws = [];
  const recompute = () => { const r = SM.smith(slots[0], slots[1], slots[2]); out[0] = r ? r.result : null; outG.redraw(); };
  const tG = ui.grid(slots, 0, 1, 1, st => ITEMS[st.id]?.name === SM.UPGRADE_TEMPLATE || !!SM.TRIM_PATTERNS[ITEMS[st.id]?.name], recompute);
  const bG = ui.grid(slots, 1, 1, 1, st => !!ITEMS[st.id]?.armor || SM.upgradeTarget(st.id) !== null, recompute);
  const aG = ui.grid(slots, 2, 1, 1, st => ITEMS[st.id]?.name === SM.UPGRADE_MATERIAL || !!SM.TRIM_MATERIALS[ITEMS[st.id]?.name], recompute);
  const outG = outputSlot(ui, out, 0, () => { SM.consume(slots); game.audio?.play('enchant'); game.events?.emit('flag', 'smithed'); tG.redraw(); bG.redraw(); aG.redraw(); recompute(); });
  const body = el('div', 'craft-row'); body.append(tG, bG, aG, el('div', 'arrow', '&#10140;'), outG);
  redraws.push(tG.redraw, bG.redraw, aG.redraw, outG.redraw);
  const scr = screenShell(ui, 'Smithing Table', body, redraws, (arr, i) => {
    const st = arr[i]; let l;
    if (arr === slots) l = ui.moveInto(st, p.inv, 0, 36);
    else { const n = ITEMS[st.id]?.name, k = n === SM.UPGRADE_TEMPLATE || SM.TRIM_PATTERNS[n] ? 0 : SM.TRIM_MATERIALS[n] || n === SM.UPGRADE_MATERIAL ? 2 : 1; l = ui.moveInto(st, slots, k, k + 1); }
    if (!l) arr[i] = null; recompute();
  }, () => giveBack(game, slots));
  scr.tick = null; scr.redraw();
};

UI_SCREENS.stonecutter = (game) => {
  const ui = game.ui, p = game.player, slots = [null], out = [null], redraws = [];
  let pick = -1, options = [];
  const list = el('div', 'alc-cuts');
  const refreshOut = () => { const o = options[pick]; out[0] = o && slots[0] ? { id: o.out, n: o.n } : null; outG.redraw(); };
  const rebuild = () => {
    options = slots[0] ? cuts(slots[0].id) : []; if (pick >= options.length) pick = -1;
    list.innerHTML = '';
    options.forEach((o, k) => { const c = ui.slotEl({ id: o.out, n: o.n }, k === pick ? 'sel' : ''); c.onmousedown = (e) => { e.preventDefault(); pick = k; game.audio?.play('click'); rebuild(); }; list.append(c); });
    refreshOut();
  };
  const inG = ui.grid(slots, 0, 1, 1, st => cuts(st.id).length > 0, rebuild);
  const outG = outputSlot(ui, out, 0, (taken, e) => {
    if (slots[0] && --slots[0].n <= 0) slots[0] = null;
    // shift: keep cutting into the inventory while there is stone
    if (e?.shiftKey) {
      const o = options[pick], cur = ui.cursor; ui.cursor = null;
      let left = p.give(cur.id, cur.n);
      while (!left && slots[0] && o) { left = p.give(o.out, o.n); if (--slots[0].n <= 0) slots[0] = null; }
      if (left && !game.stash?.([{ id: taken.id, n: left }])) game.dropStack({ id: taken.id, n: left });
    }
    game.audio?.dig?.('stone'); inG.redraw(); rebuild();
  });
  const body = el('div', 'alc-row'); body.append(inG, list, outG);
  redraws.push(inG.redraw, outG.redraw);
  const scr = screenShell(ui, 'Stonecutter', body, redraws, (arr, i) => {
    const st = arr[i]; let l;
    if (arr === slots) l = ui.moveInto(st, p.inv, 0, 36); else if (cuts(st.id).length) l = ui.moveInto(st, slots, 0, 1); else l = st.n;
    if (!l) arr[i] = null; rebuild();
  }, () => giveBack(game, slots));
  scr.tick = null; rebuild();
};
