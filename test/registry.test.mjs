// The whole block/item registry booted the way the game boots it (content packages, flora, the aura,
// recipes, trades, the parity systems, then the facing variants main.js and the worker register):
// no id is registered twice, every name still points at its own def, the import package stays in its range.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, ITEMS, BY_NAME } from '../src/blocks.js';
import '../src/gameplay_blocks.js';     // content/index.js: every content package in order
import '../src/worldgen.js';           // flora (flora/ids.js throws on a taken id)
import '../src/flora.js';
import '../src/recipes.js';
import '../src/trades.js';
import { registerOrientations, ORIENT_FIRST } from '../src/orient.js';
import { IMPORTED, IMPORT_BLOCK_BASE, IMPORT_ITEM_TOP } from '../src/content/imported.js';

const optional = async (p) => { try { await import(p); } catch (e) { if (!/Cannot find module|ERR_MODULE_NOT_FOUND|document is not defined|window is not defined/.test(String(e))) throw e; } };

test('full registry: no id collisions, every name resolves to its own def, facings register', async () => {
  await optional('../src/magic/aura.js');
  await optional('../src/systems/parity/index.js');
  assert.doesNotThrow(() => registerOrientations());
  const bad = [];
  for (const [name, id] of Object.entries(BY_NAME)) {
    const d = ITEMS[id];
    if (!d || d.name !== name) bad.push(`${name} -> ${id} is now ${d ? d.name : 'empty'}`);
  }
  assert.deepEqual(bad, [], 'an id was registered twice (the later registration overwrote): ' + bad.slice(0, 5).join('; '));
  for (const id of IMPORTED.blocks.concat(IMPORTED.items)) assert.ok(!bad.some(b => b.includes('-> ' + id + ' ')), 'import id ' + id + ' clashes');
  for (const d of BLOCKS) if (d && d.id < ORIENT_FIRST) assert.equal(ITEMS[d.id], d, `block ${d.id} ${d.name} and the item table disagree`);
});

test('world import package: blocks from 2100 up, items from 3999 down, below the facing variants (4000+)', () => {
  const [b0, b1] = IMPORTED.blockRange, [i0, i1] = IMPORTED.itemRange;
  assert.equal(b0, IMPORT_BLOCK_BASE); assert.equal(i1, IMPORT_ITEM_TOP);
  assert.ok(b1 < i0 && i1 < ORIENT_FIRST, `ranges ${b0}-${b1} / ${i0}-${i1}`);
  for (const id of IMPORTED.blocks) assert.ok(id >= b0 && id <= b1 && BLOCKS[id] && BY_NAME[BLOCKS[id].name] === id, 'block ' + id);
  for (const id of IMPORTED.items) assert.ok(id >= i0 && id <= i1 && ITEMS[id] && BY_NAME[ITEMS[id].name] === id, 'item ' + id);
});
