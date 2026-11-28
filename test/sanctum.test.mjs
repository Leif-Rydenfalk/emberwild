// The Keeper sanctum (stronghold): on several seeds the portal room is intact (12 frames over lava), dry, and
// the whole complex lies below the lowest ground of its footprint; the wings carry real furnishings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldGen, CW, WORLD_H } from '../src/worldgen.js';
import { BY_NAME as B } from '../src/blocks.js';

test('every sampled sanctum has an intact dry portal room and a furnished complex', () => {
  for (const seed of [1, 7, 42, 2024]) {
    const g = new WorldGen(seed), list = g.st.sanctums().slice(0, 3);
    for (const s of list) {
      const cols = new Map(), get = (x, y, z) => { const cx = Math.floor(x / CW), cz = Math.floor(z / CW), k = cx * 65536 + cz; let d = cols.get(k); if (!d) { d = g.genOverworld(cx, cz).slice(); cols.set(k, d); } return d[(x - cx * CW) + ((z - cz * CW) << 4) + (y << 8)]; };
      let frames = 0, water = 0, lava = 0;
      for (let x = s.x - 7; x <= s.x + 7; x++) for (let z = s.z - 7; z <= s.z + 7; z++) {
        const v = get(x, s.y, z); if (v === B.rift_frame || v === B.rift_frame_eyed) frames++; if (v === B.lava) lava++;
        for (let y = s.y; y < s.y + 11; y++) if (get(x, y, z) === B.water) water++;
      }
      assert.equal(frames, 12, `seed ${seed} sanctum ${s.id}: twelve frames`);
      assert.equal(lava, 9, 'lava pit under the portal');
      assert.equal(water, 0, 'the portal hall is dry');
      let mn = 1e9; for (let a = -40; a <= 40; a += 10) for (let b = -40; b <= 40; b += 10) mn = Math.min(mn, g.col(s.x + a, s.z + b).h);
      assert.ok(s.y + 12 < mn, `below the lowest ground (${s.y} vs ${mn})`);
      let shelves = 0, chests = 0;
      for (let x = s.x - 32; x <= s.x + 32; x++) for (let z = s.z - 32; z <= s.z + 32; z++) for (let y = s.y; y < s.y + 8; y++) { const v = get(x, y, z); if (v === B.bookshelf) shelves++; if (v === B.chest) chests++; }
      assert.ok(shelves > 40 && chests > 6, `furnished: ${shelves} shelves, ${chests} chests`);
    }
  }
});
