// WP5: spawn tables, raids, reputation, folk schedule and levelling. Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';                          // shard ids before trades.js builds its tables
import { mulberry } from '../src/noise.js';
import { SPAWNS, pickSpawn, spawnTick, MOON_FULL, slimeChunk, dangerAt } from '../src/spawns.js';
import { waveComposition, waveCount, Raid, PAUSE, patrolRoll } from '../src/raids.js';
import { price, TIER_XP } from '../src/trades.js';
import { folkPhase, restockDue, Gossip, villagerLevel, setProfession, makeFolk, wayfarerOffers, wayfarerRoll, golemShape, repFor } from '../src/mobs/folk.js';
import { flyerOdds, FLYER_AFTER, splitCount } from '../src/mobs/hostile.js';
import '../src/mobs/raiders.js';
import { barterRoll } from '../src/mobs/realm.js';
import { MOBS } from '../src/entities.js';
import { AI } from '../src/registry.js';

// only WP5's own rows (other packages add theirs with addSpawn, flagged `added`)
const own = t => Object.fromEntries(Object.entries(t).map(([k, l]) => [k, l.filter(e => !e.added)]));
const OW = own(SPAWNS.overworld);
const night = (biome, o = {}) => ({ cat: 'monster', biome, dark: true, night: true, cave: false, moon: 0, difficulty: 'normal', solid: true, ground: 'grass', ...o });
function tally(list, ctx, n = 4000, seed = 7) {
  const r = mulberry(seed), out = {};
  for (let i = 0; i < n; i++) { const p = pickSpawn(list, ctx, r); const k = p ? p.type : null; out[k] = (out[k] || 0) + 1; }
  return out;
}

test('spawn tables: biome variants replace the common undead', () => {
  const desert = tally(OW.monster, night('desert'));
  const plains = tally(OW.monster, night('plains'));
  assert.ok(desert.dune_walker > 500, 'desert has dune walkers');
  assert.ok((desert.mirewalker || 0) < desert.dune_walker / 2);
  assert.equal(plains.dune_walker, undefined, 'never outside the desert');
  const snow = tally(OW.monster, night('snowy_tundra'));
  assert.ok(snow.frost_archer > snow.bone_archer);
  assert.equal(plains.frost_archer, undefined);
});

test('spawn tables: new roster stays rare in ordinary land', () => {
  const plains = tally(OW.monster, night('plains'), 10000);
  const base = new Set(['mirewalker', 'bone_archer', 'crawler', 'bloomer', 'voidling']);
  const extra = Object.entries(plains).filter(([k]) => !base.has(k)).reduce((a, [, v]) => a + v, 0);
  assert.equal(extra, 0, 'plains at night: only the old roster');
  const swamp = tally(OW.monster, night('swamp', { moon: 0 }), 10000);
  const crone = swamp.bog_crone || 0;
  assert.ok(crone > 0 && crone < 300, 'bog crone rare: ' + crone);
});

test('spawn tables: light, mushroom isles, peaceful', () => {
  assert.equal(pickSpawn(OW.monster, night('plains', { dark: false }), Math.random), null, 'lit spots spawn no monsters');
  for (let i = 0; i < 200; i++) assert.equal(pickSpawn(OW.monster, night('mushroom_isles'), Math.random), null);
  assert.equal(pickSpawn(OW.monster, night('plains', { difficulty: 'peaceful' }), Math.random), null);
  // raider camps hold reavers even in daylight
  const camp = tally(OW.monster, night('plains', { dark: false, structure: 'raider_camp' }), 200);
  assert.equal(camp.reaver, 200);
  // animals on grass by day, never on sand
  const day = { cat: 'creature', biome: 'plains', dark: false, night: false, ground: 'grass', solid: true };
  assert.ok(['woolback', 'snoutling', 'cluckling'].includes(pickSpawn(OW.creature, day, Math.random).type));
  assert.equal(pickSpawn(OW.creature, { ...day, ground: 'sand' }, Math.random), null);
});

test('spawn tables: gel cubes follow the moon in the swamp and slime chunks below', () => {
  const full = tally(OW.monster, night('swamp', { moon: 0 }), 6000).gel_cube_l || 0;
  const half = tally(OW.monster, night('swamp', { moon: 2 }), 6000).gel_cube_l || 0;
  const none = tally(OW.monster, night('swamp', { moon: 4 }), 6000).gel_cube_l || 0;
  assert.equal(MOON_FULL[4], 0);
  assert.ok(full > half && half > none, `${full} > ${half} > ${none}`);
  assert.equal(none, 0);
  const deepYes = tally(OW.monster, night('plains', { cave: true, deep: true, slimeChunk: true, night: false }), 3000).gel_cube_l || 0;
  const deepNo = tally(OW.monster, night('plains', { cave: true, deep: true, slimeChunk: false, night: false }), 3000).gel_cube_l || 0;
  assert.ok(deepYes > 100 && deepNo === 0);
  let n = 0; for (let x = 0; x < 160 * 16; x += 16) for (let z = 0; z < 160 * 16; z += 16) n += slimeChunk(x, z, 5) ? 1 : 0;
  assert.ok(Math.abs(n / 25600 - 0.1) < 0.02, 'about one chunk in ten: ' + n / 25600);
});

test('spawn tables: ember realm and structures', () => {
  const E = own(SPAWNS.ember);
  // lava rows are per Ember biome now (terrain/biomes.js EMBER_SPAWN_ROWS, added rows): striders walk the lava of the ash vale
  assert.equal(pickSpawn(SPAWNS.ember.lava, { cat: 'lava', dark: true, biome: 'ash_vale' }, Math.random).type, 'ash_strider');
  const bastion = tally(E.monster, { cat: 'monster', dark: true, solid: true, structure: 'bastion' }, 3000);
  const open = tally(E.monster, { cat: 'monster', dark: true, solid: true }, 3000);
  assert.ok(bastion.ember_haggler > 4 * (open.ember_haggler || 1));
  const cit = tally(OW.water, { cat: 'water', biome: 'ocean', dark: false, structure: 'citadel' }, 500);
  assert.equal(cit.tide_sentinel, 500);
  const sea = tally(OW.water, { cat: 'water', biome: 'ocean', dark: true }, 500);
  assert.equal(sea.tidewalker, 500);
  assert.equal(pickSpawn(OW.water, { cat: 'water', biome: 'plains', dark: true }, Math.random), null);
});

test('spawnTick: spawns on a fake world, near the player height, unbounded y', () => {
  const w = FakeWorld.flat(B.grass, 900); w.dim = 0;                  // far above any old ceiling
  const list = [];
  const E = { list, spawn(type, x, y, z) { const e = { type, def: MOBS[type], pos: { x, y, z } }; list.push(e); return e; } };
  E.game = { world: w, player: { pos: { x: 0, y: 901, z: 0 } }, daylight: 0, ticks: 0, seed: 3, worldSpawn: [5000, 901, 0], gen: { column: () => ({ biome: 'desert' }), structureAt: () => null } };   // far from spawn: full danger
  const r = mulberry(11), seen = [];
  // monsters come in classic packs of four now and the cap fills fast: let them die off now and then, keep what came
  for (let t = 0; t < 2000; t++) { spawnTick(E, { rand: r }); if (t % 200 === 199) { seen.push(...list); list.length = 0; } }
  seen.push(...list);
  assert.ok(seen.length > 0, 'something spawned');
  assert.ok(seen.every(e => Math.abs(e.pos.y - 901) < 41 && e.pos.y > 800));
  assert.ok(seen.every(e => MOBS[e.type]?.hostile));
  assert.ok(E._spawnsDelegated);
  assert.ok(seen.some(e => e.type === 'dune_walker'));
});

test('dangerAt: nothing hostile around spawn, harder far out and deep down', () => {
  const g = { world: { dim: 0 }, worldSpawn: [0, 130, 0], gen: { lodSample: () => ({ h: 130 }) } };
  assert.equal(dangerAt(g, 50, 130, 0), 0);
  assert.ok(dangerAt(g, 800, 130, 0) < 0.3);
  assert.equal(dangerAt(g, 3000, 130, 0), 1);
  assert.ok(dangerAt(g, 6000, 130, 0) > 1);
  assert.ok(dangerAt(g, 50, -800, 0) > 1);
  const E = { list: [], spawn(type, x, y, z) { const e = { type, def: MOBS[type], pos: { x, y, z } }; E.list.push(e); return e; } };
  E.game = { world: FakeWorld.flat(B.grass, 900), player: { pos: { x: 0, y: 901, z: 0 } }, daylight: 0, ticks: 0, seed: 3, worldSpawn: [0, 901, 0], gen: { column: () => ({ biome: 'desert' }), structureAt: () => null } };
  E.game.world.dim = 0;
  const r = mulberry(11);
  for (let t = 0; t < 2000; t++) spawnTick(E, { rand: r });
  assert.ok(E.list.every(e => !MOBS[e.type]?.hostile), 'no hostiles at spawn even at night');
});

test('raid waves by difficulty', () => {
  assert.equal(waveCount('easy'), 3); assert.equal(waveCount('normal'), 5); assert.equal(waveCount('hard'), 7);
  assert.equal(waveCount('normal', 3), 6, 'a stronger omen adds a wave');
  assert.equal(waveCount('peaceful'), 0);
  const zero = () => 0;
  assert.deepEqual(waveComposition(1, 'normal', zero), ['reaver_captain', 'reaver', 'reaver', 'reaver']);
  assert.deepEqual(waveComposition(3, 'normal', zero).sort(), ['ironhorn', 'reaver', 'reaver', 'reaver_captain'].sort());
  const w5 = waveComposition(5, 'normal', zero);
  assert.equal(w5.filter(t => t === 'hexwright').length, 1);
  assert.equal(w5.filter(t => t === 'cleaver').length, 4);
  for (let wv = 1; wv <= 7; wv++) {
    const c = waveComposition(wv, 'hard', mulberry(wv));
    assert.equal(c.filter(t => t === 'reaver_captain').length, 1, 'one captain a wave');
    assert.ok(c.length >= waveComposition(wv, 'hard', zero).length);
  }
  const easy = waveComposition(1, 'easy', () => 0.9), hard = waveComposition(1, 'hard', () => 0.9);
  assert.ok(hard.length > easy.length);
});

test('raids: only real villages; stuck waves end; golems by classic rules', async () => {
  const { villageOk } = await import('../src/raids.js');
  const { golemWanted } = await import('../src/mobs/folk.js');
  const folk = n => Array.from({ length: n }, () => ({ alive: true }));
  assert.equal(villageOk({ folk: [], beds: [[1]] }), false, 'a lone house');
  assert.equal(villageOk({ folk: folk(2), beds: [[1], [2]], scanned: true }), false, 'a hamlet of two');
  assert.equal(villageOk({ folk: folk(3), beds: [[1], [2], [3]], scanned: true }), true, 'a village');
  // a wave that can never spawn (crowded village, unloaded land) does not hang the raid
  const r = new Raid({ sid: 's', x: 0, y: 0, z: 0, diff: 'normal' });
  const api = { spawn: () => null, alive: () => false, folkLeft: () => 5, playerNear: () => true };
  let t = 0; for (; t < 20000 && r.state !== 'over'; t++) r.tick(api);
  assert.equal(r.state, 'over'); assert.ok(t < 6000, 'ends in ' + t);
  // raiders that wander off leave the raid (classic 112 blocks)
  const r2 = new Raid({ sid: 's', x: 0, y: 0, z: 0, diff: 'easy' }); let id = 0;
  const api2 = { spawn: () => ++id, alive: () => true, far: () => true, folkLeft: () => 5, playerNear: () => true };
  for (t = 0; t < 20000 && r2.state !== 'over'; t++) r2.tick(api2);
  assert.equal(r2.result, 'won');
  // every normal raid brings an evoker (hexwright, the totem) in wave 5
  assert.ok(waveComposition(5, 'normal', () => 0).includes('hexwright'));
  const base = { sinceSeen: 1e9, sinceTry: 1e9, golems: 0, gossip: false, panicking: 0 };
  assert.equal(golemWanted({ ...base, adults: 5, gossip: true }), true, 'five gossiping');
  assert.equal(golemWanted({ ...base, adults: 4, gossip: true }), false, 'four are not enough to gossip one up');
  assert.equal(golemWanted({ ...base, adults: 3, panicking: 3 }), true, 'three panicking');
  assert.equal(golemWanted({ ...base, adults: 8, gossip: true, sinceSeen: 100 }), false, 'a golem seen in the last 30 s');
  assert.equal(golemWanted({ ...base, adults: 8, gossip: true, golems: 1 }), false, 'cap: one golem a ten villagers');
  assert.equal(golemWanted({ ...base, adults: 1, panicking: 1 }, () => 0), true, 'a lone frightened villager sometimes');
  assert.equal(golemWanted({ ...base, adults: 1, panicking: 1 }, () => 0.9), false);
});

test('raid state machine: waves, pauses, victory and defeat', () => {
  const live = new Set(); let id = 0, folk = 5;
  const api = { spawn: () => { live.add(++id); return id; }, alive: i => live.has(i), folkLeft: () => folk, playerNear: () => true };
  const r = new Raid({ sid: 's', x: 0, y: 900, z: 0, diff: 'easy' });
  let spawned = 0;
  for (let t = 0; t < 20000 && r.state !== 'over'; t++) {
    r.tick(api);
    if (r.state === 'wave' && !r.pending.length) { spawned += r.ids.length; for (const i of r.ids) live.delete(i); }
  }
  assert.equal(r.result, 'won');
  assert.equal(r.wave, 3);
  assert.ok(spawned >= 4 + 5 + 4);
  const r2 = new Raid({ sid: 's', x: 0, y: 0, z: 0, diff: 'normal' });
  for (let t = 0; t < PAUSE + 5; t++) r2.tick(api);
  folk = 0; r2.tick(api);
  assert.equal(r2.result, 'lost');
  const back = Raid.load(JSON.parse(JSON.stringify(new Raid({ sid: 'q', x: 1, y: 2, z: 3, diff: 'hard' }).save())));
  assert.equal(back.waves, 7);
});

test('patrols: only after five days, on open land, about one roll in five', () => {
  assert.equal(patrolRoll(1000, 'plains', () => 0), 0);
  assert.equal(patrolRoll(200000, 'mushroom_isles', () => 0), 0);
  const r = mulberry(3); let n = 0;
  for (let i = 0; i < 10000; i++) if (patrolRoll(200000, 'plains', r)) n++;
  assert.ok(Math.abs(n / 10000 - 0.2) < 0.02);
});

test('reputation: gossip moves prices both ways and fades', () => {
  const o = { give: { id: 1, n: 10 }, demand: 0 };
  const g = new Gossip();
  assert.equal(price(o, g.rep()), 10);
  for (let i = 0; i < 20; i++) g.add('trading', 2);
  assert.equal(g.v.trading, 25, 'trading gossip caps at 25');
  assert.ok(price(o, g.rep()) < 10, 'traders you deal with ask less');
  g.add('major_positive', 20);                                             // cured one of theirs
  assert.equal(price(o, g.rep()), 7);
  const bad = new Gossip(); bad.add('major_negative', 25);
  assert.ok(price(o, bad.rep()) > 10, 'harming the folk raises prices');
  bad.decay(1); assert.equal(bad.v.major_negative, 15);
  bad.decay(5); assert.equal(bad.v.major_negative, 0);
  const s = { gossip: new Gossip({ trading: 10 }) };
  assert.equal(repFor(s, { player: { fx: { level: n => (n === 'hero' ? 1 : 0) } } }), 20, 'hero of the settlement');
});

test('folk schedule by time of day and restock twice a day', () => {
  assert.equal(folkPhase(0), 'wake'); assert.equal(folkPhase(1999), 'wake');
  assert.equal(folkPhase(2000), 'work'); assert.equal(folkPhase(8999), 'work');
  assert.equal(folkPhase(9000), 'gather'); assert.equal(folkPhase(11500), 'wander');
  assert.equal(folkPhase(12000), 'sleep'); assert.equal(folkPhase(23999), 'sleep'); assert.equal(folkPhase(24000 + 3000), 'work');
  const v = {};
  assert.equal(restockDue(v, 2000, 0), false);
  assert.equal(restockDue(v, 3000, 0), true); assert.equal(restockDue(v, 3100, 0), false);
  assert.equal(restockDue(v, 7000, 0), true); assert.equal(restockDue(v, 8000, 0), false);
  assert.equal(restockDue(v, 13000, 0), false, 'not at night');
  assert.equal(restockDue(v, 3000, 1), true, 'a new day');
});

test('folk level up through trades.js tiers', () => {
  const v = makeFolk(1234);
  setProfession(v, 'smith');
  const n0 = v.offers.length;
  assert.ok(n0 >= 1 && v.offers.every(o => o.tier === 0));
  v.xp = TIER_XP[1] - 1; assert.equal(villagerLevel(v), false);
  v.xp = TIER_XP[2]; assert.equal(villagerLevel(v), true);
  assert.equal(v.tier, 2);
  assert.ok(v.offers.length > n0 && v.offers.some(o => o.tier === 2));
  v.xp = 9999; villagerLevel(v); assert.equal(v.tier, 4);
  const ench = v.offers.filter(o => o.take.ench);
  assert.ok(ench.every(o => Object.keys(o.take.ench).length >= 1));
  assert.equal(villagerLevel({ wayfarer: true, xp: 999, tier: 0 }), false);
});

test('wayfarer goods, visit odds and the bellward shape', () => {
  const a = wayfarerOffers(42), b = wayfarerOffers(42);
  assert.deepEqual(a, b); assert.equal(a.length, 6);
  assert.ok(a.every(o => o.give.id === B.lumen_shard && o.take.id !== undefined));
  const r = mulberry(9); let hits = 0; for (let i = 0; i < 20000; i++) if (wayfarerRoll(0, r)) hits++;
  assert.ok(Math.abs(hits / 20000 - 0.025) < 0.006);
  const w = new FakeWorld(); const I = B.iron_block;
  w.setMany([[0, 1000, 0, I], [0, 1001, 0, I], [-1, 1001, 0, I], [1, 1001, 0, I], [0, 1002, 0, B.pumpkin]]);
  assert.equal(golemShape((x, y, z) => w.get(x, y, z), 0, 1002, 0).length, 5);
  w.set(1, 1001, 0, 0);
  assert.equal(golemShape((x, y, z) => w.get(x, y, z), 0, 1002, 0), null);
});

test('roster: every mob has a model, an AI and sane stats; small helpers', () => {
  const builtin = ['passive', 'melee', 'archer', 'bloomer', 'hopper', 'flyer', 'voidling', 'boss', 'triad'];
  for (const [k, d] of Object.entries(MOBS)) {
    assert.ok(builtin.includes(d.ai) || AI[d.ai], k + ' ai ' + d.ai);
    assert.ok(d.health > 0 && d.w > 0 && d.h > 0, k);
    assert.ok(!(d.mini && d.boss), 'mini-bosses never trigger the boss ending');
  }
  for (const k of ['hearthfolk', 'hollowed_folk', 'bellward', 'wayfarer', 'reaver', 'reaver_captain', 'cleaver', 'hexwright', 'ironhorn', 'gel_cube_l', 'hushwing', 'listener', 'elder_sentinel', 'pale_shell'])
    assert.ok(MOBS[k], k);
  assert.equal(flyerOdds(FLYER_AFTER - 1, () => 0), false);
  assert.equal(flyerOdds(FLYER_AFTER * 3, () => 0), true);
  const r = mulberry(5); for (let i = 0; i < 100; i++) { const n = splitCount(r); assert.ok(n >= 2 && n <= 4); }
  const b = {}; const rr = mulberry(8); for (let i = 0; i < 10000; i++) { const x = barterRoll(rr); b[x.id] = (b[x.id] || 0) + 1; }
  assert.ok(b[B.obsidian] / 10000 > 0.08 && b[B.obsidian] / 10000 < 0.13);
});

test('live systems on a fake game: folk appear at the bell, trade, a raid comes and is beaten', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { Entities } = await import('../src/entities.js');
  const { SYSTEMS } = await import('../src/registry.js');
  const { Effects } = await import('../src/effects.js');
  const Y = 1000;                                                       // far above the old fixed ceiling
  const w = FakeWorld.flat(B.grass, Y); w.dim = 0;
  w.setMany([[0, Y + 1, 0, B.hearth_bell], [6, Y + 1, 6, B.bed], [-6, Y + 1, 6, B.bed], [6, Y + 1, -6, B.bed], [8, Y + 1, 0, B.anvil], [-8, Y + 1, 0, B.composter]]);
  const h = {}; const events = { on: (e, f) => (h[e] ||= []).push(f), emit: (e, ...a) => (h[e] || []).forEach(f => f(...a)) };
  const player = { pos: new THREE.Vector3(3, Y + 1, 3), vel: new THREE.Vector3(), mode: 'survival', dead: false, sneak: false, hurts: 0,
    hurt() { this.hurts++; return true; }, held: () => null, addXp() {}, consumeHeld() {} };
  player.fx = new Effects(player);
  const g = { scene: { add() {} }, world: w, player, events, ticks: 0, time: 3000, daylight: 1, seed: 1, rules: { difficulty: 'normal' },
    audio: { play() {}, mob() {} }, particles: { burst() {}, spark() {} }, ui: { tradeScreen(v) { g.traded = v; } },
    gen: { column: () => ({ biome: 'plains' }), structureAt: (d, x, z) => (d === 0 && Math.hypot(x, z) < 30 ? { type: 'settlement', x: 0, y: Y, z: 0, r: 20, id: 5 } : null) } };
  g.entities = new Entities(g);
  g.entities.spawning = () => {};                                       // the old spawner paints canvas textures (browser only)
  g.entities.dropItem = () => {};
  const mine = SYSTEMS.filter(s => ['spawns', 'wp5_hostile', 'raids', 'wp5_raiders', 'folk', 'wp5_realm'].includes(s.name));
  assert.equal(mine.length, 6);
  const step = (n) => { for (let i = 0; i < n; i++) { g.ticks++; g.time = (g.time + 1) % 24000; g.entities.tick(); for (const s of mine) s.tick?.(g); } };
  step(400);
  const folk = g.entities.list.filter(e => e.type === 'hearthfolk');
  assert.ok(folk.length >= 3, 'one folk per bed: ' + folk.length);
  assert.ok(folk.every(e => Math.abs(e.pos.y - (Y + 1)) < 3), 'standing on the plaza');
  const smith = folk.find(e => e.folk.prof === 'smith');
  assert.ok(smith, 'the anvil makes a smith');
  assert.ok(folk.some(e => e.folk.prof === 'farmer'), 'the composter makes a farmer');
  smith.def.onInteract({ game: g, ent: smith, stack: null });
  assert.equal(g.traded, smith.folk);
  smith.folk.xp = TIER_XP[1]; g.entities.villagerLevel(smith.folk);
  assert.equal(smith.folk.tier, 1);
  assert.ok(smith.folk.rep > 0, 'trading is remembered');
  // the omen meets the settlement
  player.fx.add('omen', 1, 100000);
  step(40);
  assert.equal(player.fx.level('omen'), 0, 'the omen is spent');
  assert.ok(g.raids.list.length === 1);
  let raiders = 0;
  for (let k = 0; k < 400 && g.raids.list.length; k++) {
    step(20);
    for (const e of g.entities.list) if (e.raid && !e.dead) { raiders++; g.entities.damage(e, 999, null); }
  }
  assert.ok(raiders >= 15, 'five waves of raiders: ' + raiders);
  assert.equal(g.raids.list.length, 0);
  assert.ok(player.fx.level('hero') > 0, 'the settlement remembers its hero');
  const saved = JSON.parse(JSON.stringify(SYSTEMS.find(s => s.name === 'folk').save()));
  assert.ok(Object.values(saved.settlements)[0].folk.length >= 3);
});
