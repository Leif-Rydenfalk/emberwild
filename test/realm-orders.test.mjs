// Round 3 of the realm: standing orders (src/realm/orders.js: cook, feast, farm, move, trade near you and caught up
// while away), your regiments as levies at your side (src/army/followers.js spawnLevy, src/realm/signs.js), joining your
// army by order, ambassadors founding colonies (law.js foundColony, src/realm/colonies.js), the empires obeying the
// warlord gate, and marches leaving their marks. node --test test/realm-orders.test.mjs
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import '../src/gameplay_blocks.js';
import '../src/mobs/raiders.js';
import '../src/mobs/empire.js';
import { BY_NAME as B, ITEMS, BLOCKS } from '../src/blocks.js';
import { SYSTEMS, AI } from '../src/registry.js';
import { FakeWorld } from './fakeworld.mjs';
import { recordEdit, Claims } from '../src/villagers/claims.js';
import { R, resetRealm } from '../src/realm/index.js';
import * as OR from '../src/realm/orders.js';
import { HS } from '../src/realm/home.js';
import { createWorld, worldHour, saveWorld, loadWorld, REALM } from '../src/realm/world.js';
import { ST, KIND as UK } from '../src/realm/armies.js';
import { readTerms, postJob, tickJobs, COLONY } from '../src/realm/law.js';
import { bucket } from '../src/realm/standing.js';
import * as FO from '../src/army/followers.js';
import { SIGN_STATE, placeTrace } from '../src/realm/signs.js';
import { found as foundColonyLive, setVillagers } from '../src/realm/colonies.js';
import { gateTargets } from '../src/empires/index.js';
import { SERVICES } from '../src/registry.js';
import { MOBS } from '../src/entities.js';
import { onRealm, emitRealm } from '../src/realm/state.js';

const vec = (x, y, z) => ({ x, y, z, copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; }, distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); } });
const chest = () => ({ items: new Array(27).fill(null) });
// a flat world (grass at 64), block entities, a player, folk; spawn makes plain entities
function game({ px = 0, pz = 0 } = {}) {
  const world = FakeWorld.flat(B.grass, 64); let nid = 1;
  const g = {
    world, ticks: 1000, seed: 3, time: 6000, gen: { seed: 3, st: null }, meta: {}, blockEntities: new Map(),
    beKey(x, y, z) { return `${world.dim}:${x},${y},${z}`; },
    blockEntity(x, y, z, type) { const k = this.beKey(x, y, z); let be = this.blockEntities.get(k); if (!be) { be = type === 'kitchen_pot' ? OR_POT.newPot() : chest(); this.blockEntities.set(k, be); } return be; },
    player: { pos: vec(px, 65, pz), yaw: 0, mode: 'survival', sneak: true, level: 0, inv: [], sel: 0, onGround: true, held() { return this.inv[this.sel]; }, consumeHeld(n = 1) { const s = this.inv[this.sel]; if (s) { s.n -= n; if (s.n <= 0) this.inv[this.sel] = null; } }, count: () => 0, take() {} },
    events: { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...a) { for (const f of this.h[e] || []) f(...a); } },
    entities: { list: [], drops: [],
      spawn(type, x, y, z) { const def = MOBS[type] || { health: 20, ai: type }; const e = { id: nid++, type, def, pos: vec(x, y, z), prev: vec(x, y, z), vel: vec(0, 0, 0), health: def.health || 20, maxHealth: def.health || 20, ai: { cd: 0 } }; this.list.push(e); return e; },
      remove(e) { const i = this.list.indexOf(e); if (i >= 0) this.list.splice(i, 1); }, dropItem() {}, damage(e, n) { e.health -= n; if (e.health <= 0) { e.dead = 1; g.events.emit('kill', e); } } },
    particles: {}, audio: {}, ui: {},
  };
  world.dim = 0;
  return g;
}
import * as OR_POT from '../src/kitchen/pot.js';
const folk = (g, x, z, sid = 'own:1', fid = 1) => { const e = g.entities.spawn('hearthfolk', x, 65, z); e.folk = { fid, sid, alive: true, name: 'Ama' }; return e; };
const sealed = (text, a = 0.6, kind = 'sealed_writ') => ({ id: B[kind], n: 1, order: { kind, from: kind === 'law_book' ? 'book' : 'paper', text, terms: {}, verbs: readTerms(text).verbs, to: null, dir: null, a, by: 'p' } });
// run the orders system n times; the worker walks to its goal at once (the classic AI's walk is not under test)
function run(g, n, after = null) {
  const sys = SYSTEMS.find(s => s.name === 'realm_orders');
  for (let k = 0; k < n; k++) {
    g.ticks += OR.ORD.every; sys.tick(g);
    for (const e of g.entities.list) if (e.orderGoal) { e.pos.x = e.orderGoal[0] + 0.5; e.pos.y = e.orderGoal[1]; e.pos.z = e.orderGoal[2] + 0.5; }
    after?.();
  }
}
const inChest = (be, name) => be.items.reduce((a, s) => a + (s && s.id === B[name] ? s.n : 0), 0);

// ---------- reading ----------
test('orders are read from the words, the block says where when the words do not', () => {
  assert.equal(OR.orderKind('Cook for the hall'), 'cook');
  assert.equal(OR.orderKind('Prepare a feast for the harvest'), 'feast', 'feast before farm');
  assert.equal(OR.orderKind('tend the fields'), 'farm');
  assert.equal(OR.orderKind('carry the wheat to the mill'), 'move');
  assert.equal(OR.orderKind('sell at the market'), 'trade');
  assert.equal(OR.orderKind('join me and fight by my side'), 'follow');
  assert.equal(OR.orderKind('', 'cooking_pot'), 'cook');
  assert.equal(OR.orderKind('', 'farmland'), 'farm');
  assert.equal(OR.orderKind('', 'chest'), null, 'a blank order on a chest is no order: the chest opens');
  const f = OR.itemFilter('move the wheat and the iron');
  assert.ok(f.has(B.wheat) && f.has(B.iron_ingot));
  assert.equal(OR.itemFilter('move everything'), null);
});

// ---------- pure cycles ----------
test('a cook cycle takes a recipe from the chests, needs a fire and bowls, and puts dishes away', () => {
  const ch = [{ k: 'a', items: chest().items }];
  OR.putInto(ch, { id: B.raw_beef, n: 2 }); OR.putInto(ch, { id: B.carrot, n: 2 }); OR.putInto(ch, { id: B.potato, n: 2 }); OR.putInto(ch, { id: B.bowl, n: 3 });
  assert.equal(OR.cycleOnce({ k: 'cook' }, { chests: ch, heat: 0 }), null, 'no fire, no food');
  const made = OR.cycleOnce({ k: 'cook' }, { chests: ch, heat: 1, pot: 'metal' });
  assert.ok(made && made[B.beef_stew] >= 1, JSON.stringify(made));
  assert.equal(OR.countIn(ch).get(B.bowl) || 0, 3 - made[B.beef_stew], 'one bowl a portion');
  assert.equal(OR.countIn(ch).get(B.raw_beef), 1, 'one beef went in');
  // the bowls ran out: the second pot serves what bowls there are, then nothing more is cooked
  for (let k = 0; k < 4; k++) OR.cycleOnce({ k: 'cook' }, { chests: ch, heat: 1, pot: 'metal' });
  assert.equal(OR.countIn(ch).get(B.bowl) || 0, 0);
  const before = OR.countIn(ch).get(B.raw_beef) || 0;
  assert.equal(OR.cycleOnce({ k: 'cook' }, { chests: ch, heat: 1, pot: 'metal' }), null, 'no bowls: nothing served');
  assert.equal(OR.countIn(ch).get(B.raw_beef) || 0, before, 'and nothing wasted');
});
test('feast, move and trade cycles keep to what is there', () => {
  const ch = [{ k: 'a', items: chest().items }];
  for (const n of ['cooked_chicken', 'bread', 'carrot', 'baked_potato', 'onion']) if (B[n] !== undefined) OR.putInto(ch, { id: B[n], n: 1 });
  const fm = OR.cycleOnce({ k: 'feast' }, { chests: ch });
  assert.ok(fm && Object.keys(fm).length === 1, 'a feast made');
  assert.equal(OR.cycleOnce({ k: 'feast' }, { chests: ch }), null, 'the pantry is bare now');
  const src = [{ k: 's', items: chest().items }], dst = [{ k: 'd', items: chest().items }];
  OR.putInto(src, { id: B.wheat, n: 100 }); OR.putInto(src, { id: B.cobblestone, n: 10 });
  const o = { k: 'move', items: [B.wheat] };
  while (OR.cycleOnce(o, { chests: src, out: dst })) { /* every trip */ }
  assert.equal(OR.countIn(dst).get(B.wheat), 100); assert.equal(OR.countIn(src).get(B.cobblestone), 10, 'only what the words named');
  const tr = [{ k: 't', items: chest().items }]; OR.putInto(tr, { id: B.wheat, n: 64 });
  let purse = 2; const sell = (id, n, pay) => { const p = Math.min(pay, purse); purse -= p; return p; };
  const t = { k: 'trade' }; let got = 0;
  for (let k = 0; k < 5; k++) { const m = OR.cycleOnce(t, { chests: tr, sell }); if (!m) break; got += m[B.lumen_shard] || 0; }
  assert.equal(got, 2, 'the market pays what it has (20 wheat an emerald)');
  assert.ok(OR.cycleOnce(t, { chests: (OR.putInto(tr, { id: B.wheat, n: 20 }), tr), sell }) === null, 'a market with no emeralds buys nothing');
  assert.ok((OR.countIn(tr).get(B.wheat) || 0) >= 20, 'unsold wheat stays');
});
test('away: hours x the measured pace, bounded, stopped by the pantry', () => {
  const o = { k: 'cook', cyc: 1000, str: 1 };
  assert.equal(OR.cyclesFor(o, 10), 10); assert.equal(OR.cyclesFor(o, 500), OR.ORD.maxH, 'at most three days');
  assert.equal(OR.cyclesFor({ ...o, str: 1.5 }, 10), 15, 'a stronger station works faster');
  const farm = { k: 'farm', str: 1 }, ch = [{ k: 'f', items: chest().items }];
  const made = OR.farmAway(farm, { chests: ch, field: new Array(9).fill('wheat') }, OR.ORD.growH * 2);
  assert.equal(made[B.wheat], 18, 'two harvests of nine cells');
});

// ---------- live: a kitchen, a field, a chest line ----------
function live(px = 0) {
  resetRealm(); OR.resetOrders(); HS.sids = ['own:1'];
  const g = game({ px });
  R.game = g;
  return g;
}
test('live cook: a villager carries the pantry to the pot, the fire cooks it, the stew goes in the chest', () => {
  const g = live(), w = g.world;
  w.set(0, 64, 0, B.campfire); w.set(0, 65, 0, B.cooking_pot);
  w.set(3, 65, 0, B.chest); const be = g.blockEntity(3, 65, 0, 'chest');
  be.items[0] = { id: B.raw_beef, n: 3 }; be.items[1] = { id: B.carrot, n: 3 }; be.items[2] = { id: B.potato, n: 3 }; be.items[3] = { id: B.bowl, n: 16 };
  folk(g, 6, 6);
  g.player.inv[0] = sealed('Cook for us');
  assert.equal(R.postOrder(g, { x: 0, y: 65, z: 0 }, g.player.inv[0]), true, 'posted at the pot (sneaking)');
  assert.equal(g.player.inv[0], null, 'the sealed order is spent');
  const pot = g.blockEntity(0, 65, 0, 'kitchen_pot');
  run(g, 60, () => { for (let k = 0; k < 20; k++) OR_POT.potTick(pot, OR_POT.heatBelow(w, 0, 65, 0), 'metal'); });
  assert.ok(inChest(be, 'beef_stew') >= 2, 'stew in the chest: ' + inChest(be, 'beef_stew'));
  assert.ok(inChest(be, 'raw_beef') < 3);
  assert.equal(be.items.filter(q => q && q.id === B.beef_stew).length, 1, 'the stews stack as the kitchen stacks dishes');
  const o = OR.O.list[0]; assert.ok(o.cycles >= 1 && o.cyc > 0, 'a measured pace');
  // the fire goes out: the cook waits (motes), nothing burns
  w.set(0, 64, 0, B.stone); const n = inChest(be, 'beef_stew');
  run(g, 30, () => { for (let k = 0; k < 20; k++) OR_POT.potTick(pot, OR_POT.heatBelow(w, 0, 65, 0), 'metal'); });
  assert.ok(inChest(be, 'beef_stew') <= n + 7, 'at most the pot already on the fire');
  // away and back: the averaged hours, with the real pantry
  w.set(0, 64, 0, B.campfire);
  be.items[0] = { id: B.raw_beef, n: 2 }; be.items[1] = { id: B.carrot, n: 2 }; be.items[2] = { id: B.potato, n: 2 }; be.items[3] = { id: B.bowl, n: 32 };
  g.player.pos.x = 5000; run(g, 1);
  assert.ok(o.away != null, 'noted the hour you left');
  g.ticks += 24 * 1000; g.player.pos.x = 0;
  const before = inChest(be, 'beef_stew'); run(g, 1);
  assert.ok(inChest(be, 'beef_stew') > before, 'cooked while you were away');
  assert.equal(inChest(be, 'raw_beef'), 0, 'the pantry spent');
});
test('live farm: ripe crops reaped and replanted, bare farmland sown from the chest', () => {
  const g = live(), w = g.world;
  for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) { w.set(x, 64, z, B.farmland); w.set(x, 65, z, x === 1 && z === 1 ? 0 : B.wheat_3); }
  w.set(5, 65, 0, B.chest); const be = g.blockEntity(5, 65, 0, 'chest'); be.items[0] = { id: B.wheat_seeds, n: 4 };
  folk(g, 4, 4);
  assert.ok(R.postOrder(g, { x: 0, y: 64, z: 0 }, sealed('farm')));
  run(g, 80);
  assert.equal(w.get(1, 65, 1), B.wheat_0, 'the bare cell sown');
  let young = 0; for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) if (w.get(x, 65, z) === B.wheat_0) young++;
  assert.equal(young, 9, 'reaped and replanted');
  assert.ok(inChest(be, 'wheat') >= 8, 'the harvest in the chest: ' + inChest(be, 'wheat'));
});
test('live move: chest to chest, only what the order names; a villager can be given the order by hand', () => {
  const g = live(), w = g.world;
  w.set(0, 65, 0, B.chest); w.set(8, 65, 0, B.chest);
  const a = g.blockEntity(0, 65, 0, 'chest'), b = g.blockEntity(8, 65, 0, 'chest');
  a.items[0] = { id: B.wheat, n: 40 }; a.items[1] = { id: B.cobblestone, n: 5 };
  const e = folk(g, 2, 2, 'other:1', 7);
  g.player.inv[0] = sealed('move the wheat');
  assert.equal(OR.orderByHand(g, e, g.player.inv[0]), true, 'given by hand: bound to the nearest chest');
  assert.equal(OR.O.list[0].fid, 7);
  run(g, 20);
  assert.equal(inChest(b, 'wheat'), 40); assert.equal(inChest(a, 'cobblestone'), 5);
  // breaking the chest ends the order
  w.set(0, 65, 0, 0); run(g, 2); assert.equal(OR.O.list.length, 0);
});

// ---------- joining your army by order; your regiments as levies ----------
test('an oath by order: a villager joins your band without lumen; levies do not count against the band', () => {
  const g = live();
  g.folk = { state: { settlements: { 's1': { id: 's1', folk: [{ alive: true }, { alive: true }, { alive: true }] } } }, leave: v => null, rejoin: () => true };
  const e = folk(g, 1, 1, 's1', 3);
  g.player.inv[0] = sealed('Join me and fight by my side');
  assert.equal(OR.orderByHand(g, e, g.player.inv[0]), true);
  const sworn = g.entities.list.filter(q => q.sworn);
  assert.equal(sworn.length, 1); assert.equal(g.player.inv[0], null, 'the order was spent, no lumen asked');
  const lv = FO.spawnLevy(g, [4, 65, 4], { reg: 0, rep: 50, post: { x: 4, y: 65, z: 4 } });
  assert.ok(lv.fol.levy && lv.post && !lv.persist);
  assert.equal(FO.bandOf(g.entities, lv.sworn).length, 1, 'the levy is not in the band count');
  // the horn blown near them calls them off their post to your side
  g.player.sneak = false;
  FO.blowHorn(g, {});
  assert.equal(lv.post, null, 'called');
  const saved = SYSTEMS.find(s => s.name === 'followers').save();
  assert.ok(!saved.list.some(o => o.fol?.levy), 'levies are never saved (the model holds the regiment)');
});
test('your regiments near you stand in as levies; each one slain costs its share; out of reach they go back', () => {
  resetRealm(); OR.resetOrders();
  const g = game({ px: 0, pz: 0 }); R.game = g;
  const W = createWorld(11, { radius: 3000 }); R.W = W;
  const a = W.A.add({ x: 30, z: 30, count: 400, owner: REALM, kind: UK.soldier, state: ST.garrison, camp: -1 });
  g.ticks = 20 * 50; emitRealm('tick', g);
  const lev = g.entities.list.filter(e => e.fol?.levy);
  assert.ok(lev.length >= 1 && lev.length <= 8, 'a capped band of levies: ' + lev.length);
  assert.equal(W.A.state[a], ST.live);
  const rep = lev[0].fol.levy.rep; assert.ok(Math.abs(rep * lev.length - 400) < rep + 1, 'together they are the regiment');
  emitRealm('kill', lev[0], true);
  assert.equal(Math.round(W.A.count[a]), 400 - rep, 'a levy slain costs the regiment its share');
  g.player.pos.x = 2000; g.ticks += 20; emitRealm('tick', g);
  assert.equal(g.entities.list.filter(e => e.fol?.levy).length, 0, 'back into the model');
  assert.equal(W.A.state[a], ST.garrison);
  // a save taken while they stood in: they are not stuck as "live" after the load
  W.A.state[a] = ST.live;
  const V = loadWorld(JSON.parse(JSON.stringify(saveWorld(W))));
  assert.equal(V.A.state[0] === ST.live || [...Array(V.A.n).keys()].some(i => V.A.alive[i] && V.A.state[i] === ST.live), false, 'no regiment left live after a load');
  SIGN_STATE.mine.clear(); SIGN_STATE.mineCd.clear();
});

// ---------- ambassadors ----------
test('ambassadors: a writ to found a colony sends settlers out; the colony is yours and becomes real out of sight', () => {
  const W = createWorld(21, { radius: 4000 });
  const S = W.S; let i = -1; for (let k = 0; k < S.n; k++) if (S.alive[k] && S.adult[k] > COLONY.minAdults + 10 && !(S.flags[k] & 32)) { i = k; break; }
  assert.ok(i >= 0);
  const rt = readTerms('Send ambassadors east to found a farm');
  assert.ok(rt.verbs.some(v => v.verb === 'found' && v.farm), JSON.stringify(rt.verbs));
  const n0 = S.n, adults = S.adult[i];
  postJob(W, { verb: 'found', i, a: 0.8, dir: [1, 0], farm: true, by: 'p' });
  for (let h = 0; h < 48 && !(W.colonies || []).length; h++) tickJobs(W, 1, { willing: () => 0.9 });
  assert.equal(W.colonies.length, 1); const c = W.colonies[0];
  assert.ok(S.n > n0 && S.alive[c.i] && S.adult[i] < adults, 'settlers left their mother');
  assert.ok(c.x > S.x[i] + COLONY.min * 0.6, 'east, as the writ said');
  assert.ok(W.R.has(i, c.i), 'a road home');
  assert.ok(saveWorld(W).colonies.length === 1, 'saved');
  // the live glue: pledged to you, then a real hamlet (the villagers' own founding), never near your builds
  resetRealm(); const g = game({ px: c.x + 200, pz: c.z }); R.game = g; R.W = W;
  emitRealm('hour', [{ t: 'founded', i: c.i, colony: true, by: 'p' }]);
  assert.ok(bucket(g).pledged[String(c.i)] && bucket(g).colonies[String(c.i)], 'yours for good');
  const made = [], survivors = [];
  setVillagers({ newSettlement: (gg, id, bell, r) => { const s = { id, bell, r, folk: [], vx: { realm: {} } }; made.push(s); return s; } });
  g.villagers = { claims: new Claims(), spawnSurvivor: (at, o) => survivors.push([at, o]) };
  // a build of yours where the colony would stand: it moves on, never on top of it
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) { g.world.set(c.x + dx, 65, c.z + dz, B.cobblestone); recordEdit(g.world, c.x + dx, 65, c.z + dz, B.cobblestone); }
  const bx = c.x, bz = c.z;
  assert.equal(foundColonyLive(g, W, c), true);
  const s = made[0]; assert.ok(s.id.startsWith('ham:'), 'a hamlet the villagers found themselves');
  assert.ok(Math.hypot(s.bell[0] - bx, s.bell[2] - bz) > 28, 'clear of your build (the villagers\' claims)');
  assert.ok(Math.hypot(s.bell[0] - c.x, s.bell[2] - c.z) < 1, 'the model follows where it really stands');
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) assert.equal(g.world.get(bx + dx, 65, bz + dz), B.cobblestone, 'your build untouched');
  assert.ok(survivors.length >= 4, 'settlers (a farmstead: one more)');
  assert.equal(s.vx.realm.p, true, 'its people are of your realm');
  assert.equal(R.links.get(s.id), c.i, 'joined to the model');
});

// ---------- the empires obey the warlord gate ----------
test('empires: no raid target in your area while the dark is latent; after the gate, as before', () => {
  const g = game({ px: 0, pz: 0 }); g.sessions = null;
  const list = [{ id: 'ham:a', kind: 'hamlet', x: 200, z: 0 }, { id: 'ham:b', kind: 'hamlet', x: 9000, z: 0 }];
  const was = SERVICES.warGate;
  SERVICES.warGate = () => ({ awake: false, home: null });
  assert.deepEqual(gateTargets(g, list).map(t => t.id), ['ham:b'], 'the village near you is spared');
  SERVICES.warGate = () => ({ awake: true, home: null });
  assert.equal(gateTargets(g, list).length, 2);
  SERVICES.warGate = was;
});

// ---------- marches leave marks, never on your builds ----------
test('a march leaves a cold campfire and a banner on open ground, never near what you built', () => {
  const g = game(); g.villagers = { claims: new Claims() };
  const at = placeTrace(g, 300, 300, 65, () => 0.5);
  assert.ok(at, 'placed'); assert.equal(g.world.get(at[0], at[1], at[2]), B.campfire_out);
  const g2 = game(); g2.villagers = { claims: new Claims() };
  g2.world.set(300, 65, 300, B.cobblestone); recordEdit(g2.world, 300, 65, 300, B.cobblestone);
  assert.equal(placeTrace(g2, 300, 300, 65, () => 0.5), null, 'your build is near: no mark');
});

// ---------- house parts on order (idea 2) ----------
test('a sealed writ asks for a house part: the builder takes wood and stone from a chest and builds it, block by block', () => {
  assert.equal(OR.orderKind('Build me a barn'), 'build'); assert.equal(OR.buildOf('a well'), 'well');
  assert.equal(OR.orderKind('cook well for the hall'), 'cook'); assert.equal(OR.buildOf('the harvest went well this year'), null);
  OR.resetOrders(); HS.sids = ['own:1'];
  const g = game(), w = g.world, said = []; g.ui.toast = (m) => said.push(m);
  g.player.pos = vec(0.5, 65, -8.5);
  w.set(4, 65, 0, B.chest); const ch = g.blockEntity(4, 65, 0, 'chest');
  const e = folk(g, 1, -2);
  const rec = OR.postOrder(g, { ...sealed('build a well').order }, { x: 0, y: 64, z: 0, n: [0, 1, 0] });
  assert.ok(rec, said.join()); assert.equal(rec.part, 'well'); assert.ok(rec.need.stone > 10 && rec.need.wood > 5);
  run(g, 10);
  assert.ok(said.some(m => /needs (stone|wood)/.test(m)), said.join());
  assert.equal(rec.job.done, false);
  ch.items[0] = { id: B.cobblestone, n: 64 }; ch.items[1] = { id: B.oak_log, n: 16 };
  run(g, 400);
  assert.equal(OR.O.list.includes(rec), false, `built ${rec.job.ap}/${rec.job.steps.length} ${rec.why}`);
  assert.equal(rec.job.skipped, 0);
  assert.ok(said.some(m => /well is built/.test(m)), said.join());
  let water = 0, cobble = 0; for (let x = -2; x <= 2; x++) for (let z = -1; z <= 5; z++) for (let y = 63; y <= 69; y++) { const id = w.get(x, y, z); if (id === B.water) water++; if (id === B.cobblestone) cobble++; }
  assert.ok(water >= 1 && cobble >= 15, `water ${water} cobble ${cobble}`);
  assert.ok(inChest(ch, 'cobblestone') < 64 && inChest(ch, 'cobblestone') > 20, 'paid for from the chest');
  assert.equal(e.orderId, null);
});
test('a house part that does not fit is refused with the reason and the sigil is kept', () => {
  OR.resetOrders();
  const g = game(), said = []; g.ui.toast = (m) => said.push(m);
  g.world.set(0, 64, 4, B.oak_planks);
  assert.equal(OR.postOrder(g, { ...sealed('build a barn').order }, { x: 0, y: 64, z: 0, n: [0, 0, 1] }), null);
  assert.match(said[0], /Cannot build that here: something is built there/);
  assert.equal(OR.O.list.length, 0);
});
