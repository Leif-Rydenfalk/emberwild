// Multiplayer wire protocol (src/net/protocol.js): MOVE and SNAP codecs, delta compression,
// inventory conservation rules the server uses to accept screen results.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/net/protocol.js';

test('MOVE round-trips pose, flags and hotbar slot in 22 bytes', () => {
  const m = { seq: 65537, x: -1234.5625, y: 71.25, z: 99999.5, yaw: 4.1, pitch: -1.2, flags: P.MF.ground | P.MF.left, sel: 7 };
  const b = P.encodeMove(m);
  assert.equal(b.byteLength, P.MOVE_BYTES);
  const d = P.decodeMove(b);
  assert.equal(d.seq, 1);                          // 16-bit sequence wraps
  assert.ok(Math.abs(d.x - m.x) < 0.01 && Math.abs(d.y - m.y) < 1e-4 && Math.abs(d.z - m.z) < 0.01);
  assert.ok(Math.abs(d.yaw - m.yaw) < 1e-3 && Math.abs(d.pitch - m.pitch) < 1e-3);
  assert.equal(d.flags, m.flags); assert.equal(d.sel, 7);
  assert.equal(P.decodeMove(new Uint8Array(5)), null);
  const bad = P.encodeMove({ ...m, x: NaN }); assert.equal(P.decodeMove(bad), null);
});

test('SNAP: create, delta update, unchanged entities cost nothing, removal', () => {
  const base = new Map(), client = new Map();
  const mob = { id: 7, kind: P.KIND.mob, type: 'mirewalker', x: 10.5, y: 64, z: -3.25, yaw: 1, pitch: 0, hp: 20, flags: P.EF.ground };
  const drop = { id: 1000001, kind: P.KIND.drop, type: '3', x: 11, y: 64.2, z: -3, yaw: 0, hp: 0, flags: 0, n: 12 };
  let b = new P.SnapBuilder(1, base); b.put(mob); b.put(drop);
  const first = b.finish();
  let r = P.decodeSnap(first, client);
  assert.deepEqual(r.created.sort((a, b) => a - b), [7, 1000001]);
  assert.equal(client.get(7).type, 'mirewalker'); assert.equal(client.get(1000001).n, 12);
  assert.ok(Math.abs(client.get(7).x - 10.5) < 1 / 64);
  // small move: 16-bit delta; the drop did not change and is not sent
  b = new P.SnapBuilder(2, base); b.put({ ...mob, x: 10.9, hp: 18, flags: P.EF.hurt }); b.put(drop);
  const second = b.finish();
  assert.ok(second.byteLength < first.byteLength / 2, `delta ${second.byteLength} vs full ${first.byteLength}`);
  r = P.decodeSnap(second, client);
  assert.deepEqual(r.updated, [7]);
  assert.ok(Math.abs(client.get(7).x - 10.9) < 1 / 64); assert.equal(client.get(7).hp, 18); assert.equal(client.get(7).flags, P.EF.hurt);
  // nothing changed: empty snapshot
  b = new P.SnapBuilder(3, base); b.put({ ...mob, x: 10.9, hp: 18, flags: P.EF.hurt }); assert.equal(b.n, 0);
  // far jump: absolute; out of range: removed
  b = new P.SnapBuilder(4, base); b.put({ ...mob, x: 5000, hp: 18, flags: P.EF.hurt }); b.prune(new Set([7]));
  r = P.decodeSnap(b.finish(), client);
  assert.equal(client.get(7).x, 5000); assert.deepEqual(r.removed, [1000001]); assert.equal(client.has(1000001), false);
});

test('conservation: rearranging is fine, duplication is not, crafts must have their ingredients', () => {
  const recipes = [{ shapeless: [[17, 18]], out: 5, n: 4 }, { pattern: ['P', 'P'], key: { P: [5, 6] }, out: 280, n: 4 }];
  const inv = [{ id: 17, n: 2 }, null, { id: 3, n: 64 }, { id: 276, n: 1, ench: { keen: 2 }, dmg: 10 }];
  const T = (...a) => P.tally(...a);
  assert.ok(P.checkConservation(T(inv), T([null, { id: 3, n: 60 }, { id: 3, n: 4 }, { id: 17, n: 2 }, { id: 276, n: 1, ench: { keen: 2 }, dmg: 3 }])).ok, 'split + move (wear is not tracked)');
  assert.equal(P.checkConservation(T(inv), T([{ id: 17, n: 3 }, null, { id: 3, n: 64 }, inv[3]])).ok, false, 'duplication');
  assert.equal(P.checkConservation(T(inv), T([{ id: 17, n: 2 }, null, { id: 3, n: 64 }, { id: 276, n: 1, ench: { keen: 5 } }])).ok, false, 'enchant changed');
  // one log -> 4 planks; 2 planks -> 4 sticks
  const after = [{ id: 17, n: 1 }, { id: 5, n: 2 }, { id: 3, n: 64 }, inv[3], { id: 280, n: 4 }];
  assert.ok(P.checkConservation(T(inv), T(after), [[5, 4], [280, 4]], recipes).ok);
  assert.equal(P.checkConservation(T(inv), T(after), [[280, 4]], recipes).ok, false, 'planks out of nowhere');
  assert.equal(P.checkConservation(T(inv), T([...after, { id: 280, n: 4 }]), [[5, 4], [280, 4], [280, 4]], recipes).ok, false, 'sticks without planks');
  // items moved into a chest and a bundle still count
  const chest = { type: 'chest', items: [{ id: 3, n: 64 }] }, bundle = { id: 900, n: 1, items: [{ id: 17, n: 2 }] };
  assert.ok(P.checkConservation(T(inv, { type: 'chest', items: [] }, [{ id: 900, n: 1, items: [] }]), T([null, null, null, inv[3]], chest, [bundle])).ok);
});

test('EDITS: one binary batch per tick, 8 bytes an edit when close together; big JSON goes deflated', async () => {
  const near = [100, 64, -20, 1, 101, 64, -20, 0, 90, 70, -40, 5];
  const a = P.encodeEdits(0, near);
  assert.equal(a.byteLength, 5 + 12 + 3 * 8);
  assert.deepEqual(P.decodeEdits(a), { dim: 0, list: near });
  const far = [0, 0, 0, 1, 100000, -5, -70000, 2];
  const b = P.encodeEdits(2, far);
  assert.equal(b.byteLength, 5 + 2 * 14);
  assert.deepEqual(P.decodeEdits(b), { dim: 2, list: far });
  const { packJSON } = await import('../server-mp/lib/pack.js');
  const big = { t: 'cols', dim: 0, cols: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [i + ',0', { [i + ',4,0']: [1, 2, 3, 4] }])) };
  const z = packJSON(big);
  assert.ok(z instanceof Uint8Array && z[0] === P.MSG.ZJSON && z.byteLength < JSON.stringify(big).length / 3);
  assert.deepEqual(await P.unpackZJSON(z), big);
  assert.equal(typeof packJSON({ t: 'small' }), 'string');
});
