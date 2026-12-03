// Nights that change their mind (src/systems/rarenights.js).
import test from 'node:test';
import assert from 'node:assert/strict';
const N = await import('../src/systems/rarenights.js');
const { W } = await import('../src/weather.js');

test('rare, the same for a seed, never in the first days; all three kinds happen', () => {
  const seen = {}; let n = 0;
  for (let d = 0; d < 3000; d++) { const k = N.nightOf(42, d); assert.equal(k, N.nightOf(42, d)); if (k) { n++; seen[k] = (seen[k] || 0) + 1; assert.ok(d >= N.RARE.first); } }
  assert.ok(n > 220 && n < 450, 'about one night in nine: ' + n);
  assert.deepEqual(Object.keys(seen).sort(), ['green', 'red', 'silver']);
});

test('warned once at dusk with the way out, then the night has its sky and its pressure, and ends by morning', () => {
  let day = N.RARE.first; while (N.nightOf(7, day) !== 'red') day++;
  const said = [], g = { time: 6000, seed: 7, ticks: 0, world: { dim: 0 }, sky: {}, ui: { toast: (m) => said.push(m) } };
  W.day = day; N.state.warned = -1; N.state.on = null;
  N.tickNight(g); assert.equal(said.length, 0); assert.equal(N.nightSpawnMul(), 1);
  g.time = N.RARE.warnFrom + 20; N.tickNight(g); N.tickNight(g);
  assert.equal(said.length, 1); assert.match(said[0], /red moon tonight/); assert.match(said[0], /sleep/);
  assert.equal(N.nightSpawnMul(), 1, 'nothing changes before nightfall');
  g.time = 18000; N.tickNight(g);
  assert.equal(g.sky.mood, N.NIGHTS.red.mood); assert.equal(N.nightSpawnMul(), N.NIGHTS.red.spawns);
  g.time = 0; N.tickNight(g);
  assert.equal(g.sky.mood, null); assert.equal(N.nightSpawnMul(), 1);
  g.time = 18000; g.rules = { rareNights: false }; N.tickNight(g); assert.equal(N.nightSpawnMul(), 1, 'the rule turns them off');
});

// placeMoon sets the moon's tint anew every frame: the night's colour has to be applied there or it never shows
test('the sky applies the night colour where the moon is placed', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/sky.js', import.meta.url), 'utf8');
  const place = src.slice(src.indexOf('  placeMoon(sunDir, cam) {'), src.indexOf('this.moon.visible = this.sun.visible && md.y'));
  assert.ok(place.indexOf('this._moodK > 0.01') > place.indexOf('this.moonU.tint.value.setRGB'), 'applied after the reset');
});
