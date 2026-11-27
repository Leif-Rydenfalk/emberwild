// One classic chunk (decoded NBT) -> Emberwild 16^3 sections with our block ids.
// Formats:
//   1.18+  root.sections[].block_states { palette, data }, y from -64, root.block_entities
//   1.13-1.17  root.Level.Sections[] { Palette, BlockStates }, root.Level.TileEntities;
//          BlockStates are packed across long boundaries before 1.16 (DataVersion < 2529)
//          and without spanning from 1.16 on
//   <=1.12 root.Level.Sections[] { Blocks, Add, Data } numeric ids (legacy.js)
// Voxel order inside a section is x + z*16 + y*256 in both games.
import { buildSection, Section } from '../chunkstore.js';
import { mapState } from './blockmap.js';
import { legacyState } from './legacy.js';

const NO_SPAN_FROM = 2529;   // 20w17a (1.16)
const DONE = /^(minecraft:)?(full|postprocessed|fullchunk|spawn|heightmaps|light|initialize_light|features)$/;

// unpack `n` palette indices from a LongArray into out (Uint16Array). The longs are seen as one bit
// stream of 32-bit words [lo0, hi0, lo1, hi1, ...] (LongArray keeps [hi, lo] pairs, so word w is u[w ^ 1]).
// bits per entry: max(4, ceil(log2(palette size))); if the array length disagrees (odd writers), the
// width implied by the length wins.
export function unpackIndices(longs, n, spanning, out, palLen = 0) {
  const L = longs.length;
  if (!L) { out.fill(0, 0, n); return out; }
  const u = longs.u32;
  let bits = palLen ? Math.max(4, Math.ceil(Math.log2(palLen))) : 0;
  const expect = b => spanning ? Math.ceil(n * b / 64) : Math.ceil(n / Math.floor(64 / b));
  if (!bits || expect(bits) !== L) bits = spanning ? Math.round(L * 64 / n) : Math.floor(64 / Math.ceil(n / L));
  const mask = (1 << bits) - 1, W = u.length;
  if (!spanning) {   // aligned: walk each long once
    const per = Math.floor(64 / bits);
    for (let li = 0, i = 0; li < L && i < n; li++) {
      const hi = u[li << 1], lo = u[(li << 1) | 1];
      for (let k = 0, off = 0; k < per && i < n; k++, off += bits) {
        out[i++] = (off + bits <= 32 ? lo >>> off : off >= 32 ? hi >>> (off - 32) : (lo >>> off) | (hi << (32 - off))) & mask;
      }
    }
    return out;
  }
  for (let i = 0, gp = 0; i < n; i++, gp += bits) {
    const w = gp >>> 5, o = gp & 31;
    let v = u[w ^ 1] >>> o;
    if (o + bits > 32 && w + 1 < W) v |= u[(w + 1) ^ 1] << (32 - o);
    out[i] = v & mask;
  }
  return out;
}

const IDX = new Uint16Array(4096), FLAT = new Uint16Array(4096);
const props = (p) => {
  if (!p) return {};
  const o = {};
  for (const k in p) o[k] = String(p[k]);
  return o;
};

// root: the chunk's NBT root compound. dy: y shift in blocks (multiple of 16). Returns null for
// chunks that are not finished generating.
export function decodeChunk(root, { dy = 0, keepUnfinished = false } = {}) {
  const dv = root.DataVersion ?? 0;
  const L = root.Level || root;
  const status = L.Status ?? L.status;
  if (!keepUnfinished) {
    if (status !== undefined && !DONE.test(String(status))) return null;
    if (status === undefined && L.TerrainPopulated === 0) return null;
  }
  const cx = L.xPos, cz = L.zPos;
  const sections = root.sections || L.Sections || L.sections || [];
  const spanning = dv < NO_SPAN_FROM;
  const out = { cx, cz, dv, secs: [], wl: [], decor: [], bes: [], lo: Infinity, hi: -Infinity, foreign: 0, blocks: 0 };
  const dcy = dy >> 4;
  for (const s of sections) {
    const Y = s.Y ?? s.y;
    if (Y === undefined) continue;
    const cy = Y + dcy;
    let pal;
    const bs = s.block_states;
    const palette = bs ? bs.palette : s.Palette;
    if (palette) {
      const data = bs ? bs.data : s.BlockStates;
      pal = palette.map(e => mapState(e.Name, props(e.Properties)));
      if (pal.length === 1 || !data || !data.length) {
        const m = pal[0];
        if (m.wl || m.decor || m.foreign) { IDX.fill(0); flags(out, cy, pal, IDX); } else if (m.id) out.blocks += 4096;
        push(out, cy, null, m.id);
        continue;
      }
      unpackIndices(data, 4096, spanning, IDX, pal.length);
      for (let i = 0; i < 4096; i++) { const p = IDX[i]; FLAT[i] = p < pal.length ? pal[p].id : 0; }
      flags(out, cy, pal, IDX);
      push(out, cy, FLAT, null);
    } else if (s.Blocks) {
      legacySection(s, FLAT, out, cy);
      push(out, cy, FLAT, null);
    }   // else a light-only section (1.14-1.17 Y=-1 / 16)
  }
  const bes = root.block_entities || L.TileEntities || [];
  for (const b of bes) if (b && b.y !== undefined) { b.y += dy; out.bes.push(b); }
  out.ents = L.Entities || [];   // <= 1.16 keeps entities in the chunk (1.17+: entities/ region files)
  return out;
}
function push(out, cy, flat, uniform) {
  out.secs.push({ cy, sec: flat ? buildSection(flat, 0) : new Section(uniform) });
  if (cy < out.lo) out.lo = cy;
  if (cy > out.hi) out.hi = cy;
}
// block counts, foreign counts, waterlogged cells and decor anchors (signs, banners, pots)
function flags(out, cy, pal, idx) {
  let special = false;
  for (const m of pal) if (m.wl || m.decor || m.foreign) { special = true; break; }
  if (!special) { let n = 0; for (let i = 0; i < 4096; i++) if (pal[idx[i]]?.id) n++; out.blocks += n; return; }
  const by = cy << 4, bx = out.cx << 4, bz = out.cz << 4;
  for (let i = 0; i < 4096; i++) {
    const m = pal[idx[i]]; if (!m) continue;
    if (m.id) out.blocks++;
    if (m.foreign) out.foreign++;
    if (m.wl) out.wl.push([bx + (i & 15), by + (i >> 8), bz + ((i >> 4) & 15)]);
    if (m.decor) out.decor.push([bx + (i & 15), by + (i >> 8), bz + ((i >> 4) & 15), m.decor]);
  }
}

const LEG = new Map();
function legacySection(s, flat, out, cy) {
  const B = s.Blocks, A = s.Add, Dt = s.Data;
  const pal = [], slot = new Map(), idx = IDX;
  for (let i = 0; i < 4096; i++) {
    let id = B[i] & 255;
    if (A) id |= ((A[i >> 1] >> ((i & 1) * 4)) & 15) << 8;
    const data = Dt ? (Dt[i >> 1] >> ((i & 1) * 4)) & 15 : 0;
    const key = (id << 4) | data;
    let p = slot.get(key);
    if (p === undefined) {
      let m = LEG.get(key);
      if (!m) { const st = legacyState(id, data); m = mapState(st.name, st.props); LEG.set(key, m); }
      p = pal.length; pal.push(m); slot.set(key, p);
    }
    idx[i] = p; flat[i] = pal[p].id;
  }
  flags(out, cy, pal, idx);
}
