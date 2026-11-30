// Round 4: lost people hiding in ruins and cellars (src/realm/lost.js): a spot search (cellar first, a room else),
// knocks only near and spaced, rescue (join your village, or a reward without one), never twice across a save.
// node --test test/realm-lost.test.mjs
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import '../src/gameplay_blocks.js';
import { BY_NAME as B } from '../src/blocks.js';
import { SYSTEMS } from '../src/registry.js';
import { FakeWorld } from './fakeworld.mjs';
import { HS, resetHome } from '../src/realm/home.js';
import { resetStanding } from '../src/realm/standing.js';
import { L, LOST, SPOT, KNOCK, newSearch, searchStep, tickLost, resetLost, spotOf } from '../src/realm/lost.js';

const sys = SYSTEMS.find(s => s.name === 'realm_lost');
const vec = (x, y, z) => ({ x, y, z });
const hidden = (n, sid = 'ruin:7') => Array.from({ length: n }, (_, i) => ({ fid: 100 + i, alive: true, hidden: true, sid, seed: i }));
// a stone world up to y=64 (grass top), the ruin's bell at (0,65,0); cellar() carves a 5x5x2 room under the ground
function game({ px = 0, pz = 0, py = 65, folk = 2 } = {}) {
  const world = FakeWorld.flat(B.stone, 64); world.dim = 0;
  const ruin = { id: 'ruin:7', bell: [0, 65, 0], r: 40, dormant: true, folk: hidden(folk), vx: {} };
  const events = [], drops = [], notes = [], voices = [], bursts = [];
  const g = {
    world, ticks: 1000, seed: 3, meta: {}, player: { pos: vec(px, py, pz) },
    folk: { state: { settlements: { 'ruin:7': ruin } } },
    entities: { list: [], spawn: () => null, dropItem: (id, n, x, y, z) => drops.push({ id, n, x, y, z }) },
    events: { emit: (...a) => events.push(a) }, particles: { burst: (...a) => bursts.push(a) },
    audio: { note: (inst, pitch, pos) => notes.push({ inst, pitch, pos, t: g.ticks }), speakAt: (k, pos, v) => voices.push({ k, pos, v }) },
  };
  Object.assign(g, { events$: events, drops, notes, voices, bursts, ruin });
  return g;
}
const cellar = (w, y0 = 57) => { for (let x = 3; x <= 7; x++) for (let z = -2; z <= 2; z++) for (let y = y0; y <= y0 + 1; y++) w.set(x, y, z, 0); };
const hut = w => { for (let x = 3; x <= 7; x++) for (let z = -2; z <= 2; z++) for (let y = 65; y <= 68; y++) { const edge = x === 3 || x === 7 || z === -2 || z === 2; w.set(x, y, z, y === 68 ? B.stone : edge && y < 68 ? B.stone : 0); } };
const reset = () => { resetLost(); resetHome(); resetStanding(); LOST.later = fn => fn(); };
const go = (g, n, step = 20) => { for (let k = 0; k < n; k++) { g.ticks += step; sys.tick(g); } };

test('spot search finds a cellar under a ruin, ground rooms second, nothing in the open', () => {
  reset();
  const g = game(); cellar(g.world);
  const sr = newSearch([0, 65, 0]); let slices = 0;
  while (!searchStep((x, y, z) => g.world.get(x, y, z), sr)) slices++;
  assert.ok(sr.best, 'a spot');
  assert.equal(sr.best.kind, 'cellar');
  assert.ok(sr.best.x >= 3 && sr.best.x <= 7 && sr.best.z >= -2 && sr.best.z <= 2 && sr.best.y < 63 && sr.best.y >= 57, JSON.stringify(sr.best));
  assert.ok(slices >= 5, 'the search is cut into slices (' + slices + ')');
  // a hut at ground level and no cellar: a room
  const g2 = game(); hut(g2.world);
  const s2 = newSearch([0, 65, 0]); while (!searchStep((x, y, z) => g2.world.get(x, y, z), s2));
  assert.ok(s2.best && s2.best.kind === 'room', JSON.stringify(s2.best));
  // a cellar beats a room when both exist
  const g3 = game(); hut(g3.world); cellar(g3.world);
  const s3 = newSearch([0, 65, 0]); while (!searchStep((x, y, z) => g3.world.get(x, y, z), s3));
  assert.equal(s3.best.kind, 'cellar');
  // open ground: nothing (no roof)
  const g4 = FakeWorld.flat(B.stone, 64);
  const s4 = newSearch([0, 65, 0]); while (!searchStep((x, y, z) => g4.get(x, y, z), s4));
  assert.equal(s4.best, null);
  // a slice is bounded in block reads
  const s5 = newSearch([0, 65, 0]); let n = 0; const rd = (x, y, z) => { n++; return g4.get(x, y, z); };
  searchStep(rd, s5); assert.ok(n <= SPOT.reads + 40, 'reads in one slice: ' + n);
});

test('the system searches in slices and caches the spot per settlement', () => {
  reset(); const g = game(); cellar(g.world);
  go(g, 3); assert.equal(spotOf('ruin:7'), null, 'not finished in 3 passes');
  go(g, 80);
  const sp = spotOf('ruin:7'); assert.ok(sp && sp.kind === 'cellar');
  const r = L.stats.reads; go(g, 20); assert.equal(L.stats.reads, r, 'cached: no more reads');
});

test('a game.idle hook is used when present', () => {
  reset(); const g = game(); cellar(g.world); const q = []; g.idle = (fn, key) => q.push([fn, key]);
  go(g, 3); assert.equal(q.length, 1); assert.equal(q[0][1], 'lost:ruin:7');
  let guard = 0; while (q.length && guard++ < 200) q.shift()[0]();
  assert.ok(spotOf('ruin:7'));
});

test('knocks only near, three at a time, 4-9 s apart', () => {
  reset(); const g = game({ px: 20, pz: 0, py: 57 }); cellar(g.world);   // 13-17 blocks from the cellar
  go(g, 30);
  assert.ok(spotOf('ruin:7'));
  g.notes.length = 0; go(g, 400);                                      // 8000 ticks of 20: 400 passes
  assert.ok(g.notes.length >= 6 && g.notes.length % 3 === 0, 'knocks in threes: ' + g.notes.length);
  assert.ok(g.notes.every(n => n.inst === 'basedrum'));
  const starts = g.notes.filter((_, i) => i % 3 === 0).map(n => n.t);
  for (let i = 1; i < starts.length; i++) { const gap = starts[i] - starts[i - 1]; assert.ok(gap >= 80 && gap <= 200, 'gap ' + gap + ' ticks'); }
  // far away: silence
  g.player.pos = vec(60, 65, 0); g.notes.length = 0; go(g, 100);
  assert.equal(g.notes.length, 0, 'silent when you are not near');
  // not in the rescue range, so still hidden
  assert.ok(g.ruin.folk.every(v => v.hidden));
});

test('rescue: they join your village when you have one', () => {
  reset(); const g = game({ px: 20, pz: 0, py: 57 }); cellar(g.world);
  const ham = { id: 'ham:30,65,30', bell: [30, 65, 30], dormant: false, folk: [], vx: { home: [28, 65, 28] } };
  g.folk.state.settlements[ham.id] = ham; HS.sids = [ham.id];
  go(g, 30);
  const sp = spotOf('ruin:7'); g.player.pos = vec(sp.x + 1, sp.y, sp.z);
  go(g, 2);
  assert.equal(ham.folk.length, 2, 'both joined');
  assert.ok(ham.folk.every(v => !v.hidden && v.sid === ham.id));
  assert.equal(g.ruin.folk.length, 0);
  assert.equal(g.drops.length, 0, 'no reward when they join you');
  const ev = g.events$.find(e => e[0] === 'realm' && e[1] === 'rescued'); assert.ok(ev && ev[2].home === ham.id && ev[2].n === 2);
  assert.ok(g.bursts.length >= 1);
});

test('rescue without a village: an Emerald reward, they stay to wake their own', () => {
  reset(); const g = game({ px: 20, pz: 0, py: 57 }); cellar(g.world); HS.sids = [];
  go(g, 30); const sp = spotOf('ruin:7'); g.player.pos = vec(sp.x, sp.y, sp.z); go(g, 2);
  assert.ok(g.ruin.folk.length === 2 && g.ruin.folk.every(v => !v.hidden));
  assert.equal(g.drops.length, 1); assert.equal(g.drops[0].id, B.lumen_shard); assert.ok(g.drops[0].n >= 2);
});

test('never rescued twice, also after save and load', () => {
  reset(); const g = game({ px: 20, pz: 0, py: 57 }); cellar(g.world); HS.sids = [];
  go(g, 30); const sp = spotOf('ruin:7'); g.player.pos = vec(sp.x, sp.y, sp.z); go(g, 2);
  const saved = JSON.parse(JSON.stringify(sys.save()));
  assert.ok(JSON.stringify(saved).length < 80, 'tiny: ' + JSON.stringify(saved));
  go(g, 10); assert.equal(g.drops.length, 1, 'once in a session');
  // reload: the world rebuilds the ruin with its hidden folk again
  sys.load(saved);
  const g2 = game({ px: sp.x, pz: sp.z, py: sp.y }); cellar(g2.world); HS.sids = [];
  go(g2, 60);
  assert.equal(g2.drops.length, 0, 'no second reward'); assert.equal(g2.notes.length, 0, 'no knocks for the rescued');
  assert.equal(g2.ruin.folk.length, 0, 'the hidden folk are not hidden again');
});

test('a settlement that is not dormant, or has nobody hidden, stays quiet', () => {
  reset(); const g = game({ px: 5, pz: 0, py: 57 }); cellar(g.world); g.ruin.folk.forEach(v => { v.hidden = false; });
  go(g, 200); assert.equal(g.notes.length, 0); assert.equal(L.stats.reads, 0, 'no search for nobody');
  const g2 = game({ px: 5, pz: 0, py: 57 }); cellar(g2.world); g2.ruin.dormant = false; go(g2, 200); assert.equal(g2.notes.length, 0);
});

test('tick cost', () => {
  reset(); const g = game({ px: 20, pz: 0, py: 57 });
  for (let i = 0; i < 12; i++) g.folk.state.settlements['ruin:' + (20 + i)] = { id: 'ruin:' + (20 + i), bell: [i * 7 - 40, 65, i * 5 - 30], dormant: true, folk: hidden(2), vx: {} };
  cellar(g.world);
  const N = 5000, t0 = performance.now(); let worst = 0;
  for (let k = 0; k < N; k++) { g.ticks++; const a = performance.now(); sys.tick(g); worst = Math.max(worst, performance.now() - a); }
  const ms = performance.now() - t0;
  console.log(`realm_lost: ${N} ticks, 13 dormant settlements: total ${ms.toFixed(2)} ms, ${(ms / N * 1000).toFixed(2)} us/tick, worst tick ${worst.toFixed(3)} ms, reads ${L.stats.reads}`);
  assert.ok(ms < 400, "total ms " + ms);   // (worst-tick spikes here are GC in the string-keyed fake world; the median slice is ~0.04 ms)
  const r = L.stats.reads; for (let k = 0; k < 2000; k++) { g.ticks++; sys.tick(g); }
  assert.ok(L.stats.reads - r <= 40000);
});
