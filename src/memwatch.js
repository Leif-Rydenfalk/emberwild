// Memory watch (performance owner 2026-11-29): Leif's M1 reached a 2.5-2.75 GB JS heap at 0-2 fps and the perf rows
// could not say what grew. Every 30 s of play the 'memwatch' system samples the heap and the size of every queue,
// cache and map known to grow with a session; reports (src/shots.js light(): ctx.census) carry the census and the
// heap history, so the next report names the leak. Cheap: sizes only, no walks (well under 0.1 ms a sample).
import { system } from './registry.js';
import { sites } from './sitescan.js';

export const EVERY = 600;           // ticks (30 s)
export const HIST = 120;            // samples kept (an hour)
const hist = [];                    // [minutes since start, heap MB]
let t0 = 0;
const sz = (v) => (v == null ? null : typeof v.size === 'number' ? v.size : typeof v.length === 'number' ? v.length : null);
export function heapMB() { const m = typeof performance !== 'undefined' && performance.memory; return m ? Math.round(m.usedJSHeapSize / 1048576) : null; }
// the sizes of what grows with a session (null when not there)
export function memCensus(g) {
  const w = g?.world, A = g?.audio, out = {};
  const put = (k, f) => { try { const v = f(); if (v != null) out[k] = v; } catch { /* a part not there */ } };
  put('heap', heapMB);
  put('sites', () => sz(g.gen?.st?.sites));             // structures.js site cache (cap 150k, cleared at the cap)
  put('genCache', () => sz(g.gen?.lakeCache));
  put('cols', () => sz(w?.cols)); put('chunks', () => sz(w?.chunks)); put('inbox', () => sz(w?.inbox));
  put('modified', () => sz(w?.modified)); put('pinned', () => sz(w?.pinned)); put('editTops', () => sz(w?.editTops));
  // bytes of the pinned terrain register (world.js pinAround: 125 sections round every edit, chest, bed; 4.5-5k sections
  // and growing on Leif's M1 at a 900 MB heap, v0.53.69)
  put('pinnedMB', () => { if (!w?.pinned) return null; let b = 0; for (const m of w.pinned.values()) b += typeof m === 'number' ? 2 : (m?.d?.byteLength || 0) + (m?.pal?.byteLength || 0); return +(b / 1048576).toFixed(1); });
  put('modifiedCells', () => { if (!w?.modified) return null; let n = 0; for (const m of w.modified.values()) n += m?.size || 0; return n; });
  put('overrides', () => sz(w?.overrides)); put('swapQ', () => sz(w?.swapQ)); put('deferred', () => sz(w?.deferred));
  put('idleQ', () => sz(g.idleQ)); put('sched', () => sz(g.sched)); put('ents', () => sz(g.entities?.list)); put('be', () => sz(g.blockEntities));
  put('lodPend', () => g.lod?.perfSample?.()?.pending ?? null);
  put('aQueue', () => sz(A?.queue)); put('aVoices', () => A?.liveNodes?.() ?? null); put('aProp', () => sz(A?.prop?.cache));
  put('aCallers', () => sz(A?.callerSys?.bufs)); put('aIrs', () => sz(A?.irs)); put('aBeds', () => sz(A?.ambience?.beds && Object.keys(A.ambience.beds)));
  put('mixMB', () => (A?.mixer?.bytes != null ? Math.round(A.mixer.bytes / 1048576) : null));
  put('realmN', () => g.realm?.W?.S?.n ?? null); put('realmEv', () => sz(g.realm?.W?.ev)); put('realmPosts', () => sz(g.realm?.W?.posts));
  put('aura', () => sz(g.aura?.cells));
  put('ax', () => A?.ax?.census?.() ?? null);            // the acoustics worker's window and caches (audio/acousticsbridge.js)
  put('scan', () => ({ ...sites.stats, jobs: sites.jobs.size }));
  return out;
}
export function heapHistory() { return hist.slice(); }
export const memwatch = system({
  name: 'memwatch',
  tick(g) {
    const t = g.ticks | 0; if (t % EVERY !== 0) return;
    const now = typeof performance !== 'undefined' ? performance.now() : 0; if (!t0) t0 = now;
    const h = heapMB(); if (h == null) return;
    hist.push([+((now - t0) / 60000).toFixed(1), h]); if (hist.length > HIST) hist.shift();
  },
});
