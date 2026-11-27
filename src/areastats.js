// The Area panel (Leif: "in the current area I want to see the stats ... as a number, so that I know what the stats
// will be when I roll and craft something"): numbers, in English, for the player's spot. Item tooltips keep their
// mystical words; this panel is where the numbers live. Pure apart from reading the game (tests drive it).
import { auraOf, processAt } from './magic/aura.js';
import { carryScore, placeScore, chanceAt, strengthOf, hauntedCarry, HAUNT } from './systems/parity/haunt.js';
import { lootLuck, comfortAt, STATE as SOULS_STATE, soulLuck } from './systems/parity/souls.js';
import { HOOKS } from './registry.js';

const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v || 0)) * 100)}%`;
const num = (v, d = 2) => (+(v || 0)).toFixed(d);
// -> [{ label, value, hint? }] grouped as rows; every value a number
export function areaStats(game) {
  const p = game?.player; if (!p?.pos) return [];
  const { x, y, z } = p.pos, w = game.world;
  let field = null, proc = { s: 0 };
  try { field = auraOf(game)?.at(x, y + 1, z); } catch { field = null; }
  try { proc = processAt(game, x, y, z, p, []) || proc; } catch { /* no aura system here */ }
  const f = field || {}, asp = f.asp || {};
  let comfort = { cozy: false, warm: false }; try { if (w?.get) comfort = comfortAt(w, x, y, z); } catch { /* */ }
  const light = w?.blockLightAt ? w.blockLightAt(Math.floor(x), Math.floor(y) + 1, Math.floor(z)) : null;
  const carried = [...(p.inv || []), ...(p.armor || []), ...(p.offhand || [])];
  const carry = carryScore(carried), place = placeScore(f, proc.s || 0);
  let H = strengthOf(carry, place); for (const fn of HOOKS.soulCraft || []) H = fn(H);
  const cursed = hauntedCarry(carried) || (f.dark || 0) > 0.5;
  const bonus = chanceAt(H), curse = cursed ? bonus * HAUNT.curse * (0.5 + H) : 0;
  const luck = lootLuck(game, { y, underground: w?.skyExposed ? !w.skyExposed(x, y + 1.7, z) : false, field: f });
  const rows = [
    { label: 'Comfort', value: (comfort.cozy ? 1 : 0) + (comfort.warm ? 1 : 0) + Math.round((f.harmony || 0) * 10) / 10, hint: [comfort.cozy && 'cozy', comfort.warm && 'warm'].filter(Boolean).join(', ') || 'not cozy, not warm' },
    { label: 'Warmth', value: num(asp.warmth) },
    { label: 'Light', value: light ?? num(f.lit) },
    { label: 'Magic level', value: num(f.mag) },
    { label: 'Power', value: num(f.power) },
    { label: 'Polarity', value: num(f.polarity), hint: (f.polarity || 0) > 0.02 ? 'light' : (f.polarity || 0) < -0.02 ? 'dark' : 'balanced' },
    { label: 'Haunted', value: pct(Math.max(place, f.dark || 0)), hint: `you carry ${pct(carry)}` },
    { label: 'Souls', value: SOULS_STATE.souls | 0, hint: `luck ${pct(soulLuck(SOULS_STATE.souls))}` },
    { label: 'Loot luck', value: pct(luck) },
    { label: 'Craft: bonus chance', value: pct(bonus) },
    { label: 'Craft: curse risk', value: pct(curse) },
    { label: 'Craft: make strength', value: num(proc.s), hint: 'process score of the next thing made here (0-1)' },
  ];
  for (const [k, v] of Object.entries(asp).filter(([, v]) => v > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 6)) rows.push({ label: 'Aspect: ' + k, value: num(v, 3) });
  return rows;
}
