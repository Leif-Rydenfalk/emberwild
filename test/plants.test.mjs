// Plant interactions (src/flora/interact.js): right-click harvest and picked states, regrowth on random
// ticks, bone meal on every plant type, shears (stumps that regrow, pumpkins), resin, prickly bushes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BLOCKS, ITEMS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as FL from '../src/flora.js';
import * as F from '../src/farming.js';
import * as I from '../src/flora/interact.js';

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const world = () => FakeWorld.flat(B.grass, 0);
const got = (g, id) => g.entities.dropped.filter(d => d[0] === id).reduce((a, d) => a + d[1], 0);
I.buildActions();

test('every new id is in 30740-30799, orient: false', () => {
  for (const id of Object.values(I.NEW)) { assert.ok(id >= 30740 && id <= 30799, id); if (BLOCKS[id]) assert.equal(BLOCKS[id].orient, false); }
  assert.ok(ITEMS[I.NEW.glow_berries].food > 0);
});

test('classic berry bush: ripe ages give 1-2 / 2-3 berries and go back to age 1; unripe gives nothing', () => {
  const w = world(), g = fakeGame(w);
  w.set(0, 1, 0, B.bramble_bush_1); assert.equal(I.harvest(g, 0, 1, 0), false);
  w.set(0, 1, 0, B.bramble_bush_3); assert.equal(I.harvest(g, 0, 1, 0, seq(0.99)), true);
  assert.equal(w.get(0, 1, 0), B.bramble_bush_1); assert.equal(got(g, B.bramble_berries), 3);
  w.set(0, 1, 0, B.bramble_bush_2); I.harvest(g, 0, 1, 0, seq(0)); assert.equal(got(g, B.bramble_berries), 4);
  // the wild flora bush becomes a classic bush at age 1 when picked
  w.set(1, 1, 0, FL.PLANTS.berry_bush); I.harvest(g, 1, 1, 0, seq(0.5)); assert.equal(w.get(1, 1, 0), B.bramble_bush_1);
});

test('picked states regrow on random ticks (glowberry vine, blossom shrub, fruit on leaves)', () => {
  const w = world(), g = fakeGame(w);
  w.set(0, 5, 0, B.glowberry_vine); I.harvest(g, 0, 5, 0);
  assert.equal(w.get(0, 5, 0), I.NEW.glowberry_vine_bare); assert.equal(got(g, I.NEW.glow_berries), 1);
  const rt = (x, y, z) => I.plantActions.randomTick(g, x, y, z, w.get(x, y, z));
  const orig = Math.random; let n = 0;
  try { Math.random = () => 0; for (; n < 10 && w.get(0, 5, 0) !== B.glowberry_vine; n++) rt(0, 5, 0); } finally { Math.random = orig; }
  assert.equal(w.get(0, 5, 0), B.glowberry_vine);
  w.set(2, 1, 0, FL.PLANTS.blossom_shrub); I.harvest(g, 2, 1, 0); assert.equal(w.get(2, 1, 0), I.NEW.blossom_shrub_bare);
  try { Math.random = () => 0; rt(2, 1, 0); } finally { Math.random = orig; }
  assert.equal(w.get(2, 1, 0), FL.PLANTS.blossom_shrub);
  const fruit = I.NEW.oak_leaves_fruit; w.set(3, 8, 0, fruit); I.harvest(g, 3, 8, 0);
  assert.equal(w.get(3, 8, 0), B.oak_leaves); assert.equal(got(g, B.apple), 1);
  assert.ok(BLOCKS[fruit].drops.some(d => d[0] === B.apple), 'breaking fruit leaves strips the fruit too');
});

test('bone meal on every plant type', () => {
  const w = world(), g = fakeGame(w), R = seq(0.1);
  const flower = FL.FLOWERS.find(f => !f.tall).id;
  w.set(0, 1, 0, flower); assert.equal(F.applyBoneMeal(g, 0, 1, 0, R), true); assert.equal(got(g, flower), 1);   // classic: a copy drops
  w.set(1, 1, 0, FL.PLANTS.tuft_lush_short); F.applyBoneMeal(g, 1, 1, 0, R); assert.equal(w.get(1, 1, 0), FL.PLANTS.tuft_lush_mid);
  w.set(1, 1, 0, FL.PLANTS.tuft_lush_tall); F.applyBoneMeal(g, 1, 1, 0, R); assert.equal(w.get(1, 1, 0), FL.PLANTS.tallgrass_lush); assert.equal(w.get(1, 2, 0), FL.PLANTS.tallgrass_lush_top);
  w.set(2, 1, 0, I.NEW.glowberry_vine_bare); F.applyBoneMeal(g, 2, 1, 0, R); assert.equal(w.get(2, 1, 0), B.glowberry_vine);
  w.set(3, 1, 0, B.oak_leaves); F.applyBoneMeal(g, 3, 1, 0, R); assert.equal(w.get(3, 1, 0), I.NEW.oak_leaves_fruit);
  w.set(4, 1, 0, FL.PLANTS.spotted_toadstool); assert.equal(F.applyBoneMeal(g, 4, 1, 0, seq(0.1, 0.3)), true);
  let up = 0; for (let y = 2; y < 20; y++) if (w.get(4, y, 0) > 0) up++;
  assert.ok(up >= 3, 'a giant mushroom grew');
  w.set(6, 0, 0, B.moss_block); assert.equal(F.applyBoneMeal(g, 6, 0, 0, seq(0.2)), true);
  assert.ok(w.count(B.moss_block) >= 3, 'moss spreads');
  w.set(8, 1, 0, B.bramble_bush_1); F.applyBoneMeal(g, 8, 1, 0, R); assert.equal(w.get(8, 1, 0), B.bramble_bush_2);   // crops still farming's
});

test('shears: bushes leave a stump that regrows; pumpkins carve with 4 seeds; grass and leaves drop themselves', () => {
  const w = world(), g = fakeGame(w);
  g.player = { mode: 'survival', held: () => ({ id: B.shears }), damageHeld() {} };
  I.plantActions.tick(g);   // attaches the handlers
  w.set(0, 1, 0, B.bramble_bush_3);
  assert.equal(BLOCKS[B.bramble_bush_3].onBreak({ x: 0, y: 1, z: 0, game: g }), false);
  assert.equal(w.get(0, 1, 0), B.bramble_bush_0); assert.ok(got(g, B.bramble_berries) >= 1);
  w.set(1, 1, 0, FL.PLANTS.blossom_shrub); BLOCKS[FL.PLANTS.blossom_shrub].onBreak({ x: 1, y: 1, z: 0, game: g });
  assert.equal(w.get(1, 1, 0), I.NEW.shrub_stump); assert.equal(got(g, FL.PLANTS.blossom_shrub), 1);
  w.set(2, 1, 0, B.pumpkin); assert.equal(I.carvePumpkin(g, 2, 1, 0), true);
  assert.equal(w.get(2, 1, 0), B.carved_pumpkin); assert.equal(got(g, B.pumpkin_seeds), 4);
  for (const n of ['tall_grass', 'oak_leaves']) assert.equal(BLOCKS[B[n]].shearDrop, B[n], n);
});

test('resin from resinous logs, once per log until it refills', () => {
  const w = world(), g = fakeGame(w); g.ticks = 100;
  w.set(0, 1, 0, B.pine_log); assert.equal(I.tapResin(g, 0, 1, 0), true); assert.equal(I.tapResin(g, 0, 1, 0), false);
  g.ticks += 7000; assert.equal(I.tapResin(g, 0, 1, 0), true); assert.equal(got(g, B.resin_clump), 2);
  w.set(1, 1, 0, B.birch_log); assert.equal(I.tapResin(g, 1, 1, 0), false);
});

test('prickly bushes hurt and slow a player walking through, not a standing one or an age-0 bush', () => {
  const w = world(), g = fakeGame(w); let hurt = 0;
  g.player = { mode: 'survival', pos: { x: 0.5, y: 1, z: 0.5 }, vel: { x: 0.2, y: 0, z: 0 }, hurt() { hurt++; }, held: () => null };
  w.set(0, 1, 0, B.bramble_bush_2);
  I.plantActions.tick(g); g.player.pos.x = 0.6; I.plantActions.tick(g);
  assert.equal(hurt, 1); assert.ok(g.player.vel.x < 0.2);
  I.plantActions.tick(g); assert.equal(hurt, 1, 'standing still');
  w.set(0, 1, 0, B.bramble_bush_0); g.player.pos.x = 0.7; I.plantActions.tick(g); assert.equal(hurt, 1, 'age 0');
});

test('picking flower petals gives its dye; the grass it stood in stays', () => {
  const w = world(), g = fakeGame(w);
  const c = FL.COMPOUNDS.find(c => /_in_grass$/.test(BLOCKS[c.id].name) && !BLOCKS[c.id].tall);
  w.set(0, 1, 0, c.id); assert.equal(I.harvest(g, 0, 1, 0), true);
  assert.ok(!BLOCKS[w.get(0, 1, 0)].flower && w.get(0, 1, 0) > 0, 'grass stays');
  assert.ok(g.entities.dropped.some(d => /_dye$/.test(ITEMS[d[0]].name)));
});
