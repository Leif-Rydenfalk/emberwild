// Synthetic classic-world fixtures for the import tests: chunk NBT in every supported layout, region
// files with each compression type, level.dat, player data and zip files. Written with the NBT
// writer from src/mcimport/nbt.js and node's zlib.
import zlib from 'node:zlib';
import { writeNBT, tag, TAG, LongArray } from '../src/mcimport/nbt.js';

// pack palette indices into longs: spanning (<= 1.15) or not (1.16+)
export function packIndices(idx, bits, spanning) {
  const words = [];
  if (spanning) {
    const n = Math.ceil(idx.length * bits / 64);
    for (let i = 0; i < n; i++) words.push(0n);
    idx.forEach((v, i) => {
      const bp = i * bits, li = Math.floor(bp / 64), off = BigInt(bp % 64);
      words[li] |= (BigInt(v) << off) & 0xffffffffffffffffn;
      if (Number(off) + bits > 64) words[li + 1] |= BigInt(v) >> (64n - off);
    });
  } else {
    const per = Math.floor(64 / bits), n = Math.ceil(idx.length / per);
    for (let i = 0; i < n; i++) words.push(0n);
    idx.forEach((v, i) => { words[Math.floor(i / per)] |= BigInt(v) << BigInt((i % per) * bits); });
  }
  return LongArray.from(words.map(w => BigInt.asIntN(64, w)));
}
const bitsFor = n => Math.max(4, Math.ceil(Math.log2(n)));
const entry = s => typeof s === 'string' ? { Name: 'minecraft:' + s } : { Name: 'minecraft:' + s[0], Properties: s[1] };

// sections: [{ y, fill(x, y, z) -> state ('stone' | ['oak_stairs', {facing:'east'}]) }]
// format: 'modern' (1.18+), 'flat116' (1.16-1.17 Level.Sections no spanning), 'span113' (1.13-1.15)
export function chunkNBT({ cx, cz, format = 'modern', dataVersion, sections, blockEntities = [], status }) {
  const dv = dataVersion ?? (format === 'modern' ? 3953 : format === 'flat116' ? 2730 : 1976);
  const secs = sections.map(({ y, fill }) => {
    const pal = [], key = new Map(), idx = new Array(4096);
    for (let i = 0; i < 4096; i++) {
      const s = fill(i & 15, i >> 8, (i >> 4) & 15), k = JSON.stringify(s);
      if (!key.has(k)) { key.set(k, pal.length); pal.push(entry(s)); }
      idx[i] = key.get(k);
    }
    const palette = tag.list(TAG.COMPOUND, pal.map(e => e.Properties ? { Name: e.Name, Properties: e.Properties } : { Name: e.Name }));
    const data = pal.length > 1 ? tag.longs(packIndices(idx, bitsFor(pal.length), format === 'span113')) : undefined;
    if (format === 'modern') return { Y: tag.byte(y), block_states: data ? { palette, data } : { palette } };
    return { Y: tag.byte(y), Palette: palette, BlockStates: data ?? tag.longs(packIndices(idx, 4, format === 'span113')) };
  });
  const bes = tag.list(TAG.COMPOUND, blockEntities);
  if (format === 'modern') return { DataVersion: dv, xPos: cx, zPos: cz, yPos: -4, Status: status ?? 'minecraft:full', sections: tag.list(TAG.COMPOUND, secs), block_entities: bes };
  return { DataVersion: dv, Level: { xPos: cx, zPos: cz, Status: status ?? 'full', Sections: tag.list(TAG.COMPOUND, secs), TileEntities: bes } };
}
// <= 1.12: numeric ids
export function legacyChunkNBT({ cx, cz, sections }) {
  const secs = sections.map(({ y, fill }) => {
    const B = new Int8Array(4096), D = new Int8Array(2048);
    for (let i = 0; i < 4096; i++) { const [id, data = 0] = fill(i & 15, i >> 8, (i >> 4) & 15); B[i] = id; D[i >> 1] |= (data & 15) << ((i & 1) * 4); }
    return { Y: tag.byte(y), Blocks: tag.bytes(B), Data: tag.bytes(D) };
  });
  return { DataVersion: 1343, Level: { xPos: cx, zPos: cz, TerrainPopulated: tag.byte(1), Sections: tag.list(TAG.COMPOUND, secs), TileEntities: tag.list(TAG.COMPOUND, []) } };
}

// lz4-java framing with literal-only LZ4 blocks (a valid stream every LZ4 decoder accepts)
export function lz4JavaLiteral(u8) {
  const lit = [];
  let n = u8.length;
  lit.push(n >= 15 ? 0xf0 : n << 4);
  if (n >= 15) { n -= 15; while (n >= 255) { lit.push(255); n -= 255; } lit.push(n); }
  const blk = Uint8Array.from([...lit, ...u8]);
  const head = (method, clen, rlen) => { const h = new Uint8Array(21); h.set(Buffer.from('LZ4Block')); h[8] = method | 0; new DataView(h.buffer).setUint32(9, clen, true); new DataView(h.buffer).setUint32(13, rlen, true); return h; };
  return Buffer.concat([head(0x20, blk.length, u8.length), blk, head(0x10, 0, 0)]);
}
// region file from [{ lx, lz, nbt, comp: 1 gzip | 2 zlib | 3 none | 4 lz4 }]
export function regionFile(chunks) {
  const parts = [], header = Buffer.alloc(8192);
  let sector = 2;
  for (const c of chunks) {
    const raw = Buffer.from(writeNBT(c.nbt));
    const comp = c.comp ?? 2;
    const data = comp === 1 ? zlib.gzipSync(raw) : comp === 2 ? zlib.deflateSync(raw) : comp === 3 ? raw : lz4JavaLiteral(raw);
    const body = Buffer.alloc(Math.ceil((data.length + 5) / 4096) * 4096);
    body.writeUInt32BE(data.length + 1, 0); body[4] = comp; data.copy(body, 5);
    const i = (c.lx & 31) + (c.lz & 31) * 32, n = body.length / 4096;
    header[i * 4] = sector >> 16; header[i * 4 + 1] = (sector >> 8) & 255; header[i * 4 + 2] = sector & 255; header[i * 4 + 3] = n;
    parts.push(body); sector += n;
  }
  return new Uint8Array(Buffer.concat([header, ...parts]));
}
export const gz = (obj) => new Uint8Array(zlib.gzipSync(Buffer.from(writeNBT(obj))));
export const file = (path, u8) => ({ path, size: u8.length, read: async () => u8 });

// zip archive of { path: Uint8Array } (deflate, or stored when `stored`)
export function zipFile(entries, { stored = false } = {}) {
  const locals = [], central = []; let off = 0;
  for (const [path, data] of Object.entries(entries)) {
    const name = Buffer.from(path), body = stored ? Buffer.from(data) : zlib.deflateRawSync(Buffer.from(data));
    const crc = zlib.crc32 ? zlib.crc32(Buffer.from(data)) : 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(stored ? 0 : 8, 8); lh.writeUInt32LE(crc >>> 0, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(stored ? 0 : 8, 10); ch.writeUInt32LE(crc >>> 0, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, body); central.push(ch, name); off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}
export { tag, TAG };
