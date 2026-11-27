// Other players in a multiplayer world: pixel-art box people (head, body, arms, legs) in a colour
// picked from the name, with the name on a small pixel label above the head. Positions come from
// server snapshots (10 Hz) and are eased every frame.
import * as THREE from '../../vendor/three.module.js';

const hue = (name) => { let h = 7; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };
function tex(draw, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false; draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.LinearSRGBColorSpace;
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

export class Avatars {
  constructor(scene) { this.scene = scene; this.list = new Map(); }
  add(id, name) {
    if (this.list.has(id)) return this.list.get(id);
    const h = hue(name), shirt = cloth([h, 55, 45], h), pants = cloth([(h + 200) % 360, 35, 28], h + 1), skin = cloth([28, 45, 62], 3);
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
    const tag = label(name); tag.position.y = 2.15;
    root.add(head, body, armL, armR, legL, legR, tag);
    this.scene.add(root);
    const a = { id, name, root, head, armL, armR, legL, legR, body, pos: new THREE.Vector3(), target: new THREE.Vector3(), yaw: 0, tyaw: 0, pitch: 0, walk: 0, flags: 0, swing: 0, fresh: true };
    this.list.set(id, a);
    return a;
  }
  update(id, s) {
    const a = this.list.get(id); if (!a) return;
    a.target.set(s.x, s.y, s.z); a.tyaw = s.yaw; a.pitch = s.pitch; a.flags = s.flags;
    if (a.fresh) { a.pos.copy(a.target); a.yaw = a.tyaw; a.fresh = false; }
    if (s.flags & 64) a.swing = 6;
  }
  remove(id) { const a = this.list.get(id); if (!a) return; this.scene.remove(a.root); a.root.traverse(o => { o.geometry?.dispose(); [].concat(o.material || []).forEach(m => { m.map?.dispose(); m.dispose(); }); }); this.list.delete(id); }
  clear() { for (const id of [...this.list.keys()]) this.remove(id); }
  // every frame: ease towards the last snapshot, swing the limbs by the distance walked
  render(dt) {
    const k = Math.min(1, dt * 12);
    for (const a of this.list.values()) {
      const before = a.pos.clone();
      a.pos.lerp(a.target, k);
      let dy = a.tyaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * k;
      const moved = Math.hypot(a.pos.x - before.x, a.pos.z - before.z);
      a.walk += moved * 2.4;
      const sw = Math.sin(a.walk) * Math.min(1, moved / Math.max(dt, 1e-3) / 4);
      const sneak = a.flags & 16;
      a.root.position.copy(a.pos); a.root.rotation.y = a.yaw;
      a.root.scale.y = sneak ? 0.9 : 1;
      a.head.rotation.x = -a.pitch;
      a.legL.rotation.x = sw * 0.8; a.legR.rotation.x = -sw * 0.8;
      a.armL.rotation.x = -sw * 0.6; a.armR.rotation.x = sw * 0.6;
      if (a.swing > 0) { a.armR.rotation.x = -1.4 + (6 - a.swing) * 0.2; a.swing -= dt * 20; }
      const red = (a.flags & 1) || (a.flags & 2);
      a.body.material.emissive?.setRGB(red ? 0.5 : 0, 0, 0);
      a.root.rotation.z = a.flags & 2 ? Math.PI / 2 : 0;
    }
  }
}
