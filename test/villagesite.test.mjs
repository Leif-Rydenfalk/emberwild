// a village is never sunk in a ravine or cut into a cliff (Leif v0.53.59) in worlds made since (meta.siteRules); worlds
// made before keep the villages they had
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldGen } from '../src/worldgen.js';
import { SITE_RULES } from '../src/siterules.js';

const sites = (v, seed) => {
  SITE_RULES.v = v;
  const g = new WorldGen(seed), out = [];
  for (let gx = -6; gx < 6; gx++) for (let gz = -6; gz < 6; gz++) for (const s of [g.st._site_spec('village', gx, gz), g.st._site_settlement(gx, gz)]) if (s) out.push(s);
  const bad = out.filter(s => !Number.isFinite(g.st.siteRough(s.x, s.z, s.y))).length;
  SITE_RULES.v = 0;
  return { n: out.length, bad, at: out.map(s => s.x + ',' + s.z).join(' ') };
};

test('new worlds: both village kinds avoid ravines and cliffs, and stay common; old worlds keep the old choice', () => {
  for (const seed of [42, 7]) {
    const now = sites(1, seed), old = sites(0, seed);
    assert.equal(now.bad, 0, `seed ${seed}`);
    assert.ok(now.n >= 40, `seed ${seed}: only ${now.n} villages`);
    assert.ok(old.bad > 0 && old.at !== now.at, 'the old rule is still there for old worlds');
  }
});
