// Material sound families: every block maps to one family by name (then by its `sound` field), and every
// family is a small recipe the engine turns into step / dig / break / place / land sounds.
// Pure data plus one synth function; nothing here touches Web Audio until a sound plays.
//
// Recipe fields (all optional except n):
//   n      [filter, freq, Q]   the main noise burst ('bandpass' | 'lowpass' | 'highpass')
//   buf    'white' | 'pink' | 'brown'   the noise colour
//   dur    seconds of the burst; grains: micro-bursts inside it (crunch), gap: seconds between grains
//   body   [freq, wave, decay]  a pitched knock (wood, bone, planks)
//   ring   [freq, ratios[], decay]  a bright ring (metal, glass, crystal, ice)
//   thump  low sine freq for weight (place, break, land)
//   slide  [from, to] a pitch slide (mud, fungal, liquids)
//   sweep  filter end frequency (the burst closes or opens over its length)
//   v      loudness of the family; soft families (wool, moss) are quieter
export const FAMILIES = {
  stone:      { n: ['bandpass', 1150, 1.3], dur: 0.075, grains: 1, thump: 120, v: 1 },
  duskstone:  { n: ['bandpass', 700, 1.8], buf: 'pink', dur: 0.085, grains: 1, thump: 85, v: 1.05 },
  cinder:     { n: ['bandpass', 1350, 0.9], dur: 0.08, grains: 3, gap: 0.018, thump: 100, v: 0.95 },
  brick:      { n: ['bandpass', 1500, 2.2], dur: 0.065, grains: 1, body: [520, 'triangle', 0.04], thump: 140, v: 0.95 },
  wood:       { n: ['bandpass', 520, 2.6], buf: 'pink', dur: 0.09, body: [170, 'triangle', 0.09], thump: 95, v: 1 },
  planks:     { n: ['bandpass', 760, 3.2], buf: 'pink', dur: 0.08, body: [235, 'triangle', 0.08], body2: 365, thump: 110, v: 0.95 },
  bamboo:     { n: ['bandpass', 1300, 4], dur: 0.05, body: [420, 'triangle', 0.06], v: 0.8 },
  leaves:     { n: ['highpass', 2200, 0.6], dur: 0.16, grains: 5, gap: 0.03, v: 0.55 },
  grass:      { n: ['bandpass', 2300, 0.7], buf: 'pink', dur: 0.11, grains: 2, gap: 0.035, v: 0.75 },
  plant:      { n: ['highpass', 2800, 0.7], dur: 0.08, grains: 3, gap: 0.02, v: 0.45 },
  dirt:       { n: ['lowpass', 950, 0.8], buf: 'pink', dur: 0.1, grains: 2, gap: 0.03, thump: 90, v: 0.9 },
  gravel:     { n: ['bandpass', 1450, 0.8], dur: 0.15, grains: 6, gap: 0.022, thump: 100, v: 0.9 },
  sand:       { n: ['highpass', 1900, 0.6], buf: 'pink', dur: 0.13, grains: 3, gap: 0.03, v: 0.6 },
  snow:       { n: ['bandpass', 1300, 1.1], buf: 'pink', dur: 0.16, grains: 5, gap: 0.026, sweep: 700, v: 0.65 },
  ice:        { n: ['bandpass', 2900, 5], dur: 0.05, ring: [1850, [1, 1.47, 2.31], 0.12], thump: 160, v: 0.8 },
  glass:      { n: ['highpass', 3200, 1.5], dur: 0.05, ring: [2350, [1, 1.58, 2.21], 0.18], v: 0.75 },
  wool:       { n: ['lowpass', 520, 0.5], buf: 'pink', dur: 0.12, v: 0.55 },
  metal:      { n: ['bandpass', 1900, 3], dur: 0.04, ring: [510, [1, 2.71, 4.32, 6.1], 0.35], thump: 130, v: 0.85 },
  crystal:    { n: ['highpass', 4200, 1], dur: 0.035, ring: [1568, [1, 1.5, 2.01, 3.02], 0.55], chime: true, v: 0.65 },
  bone:       { n: ['bandpass', 1900, 5], dur: 0.04, body: [880, 'triangle', 0.035], grains: 2, gap: 0.03, v: 0.85 },
  mud:        { n: ['lowpass', 650, 1.4], buf: 'pink', dur: 0.14, slide: [190, 75], sweep: 260, thump: 70, v: 0.9 },
  moss:       { n: ['lowpass', 1350, 0.6], buf: 'pink', dur: 0.12, grains: 2, gap: 0.04, v: 0.5 },
  fungal:     { n: ['lowpass', 900, 1.2], buf: 'pink', dur: 0.12, slide: [320, 190], sweep: 420, v: 0.65 },
  soulsilt:   { n: ['bandpass', 1500, 0.6], buf: 'pink', dur: 0.15, grains: 3, gap: 0.035, slide: [330, 250], whisper: true, v: 0.6 },
  cloudstone: { n: ['bandpass', 850, 0.5], buf: 'pink', dur: 0.16, sweep: 450, v: 0.6 },
  water:      { n: ['lowpass', 1800, 0.7], buf: 'pink', dur: 0.22, sweep: 420, slide: [420, 900], bubbles: 2, v: 0.8 },
  lava:       { n: ['lowpass', 420, 1], buf: 'brown', dur: 0.25, slide: [120, 55], sizzle: true, v: 0.9 },
  fire:       { n: ['highpass', 2600, 0.8], dur: 0.16, grains: 5, gap: 0.03, v: 0.55 },
};

// name rules, checked in order (first match wins); the fallback is the block's `sound` field
const RULES = [
  [/^(water|bubble_)/, 'water'], [/^lava/, 'lava'],
  [/^(fire_\d|fire$|pale_flame)/, 'fire'], [/_planks$/, 'planks'],
  [/^(dusk|deep)_.*_ore$/, 'duskstone'], [/^ember_quartz_ore$/, 'cinder'], [/_ore$/, 'stone'],
  [/^cactus$/, 'plant'],
  [/stained_glass|^glass|glass_pane|glow_lamp|beacon/, 'glass'],
  [/(^|_)ice$|rime_ice|packed_ice/, 'ice'],
  [/crystal|sunshard|quartz_block|azurite_block|lumen_block/, 'crystal'],
  [/copper_block|tarnished_copper|weathered_copper|verdigris_copper|iron_block|gold_block|embersteel_block|anvil|^(old|ember|tide)_lantern|mine_track|spawner_cage|weighted_pressure|_bell$|brewing_stand|vault_seal/, 'metal'],
  [/bone|ash_skull/, 'bone'],
  [/^cloudstone/, 'cloudstone'],
  [/^ashsoil/, 'soulsilt'],
  [/^(mud|clay)$/, 'mud'],
  [/fungus|^cap_|glowcap|glow_fungus|mushroom|spore_turf|fungal_turf|hush_/, 'fungal'],
  [/moss_block|glowmoss|deep_moss|violet_turf/, 'moss'],
  [/^snow|snowy_grass/, 'snow'],
  [/(^|_)sand$|loose_sand/, 'sand'],
  [/gravel/, 'gravel'],
  [/^dirt|farmland|trodden_path/, 'dirt'],
  [/^(grass|thatch|straw_bale)$/, 'grass'],
  [/leaves|leaf_litter|hanging_vines|withered_shrub|bramble/, 'leaves'],
  [/^bamboo$/, 'bamboo'],
  [/_log$|^campfire|^giant_fungus_stem/, 'wood'],
  [/wool|carpet|^bed$|canvas|silk_web|^cake|candle/, 'wool'],
  [/dusk|^deep_|obsidian|gloomrock|umbral|abyssal|primeval|buried_slag|bedrock|dark_tidestone/, 'duskstone'],
  [/^(cinderstone|magma_rock|ember_quartz_ore)/, 'cinder'],
  [/brick|tile|fired_clay|_clay$|pillar|painted_urn|flower_pot/, 'brick'],
];
const BY_SOUND = { stone: 'stone', grass: 'grass', gravel: 'dirt', wood: 'planks', sand: 'sand', glass: 'glass', wool: 'wool', snow: 'snow' };
const isPlant = d => d.shape === 'cross' || d.crop !== undefined || /flower|sapling|seedling|wheat|carrots|potatoes|beetroots|_stem_|reeds|kelp|lily|fern|bluebell|daisy|cactus|cocoa|bulbs|wart|shoot/.test(d.name);

const cache = new Map();
export function familyOf(def) {
  if (!def) return 'stone';
  if (def.soundFamily && FAMILIES[def.soundFamily]) return def.soundFamily;   // packages may set it per block
  const hit = cache.get(def);
  if (hit) return hit;
  let f = null;
  const n = def.name || '';
  if (def.sound === 'grass' && isPlant(def) && !/leaves|vines|bramble/.test(n)) f = 'plant';
  if (!f) for (const [re, fam] of RULES) if (re.test(n)) { f = fam; break; }
  if (!f && def.liquid) f = 'water';
  if (!f) f = familyOfSound(def.sound);
  cache.set(def, f);
  return f;
}
export function familyOfSound(kind) { return BY_SOUND[kind] || (FAMILIES[kind] ? kind : 'stone'); }

// ---------------------------------------------------------------- synth
// action: 'step' | 'dig' | 'break' | 'place' | 'land'; o: { vol, pitch, pos, speed: 'sneak'|'walk'|'sprint', height }
const ACT = {
  step:  { v: 0.13, p: 1, d: 1, g: 0.6, body: 0.45, ring: 0.25, thump: 0 },
  dig:   { v: 0.2, p: 0.92, d: 0.8, g: 0.5, body: 0.8, ring: 0.45, thump: 0.15 },
  break: { v: 0.3, p: 0.78, d: 1.6, g: 2, body: 1, ring: 1, thump: 0.6 },
  place: { v: 0.26, p: 0.9, d: 1, g: 0.7, body: 1, ring: 0.5, thump: 0.7 },
  land:  { v: 0.24, p: 0.8, d: 1.3, g: 1, body: 0.9, ring: 0.3, thump: 1 },
};
const PENTA = [1, 1.122, 1.26, 1.498, 1.682, 2];
export function materialSound(A, family, action, o = {}) {
  const m = FAMILIES[family] || FAMILIES.stone, a = ACT[action] || ACT.step, R = Math.random;
  let vol = (o.vol ?? a.v) * m.v, pitch = (o.pitch ?? 1) * a.p * (0.92 + R() * 0.16), dur = m.dur * a.d;
  if (action === 'step') {
    if (o.speed === 'sneak') { vol *= 0.35; dur *= 1.3; pitch *= 0.94; }
    else if (o.speed === 'sprint') { vol *= 1.3; pitch *= 1.06; dur *= 0.85; }
  }
  if (action === 'land') { const h = Math.min(12, o.height || 2); vol *= 0.6 + h * 0.12; dur *= 1 + h * 0.04; }
  const v = A.voice(action === 'step' ? 1 : 2, o.pos, 24, vol);
  if (!v) return;
  const t = v.t, [ft, ff, fq] = m.n;
  const grains = Math.max(1, Math.round((m.grains || 1) * a.g));
  // shattering glass and ice: a burst of bright shards
  if (action === 'break' && (family === 'glass' || family === 'ice')) {
    A.noise(v, t, { type: 'highpass', f: 2600, q: 0.8, dur: 0.35, grains: 9, gap: 0.03, g: 0.9 });
    for (let k = 0; k < 3; k++) A.ring(v, t + k * 0.045 + R() * 0.03, { f: m.ring[0] * (0.8 + R() * 0.9), ratios: [1, 1.41, 2.3], dur: 0.25, g: 0.18 });
    A.osc(v, t, { f: 180, to: 90, dur: 0.12, w: 'sine', g: 0.25 });
    return A.done(v);
  }
  A.noise(v, t, { type: ft, f: ff * pitch, q: fq, dur, buf: m.buf, grains, gap: (m.gap || 0.03) / Math.sqrt(pitch), to: m.sweep ? m.sweep * pitch : 0, g: 1, rate: pitch });
  if (m.body && a.body) {
    A.osc(v, t, { f: m.body[0] * pitch, to: m.body[0] * pitch * 0.82, dur: m.body[2] * a.d, w: m.body[1], g: 0.35 * a.body, att: 0.002 });
    if (m.body2 && action !== 'step') A.osc(v, t + 0.004, { f: m.body2 * pitch, dur: m.body[2] * 0.8, w: 'sine', g: 0.15 * a.body, att: 0.002 });
  }
  if (m.ring && a.ring) {
    if (m.chime) { const base = m.ring[0] * PENTA[(R() * PENTA.length) | 0] * (action === 'step' ? 1 : 0.5 + (pitch > 0.9 ? 0.5 : 0)); A.ring(v, t, { f: base, ratios: m.ring[1], dur: m.ring[2] * a.ring * (action === 'break' ? 2 : 1), g: 0.16 * a.ring }); }
    else A.ring(v, t, { f: m.ring[0] * pitch, ratios: m.ring[1], dur: m.ring[2] * (action === 'break' ? 1.6 : 1), g: 0.2 * a.ring });
  }
  if (m.slide) A.osc(v, t, { f: m.slide[0] * pitch, to: m.slide[1] * pitch, dur: dur * 1.2, w: 'sine', g: 0.3, att: 0.01 });
  if (m.bubbles) for (let k = 0; k < m.bubbles; k++) A.osc(v, t + 0.04 + R() * 0.12, { f: 500 + R() * 500, to: 1100 + R() * 700, dur: 0.05, w: 'sine', g: 0.12 });
  if (m.sizzle) A.noise(v, t + 0.03, { type: 'highpass', f: 4200, q: 0.6, dur: 0.3, g: 0.25 });
  if (m.whisper && action !== 'step') A.osc(v, t, { f: 300 * pitch, to: 190 * pitch, dur: 0.5, w: 'sine', g: 0.06, att: 0.08, vib: [5, 6] });
  const th = (m.thump || 0) * a.thump;
  if (th) A.osc(v, t, { f: m.thump * pitch * (action === 'land' ? 0.8 : 1), to: m.thump * 0.55, dur: action === 'land' ? 0.16 : 0.09, w: 'sine', g: 0.45 * a.thump, att: 0.003 });
  // the rubble of a broken block settles after the first crack
  if (action === 'break' && family !== 'wool' && family !== 'water' && family !== 'lava')
    A.noise(v, t + 0.06 + R() * 0.03, { type: ft, f: ff * pitch * 0.8, q: fq, dur: dur * 0.8, buf: m.buf, grains: 3, gap: 0.028, g: 0.5, rate: pitch * 0.9 });
  A.done(v);
}
