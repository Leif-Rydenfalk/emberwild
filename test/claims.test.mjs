// Claiming relics and shrines (src/systems/parity/claims.js, README "Claiming relics and shrines"): which block reaches
// which relic, the sneak-use ritual (runs, breaks), claim once, XP, boons, polarity, the evil price (guards, shadow,
// hunt), the Hunger altar going cold, secret recipes, the held gear's mark, the save round trip, quieter callers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/content/index.js';
import { FakeWorld } from './fakeworld.mjs';
import { RELICS, CLAIM, relicKeyAt, claimRelic, isClaimed, trySneakUse, ritualTick, ritualState, boonTick, huntMul, boonLevel, guardsLeft } from '../src/systems/parity/claims.js';
import { callerLevel, CALLER_KINDS } from '../src/audio/callers.js';
import { RECIPES, finalizeRecipes } from '../src/recipes.js';
import { craftEntries, unlocked } from '../src/recipebook.js';

const SITE = { kind: 'candle_ossuary', x: 100, z: 200, r: 12 };
function fakeGame({ site = SITE, dim = 0 } = {}) {
  const world = new FakeWorld({ dim, fill: (x, y) => (y < 64 ? B.stone : 0) });
  const fx = []; const spawned = [];
  const p = {
    pos: { x: 101.5, y: 64, z: 201.5 }, sneak: true, health: 20, dead: false, xp: 0, level: 0, pot: null, inv: [null], sel: 0, known: new Set(),
    fx: { list: fx, add(n, l, t) { fx.push([n, l, t]); } }, held() { return this.inv[this.sel]; }, addXp(n) { this.xp += n; },
  };
  const g = {
    ticks: 1000, time: 6000, seed: 42, world, meta: {}, player: p, toasts: [],
    gen: { structureAtSoft: () => site },
    ui: { toast(s) { g.toasts.push(s); }, refresh() {} },
    entities: { spawn(type, x, y, z) { const e = { type, pos: { x, y, z }, health: 20, dead: 0 }; spawned.push(e); return e; } },
    spawned,
  };
  ritualState.cur = null; ritualState.guards.clear();
  return g;
}
const run = (g, n) => { let r = null; for (let i = 0; i < n; i++) { g.ticks++; r = ritualTick(g) || r; if (r === 'claimed' || r === 'broken') return r; } return r; };

test('which block reaches which relic: sacred stone inside the place; hunger altars anywhere', () => {
  const g = fakeGame();
  const at = relicKeyAt(g, 101, 64, 201, B.lore_tablet);
  assert.equal(at.kind, 'candle_ossuary'); assert.equal(at.key, 'site:candle_ossuary:100,200'); assert.equal(at.callerId, 'candle_ossuary:100,200');
  assert.equal(relicKeyAt(g, 101, 64, 201, B.stone), null, 'plain stone is not the relic');
  assert.equal(relicKeyAt(g, 160, 64, 201, B.lore_tablet), null, 'outside the place');
  assert.equal(relicKeyAt(fakeGame({ site: { kind: 'village', x: 100, z: 200 } }), 101, 64, 201, B.lore_tablet), null, 'a village tablet claims nothing');
  const deep = fakeGame({ site: null, dim: 0 });
  const alt = relicKeyAt(deep, 10, -40, 10, B.hunger_altar);
  assert.equal(alt.kind, 'hunger_altar'); assert.ok(alt.relic.hell);
  assert.equal(relicKeyAt(deep, 12, -41, 9, B.hunger_altar).key, alt.key, 'one claim per temple cell');
});

test('the ritual: sneak-use, keep sneaking; standing up or a hit breaks it; then claimed once', () => {
  const g = fakeGame(), p = g.player, hit = { x: 101, y: 64, z: 201, id: B.lore_tablet };
  assert.equal(trySneakUse(g, p, hit), true); assert.ok(ritualState.cur);
  run(g, 20); p.sneak = false; assert.equal(run(g, 1), 'broken'); assert.equal(isClaimed(p, 'site:candle_ossuary:100,200'), false);
  p.sneak = true; trySneakUse(g, p, hit); run(g, 10); p.health = 18; assert.equal(run(g, 1), 'broken', 'a hit breaks it');
  p.health = 20; trySneakUse(g, p, hit);
  assert.equal(run(g, CLAIM.RITUAL.holy - 1), 'running');
  assert.equal(run(g, 2), 'claimed');
  assert.equal(p.xp, RELICS.candle_ossuary.xp, 'experience granted');
  assert.equal(g.toasts.length, 1, 'one lore line, the first time');
  assert.deepEqual(g.meta.relicsClaimed, ['candle_ossuary:100,200']);
  // again: taken (a quiet tone) but nothing more
  assert.equal(trySneakUse(g, p, hit), true); assert.equal(ritualState.cur, null);
  assert.equal(claimRelic(g, p, relicKeyAt(g, 101, 64, 201, B.lore_tablet)), null, 'no second claim');
  assert.equal(p.xp, RELICS.candle_ossuary.xp);
});

test('holy: grace up, shadow washed, boon level, a secret recipe taught at tier 2', () => {
  const g = fakeGame(), p = g.player; p.pot = { v: 1, pts: 0, by: {}, shadow: 0.3 };
  const r = claimRelic(g, p, relicKeyAt(g, 101, 64, 201, B.lore_tablet));
  assert.ok(p.pot.grace > 0); assert.ok(p.pot.shadow < 0.3);
  assert.equal(boonLevel(p, 'holy'), 1);
  assert.equal(r.taught, 'pilgrim_ash'); assert.ok(p.known.has(B.pilgrim_ash));
});

test('evil: guards wake first, no ritual while they live; then more XP, shadow, the hunt, the craving', () => {
  const g = fakeGame({ site: { kind: 'black_spire', x: 100, z: 200 } }), p = g.player, hit = { x: 101, y: 64, z: 201, id: B.lore_tablet };
  assert.equal(trySneakUse(g, p, hit), true);
  assert.equal(ritualState.cur, null, 'the first touch wakes the defenders');
  assert.equal(g.spawned.length, RELICS.black_spire.guards.length);
  const key = 'site:black_spire:100,200';
  assert.ok(guardsLeft(g, key, p) > 0);
  trySneakUse(g, p, hit); assert.equal(ritualState.cur, null, 'no ritual while a guard lives near');
  for (const e of g.spawned) e.dead = 1;
  trySneakUse(g, p, hit); assert.ok(ritualState.cur);
  assert.equal(run(g, CLAIM.RITUAL.evil + 1), 'claimed');
  assert.equal(p.xp, RELICS.black_spire.xp); assert.ok(RELICS.black_spire.xp > RELICS.sanctum.xp, 'evil pays more');
  assert.ok(p.pot.shadow > 0, 'shadow laid on you');
  assert.ok(p.fx.list.some(f => f[0] === 'hunger'), 'the craving');
  assert.equal(huntMul(g, p.pos.x + 5, 64, p.pos.z), CLAIM.HUNT_MUL * (1 + CLAIM.HUNT_KEEP));
  assert.equal(huntMul(g, p.pos.x + 500, 64, p.pos.z), 1, 'only round you');
  g.ticks += CLAIM.HUNT_T + 1;
  assert.equal(huntMul(g, p.pos.x, 64, p.pos.z), 1 + CLAIM.HUNT_KEEP, 'a little for good after the day');
});

test('a Hunger altar goes cold when claimed; tier 3 marks the held gear', () => {
  const g = fakeGame({ site: null }), p = g.player;
  g.world.set(10, 60, 10, B.hunger_altar);
  p.inv[0] = { id: B.iron_sword ?? B.stone_sword, n: 1 };
  const r = claimRelic(g, p, relicKeyAt(g, 10, 60, 10, B.hunger_altar));
  assert.equal(g.world.get(10, 60, 10), B.hunger_stone);
  assert.equal(r.marked, 'nightbite'); assert.equal(p.inv[0].ess.k, 'nightbite');
  assert.equal(r.taught, 'eclipse_lens');
});

test('boons: holy mends low and wards in dread; old hastes digging deep; evil might at night', () => {
  const g = fakeGame(), p = g.player;
  p.pot = { v: 1, pts: 0, by: {}, boons: { holy: 1, old: 1, evil: 1 } };
  p.health = 6; p.dread = 0.9; p.pos.y = 30; p.inv[0] = { id: B.iron_pickaxe ?? B.stone_pickaxe, n: 1 }; g.time = 18000;
  boonTick(g, p, 2000);
  const has = n => p.fx.list.some(f => f[0] === n);
  assert.ok(has('mend') && has('ward') && has('haste') && has('might'));
  p.fx.list.length = 0; boonTick(g, p, 2020);
  assert.ok(!p.fx.list.some(f => f[0] === 'mend'), 'the mend rests');
  const q = fakeGame().player; boonTick(g, q, 2000); assert.equal(q.fx.list.length, 0, 'no boon, nothing (classic)');
});

test('save round trip: the claims, boons and grace survive JSON; claimed places stay quieter', () => {
  const g = fakeGame(), p = g.player;
  claimRelic(g, p, relicKeyAt(g, 101, 64, 201, B.lore_tablet));
  const back = { pot: JSON.parse(JSON.stringify(p.pot)), meta: JSON.parse(JSON.stringify(g.meta)) };
  const q = fakeGame().player; q.pot = back.pot;
  assert.equal(isClaimed(q, 'site:candle_ossuary:100,200'), true);
  assert.equal(boonLevel(q, 'holy'), 1); assert.ok(q.pot.grace > 0);
  assert.deepEqual(back.meta.relicsClaimed, ['candle_ossuary:100,200']);
  const v = callerLevel({ d: 60, visited: true }).gain, c = callerLevel({ d: 60, visited: true, claimed: true }).gain;
  assert.ok(c < v && c > 0);
  assert.ok(CALLER_KINDS.black_spire && CALLER_KINDS.thorn_crown, 'the dark sites call too');
});

test('recipe book: relic recipes are secret until a relic teaches them', () => {
  finalizeRecipes(true);
  assert.ok(RECIPES.some(r => r.out === B.eclipse_lens && r.secret));
  const e = craftEntries(3).find(x => x.out === B.eclipse_lens);
  assert.ok(e?.secret);
  const seen = new Set([B.obsidian, B.glass, B.gold_ingot]);
  assert.equal(unlocked(e, seen, new Set()), false);
  assert.equal(unlocked(e, seen, new Set([B.eclipse_lens])), true);
});

test('/relic: lists the claimable places by distance, marks the claimed; claim takes the stone under the cursor', async () => {
  const { relicCommand } = await import('../src/systems/parity/claims.js');
  const g = fakeGame(), p = g.player;
  g.gen.st = { near: () => [SITE, { kind: 'black_spire', x: 900, z: 200 }, { kind: 'village', x: 120, z: 200 }] };
  assert.equal(relicCommand(g, 'list'), 'candle_ossuary 2, black_spire 799');
  g.target = () => ({ hit: { x: 101, y: 64, z: 201, id: B.lore_tablet } });
  assert.match(relicCommand(g, 'claim'), /candle_ossuary \(holy\) \+70 XP, taught pilgrim_ash/);
  assert.equal(relicCommand(g, 'claim'), 'already claimed');
  assert.equal(relicCommand(g, 'list'), 'candle_ossuary 2 (claimed), black_spire 799');
});
