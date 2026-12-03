// a village is never sunk in a ravine or cut into a cliff (Leif v0.53.59), and villages stay common
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldGen } from '../src/worldgen.js';

test('village sites: no ravines or cliffs round them, still many of them', () => {
  for (const seed of [42, 7]) {
    const g = new WorldGen(seed); let n = 0;
    for (let gx = -6; gx < 6; gx++) for (let gz = -6; gz < 6; gz++) {
      const s = g.st._site_spec('village', gx, gz); if (!s) continue; n++;
      assert.ok(Number.isFinite(g.st.siteRough(s.x, s.z, s.y)), `seed ${seed} village at ${s.x},${s.z}`);
    }
    assert.ok(n >= 18, `seed ${seed}: only ${n} villages in 144 cells`);
  }
});
