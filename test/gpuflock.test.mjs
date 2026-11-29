// GPU bird flocks (src/gpuflock.js) without a browser: the CPU side that must mirror the GPU exactly (geese ranks and
// the lead rotation, the texel range allocator), the shaders' tables matching the worker sim's, the draw shader
// patched from birds.js, and the flock controller (spawn, split, merge, roost, leave) driving its parameter texture.
// The GPU step itself runs in a browser: tools/birdbench (debshot probe) checks it against the worker sim.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gooseRank, rotateGeese, RangeAlloc, GpuFlocks, SHADERS, gpuBirdVertex, T, G, GSLOTS, MODE } from '../src/gpuflock.js';
import { FLOCK_SIM, SP } from '../src/flocksim.js';

test('geese ranks: two arms, every rank once, arm lengths as counted', () => {
  for (const [n, nA] of [[13, 6], [15, 4], [25, 17], [2, 1], [7, 0]]) {
    const r = Array.from({ length: n }, (_, k) => gooseRank(k, n, nA));
    assert.equal(new Set(r).size, n, 'distinct');
    assert.equal(r.filter((x) => x > 0 && (x & 1)).length, nA);
    const len = [0, 0]; for (const x of r) if (x) len[x & 1] = Math.max(len[x & 1], x >> 1);
    assert.deepEqual(len, [n - 1 - nA, nA]);
  }
});

test('the lead goose rotation keeps one leader and both arms contiguous', () => {
  const n = 15, nA = 6, ranks = Int32Array.from({ length: n }, (_, k) => gooseRank(k, n, nA)), len = [n - 1 - nA, nA];
  for (let k = 0; k < 40; k++) {
    const before = Array.from(ranks), { lead } = rotateGeese(ranks, len);
    assert.equal(ranks.filter((x) => x === 0).length, 1, 'one leader');
    assert.equal(ranks[lead], 0); assert.ok(before[lead] === 2 || before[lead] === 3, 'the front of an arm takes over');
    for (const s of [0, 1]) { const rows = [...ranks].filter((x) => x && (x & 1) === s).map((x) => x >> 1).sort((a, b) => a - b); assert.deepEqual(rows, rows.map((_, i) => i + 1)); assert.equal(rows.length, len[s]); }
  }
});

test('the texel allocator: first fit, coalescing, high water', () => {
  const a = new RangeAlloc(1000);
  const x = a.alloc(300), y = a.alloc(300), z = a.alloc(300);
  assert.deepEqual([x, y, z], [0, 300, 600]); assert.equal(a.alloc(200), -1);
  a.release(y, 300); assert.equal(a.alloc(250), 300); a.release(300, 250); a.release(x, 300); a.release(z, 300);
  assert.deepEqual(a.free, [[0, 1000]]); assert.equal(a.hi, 900); assert.equal(a.used(), 0);
});

test('the shaders carry the worker sim tables, and the draw shader reads the state textures', () => {
  const src = FLOCK_SIM.toString();
  const table = (name) => new Function('return ' + new RegExp(`const ${name} = (\\[[\\s\\S]*?\\]);`).exec(src)[1].replace(/\/\/[^\n]*/g, ''))();
  assert.deepEqual(table('T'), T); assert.deepEqual(table('G'), G);
  for (const k of ['SIM_F', 'GRID_V', 'RED1_F']) assert.ok(SHADERS[k].includes('void main'));
  const V = /const V = `([\s\S]*?)`;/.exec(fs.readFileSync(new URL('../src/birds.js', import.meta.url), 'utf8'))[1];
  const gv = gpuBirdVertex(V);
  assert.ok(gv.includes('texelFetch(S0') && !/attribute vec4 b[AB]/.test(gv));
});

// a GpuFlocks with its GPU half stubbed out: the controller and the parameter texture it fills
function ctrl() {
  const g = Object.create(GpuFlocks.prototype);
  Object.assign(g, { MAX: 51200, TH: 200, alloc: new RangeAlloc(51200), slots: new Array(GSLOTS).fill(null), cool: new Int32Array(GSLOTS), nextId: 1, groups: new Map(), queue: [], ev: {},
    fp: { image: { data: new Float32Array(8 * GSLOTS * 4) } }, per: { image: { data: new Float32Array(16 * GSLOTS * 4) } }, hmKey: new Int32Array(128 * 128 * 2).fill(0x7fffffff), hm: { image: { data: new Float32Array(128 * 128 * 4) } }, prof: { uploads: 0 } });
  for (let s = 0; s < GSLOTS; s++) g.fp.image.data[s * 32 + 1] = MODE.free;
  return g;
}
test('the controller: a murmuration splits into a lobe on the same texels, rejoins, roosts and frees its range', () => {
  const g = ctrl(), cam = { x: 0, y: 70, z: 0 };
  const f = g.spawn({ sp: SP.starling, n: 12000, x: 10, y: 100, z: 0, spread: 40, mode: 'murmur', swirl: 40, life: 200 });
  assert.equal(f.grp.start, 0); assert.equal(g.queue.length, 1);
  const d = g.fp.image.data; assert.equal(d[f.slot * 32 + 1], MODE.murmur); assert.equal(d[f.slot * 32 + 3], 12000);
  let splits = 0, merges = 0, waves = 0;
  for (let k = 0; k < 30 * 230; k++) {
    g.ev = {}; g.goals(1 / 30, cam, 0);
    if (g.ev.split) { splits++; const c = g.slots[g.ev.split[1]]; assert.equal(c.grp, f.grp, 'a lobe scans the same texels'); }
    if (g.ev.merge) merges++;
    for (const q of g.flocks()) { g.writeFlock(q); if (q.wTrig) waves++; }
  }
  assert.ok(splits >= 1 && merges >= 1, `split ${splits} merge ${merges}`);
  assert.ok(waves > 20, 'waves ' + waves);
  assert.equal(g.flocks().length, 0, 'roosted and gone');
  for (let k = 0; k < 6; k++) g.pendingFree = g.pendingFree.filter((e) => (--e[2] > 0) || (g.alloc.release(e[0], e[1]), false));
  assert.equal(g.alloc.used(), 0, 'its texels are free again');
});
test('the controller: geese rotate their leader with the GPU; a wander flock leaves and is freed', () => {
  const g = ctrl(), cam = { x: 0, y: 70, z: 0 };
  const f = g.spawn({ sp: SP.goose, n: 15, x: 0, y: 130, z: 0, hd: 0, mode: 'cross', gx: 5000, gy: 130, gz: 0, life: 900 });
  let rot = 0;
  for (let k = 0; k < 30 * 120; k++) { g.ev = {}; g.goals(1 / 30, { x: f.cx, y: 70, z: f.cz }, 0); if (g.ev.rot) { rot++; assert.equal(f.ranks[f.leader - f.grp.start], 0, 'leader texel holds rank 0'); } }
  assert.ok(rot >= 1, 'rotations ' + rot);
  const s = g.spawn({ sp: SP.swift, n: 40, x: 0, y: 110, z: 0, mode: 'wander', life: 3 });
  for (let k = 0; k < 30 * 80; k++) { g.ev = {}; g.goals(1 / 30, cam, 0); }
  assert.ok(!g.slots.includes(s), 'left and freed');
});
