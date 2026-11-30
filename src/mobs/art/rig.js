// Blueprints and instances for the box-part mob models.
// A species (src/mobs/art/species/*.js) describes, per look, a list of parts in model pixels (16 per block; the mob
// stands on y = 0 and faces -z):
//   { n: name, p: parent name, at: [x, y, z] pivot in the parent's pivot space, box: [w, h, d], off: [x, y, z] box
//     centre from the pivot, rot: [x, y, z], paint(net, r, L), mat: 'base' | 'tint' | 'glass', role, ph, show(L) }
// A blueprint (species x variant x outfit) paints each part's net once into the shared atlas and builds one
// BoxGeometry per part with its UVs on that net; every mob of that look shares those geometries. An instance is a
// tree of groups and meshes over them with its own one material (two when it has a dyed or a see-through part), so
// the per-mob light and the hurt flash (src/entities.js render) never bleed between mobs. Variants swap geometries
// only (m.reskin), so a reloaded pet gets its coat back without rebuilding anything that hangs on the model.
import * as THREE from '../../../vendor/three.module.js';
import { Net, rng, hashStr } from './paint.js';
import { atlas, place, flush } from './atlas.js';
import { paintLook } from './look.js';
import { takeLook, hasLook, lookPending } from '../../mobpaint.js';

const BP = new Map();
// the blueprints' cost since the last read (the 'mob_art' system puts it in the tick budget report: mob_art.paint / .place / .geo)
export const ART_T = { paint: 0, place: 0, geo: 0, n: 0, painted: 0, inst: 0 };
const S = 1 / 16;
// uv of one box face corner from its position (see the net layout in paint.js)
function faceST(f, x, y, z, w, h, d) {
  switch (f) {
    case 0: return [(d / 2 - z) / d, (h / 2 - y) / h];   // +x
    case 1: return [(z + d / 2) / d, (h / 2 - y) / h];   // -x
    case 2: return [(w / 2 - x) / w, (d / 2 - z) / d];   // top
    case 3: return [(w / 2 - x) / w, (z + d / 2) / d];   // bottom
    case 4: return [(x + w / 2) / w, (h / 2 - y) / h];   // back (+z)
    default: return [(w / 2 - x) / w, (h / 2 - y) / h]; // front (-z)
  }
}
const FK = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
// one BoxGeometry per box size; a look's part copies its arrays (round 4: building a BoxGeometry per part was most of a
// prepainted look's cost, ~0.1 ms a part, 62 parts on a hollowstag). The same vertices, normals, index and uvs.
const BOXT = new Map();
function boxOf(W, H, D) {
  const k = W + ',' + H + ',' + D; let t = BOXT.get(k);
  if (!t) { t = new THREE.BoxGeometry(W, H, D); BOXT.set(k, t); if (BOXT.size > 4000) BOXT.delete(BOXT.keys().next().value); }
  const g = new THREE.BufferGeometry(), A = t.attributes;
  // the index, positions and normals are shared by every part of this size (nothing writes to a mob part's geometry and
  // none is disposed); only the uvs are the look's own
  g.setIndex(t.index); g.setAttribute('position', A.position); g.setAttribute('normal', A.normal);
  g.setAttribute('uv', new THREE.BufferAttribute(A.uv.array.slice(), 2));
  g.parameters = { ...t.parameters };   // (as on a BoxGeometry: width, height, depth)
  return g;
}
function boxGeo(w, h, d, net, at, size) {
  const g = boxOf(Math.max(w, 0.05) * S, Math.max(h, 0.05) * S, Math.max(d, 0.05) * S);
  const pos = g.attributes.position, uv = g.attributes.uv;
  const W = Math.max(w, 0.05) * S, H = Math.max(h, 0.05) * S, D = Math.max(d, 0.05) * S;
  for (let f = 0; f < 6; f++) {
    const F = net.f[FK[f]];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      const [s, t] = faceST(f, pos.getX(i), pos.getY(i), pos.getZ(i), W, H, D);
      const px = at.x + F.x + Math.round(s) * F.w, py = at.y + F.y + Math.round(t) * F.h;
      uv.setXY(i, px / size, 1 - py / size);
    }
  }
  g.clearGroups();
  return g;
}
// shelf-pack a look's part nets into one sheet; the species keeps the first layout and every look that matches it
function sheetLayout(sp, nets) {
  const key = nets.map(([, n]) => n.w + 'x' + n.h).join(',');
  if (sp.sheet) return sp.sheet.key === key ? sp.sheet : null;
  const W = Math.max(64, ...nets.map(([, n]) => n.w)), order = nets.map((x, i) => i).sort((a, b) => nets[b][1].h - nets[a][1].h);
  const pos = []; let x = 0, y = 0, rowH = 0;
  for (const i of order) { const n = nets[i][1]; if (x + n.w > W) { x = 0; y += rowH; rowH = 0; } pos[i] = [x, y]; x += n.w; rowH = Math.max(rowH, n.h); }
  return (sp.sheet = { key, pos, w: W, h: y + rowH });
}
function sheetOf(lay, nets) {
  const data = new Uint8ClampedArray(lay.w * lay.h * 4); let glow = null;
  nets.forEach(([, n], i) => {
    const [ox, oy] = lay.pos[i];
    for (let y = 0; y < n.h; y++) {
      data.set(n.data.subarray(y * n.w * 4, (y + 1) * n.w * 4), ((oy + y) * lay.w + ox) * 4);
      if (n.glow) { glow ||= new Uint8ClampedArray(lay.w * lay.h * 4); glow.set(n.glow.subarray(y * n.w * 4, (y + 1) * n.w * 4), ((oy + y) * lay.w + ox) * 4); }
    }
  });
  return { w: lay.w, h: lay.h, data, glow };
}
// the look and parts of one variant (and outfit), painted and built once
export function blueprint(sp, v, outfit = '', noFlush = false) {   // noFlush: warmStep uploads once a species is done
  const key = sp.id + ':' + v + ':' + outfit;
  let bp = BP.get(key);
  if (bp) return bp;
  // the nets painted by the mob paint worker when it has them (src/mobpaint.js), else painted here (the same painter)
  const t0 = performance.now(), pre = takeLook(key), { L, parts, nets } = paintLook(sp, v, outfit, pre);
  const geo = {}, vis = {}, t1 = performance.now();
  // one sheet per look, laid out the same for every look of the species: the batcher (batch.js) then draws every
  // look of a part with one geometry and a per-instance uv offset (the distance between the sheets)
  const lay = sheetLayout(sp, nets), origin = lay ? place(sheetOf(lay, nets)) : null, t2 = performance.now();
  ART_T.paint += t1 - t0; ART_T.place += t2 - t1; ART_T.n++; if (!pre) ART_T.painted++;
  for (let i = 0; i < nets.length; i++) {
    const [P, net] = nets[i];
    let at = origin ? { x: origin.x + lay.pos[i][0], y: origin.y + lay.pos[i][1] } : lay ? null : place(net);
    if (!at) { if (v || outfit) { bp = blueprint(sp, 0, sp.outfits ? sp.outfits[0] : ''); BP.set(key, bp); return bp; } console.warn('mob atlas full'); at = { x: 0, y: 0 }; }
    geo[P.n] = boxGeo(P.box[0], P.box[1], P.box[2], net, at, 2048);
    vis[P.n] = P.show ? !!P.show(L) : !P.hidden;
  }
  ART_T.geo += performance.now() - t2;
  if (!noFlush) flush();
  bp = { key, L, parts, geo, vis, v, outfit, origin, layKey: lay?.key };
  BP.set(key, bp);
  return bp;
}
// seed -> variant through a full avalanche (murmur3 fmix32), so neighbouring seeds land on unrelated looks
export function variantOf(sp, seed) {
  if ((sp.variants || 1) <= 1) return 0;
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) % sp.variants;
}
// paint every variant of a species at once (one upload instead of one per new coat seen)
export function warm(sp) { if (sp.warm) return; sp.warm = true; for (let v = 0; v < (sp.variants || 1); v++) blueprint(sp, v, sp.outfits ? sp.outfits[0] : ''); }
// round 4: a species' first mob builds only its own look (and variant 0, the sheet layout); the other looks are built
// by warmStep in the tick's spare budget (src/mobs/art/index.js system 'mob_art'), from the worker's nets, and the atlas
// is uploaded once when the species is done. Painting every coat in the first spawn's tick was up to 230 ms.
const WARMQ = [];
export const warmQueued = () => WARMQ.length;
function queueWarm(sp) { if (sp.warm || sp.warmQ) return; sp.warmQ = true; WARMQ.push({ sp, v: 0 }); }
// build queued looks until the deadline; a look the worker is still painting waits for it (at most a few seconds)
export function warmStep(deadline = Infinity) {
  let built = 0;
  while (WARMQ.length && performance.now() < deadline) {
    const q = WARMQ[0], sp = q.sp, o0 = sp.outfits ? sp.outfits[0] : '', n = sp.variants || 1;
    while (q.v < n && BP.has(sp.id + ':' + q.v + ':' + o0)) q.v++;
    if (q.v >= n) { WARMQ.shift(); sp.warm = true; flush(); continue; }
    const key = sp.id + ':' + q.v + ':' + o0;
    if (!hasLook(key) && lookPending() && (q.wait = (q.wait || 0) + 1) < 200) { WARMQ.push(WARMQ.shift()); if (WARMQ.length === 1 || WARMQ.every(x => !hasLook(x.sp.id + ':' + x.v + ':' + (x.sp.outfits ? x.sp.outfits[0] : '')))) break; continue; }
    blueprint(sp, q.v, o0, true); q.v++; built++;
  }
  return WARMQ.length > 0;
}

const ROLE_LIST = { leg: 'legs', arm: 'arms', wing: 'wings', tail: 'tails', ear: 'ears', fin: 'fins', tent: 'tents', gill: 'gills', wool: 'wool', jaw: 'jaws', head2: 'heads' };
export function instance(sp, seed = 0, outfit = '') {
  const tI = performance.now();
  blueprint(sp, 0, sp.outfits ? sp.outfits[0] : '');   // the species' sheet layout comes from variant 0 (as warm() did)
  const bp = blueprint(sp, variantOf(sp, seed), outfit || (sp.outfits ? sp.outfits[0] : ''));
  queueWarm(sp); flush();
  const a = atlas();
  const mats = {};
  const mat = kind => mats[kind] ||= (kind === 'glass'
    ? new THREE.MeshLambertMaterial({ map: a.tex, emissiveMap: a.glowTex, emissive: 0xffffff, transparent: true, depthWrite: false, alphaTest: 0.02 })
    : new THREE.MeshLambertMaterial({ map: a.tex, emissiveMap: a.glowTex, emissive: 0xffffff, alphaTest: 0.5 }));
  const root = new THREE.Group(), scaleG = new THREE.Group();
  root.rotation.order = 'YXZ';   // yaw in the world, then pitch and roll in the mob's own frame (sit, swim, climb, death)
  scaleG.scale.setScalar(sp.scale || 1);
  const m = { root, art: true, sp, skin: seed, outfit: bp.outfit, v: bp.v, parts: {}, meshes: {}, head: null, legs: [], arms: [], wings: [], tails: [], ears: [], fins: [], tents: [], gills: [], wool: [], jaws: [], heads: [], L: bp.L };
  // tint first: src/animals.js dyes root.children[0] (sheep wool); an invisible stand-in carries the shared tint material
  if (sp.tintFirst) { const proxy = new THREE.Mesh(new THREE.BufferGeometry(), mat('tint')); proxy.visible = false; root.add(proxy); }
  root.add(scaleG);
  for (const P of bp.parts) {
    const g = new THREE.Group(); g.name = P.n;
    g.position.set((P.at?.[0] || 0) * S, (P.at?.[1] || 0) * S, (P.at?.[2] || 0) * S);
    if (P.rot) g.rotation.set(P.rot[0] || 0, P.rot[1] || 0, P.rot[2] || 0);
    g.userData = { ph: P.ph || 0, k: P.k ?? 1, r0: g.rotation.clone(), p0: g.position.clone(), role: P.role, side: P.side || 0, axis: P.axis || 'x', h: P.box?.[1] || 0 };
    if (P.box) {
      const mesh = new THREE.Mesh(bp.geo[P.n], mat(P.mat || 'base'));
      if (P.off) mesh.position.set(P.off[0] * S, P.off[1] * S, P.off[2] * S);
      g.add(mesh); m.meshes[P.n] = mesh;
    }
    g.visible = bp.vis[P.n] ?? !P.hidden;
    (P.p ? m.parts[P.p] : scaleG).add(g);
    m.parts[P.n] = g;
    if (P.role === 'head') m.head ||= g;
    const list = ROLE_LIST[P.role]; if (list) m[list].push(g);
  }
  if (!m.head) { m.head = new THREE.Group(); scaleG.add(m.head); }
  m.body = m.meshes.body || null; m.inner = scaleG;
  const uvOff = b => { const b0 = blueprint(sp, 0, sp.outfits ? sp.outfits[0] : ''); m.baseBp = b0; return b.origin && b0.origin && b.layKey === b0.layKey ? [(b.origin.x - b0.origin.x) / 2048, -(b.origin.y - b0.origin.y) / 2048] : null; };
  m.uvOff = uvOff(bp);
  // leg length in blocks: the stride that keeps feet planted (anim.js)
  m.legLen = Math.max(0.12, (m.legs.reduce((a, l) => Math.max(a, l.userData.h), 0) || 6) * (sp.scale || 1) / 16);
  m.mats = mats;
  // swap to another variant / outfit: same shapes, other paint
  m.reskin = (seed2, outfit2 = m.outfit) => {
    const b2 = blueprint(sp, variantOf(sp, seed2), outfit2);
    for (const P of b2.parts) { const mesh = m.meshes[P.n]; if (mesh && b2.geo[P.n]) mesh.geometry = b2.geo[P.n]; if (m.parts[P.n]) m.parts[P.n].visible = b2.vis[P.n] ?? !P.hidden; }
    m.skin = seed2; m.outfit = b2.outfit; m.v = b2.v; m.L = b2.L; m.uvOff = uvOff(b2);
  };
  sp.post?.(m, bp.L);
  ART_T.inst += performance.now() - tI;
  return m;
}
