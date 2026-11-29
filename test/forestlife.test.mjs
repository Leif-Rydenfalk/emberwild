// The living forest (src/forestlife.js) without a browser: a synthetic wood (grass at y 64, oak trunks with crowns
// every 7 blocks, a pond), a fake camera and audio. By day squirrels, rabbits and deer appear and flee when the player
// walks at them; at night owls perch on crowns and eyes glint in the dark that go out when you stare at them;
// the instance buffers stay finite and within budget, and a frame of the sim stays cheap.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { BY_NAME as B } from '../src/blocks.js';
import { ForestLife } from '../src/forestlife.js';

const G = 64, POND = (x, z) => (x - 4) ** 2 + (z + 10) ** 2 < 9;
const tree = (x, z) => { const tx = Math.round(x / 7) * 7, tz = Math.round(z / 7) * 7; return { tx, tz, trunk: x === tx && z === tz && !(Math.abs(tx) < 8 && Math.abs(tz) < 8) && (tx + tz) % 14 !== 0 }; };
function block(x, y, z) {
  if (POND(x, z)) return y < G - 1 ? B.dirt : y === G - 1 ? B.water : 0;
  if (y < G - 1) return B.dirt; if (y === G - 1) return B.grass;
  const { tx, tz, trunk } = tree(x, z), has = !(Math.abs(tx) < 8 && Math.abs(tz) < 8) && (tx + tz) % 14 !== 0;
  if (trunk && y < G + 5) return B.oak_log;
  if (has && y >= G + 4 && y <= G + 6 && Math.abs(x - tx) <= 2 && Math.abs(z - tz) <= 2) return B.oak_leaves;
  return 0;
}
function game(daylight) {
  const u = { skyLight: { value: new THREE.Color(0.7, 0.75, 0.9).multiplyScalar(daylight) }, ambient: { value: new THREE.Color(0.01, 0.01, 0.015) }, keyRad: { value: new THREE.Color(1.8, 1.7, 1.5).multiplyScalar(daylight) },
    keyDir: { value: new THREE.Vector3(0.3, 0.8, 0.2) }, exposure: { value: 0.42 }, toneInline: { value: 0 }, fogNear: { value: 80 }, fogFar: { value: 128 }, fogColor: { value: new THREE.Color(0.6, 0.7, 0.9) } };
  const world = { dim: 0, uniforms: u, get: (x, y, z) => block(Math.floor(x), Math.floor(y), Math.floor(z)),
    top: (x, z, from = 999) => { for (let y = Math.min(from, G + 10); y > 0; y--) if (block(x, y, z) > 0 && block(x, y, z) !== B.water) return y; return -1; },
    _light: (x, y, z) => { const covered = world.top(Math.floor(x), Math.floor(z)) > y; return ((covered ? 9 : 15) << 4); } };
  const camera = new THREE.PerspectiveCamera(70, 1.6, 0.1, 500); camera.position.set(0.5, G + 1.6, 0.5); camera.lookAt(0.5, G + 1.6, -20);
  const sounds = [];
  const audio = { ctx: {}, voice: (p, pos, maxD, vol) => ({ t: 0, pos }), noise: () => sounds.push('noise'), seq: () => sounds.push('seq'), done() {} };
  return { world, camera, scene: new THREE.Scene(), audio, sounds, daylight, player: { pos: camera.position, yaw: 0 }, particles: { burst() {} }, ambientFx: { add() { return true; } } };
}
function run(f, g, secs, env, each) { for (let i = 0; i < secs * 30; i++) { each?.(i); f.update(1 / 30, env); } }

test('by day: squirrels on trunks, rabbits and a deer herd at the forest edge; they flee', () => {
  const g = game(1), f = new ForestLife(g), env = { day: 0.5, biome: 'forest', R: 1 };
  const seen = new Set();
  run(f, g, 120, env, () => f.list.forEach((c) => seen.add(c.sp)));
  assert.ok(seen.has('squirrel'), 'a squirrel ' + [...seen]);
  assert.ok(seen.has('rabbit'), 'a rabbit');
  assert.ok(seen.has('deer'), 'deer');
  for (const c of f.list.filter((c) => c.sp === 'squirrel')) assert.equal(g.world.get(c.trunk[0], Math.floor(c.p[1]), c.trunk[1]), B.oak_log, 'on its trunk');
  // walk at the nearest deer: the herd flees
  const deer = f.list.find((c) => c.sp === 'deer');
  if (deer) { g.camera.position.set(deer.p[0] + 10, deer.p[1] + 1.6, deer.p[2]); run(f, g, 1, env); assert.ok(deer.herd.flee, 'the herd bolts'); }
  assert.ok(f.mesh.count > 0 && f.mesh.count <= 1400);
  assert.ok([...f.mesh.instanceMatrix.array.slice(0, f.mesh.count * 16)].every(Number.isFinite), 'finite matrices');
});

test('at night: owls on crowns, eyes in the dark that go out when stared at; howls and footsteps', () => {
  const g = game(0.05), f = new ForestLife(g), env = { day: 0.1, biome: 'dark_forest', R: 1, evil: 0.5 };
  f.danger = 1.5; const seen = new Set();
  run(f, g, 240, env, () => { f.list.forEach((c) => seen.add(c.sp)); g.camera.position.x += 0.08; g.camera.position.z -= 0.05; });   // walking
  assert.ok(seen.has('owl'), 'an owl ' + [...seen]);
  assert.ok(seen.has('eyes'), 'eyes in the dark');
  assert.ok(g.sounds.length > 0, 'the woods make sound');
  let e = null; for (let i = 0; i < 3600 && !(e = f.list.find((c) => c.sp === 'eyes' && c.fade > 0.9)); i++) f.update(1 / 30, env);
  assert.ok(e, 'eyes to stare at');
  { g.camera.lookAt(e.p[0], e.p[1] + 0.7, e.p[2]); for (let i = 0; i < 60; i++) f.update(1 / 30, env); assert.equal(e.fadeTo, 0, 'stared at: gone'); }
});

test('a frame of the sim is cheap', () => {
  const g = game(1), f = new ForestLife(g), env = { day: 0.5, biome: 'forest', R: 1 };
  run(f, g, 60, env);
  const t0 = performance.now(); for (let i = 0; i < 300; i++) f.update(1 / 60, env);
  const ms = (performance.now() - t0) / 300;
  assert.ok(ms < 1.5, `${ms.toFixed(3)} ms per frame with ${f.list.length} creatures`);
});

test('forest predators: no gloomwolf or hollowstag near spawn; the stalker freezes when watched and closes in from behind', async () => {
  const { SPAWNS, weightOf } = await import('../src/spawns.js');
  await import('../src/mobs/forest.js');
  const { MOBS } = await import('../src/entities.js'), { AI } = await import('../src/registry.js');
  const row = (t) => SPAWNS.overworld.monster.find((e) => e.type === t);
  const ctx = (biome, danger) => ({ cat: 'monster', biome, dark: true, night: true, cave: false, danger });
  assert.equal(weightOf(row('gloomwolf'), ctx('forest', 0)), 0, 'none round spawn');
  assert.ok(weightOf(row('gloomwolf'), ctx('old_pine_taiga', 0.5)) > 0, 'packs further out');
  assert.equal(weightOf(row('gloomwolf'), ctx('plains', 1)), 0, 'only in the woods');
  assert.equal(weightOf(row('hollowstag'), ctx('dark_forest', 0.4)), 0);
  assert.ok(weightOf(row('hollowstag'), ctx('dark_forest', 1)) > 0, 'the old woods far out');
  assert.ok(MOBS.gloomwolf.hostile && MOBS.hollowstag.model && AI.stalker);
  // the wolf 12 blocks north (-z) of the player; the player looks north (yaw 0) = sees it
  const game = { daylight: 0.05, player: { yaw: 0, health: 20, pos: { x: 0, y: 64, z: 0 } } };
  const e = { def: MOBS.gloomwolf, health: 14, ai: { t: 0, cd: 1 }, pos: { x: 0, y: 64, z: -12 } };
  const c = { game, target: true, dist: 12, dx: 0, dy: 0, dz: 12, face() {} };
  let r = AI.stalker({}, e, c); assert.deepEqual([r.mx, r.mz], [0, 0], 'watched: holds still');
  game.player.yaw = Math.PI;   // back turned
  r = AI.stalker({}, e, c); assert.ok(r.mz > 0, 'unseen: closes in');
});
