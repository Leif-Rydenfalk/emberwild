// Elixirs: the excess power of a place, gathered into glass flasks by the Athanor (src/content/athanor.js the
// block and items, src/magic/aura.js the slow collecting). The kind follows what the area is made of: a skull and
// soul-heavy shrine gives an Elixir of Death, a garden an Elixir of Life, gold and gems Splendour, books Lore ...
// An elixir is drunk for a short effect, set down as a flask that itself radiates its aspect, or worked into gear
// at the anvil (src/enchant.js anvilCombine) as a bounded whisper (src/magic/whisper.js). Pure data + helpers.
export const ELIXIR_ITEM0 = 2020, ELIXIR_SET0 = 881, ATHANOR_ID = 880;
//  kind       display                 drawn from (field aspects)      carries (relative)              drink [effect, level, ticks, chance]
export const ELIXIRS = [
  { kind: 'life', display: 'Elixir of Life', from: { life: 1, mend: 0.6 }, asp: { life: 1, mend: 0.5 }, fx: [['mend', 1, 200, 1]], color: '#6ad060' },
  { kind: 'death', display: 'Elixir of Death', from: { dark: 1, decay: 0.8 }, asp: { dark: 1, decay: 0.3 }, fx: [['might', 1, 400, 1], ['hunger', 1, 200, 0.5]], color: '#4a2a5a' },
  { kind: 'splendour', display: 'Elixir of Splendour', from: { luck: 1 }, asp: { luck: 1, light: 0.3 }, fx: [['luck', 1, 2400, 1]], color: '#f0c030' },
  { kind: 'lore', display: 'Elixir of Lore', from: { lore: 1, sight: 0.5 }, asp: { lore: 1, sight: 0.3 }, fx: [['night_sight', 1, 1200, 1]], color: '#a080e0' },
  { kind: 'embers', display: 'Elixir of Embers', from: { warmth: 1 }, asp: { warmth: 1, might: 0.2 }, fx: [['fire_ward', 1, 1200, 1]], color: '#e8702a' },
  { kind: 'dawn', display: 'Elixir of Dawn', from: { light: 1 }, asp: { light: 1, sight: 0.2 }, fx: [['glow', 1, 1200, 1]], color: '#fff0a0' },
  { kind: 'iron', display: 'Elixir of Iron', from: { ward: 1 }, asp: { ward: 1, binding: 0.3 }, fx: [['ward', 1, 400, 1]], color: '#c0c0d8' },
  { kind: 'rest', display: 'Elixir of Rest', from: { comfort: 1 }, asp: { comfort: 1, mend: 0.3 }, fx: [['absorption', 1, 1200, 1]], color: '#e8c8a0' },
];
export const ELIXIR_BY_KIND = Object.fromEntries(ELIXIRS.map((e, i) => [e.kind, Object.assign(e, { item: ELIXIR_ITEM0 + i, set: ELIXIR_SET0 + i })]));
// the Athanor's numbers: strength above BASE is the excess it may draw; RATE per 100 ticks per unit of excess
export const ATHANOR = { BASE: 0.35, RATE: 0.04, DRAIN: 0.08, MIN_KIND: 0.12, SLOTS: 4 };
// what the Athanor can draw on: half the place's wealth (power), half the strength of its aspects (mag)
export const athanorStrength = f => 0.5 * (f?.power || 0) + 0.5 * (f?.mag || 0);
// the kind a field yields (null when no aspect speaks clearly enough)
export function elixirKind(field) {
  const a = field?.asp || {}; let best = null, bs = 0;
  for (const e of ELIXIRS) { let s = 0; for (const k in e.from) s += (a[k] || 0) * e.from[k]; if (s > bs + 1e-9) { bs = s; best = e.kind; } }
  return bs >= ATHANOR.MIN_KIND ? best : null;
}
// what one elixir adds to a stack's whisper at the anvil (per carried aspect, before the caps)
export const REFINE = 0.6;   // x CAP_EACH: one elixir fills 60% of the main aspect's room
