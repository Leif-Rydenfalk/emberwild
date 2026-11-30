// Main-thread side of the mob paint worker (src/mobpaintworker.js): the looks it painted wait here until a blueprint
// (src/mobs/art/rig.js) takes them. Without a worker (node, a failed worker) rig.js paints as before.
// (This module sits in src/ next to the worker, so the worker URL holds in src/ and in the dist bundle.)
export const PRE = new Map();      // look key -> [{ data, glow }] in part order
export const MP = { worker: null, dead: false, done: false, got: 0, ms: 0, t0: 0 };
export function startMobPaint(order) {
  if (MP.worker || MP.dead || !order?.length) return !!MP.worker;
  if (typeof Worker === 'undefined' || typeof window === 'undefined') { MP.dead = true; return false; }
  try {
    const w = MP.worker = new Worker(new URL('./mobpaintworker.js', import.meta.url), { type: 'module' });
    MP.t0 = performance.now();
    w.onmessage = (e) => {
      const m = e.data;
      if (m.looks) for (const [k, nets] of m.looks) if (nets) { PRE.set(k, nets); MP.got++; }
      if (m.done) { MP.done = true; MP.ms = Math.round(performance.now() - MP.t0); try { w.terminate(); } catch {} MP.worker = null; }
    };
    w.onerror = (e) => { console.warn('mob paint worker', e?.message || e); MP.dead = true; try { w.terminate(); } catch {} MP.worker = null; };
    w.postMessage({ order });
    return true;
  } catch (e) { MP.dead = true; MP.worker = null; return false; }
}
// a species about to be seen: its looks first
export function wantLooks(id) { if (MP.worker && !MP.done) try { MP.worker.postMessage({ want: id }); } catch {} }
export function takeLook(key) { const v = PRE.get(key); if (v) PRE.delete(key); return v || null; }
export const hasLook = (key) => PRE.has(key);
// the worker is painting and may still bring this look (then a caller that can wait, waits)
export const lookPending = () => !!MP.worker && !MP.done && !MP.dead;
