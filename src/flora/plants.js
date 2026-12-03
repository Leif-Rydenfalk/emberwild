// Procedural flowers and ground plants. A flower is a small DNA object (form, petal count, petal
// palette, centre, stem height, heads, climate preference); the painter draws it from the DNA.
// The DNA list is derived from a fixed seed so ids and textures never change between loads.
import { floraBlock } from './ids.js';
import { paint, pxc, clear, shade, mix, hsl, hs, outline, alphaAt, vineStrands } from './paint.js';
import { mulberry, seedFromString } from '../noise.js';
import { BY_NAME } from '../blocks.js';
const SEEDS = () => BY_NAME.wheat_seeds ?? 1017, STICK = () => BY_NAME.stick ?? 1000;

const COLOURS = [
  ['crimson', [350, 0.8, 0.48]], ['scarlet', [4, 0.86, 0.52]], ['coral', [12, 0.86, 0.66]], ['tangerine', [25, 0.95, 0.55]],
  ['amber', [38, 0.95, 0.55]], ['golden', [48, 0.96, 0.55]], ['butter', [55, 0.88, 0.72]], ['ivory', [50, 0.45, 0.92]],
  ['snow', [210, 0.25, 0.95]], ['rose', [340, 0.72, 0.7]], ['blush', [350, 0.62, 0.84]], ['magenta', [315, 0.78, 0.55]],
  ['orchid', [295, 0.56, 0.68]], ['violet', [272, 0.62, 0.58]], ['indigo', [248, 0.62, 0.52]], ['azure', [210, 0.82, 0.6]],
  ['sky', [198, 0.78, 0.75]], ['teal', [178, 0.6, 0.48]], ['lilac', [265, 0.48, 0.78]], ['peach', [22, 0.82, 0.76]],
  ['plum', [300, 0.48, 0.38]], ['wine', [340, 0.62, 0.34]],
];
const FORMS = ['daisy', 'star', 'cup', 'bell', 'puff', 'spike', 'umbel', 'orchid', 'trumpet', 'cluster'];
const FORM_NAMES = { daisy: 'daisy', star: 'starwort', cup: 'tulip', bell: 'bellflower', puff: 'puffball', spike: 'spirelet', umbel: 'lace', orchid: 'orchid', trumpet: 'trumpet', cluster: 'sprig' };
const GLOW = [['lumen', [180, 1, 0.62]], ['wisp', [205, 0.9, 0.78]], ['ember', [18, 1, 0.58]], ['fae', [300, 0.95, 0.7]], ['starlit', [52, 1, 0.78]], ['moonlit', [225, 0.7, 0.85]], ['verdant', [130, 0.95, 0.6]], ['aurora', [160, 0.9, 0.65]]];
const CENTRES = [[50, 0.95, 0.55], [25, 0.55, 0.22], [55, 0.3, 0.95], null];

export const FLOWERS = [];   // { id, name, dna, tall?, top?, magic, temp, humid }
export const PLANTS = {};    // name -> id (every flora ground plant / decoration)

const warmth = h => { h = (h + 360) % 360; return h < 70 || h > 300 ? 0.5 : h > 160 && h < 260 ? -0.5 : 0; };

function makeFlowerDNA() {
  const r = mulberry(seedFromString('emberwild-flora-flowers-v1'));
  const out = [], used = new Set();
  let k = 0;
  while (out.length < 48) {
    const form = FORMS[k % FORMS.length]; k++;
    let ci = (r() * COLOURS.length) | 0;
    while (used.has(form + ci)) ci = (ci + 1) % COLOURS.length;
    used.add(form + ci);
    const [cn, col] = COLOURS[ci];
    const petals = form === 'star' ? 5 : form === 'daisy' ? 6 + ((r() * 7) | 0) : 3 + ((r() * 4) | 0);
    let centre = CENTRES[(r() * CENTRES.length) | 0];
    if (!centre) centre = [col[0] + 20, col[1], Math.max(0.2, col[2] - 0.3)];
    out.push({ name: `${cn}_${FORM_NAMES[form]}`, form, petal: col, petal2: [col[0] + (r() - 0.5) * 40, col[1], Math.min(0.95, col[2] + 0.12)],
      centre, petals, stem: 4 + ((r() * 6) | 0), heads: form === 'cluster' ? 3 : r() < 0.35 ? 2 : 1, size: 1.05 + r() * 0.45,
      stemCol: [95 + r() * 35, 0.5 + r() * 0.2, 0.3 + r() * 0.12], temp: warmth(col[0]) + (r() - 0.5) * 0.8, humid: (r() - 0.5) * 1.6, magic: false });
  }
  GLOW.forEach(([gn, col], i) => {
    const form = ['daisy', 'bell', 'puff', 'orchid', 'star', 'spike', 'trumpet', 'umbel'][i];
    out.push({ name: `${gn}_${FORM_NAMES[form]}`, form, petal: col, petal2: [col[0] + 30, col[1], 0.92], centre: [col[0], 0.3, 0.97], petals: form === 'daisy' ? 8 : 5,
      stem: 5 + ((r() * 5) | 0), heads: r() < 0.5 ? 2 : 1, size: 1, stemCol: [col[0] + 180 > 360 ? 150 : 165, 0.55, 0.38], temp: 0, humid: 0, magic: true, glow: true });
  });
  return out;
}

// ------------------------------------------------------------ drawing
function stem(img, r, x, y0, y1, col, leafy = true) {
  let xx = x;
  for (let y = y0; y >= y1; y--) {
    pxc(img, xx, y, hsl(col[0], col[1], col[2] + (r() - 0.5) * 0.06));
    if (leafy && y < y0 - 1 && y > y1 + 1 && r() < 0.22) {
      const d = r() < 0.5 ? -1 : 1;
      pxc(img, xx + d, y, hs(col, 0, 0, 0.1)); pxc(img, xx + 2 * d, y - 1, hs(col, 0, 0, 0.15));
    }
    if (r() < 0.12) xx += r() < 0.5 ? -1 : 1;
  }
  return xx;
}
function head(img, r, d, cx, cy, sz) {
  const P = d.petal, P2 = d.petal2, C = d.centre;
  const pc = t => hsl(P[0] + (P2[0] - P[0]) * t, P[1], P[2] + (P2[2] - P[2]) * t + (r() - 0.5) * 0.05);
  const R = Math.max(2, Math.round(3 * sz));
  switch (d.form) {
    case 'daisy': {
      for (let i = 0; i < d.petals; i++) {   // two-tone petals: dark base + edge, light midrib to the tip
        const a = i / d.petals * 6.283 + 0.3, ca = Math.cos(a), sa = Math.sin(a) * 0.85, up = sa < 0 ? 0.08 : -0.06;
        for (let s = 1; s <= R; s++) {
          pxc(img, Math.round(cx + ca * s), Math.round(cy + sa * s), hs(P, (P2[0] - P[0]) * s / R, 0, (P2[2] - P[2]) * s / R + up + 0.04));
          if (s > 1 && s < R) pxc(img, Math.round(cx + ca * s - sa * 0.9), Math.round(cy + sa * s + ca * 0.9), hs(P, 0, 0.05, up - 0.1));
        }
      }
      for (const [x, y] of [[-1, 0], [2, 0], [-1, -1], [2, -1], [0, 1], [1, 1], [0, -2], [1, -2]]) pxc(img, cx + x, cy + y, hs(C, 0, 0, -0.22));
      pxc(img, cx, cy, hsl(...C)); pxc(img, cx + 1, cy, hs(C, 0, 0, -0.1)); pxc(img, cx, cy - 1, hs(C, 0, 0, 0.18)); pxc(img, cx + 1, cy - 1, hsl(...C));
      break;
    }
    case 'star': {
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * 6.283 - 1.57;
        for (let s = 0; s <= R; s++) {
          const w = s < R * 0.5 ? 1 : 0;
          const x = cx + Math.cos(a) * s, y = cy + Math.sin(a) * s;
          pxc(img, Math.round(x), Math.round(y), pc(s / R));
          if (w) pxc(img, Math.round(x - Math.sin(a)), Math.round(y + Math.cos(a)), pc(0.3));
        }
      }
      pxc(img, cx, cy, hsl(...C));
      break;
    }
    case 'cup': {
      const w = Math.max(2, R - 1);
      for (let y = 0; y <= R + 1; y++) for (let x = -w; x <= w; x++) {
        if (y === 0 && (x + w) % 2 === 1 && Math.abs(x) !== w) continue;     // petal tips
        const edge = Math.abs(x) >= w - (y > R ? 1 : 0), seam = (x + w) % 2 === 1 && y > 1;
        let c = edge ? pc(0.15) : pc(0.75 - y * 0.08);
        if (seam) c = shade(c, 0.82);
        if (y === 0 || (y === 1 && !seam)) c = hs(P2, 0, 0, 0.06);
        pxc(img, cx + x, cy - R + y, c);
      }
      pxc(img, cx, cy - R + 1, hs(P, 0, 0, -0.2)); pxc(img, cx + 1, cy - R + 2, hs(C, 0, 0, 0));
      break;
    }
    case 'bell': {
      const n = Math.min(3, d.heads + 1);
      for (let b = 0; b < n; b++) {
        const bx = cx - 2 + b * 3 + (b % 2), by = cy + b * 2;
        pxc(img, bx, by - 1, hsl(...d.stemCol));
        for (let y = 0; y < 3; y++) for (let x = -1; x <= 1; x++) pxc(img, bx + x, by + y, pc(y / 3));
        pxc(img, bx - 2 + 1, by + 3, pc(1)); pxc(img, bx + 1, by + 3, pc(1)); pxc(img, bx, by + 3, hsl(...C));
      }
      break;
    }
    case 'puff': {   // allium-like: florets with lit upper-left, shaded lower-right
      for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
        if (x * x + y * y > R * R + 1) continue;
        const lit = -(x + y) / (2 * R), flo = (x * 3 + y * 5 + 40) % 4 === 0;
        pxc(img, cx + x, cy + y, flo ? hs(P2, 0, 0, 0.12 + lit * 0.1) : hs(P, 0, 0, lit * 0.16 - 0.03 + (r() - 0.5) * 0.04));
      }
      break;
    }
    case 'spike': {
      for (let y = 0; y < 7; y++) { const w = y < 1 ? 0 : y < 3 ? 1 : 1 + (y % 2); for (let x = -w; x <= w; x++) pxc(img, cx + x, cy + y - 1, pc(1 - y / 7)); }
      break;
    }
    case 'umbel': {
      for (let x = -R - 1; x <= R + 1; x++) { const h = Math.abs(x) <= R - 1 ? 2 : 1; for (let y = 0; y < h; y++) pxc(img, cx + x, cy - y, (x + y) % 2 ? pc(0.2) : pc(0.9)); }
      for (let x = -R; x <= R; x += 2) pxc(img, cx + x, cy + 1, hsl(...d.stemCol));
      break;
    }
    case 'orchid': {
      for (let y = -2; y <= 1; y++) for (let x = 1; x <= 3; x++) { pxc(img, cx - x, cy + y, pc(x / 3)); pxc(img, cx + x, cy + y, pc(x / 3)); }
      for (let y = -4; y <= -1; y++) pxc(img, cx, cy + y, pc(0.8));
      for (let y = 0; y <= 2; y++) for (let x = -1; x <= 1; x++) pxc(img, cx + x, cy + y, hsl(...C));
      pxc(img, cx, cy + 1, hs(C, 0, 0, -0.25));
      break;
    }
    case 'trumpet': {
      for (let y = 0; y < 5; y++) { const w = y >> 1; for (let x = -w; x <= w; x++) pxc(img, cx + x, cy - y, Math.abs(x) === w ? pc(0.1 + y * 0.2) : y > 2 ? hs(C, 0, 0, -0.1) : pc(0.5)); }
      pxc(img, cx - 3, cy - 5, pc(1)); pxc(img, cx + 3, cy - 5, pc(1)); for (let x = -2; x <= 2; x++) pxc(img, cx + x, cy - 5, pc(0.9));
      break;
    }
    default: { // tiny plus flower
      pxc(img, cx, cy, hsl(...C)); pxc(img, cx - 1, cy, pc(0.3)); pxc(img, cx + 1, cy, pc(0.3)); pxc(img, cx, cy - 1, pc(0.6)); pxc(img, cx, cy + 1, pc(0.1));
    }
  }
}
function flowerPainter(d) {
  return (img, r) => {
    clear(img);
    const heads = d.form === 'bell' ? 1 : d.heads;
    for (let h = heads - 1; h >= 0; h--) {
      const off = heads === 1 ? 0 : (h - (heads - 1) / 2) * (d.form === 'cluster' ? 5 : 6);
      const x = 7 + Math.round(off), top = 15 - d.stem - (h === 0 ? 0 : 1 + ((r() * 3) | 0)) - (d.form === 'spike' ? 3 : 0);
      const hx = stem(img, r, x, 15, Math.max(4, top), d.stemCol);
      head(img, r, d, hx, Math.max(4, top), h === 0 ? d.size : d.size * 0.8);
    }
    outline(img, 0.78);
  };
}
// tall flowers: bottom tile = leafy stem, top tile = stem + bloom
const TALL = [
  { name: 'foxspire', form: 'spire', petal: [318, 0.7, 0.62], centre: [330, 0.5, 0.95] },
  { name: 'sun_crown', form: 'disc', petal: [46, 0.98, 0.56], centre: [25, 0.6, 0.22] },
  { name: 'tiger_lily', form: 'lily', petal: [20, 0.95, 0.56], centre: [10, 0.8, 0.3] },
  { name: 'hollycup', form: 'stack', petal: [352, 0.7, 0.72], centre: [55, 0.9, 0.6] },
  { name: 'plumegrass', form: 'plume', petal: [40, 0.35, 0.85], centre: [35, 0.4, 0.7] },
  { name: 'torch_lily', form: 'torch', petal: [10, 0.95, 0.5], centre: [48, 1, 0.6] },
  { name: 'giant_globe', form: 'globe', petal: [282, 0.62, 0.62], centre: [290, 0.4, 0.85] },
  { name: 'starlight_spire', form: 'spire', petal: [195, 1, 0.72], centre: [60, 1, 0.9], glow: true },
];
function tallPainter(t, part) {
  return (img, r) => {
    clear(img);
    const sc = t.form === 'plume' ? [55, 0.4, 0.55] : [118, 0.5, 0.34];
    const P = t.petal, pc = k => hsl(P[0] + (r() - 0.5) * 8, P[1], P[2] + k * 0.18 - 0.06 + (r() - 0.5) * 0.05);
    if (part === 'bottom') {
      for (let y = 15; y >= 0; y--) pxc(img, 7 + (y < 6 ? 1 : 0), y, hsl(sc[0], sc[1], sc[2] + (r() - 0.5) * 0.05));
      for (let k = 0; k < 4; k++) {          // big basal leaves
        const d = k % 2 ? 1 : -1, y0 = 14 - k * 3;
        for (let s = 1; s < 6 - k; s++) { pxc(img, 7 + d * s, y0 - (s >> 1), hs(sc, 0, 0.05, 0.08 - s * 0.02)); pxc(img, 7 + d * s, y0 - (s >> 1) + 1, hs(sc, 0, 0, -0.05)); }
      }
      if (t.form === 'spire' || t.form === 'stack') for (let y = 0; y < 5; y += 2) { pxc(img, 6, y, pc(0.3)); pxc(img, 9, y + 1, pc(0.2)); }
      if (t.form === 'plume') for (let k = 0; k < 6; k++) { const x = 3 + k * 2; for (let y = 15; y > 6 + (k % 3); y--) pxc(img, x + ((15 - y) >> 3) * (k % 2 ? 1 : -1), y, hsl(sc[0], sc[1], sc[2] + 0.1)); }
    } else {
      const sx = 8, base = 15;
      const top = t.form === 'disc' ? 7 : t.form === 'globe' ? 8 : 3;
      for (let y = base; y >= top; y--) pxc(img, sx, y, hsl(...sc));
      if (t.form === 'spire' || t.form === 'stack') {
        for (let y = 2; y < 15; y += t.form === 'spire' ? 2 : 3) {
          const w = y < 5 ? 1 : 2, d = (y >> 1) % 2 ? 1 : -1;
          if (t.form === 'spire') { for (let x = 0; x <= w; x++) pxc(img, sx + d * (1 + x), y, pc(x / w)); pxc(img, sx + d * (1 + w), y + 1, hsl(...t.centre)); }
          else { for (let x = -w; x <= w; x++) { pxc(img, sx + x, y, pc(Math.abs(x) / w)); pxc(img, sx + x, y + 1, pc(0.3)); } pxc(img, sx, y, hsl(...t.centre)); }
        }
        pxc(img, sx, 1, pc(1));
      } else if (t.form === 'disc') {
        for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) {
          const d = Math.sqrt(x * x + y * y);
          if (d <= 2.3) pxc(img, sx + x, 5 + y, (x + y) % 2 ? hsl(...t.centre) : hs(t.centre, 0, 0, 0.1));
          else if (d <= 5.2 && (Math.atan2(y, x) * 12 / 6.283 + 12) % 1 < 0.75) pxc(img, sx + x, 5 + y, pc(d / 5));
        }
      } else if (t.form === 'lily') {
        for (const [ox, oy] of [[-3, 5], [3, 3], [0, 1]]) {
          for (let k = 0; k < 4; k++) { pxc(img, sx + ox - k, oy + 3 - k + (k > 2), pc(k / 3)); pxc(img, sx + ox + k, oy + 3 - k + (k > 2), pc(k / 3)); pxc(img, sx + ox, oy + 3 - k, pc(0.5)); }
          pxc(img, sx + ox, oy + 4, hsl(...t.centre)); pxc(img, sx + ox - 1, oy + 2, hsl(...t.centre)); pxc(img, sx + ox + 1, oy + 2, hsl(...t.centre));
          for (let y = oy + 4; y < 10; y++) pxc(img, sx + ox - Math.sign(ox) * ((y - oy) >> 2), y, hsl(...sc));
        }
      } else if (t.form === 'plume') {
        for (let y = 0; y < 11; y++) { const w = Math.round(Math.sin((y + 1) / 12 * 3.14) * 3); for (let x = -w; x <= w; x++) if ((x + y) % 3) pxc(img, sx + x + (y < 4 ? 1 : 0), y, pc(1 - y / 14)); }
      } else if (t.form === 'torch') {
        for (let y = 0; y < 11; y++) { const w = y < 2 ? 1 : 2; for (let x = -w; x <= w; x++) pxc(img, sx + x, y, y < 4 ? hsl(...t.centre) : hsl(P[0] + y * 2, P[1], P[2] - (y - 4) * 0.02)); }
      } else if (t.form === 'globe') {
        for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 26) pxc(img, sx + x, 5 + y, (x * 3 + y * 5 + 32) % 4 ? pc(0.5 + y / 12) : hsl(...t.centre));
      }
    }
    if (t.glow && part === 'top') for (let k = 0; k < 6; k++) { const x = (r() * 16) | 0, y = (r() * 10) | 0; if (alphaAt(img, x, y)) pxc(img, x, y, [255, 255, 240, 255]); }
    outline(img, 0.8);
  };
}

// grasses, ferns, bushes, reeds, mushrooms, decorations
// grass blades: wide dark base tapering to a 1-px lit tip, gentle quadratic lean, back blades darker
function blade(img, r, col, x0, hh, lean, back, yOff = 0, total = hh) {
  for (let s = 0; s < hh; s++) {
    const t = (s + yOff) / total, x = Math.round(x0 + lean * t * t * total * 0.35), y = 15 - s;
    const l = -0.15 + t * 0.26 - (back ? 0.07 : 0), hh0 = col[0] + (t - 0.5) * 8;
    const wide = t < 0.3 && total > 5;
    pxc(img, x, y, hsl(hh0, col[1], col[2] + l + (s === hh - 1 && yOff + hh >= total ? 0.12 : 0)));
    if (wide) pxc(img, x + 1, y, hsl(hh0, col[1], col[2] + l - 0.07));
  }
}
function tuft(col, h, n = 7) {
  return (img, r) => {
    clear(img);
    const blades = n + ((r() * 3) | 0);
    for (let b = 0; b < blades; b++) {
      const x0 = 1 + ((r() * 13) | 0), hh = Math.max(3, Math.round(h * (0.45 + r() * 0.55))), lean = (r() - 0.5) * 1.1;
      blade(img, r, [col[0] + (r() - 0.5) * 10, col[1], col[2]], x0, hh, lean, b < blades / 2);
    }
  };
}
function tallGrass(col, part) {
  return (img, r) => {
    clear(img);
    const q = mulberry(seedFromString('tallgrass-blades' + col.join(',')));   // same blades for both halves
    for (let b = 0; b < 9; b++) {
      const x0 = 1 + ((q() * 13) | 0), total = 18 + ((q() * 12) | 0), lean = (q() - 0.5) * 1.2, dh = (q() - 0.5) * 10, back = b < 4;
      const c = [col[0] + dh, col[1], col[2]];
      if (part === 'bottom') blade(img, r, c, x0, 16, lean, back, 0, total);
      else if (total > 16) {   // continue the same blade above the block edge
        const xs = x0 + lean * (16 / total) ** 2 * total * 0.35;
        for (let s = 0; s < total - 16; s++) {
          const t = (s + 16) / total, x = Math.round(x0 + lean * t * t * total * 0.35), y = 15 - s;
          pxc(img, x, y, hsl(c[0] + (t - 0.5) * 8, c[1], c[2] - 0.13 + t * 0.19 - (back ? 0.07 : 0) + (s === total - 17 ? 0.07 : 0)));
        }
      }
    }
  };
}
function fern(col, glow) {
  return (img, r) => {
    clear(img);
    for (let f = 0; f < 4; f++) {
      const d = f % 2 ? 1 : -1, len = 8 + ((r() * 5) | 0), sx = 7 + (f > 1 ? d : 0);
      for (let s = 0; s < len; s++) {
        const x = sx + d * Math.round(s * (f < 2 ? 0.45 : 0.25)), y = 15 - s;
        pxc(img, x, y, hs(col, 0, 0, -0.08));
        if (s > 1 && s % 2 === 0) { const w = Math.max(1, ((len - s) >> 2) + 1); for (let k = 1; k <= w; k++) { pxc(img, x - k, y + (k >> 1), hs(col, (r() - 0.5) * 8, 0, 0.04)); pxc(img, x + k, y + (k >> 1), hs(col, 0, 0, 0.06)); } }
        if (glow && s === len - 1) pxc(img, x, y, [230, 255, 255, 255]);
      }
    }
  };
}
function bush(leaf, dot, twig) {
  return (img, r) => {
    clear(img);
    if (twig) {
      for (let b = 0; b < 6; b++) { let x = 7 + ((r() * 3) | 0) - 1; const d = b % 2 ? 1 : -1; for (let y = 15; y > 4 + ((r() * 5) | 0); y--) { pxc(img, x, y, hsl(...leaf)); if (r() < 0.35) x += d; } }
      return;
    }
    for (let y = 3; y < 16; y++) for (let x = 1; x < 15; x++) {
      const d = ((x - 7.5) / 7) ** 2 + ((y - 10) / 6.5) ** 2;
      if (d < 1 && r() > 0.12) pxc(img, x, y, hsl(leaf[0] + (r() - 0.5) * 12, leaf[1], leaf[2] + (1 - y / 16) * 0.12 + (r() - 0.5) * 0.08));
    }
    if (dot) for (let k = 0; k < 9; k++) { const x = 3 + ((r() * 10) | 0), y = 5 + ((r() * 9) | 0); pxc(img, x, y, hsl(...dot)); pxc(img, x + 1, y, hs(dot, 0, 0, -0.12)); pxc(img, x, y - 1, hs(dot, 0, 0, 0.15)); }
    outline(img, 0.75);
  };
}
function mushroom(cap, kind, glow) {
  return (img, r) => {
    clear(img);
    const stemC = [40, 0.25, 0.86];
    const groups = kind === 'ink' ? [[5, 10], [10, 8]] : [[6, 6], [11, 4]];
    groups.forEach(([cx, h], gi) => {
      const sz = gi === 0 ? 1 : 0.7;
      for (let y = 15; y > 15 - h; y--) { pxc(img, cx, y, hsl(...stemC)); if (sz === 1) pxc(img, cx + 1, y, hs(stemC, 0, 0, -0.12)); }
      const top = 15 - h, w = Math.round((kind === 'chanterelle' ? 3 : kind === 'ink' ? 2 : 4) * sz);
      for (let y = 0; y < (kind === 'ink' ? 5 : 3); y++) {
        const ww = kind === 'chanterelle' ? Math.max(1, w - 2 + y) : kind === 'ink' ? Math.min(w, 1 + y) : w - (y === 0 ? 1 : 0);
        const yy = kind === 'chanterelle' ? top + y - 2 : top - (kind === 'ink' ? 4 : 2) + y;
        for (let x = -ww; x <= ww; x++) pxc(img, cx + x + (sz === 1 ? 0.5 : 0) | 0, yy, hsl(cap[0], cap[1], cap[2] + (2 - y) * 0.06 + (r() - 0.5) * 0.04));
      }
      if (kind === 'spotted') for (let k = 0; k < 3; k++) pxc(img, cx - w + 1 + ((r() * (2 * w - 1)) | 0), top - 2 + ((r() * 2) | 0), [255, 255, 250, 255]);
      if (glow) { pxc(img, cx, top - 2, [240, 255, 255, 255]); pxc(img, cx - 1, top - 1, hs(cap, 0, 0, 0.25)); }
    });
    outline(img, 0.75);
  };
}
const solid = (base, fn) => (img, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) pxc(img, x, y, fn ? fn(x, y, r) : hsl(base[0], base[1], base[2] + (r() - 0.5) * 0.06)); };

const crossPlant = (o = {}) => Object.assign({ shape: 'cross', hardness: 0, sound: 'grass', anim: 1, replaceable: true }, o);

export function registerPlants() {
  // flowers
  for (const d of makeFlowerDNA()) {
    const t = paint('flower_' + d.name, flowerPainter(d));
    const id = floraBlock('flower_' + d.name, crossPlant({ tex: t, light: d.glow ? 7 : 0, flower: true, replaceable: false, display: title(d.name) }));
    FLOWERS.push({ id, name: d.name, dna: d, magic: d.magic, temp: d.temp, humid: d.humid, tall: false });
  }
  for (const t of TALL) {
    const b = paint('tall_' + t.name + '_bottom', tallPainter(t, 'bottom'));
    const tp = paint('tall_' + t.name + '_top', tallPainter(t, 'top'));
    const id = floraBlock('tall_' + t.name, crossPlant({ tex: b, light: t.glow ? 4 : 0, flower: true, tall: 'bottom', replaceable: false, display: title(t.name) }));
    const top = floraBlock('tall_' + t.name + '_top', crossPlant({ tex: tp, light: t.glow ? 9 : 0, flower: true, tall: 'top', drop: id, replaceable: false, display: title(t.name) }));
    BLOCKS_TALL.push([id, top]);
    const temp = warmth(t.petal[0]);
    FLOWERS.push({ id, top, name: t.name, dna: t, magic: !!t.glow, temp, humid: 0, tall: true });
  }
  // grasses: 3 heights x 4 palettes
  // (Leif: "the normal grass colors are better than that almost neon green ... they should look like the same entity"):
  // the green tufts, tall grass and ferns sit around the grass block's own #5ea83c, no brighter and less saturated
  const GP = { lush: [98, 0.44, 0.45], meadow: [84, 0.44, 0.47], dry: [45, 0.55, 0.6], frost: [168, 0.25, 0.66] };
  for (const [pn, c] of Object.entries(GP)) for (const [hn, h] of [['short', 6], ['mid', 10], ['tall', 15]]) {
    PLANTS[`tuft_${pn}_${hn}`] = floraBlock(`tuft_${pn}_${hn}`, crossPlant({ tex: paint(`tuft_${pn}_${hn}`, tuft(c, h)), drop: SEEDS(), dropChance: 0.125, display: title(pn) + ' Grass' }));
  }
  for (const [pn, c] of [['lush', GP.lush], ['golden', [42, 0.7, 0.58]]]) {
    const b = floraBlock(`tallgrass_${pn}`, crossPlant({ tex: paint(`tallgrass_${pn}_bottom`, tallGrass(c, 'bottom')), tall: 'bottom', drop: SEEDS(), dropChance: 0.125 }));
    const t = floraBlock(`tallgrass_${pn}_top`, crossPlant({ tex: paint(`tallgrass_${pn}_top`, tallGrass(c, 'top')), tall: 'top', drop: SEEDS(), dropChance: 0.125 }));
    PLANTS[`tallgrass_${pn}`] = b; PLANTS[`tallgrass_${pn}_top`] = t; BLOCKS_TALL.push([b, t]);
  }
  PLANTS.fern = floraBlock('fern', crossPlant({ tex: paint('fern', fern([108, 0.43, 0.39])), drop: 0, shears: true }));
  PLANTS.bracken = floraBlock('bracken', crossPlant({ tex: paint('bracken', fern([22, 0.55, 0.42])), drop: 0, shears: true }));
  PLANTS.glowfern = floraBlock('glowfern', crossPlant({ tex: paint('glowfern', fern([188, 0.85, 0.55], true)), light: 5 }));
  PLANTS.berry_bush = floraBlock('berry_bush', crossPlant({ tex: paint('berry_bush', bush([115, 0.5, 0.33], [350, 0.85, 0.5])), replaceable: false }));
  PLANTS.dry_shrub = floraBlock('dry_shrub', crossPlant({ tex: paint('dry_shrub', bush([28, 0.4, 0.38], null, true)), drop: STICK(), dropN: [0, 2], shears: true }));
  PLANTS.blossom_shrub = floraBlock('blossom_shrub', crossPlant({ tex: paint('blossom_shrub', bush([100, 0.5, 0.36], [50, 0.3, 0.96])), replaceable: false }));
  PLANTS.rush = floraBlock('rush', crossPlant({ tex: paint('rush', tuft([95, 0.5, 0.42], 16, 5)) }));
  PLANTS.cattail = floraBlock('cattail', crossPlant({ tex: paint('cattail_bottom', tuft([100, 0.5, 0.4], 16, 4)), tall: 'bottom' }));
  PLANTS.cattail_top = floraBlock('cattail_top', crossPlant({ tex: paint('cattail_top', (img, r) => {
    clear(img); for (const x of [4, 8, 11]) { for (let y = 15; y > 2; y--) pxc(img, x, y, hsl(100, 0.45, 0.4)); for (let y = 4; y < 10; y++) { pxc(img, x, y, hsl(25, 0.55, 0.28 + (r() - 0.5) * 0.04)); pxc(img, x + 1, y, hsl(25, 0.5, 0.22)); } }
  }), tall: 'top', drop: PLANTS.cattail }));
  BLOCKS_TALL.push([PLANTS.cattail, PLANTS.cattail_top]);
  // small mushrooms (glowing ones use anim 6 = emissive pulse)
  PLANTS.spotted_toadstool = floraBlock('spotted_toadstool', crossPlant({ tex: paint('spotted_toadstool', mushroom([358, 0.82, 0.48], 'spotted')), anim: 0 }));
  PLANTS.tan_cap = floraBlock('tan_cap', crossPlant({ tex: paint('tan_cap', mushroom([28, 0.45, 0.48], 'cap')), anim: 0 }));
  PLANTS.ink_cap = floraBlock('ink_cap', crossPlant({ tex: paint('ink_cap', mushroom([240, 0.08, 0.6], 'ink')), anim: 0 }));
  PLANTS.chanterelle = floraBlock('chanterelle', crossPlant({ tex: paint('chanterelle', mushroom([38, 0.95, 0.55], 'chanterelle')), anim: 0 }));
  PLANTS.glowshroom = floraBlock('glowshroom', crossPlant({ tex: paint('glowshroom', mushroom([185, 0.95, 0.58], 'cap', true)), anim: 6, light: 9 }));
  PLANTS.violet_glowcap = floraBlock('violet_glowcap', crossPlant({ tex: paint('violet_glowcap', mushroom([285, 0.9, 0.62], 'spotted', true)), anim: 6, light: 7 }));
  // giant mushroom blocks
  const gills = paint('mushroom_gills', solid(null, (x, y, r) => hsl(35, 0.3, (x % 2 ? 0.7 : 0.6) + (r() - 0.5) * 0.04)));
  const capTex = (n, c, spots) => paint(n, solid(null, (x, y, r) => {
    const s = spots && ((x * 7 + y * 13) % 23 < 2 || (x * 11 + y * 5) % 29 < 2);
    return s ? hsl(50, 0.3, 0.95) : hsl(c[0] + (r() - 0.5) * 6, c[1], c[2] + (r() - 0.5) * 0.08);
  }));
  PLANTS.cap_red = floraBlock('cap_red', { tex: { top: capTex('cap_red', [358, 0.78, 0.46], true), side: 'cap_red', bottom: gills }, hardness: 0.3, sound: 'wool', drop: PLANTS.spotted_toadstool, dropN: [0, 2] });
  PLANTS.cap_tan = floraBlock('cap_tan', { tex: { top: capTex('cap_tan', [30, 0.45, 0.5], false), side: 'cap_tan', bottom: gills }, hardness: 0.3, sound: 'wool', drop: PLANTS.tan_cap, dropN: [0, 2] });
  PLANTS.cap_glow = floraBlock('cap_glow', { tex: { top: capTex('cap_glow', [190, 0.95, 0.6], true), side: 'cap_glow', bottom: gills }, hardness: 0.3, sound: 'wool', light: 11, anim: 6, drop: PLANTS.glowshroom, dropN: [0, 2] });
  PLANTS.mushroom_stem = floraBlock('mushroom_stem', { tex: paint('mushroom_stem', solid(null, (x, y, r) => hsl(40, 0.22, 0.84 - (x % 3 === 0 ? 0.08 : 0) + (r() - 0.5) * 0.05))), hardness: 0.4, sound: 'wool', drop: 0 });
  // dry + cold + magic ground flora
  PLANTS.dead_bush = floraBlock('dead_bush', crossPlant({ tex: paint('dead_bush', bush([30, 0.45, 0.32], null, true)), drop: STICK(), dropN: [0, 2], shears: true }));
  PLANTS.desert_sage = floraBlock('desert_sage', crossPlant({ tex: paint('desert_sage', bush([140, 0.15, 0.6], [270, 0.5, 0.7])) }));
  PLANTS.prickly_pear = floraBlock('prickly_pear', crossPlant({ tex: paint('prickly_pear', (img, r) => {
    clear(img);
    for (const [cx, cy, w, h] of [[7, 11, 3, 4], [4, 6, 2, 3], [11, 6, 2, 3]]) for (let y = -h; y <= h; y++) for (let x = -w; x <= w; x++) if ((x / w) ** 2 + (y / h) ** 2 <= 1) pxc(img, cx + x, cy + y, (x + y * 3 + 9) % 5 === 0 ? hsl(60, 0.4, 0.85) : hsl(110, 0.45, 0.4 + y * -0.02));
    for (const [x, y] of [[4, 2], [11, 2], [7, 6]]) { pxc(img, x, y, hsl(335, 0.8, 0.55)); pxc(img, x + 1, y, hsl(335, 0.8, 0.45)); }
    outline(img, 0.75);
  }), anim: 0, damage: 1, replaceable: false }));
  const carpet = (n, tex, o = {}) => floraBlock(n, Object.assign({ tex, shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, hardness: 0.1, sound: 'grass', replaceable: true }, o));
  PLANTS.frost_lichen = carpet('frost_lichen', paint('frost_lichen', (img, r) => { clear(img); for (let k = 0; k < 120; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxc(img, x, y, hsl(170 + r() * 30, 0.25, 0.75 + r() * 0.15)); } }), { drop: 0, shears: true });
  PLANTS.crystal_sprout = floraBlock('crystal_sprout', crossPlant({ tex: paint('crystal_sprout', (img, r) => {
    clear(img);
    for (const [cx, h, hue] of [[4, 7, 290], [8, 12, 200], [12, 8, 320]]) for (let y = 0; y < h; y++) { const w = y > h - 3 ? 0 : 1; for (let x = -w; x <= w; x++) pxc(img, cx + x, 15 - y, hsl(hue, 0.8, 0.6 + x * 0.12 + y * 0.02)); }
    pxc(img, 8, 4, [255, 255, 255, 255]); outline(img, 0.7);
  }), anim: 6, light: 6, sound: 'glass', replaceable: false }));
  PLANTS.glow_moss = carpet('glow_moss', paint('glow_moss', (img, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) pxc(img, x, y, r() < 0.08 ? hsl(170, 1, 0.8) : hsl(150 + r() * 20, 0.7, 0.32 + r() * 0.12)); }), { light: 5 });
  // tree decorations
  PLANTS.moss_carpet = carpet('moss_carpet', paint('moss_carpet', (img, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) pxc(img, x, y, hsl(95 + r() * 20, 0.55, 0.3 + r() * 0.14)); }));
  PLANTS.hanging_vine = floraBlock('hanging_vine', crossPlant({ tex: paint('hanging_vine', vine([104, 0.4, 0.27], null)), climb: true, drop: 0, shears: true }));
  PLANTS.glow_vine = floraBlock('glow_vine', crossPlant({ tex: paint('glow_vine', vine([156, 0.45, 0.25], [180, 1, 0.7])), climb: true, light: 6 }));
  PLANTS.glow_fruit = floraBlock('glow_fruit', { tex: paint('glow_fruit', (img, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); pxc(img, x, y, hsl(42 - d * 3, 1, 0.82 - d * 0.04 + (r() - 0.5) * 0.04)); }
  }), shape: 'boxes', boxes: [[5, 4, 5, 11, 11, 11], [7, 11, 7, 9, 16, 9]], solid: false, light: 13, anim: 6, hardness: 0, sound: 'grass' });
  PLANTS.shelf_fungus = floraBlock('shelf_fungus', { tex: paint('shelf_fungus', solid(null, (x, y, r) => hsl(30 + (y % 4) * 4, 0.55, 0.5 + ((y + x) % 3) * 0.05 + (r() - 0.5) * 0.04))), shape: 'boxes', boxes: [[1, 6, 1, 15, 8, 15]], solid: true, hardness: 0.3, sound: 'wool' });
  PLANTS.lily_pad = carpet('lily_pad', paint('lily_pad', (img, r) => {
    clear(img); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5), a = Math.atan2(y - 7.5, x - 7.5); if (d < 7.2 && !(a > 0.1 && a < 0.6)) pxc(img, x, y, hsl(110, 0.55, 0.32 + (d < 2 ? 0.05 : 0) + (r() - 0.5) * 0.05)); }
    pxc(img, 5, 5, hsl(330, 0.6, 0.85)); pxc(img, 6, 5, hsl(330, 0.6, 0.75)); pxc(img, 5, 6, hsl(330, 0.6, 0.75));
  }), { solid: true });
}
export const BLOCKS_TALL = [];   // [bottomId, topId] pairs (two-block plants)
function vine(col, glow) {
  const ramp = [hsl(38, 0.34, 0.2), hs(col, 6, 0, -0.08), hs(col, 0, 0, 0), hs(col, -8, 0, 0.1)];
  return (img, r) => { clear(img); vineStrands(img, r, ramp, glow && hsl(...glow)); };
}
const title = n => n.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
