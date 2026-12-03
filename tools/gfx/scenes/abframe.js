// gfxshot --setup: frozen-time A/B of render paths in ONE page (same world, same pose, same frame clock), so a pixel
// difference is the path's, not the grass sway or a cloud drift. Returns counts of differing pixels (any channel > 2/255):
//   control  the same frame drawn twice (streaming tiles, clouds and mobs still move a little while the world loads)
// Each path is drawn between two default frames A1, B, A2: 'only' counts the pixels where A1 and A2 agree and B differs
// (the path's own difference, with the drift of everything else taken out); 'raw' is A1 vs B. noise: the same with no
// change at all (frame-counter dithers and flickers): a path whose 'only' is at the noise floor changes nothing visible.
//   grassWin grass rings + plants drawn as whole squares (?gfwin=0 path) vs the view window (src/grassfield.js viewWindow)
//   farComp  the far composite reading the separate 2 x 2 DOWN target (old 'farpx' pass) vs averaging in COMPOSE_FRAG
// Usage: node tools/gfxshot.mjs vista forest --setup tools/gfx/scenes/abframe.js
const g = window.game, u = g.world.uniforms, T = u.time, t0 = T.value;
Object.defineProperty(T, 'value', { get: () => t0, set: () => {}, configurable: true });   // the frame clock stops
const cv = g.renderer.domElement, c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height;
const ctx = c2.getContext('2d', { willReadFrequently: true });
const grab = () => { g.render(0, 1); ctx.clearRect(0, 0, c2.width, c2.height); ctx.drawImage(cv, 0, 0); return ctx.getImageData(0, 0, c2.width, c2.height).data; };
const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 2 || Math.abs(a[i + 1] - b[i + 1]) > 2 || Math.abs(a[i + 2] - b[i + 2]) > 2) n++; return n; };
for (let i = 0; i < 4; i++) g.render(0, 1);   // settle (fades, lazily made meshes)
const out = { px: c2.width * c2.height };
const near = (a, b, i) => Math.abs(a[i] - b[i]) <= 2 && Math.abs(a[i + 1] - b[i + 1]) <= 2 && Math.abs(a[i + 2] - b[i + 2]) <= 2;
// box: where the 'only' pixels are (x0, y0, x1, y1 from the top left), to tell a real difference from scattered noise
const ab = (on, off) => {
  const a1 = grab(); on(); const b = grab(); off(); const a2 = grab(), W = c2.width; let only = 0, raw = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let i = 0; i < b.length; i += 4) if (!near(a1, b, i)) { raw++; if (near(a1, a2, i)) { only++; const p = i >> 2, x = p % W, y = (p - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return { only, raw, box: only ? [x0, y0, x1, y1] : null };
};
const A = grab(); out.control = diff(A, grab());
out.noise = ab(() => {}, () => {});   // nothing changed between A1, B, A2: the floor every path's 'only' is read against
const gf = g.grassField; if (gf) { out.grassWin = ab(() => { gf.noWin = true; }, () => { gf.noWin = false; }); out.grassStats = gf.stats?.win; }
const L = g.lod; if (L?.renderFar) {
  const orig = L.renderFar;
  const old = function (r, cam) { orig.call(this, r, cam); const FU = this.farQuad.material.uniforms; if (this.farQuad.visible && !this.taa.on) { FU.farTex.value = this.taa.pixelate(r, this.farRT).texture; FU.farFull.value = 0; } };
  out.farComp = ab(() => { L.renderFar = old; }, () => { L.renderFar = orig; });
}
out.after = diff(A, grab());   // back on the default paths: must be 0 again
delete T.value; T.value = t0;
return out;
