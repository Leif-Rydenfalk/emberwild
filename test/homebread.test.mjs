// idea 8: bread with a history, and a feast from your own farms for your army
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import '../src/content/index.js';
import { craftResult } from '../src/recipes.js';
import { HOOKS } from '../src/registry.js';
import { sown, homebread, isHomeFood } from '../src/systems/homebread.js';
import { propLines, propName, eatsProps } from '../src/itemprops.js';
import { feed, FED, stepFollower } from '../src/army/followers.js';
import { useOnBlock, trample } from '../src/farming.js';

const game = { world: { dim: 0, get: (x, y) => (y === 63 ? B.farmland : 0) }, seed: 5, player: { pos: { x: 10, y: 64, z: 10 } } };
const drop = (x, id) => { for (const f of HOOKS.blockDrop) { const r = f(game, x, 64, 0, id); if (r) return r; } };

test('only a ripe crop you sowed comes up Home-grown, and it is remembered across a save', () => {
  for (const f of HOOKS.place) f(game, { place: B.wheat_0, x: 1, y: 64, z: 0 });
  for (const f of HOOKS.place) f(game, { place: B.wheat_0, x: 2, y: 64, z: 0 });
  assert.equal(drop(3, B.wheat_3)?.pr, undefined);               // wild wheat
  assert.equal(drop(2, B.wheat_1)?.pr, undefined);               // pulled green: forgotten
  assert.equal(drop(2, B.wheat_3)?.pr, undefined);
  homebread.load(homebread.save()); assert.equal(sown.size, 1);
  const got = drop(1, B.wheat_3);
  assert.equal(got.pr.homegrown, 1); assert.match(got.pr.field, /^the /);
});
test('bread from home-grown wheat remembers field and kitchen; mixed wheat makes plain bread', () => {
  homebread.tick(game);
  const w = (field) => ({ id: B.wheat, n: 1, ...(field ? { pr: { homegrown: 1, field } } : {}) });
  const bread = craftResult([w('the Crow Field'), w('the Crow Field'), w('the Ash Acre')], 3);
  assert.equal(bread.id, B.bread); assert.ok(isHomeFood(bread));
  assert.match(bread.pr.kitchen, /^the /);
  assert.equal(propName(bread, ITEMS[B.bread]).startsWith('Home-grown'), true);
  assert.ok(propLines(bread).some(l => l.text.includes('the Crow Field') && l.text.includes('made at')));
  assert.equal(eatsProps(bread.pr), false);                      // eating it is plain eating
  assert.equal(isHomeFood(craftResult([w('x'), w('x'), w(null)], 3)), false);
});
test('offered bread feeds one sworn, sneaking feeds those near; one loaf each, for a day', () => {
  const st = { id: B.bread, n: 3, pr: { homegrown: 1 } };
  const mk = (x) => ({ sworn: 'p', pos: { x, y: 64, z: 0 }, health: 5, maxHealth: 20, fol: { prosper: 0.5, gear: {} } });
  const list = [mk(0), mk(4), mk(40)];
  const p = { pos: { x: 0, y: 64, z: 0 }, held: () => (st.n > 0 ? st : null), consumeHeld() { st.n--; } };
  const g = { player: p, entities: { list } };
  const key = 'p';
  for (const e of list) e.sworn = key;
  assert.equal(feed(g, list[0], true), 2);
  assert.equal(st.n, 1); assert.equal(list[2].fol.fed, undefined); assert.equal(list[0].health, 20);
  assert.equal(feed(g, list[0]), 0);                             // already full: nothing eaten
  assert.equal(st.n, 1);
  stepFollower(g, list[0]); assert.equal(list[0].fol.fed, FED.steps - 1);
});

test('carrots, potatoes and beets planted by hand come up Home-grown too', () => {
  for (const [item, ripe] of [['carrot', 'carrots_3'], ['potato', 'potatoes_3'], ['beetroot_seeds', 'beetroots_3'], ['wheat_seeds', 'wheat_3']]) {
    sown.clear();
    if (item === 'wheat_seeds') for (const f of HOOKS.place) f(game, { place: B.wheat_0, x: 7, y: 64, z: 0 });
    else {
      const g = { ...game, world: { dim: 0, get: () => 0, set() {} }, player: { mode: 'creative' } };
      assert.ok(useOnBlock(g, { x: 7, y: 63, z: 0, n: [0, 1, 0], id: B.farmland }, { id: B[item], n: 1 }), item);
    }
    assert.equal(drop(7, B[ripe])?.pr?.homegrown, 1, item);
  }
});
test('a refused or lost sowing is not remembered', () => {
  sown.clear();
  const bare = { world: { dim: 0, get: () => 0 } };
  for (const f of HOOKS.place) f(bare, { place: B.wheat_0, x: 1, y: 64, z: 0 });
  assert.equal(sown.size, 0);
  for (const f of HOOKS.place) f(game, { place: B.wheat_0, x: 1, y: 64, z: 0 });
  for (const f of HOOKS.blockDrop) f(game, 1, 63, 0, B.farmland);   // the soil dug out from under it
  assert.equal(sown.size, 0);
  for (const f of HOOKS.place) f(game, { place: B.wheat_0, x: 1, y: 64, z: 0 });
  const soil = { world: { dim: 0, get: (x, y) => (y === 63 ? B.farmland : B.wheat_1), set() {} } };
  assert.ok(trample(soil, 1, 63, 0)); assert.equal(sown.size, 0);
});
