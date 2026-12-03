// The descent (idea 9): in worlds since siteRules 4 a crypt stair rises inside a small church (walkable from outside
// through a door to the stair), the Deep's lamps change with depth, and the bell, words and barter tell the depth.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import { WorldGen } from '../src/worldgen.js';
import * as D from '../src/deep/index.js';
import { BANDS, bandOf, depthFind, tickDepth } from '../src/deep/depth.js';
import { SITE_RULES } from '../src/siterules.js';

const SEED = 7;
function world(g) {
  const m = new Map();
  return (x, y, z) => {
    const cx = Math.floor(x / 16), cy = Math.floor(y / 16), cz = Math.floor(z / 16), k = cx + ',' + cy + ',' + cz;
    let s = m.get(k);
    if (!s) { const r = g.generateSection(0, cx, cy, cz); s = r === null ? new Uint16Array(4096) : r.uniform !== undefined ? new Uint16Array(4096).fill(r.uniform) : r; m.set(k, s); }
    return s[(x - cx * 16) + ((z - cz * 16) << 4) + ((y - cy * 16) << 8)];
  };
}
const free = (id) => id === 0 || (BLOCKS[id]?.solid === false && !BLOCKS[id]?.liquid);
const at = (rules, f) => { SITE_RULES.v = rules; try { return f(new WorldGen(SEED)); } finally { SITE_RULES.v = 0; } };

test('a church stands over the stair in new worlds, with a way from outside to the stair; old worlds keep the ring', () => {
  at(3, (g) => assert.equal(D.entrancesAround(g, 0, 0, 3000)[0].church, false));
  at(4, (g) => {
    const es = D.entrancesAround(g, 0, 0, 3000).slice(0, 3); assert.ok(es.length);
    for (const e of es) {
      const get = world(g), F = e.yTop;
      assert.equal(e.church, true);
      assert.ok(!free(get(e.x + 3, F, e.z + 5)) && !free(get(e.x - 5, F + 2, e.z)), 'floor and wall');
      assert.ok(!free(get(e.x, F + 10, e.z + 3)), 'roof ridge');
      // flood the air at walking height from outside a door: it reaches the rail's gap and the stair hole
      for (const side of [1, -1]) {
        const seen = new Set(), q = [[0, side * 7]]; let reached = false;
        while (q.length) {
          const [x, z] = q.pop(), k = x + ',' + z;
          if (seen.has(k) || Math.abs(x) > 5 || Math.abs(z) > 7) continue; seen.add(k);
          if (!free(get(e.x + x, F + 1, e.z + z)) || !free(get(e.x + x, F + 2, e.z + z))) continue;
          if (Math.max(Math.abs(x), Math.abs(z)) <= e.a) { reached = true; break; }
          q.push([x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]);
        }
        assert.ok(reached, `door ${side} leads to the stair (${e.x},${F},${e.z})`);
      }
    }
  });
});

test('the lamps of the Deep tell the depth in new worlds only', () => {
  const count = (g, y0) => {
    const n = {};
    for (let cx = 0; cx < 12; cx++) for (let cz = 0; cz < 12; cz++) for (let k = 0; k < 3; k++) {
      const s = D.deepSection(g, cx, Math.floor(y0 / 16) - k, cz);
      for (const id of s) if (id === B.lantern || id === B.cursed_lantern || id === B.blood_lantern) n[BLOCKS[id].name] = (n[BLOCKS[id].name] || 0) + 1;
    }
    return n;
  };
  at(4, (g) => {
    const a = count(g, -1300), c = count(g, -3600);
    assert.ok(a.lantern > 0 && !a.cursed_lantern, JSON.stringify(a));
    assert.ok(c.blood_lantern > 0 && !c.cursed_lantern && !c.lantern, JSON.stringify(c));
  });
  at(3, (g) => { const a = count(g, -1300); assert.ok(a.cursed_lantern > 0 && !a.lantern, JSON.stringify(a)); });
});

test('bell, words once per band, and richer barter further down; nothing above the floor', () => {
  assert.equal(bandOf(70), -1); assert.equal(bandOf(-1500), 0); assert.equal(bandOf(-2500), 1); assert.equal(bandOf(-4000), 2);
  assert.equal(depthFind(70, () => 0), null);
  for (const b of BANDS) for (const n of [...b.finds, b.lamp]) assert.notEqual(B[n], undefined, n);
  const said = [], rung = [], g = { player: { pos: { x: 0, y: 70, z: 0 } }, world: { dim: 0 }, ui: { toast: (t) => said.push(t) }, audio: { note: (i, p) => rung.push(p) } };
  for (const y of [70, -1500, -1500, -2500, -1500, -2500, -4000, 70]) { g.player.pos.y = y; tickDepth(g, () => 1); }
  assert.equal(said.length, 3); assert.deepEqual(rung, [18, 10, 3]);
});
