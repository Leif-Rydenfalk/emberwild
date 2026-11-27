// Mob art (src/mobs/art): the pure painter's net layout, every species x variant (x outfit) builds and paints, every mob
// with a model has a look, the model contract other systems use (collar, saddle, packs, bolt, lid, heads, dyed wool),
// reskinning, and the animator on live-like entities (walking, baby, sheared, tamed, swimming, dying).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { Net, coat, eyes, ramp, hex } from '../src/mobs/art/paint.js';

// just enough canvas for the atlas (nothing is uploaded in node)
const ctx = { putImageData() {}, fillRect() {}, fillStyle: '' };
globalThis.document ||= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
globalThis.ImageData ||= class { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } };

const { MOBS } = await import('../src/entities.js');
for (const m of ['hostile', 'folk', 'raiders', 'realm', 'realm_folk', 'empire', 'animals', 'companions']) await import(`../src/mobs/${m}.js`);
await import('../src/systems/parity/fauna.js');
await import('../src/systems/parity/bestiary.js');
const ART = await import('../src/mobs/art/index.js');
const { blueprint } = await import('../src/mobs/art/rig.js');
const { stats } = await import('../src/mobs/art/atlas.js');

test('net layout: the classic box unwrap, faces side by side round the band', () => {
  const n = new Net(8, 12, 4);
  assert.equal(n.w, 24); assert.equal(n.h, 16);
  assert.deepEqual(n.f.nz, { x: 4, y: 4, w: 8, h: 12 });
  assert.deepEqual(n.f.py, { x: 4, y: 0, w: 8, h: 4 });
  assert.deepEqual(n.f.pz, { x: 16, y: 4, w: 8, h: 12 });
  coat(n, { c: '#8a5a30', kind: 'smooth' });
  for (const F of Object.values(n.f)) for (let y = F.y; y < F.y + F.h; y++) for (let x = F.x; x < F.x + F.w; x++) assert.equal(n.get(x, y)[3], 255, 'every face texel painted');
  // the baked light: the top rows of a side are lighter than the bottom rows
  const lum = (x, y) => { const c = n.get(x, y); return c[0] + c[1] + c[2]; };
  assert.ok(lum(8, 4) > lum(8, 15), 'lit from above');
  const r = ramp('#808080'); assert.equal(r.length, 7); assert.ok(r[0][0] < r[6][0]);
  eyes(n, 'nz', { y: 3, w: 2, h: 2, sep: 2, glow: true, style: 'glow', iris: '#ff00ff' });
  assert.ok(n.glow, 'glowing eyes mark the glow layer');
});

test('every mob with a model has a look; every species x variant builds and paints', () => {
  const missing = ART.missing();
  assert.deepEqual(missing, [], 'mobs without art: ' + missing.join(', '));
  for (const [id, sp] of Object.entries(ART.SPECIES)) {
    const outs = sp.outfits ? sp.outfits.slice(0, 4).concat(sp.outfits.slice(-2)) : [''];
    for (let v = 0; v < (sp.variants || 1); v++) for (const o of outs) {
      const bp = blueprint(sp, v, o);
      const names = new Set();
      for (const p of bp.parts) {
        assert.ok(!names.has(p.n), `${id}: duplicate part ${p.n}`);
        if (p.p) assert.ok(names.has(p.p), `${id}: ${p.n} hangs on ${p.p} before it exists`);
        names.add(p.n);
        if (p.box) { assert.ok(bp.geo[p.n], `${id}: ${p.n} has geometry`); for (const k of p.box) assert.ok(k > 0 && k < 64, `${id}.${p.n} size`); }
      }
      assert.ok(sp.headless || bp.parts.some(p => p.role === 'head' || p.n === 'head'), `${id} has a head`);
    }
  }
  const s = stats();
  assert.ok(!s.full, 'atlas has room'); assert.ok(s.fill < 0.6, 'atlas fill ' + s.fill);
});

test('variants: seeds spread over every look; a look is stable for its seed', () => {
  const sp = ART.SPECIES.dunrunner, seen = new Map();
  for (let s = 0; s < 4000; s++) { const v = ART.variantOf(sp, s * 7919 + 13); seen.set(v, (seen.get(v) || 0) + 1); }
  assert.equal(seen.size, sp.variants);
  for (const n of seen.values()) assert.ok(n > 4000 / sp.variants * 0.5);
  assert.equal(ART.variantOf(sp, 12345), ART.variantOf(sp, 12345));
});

test('model contract: shared geometry, one material per mob, the parts other systems reach for', () => {
  const a = MOBS.greymaw.model(1), b = MOBS.greymaw.model(1);
  assert.ok(a.head && a.legs.length === 4 && a.collar && a.collar.visible === false);
  assert.equal(a.meshes.body.geometry, b.meshes.body.geometry, 'same look shares geometry');
  assert.notEqual(a.meshes.body.material, b.meshes.body.material, 'own material: the hurt flash never bleeds');
  assert.equal(a.meshes.body.material, a.meshes.head.material, 'one material for the whole mob');
  const sheep = MOBS.woolback.model(3);
  const proxy = sheep.root.children[0];
  assert.ok(proxy.material?.color, 'root.children[0] carries the dyed wool material (src/animals.js tintBody)');
  assert.equal(proxy.material, sheep.meshes.fleece.material);
  assert.ok(MOBS.dunrunner.model(5).saddle && MOBS.dunrunner.model(5).packs);
  assert.ok(MOBS.longear.model(5).packs && MOBS.packhorn.model(5).saddle && MOBS.snoutling.model(5).saddle);
  assert.ok(MOBS.reaver.model(1).bolt && MOBS.reaver.model(1).arms.length === 2);
  assert.ok(MOBS.pale_shell.model(1).lid);
  assert.equal(MOBS.ashen_triad.model(1).heads.length, 3);
  assert.ok(MOBS.lampwraith.model(1).rods.length === 8 && MOBS.magma_blob.model(1).body);
  assert.ok(MOBS.hearthfolk.model(1).parts.hat, 'folk hat group for src/villagers/gear.js');
  // reskin: another coat on the same meshes
  const h = MOBS.dunrunner.model(1), g0 = h.meshes.body.geometry;
  let s2 = 2; while (ART.variantOf(ART.SPECIES.dunrunner, s2) === h.v) s2++;
  h.reskin(s2); assert.notEqual(h.meshes.body.geometry, g0); assert.equal(h.skin, s2);
  const f = MOBS.hearthfolk.model(7); f.reskin(7, 'farmer'); assert.equal(f.outfit, 'farmer'); assert.ok(f.parts.brim.visible); f.reskin(7, 'cleric'); assert.ok(!f.parts.brim.visible && f.parts.mitre.visible);
});

test('animator: every mob walks, looks, grows, dies without throwing; poses land', () => {
  const game = { player: { pos: new THREE.Vector3(2, 0, -3) } };
  for (const id of Object.keys(ART.SPECIES)) {
    if (!MOBS[id]) continue;
    const m = MOBS[id].model(11);
    const e = { id: 1, type: id, def: MOBS[id], model: m, mesh: m.root, pos: new THREE.Vector3(), vel: new THREE.Vector3(0.08, 0, 0), walk: 3, yaw: 0, onGround: true, h: 1, hurt: 0, dead: 0 };
    for (const t of [0, 0.5, 7.3]) m.anim(e, t, game, 0.5);
    Object.assign(e, { age: -100, sheared: true, tamed: true, collar: 'blue', onGround: false, hurt: 5, attackAnim: 4 });
    m.anim(e, 2, game, 0.5);
    e.dead = 8; m.anim(e, 3, game, 1);
    assert.ok(Math.abs(m.root.rotation.z - Math.PI / 2) < 0.2, id + ' tips over on death');
  }
  const sheep = MOBS.woolback.model(1), e = { id: 2, def: MOBS.woolback, vel: new THREE.Vector3(), pos: new THREE.Vector3(), sheared: true, onGround: true };
  sheep.anim(e, 1, null, 1); assert.ok(sheep.wool.every(w => !w.visible), 'shorn: the wool parts hide');
  e.sheared = false; sheep.anim(e, 1, null, 1); assert.ok(sheep.wool.every(w => w.visible));
  const kid = MOBS.lowhorn.model(1), k = { id: 3, def: MOBS.lowhorn, vel: new THREE.Vector3(), pos: new THREE.Vector3(), age: -10, onGround: true };
  kid.anim(k, 1, null, 1); assert.ok(kid.head.scale.x > 1.2, 'babies have the big head');
});

test('individuals: size, build, age, scars and the limp show on the model', () => {
  const m = MOBS.crawler.model(5), e = { id: 9, type: 'crawler', def: MOBS.crawler, model: m, mesh: m.root, pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: true,
    ind: { seed: 77, size: 1.6, traits: ['strong'], defects: ['old', 'limp'], scars: ['torn_ear', 'scarred'], age: 'adult' } };
  m.anim(e, 1, null, 1);
  assert.ok(m.inner.scale.x > 1.6 * 1.1, 'a big strong one is bigger');
  assert.ok(m.limp, 'limp in the gait');
  const base = m.mats.base.userData.base; assert.ok(Math.abs(base.r - base.g) < 0.2 && base.r < 1, 'old: greyer and duller');
  const cow = MOBS.lowhorn.model(5), c = { id: 10, type: 'lowhorn', def: MOBS.lowhorn, model: cow, mesh: cow.root, pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: true, ind: { seed: 3, traits: [], defects: [], scars: ['broken_horn', 'torn_ear'] } };
  cow.anim(c, 1, null, 1);
  assert.ok(!cow.parts.hornL2.visible && !cow.ears[0].visible, 'snapped horn, torn ear');
});

test('instancing: many mobs of a few kinds draw as one instanced mesh per part, every look through a uv offset', async () => {
  const { MobBatch } = await import('../src/mobs/art/batch.js');
  const group = new THREE.Group(), list = [];
  for (let i = 0; i < 160; i++) {
    const type = ['crawler', 'woolback', 'mirewalker', 'dunrunner'][i % 4], m = MOBS[type].model(i * 7919);
    m.root.position.set(i % 20, 0, Math.floor(i / 20)); group.add(m.root);
    list.push({ id: i, type, def: MOBS[type], model: m, mesh: m.root });
  }
  const B = new MobBatch(group); B.update(list);
  const parts = ['crawler', 'woolback', 'mirewalker', 'dunrunner'].reduce((a, t) => a + Object.keys(MOBS[t].model(1).meshes).length, 0);
  assert.ok(B.instances > 160 * 8, 'every visible part is an instance: ' + B.instances);
  assert.ok(B.draws <= parts + 4, `draws ${B.draws} <= one per kind x part (${parts})`);
  assert.ok(list.every(e => e.model.batched && !e.model.meshes.head.visible), 'own meshes hidden while batched');
  // looks differ only by uv offset; the horse coats are not all the same
  const offs = new Set(list.filter(e => e.type === 'dunrunner').map(e => e.model.uvOff.join(','))); assert.ok(offs.size > 5);
  // a dying mob draws on its own (fade)
  list[0].model.dying = true; B.update(list); assert.ok(!list[0].model.batched && list[0].model.meshes.head.visible);
});

test('footfalls: each leg lands once per stride, near the player only', () => {
  const steps = [], game = { player: { pos: new THREE.Vector3(3, 0, 0) }, events: { emit: (n, o) => n === 'footfall' && steps.push(o) } };
  const m = MOBS.dunrunner.model(1), e = { id: 4, type: 'dunrunner', def: MOBS.dunrunner, model: m, mesh: m.root, pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: true, w: 1.4, h: 1.6 };
  for (let f = 0; f < 240; f++) { m.root.position.x = f * 0.05; e.pos.x = m.root.position.x; m.anim(e, f / 60, game, 1); }   // 12 blocks at 3 blocks/s
  const per = [0, 1, 2, 3].map(i => steps.filter(s => s.leg === i).length);
  assert.ok(per.every(n => n >= 3 && Math.abs(n - per[0]) <= 1), 'every leg steps, evenly: ' + per);
  assert.ok(steps.every(s => s.weight > 0 && Number.isFinite(s.x)));
  const n = steps.length; game.player.pos.set(500, 0, 0);
  for (let f = 240; f < 300; f++) { m.root.position.x = f * 0.05; e.pos.x = m.root.position.x; m.anim(e, f / 60, game, 1); }
  assert.equal(steps.length, n, 'silent beyond 24 blocks');
});

test('elites: crown, warm glow, pennant; drawn on their own', () => {
  const m = MOBS.mirewalker.model(2), e = { id: 11, type: 'mirewalker', def: MOBS.mirewalker, model: m, mesh: m.root, pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: true, elite: true };
  m.anim(e, 1, null, 1);
  assert.ok(m.crown && m.noBatch && m.mats.base.emissiveIntensity > 1);
  const w = MOBS.greymaw.model(2), we = { id: 12, type: 'greymaw', def: MOBS.greymaw, model: w, mesh: w.root, pos: new THREE.Vector3(), vel: new THREE.Vector3(), onGround: true, elite: true, sit: true };
  for (let f = 0; f < 60; f++) w.anim(we, f / 60, null, 1);
  assert.ok(w.crown, 'a crowned wolf'); assert.ok(w.inner.rotation.x > 0.3, 'sitting tips the body up');
});
