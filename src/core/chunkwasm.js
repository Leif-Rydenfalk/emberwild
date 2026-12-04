// Thin zero-allocation JS glue for core/src/chunkcodec.rs (1:1 Rust/WASM Section bit-pack/unpack codec).
import { useWasm, rawExports } from './core.js';

let cachedX = null, cachedBuf = null, V = null;

function views() {
  if (!useWasm()) return null;
  const X = rawExports();
  if (!X || !X.cc_encode) return null;
  let buf = X.memory.buffer;
  if (X !== cachedX || buf !== cachedBuf || !V) {
    const pFlat = X.cc_flat_ptr();
    const pPal = X.cc_pal_ptr();
    const pPacked = X.cc_packed_ptr();
    buf = X.memory.buffer;
    cachedX = X;
    cachedBuf = buf;
    V = {
      X,
      flat: new Uint16Array(buf, pFlat, 4096),
      pal: new Uint16Array(buf, pPal, 256),
      packed: new Uint8Array(buf, pPacked, 4096),
    };
  }
  return V;
}

export function hasChunkCodecWasm() { return views() !== null; }

export function wasmEncodeSection(flat, off = 0) {
  const v = views();
  if (!v) return null;
  v.flat.set(off === 0 && flat.length === 4096 ? flat : flat.subarray(off, off + 4096));
  const res = v.X.cc_encode() >>> 0;
  const bits = res >>> 16;
  const n = res & 0xffff;
  if (bits === 0) return { bits: 0, id: v.pal[0], n: 1 };
  if (bits === 16) return { bits: 16, n };
  const palLen = 1 << bits;
  const pal = new Uint16Array(palLen);
  pal.set(v.pal.subarray(0, n));
  const byteLen = (4096 * bits) >> 3;
  const d = v.packed.subarray(0, byteLen).slice();
  return { bits, n, pal, d };
}

export function wasmDecodeSection(bits, pal, d, out, off = 0) {
  const v = views();
  if (!v) return false;
  v.pal.set(pal.length <= 256 ? pal : pal.subarray(0, 256));
  v.packed.set(d);
  v.X.cc_decode(bits | 0);
  const v2 = views();
  if (!v2 || out.buffer.byteLength === 0) return false;
  out.set(v2.flat, off);
  return true;
}
