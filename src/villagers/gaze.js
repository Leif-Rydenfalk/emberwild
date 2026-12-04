// How the folk notice a stranger (Leif 2026-11-29: "Why do the villagers always start to turn around and look at
// me as I pass by? They can discreetly look at me because I'm unusual and weird."). They keep doing what they do;
// when the player passes they may glance: the head only, within a small angle, after a beat, for a moment, now and
// then a second look; wary because the player is odd: a short pause, a half step back when the player comes close,
// a murmur to a neighbour. The body never turns to the player except to greet (the player stopped beside them a
// while) or to trade. Pure state on e.gz; the head follows e.look within e.lookMax (src/mobs/art/anim.js).
export const GAZE = {
  range: 9,             // blocks: a passer-by further off goes unremarked
  fov: 1.9,             // radians either side of where they face: they notice what they can see (or hear, close)
  hear: 3,              // this close they notice from behind too
  delay: [8, 26],       // ticks before the first glance (a beat: not a snap the moment you appear)
  look: [14, 32],       // how long a glance lasts
  gap: [30, 70],        // before a second look
  second: 0.35,         // chance of a second look
  cool: [260, 560],     // until they look again
  max: 0.6,             // head yaw limit for a glance (about 35 degrees): beyond it they do not crane round
  pitch: 0.35,
  close: 2.6,           // nearer than this the first glance comes with a pause and a half step back
  pause: 12, back: 9,   // ticks
  greetStill: 12,       // the player must stand within greetR this long before a greeting
  greetR: 3.2, greetFor: 40, greetEvery: [400, 600],
  whisper: 0.4,         // chance of a murmur to a neighbour as they glance
};
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const span = (r, [a, b]) => a + Math.floor(r() * (b - a + 1));

// one tick of a villager's attention. o: { now, p (player pos), pv (player moved this tick, blocks), others (folk
// within 4), rnd, busy (asleep, fleeing, night: no greeting) }. Returns { stop, back: [mx, mz] | null, greet, whisper }.
export function gazeTick(e, o) {
  const G = GAZE, now = o.now, r = o.rnd || Math.random, respect = o.respect || 0;
  const z = e.gz || (e.gz = { s: 'idle', t: 0, next: 0, n: 0, still: 0, greet: 0, greetEnd: 0, stop: 0, back: 0 });
  const out = { stop: false, back: null, greet: false, whisper: false };
  const p = o.p;
  if (!p) { e.look = null; z.s = 'idle'; return out; }
  const dx = p.x - e.pos.x, dz = p.z - e.pos.z, d = Math.hypot(dx, dz), dy = Math.abs(p.y - e.pos.y);
  // a greeting: strangers only when you stop beside them; respected leaders/protectors get a prompt bow & greeting
  const needStill = respect >= 2 ? 4 : G.greetStill;
  const gR = respect >= 2 ? 4.4 : G.greetR;
  z.still = d < gR && dy < 2 && ((o.pv ?? 0) < 0.03 || respect >= 3) ? z.still + 1 : 0;
  if (!o.busy && z.still >= needStill && !(z.greet > now)) { z.greet = now + span(r, G.greetEvery); z.greetEnd = now + G.greetFor; out.greet = true; }
  if (z.greetEnd > now) { e.look = { x: p.x, y: p.y + 1.6, z: p.z }; e.lookMax = 1.1; out.stop = true; out.facing = true; return out; }
  // the wary moment after a close first glance
  if (z.stop > now) out.stop = true;
  if (z.back > now) { const l = d || 1; out.back = [-dx / l, -dz / l]; }
  if (d > G.range || dy > 4) { if (z.s !== 'idle') { z.s = 'idle'; z.next = Math.max(z.next, now + 20); } e.look = null; return out; }
  const seen = Math.abs(wrap(Math.atan2(-dx, -dz) - (e.yaw || 0))) < G.fov || d < G.hear;
  switch (z.s) {
    case 'idle': if (now >= z.next && seen) { z.s = 'wait'; z.t = now + span(r, G.delay); z.n = 0; } break;
    case 'wait': if (now >= z.t) {
      if (!seen) { z.s = 'idle'; z.next = now + 20; break; }
      z.s = 'look'; z.t = now + span(r, G.look); z.n++;
      if (z.n === 1 && d < G.close && respect < 1) { z.stop = now + G.pause; z.back = now + G.pause + G.back; out.stop = true; }
      else if (z.n === 1 && d < G.close && respect >= 2) { z.stop = now + G.pause; out.stop = true; }
      if (o.others > 0 && r() < G.whisper) out.whisper = true;
    } break;
    case 'look': if (now >= z.t) {
      if (z.n < 2 && r() < G.second) { z.s = 'wait'; z.t = now + span(r, G.gap); }
      else { z.s = 'idle'; z.next = now + span(r, G.cool); }
    } break;
  }
  // only a glance the head can make: someone behind them past the limit is not craned round at
  if (z.s === 'look' && Math.abs(wrap(Math.atan2(-dx, -dz) - (e.yaw || 0))) < G.fov) { e.look = { x: p.x, y: p.y + 1.6, z: p.z }; e.lookMax = G.max; }
  else e.look = null;
  return out;
}
