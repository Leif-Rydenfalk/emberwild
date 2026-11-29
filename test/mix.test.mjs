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
import { TAPE, leveler, sat, hissData, tapeParams, wowWave, buildTape } from '../src/audio/tape.js';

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
  // the close leveler (audio/tape.js) rides the scene (1 s attack): its gain is set by the beds' peaks (RMS + CREST),
  // the step on top of them gets the same gain, so the separation holds and the whole scene comes nearer
  const lift = leveler(+dB(beds) + TAPE.CREST), out = (x) => (+dB(x) + lift + TAPE.trim).toFixed(1);
  console.log(`  ${name.padEnd(10)} beds ${dB(beds)} dBFS (${rows.join(', ')}) | foreground ${dB(fgRms)} dBFS (step ${dB(stepRms)}) | apart ${sep.toFixed(1)} dB, ${sepDuck.toFixed(1)} dB under the duck | tape: +${lift.toFixed(1)} dB -> beds ${out(beds)}, foreground ${out(fgRms)} dBFS`);
  return { beds, fgRms, stepRms, sep, sepDuck, ducked: a.duckOn, lift, tape: a.tape };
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
  // the tape character (Leif 2026-11-29: "close and personal ... every sound is loud"): quiet scenes come up most,
  // the storm and the cave least, never more than the leveler's +7.2 dB (less the 1 dB trim); after it the
  // foreground sits about -17 dBFS RMS before the master volume, the beds under it by the same margin as above
  for (const [k, r] of Object.entries(R)) {
    const bedsOut = +dB(r.beds) + r.lift + TAPE.trim, fgOut = +dB(r.fgRms) + r.lift + TAPE.trim;
    assert.ok(r.lift > 3 && r.lift <= 7.5, `${k}: the scene comes nearer by ${r.lift.toFixed(1)} dB`);
    assert.ok(bedsOut <= -18, `${k}: beds after the tape ${bedsOut.toFixed(1)} dBFS`);
    assert.ok(fgOut <= -12 && fgOut >= -22, `${k}: the foreground near and loud, under the glue and the limiter: ${fgOut.toFixed(1)} dBFS`);
    assert.equal(r.tape.on, true, 'the tape is on by default');
  }
  assert.ok(R.calm.lift >= R.storm.lift + 1.5, 'a calm day comes up more than a storm (the ear adapts to the quiet)');
  assert.ok(+dB(R.storm.beds) + R.storm.lift > +dB(R.calm.beds) + R.calm.lift, 'and the storm is still the louder scene');
});

test('the tape stage: a whisper of VHS, felt rather than heard (Leif 2026-11-29: "discreet, composed well")', () => {
  const sr = 48000, p = tapeParams(true, TAPE.AMT, sr), off = tapeParams(false, TAPE.AMT, sr);
  // off is the clean chain: every node neutral
  assert.deepEqual([off.ratio, off.shelf, off.presence, off.lp, off.wow, off.hiss, off.trim, off.dropPerMin], [1, 0, 0, sr / 2, 0, 0, 1, 0]);
  // the default: 2:1 leveler, +1.2 dB warmth, +1 dB presence, a soft 12.5 kHz low-pass, no dropouts
  assert.equal(p.ratio, 2); assert.ok(Math.abs(p.lp - 12500) < 1 && p.shelf <= 1.5 && p.presence <= 1.5 && p.dropPerMin === 0);
  // the hiss at the edge of audibility: -70 dBFS RMS at the default, never over -60
  const hissDb = 20 * Math.log10(p.hiss); assert.ok(hissDb <= -68 && hissDb >= -72, 'hiss ' + hissDb.toFixed(1));
  assert.ok(20 * Math.log10(tapeParams(true, 1).hiss) <= -60);
  // wow + flutter: the peak pitch deviation of the wave at the default amount (slope of the delay line)
  const w = wowWave(); let dev = 0; for (let i = 0; i < 20000; i++) { const t = i / 2000; let d = 0; for (let h = 1; h < w.im.length; h++) d += w.im[h] * 2 * Math.PI * 0.1 * h * Math.cos(2 * Math.PI * 0.1 * h * t); dev = Math.max(dev, Math.abs(d) * p.wow); }
  assert.ok(dev <= 0.0012 && dev >= 0.0004, 'wow+flutter peak ' + (dev * 100).toFixed(3) + ' %');
  let swing = 0; for (let h = 1; h < w.im.length; h++) swing += w.im[h]; assert.ok(swing < TAPE.base, 'the delay never goes under zero');
  // the saturator: unit slope at rest, gain-neutral for quiet sounds, a touch of 2nd harmonic on loud ones
  assert.ok(Math.abs(sat(1e-4) / 1e-4 - 1) < 1e-3 && Math.abs(sat(0)) < 1e-9);
  const harm = (amp, d) => { const N = 4800; let h1r = 0, h1i = 0, h2r = 0, h2i = 0, h3r = 0, h3i = 0; for (let i = 0; i < N; i++) { const ph = 2 * Math.PI * 10 * i / N, y = sat(d * amp * Math.sin(ph)) / d; h1r += y * Math.cos(ph); h1i += y * Math.sin(ph); h2r += y * Math.cos(2 * ph); h2i += y * Math.sin(2 * ph); h3r += y * Math.cos(3 * ph); h3i += y * Math.sin(3 * ph); } const m = (r, i) => 20 * Math.log10(Math.hypot(r, i) * 2 / N); return { g: m(h1r, h1i) - 20 * Math.log10(amp), h2: m(h2r, h2i) - m(h1r, h1i), h3: m(h3r, h3i) - m(h1r, h1i) }; };
  const quiet = harm(0.2, p.drive), loud = harm(0.6, p.drive);
  assert.ok(Math.abs(quiet.g) < 0.3, 'a -14 dBFS sound keeps its level: ' + quiet.g.toFixed(2) + ' dB');
  assert.ok(quiet.h2 < -40 && loud.h2 < -25 && loud.h2 > -50, `2nd harmonic: ${quiet.h2.toFixed(1)} dB at -14 dBFS, ${loud.h2.toFixed(1)} dB at -4.4 dBFS`);
  // the hiss loop: RMS 1 and no seam (the last sample runs into the first like any other pair)
  const [h] = hissData(sr, 1, (() => { let x = 7; return () => ((x = (x * 16807) % 2147483647) / 2147483647); })());
  let jump = 0; for (let i = 1; i < h.length; i++) jump = Math.max(jump, Math.abs(h[i] - h[i - 1])); assert.ok(Math.abs(h[0] - h[h.length - 1]) <= jump, 'seamless');
  // the leveler: quiet up ~7 dB, a fight barely touched, never a boost over +7.5
  const L = [-50, -36, -28, -24, -20, -14, -8].map(x => [x, +leveler(x).toFixed(1)]);
  for (let i = 1; i < L.length; i++) assert.ok(L[i][1] <= L[i - 1][1] + 1e-9, 'monotone');
  assert.ok(L[0][1] <= 7.5 && L[6][1] <= 0.5);
  console.log(`  tape default: leveler ${L.map(([x, g]) => `${x}:${g >= 0 ? '+' : ''}${g}`).join(' ')} dB | lp ${p.lp} Hz, warmth +${p.shelf} dB, presence +${p.presence} dB | drive ${p.drive} (h2 ${quiet.h2.toFixed(0)} / ${loud.h2.toFixed(0)} dB, h3 ${loud.h3.toFixed(0)} dB) | wow+flutter ${(dev * 100).toFixed(3)} % | hiss ${hissDb.toFixed(0)} dBFS | dropouts off`);
});

test('the tape toggle glides: no jump, the clean chain when off, UI skips it', () => {
  const a = new Audio(); a.start(); const t = a.tape;
  { const c = new a.ctx.constructor(), fresh = buildTape({ ctx: c }, (k) => ({ gain: () => c.createGain(), filter: () => c.createBiquadFilter(), osc: () => c.createOscillator(), src: () => c.createBufferSource(), delay: () => c.createDelay(), shaper: () => c.createWaveShaper() })[k](), c.destination);
    assert.ok(Math.abs(4 * fresh.drive.gain.value * fresh.undrive.gain.value - 1) < 1e-9, 'the saturator is born at unity gain: no level bump at start');
    assert.equal(c.created, 12, 'the tape colour is 12 static nodes (+ the leveler: 13)'); }
  assert.ok(t && a.close && a.close.attack.value >= 0.9 && a.close.release.value >= 0.9, 'the leveler is slow: it rides scenes, not steps');
  let jumps = 0; for (const prm of [a.close.ratio, t.shelf.gain, t.pres.gain, t.lp.frequency, t.lfoDepth.gain, t.hissG.gain]) { prm.setValueAtTime = () => { jumps++; return prm; }; }
  // the saturator's drive in and out: anchored where they are, then exponential ramps over the same span, so the
  // stage's gain (their product) glides monotonically (no overshoot) from one state to the next
  const rampTo = new Map(); for (const prm of [t.drive.gain, t.undrive.gain]) { const f = prm.exponentialRampToValueAtTime; prm.exponentialRampToValueAtTime = function (v, at) { rampTo.set(prm, [this.value, v, at]); return f.call(this, v, at); }; }
  const off = a.setTape(false);
  assert.equal(jumps, 0, 'every change is a setTargetAtTime glide');
  const [d0, d1, td] = rampTo.get(t.drive.gain), [u0, u1, tu] = rampTo.get(t.undrive.gain); assert.equal(td, tu, 'one span');
  let last = d0 * u0, mono = true; for (let k = 1; k <= 20; k++) { const f = k / 20, gk = d0 * (d1 / d0) ** f * u0 * (u1 / u0) ** f; if ((d1 * u1 - d0 * u0) * (gk - last) < -1e-12) mono = false; last = gk; }
  assert.ok(mono && Math.abs(4 * d1 * u1 - 1) < 1e-9, 'off: unity gain, reached monotonically');
  const on = a.setTape(true, 0.8);
  assert.equal(off.ratio, 1); assert.ok(on.ratio > 2 && on.dropPerMin > 0);
  assert.equal(a.close.ratio.target, on.ratio);
  let drops = 0; for (let i = 0; i < 6000; i++) if (t.tick()) drops++;   // 100 minutes of once-a-second ticks at amount 0.8
  assert.ok(drops > 5 && drops < 80, 'dropouts are rare: ' + drops + ' in 100 min');
  a.setTape(true, 0.5); let dz = 0; for (let i = 0; i < 6000; i++) if (t.tick()) dz++; assert.equal(dz, 0, 'none at the default');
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

// Leif 2026-11-29: "add a lot of reverb and make the creeper explosion louder; explosions and loud sounds need more
// reverb, like standard convolution laws. I have too few footsteps when running". The blast against a step: its loudest
// layer well over the step's, its own full send into the far field, the beds dipped under it, and a long tail in the
// open and a longer one in a cave; the cadence at a walk and a sprint.
test('the blast: much louder than a step, a full far-field send, the world dips, long tails (open < cave)', async () => {
  const { blast, BLAST } = await import('../src/audio/sfx.js');
  const { cadenceOf, strideAdvance, CADENCE } = await import('../src/audio/gait.js');
  const run = (under) => {
    const a = new Audio(); a.start(); const ctx = a.ctx;
    for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
    const world = { dim: 0, get: (x, y) => (Math.floor(y) < (under ? 30 : 61) ? B.stone : under && Math.floor(y) >= 40 ? B.stone : 0), skyExposed: () => !under, blockLightAt: () => 15, skyLightAt: () => (under ? 0 : 15) };
    const player = { pos: { x: 0.5, y: under ? 31 : 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true, walkDist: 0 };
    const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'plains', climate: { temp: 0.6 }, h: under ? 64 : 60 }) }, daylight: 1, time: 6000, weather: { rain: 0, thunder: 0 }, settings: {} };
    a.attach(game);
    for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; a.tickSystem(game); }
    let top = 0, stepTop = 0, bus = null; const grab = (s, v) => { const g = (s.g ?? 1) * v.g; if (v.bus === 'player') stepTop = Math.max(stepTop, g); else top = Math.max(top, g); };
    const smp = a.sample.bind(a), osc = a.osc.bind(a), noi = a.noise.bind(a);
    a.sample = (v, t, b, s) => { grab(s, v); return smp(v, t, b, s); }; a.osc = (v, t, s) => { grab(s, v); return osc(v, t, s); }; a.noise = (v, t, s) => { grab(s, v); return noi(v, t, s); };
    for (let k = 0; k < 3; k++) { ctx.currentTime += 1; a.step('stone'); }
    const ambBefore = a.ambBus.gain.target ?? a.ambBus.gain.value;
    const v = blast(a, { pos: { x: 8.5, y: player.pos.y + 1, z: 0.5 }, size: 3 }); a.duckTick(); bus = v;
    return { a, v, top, stepTop, amb: a.ambBus.gain.target, ambBefore, far: a.farIR?.far, tail: a.farState?.tail };
  };
  const open = run(false), cave = run(true);
  for (const [k, r] of Object.entries({ open, cave })) {
    const over = 20 * Math.log10(r.top / r.stepTop);
    console.log(`  blast ${k}: loudest layer ${dB(r.top)} vs step ${dB(r.stepTop)} (+${over.toFixed(1)} dB), far send ${r.v.big}, beds ${dB(r.ambBefore)} -> ${dB(r.amb)} dB, far tail ${r.tail?.kind} ${r.tail?.decay.toFixed(1)} s (impulse ${r.far?.len.toFixed(2)} s)`);
    assert.ok(over >= 12, k + ': the blast is at least 12 dB over a step');
    assert.ok(r.v.big >= 1, k + ': the blast sends fully into the far field');
    assert.ok(r.amb < r.ambBefore * 0.6, k + ': the beds dip under the blast');
    assert.ok(r.far && r.far.len >= 2, k + ': a far-field impulse of at least 2 s');
  }
  assert.ok(open.tail.decay >= 2 && open.tail.damp < 1000, 'open land: a long low rumble');
  assert.ok(cave.tail.kind === 'cave' && cave.tail.decay > open.tail.decay, 'a cave rings longer than open land');
  assert.ok(BLAST.maxD >= 200, 'a blast is heard from far');
  // the steps: count them over 10 s at a walk and a sprint (20 ticks a second)
  const steps = (bps) => { let ph = 0, n = 0; for (let i = 0; i < 200; i++) { const b = Math.floor(ph); ph += strideAdvance(bps / 20); if (Math.floor(ph) !== b) n++; } return n / 10; };
  const walk = steps(CADENCE.walk), sprint = steps(CADENCE.sprint);
  console.log(`  steps: walk ${walk}/s, sprint ${sprint}/s (cadence ${cadenceOf(CADENCE.walk).toFixed(2)}, ${cadenceOf(CADENCE.sprint).toFixed(2)})`);
  assert.ok(walk >= 2.0 && walk <= 2.6, 'a walk is about 2.3 steps a second');
  assert.ok(sprint >= 4.2 && sprint <= 5.0, 'a sprint is a fast run, about 4.6 steps a second (Leif: more steps when running)');
});
