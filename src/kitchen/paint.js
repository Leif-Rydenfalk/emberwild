// Pot food icons: a rough wooden bowl of slush tinted from the profile's colour and consistency. Never a
// polished dish: lumps, foam, specks of whatever went in. slushPixels() is node-safe (16x16 RGBA array);
// slushIcon() turns it into a cached 32px data URL when a document exists (ui.js hook: d.iconOf(stack)).
import { dishProps, drawMark } from '../itemprops.js';
import { mulberry } from '../noise.js';

const BOWL = [140, 100, 60], BOWL_DK = [96, 66, 40];
const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const sh = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];

// the base bowl shared by every pot food (the atlas painter); `fill` is the slush colour or null for pale
export function bowlPainter(fill = [200, 196, 186]) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255; };
    drawBowl(px, fill, 'soupy', r);
  };
}
function drawBowl(px, fill, consistency, r) {
  const top = consistency === 'thick' || consistency === 'mash' ? 6 : consistency === 'thin' ? 8 : 7;
  for (let y = top; y < 9; y++) for (let x = 3; x < 13; x++) {
    const lump = consistency === 'thin' ? 0.04 : consistency === 'char' ? 0.3 : 0.16;
    const edge = y === top && (x === 3 || x === 12);
    if (edge) continue;
    px(x, y, sh(fill, 1 - lump + r() * lump * 2 + (y === top && x < 7 ? 0.12 : 0)));
  }
  if (consistency === 'thick' || consistency === 'mash') for (let k = 0; k < 3; k++) px(4 + ((r() * 8) | 0), top - 1, sh(fill, 0.9 + r() * 0.3));
  for (let y = 9; y < 13; y++) for (let x = 2 + (y - 9); x < 14 - (y - 9); x++) px(x, y, sh(y === 9 ? BOWL : BOWL_DK, 0.85 + r() * 0.25));
  for (let x = 2; x < 14; x++) px(x, 9, sh(BOWL, 1.15));
}
// a profile's own icon: colour, consistency, and specks seeded by the pot (same pot -> same icon)
export function slushPixels(prof) {
  const img = new Uint8ClampedArray(16 * 16 * 4), r = mulberry((prof?.seed ?? 1) >>> 0);
  const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255; };
  const c = rgb(prof?.color || '#8a8070');
  drawBowl(px, c, prof?.consistency || 'soupy', r);
  // specks of the ingredients: darker and lighter flecks; foam on thin broths; soot on burnt pots
  const n = prof?.consistency === 'thin' ? 2 : 5;
  for (let k = 0; k < n; k++) px(4 + ((r() * 8) | 0), 7 + ((r() * 2) | 0), sh(c, r() < 0.5 ? 0.6 : 1.35));
  if (prof?.consistency === 'thin') for (let x = 4; x < 12; x += 3) px(x, 8, [230, 230, 220]);
  if ((prof?.burn || 0) > 0.3) for (let k = 0; k < 4; k++) px(4 + ((r() * 8) | 0), 7, [20, 16, 14]);
  return img;
}
const cache = new Map();
export function slushIcon(prof) {
  if (typeof document === 'undefined' || !prof) return null;
  const pr = dishProps(prof), mark = pr ? (pr.blessed ? 'blessed' : pr.cursed ? 'cursed' : null) : null;   // a blessed or tainted pot shows the property's mark (src/itemprops.js)
  const k = (prof.color || '') + (prof.consistency || '') + ((prof.seed >>> 0) % 8) + (prof.burn > 0.3 ? 'b' : '') + (mark || '');
  if (cache.has(k)) return cache.get(k);
  const s = document.createElement('canvas'); s.width = s.height = 16;
  const g = s.getContext('2d'), id = g.createImageData(16, 16); id.data.set(slushPixels(prof)); g.putImageData(id, 0, 0);
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g2 = c.getContext('2d'); g2.imageSmoothingEnabled = false; g2.drawImage(s, 0, 0, 32, 32);
  if (mark) drawMark(g2, mark, 32);
  const url = c.toDataURL(); cache.set(k, url);
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return url;
}
