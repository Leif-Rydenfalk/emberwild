// Far forest bench (node): per far tile, how long tree placement takes, how many trees, and how well the far trees match
// the real ones (flora treesIn, the exact chunk placement): precision (far trees on a real tree), recall (real trees with
// a far tree), base height error. Usage: node tools/forestbench.mjs [seed] [--acc] [--cell 8|16] [--tiles N] [--lat]
// (--lat: biome lattice from terrain columns as before, else the tile's own texels; --warm: time a second pass)
import { WorldGen } from '../src/worldgen.js';
import { N, T, sampler, sampleTile } from '../src/lodworker.js';
import { forestBlock, tileGround, texelView, FOREST_STRIDE } from '../src/lod/forestgen.js';
import { TreeLib } from '../src/lod/treelib.js';
import { setupBlocks } from '../src/lod/farmesh.js';
const lib = new TreeLib();
const args = process.argv.slice(2), num = (k, d) => { const i = args.indexOf(k); return i >= 0 ? +args[i + 1] : d; };
setupBlocks([], null, !args.includes('--nolv'));   // LV: the tile-encoded, greedy-merged faces the desktop far pass uses
const seed = +(args.find(a => /^\d+$/.test(a)) ?? 7), acc = args.includes('--acc'), cell = num('--cell', 8), ntiles = num('--tiles', 4);
const gen = new WorldGen(seed), [sx, sz] = gen._spawnXZ(), S = cell * N, s = cell;
const offs = [[1, 0], [0, 1], [-1, 1], [1, 1], [2, 0], [0, 2], [-2, 1], [2, 2]].slice(0, ntiles);
let all = { ms: 0, n: 0, tp: 0, fp: 0, rn: 0, dy: [], same: 0, or: 0 };
for (const [i, j] of offs) {
  const x0 = Math.floor((sx + i * 1100) / S) * S, z0 = Math.floor((sz + j * 1100) / S) * S;
  const tile = sampleTile(sampler(gen, 0), x0, z0, S, true, null), g = tileGround(tile.data, T, x0, z0, s, true);
  const tv = !args.includes('--lat') && tile.fv ? texelView(tile.fv, T, x0, z0, s, true) : null;
  const t0 = performance.now(); let L = [];
  for (let bz = 0; bz < S; bz += 64) for (let bx = 0; bx < S; bx += 64) { const r = forestBlock(gen, x0 + bx, z0 + bz, 64, g, tv ? s : s * 2, lib, tv); if (r) L.push(r); }
  let ms = performance.now() - t0; const n = L.reduce((a, r) => a + r.length / FOREST_STRIDE, 0);
  if (args.includes('--warm')) { const t1 = performance.now(); for (let bz = 0; bz < S; bz += 64) for (let bx = 0; bx < S; bx += 64) forestBlock(gen, x0 + bx, z0 + bz, 64, g, tv ? s : s * 2, lib, tv); ms = performance.now() - t1; }
  all.ms += ms; all.n += n;
  const f = cell >= 16 ? 4 : 2, used = new Set(); for (const r of L) for (let k = 3; k < r.length; k += FOREST_STRIDE) used.add(r[k]);
  const ms0 = lib.ms; let q = 0; for (const id of used) q += lib.mesh(id, f)?.quads || 0;
  let line = `tile ${x0},${z0} S${S}: ${n} trees ${ms.toFixed(0)} ms (${(ms / Math.max(1, n) * 1000).toFixed(1)} ms/1000) | models ${used.size} (library ${lib.models.length}), new meshes ${(lib.ms - ms0).toFixed(0)} ms, ${q} quads at f${f}`;
  if (acc) {   // a 256 corner of the tile against treesIn
    const A = 256, real = gen.flora.treesIn(gen, x0, z0, x0 + A, z0 + A, true), at = new Map(real.map(t => [t.x + ',' + t.z, t]));
    let tp = 0, fp = 0;
    for (const r of L) for (let k = 0; k < r.length; k += FOREST_STRIDE) {
      if (r[k] >= x0 + A || r[k + 2] >= z0 + A) continue;
      const t = at.get(r[k] + ',' + r[k + 2]); if (t) { tp++; all.dy.push(Math.abs(r[k + 1] - t.y)); all.same += lib.models[r[k + 3]]?.cols.at(-1) === t.m.cols.at(-1) ? 1 : 0; all.or += r[k + 4] === t.m.rot + 4 * t.m.mir ? 1 : 0; } else fp++;
    }
    all.tp += tp; all.fp += fp; all.rn += real.length;
    line += ` | 256 corner: far ${tp + fp} real ${real.length} shared ${tp} precision ${(tp / Math.max(1, tp + fp)).toFixed(2)} recall ${(tp / Math.max(1, real.length)).toFixed(2)}`;
  }
  console.log(line);
}
console.log(`ALL: ${all.n} trees ${all.ms.toFixed(0)} ms = ${(all.ms / Math.max(1, all.n) * 1000).toFixed(1)} ms per 1000 trees`);
if (acc) { const d = all.dy.sort((a, b) => a - b); console.log(`precision ${(all.tp / (all.tp + all.fp)).toFixed(3)} recall ${(all.tp / all.rn).toFixed(3)} base |dy| mean ${(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2)} p95 ${d[Math.floor(d.length * 0.95)]?.toFixed(1)} max ${d[d.length - 1]?.toFixed(1)}; same model ${(all.same / all.tp).toFixed(3)} same orientation ${(all.or / all.tp).toFixed(3)}`); }
