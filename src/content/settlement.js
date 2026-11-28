// Settlement decoration blocks (structures builder, Leif 2026-11-28: "reworked textures and art for the blocks we use"):
// wagon wheels for carts and wagons, blighted soil where evil darkens the ground, gravestones, marble for statues and
// fountains (white for royal and good places, black for the dark), raised flower beds for parks and gardens.
// Ids 32800-32817 (orient: false; the underworld pack ends at 32614, the Pile holds 32400, coins 32500). Painters
// follow the atlas rules: short hue-shifted ramps, deliberate pixel clusters, light from the top-left, seamless tiling.
import { registerBlock as R } from '../blocks.js';
import { addPainter } from '../textures.js';

export const SETTLEMENT_BASE = 32800;
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f, a) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), a ?? c[3] ?? 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
const P = (n, fn) => addPainter(n, paint(fn));
// a wrapping value noise (seamless at 16) from the tile's rng
const vnoise = (r, n = 4) => { const g = []; for (let k = 0; k < n * n; k++) g.push(r()); return (x, y) => { const u = x / 16 * n, v = y / 16 * n, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, s = t => t * t * (3 - 2 * t); const G = (a, b) => g[((b % n + n) % n) * n + ((a % n + n) % n)]; const a = G(i, j) + (G(i + 1, j) - G(i, j)) * s(fu), b = G(i, j + 1) + (G(i + 1, j + 1) - G(i, j + 1)) * s(fu); return a + (b - a) * s(fv); }; };

// ---- a cartwheel: oak rim, eight spokes, an iron-shod hub; transparent elsewhere ----
const OAK = hex('#9a6c3a'), OAK_HI = hex('#c8955a'), OAK_LO = hex('#5a3a1c'), IRON = hex('#4a4a52'), IRON_HI = hex('#8a8a96');
P('wagon_wheel', (px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const dx = x - 7.5, dy = y - 7.5, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const rim = d >= 6.2 && d <= 7.9, tyre = d > 7.3 && d <= 7.9, hub = d <= 1.9;
    const sp = Math.abs(((a / (Math.PI / 4)) % 1 + 1) % 1 - 0.5) > 0.42 && d > 1.9 && d < 6.4;   // eight spokes
    if (tyre) px(x, y, dx + dy < 0 ? IRON_HI : IRON);
    else if (rim) px(x, y, shade(dx + dy < 0 ? OAK_HI : OAK, 0.92 + r() * 0.12));
    else if (hub) px(x, y, d < 0.9 ? IRON : shade(OAK_LO, 1.1));
    else if (sp) px(x, y, shade(OAK, 0.85 + r() * 0.15 + (dx + dy < 0 ? 0.12 : -0.1)));
  }
});

// ---- blighted soil: dark cracked earth with ash and a violet cast, the ground the dark has stood on ----
const BL = [hex('#1e1a22'), hex('#2c2630'), hex('#3a3240'), hex('#4a3c4e'), hex('#5c4a5a')];
P('blighted_soil', (px, r) => {
  const N = vnoise(r, 4), C = vnoise(r, 8);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const n = N(x, y), crack = Math.abs(C(x, y) - 0.5) < 0.035;
    let c = BL[Math.min(4, Math.floor(n * 4.5))];
    if (crack) c = BL[0]; else if (r() < 0.05) c = hex('#8a8088');   // a fleck of ash
    px(x, y, shade(c, 0.95 + r() * 0.1));
  }
});
P('blighted_soil_side', (px, r) => {
  const N = vnoise(r, 4), D = hex('#4a3626');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const n = N(x, y), top = y < 3 + (((x * 7) % 5) > 2 ? 1 : 0);
    px(x, y, top ? shade(BL[Math.min(3, Math.floor(n * 4))], 0.95 + r() * 0.1) : shade(mix(D, BL[1], 0.35 + n * 0.3), 0.85 + r() * 0.2));
  }
});

// ---- a gravestone: a weathered slab with a carved mark, lichen at the foot (tile x 4..11, rows 4..15) ----
const GS = [hex('#4e5058'), hex('#666872'), hex('#7c7e88'), hex('#92949c')];
P('gravestone', (px, r) => {
  for (let y = 4; y < 16; y++) for (let x = 4; x < 12; x++) {
    const edge = x === 4 || x === 11 || y === 4, round = y === 4 && (x === 4 || x === 11);
    if (round) continue;
    let c = GS[edge ? (x === 4 || y === 4 ? 3 : 0) : 1 + Math.floor(r() * 1.6)];
    if (y > 12 && r() < 0.35) c = hex('#5a6a3a');   // lichen
    px(x, y, c);
  }
  for (let y = 6; y < 11; y++) px(7, y, GS[0]); for (let x = 5; x < 11; x++) px(x, 7, GS[0]);   // the mark
  px(8, 6, GS[0]); px(6, 8, GS[0]);
});

// ---- marble: pale worked stone with faint grey veins; black marble with silver veins for the dark's monuments ----
const marble = (base, vein, hi) => (px, r) => {
  const N = vnoise(r, 3), V = vnoise(r, 5);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const n = N(x, y), v = Math.abs(V(x, y) - 0.5);
    let c = mix(base, hi, n * 0.5);
    if (v < 0.03) c = vein; else if (v < 0.06) c = mix(c, vein, 0.4);
    if (x === 0 || y === 0) c = mix(c, hi, 0.3); if (x === 15 || y === 15) c = shade(c, 0.86);
    px(x, y, shade(c, 0.97 + r() * 0.05));
  }
};
P('marble', marble(hex('#e2e0da'), hex('#a8a8b4'), hex('#f6f5f0')));
P('black_marble', marble(hex('#1c1a22'), hex('#6a6678'), hex('#34303c')));

// ---- raised flower beds: dense blossom over dark earth (top), a stone kerb on the side ----
const BEDS = { red: ['#b82a2a', '#e04848', '#ff7a6a'], yellow: ['#c89a1a', '#f0c840', '#fff0a0'], blue: ['#2a4ab8', '#4a78e0', '#8ab0ff'], white: ['#c8c8d0', '#eaeaf0', '#ffffff'] };
for (const [n, cs] of Object.entries(BEDS)) P('flowerbed_' + n, (px, r) => {
  const G = [hex('#2e5a1e'), hex('#3e7a2a'), hex('#5a9a3a')], E = hex('#3a2a1a'), F = cs.map(hex);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, r() < 0.2 ? E : G[Math.floor(r() * 3)]);
  for (let k = 0; k < 14; k++) {   // blossoms: 2x2 clusters with a bright heart
    const x = Math.floor(r() * 16), y = Math.floor(r() * 16), c = F[Math.floor(r() * 2)];
    px(x, y, F[2]); px(x + 1, y, c); px(x, y + 1, c); px(x + 1, y + 1, shade(c, 0.8));
    px((x + 1) & 15, y, c); px(x, (y + 1) & 15, c);
  }
});
P('flowerbed_side', (px, r) => {
  const K = [hex('#6a6a72'), hex('#80808a'), hex('#9a9aa2')], E = hex('#3a2a1a');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (y < 2) { px(x, y, shade(E, 0.9 + r() * 0.2)); continue; }
    const seam = (y - 2) % 5 === 4 || ((x + ((y - 2) / 5 | 0) * 8) % 16) === 0;
    px(x, y, seam ? K[0] : shade(K[1 + Math.floor(r() * 1.4)], 0.94 + r() * 0.1));
  }
});


// ---- paintings: framed pictures that hang on a wall (thin, not solid: a painting over a doorway hides a passage).
// Four motifs, each on an x- or z-facing wall; `painting_*_x` lies along x (on a wall that runs along x).
const FRAME = hex('#6a4a22'), FRAME_HI = hex('#9a7040');
const framed = draw => (px, r) => {
  for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) { const e = x === 1 || x === 14 || y === 1 || y === 14; if (e) px(x, y, x === 1 || y === 1 ? FRAME_HI : FRAME); }
  draw((x, y, c) => { if (x >= 2 && x <= 13 && y >= 2 && y <= 13) px(x, y, c); }, r);
};
P('painting_vale', framed((px, r) => {   // a green vale under a blue sky, a far castle
  for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(x, y, y < 7 ? mix(hex('#5a8ac8'), hex('#a8c8e8'), (y - 2) / 5) : shade(hex('#4a7a3a'), 0.85 + r() * 0.3 - (y - 7) * 0.03));
  for (let x = 2; x < 14; x++) px(x, 7 + ((x * 3) % 2), hex('#2e5a2a'));
  px(10, 5, hex('#8a8a92')); px(10, 6, hex('#8a8a92')); px(11, 6, hex('#8a8a92')); px(10, 4, hex('#c83a2a'));
  px(4, 3, hex('#fff0b0')); px(5, 3, hex('#fff0b0'));
}));
P('painting_king', framed((px, r) => {   // a crowned figure in crimson against a dark ground
  for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(x, y, shade(hex('#2a2230'), 0.9 + r() * 0.2));
  for (let y = 8; y < 14; y++) for (let x = 4; x < 12; x++) px(x, y, shade(hex('#9a1e24'), 0.9 + (x < 8 ? 0.15 : 0)));
  for (let y = 5; y < 8; y++) for (let x = 6; x < 10; x++) px(x, y, hex('#e8c8a0'));
  for (let x = 6; x < 10; x++) px(x, 4, (x & 1) ? hex('#ffd860') : hex('#c89a28')); px(7, 6, hex('#2a2230')); px(8, 6, hex('#2a2230'));
}));
P('painting_ship', framed((px, r) => {   // a ship on a grey sea
  for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(x, y, y < 9 ? mix(hex('#8a98a8'), hex('#d8dce0'), (y - 2) / 7) : shade(hex('#2a4a6a'), 0.85 + r() * 0.3));
  for (let x = 5; x < 11; x++) px(x, 9, hex('#4a3018')); for (let x = 6; x < 10; x++) px(x, 10, hex('#4a3018'));
  for (let y = 3; y < 9; y++) px(8, y, hex('#3a2410')); for (let y = 4; y < 8; y++) for (let x = 5; x < 8; x++) px(x, y, hex('#f0ece0'));
}));
P('painting_hunt', framed((px, r) => {   // a stag at the forest edge
  for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(x, y, y < 6 ? hex('#d8c890') : shade(hex('#3a5a2a'), 0.85 + r() * 0.3));
  for (let x = 2; x < 14; x += 2) for (let y = 3; y < 7; y++) px(x, y, hex('#2e4a22'));
  for (let x = 6; x < 11; x++) px(x, 9, hex('#7a4a22')); px(10, 8, hex('#7a4a22')); px(10, 7, hex('#7a4a22')); px(6, 10, hex('#5a3418')); px(9, 10, hex('#5a3418')); px(9, 6, hex('#e8e0c8')); px(11, 6, hex('#e8e0c8'));
}));

// ---- registration (fixed order) ----
const b = SETTLEMENT_BASE, thin = { shape: 'boxes', opaque: false, cutout: true, filter: 0, orient: false };
R(b + 0, 'wagon_wheel_x', Object.assign({ tex: 'wagon_wheel', boxes: [[0, 0, 7, 16, 16, 9]], solid: false, hardness: 1, tool: 'axe', sound: 'wood', display: 'Wagon Wheel' }, thin));
R(b + 1, 'wagon_wheel_z', Object.assign({ tex: 'wagon_wheel', boxes: [[7, 0, 0, 9, 16, 16]], solid: false, hardness: 1, tool: 'axe', sound: 'wood', drop: b + 0, hidden: true, display: 'Wagon Wheel' }, thin));
R(b + 2, 'blighted_soil', { tex: { top: 'blighted_soil', side: 'blighted_soil_side', bottom: 'dirt' }, hardness: 0.6, tool: 'shovel', sound: 'gravel', orient: false, display: 'Blighted Soil' });
R(b + 3, 'gravestone', Object.assign({ tex: 'gravestone', boxes: [[4, 0, 6, 12, 12, 10]], solid: true, hardness: 2, tool: 'pick', sound: 'stone', ui: 'lore', display: 'Gravestone' }, thin));
R(b + 4, 'marble', { tex: 'marble', hardness: 2.5, tool: 'pick', orient: false, display: 'Marble' });
R(b + 5, 'black_marble', { tex: 'black_marble', hardness: 2.5, tool: 'pick', orient: false, display: 'Black Marble' });
['red', 'yellow', 'blue', 'white'].forEach((n, k) => R(b + 6 + k, 'flowerbed_' + n, { tex: { top: 'flowerbed_' + n, side: 'flowerbed_side', bottom: 'dirt' }, hardness: 0.6, tool: 'shovel', sound: 'grass', orient: false, display: n[0].toUpperCase() + n.slice(1) + ' Flower Bed' }));

['vale', 'king', 'ship', 'hunt'].forEach((n, k) => {
  R(b + 10 + k * 2, `painting_${n}_x`, Object.assign({ tex: 'painting_' + n, boxes: [[0, 0, 7, 16, 16, 9]], solid: false, hardness: 0.5, sound: 'wood', display: 'Painting' }, thin));
  R(b + 11 + k * 2, `painting_${n}_z`, Object.assign({ tex: 'painting_' + n, boxes: [[7, 0, 0, 9, 16, 16]], solid: false, hardness: 0.5, sound: 'wood', drop: b + 10 + k * 2, hidden: true, display: 'Painting' }, thin));
});
export const PAINTINGS = ['vale', 'king', 'ship', 'hunt'];
export const SETTLEMENT_COUNT = 18;
