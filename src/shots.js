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
// - Options "Send Screenshots" (settings.shots, on by default in this dev build) switches it all off, F8 included
export const SHOT_W = 960;
const SPIKE_MS = 100, SPIKE_GAP = 60_000;

// the request body: metadata JSON (no newlines: JSON.stringify never emits one), a newline, the image
export function packShot(meta, bytes) {
  const head = new TextEncoder().encode(JSON.stringify(meta) + '\n');
  const out = new Uint8Array(head.length + bytes.length); out.set(head, 0); out.set(bytes, head.length); return out;
}
// target size for a w x h canvas: at most SHOT_W wide, even numbers, aspect kept
export function shotSize(w, h, max = SHOT_W) { const s = Math.min(1, max / Math.max(1, w)); return [Math.max(2, Math.round(w * s / 2) * 2), Math.max(2, Math.round(h * s / 2) * 2)]; }

export class Shots {
  constructor(game, opts = {}) {
    this.game = game; this.url = opts.url || '/api/shot'; this.want = null; this.busy = false;
    this.seenSample = null; this.seenSpike = 0; this.lastSpikeShot = -1e9; this.sent = 0; this.failed = 0; this.last = null;
  }
  get on() { return this.game.settings?.shots !== false; }
  // ask for a shot of the next rendered frame (reason: 'sample' | 'spike' | 'f8' | anything)
  request(reason, extra) { if (this.on && !this.want) this.want = { reason, extra }; return this.on; }
  // in the same task as composer.render(): look for a new perf sample or spike, then grab the frame if one is wanted
  afterRender() {
    const g = this.game, pf = g.perf;
    if (!this.on) return;
    if (pf?.last && pf.last !== this.seenSample) { this.seenSample = pf.last; this.request('sample'); }
    const r = pf?.spikes?.recent, sp = r && r[r.length - 1];
    if (sp && sp.t > this.seenSpike) {
      this.seenSpike = sp.t;
      const now = performance.now();
      if (sp.ms > SPIKE_MS && now - this.lastSpikeShot > SPIKE_GAP && g.playing) { this.lastSpikeShot = now; this.want = { reason: 'spike', extra: { spike: sp } }; }
    }
    if (!this.want || this.busy || (typeof document !== 'undefined' && document.hidden)) return;
    const want = this.want; this.want = null;
    try { this.capture(want); } catch (e) { this.failed++; }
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
  // snapshot now (synchronous), resize + encode + upload later (async)
  capture(want) {
    const cv = this.game.renderer?.domElement; if (!cv || !cv.width) return false;
    const [w, h] = shotSize(cv.width, cv.height), meta = this.meta(want, w, h);
    this.busy = true;
    let bmp;
    if (typeof createImageBitmap === 'function') {
      try { bmp = createImageBitmap(cv, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }); } catch { bmp = null; }
    }
    if (!bmp) {   // no createImageBitmap resize: a small 2D copy now (one GPU blit), encoded later
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(cv, 0, 0, w, h); bmp = Promise.resolve(c);
    }
    this.pending = (async () => {
      try {
        const src = await bmp, blob = await encode(src, w, h);
        try { src.close?.(); } catch {}
        if (!blob) throw new Error('encode');
        meta.type = blob.type; meta.bytes = blob.size;
        const body = packShot(meta, new Uint8Array(await blob.arrayBuffer()));
        // keepalive requests share a 64 KB budget: only small shots may use it (they then survive a page close)
        const res = await fetch(this.url, { method: 'POST', body, keepalive: body.length < 60000, priority: 'low', headers: { 'Content-Type': 'application/octet-stream' } });
        if (!res.ok) throw new Error('http ' + res.status);
        this.sent++; this.last = meta; return true;
      } catch (e) { this.failed++; this.lastError = String(e?.message || e); return false; }
      finally { this.busy = false; }
    })();
    return true;
  }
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
