// The 2D world plan: one deterministic plan of the world (per seed), layered and lazy per tile, that the 3D
// generator renders from. See README "World plan". A layer is { name, tile, build(plan, tx, tz) -> elements[] }
// (tile = edge length in blocks, or 0 for one world-level tile). Elements:
//   { id, layer, type, geom, bbox: [x0, z0, x1, z1], params, story, links }
//   geom: { kind: 'point', x, z } | { kind: 'circle', x, z, r } | { kind: 'polyline', pts: [[x, z]...], w }
//         | { kind: 'polygon', pts }
// Layers only ever read layers registered before them (no cycles), so planning order cannot change results.
import { LAYERS as ATLAS_LAYERS } from './atlas.js';
import { LAYERS as ROUTE_LAYERS } from './routes.js';

export const LAYERS = [];
export function registerLayer(def) { if (!LAYERS.some(l => l.name === def.name)) LAYERS.push(def); }
for (const l of ATLAS_LAYERS) registerLayer(l);
for (const l of ROUTE_LAYERS) registerLayer(l);

export { bboxOf, element } from './el.js';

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
    const S = L.tile, pad = L.pad || 0;
    const seen = new Set();
    for (let tx = Math.floor((x0 - pad) / S); tx <= Math.floor((x1 + pad) / S); tx++) for (let tz = Math.floor((z0 - pad) / S); tz <= Math.floor((z1 + pad) / S); tz++)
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
