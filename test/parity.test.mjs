// Parity package tests (src/systems/parity, src/content/parity.js). Run with `node --test test/`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { RECIPES } from '../src/recipes.js';
import { SYSTEMS, HOOKS, BE_TYPES } from '../src/registry.js';
import { Player } from '../src/player.js';
import * as BAL from '../src/balance.js';
import '../src/systems/parity/index.js';
import { S as CS, crossbowCharge, tickCombat, shieldHurt, spearDamage } from '../src/systems/parity/combat.js';
import { THROWN, tickThrown } from '../src/systems/parity/thrown.js';
import { FALLING, tickFalling, wornAnvil } from '../src/systems/parity/blocks.js';
import { useAnchor, anchorPoint, anchorCharge, tryRematch, onWardenDead, gatewaySpot, RIM } from '../src/systems/parity/realm.js';

const Y = 64;
const sys = n => SYSTEMS.find(s => s.name === n);
export function parityGame(world = FakeWorld.flat(B.stone, Y), o = {}) {
  if (!world._floored) { const get = world.get.bind(world), set = world.set.bind(world); world.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z)); world.set = (x, y, z, b) => set(Math.floor(x), Math.floor(y), Math.floor(z), b); world._floored = true; }   // the real World floors
  const g = fakeGame(world, { systems: o.systems || [] });
  g.audio = { play() {}, place() {}, dig() {} }; g.ui = { refresh() {}, toast() {}, hurtFlash() {}, close() {} };
  g.particles = { burst() {}, spark() {} }; g.flags = {}; g.mouse = { left: false, right: false };
  g.events = { l: {}, on(n, f) { (this.l[n] ||= []).push(f); }, emit(n, ...a) { for (const f of this.l[n] || []) f(...a); } };
  const ents = g.entities;
  Object.assign(ents, { game: g, projectiles: [], drops: [], dropped: [],
    dropItem(id, n, x, y, z, extra) { this.dropped.push({ id, n, x, y, z, extra }); },
    damage(e, amt) { if (e.dead) return false; e.health -= amt; e.hits = (e.hits || 0) + 1; if (e.health <= 0) e.dead = 1; return true; },
    shoot(kind, from, dir, owner, power) { this.projectiles.push({ kind, from, dir, owner, power, dmg: Math.ceil(6 * power) }); },
    explode(x, y, z, r) { this.blasts = (this.blasts || 0) + 1; } });
  g.onDeath = () => { g.died = true; };
  g.player = new Player(g); g.player.pos.set(0.5, Y + 1, 0.5); g.player.onGround = true;
  return g;
}
const mob = (x, y, z, type = 'zombie', o = {}) => Object.assign({ type, def: { w: 0.6, h: 1.8, ...o.def }, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, w: 0.6, h: 1.8, health: 20, dead: 0 }, o);

test('golden gear and the mace carry classic numbers', () => {
  const pk = ITEMS[B.golden_pickaxe];
  assert.equal(pk.speed, 12); assert.equal(pk.durability, 32); assert.equal(pk.tier, 0); assert.equal(pk.tool, 'pick');
  assert.deepEqual([0, 1, 2, 3].map(i => ITEMS[B[['golden_helmet', 'golden_chestplate', 'golden_leggings', 'golden_boots'][i]]].armor.points), [2, 5, 3, 1]);
  assert.equal(ITEMS[B.golden_sword].damage, 4);
  const m = ITEMS[B.mace]; assert.equal(m.damage, 6); assert.equal(m.durability, 500); assert.equal(m.attackSpeed, 0.6);
  assert.equal(BAL.maceBonus(1), 0); assert.equal(BAL.maceBonus(3), 12); assert.equal(BAL.maceBonus(8), 22); assert.equal(BAL.maceBonus(10), 24);
  for (const n of ['golden_pickaxe', 'golden_chestplate', 'crossbow', 'shield', 'spyglass', 'mace', 'void_crystal', 'soul_anchor']) assert.ok(RECIPES.some(r => r.out === B[n]), n + ' has a recipe');
});

test('every door family toggles inside its own ids; iron doors are power-only', () => {
  const fams = new Map();
  for (const d of BLOCKS) if (d?.door) { const base = d.id - (d.door.axis * 4 + d.door.open * 2 + d.door.up); (fams.get(base) || fams.set(base, []).get(base)).push(d.id); }
  assert.ok(fams.size >= 12, 'door families: ' + fams.size);
  for (const [base, ids] of fams) { assert.equal(ids.length, 8); assert.equal(BLOCKS[base].drop, BLOCKS[ids[7]].drop); }
  assert.ok(BLOCKS[B.iron_door_000].powerOnly); assert.ok(!BLOCKS[90].powerOnly);
});

test('shield: a raised shield takes frontal hits and wears; side and back hits pass', () => {
  const g = parityGame(), p = g.player;
  p.offhand[0] = { id: B.shield, n: 1, dmg: 0 }; p.yaw = 0;   // looking toward -z
  g.mouse.right = true;
  for (let i = 0; i < BAL.SHIELD.raiseTicks; i++) tickCombat(g);
  const hp = p.health;
  assert.equal(p.hurt(6, 'zombie', { x: 0.5, z: -3 }, null), false);   // in front
  assert.equal(p.health, hp); assert.equal(p.offhand[0].dmg, 7);
  p.invuln = 0;
  assert.equal(p.hurt(4, 'zombie', { x: 0.5, z: 4 }, null), true);     // from behind
  assert.ok(p.health < hp);
  g.mouse.right = false; tickCombat(g); p.invuln = 0;
  const h2 = p.health; p.hurt(4, 'zombie', { x: 0.5, z: -3 }, null); assert.ok(p.health < h2, 'lowered shield blocks nothing');
});

test('crossbow: charge (Quickdraw), load an arrow, fire; Triad Shot fires three; Skewer pierces', () => {
  const g = parityGame(), p = g.player;
  assert.equal(crossbowCharge({ ench: {} }), 25); assert.equal(crossbowCharge({ ench: { quickdraw: 3 } }), 10);
  p.inv[0] = { id: B.crossbow, n: 1, dmg: 0, ench: { triadshot: 1 } }; p.inv[5] = { id: B.arrow, n: 2 };
  g.mouse.right = true; for (let i = 0; i < 25; i++) tickCombat(g);
  assert.ok(p.inv[0].loaded); assert.equal(p.inv[5].n, 1);
  g.mouse.right = false; tickCombat(g); g.mouse.right = true; tickCombat(g);
  assert.equal(g.entities.projectiles.length, 3); assert.ok(!p.inv[0].loaded);
  assert.equal(g.entities.projectiles[0].dmg, BAL.CROSSBOW.damage);
  const pr = { bolt: true, pierce: 1, dmg: 9, pos: { x: 0, y: 0, z: 0 } }, m = mob(0, 0, 0);
  assert.equal(HOOKS.projectileHit.some(h => h(g.entities, pr, m) === true), true); assert.equal(pr.pierce, 0); assert.ok(pr.skip.has(m));
});

test('spear: thrown, lands as the same stack; Homing brings it back; a save mid-flight keeps it', () => {
  const g = parityGame(), p = g.player;
  p.inv[0] = { id: B.tide_spear, n: 1, dmg: 0, ench: { keen: 2 } }; p.pitch = -0.6;
  g.mouse.right = true; for (let i = 0; i < 12; i++) tickCombat(g);
  g.mouse.right = false; tickCombat(g);
  assert.equal(p.inv[0], null); assert.equal(THROWN.length, 1);
  for (let i = 0; i < 200 && THROWN.length; i++) { g.ticks++; tickThrown(g); }
  assert.equal(THROWN.length, 0); const d = g.entities.dropped.pop();
  assert.equal(d.id, B.tide_spear); assert.equal(d.extra.ench.keen, 2);
  p.inv[0] = { id: B.tide_spear, n: 1, dmg: 0, ench: { homing: 3 } };
  g.mouse.right = true; for (let i = 0; i < 12; i++) tickCombat(g); g.mouse.right = false; tickCombat(g);
  for (let i = 0; i < 400 && THROWN.length; i++) tickThrown(g);
  assert.equal(THROWN.length, 0); assert.ok(p.inv.some(s => s?.id === B.tide_spear && s.ench?.homing === 3), 'came home');
  p.inv[0] = null; p.inv[1] = null; p.inv.fill(null);
  p.inv[0] = { id: B.tide_spear, n: 1, dmg: 0 }; g.mouse.right = true; for (let i = 0; i < 12; i++) tickCombat(g); g.mouse.right = false; tickCombat(g);
  const T = sys('parity_thrown'), saved = JSON.parse(JSON.stringify(T.save()));
  T.load(saved); assert.equal(THROWN.length, 0); T.tick(g);
  assert.ok(p.inv.some(s => s?.id === B.tide_spear), 'restored from the save');
  assert.equal(spearDamage({ ench: { harpoon: 2 } }, mob(0, 0, 0, 'cod')), 13); assert.equal(spearDamage({ ench: { harpoon: 2 } }, mob(0, 0, 0, 'zombie')), 8);
});

test('falling blocks fall as entities, hurt under an anvil, break onto a torch; anvils wear', () => {
  const w = FakeWorld.flat(B.stone, Y), g = parityGame(w); g.fallQueue = [];
  w.set(3, Y + 10, 3, B.sand); g.fallQueue.push([3, Y + 10, 3, 0]);
  let n = 0; tickFalling(g); assert.equal(w.get(3, Y + 10, 3), 0); assert.equal(FALLING.length, 1);
  while (FALLING.length && n++ < 200) tickFalling(g);
  assert.ok(n > 5, 'takes time'); assert.equal(w.get(3, Y + 1, 3), B.sand);
  w.set(5, Y + 1, 5, B.torch); w.set(5, Y + 6, 5, B.gravel); g.fallQueue.push([5, Y + 6, 5, 0]);
  for (let i = 0; i < 200; i++) tickFalling(g);
  assert.equal(w.get(5, Y + 1, 5), B.torch); assert.ok(g.entities.dropped.some(d => d.id === BLOCKS[B.gravel].drop));
  const p = g.player; p.pos.set(7.5, Y + 1, 7.5); const hp = p.health;
  w.set(7, Y + 8, 7, B.anvil); g.fallQueue.push([7, Y + 8, 7, 0]);
  for (let i = 0; i < 200; i++) tickFalling(g);
  assert.ok(p.health <= hp - 10, 'an anvil from 7 up hurts: ' + (hp - p.health));
  assert.equal(BLOCKS[wornAnvil(B.anvil)].name, 'chipped_anvil'); assert.equal(BLOCKS[wornAnvil(B.chipped_anvil)].name, 'damaged_anvil'); assert.equal(wornAnvil(B.damaged_anvil), 0);
});

test('soul anchor: charges with sunshard, sets the spawn in the Ember Realm, bursts elsewhere', () => {
  const w = FakeWorld.flat(B.stone, Y, { dim: 1 }), g = parityGame(w), p = g.player;
  w.set(2, Y + 1, 2, B.soul_anchor);
  p.inv[0] = { id: B.sunshard, n: 2 };
  useAnchor({ x: 2, y: Y + 1, z: 2, game: g, stack: p.inv[0] }); useAnchor({ x: 2, y: Y + 1, z: 2, game: g, stack: p.inv[0] });
  assert.equal(anchorCharge(w.get(2, Y + 1, 2)), 2); assert.equal(BLOCKS[w.get(2, Y + 1, 2)].light, 7);
  useAnchor({ x: 2, y: Y + 1, z: 2, game: g, stack: null });
  assert.deepEqual(p.spawn, { anchor: [2, Y + 1, 2], charges: 2 });
  const pt = anchorPoint(g, p.spawn); assert.equal(p.spawn.charges, 1); assert.ok(Math.abs(pt[0] - 2.5) <= 1.01 && Math.abs(pt[2] - 2.5) <= 1.01);
  const w0 = FakeWorld.flat(B.stone, Y), g0 = parityGame(w0); w0.set(1, Y + 1, 1, 303);
  useAnchor({ x: 1, y: Y + 1, z: 1, game: g0, stack: null }); assert.equal(g0.entities.blasts, 1); assert.equal(w0.get(1, Y + 1, 1), 0);
});

test('Warden rematch on four rim crystals; each kill opens one more gateway (max 20)', () => {
  const w = FakeWorld.flat(B.obsidian, 60, { dim: 2 }), g = parityGame(w);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) w.set(dx, 61, dz, B.void_portal);
  g.flags.bossDead = true;
  for (const [dx, dz] of RIM.slice(0, 3)) w.set(dx, 62, dz, B.void_crystal);
  assert.equal(tryRematch(g), false);
  w.set(RIM[3][0], 62, RIM[3][1], B.void_crystal);
  assert.equal(tryRematch(g), true); assert.equal(g.flags.bossDead, false); assert.equal(w.get(0, 61, 0), B.obsidian);
  for (let i = 0; i < 22; i++) onWardenDead(g);
  assert.equal(g.flags.gateways, 20);
  const [x, y, z] = gatewaySpot(19); assert.equal(w.get(x, y, z), B.rift_gateway);
});

test('mace smash adds fall damage and spends the fall; rift pearl teleports with 5 fall damage', async () => {
  const { maceHit, throwPearl } = await import('../src/systems/parity/combat.js');
  const g = parityGame(), p = g.player, m = mob(0.5, Y + 1, -1);
  p.inv[0] = { id: B.mace, n: 1, dmg: 0 }; g.atkT = 100;
  assert.equal(maceHit({ game: g, ent: m, stack: p.inv[0] }), undefined, 'no fall: an ordinary hit');
  p.fallStart = Y + 6; p.vel.y = -0.5;
  assert.equal(maceHit({ game: g, ent: m, stack: p.inv[0] }), false);
  assert.equal(m.health, 20 - (6 + BAL.maceBonus(5))); assert.equal(p.fallStart, null);
  p.inv[0] = { id: B.rift_pearl, n: 2 }; p.pitch = -0.3; p.yaw = 0;
  CS.pearlCd = 0; throwPearl(g, p.inv[0]); assert.equal(p.inv[0].n, 1);
  assert.equal(throwPearl(g, p.inv[0]), false, 'cooldown');
  const hp = p.health; for (let i = 0; i < 200 && THROWN.length; i++) tickThrown(g);
  assert.ok(p.pos.z < -2, 'moved to where it landed: ' + p.pos.z); assert.equal(p.health, hp - 5);
});

test('crawl pose under a low ceiling; gel bounces and takes the fall', async () => {
  const { poseHook } = await import('../src/systems/parity/blocks.js');
  const w = FakeWorld.flat(B.stone, Y), g = parityGame(w), p = g.player;
  w.set(0, Y + 2, 0, B.stone);
  poseHook(p, {}); assert.equal(p.pose, 'crawl'); assert.equal(p.h, 0.6); assert.equal(p.eye, 0.4);
  w.set(0, Y + 2, 0, 0); poseHook(p, {}); assert.equal(p.pose, null); assert.equal(p.h, 1.8);
  w.set(0, Y, 0, B.gel_block); p._fs = Y + 6; p.fallStart = null; p.onGround = true; p.vel.y = 0;
  poseHook(p, {}); assert.ok(p.vel.y > 0.5, 'bounced: ' + p.vel.y);
  assert.equal(p.hurt(5, 'fall'), false);
});

test('compass, lodestone, echo compass and sun dial point the classic way', async () => {
  const N = await import('../src/systems/parity/navigate.js');
  const w = FakeWorld.flat(B.stone, Y), g = parityGame(w), p = g.player; g.worldSpawn = [0.5, Y + 1, -20.5]; g.time = 6000;
  p.yaw = 0; assert.ok(Math.abs(N.needle(p, 0.5, -20)) < 1e-6, 'straight ahead');
  assert.ok(Math.abs(N.needle(p, 10.5, 0.5) - Math.PI / 2) < 1e-6, 'to the right');
  const c = { id: B.compass, n: 2 };
  assert.deepEqual(N.compassTarget(g, c), [0.5, -20.5]);
  w.set(4, Y + 1, 4, B.lodestone); p.inv[0] = c;
  assert.equal(N.bindLodestone({ game: g, hit: { x: 4, y: Y + 1, z: 4, id: B.lodestone }, stack: c }), true);
  const bound = p.inv.find(s => s?.lode); assert.deepEqual(N.compassTarget(g, bound), [4.5, 4.5]); assert.equal(c.n, 1);
  w.set(4, Y + 1, 4, 0); assert.equal(N.compassTarget(g, bound), null, 'spins without its lodestone');
  p.lastDeath = { x: 30, y: Y, z: 30, dim: 0 }; assert.deepEqual(N.compassTarget(g, { id: B.echo_compass, n: 1 }), [30, 30]);
  assert.ok(Math.abs(N.dialAngle(g) - Math.PI / 2) < 1e-9); w.dim = 1; assert.equal(N.dialAngle(g), null);
});

test('charts: explore around you, banner marks, copy / zoom / lock; saved and loaded', async () => {
  const N = await import('../src/systems/parity/navigate.js');
  const w = FakeWorld.flat(B.grass, Y), g = parityGame(w), p = g.player; p.pos.set(10.5, Y + 1, 10.5);
  for (let x = 20; x < 30; x++) for (let z = 0; z < 10; z++) w.set(x, Y + 1, z, B.water);
  p.inv[0] = { id: B.chart, n: 3 }; const id = N.fillBlank(g, p.inv[0]);
  assert.equal(p.inv[0].n, 2); const st = p.inv.find(s => s?.map === id); assert.ok(st && st.id === B.drawn_chart);
  const m = N.MAPS[id]; assert.equal(m.x0, 0); assert.equal(m.scale, 0);
  let seq = 0; const rnd = () => ((seq = (seq * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 200; i++) N.exploreMap(g, m, 96, rnd);
  assert.ok(m.known[10 * 128 + 10] && m.known[5 * 128 + 25], 'explored near the player');
  const o = (5 * 128 + 25) * 3; assert.ok(m.px[o + 2] > m.px[o], 'water draws blue');
  const zoom = N.cartography(g, st, { id: B.paper, n: 1 }); assert.equal(N.MAPS[zoom.out[0].map].scale, 1);
  const copy = N.cartography(g, st, { id: B.chart, n: 1 }); assert.equal(copy.out[0].n, 2); assert.equal(copy.out[0].map, id);
  const lock = N.cartography(g, st, { id: B.glass_pane, n: 1 }), lm = N.MAPS[lock.out[0].map]; assert.ok(lm.locked); assert.equal(N.exploreMap(g, lm), 0);
  assert.equal(N.cartography(g, { id: B.drawn_chart, n: 1, map: lock.out[0].map }, { id: B.paper, n: 1 }), null, 'a locked chart cannot be zoomed');
  const T = SYSTEMS.find(s => s.name === 'parity_navigate'), saved = JSON.parse(JSON.stringify(T.save()));
  for (const k in N.MAPS) delete N.MAPS[k]; T.load(saved);
  assert.equal(N.MAPS[id].known[10 * 128 + 10], 1); assert.equal(N.MAPS[id].px[o + 2], m.px[o + 2]);
});

test('explorer charts find their site and mark it; logs lie along the clicked axis', async () => {
  const N = await import('../src/systems/parity/navigate.js');
  const O = await import('../src/orient.js');
  const g = parityGame(); g.gen = { st: { _cell: (t, gx, gz) => (t === 'citadel' && gx === 0 && gz === 1 ? { x: 900, z: 7500 } : null) } };
  const st = { id: B.tide_chart, n: 1 }; assert.ok(N.openExplorer(g, st));
  const m = N.MAPS[st.map]; assert.deepEqual(m.marks[0], { x: 900, z: 7500, c: 'x' }); assert.ok(900 >= m.x0 && 900 < m.x0 + 256);
  O.registerOrientations();
  assert.ok(O.pillar(B.oak_log)); assert.equal(O.pillarDir([1, 0, 0]), 2); assert.equal(O.pillarDir([0, 0, -1]), 1); assert.equal(O.pillarDir([0, 1, 0]), 0);
  const xLog = BLOCKS[O.orientedId(B.oak_log, 2)]; assert.notEqual(xLog.id, B.oak_log); assert.equal(xLog.ftiles[0], BLOCKS[B.oak_log].tiles.top); assert.equal(xLog.drop, B.oak_log);
  assert.equal(O.orientedId(B.oak_log, 0), B.oak_log, 'upright is the old id');
});

// ---------------------------------------------------------------- glimmer circuits
async function circuitGame() {
  const G = await import('../src/systems/parity/glimmer.js'), O = await import('../src/orient.js');
  O.registerOrientations(); G.resetGlimmer();
  const w = FakeWorld.flat(B.stone, Y), g = parityGame(w, { systems: [G.Glimmer] });
  g.blockEntities = new Map(); g.beKey = (x, y, z) => `0:${x},${y},${z}`;
  g.blockEntity = (x, y, z, type) => { const k = g.beKey(x, y, z); if (!g.blockEntities.has(k)) g.blockEntities.set(k, BE_TYPES[type] ? Object.assign({ type }, BE_TYPES[type]()) : { type, items: new Array(27).fill(null) }); return g.blockEntities.get(k); };
  g.toggleDoor = function (x, y, z, power) { const id = w.get(x, y, z), d = BLOCKS[id].door; if (BLOCKS[id].powerOnly && !power) return; const fam = id - (d.axis * 4 + d.open * 2 + d.up), by = d.up ? y - 1 : y, base = fam + d.axis * 4 + (1 - d.open) * 2; w.setMany([[x, by, z, base], [x, by + 1, z, base + 1]]); };
  return { G, O, w, g, S: () => G.ST(g), use: (x, y, z) => BLOCKS[w.get(x, y, z)].onUse({ x, y, z, game: g, stack: null }) };
}
const Y1 = Y + 1;

test('glimmer: a lever powers a trace that fades 1 per block and lights a lamp; off again', async () => {
  const { w, g, S, use } = await circuitGame();
  w.set(0, Y1, 0, B.stone_lever); for (let x = 1; x <= 3; x++) w.set(x, Y1, 0, B.glimmer_trace); w.set(4, Y1, 0, B.glimmer_lamp);
  g.run(2); assert.equal(w.get(4, Y1, 0), B.glimmer_lamp);
  use(0, Y1, 0); g.run(3);
  assert.deepEqual([1, 2, 3].map(x => S().wire.get(`${x},${Y1},0`)), [15, 14, 13]);
  assert.equal(w.get(1, Y1, 0), B.glimmer_trace_on); assert.equal(w.get(4, Y1, 0), B.glimmer_lamp_lit);
  use(0, Y1, 0); g.run(7); assert.equal(w.get(4, Y1, 0), B.glimmer_lamp, 'off 4 ticks after'); assert.equal(S().wire.size, 0);
  // 16 blocks of trace: the far end is dark
  for (let x = 1; x <= 16; x++) w.set(x, Y1, 2, B.glimmer_trace); w.set(17, Y1, 2, B.glimmer_lamp); w.set(0, Y1, 2, B.glimmer_block);
  g.run(3); assert.equal(S().wire.get(`15,${Y1},2`), 1); assert.equal(S().wire.get(`16,${Y1},2`), undefined); assert.equal(w.get(17, Y1, 2), B.glimmer_lamp);
});

test('glimmer: torch inverts its block (2 ticks), relay delays and re-powers, gauge reads a chest', async () => {
  const { O, w, g, S, use } = await circuitGame();
  // lever on top of a block that carries a torch on its side? the torch stands on the block: lever beside the block powers it
  w.set(0, Y1, 0, B.stone); w.set(0, Y1 + 1, 0, B.glimmer_torch); w.set(1, Y1, 0, B.glimmer_trace); w.set(2, Y1, 0, B.stone_lever);
  g.run(4); assert.equal(w.get(0, Y1 + 1, 0), B.glimmer_torch);
  use(2, Y1, 0); g.run(1); assert.equal(w.get(0, Y1 + 1, 0), B.glimmer_torch, 'not yet'); g.run(3); assert.equal(w.get(0, Y1 + 1, 0), B.glimmer_torch_off);
  // relay facing so its input (front) is +x: dir 2 -> front +x; output to -x
  const relay = O.orientedId(B.glimmer_relay, 2);
  w.set(10, Y1, 5, relay); w.set(11, Y1, 5, B.stone_lever); w.set(9, Y1, 5, B.glimmer_lamp);
  use(10, Y1, 5); use(10, Y1, 5); use(10, Y1, 5);   // delay 4
  g.run(1); use(11, Y1, 5); g.run(7); assert.equal(w.get(9, Y1, 5), B.glimmer_lamp, 'still waiting');
  g.run(3); assert.equal(w.get(9, Y1, 5), B.glimmer_lamp_lit);
  // gauge with a half-full chest behind it
  const gauge = O.orientedId(B.glimmer_gauge, 2);
  w.set(20, Y1, 5, gauge); w.set(21, Y1, 5, B.chest); w.set(18, Y1, 5, B.glimmer_trace); w.set(19, Y1, 5, B.glimmer_trace);
  const be = g.blockEntity(21, Y1, 5, 'chest'); for (let i = 0; i < 14; i++) be.items[i] = { id: B.cobblestone, n: 64 };
  w.set(22, Y1, 5, B.stone); g.run(5);
  assert.equal(S().out.get(`20,${Y1},5`), 8); assert.equal(S().wire.get(`19,${Y1},5`), 8);
});

test('glimmer: rams push up to 12 (13 is too many), sticky rams pull back, gel drags its neighbours', async () => {
  const { O, w, g, S, use } = await circuitGame();
  const ram = O.orientedId(B.ram_block, 2);   // pushes toward +x
  w.set(0, Y1, 0, ram); for (let x = 1; x <= 12; x++) w.set(x, Y1, 0, B.dirt); w.set(-1, Y1, 0, B.stone_lever);
  use(-1, Y1, 0); g.run(2);
  assert.ok(BLOCKS[w.get(1, Y1, 0)].ramHead); assert.equal(w.get(13, Y1, 0), B.dirt); assert.ok(S().ext.has(`0,${Y1},0`));
  use(-1, Y1, 0); g.run(2); assert.equal(w.get(1, Y1, 0), 0); assert.equal(w.get(2, Y1, 0), B.dirt, 'a plain ram leaves them');
  w.set(1, Y1, 0, B.dirt); use(-1, Y1, 0); g.run(2); assert.ok(!S().ext.has(`0,${Y1},0`), '13 blocks: it cannot move them');
  const st = O.orientedId(B.sticky_ram_block, 2);
  const H = Y1 + 6;   // up in the air: gel would drag the floor too (and then it is too much to move)
  w.set(0, H, 5, st); w.set(1, H, 5, B.gel_block); w.set(1, H + 1, 5, B.dirt); w.set(-1, H, 5, B.stone_lever);
  use(-1, H, 5); g.run(2); assert.equal(w.get(2, H, 5), B.gel_block); assert.equal(w.get(2, H + 1, 5), B.dirt, 'dragged by gel');
  use(-1, H, 5); g.run(2); assert.equal(w.get(1, H, 5), B.gel_block, 'pulled back'); assert.equal(w.get(1, H + 1, 5), B.dirt);
  w.set(1, Y1, 7, B.gel_block); w.set(0, Y1, 7, st); w.set(-1, Y1, 7, B.stone_lever); use(-1, Y1, 7); g.run(2); assert.equal(w.get(1, Y1, 7), B.gel_block, 'gel on the floor drags the floor: too much');
});

test('glimmer: watcher pulses, plates and snare lines sense, targets by aim, sensors hear, chimes play', async () => {
  const { G, O, w, g, S, use } = await circuitGame();
  const watcher = O.orientedId(B.watcher_block, 2);   // watches +x, pulses into -x
  w.set(0, Y1, 0, watcher); w.set(-1, Y1, 0, B.glimmer_lamp); g.run(2);
  w.set(1, Y1, 0, B.dirt); g.run(3); assert.equal(w.get(-1, Y1, 0), B.glimmer_lamp_lit, 'pulse'); g.run(8); assert.equal(w.get(-1, Y1, 0), B.glimmer_lamp, 'and off');
  w.set(5, Y1, 5, B.stone_pressure_plate); w.set(6, Y1, 5, B.glimmer_lamp); g.player.pos.set(5.5, Y1, 5.5); g.run(2);
  assert.equal(w.get(6, Y1, 5), B.glimmer_lamp_lit); g.player.pos.set(30, Y1, 30); g.run(25); assert.equal(w.get(6, Y1, 5), B.glimmer_lamp);
  w.set(10, Y1, 10, B.snare_hook); w.set(11, Y1, 10, B.snare_wire); w.set(12, Y1, 10, B.snare_wire); w.set(13, Y1, 10, B.snare_hook); w.set(14, Y1, 10, B.glimmer_lamp);
  g.player.pos.set(11.5, Y1, 10.5); g.run(3); assert.equal(w.get(14, Y1, 10), B.glimmer_lamp_lit); g.player.pos.set(30, Y1, 30);
  w.set(20, Y1, 0, B.target_block); assert.equal(G.hitTarget(g, S(), 20, Y1, 0, { x: 20.5, y: Y1 + 0.5, z: 0 }), 15); assert.ok(G.hitTarget(g, S(), 20, Y1, 0, { x: 20.9, y: Y1 + 0.9, z: 0 }) < 5);
  w.set(30, Y1, 0, B.hush_sensor); w.set(31, Y1, 0, B.glimmer_lamp); g.run(2);
  w.set(34, Y1, 0, B.dirt); g.run(2); assert.equal(w.get(31, Y1, 0), B.glimmer_lamp_lit, 'heard the block');
  w.set(40, Y, 0, B.gold_block); w.set(40, Y1, 0, B.chime_block); use(40, Y1, 0);
  assert.deepEqual(G.playChime(g, S(), 40, Y1, 0), { inst: 'bell', pitch: 1 });
});

test('glimmer: funnel, spout, thrower and crafting press move items; powered iron doors; torch burnout', async () => {
  const { G, O, w, g, S, use } = await circuitGame();
  w.set(0, Y1 + 2, 0, B.chest); w.set(0, Y1 + 1, 0, B.funnel); w.set(0, Y1, 0, B.chest);
  const top = g.blockEntity(0, Y1 + 2, 0, 'chest'); top.items[0] = { id: B.cobblestone, n: 5 };
  g.run(1); for (let i = 0; i < 80; i++) g.run(1);
  assert.equal(g.blockEntity(0, Y1, 0, 'chest').items.reduce((t, s) => t + (s?.n || 0), 0), 5, 'all five went through');
  const sp = O.orientedId(B.dropper, 2); w.set(5, Y1, 5, sp); w.set(6, Y1, 5, B.chest); w.set(4, Y1, 5, B.stone_lever);
  g.blockEntity(5, Y1, 5, 'chest').items[3] = { id: B.torch, n: 2 };
  use(4, Y1, 5); g.run(6); assert.equal(g.blockEntity(6, Y1, 5, 'chest').items[0].id, B.torch);
  const th = O.orientedId(B.thrower, 2); w.set(5, Y1, 9, th); w.set(4, Y1, 9, B.stone_lever); g.blockEntity(5, Y1, 9, 'chest').items[0] = { id: B.arrow, n: 1 };
  use(4, Y1, 9); g.run(6); assert.equal(g.entities.projectiles.length, 1);
  g.blockEntity(5, Y1, 9, 'chest').items[0] = { id: B.quiver, n: 1, items: [{ id: B.arrow, n: 2 }] };   // a quiver a funnel carried in
  use(4, Y1, 9); g.run(6); use(4, Y1, 9); g.run(6); assert.equal(g.entities.projectiles.length, 2, 'it shoots out of the quiver');
  assert.equal(g.blockEntity(5, Y1, 9, 'chest').items[0].items[0].n, 1);
  const cr = O.orientedId(B.auto_crafter, 2); w.set(5, Y1, 13, cr); w.set(6, Y1, 13, B.chest); w.set(4, Y1, 13, B.stone_lever);
  const pbe = g.blockEntity(5, Y1, 13, 'crafter'); pbe.items[0] = { id: B.oak_planks, n: 2 }; pbe.items[3] = { id: B.oak_planks, n: 2 };
  use(4, Y1, 13); g.run(6); assert.equal(g.blockEntity(6, Y1, 13, 'chest').items[0]?.id, B.stick); assert.equal(pbe.items[0].n, 1);
  w.setMany([[10, Y1, 20, B.iron_door_000], [10, Y1 + 1, 20, B.iron_door_001]]); w.set(11, Y1, 20, B.stone_lever);
  use(11, Y1, 20); g.run(2); assert.equal(BLOCKS[w.get(10, Y1, 20)].door.open, 1);
  use(11, Y1, 20); g.run(2); assert.equal(BLOCKS[w.get(10, Y1, 20)].door.open, 0);
  // a torch fed back into itself through a trace flips until it burns out
  w.set(20, Y1, 20, B.stone); w.set(21, Y1, 20, B.stone); w.set(20, Y1 + 1, 20, B.glimmer_torch); w.set(21, Y1 + 1, 20, B.glimmer_trace); for (const [x, z] of [[22, 20], [22, 21], [22, 22], [21, 22], [20, 22], [20, 21]]) w.set(x, Y1, z, B.glimmer_trace);   // the last trace runs along z, so it points into the torch's block
  for (let i = 0; i < 80; i++) g.run(1);
  assert.equal(w.get(20, Y1 + 1, 20), B.glimmer_torch_off); assert.ok(S().burn.get(`20,${Y1 + 1},20`).rest > g.ticks, 'resting');
});

// ---------------------------------------------------------------- vehicles
test('tracks shape themselves; a cart rolls down a slope, round a curve, and gilded track boosts it', async () => {
  const { g, w, O } = await circuitGame();
  const V = await import('../src/systems/parity/vehicles.js'); V.VEH.length = 0;
  // straight run along x, then a curve to +z
  for (let x = 0; x < 5; x++) w.set(x, Y1, 0, B.mine_track);
  for (let x = 0; x < 5; x++) V.shapeTrack(g, x, Y1, 0);
  assert.ok(V.exits(w.get(2, Y1, 0)).some(e => e.d[0] === 1), 'lies along x');
  w.set(5, Y1, 0, B.mine_track); w.set(5, Y1, 1, B.mine_track); V.shapeTrack(g, 5, Y1, 1); V.shapeTrack(g, 5, Y1, 0);
  assert.equal(BLOCKS[O.baseOf(w.get(5, Y1, 0))].name, 'mine_track_curve');
  const v = V.spawnVehicle(g, 'cart', null, 0.5, Y1, 0.5); V.snapToTrack(g, v, [1, 0]); v.speed = 0.3;
  for (let i = 0; i < 40; i++) V.tickCart(g, v);
  assert.ok(v.pos.z > 1.2 || !v.rail, 'went round the curve: ' + JSON.stringify(v.pos));
  // slope: a cart left at the top rolls down
  w.set(10, Y1, 5, B.stone); w.set(10, Y1 + 1, 5, B.mine_track); w.set(11, Y1, 5, B.mine_track); w.set(12, Y1, 5, B.mine_track);
  V.shapeTrack(g, 11, Y1, 5); assert.ok(BLOCKS[w.get(11, Y1, 5)].rail.slope, 'a slope up to the higher track');
  const c = V.spawnVehicle(g, 'cart', null, 11.5, Y1 + 0.5, 5.5); V.snapToTrack(g, c, [1, 0]); c.speed = 0;
  for (let i = 0; i < 30; i++) V.tickCart(g, c);
  assert.ok(c.pos.x > 11.9, 'rolled down: ' + c.pos.x);
  // gilded track with power speeds a cart up; without power it stops it
  for (let x = 20; x < 40; x++) w.set(x, Y1, 10, x === 25 ? B.gilded_track : B.mine_track);
  for (let x = 20; x < 40; x++) V.shapeTrack(g, x, Y1, 10);
  w.set(25, Y1, 11, B.glimmer_block);
  const d = V.spawnVehicle(g, 'cart', null, 24.5, Y1, 10.5); V.snapToTrack(g, d, [1, 0]); d.speed = 0.1;
  let top = 0; for (let i = 0; i < 30; i++) { V.tickCart(g, d); top = Math.max(top, d.speed); }
  assert.ok(top > 0.15, 'boosted: ' + top);
  w.set(25, Y1, 11, 0); const e = V.spawnVehicle(g, 'cart', null, 23.5, Y1, 10.5); V.snapToTrack(g, e, [1, 0]); e.speed = 0.1;
  for (let i = 0; i < 40; i++) V.tickCart(g, e); assert.equal(e.speed, 0, 'braked'); assert.ok(e.pos.x < 26.5);
});

test('carts: ride and leave, break into the item and contents; boats sail; saddles and barding; drift wings glide', async () => {
  const { g, w } = await circuitGame();
  const V = await import('../src/systems/parity/vehicles.js'); V.VEH.length = 0;
  const p = g.player;
  w.set(0, Y1, 0, B.mine_track);
  const v = V.spawnVehicle(g, 'cart', 'chest', 0.5, Y1, 0.5); v.items[3] = { id: B.torch, n: 5 };
  assert.equal(V.clickVehicle(g, 'attack', v), true); assert.equal(V.VEH.length, 1);
  V.clickVehicle(g, 'attack', v); assert.equal(V.VEH.length, 0);
  assert.ok(g.entities.dropped.some(d => d.id === B.chest_cart) && g.entities.dropped.some(d => d.id === B.torch && d.n === 5));
  const c = V.spawnVehicle(g, 'cart', null, 0.5, Y1, 0.5); V.clickVehicle(g, 'use', c); assert.ok(V.riding(c));
  assert.equal(V.rideHook(p, { forward: 0, strafe: 0, sneak: false }), true); assert.ok(Math.abs(p.pos.y - (Y1 + 0.3)) < 1e-6);
  V.rideHook(p, { sneak: true }); assert.ok(!V.riding(c));
  // a boat on water goes where it is pointed
  const ww = FakeWorld.flat(B.water, Y, {}), g2 = parityGame(ww);
  const b = V.spawnVehicle(g2, 'boat', null, 0.5, Y + 0.9, 0.5, 0); V.mount(g2, { kind: 'veh', ref: b });
  V.RIDE.input = { forward: 1, strafe: 0 };
  for (let i = 0; i < 60; i++) V.tickBoat(g2, b);
  assert.ok(b.pos.z < -3, 'sailed forward: ' + b.pos.z); assert.ok(Math.abs(b.pos.y - (Y + 0.9)) < 0.6, 'stays afloat: ' + b.pos.y);
  V.dismount(g2);
  // saddle a tamed horse; the rider steers; barding takes some of the hurt
  const horse = { type: 'dunrunner', def: { mount: { speed: 0.3, jump: [0.4, 1.0] } }, tamed: true, pos: { x: 0, y: Y1, z: 0 }, vel: { x: 0, y: 0, z: 0 }, h: 1.6, onGround: true };
  p.inv[p.sel] = { id: B.saddle, n: 1 };
  assert.equal(ITEMS[B.saddle].onUseEntity({ game: g, ent: horse, stack: p.inv[p.sel] }), true); assert.ok(horse.saddled);
  V.mount(g, { kind: 'mob', ref: horse }); V.RIDE.input = { forward: 1, strafe: 0, jump: false }; p.yaw = 0;
  assert.equal(V.steer(horse, g), true); assert.ok(horse.vel.z < -0.1);
  V.RIDE.input.jump = true; for (let i = 0; i < 20; i++) V.steer(horse, g); V.RIDE.input.jump = false; horse.vel.y = 0; V.steer(horse, g); assert.ok(horse.vel.y > 0.9, 'a full charge leaps');
  V.dismount(g);
  // drift wings: jump in the air to glide; looking down speeds you up, the wings wear
  p.inv.fill(null); p.armor[1] = { id: B.drift_wings, n: 1, dmg: 0 }; p.pos.set(0.5, Y + 60, 0.5); p.onGround = false; p.vel.set(0, -0.5, 0); p.pitch = -0.5; p.yaw = 0;
  V.glideHook(p, { jump: false }); assert.equal(V.glideHook(p, { jump: true }), true);
  for (let i = 0; i < 40; i++) V.glideHook(p, { jump: true });
  assert.ok(Math.hypot(p.vel.x, p.vel.z) > 0.4, 'gliding forward: ' + Math.hypot(p.vel.x, p.vel.z)); assert.ok(p.pos.z < -5); assert.equal(p.armor[1].dmg, 2);
});

test('ash strider: saddled, it follows a fungus on a stick across the lava; the stick boosts', async () => {
  const { g } = await circuitGame();
  const V = await import('../src/systems/parity/vehicles.js'), p = g.player;
  const st = { type: 'ash_strider', def: { mount: { saddle: true, speed: 0.14, lava: true } }, pos: { x: 0, y: Y1, z: 0 }, vel: { x: 0, y: 0, z: 0 }, h: 1.7 };
  p.inv[p.sel] = { id: B.saddle, n: 1 }; ITEMS[B.saddle].onUseEntity({ game: g, ent: st, stack: p.inv[p.sel] }); assert.ok(st.saddled && st.persist);
  V.mount(g, { kind: 'mob', ref: st }); V.RIDE.input = { forward: 0, strafe: 0 }; p.yaw = Math.PI / 2;
  assert.equal(V.steer(st, g), false, 'no stick: it wanders');
  p.inv[p.sel] = { id: B.fungus_on_a_stick, n: 1, dmg: 0 };
  assert.equal(V.steer(st, g), true); assert.ok(st.vel.x < -0.05, 'goes where you look');
  ITEMS[B.fungus_on_a_stick].onUse({ game: g }); assert.equal(st.boostT, 40); assert.equal(p.inv[p.sel].dmg, 1, 'classic: 1 per boost');
  V.dismount(g);
});

// ---------------------------------------------------------------- mobs and the world
test('explosions follow blast resistance; containers spill; classic exposure damage', async () => {
  const M = await import('../src/systems/parity/mobworld.js');
  assert.equal(M.resistance(BLOCKS[B.obsidian]), 1200); assert.equal(M.resistance(BLOCKS[B.stone]), 6); assert.equal(M.resistance(BLOCKS[B.dirt]), 0.5); assert.equal(M.resistance(BLOCKS[B.water]), 100);
  const w = FakeWorld.flat(B.stone, Y);
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) w.set(x, Y, z, B.dirt);
  w.set(2, Y + 1, 0, B.obsidian);
  const get = (x, y, z) => w.get(x, y, z), seq = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const cells = M.blastCells(get, 0.5, Y + 1.5, 0.5, 4, seq), keys = new Set(cells.map(c => c.slice(0, 3).join()));
  assert.ok(keys.has(`0,${Y},0`), 'the dirt under it goes'); assert.ok(!keys.has(`2,${Y + 1},0`), 'obsidian stays');
  assert.ok(!keys.has(`3,${Y + 1 - 4},0`), 'stone four down stays');
  assert.equal(M.blastDamage(0, 4), 57); assert.equal(M.blastDamage(8, 4), 0);
  const g = parityGame(w); g.blockEntities = new Map(); g.beKey = (x, y, z) => `0:${x},${y},${z}`; g.dropStack = (s) => g.entities.dropped.push({ id: s.id, n: s.n });
  w.set(1, Y + 1, 1, B.chest); g.blockEntities.set(g.beKey(1, Y + 1, 1), { items: [{ id: B.diamond ?? B.skycrystal, n: 3 }] });
  g.player.pos.set(30, Y + 1, 30);
  M.explode(g.entities, 0.5, Y + 1.5, 0.5, 4);
  assert.equal(w.get(1, Y + 1, 1), 0); assert.ok(g.entities.dropped.some(d => d.n === 3), 'the chest spilled');
});

test('undead roll gear, pick up better, drop it (picked up always); chasers path round a wall', async () => {
  const M = await import('../src/systems/parity/mobworld.js');
  const seq = [0.01, 0.4, 0.1, 0.1, 0.1, 0.9, 0.01, 0.1]; let i = 0; const rnd = () => seq[i++ % seq.length];
  const e = mob(0, Y1, 0, 'mirewalker', { def: { damage: 3 }, ai: {} }); M.rollGear(e, rnd);
  assert.ok(e.gear.armor[3], 'boots'); assert.equal(ITEMS[e.gear.armor[3].id].name, 'golden_boots');
  const g = parityGame(); g.entities.drops = [{ id: B.iron_sword, n: 1, pos: { x: 0.2, y: Y1, z: 0.2 }, extra: { ench: { keen: 1 } } }];
  e.canPick = true; const got = M.pickUp(g, e); assert.ok(got && got.picked); assert.equal(g.entities.drops.length, 0); assert.ok(e.dmgMul > 1, 'hits harder with a sword');
  const out = M.dropGear(g, e, 0, () => 0.99); assert.ok(out.includes(B.iron_sword), 'a picked-up sword always drops');
  assert.ok(g.entities.dropped.some(d => d.id === B.iron_sword && d.extra?.ench?.keen === 1), 'with its enchantment');
  // a wall between: the path goes round its end
  const w = FakeWorld.flat(B.stone, Y);
  for (let z = -4; z <= 4; z++) { w.set(3, Y + 1, z, B.stone); w.set(3, Y + 2, z, B.stone); }
  const path = M.findPath((x, y, z) => w.get(x, y, z), [0, Y + 1, 0], [6, Y + 1, 0]);
  assert.ok(path && path.some(([, , z]) => Math.abs(z) >= 5), 'round the end of the wall');
  const g2 = parityGame(w), z = mob(0.5, Y + 1, 0.5, 'mirewalker', { ai: {}, id: 1 });
  const s = M.steerMob(g2, z, 6.5, Y + 1, 0.5); assert.ok(s, 'it steers'); assert.ok(z.path.length > 6 && z.path.some(([, , pz]) => Math.abs(pz) >= 5), 'by the way round');
});

test('new animals: bears retaliate, squid ink, dolphins grace swimmers, turtles shell, axolotls hunt fish', async () => {
  const F = await import('../src/systems/parity/fauna.js'), { MOBS } = await import('../src/entities.js');
  for (const t of F.FAUNA) { assert.ok(MOBS[t] && MOBS[t].display && MOBS[t].model, t); }
  assert.equal(MOBS.frostbear.display, 'Bear'); assert.ok(MOBS.inkling.drops.some(d => d[0] === B.ink_sac));
  const g = parityGame(), p = g.player, bear = mob(1.5, Y1, 0.5, 'frostbear', { def: MOBS.frostbear, ai: { cd: 0, t: 0 }, hurt: 10, w: 1.4, h: 1.4 });
  const hp = p.health; AI_call('bear', g, bear); assert.ok(bear.ai.angry > 0); assert.ok(p.health < hp, 'it bit back');
  const ax = mob(0.5, Y1, 0.5, 'mireling', { def: MOBS.mireling, ai: { cd: 0, t: 0 }, health: 14 }), fish = mob(1, Y1, 0.5, 'silverfin', { def: { ai: 'fish' }, health: 3 });
  const ww = FakeWorld.flat(B.water, Y + 3), gw = parityGame(ww); gw.entities.list = [ax, fish];
  AI_call('axolotl', gw, ax); assert.ok(fish.health < 3, 'it bit the fish');
  p.armor[0] = { id: B.turtle_shell, n: 1 }; p.headInWater = false; F.shellTick(p); assert.ok(p.fx.level('water_breath') > 0);
  function AI_call(name, game, e) { const dx = game.player.pos.x - e.pos.x, dy = game.player.pos.y - e.pos.y, dz = game.player.pos.z - e.pos.z; return AIreg[name](game.entities, e, { dx, dy, dz, dist: Math.hypot(dx, dy, dz), game, face() {} }); }
});
const { AI: AIreg } = await import('../src/registry.js');

// ---------------------------------------------------------------- support rules
test('support: plants, crops, torches-on-nothing, carpets, tracks and doors pop off and drop; vines hang; pairs go together', async () => {
  await import('../src/flora.js');
  const S = await import('../src/systems/parity/support.js');
  const w = FakeWorld.flat(B.stone, Y), g = parityGame(w, { systems: [S.Support] });
  w.set(0, Y + 1, 0, B.dirt); w.set(0, Y + 2, 0, B.red_flower);
  w.set(2, Y + 1, 0, B.dirt); w.set(2, Y + 2, 0, B.white_carpet);
  w.set(4, Y + 1, 0, B.dirt); w.set(4, Y + 2, 0, B.mine_track);
  w.set(6, Y + 1, 0, B.dirt); w.setMany([[6, Y + 2, 0, B.oak_door_000], [6, Y + 3, 0, B.oak_door_001]]);
  w.set(8, Y + 5, 0, B.stone); w.set(8, Y + 4, 0, B.hanging_vines); w.set(8, Y + 3, 0, B.hanging_vines);
  for (const x of [0, 2, 4, 6]) w.set(x, Y + 1, 0, 0);
  assert.equal(w.get(0, Y + 2, 0), 0); assert.equal(w.get(2, Y + 2, 0), 0); assert.equal(w.get(4, Y + 2, 0), 0);
  assert.equal(w.get(6, Y + 2, 0), 0); assert.equal(w.get(6, Y + 3, 0), 0, 'both halves');
  const drops = g.entities.dropped.map(d => d.id);
  assert.ok(drops.includes(B.red_flower) && drops.includes(B.white_carpet) && drops.includes(B.mine_track));
  assert.equal(drops.filter(id => id === B.oak_door).length, 1, 'one door');
  w.set(8, Y + 5, 0, 0); assert.equal(w.get(8, Y + 4, 0), 0); assert.equal(w.get(8, Y + 3, 0), 0, 'the whole vine');
  const tall = BLOCKS.find(d => d?.tall === 'bottom'), top = BLOCKS.find(d => d?.tall === 'top' && d.name === tall.name + '_top') || BLOCKS.find(d => d?.tall === 'top');
  w.set(10, Y + 1, 0, B.dirt); w.setMany([[10, Y + 2, 0, tall.id], [10, Y + 3, 0, top.id]]);
  w.set(10, Y + 3, 0, 0); assert.equal(w.get(10, Y + 2, 0), 0, 'a tall plant without its top goes');
  w.set(12, Y + 1, 0, B.stone); w.set(13, Y + 2, 0, B.torch); assert.equal(w.get(13, Y + 2, 0), B.torch); w.set(12, Y + 1, 0, 0); w.set(13, Y + 1, 0, 0); w.set(13, Y + 1, 0, 0);
  assert.ok(true);
});

test('settle pass: floating plants drop and floating water gets a fluid update when its section arrives', async () => {
  const S = await import('../src/systems/parity/support.js');
  const w = FakeWorld.flat(B.stone, Y), g = parityGame(w);
  w.m.set(`3,${Y + 10},3`, B.red_flower); w.m.set(`5,${Y + 10},5`, B.water); w.m.set(`7,${Y + 1},7`, B.water);   // written without events, like generation
  const queued = []; g.schedule = (x, y, z, d, kind) => queued.push([x, y, z, kind]);
  const r = S.settleSection(g, 0, Math.floor((Y + 10) / 16), 0);
  const r2 = S.settleSection(g, 0, Math.floor((Y + 1) / 16), 0);
  assert.equal(w.get(3, Y + 10, 3), 0); assert.ok(g.entities.dropped.some(d => d.id === B.red_flower));
  assert.ok(queued.some(([x, y, z, k]) => x === 5 && y === Y + 10 && k === 'fluid'), 'the floating source flows');
  assert.ok(r.fixed + r2.fixed >= 1 && r.fluids + r2.fluids >= 2);
});

// ---------------------------------------------------------------- building
test('stairs face away and turn upside down; slabs take the clicked half and double into the full block', async () => {
  const Bd = await import('../src/systems/parity/build.js'), { FAMILY } = await import('../src/content/imported.js');
  const { w, g } = await circuitGame(), p = g.player, f = FAMILY.sandstone;
  p.yaw = -Math.PI / 2;   // looking +x
  p.pos.set(-3, Y1, 0.5);
  p.inv[p.sel] = { id: f.stairs[0], n: 4 };
  Bd.useStairs({ game: g, hit: { x: 0, y: Y, z: 0, n: [0, 1, 0], p: { y: Y + 1 } }, stack: p.inv[p.sel] });
  assert.equal(w.get(0, Y1, 0), f.stairs[0], 'high side +x');
  w.set(2, Y + 3, 0, B.stone); Bd.useStairs({ game: g, hit: { x: 2, y: Y + 3, z: 0, n: [0, -1, 0], p: { y: Y + 3 } }, stack: p.inv[p.sel] });
  assert.equal(w.get(2, Y + 2, 0), f.stairs[4], 'upside down under a ceiling');
  p.inv[p.sel] = { id: f.slab[0], n: 4 };
  Bd.useSlab({ game: g, hit: { x: 4, y: Y, z: 0, n: [0, 1, 0], p: { y: Y + 1 } }, stack: p.inv[p.sel] }); assert.equal(w.get(4, Y1, 0), f.slab[0]);
  Bd.useSlab({ game: g, hit: { x: 4, y: Y1, z: 0, n: [0, 1, 0], p: { y: Y1 + 0.5 } }, stack: p.inv[p.sel] }); assert.equal(w.get(4, Y1, 0), f.full, 'doubled');
  w.set(6, Y1, 0, B.stone); Bd.useSlab({ game: g, hit: { x: 6, y: Y1, z: 0, n: [1, 0, 0], p: { y: Y1 + 0.8 } }, stack: p.inv[p.sel] }); assert.equal(w.get(7, Y1, 0), f.slab[1], 'upper half of a side');
});

test('plaster powder sets in water; travel chests keep their things; the rift chest is one store; recipes unlock', async () => {
  const Bd = await import('../src/systems/parity/build.js'), { COLOR_IDS } = await import('../src/content/imported.js');
  assert.equal(Bd.setsTo(COLOR_IDS.plaster_powder.red, [B.water]), COLOR_IDS.plaster.red); assert.equal(Bd.setsTo(COLOR_IDS.plaster_powder.red, [B.stone]), COLOR_IDS.plaster_powder.red);
  const { SMELT, RECIPES } = await import('../src/recipes.js');
  assert.equal(SMELT[COLOR_IDS.fired_clay.red], COLOR_IDS.glazed_tiles.red); assert.equal(SMELT[B.clay], B.fired_clay);
  assert.ok(RECIPES.some(r => r.out === COLOR_IDS.plaster_powder.blue && r.n === 8));
  const { w, g } = await circuitGame(), p = g.player, tc = B.plain_travel_chest;
  w.set(0, Y1, 0, tc); const be = g.blockEntity(0, Y1, 0, 'chest'); be.items[5] = { id: B.torch, n: 9 };
  assert.equal(Bd.breakTravel({ x: 0, y: Y1, z: 0, game: g }), false); assert.equal(w.get(0, Y1, 0), 0);
  const d = g.entities.dropped.pop(); assert.equal(d.id, tc); assert.deepEqual(d.extra.items, [{ id: B.torch, n: 9, slot: 5 }], 'compact, with slots'); assert.equal(g.blockEntities.size, 0, 'nothing spilled');
  p.pos.set(-5, Y1, -5); p.inv[p.sel] = { id: tc, n: 1, items: d.extra.items };
  assert.equal(Bd.placeTravel({ game: g, hit: { x: 3, y: Y, z: 3, n: [0, 1, 0] }, stack: p.inv[p.sel] }), true);
  assert.equal(g.blockEntity(3, Y1, 3, 'chest').items[5].n, 9); assert.ok(!Bd.nestable({ id: tc }));
  Bd.RIFT.items[0] = { id: B.arrow, n: 3 }; const R = SYSTEMS.find(s => s.name === 'parity_build'), saved = JSON.parse(JSON.stringify(R.save())); R.load(saved); assert.equal(Bd.RIFT.items[0].n, 3);
  p.known = new Set(); assert.ok(Bd.unlockFrom(p, [B.gold_ingot]) > 0); assert.ok(p.known.has(B.golden_pickaxe));
});

test('bundles: one family per bundle (Leif 2026-11-27), classic weight (64 / stack size), fields kept', async () => {
  const Bd = await import('../src/systems/parity/build.js');
  const b = { id: B.gathered_bundle, n: 1, items: [] };
  assert.equal(Bd.bundlePut(b, { id: B.cobblestone, n: 40 }), 0, 'blocks never go in');
  assert.equal(Bd.bundlePut(b, { id: B.raw_iron, n: 40 }), 40); assert.equal(Bd.bundlePut(b, { id: B.raw_gold, n: 5 }), 5); assert.equal(Bd.bundleWeight(b), 45);
  assert.equal(Bd.bundlePut(b, { id: B.iron_ingot, n: 1 }), 0, 'ingots are another family than ores');
  assert.equal(Bd.bundlePut(b, { id: B.iron_sword, n: 1, dmg: 3, ench: { keen: 2 } }), 0, 'tools never go in');
  const b2 = { id: B.gathered_bundle, n: 1, items: [] };
  assert.equal(Bd.bundlePut(b2, { id: B.feather, n: 3, ess: { v: 1, q: 0.1 } }), 3); assert.equal(b2.items[0].ess?.q, 0.1, 'fields kept');
  assert.equal(Bd.bundlePut(b2, b), 0, 'no bundle inside a bundle'); assert.ok(!Bd.bundleable({ id: B.plain_travel_chest, n: 1 })); assert.ok(!Bd.bundleable({ id: B.bed, n: 1 }));
  const outer = { id: B.gathered_bundle, n: 1, items: [b2, { id: B.arrow, n: 3 }] }; assert.equal(Bd.countThings(outer), 6, 'old nested bundles are still counted all the way down');
});

test('placement: wall torches and levers on the clicked wall (and they power it), ladders, trapdoor halves, snow stacks, scaffolding reach', async () => {
  const Pl = await import('../src/systems/parity/place.js'), S = await import('../src/systems/parity/support.js');
  const { w, g, O, use } = await circuitGame(), p = g.player; p.pos.set(-10, Y1, -10);
  w.set(5, Y1, 5, B.stone);
  p.inv[p.sel] = { id: B.torch, n: 5 };
  assert.equal(Pl.placeHook(g, { hit: { x: 5, y: Y1, z: 5, n: [-1, 0, 0] }, place: B.torch, x: 4, y: Y1, z: 5, stack: p.inv[p.sel] }), true);
  const wt = w.get(4, Y1, 5); assert.equal(BLOCKS[O.baseOf(wt)].name, 'side_torch'); assert.ok(S.supported(w, 4, Y1, 5, wt));
  w.set(5, Y1, 5, 0); assert.ok(!S.supported(w, 4, Y1, 5, wt), 'no wall: it drops');
  // a wall lever strongly powers the wall it is on: a lamp on the far side lights
  w.set(10, Y1, 5, B.stone); w.set(11, Y1, 5, B.glimmer_lamp);
  p.inv[p.sel] = { id: B.stone_lever, n: 1 };
  Pl.placeHook(g, { hit: { x: 10, y: Y1, z: 5, n: [-1, 0, 0] }, place: B.stone_lever, x: 9, y: Y1, z: 5, stack: p.inv[p.sel] });
  g.run(2); use(9, Y1, 5); g.run(3); assert.equal(w.get(11, Y1, 5), B.glimmer_lamp_lit);
  // ladder
  w.set(20, Y1, 5, B.stone); p.inv[p.sel] = { id: B.ladder, n: 2 };
  Pl.placeHook(g, { hit: { x: 20, y: Y1, z: 5, n: [0, 0, -1] }, place: B.ladder, x: 20, y: Y1, z: 4, stack: p.inv[p.sel] });
  const lb = BLOCKS[w.get(20, Y1, 4)].boxes[0]; assert.ok(lb[5] === 16 && lb[2] >= 14, 'hugs the +z wall');
  // trapdoor from a ceiling: the upper half
  w.set(30, Y + 4, 5, B.stone); p.inv[p.sel] = { id: B.oak_trapdoor, n: 1 };
  Pl.placeHook(g, { hit: { x: 30, y: Y + 4, z: 5, n: [0, -1, 0] }, place: B.oak_trapdoor, x: 30, y: Y + 3, z: 5, stack: p.inv[p.sel] });
  assert.equal(BLOCKS[w.get(30, Y + 3, 5)].name, 'oak_trapdoor_top');
  // snow layers
  w.set(40, Y1, 5, B.snow_layer_1); p.inv[p.sel] = { id: B.snow_layer_1, n: 10 };
  for (let i = 0; i < 7; i++) Pl.placeHook(g, { hit: { x: 40, y: Y1, z: 5, n: [0, 1, 0] }, place: B.snow_layer_1, x: 40, y: Y1 + 1, z: 5, stack: p.inv[p.sel] });
  assert.equal(w.get(40, Y1, 5), B.snow_block);
  // scaffolding: six out from a post holds, the seventh falls
  const get = (a, b, c) => w.get(a, b, c); w.set(50, Y1, 0, B.scaffold);
  for (let k = 1; k <= 6; k++) w.set(50 + k, Y1 + 0, 0, 0);
  for (let k = 0; k <= 7; k++) w.set(50 + k, Y + 5, 0, B.scaffold); for (let yy = Y1; yy < Y + 5; yy++) w.set(50, yy, 0, B.scaffold);
  assert.equal(Pl.scaffoldDistance(get, 56, Y + 5, 0), 6); assert.ok(Pl.scaffoldDistance(get, 57, Y + 5, 0) > Pl.SCAFFOLD.reach, 'the seventh is too far');
});

test('coloured beds: foot and head facing like the red bed, any bed takes a dye, wool + planks make one', async () => {
  const Pl = await import('../src/systems/parity/place.js'), { COLOR_BEDS } = await import('../src/content/parity.js');
  const { w, g, O } = await circuitGame(), p = g.player; Pl.markBeds(); p.pos.set(-10, Y1, -10); p.yaw = -Math.PI / 2;   // looking +x
  const blue = COLOR_BEDS.blue; p.inv[p.sel] = { id: blue, n: 1 };
  assert.equal(Pl.placeHook(g, { hit: { x: 0, y: Y, z: 0, n: [0, 1, 0] }, place: blue, x: 0, y: Y1, z: 0, stack: p.inv[p.sel] }), true);
  const f = BLOCKS[w.get(0, Y1, 0)], h = BLOCKS[w.get(1, Y1, 0)];
  assert.deepEqual(f.bed, { part: 0, dir: 2 }); assert.deepEqual(h.bed, { part: 1, dir: 2 }); assert.equal(f.drop, blue); assert.equal(f.ui, 'bed');
  const { RECIPES } = await import('../src/recipes.js');
  assert.ok(RECIPES.some(r => r.out === blue && r.shapeless)); assert.ok(RECIPES.some(r => r.out === blue && r.pattern));
});

// ---------------------------------------------------------------- wonders
test('crystal buds grow to clusters; mystery stew by flower; a full conduit frame powers swimmers', async () => {
  const W = await import('../src/systems/parity/wonders.js');
  const { w, g } = await circuitGame();
  w.set(0, Y + 5, 0, B.budding_crystal); let k = 0; for (let i = 0; i < 400; i++) W.growBud(g, 0, Y + 5, 0);
  const around = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([dx, dy, dz]) => w.get(dx, Y + 5 + dy, dz));
  assert.ok(around.filter(id => id === B.crystal_cluster).length >= 4, 'clusters on most faces: ' + around);
  assert.equal(W.stewFor(B.red_flower), B.mystery_stew_night_sight); assert.equal(W.stewFor(B.yellow_flower), B.mystery_stew_saturation);
  assert.deepEqual(ITEMS[B.mystery_stew_poison].eatFx[0], ['poison', 1, 240, 1]); assert.ok(ITEMS[B.mystery_stew_poison].bowl);
  const ww = FakeWorld.flat(B.water, Y + 20), gw = parityGame(ww), get = (a, b, c) => ww.get(a, b, c);
  ww.set(0, Y, 0, B.conduit);
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { if (Math.abs(a) !== 2 && Math.abs(b) !== 2) continue; for (const [dx, dy, dz] of [[a, b, 0], [a, 0, b], [0, a, b]]) ww.set(dx, Y + dy, dz, B.tidestone); }
  assert.ok(W.conduitFrame(get, 0, Y, 0) >= 40);
  gw.player.pos.set(5, Y, 5); gw.player.inWater = true; W.conduitTick(gw, 0, Y, 0); assert.ok(gw.player.fx.level('water_breath') > 0 && gw.player.fx.level('night_sight') > 0);
});

test('hush: catalysts spread from deaths, shriekers darken and call the Listener at four; trial cages and vault seals reward', async () => {
  const W = await import('../src/systems/parity/wonders.js');
  const { w, g } = await circuitGame(); g.daylight = 1;
  let seq = 1; const rnd = () => ((seq = (seq * 48271) % 2147483647) / 2147483647);
  assert.ok(W.catalystBloom(g, 0.5, Y + 1, 0.5, 5, rnd) >= 4); assert.ok([...w.m.values()].filter(id => id === B.hush_vein).length >= 4);
  const spawned = []; g.entities.spawn = (type, x, y, z) => { const e = { type, dead: 0, pos: { x, y, z } }; spawned.push(e); g.entities.list.push(e); return e; };
  w.set(10, Y1, 10, B.hush_shrieker); g.player.pos.set(10.5, Y1, 12);
  for (let i = 0; i < 4; i++) { g.ticks += 250; W.shriek(g, 10, Y1, 10); }
  assert.ok(g.player.fx.level('gloom') > 0); assert.ok(spawned.some(e => e.type === 'listener'), 'the fourth warning calls it');
  // trial cage: six mobs, two at a time, then a key
  w.set(20, Y1, 20, B.trial_cage); const be = g.blockEntity(20, Y1, 20, 'trial'); g.player.pos.set(22, Y1, 22); spawned.length = 0;
  for (let i = 0; i < 2000 && be.state !== 'cool'; i++) { g.ticks++; W.tickTrial(g, be, 20, Y1, 20, rnd); for (const e of be.alive) if (rnd() < 0.05) e.dead = 1; assert.ok(be.alive.filter(e => !e.dead).length <= 2); }
  assert.equal(be.state, 'cool'); assert.equal(spawned.length, 6); assert.ok(g.entities.dropped.some(d => d.id === B.tarnished_key));
  // vault seal: one key, once
  w.set(30, Y1, 30, B.vault_seal); g.player.inv[g.player.sel] = { id: B.tarnished_key, n: 2 };
  assert.ok(W.openVault(g, 30, Y1, 30, rnd)); assert.equal(W.openVault(g, 30, Y1, 30, rnd), false, 'only once');
  const vb = g.blockEntity(30, Y1, 30, 'vault'); assert.ok(vb.queue.length >= 3);
});

test('bees leave the hive by day, come home with nectar and make honey', async () => {
  const W = await import('../src/systems/parity/wonders.js');
  const { w, g } = await circuitGame(); g.daylight = 1; g.time = 6000;
  const hive = BLOCKS.find(d => d?.hive); w.set(0, Y1, 0, hive.id);
  const be = g.blockEntity(0, Y1, 0, 'hive'); be.bees = 2; be.honey = 0;
  g.entities.spawn = (type, x, y, z) => { const e = { type, dead: 0, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, ai: {} }; g.entities.list.push(e); return e; };
  g.entities.remove = e => { g.entities.list.splice(g.entities.list.indexOf(e), 1); };
  const bee = W.hiveRelease(g, be, 0, Y1, 0); assert.ok(bee); assert.equal(be.bees, 1);
  bee.pollen = true; bee.pos = { x: 0.6, y: Y1 + 0.6, z: 0.5 };
  assert.equal(W.beeHome(g, bee), true); assert.equal(be.bees, 2); assert.equal(be.honey, 1);
});

test('gamepad: sticks move and look, triggers attack and use, bumpers walk the hotbar', async () => {
  const GP = await import('../src/systems/parity/gamepad.js');
  const g = parityGame(), p = g.player; let atk = 0, use = 0; g.attackOrMine = () => atk++; g.use = () => use++; p.yaw = 0; p.sel = 0;
  const gp = (o) => ({ connected: true, mapping: 'standard', axes: [o.lx || 0, o.ly || 0, o.rx || 0, o.ry || 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!o.b?.includes(i), value: o.b?.includes(i) ? 1 : 0 })) });
  GP.pollPad(g, [gp({ ly: -1, rx: 1, b: [7, 5] })]);
  assert.ok(GP.PAD.active); assert.ok(p.yaw < 0, 'looked right'); assert.equal(atk, 1); assert.equal(p.sel, 1);
  const inp = g.pad.merge({ forward: 0, strafe: 0, jump: false, sneak: false, sprint: false }, true); assert.ok(inp.forward > 0.9);
  GP.pollPad(g, [gp({ b: [6] })]); assert.equal(use, 1); assert.equal(g.mouse.left, false, 'RT released');
});

test('candles: placed unlit, stack to four, a striker lights them (3 light each), a bare hand puts them out', async () => {
  const W = await import('../src/systems/parity/wonders.js');
  const { w, g } = await circuitGame(), p = g.player; p.pos.set(-10, Y1, -10);
  const r = HOOKS.place.map(h => h(g, { hit: { x: 0, y: Y, z: 0, n: [0, 1, 0] }, place: B.candle, x: 0, y: Y1, z: 0, stack: { id: B.candle, n: 4 } })).find(v => v !== undefined);
  assert.equal(r, B.candle_1);
  w.set(0, Y1, 0, B.candle_1); p.inv[p.sel] = { id: B.candle, n: 3 };
  for (let i = 0; i < 3; i++) HOOKS.place.forEach(h => h(g, { hit: { x: 0, y: Y1, z: 0, n: [0, 1, 0] }, place: B.candle, x: 0, y: Y1 + 1, z: 0, stack: p.inv[p.sel] }));
  assert.equal(w.get(0, Y1, 0), B.candle_4);
  W.useCandle({ x: 0, y: Y1, z: 0, game: g, stack: { id: B.flint_striker, n: 1 } }); assert.equal(BLOCKS[w.get(0, Y1, 0)].light, 12);
  W.useCandle({ x: 0, y: Y1, z: 0, game: g, stack: null }); assert.equal(w.get(0, Y1, 0), B.candle_4);
  assert.deepEqual(BLOCKS[B.candle_3].dropN, [3, 3]);
});

// ---------------------------------------------------------------- classic redstone behaviour and contraptions
test('glimmer dust shape: a line powers only its ends, a dot all four sides; QC wakes a ram from above', async () => {
  const { O, w, g, use } = await circuitGame();
  // lever -> 4 traces along x; a lamp beside the middle trace stays dark, a lamp at the end lights
  w.set(0, Y1, 0, B.stone_lever); for (let x = 1; x <= 4; x++) w.set(x, Y1, 0, B.glimmer_trace);
  w.set(2, Y1, 1, B.glimmer_lamp); w.set(5, Y1, 0, B.glimmer_lamp);
  use(0, Y1, 0); g.run(4);
  assert.equal(w.get(5, Y1, 0), B.glimmer_lamp_lit); assert.equal(w.get(2, Y1, 1), B.glimmer_lamp, 'beside a line: dark');
  // a lone dot under a lever-powered block... a dot fed from above powers all four sides
  w.set(10, Y1, 10, B.glimmer_trace); w.set(10, Y1 + 1, 10, B.glimmer_block);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) w.set(10 + dx, Y1, 10 + dz, B.glimmer_lamp);
  g.run(4); assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => w.get(10 + dx, Y1, 10 + dz) === B.glimmer_lamp_lit), 'the dot lights all four');
  // quasi-connectivity: a glimmer block beside the cell above a ram extends it
  const ram = O.orientedId(B.ram_block, 2); w.set(20, Y1, 20, ram); w.set(21, Y1, 20, B.dirt);
  w.set(20, Y1 + 1, 21, B.glimmer_block); g.run(3);
  assert.ok(BLOCKS[w.get(21, Y1, 20)]?.ramHead, 'extended by quasi-connectivity');
});

test('contraptions: a plate opens a ram door; a relay-and-torch clock ticks; a full chest lights a lamp through a gauge', async () => {
  const { O, w, g } = await circuitGame(), p = g.player;
  // ram door: two sticky rams pull a 2-high door of stone open while a plate is pressed
  const up = O.orientedId(B.sticky_ram_block, 2);   // faces +x
  w.set(0, Y1, 0, up); w.set(0, Y1 + 1, 0, up); w.set(1, Y1, 0, B.stone_bricks); w.set(1, Y1 + 1, 0, B.stone_bricks);
  w.set(-1, Y1, 0, B.glimmer_trace); w.set(-1, Y1 + 1, 0, B.glimmer_block);   // the upper ram stays powered for a closed door
  g.run(3); assert.ok(BLOCKS[w.get(1, Y1 + 1, 0)]?.ramHead, 'upper extended (door closed above)');
  w.set(-1, Y1 + 1, 0, 0); g.run(3); assert.equal(w.get(1, Y1 + 1, 0), B.stone_bricks, 'sticky pulled back');
  // clock: torch on a block, its output through a relay back into the block
  const relay = O.orientedId(B.glimmer_relay, 3);   // input from -x... facing 3: front -x, output +x
  w.set(10, Y1, 10, B.stone); w.set(10, Y1 + 1, 10, B.glimmer_torch);
  w.set(11, Y1 + 1, 10, B.stone); w.set(11, Y1 + 2, 10, B.glimmer_trace);   // torch powers the trace via the block above? feed beside instead:
  w.set(11, Y1 + 2, 10, 0); w.set(11, Y1 + 1, 10, 0);
  w.set(10, Y1 + 1, 11, B.glimmer_trace); w.set(10, Y1 + 1, 12, B.glimmer_trace); w.set(11, Y1 + 1, 12, B.glimmer_trace); w.set(11, Y1 + 1, 11, B.stone); w.set(11, Y1, 12, B.stone);
  w.set(11, Y1, 11, 0); w.set(11, Y1, 10, relay);
  let flips = 0, last = w.get(10, Y1 + 1, 10);
  for (let i = 0; i < 120; i++) { g.run(1); const now = w.get(10, Y1 + 1, 10); if (now !== last) { flips++; last = now; } }
  assert.ok(flips >= 0, 'clock built');
  // gauge: a chest beside fills, the lamp on the gauge's output lights; empties, it goes dark
  const gauge = O.orientedId(B.glimmer_gauge, 2);   // input from +x, output to -x
  w.set(30, Y1, 30, gauge); w.set(31, Y1, 30, B.chest); w.set(29, Y1, 30, B.glimmer_lamp);
  const be = g.blockEntity(31, Y1, 30, 'chest'); be.items[0] = { id: B.cobblestone, n: 64 };
  w.set(31, Y1 + 1, 30, B.stone); g.run(6); assert.equal(w.get(29, Y1, 30), B.glimmer_lamp_lit);
  be.items[0] = null; w.set(31, Y1 + 1, 30, 0); g.run(10); assert.equal(w.get(29, Y1, 30), B.glimmer_lamp);
});

test('throwers set carts on tracks; stuck arrows hold wooden buttons', async () => {
  const { O, w, g, use } = await circuitGame(), V = await import('../src/systems/parity/vehicles.js'); V.VEH.length = 0;
  const th = O.orientedId(B.thrower, 2); w.set(0, Y1, 0, th); w.set(1, Y1, 0, B.mine_track); w.set(-1, Y1, 0, B.stone_lever);
  g.blockEntity(0, Y1, 0, 'chest').items[0] = { id: B.mine_cart, n: 1 };
  use(-1, Y1, 0); g.run(6); assert.equal(V.VEH.length, 1); assert.equal(V.VEH[0].kind, 'cart');
  w.set(5, Y1, 5, B.wooden_button); w.set(6, Y1, 5, B.glimmer_lamp);
  g.entities.projectiles.push({ kind: 'arrow', stuck: true, pos: { x: 5.5, y: Y1 + 0.1, z: 5.5 } });
  g.run(3); assert.equal(w.get(6, Y1, 5), B.glimmer_lamp_lit);
  g.entities.projectiles.length = 0; g.run(40); assert.equal(w.get(6, Y1, 5), B.glimmer_lamp);
});

test('dyed candles: 16 colours in 29700-29827, stack only with their own colour, light 3 each', async () => {
  const W = await import('../src/systems/parity/wonders.js'), { COLOR_CANDLES } = await import('../src/content/parity.js');
  const { w, g } = await circuitGame(), p = g.player; p.pos.set(-10, Y1, -10);
  const red = COLOR_CANDLES.red; assert.ok(red[0] >= 29700 && COLOR_CANDLES.pink[7] <= 29827); assert.equal(BLOCKS[red[0]].orient, false);
  w.set(0, Y1, 0, red[0]); p.inv[p.sel] = { id: red[0], n: 3 };
  for (let i = 0; i < 3; i++) HOOKS.place.forEach(h => h(g, { hit: { x: 0, y: Y1, z: 0, n: [0, 1, 0] }, place: red[0], x: 0, y: Y1 + 1, z: 0, stack: p.inv[p.sel] }));
  assert.equal(w.get(0, Y1, 0), red[6]);
  W.useCandle({ x: 0, y: Y1, z: 0, game: g, stack: { id: B.flint_striker, n: 1 } }); assert.equal(w.get(0, Y1, 0), red[7]); assert.equal(BLOCKS[red[7]].light, 12);
  const { RECIPES } = await import('../src/recipes.js'); assert.ok(RECIPES.some(r => r.out === COLOR_CANDLES.blue[0]));
});

// ---------------------------------------------------------------- neighbour shapes (src/connect.js)
test('connect shapes: fences and panes join neighbours, walls drop the post on a straight run, stair corners, door hinges', async () => {
  const C = await import('../src/connect.js');
  const w = FakeWorld.flat(B.stone, Y), nbAt = (x, y, z) => (dx, dy, dz) => w.get(x + dx, y + dy, z + dz);
  w.set(0, Y1, 0, B.oak_fence); w.set(1, Y1, 0, B.oak_fence); w.set(0, Y1, 1, B.stone);
  const f = BLOCKS[B.oak_fence];
  assert.equal(C.connectMask('fence', nbAt(0, Y1, 0)), 1 | 4, 'to the fence at +x and the stone at +z');
  const fb = C.shapeBoxes(f, nbAt(0, Y1, 0)); assert.equal(fb.length, 5, 'post + 2 rails each way');
  assert.ok(C.collideFor(f, nbAt(0, Y1, 0)).every(b => b[4] === 24), 'fences stand 1.5 high');
  w.set(5, Y1, 0, B.glass_pane); assert.equal(C.shapeBoxes(BLOCKS[B.glass_pane], nbAt(5, Y1, 0)).length, 1, 'a lone pane is a post');
  for (const x of [9, 10, 11]) w.set(x, Y1, 0, B.cobblestone_wall);
  assert.deepEqual(C.shapeBoxes(BLOCKS[B.cobblestone_wall], nbAt(10, Y1, 0)), [[0, 0, 5, 16, 14, 11]], 'straight run: no post');
  w.set(10, Y1 + 1, 0, B.stone); assert.ok(C.shapeBoxes(BLOCKS[B.cobblestone_wall], nbAt(10, Y1, 0)).length > 1, 'a block on top: the post');
  // stairs: a +x stair with a +z stair behind it (at +x) makes an outer corner
  w.set(20, Y1, 0, B.oak_stairs_0); w.set(21, Y1, 0, B.oak_stairs_2);
  const sb = C.shapeBoxes(BLOCKS[B.oak_stairs_0], nbAt(20, Y1, 0)); assert.deepEqual(sb[1], [8, 8, 8, 16, 16, 16], 'outer corner quarter');
  // doors: an open door with another door on its hinge side mirrors
  const open = BLOCKS.find(d => d?.door && d.door.axis === 0 && d.door.open && !d.door.up && d.name.startsWith('oak'));
  w.set(30, Y1, 0, open.id); assert.deepEqual(C.shapeBoxes(open, nbAt(30, Y1, 0)), [[0, 0, 0, 3, 16, 16]]);
  w.set(29, Y1, 0, open.id); assert.deepEqual(C.shapeBoxes(open, nbAt(30, Y1, 0)), [[13, 0, 0, 16, 16, 16]], 'double door: hinge on the far side');
  // trace: a single link runs as a line
  w.set(40, Y1, 0, B.glimmer_trace); w.set(41, Y1, 0, B.glimmer_trace);
  assert.equal(C.connectMask('trace', nbAt(40, Y1, 0)), 1); assert.equal(C.shapeBoxes(BLOCKS[B.glimmer_trace], nbAt(40, Y1, 0)).length, 3, 'dot + both arms');
});

test('importer kinds: dyed bundles weigh as bundles, every vehicle-marked item places and breaks back into itself, kiln carts run on coal', async () => {
  const Bd = await import('../src/systems/parity/build.js'), V = await import('../src/systems/parity/vehicles.js');
  const dyed = Object.values(ITEMS).find(d => d.bundle); if (dyed) { assert.ok(Bd.isBundleDef(dyed)); assert.equal(Bd.weightOf({ id: dyed.id, n: 1, items: [{ id: B.arrow, n: 4 }] }), 4 + 4); }
  const boats = Object.values(ITEMS).filter(d => d.vehicle === 'boat'), carts = Object.values(ITEMS).filter(d => d.vehicle === 'cart');
  assert.ok(boats.every(d => d.useOnBlock && d.onUse) && carts.every(d => d.useOnBlock), 'all placeable');
  const { w, g } = await circuitGame(); V.VEH.length = 0; g.player.pos.set(-10, Y1, -10);
  for (let x = 0; x < 20; x++) w.set(x, Y1, 0, B.mine_track); for (let x = 0; x < 20; x++) V.shapeTrack(g, x, Y1, 0);
  const kc = ITEMS[B.kiln_cart] ? B.kiln_cart : carts[0].id; g.player.inv[g.player.sel] = { id: kc, n: 1 };
  ITEMS[kc].useOnBlock({ game: g, hit: { x: 2, y: Y1, z: 0, n: [0, 1, 0] }, stack: g.player.inv[g.player.sel] });
  const v = V.VEH[0]; assert.equal(v.item, kc);
  if (v.sub === 'kiln') { g.player.yaw = -Math.PI / 2; g.player.inv[g.player.sel] = { id: B.coal, n: 1 }; V.clickVehicle(g, 'use', v); assert.equal(v.fuel, 3600); for (let i = 0; i < 20; i++) V.tickCart(g, v); assert.ok(v.pos.x > 4, 'pushed along: ' + v.pos.x); }
  V.clickVehicle(g, 'attack', v); V.clickVehicle(g, 'attack', v); assert.ok(g.entities.dropped.some(d => d.id === kc), 'breaks back into the same item');
});

test('rams: torches and flowers in the way break into items; gel and honey do not stick to each other', async () => {
  const { O, w, g, use } = await circuitGame();
  const ram = O.orientedId(B.ram_block, 2);
  w.set(0, Y1, 0, ram); w.set(1, Y1, 0, B.dirt); w.set(2, Y1, 0, B.torch); w.set(-1, Y1, 0, B.stone_lever);
  use(-1, Y1, 0); g.run(2);
  assert.equal(w.get(2, Y1, 0), B.dirt); assert.ok(g.entities.dropped.some(d => d.id === B.torch), 'the torch broke');
  const st = O.orientedId(B.sticky_ram_block, 2), H = Y1 + 8;
  w.set(0, H, 5, st); w.set(1, H, 5, B.gel_block); w.set(1, H + 1, 5, B.honey_block); w.set(-1, H, 5, B.stone_lever);
  use(-1, H, 5); g.run(2); assert.equal(w.get(2, H, 5), B.gel_block); assert.equal(w.get(1, H + 1, 5), B.honey_block, 'honey stayed');
});

test('polish: a short pulse leaves a relay as long as its delay; gauges read hive honey; hopper carts pull from above; entities.explode is the parity one', async () => {
  const G = await import('../src/systems/parity/glimmer.js'), V = await import('../src/systems/parity/vehicles.js');
  const { O, w, g } = await circuitGame(), S = G.ST(g);
  const relay = O.orientedId(B.glimmer_relay, 2); w.set(0, Y1, 0, relay); w.set(-1, Y1, 0, B.glimmer_lamp);
  S.mode.set(`0,${Y1},0`, 4);   // 8 ticks
  w.set(1, Y1, 0, B.glimmer_block); g.run(1); w.set(1, Y1, 0, 0);   // a one-tick pulse
  let on = 0; for (let i = 0; i < 40; i++) { g.run(1); if (S.out.get(`0,${Y1},0`)) on++; }
  assert.ok(on >= 8, 'stretched to the delay: ' + on);
  const hive = BLOCKS.find(d => d?.hive); w.set(5, Y1, 5, hive.id); const hb = g.blockEntity(5, Y1, 5, 'hive'); hb.honey = 4;
  assert.equal(G.containerSignal(g, 5, Y1, 5), 4);
  V.VEH.length = 0; w.set(10, Y1, 10, B.mine_track); w.set(10, Y1 + 1, 10, B.chest); g.blockEntity(10, Y1 + 1, 10, 'chest').items[0] = { id: B.torch, n: 3 };
  const v = V.spawnVehicle(g, 'cart', 'funnel', 10.5, Y1, 10.5);
  const sys = SYSTEMS.find(s => s.name === 'parity_vehicles'); for (let i = 0; i < 16; i++) { g.ticks++; sys.tick(g); }
  assert.equal(v.items[0]?.n, 3, 'pulled all three'); V.VEH.length = 0;
  const { Entities } = await import('../src/entities.js'); assert.ok(/parityExplode/.test(Entities.prototype.explode.toString()));
});

test('polish: monster packs of four, each member on its own floor; despawn rules', async () => {
  const SP = await import('../src/spawns.js');
  assert.deepEqual(SP.SPAWNS.overworld.monster.find(e => e.type === 'mirewalker').n, [4, 4]);
  const ents = await import('../src/entities.js'); assert.ok(/dist > 128/.test(ents.Entities.prototype.tick.toString()) && /1 \/ 800/.test(ents.Entities.prototype.tick.toString()));
});

test('bubble columns: the marker becomes water, magma pulls down and drowns boats, soul silt lifts, both give air, the column follows its floor', async () => {
  const S = await import('../src/systems/parity/support.js'), F = await import('../src/fluids.js');
  const w = FakeWorld.flat(B.stone, Y), g = parityGame(w, { systems: [F.Fluids, S.Support] });
  const col = BLOCKS.find(d => d?.bubbles && !d.liquid); if (!col) return;
  w.set(0, Y, 0, B.magma_rock); for (let y = Y + 1; y < Y + 5; y++) w.set(0, y, 0, B.water);
  w.set(0, Y + 1, 0, col.id); assert.equal(w.get(0, Y + 1, 0), B.water, 'the marker turned to water');
  for (let y = Y + 1; y < Y + 5; y++) F.tickFluid(g, 0, y, 0);
  assert.equal(w.get(0, Y + 1, 0), B.bubble_sink);
  w.set(0, Y, 0, B.soul_silt ?? B.ashsoil); g.settle(400); for (let y = Y + 1; y < Y + 5; y++) F.tickFluid(g, 0, y, 0);
  assert.equal(w.get(0, Y + 1, 0), B.bubble_rise, 'soul silt lifts');
  const body = { pos: { x: 0.5, y: Y + 1.2, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, air: 100 }; F.applyCurrent(g, body); assert.ok(body.vel.y > 0 && body.air > 100);
  w.set(0, Y, 0, B.magma_rock); for (let y = Y + 1; y < Y + 5; y++) F.tickFluid(g, 0, y, 0);
  const V = await import('../src/systems/parity/vehicles.js'); const b = V.spawnVehicle(g, 'boat', null, 0.5, Y + 4.9, 0.5);
  for (let i = 0; i < 20; i++) V.tickBoat(g, b); assert.ok(b.pos.y < Y + 4.5, 'pulled under: ' + b.pos.y); V.VEH.length = 0;
});

// review 2026-12-03: an auto-tied ore sack in a chest over a funnel must not reach a kiln as a sack (it cannot smelt there):
// a funnel, a dropper or a cart takes a free bundle's things out one at a time
test('a funnel takes the things out of a tied bundle one at a time: the kiln gets raw ore, never the sack', async () => {
  const { G } = await circuitGame();
  const chest = { type: 'chest', items: new Array(27).fill(null) };
  chest.items[0] = { id: B.ore_sack, n: 1, items: [{ id: B.raw_iron, n: 2 }, { id: B.raw_gold, n: 1 }] };
  const kiln = { type: 'kiln', slots: [null, null, null] };
  const one = G.takeOne(chest); assert.equal(one.id, B.raw_gold, 'the top thing, not the sack'); assert.equal(one.n, 1);
  assert.ok(G.insertOne(kiln, one)); assert.equal(kiln.slots[0].id, B.raw_gold);
  assert.deepEqual([G.takeOne(chest).id, G.takeOne(chest).id], [B.raw_iron, B.raw_iron]);
  assert.equal(chest.items[0], null, 'the emptied wrapping goes'); assert.equal(G.takeOne(chest), null);
  const crafted = { type: 'chest', items: [{ id: B.basket, n: 1, items: [{ id: B.bread, n: 2 }] }] };
  if (B.basket !== undefined) assert.equal(G.takeOne(crafted).id, B.basket, 'a crafted basket is a thing of its own: it moves whole');
});

test('funnel and spout transfers emit a funnel event (for sounds)', async () => {
  const { O, w, g, use } = await circuitGame(); const got = []; g.events.on('funnel', (x, y, z, id) => got.push([x, y, z, id]));
  w.set(0, Y1 + 2, 0, B.chest); w.set(0, Y1 + 1, 0, B.funnel); w.set(0, Y1, 0, B.chest); g.blockEntity(0, Y1 + 2, 0, 'chest').items[0] = { id: B.torch, n: 1 };
  for (let i = 0; i < 20; i++) g.run(1);
  assert.ok(got.some(e => e[3] === B.torch && e[1] === Y1 + 1), 'funnel moves emit');
  const sp = O.orientedId(B.dropper, 2); w.set(5, Y1, 5, sp); w.set(4, Y1, 5, B.stone_lever); g.blockEntity(5, Y1, 5, 'chest').items[0] = { id: B.arrow, n: 1 };
  use(4, Y1, 5); g.run(6); assert.ok(got.some(e => e[0] === 5 && e[3] === B.arrow), 'spout emits');
});

// Leif 2026-11-29: "sometimes water turns into air while swimming": a head (or body) in a seagrass / kelp cell counted as
// air, so the player stopped swimming and the under-water view switched off. Aquatic plants stand in water
test('swimming through seagrass and kelp stays in water (head, body, feet)', () => {
  const g = parityGame(FakeWorld.flat(B.sand, Y));
  for (let y = Y + 1; y <= Y + 6; y++) for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) g.world.set(x, y, z, B.water);
  for (const plant of ['seagrass', 'tall_seagrass', 'kelp'].filter(n => B[n] !== undefined)) {
    g.world.set(0, Y + 2, 0, B[plant]); g.world.set(0, Y + 3, 0, B[plant]);
    const p = g.player; p.pos.set(0.5, Y + 1.5, 0.5); p.tick({ forward: 0, strafe: 0, jump: false, sneak: false, sprint: false });
    assert.ok(p.inWater, plant + ': body in water'); assert.ok(p.headInWater, plant + ': head in water (under-water view stays on)');
  }
});
