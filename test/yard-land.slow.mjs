// Farmsteads on the real land of three worlds (review 2026-12-03: stilt houses on rising ground left their paths starting
// from a front step no one could reach, a gravel step over air, a shed door cut out of its own apron; steep crofts got no
// field). Every homestead and burned farmstead nearest the origin of seeds 42, 1234 and 99991, as a new world places
// them: the same checks as test/yard.test.mjs, none may fail; nearly all get a yard and most a field.
import test from 'node:test';
import assert from 'node:assert/strict';
import { check, landHomesteads } from './yard-check.mjs';

test('real land, three worlds, 81 farmsteads: nothing floats, every gate, door and lane reached on foot', { timeout: 900000 }, async () => {
  let n = 0, none = 0, fields = 0; const fails = [];
  for (const seed of [42, 1234, 99991]) {
    const { T, sites } = await landHomesteads(seed, 27);
    for (const s of sites) {
      n++;
      try { const r = check(T, s.id, { site: s, t: 'seed' + seed + '@' + s.x + ',' + s.z, living: s.living, kind: s.kind }); if (!r.mods.length) none++; if (r.mods.includes('field')) fields++; }
      catch (e) { fails.push(e.message.split('\n')[0]); }
    }
  }
  console.log(`  ${n} farmsteads: ${fails.length} failed, ${none} without a yard (cliffs and ravines), ${fields} with a field`);
  assert.deepEqual(fails, []);
  assert.ok(n >= 75, 'farmsteads found: ' + n);
  assert.ok(none <= n * 0.08, `a yard round nearly every home: ${n - none}/${n}`);
  assert.ok(fields >= n * 0.85, `a field at most: ${fields}/${n}`);
});
