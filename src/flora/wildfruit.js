// Wild fruit in the land (Leif 2026-12-03: "grapes should have their own plant"): tall grass gives no fruit, so vines,
// berry bushes and fruit trees stand in their own biomes as small patches. Worlds since WILD_FRUIT_RULE only.
// One roll per chunk, no new render pass: a patch is a few ordinary crop blocks on grass. Grape vines favour sunny
// hills and savanna, and the edges of the plains.
import { hash3 } from '../noise.js';
import { BY_NAME as B } from '../blocks.js';
import { SITE_RULES, WILD_FRUIT_RULE } from '../siterules.js';
import { CROPS, CROP_BY } from '../kitchen/pantry.js';

const FRUIT = CROPS.filter(c => c.soil === 'orchard' && c.name !== 'grapevine');
const fits = (c, biome) => c.wild instanceof RegExp ? c.wild.test(biome) : c.wild === 'evil' && /dark_forest|swamp/.test(biome);

export function wildFruit(g, d, cx, cz, cols, biomes) {
  if (SITE_RULES.v < WILD_FRUIT_RULE) return;
  const R = k => hash3(cx, 811 + k, cz, g.seed);
  const mx = 4 + (R(0) * 8 | 0), mz = 4 + (R(1) * 8 | 0), name = biomes[cols[mx + mz * 16].biome].name;
  const sunny = /savanna|hill/.test(name);
  const edge = /plains|meadow/.test(name) && [0, 15, 240, 255].some(i => biomes[cols[i].biome].name !== name);
  const vineChance = sunny ? 1 / 12 : edge ? 1 / 8 : /plains|meadow/.test(name) ? 1 / 60 : 0;
  let crop = null;
  if (R(2) < vineChance) crop = CROP_BY.grapevine;
  else if (R(3) < 1 / 32) { const pool = FRUIT.filter(c => fits(c, name)); if (pool.length) crop = pool[R(4) * pool.length | 0]; }
  if (!crop || B[crop.name + '_3'] === undefined) return;
  const want = 3 + (R(5) * 4 | 0);
  for (let k = 0, put = 0; k < 24 && put < want; k++) {
    const lx = mx - 3 + (R(10 + k) * 7 | 0), lz = mz - 3 + (R(40 + k) * 7 | 0);
    const c = cols[lx + lz * 16];
    if (c.road || c.settle > 0.05 || c.water > c.h) continue;
    const at = lx + (lz << 4) + (c.h << 8), above = d[at + 256];
    if (d[at] !== B.grass || (above !== 0 && above !== B.tall_grass)) continue;
    d[at + 256] = B[crop.name + (R(70 + k) < 0.75 ? '_3' : '_2')]; put++;
  }
}
