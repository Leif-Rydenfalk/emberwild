// Touch controls under several fingers (src/touch.js): each finger owns what it touched; nothing is stolen,
// nothing stays stuck when Safari loses a touch end, one action per tap, the stick re-centres.
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.innerWidth = 844; globalThis.innerHeight = 390;   // an iPhone on its side
globalThis.navigator ??= {}; globalThis.requestAnimationFrame = () => 0;
const { TouchControls } = await import('../src/touch.js');
const { GESTURE } = await import('../src/touchmath.js');

const el = () => { const cls = new Set(); return { style: { setProperty() {} }, classList: { add: c => cls.add(c), remove: (...c) => c.forEach(x => cls.delete(x)), toggle: (c, f) => (f ?? !cls.has(c)) ? cls.add(c) : cls.delete(c), contains: c => cls.has(c) }, has: c => cls.has(c), dataset: {}, firstChild: { src: '' } }; };
function rig() {
  const acts = [];
  const game = { settings: { tsens: 1 }, playing: true, mouse: {}, audio: { start() {}, play() {} }, ui: { open: false, chatOpen: false, refresh() {}, screen: null },
    player: { dead: false, yaw: 0, pitch: 0, mode: 'survival', sel: 0, inv: [], offhand: [null], held: () => null, flying: false, vel: {} },
    attackOrMine: () => acts.push('mine'), use: () => acts.push('use'), target: () => ({}), dropHeld: (all) => acts.push(all ? 'dropall' : 'drop'), saveSettings() {} };
  const t = Object.create(TouchControls.prototype);
  Object.assign(t, { game, on: true, stick: null, look: null, jump: false, sneakOn: false, descend: false, slotG: new Map(), base: el(), knob: el(), btn: {}, held: null });
  t.jumpTap = { press: () => false };
  return { t, game, acts };
}
const btn = (name) => { const b = el(); b.dataset.b = name; return b; };
const ev = (id, x, y, ts, target = null) => ({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y, timeStamp: ts, preventDefault() {}, target: { closest: (q) => (q === '[data-b]' ? target : null) } });

test('stick and look are separate fingers; a second finger never steals or cancels the first', () => {
  const { t, game } = rig();
  t.down(ev(1, 100, 300, 0));                       // left: the stick
  t.move(ev(1, 100, 240, 10)); assert.ok(t.stick.out.forward > 0.5);
  t.down(ev(2, 600, 200, 20));                      // right: look
  t.move(ev(2, 640, 200, 40)); const yaw1 = game.player.yaw; assert.notEqual(yaw1, 0);
  t.down(ev(3, 120, 320, 50));                      // a third finger in the stick zone: not a new stick
  assert.equal(t.stick.id, 1); assert.equal(t.look.id, 2);
  t.move(ev(3, 300, 320, 60)); assert.equal(game.player.yaw, yaw1, 'the stray finger does not turn the view');
  t.up(ev(2, 640, 200, 80)); assert.equal(t.look, null); assert.ok(t.stick, 'lifting the look finger keeps the stick');
  t.down(ev(4, 500, 150, 90)); t.move(ev(4, 502, 150, 100)); assert.ok(Math.abs(game.player.yaw - yaw1) < 0.05, 'a new look finger starts where it lands: no jump');
  t.up(ev(1, 100, 240, 120)); assert.equal(t.stick, null); assert.equal(t.knob.style.transform, 'translate(-50%, -50%)', 'the stick re-centres');
});

test('buttons fire once per tap (no ghost or double fire) and let go with their own finger', () => {
  const { t } = rig(); const jump = btn('jump');
  t.down(ev(5, 800, 300, 0, jump)); assert.equal(t.jump, true);
  t.down(ev(6, 800, 300, 10, jump)); assert.equal(t.held.size, 1, 'a ghost second press on the same button is ignored');
  t.up(ev(5, 800, 300, 50)); assert.equal(t.jump, false);
});

test('tap uses, hold mines (after the hold time), lost touch ends and screens opening let everything go', async () => {
  const { t, game, acts } = rig();
  t.down(ev(7, 600, 200, 0)); t.up(ev(7, 600, 200, 60)); assert.deepEqual(acts, ['use'], 'a quick tap uses once');
  t.down(ev(8, 600, 200, 100)); for (const e of t.look.g.poll(100 + GESTURE.holdMs + 10)) t.gesture(e);
  assert.ok(acts.includes('mine') && game.mouse.left, 'held past the timer: mining');
  t.down(ev(9, 100, 300, 120)); t.down(ev(10, 800, 300, 130, btn('jump')));
  t.sweep([]); await new Promise(r => setTimeout(r, 5));   // Safari lost every end: nothing on the glass
  assert.equal(t.stick, null); assert.equal(t.look, null); assert.equal(t.held.size, 0); assert.equal(t.jump, false); assert.equal(game.mouse.left, false, 'mining stops');
  t.down(ev(11, 100, 300, 200)); t.down(ev(12, 600, 200, 210)); t.reset(true); assert.equal(t.stick, null); assert.equal(t.look, null);
});

test('Leif: the joystick keeps its finger when it slides over buttons and the HUD', () => {
  const { t, acts } = rig(); const jump = btn('jump'), inv = btn('inv');
  t.down(ev(1, 120, 300, 0));
  for (let k = 1; k <= 20; k++) { const e = ev(1, 120 + k * 30, 300 - k * 4, k * 16, k % 2 ? jump : inv); t.move(e); }   // the thumb slides across the jump and inventory buttons
  assert.equal(t.stick.id, 1, 'still the stick'); assert.ok(t.stick.out.strafe > 0.5, 'and still steering');
  assert.equal(t.jump, false); assert.equal(t.held?.size || 0, 0); assert.deepEqual(acts, [], 'no button pressed by a sliding finger');
  t.up(ev(1, 700, 220, 400, jump)); assert.equal(t.stick, null); assert.equal(t.jump, false, 'lifting over a button presses nothing');
});

test('Leif: taps, holds and buttons with the other thumb never reset or freeze the joystick', async () => {
  const { t, game, acts } = rig();
  t.down(ev(1, 100, 300, 0)); t.move(ev(1, 100, 240, 10)); const out = t.stick.out;
  t.down(ev(2, 600, 200, 20)); t.up(ev(2, 600, 200, 70));                                   // a tap: use
  t.sweep([{ identifier: 1 }]);                                                             // the tap's touchend, the stick still down
  t.down(ev(3, 600, 200, 100)); for (const e of t.look.g.poll(100 + GESTURE.holdMs + 10)) t.gesture(e); t.up(ev(3, 600, 200, 900));   // a hold: mine
  t.down(ev(4, 800, 300, 950, btn('jump'))); t.up(ev(4, 800, 300, 990));                   // a button
  t.sweep([{ identifier: 1 }]); await new Promise(r => setTimeout(r, 5));
  assert.equal(t.stick?.id, 1, 'the stick is still held'); assert.equal(t.stick.out, out, 'and still steering the same way');
  t.move(ev(1, 160, 300, 1000)); assert.ok(t.stick.out.strafe > 0.5, 'it keeps answering');
  assert.ok(acts.includes('use') && acts.includes('mine')); assert.equal(game.mouse.left, false, 'the hold let go');
  const o = t.merge({ forward: 0, strafe: 0 }, true); assert.ok(o.strafe > 0.5, 'the game still reads the stick');
});
