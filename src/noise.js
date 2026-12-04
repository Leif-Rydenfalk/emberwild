// Seeded simplex noise (2D/3D) and integer hashing, shared by main thread and worker.
export function mulberry(seed) {
  const f = () => {
    f.s = (f.s + 0x6d2b79f5) >>> 0;
    let t = f.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.s = seed >>> 0;
  return f;
}

// Position hash with full avalanche (each coordinate mixed separately, then a murmur3-style finaliser).
// The old linear sum + one multiply left diagonal stripes in everything placed with it (flowers, ores, trees).
export function hash3(x, y, z, s = 0) {
  let h = Math.imul((x | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15) ^ (y | 0), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13) ^ (z | 0), 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 16) ^ (s | 0), 0x165667b1);
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function seedFromString(str) {
  if (/^-?\d+$/.test(str)) return parseInt(str) | 0;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h | 0;
}

const G3 = new Float64Array([1,1,0,-1,1,0,1,-1,0,-1,-1,0,1,0,1,-1,0,1,1,0,-1,-1,0,-1,0,1,1,0,-1,1,0,1,-1,0,-1,-1]);

export class Simplex {
  constructor(seed) {
    const r = mulberry(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
    this.perm = new Uint8Array(512);
    this.m12 = new Uint8Array(512);
    for (let i = 0; i < 512; i++) { this.perm[i] = p[i & 255]; this.m12[i] = this.perm[i] % 12; }
    // the gradient of every permutation slot, unpacked (gx[i] = G3[m12[i] * 3] ...): one lookup less per corner,
    // the very same values multiplied in the same order (bit-identical noise)
    this.gx = new Float64Array(512); this.gy = new Float64Array(512); this.gz = new Float64Array(512);
    for (let i = 0; i < 512; i++) { const g = this.m12[i] * 3; this.gx[i] = G3[g]; this.gy[i] = G3[g + 1]; this.gz[i] = G3[g + 2]; }
  }
  n2(xin, yin) {
    const F2 = 0.3660254037844386, G2 = 0.21132486540518713;
    const perm = this.perm, GX = this.gx, GY = this.gy;
    const s = (xin + yin) * F2;
    // floor without the call (exact for |v| < 2^31; world coordinates over noise scales stay far below)
    const xs = xin + s, ys = yin + s;
    let i = xs | 0, j = ys | 0; if (xs < i) i--; if (ys < j) j--;
    const t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0, tt, g;
    tt = 0.5 - x0 * x0 - y0 * y0;
    if (tt > 0) { g = ii + perm[jj]; tt *= tt; n += tt * tt * (GX[g] * x0 + GY[g] * y0); }
    tt = 0.5 - x1 * x1 - y1 * y1;
    if (tt > 0) { g = ii + i1 + perm[jj + j1]; tt *= tt; n += tt * tt * (GX[g] * x1 + GY[g] * y1); }
    tt = 0.5 - x2 * x2 - y2 * y2;
    if (tt > 0) { g = ii + 1 + perm[jj + 1]; tt *= tt; n += tt * tt * (GX[g] * x2 + GY[g] * y2); }
    return 70 * n;
  }
  n3(xin, yin, zin) {
    const F3 = 1 / 3, G = 1 / 6;
    const perm = this.perm, GX = this.gx, GY = this.gy, GZ = this.gz;
    const s = (xin + yin + zin) * F3;
    const xs = xin + s, ys = yin + s, zs = zin + s;
    let i = xs | 0, j = ys | 0, k = zs | 0; if (xs < i) i--; if (ys < j) j--; if (zs < k) k--;
    const t = (i + j + k) * G;
    const x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
      else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
      else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else {
      if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
      else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
      else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    }
    const x1 = x0 - i1 + G, y1 = y0 - j1 + G, z1 = z0 - k1 + G;
    const x2 = x0 - i2 + 2 * G, y2 = y0 - j2 + 2 * G, z2 = z0 - k2 + 2 * G;
    const x3 = x0 - 1 + 0.5, y3 = y0 - 1 + 0.5, z3 = z0 - 1 + 0.5;
    const ii = i & 255, jj = j & 255, kk = k & 255;
    let n = 0, tt, g;
    tt = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
    if (tt > 0) { g = ii + perm[jj + perm[kk]]; tt *= tt; n += tt * tt * (GX[g] * x0 + GY[g] * y0 + GZ[g] * z0); }
    tt = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
    if (tt > 0) { g = ii + i1 + perm[jj + j1 + perm[kk + k1]]; tt *= tt; n += tt * tt * (GX[g] * x1 + GY[g] * y1 + GZ[g] * z1); }
    tt = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
    if (tt > 0) { g = ii + i2 + perm[jj + j2 + perm[kk + k2]]; tt *= tt; n += tt * tt * (GX[g] * x2 + GY[g] * y2 + GZ[g] * z2); }
    tt = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
    if (tt > 0) { g = ii + 1 + perm[jj + 1 + perm[kk + 1]]; tt *= tt; n += tt * tt * (GX[g] * x3 + GY[g] * y3 + GZ[g] * z3); }
    return 32 * n;
  }
  fbm2(x, y, oct = 4, lac = 2, gain = 0.5) {
    let a = 1, f = 1, s = 0, t = 0;
    for (let o = 0; o < oct; o++) { s += a * this.n2(x * f, y * f); t += a; a *= gain; f *= lac; }
    return s / t;
  }
  fbm3(x, y, z, oct = 3) {
    let a = 1, f = 1, s = 0, t = 0;
    for (let o = 0; o < oct; o++) { s += a * this.n3(x * f, y * f, z * f); t += a; a *= 0.5; f *= 2; }
    return s / t;
  }
}
