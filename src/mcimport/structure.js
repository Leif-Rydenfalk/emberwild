// Structure and building files of the classic game -> one Structure, then placed into Emberwild with rotation
// and mirroring. Pure (worker- and node-safe). Formats:
//   .nbt         vanilla structure block files: { size, palette | palettes, blocks: [{ pos, state, nbt }], entities }
//   .schem       Sponge schematic v1 / v2 (WorldEdit 7 clipboard) and v3 (root 'Schematic', Blocks / Biomes)
//   .schematic   MCEdit / Schematica / WorldEdit 6 legacy: numeric Blocks + Data (+ AddBlocks), 1.12 ids
//   .litematic   Litematica: several regions, each a palette and a spanning bit array (min 2 bits)
// Structure: { format, name, w, h, l, pal: [{ name, props }], idx: Int32Array(w*h*l) palette index or -1 (keep
// what is there: structure void / unlisted), bes: Map(index -> classic block entity), entities: [], unmapped }.
// Index order everywhere: x + z*w + y*w*l (classic Sponge order).
import { readNBT, LongArray } from './nbt.js';
import { unpackAny } from './inflate.js';
import { legacyState } from './legacy.js';
import { mapState } from './blockmap.js';
import { convertBlockEntity } from './level.js';

const VOID = -1;
const str = v => String(v);
const propsOf = p => { const o = {}; if (p) for (const k in p) o[k] = String(p[k]); return o; };
// "minecraft:oak_stairs[facing=east,half=bottom]" -> { name, props }
export function parseState(s) {
  const i = s.indexOf('[');
  if (i < 0) return { name: s, props: {} };
  const props = {};
  for (const kv of s.slice(i + 1, s.lastIndexOf(']')).split(',')) { const [k, v] = kv.split('='); if (k) props[k.trim()] = (v ?? '').trim(); }
  return { name: s.slice(0, i), props };
}
const empty = (format, name, w, h, l) => ({ format, name, w, h, l, pal: [], idx: new Int32Array(w * h * l).fill(VOID), bes: new Map(), entities: [] });

// ---------- readers ----------
export function readStructure(bytes, fileName = 'structure') {
  const root = readNBT(unpackAny(bytes)).value;
  const ext = (/\.(\w+)$/.exec(fileName)?.[1] || '').toLowerCase();
  const name = fileName.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '');
  if (root.Regions) return litematic(root, name);
  if (root.Schematic) return sponge(root.Schematic, name, 3);
  if (root.BlockData || root.Palette || (root.Version !== undefined && root.Width !== undefined && !root.Blocks)) return sponge(root, name, root.Version ?? 2);
  if (root.Blocks && root.Width !== undefined) return mcedit(root, name);
  if (root.size && (root.palette || root.palettes)) return vanilla(root, name);
  throw new Error(`not a structure file I know (${ext || 'no extension'})`);
}
function vanilla(r, name) {
  const [w, h, l] = r.size, S = empty('nbt', name, w, h, l);
  const pal = r.palette || r.palettes[0];
  S.pal = pal.map(e => ({ name: str(e.Name), props: propsOf(e.Properties) }));
  for (const b of r.blocks || []) {
    const [x, y, z] = b.pos, i = x + z * w + y * w * l;
    if (i < 0 || i >= S.idx.length) continue;
    S.idx[i] = b.state;
    if (b.nbt) S.bes.set(i, b.nbt);
  }
  S.entities = r.entities || [];
  return S;
}
function readVarints(bytes, n) {
  const out = new Int32Array(n); let p = 0;
  for (let i = 0; i < n; i++) {
    let v = 0, sh = 0, b;
    do { b = bytes[p++] & 255; v |= (b & 127) << sh; sh += 7; } while (b & 128 && p < bytes.length);
    out[i] = v;
  }
  return out;
}
function sponge(r, name, version) {
  const w = r.Width, h = r.Height, l = r.Length, S = empty('schem', name, w, h, l);
  const B = version >= 3 ? r.Blocks || {} : r;
  const palette = B.Palette || {}, data = version >= 3 ? B.Data : r.BlockData;
  const byIdx = [];
  for (const k in palette) byIdx[palette[k]] = k;
  S.pal = byIdx.map(s => parseState(s || 'minecraft:air'));
  if (data) {
    const v = readVarints(new Uint8Array(data.buffer, data.byteOffset, data.length), w * h * l);
    for (let i = 0; i < v.length; i++) S.idx[i] = v[i];
  }
  for (const be of (version >= 3 ? B.BlockEntities : r.BlockEntities || r.TileEntities) || []) {
    const [x, y, z] = be.Pos || [be.x, be.y, be.z];
    const nbt = Object.assign({ id: be.Id ?? be.id }, be.Data || be);
    S.bes.set(x + z * w + y * w * l, nbt);
  }
  S.entities = (version >= 3 ? r.Entities : r.Entities) || [];
  S.offset = r.Offset ? [...r.Offset] : null;
  return S;
}
function mcedit(r, name) {
  const w = r.Width, h = r.Height, l = r.Length, S = empty('schematic', name, w, h, l);
  const Bk = r.Blocks, Dt = r.Data, Add = r.AddBlocks, slot = new Map();
  for (let i = 0; i < w * h * l; i++) {
    let id = Bk[i] & 255;
    if (Add) id |= ((Add[i >> 1] >> ((i & 1) ? 0 : 4)) & 15) << 8;
    const data = Dt ? Dt[i] & 15 : 0, key = (id << 4) | data;
    let p = slot.get(key);
    if (p === undefined) { p = S.pal.length; S.pal.push(legacyState(id, data)); slot.set(key, p); }
    S.idx[i] = p;   // MCEdit order is (y*l + z)*w + x, the same as ours
  }
  for (const be of r.TileEntities || []) S.bes.set(be.x + be.z * w + be.y * w * l, be);
  S.entities = r.Entities || [];
  return S;
}
// Litematica: regions with signed sizes (negative = the region extends the other way from Position)
function litematic(r, name) {
  const regs = Object.entries(r.Regions);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  const boxes = regs.map(([n, g]) => {
    const p = g.Position, s = g.Size;
    const bx = Math.min(p.x, p.x + s.x + (s.x < 0 ? 1 : -1)), by = Math.min(p.y, p.y + s.y + (s.y < 0 ? 1 : -1)), bz = Math.min(p.z, p.z + s.z + (s.z < 0 ? 1 : -1));
    const box = { n, g, bx, by, bz, sx: Math.abs(s.x), sy: Math.abs(s.y), sz: Math.abs(s.z) };
    x0 = Math.min(x0, bx); y0 = Math.min(y0, by); z0 = Math.min(z0, bz);
    x1 = Math.max(x1, bx + box.sx); y1 = Math.max(y1, by + box.sy); z1 = Math.max(z1, bz + box.sz);
    return box;
  });
  const w = x1 - x0, h = y1 - y0, l = z1 - z0, S = empty('litematic', r.Metadata?.Name ? String(r.Metadata.Name) : name, w, h, l);
  for (const b of boxes) {
    const base = S.pal.length, pal = b.g.BlockStatePalette;
    for (const e of pal) S.pal.push({ name: str(e.Name), props: propsOf(e.Properties) });
    const n = b.sx * b.sy * b.sz, bits = Math.max(2, Math.ceil(Math.log2(pal.length))), u = b.g.BlockStates.u32, mask = bits >= 32 ? -1 : (1 << bits) - 1, W = u.length;
    for (let i = 0; i < n; i++) {
      const gp = i * bits, wd = gp >>> 5, o = gp & 31;
      let v = u[wd ^ 1] >>> o;
      if (o + bits > 32 && wd + 1 < W) v |= u[(wd + 1) ^ 1] << (32 - o);
      v &= mask;
      const x = i % b.sx, z = Math.floor(i / b.sx) % b.sz, y = Math.floor(i / (b.sx * b.sz));
      const gx = b.bx - x0 + x, gy = b.by - y0 + y, gz = b.bz - z0 + z, gi = gx + gz * w + gy * w * l;
      if (pal[v] && String(pal[v].Name) === 'minecraft:air' && S.idx[gi] !== VOID) continue;   // regions may overlap: air never erases
      S.idx[gi] = base + v;
    }
    for (const be of b.g.TileEntities || []) { const gi = (b.bx - x0 + be.x) + (b.bz - z0 + be.z) * w + (b.by - y0 + be.y) * w * l; S.bes.set(gi, be); }
    S.entities.push(...(b.g.Entities || []));
  }
  return S;
}

// ---------- transforms ----------
const FACES = ['north', 'east', 'south', 'west'];
// rot: clockwise quarter turns seen from above; mirror: flip x (east <-> west) before turning
export function transformProps(props, rot, mirror) {
  const p = Object.assign({}, props);
  if (mirror) {
    if (p.facing === 'east') p.facing = 'west'; else if (p.facing === 'west') p.facing = 'east';
    if (p.rotation !== undefined) p.rotation = String((16 - +p.rotation) & 15);
    if (p.hinge) p.hinge = p.hinge === 'left' ? 'right' : 'left';
    if (p.shape) p.shape = p.shape.replace(/left|right/, s => s === 'left' ? 'right' : 'left');
    if (p.east !== undefined || p.west !== undefined) [p.east, p.west] = [p.west, p.east];
  }
  rot &= 3;
  if (rot) {
    const fi = FACES.indexOf(p.facing);
    if (fi >= 0) p.facing = FACES[(fi + rot) & 3];
    if (p.rotation !== undefined) p.rotation = String((+p.rotation + rot * 4) & 15);
    if ((rot & 1) && (p.axis === 'x' || p.axis === 'z')) p.axis = p.axis === 'x' ? 'z' : 'x';
    if (p.north !== undefined || p.east !== undefined) {
      const sides = FACES.map(f => p[f]);
      FACES.forEach((f, i) => { if (sides[(i - rot + 4) & 3] !== undefined) p[f] = sides[(i - rot + 4) & 3]; });
    }
  }
  return p;
}
// size after rotation
export const turnedSize = (S, rot) => (rot & 1) ? [S.l, S.h, S.w] : [S.w, S.h, S.l];
// local (x, z) of the source -> placed (x, z) for rot / mirror
export function turnXZ(S, x, z, rot, mirror) {
  if (mirror) x = S.w - 1 - x;
  switch (rot & 3) {
    case 0: return [x, z];
    case 1: return [S.l - 1 - z, x];
    case 2: return [S.w - 1 - x, S.l - 1 - z];
    default: return [z, S.w - 1 - x];
  }
}
// palette -> our ids for one transform (cached on the structure)
export function mappedPalette(S, rot = 0, mirror = false) {
  const k = rot + (mirror ? 4 : 0);
  S._maps ||= [];
  if (S._maps[k]) return S._maps[k];
  const ids = new Int32Array(S.pal.length), unmapped = new Map();
  S.pal.forEach((e, i) => {
    const n = e.name.replace(/^minecraft:/, '');
    if (n === 'structure_void') { ids[i] = VOID; return; }
    const m = mapState(e.name.includes(':') ? e.name : 'minecraft:' + e.name, transformProps(e.props, rot, mirror));
    ids[i] = m.id;
    if (m.foreign) unmapped.set(e.name, (unmapped.get(e.name) || 0) + 1);
  });
  return (S._maps[k] = { ids, unmapped });
}
// every block to set: [x, y, z, id] in world coordinates with the structure's min corner at (ox, oy, oz).
// keepAir: false skips air (a building pasted into a hill keeps the hill inside it)
export function placeList(S, ox, oy, oz, { rot = 0, mirror = false, keepAir = true } = {}) {
  const { ids } = mappedPalette(S, rot, mirror), out = [];
  const { w, h, l } = S;
  for (let y = 0; y < h; y++) for (let z = 0; z < l; z++) for (let x = 0; x < w; x++) {
    const p = S.idx[x + z * w + y * w * l]; if (p === VOID) continue;
    const id = ids[p]; if (id === VOID || (!keepAir && id === 0)) continue;
    const [tx, tz] = turnXZ(S, x, z, rot, mirror);
    out.push([ox + tx, oy + y, oz + tz, id]);
  }
  return out;
}
// block entities (chests, signs...) of a placed structure: [key, record, kind] like the world importer
export function placedBlockEntities(S, dim, ox, oy, oz, { rot = 0, mirror = false } = {}) {
  const { w, l } = S, out = [], decorAt = new Map();
  const { ids } = mappedPalette(S, rot, mirror);
  for (const [i, nbt] of S.bes) {
    const x = i % w, z = Math.floor(i / w) % l, y = Math.floor(i / (w * l));
    const [tx, tz] = turnXZ(S, x, z, rot, mirror);
    const wx = ox + tx, wy = oy + y, wz = oz + tz;
    const p = S.idx[i]; const st = p >= 0 ? S.pal[p] : null;
    if (st) { const m = mapState(st.name.includes(':') ? st.name : 'minecraft:' + st.name, transformProps(st.props, rot, mirror)); if (m.decor) decorAt.set(`${dim}:${wx},${wy},${wz}`, m.decor); }
    const r = convertBlockEntity(Object.assign({}, nbt, { x: wx, y: wy, z: wz }), dim, decorAt);
    if (r) out.push(r);
    void ids;
  }
  return out;
}
export function structureStats(S) {
  let blocks = 0, foreign = 0;
  const { ids, unmapped } = mappedPalette(S, 0, false), cnt = new Int32Array(S.pal.length);
  for (const p of S.idx) if (p >= 0) cnt[p]++;
  S.pal.forEach((e, i) => { if (ids[i] > 0) { blocks += cnt[i]; } if (unmapped.has(e.name)) foreign += cnt[i]; });
  return { blocks, foreign, coverage: blocks ? 1 - foreign / blocks : 1, unmapped: [...unmapped.keys()] };
}
export { VOID, LongArray };
