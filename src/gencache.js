// Generation cache (chunk workers, src/worker.js): generated sections kept in IndexedDB so revisits and reloads never
// generate them again. Keyed by world key (seed + GEN_VERSION + build) and section coords; holds the generator's
// output only (before player edits: edits, pinned full sections and MP state are applied on top and always win).
//   prefetch(dim, cx, cz)   loads the 3x3 columns around a job into memory (one transaction), before it runs
//   take(dim, cx, cy, cz)   the cached section message (Section.toMsg) or undefined; read once
//   put(dim, cx, cy, cz, m) queued; written in batches every 0.5 s
// LRU: a small 'lru' store { t, b } per section; one worker at a time (Web Lock) trims the oldest down to the cap at
// start and every 5 minutes. No IndexedDB (node tests, private mode errors): every call is a no-op miss.
// Round 13 (Leif's M1, v0.53.97: chunks 0-69 while hovering, 7 jobs per worker out for 45-120 s with the worker's queue
// empty): the trim walked the whole lru index with a cursor, one event per record, each one waiting for the worker's job
// slices; IndexedDB orders the next readwrite flush behind it and every readonly prefetch behind that, so the jobs sat in
// prefetch (not cancellable, holding main's slots) for minutes. The trim now reads the store in two native calls
// (getAllKeys + getAll) and only runs when the written bytes can have passed the cap; a prefetch never holds a job
// longer than PF_WAIT ms (worker.js), and one column is read once even when several jobs ask for it.
const DB = 'ew-gencache', VER = 2;

export class GenCache {
  constructor(key, cap) {
    this.key = String(key); this.cap = cap || 300e6;
    this.on = typeof indexedDB !== 'undefined';
    this.mem = new Map(); this.fetched = new Map(); this.q = []; this.touch = new Map(); this.pf = new Map();   // pf: column -> its read in flight
    this.putBytes = 0;   // bytes written since the last trim's count
    this.db = null; this.dbP = null; this.timer = 0;
    this.stats = { hits: 0, miss: 0, puts: 0, fetches: 0, fetchMs: 0, evicted: 0, bytes: null, err: 0, why: null, offs: 0 };
    this.errRun = 0;   // errors since the last success
    if (this.on) { this.open().then(() => this.trimLater(2000), (e) => this.pause('open: ' + (e?.name || e?.message || e))); }
  }
  open() {
    if (this.dbP) return this.dbP;
    this.dbP = new Promise((res, rej) => {
      let rq; try { rq = indexedDB.open(DB, VER); } catch (e) { rej(e); return; }
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('sec')) db.createObjectStore('sec').createIndex('c', 'c');
        if (!db.objectStoreNames.contains('lru')) db.createObjectStore('lru').createIndex('t', 't');
        if (!db.objectStoreNames.contains('town')) db.createObjectStore('town').createIndex('k', 'k');
      };
      // another tab deletes or upgrades the database (?reset=all, a newer build): let it go, then come back (Leif's M1,
      // v0.53.151 19:20: the cache went off for the rest of the session and every section was generated again)
      rq.onsuccess = () => { const db = this.db = rq.result; db.onversionchange = () => { db.close(); this.pause('versionchange'); }; res(db); };
      rq.onerror = () => rej(rq.error);
      rq.onblocked = () => rej(new Error('gencache blocked'));
    });
    return this.dbP;
  }
  // off for a while (not for the session): the reason kept for the perf rows; back after `ms` with a fresh connection
  pause(why, ms = 30000) {
    this.on = false; this.stats.why = why; this.stats.offs++; this.db = null; this.dbP = null; this.errRun = 0;
    if (this.stats.offs > 5) return;   // it keeps failing: off for good
    const t = setTimeout(() => this.open().then(() => { this.on = true; }, (e) => this.pause('open: ' + (e?.name || e?.message || e), ms * 2)), ms); t.unref?.();
  }
  fail(e) { this.stats.err++; this.stats.lastErr = String(e?.name || e?.message || e).slice(0, 60); if (++this.errRun > 20) this.pause('errors: ' + this.stats.lastErr); }
  col(dim, cx, cz) { return this.key + '|' + dim + '|' + cx + '|' + cz; }
  ready(dim, cx, cz) {
    if (!this.on) return true;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (!this.fetched.has(this.col(dim, cx + dx, cz + dz))) return false;
    return true;
  }
  async prefetch(dim, cx, cz) {
    if (!this.on) return;
    const want = [], wait = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = this.col(dim, cx + dx, cz + dz); if (this.fetched.has(c)) continue;
      const f = this.pf.get(c); if (f) wait.push(f); else want.push(c);   // a column another job is reading: wait for that read
    }
    if (!want.length) { if (wait.length) await Promise.all(wait); return; }
    const t0 = performance.now();
    const read = (async () => {
      try {
        const db = await this.open();
        await new Promise((res, rej) => {
          const tx = db.transaction('sec', 'readonly'), ix = tx.objectStore('sec').index('c');
          for (const c of want) {
            const rq = ix.getAll(c);
            rq.onsuccess = () => { for (const r of rq.result || []) { const k = r.c + '|' + r.y; if (!this.mem.has(k)) this.mem.set(k, r); } };
          }
          tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
        });
        this.errRun = 0;
      } catch (e) { this.fail(e); }
      for (const c of want) { this.fetched.set(c, 1); this.pf.delete(c); }
    })();
    for (const c of want) this.pf.set(c, read);
    await read; if (wait.length) await Promise.all(wait);
    // bounded: forget the oldest fetched columns (and their unread sections) beyond 3000 columns / 60000 sections
    if (this.fetched.size > 3000) { const it = this.fetched.keys(); for (let i = 0; i < 500; i++) this.fetched.delete(it.next().value); }
    if (this.mem.size > 60000) { const it = this.mem.keys(); for (let i = 0; i < 15000; i++) this.mem.delete(it.next().value); }
    this.stats.fetches++; this.stats.fetchMs += performance.now() - t0;
  }
  take(dim, cx, cy, cz) {
    if (!this.on) return undefined;
    const k = this.col(dim, cx, cz) + '|' + cy, r = this.mem.get(k);
    if (r === undefined) { this.stats.miss++; return undefined; }
    this.mem.delete(k); this.stats.hits++;
    this.touch.set(k, r.b); this.later();
    return r.m;
  }
  put(dim, cx, cy, cz, m) {
    if (!this.on) return;
    const b = typeof m === 'number' ? 16 : 64 + (m.d?.byteLength || 0) + (m.pal?.byteLength || 0);
    this.q.push([this.col(dim, cx, cz), cy, m, b]); this.stats.puts++; this.putBytes += b;
    if (this.q.length > 4000) this.q.splice(0, this.q.length - 4000);
    this.later();
  }
  later() { if (!this.timer) { this.timer = setTimeout(() => { this.timer = 0; this.flush(); }, 500); this.timer.unref?.(); } }
  async flush() {
    if (!this.on || (!this.q.length && !this.touch.size)) return;
    const q = this.q, touch = this.touch; this.q = []; this.touch = new Map();
    try {
      const db = await this.open(), now = Date.now();
      const tx = db.transaction(['sec', 'lru'], 'readwrite'), S = tx.objectStore('sec'), L = tx.objectStore('lru');
      for (const [c, y, m, b] of q) { const k = c + '|' + y; S.put({ c, y, m, b }, k); L.put({ t: now, b }, k); }
      for (const [k, b] of touch) L.put({ t: now, b }, k);
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
      this.errRun = 0;
    } catch (e) { this.fail(e); }
  }
  // town records (structgen/town.js onTownPlan -> main structures.js): planned as a side effect of generating, so a
  // cached town would never send its record; they are kept here and replayed when a worker starts
  async putTown(m) {
    if (!this.on) return;
    try { const db = await this.open(), tx = db.transaction('town', 'readwrite'); tx.objectStore('town').put({ k: this.key, m }, this.key + '|' + m.seed + ':' + m.id); } catch (e) { this.stats.err++; }
  }
  async towns() {
    if (!this.on) return [];
    try {
      const db = await this.open();
      return await new Promise((res, rej) => { const rq = db.transaction('town', 'readonly').objectStore('town').index('k').getAll(this.key); rq.onsuccess = () => res((rq.result || []).map(r => r.m)); rq.onerror = () => rej(rq.error); });
    } catch (e) { this.stats.err++; return []; }
  }
  trimLater(ms = 300000) { const t = setTimeout(() => this.trim().finally(() => this.trimLater()), ms); t.unref?.(); }
  // oldest first down to 90 % of the cap; one worker at a time. Skipped while the last count plus what this worker wrote
  // since stays under the cap (other workers write too: each counts its own, and the first trim of a session always runs)
  async trim() {
    if (!this.on) return;
    if (this.stats.bytes != null && this.stats.bytes + this.putBytes * 6 < this.cap) return;
    const run = async () => {
      const db = await this.open();
      // two native reads in key order (keys and their { t, b }), not a cursor: a cursor is one event per record, and in a
      // busy worker each waited for a job slice (minutes for ~100 k records, every prefetch queued behind it)
      const all = await new Promise((res, rej) => {
        const tx = db.transaction('lru', 'readonly'), L = tx.objectStore('lru'), kq = L.getAllKeys(), vq = L.getAll();
        tx.oncomplete = () => { const ks = kq.result || [], vs = vq.result || [], out = new Array(ks.length); for (let i = 0; i < ks.length; i++) out[i] = [ks[i], vs[i]?.b || 0, vs[i]?.t || 0]; res(out); };
        tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
      });
      let total = 0; for (const [, b] of all) total += b;
      this.stats.bytes = total; this.putBytes = 0;
      if (total <= this.cap) return;
      all.sort((a, b) => a[2] - b[2]);
      const tx = db.transaction(['sec', 'lru'], 'readwrite'), S = tx.objectStore('sec'), L = tx.objectStore('lru');
      for (const [k, b] of all) { if (total <= this.cap * 0.9) break; S.delete(k); L.delete(k); total -= b; this.stats.evicted++; }
      await new Promise((res) => { tx.oncomplete = res; tx.onerror = res; tx.onabort = res; });
      this.stats.bytes = total;
    };
    try {
      if (globalThis.navigator?.locks?.request) await navigator.locks.request('ew-gencache-trim', { ifAvailable: true }, (lock) => lock ? run() : null);
      else await run();
    } catch (e) { this.stats.err++; }
  }
}
