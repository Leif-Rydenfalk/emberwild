// The shared ASPECT vocabulary. Leif: "the magic system and the effect system and the enchanting system are
// basically the same, they all work together." Every hidden property of a thing (food, flower, ore, a stack's
// own deviation) is a small vector of aspect strengths. One table says what each aspect becomes:
//   fx       status effect keys in src/effects.js it produces when consumed (first = main one)
//   ench     enchantment keys in src/enchant.js it corresponds to when bound to gear
//   polarity its pull in src/magic.js terms (+1 light ... -1 dark)
// Kitchen profiles, ingredient vectors and magic numbers are all written in these keys, so a later round can
// drive brewing and enchanting from the same numbers. Pure module (no document, no three.js); nothing here is
// ever shown to the player.
export const ASPECTS = {
  nourish: { fx: ['nourishment', 'saturation'], ench: ['endurance'], polarity: 0.2, color: '#d8a060' },
  warmth:  { fx: ['comfort', 'fire_ward'], ench: ['flamebrand', 'flame'], polarity: 0.15, color: '#e8802a' },
  chill:   { fx: ['slow'], ench: ['rimewalk'], polarity: -0.1, color: '#9ad0f0', bad: true },
  ward:    { fx: ['ward', 'absorption'], ench: ['warding'], polarity: 0.2, color: '#c0c0d8' },
  swift:   { fx: ['swift'], ench: ['tidestride', 'featherstep'], polarity: 0.2, color: '#7ae0ff' },
  haste:   { fx: ['haste'], ench: ['swiftdig'], polarity: 0.2, color: '#ffd84a' },
  might:   { fx: ['might'], ench: ['keen', 'power'], polarity: 0, color: '#ff5a3a' },
  frailty: { fx: ['weakness'], ench: [], polarity: -0.3, color: '#585a60', bad: true },
  mend:    { fx: ['mend', 'heal'], ench: ['rekindle'], polarity: 0.5, color: '#ff7ab0' },
  decay:   { fx: ['decay', 'harm'], ench: ['fading'], polarity: -0.6, color: '#3a3a2a', bad: true },
  poison:  { fx: ['poison', 'hunger'], ench: ['bramblehide'], polarity: -0.4, color: '#6a9a2a', bad: true },
  sight:   { fx: ['night_sight'], ench: ['deepluck'], polarity: 0.3, color: '#3a4aff' },
  breath:  { fx: ['water_breath'], ench: ['gills', 'tidehand'], polarity: 0.1, color: '#2e8ad0' },
  levity:  { fx: ['slow_fall', 'leap'], ench: ['featherstep'], polarity: 0.3, color: '#f0e8d8' },
  luck:    { fx: ['luck'], ench: ['bounty', 'spoils', 'deepluck'], polarity: 0.3, color: '#40c060' },
  light:   { fx: ['glow'], ench: ['gravebane'], polarity: 0.8, color: '#fff0a0' },
  dark:    { fx: ['invis', 'gloom'], ench: ['chitinbane', 'fading'], polarity: -0.8, color: '#2a1a3a' },
  binding: { fx: [], ench: ['clinging', 'endurance'], polarity: 0, color: '#a08a60' },
  cleanse: { fx: [], cure: true, ench: ['gentlehand'], polarity: 0.3, color: '#f0f0ff' },
  // place aspects (src/magic/emanation.js): what a home radiates. Rarely on food; mostly in the area field.
  lore:    { fx: [], ench: ['endurance', 'rekindle'], polarity: 0.35, color: '#c8a8ff' },   // books, lecterns, altars: knowledge
  life:    { fx: ['mend'], ench: ['rekindle'], polarity: 0.4, color: '#6ad060' },            // flowers, plants, pots: life attracts life
  comfort: { fx: [], ench: ['endurance', 'featherstep'], polarity: 0.25, color: '#e8c8a0' },  // wool, carpets, beds: rest
};
export const ASPECT_KEYS = Object.keys(ASPECTS);
// opposite pairs: when both are present they cancel each other (the smaller one is subtracted from both)
export const OPPOSED = [['warmth', 'chill'], ['light', 'dark'], ['mend', 'decay'], ['might', 'frailty'], ['swift', 'chill'], ['life', 'decay']];

export function emptyAspects() { return {}; }
export function addAspects(into, from, w = 1) { for (const k in from) into[k] = (into[k] || 0) + from[k] * w; return into; }
export function scaleAspects(a, f) { const o = {}; for (const k in a) o[k] = a[k] * f; return o; }
export function cancelOpposed(a) {
  for (const [x, y] of OPPOSED) { const ax = a[x] || 0, ay = a[y] || 0, m = Math.min(ax, ay); if (m > 0) { a[x] = ax - m; a[y] = ay - m; } }
  return a;
}
export function roundAspects(a, d = 3) { const o = {}; for (const k in a) { const v = +a[k].toFixed(d); if (Math.abs(v) > 0) o[k] = v; } return o; }

// hidden magic number (power, polarity) <-> aspects. magicOf gives { power, polarity }; it becomes light or dark.
export function magicToAspects(power, polarity) {
  const o = {}; if (!(power > 0)) return o;
  if (polarity > 0) o.light = power * polarity; else if (polarity < 0) o.dark = -power * polarity;
  return o;
}
// total magic of an aspect vector: power = sum of strengths, polarity = strength-weighted mean polarity
export function magicOfAspects(a) {
  let power = 0, pol = 0;
  for (const k in a) { const v = Math.abs(a[k]); if (!v || !ASPECTS[k]) continue; power += v; pol += v * ASPECTS[k].polarity; }
  return { power: +power.toFixed(4), polarity: +(power ? Math.max(-1, Math.min(1, pol / power)) : 0).toFixed(4) };
}

// Consumption: aspect strengths (per portion) -> tiny, chance-based effects. `scale` lets drinks/meals differ.
// strength 0.05 is the floor (below that nothing happens); 1.0 is a strong flask-like dose.
export function aspectsToEffects(a, { scale = 1, floor = 0.05, skip = ['nourish', 'binding', 'cleanse'] } = {}) {
  const out = [];
  for (const k of ASPECT_KEYS) {
    const v = (a[k] || 0) * scale; if (v < floor || skip.includes(k)) continue;
    const key = ASPECTS[k].fx[0]; if (!key) continue;
    out.push({ key, level: v > 1.6 ? 2 : 1, ticks: Math.round(80 + Math.min(2.5, v) * 480), chance: +Math.min(0.85, v * 0.9).toFixed(3) });
  }
  return out;
}
// what an aspect would put on gear (for the enchanting round): level from strength
export function aspectsToEnchants(a, floor = 0.4) {
  const out = [];
  for (const k of ASPECT_KEYS) { const v = a[k] || 0; if (v >= floor && ASPECTS[k].ench[0]) out.push({ key: ASPECTS[k].ench[0], level: Math.max(1, Math.min(5, Math.floor(v / floor))) }); }
  return out;
}
// the aspect behind a status effect or enchantment (reverse lookup)
export const ASPECT_OF_EFFECT = {}, ASPECT_OF_ENCHANT = {};
for (const k of ASPECT_KEYS) { for (const f of ASPECTS[k].fx) ASPECT_OF_EFFECT[f] ??= k; for (const e of ASPECTS[k].ench) ASPECT_OF_ENCHANT[e] ??= k; }
