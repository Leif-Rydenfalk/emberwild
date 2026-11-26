// WP5 content (folk, raiders, hostile roster): blocks 860-879, items 1640-1679. Worker-safe: no three.js,
// no document. The mobs themselves live in src/mobs/*.js (main thread only).
import { registerBlock as R, registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const blob = (px, r, c, cx, cy, rad) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - cx, y - cy); if (d < rad) px(x, y, shade(c, 0.75 + r() * 0.25 + (x < cx && y < cy ? 0.2 : 0) - (d > rad - 1 ? 0.2 : 0))); } };

addPainter('item_dusk_membrane', paint((px, r) => { for (let y = 3; y < 13; y++) for (let x = 2 + Math.abs(y - 8) / 2; x < 14 - Math.abs(y - 8) / 2; x++) px(x | 0, y, shade(hex('#8a9ab8'), 0.8 + r() * 0.3)); for (let k = 3; k < 13; k++) px(k, 8, hex('#5a6a88')); }));
addPainter('item_gel_bead', paint((px, r) => { blob(px, r, hex('#6ad86a'), 7.5, 8, 5.5); px(6, 6, [230, 255, 230, 255]); }));
addPainter('item_pale_husk', paint((px, r) => { for (let y = 3; y < 13; y++) for (let x = 2; x < 14; x++) if (y < 8 || Math.abs(x - 7.5) < 13 - y) px(x, y, shade(hex('#b8a8c8'), 0.8 + r() * 0.25 - (y === 8 ? 0.3 : 0))); }));
addPainter('item_tide_fork', paint((px) => { for (let k = 4; k < 15; k++) px(15 - k, k, hex('#4a8a8a')); for (const [x, y] of [[9, 1], [12, 4], [11, 1], [12, 2], [10, 1], [12, 3]]) px(x, y, hex('#7ae0d0')); px(10, 4, hex('#7ae0d0')); px(11, 3, hex('#7ae0d0')); }));
addPainter('item_raider_pennant', paint((px, r) => { for (let y = 1; y < 15; y++) px(3, y, hex('#5a4030')); for (let y = 2; y < 12; y++) for (let x = 4; x < 13 - (y > 8 ? (y - 8) * 2 : 0); x++) px(x, y, shade(hex('#d8d0c0'), 0.85 + r() * 0.2)); for (let x = 6; x < 11; x++) px(x, 6, hex('#2a2a2a')); px(8, 4, hex('#8a1a1a')); px(8, 8, hex('#8a1a1a')); }));
addPainter('item_undying_knot', paint((px) => { const G = hex('#f0c030'), D = hex('#a07818'); for (let k = 0; k < 24; k++) { const a = k / 24 * 6.283; px(Math.round(7.5 + Math.cos(a) * 5), Math.round(7.5 + Math.sin(a * 2) * 3.5), k % 3 ? G : D); } px(7, 7, hex('#4af0a0')); px(8, 8, hex('#4af0a0')); }));
addPainter('item_gust_core', paint((px, r) => { for (let k = 0; k < 40; k++) { const a = k * 0.45, d = k * 0.15; px(Math.round(7.5 + Math.cos(a) * d), Math.round(7.5 + Math.sin(a) * d), shade(hex('#c8e8ff'), 0.7 + r() * 0.4)); } }));
addPainter('item_cinder_pork', paint((px, r) => { blob(px, r, hex('#c85a50'), 7.5, 8, 6); for (let x = 4; x < 12; x++) px(x, 10, hex('#f0d0c0')); }));
addPainter('item_seared_cinder_pork', paint((px, r) => { blob(px, r, hex('#8a4a28'), 7.5, 8, 6); for (let x = 4; x < 12; x++) px(x, 10, hex('#c89060')); }));

// infested stone: looks like stone, breaks fast, and a stone mite crawls out (src/mobs/hostile.js)
R(860, 'hollow_stone', { tex: 'stone', hardness: 0.75, tool: 'pick', drop: 0, display: 'Stone' });
R(861, 'hollow_duskstone', { tex: 'duskstone', hardness: 1.5, tool: 'pick', drop: 0, display: 'Duskstone' });

I(1640, 'dusk_membrane');                                           // from the night flyer; mends drift wings (WP6)
I(1641, 'gel_bead');                                                // from the splitting gel cube
I(1642, 'pale_husk');                                               // from the void turret (portable box, WP6)
I(1643, 'tide_fork', { maxStack: 1, durability: 250, damage: 9 }); // the drowned walker's fork
I(1644, 'raider_pennant', { maxStack: 16 });                        // carried by raider captains
I(1645, 'undying_knot', { maxStack: 1 });                           // death save (hook in player.hurt)
I(1646, 'gust_core');                                               // from the vault wind-caster
I(1647, 'cinder_pork', { food: 3 });
I(1648, 'seared_cinder_pork', { food: 8 });
