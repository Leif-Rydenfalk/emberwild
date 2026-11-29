// Section visibility culling (src/world.js cull / applyCull) with fabricated columns: a flood from the camera's section
// through faces the workers found joined by air (worker.js sectionConn). Caves sealed under solid rock are not drawn from
// the surface, the surface is not drawn from inside a sealed cave, a fresh group buffer takes the last verdict at once,
// and anything unknown counts as open (a mistake may only draw too much, never a hole). Fresh region buffers take the last
// verdict at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';

class FakeWorker { postMessage() {} terminate() {} }
globalThis.Worker = FakeWorker;
const { World } = await import('../src/world.js');

const gen = new WG.WorldGen(42);
const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 500);
const game = { scene: new THREE.Scene(), renderer: null, camera, settings: {}, gen, player: { pos: new THREE.Vector3(8, 72, 8), vel: new THREE.Vector3(), yaw: 0, pitch: 0 } };
const world = new World(game);
world.init(42, []); world.setDim(0);
world.rd = 3;   // flood box: rd + 3 = 6 columns each way

const ALL = 0x7fff, SENT = [0, 1, 2, 3, 4, 5];
// every column of the flood box: sections 0-1 a cave layer (open), 2 solid rock (no face pairs), 3-5 open air
const mkCol = (cx, cz) => ({ cx, cz, fadeT: null, secs: new Map(), light: new Map(), conn: new Map(SENT.map(cy => [cy, cy === 2 ? 0 : ALL])), slots: new Map(), needVol: new Set(), meshes: [], sent: SENT, sig: 'x', want: new Set(SENT), jobs: 0, ready: true, gotData: true, band: null });
for (let cx = -6; cx <= 6; cx++) for (let cz = -6; cz <= 6; cz++) world.cols.set(world.key(cx, cz), mkCol(cx, cz));

const look = (x, y, z, tx, ty, tz) => { camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); camera.updateMatrixWorld(true); world._cullCx = null; world._cullT = 0; world.cull(performance.now() + 1e6); };

test('from the surface: the sealed cave layer under the rock is not visible, the rock top and the air are', () => {
  look(8, 4 * 16 + 8, 8, 60, 20, 8);   // standing in air, looking out and down
  assert.ok(world.vis.has('0,0,4') && world.vis.has('2,0,3'), 'air sections');
  assert.ok(world.vis.has('3,0,2'), 'the rock layer itself (its top faces are seen)');
  for (const sk of ['3,0,1', '3,0,0', '5,1,1', '-2,0,0']) assert.ok(!world.vis.has(sk), 'cave hidden: ' + sk);
});

test('from inside the sealed cave: the surface is not visible', () => {
  look(8, 8, 8, 60, 70, 8);   // in the cave, looking out and up
  assert.ok(world.vis.has('2,0,0') && world.vis.has('2,0,1'), 'cave sections');
  for (const sk of ['3,0,3', '3,0,4', '4,1,5']) assert.ok(!world.vis.has(sk), 'surface hidden: ' + sk);
});

test('unknown connectivity counts as open: a column with no conn data lets the flood through', () => {
  const c = world.cols.get(world.key(2, 0)); const saved = c.conn; c.conn = new Map();
  look(8, 4 * 16 + 8, 8, 60, 20, 8);
  assert.ok(world.vis.has('2,0,1'), 'reached through the unknown rock section');
  c.conn = saved;
});

// a 'mesh' reply for the group of column (0,0): one opaque quad per section of each member
function reply(members) {
  const secr = [], ranges = []; let v = 0;
  for (const [mx, mz] of members) for (const cy of SENT) { secr.push([mx, mz, cy, v, 4]); ranges.push([mx, mz, cy, v, 4]); v += 4; }
  const opaque = { v, pos: new Float32Array(v * 3).fill(1), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2), tile: new Uint16Array(v), secr, ranges };
  return { t: 'mesh', dim: world.dim, cx: 0, cz: 0, gx: 0, gz: 0, members, es: 0, list: SENT, mesh: { opaque, cutout: null, trans: null }, data: null, light: {}, vols: {}, gen: world.gen, baseY: 0, y0: 0, y1: 96, ms: 1 };
}

test('fresh region buffers draw only their visible sections from the first frame (draw groups over the visible runs)', () => {
  look(8, 4 * 16 + 8, 8, 60, 20, 8);
  const members = [[0, 0], [1, 0], [0, 1], [1, 1]];
  world.doSwap({ m: reply(members), c: world.cols.get(world.key(0, 0)), vols: {} });
  // sections 0-3 of the four columns share region 0,0,0; 4-5 sit in region 0,1,0 (REG_Y 4)
  const low = world.groups.get(world.regKey(0, 0, 0)), high = world.groups.get(world.regKey(0, 4, 0));
  const op = (g) => g.meshes.find(m => m.userData.part === 'opaque');
  const drawn = (g) => { const geo = op(g).geometry; return geo.groups.length ? geo.groups.reduce((a, x) => a + x.count, 0) : geo.drawRange.count; };
  assert.ok(Array.isArray(op(low).material), 'material array while some of its sections are hidden');
  assert.ok([world.mats.opaque, world.mats.opaqueFade].includes(op(low).material[0]), 'the opaque material (dithering in: new sections of a shown column)');
  assert.ok(!Array.isArray(op(high).material), 'all visible: one plain draw over the whole buffer');
  // per member: sections 2..5 drawn (4 quads = 24 indices), 0..1 not
  assert.equal(drawn(low) + drawn(high), members.length * 4 * 6, 'only the visible sections\' indices');
  for (const g of op(low).geometry.groups) assert.equal(g.start % 24, 12, 'each run starts at section 2 of a member');
  // the camera drops into the cave: the flood flips, the same buffers now draw only the cave sections
  look(8, 8, 8, 60, 70, 8);
  assert.equal(drawn(low) + drawn(high), members.length * 3 * 6, 'cave 0-1 and the rock 2 (its underside)');
  assert.equal(drawn(high), 0, 'the air above: nothing');
  // cull off: plain materials, no groups
  world.cullOn = false; for (const g of [low, high]) { g.cullSig = null; world.applyCull(g); assert.ok(!Array.isArray(op(g).material) && !op(g).geometry.groups.length); }
  world.cullOn = true;
});

test('the flood reuses its visited buffer (no fresh 7 MB array per flood)', () => {
  look(8, 4 * 16 + 8, 8, 60, 20, 8);
  const buf = world._cullSeen;
  look(8, 4 * 16 + 8, 8, -60, 20, 8);
  assert.equal(world._cullSeen, buf);
  assert.ok(buf.length < 2e6, 'sized to the flood box: ' + buf.length);
});

test('turning never changes what is hidden (no pop-in when looking back fast); a new section re-floods at once', () => {
  look(8, 4 * 16 + 8, 8, 60, 20, 8);
  const hid = (k) => !world.vis.has(k), probe = ['3,0,1', '-3,0,1', '0,3,0', '2,0,4', '-2,-2,5'];
  const ref = probe.map(hid);
  for (let a = 0; a < 24; a++) {   // a full fast turn, frame by frame: the flood does not even run again
    const t = world._cullT;
    camera.lookAt(8 + Math.cos(a / 24 * 6.283) * 50, 60, 8 + Math.sin(a / 24 * 6.283) * 50); camera.updateMatrixWorld(true);
    world.cull(performance.now() + 2e6 + a);
    assert.equal(world._cullT, t, 'no re-flood on a pure turn');
    assert.deepEqual(probe.map(hid), ref);
  }
  camera.position.set(8, 8, 8); camera.updateMatrixWorld(true); world.cull(performance.now() + 3e6);   // dropped into the cave
  assert.ok(world.vis.has('2,0,0') && !world.vis.has('3,0,4'), 'flipped in the same call');
});

test('the flood is cheap (typed arrays): under 15 ms for the whole box even on a loaded box', () => {
  let worst = 0;
  for (let i = 0; i < 5; i++) { const t = performance.now(); look(8, 4 * 16 + 8 + (i % 2) * 16, 8, 60, 20, 8); worst = Math.max(worst, performance.now() - t); }
  assert.ok(worst < 15, 'flood ' + worst.toFixed(1) + ' ms');
});
