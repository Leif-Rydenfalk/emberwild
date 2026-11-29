// Footfalls per leg: which legs a mob walks on, its gait by speed, and when each foot lands in the walk cycle.
// Pure (tested). The engine turns contacts into one footstep per foot, on the material under that foot.
// A mob art builder can drive it exactly instead: game.events.emit('footfall', { e, leg, x, y, z, weight })
// from its animation phase; mobs that send footfalls are not stepped from their walk distance.
//
// patterns: [phase in the cycle 0..1, leg index]; legs: 0 front-left, 1 front-right, 2 back-left, 3 back-right
export const PATTERNS = {
  biped: [[0, 0], [0.5, 1]],
  walk4: [[0, 0], [0.25, 3], [0.5, 1], [0.75, 2]],          // four-beat walk: LF, RH, RF, LH
  trot: [[0, 0], [0.03, 3], [0.5, 1], [0.53, 2]],           // diagonal pairs
  gallop: [[0, 2], [0.07, 3], [0.15, 0], [0.22, 1]],        // four quick beats, then the flight
  spider: [[0, 0], [0.125, 5], [0.25, 2], [0.375, 7], [0.5, 1], [0.625, 4], [0.75, 3], [0.875, 6]],
  hop: [[0, 0], [0.02, 1]],
};
const BIPEDS = new Set(['groan', 'husk', 'drowned', 'rattle', 'frostbones', 'bogbones', 'charbones', 'villager', 'haggler', 'raider', 'hexer', 'crone', 'golem', 'cluck', 'listener', 'warp', 'roar']);
// body plan from the voice archetype and its step style
export function bodyOf(arche, style) {
  if (!style || style === 'wing') return 'none';
  if (style === 'claw') return 'spider';
  if (style === 'slime') return 'hop';
  if (arche === 'rabbit') return 'hop';
  if (BIPEDS.has(arche) || style === 'boot' || style === 'shuffle' || style === 'bone') return 'biped';
  return 'quad';
}
// gait by horizontal speed (blocks per tick)
export function gaitOf(body, speed) {
  if (body === 'quad') return speed < 0.08 ? 'walk4' : speed < 0.17 ? 'trot' : 'gallop';
  return body === 'none' ? null : body;
}
// blocks travelled per full cycle (every foot once)
export function cycleOf(body, gait, w = 0.6) {
  const s = Math.max(0.4, w);
  if (body === 'biped') return 1.3 * Math.max(0.6, s);
  if (body === 'spider') return 0.9 + s * 0.4;
  if (body === 'hop') return 1 + s;
  return (0.9 + s * 1.2) * (gait === 'trot' ? 1.35 : gait === 'gallop' ? 2.1 : 1);
}
// legs whose contact phase was crossed going from cycle position a to b (cumulative cycles, b >= a)
export function contacts(a, b, pattern) {
  const out = [];
  if (!(b > a) || !pattern) return out;
  if (b - a >= 1) { for (const [, leg] of pattern) out.push(leg); return out; }   // a whole cycle at once: every foot
  const fa = a - Math.floor(a), fb = fa + (b - a);
  for (const [p, leg] of pattern) if ((p > fa && p <= fb) || (p + 1 > fa && p + 1 <= fb)) out.push(leg);
  return out;
}
// where a foot is: offset from the body centre by side and front/back, turned by the mob's yaw
export function footPos(e, leg, body) {
  const w = e.w || 0.6, yaw = e.yaw || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx;
  const side = leg % 2 ? 1 : -1;
  let fb = 0, lat = w * 0.3;
  if (body === 'quad') fb = leg < 2 ? w * 0.45 : -w * 0.45;
  else if (body === 'spider') { fb = (1.5 - (leg >> 1)) * w * 0.25; lat = w * 0.55; }
  return { x: e.pos.x + rx * side * lat + fx * fb, y: e.pos.y, z: e.pos.z + rz * side * lat + fz * fb };
}
// how heavy a foot falls: size (e.ind.size when the mob has individual traits) times its body
export function weightOf(e) { return (e.ind?.size ?? 1) * Math.max(0.15, (e.w || 0.6) * (e.h || 1)); }

// The player's cadence (Leif 2026-11-29: "I have too few footsteps when running; it needs to be more of them, like
// I'm really running at a fast pace"): steps per second by ground speed (blocks/s): a walk (4.3 b/s) about 2.1, a
// sprint (5.6 b/s) about 3.4, a sprint-jump or a speed potion up to 4.2; slower than a walk the steps get shorter and
// a little slower (never under 1/s). The stride is speed / cadence; player.js steps on every whole stride and the
// camera bob (main.js) dips on the same beat.
// Leif asked for clearly more steps when running: sprint 3.6 -> 4.6 steps/s (a fast run), walk 2.1 -> 2.3
export const CADENCE = { walk: 4.317, sprint: 5.612, atWalk: 2.3, atSprint: 4.6, max: 5.4, min: 1.0 };
export function cadenceOf(bps) {
  const C = CADENCE;
  if (!(bps > 0.05)) return C.min;
  if (bps <= C.walk) return Math.max(C.min, C.atWalk * Math.sqrt(bps / C.walk));
  return Math.min(C.max, C.atWalk + (bps - C.walk) * (C.atSprint - C.atWalk) / (C.sprint - C.walk));
}
// the phase advance for one tick that moved `moved` blocks (20 ticks a second): steps happen on whole numbers
export function strideAdvance(moved, tps = 20) { const bps = moved * tps; return bps > 0.05 ? moved / (bps / cadenceOf(bps)) : 0; }
