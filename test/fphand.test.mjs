// The classic first-person hand (src/fphand.js): the classic matrix stack puts the arm, a sword and a block where
// classic does (lower right, in view, in front of the near plane), the sword's tip above its grip,
// the swing arc goes out and comes back, eating brings the item to the middle, the bow draw pulls it in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
const { FirstPersonHand, itemKind, bowPower } = await import('../src/fphand.js');

const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 1000); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
const armGroup = () => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.75, 0.25)); m.position.y = 0.375; g.add(m); return g; };
const pts = (mesh, M) => { const p = mesh.geometry.attributes.position, v = new THREE.Vector3(), out = []; for (let i = 0; i < p.count; i++) out.push(v.fromBufferAttribute(p, i).clone().applyMatrix4(M)); return out; };
const screen = (v) => v.clone().project(cam);

function placed(kind, s = {}) {
  const h = new FirstPersonHand(armGroup());
  const mesh = kind === 'empty' ? null : kind === 'block' ? new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)) : new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
  h.setItem(mesh, kind);
  const M = h.matrixFor(Object.assign({ equip: 0, swing: 0, eatLeft: 0, eatMax: 32, bowUsed: 0 }, s)).clone();
  return { h, M, P: pts(mesh || h.armMesh, M) };
}

test('item kinds', () => {
  assert.equal(itemKind(null), 'empty');
  assert.equal(itemKind({ name: 'stone' }, true), 'block');
  assert.equal(itemKind({ name: 'bow' }, false), 'bow');
  assert.equal(itemKind({ name: 'iron_sword', tool: 'sword' }, false), 'item');
});

test('at rest: arm, sword, block in the lower right, on screen, in front of the near plane', () => {
  for (const kind of ['empty', 'item', 'block', 'bow']) {
    const { P } = placed(kind);
    const c = P.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / P.length), n = screen(c);
    assert.ok(n.x > 0.15 && n.x < 1 && n.y < 0 && n.y > -1.2, `${kind}: centre on screen lower right (${n.x.toFixed(2)}, ${n.y.toFixed(2)})`);
    for (const v of P) assert.ok(v.z < -0.06, `${kind}: z ${v.z.toFixed(3)} too close`);
  }
});

test('the sword: the tip above the grip, the icon on screen (the classic renderItem angles)', () => {
  const { M } = placed('item');
  const g = screen(new THREE.Vector3(-0.3, -0.3, 0).applyMatrix4(M)), t = screen(new THREE.Vector3(0.45, 0.45, 0).applyMatrix4(M));
  assert.ok(t.y > g.y + 0.1, 'tip above the grip');
  assert.ok(Math.abs(t.x) < 1.05 && Math.abs(t.y) < 1, 'the tip on screen');
});

test('animations: swing out and back, eat to the middle, bow pulled in', () => {
  const o = (M) => new THREE.Vector3().applyMatrix4(M);
  const rest = placed('item').M, mid = placed('item', { swing: 0.5 }).M, end = placed('item', { swing: 0.999 }).M;
  assert.ok(o(mid).distanceTo(o(rest)) > 0.05, 'the swing moves the item');
  assert.ok(o(end).distanceTo(o(rest)) < 0.02, 'and brings it back');
  const eat = placed('item', { eatLeft: 16 }).M;
  assert.ok(screen(o(eat)).x < screen(o(rest)).x - 0.2, 'eating brings the item toward the middle');
  const bow = placed('bow', { bowUsed: 30 }).M, bowRest = placed('bow').M;
  assert.ok(screen(o(bow)).x < screen(o(bowRest)).x, 'the drawn bow comes in');
  assert.equal(bowPower(40), 1);
  assert.ok(o(placed('empty', { swing: 0.5 }).M).distanceTo(o(placed('empty').M)) > 0.05, 'the arm swings');
});

test('update: a new swing restarts the arc; the root sways with the view', () => {
  const h = new FirstPersonHand(armGroup()); h.setItem(null, 'empty');
  h.update({ dt: 0.016, swing: 0, yaw: 0, pitch: 0 });
  h.update({ dt: 0.016, swing: 6, yaw: 0, pitch: 0 }); assert.ok(h.swingF < 0.1);
  h.update({ dt: 0.016, swing: 5, yaw: 0.5, pitch: 0 });
  const e = new THREE.Euler().setFromRotationMatrix(h.root.matrix, 'YXZ'); assert.ok(Math.abs(e.y) > 0.01, 'lags the turn');
});
