// Ambient particles and creatures (src/ambientfx.js, src/creatures.js): nothing spawns within reach of the eye
// (Leif: "random black squares covering the screen is just annoying"), the ambient count stays under its cap,
// nothing ambient is black, and every emitter needs a source in the world (open air spawns nothing).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { Particles } from '../src/particles.js';   // moved out of sky.js 2026-11-29
import { AmbientFX, MIN_D, AMBIENT_CAP } from '../src/ambientfx.js';
import { Creatures } from '../src/creatures.js';
import { BY_NAME as B } from '../src/blocks.js';

function scene(getBlock, opts = {}) {
  const P = new Particles({ add() {} });
  const cam = new THREE.PerspectiveCamera(); cam.position.set(0, 101.6, 0);
  const U = (v) => ({ value: v });
  const world = { dim: 0, blockListeners: [], get: getBlock, top: opts.top || (() => 99), skyExposed: () => opts.sky ?? true, _light: () => 0xF0,
    uniforms: { time: U(0), skyLight: U(new THREE.Color()), keyRad: U(new THREE.Color()), keyDir: U(new THREE.Vector3(0, 1, 0)), ambient: U(new THREE.Color()), exposure: U(1), toneInline: U(0) } };
  const game = { world, scene: { add() {}, remove() {} }, camera: cam, particles: P, events: { emit() {} }, gen: { col: () => ({ magic: 0, blight: 0 }) },
    player: { pos: new THREE.Vector3(0, 100, 0), vel: new THREE.Vector3(0.05, 0, 0), onGround: true }, playing: true, settings: { particles: 'all' },
    daylight: opts.day ?? 1, sky: { weather: { rain: opts.rain ?? 0 }, localRain: opts.rain ?? 0, _air: { name: opts.biome || 'plains' } } };
  game.creatures = new Creatures(game);
  const fx = new AmbientFX(game);
  return { game, P, fx, cam };
}
const run = ({ game, P, fx, cam }, frames, check) => {
  for (let i = 0; i < frames; i++) {
    fx.update(1 / 30); P.update(1 / 30);
    check?.(P, cam, game);
  }
};

test('no ambient particle or creature within reach of the eye, and the ambient count stays under its cap', () => {
  // a forest with a torch and flowers everywhere, at dusk, in rain: every emitter has a source
  const S = scene((x, y, z) => (y === 106 ? B.oak_leaves : y === 101 && x === 3 ? B.torch : y === 100 ? (B.red_flower ?? 0) : y < 100 ? 1 : 0), { day: 0.4, rain: 0.6 });
  let maxLive = 0;
  run(S, 900, (P, cam) => {
    let live = 0;
    for (let i = 0; i < P.n; i++) {
      if (!(P.flag[i] & 4)) continue;
      live++;
      const d = Math.hypot(P.pos[i * 3] - cam.position.x, P.pos[i * 3 + 1] - cam.position.y, P.pos[i * 3 + 2] - cam.position.z);
      assert.ok(d >= MIN_D * 0.8 - 0.05 || P.life[i] <= 0.001, `ambient particle ${d.toFixed(2)} blocks from the eye`);
      assert.ok(Math.max(P.col[i * 3], P.col[i * 3 + 1], P.col[i * 3 + 2]) > 0.12, 'a black ambient particle');
    }
    maxLive = Math.max(maxLive, live);
    for (const c of S.game.creatures.list) assert.ok(Math.hypot(c.p[0] - cam.position.x, c.p[1] - cam.position.y, c.p[2] - cam.position.z) >= 3, 'a creature in your face');
  });
  assert.ok(maxLive <= AMBIENT_CAP, `ambient particles peaked at ${maxLive}`);
});

test('open air spawns nothing: no leaves, motes or embers without a source', () => {
  const S = scene(() => 0, { top: () => -1e9 });
  run(S, 600);
  let live = 0; for (let i = 0; i < S.P.n; i++) if (S.P.flag[i] & 4) live++;
  assert.equal(live, 0);
});
