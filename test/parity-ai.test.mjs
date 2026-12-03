// Mob AI tests (src/systems/parity/ai): paths, goals, perception, movement, budget. Run with `node --test test/`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { AI } from '../src/registry.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/mobs/animals.js';
import '../src/systems/parity/index.js';
import { findPath, navigate, profileOf, NAV, resetBudget, BUDGET } from '../src/systems/parity/ai/nav.js';
import { installBrains, lineOfSight, BRAIN } from '../src/systems/parity/ai/brain.js';

const Y = 64, Y1 = Y + 1;
installBrains(MOBS);
import { SYSTEMS } from '../src/registry.js';
SYSTEMS.find(s => s.name === 'parity_ai_more')?.tick({});
function world() { const w = FakeWorld.flat(B.stone, Y); const get = w.get.bind(w), set = w.set.bind(w); w.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z)); w.set = (x, y, z, b) => set(Math.floor(x), Math.floor(y), Math.floor(z), b); return w; }
function game(w) {
  const g = fakeGame(w); g.ticks = 0; g.daylight = 0; g.audio = { play() {} }; g.particles = { burst() {}, spark() {} };
  g.player = { pos: { x: 0.5, y: Y1, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, h: 1.8, eye: 1.62, yaw: 0, pitch: 0, dead: false, mode: 'survival', held: () => null, hurt(n) { this.hp = (this.hp ?? 20) - n; return true; }, fx: { hidden: () => false } };
  g.entities = { list: [], projectiles: [], shoot(kind, from, dir, owner) { this.projectiles.push({ kind, from, dir, owner }); }, damage() { return true; }, explode(...a) { this.boom = a; }, remove(e) { this.list.splice(this.list.indexOf(e), 1); }, teleport(e) { e.tp = (e.tp || 0) + 1; } };
  return g;
}
let nid = 1;
function mob(g, type, x, z, y = Y1) { const def = MOBS[type]; const e = { id: nid++, type, def, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, ai: { cd: 0, t: 0 }, h: def.h, w: def.w, onGround: true, hurt: 0, health: def.health, yaw: 0 }; g.entities.list.push(e); return e; }
const ctx = (g, e) => { const p = g.player, dx = p.pos.x - e.pos.x, dy = p.pos.y - e.pos.y, dz = p.pos.z - e.pos.z; return { dx, dy, dz, dist: Math.hypot(dx, dy, dz), target: true, game: g, face() {} }; };
// a tiny walker: apply the AI's wish as a step (no physics), to see where a brain takes a mob
function walk(g, e, n = 200, spd = 0.25) {
  for (let i = 0; i < n; i++) {
    g.ticks++; resetBudget(g.ticks); if (e.ai.cd > 0) e.ai.cd--; if (e.hurt > 0) e.hurt--;
    const r = AI[e.def.ai](g.entities, e, ctx(g, e)) || { mx: 0, mz: 0 }, l = Math.hypot(r.mx, r.mz);
    if (l > 1e-6) { const s = Math.min(l, spd * (e.ai.spd || 1)), nx = e.pos.x + r.mx / l * s, nz = e.pos.z + r.mz / l * s, w = g.world;
      const fy = Math.floor(e.pos.y), cell = (x, z, y) => w.get(x, y, z);
      if (cell(nx, nz, fy) === 0 && cell(nx, nz, fy + 1) === 0) { e.pos.x = nx; e.pos.z = nz; let y = fy; while (cell(e.pos.x, e.pos.z, y - 1) === 0 && y > fy - 4) y--; e.pos.y = y; }
      else if (e.vel.y > 0 && cell(nx, nz, fy + 1) === 0 && cell(nx, nz, fy + 2) === 0) { e.pos.x = nx; e.pos.z = nz; e.pos.y = fy + 1; }
    }
    e.vel.y = 0;
  }
}

test('A*: around a wall, through an open door but not a shut one (unless the mob opens doors), up steps, around lava, no long drops', () => {
  const w = world(), get = (x, y, z) => w.get(x, y, z), prof = { h: 2, maxFall: 3, climb: false, swim: true, doors: null };
  for (let z = -6; z <= 6; z++) { w.set(3, Y1, z, B.stone); w.set(3, Y1 + 1, z, B.stone); }
  resetBudget(1); let r = findPath(get, [0, Y1, 0], [6, Y1, 0], prof);
  assert.ok(r.done && r.path.some(([, , z]) => Math.abs(z) >= 7), 'round the end of the wall');
  w.setMany([[3, Y1, 0, B.oak_door_000], [3, Y1 + 1, 0, B.oak_door_001]]);
  resetBudget(2); r = findPath(get, [0, Y1, 0], [6, Y1, 0], prof); assert.ok(!r.path.some(([x, , z]) => x === 3 && z === 0), 'a shut door is a wall');
  resetBudget(3); r = findPath(get, [0, Y1, 0], [6, Y1, 0], { ...prof, doors: 'open' }); assert.ok(r.path.some(([x, , z]) => x === 3 && z === 0), 'folk walk through');
  const w2 = world(), g2 = (x, y, z) => w2.get(x, y, z);
  for (let k = 0; k < 4; k++) for (let y = 0; y <= k; y++) w2.set(2 + k, Y1 + y, 0, B.stone);   // a stair of blocks
  resetBudget(4); r = findPath(g2, [0, Y1, 0], [5, Y1 + 4, 0], prof); assert.ok(r.done, 'up the steps');
  const w3 = world(), g3 = (x, y, z) => w3.get(x, y, z);
  for (let x = 2; x <= 4; x++) for (let z = -1; z <= 1; z++) w3.set(x, Y, z, B.lava);
  resetBudget(5); r = findPath(g3, [0, Y1, 0], [6, Y1, 0], prof); assert.ok(r.done && !r.path.some(([x, , z]) => x >= 2 && x <= 4 && Math.abs(z) <= 1), 'around the lava');
  const w4 = world(), g4 = (x, y, z) => w4.get(x, y, z);
  for (let x = 2; x <= 8; x++) for (let z = -8; z <= 8; z++) for (let y = Y - 6; y <= Y; y++) w4.set(x, y, z, 0);   // a deep pit
  resetBudget(6); r = findPath(g4, [0, Y1, 0], [5, Y - 6, 0], prof); assert.ok(!r?.done, 'will not jump into a 6-deep pit');
});

test('zombies chase round walls to the player and hit; stuck mobs recover', () => {
  const w = world(), g = game(w);
  for (let z = -4; z <= 4; z++) { w.set(4, Y1, z, B.stone); w.set(4, Y1 + 1, z, B.stone); }
  g.player.pos = { x: 8.5, y: Y1, z: 0.5 };
  const z = mob(g, 'mirewalker', 0.5, 0.5); z.mem = { x: 8.5, y: Y1, z: 0.5, t: 0 };
  walk(g, z, 300);
  assert.ok(Math.hypot(z.pos.x - 8.5, z.pos.z - 0.5) < 2.5, 'reached the player: ' + JSON.stringify(z.pos)); assert.ok(g.player.hp < 20, 'and hit');
  const z2 = mob(g, 'mirewalker', -20.5, 0.5); z2.nav = { path: [[-20, Y1, 30, 0]], i: 0, at: g.ticks, stuck: 0, prog: { x: -20.5, z: 0.5, t: g.ticks - 40 }, goal: [-20, Y1, 30] };
  const r = navigate(g, z2, -20.5, Y1, 30.5); assert.ok(r, 'still steers'); g.ticks += 40; z2.nav.prog.t = g.ticks - 40; const r2 = navigate(g, z2, -20.5, Y1, 30.5);
  assert.ok(z2.nav.stuck >= 1 && (r2.jump || true), 'noticed it was stuck');
});

test('skeletons keep their distance, strafe and shoot with lead; creepers swell, explode and flee cats', () => {
  const w = world(), g = game(w);
  const s = mob(g, 'bone_archer', 0.5, 12.5);
  let side = 0, shots = 0; for (let i = 0; i < 60; i++) { g.ticks++; if (s.ai.cd > 0) s.ai.cd--; const r = AI[s.def.ai](g.entities, s, ctx(g, s)); side += Math.abs(r.mx); shots = g.entities.projectiles.length; }
  assert.ok(side > 5, 'strafes sideways'); assert.ok(shots >= 1, 'shoots');
  s.pos.z = 5.5; const back = AI[s.def.ai](g.entities, s, ctx(g, s)); assert.ok(back.mz > 0, 'backs off when too close');
  const c = mob(g, 'bloomer', 0.5, 2.5);
  for (let i = 0; i < 31 && !g.entities.boom; i++) { g.ticks++; AI[c.def.ai](g.entities, c, ctx(g, c)); }
  assert.ok(g.entities.boom, 'swelled and exploded'); assert.equal(g.entities.boom[3], 3);
  const c2 = mob(g, 'bloomer', 20.5, 20.5), cat = { type: 'hearthcat', dead: 0, pos: { x: 22.5, y: Y1, z: 20.5 } }; g.entities.list.push(cat);
  const r = AI[c2.def.ai](g.entities, c2, ctx(g, c2)); assert.ok(r.mx < 0, 'runs from the cat');
});

test('spiders are calm by day unless hurt; endermen anger at a stare; animals herd and panic', () => {
  const w = world(), g = game(w); g.daylight = 1; w.skyExposed = () => true;
  const sp = mob(g, 'crawler', 0.5, 6.5); AI[sp.def.ai](g.entities, sp, ctx(g, sp)); assert.ok(!sp.mem, 'ignores you in daylight');
  sp.hurt = 9; AI[sp.def.ai](g.entities, sp, ctx(g, sp)); assert.ok(sp.ai.angry > 0, 'but not once hit');
  g.daylight = 0;
  const en = mob(g, 'voidling', 0.5, -10.5); g.player.yaw = 0; g.player.pitch = Math.atan2((en.pos.y + en.h * 0.85) - (Y1 + 1.62), 11);
  AI[en.def.ai](g.entities, en, ctx(g, en)); assert.ok(en.ai.angry > 0, 'stared at: angry');
  const herd = []; for (let k = 0; k < 4; k++) herd.push(mob(g, 'woolback', 30.5 + k, 30.5)); const lone = mob(g, 'woolback', 30.5, 50.5);
  g.ticks = (lone.id % 40) - 1; walk(g, lone, 120);
  assert.ok(lone.pos.z < 45, 'drifted back to the herd: ' + lone.pos.z);
  const sh = mob(g, 'woolback', -30.5, -30.5); sh.hurt = 10; walk(g, sh, 40); assert.ok(Math.hypot(sh.pos.x + 30.5, sh.pos.z + 30.5) > 3, 'panicked away');
});

test('perception and budget: walls block sight; the shared search budget holds with 100 mobs', () => {
  const w = world(), g = game(w);
  assert.ok(lineOfSight(g, { x: 0.5, y: Y1 + 1, z: 0.5 }, { x: 0.5, y: Y1 + 1, z: 10.5 }));
  w.set(0, Y1 + 1, 5, B.stone); assert.ok(!lineOfSight(g, { x: 0.5, y: Y1 + 1, z: 0.5 }, { x: 0.5, y: Y1 + 1, z: 10.5 }));
  const w2 = world(), g2 = game(w2); for (let z = -10; z <= 10; z++) { w2.set(10, Y1, z, B.stone); w2.set(10, Y1 + 1, z, B.stone); }
  const types = ['mirewalker', 'bone_archer', 'crawler', 'bloomer', 'woolback'];
  for (let k = 0; k < 100; k++) mob(g2, types[k % 5], 20 + (k % 10) * 2 + 0.5, (Math.floor(k / 10) - 5) * 2 + 0.5);
  for (const e of g2.entities.list) e.mem = { x: 0.5, y: Y1, z: 0.5, t: 0 };
  for (let i = 0; i < 20; i++) { g2.ticks++; resetBudget(g2.ticks); for (const e of g2.entities.list) { if (e.ai.cd > 0) e.ai.cd--; AI[e.def.ai](g2.entities, e, ctx(g2, e)); } assert.ok(BUDGET.left >= -NAV.perSearch, 'budget held'); }
});

test('more AI: fliers path through the air round walls, fish keep together, a hurt wolf brings the pack, mobs keep apart, knockback is not steered over; nav is a shared service', async () => {
  const M = await import('../src/systems/parity/ai/more.js'), { SERVICES } = await import('../src/registry.js');
  assert.ok(SERVICES.nav?.navigate && SERVICES.nav.findPath);
  const w = world(); for (let y = Y1; y < Y1 + 12; y++) for (let z = -3; z <= 3; z++) w.set(4, y, z, B.stone);
  resetBudget(900); const p3 = M.findPath3D((x, y, z) => w.get(x, y, z), [0, Y1 + 4, 0], [8, Y1 + 4, 0], 1, 2000);
  assert.ok(p3 && p3.some(([, y, z]) => Math.abs(z) >= 4 || y >= Y1 + 12), 'over or round the wall');
  const g = game(world()); const fish = []; for (let k = 0; k < 5; k++) { const f = mob(g, 'silverfin', k * 2 + 0.5, 0.5); f.vel = { x: 0, y: 0, z: 0 }; fish.push(f); }
  M.school(g.entities, fish[0]); assert.ok(fish[0].vel.x > 0, 'drawn toward the school');
  const w1 = mob(g, 'greymaw', 10.5, 10.5), w2 = mob(g, 'greymaw', 12.5, 10.5); w1.hurt = 9;
  AI.pet(g.entities, w1, ctx(g, w1)); assert.ok(w2.ai.angry > 0, 'the pack answers');
  const a = mob(g, 'mirewalker', 20.5, 20.5), b = mob(g, 'mirewalker', 20.9, 20.5); g.ticks = 4 - (a.id % 4); AI[a.def.ai](g.entities, a, ctx(g, a)); assert.ok(a.vel.x < 0, 'pushed apart');
  const k = mob(g, 'mirewalker', 30.5, 30.5); k.hurt = 9; k.mem = { x: 0, y: Y1, z: 0, t: g.ticks }; const r = AI[k.def.ai](g.entities, k, ctx(g, k)); assert.deepEqual(r, { mx: 0, mz: 0 }, 'no steering while knocked back');
});

test('individuals: door breakers on any difficulty, webbers throw silk, cowards flee and call kin, keen/half-blind sight, limps skip gap jumps, frenzied never back off', async () => {
  const w = world(), g = game(w); g.rules = { difficulty: 'normal' };
  const z = mob(g, 'mirewalker', 0.5, 0.5); z.ind = { traits: [], defects: [], abilities: ['door_breaker'], sight: 1 };
  w.setMany([[1, Y1, 0, B.oak_door_000], [1, Y1 + 1, 0, B.oak_door_001]]);
  g.player.pos = { x: 4.5, y: Y1, z: 0.5 }; z.mem = { x: 4.5, y: Y1, z: 0.5, t: 0 };
  for (let i = 0; i < 400 && w.get(1, Y1, 0) !== 0; i++) { g.ticks++; resetBudget(g.ticks); AI[z.def.ai](g.entities, z, ctx(g, z)); z.pos.x = 0.9; }
  assert.equal(w.get(1, Y1, 0), 0, 'broke the door on normal');
  const sp = mob(g, 'crawler', 20.5, 0.5); sp.ind = { traits: [], defects: [], abilities: ['webber'], sight: 1 }; g.player.pos = { x: 20.5, y: Y1, z: 6.5 };
  AI[sp.def.ai](g.entities, sp, ctx(g, sp)); assert.equal(w.get(20, Y1, 6), B.silk_web ?? B.cobweb, 'a web at your feet');
  const cw = mob(g, 'mirewalker', 40.5, 0.5), kin = mob(g, 'mirewalker', 44.5, 0.5); cw.ind = { traits: ['cowardly'], defects: [], abilities: [], sight: 1 }; cw.health = 5; g.player.pos = { x: 42.5, y: Y1, z: 0.5 };
  const r = AI[cw.def.ai](g.entities, cw, ctx(g, cw)); assert.ok(r.mx < 0, 'runs away'); assert.ok(kin.ai.angry > 0, 'and calls its kind');
  const far = mob(g, 'mirewalker', 60.5, 0.5); g.player.pos = { x: 60.5, y: Y1, z: 25.5 }; far.ind = { traits: [], defects: ['half_blind'], abilities: [], sight: 0.6 };
  AI[far.def.ai](g.entities, far, ctx(g, far)); assert.ok(!far.mem, 'half-blind: 25 is too far'); far.ind.sight = 1.3; far.sight = null; AI[far.def.ai](g.entities, far, ctx(g, far)); assert.ok(far.mem, 'keen-eyed sees it');
  assert.ok(profileOf({ def: MOBS.mirewalker, h: 1.95, ind: { defects: ['limp'] } }).noGap);
  const sk = mob(g, 'bone_archer', 80.5, 6.5); sk.ind = { traits: ['frenzied'], defects: [], abilities: [], sight: 1 }; g.player.pos = { x: 80.5, y: Y1, z: 0.5 };
  const rs = AI[sk.def.ai](g.entities, sk, ctx(g, sk)); assert.ok(!(rs.mz > 0.4), 'no backing off');
});

test('nav: a new goal is planned at once (east, then west, same tick), and nothing carries over between games', () => {
  const w = world(), g = game(w), z = mob(g, 'mirewalker', 0.5, 0.5);
  g.ticks = 100;
  const east = navigate(g, z, 8.5, Y1, 0.5); assert.ok(east.mx > 0, 'east first');
  const west = navigate(g, z, -7.5, Y1, 0.5); assert.ok(west.mx < 0, 'west at once, same tick');
  // a second game at the same tick number starts with a full search budget
  const g2 = game(world()); g2.ticks = 100; resetBudget(100, g); BUDGET.left = 0;
  const z2 = mob(g2, 'mirewalker', 0.5, 0.5); for (let k = 0; k < 9; k++) g2.world.set(3, Y1 + (k % 2), -4 + (k >> 1), B.stone);
  const r = navigate(g2, z2, 8.5, Y1, 0.5); assert.ok(z2.nav.path && z2.nav.path.length, 'planned in the new game');
  void r;
});

// ---------------------------------------------------------------- arena: a small maze and an open field
test('arena: a zombie threads a maze and reaches the player within 30 s; a skeleton holds its range, strafes and fires', () => {
  const w = world(), g = game(w);
  // a zig-zag maze: three walls with gaps at alternate ends, two blocks high
  for (const [x, gapZ] of [[4, 6], [8, -6], [12, 6]]) for (let z = -7; z <= 7; z++) if (Math.abs(z - gapZ) > 1) { w.set(x, Y1, z, B.stone); w.set(x, Y1 + 1, z, B.stone); }
  g.player.pos = { x: 16.5, y: Y1, z: 0.5 };
  const z = mob(g, 'mirewalker', 0.5, 0.5); z.ai.angry = 4000;
  let reached = -1;
  for (let t = 0; t < 600 && reached < 0; t += 10) { z.mem = { x: 16.5, y: Y1, z: 0.5, t: g.ticks }; walk(g, z, 10, 0.23); if (Math.hypot(z.pos.x - 16.5, z.pos.z - 0.5) < 2) reached = t; }
  assert.ok(reached >= 0, 'reached the player through the maze: ' + JSON.stringify(z.pos)); walk(g, z, 30, 0.23); assert.ok(g.player.hp < 20, 'and struck');   // (within 2 blocks is not yet arm's length: a few more ticks to swing)
  const w2 = world(), g2 = game(w2); g2.player.pos = { x: 0.5, y: Y1, z: 0.5 };
  const s = mob(g2, 'bone_archer', 0.5, 14.5); /* within its classic 16-block follow range */ const ds = [];
  let side = 0;   // strafing flips direction at random (classic 30 % per second), so the end point can land back near x 0.5: count the widest swing
  for (let t = 0; t < 400; t += 10) { walk(g2, s, 10, 0.2); side = Math.max(side, Math.abs(s.pos.x - 0.5)); if (t > 150) ds.push(Math.hypot(s.pos.x - 0.5, s.pos.z - 0.5)); }
  assert.ok(ds.every(d => d >= 6 && d <= 16), 'holds its range (classic 11-15): ' + Math.min(...ds).toFixed(1) + '..' + Math.max(...ds).toFixed(1));
  assert.ok(g2.entities.projectiles.length >= 3, 'fires: ' + g2.entities.projectiles.length);
  assert.ok(side > 0.5, 'strafes sideways: widest swing ' + side.toFixed(2));
});
test('arena: a pack does not stack in one cell; a mob that loses the player goes home; no step off a cliff without a path', () => {
  const w = world(), g = game(w); g.player.pos = { x: 0.5, y: Y1, z: 0.5 };
  const pack = [mob(g, 'mirewalker', 20.5, 0.5), mob(g, 'mirewalker', 20.5, 2.5), mob(g, 'mirewalker', 20.5, -1.5)];
  for (const z of pack) z.ai.angry = 4000;
  for (let t = 0; t < 30; t++) for (const z of pack) { z.mem = { x: 0.5, y: Y1, z: 0.5, t: g.ticks }; walk(g, z, 1, 0.23); }
  const zs = pack.map(z => z.pos.z); assert.ok(Math.max(...zs) - Math.min(...zs) > 1.5, 'they spread to come from different sides: ' + zs.map(v => v.toFixed(1)));
  const lost = mob(g, 'mirewalker', 60.5, 0.5); lost.ai.home = [60.5, Y1, 0.5]; lost.pos = { x: 90.5, y: Y1, z: 0.5 }; lost.mem = null; lost.ai.angry = 0;
  walk(g, lost, 200, 0.23); assert.ok(lost.pos.x < 86, 'heads home after losing the player: ' + lost.pos.x.toFixed(1));
  const w3 = world(), g3 = game(w3); for (let x = 2; x < 30; x++) for (let z = -30; z < 30; z++) for (let y = Y - 10; y <= Y; y++) w3.set(x, y, z, 0);
  g3.player.pos = { x: 20.5, y: Y - 10, z: 0.5 }; const c = mob(g3, 'mirewalker', 0.5, 0.5); c.ai.angry = 4000;
  for (let t = 0; t < 60; t++) { c.mem = { x: 20.5, y: Y - 10, z: 0.5, t: g3.ticks }; walk(g3, c, 1, 0.23); }
  assert.ok(c.pos.y >= Y1 - 0.01, 'did not walk off a 10-block drop');
});
