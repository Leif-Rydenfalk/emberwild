// Imported worlds (a classic save, src/mcimport) meeting Emberwild's generator: the contract and the blend.
//
// THE CONTRACT (the importer provides, worldgen consumes; all synchronous, Emberwild coordinates after DY):
//   gen.setImported(src) with src = {
//     has(dim, cx, cz)  -> true when chunk column cx,cz of dim is imported (the worker serves it from the store)
//     surface(x, z)     -> { h, top, water, biome, built } for an imported block column (x, z), or null:
//                            h      surface height (highest solid, non-leaf block), Emberwild y
//                            top    block id of that surface block (Emberwild id, already mapped)
//                            water  water surface y over it, or -1
//                            biome  Emberwild biome index or name (BIOMES), optional
//                            built  true where the column holds player builds (blocks no world generator makes)
//     bounds?           -> [cx0, cz0, cx1, cz1] of the overworld import (speeds up the "nothing near" test)
//     coarse?(x, z)     -> { h, top, water } for any imported column (one record per chunk is enough): far LOD
//                          over the import's interior, where surface() (edge chunks only) has nothing
//   }
//   The importer computes this 2D summary once at import (one small record per chunk: 256 x {h, top, water,
//   biome, built}) and ships it to every chunk worker with the world meta, next to `cols`.
//
// THE BLEND (worldgen): a band of BAND blocks round the imported area. At a generated column, d = distance to
// the nearest imported column and w = smoothstep(BAND, 0, d) (1 at the edge, 0 at BAND). The 2D terrain takes:
//   height   lerp(generated, imported edge height, w)
//   water    the level lerps too (classic sea 63 + DY need not be our 120): a gentle gradient, not a wall
//   biome    the imported edge biome where hash(x, z) < w (a dithered, ragged transition)
//   surface  the imported edge top block where hash(x, z) < w (grass meets grass, sand meets sand)
//   caves    the roof cap sinks by 40 w: no cave breaks out within the band near the edge
//   trees    none where w > 0.5, none where w > 0.15 next to imported builds
//   roads    the plan routes round imported chunks (they are fixed regions) and connects to their gates
//   structures read gen.importDist(x, z) and keep out of the band (structures.js / structgen: their side)
// The edge sample is the imported column nearest to (x, z), so every generated column depends only on the
// summary: deterministic, chunk-order free.
import { hash3 } from '../noise.js';
import { element } from './el.js';

export const BAND = 48;
const R = Math.ceil(BAND / 16) + 1;
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

// distance from (x, z) to the nearest imported column, and that column, within BAND (null if none)
export function nearestImported(src, x, z) {
  const b = src.bounds;
  if (b && (x < b[0] * 16 - BAND || z < b[1] * 16 - BAND || x > b[2] * 16 + 15 + BAND || z > b[3] * 16 + 15 + BAND)) return null;
  const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
  if (src.has(0, cx, cz)) return { d: 0, x, z };
  let best = null, bd = BAND + 1;
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
    if (!src.has(0, cx + i, cz + j)) continue;
    const x0 = (cx + i) * 16, z0 = (cz + j) * 16, nx = Math.min(Math.max(x, x0), x0 + 15), nz = Math.min(Math.max(z, z0), z0 + 15), d = Math.hypot(x - nx, z - nz);
    if (d < bd) { bd = d; best = { d, x: nx, z: nz }; }
  }
  return best;
}
// the blend at a generated column: { w, d, s (edge surface record) } or null
export function importBlend(gen, x, z) {
  const src = gen.imp;
  if (!src) return null;
  const n = nearestImported(src, x, z);
  if (!n) return null;
  // inside the import away from its edge the summary may hold only a coarse record per chunk (far LOD)
  const s = src.surface(n.x, n.z) || (n.d === 0 && src.coarse ? src.coarse(n.x, n.z) : null);
  if (!s) return null;
  return { w: n.d === 0 ? 1 : sstep(BAND, 0, n.d), d: n.d, s };
}
export const ditherBelow = (gen, x, z, w) => hash3(x, 913, z, gen.seed + 64001) < w;

// plan2d layer 'imported' (tile 512): the imported area as fixed regions, with gates on their edge where
// generated roads may join (one per ~160 blocks of border facing generated land, on dry, gentle ground)
const T = 512, OFF = 256;   // the routes layer's tiling (roads read their tile's gates)
function buildImported(plan, tx, tz) {
  const g = plan.gen, src = g.imp, out = [];
  if (!src) return out;
  const c0x = (tx * T + OFF) / 16, c0z = (tz * T + OFF) / 16, chunks = [];
  for (let i = 0; i < T / 16; i++) for (let j = 0; j < T / 16; j++) if (src.has(0, c0x + i, c0z + j)) chunks.push([c0x + i, c0z + j]);
  if (!chunks.length) return out;
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const [a, b] of chunks) { x0 = Math.min(x0, a * 16); z0 = Math.min(z0, b * 16); x1 = Math.max(x1, a * 16 + 15); z1 = Math.max(z1, b * 16 + 15); }
  out.push(element('imported', 'area', tx + ',' + tz, { kind: 'polygon', pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] }, { chunks, fixed: true }));
  for (const [a, b] of chunks) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (src.has(0, a + dx, b + dz)) continue;
    if (hash3(a * 2 + dx, 17, b * 2 + dz, g.seed + 64003) > 0.1) continue;   // ~1 gate per 10 border chunk edges
    const ex = dx ? (dx > 0 ? a * 16 + 15 : a * 16) : a * 16 + 8, ez = dz ? (dz > 0 ? b * 16 + 15 : b * 16) : b * 16 + 8;
    const s = src.surface(ex, ez);
    if (!s || s.water > s.h) continue;
    const gx = ex + dx * 2, gz = ez + dz * 2;   // just outside, on generated (blended) ground
    out.push(element('imported', 'gate', gx + ',' + gz, { kind: 'point', x: gx, z: gz }, { chunk: [a, b], facing: [dx, dz], built: !!s.built, y: s.h }));
  }
  return out;
}
export const LAYERS = [{ name: 'imported', tile: T, off: OFF, pad: 8, keep: 512, build: buildImported }];
