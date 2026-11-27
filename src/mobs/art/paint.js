// Mob skins: painted pixel nets for box parts (pure: no DOM, no three.js; tested in node).
// One texel per model pixel (16 per block, like the terrain). A part of w x h x d pixels unwraps into the classic box
// net, 2(d+w) wide and d+h tall:
//          [ top w x d ][ bottom w x d ]          (top sits over the front, bottom next to it)
//   [ +x d x h ][ front w x h ][ -x d x h ][ back w x h ]
// so a stripe, a patch or a belly band runs on round the sides without a seam. Mobs face -z: "front" is the -z face.
// Art rules (shared with src/textures.js): short hue-shifted ramps (cool shadows, warm lights), deliberate clusters
// rather than per-pixel noise, light from above (a soft top-to-bottom fall on every side face, a darker underside),
// eyes that read from across a field (white, iris, pupil, a glint), and valuables or magic that glow (glow layer).

// ---------- colour ----------
export const hex = h => typeof h !== 'string' ? h : [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const cl = v => v < 0 ? 0 : v > 255 ? 255 : v;
export const shade = (c, f) => [cl(c[0] * f), cl(c[1] * f), cl(c[2] * f), c[3] ?? 255];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] ?? 255];
const COOL = [40, 40, 92], WARM = [255, 238, 196];
// seven tones dark -> light around the base (index 3); shadows drift cool, lights drift warm
export function ramp(base, n = 7, lo = 0.5, hi = 1.32) {
  base = hex(base);
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1), f = t < 0.5 ? lo + (1 - lo) * (t / 0.5) : 1 + (hi - 1) * ((t - 0.5) / 0.5);
    let c = shade(base, f);
    c = t < 0.5 ? mix(c, COOL, (0.5 - t) * 0.34) : mix(c, WARM, (t - 0.5) * 0.3);
    c[3] = base[3] ?? 255;
    out.push(c.map(Math.round));
  }
  return out;
}
const MID = 3;

// ---------- seeded helpers ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const h2 = (x, y, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------- the net ----------
export const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];   // BoxGeometry group order
export class Net {
  constructor(w, h, d) {
    const W = this.W = Math.max(1, Math.round(w)), H = this.H = Math.max(1, Math.round(h)), D = this.D = Math.max(1, Math.round(d));
    this.w = 2 * (D + W); this.h = D + H;
    this.f = {
      py: { x: D, y: 0, w: W, h: D }, ny: { x: D + W, y: 0, w: W, h: D },
      px: { x: 0, y: D, w: D, h: H }, nz: { x: D, y: D, w: W, h: H }, nx: { x: D + W, y: D, w: D, h: H }, pz: { x: 2 * D + W, y: D, w: W, h: H },
    };
    this.data = new Uint8ClampedArray(this.w * this.h * 4);
    this.glow = null;
  }
  set(x, y, c) { if (x < 0 || y < 0 || x >= this.w || y >= this.h || !c) return; const i = (y * this.w + x) * 4; this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = c[3] ?? 255; }
  get(x, y) { const i = (y * this.w + x) * 4; return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]]; }
  lit(x, y, c) { if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; this.glow ||= new Uint8ClampedArray(this.w * this.h * 4); const i = (y * this.w + x) * 4; this.glow[i] = c[0]; this.glow[i + 1] = c[1]; this.glow[i + 2] = c[2]; this.glow[i + 3] = 255; }
  // face-local pixel (u right, v down, as seen from outside); out-of-face writes are dropped
  fp(f, u, v, c, glow) { const F = this.f[f]; u = Math.round(u); v = Math.round(v); if (u < 0 || v < 0 || u >= F.w || v >= F.h) return; this.set(F.x + u, F.y + v, c); if (glow) this.lit(F.x + u, F.y + v, glow === true ? c : glow); }
  fget(f, u, v) { const F = this.f[f]; return this.get(F.x + Math.max(0, Math.min(F.w - 1, u)), F.y + Math.max(0, Math.min(F.h - 1, v))); }
  rect(f, u, v, w, h, c, glow) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.fp(f, u + x, v + y, typeof c === 'function' ? c(x, y) : c, glow); }
  // centred rect on a face (u measured from the centre, so features stay symmetric on odd widths)
  crect(f, du, v, w, h, c, glow) { const F = this.f[f]; this.rect(f, Math.round((F.w - w) / 2 + du), v, w, h, c, glow); }
  // a symmetric pair du either side of the centre (the right one is the exact mirror of the left)
  mirror(f, du, v, w, h, c, glow) { const F = this.f[f], ul = Math.floor((F.w - w) / 2 - du + 0.01); this.rect(f, ul, v, w, h, c, glow); this.rect(f, F.w - w - ul, v, w, h, c, glow); }
  each(fn) {
    for (const f of FACES) { const F = this.f[f]; for (let v = 0; v < F.h; v++) for (let u = 0; u < F.w; u++) { const c = fn(f, u, v, F, F.x + u, F.y + v); if (c) this.set(F.x + u, F.y + v, c); } }
  }
}

// ---------- coats: a base material with its pattern and the baked top light ----------
// o: { c, kind, belly, back, socks, tip, cap, patches, spots, stripes, dapple, alpha, glow, seed, under, rough }
// regions: belly = underside and low sides, back = top band, socks = low part (legs), tip = top part (ears), cap = the top face
const KIND = {
  // per-pixel tone offset; x, y in net space so patterns wrap round the sides
  fur: (x, y, s) => { const k = h2(x, Math.floor((y + h2(x, 7, s) * 3) / 3), s); return k < 0.22 ? -1 : k > 0.88 ? 1 : 0; },
  shag: (x, y, s) => { const k = h2(x, Math.floor((y + h2(x, 7, s) * 4) / 2), s); return k < 0.32 ? -1 : k > 0.8 ? 1 : 0; },
  wool: (x, y, s) => { const cx = Math.floor((x + (Math.floor(y / 3) % 2) * 1.5) / 3), cy = Math.floor(y / 3), lx = (x + (Math.floor(y / 3) % 2) * 2) % 3, ly = y % 3; const k = h2(cx, cy, s); return (lx === 0 && ly === 0 ? 1 : lx === 2 && ly === 2 ? -2 : lx + ly === 3 ? -1 : 0) + (k < 0.15 ? -1 : 0); },
  feather: (x, y, s) => { const row = Math.floor(y / 3), off = row % 2 ? 2 : 0, lx = (x + off) % 4, ly = y % 3; return ly === 2 ? (lx === 0 || lx === 3 ? -1 : -2) + 1 : ly === 0 && lx === 1 ? 1 : (h2(x, y, s) < 0.08 ? -1 : 0); },
  scale: (x, y, s) => { const row = Math.floor(y / 2), lx = (x + (row % 2) * 2) % 4, ly = y % 2; return ly === 1 && lx !== 1 ? -1 : lx === 1 && ly === 0 ? 1 : 0; },
  smooth: (x, y, s) => { const k = h2(x >> 1, y >> 1, s); return k < 0.1 ? -1 : k > 0.93 ? 1 : 0; },
  skin: (x, y, s) => { const k = h2(x, y, s); return k < 0.06 ? -1 : k > 0.97 ? 1 : 0; },
  cloth: (x, y, s) => { const k = h2(x, y >> 1, s); return (x + y) % 4 === 0 ? -1 : k < 0.05 ? -1 : 0; },
  knit: (x, y, s) => (y % 2 === 0 ? ((x % 2) ? 0 : 1) : ((x % 2) ? -1 : 0)),
  bone: (x, y, s) => { const k = h2(x, y, s); return k < 0.07 ? -1 : k > 0.9 ? 1 : 0; },
  stone: (x, y, s) => { const cx = Math.floor((x + h2(0, y >> 2, s) * 3) / 4), cy = y >> 2; const k = h2(cx, cy, s); return (x % 4 === 0 && k < 0.5) || y % 4 === 0 ? -1 : k > 0.75 ? 1 : 0; },
  metal: (x, y, s) => (y % 5 === 0 ? -1 : (x % 6 === 2 && y % 5 === 2) ? 2 : (y % 5 === 1 ? 1 : 0)),
  chitin: (x, y, s) => { const k = h2(x >> 1, y, s); return y % 4 === 0 ? 1 : k < 0.12 ? -1 : 0; },
  bark: (x, y, s) => { const k = h2(x, Math.floor((y + h2(x, 3, s) * 5) / 4), s); return k < 0.3 ? -1 : k > 0.85 ? 1 : 0; },
  leaf: (x, y, s) => { const k = h2(x >> 1, y >> 1, s); return (x + y) % 5 === 0 ? -1 : k > 0.8 ? 1 : 0; },
  gel: (x, y, s) => (h2(x >> 1, y >> 1, s) > 0.9 ? 1 : 0),
  fire: (x, y, s) => { const k = h2(x, Math.floor(y / 2), s); return k < 0.25 ? -1 : k > 0.75 ? 1 : 0; },
  void: (x, y, s) => { const k = h2(x, y, s); return k > 0.985 ? 3 : k < 0.2 ? -1 : 0; },
  rot: (x, y, s) => { const k = h2(x >> 1, y, s); return k < 0.18 ? -1 : k > 0.9 ? 1 : 0; },
  hide: (x, y, s) => { const k = h2(x, y >> 1, s); return k < 0.12 ? -1 : k > 0.95 ? 1 : 0; },
};
function blobField(n, w, h, size, r) { const pts = []; for (let i = 0; i < n; i++) pts.push([r() * w, r() * h, size * (0.6 + r() * 0.8)]); return pts; }
const inBlob = (pts, x, y, wrapW) => { for (const [px, py, s] of pts) { let dx = Math.abs(x - px); if (wrapW) dx = Math.min(dx, wrapW - dx); const dy = y - py; if (dx * dx * 0.8 + dy * dy < s * s) return true; } return false; };
export function coat(net, o, r = rng(o.seed ?? 1)) {
  const base = ramp(o.c, 7), rp = o.rp || base, s = (o.seed ?? 7) | 0;
  const pat = KIND[o.kind || 'fur'] || KIND.fur;
  const ramps = {};
  const R = c => (ramps[c] ||= ramp(c, 7));
  const D = net.D, W = net.W, band = 2 * (net.D + net.W);
  const patches = o.patches && blobField(o.patches.n ?? 4, band, net.h, o.patches.size ?? 3, r);
  const spots = o.spots && blobField(o.spots.n ?? 8, band, net.h, o.spots.size ?? 1, r);
  net.each((f, u, v, F, x, y) => {
    const tv = (v + 0.5) / F.h, side = f !== 'py' && f !== 'ny';
    let c = rp, t = MID + pat(x, y, s);
    // regions
    if (o.belly && (f === 'ny' || (side && tv > (o.bellyAt ?? 0.72)))) c = R(o.belly);
    if (o.back && (f === 'py' || (side && tv < (o.backAt ?? 0.18)))) c = R(o.back);
    if (o.cap && f === 'py') c = R(o.cap);
    if (o.socks && side && tv > 1 - (o.socks.frac ?? 0.35)) c = R(o.socks.c);
    if (o.tip && (f === 'py' || (side && tv < (o.tip.frac ?? 0.35)))) c = R(o.tip.c);
    if (o.front && f === 'nz') c = R(o.front);
    if (o.under && f === 'ny') c = R(o.under);
    if (patches && inBlob(patches, x, y, band) && !(o.patches.notFront && f === 'nz')) c = R(o.patches.c);
    if (spots && inBlob(spots, x, y, band)) c = R(o.spots.c);
    if (o.stripes) { const S = o.stripes, q = S.dir === 'h' ? v : (f === 'py' || f === 'ny' ? u : x); if (q % S.every < (S.w ?? 1) && (side || S.top !== false)) c = R(S.c); }
    if (o.dapple && side && tv < 0.75 && h2(x >> 1, y >> 1, s + 9) > 0.72) t += 1;
    // the baked light: a soft fall down every side, a dark underside, a lit top
    if (side && F.h >= 4) { if (tv < 0.2) t += 1; else if (tv > 0.8) t -= 1; }
    if (f === 'ny') t -= 1;
    if (f === 'py' && o.lightTop !== false) t += 0;
    t = Math.max(0, Math.min(6, t));
    const out = c[t].slice();
    if (o.alpha !== undefined) out[3] = o.alpha;
    return out;
  });
  if (o.glow) net.each((f, u, v, F, x, y) => { if (o.glow === true || (o.glow.faces && o.glow.faces.includes(f))) net.lit(x, y, shade(net.get(x, y), o.glowK ?? 1)); return null; });
  return net;
}
// shorthand used by the species tables: a coat by kind and colour
export const C = (c, kind = 'fur', more = {}) => Object.assign({ c, kind }, more);

// ---------- features (all on one face, face-local coordinates) ----------
// eyes: { y, sep (gap between the eyes), w, h, white, iris, pupil, glint, glow, style, brow, lid }
export function eyes(net, f, o) {
  const F = net.f[f], w = o.w ?? 2, h = o.h ?? 2, gap = o.sep ?? 2, y = o.y ?? Math.floor(F.h / 2) - 1;
  const total = w * 2 + gap, u0 = Math.round((F.w - total) / 2);
  for (const side of [0, 1]) {
    const u = u0 + side * (w + gap), inner = side === 0 ? u + w - 1 : u;   // the pupil sits toward the nose
    const g = o.glow ? (o.glowC ? hex(o.glowC) : true) : null;
    if (o.style === 'socket') { net.rect(f, u, y, w, h, hex(o.white || '#1a1612')); if (o.iris) net.fp(f, inner, y + h - 1, hex(o.iris), g ? hex(o.iris) : null); continue; }
    if (o.style === 'slit') { net.rect(f, u, y, w, h, hex(o.white || '#e8d040'), g); net.rect(f, side === 0 ? u + w - 1 : u, y, 1, h, hex(o.pupil || '#101010')); continue; }
    if (o.style === 'dot') { net.rect(f, u, y, w, h, hex(o.pupil || '#141414'), g); if (o.glint) net.fp(f, u, y, hex(o.glint)); continue; }
    if (o.style === 'glow') { net.rect(f, u, y, w, h, hex(o.iris || '#ff40ff'), true); if (o.pupil) net.fp(f, inner, y + h - 1, hex(o.pupil), true); continue; }
    // round: white with an iris/pupil toward the inner side, a glint at the top
    if (o.white !== null) net.rect(f, u, y, w, h, hex(o.white || '#f4f0e8'), g ? hex(o.white || '#f4f0e8') : null);
    const pw = Math.max(1, Math.ceil(w / 2)), pu = side === 0 ? u + w - pw : u;
    net.rect(f, pu, y + (h > 2 ? 1 : 0), pw, Math.max(1, h - (h > 2 ? 1 : 0)), hex(o.iris || o.pupil || '#2a1a10'), g);
    if (o.pupil && w >= 2 && h >= 2) net.fp(f, side === 0 ? u + w - 1 : u, y + h - 1, hex(o.pupil));
    if (o.glint) net.fp(f, pu, y + (h > 2 ? 1 : 0), hex(o.glint));
    if (o.brow) net.rect(f, u, y - 1, w, 1, hex(o.brow));
    if (o.lid) net.rect(f, u, y, w, 1, hex(o.lid));
  }
  return net;
}
// a darker ring of pixels round the bottom/side edges of a face: a muzzle or a mask reads as a shape
export function edge(net, f, c, sides = 'lrb') {
  const F = net.f[f]; c = hex(c);
  for (let v = 0; v < F.h; v++) for (let u = 0; u < F.w; u++) if ((sides.includes('l') && u === 0) || (sides.includes('r') && u === F.w - 1) || (sides.includes('b') && v === F.h - 1) || (sides.includes('t') && v === 0)) net.fp(f, u, v, mix(net.fget(f, u, v), c, 0.5));
}
// tone a whole face (a darker back of the head, a lit muzzle top)
export function tone(net, f, k) { const F = net.f[f]; for (let v = 0; v < F.h; v++) for (let u = 0; u < F.w; u++) net.fp(f, u, v, shade(net.fget(f, u, v), k)); }
export const SIDES = ['px', 'nx', 'pz', 'nz'];
// paint the same thing on every side face (a band, a belt, a collar)
export function band(net, v0, h, c, faces = SIDES, glow) { for (const f of faces) { const F = net.f[f]; net.rect(f, 0, v0 < 0 ? F.h + v0 : v0, F.w, h, typeof c === 'function' ? c : hex(c), glow); } }
