// Item icons (Leif 2026-12-01: "the ui doesnt hold up at all to the graphics. we need to fix the icons"): box-shaped
// blocks are drawn as their real boxes (src/ui.js boxyIcon / boxLayout / drawBoxes), and item icon painters start
// clear (no white square round a scroll, a basket, the Book of Works). node --test test/icons.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { installStubs, mapThree } from './smoke.mjs';
installStubs(); mapThree();
const { boxyIcon, boxLayout } = await import('../src/ui.js');
await import('../src/content/works.js'); await import('../src/content/pile.js');
const { ITEMS, BY_NAME: B } = await import('../src/blocks.js');
const { painterFor } = await import('../src/textures.js');
const { mulberry, seedFromString } = await import('../src/noise.js');

test('which box shapes draw as boxes: small or many boxes yes, a full-footprint slab or bed no', () => {
  assert.equal(boxyIcon([[5, 0, 5, 11, 9, 11]]), true, 'a lantern');
  assert.equal(boxyIcon([[6, 0, 6, 10, 16, 10], [6, 12, 0, 10, 15, 16], [0, 12, 6, 16, 15, 10]]), true, 'a fence');
  assert.equal(boxyIcon([[0, 0, 0, 16, 8, 16]]), false, 'a slab keeps the cube path');
  assert.equal(boxyIcon(null), false);
});

test('the layout fills the slot and stays inside it; small things are scaled up, a cube is not blown up', () => {
  for (const boxes of [[[5, 0, 5, 11, 9, 11]], [[7, 0, 7, 9, 16, 9]], [[0, 0, 7, 16, 16, 9]], [[0, 0, 0, 16, 8, 16], [0, 8, 8, 16, 16, 16]], [[0, 0, 0, 16, 16, 16]]]) {
    const { k, P, min, max } = boxLayout(boxes, 32);
    let x0 = 99, x1 = -99, y0 = 99, y1 = -99;
    for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) { const [sx, sy] = P(x, y, z); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
    assert.ok(x0 >= -0.01 && x1 <= 32.01 && y0 >= -0.01 && y1 <= 32.01, `inside: ${JSON.stringify(boxes)} -> ${[x0, x1, y0, y1].map(v => v.toFixed(1))}`);
    assert.ok(Math.max(x1 - x0, y1 - y0) >= 24, 'fills most of the slot');
    assert.ok(k <= 1.9 + 1e-9);
  }
  assert.ok(boxLayout([[5, 0, 5, 11, 9, 11]]).k > 1.5, 'a lantern is drawn big');
});

test('item icon painters start clear: no opaque white square', () => {
  const names = ['item_book_of_works', 'item_book_stack', 'item_scroll', 'item_note', 'item_folio', 'item_basket', 'item_provision_crate', 'item_quiver', 'item_purse', 'item_key_ring'];
  for (const n of names) {
    const img = new Uint8ClampedArray(1024).fill(255); painterFor(n)(img, mulberry(seedFromString(n)), 0);
    let clear = 0, white = 0; for (let i = 0; i < 1024; i += 4) { if (img[i + 3] < 10) clear++; if (img[i] > 250 && img[i + 1] > 250 && img[i + 2] > 250 && img[i + 3] > 250) white++; }
    assert.ok(clear > 20, `${n}: ${clear} clear pixels`); assert.ok(white < 8, `${n}: ${white} white pixels`);
  }
  assert.ok(ITEMS[B.book_of_works]);
});
