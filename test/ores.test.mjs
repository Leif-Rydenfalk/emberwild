// backlog R043: iron more common than copper, lapis and diamond (azurite, skycrystal) across a wide depth
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { WorldGen } from '../src/worldgen.js';
import { sectionFrom } from '../src/chunkstore.js';

test('iron outnumbers copper; lapis and diamond lie from near the surface down to the Deep', () => {
  const g = new WorldGen(42), n = { iron: 0, copper: 0 }, at = { azurite: new Set(), skycrystal: new Set() };
  for (let i = 0; i < 16; i++) {
    const cx = (i * 37) % 200 - 100, cz = (i * 91) % 200 - 100;
    for (let cy = -40; cy < 20; cy++) {
      const s = g.generateSection(0, cx, cy, cz); if (!s) continue;
      const sec = sectionFrom(s);
      for (let k = 0; k < 4096; k++) {
        const name = BLOCKS[sec.get(k)]?.name; if (!name?.endsWith('_ore')) continue;
        if (name.includes('iron')) n.iron++; else if (name.includes('copper')) n.copper++;
        for (const kind in at) if (name.includes(kind)) at[kind].add(cy < -16 ? 'far' : cy < 0 ? 'deep' : 'upper');
      }
    }
  }
  assert.ok(n.iron > 3 * n.copper, JSON.stringify(n));
  for (const kind in at) assert.deepEqual([...at[kind]].sort(), ['deep', 'far', 'upper'], kind);
});
