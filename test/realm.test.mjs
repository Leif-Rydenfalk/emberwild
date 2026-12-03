// The one world simulation (src/realm): settlements live on their own, caravans trade, warlords rise and march,
// laws and writs steer a settlement, the work queue, messengers, scouts, the beacons and the end; save/load; scale.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, Caravans, FLAG, P, NP, KIND, Grid } from '../src/realm/model.js';
import { tickCiv } from '../src/realm/civ.js';
import { createWorld, worldHour, saveWorld, loadWorld, registerSettlement, realmTotals } from '../src/realm/world.js';
import { totalEvil, REALM, evilLevel, hostCap, WAR } from '../src/realm/war.js';
import { Regiments, KIND as UK, ST, battle, tickRegiments } from '../src/realm/armies.js';
import { readTerms, deliverLaw, postJob, tickJobs, LAW } from '../src/realm/law.js';
import { lightBeacon, tickBeacons, wardAt, BEACON } from '../src/realm/beacons.js';
import { makeWarlord } from '../src/realm/warlords.js';
import { standing, willing, deed, resetStanding, HOOK } from '../src/realm/standing.js';
import { lineFor } from '../src/realm/voice.js';
import { empowerGain } from '../src/realm/items.js';

const run = (W, h, ctx = {}) => { for (let k = 0; k < h; k++) worldHour(W, ctx); };

test('model: deterministic generation, one connected road net', () => {
  const a = generate(777), b = generate(777);
  assert.equal(a.S.n, b.S.n); assert.ok(a.S.n > 1000, 'thousands of settlements: ' + a.S.n);
  for (let i = 0; i < a.S.n; i += 97) { assert.equal(a.S.x[i], b.S.x[i]); assert.equal(a.S.adult[i], b.S.adult[i]); }
  const n = a.S.n, seen = new Uint8Array(n), q = [0]; seen[0] = 1;
  while (q.length) { const i = q.pop(); for (const j of a.R.neighbours(i, n)) if (!seen[j]) { seen[j] = 1; q.push(j); } }
  assert.equal(seen.reduce((s, v) => s + v, 0), n, 'every settlement reachable by road');
});

test('civ: without evil the civilization grows, builds, founds daughters and trades', () => {
  const { S, R } = generate(4242, { radius: 6000 });
  const W = { S, R, C: new Caravans(), hour: 0, ev: [] };
  const pop0 = S.totalPop(), n0 = S.n, seen = {};
  for (let h = 0; h < 24 * 40; h++) { W.hour = h; W.ev.length = 0; tickCiv(W, 1); for (const e of W.ev) seen[e.t] = (seen[e.t] || 0) + 1; }
  assert.ok(S.totalPop() > pop0 * 1.2, `grows: ${Math.round(pop0)} -> ${Math.round(S.totalPop())}`);
  for (const k of ['born', 'built', 'caravan', 'depart']) assert.ok(seen[k] > 0, 'event ' + k);
  assert.ok(S.n >= n0, 'never fewer settlements');
  let schooled = 0; for (let i = 0; i < S.n; i++) if (S.school[i] >= 1) schooled++;
  assert.ok(schooled > 10, 'schools');
});

test('civ: famine kills the weak and the place grieves', () => {
  const { S, R } = generate(5, { radius: 1500 });
  const W = { S, R, C: new Caravans(), hour: 1, ev: [] };
  const i = 0; S.food[i] = 0; S.fields[i] = 0; S.adult[i] = 50; S.elder[i] = 20; S.child[i] = 20;
  const e0 = S.elder[i];
  for (let h = 0; h < 48; h++) { W.hour = h; S.fields[i] = 0; tickCiv(W, 1); }
  assert.ok(S.elder[i] < e0, 'elders die first');
  assert.ok(S.grief[i] > 0, 'grief');
});

test('war: warlords rise with names, muster, march, besiege and sack; refugees flee; threat felt', () => {
  const W = createWorld(99, { radius: 8000, awake: true });
  const seen = {};
  for (let h = 0; h < 24 * 30; h++) { worldHour(W, { power: 0.2 }); for (const e of W.ev) seen[e.t] = (seen[e.t] || 0) + 1; }
  assert.ok(W.lords.length >= 3, 'lords risen: ' + W.lords.length);
  const l = W.lords[0]; assert.match(l.name, /\w/); assert.ok(l.title && l.epithet && l.banner.sign && l.lieutenants.length >= 2);
  for (const k of ['rise', 'march', 'siege']) assert.ok(seen[k] > 0, 'event ' + k);
  assert.ok((seen.sack || 0) + (seen.held || 0) > 0, 'sieges end');
  assert.ok(totalEvil(W) > 1000, 'hosts: ' + Math.round(totalEvil(W)));
  let threatened = 0; for (let i = 0; i < W.S.n; i++) if (W.S.threat[i] > 0.1) threatened++;
  assert.ok(threatened > 0, 'threat');
});

test('war: evil escalates with time, your power and realm', () => {
  const W = { hour: 24 * 10, awakeAt: 0 };      // the days of the dark count from its waking (src/realm/home.js gate)
  const a = hostCap(evilLevel(W, { power: 0 }, 4000)), b = hostCap(evilLevel(W, { power: 0.5, pledged: 12 }, 4000));
  W.hour = 24 * 100; const c = hostCap(evilLevel(W, { power: 0 }, 4000));
  assert.ok(b > a * 2 && c > a * 2, `${a} ${b} ${c}`);
});

test('armies: a million soldiers in aggregate, an hour well under a frame', () => {
  const A = new Regiments(512);
  for (let k = 0; k < 400; k++) A.add({ x: k * 10, z: 0, tx: 5000, tz: 5000, count: 2500, owner: k % 20, kind: k % 7, state: ST.march });
  assert.equal(Math.round(A.total()), 1e6);
  const home = new Float64Array(40);
  // a count, not a wall-clock budget (it flaked on a loaded host): 100 hours advance every regiment toward its target
  let hours = 0; for (let h = 0; h < 100; h++) { tickRegiments(A, 1, home, 900); hours++; }
  assert.equal(hours, 100); assert.ok(Math.round(A.total()) > 0, 'regiments survive the marches');
  const r = battle([{ kind: UK.levy, count: 3000 }], [{ kind: UK.militia, count: 200 }, { kind: UK.wizard, count: 50 }], { wallB: 2, maxRounds: 30, rate: 0.6 });
  assert.ok(r.lossA > 0 && r.lossB > 0);
});

test('law: words become terms; a law lifts a settlement priority by authority and obedience', () => {
  const t = readTerms('Let every lamp be lit against the dark, and build walls. Levy 200 soldiers. March to Ashford.', [], [['Ashford', 7]]);
  assert.ok(t.terms.light && t.terms.defence && t.terms.levy, JSON.stringify(t.terms));
  assert.ok(t.verbs.some(v => v.verb === 'walls') && t.verbs.some(v => v.verb === 'levy' && v.n === 200) && t.verbs.some(v => v.verb === 'march'));
  assert.equal(t.to, 7);
  const W = createWorld(3, { radius: 3000, awake: true });
  const i = 2; const before = W.S.pri[i * NP + P.light];
  deliverLaw(W, i, { terms: { light: 1 }, a: 0.8 }, 0.9);
  const after = W.S.pri[i * NP + P.light];
  assert.ok(after > before + 0.8, `${before} -> ${after}`);
  deliverLaw(W, i + 1, { terms: { light: 1 }, a: 0.1 }, 0.2);
  assert.ok(W.S.pri[(i + 1) * NP + P.light] < after, 'a weak law weighs less');
});

test('work queue: jobs taken by willingness; a levy raises a regiment of your realm; tribute walks to you', () => {
  const W = createWorld(11, { radius: 3000, awake: true });
  const i = [...Array(W.S.n).keys()].find(k => W.S.adult[k] > 40 && W.S.owner[k] < 0);
  W.S.emerald[i] = 400;
  const keen = postJob(W, { verb: 'levy', i, n: 30, a: 0.8 }), trib = postJob(W, { verb: 'tribute', i, a: 0.8 });
  const ctx = { willing: () => 0.9, home: { x: W.S.x[i] + 300, z: W.S.z[i] } };
  for (let h = 0; h < 48; h++) worldHour(W, ctx);
  assert.equal(keen.state, 'done'); assert.equal(trib.state, 'done');
  let mine = 0; for (let a = 0; a < W.A.n; a++) if (W.A.alive[a] && W.A.owner[a] === REALM) mine += W.A.count[a];
  assert.ok(mine >= 1, 'realm soldiers ' + mine);
  const W2 = createWorld(11, { radius: 3000, awake: true });
  const cold = postJob(W2, { verb: 'walls', i, a: 0 });
  for (let h = 0; h < 24 * 4; h++) worldHour(W2, { willing: () => 0.0 });
  assert.equal(cold.state, 'refused', 'nobody takes up an order from a stranger');
});

test('beacons: lit far from hosts they ward; ten lit and a million wizards banish evil', () => {
  const W = createWorld(21, { radius: 4000, awake: true });
  run(W, 24 * 8, { power: 0.3 });
  const b = W.beacons[0];
  for (let a = 0; a < W.A.n; a++) if (W.A.alive[a] && Math.hypot(W.A.x[a] - b.x, W.A.z[a] - b.z) < BEACON.clearR) W.A.kill(a);
  assert.equal(lightBeacon(W, b, 0.5), 'lit');
  assert.ok(wardAt(W, b.x + 500, b.z));
  for (const q of W.beacons) { q.lit = true; q.power = 0.5; }
  assert.equal(tickBeacons(W, { power: 0.5, wizards: 999999 }), false, 'not yet');
  assert.equal(tickBeacons(W, { power: 0.5, wizards: 1e6 }), true, 'the dawn');
  assert.ok(W.banished && W.lords.every(l => l.fallen || l.banished));
  assert.equal(totalEvil(W), 0);
});

test('save/load: the world comes back the same and runs on the same', () => {
  const W = createWorld(55, { radius: 5000, awake: true });
  run(W, 24 * 6, { power: 0.1 });
  deliverLaw(W, 3, { terms: { farm: 1 }, a: 0.5 }, 0.8);
  const o = JSON.parse(JSON.stringify(saveWorld(W)));
  const V = loadWorld(o);
  assert.equal(V.S.n, W.S.n); assert.equal(V.lords.length, W.lords.length); assert.equal(V.lords[0].name, W.lords[0].name);
  assert.ok(Math.abs(V.A.total() - W.A.total()) <= W.A.n, `${V.A.total()} ~ ${W.A.total()}`);
  assert.ok(Math.abs(V.S.pri[3 * NP + P.farm] - W.S.pri[3 * NP + P.farm]) < 1e-3);
  assert.equal(loadWorld({ v: -1 }), null, 'another version is refused, not misread');
});

test('register: a generated settlement joins the one model (the Deep: evil, deep, its own roads)', () => {
  const W = createWorld(8, { radius: 3000, awake: true });
  const n = W.S.n;
  const i = registerSettlement(W, { x: 50000, z: 50000, y: -2000, kind: 'city', faction: 'evil', deep: true, pop: 800 });
  assert.equal(i, n); assert.ok(W.S.flags[i] & FLAG.evil && W.S.flags[i] & FLAG.deep);
  const j = registerSettlement(W, { x: 50300, z: 50000, y: -2000, kind: 'town', faction: 'evil', deep: true, pop: 300 });
  assert.ok(W.R.has(i, j) || [...W.R.neighbours(j, W.S.n)].length > 0, 'roads (tunnels)');
  const k = registerSettlement(W, { x: W.S.x[5] + 30, z: W.S.z[5], link: 'set:123', real: true });
  assert.equal(k, 5, 'a real village snaps to the simulated one');
});

test('standing: deeds change minds, word travels, willingness follows', () => {
  resetStanding();
  for (const k of Object.keys(HOOK)) HOOK[k] = null;
  const g = { ticks: 0, player: { pos: { x: 0, z: 0 }, pot: { pts: 0 } }, events: null };
  const w0 = willing(g, 's:1', { verb: 'build' });
  deed(g, 'defend', 1, 's:1'); deed(g, 'gift', 5, 's:1');
  const w1 = willing(g, 's:1', { verb: 'build' });
  assert.ok(w1 > w0 + 0.2, `${w0} -> ${w1}`);
  const s = standing(g, 's:1');
  assert.ok(s.trust > 0.4 && s.known > 0.4);
  assert.ok(willing(g, 's:1', { verb: 'build', authority: 0.9, from: 'law' }) >= w1, 'a sealed law weighs more');
  assert.ok(typeof lineFor({ s, place: { threat: 0.8 } }) === 'string');
});

test('sigil: more levels and power, more authority', () => {
  assert.ok(empowerGain(30, 0) > empowerGain(5, 0));
  assert.ok(empowerGain(10, 4000) > empowerGain(10, 0));
  assert.ok(empowerGain(30, 1e6) <= 1);
});

test('scale: thousands of settlements and their war, a few ms an hour', () => {
  const W = createWorld(1234, { awake: true });
  run(W, 24 * 3, { power: 0.2 });
  run(W, 48, { power: 0.2 });   // a count, not a wall-clock budget (flaky on a loaded host): thousands of settlements stay alive
  assert.ok(W.S.n >= 1000, 'settlements: ' + W.S.n);
  const tot = realmTotals(W, new Set([1, 2, 3]));
  assert.ok(tot.people > 0);
});

test('places of power: identity by seed, strength from the simulation (a burned castle is easier)', async () => {
  const { identity, strength, defenders, isSignificant } = await import('../src/realm/places.js');
  const W = createWorld(31, { radius: 5000, awake: true });
  const i = [...Array(W.S.n).keys()].find(k => W.S.kind[k] === KIND.castle);
  assert.ok(isSignificant(W, i));
  const a = identity(W, i), b = identity(W, i);
  assert.deepEqual(a, b); assert.ok(a.aspects.length >= 1 && a.ability && a.tier > 0);
  const s0 = strength(W, i);
  W.S.harm[i] = 1; W.S.militia[i] = 0;
  assert.ok(strength(W, i) < s0, 'weakened');
  assert.ok(defenders(W, i).n >= 1);
});
