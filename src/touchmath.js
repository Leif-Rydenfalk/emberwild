// Pure touch math (no DOM): virtual joystick, gesture classification, look deltas.
// Used by src/touch.js and tested in node (test/touch.test.mjs).

export const GESTURE = { holdMs: 260, slop: 10, doubleMs: 300, doubleDist: 40 };

// Virtual joystick: thumb offset (dx, dy) in CSS px from the stick centre, radius r.
// Returns analog forward/strafe in [-1, 1] (up = forward), magnitude 0..1, the clamped knob offset
// and sprint (pushed to the rim, pointing mostly forward).
export function joystick(dx, dy, r, dead = 0.14, sprintAt = 0.96, sprintCone = 0.62) {
  const d = Math.hypot(dx, dy);
  if (!(r > 0) || d < 1e-6) return { forward: 0, strafe: 0, mag: 0, kx: 0, ky: 0, sprint: false };
  const m = Math.min(1, d / r), ux = dx / d, uy = dy / d;
  const kx = ux * m * r, ky = uy * m * r;
  if (m < dead) return { forward: 0, strafe: 0, mag: 0, kx, ky, sprint: false };
  const a = (m - dead) / (1 - dead);           // rescale past the dead zone so output starts at 0
  const forward = -uy * a, strafe = ux * a;
  // sprint: at the rim and within the forward cone (cos of angle to straight up >= cone)
  const sprint = m >= sprintAt && -uy >= sprintCone;
  return { forward: clean(forward), strafe: clean(strafe), mag: a, kx, ky, sprint };
}
const clean = v => (Math.abs(v) < 1e-9 ? 0 : v);

// Look: CSS px of finger travel -> radians. base 0.0055 rad/px (one screen width ~ a half turn on a phone).
export function lookDelta(dx, dy, sens = 1, base = 0.0055) {
  return { yaw: -dx * base * sens, pitch: -dy * base * sens };
}
export const clampPitch = p => Math.max(-Math.PI / 2 + 0.001, Math.min(Math.PI / 2 - 0.001, p));

// One finger's life on the world area: down -> (drag | hold) -> up.
// Feed it events with explicit timestamps; it returns the events to act on:
//   'down' (always, immediately), 'hold' (finger stayed still holdMs), 'drag' (passed slop; with dx/dy deltas
//   on every move after), 'tap' (up before hold and without drag), 'double' (a tap within doubleMs and
//   doubleDist of the previous tap; replaces that second 'tap'), 'release' (up after hold).
export class Gesture {
  constructor(opts = {}) { this.o = Object.assign({}, GESTURE, opts); this.lastTap = null; this.f = null; }
  down(x, y, t) {
    this.f = { x0: x, y0: y, x, y, t0: t, held: false, dragged: false };
    return [{ type: 'down', x, y }];
  }
  move(x, y, t) {
    const f = this.f; if (!f) return [];
    const out = [], dx = x - f.x, dy = y - f.y;
    if (!f.held && !f.dragged && t - f.t0 >= this.o.holdMs && Math.hypot(x - f.x0, y - f.y0) <= this.o.slop) { f.held = true; out.push({ type: 'hold', x: f.x0, y: f.y0 }); }
    if (!f.dragged && Math.hypot(x - f.x0, y - f.y0) > this.o.slop) {
      f.dragged = true;
      // first drag event carries the whole travel so far, so no motion is lost to the slop
      out.push({ type: 'drag', x, y, dx: x - f.x0, dy: y - f.y0, held: f.held });
    } else if (f.dragged && (dx || dy)) out.push({ type: 'drag', x, y, dx, dy, held: f.held });
    f.x = x; f.y = y;
    return out;
  }
  // timers: call every frame (or on a timeout) so a still finger turns into a hold without moving
  poll(t) {
    const f = this.f;
    if (f && !f.held && !f.dragged && t - f.t0 >= this.o.holdMs) { f.held = true; return [{ type: 'hold', x: f.x0, y: f.y0 }]; }
    return [];
  }
  up(x, y, t) {
    const f = this.f; if (!f) return [];
    this.f = null;
    if (f.held) return [{ type: 'release', x, y, dragged: f.dragged }];
    if (f.dragged) return [{ type: 'end', x, y }];
    const lt = this.lastTap;
    if (lt && t - lt.t <= this.o.doubleMs && Math.hypot(x - lt.x, y - lt.y) <= this.o.doubleDist) { this.lastTap = null; return [{ type: 'double', x, y }]; }
    this.lastTap = { x, y, t };
    return [{ type: 'tap', x, y }];
  }
  cancel() { const had = this.f; this.f = null; return had?.held ? [{ type: 'release', x: had.x, y: had.y }] : []; }
}

// Double-tap detector for buttons (jump -> fly toggle). Returns true on the second press within ms.
export class DoubleTap {
  constructor(ms = 300) { this.ms = ms; this.t = -1e9; }
  press(t) { const d = t - this.t <= this.ms; this.t = d ? -1e9 : t; return d; }
}

// GUI scale that fits the inventory (about 200 x 180 gui px) on the screen, in half steps, 1..4.
export function autoGui(w, h) {
  const g = Math.min(w / 196, h / 186);
  return Math.max(1, Math.min(4, Math.floor(g * 2) / 2));
}

// Frame cap governor: decides 30 or 60 from recent frame work. Pure: feed (workMs, now).
// Drops to 30 after `downAfter` ms in which >25% of frames overran the 60 Hz budget; tries 60 again
// after `upAfter` ms at 30 when frames finish in under half the 60 Hz budget.
export class FrameGovernor {
  constructor({ cap = 60, auto = true, downAfter = 4000, upAfter = 45000 } = {}) {
    Object.assign(this, { cap, auto, downAfter, upAfter }); this.reset(0);
  }
  reset(now) { this.win0 = now; this.n = 0; this.over = 0; this.fast = 0; }
  sample(workMs, now) {
    if (!this.auto) return this.cap;
    this.n++; if (workMs > 17.5) this.over++; if (workMs < 8) this.fast++;
    const span = now - this.win0;
    if (this.cap === 60 && span >= this.downAfter) { if (this.over / this.n > 0.25) this.cap = 30; this.reset(now); }
    else if (this.cap === 30 && span >= this.upAfter) { if (this.fast / this.n > 0.9) this.cap = 60; this.reset(now); }
    return this.cap;
  }
}
