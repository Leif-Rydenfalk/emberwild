// Player screenshots (Leif 2026-11-29: "yes send screenshots, of course; always approve"): what the player actually
// sees on their own machine goes to the server with the frame data, so builders see Leif's real M1 view without any
// server rendering. POST /api/shot (server/src/main.rs shot_api) -> saves/shots/YYYY-MM-DD/, gallery /shots-live/,
// `node tools/lastshots.mjs [n]` copies the newest ones locally.
// - when: every perf sample (perf.js sets perf.last every 10 s), a frame spike over 100 ms (at most once a minute),
//   and F8; never while hidden, paused on a screen before play, or while the last upload is still in flight
// - how, without a hitch: game.render() calls afterRender() right after composer.render() in the same task, so the
//   drawing buffer still holds the frame (preserveDrawingBuffer stays off); createImageBitmap snapshots it at ~960 px
//   and the resize + WebP (JPEG where WebP cannot be encoded, e.g. Safari) encode run asynchronously
// - everything the player sees (Leif 2026-11-30: "why doesnt capture also capture inventory and ui"; 2026-12-01:
//   "Screenshots must include the ui and inventory and everything the player sees"): the HTML UI (HUD, hotbar, open
//   screens, tooltips, toasts, carried stack, menus, the reel's vignette) is cloned in the same task as the frame and
//   painted over it asynchronously (src/uishot.js); the Report panel itself (and the pause menu it was opened from) is
//   left out; on any UI failure or after UI_TIMEOUT_MS the frame goes alone. meta.ui = { ok, ms (sync clone), renderMs, kb }
// - metadata rides in front of the image: one JSON line, "\n", then the image bytes
// - Options "Send Screenshots" (settings.shots, on by default in this dev build) switches the automatic shots off; what the
//   player asks for (F8, Ctrl+B, the pause menu's Report) always goes
// - Report (Leif 2026-11-29: "send a bug report and open a bug report menu"): Ctrl+B (Ctrl+Shift+B too) on Mac and PC, or
//   Report in the pause menu (touch): the frame is grabbed first, then a panel with the thumbnail, what's wrong, quick
//   tags, "Send" (POST /api/report: screenshot + text + tags + full state -> saves/reports/) and "Screenshot only"
// - Repro dump (Leif 2026-11-29: "Do they allow the builders to recreate the entire situation? Dump as much as possible"):
//   a report also carries dump() - seed, world, build, GEN_VERSION, weather, GPU string and WebGL limits, memory, the
//   section/column state within 3 columns, LOD tiles near, a 64^3 block snapshot (RLE) + the player's edits nearby,
//   entities, inventory, effects, the full perf sample, the last 200 console lines, 30 s of frame times and spikes -
//   taken in the same task as the reported frame, gzip'd (CompressionStream) and appended to the body (the meta line
//   starts {"dumpBytes":N}; server/src/shots.rs stores it as <name>.dump.json.gz). `node tools/replay-report.mjs latest
//   --shot` rebuilds the scene on debian from it (restore() below runs in that page). Automatic shots carry light():
//   seed, build, GPU string, memory and a section summary (a few hundred bytes).
import { memCensus, heapHistory } from './memwatch.js';
import { snapshotUI, renderUI, within } from './uishot.js';   // the HTML UI over the frame
export const SHOT_W = 960;
const SPIKE_MS = 100, SPIKE_GAP = 60_000;

// the request body: metadata JSON (no newlines: JSON.stringify never emits one), a newline, the image
export function packShot(meta, bytes) {
  const head = new TextEncoder().encode(JSON.stringify(meta) + '\n');
  const out = new Uint8Array(head.length + bytes.length); out.set(head, 0); out.set(bytes, head.length); return out;
}
// target size for a w x h canvas: at most SHOT_W wide, even numbers, aspect kept
export function shotSize(w, h, max = SHOT_W) { const s = Math.min(1, max / Math.max(1, w)); return [Math.max(2, Math.round(w * s / 2) * 2), Math.max(2, Math.round(h * s / 2) * 2)]; }

export const REPORT_TAGS = ['bug', 'rendering', 'performance', 'sound', 'gameplay', 'idea'];
const ERR_KEEP = 20, LINES_KEEP = 200, FT_N = 8192, DUMP_R = 32, SEC_R = 3, EDIT_R = 4, ENT_R = 96, FADE_MS = 600;   // FADE_MS = lod.js FADE_MS
export const DUMP_V = 1;

// run-length code of an id array: [id, count, id, count, ...]
export function rleEncode(a) { const out = []; let i = 0; while (i < a.length) { const v = a[i]; let j = i + 1; while (j < a.length && a[j] === v) j++; out.push(v, j - i); i = j; } return out; }
export function rleDecode(r, n) { const a = new Int32Array(n); let o = 0; for (let i = 0; i + 1 < r.length; i += 2) { a.fill(r[i], o, o + r[i + 1]); o += r[i + 1]; } return a; }
// gzip a string where the browser can (CompressionStream: Chrome 80+, Safari 16.4+), else the plain bytes
export async function gzipText(str) {
  const raw = new TextEncoder().encode(str);
  if (typeof CompressionStream === 'undefined') return { bytes: raw, enc: 'json' };
  try { return { bytes: new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()), enc: 'gzip' }; } catch { return { bytes: raw, enc: 'json' }; }
}
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
// drive a generator to the end in one go (the synchronous callers: light(), tests, restore)
const runSync = (gen) => { let r; do { r = gen.next(); } while (!r.done); return r.value; };
// drive a generator across tasks: run it for sliceMs, then give the main thread back (scheduler.yield, else a macrotask), repeat.
// stats.slices / stats.maxSlice (ms of the longest single slice) say what the player could feel.
export async function runSliced(gen, { sliceMs = 4, stats = {} } = {}) {
  const yielder = () => (typeof scheduler !== 'undefined' && typeof scheduler.yield === 'function' ? scheduler.yield() : new Promise((r) => setTimeout(r, 0)));
  stats.slices = 0; stats.maxSlice = 0; let t0 = nowMs(), r;
  for (;;) {
    r = gen.next(); if (r.done) break;
    const t = nowMs(); if (t - t0 >= sliceMs) { stats.slices++; stats.maxSlice = Math.max(stats.maxSlice, t - t0); await yielder(); t0 = nowMs(); }
  }
  stats.maxSlice = Math.max(stats.maxSlice, nowMs() - t0); stats.slices++;
  return r.value;
}
// gzip parts (strings) without joining them: a Blob of the parts is read through CompressionStream (off the main thread)
export async function gzipParts(parts) {
  const blob = new Blob(parts);
  if (typeof CompressionStream === 'undefined') return { bytes: new Uint8Array(await blob.arrayBuffer()), enc: 'json' };
  try { return { bytes: new Uint8Array(await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()), enc: 'gzip' }; } catch { return { bytes: new Uint8Array(await blob.arrayBuffer()), enc: 'json' }; }
}
// JSON.stringify of an object one top-level key at a time (the same text as JSON.stringify(obj)); yields between keys
export function* stringifyParts(obj, ms) {
  const parts = ['{']; let first = true, len = 1;
  for (const k of Object.keys(obj)) {
    const t = nowMs(); let v; try { v = JSON.stringify(obj[k]); } catch { v = undefined; } if (v === undefined) continue;
    const p = (first ? '' : ',') + JSON.stringify(k) + ':' + v; first = false; parts.push(p); len += p.length; if (ms) ms[k] = Math.round((ms[k] || 0) + nowMs() - t); yield;
  }
  parts.push('}'); return { parts, len: len + 1 };
}
const r1 = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v), v3 = (v) => (v ? [v.x, v.y, v.z] : null);
// own fields of an object that are plain values (numbers, strings, booleans, small arrays of numbers): entity and player state
function plain(o, skip = new Set()) {
  const out = {}; if (!o) return out;
  for (const k of Object.keys(o)) {
    if (skip.has(k)) continue; const v = o[k], t = typeof v;
    if (t === 'number' || t === 'boolean' || (t === 'string' && v.length < 200)) out[k] = v;
    else if (v && t === 'object' && typeof v.x === 'number' && typeof v.y === 'number' && typeof v.z === 'number' && Object.keys(v).length <= 4) out[k] = v3(v);
    else if (Array.isArray(v) && v.length <= 16 && v.every((x) => typeof x === 'number')) out[k] = v;
  }
  return out;
}
const safeJson = (f, cap = 65536) => { try { const v = f(); if (v === undefined) return null; const s = JSON.stringify(v); return s.length <= cap ? JSON.parse(s) : { tooBig: s.length, keys: v && typeof v === 'object' ? Object.keys(v).slice(0, 40) : null }; } catch (e) { return { err: String(e?.message || e).slice(0, 200) }; } };

export class Shots {
  constructor(game, opts = {}) {
    this.game = game; this.url = opts.url || '/api/shot'; this.reportUrl = opts.reportUrl || '/api/report'; this.want = null; this.busy = false;
    this.seenSample = null; this.seenSpike = 0; this.lastSpikeShot = -1e9; this.sent = 0; this.failed = 0; this.last = null; this.errors = [];
    this.lines = []; this.ft = new Float32Array(FT_N); this.ftN = 0; this.lastFrame = 0; this.spikeLog = []; this.seenLogSpike = 0;   // console tail, frame intervals, spikes (dump)
    if (opts.watchErrors !== false) { this.watchErrors(); this.watchConsole(); }
  }
  // automatic shots: the Options toggle, and never from an automated browser (debshot / the render service: builders'
  // headless runs would fill the gallery); what a player asks for (F8, Report) always goes
  get on() { return this.game.settings?.shots !== false && !(typeof navigator !== 'undefined' && navigator.webdriver && !this.allowBots); }
  // the last few console errors and load-health reports (index.html window.__ewErr), for reports
  watchErrors() {
    if (typeof window === 'undefined') return;
    const keep = (kind, msg) => { this.errors.push({ t: Date.now(), kind, msg: String(msg).slice(0, 400) }); if (this.errors.length > ERR_KEEP) this.errors.shift(); };
    const ew = window.__ewErr; if (typeof ew === 'function' && !ew.__shots) { const f = window.__ewErr = function (k, m, x) { try { keep(k, m); } catch {} return ew.apply(this, arguments); }; f.__shots = true; }
    const ce = console.error; if (!ce.__shots) { const f = console.error = function (...a) { try { keep('console', a.map((x) => (x && x.message) || String(x)).join(' ')); } catch {} return ce.apply(console, a); }; f.__shots = true; }
  }
  // the last LINES_KEEP console lines (log / info / warn / error / debug), for the repro dump
  watchConsole() {
    if (typeof console === 'undefined') return;
    const str = (x) => { if (x && x.message) return x.message; if (typeof x === 'object') { try { return JSON.stringify(x).slice(0, 300); } catch { return String(x); } } return String(x); };
    for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
      const f = console[k]; if (typeof f !== 'function' || f.__shotsLine) continue;
      const g = console[k] = function (...a) { try { shotsLine(k, a.map(str).join(' ')); } catch {} return f.apply(console, a); }; g.__shotsLine = true;
    }
    const me = this; function shotsLine(k, m) { me.lines.push({ t: Date.now(), k, m: m.slice(0, 500) }); if (me.lines.length > LINES_KEEP) me.lines.splice(0, me.lines.length - LINES_KEEP); }
    globalThis.__ewShotsLine = shotsLine;
  }
  // ask for a shot of the next rendered frame (reason: 'sample' | 'spike' | 'f8' | anything); force: the player asked
  request(reason, extra, force = false) { if ((this.on || force) && !this.want) this.want = { reason, extra, force }; return this.on || force; }
  // the next rendered frame as { blob, meta } without uploading it (reports); falls back to drawing one frame now
  grab(reason, extra, dump = false) {
    return new Promise((resolve) => {
      // the UI as it is NOW, before the Report panel replaces the screen (an open inventory closes under it)
      const g = this.game, ui = this.snapUI(reason === 'report' && g.ui?.screen?.pause ? [g.ui.screen.el] : []);
      this.want = { reason, extra, force: true, keep: resolve, dump, ui };
      setTimeout(() => { if (this.want?.keep === resolve) { try { this.game.composer?.render(); this.afterRender(true); } catch { this.want = null; resolve(null); } } }, 300);
    });
  }
  // in the same task as composer.render(): look for a new perf sample or spike, then grab the frame if one is wanted
  afterRender(forced = false) {
    const g = this.game, pf = g.perf;
    if (!forced) {   // frame intervals and the spike log, for the dump (a ring of FT_N, ~70 s at 120 Hz)
      const now = performance.now(); if (this.lastFrame) this.ft[this.ftN++ % FT_N] = now - this.lastFrame; this.lastFrame = now;
      const r = pf?.spikes?.recent, sp = r && r[r.length - 1];
      if (sp && sp.t > this.seenLogSpike) { this.seenLogSpike = sp.t; this.spikeLog.push(sp); while (this.spikeLog.length > 60 || (this.spikeLog.length && now - this.spikeLog[0].t > 60000)) this.spikeLog.shift(); }
    }
    if (this.on && !forced) {
      if (pf?.last && pf.last !== this.seenSample) { this.seenSample = pf.last; this.request('sample'); }
      const r = pf?.spikes?.recent, sp = r && r[r.length - 1];
      if (sp && sp.t > this.seenSpike) {
        this.seenSpike = sp.t;
        const now = performance.now();
        if (sp.ms > SPIKE_MS && now - this.lastSpikeShot > SPIKE_GAP && g.playing && !this.want?.force) { this.lastSpikeShot = now; this.want = { reason: 'spike', extra: { spike: sp } }; }
      }
    }
    const want = this.want;
    if (!want || (!want.force && !this.on) || (!want.keep && this.busy) || (!want.force && typeof document !== 'undefined' && document.hidden)) return;
    this.want = null;
    try { this.capture(want); } catch (e) { this.failed++; want.keep?.(null); }
  }
  meta(want, w, h) {
    const g = this.game, p = g.player, s = g.settings || {}, pl = g.perf?.last || {};
    return Object.assign({
      t: Date.now(), ver: g.version, reason: want.reason, ua: (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 160),
      pos: p?.pos ? [+p.pos.x.toFixed(1), +p.pos.y.toFixed(1), +p.pos.z.toFixed(1)] : null, yaw: p ? +(+p.yaw || 0).toFixed(2) : null, pitch: p ? +(+p.pitch || 0).toFixed(2) : null,
      dim: g.world?.dim ?? null, tod: g.time ?? null, daylight: g.daylight ?? null, fps: g.fps ? +g.fps.toFixed(1) : null,
      p50: pl.p50 ?? null, p95: pl.p95 ?? null, p99: pl.p99 ?? null, miss: pl.miss ?? null, gpuP50: pl.gpuP50 ?? null, calls: pl.calls ?? null,
      causes: pl.spikes?.causes || null, worst: pl.spikes?.worst?.slice(0, 3) || null,
      tier: s.quality || null, aq: pl.aq ?? null, fx: pl.fx ?? null, cap: pl.cap ?? null, rd: s.rd ?? null, scale: s.scale ?? null,
      cw: g.renderer?.domElement?.width, ch: g.renderer?.domElement?.height, w, h, dpr: typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : null,
      playing: !!g.playing, screen: g.ui?.open ? (g.ui.screen?.name || g.ui.screen?.constructor?.name || 'screen') : null,
      ctx: this.light(),
    }, want.extra || {});
  }
  // the HTML UI on screen now (src/uishot.js; sync clone, null without a DOM or after a tainted draw)
  snapUI(exclude = []) {
    // opt-in (settings.shotUI = true) until measured in a real browser: the first headless run hung
    if (this.uiOff || this.game.settings?.shotUI !== true || typeof document === 'undefined' || typeof XMLSerializer === 'undefined') return null;
    try { return snapshotUI({ doc: document, gameCanvas: this.game.renderer?.domElement, exclude }); } catch (e) { this.uiError = String(e?.message || e).slice(0, 200); return null; }
  }
  // snapshot now (synchronous), resize + encode later (async); then upload, or hand { blob, meta } to want.keep
  capture(want) {
    const cv = this.game.renderer?.domElement; if (!cv || !cv.width) { want.keep?.(null); return false; }
    const tc = nowMs(), [w, h] = shotSize(cv.width, cv.height), meta = this.meta(want, w, h);
    let bmp;
    if (typeof createImageBitmap === 'function') {
      try { bmp = createImageBitmap(cv, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }); } catch { bmp = null; }
    }
    if (!bmp) {   // no createImageBitmap resize: a small 2D copy now (one GPU blit), encoded later
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(cv, 0, 0, w, h); bmp = Promise.resolve(c);
    }
    // the HTML UI, cloned in this same task: for what the player asks for (F8, Report); the automatic shots stay frame-only
    // until the UI path is measured on the M1 and the iPhone (settings.shotUIAuto = true opts them in)
    const ui = want.ui !== undefined ? want.ui : (want.force || this.game.settings?.shotUIAuto) ? this.snapUI() : null;
    // a report's dump: in this same task, so it matches the picture (blocks, pose, sections, frame times)
    // (built in slices: its first slice runs here in this task, the rest between frames; meta.ms.capture = the synchronous part of this task)
    let dump = null; const dst = {}; if (want.dump) { try { dump = this.dumpAsync(dst).catch((e) => ({ v: DUMP_V, err: String(e?.message || e).slice(0, 300) })); } catch (e) { dump = { v: DUMP_V, err: String(e?.message || e).slice(0, 300) }; } }
    meta.ms = { capture: Math.round((nowMs() - tc) * 10) / 10 };
    if (want.dump) dump = Promise.resolve(dump).then((d) => { meta.ms.dumpWall = Math.round(nowMs() - tc); meta.ms.dumpSlices = dst.slices; meta.ms.dumpMaxSlice = Math.round((dst.maxSlice || 0) * 10) / 10; return d; });
    const encoded = (async () => {
      const uiP = ui ? within(renderUI(ui)) : null;   // in parallel with the frame's resize
      const src = await bmp, over = uiP ? await uiP : null;
      let blob = null;
      try { blob = await encode(src, w, h, over); }
      catch (e) { if (!over) throw e; this.uiOff = true; this.uiError = 'tainted: ' + String(e?.message || e).slice(0, 120); blob = await encode(src, w, h, null); }   // a browser that taints foreignObject: frame only from now on
      try { src.close?.(); } catch {}
      if (ui) meta.ui = { ok: !!over && !this.uiOff, ms: Math.round(ui.ms * 10) / 10, renderMs: ui.renderMs != null ? Math.round(ui.renderMs) : null, kb: ui.bytes ? Math.round(ui.bytes / 1024) : null, err: this.uiError || undefined };
      if (!blob) throw new Error('encode');
      meta.type = blob.type; meta.bytes = blob.size; return { blob, meta, dump };
    })();
    if (want.keep) { encoded.then(want.keep, () => want.keep(null)); return true; }
    this.busy = true;
    this.pending = encoded.then((x) => this.upload(this.url, x.meta, x.blob)).catch((e) => { this.failed++; this.lastError = String(e?.message || e); return false; }).finally(() => { this.busy = false; });
    return true;
  }
  async upload(url, meta, blob, tail = null) {
    try {
      let img = blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array(0);
      if (tail?.length) { const a = new Uint8Array(img.length + tail.length); a.set(img, 0); a.set(tail, img.length); img = a; }
      const body = packShot(meta, img), tu = nowMs();
      // keepalive requests share a 64 KB budget: only small bodies may use it (they then survive a page close)
      // no Content-Type: a simple request (no CORS preflight from a local copy)
      const res = await fetch(url, { method: 'POST', body, keepalive: body.length < 60000, priority: 'low' });
      this.lastUploadMs = Math.round(nowMs() - tu);
      if (!res.ok) throw new Error('http ' + res.status);
      this.sent++; this.last = meta; return true;
    } catch (e) { this.failed++; this.lastError = String(e?.message || e); return false; }
  }
  // everything a builder needs next to the picture
  state() {
    const g = this.game, pf = g.perf;
    let settings = null; try { settings = JSON.parse(JSON.stringify(g.settings || {})); } catch {}
    return { settings, perf: pf?.last || null, spikes: (pf?.spikes?.recent || []).slice(-6), errors: this.errors.slice(-ERR_KEEP),
      mode: g.player?.mode ?? null, health: g.player?.health ?? null, world: g.meta?.name ?? null, seed: g.meta?.seed ?? null, url: typeof location !== 'undefined' ? location.href : null };
  }
  // the GPU and its WebGL limits (asked once: the answers never change)
  gpuInfo() {
    if (this._gpu) return this._gpu;
    const r = this.game.renderer; let gl = null; try { gl = r?.getContext?.(); } catch {}
    if (!gl || typeof gl.getParameter !== 'function') return null;
    const P = (k) => { try { const v = gl.getParameter(gl[k]); return v && typeof v === 'object' && v.length != null ? [...v] : v; } catch { return null; } };
    let vendor = P('VENDOR'), renderer = P('RENDERER');
    try { const d = gl.getExtension('WEBGL_debug_renderer_info'); if (d) { vendor = gl.getParameter(d.UNMASKED_VENDOR_WEBGL) || vendor; renderer = gl.getParameter(d.UNMASKED_RENDERER_WEBGL) || renderer; } } catch {}
    const limits = {};
    for (const k of ['MAX_TEXTURE_IMAGE_UNITS', 'MAX_COMBINED_TEXTURE_IMAGE_UNITS', 'MAX_VERTEX_TEXTURE_IMAGE_UNITS', 'MAX_TEXTURE_SIZE', 'MAX_3D_TEXTURE_SIZE', 'MAX_ARRAY_TEXTURE_LAYERS',
      'MAX_CUBE_MAP_TEXTURE_SIZE', 'MAX_RENDERBUFFER_SIZE', 'MAX_SAMPLES', 'MAX_DRAW_BUFFERS', 'MAX_COLOR_ATTACHMENTS', 'MAX_VERTEX_ATTRIBS', 'MAX_VARYING_VECTORS', 'MAX_VARYING_COMPONENTS',
      'MAX_FRAGMENT_UNIFORM_VECTORS', 'MAX_VERTEX_UNIFORM_VECTORS', 'MAX_UNIFORM_BLOCK_SIZE', 'MAX_FRAGMENT_UNIFORM_BLOCKS', 'MAX_VERTEX_UNIFORM_BLOCKS', 'MAX_COMBINED_UNIFORM_BLOCKS',
      'MAX_VIEWPORT_DIMS', 'MAX_ELEMENT_INDEX', 'MAX_ELEMENTS_VERTICES', 'MAX_ELEMENTS_INDICES', 'MAX_TEXTURE_LOD_BIAS', 'ALIASED_POINT_SIZE_RANGE', 'ALIASED_LINE_WIDTH_RANGE', 'MAX_SERVER_WAIT_TIMEOUT']) { const v = P(k); if (v != null) limits[k] = v; }
    let ctx = null; try { ctx = gl.getContextAttributes(); } catch {}
    let ext = null; try { ext = gl.getSupportedExtensions(); } catch {}
    let prec = null; try { const f = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT); prec = f && [f.rangeMin, f.rangeMax, f.precision]; } catch {}
    return (this._gpu = { vendor, renderer, version: P('VERSION'), glsl: P('SHADING_LANGUAGE_VERSION'), webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext, limits, ctx, ext, fragHighFloat: prec,
      timerQuery: !!this.game.perf?.ext });
  }
  // memory now: JS heap, three.js renderer.info, block data and mesh pools (cheap: no pool walk)
  memNow() {
    const g = this.game, m = typeof performance !== 'undefined' && performance.memory, i = g.renderer?.info, MB = (b) => (b == null ? null : +(b / 1048576).toFixed(1));
    let wm = null; try { wm = g.world?.memory?.(); } catch {}
    return { heapMB: m ? MB(m.usedJSHeapSize) : null, heapTotalMB: m ? MB(m.totalJSHeapSize) : null, heapLimitMB: m ? MB(m.jsHeapSizeLimit) : null,
      geometries: i?.memory?.geometries ?? null, textures: i?.memory?.textures ?? null, programs: i?.programs?.length ?? null, calls: i?.render?.calls ?? null, tris: i?.render?.triangles ?? null,
      blocksMB: wm ? MB(wm.bytes) : null, poolsMB: wm ? MB(wm.meshBytes) : null, sections: wm?.sections ?? null, columns: wm?.columns ?? null, perfMem: g.perf?.last?.mem || null, devMem: typeof navigator !== 'undefined' ? navigator.deviceMemory ?? null : null };
  }
  // the column / section state within r columns of the player: one record per column, one per section it knows
  sectionState(r = SEC_R, full = true) { return runSync(this.sectionGen(r, full)); }
  *sectionGen(r = SEC_R, full = true) {
    const g = this.game, w = g.world, p = g.player?.pos; if (!w || !p) return null;
    const pcx = Math.floor(p.x) >> 4, pcz = Math.floor(p.z) >> 4, now = typeof performance !== 'undefined' ? performance.now() : 0;
    const sum = { cols: 0, ready: 0, held: 0, sent: 0, meshed: 0, visible: 0, culled: 0, fading: 0, slots: 0, needVol: 0, standIn: 0, overrides: 0, missing: 0 };
    const cols = [], standBy = new Set(); for (const v of w.standIn?.values?.() || []) standBy.add(v[0] + ',' + v[1] + ',' + v[2]);
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      yield;
      const cx = pcx + dx, cz = pcz + dz, k = cx + ',' + cz, c = w.cols?.get(k) || w.chunks?.get(k);
      if (!c) { sum.missing++; if (full) cols.push({ cx, cz, missing: true }); continue; }
      sum.cols++; if (c.ready) sum.ready++;
      const sent = new Set(c.sent || []), cys = new Set([...(c.secs?.keys?.() || []), ...sent, ...(c.has || [])]), secs = [];
      for (const cy of [...cys].sort((a, b) => a - b)) {
        const sk = cx + ',' + cz + ',' + cy, grp = w.groups?.get?.(w.regKey?.(cx, cy, cz)), sec = c.secs?.get(cy);
        const born = c.sb?.get(cy) || 0, vis = w.visAt ? w.visAt(cx, cz, cy) : null, cull = !!grp?.hid?.has?.(sk), fade = !!born && now - born * 1000 < FADE_MS, slot = c.slots?.get(cy);
        if (sec) sum.held++; if (sent.has(cy)) sum.sent++; if (c.has?.has(cy)) sum.meshed++; if (vis) sum.visible++; if (cull) sum.culled++; if (fade) sum.fading++; if (slot != null) sum.slots++;
        if (c.needVol?.has(cy)) sum.needVol++; if (standBy.has(sk)) sum.standIn++; if (w.overrides?.has(sk)) sum.overrides++;
        if (full) secs.push({ cy, held: !!sec, sent: sent.has(cy), meshed: !!c.has?.has(cy), vis, cull, fade, born: born ? Math.round(now - born * 1000) : null, slot: slot ?? null, needVol: !!c.needVol?.has(cy),
          standIn: standBy.has(sk), override: !!w.overrides?.has(sk), bytes: sec?.bytes?.() ?? null, region: grp?.key ?? null, ranges: grp?.secr?.[sk] || null });
      }
      if (full) cols.push({ cx, cz, ready: !!c.ready, early: !!c.early, band: c.band ?? null, fadeAgo: c.fadeT != null ? Math.round(now - c.fadeT) : null, jobs: c.jobs ?? null, want: c.want?.size ?? null,
        sig: typeof c.sig === 'string' ? c.sig.slice(0, 80) : null, swapQ: !!w.swapQ?.has(k), deferred: !!w.deferred?.has?.(k), secs });
    }
    return full ? { pcx, pcz, r, sum, cols } : sum;
  }
  // light context on every automatic shot: who, which build, which GPU, memory, the section summary
  light() {
    const g = this.game, gi = this.gpuInfo(), m = this.memNow();
    let sec = null; try { sec = this.sectionState(SEC_R, false); } catch {}
    return { seed: g.meta?.seed ?? null, world: g.meta?.name ?? null, gen: g.meta?.genVersion ?? null, build: g.version ?? null, sv: g.settings?.settingsV ?? null,
      gpu: gi?.renderer ? String(gi.renderer).slice(0, 120) : null, heapMB: m.heapMB, geo: m.geometries, tex: m.textures, prog: m.programs, blocksMB: m.blocksMB, poolsMB: m.poolsMB,
      ring: g.world?.rdCur ?? null, inbox: g.world?.inbox?.length ?? null, inflight: g.world?.stats?.inflight ?? null, sec, wx: g.weather?.state ?? null,
      census: (() => { try { return memCensus(g); } catch { return null; } })(), heapHist: heapHistory().slice(-40), budget: (() => { try { return g.budget?.report() ?? null; } catch { return null; } })() };   // src/budget.js: which system spent the tick   // src/memwatch.js: what grows, and the heap over the session
  }
  // the last ms of frame intervals (newest last)
  frameTimes(ms = 30000) {
    const out = []; let t = 0;
    for (let i = 1; i <= Math.min(this.ftN, FT_N) && t < ms; i++) { const v = this.ft[(this.ftN - i) % FT_N]; t += v; out.push(r1(v)); }
    return out.reverse();
  }
  // a 2R^3 block snapshot around the player (raw ids, -1 = not loaded), x then z then y (y fastest), run-length coded
  blocks(R = DUMP_R) { return runSync(this.blocksGen(R)); }
  *blocksGen(R = DUMP_R) {
    const w = this.game.world, p = this.game.player?.pos; if (!w?.getRaw || !p) return null;
    const S = 2 * R, x0 = Math.floor(p.x) - R, y0 = Math.floor(p.y) - R, z0 = Math.floor(p.z) - R, ids = {}, rle = [];
    let cur = 0, run = 0;   // run-length code and the id census built on the fly, one x slab (S*S blocks) per yield point
    for (let x = 0; x < S; x++) {
      for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) {
        const v = w.getRaw(x0 + x, y0 + y, z0 + z);
        if (run && v === cur) run++; else { if (run) rle.push(cur, run); cur = v; run = 1; }
        ids[v] = (ids[v] || 0) + 1;
      }
      yield;
    }
    if (run) rle.push(cur, run);
    return { origin: [x0, y0, z0], size: S, order: 'xzy', rle, ids };
  }
  // the player's edits within r columns (world.modified: 'dim|cx,cy,cz' -> Map(local index -> id)), flat [index, id, ...]
  edits(r = EDIT_R) {
    const w = this.game.world, p = this.game.player?.pos; if (!w?.modified || !p) return null;
    const pcx = Math.floor(p.x) >> 4, pcz = Math.floor(p.z) >> 4, out = {}; let n = 0, all = 0;
    for (const [k, m] of w.modified) {
      all++; const [d, c] = String(k).split('|'); if (+d !== w.dim || !c) continue;
      const [cx, , cz] = c.split(',').map(Number); if (Math.abs(cx - pcx) > r || Math.abs(cz - pcz) > r) continue;
      const f = []; for (const [i, id] of m) f.push(+i, id); out[k] = f; n += m.size;
    }
    return { r, cells: n, sections: Object.keys(out).length, allSections: all, mods: out };
  }
  // EVERYTHING a builder needs to rebuild the moment (report): see the file header
  dump() { return runSync(this.dumpGen()); }
  // the same dump, built in slices across tasks (the heavy parts yield); dump.ms says what each part cost
  async dumpAsync(stats = {}) { return runSliced(this.dumpGen(), { stats }); }
  *dumpGen() {
    const g = this.game, p = g.player, w = g.world, pf = g.perf, cam = g.camera, cv = g.renderer?.domElement, t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const tryv = (f) => { try { return f(); } catch (e) { return { err: String(e?.message || e).slice(0, 200) }; } };
    const pos = p?.pos, near = (e, R) => pos && e?.pos && Math.abs(e.pos.x - pos.x) <= R && Math.abs(e.pos.z - pos.z) <= R && Math.abs(e.pos.y - pos.y) <= R;
    const meta = g.meta || {}, me = this;
    const d = {
      v: DUMP_V, t: Date.now(),
      build: { ver: g.version ?? null, genVersion: meta.genVersion ?? null, settingsV: g.settings?.settingsV ?? null, script: typeof document !== 'undefined' ? document.querySelector?.('script[type=module][src]')?.src ?? null : null,
        url: typeof location !== 'undefined' ? location.href : null, boot: typeof window !== 'undefined' ? window.__ewBoot ?? null : null },
      world: { name: meta.name ?? null, seed: meta.seed ?? null, seedNum: g.seed ?? null, mode: meta.mode ?? null, cheats: meta.cheats ?? null, created: meta.created ?? null, imported: !!meta.imported, worldSpawn: meta.worldSpawn ?? null,
        flags: safeJson(() => g.flags, 8000), dim: w?.dim ?? null, time: g.time ?? null, ticks: g.ticks ?? null, daylight: g.daylight ?? null, rules: safeJson(() => g.rules, 8000), be: g.blockEntities?.size ?? null, stash: meta.stash?.length ?? null },
      weather: tryv(() => ({ state: g.weather?.state ?? null, rain: g.weather?.rain ?? null, thunder: g.weather?.thunder ?? null, moon: g.weather?.moon ?? null, sky: g.sky?.weather ? { ...g.sky.weather } : null,
        clock: safeJson(() => (g.systems || []).find((s) => s.name === 'weather')?.save?.(), 4000) })),
      camera: cam ? { pos: v3(cam.getWorldPosition ? cam.getWorldPosition(new cam.position.constructor()) : cam.position), quat: cam.quaternion ? [cam.quaternion.x, cam.quaternion.y, cam.quaternion.z, cam.quaternion.w] : null, fov: cam.fov, near: cam.near, far: cam.far, aspect: cam.aspect } : null,
      display: { cw: cv?.width ?? null, ch: cv?.height ?? null, cssW: cv?.clientWidth ?? null, cssH: cv?.clientHeight ?? null, dpr: typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : null, ratio: tryv(() => g.renderer?.getPixelRatio?.() ?? null),
        innerW: typeof innerWidth !== 'undefined' ? innerWidth : null, innerH: typeof innerHeight !== 'undefined' ? innerHeight : null, screen: typeof screen !== 'undefined' ? [screen.width, screen.height] : null, mobile: !!g.mobile },
      device: typeof navigator !== 'undefined' ? { ua: navigator.userAgent, cores: navigator.hardwareConcurrency ?? null, mem: navigator.deviceMemory ?? null, platform: navigator.platform ?? null, lang: navigator.language ?? null, webdriver: !!navigator.webdriver } : null,
      mem: tryv(() => this.memNow()),
      settings: safeJson(() => g.settings, 32000),
      ui: { open: !!g.ui?.open, screen: g.ui?.screen ? (g.ui.screen.name || g.ui.screen.constructor?.name || 'screen') : null, playing: !!g.playing },
      console: this.lines.slice(), errors: this.errors.slice(),
    };
    const slow = {   // the heavy parts, each timed on its own and separated by a yield point (dumpAsync)
      player: () => tryv(() => p && Object.assign(plain(p, new Set(['game'])), { pos: v3(p.pos), vel: v3(p.vel), yaw: p.yaw, pitch: p.pitch, mode: p.mode, flying: !!p.flying, sel: p.sel,
        held: p.held?.() ?? null, saved: safeJson(() => p.serialize?.(), 200000), fx: safeJson(() => p.fx?.serialize?.(), 8000) })),
      perf: () => tryv(() => ({ last: pf?.last || null, window: (pf?.frames || []).map(r1), gpuWindow: (pf?.gpu || []).map(r1), frames30s: this.frameTimes(30000), spikes: this.spikeLog.slice(), recent: (pf?.spikes?.recent || []).slice(),
        tracker: pf?.spikes ? { n: pf.spikes.n, causes: pf.spikes.causes, worst: pf.spikes.worst } : null, adaptive: pf?.adaptive ? { level: pf.adaptive.level, fx: pf.adaptive.fx, changes: pf.adaptive.changes, budget: pf.adaptive.budget, on: pf.adaptOn } : null,
        cap: g.pacer?.cap ?? null, boot: pf?.boot ?? null, fps: g.fps ?? null, frameCalls: pf?.frameCalls ?? null, frameTris: pf?.frameTris ?? null, tickBy: safeJson(() => g.tickBy, 4000) })),
      stream: () => tryv(() => w && ({ rd: w.rd, rdCur: w.rdCur, inbox: w.inbox?.length, out: w.out?.size, swapQ: w.swapQ?.size, deferred: w.deferred?.size, standIn: w.standIn?.size, overrides: w.overrides?.size, groups: w.groups?.size, cols: w.cols?.size, chunks: w.chunks?.size,
        lv: w.lv ? { cap: w.lv.cap, used: w.lv.next - (w.lv.free?.length || 0) } : null, workers: w.workers?.length, stats: safeJson(() => w.stats, 40000) })),
      gpu: () => tryv(() => this.gpuInfo()),
      lod: () => tryv(() => { const l = g.lod; if (!l) return null; const tiles = [];
        if (pos && l.tiles) for (const t of l.tiles.values()) { const dx = Math.max(t.x - pos.x, 0, pos.x - (t.x + t.size)), dz = Math.max(t.z - pos.z, 0, pos.z - (t.z + t.size)); if (dx * dx + dz * dz <= 384 * 384) tiles.push({ key: t.key, x: t.x, z: t.z, size: t.size, ready: !!t.ready, layer: t.layer, picked: t.used === l.sel, minY: t.minY, maxY: t.maxY, box: !!t.box }); }
        return { on: !!l.group?.visible, sel: l.sel ?? null, lastSel: l.lastSel ?? null, n: l.tiles?.size ?? null, stats: safeJson(() => l.stats, 20000), far: safeJson(() => l.far && { ...l.far.stats, pending: l.far.pending?.length }, 20000), surf: safeJson(() => l.surf?.stats, 20000), tiles: tiles.slice(0, 600) }; }),
      blockEntities: () => tryv(() => { const out = {}; let n = 0; if (!pos) return null; for (const [k, be] of g.blockEntities || []) { const m = /^(-?\d+):(-?\d+),(-?\d+),(-?\d+)$/.exec(k); if (!m || +m[1] !== w?.dim || Math.abs(+m[2] - pos.x) > 48 || Math.abs(+m[4] - pos.z) > 48 || n >= 300) continue; out[k] = safeJson(() => be, 8000); n++; } return out; }),
      entities: () => tryv(() => { const E = g.entities; if (!E) return null; const list = [];
        for (const e of E.list || []) if (near(e, ENT_R) && list.length < 300) list.push(Object.assign(plain(e, new Set(['def', 'model', 'mesh', 'id'])), { id: e.id, type: e.type, pos: v3(e.pos), vel: v3(e.vel), ai: plain(e.ai), fx: safeJson(() => e.fx?.serialize?.(), 2000) }));
        const drops = []; for (const e of E.drops || []) if (near(e, 32) && drops.length < 200) drops.push({ id: e.id ?? null, item: e.item?.id ?? e.itemId ?? null, n: e.item?.n ?? e.n ?? null, pos: v3(e.pos) });
        return { n: E.list?.length ?? 0, projectiles: E.projectiles?.length ?? 0, drops: E.drops?.length ?? 0, vehicles: E.vehicles?.length ?? 0, near: list, nearDrops: drops }; }),
      systems: () => tryv(() => { const out = {}; for (const s of g.systems || []) if (s.save && s.name !== 'weather') out[s.name] = safeJson(() => s.save(), 20000); return out; }),
    };
    const ms = { start: Math.round(nowMs() - t0) };   // the cheap parts above
    const timed = function* (name, gen) { const t = nowMs(); try { d[name] = yield* gen; } catch (e) { d[name] = { err: String(e?.message || e).slice(0, 200) }; } ms[name] = Math.round(nowMs() - t); };
    yield;
    yield* timed('sections', this.sectionGen(SEC_R, true));
    yield* timed('blocks', this.blocksGen());
    yield* timed('edits', (function* () { return tryv(() => me.edits()); })());
    for (const k of Object.keys(slow)) { yield; yield* timed(k, (function* () { return slow[k](); })()); }
    ms.console = d.console ? d.console.length : 0;   // lines kept (taking them is a slice copy, in "start")
    ms.cpu = Math.round(nowMs() - t0); d.ms = ms;
    return d;
  }
  // gzip the dump and name it first in the meta line (server/src/shots.rs reads {"dumpBytes":N at the very start)
  async packDump(dump, meta) {
    dump = await dump; if (!dump) return { meta, bytes: null };
    const T = { json: 0, gzip: 0 }, st = {}, tj = nowMs();
    let sp = await runSliced(stringifyParts(dump, null), { stats: st }), z, tg = nowMs(); T.json = Math.round(tg - tj);
    z = await gzipParts(sp.parts); T.gzip = Math.round(nowMs() - tg);
    if (z.bytes.length > 3.5e6) { dump.blocks = { dropped: 'too big', bytes: z.bytes.length }; sp = await runSliced(stringifyParts(dump, null), { stats: st }); z = await gzipParts(sp.parts); }   // never over the server's 4 MB
    const m = { dumpBytes: z.bytes.length, dumpEnc: z.enc, dumpRaw: sp.len }; for (const k in meta) if (!(k in m)) m[k] = meta[k];
    m.ms = Object.assign({}, meta.ms, T, { stringifyMaxSlice: Math.round(st.maxSlice * 10) / 10 });   // meta.ms: the cost of each step the dump itself cannot hold (json, gzip, upload)
    return { meta: m, bytes: z.bytes };
  }
  // replay (tools/replay-report.mjs, in the render service's page): put a dump's moment back - realm, pose, time,
  // weather, blocks that differ from what this build generates, the edits, the inventory and effects, the mobs.
  // Waits (up to waitMs) for the snapshot's sections to load; returns what it did.
  async restore(d, { waitMs = 8000, mobs = true } = {}) {
    const g = this.game, w = g.world, p = g.player, out = { set: 0, same: 0, unloaded: 0, edits: 0, mobs: 0, notes: [] };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (d.world?.dim != null && w.dim !== d.world.dim) { try { g.entities?.clear?.(); g.travel(null, d.world.dim); out.notes.push('travelled to dim ' + d.world.dim); } catch (e) { out.notes.push('travel failed ' + e.message); } }
    const pose = () => { const q = d.player?.pos; if (q) { p.pos.set(q[0], q[1], q[2]); p.prev?.copy?.(p.pos); } p.vel?.set?.(0, 0, 0); if (d.player?.yaw != null) p.yaw = d.player.yaw; if (d.player?.pitch != null) p.pitch = d.player.pitch; p.flying = true; p.frozen = false; };
    pose();
    if (d.world?.time != null) g.time = d.world.time;
    try {   // weather: the clock and the shown amounts (the system eases them towards the clock every tick)
      const W = (await import('./weather.js')).W, c = d.weather?.clock?.clock; if (c && W.clock?.load) W.clock.load(c); else if (c) W.pending = c;
      if (d.weather?.sky) Object.assign(W.vis, { rain: d.weather.sky.rain ?? d.weather.rain ?? 0, thunder: d.weather.sky.thunder ?? d.weather.thunder ?? 0, flash: 0 });
      if (g.sky?.weather && d.weather?.sky) Object.assign(g.sky.weather, d.weather.sky, { flash: 0 });
    } catch (e) { out.notes.push('weather ' + e.message); }
    const b = d.blocks;
    if (b?.rle) {
      const S = b.size, [x0, y0, z0] = b.origin, a = rleDecode(b.rle, S * S * S), t0 = performance.now();
      const loaded = () => { let miss = 0; for (let x = 0; x < S; x += 16) for (let z = 0; z < S; z += 16) for (let y = 0; y < S; y += 16) if (a[(x * S + z) * S + y] >= 0 && w.getRaw(x0 + x, y0 + y, z0 + z) < 0) miss++; return miss; };
      while (loaded() && performance.now() - t0 < waitMs) await sleep(100);
      const list = []; let i = 0;
      for (let x = 0; x < S; x++) for (let z = 0; z < S; z++) for (let y = 0; y < S; y++, i++) { const want = a[i]; if (want < 0) continue; const have = w.getRaw(x0 + x, y0 + y, z0 + z); if (have < 0) out.unloaded++; else if (have === want) out.same++; else list.push([x0 + x, y0 + y, z0 + z, want]); }
      if (list.length) w.setMany(list); out.set = list.length;
    }
    for (const [k, f] of Object.entries(d.edits?.mods || {})) {   // edits outside the snapshot (the snapshot already holds the ones inside)
      const [, c] = k.split('|'), [cx, cy, cz] = c.split(',').map(Number), list = [];
      for (let i = 0; i + 1 < f.length; i += 2) { const li = f[i], x = cx * 16 + (li & 15), z = cz * 16 + ((li >> 4) & 15), y = cy * 16 + (li >> 8);
        if (b?.origin && x >= b.origin[0] && x < b.origin[0] + b.size && y >= b.origin[1] && y < b.origin[1] + b.size && z >= b.origin[2] && z < b.origin[2] + b.size) continue;
        if (w.getRaw(x, y, z) !== f[i + 1]) list.push([x, y, z, f[i + 1]]); }
      if (list.length) { w.setMany(list); out.edits += list.length; }
    }
    try { const s = d.player?.saved; if (s) { if (s.inv) p.inv = JSON.parse(JSON.stringify(s.inv)); if (s.armor) p.armor = JSON.parse(JSON.stringify(s.armor)); if (s.offhand) p.offhand = JSON.parse(JSON.stringify(s.offhand)); if (s.sel != null) p.sel = s.sel; if (s.fx && p.fx?.load) p.fx.load(s.fx); } } catch (e) { out.notes.push('inventory ' + e.message); }
    if (mobs && d.entities?.near && g.entities?.spawn) {
      try { for (const e of [...g.entities.list]) if (e.pos && d.player?.pos && Math.abs(e.pos.x - d.player.pos[0]) <= ENT_R && Math.abs(e.pos.z - d.player.pos[2]) <= ENT_R) g.entities.remove(e); } catch {}   // this page's own mobs out
      for (const e of d.entities.near) { try { const n = g.entities.spawn(e.type, e.pos[0], e.pos[1], e.pos[2]); if (n) { if (e.yaw != null) n.yaw = e.yaw; if (e.health != null) n.health = e.health; out.mobs++; } } catch {} }
    }
    pose();
    out.gen = { here: g.meta?.genVersion ?? null, report: d.build?.genVersion ?? null }; if (out.gen.here !== out.gen.report) out.notes.push('GEN_VERSION differs: the snapshot holds the reported blocks, terrain beyond it is this build\'s');
    return out;
  }
  // Ctrl+B / pause menu Report: grab first, then the panel
  async openReport() {
    const g = this.game, ui = g.ui; if (this.reporting || !ui) return; this.reporting = true;
    const shotP = this.grab('report', null, true);
    try { reportPanel(this, ui, shotP); } catch (e) { this.reporting = false; throw e; }
  }
}

function reportCss() {
  if (typeof document === 'undefined' || document.getElementById('ew-report-css')) return;
  const st = document.createElement('style'); st.id = 'ew-report-css';
  st.textContent = `.ew-report{width:min(620px,92vw);box-sizing:border-box}
.ew-report .rp-thumb{display:block;width:100%;max-height:34vh;aspect-ratio:16/10;object-fit:cover;background:#120e0a;border:var(--px,2px) solid #000;margin:4px 0 6px}
.ew-report .rp-thumb.wait{display:flex;align-items:center;justify-content:center;color:var(--dim,#a89070);font-size:.85em}
.ew-report textarea{box-sizing:border-box;width:100%;height:4.6em;min-height:3em;max-height:30vh;resize:vertical;background:#1b170f;color:var(--text,#efe3cc);border:var(--px,2px) solid #000;box-shadow:inset 0 0 0 1px #6b5636;padding:6px 8px;font:inherit;font-size:.95em;outline:none}
.ew-report textarea:focus{box-shadow:inset 0 0 0 1px #c9a050}
.ew-report .rp-tags{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
.ew-report .rp-tags .btn{display:inline-block;width:auto;flex:1 1 30%;margin:0;padding-left:4px;padding-right:4px;font-size:.9em}
.ew-report .rp-tags .btn.on{background:#8a6a2a;outline:var(--px,2px) solid #f0d080}
.ew-report .rp-tags .btn.on::before{content:'\\2713  '}
.ew-report .rp-row{display:flex;gap:4px}.ew-report .rp-row .btn{flex:1;width:auto;margin:2px 0}
.ew-report .rp-note{margin-top:4px;text-align:center;color:var(--dim,#a89070);font-size:.8em}`;
  document.head.appendChild(st);
}

// the Report panel (styled with the game's own panel and button classes)
function reportPanel(shots, ui, shotP) {
  reportCss();
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const box = el('div', 'panel menu wide ew-report');
  box.appendChild(el('div', 'label center', 'Report'));
  const thumb = el('div', 'rp-thumb wait', 'capturing the view...'); box.appendChild(thumb);
  const ta = el('textarea'); ta.placeholder = "What's wrong? What did you expect?"; ta.maxLength = 4000;
  // typing must not reach the game's keys (Slash, Tab, E, numbers...); Escape closes, Ctrl/Cmd+Enter sends
  ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') done(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(true); });
  ta.addEventListener('keyup', (e) => e.stopPropagation()); ta.addEventListener('keypress', (e) => e.stopPropagation());
  box.appendChild(ta);
  const tags = new Set(), tagRow = el('div', 'rp-tags');
  for (const t of REPORT_TAGS) { const b = el('button', 'btn', t[0].toUpperCase() + t.slice(1)); b.onclick = () => { tags.has(t) ? tags.delete(t) : tags.add(t); b.classList.toggle('on', tags.has(t)); }; tagRow.appendChild(b); }
  box.appendChild(tagRow);
  const row = el('div', 'rp-row'), bSend = el('button', 'btn', 'Send'), bShot = el('button', 'btn', 'Screenshot only'), bBack = el('button', 'btn', 'Cancel');
  row.append(bSend, bShot, bBack); box.appendChild(row);
  const note = el('div', 'rp-note', 'Goes to the builders with your view, version, place, settings and frame data.'); box.appendChild(note);
  let shot = null, sending = false, url = null;
  shotP.then((x) => { shot = x; if (!box.isConnected && !thumb.isConnected) return; if (x?.blob) { url = URL.createObjectURL(x.blob); const im = el('img', 'rp-thumb'); im.src = url; im.alt = 'your view'; thumb.replaceWith(im); } else thumb.textContent = 'no picture (the report still goes)'; });
  const done = () => { shots.reporting = false; if (url) setTimeout(() => URL.revokeObjectURL(url), 1000); if (ui.screen?.el?.contains(box)) ui.close(); };
  async function send(withText) {
    if (sending) return; sending = true; bSend.disabled = bShot.disabled = true; note.textContent = 'sending...';
    const x = shot || await Promise.race([shotP, new Promise((r) => setTimeout(() => r(null), 3000))]);
    const g = shots.game, cv = g.renderer?.domElement, [w, h] = cv ? shotSize(cv.width, cv.height) : [0, 0];
    const meta = x?.meta || shots.meta({ reason: 'report' }, w, h);
    let ok;
    const sentChat = (okk) => ui.chat?.(okk ? (withText ? 'Report sent to the builders. Thank you!' : 'Screenshot sent to the builders') : 'Could not send (' + (shots.lastError || 'no picture') + ')', 'sys');
    ui.chat?.('Sending your report in the background...', 'sys'); done();   // the panel closes at once: the packing and upload run between frames
    if (withText) {
      Object.assign(meta, { reason: 'report', text: ta.value.trim().slice(0, 4000), tags: [...tags], state: shots.state() });
      if (shots.lastUploadMs != null) (meta.ms ||= {}).prevUploadMs = shots.lastUploadMs;
      const pk = await shots.packDump(x?.dump || shots.dumpAsync().catch(() => null), meta);
      ok = await shots.upload(shots.reportUrl, pk.meta, x?.blob, pk.bytes);
    }
    else { meta.reason = 'manual'; if (tags.size) meta.tags = [...tags]; ok = x?.blob ? await shots.upload(shots.url, meta, x.blob) : false; }
    sentChat(ok);
  }
  bSend.onclick = () => send(true); bShot.onclick = () => send(false); bBack.onclick = done;
  ui.show(box, { dark: true, back: done, onClose: () => { shots.reporting = false; } });
  setTimeout(() => { try { ta.focus(); } catch {} }, 30);
}

// WebP q80 where the browser can encode it, else JPEG q80 (Safari's encoder silently falls back to PNG for webp);
// over: the UI image (src/uishot.js), drawn over the frame at the same size
export async function encode(src, w, h, over = null) {
  const tries = ['image/webp', 'image/jpeg'];
  if (typeof OffscreenCanvas !== 'undefined') {
    const oc = new OffscreenCanvas(w, h), cx = oc.getContext('2d'); cx.drawImage(src, 0, 0, w, h); if (over) cx.drawImage(over, 0, 0, w, h);
    for (const type of tries) { const b = await oc.convertToBlob({ type, quality: 0.8 }); if (b && b.type === type) return b; }
    return null;
  }
  let c = src; if (!(c instanceof HTMLCanvasElement)) { c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(src, 0, 0, w, h); }
  if (over) c.getContext('2d').drawImage(over, 0, 0, w, h);
  for (const type of tries) { const b = await new Promise((r) => c.toBlob(r, type, 0.8)); if (b && b.type === type) return b; }
  return null;
}
