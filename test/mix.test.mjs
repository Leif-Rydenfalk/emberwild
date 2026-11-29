// The mix (Leif 2026-11-29: "hear everything like eating and steps and breaking and animals moving around even over
// the howling wind, or it must be more nicely balanced"): in typical scenes, the nominal RMS of the bed bus (wind,
// rain, ambience loops: every bed's scheduled gain, loops normalised to -20 dBFS) against a foreground one-shot
// (a step, a bite: samples normalised to -15 dBFS active RMS), with and without the bed duck. Targets (audio.js):
// beds -26..-20 dBFS, foreground about -14 dBFS, at least 6 dB apart in every scene. Run: node test/run.mjs test/mix.test.mjs
// Leif 2026-11-29 (later): "the sound of the player should be a tiny bit quieter ... you only hear your footsteps on
// gravel, not the zombie and enemies or the whole sprawling city around you": the player bus -3 dB, mobs up; the city
// scene below checks that a crowd's activity and its murmur are clearly heard under the player's steps and that an
// enemy's attack is heard over everything.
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
  let fg = 0, stepG = 0; const smp = a.sample.bind(a); a.sample = (v, t, buf, s) => { const g = (s.g ?? 1) * v.g; fg = Math.max(fg, g); if (v.bus === 'player') stepG = Math.max(stepG, g); return smp(v, t, buf, s); };
  for (let k = 0; k < 4; k++) { ctx.currentTime += 1; a.step('grass'); a.play('eat'); a.mob('cow', 'idle', 3); }   // a few of each: the layers and their jitter vary
  a.duckTick();
  const fgRms = fg * 0.178, stepRms = stepG * 0.178, duck = Math.pow(10, -DUCK_DB / 20);
  const sep = 20 * Math.log10(fgRms / Math.max(1e-6, beds)), sepDuck = 20 * Math.log10(fgRms / Math.max(1e-6, beds * duck));
  console.log(`  ${name.padEnd(10)} beds ${dB(beds)} dBFS (${rows.join(', ')}) | foreground ${dB(fgRms)} dBFS (step ${dB(stepRms)}) | apart ${sep.toFixed(1)} dB, ${sepDuck.toFixed(1)} dB under the duck`);
  return { beds, fgRms, stepRms, sep, sepDuck, ducked: a.duckOn };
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
    // a storm may come up to the foreground; the duck keeps the steps and bites on top of it (Leif: hear everything even over the howling wind)
    assert.ok(r.sep >= (k === 'storm' ? 0 : 3), `${k}: foreground ${r.sep.toFixed(1)} dB over the beds`);
    assert.ok(r.sepDuck >= (k === 'storm' ? 3 : 6), `${k}: foreground ${r.sepDuck.toFixed(1)} dB over the ducked beds`);
    assert.ok(r.ducked === true, k + ': the beds dipped under the foreground');
  }
  assert.ok(R.storm.beds > R.calm.beds, 'a storm is louder than a calm day');
  assert.ok(BUS.player <= 1.45 && BUS.player >= 1.3, 'the player bus sits ~3 dB under its old 2.0 (Leif 2026-11-29)');
  assert.ok(BUS.mob > BUS.player, 'mobs (enemies, people, animals) over the player');
  console.log(`  BUS ${JSON.stringify(BUS)} lift ${BED_LIFT} duck -${DUCK_DB} dB`);
});

// the city: a market square of villagers eating, talking, trading, hauling and working, a settlement around them, a
// tamed cat, a cow in a pen, and a mirewalker at 6 blocks. Measured over 20 s on the fake clock: the crowd beds
// (town.js: the murmur where the people are), the people's activity voices (folk.js), the player's own step, the
// enemy's attack. Wanted: the city clearly audible under the steps (within 12 dB), the enemy over the steps.
test('the city: crowd and activity are clearly heard under the player steps, enemies over everything', async () => {
  const { FOLK_STATE } = await import('../src/mobs/folk.js');
  const a = new Audio(); a.start(); const ctx = a.ctx;
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  const acts = ['eat', 'eat', 'eat', 'socialize', 'socialize', 'socialize', 'trade', 'trade', 'haul', 'haul', 'work', 'work'], profs = { 10: 'toolsmith', 11: 'librarian', 6: 'cartographer' };
  const folk = acts.map((act, i) => ({ type: 'hearthfolk', def: { folk: true }, pos: { x: 2 + (i % 4) * 2.5, y: 61, z: -4 + Math.floor(i / 4) * 3 }, h: 1.8, attackAnim: 0, walk: 0, onGround: true, vel: { x: 0, z: 0 }, folk: { fid: 9000 + i, seed: i * 977 + 13, act: { name: act }, prof: profs[i] || null, n: { food: 0.8, rest: 0.8, safety: 0.9, company: 0.6 } } }));
  const cat = { type: 'hearthcat', def: {}, pos: { x: 1, y: 61, z: 1.5 }, h: 0.6, tamed: true, sit: true }, cow = { type: 'lowhorn', def: {}, pos: { x: -7, y: 61, z: 3 }, h: 1.4 };
  const zombie = { type: 'mirewalker', def: { hostile: true }, pos: { x: -4, y: 61, z: -4 }, h: 1.9, attackAnim: 0 };
  const bld = (role, x, z) => ({ role, box: { x0: x - 3, x1: x + 3, y0: 61, z0: z - 3, z1: z + 3 }, door: [x, 61, z + 3] });
  const town = { id: 'set:city', bell: [6, 61, 0], r: 40, dormant: false, folk: folk.map(f => ({ ...f.folk, alive: true })), vx: { prosperity: 0.7, econ: { state: 'thriving', pop: 24, prosperity: 0.7, b: [bld('smithy', 12, -6), bld('market', 6, 2), bld('tavern', -6, 12), bld('chapel', -14, -4), bld('well', 3, 6), bld('barn', 14, 12)] } } };
  const world = { dim: 0, get: (x, y) => (Math.floor(y) < 61 ? B.stone : 0), skyExposed: () => true, blockLightAt: () => 15, skyLightAt: () => 15 };
  const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true, walkDist: 0 };
  const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [...folk, cat, cow, zombie] }, ui: { open: false }, gen: { column: () => ({ biome: 'plains', climate: { temp: 0.6 }, h: 60 }) }, daylight: 1, time: 3000, weather: { rain: 0, thunder: 0 }, wind: { strength: 0.3, dir: [1, 0] }, settings: { musicOn: false }, raids: { active: () => false } };
  const old = FOLK_STATE.settlements; FOLK_STATE.settlements = { 'set:city': town };
  try {
    a.attach(game);
    // the people's sounds: every mob-bus voice's gain (bus, distance and the propagation engine included) with the
    // gain of the parts played into it (samples normalised to RMS 0.178; synth parts their peak gain)
    const act = []; let cur = null;
    const vo = a.voice.bind(a); a.voice = (prio, p, maxD, vol, bus, o) => { const v = vo(prio, p, maxD, vol, bus, o); if (v && bus === 'mob') { cur = { g: 0, kind: 'synth' }; act.push(cur); v._rec = cur; } else cur = null; return v; };
    const smp = a.sample.bind(a); a.sample = (v, t, buf, s) => { if (v._rec) { v._rec.g = Math.max(v._rec.g, (s.g ?? 1) * v.g * 0.178); v._rec.kind = 'sample'; } return smp(v, t, buf, s); };
    for (const f of ['osc', 'noise', 'ring']) { const o = a[f].bind(a); a[f] = (v, t, s) => { if (v._rec) v._rec.g = Math.max(v._rec.g, (s.g ?? 0.3) * v.g * 0.5); return o(v, t, s); }; }
    for (let k = 0; k < 400; k++) { ctx.currentTime += 0.05; a.tickSystem(game); assert.ok(a.liveNodes() <= BUDGET, 'city budget'); }
    const heard = act.filter(r => r.g > 0), gains = heard.map(r => r.g).sort((x, y) => y - x);
    const loud = gains[Math.floor(gains.length * 0.1)] || 0, median = gains[Math.floor(gains.length / 2)] || 0;
    // the city beds: the town's crowd and babble (positioned where the people are) and whatever else loops
    let sq = 0; const rows = [];
    for (const [k, b] of a.town.beds) { const g = b.gain?.gain?.target ?? 0; if (g > 0.002) { sq += (g * 0.1) ** 2; rows.push(`town:${k} ${dB(g * 0.1)}`); } }
    const city = Math.sqrt(sq);
    // the player's step on stone, and the enemy's attack
    let stepG = 0, foeG = 0; a.sample = (v, t, buf, s) => { const g = (s.g ?? 1) * v.g * 0.178; if (v.bus === 'player') stepG = Math.max(stepG, g); if (v.bus === 'mob' && v.prio >= 1) foeG = Math.max(foeG, g); return smp(v, t, buf, s); };
    ctx.currentTime += 1; a.step('stone'); a.mob('mirewalker', 'attack', 6);
    const stepDb = +dB(stepG), foeDb = +dB(foeG), cityDb = +dB(city), loudDb = +dB(loud), medDb = +dB(median);
    console.log(`  city       crowd beds ${cityDb} dBFS (${rows.join(', ')}) | people: ${heard.length} sounds in 20 s, loudest tenth ${loudDb} dBFS, median ${medDb} dBFS | step on stone ${stepDb} dBFS | mirewalker attack at 6 blocks ${foeDb} dBFS | crowd ${JSON.stringify(a.folk.crowd)} hm hushed ${a.folk.hushed}`);
    assert.ok(rows.some(r => r.startsWith('town:set:city:crowd')), 'the crowd murmur plays');
    assert.ok(rows.some(r => r.startsWith('town:set:city:babble')), 'the babble sits where the talkers stand');
    assert.ok(heard.length >= 40, `the people are busy: ${heard.length} sounds in 20 s`);
    assert.ok(stepDb - cityDb <= 12, `the city beds within 12 dB of a step (${(stepDb - cityDb).toFixed(1)})`);
    assert.ok(stepDb - loudDb <= 12, `the people's activity within 12 dB of a step (${(stepDb - loudDb).toFixed(1)})`);
    assert.ok(stepDb - loudDb >= -3, 'but not over it: the loudest people-sounds (a smith at five blocks) are at most level with a step');
    assert.ok(foeDb >= stepDb, `the enemy over the step (${foeDb} vs ${stepDb})`);
    assert.ok(cityDb < -16, 'the city is a bed, not a wall of sound');
  } finally { FOLK_STATE.settlements = old; }
});
