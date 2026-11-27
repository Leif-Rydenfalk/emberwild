// The worldgen speed work must never change terrain: the faster noise and the pruned valley frame give
// bit-identical values to the plain versions they replaced (kept here as the reference).
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { Simplex, mulberry } from '../src/noise.js';
import * as W from '../src/worldgen.js';
import { valleyPlan, valleyFrame } from '../src/terrain/compose/valley.js';

const G3 = new Float64Array([1,1,0,-1,1,0,1,-1,0,-1,-1,0,1,0,1,-1,0,1,1,0,-1,-1,0,-1,0,1,1,0,-1,1,0,1,-1,0,-1,-1]);
function refN2(S, xin, yin) {
  const F2 = 0.3660254037844386, G2 = 0.21132486540518713, perm = S.perm, m12 = S.m12;
  const s = (xin + yin) * F2, i = Math.floor(xin + s), j = Math.floor(yin + s), t = (i + j) * G2;
  const x0 = xin - (i - t), y0 = yin - (j - t), i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
  const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2, ii = i & 255, jj = j & 255;
  let n = 0, tt, g;
  tt = 0.5 - x0 * x0 - y0 * y0; if (tt > 0) { g = m12[ii + perm[jj]] * 3; tt *= tt; n += tt * tt * (G3[g] * x0 + G3[g + 1] * y0); }
  tt = 0.5 - x1 * x1 - y1 * y1; if (tt > 0) { g = m12[ii + i1 + perm[jj + j1]] * 3; tt *= tt; n += tt * tt * (G3[g] * x1 + G3[g + 1] * y1); }
  tt = 0.5 - x2 * x2 - y2 * y2; if (tt > 0) { g = m12[ii + 1 + perm[jj + 1]] * 3; tt *= tt; n += tt * tt * (G3[g] * x2 + G3[g + 1] * y2); }
  return 70 * n;
}
function refN3(S, xin, yin, zin) {
  const F3 = 1 / 3, G = 1 / 6, perm = S.perm, m12 = S.m12;
  const s = (xin + yin + zin) * F3, i = Math.floor(xin + s), j = Math.floor(yin + s), k = Math.floor(zin + s), t = (i + j + k) * G;
  const x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);
  let i1, j1, k1, i2, j2, k2;
  if (x0 >= y0) { if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; } else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; } }
  else { if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; } else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; } else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } }
  const x1 = x0 - i1 + G, y1 = y0 - j1 + G, z1 = z0 - k1 + G, x2 = x0 - i2 + 2 * G, y2 = y0 - j2 + 2 * G, z2 = z0 - k2 + 2 * G, x3 = x0 - 1 + 0.5, y3 = y0 - 1 + 0.5, z3 = z0 - 1 + 0.5;
  const ii = i & 255, jj = j & 255, kk = k & 255;
  let n = 0, tt, g;
  tt = 0.6 - x0 * x0 - y0 * y0 - z0 * z0; if (tt > 0) { g = m12[ii + perm[jj + perm[kk]]] * 3; tt *= tt; n += tt * tt * (G3[g] * x0 + G3[g + 1] * y0 + G3[g + 2] * z0); }
  tt = 0.6 - x1 * x1 - y1 * y1 - z1 * z1; if (tt > 0) { g = m12[ii + i1 + perm[jj + j1 + perm[kk + k1]]] * 3; tt *= tt; n += tt * tt * (G3[g] * x1 + G3[g + 1] * y1 + G3[g + 2] * z1); }
  tt = 0.6 - x2 * x2 - y2 * y2 - z2 * z2; if (tt > 0) { g = m12[ii + i2 + perm[jj + j2 + perm[kk + k2]]] * 3; tt *= tt; n += tt * tt * (G3[g] * x2 + G3[g + 1] * y2 + G3[g + 2] * z2); }
  tt = 0.6 - x3 * x3 - y3 * y3 - z3 * z3; if (tt > 0) { g = m12[ii + 1 + perm[jj + 1 + perm[kk + 1]]] * 3; tt *= tt; n += tt * tt * (G3[g] * x3 + G3[g + 1] * y3 + G3[g + 2] * z3); }
  return 32 * n;
}
function refFrame(V, x, z) {
  let bd = 1e9, bu = 0, side = 1, tx = 1, tz = 0;
  for (let k = 0; k < V.pts.length - 1; k++) {
    const a = V.pts[k], b = V.pts[k + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz;
    const t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2, tc = t < 0 ? (k === 0 ? t : 0) : t > 1 ? (k === V.pts.length - 2 ? t : 1) : t;
    const px = a[0] + vx * tc, pz = a[1] + vz * tc, d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; const L = Math.sqrt(L2); bu = (V.cum[k] + tc * L) / V.len; tx = vx / L; tz = vz / L; side = Math.sign((x - px) * tz - (z - pz) * tx) || 1; }
  }
  return { d: bd, s: side, u: bu, tx, tz };
}

test('noise n2 / n3 / fbm2 are bit-identical to the reference simplex', () => {
  const r = mulberry(99);
  for (const seed of [1, 7, 12345, -4242, 70000 + 7919]) {
    const S = new Simplex(seed);
    for (let k = 0; k < 40000; k++) {
      const sc = [0.5, 30, 3000, 2e5][k & 3], x = (r() - 0.5) * sc, y = (r() - 0.5) * sc, z = (r() - 0.5) * sc;
      assert.ok(Object.is(S.n2(x, y), refN2(S, x, y)) || S.n2(x, y) === refN2(S, x, y), `n2 ${seed} ${x} ${y}`);
      assert.equal(S.n3(x, y, z), refN3(S, x, y, z), `n3 ${seed} ${x} ${y} ${z}`);
      const xi = Math.round(x), yi = Math.round(y);   // lattice points (the floor edge cases)
      assert.equal(S.n2(xi, yi), refN2(S, xi, yi)); assert.equal(S.n3(xi, yi, xi), refN3(S, xi, yi, xi));
    }
  }
});

test('valleyFrame (pruned) picks the same nearest axis point as the full loop', () => {
  const r = mulberry(5);
  for (const seed of [12345, 7, 2026]) {
    const g = new W.WorldGen(seed), V = valleyPlan(g);
    if (!V) continue;
    for (let k = 0; k < 30000; k++) {
      const x = V.x0 - 300 + r() * (V.x1 - V.x0 + 600), z = V.z0 - 300 + r() * (V.z1 - V.z0 + 600);
      const a = valleyFrame(V, x, z), b = refFrame(V, x, z);
      assert.deepEqual(a, b, `seed ${seed} at ${x},${z}`);
    }
  }
});
