// Rooms with a purpose on the real land of three worlds (siteRules 5): every homestead and burned farmstead nearest the
// origin of seeds 42, 1234 and 99991: every room of the house reached from its front door, a bed for everyone, fire, table,
// light and store (no failure allowed); the yard's own checks (nothing floats, every way in walked to); on difficult ground
// most lived-in farms still get water, fuel, food growing and a privy or compost (a terrace cut into the slope where needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { check, build, landHomesteads } from './yard-check.mjs';
import { checkHouse } from './rooms-check.mjs';

test('real land, three worlds: rooms reached and needs met in every farmstead house; yards on difficult ground', { timeout: 900000 }, async () => {
  let n = 0, living = 0, met = 0, none = 0; const fails = [];
  for (const seed of [42, 1234, 99991]) {
    const { T, sites } = await landHomesteads(seed, 27);
    for (const s of sites) {
      n++; const o = { site: s, t: 'seed' + seed + '@' + s.x + ',' + s.z, living: s.living, kind: s.kind, rules: 5 };
      try { const r = check(T, s.id, o); if (!r.mods.length) none++; } catch (e) { fails.push(e.message.split('\n')[0]); }
      const { plan, sink, yard } = build(T, s.id, o);
      for (const d of plan.dwellings) if (d.household) try { checkHouse(d, sink, plan, o.t); } catch (e) { fails.push(e.message.split('\n')[0]); }
      if (yard && yard.o.living && s.kind !== 'burned_farmstead') { living++; if (['water', 'heat', 'grow', 'waste'].every(k => yard.serves[k])) met++; }
    }
  }
  console.log(`  ${n} farmsteads: ${fails.length} failed, ${none} without a yard; ${met}/${living} lived-in farms with every need of the yard met`);
  assert.deepEqual(fails, []);
  assert.ok(n >= 75 && none <= 2, `a yard round nearly every home: ${n - none}/${n}`);
  assert.ok(met >= living * 0.85, `the yard's needs on real land: ${met}/${living}`);
});
