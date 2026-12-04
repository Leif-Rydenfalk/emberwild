// What the player is under, for the HUD and the inventory (Leif: "poison effects and other effects need to show up in
// the UI"): one row per active effect from p.fx.on (src/effects.js EFFECTS: glyph, colour, bad). Pure: tests read it.
//   row: { key, name, glyph, color, bad, level, roman, t, time, blink, frac, what }
import { EFFECTS } from './effects.js';

export const EFFECT_NAMES = {
  swift: 'Swiftness', slow: 'Slowness', haste: 'Haste', weary: 'Weariness', might: 'Might', ward: 'Ward', leap: 'Leaping', mend: 'Mending',
  decay: 'Withering', glow: 'Glow', night_sight: 'Night Sight', water_breath: 'Water Breathing', fire_ward: 'Fire Ward', invis: 'Unseen',
  poison: 'Poison', weakness: 'Weakness', slow_fall: 'Slow Fall', levitation: 'Levitation', hunger: 'Hunger', blindness: 'Blindness',
  gloom: 'Gloom', absorption: 'Absorption', luck: 'Luck', grateful: 'Grateful', hero: 'Hero', omen: 'Ill Omen', comfort: 'Comfort', nourishment: 'Nourishment',
  dread: 'Dread', grace: 'Grace',
};
// what each one does, in a few words (the inventory panel and the hover)
export const EFFECT_WHAT = {
  swift: 'walk faster', slow: 'walk slower', haste: 'dig and swing faster', weary: 'dig and swing slower', might: 'hit harder', ward: 'take less damage',
  leap: 'jump higher', mend: 'heal over time', decay: 'withering: health drains, can kill', glow: 'seen through walls', night_sight: 'see in the dark',
  water_breath: 'breathe underwater', fire_ward: 'fire and lava do not burn', invis: 'hard to see', poison: 'health drains (never below half a heart)',
  weakness: 'hit weaker', slow_fall: 'fall gently', levitation: 'float upwards', hunger: 'hunger drains faster', blindness: 'sight closes in',
  gloom: 'darkness pulses around you', absorption: 'golden hearts taken first', luck: 'better finds',
  grateful: 'villagers honour your rescue: deeper trade discounts and richer returns',
  hero: 'saviour of the village: steep discounts and folk gifts',
  omen: 'raiders will come',
  dread: 'the dark presses in: the light fails, wounds close slowly', grace: 'a holy place: the dark cannot follow',
};
export const BLINK_TICKS = 200;   // the last 10 s
// never shown as a tile (Leif 2026-11-28: "no visible fear meter: keep it internal; the ambience is what lets the player
// know"); the effects themselves still run (src/magic/dread.js darkens the edge of the screen, the audio leans in)
export const HIDDEN_EFFECTS = new Set(['dread', 'grace']);
const roman = (n) => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n] || String(n);
export function timeText(t) {
  if (!(t > 0) || t >= 1e6) return '∞';
  const s = Math.ceil(t / 20); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
}
// maxSeen: key -> the longest time seen for it (the bar fills from that); good ones first, then bad, longest first
export function effectRows(fx, maxSeen = {}) {
  const rows = [];
  for (const [key, e] of Object.entries(fx?.on || {})) {
    if (HIDDEN_EFFECTS.has(key)) continue;
    const def = EFFECTS[key] || {}, t = e.t | 0;
    maxSeen[key] = Math.max(maxSeen[key] || 0, t);
    rows.push({ key, name: EFFECT_NAMES[key] || key.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()), glyph: def.glyph || '•', color: def.color || '#fff', bad: !!def.bad,
      level: e.level | 0, roman: (e.level | 0) > 1 ? roman(e.level | 0) : '', t, time: timeText(t), blink: t > 0 && t < BLINK_TICKS, frac: Math.max(0, Math.min(1, t / (maxSeen[key] || t || 1))), what: EFFECT_WHAT[key] || '' });
  }
  return rows.sort((a, b) => (a.bad - b.bad) || b.t - a.t);
}
// how the health and hunger rows are tinted by what the player is under (classic: green poisoned, black withered)
export function barTints(fx) {
  const on = fx?.on || {};
  return { hearts: on.decay ? 'wither' : on.poison ? 'poison' : on.absorption ? 'gold' : '', food: on.hunger ? 'hunger' : '' };
}
