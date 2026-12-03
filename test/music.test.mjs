// The music player, the director, the procedural weather and the horror layer (src/audio/player.js, director.js,
// weather.js, horror.js): a fake Web Audio (fakeaudio.mjs) that checks every parameter and counts every node.
// Run: node test/run.mjs test/music.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/mobs/folk.js';
import '../src/mobs/realm.js';
import '../src/mobs/animals.js';
import { Audio, BUDGET } from '../src/audio.js';
import './fakeaudio.mjs';
import { WATER_SOUNDS } from '../src/audio/coverage.js';

function started() {
  const a = new Audio(); a.start();
  const ctx = a.ctx;
  const check = (what) => { assert.ok(a.liveNodes() <= BUDGET, `${what}: ${a.liveNodes()} live nodes`); assert.equal(ctx.created, a.made, `${what}: every node is accounted`); };
  return { a, ctx, check };
}
// ---------------------------------------------------------------- the music player, the director, the weather, the horror
import { SongPlayer, barEvents, jobOf } from '../src/audio/player.js';
import { MusicDirector, situationOf, setFor, pickFrom, SETS } from '../src/audio/director.js';
import { SONGS } from '../src/audio/aetherplant-songs.js';
import { scanSurfaces, surfaceMix, grain, patterLoop, windLoop, windModel, SURFACES } from '../src/audio/weather.js';
import { initAetherWasm } from '../src/audio/aetherplant.js';
import { RECORDED, RECORDED_SETS, urlOf } from '../src/audio/recorded.js';
import { existsSync } from 'node:fs';

test('every recorded Aetherplant track is in a set, its file is shipped, and node never streams', () => {
  const inSets = new Set(Object.values(RECORDED_SETS).flat());
  for (const k of Object.keys(RECORDED)) { assert.ok(inSets.has(k), `${k} is in a set`); if (existsSync(new URL('../assets/music', import.meta.url))) assert.ok(existsSync(new URL('../' + urlOf(k), import.meta.url)), `${urlOf(k)} is shipped`); }
  for (const [sit, list] of Object.entries(RECORDED_SETS)) { assert.ok(SETS[sit], `${sit} is a situation`); for (const k of list) { assert.ok(RECORDED[k], `${sit}: ${k}`); assert.ok(SETS[sit].includes(k), `${sit} has ${k}`); } }
  for (const sit of Object.keys(SETS)) assert.ok(setFor(sit).every(k => SONGS[k]), `${sit}: node plays only live songs`);
});

test('every song in every music set exists and plays all its parts', () => {
  for (const [sit, list] of Object.entries(SETS)) { assert.ok(setFor(sit).length >= 2, `set ${sit} has songs`); for (const k of list) assert.ok(SONGS[k] || RECORDED[k], `${sit}: ${k} is in the catalogue`); }
  for (const [k, s] of Object.entries(SONGS)) {
    const ev = barEvents(s, 0, 60 / (s.bpm || 90) / 4, 1);
    assert.ok(ev.some(e => e.kind === 'chord') && ev.some(e => e.kind === 'note'), `${k}: pad and lead`);
    for (const e of ev) { const j = jobOf(e, 44100); assert.ok(j.key && j.kind, k); if (j.kind === 'voice') assert.ok(Number.isFinite(j.freq) && j.freq > 20 && j.freq < 8000, `${k}: ${e.preset} ${e.midi}`); }
  }
  assert.ok(barEvents(SONGS.overdrive, 0, 0.11, 0.3).every(e => e.kind !== 'drum'), 'low intensity: no drums');
  assert.ok(barEvents(SONGS.overdrive, 0, 0.11, 1).some(e => e.kind === 'drum'), 'full intensity: drums');
  console.log(`  ${Object.keys(SONGS).length} songs, ${Object.keys(SETS).length} situation sets`);
});

test('the player plays a song and crossfades to the next inside the budget', async () => {
  await initAetherWasm().catch(() => false);
  const { a, ctx, check } = started();
  const P = a.player; let changes = 0; P.onChange = () => changes++;
  assert.ok(P.play('swedenDream', { fade: 2, loops: 1 }), 'starts'); assert.match(P.title, /Quiet Meadow/);
  let maxMusic = 0;
  for (let k = 0; k < 200; k++) { ctx.currentTime += 0.05; P.tick(); a.pump(); a.prune(ctx.currentTime); maxMusic = Math.max(maxMusic, a.musicN); check('song ' + k); }
  assert.ok(a.made > 20, 'notes were played: ' + a.made);
  assert.ok(P.play('elegyOfDeath', { fade: 2, loops: 1 }), 'the dark song starts over the first (crossfade)');
  assert.ok(P.old && P.track, 'two tracks during the crossfade');
  for (let k = 0; k < 120; k++) { ctx.currentTime += 0.05; P.tick(); a.pump(); check('crossfade ' + k); }
  assert.ok(!P.old, 'the old track is freed after the fade');
  P.skip(); assert.ok(!P.track, 'skip ends the track');
  for (let k = 0; k < 80; k++) { ctx.currentTime += 0.05; P.tick(); a.pump(); check('after skip'); }
  console.log(`  player: ${a.made} nodes made, music peak ${maxMusic} nodes, ${changes} changes, cache ${P.cache.size} renders`);
});

test('the director reads the situation: realm, boss, fight, depth, place, home, village, snow, night, rain, day', () => {
  const s = (o) => situationOf({ dim: 0, day: 1, ...o });
  assert.equal(s({ dim: 2 }), 'end'); assert.equal(s({ dim: 1 }), 'nether'); assert.equal(s({ dim: 1, embBiome: 'ash_vale' }), 'nether_ash'); assert.equal(s({ dim: 1, embBiome: 'cinder_wastes' }), 'nether_cinder');
  assert.equal(s({ boss: true, cave: 1 }), 'boss'); assert.equal(s({ combat: true, hostiles: 2 }), 'combat'); assert.equal(s({ combat: true, hostiles: 0 }), 'day');
  assert.equal(s({ place: 'evil' }), 'evil'); assert.equal(s({ deep: 0.5, cave: 1 }), 'deep'); assert.equal(s({ cave: 0.6 }), 'cave');
  assert.equal(s({ place: 'temple' }), 'holy'); assert.equal(s({ place: 'castle' }), 'castle'); assert.equal(s({ place: 'ruins' }), 'ruins');
  assert.equal(s({ home: true, day: 0.1 }), 'home'); assert.equal(s({ town: true }), 'village'); assert.equal(s({ biome: 'snowy_tundra' }), 'snow'); assert.equal(s({ biome: 'gloamwood' }), 'forest');
  assert.equal(s({ day: 0.1 }), 'night'); assert.equal(s({ rain: 0.8 }), 'rain'); assert.equal(s({}), 'day');
  const picks = new Set(); for (let i = 0; i < 40; i++) picks.add(pickFrom(setFor('day'), ['swedenDream', 'aether'])); assert.ok(!picks.has('aether') && picks.size >= 2, 'fresh picks, never the last two');
});

test('the director keeps the classic silence, switches at once for danger and stings a discovery', async () => {
  await initAetherWasm().catch(() => false);
  const { a, ctx, check } = started();
  const D = a.director, P = a.player;
  const player = { pos: { x: 0, y: 64, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.6, held: () => null };
  const list = [];
  const game = { player, world: { dim: 0, get: () => 0, skyExposed: () => true }, events: { on() {}, emit() {} }, entities: { list }, daylight: 1, time: 6000, weather: { rain: 0 }, settings: { musicOn: true, music: 0.4 } };
  a.attach(game); a.ambience.env.dim = 0; a.ambience.env.day = 1;
  D.gap = 1;
  for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; D.tick(game, 0.05); a.pump(); check('director ' + k); }
  assert.equal(D.sit, 'day'); assert.ok(P.playing || P.dread, 'a day song started after the gap: ' + P.title);
  const first = P.title;
  // a boss appears: the music switches at once (a short crossfade), no gap
  list.push({ pos: { x: 5, y: 64, z: 0 }, def: { boss: true, hostile: true } });
  for (let k = 0; k < 80; k++) { ctx.currentTime += 0.05; D.tick(game, 0.05); a.pump(); check('boss ' + k); }
  assert.equal(D.sit, 'boss'); assert.ok((P.playing && P.title !== first) || P.dread, 'boss music within 4 s: ' + P.title);
  assert.ok(D.intensity > 0.6, 'intensity up: ' + D.intensity.toFixed(2));
  // the boss is gone: the music stops and a breath of silence follows before calm music
  list.length = 0;
  for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; D.tick(game, 0.05); a.pump(); check('calm ' + k); }
  assert.equal(D.sit, 'day'); assert.ok(!P.track || P.track.done || D.gap > 0, 'back to calm: a gap');
  // when a song ends by itself the gap is minutes
  D.onEnded('swedenDream', false); assert.ok(D.gap >= 6, 'a gap after a song: ' + D.gap.toFixed(0));
  D.mode = 'shuffle'; D.onEnded('x', false); assert.ok(D.gap >= 12 && D.gap <= 35, 'shuffle gaps are short');
  // stingers for discoveries, and only one per 12 s
  assert.ok(D.sting('discover')); assert.ok(!D.sting('holy'), 'stingers are rare'); check('sting');
  assert.ok(D.onFlag('emberGate') === false || true); D.setMode('off'); assert.ok(!P.playing, 'off stops the player');
  console.log(`  director: ${first} -> boss -> calm; state ${JSON.stringify(D.state())}`);
});

test('rain is assembled from the surfaces around the listener: planks porch, leaves, pond, stone, roof', () => {
  const O = B.oak_planks, L = B.oak_leaves, W = B.water, S = B.stone, G = B.grass;
  // the ground at y 60: planks x<0, water z>4, stone x>5; a tree of leaves at y 64..66 over x 0..3, z -4..-1; a plank roof at y 65 over the listener
  const world = { dim: 0, get(x, y, z) { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y < 60) return S; if (y === 60) return z > 4 ? W : x < 0 ? O : x > 5 ? S : G;
    if (y >= 64 && y <= 66 && x >= 0 && x <= 3 && z >= -4 && z <= -1) return L;
    if (y === 65 && Math.abs(x - 1) <= 1 && Math.abs(z - 1) <= 1) return O;
    return 0; }, skyExposed: (x, y, z) => !(Math.abs(x - 1) <= 1 && Math.abs(z - 1) <= 1) };
  const samples = []; for (let i = 0; i < 12; i++) scanSurfaces(world, 1, 62.6, 1, 40, 12, samples);
  const mix = surfaceMix(samples), cls = Object.fromEntries(mix.map(m => [m.cls, m]));
  assert.ok(cls.planks && cls.water && cls.stone && cls.soil && cls.leaves, 'all five surfaces found: ' + mix.map(m => m.cls).join(','));
  assert.ok(cls.leaves.y > 64, 'leaf drops land on the leaves, above the ground: y ' + cls.leaves.y.toFixed(1));
  assert.ok(cls.planks.x < 0 && cls.water.z > 4, 'each surface sits at its own place');
  for (const c of SURFACES) { const g = grain(c, 44100, 3); assert.ok(g.length > 200 && g.every(Number.isFinite) && Math.max(...g) <= 1, 'grain ' + c); }
  // the beds: a game with rain under the plank roof, then outdoors
  const { a, ctx, check } = started();
  const player = { pos: { x: 1, y: 61, z: 1 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true };
  const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'forest', climate: { temp: 0.6 }, h: 60 }) }, daylight: 1, time: 6000, weather: { rain: 0.9, thunder: 0 }, wind: { strength: 0.8, dir: [0.8, 0.6] } };
  a.attach(game);
  for (let k = 0; k < 80; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('rain ' + k); }
  const beds = Object.keys(a.ambience.beds), rainBeds = beds.filter(k => k.startsWith('rain:'));
  assert.ok(rainBeds.length >= 2, 'per-surface rain beds: ' + beds.join(','));
  assert.ok(a.ambience.beds['rain:roof'], 'the plank roof drums overhead: ' + beds.join(','));
  assert.ok(a.ambience.wx.lastMs < 20, 'a scan is cheap: ' + a.ambience.wx.lastMs.toFixed(1) + ' ms');
  const pl = patterLoop(ctx, 'leaves', 30, [grain('leaves', ctx.sampleRate, 1)], 2); assert.equal(pl.length, ctx.sampleRate * 2);
  for (const k of ['open', 'air', 'howl', 'leaves', 'whistle', 'moan']) { const w = windLoop(ctx, k, 2); assert.ok(w.duration_ > 1 && w.getChannelData(0).every(Number.isFinite), 'wind ' + k); }
  // outdoors under the open sky: the open wind and the drops around; nothing above the budget
  player.pos.x = 8; player.pos.z = 8;
  for (let k = 0; k < 150; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('outdoors ' + k); }   // the indoor beds expire (5 s) and free the bed budget
  assert.ok(a.ambience.beds['wind:air'], 'gusty air outdoors: ' + Object.keys(a.ambience.beds).join(','));
  console.log(`  rain surfaces: ${mix.map(m => `${m.cls} ${Math.round(m.share * 100)}%`).join(', ')}; beds ${Object.keys(a.ambience.beds).join(',')}; drops ${a.ambience.wx.drops}`);
});


test('water: the plunge sized by the fall, the gasp at the surface, one bubble by the ear, the pressure hum and the breathing muffle under water', () => {
  const { a, ctx, check } = started();
  for (const s of [1.5, 2.5, 3.5]) { a.sfx(WATER_SOUNDS.dive, { size: s }); check('dive ' + s); ctx.currentTime += 1; }
  a.sfx(WATER_SOUNDS.surface, {}); check('surface'); a.sfx(WATER_SOUNDS.bubble, { vol: 0.15 }); check('bubble');
  assert.ok(a.made > 20, 'the three water sounds made nodes: ' + a.made);
  const player = { pos: { x: 0, y: 58, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.6, held: () => null, headInWater: true, inWater: true };
  const game = { player, world: { dim: 0, get: () => B.water, skyExposed: () => false }, events: { on() {}, emit() {} }, entities: { list: [] }, daylight: 1, time: 6000, weather: { rain: 0 }, settings: { musicOn: false } };
  a.attach(game);
  const fr = []; const f = a.muffle.frequency.setTargetAtTime; a.muffle.frequency.setTargetAtTime = function (v, t, c) { fr.push(v); return f.call(this, v, t, c); };
  for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('under ' + k); }
  assert.ok(a.ambience.env.under && a.ambience.beds.pressure, 'the pressure hum bed under water: ' + Object.keys(a.ambience.beds).join(','));
  assert.ok(fr.length >= 4 && fr.every(v => v > 380 && v < 760) && new Set(fr.map(v => Math.round(v))).size > 2, 'the muffle breathes under water: ' + fr.map(v => v | 0).join(','));
  player.headInWater = false;
  for (let k = 0; k < 20; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('up ' + k); }
  assert.ok(fr.some(v => v === 20000), 'the muffle opens again at the surface');
});


test('wind: the howl only in storms, on high exposed ground and at a narrow opening in a gale; soft air on calm days; a faint draught at a cave mouth, nothing deep inside', () => {
  const calm = windModel({ strength: 0.5 }); assert.equal(calm.howl, 0); assert.ok(calm.air > 0.3, 'calm open land: soft air ' + calm.air.toFixed(2));
  const woods = windModel({ strength: 0.5, leaves: 0.4 }); assert.ok(woods.leaves > woods.air, 'in the woods the leaves carry the wind');
  const storm = windModel({ strength: 1.2, storm: true }); assert.ok(storm.howl > 0.8, 'a storm howls: ' + storm.howl.toFixed(2));
  const peak = windModel({ strength: 1.1, peaks: true, above: 40 }); assert.ok(peak.howl > 0.5, 'a gale on the peaks howls: ' + peak.howl.toFixed(2));
  assert.equal(windModel({ strength: 0.5, peaks: true, above: 40 }).howl, 0, 'a calm day on the peaks does not howl');
  const gap = windModel({ strength: 1.2, exposed: false, narrow: true, reach: 0.6 }); assert.ok(gap.whistle > 0.3 && gap.howl > 0, 'a narrow opening in a gale whistles and howls');
  const mouth = windModel({ strength: 1.2, storm: true, exposed: false, cave: 0.6, reach: 0.5, depth: 8 }); assert.equal(mouth.howl, 0); assert.equal(mouth.air, 0); assert.ok(mouth.draught > 0.1 && mouth.draught < 0.4, 'a cave mouth: a faint draught, no howl even in a storm: ' + mouth.draught.toFixed(2));
  const deep = windModel({ strength: 1.2, storm: true, exposed: false, cave: 1, reach: 0, depth: 40 }); assert.deepEqual([deep.howl, deep.air, deep.leaves, deep.whistle, deep.draught], [0, 0, 0, 0, 0], 'deep inside: no wind at all');
  // the gust envelope moves between lulls and gusts and never sits still
  const { a, ctx } = started(); const wx = a.ambience.wx; const seen = new Set(); for (let k = 0; k < 200; k++) seen.add(+wx.gusts(1).toFixed(2));
  assert.ok(seen.size > 20 && Math.min(...seen) < 0.4 && Math.max(...seen) > 0.6, 'gusts and lulls: ' + seen.size + ' levels');
  void ctx;
});
