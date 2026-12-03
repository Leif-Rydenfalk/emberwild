// Horror monsters (README "Horror monsters"): the voidling family and the Nightfiend (defs, spawn rules, light
// shunning, vanishing by day, eye loot by difficulty), the death system (styles, loot where the body rests, nothing
// from a vanished mob), the risen's rotten cursed flesh (properties, eating, stacking, save round trip).
// Run: node test/run.mjs test/horror-mobs.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import '../src/gameplay_blocks.js';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/mobs/folk.js';
import '../src/mobs/realm.js';
import '../src/mobs/realm_folk.js';
import { SPAWNS, weightOf, headroom } from '../src/spawns.js';
import * as H from '../src/mobs/horror.js';
import * as D from '../src/mobs/death.js';
import * as IP from '../src/itemprops.js';
import * as ES from '../src/magic/essence.js';
import { migrateStack, mobDropCount } from '../src/enchant.js';
import { mulberry } from '../src/noise.js';

const ctxOf = (difficulty, seed = 3, looting = 0) => ({ difficulty, looting, rng: mulberry(seed), game: null });
const avgEyes = (type, diff, n = 4000) => { const c = ctxOf(diff, 11); let s = 0, mx = 0, mn = 9; for (let i = 0; i < n; i++) { const k = H.eyeCount(type, c); s += k; mx = Math.max(mx, k); mn = Math.min(mn, k); } return { avg: s / n, mx, mn }; };

test('voidling family and Nightfiend: defs, sizes, light rules, own loot rules', () => {
  for (const t of ['voidling', 'void_gaunt', 'void_watcher', 'nightfiend']) assert.ok(MOBS[t], t);
  assert.ok(MOBS.void_gaunt.h > MOBS.voidling.h && MOBS.void_watcher.h > MOBS.void_gaunt.h, 'each taller');
  assert.ok(MOBS.void_watcher.h >= 5 && MOBS.nightfiend.h >= 4);
  for (const t of ['voidling', 'void_gaunt', 'void_watcher']) { assert.equal(MOBS[t].shunsLight, true); assert.equal(typeof MOBS[t].loot, 'function'); assert.equal(D.styleOf(MOBS[t]), 'dissolve'); }
  assert.equal(MOBS.nightfiend.vanish, 'day');
  assert.ok(MOBS.nightfiend.health >= 60 && MOBS.nightfiend.damage >= 10);
});

test('eyes: rarer for a voidling, sure for the tall ones, more on hard', () => {
  const vn = avgEyes('voidling', 'normal'), ve = avgEyes('voidling', 'easy'), vh = avgEyes('voidling', 'hard');
  assert.ok(vn.avg > 0.4 && vn.avg < 0.6 && vn.mx === 1, 'a voidling: one eye about half the time ' + vn.avg);
  assert.ok(ve.avg < vn.avg && vh.avg > vn.avg);
  const gn = avgEyes('void_gaunt', 'normal'), gh = avgEyes('void_gaunt', 'hard');
  assert.equal(gn.mn, 1, 'a gaunt always gives one'); assert.ok(gn.avg > 1.15 && gn.avg < 1.35 && gn.mx === 2); assert.ok(gh.avg > gn.avg);
  const wh = avgEyes('void_watcher', 'hard');
  assert.equal(wh.mn, 2, 'a watcher on hard: two sure');
  // looting raises the chance
  const c0 = ctxOf('normal', 5, 0), c3 = ctxOf('normal', 5, 3); let a = 0, b = 0; for (let i = 0; i < 3000; i++) { a += H.eyeCount('voidling', c0); b += H.eyeCount('voidling', c3); }
  assert.ok(b > a * 1.3);
  // the full roll through the death system: only real, counted items
  const loot = D.rollLoot(MOBS.nightfiend, { pos: { x: 0, y: 0, z: 0 } }, ctxOf('normal', 9), mobDropCount);
  assert.ok(loot.length && loot.every(([id, n]) => ITEM(id) && n > 0));
  assert.ok(loot.some(([id]) => id === B.ember_core));
});
const ITEM = (id) => id !== undefined && id !== null;

test('spawn rows: dark only, the tall ones by danger, night and room; voidlings rarer', () => {
  const rows = SPAWNS.overworld.monster, row = t => rows.find(r => r.type === t && (t !== 'voidling' || r.base));
  const base = { cat: 'monster', biome: 'plains', dark: true, night: true, cave: false, moon: 4, difficulty: 'normal', solid: true, ground: 'grass', danger: 1.2 };
  assert.ok(row('voidling').w <= 5);
  assert.ok(weightOf(row('void_watcher'), base) > 0 && weightOf(row('nightfiend'), base) > 0);
  assert.equal(weightOf(row('void_watcher'), { ...base, night: false, cave: true }), 0, 'no watcher in caves');
  assert.equal(weightOf(row('nightfiend'), { ...base, night: false }), 0, 'no fiend by day');
  assert.equal(weightOf(row('nightfiend'), { ...base, dark: false }), 0, 'never in light');
  assert.equal(weightOf(row('void_gaunt'), { ...base, danger: 0.3 }), 0, 'not in the gentle land');
  assert.ok(weightOf(row('void_gaunt'), { ...base, night: false, cave: true }) > 0, 'a gaunt lives in caves by day');
  assert.ok(weightOf(row('void_watcher'), { ...base, moon: 4 }) > weightOf(row('void_watcher'), { ...base, moon: 0 }), 'darker moons');
  const tot = rows.reduce((a, r) => a + weightOf(r, base), 0);
  assert.ok(weightOf(row('nightfiend'), base) / tot < 0.01 && weightOf(row('void_watcher'), base) / tot < 0.01, 'rare');
  const w = new FakeWorld(); w.set(0, 3, 0, B.stone);
  assert.equal(headroom(w, 0, 0, 0, 5), false); assert.equal(headroom(w, 0, 0, 0, 3), true);
});

// a world: grass at y 63 over stone, a cave hall at y 40-46 under x, z -16..20
function caveWorld({ cave = true } = {}) {
  const w = new FakeWorld({ fill: (x, y, z) => (y <= 63 ? (cave && y >= 40 && y <= 46 && x >= -16 && x <= 20 && z >= -16 && z <= 20 ? 0 : B.stone) : 0) });
  w.blockLightAt = () => 0; w.skyLightAt = (x, y, z) => (w.skyExposed(Math.floor(x), Math.floor(y), Math.floor(z)) ? 15 : 0);
  return w;
}
function fakeE(type, w, daylight = 1) {
  const g = { world: w, daylight, events: { emit() {} }, particles: null, audio: null, ticks: 0, player: { pos: { x: 0, y: 64, z: 0 } } };
  const E = { game: g, list: [], drops: [], dropItem(id, n, x, y, z, extra) { const d = { id, n, extra, pos: { x, y, z }, vel: { x: 0.1, y: 0.2, z: 0.1 } }; this.drops.push(d); return d; }, xp: 0, spawnXp(g2, x, y, z, n) { this.xp += n; } };
  g.scene = true; g.entities = E;
  const pos = { x: 6.5, y: 64, z: 6.5, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; } };
  const e = { id: 7, type, def: MOBS[type], pos, prev: { copy() {} }, vel: { set() {} }, h: MOBS[type].h, w: MOBS[type].w, yaw: 0, health: MOBS[type].health };
  E.list.push(e);
  return { g, E, e };
}

test('light fights evil: by day a voidling blinks into a dark cave, with no cave it fades; a fiend burns off at dawn', () => {
  { const { E, e } = fakeE('void_gaunt', caveWorld());
    assert.equal(H.exposure(E.game, e), 'sun');
    assert.equal(H.shunTick(E, e, mulberry(2)), 'blink');
    assert.ok(e.pos.y >= 40 && e.pos.y <= 46 && !e.dead, 'it stands in the cave: y ' + e.pos.y);
    assert.equal(H.exposure(E.game, e), null, 'and is dark there'); }
  { const { E, e } = fakeE('voidling', caveWorld({ cave: false }));
    assert.equal(H.shunTick(E, e, mulberry(2)), 'wait');
    assert.equal(H.shunTick(E, e, mulberry(3)), 'vanish');
    assert.ok(e.dead && e.vanishing && e.deathLoot.length === 0 && e.deathXp === 0, 'gone without loot'); }
  { const { E, e } = fakeE('void_watcher', caveWorld(), 0.05);   // night on the surface: at home
    assert.equal(H.shunTick(E, e), null); assert.ok(!e.dead);
    E.game.world.blockLightAt = () => 12;                        // a torch close by
    assert.equal(H.exposure(E.game, e), 'torch'); }
  { const { E, e } = fakeE('nightfiend', caveWorld(), 0.05);
    assert.equal(H.shunTick(E, e), null, 'at night it stays');
    E.game.daylight = 0.8;
    assert.equal(H.shunTick(E, e), 'vanish');
    assert.equal(e.deathStyle, 'burn');
    for (let k = 0; k < 40; k++) { e.dead++; D.deathTick(E, e); }
    assert.equal(E.drops.length, 0, 'no loot, no remains'); assert.equal(E.xp, 0); }
});

test('death: style by body, loot spills where the body rests (after the fall, softly), never in a wall', () => {
  assert.equal(D.styleOf(MOBS.mirewalker), 'collapse');
  assert.equal(D.styleOf(MOBS.bone_archer), 'crumble');
  assert.equal(D.styleOf(MOBS.cinder_imp), 'burn');
  assert.equal(D.styleOf(MOBS.voidling), 'dissolve');
  assert.equal(D.styleOf(MOBS.woolback, { burn: 30 }), 'burn', 'what dies burning, burns');
  for (const [type, d] of Object.entries(MOBS)) assert.ok(D.STYLES.includes(D.styleOf(d)), type);
  const w = new FakeWorld({ fill: (x, y) => (y < 64 ? B.stone : 0) });
  const { E, e } = fakeE('mirewalker', w, 0.1); e.pos.set(0.5, 64, 0.5); e.yaw = 0;
  D.beginDeath(E, e, [[B.raw_meat, 2, H.ROTTEN]], 5); e.dead = 1;
  assert.equal(e.deathStyle, 'collapse');
  for (let k = 0; k < D.LOOT_AT.collapse - 2; k++) { e.dead++; D.deathTick(E, e); }
  assert.equal(E.drops.length, 0, 'nothing pops at the moment of death');
  for (let k = 0; k < 30; k++) { e.dead++; D.deathTick(E, e); }
  assert.equal(E.drops.length, 1); assert.equal(E.xp, 5);
  const d = E.drops[0];
  assert.ok(d.pos.x < 0.5 && Math.abs(d.pos.x - 0.5) > 0.3, 'at the torso, out where it fell (local -x at yaw 0): ' + d.pos.x);
  assert.ok(Math.abs(d.vel.x) < 0.05 && d.vel.y < 0.1, 'a soft spill');
  assert.deepEqual(d.extra, H.ROTTEN);
  // a wall where it would fall: the loot stays at the feet
  w.set(-1, 64, 0, B.stone);
  const f = fakeE('mirewalker', w, 0.1); f.e.pos.set(0.5, 64, 0.5); D.beginDeath(f.E, f.e, [[B.bone, 1]], 0); f.e.dead = 1;
  for (let k = 0; k < 40; k++) { f.e.dead++; D.deathTick(f.E, f.e); }
  assert.equal(f.E.drops[0].pos.x > 0 && f.E.drops[0].pos.x < 1, true);
});

test('rotten flesh: the risen drop rotten cursed meat; same kind, stacks, nauseates, a quarter of the food, saves', () => {
  for (const t of ['mirewalker', 'dune_walker']) { const r = MOBS[t].drops.find(x => x[0] === B.raw_meat); assert.ok(r && r[4]?.pr?.rotten === 3 && r[4].pr.cursed === 1, t); }
  assert.ok(!MOBS.woolback.drops.some(x => x[4]), 'animals keep plain meat');
  const st = { id: B.raw_meat, n: 1, pr: { rotten: 3, cursed: 1 } };
  assert.match(IP.propName(st), /Rotten/); assert.match(IP.propName(st), /Raw Meat/);
  assert.equal(IP.foodMulOf(st.pr), 0.25); assert.equal(IP.foodMulOf(null), 1);
  assert.ok(IP.eatsProps({ rotten: 1 }));
  const got = []; const p = { fx: { add: (n, l, t, k) => got.push(n) } };
  IP.eatProps(p, st.pr, null, null, () => 0);
  assert.ok(got.includes('nausea') && got.includes('hunger') && got.includes('poison'));
  assert.equal(IP.markOf(st), 'rotten');
  // same kind: stacks with plain meat, the rotten one on top in its own run
  assert.ok(ES.canMerge({ id: B.raw_meat, n: 3 }, st));
  const plain = { id: B.raw_meat, n: 3 }; ES.mixInto(plain, { ...st }, 1); plain.n += 1;   // (as the ground merge and the inventory do: mixInto keeps the runs, the caller the count)
  assert.equal(plain.n, 4); assert.deepEqual(IP.topProps(plain), st.pr); assert.equal(IP.countProp(plain, 'rotten'), 1);
  const back = migrateStack(JSON.parse(JSON.stringify(plain)));
  assert.deepEqual(back, plain, 'save round trip');
});

test('xp soul motes: particles only, bounded, muted colours, a glint on pickup', async () => {
  const X = await import('../src/xporbs.js');
  const out = []; const P = { emit: (o) => { out.push(o); return out.length; } };
  const o = X.makeOrb(0, 64, 0, 37); o.phase = 1;
  let n = 0; for (let t = 0; t < 40; t++) n += X.emitOrb(P, o, t, 99);
  assert.equal(n, out.length); assert.ok(n > 40 && n < 200);
  for (const p of out) { assert.ok(p.em && p.spr !== undefined && Number.isFinite(p.x)); const c = p.c; assert.ok(c.g > 0.7 && c.r <= 0.96 && c.b >= 0.47, 'teal to gold, never lime'); }
  assert.equal(X.emitOrb(P, o, 0, 0), 0, 'no budget, nothing');
  assert.equal(X.emitOrb(null, o, 0, 9), 0, 'no particle system (node), nothing');
  assert.ok(!('mesh' in o) || o.mesh === null, 'no mesh');
});

test('ghosts: haunts ruins in the dark, never meat, fades when stared at, the sun unmakes it, voices render', async () => {
  const G = await import('../src/mobs/ghost.js');
  const S = await import('../src/audio/ghost.js');
  const { AI } = await import('../src/registry.js');
  const d = MOBS.ghost; assert.ok(d && d.fly && d.undead && d.death === 'dissolve' && d.vanish === 'sun');
  const rows = SPAWNS.overworld.monster.filter(r => r.type === 'ghost');
  const base = { cat: 'monster', biome: 'plains', dark: true, night: true, cave: false, moon: 0, difficulty: 'normal', solid: true, ground: 'stone', danger: 1 };
  const w = (c) => rows.reduce((a, r) => a + weightOf(r, c), 0);
  assert.ok(w({ ...base, structure: 'castle' }) > 30 * w({ ...base, structure: null }), 'mostly where the dead are');
  assert.equal(w({ ...base, dark: false, structure: 'castle' }), 0, 'never in light');
  assert.equal(w({ ...base, night: false, structure: null }), 0, 'not in the open by day');
  for (let i = 0; i < 200; i++) for (const [id] of D.rollLoot(d, {}, ctxOf('hard', i, 3), mobDropCount)) assert.ok(id !== B.raw_meat && id !== B.cooked_meat, 'never meat');
  // stared at: it fades
  const wld = new FakeWorld({ fill: (x, y) => (y < 64 ? B.stone : 0) });
  const pl = { pos: { x: 0, y: 64, z: 0 }, yaw: 0, pitch: 0, eye: 1.6, hurt: () => true, fx: { add() {} } };
  const g = { world: wld, player: pl, ticks: 0, daylight: 0.05, audio: null };
  const vel = { x: 0, y: 0, z: 0, multiplyScalar(k) { this.x *= k; this.y *= k; this.z *= k; return this; } };
  const e = { id: 2, type: 'ghost', def: d, pos: { x: 0, y: 64.2, z: -6 }, vel, ai: { cd: 0 }, h: d.h };
  const c = (o) => ({ dx: pl.pos.x - e.pos.x, dy: pl.pos.y - e.pos.y, dz: pl.pos.z - e.pos.z, dist: Math.hypot(pl.pos.x - e.pos.x, pl.pos.z - e.pos.z), target: true, game: g, face() {}, ...o });
  assert.equal(G.staredAt(pl, e), true);
  for (let k = 0; k < 15; k++) { g.ticks++; AI.ghost(null, e, c()); }
  assert.ok(e.ghostA < 0.5, 'faded: ' + e.ghostA);
  pl.yaw = Math.PI; assert.equal(G.staredAt(pl, e), false);
  for (let k = 0; k < 60; k++) { g.ticks++; AI.ghost(null, e, c()); }
  assert.ok(e.ai.fade > 0.8, 'back when you look away');
  // the sun unmakes it
  const f = fakeE('ghost', caveWorld({ cave: false }), 1);
  assert.equal(H.shunTick(f.E, f.e), 'vanish'); assert.equal(f.e.deathLoot.length, 0);
  for (const n of S.GHOST_NAMES) { const o = S.renderGhost(n, 1); let pk = 0, e2 = 0; for (const v of o.L) { assert.ok(Number.isFinite(v)); pk = Math.max(pk, Math.abs(v)); e2 += v * v; } assert.ok(pk <= 1.0001 && e2 / o.n > 1e-4, n); }
});

test('rift trap: sigil block, rare placement in deadly evil places only, trigger, target depth, sealed pocket', async () => {
  await import('../src/content/horror.js');
  const T = await import('../src/systems/dreadtrap.js');
  const EV = await import('../src/structgen/evil.js');
  const { TEX } = await import('../src/blocks.js');
  assert.ok(B.dread_sigil !== undefined && B.spent_sigil !== undefined);
  assert.equal(BLOCKS[B.dread_sigil].drop, 0); assert.ok(BLOCKS[B.dread_sigil].hardness >= 50);
  // placement: none in gentle places, a few in a hundred deadly ones, deterministic, never in the keep
  const rooms = [{ tag: 'keep', x0: 0, x1: 10, z0: 0, z1: 10, y0: 70 }, { tag: 'hall', x0: 20, x1: 28, z0: 0, z1: 8, y0: 70 }];
  let n = 0; for (let id = 0; id < 4000; id++) { const r = EV.sigilRoom({ id }, rooms, rooms[0], 0.9); if (r) { n++; assert.ok(r[0] > 20 && r[0] < 28 && r[1] === 70); assert.deepEqual(EV.sigilRoom({ id }, rooms, rooms[0], 0.9), r); } }
  assert.ok(n > 4000 * 0.03 && n < 4000 * 0.08, 'a few in a hundred: ' + n);
  for (let id = 0; id < 2000; id++) assert.equal(EV.sigilRoom({ id }, rooms, rooms[0], 0.4), null, 'never where the host is weak');
  // trigger and target
  const w = new FakeWorld({ fill: (x, y) => (y < 64 ? B.stone : 0) }); w.set(5, 63, 5, B.dread_sigil);
  assert.deepEqual(T.onSigil(w, { pos: { x: 5.5, y: 64, z: 5.5 }, onGround: true }), [5, 63, 5]);
  assert.equal(T.onSigil(w, { pos: { x: 7.5, y: 64, z: 5.5 }, onGround: true }), null);
  const r = mulberry(4);
  for (let k = 0; k < 500; k++) { const t = T.pickTarget(5, 64, 5, r); assert.ok(64 - t.y >= 300 && 64 - t.y <= 1000 && t.y >= T.TRAP.floor && Math.abs(t.x - 5) <= 6); }
  // the pocket: air inside, solid round it even where there was water or a cave
  const w2 = new FakeWorld({ fill: (x, y, z) => (x > 1 ? 0 : x === 1 ? B.water : B.stone) });
  T.carvePocket(w2, 0, -500, 0);
  for (let a = -1; a <= 1; a++) for (let b = 0; b <= 2; b++) for (let c = -1; c <= 1; c++) if (!(a === 1 && b === 0 && c === 1)) assert.equal(w2.get(a, -500 + b, c), 0);
  for (const [a, b, c] of [[2, 0, 0], [0, -1, 0], [0, 3, 0], [-2, 1, 0], [0, 1, 2]]) assert.ok(BLOCKS[w2.get(a, -500 + b, c)]?.solid, 'sealed ' + [a, b, c]);
  assert.ok(BLOCKS[w2.get(1, -500, 1)]?.light > 0, 'a little light');
  const S = await import('../src/audio/ghost.js');
  for (const nm of ['toll', 'dread', 'rift']) { const o = S.renderGhost(nm, 2); let pk = 0; for (const v of o.L) pk = Math.max(pk, Math.abs(v)); assert.ok(pk > 0.1 && pk <= 1.0001, nm); }
});
