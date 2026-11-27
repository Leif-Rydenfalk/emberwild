// Minimal ZIP reader: central directory (zip64 aware), stored and deflate entries. Reads lazily from
// a Blob/File (only the directory and the entries asked for are loaded) or from a Uint8Array.
import { inflateRaw } from './inflate.js';

const le16 = (u, p) => u[p] | (u[p + 1] << 8);
const le32 = (u, p) => (u[p] | (u[p + 1] << 8) | (u[p + 2] << 16) | (u[p + 3] << 24)) >>> 0;
const le64 = (u, p) => le32(u, p) + le32(u, p + 4) * 4294967296;

function source(src) {
  if (src instanceof Uint8Array) return { size: src.length, read: async (a, b) => src.subarray(a, b) };
  return { size: src.size, read: async (a, b) => new Uint8Array(await src.slice(a, b).arrayBuffer()) };
}
// -> [{ path, size, read(): Promise<Uint8Array> }]
export async function zipEntries(src) {
  const S = source(src);
  const tailLen = Math.min(S.size, 65557 + 20);
  const tail = await S.read(S.size - tailLen, S.size);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (le32(tail, i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('zip: no end of central directory (not a zip?)');
  let count = le16(tail, e + 10), cdSize = le32(tail, e + 12), cdOff = le32(tail, e + 16);
  if (cdOff === 0xffffffff || count === 0xffff) {   // zip64 locator just before the EOCD
    const l = e - 20;
    if (l >= 0 && le32(tail, l) === 0x07064b50) {
      const z64 = le64(tail, l + 8), rec = await S.read(z64, z64 + 56);
      count = le64(rec, 32); cdSize = le64(rec, 40); cdOff = le64(rec, 48);
    }
  }
  const cd = await S.read(cdOff, cdOff + cdSize), dec = new TextDecoder();
  const out = [];
  for (let p = 0, k = 0; k < count && p + 46 <= cd.length; k++) {
    if (le32(cd, p) !== 0x02014b50) throw new Error('zip: bad central directory');
    const method = le16(cd, p + 10);
    let csize = le32(cd, p + 20), usize = le32(cd, p + 24), off = le32(cd, p + 42);
    const nlen = le16(cd, p + 28), xlen = le16(cd, p + 30), clen = le16(cd, p + 32);
    const path = dec.decode(cd.subarray(p + 46, p + 46 + nlen));
    for (let x = p + 46 + nlen, xe = x + xlen; x + 4 <= xe;) {   // zip64 extra field
      const id = le16(cd, x), sz = le16(cd, x + 2); let q = x + 4;
      if (id === 1) { if (usize === 0xffffffff) { usize = le64(cd, q); q += 8; } if (csize === 0xffffffff) { csize = le64(cd, q); q += 8; } if (off === 0xffffffff) { off = le64(cd, q); } }
      x += 4 + sz;
    }
    p += 46 + nlen + xlen + clen;
    if (path.endsWith('/')) continue;
    out.push({
      path, size: usize,
      async read() {
        const h = await S.read(off, off + 30);
        if (le32(h, 0) !== 0x04034b50) throw new Error('zip: bad local header for ' + path);
        const start = off + 30 + le16(h, 26) + le16(h, 28);
        const data = await S.read(start, start + csize);
        if (method === 0) return data;
        if (method === 8) return inflateRaw(data, 0, usize).out;
        throw new Error('zip: unsupported method ' + method + ' for ' + path);
      },
    });
  }
  return out;
}
