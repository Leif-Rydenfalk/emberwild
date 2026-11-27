// Worker meshes carry main's tile indices (worker.js mapTiles, core/mesh-js.js TILE_MAP): the threads register
// texture names in different orders, so a worker tile index could name another texture in main's atlas
// ("moss has an apple texture sometimes"). Main's TEX.names go along with init; the worker maps by name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BY_NAME as B, TEX } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { faceTile } from '../src/core/mesh-js.js';

const out = []; globalThis.onmessage = null; globalThis.postMessage = (m) => out.push(m);
await import('../src/worker.js');
const send = (m) => globalThis.onmessage({ data: m });

test('a moss block meshes with main\'s moss tile even when main ordered its names differently', () => {
  const moss = BLOCKS.find(d => d && /moss/.test(d.name) && d.tiles), apple = TEX.index.item_apple ?? TEX.index.apple;
  assert.ok(moss && apple != null, 'moss block and apple texture exist');
  send({ t: 'init', seed: 1, core: 'js', lv: false });   // the worker registers its variants, overlays, orientations
  out.length = 0;
  const mt = moss.tiles.top;
  // main's table: the same names, but apple and moss's top swapped (main registered them in another order)
  const names = [...TEX.names]; [names[mt], names[apple]] = [names[apple], names[mt]];
  send({ t: 'init', seed: 1, core: 'js', lv: false, texNames: names });
  const chk = out.find(m => m.t === 'texcheck');
  assert.ok(chk && chk.moved === 2 && chk.nMissing === 0, JSON.stringify(chk));
  assert.equal(faceTile(moss, 2), apple, 'worker emits main\'s index for moss');
  assert.equal(names[faceTile(moss, 2)], TEX.names[mt], 'which is moss in main\'s atlas');
  // identical tables: no mapping
  out.length = 0; send({ t: 'init', seed: 1, core: 'js', lv: false, texNames: [...TEX.names] });
  assert.equal(out.find(m => m.t === 'texcheck').moved, 0);
  assert.equal(faceTile(moss, 2), mt);
});
