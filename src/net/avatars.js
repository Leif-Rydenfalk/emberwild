// Other players in a multiplayer world: pixel-art box people (head, body, arms, legs) in a colour
// picked from the name, with the name on a small pixel label above the head. Positions come from
// server snapshots (10 Hz) and are eased every frame.
import * as THREE from '../../vendor/three.module.js';

const hue = (name) => { let h = 7; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };
function tex(draw, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false; draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;   // HDR: painted skins decode to linear
  return t;
}
// 8x8 pixel cloth with a little noise so the boxes read as pixel art, not flat plastic
function cloth(hsl, seed) {
  let r = seed | 1; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  return tex((g) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const [h, s, l] = hsl; g.fillStyle = `hsl(${h},${s}%,${l - 6 + rnd() * 12}%)`; g.fillRect(x, y, 1, 1); } }, 8, 8);
}
function face(h) {
  return tex((g) => {
    g.fillStyle = '#c99a72'; g.fillRect(0, 0, 8, 8);
    g.fillStyle = `hsl(${h},35%,22%)`; g.fillRect(0, 0, 8, 2); g.fillRect(0, 2, 1, 2); g.fillRect(7, 2, 1, 2);
    g.fillStyle = '#fff'; g.fillRect(1, 4, 2, 1); g.fillRect(5, 4, 2, 1);
    g.fillStyle = '#2a3a8a'; g.fillRect(2, 4, 1, 1); g.fillRect(5, 4, 1, 1);
    g.fillStyle = '#7a4a32'; g.fillRect(3, 6, 2, 1);
  }, 8, 8);
}
function label(name) {
  const t = tex((g, w, h) => {
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, w, h);
    g.font = 'bold 12px ui-monospace, monospace'; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillStyle = '#3a2410'; g.fillText(name, w / 2 + 1, h / 2 + 1); g.fillStyle = '#ffe2b0'; g.fillText(name, w / 2, h / 2);
  }, Math.max(32, 8 * String(name).length + 12), 18);
  const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true }));
  m.scale.set(t.image.width / 40, t.image.height / 40, 1);
  return m;
}

// Many players: the NEAR nearest are full pixel-art figures with name labels (7 meshes each); everyone
// else is drawn by six InstancedMeshes (one per body part, colour per instance) - six draw calls
// whether 50 or 5000 players are in view.
const NEAR = 16;
const PARTS = [   // name, size, pivot (top of the part), colour source
  ['head', [0.5, 0.5, 0.5], [0, 1.8, 0], 'skin'], ['body', [0.5, 0.7, 0.28], [0, 1.3, 0], 'shirt'],
  ['armL', [0.22, 0.7, 0.22], [-0.36, 1.3, 0], 'shirt'], ['armR', [0.22, 0.7, 0.22], [0.36, 1.3, 0], 'shirt'],
  ['legL', [0.24, 0.6, 0.24], [-0.13, 0.6, 0], 'pants'], ['legR', [0.24, 0.6, 0.24], [0.13, 0.6, 0], 'pants'],
];
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _p = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();

export class Avatars {
  constructor(scene) { this.scene = scene; this.list = new Map(); this.inst = null; this.cap = 0; this.stats = { full: 0, instanced: 0 }; }
  ensureInstances(n) {
    if (this.inst && n <= this.cap) return;
    const cap = Math.max(256, 1 << Math.ceil(Math.log2(n + 1)));
    if (this.inst) for (const m of this.inst) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); m.dispose?.(); }
    this.inst = PARTS.map(([name, [w, h, d]]) => {
      const g = new THREE.BoxGeometry(w, h, d); g.translate(0, -h / 2, 0);
      const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff }), cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.name = 'avatars.' + name;
      m.setColorAt(0, _c.setRGB(1, 1, 1));
      this.scene.add(m);
      return m;
    });
    this.cap = cap;
  }
  add(id, name) {
    if (this.list.has(id)) return this.list.get(id);
    const h = hue(name);
    const a = { id, name, h, full: null, colors: { skin: new THREE.Color().setHSL(28 / 360, 0.45, 0.62), shirt: new THREE.Color().setHSL(h / 360, 0.55, 0.45), pants: new THREE.Color().setHSL(((h + 200) % 360) / 360, 0.35, 0.28) },
      pos: new THREE.Vector3(), target: new THREE.Vector3(), yaw: 0, tyaw: 0, pitch: 0, walk: 0, sw: 0, flags: 0, swing: 0, fresh: true, d2: 0 };
    this.list.set(id, a);
    return a;
  }
  // the detailed figure, built when a player comes near
  build(a) {
    const h = a.h, shirt = cloth([h, 55, 45], h), pants = cloth([(h + 200) % 360, 35, 28], h + 1), skin = cloth([28, 45, 62], 3);
    const mat = (t) => new THREE.MeshLambertMaterial({ map: t });
    const box = (w, hh, d, m, y) => { const g = new THREE.BoxGeometry(w, hh, d); g.translate(0, -hh / 2, 0); const o = new THREE.Mesh(g, m); o.position.y = y; return o; };
    const root = new THREE.Group();
    const headMats = [mat(skin), mat(skin), mat(skin), mat(skin), mat(skin), mat(face(h))];   // index 5 = -z: the way a player looks at yaw 0
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), headMats); head.position.y = 1.55;
    const body = box(0.5, 0.7, 0.28, mat(shirt), 1.3);
    const armL = box(0.22, 0.7, 0.22, mat(shirt), 1.3), armR = box(0.22, 0.7, 0.22, mat(shirt), 1.3);
    armL.position.x = -0.36; armR.position.x = 0.36;
    const legL = box(0.24, 0.6, 0.24, mat(pants), 0.6), legR = box(0.24, 0.6, 0.24, mat(pants), 0.6);
    legL.position.x = -0.13; legR.position.x = 0.13;
    const tag = label(a.name); tag.position.y = 2.15;
    root.add(head, body, armL, armR, legL, legR, tag);
    this.scene.add(root);
    a.full = { root, head, armL, armR, legL, legR, body };
  }
  unbuild(a) { if (!a.full) return; this.scene.remove(a.full.root); a.full.root.traverse(o => { o.geometry?.dispose(); [].concat(o.material || []).forEach(m => { m.map?.dispose(); m.dispose(); }); }); a.full = null; }
  update(id, s) {
    const a = this.list.get(id); if (!a) return;
    a.target.set(s.x, s.y, s.z); a.tyaw = s.yaw; a.pitch = s.pitch; a.flags = s.flags;
    if (a.fresh) { a.pos.copy(a.target); a.yaw = a.tyaw; a.fresh = false; }
    if (s.flags & 64) a.swing = 6;
  }
  remove(id) { const a = this.list.get(id); if (!a) return; this.unbuild(a); this.list.delete(id); }
  clear() { for (const id of [...this.list.keys()]) this.remove(id); }
  // every frame: ease towards the last snapshot, swing the limbs by the distance walked; nearest get
  // the detailed figure, the rest one instance per part
  render(dt, cam) {
    const k = Math.min(1, dt * 12), n = this.list.size;
    const order = [];
    for (const a of this.list.values()) {
      const bx = a.pos.x, bz = a.pos.z;
      a.pos.lerp(a.target, k);
      let dy = a.tyaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * k;
      const moved = Math.hypot(a.pos.x - bx, a.pos.z - bz);
      a.walk += moved * 2.4;
      a.sw = Math.sin(a.walk) * Math.min(1, moved / Math.max(dt, 1e-3) / 4);
      if (a.swing > 0) a.swing -= dt * 20;
      a.d2 = cam ? a.pos.distanceToSquared(cam) : 0;
      order.push(a);
    }
    if (n > NEAR) order.sort((x, y) => x.d2 - y.d2);
    let far = 0;
    if (n > NEAR) this.ensureInstances(n - NEAR);
    for (let i = 0; i < order.length; i++) {
      const a = order[i], near = i < NEAR;
      if (near) { if (!a.full) this.build(a); this.pose(a); }
      else { if (a.full) this.unbuild(a); this.instance(a, far++); }
    }
    if (this.inst) for (const m of this.inst) { m.count = far; if (far) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
    this.stats.full = Math.min(n, NEAR); this.stats.instanced = far;
  }
  pose(a) {
    const f = a.full, sw = a.sw;
    f.root.position.copy(a.pos); f.root.rotation.y = a.yaw;
    f.root.scale.y = a.flags & 16 ? 0.9 : 1;
    f.head.rotation.x = -a.pitch;
    f.legL.rotation.x = sw * 0.8; f.legR.rotation.x = -sw * 0.8;
    f.armL.rotation.x = -sw * 0.6; f.armR.rotation.x = sw * 0.6;
    if (a.swing > 0) f.armR.rotation.x = -1.4 + (6 - a.swing) * 0.2;
    f.body.material.emissive?.setRGB((a.flags & 3) ? 0.5 : 0, 0, 0);
    f.root.rotation.z = a.flags & 2 ? Math.PI / 2 : 0;
  }
  instance(a, i) {
    _q.setFromEuler(_e.set(0, a.yaw, a.flags & 2 ? Math.PI / 2 : 0, 'YXZ'));
    _r.compose(a.pos, _q, _v.set(1, a.flags & 16 ? 0.9 : 1, 1));
    const rot = [-a.pitch, 0, -a.sw * 0.6, a.swing > 0 ? -1.4 + (6 - a.swing) * 0.2 : a.sw * 0.6, a.sw * 0.8, -a.sw * 0.8];
    for (let p = 0; p < 6; p++) {
      const [, , piv, col] = PARTS[p], m = this.inst[p];
      _p.compose(_v.set(piv[0], piv[1] - (p === 0 ? 0.25 : 0), piv[2]), _q.setFromEuler(_e.set(rot[p], 0, 0)), _one);
      if (p === 0) _p.multiply(_m.makeTranslation(0, 0.25, 0));   // the head turns about its centre
      m.setMatrixAt(i, _m.multiplyMatrices(_r, _p));
      m.setColorAt(i, (a.flags & 3) && col === 'shirt' ? _c.setRGB(0.9, 0.2, 0.2) : a.colors[col]);
    }
  }
}
