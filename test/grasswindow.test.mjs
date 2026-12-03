// Rendering round 17: the grass rings and plants submit only the view's rectangle of their square (src/grassfield.js
// viewWindow). Checked against brute force on a SAMPLE of lattice cells (every cell when the square is <= 48 cells a
// side, else every side/48-th cell in each axis; three fields of view and aspects): every sampled cell whose root (any
// height within the ring's band, plus the blade's reach) can be on screen lies in the window; and the rectangle is much smaller than the square when the
// camera looks along the ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const THREE = await import('../vendor/three.module.js');
const { viewWindow, TIERS, GRASS_BANDS } = await import('../src/grassfield.js');

function cam(x, y, z, yaw, pitch, fov = 70, asp = 720 / 389) {
  const c = new THREE.PerspectiveCamera(fov, asp, 0.05, 4000);
  c.position.set(x, y, z); c.rotation.order = 'YXZ'; c.rotation.set(pitch, yaw, 0);
  c.updateMatrixWorld(true); c.updateProjectionMatrix();
  return c;
}
const _v = new THREE.Vector3();
const onScreen = (c, x, y, z) => { const v = _v.set(x, y, z).project(c); return v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1; };

test('viewWindow: conservative (every cell with an on-screen root is inside) and small looking along the ground', () => {
  let rnd = 12345; const R = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const W = new Array(GRASS_BANDS * 4).fill(0); let fracFlat = 0, nFlat = 0, tot = 0, sub = 0;
  for (let t = 0; t < 24; t++) {
    const flat = t < 12;
    const [fov, asp] = [[70, 720 / 389], [50, 1], [100, 0.6]][t % 3];   // the game's fov, a narrow square view, a wide portrait one
    const c = cam(R() * 2000 - 1000, 60 + R() * 40, R() * 2000 - 1000, R() * Math.PI * 2, flat ? (R() - 0.5) * 0.4 : (R() - 0.5) * 3.1, fov, asp);
    for (const [s, rad, , plant] of TIERS.full.rings.concat([[1, 24, 1, true]])) {
      const half = Math.ceil(rad / s), side = half * 2, margin = 3 + s, ey = c.position.y;
      // as drawn: the rings within their height slab (ground within 48 of the eye, blades up to 3 above), the plants without
      const cells = plant ? viewWindow(c, s, side, half, 3, W, GRASS_BANDS) : viewWindow(c, s, side, half, margin, W, GRASS_BANDS, ey - 50, ey + 53);
      let sum = 0;
      for (let b = 0; b < GRASS_BANDS; b++) { const [c0, r0, w, h] = W.slice(b * 4, b * 4 + 4); sum += w * h; if (w * h) assert.ok(c0 >= 0 && r0 >= 0 && c0 + w <= side && r0 + h <= side); }
      assert.equal(sum, cells);
      const inside = (i, j) => { for (let b = 0; b < GRASS_BANDS; b++) { const [c0, r0, w, h] = W.slice(b * 4, b * 4 + 4); if (i >= c0 && i < c0 + w && j >= r0 && j < r0 + h) return true; } return false; };
      const ox = Math.floor(c.position.x / s) - half, oz = Math.floor(c.position.z / s) - half;
      // brute force on a coarser sample of cells (every cell for the coarse rings)
      const st = Math.max(1, Math.floor(side / 48));
      for (let j = 0; j < side; j += st) for (let i = 0; i < side; i += st) {
        const x = (ox + i + 0.5) * s, z = (oz + j + 0.5) * s;
        let vis = false;
        for (let dy = plant ? -60 : -48; dy <= (plant ? 60 : 51) && !vis; dy += 3) for (const [ax, az] of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) if (onScreen(c, x + ax, c.position.y + dy, z + az)) { vis = true; break; }
        if (vis) assert.ok(inside(i, j), `cell ${i},${j} on screen but outside [${W}] (ring ${s}, test ${t})`);
      }
      if (flat) { tot += side * side; sub += cells; if (s === 1 / 4 && t % 3 === 0) { fracFlat += cells / (side * side); nFlat++; } }
    }
  }
  const mean = fracFlat / nFlat;
  assert.ok(mean < 0.75, `looking along the ground the window is ${(mean * 100).toFixed(0)} % of the square`);
  console.log(`# level views: outer ring ${(mean * 100).toFixed(1)} %, all rings + plants ${(sub / tot * 100).toFixed(1)} % of the instances submitted`);
});

test('viewWindow: looking straight down submits the whole near square; no camera means the whole square', () => {
  const W = [0, 0, 0, 0];
  viewWindow(cam(10, 70, 10, 0, -Math.PI / 2 + 0.001), 1 / 16, 192, 96, 3.0625, W);
  assert.deepEqual(W, [0, 0, 192, 192]);
  viewWindow(null, 1, 48, 24, 3, W); assert.deepEqual(W, [0, 0, 48, 48]);
  // a slab the frustum never reaches (looking up, the ground far below): nothing
  const W8 = new Array(GRASS_BANDS * 4).fill(0);
  assert.equal(viewWindow(cam(10, 70, 10, 0, 1.4), 1 / 4, 256, 128, 3.25, W8, GRASS_BANDS, -100, -60), 0);
});
