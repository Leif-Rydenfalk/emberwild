// Render types of see-through blocks (water/snow builder; Leif 2026-11-29: "too many materials which are supposed to be
// transparent are opaque"). Meshes one block with the real JS mesher (editmesh.meshLocal, the same createMesher the
// instant edits use) and checks which buffer it lands in: opaque (no discard, no blending), cutout (alpha test) or trans
// (blended). Also checks the painted tiles keep their alpha, and the glassy shading ids (anim 8 glass, 9 clear ice).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/worldgen.js';
import '../src/flora.js';
import { tablesFor, meshLocal } from '../src/editmesh.js';
import { painterFor } from '../src/textures.js';

const tb = tablesFor(BLOCKS, 32, 64);
const partsOf = (id) => {
  const m = meshLocal((x, y, z) => (x === 8 && y === 8 && z === 8 ? id : 0), () => 240, 0, 0, 0, tb) || {};
  return ['opaque', 'cutout', 'trans'].filter(k => m[k]);
};
const SEE = /glass|pane|(^|_)ice$|leaves|portal|_bars$|cobweb|(^|_)web$|ladder|door|fence|gate|sapling|grate|cage|beacon|honey_block|slime|^water$|^bubble_(rise|sink)$/;
const SKIP = /packed_ice|blue_ice|^item_|flask|bottle|^rift_gateway$/;   // rift_gateway: a solid painted void block

test('every see-through block draws cutout or translucent, never in the opaque material', () => {
  const bad = [];
  for (const d of BLOCKS) {
    if (!d || d.hidden && d.shape === 'cube' && !SEE.test(d.name)) continue;
    const see = (SEE.test(d.name) && !SKIP.test(d.name)) || d.shape === 'cross';
    if (!see) continue;
    const p = partsOf(d.id);
    if (!p.length) continue;   // draws nothing alone (e.g. needs a neighbour)
    if (p.includes('opaque')) bad.push(d.name + ':' + p.join('+'));
  }
  assert.deepEqual(bad, []);
});

test('translucent blocks blend (trans buffer): water, ice, stained glass and its panes, honey', () => {
  const want = ['water', 'ice', 'rime_ice', 'white_stained_glass', 'red_stained_glass', 'light_blue_stained_glass', 'smoked_glass', 'honey_block',
    'white_stained_glass_pane', 'red_stained_glass_pane', 'cave_crystal'];
  for (const n of want) { if (B[n] === undefined) continue; assert.deepEqual(partsOf(B[n]), ['trans'], n); }
  for (const n of ['glass', 'glass_pane', 'oak_leaves', 'iron_bars', 'oak_door_000', 'ladder']) assert.deepEqual(partsOf(B[n]), ['cutout'], n);
  for (const n of ['packed_ice', 'blue_ice', 'snow_block', 'stone']) if (B[n] !== undefined) assert.deepEqual(partsOf(B[n]), ['opaque'], n);
});

test('glassy shading ids: glass family anim 8, clear ice anim 9', () => {
  for (const n of ['glass', 'glass_pane', 'white_stained_glass', 'red_stained_glass_pane', 'smoked_glass']) if (B[n] !== undefined) assert.equal(BLOCKS[B[n]].anim, 8, n);
  for (const n of ['ice', 'rime_ice']) assert.equal(BLOCKS[B[n]].anim, 9, n);
  assert.equal(BLOCKS[B.packed_ice].anim || 0, 0);
});

test('painted tiles keep their alpha: clear glass centre, see-through ice and stained glass, leaf gaps', () => {
  let s = 1; const rng = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const paint = (n) => { const img = new Uint8ClampedArray(1024); const p = painterFor(n); assert.ok(p, 'painter ' + n); p(img, rng); return img; };
  const alphas = (img) => Array.from({ length: 256 }, (_, i) => img[i * 4 + 3]);
  const glass = alphas(paint('glass')); assert.ok(glass.filter(a => a === 0).length > 150, 'glass centre clear');
  const ice = alphas(paint('ice'));
  assert.ok(ice.every(a => a >= 100), 'ice never has holes');
  assert.ok(ice.filter(a => a < 200).length > 200, 'ice body is see-through');
  assert.ok(ice.every(a => a !== 254), 'ice never uses the 254 no-tint marker');
  const sg = alphas(paint('red_stained_glass')); assert.ok(sg.filter(a => a < 250).length > 150, 'stained glass see-through');
  const lv = alphas(paint('oak_leaves')); assert.ok(lv.some(a => a < 20), 'leaves have gaps');
});
