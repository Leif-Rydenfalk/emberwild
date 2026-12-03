// WP1 content: flowing liquids, bubble columns, fire, snow layers (blocks 650-679, items 1450-1469).
// Imported through content/index.js by both the main thread and the mesher worker, so the ids and
// texture tiles agree. Pure data plus painters; the logic lives in fluids.js, fire.js and weather.js.
import { registerBlock as R, registerItem as I, BLOCKS, BY_NAME } from '../blocks.js';
import { addPainter } from '../textures.js';

const paint = (fn) => (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; img.fill(0); fn(px, r); };

// tag the base liquids so every fluid id answers def.fluid / def.flow (0 = source, 1..7 = flowing, 8 = falling)
BLOCKS[12].fluid = 'water'; BLOCKS[12].flow = 0;
BLOCKS[13].fluid = 'lava'; BLOCKS[13].flow = 0;

const WATER = { shape: 'liquid', liquid: true, solid: false, opaque: false, translucent: true, filter: 2, hardness: -1, replaceable: true, anim: 2, drop: 0, tex: 'water', fluid: 'water', hidden: true };
const LAVA = { shape: 'liquid', liquid: true, solid: false, opaque: false, translucent: false, filter: 0, light: 15, hardness: -1, replaceable: true, anim: 3, drop: 0, tex: 'lava', fluid: 'lava', hidden: true };
for (let k = 1; k <= 7; k++) R(649 + k, 'water_flow_' + k, { ...WATER, flow: k });
R(657, 'water_fall', { ...WATER, flow: 8 });
for (let k = 1; k <= 7; k++) R(657 + k, 'lava_flow_' + k, { ...LAVA, flow: k });
R(665, 'lava_fall', { ...LAVA, flow: 8 });

// bubble columns: water sources over ashsoil rise, over magma rock sink
addPainter('bubble_rise', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, [40 + r() * 20, 110 + r() * 30, 240, 170]); for (let k = 0; k < 7; k++) { const x = (r() * 14) | 0, y = (r() * 14) | 0; px(x, y, [220, 240, 255, 230]); px(x + 1, y, [200, 230, 255, 200]); px(x, y + 1, [200, 230, 255, 200]); } }));
addPainter('bubble_sink', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, [30 + r() * 15, 80 + r() * 25, 200, 180]); for (let k = 0; k < 5; k++) { const x = (r() * 15) | 0, y = (r() * 15) | 0; px(x, y, [150, 170, 210, 210]); } }));
R(666, 'bubble_rise', { ...WATER, tex: 'bubble_rise', flow: 0, bubble: 1 });
R(667, 'bubble_sink', { ...WATER, tex: 'bubble_sink', flow: 0, bubble: -1 });

// fire: four ages (668-671) and the pale flame that burns forever on ashsoil (672)
// the tile is only the glowing bed a fire sits on (a few coal and ember texels, 3 px high at most): the flames
// themselves are the strand field of src/flamefield.js, no painted flame planes (R299)
const flame = (core, mid, coal) => paint((px, r) => {
  for (let x = 0; x < 16; x++) {
    const h = 1 + (r() * 2.4 | 0);
    for (let y = 0; y < h; y++) { if (y && r() < 0.3) continue; const t = r(); px(x, 15 - y, y === h - 1 && t < 0.5 ? coal : t < 0.3 ? core : t < 0.75 ? mid : coal); }
  }
});
addPainter('fire', flame([255, 200, 80, 255], [230, 90, 15, 255], [52, 24, 20, 255]));
addPainter('pale_flame', flame([200, 250, 255, 255], [70, 175, 205, 255], [22, 36, 48, 255]));
const FIRE = { shape: 'cross', tex: 'fire', solid: false, opaque: false, cutout: true, light: 15, hardness: 0, replaceable: true, drop: 0, sound: 'wool', anim: 1, fire: true, hidden: true };
for (let a = 0; a < 4; a++) R(668 + a, 'fire_' + a, { ...FIRE, age: a });
R(672, 'pale_flame', { ...FIRE, tex: 'pale_flame', light: 10, age: 0, eternal: true });

// snow layers 1..7 (eight layers is the existing snow_block)
for (let k = 1; k <= 7; k++) R(672 + k, 'snow_layer_' + k, { tex: 'snow_block', shape: 'boxes', boxes: [[0, 0, 0, 16, 2 * k, 16]], hardness: 0.1, tool: 'shovel', sound: 'snow', drop: 1450, dropN: [k, k], replaceable: k === 1, snowLayer: k, hidden: k > 1 });

addPainter('item_snowball', paint((px, r) => { for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 5) { const v = 230 + r() * 25 - (d > 4 ? 30 : 0) - (x + y > 16 ? 20 : 0); px(x, y, [v - 10, v - 4, v, 255]); } } }));
I(1450, 'snowball', { maxStack: 16 });

export const FLUID_IDS = {
  water: [12, 650, 651, 652, 653, 654, 655, 656, 657],
  lava: [13, 658, 659, 660, 661, 662, 663, 664, 665],
};
export const FIRE_IDS = [668, 669, 670, 671];
export const PALE_FLAME = 672, BUBBLE_RISE = 666, BUBBLE_SINK = 667, SNOW_LAYER = 673, SNOWBALL = 1450;
void BY_NAME;

// the systems (main thread does the work; in the worker they only register into an unused list)
import '../fluids.js';
import '../fire.js';
import '../weather.js';
