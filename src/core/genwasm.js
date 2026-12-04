// Loader of gen_bg.wasm: the world generator kernels (repo:emberwild/core/src/gen_*.rs, crate core/gen, built by
// `npm run build:gen`). A module apart from core_bg.wasm because it imports the host's Math functions (pow, tanh,
// atan2, sin, cos, hypot): its numbers are then the engine's own, bit for bit, on any engine. Loading starts when
// this module is imported; until it is done (or if it fails) genExports() is null and the generator runs its JS,
// which gives the very same blocks (src/terrain/gencore.js has the bindings, test/gen-core.test.mjs the proof).
// OFF by default (the shared, never-regenerated world keeps the plain JS generator until this path ships): on with
//   ?gencore=1 in the page / worker URL, or globalThis.EW_GEN_WASM = true before import (tests, benches)
//   globalThis.EW_GEN_JS = true   (before import) never loads it: the JS path only (A/B benches, block diffs)
const IMPORTS = { env: { js_pow: Math.pow, js_tanh: Math.tanh, js_atan2: Math.atan2, js_sin: Math.sin, js_cos: Math.cos, js_hypot: Math.hypot } };
let X = null, loading = null;
export const genStats = { ok: false, ms: 0, err: '', hostHypot: true };

async function bytes() {
  const url = new URL('./pkg/gen_bg.wasm', import.meta.url);
  if (url.protocol === 'file:') {
    const fsName = 'node:fs/promises';      // non-literal: bundlers leave it alone
    const fs = await import(/* @vite-ignore */ fsName);
    return fs.readFile(url);
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error('gen_bg.wasm ' + r.status);
  return r.arrayBuffer();
}
// compile once on the main thread (streaming) and hand the WebAssembly.Module to every worker
let compiledGen = null;
export function compileGenModule() {
  if (!compiledGen) {
    const url = new URL('./pkg/gen_bg.wasm', import.meta.url);
    compiledGen = (url.protocol === 'file:' || !WebAssembly.compileStreaming)
      ? bytes().then(b => WebAssembly.compile(b))
      : WebAssembly.compileStreaming(fetch(url)).catch(() => bytes().then(b => WebAssembly.compile(b)));
    compiledGen.catch(() => { compiledGen = null; });
  }
  return compiledGen;
}
// Math.hypot in wasm: the Rust copy of V8's algorithm when this engine's Math.hypot gives the same bits on a battery
// of edge and random pairs (V8: always), else the host's Math.hypot through the import (slower, still exact)
function hypotCheck(x) {
  const edge = [0, -0, 1, -1, 1e-300, 1e300, 3, 4, 0.1, 0.2, 2 ** -1074, 1e-160, 7.5e154];
  const same = (a, b) => Object.is(a, b);
  for (const a of edge) for (const b of edge) if (!same(x.gen_t_hypot(a, b), Math.hypot(a, b))) return false;
  let s = 987654321;
  const r = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 1024; i++) {
    const m = 10 ** (r() * 8 - 3), a = (r() - 0.5) * m, b = (r() - 0.5) * m * (r() < 0.3 ? 1e-3 : 1);
    if (!same(x.gen_t_hypot(a, b), Math.hypot(a, b))) return false;
  }
  return true;
}
// the one maths the kernels do not take from the host: caves.js squares with ** 2, the Rust with a multiply
function pow2Check() {
  let s = 13579;
  const r = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 1024; i++) { const v = (r() - 0.5) * 10 ** (r() * 10 - 4); if (v ** 2 !== v * v) return false; }
  return true;
}
export function genEnabled() {
  if (globalThis.EW_GEN_WASM === true) return true;
  try { return /[?&]gencore=1(&|$)/.test(globalThis.location?.search || ''); } catch { return false; }
}
// genLoad(true, mod, hostHypot) turns it on from code (a worker told so by its init message: a worker's own URL has no page query)
export function genLoad(on = false, module = null, hostHypot = null) {
  if (on === true) globalThis.EW_GEN_WASM = true;
  if (!loading && (globalThis.EW_GEN_JS || !genEnabled())) return Promise.resolve(false);   // off: asked again later
  if (!loading) loading = (async () => {
    const t0 = performance.now();
    try {
      const mod = module instanceof WebAssembly.Module ? module : await compileGenModule();
      const instance = await WebAssembly.instantiate(mod, IMPORTS);
      const x = instance.exports;
      if (hostHypot === null) {
        if (!pow2Check()) throw new Error('x ** 2 !== x * x on this engine (caves.js chambers): JS path');
        if (hypotCheck(x)) { x.gen_set_host_hypot(0); genStats.hostHypot = false; }
      } else {
        x.gen_set_host_hypot(hostHypot ? 1 : 0);
        genStats.hostHypot = !!hostHypot;
      }
      X = x; genStats.ok = true;
      return true;
    } catch (e) {
      genStats.err = String(e?.message || e);
      return false;
    } finally { genStats.ms = Math.round(performance.now() - t0); }
  })();
  return loading;
}
export const genExports = () => X;
if (typeof WebAssembly !== 'undefined') genLoad();
