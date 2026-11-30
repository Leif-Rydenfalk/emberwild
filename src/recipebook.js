// The recipe book (Leif: "the cooking pot should have its own recipe book and menu like the crafting table, the
// furnace too"): one list of entries for each kind of station, classic unlock-by-acquiring (a recipe shows once you
// have held one of its ingredients, or made it), and what you can make right now. Pure: ui.js draws it.
//   entry: { kind, out, n, name, cat, groups: [{ ids: [...], n }], fuel?, effects? }
import { ITEMS, BY_NAME as B } from './blocks.js';
import { RECIPES, SMELT, FUEL } from './recipes.js';
import { POT_RECIPES } from './kitchen/recipes.js';
import { EFFECT_NAMES } from './effectsview.js';

export const CATS = ['All', 'Blocks', 'Tools & Combat', 'Food', 'Other'];
export function categoryOf(id) {
  const d = ITEMS[id] || {};
  if (d.food || d.kitchenFood) return 'Food';
  if (d.tool || d.damage || d.armor || d.durability) return 'Tools & Combat';
  if (d.isBlock) return 'Blocks';
  return 'Other';
}
const nameOf = (id) => ITEMS[id]?.display || ITEMS[id]?.name || '?';
const ids = (x) => (Array.isArray(x) ? x : [x]).map(v => (typeof v === 'string' ? B[v] : v)).filter(v => v !== undefined && ITEMS[v]);
// group equal slots: four planks in a 2x2 -> one group of n 4
function grouped(slots) {
  const m = new Map();
  for (const s of slots) { const k = [...s].sort((a, b) => a - b).join(','); const g = m.get(k); if (g) g.n++; else m.set(k, { ids: [...s], n: 1 }); }
  return [...m.values()];
}
export function craftEntries(w = 3) {
  const out = [], seen = new Set();
  for (const r of RECIPES) {
    const fits = r.shapeless ? r.shapeless.length <= w * w : r.pattern.length <= w && Math.max(...r.pattern.map(x => x.length)) <= w;
    if (!fits || !ITEMS[r.out]) continue;
    const slots = r.shapeless ? r.shapeless.map(ids) : r.pattern.flatMap(row => [...row].filter(c => c !== ' ').map(c => ids(r.key[c])));
    if (slots.some(s => !s.length)) continue;
    const sig = r.out + ':' + slots.map(s => s.join('.')).join('|'); if (seen.has(sig)) continue; seen.add(sig);
    out.push({ kind: 'craft', out: r.out, n: r.n || 1, name: nameOf(r.out), cat: categoryOf(r.out), groups: grouped(slots), r, ...(r.secret ? { secret: true } : {}) });   // secret: shown once taught (a claimed relic)
  }
  return out;
}
export function smeltEntries() {
  const fuels = Object.keys(FUEL).map(Number).filter(id => ITEMS[id]).sort((a, b) => FUEL[b] - FUEL[a]).slice(0, 3);
  return Object.entries(SMELT).filter(([i, o]) => ITEMS[+i] && ITEMS[o]).map(([i, o]) => ({ kind: 'smelt', out: o, n: 1, name: nameOf(o), cat: categoryOf(o), groups: [{ ids: [+i], n: 1 }], fuel: fuels }));
}
export function potEntries() {
  return POT_RECIPES.filter(r => B[r.key] !== undefined).map(r => ({
    kind: 'pot', out: B[r.key], n: 1, name: nameOf(B[r.key]), cat: 'Food',
    groups: r.needs.map(nd => Array.isArray(nd) ? { ids: ids(nd), n: 1 } : { ids: ids(nd.any), n: nd.n || 1 }).filter(g => g.ids.length),
    effects: (r.effects || []).map(e => `${EFFECT_NAMES[e.key] || e.key} (${Math.round((e.ticks || 0) / 20)}s)`),
    ...(r.secret ? { secret: true } : {}),   // a cook's secret: only once taught (src/kitchen/worldfood.js cook's notes)
  }));
}
// what the player has: counts of every thing they carry (inside containers too) plus the station's own slots
export function haveOf(...lists) {
  const m = new Map(); const add = (s) => { if (!s) return; if (Array.isArray(s.items)) s.items.forEach(add); else m.set(s.id, (m.get(s.id) || 0) + (s.n || 0)); };
  for (const l of lists) for (const s of l || []) add(s);
  return m;
}
// per group: how many it needs and how many are at hand (missing ones are drawn red)
export function check(entry, have) {
  const left = new Map(have); let ok = true;
  const parts = entry.groups.map(g => { let got = 0; for (const id of g.ids) { const k = Math.min(g.n - got, left.get(id) || 0); if (k > 0) { left.set(id, left.get(id) - k); got += k; } } if (got < g.n) ok = false; return { ...g, got }; });
  return { ok, parts };
}
// a fresh world knows only the basics (planks from logs, the crafting table, sticks); the rest unlocks as you collect
export const BASICS = new Set(['oak_planks', 'birch_planks', 'pine_planks', 'crafting_table', 'stick'].map(n => B[n]).filter(v => v !== undefined));
export const entryKey = (e) => `${e.kind}:${e.out}`;
export const unlocked = (entry, seenIds, known) => BASICS.has(entry.out) || !!known?.has?.(entry.out) || (!entry.secret && entry.groups.some(g => g.ids.some(id => seenIds?.has?.(id))));
// every station's entries (for the unlock toast: what a new thing opened up anywhere)
let ALL = null;
export const allEntries = () => (ALL ||= [...craftEntries(3), ...smeltEntries(), ...potEntries()]);
export function resetEntries() { ALL = null; }
// entries unlocked now that were not before (done: the keys already unlocked, updated in place)
export function newlyUnlocked(done, seenIds, known) {
  const out = [];
  for (const e of allEntries()) { const k = entryKey(e); if (done.has(k)) continue; if (unlocked(e, seenIds, known)) { done.add(k); out.push(e); } }
  return out;
}
// the list the book shows: unlocked, in this tab, matching the search, optionally only what can be made now
export function bookList(entries, { seenIds, known, have, tab = 'All', query = '', craftableOnly = false }) {
  const q = query.trim().toLowerCase();
  return entries.filter(e => unlocked(e, seenIds, known) && (tab === 'All' || e.cat === tab) && (!q || e.name.toLowerCase().includes(q)))
    .map(e => ({ ...e, ...check(e, have) })).filter(e => !craftableOnly || e.ok)
    .sort((a, b) => (b.ok - a.ok) || a.name.localeCompare(b.name));
}
