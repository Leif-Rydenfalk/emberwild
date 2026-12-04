// Frame profiler and optimizer.
// - per-frame CPU segments, frame-time percentiles, GPU time per pass when the browser exposes it
// - every 10 s a sample goes to /api/metrics (saves/metrics.jsonl) so real hardware can be measured
// - load health: shader compile errors, WebGL context loss and console errors go to /api/errors through
//   window.__ewErr (installed by the inline script in index.html, which also catches page errors, failed
//   loads, worker errors); boot timings (engine, title, playable, first full ring) ride on every sample
// - Adaptive: holds the frame cap (60 Hz uncapped) by trading cloud resolution/steps and render scale (never below 0.75
//   of the player's scale, never above it), then effects (god-ray taps, bloom); colours stay identical; with
//   hysteresis so it does not flicker between levels
// - FramePacer: the steady frame cap (default 45 on desktop) that keeps a laptop GPU cool
import { postMetrics } from './metricspost.js';   // trims an oversized sample under the server's 16 KB cap (no more 413s)
import * as core from './core/core.js';
const report = (kind, msg, extra) => { try { window.__ewErr?.(kind, msg, extra); } catch {} };

// Quality ladder, cheapest change first. Each level is applied on top of the player's settings. ONE LOOK (Leif
// 2026-11-29: "Performance mode feels more laggy ... never change resolution mid-play visibly"): the ladder only trades
// effect cost, never the render scale (scaleMul stays 1) and never the render distance, so nothing pops or reloads while
// playing. cloudQ caps the volumetric cloud quality (sky.js: 2 full, 1 fewer steps, 0 cheap); fx is the effects tier
// (0 full, 1 contact shadows 4 steps + 6 shaft taps, 2 no contact shadows / smooth light); bloom false = the glow pass
// off (the grade stays, colours never change). vib is the traced Vibrant path, off everywhere now (kept for ?vibrant=1).
// one look (Leif 2026-11-29: "never ever sacrifice looks for performance"; lead: remove every step that lowers clouds,
// effects, rays, bloom, grade, ranges or densities): the ladder has a single level, so the controller below never
// changes anything visible. It stays (generic, opts.levels) for steps that change nothing on screen
export const LEVELS = [
  { scaleMul: 1, cloudScale: 0.5, cloudSteps: 28, cloudQ: 2, fx: 0, rays: 12, bloom: true, vib: 0 },
];
// (the px1 far-ring steps are gone: the 1:1 band never narrows for frame rate, Leif 2026-11-29)
export const PERF_LEVELS = LEVELS;   // the Performance mode and its own ladder are gone (one look); older importers
// ms to wait after a change before judging again; an effects step is visible, and a Performance-mode step reloads
// chunks (render distance), so those wait longer
const holdFor = (a, b, L = LEVELS) => (L[a].fx !== L[b].fx || L[a].bloom !== L[b].bloom ? 2500 : 900);
const VSYNC60 = 1000 / 60;

// Steady frame cap. Called once per requestAnimationFrame with its timestamp; true = render this one.
// Time accumulates, each rendered frame spends one budget, so the long-run rate is exactly the cap (no drift)
// whatever the display rate (45 on a 60 Hz panel is the even 3-of-4 cadence). cap 0 = every vsync.
// The carry is bounded (a hitch never buys a burst of back-to-back frames); slack absorbs rAF jitter.
export class FramePacer {
  constructor(cap = 45) { this.acc = 0; this.last = null; this.setCap(cap); }
  setCap(cap) { cap = +cap || 0; if (cap === this.cap) return; this.cap = cap; this.budget = cap > 0 ? 1000 / cap : 0; this.acc = 0; }
  tick(t) {
    const d = this.last == null ? this.budget : t - this.last; this.last = t;
    if (!this.budget) return true;
    this.acc += d > 250 || d < 0 ? this.budget : d;     // tab switch / clock jump: start fresh
    if (this.acc < this.budget - Math.min(2, this.budget * 0.1)) return false;
    this.acc = Math.min(this.acc - this.budget, this.budget);
    return true;
  }
}

// Decides quality from measured frame times. Pure (no DOM) so node tests can drive it.
export class Adaptive {
  constructor(opts = {}) {
    this.levels = opts.levels || LEVELS;
    this.level = Math.min(opts.level || 0, this.levels.length - 1); this.max = this.levels.length - 1;
    this.win = []; this.winMs = 0; this.hold = 0;          // hold: ms to wait after a change before judging again
    this.good = 0; this.retry = 8000;                       // ms of smooth frames needed before trying a level up
    this.failedUp = 0; this.changes = 0; this.sinceUp = Infinity;   // ms since the last climb
    this.budget = VSYNC60;                                  // target frame interval (the frame cap's, else 60 Hz)
  }
  get fx() { return this.levels[this.level].fx; }
  // switch ladders (Performance <-> Looks): start at the top of the new one
  setLevels(levels) { if (levels === this.levels) return false; this.levels = levels; this.max = levels.length - 1; this.level = 0; this.good = 0; this.hold = 900; this.win = []; this.winMs = 0; this.changes++; return true; }
  // a new frame cap: frames are judged against its budget from the next window on
  setBudget(ms) { ms = ms > 0 ? Math.max(ms, VSYNC60) : VSYNC60; if (Math.abs(ms - this.budget) < 0.01) return; this.budget = ms; this.win = []; this.winMs = 0; this.good = 0; }
  // frameMs: rAF interval; workMs: main-thread time of this frame; returns true when the level changed
  push(frameMs, workMs) {
    if (frameMs > 250) return false;                        // tab switch / breakpoint
    if (this.hold > 0) { this.hold -= frameMs; return false; }
    this.win.push(frameMs, workMs); this.winMs += frameMs;
    // judge every 1.5 s, or after 0.6 s when frames run far over budget (drop fast, climb slowly)
    if (this.winMs < 1500) { let over = 0, k = 0; for (let i = 0; i < this.win.length; i += 2) { k++; if (this.win[i] > this.budget * 1.6 && this.win[i + 1] < this.win[i] * 0.5) over++; } if (!(this.winMs >= 600 && over >= k * 0.7)) return false; }
    // a frame is GPU-slow when it missed 60 Hz while the main thread finished inside half of it; CPU-bound
    // frames (streaming, worldgen bursts, GC) are not helped by fewer pixels, so they never lower quality
    let n = 0, slow = 0, smooth = 0;
    if (this.budget < 17.5) {
      for (let i = 0; i < this.win.length; i += 2) {
        const fm = this.win[i], wm = this.win[i + 1]; n++;
        if (fm > 18.5 && wm < fm * 0.5) slow++;
        if (fm < 17.8) smooth++;
      }
    } else {
      // under a cap below the display rate single intervals are uneven by design (45 on 60 Hz: 33, 17, 17 ms),
      // so judge the window's mean interval over GPU-candidate frames (CPU hitches left out, as above)
      let sum = 0, m = 0; const B = this.budget;
      for (let i = 0; i < this.win.length; i += 2) {
        const fm = this.win[i], wm = this.win[i + 1]; n++;
        if (wm < fm * 0.5 && fm < B * 3) { sum += fm; m++; }
      }
      const mean = m ? sum / m : B;
      if (m >= n * 0.5 && mean > B * 1.06) slow = n;
      else if (mean < B * 1.03) smooth = n;
    }
    { let sm = 0, k = 0; for (let i = 0; i < this.win.length; i += 2) { sm += this.win[i]; k++; } this.lastMean = k ? sm / k : 0; }
    this.win = []; const span = this.winMs; this.winMs = 0;
    this.lastSlow = slow / n;
    if (slow / n > 0.2 && this.level < this.max) {
      // dropping again within 6 s of a climb: that level does not hold, wait twice as long before the next try
      if (this.sinceUp < 6000) { this.failedUp++; this.retry = Math.min(64000, this.retry * 2); }
      // far over budget (most frames missed by a lot): skip a level
      const step = slow / n > 0.7 && this.lastMean > this.budget * 1.6 && this.level + 2 <= this.max ? 2 : 1;
      this.sinceUp = Infinity; this.level += step; this.good = 0; this.hold = holdFor(this.level - step, this.level, this.levels); this.changes++; return true;
    }
    this.sinceUp += span;
    if (smooth / n >= 0.95) this.good += span; else this.good = 0;
    if (this.good >= this.retry && this.level > 0) {
      this.level--; this.good = 0; this.hold = holdFor(this.level + 1, this.level, this.levels); this.sinceUp = 0; this.changes++; return true;
    }
    return false;
  }
}

// Frame-time spikes: for every frame whose main-thread work passes 25 ms, or whose interval passes 50 ms, the
// top 3 causes: frame segments (pump, sky, lod, ents, fx, render), tick time split by system (from the game's
// tickBy), 'gc' when the heap dropped sharply, and 'outside' (time between frames: worker messages, timers,
// GC, other tabs). Allocation-free on normal frames; a spike costs one small object.
const SUBKEY = /^(ent[:.]|audio\.|wu\.)/;
// a sub-step is inside a total already: the known families above, or any 'name.step' / 'name:step' whose 'name' is a key
// of its own (aura.scan inside aura, ...), so no step is counted twice
const isSub = (k, tb) => { if (SUBKEY.test(k)) return true; const m = /^([^.:]+)[.:]/.exec(k); return !!m && tb[m[1]] !== undefined; };
export class SpikeTracker {
  constructor() { this.seg = {}; this.tb = {}; this.reset(); this.heap = 0; }
  reset() { this.n = 0; this.worst = []; this.causes = {}; this.lt = { n: 0, ms: 0, outside: 0 }; }
  begin(tickBy) {
    for (const k in this.seg) this.seg[k] = 0;
    if (tickBy) for (const k in tickBy) this.tb[k] = tickBy[k];
  }
  lap(name, ms) { this.seg[name] = (this.seg[name] || 0) + ms; }
  // frameMs: interval since the last rendered frame; work: main-thread ms of this frame; heapMB: now
  end(frameMs, work, tickBy, heapMB, budgetMs = 16.7) {
    const gc = this.heap && heapMB && this.heap - heapMB > 16; if (heapMB) this.heap = heapMB;
    if (work < 25 && frameMs < 50) return null;
    const causes = [];
    for (const k in this.seg) { const v = this.seg[k]; if (k !== 'tick' && v > 0.5) causes.push([k, v]); }
    let ticked = 0;
    if (tickBy) for (const k in tickBy) { if (k === 'n' || k === 'queued') continue; const d = tickBy[k] - (this.tb[k] || 0); if (d > 0.5) { causes.push(['tick:' + k, d]); if (!isSub(k, tickBy)) ticked += d; } }   // sub-steps (ent:type, audio.step, wu.step) are inside a total
    const rest = (this.seg.tick || 0) - ticked; if (rest > 0.5) causes.push(['tick:other', rest]);
    const outside = frameMs - work - budgetMs; if (outside > 4) causes.push(['outside', outside]);
    if (gc) causes.push(['gc', 0]);
    causes.sort((a, b) => b[1] - a[1]);
    const top = causes.slice(0, 3).map(([k, v]) => [k, +v.toFixed(1)]);
    this.n++;
    for (const [k, v] of causes) this.causes[k] = (this.causes[k] || 0) + v;
    const spike = { ms: +frameMs.toFixed(1), work: +work.toFixed(1), top };
    (this.recent ||= []).push(Object.assign({ t: performance.now() }, spike)); if (this.recent.length > 6) this.recent.shift();   // F3 spike log (ui.js)
    this.worst.push(spike); this.worst.sort((a, b) => Math.max(b.ms, b.work) - Math.max(a.ms, a.work)); if (this.worst.length > 5) this.worst.length = 5;
    return spike;
  }
  // F3: this sample's spike causes (ms summed since the last 10 s sample) and the last few spikes, newest first
  html() {
    const esc = (x) => String(x).replace(/[<>&]/g, '');
    const c = Object.entries(this.causes).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => esc(k) + ' ' + Math.round(v)).join(', ');
    const now = performance.now(), r = (this.recent || []).slice().reverse().map((s) => `${Math.round(s.ms)} ms (${s.top.map(([k, v]) => esc(k) + ' ' + Math.round(v)).join(', ')}) ${((now - s.t) / 1000).toFixed(0)} s ago`).join('<br>&nbsp; ');
    return `<br>Spikes: ${this.n} &nbsp; long tasks ${this.lt.n} (${Math.round(this.lt.ms)} ms)${c ? '<br>&nbsp; causes: ' + c : ''}${r ? '<br>&nbsp; ' + r : ''}`;
  }
  longTask(ms, inFrame) { this.lt.n++; this.lt.ms += ms; if (!inFrame) this.lt.outside++; }
  sample() {
    const causes = Object.fromEntries(Object.entries(this.causes).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k, +v.toFixed(0)]));
    const out = { n: this.n, causes, worst: this.worst, lt: { n: this.lt.n, ms: Math.round(this.lt.ms), outside: this.lt.outside } };
    this.reset(); return out;
  }
}

// memory by owner, MB (memory builder 2026-11-29: the page needed ~2 GB): block data, the chunk region pools (CPU mirror =
// GPU size, used vs capacity), the far ring and castles (GPU, from fardraw.js userData.bytes), leaf field instance buffers
// (CPU + GPU), three's programs / geometries / textures, and the JS heap
export function memSample(g) {
  const MB = (b) => +(b / 1048576).toFixed(1);
  try {
    const out = {};
    const wm = g.world?.memory?.(); if (wm) { out.blocks = MB(wm.bytes); out.pools = MB(wm.meshBytes); }
    let used = 0; for (const gr of g.world?.groups?.values?.() || []) for (const k in gr.pools || {}) { const pl = gr.pools[k]; let b = 0; for (const n of pl.names) { const a = pl.geo.attributes[n]; b += a.array.byteLength / Math.max(1, pl.cap) ; } used += b * pl.hi; }
    out.poolsUsed = MB(used);
    let far = 0, farS = 0; for (const m of g.lod?.group?.children || []) { const b = m.userData?.bytes || 0; if (m.userData?.set && g.lod?.fdraw?._mats && m.userData.set === g.lod.fdraw._mats.surf) far += b; else farS += b; }
    out.farSurf = MB(far); out.farStruct = MB(farS);
    let lf = 0; for (const b of g.leafField?.bands || []) for (const c of b.secs || [b]) lf += c.data?.byteLength || 0; out.leaf = MB(lf);
    const im = g.renderer?.info; out.programs = im?.programs?.length ?? null; out.geos = im?.memory?.geometries ?? null; out.tex = im?.memory?.textures ?? null;
    if (performance.memory) out.heap = MB(performance.memory.usedJSHeapSize);
    return out;
  } catch (e) { return { err: String(e.message || e).slice(0, 80) }; }
}

export class Perf {
  constructor(game) {
    this.game = game; this.frames = []; this.works = []; this.seg = {}; this.subSeg = {}; this.mark = 0; this.t0 = performance.now();
    const gl = game.renderer.getContext();
    this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.gpu = []; this.gpuFrames = new Map();
    // Detect GPU renderer string once (compact hardware tag + avoids Apple Metal render-pass splits on inner scene queries)
    this.glInfo = (() => {
      try {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const rend = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '').slice(0, 80);
        const vend = String(dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR) || '').slice(0, 40);
        const apple = /apple|metal/i.test(rend) || (/Macintosh/.test(globalThis.navigator?.userAgent || '') && !/nvidia|amd|radeon|intel/i.test(rend));
        return { rend, vend, apple, maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0 };
      } catch { return { rend: '', vend: '', apple: false, maxTex: 0 }; }
    })();
    this.nFrame = 0;
    this.gpuPeriod = this.glInfo.apple ? 12 : 6;   // Apple Metal: lower query cadence + no inner-scene pass splits
    // boot timings, ms since navigation start
    this.boot = { engine: Math.round(performance.now()), phases: globalThis.__ewBoot || null };
    // start one level better than where the last session settled, so a slow machine is smooth from the first second
    let last = 0; try { last = +localStorage.getItem('ew-aq') || 0; } catch {}
    const L0 = game.perfMode?.() ? PERF_LEVELS : LEVELS;
    this.adaptive = new Adaptive({ levels: L0, level: Math.max(0, Math.min(L0.length - 1, last - 1)) });
    this.adaptOn = game.settings.adaptive !== false && !new URLSearchParams(location.search).has('noadapt');
    this.health(game.renderer);
    this.spikes = new SpikeTracker(); this.off = 0;
    this.fw = new Float64Array(256); this.fwN = 0;   // recent frame work windows [start, end] for long-task attribution
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          let inFrame = false; const a = e.startTime, z = a + e.duration;
          for (let i = 0; i < Math.min(this.fwN, 128); i++) { const j = ((this.fwN - 1 - i) & 127) * 2; if (this.fw[j] < z && this.fw[j + 1] > a) { inFrame = true; break; } }
          this.spikes.longTask(e.duration, inFrame);
        }
      }).observe({ type: 'longtask', buffered: false });
    } catch {}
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
      // which variant: the #defines three put at the top of the fragment source (link errors carry no shader log)
      let defs = ''; try { defs = (gl.getShaderSource(fs) || '').match(/^#define \w+/gm)?.map(d => d.slice(8)).filter(d => !/^(SHADER_|HIGH_PRECISION|GAMMA|USE_|DITHERING|TONE|PHYSICAL|STANDARD|SHADOWMAP|LEGACY|DEPTH_PACKING|FLIP_SIDED|DOUBLE_SIDED|NUM_|UNION|MAX_|PI|RECIPROCAL|LOG2|EPSILON|saturate|whiteComplement|linearTosRGB|OPAQUE_)/.test(d)).slice(0, 12).join(',') || ''; } catch {}
      const msg = (gl.getProgramInfoLog(program) || '').trim().slice(0, 200) + ' | defs: ' + defs + ' | vs: ' + log(vs) + ' | fs: ' + log(fs);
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
    this.label = 'other'; this.pending = []; this.gpuBy = {}; this.gpuByN = {}; this.timing = false; this.open = null;
    const begin = (name) => { if (!this.timing || this.open) return false; const q = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.open = [q, name, this.nFrame]; return true; };
    const end = () => { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.pending.push(this.open); this.open = null; };
    for (const p of composer.passes) {
      const r = p.render.bind(p), name = p.ewName || p.constructor.name;
      p.render = (...a) => { const prev = this.label; this.label = name; const on = this.ext && begin(name); if (name === 'scene') this.phT = { ph: 'scene', t: 0, c: 0 }; r(...a); if (name === 'scene') this.phFlush('end'); if (on) end(); this.label = prev; };
    }
    // shader programs made during play (Leif's M1: 243 programs, render spikes of 220-307 ms): every material that reaches
    // three's program step after the boot warm-up (lod/warmup.js) is logged with its type, name and #defines, so a sample
    // names the variants that still compile mid-play (s.progNew)
    try {
      const perf = this; this.progNew = [];
      const P = this.game.THREE?.Material?.prototype || null;
      if (P && !P.__ewHooked) {
        const prev = P.onBeforeCompile; P.__ewHooked = true;
        P.onBeforeCompile = function (params, r) {
          try { if (perf.game.playing && perf.boot.playable != null && perf.progNew.length < 40) perf.progNew.push({ t: Math.round(performance.now()), at: perf.label, m: (this.type || '') + (this.name ? ':' + this.name : ''), d: Object.keys(this.defines || {}).join(' ').slice(0, 120), n: r?.info?.programs?.length ?? null, rt: (() => { try { const t = r?.getRenderTarget?.(); return t ? (t.width + 'x' + t.height + (t.texture?.type ?? '')) : 'canvas'; } catch { return null; } })(), s: (() => { try { return String(new Error().stack).split('\n').slice(3, 11).map(l => (l.match(/at (\S+)/) || [])[1] + '@' + ((l.match(/\/([\w.-]+\.js):(\d+)/) || []).slice(1).join(':'))).join(' < '); } catch { return null; } })() }); } catch {}
          return prev.call(this, params, r);
        };
      }
    } catch {}
    this.r = renderer; this.trisBy = {}; this.callsBy = {}; this.phN = 0;
    const orig = renderer.render.bind(renderer);
    renderer.render = (scene, cam) => {
      const on = this.ext && this.label === 'other' && begin(scene.name || (cam.far < 20 ? 'hand' : 'other'));
      orig(scene, cam);
      if (on) end();
      this.calls += renderer.info.render.calls; this.tris += renderer.info.render.triangles;
      // triangles per render pass (scene name or camera kind), one frame in 6: the far pass's share (round 9)
      if (this.nFrame % 6 === 0) { const k = scene.name || (cam.isOrthographicCamera ? 'ortho' : cam.far < 20 ? 'hand' : 'other'); const sp = this.trisScene; sp[k] = (sp[k] || 0) + renderer.info.render.triangles; }
    };
    this.calls = 0; this.tris = 0; this.trisScene = {};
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
  // triangles and draw calls of the scene pass by phase (one frame in 6, with or without the timer extension): which kind
  // of geometry the M1's triangles are (s.trisBy, s.callsBy: thousands a frame, averaged)
  phFlush(next) {
    const P = this.phT; if (!P || this.nFrame % 6 !== 0 || !this.r) return;
    const inf = this.r.info.render, t = inf.triangles, c = inf.calls;
    if (t > P.t || c > P.c) { this.trisBy[P.ph] = (this.trisBy[P.ph] || 0) + (t - P.t); this.callsBy[P.ph] = (this.callsBy[P.ph] || 0) + (c - P.c); }
    P.t = t; P.c = c;
    if (next === 'end') { this.phT = null; this.phN++; } else P.ph = next;
  }
  // the scene's lazily made meshes join the phases by name (leaf field, grass field, far composite, pixel-art hand)
  markScene() {
    const kinds = [[/^leaffield/, 'leaves'], [/^grassfield|^grass/, 'grass'], [/^handpx/, 'handcomp'], [/^farquad|^farcomp/i, 'farcomp'], [/^fartrees/, 'fartrees']], add = [];
    try { this.game.scene.traverse((o) => { if (!o.isMesh || o.userData.ewPh) return; for (const [re, k] of kinds) if (re.test(o.name || '')) { o.userData.ewPh = k; add.push([o, k]); break; } }); } catch {}
    if (add.length) this.phases(add);
  }
  phase(label) {
    if (this.phT && this.phT.ph !== label && this.label === 'scene') this.phFlush(label);
    // On Apple Metal (TBDR), ending/beginning timer queries mid-render-pass splits the Metal render pass and reports
    // inflated command-buffer durations; keep outer-pass queries (far, scene, clouds, bloom, grade) clean instead
    if (this.glInfo?.apple || !this.timing || !this.open || this.label !== 'scene' || this.open[1] === label) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.pending.push(this.open);
    const q = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.open = [q, label, this.nFrame];
  }
  begin() { this.mark = this.start = performance.now(); this.fc = this.calls; this.ft = this.tris; this.nFrame++; this.timing = !!this.ext && this.nFrame % this.gpuPeriod === 0; this.spikes.begin(this.game.tickBy); }
  lap(name) { const t = performance.now(), d = t - this.mark; this.seg[name] = (this.seg[name] || 0) + d; this.spikes.lap(name, d); this.mark = t; }
  // Sub-phase breakdown (renBy, fldBy, entBy, voxBy) averaged per frame over the 10 s sample window
  sub(group, name, ms) { const g = this.subSeg[group] || (this.subSeg[group] = {}); g[name] = (g[name] || 0) + ms; }
  // work done on a vsync the frame cap skipped (pump + at most one tick): shows up as 'offframe' in spikes
  offFrame(ms) { this.off += ms; if (ms > 25) { this.spikes.n++; this.spikes.causes.offframe = (this.spikes.causes.offframe || 0) + ms; } }
  end(frameMs) {
    this.frames.push(frameMs);
    const g = this.game, w = g.world, st = w?.stats, b = this.boot;
    if (st && st.dimT && st.ttfr == null && g.player && !g.player.frozen) st.ttfr = Math.round(performance.now() - st.dimT);
    if (b.frame1 == null) { b.frame1 = Math.round(performance.now()); b.frame1Ms = Math.round(performance.now() - this.start); }   // first frame compiles the shaders
    if (b.title == null && g.ui?.screen?.titleScreen) b.title = Math.round(performance.now());
    if (g.playing && g.player && !g.player.frozen) {
      if (b.playable == null) b.playable = Math.round(performance.now());
      if (b.ring == null && w.rdCur >= w.rd) b.ring = Math.round(performance.now());
    }
    // stuck-boot watchdog: at 20 s and again at 60 s frozen, report why (world.js bootReason: the stage that stalled)
    if (g.playing && st?.dimT && g.player?.frozen && (this.stallSent || 0) < 2 && performance.now() - st.dimT > (this.stallSent ? 60000 : 20000)) {
      const s2 = this.stallSent = (this.stallSent || 0) + 1;
      report('stall', 'world not playable after ' + (s2 > 1 ? 60 : 20) + ' s: ' + (w.bootReason?.() || '?'), { chunks: w.chunks.size, inflight: st.inflight, workers: w.workers?.length, wboot: st.boot || null, mboot: this.boot });
    }
    this.frameCalls = this.calls - this.fc; this.frameTris = this.tris - this.ft;
    const work = performance.now() - this.start;
    this.works.push(work);
    { const j = (this.fwN++ & 127) * 2; this.fw[j] = this.start; this.fw[j + 1] = this.start + work; }
    // the heap on every spike-sized frame (work >= 25 ms or interval >= 50 ms) and every 16th frame between: Chrome's
    // performance.memory getter cost ~0.2 ms a frame (FPS builder 2026-12-03, gfxshot --prof on debian), so normal
    // frames skip it; spike frames always read, so the gc cause still compares the spike's heap with a recent read (a
    // spike is >= 25 ms, so this is at most ~40 reads/s; 'performance.memory &&' alone runs the getter: the frame test goes first)
    if (g.playing && !g.player?.frozen) {
      const rd = (work >= 25 || frameMs >= 50 || (this.fwN & 15) === 0) && performance.memory;
      this.spikes.end(frameMs, work, g.tickBy, rd ? performance.memory.usedJSHeapSize / 1048576 : 0, g.pacer?.budget || 16.7);
    }
    if (this.adaptOn && g.playing && !g.player?.frozen && !document.hidden && this.adaptive.push(frameMs, work)) { g.applyQuality?.(); try { localStorage.setItem('ew-aq', this.adaptive.level); } catch {} }
    if (!this.ext || !this.pending.length) return;
    const disjoint = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.pending.length && this.gl.getQueryParameter(this.pending[0][0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const [q, label, fid] = this.pending.shift();
      const ms = this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6; this.gl.deleteQuery(q);
      if (!disjoint && Number.isFinite(ms) && ms >= 0 && ms < 2000) {
        this.gpuBy[label] = (this.gpuBy[label] || 0) + ms;
        this.gpuByN[label] = (this.gpuByN[label] || 0) + 1;
        this.gpuFrames.set(fid, (this.gpuFrames.get(fid) || 0) + ms);
      }
    }
    // Finalize frames whose queries have all retired (oldest remaining pending frame id is newer)
    const minPending = this.pending.length ? this.pending[0][2] : Infinity;
    for (const [fid, sum] of this.gpuFrames) {
      if (fid < minPending) { this.gpu.push(sum); this.gpuFrames.delete(fid); }
    }
    if (this.pending.length > 60) { for (const [q] of this.pending) this.gl.deleteQuery(q); this.pending = []; this.gpuFrames.clear(); }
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
  quality() {
    const A = this.adaptive, L = this.game.perfMode?.() ? PERF_LEVELS : LEVELS;
    A.setLevels(L);
    return L[this.adaptOn ? A.level : 0];
  }
  flush() {
    const g = this.game, f = this.frames.slice().sort((a, b) => a - b), n = f.length;
    this.markScene();
    if (!n || !g.playing) { this.frames = []; this.works = []; this.seg = {}; this.subSeg = {}; this.gpu = []; this.gpuBy = {}; this.gpuByN = {}; this.gpuFrames.clear(); return; }
    const pct = (arr, p) => +arr[Math.min(arr.length - 1, Math.floor(arr.length * p))].toFixed(1);
    const ws = this.works.slice().sort((a, b) => a - b);
    const cpu = {}; for (const k in this.seg) cpu[k] = +(this.seg[k] / n).toFixed(2);
    const subOut = (grp) => {
      const o = this.subSeg[grp]; if (!o) return undefined;
      const out = {}; for (const k in o) { const v = +(o[k] / n).toFixed(2); if (v >= 0.01) out[k] = v; }
      return Object.keys(out).length ? out : undefined;
    };
    const gs = this.gpu.slice().sort((a, b) => a - b);
    // share of frames that missed a 60 Hz vsync (> 17.5 ms), jank (> 33.3 ms), long stalls (> 50 ms), and CPU vs GPU bound split
    let miss = 0, jank = 0, long = 0, gpuB = 0, cpuB = 0;
    for (let i = 0; i < n; i++) {
      const fm = this.frames[i], wm = this.works[i] ?? 0;
      if (fm > 17.5) { miss++; if (wm < fm * 0.5) gpuB++; else if (wm >= fm * 0.65) cpuB++; }
      if (fm > 33.3) jank++;
      if (fm > 50) long++;
    }
    const gf = g.grassField, lf = g.leafField, vv = g.voxels, eb = g.entities?.batch;
    const fldStats = {
      grassWin: gf?.stats?.win ? gf.stats.win.slice() : undefined,
      plantsN: gf?.stats?.plantsActive ?? undefined,
      leafDrawn: lf?.stats?.drawn ?? undefined,
      leafBlk: lf?.stats?.blocks ?? undefined,
      volUp: vv?.stats?.uploads ?? undefined,
    };
    if (vv?.stats) vv.stats.uploads = 0;
    const entStats = {
      mobs: g.entities?.list?.length ?? 0,
      vis: eb?.visMobs ?? undefined,
      drops: g.entities?.drops?.length ?? 0,
      bDraws: eb?.draws ?? undefined,
      bInst: eb?.instances ?? undefined,
    };
    const wasm = {
      core: !!core.useWasm?.(),
      cull: g.world?.stats?.cullWasm ? +(g.world.stats.cullLast || 0).toFixed(2) : 0,
      forest: g.lod?.forest?.stats?.wasmMs != null ? +g.lod.forest.stats.wasmMs.toFixed(2) : undefined,
      runCull: g.lod?.stats?.runCullWasmMs != null ? +g.lod.stats.runCullWasmMs.toFixed(2) : undefined,
      grass: gf?.stats?.wasmScans ?? undefined,
      leaf: lf?.stats?.wasmScans ?? undefined,
      vox: vv?.stats?.wasmFills ?? undefined,
      particles: g.particles?.wasmMs != null ? +g.particles.wasmMs.toFixed(2) : undefined,
      vibDef: !!g.world?._vibDef,
    };
    const s = { t: Date.now(), ver: g.version, ua: navigator.userAgent.slice(0, 120), cores: navigator.hardwareConcurrency, dpr: devicePixelRatio, ratio: g.renderer.getPixelRatio(),
      w: g.renderer.domElement.width, h: g.renderer.domElement.height, fps: +(n / ((performance.now() - this.t0) / 1000)).toFixed(1),
      p50: pct(f, 0.5), p90: pct(f, 0.9), p95: pct(f, 0.95), p99: pct(f, 0.99), miss: +(miss / n).toFixed(3), jank, long,
      cpuP50: ws.length ? pct(ws, 0.5) : null, cpuP95: ws.length ? pct(ws, 0.95) : null,
      gpuBound: miss ? +(gpuB / miss).toFixed(2) : 0, cpuBound: miss ? +(cpuB / miss).toFixed(2) : 0,
      cpu, renBy: subOut('ren'), fldBy: subOut('fld'), entBy: subOut('ent'), voxBy: subOut('vox'),
      gpuP50: gs.length ? +gs[gs.length >> 1].toFixed(2) : null,
      gl: this.glInfo, entStats, fldStats, wasm,
      mem: memSample(g), calls: this.frameCalls, tris: this.frameTris, gpuBy: Object.fromEntries(Object.entries(this.gpuBy || {}).map(([k, v]) => [k, +(v / Math.max(1, this.gpuByN?.[k] || this.gpu.length)).toFixed(2)])), lod: g.lod?.perfSample?.(), /* LOD hook: fill progress */ chunks: g.world.chunks.size, ring: g.world.rdCur, inflight: g.world.stats.inflight, meshMs: +(g.world.stats.meshMs || 0).toFixed(1),
      mobs: g.entities.list.length, parts: g.particles?.n, dim: g.world.dim, rd: g.settings.rd, clouds: g.settings.clouds, bloom: g.settings.bloom, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      tickBy: g.tickBy ? Object.fromEntries(Object.entries(g.tickBy).filter(([k, v]) => k !== 'n' && k !== 'queued' && v / Math.max(1, g.tickBy.n) >= 0.02).map(([k, v]) => [k, +(v / Math.max(1, g.tickBy.n)).toFixed(2)])) : null, queued: g.tickBy?.queued ?? null,   // ms per game tick by system
      aq: this.adaptOn ? this.adaptive.level : -1, fx: this.adaptOn ? this.adaptive.fx : 0, cap: g.pacer ? g.pacer.cap : (g.mobile?.capNow ?? null), aqChanges: this.adaptive.changes, mboot: this.boot,
      spikes: this.spikes.sample(), offMs: +(this.off / n).toFixed(2), progNew: this.progNew?.length ? this.progNew.splice(0) : undefined,
      trisBy: this.phN ? Object.fromEntries(Object.entries(this.trisBy).map(([k, v]) => [k, Math.round(v / this.phN / 1000)])) : undefined, callsBy: this.phN ? Object.fromEntries(Object.entries(this.callsBy).map(([k, v]) => [k, Math.round(v / this.phN)])) : undefined, trisScene: this.phN && this.trisScene ? Object.fromEntries(Object.entries(this.trisScene).map(([k, v]) => [k, Math.round(v / this.phN / 1000)])) : undefined };
    this.trisBy = {}; this.callsBy = {}; if (this.trisScene) this.trisScene = {}; this.phN = 0;   // spikes: count, top causes (ms), 5 worst with their top 3 causes, long tasks
    if (this.boot.ring != null && !this.boot.net) this.boot.net = this.netTimings();   // once the first ring is in (workers and wasm fetched)
    // streaming: time to first ring (new world / teleport / realm change until you can move), columns
    // in view without voxels (per minute of play), main-thread upload ms per frame p95
    const w = g.world, pl = (w.pumpLog || []).slice().sort((a, b) => a - b);
    Object.assign(s, { ttfr: w.stats.ttfr ?? null, holesPerMin: this.holeN ? +(this.holeSec * 60 / this.holeN).toFixed(1) : 0, holeCols: this.holeCols,
      pumpP95: pl.length ? +pl[Math.min(pl.length - 1, Math.floor(pl.length * 0.95))].toFixed(2) : null, pumpMax: pl.length ? +pl[pl.length - 1].toFixed(2) : null,
      secMs: +(w.stats.secMs || 0).toFixed(2), genMs: +(w.stats.genMs || 0).toFixed(2), workers: w.workers.length, boot: w.stats.boot || null, swapVolMs: +(w.stats.swapVolMs || 0).toFixed(2), swapGeoMs: +(w.stats.swapGeoMs || 0).toFixed(2), swapQ: w.swapQ?.size ?? 0, instantEditMs: +(w.stats.instantEditMs || 0).toFixed(2), instantEdits: w.instantEdits, engine: w.perfSample?.() ?? null });   // engine: world.js perfSample (session growth)
    w.stats.swapVolMs = 0; w.stats.swapGeoMs = 0; w.stats.instantEditMs = 0;
    w.pumpLog = []; this.holeSec = 0; this.holeCols = 0; this.holeN = 0;
    postMetrics(s);
    this.last = s; this.frames = []; this.works = []; this.seg = {}; this.subSeg = {}; this.gpu = []; this.gpuBy = {}; this.gpuByN = {}; this.gpuFrames.clear(); this.t0 = performance.now(); g.tickBy = { n: 0 }; this.off = 0;
  }
}
