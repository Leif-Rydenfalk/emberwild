// Real light/mesh regions for core tests and benchmarks: sections from worldgen generateSection,
// assembled into the worker's padded region (section + 14-block margin sideways, one section
// above and below) with the sky beam traced top-down per column, as worker.js fillRegion/beamIn do.
import * as W from '../src/worldgen.js';
import { BLOCKS, BY_NAME } from '../src/blocks.js';
import { COLS } from '../src/textures.js';
import { SV, sectionFrom } from '../src/chunkstore.js';
import { lightTables, skyLight, blockLight } from '../src/light.js';
import { blockTables } from '../src/core/mesh-js.js';

export const M = 14, RX = 16 + 2 * M, RZ = RX, RY = 48, RA = RX * RZ, RN = RA * RY;
export const BASE = M + M * RX + 16 * RA;
export const T = lightTables(BLOCKS, Math.max(1024, BLOCKS.length));   // ids past 1024 (flora, facings) exist
export const TB = { BLOCKS, T, COLS, ...blockTables(BLOCKS, Math.max(1024, BLOCKS.length)) };
export { BLOCKS, COLS };

export function makeWorld(seed = 12345) {
  const gen = new W.WorldGen(seed);
  const cache = new Map(), cols = new Map();
  const sec = (dim, cx, cy, cz) => {
    const k = dim + ',' + cx + ',' + cy + ',' + cz;
    let a = cache.get(k);
    if (!a) { a = new Uint16Array(SV); sectionFrom(gen.generateSection(dim, cx, cy, cz)).decode(a, 0); cache.set(k, a); }
    return a;
  };
  const genTop = (dim, cx, cz) => dim === 0 ? (gen._chunkTop(cx, cz) + 64) >> 4 : dim === 1 ? ((W.EMBER_H ?? 256) >> 4) - 1 : (W.WORLD_H >> 4) - 1;
  const FULL15 = new Uint8Array(256).fill(15), ZERO = new Uint8Array(256);
  function beamIn(dim, cx, cz, cy) {
    if (dim === 1) return ZERO;
    const k = dim + ',' + cx + ',' + cz;
    let c = cols.get(k);
    if (!c) {
      const top = genTop(dim, cx, cz), cur = new Uint8Array(256).fill(15), beams = new Map();
      let zeroCy = -1e9, s = top;
      for (; s >= top - 64; s--) {
        beams.set(s, cur.slice());
        const a = sec(dim, cx, s, cz);
        let any = 0;
        for (let q = 0; q < 256; q++) {
          let l = cur[q];
          for (let y = 15; y >= 0 && l; y--) { const f = T.FILT[a[q + (y << 8)]]; l = f >= 15 ? 0 : l > f ? l - f : 0; }
          cur[q] = l; any |= l;
        }
        if (!any) { zeroCy = s - 1; break; }
      }
      c = { top, beams, zeroCy, tail: cur };
      cols.set(k, c);
    }
    if (cy > c.top) return FULL15;
    if (cy <= c.zeroCy) return ZERO;
    return c.beams.get(cy) || c.tail;
  }
  // padded region + top beam for section (cx, cy, cz)
  function region(dim, cx, cy, cz) {
    const region = new Uint16Array(RN), top = new Uint8Array(RA);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x0 = dx < 0 ? 16 - M : 0, x1 = dx > 0 ? M : 16, rx0 = dx < 0 ? 0 : dx === 0 ? M : M + 16;
      const z0 = dz < 0 ? 16 - M : 0, z1 = dz > 0 ? M : 16, rz0 = dz < 0 ? 0 : dz === 0 ? M : M + 16;
      for (let k = 0; k < 3; k++) {
        const a = sec(dim, cx + dx, cy - 1 + k, cz + dz);
        for (let y = 0; y < 16; y++) for (let z = z0; z < z1; z++) {
          const dst = rx0 + (rz0 + z - z0) * RX + (k * 16 + y) * RA, src = (z << 4) + (y << 8) + x0;
          for (let x = 0; x < x1 - x0; x++) region[dst + x] = a[src + x];
        }
      }
      const bm = beamIn(dim, cx + dx, cz + dz, cy + 1);
      for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) top[rx0 + x - x0 + (rz0 + z - z0) * RX] = bm[x + (z << 4)];
    }
    return { region, top };
  }
  return { gen, sec, region };
}

const hash = (a, b, c) => { let h = Math.imul(a * 73856093 ^ b * 19349663 ^ c * 83492791, 0x9e3779b1); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
// torches on top of solid ground in air cells of the middle section (exercises RGB block light)
function addTorches(region, n, salt) {
  const TORCH = BY_NAME.torch;
  let placed = 0;
  for (let t = 0; t < 400 && placed < n; t++) {
    const x = (hash(t, salt, 1) * 16) | 0, y = 1 + ((hash(t, salt, 2) * 15) | 0), z = (hash(t, salt, 3) * 16) | 0;
    const i = BASE + x + z * RX + y * RA;
    if (region[i] === 0 && T.FILT[region[i - RA]] >= 15) { region[i] = TORCH; placed++; }
  }
}

// count sections per kind; returns [{ name, kind, dim, region, top, sky, emit }]
export function fixtures({ surface = 80, cave = 60, deep = 60, seed = 12345 } = {}) {
  const w = makeWorld(seed), out = [];
  const take = (kind, dim, cx, cy, cz, torches) => {
    const mid = w.sec(dim, cx, cy, cz);
    let uni = true; for (let i = 1; i < SV; i++) if (mid[i] !== mid[0]) { uni = false; break; }
    if (uni && mid[0] === 0) return false;
    if (uni && kind !== 'deep') return false;
    const { region, top } = w.region(dim, cx, cy, cz);
    if (torches) addTorches(region, torches, cx * 31 + cy * 7 + cz);
    let emit = false; for (let i = 0; i < RN; i++) if (T.EMIT[region[i]]) { emit = true; break; }
    out.push({ name: `${kind} ${dim}:${cx},${cy},${cz}`, kind, dim, region, top, sky: dim !== 1, emit });
    return true;
  };
  // surface: the sections around the terrain top in a block of columns
  let n = 0;
  for (let r = 0; n < surface && r < 400; r++) {
    const cx = (r % 10) * 3 - 12, cz = ((r / 10) | 0) * 3 - 9;
    const h = w.gen._chunkTop(cx, cz) >> 4;
    for (let cy = h; cy >= h - 2 && n < surface; cy--) if (take('surface', 0, cx, cy, cz, (n % 4 === 0) ? 6 : 0)) n++;
  }
  // caves: y 16..112 in the surface band (cave carving), torches in some
  n = 0;
  for (let r = 0; n < cave && r < 400; r++) {
    const cx = (r % 8) * 2 + 40, cz = ((r / 8) | 0) * 2 - 20, cy = 1 + (r % 6);
    if (take('cave', 0, cx, cy, cz, (n % 2 === 0) ? 8 : 0)) n++;
  }
  // deep: below y 0 (generateSection's deep band)
  n = 0;
  for (let r = 0; n < deep && r < 400; r++) {
    const cx = (r % 8) * 2 - 60, cz = ((r / 8) | 0) * 2 + 30, cy = -1 - (r % 12);
    if (take('deep', 0, cx, cy, cz, (n % 3 === 0) ? 6 : 0)) n++;
  }
  return out;
}

// JS reference light for a fixture (worker computeLight)
const queue = new Int32Array(RN * 3), seeds = new Int32Array(RN);
export function jsLight(fx, sky, LR, LG, LB) {
  if (fx.sky) skyLight(sky, fx.region, fx.top, T, queue, RX, RZ, RY); else sky.fill(0);
  if (fx.emit) blockLight(LR, LG, LB, fx.region, T, queue, seeds, RX, RZ, RY); else { LR.fill(0); LG.fill(0); LB.fill(0); }
}
// worker.js lightHash
export function jsLightHash(sky, LR, LG, LB) {
  let h = 2166136261;
  for (let y = 15; y < 33; y++) for (let z = M - 1; z < M + 17; z++) {
    let i = M - 1 + z * RX + y * RA;
    for (let x = 0; x < 18; x++, i++) h = Math.imul(h ^ (sky[i] | (LR[i] << 4) | (LG[i] << 8) | (LB[i] << 12)), 16777619);
  }
  return h >>> 0;
}
