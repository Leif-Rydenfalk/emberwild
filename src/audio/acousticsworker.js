// The acoustics worker (audio/acousticsbridge.js starts it): the audio's ray tracing off the main thread, in Rust
// (core/src/acoustics.rs via audio/acousticcore.js) over a window of voxel sections round the listener that the main
// thread keeps in step. Answers 'scene' (one listener cell: probe, cave rays, air flood, mouths, portals, shelter,
// far rays) and 'occ' (the paths of positioned sounds). Past the window the echoes read the generator's heightmap:
// a WorldGen of the world's seed, made on the first far probe (like sitesworker.js).
import * as AC from './acousticcore.js';
import { scene, paths } from './acousticscene.js';

let C = null, K = null, gen = null, genKey = null, genLoading = false, seed = null, imported = null, siteRules = 0;
const queue = []; let started = false;
// the first message hands over the compiled core (the same module the chunk workers use); the rest wait for it.
// (round 7) 'up' once the core runs (the bridge counts the worker ready only then); 'dead' carries the reason
self.onmessage = (e) => {
  const m = e.data;
  if (m?.t === 'init') {
    if (started) return; started = true;
    const t0 = performance.now();
    AC.loadAcousticCore(m.module || null).then((c) => {
      C = c;
      if (!C) { self.postMessage({ t: 'dead', err: AC.loadError || 'no core', module: !!m.module }); return; }
      self.postMessage({ t: 'up', ms: performance.now() - t0, module: !!m.module });
      for (const q of queue.splice(0)) handle(q);
    }, (x) => self.postMessage({ t: 'dead', err: 'load: ' + String(x?.stack || x?.message || x).slice(0, 600) }));
    return;
  }
  if (!C) { if (queue.length < 4096) queue.push(m); return; }
  handle(m);
};

function column() {
  if (gen) return (x, z) => gen.column(x, z);
  const k = seed + '|' + (imported ? JSON.stringify(imported).length : 0);
  if (!genLoading && seed != null && genKey !== k) {
    genLoading = true; genKey = k;
    (async () => {
      try {
        await import('../blocks.js'); await import('../gameplay_blocks.js');
        const WG = await import('../worldgen.js');
        (await import('../siterules.js')).SITE_RULES.v = siteRules;   // R112
        const g = new WG.WorldGen(seed);
        if (imported) { const { importSource } = await import('../mcimport/blend.js'); g.setImported?.(importSource(imported)); }
        gen = g;
      } catch (x) { self.postMessage({ t: 'error', err: 'worldgen: ' + (x?.message || x) }); }
      genLoading = false;
    })();
  }
  return null;
}
function handle(m) {
  try {
    if (m.t === 'tables') { C.setTables(m.tables); K = { rays: m.rays, dirs: m.dirs, refl: m.tables.refl }; return; }
    if (m.t === 'clear') { C.clear(); if (m.seed !== seed || (m.siteRules || 0) !== siteRules || JSON.stringify(m.imported || null) !== JSON.stringify(imported || null)) { gen = null; genKey = null; } seed = m.seed; siteRules = m.siteRules || 0; imported = m.imported; return; }
    if (m.t === 'secs') {
      for (const s of m.list) {
        if (s.drop) { C.drop(s.cx, s.cy, s.cz); continue; }
        if (s.s !== undefined) C.put(s.cx, s.cy, s.cz, s.s);
        if ('l' in s) C.putLight(s.cx, s.cy, s.cz, s.l);
      }
      return;
    }
    if (m.t === 'drop') { for (let i = 0; i < m.list.length; i += 3) C.drop(m.list[i], m.list[i + 1], m.list[i + 2]); return; }
    if (m.t === 'set') { for (let i = 0; i < m.list.length; i += 4) C.set(m.list[i], m.list[i + 1], m.list[i + 2], m.list[i + 3]); return; }
    if (m.t === 'scene') {
      if (!K) { self.postMessage({ t: 'scene', id: m.id, key: m.key, dim: m.dim, scene: null, ms: 0 }); return; }
      const s = scene(C, K, m, m.far && (m.dim | 0) === 0 ? column() : null);
      self.postMessage({ t: 'scene', id: m.id, key: m.key, dim: m.dim, scene: s, ms: s.ms, live: C.live() });
      return;
    }
    if (m.t === 'occ') { const t0 = performance.now(), res = paths(C, m); self.postMessage({ t: 'occ', res, ms: performance.now() - t0 }); return; }
  } catch (x) {
    // (round 7) the request is answered either way: a scene or occ that threw used to leave the bridge waiting on it
    // for good (two stuck scenes = no scene ever asked again; stuck occ keys never asked again)
    const keys = m.t === 'occ' && m.list ? m.list.filter((_, i) => i % 4 === 0) : null;
    self.postMessage({ t: 'error', req: m.t, key: m.key, keys, err: String(x?.stack || x?.message || x).slice(0, 800) });
  }
}
