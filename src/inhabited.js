// Chunk inhabited time (Java LevelChunk.inhabitedTime): every 16 x 16 column counts the ticks a player spent within
// 128 blocks of it (Java: chunks near enough for spawning). Saved with the world. Regional difficulty
// (enchant.js regionalDifficulty) reads it, clamped at 3,600,000 ticks (50 hours) as in Java, so mob gear, its
// enchantments, pick-up and other local-difficulty chances build up where players live.
// Cheap: one pass every STEP ticks over the 17 x 17 columns around each player; stored values stop at the clamp.
import { system, SERVICES } from './registry.js';
import { regionalDifficulty, specialMultiplier, MOON_BRIGHTNESS } from './enchant.js';

export const INHABIT = { STEP: 20, R: 8, CAP: 3600000 };   // R: chunk radius (8 x 16 = 128 blocks)
const T = new Map();   // 'dim:cx,cz' -> ticks
const key = (dim, cx, cz) => `${dim | 0}:${cx},${cz}`;
export const inhabitedAt = (dim, x, z) => T.get(key(dim, Math.floor(x) >> 4, Math.floor(z) >> 4)) || 0;
// add `ticks` to every column within R chunks (a circle, like Java's distance check) of block (x, z)
export function inhabit(dim, x, z, ticks = INHABIT.STEP) {
  const cx = Math.floor(x) >> 4, cz = Math.floor(z) >> 4, R = INHABIT.R;
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    if (dx * dx + dz * dz > R * R) continue;
    const k = key(dim, cx + dx, cz + dz), v = T.get(k) || 0;
    if (v < INHABIT.CAP) T.set(k, Math.min(INHABIT.CAP, v + ticks));
  }
}
export function resetInhabited() { T.clear(); }
// the classic local difficulty at (x, z) and its special multiplier (0..1)
export function localDifficultyAt(g, x, z) {
  const diff = g?.rules?.difficultyLevel ?? 2, mp = g?.weather?.moonPhase;
  const moon = MOON_BRIGHTNESS[((typeof mp === 'number' ? mp : 0) % 8 + 8) % 8];
  return regionalDifficulty(diff, g?.ticks | 0, inhabitedAt(g?.world?.dim | 0, x, z), moon);
}
export const specialAt = (g, x, z) => specialMultiplier(localDifficultyAt(g, x, z));
SERVICES.localDifficulty = localDifficultyAt; SERVICES.specialMultiplier = specialAt;

system({
  name: 'inhabited',
  tick(g) {
    if ((g.ticks | 0) % INHABIT.STEP) return;
    const dim = g.world?.dim | 0;
    for (const p of [g.player, ...(g.remotePlayers?.values?.() || [])]) if (p?.pos && !p.dead) inhabit(dim, p.pos.x, p.pos.z);
  },
  save() { return { v: 1, t: Object.fromEntries(T) }; },
  load(o) { T.clear(); for (const [k, v] of Object.entries(o?.t || {})) if (v > 0) T.set(k, Math.min(INHABIT.CAP, +v)); },
});
