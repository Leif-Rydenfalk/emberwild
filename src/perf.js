// Frame profiler and optimizer.
// - per-frame CPU segments, frame-time percentiles, GPU time per pass when the browser exposes it
// - every 10 s a sample goes to /api/metrics (saves/metrics.jsonl) so real hardware can be measured
// - load health: shader compile errors, WebGL context loss and console errors go to /api/errors through
//   window.__ewErr (installed by the inline script in index.html, which also catches page errors, failed
//   loads, worker errors); boot timings (engine, title, playable, first full ring) ride on every sample
// - Adaptive: holds 60 fps by trading cloud resolution/steps and render scale (colours stay identical) (never below 0.75 of the
//   player's scale, never above it), with hysteresis so it does not flicker between levels
const report = (kind, msg, extra) => { try { window.__ewErr?.(kind, msg, extra); } catch {} };

// Quality ladder, cheapest change first. Each level is applied on top of the player's settings.
// scaleMul multiplies settings.scale (floored at 0.75 of it); cloudScale is the cloud target size per axis.
export const LEVELS = [
  { scaleMul: 1, cloudScale: 0.5, cloudSteps: 28 },
  { scaleMul: 1, cloudScale: 0.4, cloudSteps: 26 },
  { scaleMul: 1, cloudScale: 0.33, cloudSteps: 24 },
  { scaleMul: 0.9, cloudScale: 0.33, cloudSteps: 22 },
  { scaleMul: 0.83, cloudScale: 0.25, cloudSteps: 20 },
  { scaleMul: 0.75, cloudScale: 0.25, cloudSteps: 20 },
];

// Decides quality from measured frame times. Pure (no DOM) so node tests can drive it.
export class Adaptive {
  constructor(opts = {}) {
    this.level = opts.level || 0; this.max = LEVELS.length - 1;
    this.win = []; this.winMs = 0; this.hold = 0;          // hold: ms to wait after a change before judging again
    this.good = 0; this.retry = 8000;                       // ms of smooth frames needed before trying a level up
    this.failedUp = 0; this.changes = 0; this.sinceUp = Infinity;   // ms since the last climb
  }
  // frameMs: rAF interval; workMs: main-thread time of this frame; returns true when the level changed
  push(frameMs, workMs) {
    if (frameMs > 250) return false;                        // tab switch / breakpoint
    if (this.hold > 0) { this.hold -= frameMs; return false; }
    this.win.push(frameMs, workMs); this.winMs += frameMs;
    if (this.winMs < 1500) return false;
    // a frame is GPU-slow when it missed 60 Hz while the main thread finished inside half of it; CPU-bound
    // frames (streaming, worldgen bursts, GC) are not helped by fewer pixels, so they never lower quality
    let n = 0, slow = 0, smooth = 0;
    for (let i = 0; i < this.win.length; i += 2) {
      const fm = this.win[i], wm = this.win[i + 1]; n++;
      if (fm > 18.5 && wm < fm * 0.5) slow++;
      if (fm < 17.8) smooth++;
    }
    this.win = []; const span = this.winMs; this.winMs = 0;
    this.lastSlow = slow / n;
    if (slow / n > 0.2 && this.level < this.max) {
      // dropping again within 6 s of a climb: that level does not hold, wait twice as long before the next try
      if (this.sinceUp < 6000) { this.failedUp++; this.retry = Math.min(64000, this.retry * 2); }
      this.sinceUp = Infinity; this.level++; this.good = 0; this.hold = 1200; this.changes++; return true;
    }
    this.sinceUp += span;
    if (smooth / n >= 0.95) this.good += span; else this.good = 0;
    if (this.good >= this.retry && this.level > 0) {
      this.level--; this.good = 0; this.hold = 1200; this.sinceUp = 0; this.changes++; return true;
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
    this.boot = { engine: Math.round(performance.now()), phases: globalThis.__ewBoot || null };
    // start one level better than where the last session settled, so a slow machine is smooth from the first second
    let last = 0; try { last = +localStorage.getItem('ew-aq') || 0; } catch {}
    this.adaptive = new Adaptive({ level: Math.max(0, Math.min(LEVELS.length - 1, last - 1)) });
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
  // Split the scene pass's GPU time by draw phase: the first draw of each marked object or material ends the
  // running query and opens one for its phase (sky dome, far LOD terrain, voxel world, transparent world).
  // Phases follow the opaque renderOrder (sky -10, LOD -8, depth clear -7, world 0, transparent 2).
  phases(list) {
    const perf = this;
    for (const [o, label] of list) {
      if (!o) continue;
      const prev = o.onBeforeRender;
      o.onBeforeRender = function (...a) { perf.phase(label); return prev.apply(this, a); };
    }
  }
  phase(label) {
    if (!this.timing || !this.open || this.label !== 'scene' || this.open[1] === label) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.pending.push(this.open);
    const q = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.open = [q, label];
  }
  begin() { this.mark = this.start = performance.now(); this.fc = this.calls; this.ft = this.tris; this.nFrame++; this.timing = !!this.ext && this.nFrame % 6 === 0; }
  lap(name) { const t = performance.now(); this.seg[name] = (this.seg[name] || 0) + (t - this.mark); this.mark = t; }
  end(frameMs) {
    this.frames.push(frameMs);
    const g = this.game, w = g.world, st = w?.stats, b = this.boot;
    if (st && st.dimT && st.ttfr == null && g.player && !g.player.frozen) st.ttfr = Math.round(performance.now() - st.dimT);
    if (b.frame1 == null) { b.frame1 = Math.round(performance.now()); b.frame1Ms = Math.round(performance.now() - this.start); }   // first frame compiles the shaders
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
    if (this.adaptOn && g.playing && !g.player?.frozen && !document.hidden && this.adaptive.push(frameMs, work)) { g.applyQuality?.(); try { localStorage.setItem('ew-aq', this.adaptive.level); } catch {} }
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
  // what the network cost the boot: page, the bundle (main.js and its chunks), workers, wasm. A resource with
  // transferSize 0 came from the cache; a 304 costs a round trip but almost no bytes.
  netTimings() {
    try {
      const nav = performance.getEntriesByType('navigation')[0], res = performance.getEntriesByType('resource');
      const pick = (re) => res.filter(r => re.test(r.name));
      const sum = (a, k) => Math.round(a.reduce((s, r) => s + (r[k] || 0), 0));
      const end = (a) => a.length ? Math.round(Math.max(...a.map(r => r.responseEnd))) : null;
      const js = pick(/\/(dist|src)\/[^?]*\.js/), wasm = pick(/\.wasm/);
      return { html: nav ? Math.round(nav.responseEnd) : null, ttfb: nav ? Math.round(nav.responseStart) : null,
        jsEnd: end(js), jsN: js.length, jsKB: Math.round(sum(js, 'transferSize') / 1024), jsCached: js.filter(r => r.transferSize === 0).length,
        wasmN: wasm.length, wasmKB: Math.round(sum(wasm, 'transferSize') / 1024), allKB: Math.round(sum(res, 'transferSize') / 1024),
        slowest: res.slice().sort((a, b) => b.duration - a.duration).slice(0, 3).map(r => r.name.split('/').pop().split('?')[0] + ':' + Math.round(r.duration)) };
    } catch { return null; }
  }
  quality() { return LEVELS[this.adaptOn ? this.adaptive.level : 0]; }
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
      calls: this.frameCalls, tris: this.frameTris, gpuBy: Object.fromEntries(Object.entries(this.gpuBy || {}).map(([k, v]) => [k, +(v / Math.max(1, this.gpu.length)).toFixed(2)])), lod: g.lod?.perfSample?.(), /* LOD hook: fill progress */ chunks: g.world.chunks.size, ring: g.world.rdCur, inflight: g.world.stats.inflight, meshMs: +(g.world.stats.meshMs || 0).toFixed(1),
      mobs: g.entities.list.length, parts: g.particles?.n, dim: g.world.dim, rd: g.settings.rd, clouds: g.settings.clouds, bloom: g.settings.bloom, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      aq: this.adaptOn ? this.adaptive.level : -1, aqChanges: this.adaptive.changes, boot: this.boot };
    if (this.boot.ring != null && !this.boot.net) this.boot.net = this.netTimings();   // once the first ring is in (workers and wasm fetched)
    // streaming: time to first ring (new world / teleport / realm change until you can move), columns
    // in view without voxels (per minute of play), main-thread upload ms per frame p95
    const w = g.world, pl = (w.pumpLog || []).slice().sort((a, b) => a - b);
    Object.assign(s, { ttfr: w.stats.ttfr ?? null, holesPerMin: this.holeN ? +(this.holeSec * 60 / this.holeN).toFixed(1) : 0, holeCols: this.holeCols,
      pumpP95: pl.length ? +pl[Math.min(pl.length - 1, Math.floor(pl.length * 0.95))].toFixed(2) : null, pumpMax: pl.length ? +pl[pl.length - 1].toFixed(2) : null,
      secMs: +(w.stats.secMs || 0).toFixed(2), genMs: +(w.stats.genMs || 0).toFixed(2), workers: w.workers.length, boot: w.stats.boot || null });
    w.pumpLog = []; this.holeSec = 0; this.holeCols = 0; this.holeN = 0;
    fetch('/api/metrics', { method: 'POST', body: JSON.stringify(s), keepalive: true }).catch(() => {});
    this.last = s; this.frames = []; this.seg = {}; this.gpu = []; this.gpuBy = {}; this.t0 = performance.now();
  }
}
