// The interface and moment sounds (src/audio/moments.js; Leif 2026-11-29: "retro and better, with more reverb, and swell
// up and sound like heaven and hell mixed"): every one renders clean, small ones stay short and tactile, big ones
// swell and bloom, levels sit under the foreground target and the limiter, the game's UI names all have one, a
// fight halves the blooms, the title loop has no seam, and the hooks (toasts, pledges, the first omen) fire.
import test from 'node:test';
import assert from 'node:assert/strict';
import './fakeaudio.mjs';
import { Audio, BUS } from '../src/audio.js';
import { MOMENTS, MOMENT_NAMES, renderMoment, renderTitle, isBig, SR, TITLE } from '../src/audio/moments.js';

const dB = (x) => 20 * Math.log10(Math.max(1e-9, x));
const OUT = 0.7 * 1.5;   // the master at the default volume (0.7) x the make-up (audio.js MAKEUP)
const CASES = [...MOMENT_NAMES.filter(n => !MOMENTS[n].alias).map(n => [n, {}]), ['level', { size: 5 }], ['ui_toggle', { on: true }], ['tier', { tier: 4 }]];
function loudest(r) { const w = Math.round(0.05 * SR); let best = 0, at = 0; for (let i = 0; i + w < r.n; i += w) { let e = 0; for (let j = i; j < i + w; j++) e += r.L[j] * r.L[j] + r.R[j] * r.R[j]; if (e > best) { best = e; at = i / SR; } } return at; }
const rms = (r) => { let s = 0; for (let i = 0; i < r.n; i++) s += (r.L[i] * r.L[i] + r.R[i] * r.R[i]) / 2; return Math.sqrt(s / r.n); };

test('every moment renders clean: finite, normalised, small ones short and tactile, big ones swell and bloom', () => {
  const rows = [];
  for (const [n, o] of CASES) {
    const r = renderMoment(n, o, 0), big = isBig(n, o), len = r.n / SR, at = loudest(r);
    let pk = 0; for (let i = 0; i < r.n; i++) { assert.ok(Number.isFinite(r.L[i]) && Number.isFinite(r.R[i]), n + ' finite'); pk = Math.max(pk, Math.abs(r.L[i]), Math.abs(r.R[i])); }
    assert.ok(Math.abs(pk - 1) < 1e-3, `${n}: normalised (${pk})`);
    if (big) { assert.ok(at >= 0.4, `${n}: swells (loudest at ${at.toFixed(2)} s)`); assert.ok(len >= 3 && len <= 10, `${n}: blooms 3-10 s with its tail (${len.toFixed(1)})`); }
    else if (!/^(level|book_open|letter)$/.test(n)) { assert.ok(at <= 0.25, `${n}: tactile, loudest at once (${at.toFixed(2)} s)`); assert.ok(len <= 2.6, `${n}: short (${len.toFixed(1)} s)`); }
    // stereo from the hall and room (never a mono point), DC-free
    let dc = 0, side = 0; for (let i = 0; i < r.n; i++) { dc += r.L[i] + r.R[i]; side += Math.abs(r.L[i] - r.R[i]); }
    assert.ok(Math.abs(dc / r.n) < 0.01, n + ' no DC'); assert.ok(side / r.n > 1e-4, n + ' has width');
    rows.push(`${(n + (Object.keys(o).length ? JSON.stringify(o) : '')).padEnd(22)} ${len.toFixed(2).padStart(5)} s  loudest ${at.toFixed(2)} s  ${r.ms.toFixed(0).padStart(4)} ms`);
  }
  console.log('  ' + rows.join('\n  '));
});

test('levels: blooms peak at most -6 dBFS and small sounds well under them, all inside the -1 dBFS limiter', () => {
  const lines = [];
  for (const [n, o] of CASES) {
    const s = MOMENTS[n], r = renderMoment(n, o, 0), g = Math.min(s.vol, 0.6) * BUS.ui * OUT, pk = dB(g), lv = dB(rms(r) * g);
    if (isBig(n, o)) { assert.ok(pk <= -6 && pk >= -16, `${n}: bloom peak ${pk.toFixed(1)} dBFS`); assert.ok(lv <= -18, `${n}: bloom RMS ${lv.toFixed(1)} under the -14 foreground`); }
    else if (/^(level|book_open|letter)$/.test(n)) assert.ok(pk <= -9, `${n}: medium peak ${pk.toFixed(1)} dBFS`);
    else assert.ok(pk <= -12, `${n}: small peak ${pk.toFixed(1)} dBFS`);
    lines.push(`${n.padEnd(14)} peak ${pk.toFixed(1)} rms ${lv.toFixed(1)}`);
  }
  console.log('  ' + lines.join(' | '));
});

test('the game\'s interface names all have a moment; played through the UI bus at 2 nodes; a fight halves a bloom', () => {
  for (const n of ['ui_click', 'click', 'ui_hover', 'ui_toggle', 'slot_pick', 'slot_place', 'ui_open', 'ui_close', 'page', 'book_open', 'letter', 'toast', 'level', 'adv_task', 'adv_goal', 'adv_challenge', 'tier', 'pledge', 'unpledge', 'kingdom', 'omen', 'chapter']) assert.ok(MOMENTS[n], n);
  const a = new Audio(); a.start(); const ctx = a.ctx;
  const gains = []; const v0 = a.voice.bind(a); a.voice = (...x) => { const v = v0(...x); if (v) gains.push([x[4], v.g]); return v; };
  const made = ctx.created; a.sfx('adv_goal', {}); assert.equal(ctx.created - made, 2, 'a bloom is one buffer source and its gain');
  assert.equal(gains[0][0], 'ui'); const calm = gains[0][1];
  ctx.currentTime += 5; a.combat(); a.sfx('adv_goal', {}); assert.ok(Math.abs(gains[1][1] - calm / 2) < 1e-9, 'half level while a fight is on');
  ctx.currentTime += 5; a.sfx('ui_click', {}); a.sfx('slot_pick', { family: 'ores' }); assert.equal(gains.length, 4);
  assert.ok(a.liveNodes() <= 63);
});

test('the title loop is seamless and the toast, pledge and first-omen hooks fire', () => {
  const t = renderTitle(); assert.equal(t.n, Math.round(TITLE.sec * SR));
  let jump = 0; for (let i = 1; i < t.n; i++) jump = Math.max(jump, Math.abs(t.L[i] - t.L[i - 1]));
  assert.ok(Math.abs(t.L[0] - t.L[t.n - 1]) <= jump && Math.abs(t.R[0] - t.R[t.n - 1]) <= jump * 1.01 + 1e-6, 'no seam at the loop point');
  const a = new Audio(); a.start();
  const played = []; const p0 = a.moments.play.bind(a.moments); a.moments.play = (n, o) => { played.push(n); return p0(n, o); };
  const h = {}; const events = { on(e, f) { (h[e] ||= []).push(f); }, emit(e, ...x) { for (const f of h[e] || []) f(...x); } };
  const toasts = []; const ui = { toast: (m) => toasts.push(m), screen: { titleScreen: true } };
  const game = { events, ui, player: { pos: { x: 0, y: 64, z: 0 } }, entities: { list: [] } };
  a.attach(game);
  game.ui.toast('hello'); assert.deepEqual(toasts, ['hello'], 'the toast still shows'); assert.ok(played.includes('toast'));
  events.emit('standing', 'pledge', { sid: '1' }); events.emit('standing', 'kingdom', {}); events.emit('realm', 'omen', { lord: 0 }); events.emit('realm', 'omen', { lord: 0 });
  assert.deepEqual(played.filter(n => n !== 'toast'), ['pledge', 'kingdom', 'omen'], 'the omen moment only the first time');
  const bed0 = a.bedN; a.moments.tick(game); assert.ok(a.moments.title && a.bedN === bed0 + 2, 'the title ambience starts (2 nodes, as a bed)');
  game.ui.screen = null; a.moments.tick(game); assert.ok(a.moments.title.out, 'and fades when the title goes');
});
