// Relics and the dark-fantasy motifs (blocks 33200-33219, items 33300-33309, orient: false). Worker-safe: no three.js,
// no document. The set pieces that use the blocks: src/structgen/relics.js; what the relics do: src/systems/parity/relics.js;
// the voice: src/lore/voice.js; the canon: README "Lore canon".
//   33200 colossus_stone   weathered pale ashlar of the fallen colossi, cracked, lichen in the joints
//   33201 colossus_face    a carved closed eye weeping a dark streak (the colossi's faces, the faceless idol's mask)
//   33202 spire_stone      black glassy stone with violet seams: the spires the Hunger raised in one night
//   33203 ossuary_wall     skulls set in niches, rows of them, the Keepers' dead
//   33204 eclipse_stone    a black disc in a pale ring, a gold rim: the floor of the forgotten god's shrines
//   33205 dead_wood        grey dead trunk, split bark, no leaves ever again (the withered groves round cursed sites)
//   33206 black_thorns     thorn growth (cross shape): the crown that grew round the king who would not let go
//   33207 skull_candle     a skull with a candle stub on its crown (light 11)
//   33208 offering_bowl    a small stone bowl with coins and a burnt-down wick, left on graves
//   33209 pilgrim_staff    a staff stuck in the earth with a pale rag tied to it, at the head of a pilgrim's grave
//   33210 funeral_bell     a black iron bell hung in a frame; rings when touched (ui 'funeral_bell')
//   33211 colossus_crown   gold-shot stone of the colossi's crowns, thorn-pointed
//   33212 chained_stone    colossus stone wrapped in iron chain links
// Items 33300-33304: the relics (one each, maxStack 1 unless noted). Effects: src/systems/parity/relics.js.
import { registerBlock as R, registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';
import { UI_SCREENS } from '../registry.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), c[3] ?? 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
// clustered tone (Look: light / dark clusters lit from the top-left, never per-pixel noise): a 4x4 cell value + a texel jitter
const cluster = (r) => { const cells = []; for (let i = 0; i < 16; i++) cells.push(r()); return (x, y) => cells[(y >> 2) * 4 + (x >> 2)]; };
const toneOf = (pal, v) => pal[v < 0.3 ? 0 : v < 0.75 ? 1 : 2];
const tl = (x, y) => 1.08 - (x + y) * 0.006;   // top-left light
const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, sh(pal[ch], 0.92 + r() * 0.16)); })));

const P = {
  col: [hex('#8e8a80'), hex('#a8a498'), hex('#c2beb0')], colD: hex('#4e4a44'), lichen: hex('#7a8a52'),
  spire: [hex('#16121c'), hex('#221a2c'), hex('#2e2440')], vein: hex('#7a3cc8'),
  bone: [hex('#c4baa0'), hex('#d8d0b4'), hex('#ece4cc')], boneD: hex('#3a3228'),
  dead: [hex('#5c5650'), hex('#706a62'), hex('#86807a')], deadD: hex('#2e2a26'),
  thorn: hex('#2a1e1a'), thornL: hex('#4a3a30'), gold: hex('#d8a838'), goldD: hex('#8a6420'), iron: hex('#2c2c32'), ironL: hex('#5a5a64'),
};
// colossus stone: big ashlar courses (8 x 8), cracks, lichen in the bottom joints
const ashlar = (crack = true) => (px, r) => {
  const tone = cluster(r);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const joint = y % 8 === 7 || (x + (y >= 8 ? 4 : 0)) % 8 === 7;
    if (joint) { px(x, y, sh(y % 8 === 7 && r() < 0.35 ? P.lichen : P.colD, 0.9 + r() * 0.15)); continue; }
    px(x, y, sh(toneOf(P.col, tone(x, y) * 0.7 + r() * 0.3), tl(x, y)));
  }
  if (crack) { let x = 2 + Math.floor(r() * 10), y = 0; while (y < 16) { px(x, y, P.colD); y++; if (r() < 0.4) x += r() < 0.5 ? -1 : 1; } }
};
addPainter('colossus_stone', paint(ashlar(true)));
addPainter('colossus_face', paint((px, r) => {
  ashlar(false)(px, r);
  // a closed eye: a lid arc, lashes down, and a dark tear streak to the bottom
  for (let x = 3; x <= 12; x++) { const y = 6 + Math.round(Math.abs(x - 7.5) * 0.35); px(x, y, P.colD); px(x, y - 1, sh(P.col[2], 1.08)); }
  for (const x of [4, 6, 9, 11]) px(x, 8, P.colD);
  for (let y = 8; y < 16; y++) { px(8, y, sh(P.colD, 0.7 + r() * 0.2)); if (y > 11 && r() < 0.5) px(9, y, sh(P.colD, 0.85)); }
}));
addPainter('spire_stone', paint((px, r) => {
  const tone = cluster(r);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = Math.sin(x * 0.7 + y * 0.45 + 1.3) + Math.sin(y * 0.9 - x * 0.35);
    px(x, y, Math.abs(v) < 0.12 ? sh(P.vein, 0.8 + r() * 0.4) : sh(toneOf(P.spire, tone(x, y)), tl(x, y) * (x === y || x + 1 === y ? 1.25 : 1)));   // a glassy diagonal sheen
  }
}));
addPainter('ossuary_wall', paint((px, r) => {
  // a 2 x 2 grid of niches, a skull in each: brow, eye sockets, nose, teeth
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, sh(P.boneD, 0.85 + r() * 0.2));
  for (const [ox, oy] of [[0, 0], [8, 0], [0, 8], [8, 8]]) {
    const S = ['.bbbbb.', 'bBBBBBb', 'BkkBkkB', 'BkkBkkB', 'bBBkBBb', '.BtBtB.', '..bbb..'];
    S.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '.') return; const c = ch === 'k' ? hex('#141010') : ch === 't' ? P.bone[0] : ch === 'b' ? P.bone[0] : P.bone[2]; px(ox + x, oy + y, sh(c, tl(x, y) * (0.9 + r() * 0.15))); }));
  }
}));
addPainter('eclipse_stone', paint((px, r) => {
  const tone = cluster(r);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5);
    px(x, y, d < 4.2 ? sh(hex('#0c0a10'), 0.9 + r() * 0.15) : d < 5.3 ? sh(P.gold, 0.85 + r() * 0.25) : d < 6.4 ? sh(P.col[2], 1.1) : sh(toneOf(P.spire, tone(x, y)), 1));
  }
}));
addPainter('dead_wood_side', paint((px, r) => {
  for (let x = 0; x < 16; x++) { const split = r() < 0.18; for (let y = 0; y < 16; y++) px(x, y, split && r() < 0.8 ? sh(P.deadD, 0.85 + r() * 0.2) : sh(P.dead[(x * 7 + (y >> 2)) % 3], 0.9 + r() * 0.12)); }
}));
addPainter('dead_wood_top', paint((px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); px(x, y, d > 6.5 ? sh(P.dead[0], 0.9) : Math.abs(d % 2.2 - 1) < 0.35 ? sh(P.deadD, 1) : sh(P.dead[2], 0.9 + r() * 0.1)); }
  for (let k = 0; k < 6; k++) px(7 + k, 7 + (k & 1), P.deadD);   // the heart split
}));
addPainter('black_thorns', paint((px, r) => {
  // three stems that bend, thorns jutting both ways
  for (let s = 0; s < 3; s++) {
    let x = 3 + s * 5 + Math.floor(r() * 2);
    for (let y = 15; y > 1 + s; y--) {
      px(x, y, sh(P.thorn, 0.9 + r() * 0.3)); if (r() < 0.3) x += r() < 0.5 ? -1 : 1;
      if (y % 3 === 0) { const d = r() < 0.5 ? -1 : 1; px(x + d, y - 1, P.thornL); px(x + d * 2, y - 2, sh(P.thornL, 1.2)); }
    }
  }
}));
addPainter('skull_candle', art(['', '......ww', '......wY', '.......w', '....bbbbbbb', '...bBBBBBBBb', '...BkkBBBkkB', '...BkkBBBkkB', '...bBBBkBBBb', '....BtBtBtB', '.....bbbbb'],
  { w: hex('#f0e8d0'), Y: hex('#ffd860'), b: P.bone[0], B: P.bone[2], k: hex('#141010'), t: P.bone[1] }));
addPainter('offering_bowl', art(['', '', '', '', '', '', '', '', '', '.....oYo', '...ccgCgcc', '..sSSSSSSSs', '..ssSSSSSss', '...sssssss'],
  { o: hex('#3a2a1a'), Y: hex('#ffb040'), c: P.goldD, g: P.gold, C: hex('#ffe090'), s: hex('#5a5650'), S: hex('#8a8680') }));
addPainter('pilgrim_staff', art(['.......w', '......wWw', '.......w', '.......w', '......rRr', '.....rRrR', '......rr', '.......w', '.......w', '.......w', '.......w', '.......w', '.......w', '.......w', '.......w', '.......w'],
  { w: hex('#5a4630'), W: hex('#7a6448'), r: hex('#b8b0a0'), R: hex('#e4dccc') }));
addPainter('funeral_bell', paint((px, r) => {
  for (let y = 3; y < 14; y++) { const w = 2 + ((y - 3) * 0.45) | 0; for (let x = 8 - w; x < 8 + w; x++) px(x, y, sh(P.iron, 0.8 + r() * 0.3 + (x < 8 - w + 2 ? 0.6 : 0))); }
  for (let x = 4; x < 12; x++) px(x, 14, P.ironL); px(7, 2, P.ironL); px(8, 2, P.ironL); px(8, 15, sh(P.ironL, 0.8));
}));
addPainter('colossus_crown', paint((px, r) => {
  const tone = cluster(r);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const spike = y < 6 && Math.abs((x % 5) - 2) <= Math.floor(y / 2), band = y >= 9 && y <= 11;
    px(x, y, band ? sh(P.gold, 0.85 + r() * 0.3) : y < 6 && !spike ? sh(P.thorn, 0.9) : sh(toneOf([P.goldD, P.col[1], P.gold], tone(x, y)), tl(x, y)));
  }
}));
addPainter('chained_stone', paint((px, r) => {
  ashlar(false)(px, r);
  for (let x = 0; x < 16; x++) { const link = x % 4; for (const y of [6, 7, 8, 9]) { const edge = (y === 6 || y === 9) ? link !== 3 : link === 0 || link === 2; if (edge) px(x, y, sh(link === 0 ? P.ironL : P.iron, 0.9 + r() * 0.2)); } }
  for (let y = 10; y < 16; y++) if (r() < 0.25) px(Math.floor(r() * 16), y, sh(hex('#6a3a20'), 0.9));   // rust runs
}));
// item art
addPainter('item_pilgrim_ash', art(['', '', '', '', '....ppppp', '...pPPPPPp', '...pgGGGgp', '...pGGgGGp', '...pgGGGgp', '...pPPPPPp', '....ppppp'], { p: hex('#6a5a44'), P: hex('#8a7a60'), g: hex('#7a7672'), G: hex('#a8a4a0') }));
addPainter('item_thorn_circlet', art(['', '', '', '', '..t.t.t.t.t', '..TtTtTtTtT', '.tgggggggggt', '.gGgGgGgGgGg', '..gggggggggg', '', ''], { t: P.thorn, T: P.thornL, g: P.goldD, G: P.gold }));
addPainter('item_mourning_bell', art(['', '.......hh', '......h..h', '.......hh', '......iiii', '.....iIIIii', '.....iIIiii', '....iIIiiiii', '....iIiiiiii', '...iiiiiiiiii', '...LLLLLLLLLL', '.......cc'], { h: hex('#6a5a44'), i: P.iron, I: P.ironL, L: hex('#4a4a52'), c: hex('#8a8a90') }));
addPainter('item_eclipse_lens', art(['', '', '', '.....ggggg', '....gkkkkkg', '...gkkvkkkkg', '...gkvkkkkkg', '...gkkkkkkkg', '...gkkkkkkkg', '....gkkkkkg', '.....ggggg'], { g: P.gold, k: hex('#0c0a14'), v: hex('#8a5ae8') }));
addPainter('item_saints_knucklebone', art(['', '', '', '', '.....bb', '....bBBb', '....bBBb', '.....bb', '.....bB', '....bBBb', '....bBBb', '.....bb', '', ''], { b: P.bone[0], B: P.bone[2] }));

const STONE = { hardness: 2, tool: 'pick', sound: 'stone', orient: false };
R(33200, 'colossus_stone', { ...STONE, hardness: 3, display: 'Colossus Stone' });
R(33201, 'colossus_face', { ...STONE, hardness: 3, tex: { top: 'colossus_stone', side: 'colossus_face', bottom: 'colossus_stone' }, display: 'Weeping Stone' });
R(33202, 'spire_stone', { ...STONE, hardness: 6, display: 'Spire Stone' });
R(33203, 'ossuary_wall', { ...STONE, display: 'Ossuary Wall' });
R(33204, 'eclipse_stone', { ...STONE, hardness: 3, light: 2, tex: { top: 'eclipse_stone', side: 'spire_stone', bottom: 'spire_stone' }, display: 'Eclipse Stone' });
R(33205, 'dead_wood', { orient: false, tex: { top: 'dead_wood_top', side: 'dead_wood_side' }, hardness: 2, tool: 'axe', sound: 'wood', display: 'Dead Wood', flammable: true });
R(33206, 'black_thorns', { orient: false, shape: 'cross', hardness: 0.4, sound: 'grass', icon2d: true, display: 'Black Thorns' });
R(33207, 'skull_candle', { orient: false, shape: 'boxes', boxes: [[4, 0, 4, 12, 7, 12], [7, 7, 7, 9, 10, 9]], light: 11, hardness: 0.5, tool: 'pick', sound: 'stone', icon2d: true, display: 'Skull Candle' });
R(33208, 'offering_bowl', { orient: false, shape: 'boxes', boxes: [[3, 0, 3, 13, 3, 13]], light: 4, hardness: 0.5, tool: 'pick', sound: 'stone', icon2d: true, ui: 'offering_bowl', display: 'Offering Bowl' });
R(33209, 'pilgrim_staff', { orient: false, shape: 'boxes', boxes: [[7, 0, 7, 9, 16, 9]], hardness: 0.3, tool: 'axe', sound: 'wood', icon2d: true, display: 'Pilgrim\'s Staff' });
R(33210, 'funeral_bell', { orient: false, shape: 'boxes', boxes: [[4, 1, 4, 12, 15, 12]], hardness: 5, tool: 'pick', sound: 'stone', icon2d: true, ui: 'funeral_bell', display: 'Funeral Bell' });
R(33211, 'colossus_crown', { ...STONE, hardness: 3, display: 'Crown Stone' });
R(33212, 'chained_stone', { ...STONE, hardness: 3, display: 'Chained Stone' });

// the relics: what they are, in the world's voice; what they do lives in src/systems/parity/relics.js
export const RELICS = {
  pilgrim_ash: { id: 33300, display: 'Pilgrim\'s Ash', lore: 'What was left of one who walked until the road ended. It is warm in the hand.', maxStack: 16 },
  thorn_circlet: { id: 33301, display: 'Thorn Circlet', lore: 'It was a crown before it was a cage. It drinks what you kill, and it is never full.', armor: { slot: 0, points: 1, toughness: 0 }, durability: 220 },
  mourning_bell: { id: 33302, display: 'Mourning Bell', lore: 'Rung over the dead so they would stay down. They still remember the sound.' },
  eclipse_lens: { id: 33303, display: 'Eclipse Lens', lore: 'Black glass from the hour the Heart went dark. Look through it, and the night looks back.' },
  saints_knucklebone: { id: 33304, display: 'Saint\'s Knucklebone', lore: 'From a hand that gave everything away. Fortune follows it, and it asks for nothing.' },
};
for (const [name, o] of Object.entries(RELICS)) I(o.id, name, { display: o.display, maxStack: o.maxStack || 1, lore: o.lore, relic: name, ...(o.armor ? { armor: o.armor, durability: o.durability } : {}) });

// touching a funeral bell rings it (low, long, heard far); the systems file adds what the ring does to the dead
UI_SCREENS.funeral_bell = (game, be, x, y, z) => {
  game.audio?.play?.('bell', { pitch: 0.5, pos: { x: x + 0.5, y: y + 0.5, z: z + 0.5 } });
  game.events?.emit?.('funeral_bell', x, y, z);
};
UI_SCREENS.funeral_bell.audioOpen = true;

// leaving an offering in a grave's offering bowl (systems/offerings.js handles the ritual, chime, wicks and grace)
UI_SCREENS.offering_bowl = (game, be, x, y, z) => {
  game.events?.emit?.('offering_bowl', x, y, z);
};
UI_SCREENS.offering_bowl.audioOpen = true;
