// Classic knockback (LivingEntity.knockback): the strength is cut by knockback resistance; the old horizontal
// motion is halved and the push (away from the attacker) taken off it; on the ground the lift is
// min(0.4, vy / 2 + strength), in the air the vertical motion is kept. A hurt always pushes 0.4; a sprint hit or
// the Knockback enchant adds 0.5 a level along the attacker's facing, and the attacker's own motion drops to 60%.
// Pure (no three.js): vel is any {x, y, z}.
export const KNOCK = { base: 0.4, perLevel: 0.5, attackerSlow: 0.6, lift: 0.4 };
// mob knockback resistance (classic attribute values) by our mob names
export const KNOCK_RESIST = { bellward: 1, ironhorn: 0.75, warden: 1, deep_hunter: 1, grave_knight: 0.5, boar_brute: 0.6, rotboar: 0.6 };
export const resistOf = def => Math.max(0, Math.min(1, def?.knockResist ?? KNOCK_RESIST[def?.name] ?? 0));
// push `vel` by strength along (x, z), the classic "away" vector being -(x, z): pass the attacker->target direction
export function knockback(vel, strength, dirX, dirZ, onGround, resist = 0) {
  strength *= 1 - Math.max(0, Math.min(1, resist));
  if (!(strength > 0) || !vel) return false;
  const l = Math.hypot(dirX, dirZ);
  if (l < 1e-4) return false;
  const ux = dirX / l * strength, uz = dirZ / l * strength;
  vel.x = vel.x / 2 + ux;
  vel.z = vel.z / 2 + uz;
  if (onGround) vel.y = Math.min(KNOCK.lift, vel.y / 2 + strength);
  return true;
}
// knockback from a hit at `from` (the attacker's position) onto `target` ({ pos, vel, onGround })
export function knockFrom(target, from, strength, resist = 0) {
  if (!from || !target?.pos) return false;
  let dx = target.pos.x - from.x, dz = target.pos.z - from.z;
  if (Math.hypot(dx, dz) < 1e-4) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a); dz = Math.sin(a); }   // classic: a random direction
  return knockback(target.vel, strength, dx, dz, target.onGround, resist);
}
// the extra push of a sprint hit / Knockback enchant: along the attacker's facing (yaw: our yaw, -sin/-cos forward)
export function knockExtra(target, yaw, level, resist = 0) {
  if (!(level > 0)) return false;
  return knockback(target.vel, level * KNOCK.perLevel, -Math.sin(yaw), -Math.cos(yaw), target.onGround, resist);
}
