// WP7 experience orbs as entities: split into genre orb sizes, drift to the player within 8 blocks,
// merge with neighbours, picked up one every 2 ticks, despawn after 5 minutes. Pure step functions are
// exported for node tests; the system draws them with game.THREE at runtime.
import { system } from './registry.js';
import { BLOCKS } from './blocks.js';
import { orbColor, ORB_PICKUP_AGE, ORB_BOUNCE } from './balance.js';

export const ORB_SIZES = [2477, 1237, 617, 307, 149, 73, 37, 17, 7, 3, 1];
export const ATTRACT = 8, PICKUP = 1.2, MERGE = 0.6, LIFE = 6000, PICK_DELAY = 2;
export const PICKUP_HOOKS = [];   // (game, orbValue) -> value left; mending-style repair plugs in here (WP4)

export function splitXp(n) {
  const out = []; n = Math.max(0, Math.floor(n));
  for (const s of ORB_SIZES) while (n >= s) { out.push(s); n -= s; }
  return out;
}
export function makeOrb(x, y, z, value, rnd = Math.random) {
  return { x, y, z, vx: (rnd() - 0.5) * 0.2, vy: 0.2 + rnd() * 0.1, vz: (rnd() - 0.5) * 0.2, value, age: 0, mesh: null };
}
// merge orbs closer than MERGE (orders by list position; the earlier orb keeps the value)
export function mergeOrbs(orbs, r = MERGE) {
  for (let i = 0; i < orbs.length; i++) {
    const a = orbs[i]; if (!a || a.dead) continue;
    for (let j = i + 1; j < orbs.length; j++) {
      const b = orbs[j]; if (!b || b.dead) continue;
      if (Math.abs(a.x - b.x) < r && Math.abs(a.y - b.y) < r && Math.abs(a.z - b.z) < r) { a.value += b.value; a.age = Math.min(a.age, b.age); b.dead = true; }
    }
  }
  return orbs.filter(o => !o.dead);
}
// one tick of motion: gravity, ground (solid(x,y,z)), pull toward target {x,y,z} within ATTRACT
export function stepOrb(o, target, solid = () => false) {
  o.age++;
  const dx = target.x - o.x, dy = target.y + 0.6 - o.y, dz = target.z - o.z, d = Math.hypot(dx, dy, dz);
  if (target && d < ATTRACT && d > 0.001) { const f = (1 - d / ATTRACT) ** 2 * 0.1; o.vx += dx / d * f; o.vy += dy / d * f; o.vz += dz / d * f; }
  o.vy -= 0.03;
  const ny = o.y + o.vy;
  if (solid(Math.floor(o.x), Math.floor(ny - 0.1), Math.floor(o.z))) { o.vy = o.vy < -0.06 ? -o.vy * ORB_BOUNCE * 0.5 : 0; o.vx *= 0.7; o.vz *= 0.7; } else o.y = ny;   // a small hop off the ground
  o.x += o.vx; o.z += o.vz; o.vx *= 0.98; o.vz *= 0.98; o.vy *= 0.98;
  return d;
}
// tick a list of orbs against a collector { pos:{x,y,z}, addXp(v), pickCd }; returns the surviving orbs
export function tickOrbs(orbs, collector, solid, onPickup) {
  if (collector.pickCd > 0) collector.pickCd--;
  for (const o of orbs) {
    const d = stepOrb(o, collector.pos, solid);
    if (o.age > LIFE) { o.dead = true; continue; }
    if (d < PICKUP && o.age >= 0 && !collector.dead && !(collector.pickCd > 0)) {
      let v = o.value; for (const h of PICKUP_HOOKS) v = h(collector.game, v) ?? v;
      if (v > 0) collector.addXp(v);
      collector.pickCd = PICK_DELAY; o.dead = true; onPickup?.(o);
    }
  }
  return orbs.filter(o => !o.dead);
}

// ---------------------------------------------------------------- runtime
export const ORBS = [];
let geo = null, mat = null, group = null;
export function spawnXp(game, x, y, z, amount) {
  // orbs in the world fly a moment before they can be taken (age counts up from -ORB_PICKUP_AGE)
  for (const v of splitXp(amount)) { const o = makeOrb(x, y, z, v); o.age = -ORB_PICKUP_AGE; ORBS.push(o); }
}
function unmesh(o) { group?.remove(o.mesh); o.mesh.material?.dispose?.(); o.halo?.material?.dispose?.(); }
function orbMesh(game, o) {
  const T = game.THREE;
  if (!geo) { geo = new T.OctahedronGeometry(0.09, 0); mat = new T.SpriteMaterial({ color: 0xb8ff6a, transparent: true, opacity: 0.35, blending: T.AdditiveBlending, depthWrite: false }); }
  // unlit core with its own pulsing green-yellow colour, and a soft additive halo around it
  const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0xb8ff6a }));
  m.scale.setScalar(0.7 + Math.min(3, Math.log2(o.value + 1) * 0.35));
  const halo = new T.Sprite(mat.clone()); halo.scale.setScalar(0.42); m.add(halo); o.halo = halo;
  o.phase = Math.random() * 6.283;
  if (!group) { group = new T.Group(); game.scene.add(group); }
  group.add(m); return m;
}
system({
  name: 'wp7.xporbs',
  tick(game) {
    const w = game.world, p = game.player;
    if (!ORBS.length) { ORBS.dim = w.dim; return; }
    const solid = (x, y, z) => { const id = w.get(x, y, z); return id > 0 && !!BLOCKS[id]?.solid; };
    if (ORBS.dim !== w.dim) { for (const o of ORBS) if (o.mesh) unmesh(o); ORBS.length = 0; ORBS.dim = w.dim; return; }
    if (game.ticks % 10 === 0) { const keep = mergeOrbs(ORBS); for (const o of ORBS) if (o.dead && o.mesh) unmesh(o); ORBS.length = 0; ORBS.push(...keep); }
    const col = { pos: p.pos, addXp: v => p.addXp(v), get pickCd() { return p._orbCd || 0; }, set pickCd(v) { p._orbCd = v; }, dead: p.dead, game };
    const keep = tickOrbs(ORBS, col, solid);
    for (const o of ORBS) if (o.dead && o.mesh) unmesh(o);
    ORBS.length = 0; ORBS.push(...keep);
    if (!game.THREE) return;
    const t = game.ticks;
    for (const o of ORBS) {
      o.mesh ||= orbMesh(game, o);
      o.mesh.position.set(o.x, o.y + 0.15 + Math.sin((t + o.value) * 0.2) * 0.04, o.z); o.mesh.rotation.y = t * 0.1;
      const [r, g, b] = orbColor((t + o.phase * 10) / 2);   // classic colour cycle, each orb in its own phase
      o.mesh.material.color.setRGB(r, g, b); if (o.halo) { o.halo.material.color.setRGB(r, g, b); o.halo.material.opacity = 0.25 + 0.15 * Math.sin(t * 0.3 + o.phase); }
    }
  },
  load() { for (const o of ORBS) if (o.mesh) unmesh(o); ORBS.length = 0; },
});
