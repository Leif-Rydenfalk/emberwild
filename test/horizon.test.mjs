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
