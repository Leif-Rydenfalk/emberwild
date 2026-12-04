// Bridge + prose for core/src/loregen.rs: on-demand deterministic world history (dynasties, rulers, relics, ruins).
// Nothing is generated at boot; every call is O(1) in Rust. `await core.ready()` first (functions return null otherwise).
// Use the same world seed as worldgen. Relic records carry the property ids and enchant seed that
// src/itemprops.js / src/magic/procgen.js turn into a real item, so a relic's history is its stats.
import { rawExports } from '../core/core.js';
import { nameFrom, SCHOOLS } from '../magic/procgen.js';

export const CULTURES = ['Ashmark', 'Verrane', 'Oldmoor', 'Skarn', 'Tessel', 'Hollowfen', 'Kharad', 'Eldrith'];
export const CAUSES = ['fell to conquest', 'was taken by plague', 'was undone by a curse', 'starved in famine', 'split in schism', 'burned in a sorcerous rite', 'was drowned and shaken', 'simply vanished'];
export const RELIC_KINDS = ['crown', 'blade', 'chalice', 'tome', 'mask', 'ring', 'banner', 'reliquary', 'lantern', 'scepter', 'plate', 'bell'];
export const RULER_TRAITS = ['pious', 'generous', 'oathkeeping', 'gentle', 'cruel', 'paranoid', 'greedy', 'mad'];
export const RULER_FATES = ['died abed', 'fell in battle', 'was poisoned', 'abdicated', 'was deposed', 'presided over the fall'];
export const RUIN_KINDS = ['temple', 'keep', 'dungeon-citadel', 'barrow', 'hamlet'];
export const RELIC_STATES = ['lost', 'lies in the ruin', 'scattered', 'destroyed'];
const STATE_IX = { 0: 'lost', 1: 'ruin', 2: 'scattered', 3: 'destroyed' };

const X = () => rawExports();
export const available = () => !!(X() && X().lore_dynasty);
const rd = (n) => { const x = X(); return new Float32Array(x.memory.buffer, x.lore_out(), n).slice(); };   // copy; never keep a view across calls

export const dynastyName = (seed) => `House ${nameFrom(seed)}`;
export function dynasty(ws, i, n = 12) {
  if (!available()) return null; X().lore_dynasty(ws >>> 0, i, n); const o = rd(16);
  return { index: i, name: dynastyName(o[9]), founded: Math.round(o[0]), fell: Math.round(o[1]), culture: CULTURES[o[2]], rulers: o[3], x: o[4], z: o[5],
    cause: CAUSES[o[6]], causeId: o[6], rival: o[7], school: SCHOOLS[o[8]], schoolId: o[8], radius: o[10], wealth: o[11], piety: o[12], cruelty: o[13], now: Math.round(o[14]) };
}
export function ruler(ws, i, k, n = 12) {
  if (!available()) return null; X().lore_ruler(ws >>> 0, i, k, n); const o = rd(5);
  return { name: nameFrom(o[2]), start: Math.round(o[0]), end: Math.round(o[1]), trait: RULER_TRAITS[o[3]], traitId: o[3], fate: RULER_FATES[o[4]] };
}
export function relic(ws, i, k, n = 12) {
  if (!available()) return null; X().lore_relic(ws >>> 0, i, k, n); const o = rd(13);
  const d = dynasty(ws, i, n), m = ruler(ws, i, o[2], n);
  return { dynasty: i, index: k, kind: RELIC_KINDS[o[0]], name: `The ${nameFrom(o[12])} ${RELIC_KINDS[o[0]][0].toUpperCase() + RELIC_KINDS[o[0]].slice(1)}`, year: Math.round(o[1]),
    maker: m.name, makerRuler: o[2], school: SCHOOLS[o[3]], schoolId: o[3], enchantSeed: o[4] * 256, tier: o[5], propIds: [o[6], o[7], o[8]], state: STATE_IX[o[9]], x: o[10], z: o[11],
    blurb: `Made in the ${m.trait} reign of ${m.name}, ${d.name} of ${d.culture}, year ${Math.round(o[1])}; its house ${d.cause}.` };
}
export function ruin(ws, i, n = 12) {
  if (!available()) return null; X().lore_ruin(ws >>> 0, i, n); const o = rd(16);
  const d = dynasty(ws, i, n);
  return { dynasty: i, name: `${d.name}'s ${RUIN_KINDS[o[2]]}`, x: o[0], z: o[1], kind: RUIN_KINDS[o[2]], age: Math.round(o[3]), decay: +o[4].toFixed(3), cause: CAUSES[o[5]], hazard: o[5],
    relicsLeft: o[6], curse: +o[8].toFixed(2), floors: o[10], sealed: !!o[11], culture: CULTURES[o[12]], school: SCHOOLS[o[13]], fellYear: Math.round(o[14]) };
}
/** relics still lying in dynasty i's ruin */
export function ruinRelics(ws, i, n = 12) { const out = []; for (let k = 0; k < 3; k++) { const r = relic(ws, i, k, n); if (r.state === 'ruin') out.push(r); } return out; }
export function nearestRuin(ws, x, z, n = 12) { if (!available()) return null; X().lore_nearest_ruin(ws >>> 0, n, x, z); const o = rd(2); return { index: o[0], distance: o[1] }; }
export function chronicle(ws, n = 12) { return Array.from({ length: n }, (_, i) => dynasty(ws, i, n)).sort((a, b) => a.founded - b.founded); }
/** 0 means the generated history is self-consistent (relic years inside the maker's reign, conquest needs a rival, reigns tile the dynasty) */
export const validate = (ws, n = 12) => (available() ? X().lore_validate(ws >>> 0, n) : -1);
