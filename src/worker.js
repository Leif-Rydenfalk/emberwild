// Chunk worker: cubic chunks. The unit is a 16^3 section keyed (dim, cx, cy, cz) with cy any
// integer - there is no world height or depth. The worker generates sections (worldgen
// generateSection, or slices of the legacy column generator), lights and meshes them one at a time
// and sends the main thread one merged mesh per column made of exactly the sections it asked for.
//   - all-air sections and sections buried in opaque/uniform neighbours are never meshed;
//   - light (sky + RGB block light, light.js) is computed over the section plus a margin wide
//     enough for light to cross section borders; sky light enters from a per-column vertical beam
//     computed top-down from the column's sky top (highest generated or placed blocks), so caves
//     with no opening stay dark no matter how deep;
//   - every section mesh is cached, so an edit re-meshes only the sections it can reach and a
//     section whose light did not change keeps its mesh.
// The main thread owns edits and sends them here.
import { SITE_RULES } from './siterules.js';
import * as W from './worldgen.js';
import { registerShapes, resolveShape, shapeTables, SHAPES, IS_CONNECT } from './shapes.js';   // fences, walls, panes, stair corners, door hinges (boxes from src/connect.js)
import { BLOCKS, BY_NAME, registerBlock } from './blocks.js';
import { COLS, ATLAS_ROWS, registerTextureVariants, variantTables } from './textures.js';
const ROWS = ATLAS_ROWS || COLS;   // atlas rows: v divides by ROWS, u by COLS
import { Column, Section, SV, sectionFrom, secKey } from './chunkstore.js';
import { lightTables, skyLight, blockLight } from './light.js';
import * as core from './core/core.js';
import { genLoad } from './core/genwasm.js';
import { faceTile, rotuv, setTileMap, mapTile } from './core/mesh-js.js';
import { TEX } from './blocks.js';
import { registerOrientations } from './orient.js';
import { ImportedSource, colKey } from './mcimport/store.js';
import { importSource } from './mcimport/blend.js';
import { applyModgen, hasModgen, loadModgen, unloadModgen, MODGEN_OFF } from './modgen.js';   // mod worldgen features and structures (src/mods.js sends their source)
import { TP } from './terrain/params.js';
import { onTownPlan } from './structgen/town.js';
import { townPieceCells } from './villagers/townpiece.js';
import { GenCache } from './gencache.js';   // IndexedDB cache of generated sections (seed + GEN_VERSION + build)
let GC = null;   // the folk rebuilding a fallen town ask here (src/villagers/routes.js)
// towns this worker planned while generating: the compact record goes to the main thread once (world.js 'town' ->
// structures.js acceptTownRecord), so the main thread never plans a town itself (villagers, economy, maps)
const TOWN_SENT = new Set();
onTownPlan((site, town, seed) => { const k = seed + ':' + site.id; if (TOWN_SENT.has(k)) return; TOWN_SENT.add(k); const m = { t: 'town', id: site.id, seed, town }; postMessage(m); GC?.putTown(m); });

// terrain imported from a classic world (src/mcimport): full sections per column from IndexedDB,
// prefetched for the 3x3 columns around a job before it runs; null for generated worlds
let IMP = null;
const pinned = [new Map(), new Map(), new Map()];   // secKey -> Section.toMsg(): full sections stored around the player's places
const wlSent = new Set();

// Rust/WASM kernels (core/): light flood + section mesher, byte-identical to the JS below.
// CORE = wasm in use. LV = light-volume rendering: opaque cube faces are greedy-merged by tile and
// lit in the shader from a per-section 20^3 light/occupancy volume (stepped light, texel AO).
let CORE = false, coreReady = null, coreSettled = true, LV = false;

// startup phases (ms since this worker started), reported to main as { t: 'boot' }
const BOOT = { modules: Math.round(performance.now()) };
const bootMark = (k) => { if (BOOT[k] === undefined) BOOT[k] = Math.round(performance.now()); };
const bootSend = () => postMessage({ t: 'boot', boot: { ...BOOT } });
// first minute: a heartbeat with progress, so a stalled start shows where it is stuck
const PROG = { gens: 0, genMs: 0, meshes: 0, jobs: 0, at: '' };
const hb = setInterval(() => { BOOT.prog = { ...PROG, genMs: Math.round(PROG.genMs), t: Math.round(performance.now()) }; bootSend(); if (performance.now() > 90000) clearInterval(hb); }, 2000);
hb.unref?.();   // node tests: never keeps the process alive
// session stats, every 10 s to main (world.js perfSample): what a worker holds and how fast it works, so growth over
// a session shows in the perf samples (secs / bytes / queue sizes stay flat when nothing leaks)
const JST = { jobs: 0, ms: 0, secMs: 0, nsec: 0, genMs: 0, gens: 0, merges: 0, mergeMs: 0 };
function postStat() {
  let sm = 0; for (const d of secs) for (const e of d.values()) if (e.sm) sm++;
  const held = [0, 0, 0, 0, 0], meshedBy = [0, 0, 0, 0, 0];
  if (gen) for (const e of secs[curDim].values()) { const b = depthBucket(curDim, e.cx, e.cy, e.cz); held[b]++; if (e.sm) meshedBy[b]++; }
  let ed = 0; for (const d of edits) ed += d.size;
  let pin = 0; for (const d of pinned) pin += d.size;
  let cl = 0; for (const d of colLists) cl += d.size;
  const heap = globalThis.performance?.memory?.usedJSHeapSize;
  postMessage({ t: 'wstat', s: { secs: secs[curDim].size, meshed: sm, mb: Math.round(memBytes / 1e6), heapMB: heap ? Math.round(heap / 1048576) : null, pending: pending.length, limbo: limbo.size,
    edits: ed, pinned: pin, colLists: cl, cols: cols[curDim].size, decoded: decoded.size, genCols: genCols[curDim].size, wlog: wlog[curDim].size,
    depth: { held, meshed: meshedBy, gen: GEN_DEPTH.n.slice(), genMs: GEN_DEPTH.ms.map(Math.round) },   // [above, surface, -1..-3, -4..-8, deeper] sections
    genColsLRU: gen?._cols?.size ?? null, surf: gen?._surfCache?.size ?? null, ...WSTAT,
    jobs: JST.jobs, jobMs: JST.jobs ? +(JST.ms / JST.jobs).toFixed(1) : 0, secMs: JST.nsec ? +(JST.secMs / JST.nsec).toFixed(2) : 0, nsec: JST.nsec,
    genMs: JST.gens ? +(JST.genMs / JST.gens).toFixed(2) : 0, gens: JST.gens, mergeMs: JST.merges ? +(JST.mergeMs / JST.merges).toFixed(2) : 0,
    // generation split: ms per generated section by category, plan calls / fresh plans, first visits vs revisits
    gp: Object.fromEntries(Object.entries(GP).map(([k, v]) => [k, JST.gens ? +(v.ms / JST.gens).toFixed(2) : +v.ms.toFixed(1)])), gpMs: Object.fromEntries(Object.entries(GP).map(([k, v]) => [k, Math.round(v.ms)])),
    cache: GC ? { on: GC.on && !GC.off, ...GC.stats, fetchMs: GC.stats.fetches ? +(GC.stats.fetchMs / GC.stats.fetches).toFixed(1) : 0 } : null,
    pregen: { ...PREGEN, queued: pregenQ.length }, prewarm: { ...PREWARM, at: warmAt ? 1 : 0 },
    plan: { ...PLAN }, visit: { first: VISIT.first, firstMs: VISIT.first ? +(VISIT.firstMs / VISIT.first).toFixed(1) : 0, re: VISIT.re, reMs: VISIT.re ? +(VISIT.reMs / VISIT.re).toFixed(1) : 0 } } });
  for (const k in JST) JST[k] = 0; WSTAT.evictions = 0; WSTAT.evicted = 0; GP = {}; PLAN.calls = 0; PLAN.fresh = 0; for (const k in VISIT) VISIT[k] = 0;
}
const st = setInterval(() => { if (gen) postStat(); }, 10000); st.unref?.();
// generation profile (F3 + perf samples): the generator's own methods wrapped on this worker's instance, self time per
// category (a nested call's time counts for the callee only). Caves and the underworld run inside _slice (module
// functions), so _slice's self time is 'caves'. Plan calls slower than 1 ms count as fresh plans, the rest as reuse.
const GCAT = { genOverworld: 'terrain', _surface: 'terrain', _slope: 'terrain', _column: 'terrain', generateColumn: 'terrain', genEmber: 'terrain', genVoid: 'terrain', _skySection: 'terrain',
  _slice: 'caves', _deepSection: 'caves', _floraPass: 'flora', _plants: 'flora', _trees: 'flora', _ores: 'ores', _composePass: 'structures', prewarm: 'plan', roadRoute: 'plan' };
let GP = {}, gpStack = [];
const PLAN = { calls: 0, fresh: 0 };
function profWrap(obj, name, cat, plan = false) {
  const f = obj?.[name]; if (typeof f !== 'function' || f.__ewp) return;
  const w = function (...a) {
    const t0 = performance.now(); gpStack.push(0);
    try { return f.apply(this, a); }
    finally {
      const el = performance.now() - t0, ch = gpStack.pop(), c = GP[cat] || (GP[cat] = { ms: 0, n: 0 });
      c.ms += el - ch; c.n++;
      if (gpStack.length) gpStack[gpStack.length - 1] += el;
      if (plan) { PLAN.calls++; if (el > 1) PLAN.fresh++; }
    }
  };
  w.__ewp = true; obj[name] = w;
}
function profGen(g) {
  if (!g) return;
  for (const k in GCAT) profWrap(g, k, GCAT[k]);
  if (g.st) profWrap(g.st, 'place', 'structures');
  // plan tiles (src/plan2d tile cache): a tile already in the cache is reuse, a built one a fresh plan
  const P = g.plan, tf = P?.tile;
  if (typeof tf === 'function' && !tf.__ewp) {
    profWrap(P, 'tile', 'plan');
    const timed = P.tile;
    P.tile = function (name, tx, tz) { PLAN.calls++; if (!this.tiles?.get(name)?.has(tx * 65537 + tz)) PLAN.fresh++; return timed.call(this, name, tx, tz); };
    P.tile.__ewp = true;
  }
}
const VISIT = { first: 0, firstMs: 0, re: 0, reMs: 0 };
const LEGACY_NS = (W.WORLD_H ?? W.CH ?? 384) >> 4;   // only for slicing a column generator
let MAX_SECS = 20000;                  // LRU cap of sections kept per worker (data + cached meshes)
// and a byte cap on what those entries hold (block data, cached meshes, light grids/volumes): the count cap alone
// let a long session grow each worker to 300+ MB of cached meshes (GC pauses grew with it; session decay)
let MAX_BYTES = 160e6, memBytes = 0;
const MAX_GENCOLS = 600;              // legacy column-generator outputs kept for slicing
const BEAM_DEPTH = 64;                // sections below a column's sky top that the beam is traced

let gen = null;
const secs = [new Map(), new Map(), new Map()];      // secKey -> entry
const edits = [new Map(), new Map(), new Map()];     // secKey -> Map(localIndex -> id), player edits only
const cols = [new Map(), new Map(), new Map()];      // 'cx,cz' -> sky info
const genCols = [new Map(), new Map(), new Map()];   // legacy: 'cx,cz' -> Column
let OPQ, SHAPE, CUT, TRANS, LIQ, LVL, GRP, T, SPECIAL, LEAF, AQ;
let BEDROCK = 6, STONE = 1, WATER = 12;
const wlog = [new Map(), new Map(), new Map()];      // secKey -> Set(localIndex): waterlogged cells (fluids.js)
const editTops = [new Map(), new Map(), new Map()];  // 'cx,cz' -> highest cy holding a placed block (colInfo)
function noteEditTop(dim, cx, cy, cz) { const k = cx + ',' + cz, t = editTops[dim].get(k); if (t === undefined || cy > t) editTops[dim].set(k, cy); }
let useClock = 0;

function tables() {
  const n = Math.max(4096, BLOCKS.length);   // block id space (core/ tables are 4096 too)
  OPQ = new Uint8Array(n); SHAPE = new Uint8Array(n);
  CUT = new Uint8Array(n); TRANS = new Uint8Array(n); LIQ = new Uint8Array(n); LVL = new Uint8Array(n); GRP = new Uint8Array(n); AQ = new Uint8Array(n);
  for (const d of BLOCKS) {
    if (!d) continue;
    // fluids: flow level (0 source, 1..7 flowing, 8 falling) and group (1 water, 2 lava): faces between
    // cells of one group are culled whatever their level
    const fl = d.fluid || (d.liquid ? (/lava/.test(d.name) ? 'lava' : 'water') : '');
    GRP[d.id] = fl === 'water' ? 1 : fl === 'lava' ? 2 : 0; LVL[d.id] = d.flow || 0;
    OPQ[d.id] = d.opaque && d.shape === 'cube' ? 1 : 0;
    SHAPE[d.id] = { none: 0, cube: 1, cross: 2, boxes: 3, liquid: 4, portal: 5 }[d.shape];
    // aquatic plants (kelp, seagrass, reef fans/sprigs, sea pickles) are born waterlogged: water is drawn around them
    AQ[d.id] = d.aquatic || /^(kelp|seagrass|tall_seagrass(_top)?|sea_pickle|\w+_reef_(fan|sprig))$/.test(d.name) ? 1 : 0;
    CUT[d.id] = d.cutout ? 1 : 0; TRANS[d.id] = d.translucent ? 1 : 0; LIQ[d.id] = d.liquid ? 1 : 0;
  }
  T = lightTables(BLOCKS, n);
  SPECIAL = new Uint8Array(n); LEAF = new Uint8Array(n);
  for (const d of BLOCKS) if (d && core.isLeaf(d)) LEAF[d.id] = 1;
  for (const d of BLOCKS) if (d && (GRP[d.id] || AQ[d.id] || (d.parts && d.parts.length))) SPECIAL[d.id] = 1;
  if (CORE) { core.setTables(BLOCKS, T, COLS, ROWS, shapeTables()); core.regionInit(RX, RZ, RY, M); bind(); }
  regionAt = '';
  BEDROCK = BY_NAME.bedrock ?? 6; STONE = BY_NAME.stone ?? 1; WATER = BY_NAME.water ?? 12;
}

// ---------- generation ----------
const timing = { genMs: 0, gens: 0 };
// depth of a section below its column's 2D surface (Leif 2026-11-29: "why are we generating caves 200 blocks underground
// while we're at the surface?"): bucket 0 above the surface section, 1 the surface section, 2 one to three below, 3 four to
// eight below, 4 deeper. GEN_DEPTH counts what this worker generated (n, ms) per bucket since it started
function depthBucket(dim, cx, cy, cz) {
  if (dim !== 0 || !gen?._chunkTop) return 1;
  const s = gen._chunkTop(cx, cz) >> 4, d = s - cy;
  return d < 0 ? 0 : d === 0 ? 1 : d <= 3 ? 2 : d <= 8 ? 3 : 4;
}
const GEN_DEPTH = { n: [0, 0, 0, 0, 0], ms: [0, 0, 0, 0, 0] };
function legacyColumn(dim, cx, cz) {
  const m = genCols[dim], k = cx + ',' + cz;
  let c = m.get(k);
  if (!c) {
    const f = gen.generateColumn || gen.generate;
    c = Column.fromFlat(f.call(gen, dim, cx, cz), LEGACY_NS);
    let top = -1; for (let s = c.ns - 1; s >= 0; s--) if (c.secs[s].d !== null || c.secs[s].id !== 0) { top = s; break; }
    c.top = top;
    m.set(k, c);
    if (m.size > MAX_GENCOLS) { const it = m.keys(); for (let i = 0; i < MAX_GENCOLS / 4; i++) m.delete(it.next().value); }
  } else { m.delete(k); m.set(k, c); }
  return c;
}
// tile indices in meshes must be main's (its atlas and tile info): map this thread's by name; names main does
// not have yet keep their index and are reported (src/core/mesh-js.js TILE_MAP)
let texNamesMain = null;
function mapTiles(names) {
  texNamesMain = names;
  const idx = new Map(names.map((n, i) => [n, i])), N = TEX.names.length, map = new Int32Array(N);
  let moved = 0; const missing = [];
  for (let i = 0; i < N; i++) { const j = idx.get(TEX.names[i]); if (j === undefined) { map[i] = i; missing.push(TEX.names[i]); } else { map[i] = j; if (j !== i) moved++; } }
  setTileMap(moved ? map : null);
  postMessage({ t: 'texcheck', moved, missing: missing.slice(0, 20), nMissing: missing.length, n: N, main: names.length });
}
function genSection(dim, cx, cy, cz) {
  // stored full sections around the player's places win over everything (generator changes can't touch them)
  const pin = pinned[dim].get(secKey(cx, cy, cz));
  if (pin !== undefined) return Section.fromMsg(typeof pin === 'number' ? pin : { b: pin.b, n: pin.n, pal: pin.pal, d: pin.d.slice() });
  const imp = IMP?.section(dim, cx, cy, cz);
  if (imp) return imp;
  // the generation cache (generator output only; edits are applied on top by the caller); off while a mod's worldgen
  // or a debug layer switch changes what the generator makes
  const useGC = GC && GC.on && !hasModgen() && !GC.off;
  if (useGC) { const m = GC.take(dim, cx, cy, cz); if (m !== undefined) { PROG.cached = (PROG.cached || 0) + 1; return Section.fromMsg(m); } }
  const t0 = performance.now();
  let sec;
  if (gen.generateSection) {
    // worldgen keeps full columns in an LRU (_cols, refreshed on use) but their surface records in a FIFO
    // (_surfCache, 512): a column in constant use outlives its record and _slice then reads undefined.maxTop.
    // Drop such a column so it is generated again together with its record.
    if (dim === 0 && gen._surfCache && gen._cols?.has('0:' + cx + ':' + cz) && !gen._surfCache.has(cx * 65536 + cz)) gen._cols.delete('0:' + cx + ':' + cz);
    try { sec = sectionFrom(gen.generateSection(dim, cx, cy, cz)); }
    catch (err) { gen._cols?.delete?.(dim + ':' + cx + ':' + cz); gen._surfCache?.delete?.(cx * 65536 + cz); sec = sectionFrom(gen.generateSection(dim, cx, cy, cz)); }   // once more from a clean column
  }
  else if (cy < 0) sec = new Section(dim === 2 ? 0 : STONE);
  else if (cy >= LEGACY_NS) sec = new Section(0);
  else sec = Section.fromMsg(legacyColumn(dim, cx, cz).secs[cy].toMsg(null));   // private copy: edits mutate it
  if (hasModgen()) applyModgen(sec, dim, cx, cy, cz, gen);
  else if (useGC) GC.put(dim, cx, cy, cz, sec.toMsg(null));
  { const b = depthBucket(dim, cx, cy, cz); GEN_DEPTH.n[b]++; GEN_DEPTH.ms[b] += performance.now() - t0; }
  timing.genMs += performance.now() - t0; timing.gens++; PROG.gens++; PROG.genMs += performance.now() - t0; PROG.at = cx + ',' + cy + ',' + cz;
  return sec;
}
// highest section of a column that generation can fill (sky light enters above it)
function genTop(dim, cx, cz) {
  const it = IMP?.top(dim, cx, cz);
  if (it !== undefined) return it;   // above an imported column's top there is only air
  return genTopGen(dim, cx, cz);
}
function genTopGen(dim, cx, cz) {
  // worldgen.sectionTop returns the highest block y (not a section index): treating it as a section
  // index traced the sky beam down from y ~3500 / ~12000 and generated ~600 sections per column at
  // world start (the 30 s stall on Leif's M1)
  if (gen.sectionTop) return Math.floor(gen.sectionTop(dim, cx, cz) / 16);
  if (!gen.generateSection) return legacyColumn(dim, cx, cz).top;
  // the generator fills nothing above chunkTop + 64 in the surface band (sky islands far above cast no shade)
  if (dim === 0 && gen._chunkTop) return (gen._chunkTop(cx, cz) + 64) >> 4;
  if (dim === 1) return ((W.EMBER_H ?? 256) >> 4) - 1;
  let h = -1e9;
  for (const [ox, oz] of [[0, 0], [15, 0], [0, 15], [15, 15], [8, 8]]) {
    const s = gen.lodSample(dim, cx * 16 + ox, cz * 16 + oz);
    h = Math.max(h, s.h, s.water ?? -1e9);
  }
  return (Math.floor(h) + 48) >> 4;     // room for trees and structures on top
}

// generated sections are shared: every worker posts what it generated (before player edits) and
// main relays it to the other workers, so a column next to a tile border is generated once, not 2-4x
let SHARE = false;   // measured: relaying every section costs more than the duplicate generation it saves
function addEntry(dim, k, cx, cy, cz, sec) {
  const ed = edits[dim].get(k);
  if (ed) for (const [i, id] of ed) sec.set(i, id);
  const e = { cx, cy, cz, sec, sm: undefined, lh: 0, stale: false, used: ++useClock, mb: 0 };
  secs[dim].set(k, e); account(e);
  if (secs[dim].size > MAX_SECS || memBytes > MAX_BYTES) evict(secs[dim]);
  return e;
}
function getEntry(dim, cx, cy, cz) {
  const m = secs[dim], k = secKey(cx, cy, cz);
  let e = m.get(k);
  if (!e) {
    const sec = genSection(dim, cx, cy, cz);
    if (SHARE && dim === curDim) { const tr = []; postMessage({ t: 'gen', dim, k, cx, cy, cz, s: sec.toMsg(tr) }, tr); }
    const ed = edits[dim].get(k);
    if (ed) for (const [i, id] of ed) sec.set(i, id);
    e = { cx, cy, cz, sec, sm: undefined, lh: 0, stale: false, used: 0, mb: 0 };
    m.set(k, e); account(e);
    if (m.size > MAX_SECS || memBytes > MAX_BYTES) evict(m);
  }
  e.used = ++useClock;
  return e;
}
// bytes an entry holds (block data + cached mesh + light grid + pending light volume), kept in memBytes
function meshBytes(sm) { let b = 0; if (sm) for (const p of [sm.opaque, sm.cutout, sm.trans]) if (p) { for (const k in p) if (p[k]?.byteLength) b += p[k].byteLength; } return b; }
function account(e) {
  const b = 96 + e.sec.bytes() + meshBytes(e.sm) + (e.lg && e.lg.byteLength ? e.lg.byteLength : 0) + (e.vol ? e.vol.byteLength : 0);
  memBytes += b - (e.mb || 0); e.mb = b;
}
const WSTAT = { evictions: 0, evicted: 0 };
function evict(m) {
  // least recently used first, down to 85 % of both caps (never the entries of the job running now: used is fresh)
  const all = [...m.values()].sort((a, b) => a.used - b.used);
  const keepN = Math.floor(MAX_SECS * 0.85), keepB = MAX_BYTES * 0.85;
  let i = 0, n = all.length;
  while (i < all.length && (n > keepN || memBytes > keepB) && all[i].used < useClock - 64) {
    const e = all[i++]; m.delete(secKey(e.cx, e.cy, e.cz)); decoded.delete(e.sec); memBytes -= e.mb || 0; n--;
  }
  WSTAT.evictions++; WSTAT.evicted += i;
}

// ---------- biome tint: 16x16 RGBA per column for TINTED textures (grass, leaves, ...) ----------
// worldgen may provide tintAt(dim, x, z) -> [r,g,b] 0..1; otherwise a continuous function of the
// climate (temperature, humidity, magic, blight) so colours blend smoothly across chunk borders
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cl01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const LUSH = [0.40, 0.68, 0.24], DRY = [0.70, 0.66, 0.34], COLD = [0.40, 0.58, 0.46], MAGIC = [0.32, 0.60, 0.70], BLIGHT = [0.55, 0.52, 0.38], ASH = [0.50, 0.48, 0.44];
// classic biome colours (grass/foliage, absolute; stored as the ratio to LUSH, the temperate colour the
// artist painted): plains a warm medium green, forests deeper, swamp olive, savanna/desert yellow-olive,
// taiga blue-green, snow desaturated. Water/beach biomes take the climate colour so shores never jump.
const BIOME_TINT = {
  plains: [0.38, 0.58, 0.24], meadow: [0.37, 0.60, 0.25], oasis: [0.42, 0.66, 0.24], mushroom_isles: [0.40, 0.62, 0.30],
  forest: [0.26, 0.47, 0.19], birch_forest: [0.34, 0.54, 0.24], dark_forest: [0.28, 0.50, 0.19], riparian_forest: [0.35, 0.60, 0.23],
  rainforest: [0.33, 0.64, 0.18], elderwood: [0.30, 0.52, 0.22], gloamwood: [0.31, 0.50, 0.34], veilwood: [0.33, 0.55, 0.44],
  swamp: [0.42, 0.47, 0.23], savanna: [0.64, 0.62, 0.30], desert: [0.66, 0.62, 0.32], badlands: [0.62, 0.56, 0.32],
  pine_taiga: [0.35, 0.55, 0.42], snowy_tundra: [0.52, 0.58, 0.52], snowy_peaks: [0.52, 0.58, 0.52], stony_peaks: [0.44, 0.57, 0.42],
  ash_field: [0.52, 0.50, 0.42], blighted_woods: [0.50, 0.48, 0.34],
};
function climateTint(c) {
  const t = cl01(((c.T ?? 0) + 0.6) / 1.2), h = cl01(((c.Hm ?? 0) + 0.5) / 1.0);
  let col = mixc(COLD, LUSH, cl01(t * 1.6));
  return mixc(col, DRY, (1 - h) * cl01((t - 0.5) * 2) * 0.85);
}
function pointTint(x, z) {
  const c = gen.col(x, z), b = gen.biomes?.[c.biome]?.name;
  let col = BIOME_TINT[b] || gen.biomes?.[c.biome]?.grass || climateTint(c);   // v9 biomes carry their classic grass colour
  if (c.magic > 0) col = mixc(col, MAGIC, cl01(c.magic) * 0.12);       // a hint of teal where magic runs, not mint fields
  if (c.blight > 0) col = mixc(col, c.war ? ASH : BLIGHT, cl01(c.blight) * 0.8);
  // stronger biome contrast (HDR look): push every biome 35 % further from the temperate green
  return [0, 1, 2].map(i => Math.max(0.05, LUSH[i] + (col[i] - LUSH[i]) * 1.05));   // 1.05 (was 1.15): the push made foliage lime; plains / meadow / forest / birch are deeper greens above (Leif 2026-11-29: deep natural greens)
}
// smooth blending: biome colours averaged over a 3x3 (+-16 block) neighbourhood at every 16-block lattice
// corner (cached, shared by the four columns around it), bilinear between corners: ~32-block transitions,
// continuous across chunk borders, 9 worldgen lookups per new corner
const tintCorners = new Map();
function cornerTint(gx, gz) {
  const k = gx + ',' + gz; let v = tintCorners.get(k);
  if (v) return v;
  v = [0, 0, 0];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const t = pointTint((gx + dx) * 16, (gz + dz) * 16), w = (dx || dz) ? 1 / 12 : 1 / 3; v[0] += t[0] * w; v[1] += t[1] * w; v[2] += t[2] * w; }
  if (tintCorners.size > 20000) tintCorners.clear();
  tintCorners.set(k, v); return v;
}
function tintOf(dim, x, z) {
  if (gen.tintAt) return gen.tintAt(dim, x, z);
  if (dim !== 0 || !gen.col) return LUSH;
  const gx = Math.floor(x / 16), gz = Math.floor(z / 16), fx = (x - gx * 16) / 16, fz = (z - gz * 16) / 16;
  return mixc(mixc(cornerTint(gx, gz), cornerTint(gx + 1, gz), fx), mixc(cornerTint(gx, gz + 1), cornerTint(gx + 1, gz + 1), fx), fz);
}
// biome water colour (worldgen biomeAirAt: classic per-biome water), blended on the same lattice as the grass
// tint, stored as a ratio to the default ocean water the water texture is painted in, softened 30 %
const WATER0 = [0.247, 0.463, 0.894];
const waterCorners = new Map();
function cornerWater(gx, gz) {
  const k = gx + ',' + gz; let v = waterCorners.get(k);
  if (v) return v;
  v = [0, 0, 0];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const t = gen.biomeAirAt?.(0, (gx + dx) * 16, (gz + dz) * 16)?.water || WATER0, w = (dx || dz) ? 1 / 12 : 1 / 3;
    for (let c = 0; c < 3; c++) v[c] += (1 + (t[c] / WATER0[c] - 1) * 0.7) * w;
  }
  if (waterCorners.size > 20000) waterCorners.clear();
  waterCorners.set(k, v); return v;
}
function waterOf(dim, x, z) {
  if (dim !== 0 || !gen.biomeAirAt) return [1, 1, 1];
  const gx = Math.floor(x / 16), gz = Math.floor(z / 16), fx = (x - gx * 16) / 16, fz = (z - gz * 16) / 16;
  return mixc(mixc(cornerWater(gx, gz), cornerWater(gx + 1, gz), fx), mixc(cornerWater(gx, gz + 1), cornerWater(gx + 1, gz + 1), fx), fz);
}
// cold (snow / ice) biome share around a 16-block lattice corner (water builder: snow settles on leaves and roofs in
// cold biomes, world.js reads it from the grass tint's alpha), the same 3x3 corner blend as the water colour
const COLD_RE = /snow|frozen|ice|frost|tundra|glacier|grove|jagged|peaks/;
const coldCorners = new Map();
function cornerCold(gx, gz) {
  const k = gx + ',' + gz; let v = coldCorners.get(k);
  if (v !== undefined) return v;
  v = 0;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    let b = gen.biomeAt?.(0, (gx + dx) * 16, (gz + dz) * 16); b = typeof b === 'string' ? b : b?.name || '';
    v += (COLD_RE.test(b) && !/stony/.test(b) ? 1 : 0) * ((dx || dz) ? 1 / 12 : 1 / 3);
  }
  if (coldCorners.size > 20000) coldCorners.clear();
  coldCorners.set(k, v); return v;
}
function coldOf(dim, x, z) {
  if (dim !== 0 || !gen.biomeAt) return 0;
  const gx = Math.floor(x / 16), gz = Math.floor(z / 16), fx = (x - gx * 16) / 16, fz = (z - gz * 16) / 16;
  const a = cornerCold(gx, gz) * (1 - fx) + cornerCold(gx + 1, gz) * fx, b = cornerCold(gx, gz + 1) * (1 - fx) + cornerCold(gx + 1, gz + 1) * fx;
  return a * (1 - fz) + b * fz;
}
// two 16x16 RGBA blocks: grass/foliage tint (alpha: 128 + 127 x cold-biome share), then the water tint (world.js tintUpload puts the second one in
// the lower half of the tint map)
function tintGrid(dim, cx, cz) {
  const g = new Uint8Array(512 * 4);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    // stored as the ratio to the temperate reference colour (x127.5, so 0..2): a tile's own tint is
    // what the artist painted for temperate grass; climate shifts it from there
    const t = tintOf(dim, cx * 16 + x, cz * 16 + z), o = (x + z * 16) * 4;
    for (let c = 0; c < 3; c++) g[o + c] = Math.min(255, (t[c] / LUSH[c]) * 127.5 + 0.5);
    g[o + 3] = 128 + Math.round(Math.min(1, coldOf(dim, cx * 16 + x, cz * 16 + z)) * 127);
    const wt = waterOf(dim, cx * 16 + x, cz * 16 + z), q = o + 1024;
    for (let c = 0; c < 3; c++) g[q + c] = Math.min(255, Math.max(0, wt[c]) * 127.5 + 0.5);
    g[q + 3] = 255;
  }
  return g;
}

// ---------- sky: per-column vertical beam ----------
const FULL15 = new Uint8Array(256).fill(15), ZERO = new Uint8Array(256);
function colInfo(dim, cx, cz) {
  const m = cols[dim], k = cx + ',' + cz;
  let c = m.get(k);
  if (!c) {
    // highest edited section of this column from the per-column index (scanning every edit per new column grew
    // with the session's edits)
    c = { top: genTop(dim, cx, cz), editTop: editTops[dim].get(k) ?? -1e9, valid: false, beams: null, zeroCy: -1e9, lowCy: 0, tail: null };
    m.set(k, c);
    if (m.size > 6000) { const it = m.keys(); for (let i = 0; i < 1500; i++) m.delete(it.next().value); }
  }
  return c;
}
// sky light entering section cy of column cx,cz from above (256 values, x + z*16). Traced lazily
// from the column's sky top down only as far as a request needs (it used to trace up to 64
// sections at once, which generated ~200 sections per column at world start), and it stops for
// good once every cell is dark.
function beamIn(dim, cx, cz, cy) {
  if (dim === 1) return ZERO;
  const c = colInfo(dim, cx, cz), top = Math.max(c.top, c.editTop);
  if (cy > top) return FULL15;
  if (!c.valid) { c.beams = new Map(); c.cur = new Uint8Array(256).fill(15); c.next = top; c.zeroCy = -1e9; c.valid = true; }
  const FILT = T.FILT, cur = c.cur, floor = top - BEAM_DEPTH;
  while (c.zeroCy === -1e9 && c.next >= cy && c.next >= floor) {
    const s = c.next--;
    c.beams.set(s, cur.slice());
    const sec = getEntry(dim, cx, s, cz).sec;
    let any = 0;
    if (sec.d === null) {
      const f = FILT[sec.id];
      if (f >= 15) cur.fill(0);
      else if (f) for (let k = 0; k < 256; k++) cur[k] = cur[k] > 16 * f ? cur[k] - 16 * f : 0;
      for (let k = 0; k < 256; k++) any |= cur[k];
    } else {
      for (let k = 0; k < 256; k++) {
        let l = cur[k];
        for (let y = 15; y >= 0 && l; y--) { const f = FILT[sec.get(k + (y << 8))]; l = f >= 15 ? 0 : l > f ? l - f : 0; }
        cur[k] = l; any |= l;
      }
    }
    if (!any) c.zeroCy = s - 1;
  }
  if (cy <= c.zeroCy) return ZERO;
  return c.beams.get(cy) || cur;   // below the traced depth: the last beam continues straight down
}

// ---------- decoded-section cache (sections are re-read by neighbouring regions) ----------
const decoded = new Map();
function decodedOf(sec) {
  let a = decoded.get(sec);
  if (!a) {
    a = new Uint16Array(SV); sec.decode(a, 0);
    decoded.set(sec, a);
    if (decoded.size > 600) { const it = decoded.keys(); for (let k = 0; k < 150; k++) decoded.delete(it.next().value); }
  }
  return a;
}

// ---------- region: one section plus margins ----------
const M = 14, RX = 16 + 2 * M, RZ = RX, RY = 48, RA = RX * RZ, RN = RA * RY;
// region + light arrays: plain JS arrays, or views into wasm memory when the core is in use (fill in
// place, no copies). Views are re-fetched (bind) after every wasm call since memory may grow.
let region = new Uint16Array(RN);
let sky = new Uint8Array(RN), LR = new Uint8Array(RN), LG = new Uint8Array(RN), LB = new Uint8Array(RN);
let shp = new Uint16Array(RN);   // per cell shape index (src/shapes.js), set for the section being meshed
function bind() {
  if (!CORE) return;
  const v = core.views();
  region = v.region; top = v.top; sky = v.sky; LR = v.LR; LG = v.LG; LB = v.LB; if (v.shape) shp = v.shape;
}
const queue = new Int32Array(RN * 3), seeds = new Int32Array(RN);
let top = new Uint8Array(RA);
const WL = new Uint8Array(RN);              // waterlogged cells in the region
let wlUsed = false;
const BASE = M + M * RX + 16 * RA;          // region index of section voxel (0,0,0)

function hasEmitter(sec) {
  if (sec.d === null) return T.EMIT[sec.id] > 0;
  for (const id of sec.ids()) if (T.EMIT[id]) return true;
  return false;
}

// copy one section (or a uniform id) into region layers [ry0, ry0+16), column x range [x0,x1) -> rx0
function putSection(uni, flat, x0, x1, z0, z1, rx0, rz0, ry0) {
  const w = x1 - x0;
  for (let y = 0; y < 16; y++) for (let z = z0; z < z1; z++) {
    const dst = rx0 + (rz0 + z - z0) * RX + (ry0 + y) * RA;
    if (uni >= 0) { for (let x = 0; x < w; x++) region[dst + x] = uni; }
    else { const src = (z << 4) + (y << 8) + x0; for (let x = 0; x < w; x++) region[dst + x] = flat[src + x]; }
  }
}
let regionAt = '', editSeq = 0;
function fillRegion(dim, cx, cy, cz) {
  let emit = false;
  // meshing a column bottom-up: the region for cy overlaps the one for cy-1 by two sections, so
  // shift it down one section and fill only the new top one
  const shift = regionAt === dim + ',' + cx + ',' + cz + ',' + (cy - 1) + ',' + editSeq;
  if (shift) { region.copyWithin(0, 16 * RA); if (wlUsed) { WL.copyWithin(0, 16 * RA); WL.fill(0, 32 * RA); } }
  else if (wlUsed) { WL.fill(0); wlUsed = false; }
  const wls = wlog[dim];
  regionAt = dim + ',' + cx + ',' + cz + ',' + cy + ',' + editSeq;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const x0 = dx < 0 ? 16 - M : 0, x1 = dx > 0 ? M : 16, rx0 = dx < 0 ? 0 : dx === 0 ? M : M + 16;
    const z0 = dz < 0 ? 16 - M : 0, z1 = dz > 0 ? M : 16, rz0 = dz < 0 ? 0 : dz === 0 ? M : M + 16;
    for (let k = 0; k < 3; k++) {
      const sec = getEntry(dim, cx + dx, cy - 1 + k, cz + dz).sec;
      if (!emit && hasEmitter(sec)) emit = true;
      if (shift && k < 2) continue;
      if (sec.d === null) putSection(sec.id, null, x0, x1, z0, z1, rx0, rz0, k * 16);
      else putSection(-1, decodedOf(sec), x0, x1, z0, z1, rx0, rz0, k * 16);
      const ws = wls.size ? wls.get(secKey(cx + dx, cy - 1 + k, cz + dz)) : null;
      if (ws) for (const i of ws) {
        const x = i & 15, z = (i >> 4) & 15, y = i >> 8;
        if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
        WL[rx0 + x - x0 + (rz0 + z - z0) * RX + (k * 16 + y) * RA] = 1; wlUsed = true;
      }
    }
    // sky entering the region's top row = the beam entering section cy+1
    const bm = beamIn(dim, cx + dx, cz + dz, cy + 1);
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) top[rx0 + x - x0 + (rz0 + z - z0) * RX] = bm[x + (z << 4)];
  }
  return emit;
}

function computeLight(dim, emit) {
  if (CORE) { core.computeLight(dim !== 1, emit); bind(); return; }
  if (dim !== 1) skyLight(sky, region, top, T, queue, RX, RZ, RY);
  else sky.fill(0);
  if (emit) blockLight(LR, LG, LB, region, T, queue, seeds, RX, RZ, RY);
  else { LR.fill(0); LG.fill(0); LB.fill(0); }
}

// light over the section and its 1-block shell (what the mesh samples)
function lightHash() {
  if (CORE) return core.lightHash(16);
  let h = 2166136261;
  for (let y = 15; y < 33; y++) for (let z = M - 1; z < M + 17; z++) {
    let i = M - 1 + z * RX + y * RA;
    for (let x = 0; x < 18; x++, i++) h = Math.imul(h ^ (sky[i] | (LR[i] << 4) | (LG[i] << 8) | (LB[i] << 12)), 16777619);
  }
  return h >>> 0;
}

// ---------- mesher ----------
class Buf {
  constructor() { this.alloc(1 << 14); }
  alloc(n) { this.cap = n; this.pos = new Float32Array(n * 3); this.uv = new Float32Array(n * 2); this.lt = new Uint8Array(n * 4); this.fx = new Uint8Array(n * 2); this.tile = new Uint16Array(n); this.wf = new Uint8Array(n * 2); this.ct = 65535; this.cs = 0; this.cd = 0; this.v = 0; }
  grow() {
    const o = this; const n = this.cap * 2;
    const g = (a, m) => { const b = new a.constructor(n * m); b.set(a); return b; };
    this.pos = g(o.pos, 3); this.uv = g(o.uv, 2); this.lt = g(o.lt, 4); this.fx = g(o.fx, 2); this.tile = g(o.tile, 1); this.wf = g(o.wf, 2); this.cap = n;
  }
  vert(x, y, z, u, v, s, r, g, b, sh, an) {
    if (this.v >= this.cap) this.grow();
    const k = this.v++;
    let p = k * 3; this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z;
    p = k * 2; this.uv[p] = u; this.uv[p + 1] = v;
    this.fx[p] = sh * 255 + 0.5; this.fx[p + 1] = an; this.tile[k] = this.ct; this.wf[p] = this.cs; this.wf[p + 1] = this.cd;
    p = k * 4; this.lt[p] = s * 17 + 0.5; this.lt[p + 1] = r * 17 + 0.5; this.lt[p + 2] = g * 17 + 0.5; this.lt[p + 3] = b * 17 + 0.5;
  }
  out() {
    if (!this.v) return null;
    const v = this.v;
    const o = { v, pos: this.pos.slice(0, v * 3), uv: this.uv.slice(0, v * 2), lt: this.lt.slice(0, v * 4), fx: this.fx.slice(0, v * 2) };
    if (LV) o.tile = this.tile.slice(0, v);   // 65535 = atlas uv, else tile-local uv
    if (this === bufs.trans) o.wf = this.wf.slice(0, v * 2);   // water: shore distance, depth
    return o;
  }
}
const bufs = { opaque: new Buf(), cutout: new Buf(), trans: new Buf() };

// n, r (right), u (up), shade
const FACES = [
  { n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0], sh: 0.62, tile: 'side' },
  { n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0], sh: 0.62, tile: 'side' },
  { n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1], sh: 1.0, tile: 'top' },
  { n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1], sh: 0.5, tile: 'bottom' },
  { n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0], sh: 0.8, tile: 'front' },
  { n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0], sh: 0.8, tile: 'side' },
];
const SIGNS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const off = (v) => v[0] + v[2] * RX + v[1] * RA;
for (const F of FACES) {
  F.dn = off(F.n);
  F.c = SIGNS.map(([sr, su]) => {
    const o1 = off(F.r) * sr, o2 = off(F.u) * su;
    const p = [0, 1, 2].map(a => 0.5 + 0.5 * (F.n[a] + F.r[a] * sr + F.u[a] * su));
    return { o1, o2, o3: o1 + o2, px: p[0], py: p[1], pz: p[2], fu: sr < 0 ? 0 : 1, fv: su < 0 ? 0 : 1, sr, su };
  });
}
const AO = [1, 0.78, 0.6, 0.45];
const FULL = [0, 0, 0, 16, 16, 16];
const UVE = 0.0005;

// smooth light + AO at one face corner; ni = region index of the cell in front of the face
const cl = new Float32Array(5);   // sky, r, g, b, ao
function corner(ni, c) {
  const j1 = ni + c.o1, j2 = ni + c.o2;
  const p1 = OPQ[region[j1]], p2 = OPQ[region[j2]];
  const j3 = ni + c.o3, p3 = p1 && p2 ? 1 : OPQ[region[j3]];
  let s = sky[ni], r = LR[ni], g = LG[ni], b = LB[ni], n = 1;
  if (!p1) { s += sky[j1]; r += LR[j1]; g += LG[j1]; b += LB[j1]; n++; }
  if (!p2) { s += sky[j2]; r += LR[j2]; g += LG[j2]; b += LB[j2]; n++; }
  if (!p3) { s += sky[j3]; r += LR[j3]; g += LG[j3]; b += LB[j3]; n++; }
  cl[0] = s / n; cl[1] = r / n; cl[2] = g / n; cl[3] = b / n;
  cl[4] = AO[p1 && p2 ? 3 : p1 + p2 + p3];
}
const q4 = new Float32Array(4 * 5);

// full cube fast path
const D6 = [1, -1, RA, -RA, RX, -RX];
function exposedLeaf(i) { for (let f = 0; f < 6; f++) { const n = region[i + D6[f]]; if (n === 0 || (!OPQ[n] && !LEAF[n])) return true; } return false; }
function emitCube(buf, x, y, z, ri, d, id, anim) {
  const er = T.ER[id], eg = T.EG[id], eb = T.EB[id];
  for (let f = 0; f < 6; f++) {
    const F = FACES[f], ni = ri + F.dn, nb = region[ni];
    if (OPQ[nb]) continue;
    // fancy leaves: leaf-leaf faces are drawn when either cell touches open air (same rule as core/)
    if (nb === id && (!LEAF[id] || (f & 1) || !(exposedLeaf(ri) || exposedLeaf(ni)))) continue;   // one double-sided quad per leaf pair
    const tile = faceTile(d, f), tc = tile % COLS, tr = Math.floor(tile / COLS), rot = (f === 2 || f === 3) ? d.frot || 0 : d.frotSide?.[f] || 0;
    if (LV && buf !== bufs.trans) {
      // volume-lit face (same encoding as the wasm greedy mesher): tile-local uv, tile id, shade 0;
      // light and AO come from the section light volume in the shader
      buf.ct = tile;
      for (let k = 0; k < 4; k++) { const C = F.c[k], [fu, fv] = rot ? rotuv(C.fu, C.fv, rot) : [C.fu, C.fv]; buf.vert(x + C.px, y + C.py, z + C.pz, fu, fv, 0, 0, 0, 0, 0, anim); }
      buf.ct = 65535;
      continue;
    }
    for (let k = 0; k < 4; k++) {
      corner(ni, F.c[k]);
      const o = k * 5; q4[o] = cl[0]; q4[o + 1] = cl[1]; q4[o + 2] = cl[2]; q4[o + 3] = cl[3]; q4[o + 4] = cl[4];
    }
    // flip the quad diagonal toward the brighter pair so AO gradients do not crease
    const flip = q4[4] + q4[14] < q4[9] + q4[19];
    for (let kk = 0; kk < 4; kk++) {
      const k = flip ? (kk + 1) & 3 : kk, C = F.c[k], o = k * 5;
      const [fu, fv] = rot ? rotuv(C.fu, C.fv, rot) : [C.fu, C.fv];
      buf.vert(x + C.px, y + C.py, z + C.pz,
        (tc + UVE + fu * (1 - 2 * UVE)) / COLS, 1 - (tr + 1 - UVE - fv * (1 - 2 * UVE)) / ROWS,
        q4[o], q4[o + 1] > er ? q4[o + 1] : er, q4[o + 2] > eg ? q4[o + 2] : eg, q4[o + 3] > eb ? q4[o + 3] : eb, F.sh * q4[o + 4], anim);
    }
  }
}

// general boxes, liquids and portals
function emitBox(buf, x, y, z, ri, box, d, id, anim, liquidTop) {
  const lo = [box[0] / 16, box[1] / 16, box[2] / 16], hi = [box[3] / 16, box[4] / 16, box[5] / 16];
  if (liquidTop !== undefined) hi[1] = liquidTop;
  const ctr = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const half = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
  const isCube = SHAPE[id] === 1 || SHAPE[id] === 4 || SHAPE[id] === 5;
  const er = T.ER[id], eg = T.EG[id], eb = T.EB[id];
  for (let f = 0; f < 6; f++) {
    const F = FACES[f], n = F.n;
    const axis = n[0] ? 0 : n[1] ? 1 : 2, dir = n[axis];
    const onEdge = dir > 0 ? hi[axis] >= 1 : lo[axis] <= 0;
    const ni = ri + F.dn, nb = region[ni];
    if (onEdge || (liquidTop !== undefined && f === 2)) {
      if (OPQ[nb] && onEdge) continue;
      if (nb === id && (isCube || LIQ[id])) continue;
      if (LIQ[id] && f === 2 && liquidTop !== undefined && LIQ[nb]) continue;
    }
    const tile = faceTile(d, f), rot = (f === 2 || f === 3) ? d.frot || 0 : d.frotSide?.[f] || 0;
    const tc = tile % COLS, tr = Math.floor(tile / COLS);
    const ra = F.r[0] ? 0 : F.r[1] ? 1 : 2, ua = F.u[0] ? 0 : F.u[1] ? 1 : 2;
    const rs = F.r[ra], us = F.u[ua];
    const fu0 = rs > 0 ? lo[ra] : 1 - hi[ra], fu1 = rs > 0 ? hi[ra] : 1 - lo[ra];
    const fv0 = us > 0 ? lo[ua] : 1 - hi[ua], fv1 = us > 0 ? hi[ua] : 1 - lo[ua];
    const smooth = onEdge && isCube;
    // flat faces take the light of the cell in front of them (also for faces inside the block's own
    // cell, e.g. the top of farmland or a slab) unless that cell is a solid light blocker
    const li = T.FILT[nb] < 15 ? ni : ri;
    for (let k = 0; k < 4; k++) {
      const [sr, su] = SIGNS[k];
      const px = ctr[0] + (n[0] + F.r[0] * sr + F.u[0] * su) * half[0];
      const py = ctr[1] + (n[1] + F.r[1] * sr + F.u[1] * su) * half[1];
      const pz = ctr[2] + (n[2] + F.r[2] * sr + F.u[2] * su) * half[2];
      let s, r, g, b, ao = 1;
      if (smooth) { corner(ni, F.c[k]); s = cl[0]; r = cl[1]; g = cl[2]; b = cl[3]; ao = cl[4]; }
      else { s = sky[li]; r = LR[li]; g = LG[li]; b = LB[li]; }
      let fu = sr < 0 ? fu0 : fu1, fv = su < 0 ? fv0 : fv1;
      if (rot) [fu, fv] = rotuv(fu, fv, rot);
      buf.vert(x + px, y + py, z + pz, (tc + UVE + fu * (1 - 2 * UVE)) / COLS, 1 - (tr + 1 - UVE - fv * (1 - 2 * UVE)) / ROWS,
        s, Math.max(r, er), Math.max(g, eg), Math.max(b, eb), F.sh * ao, anim);
    }
  }
}

// ---------- fluids ----------
const grpAt = (j) => GRP[region[j]] || WL[j] || AQ[region[j]];          // a waterlogged cell counts as water (group 1)
// surface height of a liquid cell of group g (-1 if not that liquid): full when the same liquid is
// above, else 0.875 for a source scaled down by the flow level (falling columns stay full)
function liqH(j, g) {
  if (grpAt(j) !== g) return -1;
  if (grpAt(j + RA) === g) return 1;
  const L = GRP[region[j]] ? LVL[region[j]] : 0;
  return L >= 8 ? 0.875 : 0.875 * (8 - L) / 8;
}
const hc = new Float32Array(4);   // top corner heights, index x + z*2
function emitLiquid(buf, x, y, z, ri, d, id, anim, g) {
  // sloped surface: each corner averages the heights of the liquid cells sharing it
  for (let cz = 0; cz < 2; cz++) for (let cx = 0; cx < 2; cx++) {
    let sum = 0, n = 0, full = false;
    for (let dz = cz - 1; dz <= cz; dz++) for (let dx = cx - 1; dx <= cx; dx++) {
      const h = liqH(ri + dx + dz * RX, g);
      if (h < 0) continue;
      if (h >= 1) { full = true; break; }
      sum += h; n++;
    }
    hc[cx + cz * 2] = full ? 1 : n ? sum / n : 0.875;
  }
  const er = T.ER[id], eg = T.EG[id], eb = T.EB[id];
  // water: shore distance (to the nearest non-water cell in this layer, up to 4) and depth (water
  // cells below, up to 15), per vertex for the water shader (foam, depth colour)
  // Per CORNER, not per block (r5, the black dotted seams between water faces): the shader's wave heave scales with these,
  // and two neighbours with different shore / depth values heaved their shared edge by different amounts, which opened
  // pixel cracks onto the floor below. Every vertex now takes the values of the corner it sits on (cornerWf: the same four
  // cells for every face that shares it), and water tops are no longer merged into rectangles (their T-junctions cracked
  // the same way under the heave: a long edge stays straight while the neighbours' vertices along it move)
  const wat = g === 1 && buf === bufs.trans;
  if (!wat) { buf.cs = 0; buf.cd = 0; }
  for (let f = 0; f < 6; f++) {
    const F = FACES[f], ni = ri + F.dn, nb = region[ni];
    if (grpAt(ni) === g) continue;
    if (f !== 2 && OPQ[nb]) continue;
    const tile = mapTile(d.tiles[F.tile]), tc = tile % COLS, tr = Math.floor(tile / COLS);   // main's index (mapTiles)
    if (f === 2 && LV && !wat && hc[0] === hc[1] && hc[0] === hc[2] && hc[0] === hc[3]) {
      // a flat surface cell: if its four corners carry the same light, merge it with its neighbours
      corner(ni, F.c[0]); const l0 = cl[0], l1 = Math.max(cl[1], er), l2 = Math.max(cl[2], eg), l3 = Math.max(cl[3], eb), a0 = cl[4];
      let same = true;
      for (let k = 1; k < 4 && same; k++) { corner(ni, F.c[k]); same = cl[0] === l0 && Math.max(cl[1], er) === l1 && Math.max(cl[2], eg) === l2 && Math.max(cl[3], eb) === l3 && cl[4] === a0; }
      if (same) { flatTop(buf, x, y, z, hc[0], tile, [l0, l1, l2, l3], F.sh * a0, anim); continue; }
    }
    for (let k = 0; k < 4; k++) {
      const C = F.c[k];
      corner(ni, C);
      const py = C.py > 0.5 ? hc[(C.px > 0.5 ? 1 : 0) + (C.pz > 0.5 ? 2 : 0)] : 0;
      const fv = f === 2 || f === 3 ? C.fv : py;
      if (wat) cornerWf(buf, ri + (C.px > 0.5 ? 1 : 0) + (C.pz > 0.5 ? RX : 0) - (py > 0 ? 0 : RA), g);
      buf.vert(x + C.px, y + py, z + C.pz, (tc + UVE + C.fu * (1 - 2 * UVE)) / COLS, 1 - (tr + 1 - UVE - fv * (1 - 2 * UVE)) / ROWS,
        cl[0], Math.max(cl[1], er), Math.max(cl[2], eg), Math.max(cl[3], eb), F.sh * cl[4], anim);
    }
  }
}

// the wave values of the vertex corner whose +x / +z cell is ci (a cell index in the region; the corner's four cells are ci,
// ci - 1, ci - RX, ci - RX - 1 in that layer): shore = the mean over the four (a non-water cell counts as 0), depth = the
// mean over the water cells among them. Per-cell values are cached for the section being meshed (wfStamp)
const wfS = new Uint16Array(RN), wfD = new Uint16Array(RN), wfT = new Uint32Array(RN); let wfStamp = 1;
function cellWf(j, g) {
  if (wfT[j] !== wfStamp) { wfT[j] = wfStamp; if (grpAt(j) === g) { wfS[j] = shoreOf(j, g); wfD[j] = 1 + depthOf(j, g); } else { wfS[j] = 0; wfD[j] = 0; } }
}
function cornerWf(buf, ci, g) {
  let s = 0, d = 0, n = 0;
  for (const j of [ci, ci - 1, ci - RX, ci - RX - 1]) { cellWf(j, g); s += wfS[j]; if (wfD[j]) { d += wfD[j] - 1; n++; } }
  buf.cs = Math.round(s / 4); buf.cd = n ? Math.round(d / n) : 0;
}
function shoreOf(ri, g) {
  let best = 16;
  for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
    const d2 = dx * dx + dz * dz;
    if (d2 >= best || d2 === 0) continue;
    if (grpAt(ri + dx + dz * RX) !== g) best = d2;
  }
  return Math.min(255, Math.round(Math.sqrt(best) / 4 * 255));   // 255 = 4+ blocks from any shore
}
function depthOf(ri, g) {
  let k = 0;
  while (k < 15 && grpAt(ri - (k + 1) * RA) === g) k++;
  return k * 17;   // 255 = 15+ deep
}
// flat liquid tops collected per layer and merged into rectangles (open sea: one quad per section layer)
const flat = { keys: new Array(16 * 256), vals: new Array(16 * 256), any: false };
function flatTop(buf, x, y, z, h, tile, l, sh, anim) {
  const i = (y & 15) * 256 + z * 16 + x;
  flat.keys[i] = tile + '|' + h + '|' + l.join(',') + '|' + sh + '|' + anim + '|' + buf.cs + '|' + buf.cd;
  flat.vals[i] = { buf, y, h, tile, l, sh, anim, cs: buf.cs, cd: buf.cd };
  flat.any = true;
}
function flushFlat() {
  if (!flat.any) return;
  const F = FACES[2];
  for (let ly = 0; ly < 16; ly++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16;) {
    const i = ly * 256 + z * 16 + x, key = flat.keys[i];
    if (key === undefined) { x++; continue; }
    let w = 1; while (x + w < 16 && flat.keys[i + w] === key) w++;
    let hh = 1;
    grow: while (z + hh < 16) { for (let k = 0; k < w; k++) if (flat.keys[i + hh * 16 + k] !== key) break grow; hh++; }
    const v = flat.vals[i], b = v.buf;
    for (let dz = 0; dz < hh; dz++) for (let k = 0; k < w; k++) flat.keys[i + dz * 16 + k] = undefined;
    b.ct = v.tile; b.cs = v.cs; b.cd = v.cd;
    for (let k = 0; k < 4; k++) {
      const C = F.c[k];
      b.vert(x + (C.px > 0.5 ? w : 0), v.y + v.h, z + (C.pz > 0.5 ? hh : 0), C.fu * w, C.fv * hh, v.l[0], v.l[1], v.l[2], v.l[3], v.sh, v.anim);
    }
    b.ct = 65535;
    x += w;
  }
  flat.keys.fill(undefined); flat.any = false;
}

// ---------- plants ----------
// deterministic per-position hash -> [0,1)
function hash4(x, y, z, k) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(k + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
let WX0 = 0, WY0 = 0, WZ0 = 0;   // world origin of the section being meshed (for plant hashes)
function emitCross(buf, x, y, z, ri, d, id, anim) {
  const s = sky[ri], r = Math.max(LR[ri], T.ER[id]), g = Math.max(LG[ri], T.EG[id]), b = Math.max(LB[ri], T.EB[id]);
  const quad = (tile, ax, az, bx, bz, h) => {
    const tc = tile % COLS, tr = Math.floor(tile / COLS);
    const u0 = tc / COLS, u1 = (tc + 1) / COLS, v0 = 1 - (tr + 1) / ROWS, v1 = 1 - tr / ROWS;
    buf.vert(x + ax, y, z + az, u0, v0, s, r, g, b, 0.9, 0);
    buf.vert(x + bx, y, z + bz, u1, v0, s, r, g, b, 0.9, 0);
    buf.vert(x + bx, y + h, z + bz, u1, v1, s, r, g, b, 0.9, anim);
    buf.vert(x + ax, y + h, z + az, u0, v1, s, r, g, b, 0.9, anim);
  };
  const parts = d.parts;
  if (!parts || !parts.length) {
    const tile = mapTile(d.tiles.side);   // main's index (mapTiles)
    quad(tile, 0.15, 0.15, 0.85, 0.85, 1); quad(tile, 0.15, 0.85, 0.85, 0.15, 1);
    return;
  }
  // compound plant: one crossed pair per part, nudged and turned per part and per position
  const wx = WX0 + x, wy = WY0 + y, wz = WZ0 + z, n = parts.length;
  for (let k = 0; k < n; k++) {
    const h1 = hash4(wx, wy, wz, k * 4), h2 = hash4(wx, wy, wz, k * 4 + 1), h3 = hash4(wx, wy, wz, k * 4 + 2), h4 = hash4(wx, wy, wz, k * 4 + 3);
    const spread = n > 1 ? 0.22 : 0.08;
    const ox = 0.5 + (h1 - 0.5) * 2 * spread, oz = 0.5 + (h2 - 0.5) * 2 * spread;
    const a = h3 * Math.PI / 2, half = n > 1 ? 0.36 : 0.45, ht = 0.8 + 0.2 * h4;
    const ca = Math.cos(a) * half, sa = Math.sin(a) * half;
    quad(mapTile(parts[k]), ox - ca, oz - sa, ox + ca, oz + sa, ht);
    quad(mapTile(parts[k]), ox + sa, oz - ca, ox - sa, oz + ca, ht);
  }
}

// mesh the section already loaded into the region; y0 = world y of the section bottom
function meshRegion(y0) {
  const op = bufs.opaque, cu = bufs.cutout, tr = bufs.trans;
  if (++wfStamp > 0xfffffff0) { wfStamp = 1; wfT.fill(0); }   // a new region: the per-cell wave values are stale
  op.v = cu.v = tr.v = 0;
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
    let ri = BASE + z * RX + y * RA;
    for (let x = 0; x < 16; x++, ri++) {
      const id = region[ri];
      if (!id) continue;
      const sh = SHAPE[id];
      if (sh === 0 && !WL[ri]) continue;
      const wl = WL[ri] || AQ[id];
      const d = BLOCKS[id] || BLOCKS[1];
      const wy = y0 + y;
      if (sh === 1) emitCube(TRANS[id] ? tr : CUT[id] ? cu : op, x, wy, z, ri, d, id, d.anim || (T.EMIT[id] >= 12 ? 6 : T.EMIT[id] > 0 ? 7 : 0));
      else if (sh === 2) emitCross(cu, x, wy, z, ri, d, id, d.anim);
      else if (sh === 3) { const an = d.anim || (T.EMIT[id] >= 12 ? 6 : T.EMIT[id] > 0 ? 7 : 0), si = shp[ri], bx = si ? SHAPES[si] : d.boxes; for (const b of bx) emitBox(TRANS[id] ? tr : CUT[id] || !d.opaque ? cu : op, x, wy, z, ri, b, d, id, an); }   // shp: src/shapes.js index per cell
      else if (sh === 4) emitLiquid(TRANS[id] ? tr : op, x, wy, z, ri, d, id, d.anim, GRP[id] || 1);
      else if (sh === 5) emitBox(tr, x, wy, z, ri, FULL, d, id, d.anim);
      if (wl && !GRP[id]) { const wd = BLOCKS[WATER]; emitLiquid(tr, x, wy, z, ri, wd, WATER, wd.anim, 1); }
    }
  }
  flushFlat();
  const o = op.out(), c = cu.out(), t = tr.out();
  return o || c || t ? { opaque: o, cutout: c, trans: t } : null;
}

// sections with fluids, waterlogged cells or compound plants are meshed by the JS mesher (the wasm
// mesher predates those features); everything else goes to wasm when it is loaded
function special(dim, e) {
  if (wlog[dim].size && wlog[dim].has(secKey(e.cx, e.cy, e.cz))) return true;
  const sec = e.sec;
  if (sec.d === null) return SPECIAL[sec.id] === 1;
  for (const id of sec.ids()) if (SPECIAL[id]) return true;
  return false;
}
const meshStats = { wasm: 0, js: 0 };
// neighbour-dependent shapes of the section being meshed (fences, walls, stair corners, door hinges)
function fillShapes() {
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
    let ri = BASE + z * RX + y * RA;
    for (let x = 0; x < 16; x++, ri++) {
      const id = region[ri];
      shp[ri] = IS_CONNECT[id] ? resolveShape(id, (dx, dy, dz) => region[ri + dx + dz * RX + dy * RA]) : 0;
    }
  }
}
function meshAny(dim, e) {
  fillShapes();
  if (CORE && !special(dim, e)) {
    const m = core.mesh(BASE, 0, LV ? 2 : 0); bind(); meshStats.wasm++;
    return m;
  }
  meshStats.js++;
  return meshRegion(0);
}
// 20^3 RGBA8 light/occupancy volume of the section with a 2-cell shell, x fastest then y then z:
// R = sky << 4 | red, G = green << 4 | blue, B = 255 if the cell is an opaque cube (for AO)
const VS = 20;
function lightVolume() {
  const v = new Uint8Array(VS * VS * VS * 4);
  let o = 0;
  for (let z = -2; z < 18; z++) for (let y = -2; y < 18; y++) {
    let ri = BASE - 2 + z * RX + y * RA;
    for (let x = -2; x < 18; x++, ri++, o += 4) {
      v[o] = (sky[ri] << 4) | LR[ri]; v[o + 1] = (LG[ri] << 4) | LB[ri]; v[o + 2] = OPQ[region[ri]] ? 255 : 0;
    }
  }
  return v;
}

// ---------- section culling ----------
// face-to-face air connectivity of a section, for the main thread's visibility flood (world.js cull): bit PAIR[a][b] is set
// when faces a and b (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z) are joined by a run of non-opaque cells. A section nothing can
// be seen through (solid, or an enclosed cave) has no bits; uniform air has all 15. Flood fill over the 16^3 cells once
// per (re)mesh; a component touching faces {a, b, c} connects every pair of them.
const CONN_ALL = 0x7fff, PAIR = new Int8Array(36);
{ let k = 0; for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) { PAIR[a * 6 + b] = k; PAIR[b * 6 + a] = k; k++; } }
const connSeen = new Uint8Array(4096), connStack = new Int16Array(4096);
function sectionConn(sec) {
  if (sec.d === null) return OPQ[sec.id] ? 0 : CONN_ALL;
  const flat = decodedOf(sec);
  connSeen.fill(0);
  let bits = 0;
  for (let i0 = 0; i0 < 4096 && bits !== CONN_ALL; i0++) {
    if (connSeen[i0] || OPQ[flat[i0]]) continue;
    let sp = 0, faces = 0; connStack[sp++] = i0; connSeen[i0] = 1;
    while (sp) {
      const i = connStack[--sp], x = i & 15, z = (i >> 4) & 15, y = i >> 8;
      if (x === 15) faces |= 1; if (x === 0) faces |= 2; if (y === 15) faces |= 4; if (y === 0) faces |= 8; if (z === 15) faces |= 16; if (z === 0) faces |= 32;
      if (x < 15 && !connSeen[i + 1] && !OPQ[flat[i + 1]]) { connSeen[i + 1] = 1; connStack[sp++] = i + 1; }
      if (x > 0 && !connSeen[i - 1] && !OPQ[flat[i - 1]]) { connSeen[i - 1] = 1; connStack[sp++] = i - 1; }
      if (z < 15 && !connSeen[i + 16] && !OPQ[flat[i + 16]]) { connSeen[i + 16] = 1; connStack[sp++] = i + 16; }
      if (z > 0 && !connSeen[i - 16] && !OPQ[flat[i - 16]]) { connSeen[i - 16] = 1; connStack[sp++] = i - 16; }
      if (y < 15 && !connSeen[i + 256] && !OPQ[flat[i + 256]]) { connSeen[i + 256] = 1; connStack[sp++] = i + 256; }
      if (y > 0 && !connSeen[i - 256] && !OPQ[flat[i - 256]]) { connSeen[i - 256] = 1; connStack[sp++] = i - 256; }
    }
    for (let a = 0; a < 6; a++) if (faces & (1 << a)) for (let b = a + 1; b < 6; b++) if (faces & (1 << b)) bits |= 1 << PAIR[a * 6 + b];
  }
  return bits;
}
function secOpaque(sec) {
  if (sec.d === null) return OPQ[sec.id] === 1;
  if (sec.bits === 16) return false;
  for (let k = 0; k < sec.n; k++) if (!OPQ[sec.pal[k]]) return false;
  return true;
}
// a section with nothing to draw: all air, or every face hidden by opaque / same-id uniform neighbours
function buried(dim, e) {
  const sec = e.sec;
  if (wlog[dim].size && wlog[dim].has(secKey(e.cx, e.cy, e.cz))) return false;
  if (sec.d === null && sec.id === 0) return true;
  const op = secOpaque(sec);
  const uni = sec.d === null && (SHAPE[sec.id] === 1 || SHAPE[sec.id] === 4) ? sec.id : -1;
  if (!op && uni < 0) return false;
  const ok = (n) => secOpaque(n) || (uni >= 0 && n.d === null && n.id === uni);
  for (const [dx, dy, dz] of NB6) if (!ok(getEntry(dim, e.cx + dx, e.cy + dy, e.cz + dz).sec)) return false;
  return true;
}
const NB6 = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];

const secTiming = { ms: 0, n: 0 };
// per-section light grid kept for gameplay (world.lightAt): (sky << 4) | max(r, g, b) per cell, or
// one number when the whole section has the same value
function lightGrid() {
  const g = new Uint8Array(4096);
  let first = -1, same = true;
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
    let ri = BASE + z * RX + y * RA, o = (z << 4) + (y << 8);
    for (let x = 0; x < 16; x++, ri++, o++) {
      const r = LR[ri], gg = LG[ri], b = LB[ri];
      const v = (sky[ri] << 4) | (r > gg ? (r > b ? r : b) : (gg > b ? gg : b));
      g[o] = v;
      if (first < 0) first = v; else if (v !== first) same = false;
    }
  }
  return same ? first : g;
}
// all-air section whose 26 neighbours are all air and whose 9 columns of sky are fully open (or
// fully closed): its light is one number, no flood needed
function uniformAirLight(dim, e) {
  let lit = -1;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) { const n = getEntry(dim, e.cx + dx, e.cy + dy, e.cz + dz).sec; if (n.d !== null || n.id !== 0) return -1; }
    const bm = beamIn(dim, e.cx + dx, e.cz + dz, e.cy + 1);
    let v = bm[0];
    if (v !== 15 && v !== 0) return -1;
    if (bm !== FULL15 && bm !== ZERO) for (let k = 1; k < 256; k++) if (bm[k] !== v) return -1;
    if (v < 0 || (lit >= 0 && v !== lit)) return -1;
    lit = v;
  }
  return lit << 4;
}
// (re)mesh one section; returns true when its mesh or light changed
function meshSection(dim, e, force) { const r = meshSection0(dim, e, force); if (e.sm?.cutout) leafFirst(e.sm.cutout); e.conn = sectionConn(e.sec); account(e); return r; }
// leaf faces first in the cutout part (p.lq = their vertex count): main skips them in the chunk columns the particle leaf
// field draws, where the chunk shader discarded every one of their fragments anyway (world.js applyCull; the same pixels,
// without the vertex and fragment work). LEAFT: main's tile flags (tileInfo flag 8), sent as 'leaftiles'
let LEAFT = null;
// A snow layer lying on a leaf block goes with the leaves (Leif 220610 "snow on dynamic particle leaves": where the leaf
// field draws the crown, the layer floated as a flat white slab; the field whitens those leaves instead, leaffield.js flag 4)
let SNOWB = null, LEAFB = null;
function snowOnLeaf(p, q) {
  if (!SNOWB) { SNOWB = new Uint8Array(Math.max(65536, BLOCKS.length)); LEAFB = new Uint8Array(SNOWB.length); BLOCKS.forEach((d, i) => { if (!d) return; if (d.snowLayer) SNOWB[i] = 1; if (/leaves|leaf/.test(d.name || '') && d.cutout) LEAFB[i] = 1; }); }
  const P = p.pos; let mx = 0, my = 1e9, mz = 0;
  for (let j = q * 4; j < q * 4 + 4; j++) { mx += P[j * 3]; my = Math.min(my, P[j * 3 + 1]); mz += P[j * 3 + 2]; }
  mx /= 4; mz /= 4; const y = Math.floor(my + 0.001);
  if (y < 0 || y > 15) return false;
  for (const x of [Math.floor(mx - 0.001), Math.floor(mx + 0.001)]) for (const z of [Math.floor(mz - 0.001), Math.floor(mz + 0.001)]) {
    if (x < 0 || x > 15 || z < 0 || z > 15) continue;
    const ri = BASE + x + z * RX + y * RA;
    if (SNOWB[region[ri]] && LEAFB[region[ri - RA]]) return true;
  }
  return false;
}
function leafFirst(p) {
  if (p.lq !== undefined || !LEAFT || !p.tile || !p.v) return;
  const Q = p.v >> 2, T = p.tile; let nl = 0, sorted = true;
  const isL = new Uint8Array(Q);
  for (let q = 0; q < Q; q++) { const t = T[q * 4]; if ((t < LEAFT.length && LEAFT[t]) || snowOnLeaf(p, q)) { isL[q] = 1; if (nl !== q) sorted = false; nl++; } }
  p.lq = nl * 4;
  if (!nl || nl === Q || sorted) return;
  const order = new Int32Array(Q); let a = 0, b = nl;
  for (let q = 0; q < Q; q++) order[isL[q] ? a++ : b++] = q;
  for (const k in p) {
    const A = p[k]; if (!A || !ArrayBuffer.isView(A) || A.length % p.v) continue;
    const w = (A.length / p.v) * 4, B = new A.constructor(A.length);
    for (let i = 0; i < Q; i++) B.set(A.subarray(order[i] * w, order[i] * w + w), i * w);
    p[k] = B;
  }
}
function meshSection0(dim, e, force) {
  e.stale = false;
  WX0 = e.cx * 16; WY0 = e.cy * 16; WZ0 = e.cz * 16;
  const air = e.sec.d === null && e.sec.id === 0 && !(wlog[dim].size && wlog[dim].has(secKey(e.cx, e.cy, e.cz)));
  if (air) {
    // nothing to draw, but gameplay still wants its light
    const u = uniformAirLight(dim, e);
    const had = e.sm !== null && e.sm !== undefined;
    e.sm = null;
    if (u >= 0) { const ch = e.lg !== u; e.lg = u; e.lh = 0; return had || force || ch; }
    const t0 = performance.now();
    computeLight(dim, fillRegion(dim, e.cx, e.cy, e.cz));
    const h = lightHash();
    secTiming.ms += performance.now() - t0; secTiming.n++;
    if (!force && !had && e.lg !== undefined && h === e.lh) return false;
    e.lh = h; e.lg = lightGrid();
    return true;
  }
  if (buried(dim, e)) {
    const had = e.sm !== null && e.sm !== undefined;
    e.sm = null; e.lh = 0; e.lg = 0;
    return had || force;
  }
  const t0 = performance.now();
  const emit = fillRegion(dim, e.cx, e.cy, e.cz);
  computeLight(dim, emit);
  const h = lightHash();
  if (!force && e.sm !== undefined && h === e.lh) return false;
  e.lh = h;
  e.sm = meshAny(dim, e);
  e.lg = lightGrid();
  if (LV && e.sm && (e.sm.opaque || e.sm.cutout)) e.vol = lightVolume();
  secTiming.ms += performance.now() - t0; secTiming.n++;
  return true;
}

// Cubic chunks: every 16^3 section is its own unit on main (its own range in main's pooled region buffers, drawn,
// culled and evicted on its own). A job's reply carries only the sections whose geometry changed or that main asked
// for (need), packed into one transferable mesh per material; vertex positions are relative to the column origin
// (cx * 16, baseY, cz * 16), baseY = 16 * the lowest packed section. secs lists every packed section: a listed section
// with no range in a part is empty in that part. Long jobs post their finished sections after every slice (partial),
// so the nearest sections of a column show while its deep ones are still being generated.
// colLists: kept only for wstat (main owns what is drawn since cubic chunks)
const colLists = [new Map(), new Map(), new Map()];
function pack(dim, cx, cz, cys) {
  const out = {}, tr = [], ents = [];
  let lo = Infinity;
  for (const cy of cys) {
    let e = secs[dim].get(secKey(cx, cy, cz));
    if (!e || e.sm === undefined) { e = getEntry(dim, cx, cy, cz); meshSection(dim, e, true); }   // evicted: mesh again
    ents.push(e); lo = Math.min(lo, cy);
  }
  const baseY = (lo === Infinity ? 0 : lo) * 16;
  let y0 = Infinity, y1 = -Infinity;
  for (const part of ['opaque', 'cutout', 'trans']) {
    let v = 0;
    for (const e of ents) { const m = e.sm?.[part]; if (m) { v += m.v; y0 = Math.min(y0, e.cy * 16); y1 = Math.max(y1, e.cy * 16 + 16); } }
    if (!v) { out[part] = null; continue; }
    const p = { v, pos: new Float32Array(v * 3), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2) };
    const lvp = LV && part !== 'trans';
    if (LV) p.tile = new Uint16Array(v);
    if (lvp) p.ranges = [];
    if (part === 'trans') p.wf = new Uint8Array(v * 2);
    p.secr = [];   // [cx, cz, cy, start, count] per section
    let o = 0;
    for (const e of ents) {
      const m = e.sm?.[part]; if (!m) continue;
      if (p.tile) { if (m.tile) p.tile.set(m.tile, o); else p.tile.fill(65535, o, o + m.v); }
      if (lvp) p.ranges.push([e.cx, e.cz, e.cy, o, m.v]);
      p.secr.push(part === 'cutout' ? [e.cx, e.cz, e.cy, o, m.v, m.lq || 0] : [e.cx, e.cz, e.cy, o, m.v]);
      if (p.wf && m.wf) p.wf.set(m.wf, o * 2);
      const dy = e.cy * 16 - baseY, pos = p.pos, b = o * 3;
      pos.set(m.pos, b);
      if (dy) for (let k = b + 1, end = b + m.v * 3; k < end; k += 3) pos[k] += dy;
      p.uv.set(m.uv, o * 2); p.lt.set(m.lt, o * 4); p.fx.set(m.fx, o * 2); o += m.v;
    }
    out[part] = p;
    tr.push(p.pos.buffer, p.uv.buffer, p.lt.buffer, p.fx.buffer);
    if (p.tile) tr.push(p.tile.buffer);
    if (p.wf) tr.push(p.wf.buffer);
  }
  if (y1 < y0) { y0 = baseY; y1 = baseY + 16; }
  return { mesh: out, tr, baseY, y0, y1 };
}
// post the sections job finished since its last post (cys: geometry; job.data / job.lit / job.vol of the batch ride along)
function postBatch(job, cys, done, final) {
  const { dim, cx, cz } = job, tm = performance.now();
  const geo = [...new Set(cys)];
  const { mesh: m, tr, baseY, y0, y1 } = pack(dim, cx, cz, geo);
  JST.merges++; JST.mergeMs += performance.now() - tm;
  let data = null, bytes = 0, nd = 0;
  for (const cy of done) if (job.data.has(cy) && !job.sentData.has(cy)) { job.sentData.add(cy); (data ||= {})[cy] = getEntry(dim, cx, cy, cz).sec.toMsg(tr); bytes += secs[dim].get(secKey(cx, cy, cz))?.sec.bytes() || 0; nd++; }
  // light volumes (LV), keyed 'cx,cz,cy': each packed or asked section whose volume main has not had since it was last
  // meshed (e.vol pending), plus those main asked for. They travel with the geometry that uses them (never drawn black)
  let vols = null;
  if (LV) {
    vols = {};
    for (const cy of new Set([...geo, ...done.filter(cy => job.vol.has(cy))])) {
      const e = secs[dim].get(secKey(cx, cy, cz));
      if (!e || !e.sm || !(e.sm.opaque || e.sm.cutout) || (!e.vol && !job.vol.has(cy))) continue;
      if (!e.vol) { computeLight(dim, fillRegion(dim, cx, cy, cz)); e.vol = lightVolume(); }
      vols[cx + ',' + cz + ',' + cy] = e.vol; tr.push(e.vol.buffer); e.vol = null; account(e);
    }
  }
  let tint = null;
  if (job.tint) { tint = tintGrid(dim, cx, cz); tr.push(tint.buffer); job.tint = false; }
  // light grids for gameplay: every section whose light was recomputed, plus newly sent sections
  const light = {};
  for (const cy of new Set([...done.filter(cy => job.lit.has(cy)), ...(data ? Object.keys(data).map(Number) : [])])) {
    const lg = secs[dim].get(secKey(cx, cy, cz))?.lg;
    if (lg === undefined) continue;
    if (typeof lg === 'number') light[cy] = lg; else { const c = lg.slice(); light[cy] = c; tr.push(c.buffer); }
  }
  // visibility: face connectivity of every section of the batch (main's flood walks air sections too)
  const conn = done.map(cy => { const e = secs[dim].get(secKey(cx, cy, cz)); return e ? [cx, cz, cy, e.conn ?? (e.conn = sectionConn(e.sec))] : null; }).filter(Boolean);
  // structure markers (carts, pens, guards: systems/parity/populate.js) of this column, once per worker: the plan is built
  // here, where the generator needs it anyway; on main the castle plan cost up to 1.8 s in one tick (soak 2026-11-29)
  let marks;
  if (final && dim === curDim && !markSent.has(dim + ':' + cx + ',' + cz)) { markSent.add(dim + ':' + cx + ',' + cz); if (markSent.size > 20000) markSent.clear(); marks = columnMarkers(dim, cx, cz); }
  if (BOOT.firstMesh === undefined) { bootMark('firstMesh'); BOOT.firstJobMs = Math.round(job.ms); BOOT.firstGenMs = Math.round(job.genMs); bootSend(); }
  postMessage({ t: 'mesh', id: job.id, partial: !final, dim, cx, cz, members: [[cx, cz]], secs: geo, ox: cx * 16, oz: cz * 16, conn, es: job.es, list: job.list, mesh: m, data, light, vols, tint, gen: job.gen,
    urgent: job.p <= -2, rt: job.rt, st: job.st, wt: performance.timeOrigin + performance.now(), ms: job.ms, baseY, y0, y1, secMs: job.nsec ? job.secMs / job.nsec : 0, nsec: job.nsec, genMs: job.genMs, gens: job.gens,
    bytes, nbytes: nd, marks }, tr);
}
const markSent = new Set();
function columnMarkers(dim, cx, cz) {
  const st = gen?.st, out = [];
  if (!st?.near || !st.planOf) return out;
  const x0 = cx * 16, z0 = cz * 16;
  let sites = []; try { sites = st.near(dim, x0, z0, x0 + 15, z0 + 15) || []; } catch { return out; }
  for (const s of sites) {
    let plan; try { plan = st.planOf(s); } catch { continue; }
    if (!plan?.markers) continue;
    for (const [k, m] of plan.markers) {
      if (m.t !== 'cart' && m.t !== 'spawn') continue;
      const [x, y, z] = k.split(',').map(Number);
      if (x < x0 || x > x0 + 15 || z < z0 || z > z0 + 15) continue;
      try { out.push([k, JSON.parse(JSON.stringify(m)), x, y, z]); } catch { /* not plain data: skipped */ }
    }
  }
  return out;
}

// ---------- messages ----------
// Jobs are resumable: a column job meshes sections until the slice budget is spent and then
// yields, so an urgent edit job that arrives meanwhile is picked up within a few ms instead of
// waiting behind a whole column of streaming work.
// job: { dim, cx, cz, p, list: [cy] (sections to show), remesh: Set (light may have changed),
//        geo: Set (blocks changed: rebuild), data: Set (send block data), force (reply even if unchanged) }
const SLICE_MS = 8;
const pending = [];
const limbo = new Set(), PF_WAIT = 250;   // jobs waiting for their generation-cache read (at most PF_WAIT ms)
let scheduled = false;
const jobPrio = (j) => j.p + (j.vp ? (j.vp[j.k || 0] ?? 0) : 0);
function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(run, 0);
}
// a job that threw: report it, then retry it twice (lower priority, generator caches of that column dropped);
// after that main gets a skip so its in-flight count never sticks
function failJob(job, err) {
  const i = pending.indexOf(job); if (i >= 0) pending.splice(i, 1);
  job.tries = (job.tries || 0) + 1;
  postMessage({ t: 'error', msg: String(err && err.stack || err), cx: job.cx, cz: job.cz, cy: job.list[job.k - 1], tries: job.tries });
  try { gen?._cols?.delete?.(job.dim + ':' + job.cx + ':' + job.cz); gen?._surfCache?.delete?.(job.cx * 65536 + job.cz); } catch (e) { /* best effort */ }
  if (job.tries < 3) { job.started = false; job.p += 50; pending.push(job); }
  else postMessage({ t: 'skip', id: job.id, failed: true, dim: job.dim, cx: job.cx, cz: job.cz });
}
function run() {
  try { runJobs(); } catch (err) { postMessage({ t: 'error', msg: 'worker run: ' + String(err && err.stack || err) }); }
  finally { if (pending.length) schedule(); }
}
function runJobs() {
  scheduled = false;
  if (!coreSettled) { coreReady.then(schedule); return; }
  const t0 = performance.now();
  while (pending.length && performance.now() - t0 < SLICE_MS) {
    let bi = 0;
    // per-section priority: a streaming job ranks by its next section (main's vertical / visibility offsets, vp), so a
    // column's near sections go before another column's, and its sealed deep caves wait behind the next column's surface
    let bp = jobPrio(pending[0]);
    for (let i = 1; i < pending.length; i++) { const q = jobPrio(pending[i]); if (q < bp) { bp = q; bi = i; } }
    const job = pending[bi];
    const { dim, cx, cz } = job;
    // taken back by main after it started (round 14: a started far job used to finish its whole column, 0.3-1.4 s a section
    // on Leif's M1, while the ground under him waited): it stops at this section boundary; what it finished goes out as a
    // partial batch (quality only goes up), then one skip frees its slot and main asks again if it is still wanted
    if (job.cancelled && job.started) {
      pending.splice(bi, 1);
      if (job.out.length) { try { postBatch(job, job.out, job.list.slice(job.posted, job.k), false); } catch (err) { /* the skip below still answers the id */ } }
      postMessage({ t: 'skip', id: job.id, cancelled: true, dim: job.dim, cx: job.cx, cz: job.cz });
      continue;
    }
    if (!job.started) {
      bootMark('firstJob');
      if (dim !== curDim) { pending.splice(bi, 1); postMessage({ t: 'skip', id: job.id, dim: job.dim, cx: job.cx, cz: job.cz }); continue; }
      job.started = true; job.st = performance.timeOrigin + performance.now(); job.k = 0; job.posted = 0; job.out = []; job.sentData = new Set(); job.sentAny = false; job.changed = false; job.lit = new Set(); job.ms = 0; job.secMs = 0; job.nsec = 0; job.genMs = 0; job.gens = 0;
    }
    // any failure (generator, mesher, merge) retries the job instead of leaving a hole; it never stops the queue
    try {
      const t1 = performance.now();
      timing.genMs = 0; timing.gens = 0; secTiming.ms = 0; secTiming.n = 0;
      const done0 = job.k;
      while (job.k < job.list.length) {
        const cy = job.list[job.k++];
        const e = getEntry(dim, cx, cy, cz);
        let ch = false;
        if (e.sm === undefined || e.stale || job.remesh.has(cy) || job.geo.has(cy)) ch = meshSection(dim, e, e.sm === undefined || job.geo.has(cy));
        if (ch) { job.changed = true; job.lit.add(cy); }
        // geometry goes to main when it changed, main has none (need), or the job refreshes everything (force)
        if (ch || job.need.has(cy) || job.force) job.out.push(cy);
        if (performance.now() - t0 >= SLICE_MS) break;
      }
      job.ms += performance.now() - t1; job.secMs += secTiming.ms; job.nsec += secTiming.n; job.genMs += timing.genMs; job.gens += timing.gens;
      if (job.k < job.list.length) {
        // a slice ended inside the job: what is finished shows now (the job keeps its id until its last batch)
        const done = job.list.slice(done0, job.k);
        if (job.stream && (job.out.length || done.some(cy => job.data.has(cy)))) { postBatch(job, job.out, job.list.slice(job.posted, job.k), false); job.out = []; job.posted = job.k; job.sentAny = true; }
        continue;
      }
      pending.splice(pending.indexOf(job), 1);
      const rest = job.list.slice(job.posted);
      const want = rest.filter(cy => job.data.has(cy) && !job.sentData.has(cy));
      colLists[dim].set(cx + ',' + cz, job.list);
      if (job.gens) { VISIT.first++; VISIT.firstMs += job.ms; } else { VISIT.re++; VISIT.reMs += job.ms; }
      JST.jobs++; JST.ms += job.ms; JST.secMs += job.secMs; JST.nsec += job.nsec; JST.genMs += job.genMs; JST.gens += job.gens;
      if (!job.out.length && !want.length && !(LV && job.vol.size) && !job.tint) { postMessage({ t: 'skip', id: job.id, dim: job.dim, cx: job.cx, cz: job.cz }); continue; }
      postBatch(job, job.out, rest, true);
    } catch (err) { failJob(job, err); }
  }
  if (pending.length) schedule();
  else idleWarm();
}
// flora: build the common tree models of the biomes around spawn in 6 ms slices while no job waits
// (src/flora/place.js prewarmFlora), so the first chunks do not pay for them
let warmTimer = 0;
let warmAt = null;   // { x, z }: plan the region around the player while idle ('prewarm' from main)
function idleWarm() {
  if (warmTimer || !gen) return;
  if (!warmAt && !gen.flora?.prewarmFlora && !pregenQ.length) return;
  warmTimer = setTimeout(() => {
    warmTimer = 0;
    if (pending.length) return;   // run() calls back when the queue drains
    let more = false;
    // generation ahead (main 'pregen'): columns the player is heading for, generated now into this worker's sections
    // and the generation cache, so they only need light and a mesh when asked for. One column per idle slice, never
    // while a job waits.
    if (pregenQ.length && BOOT.firstMesh !== undefined) {
      const t0 = performance.now();
      while (pregenQ.length && performance.now() - t0 < 6 && !pending.length) {
        const q = pregenQ[0];
        if (q.dim !== curDim) { pregenQ.shift(); continue; }
        try { getEntry(q.dim, q.cx, q.cys[q.k], q.cz); } catch (e) { q.k = q.cys.length; }
        if (++q.k >= q.cys.length) { pregenQ.shift(); PREGEN.cols++; }
        PREGEN.secs++;
      }
      idleWarm(); return;
    }
    // the region plan around the player, only after this worker's first mesh: one plan item can take seconds
    // (a town or capital), and it must never sit in front of the first ring (v0.51.1: first mesh 24 s on an M1)
    if (warmAt && gen.prewarm && BOOT.firstMesh !== undefined) { try { more = gen.prewarm(warmAt.x, warmAt.z, 4, 1, warmAt.sr); } catch (e) { more = false; } if (!more) warmAt = null; more = true; }
    else if (gen.flora?.prewarmFlora) try { more = gen.flora.prewarmFlora(gen.seed, gen, 6, W.BIOMES); } catch (e) { more = false; }
    if (more) idleWarm();
  }, 2);
}
let curDim = 0;
const PREWARM = { got: 0 };   // look-ahead plan points received from main (World.prewarmTick)
const pregenQ = [], PREGEN = { cols: 0, secs: 0 };   // generation ahead: [{ dim, cx, cz, cys, k }] (main 'pregen', newest list wins)

function enqueue(job) {
  // an urgent edit job is never folded into a bigger one, so it comes back first
  const ex = pending.find(j => !j.started && j.dim === job.dim && j.cx === job.cx && j.cz === job.cz && j.urgent === job.urgent);
  if (ex) { mergeJob(ex, job); postMessage({ t: 'skip', id: job.id, merged: true, dim: job.dim, cx: job.cx, cz: job.cz }); }   // one answer per job id
  else pending.push(job);
  schedule();
}
// waterlogged cells of imported columns (record.wl, world x,y,z triples): local mesh mask now, and
// main adds them to fluids.js `waterlogged` (gameplay) once per column
function importedWaterlog(dim, cx, cz) {
  for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
    const k = colKey(IMP.world, dim, x, z);
    if (wlSent.has(k)) continue;
    const rec = IMP.cache.get(k);
    if (!rec) continue;
    wlSent.add(k);
    const wl = rec.wl;
    if (!wl || !wl.length) continue;
    const cells = [];
    for (let i = 0; i + 2 < wl.length; i += 3) {
      cells.push([wl[i], wl[i + 1], wl[i + 2], true]);
      const sk = secKey(wl[i] >> 4, wl[i + 1] >> 4, wl[i + 2] >> 4), li = (wl[i] & 15) + ((wl[i + 2] & 15) << 4) + ((wl[i + 1] & 15) << 8);
      let st = wlog[dim].get(sk); if (!st) wlog[dim].set(sk, st = new Set()); st.add(li);
    }
    editSeq++;
    postMessage({ t: 'wlimport', dim, cells });
  }
}
function mergeJob(ex, job) {
  ex.p = Math.min(ex.p, job.p); ex.gen = job.gen; ex.force = ex.force || job.force; ex.rt = job.rt;
  ex.list = job.list; ex.vp = job.vp; ex.stream = ex.stream || job.stream;   // the newest request reflects what main shows now
  for (const s of job.need) ex.need.add(s);
  for (const s of job.remesh) ex.remesh.add(s);
  for (const s of job.geo) ex.geo.add(s);
  for (const s of job.data) ex.data.add(s);
  for (const s of job.vol) ex.vol.add(s);
  ex.tint = ex.tint || job.tint; ex.es = Math.max(ex.es || 0, job.es || 0);
}

// mark cached sections whose light an edit inside [x0..x1]x[y0..y1]x[z0..z1] may change; the
// sky beam can change any depth below, so those columns are marked all the way down
function invalidate(dim, x0, y0, z0, x1, y1, z1) {
  const R = 14;
  const cx0 = (x0 - R) >> 4, cx1 = (x1 + R) >> 4, cz0 = (z0 - R) >> 4, cz1 = (z1 + R) >> 4, cyTop = (y1 + R) >> 4, cyLow = (y0 - R) >> 4;
  const gx0 = (x0 - 1) >> 4, gx1 = (x1 + 1) >> 4, gz0 = (z0 - 1) >> 4, gz1 = (z1 + 1) >> 4, gy0 = (y0 - 1) >> 4, gy1 = (y1 + 1) >> 4;
  for (const e of secs[dim].values()) {
    if (e.cx < cx0 || e.cx > cx1 || e.cz < cz0 || e.cz > cz1 || e.cy > cyTop) continue;
    if (e.cx >= gx0 && e.cx <= gx1 && e.cz >= gz0 && e.cz <= gz1 && e.cy >= gy0 && e.cy <= gy1) { e.sm = undefined; account(e); }
    else if (e.cy >= cyLow || dim !== 1) e.stale = true;
  }
  for (let cx = x0 >> 4; cx <= x1 >> 4; cx++) for (let cz = z0 >> 4; cz <= z1 >> 4; cz++) { const c = cols[dim].get(cx + ',' + cz); if (c) c.valid = false; }
}

onmessage = (e) => {
  const m = e.data;
  if (m.siteRules !== undefined) SITE_RULES.v = m.siteRules;   // R112 (main.js)
  if (m.t === 'rules') return;
  if (m.t === 'init') {
    if (m.genCache && SITE_RULES.v) m.genCache.key += '|s' + SITE_RULES.v;
    bootMark('init');
    gen = new W.WorldGen(m.seed); profGen(gen); tintCorners.clear(); waterCorners.clear(); coldCorners.clear();
    if (m.imported) gen.setImported?.(importSource(m.imported));   // the importer's edge summary: worldgen blends into it
    profGen(gen);   // setImported made a new plan
    bootMark('worldgen');
    for (const def of m.extraBlocks || []) registerBlock(def.id, def.name, def.opts);
    registerTextureVariants?.();   // same point as the main thread: after block registration
    registerOrientations();        // facing variants of orientable blocks, same point as main
    registerShapes();              // neighbour-dependent box shapes (src/shapes.js), same point as main
    if (m.texNames) mapTiles(m.texNames);
    LV = !!m.lv; SHARE = m.share === true;
    if (m.maxSecs > 0) { MAX_SECS = m.maxSecs; MAX_BYTES = Math.min(MAX_BYTES, m.maxSecs * 12e3); }   // mobile memory cap (src/mobile.js)
    if (m.maxBytes > 0) MAX_BYTES = m.maxBytes;
    IMP = m.imported ? new ImportedSource(m.imported.world, m.imported.cols) : null; wlSent.clear();
    GC = m.genCache && !m.imported ? new GenCache(m.genCache.key, m.genCache.cap) : null;
    // towns planned in earlier sessions whose sections now come from the cache: their records go to main again
    GC?.towns().then((list) => { for (const t of list) { const k = t.seed + ':' + t.id; if (TOWN_SENT.has(k)) continue; TOWN_SENT.add(k); postMessage(t); } });
    core.setMode(m.core === 'js' ? 'js' : 'wasm');
    CORE = false; coreSettled = false;
    coreReady = core.ready(m.wasmModule || null).then((ok) => { CORE = !!ok && core.useWasm(); coreSettled = true; tables(); bootMark('core'); postMessage({ t: 'core', wasm: CORE, lv: LV }); bootSend(); });
    if (m.gencore) genLoad(true, m.genModule || null, m.genHostHypot ?? null);
    tables();
    for (let d = 0; d < 3; d++) { secs[d].clear(); edits[d].clear(); cols[d].clear(); genCols[d].clear(); colLists[d].clear(); editTops[d].clear(); }
    decoded.clear(); editSeq++; memBytes = 0;
    idleWarm();
  } else if (m.t === 'route') {   // a caravan's way along the roads (src/villagers/routes.js): planned here, off the game frame
    let r = null; try { r = gen?.roadRoute?.(m.ax, m.az, m.bx, m.bz) || null; } catch (err) { r = null; }
    postMessage({ t: 'route', id: m.id, r: r && r.pts ? { pts: r.pts, len: r.len } : null });
  } else if (m.t === 'townpiece') {   // one fallen house of a town this worker planned, as it stood (src/villagers/townpiece.js)
    let r = null; try { r = townPieceCells(gen, m.sx, m.sz, m.sid, m.box); } catch (err) { r = null; }
    postMessage({ t: 'route', id: m.id, r });
  } else if (m.t === 'modgen') {
    // a mod's worldgen (src/modgen.js): src null unloads it; new sections get its features from now on
    if (m.src) loadModgen(m.key, m.src, () => gen, (src) => import(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))));
    else unloadModgen(m.key);
  } else if (m.t === 'gendebug') {
    // devtools: generator layer switches (terrain/params.js TP), mod features off, then a fresh generator
    if (m.tp) { Object.assign(TP, m.tp); if (GC) GC.off = true; }
    if (m.off) { MODGEN_OFF.clear(); for (const n of m.off) MODGEN_OFF.add(n); }
    if (gen && m.tp) { gen = new W.WorldGen(gen.seed); profGen(gen); }
  } else if (m.t === 'regen') {
    // devtools: drop the generated sections of these columns so the next job generates them again (edits stay)
    for (const [cx, cz] of m.cols) {
      for (const [k, e] of secs[m.dim]) if (e.cx === cx && e.cz === cz) { secs[m.dim].delete(k); memBytes -= e.mb || 0; }
      genCols[m.dim].delete(cx + ',' + cz);
      invalidate(m.dim, cx * 16, -4096, cz * 16, cx * 16 + 15, 4096, cz * 16 + 15);
    }
  } else if (m.t === 'register') {
    registerBlock(m.def.id, m.def.name, m.def.opts);
    registerOrientations(); registerShapes();
    variantTables?.();
    if (m.texNames) mapTiles(m.texNames);
    tables();
  } else if (m.t === 'saved') {
    // sparse player edits for this realm: [secKey, Uint16Array localIndex, Uint16Array id]
    const ed = edits[m.dim];
    ed.clear(); editSeq++; cols[m.dim].clear();
    editTops[m.dim].clear();
    for (const [k, is, ids] of m.chunks) {
      const mm = new Map(); let any = false; for (let j = 0; j < is.length; j++) { mm.set(is[j], ids[j]); if (ids[j]) any = true; } ed.set(k, mm);
      if (any) { const [x, y, z] = k.split(',').map(Number); noteEditTop(m.dim, x, y, z); }
    }
    if (m.pinned) { pinned[m.dim].clear(); for (const [k, msg] of m.pinned) pinned[m.dim].set(k, msg); dropSecs(m.dim); }
  } else if (m.t === 'prio') {   // the camera turned: queued (not started) streaming jobs take their new priority
    const np = new Map(m.list.map(([cx, cz, p]) => [cx + ',' + cz, p]));
    // streaming jobs only (edits keep theirs); started ones too (round 14: a job started 2 columns ahead kept its old
    // priority after the player turned round, and finished its column before the new ground under them)
    for (const j of pending) if (!j.urgent && (j.force || j.stream) && j.dim === m.dim) { const p = np.get(j.cx + ',' + j.cz); if (p !== undefined) j.p = p; }
  } else if (m.t === 'cancel') {
    // round 8 (Leif 235903, v0.53.73: "explore this LOD landscape for minutes without the real terrain generating around me"):
    // main takes back queued streaming jobs of columns the player has left, so the ground round them is not stuck behind
    // them. A job already started finishes; each cancelled one is answered once (a skip), which frees its slot in main
    const ids = new Set(m.ids || []);
    for (const j of limbo) if (ids.has(j.id) && !j.urgent) j.cancelled = true;   // still reading the cache: skipped when the read ends
    for (let i = pending.length - 1; i >= 0; i--) {
      const j = pending[i];
      if (!ids.has(j.id) || j.urgent) continue;
      if (j.started) { j.cancelled = true; continue; }   // stops at its next section boundary (runJobs)
      pending.splice(i, 1); postMessage({ t: 'skip', id: j.id, cancelled: true, dim: j.dim, cx: j.cx, cz: j.cz });
    }
    if (pending.some(j => j.cancelled)) schedule();
  } else if (m.t === 'pregen') {
    // the newest list replaces the old one (the player turned or moved on); at most 48 columns
    pregenQ.length = 0;
    for (const [cx, cz, lo, hi] of m.list.slice(0, 48)) { const cys = []; for (let cy = lo; cy <= hi; cy++) if (!secs[m.dim].has(secKey(cx, cy, cz))) cys.push(cy); if (cys.length) pregenQ.push({ dim: m.dim, cx, cz, cys, k: 0 }); }
    if (!pending.length) idleWarm();
  } else if (m.t === 'prewarm') {
    if (m.dim === 0) { warmAt = { x: m.x, z: m.z, sr: m.sr ?? 1 }; PREWARM.got++; if (!pending.length) idleWarm(); }   // planned once this worker has meshed its first job and its queue is empty (idleWarm)
  } else if (m.t === 'dim') {
    curDim = m.dim;
    for (let d = 0; d < 3; d++) colLists[d].clear();   // main reloads everything after a realm change
    pending.length = 0;
  } else if (m.t === 'load') {
    // list: the sections main shows of this column, in main's priority order (vp: per-section priority offsets);
    // need: sections main holds no geometry for (always sent); force: send every listed section
    const job = { id: m.id, rt: performance.timeOrigin + performance.now(), dim: m.dim, cx: m.cx, cz: m.cz, p: m.p, gen: m.gen, list: m.list || [], force: !!m.force, stream: !!m.stream,
      vp: m.vp || null, need: new Set(m.need || []), started: false,
      remesh: new Set(m.remesh || []), geo: new Set(m.geo || []), data: new Set(m.data || []), vol: new Set(m.vol || []), tint: !!m.tint, es: m.es || 0, urgent: m.p <= -3 };
    // imported worlds: fetch the 3x3 imported columns from IndexedDB first (async), then queue
    if (IMP && !IMP.ready(job.dim, job.cx, job.cz)) {
      IMP.prefetch(job.dim, job.cx, job.cz).then(() => { importedWaterlog(job.dim, job.cx, job.cz); enqueue(job); }, (err) => {
        postMessage({ t: 'error', msg: 'imported prefetch: ' + (err?.message || err), cx: job.cx, cz: job.cz }); enqueue(job);
      });
    } else if (GC && GC.on && !m.g && !GC.ready(job.dim, job.cx, job.cz)) {   // m.g: the ground under the player never waits for the cache (PF_WAIT)
      // generation cache: the 3x3 columns' cached sections into memory first (one IndexedDB read), then queue. Never longer
      // than PF_WAIT: a slow database (a trim or flush ahead in its queue) made jobs wait minutes outside the queue, where
      // a cancel could not reach them (Leif's M1, v0.53.97). Past that the job queues and generates what is not in yet.
      let done = false; const go = () => { if (done) return; done = true; limbo.delete(job); if (job.cancelled) postMessage({ t: 'skip', id: job.id, cancelled: true, dim: job.dim, cx: job.cx, cz: job.cz }); else enqueue(job); };
      limbo.add(job);
      GC.prefetch(job.dim, job.cx, job.cz).then(go, go); setTimeout(go, PF_WAIT);
    } else { if (IMP) importedWaterlog(job.dim, job.cx, job.cz); enqueue(job); }
  } else if (m.t === 'set') {
    editSeq++;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const [x, y, z, b] of m.list) {
      const cx = x >> 4, cy = y >> 4, cz = z >> 4, k = secKey(cx, cy, cz);
      const i = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
      let ed = edits[m.dim].get(k);
      if (!ed) edits[m.dim].set(k, ed = new Map());
      ed.set(i, b);
      const en = secs[m.dim].get(k);
      if (en && en.sec.set(i, b)) { decoded.delete(en.sec); account(en); }
      if (b) { noteEditTop(m.dim, cx, cy, cz); const c = cols[m.dim].get(cx + ',' + cz); if (c && cy > c.editTop) c.editTop = cy; }
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z); x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
    }
    if (m.list.length) invalidate(m.dim, x0, y0, z0, x1, y1, z1);
  } else if (m.t === 'genput') {
    // a section another worker generated
    if (m.dim === curDim && !secs[m.dim].has(m.k)) addEntry(m.dim, m.k, m.cx, m.cy, m.cz, Section.fromMsg(m.s));
  } else if (m.t === 'pin') {   // newly stored full sections (already identical to what the worker has)
    for (const [k, msg] of m.list) pinned[m.dim].set(k, msg);
  } else if (m.t === 'wl') {
    // waterlogged cells from fluids.js: { dim, reset, cells: [[x, y, z, on]] }
    const W2 = wlog[m.dim];
    if (m.reset) W2.clear();
    for (const [x, y, z, on] of m.cells) {
      const k = secKey(x >> 4, y >> 4, z >> 4), i = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
      let st = W2.get(k);
      if (on) { if (!st) W2.set(k, st = new Set()); st.add(i); }
      else if (st) { st.delete(i); if (!st.size) W2.delete(k); }
      const en = secs[m.dim].get(k); if (en) { en.sm = undefined; account(en); }
    }
    editSeq++;
  } else if (m.t === 'unload') {
    // sections age out of the LRU; dropped columns leave their 2x2 group (main asks for a re-merge)
    for (const k of m.keys) colLists[m.dim].delete(k);
    // their cached meshes and light volumes go now (the bulk of an entry; the blocks stay for a quick return, and the LRU
    // takes them later): a long flight kept every passed column's meshes until the byte cap forced the LRU (Leif
    // 2026-11-29: "we still have so many chunks loaded"). Coming back re-meshes from the blocks (sm undefined)
    const gone = new Set(m.keys); let freed = 0;
    for (const e of secs[m.dim].values()) if ((e.sm !== undefined || e.vol) && gone.has(e.cx + ',' + e.cz)) { e.sm = undefined; e.vol = null; account(e); freed++; }
    WSTAT.unloadFreed = (WSTAT.unloadFreed || 0) + freed;
  } else if (m.t === 'drop') {
    for (let d = 0; d < 3; d++) { dropSecs(d); cols[d].clear(); genCols[d].clear(); colLists[d].clear(); }
    decoded.clear();
  } else if (m.t === 'leaftiles') { LEAFT = m.a;
  } else if (m.t === 'wstat') postStat();
};
function dropSecs(d) { for (const e of secs[d].values()) memBytes -= e.mb || 0; secs[d].clear(); }
