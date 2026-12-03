// Vault over fences (Leif 2026-12-01 144240: "as a player you should be able to parkour vault over fences by jumping
// and walking into them with an animation."): src/player.js tryVault / vaultStep / vaultCam against a fake world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { Player, VAULT } from '../src/player.js';

const Y = 10, Y1 = Y + 1;   // floor top at Y1; obstacles stand at y = Y1, running along x at z = FZ
const FZ = -3;
// player at (0.5, Y1, 0.5) facing -z (yaw 0), an obstacle row across x at z = FZ (layers: block ids from the floor up)
function scene(layers = [B.oak_fence], { ceiling = null } = {}) {
  const w = FakeWorld.flat(B.stone, Y);
  for (let x = -4; x <= 4; x++) layers.forEach((b, i) => w.set(x, Y1 + i, FZ, b));
  if (ceiling !== null) for (let x = -4; x <= 4; x++) for (let z = FZ - 2; z <= 1; z++) w.set(x, Y1 + ceiling, z, B.stone);
  const g = fakeGame(w); g.stepSound = () => {}; g.audio = { play() {} }; g.ui = { refresh() {}, hurtFlash() {}, toast() {} }; g.onDeath = () => {};
  const p = new Player(g); g.player = p; p.pos.set(0.5, Y1, 0.5); p.prev.copy(p.pos); p.yaw = 0; p.onGround = true;
  return { w, g, p };
}
const input = (o = {}) => ({ forward: 1, strafe: 0, jump: false, sneak: false, sprint: false, ...o });
// run n ticks: `inp(i)` gives the input each tick; returns whether a vault ever ran and the trace
function run(p, n, inp) {
  let vaulted = false; const trace = [];
  for (let i = 0; i < n; i++) { p.tick(inp(i)); if (p.vault) vaulted = true; trace.push([p.pos.x, p.pos.y, p.pos.z]); }
  return { vaulted, trace };
}
// sprint up to the fence, holding jump the whole way
const sprintJump = () => input({ sprint: true, jump: true });

test('sprint-jumping into a fence vaults over it and lands standing on the far side', () => {
  const { p } = scene([B.oak_fence]);
  const { vaulted } = run(p, 60, sprintJump);
  assert.ok(vaulted, 'a vault ran');
  assert.ok(p.pos.z < FZ, `past the fence (z ${p.pos.z.toFixed(2)})`);
  for (let i = 0; i < 20; i++) p.tick(input({ forward: 0 }));
  assert.ok(p.onGround, 'standing'); assert.ok(Math.abs(p.pos.y - Y1) < 1e-6, `on the floor (y ${p.pos.y})`);
  assert.equal(p.health, 20, 'no fall damage');
});

test('walking with jump held vaults a cobblestone wall and a closed gate too', () => {
  for (const b of [B.cobblestone_wall, B.oak_fence_gate_00]) {   // _00: axis 0, closed
    assert.ok(b, 'block exists');
    const { p } = scene([b]);
    const { vaulted } = run(p, 80, () => input({ jump: true }));
    assert.ok(vaulted, `vaulted ${b}`); assert.ok(p.pos.z < FZ, `past it (${b})`);
  }
});

test('no vault: a 2-high wall, no headroom, sneaking, not moving forward, flying, no jump', () => {
  { const { p } = scene([B.cobblestone_wall, B.cobblestone_wall]); const r = run(p, 60, sprintJump); assert.ok(!r.vaulted, '2-high wall'); assert.ok(p.pos.z > FZ + 0.5); }
  { const { p } = scene([B.stone, B.stone]); const r = run(p, 60, sprintJump); assert.ok(!r.vaulted, 'solid 2-high'); }
  { const { p } = scene([B.oak_fence], { ceiling: 3 }); const r = run(p, 60, sprintJump); assert.ok(!r.vaulted, 'ceiling 3 above the floor: no room over the fence'); assert.ok(p.pos.z > FZ + 0.5); }
  { const { p } = scene([B.oak_fence]); const r = run(p, 60, () => input({ sneak: true, jump: true })); assert.ok(!r.vaulted, 'sneaking'); }
  { const { p } = scene([B.oak_fence]); run(p, 30, () => input()); const r = run(p, 30, () => input({ forward: 0, jump: true })); assert.ok(!r.vaulted, 'jumping in place against it'); }
  { const { p } = scene([B.oak_fence]); const r = run(p, 60, () => input()); assert.ok(!r.vaulted, 'walking into it without a jump: vanilla, blocked'); assert.ok(p.pos.z > FZ + 0.5); }
  { const { p } = scene([B.oak_fence]); p.mode = 'creative'; p.flying = true; const r = run(p, 60, sprintJump); assert.ok(!r.vaulted, 'creative flight'); }
});

test('a 1-high block stays a plain jump (vanilla): no vault, the player hops up onto it', () => {
  const { p } = scene([B.stone]);
  const { vaulted, trace } = run(p, 60, sprintJump);
  assert.ok(!vaulted); assert.ok(trace.some(([, y, z]) => Math.abs(y - (Y1 + 1)) < 1e-6 && z < FZ + 1 && z > FZ), 'stood on top of it');
});

test('a block behind the fence: never vaults into it', () => {
  const { w, p } = scene([B.oak_fence]);
  for (let x = -4; x <= 4; x++) for (let y = Y1; y <= Y1 + 3; y++) w.set(x, y, FZ - 1, B.stone);
  const { vaulted } = run(p, 60, sprintJump);
  assert.ok(!vaulted);
});

test('the vault is driven by ticks: the same path at 20, 60 and 144 fps, the camera curve smooth and back to 0', () => {
  const sims = [20, 60, 144].map(fps => {
    const { p } = scene([B.oak_fence]);
    let acc = 0, ticks = 0, prevK = 0, maxJump = 0, maxK = 0; const path = [];
    for (let f = 0; f < fps * 3; f++) {
      acc += 1 / fps;
      while (acc >= 0.05 - 1e-9) { acc -= 0.05; p.tick(sprintJump()); ticks++; path.push(p.pos.toArray()); }
      const k = p.vaultCam(Math.min(1, acc / 0.05)); maxJump = Math.max(maxJump, Math.abs(k - prevK)); maxK = Math.max(maxK, k); prevK = k;
    }
    return { fps, ticks, path, end: p.pos.toArray(), maxJump, maxK, lastK: prevK };
  });
  for (const s of sims) {
    assert.equal(s.ticks, 60, `${s.fps} fps: 60 ticks in 3 s`);
    assert.deepEqual(s.path, sims[0].path, `${s.fps} fps: same tick path`);
    assert.ok(s.end[2] < FZ, `${s.fps} fps: over`);
    assert.ok(s.maxK > 0.9, `${s.fps} fps: the dip plays (${s.maxK})`);
    assert.equal(s.lastK, 0);
  }
  // smoothness: at 144 fps no frame-to-frame jump bigger than one frame's worth of the sine
  const fine = sims[2]; assert.ok(fine.maxJump < 0.2, `144 fps: smooth (${fine.maxJump})`);
  assert.ok(VAULT.ticks * 0.05 >= 0.35 && VAULT.ticks * 0.05 <= 0.5, 'lasts 0.35-0.5 s');
});
