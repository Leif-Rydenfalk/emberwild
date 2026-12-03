// Powered builds and machinery (src/works: surround.js the one surroundings model, machines.js the forge, enchanting
// hall, brewing hall and mill profiles, book.js the Book of Works, index.js the game side; Leif 2026-11-29: "it's
// dynamic ... A shell but also shelves. The more shelves the more powerful it becomes ... connected to the same
// enchanting system ... like a recipe book for these larger recipes and builds ... Machinery." and "keep the core
// Minecraft normal"): the model counts anything sensible, saturates, stays exactly classic bare; each machine wakes
// only when built for; the book opens as you build; everything survives a save.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as R from '../src/recipes.js';
import '../src/content/alchemy.js';
import { BE_TICK, SERVICES, HOOKS } from '../src/registry.js';
import * as BR from '../src/brewing.js';
import * as SU from '../src/works/surround.js';
import * as M from '../src/works/machines.js';
import * as BK from '../src/works/book.js';
import * as W from '../src/works/index.js';
import { rollEnchants, placeBias } from '../src/enchant.js';
import { FakeWorld } from './fakeworld.mjs';

R.finalizeRecipes(true);
const K0 = [8, 64, 8];
const ground = (y0 = 64) => new FakeWorld({ fill: (x, y) => y < y0 ? B.stone : 0 });
function gameWith(world) {
  W.stations.clear();   // one cache per test world (in play, block changes keep it fresh)
  const ls = {};
  return { world, ticks: 0, seed: 7, player: { pos: { x: K0[0] + 0.5, y: K0[1], z: K0[2] + 0.5 }, pot: null }, particles: null, blockEntities: new Map(),
    beKey: (x, y, z) => `${world.dim | 0}:${x},${y},${z}`, blockEntity(x, y, z, t) { const k = this.beKey(x, y, z); let be = this.blockEntities.get(k); if (!be) { be = { type: t, slots: [null, null], progress: 0 }; this.blockEntities.set(k, be); } return be; },
    events: { on: (k, f) => (ls[k] ||= []).push(f), emit: (k, ...a) => (ls[k] || []).forEach(f => f(...a)) } };
}
const build = (w, plan, at = K0) => { for (const [dx, dy, dz, n] of plan) { assert.ok(B[n] !== undefined, 'plan block ' + n); w.set(at[0] + dx, at[1] + dy, at[2] + dz, B[n]); } };
const scan = (w, at = K0) => SU.scanAround((a, b, c) => w.get(a, b, c), ...at);

test('the surroundings model: roles by name, nearer counts more, walls from the floor up, enclosure, chimney, sky', () => {
  assert.equal(SU.roleOf(B.lava).r, SU.ROLE.HEAT); assert.equal(SU.roleOf(B.bookshelf).k, 'book'); assert.equal(SU.roleOf(B.crystal_shelf).k, 'crystal');
  assert.equal(SU.roleOf(B.weapon_rack).k, 'tool'); assert.equal(SU.roleOf(B.forge_bricks).w, 2); assert.equal(SU.roleOf(B.oak_planks).k, 'wood');
  assert.equal(SU.roleOf(B.water_flow_1).k, 'flow'); assert.equal(SU.roleOf(B.white_wool).r, SU.ROLE.SAIL); assert.equal(SU.roleOf(0).r, 0);
  let w = ground(); w.set(...K0, B.kiln);
  const open = scan(w); assert.equal(open.wall, 0, 'the ground under a station is no wall'); assert.equal(open.encl, 0); assert.equal(open.sky, 16);
  const near = ground(), far = ground(); near.set(K0[0] + 1, K0[1], K0[2], B.bookshelf); far.set(K0[0] + 4, K0[1], K0[2], B.bookshelf);
  assert.ok(scan(near).shelf > scan(far).shelf, 'nearer counts more');
  w = ground(); for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 0; dy <= 3; dy++) if (Math.max(Math.abs(dx), Math.abs(dz)) === 2 || dy === 3) w.set(K0[0] + dx, K0[1] + dy, K0[2] + dz, B.cobblestone);
  const room = scan(w); assert.equal(room.encl, 1, 'a closed room'); assert.ok(room.wall > 30); assert.ok(room.sky < 3);
  for (let dy = 4; dy <= 9; dy++) w.set(K0[0], K0[1] + dy, K0[2], B.bricks);
  assert.ok(scan(w).chimney >= 6);
});

test('strength curves: continuous, saturating, gated by need, the place amplifies only what is built, soft labels', () => {
  const P = M.PROFILES.forge, s0 = { ...scan(ground()) };
  assert.equal(SU.strength(P, s0).S, 0, 'nothing burning: classic');
  assert.equal(SU.strength(P, s0, { evil: 1, mag: 1 }).S, 0, 'a place alone is no forge');
  let prev = 0, prevGain = Infinity;
  for (let lava = 1; lava <= 8; lava++) {
    const r = SU.strength(P, { ...s0, heat: lava, heatAdj: lava });
    const gain = r.S - prev; assert.ok(gain > 0, 'more lava, stronger'); assert.ok(gain <= prevGain + 1e-9, 'each one counts a little less'); prev = r.S; prevGain = gain;
  }
  assert.ok(prev < 1);
  const built = { ...s0, heat: 6, heatAdj: 4, wall: 60, encl: 0.9, chimney: 5, smithy: 1 }, lone = { ...s0, heat: 0.6, heatAdj: 0.6 };
  const place = { evil: 0.8, holy: 0, mag: 0.8, home: 0 };
  const dBuilt = SU.strength(P, built, place).S - SU.strength(P, built).S, dLone = SU.strength(P, lone, place).S - SU.strength(P, lone).S;
  assert.ok(dBuilt > 2 * dLone, `the place lifts a real build more (${dBuilt}) than a lone fire (${dLone})`);
  for (const S of [0, 0.1, 0.3, 0.5, 0.7, 0.95]) { const m = SU.meterOf(P, S); assert.ok(m >= 0 && m <= 1); }
  assert.equal(SU.labelOf(P, 0.9, -0.6), 'Hellforge'); assert.equal(SU.labelOf(P, 0.9, 0.6), 'Sunforge'); assert.equal(SU.labelOf(P, 0.9, 0), 'Legend forge');
  const r = M.machineOf('forge', built); assert.ok(r.next && P.terms[r.next], 'what would help next: ' + r.next);
});

test('the enchanting hall: the classic ring stays classic; more shelves, crystal and relic shelves, the room deepen the table', () => {
  const ring = () => { const w = ground(); w.set(...K0, B.arcane_table); build(w, BK.PLANS.enchant[0]().filter(p => p[3] === 'bookshelf')); return w; };
  const hallOf = (w, place = null) => { const s = scan(w); s.ring = 15; s.extraBook = Math.max(0, s.book - 15); return M.machineOf('enchant', s, place); };
  const classic = hallOf(ring()); assert.equal(classic.S, 0, 'a classic ring: no hall');
  const field = { asp: {}, mag: 0, power: 0 };
  assert.equal(M.hallField(field, classic), field, 'the field is untouched');
  assert.deepEqual(rollEnchants(B.iron_sword, 15, 1234, M.hallField(null, classic)), rollEnchants(B.iron_sword, 15, 1234, null), 'classic offers');
  let w = ring(); build(w, BK.PLANS.enchant[1]()); const lib = hallOf(w);
  assert.ok(lib.S > 0.25, 'a library: ' + lib.S + ' ' + lib.label);
  w = ring(); build(w, BK.PLANS.enchant[2]()); const great = hallOf(w);
  assert.ok(great.S > lib.S, 'crystal and relic shelves and a roof: ' + great.S + ' ' + great.label);
  const holy = hallOf(w, { evil: 0, holy: 0.8, mag: 0.8, home: 0.3 });
  assert.ok(holy.S > great.S); assert.ok(['Arcane hall', 'Holy hall', 'Great library'].includes(holy.label), holy.label);
  // a crystal shelf is worth more to a hall than a bookshelf
  const one = (n) => { const v = ring(); v.set(K0[0] + 3, K0[1], K0[2], B[n]); return hallOf(v).S; };
  assert.ok(one('crystal_shelf') > one('bookshelf') && one('bookshelf') > 0);
  // the hall feeds the table's field: higher modified levels, rarer flatter
  const f = M.hallField(field, great); assert.ok(f.power > 0.2 && f.mag > 0); assert.ok(placeBias(f).levelAdd >= 1);
});

test('the brewing hall: a bare stand brews in exactly the classic time; cauldrons and potion shelves make it faster and the potions last', () => {
  const brewIn = (plan) => {
    const w = ground(), g = gameWith(w); w.set(...K0, B.brewing_stand); if (plan) build(w, plan);
    const be = { ...BR.newStand(), slots: [{ id: B.potion, n: 1, dmg: BR.code('water') }, { id: B.potion, n: 1, dmg: BR.code('water') }, null, { id: B[BR.ING.base], n: 1 }, { id: B[BR.ING.fuel], n: 1 }] };
    let t = 0; for (; t < 2000; t++) { g.ticks++; BE_TICK.brewing(g, be, ...K0); if (be.slots[3] === null) break; }
    return { t, be };
  };
  const bare = brewIn(null); assert.equal(bare.t, BR.BREW_TICKS, 'classic: ' + bare.t); assert.equal(bare.be.slots[0].bh, undefined, 'a plain potion');
  const hall = brewIn(BK.PLANS.brew[2]()); assert.ok(hall.t < BR.BREW_TICKS * 0.75, 'a brewing hall: ' + hall.t);
  assert.ok(hall.be.slots[0].bh >= 1 && hall.be.slots[1].bh >= 1); assert.equal(BR.kindOf(hall.be.slots[0].dmg).key, 'awkward', 'the same brew, only better made');
  assert.ok(M.brewDurMul(hall.be.slots[0]) > 1 && M.brewDurMul({ bh: 9 }) <= 1.45 + 1e-9 && M.brewDurMul(null) === 1);
  assert.deepEqual(JSON.parse(JSON.stringify(hall.be.slots[0])), hall.be.slots[0], 'saves');
});

test('the mill: still in a cellar, turned by running water or wind; stronger mills grind faster; recipes', () => {
  const millIn = (w, at = K0, n = 2000, inp = { id: B.wheat, n: 8 }) => {
    const g = gameWith(w); w.set(...at, B.millstone); const be = { type: 'millstone', slots: [inp, null], progress: 0 };
    let first = -1; for (let t = 0; t < n; t++) { g.ticks++; W.millTick(g, be, ...at, () => 0.99); if (first < 0 && be.slots[1]) first = t; }
    return { be, first };
  };
  const cellar = millIn(ground()); assert.equal(cellar.be.slots[1], null, 'no water, no wind: it does not turn'); assert.equal(cellar.be.slots[0].n, 8);
  let w = ground(); build(w, BK.PLANS.mill[0]()); const wheel = millIn(w);
  assert.equal(wheel.be.slots[1]?.id, B.wheat_flour, 'a water wheel grinds flour'); assert.ok(wheel.first > 0);
  w = ground(); build(w, BK.PLANS.mill[1]()); const house = millIn(w); assert.ok(house.first < wheel.first, `a mill house is faster: ${house.first} < ${wheel.first}`);
  const hi = [K0[0], 108, K0[2]]; w = ground(64); for (let y = 64; y < 108; y++) w.set(K0[0], y, K0[2], B.stone); build(w, BK.PLANS.mill[2](), hi);
  const wind = millIn(w, hi); assert.equal(wind.be.slots[1]?.id, B.wheat_flour, 'a windmill on a high place grinds');
  w = ground(); build(w, BK.PLANS.mill[1]()); const ore = millIn(w, K0, 2000, { id: B.iron_ore, n: 2 });
  assert.equal(ore.be.slots[1]?.id, B.raw_iron); assert.ok(ore.be.slots[1].n >= 4, 'ore ground to two raw ore each');
  assert.equal(M.millResult('iron_ore', 0.2), null, 'ore needs a real mill'); assert.equal(M.millResult('wheat', 0), null);
  assert.deepEqual(JSON.parse(JSON.stringify(ore.be)), ore.be, 'the mill saves');
});

test('the Book of Works: pages open as you build, the great builds once you are past the middle, saved on the pot', () => {
  const p = { pos: { x: 0, y: 64, z: 0 } };
  let pages = BK.pagesFor(p); assert.ok(pages.every(q => !q.open), 'a new player knows no works');
  BK.noteWork(p, 'forge', { S: 0 });
  pages = BK.pagesFor(p); const f0 = pages.find(q => q.kind === 'forge'); assert.ok(f0.open); assert.deepEqual(f0.plans, [0]);
  const up = BK.noteWork(p, 'forge', M.machineOf('forge', { ...scan(ground()), heat: 4, heatAdj: 3, wall: 40, encl: 0.8, chimney: 4 }));
  assert.ok(up.up, 'a new name: ' + up.up);
  const f1 = BK.pagesFor(p).find(q => q.kind === 'forge'); assert.ok(f1.plans.length > 1 && f1.plans.length <= BK.PLANS.forge.length, JSON.stringify(f1.plans));
  assert.equal(BK.noteWork(p, 'forge', { S: 0.1 }).up, null, 'a weaker one changes nothing');
  const back = JSON.parse(JSON.stringify(p)); assert.deepEqual(BK.pagesFor(back), BK.pagesFor(p), 'the pot keeps it');
  // every example build uses real blocks and draws as layers
  for (const k of Object.keys(BK.PLANS)) for (const mk of BK.PLANS[k]) { const plan = mk(); for (const q of plan) assert.ok(B[q[3]] !== undefined, k + ' ' + q[3]); const L = BK.planLayers(plan); assert.ok(L.length >= 1 && L[0].rows.length >= 1); assert.equal(BK.planCounts(plan).reduce((t, c) => t + c[1], 0), plan.length); }
  for (const [k, st] of Object.entries(BK.STATION_OF)) { assert.ok(B[st] !== undefined, st); assert.equal(BK.KIND_OF[st], k, 'the book reads a ' + st); }
  // found in chests by shelves, anvils and kilns; crafted from a book and a brick; sold by smiths
  let found = 0, open = 0;
  for (let i = 0; i < 40; i++) {
    const w = ground(), g = gameWith(w), be = { items: Array(27).fill(null) }; w.set(i * 3 + 1, 64, 0, B.bookshelf);
    if (W.lootBook(g, be, i * 3, 64, 0)) found++;
    const w2 = ground(), be2 = { items: Array(27).fill(null) }; if (W.lootBook(gameWith(w2), be2, i * 3, 64, 0)) open++;
  }
  assert.ok(found > 3 && found < 25, 'found ' + found); assert.equal(open, 0, 'never in a chest out in the open');
  assert.ok(HOOKS.loot.includes(W.lootBook));
  assert.ok(R.RECIPES.some(r => r.out === B.book_of_works) && R.RECIPES.some(r => r.out === B.millstone) && R.RECIPES.some(r => r.out === B.crystal_shelf));
});

test('noticing works and the kingdom hooks: standing by a station opens its page; SERVICES.works', async () => {
  const w = ground(), g = gameWith(w); w.set(...K0, B.brewing_stand); build(w, BK.PLANS.brew[1]());
  const r = W.stationAt(g, 'brew', ...K0); assert.ok(r.S > 0);
  assert.ok(W.noticeNear(g) >= 1); assert.ok(BK.pagesFor(g.player).find(q => q.kind === 'brew').open);
  assert.ok(g.player.pot.works.best.brew > 0);
  const s = SERVICES.works; assert.ok(s && s.at && s.plan && s.serviceOf && s.hall);
  assert.deepEqual(s.serviceOf('forge', 0), { speed: 1, quality: 1, grade: 0 });
  const top = s.serviceOf('forge', 1); assert.ok(top.speed <= 1.6 && top.quality <= 1.6 && top.grade === 4);
  assert.ok(s.plan('forge', 3).length > 60 && s.plan('mill', 9).length > 0);
  const { TRADES } = await import('../src/trades.js'); await new Promise(r => setTimeout(r, 20));
  assert.ok(TRADES.toolsmith[0].some(o => o.take === 'book_of_works'), 'smiths sell the book');
});

test('placePower: any build by how it looks and what it is made of; art adds with no combinations; the bed and the home base', async () => {
  const PL = await import('../src/works/place.js');
  const pp = (w, extra = null, at = K0) => PL.placeScan((a, b, c) => w.get(a, b, c), ...at, 6, extra);
  const bare = pp(ground()); assert.equal(bare.power, 0, 'a bare spot in the open: classic'); assert.equal(bare.built, 0, 'the ground never counts');
  const room = (wall, deco = []) => { const w = ground(); for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) for (let dy = 0; dy <= 3; dy++) if (Math.max(Math.abs(dx), Math.abs(dz)) === 3 || dy === 3) w.set(K0[0] + dx, K0[1] + dy, K0[2] + dz, B[wall]); deco.forEach(([dx, dy, dz, n]) => w.set(K0[0] + dx, K0[1] + dy, K0[2] + dz, B[n])); return w; };
  const plain = pp(room('oak_planks')), marble = pp(room('marble')), gold = pp(room('gold_block'));
  assert.ok(plain.power > 0 && marble.power > plain.power && gold.power > marble.power, `wood ${plain.power} < marble ${marble.power} < gold ${gold.power}`);
  // art: every piece adds, the same piece less each time, many kinds more than one kind
  const art = n => room('oak_planks', n.map((nm, i) => [-2 + (i % 5), 1 + Math.floor(i / 5), -2, nm]));
  const p1 = pp(art(['painting_vale_x'])).art, p4 = pp(art(['painting_vale_x', 'painting_vale_x', 'painting_vale_x', 'painting_vale_x'])).art, mix = pp(art(['painting_vale_x', 'painting_king_x', 'banner_crimson_x', 'flower_pot'])).art;
  assert.ok(p1 > 0 && p4 > p1 && p4 < 4 * p1, `diminishing: ${p1} ${p4}`); assert.ok(mix > p4, `variety: ${mix} > ${p4}`);
  // wealth in the chests and monsters kept near; experience amplifies a real build only
  const rich = pp(room('oak_planks'), { chests: [{ id: B.skycrystal, n: 64 }] }); assert.ok(rich.wealth > plain.wealth);
  const dark = pp(room('oak_planks'), { monsters: 4 }); assert.ok(dark.dark > 0 && dark.polarity < plain.polarity);
  assert.ok(pp(room('oak_planks'), { xp: 1 }).power > plain.power); assert.equal(pp(ground(), { xp: 1 }).power, 0, 'experience alone builds nothing');
  // the nightly boon: nothing in a bare room, more in a rich one, bounded
  assert.deepEqual(PL.restedOf({ power: 0.05 }), []); assert.ok(PL.restedOf(gold).length >= 2);
  for (const [, l] of PL.restedOf({ power: 1 })) assert.ok(l <= 1);
  // the home base: the richest bed you sleep in
  const w = room('gold_block', [[0, 0, 0, 'bed']]), g = gameWith(w); g.player.spawn = { bed: [...K0] }; g.player.fx = { got: [], add(e, l, t) { this.got.push(e); } };
  const r = W.onSleep(g); assert.ok(r.power > 0.3 && g.player.fx.got.includes('absorption'));
  assert.deepEqual([W.homeBase(g).x, W.homeBase(g).y], [K0[0], K0[1]]);
  W.noteBase(g.player, 0, [100, 64, 100], { wealth: 0, power: 0.05 }); assert.equal(W.homeBase(g).x, K0[0], 'a poor bed elsewhere is not the seat');
  assert.equal(SERVICES.placePower, W.placePower); assert.equal(SERVICES.homeBase, W.homeBase);
  // a decorated forge room: Leif's chimney round the fireplace with furnaces beside it
  const fw = ground(); fw.set(...K0, B.kiln); fw.set(K0[0] + 2, K0[1], K0[2], B.campfire); for (let dy = 1; dy <= 6; dy++) for (const [a, b] of [[1, 0], [3, 0], [2, 1], [2, -1]]) fw.set(K0[0] + a, K0[1] + dy, K0[2] + b, B.bricks);
  const FG = await import('../src/magic/forge.js');
  const f0 = FG.forgeOf((a, b, c) => fw.get(a, b, c), ...K0); assert.ok(f0.tier >= 1 && f0.s.chimney >= 5, 'the chimney round the fire beside it counts: ' + JSON.stringify([f0.S, f0.s.chimney]));
  const f1 = FG.forgeOf((a, b, c) => fw.get(a, b, c), ...K0, null, { power: 0.6, polarity: 0 }); assert.ok(f1.S > f0.S, 'decoration makes the furnace stronger');
});

test('rooms power each other: a working room near lends strength, once, to a built station and never to a bare one', () => {
  const w = ground(), g = gameWith(w);
  const rec = (kind, S) => ({ kind, S, lean: 0, label: kind + ' room', tier: 0, meter: 0 });
  const put = (kind, x, S, own) => W.stations.get(kind, 0, x, 64, 8, 0, () => ({ ...rec(kind, S), own }));
  assert.equal(W.lend(g, rec('brew', 0.4), ...K0).S, 0.4, 'nothing near');
  put('enchant', 14, 0.6);
  const r = W.lend(g, rec('brew', 0.4), ...K0);
  assert.ok(r.S > 0.4 && r.S <= 0.4 + 0.6 * W.LEND.most); assert.equal(r.own, 0.4); assert.deepEqual(r.lent, ['enchant room']);
  assert.equal(W.lend(g, rec('brew', 0), ...K0).S, 0, 'bare stays classic');
  assert.equal(W.lend(g, rec('mill', 0.4), ...K0).S, 0.4, 'a library lends a mill nothing');
  W.stations.clear(); put('enchant', 14, 0.9, 0.2);
  assert.equal(W.lend(g, rec('brew', 0.4), ...K0).S, W.lend(g, rec('brew', 0.4), ...K0).S);
  assert.ok(W.lend(g, rec('brew', 0.4), ...K0).S < 0.42, 'it lends what it is on its own, not what it borrowed');
  W.stations.clear(); put('enchant', 60, 0.9);
  assert.equal(W.lend(g, rec('brew', 0.4), ...K0).S, 0.4, 'too far');
});
