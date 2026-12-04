// Thin zero-allocation JS glue for core/src/texgen.rs (Rust/WASM procedural 16x16 texture synthesis).
// Falls back cleanly to JS whenever core_bg.wasm is not loaded or ?core=js is active.
import { useWasm, rawExports } from './core.js';

let cachedX = null, cachedBuf = null, V = null;

function views() {
  if (!useWasm()) return null;
  const X = rawExports();
  if (!X || !X.tex_img_ptr) return null;
  let buf = X.memory.buffer;
  if (X !== cachedX || buf !== cachedBuf || !V) {
    const pImg = X.tex_img_ptr();
    const pField = X.tex_field_ptr();
    const pCid = X.tex_cells_id_ptr();
    const pCd1 = X.tex_cells_d1_ptr();
    const pCd2 = X.tex_cells_d2_ptr();
    const pCpts = X.tex_cells_pts_ptr();
    const pCtone = X.tex_cells_tone_ptr();
    const pRamp = X.tex_ramp_ptr();
    const pAux = X.tex_aux_ptr();
    const pPack = X.tex_pack_ptr();
    buf = X.memory.buffer;
    cachedX = X;
    cachedBuf = buf;
    V = {
      X,
      img: new Uint8Array(buf, pImg, 1024),
      field: new Float32Array(buf, pField, 256),
      cellsId: new Int16Array(buf, pCid, 256),
      cellsD1: new Float32Array(buf, pCd1, 256),
      cellsD2: new Float32Array(buf, pCd2, 256),
      cellsPts: new Float32Array(buf, pCpts, 192),
      cellsTone: new Float32Array(buf, pCtone, 64),
      ramp: new Uint8Array(buf, pRamp, 512),
      aux: new Float64Array(buf, pAux, 128),
      pack: new Uint8Array(buf, pPack, 2048),
    };
  }
  return V;
}

export function hasTexWasm() { return views() !== null; }

function writeRamp(dst, offBytes, rp) {
  let o = offBytes;
  for (let i = 0; i < rp.length; i++) {
    const c = rp[i];
    dst[o] = c[0]; dst[o + 1] = c[1]; dst[o + 2] = c[2]; dst[o + 3] = c[3] ?? 255;
    o += 4;
  }
  return o;
}

export function wasmVnoise(r, gx, gy = gx) {
  if (r.s === undefined) return null;
  const v = views(); if (!v) return null;
  r.s = v.X.tex_vnoise(r.s >>> 0, gx | 0, gy | 0) >>> 0;
  return v.field.slice();
}

export function wasmFbm(r, specs) {
  if (r.s === undefined || specs.length > 16) return null;
  const v = views(); if (!v) return null;
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    v.aux[i * 3] = sp[0];
    v.aux[i * 3 + 1] = sp.length === 2 ? sp[0] : sp[1];
    v.aux[i * 3 + 2] = sp.length === 2 ? sp[1] : sp[2];
  }
  r.s = v.X.tex_fbm(r.s >>> 0, specs.length) >>> 0;
  return v.field.slice();
}

export function wasmCells(r, n, minD = 3) {
  if (r.s === undefined || n > 64) return null;
  const v = views(); if (!v) return null;
  const cnt = v.X.tex_cells(r.s >>> 0, n | 0, minD);
  r.s = v.X.tex_rng_state() >>> 0;
  const pts = new Array(cnt), tone = new Array(cnt);
  for (let i = 0; i < cnt; i++) {
    const p = [v.cellsPts[i * 3], v.cellsPts[i * 3 + 1], v.cellsPts[i * 3 + 2]];
    pts[i] = p;
    tone[i] = v.cellsTone[i];
  }
  return { id: v.cellsId.slice(), d1: v.cellsD1.slice(), d2: v.cellsD2.slice(), pts, tone };
}

export function wasmRelief(img, H, rp, k = 1.6, c = 1, o = 0) {
  const v = views(); if (!v || rp.length > 128) return false;
  v.field.set(H);
  writeRamp(v.ramp, 0, rp);
  v.X.tex_relief(rp.length, k, c, o);
  img.set(v.img);
  return true;
}

export function wasmRock(img, r, rp, o = {}) {
  if (r.s === undefined || rp.length > 128) return false;
  const v = views(); if (!v) return false;
  writeRamp(v.ramp, 0, rp);
  r.s = v.X.tex_rock(
    r.s >>> 0, rp.length, o.aniso ? 1 : 0, o.cells ?? 6, o.cellW ?? 0.4,
    o.k ?? 2.2, o.c ?? 1.7, o.o ?? 0, o.cracks || 0
  ) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmFinish(img, edge = true, outline = true) {
  const v = views(); if (!v) return false;
  v.img.set(img);
  v.X.tex_finish(edge ? 1 : 0, outline ? 1 : 0);
  img.set(v.img);
  return true;
}

export function wasmSealAlpha(img) {
  const v = views(); if (!v) return false;
  v.img.set(img);
  v.X.tex_seal_alpha();
  img.set(v.img);
  return true;
}

export function wasmIconVibrance(img, sat = 1, con = 1) {
  const v = views(); if (!v) return false;
  v.img.set(img);
  v.X.tex_icon_vibrance(sat, con);
  img.set(v.img);
  return true;
}

export function wasmCalm(img, k = 0.45, wrap = true, step = 0.05) {
  const v = views(); if (!v) return false;
  v.img.set(img);
  v.X.tex_calm(k, wrap ? 1 : 0, step);
  img.set(v.img);
  return true;
}

export function wasmHarmonisePack(img, r, idxBytes, palHex, isPlaster, calmK) {
  if (r.s === undefined) return false;
  const v = views(); if (!v) return false;
  const nPal = palHex.length >> 3;
  if (nPal > 448) return false;
  v.pack.set(idxBytes, 0);
  for (let i = 0; i < nPal; i++) {
    const o = i * 8, po = 256 + i * 4;
    v.pack[po] = parseInt(palHex.slice(o, o + 2), 16);
    v.pack[po + 1] = parseInt(palHex.slice(o + 2, o + 4), 16);
    v.pack[po + 2] = parseInt(palHex.slice(o + 4, o + 6), 16);
    v.pack[po + 3] = parseInt(palHex.slice(o + 6, o + 8), 16);
  }
  r.s = v.X.tex_harmonise_pack(r.s >>> 0, isPlaster ? 1 : 0, calmK) >>> 0;
  img.set(v.img);
  return true;
}

const BARK_STYLE = { furrow: 0, plated: 1, scaly: 2, birch: 3, smooth: 4 };
export function wasmBarkRaw(img, r, style, base, o = {}) {
  if (r.s === undefined) return false;
  const v = views(); if (!v) return false;
  const st = BARK_STYLE[style] ?? 4;
  const a = v.aux;
  a[0] = base[0]; a[1] = base[1]; a[2] = base[2];
  a[3] = o.lo ?? 0.36; a[4] = o.hi ?? 1.22;
  a[5] = o.lichen ?? 0.5;
  a[6] = o.drift === 0 ? 0 : (o.drift ?? 1);
  a[7] = o.shed !== undefined ? o.shed : -1;
  a[8] = o.inner ? 1 : 0;
  a[9] = o.innerCol ? 1 : 0;
  if (o.innerCol) { a[10] = o.innerCol[0]; a[11] = o.innerCol[1]; a[12] = o.innerCol[2]; }
  a[13] = o.aspen ? 1 : 0;
  a[14] = o.lenticels ?? 0;
  a[15] = o.lichenCol ? 1 : 0;
  if (o.lichenCol) { a[16] = o.lichenCol[0]; a[17] = o.lichenCol[1]; a[18] = o.lichenCol[2]; }
  a[19] = o.moss ? 1 : 0;
  r.s = v.X.tex_bark_raw(r.s >>> 0, st) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmWoodPlanks(img, r, base, o = {}) {
  if (r.s === undefined) return false;
  const v = views(); if (!v) return false;
  const g = o.glow;
  r.s = v.X.tex_wood_planks(
    r.s >>> 0, base[0], base[1], base[2], o.light ?? 92,
    o.nails !== false ? 1 : 0,
    g ? 1 : 0, g ? g[0] : 0, g ? g[1] : 0, g ? g[2] : 0
  ) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmRuggedAge(img, r, k, o = {}) {
  if (r.s === undefined) return false;
  const v = views(); if (!v) return false;
  v.img.set(img);
  const a = v.aux;
  a[0] = o.dark ?? 0.82;
  a[1] = o.dmg ?? 1;
  a[2] = o.cool ?? 0.35;
  a[3] = o.sat || 0;
  a[4] = o.grime ?? 0.5;
  a[5] = o.crack ?? 0.6;
  a[6] = o.pits ?? 0.6;
  a[7] = o.moss || 0;
  r.s = v.X.tex_rugged_age(r.s >>> 0, k | 0) >>> 0;
  img.set(v.img);
  return true;
}

const LAY_TYPE = { brick: 0, cobble: 1, slab: 2, shingle: 3 };
export function wasmRuggedMasonry(img, r, mrSeed, k, spec, pal, alts, mort, cav, tones, mossPal) {
  if (r.s === undefined || alts.length > 4 || tones.length > 8) return null;
  const v = views(); if (!v) return null;
  const L0 = spec.layout || { type: 'brick' };
  const lt = LAY_TYPE[L0.type] ?? 0;
  const L = lt === 3 ? { bw: 4, bh: 4, jit: 1, split: 0, ...L0 } : L0;
  const courses = L.courses ?? Array(Math.floor(16 / (L.bh ?? 4))).fill(L.bh ?? 4);
  if (courses.length > 8) return null;

  let ro = 0;
  const palLen = pal.length;
  ro = writeRamp(v.ramp, ro, pal);
  for (let i = 0; i < alts.length; i++) ro = writeRamp(v.ramp, ro, alts[i]);
  const mortarOff = ro >> 2; ro = writeRamp(v.ramp, ro, mort);
  const cavityOff = ro >> 2; ro = writeRamp(v.ramp, ro, cav);
  const mossOff = ro >> 2; ro = writeRamp(v.ramp, ro, mossPal);
  const glowCols = spec.glow?.cols || [];
  const glowOff = ro >> 2;
  if (glowCols.length) ro = writeRamp(v.ramp, ro, glowCols);
  if (ro > 512) return null;

  const a = v.aux;
  a[0] = lt;
  a[1] = L.bw ?? 8;
  a[2] = L.jit ?? 1;
  a[3] = L.split === 0 ? 0 : (L.split ?? 0.35);
  a[4] = L.merge || 0;
  a[5] = L.drift ? 1 : 0;
  a[6] = courses.length;
  for (let i = 0; i < courses.length; i++) a[7 + i] = courses[i];
  a[15] = L.n?.[0] ?? 7;
  a[16] = L.n?.[1] ?? 10;
  a[17] = L.minD ?? 3.6;
  a[18] = L.gap ?? 0.55;
  a[19] = spec.dmg ?? 1;
  a[20] = spec.dmgAdd ?? 0;
  a[21] = palLen;
  a[22] = alts.length;
  a[23] = spec.altP ?? 0.3;
  a[24] = mortarOff;
  a[25] = cavityOff;
  a[26] = mossOff;
  a[27] = mossPal.length;
  a[28] = glowOff;
  a[29] = glowCols.length;
  a[30] = spec.glow ? (spec.glow.n ?? 4) : 0;
  a[31] = spec.glow?.where && spec.glow.where !== 'mortar' ? 1 : 0;
  a[32] = tones.length;
  for (let i = 0; i < tones.length; i++) a[33 + i] = tones[i];
  a[41] = spec.rough ?? 0.16;
  a[42] = spec.rim ?? 1;
  a[43] = spec.chip ?? 1;
  a[44] = spec.spall ?? 1;
  a[45] = spec.missing ?? 1;
  a[46] = spec.crack ?? 1;
  a[47] = spec.pits ?? 1;
  a[48] = spec.salt ?? 0;
  const sc = spec.saltCol || [196, 190, 176];
  a[49] = sc[0]; a[50] = sc[1]; a[51] = sc[2];
  a[52] = spec.lichen ?? 0.6;
  a[53] = spec.moss ?? 0;
  a[54] = spec.soot ?? 0.6;
  a[55] = spec.grime ?? 0.6;

  r.s = v.X.tex_rugged_masonry(r.s >>> 0, mrSeed >>> 0, k | 0) >>> 0;
  img.set(v.img);
  return spec.after ? { id: v.cellsId.slice() } : true;
}

const LEAF_ST = { broad: 0, maple: 1, small: 2, needle: 3, scale: 4, frond: 5, blossom: 6, glow: 7, shard: 8 };
export function wasmLeafKit(img, r, style, rp, blossom) {
  if (r.s === undefined) return false;
  const v = views(); if (!v) return false;
  const st = LEAF_ST[style] ?? 0;
  writeRamp(v.ramp, 0, rp);
  if (st === 6 && blossom) writeRamp(v.ramp, 20, blossom);
  r.s = v.X.tex_leaf_kit(r.s >>> 0, st) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmBarkPlates(img, r, base, moss) {
  if (r.s === undefined) return false;
  const v = views(); if (!v || !v.X.tex_bark_plates) return false;
  r.s = v.X.tex_bark_plates(
    r.s >>> 0, base[0], base[1], base[2],
    moss ? 1 : 0, moss ? moss[0] : 0, moss ? moss[1] : 0, moss ? moss[2] : 0
  ) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmWoodRings(img, r, ring, bark, cap = 110) {
  if (r.s === undefined) return false;
  const v = views(); if (!v || !v.X.tex_wood_rings) return false;
  r.s = v.X.tex_wood_rings(
    r.s >>> 0, ring[0], ring[1], ring[2], bark[0], bark[1], bark[2], cap
  ) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmVineStrands(img, r, ramp, glow) {
  if (r.s === undefined) return false;
  const v = views(); if (!v || !v.X.tex_vine_strands) return false;
  v.img.set(img);
  writeRamp(v.ramp, 0, ramp);
  if (glow) {
    v.ramp[16] = glow[0]; v.ramp[17] = glow[1]; v.ramp[18] = glow[2]; v.ramp[19] = glow[3] ?? 255;
  }
  r.s = v.X.tex_vine_strands(r.s >>> 0, glow ? 1 : 0) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmDirt(img, r, rp, pebbles = true) {
  if (r.s === undefined || rp.length > 128) return false;
  const v = views(); if (!v || !v.X.tex_dirt) return false;
  writeRamp(v.ramp, 0, rp);
  r.s = v.X.tex_dirt(r.s >>> 0, rp.length, pebbles ? 1 : 0) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmAshlar(img, r, rp) {
  if (r.s === undefined || rp.length > 128) return false;
  const v = views(); if (!v || !v.X.tex_ashlar) return false;
  writeRamp(v.ramp, 0, rp);
  r.s = v.X.tex_ashlar(r.s >>> 0, rp.length) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmCrack(img, r, dark, lip, n = 2, len = 6) {
  if (r.s === undefined) return false;
  const v = views(); if (!v || !v.X.tex_crack) return false;
  v.img.set(img);
  const darkRgba = ((dark[0] & 255) | ((dark[1] & 255) << 8) | ((dark[2] & 255) << 16) | (((dark[3] ?? 255) & 255) << 24)) >>> 0;
  const lipRgba = lip ? (((lip[0] & 255) | ((lip[1] & 255) << 8) | ((lip[2] & 255) << 16) | (((lip[3] ?? 255) & 255) << 24)) >>> 0) : 0;
  r.s = v.X.tex_crack(r.s >>> 0, n | 0, len | 0, darkRgba, lip ? 1 : 0, lipRgba) >>> 0;
  img.set(v.img);
  return true;
}

export function wasmLeafUnder(img) {
  const v = views(); if (!v || !v.X.tex_leaf_under) return false;
  v.img.set(img);
  v.X.tex_leaf_under();
  img.set(v.img);
  return true;
}

export function wasmOreClusters(img, r, rp, n = 4, sz = 5, glint = true) {
  if (r.s === undefined || rp.length < 4) return null;
  const v = views(); if (!v || !v.X.tex_ore_clusters) return null;
  v.img.set(img);
  writeRamp(v.ramp, 0, rp);
  const cnt = v.X.tex_ore_clusters(r.s >>> 0, n | 0, sz | 0, glint ? 1 : 0, rp.glossy ? 1 : 0);
  r.s = v.X.tex_rng_state() >>> 0;
  img.set(v.img);
  const pts = new Array(cnt);
  for (let i = 0; i < cnt; i++) pts[i] = [v.cellsPts[i * 2], v.cellsPts[i * 2 + 1]];
  return pts;
}
