// The one power model (src/magic/polarity.js) and evil places (src/magic/dread.js): a neutral place is classic, a
// bone shrine is evil and a cozy home is not, dread rises and falls and slows healing without stopping it, loot
// from an evil place comes out haunted, a warlord's bone outranks a feather and makes the dog stronger, what lives
// and is kept at a base lifts it. node --test test/polarity.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from './aura-scenes.mjs';
import { fakeGame, FakeWorld } from './fakeworld.mjs';
import { ITEMS } from '../src/blocks.js';
import { Player } from '../src/player.js';
import * as AU from '../src/magic/aura.js';
import * as PL from '../src/magic/polarity.js';
import * as DR from '../src/magic/dread.js';
import { BaseMap } from '../src/magic/base.js';
import { remainsOf } from '../src/systems/parity/remains.js';
import { feedRemains } from '../src/systems/parity/remains.js';
import { SERVICES } from '../src/registry.js';

const B = S.B, Y = S.G0 + 1;
function game(build) {
  AU.resetAura(); PL.clearPolarityCache();
  const w = S.flatWorld(); build?.(w);
  const g = fakeGame(w, { systems: [AU.AuraSystem, DR.DreadSystem] });
  g.player = new Player(g); g.player.pos.set(0.5, Y, 0.5); g.player.fx = g.player.fx || { add() {} };
  g.run(1);
  return g;
}

test('a neutral spot is classic: every term zero; a bone shrine is evil, a cozy home is not; the realm is evil ground', () => {
  const g0 = game();
  const n = PL.placeAt(g0, 0, Y, 0, g0.player);
  assert.equal(n.evil, 0); assert.equal(n.holy, 0); assert.ok(n.home < 0.01, 'bare ground: a trace at most ' + n.home); assert.equal(n.pot, 0); assert.equal(n.shadow, 0);
  const g1 = game(w => { S.room(w, 0, 0, { wall: B.cobblestone }); S.boneShrine(w, 0, 0); });
  const e1 = PL.evilAt(g1, 0, Y, 0);
  const g2 = game(w => { S.room(w, 0, 0); S.cozy(w, 0, 0); });
  const e2 = PL.evilAt(g2, 0, Y, 0);
  console.log('shrine', JSON.stringify({ evil: e1.evil, holy: e1.holy }), 'home', JSON.stringify({ evil: e2.evil, holy: e2.holy }));
  assert.ok(PL.isEvil(e1), 'the shrine is evil ' + e1.evil);
  assert.equal(e2.evil, 0); assert.ok(e2.holy > 0.2, 'a cozy home leans holy ' + e2.holy);
  g0.world.dim = 1; PL.clearPolarityCache();
  assert.ok(PL.evilAt(g0, 0, Y, 0).evil >= PL.POLARITY.REALM_EVIL[1], 'the Ember Realm is evil everywhere');
  assert.ok(SERVICES.power?.evilAt && SERVICES.dread?.markLoot, 'exposed for other builders');
});

test('dread: rises in the shrine, slows healing without stopping it, grows a shadow; clears fast at a good home', () => {
  const g = game(w => { S.room(w, 0, 0, { wall: B.cobblestone }); S.boneShrine(w, 0, 0); });
  const p = g.player; p.health = 10; p.food = 20; p.saturation = 0;
  g.run(1400);
  console.log('dread after 70 s in the shrine', p.dread, 'shadow', p.pot?.shadow);
  assert.ok(p.dread > 0.6, 'dread rose ' + p.dread);
  assert.ok(p.pot.shadow > 0, 'a shadow begins');
  // healing: the regen timer still advances (dread takes back at most half of it per check)
  p.regenTimer = 20; const k = DR.healDrag(p, 1); assert.ok(k > 0 && k <= DR.DREAD.HEAL && p.regenTimer > 0, 'slower, never stopped');
  assert.equal(DR.healDrag({ regenTimer: 20 }, 0), 0, 'no dread, classic');
  // pure steps: a good home clears it in seconds, the open in under a minute
  let d = 1; let n = 0; while (d >= DR.DREAD.MIN && n < 200) { d = DR.dreadStep(d, { home: 0.8 }); n++; } assert.ok(n <= 15, 'home clears it fast ' + n);
  d = 1; n = 0; while (d >= DR.DREAD.MIN && n < 200) { d = DR.dreadStep(d, {}); n++; } assert.ok(n > 15 && n < 60, 'the open clears it slower ' + n);
  const s0 = DR.shadowStep(0.5, 0); assert.ok(s0 < 0.5 && s0 > 0.49, 'the shadow fades slowly');
  assert.equal(DR.dreadLevel(0.1), 0); assert.equal(DR.dreadLevel(0.9), 3);
});

test('loot: a chest first opened in an evil place comes out haunted (dark, powered, sometimes cursed); a holy one blessed', () => {
  const sword = Object.keys(ITEMS).find(id => ITEMS[id]?.tool === 'sword' && ITEMS[id].durability) | 0;
  const items = [{ id: sword, n: 1 }, { id: B.bone, n: 3 }, { id: B.bread ?? B.bone, n: 2 }, null];
  const n = DR.markLoot(items, { evil: 0.8, holy: 0 }, 12345);
  assert.ok(n >= 2, 'gear and remains marked ' + n);
  const e = items[0].ess; console.log('haunted sword', JSON.stringify(e));
  assert.ok(e.o === 'haunted' || e.o === 'cursed'); assert.equal(e.pol, -1); assert.ok(e.a.dark > 0 && e.p >= 0.5 && e.t >= 3);
  assert.ok(PL.itemPower(items[0]).pol < 0, 'reads dark');
  const holy = [{ id: sword, n: 1 }]; DR.markLoot(holy, { evil: 0, holy: 0.6 }, 1);
  assert.equal(holy[0].ess.o, 'blessed'); assert.equal(holy[0].ess.pol, 1); assert.ok(holy[0].ess.a.light > 0);
  const none = [{ id: sword, n: 1 }]; assert.equal(DR.markLoot(none, { evil: 0.2, holy: 0.2 }, 1), 0); assert.equal(none[0].ess, undefined, 'an ordinary place: classic');
  // cursed is rare and only from the most evil places
  let cursed = 0; for (let s = 0; s < 200; s++) { const L = [{ id: sword, n: 1 }]; DR.markLoot(L, { evil: 0.9 }, s); if (L[0].ess.o === 'cursed') cursed++; }
  assert.ok(cursed > 5 && cursed < 80, 'cursed rare ' + cursed);
  let c2 = 0; for (let s = 0; s < 200; s++) { const L = [{ id: sword, n: 1 }]; DR.markLoot(L, { evil: 0.5 }, s); if (L[0].ess.o === 'cursed') c2++; }
  assert.equal(c2, 0, 'never cursed from a lesser evil');
});

test('origins rank: a warlord\'s bone outranks a demon\'s feather; feeding it to the dog moves strength, bounded', () => {
  const warlord = { def: { xp: 60, hostile: true, boss: true, display: 'Warlord' }, pos: { y: 60 }, ind: { age: 'old', scars: ['x'] }, elite: true, type: 'warlord' };
  const demon = { def: { xp: 8, hostile: true, display: 'Ash Demon' }, pos: { y: 100 }, ind: {}, type: 'ash_demon' };
  const bone = { id: B.bone, n: 1, ess: remainsOf(warlord, { y: 60 }) }, feather = { id: B.feather, n: 1, ess: remainsOf(demon, { y: 100 }) };
  const rb = PL.itemPower(bone), rf = PL.itemPower(feather);
  console.log('warlord bone', JSON.stringify(rb), 'demon feather', JSON.stringify(rf));
  assert.ok(rb.rank > rf.rank && rb.pol < 0 && rb.soul > rf.soul);
  assert.equal(PL.strongest([feather, bone, null]), bone);
  assert.equal(PL.itemPower({ id: B.bone, n: 1 }).rank, 0, 'a plain bone carries nothing');
  // the dog
  const dog = { type: 'greymaw', tamed: true, maxHealth: 20, health: 20, pos: { x: 0, y: 0, z: 0 }, pet: { genome: { genes: { strength: 0.5, vitality: 0.5, speed: 0.5 } } } };
  const got = feedRemains(dog, bone);
  assert.ok(got.strength > 0 && dog.pet.genome.genes.strength > 0.5, 'stronger ' + JSON.stringify(got));
  assert.ok(dog.pet.genome.genes.strength < 0.6, 'a little at a time');
  for (let i = 0; i < 40; i++) feedRemains(dog, bone);
  assert.ok(dog.pet.genome.genes.strength <= 0.5 + 0.25 + 1e-9, 'bounded over a lifetime ' + dog.pet.genome.genes.strength);
  assert.equal(dog.fed.last, bone.ess.from, 'its last meal, in words');
  const bird = { def: { xp: 1, animal: true, display: 'Lark' }, pos: { y: 70 }, ind: {}, type: 'lark' };
  const wild = { id: B.feather, n: 1, ess: remainsOf(bird, { y: 70 }) }; assert.ok(PL.itemPower(wild).pol > 0, 'a wild bird\'s feather is of the light');
  const hen = { type: 'hen', ind: { stats: { damage: 1, health: 1 } }, pos: { x: 0, y: 0, z: 0 } };
  const g2 = feedRemains(hen, wild); assert.ok(g2.vitality > 0 && hen.ind.stats.health > 1, 'a light feather feeds life');
  assert.equal(feedRemains(dog, { id: B.bone, n: 1 }), null, 'a plain bone: classic feeding only');
});

test('home: what is kept (enchanted gear, things of power) and what lives there lift the base; saved and fading', () => {
  const w = S.flatWorld(); S.room(w, 0, 0); S.cozy(w, 0, 0);
  const m = new BaseMap(); const p0 = m.at(w, 0, Y, 0, 0, 1e9).power;
  const list = [{ id: 1, n: 1, ench: { keen: 3, endurance: 2 } }, { id: 2, n: 1, ess: { v: 1, o: 'made', t: 0, a: {}, p: 0.8 } }, { id: 3, n: 4, book: {} }];
  const v = AU.keptValue(list); assert.ok(v > 3, 'a hoard is worth something ' + v);
  for (let i = 0; i < 12; i++) m.keep(0, i, Y, 2, 60, 0);
  const p1 = m.at(w, 0, Y, 0, 0, 1e9).power;
  for (let i = 0; i < 30; i++) m.bump(0, 3, Y, 3, 0.3, 0);   // a barn and folk at work
  const p2 = m.at(w, 0, Y, 0, 0, 1e9).power;
  console.log('base power: cozy', p0, '+ hoard', p1, '+ life', p2);
  assert.ok(p1 > p0 && p2 > p1);
  const faded = m.at(w, 0, Y, 0, 72000 * 6, 1e9).power; assert.ok(faded < p2 && faded >= p0 - 1e-9, 'a lost hoard fades');
  const saved = m.saveKept(0); const m2 = new BaseMap(); m2.loadKept(saved, 0); assert.ok(Math.abs(m2.at(w, 0, Y, 0, 0, 1e9).power - p1) < 0.02, 'saved and loaded');
  assert.equal(AU.keptValue([{ id: 1, n: 5 }]), 0, 'plain things: nothing');
});

test('provenance: the place shapes the unit (deep ore gains a make, lava warms, the sea breathes, evil darkens), with real bounded effects', async () => {
  const PV = await import('../src/magic/provenance.js');
  const { fuelBonus } = await import('../src/magic/essence.js');
  const ore = B.iron_ore ?? B.coal_ore, coal = B.coal;
  const shallow = { dim: 0, depth: 5, temp: 0.5, humid: 0.5, magic: 0, ocean: false, lava: 0, fire: 0, water: 0, ice: 0, light: 10, evil: 0, hostiles: 0, hardness: 3, tier: 1 };
  const deep = { ...shallow, depth: 200, light: 0 }, hot = { ...shallow, lava: 2 }, sea = { ...shallow, ocean: true, water: 3 }, evil = { ...shallow, evil: 0.8 }, cold = { ...shallow, temp: -0.5, ice: 2 };
  // ore: the bell stays, depth lifts it (never above +2)
  let d = 0; for (let i = 0; i < 300; i++) { assert.equal(PV.oreQuality(shallow, i, 0, 0, 1), undefined, 'shallow: the ordinary bell (quality.js), classic'); d += PV.oreQuality(deep, i, 0, 0, 1); }
  console.log('ore make: deep mean', (d / 300).toFixed(2));
  assert.ok(d / 300 > 1.2 && d / 300 <= 2);
  const eDeep = PV.provenanceEss(deep, ore, null, 1, 2, 3, 1), eHot = PV.provenanceEss(hot, ore, null, 1, 2, 3, 1), eSea = PV.provenanceEss(sea, ore, null, 1, 2, 3, 1), eEvil = PV.provenanceEss(evil, ore, null, 1, 2, 3, 1), eCold = PV.provenanceEss(cold, ore, null, 1, 2, 3, 1);
  console.log('deep', JSON.stringify(eDeep), 'hot', JSON.stringify(eHot), 'sea', JSON.stringify(eSea));
  assert.ok(eDeep.a.binding > 0 && eDeep.a.might > 0 && eDeep.q === 2 && eDeep.o === 'deep');
  assert.ok(eHot.a.warmth > 0 && eHot.o === 'fire'); assert.ok(eSea.a.breath > 0 && eSea.o === 'sea'); assert.ok(eEvil.a.dark > 0 && eEvil.o === 'evil'); assert.ok(eCold.a.chill > 0 && eCold.o === 'frost');
  for (const e of [eDeep, eHot, eSea, eEvil]) for (const k in e.a) assert.ok(e.a[k] <= 0.03 + 1e-9, 'a whisper, never a shout');
  assert.equal(PV.provenanceEss(shallow, B.stone, null, 1, 2, 3, 1), null, 'plain stone in a plain place: classic');
  assert.equal(PV.provenanceEss(deep, B.stone, null, 1, 2, 3, 1), null, 'plain stone even deep: classic (the natural record decides)');
  // fuel: deep coal and fire-born fuel burn longer, bounded
  const coalDeep = { id: coal, n: 1, ess: PV.provenanceEss(deep, coal, null, 1, 2, 3, 1) }, coalHot = { id: coal, n: 1, ess: eHot };
  assert.equal(fuelBonus({ id: coal, n: 1 }), 1, 'classic coal'); assert.ok(fuelBonus(coalDeep) > 1.1 && fuelBonus(coalDeep) <= 1.3); assert.ok(fuelBonus(coalHot) > 1);
  // in play: breath, warmth, hunger, the weapon's touch
  const sword = Object.keys(ITEMS).find(id => ITEMS[id]?.tool === 'sword' && ITEMS[id].durability) | 0;
  const p = { held: () => ({ id: sword, n: 1, ess: { v: 1, o: 'sea', t: 1, a: { breath: 0.03 } } }), armor: [{ id: 1, n: 1, ess: { v: 1, o: 'sea', t: 1, a: { breath: 0.03, warmth: 0.03 } } }, { id: 2, n: 1, ess: { v: 1, o: 'cursed', t: 2, a: { dark: 0.03 } } }], inWater: true, air: 100, freeze: 5, exhaustion: 0 };
  const c = PV.carriedAspects(p); assert.ok(c.a.breath > 0.05 && c.cursed === 2);
  const did = PV.touchStep(p, c); console.log('touch', JSON.stringify(did));
  assert.ok(p.air > 100 && p.air <= 106 && p.freeze < 5 && p.exhaustion > 0 && p.exhaustion <= PV.PROV.HUNGER);
  const bare = { held: () => null, armor: [], inWater: true, air: 100, exhaustion: 0 }; assert.deepEqual(PV.touchStep(bare, PV.carriedAspects(bare)), {}, 'nothing carried: classic');
  const ent = { fx: { add(k, l, t) { this.got = [k, l, t]; } }, def: {}, pos: { x: 0, y: 0, z: 0 }, h: 1 };
  assert.ok(PV.meleeTouch(ent, { id: sword, n: 1, ess: { v: 1, o: 'frost', t: 1, a: { chill: 0.03 } } }).slow && ent.fx.got[0] === 'slow' && ent.fx.got[2] <= PV.PROV.CHILL_SLOW);
  assert.ok(PV.meleeTouch(ent, { id: sword, n: 1, ess: { v: 1, o: 'fire', t: 1, a: { warmth: 0.03 } } }).burn && ent.burn > 0 && ent.burn <= PV.PROV.WARM_BURN);
  assert.equal(PV.meleeTouch(ent, { id: sword, n: 1 }), null, 'a plain sword: classic');
  // the live path: mining lava-side ore in a game gives the record
  // natural (not player-edited) blocks: an ore vein beside a lava pocket, as worldgen would lay them
  AU.resetAura(); PL.clearPolarityCache();
  const w = new FakeWorld({ fill: (x, y, z) => (x === 2 && y === Y - 2 && z === 0 ? B.lava : x === 1 && y === Y - 2 && z === 0 ? ore : y < S.G0 - 3 ? B.stone : y < S.G0 ? B.dirt : y === S.G0 ? B.grass : 0) });
  const g = fakeGame(w, { systems: [AU.AuraSystem] }); g.player = new Player(g); g.player.pos.set(0.5, Y, 0.5); g.run(1);
  const live = AU.blockEssence(g, 1, Y - 2, 0, ore); console.log('live ore by lava', JSON.stringify(live));
  assert.ok(live && live.a.warmth > 0 && live.o === 'fire');
  assert.equal(AU.blockEssence(g, -3, Y - 2, 0, B.stone), null, 'plain stone beside it: classic');
});
