// The inventory moves with you (Leif 2026-11-29: "make the bucket in the inventory and animate and spill some water
// when you move and stop rapidly nicely make the inventory feel alive and moving with you"): what you carry hangs and
// swings on a damped spring driven by how your body speeds up, turns and stops (and, for a carried stack, by how the
// hand moves it); a blow jolts it all; a bucket sloshes further and throws a few drops over the rim on a hard stop. Look only: nothing is
// lost, nothing about play changes. At rest it writes nothing.
export const LIQUIDS = [[/lava_bucket$/, '#ff8a1a'], [/milk_bucket$/, '#e8e8e0'], [/(water_bucket|_bucket)$/, '#3a7aff']];
export const liquidColor = (name) => (!name || name === 'bucket' ? '' : LIQUIDS.find(([re]) => re.test(name))?.[1] || '');

// one hanging thing: angle (deg) and its speed. push = change of sideways speed since the last step
export const spring = () => ({ a: 0, v: 0 });
export function swing(s, push, dt) {
  dt = Math.min(0.05, dt);
  s.v += push + (-90 * s.a - 5 * s.v) * dt;
  s.a = Math.max(-28, Math.min(28, s.a + s.v * dt));
  if (Math.abs(s.a) < 0.25 && Math.abs(s.v) < 3) { s.a = 0; s.v = 0; }
  return s.a;
}
// the push from a change of the body's speed (sideways, forward, up; blocks per tick), strong enough that plain
// walking swings a bucket visibly (R090)
export const pushOf = (dx, dz, dy) => -(dx * 1100 + dz * 900 + dy * 150);
// a hard stop: moving fast a moment ago, now nearly still. speeds in blocks per tick as the player holds them after
// ground friction (walk ~0.12, sprint ~0.16, sneak ~0.04)
export function stopDetector({ fast = 0.1, slow = 0.05, within = 0.35 } = {}) {
  let since = Infinity;
  return (speed, dt) => {
    if (speed >= fast) { since = 0; return false; }
    since += dt;
    if (speed > slow) return false;
    const hit = since <= within; since = Infinity; return hit;
  };
}

export const JOLT = 260;   // the spring's kick for a blow
const STEP = 2;   // pixel art turns in steps, not smoothly
const q = (a) => Math.round(a / STEP) * STEP;

export function startSway(ui, root = globalThis.document) {
  if (!globalThis.requestAnimationFrame || !root?.querySelectorAll) return null;
  const body = spring(), hand = spring(), stopped = stopDetector();
  let hurtBefore = null, last = performance.now(), px = 0, pz = 0, py = 0, shown = 0, handShown = 0, mx = null, mvx = 0;
  const things = () => root.querySelectorAll('.hotbar .slot, .screen-wrap .slot');
  // buckets swing twice as far as the spring, everything else half as far
  const tilt = (el, a) => { const img = el.firstElementChild; if (img?.tagName === 'IMG') img.style.rotate = a ? a * (el.classList.contains('liq') ? 2 : 0.5) + 'deg' : ''; };
  const spill = (el, dir) => {
    for (let i = 0; i < 5; i++) {
      const d = root.createElement('b'); d.className = 'drop';
      d.style.background = el.dataset.liq;
      d.style.setProperty('--dx', (dir * (4 + i * 2.5)) + 'px'); d.style.animationDelay = i * 35 + 'ms';
      el.appendChild(d); setTimeout(() => d.remove(), 800 + i * 35);
    }
  };
  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.max(0.001, Math.min(0.05, (now - last) / 1000)); last = now;
    const p = ui.game?.player; if (!p?.vel) return;
    // the body's speed change, sideways and forward, as the hip feels it (turning counts: the speed is seen from the view)
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw), side = p.vel.x * c - p.vel.z * s, fwd = -p.vel.x * s - p.vel.z * c, up = p.vel.y;
    const dx = side - px, dz = fwd - pz, dy = up - py; px = side; pz = fwd; py = up;
    const push = Math.abs(dx) + Math.abs(dz) + Math.abs(dy) > 2 ? 0 : pushOf(dx, dz, dy);   // a teleport pushes nothing
    // a blow jolts everything carried (R367: the inventory moves as the player takes damage)
    const hurt = p.hurtTime || 0, blow = hurtBefore !== null && hurt > hurtBefore; hurtBefore = hurt;
    const a = q(swing(body, blow ? push + JOLT : push, dt));
    const speed = Math.hypot(p.vel.x, p.vel.z), hard = stopped(speed, dt);
    if (a !== shown || hard) {
      shown = a;
      for (const el of things()) { tilt(el, a); if (hard && el.classList.contains('liq')) spill(el, a < 0 ? -1 : 1); }
    }
    // the stack in the hand swings with the pointer, and slops over when the hand stops short
    const cur = ui.cursorEl;
    if (!ui.cursor || !cur) { mx = null; hand.a = hand.v = mvx = 0; if (handShown && cur) { handShown = 0; tilt(cur, 0); } return; }
    const x = ui.mx || 0, vx = mx === null ? 0 : (x - mx) / dt; mx = x;
    const sm = mvx + (vx - mvx) * Math.min(1, dt * 18), jerk = sm - mvx, fast = Math.abs(mvx) > 700 && Math.abs(sm) < 250; mvx = sm;
    const h = q(swing(hand, -jerk * 0.09, dt));
    if (h !== handShown) { handShown = h; tilt(cur, h); }
    if (fast && cur.classList.contains('liq') && !cur.querySelector('.drop')) spill(cur, h < 0 ? -1 : 1);
  };
  requestAnimationFrame(frame);
  return { body, hand };
}
