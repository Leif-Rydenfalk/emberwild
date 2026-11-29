// Lying logs in generated trees (src/flora/arbor.js settleAxes): every log voxel's pillar axis follows the wood around
// it, so the ring (end) tile only shows where a run of wood really ends, and both meshers (src/core/mesh-js.js and the
// wasm core/src/mesh.rs) put the bark tile on a lying log's long faces and the ring tile on its two ends only.
// Bug 2026-11-29: branches showed pale ring squares along their sides (staircase steps and the sphere sweep of thick
// limbs kept the axis of the segment that laid them, with no wood on either side along it).
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const F = await import('../src/flora.js');
const O = await import('../src/orient.js');
O.registerOrientations();   // as main.js / worker.js do, before any tree is grown
const G = await import('../src/flora/grow.js');
const { BLOCKS } = await import('../src/blocks.js');
const { COLS } = await import('../src/textures.js');
const { lightTables } = await import('../src/light.js');
const { createMesher, blockTables, faceTile } = await import('../src/core/mesh-js.js');
const core = await import('../src/core/core.js');
const { mulberry, seedFromString } = await import('../src/noise.js');

const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], AXIS_OF_DIR = [1, 2, 0];
const isLog = (id) => !!BLOCKS[id] && /_log$/.test(BLOCKS[id].name) && O.pillar(id);
function trees() {
  const out = [];
  for (const b of ['forest', 'dark_forest', 'rainforest', 'savanna', 'birch_forest', 'pine_taiga']) for (let v = 0; v < 3; v++) {
    const S = F.speciesFor(7, b, {}, v); if (!S || S.shape === 'mushroom') continue;
    const m = G.buildModel(G.ageSpecies(S, 1.25), mulberry(seedFromString(S.key)), { roots: false });
    const fl = G.flatModel(m), V = new Map();
    for (let i = 0; i < fl.length; i += 5) V.set(fl[i] + ',' + fl[i + 1] + ',' + fl[i + 2], fl[i + 3]);
    out.push({ S, fl, V });
  }
  return out;
}
const TREES = trees();

test('trees have lying branch logs, and no log voxel lies across its wood', () => {
  let lying = 0, logs = 0;
  for (const { S, V } of TREES) {
    const wood = (x, y, z) => isLog(V.get(x + ',' + y + ',' + z));
    for (const [k, id] of V) {
      if (!isLog(id)) continue;
      logs++;
      const [x, y, z] = k.split(',').map(Number), a = AXIS_OF_DIR[O.facingOf(id)];
      if (a !== 1) lying++;
      const n = AX.map(([dx, dy, dz]) => (wood(x + dx, y + dy, z + dz) ? 1 : 0) + (wood(x - dx, y - dy, z - dz) ? 1 : 0));
      // its own axis carries at least as much wood as any other (a voxel never shows rings along a run of wood)
      assert.ok(n[a] >= Math.max(...n), `${S.name} ${k}: axis ${a} has ${n[a]} wood neighbours, another axis ${Math.max(...n)}`);
    }
  }
  assert.ok(logs > 1000 && lying > 100, `logs ${logs}, lying ${lying}`);
});

// one tree in a mesher region (section + 14-block margins, one section above and below), meshed by JS and wasm
const M = 14, RX = 16 + 2 * M, RZ = RX, RY = 48, RA = RX * RZ, RN = RA * RY, BASE = M + M * RX + 16 * RA;
const T = lightTables(BLOCKS, BLOCKS.length), TB = { BLOCKS, T, COLS, ...blockTables(BLOCKS, BLOCKS.length) };
const R = { region: new Uint16Array(RN), sky: new Uint8Array(RN).fill(15), LR: new Uint8Array(RN), LG: new Uint8Array(RN), LB: new Uint8Array(RN), RX, RZ, RY };
const meshJS = createMesher(R, TB);
const wasm = await core.ready();
if (wasm) { core.setMode('wasm'); core.setTables(BLOCKS, T, COLS); core.regionInit(RX, RZ, RY, M); }
const tileOf = (u, v) => Math.floor(u * COLS) + Math.floor((1 - v) * COLS) * COLS;   // atlas uv (inset) -> tile (square atlas)

// per opaque quad: the block it belongs to (region coords) and its normal axis/sign, and its tile
function quads(part) {
  const out = [];
  for (let q = 0; q < part.v; q += 4) {
    const P = part.pos, c = [0, 1, 2].map(a => (P[q * 3 + a] + P[q * 3 + 3 + a] + P[q * 3 + 6 + a] + P[q * 3 + 9 + a]) / 4);
    const ax = [0, 1, 2].find(a => P[q * 3 + a] === P[q * 3 + 3 + a] && P[q * 3 + a] === P[q * 3 + 6 + a] && Number.isInteger(c[a]));
    if (ax === undefined) continue;
    const u = (part.uv[q * 2] + part.uv[q * 2 + 4]) / 2, v = (part.uv[q * 2 + 1] + part.uv[q * 2 + 5]) / 2;
    out.push({ c, ax, tile: tileOf(u, v) });
  }
  return out;
}

test('meshed trees: bark on the long faces of lying logs, rings only on their ends (JS and wasm meshers agree)', () => {
  let ends = 0, sides = 0, checked = 0;
  for (const { S, fl } of TREES.slice(0, 8)) for (const lift of [6, 12]) {
    R.region.fill(0);
    const ids = new Map();
    for (let i = 0; i < fl.length; i += 5) {
      const x = fl[i] + M + 8, y = fl[i + 1] + 16 - lift, z = fl[i + 2] + M + 8;
      if (x < 0 || x >= RX || z < 0 || z >= RZ || y < 0 || y >= RY) continue;
      R.region[x + z * RX + y * RA] = fl[i + 3];
    }
    const a = meshJS(BASE, 0);
    if (!a?.opaque) continue;
    if (wasm) {
      const vw = core.views(); vw.region.set(R.region); vw.sky.set(R.sky); vw.LR.fill(0); vw.LG.fill(0); vw.LB.fill(0);
      const b = core.mesh(BASE, 0, false);
      assert.equal(b.opaque.v, a.opaque.v, S.name + ' vertex count');
      assert.ok(Buffer.compare(Buffer.from(a.opaque.uv.buffer, a.opaque.uv.byteOffset, a.opaque.uv.byteLength), Buffer.from(b.opaque.uv.buffer, b.opaque.uv.byteOffset, b.opaque.uv.byteLength)) === 0, S.name + ' uv (tiles) differ between JS and wasm');
    }
    for (const { c, ax, tile } of quads(a.opaque)) {
      // the block behind the face: step half a block against the open side (whichever neighbour holds a log)
      const p = c.map(Math.floor);
      const cands = [p.slice(), p.slice()]; cands[0][ax] = c[ax]; cands[1][ax] = c[ax] - 1;
      for (const q of cands) {
        const id = R.region[(q[0] + M) + (q[2] + M) * RX + (q[1] + 16) * RA];
        if (!isLog(id)) continue;
        const d = BLOCKS[id], la = AXIS_OF_DIR[O.facingOf(id)];
        const ring = d.tiles.top;
        const f = ax * 2 + (q === cands[0] ? 1 : 0);   // mesher face order +x, -x, +y, -y, +z, -z (face of block q)
        if (faceTile(d, f) !== tile) continue;          // the other candidate's face
        checked++;
        if (ax === la) { ends++; assert.ok(tile === ring || tile === d.tiles.bottom, `${S.name}: end face of a ${['x', 'y', 'z'][la]} log is not the ring tile`); }
        else { sides++; assert.ok(tile !== ring && tile !== d.tiles.bottom, `${S.name}: long face of a ${['x', 'y', 'z'][la]} log shows the ring tile`); }
      }
    }
  }
  assert.ok(checked > 500 && sides > ends, `faces checked ${checked} (sides ${sides}, ends ${ends})`);
});
