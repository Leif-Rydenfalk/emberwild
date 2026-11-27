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

export async function importWorld(files, { sink, onProgress = () => {}, batch = 64, keepUnfinished = false } = {}) {
  const t0 = Date.now();
  resetStats(); itemStats.stacks = 0; itemStats.curios = 0;
  const W = findWorld(files);
  if (!W.level && !W.regions.length) throw new Error('No world found: drop the world folder (the one holding level.dat) or a .zip of it.');
  const level = W.level ? readLevel(readNBT(unpackAny(await W.level.read())).value) : readLevel({});
  let pdata = level.player;
  if (!pdata && W.players.length) { const f = W.players.sort((a, b) => b.size - a.size)[0]; pdata = readNBT(unpackAny(await f.read())).value; }
  const imported = pdata ? convertPlayer(pdata, level.mode) : null;

  const cols = [[], [], []], be = {}, decor = [], decorKeys = new Set();
  const addDecor = (k, r) => { decor.push([k, r]); decorKeys.add(k); };
  const anchors = [];   // [dim, x, y, z, anchor]: decor anchor blocks for frames and paintings (entities, placed as edits)
  const addEntity = (e, dim, dv) => { const r = convertEntity(e, dim, dv, DY[dim]); if (!r || decorKeys.has(r.key)) return; addDecor(r.key, r.rec); anchors.push([dim, ...r.at]); st.frames++; };
  const st = { chunks: 0, skipped: 0, errors: 0, regions: W.regions.length, blocks: 0, foreign: 0, bytes: 0, sections: 0, waterlogged: 0, signs: 0, containers: 0, frames: 0, firstError: null };
  const totalBytes = W.regions.reduce((a, r) => a + (r.file.size || 0), 0) || 1;
  let rows = [];
  const flush = async () => { if (rows.length) { const r = rows; rows = []; await sink(r); } };
  // overworld first (that is where the player usually is), then the realms
  W.regions.sort((a, b) => a.dim - b.dim || Math.hypot(a.rx, a.rz) - Math.hypot(b.rx, b.rz));
  for (const R of W.regions) {
    let u8;
    try { u8 = await R.file.read(); } catch (e) { st.errors++; st.firstError ??= String(e); continue; }
    const dim = R.dim, dy = DY[dim];
    for (const e of regionIndex(u8)) {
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
  return { level, imported, cols: cols.map(a => Int32Array.from(a)), be, decor, anchors, stats };
}
const POT_PLANT = { dandelion: 'yellow_flower', poppy: 'red_flower', oak_sapling: 'oak_sapling', birch_sapling: 'birch_sapling', spruce_sapling: 'pine_sapling', fern: 'fern', dead_bush: 'dead_bush', cactus: 'cactus', red_mushroom: 'red_mushroom', brown_mushroom: 'brown_mushroom', azure_bluet: 'bluebell', oxeye_daisy: 'meadow_daisy' };
function potPlant(n) {
  const our = POT_PLANT[n];
  if (our && BY_NAME[our] !== undefined) return BY_NAME[our];
  const m = mapState(n, {});
  return m.foreign || !BLOCKS[m.id] ? null : m.id;
}
