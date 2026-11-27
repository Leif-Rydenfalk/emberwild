// A small headless world for the empires tests: a flat grass world (FakeWorld), a structures stub holding one
// seat and one outpost planned on a synthetic terrain, a minimal entity list and players. No three.js scene.
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { FakeWorld } from './fakeworld.mjs';
import { planFor } from '../src/structgen/index.js';
import { MOBS } from '../src/entities.js';

export const GROUND = 100;
export function vec(x, y, z) { return { x, y, z, distanceTo(o) { return Math.hypot(o.x - this.x, o.y - this.y, o.z - this.z); }, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; }, clone() { return vec(this.x, this.y, this.z); } }; }
export function fakeEntities() {
  let next = 1;
  return {
    list: [], dropped: [],
    spawn(type, x, y, z) { const def = MOBS[type]; if (!def) return null; const e = { id: next++, type, def, pos: vec(x, y, z), health: def.health, dead: 0, ai: { t: 0, cd: 0 }, fx: { add() {} } }; this.list.push(e); return e; },
    dropItem(id, n, x, y, z) { this.dropped.push([id, n, x, y, z]); },
  };
}
export function fakePlayer(x, z, o = {}) {
  const fx = { on: {}, add(n, l, t) { this.on[n] = { l, t }; }, level(n) { return this.on[n]?.l || 0; } };
  return { pos: vec(x, GROUND + 1, z), spawn: o.bed ? { bed: o.bed } : {}, inv: o.inv || [], armor: o.armor || [], level: o.level || 0, fx, mode: 'survival', held() { return this.inv[0]; }, consumeHeld() { const s = this.inv[0]; if (s && --s.n <= 0) this.inv[0] = null; } };
}
// sites: [{ kind, x, z, id }] planned on the flat land
export function fakeGame({ sites = [], players = [], diff = 'normal', rules = {} } = {}) {
  const world = FakeWorld.flat(B.grass, GROUND);
  world.loadedAt = () => true;
  world.top = function (x, z, from = GROUND + 40) { for (let y = Math.floor(from); y > 0; y--) if (this.get(x, y, z) > 0) return y; return -Infinity; };
  const T = { ground: () => GROUND, water: () => -1, biome: () => 'dark_forest' };
  const planned = sites.map(s => Object.assign({ type: s.kind, y: GROUND, r: 60 }, s));
  const st = {
    T, seed: 1234,
    _cell(type, gx, gz) { const C = type === 'empire_seat' ? 9000 : 3600; return planned.find(s => s.kind === type && Math.floor(s.x / C) === gx && Math.floor(s.z / C) === gz) || null; },
    planOf(s) { return planFor(s, T, 1234); },
    find(dim, x, z) { let best = null, bd = 1e9; for (const s of planned) { const d = Math.hypot(s.x - x, s.z - z); if (d < Math.max(s.r + 10, 40) && d < bd) { bd = d; best = s; } } return best; },
  };
  const E = fakeEntities(), handlers = {};
  const g = {
    world, entities: E, ticks: 0, seed: 1234, rules: Object.assign({ difficulty: diff }, rules), worldSpawn: [0, GROUND + 1, 0], flags: {},
    gen: { st, lodSample: () => ({ h: GROUND }) }, player: players[0] || null,
    events: { on(n, f) { (handlers[n] ||= []).push(f); }, emit(n, ...a) { (this.log ||= []).push([n, ...a]); for (const f of handlers[n] || []) f(...a); } },
    target() { return { hit: this._hit || null }; },
  };
  if (players.length > 1) g.sessions = new Set(players.map((p, i) => ({ id: i, player: p, dim: 0 })));
  return { g, world, E, planned };
}
