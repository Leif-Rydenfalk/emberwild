// Thrown void eyes lead to the portal room of the nearest Keeper sanctum (stronghold analogue): use one in the open and it
// flies a few blocks toward the sanctum, rising, then drops (and now and then shatters). Used on a rift
// frame it is set into the frame as before. No text: the eye shows the way.
import { BY_NAME as B, ITEMS } from '../blocks.js';

export function eyeFlight(from, target) {
  const dx = target.x - from.x, dz = target.z - from.z, d = Math.hypot(dx, dz) || 1;
  const reach = Math.min(12, d), path = [];
  for (let k = 1; k <= 12; k++) { const t = k / 12 * reach; path.push({ x: from.x + dx / d * t, y: from.y + 0.6 * k / 2 - (k > 9 ? (k - 9) * 0.8 : 0), z: from.z + dz / d * t }); }
  return { path, end: path[path.length - 1], dist: d, over: d < 12 };
}
const eye = ITEMS[B.void_eye];
if (eye && !eye.onUse) eye.onUse = ({ game, hit }) => {
  if (hit && hit.def && hit.def.name === 'rift_frame') { game.setEye?.(hit.x, hit.y, hit.z); game.player.consumeHeld(); return; }
  if (!game.world || game.world.dim !== 0) return;
  const st = game.gen?.st, p = game.player.pos;
  const near = st?.sanctumNear?.(Math.floor(p.x), Math.floor(p.z));
  const target = near && (near.portal || near);   // the portal room (frame centre), not the stronghold's centre or edge
  if (!target) return;
  const f = eyeFlight({ x: p.x, y: p.y + 1.5, z: p.z }, target);
  game.player.consumeHeld();
  if (game.ambientFx?.flyEye?.(f, B.void_eye)) return;   // the visible flight (src/ambientfx.js EyeFlight): item, trail, hover, drop / shatter
  f.path.forEach((q, i) => setTimeout(() => game.particles?.burst?.(q.x, q.y, q.z, 0x7a5ac0, 4, 0.02), i * 60));
  setTimeout(() => {
    if (Math.random() < 0.2) { game.particles?.burst?.(f.end.x, f.end.y, f.end.z, 0xb090ff, 14); game.audio?.play?.('glass'); }
    else game.entities?.dropItem?.(B.void_eye, 1, f.end.x, f.end.y, f.end.z);
  }, f.path.length * 60);
};
