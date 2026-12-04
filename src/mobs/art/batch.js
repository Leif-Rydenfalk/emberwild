// Instanced mob drawing: every part of every art mob is drawn through one InstancedMesh per (species, part, see-
// through), whatever its look: the look is a per-instance uv offset into the atlas (rig.js lays every look of a
// species out as the same sheet), the light, dye and hurt flash are the per-instance colour (the mob's own material
// colour, which the light pass in entities.js already sets). So 150+ mobs of a few kinds cost a few hundred draws
// instead of thousands, with one shared material. The per-mob part tree stays for animation and for whatever other
// systems hang on it (gear, collars, scars): those extras still draw normally; only the art meshes are hidden.
// A mob that needs its own material (a mirror image's glow, the death fade) is drawn the old way that frame.
import * as THREE from '../../../vendor/three.module.js';
import { atlas } from './atlas.js';

const patch = sh => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nattribute vec2 uvOff;')
    .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv += uvOff;\n#endif\n#ifdef USE_EMISSIVEMAP\nvEmissiveMapUv += uvOff;\n#endif');
};
let MATS = null;
function mats() {
  if (MATS) return MATS;
  const a = atlas();
  const base = new THREE.MeshLambertMaterial({ map: a.tex, emissiveMap: a.glowTex, emissive: 0xffffff, alphaTest: 0.5 });
  const glass = new THREE.MeshLambertMaterial({ map: a.tex, emissiveMap: a.glowTex, emissive: 0xffffff, transparent: true, depthWrite: false, alphaTest: 0.02 });
  for (const m of [base, glass]) { m.onBeforeCompile = patch; m.customProgramCacheKey = () => 'mobUvOff'; }
  return (MATS = { base, glass });
}
const M4 = new THREE.Matrix4(), INV = new THREE.Matrix4(), _PV = new THREE.Matrix4(), _FR = new THREE.Frustum(), _SPH = new THREE.Sphere();
function chainVisible(o, stop) { for (; o && o !== stop; o = o.parent) if (!o.visible) return false; return !stop || stop.visible; }

export class MobBatch {
  constructor(group) { this.group = group; this.b = new Map(); this.draws = 0; this.instances = 0; this.visMobs = 0; }
  batch(key, geo, glass) {
    let b = this.b.get(key);
    if (b && b.n < b.cap) return b;
    const cap = b ? b.cap * 2 : 16;
    const g = geo.clone();
    const off = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2); off.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('uvOff', off);
    const im = new THREE.InstancedMesh(g, glass ? mats().glass : mats().base, cap);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.count = 0;
    im.setColorAt(0, new THREE.Color(1, 1, 1));
    if (glass) im.renderOrder = 2;
    const nb = { im, off, cap, n: b ? b.n : 0 };
    if (b) {   // grow: carry what was written this frame
      nb.im.instanceMatrix.array.set(b.im.instanceMatrix.array); nb.im.instanceColor.array.set(b.im.instanceColor.array); off.array.set(b.off.array);
      this.group.remove(b.im); b.im.geometry.dispose(); b.im.dispose();
    }
    this.group.add(im); this.b.set(key, nb);
    return nb;
  }
  // hide or show a mob's own art meshes
  static own(m, on) { for (const n in m.meshes) m.meshes[n].visible = on; m.batched = !on; }
  update(list, cam = null) {
    for (const b of this.b.values()) b.n = 0;
    this.group.updateMatrixWorld(); INV.copy(this.group.matrixWorld).invert();
    const cull = !!(cam && cam.projectionMatrix && cam.matrixWorldInverse);
    if (cull) _FR.setFromProjectionMatrix(_PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    let inst = 0, visMobs = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i], m = e.model; if (!m?.art) continue;
      const solo = m.noBatch || m.dying || !m.uvOff || !m.baseBp;
      if (solo) { if (m.batched) MobBatch.own(m, true); continue; }
      if (!m.batched) MobBatch.own(m, false);
      if (!e.mesh.visible) continue;
      if (cull) {
        const p = e.mesh.position, hh = (e.h || 1) * 0.5;
        _SPH.center.set(p.x, p.y + hh, p.z);
        _SPH.radius = Math.max(e.w || 1, e.h || 1) * 1.5 + 2.5;
        if (!_FR.intersectsSphere(_SPH)) continue;
      }
      visMobs++;
      e.mesh.updateMatrixWorld(true);
      const spId = m.sp.id, uvx = m.uvOff[0], uvy = m.uvOff[1], geos = m.baseBp.geo;
      for (const n in m.meshes) {
        const mesh = m.meshes[n];
        if (!chainVisible(mesh.parent, e.mesh.parent)) continue;
        const glass = mesh.material.transparent, geo = geos[n]; if (!geo) continue;
        const bk = mesh.userData._ewBk || (mesh.userData._ewBk = spId + '|' + n + (glass ? '|g' : ''));
        const b = this.batch(bk, geo, glass);
        M4.multiplyMatrices(INV, mesh.matrixWorld);
        b.im.setMatrixAt(b.n, M4); b.im.setColorAt(b.n, mesh.material.color); b.off.setXY(b.n, uvx, uvy);
        b.n++; inst++;
      }
    }
    let draws = 0;
    for (const b of this.b.values()) {
      b.im.count = b.n; b.im.visible = b.n > 0; if (!b.n) continue;
      draws++;
      const im = b.im.instanceMatrix, ic = b.im.instanceColor, of = b.off;
      im.clearUpdateRanges?.(); im.addUpdateRange?.(0, b.n * 16); im.needsUpdate = true;
      if (ic) { ic.clearUpdateRanges?.(); ic.addUpdateRange?.(0, b.n * 3); ic.needsUpdate = true; }
      of.clearUpdateRanges?.(); of.addUpdateRange?.(0, b.n * 2); of.needsUpdate = true;
    }
    this.draws = draws; this.instances = inst; this.visMobs = visMobs;
  }
  // stop batching (e.g. ?nobatch): give every mob its own meshes back
  clear(list) { for (const e of list) if (e.model?.batched) MobBatch.own(e.model, true); for (const b of this.b.values()) { this.group.remove(b.im); b.im.geometry.dispose(); } this.b.clear(); }
}

// shader warm-up (src/warmup.js, round 11): the two batch programs (instanced, instance colour, uvOff) compiled behind the
// loading screen; a QA flight compiled them mid-play when the first art mob came into view (158 and 277 ms frames)
export function warmMeshes(geo) {
  const out = [];
  for (const glass of [false, true]) {
    const g = geo.clone(); g.setAttribute('uvOff', new THREE.InstancedBufferAttribute(new Float32Array(2), 2));
    const im = new THREE.InstancedMesh(g, glass ? mats().glass : mats().base, 1); im.setColorAt(0, new THREE.Color(1, 1, 1)); im.frustumCulled = false;
    out.push(im);
  }
  return out;
}
