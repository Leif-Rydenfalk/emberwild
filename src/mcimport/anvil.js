// Anvil region files (r.<rx>.<rz>.mca): an 8 KiB header (1024 chunk locations of 4 KiB sectors, then
// 1024 timestamps) followed by chunks: [length u32 BE][compression u8][payload]. Compression 1 gzip,
// 2 zlib, 3 none, 4 LZ4 (1.20.5+), 127 custom (named codec; unsupported); +128 = stored in an
// external c.<x>.<z>.mcc file next to the region.
import { gunzip, inflateZlib, lz4Java } from './inflate.js';

export function parseRegionName(name) {
  const m = /r\.(-?\d+)\.(-?\d+)\.mc[ar]$/.exec(name);
  return m ? { rx: +m[1], rz: +m[2] } : null;
}
// chunk table of one region: [{ i, lx, lz, off, sectors }]
export function regionIndex(u8) {
  const out = [];
  if (u8.length < 8192) return out;
  for (let i = 0; i < 1024; i++) {
    const o = i * 4, off = (u8[o] << 16) | (u8[o + 1] << 8) | u8[o + 2], n = u8[o + 3];
    if (!off || !n || off < 2) continue;
    if (off * 4096 + 5 > u8.length) continue;   // truncated region
    out.push({ i, lx: i & 31, lz: i >> 5, off, sectors: n });
  }
  return out;
}
// decompressed chunk NBT bytes, or null. `external(lx, lz)` returns the .mcc bytes when needed.
export function chunkBytes(u8, e, external) {
  const p = e.off * 4096;
  const len = ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0;
  let type = u8[p + 4];
  let data;
  if (type & 128) {
    data = external ? external(e.lx, e.lz) : null;
    if (!data) return null;
    type &= 127;
  } else {
    if (len < 1 || p + 4 + len > u8.length) return null;
    data = u8.subarray(p + 5, p + 4 + len);
  }
  switch (type) {
    case 1: return gunzip(data);
    case 2: return inflateZlib(data, data.length * 6);
    case 3: return data;
    case 4: return lz4Java(data);
    default: throw new Error('region: unsupported chunk compression ' + type);
  }
}
