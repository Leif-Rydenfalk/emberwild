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
