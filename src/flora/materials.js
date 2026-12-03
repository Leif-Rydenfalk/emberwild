// Wood families: log + leaves + planks per family, textures painted from parameters (bark pattern,
// colours, leaf style / hue / blossoms). Registered once at module load in a fixed order.
import { floraBlock } from './ids.js';
import { paint, px, clear, shade, mix, hsl, hs, barkPlates, barkKit, woodPlanks, woodRings } from './paint.js';

// climate: temp/humid in roughly [-1,1]; magic in [0,1]
// bark.pattern: furrow | plates | smooth | papery | ringed | twist | crystal | veins | runes
// leaf.style:   broad | needle | frond | scale | blossom | glow | shard
export const FAMILY_DEFS = [
  { name: 'fir', temp: [-1, -0.1], humid: [-0.6, 1], bark: { c: [38, 0.25, 0.2], pattern: 'plates' }, heart: [28, 0.45, 0.55], leaf: { c: [150, 0.42, 0.22], style: 'needle', jitter: 6 } },
  { name: 'larch', temp: [-0.9, 0], humid: [-0.4, 0.8], bark: { c: [22, 0.34, 0.42], pattern: 'furrow' }, heart: [32, 0.5, 0.6], leaf: { c: [108, 0.42, 0.26], style: 'needle', jitter: 6 } },
  { name: 'frostbirch', temp: [-1, -0.2], humid: [-0.3, 1], bark: { c: [200, 0.14, 0.88], pattern: 'papery' }, heart: [45, 0.35, 0.78], leaf: { c: [140, 0.3, 0.3], style: 'broad', jitter: 6 } },
  { name: 'beech', temp: [-0.3, 0.45], humid: [-0.1, 1], bark: { c: [32, 0.28, 0.46], pattern: 'smooth' }, heart: [30, 0.45, 0.65], leaf: { c: [112, 0.5, 0.24], style: 'broad', jitter: 6 } },
  { name: 'maple', temp: [-0.35, 0.35], humid: [-0.2, 0.9], bark: { c: [35, 0.3, 0.36], pattern: 'furrow' }, heart: [24, 0.5, 0.62], leaf: { c: [104, 0.48, 0.23], style: 'broad', jitter: 8 } },
  { name: 'linden', temp: [-0.2, 0.5], humid: [-0.3, 0.8], bark: { c: [34, 0.3, 0.35], pattern: 'furrow' }, heart: [40, 0.45, 0.7], leaf: { c: [98, 0.5, 0.26], style: 'broad', jitter: 6 } },
  { name: 'cherry', temp: [-0.1, 0.6], humid: [-0.3, 0.7], bark: { c: [10, 0.2, 0.27], pattern: 'smooth' }, heart: [8, 0.45, 0.55], leaf: { c: [116, 0.42, 0.27], style: 'blossom', blossom: [335, 0.45, 0.8] } },
  { name: 'aspen', temp: [-0.6, 0.3], humid: [-0.4, 0.6], bark: { c: [80, 0.1, 0.78], pattern: 'papery' }, heart: [48, 0.4, 0.75], leaf: { c: [96, 0.42, 0.25], style: 'broad', jitter: 6 } },
  { name: 'mahogany', temp: [0.35, 1], humid: [0.3, 1], bark: { c: [20, 0.26, 0.27], pattern: 'furrow' }, heart: [6, 0.55, 0.38], leaf: { c: [132, 0.5, 0.2], style: 'broad', jitter: 6 } },
  { name: 'kapok', temp: [0.4, 1], humid: [0.4, 1], bark: { c: [46, 0.32, 0.5], pattern: 'smooth' }, heart: [50, 0.35, 0.7], leaf: { c: [118, 0.52, 0.25], style: 'broad', jitter: 6 } },
  { name: 'palm', temp: [0.45, 1], humid: [-0.6, 1], bark: { c: [35, 0.38, 0.5], pattern: 'ringed' }, heart: [40, 0.45, 0.68], leaf: { c: [100, 0.5, 0.3], style: 'frond' } },
  { name: 'mangrove', temp: [0.2, 1], humid: [0.4, 1], bark: { c: [14, 0.24, 0.29], pattern: 'twist' }, heart: [10, 0.5, 0.45], leaf: { c: [100, 0.42, 0.24], style: 'broad', jitter: 6 } },
  { name: 'willow', temp: [-0.2, 0.8], humid: [0.3, 1], bark: { c: [38, 0.32, 0.31], pattern: 'furrow' }, heart: [55, 0.3, 0.62], leaf: { c: [92, 0.38, 0.33], style: 'frond' } },
  { name: 'acacia', temp: [0.35, 1], humid: [-0.8, 0.2], bark: { c: [22, 0.28, 0.34], pattern: 'plates' }, heart: [18, 0.65, 0.55], leaf: { c: [80, 0.38, 0.29], style: 'broad', jitter: 6 } },
  { name: 'bottlewood', temp: [0.4, 1], humid: [-1, 0.1], bark: { c: [20, 0.34, 0.6], pattern: 'smooth' }, heart: [35, 0.4, 0.72], leaf: { c: [96, 0.4, 0.29], style: 'broad' } },
  { name: 'juniper', temp: [0, 1], humid: [-1, 0], bark: { c: [22, 0.36, 0.42], pattern: 'twist' }, heart: [345, 0.35, 0.55], leaf: { c: [165, 0.3, 0.25], style: 'scale', blossom: [228, 0.3, 0.42] } },
  { name: 'jacaranda', temp: [0.2, 1], humid: [-0.4, 0.6], bark: { c: [20, 0.2, 0.25], pattern: 'furrow' }, heart: [28, 0.4, 0.5], leaf: { c: [272, 0.42, 0.5], style: 'blossom', blossom: [276, 0.42, 0.66], base: [118, 0.4, 0.27] } },
  // ---- magical families: rare huge magical forests ----
  { name: 'glimmerwood', magic: true, bark: { c: [212, 0.1, 0.5], pattern: 'veins', glow: [174, 0.45, 0.5] }, heart: [205, 0.15, 0.62], leaf: { c: [168, 0.4, 0.26], style: 'glow' }, light: 3 },   // deep dark teal-green, a faint glow (Leif: deeper dark-fantasy colours, no neon)
  { name: 'crystalbark', magic: true, bark: { c: [272, 0.22, 0.5], pattern: 'crystal' }, heart: [285, 0.3, 0.64], leaf: { c: [280, 0.22, 0.32], style: 'shard' }, light: 3, logLight: 3 },   // dusky violet
  { name: 'prism', magic: true, bark: { c: [262, 0.15, 0.86], pattern: 'smooth', irid: true }, heart: [250, 0.25, 0.85], leaf: { c: [305, 0.3, 0.3], style: 'glow' }, light: 2, alts: [[214, 0.32, 0.32], [150, 0.32, 0.25], [36, 0.45, 0.32]] },   // dark plum / slate / deep green / bronze, one per tree (Leif: "deeper colours", no neon patchwork)
  { name: 'emberheart', magic: true, bark: { c: [10, 0.15, 0.13], pattern: 'veins', glow: [22, 1, 0.55] }, heart: [12, 0.6, 0.35], leaf: { c: [28, 0.38, 0.24], style: 'glow', jitter: 6 }, light: 4, logLight: 4 },
  { name: 'moonpetal', magic: true, bark: { c: [220, 0.1, 0.7], pattern: 'smooth' }, heart: [210, 0.2, 0.82], leaf: { c: [200, 0.22, 0.36], style: 'blossom', blossom: [210, 0.4, 0.74], glowBlossom: true }, light: 4 },   // dark blue-green with pale silver blossom
];

// ------------------------------------------------------------ bark
// bark kit (paint.js barkKit, 2026-11-29): the real bark type of every natural wood; several procedural variants each
export const BARK_KIT = {
  fir: ['scaly'], larch: ['plated', { inner: 1 }], frostbirch: ['birch', { innerCol: [150, 128, 108, 255] }], beech: ['smooth', { lichen: 0.3 }],
  maple: ['furrow'], linden: ['furrow'], cherry: ['smooth', { lenticels: 7, lichen: 0.3 }], aspen: ['birch', { aspen: 1, innerCol: [140, 124, 100, 255] }],
  mahogany: ['furrow', { moss: 1 }], kapok: ['smooth', { lichen: 0.25 }], mangrove: ['furrow', { moss: 1 }], willow: ['furrow', { moss: 1 }],
  acacia: ['plated', { shed: 0.05 }], bottlewood: ['smooth', { lichen: 0.4 }], juniper: ['furrow', { lichen: 0.2 }], jacaranda: ['furrow'],
};
// (2026-11-30, Leif "little contrast between tree logs and leaves"): dark natural barks sat at about the leaves' own
// value and greyness; they now paint deeper and richer (more saturated, ~18% darker) so a trunk reads against the canopy.
// Pale barks (birch, aspen, beech, kapok: L >= 0.45) and the magic woods keep their colour.
// (2026-12-03, Leif "the log has no color and looks gray"): dark barks keep a strong saturation; no natural bark base is
// grey or fire-red. ("the red is just disgusting" was about red leaf crowns, not bark: R058.)
export const richBark = ([h, s, l]) => l >= 0.45 ? [h, s, l] : [h, Math.min(0.52, s * 1.45 + 0.05), l * 0.84];
function barkSide(f) {
  const B = f.magic ? f.bark.c : richBark(f.bark.c);
  if (BARK_KIT[f.name] && !f.magic) { const [st, o] = BARK_KIT[f.name]; let bk = null; return (img, r) => { bk = bk || barkKit(st, hsl(...B), o || {}); bk(img, r); }; }
  // art direction 2026-11-29 (README "Look"): furrowed and plated barks use the shared hand-painted plates (lit rims,
  // deep cool crevices) instead of per-pixel noise
  if (f.bark.pattern === 'furrow' || f.bark.pattern === 'plates') { let bp = null; return (img, r) => { bp = bp || barkPlates(hsl(...B), !f.magic && (f.humid?.[1] ?? 0) >= 0.6 ? hsl(100, 0.45, 0.3) : null); bp(img, r); }; }
  return (img, r) => {
    const base = hsl(...B), dark = hs(B, 0, 0.05, -0.12), lite = hs(B, 0, -0.05, 0.1);
    const p = f.bark.pattern;
    if (p === 'furrow') {
      const g = [], n = 2 + ((r() * 2) | 0);   // fissures come in clusters of 2-3, close together
      for (let k = 0; k < n; k++) { const c0 = (k * 16 / n + r() * 3) | 0, m = 2 + (r() < 0.4); for (let j = 0; j < m; j++) g.push([c0 + j * 2 + (r() < 0.3), r() * 6.28]); }
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let d = 9;
        for (const [gx, ph] of g) { const cx = gx + Math.round(Math.sin(y / 16 * 6.283 * 2 + ph)); let dd = Math.abs(x - cx); dd = Math.min(dd, 16 - dd); if (dd < d) d = dd; }
        const f2 = d === 0 ? 0.55 : d === 1 ? 0.8 : 0.95 + r() * 0.12;
        px(img, x, y, shade(d === 2 ? lite : base, f2));
      }
    } else if (p === 'plates') {
      const s = []; for (let k = 0; k < 9; k++) s.push([r() * 16, r() * 16]);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let a = 99, b = 99;
        for (const [sx, sy] of s) {
          let dx = Math.abs(x - sx); dx = Math.min(dx, 16 - dx); let dy = Math.abs(y - sy); dy = Math.min(dy, 16 - dy);
          const d = Math.sqrt(dx * dx * 1.8 + dy * dy * 0.5);
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
        const e = b - a;
        px(img, x, y, e < 0.7 ? shade(dark, 0.7) : shade(e > 2.2 ? lite : base, 0.92 + r() * 0.12));
      }
    } else if (p === 'papery') {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, shade(base, 0.94 + r() * 0.1));
      const mark = hsl(B[0], 0.15, 0.18);
      for (let k = 0; k < 7; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0, w = 2 + ((r() * 3) | 0); for (let i = 0; i < w; i++) px(img, x + i, y, shade(mark, 0.9 + r() * 0.3)); }
      for (let k = 0; k < 2; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; px(img, x, y, mark); px(img, x + 1, y, mark); px(img, x, y + 1, shade(mark, 1.4)); }
    } else if (p === 'ringed') {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const ry = y % 4, off = ((y >> 2) & 1) * 2, dia = Math.abs(((x + off) % 4) - 1.5);
        let c = ry === 0 ? shade(dark, 0.8) : ry === 1 ? shade(lite, 1.05) : shade(base, 1 - dia * 0.06 - ry * 0.03);
        px(img, x, y, shade(c, 0.95 + r() * 0.1));
      }
    } else if (p === 'twist') {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const t = (x + (y >> 1) + 32) % 5;
        px(img, x, y, shade(t === 0 ? dark : t === 1 ? lite : base, 0.92 + r() * 0.14));
      }
    } else if (p === 'crystal') {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const a = (x + y) % 8, b = (x - y + 16) % 8;
        let c = shade(base, 0.8 + a * 0.05 + (b < 4 ? 0.08 : -0.04));
        if (a === 0 || b === 0) c = hs(B, 0, 0.2, 0.22);
        px(img, x, y, c);
      }
      for (let k = 0; k < 4; k++) px(img, (r() * 16) | 0, (r() * 16) | 0, [255, 245, 255, 255]);
    } else if (p === 'veins' || p === 'runes') {
      // R209: a trunk reads as bark first: furrows running up the grain, then (veins) one or two short broken cracks of
      // light deep in a furrow, not stripes of lamps from end to end
      const ridge = []; for (let x = 0; x < 16; x++) ridge[x] = r();
      const ph = r() * 6.28;   // the furrows wander (a whole wave per tile, so stacked logs still join)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = ridge[(x + Math.round(1.4 * Math.sin(y * Math.PI / 8 + ph + (x >> 2))) + 16) % 16]; px(img, x, y, shade(base, (v < 0.3 ? 0.66 : 0.9 + v * 0.28) * (0.85 + r() * 0.3))); }
      const G = f.bark.glow, glow = hsl(...G), halo = mix(base, glow, 0.22), ember = mix(base, glow, 0.65);
      if (p === 'veins') {
        for (let v = 0, n = 1 + (r() < 0.45 ? 1 : 0); v < n; v++) {
          let x = 2 + ((r() * 12) | 0), y = (r() * 12) | 0;
          for (let k = 0, len = 3 + ((r() * 5) | 0); k < len; k++, y++) { px(img, x - 1, y, halo); px(img, x, y, k === 0 || k === len - 1 ? ember : glow); if (r() < 0.4) x += r() < 0.5 ? -1 : 1; }
        }
      } else {
        for (let k = 0; k < 5; k++) {
          const x = (r() * 14) | 0, y = (r() * 14) | 0, t = (r() * 3) | 0;
          if (t === 0) { px(img, x, y, glow); px(img, x, y + 1, glow); px(img, x + 1, y + 1, glow); }
          else if (t === 1) { px(img, x, y, glow); px(img, x + 1, y + 1, glow); px(img, x + 2, y, glow); }
          else { px(img, x, y, glow); px(img, x, y + 1, halo); px(img, x, y + 2, glow); }
        }
      }
    } else { // smooth
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let c = shade(base, 0.93 + r() * 0.1 + ((x * 7) % 5 === 0 ? -0.05 : 0));
        if (f.bark.irid) c = mix(c, hsl((x * 22 + y * 9) % 360, 0.6, 0.8), 0.22);
        px(img, x, y, c);
      }
      for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; px(img, x, y, dark); px(img, x + 1, y, dark); px(img, x + 2, y, shade(dark, 1.15)); }
    }
  };
}
// relief (light from the left), knots and moss: shared finish for every bark pattern
function barkFinish(paintBase, f, mossy) {
  return (img, r) => {
    paintBase(img, r);
    const kit = !!BARK_KIT[f.name] && !f.magic;   // the bark kit is lit and finished already: no relief pass, no knot eyes
    const p = kit ? 'plates' : f.bark.pattern, relief = p !== 'furrow' && p !== 'plates';   // plates are lit already
    const blk = new Float32Array(64); for (let q = 0; q < 64; q++) blk[q] = r();   // 2x2-pixel random blocks: moss grows in clumps, not speckle
    if (p !== 'crystal' && p !== 'veins' && p !== 'runes') {
      const L = new Float32Array(256);
      for (let i = 0; i < 256; i++) L[i] = img[i * 4] * 0.3 + img[i * 4 + 1] * 0.59 + img[i * 4 + 2] * 0.11;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const e = (L[y * 16 + ((x + 15) & 15)] - L[y * 16 + ((x + 1) & 15)]) / 255, i = (y * 16 + x) * 4;
        const k = relief ? 1 + e * 0.55 : 1;
        img[i] = Math.min(255, img[i] * k); img[i + 1] = Math.min(255, img[i + 1] * k); img[i + 2] = Math.min(255, img[i + 2] * k);
      }
      if (!kit && p !== 'ringed' && p !== 'papery') {
        const n = relief ? (r() < 0.6 ? 1 : 2) : (r() < 0.55 ? 0 : 1);
        if (!relief) for (let k = 0; k < n; k++) {   // fibrous bark: a small, low-contrast knot in the bark's own tones (no heartwood eye)
          const kx = (r() * 16) | 0, ky = (r() * 16) | 0;
          for (const [dx, dy, l] of [[0, -1, -0.08], [-1, 0, -0.1], [1, 0, -0.04], [0, 1, -0.1], [0, 0, -0.16]]) px(img, kx + dx, ky + dy, hs(f.bark.c, 0, 0.03, l));
        }
        if (relief) for (let k = 0; k < n; k++) {   // knot: dark ring, heartwood eye
          const kx = (r() * 16) | 0, ky = (r() * 16) | 0, H = f.heart;
          for (let dy = -2; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) {
            const d = (dx * dx) / 2.2 + (dy * dy) / 5;
            if (d > 1) continue;
            px(img, kx + dx, ky + dy, d > 0.45 ? hs(f.bark.c, 0, 0.05, -0.15) : hsl(H[0], H[1] * 0.8, H[2] * 0.75));
          }
          px(img, kx, ky, hs(f.bark.c, 0, 0, -0.2));
        }
      }
    }
    if (relief && !mossy && !f.magic && (f.humid?.[1] ?? 0) >= 0.6) {   // a hint of moss in the deepest fissures (plates bring their own clumps)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = (y * 16 + x) * 4;
        if (img[i] * 0.3 + img[i + 1] * 0.59 + img[i + 2] * 0.11 < 62 && blk[(y >> 1) * 8 + (x >> 1)] < 0.06) px(img, x, y, hsl(100, 0.42, (y & 1) ? 0.24 : 0.3));
      }
    }
    if (mossy) {   // moss creeping up from the bottom, thickest in the fissures
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = (y * 16 + x) * 4, lum = img[i] * 0.3 + img[i + 1] * 0.59 + img[i + 2] * 0.11;
        const want = (y / 15) * 0.85 + (lum < 70 ? 0.25 : 0) + Math.sin(x * 1.7 + y * 0.3) * 0.15 - 0.35;
        if (blk[(y >> 1) * 8 + (x >> 1)] < want) { const top = !(blk[(((y - 1) & 15) >> 1) * 8 + (x >> 1)] < want - (1 / 15) * 0.85); px(img, x, y, hsl(95, 0.3, top ? 0.31 : lum < 70 ? 0.17 : 0.23)); }   // 2x2 clumps, lit top edge; muted deep moss (no lime)
      }
    }
  };
}
function logTop(f) {
  const H = f.heart, B = f.bark.c;
  let wr = null;
  return (img, r) => {
    wr = wr || woodRings(hsl(...H), hsl(...B), { light: H[2] > 0.66 ? 150 : 110 });
    wr(img, r);
    if (f.bark.glow) px(img, 7, 7, mix(hsl(...H), hsl(...f.bark.glow), 0.6));   // a faint pith, not a lamp in every cut end (R209)
  };
}
function planks(f) {
  const H = f.heart;
  let wp = null;
  return (img, r) => { wp = wp || woodPlanks(hsl(...H), { light: H[2] > 0.66 ? 150 : 92, glow: f.bark.glow ? hsl(...f.bark.glow) : null }); wp(img, r); };
}

// ------------------------------------------------------------ leaves
// Cutout canopy: 38-48% of the tile is see-through, in organic gaps between leaf clusters (not
// salt-and-pepper). Thin twigs sit behind the leaves; leaves (2-4 px shapes) are laid in three depth
// layers (dark back, mid, light front = 3 hue steps), each with a lit top-left edge and a darker
// underside. Tiles wrap seamlessly; every variant (#k) gets its own seed, so 4 variants differ.
const LEAF_SHAPES = [
  [[0, 0], [1, 0], [0, 1], [1, 1]],                 // round 2x2
  [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]],         // diamond
  [[0, 0], [1, 0], [1, 1], [2, 1]],                 // slanted
  [[0, 0], [0, 1], [1, 1], [1, 2]],                 // drooping
  [[1, 0], [0, 1], [1, 1], [2, 1]],                 // cup
  [[0, 0], [1, 0], [2, 0], [1, 1]],                 // spread
];
function leafCanopy(img, r, f, base, st, jit) {
  clear(img);
  const cov = new Uint8Array(256); let n = 0;
  const put = (x, y, c) => { x &= 15; y &= 15; if (!cov[y * 16 + x]) { cov[y * 16 + x] = 1; n++; } px(img, x, y, c); };
  const bark = f.bark.c, steps = [[base[0] - 6, base[1] + 0.06, base[2] - 0.17], [base[0], base[1] + 0.02, base[2] - 0.06], [base[0] + 6, base[1] - 0.05, base[2] + 0.06]];   // 3 hue steps (hsl)
  // twigs behind the leaves (branches show through the gaps)
  for (let k = 0; k < 2 + (r() < 0.5); k++) {
    let x = r() * 16, y = r() * 16; const a = r() * 6.283, dx = Math.cos(a), dy = Math.sin(a) * 0.6 + 0.4;
    for (let i = 0; i < 7; i++) { put(x | 0, y | 0, hs(bark, 0, 0, -0.06 + (i & 1) * 0.04)); x += dx; y += dy; }
  }
  const target = 0.52 + r() * 0.1;
  for (let layer = 0; layer < 3; layer++) {
    const tone = steps[layer], clusters = layer === 2 ? 4 : 3;
    for (let c = 0; c < clusters || (layer === 2 && n < target * 256 && c < 14); c++) {
      const cx = r() * 16, cy = r() * 16, leavesN = 3 + ((r() * 3) | 0);
      for (let l = 0; l < leavesN; l++) {
        const a = r() * 6.283, d = r() * 2.6, lx = Math.round(cx + Math.cos(a) * d), ly = Math.round(cy + Math.sin(a) * d);
        if (st === 'needle') {   // needle spray: a short twig with paired needles, bright tips
          const sd = r() < 0.5 ? 1 : -1;
          for (let i = 0; i < 4; i++) { put(lx + i * sd, ly + (i >> 1), hs(tone, 0, 0, -0.05)); put(lx + i * sd, ly + (i >> 1) - 1, hs(tone, (r() - 0.5) * jit, 0.04, i === 3 ? 0.14 : 0.03)); if (i % 2) put(lx + i * sd - sd, ly + (i >> 1) + 1, hs(tone, 0, 0, -0.02)); }
          continue;
        }
        const sh = st === 'scale' ? [[0, 0], [1, 0]] : LEAF_SHAPES[(r() * LEAF_SHAPES.length) | 0], dh = (r() - 0.5) * jit, dl = (r() - 0.5) * 0.05;
        let mn = 9, mx = -9; for (const [u, v] of sh) { mn = Math.min(mn, u + v); mx = Math.max(mx, u + v); }
        for (const [u, v] of sh) {
          const e = u + v, lit = e === mn ? 0.13 : e === mx ? -0.1 : 0;
          put(lx + u, ly + v, hs(tone, dh, 0, dl + lit));
        }
      }
    }
  }
  // fill tiny 1-px gaps fully enclosed by leaves (keeps holes organic, not speckled)
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (cov[y * 16 + x]) continue;
    const nb = cov[y * 16 + ((x + 1) & 15)] + cov[y * 16 + ((x + 15) & 15)] + cov[((y + 1) & 15) * 16 + x] + cov[((y + 15) & 15) * 16 + x];
    if (nb === 4) px(img, x, y, hsl(...steps[0]));
  }
}
function leaves(f, L) {
  const st = f.leaf.style, jit = f.leaf.jitter ?? 10;
  return (img, r) => {
    const base = f.leaf.base || L;
    if (st === 'frond') {
      clear(img);
      for (let k = 0; k < 5; k++) {   // palm leaflets: midrib with tapering side blades
        const x0 = (k * 3.2 + r() * 2) | 0, d = k % 2 ? 1 : -1;
        for (let y = 0; y < 16; y++) {
          const x = x0 + ((y * d) >> 2), w = y % 3 === 0 ? 2 : 1;
          px(img, x, y, hs(base, 0, 0, -0.12));
          if (y % 2 === 0) for (let i = 1; i <= w; i++) { px(img, x + i, y + (i >> 1), hs(base, (r() - 0.5) * jit, 0, 0.1 - i * 0.04)); px(img, x - i, y + 1, hs(base, 0, 0, -0.02)); }
        }
      }
      return;
    }
    leafCanopy(img, r, f, base, st === 'needle' ? 'needle' : st === 'scale' ? 'scale' : 'broad', jit);
    if (st === 'glow' || st === 'shard') {
      for (let k = 0; k < (st === 'shard' ? 7 : 9); k++) {
        const x = (r() * 16) | 0, y = (r() * 16) | 0;
        if (st === 'shard') { const c = hs(L, (r() - 0.5) * 30, 0, 0.12); px(img, x, y, hs(L, 0, 0, 0.3)); px(img, x, y + 1, c); px(img, x - 1, y + 1, shade(c, 0.85)); px(img, x + 1, y + 1, c); px(img, x, y + 2, shade(c, 0.8)); }
        else if (img[((y * 16 + x) * 4) + 3]) { px(img, x, y, hs(L, 0, 0.05, 0.3)); px(img, x + 1, y, hs(L, 0, 0, 0.15)); }
      }
    }
    const Bl = f.leaf.blossom;
    if (Bl) {
      const n = st === 'scale' ? 6 : 13;
      for (let k = 0; k < n; k++) {
        const x = (r() * 16) | 0, y = (r() * 16) | 0, c = hs(Bl, (r() - 0.5) * 12, 0, (r() - 0.5) * 0.1);
        if (st === 'scale') { px(img, x, y, c); px(img, x + 1, y, shade(c, 0.8)); continue; }
        px(img, x, y, hs(Bl, 0, -0.1, 0.12)); px(img, x + 1, y, c); px(img, x - 1, y, c); px(img, x, y + 1, shade(c, 0.85)); px(img, x, y - 1, hs(Bl, 0, 0, 0.08));
        if (f.leaf.glowBlossom) px(img, x, y, [255, 255, 255, 255]);
      }
    }
  };
}

// ------------------------------------------------------------ registration
export const FAMILIES = [];   // { name, log, leaves, planks, leafAlts: [ids], magic, light, def }
export const FAMILY = {};     // name -> family

export function registerFamilies() {
  for (const f of FAMILY_DEFS) {
    const side = paint(f.name + '_log', barkFinish(barkSide(f), f, false));
    const mossy = !f.magic && (f.humid?.[1] ?? 0) >= 0.6 && f.bark.pattern !== 'papery';
    const front = mossy ? paint(f.name + '_log_mossy', barkFinish(barkSide(f), f, true)) : side;
    const top = paint(f.name + '_log_top', logTop(f));
    const lv = paint(f.name + '_leaves', leaves(f, f.leaf.c));
    const pl = paint(f.name + '_planks', planks(f));
    const log = floraBlock(f.name + '_log', { tex: { top, side, front }, hardness: 2, tool: 'axe', sound: 'wood', light: f.logLight || 0, family: f.name });
    const leavesId = floraBlock(f.name + '_leaves', { tex: lv, opaque: false, cutout: true, filter: 1, hardness: 0.2, sound: 'grass', drop: 0, anim: 1, light: f.light || 0, family: f.name, leaves: true });
    const plank = floraBlock(f.name + '_planks', { tex: pl, hardness: 2, tool: 'axe', sound: 'wood', family: f.name });
    const leafAlts = [];
    (f.alts || []).forEach((c, i) => {
      const t = paint(`${f.name}_leaves_${i + 1}`, leaves(f, c));
      leafAlts.push(floraBlock(`${f.name}_leaves_${i + 1}`, { tex: t, opaque: false, cutout: true, filter: 1, hardness: 0.2, sound: 'grass', drop: 0, anim: 1, light: f.light || 0, family: f.name, leaves: true, display: title(f.name) + ' Leaves' }));
    });
    const fam = { name: f.name, log, leaves: leavesId, planks: plank, leafAlts, magic: !!f.magic, light: f.light || 0, def: f };
    FAMILIES.push(fam); FAMILY[f.name] = fam;
  }
}
const title = n => n.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

// Texture variants wanted for flora tiles, in the artist's VARIANT_PLAN format
// [base name, total variants, feature variants, orient]; painters are variant-ready (the rng is seeded
// by the full 'name#k', so every variant is a different seamless tile of the same species).
export function floraVariantPlan() {
  const plan = [];
  for (const f of FAMILY_DEFS) {
    plan.push([f.name + '_leaves', 4, 0, 1], [f.name + '_log', 4, 0, 0]);
    for (let i = 1; i <= (f.alts || []).length; i++) plan.push([`${f.name}_leaves_${i}`, 4, 0, 1]);
  }
  plan.push(['forest_floor', 4, 0, 2], ['needle_floor', 4, 0, 2], ['frosted_needle_floor', 4, 0, 2]);
  return plan;
}
