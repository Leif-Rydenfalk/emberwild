// The AudioWorkletProcessor of the WASM voice mixer (core/src/mixer.rs; main-thread side: src/audio/mixer.js).
// Its own instance of the core wasm (the module is compiled on the main thread and posted in; bytes when a
// browser cannot post a Module). Every 128-frame block: the ops due by now, mix_process, the NOUT stereo outputs.
// The processor is a self-contained function turned into a Blob module, so the bundle needs no extra entry.
//
// Messages in: init {module|bytes, max, audible} | sample {id, frames, ch, rate, data} | free {id} |
//              batch {ops: Float64Array}   ops (flat records; times in context seconds):
//                0 play  vid sid prio flags at offset n (p v)*n
//                1 set   vid p v tc at
//                2 listener x y z fx fy fz vx vy vz
//                3 er    12 floats (6 x delay, gain)
//                4 stop  vid fade at
// Messages out: ready {simd, outs} | error {msg} | stats {s: [active, mixed, virtual, steals, lanes, samples,
//              sampleMB*100, starts], ms (mean process ms), peak}
export function processorMain() {
  const OPLEN = { 1: 6, 2: 10, 3: 13, 4: 4 };
  class EwMixer extends AudioWorkletProcessor {
    constructor() {
      super(); this.X = null; this.vids = new Map(); this.sids = new Map(); this.q = []; this.later = []; this.pend = new Map(); this.k = 0; this.ms = 0; this.peak = 0; this.views = null;
      this.port.onmessage = (e) => this.onMsg(e.data);
    }
    onMsg(m) {
      if (m.t === 'init') {
        const go = (inst) => {
          const X = inst.exports || inst.instance?.exports; this.X = X; X.mix_init(sampleRate, m.max || 4096, m.audible || 1024); this.nout = X.mix_outs();
          for (const x of this.q) this.onMsg(x); this.q = [];
          this.port.postMessage({ t: 'ready', simd: X.mix_simd(), outs: this.nout });
        };
        const fail = (err) => this.port.postMessage({ t: 'error', msg: String(err?.message || err) });
        try { (m.module ? WebAssembly.instantiate(m.module, {}) : WebAssembly.instantiate(m.bytes, {})).then(go, fail); } catch (err) { fail(err); }
        return;
      }
      if (!this.X) { this.q.push(m); return; }
      const X = this.X;
      if (m.t === 'sample') {
        const id = X.mix_sample_alloc(m.frames, m.ch, m.rate || 1);
        new Float32Array(X.memory.buffer, X.mix_sample_ptr(id), (m.frames + 1) * m.ch).set(m.data);
        this.sids.set(m.id, id);
      } else if (m.t === 'free') { const id = this.sids.get(m.id); if (id !== undefined) { X.mix_sample_free(id); this.sids.delete(m.id); } }
      else if (m.t === 'batch') this.run(m.ops, 0, m.ops.length);
    }
    // run records from ops[i..end); records due later wait (one block of slack: starts are sample-exact by their delay)
    run(o, i, end) {
      const X = this.X, now = currentTime, slack = 128 / sampleRate;
      while (i < end) {
        const t = o[i];
        if (t === 0) {
          const n = o[i + 7], len = 8 + 2 * n;
          const at = o[i + 5];
          if (at - now > 0.25) { this.later.push({ at: at - 0.2, rec: o.slice(i, i + len) }); this.pend.set(o[i + 1], at - 0.2); i += len; continue; }
          this.pend.delete(o[i + 1]);
          const sid = this.sids.get(o[i + 2]);
          if (sid !== undefined) {
            const h = X.mix_start(sid, o[i + 3], o[i + 4], Math.max(0, at - now), o[i + 6]);
            if (h) { this.vids.set(o[i + 1], h); for (let k = 0; k < n; k++) X.mix_set(h, o[i + 8 + 2 * k], o[i + 9 + 2 * k], 0); }
          }
          i += len; continue;
        }
        const len = OPLEN[t] || 1;
        if (t === 1 || t === 4) {
          const pa = this.pend.get(o[i + 1]), at = pa !== undefined ? Math.max(pa + 1e-6, o[i + len - 1]) : o[i + len - 1];
          if (at - now > slack || pa !== undefined) { this.later.push({ at, rec: o.slice(i, i + len) }); i += len; continue; }
          const h = this.vids.get(o[i + 1]);
          if (h) { if (t === 1) X.mix_set(h, o[i + 2], o[i + 3], o[i + 4]); else { X.mix_set(h, 14, o[i + 2], 0); if (!(o[i + 2] > 0)) this.vids.delete(o[i + 1]); } }
        } else if (t === 2) new Float32Array(X.memory.buffer, X.mix_listener_ptr(), 9).set(o.subarray(i + 1, i + 10));
        else if (t === 3) new Float32Array(X.memory.buffer, X.mix_er_ptr(), 12).set(o.subarray(i + 1, i + 13));
        i += len;
      }
    }
    process(_in, outs) {
      const X = this.X; if (!X) return true;
      if (this.later.length) {
        const now = currentTime, due = [], keep = [];
        for (const l of this.later) (l.at <= now + 128 / sampleRate ? due : keep).push(l);
        if (due.length) { this.later = keep; due.sort((a, b) => a.at - b.at); for (const l of due) this.run(l.rec, 0, l.rec.length); }
      }
      const t0 = Date.now(); X.mix_process(); const dt = Date.now() - t0;
      this.ms += dt; if (dt > this.peak) this.peak = dt;
      const N = 128, o = new Float32Array(X.memory.buffer, X.mix_out_ptr(), N * 2 * this.nout);
      for (let k = 0; k < this.nout && k < outs.length; k++) {
        const out = outs[k]; if (!out?.[0]) continue;
        out[0].set(o.subarray(2 * k * N, 2 * k * N + N)); if (out[1]) out[1].set(o.subarray((2 * k + 1) * N, (2 * k + 2) * N));
      }
      if (++this.k % 375 === 0) {      // ~1 s at 48 kHz: stats, and forget the voices that ended
        for (const [vid, h] of this.vids) if (!X.mix_alive(h)) this.vids.delete(vid);
        const s = new Uint32Array(X.memory.buffer, X.mix_stats_ptr(), 8);
        this.port.postMessage({ t: 'stats', s: Array.from(s), ms: this.ms / 375, peak: this.peak, map: this.vids.size, later: this.later.length });
        this.ms = 0; this.peak = 0;
      }
      return true;
    }
  }
  registerProcessor('ew-mixer', EwMixer);
}
// a module URL for audioWorklet.addModule
export function mixerWorkletURL() {
  return URL.createObjectURL(new Blob([`(${processorMain.toString()})();`], { type: 'application/javascript' }));
}
