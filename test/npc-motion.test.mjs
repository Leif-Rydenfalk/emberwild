// NPC motion in a real village (Leif 2026-11-29: "NPCs spin around and jump constantly"; "Why do the villagers
// always start to turn around and look at me as I pass by? They can discreetly look at me"). Bounded: body turn rate,
// the largest turn in one tick, jumps a minute, for folk and farm animals; the folk glance at a passer-by with the
// head (limited angle, not a stare) and do not swing their bodies round to face them. Before the fix: folk 100-700
// deg/s, 180-degree snaps, 25-50 jumps a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import { villageMotion } from './npc-motion.mjs';
import { gazeTick, GAZE } from '../src/villagers/gaze.js';
import { TURN } from '../src/entities.js';

test('village sim: folk and animals turn calmly and jump only where the ground rises', () => {
  for (const id of [4242, 777]) {
    const r = villageMotion(id, 1800, { walk: true }), f = r.folk, a = r.animals;
    const tag = `village ${id}: ${JSON.stringify({ f, a }, (k, v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v)}`;
    assert.ok(f.n >= 6 && a.n >= 2, tag);
    assert.ok(f.maxStepDeg <= TURN.fight * 57.3 + 0.1 && a.maxStepDeg <= TURN.fight * 57.3 + 0.1, 'no snap turns: ' + tag);
    assert.ok(f.turnDegS < 40 && f.turnDegSMax < 90, 'folk do not spin: ' + tag);
    assert.ok(a.turnDegS < 50 && a.turnDegSMax < 100, 'animals do not spin: ' + tag);
    assert.ok(f.jumpsMin < 5 && f.jumpsMinMax < 10, 'folk do not hop about: ' + tag);
    assert.ok(a.jumpsMin < 6, 'animals do not hop about: ' + tag);
    assert.ok(f.lookFrac > 0.02 && f.lookFrac < 0.45, 'a passer-by gets glances, not stares: ' + tag);
    assert.ok(f.lookMax <= GAZE.max + 1e-9, 'a glance is the head within its limit: ' + tag);
    assert.ok(f.faceFrac < 0.25, 'bodies do not turn to face a passer-by: ' + tag);
  }
});

test('gaze: a beat, then a short head-only glance; maybe a second; nothing from behind; a greeting only for someone who stops', () => {
  let s = 1; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const mk = () => ({ pos: { x: 0, y: 100, z: 0 }, yaw: 0 });   // yaw 0 faces -z
  // a player walking past in front, 4 blocks off
  const e = mk(); let first = -1, looks = 0, stops = 0, greet = 0, ends = 0, was = false;
  for (let t = 0; t < 200; t++) {
    const p = { x: -8 + t * 0.08, y: 100, z: -4 }, r = gazeTick(e, { now: t, p, pv: 0.08, others: 0, rnd });
    if (e.look) { looks++; if (first < 0) first = t; assert.equal(e.lookMax, GAZE.max); } else if (was) ends++;
    was = !!e.look; if (r.stop) stops++; if (r.greet || r.facing) greet++;
  }
  assert.ok(first >= GAZE.delay[0], 'not the moment they appear: ' + first);
  assert.ok(looks > 0 && looks <= GAZE.look[1] * 2 + 2 && ends >= 1, 'short glances: ' + looks);
  assert.equal(stops, 0, 'far enough: no pause'); assert.equal(greet, 0, 'passing by is not a greeting');
  // behind them and not close: unnoticed
  const b = mk(); for (let t = 0; t < 200; t++) gazeTick(b, { now: t, p: { x: 0, y: 100, z: 6 }, pv: 0.1, rnd }); assert.equal(b.gz.n, 0, 'unseen from behind');
  // close: a pause and a half step back, still no greeting while the player keeps moving
  const c = mk(); let back = 0, cs = 0; for (let t = 0; t < 80; t++) { const r = gazeTick(c, { now: t, p: { x: 0.5 + (t % 2) * 0.1, y: 100, z: -2 }, pv: 0.1, rnd }); if (r.back) back++; if (r.stop) cs++; assert.ok(!r.greet); }
  assert.ok(cs > 0 && back > 0, 'a wary pause and step back');
  // someone who stops beside them: a greeting (the one time the body turns to them)
  const d = mk(); let gr = 0; for (let t = 0; t < 40; t++) { const r = gazeTick(d, { now: t, p: { x: 0, y: 100, z: -2 }, pv: 0, rnd }); if (r.greet) gr++; }
  assert.equal(gr, 1, 'one greeting');
});
