// Mob navigation in hard terrain (Leif 2026-12-01 reports 174344 / 174358 / 174420: "pathfinding AI must be able to clear
// places like this much better"). A resumable, sliced A* (a far goal is searched a slice a tick up to NAV.total nodes),
// and a mob that must climb a ladder or vine says so (go() returns jump, which entities.js needs to climb).
// "old" below = NAV.total = NAV.perSearch: one 250-node search, restarted from where it ended (the behaviour before).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { AI } from '../src/registry.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/systems/parity/index.js';
import { move, boxFree } from '../src/physics.js';
import { navigate, NAV, resetBudget, BUDGET, findPath, startSearch, stepSearch } from '../src/systems/parity/ai/nav.js';
import { installBrains } from '../src/systems/parity/ai/brain.js';
installBrains(MOBS);

const Y = 64, Y1 = Y + 1;
const mk = fill => { const w = new FakeWorld({ fill }), get = w.get.bind(w); w.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z)); w.getRaw = w.get; return w; };
function game(w, p) {
  const g = fakeGame(w); g.ticks = 0; g.daylight = 0; g.audio = { play() {} }; g.particles = { burst() {}, spark() {} };
  g.player = { pos: { x: p[0], y: p[1], z: p[2] }, vel: { x: 0, y: 0, z: 0 }, h: 1.8, eye: 1.62, yaw: 0, pitch: 0, dead: false, mode: 'survival', held: () => null, hurt(n) { this.hp = (this.hp ?? 20) - n; return true; }, fx: { hidden: () => false } };
  g.entities = { list: [], projectiles: [], shoot() {}, damage() { return true; }, explode() {}, remove() {}, teleport() {} };
  return g;
}
function riseAhead(w, e, dx, dz) {   // entities.js riseAhead
  const hw = (e.w || 0.6) / 2 - 0.02, x = e.pos.x + dx * 0.3, z = e.pos.z + dz * 0.3, y = e.pos.y, h = e.h || 1.8;
  if (boxFree(w, x - hw, y + 0.05, z - hw, x + hw, y + 1, z + hw)) return false;
  return boxFree(w, x - hw, y + 1.25, z - hw, x + hw, y + 1.25 + h, z + hw) && boxFree(w, e.pos.x - hw, y + h, e.pos.z - hw, e.pos.x + hw, y + h + 1.25, e.pos.z + hw);
}
// the real brain + the real collision, with Entities.update's movement and ladder rules (src/entities.js)
function chase(g, e, n, stripJump = false, reach = 2.5) {
  const w = g.world, def = e.def, P = g.player.pos; let maxMs = 0;
  for (let t = 0; t < n; t++) {
    g.ticks++; resetBudget(g.ticks, g); if (e.ai.cd > 0) e.ai.cd--;
    const dx = P.x - e.pos.x, dy = P.y - e.pos.y, dz = P.z - e.pos.z;
    e.ai.angry = 999; e.mem = { x: P.x, y: P.y, z: P.z, t: g.ticks };
    const t0 = performance.now(); const r = AI[def.ai](g.entities, e, { dx, dy, dz, dist: Math.hypot(dx, dy, dz), target: true, game: g, face() {} }) || {}; maxMs = Math.max(maxMs, performance.now() - t0);
    const mx = r.mx || 0, mz = r.mz || 0, l = Math.hypot(mx, mz); if (r.jump && !stripJump) e.wantUp = 2;
    if (l > 0.01) { const sp = def.speed * (e.ai.spd || 1); e.vel.x += mx / l * sp * 0.3; e.vel.z += mz / l * sp * 0.3; }
    const rr = move(w, e, e.vel.x, e.vel.y, e.vel.z, 0.6);
    { const lb = BLOCKS[w.get(e.pos.x, e.pos.y + 0.01, e.pos.z)], lh = BLOCKS[w.get(e.pos.x, e.pos.y + 1, e.pos.z)];
      if (lb?.climb || lh?.climb) { if (e.wantUp > 0 || rr.hitX || rr.hitZ) e.vel.y = 0.28; else e.vel.y = Math.max(e.vel.y, -0.07); e.vel.x = Math.max(-0.15, Math.min(0.15, e.vel.x)); e.vel.z = Math.max(-0.15, Math.min(0.15, e.vel.z)); } }
    if (e.wantUp > 0) e.wantUp--;
    let jump = false; if ((rr.hitX || rr.hitZ) && e.onGround && l > 0.01 && riseAhead(w, e, mx / l, mz / l)) jump = true;
    if (jump && e.onGround) e.vel.y = 0.42; else e.vel.y = (e.vel.y - 0.08) * 0.98;
    const fr = rr.onGround ? 0.546 : 0.91; e.vel.x *= fr; e.vel.z *= fr; e.onGround = rr.onGround;
    if (process.env.DBG && t % 25 === 0) console.log(t, e.pos.x.toFixed(1), e.pos.y.toFixed(1), e.pos.z.toFixed(1), e.nav?.path?.length, e.nav?.i, e.nav?.done, e.nav?.stuck, !!e.nav?.srch, process.env.DBG === '2' ? JSON.stringify(e.nav?.path) : '');
    if (Math.hypot(P.x - e.pos.x, P.z - e.pos.z) < reach && Math.abs(P.y - e.pos.y) < 1.5) return { t, maxMs };
  }
  return { t: -1, maxMs };
}
let nid = 100;
const spawn = (g, type, x, y, z) => { const def = MOBS[type], e = { id: nid++, type, def, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, ai: { cd: 0, t: 0 }, h: def.h, w: def.w, onGround: true, hurt: 0, health: def.health, yaw: 0 }; g.entities.list.push(e); return e; };

test('a pocket the greedy search walks into: the old 250-node search stays in it, the sliced search gets out', () => {
  // a 3-high U of stone (a 3-block wall is no step), open to the south; the player is north of its closed back
  const W = 12, fill = (x, y, z) => { if (y <= Y) return B.stone; if (y > Y + 3) return 0; const inx = x >= -W && x <= W, wall = (x === -W || x === W || (z === -W && inx)) && z >= -W && z <= W; return wall ? B.stone : 0; };
  const run = total => { NAV.total = total; const w = mk(fill), g = game(w, [0.5, Y1, -W - 4.5]); const e = spawn(g, 'mirewalker', 0.5, Y1, -3.5); return chase(g, e, 2500); };
  const keep = NAV.total;
  try {
    const old = run(NAV.perSearch), now = run(3000);
    assert.equal(old.t, -1, 'old: still in the pocket after 2500 ticks');
    assert.ok(now.t > 0 && now.t < 1800, 'sliced search reaches the player behind the wall: ' + now.t);
  } finally { NAV.total = keep; }
});

test('a search is bounded per tick: a slice never exceeds perSearch nodes and the shared budget holds with 60 mobs in a pocket', () => {
  const W = 12, w = mk((x, y, z) => { if (y <= Y) return B.stone; if (y > Y + 3) return 0; return (x === -W || x === W || (z === -W && x >= -W && x <= W)) && z >= -W && z <= W ? B.stone : 0; });
  const g = game(w, [0.5, Y1, -W - 4.5]); for (let k = 0; k < 60; k++) { const e = spawn(g, 'mirewalker', (k % 10) - 4.5, Y1, -2.5 - Math.floor(k / 10)); e.mem = { x: 0.5, y: Y1, z: -W - 4.5, t: 0 }; e.ai.angry = 999; }
  let worst = 0, ms = 0;
  for (let t = 0; t < 120; t++) { g.ticks++; resetBudget(g.ticks, g); const t0 = performance.now(); for (const e of g.entities.list) { if (e.ai.cd > 0) e.ai.cd--; AI[e.def.ai](g.entities, e, { dx: 0, dy: 0, dz: -20, dist: 20, target: true, game: g, face() {} }); } ms = Math.max(ms, performance.now() - t0); worst = Math.max(worst, -BUDGET.left); }
  assert.ok(worst <= NAV.perSearch, 'budget overrun at most one slice: ' + worst);
  const S = startSearch((x, y, z) => w.get(x, y, z), [0, Y1, -3], [0, Y1, -30], { h: 2, maxFall: 3, swim: true }); BUDGET.left = 1e9;
  assert.ok(stepSearch(S, 100) <= 100, 'a slice stops at its limit'); const n1 = S.n; stepSearch(S, 100); assert.ok(S.n > n1, 'and resumes where it stopped');
  console.log('# 60 mobs searching: worst tick', ms.toFixed(1), 'ms, budget overrun', worst);
});

test('a ladder going up: the brain tells the body it wants up (entities.js climbs only then); the mob reaches the top', () => {
  // a 6-high stone tower with a ladder on its south face and a platform on top where the player stands
  const fill = (x, y, z) => { if (y <= Y) return B.stone; if (x === 6 && z === 0 && y <= Y + 6) return B.stone; if (x >= 5 && x <= 7 && z >= -1 && z <= 1 && y === Y + 6) return B.stone; if (x === 6 && z === -1 && y > Y && y <= Y + 6) return B.ladder; return 0; };
  const mkw = () => { const w = mk(fill); for (let y = Y1; y <= Y + 6; y++) w.set(6, y, -1, B.ladder); return w; };
  assert.ok(BLOCKS[B.ladder].climb);
  // the ladder box sits on the +z side of its cell (against the tower at z = 0)
  { const w = mkw(), g = game(w, [6.5, Y + 7, -0.5]), e = spawn(g, 'mirewalker', 6.5, Y1, -1.5); // standing in front of the ladder foot
    e.pos.z = -0.5; let up = false; for (let t = 0; t < 60 && !up; t++) { g.ticks++; resetBudget(g.ticks, g); const r = AI[e.def.ai](g.entities, e, { dx: 0, dy: 6, dz: 0, dist: 6, target: true, game: g, face() {} }); if (r.jump) up = true; e.ai.cd = 0; e.mem = { x: 6.5, y: Y + 7, z: -0.5, t: g.ticks }; e.ai.angry = 999; }
    assert.ok(up, 'go() returns jump while the path climbs the ladder'); }
  { const w = mkw(), g = game(w, [6.5, Y + 7, -0.5]), e = spawn(g, 'mirewalker', 2.5, Y1, -0.5); const r = chase(g, e, 900, false, 1.2); assert.ok(r.t > 0, 'climbed the tower: ' + r.t + ' ' + JSON.stringify(e.pos)); }
  { const w = mkw(), g = game(w, [6.5, Y + 7, -0.5]), e = spawn(g, 'mirewalker', 2.5, Y1, -0.5); const r = chase(g, e, 900, true, 1.2); assert.equal(r.t, -1, 'old (jump dropped): hangs at the foot of the ladder'); }
});

test("Leif's 174344 ridge (rebuilt from the report's dump): a mirewalker climbs from the cliff foot to the player 22 blocks up", () => {
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/leif-174344-ridge.json', import.meta.url), 'utf8')), [ox, oy, oz] = fx.origin, [sx, sy, sz] = fx.size;
  const ids = fx.names.map(n => (n === 'air' ? 0 : (B[n] ?? B.stone))), cells = new Uint16Array(sx * sy * sz); let i = 0; for (let k = 0; k < fx.rle.length; k += 2) for (let c = 0; c < fx.rle[k + 1]; c++) cells[i++] = ids[fx.rle[k]];
  const fill = (x, y, z) => { const a = x - ox, b = y - oy, c = z - oz; if (a < 0 || b < 0 || c < 0 || a >= sx || b >= sy || c >= sz) return b < 0 ? B.stone : 0; return cells[a + c * sx + b * sx * sz]; };
  const run = total => { NAV.total = total; const w = mk(fill), g = game(w, fx.player), e = spawn(g, 'mirewalker', fx.mob[0], fx.mob[1], fx.mob[2]); e.h = 2.1177; e.w = 0.6516; return chase(g, e, 1200, false, 2.5); };
  const keep = NAV.total; let old, now;
  try { old = run(NAV.perSearch); now = run(3000); } finally { NAV.total = keep; }
  console.log('# ridge: ticks to reach the player, old', old.t, 'now', now.t, '(max tick ms', old.maxMs.toFixed(1), '/', now.maxMs.toFixed(1) + ')');
  assert.ok(now.t > 0 && now.t < 520, 'reaches the player: ' + now.t);
  assert.ok(old.t < 0 || now.t <= old.t, 'and no slower than the old search');
});
