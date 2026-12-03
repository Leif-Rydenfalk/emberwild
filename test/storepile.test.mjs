// Store piles (src/storepile.js): placed bulk goods whose shape shows how full they are. Nothing is lost or doubled.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BLOCKS, ITEMS, BY_NAME: B } = await import('../src/blocks.js');
const S = await import('../src/storepile.js');
const { BE_TYPES, BE_TICK } = await import('../src/registry.js');
const { Glimmer, insertOne, takeOne, tickFunnels } = await import('../src/systems/parity/glimmer.js');
const { finalizeRecipes, craftResult } = await import('../src/recipes.js');
const { Player } = await import('../src/player.js');

function game() {
  const blocks = new Map(), bes = new Map(), k = (x, y, z) => `${x},${y},${z}`;
  const g = { ticks: 0, toasts: [], blockEntities: bes, beKey: k };
  g.world = { get: (x, y, z) => blocks.get(k(x, y, z)) ?? 0, set: (x, y, z, id) => blocks.set(k(x, y, z), id) };
  g.blockEntity = (x, y, z, type) => { let be = bes.get(k(x, y, z)); if (!be) bes.set(k(x, y, z), (be = Object.assign({ type }, BE_TYPES[type]()))); return be; };
  g.ui = { toast: (m) => g.toasts.push(m), refresh() {} };
  const p = Object.create(Player.prototype); Object.assign(p, { inv: new Array(36).fill(null), sel: 0, sneak: false, game: g });
  g.player = p;
  g.use = (click = true) => S.useStore({ x: 0, y: 0, z: 0, game: g, stack: p.inv[p.sel], click });
  return g;
}
const have = (slots) => slots.reduce((a, s) => a + (!s ? 0 : s.items ? have(s.items) : s.n), 0);
const total = (g) => have(g.player.inv) + S.storeCount(g.blockEntities.get('0,0,0') || { items: [] });

test('five kinds, 0..8 full, along both axes; only the empty one is an item and every shape drops it', () => {
  for (const kind of S.KIND_NAMES) {
    const base = B[kind];
    assert.equal(base, S.storeIdFor(kind, 0, 0));
    for (const axis of [0, 1]) {
      let top = 0, n = 0;
      for (let l = 0; l <= 8; l++) {
        const d = BLOCKS[S.storeIdFor(kind, l, axis)];
        assert.deepEqual(d.store, { kind, level: l, axis });
        assert.equal(d.drop, base); assert.equal(d.creative !== false, l === 0 && !axis);
        for (const b of d.boxes) for (let i = 0; i < 3; i++) assert.ok(b[i] >= 0 && b[i + 3] <= 16 && b[i] < b[i + 3], `${d.name} ${b}`);
        const h = Math.max(...d.boxes.map((b) => b[4])), vol = d.boxes.reduce((a, b) => a + (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]), 0);
        assert.ok(h >= top && vol > n, `${d.name} grows`); top = h; n = vol;
      }
    }
  }
});

test('a recipe makes each pile', () => {
  finalizeRecipes(true);
  for (const [kind, of] of [['woodpile', 'oak_log'], ['stone_stack', 'cobblestone'], ['coal_heap', 'coal'], ['sack_stack', 'wheat'], ['earth_heap', 'dirt']]) {
    const r = craftResult([{ id: B.stick, n: 1 }, { id: B.stick, n: 1 }, { id: B.stick, n: 1 }, { id: B[of], n: 1 }], 2);
    assert.equal(r?.id, B[kind], kind);
  }
});

test('use puts on and takes off; sneak does everything; a held button never goes back and forth', () => {
  const g = game(); g.world.set(0, 0, 0, B.woodpile);
  g.player.inv[0] = { id: B.oak_log, n: 64 }; g.player.inv[1] = { id: B.pine_log, n: 30 }; g.player.inv[2] = { id: B.stone, n: 5 };
  assert.equal(g.use(), true);
  assert.equal(g.player.inv[0], null); assert.equal(total(g), 99);
  assert.equal(g.use(false), true); assert.equal(total(g) - have(g.player.inv), 64, 'a held button does nothing more');
  assert.equal(g.world.get(0, 0, 0), S.storeIdFor('woodpile', 5, 0));
  g.player.sel = 1; g.player.sneak = true; g.use();
  assert.equal(have(g.player.inv), 5); assert.equal(total(g), 99);
  g.player.sel = 2; assert.equal(g.use(), false, 'sneaking with something else places it as usual');
  g.player.sel = 3; g.use(); assert.equal(have(g.player.inv), 99); assert.equal(S.storeCount(g.blockEntities.get('0,0,0')), 0);
  assert.equal(g.world.get(0, 0, 0), B.woodpile);
  g.player.sneak = false; g.use(); assert.equal(total(g), 99); assert.match(g.toasts.at(-1), /empty/);
});

test('bundled wood goes on, the emptied wrapping goes; a full pile and a full pack lose nothing', () => {
  const g = game(); g.world.set(0, 0, 0, B.woodpile);
  g.player.inv[0] = { id: B.gathered_bundle, n: 1, items: [{ id: B.oak_log, n: 10 }] };
  g.use(); assert.equal(g.player.inv[0], null); assert.equal(total(g), 10);
  const be = g.blockEntities.get('0,0,0');
  be.items = be.items.map(() => ({ id: B.oak_log, n: 64 }));
  g.player.inv[0] = { id: B.oak_log, n: 7 }; g.use(); assert.equal(g.player.inv[0].n, 7); assert.match(g.toasts.at(-1), /full/);
  g.player.inv.fill(null); g.player.inv = g.player.inv.map(() => ({ id: B.stone, n: 64 })); g.player.inv[0] = null; g.player.inv[1] = { id: B.oak_log, n: 60 }; g.player.sel = 2;
  const before = total(g) - 34 * 64; g.use();
  assert.equal(total(g) - 34 * 64, before);
});

test('each unit keeps its data through the pile', () => {
  const g = game(); g.world.set(0, 0, 0, B.woodpile);
  const ess = { o: 'grove', t: 1, a: { life: 0.4 } };
  g.player.inv[0] = { id: B.oak_log, n: 5, ess }; g.use();
  g.player.inv[0] = { id: B.oak_log, n: 3 }; g.use();
  g.use();
  const out = g.player.inv.filter(Boolean);
  assert.equal(have(out), 8);
  const marked = out.reduce((a, s) => a + (s.units ? s.units.filter((u) => u.ess).reduce((x, u) => x + u.n, 0) : s.ess ? s.n : 0), 0);
  assert.equal(marked, 5);
});

test('funnels feed and empty it, only wood goes in, and the shape follows', () => {
  const g = game(); g.world.set(0, 0, 0, B.woodpile);
  const be = g.blockEntity(0, 0, 0, 'woodpile');
  assert.equal(insertOne(be, { id: B.cobblestone, n: 3 }), false);
  for (let i = 0; i < 20; i++) assert.equal(insertOne(be, { id: B.oak_log, n: 1 }), true);
  g.ticks = 8; BE_TICK.woodpile(g, be, 0, 0, 0);
  assert.equal(g.world.get(0, 0, 0), S.storeIdFor('woodpile', 3, 0));
  assert.equal(takeOne(be).id, B.oak_log); assert.equal(S.storeCount(be), 19);
});

test('a pile the world made holds what it shows', () => {
  const be = { type: 'woodpile', items: new Array(54).fill(null) };
  S.seedStore(be, S.storeIdFor('woodpile', 4, 1));
  assert.equal(S.storeCount(be), 32); assert.equal(S.levelOf(S.storeCount(be)), 4);
});

test('other logs and charcoal make their pile too', () => {
  finalizeRecipes(true);
  for (const [kind, of] of [['woodpile', 'pine_log'], ['woodpile', 'birch_log'], ['coal_heap', 'charcoal']]) assert.equal(craftResult([{ id: B.stick, n: 1 }, { id: B.stick, n: 1 }, { id: B.stick, n: 1 }, { id: B[of], n: 1 }], 2)?.id, B[kind], of);
});
