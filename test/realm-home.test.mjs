// Round 2 of the realm (src/realm/home.js): the warlord gate at 50 villagers of your own village, good and evil by how
// you keep your people (enclosed or free), the attraction curve (fame from lifetime XP + what you built), and beds.
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
import { HOME, warlordGate, treatmentOf, attraction, bedVerdict, enclosed, fameOf, xpFame, installBeds, ownVillage, bedOwner, resetHome, HS } from '../src/realm/home.js';
import { createWorld, worldHour, saveWorld, loadWorld } from '../src/realm/world.js';
import { awaken, WAR, evilLevel } from '../src/realm/war.js';
import { standing, deed, resetStanding, bucket } from '../src/realm/standing.js';

// ---------- 1. the gate ----------
test('the dark stays latent until 50 villagers, then wakes and stays awake', () => {
  assert.equal(warlordGate(0, null, 10), null);
  assert.equal(warlordGate(HOME.gate - 1, null, 10), null);
  assert.equal(warlordGate(HOME.gate, null, 10), 10);
  assert.equal(warlordGate(3, 10, 99), 10, 'latched: losing villagers does not put the dark back to sleep');
});
test('no warlord rises in the model before the gate, however long you play', () => {
  const W = createWorld(99, { radius: 6000 });
  for (let h = 0; h < 24 * 30; h++) worldHour(W, { power: 0.5, pledged: 4 });
  assert.equal(W.lords.length, 0, 'thirty days latent: no lords');
  assert.equal(W.A.total(), 0, 'no hosts');
  assert.equal(evilLevel(W, {}, 0), 0, 'the days of the dark stand still');
  awaken(W, W.hour);
  assert.ok(W.ev.some(e => e.t === 'awake'));
  for (let h = 0; h < WAR.awakeLagH - 1; h++) worldHour(W, {});
  assert.equal(W.lords.length, 0, 'an omen first, the first warlord two days later');
  for (let h = 0; h < 4; h++) worldHour(W, {});
  assert.equal(W.lords.length, 1, 'the first warlord rises');
  const V = loadWorld(JSON.parse(JSON.stringify(saveWorld(W))));
  assert.equal(V.awakeAt, W.awakeAt, 'saved'); assert.equal(V.lords.length, 1);
});
test('a save from before the gate goes latent (its lords and hosts gone, its towns kept)', () => {
  const W = createWorld(55, { radius: 5000, awake: true });
  for (let h = 0; h < 24 * 8; h++) worldHour(W, {});
  assert.ok(W.lords.length >= 1);
  const o = JSON.parse(JSON.stringify(saveWorld(W))); delete o.awakeAt;
  const V = loadWorld(o);
  assert.equal(V.awakeAt, null); assert.equal(V.lords.length, 0); assert.equal(V.A.total(), 0);
  assert.equal(V.S.n, W.S.n, 'settlements kept');
});

// ---------- 2. good and evil ----------
function worldWith(cells) {
  const m = new Map(cells.map(([x, y, z, id]) => [x + ',' + y + ',' + z, id]));
  return (x, y, z) => (Math.abs(x) > 60 || Math.abs(z) > 60) ? -1 : m.get(x + ',' + y + ',' + z) ?? (y <= 63 ? B.stone : 0);
}
const ring = (r, h, id, gap = null) => { const out = []; for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) if (Math.max(Math.abs(x), Math.abs(z)) === r) for (let y = 64; y < 64 + h; y++) out.push([x, y, z, gap && gap(x, y, z) || id]); return out; };
test('a villager in a pen is enclosed; in the open, behind an oak door or in a big walled town, free', () => {
  assert.equal(enclosed(worldWith([]), 0, 64, 0), false, 'open field');
  assert.equal(enclosed(worldWith(ring(2, 3, B.cobblestone)), 0, 64, 0), true, 'a 3x3 pen');
  assert.equal(enclosed(worldWith(ring(1, 2, B.cobblestone)), 0, 64, 0), true, 'a 1x1 cell (a trading hall)');
  const door = ring(2, 3, B.cobblestone, (x, y, z) => (x === 2 && z === 0 && y < 66 ? (y === 64 ? B.oak_door_000 : B.oak_door_001) : null));
  assert.equal(enclosed(worldWith(door), 0, 64, 0), false, 'an oak door: they come and go');
  assert.equal(enclosed(worldWith(ring(40, 4, B.cobblestone)), 0, 64, 0), false, 'a big walled town is free enough');
  assert.equal(enclosed(worldWith(ring(5, 3, B.cobblestone)), 0, 64, 0, { escapeR: 200 }), true);
  // no allocation per fill: many in a row stay fast
  const get = worldWith(ring(2, 3, B.cobblestone)), t0 = performance.now();
  for (let k = 0; k < 2000; k++) enclosed(get, 0, 64, 0);
  assert.ok(performance.now() - t0 < 600, 'pens are cheap');
});
test('the path by the share of locked villagers', () => {
  assert.equal(treatmentOf(0, 0).path, 'unknown');
  assert.equal(treatmentOf(0, 20).path, 'good');
  assert.equal(treatmentOf(3, 20).path, 'good');
  assert.equal(treatmentOf(6, 20).path, 'mixed');
  assert.equal(treatmentOf(10, 20).path, 'evil');
  assert.equal(treatmentOf(20, 20).path, 'evil');
});
test('keeping people penned is remembered as fear, letting them go as trust', () => {
  resetStanding();
  const g = { ticks: 1, player: { pos: { x: 0, z: 0 } }, events: { emit() {} } };
  const s0 = standing(g, 'world');
  for (let k = 0; k < 10; k++) deed(g, 'captor', 1, null);
  const s1 = standing(g, 'world'); assert.ok(s1.fear > s0.fear && s1.trust < s0.trust + 1e-9, 'evil: feared');
  resetStanding();
  for (let k = 0; k < 10; k++) deed(g, 'free_hand', 1, null);
  const s2 = standing(g, 'world'); assert.ok(s2.trust > s0.trust && s2.fear <= s0.fear, 'good: trusted');
});

// ---------- 3. attraction and fame ----------
test('attraction grows with what you built and your fame, saturates, and the good path draws far more', () => {
  const bare = attraction({});
  assert.ok(bare.perDay > 0 && bare.perDay < 0.5, 'a bare hut: a trickle (classic) ' + bare.perDay);
  let last = 0;
  for (const art of [0, 0.2, 0.4, 0.6, 0.8, 1]) { const a = attraction({ art, food: 0.5, path: 'good' }); assert.ok(a.perDay > last, 'more art, more people'); last = a.perDay; }
  const great = { fame: 1, power: 1, art: 1, food: 1, wealth: 1, library: 1, comfort: 1 };
  const good = attraction({ ...great, path: 'good' }), evil = attraction({ ...great, path: 'evil', share: 1 });
  assert.ok(good.perDay < 5, 'bounded ' + good.perDay);
  assert.ok(good.perDay > 2.5 * evil.perDay, `good ${good.perDay} vs evil ${evil.perDay}`);
  assert.ok(good.talent > 0.3 && evil.talent === 0, 'philosophers only come to the free');
  assert.ok(attraction({ ...great, path: 'good', count: 200 }).perDay < good.perDay, 'a full village fills slower');
  // paintings simply add up: the same art from anything is the same pull (no combinations)
  assert.equal(attraction({ art: 0.5 }).perDay, attraction({ art: 0.5 }).perDay);
  // 50 villagers is reachable in a few weeks of a good base, not in the first days
  let n = 2, d = 0; while (n < 50 && d < 200) { n += attraction({ fame: 0.4, power: 0.5, art: 0.5, food: 0.6, library: 0.3, path: 'good', count: n }).perDay; d++; }
  assert.ok(d > 10 && d < 40, 'days to fifty by arrivals alone (breeding adds more): ' + d);
});
test('fame: lifetime experience makes you known everywhere', () => {
  assert.equal(xpFame(0), 0); assert.ok(xpFame(2200) > 0.6 && xpFame(20000) > 0.99);
  assert.ok(fameOf({ xpEarned: 5000 }) > fameOf({ xpEarned: 100 }));
  resetStanding();
  const g = { ticks: 1, player: { pos: { x: 0, z: 0 } }, events: { emit() {} } };
  const k0 = standing(g, 'world').known;
  bucket(g).home = { xp: 4000 };
  assert.ok(standing(g, 'world').known > k0 + 0.3, 'known with experience');
  g.player.pot = { pts: 0, by: { xp: 0.5 * 8000 } }; bucket(g).home = { xp: 0 };
  assert.ok(standing(g, 'world').known > k0 + 0.4, 'the pot\'s lifetime xp counts too');
});

// ---------- 4. beds ----------
test('bed verdicts: strangers are woken, the respected sleep', () => {
  assert.equal(bedVerdict({ owner: false }), 'sleep');
  assert.equal(bedVerdict({ owner: true, respect: 0.1 }), 'woken');
  assert.equal(bedVerdict({ owner: true, respect: 0.6 }), 'sleep');
  assert.equal(bedVerdict({ owner: true, respect: 0.25, power: 0.5 }), 'sleep');
  assert.equal(bedVerdict({ owner: true, respect: 0, own: true }), 'sleep', 'your own village');
});
function bedGame() {
  const v = { fid: 9, alive: true, bed: [10, 64, 10] }, said = [];
  const g = { ticks: 1, daylight: 0, seed: 1, world: { dim: 0, get: () => 0 }, player: { pos: { x: 10, z: 10 }, pot: { pts: 0, by: {} } }, events: { emit() {} },
    folk: { state: { settlements: { 'set:a': { id: 'set:a', bell: [0, 64, 0], r: 40, folk: [v] } } } }, ui: { toast: t => said.push(t) }, slept: 0 };
  g.sleep = function () { this.slept++; };
  return { g, v, said };
}
test('sleeping in a villager\'s bed: woken by a stranger, let be once respected; nobody takes it then', async () => {
  resetStanding(); resetHome();
  const { g, v, said } = bedGame();
  installBeds(g);
  assert.ok(bedOwner(g, [10, 64, 10])?.v === v);
  g.sleep(10, 64, 10);
  assert.equal(g.slept, 0, 'woken: no night skipped');
  await new Promise(r => setTimeout(r, 800));
  assert.ok(said.length === 1, 'they say something');
  // respected now (a great deed at their place)
  for (let k = 0; k < 6; k++) deed(g, 'defend', 1, { x: 0, z: 0 });
  deed(g, 'warden', 1, null);
  g.sleep(10, 64, 10);
  assert.equal(g.slept, 0, 'a known name alone is not yet enough');
  g.player.pot.pts = 1e6;                                   // and a great power: they respect it
  g.sleep(10, 64, 10);
  assert.equal(g.slept, 1, 'they let you');
  assert.equal(v.bed, null, 'and find another bed');
  assert.ok(g.folk.state.settlements['set:a'].reserved.some(b => b.join() === '10,64,10'), 'your bed is not taken again');
});

// ---------- your own village ----------
test('your own village: the base\'s hamlet and bells you set near the base count, a neighbour\'s village does not', () => {
  resetHome();
  const alive = n => Array.from({ length: n }, (_, k) => ({ fid: k, alive: true }));
  const g = { ticks: 1, player: {}, folk: { state: { settlements: {
    'ham:1': { id: 'ham:1', bell: [20, 64, 0], folk: alive(12), vx: { home: [0, 64, 0], realm: {} } },
    'bell:2': { id: 'bell:2', bell: [-30, 64, 10], folk: alive(5), vx: { kind: 'bell', realm: {} } },
    'set:3': { id: 'set:3', bell: [60, 64, 0], folk: alive(30), vx: { kind: 'natural', realm: {} } },
    'ham:far': { id: 'ham:far', bell: [900, 64, 0], folk: alive(40), vx: { home: [900, 64, 0], realm: {} } },
  } } } };
  assert.equal(ownVillage(g, { x: 0, y: 64, z: 0 }), 17);
  g.folk.state.settlements['set:3'].vx.realm.p = true;     // pledged to you: recruited
  assert.equal(ownVillage(g, { x: 0, y: 64, z: 0 }), 47);
  assert.deepEqual(HS.sids.sort(), ['bell:2', 'ham:1', 'set:3']);
});

// ---------- estates: real farm output measured near, paid while away ----------
import { produced, foldRates, owed, fill, tickEstates, ESTATE } from '../src/realm/estate.js';
test('estates: a hopper farm\'s real output counts, your own deposits do not', () => {
  const wheat = B.wheat ?? 300, stone = B.cobblestone;
  assert.deepEqual(produced({ [wheat]: 10 }, { [wheat]: 40 }), { [wheat]: 30 }, 'the farm filled the chest');
  assert.deepEqual(produced({ [stone]: 0 }, { [stone]: 64 }, { [stone]: 64 }, { [stone]: 0 }), {}, 'you put your stone away');
  const r = foldRates({}, { [wheat]: 30 }, 1); assert.ok(r[wheat] > 5);
  for (let k = 0; k < 30; k++) foldRates(r, {}, 1);
  assert.equal(r[wheat], undefined, 'a farm that stopped stops counting');
  assert.deepEqual(owed({ [wheat]: 20 }, 1000), { [wheat]: 20 * ESTATE.maxH }, 'at most maxH hours');
  const items = new Array(27).fill(null); items[0] = { id: stone, n: 1 };
  assert.equal(fill(items, wheat, 64 * 30), 64 * 26, 'a full chest is a full chest');
});
test('estates live: measured while you stand there, filled when you come back', () => {
  const wheat = B.wheat ?? 300;
  const chest = new Array(27).fill(null);
  const g = { ticks: 0, world: { dim: 0, loadedAt: () => true }, player: { pos: { x: 0, z: 0 }, inv: [] }, blockEntities: new Map([['0:3,64,3', { items: chest }]]) };
  const list = {}, base = [{ x: 0, y: 64, z: 0 }];
  tickEstates(g, list, base, null, null);
  for (let h = 1; h <= 4; h++) { chest[0] = { id: wheat, n: 16 * h }; g.ticks = h * ESTATE.every; tickEstates(g, list, base, null, null); }
  const e = Object.values(list)[0]; assert.ok(e.rates[wheat] > 5, 'a rate per hour: ' + e.rates[wheat]);
  g.player.pos.x = 5000; g.ticks += 100; tickEstates(g, list, base, null, null);
  assert.ok(e.away != null, 'away');
  g.player.pos.x = 0; g.ticks += 10 * 1000; const ev = tickEstates(g, list, base, null, null);
  const total = chest.reduce((s, x) => s + (x?.id === wheat ? x.n : 0), 0);
  assert.ok(total > 64 + 50 && ev[0]?.got?.[wheat] > 50, 'ten hours of wheat waiting: ' + total);
});

// Leif 2026-12-01 ("these are just chests I've looted ... that's not something that should be saved"): a generated
// chest near a base (loot) is never measured, caught up or refilled; only chests placed after the world was made count
import { recordEdit } from '../src/villagers/claims.js';
test('estates: a looted generated chest near the base is not yours; a chest you placed is', () => {
  const wheat = B.wheat ?? 300;
  const loot = new Array(27).fill(null), mine = new Array(27).fill(null);
  const world = { dim: 0, loadedAt: () => true, modified: new Map() };
  recordEdit(world, 6, 64, 6, B.chest ?? 54);   // the chest you set down
  const g = { ticks: 0, world, player: { pos: { x: 0, z: 0 }, inv: [] }, blockEntities: new Map([['0:3,64,3', { items: loot }], ['0:6,64,6', { items: mine }]]) };
  const list = {}, base = [{ x: 0, y: 64, z: 0 }];
  tickEstates(g, list, base, null, null);
  // the loot chest is filled by the generator (opened) and the player leaves junk in it; the placed chest gets a farm's wheat
  for (let h = 1; h <= 4; h++) { loot[0] = { id: wheat, n: 20 * h }; mine[0] = { id: wheat, n: 8 * h }; g.ticks = h * ESTATE.every; tickEstates(g, list, base, null, null); }
  const e = Object.values(list)[0];
  assert.ok(e.rates[wheat] > 2 && e.rates[wheat] < 20, 'only the placed chest\'s output: ' + e.rates[wheat]);
  assert.equal(e.sink[wheat], '0:6,64,6');
  g.player.pos.x = 5000; g.ticks += 100; tickEstates(g, list, base, null, null);
  g.player.pos.x = 0; g.ticks += 10 * 1000; tickEstates(g, list, base, null, null);
  assert.equal(loot[0].n, 80, 'the looted chest is never refilled');
  assert.ok(mine.reduce((s, x) => s + (x?.id === wheat ? x.n : 0), 0) > 32, 'the placed chest is');
});
