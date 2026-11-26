// Frame profiler and optimizer.
// - per-frame CPU segments, frame-time percentiles, GPU time per pass when the browser exposes it
// - every 10 s a sample goes to /api/metrics (saves/metrics.jsonl) so real hardware can be measured
// - load health: shader compile errors, WebGL context loss and console errors go to /api/errors through
//   window.__ewErr (installed by the inline script in index.html, which also catches page errors, failed
//   loads, worker errors); boot timings (engine, title, playable, first full ring) ride on every sample
// - Adaptive: holds 60 fps by trading cloud quality, god-ray taps and render scale (never below 0.75 of the
//   player's scale, never above it), with hysteresis so it does not flicker between levels
const report = (kind, msg, extra) => { try { window.__ewErr?.(kind, msg, extra); } catch {} };

// Quality ladder, cheapest change first. Each level is applied on top of the player's settings.
// scaleMul multiplies settings.scale (floored at 0.75 of it); cloudScale is the cloud target size per axis.
export const LEVELS = [
  { scaleMul: 1, cloudScale: 0.5, cloudSteps: 28, rays: 12 },
  { scaleMul: 1, cloudScale: 0.4, cloudSteps: 22, rays: 10 },
  { scaleMul: 1, cloudScale: 0.33, cloudSteps: 18, rays: 8 },
  { scaleMul: 0.9, cloudScale: 0.33, cloudSteps: 16, rays: 8 },
  { scaleMul: 0.83, cloudScale: 0.25, cloudSteps: 14, rays: 6 },
  { scaleMul: 0.75, cloudScale: 0.25, cloudSteps: 12, rays: 6 },
];

// Decides quality from measured frame times. Pure (no DOM) so node tests can drive it.
export class Adaptive {
  constructor(opts = {}) {
    this.level = opts.level || 0; this.max = LEVELS.length - 1;
    this.win = []; this.winMs = 0; this.hold = 0;          // hold: ms to wait after a change before judging again
    this.good = 0; this.retry = 8000;                       // ms of smooth frames needed before trying a level up
    this.failedUp = 0; this.changes = 0;
  }
  // frameMs: rAF interval; workMs: main-thread time of this frame; returns true when the level changed
  push(frameMs, workMs) {
    if (frameMs > 250) return false;                        // tab switch / breakpoint
    if (this.hold > 0) { this.hold -= frameMs; return false; }
    this.win.push(frameMs, workMs); this.winMs += frameMs;
    if (this.winMs < 1500) return false;
    const f = [], w = [];
    for (let i = 0; i < this.win.length; i += 2) { f.push(this.win[i]); w.push(this.win[i + 1]); }
    this.win = []; const span = this.winMs; this.winMs = 0;
    f.sort((a, b) => a - b);
    const p50 = f[f.length >> 1], p90 = f[Math.floor(f.length * 0.9)];
    const work = w.reduce((a, b) => a + b, 0) / w.length;
    // GPU-bound when the main thread finishes well inside the frame; a CPU-bound window (streaming,
    // worldgen bursts) is not helped by fewer pixels, so it never lowers quality
    const gpuBound = work < p50 * 0.6;
    if ((p50 > 18.5 || p90 > 34) && gpuBound && this.level < this.max) {
      if (this.justUp) { this.failedUp++; this.retry = Math.min(64000, this.retry * 2); }
      this.justUp = false; this.level++; this.good = 0; this.hold = 1200; this.changes++; return true;
    }
    this.justUp = false;
    if (p90 < 17.8) this.good += span; else this.good = 0;
    if (this.good >= this.retry && this.level > 0) {
      this.level--; this.good = 0; this.hold = 1200; this.justUp = true; this.changes++; return true;
    }
    return false;
  }
}

export class Perf {
  constructor(game) {
    this.game = game; this.frames = []; this.seg = {}; this.mark = 0; this.t0 = performance.now();
    const gl = game.renderer.getContext();
    this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.gpu = [];
    this.nFrame = 0;
    // boot timings, ms since navigation start
    this.boot = { engine: Math.round(performance.now()) };
    this.adaptive = new Adaptive();
    this.adaptOn = game.settings.adaptive !== false && !new URLSearchParams(location.search).has('noadapt');
    this.health(game.renderer);
    setInterval(() => this.flush(), 10000);
    // streaming quality: once a second count columns in view inside the ring that have no voxels yet
    this.holeSec = 0; this.holeCols = 0; this.holeN = 0;
    setInterval(() => { const w = this.game.world; if (!this.game.playing || this.game.player?.frozen || !w?.holes) return; const h = w.holes(); this.holeN++; if (h) { this.holeSec++; this.holeCols += h; } }, 1000);
  }
  health(renderer) {
    const c = renderer.domElement;
    c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); report('webgl', 'context lost', { frame: this.nFrame }); });
    c.addEventListener('webglcontextrestored', () => report('webgl', 'context restored'));
    // three calls this instead of logging when a program fails to link; keep the log for the console too
    renderer.debug.onShaderError = (gl, program, vs, fs) => {
      const log = (sh) => { const l = gl.getShaderInfoLog(sh); return l ? l.trim().slice(0, 300) : ''; };
      const msg = (gl.getProgramInfoLog(program) || '').trim().slice(0, 200) + ' | vs: ' + log(vs) + ' | fs: ' + log(fs);
      console.error('EW shader error', msg);
      report('shader', msg);
    };
    const ce = console.error.bind(console); let n = 0;
    console.error = (...a) => { ce(...a); if (n++ < 30) report('console', a.map(x => x?.stack || x?.message || String(x)).join(' ').slice(0, 600)); };
  }
  // GPU time per composer pass (scene, bloom, grade) plus clouds and hand. One query per pass, on one frame
  // in 6: on Apple GPUs (ANGLE/Metal) every query splits the render pass, so timing every draw call cost
  // real frame time and the absolute numbers were meaningless anyway (shares only).
  instrument(renderer, composer) {
    this.label = 'other'; this.pending = []; this.gpuBy = {}; this.timing = false; this.open = null;
    const begin = (name) => { if (!this.timing || this.open) return false; const q = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.open = [q, name]; return true; };
    const end = () => { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.pending.push(this.open); this.open = null; };
    for (const p of composer.passes) {
      const r = p.render.bind(p), name = p.ewName || p.constructor.name;
      p.render = (...a) => { const prev = this.label; this.label = name; const on = this.ext && begin(name); r(...a); if (on) end(); this.label = prev; };
    }
    const orig = renderer.render.bind(renderer);
    renderer.render = (scene, cam) => {
      const on = this.ext && this.label === 'other' && begin(scene.name || (cam.far < 20 ? 'hand' : 'other'));
      orig(scene, cam);
      if (on) end();
      this.calls += renderer.info.render.calls; this.tris += renderer.info.render.triangles;
    };
    this.calls = 0; this.tris = 0;
  }
  begin() { this.mark = this.start = performance.now(); this.fc = this.calls; this.ft = this.tris; this.nFrame++; this.timing = !!this.ext && this.nFrame % 6 === 0; }
  lap(name) { const t = performance.now(); this.seg[name] = (this.seg[name] || 0) + (t - this.mark); this.mark = t; }
  end(frameMs) {
    this.frames.push(frameMs);
    const g = this.game, w = g.world, st = w?.stats, b = this.boot;
    if (st && st.dimT && st.ttfr == null && g.player && !g.player.frozen) st.ttfr = Math.round(performance.now() - st.dimT);
    if (b.title == null && g.ui?.screen?.titleScreen) b.title = Math.round(performance.now());
    if (g.playing && g.player && !g.player.frozen) {
      if (b.playable == null) b.playable = Math.round(performance.now());
      if (b.ring == null && w.rdCur >= g.settings.rd) b.ring = Math.round(performance.now());
    }
    if (g.playing && st?.dimT && g.player?.frozen && !this.stallSent && performance.now() - st.dimT > 60000) {
      this.stallSent = true; report('stall', 'world not playable after 60 s', { chunks: w.chunks.size, inflight: st.inflight, workers: w.workers?.length });
    }
    this.frameCalls = this.calls - this.fc; this.frameTris = this.tris - this.ft;
    const work = performance.now() - this.start;
    if (this.adaptOn && g.playing && !g.player?.frozen && !document.hidden && this.adaptive.push(frameMs, work)) g.applyQuality?.();
    if (!this.ext || !this.pending.length) return;
    const disjoint = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    let frameGpu = 0, done = 0;
    while (this.pending.length && this.gl.getQueryParameter(this.pending[0][0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const [q, label] = this.pending.shift();
      const ms = this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6; this.gl.deleteQuery(q);
      if (!disjoint) { this.gpuBy[label] = (this.gpuBy[label] || 0) + ms; frameGpu += ms; done++; }
    }
    if (done) this.gpu.push(frameGpu);
    if (this.pending.length > 60) { for (const [q] of this.pending) this.gl.deleteQuery(q); this.pending = []; }
  }
  quality() { const a = this.adaptive; return a.level ? LEVELS[a.level] : LEVELS[0]; }
  flush() {
    const g = this.game, f = this.frames.slice().sort((a, b) => a - b), n = f.length;
    if (!n || !g.playing) { this.frames = []; this.seg = {}; this.gpu = []; this.gpuBy = {}; return; }
    const pct = p => +f[Math.min(n - 1, Math.floor(n * p))].toFixed(1);
    const cpu = {}; for (const k in this.seg) cpu[k] = +(this.seg[k] / n).toFixed(2);
    const gs = this.gpu.slice().sort((a, b) => a - b);
    // share of frames that missed a 60 Hz vsync (> 17.5 ms) and long stalls (> 50 ms): what "smooth" feels like
    let miss = 0, long = 0; for (const x of f) { if (x > 17.5) miss++; if (x > 50) long++; }
    const s = { t: Date.now(), ver: g.version, ua: navigator.userAgent.slice(0, 120), cores: navigator.hardwareConcurrency, dpr: devicePixelRatio, ratio: g.renderer.getPixelRatio(),
      w: g.renderer.domElement.width, h: g.renderer.domElement.height, fps: +(n / ((performance.now() - this.t0) / 1000)).toFixed(1),
      p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), miss: +(miss / n).toFixed(3), long, cpu, gpuP50: gs.length ? +gs[gs.length >> 1].toFixed(2) : null,
      calls: this.frameCalls, tris: this.frameTris, gpuBy: Object.fromEntries(Object.entries(this.gpuBy || {}).map(([k, v]) => [k, +(v / Math.max(1, this.gpu.length)).toFixed(2)])), chunks: g.world.chunks.size, ring: g.world.rdCur, inflight: g.world.stats.inflight, meshMs: +(g.world.stats.meshMs || 0).toFixed(1),
      mobs: g.entities.list.length, parts: g.particles?.n, dim: g.world.dim, rd: g.settings.rd, clouds: g.settings.clouds, bloom: g.settings.bloom, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      aq: this.adaptOn ? this.adaptive.level : -1, aqChanges: this.adaptive.changes, boot: this.boot };
    // streaming: time to first ring (new world / teleport / realm change until you can move), columns
    // in view without voxels (per minute of play), main-thread upload ms per frame p95
    const w = g.world, pl = (w.pumpLog || []).slice().sort((a, b) => a - b);
    Object.assign(s, { ttfr: w.stats.ttfr ?? null, holesPerMin: this.holeN ? +(this.holeSec * 60 / this.holeN).toFixed(1) : 0, holeCols: this.holeCols,
      pumpP95: pl.length ? +pl[Math.min(pl.length - 1, Math.floor(pl.length * 0.95))].toFixed(2) : null, pumpMax: pl.length ? +pl[pl.length - 1].toFixed(2) : null,
      secMs: +(w.stats.secMs || 0).toFixed(2), genMs: +(w.stats.genMs || 0).toFixed(2), workers: w.workers.length });
    w.pumpLog = []; this.holeSec = 0; this.holeCols = 0; this.holeN = 0;
    fetch('/api/metrics', { method: 'POST', body: JSON.stringify(s), keepalive: true }).catch(() => {});
    this.last = s; this.frames = []; this.seg = {}; this.gpu = []; this.gpuBy = {}; this.t0 = performance.now();
  }
}
