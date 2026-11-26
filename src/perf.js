// Frame profiler: per-frame CPU segments, frame-time percentiles, GPU time when the browser exposes it.
// Every 10 s a sample goes to /api/metrics on the server (saves/metrics.jsonl) so real hardware can be measured.
export class Perf {
  constructor(game) {
    this.game = game; this.frames = []; this.seg = {}; this.mark = 0; this.t0 = performance.now();
    const gl = game.renderer.getContext();
    this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.q = null; this.gpu = [];
    setInterval(() => this.flush(), 10000);
    // streaming quality: once a second count columns in view inside the ring that have no voxels yet
    this.holeSec = 0; this.holeCols = 0; this.holeN = 0;
    setInterval(() => { const w = this.game.world; if (!this.game.playing || this.game.player?.frozen || !w?.holes) return; const h = w.holes(); this.holeN++; if (h) { this.holeSec++; this.holeCols += h; } }, 1000);
  }
  // GPU time per render call, labelled by the pass that issued it (RenderPass, UnrealBloomPass, ShaderPass, lod, hand)
  instrument(renderer, composer) {
    this.label = 'other'; this.pending = []; this.gpuBy = {};
    for (const p of composer.passes) { const r = p.render.bind(p), name = p.constructor.name; p.render = (...a) => { const prev = this.label; this.label = name; r(...a); this.label = prev; }; }
    const orig = renderer.render.bind(renderer);
    renderer.render = (scene, cam) => {
      if (!this.ext) return orig(scene, cam);
      const q = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
      orig(scene, cam);
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push([q, this.label === 'other' ? (scene.name || (cam.far > 5000 ? 'lod' : cam.far < 20 ? 'hand' : 'other')) : this.label]);
      this.calls += renderer.info.render.calls; this.tris += renderer.info.render.triangles;
    };
    this.calls = 0; this.tris = 0;
  }
  begin() { this.mark = performance.now(); this.fc = this.calls; this.ft = this.tris; }
  lap(name) { const t = performance.now(); this.seg[name] = (this.seg[name] || 0) + (t - this.mark); this.mark = t; }
  end(frameMs) {
    this.frames.push(frameMs);
    const w = this.game.world, st = w?.stats;
    if (st && st.dimT && st.ttfr == null && this.game.player && !this.game.player.frozen) st.ttfr = Math.round(performance.now() - st.dimT);
    this.frameCalls = this.calls - this.fc; this.frameTris = this.tris - this.ft;
    if (!this.ext) return;
    const disjoint = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    let frameGpu = 0, done = 0;
    while (this.pending.length && this.gl.getQueryParameter(this.pending[0][0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const [q, label] = this.pending.shift();
      const ms = this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6; this.gl.deleteQuery(q);
      if (!disjoint) { this.gpuBy[label] = (this.gpuBy[label] || 0) + ms; frameGpu += ms; done++; }
    }
    if (done) this.gpu.push(frameGpu);
    if (this.pending.length > 200) { for (const [q] of this.pending) this.gl.deleteQuery(q); this.pending = []; }
  }
  flush() {
    const g = this.game, f = this.frames.slice().sort((a, b) => a - b), n = f.length;
    if (!n || !g.playing) { this.frames = []; this.seg = {}; this.gpu = []; return; }
    const pct = p => +f[Math.min(n - 1, Math.floor(n * p))].toFixed(1), info = g.renderer.info.render;
    const cpu = {}; for (const k in this.seg) cpu[k] = +(this.seg[k] / n).toFixed(2);
    const gs = this.gpu.slice().sort((a, b) => a - b);
    const s = { t: Date.now(), ver: g.version, ua: navigator.userAgent.slice(0, 120), cores: navigator.hardwareConcurrency, dpr: devicePixelRatio, ratio: g.renderer.getPixelRatio(),
      w: g.renderer.domElement.width, h: g.renderer.domElement.height, fps: +(n / ((performance.now() - this.t0) / 1000)).toFixed(1),
      p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), cpu, gpuP50: gs.length ? +gs[gs.length >> 1].toFixed(2) : null,
      calls: this.frameCalls, tris: this.frameTris, gpuBy: Object.fromEntries(Object.entries(this.gpuBy || {}).map(([k, v]) => [k, +(v / Math.max(1, this.gpu.length)).toFixed(2)])), chunks: g.world.chunks.size, ring: g.world.rdCur, inflight: g.world.stats.inflight, meshMs: +(g.world.stats.meshMs || 0).toFixed(1),
      mobs: g.entities.list.length, dim: g.world.dim, rd: g.settings.rd, clouds: g.settings.clouds, bloom: g.settings.bloom, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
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
