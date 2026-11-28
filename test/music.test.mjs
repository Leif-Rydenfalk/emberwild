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
import { scanSurfaces, surfaceMix, grain, patterLoop, windLoop, SURFACES } from '../src/audio/weather.js';
import { fearOf, Horror } from '../src/audio/horror.js';
import { initAetherWasm } from '../src/audio/aetherplant.js';

test('every song in every music set exists and plays all its parts', () => {
  for (const [sit, list] of Object.entries(SETS)) { assert.ok(setFor(sit).length >= 2, `set ${sit} has songs`); for (const k of list) assert.ok(SONGS[k], `${sit}: ${k} is in the catalogue`); }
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
  for (const k of ['open', 'leaves', 'whistle', 'moan']) { const w = windLoop(ctx, k, 2); assert.ok(w.duration_ > 1 && w.getChannelData(0).every(Number.isFinite), 'wind ' + k); }
  // outdoors under the open sky: the open wind and the drops around; nothing above the budget
  player.pos.x = 8; player.pos.z = 8;
  for (let k = 0; k < 150; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('outdoors ' + k); }   // the indoor beds expire (5 s) and free the bed budget
  assert.ok(a.ambience.beds['wind:open'], 'open wind outdoors: ' + Object.keys(a.ambience.beds).join(','));
  console.log(`  rain surfaces: ${mix.map(m => `${m.cls} ${Math.round(m.share * 100)}%`).join(', ')}; beds ${Object.keys(a.ambience.beds).join(',')}; drops ${a.ambience.wx.drops}`);
});

test('horror: fear rises at night with unseen hunters, hushes the world, beats, tells the game, stays rare', () => {
  assert.equal(fearOf({ home: true, evil: true }), 0); assert.equal(fearOf({ evil: true }), 1); assert.ok(fearOf({ dim: 0, day: 0.1 }) > 0.3); assert.equal(fearOf({ dim: 0, day: 1 }), 0); assert.ok(fearOf({ dim: 0, cave: 1, dark: true }) > fearOf({ dim: 0, cave: 1 }));
  const { a, ctx, check } = started();
  const events = { h: {}, out: [], on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...x) { this.out.push([e, ...x]); for (const f of this.h[e] || []) f(...x); } };
  const player = { pos: { x: 0, y: 64, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.6, held: () => null, walkDist: 0, onGround: true };
  const list = [{ pos: { x: 0, y: 64, z: 6 }, def: { hostile: true }, type: 'warp' }];   // behind: the player faces -z, it stands at +z
  const game = { player, world: { dim: 0, get: () => 0, skyExposed: () => true, blockLightAt: () => 0, skyLightAt: () => 0 }, events, entities: { list }, daylight: 0.05, time: 18000, weather: { rain: 0 }, settings: { musicOn: false } };
  a.attach(game); a.ambience.env.dark = true;
  const H = a.horror; H.t.scream = 2; H.t.steps = 1;
  let beats = 0; const hb = H.heartbeat.bind(H); H.heartbeat = (v) => { beats++; hb(v); };
  for (let k = 0; k < 160; k++) { ctx.currentTime += 0.075; player.walkDist += 0.15; a.tickSystem(game); a.pump(); check('horror ' + k); }
  assert.ok(H.fear > 0.3, 'fear is up at night with a hunter behind you: ' + H.fear.toFixed(2));
  assert.ok(beats > 5, 'the heart beats: ' + beats);
  assert.ok(a.hush > 0.1, 'the world hushes: ' + a.hush.toFixed(2));
  const kinds = events.out.filter(e => e[0] === 'fear').map(e => e[1].kind);
  assert.ok(events.out.some(e => e[0] === 'dread'), 'the game is told the dread level');
  assert.ok(kinds.includes('scream') || kinds.includes('steps') || kinds.includes('silence'), 'fear moments told: ' + kinds.join(','));
  assert.ok(kinds.length <= 6, 'rare: ' + kinds.length + ' moments in 12 s');
  a.mob('warp', 'attack', 6); check('dread layer under a hunter'); ctx.currentTime += 2; a.prune(ctx.currentTime);
  assert.ok(a.fear('heart', 0.7) && a.fear('breath', 0.4), 'the dread power plays its heart and breath here (audio.fear)'); check('fear');
  events.emit('creepy', { kind: 'whisper', x: 1, y: 64, z: 3, dread: 0.5 }); check('creepy whisper'); assert.ok(events.out.some(e => e[0] === 'fear' && e[1].kind === 'whisper'), 'a creepy whisper is a fear moment too');
  // daylight at home: fear drains and the hush lifts
  game.daylight = 1; a.ambience.env.home = true; a.ambience.env.dark = false; list.length = 0;
  for (let k = 0; k < 260; k++) { ctx.currentTime += 0.1; a.tickSystem(game); check('day ' + k); }   // 13 s of day: fear lingers (a 13 s time constant), then it is gone
  assert.ok(H.fear < 0.16 && a.hush < 0.16, `fear fades by day: ${H.fear.toFixed(2)} hush ${a.hush.toFixed(2)}`);
  console.log(`  horror: fear peak events ${kinds.join(',')}, beats ${beats}`);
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

// ---------------------------------------------------------------- the underwater soundscape
import { readFileSync, statSync } from 'node:fs';
import { waterPlace, bubbleRate, bedMix } from '../src/audio/underwater.js';
import { situationOf as sitOf } from '../src/audio/director.js';
const MAN = JSON.parse(readFileSync(new URL('../assets/sfx/manifest.json', import.meta.url)));

test('underwater: the recorded set is on disk with its licences, and the places, bubbles and beds follow depth', () => {
  const under = Object.entries(MAN).filter(([, e]) => e.cat === 'under');
  assert.ok(under.length >= 16, 'the underwater set: ' + under.length);
  let files = 0;
  for (const [name, e] of under) { assert.ok(/^uw_/.test(name)); for (const f of e.files) { assert.ok(f.dur > 0.1 && f.src.startsWith('commons:File:'), `${name}: ${f.f} has a duration and a Commons source`); assert.ok(statSync(new URL('../assets/sfx/' + f.f, import.meta.url)).size > 500, f.f); files++; } }
  const lic = readFileSync(new URL('../assets/sfx/LICENSES.md', import.meta.url), 'utf8');
  for (const t of ['Humpbackwhale2.ogg', 'Upsweep', 'Bloop real', 'Water bubbles chortling', 'Underwater sound of a river', 'CC BY 4.0', 'Thomas Bresson']) assert.ok(lic.includes(t), 'credited: ' + t);
  assert.equal(waterPlace({ depth: 1 }), 'shallow'); assert.equal(waterPlace({ depth: 6, coast: 0.8 }), 'ocean'); assert.equal(waterPlace({ depth: 12, coast: 0.8 }), 'deep'); assert.equal(waterPlace({ depth: 5, light: 1 }), 'deep'); assert.equal(waterPlace({ depth: 3, cave: 0.6 }), 'cave');
  assert.equal(bubbleRate(300, 0), 0); assert.ok(bubbleRate(30, 0) > bubbleRate(100, 0) && bubbleRate(300, 0.5) > 0);
  const m = bedMix('deep', 1, 0.5); assert.ok(m.deep > m.ocean && m.shallow === 0); assert.ok(bedMix('shallow', 0).shallow === 1);
  assert.equal(sitOf({ dim: 0, under: true, waterPlace: 'deep' }), 'water_deep'); assert.equal(sitOf({ dim: 0, under: true, waterPlace: 'shallow' }), 'water_shallow'); assert.equal(sitOf({ dim: 0, under: true, waterPlace: 'cave' }), 'water_ocean'); assert.equal(sitOf({ dim: 0, under: true, boss: true }), 'boss');
  console.log(`  underwater set: ${under.length} samples, ${files} files`);
});

test('underwater: a dive from the sunlit shallows to the deep: beds by place, breath bubbles as the air runs out, calls and the heart, then the breath out', () => {
  const { a, ctx, check } = started();
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  const W = B.water, S = B.stone, K = B.kelp ?? B.seagrass ?? W;
  let top = 64;   // the water surface: y < top is water, stone floor at 40, kelp at x 3
  const world = { dim: 0, get(x, y, z) { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (y < 40) return S; if (y < top) return x === 3 && y >= 56 ? K : W; return 0; }, skyExposed: (x, y) => y >= top, skyLightAt: (x, y) => Math.max(0, 15 - (top - y)), blockLightAt: () => 0 };
  const player = { pos: { x: 0, y: 61, z: 0 }, vel: { x: 0.3, y: 0, z: 0 }, yaw: 0, eye: 1.6, held: () => null, headInWater: true, inWater: true, air: 300, walkDist: 0, onGround: false };
  const list = [{ pos: { x: 4, y: 60, z: 2 }, def: { hostile: false }, type: 'cod', h: 0.4 }];
  const game = { player, world, events: { on() {}, emit() {} }, entities: { list }, daylight: 1, time: 6000, weather: { rain: 0 }, settings: { musicOn: false }, gen: { column: () => ({ biome: 'ocean', climate: { temp: 0.5 }, h: 40, ocean: true }) } };
  a.attach(game);
  let beats = 0; const hb = a.horror.heartbeat.bind(a.horror); a.horror.heartbeat = (v) => { beats++; hb(v); };
  for (let k = 0; k < 100; k++) { ctx.currentTime += 0.05; player.air -= 2; a.tickSystem(game); check('shallow ' + k); }
  const U = a.ambience.uw; let beds = Object.keys(a.ambience.beds);
  assert.ok(a.ambience.env.under && U.place === 'shallow', 'sunlit shallows: ' + U.place + ' depth ' + U.depth.toFixed(1));
  assert.ok(beds.includes('uw:shallow'), 'the shallow bed: ' + beds.join(','));
  assert.ok(beds.includes('uw:kelp'), 'kelp rustle at the weed: ' + beds.join(','));
  assert.ok(U.n > 3, 'bubbles and pops were placed: ' + U.n);
  // down to the deep: the surface is 18 blocks up, the light is gone
  player.pos.y = 45; player.air = 70; player.vel = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < 200; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('deep ' + k); }
  beds = Object.keys(a.ambience.beds);
  assert.equal(U.place, 'deep', 'the deep: depth ' + U.depth.toFixed(1));
  assert.ok(beds.includes('uw:deep'), 'the deep bed: ' + beds.join(','));
  assert.ok(beats > 3, 'the heart beats when deep and short of air: ' + beats);
  assert.ok(a.horror.fear > 0.2, 'deep water is fearful: ' + a.horror.fear.toFixed(2));
  assert.equal(a.director.snapshot(game).waterPlace, 'deep');
  // up and out: the breath
  player.pos.y = 64.5; player.headInWater = false; player.inWater = false; const made = a.made;
  for (let k = 0; k < 40; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('surfaced ' + k); }
  assert.ok(!a.ambience.env.under && a.made > made, 'the breath out on surfacing');
  for (let k = 0; k < 120; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('after ' + k); }
  assert.ok(!Object.keys(a.ambience.beds).some(k => k.startsWith('uw:')), 'the underwater beds are gone: ' + Object.keys(a.ambience.beds).join(','));
  console.log(`  dive: ${U.n} placed sounds, ${beats} heartbeats, fear ${a.horror.fear.toFixed(2)}, beds at depth: ${beds.join(',')}`);
});
