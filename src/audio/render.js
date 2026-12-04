// Synth renders off the main thread (Leif's M1, v0.50.0: one audio tick took 4.2 s): the Aetherplant renders
// (catalogue sounds, mood sounds, reverb IRs) take from milliseconds to several seconds each, so in the browser
// they run in a Worker (src/synthworker.js, its own wasm core) and come back as channel data; the caller gets
// null until then and falls back (a recording, a JS impulse, or nothing this time). In node (tests, the reel)
// there is no worker and renders stay synchronous.
import { synthWorkerURL } from '../synthworker-url.js';
import { compileModule } from '../core/core.js';
let worker = null, seq = 1, dead = false;
const waiting = new Map();          // request id -> done(channels, sr)
// true in the browser: never render synchronously there (a broken worker means no synth renders, not a freeze)
export function asyncRenders() { return !!worker || dead; }
export function renderWorkerDead() { return dead; }      // the worker failed: callers that must not go silent build here (audio/loopjobs.js)
export function startRenderWorker() {
  if (worker || typeof Worker === 'undefined' || typeof window === 'undefined') return !!worker;
  try {
    worker = new Worker(synthWorkerURL(), { type: 'module' });
    const w = worker;
    // share the already-compiled core_bg.wasm Module so synthworker skips fetching + compiling it again
    compileModule().then((wasmModule) => { if (worker === w) try { w.postMessage({ t: 'wasm', wasmModule }); } catch {} }, () => {});
    worker.onmessage = (e) => { const m = e.data, f = waiting.get(m.id); if (f) { waiting.delete(m.id); f(m.ch, m.sr); } };
    worker.onerror = (e) => { console.warn('[audio] synth worker failed; synth sounds fall back to recordings', e?.message || ''); worker = null; dead = true; for (const f of waiting.values()) f(null); waiting.clear(); };
  } catch { worker = null; dead = true; }
  return !!worker;
}
// ask the worker for a render; done(AudioBuffer|null) on the main thread
export function requestRender(ctx, job, done) {
  if (!worker) { if (dead) { done(null); return true; } return false; }
  const id = seq++;
  waiting.set(id, (ch, sr) => {
    if (!ch?.length || !ch[0]?.length) return done(null);
    try { const b = ctx.createBuffer(ch.length, ch[0].length, sr || ctx.sampleRate); ch.forEach((d, i) => b.getChannelData(i).set(d)); done(b); } catch { done(null); }
  });
  try { worker.postMessage({ id, sr: ctx.sampleRate, job }); } catch { waiting.delete(id); done(null); return false; }
  return true;
}
// for tests: pretend a worker is there (renders never come back), to measure the tick without the synth
export function _stubWorker(on) { worker = on ? { postMessage() {} } : null; dead = false; waiting.clear(); }
// a small pool of rendered variants per key (birds, Aetherplant sfx): a random ready one, the missing ones asked
// for (the worker), or rendered here when there is no worker
const pools = new Map();
export function pooled(ctx, job, n, sync) {
  const k = job.kind + ':' + (job.key || '') + ':' + (ctx.sampleRate | 0);
  let p = pools.get(k); if (!p) { p = { ready: [], asked: 0 }; pools.set(k, p); }
  if (dead) return p.ready.length ? p.ready[(Math.random() * p.ready.length) | 0] : null;
  if (!worker) { if (p.ready.length < n) { let b = null; try { b = sync(p.ready.length); } catch {} if (b) p.ready.push(b); } }
  else while (p.asked < n) { const i = p.asked++; requestRender(ctx, { ...job, seed: 101 + i * 7919 }, (b) => { if (b) p.ready.push(b); }); }
  return p.ready.length ? p.ready[(Math.random() * p.ready.length) | 0] : null;
}
