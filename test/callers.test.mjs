// Callers (src/audio/callers.js, src/audio/choir.js): sacred and magical places sing a seeded heavenly harmony.
// The registry, the distance / occlusion gain curve, at most two voices, the visited fade, danger ducking, the
// harmony (consonant, seeded, seamless loop) and the engine path on the fake Web Audio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Ctx } from './fakeaudio.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { Audio, BUDGET } from '../src/audio.js';
import { callers, normCaller, siteCaller, callerLevel, pickCallers, rayOcclusion, dangerOf, Callers, REACH, MAX_VOICES, VISITED_MUL, CALLER_KINDS } from '../src/audio/callers.js';
import { chordSpec, renderChoir, MODES, voiceLead, RANGES } from '../src/audio/choir.js';

test('registry: add, list by dim, remove; structure kinds map to callers, villages do not', () => {
  callers.clear();
  const id = callers.add({ id: 'beacon:1', x: 100, y: 90, z: -40, kind: 'beacon', r: 10 });
  assert.equal(id, 'beacon:1');
  callers.add({ id: 'ember:1', x: 0, z: 0, dim: 1 });
  assert.equal(callers.list(0).length, 1); assert.equal(callers.list().length, 2);
  assert.equal(callers.get('beacon:1').family, 'beacon');
  assert.equal(callers.add({ x: NaN, z: 0 }), null, 'a caller needs a place');
  assert.ok(callers.remove('beacon:1')); assert.equal(callers.list(0).length, 0);
  callers.clear();
  for (const k of ['sky_castle', 'levitating_rings', 'gothic_gate', 'tomb', 'jungle_shrine', 'god_bones', 'candle_ossuary']) assert.ok(siteCaller({ kind: k, x: 5, z: 5, y: 70, r: 12 }), k);
  for (const k of ['settlement', 'village', 'castle', 'homestead', 'mine']) assert.equal(siteCaller({ kind: k, x: 5, z: 5 }), null, k);
  const a = siteCaller({ kind: 'sky_castle', x: 3, z: 9, y: 80 }), b = siteCaller({ kind: 'sky_castle', x: 3, z: 9, y: 80 }), c = siteCaller({ kind: 'sky_castle', x: 900, z: 9 });
  assert.equal(a.seed, b.seed, 'the same place, the same harmony'); assert.notEqual(a.seed, c.seed);
  assert.equal(a.lift, CALLER_KINDS.sky_castle.lift);
  assert.equal(normCaller({ x: 1, z: 2 }).kind, 'beacon');
});

test('gain curve: a faint whisper at hundreds of blocks, growing as you come near, full only on arrival; occlusion darkens it', () => {
  const at = (d, o = {}) => callerLevel({ d, r: 12, ...o });
  assert.equal(at(REACH + 1).gain, 0, 'silent past the reach');
  const far = at(450), mid = at(250), near = at(60), edge = at(12);
  assert.ok(far.gain > 0 && far.gain < 0.05, 'a whisper at 450 blocks: ' + far.gain);
  assert.ok(far.gain < mid.gain && mid.gain < near.gain && near.gain < edge.gain, 'grows as you approach');
  assert.ok(far.lp < mid.lp && mid.lp < near.lp, 'clearer as you approach');
  assert.ok(edge.gain <= 0.7 + 1e-9, 'the approach never opens it fully');
  const bloom = at(5, { bloom: 1 });
  assert.equal(bloom.gain, 1); assert.equal(bloom.lp, 16000);
  // monotone over the whole range
  let prev = 0; for (let d = REACH - 1; d >= 0; d -= 7) { const g = at(d).gain; assert.ok(g >= prev - 1e-12, 'monotone at ' + d); prev = g; }
  // through terrain: quieter and low-passed, never gone
  const open = at(200), hill = at(200, { occ: 4 }), wall = at(200, { occ: 0.33 });
  assert.ok(hill.gain < open.gain && hill.gain >= open.gain * 0.3 - 1e-9, 'a hill hides but never silences');
  assert.ok(hill.lp < open.lp / 3, 'a hill low-passes it'); assert.ok(wall.lp < open.lp && wall.gain > hill.gain);
});

test('occlusion ray: open air 0, a hill of rock up to the cap, a thin wall a little', () => {
  const air = { get: () => 0 };
  assert.equal(rayOcclusion(air, 0, 70, 0, 300, 80, 0), 0);
  const hill = { get: (x, y) => (x > 100 && x < 200 && y < 120 ? B.stone : 0) };
  assert.equal(rayOcclusion(hill, 0, 70, 0, 300, 80, 0), 4);
  const wall = { get: (x) => (x === 10 ? B.stone : 0) };
  const w = rayOcclusion(wall, 0, 70, 0, 30, 70, 0);
  assert.ok(w > 0.2 && w < 0.6, 'one block of wall ~1/3: ' + w);
  assert.equal(rayOcclusion(null, 0, 0, 0, 9, 9, 9), 0);
});

test('at most two voices: the two nearest sing, a current one is kept against an equal rival, visited ones count less', () => {
  const C = (id, x) => normCaller({ id, x, z: 0, kind: 'arcane_obelisk', r: 10 });
  const list = [C('a', 100), C('b', 200), C('c', 300), C('d', 150), C('e', 9000)];
  const p = pickCallers(list, 0, 0);
  assert.equal(p.length, MAX_VOICES); assert.deepEqual(p.map(o => o.c.id), ['a', 'd']);
  const eq = [C('x', 200), C('y', -200), C('z', 205)];
  assert.ok(pickCallers(eq, 0, 0, { current: ['z'] }).some(o => o.c.id === 'z'), 'hysteresis keeps the singing one');
  const v = pickCallers([C('near', 120), C('far', 170)], 0, 0, { visited: new Set(['near']), max: 1 });
  assert.equal(v[0].c.id, 'far', 'an unvisited place calls over a visited one');
});

test('danger: combat, hostiles, a boss and fear duck the choir', () => {
  assert.equal(dangerOf({}), 1);
  assert.ok(dangerOf({ combat: true }) <= 0.15);
  assert.ok(dangerOf({ hostiles: 2 }) < dangerOf({ hostiles: 1 }));
  assert.ok(dangerOf({ boss: true }) <= 0.15);
  assert.ok(dangerOf({ fear: 1 }) <= 0.25);
});

test('harmony: seeded per place, consonant (no diminished chords), voice-led in range, the loop seamless', () => {
  const seen = new Set();
  for (let s = 0; s < 60; s++) for (const fam of ['sacred', 'arcane', 'relic', 'light', 'beacon']) {
    const sp = chordSpec(s * 7919 + 3, fam);
    assert.deepEqual(sp, chordSpec(s * 7919 + 3, fam), 'deterministic');
    assert.ok(MODES[sp.mode]); seen.add(sp.mode + sp.prog.join('') + sp.rootSemi);
    for (const ch of sp.chords) { assert.equal(ch[2] - ch[0], 7, 'a perfect fifth in every chord'); const third = ch[1] - ch[0]; assert.ok(third === 3 || third === 4, 'a major or minor third'); }
    sp.voices.forEach((v, k) => v.forEach(n => assert.ok(n >= RANGES[k][0] && n <= RANGES[k][1], `part ${k} in range`)));
    for (let k = 0; k < sp.chords.length; k++) { const col = sp.voices.map(v => v[k]); assert.ok(col[1] < col[2] && col[2] < col[3], 'no crossing'); }
    for (const v of sp.voices.slice(1)) for (let k = 1; k < v.length; k++) assert.ok(Math.abs(v[k] - v[k - 1]) <= 7, 'smooth voice leading');
    assert.ok(sp.root >= 80 && sp.root <= 160);
  }
  assert.ok(seen.size > 60, 'many distinct harmonies: ' + seen.size);
  assert.equal(chordSpec(1, 'arcane').family, 'arcane'); assert.ok(['lydian', 'ionian', 'dorian'].includes(chordSpec(5, 'arcane').mode));
  assert.equal(voiceLead([[0, 4, 7]])[0][0], 0, 'the bass on the root');
  // the loop: finite, loud enough, no click at the wrap (the step across the seam like any other step)
  const ctx = new Ctx(), buf = renderChoir(ctx, chordSpec(42, 'sacred'));
  const d = buf.getChannelData(0), n = d.length; let rms = 0, maxStep = 0;
  for (let i = 0; i < n; i++) { assert.ok(Number.isFinite(d[i])); rms += d[i] * d[i]; if (i) maxStep = Math.max(maxStep, Math.abs(d[i] - d[i - 1])); }
  rms = Math.sqrt(rms / n);
  assert.ok(rms > 0.05 && rms < 0.4, 'level ' + rms); assert.ok(buf.duration > 25 && buf.duration < 50, 'loop ' + buf.duration);
  assert.ok(Math.abs(d[0] - d[n - 1]) <= maxStep * 1.05, 'seamless wrap');
});

function started() {
  const a = new Audio(); a.start();
  const ctx = a.ctx;
  const check = (what) => { assert.ok(a.liveNodes() <= BUDGET, `${what}: ${a.liveNodes()} live nodes`); assert.equal(ctx.created, a.made, `${what}: every node is accounted`); };
  return { a, ctx, check };
}

test('engine: nearest two sing on the ambience bus inside the budget, visited on arrival and remembered, the dev jump', () => {
  callers.clear();
  const { a, ctx, check } = started();
  const sites = [{ kind: 'sky_castle', x: 300, z: 0, y: 70, r: 58 }, { kind: 'tomb', x: -150, z: 40, y: 64, r: 14 }, { kind: 'levitating_rings', x: 0, z: 420, y: 66, r: 12 }, { kind: 'settlement', x: 50, z: 50, y: 64, r: 60 }];
  const player = { pos: { x: 0, y: 64, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, prev: { copy() {} }, vel: { x: 0, y: 0, z: 0, set() {} }, yaw: 0, eye: 1.6 };
  const meta = {};
  const game = { player, meta, world: { dim: 0, get: () => 0 }, gen: { st: { near: () => sites, find: () => null }, sectionTop: () => 80 }, events: { on() {}, emit() {} }, entities: { list: [] }, mods: { commands: {} }, ui: { chat() {} } };
  const S = a.callerSys; a.game = game;
  for (let k = 0; k < 400; k++) { ctx.currentTime += 0.05; S.tick(game); }      // scan, render (in-tick without an idle queue), sing
  assert.ok(S.voices.size >= 1 && S.voices.size <= MAX_VOICES, 'voices ' + S.voices.size);
  assert.ok(S.last.length <= 2 && !S.last.some(o => o.kind === 'settlement'));
  check('callers singing');
  // an engine tick runs them without an error
  a.attach(game); for (let k = 0; k < 5; k++) { ctx.currentTime += 0.05; a.tickSystem(game); }
  assert.ok(!a.callErr, 'callers tick in the engine'); assert.ok(game.mods.commands.caller?.cheat, '/caller is a cheat command');
  // arrive at the tomb: bloom, then visited (and saved in the world's meta), then the faint level for good
  player.pos.x = -150; player.pos.z = 40;
  for (let k = 0; k < 120; k++) { ctx.currentTime += 0.05; S.tick(game); }
  const id = 'tomb:-150,40';
  assert.ok(S.visited.has(id) && meta.callersVisited.includes(id), 'visited and remembered');
  const v = S.voices.get(id); assert.ok(v, 'the tomb sings');
  const bloomG = v.g;
  for (let k = 0; k < 1300; k++) { ctx.currentTime += 0.05; S.tick(game); }      // 65 s: the bloom is over
  const after = S.voices.get(id).g;
  assert.ok(after < bloomG * VISITED_MUL * 1.2 && after > 0, `quieter once visited: ${bloomG} -> ${after}`);
  // combat ducks it at once
  a.duckUntil = ctx.currentTime + 3; for (let k = 0; k < 10; k++) { ctx.currentTime += 0.05; S.tick(game); }
  assert.ok(S.voices.get(id).g < after * 0.2, 'ducked under combat');
  // a fresh engine on the same world remembers the visit
  const S2 = new Callers(a); S2.loadVisited(game); assert.ok(S2.visited.has(id));
  // the dev jump lands ahead of the nearest caller, facing it
  player.pos.x = 1000; player.pos.z = 0;
  const line = S.jump(game, 'far');
  assert.match(line, /sky_castle/); assert.ok(Math.abs(Math.hypot(player.pos.x - 300, player.pos.z) - 360) < 2);
  assert.ok(Math.abs(Math.hypot(-Math.sin(player.yaw), -Math.cos(player.yaw)) - 1) < 1e-9 && -Math.sin(player.yaw) < -0.99, 'facing the place');
  assert.match(S.jump(game, 'list'), /tomb.*visited/);
  check('callers done');
  callers.clear();
});
