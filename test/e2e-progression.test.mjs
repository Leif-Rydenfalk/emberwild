// The core progression chain end to end, on the real generator and the game's own portal code:
//   spawn on dry land -> caves under it and lava further down -> an obsidian frame lit into an Ember gate -> the Ember
//   Realm (lava sea, safe arrival) -> a void eye toward the nearest Keeper sanctum -> its twelve frames eyed wake the
//   gate -> the Void Isles (land under the arrival point).
// main.js (Game) pulls in three.js, so its portal methods (tryPortal, setEye, travel) are compiled from main.js's own
// source onto a small fake game here: the test runs exactly the code the game runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import '../src/gameplay_blocks.js';
import '../src/content/index.js';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import { WorldGen, CW, DIMS } from '../src/worldgen.js';
import { eyeFlight } from '../src/structgen/eye.js';
import { FakeWorld } from './fakeworld.mjs';

const SEED = 12345;
const MAIN = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
function method(name) {
  const i = MAIN.indexOf('\n  ' + name + '('); assert.ok(i > 0, 'Game.' + name + ' in main.js');
  let j = MAIN.indexOf('{', i), depth = 0;
  for (; j < MAIN.length; j++) { const c = MAIN[j]; if (c === '{') depth++; else if (c === '}' && --depth === 0) break; }
  return new Function('B', 'return function ' + MAIN.slice(i + 3, j + 1))(B);
}
const vec = (x, y, z) => ({ x, y, z, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; }, copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; } });
function fakeGame(gen) {
  const world = new FakeWorld({ dim: 0 }), flags = [];
  world.setDim = (d) => { world.dim = d; };
  const g = {
    gen, world, flags, arrival: null,
    player: { pos: vec(0, 0, 0), prev: vec(0, 0, 0), vel: vec(0, 0, 0), frozen: false, portalCooldown: 0, consumeHeld() {} },
    audio: { play() {} }, entities: { clear() {} }, events: { emit: (k, v) => flags.push(v) },
    respawnPoint: () => gen.spawnPoint(0),
  };
  for (const m of ['tryPortal', 'setEye', 'travel']) g[m] = method(m).bind(g);
  return g;
}
const column = (gen, dim, cx, cz, m = new Map()) => { const k = dim + ':' + cx + ',' + cz; let d = m.get(k); if (!d) m.set(k, d = gen.generateColumn(dim, cx, cz).slice()); return d; };
const cell = (d, x, y, z) => d[(x - Math.floor(x / CW) * CW) + ((z - Math.floor(z / CW) * CW) << 4) + (y << 8)];

test('progression: spawn -> caves and lava -> Ember Realm -> sanctum gate -> Void Isles', () => {
  const gen = new WorldGen(SEED), g = fakeGame(gen), cols = new Map();
  assert.deepEqual(DIMS, ['overworld', 'ember', 'void']);

  // 1. spawn: on dry ground, open sky above
  const sp = gen.spawnPoint(0), [sx, sy, sz] = sp.map(Math.floor);
  const sd = column(gen, 0, Math.floor(sx / CW), Math.floor(sz / CW), cols);
  assert.ok(cell(sd, sx, sy - 1, sz) > 0 && cell(sd, sx, sy - 1, sz) !== B.water, 'standing on ground');
  assert.equal(cell(sd, sx, sy, sz), 0, 'feet in the air');
  assert.equal(cell(sd, sx, sy + 1, sz), 0, 'head in the air');

  // 2. caves under the spawn, and lava further down (the deep layer below y -280)
  let caveAir = 0;
  for (let x = sx - 8; x < sx + 8; x++) for (let z = sz - 8; z < sz + 8; z++) {
    const d = column(gen, 0, Math.floor(x / CW), Math.floor(z / CW), cols), h = gen.col(x, z).h;
    for (let y = 5; y < h - 8; y++) if (cell(d, x, y, z) === 0) caveAir++;
  }
  assert.ok(caveAir > 100, `caves under the spawn (${caveAir} air cells)`);
  let lava = 0;
  for (let cy = -18; cy >= -22 && !lava; cy--) for (let dx = -3; dx <= 3 && !lava; dx++) {
    const s = gen.generateSection(0, Math.floor(sx / CW) + dx, cy, Math.floor(sz / CW));
    if (s && s.uniform === undefined) for (const v of s) if (v === B.lava) lava++;
  }
  assert.ok(lava > 0, 'lava down in the deep');

  // 3. an obsidian frame (4 x 5, a 2 x 3 opening) lit with the flint: the Ember gate
  const fx = sx + 3, fy = sy, fz = sz;
  for (let a = 0; a < 4; a++) for (let b = 0; b < 5; b++) if (a === 0 || a === 3 || b === 0 || b === 4) g.world.set(fx + a, fy + b, fz, B.obsidian);
  assert.equal(g.tryPortal(fx + 5, fy + 1, fz), false, 'nothing to light outside the frame');
  assert.equal(g.tryPortal(fx + 1, fy + 1, fz), true, 'the frame lights');
  for (let a = 1; a <= 2; a++) for (let b = 1; b <= 3; b++) assert.equal(g.world.get(fx + a, fy + b, fz), B.ember_portal);
  assert.ok(g.flags.includes('emberGate'));

  // 4. through it: the Ember Realm, an eighth of the distance; a lava sea, and a safe arrival
  g.player.pos.set(fx + 1.5, fy + 1, fz + 0.5);
  g.travel(B.ember_portal);
  assert.equal(g.world.dim, 1); assert.ok(g.flags.includes('visited1'));
  assert.equal(g.player.pos.x, Math.floor((fx + 1.5) / 8) + 0.5, 'x scaled by 1/8');
  let emberLava = 0; for (const v of column(gen, 1, 0, 0, cols)) if (v === B.lava) emberLava++;
  assert.ok(emberLava > 0, 'the Ember Realm has its lava');
  const es = gen.spawnPoint(1); assert.ok(Number.isFinite(gen.emberSafeY(Math.floor(es[0]), Math.floor(es[2]))), 'a safe y to arrive at');
  g.travel(B.ember_portal); assert.equal(g.world.dim, 0, 'and back home');

  // 5. a void eye flies toward the nearest Keeper sanctum's portal room
  const near = gen.st.sanctumNear(sx, sz); assert.ok(near?.portal, 'a sanctum near the spawn');
  const f = eyeFlight({ x: sp[0], y: sp[1] + 1.5, z: sp[2] }, near.portal);
  assert.ok(Math.hypot(f.end.x - near.portal.x, f.end.z - near.portal.z) < Math.hypot(sp[0] - near.portal.x, sp[2] - near.portal.z), 'the eye leads closer');

  // 6. the sanctum as generated: twelve rift frames over lava; an eye in each (the item's own use) wakes the gate
  const s = near, frames = [];
  for (let x = s.x - 7; x <= s.x + 7; x++) for (let z = s.z - 7; z <= s.z + 7; z++) {
    const v = cell(column(gen, 0, Math.floor(x / CW), Math.floor(z / CW), cols), x, s.y, z);
    if (v === B.rift_frame || v === B.rift_frame_eyed) { frames.push([x, z, v]); g.world.set(x, s.y, z, v); }
  }
  assert.equal(frames.length, 12, 'twelve frames');
  const use = ITEMS[B.void_eye].onUse; assert.ok(use, 'void eyes have their use');
  for (const [x, z, v] of frames) if (v === B.rift_frame) use({ game: g, hit: { def: { name: 'rift_frame' }, x, y: s.y, z } });
  let gate = 0;
  for (let x = s.x - 7; x <= s.x + 7; x++) for (let z = s.z - 7; z <= s.z + 7; z++) if (g.world.get(x, s.y, z) === B.void_portal) gate++;
  assert.equal(gate, 9, 'a 3 x 3 void gate');
  assert.ok(g.flags.includes('voidGate'));

  // 7. through it: the Void Isles, standing over land
  g.travel(B.void_portal);
  assert.equal(g.world.dim, 2); assert.ok(g.flags.includes('visited2'));
  const vs = gen.spawnPoint(2), vx = Math.floor(vs[0]), vz = Math.floor(vs[2]);
  assert.equal(g.player.pos.x, vx + 0.5); assert.equal(g.player.pos.z, vz + 0.5);
  const vd = column(gen, 2, Math.floor(vx / CW), Math.floor(vz / CW), cols);
  let land = 0; for (let y = 0; y < vs[1]; y++) if (cell(vd, vx, y, vz) > 0) land++;
  assert.ok(land > 0, 'land under the arrival point');
  // and home again
  g.travel(B.void_portal); assert.equal(g.world.dim, 0);
});
