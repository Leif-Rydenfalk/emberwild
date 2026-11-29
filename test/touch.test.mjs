// Touch controls and mobile profile: joystick math, gesture classification, frame governor, detection.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { joystick, lookDelta, clampPitch, Gesture, DoubleTap, autoGui, FrameGovernor, GESTURE } from '../src/touchmath.js';
import { detectDevice, mobileProfile, applyMobileProfile, PROFILES, PROFILE_VERSION } from '../src/mobile.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

test('joystick: centre and dead zone give no motion', () => {
  assert.deepEqual(joystick(0, 0, 60), { forward: 0, strafe: 0, mag: 0, kx: 0, ky: 0, sprint: false });
  const j = joystick(5, 0, 60);   // 8% of radius < 14% dead zone
  assert.equal(j.forward, 0); assert.equal(j.strafe, 0); assert.equal(j.sprint, false);
});
test('joystick: up is forward, right is strafe right, output rescaled past the dead zone', () => {
  const up = joystick(0, -60, 60); near(up.forward, 1); near(up.strafe, 0); assert.equal(up.sprint, true);
  const right = joystick(60, 0, 60); near(right.strafe, 1); near(right.forward, 0); assert.equal(right.sprint, false);
  const half = joystick(0, 30, 60); near(half.forward, -(0.5 - 0.14) / 0.86); assert.equal(half.sprint, false);
});
test('joystick: knob clamps to the rim; sprint only near the rim and inside the forward cone', () => {
  const far = joystick(0, -200, 60); near(far.ky, -60); near(far.forward, 1); assert.equal(far.sprint, true);
  assert.equal(joystick(0, -50, 60).sprint, false);            // 83%: not at the rim
  assert.equal(joystick(42, -42, 60).sprint, true);              // 45 degrees: cos 0.707 >= 0.62
  assert.equal(joystick(55, -24, 60).sprint, false);             // ~66 degrees off forward
  assert.equal(joystick(0, 60, 60).sprint, false);               // backwards never sprints
  const diag = joystick(100, -100, 60); near(Math.hypot(diag.forward, diag.strafe), 1);
});
test('look: px -> radians with sensitivity, pitch clamps', () => {
  const d = lookDelta(100, -50, 2); near(d.yaw, -100 * 0.0055 * 2); near(d.pitch, 50 * 0.0055 * 2);
  assert.ok(clampPitch(5) < Math.PI / 2 && clampPitch(-5) > -Math.PI / 2);
});

const kinds = evs => evs.map(e => e.type);
test('gesture: quick still touch = tap', () => {
  const g = new Gesture();
  assert.deepEqual(kinds(g.down(100, 100, 0)), ['down']);
  assert.deepEqual(kinds(g.move(103, 102, 50)), []);            // inside slop
  assert.deepEqual(kinds(g.up(103, 102, 120)), ['tap']);
});
test('gesture: still finger past holdMs = hold (by poll or move), then release', () => {
  const g = new Gesture();
  g.down(10, 10, 0);
  assert.deepEqual(kinds(g.poll(GESTURE.holdMs - 1)), []);
  assert.deepEqual(kinds(g.poll(GESTURE.holdMs)), ['hold']);
  assert.deepEqual(kinds(g.poll(GESTURE.holdMs + 100)), []);    // only once
  const d = g.move(40, 10, 400); assert.deepEqual(kinds(d), ['drag']); assert.equal(d[0].held, true);   // hold, then look while mining
  assert.deepEqual(kinds(g.up(40, 10, 500)), ['release']);
  const h = new Gesture(); h.down(0, 0, 0); assert.deepEqual(kinds(h.move(2, 0, 300)), ['hold']);
});
test('gesture: moving past slop = drag (look), carries full travel, never becomes a hold or tap', () => {
  const g = new Gesture();
  g.down(0, 0, 0);
  const a = g.move(15, 0, 30); assert.deepEqual(kinds(a), ['drag']); assert.equal(a[0].dx, 15);
  const b = g.move(20, 5, 40); assert.equal(b[0].dx, 5); assert.equal(b[0].dy, 5);
  assert.deepEqual(kinds(g.poll(1000)), []);
  assert.deepEqual(kinds(g.up(20, 5, 1000)), ['end']);
});
test('gesture: two taps close in time and place = double; far apart = two taps', () => {
  const g = new Gesture();
  g.down(50, 50, 0); assert.deepEqual(kinds(g.up(50, 50, 80)), ['tap']);
  g.down(55, 52, 200); assert.deepEqual(kinds(g.up(55, 52, 260)), ['double']);
  g.down(55, 52, 300); assert.deepEqual(kinds(g.up(55, 52, 350)), ['tap']);   // a third tap starts over
  const h = new Gesture();
  h.down(0, 0, 0); h.up(0, 0, 50);
  h.down(200, 0, 150); assert.deepEqual(kinds(h.up(200, 0, 200)), ['tap']);    // too far
  h.down(200, 0, 900); assert.deepEqual(kinds(h.up(200, 0, 950)), ['tap']);    // too late
});
test('gesture: cancel during a hold releases', () => {
  const g = new Gesture(); g.down(0, 0, 0); g.poll(500);
  assert.deepEqual(kinds(g.cancel()), ['release']);
  assert.deepEqual(kinds(g.up(0, 0, 600)), []);
});
test('double-tap button (jump -> fly)', () => {
  const d = new DoubleTap(300);
  assert.equal(d.press(0), false); assert.equal(d.press(200), true); assert.equal(d.press(300), false); assert.equal(d.press(900), false);
});
test('auto GUI scale fits phone and tablet screens', () => {
  assert.equal(autoGui(844, 390), 2);       // iPhone landscape
  assert.equal(autoGui(390, 844), 1.5);     // iPhone portrait
  assert.equal(autoGui(1180, 820), 4);      // iPad Air landscape
  assert.equal(autoGui(320, 240), 1);
});
test('frame governor: sustained overruns drop to 30, long smooth stretch climbs back to 60', () => {
  const g = new FrameGovernor({ cap: 60, downAfter: 1000, upAfter: 5000 });
  let t = 0;
  for (let i = 0; i < 60; i++) g.sample(i % 2 ? 25 : 12, t += 16.7);
  assert.equal(g.cap, 30);
  for (let i = 0; i < 200; i++) g.sample(5, t += 33.3);
  assert.equal(g.cap, 60);
  const fixed = new FrameGovernor({ cap: 30, auto: false }); for (let i = 0; i < 500; i++) fixed.sample(1, i * 33); assert.equal(fixed.cap, 30);
  const ok = new FrameGovernor({ cap: 60, downAfter: 1000 }); t = 0; for (let i = 0; i < 200; i++) ok.sample(i % 10 ? 9 : 19, t += 16.7); assert.equal(ok.cap, 60);
});

const nav = (ua, tp = 0, cores = 6) => ({ userAgent: ua, maxTouchPoints: tp, hardwareConcurrency: cores });
const win = (coarse, w = 390, h = 844) => ({ matchMedia: q => ({ matches: q.includes('coarse') ? coarse : q.includes('fine') ? !coarse : false }), screen: { width: w, height: h }, innerWidth: w, innerHeight: h, location: { search: '' } });
test('detection: iPhone, iPad (desktop UA with touch points), Android tablet, Mac, touch laptop', () => {
  assert.equal(detectDevice(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5), win(true)).kind, 'phone');
  const ipad = detectDevice(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 5, 8), win(true, 820, 1180));
  assert.equal(ipad.kind, 'tablet'); assert.equal(ipad.iPadOS, true); assert.equal(ipad.iOS, true);
  assert.equal(detectDevice(nav('Mozilla/5.0 (Linux; Android 14; SM-X710)', 10), win(true, 800, 1280)).kind, 'tablet');
  assert.equal(detectDevice(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, 8), win(false, 1512, 982)).touch, false);
  assert.equal(detectDevice(nav('Mozilla/5.0 (Windows NT 10.0; Win64)', 10), win(false, 1920, 1080)).touch, false);   // touch laptop keeps the mouse
  assert.equal(detectDevice(nav('Mozilla/5.0 (Windows NT 10.0)', 0), { ...win(false), location: { search: '?touch=1' } }).touch, true);
});
test('mobile profile: small render distance, scale <= 0.8 of CSS px, bloom/post off, worker and cache caps', () => {
  for (const k of ['phone', 'tablet']) {
    const p = mobileProfile({ touch: true, kind: k, cores: 6 });
    assert.ok(p.scale >= 0.6 && p.scale <= 0.8); assert.ok(p.rd >= 4 && p.rd <= 5);
    assert.equal(p.bloom, 0); assert.equal(p.post, false);
    assert.ok(p.workers >= 2 && p.workers <= 3); assert.ok(p.lodLayers <= 96 && p.lodRange <= 8192); assert.ok(p.maxSecs <= 4000);
  }
  assert.equal(mobileProfile({ touch: false }), null);
  assert.equal(mobileProfile({ touch: true, kind: 'tablet', cores: 4 }).workers, 2);
  const s = applyMobileProfile({ scale: 1, rd: 12, bloom: 0.5, gui: 2 }, mobileProfile({ touch: true, kind: 'phone', cores: 6 }));
  assert.equal(s.rd, PROFILES.phone.rd); assert.equal(s.scale, PROFILES.phone.scale); assert.equal(s.gui, 0); assert.equal(s.mprof, PROFILE_VERSION);
  // no graphics settings (Leif 2026-11-29): the device profile sets the graphics on every load; the controls the player chose stand
  s.rd = 6; s.gui = 2; applyMobileProfile(s, mobileProfile({ touch: true, kind: 'phone', cores: 6 })); assert.equal(s.rd, PROFILES.phone.rd); assert.equal(s.gui, 2);
});
test('shaders: MOBILE / LV / BOX preprocessor blocks balance', () => {
  for (const f of ['src/world.js', 'src/lod/shaders.js']) {
    const src = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    const open = (src.match(/^#if(n?def)?\b/gm) || []).length, close = (src.match(/^#endif\b/gm) || []).length;
    assert.equal(open, close, f);
  }
});
