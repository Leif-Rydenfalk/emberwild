// Deterministic scene planner. A region (2048 x 2048) is planned once: the land is sampled, templates are
// matched to fitting anchors (a story is preferred where the lore implies it: war zones, plague zones,
// water), then every part is placed by its relation to the others. Results are cached per region.
import { hash3, mulberry } from '../../noise.js';
import { ELEMENTS, SCENES } from './registry.js';
import { resolveTransition } from './transitions.js';
import * as LORE from '../../lore/index.js';
import { networkPlan, NET_CELL } from '../crystal.js';
import { valleyScene, valleyPlan } from './valley.js';

export const REGION = 2048, ROFF = 1024;   // regions start at 1024 (spawn sits in a region's middle, not on four corners)
const SEA = 120;
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

function props(g, x, z) {
  const c = g.col(x, z), bn = g.biomes[c.biome].name;
  return { x, z, c, h: c.h, alt: c.h - SEA, bn, slope: g._slope(x, z, c.h), wet: c.water >= 0, nearWater: c.water >= 0 || c.river < 4 || c.lake, river: c.river < 2.5 && c.water >= 0 && bn === 'river', blight: c.blight || 0, war: c.war };
}
function meets(p, needs = {}) {
  if (needs.alt && (p.alt < needs.alt[0] || p.alt > needs.alt[1])) return false;
  if (needs.slope && (p.slope < needs.slope[0] || p.slope > needs.slope[1])) return false;
  if (needs.water === 'dry' && (p.wet || p.c.road)) return false;
  if (needs.water === 'in' && !(p.wet && p.c.water - p.h > 2)) return false;
  if (needs.water === 'near' && !p.nearWater) return false;
  if (needs.river && !p.river) return false;
  if (needs.biomes && !needs.biomes.includes(p.bn)) return false;
  if (p.c.settle > 0) return false;
  if (p.c.vzone && p.c.vzone !== 'out') return false;   // the guarded valley is composed on its own
  if (p.bn === 'ocean' || p.bn === 'deep_ocean') return needs.water === 'in';
  return true;
}
// surface sites keep their distance: scene structures yield to structures.js sites and to each other
// (one direction only - structures.js never asks scenes - so placement stays deterministic)
const UNDERGROUND = new Set(['mine', 'dungeon', 'sanctum', 'deep_city', 'geode', 'lava_tube']);
function clearOfSites(g, x, z, r, placed) {
  // small sites in a box just past the footprint; the big landmarks (castles, towns: up to 160 across) by their own
  // cells, which is far cheaper than asking every kind of site in a 2 x 160 block margin
  const pad = r + 60, LM = 640, near = g.st.near(0, x - pad, z - pad, x + pad, z + pad);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const s = g.st._cell?.('landmark', Math.floor(x / LM) + i, Math.floor(z / LM) + j); if (s) near.push(s); }
  for (const s of near) {
    if (UNDERGROUND.has(s.kind || s.type)) continue;
    if (Math.hypot(s.x - x, s.z - z) < r + (s.r || 10) + 40) return false;
  }
  for (const e of placed) if (e.renderer === 'structgen' && Math.hypot(e.x - x, e.z - z) < r + e.r + 40) return false;
  return true;
}
const needsOf = (name, extra) => Object.assign({}, ELEMENTS[name].needs, extra || {});

export function planRegion(g, rx, rz) {
  const m = g._scenePlans || (g._scenePlans = new Map());
  const key = rx * 65537 + rz;
  let P = m.get(key);
  if (P) return P;
  P = { rx, rz, scenes: [] };
  m.set(key, P);
  if (m.size > 400) m.delete(m.keys().next().value);
  const seed = g.seed + 31337, r = mulberry((hash3(rx, 1, rz, seed) * 4294967296) >>> 0);
  // coarse survey of the region
  const S = 192, pts = [];   // coarse survey: ~100 points per 2 km region
  for (let i = 1; i < REGION / S; i++) for (let j = 1; j < REGION / S; j++) {
    const x = rx * REGION + ROFF + i * S + Math.round((r() - 0.5) * 60), z = rz * REGION + ROFF + j * S + Math.round((r() - 0.5) * 60);
    pts.push(props(g, x, z));
  }
  const used = [];
  // crystal networks: their marked surface points form one scene with one story
  for (let gx = Math.floor((rx * REGION + ROFF) / NET_CELL); gx <= Math.floor(((rx + 1) * REGION + ROFF - 1) / NET_CELL); gx++) for (let gz = Math.floor((rz * REGION + ROFF) / NET_CELL); gz <= Math.floor(((rz + 1) * REGION + ROFF - 1) / NET_CELL); gz++) {
    const N = networkPlan(g, gx, gz);
    if (!N || Math.floor((N.x - ROFF) / REGION) !== rx || Math.floor((N.z - ROFF) / REGION) !== rz) continue;
    const sc = networkScene(g, N);
    P.scenes.push(sc); used.push({ x: N.x, z: N.z });
  }
  // the guarded valley: its scene lives in the region of its mouth
  try {
    const V = valleyPlan(g);
    if (V && Math.floor((V.pts[0][0] - ROFF) / REGION) === rx && Math.floor((V.pts[0][1] - ROFF) / REGION) === rz) { const vs = valleyScene(g, ELEMENTS, LORE); if (vs) { P.scenes.push(vs); used.push({ x: vs.x, z: vs.z }); } }
  } catch (e) { /* never break planning */ }
  const want = 1 + (r() < 0.6 ? 1 : 0) + (r() < 0.25 ? 1 : 0);
  for (let n = 0; n < want; n++) {
    // pick a template weighted by fit
    const opts = [];
    for (const t of SCENES) {
      const an = needsOf(t.anchor, t.anchorNeeds);
      if (t.biomes) an.biomes = t.biomes;
      const cand = pts.filter(p => meets(p, an) && used.every(u => Math.hypot(u.x - p.x, u.z - p.z) > 600));
      if (!cand.length) continue;
      let w = t.weight;
      const pref = cand.filter(p => (t.prefer?.war && p.blight > 0.3 && p.war) || (t.prefer?.plague && p.blight > 0.3 && !p.war));
      if (pref.length) w *= 4;
      opts.push({ t, cand: pref.length ? pref : cand, w });
    }
    if (!opts.length) break;
    let tot = opts.reduce((a, o) => a + o.w, 0), pick = r() * tot, o = opts[0];
    for (const q of opts) { pick -= q.w; if (pick <= 0) { o = q; break; } }
    const anc = o.cand[Math.floor(r() * o.cand.length)];
    const sc = buildScene(g, o.t, anc, r, rx, rz, n, P);
    if (sc) { P.scenes.push(sc); used.push(anc); }
  }
  return P;
}

function buildScene(g, t, anc, r, rx, rz, n, P) {
  const placedAll = () => { const out = []; for (const s2 of P.scenes) out.push(...s2.elements); out.push(...sc.elements.filter(Boolean)); return out; };
  const id = (hash3(rx, 7 + n, rz, g.seed + 4242) * 2147483647) | 0;
  // one story for the whole scene (who, what happened, signs, inscriptions), from src/lore
  let story = null;
  try { story = LORE.storyFor ? LORE.storyFor(t.storyKind || 'ruin_hall', id, { ruined: true, wear: 0.12 }) : null; } catch (e) { story = null; }
  const sc = { id, template: t.name, theme: t.story, story, elements: [], x: anc.x, z: anc.z };
  const mk = (name, p, extra = {}) => {
    const def = ELEMENTS[name];
    if (name === 'aqueduct_span') extra = Object.assign({ span: 12, rise: 18, thick: 1.7, leg: 0.5 }, extra);   // a chain of equal spans   // a chain of equal spans
    const el = Object.assign({ name, def, kind: def.kind, renderer: def.renderer, x: Math.round(p.x), z: Math.round(p.z), y: p.h, r: def.r, belt: def.belt, edge: def.edge, id: (hash3(id, sc.elements.length, 5, g.seed) * 2147483647) | 0, scene: id }, extra);
    if (story && story.inscriptions.length && (def.kind === 'structure' || def.kind === 'story')) el.inscription = story.inscriptions[sc.elements.length % story.inscriptions.length];
    else if (def.story && LORE.fragmentFor) el.inscription = LORE.fragmentFor(def.story, el.id, { people: t.story.people, era: t.story.era, topic: t.story.topic, wear: 0.15 });
    sc.elements.push(el);
    return el;
  };
  // refine the anchor locally
  const an = needsOf(t.anchor, t.anchorNeeds);
  let best = null;
  for (let k = 0; k < 6; k++) {
    const p = k === 0 ? anc : props(g, anc.x + Math.round((r() - 0.5) * 96), anc.z + Math.round((r() - 0.5) * 96));
    if (!meets(p, an)) continue;
    if (ELEMENTS[t.anchor].renderer === 'structgen' && !clearOfSites(g, p.x, p.z, ELEMENTS[t.anchor].r, placedAll())) continue;
    if (!best || (t.anchor === 'high_point' && p.h > best.h) || (t.anchor !== 'high_point' && p.slope < best.slope)) best = p;
  }
  if (!best) return null;
  mk(t.anchor, best, t.anchorFacing ? { facing: r() * Math.PI } : {});
  for (const part of t.parts) {
    if (part.optional !== undefined && r() > part.optional) { sc.elements.push(null); continue; }
    const of = Array.isArray(part.of) ? part.of.map(i => sc.elements[i]) : sc.elements[part.of];
    if (!of || (Array.isArray(of) && of.some(e => !e))) { sc.elements.push(null); continue; }
    const needs = needsOf(part.el, part.needs);
    const def = ELEMENTS[part.el], isStruct = def.renderer === 'structgen';
    // distances are edge to edge: big footprints push their neighbours out
    const ring = (o, dist, nPts = 8) => { const out = [], add = (o.r || 0) * 0.85 + def.r * 0.85; for (let k = 0; k < nPts; k++) { const a = r() * 6.283, d = add + dist[0] + r() * (dist[1] - dist[0]); out.push(props(g, Math.round(o.x + Math.cos(a) * d), Math.round(o.z + Math.sin(a) * d))); } return out.filter(p => meets(p, needs) && (!isStruct || clearOfSites(g, p.x, p.z, def.r, placedAll()))); };
    let el = null;
    switch (part.rel) {
      case 'on': el = mk(part.el, { x: of.x, z: of.z, h: of.y }); break;
      case 'around': el = mk(part.el, { x: of.x, z: of.z, h: of.y }); break;
      case 'below': { const c = ring(of, part.dist).sort((a, b) => a.h - b.h)[0]; if (c) el = mk(part.el, c, { facing: Math.atan2(of.z - c.z, of.x - c.x) }); break; }
      case 'overlooks': { const c = ring(of, part.dist).sort((a, b) => b.h - a.h)[0]; if (c) el = mk(part.el, c, { facing: Math.atan2(of.z - c.z, of.x - c.x) }); break; }
      case 'near': case 'hides': { const c = ring(of, part.dist)[0]; if (c) el = mk(part.el, c, { facing: Math.atan2(of.z - c.z, of.x - c.x) }); break; }
      case 'in': { const c = ring(of, part.dist, 16).sort((a, b) => (b.c.water - b.h) - (a.c.water - a.h))[0]; if (c) el = mk(part.el, c); break; }
      case 'frames': {   // the anchor sits between a viewpoint and this element
        const c = ring(of, part.dist)[0]; if (c) el = mk(part.el, c, { facing: Math.atan2(of.z - c.z, of.x - c.x), framedBy: of.id }); break;
      }
      case 'guards': {   // on the way out toward the region's middle (where roads and people would come from)
        const cx = rx * REGION + ROFF + REGION / 2, cz = rz * REGION + ROFF + REGION / 2, a = Math.atan2(cz - of.z, cx - of.x);
        for (let k = 0; k < 10 && !el; k++) { const d = part.dist[0] + r() * (part.dist[1] - part.dist[0]), aa = a + (r() - 0.5) * 1.2, p = props(g, Math.round(of.x + Math.cos(aa) * d), Math.round(of.z + Math.sin(aa) * d)); if (meets(p, needs)) el = mk(part.el, p, { facing: aa + Math.PI }); }
        break;
      }
      case 'continue': {   // keep going the same way (aqueduct spans, a road), stop where the land refuses
        const f = of.facing ?? 0, d = part.dist[0] + r() * (part.dist[1] - part.dist[0]), p = props(g, Math.round(of.x + Math.cos(f) * d), Math.round(of.z + Math.sin(f) * d));
        if (meets(p, needs)) el = mk(part.el, p, { facing: f });
        break;
      }
      case 'between': { const [a, b] = of, p = props(g, Math.round((a.x + b.x) / 2 + (r() - 0.5) * 16), Math.round((a.z + b.z) / 2 + (r() - 0.5) * 16)); if (meets(p, needs)) el = mk(part.el, p); break; }
      case 'leads_to': {
        const [a, b] = of, len = Math.hypot(b.x - a.x, b.z - a.z);
        el = mk('trail', { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, h: 0 }, { ends: [[a.x + Math.sign(b.x - a.x) * Math.min(a.r, 8), a.z + Math.sign(b.z - a.z) * Math.min(a.r, 8)], [b.x, b.z]], r: Math.ceil(len / 2) + 3, belt: 2 });
        break;
      }
      case 'along': {
        const tr = of; if (!tr.ends) break;
        for (let k = 1; k <= part.count; k++) { const u = k / (part.count + 1), x = tr.ends[0][0] + (tr.ends[1][0] - tr.ends[0][0]) * u + 3, z = tr.ends[0][1] + (tr.ends[1][1] - tr.ends[0][1]) * u + 2, p = props(g, Math.round(x), Math.round(z)); if (meets(p, needs)) el = mk(part.el, p); }
        break;
      }
    }
    if (!el && part.rel !== 'along') sc.elements.push(null);
  }
  const real = sc.elements.filter(Boolean);
  sc.elements = real;
  // bounding box with belts
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const e of real) { const R = e.r + e.belt + 2; x0 = Math.min(x0, e.x - R); z0 = Math.min(z0, e.z - R); x1 = Math.max(x1, e.x + R); z1 = Math.max(z1, e.z + R); }
  Object.assign(sc, { x0, z0, x1, z1 });
  if (real.length < 2) return null;
  return sc;
}

function networkScene(g, N) {
  let story = null;
  try { story = LORE.storyFor ? LORE.storyFor('vault', N.id, { ruined: true, wear: 0.12, secret: 0.6 }) : null; } catch (e) { story = null; }
  const sc = { id: N.id, template: 'lumen_growth', theme: { theme: 'lumen_growth', people: 'keeper', era: 'high_lumen', topic: 'heart' }, story, network: N, elements: [], x: N.x, z: N.z };
  const add = (name, x, z, y, extra = {}) => { const def = ELEMENTS[name]; const el = Object.assign({ name, def, kind: def.kind, renderer: def.renderer, x, z, y, r: def.r, belt: def.belt, edge: def.edge, id: (hash3(N.id, sc.elements.length, 6, g.seed) * 2147483647) | 0, scene: N.id }, extra); if (story && story.inscriptions.length) el.inscription = story.inscriptions[sc.elements.length % story.inscriptions.length]; sc.elements.push(el); return el; };
  add('sealed_circle', N.entrance.x, N.entrance.z, N.entrance.y, { leadsTo: 'network', depth: N.entrance.fromY });
  add('crystal_breach', N.breach.x, N.breach.z, N.breach.y, { leadsTo: 'network' });
  const core = N.nodes[0];
  add('growth_heart', core.x, core.z, Math.round(core.y), { underground: true });
  if (story && story.secret) sc.secret = story.secret;
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const e of sc.elements) { const R = e.r + e.belt + 2; x0 = Math.min(x0, e.x - R); z0 = Math.min(z0, e.z - R); x1 = Math.max(x1, e.x + R); z1 = Math.max(z1, e.z + R); }
  return Object.assign(sc, { x0, z0, x1, z1 });
}

export function scenesIn(g, x0, z0, x1, z1) {
  const out = [];
  for (let rx = Math.floor((x0 - 400 - ROFF) / REGION); rx <= Math.floor((x1 + 400 - ROFF) / REGION); rx++) for (let rz = Math.floor((z0 - 400 - ROFF) / REGION); rz <= Math.floor((z1 + 400 - ROFF) / REGION); rz++)
    for (const sc of planRegion(g, rx, rz).scenes) if (sc.x1 >= x0 && sc.x0 <= x1 && sc.z1 >= z0 && sc.z0 <= z1) out.push(sc);
  return out;
}
export function elementsIn(g, x0, z0, x1, z1, pad = 0) {
  const out = [];
  for (const sc of scenesIn(g, x0 - pad, z0 - pad, x1 + pad, z1 + pad)) for (const e of sc.elements) {
    const R = e.r + e.belt + pad;
    if (e.x + R >= x0 && e.x - R <= x1 && e.z + R >= z0 && e.z - R <= z1) out.push(e);
  }
  return out;
}
export function sceneAt(g, x, z) {
  for (const sc of scenesIn(g, x, z, x, z)) for (const e of sc.elements) if (Math.hypot(e.x - x, e.z - z) <= e.r + e.belt) return sc;
  return null;
}
// distance from a point to an element's footprint (trails: to the line)
export function distTo(e, x, z) {
  if (e.ends) {
    const [a, b] = e.ends, vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / L2));
    return Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t) + 2;
  }
  return Math.hypot(e.x - x, e.z - z);
}
// the join at a point: strongest two belts decide the transition (rules are class based)
export function transitionAt(g, x, z, els) {
  els = els || elementsIn(g, x, z, x, z);
  let a = null, wa = 0, b = null, wb = 0;
  const jitter = (hash3(x, 61, z, g.seed) - 0.5) * 3;
  for (const e of els) {
    if (e.name === 'trail') continue;
    const d = distTo(e, x, z) + jitter, w = 1 - sstep(e.r * 0.8, e.r + e.belt, d);
    if (w <= 0) continue;
    if (w > wa) { b = a; wb = wa; a = e; wa = w; } else if (w > wb) { b = e; wb = w; }
  }
  if (!a) return null;
  const rule = resolveTransition(a.edge, wb > 0.25 ? b.edge : null);
  return { kind: rule.kind, mix: rule.mix, weight: wa, a, b: wb > 0.25 ? b : null };
}
