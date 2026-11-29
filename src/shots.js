// Player screenshots (Leif 2026-11-29: "yes send screenshots, of course; always approve"): what the player actually
// sees on their own machine goes to the server with the frame data, so builders see Leif's real M1 view without any
// server rendering. POST /api/shot (server/src/main.rs shot_api) -> saves/shots/YYYY-MM-DD/, gallery /shots-live/,
// `node tools/lastshots.mjs [n]` copies the newest ones locally.
// - when: every perf sample (perf.js sets perf.last every 10 s), a frame spike over 100 ms (at most once a minute),
//   and F8; never while hidden, paused on a screen before play, or while the last upload is still in flight
// - how, without a hitch: game.render() calls afterRender() right after composer.render() in the same task, so the
//   drawing buffer still holds the frame (preserveDrawingBuffer stays off); createImageBitmap snapshots it at ~960 px
//   and the resize + WebP (JPEG where WebP cannot be encoded, e.g. Safari) encode run asynchronously
// - canvas only (no HUD); metadata rides in front of the image: one JSON line, "\n", then the image bytes
// - Options "Send Screenshots" (settings.shots, on by default in this dev build) switches the automatic shots off; what the
//   player asks for (F8, Ctrl+B, the pause menu's Report) always goes
// - Report (Leif 2026-11-29: "send a bug report and open a bug report menu"): Ctrl+B (Ctrl+Shift+B too) on Mac and PC, or
//   Report in the pause menu (touch): the frame is grabbed first, then a panel with the thumbnail, what's wrong, quick
//   tags, "Send" (POST /api/report: screenshot + text + tags + full state -> saves/reports/) and "Screenshot only"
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
const ERR_KEEP = 20;

export class Shots {
  constructor(game, opts = {}) {
    this.game = game; this.url = opts.url || '/api/shot'; this.reportUrl = opts.reportUrl || '/api/report'; this.want = null; this.busy = false;
    this.seenSample = null; this.seenSpike = 0; this.lastSpikeShot = -1e9; this.sent = 0; this.failed = 0; this.last = null; this.errors = [];
    if (opts.watchErrors !== false) this.watchErrors();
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
  // ask for a shot of the next rendered frame (reason: 'sample' | 'spike' | 'f8' | anything); force: the player asked
  request(reason, extra, force = false) { if ((this.on || force) && !this.want) this.want = { reason, extra, force }; return this.on || force; }
  // the next rendered frame as { blob, meta } without uploading it (reports); falls back to drawing one frame now
  grab(reason, extra) {
    return new Promise((resolve) => {
      this.want = { reason, extra, force: true, keep: resolve };
      setTimeout(() => { if (this.want?.keep === resolve) { try { this.game.composer?.render(); this.afterRender(true); } catch { this.want = null; resolve(null); } } }, 300);
    });
  }
  // in the same task as composer.render(): look for a new perf sample or spike, then grab the frame if one is wanted
  afterRender(forced = false) {
    const g = this.game, pf = g.perf;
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
    }, want.extra || {});
  }
  // snapshot now (synchronous), resize + encode later (async); then upload, or hand { blob, meta } to want.keep
  capture(want) {
    const cv = this.game.renderer?.domElement; if (!cv || !cv.width) { want.keep?.(null); return false; }
    const [w, h] = shotSize(cv.width, cv.height), meta = this.meta(want, w, h);
    let bmp;
    if (typeof createImageBitmap === 'function') {
      try { bmp = createImageBitmap(cv, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }); } catch { bmp = null; }
    }
    if (!bmp) {   // no createImageBitmap resize: a small 2D copy now (one GPU blit), encoded later
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(cv, 0, 0, w, h); bmp = Promise.resolve(c);
    }
    const encoded = (async () => {
      const src = await bmp, blob = await encode(src, w, h);
      try { src.close?.(); } catch {}
      if (!blob) throw new Error('encode');
      meta.type = blob.type; meta.bytes = blob.size; return { blob, meta };
    })();
    if (want.keep) { encoded.then(want.keep, () => want.keep(null)); return true; }
    this.busy = true;
    this.pending = encoded.then((x) => this.upload(this.url, x.meta, x.blob)).catch((e) => { this.failed++; this.lastError = String(e?.message || e); return false; }).finally(() => { this.busy = false; });
    return true;
  }
  async upload(url, meta, blob) {
    try {
      const img = blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array(0), body = packShot(meta, img);
      // keepalive requests share a 64 KB budget: only small bodies may use it (they then survive a page close)
      // no Content-Type: a simple request (no CORS preflight from a local copy)
      const res = await fetch(url, { method: 'POST', body, keepalive: body.length < 60000, priority: 'low' });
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
  // Ctrl+B / pause menu Report: grab first, then the panel
  async openReport() {
    const g = this.game, ui = g.ui; if (this.reporting || !ui) return; this.reporting = true;
    const shotP = this.grab('report');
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
    if (withText) { Object.assign(meta, { reason: 'report', text: ta.value.trim().slice(0, 4000), tags: [...tags], state: shots.state() }); ok = await shots.upload(shots.reportUrl, meta, x?.blob); }
    else { meta.reason = 'manual'; if (tags.size) meta.tags = [...tags]; ok = x?.blob ? await shots.upload(shots.url, meta, x.blob) : false; }
    ui.chat?.(ok ? (withText ? 'Report sent to the builders. Thank you!' : 'Screenshot sent to the builders') : 'Could not send (' + (shots.lastError || 'no picture') + ')', 'sys');
    done();
  }
  bSend.onclick = () => send(true); bShot.onclick = () => send(false); bBack.onclick = done;
  ui.show(box, { dark: true, back: done, onClose: () => { shots.reporting = false; } });
  setTimeout(() => { try { ta.focus(); } catch {} }, 30);
}

// WebP q80 where the browser can encode it, else JPEG q80 (Safari's encoder silently falls back to PNG for webp)
async function encode(src, w, h) {
  const tries = ['image/webp', 'image/jpeg'];
  if (typeof OffscreenCanvas !== 'undefined') {
    const oc = new OffscreenCanvas(w, h), cx = oc.getContext('2d'); cx.drawImage(src, 0, 0, w, h);
    for (const type of tries) { const b = await oc.convertToBlob({ type, quality: 0.8 }); if (b && b.type === type) return b; }
    return null;
  }
  let c = src; if (!(c instanceof HTMLCanvasElement)) { c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(src, 0, 0, w, h); }
  for (const type of tries) { const b = await new Promise((r) => c.toBlob(r, type, 0.8)); if (b && b.type === type) return b; }
  return null;
}
