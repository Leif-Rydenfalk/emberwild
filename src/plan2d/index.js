// The 2D world plan: one deterministic plan of the world (per seed), layered and lazy per tile, that the 3D
// generator renders from. See README "World plan". A layer is { name, tile, build(plan, tx, tz) -> elements[] }
// (tile = edge length in blocks, or 0 for one world-level tile). Elements:
//   { id, layer, type, geom, bbox: [x0, z0, x1, z1], params, story, links }
//   geom: { kind: 'point', x, z } | { kind: 'circle', x, z, r } | { kind: 'polyline', pts: [[x, z]...], w }
//         | { kind: 'polygon', pts }
// Layers only ever read layers registered before them (no cycles), so planning order cannot change results.
import { LAYERS as ATLAS_LAYERS } from './atlas.js';
import { LAYERS as ROUTE_LAYERS } from './routes.js';
import { LAYERS as IMPORT_LAYERS } from './imported.js';

export const LAYERS = [];
export function registerLayer(def) { if (!LAYERS.some(l => l.name === def.name)) LAYERS.push(def); }
for (const l of IMPORT_LAYERS) registerLayer(l);
for (const l of ATLAS_LAYERS) registerLayer(l);
for (const l of ROUTE_LAYERS) registerLayer(l);

export { bboxOf, element } from './el.js';
import { biomeGroup } from '../structgen/palette.js';

export class WorldPlan {
  constructor(gen) {
    this.gen = gen; this.seed = gen.seed;
    this.tiles = new Map();       // layer name -> Map(tile key -> elements)
    this.byId = new Map();        // element id -> element (elements of planned tiles)
    this.subs = new Map();        // sub-layer name -> fn(plan, element) -> data
    this.subCache = new Map();
  }
  layer(name) { const l = LAYERS.find(x => x.name === name); if (!l) throw new Error('plan2d: no layer ' + name); return l; }
  // the elements of one tile of a layer (planned on first use)
  tile(name, tx, tz) {
    const L = this.layer(name);
    let m = this.tiles.get(name); if (!m) this.tiles.set(name, m = new Map());
    const k = tx * 65537 + tz;
    let t = m.get(k);
    if (t) return t;
    t = [];
    m.set(k, t);   // set before building: a layer reading itself sees an empty tile, never recursion
    try { t.push(...L.build(this, tx, tz)); } catch (e) { if (globalThis.__planDebug) throw e; }
    for (const e of t) this.byId.set(e.id, e);
    if (m.size > (L.keep || 2048)) { const old = m.keys().next().value; for (const e of m.get(old)) this.byId.delete(e.id); m.delete(old); }
    return t;
  }
  // every element of a layer whose bbox touches the box (pad: reach of the layer's elements beyond their tile)
  query(name, x0, z0, x1, z1, type = null) {
    const L = this.layer(name), out = [];
    if (!L.tile) { for (const e of this.tile(name, 0, 0)) if (hit(e, x0, z0, x1, z1, type)) out.push(e); return out; }
    const S = L.tile, pad = L.pad || 0, o = L.off || 0;   // off: where the layer's tile grid starts
    const seen = new Set();
    for (let tx = Math.floor((x0 - pad - o) / S); tx <= Math.floor((x1 + pad - o) / S); tx++) for (let tz = Math.floor((z0 - pad - o) / S); tz <= Math.floor((z1 + pad - o) / S); tz++)
      for (const e of this.tile(name, tx, tz)) if (!seen.has(e.id) && hit(e, x0, z0, x1, z1, type)) { seen.add(e.id); out.push(e); }
    return out;
  }
  get(id) { return this.byId.get(id) || null; }
  // what the plan says about one point: the atlas record and the elements whose geometry holds it
  at(x, z) {
    const out = { atlas: this.atlas(x, z), burg: null, pois: [], routes: [] };
    for (const b of this.query('burgs', x, z, x, z)) if (Math.hypot(x - b.geom.x, z - b.geom.z) <= b.geom.r) out.burg = b;
    for (const p of this.query('pois', x - 2, z - 2, x + 2, z + 2)) if (p.geom.kind !== 'circle' || Math.hypot(x - p.geom.x, z - p.geom.z) <= p.geom.r) out.pois.push(p);
    for (const r of this.query('routes', x - 4, z - 4, x + 4, z + 4)) if (distPolyline(r.geom.pts, x, z) <= (r.geom.w || 2) + 1) out.routes.push(r);
    return out;
  }
  atlas(x, z) { return ATLAS_LAYERS[0].at(this, x, z); }
  // sub-layers: data attached to one element by another builder (e.g. structgen's settlement layout per burg)
  sublayer(name, fn) { this.subs.set(name, fn); for (const k of [...this.subCache.keys()]) if (k.startsWith(name + '|')) this.subCache.delete(k); }
  sub(name, el) {
    const fn = this.subs.get(name); if (!fn || !el) return null;
    const k = name + '|' + el.id;
    if (this.subCache.has(k)) return this.subCache.get(k);
    let v = null; try { v = fn(this, el); } catch (e) { v = null; }
    this.subCache.set(k, v); if (this.subCache.size > 4096) this.subCache.delete(this.subCache.keys().next().value);
    return v;
  }
}
// The burg contract structgen's settlement layout takes (structgen/layout2d.js layout2d(B, env)), filled from the
// plan: class, population, wealth, culture, biome group, and the entries: where the plan's routes cross the burg.
// structgen registers the layout as a sub-layer:  gen.plan.sublayer('layout', (plan, b) => layout2d(burgContract(plan, b), envOf(plan)))
const CLS = { capital: 'city', city: 'city', town: 'town', village: 'village', hamlet: 'hamlet' };
export function burgContract(plan, b) {
  const P = b.params, cls = CLS[P.rank] || (P.kind === 'settlement' || P.kind === 'village_ruin' ? 'village' : null);
  if (!cls) return null;   // castles and manors are single builds, not settlements
  const R = b.geom.r, entries = [];
  for (const r of plan.query('routes', b.geom.x - R, b.geom.z - R, b.geom.x + R, b.geom.z + R)) {
    if (r.type === 'junction') continue;
    const pts = r.geom.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const da = Math.hypot(pts[i][0] - b.geom.x, pts[i][1] - b.geom.z) - R, db = Math.hypot(pts[i + 1][0] - b.geom.x, pts[i + 1][1] - b.geom.z) - R;
      if ((da < 0) !== (db < 0)) { const f = da / (da - db); entries.push({ x: Math.round(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f), z: Math.round(pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f), route: r.id }); }
    }
  }
  // one gate per way in: crossings closer than 24 blocks are the same entry
  for (let i = entries.length - 1; i > 0; i--) if (entries.slice(0, i).some(e => Math.hypot(e.x - entries[i].x, e.z - entries[i].z) < 24)) entries.splice(i, 1);
  const g = plan.gen, c = g.col(Math.round(b.geom.x), Math.round(b.geom.z));
  // a river through the town: where water crosses its rim (the first and last wet points of a 24-point ring)
  let river; { const wet = []; for (let k = 0; k < 24; k++) { const a = k / 24 * 6.2832, x = Math.round(b.geom.x + Math.cos(a) * R), z = Math.round(b.geom.z + Math.sin(a) * R), q = g.col(x, z); if (q.water > q.h && q.river < 1.5) wet.push([x, z]); } if (wet.length >= 2) river = [wet[0], wet[Math.floor(wet.length / 2)]]; }
  // a castle burg standing inside the footprint holds the heart (its gate looks toward the town's middle)
  let castle; for (const o of plan.query('burgs', b.geom.x - R, b.geom.z - R, b.geom.x + R, b.geom.z + R)) if (o !== b && o.params.kind === 'castle' && Math.hypot(o.geom.x - b.geom.x, o.geom.z - b.geom.z) < R * 0.6) { const a = Math.atan2(b.geom.z - o.geom.z, b.geom.x - o.geom.x), cr = Math.min(40, o.geom.r * 0.6); castle = { x: o.geom.x, z: o.geom.z, r: Math.round(cr), gate: [Math.round(o.geom.x + Math.cos(a) * cr), Math.round(o.geom.z + Math.sin(a) * cr)], facing: a }; break; }
  const AGE = { lamp: 900, high_lumen: 600, kindling: 20 };
  return { id: P.siteId | 0, seed: plan.seed, x: b.geom.x, z: b.geom.z, cls, r: Math.round(R * 0.8), maxR: Math.round(R), population: P.population || P.former, wealth: P.wealth / 100,
    culture: P.culture ? ({ hearth: 'hearth', pale: 'pale', dune: 'dune', tide: 'tide', root: 'root', mire: 'mire', aerie: 'aerie', hush: 'hush', keeper: 'keeper' })[P.culture] : undefined,
    group: biomeGroup(g.biomes[c.biome].name), age: AGE[b.story?.founded] ?? 400, river, castle, entries, living: P.living, state: P.state, name: P.name, planId: b.id };
}
export const envOf = plan => ({ height: (x, z) => plan.gen.col(Math.round(x), Math.round(z)).h, water: (x, z) => { const c = plan.gen.col(Math.round(x), Math.round(z)); return c.water > c.h ? c.water : -1e9; } });
const hit = (e, x0, z0, x1, z1, type) => (!type || e.type === type) && e.bbox[2] >= x0 && e.bbox[0] <= x1 && e.bbox[3] >= z0 && e.bbox[1] <= z1;
export function distPolyline(pts, x, z) {
  let d = 1e18;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1;
    let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const e = Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t); if (e < d) d = e;
  }
  return d;
}
