// Far LOD worker (module Web Worker; lod.js imports a few helpers for its main-thread fallback). Far terrain is
// Distant-Horizons-style sections (src/lod/secgen.js: the real generator's columns, surface-only, at 2^L blocks per
// cell, as vertical spans; src/lod/secmesh.js: voxel faces with hidden-face removal and greedy merge), one job per
// quadtree node: pass 1 the ground, water and canopy (the horizon first: coarse levels lead the queue), pass 2 for
// cells up to 8 blocks the real trees as voxels and the planned roads. Section data is cached in IndexedDB (seed +
// GEN_VERSION), so a world revisited is meshed from the cache at once. Background work in ~30 ms slices: the
// real-block surface ring (src/lod/farsurf.js), the 1:1 far structures (farstruct.js) and the node structure boxes
// and lights beyond them.
import * as WG from './worldgen.js';
import { importSource } from './mcimport/blend.js';
import { structureSteps, setBlockColours, siteList, siteKey, siteSections } from './lod/structures.js';
import { setupBlocks, meshSteps, siteSource, packPart } from './lod/farmesh.js';     // far detail meshed here, with the chunk mesher
import { patchSteps, patchSource, patchLight, rle, unrle, PATCH } from './lod/surfgen.js';   // the real-block surface ring
import { SN, sectionSteps, setSectionColours, sectionBuffers } from './lod/secgen.js';
import { meshSection, meshBuffers } from './lod/secmesh.js';

export const N = SN;                       // cells per section edge
export const TREE_C = 8;                   // sections with cells up to this many blocks get the real-tree pass

// ---------- cache (IndexedDB, worker side) ----------
// one database; keys 'seed|GEN|CACHE_V|dim|key' -> section span data in 'secs' (~150-300 KB each) and { b, l } (boxes,
// lights) or surface shells / sites in 'structs'. Imported worlds are not cached (their blend is not in the key).
// Any failure (private mode, quota, no IndexedDB in this worker) just falls back to generating.
const CACHE_V = 7, CACHE_CAP = 1400;      // sections kept (~300 MB worst case); more -> cleared at the next start
let db = null, dbTried = false, cacheOn = typeof indexedDB !== 'undefined';
function openCache() {
  if (db || dbTried || !cacheOn) return Promise.resolve(db);
  dbTried = true;
  return new Promise((res) => {
    try {
      const rq = indexedDB.open('ew-lod', 2);
      rq.onupgradeneeded = () => { const d = rq.result; if (d.objectStoreNames.contains('tiles')) d.deleteObjectStore('tiles'); for (const n of ['secs', 'structs']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); };
      rq.onsuccess = () => {
        db = rq.result; db.onversionchange = () => { db.close(); db = null; cacheOn = false; };
        try {   // bounded: when the store has grown past the cap, start over (the current world refills in seconds)
          const c = db.transaction('secs', 'readonly').objectStore('secs').count();
          c.onsuccess = () => { if (c.result > CACHE_CAP) for (const s of ['secs', 'structs']) { try { db.transaction(s, 'readwrite').objectStore(s).clear(); } catch { /* best effort */ } } };
        } catch { /* best effort */ }
        res(db);
      };
      rq.onerror = rq.onblocked = () => { cacheOn = false; res(null); };
    } catch { cacheOn = false; res(null); }
  });
}
function cacheGet(store, key) {
  return openCache().then(d => new Promise((res) => {
    if (!d) return res(undefined);
    try { const rq = d.transaction(store, 'readonly').objectStore(store).get(key); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(undefined); } catch { res(undefined); }
  }));
}
function cachePut(store, key, val) {
  openCache().then(d => { if (!d) return; try { d.transaction(store, 'readwrite').objectStore(store).put(val, key); } catch { /* quota: fine */ } });
}

// ---------- worker side ----------
const IS_WORKER = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
// 1:1 far structures at a voxel resolution by distance (src/lod/farmesh.js): the real blocks to 400 m, then 2, 4
// and 8 blocks per cell (a castle and its town: ~300 k quads 1:1, ~75 k at 2, ~15 k at 4, ~3 k at 8); 10 % hysteresis
export const SITE_LEVELS = [[400, 1], [1000, 2], [2000, 4], [Infinity, 8]];
const levelAt = (d) => { for (const [r, f] of SITE_LEVELS) if (d < r) return f; return 8; };
export function siteLevel(d, cur) {
  const f = levelAt(d);
  if (cur > 0 && cur !== f && (levelAt(d * 1.1) === cur || levelAt(d * 0.9) === cur)) return cur;
  return f;
}
if (IS_WORKER) {
  // Terrain jobs never wait (Leif saw sky holes while walking: the old pause stopped the tiles under unready
  // columns exactly when they were needed); within them every preview comes before any exact tile. Background work
  // (the real-block surface ring, the far structures, the tile structure jobs) runs in ~30 ms slices, takes turns,
  // gives way to any terrain job, and pauses while chunk streaming is busy or the near world is not yet playable
  // (pause.all / pause.struct, set by lod.js).
  let gen = null, seed = null, epoch = 0, queue = [], busy = false, cur = null, pause = { all: false, struct: false }, pre = null, turn = 0, lastPv = false;
  // far sites: the latest want (player position, view direction, range) from lod.js; each site goes out once per
  // level it needs (sent: key -> level, -1 = nothing to show)
  let siteWant = null, sent = new Map(), curSite = null, siteCands = null;
  const siteMem = new Map(), SITE_KEEP = 4;                       // recent sites' blocks (a level change re-meshes without IndexedDB)
  // the surface ring: lod.js's wanted patches (key, px, pz, f) in priority order; decoded shells kept for level changes
  let surfJobs = [], curSurf = null;
  const surfMem = new Map(), SURF_KEEP = 40;                      // decoded shells (~0.3-0.6 MB each)
  const rleMem = new Map(), RLE_KEEP = 500;                       // run-length coded shells (~30-80 KB): the pre-generated ring without IndexedDB
  const litMem = new Map(), LIT_KEEP = 6;                         // recent patches' light (a level change re-meshes without re-lighting)
  const keep = (m, k, v, n) => { m.delete(k); m.set(k, v); while (m.size > n) m.delete(m.keys().next().value); };
  const nextSite = () => {
    const w = siteWant; if (!w || !gen) return null;
    if (!siteCands || siteCands.w !== w) {
      let list = [];
      try { list = siteList(gen, w.x - w.r, w.z - w.r, w.x + w.r, w.z + w.r); } catch { list = []; }
      // landmarks first: footprint over distance, what the camera faces before what lies behind
      const pr = (st) => { const dx = st.x - w.x, dz = st.z - w.z, d = Math.hypot(dx, dz) + 1, foot = st.foot || st.r || 16; const face = d < 64 ? 1 : 1 + 0.8 * (1 - (dx * w.fx + dz * w.fz) / d); return d * face / Math.sqrt(foot); };
      siteCands = { w, list: list.filter(st => Math.hypot(st.x - w.x, st.z - w.z) <= w.r).sort((a, b) => pr(a) - pr(b)) };
    }
    for (const st of siteCands.list) {
      const key = siteKey(st), c = sent.get(key);
      if (c === -1) continue;
      const f = siteLevel(Math.max(0, Math.hypot(st.x - w.x, st.z - w.z) - (st.foot || st.r || 16) / 2), c);
      if (f !== c) return { st, key, f };
    }
    return null;
  };
  const post = (m, tr) => self.postMessage(m, tr);
  const partsOf = (m) => { const tr = []; if (m) for (const k of ['opaque', 'cutout', 'water']) { const p = m[k] && packPart(m[k]); if (p) { tr.push(p.pos.buffer, p.uv.buffer, p.lt.buffer, p.fx.buffer, p.fc.buffer); if (p.tile) tr.push(p.tile.buffer); } } return tr; };
  const drop = (j) => { const i = queue.indexOf(j); if (i >= 0) queue.splice(i, 1); };
  const ckey = (job) => pre ? pre + job.dim + '|' + job.key : null;
  // ---- background: the surface ring (src/lod/farsurf.js; may run on its own LOD worker). One patch at a time:
  // its shell and the shells of its 8 neighbours (the light crosses patch borders: patchLight), each from memory,
  // the run-length cache, IndexedDB or the generator; then its light, then its mesh at the level asked. f 0: shell
  // only (pre-generation outside the view: the patch is ready before it is needed, posted as 'surfgen')
  const shellKey = (px, pz) => px + ':' + pz;
  const getShell = async (px, pz) => {
    const k = shellKey(px, pz);
    let P = surfMem.get(k);
    if (P) return P;
    let rec = rleMem.get(k);
    if (!rec && pre) { rec = await cacheGet('structs', pre + 'surf2|' + k); if (rec) keep(rleMem, k, rec, RLE_KEEP); }
    if (!rec) return undefined;                                 // never generated
    if (rec.none) return null;                                  // nothing there (out of the world)
    P = { px, pz, y0: rec.y0, H: rec.H, grid: unrle(rec.r, PATCH * PATCH * rec.H), tAny: rec.ta, tOpq: rec.to };
    keep(surfMem, k, P, SURF_KEEP);
    return P;
  };
  const putShell = (px, pz, P) => {
    const k = shellKey(px, pz), ck = pre ? pre + 'surf2|' + k : null;
    let rec = { none: 1 };
    if (P) { keep(surfMem, k, P, SURF_KEEP); const R = rle(P.grid); if (R) rec = { r: R, y0: P.y0, H: P.H, ta: P.tAny, to: P.tOpq }; }
    keep(rleMem, k, rec, RLE_KEEP);
    if (ck) cachePut('structs', ck, rec);
  };
  const surfWanted = () => { if (!surfWant || surfWant.jobs !== surfJobs) surfWant = { jobs: surfJobs, set: new Set(surfJobs.map(j => j.key)) }; return surfWant.set; };
  let surfWant = null;
  const runSurf = async () => {
    if (!curSurf) {
      const job = surfJobs.shift(); if (!job) return false;
      curSurf = { job, t0: performance.now(), todo: null, gen: null, gk: null, it: null, lit: null, ms: { gen: 0, light: 0, mesh: 0 } };
    }
    const c = curSurf, job = c.job, t1 = performance.now();
    try {
      // 1. the shells: the patch itself, then (meshing only) the neighbours that are wanted too
      if (!c.todo) {
        c.todo = [[job.px, job.pz]];
        if (job.f > 0) { const W = surfWanted(); for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && W.has(shellKey(job.px + dx, job.pz + dz))) c.todo.push([job.px + dx, job.pz + dz]); }
      }
      while (c.todo.length || c.gen) {
        if (c.gen) {
          let r; while (!(r = c.gen.next()).done) if (performance.now() - t1 > 30) break;
          c.ms.gen += performance.now() - t1;
          if (!r.done) return true;
          putShell(c.gk[0], c.gk[1], r.value); c.gen = null;
          return true;
        }
        const [qx, qz] = c.todo[0];
        const P = await getShell(qx, qz);
        if (job.epoch !== epoch) { curSurf = null; return true; }
        c.todo.shift();
        if (P === undefined) { c.gen = patchSteps(gen, qx, qz); c.gk = [qx, qz]; return true; }
        if (qx === job.px && qz === job.pz && !P) { post({ t: 'surfmesh', key: job.key, epoch, f: job.f, parts: null }); curSurf = null; return true; }
        if (performance.now() - t1 > 30) return true;
      }
      if (job.f === 0) { post({ t: 'surfgen', key: job.key, epoch, ms: c.ms.gen }); curSurf = null; return true; }
      const P = surfMem.get(job.key) || await getShell(job.px, job.pz);
      if (!P) { post({ t: 'surfmesh', key: job.key, epoch, f: job.f, parts: null }); curSurf = null; return true; }
      // 2. the light (the chunk lighting over the patch and its neighbours' edges)
      if (!c.lit) {
        const t = performance.now(), nb = new Map();
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx || dz) nb.set(dx + ',' + dz, surfMem.get(shellKey(job.px + dx, job.pz + dz)) || null);
        c.lit = litMem.get(job.key) || patchLight(P, (dx, dz) => nb.get(dx + ',' + dz), gen);
        keep(litMem, job.key, c.lit, LIT_KEEP);
        c.ms.light += performance.now() - t;
        return true;
      }
      // 3. the mesh (the chunk mesher with the chunk atlas, at the level asked)
      const ox = job.px * PATCH, oz = job.pz * PATCH, t2 = performance.now();
      if (!c.it) c.it = meshSteps(patchSource(P, gen, c.lit), job.f, ox, oz, !!job.near, true);   // patches carry their water (sites do not)
      let r; while (!(r = c.it.next()).done) if (performance.now() - t1 > 30) break;
      c.ms.mesh += performance.now() - t2;
      if (!r.done) return true;
      const m = r.value, L = c.lit.lights;
      post({ t: 'surfmesh', key: job.key, epoch, f: job.f, near: !!job.near, ox, oz, y0: P.y0, y1: P.y0 + P.H - 1, parts: m, quads: m?.quads || 0, lights: L ? L.slice() : null, ms: c.ms, wall: performance.now() - c.t0 }, partsOf(m));
    } catch (err) { post({ t: 'surfmesh', key: job.key, epoch, f: job.f, parts: null, err: String(err && err.message || err).slice(0, 200) }); }
    curSurf = null;
    return true;
  };
  // ---- background: 1:1 far structures (src/lod/farstruct.js): nearest landmark first; a site's blocks come from
  // memory, IndexedDB or block emission, then they are meshed at the level its distance asks for
  const runSite = async () => {
    if (!curSite) {
      const nx = nextSite(); if (!nx) return false;
      const { st, key, f } = nx, ck = pre ? pre + 'site|' + key : null, ep = epoch;
      sent.set(key, f);
      let d = siteMem.get(key) || null;
      if (!d && ck) {
        const hit = await cacheGet('structs', ck);
        if (ep !== epoch) return true;
        if (hit && hit.none) { sent.set(key, -1); return true; }
        if (hit && hit.ids) d = Object.assign({}, hit.v, { secs: hit.secs, ids: hit.ids, lit: hit.lit, lights: hit.lights });
      }
      curSite = { key, f, ck, d, emit: d ? null : siteSections(gen, st), it: null };
    }
    const c = curSite, t1 = performance.now();
    try {
      if (c.emit) {
        let r; while (!(r = c.emit.next()).done) if (performance.now() - t1 > 30) break;
        if (!r.done) return true;
        c.emit = null; c.d = r.value;
        if (!c.d) { if (c.ck) cachePut('structs', c.ck, { none: 1 }); sent.set(c.key, -1); curSite = null; return true; }
        if (c.ck) { const d = c.d; cachePut('structs', c.ck, { v: { x0: d.x0, z0: d.z0, x1: d.x1, z1: d.z1, y0: d.y0, y1: d.y1 }, secs: d.secs, ids: d.ids, lit: d.lit, lights: d.lights }); }
        return true;
      }
      const d = c.d;
      keep(siteMem, c.key, d, SITE_KEEP);
      if (!c.it) c.it = meshSteps(siteSource(d), c.f, d.x0, d.z0);
      let r; while (!(r = c.it.next()).done) if (performance.now() - t1 > 30) break;
      if (!r.done) return true;
      const m = r.value;
      post({ t: 'site', key: c.key, epoch, f: c.f, x0: d.x0, z0: d.z0, x1: d.x1, z1: d.z1, y0: d.y0, y1: d.y1, ox: d.x0, oz: d.z0, parts: m, quads: m?.quads || 0, lights: d.lights ? d.lights.slice() : null }, partsOf(m));
    } catch (err) { post({ t: 'site', key: c.key, epoch, f: c.f, parts: null, err: String(err && err.message || err).slice(0, 200) }); }
    curSite = null;
    return true;
  };
  // ---- background: the node structure jobs (coarse / exact boxes and lights of the plan's structures, beyond the
  // 1:1 far sites). pause.struct (chunk streaming busy): only the coarse pass runs (a plan + milliseconds per site),
  // the block emission waits for calm; structureSteps asks exactOK() per site
  const runStruct = async () => {
    const t0 = performance.now();
    if (!cur) {
      const qi = queue.findIndex(j => j.struct); if (qi < 0) return false;   // terrain jobs may still wait (they take turns with background)
      const job = queue.splice(qi, 1)[0];
      const ck = ckey(job), hit = ck ? await cacheGet('structs', ck) : undefined;
      if (job.epoch !== epoch) return true;
      // a finished summary (m 0) ends the job; a coarse one (m 1: the exact pass never ran) shows at once and the
      // job goes on below to finish it
      if (hit && (hit.b || hit.l)) { post({ t: 'boxes', key: job.key, epoch: job.epoch, boxes: hit.b || null, lights: hit.l || null, more: !!hit.m, ms: 0, cached: true }, [hit.b, hit.l].filter(Boolean).map(a => a.buffer)); if (!hit.m) return true; }
      const s = job.size / N, it = (function* () {
        const st = yield* structureSteps(gen, job.x, job.z, job.size, s, 2, () => !pause.struct);   // at most 2 new plans and one block emission per job
        return { boxes: st?.boxes || null, lights: st?.lights || null, more: !!st?.more };
      })();
      cur = { job, it, t0, ck };
    }
    try {
      let r;
      while (!(r = cur.it.next()).done) if (performance.now() - t0 > 30) break;
      if (r.done) {
        const b = r.value?.boxes || null, li = r.value?.lights || null, more = !!r.value?.more;
        if (cur.ck && (b || li)) cachePut('structs', cur.ck, { b: b && b.slice(), l: li && li.slice(), m: more ? 1 : 0 });   // m 1: coarse so far, a revisit shows it at once and finishes it
        post({ t: 'boxes', key: cur.job.key, epoch: cur.job.epoch, boxes: b, lights: li, more, ms: performance.now() - cur.t0 }, [b, li].filter(Boolean).map(a => a.buffer)); cur = null;
      }
    } catch (err) { post({ t: 'boxes', key: cur.job.key, epoch: cur.job.epoch, boxes: null, err: String(err && err.stack || err).slice(0, 300) }); cur = null; }
    return true;
  };
  // ---- sections: mesh a section's data and post it (the mesh buffers move to the main thread)
  const postSec = (job, pass, d, cached, msGen) => {
    const m = meshSection(d);
    post({ t: 'sec', key: job.key, epoch: job.epoch, pass, pos: m.pos, col: m.col, inf: m.inf, ps: m.ps, quads: m.quads, minY: m.minY, maxY: m.maxY, lights: d.lights ? d.lights.slice() : null, trees: d.treeN || 0, ms: { gen: msGen, mesh: m.ms }, cached }, meshBuffers(m));
  };
  const secKey = (job, pass) => pre ? pre + job.dim + '|sec|' + job.key + '|' + pass : null;
  // pass 2 (background, sliced): the real trees and roads of a near section (cells up to TREE_C blocks)
  let curSec = null;
  const runSec2 = async () => {
    const t1 = performance.now();
    if (!curSec) {
      const qi = queue.findIndex(j => !j.struct && !j.pv && j.trees); if (qi < 0) return false;
      const job = queue.splice(qi, 1)[0], ck = secKey(job, 2);
      const hit = ck ? await cacheGet('secs', ck) : undefined;
      if (job.epoch !== epoch) return true;
      if (hit && hit.cnt) { postSec(job, 2, hit, true, 0); return true; }
      curSec = { job, ck, it: sectionSteps(gen, job.x, job.z, job.size, { trees: true }), t0: performance.now(), ms: 0 };
    }
    const c = curSec;
    try {
      let r; while (!(r = c.it.next()).done) if (performance.now() - t1 > 30) break;
      c.ms += performance.now() - t1;
      if (!r.done) return true;
      if (c.ck) cachePut('secs', c.ck, r.value);
      postSec(c.job, 2, r.value, false, c.ms);
    } catch (err) { post({ t: 'secfail', key: c.job.key, epoch: c.job.epoch, pass: 2, err: String(err && err.stack || err).slice(0, 300) }); }
    curSec = null;
    return true;
  };
  const step = async () => {
    busy = true;
    const next = () => { busy = false; kick(); };
    if (!gen) { busy = false; return; }
    // pass 1 where nothing shows yet (urgent: the horizon in a few seconds) always first, never waiting; pass 1 of a
    // refinement (an ancestor already shows there) takes turns with one background slice (the surface ring, the tree
    // pass, the far sites) once the near world is playable, so the ring is never starved behind hundreds of sections
    let ti = queue.findIndex(j => !j.struct && j.pv && j.urgent);
    if (ti < 0) { ti = queue.findIndex(j => !j.struct && j.pv); if (ti >= 0 && lastPv && !pause.all && bgLeft2()) ti = -1; }
    lastPv = ti >= 0;
    if (ti >= 0) {
      const job = queue[ti];
      job.pv = false;
      if (!job.trees) drop(job);
      const ck2 = job.trees ? secKey(job, 2) : null, ck1 = secKey(job, 1);
      let hit = ck2 ? await cacheGet('secs', ck2) : undefined, pass = 2;
      if (!(hit && hit.cnt)) { hit = ck1 ? await cacheGet('secs', ck1) : undefined; pass = 1; }
      if (job.epoch !== epoch) { drop(job); return next(); }
      try {
        if (hit && hit.cnt) { if (pass === 2) drop(job); postSec(job, pass, hit, true, 0); }
        else {
          const t = performance.now(), d = (() => { const it = sectionSteps(gen, job.x, job.z, job.size, {}); let r; while (!(r = it.next()).done); return r.value; })();
          if (ck1) cachePut('secs', ck1, d);
          postSec(job, 1, d, false, performance.now() - t);
        }
      } catch (err) { drop(job); post({ t: 'secfail', key: job.key, epoch: job.epoch, pass: 1, err: String(err && err.stack || err).slice(0, 300) }); }   // never stall the queue
      return next();
    }
    if (pause.all) { busy = false; return; }                            // the near world is not playable yet: background work waits (mid-job too)
    // block generation and emission (surface ring, far structures, the tree pass) wait while chunk streaming is busy;
    // the structure jobs' coarse pass still runs then
    // the surface ring keeps going at a quarter duty (one ~30 ms slice, then ~90 ms idle): the ring round the player
    // must be ready before it is seen, and the chunk workers keep three quarters of this core
    if (pause.struct && (curSurf || surfJobs.length)) {
      let did = false; try { did = await runSurf(); } catch { did = false; }
      if (did) { busy = false; setTimeout(() => { if (!busy) { busy = true; step(); } }, 90); return; }
    }
    const runs = pause.struct ? [runStruct] : [runSurf, runSec2, runSite, runStruct];
    turn = (turn + 1) % runs.length;
    // the surface ring is near and what the eye reads first: it gets every other turn
    const order = runs.length === 4 ? [[runSurf, runSec2, runSite, runStruct], [runSec2, runSurf, runStruct, runSite], [runSurf, runSite, runSec2, runStruct], [runStruct, runSurf, runSec2, runSite]][turn] : runs;
    for (const run of order) { let did = false; try { did = await run(); } catch { did = false; } if (did) return next(); }
    busy = false;
    if (queue.some(j => !j.struct && j.pv)) kick();                    // sections still waiting (their turn went to the background)
  };
  const sitesLeft = () => !!curSite || (!!siteWant && (!siteCands || siteCands.w !== siteWant || !!nextSite()));
  const bgLeft = () => queue.length || cur || curSec || sitesLeft() || !!curSurf || surfJobs.length > 0;
  const bgLeft2 = () => (pause.struct ? (!!curSurf || surfJobs.length > 0 || !!cur || queue.some(j => j.struct)) : (!!cur || !!curSec || !!curSurf || surfJobs.length > 0 || sitesLeft() || queue.some(j => j.struct || (!j.pv && j.trees))));   // background work that can run now
  const kick = () => { if (!busy && gen && (queue.some(j => !j.struct && j.pv) || (!pause.all && bgLeft()))) { busy = true; setTimeout(step, 0); } };
  self.onmessage = (e) => {
    const m = e.data;
    if (m.t === 'init' && m.colours) setBlockColours(m.colours);
    if (m.t === 'init') { setSectionColours(m.colours, m.tintKinds); curSec = null; }
    if (m.t === 'init') {
      cur = null;
      setupBlocks(m.extraBlocks, m.texNames, !!m.lv);                         // block ids and atlas tiles as the main thread has them
      if (m.seed !== seed || m.imported !== undefined) { seed = m.seed; gen = new WG.WorldGen(seed); if (m.imported) gen.setImported?.(importSource(m.imported)); }   // far terrain over and round an imported world
      epoch = m.epoch; queue = []; sent = new Map(); curSite = null; siteCands = null; siteWant = null; surfJobs = []; curSurf = null; siteMem.clear(); surfMem.clear(); rleMem.clear(); litMem.clear();
      pre = m.imported || m.seed == null ? null : String(m.seed) + '|' + (WG.GEN_VERSION ?? 0) + '|' + CACHE_V + '|';
    }
    else if (m.t === 'sites') { if (m.epoch === epoch) { siteWant = m.want; kick(); } }
    else if (m.t === 'sitedrop') { if (m.epoch === epoch) for (const k of m.keys) sent.delete(k); }
    else if (m.t === 'surf') { if (m.epoch === epoch) { surfJobs = curSurf ? m.jobs.filter(j => !(j.key === curSurf.job.key && j.f === curSurf.job.f)) : m.jobs; for (const j of surfJobs) j.epoch = epoch; kick(); } }
    else if (m.t === 'pause') { pause = { all: !!m.all, struct: !!m.struct }; kick(); }
    else if (m.t === 'queue') { if (m.epoch === epoch) { queue = m.jobs.filter(j => !(cur && j.struct && j.key === cur.job.key) && !(curSec && !j.struct && j.key === curSec.job.key && !j.pv)); kick(); } }
  };
}
