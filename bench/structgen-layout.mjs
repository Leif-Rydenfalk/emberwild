// Settlement plans as images: the 2D layout (wards, lanes, walls, plots by kind of building) and, with
// --voxel, a top-down map of the built 3D town (the highest block of every column, shaded by height).
//   node bench/structgen-layout.mjs --cls city --seeds 3,4,5 [--voxel] [--out bench/out] [--amp 5]
import fs from 'node:fs';
import '../src/gameplay_blocks.js';
import { writePNG } from './png.mjs';
import { blockColour } from './structgen-iso.mjs';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { PLANNERS } from '../src/structgen/index.js';
import { rasterLayout } from '../src/structgen/layout2d.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { BLOCKS } from '../src/blocks.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] ?? true); };
const cls = arg('cls', 'city'), seeds = String(arg('seeds', '3,4,5')).split(',').map(Number), out = arg('out', 'bench/out'), amp = +arg('amp', 5), voxel = process.argv.includes('--voxel');
fs.mkdirSync(out, { recursive: true });
// a castle's estate: --kind castle --size medium --state held (2D estate plan + top-down of the build)
if (arg('kind') === 'castle') {
  const size = arg('size', 'medium'), state = arg('state', 'held');
  for (const seed of seeds) {
    const T = fakeTerrain({ base: 120, amp, seed, hill: { x: 0, z: 0, r: 60, h: 14 } });
    const site = { type: 'landmark', kind: 'castle', x: 0, z: 0, y: T.ground(0, 0), id: 400 + seed, size, state, living: state === 'held', estate: true };
    const t0 = performance.now(), plan = PLANNERS.castle(site, T, 1234), E = plan.estate, ER = E.r + 6, N = 2 * ER + 1, s = 2;
    console.log(`castle ${size} ${state} ${seed}: estate r ${E.r}, village ${E.village?.buildings.length} buildings, places ${E.places.map(p => p.type).join(' ')}; plan ${(performance.now() - t0).toFixed(0)} ms`);
    // 2D estate plan: land, the village plan, the castle, the places
    const im = new Uint8ClampedArray(N * s * N * s * 4), put = (i, j, c) => { for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) { const k = ((j * s + b) * N * s + i * s + a) * 4; im[k] = c[0]; im[k + 1] = c[1]; im[k + 2] = c[2]; im[k + 3] = 255; } };
    const VL = E.layout;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i - ER, z = j - ER, h = T.ground(x, z), d = Math.hypot(x, z); let c = T.water(x, z) > h ? [50, 90, 150] : [80 + (h - 110) * 3, 120 + (h - 110) * 2, 70];
      if (VL) { const vi = x - VL.grid.x0, vj = z - VL.grid.z0; if (vi >= 0 && vj >= 0 && vi < VL.grid.N && vj < VL.grid.N) { const v = VL.grid.mask[vj * VL.grid.N + vi]; if (v === 1 || v === 2 || v === 3) c = [150, 120, 85]; else if (v === 4) c = [200, 190, 160]; else if (v === 10) c = [150, 95, 60]; else if (v === 8) c = [200, 190, 90]; else if (v === 11) c = [120, 150, 90]; } }
      if (Math.abs(d - E.r) < 0.7) c = [40, 40, 40];
      put(i, j, c);
    }
    for (const p of E.places) for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const i = p.x + a + ER, j = p.z + b + ER; if (i >= 0 && j >= 0 && i < N && j < N) put(i, j, Math.max(Math.abs(a), Math.abs(b)) === 3 ? [20, 20, 20] : [230, 120, 40]); }
    for (let j = -30; j <= 30; j++) for (let i = -30; i <= 30; i++) if (Math.max(Math.abs(i), Math.abs(j)) <= 22) put(i + ER, j + ER, [110, 30, 30]);
    writePNG(`${out}/estate2d_${size}_${state}_${seed}.png`, N * s, N * s, im);
    if (!voxel) continue;
    const sink = new VoxelSink(T), bb = plan.bb, x0 = -ER, z0 = -ER;
    for (let cx = Math.floor(x0 / 16); cx <= Math.floor((x0 + N) / 16); cx++) for (let cz = Math.floor(z0 / 16); cz <= Math.floor((z0 + N) / 16); cz++) plan.emit(sink, cx * 16, bb.y0, cz * 16, cx * 16 + 15, bb.y1, cz * 16 + 15);
    topdown(sink, bb, x0, z0, N, T.ground(0, 0), `${out}/estate_${size}_${state}_${seed}.png`);
  }
  process.exit(0);
}
function topdown(sink, bb, x0, z0, N, yRef, file) {
  const s = 2, W = N * s, im = new Uint8ClampedArray(W * W * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = x0 + i, z = z0 + j; let y = Math.min(bb.y1, 230), id = 0;
    for (; y > bb.y0; y--) { id = sink.get(x, y, z); if (id && BLOCKS[id] && BLOCKS[id].shape !== 'none') break; }
    let yw = y; for (; yw > bb.y0; yw--) { const v = sink.get(x - 1, yw, z); if (v && BLOCKS[v] && BLOCKS[v].shape !== 'none') break; }
    const c = blockColour(id), sh = 0.55 + Math.max(0, Math.min(0.6, (y - yRef + 6) / 40)), rel = y > yw ? 1.15 : y < yw ? 0.78 : 1;
    for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) { const k = ((j * s + b) * W + i * s + a) * 4; im[k] = c[0] * sh * rel; im[k + 1] = c[1] * sh * rel; im[k + 2] = c[2] * sh * rel; im[k + 3] = 255; }
  }
  writePNG(file, W, W, im);
}
for (const seed of seeds) {
  const T = fakeTerrain({ base: 120, amp, seed, hill: { x: 0, z: 0, r: 70, h: 10 } });
  const site = { type: 'settlement', kind: 'settlement', x: 0, z: 0, y: T.ground(0, 0), id: 5000 + seed, size: cls, living: !process.argv.includes('--ruined') };
  const t0 = performance.now(), plan = PLANNERS.settlement(site, T, 1234), dt = performance.now() - t0, L = plan.layout;
  if (!L) { console.log(cls, seed, 'has no 2D plan (villages and hamlets grow on their own)'); continue; }
  const img = rasterLayout(L, 3);
  writePNG(`${out}/layout_${cls}_${seed}.png`, img.w, img.h, img.data);
  const types = {}; for (const p of L.plots) types[p.type] = (types[p.type] || 0) + 1;
  console.log(`${cls} ${seed}: ${L.name} (ruler ${L.ruler}), pop ${L.pop}, wealth ${L.wealth.toFixed(2)}, ${L.plots.length} buildings of ${Object.keys(types).length} kinds, ${L.wards.length} wards, ${L.lanes.length} lanes, walls ${L.walls.map(w => w.kind + ' ' + w.gates.length + ' gates').join(', ')}; plan ${dt.toFixed(0)} ms`);
  for (const h of L.hooks) console.log('   hook:', h.text);
  if (!voxel) continue;
  // top-down voxel map
  const sink = new VoxelSink(T), bb = plan.bb, x0 = L.grid.x0, z0 = L.grid.z0, N = L.grid.N;
  for (let cx = Math.floor(x0 / 16); cx <= Math.floor((x0 + N) / 16); cx++) for (let cz = Math.floor(z0 / 16); cz <= Math.floor((z0 + N) / 16); cz++) plan.emit(sink, cx * 16, bb.y0, cz * 16, cx * 16 + 15, bb.y1, cz * 16 + 15);
  const s = 2, W = N * s, im = new Uint8ClampedArray(W * W * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = x0 + i, z = z0 + j; let y = Math.min(bb.y1, 220), id = 0;
    for (; y > bb.y0; y--) { id = sink.get(x, y, z); if (id && BLOCKS[id] && BLOCKS[id].shape !== 'none') break; }
    const c = blockColour(id), sh = 0.55 + Math.max(0, Math.min(0.6, (y - L.y0 + 6) / 40)), w = sink.get(x, y + 1, z);
    // west-light: a block higher than its west neighbour is lit, lower is shaded (relief)
    let yw = y; for (; yw > bb.y0; yw--) { const v = sink.get(x - 1, yw, z); if (v && BLOCKS[v] && BLOCKS[v].shape !== 'none') break; }
    const rel = y > yw ? 1.15 : y < yw ? 0.78 : 1;
    for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) { const k = ((j * s + b) * W + i * s + a) * 4; im[k] = c[0] * sh * rel; im[k + 1] = c[1] * sh * rel; im[k + 2] = c[2] * sh * rel; im[k + 3] = 255; }
  }
  writePNG(`${out}/topdown_${cls}_${seed}.png`, W, W, im);
}
