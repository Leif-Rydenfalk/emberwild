// The one mob-skin atlas: every painted part net of every mob variant shelf-packed into a 2048 x 2048 canvas (plus a
// glow layer of the same size for eyes, cores and embers), shown through one texture, so all mobs share one map and
// the draw state never switches between them. Nets are painted on first use of a species (all of its variants at
// once, one upload) and live for the session. Browser only (canvas); src/mobs/art/paint.js is the pure painter.
import * as THREE from '../../../vendor/three.module.js';

export const SIZE = 2048, GAP = 1;
let A = null;
function make() {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = SIZE; return c; };
  const canvas = mk(), glow = mk();
  const g = canvas.getContext('2d'), gg = glow.getContext('2d');
  gg.fillStyle = '#000'; gg.fillRect(0, 0, SIZE, SIZE);
  const tex = new THREE.CanvasTexture(canvas), glowTex = new THREE.CanvasTexture(glow);
  for (const t of [tex, glowTex]) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; }
  return { canvas, glow, g, gg, tex, glowTex, x: 0, y: 0, rowH: 0, used: 0, full: false, rects: 0 };
}
export function atlas() { return (A ||= make()); }
// place a painted net; returns its top-left pixel or null when the atlas is full
export function place(net) {
  const a = atlas(), w = net.w, h = net.h;
  if (a.x + w > SIZE) { a.x = 0; a.y += a.rowH + GAP; a.rowH = 0; }
  if (a.y + h > SIZE) { a.full = true; return null; }
  const x = a.x, y = a.y;
  a.x += w + GAP; a.rowH = Math.max(a.rowH, h); a.used += w * h; a.rects++;
  a.g.putImageData(new ImageData(net.data, w, h), x, y);
  if (net.glow) a.gg.putImageData(new ImageData(net.glow, w, h), x, y);
  a.dirty = true;
  return { x, y };
}
// one upload for everything painted since the last flush
export function flush() { const a = atlas(); if (!a.dirty) return; a.dirty = false; a.tex.needsUpdate = true; a.glowTex.needsUpdate = true; }
export const stats = () => A ? { rects: A.rects, fill: +(A.used / (SIZE * SIZE)).toFixed(3), rows: A.y, full: A.full } : null;
