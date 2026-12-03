// Nights that change their mind (Leif's approved idea 10): now and then a night is not like the others. It has its own
// sky and moon and its own pressure from the dark, and it is never a surprise: at dusk the birds, the dogs and the
// folk say so, with the way out (a bed sleeps through it, as through any night).
//   red     a red moon: monsters come thicker (HOOKS.spawnMul). Light and walls, or sleep.
//   green   green fire in the whole sky, motes drifting round you: monsters are few
//   silver  a huge still silver moon: almost nothing hunts
// Which night it is follows from the world's seed and the day, so it is the same after a reload and for every player.
// Costs one look a second and nothing else.
import { HOOKS, system } from '../registry.js';
import { W } from '../weather.js';
import { hash3 } from '../noise.js';

export const NIGHTS = {
  red: { share: 0.45, spawns: 1.7, mood: { tint: [1.5, 0.32, 0.24], aurora: 0, bright: 1.1 }, mote: 0x902018, warn: 'The dogs will not settle and the birds fly low: a red moon tonight. The dark will be crowded. Light your home, or sleep it through.' },
  green: { share: 0.3, spawns: 0.5, mood: { tint: [0.7, 1.25, 0.85], aurora: 1, bright: 1 }, mote: 0x70ffb0, warn: 'The birds sing late and the folk look up: green fire in the sky tonight.' },
  silver: { share: 0.25, spawns: 0.25, mood: { tint: [1.15, 1.2, 1.3], aurora: 0, bright: 1.6 }, mote: 0xdfe8ff, warn: 'The air has gone still and the dogs lie quiet: a silver night is coming.' },
};
export const RARE = { chance: 1 / 9, first: 3, warnFrom: 11200, from: 12800, to: 23200 };

// the kind of night that follows day `day` in the world of `seed`, or null for an ordinary one
export function nightOf(seed, day) {
  if (day < RARE.first || hash3(day | 0, 771, 13, seed | 0) >= RARE.chance) return null;
  let r = hash3(day | 0, 772, 29, seed | 0);
  for (const [name, n] of Object.entries(NIGHTS)) { if ((r -= n.share) < 0) return name; }
  return 'silver';
}
export const state = { warned: -1, on: null };
const seedOf = (g) => (g.gen?.seed ?? g.seed ?? 0) | 0;
const bed = (g) => g.rules?.rareNights !== false && (g.world?.dim | 0) === 0;

export function tickNight(g) {
  const t = g.time | 0, kind = bed(g) ? nightOf(seedOf(g), W.day) : null;
  if (kind && t >= RARE.warnFrom && t < RARE.from && state.warned !== W.day) {
    state.warned = W.day;
    g.ui?.toast?.(NIGHTS[kind].warn);
    g.audio?.mob?.('wolf', 'idle', 12); g.audio?.mob?.('cluckling', 'idle', 8);
    g.events?.emit?.('night', 'warn', kind);
  }
  const on = kind && t >= RARE.from && t < RARE.to ? kind : null;
  if (on !== state.on) { state.on = on; g.events?.emit?.('night', on ? 'begin' : 'end', on); }
  if (g.sky) g.sky.mood = on ? NIGHTS[on].mood : null;
  const p = g.player?.pos;
  if (on && p) for (let k = 0; k < 3; k++) g.particles?.glints?.(p.x + (Math.random() - 0.5) * 24, p.y + 1 + Math.random() * 5, p.z + (Math.random() - 0.5) * 24, NIGHTS[on].mote, 1, 0.2);
}
export const nightSpawnMul = () => (state.on ? NIGHTS[state.on].spawns : 1);
HOOKS.spawnMul.push(nightSpawnMul);
export const rareNights = system({
  name: 'rare_nights',
  tick(g) { if (g.ticks % 20 === 0) tickNight(g); },
  load() { state.warned = -1; state.on = null; },
});
