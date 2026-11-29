// Great furnaces: content only (block 34200 forge bricks, its painter). Imported by content/index.js so the worker
// registers the same ids. The forge logic is src/magic/forge.js (pure) and src/magic/forgesys.js (the kiln ticks,
// the recipe). Forge bricks are heat-glazed furnace brick: in a forge shell each counts twice and holds a little heat.
import { registerBlock as R } from '../blocks.js';
import { addPainter } from '../textures.js';

export const FORGE_BRICKS_ID = 34200;
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), 255];
const BR = hex('#5a2e24'), BR_D = hex('#3a1c18'), BR_H = hex('#7a4030'), SEAM = hex('#c8541c'), SEAM_H = hex('#ff9a3a'), SOOT = hex('#241414');
// dark fired brick in a running bond; the mortar seams glow a dull ember, brighter in a few spots
addPainter('forge_bricks', (img, r) => {
  const px = (x, y, c) => { const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255; };
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const row = y >> 2, off = (row & 1) * 4, seamY = (y & 3) === 3, seamX = ((x + off) & 7) === 7;
    if (seamY || seamX) { px(x, y, r() < 0.18 ? SEAM_H : shade(SEAM, 0.8 + r() * 0.3)); continue; }
    const top = (y & 3) === 0, c = top ? BR_H : r() < 0.12 ? SOOT : r() < 0.3 ? BR_D : BR;
    px(x, y, shade(c, 0.9 + r() * 0.18));
  }
});
R(FORGE_BRICKS_ID, 'forge_bricks', { tex: 'forge_bricks', hardness: 2.5, tool: 'pick', light: 3, display: 'Forge Bricks' });
