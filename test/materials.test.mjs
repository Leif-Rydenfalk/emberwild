// Materials: tags on every block and item, recipes that take any member of a tag, crafted gear that carries
// its material (stats within +-10% of the classic tier), stone family sets, migration of old stacks.
// node --test test/materials.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/recipes.js';
import { ITEMS, BLOCKS, BY_NAME as B } from '../src/blocks.js';
import { FAMILIES, FLOWERS } from '../src/flora.js';
import * as M from '../src/materials.js';
import { TOOL_TIERS, TOOL_DAMAGE, ARMOR, armorDurability } from '../src/balance.js';
import { cuts } from '../src/stonecut.js';
import { enchantability, rollEnchants, anvilCombine, grind } from '../src/enchant.js';

R.finalizeRecipes(true);
M.setMaterialVariance(true);   // the advanced round's material stats (off in the game until then); one test below checks off
const g3 = rows => [0, 1, 2].flatMap(y => [0, 1, 2].map(x => rows[y]?.[x] || 0));
const match = rows => R.matchRecipe(g3(rows), 3);
const craft = rows => R.craftResult(g3(rows).map(id => id ? { id, n: 1 } : null), 3);
const name = id => ITEMS[id]?.name;
const S = B.stick;
const PAT = { pickaxe: m => [[m, m, m], [0, S, 0], [0, S, 0]], axe: m => [[m, m], [m, S], [0, S]], shovel: m => [[m], [S], [S]], sword: m => [[m], [m], [S]], hoe: m => [[m, m], [0, S], [0, S]] };
const woods = () => M.tag('log').filter(l => R.matchRecipe([l, 0, 0, 0], 2)).map(l => [l, R.matchRecipe([l, 0, 0, 0], 2).out]);

test('tags: every block and item has at least one tag; the classic groups are complete', () => {
  const none = Object.values(ITEMS).filter(d => !M.tagsOf(d).length).map(d => d.name);
  assert.deepEqual(none, []);
  for (const f of FAMILIES) { assert.ok(M.hasTag(f.log, 'log'), f.name); assert.ok(M.hasTag(f.planks, 'planks'), f.name); assert.ok(M.hasTag(f.leaves, 'leaves'), f.name); }
  for (const n of ['oak_planks', 'birch_planks', 'pine_planks', 'cane_planks', 'charred_planks']) if (B[n] !== undefined) assert.ok(M.hasTag(B[n], 'planks'), n);
  for (const n of ['cobblestone', 'cobbled_duskstone', 'granite', 'andesite', 'gloomrock']) if (B[n] !== undefined) assert.ok(M.hasTag(B[n], 'cobble'), n);
  for (const id of Object.keys(ITEMS).map(Number)) if (/_wool$/.test(name(id))) assert.ok(M.hasTag(id, 'wool'), name(id));
  for (const f of FLOWERS) assert.ok(M.hasTag(f.id, 'flower'), f.name);
  for (const n of ['iron_ingot', 'gold_ingot', 'copper_ingot']) assert.ok(M.hasTag(B[n], 'ingot'), n);
  for (const n of ['azurite', 'skycrystal']) assert.ok(M.hasTag(B[n], 'gem'), n);
  for (const n of ['bone', 'leather', 'string', 'glass', 'sand', 'red_sand', 'clay', 'coal', 'charcoal']) assert.ok(M.tagsOf(B[n]).length > 0 && M.primaryClass(B[n]) !== 'item', n);
});

test('every wood family makes its planks, sticks, a crafting table, a chest and all five wooden tools', () => {
  const fams = woods();
  assert.ok(fams.length >= 30, 'wood families: ' + fams.length);
  for (const f of FAMILIES) assert.equal(R.matchRecipe([f.log, 0, 0, 0], 2)?.out, f.planks, f.name + ' log -> own planks');
  for (const [log, p] of fams) {
    assert.equal(R.matchRecipe([log, 0, 0, 0], 2).n, /cane_bundle$/.test(name(log)) ? 2 : 4, name(log));   // classic: a bamboo block gives 2
    assert.equal(R.matchRecipe([p, 0, p, 0], 2)?.out, S, name(p) + ' sticks');
    assert.equal(R.matchRecipe([p, p, p, p], 2)?.out, B.crafting_table, name(p) + ' table');
    assert.equal(match([[p, p, p], [p, 0, p], [p, p, p]])?.out, B.chest, name(p) + ' chest');
    for (const k in PAT) assert.equal(match(PAT[k](p))?.out, B['wooden_' + k], `${name(p)} ${k}`);
  }
});

test('recipes take mixed materials; exact recipes win over tag recipes; family shapes keep identity', () => {
  const [o, f, b] = [B.oak_planks, B.fir_planks, B.birch_planks];
  assert.equal(match([[o, f, b], [0, S, 0], [0, S, 0]])?.out, B.wooden_pickaxe, 'mixed planks pickaxe');
  const c = [B.cobblestone, B.granite, B.cobbled_duskstone, B.tuff].filter(x => x !== undefined);
  assert.equal(match([[c[0], c[1], c[2]], [0, S, 0], [0, S, 0]])?.out, B.stone_pickaxe, 'mixed cobble pickaxe');
  assert.equal(match([[c[1], c[1], c[1]], [c[2], 0, c[0]], [c[3], c[3], c[1]]])?.out, B.kiln, 'kiln from any cobble-like');
  assert.equal(match([[B.pink_wool, B.pink_wool, B.pink_wool], [f, o, B.cherry_planks]])?.out, B.pink_cot ?? B.bed, 'bed: one wool colour (classic), mixed planks');
  assert.equal(match([[b, b, b]])?.out, B.birch_slab, 'birch planks -> birch slab (exact)');
  assert.equal(match([[B.cherry_planks, B.cherry_planks, B.cherry_planks]])?.out, B.cherry_slab, 'cherry slab (family shape)');
  assert.equal(match([[B.cherry_planks, f, B.cherry_planks]])?.out, B.oak_slab, 'mixed families -> the generic shape');
  if (B.cherry_door !== undefined) assert.equal(match([[B.cherry_planks, B.cherry_planks], [B.cherry_planks, B.cherry_planks], [B.cherry_planks, B.cherry_planks]])?.out, B.cherry_door);
  assert.equal(match([[B.string, 0], [0, 0]].map(r => r.concat(0)).concat([[0, 0, 0]])), null, 'one string is nothing');
  assert.equal(match([[B.red_flower]])?.out, B.red_dye, 'exact dye source wins');
  for (const fl of FLOWERS) { const r = R.matchRecipe([fl.id, 0, 0, 0], 2); assert.ok(r && ITEMS[r.out]?.dye, fl.name + ' makes a dye'); }
  assert.equal(R.SMELT[B.red_sand], B.glass, 'every sand melts to glass');
});

test('matching stays cheap (tags are sets, cell count and size skip first)', () => {
  const p = B.fir_planks, grid = g3([[p, p, p], [0, S, 0], [0, S, 0]]), miss = g3([[B.dirt, B.sand, B.dirt], [B.sand, B.dirt, B.sand], [0, 0, B.dirt]]);
  R.matchRecipe(grid, 3);
  const t = performance.now(); for (let i = 0; i < 2000; i++) { R.matchRecipe(grid, 3); R.matchRecipe(miss, 3); }
  const us = (performance.now() - t) / 4000 * 1000;
  assert.ok(us < 300, 'per match ' + us.toFixed(1) + ' us');
});

test('crafted gear carries its material: references are exactly classic, every other member within +-10%', () => {
  const ref = craft(PAT.pickaxe(B.oak_planks));
  assert.deepEqual(ref.mat.f, { dur: 1, spd: 1, dmg: 1, ench: 1, tough: 0 });
  const v = M.statDef(ref);
  assert.equal(v.durability, TOOL_TIERS.wooden.durability); assert.equal(v.speed, TOOL_TIERS.wooden.speed); assert.equal(v.damage, TOOL_DAMAGE.pickaxe.wooden); assert.equal(enchantability(v), 15);
  const iron = craft(PAT.sword(B.iron_ingot)); assert.equal(M.statDef(iron).durability, 250); assert.equal(M.statDef(iron).damage, 6);
  const within = (x, base, what) => assert.ok(x >= base * 0.9 - 1e-9 && x <= base * 1.1 + 1e-9, `${what}: ${x} vs ${base}`);
  let differs = 0;
  for (const [, p] of woods()) for (const k in PAT) {
    const st = craft(PAT[k](p)), d = M.statDef(st), base = ITEMS[st.id];
    for (const f of ['dur', 'spd', 'dmg', 'ench']) within(st.mat.f[f], 1, `${name(p)} ${k} ${f}`);
    within(d.durability, base.durability, name(p) + ' durability'); within(d.speed, base.speed, name(p) + ' speed'); within(d.damage, base.damage, name(p) + ' damage');
    assert.equal(d.tier, base.tier, 'tier is never changed'); assert.equal(d.tool, base.tool);
    if (st.mat.f.dur !== 1 || st.mat.f.spd !== 1) differs++;
  }
  assert.ok(differs > 100, 'families differ a little: ' + differs);
  for (const c of M.tag('cobble')) { const st = craft(PAT.pickaxe(c)); assert.equal(st.id, B.stone_pickaxe, name(c)); within(M.statDef(st).durability, 131, name(c)); }
  // rare wood is a little better where it shows: magic families enchant better than oak
  for (const f of FAMILIES.filter(f => f.magic)) assert.ok(craft(PAT.pickaxe(f.planks)).mat.f.ench > 1, f.name);
  // a glimmerwood tool carries a whisper of light
  assert.ok(craft(PAT.pickaxe(B.glimmerwood_planks)).mat.asp.light > 0);
  // armour: points stay classic, durability within the band, toughness may rise a little
  const I = B.iron_ingot, helm = craft([[I, I, I], [I, 0, I]]);
  assert.equal(M.statDef(helm).armor.points, ARMOR.iron.points[0]); assert.equal(M.statDef(helm).durability, armorDurability('iron', 0));
});

test('quality: the hidden .m of the inputs shifts stats by at most 2%; derivation is deterministic', () => {
  const p = B.fir_planks, rows = g3(PAT.pickaxe(p));
  const st = q => R.craftResult(rows.map(id => id ? { id, n: 1, m: q } : null), 3);
  const lo = st(-0.1), mid = st(0), hi = st(0.1);
  assert.ok(hi.mat.f.dur >= mid.mat.f.dur && mid.mat.f.dur >= lo.mat.f.dur);
  assert.ok(hi.mat.f.dur - lo.mat.f.dur <= 0.04 + 1e-9);
  assert.deepEqual(st(0.05), st(0.05));
  const a = JSON.stringify(M.materialOf(B.mahogany_planks)); M.clearMaterialCache(); assert.equal(JSON.stringify(M.materialOf(B.mahogany_planks)), a);
  // every family's planks differ from oak somewhere, and oak is the reference
  const oak = M.materialOf(B.oak_planks);
  for (const f of FAMILIES) assert.notDeepEqual({ ...M.materialOf(f.planks), id: 0, name: '', family: '', aspects: {} }, { ...oak, id: 0, name: '', family: '', aspects: {} }, f.name);
});

test('migration: old gear is translated to its tier reference (classic numbers), old mat versions recomputed', () => {
  const old = { id: B.wooden_pickaxe, n: 1, dmg: 5 };
  M.migrateMaterial(old);
  assert.equal(old.mat.of, 'oak_planks'); assert.equal(old.dmg, 5); assert.equal(M.statDef(old).durability, 59);
  const v0 = { id: B.stone_axe, n: 1, mat: { v: 0, of: 'granite', q: 0, f: { dur: 2 } } };
  M.migrateMaterial(v0); assert.equal(v0.mat.v, M.MAT_VERSION); assert.ok(v0.mat.f.dur <= 1.1);
  const plain = { id: B.cobblestone, n: 3 }; M.migrateMaterial(plain); assert.deepEqual(plain, { id: B.cobblestone, n: 3 });
  assert.equal(M.statDef({ id: B.iron_pickaxe, n: 1 }), ITEMS[B.iron_pickaxe], 'no mat: the def itself');
});

test('fuel is classic: every planks and log 1.5 (imported crimson and warped woods never burn)', () => {
  assert.equal(R.FUEL[B.oak_planks], 1.5); assert.equal(R.FUEL[B.oak_log], 1.5);
  for (const id of M.tag('planks')) { const nether = /^(emberheart|glimmerwood)_/.test(name(id)); assert.equal(R.FUEL[id], nether ? undefined : 1.5, name(id)); }
  // the material factor stays available for the advanced round, within the band
  for (const id of M.tag('planks')) { const f = M.fuelFactor(id); assert.ok(f >= 0.9 && f <= 1.1); }
});

test('stone families: polished, bricks, cracked, mossy, smooth, chiseled, shapes; the stonecutter cuts each form', () => {
  const produced = new Set(R.RECIPES.map(r => r.out));
  const has = n => B[n] === undefined || produced.has(B[n]) || R.SMELT[Object.keys(R.SMELT).find(k => R.SMELT[k] === B[n])] === B[n];
  for (const n of ['polished_granite', 'polished_diorite', 'polished_andesite', 'polished_tuff', 'tuff_bricks', 'polished_duskstone', 'duskstone_bricks', 'dusk_tiles', 'mossy_cobblestone', 'mossy_stone_bricks', 'cut_sandstone', 'carved_sandstone', 'quartz_pillar', 'polished_soot_stone', 'soot_bricks', 'red_sandstone'])
    assert.ok(has(n), n + ' is craftable');
  assert.equal(match([[B.granite, B.granite], [B.granite, B.granite]])?.out, B.polished_granite);
  assert.equal(match([[B.cobblestone, B.hanging_vines]])?.out, B.mossy_cobblestone);
  if (B.cracked_stone_bricks !== undefined) assert.equal(R.SMELT[B.stone_bricks], B.cracked_stone_bricks);
  if (B.smooth_sandstone !== undefined) assert.equal(R.SMELT[B.sandstone], B.smooth_sandstone);
  // every stone form that has a slab, stairs or wall can craft it, and the stonecutter cuts it
  const missing = [];
  for (const id of M.tag('stone')) {
    const d = BLOCKS[id]; if (!d || d.hidden || d.shape !== 'cube') continue;
    const f = R.stoneForms(d.name);
    for (const k of ['slab', 'stairs', 'wall']) if (f[k] && !produced.has(B[f[k]])) missing.push(f[k]);
    if (f.slab && !cuts(id).some(c => c.out === B[f.slab] && c.n === 2) && d.name !== 'stone') missing.push('cut ' + d.name + ' -> ' + f.slab);
  }
  assert.deepEqual(missing, []);
});

test('enchanting, anvil and grindstone read the stack: material enchantability and durability', () => {
  const st = craft(PAT.pickaxe(B.glimmerwood_planks)), v = M.statDef(st);
  assert.ok(v.enchantability > 15 && v.enchantability <= 16, 'glimmerwood enchants a little better: ' + v.enchantability);
  assert.deepEqual(rollEnchants(craft(PAT.pickaxe(B.oak_planks)), 15, 7), rollEnchants(B.wooden_pickaxe, 15, 7), 'oak = classic offers');
  assert.ok(rollEnchants(st, 15, 7).length > 0);
  const dur = v.durability; assert.ok(dur > 59, 'durability ' + dur);
  const worn = { ...st, dmg: dur - 1 }, fresh = { ...st, dmg: 0 };
  const g = grind(worn, fresh); assert.equal((g.result || g).dmg, Math.max(0, dur - ((dur - worn.dmg) + dur + Math.floor(dur * 5 / 100))), 'grindstone merge uses the stack durability');
  const a = anvilCombine({ ...st, dmg: dur - 1 }, { id: B.fir_planks, n: 1 });
  assert.ok(a && a.result.dmg === dur - 1 - Math.floor(dur / 4), 'anvil repair step is a quarter of the stack durability');
  const stoneAxe = craft(PAT.axe(B.granite)); assert.ok(anvilCombine({ ...stoneAxe, dmg: 50 }, { id: B.granite, n: 1 }), 'stone tools repair with any cobble-like');
});

test('variance off (the game default now): every tool and armour of a tier is exactly classic, no material aspects', () => {
  M.setMaterialVariance(false);
  try {
    for (const p of [B.glimmerwood_planks, B.mahogany_planks, B.fir_planks]) {
      const st = craft(PAT.pickaxe(p)), v = M.statDef(st);
      assert.ok(st.mat && st.mat.of === name(p), 'the material is still recorded');
      assert.equal(v, ITEMS[B.wooden_pickaxe], 'plays the def itself');
      assert.equal(v.durability, 59); assert.equal(v.speed, TOOL_TIERS.wooden.speed); assert.equal(enchantability(v), 15);
      assert.deepEqual(M.stackAspects(st), {});
      assert.deepEqual(rollEnchants(st, 15, 3), rollEnchants(B.wooden_pickaxe, 15, 3));
    }
    const st = craft(PAT.pickaxe(B.granite)); assert.equal(M.statDef(st).durability, 131);
  } finally { M.setMaterialVariance(true); }
});
