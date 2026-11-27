// The underworld, slow sweeps (src/plan3d): see underworld.test.mjs. Determinism, section cuts == one build, the network reaches the surface and goes
// on down, every band has its own kinds (and the endless deep keeps changing), nothing floats, routes are
// walkable and bridge open caves, the food chain and the block ids.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../src/blocks.js';
import { Plan, Rand } from '../src/structgen/core.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { planSite, SITE_KINDS, maze } from '../src/plan3d/sites.js';
import { planRoute } from '../src/plan3d/routes.js';
import { bandOf, BANDS, endlessBand, ALL_KINDS } from '../src/plan3d/bands.js';
import { isOpen } from '../src/plan3d/kit.js';
import { WorldGen } from '../src/worldgen.js';
import * as U from '../src/plan3d/index.js';

const SEED = 1234;
// a world of solid stone with a spherical natural cave (the caves the planners must cope with)
function rockSink(cave) {
  const T = { ground: () => 4000, water: () => -1, biome: () => 'cave' };
  const s = new VoxelSink(T, { surface: B.stone });
  const base = s.base.bind(s);
  s.base = (x, y, z) => cave && (x - cave.x) ** 2 + (y - cave.y) ** 2 + (z - cave.z) ** 2 < cave.r * cave.r ? 0 : base(x, y, z);
  return s;
}
function ctxFor(kind, id, o = {}) {
  const depth = o.depth ?? 400, band = bandOf(depth, SEED), rx = o.rx ?? 26, rz = o.rz ?? 24, h = o.h ?? 18;
  return { kind, x: 0, y: 40, z: 0, rx, rz, h, below: o.below ?? 30, yMin: 40 - 40, band, fam: band.fam, twist: o.twist ?? band.twist ?? 'none', danger: 1, tier: 1, id, seed: SEED + id, rng: new Rand(id, 32641, SEED) };
}
function buildSite(kind, id, sink, o) {
  const c = ctxFor(kind, id, o), p = new Plan({ id, kind, type: kind, x: 0, z: 0, y: 40 }, sink.T);
  planSite(p, c);
  emitSections(p, sink);
  return { p, c };
}
function emitSections(p, sink) {
  const b = p.bb;
  for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++)
    for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) p.emit(sink, cx * 16, cy * 16, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15);
}
function digest(sink) {
  const keys = [...sink.m.keys()].sort((a, b) => a - b); let h = 2166136261;
  for (const k of keys) { h = Math.imul(h ^ (k % 1e9), 16777619); h = Math.imul(h ^ sink.m.get(k), 16777619); }
  return (h >>> 0).toString(16) + ':' + keys.length;
}
// floating blocks: authored non-air voxels that no chain of face-touching solids ties to the rock at the
// region boundary (fluids do not carry; plants and lanterns count as needing support)
function floating(sink, bb) {
  const X0 = bb.x0 - 2, Y0 = bb.y0 - 2, Z0 = bb.z0 - 2, W = bb.x1 - bb.x0 + 5, Hh = bb.y1 - bb.y0 + 5, D = bb.z1 - bb.z0 + 5;
  const N = W * Hh * D, solid = new Uint8Array(N), seen = new Uint8Array(N), q = new Int32Array(N);
  const idx = (x, y, z) => (x - X0) + (z - Z0) * W + (y - Y0) * W * D;
  for (let y = Y0; y < Y0 + Hh; y++) for (let z = Z0; z < Z0 + D; z++) for (let x = X0; x < X0 + W; x++) { const v = sink.get(x, y, z); solid[idx(x, y, z)] = v > 0 && !isOpen(v) ? 1 : (v > 0 && !BLOCKS[v]?.liquid && !/^(water|lava)/.test(BLOCKS[v]?.name || '') ? 1 : 0); }
  let qh = 0, qt = 0;
  for (let y = Y0; y < Y0 + Hh; y++) for (let z = Z0; z < Z0 + D; z++) for (let x = X0; x < X0 + W; x++) {
    if (x !== X0 && y !== Y0 && z !== Z0 && x !== X0 + W - 1 && y !== Y0 + Hh - 1 && z !== Z0 + D - 1) continue;
    const i = idx(x, y, z); if (solid[i] && !seen[i]) { seen[i] = 1; q[qt++] = i; }
  }
  const S = [1, -1, W, -W, W * D, -W * D];
  while (qh < qt) { const i = q[qh++]; for (const s of S) { const j = i + s; if (j >= 0 && j < N && solid[j] && !seen[j]) { seen[j] = 1; q[qt++] = j; } } }
  const bad = [];
  for (const [k, v] of sink.m) {
    if (!v) continue; const y = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096;
    if (x < X0 || y < Y0 || z < Z0 || x >= X0 + W || y >= Y0 + Hh || z >= Z0 + D) continue;
    const i = idx(x, y, z); if (solid[i] && !seen[i]) bad.push([x, y, z, BLOCKS[v]?.name]);
  }
  return bad;
}


// sweep (slow): every kind x 4 ids x 4 depths (shallow, deep, abyss, endless) with caves through them; nothing floats
test('sweep: no floating blocks over ids, bands and caves', () => {
  const bad = [];
  for (const depth of [100, 500, 1000, 2600]) for (let id = 31; id < 35; id++) for (const kind of SITE_KINDS()) {
    const cave = { x: (id * 7) % 30 - 15, y: 38 + (id % 5), z: (id * 11) % 30 - 15, r: 9 + (id % 4) * 2 };
    const sink = rockSink(cave);
    const { p } = buildSite(kind, id, sink, { depth, below: kind === 'chasm_bridge' ? 44 : kind === 'quarry' ? 32 : 18, rx: 22 + (id % 3) * 8, rz: 22 + (id % 4) * 6, h: 14 + (id % 3) * 6 });
    const f = floating(sink, p.bb);
    if (f.length) bad.push(kind + '@' + depth + '#' + id + ': ' + JSON.stringify(f.slice(0, 3)));
  }
  assert.equal(bad.length, 0, bad.slice(0, 12).join('\n'));
});

// the real generator: what the underworld adds to a real site (diff against the same world without it) stands on
// the rock; and a walker gets from a well-head on the surface down the stair shaft to the site's gate
import { TP } from '../src/terrain/params.js';
function worldOf(seed, on) {
  const g = new WorldGen(seed), S = new Map();
  const at = (x, y, z) => { const cx = x >> 4, cy = y >> 4, cz = z >> 4, k = cx + ',' + cy + ',' + cz; let s = S.get(k); if (s === undefined) { const was = TP.underworld; TP.underworld = on; s = g.generateSection(0, cx, cy, cz); TP.underworld = was; S.set(k, s); } if (!s) return 0; if (s.uniform !== undefined) return s.uniform; return s[(x & 15) + ((z & 15) << 4) + ((y & 15) << 8)]; };
  return { g, at };
}
test('real world: a generated site floats nothing; the surface reaches it down a stair shaft', () => {
  const on = worldOf(SEED, true), off = worldOf(SEED, false);
  // a top node with a surface link
  let e = null;
  for (let gx = -2; gx <= 2 && !e; gx++) for (let gz = -2; gz <= 2 && !e; gz++) { const t = U.topNode(on.g, gx, gz); if (t && t.kind !== 'junction') e = U.edgesOf(on.g, t).find(l => l.kind === 'surface'); }
  assert.ok(e, 'a site with a well-head');
  const n = e.a, sink = { m: new Map(), get: (x, y, z) => on.at(x, y, z) };
  const bb = { x0: n.x - n.rx - 3, x1: n.x + n.rx + 3, y0: n.y - Math.min(n.below, 20), y1: n.y + Math.min(n.h, 24), z0: n.z - n.rz - 3, z1: n.z + n.rz + 3 };
  for (let y = bb.y0; y <= bb.y1; y++) for (let z = bb.z0; z <= bb.z1; z++) for (let x = bb.x0; x <= bb.x1; x++) { const a = on.at(x, y, z); if (a && a !== off.at(x, y, z)) sink.m.set((x + 4096) * 16777216 + (z + 4096) * 2048 + (y + 1024), a); }
  const f = floating(sink, bb).filter(([x, y, z]) => x > bb.x0 + 1 && x < bb.x1 - 1 && y > bb.y0 + 1 && y < bb.y1 - 1 && z > bb.z0 + 1 && z < bb.z1 - 1);
  assert.ok(f.length <= 2, n.kind + ' floats in the real world: ' + JSON.stringify(f.slice(0, 6)));
  // walk: from the well-head down to the gate (stand: air at feet and head, something under the feet)
  const P = U.routePlanOf(on.g, e), sx = P.shaft.x, sz = P.shaft.z, top = [sx, e.top + 1, sz], goal = e.from;
  const pass = (x, y, z) => { const v = on.at(x, y, z), d = BLOCKS[v]; return v === 0 || d?.solid === false || /stairs|slab/.test(d?.name || ''); };
  const stand = (x, y, z) => pass(x, y, z) && pass(x, y + 1, z) && !pass(x, y - 1, z);
  const R = 70, key = (x, y, z) => x + ',' + y + ',' + z, seen = new Set([key(...top)]), q = [top];
  let found = false;
  while (q.length && !found && seen.size < 400000) {
    const [x, y, z] = q.shift();
    if (Math.abs(x - goal[0]) <= 2 && Math.abs(z - goal[2]) <= 2 && Math.abs(y - goal[1]) <= 2) { found = true; break; }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [1, 0, -1, -2, -3]) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (Math.abs(nx - sx) > R && Math.abs(nx - goal[0]) > R) continue;
      if (dy === 1 && !pass(x, y + 2, z)) continue;
      if (!stand(nx, ny, nz)) continue;
      const k = key(nx, ny, nz); if (seen.has(k)) continue; seen.add(k); q.push([nx, ny, nz]); break;
    }
  }
  assert.ok(found, `walked from the well-head (${top}) to the gate (${goal}) of the ${n.kind}, ${seen.size} cells`);
});
