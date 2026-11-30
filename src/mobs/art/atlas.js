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
  tex.userData.sub = SUBT;   // round 12: partial-upload counters, readable from any atlas-skinned material (map.userData.sub)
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
  (a.pend ||= []).push({ x, y, w, h, data: net.data, glow: net.glow || null });
  return { x, y };
}
// round 12: once a texture is on the GPU, a flush sends only the nets painted since the last one (texSubImage2D of
// their own pixels); a whole-canvas re-upload of both 2048 x 2048 layers was 34-45 ms a flush in QA flights. The 2D
// canvases stay the full copy (first upload, lost context). `?atlassub=0`: whole uploads as before.
let R = null; const SUB = typeof location === 'undefined' || new URLSearchParams(location.search).get('atlassub') !== '0';
export function bindRenderer(renderer) { R = renderer; }
export const SUBT = { n: 0, rects: 0, px: 0, ms: 0, full: 0 };
function onGpu(t) {
  const p = R.properties.get(t), sp = R.properties.get(t.source);
  return p.__webglTexture && sp.__version === t.source.version ? p.__webglTexture : null;
}
function subUpload(a) {
  const gl = R.getContext(), tg = onGpu(a.tex), gg = a.pend.some(r => r.glow) ? onGpu(a.glowTex) : true;
  if (!tg || !gg) return false;
  const t0 = performance.now();
  const put = (glTex, t, key) => {
    R.state.bindTexture(gl.TEXTURE_2D, glTex, gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, t.flipY); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, t.premultiplyAlpha);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    for (const r of a.pend) { const d = r[key]; if (!d) continue;
      const px = d instanceof Uint8Array ? d : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x, t.flipY ? SIZE - r.y - r.h : r.y, r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      SUBT.px += r.w * r.h; }
  };
  put(tg, a.tex, 'data'); if (gg !== true) put(gg, a.glowTex, 'glow');
  SUBT.n++; SUBT.rects += a.pend.length; SUBT.ms += performance.now() - t0;
  return true;
}
// one upload for everything painted since the last flush
export function flush() {
  const a = atlas(); if (!a.dirty) return; a.dirty = false;
  const pend = a.pend; a.pend = [];
  if (SUB && R && pend?.length && !a.tex.needsUpdate) {
    a.pend = pend;
    let ok = false; try { ok = subUpload(a); } catch (e) { console.warn('EW-atlas sub upload', e); }
    a.pend = []; if (ok) return;
  }
  SUBT.full++; a.tex.needsUpdate = true; a.glowTex.needsUpdate = true;
}
export const stats = () => A ? { rects: A.rects, fill: +(A.used / (SIZE * SIZE)).toFixed(3), rows: A.y, full: A.full } : null;
