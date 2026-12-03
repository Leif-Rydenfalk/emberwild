// Far forest (src/lod/forestgen.js, flora/place.js treesFar, src/lod/treelib.js, src/lod/farforest.js): a far tree is
// the chunk's own tree (same place, same pooled model, same turn and mirror as treesIn), on the ground the far tile
// draws, never on water; a tile's trees are a flat array (no per-tree objects); the models are a library meshed once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldGen } from '../src/worldgen.js';
import { N, T, sampler, sampleTile } from '../src/lodworker.js';
import { forestBlock, tileGround, texelView, FOREST_STRIDE } from '../src/lod/forestgen.js';
import { TreeLib, meshModel, packMesh, VSTRIDE, vertexPos } from '../src/lod/treelib.js';
import { setupBlocks } from '../src/lod/farmesh.js';

const gen = new WorldGen(7), [sx, sz] = gen._spawnXZ();

test('treesFar (exact columns) places the same trees, models and orientations as treesIn', () => {
  let same = 0, total = 0, real0 = 0, model = 0, orient = 0;
  const lib = new Map(), libCols = [];
  const id = (k, cols) => { let i = lib.get(k); if (i === undefined) { i = libCols.length; lib.set(k, i); libCols.push(cols); } return i; };
  for (const [ox, oz] of [[1000, 0], [1500, 1500]]) {
    const x0 = sx + ox, z0 = sz + oz, S = 128;
    const far = gen.flora.treesFar(gen, x0, z0, x0 + S, z0 + S, { lib: id }), real = gen.flora.treesIn(gen, x0, z0, x0 + S, z0 + S, true);
    const at = new Map(real.map(t => [t.x + ',' + t.z, t]));
    for (let i = 0; i < far.length; i += 10) {
      total++; const t = at.get(far[i] + ',' + far[i + 2]); if (!t) continue;
      same++;
      const rc = t.m.cols[t.m.cols.length - 1], fc = libCols[far[i + 8]];
      if (fc && fc[fc.length - 1] === rc) model++;
      if (far[i + 9] === t.m.rot + 4 * t.m.mir) orient++;
    }
    real0 += real.length;
  }
  assert.ok(total > 20, 'some trees in the test regions');
  assert.equal(same, total, `${same} of ${total} far trees stand on a real tree`);
  assert.ok(same >= real0 * 0.85, `${same} of ${real0} real trees have a far tree`);
  assert.equal(model, same, `${model} of ${same} far trees use the chunk's own pooled model (exact columns: no slope lean differences)`);
  assert.equal(orient, same, `${orient} of ${same} far trees have the chunk's turn and mirror`);
});

for (const mode of ['texels', 'lattice']) test(`forestBlock (${mode}): library trees on the far tile ground, flat array`, () => {
  const S = 512, s = S / N, x0 = Math.floor((sx + 1500) / S) * S, z0 = Math.floor((sz + 2000) / S) * S;
  const tile = sampleTile(sampler(gen, 0), x0, z0, S, true, null), g = tileGround(tile.data, T, x0, z0, s, true);
  assert.ok(tile.fv && tile.fv.length === T * T, 'a far forest tile carries its texels\' flora views');
  const lib = new TreeLib(), tv = mode === 'texels' ? texelView(tile.fv, T, x0, z0, s, true) : null;
  let n = 0, wet = 0;
  for (let bz = 0; bz < S; bz += 64) for (let bx = 0; bx < S; bx += 64) {
    const r = forestBlock(gen, x0 + bx, z0 + bz, 64, g, tv ? s : s * 2, lib, tv); if (!r) continue;
    assert.ok(r instanceof Float32Array && r.length % FOREST_STRIDE === 0);
    for (let i = 0; i < r.length; i += FOREST_STRIDE) {
      n++;
      assert.ok(r[i] >= x0 + bx && r[i] < x0 + bx + 64 && r[i + 2] >= z0 + bz && r[i + 2] < z0 + bz + 64, 'inside its block');
      const y = g(r[i], r[i + 2]); if (!(y === y)) wet++;
      else assert.ok(Math.abs(r[i + 1] - y) < 1e-3, 'stands on the tile ground');
      assert.ok(lib.models[r[i + 3]], 'a library model');
      assert.ok(r[i + 4] >= 0 && r[i + 4] < 8 && Number.isInteger(r[i + 4]), 'turn + mirror');
    }
  }
  assert.equal(wet, 0, 'no tree on water');
  assert.ok(n > 100, `a forest (${n} trees)`);
  assert.ok(lib.models.length < n, `models are shared (${lib.models.length} models for ${n} trees)`);
});

test('treelib: a pooled model meshed by the chunk mesher, fewer faces per coarser voxel, packed for the GPU', () => {
  setupBlocks([], null);
  const trees = gen.flora.treesIn(gen, sx + 1000, sz, sx + 1128, sz + 128, true).filter(t => t.m?.cols?.length);
  assert.ok(trees.length > 0);
  const cols = [trees[0].m.cols[trees[0].m.cols.length - 1]];
  const q = {};
  for (const f of [1, 2, 4]) { const m = meshModel(cols, f); assert.ok(m && m.quads > 0, `f ${f}`); q[f] = m.quads; }
  assert.ok(q[2] < q[1] && q[4] < q[2], `quads ${JSON.stringify(q)}`);
  const p = packMesh(meshModel(cols, 2));
  assert.equal(p.v.length, p.quads * 4 * VSTRIDE);
  // the model frame: the base column at x, z in [0, 1), the crown within the pool extent; positions on the half-block grid as meshed
  const raw = meshModel(cols, 2), P = raw.opaque?.v ? raw.opaque : raw.cutout, ps = P.ps || 1;
  for (let i = 0; i < 4; i++) assert.deepEqual(vertexPos(p.v, i).map(v => +v.toFixed(3)), [0, 1, 2].map(a => +(P.pos[i * 3 + a] / ps).toFixed(3)));
  let y0 = 1e9, r = 0; for (let i = 0; i < p.quads * 4; i++) { const [x, y, z] = vertexPos(p.v, i); y0 = Math.min(y0, y); r = Math.max(r, Math.abs(x), Math.abs(z)); }
  assert.ok(y0 >= -8 && y0 <= 1, `model base y ${y0}`);
  assert.ok(r <= 17, `model reach ${r}`);
});

// the vertex shader's instance transform (src/lod/farforest.js TREE_PULL), in JS: corner order, mirror, turn
const CORNER = [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]];
function pulled(v, q, c, ti) {
  const mir = ti[3] > 3.5, rot = Math.round(ti[3] - (mir ? 4 : 0)), k = CORNER[mir ? 1 : 0][c];
  const [x, y, z] = vertexPos(v, q * 4 + k), p = [x - 0.5, y, z - 0.5]; if (mir) p[2] = -p[2];
  const r = rot === 0 ? [p[0], p[2]] : rot === 1 ? [-p[2], p[0]] : rot === 2 ? [-p[0], -p[2]] : [p[2], -p[0]];
  return [ti[0] + r[0], ti[1] + p[1], ti[2] + r[1]];
}
test('far tree instances: the library mesh turned, mirrored and placed covers exactly the blocks the chunk stamps, faces outward', () => {
  setupBlocks([], null);
  const trees = gen.flora.treesIn(gen, sx + 1000, sz, sx + 1256, sz + 256, true).filter(t => t.m?.cols?.length);
  const seen = new Set(); let checked = 0;
  for (const t of trees) {
    const o = t.m.rot + 4 * t.m.mir; if (seen.has(o) || seen.size >= 8 && checked > 8) continue;
    seen.add(o); checked++;
    const cols = t.m.cols.slice(-1), occ = new Set();   // trunk + crown (the pooled part) in world blocks, as writeAnchor stamps it
    for (const [ck, a] of cols[0]) {
      const dx = (ck >> 6) - 32, dz = (ck & 63) - 32;
      let X = dx, Z = dz; if (t.m.mir) Z = -Z;
      const r = t.m.rot, wx = r === 0 ? X : r === 1 ? -Z : r === 2 ? -X : Z, wz = r === 0 ? Z : r === 1 ? X : r === 2 ? -Z : -X;
      for (let i = 0; i < a.length; i += 3) if (a[i + 1]) occ.add((t.m.ax + wx) + ',' + (t.m.ay + a[i]) + ',' + (t.m.az + wz));
    }
    const p = packMesh(meshModel(cols, 1)), ti = [t.m.ax + 0.5, t.m.ay, t.m.az + 0.5, o];
    let bad = 0, n = 0;
    for (let q = 0; q < p.quads; q++) {
      const a = pulled(p.v, q, 0, ti), b = pulled(p.v, q, 1, ti), c = pulled(p.v, q, 2, ti);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...nn); if (!L) continue;
      const ax = [0, 1, 2].find(i => Math.abs(nn[i]) > L * 0.99); if (ax === undefined) continue;   // cube faces only
      const cen = [0, 1, 2].map(i => (a[i] + pulled(p.v, q, 5, ti)[i] + b[i] + c[i]) / 4);
      const inside = cen.slice(), outside = cen.slice(); inside[ax] -= Math.sign(nn[ax]) * 0.25; outside[ax] += Math.sign(nn[ax]) * 0.25;
      const key = (P) => P.map(Math.floor).join(',');
      n++; if (!occ.has(key(inside)) || occ.has(key(outside))) bad++;
    }
    assert.ok(n > 10, 'faces');
    assert.ok(bad <= n * 0.02, `orientation ${o}: ${bad} of ${n} faces not on the outside of a stamped block`);
  }
  assert.ok(seen.size >= 4 && [...seen].some(o => o >= 4) && [...seen].some(o => o < 4), `turned and mirrored orientations checked (${[...seen]})`);
});

test('FarForest (main thread): a worker message fills the library texture once, instances point at their model, the lift comes off once', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { FarForest } = await import('../src/lod/farforest.js');
  setupBlocks([], null);
  // a worker message as lodworker.js runForest posts it
  const S = 512, s = S / N, x0 = Math.floor((sx + 1500) / S) * S, z0 = Math.floor((sz + 2000) / S) * S;
  const tile = sampleTile(sampler(gen, 0), x0, z0, S, true, null), g = tileGround(tile.data, T, x0, z0, s, true), lib = new TreeLib();
  const parts = []; for (let bz = 0; bz < 128; bz += 64) for (let bx = 0; bx < 128; bx += 64) { const r = forestBlock(gen, x0 + bx, z0 + bz, 64, g, s * 2, lib); if (r) parts.push(r); }
  const inst = new Float32Array(parts.reduce((a, r) => a + r.length, 0)); { let o = 0; for (const r of parts) { inst.set(r, o); o += r.length; } }
  const used = [...new Set(Array.from({ length: inst.length / FOREST_STRIDE }, (_, i) => inst[i * FOREST_STRIDE + 3]))];
  const keys = {}, meshes = []; for (const id of used) { keys[id] = lib.models[id].key; const m = lib.mesh(id, 2); if (m) meshes.push({ id, f: 2, v: m.v, quads: m.quads }); }
  const nTrees = inst.length / FOREST_STRIDE; assert.ok(nTrees > 10, `${nTrees} trees`);
  const lift = new Float32Array(T * T).fill(0); lift[5] = 6;
  const VS = 'attribute vec2 fc;\nattribute float born; varying float vBorn;\nvoid main() {\n  vec3 p = position;\n  vec4 mv = viewMatrix * vec4(p, 1.0);\n  gl_Position = projectionMatrix * mv;\n  vBorn = born;\n}';
  const FS = 'void main() {\n  vec4 t = vec4(1.0);\n#ifndef EW_SOLID\n  // The opaque material\n#endif\n  gl_FragColor = t;\n}';
  const hmap = { image: { data: new Float32Array(T * T * 4 * 4).fill(100), width: T }, ups: 0, addLayerUpdate() { this.ups++; }, needsUpdate: false };
  const lod = { game: { mobile: false, world: { mats: { opaque: { vertexShader: VS, fragmentShader: FS, uniforms: {}, defines: { EW_SOLID: '' }, side: THREE.FrontSide } } } }, uniforms: { lodProj: { value: null }, mask: { value: null }, maskInfo: { value: null } }, group: new THREE.Group(), tiles: new Map(), hmap, PH: 99, farTiles: true };
  const F = new FarForest(lod);
  assert.ok(F.on);
  const t = { x: x0, z: z0, size: S, ready: true, preview: false, layer: 1 };
  const msg = () => ({ t: 'forest', key: 'k', epoch: 1, inst: inst.slice(), f: 2, keys, meshes, lift });
  F.receive(msg(), t);
  const lib1 = F.stats.libQuads;
  assert.equal(F.stats.models, used.length);
  assert.equal(lib1, meshes.reduce((a, m) => a + m.quads, 0), 'every new mesh in the library');
  assert.equal(hmap.image.data[T * T * 4 + 5 * 4], 94, 'the canopy lift came off');
  F.receive(msg(), t);   // a duplicate (a re-queued tile): nothing changes
  assert.equal(F.stats.libQuads, lib1, 'no second copy of a mesh');
  assert.equal(hmap.image.data[T * T * 4 + 5 * 4], 94, 'the lift comes off once');
  F.dirty = true; F.fill([t]);
  const meshed = new Set(meshes.map(m => m.id)), drawn = Array.from({ length: nTrees }, (_, i) => inst[i * FOREST_STRIDE + 3]).filter(id => meshed.has(id)).length;
  assert.ok(drawn >= nTrees * 0.8, `${drawn} of ${nTrees} trees have a mesh at 2 blocks a voxel (a sapling can reduce to nothing)`);
  assert.equal(F.stats.trees, drawn, 'every tree with a mesh an instance');
  assert.ok(F.stats.draws >= 1 && F.stats.draws <= 19, `${F.stats.draws} draws`);
  console.log(`# far forest: ${F.stats.tris} tree triangles, ${F.stats.sent} submitted (${(F.stats.sent / F.stats.tris * 100).toFixed(0)} %), ${F.stats.draws} draws`);
  // each instance points at its own model's vertices in the texture
  const D = F.tex.image.data; let checked = 0;
  for (const me of F.meshes) {
    if (!me || !me.geometry.instanceCount) continue;
    const TI = me.geometry.attributes.ti.array, TM = me.geometry.attributes.tm.array, q = me.geometry.attributes.position.count / 6;
    for (let i = 0; i < me.geometry.instanceCount; i++) {
      assert.ok(TM[i * 2 + 1] <= q, 'the bucket holds the model');
      assert.ok(q <= Math.max(8, Math.ceil(TM[i * 2 + 1] * 1.5)), `bucket of ${q} quads for a ${TM[i * 2 + 1]}-quad model: padded by at most half the model (two buckets an octave)`);
      const k = inst.findIndex((v, j) => j % FOREST_STRIDE === 0 && v === TI[i * 4] && inst[j + 2] === TI[i * 4 + 2]); assert.ok(k >= 0);
      const m = meshes.find(mm => mm.id === inst[k + 3]);
      assert.equal(D[TM[i * 2] * 4], m.v[0], 'first vertex of its model'); assert.equal(TM[i * 2 + 1], m.quads); checked++;
    }
  }
  assert.equal(checked, drawn);
  // a near tile (cells of 4) inside the forest tile, its sprite trees not in yet: it lends the same trees, each on the
  // near tile's own ground (layer 2: dry at y 77), so no tree vanishes on approach; its sprites in, the lending stops
  const L2 = hmap.image.data.subarray(2 * T * T * 4, 3 * T * T * 4); for (let k = 0; k < T * T; k++) { L2[k * 4] = 77; L2[k * 4 + 1] = -1; }
  lod.tiles.set(S + ':' + x0 + ':' + z0, t);
  const near = { x: x0, z: z0, size: S / 2, ready: true, preview: false, layer: 2, box: true };
  const inNear = Array.from({ length: nTrees }, (_, i) => i * FOREST_STRIDE).filter(j => inst[j] < x0 + S / 2 && inst[j + 2] < z0 + S / 2 && meshed.has(inst[j + 3])).length;
  assert.ok(inNear > 3, `${inNear} trees in the near tile`);
  F.dirty = true; F.fill([near]);
  assert.equal(F.stats.trees, inNear, 'the near tile shows every tree of its square');
  assert.equal(F.stats.borrowed, 1);
  const B0 = near.forestBorrow; assert.ok(B0 && B0.L.length >= inNear * FOREST_STRIDE, 'the borrowed trees kept on the tile');
  F.dirty = true; F.fill([near]); assert.equal(near.forestBorrow, B0, 'a refill reuses them (no rescan of the parent forest)');
  assert.equal(F.stats.trees, inNear);
  near.hv = 1; F.dirty = true; F.fill([near]); assert.notEqual(near.forestBorrow, B0, 'new heights: re-grounded');
  for (const me of F.meshes) if (me) for (let i = 0; i < me.geometry.instanceCount; i++) assert.equal(me.geometry.attributes.ti.array[i * 4 + 1], 77, 'on the near ground');
  near.preview = true; F.dirty = true; F.fill([near]);
  assert.equal(F.stats.trees, 0, 'a preview tile lends nothing (its heights are not the final ground)');
  near.preview = false; near.trees = new Float32Array(0); F.dirty = true; F.fill([near]);
  assert.equal(F.stats.trees, 0, 'its sprites are in: the voxel trees leave');
});
