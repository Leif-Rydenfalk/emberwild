// The ambience's procedural loops off the main thread (performance round 3, 2026-11-29): the wind loops (6 s, 60 ms
// each on ops-1), the rain patter loops (3 s, 10-16 ms plus 11 ms of grains a class), the far-water bodies (6 s,
// 20-30 ms), the fear drone (12 s, 90 ms) and the underwater pressure hum (8 s) were built in the bed pass that first
// wanted them: several at once when you flew into new country (`audio.amb.beds` 66-394 ms ticks on Leif's M1).
// In the browser they render in the synth worker (src/synthworker.js, job kind 'loop', the same builders, the same
// seeds) and the bed waits silent until the loop is back (one bed pass, ~0.5 s); in node (tests, the reel) and with a
// dead worker they are built here as before. One cache for all of them, keyed by the loop's name.
import { requestRender, asyncRenders, renderWorkerDead } from './render.js';

const PENDING = Symbol('pending'), cache = new Map();
// job: { fn: 'wind'|'patter'|'body'|'drone'|'pressure', ...args }; sync(): the builder here; fin(b): what the caller
// sets on the buffer (id, duration_) once, whichever side built it. Returns the buffer, or null while it renders.
export function loopBuffer(ctx, key, job, sync, fin) {
  const k = key + ':' + (ctx.sampleRate | 0);
  const c = cache.get(k); if (c) return c === PENDING ? null : c;
  const done = (b) => { if (!b) { cache.delete(k); return null; } try { fin?.(b); } catch {} cache.set(k, b); if (cache.size > 96) cache.delete(cache.keys().next().value); return b; };
  if (asyncRenders() && !renderWorkerDead()) { cache.set(k, PENDING); requestRender(ctx, { kind: 'loop', ...job }, done); return null; }
  let b = null; try { b = sync(); } catch { b = null; }
  return done(b);
}
export function _clearLoops() { cache.clear(); }
