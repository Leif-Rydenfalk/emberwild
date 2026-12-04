// Horizon occlusion (src/lod/horizon.js): boxes behind a ridge are hidden, boxes above it or near the eye never are, and the
// verdict holds for every eye within R_EYE of the one the table was made for (brute-force sight lines over the true ground).
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHorizon, boxHidden, cellHeights, R_EYE } from '../src/lod/horizon.js';

// ground: 100 everywhere, a ridge 40 high (with noise) in the ring 80..120 blocks from the origin except a gap toward +x
const ground = (x, z) => {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  const ridge = r > 80 && r < 120 && Math.abs(a) > 0.4 ? 40 + 6 * Math.sin(x * 0.3) * Math.cos(z * 0.21) : 0;
  return 100 + ridge + 2 * Math.sin(x * 0.05 + z * 0.07);
};
const eye = [0, 104, 0];
const H = computeHorizon(cellHeights(ground), ...eye);

test('a box behind the ridge and lower than it is hidden; one above it, or in the gap, or near the eye is not', () => {
  assert.ok(boxHidden(H, ...eye, -300, -20, -260, 20, 120), 'behind the ridge toward -x');
  assert.ok(!boxHidden(H, ...eye, -300, -20, -260, 20, 260), 'a castle towering over it');
  assert.ok(!boxHidden(H, ...eye, 260, -10, 300, 10, 120), 'in the gap toward +x');
  assert.ok(!boxHidden(H, ...eye, -40, -10, -20, 10, 90), 'near the eye: never');
});

test('conservative for every eye within R_EYE: no visible point of a box marked hidden', () => {
  let rnd = 7; const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  let hiddenN = 0;
  for (let t = 0; t < 120; t++) {
    const a = R() * Math.PI * 2, d = 130 + R() * 500, cx = Math.cos(a) * d, cz = Math.sin(a) * d, s = 8 + R() * 56, top = 95 + R() * 60;
    if (!boxHidden(H, ...eye, cx, cz, cx + s, cz + s, top)) continue;
    hiddenN++;
    for (let e = 0; e < 8; e++) {
      const ex = eye[0] + (R() - 0.5) * R_EYE, ey = eye[1] + (R() - 0.5) * R_EYE, ez = eye[2] + (R() - 0.5) * R_EYE;
      if (Math.hypot(ex - eye[0], ey - eye[1], ez - eye[2]) > R_EYE) continue;
      for (const [px, pz] of [[cx, cz], [cx + s, cz], [cx, cz + s], [cx + s, cz + s], [cx + s / 2, cz + s / 2]]) {
        // march the sight line from the eye to the box's top corner: it must meet the ground somewhere
        let blocked = false;
        for (let i = 1; i < 400 && !blocked; i++) { const f = i / 400, x = ex + (px - ex) * f, z = ez + (pz - ez) * f, y = ey + (top - ey) * f; if (y < ground(x, z)) blocked = true; }
        assert.ok(blocked, `visible point of a hidden box at ${px.toFixed(0)},${pz.toFixed(0)} top ${top.toFixed(0)} from ${ex.toFixed(1)},${ey.toFixed(1)},${ez.toFixed(1)}`);
      }
    }
  }
  assert.ok(hiddenN > 10, 'the test exercised hidden boxes: ' + hiddenN);
});

test('boxHidden O(1) binary search matches linear DIST scan 1:1 across 2000 random boxes', async () => {
  const { AZ, DIST, K } = await import('../src/lod/horizon.js');
  const refHidden = (H, ex, ey, ez, x0, z0, x1, z1, ytop, R = R_EYE) => {
    const nx = Math.max(x0 - ex, 0, ex - x1), nz = Math.max(z0 - ez, 0, ez - z1), dmin = Math.hypot(nx, nz);
    if (dmin < 24 + R) return false;
    const reach = dmin - R;
    let k = -1; for (let i = K - 1; i >= 0; i--) if (DIST[i] + R <= reach) { k = i; break; }
    if (k < 0) return false;
    const tanBox = (ytop - ey + R) / Math.max(dmin - R, 1);
    const angs = [Math.atan2(z0 - ez, x0 - ex), Math.atan2(z0 - ez, x1 - ex), Math.atan2(z1 - ez, x0 - ex), Math.atan2(z1 - ez, x1 - ex)];
    let lo = angs[0], hi = angs[0];
    for (const g of angs) { let v = g; while (v - angs[0] > Math.PI) v -= Math.PI * 2; while (angs[0] - v > Math.PI) v += Math.PI * 2; if (v < lo) lo = v; if (v > hi) hi = v; }
    const b0 = Math.floor(lo / (Math.PI * 2) * AZ), b1 = Math.floor(hi / (Math.PI * 2) * AZ);
    for (let b = b0; b <= b1; b++) { const bi = ((b % AZ) + AZ) % AZ; if (!(tanBox < H[bi * K + k])) return false; }
    return true;
  };
  let rnd = 42, hid = 0;
  const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) {
    const a = R() * Math.PI * 2, d = 10 + R() * 2600, cx = Math.cos(a) * d, cz = Math.sin(a) * d, s = 4 + R() * 120, top = 80 + R() * 120;
    const got = boxHidden(H, ...eye, cx, cz, cx + s, cz + s, top);
    const exp = refHidden(H, ...eye, cx, cz, cx + s, cz + s, top);
    assert.equal(got, exp, `box ${i} mismatch at d=${d.toFixed(1)}`);
    if (got) hid++;
  }
  assert.ok(hid > 50, 'parity checked hidden boxes: ' + hid);
});
