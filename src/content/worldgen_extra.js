// Painters for worldgen blocks added after textures.js moved to the texture artist (v6 withered lands).
import { addPainter } from '../textures.js';
import { mulberry } from '../noise.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
const shade = (c, f) => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f), 255];
function px(img, x, y, c) { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }
const noisy = (i, r, c, v) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade(c, 1 - v + r() * v * 2)); };
const speck = (i, r, c, n) => { for (let k = 0; k < n; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, shade(c, 0.85 + r() * 0.3)); };
const DIRT = hex('#8b5a35'), WITH = hex('#9a8f58'), BLIGHT = hex('#5e5a3e');
const dirt = (i, r) => { noisy(i, r, DIRT, 0.12); speck(i, r, shade(DIRT, 0.7), 10); };
const side = (top, h0) => (i, r) => { dirt(i, r); for (let x = 0; x < 16; x++) { const h = h0 + ((r() * 3) | 0); for (let y = 0; y < h; y++) px(i, x, y, shade(top, 0.8 + r() * 0.3)); } };

addPainter('withered_grass_top', (i, r) => { noisy(i, r, WITH, 0.16); speck(i, r, hex('#c0b070'), 8); speck(i, r, hex('#6a6040'), 8); });
addPainter('withered_grass_side', side(WITH, 2));
addPainter('scorched_earth', (i, r) => { noisy(i, r, hex('#3a3230'), 0.18); speck(i, r, hex('#1a1614'), 14); speck(i, r, hex('#6a5248'), 6); for (let k = 0; k < 3; k++) { let x = (r() * 16) | 0, y = (r() * 16) | 0; for (let s = 0; s < 5; s++) { px(i, x, y, hex('#141010')); x += r() < 0.5 ? 1 : -1; y += r() < 0.6 ? 1 : 0; } } });
addPainter('blighted_soil', (i, r) => { noisy(i, r, BLIGHT, 0.18); speck(i, r, hex('#8a8a3a'), 6); speck(i, r, hex('#3a3428'), 10); });
addPainter('blighted_soil_side', side(BLIGHT, 2));
void mulberry;
