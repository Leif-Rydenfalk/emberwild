// One building of a town as it stood, planned alone (for the folk rebuilding a fallen town): the town's own plot
// and parameters (plan.layout, the settlement palette) through the building grammar (structgen/buildings.js
// buildType) with a pristine story and the same per-plot random stream the town planner uses (structgen/town.js),
// so the house that rises is the one that fell. Towns are planned in the worldgen workers (the main thread only
// gets the compact town record), so this runs there too: the worker answers { t: 'townpiece' } with the cells and
// the main thread turns them into build steps against the live world (build.js stepsFromCells). Imports structgen
// only: safe in a worker.
import { buildType } from '../structgen/buildings.js';
import { Plan, Rand } from '../structgen/core.js';
import { surfaceFor } from '../structgen/arch.js';
import { biomeGroup } from '../structgen/palette.js';

const sameBox = (a, b) => a && b && a.x0 === b.x0 && a.z0 === b.z0 && a.x1 === b.x1 && a.z1 === b.z1;
// orig: the town's full plan (layout, palette, houses, story, T); site: its site; box: the building's footprint
export function pieceFromPlan(orig, site, box, seed) {
  const L = orig?.layout, P = orig?.palette, T = orig?.T; if (!L || !P || !T) return null;
  const pl = L.plots?.find(q => q.b && q.b[0] === box.x0 && q.b[1] === box.z0 && q.b[2] === box.x1 && q.b[3] === box.z1); if (!pl) return null;
  const rec = orig.houses?.find(h => sameBox(h, box)), biome = site.biome || T.biome(site.x, site.z), y = rec?.y ?? box.y0;
  const story = Object.assign({}, orig.story, { living: true, severity: 0, age: 'pristine', flags: {} });
  const plan = new Plan({ ...site, restore: true }, T), hr = new Rand((site.id * 131 + pl.index * 7919) | 0, 7205, seed);
  try { buildType(plan, pl, pl.params, { P, biome, story, rng: hr, seed: P.seed + pl.index * 31, surf: surfaceFor(biomeGroup(biome)), y, T }); } catch (e) { return null; }
  return { plan, box: { x0: box.x0, z0: box.z0, x1: box.x1, z1: box.z1, y }, clip: null, role: pl.params?.role || 'house' };
}
// the cells a piece writes, flat [x, y, z, b, ...] (over air: the main thread diffs them against the world)
export function pieceCells(piece) {
  const m = new Map(), b = piece.plan.bb;
  const sink = { get: (x, y, z) => { const v = m.get(x + ',' + y + ',' + z); return v === undefined ? 0 : v; }, set: (x, y, z, v) => { m.set(x + ',' + y + ',' + z, v); } };
  piece.plan.emit(sink, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  const out = [];
  for (const [k, v] of m) { const [x, y, z] = k.split(',').map(Number); out.push(x, y, z, v); }
  return out;
}
// in a worldgen worker: gen.structureAt gives the site with its cached plan (planned while generating)
export function townPieceCells(gen, sx, sz, id, box) {
  const st = gen.structureAt?.(0, sx, sz); if (!st || st.id !== id) return null;
  const orig = st.plan || gen.st?.planOf?.(st); if (!orig) return null;
  const pc = pieceFromPlan(orig, st, box, gen.st?.seed ?? gen.seed); if (!pc) return null;
  return { cells: pieceCells(pc), box: pc.box, role: pc.role };
}
