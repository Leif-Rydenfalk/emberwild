// Farmsteads as modules (Leif 2026-12-03: "each part of the structure its own system and module ... all of the fences and
// farms with proper rules and entrances and paths and things connected together. no floating fences"): over many seeds
// and slopes, in worlds made since siteRules 2, a homestead's yard has no floating or buried fence, nothing floating,
// no two modules overlapping, every gate and door reachable on foot from the house door, a lane out, the same build
// every time; worlds from before keep their homesteads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES } from '../src/structgen/yard.js';
import { SITE_RULES } from '../src/siterules.js';
import { TERRAINS, build, check } from './yard-check.mjs';

test('farmsteads over many seeds and slopes: no floating or buried fence, nothing floats, no overlap, every gate reached on foot', () => {
  const count = {}; let lanes = 0, n = 0, fields = 0, gentle = 0, gentleFields = 0;
  TERRAINS.forEach((T, t) => {
    for (let i = 0; i < 6; i++) {
      const r = check(T, 9000 + t * 31 + i, { t });
      for (const m of r.mods) count[m] = (count[m] || 0) + 1;
      n++; if (r.lane) lanes++; if (r.mods.includes('field')) fields++;
      if (t < 4) { gentle++; if (r.mods.includes('field')) gentleFields++; }
    }
  });
  console.log('  modules over', n, 'farmsteads:', JSON.stringify(count), 'lanes', lanes);
  assert.ok(gentleFields >= gentle * 0.8, `fields on gentle land: ${gentleFields}/${gentle}`);
  for (const k of ['field', 'pen', 'well', 'woodpile', 'shed', 'garden', 'hay', 'lamp']) assert.ok(count[k] > 0, k + ' never placed');
  assert.ok(lanes >= n * 0.7, `a lane out of most yards: ${lanes}/${n}`);
});

test('vacant, starter and burned farmsteads keep the same rules', () => {
  for (let i = 0; i < 6; i++) {
    const T = TERRAINS[i];
    check(T, 7100 + i, { t: i, vacant: true, living: false });
    const st = check(T, 7200 + i, { t: i, starter: true });
    if (i < 3) assert.ok(st.mods.includes('field') && st.mods.includes('woodpile'), 'a starter farmstead shows a field and a woodpile');
    check(T, 7300 + i, { t: i, kind: 'burned_farmstead', living: false });
    check(T, 7400 + i, { t: i, living: false });
  }
});

test('a farmstead is the same every time; another id another yard; the field chest and the pen beasts are marked', () => {
  const T = TERRAINS[2], digest = sink => { let h = 2166136261; for (const k of [...sink.m.keys()].sort((a, b) => a - b)) { h = Math.imul(h ^ (k % 1e9), 16777619); h = Math.imul(h ^ sink.m.get(k), 16777619); } return h >>> 0; };
  const a = build(T, 8801), b = build(T, 8801), c = build(T, 8802);
  assert.equal(digest(a.sink), digest(b.sink));
  assert.notEqual(digest(a.sink), digest(c.sink));
  let chests = 0, beasts = 0;
  for (let i = 0; i < 10; i++) { const { plan } = build(TERRAINS[i % 4], 8900 + i); for (const m of plan.markers.values()) { if (m.scene === 'farm') chests++; if (m.t === 'spawn') beasts++; } }
  assert.ok(chests >= 4 && beasts >= 3, `chests ${chests}, beasts ${beasts}`);
});

test('every module declares its footprint, rules and generator; worlds before siteRules 2 keep the old homestead', () => {
  for (const [name, d] of Object.entries(MODULES)) { assert.equal(typeof d.size, 'function', name); assert.equal(typeof d.gen, 'function', name); assert.ok(d.maxRise >= 1, name); assert.ok(Array.isArray(d.band), name); }
  const old = build(TERRAINS[0], 8801, { rules: 1 });
  assert.equal(old.yard, undefined, 'old worlds: no yard composer');
});

test('on the real land of a world (seed 42): the same rules for its homesteads', { timeout: 300000 }, async () => {
  const { WorldGen } = await import('../src/worldgen.js'), { worldTerrain } = await import('../src/structgen/terrain.js');
  SITE_RULES.v = 2;
  const g = new WorldGen(42), found = [];
  try { for (let gx = -8; gx < 8 && found.length < 5; gx++) for (let gz = -8; gz < 8 && found.length < 5; gz++) { const s = g.st._cell('wayside', gx, gz); if (s && s.kind === 'homestead') found.push(s); } } finally { SITE_RULES.v = 0; }
  assert.ok(found.length >= 3);
  const T = worldTerrain(g); let mods = 0;
  for (const s of found) mods += check(T, s.id, { site: s, t: 'seed42@' + s.x + ',' + s.z, living: s.living }).mods.length;
  assert.ok(mods >= found.length * 2, 'modules on real land: ' + mods);
});

test('siteRules 3: village woodpiles are real store piles, and the same yard rules hold', async () => {
  const { storeOf } = await import('../src/storepile.js');
  let piles = 0;
  for (let i = 0; i < 6; i++) {
    check(TERRAINS[i % 4], 9100 + i, { t: i % 4, rules: 3 });
    const { sink } = build(TERRAINS[i % 4], 9100 + i, { rules: 3 });
    for (const id of sink.m.values()) if (storeOf(id)?.kind === 'woodpile') piles++;
  }
  assert.ok(piles >= 6, 'woodpile blocks: ' + piles);
});
