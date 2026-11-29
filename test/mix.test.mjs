// The mix (Leif 2026-11-29: "hear everything like eating and steps and breaking and animals moving around even over
// the howling wind, or it must be more nicely balanced"): in typical scenes, the nominal RMS of the bed bus (wind,
// rain, ambience loops: every bed's scheduled gain, loops normalised to -20 dBFS) against a foreground one-shot
// (a step, a bite: samples normalised to -15 dBFS active RMS), with and without the bed duck. Targets (audio.js):
// beds -26..-20 dBFS, foreground about -14 dBFS, at least 6 dB apart in every scene. Run: node test/run.mjs test/mix.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/entities.js';
import { Audio, BUDGET, BUS, BED_LIFT, DUCK_DB } from '../src/audio.js';
import { Param } from './fakeaudio.mjs';

const MAN = JSON.parse(readFileSync(new URL('../assets/sfx/manifest.json', import.meta.url)));
const dB = (x) => (x > 0 ? 20 * Math.log10(x) : -99).toFixed(1);
// the fake params remember their last target so the scheduled mix can be read
const stt = Param.prototype.setTargetAtTime; Param.prototype.setTargetAtTime = function (v, t, c) { this.target = v; return stt.call(this, v, t, c); };

function scene(name, o) {
  const a = new Audio(); a.start(); const ctx = a.ctx;
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  const under = o.underground, top = 64;
  const world = { dim: 0, get: (x, y) => (Math.floor(y) < (under ? 30 : 61) ? B.stone : under && Math.floor(y) >= 34 ? B.stone : 0), skyExposed: () => !under && !o.home, blockLightAt: () => (o.home ? 14 : under ? 0 : 15), skyLightAt: () => (under || o.home ? 0 : 15) };
  const player = { pos: { x: 0.5, y: under ? 31 : 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true, walkDist: 0 };
  const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: o.biome || 'plains', climate: { temp: 0.6 }, h: under ? 64 : 60 }) }, daylight: o.night ? 0.05 : 1, time: o.night ? 18000 : 6000, weather: { rain: o.rain || 0, thunder: o.thunder || 0 }, wind: { strength: o.wind ?? 0.6, dir: [0.8, 0.6] }, settings: { musicOn: false } };
  a.attach(game);
  for (let k = 0; k < 160; k++) { ctx.currentTime += 0.05; a.tickSystem(game); assert.ok(a.liveNodes() <= BUDGET, name + ' budget'); }
  // the beds: every scheduled gain (post lift; loops normalised to RMS 0.1)
  let sq = 0; const rows = [];
  for (const [k, b] of Object.entries(a.ambience.beds)) { const g = b.gain.gain.target ?? b.gain.gain.value; if (g > 0.002) { sq += (g * 0.1) ** 2; rows.push(`${k} ${dB(g * 0.1)}`); } }
  for (const [k, b] of a.town.beds) { const g = b.gain?.gain?.target ?? 0; if (g > 0.002) { sq += (g * 0.1) ** 2; rows.push(`town:${k} ${dB(g * 0.1)}`); } }
  const beds = Math.sqrt(sq);
  // the foreground: a step on grass and a bite, their largest sample gain (samples normalised to active RMS 0.178)
  let fg = 0; const smp = a.sample.bind(a); a.sample = (v, t, buf, s) => { fg = Math.max(fg, (s.g ?? 1) * v.g); return smp(v, t, buf, s); };
  ctx.currentTime += 1; a.step('grass'); a.play('eat'); a.mob('cow', 'idle', 3); a.duckTick();
  const fgRms = fg * 0.178, duck = Math.pow(10, -DUCK_DB / 20);
  const sep = 20 * Math.log10(fgRms / Math.max(1e-6, beds)), sepDuck = 20 * Math.log10(fgRms / Math.max(1e-6, beds * duck));
  console.log(`  ${name.padEnd(10)} beds ${dB(beds)} dBFS (${rows.join(', ')}) | foreground ${dB(fgRms)} dBFS | apart ${sep.toFixed(1)} dB, ${sepDuck.toFixed(1)} dB under the duck`);
  return { beds, fgRms, sep, sepDuck, ducked: a.duckOn };
}

test('the mix: steps, bites and creatures sit at least 6 dB over the beds in calm, storm, cave and home scenes', () => {
  const R = {
    calm: scene('calm day', { wind: 0.6 }),
    storm: scene('storm', { rain: 0.9, thunder: 0.6, wind: 1.3 }),
    cave: scene('cave', { underground: true }),
    home: scene('home night', { home: true, night: true, biome: 'forest' }),
  };
  for (const [k, r] of Object.entries(R)) {
    assert.ok(r.beds > 0, k + ': the beds play');
    assert.ok(r.beds < Math.pow(10, -19 / 20), `${k}: beds under -19 dBFS: ${dB(r.beds)}`);
    assert.ok(r.sep >= 6, `${k}: foreground ${r.sep.toFixed(1)} dB over the beds`);
    assert.ok(r.ducked === true, k + ': the beds dipped under the foreground');
  }
  assert.ok(R.storm.beds > R.calm.beds, 'a storm is louder than a calm day');
  console.log(`  BUS ${JSON.stringify(BUS)} lift ${BED_LIFT} duck -${DUCK_DB} dB`);
});
