// Slow part of aura.test.mjs (npm run test:slow): the 22 s growth simulation and the per-tick budget (timing asserts belong on an idle machine).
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







test('life attracts life: a garden grows healthy plants, a dark shrine withered ones, caps hold, buildings stay clear', () => {
  const S0 = lifeSets();
  const grow = (build, steps = 4000, seed = 5) => {
    const w = S.flatWorld(); build(w); const A = new AuraField(w), st = freshLifeState(), rng = mulberry(seed), placed = [];
    w.blockListeners.push((x, y, z, old, b) => A.invalidate(x, y, z, old, b));
    for (let i = 0; i < steps; i++) { A.now = i * 20; placed.push(...lifeStep(w, A, 0.5, Y, 0.5, rng, st, i * 20, 1)); }
    return { w, placed, st };
  };
  const g = grow(w => S.garden(w, 0, 0));
  const plants = g.placed.filter(p => p[3] !== B.grass);
  const healthy = plants.filter(p => S0.healthyKeys.has(p[3])).length, withered = plants.filter(p => S0.witheredKeys.has(p[3])).length;
  console.log('garden growth:', plants.length, 'plants (healthy', healthy, 'withered', withered, ')');
  assert.ok(plants.length >= 5, 'a garden grows');
  assert.ok(healthy >= plants.length * 0.8 && withered === 0, 'healthy kinds');
  // the dark shrine with a little life around it grows withered, thorny, ashen kinds
  const d = grow(w => { S.garden(w, 0, 0, 2); S.boneShrine(w, 0, 0); w.set(0, Y, 0, B.spawner_cage); });
  const dp = d.placed.filter(p => p[3] !== B.grass), dw = dp.filter(p => S0.witheredKeys.has(p[3])).length;
  console.log('dark shrine growth:', dp.length, 'plants, withered', dw);
  assert.ok(dp.length >= 3 && dw >= dp.length * 0.6, 'withered species');
  // caps: no area passes its cap, the local density saturates
  const big = grow(w => { for (let i = -6; i <= 6; i += 6) for (let j = -6; j <= 6; j += 6) S.garden(w, i, j); }, 10000, 9);
  const per = new Map(); for (const p of big.placed) { const k = (p[0] >> 4) + ',' + (p[2] >> 4); per.set(k, (per.get(k) || 0) + 1); }
  const recovered = Math.floor(10000 * 20 / LIFE.RECOVER);   // the cap slowly recovers: one plant per RECOVER ticks
  for (const [k, n] of per) assert.ok(n <= LIFE.AREA_CAP + recovered, k + ' ' + n);
  for (const [k, a] of big.st.areas) assert.ok(a.n <= LIFE.AREA_CAP, k);
  // nothing inside a building, nothing on its floor
  const h = grow(w => { S.room(w, 0, 0); for (const [x, z] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) w.set(x, Y, z, B.flower_pot); S.garden(w, 0, 12); }, 6000);
  for (const p of h.placed) assert.ok(!(Math.abs(p[0]) <= 3 && Math.abs(p[2]) <= 3), 'never inside the house ' + p);
  // deterministic and saved
  const g2 = grow(w => S.garden(w, 0, 0)); assert.deepEqual(g2.placed, g.placed);
  assert.deepEqual(saveLife(loadLife(JSON.parse(JSON.stringify(saveLife(g.st))))), saveLife(g.st));
});


test('perf: the aura system stays inside 0.3 ms per tick on average around a furnished village', () => {
  const w = S.flatWorld();
  for (let i = -24; i <= 24; i += 12) for (let j = -24; j <= 24; j += 12) { S.room(w, i, j); S.cozy(w, i, j); S.garden(w, i + 6, j + 6, 2); }
  const game = fakeGame(w, { systems: [AU.AuraSystem] }); game.blockEntities = new Map();
  for (let i = 0; i < 40; i++) game.blockEntities.set(`0:${i - 20},${Y},${(i * 7) % 30 - 15}`, { type: 'chest', items: [{ id: B.iron_sword, n: 1, dmg: 0 }, null] });
  game.player = { pos: { x: 0.5, y: Y, z: 0.5 }, held: () => null, onGround: true };
  game.run(5);   // warm the caches
  const t0 = performance.now(), N = 2000;
  for (let i = 0; i < N; i++) { if (i % 50 === 0) game.player.pos.x = ((i / 50) % 30) - 15; game.run(1); }
  const ms = (performance.now() - t0) / N;
  const q0 = performance.now(); let n = 0; for (let x = -30; x < 30; x += 4) for (let z = -30; z < 30; z += 4) { game.aura.at(x, Y, z); n++; }
  console.log('aura perf:', ms.toFixed(4), 'ms/tick avg;', ((performance.now() - q0) / n).toFixed(4), 'ms/warm query;', JSON.stringify(game.aura.stats));
  assert.ok(ms < 0.3, ms + ' ms');
  // save / load of the system (the field cache itself rebuilds)
  const saved = JSON.parse(JSON.stringify(AU.AuraSystem.save()));
  AU.AuraSystem.load(saved); assert.deepEqual(JSON.parse(JSON.stringify(AU.AuraSystem.save())).life, saved.life);
});

