// Life that comes with the land: classic chunk-generation animals (a 10% chance per new chunk, rolled again after
// each pack: herds by biome from the spawn tables), kept with their chunk when you walk away (classic animals do
// not despawn) and back when it loads again; bats in the dark under ground (ambient, classic packs of 8).
import { BLOCKS, BY_NAME as B } from '../../blocks.js';
import { system, AI } from '../../registry.js';
import { MOBS } from '../../entities.js';
import { SPAWNS, pickSpawn, spotContext, addSpawn } from '../../spawns.js';
import * as BAL from '../../balance.js';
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
export function populate(g, cx, cz, rand = Math.random) {
  const w = g.world, dim = w.dim, key = ck(dim, cx, cz);
  if (dim !== 0 || POP.has(key)) return 0;
  POP.add(key);
  const table = SPAWNS.overworld?.creature; if (!table) return 0;
  let made = 0;
  for (let k = 0; k < BAL.CHUNK_SPAWN.tries && rand() < BAL.CHUNK_SPAWN.chance; k++) {
    const x0 = cx * 16 + Math.floor(rand() * 16), z0 = cz * 16 + Math.floor(rand() * 16), spot = surface(g, x0, z0); if (!spot) continue;
    const ctx = spotContext(g, x0, z0, spot); ctx.cat = 'creature'; ctx.dark = false; ctx.night = false;
    const pick = pickSpawn(table, ctx, rand); if (!pick) continue;
    for (let n = 0; n < Math.max(pick.n, pick.entry?.n?.[1] ?? 1); n++) {
      const x = cx * 16 + Math.floor(rand() * 16), z = cz * 16 + Math.floor(rand() * 16), sp = surface(g, x, z); if (!sp) continue;
      if (pick.entry?.ground && !pick.entry.ground.includes(sp.ground)) continue;
      const e = g.entities.spawn(pick.type, x + 0.5, sp.y + 1, z + 0.5); if (!e) continue;
      e.def.onSpawn?.(g.entities, e, ctx); keep(g, e, key); made++;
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
    if (pendingPop.length && g.player && !g.player.frozen) for (let k = 0; k < 2 && pendingPop.length; k++) { const [cx, cz] = pendingPop.shift(); populate(g, cx, cz); }
  },
  save() { return { pop: [...POP], stash: [...STASH] }; },
  load(o) { POP.clear(); STASH.clear(); for (const k of o?.pop || []) POP.add(k); for (const [k, v] of o?.stash || []) STASH.set(k, v); pendingPop.length = 0; },
});
const pendingPop = [];

// ---------------------------------------------------------------- structure markers (src/structgen plan.mark): once per marker
// { t: 'cart', cart: 'mine_cart' | 'chest_cart', table } on mine rails -> a cart vehicle (chest carts filled from the loot table)
// { t: 'spawn', mob, n, passive, boss, home } -> livestock in pens (persistent, kept with their chunk), castle guards, the evil
// keep's boss (a boss-tier elite with guards), sea citadel elders
export const MARKED = new Set();   // 'dim:x,y,z' of markers already spawned
export const MOB_ALIAS = { sheep: 'woolback', cow: 'lowhorn', pig: 'snoutling', chicken: 'cluckling', horse: 'dunrunner', guard: 'bellward', goat: 'craghorn', rabbit: 'burrowkit' };
export const BOSS = { health: 5, damage: 2, guards: 4, guard: 'reaver' };
export async function structureSpawns(g, cx, cz) {
  const st = g.gen?.st, dim = g.world.dim; if (!st?.near || !st.planOf) return 0;
  const x0 = cx * 16, z0 = cz * 16; let n = 0;
  let sites = []; try { sites = st.near(dim, x0, z0, x0 + 15, z0 + 15) || []; } catch { return 0; }
  for (const s of sites) {
    let plan; try { plan = st.planOf(s); } catch { continue; }
    for (const [k, m, x, y, z] of markersIn(plan, cx, cz)) {
      const key = dim + ':' + k; if (MARKED.has(key)) continue; MARKED.add(key);
      n += spawnMarker(g, x, y, z, m);
    }
  }
  return n;
}
// a plan's cart / spawn markers by chunk, built once per plan (frame-rate builder 2026-11-29: every chunk of a big site
// walked all of its markers and split every key, ~1 s of tick:parity_markers per 10 s sample on Leif's M1)
const MIDX = new WeakMap(), NONE = [];
function markersIn(plan, cx, cz) {
  if (!plan?.markers) return NONE;
  let idx = MIDX.get(plan);
  if (!idx) {
    idx = new Map();
    for (const [k, m] of plan.markers) {
      if (m.t !== 'cart' && m.t !== 'spawn') continue;
      const [x, y, z] = k.split(',').map(Number), ck2 = Math.floor(x / 16) + ',' + Math.floor(z / 16);
      let a = idx.get(ck2); if (!a) idx.set(ck2, a = []); a.push([k, m, x, y, z]);
    }
    MIDX.set(plan, idx);
  }
  return idx.get(cx + ',' + cz) || NONE;
}
export function spawnMarker(g, x, y, z, m) {
  const E = g.entities;
  if (m.t === 'cart') {
    const V = SPAWNERS.vehicles; if (!V) return 0;
    const sub = m.cart === 'chest_cart' ? 'chest' : m.cart === 'funnel_cart' ? 'funnel' : null, v = V.spawnVehicle(g, 'cart', sub, x + 0.5, y + 0.0625, z + 0.5);
    V.snapToTrack(g, v, [1, 0]); v.speed = 0;
    if (sub === 'chest') { let loot = null; try { loot = g.gen?.lootAt?.(x, y, z, g.world.dim); } catch { loot = null; } for (const it of loot || [{ id: B.torch, n: 8 }, { id: B.bread, n: 2 }, { id: B.coal ?? B.torch, n: 6 }].filter(o => o.id !== undefined)) { const i = v.items.indexOf(null); if (i >= 0) v.items[i] = { id: it.id, n: it.n }; } }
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
    if (markQueue.length && g.player && !g.player.frozen && SPAWNERS.vehicles) { const [cx, cz] = markQueue.shift(); structureSpawns(g, cx, cz); }
  },
  save() { return { marked: [...MARKED] }; },
  load(o) { MARKED.clear(); for (const k of o?.marked || []) MARKED.add(k); markQueue.length = 0; },
});
const markQueue = [];
export const queueMarkers = (cx, cz) => markQueue.push([cx, cz]);
