// Leif v0.53.112 (R349): taking books in a haunted place wakes it; never without a warning and a way out
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { guardStep, guardTick, shelfBroken, guardState, worthOf, hauntedKind, GUARD, GUARD_MSG } from '../src/systems/shelfguard.js';
import { noteKinds } from '../src/spawns.js';
import { BY_NAME as B } from '../src/blocks.js';

test('first a warning; ghosts only after the grace; putting it back calms; more and better books, more ghosts', () => {
  let r = guardStep({}, 1, 0); assert.deepEqual([r.say, r.ghosts], ['stir', 0]);
  assert.equal(guardStep(r.state, 40, 20).ghosts, 0, 'nothing inside the grace, however greedy');
  assert.equal(guardStep(r.state, -1, 30).say, 'calm', 'put back');
  const few = guardStep(guardStep({}, 3, 0).state, 0, GUARD.grace), many = guardStep(guardStep({}, 30, 0).state, 0, GUARD.grace);
  assert.equal(few.say, 'wake'); assert.ok(few.ghosts >= 1 && many.ghosts > few.ghosts && many.ghosts <= GUARD.maxPer);
  assert.ok(worthOf([{ id: 1, n: 1, ench: { sharpness: 5 } }]) > worthOf([{ id: 1, n: 3 }]));
  assert.ok(hauntedKind('tomb') && !hauntedKind('castle', 0) && hauntedKind('castle', 0.3) && !hauntedKind('settlement', 0.3));
});

const game = (kind, mine = false) => {
  const said = [], spawned = [], removed = [], blocks = new Map([['4,64,0', B.bookshelf]]);
  const be = { items: [{ id: B.book, n: 6 }], filled: true, mine };
  const g = {
    ticks: 0, rules: {}, ui: { toast: m => said.push(m) }, blockEntities: new Map([['0:4,64,0', be]]),
    world: { dim: 0, get: (x, y, z) => blocks.get(`${x},${y},${z}`) || 0 },
    player: { pos: { x: 0.5, y: 64, z: 0.5 }, dread: 0 },
    entities: { spawn: (t, x, y, z) => { const e = { t, x, y, z }; spawned.push(e); return e; }, remove: e => removed.push(e) },
  };
  const kinds = new Array(256).fill(kind); noteKinds(0, 0, kinds);
  const run = (n) => { for (let i = 0; i < n; i += 10) { g.ticks += 10; guardTick(g); } };
  return { g, be, said, spawned, removed, run, blocks };
};

test('in a tomb: take books, be warned, ghosts come; give them back and they fade', () => {
  const t = game('tomb'); t.run(20);
  t.be.items[0].n = 1; t.run(10);
  assert.deepEqual(t.said, [GUARD_MSG.stir]); assert.equal(t.spawned.length, 0);
  t.run(GUARD.grace); assert.ok(t.spawned.length >= 1 && t.spawned.every(e => e.t === 'ghost'));
  assert.ok(t.spawned.every(e => Math.hypot(e.x - 0.5, e.z - 0.5) >= 2.5), 'not on top of you');
  t.be.items[0].n = 6; t.run(10);
  assert.equal(t.said.at(-1), GUARD_MSG.calm); assert.equal(t.removed.length, t.spawned.length); assert.equal(guardState().state.anger, 0);
});

test('breaking a haunted shelf warns first; your own shelves and living villages wake nothing', () => {
  const t = game('tomb'); t.g.blockEntities.clear(); t.run(20);   // never opened: no block entity
  t.blocks.delete('4,64,0'); shelfBroken(t.g, B.bookshelf, 4, 64, 0); t.run(10);
  assert.deepEqual(t.said, [GUARD_MSG.stir]); t.run(GUARD.grace + 10); assert.ok(t.spawned.length >= 1);
  for (const o of [game('tomb', true), game('settlement'), game(null)]) { o.run(20); o.be.items.length = 0; o.run(300); assert.equal(o.said.length + o.spawned.length, 0); }
});
