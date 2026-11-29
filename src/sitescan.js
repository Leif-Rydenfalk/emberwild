// Structure-site scans without a frame spike (performance owner 2026-11-29). gen.st.near over a big box plans every
// structure cell in it: a cold 1500-block tile was 0.5-2.6 s of one frame on Leif's M1 (tick:audio.far+caves), and
// it filled the main thread's site cache (structures.js SITE_CACHE, ~150 MB at the cap) with sites nobody draws.
//   sites.scan(game, key, dim, box, filter, done)   one scan per key at a time; done(list) with plain site records
//     - in the browser: src/sitesworker.js (its own WorldGen of the world's seed) answers; nothing runs here
//     - without a worker (node tests, reels, a worker that failed): the box is walked here in 128-block sub-tiles,
//       a few per call to step(), within MS per call (the union of sub-tile near() is exactly near() of the box)
//   filter: { kinds: [...names] } or { re: [RegExp, ...] } on s.kind || s.type
// Pure parts (match, plainSite, tiles) are tested in test/sitescan.test.mjs.
export const SUB = 128, MS = 1.5;
export function match(s, f) {
  const k = String(s?.kind || s?.type || '');
  if (f?.kinds && !f.kinds.includes(k)) return false;
  if (f?.re && !f.re.some(r => r.test(k))) return false;
  return true;
}
// a site as plain data: primitives and small plain objects; never a plan or a cache (keys starting with _)
export function plainSite(s) {
  const o = {};
  for (const k in s) {
    if (k === 'plan' || k[0] === '_') continue;
    const v = s[k], t = typeof v;
    if (t === 'number' || t === 'string' || t === 'boolean' || v === null) o[k] = v;
    else if (t === 'object') { try { const j = JSON.stringify(v); if (j && j.length < 4096) o[k] = JSON.parse(j); } catch { /* cycles, big data: left out */ } }
  }
  return o;
}
export const siteId = (r) => (r.type || r.kind) + ':' + r.id + ':' + r.x + ':' + r.z;
// the sub-tiles of a box, row by row
export function tiles(x0, z0, x1, z1, sub = SUB) {
  const out = [];
  for (let z = z0; z < z1; z += sub) for (let x = x0; x < x1; x += sub) out.push([x, z, Math.min(x1, x + sub), Math.min(z1, z + sub)]);
  return out;
}

export class SiteScan {
  constructor() { this.w = null; this.dead = false; this.seq = 1; this.wait = new Map(); this.jobs = new Map(); this.stats = { asked: 0, worker: 0, local: 0, ms: 0 }; }
  start() {
    if (this.w || this.dead) return !!this.w;
    if (typeof Worker === 'undefined' || typeof window === 'undefined') { this.dead = true; return false; }
    try {
      this.w = new Worker(new URL('./sitesworker.js', import.meta.url), { type: 'module' });
      this.w.onmessage = (e) => { const m = e.data, f = this.wait.get(m.id); if (f) { this.wait.delete(m.id); f(m.sites); } };
      this.w.onerror = (e) => { console.warn('[sitescan] worker failed; scans run here in slices', e?.message || ''); this.w = null; this.dead = true; const fs = [...this.wait.values()]; this.wait.clear(); for (const f of fs) f(null); };
    } catch { this.w = null; this.dead = true; }
    return !!this.w;
  }
  busy(key) { return this.jobs.has(key); }
  // start a scan (ignored while one with this key runs); done(list | null)
  scan(game, key, dim, x0, z0, x1, z1, filter, done) {
    if (this.jobs.has(key)) return false;
    this.stats.asked++;
    const J = { key, done, filter };
    this.jobs.set(key, J);
    const finish = (list) => { if (this.jobs.get(key) === J) this.jobs.delete(key); try { done(list); } catch (e) { console.error('sitescan', e); } };
    if (this.start()) {
      const id = this.seq++;
      this.wait.set(id, (list) => {
        if (list) { this.stats.worker++; return finish(list); }
        J.local = this.local(game, dim, x0, z0, x1, z1, filter); J.finish = finish;     // the worker could not: slices here
      });
      const meta = game.meta?.imported;
      try {
        this.w.postMessage({ id, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null, dim, x0, z0, x1, z1, kinds: filter?.kinds || null, re: filter?.re ? filter.re.map(r => r.source) : null });
        return true;
      } catch { this.wait.delete(id); }
    }
    J.local = this.local(game, dim, x0, z0, x1, z1, filter); J.finish = finish;
    return true;
  }
  local(game, dim, x0, z0, x1, z1, filter) { return { game, dim, filter, t: tiles(x0, z0, x1, z1), i: 0, got: new Map() }; }
  // run the local (no worker) scans for up to ms; call every tick
  step(ms = MS) {
    if (!this.jobs.size) return;
    const t0 = performance.now();
    for (const J of [...this.jobs.values()]) {
      const L = J.local; if (!L) continue;
      const st = L.game.gen?.st;
      while (L.i < L.t.length) {
        const [a, b, c, d] = L.t[L.i++];
        try { for (const s of st?.near?.(L.dim, a, b, c, d) || []) if (match(s, L.filter)) L.got.set(siteId(s), s); } catch { /* skip the tile */ }
        if (performance.now() - t0 > ms) break;
      }
      if (L.i >= L.t.length) { this.stats.local++; J.local = null; J.finish([...L.got.values()]); }
      if (performance.now() - t0 > ms) break;
    }
    this.stats.ms = performance.now() - t0;
  }
}
// one for the game (far calls, callers, empires share the worker)
export const sites = new SiteScan();
