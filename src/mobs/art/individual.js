// Individuals on the model (e.ind from src/mobs/individual.js): applied once when the record appears or changes.
// traits: strong -> a bulkier body, swift -> leaner and longer-legged; old -> a greyer, duller coat (the light pass
// multiplies the base colour); young -> a touch smaller. scars: torn_ear (one ear gone), broken_horn (one horn
// snapped short), torn_wing (one wing ragged and short), scarred_eye (a pale scar across one eye), scarred (a scar
// down the flank), missing_armor (helm, crest or hood gone). The limp is in the walk cycle (anim.js).
import * as THREE from '../../../vendor/three.module.js';

const SCAR = new THREE.Color('#d8a49a');
function scarMesh(on, w, h, d, x, y, z, rz = 0) {
  if (!on?.geometry) return null;
  on.geometry.computeBoundingBox?.();
  const bb = on.geometry.boundingBox; if (!bb) return null;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w / 16, h / 16, d / 16), new THREE.MeshLambertMaterial({ color: SCAR }));
  // on the part's group, beside its (possibly instanced, so hidden) box mesh
  mesh.position.set(x(bb) + on.position.x, y(bb) + on.position.y, z(bb) + on.position.z); mesh.rotation.z = rz;
  mesh.userData.scar = true; (on.parent || on).add(mesh);
  return mesh;
}
// size range the individual record should roll its `size` in (src/mobs/individual.js owns the roll, the stats and
// the hitbox; the model only reads e.ind.size): spiders vary most (Leif: "many different sizes")
export const SIZE_RANGE = { crawler: [0.6, 1.8], vein_crawler: [0.6, 1.5], glow_crawler: [0.6, 1.6], default: [0.9, 1.12], boss: [1, 1] };
const hash = (a, b) => { let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x27d4eb2d); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const hideOne = (m, names) => { for (const n of names) if (m.parts[n]) { m.parts[n].visible = false; return n; } return null; };
export function applyLook(e, m) {
  const I = e.ind; if (!I) return;
  const traits = I.traits || [], defects = I.defects || [], scars = I.scars || [];
  const sp = m.sp, s = sp.scale || 1, inner = m.inner;
  // build
  let sx = 1, sy = 1;
  if (traits.includes('strong')) { sx *= 1.09; sy *= 1.03; }
  if (traits.includes('swift')) { sx *= 0.92; sy *= 1.04; }
  if (I.age === 'young') { sx *= 0.92; sy *= 0.92; }
  const size = I.size ?? 1;   // the record's size (stats and hitbox follow it there)
  inner.scale.set(s * sx * size, s * sy * size, s * (sx + 1) / 2 * size);
  // proportions from the individual's own seed: leg length, head size, horn and tusk length
  const seed = I.seed ?? e.skin ?? 0, q = n => hash(seed, n);
  const legK = 0.88 + q(1) * 0.26, headK = 0.9 + q(2) * 0.2, hornK = 0.75 + q(3) * 0.55;
  for (const l of m.legs) { if (l.userData.axis === 'y') l.scale.x = legK * 1.1; else l.scale.y = legK; }
  // shorter legs lower the body onto them, longer ones lift it (feet stay on the ground)
  m.legOff = m.legs.length && m.legs[0].userData.axis !== 'y' ? (legK - 1) * (m.legLen || 0) * size * sy : 0;
  if (m.head && !(e.age < 0)) m.head.userData.size = headK;
  for (const n in m.parts) if (/^(horn|ant|tusk)/.test(n) && !/2|3$/.test(n)) m.parts[n].scale.setScalar(hornK);
  m.legK = legK;
  // old: greyer, duller
  if (defects.includes('old') || I.age === 'old') for (const k in m.mats) {
    const mm = m.mats[k]; const b = mm.userData.base || (mm.userData.base = mm.color.clone());
    const l = (b.r + b.g + b.b) / 3; b.setRGB((b.r * 0.55 + l * 0.45) * 0.86, (b.g * 0.55 + l * 0.45) * 0.86, (b.b * 0.55 + l * 0.45) * 0.9);
    e.shade = -1;
  }
  // scars
  for (const sc of scars) {
    if (sc === 'torn_ear') { if (m.ears.length) m.ears[0].visible = false; }
    else if (sc === 'broken_horn') hideOne(m, ['hornL2', 'antL2', 'antL3', 'hornL', 'tuskL', 'hornR2']);
    else if (sc === 'torn_wing') { const w = m.wings[m.wings.length - 1]; if (w) { w.scale.set(0.62, 1, 0.8); for (const c of w.children) if (c.userData?.role === 'wing2') c.visible = false; } }
    else if (sc === 'missing_armor') hideOne(m, ['helm', 'crest', 'plume', 'hood', 'cap']);
    else if (sc === 'scarred_eye') scarMesh(m.meshes.head, 1, 4, 0.4, bb => (bb.max.x + bb.min.x) / 2 + (bb.max.x - bb.min.x) * 0.22, bb => (bb.max.y + bb.min.y) / 2 + (bb.max.y - bb.min.y) * 0.08, bb => bb.min.z - 0.01, 0.25);
    else if (sc === 'scarred') scarMesh(m.meshes.body, 0.4, 1, 5, bb => bb.max.x + 0.01, bb => (bb.max.y + bb.min.y) / 2 + 0.02, bb => (bb.max.z + bb.min.z) / 2, 0);
  }
  m.limp = defects.includes('limp');
}

// elites (src/systems/parity/bestiary.js: rare named champions): a bronze-gold crown of five points on the head, every
// glowing pixel (eyes, embers, cores) burning warm and brighter, and a pennant on the back of the ones with arms.
// Drawn with their own materials (not instanced) so the glow stays theirs.
const GOLD = new THREE.Color('#e8b84a'), CROWN = new THREE.Color('#d8a838');
export function applyElite(e, m) {
  m.noBatch = true;
  for (const k in m.mats) { const mm = m.mats[k]; mm.emissive.copy(new THREE.Color('#ffd890')); mm.emissiveIntensity = 1.8; }
  const head = m.meshes.head || m.meshes.body; if (!head) return;
  head.geometry.computeBoundingBox(); const bb = head.geometry.boundingBox;
  const host = head.parent || head, gold = new THREE.MeshLambertMaterial({ color: CROWN, emissive: GOLD, emissiveIntensity: 0.25 });
  const w = bb.max.x - bb.min.x, d = bb.max.z - bb.min.z, top = bb.max.y + head.position.y, cx = head.position.x, cz = head.position.z + (bb.max.z + bb.min.z) / 2;
  const crown = new THREE.Group(); crown.userData.elite = true;
  const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 1.5 / 16, d + 0.06), gold); crown.add(band);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2, sp = new THREE.Mesh(new THREE.BoxGeometry(1 / 16, 2.5 / 16, 1 / 16), gold); sp.position.set(Math.cos(a) * w / 2.2, 1.8 / 16, Math.sin(a) * d / 2.2); crown.add(sp); }
  const gem = new THREE.Mesh(new THREE.BoxGeometry(1.2 / 16, 1.2 / 16, 0.4 / 16), new THREE.MeshLambertMaterial({ color: '#c83030', emissive: '#ff4030', emissiveIntensity: 0.8 })); gem.position.set(0, 0, -(d / 2 + 0.035)); crown.add(gem);
  crown.position.set(cx, top + 0.04, cz); host.add(crown); m.crown = crown;
  if (m.arms.length === 2 && m.parts.body) {   // a champion's pennant on the back
    const pole = new THREE.Mesh(new THREE.BoxGeometry(1 / 16, 22 / 16, 1 / 16), new THREE.MeshLambertMaterial({ color: '#5a4030' }));
    const flag = new THREE.Mesh(new THREE.BoxGeometry(7 / 16, 9 / 16, 0.5 / 16), new THREE.MeshLambertMaterial({ color: '#8a1a1a', emissive: GOLD, emissiveIntensity: 0.05 }));
    const trim = new THREE.Mesh(new THREE.BoxGeometry(7.2 / 16, 1 / 16, 0.6 / 16), gold);
    pole.position.set(0, 14 / 16, 3 / 16); flag.position.set(-3.5 / 16, 20 / 16, 3 / 16); trim.position.set(-3.5 / 16, 15.5 / 16, 3 / 16);
    for (const o of [pole, flag, trim]) m.parts.body.add(o);
  }
}

// ---- evil places (src/magic/aura.js bold(): e.evilK 0..1 from the power system). Leif: "the monsters deadly or
// feel deadly and powerful": the glow layer (eyes, embers, cores) burns brighter in the realm's colour, the build grows
// up to +15%, the skin darkens toward a corrupted tint, and a faint dark aura drifts off the body (anim.js). Drawn on
// their own (noBatch) while evil: the batch shares one material.
const EVIL_GLOW = { 0: '#ff3a24', 1: '#ffb030', 2: '#c070ff' }, EVIL_TINT = { 0: '#2a0a14', 1: '#3a1008', 2: '#140a24' };
const WHITE = new THREE.Color('#ffffff');
export function applyEvil(e, m, k, dim = 0) {
  k = Math.max(0, Math.min(1, k || 0));
  const glow = new THREE.Color(EVIL_GLOW[dim] || EVIL_GLOW[0]), tint = new THREE.Color(EVIL_TINT[dim] || EVIL_TINT[0]);
  if (!e.elite) m.noBatch = k > 0;
  for (const key in m.mats) {
    const mm = m.mats[key];
    if (!e.elite) { mm.emissive.copy(WHITE).lerp(glow, k * 0.8); mm.emissiveIntensity = 1 + k * 1.6; }
    const b0 = mm.userData.base0 || (mm.userData.base0 = (mm.userData.base || mm.color).clone());
    mm.userData.base = b0.clone().lerp(tint, k * 0.45);
  }
  e.shade = -1;   // the light pass (src/entities.js) re-reads the base colour
  const f = 1 + 0.15 * k, was = m.evilS || 1;
  if (m.inner && Math.abs(f - was) > 1e-3) { m.inner.scale.multiplyScalar(f / was); m.evilS = f; }
  m.evilK = k;
  return k;
}
