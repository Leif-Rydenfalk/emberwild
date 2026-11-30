// Round 4 of the realm (the lead builder's slices): the want wall (src/realm/wantwall.js), heirlooms for living
// families (src/realm/heirlooms.js), workers who sleep at night and the banner that marks a standing order
// (src/realm/orders.js). node --test test/realm-round4.test.mjs
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import '../src/gameplay_blocks.js';
import { BY_NAME as B, ITEMS, BLOCKS } from '../src/blocks.js';
import { SYSTEMS } from '../src/registry.js';
import { FakeWorld } from './fakeworld.mjs';
import { MOBS } from '../src/entities.js';
import { DECOR, dkey } from '../src/decor.js';
import { newEconomy, prices } from '../src/villagers/economy.js';
import * as WW from '../src/realm/wantwall.js';
import * as HE from '../src/realm/heirlooms.js';
import * as OR from '../src/realm/orders.js';
import { readTerms } from '../src/realm/law.js';
import { makeIdentity, makerName } from '../src/magic/identity.js';
import { bucket, resetStanding } from '../src/realm/standing.js';
import * as OR_POT from '../src/kitchen/pot.js';
import { HS } from '../src/realm/home.js';

const vec = (x, y, z) => ({ x, y, z, copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; }, distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); } });
function game({ px = 0, pz = 0 } = {}) {
  const world = FakeWorld.flat(B.grass, 64); let nid = 1; const fx = [];
  const g = {
    world, ticks: 1000, seed: 3, time: 6000, gen: { seed: 3, st: null }, meta: {}, blockEntities: new Map(), fx,
    beKey(x, y, z) { return `${world.dim}:${x},${y},${z}`; },
    blockEntity(x, y, z, type) { const k = this.beKey(x, y, z); let be = this.blockEntities.get(k); if (!be) { be = type === 'kitchen_pot' ? OR_POT.newPot() : { items: new Array(27).fill(null) }; this.blockEntities.set(k, be); } return be; },
    player: { pos: vec(px, 65, pz), yaw: 0, mode: 'survival', sneak: true, level: 0, inv: [], sel: 0, got: [],
      held() { return this.inv[this.sel]; }, consumeHeld(n = 1) { const s = this.inv[this.sel]; if (s) { s.n -= n; if (s.n <= 0) this.inv[this.sel] = null; } },
      give(id, n) { this.got.push([id, n]); return 0; }, count: () => 0, take() {} },
    events: { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...a) { for (const f of this.h[e] || []) f(...a); } },
    entities: { list: [], drops: [],
      spawn(type, x, y, z) { const def = MOBS[type] || { health: 20 }; const e = { id: nid++, type, def, pos: vec(x, y, z), vel: vec(0, 0, 0), health: 20, ai: {} }; this.list.push(e); return e; },
      dropItem(id, n) { this.drops.push([id, n]); } },
    particles: { glints: (...a) => fx.push(['glints', ...a]), burst: (...a) => fx.push(['burst', ...a]), hearts: (...a) => fx.push(['hearts', ...a]) }, audio: { play() {} }, ui: {},
    folk: { state: { settlements: {} } },
  };
  world.dim = 0;
  return g;
}
const sumDrops = (g, id) => g.entities.drops.filter(d => d[0] === id).reduce((a, d) => a + d[1], 0);

// a town with a stone wall east of its market and a famished economy
function town(g) {
  for (let z = -1; z <= 3; z++) for (let y = 65; y <= 67; y++) g.world.set(6, y, z, B.stone_bricks ?? B.cobblestone);
  const E = newEconomy([{ role: 'house' }, { role: 'house' }, { role: 'bakery' }, { role: 'market' }, { role: 'farm' }], 'thriving', 7);
  E.pop = 30; E.coin = 600; E.stock.bread = 0; E.stock.wheat = 0; E.price = prices(E);
  const s = { id: 'set:7', bell: [0, 65, 0], r: 48, folk: [], vx: { kind: 'town', econ: E } };
  g.folk.state.settlements[s.id] = s;
  return s;
}

// ---------- the want wall ----------
test('the want wall reads the town economy: what it lacks, dearest first, nothing from a town without coin', () => {
  const g = game(), s = town(g), E = s.vx.econ;
  const w = WW.wantsOf(E);
  assert.ok(w.length >= 1 && w.length <= WW.WANT.slots);
  assert.ok(w.every(o => o.price > WW.WANT.price && ITEMS[o.id]), 'only real shortages with a real item');
  assert.ok(w.some(o => o.good === 'bread' || o.good === 'wheat'), 'a hungry town wants food: ' + w.map(o => o.good));
  for (let k = 1; k < w.length; k++) assert.ok(w[k - 1].price >= w[k].price);
  assert.deepEqual(WW.wantsOf({ ...E, coin: 0 }), []);
  E.stock.bread = 999; E.stock.wheat = 999; E.price = prices(E);
  assert.ok(!WW.wantsOf(E).some(o => o.good === 'bread'), 'enough bread: no bread on the wall');
});

test('the wall is found beside the market and hung with frames: the want above, the emerald below', () => {
  WW.resetWantWalls(); DECOR.clear();
  const g = game(), s = town(g);
  const wall = WW.findWall((x, y, z) => g.world.get(x, y, z), 0, 65, 0);
  assert.ok(wall, 'a wall'); assert.equal(wall.cols.length, 3); assert.equal(wall.a, 1, 'facing -x, out of the wall');
  assert.ok(wall.cols.every(([x]) => x === 5));
  assert.equal(WW.findWall((x, y, z) => (x === 6 ? 0 : g.world.get(x, y, z)), 0, 65, 0), null, 'open land: no wall');
  const sys = SYSTEMS.find(q => q.name === 'realm_wantwall');
  g.ticks = 1040; sys.tick(g);
  const W = WW.WW.walls[s.id]; assert.ok(W);
  const [x, z] = W.cols[0], up = DECOR.get(dkey(0, x, W.y + 1, z)), lo = DECOR.get(dkey(0, x, W.y, z));
  assert.equal(up.kind, 'frame'); assert.equal(up.town, s.id); assert.ok(up.want && up.held.id === up.want.id);
  assert.equal(lo.held.id, B.lumen_shard);
  assert.equal(BLOCKS[g.world.get(x, W.y + 1, z)].anchor !== undefined || g.world.get(x, W.y + 1, z) === B.decor_anchor_0 + 1, true);
  // saved and loaded: the wall stays where it was
  const o = JSON.parse(JSON.stringify(sys.save())); WW.resetWantWalls(); sys.load(o);
  assert.deepEqual(WW.WW.walls[s.id].cols, W.cols);
});

test('delivering: the town takes what it lacks, pays emeralds from its coin, the frame empties when filled', () => {
  WW.resetWantWalls(); DECOR.clear(); resetStanding();
  const g = game(), s = town(g), E = s.vx.econ, sys = SYSTEMS.find(q => q.name === 'realm_wantwall');
  g.ticks = 1040; sys.tick(g);
  const W = WW.WW.walls[s.id], [x, z] = W.cols[0], y = W.y + 1, want = DECOR.get(dkey(0, x, y, z)).want, n0 = want.n, coin0 = E.coin, st0 = E.stock[want.good];
  g.target = () => ({ hit: { x, y, z } });
  // the wrong thing: refused (a grey shake), nothing taken
  g.player.inv[0] = { id: B.cobblestone, n: 10 };
  assert.equal(WW.clickWant(g, 'use'), true); assert.equal(g.player.inv[0].n, 10);
  // part of it, then the rest
  const half = Math.max(1, Math.floor(n0 / 2));
  g.player.inv[0] = { id: want.id, n: half };
  assert.equal(WW.clickWant(g, 'use'), true);
  assert.equal(g.player.inv[0], null); assert.equal(E.stock[want.good], st0 + half);
  g.player.inv[0] = { id: want.id, n: 64 };
  WW.clickWant(g, 'use');
  assert.equal(g.player.inv[0].n, 64 - (n0 - half), 'only what it still needs');
  const paid = sumDrops(g, B.lumen_shard);
  assert.ok(paid >= 1, 'emeralds paid: ' + paid);
  assert.ok(E.coin < coin0 && Math.abs((coin0 - E.coin) - paid * WW.WANT.coin) < 1e-6, 'paid from the town coin');
  assert.equal(DECOR.get(dkey(0, x, y, z)).held, null, 'filled: the want frame empties');
  assert.equal(DECOR.get(dkey(0, x, y - 1, z)).held, null, 'and the emerald frame');
  assert.ok((bucket(g).deeds.trade || 0) >= 2, 'a trade each time');
  // a frame of the town gives nothing when broken (decor.js rec.town)
  assert.equal(DECOR.get(dkey(0, x, y, z)).town, s.id);
});

// ---------- heirlooms ----------
function heirloomFor(fam, age = 3) {
  for (let s = 1; s < 50000; s++) if (HE.surname(makerName(s)) === fam) { const i = makeIdentity(s, B.iron_sword, { age }); return { id: B.iron_sword, n: 1, ess: { v: 1, o: 'found', t: 0, a: {}, i } }; }
  return null;
}
const folkOf = (g, seed, x = 2, z = 0) => { const e = g.entities.spawn('hearthfolk', x, 65, z); e.folk = { fid: seed, seed, sid: 'set:7', alive: true }; return e; };

test('heirlooms: old found things with a maker are their family\'s; bought new ones and stackables are not', () => {
  const v = { seed: 1234 }, fam = HE.familyOf(v);
  assert.ok(fam && fam.length > 1);
  const st = heirloomFor(fam);
  assert.deepEqual(HE.heirloomOf(st).family, fam);
  assert.ok(HE.knows(v, HE.heirloomOf(st)));
  assert.equal(HE.heirloomOf(heirloomFor(fam, 7)), null, 'new (the Rekindling): not an heirloom');
  assert.equal(HE.heirloomOf({ id: B.bread, n: 1, ess: st.ess }), null, 'a stackable is not');
  assert.equal(HE.heirloomOf({ id: B.iron_sword, n: 1 }), null, 'no maker recorded: not');
  assert.equal(HE.surname('Ada of the Ford'), 'of the Ford');
});

test('heirlooms: the family turns to it when you hold it near (once a while), others do not', () => {
  HE.resetHeirlooms();
  const g = game(); let kin = null, other = null;
  for (let s = 1; s < 4000 && !(kin && other); s++) { const f = HE.familyOf({ seed: s }); if (!kin && f === 'Wren') kin = s; else if (!other && f !== 'Wren') other = s; }
  const ek = folkOf(g, kin, 2, 0), eo = folkOf(g, other, -2, 0);
  g.player.inv[0] = heirloomFor('Wren');
  assert.equal(HE.recognise(g), 1);
  assert.ok(ek.heirSeen && !eo.heirSeen);
  assert.ok(g.fx.some(f => f[0] === 'glints'));
  assert.equal(HE.recognise(g), 0, 'not again at once');
  g.ticks += HE.HEIR.cool + 1; assert.equal(HE.recognise(g), 1);
  ek.pos.x = 40; g.ticks += HE.HEIR.cool + 1; assert.equal(HE.recognise(g), 0, 'too far');
});

test('heirlooms: returned to the family, standing rises, a few emeralds back; a stranger does not take it', () => {
  resetStanding();
  const g = game(); let kin = null, other = null;
  for (let s = 1; s < 4000 && !(kin && other); s++) { const f = HE.familyOf({ seed: s }); if (!kin && f === 'Ashby') kin = s; else if (!other && f !== 'Ashby') other = s; }
  const ek = folkOf(g, kin), eo = folkOf(g, other);
  g.player.inv[0] = heirloomFor('Ashby');
  assert.equal(HE.returnHeirloom(g, eo, g.player.inv[0]), false);
  assert.ok(g.player.inv[0]);
  assert.equal(HE.returnHeirloom(g, ek, g.player.inv[0]), true);
  assert.equal(g.player.inv[0], null);
  const B0 = bucket(g); assert.ok(B0.deeds.gift >= HE.HEIR.gift && B0.deeds.answered > 0);
  const em = g.player.got.filter(([id]) => id === B.lumen_shard).reduce((a, [, n]) => a + n, 0);
  assert.ok(em >= HE.HEIR.reward[0] && em <= HE.HEIR.reward[1]);
  assert.deepEqual(ek.folk.heirlooms.length, 1);
});

// ---------- orders: night and the marker ----------
const sealed = (text, a = 0.6, kind = 'sealed_writ') => ({ id: B[kind], n: 1, order: { kind, from: 'paper', text, terms: {}, verbs: readTerms(text).verbs, to: null, dir: null, a, by: 'p' } });
test('a standing order gets a realm banner beside it; it goes when the order ends or is replaced', () => {
  OR.resetOrders(); DECOR.clear();
  const g = game();
  g.world.set(3, 65, 3, B.chest); g.blockEntity(3, 65, 3);
  g.world.set(8, 65, 3, B.chest); g.blockEntity(8, 65, 3);
  const o = OR.postOrder(g, sealed('move the wheat').order, { x: 3, y: 65, z: 3 });
  assert.ok(o && o.mark, 'marked');
  const [mx, my, mz] = o.mark, rec = DECOR.get(dkey(0, mx, my, mz));
  assert.equal(rec.kind, 'banner'); assert.equal(rec.a, 4); assert.equal(rec.town, 'order:' + o.id); assert.deepEqual(rec.banner, OR.MARK_BANNER);
  assert.equal(g.world.get(mx, my, mz), B.decor_anchor_0 + 4);
  assert.ok(Math.abs(mx - 3) <= 1 && Math.abs(mz - 3) <= 1);
  // replaced: the old banner goes, a new one stands
  const o2 = OR.postOrder(g, sealed('move everything').order, { x: 3, y: 65, z: 3 });
  assert.ok(o2.mark); assert.equal(DECOR.size, 1);
  // the chest broken: the order and its banner go
  g.world.set(3, 65, 3, 0);
  OR.tickOrders(g);
  assert.equal(OR.O.list.length, 0); assert.equal(DECOR.size, 0); assert.equal(g.world.get(o2.mark?.[0] ?? mx, my, mz), 0);
});

test('workers sleep at night: the order waits with its worker, nobody is hired, the step resumes at dawn', () => {
  OR.resetOrders(); DECOR.clear(); HS.sids = ['own:1'];
  const g = game();
  g.world.set(3, 65, 3, B.chest); const be = g.blockEntity(3, 65, 3); be.items[0] = { id: B.wheat, n: 10 };
  g.world.set(8, 65, 3, B.chest); g.blockEntity(8, 65, 3);
  const e = g.entities.spawn('hearthfolk', 4, 65, 4); e.folk = { fid: 1, sid: 'own:1', alive: true };
  const o = OR.postOrder(g, sealed('move the wheat').order, { x: 3, y: 65, z: 3 });
  g.time = 18000;   // night
  OR.tickOrders(g);
  assert.equal(o.ph, 'night'); assert.equal(e.orderId ?? null, null, 'nobody hired at night');
  g.time = 3000; g.ticks += 20; OR.tickOrders(g);
  assert.notEqual(o.ph, 'night'); assert.equal(e.orderId, o.id, 'hired in the morning');
  const ph = o.ph, goal = e.orderGoal && e.orderGoal.slice();
  g.time = 14000; g.ticks += 20; OR.tickOrders(g);
  assert.equal(o.ph, 'night'); assert.equal(e.orderGoal, null, 'the worker goes to its own night');
  assert.equal(e.orderId, o.id, 'still the same worker');
  g.time = 1000; g.ticks += 20; OR.tickOrders(g);
  assert.notEqual(o.ph, 'night');
  if (goal) assert.ok(e.orderGoal, 'back to where it was going');
  void ph;
});

test('cost: a town wall pass and a heirloom pass stay small', () => {
  WW.resetWantWalls(); DECOR.clear();
  const g = game(), s = town(g); for (let k = 0; k < 30; k++) g.folk.state.settlements['far:' + k] = { id: 'far:' + k, bell: [3000 + k, 65, 0], folk: [], vx: { econ: s.vx.econ } };
  for (let k = 0; k < 20; k++) folkOf(g, 100 + k, k % 5, k % 3);
  g.player.inv[0] = heirloomFor('Wren');
  const sw = SYSTEMS.find(q => q.name === 'realm_wantwall'), sh = SYSTEMS.find(q => q.name === 'realm_heirlooms');
  sw.tick({ ...g, ticks: 40 });   // (the wall search, once)
  const t0 = performance.now(); const N = 2000;
  for (let k = 0; k < N; k++) { g.ticks = 2000 + k; sw.tick(g); sh.tick(g); }
  const ms = performance.now() - t0;
  console.log(`  want wall + heirlooms: ${(ms / N * 1000).toFixed(1)} us a tick (avg over ${N})`);
  assert.ok(ms / N < 0.2, 'well under a fifth of a millisecond a tick: ' + (ms / N).toFixed(3));
});
