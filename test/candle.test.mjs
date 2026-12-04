// the corpse candle: only on its nights, only along a safe way, centered hitbox/targeting, steers around obstacles, waits and leads cleanly, gives once at the end
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/content/index.js';
const { BY_NAME: B } = await import('../src/blocks.js');
const { MOBS } = await import('../src/entities.js');
const { rayAABB } = await import('../src/physics.js');
const { individualOf } = await import('../src/mobs/individual.js');
const { deathTick } = await import('../src/mobs/death.js');
const C = await import('../src/mobs/candle.js');

function world(top = () => 64, get = () => 0, extra = {}) {
  const list = [], drops = [], toasts = [], sounds = [], bursts = [], glints = [];
  const E = {
    list,
    spawn(type, x, y, z) {
      const def = MOBS[type];
      const e = { id: list.length + 1, type, def, w: def.w, h: def.h, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, ai: {}, skin: 1, hurt: 0 };
      list.push(e);
      return e;
    },
    dropItem: (id, n, x, y, z) => drops.push([id, n, x, y, z]),
  };
  const g = {
    entities: E,
    time: 15000,
    seed: 7,
    player: { pos: { x: 0, y: 65, z: 0 }, ...(extra.player || {}) },
    world: { dim: 0, top, get, skyExposed: () => true, ...(extra.world || {}) },
    ui: { toast: (m, k) => toasts.push([m, k]) },
    audio: { play: (s) => sounds.push(s) },
    particles: { burst: (...a) => bursts.push(a), glints: (...a) => glints.push(a) },
  };
  E.game = g;
  return { g, E, list, drops, toasts, sounds, bursts, glints };
}
const night = () => { for (let d = 1; d < 400; d++) if (C.burnsOn(7, d)) return d; };

test('no way over a drop or through water, so none is lit there', () => {
  const cliff = world((x, z) => (Math.hypot(x, z) > 24 ? 40 : 64));
  assert.equal(C.lightCandle(cliff.g), null);
  const sea = world(() => 64, () => B.water);
  assert.equal(C.lightCandle(sea.g), null);
});

test('chasm between player and spawn point, 1-block ravine, walls, overhangs and hazards are rejected', () => {
  // moat/ravine at radius 5..6 between player (0) and spawn (11)
  const moat = world((x, z) => (Math.hypot(x, z) >= 4.5 && Math.hypot(x, z) <= 6.5 ? 40 : 64));
  assert.equal(C.lightCandle(moat.g), null);

  // 1-block-wide ravine right on a straight ray at x = 18 (old step=2 skipped right over it)
  const crackW = {
    top: (x, z) => (x === 18 ? 48 : 64),
    get: () => 0,
  };
  assert.equal(C.wayFrom(crackW, 11, 64, 0, 1, 0), null);

  // 2-block vertical wall (stone at y=65, 66) blocks straight ray
  const wallW = {
    top: (x, z, from) => (x === 16 ? Math.min(from, 66) : 64),
    get: (x, y) => (x === 16 && y >= 64 && y <= 66 ? B.stone : y <= 64 ? B.grass : 0),
  };
  assert.equal(C.wayFrom(wallW, 11, 64, 0, 1, 0), null);

  // low overhang (solid at top + 2 = 66) blocks headroom
  const lowCeilingW = {
    top: (x, z, from) => (x === 16 && from >= 66 ? 66 : 64),
    get: (x, y) => (x === 16 && y === 66 ? B.stone : y <= 64 ? B.grass : 0),
  };
  assert.equal(C.wayFrom(lowCeilingW, 11, 64, 0, 1, 0), null);

  // lava and fire hazards rejected
  const lavaW = { top: () => 64, get: (x, y) => (x === 16 && y === 65 ? B.lava : y <= 64 ? B.stone : 0) };
  assert.equal(C.wayFrom(lavaW, 11, 64, 0, 1, 0), null);

  // diagonal 1-block-wide rift along x + z === 30 cannot be clipped across diagonally
  const diagRift = {
    top: (x, z) => (x + z === 30 ? 45 : 64),
    get: () => 0,
  };
  assert.equal(C.wayFrom(diagRift, 10, 64, 10, 1, 1), null);

  // cliff right next to the destination stop (unsafe footing for drops) rejected
  const cliffEdge = {
    top: (x, z) => (x >= 46 ? 40 : 64),
    get: () => 0,
  };
  assert.equal(C.wayFrom(cliffEdge, 11, 64, 0, 1, 0), null);
});

test('walks under tree canopy and steers around a single trunk obstacle', () => {
  // oak leaves canopy at y=68 over open forest floor at y=64 (air at 65..67)
  const woods = {
    top: (x, z, from) => (from >= 68 ? 68 : 64),
    get: (x, y) => (y === 68 ? B.oak_leaves : y <= 64 ? B.grass : 0),
  };
  const wayUnder = C.wayFrom(woods, 11, 64, 0, 1, 0);
  assert.ok(wayUnder && wayUnder.length >= 10, 'passes under tree canopy');
  assert.ok(wayUnder.every(([, y]) => y === 64), 'stays on the forest floor, never on leaves');

  // single 1x1 oak log trunk right at (20, 65..67, 0) on an otherwise open plain
  const tree = {
    top: (x, z, from) => (x === 20 && z === 0 ? Math.min(from, 67) : 64),
    get: (x, y, z) => (x === 20 && z === 0 && y >= 65 && y <= 67 ? B.oak_log : y <= 64 ? B.grass : 0),
  };
  const wayAround = C.wayFrom(tree, 11, 64, 0, 1, 0);
  assert.ok(wayAround && wayAround.length >= 10, 'steers smoothly around a lone trunk');
  assert.ok(wayAround.every(([px, , pz]) => !(Math.floor(px) === 20 && Math.floor(pz) === 0)), 'never steps through the trunk');
});

test('destination prefers dark open ground and forward player gaze', () => {
  // +X side is brightly lit by torches; -X side is dark
  const { g } = world(() => 64, () => 0, {
    world: { blockLightAt: (x) => (x > 0 ? 14 : 0) },
  });
  const e = C.lightCandle(g, () => 0.25);
  assert.ok(e);
  const stop = e.ai.way[e.ai.way.length - 1];
  assert.ok(stop[0] < 0, `leads into the dark side (got x=${stop[0].toFixed(1)})`);

  // player facing -Z (yaw = 0) on uniform dark plain: spawns in forward hemisphere
  const { g: g2 } = world(() => 64, () => 0, { player: { yaw: 0 } });
  const e2 = C.lightCandle(g2, () => 0.5);
  assert.ok(e2);
  assert.ok(e2.pos.z < 0, `appears ahead of the player gaze (got z=${e2.pos.z.toFixed(1)})`);
});

test('once a night, only at night on its day', () => {
  C.corpseCandle.load(null);
  const { g, list } = world(), day = night();
  g.time = 1000; assert.equal(C.tickCandle(g, day), null);
  g.time = 15000; assert.ok(C.tickCandle(g, day));
  list[0].dead = 1; assert.equal(C.tickCandle(g, day), null);
  C.corpseCandle.load(C.corpseCandle.save()); assert.equal(C.tickCandle(g, day), null);
});

test('it waits, leads when followed, stops at the end and gives once', () => {
  const { g, E, drops, toasts } = world(), e = C.lightCandle(g, () => 0.25);
  const step = () => {
    const p = g.player.pos, dx = p.x - e.pos.x, dz = p.z - e.pos.z;
    C.AI_step(E, e, { game: g, dist: Math.hypot(dx, dz) });
    e.pos.x += e.vel.x; e.pos.y += e.vel.y; e.pos.z += e.vel.z;
  };
  const x0 = e.pos.x; for (let k = 0; k < 100; k++) step();
  assert.ok(Math.abs(e.pos.x - x0) < 0.1 && !e.dead, 'waits while you stand off');
  // early interaction: no loot, flame leans/advances a step ahead
  const i0 = e.ai.i;
  C.take({ game: g, ent: e });
  assert.equal(drops.length, 0);
  assert.ok(e.ai.i > i0 && e.ai.lean > 0, 'early reach makes the flame lean forward');
  assert.ok(toasts.length === 1);
  for (let k = 0; k < 2000 && !e.ai.arrived; k++) { g.player.pos.x = e.pos.x - 3; g.player.pos.z = e.pos.z; step(); }
  assert.ok(e.ai.arrived && !e.dead); assert.ok(e.pos.x - x0 > C.CANDLE.way - 2, 'went the whole way');
  C.take({ game: g, ent: e }); C.take({ game: g, ent: e }); assert.equal(drops.length, 2); assert.ok(e.dead);
});

test('advances when player walks ahead and stops safely if path ahead is broken mid-journey', () => {
  let pitAt = 1e9;
  const { g, E } = world((x) => (x >= pitAt ? 40 : 64), () => 0);
  const e = C.lightCandle(g, () => 0.25);
  const step = () => {
    const p = g.player.pos, dx = p.x - e.pos.x, dz = p.z - e.pos.z;
    C.AI_step(E, e, { game: g, dist: Math.hypot(dx, dz) });
    e.pos.x += e.vel.x; e.pos.y += e.vel.y; e.pos.z += e.vel.z;
  };
  // player walks slightly past the candle toward waypoint 1
  g.player.pos.x = e.pos.x + 2.5;
  step();
  assert.ok(e.ai.i >= 1, 'advances waypoint when player walks ahead of it');

  // walk partway then dig a pit across the path ahead
  for (let k = 0; k < 120 && e.ai.i < 5; k++) { g.player.pos.x = e.pos.x - 2.5; step(); }
  assert.ok(e.ai.i >= 4);
  pitAt = Math.floor(e.ai.way[e.ai.i + 1][0]);
  for (let k = 0; k < 120 && !e.ai.arrived && !e.dead; k++) { g.player.pos.x = e.pos.x - 2.5; step(); }
  assert.ok(e.ai.arrived && !e.dead, 'stops safely before a newly dug pit instead of leading into it');
  assert.ok(e.pos.x < pitAt, 'never crosses into the pit');
});

test('stuck recovery nudges past a mid-flight block instead of wedging forever', () => {
  const { g, E } = world(), e = C.lightCandle(g, () => 0.25);
  e.ai.i = 1;
  g.player.pos.x = e.pos.x - 2;
  const x0 = e.pos.x;
  // simulate move() clipping horizontal progress to 0 for 32 ticks
  for (let k = 0; k < 35; k++) C.AI_step(E, e, { game: g, dist: 2 });
  assert.ok(e.pos.x > x0 + 0.2, `stuck recovery nudged candle forward (x0=${x0}, now=${e.pos.x})`);
});

test('struck or left behind, it goes out', () => {
  for (const [hurt, dist] of [[5, 3], [0, 60]]) {
    const { g, E } = world(), e = C.lightCandle(g); e.hurt = hurt; C.AI_step(E, e, { game: g, dist }); assert.ok(e.dead);
  }
});

test('only the flame shows, flame is centered inside its AABB, and aiming straight at it hits within survival reach', () => {
  const def = MOBS.corpse_candle;
  const m = def.model(1);
  assert.deepEqual(m.root.children.filter(c => c.visible), [m.head]);

  // verify visible flame (head cube 8/16 centered at +0.25 in head space) sits dead-center in [0, def.h]
  const s = m.root.scale.y;
  const flameMinY = m.head.position.y * s;
  const flameMaxY = (m.head.position.y + 0.5) * s;
  const flameCenterY = (flameMinY + flameMaxY) / 2;
  assert.ok(Math.abs(flameCenterY - def.h / 2) < 1e-6, `flame center ${flameCenterY} matches hitbox center ${def.h / 2}`);
  // even with entities.js +/-0.1 render bob, the visible flame stays inside [0, def.h]
  assert.ok(flameMinY - 0.1 >= 0 && flameMaxY + 0.1 <= def.h, 'flame stays inside hitbox across render bob');

  // raycast from a standing player (feet at 65, eye at 66.62) 2.2 blocks away straight at the arrived candle's visible flame
  const { g, E } = world(), e = C.lightCandle(g, () => 0.25);
  e.ai.i = e.ai.way.length - 1;
  e.pos.x = e.ai.way[e.ai.i][0]; e.pos.z = e.ai.way[e.ai.i][2]; e.pos.y = e.ai.way[e.ai.i][1] + C.CANDLE.stopHover;
  e.ai.arrived = true;
  const eye = { x: e.pos.x - 2.2, y: 65 + 1.62, z: e.pos.z };
  const aim = { x: e.pos.x, y: e.pos.y + flameCenterY, z: e.pos.z };
  const vx = aim.x - eye.x, vy = aim.y - eye.y, vz = aim.z - eye.z, vl = Math.hypot(vx, vy, vz);
  const dir = { x: vx / vl, y: vy / vl, z: vz / vl };
  const hw = e.w / 2;
  const hit = rayAABB(eye, dir, [e.pos.x - hw, e.pos.y, e.pos.z - hw], [e.pos.x + hw, e.pos.y + e.h, e.pos.z + hw]);
  assert.ok(hit && hit.t < 3, `ray aimed at visible flame hits hitbox inside survival reach (t=${hit?.t})`);

  // parity AI wrappers and individuals system leave corpse_candle untouched
  assert.equal(C.AI_step.paritySafe, true);
  assert.equal(C.AI_step.parityBody, true);
  assert.equal(individualOf(g, e), null);
  assert.equal(e.w, def.w);
  assert.equal(e.h, def.h);

  // dissolve particles are pale spirit motes, not dark purple void smoke
  const emitted = [];
  g.particles.emit = (o) => emitted.push(o);
  e.dead = 4; e.deathStyle = 'dissolve';
  deathTick(E, e);
  assert.ok(emitted.length > 0 && emitted.every(p => p.c === 0xb8c8d0 && p.em === true), 'dissolves into pale glowing motes');
});
