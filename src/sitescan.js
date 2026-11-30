// Structure-site scans without a frame spike (performance owner 2026-11-29). gen.st.near over a big box plans every
// structure cell in it: a cold 1500-block tile was 0.5-2.6 s of one frame on Leif's M1 (tick:audio.far+caves), and
// it filled the main thread's site cache (structures.js SITE_CACHE, ~150 MB at the cap) with sites nobody draws.
//   sites.scan(game, key, dim, box, filter, done)   one scan per key at a time; done(list) with plain site records
//     - in the browser: src/sitesworker.js (its own WorldGen of the world's seed) answers; nothing runs here
//     - without a worker (node tests, reels, a worker that failed): the box is walked here in 128-block sub-tiles,
//       a few per call to step(), within MS per call (the union of sub-tile near() is exactly near() of the box)
//   filter: { kinds: [...names] } or { re: [RegExp, ...] } on s.kind || s.type
// Pure parts (match, plainSite, tiles) are tested in test/sitescan.test.mjs.
import { system } from './registry.js';
let warmNodes = null;   // plan3d/index.js, loaded with the first nodes request (kept out of this module's static imports)
export const SUB = 128, MS = 1.5, WARM_R = 224, WARM_MOVE = 64, WARM_CAP = 140000;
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
      this.w.onmessage = (e) => { const m = e.data, f = this.wait.get(m.id); if (f) { this.wait.delete(m.id); f(m.sites, m.entries, m.rec, m.reach); } };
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
  // warm the main thread's site cache round (x, z) from the worker (sitesworker.js warm): entries this thread lacks are
  // added; a site object this thread already has is reused, so raw candidate and spaced cell stay one object
  // spot: a small box round one cold structureAtSoft (round 5), its own one-at-a-time slot, merged even past WARM_CAP
  warm(game, x, z, r = WARM_R, spot = false) {
    const busy = spot ? 'spotBusy' : 'warmBusy';
    if (this[busy] || !this.start()) return false;
    const st = game.gen?.st; if (!st?.sites) return false;
    const id = this.seq++; this[busy] = true;
    this.wait.set(id, (list, entries, rec, reach) => {
      this[busy] = false; if (!entries || game.gen?.st !== st) return;
      if (reach?.length) { const RC = st._reachC || (st._reachC = new Map()); for (const [k, r] of reach) if (!RC.has(k)) RC.set(k, r); if (RC.size > 60000) for (const k of [...RC.keys()].slice(0, RC.size - 60000)) RC.delete(k); this.stats.reach = (this.stats.reach || 0) + reach.length; }   // the worker measured these structures' reach (round 4)
      const M = st.sites; if (M.size > WARM_CAP && !spot) return;
      const same = new Map();
      for (const [k, v] of entries) { const mine = M.get(k); if (v && mine) same.set(v, mine); }
      let n = 0;
      for (const [k, v] of entries) if (!M.has(k)) { M.set(k, v && same.has(v) ? same.get(v) : v); n++; }
      this.stats.warmed = (this.stats.warmed || 0) + n;
    });
    const meta = game.meta?.imported;
    try { this.w.postMessage({ id, warm: true, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null, dim: 0, x0: x - r, z0: z - r, x1: x + r, z1: z + r }); }
    catch { this.wait.delete(id); this.warmBusy = false; return false; }
    return true;
  }
  // named site cells ([type, gx, gz]) planned in the worker and merged into this thread's site cache like warm();
  // done() when they are in (or the worker could not); false without a worker
  cells(game, list, done) {
    if (!this.start()) return false;
    const st = game.gen?.st; if (!st?.sites) return false;
    const id = this.seq++;
    this.wait.set(id, (l, entries) => {
      if (entries && game.gen?.st === st && st.sites.size <= WARM_CAP) { const M = st.sites, same = new Map(); for (const [k, v] of entries) { const mine = M.get(k); if (v && mine) same.set(v, mine); } for (const [k, v] of entries) if (!M.has(k)) M.set(k, v && same.has(v) ? same.get(v) : v); }
      try { done(); } catch (e) { console.error('sitescan cells', e); }
    });
    const meta = game.meta?.imported;
    try { this.w.postMessage({ id, cells: list, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null }); }
    catch { this.wait.delete(id); return false; }
    return true;
  }
  // an underworld site's living record (plan3d siteRecord: its whole plan, 100-350 ms cold on debian) from the worker:
  // done({ residents, town, sounds } | null); false when there is no worker (the caller plans it here, as before)
  under(game, n, done) {
    if (!this.start()) return false;
    const id = this.seq++; this.stats.under = (this.stats.under || 0) + 1;
    this.wait.set(id, (list, entries, rec) => { try { done(rec || null); } catch (e) { console.error('sitescan under', e); } });
    const meta = game.meta?.imported;
    try { this.w.postMessage({ id, under: true, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null, gx: n.gx, gy: n.gy, gz: n.gz }); }
    catch { this.wait.delete(id); return false; }
    return true;
  }
  // a generated chest's loot parts (structures.js lootParts: the chest's place, a cold structure plan) from the worker:
  // done(parts | null); false when there is no worker (the caller resolves it here, as before)
  loot(game, x, y, z, dim, luck, done) {
    if (!this.start()) return false;
    const id = this.seq++; this.stats.loot = (this.stats.loot || 0) + 1;
    this.wait.set(id, (list, entries, rec) => { try { done(rec || null); } catch (e) { console.error('sitescan loot', e); } });
    const meta = game.meta?.imported;
    try { this.w.postMessage({ id, loot: true, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null, x, y, z, dim, luck: !!luck }); }
    catch { this.wait.delete(id); return false; }
    return true;
  }
  // a whitelisted generator query (sitesworker.js call) answered in the worker: done(result | null); false without a worker
  call(game, name, args, done) {
    if (!this.start()) return false;
    const id = this.seq++; this.stats.calls = (this.stats.calls || 0) + 1;
    this.wait.set(id, (list, entries, rec) => { try { done(rec ?? null); } catch (e) { console.error('sitescan call', e); } });
    const meta = game.meta?.imported;
    try { this.w.postMessage({ id, call: name, args, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null }); }
    catch { this.wait.delete(id); return false; }
    return true;
  }
  // the underworld nodes round (x, y, z) from the worker into this thread's plan3d cache (sitesNear, villagers' towns
  // below, the underworld's residents read them); one request at a time
  // (round 6) r 224 and ry 176: the warm-up is centred 3 s ahead and redone only after 64 blocks or 32 up / down, and the
  // readers look 72-96 blocks round the player, so the old 160 x 128 box left their edge cold (an 8 s fallback plan here)
  nodes(game, x, y, z, r = 224, ry = 176) {
    if (this.nodesBusy || !this.start() || !game.gen) return false;
    const id = this.seq++, gen = game.gen; this.nodesBusy = true;
    if (!warmNodes) import('./plan3d/index.js').then((m) => { warmNodes = m.warmNodes; }).catch(() => {});
    this.wait.set(id, (list, entries, rec) => { this.nodesBusy = false; if (rec && game.gen === gen && warmNodes) this.stats.nodes = (this.stats.nodes || 0) + warmNodes(gen, rec); });
    const meta = game.meta?.imported;
    try { this.w.postMessage({ id, nodes: true, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null, x, y, z, r, ry }); }
    catch { this.wait.delete(id); this.nodesBusy = false; return false; }
    return true;
  }
  // an empire seat's, outpost's or occupied castle's plan facts (sitesworker.js seat): done({ empire, occupied } | null);
  // false without a worker (the caller plans it here, as before)
  seat(game, site, done) {
    if (!this.start()) return false;
    const id = this.seq++; this.stats.seats = (this.stats.seats || 0) + 1;
    this.wait.set(id, (list, entries, rec) => { try { done(rec || null); } catch (e) { console.error('sitescan seat', e); } });
    const meta = game.meta?.imported;
    try { this.w.postMessage({ id, seat: true, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null, site: plainSite(site) }); }
    catch { this.wait.delete(id); return false; }
    return true;
  }
  // the structure kinds of a chunk's columns (sitesworker.js kinds): done(Array(256) | null); false without a worker
  kinds(game, cx, cz, done) {
    if (!this.start()) return false;
    const id = this.seq++; this.stats.kinds = (this.stats.kinds || 0) + 1;
    this.wait.set(id, (list, entries, rec) => { try { done(Array.isArray(rec) ? rec : null); } catch (e) { console.error('sitescan kinds', e); } });
    const meta = game.meta?.imported;
    try { this.w.postMessage({ id, kinds: true, seed: game.seed, imported: meta ? { cols: meta.cols, edges: meta.edges || [], coarse: meta.coarse || null } : null, cx, cz }); }
    catch { this.wait.delete(id); return false; }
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
// the warm-up as a system: the overworld round the place you will be in ~3 s, again after every WARM_MOVE blocks
let warmAt = null, nodesAt = null;
export const siteWarm = system({
  name: 'sitewarm',
  tick(g) {
    if (g.gen?.st && typeof window !== 'undefined') { const st = g.gen.st; st.softOk = !!sites.w && !sites.dead; if (!st.onCold) st.onCold = (x, z) => sites.warm(g, x, z, 24, true); }   // structureAtSoft waits for this worker's warm-up (round 5)
    const p = g.player?.pos; if (!p || (g.world?.dim | 0) !== 0 || (g.ticks | 0) % 10 !== 0 || typeof window === 'undefined') return;
    const v = g.player.vel || { x: 0, z: 0 }, x = p.x + (v.x || 0) * 60, z = p.z + (v.z || 0) * 60;   // vel is blocks per tick
    if (!(nodesAt && nodesAt.g === g && Math.hypot(x - nodesAt.x, z - nodesAt.z) < WARM_MOVE && Math.abs(p.y - nodesAt.y) < 32) && sites.nodes(g, x, p.y, z)) nodesAt = { g, x, z, y: p.y };   // (round 4)
    if (warmAt && warmAt.g === g && Math.hypot(x - warmAt.x, z - warmAt.z) < WARM_MOVE) return;
    if (sites.warm(g, x, z)) warmAt = { g, x, z };
  },
});
