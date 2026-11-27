// Underworld proofs (plan3d): depth-slice maps and cutaway renders of real generated sites.
//   node bench/underworld.mjs maps [seed] [outdir]            plan maps: one top-down map per layer + a vertical slice
//   node bench/underworld.mjs cutaway <kind|all> [seed] [outdir]   iso cutaways of generated sites (real worldgen sections)
//   node bench/underworld.mjs voxel <kind> [seed] [outdir]    true voxel slices (top-down, at the floor) of one site
// Heavy: run capped (host-room demo uw --cpu 200% --mem 2G -- node bench/underworld.mjs ...).
import fs from 'node:fs';
import '../src/gameplay_blocks.js';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import { WorldGen } from '../src/worldgen.js';
import * as U from '../src/plan3d/index.js';
import { writePNG } from './png.mjs';
import { render } from './structgen-iso.mjs';

const [mode = 'maps', a1, a2, a3] = process.argv.slice(2);
const seed = +(mode === 'maps' ? a1 : a2) || 1234, out = (mode === 'maps' ? a2 : a3) || 'bench/out-underworld';
fs.mkdirSync(out, { recursive: true });
const g = new WorldGen(seed);
const KCOL = {
  junction: [90, 90, 90], survivor_village: [240, 200, 90], hold_town: [255, 170, 40], lake_dock: [80, 160, 240], lava_forge: [255, 100, 30],
  mine_works: [160, 120, 80], quarry: [190, 170, 140], catacomb: [220, 220, 200], labyrinth: [150, 150, 220], lost_city: [230, 210, 120],
  pillared_hall: [200, 190, 170], chasm_bridge: [120, 60, 40], hunger_temple: [200, 30, 30], prison: [130, 130, 150], dark_fortress: [110, 20, 90],
  lich_tomb: [160, 220, 160], hush_deep: [170, 220, 220], monster_nest: [150, 110, 40], brood_nest: [190, 150, 50], ember_roots: [230, 60, 20],
};
const RCOL = { tunnel: [120, 110, 100], road: [250, 230, 160], rail: [180, 140, 90], flooded: [60, 120, 220], carved: [140, 140, 150], shaft: [250, 250, 250], stairway: [220, 220, 255], entrance: [80, 255, 80] };
const BAND_BG = { shallow: [38, 44, 34], deep: [34, 30, 40], abyss: [40, 22, 22], endless: [22, 26, 44] };
function img(w, h, bg) { const a = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { a[i * 4] = bg[0]; a[i * 4 + 1] = bg[1]; a[i * 4 + 2] = bg[2]; a[i * 4 + 3] = 255; } return a; }
const dot = (a, w, h, x, y, c, r = 0) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const px = Math.round(x) + i, py = Math.round(y) + j; if (px < 0 || py < 0 || px >= w || py >= h) continue; const k = (py * w + px) * 4; a[k] = c[0]; a[k + 1] = c[1]; a[k + 2] = c[2]; } };
const rect = (a, w, h, x0, y0, x1, y1, c, fill) => { for (let y = Math.round(y0); y <= Math.round(y1); y++) for (let x = Math.round(x0); x <= Math.round(x1); x++) if (fill || y === Math.round(y0) || y === Math.round(y1) || x === Math.round(x0) || x === Math.round(x1)) dot(a, w, h, x, y, c); };

if (mode === 'maps') {
  // top-down per layer: 6 x 6 cells (1536 blocks), 1 px = 3 blocks; sites as boxes, routes as their real raster
  const N = 3, S = 3, W = Math.round(2 * N * U.CX / S), t0 = performance.now(), stats = [];
  for (const gy of [0, -1, -3, -7, -14, -24]) {
    const net = U.networkIn(g, -N, N - 1, gy, gy, -N, N - 1), bandKey = net.nodes[0]?.band.key || 'deep';
    const a = img(W, W, BAND_BG[bandKey] || BAND_BG.deep), X = x => (x + N * U.CX) / S, Z = z => (z + N * U.CX) / S;
    for (let k = 0; k <= 2 * N; k++) for (let p = 0; p < W; p++) { dot(a, W, W, k * U.CX / S, p, [60, 60, 70]); dot(a, W, W, p, k * U.CX / S, [60, 60, 70]); }
    for (const e of net.links) {
      if (e.kind === 'down' && e.b && e.b.gy < gy - 0) { /* drawn as a marker */ }
      const p = U.routePlanOf(g, e), col = RCOL[e.style] || [200, 200, 200];
      for (const [x, , z] of p.points || []) dot(a, W, W, X(x), Z(z), col);
      if (p.shaft) dot(a, W, W, X(p.shaft.x), Z(p.shaft.z), e.style === 'entrance' ? RCOL.entrance : RCOL.shaft, 2);
    }
    for (const n of net.nodes) { const c = KCOL[n.kind] || [255, 0, 255]; rect(a, W, W, X(n.x - n.rx), Z(n.z - n.rz), X(n.x + n.rx), Z(n.z + n.rz), c, n.kind !== 'junction'); }
    const f = `${out}/layer_${gy < 0 ? 'm' + -gy : gy}.png`; writePNG(f, W, W, a);
    const kinds = {}; for (const n of net.nodes) kinds[n.kind] = (kinds[n.kind] || 0) + 1;
    stats.push({ layer: gy, y: gy * U.CY, band: bandKey, depth: Math.round(net.nodes.reduce((s, n) => s + n.depth, 0) / Math.max(1, net.nodes.length)), nodes: net.nodes.length, links: net.links.length, kinds, file: f });
  }
  // vertical slice x-y through a row of cells (z cell 0), 1 px = 2 blocks wide, 4 blocks deep, to 3000 below
  const VW = Math.round(2 * N * U.CX / 2), VH = 820, a = img(VW, VH, [20, 20, 24]), y0 = 200;
  for (let py = 0; py < VH; py++) { const y = y0 - py * 4, d = 130 - y, b = U.bandOf(Math.max(0, d), seed); for (let px = 0; px < VW; px++) { const k = (py * VW + px) * 4, c = BAND_BG[b.key] || BAND_BG.deep, f = b.key === 'endless' ? 0.8 + (b.k % 2) * 0.35 : 1; a[k] = c[0] * f; a[k + 1] = c[1] * f; a[k + 2] = c[2] * f; } }
  for (let px = 0; px < VW; px++) { const x = px * 2 - N * U.CX, h = g.col(x, 128).h; for (let py = 0; py < VH; py++) if (y0 - py * 4 > h) { const k = (py * VW + px) * 4; a[k] = 90; a[k + 1] = 130; a[k + 2] = 190; } }
  const VX = x => (x + N * U.CX) / 2, VY = y => (y0 - y) / 4;
  const net = U.networkIn(g, -N, N - 1, -26, 1, 0, 0);
  for (const e of net.links) { const p = U.routePlanOf(g, e), col = RCOL[e.style] || [200, 200, 200]; for (const [x, y] of p.points || []) dot(a, VW, VH, VX(x), VY(y), col); if (p.shaft) for (let y = p.shaft.yLow; y <= p.shaft.yHigh; y += 2) dot(a, VW, VH, VX(p.shaft.x), VY(y), RCOL.shaft); }
  for (const n of net.nodes) rect(a, VW, VH, VX(n.x - n.rx), VY(n.y + n.h), VX(n.x + n.rx), VY(n.y - n.below), KCOL[n.kind] || [255, 0, 255], n.kind !== 'junction');
  writePNG(`${out}/vertical.png`, VW, VH, a);
  console.log(JSON.stringify({ seed, ms: Math.round(performance.now() - t0), layers: stats }, null, 1));
}

// voxel access through the real generator (sections cached)
const SEC = new Map();
function at(x, y, z) {
  const cx = x >> 4, cy = y >> 4, cz = z >> 4, k = cx + ',' + cy + ',' + cz;
  let s = SEC.get(k); if (s === undefined) { s = g.generateSection(0, cx, cy, cz); SEC.set(k, s); }
  if (!s) return 0; if (s.uniform !== undefined) return s.uniform;
  return s[(x & 15) + ((z & 15) << 4) + ((y & 15) << 8)];
}
function findSite(kind, skip = 0) {
  for (let r = 0; r < 8; r++) for (let gx = -r; gx <= r; gx++) for (let gz = -r; gz <= r; gz++) {
    if (Math.max(Math.abs(gx), Math.abs(gz)) !== r) continue;
    for (let gy = 0; gy >= -16; gy--) { const n = U.nodeAt(g, gx, gy, gz); if (n && n.kind === kind && skip-- <= 0) return n; }
  }
  return null;
}
const NATURAL = new Set(['stone', 'duskstone', 'gloomrock', 'umbral_stone', 'abyssal_basalt', 'primeval_stone', 'dirt', 'gravel', 'hollow_duskstone'].map(n => B[n]).filter(v => v !== undefined));
if (mode === 'cutaway') {
  const kinds = a1 === 'all' || !a1 ? Object.keys(KCOL).filter(k => k !== 'junction') : [a1];
  const res = [];
  for (const kind of kinds) {
    const n = findSite(kind); if (!n) { res.push({ kind, found: false }); continue; }
    const t0 = performance.now();
    const bb = { x0: n.x - n.rx - 4, x1: n.x + n.rx + 4, z0: n.z - n.rz - 4, z1: n.z + n.rz + 4, y0: n.y - Math.min(n.below, 24) - 2, y1: n.y + n.h + 1 };
    const top = n.y + Math.min(+(process.env.CUT || 8), n.h - 2);   // the vault and the rock over the halls are lifted off
    // cut away the near (+x +z) quarter and the vault; natural rock kept only behind the cut as a frame
    const get = (x, y, z) => { if (y > top) return 0; const near = x > n.x && z > n.z; if (near) return 0; return at(x, y, z); };
    const f = `${out}/cutaway_${kind}.png`;
    render(get, bb, f, { S: Math.max(2, Math.min(5, Math.round(360 / (n.rx + n.rz + n.h)))) });
    res.push({ kind, x: n.x, y: n.y, z: n.z, depth: n.depth, band: n.band.key, rx: n.rx, rz: n.rz, h: n.h, ms: Math.round(performance.now() - t0), file: f });
    SEC.clear();
  }
  console.log(JSON.stringify(res, null, 1));
}
if (mode === 'voxel') {
  const n = findSite(a1 || 'hold_town'); if (!n) { console.log('no', a1); process.exit(0); }
  const res = [];
  for (const dy of [0, 1, 4]) {
    const y = n.y + dy, w = 2 * n.rx + 13, h = 2 * n.rz + 13, a = img(w, h, [0, 0, 0]);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = n.x - n.rx - 6 + i, z = n.z - n.rz - 6 + j, v = at(x, y, z), below = at(x, y - 1, z), d = BLOCKS[v];
      const c = v === 0 ? (below === 0 ? [20, 20, 30] : [70, 64, 60]) : NATURAL.has(v) ? [40, 38, 36] : d?.light ? [255, 220, 120] : v === B.water ? [60, 120, 230] : v === B.lava ? [255, 90, 20] : [150 + (v * 37) % 100, 120 + (v * 53) % 100, 110 + (v * 71) % 100];
      dot(a, w, h, i, j, c);
    }
    const f = `${out}/voxel_${n.kind}_y${dy}.png`; writePNG(f, w, h, a); res.push(f);
  }
  console.log(JSON.stringify({ kind: n.kind, at: [n.x, n.y, n.z], files: res }));
}
