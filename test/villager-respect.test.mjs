// Villager respect, leadership, and better trades (src/villagers/respect.js).
// Tests Leif's verbatim idea and all sub-ideas A.1-A.10 & B.1-B.10.
// Run: node --test test/villager-respect.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
await import('../src/content/index.js');
const { BY_NAME: B, BLOCKS } = await import('../src/blocks.js');
const { Effects, EFFECTS } = await import('../src/effects.js');
const { effectRows } = await import('../src/effectsview.js');
const { price, takeAmount } = await import('../src/trades.js');
const { makeFolk, setProfession, FOLK_STATE } = await import('../src/mobs/folk.js');
const { gazeTick } = await import('../src/villagers/gaze.js');
const S = await import('../src/realm/standing.js');
const { DECOR, dkey } = await import('../src/decor.js');
const R = await import('../src/villagers/respect.js');

function makeGame(opts = {}) {
  const blocks = new Map();
  const world = {
    dim: 0,
    get(x, y, z) {
      const k = `${x},${y},${z}`;
      if (blocks.has(k)) return blocks.get(k);
      return y <= 10 ? B.grass : 0;
    },
    set(x, y, z, id) { blocks.set(`${x},${y},${z}`, id); },
    top(x, z) { return 10; },
    loadedAt() { return true; },
  };
  const inv = new Map();
  const player = {
    pos: { x: 0, y: 11, z: 0, distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); } },
    mode: 'survival',
    pot: { v: 1, pts: 0, by: {} },
    fx: null,
    count(id) { return inv.get(id) || 0; },
    give(id, n = 1) { inv.set(id, (inv.get(id) || 0) + n); return 0; },
    take(id, n = 1) { const cur = inv.get(id) || 0; inv.set(id, Math.max(0, cur - n)); },
  };
  player.fx = new Effects(player);
  const events = {
    h: {},
    on(k, fn) { (this.h[k] ||= []).push(fn); },
    emit(k, ...a) { (this.h[k] ||= []).forEach(fn => fn(...a)); },
  };
  const toasts = [], drops = [], entList = [];
  let nextEid = 100;
  const g = {
    ticks: 1000,
    daylight: 1,
    seed: 42,
    world,
    player,
    events,
    toasts,
    drops,
    inv,
    entities: {
      list: entList,
      drops,
      spawn(type, x, y, z) {
        const e = { id: nextEid++, type, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, health: 20, maxHealth: 20, onGround: true, def: { folk: type === 'hearthfolk' || type === 'wayfarer', health: 20 }, mesh: { rotation: { x: 0 }, scale: { setScalar() {} } }, ai: {}, fx: new Effects({}) };
        entList.push(e);
        return e;
      },
      remove(e) { const i = entList.indexOf(e); if (i >= 0) entList.splice(i, 1); },
      dropItem(id, n, x, y, z, extra) { drops.push({ id, n, x, y, z, extra }); },
    },
    particles: { burst() {}, glints() {}, hearts() {} },
    audio: { play() {}, mob() {} },
    ui: { toast(txt) { toasts.push(txt); } },
    toggleDoor(x, y, z) {
      const id = world.get(x, y, z);
      const name = BLOCKS[id]?.name || '';
      if (name === 'oak_door_b') world.set(x, y, z, B.oak_door_ob);
      else if (name === 'oak_door_ob') world.set(x, y, z, B.oak_door_b);
    },
    villagers: { state: { caravans: [] }, claims: { free: () => true, mark() {} } },
    ...opts,
  };
  return g;
}

function makeVillage(sid = 'v1', bell = [0, 11, 0]) {
  const s = FOLK_STATE.settlements[sid] = {
    id: sid, bell, r: 40, folk: [], beds: [], stations: [], seats: [[2, 11, 0], [8, 11, 0]], warm: [[0, 11, 0]],
    food: 8, gossip: {}, vx: { stock: { wood: 10, stone: 10, craft: 0, raw: 0 }, jobs: [], fields: [], realm: {} },
  };
  return s;
}

function addVillager(g, s, { prof = 'weaponsmith', x = 3, z = 0, baby = false, health = 20, seed = 101 } = {}) {
  const v = makeFolk(seed, null, s.id);
  if (prof) setProfession(v, prof);
  if (baby) v.baby = true;
  s.folk.push(v);
  const e = g.entities.spawn('hearthfolk', x, 11, z);
  e.folk = v; e.health = health; e.maxHealth = 20;
  v.eid = e.id;
  return { v, e };
}

function makeHostile(g, { type = 'mirewalker', x = 5, z = 0, hostile = true, undead = true, raider = false, elite = false, boss = false, playerHitAt = 1000 } = {}) {
  const e = {
    id: 900 + g.entities.list.length,
    type,
    pos: { x, y: 11, z },
    health: 0, maxHealth: 20, dead: 1,
    playerHitAt,
    elite,
    def: { hostile, undead, raider, boss, health: 20, name: type },
    ai: {},
    fx: new Effects({}),
  };
  return e;
}

function resetAll() {
  S.resetStanding();
  R.resetRespect();
  FOLK_STATE.settlements = {};
  FOLK_STATE.wayfarer = null;
  DECOR.clear();
}

test('A.1 & B.1 & B.2: witnesses matter, child/injured weigh more, Grateful buff + power + on-the-spot gift', () => {
  resetAll();
  const g = makeGame();
  const s = makeVillage('v1', [0, 11, 0]);

  // No witnesses -> no rescue credit, no buff, no power
  const loneMob = makeHostile(g, { x: 5, z: 0 });
  assert.equal(R.onMonsterKill(g, loneMob), null, 'kill without witnesses does not count');
  assert.equal(g.player.fx.level('grateful'), 0);
  assert.equal(g.player.pot.pts, 0);

  // Sleeping villager does not witness
  const { v: sleeper, e: sleepE } = addVillager(g, s, { x: 4, z: 0, seed: 11 });
  sleeper.act = { name: 'sleep' };
  assert.equal(R.onMonsterKill(g, makeHostile(g, { x: 5, z: 0 })), null, 'sleeping villager does not witness');
  sleeper.act = null;

  // Solid stone wall blocks LOS beyond earshot (6 blocks)
  for (let y = 11; y <= 14; y++) for (let z = -3; z <= 3; z++) g.world.set(10, y, z, B.stone);
  const farMob = makeHostile(g, { x: 16, z: 0 });
  assert.equal(R.findWitnesses(g, farMob).length, 0, 'blocked sight beyond earshot does not witness');

  // Clear sight: adult, injured adult, and child witness weights
  const { e: adultE } = addVillager(g, s, { x: 2, z: 0, seed: 22, prof: 'farmer', health: 20 });
  const { e: injuredE } = addVillager(g, s, { x: 2, z: 2, seed: 33, prof: 'cleric', health: 8 });
  const { e: childE } = addVillager(g, s, { x: 2, z: -2, seed: 44, baby: true, prof: null });
  const mob = makeHostile(g, { x: 5, z: 0 });
  assert.ok(R.witnessWeight(childE, mob, g.ticks) > R.witnessWeight(adultE, mob, g.ticks), 'child weighs more');
  assert.ok(R.witnessWeight(injuredE, mob, g.ticks) > R.witnessWeight(adultE, mob, g.ticks), 'injured weighs more');

  const res = R.onMonsterKill(g, mob);
  assert.ok(res && res.witnesses >= 3, 'all awake visible villagers witness');
  assert.ok(g.player.pot.pts > 0 && g.player.pot.by.rescue > 0, 'player power increases from saving villagers');
  assert.ok(g.player.fx.level('grateful') >= 1, 'Grateful trading blessing applied');
  assert.ok(EFFECTS.grateful && effectRows(g.player.fx).some(r => r.key === 'grateful' && r.name === 'Grateful'), 'Grateful appears in UI effect rows');
  assert.ok(res.gift && g.inv.get(res.gift.id) >= res.gift.n, 'saved villager pressed a gift into player hands');
  assert.ok(S.standing(g, 's:v1').respect > S.ST.stranger.r, 'settlement respect rose');
});

test('A.2, A.3, A.9: standing stages, bow/nod pose, gaze without wary step-back, doors, reserved seat, family memory', () => {
  resetAll();
  const g = makeGame();
  const s = makeVillage('v2', [0, 11, 0]);
  const { v, e } = addVillager(g, s, { x: 2, z: 0, seed: 77, prof: 'weaponsmith' });
  const { v: kin } = addVillager(g, s, { x: 35, z: 0, seed: 77 + 1, prof: 'farmer' }); // same family (seed >> 4), out of witness range
  assert.equal(R.familyName(v), R.familyName(kin), 'shared house family');

  // Stranger
  assert.equal(R.respectStage(g, 'v2').name, 'stranger');
  assert.equal(R.respectPose(g, e, 3, false), 0);
  assert.equal(e.bow, 0);

  // Save villager directly -> personal memory + family memory
  R.onMonsterKill(g, makeHostile(g, { x: 4, z: 0, elite: true }));
  assert.ok(v.savedBy?.p?.count >= 1, 'villager remembers being saved');
  assert.ok(R.memoryLine(g, v).includes(R.familyName(v)), 'saved villager speaks of family memory');
  assert.ok(R.memoryLine(g, kin).includes(R.folkName(v)), 'kin speaks of the saved family member by name');

  // Climb through stages to Protector, Champion, Leader
  const B0 = S.bucket(g, 'p');
  B0.recs['s:v2'] = { r: 0.45, t: 0.40, f: 0, k: 0.30, at: 1000 };
  assert.equal(R.respectStage(g, 'v2').name, 'protector');
  assert.equal(R.respectPose(g, e, 3, false), 2);
  assert.ok(e.bow >= 0.4, 'Protector bows');

  // Gaze: no wary step-back for respected player
  const ge = { pos: { x: 0, y: 11, z: 0 }, yaw: 0 };
  let backed = 0;
  for (let t = 0; t < 80; t++) {
    const r = gazeTick(ge, { now: t, p: { x: 0.3, y: 11, z: -2 }, pv: 0.1, others: 0, respect: 2, rnd: () => 0.1 });
    if (r.back) backed++;
  }
  assert.equal(backed, 0, 'respected player never triggers wary step-back');

  // Doors open automatically for Protector+ when villager is nearby
  g.world.set(1, 11, 0, B.oak_door_b);
  g.player.pos.x = 0.2; g.player.pos.z = 0;
  R.tickRespectDoors(g);
  assert.equal(g.world.get(1, 11, 0), B.oak_door_ob, 'village door opens for Protector');

  // Champion: reserved seat at table/hearth
  B0.recs['s:v2'] = { r: 0.65, t: 0.55, f: 0, k: 0.45, at: 1000 };
  assert.equal(R.respectStage(g, 'v2').name, 'champion');
  assert.equal(R.isReservedSeat(g, s, s.seats[0]), true, 'nearest hearth seat reserved for Champion');
  assert.equal(R.isReservedSeat(g, s, s.seats[1]), false, 'other seats remain free');

  // Leader stage promotion boosts leadership power & joins realm
  B0.recs['s:v2'] = { r: 0.82, t: 0.68, f: 0, k: 0.60, at: 1000 };
  const ptsBefore = g.player.pot.pts;
  const promo = R.checkStagePromotion(g, s, g.player);
  assert.equal(promo, 4);
  assert.equal(R.respectStage(g, 'v2').name, 'leader');
  assert.ok(g.player.pot.pts > ptsBefore && g.player.pot.by.leadership > 0, 'leadership promotion raises power');
  assert.equal(s.vx.realm.p, true, 'village joins leader realm');
  R.respectPose(g, e, 3, false);
  assert.ok(e.bow >= 0.6, 'Leader receives deep bow');
});

test('A.4, A.6, A.7, A.8: rumour travels, village build projects, sigil banners, warning bell & runner', () => {
  resetAll();
  const g = makeGame();
  const s1 = makeVillage('v1', [0, 11, 0]);
  const s2 = makeVillage('v2', [120, 11, 0]);
  addVillager(g, s1, { x: 2, z: 0, seed: 55 });
  g.villagers.state.caravans.push({ id: 'c1', from: 'v1', to: 'v2' });

  // A.4: rescue spreads rumour to connected caravan village & queues RS.rumours
  R.onMonsterKill(g, makeHostile(g, { x: 4, z: 0 }));
  const rec2 = S.bucket(g, 'p').recs['s:v2'];
  assert.ok(rec2 && rec2.k > 0, 'caravan carried word of rescue to next village');
  assert.ok(S.RS.rumours.some(m => m.to === 's:v2'), 'road rumour queued for neighbouring village');

  // Set Protector standing
  S.bucket(g, 'p').recs['s:v1'] = { r: 0.45, t: 0.40, f: 0, k: 0.30, at: 1000 };

  // A.6: voice in the village — wall, watchpost, farm
  const wRes = R.requestVillageProject(g, s1, 'wall', [1, 0]);
  assert.equal(wRes.ok, true); assert.ok(wRes.job.steps.length > 10, 'palisade planned with real blocks');
  const wpRes = R.requestVillageProject(g, s1, 'watchpost', [0, 1]);
  assert.equal(wpRes.ok, true); assert.ok(wpRes.job.steps.length > 15, 'watchpost planned');
  const fmRes = R.requestVillageProject(g, s1, 'farm', [-1, 0]);
  assert.equal(fmRes.ok, true); assert.ok(fmRes.job.steps.length > 20, 'farm plot planned');
  assert.equal(s1.vx.jobs.length, 3);

  // A.7: sigil banners appear by the bell (1 at Protector, 2 at Leader)
  R.tickHonourMarks(g);
  assert.equal((R.RESP.banners.v1 || []).length, 1, '1 sigil banner raised at Protector');
  const bPos = R.RESP.banners.v1[0];
  assert.equal(DECOR.get(dkey(0, bPos[0], bPos[1], bPos[2]))?.kind, 'banner');
  S.bucket(g, 'p').recs['s:v1'] = { r: 0.82, t: 0.68, f: 0, k: 0.60, at: 1000 };
  R.tickHonourMarks(g);
  assert.equal((R.RESP.banners.v1 || []).length, 2, '2 sigil banners raised at Leader');

  // A.8: village rings bell and dispatches a runner when monsters approach while leader is away
  g.player.pos.x = 30; g.player.pos.z = 0;
  const threat = { id: 888, type: 'reaver', pos: { x: 10, y: 11, z: 0 }, dead: 0, def: { hostile: true }, fx: new Effects({}) };
  g.entities.list.push(threat);
  const warn = R.tickVillageWarning(g);
  assert.ok(warn && warn.sid === 'v1', 'bell warning triggered');
  assert.ok(threat.fx.level('glow') > 0, 'approaching threat highlighted with glow');
  assert.ok(g.entities.list.some(e => e.respectRunner), 'villager runner dispatched toward leader');
});

test('A.10: standing can be lost with a warning first (harm & raid abandonment)', () => {
  resetAll();
  const g = makeGame();
  const s = makeVillage('v3', [0, 11, 0]);
  const { e } = addVillager(g, s, { x: 2, z: 0, seed: 88 });
  S.bucket(g, 'p').recs['s:v3'] = { r: 0.55, t: 0.50, f: 0, k: 0.45, at: 1000 };
  g.player.fx.add('grateful', 2, 6000);
  R.tickHonourMarks(g);
  assert.equal(R.RESP.banners.v3.length, 1);

  // First hit -> solemn warning, Grateful not stripped yet
  assert.equal(R.onVillagerHurt(g, e, false), 'warn');
  assert.equal(g.player.fx.level('grateful'), 2, 'first strike warns before stripping blessing');

  // Second hit -> full drop & Grateful stripped
  const before = S.standing(g, 's:v3').trust;
  assert.equal(R.onVillagerHurt(g, e, false), 'drop');
  assert.equal(g.player.fx.level('grateful'), 0, 'second strike strips Grateful blessing');
  assert.ok(S.standing(g, 's:v3').trust < before, 'standing dropped on repeated harm');

  // Raid abandonment: warns first, strips banners on second abandonment
  S.bucket(g, 'p').recs['s:v3'] = { r: 0.55, t: 0.50, f: 0, k: 0.45, at: 1000 };
  R.tickHonourMarks(g);
  assert.equal(R.onRaidEnded(g, 'stopped', { sid: 'v3' }), 'warn');
  assert.equal(R.onRaidEnded(g, 'lost', { sid: 'v3' }), 'drop');
  assert.equal(R.RESP.banners.v3, undefined, 'repeated raid abandonment removes sigil banners');
});

test('B.1, B.3, B.4, B.5, B.6: better prices, higher returns, hidden stock, deed trades, saved personal offer', () => {
  resetAll();
  const g = makeGame();
  const s = makeVillage('v4', [0, 11, 0]);
  const { v: weaver } = addVillager(g, s, { x: 2, z: 0, seed: 101, prof: 'shepherd' });
  const { v: smith } = addVillager(g, s, { x: 3, z: 0, seed: 102, prof: 'weaponsmith' });

  // Classic baseline unchanged at stage 0, grateful 0
  const sellOffer = { give: { id: B.lumen_shard, n: 20 }, take: { id: B.iron_sword, n: 1 }, demand: 0, mult: 0.2 };
  const buyOffer = { give: { id: B.wheat, n: 20 }, take: { id: B.lumen_shard, n: 1 }, demand: 0, mult: 0.05, buy: true };
  assert.equal(price(sellOffer, 0, 0), 20);
  assert.equal(takeAmount(buyOffer, 0, 0), 1);

  // Prices drop across stages and Grateful levels; sell returns rise
  const p1 = price(sellOffer, 0, 0, { stage: 1, grateful: 0 });
  const p4 = price(sellOffer, 0, 0, { stage: 4, grateful: 0 });
  const p4g = price(sellOffer, 0, 0, { stage: 4, grateful: 3 });
  assert.ok(p4g < p4 && p4 < p1 && p1 < 20, `prices drop strictly: ${p4g} < ${p4} < ${p1} < 20`);
  assert.equal(takeAmount(buyOffer, 3, 0), 2, 'Champion receives more emeralds for goods');
  assert.equal(takeAmount(buyOffer, 4, 3), 3, 'Leader + Grateful III receives +2 emeralds');

  // Kill a spider in front of weaver -> personal offer + spider deed trade
  R.onMonsterKill(g, makeHostile(g, { type: 'crawler', x: 4, z: 0, undead: false }));
  const weaverExtras = R.extraOffersFor(g, s, weaver);
  assert.ok(weaverExtras.some(o => o.specialTag === 'saved'), 'saved villager keeps personal offer');
  assert.ok(weaverExtras.some(o => o.specialTag === 'deed'), 'killing spider unlocks weaver silk/banner deed trade');

  // Kill a raider in front of smith -> raider arms deed trade
  R.onMonsterKill(g, makeHostile(g, { type: 'reaver', x: 4, z: 0, undead: false, raider: true }));
  const smithExtras = R.extraOffersFor(g, s, smith);
  assert.ok(smithExtras.some(o => o.specialTag === 'deed'), 'driving off raiders unlocks smith arms trade');

  // Hidden stock: 1 at Champion, 2 at Leader
  S.bucket(g, 'p').recs['s:v4'] = { r: 0.65, t: 0.55, f: 0, k: 0.45, at: 1000 };
  assert.equal(R.extraOffersFor(g, s, smith).filter(o => o.specialTag === 'leader').length, 1, 'Champion sees 1 hidden stock offer');
  S.bucket(g, 'p').recs['s:v4'] = { r: 0.85, t: 0.70, f: 0, k: 0.65, at: 1000 };
  assert.equal(R.extraOffersFor(g, s, smith).filter(o => o.specialTag === 'leader').length, 2, 'Leader sees 2 hidden stock offers');
});

test('B.7, B.8, B.9, B.10 & save/load: credit, commissions, honour caravan, Feast of Thanks, persistence', () => {
  resetAll();
  const g = makeGame();
  const s = makeVillage('v5', [0, 11, 0]);
  const { v: smith } = addVillager(g, s, { x: 2, z: 0, seed: 205, prof: 'weaponsmith' });
  addVillager(g, s, { x: 3, z: 0, seed: 206, prof: 'farmer' });
  addVillager(g, s, { x: 2, z: 2, seed: 207, prof: 'cleric' });

  // B.10: Feast of Thanks on elite rescue
  const res = R.onMonsterKill(g, makeHostile(g, { type: 'reaver_captain', x: 4, z: 0, raider: true, elite: true }));
  assert.equal(res.feast, true, 'elite rescue before 3 witnesses triggers Feast of Thanks');
  assert.ok(g.player.fx.on.grateful.t >= R.RESPECT.feastTicks, 'Feast grants longer Grateful blessing');
  assert.ok(g.player.fx.level('grateful') >= 3, 'Feast grants stronger Grateful blessing');
  assert.ok(g.player.pot.by.feast > 0, 'Feast boosts player power');

  // B.7: Credit for Champion / Leader
  S.bucket(g, 'p').recs['s:v5'] = { r: 0.82, t: 0.68, f: 0, k: 0.60, at: 1000 };
  assert.equal(R.creditLimit(g, 'v5'), R.RESPECT.creditLeader);
  assert.equal(R.canUseCredit(g, 'v5', 10), true);
  R.recordDebt(g, 'v5', 10);
  assert.equal(R.debtOf(g, 'v5'), 10);
  const trustBefore = S.standing(g, 's:v5').trust;
  const rep = R.repayDebt(g, 'v5', 10);
  assert.equal(rep.cleared, true);
  assert.equal(R.debtOf(g, 'v5'), 0);
  assert.ok(S.standing(g, 's:v5').trust >= trustBefore, 'repaying debt honours promise');

  // B.8: Commission a named masterwork item and collect after due time
  g.player.give(B.lumen_shard, 20);
  const placed = R.placeCommission(g, smith);
  assert.equal(placed.ok, true);
  assert.equal(R.collectCommission(g, smith), null, 'cannot collect before ready');
  g.ticks = placed.commission.due + 10;
  const got = R.collectCommission(g, smith);
  assert.ok(got && got.name.includes('Hearth-Blade') && got.ench, 'collected named enchanted masterwork');

  // B.9: Honour caravan seeks out Champion/Leader
  R.tickHonourCaravan(g);
  assert.ok(R.RESP.honourCaravan && R.RESP.honourCaravan.offers.length > 0, 'honour caravan spawned with rare wares');

  // Save/load round-trip
  R.recordDebt(g, 'v5', 7);
  const saved = R.respectSystem.save();
  R.resetRespect();
  assert.equal(R.debtOf(g, 'v5'), 0);
  R.respectSystem.load(saved);
  assert.equal(R.debtOf(g, 'v5'), 7, 'debt preserved across save/load');
  assert.ok(R.RESP.deeds.v5?.raider >= 1, 'village deeds preserved across save/load');
});
