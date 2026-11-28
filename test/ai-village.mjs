// Real-environment harness for AI tests: a generated living village (structgen settlement over fake terrain:
// houses, doors, fences, slabs, stairs, crops, roads) in a FakeWorld, the real Entities class (real physics,
// real brains), the real folk system. Shared by test/ai-village.test.mjs.
import './dom-stub.mjs';
import * as THREE from '../vendor/three.module.js';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { Entities, MOBS } from '../src/entities.js';
import { SYSTEMS } from '../src/registry.js';
import { Effects } from '../src/effects.js';
import '../src/mobs/hostile.js';
import '../src/mobs/folk.js';
import '../src/mobs/animals.js';
import '../src/mobs/raiders.js';
import '../src/villagers/index.js';
import '../src/systems/parity/index.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
export { B, BLOCKS, MOBS, THREE };

export const SEED = 1234;
// a living settlement planned and built over gentle terrain; returns { w, plan, site, T }
export function villageWorld(id = 4242, o = {}) {
  const T = fakeTerrain({ base: 120, amp: o.amp ?? 3, seed: id, hill: null, biome: o.biome || 'plains' });
  const site = { type: 'settlement', kind: 'settlement', x: 0, z: 0, id, living: true, r: 44 };
  site.y = T.ground(0, 0);
  const plan = PLANNERS.settlement(site, T, SEED);
  const sink = new VoxelSink(T);
  const b = plan.bb;
  plan.emit(sink, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  const w = new FakeWorld({ fill: (x, y, z) => sink.get(x, y, z) }); w.dim = 0;
  const top = w.top.bind(w); w.top = (x, z, from = 200) => top(x, z, from);
  return { w, plan, site, T, sink };
}
// a flat test field: floor at y0 (stone)
export function flatWorld(y0 = 100, b = B.stone) { const w = FakeWorld.flat(b, y0); w.dim = 0; const top = w.top.bind(w); w.top = (x, z, from = y0 + 40) => top(x, z, from); return w; }

// the game shell with the real Entities and the systems AI needs
export function liveGame(w, o = {}) {
  const h = {}; const events = { on: (e, f) => (h[e] ||= []).push(f), emit: (e, ...a) => (h[e] || []).forEach(f => f(...a)) };
  const player = { pos: new THREE.Vector3(...(o.at || [0.5, 130, 0.5])), vel: new THREE.Vector3(), mode: 'survival', dead: false, sneak: false, onGround: true, hp: 20, health: 20, maxHealth: 20, hits: 0, yaw: 0, eye: 1.62, h: 1.8, walkDist: 0,
    hurt(n) { this.hits++; this.health -= n; this.hp = this.health; return true; }, held: () => null, addXp() {}, consumeHeld() {}, spawn: o.bed ? { bed: o.bed } : null };
  player.fx = new Effects(player);
  const g = { scene: { add() {}, remove() {} }, world: w, player, events, ticks: 0, time: o.time ?? 6000, daylight: o.daylight ?? 1, seed: 3, rules: { difficulty: o.diff || 'normal' },
    audio: { play() {}, mob() {}, sfx() {} }, particles: { burst() {}, spark() {}, knock() {} }, ui: { tradeScreen() {}, chat() {}, toast() {} },
    gen: { column: () => ({ biome: 'plains' }), structureAt: () => null } };
  g.THREE = THREE;
  g.doorOpens = 0;
  g.toggleDoor = (x, y, z, power) => {   // as main.js toggleDoor
    const id = w.get(x, y, z), d = BLOCKS[id]?.door; if (!d) return;
    if (BLOCKS[id].powerOnly && !power) return;
    const fam = id - (d.axis * 4 + d.open * 2 + d.up), by = d.up ? y - 1 : y, base = fam + d.axis * 4 + (1 - d.open) * 2;
    w.setMany([[x, by, z, base], [x, by + 1, z, base + 1]]); if (!d.open) g.doorOpens++;
  };
  if (o.settlement) g.gen.structureAt = (d, x, z) => (d === 0 && Math.hypot(x - o.settlement.x, z - o.settlement.z) < 60 ? o.settlement : null);
  g.entities = new Entities(g); g.entities.spawning = () => {}; g.entities.dropItem = () => {};
  w.blockListeners.push((x, y, z, old, b) => { for (const s of SYSTEMS) try { s.onNeighbor?.(g, x, y, z, old, b); } catch (e) { /* systems that need the full game */ } });
  const names = new Set(['parity_brains', 'parity_ai_more', 'folk', 'home_energy', ...(o.systems || [])]);
  const sys = SYSTEMS.filter(s => names.has(s.name));
  for (const s of SYSTEMS) if (s.name === 'folk' || s.name === 'villagers') try { s.load?.(undefined); } catch (e) { /* a fresh world */ }   // no settlements carried over from another test
  g.step = (n = 1, each) => { for (let i = 0; i < n; i++) { g.ticks++; g.time = (g.time + 1) % 24000; for (const s of sys) s.tick(g); g.entities.tick(); each?.(i); } };
  return g;
}
// the ground (first standable y: solid below, two free above) at x, z searching down from `from`
export function groundY(w, x, z, from = 160) {
  for (let y = from; y > 0; y--) {
    const b = w.get(x, y - 1, z), d = BLOCKS[b];
    if (b > 0 && d && d.solid !== false && !d.liquid && w.get(x, y, z) === 0 && w.get(x, y + 1, z) === 0) return y;
  }
  return null;
}
export const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// cells of the plan with a given block (the built world): [[x, y, z]]
export function findBlocks(sink, pred) {
  const out = [];
  for (const [k, v] of sink.m) if (v > 0 && pred(BLOCKS[v], v)) { const y = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096; out.push([x, y, z]); }
  return out;
}
