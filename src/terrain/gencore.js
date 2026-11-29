// Bindings of the world generator kernels in Rust/WASM (repo:emberwild/core/src/gen_*.rs, loaded by
// src/core/genwasm.js) for one WorldGen: _baseRaw (2D terrain fields per column) and carveSection's grids and
// stone/density passes. Every kernel is a line-for-line port with the same f64 operations in the same order (no
// FMA, JS min/max/round/ToInt32 semantics, the host's own pow/tanh/atan2/sin/cos/hypot), so its output is the
// JS output bit for bit (test/gen-core.test.mjs). genCore(g) is null until the module is loaded (or when it is
// unavailable): callers then run their JS, which gives the very same numbers, so switching mid-world is seamless.
import { genExports } from '../core/genwasm.js';
import { TP } from './params.js';

let X = null;
const BY_SEED = new Map();   // the wasm state is a pure function of the seed (its lattice caches are exact): one handle per seed
const tpFlags = () => (TP.erosionHills ? 1 : 0) | (TP.landmarkPeaks ? 2 : 0) | (TP.warpClimate ? 4 : 0) | (TP.ecotones ? 8 : 0) | (TP.canyons ? 16 : 0) | (TP.fjords ? 32 : 0) | (TP.naturalWater ? 64 : 0);

class GenCore {
  constructor(g) {
    this.g = g; this.X = X;
    let h = BY_SEED.get(g.seed);
    if (h === undefined) { h = X.gen_new(g.seed); BY_SEED.set(g.seed, h); }
    this.h = h; this.buf = null; this.o = null; this.nat = null;
  }
  // typed views on wasm memory, made again whenever it grew
  view() {
    if (X.memory.buffer === this.buf) return this;
    const h = this.h;
    // the pointer getters may allocate (and grow memory) the first time: take them all, then the buffer
    const P = [X.gen_out(64), X.gen_cave_g(h), X.gen_cave_f(h), X.gen_p_d(h), X.gen_p_up(h), X.gen_p_below(h), X.gen_p_sh(h), X.gen_p_cap(h), X.gen_p_rtop(h),
      X.gen_p_wet(h), X.gen_p_hard(h), X.gen_p_sea(h), X.gen_p_act(h), X.gen_p_co(h), X.gen_p_mark(h), X.gen_p_wb(h), X.gen_p_dob(h), X.gen_p_nat(h), X.gen_p_ids(h), X.gen_wc(h)];
    const b = this.buf = X.memory.buffer;
    this.o = new Float64Array(b, P[0], 64 * 17);
    this.G = new Float32Array(b, P[1], 1500); this.F = new Float32Array(b, P[2], 729);
    this.pd = new Uint16Array(b, P[3], 4096); this.pup = new Uint16Array(b, P[4], 256); this.pbelow = new Uint16Array(b, P[5], 256);
    this.psh = new Int32Array(b, P[6], 256); this.pcap = new Int32Array(b, P[7], 256); this.prtop = new Float64Array(b, P[8], 256);
    this.pwet = new Uint8Array(b, P[9], 256); this.phard = new Uint8Array(b, P[10], 256); this.psea = new Uint8Array(b, P[11], 256);
    this.pact = new Uint8Array(b, P[12], 64); this.pco = new Uint32Array(b, P[13], 64);
    this.pmark = new Uint8Array(b, P[14], 4096); this.pwb = new Float32Array(b, P[15], 4096 * 3); this.pdob = new Float32Array(b, P[16], 4096);
    this.pnat = new Uint8Array(b, P[17], 65536); this.pids = new Int32Array(b, P[18], 16); this.wc = new Float64Array(b, P[19], 4);
    return this;
  }
  // WorldGen._baseRaw(x, z): the same fields, the same numbers (and g._bgWs, which biomes.js shape() sets)
  baseRaw(x, z) {
    X.gen_base_raw(this.h, x, z, tpFlags());
    const o = this.view().o, ws = o[16];
    this.g._bgWs = ws;
    return { h: o[0], C: o[1], E: o[2], T: o[3], Hm: o[4], V: o[5], mtn: o[6], land: o[7], rt: o[8], bw: o[9], dw: o[10], sw: o[11], isle: o[12], pl: o[13], canyon: o[14], fj: o[15], ws };
  }
  // caves.js coarseGrid + slowGrid + detailGrid, into the JS G (Float32Array 125 * 12) and F (729) too
  caveGrids(ox, oy, oz, P, G, F) {
    X.gen_cave_grids(this.h, ox, oy, oz, (P.noise ? 1 : 0) | (P.stones ? 2 : 0) | (P.veins ? 4 : 0));
    this.view(); G.set(this.G); F.set(this.F);
  }
  // the object-list buffer of the density pass (f64), at least n long
  ob(n) { const p = X.gen_p_ob(this.h, n); this.view(); return new Float64Array(X.memory.buffer, p, n); }
  rv(n) { const p = X.gen_p_rv(this.h, n); this.view(); return new Float64Array(X.memory.buffer, p, n); }
  pass(ox, oy, oz, flags, opts) { return X.gen_cave_pass(this.h, ox, oy, oz, flags, opts); }
}

export function genCore(g) {
  const c = g._genCore;   // false: this generator keeps to the JS (A/B tests)
  if (c !== undefined && c !== null) return c === false ? null : c;
  if (!X) { X = genExports(); if (!X) return null; }   // not loaded (yet): the JS path, asked again next call
  return (g._genCore = new GenCore(g));
}
