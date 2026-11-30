// A guard's gear (src/villagers/gear.js): the field pack hangs OUTSIDE the back and the breastplate sits on the chest.
// Leif 2026-11-30 (report 101533-356): "is that a bag behind his back? ... he should hold it behind him, not inside him"
// - the old 8.8 x 9 x 5.2 plate sat inside the 6-deep tunic. The hearthfolk tunic is 8 wide, 11 tall (y 10..21), 6 deep
// (z -3..3) and the head 8 x 8 x 8 above it (y 21..29, z -4..4); +z is the back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PACK_PARTS, equip } from '../src/villagers/gear.js';

const inside = ([w, h, d, , x, y, z], box) => {
  const [x0, x1, y0, y1, z0, z1] = box, e = 0.01;
  return x - w / 2 < x1 - e && x + w / 2 > x0 + e && y - h / 2 < y1 - e && y + h / 2 > y0 + e && z - d / 2 < z1 - e && z + d / 2 > z0 + e;
};
const BODY = [-4, 4, 10, 21, -3, 3], HEAD = [-4, 4, 21, 29, -4, 4];

test('the pack is detailed and every piece sits outside the tunic and the head', () => {
  assert.ok(PACK_PARTS.length >= 12, 'sack, fold, flap, lip, straps, buckles, pouch, blanket, ties, shoulder straps');
  for (const p of PACK_PARTS) {
    assert.ok(!inside(p, BODY), `inside the body: ${JSON.stringify(p)}`);
    assert.ok(!inside(p, HEAD), `inside the head: ${JSON.stringify(p)}`);
  }
  const back = PACK_PARTS.filter(p => p[6] > 0);
  assert.ok(back.length >= 10 && back.every(p => p[6] - p[2] / 2 >= 3 - 1e-6), 'the pack hangs behind the back (+z)');
  assert.ok(PACK_PARTS.some(p => p[3] === 'metal'), 'buckles in the armour tier colour');
});

test('a guard gets the front plate and the pack; a worker gets neither', async () => {
  const THREE = await import('../vendor/three.module.js');
  const mk = () => { const root = new THREE.Group(), head = new THREE.Group(); root.add(head); return { type: 'hearthfolk', health: 20, model: { root, head } }; };
  const g = mk(); equip(g, 1e9, true);
  const meshes = g.gearParts.filter(m => m.parent === g.model.root);
  assert.ok(meshes.length >= PACK_PARTS.length + 2, `plate, rim and pack (box model: on the root) (${meshes.length})`);
  for (const m of meshes.slice(0, PACK_PARTS.length + 2)) {   // plate, rim, pack (the held blade comes after)
    const s = m.geometry.parameters, p = m.position.clone().multiplyScalar(16);
    const part = [s.width * 16, s.height * 16, s.depth * 16, '', p.x, p.y, p.z];
    assert.ok(!inside(part, BODY), `guard gear inside the body: ${part.map(v => typeof v === 'number' ? v.toFixed(2) : v)}`);
  }
  const w = mk(); equip(w, 0, false);
  assert.ok(w.gearParts.every(m => m.position.z < 0), 'a worker only holds a tool in front');
});

test('on the art rig the plate and pack ride the body group (scaled, moving with the tunic), not the unscaled root', () => {
  return import('../vendor/three.module.js').then((THREE) => {
    const root = new THREE.Group(), inner = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
    inner.scale.setScalar(0.92); root.add(inner); body.position.y = 10 / 16; inner.add(body, head);
    const e = { type: 'hearthfolk', health: 20, model: { root, inner, head, parts: { body }, sp: { scale: 0.92 } } };
    equip(e, 1e9, true);
    const onBody = e.gearParts.filter(m => m.parent === body);
    assert.equal(onBody.length, PACK_PARTS.length + 2);
    const sack = onBody[2]; assert.ok(Math.abs(sack.position.y * 16 + 10 - PACK_PARTS[0][5]) < 1e-6, 'model-space height kept');
  });
});
