// The underwater soundscape (src/audio/underwater.js, the recorded set in assets/sfx/under): the places by depth, the
// bubbles, the body, the director's water situations. Run: node test/run.mjs test/underwater.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/entities.js';
import { Audio, BUDGET } from '../src/audio.js';
import './fakeaudio.mjs';

function started() {
  const a = new Audio(); a.start();
  const ctx = a.ctx;
  const check = (what) => { assert.ok(a.liveNodes() <= BUDGET, `${what}: ${a.liveNodes()} live nodes`); assert.equal(ctx.created, a.made, `${what}: every node is accounted`); };
  return { a, ctx, check };
}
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
