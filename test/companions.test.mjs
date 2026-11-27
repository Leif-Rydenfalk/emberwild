// Pets, bred animals, horses and followers: classic numbers first (taming, horse stats and inheritance), then our
// extensions (genomes, quirks, bond caps, the home field, followers and squads against a raid wave, persistence).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { ITEMS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as BAL from '../src/balance.js';
import * as A from '../src/animals.js';
import * as G from '../src/pets/genome.js';
import * as BD from '../src/pets/bond.js';
import * as P from '../src/pets/index.js';
import * as S from '../src/army/squad.js';
import * as FO from '../src/army/followers.js';
import { waveComposition } from '../src/raids.js';
import { AuraField } from '../src/magic/field.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/companions.js';

function rng(seed = 1) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };
function vec(x, y, z) { return { x, y, z, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; }, copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; } }; }
let nextId = 1;
function mkGame(world = FakeWorld.flat(B.grass, 0)) {
  const g = fakeGame(world, {});
  g.ticks = 0; g.drops = []; g.handlers = {};
  g.events = { on(n, f) { (g.handlers[n] ||= []).push(f); }, emit(n, ...a) { for (const f of g.handlers[n] || []) f(...a); } };
  g.entities = {
    list: [], drops: [],
    dropItem(id, n, x, y, z, extra) { g.drops.push({ id, n, x, y, z, extra }); },
    spawn(type, x, y, z) { const def = MOBS[type] || { health: 8, ai: 'passive' }; const e = { id: nextId++, type, def, pos: vec(x, y, z), prev: vec(x, y, z), vel: vec(0, 0, 0), w: def.w || 0.9, h: def.h || 1.3, health: def.health || 8, ai: { t: 0, cd: 0 }, onGround: true, dim: world.dim }; g.entities.list.push(e); return e; },
    remove(e) { const i = g.entities.list.indexOf(e); if (i >= 0) g.entities.list.splice(i, 1); },
    damage(e, amt) { e.health -= amt; if (e.health <= 0) { e.dead = 1; g.events.emit('kill', e); } return true; },
    inWater: () => false,
  };
  g.player = { pos: vec(0, 1, 0), yaw: 0, mode: 'survival', onGround: true, inv: [], sel: 0, armor: [], held() { return this.inv[this.sel]; }, consumeHeld() { const s = this.inv[this.sel]; if (s && !--s.n) this.inv[this.sel] = null; }, give() {}, count(id) { return this.inv.filter(s => s?.id === id).reduce((a, s) => a + s.n, 0); }, take(id, n) { for (const s of this.inv) if (s?.id === id) { const k = Math.min(n, s.n); s.n -= k; n -= k; } }, hurt() {} };
  return g;
}

test('classic taming numbers: wolf bones 1 in 3 and 20 health tamed, cats on fish 1 in 3; tables in balance.js', () => {
  assert.equal(BAL.TAMING.greymaw.chance, 1 / 3); assert.equal(BAL.TAMING.hearthcat.chance, 1 / 3);
  assert.equal(BAL.TAMING.greymaw.tameHealth, 20); assert.equal(BAL.TAMING.greymaw.wildHealth, 8);
  assert.deepEqual(BAL.TAMING.follow, { start: 10, stop: 2, teleport: 12 });
  const g = mkGame(), R = rng(3);
  let wolves = 0, cats = 0; const N = 6000, hp = [];
  for (let i = 0; i < N; i++) {
    const w = g.entities.spawn('greymaw', 0, 1, 0); if (A.feed(g, w, B.bone, R) === 'tame') { wolves++; assert.ok(w.maxHealth >= 18 && w.maxHealth <= 22 && w.health === w.maxHealth, 'classic 20, its own build 0.9-1.1x'); hp.push(w.maxHealth); assert.ok(w.sit && w.pet, 'sits, and is an individual'); }
    const c = g.entities.spawn('hearthcat', 0, 1, 0); if (A.feed(g, c, B.silverfin, R) === 'tame') cats++;
  }
  assert.ok(Math.abs(hp.reduce((a, b) => a + b, 0) / hp.length - 20) < 0.3, 'tamed wolves average the classic 20');
  assert.ok(Math.abs(wolves / N - 1 / 3) < 0.02, 'wolf ' + wolves / N); assert.ok(Math.abs(cats / N - 1 / 3) < 0.02, 'cat ' + cats / N);
  // collar dye on a tamed wolf only; meat heals it by the food's value; meat sends it into love
  const w = g.entities.list.find(e => e.type === 'greymaw' && e.tamed);
  assert.ok(A.dye(w, 'blue') && w.collar === 'blue'); assert.equal(A.dye(g.entities.spawn('greymaw', 0, 1, 0), 'blue'), false);
  w.health = 10; assert.equal(A.feed(g, w, B.raw_beef, R), 'heal'); assert.equal(w.health, 10 + ITEMS[B.raw_beef].food);
});

test('classic horses: health 15-30, speed 0.1125-0.3375, jump 0.4-1.0; donkeys and mules fixed; feeding raises temper, riding tames', () => {
  const R = rng(5); let lo = { h: 99, s: 9, j: 9 }, hi = { h: 0, s: 0, j: 0 };
  for (let i = 0; i < 20000; i++) { const s = G.rollHorseStats('dunrunner', R); lo = { h: Math.min(lo.h, s.health), s: Math.min(lo.s, s.speed), j: Math.min(lo.j, s.jump) }; hi = { h: Math.max(hi.h, s.health), s: Math.max(hi.s, s.speed), j: Math.max(hi.j, s.jump) }; }
  assert.equal(lo.h, 15); assert.equal(hi.h, 30); assert.ok(lo.s >= 0.1125 && hi.s <= 0.3375 && hi.s > 0.3 && lo.s < 0.14); assert.ok(lo.j >= 0.4 && hi.j <= 1 && hi.j > 0.9);
  assert.equal(BAL.horseHealth(() => 0), 15); assert.equal(BAL.horseHealth(() => 0.9999), 30);
  assert.equal(BAL.horseSpeed(() => 0), 0.1125); assert.ok(Math.abs(BAL.horseSpeed(() => 1) - 0.3375) < 1e-12); assert.ok(Math.abs(BAL.horseJump(() => 1) - 1) < 1e-12);
  const d = G.rollHorseStats('longear', R); assert.equal(d.speed, 0.175); assert.equal(d.jump, 0.5);
  // feeding: classic heal/temper values; never tames
  const g = mkGame(), h = g.entities.spawn('dunrunner', 0, 1, 0);
  assert.equal(A.feed(g, h, B.golden_apple, R), 'temper'); assert.equal(h.temper, 10);
  h.health = 5; A.feed(g, h, B.wheat, R); assert.equal(h.health, 7); assert.equal(h.temper, 13); assert.ok(!h.tamed);
  // riding: 1 in 50 ticks it decides; with no temper it always throws you (+5)
  const h2 = g.entities.spawn('dunrunner', 0, 1, 0); let bucks = 0, checks = 0;
  for (let i = 0; i < 50000; i++) { h2.temper = 0; h2.tamed = false; const r = A.rideTameStep(g, h2, R); if (r) checks++; if (r === 'buck') bucks++; }
  assert.ok(Math.abs(checks / 50000 - 1 / 50) < 0.003, 'decides 1 in 50: ' + checks / 50000); assert.equal(bucks, checks);
  const h3 = g.entities.spawn('dunrunner', 0, 1, 0); h3.temper = 60; let tames = 0, n = 0;
  for (let i = 0; i < 200000; i++) { h3.tamed = false; h3.temper = 60; const r = A.rideTameStep(g, h3, R); if (r) { n++; if (r === 'tame') tames++; } }
  assert.ok(Math.abs(tames / n - 0.6) < 0.03, 'rand(100) < temper: ' + tames / n);
});

test('classic horse inheritance: each foal stat is (mother + father + one fresh roll) / 3; horse + donkey = mule; mules never breed', () => {
  const vals = [0.1, 0.7, 0.3, 0.9, 0.5, 0.2, 0.8, 0.4];
  const a = { health: 30, speed: 0.33, jump: 0.95 }, b = { health: 16, speed: 0.12, jump: 0.45 };
  const fresh = G.rollHorseStats('dunrunner', seq(vals)), kid = G.inheritHorseStats(a, b, 'dunrunner', seq(vals));
  for (const k of ['health', 'speed', 'jump']) assert.ok(Math.abs(kid[k] - (a[k] + b[k] + fresh[k]) / 3) < 1e-12, k);
  assert.equal(BAL.inheritHorseStat(30, 15, 21), 22);
  // selective breeding of the fastest: the line climbs but stays inside the classic range
  const R = rng(11); let herd = Array.from({ length: 12 }, () => G.rollHorseStats('dunrunner', R));
  const mean = h => h.reduce((s, x) => s + x.speed, 0) / h.length, m0 = mean(herd);
  for (let gen = 0; gen < 8; gen++) { herd.sort((x, y) => y.speed - x.speed); const best = herd.slice(0, 4); herd = Array.from({ length: 12 }, (_, i) => G.inheritHorseStats(best[i % 4], best[(i + 1) % 4], 'dunrunner', R)); }
  assert.ok(mean(herd) > m0 + 0.02 && mean(herd) <= 0.3375, `speed ${m0} -> ${mean(herd)}`);
  // breeding live: love both, they meet, a mule appears; mules take no breeding food
  const g = mkGame(), H = g.entities.spawn('dunrunner', 0, 1, 0), D = g.entities.spawn('longear', 1, 1, 0);
  for (const e of [H, D]) { A.tame(g, e); P.ensureHorse(e); }
  assert.equal(A.feed(g, H, B.golden_carrot), 'love'); assert.equal(A.feed(g, D, B.golden_carrot), 'love');
  const foal = A.breed(g, H, D, R); assert.equal(foal.type, 'muleling'); assert.ok(foal.hs && foal.pet && foal.age < 0 && foal.tamed);
  assert.ok(foal.hs.speed > Math.min(H.hs.speed, 0.175) - 0.12 && foal.hs.speed < Math.max(H.hs.speed, 0.175) + 0.12 && foal.hs.health >= 15 && foal.hs.health <= 30, 'stats inherited');
  A.growUp(foal); foal.love = 600; const m2 = g.entities.spawn('muleling', 0, 1, 0); A.tame(g, m2); m2.love = 600;
  assert.equal(A.canMate(foal, m2), false, 'mules are sterile'); assert.equal(A.feed(g, foal, B.golden_carrot), null);
});

test('lineage and quirks: genes average with a fresh roll and drift a little, quirks pass about half the time, generations count', () => {
  const R = rng(21), a = { type: 'greymaw', genes: { strength: 1, speed: 1, vitality: 1, loyalty: 1, temperament: 1 }, quirks: ['limp', 'lucky'], gen: 2, uid: 7 };
  const b = { type: 'greymaw', genes: { strength: 1, speed: 1, vitality: 1, loyalty: 1, temperament: 1 }, quirks: [], gen: 4, uid: 9 };
  let limp = 0, gained = 0; const N = 4000;
  for (let i = 0; i < N; i++) {
    const c = G.inheritGenome(a, b, 'greymaw', R);
    for (const k of G.GENES) { assert.ok(c.genes[k] >= 2 / 3 - 0.05 && c.genes[k] <= 1, k + ' ' + c.genes[k]); }
    assert.equal(c.gen, 5); assert.deepEqual(c.parents, [7, 9]); assert.ok(c.quirks.length <= G.PET.QUIRK_MAX);
    if (c.quirks.includes('limp')) limp++; if (c.quirks.some(q => q !== 'limp' && q !== 'lucky')) gained++;
  }
  assert.ok(Math.abs(limp / N - 0.5 * (1 - G.PET.QUIRK_LOSE * 0.75)) < 0.04, 'limp passes ~half: ' + limp / N);
  assert.ok(Math.abs(gained / N - G.PET.QUIRK_GAIN * 0.85) < 0.03, 'a fresh quirk now and then: ' + gained / N);
  // a quirk does what it says, bounded
  const limpy = BD.statMods({ genome: { genes: {}, quirks: ['limp'] }, bond: 0 }), plain = BD.statMods({ genome: { genes: {}, quirks: [] }, bond: 0 });
  assert.ok(limpy.speed < plain.speed); assert.ok(BD.statMods({ genome: { genes: {}, quirks: ['skittish'] } }).skittish);
  // lifespans: long, longer with vitality and the long-lived quirk
  const base = G.lifespanTicks({ type: 'greymaw', genes: { vitality: 0.5 }, quirks: [] });
  assert.equal(base, 140 * 24000); assert.ok(G.lifespanTicks({ type: 'greymaw', genes: { vitality: 0.5 }, quirks: ['long_lived'] }) > base);
  // bred farm animals carry a genome and a small yield bonus (<= 10%), and persist
  const g = mkGame(), s1 = g.entities.spawn('woolback', 0, 1, 0), s2 = g.entities.spawn('woolback', 1, 1, 0);
  s1.love = s2.love = 600; const lamb = A.breed(g, s1, s2, R);
  assert.ok(lamb.pet.genome && lamb.pet.yield >= 0 && lamb.pet.yield <= 0.1 && lamb.persist && lamb.bred);
});

test('bond: grows with time together and deeds, a daily cap on deeds, never above 1; stats stay a modest spread', () => {
  const p = { genome: { genes: { loyalty: 1, strength: 1, vitality: 1, speed: 1, temperament: 0.5 }, quirks: ['bold', 'stout'] }, bond: 0, happy: 1 };
  BD.bondTime(p, 3600 * 20);                       // an hour together
  assert.ok(p.bond > 0.08 && p.bond < 0.2, 'an hour: ' + p.bond);
  for (let i = 0; i < 100; i++) BD.bondDeed(p, 'kill', 3);
  const after = p.bond; BD.bondDeed(p, 'kill', 3); assert.equal(p.bond, after, 'deeds capped per day');
  assert.ok(after - 0.08 <= BD.BOND.DEED_DAY + 0.12);
  BD.bondTime(p, 1e9); assert.equal(p.bond, 1);
  const m = BD.statMods(p); assert.ok(m.dmg <= 1.25 && m.hp <= 1.25 && m.speed <= 1.14, JSON.stringify(m));
  const fresh = BD.statMods({ ...p, bond: 0 }); assert.ok(fresh.dmg <= 1.1 && fresh.hp <= 1.1 && fresh.speed <= 1.1, 'a fresh animal stays within 0.9-1.1x');
  const horse = BD.statMods({ ...p, bond: 0 }, false, true); assert.equal(horse.hp, 1); assert.equal(horse.speed, 1);
  const worst = BD.statMods({ genome: { genes: { strength: 0, vitality: 0, speed: 0 }, quirks: ['limp'] }, bond: 0 }, true);
  assert.ok(worst.dmg >= 0.9 && worst.hp >= 0.9 && worst.speed >= 0.85);
  // a tamed wolf's bite with a full bond: at most 1.25x classic 4
  assert.ok(4 * m.dmg <= 5);
  // knowing: the panel shows more as the bond grows
  const e = { health: 20, maxHealth: 20, def: {} };
  const few = BD.panelRows(e, { bond: 0, genome: { genes: {}, quirks: [] } }).length, many = BD.panelRows(e, { bond: 1, happy: 0.5, genome: { genes: {}, quirks: ['lucky'], gen: 1 } }).length;
  assert.equal(few, 2); assert.ok(many >= 9);
});

test('home field: pets living at home add comfort, ward and life there (capped); a good field cheers them', () => {
  const w = FakeWorld.flat(B.grass, 0), f = new AuraField(w);
  const before = f.at(4, 2, 4);
  P.PETS.homes = [{ x: 4, y: 1, z: 4, dim: 0, asp: BD.petAspects('greymaw', { happy: 1, bond: 1 }, { home: 1 }) }, { x: 5, y: 1, z: 4, dim: 0, asp: BD.petAspects('hearthcat', { happy: 1, bond: 1 }, { home: 1 }) }];
  const after = f.at(4, 2, 4);
  assert.ok((after.asp.comfort || 0) > (before.asp.comfort || 0) && (after.asp.ward || 0) > 0 && after.good > before.good, JSON.stringify(after.asp));
  assert.ok(f.at(60, 2, 60).good === f.at(60, 2, 60).good && !(f.at(60, 2, 60).pets), 'nothing far away');
  P.PETS.homes = Array.from({ length: 40 }, () => ({ x: 4, y: 1, z: 4, dim: 0, asp: { comfort: 0.06 } }));
  const many = BD.homeAspectsAt(P.PETS.homes, 4, 1, 4); assert.equal(many.comfort, BD.HOME.CAP);
  P.PETS.homes = [];
  assert.ok(BD.moodTarget({ good: 0.8, dark: 0, asp: { comfort: 0.6, life: 0.4 } }, true) > BD.moodTarget({ good: 0, dark: 0.7, asp: {} }, false));
  // a pet at home: its home is set when it sits by the owner's bed; it mends there and adds its share
  const g = mkGame(w); g.player.spawn = { bed: [3, 1, 3] };
  const wolf = g.entities.spawn('greymaw', 4, 1, 4); A.tame(g, wolf, 'p'); wolf.sit = true; wolf.health = 10;
  g.aura = { at: () => ({ good: 0.8, dark: 0, asp: { comfort: 0.5, life: 0.5 } }) };
  for (let t = 0; t < 4000; t += 20) { g.ticks = t; P.stepPet(g, wolf, () => 0.1); }
  assert.deepEqual(wolf.pet.home, [3, 1, 3]); assert.ok(wolf.pet.happy > 0.8 && wolf.health > 10, `mood ${wolf.pet.happy} hp ${wolf.health}`);
  assert.ok(P.PETS.homes.some(h => h.asp.ward > 0));
});

test('cats: creepers keep 6 blocks off, morning gifts on 70% of nights from the classic table; lifespan ends quietly and keeps your items', () => {
  const g = mkGame(); const cat = g.entities.spawn('hearthcat', 0, 1, 0), cr = g.entities.spawn('bloomer', 3, 1, 0); cr.ai.fuse = 20;
  assert.equal(P.scareCreepers(g.entities), 1); assert.ok(cr.vel.x > 0 && cr.ai.fuse === 0);
  A.tame(g, cat, 'p'); cat.sit = false; const R = rng(4); let n = 0, membrane = 0;
  for (let i = 0; i < 4000; i++) { const got = P.catGift(g, R); n += got.length; membrane += got.filter(x => x === 'dusk_membrane').length; }
  assert.ok(Math.abs(n / 4000 - 0.7) < 0.03); assert.ok(Math.abs(membrane / n - 2 / 52) < 0.012);
  // the natural end: the donkey's packs, saddle and barding drop; no meat, no experience
  const d = g.entities.spawn('longear', 0, 1, 0); A.tame(g, d, 'p'); assert.ok(A.chestOn(g, d) && d.chest.length === 15);
  d.chest[3] = { id: B.iron_ingot, n: 5 }; d.saddled = true; d.pet.ageT = G.lifespanTicks(d.pet.genome) + 1; g.drops.length = 0;
  assert.equal(P.stepPet(g, d), 'passed'); assert.ok(d.dead && d.passed);
  assert.ok(g.drops.some(x => x.id === B.iron_ingot && x.n === 5) && g.drops.some(x => x.id === B.saddle)); assert.ok(P.PETS.memory.some(m => m.type === 'longear'));
});

test('wolves: fight whoever hurts the owner and what the owner hits, never creepers or the owner\'s own; teleport past 12', async () => {
  const g = mkGame(), wolf = g.entities.spawn('greymaw', 2, 1, 0); A.tame(g, wolf, 'p'); wolf.sit = false;
  const zombie = g.entities.spawn('mirewalker', 5, 1, 0), creeper = g.entities.spawn('bloomer', 3, 1, 1), cat = g.entities.spawn('hearthcat', 3, 1, -1); A.tame(g, cat, 'p');
  g._petFoes = { p: { attacker: creeper, attackedAt: 0, target: null, targetAt: -1e9 } };
  assert.equal(A.petFoe(g.entities, wolf, g.player, g, null), null, 'never a creeper');
  g._petFoes.p.target = cat; g._petFoes.p.targetAt = 0; assert.equal(A.petFoe(g.entities, wolf, g.player, g, null), null, 'never its own kin');
  g._petFoes.p.attacker = zombie; assert.equal(A.petFoe(g.entities, wolf, g.player, g, null), zombie);
  const skel = g.entities.spawn('bone_archer', 6, 1, 0); g._petFoes = {}; assert.equal(A.petFoe(g.entities, wolf, g.player, g, null), skel, 'skeletons on sight');
  assert.equal(A.petFoe(g.entities, wolf, g.player, g, { skittish: true }), null, 'a skittish one starts nothing');
  // teleport: the AI puts it beside an owner more than 12 blocks off
  const { AI } = await import('../src/registry.js');
  g.entities.list = [wolf]; g._petFoes = {}; wolf.pos.set(20, 1, 0);
  AI.pet(g.entities, wolf, { game: g, dist: 20, dx: -20, dz: 0, dy: 0, face() {} });
  assert.ok(Math.hypot(wolf.pos.x, wolf.pos.z) < 2, 'beside the owner: ' + wolf.pos.x);
  wolf.pos.set(6, 1, 0); const r = AI.pet(g.entities, wolf, { game: g, dist: 6, dx: -6, dz: 0, dy: 0, face() {} });
  assert.ok(!wolf.ai.follow, 'within 10 it does not start following');
});

test('followers: recruit from a woken settlement (cost, cap by realm), the horn cycles orders, they step to you when far, gear is never lost', async () => {
  const { AI } = await import('../src/registry.js');
  const g = mkGame(); g.ticks = 1000;
  const FK = await import('../src/mobs/folk.js');
  const s = { id: 's1', bell: [0, 1, 0], r: 24, folk: [], beds: [], stations: [], food: 40, vx: { prosperity: 0.5, realm: { p: true } } };
  FK.FOLK_STATE.settlements.s1 = s;
  g.folk = { state: FK.FOLK_STATE, leave: FK.leaveSettlement, rejoin: FK.rejoinSettlement };
  const people = [];
  for (let i = 0; i < 8; i++) { const v = FK.makeFolk(100 + i, 'farmer', 's1'); v.name = 'Ash' + i; v.xp = 12; s.folk.push(v); people.push(FK.spawnFolk(g, v, [2 + i, 0, 0])); }
  assert.equal(FO.recruit(g, people[0]), 'pay');
  g.player.inv = [{ id: B.lumen_shard, n: 64 }];
  assert.equal(FO.capFor(g, 'p'), 4);
  for (let i = 0; i < 4; i++) assert.equal(FO.recruit(g, people[i]), 'ok');
  assert.equal(FO.recruit(g, people[4]), 'cap'); assert.equal(g.player.count(B.lumen_shard), 64 - 24);
  // the very person: gone from the settlement and the world as folk, its record (name, trade) with the follower
  assert.equal(s.folk.length, 4); assert.ok(!g.entities.list.includes(people[0]));
  const sworn0 = FO.followersOf(g.entities, 'p').find(e => e.fol.folk.name === 'Ash0'); assert.ok(sworn0 && sworn0.fol.folk.xp === 12 && sworn0.fol.folk.prof === 'farmer');
  // sent home: back in the settlement as the folk it was; your gear comes back out
  g.entities.drops.push({ id: B.iron_sword, n: 1, pos: vec(sworn0.pos.x, sworn0.pos.y, sworn0.pos.z), age: 40 }); FO.pickUpGear(g, sworn0); g.drops.length = 0;
  g.ticks += 500; assert.equal(FO.blowHorn(g, { ent: sworn0, sneak: true }), 'dismiss');
  assert.ok(g.drops.some(x => x.id === B.iron_sword)); assert.equal(s.folk.length, 5);
  const home = g.entities.list.find(e => e.folk?.name === 'Ash0'); assert.ok(home && home.type === 'hearthfolk' && !home.folk.sworn);
  assert.equal(FO.recruit(g, home), 'ok', 'can be called again');
  const band = FO.followersOf(g.entities, 'p'); assert.equal(band.length, 4);
  const f0 = band[0]; assert.equal(f0.fol.tier, 2); assert.equal(f0.maxHealth, 30); assert.equal(f0.fol.armor, 12, 'chain issued at prosperity 0.5');
  // the horn: follow -> hold -> guard -> follow; sneak: fall back; at a creature: attack it
  const sq = FO.squadOf('p');
  g.ticks += 200; assert.equal(FO.blowHorn(g), 'hold'); assert.ok(sq.anchor);
  g.ticks += 200; assert.equal(FO.blowHorn(g), 'guard'); g.ticks += 200; assert.equal(FO.blowHorn(g), 'follow');
  g.ticks += 50; assert.equal(FO.blowHorn(g), null, 'the horn needs a breath between blasts');
  g.ticks += 200; assert.equal(FO.blowHorn(g, { sneak: true }), 'retreat');
  const raider = g.entities.spawn('cleaver', 8, 1, 0); g.ticks += 200; assert.equal(FO.blowHorn(g, { ent: raider }), 'attack'); assert.equal(sq.target, raider.id);
  // the AI goes for the target; far behind (following) it steps to the leader
  const c = { game: g, face() {}, dx: 0, dz: 0, dist: 0 };
  const r = AI.sworn(g.entities, f0, c); assert.ok(r.mx > 0, 'heads for the raider');
  FO.squadOf('p').order = 'follow'; FO.squadOf('p').target = null; raider.dead = 1;
  f0.pos.set(40, 1, 0); AI.sworn(g.entities, f0, c);
  assert.ok(Math.hypot(f0.pos.x - g.player.pos.x, f0.pos.z - g.player.pos.z) < 6, 'teleported near the leader: ' + f0.pos.x);
  // gear: a better sword at its feet is taken up; on death it drops again; armour reduces what it takes
  g.entities.drops.push({ id: B.iron_sword, n: 1, pos: vec(f0.pos.x, f0.pos.y, f0.pos.z), age: 40 });
  FO.applyFollower(g, f0); const dmg0 = f0.fol.dmg;
  assert.ok(FO.pickUpGear(g, f0) && f0.fol.gear.weapon?.id === B.iron_sword); assert.equal(f0.fol.dmg, Math.max(dmg0, BAL.attackDamageOf(ITEMS[B.iron_sword])));
  g.drops.length = 0; FO.dropGear(g, f0); assert.ok(g.drops.some(x => x.id === B.iron_sword));
  // persistence: save, load, restore
  const saved = JSON.parse(JSON.stringify(FO.followersSystem.save()));
  assert.equal(saved.list.length, 0, 'bound game not set yet: live list comes from the bound game');
  FO.followersSystem.tick(g); const s2 = JSON.parse(JSON.stringify(FO.followersSystem.save())); assert.equal(s2.list.length, 4);
  FO.followersSystem.load(s2); const g2 = mkGame(); g2.folk = g.folk; FO.followersSystem.tick(g2); g2.ticks = 20; FO.followersSystem.tick(g2);
  assert.equal(FO.followersOf(g2.entities, 'p').length, 4); assert.equal(FO.followersOf(g2.entities, 'p')[0].fol.tier, 2);
});

test('squads against a raid wave: a player with followers wins, but not for free; alone it is harder', () => {
  const wave = n => waveComposition(n, 'normal', rng(n)).map((t, i) => {
    const ranged = t.startsWith('reaver'), st = { reaver: [24, 4], reaver_captain: [24, 4], cleaver: [24, 13], ironhorn: [100, 12], bog_crone: [26, 0], hexwright: [24, 5] }[t] || [24, 4];
    return { id: 'b' + i, side: 'b', x: 30 + (i % 3) * 2, z: (i - 2) * 2, hp: st[0], dmg: st[1], speed: 0.2, ranged: ranged ? { range: 14, chance: 0.7, cd: 40 } : null, leader: t === 'reaver_captain' };
  });
  const player = () => ({ id: 'p', side: 'a', x: 0, z: 0, hp: 20, dmg: 7, armor: 15, speed: 0.22, leader: true, hitCd: 12 });
  const follower = i => ({ id: 'f' + i, side: 'a', x: -2, z: i * 2 - 3, hp: 30, dmg: 8, armor: 12, speed: 0.2 });
  const fight = (nf, w, k) => S.skirmish([player(), ...Array.from({ length: nf }, (_, i) => follower(i)), ...wave(w)], { rng: rng(100 + k) });
  const N = 20; let wins1 = 0, lost1 = 0, wins3 = 0, solo = 0, big = 0;
  for (let k = 0; k < N; k++) {
    const a = fight(3, 1, k); if (a.winner === 'a') wins1++; lost1 += 4 - a.a;
    if (fight(6, 3, k).winner === 'a') wins3++;
    if (fight(0, 1, k).winner === 'a') solo++;
    if (fight(6, 5, k).winner === 'a') big++;
  }
  assert.ok(wins1 >= N * 0.8, 'three followers hold the first wave: ' + wins1 + '/' + N);
  assert.ok(lost1 >= N * 0.5, 'not for free: ' + lost1 + ' fell over ' + N + ' fights');
  assert.ok(wins3 >= N * 0.8, 'six hold the third: ' + wins3);
  assert.ok(solo < N * 0.2, 'alone the first wave is too much: ' + solo);
  assert.ok(big < N * 0.5, 'a late wave all at once still beats six: ' + big);
  // the same rules from the other side: a raid band keeps formation behind its captain until a foe is near
  const sq = S.newSquad({ side: 'foe', order: 'follow' }), cap = { id: 'c', x: 0, z: 0, yaw: 0 };
  const it = S.intent(sq, { id: 'm', x: 0, z: 10 }, 0, { leader: cap, foes: [] }); assert.equal(it.kind, 'move'); assert.ok(it.z > 0, 'a slot behind the captain');
  assert.notEqual(S.intent(sq, { id: 'm', x: 0, z: 40 }, 0, { leader: cap, foes: [] }).kind, 'teleport', 'hostile bands never teleport');
  const broke = S.intent(sq, { id: 'm', x: 0, z: 2 }, 0, { leader: null, foes: [{ id: 'x', x: 1, z: 2, hp: 5 }], morale: 0.1 }); assert.equal(broke.kind, 'flee');
});

test('persistence: pets keep stats, bond, lineage, collar, packs; pets that follow come through a portal, others wait', () => {
  const g = mkGame(), wolf = g.entities.spawn('greymaw', 1, 1, 0); A.tame(g, wolf, 'p'); wolf.sit = false; A.dye(wolf, 'lime'); wolf.pet.bond = 0.4;
  const don = g.entities.spawn('longear', 3, 1, 0); A.tame(g, don, 'p'); P.ensureHorse(don); A.chestOn(g, don); don.chest[0] = { id: B.bread, n: 3 }; don.sit = true;
  const cow = g.entities.spawn('lowhorn', 5, 1, 0); cow.bred = true; cow.persist = true;
  const snap = JSON.parse(JSON.stringify(A.snapshot(g.entities.list)));
  assert.equal(snap.length, 3, 'bred farm animals persist too');
  const g2 = mkGame(); const back = snap.map(o => A.restore(g2, o));
  const w2 = back.find(e => e.type === 'greymaw'), d2 = back.find(e => e.type === 'longear');
  assert.equal(w2.collar, 'lime'); assert.equal(w2.pet.bond, 0.4); assert.deepEqual(w2.pet.genome, wolf.pet.genome); assert.equal(w2.maxHealth, wolf.maxHealth);
  assert.deepEqual(d2.hs, don.hs); assert.equal(d2.chest[0].n, 3);
  // portal: the following wolf comes along, the sitting donkey waits in the old realm (queued for its return)
  P.resetPets(); P.petsSystem.tick(g); g.ticks = 20; P.petsSystem.tick(g);
  g.entities.list = []; g.world.dim = 1; g.ticks = 21; P.petsSystem.tick(g);
  const here = g.entities.list.filter(e => e.type === 'greymaw'); assert.equal(here.length, 1, 'the wolf followed'); assert.equal(here[0].dim, 1);
  assert.ok(A.pendingAnimals().some(o => o.type === 'longear' && o.dim === 0), 'the donkey waits in the overworld');
});

test('multiplayer: two players, each owns their own pets and band; bond, targets, horn and teleport follow the owner', async () => {
  const { AI } = await import('../src/registry.js');
  const g = mkGame(), base = g.player;
  const mk = (key, x) => Object.assign(Object.create(base), { pos: vec(x, 1, 0), _session: { key }, inv: [{ id: B.lumen_shard, n: 64 }], onGround: true, yaw: 0 });
  const pa = mk('A', 0), pb = mk('B', 100);
  g.sessions = new Set([{ player: pa, key: 'A' }, { player: pb, key: 'B' }]);
  // each tames a wolf while acting (the server sets game.player to the acting session)
  g.player = pa; const wa = g.entities.spawn('greymaw', 1, 1, 0); A.tame(g, wa); P.ensurePet(wa); P.applyMods(wa);
  g.player = pb; const wb = g.entities.spawn('greymaw', 101, 1, 0); A.tame(g, wb);
  assert.equal(wa.owner, 'A'); assert.equal(wb.owner, 'B');
  // B cannot sit A's wolf or read its panel
  wa.sit = false; g.player = pb; pb.sneak = false; assert.equal(A.interact(g, wa), false); assert.equal(wa.sit, false);
  g.player = pa; assert.equal(A.interact(g, wa), true); assert.equal(wa.sit, true); wa.sit = false;
  // bond grows only near its own owner: move A away, B stands beside A's wolf
  pa.pos.set(500, 1, 0); pb.pos.set(2, 1, 0); const b0 = wa.pet.bond;
  for (let t = 0; t < 2000; t += 20) { g.ticks = t; P.stepPet(g, wa); }
  assert.equal(wa.pet.bond, b0, 'no bond with a stranger');
  pa.pos.set(0, 1, 0); for (let t = 2000; t < 4000; t += 20) { g.ticks = t; P.stepPet(g, wa); } assert.ok(wa.pet.bond > b0);
  // a zombie hurting B does not set A's wolf on it
  const z = g.entities.spawn('mirewalker', 4, 1, 0); g._petFoes = { B: { attacker: z, attackedAt: g.ticks, target: null, targetAt: -1e9 } };
  assert.equal(A.petFoe(g.entities, wa, pa, g, null), null); wb.pos.set(6, 1, 0); assert.equal(A.petFoe(g.entities, wb, pb, g, null), z, "B's wolf defends B");
  // bands: each recruits; horns command only their own; a far follower steps to its own leader
  const FK = await import('../src/mobs/folk.js');
  const s = { id: 'mp', bell: [0, 1, 0], r: 24, folk: [], beds: [], stations: [], food: 40, vx: { prosperity: 0.3, realm: { A: true, B: true } } };
  FK.FOLK_STATE.settlements.mp = s; g.folk = { state: FK.FOLK_STATE, leave: FK.leaveSettlement, rejoin: FK.rejoinSettlement };
  const ppl = []; for (let i = 0; i < 6; i++) { const v = FK.makeFolk(300 + i, null, 'mp'); s.folk.push(v); ppl.push(FK.spawnFolk(g, v, [i, 0, 3])); }
  g.player = pa; assert.equal(FO.recruit(g, ppl[0]), 'ok'); g.player = pb; assert.equal(FO.recruit(g, ppl[1]), 'ok');
  const fa = FO.followersOf(g.entities, 'A')[0], fb = FO.followersOf(g.entities, 'B')[0];
  assert.ok(fa && fb && fa !== fb);
  g.ticks += 1000; g.player = pb; assert.equal(FO.blowHorn(g, { ent: fa }), null, "B's horn will not set B's band on A's man");
  assert.equal(FO.blowHorn(g, { ent: fa, sneak: true }), null, "nor send A's man home");
  g.ticks += 1000; g.player = pa; assert.equal(FO.blowHorn(g), 'hold'); assert.equal(FO.squadOf('B').order, 'follow', "A's horn leaves B's band alone");
  FO.squadOf('A').order = 'follow';
  pa.pos.set(0, 1, 0); pb.pos.set(60, 1, 0); fa.pos.set(30, 1, 0); fb.pos.set(30, 1, 0);
  const c = { game: g, face() {} };
  AI.sworn(g.entities, fa, c); AI.sworn(g.entities, fb, c);
  assert.ok(Math.hypot(fa.pos.x - pa.pos.x, fa.pos.z) < 6, 'A\'s follower steps to A: ' + fa.pos.x);
  assert.ok(Math.hypot(fb.pos.x - pb.pos.x, fb.pos.z) < 6, 'B\'s follower steps to B: ' + fb.pos.x);
});

test('riding like classic: empty hand mounts an untamed horse, it bucks until tamed; sneak opens a tamed one\'s inventory; llamas (temper 30, packs 3 x strength, caravans); saddled pigs', () => {
  const g = mkGame(); let mounted = null; g.mount = e => { mounted = e; e.rider = g.player; return true; };
  const h = g.entities.spawn('dunrunner', 0, 1, -3); P.ensureHorse(h);
  assert.equal(A.interact(g, h), true); assert.equal(mounted, h, 'empty hand: on its back');
  const baby = g.entities.spawn('dunrunner', 0, 1, -3); A.makeBaby(baby); mounted = null; h.rider = null;
  assert.equal(A.interact(g, baby), false, 'foals are not ridden');
  let opened = null; A.ANIMAL_HOOKS.inventory = (gg, e) => { opened = e; return true; };
  A.tame(g, h, 'p'); g.player.sneak = true; assert.equal(A.interact(g, h), true); assert.equal(opened, h, 'sneak + use: the horse inventory'); g.player.sneak = false;
  // llamas: temper out of 30, wheat +3, hay +6; packs hold 3 x strength
  const R = rng(8), ll = g.entities.spawn('packhorn', 4, 1, 0); P.ensureHorse(ll, R);
  assert.ok(ll.hs.strength >= 1 && ll.hs.strength <= 5);
  if (B.straw_bale !== undefined) { assert.equal(A.feed(g, ll, B.straw_bale, R), 'temper'); assert.equal(ll.temper, 6); }
  let n = 0, t = 0; for (let i = 0; i < 100000; i++) { ll.tamed = false; ll.temper = 15; const r = A.rideTameStep(g, ll, R); if (r) { n++; if (r === 'tame') t++; } }
  assert.ok(Math.abs(t / n - 0.5) < 0.04, 'rand(30) < temper: ' + t / n);
  ll.tamed = true; ll.hs.strength = 4; assert.ok(A.chestOn(g, ll)); assert.equal(ll.chest.length, 12);
  let five = 0; for (let i = 0; i < 20000; i++) if (G.llamaStrength(R) > 3) five++; assert.ok(Math.abs(five / 20000 - 0.04 * 2 / 5) < 0.006, 'strength 4-5 is rare');
  // caravan: a led llama draws the others into a line behind it
  const lead = g.entities.spawn('packhorn', 0, 1, 10), b = g.entities.spawn('packhorn', 4, 1, 10), c = g.entities.spawn('packhorn', 30, 1, 10);
  lead.leash = { holder: 'player' };
  g.entities.list = [lead, b, c]; P.caravans(g, g.entities);
  assert.equal(b.caravan, lead.id); assert.ok(!c.caravan, 'too far to join'); assert.ok(b.vel.x < 0, 'pulled after the leader');
  lead.leash = null; P.caravans(g, g.entities); assert.equal(b.caravan, null, 'the line breaks when no one leads');
  // pigs: a saddle on any adult pig; steered with a carrot on a stick (src/systems/parity/vehicles.js)
  assert.deepEqual(MOBS.snoutling.mount, { saddle: true, stick: true, speed: BAL.HORSE.pig.speed }); assert.equal(MOBS.snoutling.ai, 'grazer');
});

test('every mob an individual: stats around the classic numbers (exact average), traits, defects, scars, abilities; known by kills or a bestiary page', async () => {
  const IN = await import('../src/mobs/individual.js');
  const R = rng(77), kinds = [['mirewalker', { hostile: true, health: 20 }], ['crawler', { hostile: true, health: 16 }], ['greymaw', { health: 8 }], ['lowhorn', { health: 10 }], ['hushwing', { hostile: true, fly: true, health: 20 }]];
  for (const [type, def] of kinds) {
    const N = 20000, sum = { health: 0, damage: 0, speed: 0, defence: 0, perception: 0 }; let traits = 0, defects = 0, scars = 0, lo = 9, hi = 0;
    for (let i = 0; i < N; i++) {
      const I = IN.rollIndividual(type, def, R);
      for (const k in sum) sum[k] += I.stats[k];
      traits += I.traits.length > 0; defects += I.defects.length > 0; scars += I.scars.length > 0;
      lo = Math.min(lo, I.stats.health); hi = Math.max(hi, I.stats.health);
    }
    for (const k in sum) assert.ok(Math.abs(sum[k] / N - 1) < 0.006, `${type} ${k} averages classic: ${sum[k] / N}`);
    assert.ok(traits / N > 0.25 && traits / N < 0.45 && defects / N > 0.2 && defects / N < 0.35, `${type}: some special, most plain`);
    const [L, H] = type === 'crawler' ? [0.45, 2.1] : [0.6, 1.45];   // spiders come in all sizes
    assert.ok(scars > 0 && lo > L && hi < H, `${type} spread ${lo}..${hi}`);
  }
  // body size: per-kind ranges, most near 1x; bigger is tougher and hits harder, a little slower; hitbox follows
  let sLo = 9, sHi = 0, nearOne = 0, big = 0, bigHp = 0, small = 0, smallHp = 0; const NS = 20000;
  for (let i = 0; i < NS; i++) {
    const I = IN.rollIndividual('crawler', { hostile: true }, R); sLo = Math.min(sLo, I.size); sHi = Math.max(sHi, I.size);
    if (Math.abs(I.size - 1) < 0.2) nearOne++;
    if (I.size > 1.3) { big++; bigHp += I.stats.health; } if (I.size < 0.8) { small++; smallHp += I.stats.health; }
  }
  assert.ok(sLo >= 0.6 && sHi <= 1.8 && sLo < 0.75 && sHi > 1.55, `spiders ${sLo}..${sHi}`);
  assert.ok(nearOne / NS > 0.4, 'most spiders near 1x: ' + nearOne / NS); assert.ok(bigHp / big > smallHp / small + 0.3, 'big ones are tougher');
  for (let i = 0; i < 2000; i++) { const s2 = IN.rollIndividual('greymaw', {}, R).size, s3 = IN.rollIndividual('mirewalker', { hostile: true }, R).size; assert.ok(s2 >= 0.85 && s2 <= 1.2 && s3 >= 0.9 && s3 <= 1.1); }
  assert.equal(IN.rollIndividual('gel_cube_big', { hostile: true }, R).size, 1, 'splitting cubes keep their classic size');
  const body = { def: { w: 1.4, h: 0.9 }, w: 1.4, h: 0.9 }; IN.applyIndividual(body, { ...IN.rollIndividual('crawler', { hostile: true }, R), size: 1.5 });
  assert.ok(Math.abs(body.w - 2.1) < 1e-9 && Math.abs(body.h - 1.35) < 1e-9);
  const cub = { def: { w: 0.6, h: 0.85 }, w: 0.3, h: 0.425, age: -100 }; IN.applyIndividual(cub, { ...IN.rollIndividual('greymaw', {}, R), size: 1.2 });
  assert.ok(Math.abs(cub.w - 0.36) < 1e-9 && Math.abs(cub.baseW - 0.72) < 1e-9, 'a cub: half its own adult size');
  A.growUp(cub); assert.ok(Math.abs(cub.w - 0.72) < 1e-9, 'grows into its own size');

  let fire = 0, web = 0, alpha = 0, wing = 0, horn = 0;
  for (let i = 0; i < 20000; i++) {
    if (IN.rollIndividual('bone_archer', { hostile: true }, R).abilities.includes('fire_arrows')) fire++;
    if (IN.rollIndividual('crawler', { hostile: true }, R).abilities.includes('webber')) web++;
    if (IN.rollIndividual('greymaw', {}, R).abilities.includes('alpha')) alpha++;
    if (IN.rollIndividual('hushwing', { fly: true }, R).scars.includes('torn_wing')) wing++;
    if (IN.rollIndividual('craghorn', {}, R).scars.includes('broken_horn')) horn++;
  }
  assert.ok(Math.abs(fire / 20000 - 0.05) < 0.006 && Math.abs(web / 20000 - 0.06) < 0.006 && Math.abs(alpha / 20000 - 0.08) < 0.007);
  assert.ok(wing > 0 && horn > 0); assert.equal(IN.rollIndividual('mirewalker', { hostile: true }, R).abilities.includes('webber'), false, 'zombies do not web');
  // applied: damage onto the player, hits taken, pace, sight; bosses and folk keep their classic selves
  const g = mkGame(); IN.individualsSystem.tick(g);
  const z = g.entities.spawn('mirewalker', 3, 1, 0); z.def = { hostile: true, health: 20 };
  const I = IN.individualOf(g, z, R);
  assert.equal(z.dmgMul, I.stats.damage); assert.ok(Math.abs(z.ind.taken - I.stats.defence / I.stats.health) < 1e-3); assert.equal(z.ind.speed, I.stats.speed);
  const hp0 = z.health; g.entities.damage(z, 4); assert.ok(Math.abs(hp0 - z.health - 4 * z.ind.taken) < 1e-9, 'its build decides what a hit takes');
  const boss = g.entities.spawn('hollow_warden', 0, 1, 0); boss.def = { boss: true, health: 200 }; assert.equal(IN.individualOf(g, boss, R), null);
  // a tamed wolf's genome grows from the wolf it was
  const w = g.entities.spawn('greymaw', 1, 1, 0); IN.applyIndividual(w, { ...IN.rollIndividual('greymaw', {}, R), stats: { health: 1.1, damage: 1.15, speed: 0.9, defence: 1, perception: 1 }, traits: ['strong'], defects: ['limp'] });
  A.tame(g, w, 'p'); assert.ok(w.pet.genome.genes.strength > 0.9 && w.pet.genome.genes.speed < 0.2 && w.pet.genome.quirks.includes('limp'));
  assert.equal(w.ind.taken, 1, 'the genome rules a pet\'s numbers');
  // knowing: nothing, then its build after a kill, traits after five, everything from a bestiary page
  const p = { knowledge: { mobs: [] } };
  assert.equal(IN.knowLevel(p, 'mirewalker'), 0); assert.equal(IN.inspectRows(z, 0).length, 0);
  IN.noteKill(p, 'mirewalker'); assert.equal(IN.knowLevel(p, 'mirewalker'), 1);
  for (let i = 0; i < 4; i++) IN.noteKill(p, 'mirewalker'); assert.equal(IN.knowLevel(p, 'mirewalker'), 2);
  p.knowledge.mobs.push('crawler'); assert.equal(IN.knowLevel(p, 'crawler'), 3);
  assert.ok(IN.inspectRows(z, 1).length >= 4);
  // persisted with the animal
  const cow = g.entities.spawn('lowhorn', 0, 1, 0); cow.bred = true; IN.individualOf(g, cow, R);
  assert.deepEqual(JSON.parse(JSON.stringify(A.snapshotOne(cow))).ind.stats, cow.ind.stats);
});
