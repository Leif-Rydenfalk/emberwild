// The menu kit (Leif 2026-11-29: "refine the start menus, and menus in general. Dark fantasy. Mystery."): the pieces
// every menu screen shares, drawn as crisp pixel art at low resolution and scaled up whole (no heavy DOM effects).
//   wordmark()      EMBERWILD in hand-set pixel letters, ember-lit from below (a canvas; style.css adds the glow)
//   sealSprite(n)   a wax seal with a sigil unique to n (letters, src/reader.js)
//   loreLine(r)     a cryptic line from the world's own voice (src/lore/voice.js: whispers, inscriptions, epitaphs)
//   paintBackdrop() the title's painted night when no world wakes behind it (moon, ridges, a ruined tower, embers)
//   driftCamera()   the world behind the title turns slowly, eyes a little up to the sky; restore() puts it back
//   menuNav(root)   arrow keys / W S and a gamepad's d-pad and A / B move between a menu's plates
// Leif 2026-11-30 asked for the old plain pixel menus back: only menuNav is used now (src/ui.js); the rest is unused. Main thread only for the DOM parts.
import { WHISPERS, INSCRIPTIONS, EPITAPHS } from './lore/voice.js';

const doc = () => globalThis.document;
const canvas = (w, h) => { const c = doc().createElement('canvas'); c.width = w; c.height = h; return c; };
const rng = (seed) => { let s = (seed >>> 0) || 7; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

// ---------- the wordmark ----------
const GLYPHS = {
  E: ['#######', '##.....', '##.....', '##.....', '######.', '##.....', '##.....', '##.....', '#######'],
  M: ['##...##', '###.###', '#######', '##.#.##', '##.#.##', '##...##', '##...##', '##...##', '##...##'],
  B: ['######.', '##...##', '##...##', '##..##.', '#####..', '##..##.', '##...##', '##...##', '######.'],
  R: ['######.', '##...##', '##...##', '##..##.', '#####..', '##.##..', '##..##.', '##...##', '##...##'],
  W: ['##...##', '##...##', '##...##', '##...##', '##.#.##', '##.#.##', '#######', '###.###', '##...##'],
  I: ['######', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '######'],
  L: ['##.....', '##.....', '##.....', '##.....', '##.....', '##.....', '##.....', '##....#', '#######'],
  D: ['#####..', '##..##.', '##...##', '##...##', '##...##', '##...##', '##...##', '##..##.', '#####..'],
};
// ember ramp, top (cooled gold) to bottom (deep coal red)
const RAMP = ['#ffe9a8', '#ffd27a', '#ffb04a', '#f88a2c', '#e8661c', '#c84814', '#a0300e', '#7a1e0a', '#561206'];
export function wordmark(text = 'EMBERWILD') {
  const gl = [...text].map(ch => GLYPHS[ch]).filter(Boolean), gap = 1, pad = 2, H = 9;
  const W = gl.reduce((a, g) => a + g[0].length, 0) + gap * (gl.length - 1);
  const c = canvas(W + pad * 2, H + pad * 2 + 1), g = c.getContext('2d');
  if (!g?.fillRect) return c;
  const on = new Set(); let x0 = pad;
  for (const gg of gl) { gg.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') on.add((x0 + x) + ',' + (y + pad)); })); x0 += gg[0].length + gap; }
  const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  // the shadow a pixel down, then a coal-dark outline, then the lit letters (a few cracks in the stone)
  const r = rng(91);
  for (const k of on) { const [x, y] = k.split(',').map(Number); px(x + 1, y + 1, '#12060a'); }
  for (const k of on) { const [x, y] = k.split(',').map(Number); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!on.has((x + dx) + ',' + (y + dy))) px(x + dx, y + dy, '#1e0a08'); }
  for (const k of on) {
    const [x, y] = k.split(',').map(Number), t = y - pad;
    let col = RAMP[Math.max(0, Math.min(8, t))];
    if (!on.has(x + ',' + (y - 1))) col = t < 2 ? '#fff4d0' : '#ffd890';        // a lit top edge
    else if (r() < 0.025 && t > 2 && t < 7) col = '#6a200c';                        // a crack
    px(x, y, col);
  }
  c.className = 'wordmark'; c.setAttribute?.('aria-label', text); c.setAttribute?.('role', 'img');
  // whole-pixel scale only (crisp at any size): the largest that fits 86% of the width, at most ~820 px
  const k = Math.max(2, Math.floor(Math.min((globalThis.innerWidth || 1280) * 0.86, 820, (globalThis.innerHeight || 720) * 1.1) / c.width));
  if (c.style) { c.style.width = c.width * k + 'px'; c.style.height = c.height * k + 'px'; }
  return c;
}

// ---------- the wax seal ----------
export function sealSprite(seed = 1) {
  const N = 20, c = canvas(N, N), g = c.getContext('2d'), r = rng(seed * 2654435761);
  if (!g?.fillRect) return '';
  const rad = [], cx = 9.5, cy = 9.5;
  for (let i = 0; i < 16; i++) rad.push(7.6 + r() * 1.5);
  const edge = (a) => { const f = (a / (Math.PI * 2) * 16 + 16) % 16, i = Math.floor(f), t = f - i; return rad[i] * (1 - t) + rad[(i + 1) % 16] * t; };
  const sig = []; for (let y = 0; y < 5; y++) { const row = []; for (let x = 0; x < 3; x++) row.push(r() < 0.5); sig.push([...row, row[1], row[0]]); }
  sig[2][2] = true;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy), e = edge(Math.atan2(dy, dx));
    if (d > e) continue;
    let col = d > e - 1 ? '#4a060a' : (dx + dy < -6 ? '#c8343a' : dx + dy > 7 ? '#6e0e12' : '#9a1a20');
    if (Math.abs(d - 5.6) < 0.5) col = '#740e14';                                 // the stamped ring
    const sx = x - 7, sy = y - 7;
    if (sx >= 0 && sx < 5 && sy >= 0 && sy < 5 && sig[sy][sx]) col = '#5a080c';    // the sigil, pressed in
    else if (sx - 1 >= 0 && sx - 1 < 5 && sy - 1 >= 0 && sy - 1 < 5 && sig[sy - 1][sx - 1]) col = '#d0484c';   // its lit lip
    g.fillStyle = col; g.fillRect(x, y, 1, 1);
  }
  return c.toDataURL();
}

// ---------- the world's voice ----------
let LINES = null;
export function loreLines() {
  if (LINES) return LINES;
  const out = [];
  for (const k in WHISPERS) for (const s of WHISPERS[k]) out.push(s.replace(/^\.+|\.+$/g, '').trim());
  for (const k in INSCRIPTIONS) for (const s of INSCRIPTIONS[k]) out.push(s);
  for (const s of EPITAPHS) out.push(s);
  LINES = out.filter(s => s && s.length < 70).map(s => s[0].toUpperCase() + s.slice(1).toLowerCase().replace(/\bdawn\b/g, 'Dawn').replace(/\bhunger\b/g, 'Hunger').replace(/\bround\b/g, 'Round').replace(/\bkeepers\b/g, 'Keepers').replace(/\bquiet one\b/g, 'Quiet One'));
  return LINES;
}
export function loreLine(r = Math.random, not = null) {
  const L = loreLines(); let s = L[Math.floor(r() * L.length) % L.length];
  if (s === not && L.length > 1) s = L[(L.indexOf(s) + 1) % L.length];
  return s;
}
// a line that changes slowly: fades out, swaps, fades in; stops when the element leaves the page
export function whisper(el, every = 7000) {
  let cur = loreLine(); el.textContent = cur;
  const id = setInterval(() => {
    if (!el.isConnected && el.isConnected !== undefined) { clearInterval(id); return; }
    el.classList.add('fade');
    setTimeout(() => { cur = loreLine(Math.random, cur); el.textContent = cur; el.classList.remove('fade'); }, 900);
  }, every);
  id?.unref?.();   // (node tests: never keeps the process alive)
  return () => clearInterval(id);
}

// ---------- the painted night (no world behind the title yet) ----------
// 320 x 180, redrawn ~10 times a second for the stars and the embers only; stops when the canvas leaves the page
export function paintBackdrop(seed = 1) {
  // as tall as the screen's shape asks (a phone held upright gets a tall night, the moon and tower still in view)
  const W = 320, H = Math.max(140, Math.min(720, Math.round(W * (globalThis.innerHeight || 720) / (globalThis.innerWidth || 1280))));
  const c = canvas(W, H), g = c.getContext('2d'); c.className = 'title-paint';
  if (!g?.fillRect || typeof requestAnimationFrame === 'undefined') return c;
  const r = rng(seed), base = canvas(W, H), b = base.getContext('2d');
  // sky: night overhead, a bruised ember dusk at the horizon
  const sky = b.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#05040a'); sky.addColorStop(0.45, '#120c22'); sky.addColorStop(0.72, '#2a1428'); sky.addColorStop(0.86, '#5a2420'); sky.addColorStop(1, '#1a0a0c');
  b.fillStyle = sky; b.fillRect(0, 0, W, H);
  // the moon: pale, a cold halo, three old scars
  const hz = Math.round(H * 0.68), mx = 272, my = Math.round(H * 0.13);   // horizon, moon
  for (let rr = 30; rr > 9; rr -= 3) { b.fillStyle = `rgba(170,180,220,${0.018 * (30 - rr) / 3})`; b.beginPath(); b.arc(mx, my, rr, 0, 7); b.fill(); }
  for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) { const d = Math.hypot(x, y); if (d > 8.6) continue; b.fillStyle = d > 7.6 ? '#9aa0b8' : (x + y > 4 ? '#b8bccc' : '#dcdde6'); b.fillRect(mx + x, my + y, 1, 1); }
  for (const [x, y, s] of [[-3, -2, 2], [2, 3, 1], [3, -4, 1]]) { b.fillStyle = '#a8acbe'; b.fillRect(mx + x, my + y, s + 1, s); }
  // ridges: three layers, darker and nearer
  const ridge = (y0, amp, col, f) => { b.fillStyle = col; let h = 0; for (let x = 0; x < W; x++) { h = Math.sin(x * f + y0) * amp * 0.6 + Math.sin(x * f * 2.7 + y0 * 3) * amp * 0.3 + Math.sin(x * f * 7.1) * amp * 0.1; b.fillRect(x, Math.round(y0 + h), 1, H); } };
  ridge(hz, 14, '#1c1226', 0.021); ridge(hz + 14, 10, '#130c1a', 0.033);
  // the ruined tower on the near rise, one window still lit
  const ty = hz - 24, tx = 54;
  b.fillStyle = '#0a0610'; b.fillRect(tx, ty, 12, 60); b.fillRect(tx - 2, ty - 2, 3, 4); b.fillRect(tx + 5, ty - 5, 3, 7); b.fillRect(tx + 10, ty - 1, 3, 3); b.fillRect(tx - 4, ty + 52, 20, 10);
  b.fillStyle = '#ffb04a'; b.fillRect(tx + 5, ty + 14, 2, 3); b.fillStyle = 'rgba(255,150,60,0.25)'; b.fillRect(tx + 3, ty + 12, 6, 7);
  ridge(hz + 30, 7, '#08050c', 0.05);
  const stars = []; for (let i = 0; i < Math.round(90 * H / 180); i++) stars.push([Math.floor(r() * W), Math.floor(r() * (hz - 12)), r(), r() < 0.12]);
  const top = hz - 30, embers = []; for (let i = 0; i < 26; i++) embers.push([r() * W, H - r() * (H - top), 0.15 + r() * 0.35, r() * 6]);
  let last = 0, t = 0;
  const draw = (now) => {
    if (c.isConnected === false) return;
    requestAnimationFrame(draw);
    if (now - last < 100 || c.classList.contains('gone')) return; last = now; t += 0.1;
    g.drawImage(base, 0, 0);
    for (const [x, y, p, big] of stars) { const a = 0.35 + 0.65 * Math.abs(Math.sin(t * (0.4 + p) + p * 9)); if (Math.hypot(x - mx, y - my) < 14) continue; g.fillStyle = `rgba(220,215,255,${(a * (big ? 1 : 0.6)).toFixed(2)})`; g.fillRect(x, y, 1, 1); if (big && a > 0.9) { g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3); } }
    for (const e of embers) { e[1] -= e[2]; e[0] += Math.sin(t + e[3]) * 0.25; if (e[1] < top) { e[1] = H - 2; e[0] = r() * W; } const a = Math.max(0, Math.min(1, (e[1] - top) / 60)); g.fillStyle = `rgba(255,${120 + (e[3] * 15 | 0)},40,${a.toFixed(2)})`; g.fillRect(e[0] | 0, e[1] | 0, 1, 1); }
  };
  g.drawImage(base, 0, 0); requestAnimationFrame(draw);
  return c;
}

// ---------- the world behind the title: a slow turn, eyes up ----------
export function driftCamera(game, active) {
  const p = game?.player; if (!p || typeof requestAnimationFrame === 'undefined') return () => {};
  const yaw0 = p.yaw, pitch0 = p.pitch; let last = 0, stopped = false;
  const step = (now) => {
    if (stopped || !active()) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    p.yaw += dt * 0.035; p.pitch += (0.12 - p.pitch) * Math.min(1, dt * 0.5);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return () => { if (stopped) return; stopped = true; p.yaw = yaw0; p.pitch = pitch0; };
}

// ---------- keyboard and gamepad between a menu's plates ----------
const FOCUS = 'button:not([disabled]), input:not([type=hidden]), [tabindex="0"]';
export function menuNav(root, ui, { cols = 1 } = {}) {
  if (!root?.querySelectorAll || typeof globalThis.addEventListener !== 'function') return () => {};
  const items = () => [...root.querySelectorAll(FOCUS)].filter(e => e.offsetParent !== null || e.getClientRects?.().length);
  const move = (d) => {
    const L = items(); if (!L.length) return;
    const i = L.indexOf(doc().activeElement);
    const n = i < 0 ? (d > 0 ? 0 : L.length - 1) : (i + d * cols + L.length) % L.length;
    L[n].focus?.({ preventScroll: false }); L[n].scrollIntoView?.({ block: 'nearest' });
  };
  const onKey = (e) => {
    if (!root.isConnected) { off(); return; }
    const a = doc().activeElement, typing = a && (a.tagName === 'INPUT' && a.type !== 'range' || a.tagName === 'TEXTAREA');
    if (typing) return;
    if (e.code === 'ArrowDown' || e.code === 'KeyS' && !e.ctrlKey && !e.metaKey) { move(1); e.preventDefault?.(); }
    else if (e.code === 'ArrowUp' || e.code === 'KeyW' && !e.ctrlKey && !e.metaKey) { move(-1); e.preventDefault?.(); }
  };
  globalThis.addEventListener('keydown', onKey, true);
  // the pad: d-pad / left stick up and down move, A presses, B steps back, left / right nudge a slider
  let prev = {}, raf = 0, held = 0;
  const poll = (now) => {
    if (!root.isConnected) { off(); return; }
    raf = requestAnimationFrame(poll);
    const gp = [...(navigator.getGamepads?.() || [])].find(x => x && x.connected !== false && x.mapping !== 'xr-standard'); if (!gp) return;
    const b = i => !!gp.buttons[i]?.pressed, ly = gp.axes[1] || 0, lx = gp.axes[0] || 0;
    const s = { up: b(12) || ly < -0.6, down: b(13) || ly > 0.6, left: b(14) || lx < -0.6, right: b(15) || lx > 0.6, A: b(0), B: b(1) };
    const edge = k => s[k] && !prev[k], rep = k => s[k] && now - held > 180;
    if (edge('down') || (s.down && rep('down'))) { move(1); held = now; }
    else if (edge('up') || (s.up && rep('up'))) { move(-1); held = now; }
    const a = doc().activeElement;
    if ((s.left || s.right) && a?.type === 'range' && (edge('left') || edge('right') || now - held > 120)) { const st = +a.step || 1; a.value = +a.value + (s.right ? st : -st); a.dispatchEvent(new Event('input', { bubbles: true })); a.dispatchEvent(new Event('change', { bubbles: true })); held = now; }
    if (edge('A')) { if (a && root.contains(a)) a.click?.(); else move(1); }
    if (edge('B')) ui?.escape?.();
    prev = s;
  };
  if (typeof requestAnimationFrame !== 'undefined' && globalThis.navigator?.getGamepads) raf = requestAnimationFrame(poll);
  let done = false;
  function off() { if (done) return; done = true; globalThis.removeEventListener?.('keydown', onKey, true); if (raf) cancelAnimationFrame(raf); }
  return off;
}

// ---------- the kit's pixel frames (CSS custom properties, painted once) ----------
// --k-gothic  18 x 18, slice 6: an iron band with riveted corner caps and a spike toward the middle (menu panels)
// --k-plate   15 x 15, slice 3: a dark iron rim, a rivet in each corner (buttons: carved plates)
// --k-leather 18 x 18, slice 6: a book's leather, a stitched seam, gilt corner caps (books, the Book of Works)
// --k-sigil   13 x 13: the menus' small mark (an eye in a ring, a spine of runes)
function spriteURL(N, M, rule) {
  const c = canvas(N, M), g = c.getContext('2d'); if (!g?.fillRect) return '';
  for (let y = 0; y < M; y++) for (let x = 0; x < N; x++) { const col = rule(x, y); if (col) { g.fillStyle = col; g.fillRect(x, y, 1, 1); } }
  return c.toDataURL();
}
const edgeOf = (N, x, y) => { const cx = Math.min(x, N - 1 - x), cy = Math.min(y, N - 1 - y); return { cx, cy, e: Math.min(cx, cy), lit: (cy <= cx && y < N / 2) || (cx <= cy && x < N / 2) }; };
export const KIT = {
  gothic: () => spriteURL(18, 18, (x, y) => {
    const { cx, cy, e, lit } = edgeOf(18, x, y);
    if (cx < 6 && cy < 6) {
      if (cx === 2 && cy === 2) return '#e4e0ee';
      if ((cx === 3 && cy === 2) || (cx === 2 && cy === 3)) return '#9a96aa';
      if (cx === 3 && cy === 3) return '#2a2632';
      if (cx <= 4 && cy <= 4) return e === 0 ? '#000' : (cx === 4 || cy === 4) ? '#1c1922' : (lit ? '#6e6a7e' : '#4a4658');
      if (cx === 5 && cy === 5) return '#5e5a6e';
    }
    if (e === 0) return '#000';
    if (e === 1) return lit ? '#6a6678' : '#2e2a36';
    if (e === 2) return '#46424f';
    if (e === 3) return '#121016';
    return null;
  }),
  plate: () => spriteURL(15, 15, (x, y) => {
    const { cx, cy, e, lit } = edgeOf(15, x, y);
    if (cx === 1 && cy === 1) return '#d8d4e2';
    if (e === 0) return '#050407';
    if (e === 1) return lit ? '#5e5a6a' : '#24212a';
    if (e === 2) return lit ? '#3c3846' : '#2c2834';
    return null;
  }),
  leather: () => spriteURL(18, 18, (x, y) => {
    const { cx, cy, e, lit } = edgeOf(18, x, y);
    if (cx < 5 && cy < 5) {
      if (cx === 2 && cy === 2) return '#fff0b0';
      if (e === 0) return '#140804';
      if (cx <= 3 && cy <= 3) return lit ? '#e0b050' : '#a07020';
      if (cx === 4 && cy === 4) return '#6a4410';
    }
    if (e === 0) return '#140804';
    if (e === 1) return lit ? '#6a3a22' : '#3a1c10';
    if (e === 3) return (x + y) % 3 === 0 ? '#2a140a' : '#9a6a40';   // the stitches
    if (e <= 5) return e === 2 ? '#4e2a18' : '#44241a';
    return null;
  }),
  sigil: () => spriteURL(13, 13, (x, y) => {
    const dx = x - 6, dy = y - 6, d = Math.hypot(dx, dy);
    if (Math.abs(d - 5.6) < 0.6) return y < 6 ? '#c89850' : '#8a6024';                 // the ring
    if (Math.abs(dy) <= 1 && Math.abs(dx) <= 3 - Math.abs(dy) * 1.5 + 0.5) return dy === 0 && Math.abs(dx) <= 1 ? (dx === 0 ? '#ff7a2a' : '#1a0a06') : '#e8d8b0';   // the eye
    if (dx === 0 && (y <= 1 || y >= 11)) return '#c89850';                                   // the spine
    return null;
  }),
};
export function installKit() {
  const st = globalThis.document?.documentElement?.style; if (!st?.setProperty) return;
  try { for (const k in KIT) { const u = KIT[k](); if (u) st.setProperty('--k-' + k, `url("${u}")`); } } catch {}
}
// not installed (Leif 2026-11-30: "No UI. No image. No graphics. Just pixelated text buttons"): the menus are plain again;
// only menuNav (keyboard / gamepad between buttons) is used, by src/ui.js. The painted pieces stay here, unused.
