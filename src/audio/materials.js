// Material sound families: every block maps to one family by name (then by its `sound` field), and every
// family is a small recipe the engine turns into step / dig / break / place / land sounds.
// These are heard all the time, so they are soft, short (40-90 ms) and earthy: a filtered noise body, a
// gentler texture band above it, a little pitched knock for hard or hollow things, and a faint ring only
// for glass, ice, metal and crystal. Each family has six seeded micro-variants; no two hits in a row match.
//
// Recipe fields:
//   b     [filter, freq, Q]        the noise body (lowpass Q is in dB, as in Web Audio)
//   t     [filter, freq, Q, gain]  the texture band (optional)
//   k     [freq, wave, gain, to]   a short pitched knock (optional; `to` slides it)
//   ring  [freq, ratios, dur, gain] hard, bright materials only
//   dur   seconds; grains/gap: a soft crunch of several micro-hits; buf: noise colour; v: loudness
import { MATERIAL_SAMPLES } from './samples.js';
import { foleyPlay, FOLEY_BREAK } from './foleyplay.js';
import { catalogBuffer, BY_ID as CAT_BY_ID, CATALOG_MATERIAL, CATALOG_MATERIAL_PREFER, MAT_ACT } from './catalog.js';
export const FAMILIES = {
  stone:      { b: ['lowpass', 1300, 0], t: ['bandpass', 2400, 1.2, 0.3], k: [150, 'sine', 0.3], dur: 0.05, v: 1 },
  duskstone:  { b: ['lowpass', 850, 0], t: ['bandpass', 1700, 1.2, 0.25], k: [108, 'sine', 0.35], dur: 0.055, v: 1 },
  cinder:     { b: ['lowpass', 1500, 0], t: ['bandpass', 2600, 1, 0.35], k: [130, 'sine', 0.2], dur: 0.05, grains: 2, gap: 0.014, v: 0.95 },
  brick:      { b: ['lowpass', 1700, 0], t: ['bandpass', 3000, 1.5, 0.28], k: [210, 'triangle', 0.25], dur: 0.045, v: 0.95 },
  wood:       { b: ['lowpass', 900, 0], t: ['bandpass', 1600, 1.4, 0.22], k: [185, 'triangle', 0.45], dur: 0.06, v: 1 },
  planks:     { b: ['lowpass', 1150, 0], t: ['bandpass', 2000, 1.6, 0.22], k: [255, 'triangle', 0.4], dur: 0.05, v: 0.95 },
  bamboo:     { b: ['lowpass', 1600, 0], t: ['bandpass', 2800, 2, 0.25], k: [420, 'triangle', 0.3], dur: 0.04, v: 0.85 },
  leaves:     { b: ['bandpass', 2200, 0.7], t: ['highpass', 4500, 0, 0.22], dur: 0.08, grains: 3, gap: 0.018, v: 0.6 },
  grass:      { b: ['bandpass', 1500, 0.6], t: ['highpass', 3600, 0, 0.18], k: [90, 'sine', 0.12], dur: 0.07, grains: 2, gap: 0.02, v: 0.85 },
  plant:      { b: ['bandpass', 2500, 0.7], t: ['highpass', 5000, 0, 0.15], dur: 0.05, grains: 2, gap: 0.016, v: 0.55 },
  dirt:       { b: ['lowpass', 700, 0], t: ['bandpass', 1500, 0.8, 0.22], k: [95, 'sine', 0.25], dur: 0.065, grains: 2, gap: 0.016, buf: 'pink', v: 0.95 },
  gravel:     { b: ['lowpass', 1600, 0], t: ['bandpass', 2800, 1, 0.35], k: [110, 'sine', 0.15], dur: 0.08, grains: 4, gap: 0.014, v: 0.9 },
  sand:       { b: ['bandpass', 1800, 0.5], t: ['highpass', 4000, 0, 0.18], dur: 0.08, grains: 3, gap: 0.02, v: 0.65 },
  snow:       { b: ['lowpass', 1400, 0], t: ['bandpass', 2600, 1.5, 0.28], dur: 0.085, grains: 3, gap: 0.02, v: 0.7 },
  ice:        { b: ['lowpass', 2000, 0], t: ['bandpass', 4000, 2, 0.3], k: [900, 'sine', 0.1], ring: [2200, [1, 1.47], 0.08, 0.05], dur: 0.04, v: 0.8 },
  glass:      { b: ['lowpass', 2500, 0], t: ['bandpass', 4500, 2, 0.3], ring: [2600, [1, 1.58], 0.1, 0.06], dur: 0.035, v: 0.75 },
  wool:       { b: ['lowpass', 520, 0], dur: 0.07, buf: 'pink', v: 0.7 },
  metal:      { b: ['lowpass', 1800, 0], t: ['bandpass', 3500, 2, 0.25], k: [300, 'triangle', 0.2], ring: [620, [1, 2.71, 4.32], 0.18, 0.06], dur: 0.045, v: 0.85 },
  crystal:    { b: ['lowpass', 2200, 0], t: ['bandpass', 5000, 2, 0.25], ring: [1568, [1, 2.01, 3.02], 0.35, 0.06], chime: true, dur: 0.035, v: 0.7 },
  bone:       { b: ['lowpass', 1600, 0], t: ['bandpass', 2800, 2.5, 0.3], k: [700, 'triangle', 0.22], dur: 0.04, grains: 2, gap: 0.02, v: 0.85 },
  mud:        { b: ['lowpass', 450, 0], k: [130, 'sine', 0.35, 70], dur: 0.09, buf: 'brown', v: 0.95 },
  moss:       { b: ['lowpass', 900, 0], t: ['bandpass', 1800, 0.7, 0.14], dur: 0.07, buf: 'pink', v: 0.7 },
  fungal:     { b: ['lowpass', 700, 0], k: [220, 'sine', 0.28, 150], dur: 0.08, buf: 'pink', v: 0.75 },
  soulsilt:   { b: ['bandpass', 1300, 0.5], t: ['highpass', 3500, 0, 0.14], k: [260, 'sine', 0.1, 200], dur: 0.09, grains: 2, gap: 0.025, buf: 'pink', v: 0.7 },
  cloudstone: { b: ['lowpass', 700, 0], t: ['bandpass', 1400, 0.6, 0.18], dur: 0.09, buf: 'pink', v: 0.7 },
  water:      { b: ['lowpass', 1200, 0], k: [380, 'sine', 0.1, 700], dur: 0.12, buf: 'pink', sweep: 450, v: 0.8 },
  lava:       { b: ['lowpass', 380, 0], t: ['highpass', 5000, 0, 0.1], k: [110, 'sine', 0.3, 55], dur: 0.14, buf: 'brown', v: 0.9 },
  fire:       { b: ['highpass', 2500, 0], dur: 0.07, grains: 3, gap: 0.02, v: 0.55 },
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

// ---------------------------------------------------------------- variants
// six seeded micro-variants per family: small shifts of filters, length, knock pitch, crunch timing and tilt
let seed = 0x5eed;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const span = (a, b) => a + rnd() * (b - a);
export const VARIANTS = {};
for (const f of Object.keys(FAMILIES)) VARIANTS[f] = Array.from({ length: 6 }, () => ({
  bf: span(0.85, 1.15), tf: span(0.85, 1.18), d: span(0.85, 1.15), kf: span(0.9, 1.1), tg: span(0.7, 1.3), gap: span(0.8, 1.25), rate: span(0.9, 1.1),
}));
const lastPick = {};
function variant(f) {
  const l = VARIANTS[f]; let i = (Math.random() * l.length) | 0;
  if (i === lastPick[f]) i = (i + 1 + ((Math.random() * (l.length - 1)) | 0)) % l.length;
  lastPick[f] = i; return l[i];
}

// ---------------------------------------------------------------- synth
// action: 'step' | 'dig' | 'break' | 'place' | 'land'; o: { vol, pitch, pos, speed: 'sneak'|'walk'|'sprint', height }
const ACT = {
  step:  { v: 0.075, d: 1, tex: 0.7, k: 0.55, ring: 0.3, lp: 0.9, grains: 1 },
  dig:   { v: 0.1, d: 0.8, tex: 1, k: 0.8, ring: 0.6, lp: 1.1, grains: 1 },
  break: { v: 0.26, d: 1.5, tex: 1, k: 1, ring: 1, lp: 1, grains: 2 },
  place: { v: 0.23, d: 0.9, tex: 0.6, k: 1.2, ring: 0.6, lp: 0.75, grains: 1 },
  land:  { v: 0.1, d: 1.2, tex: 0.6, k: 1.2, ring: 0.3, lp: 0.7, grains: 1 },
};
const PENTA = [1, 1.122, 1.26, 1.498, 1.682];
// recorded samples first (assets/sfx), the synthesis below only until they have loaded
const SAMPLE_VOL = { step: 0.2, dig: 0.3, break: 0.6, place: 0.5, land: 0.34 };   // breaks and places clear over the steps, a mining tick light (Leif 2026-11-29: no 808)
const BLOCK_HP = { dig: 150, break: 140, place: 140 };   // the recorded soft breaks carry a 50-90 Hz thump (break_soft: under 100 Hz only 3.5 dB below the whole)
function sampled(A, family, action, o) {
  const map = MATERIAL_SAMPLES[family]?.[action === 'land' ? 'place' : action];
  if (!A.bank || !map || !map.every(([n]) => A.bank.has(n))) return false;
  let vol = o.vol !== undefined ? o.vol * 2 : SAMPLE_VOL[action] || 0.2, rate = o.pitch || 1, lp = 0;
  if (action === 'step') { if (o.speed === 'sneak') { vol *= 0.4; lp = 1800; rate *= 0.95; } else if (o.speed === 'sprint') { vol *= 1.2; rate *= 1.04; } }
  if (action === 'land') { const h = Math.min(12, o.height || 2); vol *= 0.6 + h * 0.08; rate *= 0.9; lp = 3500; }
  if (action === 'place' || action === 'break') rate *= 0.98 + Math.random() * 0.04;        // with the bank's own +-4%: about +-5%
  const v = A.voice(o.prio ?? (action === 'step' ? 1 : 2), o.pos, 24, vol, o.bus || 'sfx', { wet: action === 'place' || action === 'break' ? 0.18 : undefined });
  if (!v) return true;
  A.bank.layers(v, map, { rate, lp, hp: lp ? 0 : BLOCK_HP[action] || 0 });   // block sounds keep no rumble under ~140 Hz
  punch(A, v, family, action);
  A.done(v);
  return true;
}
// the body under a block being broken or set down: a short knock in the material's own register (stone ~250 Hz,
// wood ~300, earth ~200, glass/leaves/wool lighter), 25-45 ms, band-passed noise with a little pitched tick for the
// hard ones; and a crisp tick on a dig. Classic block sounds: crisp and short, no sub-bass.
// (Leif 2026-11-29: "why does breaking a block sound like an 808?" -- until then this was the Aetherplant sub kick at
// 2.6x, a 45-80 Hz sine sinking over 220 ms and a 180 Hz brown-noise boom, which the near/sfx low shelves (+6 dB under
// 150 Hz) and the close leveler's make-up pushed into the limiter: 99 % of a break's energy sat under 100 Hz.)
const SOFT = /^(wool|leaves|grass|plant|moss|snow|sand|soulsilt|cloudstone|water|fire)$/;
const LIGHT = /^(glass|ice|crystal|leaves|plant|wool|moss|cloudstone|fire|water)$/;
const HARD = /^(stone|duskstone|cinder|brick|wood|planks|bamboo|bone|metal|glass|ice|crystal)$/;
export const BODY = { stone: 250, duskstone: 220, cinder: 260, brick: 280, wood: 300, planks: 330, bamboo: 380, bone: 360, dirt: 200, gravel: 230, sand: 260, soulsilt: 200,
  snow: 240, mud: 170, fungal: 220, metal: 320, glass: 420, ice: 380, crystal: 420, wool: 180, moss: 200, cloudstone: 220, leaves: 360, grass: 240, plant: 320, water: 200, lava: 160, fire: 300 };
export const BODY_MIN_HZ = 150;          // nothing in a block's body sits lower (test/blocksounds.test.mjs)
export function bodyOf(family, action) {
  const light = LIGHT.test(family), f = Math.max(BODY_MIN_HZ, BODY[family] || 240);
  return { f, g: (light ? 0.5 : 1) * (action === 'break' ? 1 : 0.85), dur: action === 'break' ? 0.045 : 0.035 };
}
function punch(A, v, family, action) {
  if (action === 'break' || action === 'place') {
    const b = bodyOf(family, action), k = action === 'break' ? 1 : 0.85, f = b.f * (0.93 + Math.random() * 0.14);
    A.noise(v, v.t, { type: 'bandpass', f, q: 1.1, dur: b.dur, buf: 'pink', g: b.g * 0.55 * k, att: 0.002 });
    if (HARD.test(family)) A.osc(v, v.t, { f: f * 1.6, to: f * 1.2, dur: 0.03, w: 'triangle', g: b.g * 0.18 * k, att: 0.001, env: 'perc' });
  } else if (action === 'dig' && !SOFT.test(family)) A.noise(v, v.t, { type: 'bandpass', f: 2600, q: 1.2, dur: 0.015, g: 0.18 });
}
// the Aetherplant catalogue's material sounds: first for the bright, ringing families; for every family while
// the recordings load
function catalogued(A, family, action, o, table) {
  const i = table[family]; if (i === undefined || !A.ctx) return false;
  const buf = catalogBuffer(A.ctx, CAT_BY_ID[`${MAT_ACT[action] || 'step'}_${i}`]); if (!buf) return false;
  let vol = (SAMPLE_VOL[action] || 0.2) * 1.1, rate = (o.pitch || 1) * (0.96 + Math.random() * 0.08);
  if (action === 'step') { if (o.speed === 'sneak') { vol *= 0.4; rate *= 0.95; } else if (o.speed === 'sprint') vol *= 1.2; }
  const v = A.voice(o.prio ?? (action === 'step' ? 1 : 2), o.pos, 24, o.vol !== undefined ? o.vol * 2 : vol, o.bus || 'sfx', { wet: action === 'place' || action === 'break' ? 0.18 : undefined }); if (!v) return true;
  A.sample(v, v.t, buf, { rate, g: 1, lp: o.speed === 'sneak' ? 1800 : 0, hp: o.speed === 'sneak' ? 0 : BLOCK_HP[action] || 0 }); punch(A, v, family, action); A.done(v);
  return true;
}
export function materialSound(A, family, action, o = {}) {
  if (action === 'break' && FOLEY_BREAK[family] && foleyPlay(A, 'woodBreak', { pos: o.pos, bus: o.bus, vol: o.vol ?? 0.55, rate: FOLEY_BREAK[family] * (o.pitch ?? 1) })) return;
  if (catalogued(A, family, action, o, CATALOG_MATERIAL_PREFER)) return;
  if (sampled(A, family, action, o)) return;
  if (catalogued(A, family, action, o, CATALOG_MATERIAL)) return;
  const m = FAMILIES[family] || FAMILIES.stone, a = ACT[action] || ACT.step, va = variant(family in FAMILIES ? family : 'stone');
  const pitch = (o.pitch ?? 1) * va.rate;
  let vol = (o.vol ?? a.v) * m.v, dur = m.dur * a.d * va.d, lp = a.lp;
  if (action === 'step') {
    if (o.speed === 'sneak') { vol *= 0.4; dur *= 1.2; lp *= 0.6; }
    else if (o.speed === 'sprint') { vol *= 1.25; dur *= 0.9; lp *= 1.1; }
  }
  if (action === 'land') { const h = Math.min(12, o.height || 2); vol *= 0.7 + h * 0.1; dur *= 1 + h * 0.03; lp *= 0.9; }
  const v = A.voice(o.prio ?? (action === 'step' ? 1 : 2), o.pos, 24, vol, o.bus || 'sfx');
  if (!v) return;
  const t = v.t, grains = (m.grains || 1) * a.grains, gap = (m.gap || 0.02) * va.gap;
  const [bt, bf, bq] = m.b;
  A.noise(v, t, { type: bt, f: bf * va.bf * pitch * (bt === 'lowpass' ? lp : 1), q: bq, dur, buf: m.buf || 'pink', grains, gap, to: m.sweep ? m.sweep : 0, g: 1, att: 0.004, rate: pitch });
  if (m.t && a.tex) { const [tt, tf, tq, tg] = m.t; A.noise(v, t + 0.002, { type: tt, f: tf * va.tf * pitch, q: tq, dur: dur * 0.7, grains: Math.max(1, grains - 1), gap: gap * 1.1, g: tg * a.tex * va.tg, att: 0.003, rate: pitch * 1.05 }); }
  if (m.k && a.k) { const [kf, kw, kg, kto] = m.k, f = kf * va.kf * pitch; A.osc(v, t, { f, to: kto ? kto * va.kf * pitch : f * 0.8, dur: Math.min(0.09, dur * 1.1), w: kw, g: kg * a.k, att: 0.003, env: 'perc' }); }
  if (m.ring && a.ring && action !== 'step') {
    const [rf, ratios, rd, rg] = m.ring, f = m.chime ? rf * PENTA[(Math.random() * PENTA.length) | 0] : rf * pitch * va.kf;
    A.ring(v, t, { f, ratios, dur: rd * (action === 'break' ? 1.6 : 1), g: rg * a.ring });
  }
  // the rubble of a broken block settles a moment after the crack; glass and ice shatter softly
  if (action === 'break' && family !== 'wool' && family !== 'water' && family !== 'lava') {
    const shards = family === 'glass' || family === 'ice';
    A.noise(v, t + 0.05 + Math.random() * 0.02, { type: shards ? 'bandpass' : bt, f: shards ? 3800 : bf * 0.8 * va.bf, q: shards ? 1.5 : bq, dur: shards ? 0.22 : dur * 1.2, grains: shards ? 6 : 3, gap: shards ? 0.03 : 0.022, g: 0.45, buf: m.buf || 'pink', rate: pitch * 0.95 });
  }
  if (action === 'place' || action === 'break') punch(A, v, family, action);
  A.done(v);
}
