// More weather (Leif v0.53.59: "we should render thunder and clouds and have more weather and fog and lighting, strikes in
// the background"): bolts far off over the land (picture and late thunder only - they never hurt or burn anything), and
// foggy mornings and rare whole days of thick fog. The rules are pure (node tests); the bolt is a chain of small cubes.
import * as THREE from '../vendor/three.module.js';

export const FAR = { min: 90, max: 220, height: 90, storm: 1 / 130, rain: 1 / 1400, frames: 7, morning: 0.28, day: 0.07 };

// a jagged path from the cloud down to the ground, with one fork: cube centres relative to the foot of the bolt
export function boltPath(rnd = Math.random, height = FAR.height) {
  const out = [];
  const walk = (x, y, z, to, drift) => {
    while (y > to) {
      const nx = x + (rnd() - 0.5) * drift, nz = z + (rnd() - 0.5) * drift, ny = Math.max(to, y - 3 - rnd() * 6);
      const n = Math.ceil(Math.hypot(nx - x, ny - y, nz - z) / 1.2);
      for (let i = 0; i < n; i++) out.push([x + (nx - x) * i / n, y + (ny - y) * i / n, z + (nz - z) * i / n]);
      x = nx; y = ny; z = nz;
    }
  };
  walk(0, height, 0, 0, 9);
  const fork = out[Math.floor(out.length * (0.25 + rnd() * 0.3))];
  walk(fork[0], fork[1], fork[2], fork[1] * 0.55, 16);
  return out;
}

const hash = (a, b) => { let h = Math.imul((a | 0) ^ 0x2c1b3c6d, 0x297a2d39) ^ Math.imul((b | 0) + 0x5eed, 0x1b873593); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
// 0..1 fog for a world day and time of day (0 = sunrise): some mornings (before sunrise to mid-morning), rarely all day
export function fogFor(seed, day, time) {
  const t = ((time % 24000) + 24000) % 24000, d = t >= 21000 ? day + 1 : day, r = hash(seed, d), m = t >= 21000 ? t - 24000 : t;
  if (d > 0 && r < FAR.day) return 1;
  if (d <= 0 || r >= FAR.day + FAR.morning) return 0;   // the first morning is always clear
  return 0.7 * Math.max(0, Math.min(1, (m + 3000) / 2000, (4000 - m) / 2000));
}

let live = null;   // { mesh, left }
export function farTick(game, thunder, rain, onFlash, rnd = Math.random) {
  if (live && (--live.left <= 0 || live.game !== game)) { live.mesh.parent?.remove(live.mesh); live.mesh.dispose?.(); live = null; }
  else if (live) live.mesh.visible = live.left !== 4;   // one flicker
  const p = game.player;
  if (!p || live || rnd() >= (thunder ? FAR.storm : rain ? FAR.rain : 0)) return null;
  const a = rnd() * Math.PI * 2, d = FAR.min + rnd() * (FAR.max - FAR.min);
  const pos = { x: p.pos.x + Math.cos(a) * d, y: p.pos.y - 8, z: p.pos.z + Math.sin(a) * d };
  const h = game.gen?.col?.(Math.floor(pos.x), Math.floor(pos.z))?.h; if (Number.isFinite(h)) pos.y = h;   // the bolt's foot on that land
  onFlash(0.45 * (1 - d / (FAR.max * 1.5)));
  game.audio?.ambience?.thunder?.(pos, true);   // arrives later the farther it struck
  if (!game.scene?.add) return pos;
  const pts = boltPath(rnd);
  const mat = farTick.mat || (farTick.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.4, 4.2), fog: false }));
  const geo = farTick.geo || (farTick.geo = new THREE.BoxGeometry(0.9, 1.4, 0.9));
  const mesh = new THREE.InstancedMesh(geo, mat, pts.length), m = new THREE.Matrix4();
  pts.forEach((q, i) => mesh.setMatrixAt(i, m.makeTranslation(q[0], q[1], q[2])));
  mesh.position.set(pos.x, pos.y, pos.z); mesh.frustumCulled = false;
  game.scene.add(mesh); live = { mesh, left: FAR.frames, game };
  return pos;
}
