// Fishing, the classic Java way (src/fishing.js): timing ranges, rain and roof, Lure, Luck of the Sea, loot weights,
// the open-water rule, hooking and pulling, durability, the line breaking. Node only: the whole registry is loaded
// the way the smoke does (every module src/main.js imports), so every loot item resolves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { installStubs, mapThree } from './smoke.mjs';
import { FakeWorld, fakeGame } from './fakeworld.mjs';

installStubs(); mapThree();
const root = path.resolve(new URL('..', import.meta.url).pathname);
const mainSrc = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
for (const s of [...mainSrc.matchAll(/^import\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm)].map(m => m[1]).filter(s => s.startsWith('.'))) {
  try { await import(path.join(root, 'src', s)); } catch { /* a browser-only module: the registry parts still load */ }
}
const { ITEMS, BY_NAME: B } = await import('../src/blocks.js');
const Fi = await import('../src/fishing.js');
Fi.install();

function rng(seed = 1) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const vec = (x, y, z) => ({ x, y, z, set(a, b, c) { this.x = a; this.y = b; this.z = c; } });
// an open sea: water from y=-6 to y=0, sand below, air above
const sea = () => new FakeWorld({ fill: (x, y) => (y < -6 ? B.sand : y <= 0 ? B.water : 0) });
// ticks from a bobber on the water until its first bite
function biteTicks(world, { seed, lure = 0, env = {} }) {
  const b = new Fi.Bobber(0.5, 0.9, 0.5, 0, 0, 0, { lure, rng: rng(seed) });
  for (let t = 1; t < 5000; t++) { b.step(world, env); if (b.fx.some(f => f.k === 'bite')) return { t, b }; }
  return { t: Infinity, b };
}
const stats = (xs) => ({ min: Math.min(...xs), max: Math.max(...xs), mean: xs.reduce((a, b) => a + b, 0) / xs.length });

test('timing: 100-600 lured + 20-80 approach ticks (6-34 s), the bite window 20-40 ticks', () => {
  const R = rng(2); let lo = 1e9, hi = -1e9;
  for (let i = 0; i < 5000; i++) { const d = Fi.biteDelay(R); lo = Math.min(lo, d); hi = Math.max(hi, d); }
  assert.ok(lo >= 100 && hi <= 600 && lo < 110 && hi > 590, `${lo}..${hi}`);
  const s = stats(Array.from({ length: 400 }, (_, i) => biteTicks(sea(), { seed: 10 + i }).t));
  assert.ok(s.min >= 120 && s.max <= 682, `bite after ${s.min}..${s.max} ticks`);
  assert.ok(Math.abs(s.mean - 401) < 25, `mean ${s.mean} (classic ~400 ticks = 20 s)`);
  // the reel window
  const { b } = biteTicks(sea(), { seed: 5 }); let open = 0;
  while (b.state === 'bite' || b.nibble > 0) { b.step(sea()); open++; }
  assert.ok(open >= 19 && open <= 40, `window ${open}`); assert.equal(b.state, 'float');
});

test('rain shortens the wait (~1/1.25), no open sky lengthens it (~2x); works in rain on any water', () => {
  const mean = (env) => stats(Array.from({ length: 300 }, (_, i) => biteTicks(sea(), { seed: 500 + i, env }).t)).mean;
  const base = mean({}), rain = mean({ raining: () => true }), roof = mean({ seesSky: () => false });
  assert.ok(Math.abs(rain / base - 0.8) < 0.06, `rain ${rain} vs ${base}`);
  assert.ok(Math.abs(roof / base - 2) < 0.2, `roof ${roof} vs ${base}`);
  // a real roof over the bobber does the same through world.skyExposed
  const w = sea(); for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) w.set(x, 4, z, B.stone);
  const roofed = stats(Array.from({ length: 150 }, (_, i) => biteTicks(w, { seed: 900 + i }).t)).mean;
  assert.ok(roofed > base * 1.6, `roofed ${roofed}`);
  // flowing water floats and bites too
  const flow = new FakeWorld({ fill: (x, y) => (y < 0 ? B.sand : y === 0 ? B.water_flow_3 : 0) });
  assert.ok(biteTicks(flow, { seed: 3 }).t < 1000);
});

test('Lure: -100 ticks (5 s) per level from the lured wait', () => {
  for (const L of [1, 2, 3]) assert.equal(Fi.biteDelay(() => 0.5, L), Fi.biteDelay(() => 0.5, 0) - 100 * L);
  const m = (lure) => stats(Array.from({ length: 300 }, (_, i) => biteTicks(sea(), { seed: 2000 + i, lure }).t)).mean;
  const m0 = m(0), m3 = m(3);
  // lure III: E[max(0, U(100..600) - 300)] + E[approach] + 1 ~ 90 + 50 + 1
  assert.ok(Math.abs(m3 - 141) < 20, `lure III mean ${m3}`); assert.ok(m0 - m3 > 220);
});

test('loot weights: fish 85 / junk 10 / treasure 5, quality -1 / -2 / +2 per luck, floor at 0', () => {
  assert.deepEqual(Fi.categoryWeights(0), { fish: 85, junk: 10, treasure: 5 });
  assert.deepEqual(Fi.categoryWeights(1), { fish: 84, junk: 8, treasure: 7 });
  assert.deepEqual(Fi.categoryWeights(3), { fish: 82, junk: 4, treasure: 11 });
  assert.deepEqual(Fi.categoryWeights(6), { fish: 79, junk: 0, treasure: 17 });
  const o3 = Fi.categoryOdds(3); assert.ok(Math.abs(o3.fish - 84.54) < 0.01 && Math.abs(o3.junk - 4.12) < 0.01 && Math.abs(o3.treasure - 11.34) < 0.01);
  const N = 20000;
  for (const luck of [0, 3]) {
    const R = rng(100 + luck), c = { fish: 0, junk: 0, treasure: 0 }, want = Fi.categoryOdds(luck);
    for (let i = 0; i < N; i++) { const r = Fi.rollCatch(R, luck); assert.ok(r.id !== undefined && ITEMS[r.id], 'loot resolves'); c[r.cat]++; }
    for (const k of Object.keys(c)) assert.ok(Math.abs(c[k] / N * 100 - want[k]) < 0.8, `${k} luck ${luck}: ${c[k] / N * 100}`);
  }
  // inside each table: the classic entry weights, every entry a real item
  for (const [cat, list] of Object.entries(Fi.LOOT)) for (const [n] of list) assert.ok(B[n] !== undefined, `${cat}: ${n} exists`);
  const R = rng(7), fish = {}; let nf = 0;
  for (let i = 0; i < 40000; i++) { const r = Fi.rollCatch(R, 0); if (r.cat === 'fish') { fish[ITEMS[r.id].name] = (fish[ITEMS[r.id].name] || 0) + 1; nf++; } }
  for (const [n, w] of [['silverfin', 60], ['rosefin', 25], ['glassfish', 2], ['spinepuff', 13]]) assert.ok(Math.abs(fish[n] / nf * 100 - w) < 1.2, `${n} ${fish[n] / nf * 100}`);
});

test('junk and treasure details: ink sacs x10, worn boots and rods, a flask of water, bamboo only in rainforest, treasure enchanted at 30', () => {
  const R = rng(11), seen = {};
  for (let i = 0; i < 60000; i++) {
    const r = Fi.rollCatch(R, 3, { jungle: false }), n = ITEMS[r.id].name; (seen[r.cat + ':' + n] ||= []).push(r);
  }
  assert.ok(!seen['junk:bamboo'], 'no bamboo outside the rainforest');
  assert.ok(seen['junk:ink_sac'].every(r => r.n === 10));
  assert.ok(seen['junk:potion'].every(r => r.extra?.dmg === 0), 'water flask (brewing code 0)');
  const D = ITEMS[B.leather_boots].durability;
  assert.ok(seen['junk:leather_boots'].every(r => r.extra.dmg >= Math.floor(0.1 * D) - 1 && r.extra.dmg < D), 'boots keep 0-90% durability');
  const bows = seen['treasure:bow'], BD = ITEMS[B.bow].durability;
  assert.ok(bows.length > 20 && bows.every(r => r.extra.ench && Object.keys(r.extra.ench).length >= 1), 'treasure bows are enchanted');
  assert.ok(bows.every(r => r.extra.dmg >= Math.floor(0.75 * BD) - 1), 'treasure bows keep 0-25% durability');
  assert.ok(seen['treasure:enchanted_book'].every(r => r.extra.ench));
  for (const n of ['name_tag', 'spiral_shell', 'saddle']) assert.ok(seen['treasure:' + n]?.length > 10, n);
  let bamboo = 0; const J = rng(12); for (let i = 0; i < 20000; i++) { const r = Fi.rollCatch(J, 0, { jungle: true }); if (ITEMS[r.id].name === 'bamboo') bamboo++; }
  assert.ok(Math.abs(bamboo / 20000 * 100 - 10 * 10 / 110) < 0.35, `bamboo ${bamboo / 200}%`);
});

test('open water: 5x5 of water sources below and air above; else no treasure', () => {
  assert.equal(Fi.openWaterAt(sea(), 0, 0, 0), true);
  const pond = new FakeWorld({ fill: (x, y, z) => (y <= 0 && y >= -3 && Math.abs(x) <= 1 && Math.abs(z) <= 1 ? B.water : y <= 0 ? B.dirt : 0) });
  assert.equal(Fi.openWaterAt(pond, 0, 0, 0), false, 'a 3x3 pond is not open water');
  const lily = sea(); lily.set(2, 1, 2, B.lily_pad); assert.equal(Fi.openWaterAt(lily, 0, 0, 0), true, 'lily pads count as air');
  const reed = sea(); reed.set(-2, 1, 0, B.stone); assert.equal(Fi.openWaterAt(reed, 0, 0, 0), false, 'a block above the surface in the 5x5');
  const flow = sea(); flow.set(1, -1, 1, B.water_flow_2); assert.equal(Fi.openWaterAt(flow, 0, 0, 0), false, 'flowing water is not a source');
  const shallow = new FakeWorld({ fill: (x, y) => (y < 0 ? B.sand : y === 0 ? B.water : 0) });
  assert.equal(Fi.openWaterAt(shallow, 0, 0, 0), false, 'one block deep: the layer below is sand');
  // the weights: treasure gone, fish and junk keep theirs (85 / 10 of 95)
  assert.deepEqual(Fi.categoryWeights(3, false), { fish: 82, junk: 4, treasure: 0 });
  const R = rng(4); for (let i = 0; i < 5000; i++) assert.notEqual(Fi.rollCatch(R, 3, { openWater: false }).cat, 'treasure');
  // a bobber in the pond ends its approach with openWater false, in the sea true
  const p = biteTicks(pond, { seed: 8 }).b, s = biteTicks(sea(), { seed: 8 }).b;
  assert.equal(p.openWater, false); assert.equal(s.openWater, true);
});

test('the approach: a wake runs into the bobber, then the bite splashes and pulls it under', () => {
  const b = new Fi.Bobber(0.5, 0.9, 0.5, 0, 0, 0, { rng: rng(21) }), w = sea(); const wake = [];
  let y0 = null, bitten = false, minY = 9;
  for (let t = 0; t < 3000 && !bitten; t++) { b.step(w); for (const f of b.fx) { if (f.k === 'wake') wake.push(Math.hypot(f.x - b.pos.x, f.z - b.pos.z)); if (f.k === 'bite') bitten = true; } if (b.phase === 'wait') y0 = b.pos.y; }
  assert.ok(bitten && wake.length >= 2 * 19, `wake ${wake.length}`);
  assert.ok(wake[0] > 1.9 && wake[0] <= 8 && wake[wake.length - 1] < 0.25, `the wake comes in: ${wake[0]} -> ${wake[wake.length - 1]}`);
  for (let t = 0; t < 15; t++) { b.step(w); minY = Math.min(minY, b.pos.y); }
  assert.ok(Math.abs(y0 - 8 / 9) < 0.15, `floats at the surface ${y0}`); assert.ok(minY < y0 - 0.1, `dips under ${minY} < ${y0}`);
});

// ---------- in the game: cast, reel, wear, hook, line break ----------
function mkGame(world) {
  const g = fakeGame(world); g.drops = [];
  g.entities = { list: [], drops: g.drops, dropItem(id, n, x, y, z, extra) { g.drops.push({ id, n, extra, pos: vec(x, y, z), vel: vec(0, 0, 0), w: 0.25, h: 0.25 }); } };
  g.player = { pos: vec(0.5, 1, -4.5), yaw: Math.PI, pitch: -0.3, eye: 1.62, mode: 'survival', sel: 0, inv: [{ id: B.fishing_rod, n: 1, dmg: 0 }], offhand: [null], xp: 0,
    held() { return this.inv[this.sel]; }, addXp(n) { this.xp += n; }, damageHeld(n) { const s = this.inv[this.sel]; s.dmg += n; }, fx: { luck: () => 0 } };
  return g;
}
const shore = () => new FakeWorld({ fill: (x, y, z) => (z < -2 ? (y <= 0 ? B.stone : 0) : y < -6 ? B.sand : y <= 0 ? B.water : 0) });
const rod = (g) => ITEMS[B.fishing_rod].onUse({ game: g, stack: g.player.held() });
const sys = (g, n) => { for (let i = 0; i < n; i++) Fi.fishingSystem.tick(g); };

test('cast: the classic throw lands in the water ahead; reel with nothing costs nothing', () => {
  const t = Fi.throwFrom({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 0, () => 0.5);
  assert.ok(Math.abs(Math.hypot(t.vx, t.vz) - 1.1) < 0.01 && Math.abs(t.vy) < 1e-9 && Math.abs(t.z + 0.3) < 1e-9, 'flat: 0.6 + 0.5 along the look');
  const g = mkGame(shore()); rod(g); const b = Fi.activeBobber(); assert.ok(b);
  sys(g, 60); assert.ok(b.state === 'float' || b.state === 'bite', b.state); assert.ok(b.pos.z > -2, 'over the water');
  rod(g); assert.equal(Fi.activeBobber(), null); assert.equal(g.player.inv[0].dmg, 0, 'nothing on the line: free');
});

test('durability: a catch -1 (and 1-6 XP, the item flies to you), on the ground -2, a mob -5, an item -3', () => {
  const g = mkGame(shore()); rod(g); const b = Fi.activeBobber();
  let t = 0; while (b.state !== 'bite' && t++ < 3000) sys(g, 1);
  rod(g); assert.equal(g.player.inv[0].dmg, 1); assert.equal(g.drops.length, 1); assert.ok(g.player.xp >= 1 && g.player.xp <= 6);
  assert.ok(g.events.list.some(e => e[0] === 'fish'));
  // on the ground
  const g2 = mkGame(FakeWorld.flat(B.grass, 0)); g2.player.pos.set(0.5, 1, 0.5); rod(g2); sys(g2, 60);
  assert.equal(Fi.activeBobber().state, 'ground'); rod(g2); assert.equal(g2.player.inv[0].dmg, 2);
  // a mob in the way: hooked, follows it, pulled toward you by 0.1 x the gap
  const g3 = mkGame(FakeWorld.flat(B.grass, 0)); g3.player.pos.set(0.5, 1, 0.5); g3.player.pitch = 0;
  const mob = { type: 'zombie', def: { health: 20 }, health: 20, pos: vec(0.5, 1, 3.5), vel: vec(0, 0, 0), w: 0.6, h: 1.95 }; g3.entities.list.push(mob);
  rod(g3); sys(g3, 10); const hb = Fi.activeBobber(); assert.equal(hb.state, 'hooked'); assert.equal(hb.hookedIn, mob);
  mob.pos.set(1.5, 1, 3.5); sys(g3, 1); assert.ok(Math.abs(hb.pos.x - 1.5) < 1e-9, 'the hook rides the mob');
  rod(g3); assert.equal(g3.player.inv[0].dmg, 5); assert.ok(Math.abs(mob.vel.z + 0.3) < 1e-9 && Math.abs(mob.vel.x + 0.1) < 1e-9, `pulled ${mob.vel.x},${mob.vel.z}`);
  // a dropped item
  const g4 = mkGame(FakeWorld.flat(B.grass, 0)); g4.player.pos.set(0.5, 1, 0.5); g4.player.pitch = 0;
  g4.entities.dropItem(B.stick, 1, 0.5, 2.35, 3.5); rod(g4); sys(g4, 10); assert.equal(Fi.activeBobber().state, 'hooked');
  rod(g4); assert.equal(g4.player.inv[0].dmg, 3); assert.ok(g4.drops[0].vel.z < -0.2);
});

test('the line breaks beyond 32 blocks, when the rod leaves your hands, in another world; a grounded hook lasts 1200 ticks', () => {
  const g = mkGame(shore()); rod(g); sys(g, 40);
  g.player.pos.set(0.5, 1, -40); sys(g, 1); assert.equal(Fi.activeBobber(), null, 'snapped at distance');
  assert.equal(g.player.inv[0].dmg, 0, 'a broken line costs nothing');
  const g2 = mkGame(shore()); rod(g2); sys(g2, 5); g2.player.sel = 1; sys(g2, 1); assert.equal(Fi.activeBobber(), null, 'rod put away');
  const g3 = mkGame(shore()); g3.player.inv[1] = null; g3.player.offhand[0] = g3.player.inv[0]; g3.player.inv[0] = null;
  ITEMS[B.fishing_rod].onUse({ game: g3, stack: g3.player.offhand[0] }); sys(g3, 5); assert.ok(Fi.activeBobber(), 'the off hand holds it');
  g3.world.dim = 1; sys(g3, 1); assert.equal(Fi.activeBobber(), null, 'another world');
  const g4 = mkGame(FakeWorld.flat(B.grass, 0)); g4.player.pos.set(0.5, 1, 0.5); rod(g4); sys(g4, 1199);
  assert.ok(Fi.activeBobber()); sys(g4, 40); assert.equal(Fi.activeBobber(), null, 'a hook lying on a block is gone after 1200 ticks');
});

test('enchant effects: the rod\'s Lure and Luck of the Sea and the Luck effect reach the bobber', () => {
  const g = mkGame(shore()); g.player.inv[0].ench = { lurecall: 2, deepluck: 3 }; g.player.fx.luck = () => 1;
  rod(g); const b = Fi.activeBobber(); assert.equal(b.lure, 2); assert.equal(b.luck, 4); rod(g);
});
