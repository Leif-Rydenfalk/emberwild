// Phones and tablets as first-class targets: device detection, the mobile quality profile, WebGL2 /
// iOS Safari compatibility, a 30/60 frame cap governor, memory caps, fullscreen / home-screen install,
// and the touch layer (src/touch.js). Imported by main.js before the Game is built.
//
// Knobs the adaptive quality (perf.js) can tune at runtime live on game.mobile:
//   scale (renderer pixel ratio, CSS px; dpr is never used), rd, cloudSteps, particles, post, cap.
// Boot-time caps (read once): workers, lodWorkers, lodRange, lodLayers, maxSecs.
import { autoGui, FrameGovernor } from './touchmath.js';
import { BY_NAME } from './blocks.js';
import { TouchControls } from './touch.js';

// ---------- detection ----------
export function detectDevice(nav = globalThis.navigator, win = globalThis) {
  const ua = nav?.userAgent || '', tp = nav?.maxTouchPoints || 0;
  const mm = (q) => { try { return !!win.matchMedia?.(q).matches; } catch { return false; } };
  const iPadOS = /Macintosh/.test(ua) && tp > 1;          // iPadOS 13+ asks for the desktop site: a "Mac" with touch
  const iOS = /iPhone|iPad|iPod/.test(ua) || iPadOS;
  const android = /Android/.test(ua);
  const coarse = mm('(pointer: coarse)'), fine = mm('(any-pointer: fine)') && !coarse;
  let q = null; try { q = new URLSearchParams(win.location?.search || ''); } catch {}
  const force = q?.get('touch');
  const touch = force === '1' ? true : force === '0' ? false : (iOS || android || (coarse && tp > 0 && !fine));
  const sw = win.screen?.width || 0, sh = win.screen?.height || 0;
  const short = Math.min(sw, sh) || Math.min(win.innerWidth || 0, win.innerHeight || 0);
  const kind = !touch ? 'desktop' : (/iPad/.test(ua) || iPadOS || short >= 600) ? 'tablet' : 'phone';
  return { touch, kind, iOS, iPadOS, android, cores: nav?.hardwareConcurrency || 4, mem: nav?.deviceMemory || 0, standalone: mm('(display-mode: standalone)') || !!nav?.standalone };
}

// ---------- quality profile ----------
// scale is the renderer pixel ratio relative to CSS px (dpr deliberately ignored: retina is 3x the pixels)
export const PROFILES = {
  phone: { scale: 0.65, rd: 4, bloom: 0, clouds: true, cloudSteps: 8, particles: 1200, post: false, cap: 30,
    workers: 2, lodWorkers: 1, lodRange: 4096, lodLayers: 64, maxSecs: 2500 },
  tablet: { scale: 0.8, rd: 5, bloom: 0, clouds: true, cloudSteps: 12, particles: 2000, post: false, cap: 60,
    workers: 3, lodWorkers: 1, lodRange: 8192, lodLayers: 96, maxSecs: 4000 },
};
export const PROFILE_VERSION = 1;
export function mobileProfile(dev) {
  if (!dev?.touch) return null;
  const p = Object.assign({}, PROFILES[dev.kind] || PROFILES.phone);
  if (dev.cores <= 4) p.workers = 2;                     // iOS reports 2-4; never starve the main thread
  if (dev.mem && dev.mem <= 3) { p.maxSecs = Math.min(p.maxSecs, 2000); p.lodLayers = 48; p.rd = Math.min(p.rd, 4); }
  return Object.assign(p, { kind: dev.kind, iOS: dev.iOS, touch: true });
}
// first run on this device (or a newer profile): mobile defaults replace the desktop ones; later the
// player's own choices stand
export function applyMobileProfile(settings, prof) {
  if (!prof) return settings;
  // graphics: the device profile on every load (no graphics settings: Leif 2026-11-29); controls only on a first run
  Object.assign(settings, { scale: prof.scale, rd: prof.rd, bloom: prof.bloom, clouds: prof.clouds, post: prof.post, fcap: 0 });
  if (settings.mprof !== PROFILE_VERSION) {
    Object.assign(settings, { gui: 0, tsens: 1, taim: false, mprof: PROFILE_VERSION });
  }
  settings.rd = Math.min(settings.rd, 8);
  return settings;
}

export const DEVICE = typeof navigator !== 'undefined' ? detectDevice() : { touch: false, kind: 'desktop' };
export const MOBILE = mobileProfile(DEVICE);

// ---------- compatibility (runs on import, before the renderer exists) ----------
function fatal(glyph, why) {
  const b = document.getElementById('boot');
  if (b) { b.classList.remove('done'); b.innerHTML = `<div class="b-fatal" title="${why}">${glyph}</div>`; }
  console.log('EW-ERROR', why);
}
export const GL = (() => {
  if (typeof document === 'undefined') return null;
  if (!document.exitPointerLock) document.exitPointerLock = () => {};   // iOS Safari: no Pointer Lock API at all
  const c = document.createElement('canvas');
  let gl = null; try { gl = c.getContext('webgl2'); } catch {}
  // Chrome turns WebGL off after its GPU process crashed a few times; a full quit (Cmd+Q / close all windows) brings it back
  if (!gl) {
    fatal('&#9888;', 'WebGL 2 is not available in this browser');
    const b = document.getElementById('boot');
    if (b) b.insertAdjacentHTML('beforeend', '<div class="b-fatal-help" style="max-width:34em;margin:1em auto;font:15px/1.5 var(--font,monospace);color:#ddd;text-align:center">The browser has switched its 3D graphics off, usually after the graphics process crashed.<br>Quit the browser completely (Cmd+Q on a Mac, or close every window) and open the game again.<br>If it still fails, open <b>chrome://gpu</b> and check that WebGL2 is hardware accelerated.<br><button onclick="location.reload()" style="margin-top:.8em;padding:.4em 1.2em">Try again</button></div>');
    throw new Error('EW: no WebGL2');
  }
  const info = {
    colorFloat: !!gl.getExtension('EXT_color_buffer_float'), colorHalf: !!gl.getExtension('EXT_color_buffer_half_float') || !!gl.getExtension('EXT_color_buffer_float'),
    timer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
    max3D: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE), maxLayers: gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS), maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    highp: (gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision || 0) >= 23,
  };
  gl.getExtension('WEBGL_lose_context')?.loseContext();   // iOS keeps few live contexts: give this probe back
  return info;
})();

// ---------- install ----------
export function installMobile(game) {
  const M = game.mobile;
  const T = game.THREE;
  // render targets: 8-bit when half-float colour buffers are missing (or always on mobile: half the bandwidth;
  // outputColorSpace is linear-as-display, so 8 bits is what reaches the screen anyway)
  if (M || !GL?.colorHalf) {
    const rts = [game.composer.renderTarget1, game.composer.renderTarget2, game.bloom?.renderTargetBright, ...(game.bloom?.renderTargetsHorizontal || []), ...(game.bloom?.renderTargetsVertical || [])];
    for (const rt of rts) if (rt?.texture && rt.texture.type !== T.UnsignedByteType) { rt.texture.type = T.UnsignedByteType; rt.dispose(); }
  }
  if (!M) return;
  document.body.classList.add('touch', 'dev-' + M.kind);
  // settings: wrap applySettings (owned by main.js) and add the mobile knobs after it
  const base = game.applySettings.bind(game);
  game.applySettings = function () {
    base();
    const s = this.settings;
    M.post = !!s.post;
    if (this.post?.pass) this.post.pass.enabled = M.post;
    if (this.bloom && !this.bloom.enabled) for (const rt of [this.bloom.renderTargetBright, ...(this.bloom.renderTargetsHorizontal || []), ...(this.bloom.renderTargetsVertical || [])]) rt?.dispose();   // free bloom memory while off
    if (this.particles) this.particles.max = Math.min(this.particles.pos.length / 3, M.particles);
    guiNow();
    gov.auto = !s.fcap; if (s.fcap) gov.cap = s.fcap;
    this.touch?.syncAim?.();
  };
  // adaptive quality (perf.js -> applyQuality) runs on top: mobile ceilings for cloud work and god-ray taps
  const aq = game.applyQuality?.bind(game);
  if (aq) game.applyQuality = function () {
    aq();
    const u = this.sky?.u; if (u?.cloudSteps) u.cloudSteps.value = Math.min(u.cloudSteps.value, M.cloudSteps);
    if (this.sky) this.sky.cloudScale = Math.min(this.sky.cloudScale ?? 0.5, M.kind === 'phone' ? 0.25 : 0.33);
    if (this.post?.u?.rays) this.post.u.rays.value = Math.min(this.post.u.rays.value, 6);
  };
  // perf.js Adaptive judges frames against 60 Hz; under a 30 fps cap a frame is measured against its own budget
  const ad = game.perf?.adaptive;
  if (ad?.push) { const push = ad.push.bind(ad); ad.push = (f, w) => push(f * (gov.cap / 60), w); }
  const guiNow = () => { const s = game.settings; document.documentElement.style.setProperty('--gui', s.gui ? s.gui : autoGui(innerWidth, innerHeight)); };
  addEventListener('resize', guiNow);
  addEventListener('orientationchange', () => setTimeout(() => { game.resize(); guiNow(); }, 250));
  // frame cap: 30 or 60, fixed or adaptive (thermal and battery: a hot or tired device takes longer per frame)
  const gov = M.gov = new FrameGovernor({ cap: M.cap, auto: !game.settings.fcap });
  const frame = game.frame;
  let lastRun = 0;
  game.frame = function (t) {
    const budget = 1000 / gov.cap;
    if (t - lastRun < budget - 4) { requestAnimationFrame(t2 => this.frame(t2)); return; }   // skip this vsync
    const iv = lastRun ? t - lastRun : budget; lastRun = t;
    const t0 = performance.now();
    frame.call(this, t);
    const work = performance.now() - t0, gpu = this.perf?.gpu?.[this.perf.gpu.length - 1] || 0;
    // at 60: vsync interval shows GPU overrun too; at 30: CPU work (and GPU time where the browser reports it)
    gov.sample(gov.cap === 60 ? Math.max(work, iv - 16.7 > 3 ? iv : 0) : Math.max(work, gpu), t);
    M.capNow = gov.cap;
  };
  battery(gov);
  // pause and save when the app goes to the background (iOS may kill the tab there)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.playing) { game.saveWorld(); if (!game.ui.open && !game.ui.chatOpen) game.ui.pause(); }
  });
  // no page scroll, zoom, selection or callouts outside scrollable panels
  const scrollable = (t) => t?.closest?.('.panel, .recipe-book, .chat .log, .adv-tree, input');
  document.addEventListener('touchmove', e => { if (!scrollable(e.target)) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
  document.addEventListener('selectstart', e => { if (!e.target.closest?.('input')) e.preventDefault(); });
  // audio unlock: iOS resumes an AudioContext only inside touchend/click
  const unlock = () => game.audio.start();
  for (const ev of ['touchend', 'click']) document.addEventListener(ev, unlock, { capture: true, passive: true });
  game.mobileFullscreen = () => fullscreen(game);
  game.touch = new TouchControls(game);
  if (M.iOS && !document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen) game.touch.btn.full.classList.add('a2hs');
  if (DEVICE.standalone) game.touch.btn.full.style.display = 'none';
  homeIcons(game);
  game.applySettings();
}

function battery(gov) {
  navigator.getBattery?.().then(b => {
    const f = () => { gov.lowPower = !b.charging && b.level < 0.2; if (gov.lowPower && gov.auto) gov.cap = 30; };
    b.addEventListener('levelchange', f); b.addEventListener('chargingchange', f); f();
  }).catch(() => {});
  // the governor would climb back to 60 on a low battery: hold it at 30
  const sample = gov.sample.bind(gov);
  gov.sample = (w, t) => (gov.lowPower && gov.auto ? (gov.cap = 30) : sample(w, t));
}

async function fullscreen(game) {
  const d = document.documentElement, req = d.requestFullscreen || d.webkitRequestFullscreen;
  if (!req) { a2hsHint(); return; }
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else { await req.call(d, { navigationUI: 'hide' }); await screen.orientation?.lock?.('landscape').catch(() => {}); }
  } catch {}
  setTimeout(() => game.resize(), 300);
}
// iPhone Safari has no element fullscreen: show the add-to-home-screen gesture as glyphs (share box, then plus)
function a2hsHint() {
  let h = document.querySelector('.t-a2hs');
  if (!h) { h = document.createElement('div'); h.className = 't-a2hs'; h.innerHTML = '<span>&#9099;</span><span>&#10140;</span><span>&#8862;</span>'; document.body.appendChild(h); h.onclick = () => h.classList.remove('show'); }
  h.classList.add('show'); setTimeout(() => h.classList.remove('show'), 4500);
}

// home-screen icon and manifest from the block atlas (grass block, pixel-scaled on the boot background)
function homeIcons(game) {
  try {
    const src = game.ui.icon(BY_NAME.grass ?? 1);
    const img = new Image();
    img.onload = () => {
      const mk = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); g.fillStyle = '#0b0a0e'; g.fillRect(0, 0, n, n); g.imageSmoothingEnabled = false; const m = Math.round(n * 0.14); g.drawImage(img, m, m, n - 2 * m, n - 2 * m); return c.toDataURL('image/png'); };
      const add = (rel, href, sizes) => { const l = document.createElement('link'); l.rel = rel; l.href = href; if (sizes) l.sizes = sizes; document.head.appendChild(l); };
      const i180 = mk(180), i192 = mk(192), i512 = mk(512);
      add('apple-touch-icon', i180, '180x180');
      document.querySelector('link[rel=icon]')?.setAttribute('href', mk(64));
      const man = { name: 'Emberwild', short_name: 'Emberwild', display: 'fullscreen', orientation: 'landscape', background_color: '#0b0a0e', theme_color: '#0b0a0e', start_url: location.pathname + location.search,
        icons: [{ src: i192, sizes: '192x192', type: 'image/png' }, { src: i512, sizes: '512x512', type: 'image/png' }] };
      add('manifest', URL.createObjectURL(new Blob([JSON.stringify(man)], { type: 'application/manifest+json' })));
    };
    img.src = src;
  } catch (e) { console.warn('EW mobile icons', e); }
}

// extra rows for the Options screen (ui.js settings() calls game.mobileOptions(slider, tog))
export function mobileOptions(game, slider, tog) {
  if (!game.mobile) return;
  slider('Touch Look', 'tsens', 0.2, 3, 0.05, v => Math.round(v * 100) + '%');
  // (no Frame Cap / Post FX: no graphics settings, Leif 2026-11-29; the device profile sets them)
  tog('Aim Under Finger', 'taim'); tog('Invert Look', 'tinvert');
}
