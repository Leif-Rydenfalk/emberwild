// The import pipeline: a classic world folder (or zip) -> Emberwild world pieces. Streams one region
// file at a time (memory stays at one region plus one batch of column records), so a 5,000-chunk
// world imports without holding the world in memory. Runs in the import worker; pure enough for node.
//
//   const r = await importWorld(files, { sink, onProgress })
//   files: [{ path, size, read(): Promise<Uint8Array> }]   (folder File list or zipEntries())
//   sink:  async (rows) => {}   rows: [[dim, cx, cz, columnRecord]] (IndexedDB in the browser)
//   r: { level, player, cols: [Int32Array x3], be: {key: rec}, decor: [[key, rec]], stats }
import { readNBT } from './nbt.js';
import { unpackAny } from './inflate.js';
import { regionIndex, chunkBytes, parseRegionName } from './anvil.js';
import { decodeChunk } from './chunk.js';
import { columnRecord } from './store.js';
import { readLevel, convertPlayer, convertBlockEntity, convertEntity, DY, itemStats } from './level.js';
import { stats as mapStats, itemStats as mapItemStats, mapState, resetStats } from './blockmap.js';
import { BLOCKS, BY_NAME } from '../blocks.js';
import { isGround, isBuilt } from './blend.js';
const BL = BLOCKS;

const ENTITY_DIRS = [['entities', 0], ['DIM-1/entities', 1], ['DIM1/entities', 2]];
const REGION_DIRS = [['region', 0], ['DIM-1/region', 1], ['DIM1/region', 2], ['dimensions/minecraft/overworld/region', 0], ['dimensions/minecraft/the_nether/region', 1], ['dimensions/minecraft/the_end/region', 2]];

export function findWorld(files) {
  const lv = files.filter(f => /(^|\/)level\.dat$/.test(f.path)).sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];
  const root = lv ? lv.path.slice(0, -'level.dat'.length) : '';
  const regions = [], entityRegions = [];
  for (const f of files) {
    if (!f.path.startsWith(root)) continue;
    const rel = f.path.slice(root.length), slash = rel.lastIndexOf('/'), dir = rel.slice(0, slash);
    const rn = parseRegionName(rel.slice(slash + 1));
    if (!rn || !/\.mca$/.test(rel)) continue;
    const d = REGION_DIRS.slice().sort((a, b) => b[0].length - a[0].length).find(([p]) => dir === p || dir.endsWith('/' + p));
    if (d) { regions.push({ file: f, dim: d[1], ...rn }); continue; }
    const de = ENTITY_DIRS.slice().sort((a, b) => b[0].length - a[0].length).find(([p]) => dir === p || dir.endsWith('/' + p));
    if (de) entityRegions.push({ file: f, dim: de[1], ...rn });
  }
  const ext = new Map();
  for (const f of files) { const m = /(^|\/)(DIM-1\/|DIM1\/)?region\/c\.(-?\d+)\.(-?\d+)\.mcc$/.exec(f.path); if (m) ext.set((m[2] === 'DIM-1/' ? 1 : m[2] === 'DIM1/' ? 2 : 0) + '|' + m[3] + ',' + m[4], f); }
  const players = files.filter(f => f.path.startsWith(root + 'playerdata/') && f.path.endsWith('.dat'));
  return { level: lv, root, regions, entityRegions, ext, players };
}

// options beyond sink / onProgress:
//   radius       import only chunks within this many blocks of the player (their realm; the nether scaled by 1/8,
//                the end around its centre, at least 512) - Infinity = everything
//   resume       parts of an earlier run of this import (onRegion results): their regions are skipped and merged
//   onRegion     (key, part) after every region: what that region added, so an interrupted import can resume
export async function importWorld(files, { sink, onProgress = () => {}, batch = 64, keepUnfinished = false, radius = Infinity, resume = [], onRegion = null } = {}) {
  const t0 = Date.now();
  resetStats(); itemStats.stacks = 0; itemStats.curios = 0;
  const W = findWorld(files);
  if (!W.level && !W.regions.length) throw new Error('No world found: drop the world folder (the one holding level.dat) or a .zip of it.');
  const level = W.level ? readLevel(readNBT(unpackAny(await W.level.read())).value) : readLevel({});
  let pdata = level.player;
  if (!pdata && W.players.length) { const f = W.players.sort((a, b) => b.size - a.size)[0]; pdata = readNBT(unpackAny(await f.read())).value; }
  const imported = pdata ? convertPlayer(pdata, level.mode) : null;
  // the area to take: around the player (in blocks of the realm they stand in), else the spawn
  const home = imported ? { dim: imported.dim, x: imported.player.pos[0], z: imported.player.pos[2] } : { dim: 0, x: level.spawn[0], z: level.spawn[2] };
  const hx = home.dim === 1 ? home.x * 8 : home.x, hz = home.dim === 1 ? home.z * 8 : home.z;   // overworld coordinates
  const AREA = [{ x: hx, z: hz, r: radius }, { x: hx / 8, z: hz / 8, r: radius / 8 }, { x: 0, z: 0, r: Math.max(512, radius) }];
  const wanted = (dim, cx, cz) => { const a = AREA[dim]; return !isFinite(a.r) || Math.hypot(cx * 16 + 8 - a.x, cz * 16 + 8 - a.z) <= a.r + 12; };
  const regionWanted = (R) => { const a = AREA[R.dim]; if (!isFinite(a.r)) return true; const x0 = R.rx * 512, z0 = R.rz * 512, dx = Math.max(x0 - a.x, 0, a.x - x0 - 512), dz = Math.max(z0 - a.z, 0, a.z - z0 - 512); return Math.hypot(dx, dz) <= a.r + 16; };

  const cols = [[], [], []], be = {}, decor = [], decorKeys = new Set();
  const addDecor = (k, r) => { decor.push([k, r]); decorKeys.add(k); };
  const anchors = [];   // [dim, x, y, z, anchor]: decor anchor blocks for frames and paintings (entities, placed as edits)
  const addEntity = (e, dim, dv) => { const r = convertEntity(e, dim, dv, DY[dim]); if (!r || decorKeys.has(r.key)) return; addDecor(r.key, r.rec); anchors.push([dim, ...r.at]); st.frames++; };
  const st = { chunks: 0, skipped: 0, errors: 0, regions: W.regions.length, blocks: 0, foreign: 0, bytes: 0, sections: 0, waterlogged: 0, signs: 0, containers: 0, frames: 0, firstError: null };
  const hms = new Map();   // 'dim|cx,cz' -> heightmap of an imported column (for the blend band; edges kept at the end)
  // parts of an interrupted run: merged first, their regions skipped
  const doneRegions = new Set();
  for (const [key, part] of resume) { doneRegions.add(key); mergePart(part, { cols, be, addDecor, decorKeys, anchors, st, hms }); }
  const regionKey = R => R.dim + ':' + R.rx + ',' + R.rz;
  W.regions = W.regions.filter(regionWanted);
  st.regions = W.regions.length;
  const totalBytes = W.regions.reduce((a, r) => a + (r.file.size || 0), 0) || 1;
  let rows = [];
  const flush = async () => { if (rows.length) { const r = rows; rows = []; await sink(r); } };
  // overworld first (that is where the player usually is), then the realms
  W.regions.sort((a, b) => a.dim - b.dim || Math.hypot(a.rx, a.rz) - Math.hypot(b.rx, b.rz));
  for (const R of W.regions) {
    if (doneRegions.has(regionKey(R))) { st.bytes += R.file.size || 0; continue; }
    const mark = snapshot({ cols, decor, anchors, st, be }), regionHms = [];
    let u8;
    try { u8 = await R.file.read(); } catch (e) { st.errors++; st.firstError ??= String(e); continue; }
    const dim = R.dim, dy = DY[dim];
    for (const e of regionIndex(u8)) {
      if (!wanted(dim, R.rx * 32 + e.lx, R.rz * 32 + e.lz)) continue;
      let dec;
      try {
        const ext = W.ext.get(dim + '|' + (R.rx * 32 + e.lx) + ',' + (R.rz * 32 + e.lz));
        const extBytes = ext ? await ext.read() : null;
        const raw = chunkBytes(u8, e, extBytes ? () => extBytes : null);
        if (!raw) { st.skipped++; continue; }
        dec = decodeChunk(readNBT(raw).value, { dy, keepUnfinished });
      } catch (err) { st.errors++; st.firstError ??= String(err && err.message || err); continue; }
      if (!dec) { st.skipped++; continue; }
      const cx = dec.cx ?? R.rx * 32 + e.lx, cz = dec.cz ?? R.rz * 32 + e.lz;
      dec.cx = cx; dec.cz = cz;
      st.chunks++; st.blocks += dec.blocks; st.foreign += dec.foreign; st.sections += dec.secs.length; st.waterlogged += dec.wl.length;
      cols[dim].push(cx, cz);
      rows.push([dim, cx, cz, columnRecord(dec)]);
      const hm = heightmap(dec); hms.set(dim + '|' + cx + ',' + cz, hm); regionHms.push([dim, cx, cz, hm]);
      const decorAt = new Map();
      for (const [x, y, z, d] of dec.decor) {
        const key = `${dim}:${x},${y},${z}`;
        decorAt.set(key, d);
        if (d.kind === 'pot') addDecor(key, { kind: 'pot', plant: potPlant(d.plant) });
      }
      for (const b of dec.bes) {
        const r = convertBlockEntity(b, dim, decorAt);
        if (!r) continue;
        if (r[2] === 'be') { be[r[0]] = r[1]; st.containers++; } else { addDecor(r[0], r[1]); if (r[1].kind === 'sign') st.signs++; }
      }
      // banners and signs without a block entity still get a record so the anchor shows something
      for (const [key, d] of decorAt) if ((d.kind === 'banner' || d.kind === 'sign') && !decorKeys.has(key)) addDecor(key, d.kind === 'banner' ? { kind: 'banner', a: d.a, yaw: 0, item: BY_NAME.banner, banner: { base: d.color, layers: [] } } : { kind: 'sign', a: d.a, yaw: 0, item: d.item ?? BY_NAME.sign, text: ['', '', '', ''] });
      for (const ent of dec.ents) addEntity(ent, dim, dec.dv);
      if (rows.length >= batch) await flush();
    }
    st.bytes += R.file.size || u8.length;
    u8 = null;
    await flush();
    if (onRegion) await onRegion(regionKey(R), partSince(mark, { cols, decor, anchors, st, be }, regionHms));
    onProgress({ done: st.bytes / totalBytes, chunks: st.chunks, dim, ms: Date.now() - t0 });
  }
  await flush();
  // 1.17+: entities live in their own region files (only frames and paintings are taken)
  for (const R of W.entityRegions) {
    let u8; try { u8 = await R.file.read(); } catch (e) { st.errors++; continue; }
    for (const e of regionIndex(u8)) {
      try { const raw = chunkBytes(u8, e, null); if (!raw) continue; const root = readNBT(raw).value; for (const ent of root.Entities || []) addEntity(ent, R.dim, root.DataVersion ?? 9999); }
      catch (err) { st.errors++; st.firstError ??= String(err && err.message || err); }
    }
  }
  const ms = Date.now() - t0;
  const unmapped = [...mapStats.unmapped].sort((a, b) => b[1] - a[1]);
  const stats = Object.assign(st, {
    ms, chunksPerSec: st.chunks / Math.max(0.001, ms / 1000), coverage: st.blocks ? 1 - st.foreign / st.blocks : 1,
    states: mapStats.states, unmappedStates: unmapped, unmappedItems: [...mapItemStats.unmapped], curios: itemStats.curios, stacks: itemStats.stacks,
  });
  return { level, imported, cols: cols.map(a => Int32Array.from(a)), be, decor, anchors, stats, edges: edgeColumns(cols, hms), coarse: coarseSummary(cols[0], hms), area: { radius, home } };
}

// ---------- resume: what one region added ----------
const STAT_KEYS = ['chunks', 'skipped', 'errors', 'blocks', 'foreign', 'sections', 'waterlogged', 'signs', 'containers', 'frames'];
function snapshot({ cols, decor, anchors, st, be }) {
  return { cols: cols.map(a => a.length), decor: decor.length, anchors: anchors.length, st: Object.fromEntries(STAT_KEYS.map(k => [k, st[k]])), be: new Set(Object.keys(be)), unmapped: new Map(mapStats.unmapped) };
}
function partSince(m, { cols, decor, anchors, st, be }, hms) {
  const un = [];
  for (const [k, v] of mapStats.unmapped) if (v !== (m.unmapped.get(k) || 0)) un.push([k, v - (m.unmapped.get(k) || 0)]);
  return {
    cols: cols.map((a, d) => Int32Array.from(a.slice(m.cols[d]))), decor: decor.slice(m.decor), anchors: anchors.slice(m.anchors),
    be: Object.fromEntries(Object.keys(be).filter(k => !m.be.has(k)).map(k => [k, be[k]])),
    st: Object.fromEntries(STAT_KEYS.map(k => [k, st[k] - m.st[k]])), unmapped: un, hms,
  };
}
function mergePart(p, { cols, be, addDecor, decorKeys, anchors, st, hms }) {
  p.cols.forEach((a, d) => cols[d].push(...a));
  Object.assign(be, p.be);
  for (const [k, r] of p.decor) if (!decorKeys.has(k)) addDecor(k, r);
  anchors.push(...p.anchors);
  for (const k of STAT_KEYS) st[k] += p.st[k] || 0;
  for (const [k, v] of p.unmapped || []) mapStats.unmapped.set(k, (mapStats.unmapped.get(k) || 0) + v);
  for (const [d, cx, cz, hm] of p.hms || []) hms.set(d + '|' + cx + ',' + cz, hm);
}

// ---------- heightmaps and the columns at the edge of the import (src/mcimport/blend.js uses them) ----------
// per (x, z): h = highest ground block (solid, not leaves, logs or plants), s = its id, w = water surface above it or
// -32768, b = 1 where a player build stands (a built block at or above the ground)
export function heightmap(dec) {
  const h = new Int16Array(256).fill(-32768), sfc = new Uint16Array(256), w = new Int16Array(256).fill(-32768), bt = new Uint8Array(256);
  const secs = dec.secs.slice().sort((a, b) => b.cy - a.cy);
  let left = 256;
  for (const { cy, sec } of secs) {
    if (sec.d === null && sec.id === 0) continue;
    for (let ly = 15; ly >= 0 && left; ly--) for (let c = 0; c < 256; c++) {
      if (h[c] !== -32768) continue;
      const id = sec.get(c + (ly << 8)); if (!id) continue;
      const y = cy * 16 + ly;
      if (isBuilt(id)) bt[c] = 1;
      if (isWater(id)) { if (w[c] === -32768) w[c] = y; continue; }
      if (isGround(id)) { h[c] = y; sfc[c] = id; left--; }
    }
    if (!left) break;
  }
  return { h, s: sfc, w, b: bt };
}
const isWater = id => { const d = BL[id]; return !!d && (d.fluid === 'water' || (d.liquid && !/lava/.test(d.name))); };
// one record per overworld chunk for far terrain (LOD) over the whole import: the median ground height, the most
// common ground block and the median water surface (-1 when most of the chunk is dry)
export function coarseSummary(cols0, hms) {
  const n = cols0.length >> 1, out = { cols: Int32Array.from(cols0), h: new Int16Array(n), top: new Uint16Array(n), w: new Int16Array(n) };
  const hs = [], ws = [], cnt = new Map();
  for (let k = 0; k < n; k++) {
    const hm = hms.get('0|' + cols0[2 * k] + ',' + cols0[2 * k + 1]);
    hs.length = 0; ws.length = 0; cnt.clear();
    if (hm) for (let i = 0; i < 256; i++) {
      if (hm.h[i] !== -32768) { hs.push(hm.h[i]); cnt.set(hm.s[i], (cnt.get(hm.s[i]) || 0) + 1); }
      if (hm.w[i] !== -32768) ws.push(hm.w[i]);
    }
    hs.sort((a, b) => a - b); ws.sort((a, b) => a - b);
    let top = 0, best = -1; for (const [id, c] of cnt) if (c > best) { best = c; top = id; }
    out.h[k] = hs.length ? hs[hs.length >> 1] : -32768; out.top[k] = top; out.w[k] = ws.length > 128 ? ws[ws.length >> 1] : -1;
  }
  return out;
}
export function edgeColumns(cols, hms) {
  const out = [];
  cols.forEach((a, dim) => {
    const set = new Set(); for (let i = 0; i < a.length; i += 2) set.add(a[i] + ',' + a[i + 1]);
    for (let i = 0; i < a.length; i += 2) {
      const cx = a[i], cz = a[i + 1];
      if (set.has((cx + 1) + ',' + cz) && set.has((cx - 1) + ',' + cz) && set.has(cx + ',' + (cz + 1)) && set.has(cx + ',' + (cz - 1))) continue;
      const hm = hms.get(dim + '|' + cx + ',' + cz); if (hm) out.push({ dim, cx, cz, h: hm.h, s: hm.s, w: hm.w, b: hm.b });
    }
  });
  return out;
}
const POT_PLANT = { dandelion: 'yellow_flower', poppy: 'red_flower', oak_sapling: 'oak_sapling', birch_sapling: 'birch_sapling', spruce_sapling: 'pine_sapling', fern: 'fern', dead_bush: 'dead_bush', cactus: 'cactus', red_mushroom: 'red_mushroom', brown_mushroom: 'brown_mushroom', azure_bluet: 'bluebell', oxeye_daisy: 'meadow_daisy' };
function potPlant(n) {
  const our = POT_PLANT[n];
  if (our && BY_NAME[our] !== undefined) return BY_NAME[our];
  const m = mapState(n, {});
  return m.foreign || !BLOCKS[m.id] ? null : m.id;
}
