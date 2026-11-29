// Water splashes (src/splashes.js + particles.js waterSplash): what enters water from above splashes once, sized by
// the impact; nothing splashes when first seen already in the water or when bobbing at the surface; items, arrows,
// mobs and falling blocks splash; fast surface swimming trails drips; rain on open water makes pips, not lake-bed rings.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { Particles, SPR } from '../src/particles.js';
import { Splashes, SPLASH, entered, impact, counts, surfaceY, isWater } from '../src/splashes.js';
import { AmbientFX } from '../src/ambientfx.js';
import { BY_NAME as B } from '../src/blocks.js';

// a pond: water y 96..99 (surface 99.875) over stone, air above
const pond = (x, y, z) => (y < 96 ? 1 : y < 100 ? B.water : 0);
function scene(get = pond) {
  const P = new Particles({ add() {} });
  const sounds = [];
  const world = { dim: 0, get, blockListeners: [], top: () => 95, skyExposed: () => true };
  const game = { world, particles: P, playing: true, settings: { particles: 'all' }, audio: { sfx: (n, o) => sounds.push([n, o]) },
    player: { pos: new THREE.Vector3(0.5, 103, 0.5), vel: new THREE.Vector3(), eye: 1.62, onGround: false },
    entities: { list: [], drops: [], projectiles: [], primed: [] } };
  return { game, P, sounds, S: new Splashes(game) };
}
// (node has no sprite atlas, so kinds are told apart by their motion: drops fall at grav 1, rings grow (flag 8))
const drops = (P) => { let n = 0; for (let i = 0; i < P.n; i++) if (P.grav[i] === 1) n++; return n; };
const isRing = (P, i) => (P.flag[i] & 8) && P.grav[i] === 0;

test('pure: the entry edge, size by speed and mass, modest counts, the surface', () => {
  assert.equal(entered(undefined, true, -1), false, 'first seen never splashes');
  assert.equal(entered(false, true, -0.5), true);
  assert.equal(entered(false, true, -0.01), false, 'drifting in is no splash');
  assert.equal(entered(true, true, -0.5), false);
  assert.ok(impact(-1) > impact(-0.3) && impact(-0.3) > 0, 'a harder fall, a bigger splash');
  assert.ok(impact(-0.5, 0, 0.35) < impact(-0.5, 0, 1), 'an item splashes smaller than a body');
  const big = counts(1), small = counts(0.15);
  assert.ok(big.drops > small.drops && big.drops <= 20 && small.drops >= 2, JSON.stringify({ big, small }));
  assert.equal(small.bubbles, 0); assert.ok(big.bubbles > 0);
  assert.ok(counts(1, 0.15).drops < big.drops, 'the particle option scales it');
  assert.ok(isWater(B.water) && !isWater(B.lava ?? -1) && !isWater(1));
  assert.equal(surfaceY({ get: pond }, 0.5, 97.2, 0.5), 99.875);
});

test('the player jumping in: one splash at the surface, scaled by the fall, no repeat while bobbing', () => {
  const { game, P, S } = scene(); const p = game.player;
  S.update(1 / 20);   // first seen dry
  for (let t = 0; t < 40 && p.pos.y > 97; t++) { p.vel.y = Math.max(-0.9, p.vel.y - 0.08); p.pos.y += p.vel.y; S.update(1 / 20); }
  assert.equal(S.count, 1, 'one splash');
  const n = drops(P); assert.ok(n >= 6 && n <= 20, `drops ${n}`);
  let hi = -1e9; for (let i = 0; i < P.n; i++) hi = Math.max(hi, P.pos[i * 3 + 1]); assert.ok(Math.abs(hi - 99.9) < 0.2, 'on the surface');
  assert.ok(P.n > n, 'ring, foam and bubbles too');
  // bob at the surface: in and out every few ticks
  for (let t = 0; t < 40; t++) { p.pos.y = 99.6 + (t % 4 < 2 ? 0.4 : -0.1); p.vel.y = t % 4 < 2 ? 0.1 : -0.1; S.update(1 / 20); }
  assert.equal(S.count, 1, 'no splash per bob');
  assert.ok(S.t - S.lastAt < 3, 'diving() hears the feet splashed');
  // a small hop in is a small splash, a high dive a big one
  const a = scene(), b = scene();
  for (const [s, v] of [[a, -0.2], [b, -1.0]]) { s.game.player.pos.y = 100.1; s.S.update(0.5); s.game.player.vel.y = v; s.game.player.pos.y = 99.5; s.S.update(1 / 20); }
  assert.ok(drops(b.P) > drops(a.P), `${drops(a.P)} < ${drops(b.P)}`);
});

test('the player in water at load, or walking in slowly, does not splash; no player sound (audio.js has it)', () => {
  const { game, S, sounds } = scene(); game.player.pos.y = 98; S.update(1 / 20); S.update(1 / 20);
  assert.equal(S.count, 0);
  const s2 = scene(); s2.game.player.pos.y = 100.2; s2.S.update(0.5); s2.game.player.vel.set(0.01, -0.02, 0); s2.game.player.pos.y = 99.7; s2.S.update(1 / 20);
  assert.equal(s2.S.count, 0);
  const s3 = scene(); s3.S.update(0.5); s3.game.player.vel.y = -0.8; s3.game.player.pos.y = 99; s3.S.update(1 / 20);
  assert.equal(s3.S.count, 1); assert.equal(s3.sounds.length, 0, 'the player entry sound stays in audio.js');
  assert.equal(sounds.length, 0);
});

test('items, arrows and mobs entering water splash small (items) to body-sized (mobs), with a sized sound', () => {
  const { game, P, S, sounds } = scene();
  game.player.pos.set(0.5, 90, 0.5);   // the player under the pond floor: dry, near
  const item = { pos: new THREE.Vector3(2.5, 100.5, 2.5), vel: new THREE.Vector3(0.05, 0.2, 0) };
  game.entities.drops.push(item); S.update(1 / 20);
  for (let t = 0; t < 30; t++) { item.vel.y -= 0.04; item.pos.add(item.vel); S.update(1 / 20); }
  assert.equal(S.count, 1, 'the thrown item splashes once');
  const itemDrops = drops(P); assert.ok(itemDrops >= 2 && itemDrops <= 10, `item drops ${itemDrops}`);
  assert.equal(sounds.at(-1)[0], 'splash'); assert.ok(sounds.at(-1)[1].pos && sounds.at(-1)[1].size < 1.2);
  const arrow = { kind: 'arrow', pos: new THREE.Vector3(4.5, 101, 4.5), vel: new THREE.Vector3(1.2, -0.6, 0) };
  game.entities.projectiles.push(arrow); S.update(1 / 20); arrow.pos.add(arrow.vel); arrow.pos.y = 99.4; S.update(0.2);
  assert.equal(S.count, 2, 'an arrow splashes');
  const mob = { pos: new THREE.Vector3(-3.5, 104, -3.5), vel: new THREE.Vector3(), def: { w: 0.6 } };
  game.entities.list.push(mob); S.update(0.3); const before = drops(P);
  mob.vel.y = -1.0; mob.pos.y = 99.2; S.update(1 / 20);
  assert.equal(S.count, 3, 'a falling mob splashes');
  assert.ok(drops(P) - before > itemDrops, 'a body throws more than an item');
  assert.equal(sounds.at(-1)[0], 'dive', 'a heavy body plunges');
  // a flying mob and a stuck arrow never do
  const bat = { pos: new THREE.Vector3(6.5, 101, 6.5), vel: new THREE.Vector3(0, -0.5, 0), def: { fly: 1 } }; game.entities.list.push(bat);
  S.update(0.3); bat.pos.y = 99; S.update(1 / 20); assert.equal(S.count, 3);
});

test('a falling block through water splashes at the surface; one that falls inside the water does not', () => {
  const { S, P } = scene();
  assert.equal(S.fallInto(0, 104, 96, 0), true); assert.ok(P.n > 0);
  let ys = []; for (let i = 0; i < P.n; i++) ys.push(P.pos[i * 3 + 1]); assert.ok(ys.some(y => Math.abs(y - 99.9) < 0.1));
  const s2 = scene(); assert.equal(s2.S.fallInto(0, 98, 96, 0), false);
});

test('swimming fast at the surface trails drips; slow swimming does not', () => {
  const { game, P, S } = scene(); const p = game.player;
  p.pos.y = 99.3; p.inWater = true; p.headInWater = false; S.update(1 / 20);
  p.vel.set(0.05, 0, 0); for (let t = 0; t < 20; t++) S.update(1 / 20); assert.equal(P.n, 0, 'slow: nothing');
  p.vel.set(0.2, 0, 0); for (let t = 0; t < 20; t++) S.update(1 / 20);
  assert.ok(drops(P) >= 4, `drips ${drops(P)}`);
  for (let i = 0; i < P.n; i++) assert.ok(P.pos[i * 3] < p.pos.x + 0.4, 'behind you');
});

test('particles off: no splash particles (logic still runs)', () => {
  const { game, P, S } = scene(); game.settings.particles = 'off';
  S.update(0.5); game.player.vel.y = -0.8; game.player.pos.y = 99; S.update(1 / 20);
  assert.equal(S.count, 1); assert.equal(P.n, 0);
});

test('rain on open water: pips on the surface, never rain rings on the lake bed', () => {
  const P = new Particles({ add() {} });
  const cam = new THREE.PerspectiveCamera(); cam.position.set(0, 101.6, 0);
  const U = (v) => ({ value: v });
  const world = { dim: 0, blockListeners: [], get: pond, top: () => 95, skyExposed: () => true, _light: () => 0xF0,
    uniforms: { time: U(0), skyLight: U(new THREE.Color()), keyRad: U(new THREE.Color()), keyDir: U(new THREE.Vector3(0, 1, 0)), ambient: U(new THREE.Color()), exposure: U(1), toneInline: U(0) } };
  const game = { world, scene: { add() {}, remove() {} }, camera: cam, particles: P, events: { emit() {} }, gen: { col: () => ({ magic: 0, blight: 0 }) },
    player: { pos: new THREE.Vector3(0, 100, 0), vel: new THREE.Vector3(), onGround: true, eye: 1.62 }, playing: true, settings: { particles: 'all' },
    daylight: 1, sky: { weather: { rain: 1 }, localRain: 1, _air: { name: 'plains' } } };
  const fx = new AmbientFX(game);
  let pips = 0, bed = 0;
  for (let f = 0; f < 60; f++) {
    fx.update(1 / 30);
    for (let i = 0; i < P.n; i++) { const y = P.pos[i * 3 + 1]; if (y < 99) bed += isRing(P, i) ? 1 : 0; if (y > 99.85 && y < 100.1 && isRing(P, i)) pips++; }   // pips sit just over the surface (lit by the air above)
    P.update(1 / 30);
  }
  assert.ok(pips > 0, 'pips on the water');
  assert.equal(bed, 0, 'no rain rings under water');
  assert.ok(SPLASH.maxDist > 0);
});
