// Unit tests for non-blocking parallel shader warmup & target deduplication (src/warmup.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { installStubs, mapThree } from './smoke.mjs';

installStubs();
mapThree();

const THREE = await import('../vendor/three.module.js');
const { warmShaders, warmShadersAsync } = await import('../src/warmup.js');

function makeFakeGame({ withAsync = true } = {}) {
  const calls = [];
  let curRT = null;
  const rtMain = { name: 'composerRT' };
  const rtFar = { name: 'farRT' };
  const renderer = {
    getRenderTarget: () => curRT,
    setRenderTarget: (rt) => { curRT = rt; },
    compile(sc, cam, targetSc) {
      calls.push({ kind: 'sync', rt: curRT?.name || 'canvas', sc, targetSc });
      return new Set([1, 2, 3]);
    },
    ...(withAsync ? {
      async compileAsync(sc, cam, targetSc) {
        calls.push({ kind: 'async', rt: curRT?.name || 'canvas', sc, targetSc });
        return new Set([1, 2, 3]);
      },
    } : {}),
  };
  const scene = new THREE.Scene();
  const matA = new THREE.MeshBasicMaterial();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matA));
  const farScene = new THREE.Scene();
  const matFar = new THREE.ShaderMaterial();
  farScene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matFar));
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
  const game = {
    renderer,
    scene,
    camera,
    composer: { readBuffer: rtMain },
    world: { mats: { opaque: new THREE.ShaderMaterial() } },
    lod: { farScene, farRT: rtFar },
  };
  return { game, calls, rtMain, rtFar };
}

test('warmShaders deduplicates scene/target compiles and never compiles main warm against farRT', () => {
  const { game, calls } = makeFakeGame({ withAsync: false });
  const ms = warmShaders(game);
  assert.ok(ms >= 0);
  assert.equal(game._warmed, true);
  assert.equal(game.stats_warm.async, false);

  // Main warm compiles ONLY for canvas and composerRT (2 calls, NOT farRT, and NO redundant scene compile)
  const mainCalls = calls.filter(c => c.targetSc === game.scene);
  assert.equal(mainCalls.length, 2, `expected 2 main-scene compile targets, got ${mainCalls.length}`);
  assert.deepEqual(mainCalls.map(c => c.rt), ['canvas', 'composerRT']);

  // farWarm compiles ONLY against farScene on farRT
  const farCalls = calls.filter(c => c.targetSc === game.lod.farScene);
  assert.equal(farCalls.length, 1);
  assert.equal(farCalls[0].rt, 'farRT');

  // Calling warmShaders a second time is a 0-cost no-op
  const prevLen = calls.length;
  warmShaders(game);
  assert.equal(calls.length, prevLen, 'second warmShaders call must be a no-op');
});

test('warmShadersAsync uses renderer.compileAsync when available and marks game._warmed', async () => {
  const { game, calls } = makeFakeGame({ withAsync: true });
  const ms = await warmShadersAsync(game);
  assert.ok(ms >= 0);
  assert.equal(game._warmed, true);
  assert.equal(game.stats_warm.async, true);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(c => c.kind === 'async'), 'all compile calls must use compileAsync');
  assert.deepEqual(calls.map(c => c.rt), ['canvas', 'composerRT', 'farRT']);

  // Subsequent synchronous warmShaders() skips re-compiling
  warmShaders(game);
  assert.equal(calls.length, 3);
});
