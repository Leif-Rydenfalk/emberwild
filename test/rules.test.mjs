// WP7 tests: id plan, block families and recipes, dye matrix, block states, decoration behaviour,
// game rules on death, XP orbs, commands (fill/locate) on an unbounded-height fake world, options, stats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import * as R from '../src/recipes.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../src/blocks.js';
import '../src/flora.js';
import * as BL from '../src/building.js';
import * as D from '../src/decor.js';
import * as RU from '../src/rules.js';
import * as XO from '../src/xporbs.js';
import { Stats } from '../src/stats.js';

BL.addRecipes(R);
const produced = new Set(R.RECIPES.map(r => r.out));
const grid3 = rows => rows.flat().map(v => v || 0);
const match = (rows) => R.matchRecipe(grid3(rows), 3);

test('id plan: inside WP7 ranges, no overlap, registered under the planned names', () => {
  const { placed, cut } = BL.allocate();
  const used = new Set();
  for (const p of placed) for (let i = p.base; i < p.base + p.n; i++) {
    assert.ok(BL.RANGES.some(([a, b]) => i >= a && i <= b), `id ${i} outside range`);
    assert.ok(!used.has(i), `id ${i} used twice`); used.add(i);
  }
  for (const [id, name] of BL.plannedBlocks()) assert.equal(BLOCKS[id]?.name, name, `id ${id}`);
  for (const [id, name] of BL.ITEM_PLAN) { assert.ok(id >= BL.ITEM_BASE && id <= BL.ITEM_MAX); assert.equal(ITEMS[id]?.name, name); }
  assert.equal(used.size, 80, 'the 80 block ids are all used');
  assert.deepEqual(cut, ['concrete_powder', 'concrete', 'glazed_tiles', 'stairs8']);
});

test('id plan is append-stable: a new range keeps every id and places the cut entries', () => {
  const now = BL.allocate().placed, more = BL.allocate(BL.PLAN, [...BL.RANGES, [4000, 4199]]);
  for (const p of now) assert.deepEqual(more.placed.find(q => q.key === p.key), p);
  assert.deepEqual(more.cut, []);
});

test('every WP7 block family has a recipe (states, aged copper and ore are obtained by playing)', () => {
  const missing = BL.plannedBlocks().filter(([id, , o]) => o.recipe !== false && !o.hidden && !produced.has(id)).map(r => r[1]);
  assert.deepEqual(missing, []);
  // copper ore smelts, copper block crafts back to ingots
  assert.equal(R.SMELT[B.copper_ore], B.copper_ingot);
  for (const n of ['sign', 'banner', 'item_frame', 'painting', 'armor_stand', 'brush', 'disc_hush', 'disc_coin', 'disc_ember', 'disc_tide']) assert.ok(produced.has(B[n]), n);
});

test('planks: every wood family has log -> 4 planks, and any planks makes sticks and tables', () => {
  const woods = BL.woodFamilies();
  assert.ok(woods.length >= 25, 'built-in and flora families: ' + woods.length);
  for (const [log, planks] of woods) {
    const r = R.matchRecipe([log, 0, 0, 0], 2); assert.ok(r, BLOCKS[log].name); assert.equal(r.out, planks); assert.equal(r.n, 4);
    assert.equal(R.matchRecipe([planks, 0, planks, 0], 2)?.out, B.stick, BLOCKS[planks].name + ' -> stick');
    assert.equal(R.matchRecipe([planks, planks, planks, planks], 2)?.out, B.crafting_table);
  }
  const fir = B.fir_planks; assert.equal(match([[fir, fir, fir], [fir, fir, fir]])?.out, B.oak_trapdoor);
});

test('dye matrix: 16 dyes reachable from plants and minerals; each dyes wool, glass and carpet', () => {
  // closure over raw materials: anything not produced by a WP7 dye recipe counts as raw
  const have = new Set(), dyeRecipes = R.RECIPES.filter(r => r.src === 'wp7' && r.shapeless && ITEMS[r.out]?.dye);
  for (let pass = 0; pass < 6; pass++) for (const r of dyeRecipes) if (r.shapeless.every(k => !ITEMS[k]?.dye || have.has(k))) have.add(r.out);
  assert.equal(have.size, 16, 'dyes reachable: ' + [...have].map(i => ITEMS[i].name).join(','));
  for (const c of BL.COLORS) {
    const dye = B[c + '_dye'], wool = B[c + '_wool'], glass = B[c + '_stained_glass'], carpet = B[c + '_carpet'];
    assert.ok(dye && wool && glass && carpet, c);
    for (const w0 of [B.white_wool, B.black_wool, B.pink_wool]) if (w0 !== wool) assert.equal(match([[w0, dye]])?.out, wool, `${c} wool from ${ITEMS[w0].name}`);
    const G = B.glass, sg = match([[G, G, G], [G, dye, G], [G, G, G]]); assert.equal(sg?.out, glass); assert.equal(sg.n, 8);
    const cp = match([[wool, wool]]); assert.equal(cp?.out, carpet); assert.equal(cp.n, 3);
  }
  // classic: three wools of one colour make that colour's bed (src/classic), any planks
  assert.equal(match([[B.magenta_wool, B.magenta_wool, B.magenta_wool], [B.oak_planks, B.fir_planks, B.oak_planks]])?.out, B.magenta_cot ?? B.bed);
});

test('block states: trapdoor, gate, stairs', () => {
  const t = B.oak_trapdoor;
  const open = BL.trapToggle(t, 2); assert.equal(BLOCKS[open].trapdoor.open, 1); assert.equal(BLOCKS[open].trapdoor.f, 2);
  assert.equal(BL.trapToggle(open, 0), t); assert.equal(BLOCKS[open].drop, t);
  const g = BL.gatePlace(B.oak_fence_gate_00, true); assert.equal(BLOCKS[g].gate.axis, 1);
  const go = BL.gateToggle(g); assert.equal(BLOCKS[go].gate.open, 1); assert.equal(BL.gateToggle(go), g);
  assert.ok(BLOCKS[go].collide.every(b => b[3] - b[0] <= 2 || b[5] - b[2] <= 2), 'open gate leaves the middle free');
  assert.equal(BL.stairPlace(100, -1, 0.2), 101);
  assert.equal(BL.normalToAnchor([0, 1, 0]), 4); assert.equal(BL.normalToAnchor([0, 0, -1]), 3); assert.equal(BL.normalToAnchor([0, -1, 0]), -1);
});

test('copper ages one stage at a time, never when waxed; scraping goes back; powder needs water', () => {
  let id = B.copper_block, steps = 0;
  for (let i = 0; i < 200 && id !== B.verdigris_copper; i++) { const n = BL.oxidizeStep(id, false, i % 10 === 0 ? 0 : 0.9); if (n !== id) { assert.equal(BLOCKS[n].copper, BLOCKS[id].copper + 1); steps++; } id = n; }
  assert.equal(id, B.verdigris_copper); assert.equal(steps, 3);
  assert.equal(BL.oxidizeStep(B.copper_block, true, 0), B.copper_block);
  assert.equal(BL.oxidizeStep(B.verdigris_copper, false, 0), B.verdigris_copper);
  assert.equal(BL.scrapeStep(B.weathered_copper), B.tarnished_copper);
  assert.equal(BL.powderSets(B.stone, [B.water]), B.stone);
});

// a tiny game around FakeWorld for behaviour tests
function fakeGame(world) {
  const drops = [];
  const inv = new Array(36).fill(null);
  const player = { pos: { x: 0.5, y: 1, z: 5.5 }, w: 0.6, h: 1.8, yaw: 0, sneak: false, mode: 'survival', sel: 0, inv, armor: [null, null, null, null], offhand: [null],
    held() { return inv[this.sel]; }, consumeHeld() { const s = inv[this.sel]; if (s && --s.n <= 0) inv[this.sel] = null; }, give(id, n) { inv.push({ id, n }); return 0; }, damageHeld() {} };
  const g = { world, player, seed: 7, ticks: 0, swing: 0, entities: { list: [], dropItem: (id, n, x, y, z, extra) => drops.push({ id, n, x, y, z, extra }) },
    mods: { hooks: { place: [] } }, events: { emit() {} }, blockEntities: new Map(), blockEntity(x, y, z, t) { const k = `${x},${y},${z}`; if (!this.blockEntities.has(k)) this.blockEntities.set(k, { type: t, honey: 0 }); return this.blockEntities.get(k); },
    toggleDoor() {}, openBlockUI() {} };
  return { g, drops };
}
const hitOn = (world, x, y, z, n) => ({ x, y, z, n, id: world.get(x, y, z), def: BLOCKS[world.get(x, y, z)] });

test('decor: a sign hangs on a wall, an item frame takes and turns an item, breaking drops everything', () => {
  D.attachBehaviours();
  const w = new FakeWorld({ fill: (x, y, z) => (x === -1 ? B.stone : 0) }), { g, drops } = fakeGame(w);
  g.player.inv[0] = { id: B.sign, n: 2 };
  ITEMS[B.sign].onUse({ game: g, hit: hitOn(w, -1, 3, 0, [1, 0, 0]), stack: g.player.inv[0] });
  assert.equal(w.get(0, 3, 0), B.decor_anchor_0); assert.equal(g.player.inv[0].n, 1);
  assert.equal(D.DECOR.get(D.dkey(0, 0, 3, 0)).kind, 'sign');
  g.player.inv[0] = { id: B.item_frame, n: 1 };
  ITEMS[B.item_frame].onUse({ game: g, hit: hitOn(w, -1, 4, 0, [1, 0, 0]), stack: g.player.inv[0] });
  g.player.inv[0] = { id: B.bread, n: 3 };
  BLOCKS[w.get(0, 4, 0)].onUse({ x: 0, y: 4, z: 0, game: g });
  const fr = D.DECOR.get(D.dkey(0, 0, 4, 0)); assert.equal(fr.held.id, B.bread); assert.equal(g.player.inv[0].n, 2);
  BLOCKS[w.get(0, 4, 0)].onUse({ x: 0, y: 4, z: 0, game: g }); assert.equal(fr.rot, 1);
  BLOCKS[w.get(0, 4, 0)].onBreak({ x: 0, y: 4, z: 0, game: g });
  assert.deepEqual(drops.map(d => d.id).sort(), [B.bread, B.item_frame].sort());
  assert.ok(!D.DECOR.has(D.dkey(0, 0, 4, 0)));
  // paintings refuse floors, stands need floors
  g.player.inv[0] = { id: B.painting, n: 1 };
  ITEMS[B.painting].onUse({ game: g, hit: hitOn(w, -1, 0, 3, [0, 1, 0]), stack: g.player.inv[0] });
  assert.equal(g.player.inv[0].n, 1);
});

test('decor: trapdoor and gate toggle in the world; holding one places it', () => {
  D.attachBehaviours();
  const w = FakeWorld.flat(B.stone, 0), { g } = fakeGame(w);
  g.player.inv[0] = { id: B.oak_fence_gate_00, n: 1 }; g.player.yaw = Math.PI / 2;   // looking along -x
  BLOCKS[B.oak_fence_gate_00].onUse({ game: g, hit: hitOn(w, 3, 0, 3, [0, 1, 0]), stack: g.player.inv[0] });
  const gid = w.get(3, 1, 3); assert.equal(BLOCKS[gid].gate.axis, 1);
  BLOCKS[gid].onUse({ x: 3, y: 1, z: 3, game: g }); assert.equal(BLOCKS[w.get(3, 1, 3)].gate.open, 1);
  w.set(5, 1, 5, B.oak_trapdoor);
  BLOCKS[B.oak_trapdoor].onUse({ x: 5, y: 1, z: 5, game: g }); assert.equal(BLOCKS[w.get(5, 1, 5)].trapdoor.open, 1);
});

test('brush: four strokes turn loose gravel into gravel and give relic loot', () => {
  D.attachBehaviours();
  const w = FakeWorld.flat(B.stone, 0), { g, drops } = fakeGame(w);
  w.set(2, 0, 2, B.loose_gravel); g.player.inv[0] = { id: B.brush, n: 1, dmg: 0 };
  for (let i = 0; i < D.BRUSH_STROKES; i++) ITEMS[B.brush].onUse({ game: g, hit: hitOn(w, 2, 0, 2, [0, 1, 0]), stack: g.player.inv[0] });
  assert.equal(w.get(2, 0, 2), B.gravel); assert.equal(drops.length, 1);
  assert.equal(drops[0].id, D.brushLoot(7, 2, 0, 2));
  const counts = {}; for (let i = 0; i < 4000; i++) { const id = D.brushLoot(1, i, -i * 3, i * 7); counts[id] = (counts[id] || 0) + 1; }
  assert.ok(counts[B.potsherd] / 4000 > 0.3 && counts[B.potsherd] / 4000 < 0.5, 'potsherd share ' + counts[B.potsherd]);
});

test('banners and loom layers, disc tunes', () => {
  let b = D.applyLayer(null, 'fill', 'blue'); assert.equal(b.base, 'blue'); assert.equal(b.layers.length, 0);
  for (let i = 0; i < D.MAX_LAYERS; i++) b = D.applyLayer(b, 'stripe_v', 'red');
  assert.equal(D.applyLayer(b, 'cross', 'red'), null);
  const px = D.bannerPixels({ base: 'white', layers: [['half_top', 'black']] }, 10, 20);
  assert.equal(px[0], 'black'); assert.equal(px[199], 'white');
  assert.equal(D.applyLayer(b, 'nope', 'red'), null);
  const t1 = D.discTune(2), t2 = D.discTune(2); assert.deepEqual(t1, t2); assert.notDeepEqual(D.discTune(1).notes, t1.notes);
  assert.ok(t1.notes.every(([, f]) => f > 50 && f < 2000));
});

test('death: keepInventory on keeps all; off drops every stack and min(7*level,100) XP', () => {
  const rules = new RU.Rules();
  const p = { mode: 'survival', level: 30, xp: 5, inv: [{ id: 1, n: 3 }, null, { id: B.bread, n: 2 }], armor: [{ id: 1200, n: 1 }, null, null, null], offhand: [{ id: 5, n: 1 }] };
  assert.equal(rules.get('keepInventory'), true);
  assert.deepEqual(RU.deathOutcome(p, rules), { keep: true, drops: [], xp: 0 });
  rules.set('keepInventory', 'false');
  const out = RU.deathOutcome(p, rules);
  assert.equal(out.drops.length, 4); assert.equal(out.xp, 100);
  RU.applyDeath(p, out); assert.ok(p.inv.every(s => !s) && p.armor.every(s => !s) && !p.offhand[0]); assert.equal(p.level, 0);
  assert.equal(RU.deathOutcome({ ...p, level: 3, inv: [], armor: [], offhand: [] }, rules).xp, 21);
  assert.equal(RU.deathOutcome({ ...p, mode: 'creative' }, rules).keep, true);
  // rules round trip, hardcore locks hard
  rules.hardcore = true; assert.ok(rules.setDifficulty('easy')); assert.equal(rules.difficulty, 'hard');
  const r2 = new RU.Rules(); r2.load(rules.serialize()); assert.equal(r2.get('keepInventory'), false); assert.equal(r2.hardcore, true);
  assert.equal(r2.set('nope', true), false);
});

test('difficulty and modes', () => {
  assert.equal(RU.scaleMobDamage(6, 'peaceful'), 0); assert.equal(RU.scaleMobDamage(6, 'easy'), 4); assert.equal(RU.scaleMobDamage(1, 'easy'), 1);
  assert.equal(RU.scaleMobDamage(6, 'normal'), 6); assert.equal(RU.scaleMobDamage(6, 'hard'), 9);
  assert.equal(RU.starveFloor('easy'), 10); assert.equal(RU.starveFloor('hard'), 0);
  assert.ok(RU.modeAllows('survival', 'break')); assert.ok(!RU.modeAllows('adventure', 'break')); assert.ok(RU.modeAllows('adventure', 'use'));
  assert.ok(!RU.modeAllows('spectator', 'use')); assert.ok(RU.modeAllows('spectator', 'look'));
});

test('XP orbs: split, merge, drift, pickup cadence, despawn', () => {
  const s = XO.splitXp(100); assert.equal(s.reduce((a, b) => a + b, 0), 100); assert.deepEqual(s, [73, 17, 7, 3]);
  assert.deepEqual(XO.splitXp(0), []);
  const rnd = () => 0.5;
  let orbs = [XO.makeOrb(0, 5, 0, 3, rnd), XO.makeOrb(0.2, 5.1, 0.1, 7, rnd), XO.makeOrb(5, 5, 5, 1, rnd)];
  orbs = XO.mergeOrbs(orbs); assert.equal(orbs.length, 2); assert.equal(orbs[0].value, 10);
  // drift toward a player 6 blocks away on a floor at y=0
  const solid = (x, y) => y <= 0, o = XO.makeOrb(6, 1, 0, 5, rnd); let got = 0;
  const col = { pos: { x: 0, y: 1, z: 0 }, addXp: v => (got += v), pickCd: 0 };
  let list = [o];
  for (let t = 0; t < 400 && list.length; t++) list = XO.tickOrbs(list, col, solid);
  assert.equal(got, 5, 'picked up');
  // two orbs at the player: one per PICK_DELAY ticks
  list = [XO.makeOrb(0, 1.5, 0, 1, rnd), XO.makeOrb(0, 1.5, 0, 1, rnd)]; got = 0; col.pickCd = 0;
  list = XO.tickOrbs(list, col, solid); assert.equal(got, 1);
  list = XO.tickOrbs(list, col, solid); assert.equal(got, 1);
  for (let t = 0; t < 3; t++) list = XO.tickOrbs(list, col, solid); assert.equal(got, 2);
  // far orbs despawn
  list = [XO.makeOrb(100, 1, 100, 1, rnd)]; for (let t = 0; t <= XO.LIFE; t++) list = XO.tickOrbs(list, { pos: { x: 0, y: 1, z: 0 }, addXp() {}, pickCd: 0 }, solid);
  assert.equal(list.length, 0);
  // mending-style hooks take their share first
  XO.PICKUP_HOOKS.push((g, v) => v - 1); got = 0; XO.tickOrbs([XO.makeOrb(0, 1.5, 0, 4, rnd)], { pos: { x: 0, y: 1, z: 0 }, addXp: v => (got += v), pickCd: 0 }, solid); XO.PICKUP_HOOKS.pop();
  assert.equal(got, 3);
});

test('commands: /fill and /setblock work at any height, /locate finds the nearest', () => {
  const w = new FakeWorld();
  assert.equal(RU.fillBox(w, [0, -5000, 0], [2, -4998, 2], B.stone), 27); assert.equal(w.get(1, -4999, 1), B.stone);
  assert.equal(RU.fillBox(w, [0, 9000, 0], [4, 9004, 4], B.glass, 'hollow'), 125); assert.equal(w.get(2, 9002, 2), 0); assert.equal(w.get(0, 9002, 2), B.glass);
  assert.equal(RU.fillBox(w, [0, 0, 0], [100, 100, 100], 1), -1);
  w.set(0, 1, 0, B.dirt); assert.equal(RU.fillBox(w, [0, 1, 0], [1, 1, 0], B.sand, 'keep'), 1); assert.equal(w.get(0, 1, 0), B.dirt);
  assert.equal(RU.parseCoord('~3', 10.7), 13); assert.equal(RU.parseCoord('-4', 0), -4);
  const sites = [{ type: 'ruin', x: 900, z: 0 }, { type: 'ruin', x: -300, z: 100 }, { type: 'vault', x: 10, z: 10 }];
  const near = (dim, x0, z0, x1, z1) => sites.filter(s => s.x >= x0 && s.x <= x1 && s.z >= z0 && s.z <= z1);
  assert.deepEqual(RU.locate(near, 0, 0, 0, 'ruin'), { x: -300, z: 100, y: undefined, dist: 316 });
  assert.equal(RU.locate(near, 0, 0, 0, 'tomb'), null);
  assert.equal(RU.findId('oak_planks'), B.oak_planks); assert.equal(RU.findId('oak_stairs'), B.oak_stairs_0);
});

test('options: key remap moves an action and silences the vacated key', () => {
  assert.deepEqual(RU.remapTable({}), {});
  const t = RU.remapTable({ forward: 'KeyI', jump: 'KeyW' });
  assert.equal(t.KeyI, 'KeyW'); assert.equal(t.KeyW, 'Space'); assert.equal(t.Space, null);
  assert.ok(!('KeyS' in t));
});

test('stats: travel by kind, teleports ignored, round trip', () => {
  const s = new Stats();
  s.move({ x: 3, y: 0, z: 4 }, { onGround: true }); s.move({ x: 0.3, y: 0, z: 0 }, { swim: true }); s.move({ x: 40, y: 0, z: 0 }, { onGround: true });
  s.move({ x: 0, y: -2, z: 0 }, {});
  assert.equal(s.get('walk'), 5); assert.ok(Math.abs(s.get('swim') - 0.3) < 1e-9); assert.equal(s.get('fall'), 2);
  s.bump('mined', 4); const s2 = new Stats(); s2.load(s.serialize()); assert.equal(s2.mined[4], 1); assert.equal(s2.get('walk'), 5);
});
