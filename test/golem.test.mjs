// The bellward (iron golem) art: tall (~3 blocks, its hitbox matches), the head is the top of it, long arms whose fists
// nearly reach the ground, glow pixels (eyes, core) in the emissive layer, and its animation: footfalls shake the
// ground for a player close by, an attack lifts both arms overhead then slams them down (src/mobs/art/species/golem.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';

const ctx = { putImageData() {}, fillRect() {}, fillStyle: '' };
globalThis.document ||= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
globalThis.ImageData ||= class { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } };
const { MOBS } = await import('../src/entities.js');
await import('../src/mobs/folk.js');
const ART = await import('../src/mobs/art/index.js');
const { blueprint } = await import('../src/mobs/art/rig.js');

const box = o => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); };

test('bellward: tall, hunched, long arms, the hitbox matches', () => {
  for (const seed of [13, 7932]) {
    const m = ART.artModel('bellward', seed), b = box(m.root), h = b.max.y - b.min.y;
    assert.ok(h > 2.95 && h < 3.35, 'about three blocks tall: ' + h.toFixed(2));
    assert.ok(Math.abs(MOBS.bellward.h - h) < 0.25, 'hitbox ' + MOBS.bellward.h + ' vs model ' + h.toFixed(2));
    const head = box(m.meshes.head), sh = box(m.meshes.shoulderL), fist = box(m.meshes.fistR);
    assert.ok(head.max.y > sh.max.y + 0.1, 'the head shows above the pauldrons');
    assert.ok(head.max.y - head.min.y < 0.8, 'a small head');
    assert.ok(fist.min.y < 0.35, 'the fists nearly drag: ' + fist.min.y.toFixed(2));
  }
});

test('bellward: eyes and core glow in the emissive layer, both looks', async () => {
  const { Net, rng } = await import('../src/mobs/art/paint.js');
  const sp = ART.SPECIES.bellward;
  for (let v = 0; v < sp.variants; v++) {
    const L = sp.look(v), parts = sp.parts(L);
    for (const n of ['head', 'body']) {
      const P = parts.find(p => p.n === n), net = new Net(...P.box);
      P.paint(net, rng(5), L);
      let lit = 0; for (let i = 3; i < (net.glow?.length || 0); i += 4) if (net.glow[i]) lit++;
      assert.ok(lit >= (n === 'head' ? 6 : 20), n + ' look ' + v + ' glows: ' + lit);
    }
  }
});

test('bellward: footfalls shake the ground near the player; the attack lifts then slams', () => {
  const m = ART.artModel('bellward', 13);
  const g = { player: { pos: new THREE.Vector3(3, 0, 0) }, events: { emit() {} }, entities: { list: [] } };
  const e = { id: 1, type: 'bellward', def: MOBS.bellward, model: m, mesh: m.root, pos: new THREE.Vector3(), yaw: 0, onGround: true, h: 2.98, w: 1.4, ai: { cd: 0 } };
  let t = 0;
  const frame = () => { t += 1 / 60; m.anim(e, t, g, 1); };
  for (let i = 0; i < 240; i++) { m.root.position.x = e.pos.x = i * 0.02; frame(); }
  assert.ok(g.quake > 0, 'a footfall shook the ground: ' + g.quake);
  // the head turned toward the player close by
  assert.ok(Math.abs(m.head.rotation.y - m.head.userData.r0.y) > 0.05, 'the head turned');
  // attack: lift (arms overhead) then the slam (arms down in front), with a bigger shake
  g.quake = 0; e.attackAnim = 5;
  const armX = () => m.arms[0].rotation.x - m.arms[0].userData.r0.x;
  let peak = 0;
  for (let i = 0; i < 16; i++) { frame(); peak = Math.max(peak, armX()); }
  assert.ok(peak > 2.2, 'the arms went up overhead: ' + peak.toFixed(2));
  for (let i = 0; i < 8; i++) frame();
  assert.ok(armX() < peak - 1, 'and came down: ' + armX().toFixed(2));
  assert.ok(g.quake > 0.5, 'the slam shook the ground: ' + g.quake);
});
