// Rugged masonry: procedural 16x16 painters for cobble, bricks, stone bricks, roof slates and dressed blocks that look
// old, dark and damaged (Leif 2026-11-29: "cobblestone and brick textures must look a lot more rugged, be procedurally
// generated with so many more variations, and look darker and more damaged; basically all textures").
//
// One engine, three steps per tile:
//   1. layout  -> a mask: every pixel is a stone (its id), mortar (-1) or a cavity (-2, a chip / spall / missing piece).
//      Brick courses sit at fixed rows per material and the brick that crosses the tile edge keeps its joints and tone
//      per material, so neighbouring blocks (each a different variant) still line up; inside the tile every variant
//      moves, merges and splits joints. Cobble is a wrapping Voronoi with uneven gaps.
//   2. erosion -> broken corners, nibbled edges, spalls and (rarely) a missing brick, all cut into the mask, so the
//      lighting below gives them a lit far wall and a cast shadow for free.
//   3. shading -> per stone a base tone (and sometimes a warm / cool / green-tinged ramp), broad quantised blotches,
//      a top-left rim light and a bottom-right shade read from the mask, then weathering: cracks with a lit lip, pits,
//      lichen clusters, moss draping from the joints, salt bloom (efflorescence) under the joints, soot streaks and
//      grime pooling. Light always from the top-left; deep saturated ramps (cool shadows, warm lights), never grey mush.
// The variant index k (0..7) picks the damage profile; the last two variants of a block are the rare battered ones.
import { mulberry, seedFromString } from './noise.js';
import { wasmRuggedMasonry, wasmRuggedAge } from './core/texwasm.js';

const at = (x, y) => ((y & 15) << 4) | (x & 15);
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
export const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255];
const shade = (c, f) => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f), 255];
const COOL = [22, 20, 52], WARM = [255, 224, 168];
// hue-shifted ramp, dark -> light: shadows sink toward blue-violet, lights toward warm gold
export function ramp(base, n = 7, lo = 0.3, hi = 1.3, coolK = 0.5, warmK = 0.3) {
  if (typeof base === 'string') base = hex(base);
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1); let c = shade(base, lo + (hi - lo) * t);
    if (t < 0.5) c = mix(c, COOL, (0.5 - t) * coolK); else c = mix(c, WARM, (t - 0.5) * warmK);
    out.push(c.map(Math.round));
  }
  return out;
}
const pick = (rp, t) => rp[Math.max(0, Math.min(rp.length - 1, Math.floor(t * rp.length)))];

// wrapping value noise / fbm (0..1)
function vnoise(r, g) {
  const v = new Float32Array(g * g); for (let i = 0; i < v.length; i++) v[i] = r();
  const o = new Float32Array(256), sm = t => t * t * (3 - 2 * t);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const fx = x * g / 16, fy = y * g / 16, ix = fx | 0, iy = fy | 0, tx = sm(fx - ix), ty = sm(fy - iy);
    const G = (a, b) => v[(b % g) * g + (a % g)];
    o[y * 16 + x] = (G(ix, iy) * (1 - tx) + G(ix + 1, iy) * tx) * (1 - ty) + (G(ix, iy + 1) * (1 - tx) + G(ix + 1, iy + 1) * tx) * ty;
  }
  return o;
}
function fbm(r, specs) {
  const o = new Float32Array(256); let tw = 0;
  for (const [g, w] of specs) { const n = vnoise(r, g); for (let i = 0; i < 256; i++) o[i] += n[i] * w; tw += w; }
  let mn = 9, mx = -9; for (let i = 0; i < 256; i++) { o[i] /= tw; mn = Math.min(mn, o[i]); mx = Math.max(mx, o[i]); }
  for (let i = 0; i < 256; i++) o[i] = (o[i] - mn) / (mx - mn || 1);
  return o;
}

// ---------------- layouts ----------------
// returns { id: Int16Array(256) (>=0 stone, -1 mortar), stones: [{ x0, y0, w, h, edge }] }
function brickLayout(r, mr, L) {
  const id = new Int16Array(256).fill(-1), stones = [];
  const bw = L.bw ?? 8, courses = L.courses ?? Array(16 / (L.bh ?? 4)).fill(L.bh ?? 4), jit = L.jit ?? 1;
  let y0 = 0;
  courses.forEach((h, c) => {
    // material-fixed: the bond phase of this course (running bond + a little per-material drift)
    const phase = ((c % 2) * (bw >> 1) + (L.drift ? ((mr() * 3) | 0) - 1 : 0) + 16) % 16;
    let joints = [];
    for (let x = phase; x < phase + 16; x += bw) joints.push((x + bw - 1) % 16);   // joint columns
    joints = [...new Set(joints)].sort((a, b) => a - b);
    // the edge brick (its run wraps 15 -> 0) keeps its joints; every other joint wanders per variant
    const fixed = new Set(); if (!joints.includes(15)) { fixed.add(joints[0]); fixed.add(joints[joints.length - 1]); }
    else fixed.add(15);
    const moved = joints.map(j => fixed.has(j) ? j : j + (((r() * (2 * jit + 1)) | 0) - jit));
    // splits / merges per variant: a long brick may break in two, two short ones may be one
    if (L.split !== 0 && r() < (L.split ?? 0.35) && bw >= 6) {
      const k = (r() * moved.length) | 0; if (!joints.includes(15) && k === moved.length - 1) { /* never split the edge brick */ } else {
      const a = moved[k], b = moved[(k + 1) % moved.length] + (k + 1 === moved.length ? 16 : 0);
      if (b - a >= 7) moved.push((a + 2 + ((r() * (b - a - 4)) | 0)) % 16); }
    }
    let js = [...new Set(moved.map(j => (j + 16) % 16))].sort((a, b) => a - b);
    if (L.merge && js.length > 2 && r() < L.merge) { const k = (r() * js.length) | 0; if (!fixed.has(js[k])) js.splice(k, 1); }
    // runs between joints
    for (let k = 0; k < js.length; k++) {
      const a = js[k] + 1, b = (k + 1 < js.length ? js[k + 1] : js[0] + 16);   // run a .. b-1 (unwrapped)
      if (b - a < 1) continue;
      const edge = b > 16 && a < 16 + 16 && (a <= 15 && b - 1 >= 16);
      const sid = stones.length; stones.push({ x0: a, y0, w: b - a, h: h - 1, edge, c });
      for (let x = a; x < b; x++) for (let y = y0; y < y0 + h - 1; y++) id[at(x, y)] = sid;
    }
    if (!js.length) { const sid = stones.length; stones.push({ x0: 0, y0, w: 16, h: h - 1, edge: true, c }); for (let x = 0; x < 16; x++) for (let y = y0; y < y0 + h - 1; y++) id[at(x, y)] = sid; }
    y0 += h;
  });
  return { id, stones };
}
// irregular cobble / rubble: wrapping Voronoi, uneven gap per stone pair, flattened tops
function cobbleLayout(r, L) {
  const n = (L.n?.[0] ?? 7) + ((r() * ((L.n?.[1] ?? 10) - (L.n?.[0] ?? 7) + 1)) | 0), minD = L.minD ?? 3.6, pts = [];
  const td = (ax, ay, bx, by) => { let dx = Math.abs(ax - bx), dy = Math.abs(ay - by); dx = Math.min(dx, 16 - dx); dy = Math.min(dy, 16 - dy); return Math.hypot(dx, dy); };
  for (let t = 0; pts.length < n && t < 500; t++) { const p = [r() * 16, r() * 16, 0.75 + r() * 0.6, r() * 3.14]; if (pts.every(q => td(p[0], p[1], q[0], q[1]) >= minD)) pts.push(p); }
  const id = new Int16Array(256).fill(-1), stones = pts.map(p => ({ cx: p[0], cy: p[1], edge: false }));
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let a = 99, b = 99, k = 0;
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j]; let dx = Math.abs(x + 0.5 - p[0]), dy = Math.abs(y + 0.5 - p[1]); dx = Math.min(dx, 16 - dx); dy = Math.min(dy, 16 - dy);
      // a touch of Chebyshev makes the stones blockier (hand-split, not pebbles), rotated per stone
      const c = Math.cos(p[3]), s = Math.sin(p[3]), u = Math.abs(dx * c + dy * s), v = Math.abs(-dx * s + dy * c);
      const d = (Math.hypot(dx, dy) * 0.55 + Math.max(u, v) * 0.45) / p[2];
      if (d < a) { b = a; a = d; k = j; } else if (d < b) b = d;
    }
    const gap = (L.gap ?? 0.55) + ((x * 13 + y * 7 + k * 5) % 7 === 0 ? 0.35 : 0);
    if (b - a >= gap) id[at(x, y)] = k;
  }
  return { id, stones };
}
// one dressed block per face (ashlar / polished / chiseled): margin joints only, so neighbours read as a wall
function slabLayout(r, L) {
  const id = new Int16Array(256).fill(-1), stones = [{ x0: 0, y0: 0, w: 15, h: 15, edge: false }];
  for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) id[at(x, y)] = 0;
  return { id, stones };
}

// ---------------- the painter ----------------
const DMG = [0.35, 0.5, 0.25, 0.6, 0.45, 0.7, 0.9, 1.0];
// spec: { key, pal: ramp (dark -> light, 7), alts: [ramps], altP, mortar: [shadow, mid, lit], cavity: [deep, mid, lit],
//   layout: { type: 'brick'|'cobble'|'slab'|'shingle', ... }, tones: [..], rough, moss, mossPal, crack, chip, spall, soot,
//   grime, salt, lichen, missing, glow: { cols, n, where }, dmg }
export function masonry(spec) {
  const pal = spec.pal, alts = spec.alts || [], mort = spec.mortar, cav = spec.cavity || [shade(mort[0], 0.55), shade(mort[0], 0.85), mort[1]];
  const TONES = spec.tones || [0.34, 0.44, 0.52, 0.6, 0.68];
  const mossPal = spec.mossPal || MOSS;
  const mrSeed = seedFromString(spec.key || 'masonry') >>> 0;
  return (img, r, k = 0) => {
    const wr = wasmRuggedMasonry(img, r, mrSeed, k, spec, pal, alts, mort, cav, TONES, mossPal);
    if (wr) {
      if (spec.after) {
        const get = (x, y) => { const o = at(x, y) * 4; return [img[o], img[o + 1], img[o + 2], 255]; };
        const put = (x, y, c) => { const o = at(x, y) * 4; img[o] = clamp(c[0]); img[o + 1] = clamp(c[1]); img[o + 2] = clamp(c[2]); img[o + 3] = 255; };
        spec.after(img, r, k, { id: wr.id, stones: [], put, get });
      }
      return;
    }
    const mr = mulberry(seedFromString(spec.key || 'masonry'));
    const dmg = Math.min(1.2, (spec.dmg ?? 1) * DMG[k & 7] + (spec.dmgAdd ?? 0));
    const L = spec.layout || { type: 'brick' };
    const lay = L.type === 'cobble' ? cobbleLayout(r, L) : L.type === 'slab' ? slabLayout(r, L) : brickLayout(r, mr, L.type === 'shingle' ? { bw: 4, bh: 4, jit: 1, split: 0, ...L } : L);
    const id = lay.id, st = lay.stones;
    // per stone: tone and ramp; the edge brick takes the material's own (so it matches across variants)
    for (const s of st) {
      const rr = s.edge ? mr : r;
      s.t = TONES[(rr() * TONES.length) | 0] + (rr() - 0.5) * 0.04;
      s.rp = alts.length && rr() < (spec.altP ?? 0.3) ? alts[(rr() * alts.length) | 0] : pal;
      s.tilt = (rr() - 0.5) * 0.12;
    }
    // ---- erosion (mask) ----
    const cut = (x, y, v = -2) => { const i = at(x, y); if (id[i] >= 0) id[i] = v; };
    const solid = (x, y) => id[at(x, y)] >= 0;
    // roof shingles: every slate hangs with rounded lower corners over the course below
    if (L.type === 'shingle') for (const s of st) if (s.w >= 3) { const y1 = s.y0 + s.h - 1; cut(s.x0, y1, -1); cut(s.x0 + s.w - 1, y1, -1); }
    if (L.type !== 'cobble') {
      const pc = Math.min(0.55, (spec.chip ?? 1) * (0.15 + 0.35 * dmg));
      for (const s of st) {
        if (s.w < 3 || s.h < 2) continue;
        const x1 = s.x0 + s.w - 1, y1 = s.y0 + s.h - 1;
        for (const [cx, cy, sx, sy] of [[s.x0, s.y0, 1, 1], [x1, s.y0, -1, 1], [s.x0, y1, 1, -1], [x1, y1, -1, -1]]) {
          if (r() > pc) continue;
          cut(cx, cy, -1);   // the corner itself sinks to mortar level
          const big = r() < 0.35 * dmg; if (big) { cut(cx + sx, cy); cut(cx, cy + sy); if (r() < 0.5) cut(cx + sx * 2, cy); }
        }
        // nibbled edges: short runs of broken arris along the top or bottom edge
        if (r() < 0.5 * dmg * (spec.chip ?? 1)) {
          const top = r() < 0.5, yy = top ? s.y0 : y1, x = s.x0 + 1 + ((r() * Math.max(1, s.w - 2)) | 0), len = 1 + ((r() * 3 * dmg) | 0);
          for (let q = 0; q < len; q++) cut(x + q, yy, -1);
        }
      }
    } else {
      // cobble: a few stones lose a chunk at a corner; gaps grow where the ground has washed out
      for (let q = 0, n = (dmg * 4) | 0; q < n; q++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; if (!solid(x, y)) continue; let nb = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!solid(x + dx, y + dy)) nb++; if (nb >= 1) cut(x, y, -1); }
    }
    // spalls: a flake of face gone (a cavity with a lit far wall)
    for (let q = 0, n = Math.round((spec.spall ?? 1) * dmg * 2.2 * (0.6 + r() * 0.8)); q < n; q++) {
      const x = (r() * 16) | 0, y = (r() * 16) | 0; if (!solid(x, y) || !solid(x + 1, y) || !solid(x, y + 1)) continue;
      cut(x, y); cut(x + 1, y); if (r() < 0.6) cut(x + 2, y); if (r() < 0.5) cut(x, y + 1); if (r() < 0.3) cut(x + 1, y + 1);
    }
    // a missing brick (the rare battered variants)
    if ((spec.missing ?? 1) > 0 && dmg >= 0.9 && L.type === 'brick' && r() < 0.6 * (spec.missing ?? 1)) {
      const cand = st.filter(s => !s.edge && s.w >= 3 && s.w <= 9);
      if (cand.length) { const s = cand[(r() * cand.length) | 0]; for (let x = s.x0; x < s.x0 + s.w; x++) for (let y = s.y0; y < s.y0 + s.h; y++) if (r() < 0.92 || y === s.y0 + s.h - 1) id[at(x, y)] = -2; s.gone = true; }
    }
    // ---- shading ----
    const N = fbm(r, [[4, 0.6], [8, 0.4]]), G = fbm(r, [[2, 0.6], [4, 0.4]]);
    const rough = spec.rough ?? 0.16;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = at(x, y), v = id[i], o = i * 4;
      let c;
      if (v >= 0) {
        const s = st[v];
        const blot = N[i] > 0.66 ? 1 : N[i] < 0.33 ? -1 : 0;          // three broad zones, never per-pixel noise
        let t = s.t + blot * rough * 0.5 + s.tilt * (L.type === 'cobble' ? 0 : 1);
        if (L.type === 'cobble') { let dx = x + 0.5 - s.cx; dx -= Math.round(dx / 16) * 16; let dy = y + 0.5 - s.cy; dy -= Math.round(dy / 16) * 16; t += -(dx + dy) * 0.022; }
        const up = solid(x, y - 1), lf = solid(x - 1, y), dn = solid(x, y + 1), rt = solid(x + 1, y);
        const rim = spec.rim ?? 1;
        if (L.type === 'shingle' && y === s.y0) t -= 0.2;   // overlap shadow: the course above hangs over this slate's head
        if (!up && !lf) t += 0.26 * rim; else if (!up || !lf) t += 0.17 * rim;
        if (!dn || !rt) t -= ((!dn && !rt) ? 0.24 : 0.15) * rim;
        else if (!solid(x + 1, y + 1)) t -= 0.08;
        c = pick(s.rp, t);
      } else {
        // recesses: shadow under / right of a stone, a lit far wall where the stone is below
        const deep = v === -2, P = deep ? cav : mort;
        const sUp = solid(x, y - 1) || solid(x - 1, y) || solid(x - 1, y - 1);
        const sDn = solid(x, y + 1) || solid(x + 1, y);
        c = sUp ? P[0] : sDn ? P[2] : P[1];
        if (!deep && !sUp && ((x * 7 + y * 3) % 5 === 0)) c = mix(c, P[0], 0.5);
      }
      img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; img[o + 3] = 255;
    }
    const get = (x, y) => { const o = at(x, y) * 4; return [img[o], img[o + 1], img[o + 2], 255]; };
    const put = (x, y, c) => { const o = at(x, y) * 4; img[o] = clamp(c[0]); img[o + 1] = clamp(c[1]); img[o + 2] = clamp(c[2]); img[o + 3] = 255; };
    const isStone = (x, y) => id[at(x, y)] >= 0;
    // ---- weathering ----
    // cracks: a dark walk with a lit lower-right lip; they cross joints now and then
    for (let q = 0, n = Math.round((spec.crack ?? 1) * dmg * (1.2 + r() * 1.6)); q < n; q++) {
      let x = (r() * 16) | 0, y = (r() * 16) | 0; if (!isStone(x, y)) continue;
      const len = 4 + ((r() * 7 * Math.min(1, dmg + 0.3)) | 0), dx = r() < 0.5 ? 1 : -1, s = st[id[at(x, y)]];
      const dark = shade(s.rp[0], 0.7);
      for (let w = 0; w < len; w++) {
        if (isStone(x, y)) {
          put(x, y, dark);
          if (isStone(x + 1, y + 1)) put(x + 1, y + 1, mix(get(x + 1, y + 1), s.rp[s.rp.length - 2], 0.45));
        } else if (r() < 0.6) break;
        if (r() < 0.45) x += dx; else y += 1;
        if (r() < 0.12) x -= dx;
      }
    }
    // pits: tiny dark holes with a lit lower-right rim (2 px clusters)
    for (let q = 0, n = Math.round((spec.pits ?? 1) * (2 + dmg * 4)); q < n; q++) {
      const x = (r() * 16) | 0, y = (r() * 16) | 0; if (!isStone(x, y) || !isStone(x + 1, y + 1)) continue;
      const s = st[id[at(x, y)]]; put(x, y, s.rp[1]); if (r() < 0.4 && isStone(x + 1, y)) put(x + 1, y, s.rp[1]); put(x + 1, y + 1, mix(get(x + 1, y + 1), s.rp[s.rp.length - 2], 0.5));
    }
    // salt bloom (efflorescence): pale crust just below the joints
    if ((spec.salt ?? 0) > 0) {
      const S = fbm(r, [[4, 0.5], [8, 0.5]]), salt = spec.saltCol || [196, 190, 176, 255];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = at(x, y); if (S[i] < 1 - spec.salt * (0.45 + dmg * 0.3)) continue;
        const nearJoint = !isStone(x, y - 1) || !isStone(x, y - 2) || id[i] < 0;
        if (nearJoint) put(x, y, mix(get(x, y), salt, id[i] < 0 ? 0.35 : 0.28));
      }
    }
    // lichen: little crusty clusters, pale sage or rust
    for (let q = 0, n = Math.round((spec.lichen ?? 0.6) * (1 + r() * 2.5)); q < n; q++) {
      const x = (r() * 16) | 0, y = (r() * 16) | 0; if (!isStone(x, y)) continue;
      const col = LICHEN[(r() * LICHEN.length) | 0];
      const cells = [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [2, 1]].slice(0, 2 + ((r() * 4) | 0));
      for (const [dx, dy] of cells) if (isStone(x + dx, y + dy)) put(x + dx, y + dy, mix(get(x + dx, y + dy), col[(dx + dy) & 1 ? 0 : 1], 0.7));
    }
    // moss: grows out of the joints and the shaded lower rows, drapes a shadow on the stone below
    if ((spec.moss ?? 0) > 0) {
      const M = fbm(r, [[4, 0.55], [8, 0.45]]), m = new Uint8Array(256), amt = spec.moss;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = at(x, y); let v = M[i] + (id[i] < 0 ? 0.16 : 0) + (!isStone(x, y + 1) ? 0.08 : 0) + (!isStone(x, y - 1) ? 0.05 : 0);
        if (v > 1.02 - amt * 0.62) m[i] = 1;
      }
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = at(x, y); if (!m[i]) continue;
        const up = m[at(x, y - 1)], lf = m[at(x - 1, y)], dn = m[at(x, y + 1)];
        let t = 2 + (M[i] > 0.8 ? 1 : 0);
        if (!up || !lf) t++;
        if (!dn) t--;
        if (id[i] < 0) t--;
        put(x, y, mossPal[Math.max(0, Math.min(mossPal.length - 1, t))]);
        if (!dn && !m[at(x, y + 1)]) put(x, y + 1, shade(get(x, y + 1), 0.72));   // drape shadow
      }
      // a few hanging strands
      for (let q = 0, n = Math.round(amt * 3); q < n; q++) { const x = (r() * 16) | 0; let y = (r() * 16) | 0; for (let s = 0; s < 6 && !m[at(x, y)]; s++) y--; if (!m[at(x, y)]) continue; for (let s = 1, l = 1 + ((r() * 3) | 0); s <= l; s++) put(x, y + s, mossPal[Math.max(0, 2 - s)]); }
    }
    // soot and grime: dark streaks running down from joints and ledges, dirt pooling in broad low zones
    for (let q = 0, n = Math.round((spec.soot ?? 0.6) * (0.5 + dmg * 2.2) * (0.5 + r())); q < n; q++) {
      const x = (r() * 16) | 0, y0 = (r() * 16) | 0, len = 4 + ((r() * 9) | 0), w = r() < 0.35 ? 2 : 1, f0 = 0.58 + r() * 0.14;
      for (let s = 0; s < len; s++) for (let dx = 0; dx < w; dx++) {
        const f = f0 + (1 - f0) * (s / len) + (dx ? 0.1 : 0); if (f >= 0.97) continue;
        put(x + dx, y0 + s, shade(get(x + dx, y0 + s), f));
      }
    }
    const gk = (spec.grime ?? 0.6) * (0.6 + dmg * 0.5);
    if (gk > 0) for (let i = 0; i < 256; i++) {
      const g = G[i]; const f = g < 0.3 ? 1 - gk * 0.32 : g < 0.5 ? 1 - gk * 0.14 : 1;
      if (f < 1) { const o = i * 4; img[o] = clamp(img[o] * f); img[o + 1] = clamp(img[o + 1] * f); img[o + 2] = clamp(img[o + 2] * (f + (1 - f) * 0.25)); }
    }
    // glow: embers / arcane light in the joints or cracks (fire and magic accents)
    if (spec.glow) {
      const { cols, n = 4, where = 'mortar' } = spec.glow;
      for (let q = 0, t = 0; q < n && t < 80; t++) {
        const x = (r() * 16) | 0, y = (r() * 16) | 0, v = id[at(x, y)];
        if (where === 'mortar' ? v >= 0 : v < 0 && v !== -2) continue;
        put(x, y, cols[(r() * cols.length) | 0]); q++;
        if (r() < 0.4) put(x + 1, y, cols[0]);
      }
    }
    if (spec.after) spec.after(img, r, k, { id, stones: st, put, get });
  };
}
export const MOSS = [hex('#0f1f0e'), hex('#183015'), hex('#22461b'), hex('#326024'), hex('#477c2e'), hex('#5f9638')];
const LICHEN = [[hex('#5c6a38'), hex('#7c8a48')], [hex('#6a4a26'), hex('#8e6232')], [hex('#56604e'), hex('#76806a')]];

// convenience: a family (plain, mossy, cracked) from one spec
export function family(spec) {
  return {
    plain: masonry(spec),
    mossy: masonry({ ...spec, key: spec.key + ':m', moss: Math.max(0.6, (spec.moss ?? 0) + 0.6), lichen: (spec.lichen ?? 0.6) + 0.6, soot: (spec.soot ?? 0.6) * 0.6 }),
    cracked: masonry({ ...spec, key: spec.key, dmgAdd: 0.25, crack: (spec.crack ?? 1) * 2.6, spall: (spec.spall ?? 1) * 1.4, chip: (spec.chip ?? 1) * 0.9 }),
  };
}

// ---------------- generic ageing for natural / other tiles ----------------
// age(painter, o): runs the original painter, then darkens (o.dark), sinks the shadows cooler, adds cracks, pits, grime
// and optional moss. Keeps the original's identity (its clusters and palette), only older and darker.
export function age(painter, o = {}) {
  return (img, r, k = 0) => {
    painter(img, r, k);
    if (wasmRuggedAge(img, r, k, o)) { if (o.after) o.after(img, r, k); return; }
    const dark = o.dark ?? 0.82, dmg = DMG[k & 7] * (o.dmg ?? 1);
    // darken with a gentle S: shadows deeper, highlights kept (saturation preserved: scale, do not grey)
    for (let i = 0; i < 256; i++) {
      const p = i * 4; if (img[p + 3] < 8) continue;
      const Lm = (img[p] * 0.3 + img[p + 1] * 0.59 + img[p + 2] * 0.11) / 255;
      const f = dark * (0.88 + 0.24 * Lm);
      let c = [img[p] * f, img[p + 1] * f, img[p + 2] * f];
      if (Lm < 0.35) c = mix(c, COOL, (0.35 - Lm) * (o.cool ?? 0.35));
      if (o.sat) { const g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; c = c.map(v => g + (v - g) * o.sat); }
      img[p] = clamp(c[0]); img[p + 1] = clamp(c[1]); img[p + 2] = clamp(c[2]);
    }
    const get = (x, y) => { const p = at(x, y) * 4; return [img[p], img[p + 1], img[p + 2], img[p + 3]]; };
    const put = (x, y, c) => { const p = at(x, y) * 4; if (img[p + 3] < 8) return; img[p] = clamp(c[0]); img[p + 1] = clamp(c[1]); img[p + 2] = clamp(c[2]); };
    const lum = c => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    // grime: broad dark zones (quantised)
    if ((o.grime ?? 0.5) > 0) {
      const G = fbm(r, [[2, 0.6], [4, 0.4]]), gk = (o.grime ?? 0.5) * (0.5 + dmg * 0.6);
      for (let i = 0; i < 256; i++) { const f = G[i] < 0.28 ? 1 - gk * 0.3 : G[i] < 0.46 ? 1 - gk * 0.12 : 1; if (f < 1) { const p = i * 4; img[p] = clamp(img[p] * f); img[p + 1] = clamp(img[p + 1] * f); img[p + 2] = clamp(img[p + 2] * (f + (1 - f) * 0.3)); } }
    }
    // cracks with a lit lip
    for (let q = 0, n = Math.round((o.crack ?? 0.6) * dmg * (1 + r() * 2)); q < n; q++) {
      let x = (r() * 16) | 0, y = (r() * 16) | 0; const dx = r() < 0.5 ? 1 : -1, len = 3 + ((r() * 5) | 0);
      for (let s = 0; s < len; s++) { const c = get(x, y); put(x, y, shade(c, 0.42)); const l = get(x + 1, y + 1); if (lum(l) > lum(c) * 0.8) put(x + 1, y + 1, shade(l, 1.14)); if (r() < 0.5) x += dx; else y++; }
    }
    // pits
    for (let q = 0, n = Math.round((o.pits ?? 0.6) * (2 + dmg * 4)); q < n; q++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; put(x, y, shade(get(x, y), 0.55)); put(x + 1, y + 1, shade(get(x + 1, y + 1), 1.12)); }
    // moss specks
    if (o.moss) {
      const M = fbm(r, [[4, 0.6], [8, 0.4]]);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = M[at(x, y)]; if (v > 1 - o.moss * 0.4) put(x, y, MOSS[v > 1 - o.moss * 0.2 ? 4 : 2 + ((x + y) & 1)]); }
    }
    if (o.after) o.after(img, r, k);
  };
}
