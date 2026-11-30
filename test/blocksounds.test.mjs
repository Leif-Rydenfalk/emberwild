// Block, step and door sounds through the real engine (Leif 2026-11-29: "why does breaking a block sound like an 808?",
// "the door doesn't always sound and the footsteps are heavily distorted"):
//   - a break / place / dig is crisp: little energy under 100 Hz, no long tail, peaks under the limiter
//   - a step peaks well under the ceiling and keeps its transient (crest), so the limiter, the tape's saturator and the
//     soft clip never work on it
//   - a door, a break, a place and a step always get a voice while the looping beds hold all they may (BED_CAP)
//   - the node renderer (audio/offline.js) models the compressors' automatic make-up gain, as Chrome does, and its
//     delay line has no stepping clicks (the 10 s hiss bursts in the reels)
// Rendered offline at 16 kHz with the recorded samples decoded by ffmpeg (the level/spectrum checks skip without it).
// node --test test/blocksounds.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OfflineAudioContext } from '../src/audio/offline.js';

const SR = 16000, HERE = dirname(fileURLToPath(import.meta.url)), SFX = resolve(HERE, '../assets/sfx');
globalThis.AudioContext = class extends OfflineAudioContext { constructor() { super({ sampleRate: SR }); } };
const { BY_NAME: B } = await import('../src/blocks.js');
const { Audio, BUDGET, HEADROOM_DB, compMakeupDb, GLUE } = await import('../src/audio.js');
const { materialSound, bodyOf, BODY, BODY_MIN_HZ } = await import('../src/audio/materials.js');
const { MATERIAL_SAMPLES } = await import('../src/audio/samples.js');
const { SAMPLED } = await import('../src/audio/sfx.js');
const { SYSTEMS } = await import('../src/registry.js');
let ffmpeg = true; try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ffmpeg = false; }

const FAMS = ['stone', 'gravel', 'planks', 'grass', 'sand', 'glass', 'wool'];
function engine({ samples = true } = {}) {
  const a = new Audio(); a.start();
  if (samples && ffmpeg) {
    const man = JSON.parse(readFileSync(resolve(SFX, 'manifest.json'))), want = new Set();
    for (const f of FAMS) for (const act of Object.values(MATERIAL_SAMPLES[f])) for (const [n] of act) want.add(n);
    for (const n of ['door_open', 'door_close']) want.add(n);
    for (const f of FAMS) for (const n of ['step_' + f, 'step_gravel', 'step_stone', 'step_wood', 'step_grass', 'step_sand', 'step_wool']) want.add(n);
    for (const name of want) { const e = man[name]; if (!e) continue; a.bank.set(name, e.files.slice(0, 2).map(f => {
      const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', resolve(SFX, f.f), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 64 << 20 });
      const d = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), b = a.ctx.createBuffer(1, d.length, SR); b.getChannelData(0).set(d); return b; })); }
  }
  const world = { dim: 0, get: (x, y) => (Math.floor(y) < 60 ? B.stone : Math.floor(y) === 60 ? B.grass : 0), skyExposed: (x, y) => y > 60 };
  const events = { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit() {} };
  const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, eye: 1.62, armor: [null, null, null, null], held: () => null, onGround: true, level: 1 };
  const game = { player, world, events, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'plains', climate: { temp: 0.6 }, h: 60 }) }, daylight: 1, time: 2000, weather: { rain: 0, thunder: 0 } };
  game.audio = a; a.attach(game); a.updateListener(game);
  return { a, game, sys: SYSTEMS.find(s => s.name === 'audio') };
}
// renders the events [name, fn] GAP s apart; per event: peak dBFS, crest dB (peak over the RMS of its loud part), sub share
function render(list, GAP = 0.7) {
  const { a, game, sys } = engine(); const ev = list.map(([n, f], i) => [1 + i * GAP, n, f]); let i = 0;
  const [L, R] = a.ctx.render(1.5 + list.length * GAP, (now) => { while (i < ev.length && ev[i][0] <= now) ev[i++][2](a); sys.tick(game); a.flush(); });
  return ev.map(([t0, name]) => {
    const i0 = Math.floor(t0 * SR), n = Math.floor(GAP * 0.95 * SR), m = new Float64Array(n); let pk = 0;
    for (let k = 0; k < n; k++) { m[k] = (L[i0 + k] + R[i0 + k]) / 2; pk = Math.max(pk, Math.abs(L[i0 + k]), Math.abs(R[i0 + k])); }
    let e = 0, eLoud = 0, nl = 0; for (let k = 0; k < n; k++) { e += m[k] * m[k]; if (Math.abs(m[k]) > pk * 0.05) { eLoud += m[k] * m[k]; nl++; } }
    // the sub share: a 2nd-order low-pass at 100 Hz, twice
    let y1 = 0, y2 = 0, s = 0; const w = 2 * Math.PI * 100 / SR, al = w / (1 + w);
    for (let k = 0; k < n; k++) { y1 += al * (m[k] - y1); y2 += al * (y1 - y2); s += y2 * y2; }
    return { name, peak: 20 * Math.log10(pk + 1e-9), crest: 20 * Math.log10(pk / Math.sqrt(eLoud / Math.max(1, nl)) + 1e-9), sub: s / (e + 1e-12) };
  });
}

test('a block body is a knock in the material register, never a sub kick', () => {
  for (const f of Object.keys(BODY)) for (const act of ['break', 'place']) { const b = bodyOf(f, act); assert.ok(b.f >= BODY_MIN_HZ, `${f} ${act} body at ${b.f} Hz`); assert.ok(b.dur <= 0.06, `${f} ${act} body ${b.dur} s`); }
});

test('the renderer has the compressors\' make-up gain (as Chrome) and the mix trims it back', () => {
  const c = new OfflineAudioContext({ sampleRate: SR }), o = c.createOscillator(), cp = c.createDynamicsCompressor(), g = c.createGain();
  o.frequency.value = 440; g.gain.value = 0.01; cp.threshold.value = -32; cp.knee.value = 16; cp.ratio.value = 2; o.connect(g); g.connect(cp); cp.connect(c.destination); o.start(0);
  const [L] = c.render(0.5); let pk = 0; for (let k = SR * 0.25; k < SR * 0.5; k++) pk = Math.max(pk, Math.abs(L[k]));
  const up = 20 * Math.log10(pk / 0.01); assert.ok(up > 6 && up < 8.5, `a quiet tone comes up ${up.toFixed(1)} dB (spec make-up of the close leveler)`);
  assert.ok(Math.abs(compMakeupDb(GLUE.threshold, GLUE.knee, GLUE.ratio) - 1.8) < 0.3 && HEADROOM_DB >= 3);
});

test('the delay line glides: a swept delay leaves a sine clean (no stepping clicks)', () => {
  const c = new OfflineAudioContext({ sampleRate: SR }), o = c.createOscillator(), d = c.createDelay(1), lfo = c.createOscillator(), lg = c.createGain();
  o.frequency.value = 200; d.delayTime.value = 0.002; lfo.frequency.value = 0.5; lg.gain.value = 0.001; lfo.connect(lg); lg.connect(d.delayTime); o.connect(d); d.connect(c.destination); o.start(0); lfo.start(0);
  const [L] = c.render(2); let hf = 0, all = 0, p = 0, pp = 0;
  for (let k = SR * 0.1; k < SR * 2; k++) { const x = L[k], h = x - 2 * p + pp; pp = p; p = x; hf += h * h; all += x * x; }   // the 2nd difference: a click is all high
  assert.ok(hf / all < 0.01, `high share ${(hf / all).toFixed(4)}`);
});

test('break, place and dig: crisp per material, no 808; steps under the ceiling with their transient', { skip: !ffmpeg && 'no ffmpeg' }, () => {
  const at = { x: 0.8, y: 62.5, z: -1.5 }, list = [];
  for (const f of FAMS) for (const act of ['break', 'place', 'dig']) list.push([act + ':' + f, (a) => materialSound(a, f, act, { pos: at, bus: 'player' })]);
  for (const f of FAMS) for (let k = 0; k < 2; k++) list.push(['step:' + f, (a) => a.footStep(f, { speed: 'walk' })]);
  list.push(['door:open', (a) => a.sfx('door', { def: { door: { open: 1 } }, pos: { x: 1.5, y: 61.5, z: -1.5 } })], ['door:close', (a) => a.sfx('door', { def: { door: { open: 0 } }, pos: { x: 1.5, y: 61.5, z: -1.5 } })]);
  const r = render(list), bad = [];
  for (const x of r) {
    const act = x.name.split(':')[0];
    if (act === 'break' || act === 'place') { if (x.sub > 0.5) bad.push(`${x.name} sub ${x.sub.toFixed(2)}`); if (x.peak > -1.5) bad.push(`${x.name} peak ${x.peak.toFixed(1)}`); }
    if (act === 'dig' && x.peak > -3) bad.push(`${x.name} peak ${x.peak.toFixed(1)} (a mining tick is light)`);
    if (act === 'step') { if (x.peak > -3) bad.push(`${x.name} peak ${x.peak.toFixed(1)}`); if (x.crest < 9) bad.push(`${x.name} crest ${x.crest.toFixed(1)}`); }
    if (act === 'door' && x.peak < -40) bad.push(`${x.name} silent`);
  }
  const mean = (k) => r.filter(x => x.name.startsWith(k)).reduce((s, x) => s + x.sub, 0) / r.filter(x => x.name.startsWith(k)).length;
  assert.ok(mean('break') < 0.3 && mean('place') < 0.3, `sub share break ${mean('break').toFixed(2)} place ${mean('place').toFixed(2)}`);
  assert.deepEqual(bad, []);
});

test('a door, a break, a place and a step always get a voice while the beds are full', () => {
  const { a } = engine({ samples: false });
  while (a.bedAlloc(1)); assert.ok(a.liveNodes() <= BUDGET);
  const P = { x: 0.8, y: 62.5, z: -1.5 }, cases = [];
  for (let round = 0; round < 3; round++) cases.push(['door', () => a.sfx('door', { def: { door: { open: round & 1 } }, pos: { x: 1.5, y: 61.5, z: -1.5 } })],
    ['break', () => materialSound(a, 'stone', 'break', { pos: P, bus: 'player' })], ['place', () => materialSound(a, 'planks', 'place', { pos: P, bus: 'player' })],
    ['step', () => a.footStep('grass', { speed: 'walk' })], ['dig', () => materialSound(a, 'stone', 'dig', { pos: P, bus: 'player' })]);
  const bad = []; let i = 0;
  a.ctx.render(0.5 + cases.length * 0.45, (now) => {
    while (i < cases.length && 0.5 + i * 0.45 <= now) { const [name, play] = cases[i++], d0 = a.drops, m0 = a.made; play();
      if (a.drops !== d0 || a.made === m0) bad.push(`${name} #${i} dropped over full beds (${a.liveNodes()} live)`); if (a.liveNodes() > BUDGET) bad.push(`${name}: ${a.liveNodes()} live`); }
  });
  assert.deepEqual(bad, []);
  void SAMPLED;
});
