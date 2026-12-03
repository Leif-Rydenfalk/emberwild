// Thin ice (Leif v0.53.64: "cracks and sounds when you walk on it. if you jump on new ice it breaks and you fall in").
// New ice (frozen by the weather this world) and a few thin patches on frozen water creak under you. The first creak is a
// warning; a jump landing on thin ice after it breaks a 3 x 3 hole into the water (open water to swim and climb out of).
// Sneaking never breaks it. Thick ice only groans now and then. Ice on solid ground is never thin.
import { BY_NAME as B } from '../blocks.js';
import { system } from '../registry.js';
import { RIDE } from './parity/vehicles.js';
import { hash3 } from '../noise.js';
import { fresh, noteNewIce } from './newice.js';
export { noteNewIce };

export const ICE = { patch: 0.12, jump: 0.7, heed: 8, forget: 600, groan: 1 / 240 };
export const ICE_MSG = 'The ice creaks under you. It is thin: do not jump.';
export function isThin(world, x, y, z, seed = 0) {
  if (world.get(x, y, z) !== B.ice || world.get(x, y - 1, z) !== B.water) return false;
  return fresh.has(x + ',' + y + ',' + z) || hash3(x >> 2, 0, z >> 2, (seed | 0) + 9091) < ICE.patch;
}

export function iceStep(game, st, rnd = Math.random) {
  const p = game.player, w = game.world;
  if (!p || p.dead || p.flying || RIDE.on || p.mode === 'creative' || p.mode === 'spectator') { st.air = false; return null; }
  const x = Math.floor(p.pos.x), y = Math.floor(p.pos.y - 0.1), z = Math.floor(p.pos.z), tick = game.ticks | 0;
  if (!p.onGround) { st.peak = st.air ? Math.max(st.peak, p.pos.y) : p.pos.y; st.air = true; return null; }
  const landed = st.air && st.peak - p.pos.y >= ICE.jump; st.air = false;
  const cell = x + ',' + z, moved = cell !== st.cell; st.cell = cell;
  if (w.get(x, y, z) !== B.ice) return null;
  const seed = typeof game.seed === 'number' ? game.seed : 0;
  const creak = () => { game.audio?.dig?.('glass'); game.particles?.burst?.(p.pos.x, p.pos.y + 0.05, p.pos.z, 0xdcefff, 6, 0.5); };
  if (!isThin(w, x, y, z, seed)) { if (moved && rnd() < ICE.groan * 10) game.audio?.dig?.('glass'); return null; }
  const warned = st.warned !== undefined && tick - st.warned < ICE.forget;
  if (!warned) { st.warned = tick; creak(); game.ui?.toast?.(ICE_MSG, 'lore'); return 'warn'; }
  if (landed && !p.sneak && tick - st.warned >= ICE.heed) {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (w.get(x + dx, y, z + dz) === B.ice && w.get(x + dx, y - 1, z + dz) === B.water) { w.set(x + dx, y, z + dz, B.water); fresh.delete((x + dx) + ',' + y + ',' + (z + dz)); }
    game.audio?.brk?.('glass'); game.particles?.burst?.(p.pos.x, p.pos.y, p.pos.z, 0xdcefff, 18, 1.2); p.onGround = false;
    return 'break';
  }
  if (moved) { creak(); return 'creak'; }
  return null;
}

const state = new WeakMap();
system({
  name: 'thinice',
  tick(g) { let st = state.get(g); if (!st) state.set(g, st = {}); iceStep(g, st); },
  save() { return fresh.size ? { fresh: [...fresh] } : undefined; },
  load(o) { fresh.clear(); for (const k of o?.fresh || []) fresh.add(k); },
});
