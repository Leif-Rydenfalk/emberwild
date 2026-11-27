// Thrown things that carry a player's stack (spears, rift pearls). The stack is never lost: it lands as a
// dropped item with every field, comes back to the thrower (Homing), or, if the flight ends anywhere strange
// (unloaded ground, the void, a save mid-flight, a realm change), it goes straight back into the inventory.
import { BLOCKS } from '../../blocks.js';
import { system, HOOKS } from '../../registry.js';

export const THROWN = [];   // { kind, stack, pos{x,y,z}, vel{x,y,z}, grav, age, dim, onMob(g, t, e) -> 'drop'|'return'|'gone', onBlock(g, t, hit) -> same, back?: speed }
let pendingReturn = [];     // stacks restored on load

export function lookDir(p) { const cp = Math.cos(p.pitch || 0); return { x: -Math.sin(p.yaw) * cp, y: Math.sin(p.pitch || 0), z: -Math.cos(p.yaw) * cp }; }

export function returnStack(g, st) {
  if (!st) return;
  const p = g.player, { id, n, ...extra } = st;
  const left = p.give(id, n, Object.keys(extra).length ? extra : undefined);
  if (left > 0 && !g.stash?.([{ ...extra, id, n: left }])) g.entities.dropItem(id, left, p.pos.x, p.pos.y + 0.5, p.pos.z, Object.keys(extra).length ? extra : null);
}

export function throwThing(g, o) {
  const p = g.player, d = lookDir(p);
  const t = Object.assign({ pos: { x: p.pos.x + d.x * 0.4, y: p.pos.y + p.eye - 0.1, z: p.pos.z + d.z * 0.4 }, vel: { x: d.x * o.speed, y: d.y * o.speed, z: d.z * o.speed }, grav: 0.05, age: 0, dim: g.world.dim }, o);
  if (g.THREE && o.mesh !== false) {
    const T = g.THREE, m = new T.Mesh(o.geom ? o.geom(T) : new T.BoxGeometry(0.08, 0.08, 0.9), new T.MeshLambertMaterial({ color: o.color ?? 0x50a0a0 }));
    m.position.set(t.pos.x, t.pos.y, t.pos.z); g.scene.add(m); t.mesh = m;
  }
  THROWN.push(t);
  return t;
}
function remove(g, t) { const i = THROWN.indexOf(t); if (i >= 0) THROWN.splice(i, 1); if (t.mesh) { g.scene.remove(t.mesh); t.mesh.geometry?.dispose(); } }
function finish(g, t, how) {
  if (how === 'drop' && t.stack) { const { id, n, ...extra } = t.stack; g.entities.dropItem(id, n, t.pos.x, t.pos.y + 0.2, t.pos.z, Object.keys(extra).length ? extra : null); t.stack = null; }
  if (how === 'return') { t.back = t.back || 0.5; t.noclip = true; return; }
  if (how === 'give') { returnStack(g, t.stack); t.stack = null; }
  remove(g, t);
}
const solidAt = (w, x, y, z) => { const b = w.get(x, y, z); return b < 0 ? -1 : b > 0 && BLOCKS[b]?.solid && !BLOCKS[b]?.liquid ? 1 : 0; };

export function tickThrown(g) {
  const w = g.world, p = g.player;
  for (const t of [...THROWN]) {
    t.age++;
    if (t.dim !== w.dim || t.age > 1200 || t.pos.y < -2048) { finish(g, t, 'give'); continue; }
    if (t.back) {   // flying home through anything
      const dx = p.pos.x - t.pos.x, dy = p.pos.y + 1 - t.pos.y, dz = p.pos.z - t.pos.z, l = Math.hypot(dx, dy, dz) || 1;
      if (l < 1.5) { g.audio?.play?.('pop'); finish(g, t, 'give'); continue; }
      const s = Math.min(l, t.back); t.pos.x += dx / l * s; t.pos.y += dy / l * s; t.pos.z += dz / l * s;
    } else if (!t.stuck) {
      const steps = Math.max(1, Math.ceil(Math.hypot(t.vel.x, t.vel.y, t.vel.z) / 0.25));
      let done = false;
      for (let i = 0; i < steps && !done; i++) {
        const nx = t.pos.x + t.vel.x / steps, ny = t.pos.y + t.vel.y / steps, nz = t.pos.z + t.vel.z / steps;
        for (const e of g.entities.list) {
          if (e.dead || t.hitSet?.has(e)) continue;
          const hw = (e.w || 0.6) / 2 + 0.15;
          if (Math.abs(nx - e.pos.x) < hw && Math.abs(nz - e.pos.z) < hw && ny > e.pos.y - 0.1 && ny < e.pos.y + (e.h || 1.8) + 0.1) {
            (t.hitSet ||= new Set()).add(e);
            const how = t.onMob ? t.onMob(g, t, e) : 'drop';
            if (how) { t.pos.x = nx; t.pos.y = ny; t.pos.z = nz; if (how === 'fall') { t.vel.x *= -0.1; t.vel.z *= -0.1; t.vel.y = 0; } else finish(g, t, how); done = true; break; }
          }
        }
        if (done) break;
        const s = solidAt(w, nx, ny, nz);
        if (s !== 0) {
          const how = s < 0 ? 'give' : (t.onBlock ? t.onBlock(g, t, { x: Math.floor(nx), y: Math.floor(ny), z: Math.floor(nz) }) : 'drop');
          if (how === 'stick') { t.stuck = true; } else finish(g, t, how);
          done = true; break;
        }
        t.pos.x = nx; t.pos.y = ny; t.pos.z = nz;
      }
      if (!THROWN.includes(t)) continue;
      t.vel.y -= t.grav; t.vel.x *= 0.99; t.vel.y *= 0.99; t.vel.z *= 0.99;
    } else if (t.homing) { t.back = t.homing; }
    if (t.stuck && !t.homing && t.stack && t.age > 2) finish(g, t, 'drop');   // a plain spear in the ground becomes the item
    if (t.mesh) { t.mesh.position.set(t.pos.x, t.pos.y, t.pos.z); if (!t.back) t.mesh.lookAt(t.pos.x + t.vel.x, t.pos.y + t.vel.y, t.pos.z + t.vel.z); }
  }
}

system({
  name: 'parity_thrown',
  tick(g) {
    if (pendingReturn.length && g.player && !g.player.frozen) { for (const st of pendingReturn) returnStack(g, st); pendingReturn = []; }
    if (THROWN.length) tickThrown(g);
  },
  // a save mid-flight keeps the stacks: they come back to the inventory on load
  save() { return { back: [...pendingReturn, ...THROWN.filter(t => t.stack).map(t => t.stack)] }; },
  load(o) { for (const t of [...THROWN]) if (t.mesh) t.mesh.parent?.remove(t.mesh); THROWN.length = 0; pendingReturn = (o?.back || []).filter(Boolean); },
});
export { HOOKS };
