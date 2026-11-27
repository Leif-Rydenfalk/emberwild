// Structure files for the editor's clipboard (src/editor/ops.js clips) and the structure library.
//   toJSON(clip, meta) / fromJSON(obj)  our own format: { format: 'emberwild-structure', v: 1, size, origin, palette, data }
//                                       palette entries are block names, a facing variant as 'name@dir' (orient.js dirs);
//                                       data is run-length encoded palette indices [index, run, index, run, ...] (-1 = keep)
//   toStructureNBT(clip) / toSchem(clip) the classic structure-block file (.nbt) and a Sponge v2 schematic (.schem),
//                                       uncompressed NBT bytes; gzip(bytes) compresses them where CompressionStream exists
//   fromNBT(u8)                         reads .nbt / .schem (v2, v3) written by us or by classic tools (names through the
//                                       world importer's block map: src/mcimport/blockmap.js), gzip or raw
// Names we share with the classic game go out as 'minecraft:<name>', the rest as 'emberwild:<name>[facing=..]'.
import { BLOCKS, BY_NAME } from '../blocks.js';
import { baseOf, facingOf, orientedId } from '../orient.js';
import { writeNBT, readNBT, tag } from '../mcimport/nbt.js';
import { unpackAny } from '../mcimport/inflate.js';

export const FORMAT = 'emberwild-structure';
const FACE = ['south', 'north', 'east', 'west', 'up', 'down'];   // orient.js dir -> classic facing name

export function nameOf(id) {
  if (id < 0) return null;
  const b = baseOf(id), d = BLOCKS[b]; if (!d) return 'air';
  const f = facingOf(id);
  return f ? d.name + '@' + f : d.name;
}
export function idOf(name, missing) {
  if (name == null) return -1;
  const [n, f] = String(name).split('@');
  const b = BY_NAME[n];
  if (b === undefined) { if (missing) missing.add(n); return 0; }
  return f ? orientedId(b, +f) : b;
}

export function toJSON(c, meta = {}) {
  const pal = [], index = new Map(), data = [];
  let last = null, run = 0;
  const flush = () => { if (run) data.push(last, run); };
  for (let i = 0; i < c.data.length; i++) {
    const v = c.data[i];
    let p = -1;
    if (v >= 0) { const n = nameOf(v); p = index.get(n); if (p === undefined) { p = pal.length; pal.push(n); index.set(n, p); } }
    if (p === last) run++; else { flush(); last = p; run = 1; }
  }
  flush();
  return { format: FORMAT, v: 1, name: meta.name || 'structure', author: meta.author, created: meta.created || Date.now(), tags: meta.tags, size: [c.w, c.h, c.d], origin: [c.ox, c.oy, c.oz], palette: pal, data };
}
export function fromJSON(o) {
  if (typeof o === 'string') o = JSON.parse(o);
  if (!o || o.format !== FORMAT) throw new Error('not an Emberwild structure');
  const [w, h, d] = o.size, missing = new Set();
  const ids = o.palette.map(n => idOf(n, missing));
  const data = new Int32Array(w * h * d);
  let i = 0;
  for (let k = 0; k < o.data.length; k += 2) { const p = o.data[k], v = p < 0 ? -1 : ids[p], run = o.data[k + 1]; data.fill(v, i, i + run); i += run; }
  return { w, h, d, ox: o.origin?.[0] | 0, oy: o.origin?.[1] | 0, oz: o.origin?.[2] | 0, data, name: o.name, missing: [...missing] };
}

// ---------- NBT ----------
let mapState = null;   // src/mcimport/blockmap.js, loaded on first classic name
export async function classicMap() { if (!mapState) mapState = (await import('../mcimport/blockmap.js')).mapState; return mapState; }
function stateOf(id, ms) {
  const b = baseOf(id), d = BLOCKS[b], f = facingOf(id);
  if (!d || id === 0) return { Name: 'minecraft:air' };
  // shared names (stone, dirt, oak_planks, glass ...) go out as classic blocks when the block map agrees
  if (ms && !f) { try { const m = ms('minecraft:' + d.name, {}); if (m && !m.foreign && m.id === id) return { Name: 'minecraft:' + d.name }; } catch {} }
  return f ? { Name: 'emberwild:' + d.name, Properties: { facing: FACE[f] } } : { Name: 'emberwild:' + d.name };
}
function fromState(name, props, ms, missing) {
  if (!name) return 0;
  if (name.startsWith('emberwild:')) {
    const n = name.slice(10), b = BY_NAME[n];
    if (b === undefined) { missing.add(name); return 0; }
    const f = FACE.indexOf(props?.facing);
    return f > 0 ? orientedId(b, f) : b;
  }
  if (name === 'minecraft:air' || name === 'minecraft:cave_air' || name === 'minecraft:void_air') return 0;
  if (name === 'minecraft:structure_void') return -1;
  if (!ms) { missing.add(name); return 0; }
  const m = ms(name, props || {});
  if (m.foreign) missing.add(name);
  return m.id;
}
const keyOf = (s) => s.Name + (s.Properties ? '[' + Object.entries(s.Properties).map(([k, v]) => k + '=' + v).join(',') + ']' : '');

export async function toStructureNBT(c) {
  const ms = await classicMap().catch(() => null);
  const pal = [], index = new Map(), blocks = [];
  for (let y = 0; y < c.h; y++) for (let z = 0; z < c.d; z++) for (let x = 0; x < c.w; x++) {
    const v = c.data[x + c.w * (z + c.d * y)]; if (v < 0) continue;
    const s = stateOf(v, ms), k = keyOf(s);
    let p = index.get(k); if (p === undefined) { p = pal.length; index.set(k, p); pal.push(s.Properties ? { Name: s.Name, Properties: s.Properties } : { Name: s.Name }); }
    blocks.push({ pos: tag.list(3, [x, y, z]), state: p });
  }
  return writeNBT({ DataVersion: 3465, size: tag.list(3, [c.w, c.h, c.d]), palette: tag.list(10, pal), blocks: tag.list(10, blocks), entities: tag.list(10, []), emberwild: { origin: tag.ints([c.ox, c.oy, c.oz]) } });
}
export async function toSchem(c) {
  const ms = await classicMap().catch(() => null);
  const pal = {}, bytes = [];
  let n = 0;
  // Sponge order: index = x + z * W + y * W * L (the same as our clip order)
  for (let i = 0; i < c.data.length; i++) {
    const v = c.data[i], s = v < 0 ? { Name: 'minecraft:structure_void' } : stateOf(v, ms), k = keyOf(s);
    let p = pal[k]; if (p === undefined) p = pal[k] = n++;
    while (p >= 0x80) { bytes.push((p & 0x7f) | 0x80); p >>>= 7; } bytes.push(p);
  }
  const P = {}; for (const k in pal) P[k] = tag.int(pal[k]);
  return writeNBT({ Version: tag.int(2), DataVersion: tag.int(3465), Width: tag.short(c.w), Height: tag.short(c.h), Length: tag.short(c.d),
    Offset: tag.ints([-c.ox, -c.oy, -c.oz]), PaletteMax: tag.int(n), Palette: P, BlockData: tag.bytes(Int8Array.from(bytes, b => (b << 24) >> 24)) }, 'Schematic');
}
function parseKey(k) {
  const i = k.indexOf('['); if (i < 0) return [k, {}];
  const props = {}; for (const kv of k.slice(i + 1, -1).split(',')) { const [a, b] = kv.split('='); if (a) props[a] = b; }
  return [k.slice(0, i), props];
}
const num = (v) => (typeof v === 'bigint' ? Number(v) : v && v.v !== undefined ? +v.v : +v);
export async function fromNBT(u8) {
  const root = readNBT(unpackAny(u8 instanceof Uint8Array ? u8 : new Uint8Array(u8)));
  let r = root.value || {};
  if (r.Schematic && typeof r.Schematic === 'object' && !r.Width) r = r.Schematic;   // Sponge v3 nests everything
  const missing = new Set();
  let ms = null;
  const needClassic = (names) => names.some(n => !String(n).startsWith('emberwild:'));
  if (r.Width !== undefined) {   // .schem v2 / v3
    const w = num(r.Width), h = num(r.Height), d = num(r.Length);
    const blk = r.Blocks || r, palObj = blk.Palette || r.Palette, raw = blk.Data || blk.BlockData || r.BlockData;
    const byIndex = []; for (const k in palObj) byIndex[num(palObj[k])] = k;
    if (needClassic(byIndex)) ms = await classicMap().catch(() => null);
    const ids = byIndex.map(k => { const [n, p] = parseKey(k); return fromState(n, p, ms, missing); });
    const data = new Int32Array(w * h * d);
    for (let i = 0, p = 0; i < data.length && p < raw.length; i++) {
      let v = 0, s = 0, b;
      do { b = raw[p++] & 0xff; v |= (b & 0x7f) << s; s += 7; } while (b & 0x80);
      data[i] = ids[v] ?? 0;
    }
    const off = r.Offset || [0, 0, 0];
    return { w, h, d, ox: -num(off[0]) | 0, oy: -num(off[1]) | 0, oz: -num(off[2]) | 0, data, missing: [...missing] };
  }
  if (r.size && r.blocks) {      // structure-block .nbt
    const [w, h, d] = [...r.size].map(num), pal = r.palette || r.palettes?.[0] || [];
    if (needClassic(pal.map(s => s.Name))) ms = await classicMap().catch(() => null);
    const ids = pal.map(s => fromState(s.Name, s.Properties, ms, missing));
    const data = new Int32Array(w * h * d).fill(-1);   // positions no block lists are kept as they are (structure void)
    for (const b of r.blocks) { const [x, y, z] = [...b.pos].map(num); data[x + w * (z + d * y)] = ids[num(b.state)] ?? 0; }
    const o = r.emberwild?.origin;
    return { w, h, d, ox: o ? o[0] : 0, oy: o ? o[1] : 0, oz: o ? o[2] : 0, data, missing: [...missing] };
  }
  throw new Error('unknown structure file (expected .nbt structure, .schem or Emberwild JSON)');
}
export async function gzip(u8) {
  if (typeof CompressionStream !== 'function') return u8;
  const s = new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
// any supported file -> clip
export async function readStructureFile(name, bytes) {
  if (/\.json$/i.test(name) || (bytes[0] === 0x7b)) return fromJSON(new TextDecoder().decode(bytes));
  return fromNBT(bytes);
}
