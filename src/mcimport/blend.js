// The importer's side of the generator contract (src/plan2d/imported.js, worldgen builder):
//   gen.setImported(importSource(meta.imported))
// importSource answers has(dim, cx, cz), surface(x, z) -> { h, top, water, built }, coarse(x, z) -> { h, top, water }
// (one record per chunk for far terrain) and bounds from the compact
// per-chunk surface summary the importer keeps for the chunks at the edge of the import (meta.imported.edges: the
// generator only ever samples the imported column nearest to a generated one, which is always an edge chunk).
// Heights are Emberwild y (after DY); top is an Emberwild block id; water is -1 when the column is dry.
// The blend itself (48 blocks of height, water, biome, surface, caves, trees, roads) is worldgen's.
import { BLOCKS } from '../blocks.js';

const NONE = -32768;
const NOT_GROUND = /leaves|_log$|_bark$|_wood$|^hewn_|_stem$|hyphae|mushroom_block|^cap_|vine|glass|_pane$|fence|wall|torch|lantern|door|sign|anchor|bed|carpet|snow_layer/;
// ground: what a heightmap stands on (not leaves, trunks, plants, panes, furniture)
export function isGround(id) {
  const d = BLOCKS[id];
  return !!d && d.solid !== false && !d.liquid && (d.shape === 'cube' || d.name === 'farmland' || /path/.test(d.name)) && !NOT_GROUND.test(d.name);
}
// built: blocks no world generator places (player builds), so worldgen keeps trees and structures off them
const BUILT = /planks|bricks|_slab|stairs|glass|wool|carpet|plaster|fired_clay|glazed|_door|trapdoor|fence|_wall$|torch|lantern|chest|barrel|bed|crafting|kiln|oven|furnace|anvil|bookshelf|ladder|polished_|smooth_|cut_|chiseled|carved_|pillar|tiles|decor_anchor|rail|track|glimmer_|copper|iron_block|gold_block|skycrystal_block|azurite_block|quartz|concrete|banner|candle|sign|pot$|lectern|loom|table|stand|bell|beacon|cauldron/;
export const isBuilt = (id) => { const d = BLOCKS[id]; return !!d && BUILT.test(d.name); };

// edges: [{ dim, cx, cz, h, s, w, b }] (importer.edgeColumns); cols: [Int32Array cx,cz pairs] per dim
export function importSource(imp) {
  const has = [0, 1, 2].map(d => { const s = new Set(), a = imp?.cols?.[d] || []; for (let i = 0; i + 1 < a.length; i += 2) s.add(a[i] * 65536 + a[i + 1]); return s; });
  const edge = new Map();
  for (const e of imp?.edges || []) if (e.dim === 0) edge.set(e.cx * 65536 + e.cz, e);
  let b = null;
  const a = imp?.cols?.[0] || [];
  for (let i = 0; i + 1 < a.length; i += 2) { const x = a[i], z = a[i + 1]; if (!b) b = [x, z, x, z]; else { if (x < b[0]) b[0] = x; if (z < b[1]) b[1] = z; if (x > b[2]) b[2] = x; if (z > b[3]) b[3] = z; } }
  // far terrain inside the import: one record per chunk (importer coarseSummary, meta.imported.coarse)
  const co = imp?.coarse, coIdx = new Map();
  if (co?.cols) for (let k = 0; k + 1 < co.cols.length; k += 2) coIdx.set(co.cols[k] * 65536 + co.cols[k + 1], k >> 1);
  return {
    bounds: b,
    coarse(x, z) {
      const k = coIdx.get((x >> 4) * 65536 + (z >> 4)); if (k === undefined || co.h[k] === NONE) return null;
      return { h: co.h[k], top: co.top[k], water: co.w[k] };
    },
    has: (dim, cx, cz) => has[dim].has(cx * 65536 + cz),
    surface(x, z) {
      const e = edge.get((x >> 4) * 65536 + (z >> 4)); if (!e) return null;
      const i = (x & 15) + ((z & 15) << 4), h = e.h[i];
      if (h === NONE) return null;
      return { h, top: e.s[i], water: e.w[i] === NONE ? -1 : e.w[i], built: !!(e.b && e.b[i]) };
    },
  };
}
