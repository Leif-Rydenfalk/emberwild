// Average colour of every block's top and side texture, from the painted atlas (RGBA pixels), so far
// structure cells take the colour the real blocks show. Float32Array(ids * 6): top rgb, side rgb (0..1,
// display values); 0 alpha pixels are skipped. Built once on the main thread, sent to the LOD workers.
import { BLOCKS, TEX } from '../blocks.js';
import { TILE, COLS, TINT_DEFAULTS } from '../textures.js';

export function blockColours(img) {      // img: { width, height, data } of the whole atlas
  const n = BLOCKS.length, out = new Float32Array(n * 6), cache = new Map();
  const avg = (k) => {
    if (cache.has(k)) return cache.get(k);
    const x0 = (k % COLS) * TILE, y0 = Math.floor(k / COLS) * TILE;
    let r = 0, g = 0, b = 0, w = 0;
    for (let y = y0; y < y0 + TILE && y < img.height; y++) for (let x = x0; x < x0 + TILE; x++) {
      const p = (y * img.width + x) * 4, a = img.data[p + 3] / 255;
      if (a < 0.1) continue;
      r += img.data[p] * a; g += img.data[p + 1] * a; b += img.data[p + 2] * a; w += a;
    }
    let c = w ? [r / w / 255, g / w / 255, b / w / 255] : null;
    const tn = TINT_DEFAULTS?.[TEX.names[k]];   // grass / leaves are painted neutral and tinted when drawn
    if (c && tn?.rgb) c = c.map((v, i) => Math.min(1, v * tn.rgb[i]));
    cache.set(k, c);
    return c;
  };
  for (let id = 0; id < n; id++) {
    const d = BLOCKS[id];
    if (!d?.tiles) continue;
    const t = avg(d.tiles.top) || [0.5, 0.5, 0.5], s = avg(d.tiles.side) || t;
    out.set(t, id * 6); out.set(s, id * 6 + 3);
  }
  return out;
}

// the tint kind of every block's top and side tile (TINT_DEFAULTS: 1 grass, 2 foliage, 3 fixed species tint), so the far
// sections multiply the climate tint where the chunk shader does. Uint8Array(ids * 2): top, side
export function blockTintKinds() {
  const n = BLOCKS.length, out = new Uint8Array(n * 2);
  for (let id = 0; id < n; id++) {
    const d = BLOCKS[id]; if (!d?.tiles) continue;
    out[id * 2] = TINT_DEFAULTS?.[TEX.names[d.tiles.top]]?.kind || 0;
    out[id * 2 + 1] = TINT_DEFAULTS?.[TEX.names[d.tiles.side]]?.kind || 0;
  }
  return out;
}
