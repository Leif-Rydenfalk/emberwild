import test from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import { makeWorld } from './flora-world.mjs';
const F = await import('../src/flora.js');
const { BLOCKS, BY_NAME } = await import('../src/blocks.js');
test('ids in owned ranges', () => { for (const id of F.FLORA_IDS) assert.ok((id >= 400 && id <= 599) || (id >= 680 && id <= 759), id); });
test('compose renderer registered', async () => { const R = await import('../src/terrain/compose/registry.js'); assert.ok(R.RENDERERS.flora && R.RENDERERS.flora.build); });
test('blight and ash biomes grow dead / charred flora', () => { const S = F.speciesFor(1, 'ash_field', {}, 0); assert.equal(S.shape, 'dead'); assert.equal(F.biomeKind('blighted_woods'), 'blight'); assert.equal(F.biomeKind('riparian_forest'), 'riparian'); assert.equal(F.biomeKind('oasis'), 'oasis'); });
test('every flora block has drop fields', () => { for (const id of F.FLORA_IDS) { const d = BLOCKS[id]; assert.ok(d.drop !== undefined && d.dropChance !== undefined && d.dropN && Array.isArray(d.drops), d.name); } });
test('genre drops', () => {
  assert.equal(BLOCKS[F.PLANTS.tuft_lush_short].drop, BY_NAME.wheat_seeds); assert.equal(BLOCKS[F.PLANTS.tuft_lush_short].dropChance, 0.125);
  assert.equal(BLOCKS[F.PLANTS.fern].drop, BY_NAME.wheat_seeds); assert.equal(BLOCKS[F.PLANTS.fern].shearDrop, F.PLANTS.fern);
  assert.deepEqual(BLOCKS[F.PLANTS.dead_bush].dropN, [0, 2]); assert.equal(BLOCKS[F.PLANTS.berry_bush].drop, BY_NAME.stick); assert.equal(BLOCKS[F.PLANTS.berry_bush].shearDrop, F.PLANTS.berry_bush);
  assert.equal(BLOCKS[F.PLANTS.hanging_vine].drops.length, 0); assert.equal(BLOCKS[F.PLANTS.hanging_vine].shearDrop, F.PLANTS.hanging_vine);
  assert.equal(BLOCKS[F.FAMILY.maple.leaves].shearDrop, F.FAMILY.maple.leaves);
  assert.equal(BLOCKS[F.PLANTS.tallgrass_lush_top].shearDrop, F.PLANTS.tallgrass_lush);
  const lv = BLOCKS[F.FAMILY.cherry.leaves]; assert.equal(lv.dropChance, 0.05); assert.ok(lv.drops.some(d => d[0] === BY_NAME.apple));
  assert.equal(BLOCKS[F.FAMILY.kapok.leaves].dropChance, 0.025);
  for (const f of F.FLOWERS) assert.equal(BLOCKS[f.id].drop, f.id);
});
test('compounds render all parts and drop every part', () => {
  assert.ok(F.COMPOUNDS.length >= 70);
  for (const c of F.COMPOUNDS) { const d = BLOCKS[c.id]; assert.equal(d.parts.length, c.parts.length); assert.ok(d.parts.length >= 2 && d.parts.length <= 3); if (!d.tall || d.tall === 'bottom') assert.ok(d.drops.length >= c.parts.length - 1); }
});
test('chunk generation is order independent', () => {
  const a = makeWorld(777), b = makeWorld(777);
  for (let k = 0; k < 9; k++) a.chunk(k % 3, Math.floor(k / 3));
  const h = d => crypto.createHash('md5').update(d).digest('hex');
  assert.equal(h(a.chunk(1, 1).d), h(makeWorld(777).chunk(1, 1).d));
});
test('plantColumn under 5ms/column', () => { const w = makeWorld(31); let ms = 0; for (let k = 0; k < 16; k++) ms += w.chunk(k, 3).ms; assert.ok(ms / (16 * 256) < 5, ms); });
