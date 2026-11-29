// The realm's live glue headless: the system follows the game's hours, joins real villages to the model, saves and
// loads; talking (sneak-use), gifts and spoken orders; the sigil, sealing in the grid and a lectern delivery.
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import '../src/mobs/raiders.js';
import '../src/mobs/empire.js';
import { BY_NAME as B, ITEMS, BLOCKS } from '../src/blocks.js';
import { HOOKS, SYSTEMS } from '../src/registry.js';
import { R, resetRealm, linkFolk } from '../src/realm/index.js';
import { talk } from '../src/realm/talk.js';
import { empower, sealedOf } from '../src/realm/items.js';
import { bucket, deed, standing } from '../src/realm/standing.js';
import { P, NP } from '../src/realm/model.js';

function game() {
  const said = [];
  const g = {
    ticks: 0, seed: 7, gen: { seed: 7, st: null }, worldSpawn: [0, 70, 0], meta: {},
    world: { dim: 0, loadedAt: () => false, get: () => 0, top: () => 64 },
    player: { pos: { x: 100, y: 65, z: 50, distanceTo: () => 3 }, level: 30, mode: 'survival', sneak: true, yaw: 0, pot: { v: 1, pts: 5000, by: {} }, inv: [], sel: 0,
      spendLevels(n) { this.level -= n; }, consumeHeld(n = 1) { const s = this.inv[this.sel]; if (s) { s.n -= n; if (s.n <= 0) this.inv[this.sel] = null; } } },
    events: { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...a) { for (const f of this.h[e] || []) f(...a); } },
    entities: { list: [], spawn: () => null, remove() {}, dropItem() {} },
    folk: { state: { settlements: { 'set:1': { id: 'set:1', bell: [100, 64, 50], folk: [{ fid: 1, sid: 'set:1', alive: true }], vx: { kind: 'hamlet' } } } } },
    particles: {}, ui: { toast: (t) => said.push(t) }, audio: {},
  };
  return { g, said };
}
const realm = () => SYSTEMS.find(s => s.name === 'world_sim');

test('the realm system follows the game hours, links a real village, saves and loads', () => {
  resetRealm();
  const { g } = game(), sys = realm();
  for (let t = 0; t < 6000; t++) { g.ticks++; sys.tick(g); }
  assert.ok(R.W && R.W.hour >= 4, 'hours ' + R.W?.hour);
  linkFolk(g);
  const i = R.links.get('set:1'); assert.ok(i >= 0, 'linked');
  assert.ok(Math.hypot(R.W.S.x[i] - 100, R.W.S.z[i] - 50) < 1, 'the real bell is where the model says');
  assert.ok(g.realm && g.realm.totals());
  const o = JSON.parse(JSON.stringify(sys.save()));
  sys.load(o);
  const { g: g2 } = game(); g2.ticks = g.ticks;
  sys.tick(g2);
  assert.equal(R.W.S.n, o.world.S.n);
  assert.equal(R.links.get('set:1'), i, 'the link survives a save');
});

test('talk: words, a gift, a spoken order that grows with standing', () => {
  const { g, said } = game(); const sys = realm();
  g.ticks = 100; sys.tick(g); linkFolk(g);
  const i = R.links.get('set:1');
  const e = { id: 9, type: 'hearthfolk', pos: { x: 100, y: 65, z: 50 }, folk: { fid: 1, sid: 'set:1' } };
  assert.equal(talk(g, e, null), true); assert.ok(said.length >= 1, 'a line');
  assert.ok(bucket(g).recs['f:1'], 'they know your face');
  g.player.inv[0] = { id: B.lumen_shard, n: 3 }; e._realmSaid = 0; g.ticks += 100;
  const before = standing(g, e).trust;
  talk(g, e, g.player.inv[0]);
  assert.equal(g.player.inv[0].n, 2); assert.ok(standing(g, e).trust > before);
  for (let k = 0; k < 6; k++) deed(g, 'defend', 1, 's:' + i);
  g.player.inv[0] = { id: B.torch, n: 1 }; e._realmSaid = 0;
  const pr0 = R.W.S.pri[i * NP + P.light];
  const w = g.realm.willing(i, { verb: 'help', from: 'word', authority: 0.5 });
  assert.ok(w > 0.3, 'willing ' + w);
  const rnd = Math.random; Math.random = () => 0.01;
  let yes = false; try { talk(g, e, g.player.inv[0]); yes = R.W.S.pri[i * NP + P.light] > pr0; } finally { Math.random = rnd; }
  assert.ok(yes, 'a revered stranger is heeded: the lamps');
});

test('sigil, sealing a writ in the grid, delivering it at a lectern', () => {
  const { g } = game(); const sys = realm();
  g.ticks = 100; sys.tick(g); linkFolk(g);
  const i = R.links.get('set:1');
  const sig = { id: B.sigil, n: 1 };
  const s = empower(g.player, sig);
  assert.ok(s.p > 0.3 && g.player.level === 0 && g.player.pot.pts < 5000, 'levels and power went into it: ' + s.p);
  R.game = g;
  const out = { id: B.sealed_writ, n: 1 };
  for (const f of HOOKS.craft) f(out, [{ id: B.note, n: 1, text: 'Build walls and keep the lamps lit.' }, sig]);
  const o = sealedOf(out);
  assert.ok(o && o.a === s.p && o.verbs.some(v => v.verb === 'walls') && o.terms.light, JSON.stringify(o));
  g.player.inv[0] = out; g.world.get = () => B.lectern;
  const jobs0 = R.W.jobs.length;
  const ok = ITEMS[B.sealed_writ].useOnBlock({ game: g, hit: { x: 100, y: 64, z: 52 }, stack: out });
  assert.equal(ok, true);
  assert.ok(R.W.jobs.length > jobs0, 'a job on the work queue');
  assert.equal(R.W.jobs.at(-1).i, i);
  assert.equal(g.player.inv[0], null, 'the writ stays with them');
});

test('a beacon on its frame at an old site lights the fire; a scout comes home with a marked chart', async () => {
  const { g } = game(); const sys = realm();
  g.ticks = 100; sys.tick(g);
  const W = R.W, b = W.beacons[0];
  for (let a = 0; a < W.A.n; a++) if (W.A.alive[a]) W.A.kill(a);
  g.world.get = (x, y, z) => (y === 69 ? B.iron_block : y === 70 && x === b.x && z === b.z ? B.beacon : 0);
  g.events.emit('neighbor', b.x, 70, b.z, 0, B.beacon);
  assert.equal(b.lit, true, 'lit');
  g.events.emit('neighbor', b.x, 70, b.z, B.beacon, 0);
  assert.equal(b.lit, false, 'broken, it goes out');
  await new Promise(r => setTimeout(r, 50));
  const { scoutChart } = await import('../src/realm/endgame.js');
  const sc = { id: 1, from: 0, x: W.S.x[0], z: W.S.z[0], dx: 1, dz: 0, range: 2000, seen: [0, 1, 2], hosts: [[0, W.S.x[0] + 500, W.S.z[0], 900, 0]] };
  const id = scoutChart(g, W, sc);
  const { MAPS } = await import('../src/systems/parity/navigate.js');
  assert.ok(id && MAPS[id].marks.some(m => m.c === 'red') && MAPS[id].marks.filter(m => m.c === 'white').length >= 1);
});

test('a place of power: its chests are not yours; the first time a warning, then the alarm', async () => {
  const { g } = game(); const sys = realm();
  g.ticks = 100; sys.tick(g);
  const { alarm } = await import('../src/realm/endgame.js');
  const W = R.W, i = [...Array(W.S.n).keys()].find(k => W.S.alive[k] && W.S.kind[k] === 3 && W.S.owner[k] < 0 && !(W.S.flags[k] & 32));
  const x = Math.round(W.S.x[i]), z = Math.round(W.S.z[i]);
  assert.equal(alarm(g, x, 64, z, 'chest'), 'warned');
  assert.equal(alarm(g, x, 64, z, 'chest'), 'alarm');
  assert.equal(alarm(g, x, 64, z, 'mine'), null, 'digging in a free town is no crime');
  for (let k = 0; k < 10; k++) deed(g, 'defend', 1, 's:' + i);
  g.ticks += 5000;
  assert.equal(alarm(g, x, 64, z, 'chest'), null, 'revered, you are welcome');
});

test('near you a host stands in as real soldiers (capped); each one slain costs its regiment', () => {
  const { g } = game(); const sys = realm();
  let id = 1; g.world = { dim: 0, loadedAt: () => true, get: (x, y) => (y <= 64 ? 1 : 0), top: () => 64 };
  g.entities = { list: [], spawn(type, x, y, z) { const e = { id: id++, type, pos: { x, y, z }, ai: {} }; this.list.push(e); return e; }, remove(e) { e.dead = 1; }, dropItem() {} };
  g.ticks = 1; sys.tick(g);
  R.W.awakeAt = 0;                      // the dark awake (in play: your 50th villager, src/realm/home.js)
  g.realm.advance(24 * 6);
  const W = R.W, l = W.lords[0]; assert.ok(l, 'a warlord has risen');
  g.player.pos.x = l.seat.x + 40; g.player.pos.z = l.seat.z + 40;
  for (let t = 0; t < 60; t++) { g.ticks++; sys.tick(g); }
  const soldiers = g.entities.list.filter(e => e.realmReg !== undefined);
  assert.ok(soldiers.length >= 1 && soldiers.length <= 18, 'soldiers ' + soldiers.length);
  assert.ok(g.entities.list.some(e => e.realmLord === 0), 'the warlord holds his seat in person');
  const e = soldiers[0], a = e.realmReg, before = W.A.count[a];
  e.dead = 1; g.events.emit('kill', e);
  assert.ok(W.A.count[a] < before || !W.A.alive[a], 'the regiment is the poorer');
});
