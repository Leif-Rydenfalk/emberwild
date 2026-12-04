// Bridge + presentation for core/src/magic.rs: procedural enchantments, forgotten enchantments, abilities, ability trees.
// All generation happens in Rust/WASM on demand; this file decodes the flat f32 records (copying out immediately, never
// holding a wasm memory view across a call) and builds names. Needs `await core.ready()` first (returns null otherwise).
import { rawExports } from '../core/core.js';

export const SCHOOLS = ['Bone', 'Verdant Rot', 'Blood', 'Rime', 'Hex', 'Pyre', 'Umbral', 'Void'];
// opposed(s) = s ^ 1 in Rust, so the pairs above sit next to each other: Bone/Verdant, Blood/Rime, Hex/Pyre, Umbral/Void
export const TRADITIONS = [
  ['Gravewardens', 'Ossuary Choir', 'Marrow-Readers'], ['Rot-Gardeners', 'Mycelial Cabal', 'Bloom of Ruin'],
  ['Sanguine Court', 'Vein-Singers', 'Debt-Eaters'], ['Winter Anchorites', 'Glass Penitents', 'Still-Hearted'],
  ['Crooked Sisters', 'Wax-and-Thread', 'Name-Takers'], ['Pyre Priests', 'Cinder Heralds', 'Ashen Smiths'],
  ['Dusk Cloaks', 'Lantern-Eaters', 'Tide of Shade'], ['Hollow Seers', 'Void-Glass Order', 'The Unmade'],
];
export const CATALYSTS = ['plain ash', 'grave dust', 'clotted blood', 'hag-hair', 'umbral pearl', 'pyre cinder', 'rime shard', 'rot-spore', 'void-glass', "martyr's tooth", 'deep-vein salt', 'relic dust'];
const RUNE_NAMES = [
  'Ossa', 'Calx', 'Mortis', 'Venn', 'Spor', 'Mulch', 'Verm', 'Blight', 'Hemm', 'Sang', 'Vessel', 'Clot', 'Frost', 'Hush', 'Shard', 'Stillt',
  'Wend', 'Thrum', 'Hagg', 'Knot', 'Ember', 'Cinder', 'Kiln', 'Pyr', 'Dusk', 'Veil', 'Umbr', 'Gloam', 'Void', 'Hollo', 'Nul', 'Aeth',
];
const RUNE_GLYPHS = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟᚡᚣᚤᚥᚧᚩᚪᚫ';
export const runeName = (id) => RUNE_NAMES[id] || '?';
export const runeGlyph = (id) => RUNE_GLYPHS[id] || '?';
export const CURSE_NAMES = ['Gnawing', 'Grave-Cold', 'Thirsting', 'Bleeding Edge', 'Evil Eye', 'Warped Luck', 'Cold Sweat', 'Feeble Flame',
  'Rime-Bite', 'Frozen Hand', 'Rot-Heart', 'Fungal Hunger', 'Shade-Sick', 'Gloaming', 'Hollowing', 'Unmaking'];
export const MOD_NAMES = ['Piercing', 'Lingering', 'Siphoning', 'Volatile', 'Split', 'Echoing', 'Ravenous', 'Veiled', 'Unstable', 'Ward-Bound'];
export const SHAPES = ['bolt', 'cone', 'aura', 'ring', 'self', 'chain'];
export const RESOURCES = ['mana', 'blood', 'vitality', 'sanity'];
export const KINDS = ['active', 'passive', 'reactive'];
export const TRIGGERS = ['on hit', 'on struck', 'on kill', 'on dawn', 'on dusk', 'at low health', 'on cast', 'on rest'];
export const CLASSES = { weapon: 0, armor: 1, tool: 2, trinket: 3 };
const EFFECT_STEMS = ['Rend', 'Wither', 'Bind', 'Drain', 'Ward', 'Mend', 'Haunt', 'Sunder'];

const SY = ['Resonance', 'Duality', 'Attunement', 'Hidden Accord'];
const SYL = [['Ak', 'Ul', 'Mor', 'Vel', 'Ith', 'Dra', 'Sev', 'Nox'], ['ar', 'eth', 'um', 'ix', 'or', 'ath', 'en', 'ul'], ['th', 'gar', 'mar', 'dis', 'ne', 'ra', 'ka', 'vos']];
export function nameFrom(seed) {
  seed = seed >>> 0; const a = seed & 7, b = (seed >> 3) & 7, c = (seed >> 6) & 7;
  return SYL[0][a] + SYL[1][b] + SYL[2][c];
}
export function synergyName(id) { return id < 8 ? `${SY[0]} of ${SCHOOLS[id]}` : id < 12 ? `${SY[1]}: ${SCHOOLS[(id - 8) * 2]} & ${SCHOOLS[(id - 8) * 2 + 1]}` : id === 12 ? SY[2] : `${SY[3]} ${nameFrom(id * 2654435761)}`; }

let _lim = null;
const X = () => rawExports();
export const available = () => !!(X() && X().magic_enchant);
function rd(ptrFn, n) { const x = X(); return new Float32Array(x.memory.buffer, x[ptrFn](), n).slice(); }   // copy out immediately

export function counts() {
  if (!available()) return null;
  return _lim ||= ['schools', 'runes', 'catalysts', 'curses', 'effects', 'mods', 'forgotten', 'enchStride', 'abilStride'].reduce((o, k, i) => (o[k] = X().magic_counts(i), o), {});
}

// the catalyst may be given by name or index; class by name or index
const ix = (v, list, d = 0) => typeof v === 'number' ? v : Math.max(0, list.indexOf(v)) || d;
export function decodeEnchant(o) {
  const runes = [], curses = [], synergies = [];
  for (let i = 0; i < o[4]; i++) runes.push({ id: o[12 + i * 3], name: runeName(o[12 + i * 3]), glyph: runeGlyph(o[12 + i * 3]), level: o[13 + i * 3], school: o[14 + i * 3] });
  for (let i = 0; i < o[5]; i++) curses.push({ id: o[30 + i * 2], name: CURSE_NAMES[o[30 + i * 2]], severity: o[31 + i * 2] });
  for (let i = 0; i < o[11]; i++) synergies.push({ id: o[36 + i * 2], name: synergyName(o[36 + i * 2]), bonus: +o[37 + i * 2].toFixed(3) });
  const forgotten = o[7] >= 0 ? o[7] : null;
  const title = `${nameFrom(o[8])}${forgotten !== null ? ' (Forgotten)' : ''}`;
  return { primary: SCHOOLS[o[2]], primaryId: o[2], secondary: o[3] === 255 ? null : SCHOOLS[o[3]], potency: +o[0].toFixed(3), instability: +o[1].toFixed(3),
    power: +o[9].toFixed(3), tier: o[10], runes, curses, synergies, forgotten, title };
}
/** enchantment for an item seed: deterministic in (worldSeed, itemSeed, class, tier, catalyst) */
export function enchant(worldSeed, itemSeed, { cls = 'weapon', tier = 2, catalyst = 0, forceForgotten = -1 } = {}) {
  if (!available()) return null;
  const x = X(); x.magic_enchant(worldSeed >>> 0, itemSeed >>> 0, ix(cls, Object.keys(CLASSES)) , tier, ix(catalyst, CATALYSTS), forceForgotten);
  return decodeEnchant(rd('magic_out', counts().enchStride));
}
export function enchantBatch(worldSeed, item0, n, { cls = 'weapon', tier = 2, catalyst = 0 } = {}) {
  if (!available()) return null;
  const m = X().magic_enchant_batch(worldSeed >>> 0, item0 >>> 0, n, ix(cls, Object.keys(CLASSES)), tier, ix(catalyst, CATALYSTS));
  const st = counts().enchStride, all = rd('magic_out', st * m), out = [];
  for (let k = 0; k < m; k++) out.push(decodeEnchant(all.subarray(k * st, (k + 1) * st)));
  return out;
}
/** the world's forgotten enchantments: the rune triple that awakens each, differs per world seed */
export function forgotten(worldSeed, k) {
  if (!available()) return null;
  X().magic_forgotten(worldSeed >>> 0, k); const o = rd('magic_out', 8);
  return { index: k, school: SCHOOLS[o[0]], runes: [o[1], o[2], o[3]], runeNames: [o[1], o[2], o[3]].map(runeName), name: `${nameFrom(o[4])}, the Forgotten`, era: o[5], power: +o[6].toFixed(2), sanityCost: +o[7].toFixed(1) };
}
export const allForgotten = (ws) => Array.from({ length: counts()?.forgotten || 0 }, (_, k) => forgotten(ws, k));

export function decodeAbility(o) {
  const mods = [o[11], o[12], o[13]].filter(m => m >= 0);
  const stem = EFFECT_STEMS[o[1] % 8];
  const name = `${MOD_NAMES[mods[0]] ? MOD_NAMES[mods[0]] + ' ' : ''}${stem} of ${nameFrom(o[15])}`;
  return { name, kind: KINDS[o[0]], effect: o[1], stem, trigger: o[0] === 0 ? null : TRIGGERS[o[2]], magnitude: +o[3].toFixed(2), resource: RESOURCES[o[4]], cost: +o[5].toFixed(1),
    cooldown: +o[6].toFixed(1), range: +o[7].toFixed(1), duration: +o[8].toFixed(1), shape: SHAPES[o[9]], mods: mods.map(m => MOD_NAMES[m]), school: SCHOOLS[o[14]], schoolId: o[14],
    power: +o[16].toFixed(2), tier: o[17], prereq: [o[18], o[19]].filter(v => v >= 0) };
}
export function ability(worldSeed, school, tier, seed) {
  if (!available()) return null;
  X().magic_ability(worldSeed >>> 0, school, tier, seed >>> 0); return decodeAbility(rd('magic_out', counts().abilStride));
}
/** one tradition's ability tree (n <= 64 nodes); node i's prereq indices are < i */
export function abilityTree(worldSeed, tradition, n = 24) {
  if (!available()) return null;
  const m = X().magic_tree(worldSeed >>> 0, tradition, n), st = counts().abilStride, all = rd('magic_out', st * m);
  return Array.from({ length: m }, (_, i) => ({ id: i, ...decodeAbility(all.subarray(i * st, (i + 1) * st)), tradition: TRADITIONS[tradition % 8][Math.floor(tradition / 8) % 3] }));
}
