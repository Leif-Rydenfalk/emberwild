// Buildings grow with the family (src/villagers/grow.js).
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B } = await import('../src/blocks.js');
const G = await import('../src/villagers/grow.js');

const flat = () => { const m = new Map(); return { m, get: (x, y, z) => m.get(`${x},${y},${z}`) ?? (y > 10 ? 0 : y === 10 ? B.grass : B.dirt) }; };
const village = (o = {}) => ({ id: 'v1', food: 8, folk: [{ alive: true }], vx: { prosperity: 0.2, jobs: [{ id: 'house:v1:0', kind: 'house', done: true, box: { x0: -3, z0: -3, x1: 3, z1: 3, y: 10 } }] }, ...o });

test('a child asks for a bedroom, a good harvest for a granary, wealth for a tower; otherwise nothing', () => {
  const s = village(); assert.equal(G.growWant(s), null);
  s.folk.push({ alive: true, baby: true }); assert.equal(G.growWant(s), 'bedroom');
  s.vx.grown = { bedroom: 1 }; assert.equal(G.growWant(s), null);
  s.food = 50; assert.equal(G.growWant(s), 'granary');
  s.vx.grown.granary = 1; s.vx.prosperity = 0.9; assert.equal(G.growWant(s), 'tower');
});

test('the part is queued beside a house as one building job, not twice, and never over another building', () => {
  const w = flat(), s = village({ food: 50 });
  const job = G.planGrowth(s, w.get, { ticks: 100 });
  assert.ok(job && job.role === 'granary' && job.steps.length > 40, JSON.stringify(job?.role));
  assert.equal(job.box.x1 >= -3 && job.box.x0 <= 3 && job.box.z1 >= -3 && job.box.z0 <= 3, false, 'clear of the house');
  assert.equal(G.planGrowth(s, w.get, { ticks: 1e6 }), null, 'one at a time, one granary');
  const t = village({ food: 50 });
  assert.equal(G.planGrowth(t, w.get, { ticks: 100, claimed: () => true }), null, 'the player\'s ground is left alone');
  assert.equal(t.vx.grown, undefined);
  assert.equal(G.planGrowth(t, w.get, { ticks: 200 }), null, 'looks again only later');
  assert.ok(G.planGrowth(t, w.get, { ticks: 100 + G.GROW.retry }));
});
