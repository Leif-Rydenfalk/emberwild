// Gardens round homes (Leif: flowers, bone-mealed gardens, nicer surroundings): flower beds under the walls, clipped hedges,
// herb and berry patches, a lantern post by the gate, window boxes. A late pass (layer 2, soft: only into air, only on
// grass or dirt, never on water or paths). Living homes are tended and dense; ruins grow wild and sparse.
import { BY_NAME as B } from '../blocks.js';
import { H } from './core.js';

const FLOWERS = () => ['red_flower', 'yellow_flower', 'bluebell', 'meadow_daisy', 'wildflowers'].map(n => B[n]).filter(v => v !== undefined);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// houses: records with x0,z0,x1,z1,y,door (dir), floors; living: tended
export function plantGardens(plan, houses, P, living, seed) {
  const FL = FLOWERS(), grass = [B.grass, B.dirt, B.ember_turf].filter(v => v !== undefined);
  const lantern = B.old_lantern, post = P?.W?.fence ?? B.oak_fence;
  for (const h of houses) {
    if (h.x0 === undefined || (h.floors !== undefined && h.floors < 1)) continue;
    const mood = H(h.x0, 11, h.z0, seed), kind = mood < 0.35 ? 'beds' : mood < 0.55 ? 'hedge' : mood < 0.72 ? 'herbs' : mood < 0.86 ? 'berries' : 'wild';
    const dir = (typeof h.door === 'number') ? h.door : 0, [ddx, ddz] = DIRS[dir];
    const x0 = h.x0 - 1, x1 = h.x1 + 1, z0 = h.z0 - 1, z1 = h.z1 + 1;
    plan.op(x0 - 2, h.y - 6, z0 - 2, x1 + 2, h.y + 6, z1 + 2, c => {
      const put = (x, z, fn) => {
        if (c.wet(x, z)) return;
        if (/desert|badlands|beach|snow|tundra|ocean|ice/.test(c.T.biome(x, z) || '')) return;
        fn(c.ground(x, z));
      };
      const nearDoor = (x, z) => Math.abs(x - (ddx ? (ddx > 0 ? h.x1 : h.x0) : ((h.x0 + h.x1) >> 1))) <= 1 + (ddx ? 3 : 0) && Math.abs(z - (ddz ? (ddz > 0 ? h.z1 : h.z0) : ((h.z0 + h.z1) >> 1))) <= 1 + (ddz ? 3 : 0);
      const ring = [];
      for (let x = x0; x <= x1; x++) { ring.push([x, z0, 0, -1]); ring.push([x, z1, 0, 1]); }
      for (let z = z0 + 1; z < z1; z++) { ring.push([x0, z, -1, 0]); ring.push([x1, z, 1, 0]); }
      for (const [x, z] of ring) {
        if (nearDoor(x, z)) continue;
        const u = H(x, 12, z, seed), tend = living ? 1 : 0.35;
        if (kind === 'beds') put(x, z, g => { if (u < 0.8 * tend) { c.soft(x, g + 1, z, FL[Math.floor(H(x, 13, z, seed) * FL.length)] ?? 0); } });
        else if (kind === 'hedge') put(x, z, g => { if (u < 0.85 * tend) { c.soft(x, g + 1, z, B.oak_leaves); if (u < 0.35 * tend) c.soft(x, g + 2, z, B.oak_leaves); } });
        else if (kind === 'herbs') put(x, z, g => { if (u < 0.75 * tend) c.soft(x, g + 1, z, u < 0.3 ? (B.wood_fern ?? B.tall_grass) : B.tall_grass); else if (u < 0.85 * tend) c.soft(x, g + 1, z, FL[0]); });
        else if (kind === 'berries') put(x, z, g => { if (u < 0.5 * tend) c.soft(x, g + 1, z, B.bramble_bush_3 ?? B.bramble_bush_2 ?? 0); else if (u < 0.75 * tend) c.soft(x, g + 1, z, B.sunflower ?? FL[1]); });
        else put(x, z, g => { if (u < 0.5) c.soft(x, g + 1, z, u < 0.2 ? B.tall_grass : FL[Math.floor(H(x, 14, z, seed) * FL.length)]); });
      }
      // a bone-mealed bed: a dense mixed patch beside the house (living, tended)
      if (living && H(h.x0, 15, h.z1, seed) < 0.45) {
        const ex = ddx ? (ddx > 0 ? x0 - 3 : x1 + 3) : x0 + 1, ez = ddz ? (ddz > 0 ? z0 - 3 : z1 + 3) : z0 + 1;
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) put(ex + a, ez + b, g => {
          const u = H(ex + a, 16, ez + b, seed); c.soft(ex + a, g + 1, ez + b, u < 0.35 ? B.tall_grass : FL[Math.floor(u * 7) % FL.length]);
        });
      }
      // a lantern post by the gate: a fence post with a chained lantern on an arm
      if (living && lantern && H(h.x1, 17, h.z0, seed) < 0.6) {
        const lx = ddx ? (ddx > 0 ? h.x1 + 2 : h.x0 - 2) : h.x0 - 1, lz = ddz ? (ddz > 0 ? h.z1 + 2 : h.z0 - 2) : h.z0 - 1;
        put(lx, lz, g => { for (let q = 1; q <= 3; q++) c.soft(lx, g + q, lz, post); c.soft(lx + 1, g + 3, lz, post); c.soft(lx + 1, g + 2, lz, B.iron_chain ?? 0); c.soft(lx + 1, g + 1, lz, lantern); });
      }
    }, 2);
  }
}
