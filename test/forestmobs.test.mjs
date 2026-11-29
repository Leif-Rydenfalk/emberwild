// The forest predators' art (src/mobs/art/species/forest.js): the gloomwolf (lean, too-long legs, bone at the spine,
// pale glowing eyes, a too-wide toothed jaw; stalk crouch, freeze, circling lean, the leap) and the hollowstag (~2.9
// blocks at the antlers, a skull face with glowing sockets, branching antlers with moss and bones; the wrong gait, the
// head tilt toward you, the charge). Also the stalker brain's modes and the wolf's real pounce (src/mobs/forest.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';

const ctx = { putImageData() {}, fillRect() {}, fillStyle: '' };
globalThis.document ||= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
globalThis.ImageData ||= class { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } };
const { MOBS } = await import('../src/entities.js');
await import('../src/mobs/forest.js');
const ART = await import('../src/mobs/art/index.js');
const { blueprint } = await import('../src/mobs/art/rig.js');
const { Net, rng } = await import('../src/mobs/art/paint.js');
const { AI } = await import('../src/registry.js');

const box = o => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); };
const glowOf = (sp, v, n) => { const L = sp.look(v), P = sp.parts(L).find(p => p.n === n), net = new Net(...P.box); P.paint(net, rng(5), L); let k = 0; for (let i = 3; i < (net.glow?.length || 0); i += 4) if (net.glow[i]) k++; return k; };
function rig(type, seed = 11) {
  const m = ART.artModel(type, seed);
  const g = { daylight: 0.02, player: { pos: new THREE.Vector3(0, 0, -8) }, events: { emit() {} }, entities: { list: [] }, particles: { burst() {} } };
  const e = { id: 3, type, def: MOBS[type], model: m, mesh: m.root, pos: new THREE.Vector3(), yaw: 0, onGround: true, h: MOBS[type].h, w: MOBS[type].w, ai: { cd: 0, mode: 'roam' }, vel: { x: 0, y: 0, z: 0 } };
  let t = 0;
  const frame = (n = 1, move = 0) => { for (let i = 0; i < n; i++) { t += 1 / 60; if (move) { e.pos.x += move; m.root.position.x = e.pos.x; } m.anim(e, t, g, 1); } };
  return { m, g, e, frame };
}

test('both have art; every look builds', () => {
  for (const id of ['gloomwolf', 'hollowstag']) {
    assert.ok(MOBS[id].artModel, id + ' uses the art model');
    for (let v = 0; v < ART.SPECIES[id].variants; v++) assert.ok(Object.keys(blueprint(ART.SPECIES[id], v).geo).length > 20, id + ' look ' + v + ' is detailed');
  }
});

test('gloomwolf: standing on its paws, legs longer than the body is deep, a jaw wider than the skull, bone at the spine', () => {
  for (const seed of [1, 2, 3, 99]) {
    const m = ART.artModel('gloomwolf', seed), b = box(m.root), h = b.max.y - b.min.y;
    assert.ok(Math.abs(b.min.y) < 0.04, 'paws on the ground: ' + b.min.y.toFixed(3));
    assert.ok(h > 1.05 && h < 1.4, 'tall and lean: ' + h.toFixed(2));
    assert.ok(Math.abs(MOBS.gloomwolf.h - h) < 0.2, 'hitbox ' + MOBS.gloomwolf.h + ' vs ' + h.toFixed(2));
    const body = box(m.meshes.body), leg = box(m.parts.legFR);
    assert.ok(body.min.y > 0.7, 'the belly rides high on long legs: ' + body.min.y.toFixed(2));
    assert.ok(leg.max.y - leg.min.y > body.max.y - body.min.y, 'legs longer than the chest is deep');
    const jaw = box(m.meshes.jaw), head = box(m.meshes.head);
    assert.ok(jaw.max.x - jaw.min.x < head.max.x - head.min.x + 0.01 && m.meshes.jaw.geometry.parameters.width > m.meshes.muzzle.geometry.parameters.width, 'the jaw wider than the muzzle');
    for (const n of ['fangR', 'fangL', 'fangUR', 'fangUL', 'vert0', 'vert5', 'hipR']) assert.ok(m.meshes[n], n);
  }
  const sp = ART.SPECIES.gloomwolf;
  for (let v = 0; v < sp.variants; v++) assert.ok(glowOf(sp, v, 'head') >= 6, 'eyes glow, look ' + v);
});

test('hollowstag: ~2.9 blocks at the antlers, wide antlers, a skull with glowing sockets', () => {
  for (const seed of [1, 2, 77]) {
    const m = ART.artModel('hollowstag', seed), b = box(m.root), h = b.max.y - b.min.y, w = b.max.x - b.min.x;
    assert.ok(Math.abs(b.min.y) < 0.05, 'hooves on the ground: ' + b.min.y.toFixed(3));
    assert.ok(h > 2.5 && h < 3.1, 'huge: ' + h.toFixed(2));
    assert.ok(w > 1.6, 'the antlers spread wide: ' + w.toFixed(2));
    const ant = box(m.parts.antR0), body = box(m.meshes.body);
    assert.ok(ant.max.y > body.max.y + 0.4, 'the antlers tower over the back');
    let moss = 0; for (const n in m.meshes) if (/^(moss|beard|bone)[RL]/.test(n)) moss++;
    assert.ok(moss >= 6, 'moss and bones hang in the antlers: ' + moss);
  }
  const sp = ART.SPECIES.hollowstag;
  for (let v = 0; v < sp.variants; v++) assert.ok(glowOf(sp, v, 'head') >= 4, 'the sockets glow, look ' + v);
});

test('gloomwolf animation: stalk crouches, freeze holds a paw up and stops, the leap reaches; eyeshine in the dark', () => {
  const { m, e, g, frame } = rig('gloomwolf');
  frame(30);
  const y0 = m.inner.position.y;
  e.ai.mode = 'stalk'; frame(60, 0.02);
  assert.ok(m.inner.position.y < y0 - 0.08, 'the stalk crouch: ' + (m.inner.position.y - y0).toFixed(3));
  e.ai.mode = 'freeze'; frame(40);
  const fore = m.parts.foreFR, legF = m.parts.legFR;
  assert.ok(fore.rotation.x - fore.userData.r0.x < -0.8, 'a forepaw curled up: ' + (fore.rotation.x - fore.userData.r0.x).toFixed(2));
  assert.ok(m.parts.jaw.rotation.x < m.parts.jaw.userData.r0.x - 0.1, 'the jaw parts');
  const hy = m.head.rotation.y; g.player.pos.set(6, 0, -6); frame(20);
  assert.ok(Math.abs(m.head.rotation.y - hy) < 0.08, 'frozen: the head does not drift');
  assert.ok(m.eyeshine.visible && m.shineMat.opacity > 0.2, 'eyeshine in the dark, facing you: ' + m.shineMat.opacity.toFixed(2));
  g.daylight = 1; frame(60); assert.ok(m.shineMat.opacity < 0.05, 'no eyeshine by day');
  e.ai.mode = 'hunt'; e.leap = 10; e.onGround = false; frame(20);
  assert.ok(legF.rotation.x - legF.userData.r0.x > 0.8, 'the forelegs reach out in the leap');
  assert.ok(m.parts.legBR.rotation.x - m.parts.legBR.userData.r0.x < -0.6, 'the hinds kick back');
  assert.ok(m.parts.jaw.rotation.x < m.parts.jaw.userData.r0.x - 0.5, 'the jaw gapes');
});

test('hollowstag animation: the head tilts toward you, the neck tracks you far out, the charge drops it and shakes the ground', () => {
  const { m, e, g, frame } = rig('hollowstag');
  g.player.pos.set(-14, 0, -14); frame(240);
  assert.ok(Math.abs(m.head.rotation.z - m.head.userData.r0.z) > 0.2, 'the skull tilts: ' + (m.head.rotation.z - m.head.userData.r0.z).toFixed(2));
  assert.ok(Math.abs(m.parts.neck.rotation.y) > 0.25, 'the neck turned toward you 20 blocks out');
  const nx = m.parts.neck.rotation.x;
  e.ai.mode = 'hunt'; g.player.pos.set(8, 0, 0); frame(120, 0.07);
  assert.ok(m.parts.neck.rotation.x < nx - 0.3, 'the charge drops the neck: ' + (m.parts.neck.rotation.x - nx).toFixed(2));
  assert.ok(g.quake > 0, 'charging hooves shake the ground');
});

test('the stalker reports its mode; the gloomwolf leaps from a few blocks, the stag charges faster', () => {
  const game = { daylight: 0.05, player: { yaw: Math.PI, health: 20, pos: { x: 0, y: 64, z: 0 } } };
  const mk = type => ({ def: MOBS[type], health: MOBS[type].health, ai: { t: 0, cd: 1 }, pos: { x: 0, y: 64, z: -4 }, vel: { x: 0, y: 0, z: 0 }, onGround: true });
  const E = { list: [] };
  const c = d => ({ game, target: true, dist: d, dx: 0, dy: 0, dz: d, face() {} });
  const w = mk('gloomwolf');
  AI.stalker(E, w, c(12)); assert.equal(w.ai.mode, 'stalk');
  AI.stalker(E, w, c(4)); assert.equal(w.ai.mode, 'hunt');
  assert.ok(w.vel.y > 0.3 && w.vel.z > 0.3 && w.leap > 0, 'the pounce springs at you');
  const v = w.vel.y; w.vel.y = 0; AI.stalker(E, w, c(4)); assert.ok(w.vel.y === 0 && v > 0, 'and not again at once');
  game.player.yaw = 0; const w2 = mk('gloomwolf'); AI.stalker(E, w2, c(12)); assert.equal(w2.ai.mode, 'freeze');
  const s = mk('hollowstag'); s.ai.angry = 100; AI.stalker(E, s, c(10));
  assert.ok(s.ai.spd > 1.5 && s.ai.mode === 'hunt' && !(s.leap > 0), 'the stag charges, it does not leap');
});
