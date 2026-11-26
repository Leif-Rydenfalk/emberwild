// wasm core (repo:emberwild/core) vs the JS engine, byte for byte: light grids, light hash,
// mesh vertex arrays (the shared quad index is implied by the vertex count), simplex noise.
// Fixtures are real worldgen sections (surface, cave, deep, some with torches).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core/core.js';
import { Simplex } from '../src/noise.js';
import { createMesher } from '../src/core/mesh-js.js';
import { fixtures, jsLight, jsLightHash, T, TB, BLOCKS, COLS, M, RX, RZ, RY, RN, RA, BASE } from '../bench/core-fixtures.mjs';

const FX = fixtures({ surface: 30, cave: 20, deep: 20 });
const ok = await core.ready();
core.setMode('wasm');

const R = { region: null, sky: new Uint8Array(RN), LR: new Uint8Array(RN), LG: new Uint8Array(RN), LB: new Uint8Array(RN), RX, RZ, RY };
const meshJS = createMesher(R, TB);
const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
function sameMesh(a, b, msg) {
  if (!a || !b) { assert.equal(!!a, !!b, msg + ' null-ness'); return; }
  for (const part of ['opaque', 'cutout', 'trans']) {
    const x = a[part], y = b[part];
    assert.equal(!!x, !!y, `${msg} ${part} present`);
    if (!x) continue;
    assert.equal(x.v, y.v, `${msg} ${part} vertex count`);
    for (const k of ['pos', 'uv', 'lt', 'fx']) assert.ok(Buffer.compare(bytes(x[k]), bytes(y[k])) === 0, `${msg} ${part}.${k} bytes differ`);
  }
}

test('wasm loads', () => { assert.ok(ok, 'core_bg.wasm instantiated'); assert.ok(core.useWasm()); });

test('fixtures cover surface, cave, deep, emitters', () => {
  const kinds = new Set(FX.map(f => f.kind));
  for (const k of ['surface', 'cave', 'deep']) assert.ok(kinds.has(k), k);
  assert.ok(FX.some(f => f.emit), 'some fixture has block light');
  assert.ok(FX.length >= 60);
});

core.setTables(BLOCKS, T, COLS);
core.regionInit(RX, RZ, RY, M);

test('light: sky + RGB grids identical', () => {
  let lit = 0;
  for (const fx of FX) {
    jsLight(fx, R.sky, R.LR, R.LG, R.LB);
    let v = core.views(); v.region.set(fx.region); v.top.set(fx.top);
    core.computeLight(fx.sky, fx.emit);
    v = core.views();
    for (const [k, a] of [['sky', R.sky], ['LR', R.LR], ['LG', R.LG], ['LB', R.LB]]) assert.ok(Buffer.compare(a, v[k]) === 0, `${fx.name} ${k}`);
    assert.equal(core.lightHash(16), jsLightHash(R.sky, R.LR, R.LG, R.LB), fx.name + ' hash');
    if (R.LR.some(x => x)) lit++;
  }
  assert.ok(lit > 0, 'block light exercised');
});

test('light: light.js-signature drop-ins identical', () => {
  const q = new Int32Array(RN * 3), s = new Int32Array(RN);
  for (const fx of FX.slice(0, 20)) {
    jsLight(fx, R.sky, R.LR, R.LG, R.LB);
    const sky = new Uint8Array(RN), a = new Uint8Array(RN), b = new Uint8Array(RN), c = new Uint8Array(RN);
    core.skyLight(sky, fx.region, fx.top, T, q, RX, RZ, RY);
    core.blockLight(a, b, c, fx.region, T, q, s, RX, RZ, RY);
    assert.ok(Buffer.compare(sky, R.sky) === 0 && Buffer.compare(a, R.LR) === 0 && Buffer.compare(b, R.LG) === 0 && Buffer.compare(c, R.LB) === 0, fx.name);
  }
});

test('mesh: vertex arrays identical (pos, uv, lt, fx)', () => {
  let verts = 0;
  for (const fx of FX) {
    jsLight(fx, R.sky, R.LR, R.LG, R.LB); R.region = fx.region;
    const a = meshJS(BASE, 0);
    const v = core.views(); v.region.set(fx.region); v.top.set(fx.top);
    core.computeLight(fx.sky, fx.emit);
    const b = core.mesh(BASE, 0, false);
    sameMesh(a, b, fx.name);
    if (a) for (const p of ['opaque', 'cutout', 'trans']) verts += a[p]?.v || 0;
    // a nonzero y0 (absolute section bottom) also matches
    if (fx.kind === 'deep') sameMesh(meshJS(BASE, -160), core.mesh(BASE, -160, false), fx.name + ' y0');
  }
  assert.ok(verts > 10000, 'meshes are non-trivial: ' + verts);
});

const quadArea = (pos, q) => {
  const o = q * 12, P = k => [pos[o + k * 3], pos[o + k * 3 + 1], pos[o + k * 3 + 2]];
  const [a, b, c] = [P(0), P(1), P(2)];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  return Math.hypot(...u) * Math.hypot(...w);
};
test('greedy: same opaque area, fewer quads, uniform merged quads, other buffers unchanged', () => {
  let qin = 0, qout = 0;
  for (const fx of FX) {
    const v = core.views(); v.region.set(fx.region); v.top.set(fx.top);
    core.computeLight(fx.sky, fx.emit);
    const a = core.mesh(BASE, 0, false), g = core.mesh(BASE, 0, true);
    if (!a) { assert.equal(g, null); continue; }
    for (const p of ['cutout', 'trans']) sameMesh({ [p]: a[p] }, { [p]: g[p] }, fx.name + ' ' + p);
    const A = a.opaque, G = g.opaque;
    if (!A) { assert.equal(G, null); continue; }
    let sa = 0, sg = 0;
    for (let q = 0; q < A.v / 4; q++) sa += quadArea(A.pos, q);
    for (let q = 0; q < G.v / 4; q++) sg += quadArea(G.pos, q);
    assert.ok(Math.abs(sa - sg) < 1e-3 * Math.max(1, sa), `${fx.name} area ${sa} vs ${sg}`);
    assert.equal(G.tile.length, G.v);
    qin += A.v / 4; qout += G.v / 4;
  }
  assert.ok(qout < qin, `greedy reduces quads ${qin} -> ${qout}`);
  console.log(`# greedy opaque quads ${qin} -> ${qout} (${(100 * (1 - qout / qin)).toFixed(1)}% fewer)`);
});

test('noise: permutation and n2/n3/fbm2/fbm3 bit-identical', () => {
  const seeds = [0, 1, 12345, -7, 2147483647, 12345 + 50000 + 3 * 104729, 4294967295 + 9, 12345 + 7919 * 11];
  const buf = new Float64Array(1), bits = (x) => { buf[0] = x; return new BigUint64Array(buf.buffer)[0]; };
  for (const sd of seeds) {
    const j = new Simplex(sd), w = new core.WasmSimplex(sd);
    assert.deepEqual(w.perm, j.perm, 'perm ' + sd);
    let r = 1;
    const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r / 4294967296; };
    for (let i = 0; i < 20000; i++) {
      const sc = [1, 30, 900, 1e5][i & 3], x = (rnd() - 0.5) * sc, y = (rnd() - 0.5) * sc, z = (rnd() - 0.5) * sc;
      assert.equal(bits(w.n2(x, y)), bits(j.n2(x, y)), `n2 ${sd} ${x} ${y}`);
      assert.equal(bits(w.n3(x, y, z)), bits(j.n3(x, y, z)), `n3 ${sd}`);
      if (i % 8 === 0) {
        assert.equal(bits(w.fbm2(x, y, 1 + (i % 5), 2, 0.5)), bits(j.fbm2(x, y, 1 + (i % 5), 2, 0.5)), 'fbm2');
        assert.equal(bits(w.fbm2(x, y, 3, 2.1, 0.45)), bits(j.fbm2(x, y, 3, 2.1, 0.45)), 'fbm2 lac/gain');
        assert.equal(bits(w.fbm3(x, y, z, 3)), bits(j.fbm3(x, y, z, 3)), 'fbm3');
      }
      // integer worldgen-style coordinates
      const ix = (i * 37) - 9000, iz = (i * 11) - 3000;
      assert.equal(bits(w.n3(ix / 90, (i % 400) / 46, iz / 90)), bits(j.n3(ix / 90, (i % 400) / 46, iz / 90)), 'n3 grid-like');
      assert.equal(bits(w.fbm2(ix / 1400, iz / 1400, 3)), bits(j.fbm2(ix / 1400, iz / 1400, 3)), 'fbm2 grid-like');
    }
  }
});

test('noise: grid2/grid3 batch calls match per-point JS (worldgen _caveGrid layout)', () => {
  const j = new Simplex(12345 + 7919 * 3), w = new core.WasmSimplex(12345 + 7919 * 3);
  const nx = 5, ny = 98, nz = 5, a = new Float64Array(nx * ny * nz), b = new Float64Array(nx * ny * nz);
  w.grid3(a, nx, ny, nz, -320, 4, 90, 0, 4, 46, 160, 4, 90);
  let o = 0;
  for (let gz = 0; gz < nz; gz++) for (let gx = 0; gx < nx; gx++) { const wx = -320 + gx * 4, wz = 160 + gz * 4; for (let gy = 0; gy < ny; gy++) b[o++] = j.n3(wx / 90, gy * 4 / 46, wz / 90); }
  assert.ok(Buffer.compare(bytes(a), bytes(b)) === 0, 'grid3');
  j.grid3(b, nx, ny, nz, -320, 4, 90, 0, 4, 46, 160, 4, 90);
  assert.ok(Buffer.compare(bytes(a), bytes(b)) === 0, 'JS grid3 fallback');
  const c = new Float64Array(256), d = new Float64Array(256);
  w.grid2(c, 16, 16, 4096, 1, 260, -512, 1, 260, 2, 2, 0.5);
  for (let iz = 0; iz < 16; iz++) for (let ix = 0; ix < 16; ix++) d[iz * 16 + ix] = j.fbm2((4096 + ix) / 260, (-512 + iz) / 260, 2, 2, 0.5);
  assert.ok(Buffer.compare(bytes(c), bytes(d)) === 0, 'grid2 fbm');
});

test('mode switch: ?core=js path uses the JS implementations', () => {
  core.setMode('js');
  assert.equal(core.useWasm(), false);
  assert.ok(core.simplex(5) instanceof Simplex);
  core.setMode('wasm');
  assert.ok(core.simplex(5) instanceof core.WasmSimplex);
});

// flat light (mode 3, engine default): every cube face carries the light of the cell in front of it,
// so greedy can merge by tile/anim/AO; light comes in stepped per-cell bands (pixel-art look)
test('flat greedy: same opaque area, uniform light per quad = front cell light, big quad savings', () => {
  const per = {};
  for (const fx of FX) {
    const v0 = core.views(); v0.region.set(fx.region); v0.top.set(fx.top);
    core.computeLight(fx.sky, fx.emit);
    const a = core.mesh(BASE, 0, false), g = core.mesh(BASE, 0, 3);
    const v = core.views();
    if (!a) { assert.equal(g, null); continue; }
    const A = a.opaque, G = g.opaque;
    if (!A) { assert.equal(G, null); continue; }
    let sa = 0, sg = 0;
    for (let q = 0; q < A.v / 4; q++) sa += quadArea(A.pos, q);
    for (let q = 0; q < G.v / 4; q++) sg += quadArea(G.pos, q);
    assert.ok(Math.abs(sa - sg) < 1e-3 * Math.max(1, sa), `${fx.name} area ${sa} vs ${sg}`);
    for (let q = 0; q < G.v / 4; q++) {
      const o = q * 16, lt = G.lt;
      for (let k = 1; k < 4; k++) for (let c = 0; c < 4; c++) assert.equal(lt[o + k * 4 + c], lt[o + c], `${fx.name} quad ${q} light uniform`);
      // front cell = quad centre pushed half a block along the face normal
      const p = G.pos, P = (k) => [p[q * 12 + k * 3], p[q * 12 + k * 3 + 1], p[q * 12 + k * 3 + 2]];
      const [a0, a1, a2] = [P(0), P(1), P(2)];
      const e1 = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]], e2 = [a2[0] - a1[0], a2[1] - a1[1], a2[2] - a1[2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], ln = Math.hypot(...n);
      const ctr = [0, 1, 2].map(i => (a0[i] + a2[i]) / 2 + n[i] / ln * 0.5);
      const [x, y, z] = ctr.map(Math.floor), ri = BASE + x + z * RX + y * RA;
      if (x < -1 || x > 16 || y < -1 || y > 16 || z < -1 || z > 16) continue;
      const id = fx.region[ri - n.map(c => c / ln).reduce((s, c, i) => s + Math.round(c) * [1, RA, RX][i], 0)];
      assert.equal(lt[o], v.sky[ri] * 17, `${fx.name} quad ${q} sky = front cell`);
      assert.equal(lt[o + 1], Math.max(v.LR[ri], T.ER[id] || 0) * 17, `${fx.name} quad ${q} red`);
    }
    const s = per[fx.kind] ||= [0, 0];
    s[0] += A.v / 4; s[1] += G.v / 4;
  }
  for (const [k, [qin, qout]] of Object.entries(per)) {
    console.log(`# flat greedy ${k}: opaque quads ${qin} -> ${qout} (${(100 * (1 - qout / qin)).toFixed(1)}% fewer)`);
    assert.ok(qout <= qin, k + ' never adds quads');
  }
});

// light-volume mode (2, the engine default with ?lv): cube faces merge by tile/anim only, carry
// shade 0 and tile-local uv; the shader lights them from the per-section volume
test('lv greedy (mode 2): same opaque area, cube faces flagged shade 0 with tiles, large savings', () => {
  const per = {};
  for (const fx of FX) {
    const v0 = core.views(); v0.region.set(fx.region); v0.top.set(fx.top);
    core.computeLight(fx.sky, fx.emit);
    const a = core.mesh(BASE, 0, false), g = core.mesh(BASE, 0, 2);
    if (!a || !a.opaque) continue;
    const A = a.opaque, G = g.opaque;
    let sa = 0, sg = 0;
    for (let q = 0; q < A.v / 4; q++) sa += quadArea(A.pos, q);
    for (let q = 0; q < G.v / 4; q++) sg += quadArea(G.pos, q);
    assert.ok(Math.abs(sa - sg) < 1e-3 * Math.max(1, sa), `${fx.name} area ${sa} vs ${sg}`);
    assert.equal(G.tile.length, G.v);
    let flagged = 0;
    for (let k = 0; k < G.v; k++) if (G.fx[k * 2] === 0) { flagged++; assert.ok(G.tile[k] < 65535, 'flagged vertex has a tile'); }
    assert.ok(flagged > 0, fx.name + ' has volume-lit faces');
    sameMesh({ trans: a.trans }, { trans: g.trans }, fx.name + ' trans');
    // cutout cubes (leaves, glass) merge too: same area, every vertex has a tile entry
    if (a.cutout) {
      let ca = 0, cg = 0;
      for (let q = 0; q < a.cutout.v / 4; q++) ca += quadArea(a.cutout.pos, q);
      for (let q = 0; q < g.cutout.v / 4; q++) cg += quadArea(g.cutout.pos, q);
      assert.ok(Math.abs(ca - cg) < 1e-3 * Math.max(1, ca), `${fx.name} cutout area ${ca} vs ${cg}`);
      assert.equal(g.cutout.tile.length, g.cutout.v);
    }
    const s = per[fx.kind] ||= [0, 0, 0, 0];
    s[0] += A.v / 4; s[1] += G.v / 4; s[2] += (a.cutout?.v || 0) / 4; s[3] += (g.cutout?.v || 0) / 4;
  }
  for (const [k, [qin, qout, cin, cout]] of Object.entries(per)) {
    console.log(`# lv greedy ${k}: opaque quads ${qin} -> ${qout} (${(100 * (1 - qout / qin)).toFixed(1)}% fewer), cutout ${cin} -> ${cout}`);
    assert.ok(qout < qin * 0.85, k + ' saves at least 15%');
  }
});
