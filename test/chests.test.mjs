// Double chests (src/chests.js): pairing, order, breaking, a third chest, structure chests, facing.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B } = await import('../src/blocks.js');
const { registerOrientations, orientedId } = await import('../src/orient.js');
registerOrientations();
const { chestKind, linkChest, unlinkChest, chestStores, partnerOf } = await import('../src/chests.js');

function world() {
  const blocks = new Map(), bes = new Map(), k = (x, y, z) => `${x},${y},${z}`;
  const w = {
    get: (x, y, z) => blocks.get(k(x, y, z)) ?? 0,
    peek: (x, y, z) => bes.get(k(x, y, z)),
    be: (x, y, z) => { let b = bes.get(k(x, y, z)); if (!b) bes.set(k(x, y, z), (b = { type: 'chest', items: new Array(27).fill(null) })); return b; },
  };
  w.set = (x, y, z, id) => blocks.set(k(x, y, z), id);
  w.place = (x, y, z, id) => { w.set(x, y, z, id); return linkChest(w, x, y, z); };          // what main.js does on place
  w.break = (x, y, z) => { unlinkChest(w, x, y, z); blocks.delete(k(x, y, z)); bes.delete(k(x, y, z)); };
  return w;
}
const tag = (w, x, y, z, n) => { w.be(x, y, z).items[0] = { id: B.dirt, n }; };
const firsts = (stores) => stores.map(s => s[0]?.n ?? 0);

test('two chests side by side open as one 54-slot store, the left half first', () => {
  const w = world(); w.place(0, 0, 0, B.chest); assert.deepEqual(w.place(1, 0, 0, B.chest), [0, 0, 0]);
  tag(w, 0, 0, 0, 1); tag(w, 1, 0, 0, 2);
  const s = chestStores(w, 1, 0, 0);
  assert.equal(s.length, 2); assert.equal(s[0].length + s[1].length, 54);
  assert.deepEqual(firsts(s), [1, 2], 'facing +z: the -x chest is on the left');
  assert.deepEqual(firsts(chestStores(w, 0, 0, 0)), [1, 2], 'same order from either half');
});
test('facing decides the side: chests facing +x pair along z (left = +z); facing differently they do not pair', () => {
  const w = world(), east = orientedId(B.chest, 2), south = orientedId(B.chest, 0);
  w.place(5, 0, 5, east); w.place(5, 0, 6, east);
  tag(w, 5, 0, 5, 1); tag(w, 5, 0, 6, 2);
  assert.deepEqual(firsts(chestStores(w, 5, 0, 5)), [2, 1]);
  w.place(6, 0, 5, east); assert.equal(chestStores(w, 6, 0, 5).length, 1, 'along x is not side by side for an east-facing chest');
  const v = world(); v.place(0, 0, 0, south); v.place(1, 0, 0, orientedId(B.chest, 1)); assert.equal(chestStores(v, 0, 0, 0).length, 1);
});
test('breaking one half leaves the other single with its own things', () => {
  const w = world(); w.place(0, 0, 0, B.chest); w.place(1, 0, 0, B.chest); tag(w, 0, 0, 0, 7); tag(w, 1, 0, 0, 3);
  w.break(1, 0, 0);
  const s = chestStores(w, 0, 0, 0); assert.equal(s.length, 1); assert.equal(s[0][0].n, 7);
  assert.equal(w.peek(0, 0, 0).pair, null);
  w.place(1, 0, 0, B.chest); assert.equal(chestStores(w, 0, 0, 0).length, 2, 'a new chest in the gap pairs again');
});
test('a chest placed beside a double stays single; the double keeps its halves', () => {
  const w = world(); w.place(0, 0, 0, B.chest); w.place(1, 0, 0, B.chest);
  assert.equal(w.place(2, 0, 0, B.chest), null);
  assert.equal(chestStores(w, 2, 0, 0).length, 1);
  assert.deepEqual(partnerOf(w, 1, 0, 0), [0, 0, 0]);
  w.place(3, 0, 0, B.chest); assert.deepEqual(partnerOf(w, 2, 0, 0), [3, 0, 0], 'the single one can still pair the other way');
});
test('chests from structures (never looked at) pair when opened; rotten ones pair with rotten ones only', () => {
  const w = world(); w.set(0, 0, 0, B.rotten_chest); w.set(1, 0, 0, B.rotten_chest); w.set(-1, 0, 0, B.chest);
  assert.ok(chestKind(B.rotten_chest) >= 0); assert.equal(chestKind(B.barrel), -1, 'barrels never pair');
  assert.equal(chestStores(w, 0, 0, 0).length, 2);
  assert.equal(chestStores(w, -1, 0, 0).length, 1);
});
test('a link is dropped when the partner block changed under it (explosion, editing)', () => {
  const w = world(); w.place(0, 0, 0, B.chest); w.place(1, 0, 0, B.chest);
  w.set(1, 0, 0, B.dirt);
  assert.equal(chestStores(w, 0, 0, 0).length, 1); assert.equal(w.peek(0, 0, 0).pair, null);
});
test('travel chests (shulker-like) never pair', () => {
  const w = world(); const tc = B.plain_travel_chest; if (tc === undefined) return;
  w.place(0, 0, 0, tc); assert.equal(w.place(1, 0, 0, tc), null); assert.equal(chestStores(w, 0, 0, 0).length, 1);
});
