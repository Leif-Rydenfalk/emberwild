// Life that comes with the land: classic chunk-generation animals (a 10% chance per new chunk, rolled again after
// each pack: herds by biome from the spawn tables), kept with their chunk when you walk away (classic animals do
// not despawn) and back when it loads again; bats in the dark under ground (ambient, classic packs of 8).
import { BLOCKS, BY_NAME as B } from '../../blocks.js';
import { system, AI } from '../../registry.js';
import { MOBS } from '../../entities.js';
import { SPAWNS, pickSpawn, spotContext, spotLight, spotPlace, addSpawn, noteKinds, chunkKinds } from '../../spawns.js';
import * as BAL from '../../balance.js';
import { sites } from '../../sitescan.js';
import { lootFinish } from '../../structures.js';
import * as THREE from '../../../vendor/three.module.js';

export const POP = new Set(), STASH = new Map();   // populated chunk keys; chunk key -> [{ type, x, y, z, health, age, tag }]
const ck = (dim, cx, cz) => dim + ':' + cx + ',' + cz;
function surface(g, x, z) {
  const w = g.world, t = w.top(x, z, (g.player?.pos.y ?? 128) + 64); if (!(t > -1e9) || t < -2000) return null;
  const b = w.get(x, t, z); if (!(b > 0) || BLOCKS[b]?.liquid) return null;
  if (w.get(x, t + 1, z) !== 0 || w.get(x, t + 2, z) !== 0) return null;
  return { y: t, solid: true, cave: false, ground: BLOCKS[b]?.name };
}
function keep(g, e, key) { e.chunkKey = key; e.onDespawn = x => { if (x.tamed || x.persist || x.tag) return; const a = STASH.get(key) || []; a.push({ type: x.type, x: x.pos.x, y: x.pos.y, z: x.pos.z, health: x.health, age: x.age }); STASH.set(key, a); }; }
// kinds: the structure kind of each of the chunk's columns, from the sites worker (else structureAt here: a cold one plans
// a castle, populate.ctx up to 313 ms in one tick on debian); rolled: the first chance roll was already made and passed
export function populate(g, cx, cz, rand = Math.random, kinds = null, rolled = false) {
  const w = g.world, dim = w.dim, key = ck(dim, cx, cz);
  if (dim !== 0 || POP.has(key)) return 0;
  POP.add(key);
  const table = SPAWNS.overworld?.creature; if (!table) return 0;
  let made = 0;
  // the parts into the budget report (round 4: a 1091 ms parity_populate tick on debian had no breakdown)
  const BG = g.budget; let tq = performance.now(); const lap = BG ? (k) => { const t = performance.now(); BG.rec('populate.' + k, t - tq, true); tq = t; } : () => {};
  for (let k = 0; k < BAL.CHUNK_SPAWN.tries && ((k === 0 && rolled) || rand() < BAL.CHUNK_SPAWN.chance); k++) {
    const x0 = cx * 16 + Math.floor(rand() * 16), z0 = cz * 16 + Math.floor(rand() * 16), spot = surface(g, x0, z0); if (!spot) { lap('spot'); continue; }
    const ctx = kinds ? spotPlace(g, x0, z0, spotLight(g, x0, z0, spot), kinds[(x0 & 15) + ((z0 & 15) << 4)] ?? null) : spotContext(g, x0, z0, spot); ctx.cat = 'creature'; ctx.dark = false; ctx.night = false;
    const pick = pickSpawn(table, ctx, rand); lap('ctx'); if (!pick) continue;
    for (let n = 0; n < Math.max(pick.n, pick.entry?.n?.[1] ?? 1); n++) {
      const x = cx * 16 + Math.floor(rand() * 16), z = cz * 16 + Math.floor(rand() * 16), sp = surface(g, x, z); lap('spot'); if (!sp) continue;
      if (pick.entry?.ground && !pick.entry.ground.includes(sp.ground)) continue;
      const e = g.entities.spawn(pick.type, x + 0.5, sp.y + 1, z + 0.5); lap('spawn'); if (!e) continue;
      e.def.onSpawn?.(g.entities, e, ctx); keep(g, e, key); made++; lap('onSpawn');
    }
  }
  return made;
}
export function restore(g, cx, cz) {
  const key = ck(g.world.dim, cx, cz), a = STASH.get(key); if (!a) return 0;
  STASH.delete(key);
  for (const o of a) { const e = g.entities.spawn(o.type, o.x, o.y, o.z); if (e) { if (o.health) e.health = o.health; if (o.age < 0) e.age = o.age; keep(g, e, key); } }
  return a.length;
}

// ---------------------------------------------------------------- bats (ambient)
MOBS.duskbat ||= { display: 'Bat', w: 0.5, h: 0.9, health: 6, speed: 0.08, ai: 'bat', fly: true, ambient: true, dims: [0], drops: [], xp: 0,
  model: () => { const T = THREE;
    const g = new T.Group(), m = new T.MeshLambertMaterial({ color: 0x3a2a24 }), b = new T.Mesh(new T.BoxGeometry(0.2, 0.25, 0.2), m); b.position.y = 0.5; g.add(b);
    const wings = []; for (const s of [-1, 1]) { const wg = new T.Mesh(new T.BoxGeometry(0.35, 0.02, 0.2), m); wg.position.set(s * 0.25, 0.55, 0); g.add(wg); wings.push(wg); } return { root: g, head: b, legs: [], arms: [], wings }; } };
AI.bat = (E, e, c) => {   // flutters about in the dark, turning often; shies from light and from you
  const ai = e.ai;
  if (!ai.goal || ai.t <= 0 || Math.hypot(ai.goal.x - e.pos.x, ai.goal.y - e.pos.y, ai.goal.z - e.pos.z) < 1) { ai.t = 20 + Math.random() * 40; ai.goal = { x: e.pos.x + (Math.random() - 0.5) * 10, y: e.pos.y + (Math.random() - 0.5) * 4, z: e.pos.z + (Math.random() - 0.5) * 10 }; }
  const dx = ai.goal.x - e.pos.x, dy = ai.goal.y - e.pos.y, dz = ai.goal.z - e.pos.z, l = Math.hypot(dx, dy, dz) || 1;
  e.vel.x += dx / l * 0.02; e.vel.y += dy / l * 0.02 + 0.004; e.vel.z += dz / l * 0.02; e.vel.x *= 0.9; e.vel.y *= 0.9; e.vel.z *= 0.9;
  for (const w of e.model?.wings || []) w.rotation.z = Math.sin((c.game.ticks || 0) * 1.3) * 0.8 * Math.sign(w.position.x);
  return { mx: 0, mz: 0 };
};
addSpawn('overworld', 'ambient', { type: 'duskbat', w: 10, n: [8, 8], cave: true, anyLight: true, cap: 15 });

let installed = null;
system({
  name: 'parity_populate',
  tick(g) {
    if (installed !== g) {
      installed = g; globalThis.__parityTHREE ||= g.THREE;
      const prev = g.onChunkLoaded;
      g.onChunkLoaded = (c) => { try { prev?.call(g, c); } catch (err) { console.error(err); } if (c?.cx === undefined) return; const n = restore(g, c.cx, c.cz); if (!n) pendingPop.push([c.cx, c.cz]); queueMarkers(c.cx, c.cz); };
    }
    // one chunk's animals a tick, a second only while the tick's shared budget allows (src/budget.js): two chunks of
    // spawns (models, spot context) in one tick were up to 115 ms (performance owner 2026-11-29)
    // round 4: the first chance roll is made here; the one chunk in ten that passes asks the sites worker for its columns'
    // structure kinds and is populated when they come back (no structureAt here); without a worker, as before
    if (pendingPop.length && g.player && !g.player.frozen) {
      const dl = g.budget?.deadline ? g.budget.deadline(1) : Infinity;
      for (let k = 0; k < 2 && pendingPop.length && (k === 0 || performance.now() < dl); k++) {
        const [cx, cz] = pendingPop.shift(), key = ck(g.world.dim, cx, cz);
        if (g.world.dim !== 0 || POP.has(key)) continue;
        if (Math.random() >= BAL.CHUNK_SPAWN.chance) { POP.add(key); continue; }   // the roll failed: nothing comes with this chunk
        const dim = g.world.dim;
        const have = chunkKinds(cx, cz);
        if (have) { readyPop.push([cx, cz, have]); continue; }
        if (!sites.kinds(g, cx, cz, (kinds) => { noteKinds(cx, cz, kinds); if (g.world.dim === dim) readyPop.push([cx, cz, kinds]); })) populate(g, cx, cz, Math.random, null, true);
      }
    }
    if (readyPop.length && g.player && !g.player.frozen) { const [cx, cz, kinds] = readyPop.shift(); populate(g, cx, cz, Math.random, kinds, true); }
  },
  save() { return { pop: [...POP], stash: [...STASH] }; },
  load(o) { POP.clear(); STASH.clear(); for (const k of o?.pop || []) POP.add(k); for (const [k, v] of o?.stash || []) STASH.set(k, v); pendingPop.length = 0; readyPop.length = 0; },
});
const pendingPop = [], readyPop = [];

// ---------------------------------------------------------------- structure markers (src/structgen plan.mark): once per marker
// { t: 'cart', cart: 'mine_cart' | 'chest_cart', table } on mine rails -> a cart vehicle (chest carts filled from the loot table)
// { t: 'spawn', mob, n, passive, boss, home } -> livestock in pens (persistent, kept with their chunk), castle guards, the evil
// keep's boss (a boss-tier elite with guards), sea citadel elders
export const MARKED = new Set();   // 'dim:x,y,z' of markers already spawned
export const MOB_ALIAS = { sheep: 'woolback', cow: 'lowhorn', pig: 'snoutling', chicken: 'cluckling', horse: 'dunrunner', guard: 'bellward', goat: 'craghorn', rabbit: 'burrowkit' };
export const BOSS = { health: 5, damage: 2, guards: 4, guard: 'reaver' };
// the column's cart / spawn markers come from the worker that meshed it (worker.js columnMarkers: the plan is built
// there): planning a castle here cost up to 1.8 s in one tick (soak 2026-11-29, tick:parity_markers). null = not yet known
export const COL_MARKS = new Map();   // 'dim:cx,cz' -> [[key, marker, x, y, z]]
export function noteColumnMarkers(dim, cx, cz, marks) { COL_MARKS.set(dim + ':' + cx + ',' + cz, marks); if (COL_MARKS.size > 30000) COL_MARKS.delete(COL_MARKS.keys().next().value); }
export async function structureSpawns(g, cx, cz) {
  const dim = g.world.dim, list = COL_MARKS.get(dim + ':' + cx + ',' + cz);
  if (list === undefined) return null;
  let n = 0;
  for (const [k, m, x, y, z] of list) {
    const key = dim + ':' + k; if (MARKED.has(key)) continue; MARKED.add(key);
    n += spawnMarker(g, x, y, z, m);
  }
  return n;
}
export function spawnMarker(g, x, y, z, m) {
  const E = g.entities;
  if (m.t === 'cart') {
    const V = SPAWNERS.vehicles; if (!V) return 0;
    const sub = m.cart === 'chest_cart' ? 'chest' : m.cart === 'funnel_cart' ? 'funnel' : null, v = V.spawnVehicle(g, 'cart', sub, x + 0.5, y + 0.0625, z + 0.5);
    V.snapToTrack(g, v, [1, 0]); v.speed = 0;
    if (sub === 'chest') {
      const dim = g.world.dim, fill = (loot) => { for (const it of loot || [{ id: B.torch, n: 8 }, { id: B.bread, n: 2 }, { id: B.coal ?? B.torch, n: 6 }].filter(o => o.id !== undefined)) { const i = v.items.indexOf(null); if (i >= 0) v.items[i] = { id: it.id, n: it.n }; } };
      const here = () => { try { return g.gen?.lootAt?.(x, y, z, dim) ?? null; } catch { return null; } };
      // the chest's place (a cold structure plan, up to seconds for a castle) is resolved in the sites worker; the luck is
      // laid on here when it comes back (a tick or two; performance round 4). Without a worker: here, as before
      const asked = !!g.gen?.lootAt && sites.loot(g, x, y, z, dim, true, (P) => { let loot = null; if (P) { try { loot = lootFinish(P); } catch { loot = null; } } else loot = here(); if (v.items.every(s => !s) && g.world.dim === dim) fill(loot); });
      if (!asked) fill(here());
    }
    return 1;
  }
  const type = MOBS[m.mob] ? m.mob : MOB_ALIAS[m.mob]; if (!type || !MOBS[type]) return 0;
  let made = 0;
  for (let i = 0; i < (m.n || 1); i++) {
    const e = E.spawn(type, x + 0.5 + (i ? (Math.random() - 0.5) * 3 : 0), y, z + 0.5 + (i ? (Math.random() - 0.5) * 3 : 0)); if (!e) continue; made++;
    if (m.passive) keep(g, e, ck(g.world.dim, Math.floor(x / 16), Math.floor(z / 16)));   // livestock stays with its pen's chunk
    if (m.home) { e.persist = true; e.ai.home = [x, y, z]; }
    if (m.boss) {   // the keep's master: a boss-tier elite (named, x5 health, x2 damage, loot) and its guards
      SPAWNERS.makeElite?.(e); e.health = Math.round((e.def.health || 20) * BOSS.health); e.dmgMul = (e.dmgMul || 1) * BOSS.damage / 1.5; e.boss = true; e.persist = true;
      for (let k = 0; k < BOSS.guards; k++) { const gd = E.spawn(MOBS[BOSS.guard] ? BOSS.guard : type, x + 0.5 + Math.cos(k * 1.57) * 3, y, z + 0.5 + Math.sin(k * 1.57) * 3); if (gd) { gd.persist = true; gd.ai.home = [x, y, z]; made++; } }
    }
  }
  return made;
}
export const SPAWNERS = {};   // filled at install (vehicles.js, bestiary.js) so this module stays import-light
system({
  name: 'parity_markers',
  tick(g) {
    if (!SPAWNERS.ready) { SPAWNERS.ready = true; import('./vehicles.js').then(m => { SPAWNERS.vehicles = m; }).catch(() => {}); import('./bestiary.js').then(m => { SPAWNERS.makeElite = m.makeElite; }).catch(() => {}); }
    if (g.onColumnMarkers !== noteColumnMarkers) g.onColumnMarkers = noteColumnMarkers;
    // markers not here yet (the column's mesh message is on its way): retried a few times, then dropped (the chunk loading
    // again queues it again)
    if (markQueue.length && g.player && !g.player.frozen && SPAWNERS.vehicles) for (let i = 0, dl = g.budget?.deadline ? g.budget.deadline(1) : Infinity; i < 4 && markQueue.length && (i === 0 || performance.now() < dl); i++) {   // the rest wait while the tick's budget is spent (src/budget.js)
       const q = markQueue.shift(); structureSpawns(g, q[0], q[1]).then((n) => { if (n === null && (q[2] = (q[2] || 0) + 1) < 20) markQueue.push(q); }); }
  },
  save() { return { marked: [...MARKED] }; },
  load(o) { MARKED.clear(); for (const k of o?.marked || []) MARKED.add(k); markQueue.length = 0; },
});
const markQueue = [];
export const queueMarkers = (cx, cz) => markQueue.push([cx, cz]);
