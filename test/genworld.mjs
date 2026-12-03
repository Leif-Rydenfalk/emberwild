// A read-only world over the real WorldGen (sections made on first use), with the interface spawns.js reads
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { WorldGen } from '../src/worldgen.js';
import { sectionFrom } from '../src/chunkstore.js';
import { blockOf } from '../src/blocks.js';

export function genWorld(seed) {
  const gen = new WorldGen(seed), cols = new Map();
  const column = (cx, cz) => {
    const k = cx + ',' + cz; let c = cols.get(k);
    if (!c) {
      c = { secs: new Map() };
      for (let cy = 4; cy < 20; cy++) { const s = gen.generateSection(0, cx, cy, cz); if (s) c.secs.set(cy, sectionFrom(s)); }
      cols.set(k, c);
    }
    return c;
  };
  const get = (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); const s = column(x >> 4, z >> 4).secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : 0; };
  const top = (x, z, from = 319) => { for (let y = Math.floor(from); y >= 64; y--) { const b = get(x, y, z); if (b > 0 && blockOf(b).solid) return y; } return -1; };
  return { gen, dim: 0, column, get, top };
}
