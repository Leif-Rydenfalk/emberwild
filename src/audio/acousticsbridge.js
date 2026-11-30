// The main thread's side of the acoustics worker (Leif 2026-11-29: "we must optimize the sound system; how can that
// ever freeze? It should be cached and very fast, in Rust ... in parallel with the rest of the work").
// The worker (audio/acousticsworker.js, Rust kernels core/src/acoustics.rs) does all the audio's ray tracing: the
// room probe (reverb, room size), the cave rays, the air flood and the cave mouths, the portals (openings, roof, wind
// shelter), the occlusion of every positioned sound and the far rays of the echoes. This side only
//   - keeps the worker's voxel window (the sections within 4 sections sideways and 3 up/down of the listener: the
//     main thread's own Section objects as Section.toMsg gives them, and the light the renderer computed) in step:
//     a section is sent when it lands or is replaced, an edit as one cell (world.blockListeners), a section that
//     leaves the window is dropped. A few dozen identity checks a tick, no world copy here.
//   - asks for the scene of the listener's cell when it is new or something near it changed, and caches the answers
//     per cell (and the occlusion per source cell and head cell); the audio reads the cache: a Map lookup.
// Without a worker (node, a worker that failed) `ready` stays false and the audio traces on this thread as before.
import { BLOCKS } from '../blocks.js';
import * as OR from '../orient.js';
import { ABSORB, RAYS as PROBE_RAYS } from './acoustics.js';
import { DIRS as CAVE_DIRS } from './caves.js';
import { familyOf } from './materials.js';
import { blockCost } from './propagation.js';
import { portalInfo } from './portals.js';
import { reflOf } from './echoes.js';
import { acousticTables } from './acousticcore.js';
import { compileModule } from '../core/core.js';

export const WIN = { XZ: 4, Y: 3 };           // sections round the listener's section (9 x 7 x 9)
export const REFRESH_MS = 2000;
export const SYNC_PER_TICK = 48, SYNC_MS = 0.4, SCENE_CACHE = 48, OCC_PER_TICK = 48, INVAL_R = 56;
export function mainTableFns() {
  return {
    absorb: (d) => ABSORB[familyOf(d)] ?? 0.3, cost: blockCost, pinfo: portalInfo, refl: reflOf,
    base: (id) => (id >= OR.ORIENT_FIRST && id <= OR.ORIENT_LAST ? (OR.BASE[id] ?? id) : id),
  };
}
// numeric keys (the window sweep checks up to 567 sections a tick: no string per check; performance round 3)
const secK = (cx, cy, cz) => ((cx & 0xfff) * 4096 + (cz & 0xfff)) * 256 + (cy & 0xff), colK = (cx, cz) => (cx & 0xfff) * 4096 + (cz & 0xfff);
export const cellKey = (x, y, z) => Math.floor(x) + ',' + Math.floor(y) + ',' + Math.floor(z);
// the window's sections nearest first
let OFFS = null;     // the window's offsets, nearest first (sorted once)
export function windowList(cx, cy, cz, R = WIN) {
  if (!OFFS || R !== WIN) {
    const o = [];
    for (let dy = -R.Y; dy <= R.Y; dy++) for (let dz = -R.XZ; dz <= R.XZ; dz++) for (let dx = -R.XZ; dx <= R.XZ; dx++) o.push([dx, dy, dz, dx * dx + dz * dz + dy * dy * 1.5]);
    o.sort((a, b) => a[3] - b[3]); if (R !== WIN) return o.map(([dx, dy, dz, d]) => [cx + dx, cy + dy, cz + dz, d]);
    OFFS = o;
  }
  return OFFS.map(([dx, dy, dz, d]) => [cx + dx, cy + dy, cz + dz, d]);
}

export class AcousticBridge {
  constructor(A) {
    this.A = A; this.w = null; this.dead = false; this.ready = false; this.tablesN = -1; this.tgen = null;
    this.sent = new Map();          // section key -> { s, l } as last sent
    this.list = null; this.cur = 0; this.center = null; this.world = null; this.dim = null; this.cols = new Map();   // cols: the window's columns, looked up once a sweep
    this.edits = []; this.scenes = new Map(); this.scene = null; this.sceneKey = null; this.want = null; this.pend = new Set();
    this.fresh = false; this.occQ = new Map(); this.occPend = new Set(); this.seq = 0;
    this.stats = { secs: 0, edits: 0, scenes: 0, sceneMs: 0, occ: 0, occMs: 0, mainMs: 0, mainMax: 0, max: {} };
    this.gen = null;
  }
  // the worker gets the core module the chunk workers use (world.wasmModule, compiled once), else compiles its own copy
  start(game) {
    if (this.w || this.dead) return !!this.w;
    if (typeof Worker === 'undefined' || typeof window === 'undefined') { this.dead = true; return false; }
    try {
      this.w = new Worker(new URL('./acousticsworker.js', import.meta.url), { type: 'module' });
      this.w.onmessage = (e) => this.onMsg(e.data);
      this.w.onerror = (e) => { console.warn('[acoustics] worker failed; the audio traces on the main thread', e?.message || ''); this.fail(); };
      const mod = game?.world?.wasmModule;
      const send = (m) => { try { this.w?.postMessage({ t: 'init', module: m || null }); } catch { this.w?.postMessage({ t: 'init', module: null }); } };
      if (mod) send(mod); else compileModule().then(send, () => send(null));
    } catch { this.fail(); }
    return !!this.w;
  }
  fail() { try { this.w?.terminate(); } catch {} this.w = null; this.dead = true; this.ready = false; }
  // the per-tick part (audio.js tickSystem): a few hundred microseconds at most
  tick(game) {
    if (this.dead || !this.start(game)) return;
    const t0 = performance.now(), dl = t0 + SYNC_MS;
    const lap = (k, t) => { const n = performance.now(), d = n - t, M = this.stats.max; if (d > (M[k] || 0)) M[k] = +d.toFixed(2); return n; };
    if (this.tablesN !== BLOCKS.length) {          // the per-id tables, ~1 ms a tick until done (and again when mods add blocks)
      this.ready = false;
      if (!this.tgen) this.tgen = acousticTables(BLOCKS, mainTableFns());
      for (;;) { const r = this.tgen.next(); if (r.done) { const t = r.value; this.tgen = null; this.tablesN = t.n; this.w.postMessage({ t: 'tables', tables: t, rays: PROBE_RAYS, dirs: CAVE_DIRS }, [t.base.buffer, t.fl.buffer, t.absorb.buffer, t.cost.buffer, t.psky.buffer, t.pcost.buffer, t.refl.buffer]); this.sent.clear(); this.cur = 0; this.tokA = -1; break; } if (performance.now() > t0 + 0.8) { lap('tables', t0); return; } }
      lap('tables', t0);
    }
    const w = game.world, p = game.player; if (!w?.get || !p?.pos) return;
    if (w !== this.world || (w.dim | 0) !== this.dim) this.attachWorld(game, w);
    const hy = p.pos.y + (p.eye || 1.6), cx = Math.floor(p.pos.x) >> 4, cy = Math.floor(hy) >> 4, cz = Math.floor(p.pos.z) >> 4;
    const ck = secK(cx, cy, cz);
    let tl = performance.now();
    if (ck !== this.center) { this.center = ck; if (!OFFS) windowList(0, 0, 0); this.list = OFFS; this.c0x = cx; this.c0y = cy; this.c0z = cz; this.cur = 0;   // the offsets, not 567 new arrays a section crossed
      this.cols.clear(); this.dropOutside(cx, cy, cz); this.tokA = -1; }
    tl = lap('center', tl);
    if (this.edits.length) { this.w.postMessage({ t: 'set', list: this.edits }); this.edits = []; }
    // (round 6) a finished sweep starts again only when the world's sections can have changed: a mesh message landed
    // (data and light arrive with it), a section or column came or went, or 2 s passed. Standing still, the window
    // was walked in full every tick (567 lookups, 0.4 ms of the ~1.1-1.5 ms 'audio.ax' on Leif's M1) to find nothing.
    const st = w.stats, ta = st?.uploads | 0, tb = st?.sections | 0, tc = (w.cols?.size | 0) * 65536 + (w.chunks?.size | 0);
    if (this.cur !== 0 || ta !== this.tokA || tb !== this.tokB || tc !== this.tokC || t0 - (this.sweepAt || 0) > REFRESH_MS) {
      if (this.cur === 0) { this.tokA = ta; this.tokB = tb; this.tokC = tc; this.sweepAt = t0; }
      this.sync(w, dl);
    }
    tl = lap('sync', tl);
    this.ready = this.tablesN >= 0;
    // the scene of the listener's cell: from the cache, else asked for (the last one plays meanwhile)
    const key = cellKey(p.pos.x, hy, p.pos.z), s = this.scenes.get(key);
    if (s) { if (this.scene !== s) { this.scene = s; this.fresh = true; } this.sceneKey = key; }
    // a missing cell at once; the cell you stand in again every 2 s (the wind's shelter, anything a message missed)
    if ((!s || t0 - (s.got || 0) > REFRESH_MS) && !this.pend.has(key) && this.pend.size < 2) this.ask(game, key, p, hy);
    tl = lap('scene', tl);
    if (this.occQ.size) this.flushOcc(game);
    lap('occ', tl);
    const ms = performance.now() - t0; this.stats.mainMs = ms; if (ms > this.stats.mainMax) this.stats.mainMax = ms;
  }
  attachWorld(game, w) {
    this.world = w; this.dim = w.dim | 0; this.sent.clear(); this.tokA = -1; this.cols.clear(); this.scenes.clear(); this.scene = null; this.center = null; this.pend.clear();
    this.w.postMessage({ t: 'clear', dim: this.dim, seed: game.seed, imported: game.meta?.imported ? { cols: game.meta.imported.cols, edges: game.meta.imported.edges || [], coarse: game.meta.imported.coarse || null } : null });
    if (!w._acHooked && Array.isArray(w.blockListeners)) {
      w._acHooked = true;
      w.blockListeners.push((x, y, z, old, b) => { if (this.world !== w) return; this.onEdit(x, y, z, b); });
    }
  }
  onEdit(x, y, z, b) {
    if (!this.sent.has(secK(x >> 4, y >> 4, z >> 4))) return;
    this.edits.push(x, y, z, b < 0 ? 0 : b); this.stats.edits++;
    this.invalidate(x, y, z, INVAL_R, true);
  }
  // scenes whose cell is within r of (x, y, z) are traced again when next wanted; occ: the cached paths go stale too
  // (they keep playing until their new answer lands, a tick later)
  invalidate(x, y, z, r, occ = false) {
    for (const [k, sc] of this.scenes) { const c = sc.at; if (Math.abs(c[0] - x) <= r && Math.abs(c[1] - y) <= r && Math.abs(c[2] - z) <= r) this.scenes.delete(k); }
    if (occ) { const PC = this.A.prop?.cache; if (PC) for (const e of PC.values()) e.t = -1e9; }
  }
  dropOutside(cx, cy, cz) {
    const gone = [];
    for (const [k, e] of this.sent) { const a = e.cx, b = e.cy, c = e.cz; if (Math.abs(a - cx) > WIN.XZ + 1 || Math.abs(c - cz) > WIN.XZ + 1 || Math.abs(b - cy) > WIN.Y + 1) { gone.push(a, b, c); this.sent.delete(k); } }
    if (gone.length) this.w.postMessage({ t: 'drop', list: gone });
  }
  // walk the window from where the last tick stopped: send what is new or replaced, drop what has gone
  sync(w, dl) {
    const L = this.list; if (!L) return;
    let n = 0, checks = 0, out = null, tr = null;
    const N = L.length;
    while (checks < N && n < SYNC_PER_TICK) {
      if (this.cur === 0) this.cols.clear();          // a new sweep: the columns again (one may have been replaced)
      const o = L[this.cur], cx = this.c0x + o[0], cy = this.c0y + o[1], cz = this.c0z + o[2]; this.cur = (this.cur + 1) % N; checks++;
      const ckk = colK(cx, cz); let col = this.cols.get(ckk);
      if (!col) { col = w.column?.(cx, cz) || w.cols?.get?.(cx + ',' + cz); if (col) this.cols.set(ckk, col); }
      const s = col?.secs?.get(cy), l = col?.light?.get?.(cy);
      const k = secK(cx, cy, cz), e = this.sent.get(k);
      if (!s) { if (e) { this.sent.delete(k); (out ||= []).push({ cx, cy, cz, drop: true }); n++; } continue; }
      if (e && e.s === s && e.l === l) continue;
      tr ||= []; const m = { cx, cy, cz };
      if (!e || e.s !== s) m.s = s.toMsg(tr);
      if (!e || e.l !== l) m.l = l == null ? null : typeof l === 'number' ? l : (() => { const c = l.slice(); tr.push(c.buffer); return c; })();
      (out ||= []).push(m); this.sent.set(k, { s, l, cx, cy, cz }); n++; this.stats.secs++;
      if (!e || e.s !== s) this.invalidate(cx * 16 + 8, cy * 16 + 8, cz * 16 + 8, INVAL_R, !!e);
      if (this.cur === 0) break;                      // a sweep ends at the wrap (round 6: the next starts only on a change)
      if ((checks & 7) === 0 && performance.now() > dl) break;
    }
    if (out) this.w.postMessage({ t: 'secs', list: out }, tr || []);
  }
  ask(game, key, p, hy) {
    this.pend.add(key);
    const A = this.A, id = ++this.seq;
    this.w.postMessage({ t: 'scene', id, key, x: p.pos.x, y: hy, z: p.pos.z, py: p.pos.y + 1.6, dim: this.dim, wind: game.wind?.dir || null, far: !!A.farIn });
  }
  // a positioned sound's path (propagation.js Propagation.at): queued, traced in the worker with this tick's portal
  occAsk(k, pos) { if (this.occPend.has(k) || this.occQ.has(k) || this.occQ.size >= 256) return; this.occQ.set(k, [pos.x, pos.y, pos.z]); }
  flushOcc(game) {
    const A = this.A, L = A.L; if (!L) { this.occQ.clear(); return; }
    const list = []; let n = 0;
    for (const [k, s] of this.occQ) { this.occQ.delete(k); this.occPend.add(k); list.push(k, s[0], s[1], s[2]); if (++n >= OCC_PER_TICK) break; }
    const P = A.ambience?.env?.portal || null;
    this.w.postMessage({ t: 'occ', L: { x: L.x, y: L.y, z: L.z }, list, wet: A.ambience?.env?.rain || 0, portal: P ? { open: P.open, dist: P.dist, dx: P.dx, dy: P.dy, dz: P.dz, enclosed: !!P.enclosed } : null });
  }
  onMsg(m) {
    if (m.t === 'scene') {
      this.pend.delete(m.key); this.stats.scenes++; this.stats.sceneMs = m.ms;
      if (m.dim !== this.dim || !m.scene) return;
      m.scene.got = performance.now(); this.scenes.delete(m.key); this.scenes.set(m.key, m.scene);
      if (this.scenes.size > SCENE_CACHE) this.scenes.delete(this.scenes.keys().next().value);
    } else if (m.t === 'occ') {
      const PC = this.A.prop?.cache, now = this.A.now?.() ?? 0;
      for (let i = 0; i < m.res.length; i += 2) { this.occPend.delete(m.res[i]); if (PC) PC.set(m.res[i], { t: now, r: m.res[i + 1] }); }
      this.stats.occ += m.res.length / 2; this.stats.occMs = m.ms;
    } else if (m.t === 'dead') { console.warn('[acoustics] no wasm in the worker; the audio traces on the main thread'); this.fail();
    } else if (m.t === 'error') { if (!this.errLogged) { this.errLogged = true; console.warn('[acoustics] worker:', m.err); } }
  }
  census() { return { secs: this.sent.size, scenes: this.scenes.size, occQ: this.occQ.size, occPend: this.occPend.size, edits: this.edits.length }; }
}
