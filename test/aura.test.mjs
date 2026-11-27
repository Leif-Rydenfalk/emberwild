// Home aura: block emanations, the area field (open areas work, enclosure only boosts), enchanting tilt that is
// exactly classic at a neutral field, bounded whispers, life attracts life, the Athanor, perf, determinism and
// save/load. node --test test/aura.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from './aura-scenes.mjs';
import { fakeGame } from './fakeworld.mjs';
import { ITEMS } from '../src/blocks.js';
import { mulberry } from '../src/noise.js';
import { AuraField, NEUTRAL_FIELD } from '../src/magic/field.js';
import { emanationAspects, powerOf } from '../src/magic/emanation.js';
import { CAP_EACH, CAP_SUM, addWhisper, whisperFactors } from '../src/magic/whisper.js';
import { ELIXIR_BY_KIND, ATHANOR, elixirKind } from '../src/magic/elixirs.js';
import { lifeStep, freshLifeState, lifeSets, LIFE, saveLife, loadLife } from '../src/magic/life.js';
import * as AU from '../src/magic/aura.js';
import * as EN from '../src/enchant.js';
import { statDef } from '../src/matstats.js';
import { Effects } from '../src/effects.js';
import { spawnMul } from '../src/spawns.js';
import { craftResult, RECIPES } from '../src/recipes.js';
import * as R from '../src/recipes.js';

const B = S.B, Y = S.G0 + 1;
const fieldOf = (build, opts) => { const w = S.flatWorld(); const at = build(w) || [0, Y, 0]; return new AuraField(w, opts).at(...at); };
const cozyRoom = w => { const c = S.room(w, 0, 0); S.cozy(w, 0, 0); return c; };
const boneRoom = w => { const c = S.room(w, 0, 0, { wall: B.cobblestone, floor: B.cobblestone, roof: B.cobblestone }); S.boneShrine(w, 0, 0); return c; };

test('emanations: terrain is silent, homes speak (books lore, fire warmth, beds comfort, bones dark, gold luck)', () => {
  // terrain keeps only a faint trace (every block does something) and the field skips it
  for (const n of ['stone', 'dirt', 'grass', 'sand', 'cobblestone', 'water']) if (B[n] !== undefined) { const a = emanationAspects(B[n]); assert.ok(Object.values(a).reduce((x, y) => x + y, 0) <= 3e-4, n); }
  const e = n => emanationAspects(B[n]);
  assert.ok(e('bookshelf').lore >= 0.3); assert.ok(e('candle').warmth >= 0.1 && e('candle').light > 0);
  assert.ok(e('bed').comfort >= 0.4); assert.ok(e('red_wool').comfort > 0.05);
  assert.ok(e('ancient_bone_block').dark >= 0.3 && e('spawner_cage').dark >= 1);
  assert.ok(e('gold_block').luck >= 0.3 && e('iron_block').ward > 0.1 && e('flower_pot').life > 0);
  assert.ok(e('lumen_block').light >= 0.2);
  // wealth: precious blocks lend power, terrain none
  assert.ok(powerOf(B.embersteel_block) >= powerOf(B.skycrystal_block) && powerOf(B.skycrystal_block) > powerOf(B.gold_block) && powerOf(B.gold_block) > powerOf(B.quartz_block));
  assert.equal(powerOf(B.stone), 0); assert.equal(powerOf(B.grass), 0);
});

test('field: open ground is neutral; a cozy lit room is good, a bone room dark; open areas work, enclosure only boosts', () => {
  const open = fieldOf(() => null);
  assert.equal(open.mag, 0); assert.equal(open, NEUTRAL_FIELD);
  const cozy = fieldOf(cozyRoom), bone = fieldOf(boneRoom);
  console.log('aura fields:', JSON.stringify({ cozy: [cozy.good, cozy.dark, cozy.enclosure, cozy.lit, cozy.dominant], bone: [bone.good, bone.dark, bone.enclosure, bone.dominant] }));
  assert.ok(cozy.good > 0.8 && cozy.dark === 0 && cozy.enclosure === 1 && cozy.lit > 0.5, 'cozy');
  assert.ok(bone.dark > 0.7 && bone.good < 0.1 && bone.dominant === 'dark', 'bone');
  assert.ok(cozy.asp.lore > 0.5 && cozy.asp.warmth > 0.5 && cozy.asp.comfort > 0.5);
  // the same build in the open still makes a real field; enclosed it is stronger (never gated)
  const gardenOpen = fieldOf(w => { S.garden(w, 0, 0); });
  const gardenRoofed = fieldOf(w => { S.room(w, 0, 0, { floor: B.grass }); S.garden(w, 0, 0, 2); return [0, Y, 0]; });
  const gardenOpen2 = fieldOf(w => { S.garden(w, 0, 0, 2); });
  console.log('garden open / enclosed:', gardenOpen2.good, gardenRoofed.good, 'life', gardenOpen2.life, gardenRoofed.life);
  assert.ok(gardenOpen.life > 0.3 && gardenOpen.good > 0.2 && gardenOpen.enclosure === 0, 'open garden produces a field');
  assert.ok(gardenRoofed.enclosure === 1 && gardenRoofed.good > gardenOpen2.good, 'enclosed is stronger');
  const cozyOpen = fieldOf(w => { S.cozy(w, 0, 0); });
  assert.ok(cozyOpen.good > 0.5 && cozyOpen.good < cozy.good, 'furnishings in the open still radiate, the closed room more');
  // fields blend smoothly with distance, no hard edge at the wall
  const w = S.flatWorld(); S.cozy(w, 0, 0); const A = new AuraField(w);
  const g = [0, 4, 8, 12, 16].map(d => A.at(d, Y, 0).good);
  for (let i = 1; i < g.length; i++) assert.ok(g[i] <= g[i - 1] + 1e-9, 'falls off with distance ' + g);
  assert.equal(g[4], 0);
});

test('field: incremental updates on block change, cache, determinism', () => {
  const w = S.flatWorld(), A = new AuraField(w);
  const before = A.at(0, Y, 0); assert.equal(before.mag, 0);
  w.set(1, Y, 0, B.bookshelf); A.invalidate(1, Y, 0, 0, B.bookshelf);
  const after = A.at(0, Y, 0); assert.ok(after.asp.lore > 0.1, 'a new bookshelf is felt at once');
  assert.equal(A.at(0, Y, 0), after, 'cached');
  w.set(1, Y, 0, 0); A.invalidate(1, Y, 0, B.bookshelf, 0);
  assert.equal(A.at(0, Y, 0).mag, 0, 'and gone when it is mined');
  // two identical worlds give identical fields; a rebuilt cache gives the same numbers
  const a = fieldOf(cozyRoom), b = fieldOf(cozyRoom); assert.deepEqual(a, b);
  const w2 = S.flatWorld(); const at = cozyRoom(w2); const F2 = new AuraField(w2); const x = F2.at(...at); F2.clear(); assert.deepEqual(F2.at(...at), x);
});

test('enchanting: a neutral field is exactly classic; places tilt the offers as intended', () => {
  const open = fieldOf(() => null);
  for (const n of ['iron_sword', 'iron_pickaxe', 'iron_chestplate', 'book', 'bow'])
    for (let s = 0; s < 300; s++) for (const sh of [0, 8, 15]) {
      const classic = EN.rollEnchants(B[n], sh, s * 31 + 7);
      assert.deepEqual(EN.rollEnchants(B[n], sh, s * 31 + 7, null), classic);
      assert.deepEqual(EN.rollEnchants(B[n], sh, s * 31 + 7, open), classic, 'open world = classic');
    }
  const F = { neutral: null, cozy: fieldOf(cozyRoom), bone: fieldOf(boneRoom), both: fieldOf(w => { const c = cozyRoom(w); S.boneShrine(w, 0, 0); return c; }),
    wealth: fieldOf(w => { S.wealthHall(w, 0, 0); S.wealthHall(w, 0, 1); S.wealthHall(w, 1, 0); }) };
  const stats = (item, f) => {
    const cnt = {}; let n = 0, lv = 0, tw = 0, cu = 0, offers = 0;
    for (let s = 0; s < 3000; s++) for (const o of EN.rollEnchants(B[item], 15, s * 7919 + 1, f)) { offers++; if (o.twinned) tw++; if (o.cursed) cu++; for (const e of o.list) { cnt[e.key] = (cnt[e.key] || 0) + 1; n++; lv += e.lvl; } }
    const share = k => (cnt[k] || 0) / n;
    return { share, avg: lv / n, tw: tw / offers, cu: cu / offers };
  };
  const sw = Object.fromEntries(Object.entries(F).map(([k, f]) => [k, stats('iron_sword', f)]));
  const curses = s => s.share('fading') + s.share('clinging');
  console.log('enchant shifts (iron sword, 15 shelves):', JSON.stringify(Object.fromEntries(Object.entries(sw).map(([k, s]) => [k, {
    endurance: +s.share('endurance').toFixed(3), keen: +s.share('keen').toFixed(3), curses: +curses(s).toFixed(3), avgLvl: +s.avg.toFixed(2), twinned: +s.tw.toFixed(3), cursed: +s.cu.toFixed(3) }]))));
  assert.ok(sw.cozy.share('endurance') > sw.neutral.share('endurance') * 1.2, 'a warm library tilts toward endurance');
  assert.equal(curses(sw.neutral), 0); assert.equal(curses(sw.cozy), 0);
  assert.ok(curses(sw.bone) > 0.05 && sw.bone.cu < 0.3, 'a bone shrine brings curses (bounded)');
  assert.ok(sw.bone.share('chitinbane') > sw.neutral.share('chitinbane'), 'and dark damage');
  assert.ok(sw.both.tw > 0.01 && sw.both.tw < 0.15, 'twinned offers are rare and need light and dark together');
  assert.equal(sw.cozy.tw, 0); assert.equal(sw.bone.tw, 0);
  assert.ok(sw.wealth.avg > sw.neutral.avg + 0.1, 'collected wealth deepens the offers at the same cost');
  // twinned offers carry a treasure enchantment and stay within each enchantment's max
  for (let s = 0; s < 2000; s++) for (const o of EN.rollEnchants(B.iron_sword, 15, s, F.both)) for (const e of o.list) assert.ok(e.lvl <= EN.ENCH_BY_KEY[e.key].max);
  // costs and levels shown stay classic (only what is behind them changes)
  for (let s = 0; s < 200; s++) assert.deepEqual(EN.rollEnchants(B.iron_sword, 15, s, F.wealth).map(o => [o.slot, o.level, o.cost]), EN.rollEnchants(B.iron_sword, 15, s).map(o => [o.slot, o.level, o.cost]));
});

test('whispers: bounded accrual, a few percent at most, crafting, resting and elixirs at the anvil', () => {
  const cozy = fieldOf(cozyRoom);
  const st = { id: B.iron_pickaxe, n: 1, dmg: 0 };
  for (let i = 0; i < 20000; i++) AU.imbue(st, cozy, AU.AURA.REST);
  let sum = 0; for (const k in st.ess.a) { assert.ok(st.ess.a[k] <= CAP_EACH + 1e-9, k); sum += st.ess.a[k]; }
  assert.ok(sum <= CAP_SUM + 1e-9 && sum > CAP_SUM * 0.5, 'fills, never passes the caps ' + sum);
  const d = ITEMS[B.iron_pickaxe], v = statDef(st);
  assert.ok(v.durability >= d.durability && v.durability <= Math.floor(d.durability * 1.04), 'durability within a few percent ' + v.durability + '/' + d.durability);
  const f = whisperFactors(st.ess.a); for (const k in f) assert.ok(f[k] >= 0.98 && f[k] <= 1.04, k);
  // a neutral place leaves nothing; stackables never whisper (they keep stacking)
  const plain = { id: B.iron_pickaxe, n: 1 }; assert.equal(AU.imbue(plain, NEUTRAL_FIELD, 1), false); assert.equal(plain.ess, undefined);
  assert.equal(AU.imbue({ id: B.bread ?? B.apple, n: 5 }, cozy, 1), false);
  // the anvil works an elixir into gear: bounded, costs a little, needs gear
  const e = ELIXIR_BY_KIND.life, sword = { id: B.iron_sword, n: 1, dmg: 0 };
  const r = EN.anvilCombine(sword, { id: e.item, n: 3 });
  assert.ok(r && r.use === 1 && r.cost >= 3 && r.result.ess.a.life > 0);
  let cur = sword; for (let i = 0; i < 30; i++) { const x = EN.anvilCombine(cur, { id: e.item, n: 1 }, undefined, true); if (!x) break; cur = x.result; }
  assert.ok(cur.ess.a.life <= CAP_EACH && cur.ess.a.mend <= CAP_EACH);
  assert.equal(EN.anvilCombine({ id: B.stick, n: 1 }, { id: e.item, n: 1 }), null);
});

test('effects, sleep and spawning: small and hidden, classic at a neutral place', () => {
  const w = S.flatWorld(); const at = cozyRoom(w);
  const game = fakeGame(w, { systems: [AU.AuraSystem] }); game.blockEntities = new Map();
  game.player = { pos: { x: at[0] + 0.5, y: at[1], z: at[2] + 0.5 }, held: () => null, fx: null, spawn: { bed: [-2, Y, 1] } };
  game.player.fx = new Effects(game.player);
  game.run(1);
  game.player.fx.add('mend', 1, 1000);
  const t = game.player.fx.on.mend.t; assert.ok(t > 1000 && t <= 1120, 'a little longer at home ' + t);
  const out = { pos: { x: 200.5, y: Y, z: 0.5 } }; out.fx = new Effects(out); out.fx.add('mend', 1, 1000); assert.equal(out.fx.on.mend.t, 1000, 'classic outside');
  out.fx.add('poison', 1, 300); assert.equal(out.fx.on.poison.t, 300);
  assert.ok(AU.restedTicks(game.aura.at(-2, Y + 1, 1)) > 100, 'a cozy bed rests you');
  assert.equal(AU.restedTicks(NEUTRAL_FIELD), 0);
  // spawns: a good field suppresses, a dark one draws, neutral is 1 (classic)
  assert.equal(spawnMul(game, 300, Y, 0), 1);
  const good = spawnMul(game, at[0], at[1], at[2]); assert.ok(good < 0.6 && good >= 0.25, 'home ' + good);
  const wb = S.flatWorld(); const bat = boneRoom(wb); const gb = fakeGame(wb, { systems: [AU.AuraSystem] }); gb.player = { pos: { x: 0, y: Y, z: 0 } }; gb.run(1);
  const dark = spawnMul(gb, ...bat); assert.ok(dark > 1.2 && dark <= 1.6, 'shrine ' + dark);
});


test('Athanor: power accounting, elixir kind by what the area is made of, slow and capped collection', () => {
  const kindOf = build => elixirKind(fieldOf(build));
  assert.equal(kindOf(w => { S.wealthHall(w, 0, 0); S.wealthHall(w, 1, 1); }), 'splendour');
  assert.equal(kindOf(boneRoom), 'death');
  assert.equal(kindOf(w => { S.garden(w, 0, 0); }), 'life');
  assert.equal(kindOf(w => { for (let i = -2; i <= 2; i++) { w.set(i, Y, -2, B.bookshelf); w.set(i, Y + 1, -2, B.bookshelf); w.set(i, Y, 2, B.bookshelf); } }), 'lore');
  assert.equal(kindOf(() => null), null);
  // collection: a rich hall fills a flask slowly; a poor place never; the drain recovers and never touches the field
  const w = S.flatWorld(); S.wealthHall(w, 0, 0); S.wealthHall(w, 1, 1); S.wealthHall(w, -1, 1); const A = new AuraField(w);
  const be = { slots: [{ id: B.glass_flask, n: 1 }, { id: B.glass_flask, n: 1 }, null, null], charge: 0 };
  let steps = 0, made = [];
  while (steps < 2000 && made.length < 2) { const k = AU.athanorStep(A, be, 0, Y, 0); if (k) made.push([k, steps]); steps++; }
  console.log('athanor: elixirs', JSON.stringify(made), 'per 100-tick steps; field power', A.at(0, Y + 1, 0).power);
  assert.equal(made.length, 2); assert.ok(made[0][1] >= 10, 'slow: at least 1000 ticks for the first');
  assert.ok(made[1][1] - made[0][1] > made[0][1], 'the drain slows the next one');
  assert.ok(be.slots[0].id === ELIXIR_BY_KIND.splendour.item);
  assert.ok(A.drainAt(0, Y, 0) > 0); for (let i = 0; i < 2000; i++) A.recover(); assert.equal(A.drainAt(0, Y, 0), 0, 'recovers');
  const poor = { slots: [{ id: B.glass_flask, n: 1 }], charge: 0 }, P = new AuraField(S.flatWorld());
  for (let i = 0; i < 5000; i++) assert.equal(AU.athanorStep(P, poor, 0, Y, 0), null);
  // a set-down flask radiates its kind; the recipe is classic-like
  assert.ok(emanationAspects(ELIXIR_BY_KIND.life.set).life > 0);
  AU.addAuraRecipes(R);
  const rec = RECIPES.find(r => r.out === B.athanor); assert.ok(rec, 'athanor recipe');
});


test('crafting in a strong place leaves a whisper; vanilla crafting elsewhere is unchanged', () => {
  R.finalizeRecipes(true);
  const w = S.flatWorld(); const at = cozyRoom(w);
  const game = fakeGame(w, { systems: [AU.AuraSystem] }); game.blockEntities = new Map();
  game.player = { pos: { x: at[0] + 0.5, y: at[1], z: at[2] + 0.5 }, held: () => null };
  game.run(1);
  const grid = [B.iron_ingot, B.iron_ingot, B.iron_ingot, 0, B.stick, 0, 0, B.stick, 0].map(id => id ? { id, n: 1 } : null);
  const home = craftResult(grid, 3); assert.ok(home.ess?.a && Object.keys(home.ess.a).length > 0, 'made at home');
  game.player.pos.x = 400; game.run(1);
  const away = craftResult(grid, 3); assert.equal(away.ess, undefined, 'made in the wild: classic');
});
