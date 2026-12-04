// Items: one kind, many properties (Leif 2026-11-30: "There should be no such thing as 'blessed bread', only bread with
// the properties being blessed, and stack in the same stack. And look different depending on the properties. Same item
// type, different properties and name. Same look." README "Items: one kind, many properties").
//
// An item is its kind (the id: bread) plus a few properties. Properties are per item and ride in the stack's run list
// next to essence and freshness (src/magic/essence.js: a run is { ess, fr, pr, n }; a uniform stack carries stack.pr
// alone). pr is a tiny object, { blessed: 1 } or { cursed: 2 } (the number is the strength 1..3). A plain item has no
// pr at all, so the classic game is untouched. Pot dishes keep a portion's holiness in its profile (food.soul): it
// reads here as the same property.
//   PROPS        the registry: word, colour, group (one property of a group at a time), what it does when eaten
//   aliases      an old variant id (blessed_bread) is an alias: its item def says alias: { of: 'bread', pr: {...} };
//                normalize() turns such a stack into the kind + property (load, give, trades, loot)
//   reading      propsOf / propRuns / topProps / hasProp / countProp / propName / propLines / markOf
//   eating       eatProps: the soul and effects of the item eaten
//   crafting     craftProps: a recipe's props / want, and pass-through of a property every ingredient shares
//   look         drawMark: a small mark drawn into the item's own icon (ui.icon, kitchen slushIcon)
// Pure apart from drawMark (a 2d canvas context it is handed); node tests drive it directly.
import { ITEMS, BY_NAME } from './blocks.js';
import { unitsOf, setUnits, mapProps } from './magic/essence.js';
import { HOOKS } from './registry.js';

const sec = (s) => Math.round(s * 20);
export const PROPS = {
  // rotten (Leif 2026-12-01: zombie flesh "of horrendous quality, disgusting, inedible, with evil effects and cause nausea if
  // I eat it"): a quarter of the food, nausea, hunger, likely sickness; the risen drop their meat rotten and cursed
  rotten: { word: 'Rotten', color: '#8a9a4a', glyph: 'ᛢ', group: 'quality', pol: 0, what: 'rotten: nausea, hunger, sickness', foodMul: 0.25, eatFx: [['nausea', 1, sec(15), 1], ['hunger', 2, sec(30), 1], ['poison', 1, sec(5), 0.6, 'sour']] },
  blessed: { word: 'Blessed', color: '#ffe08a', glyph: 'ᛝ', group: 'soul', pol: 1, what: 'holy: lifts shadow and dread', eatFx: [['mend', 1, sec(6), 1]] },
  cursed: { word: 'Cursed', color: '#c04a6a', glyph: 'ᚲ', group: 'soul', pol: -1, what: 'cursed: power, and the dark asks a price', eatFx: [] },
  homegrown: { word: 'Home-grown', color: '#c8d07a', glyph: 'ᛃ', pol: 0, what: 'from your own field; offer it to your sworn (sneak: feast them all)', eatFx: [] },
};
export const PROP_ORDER = Object.keys(PROPS);
const roman = (n) => ['', '', ' II', ' III'][n] || '';

// ---------------------------------------------------------------- reading
// a clean property object (known keys, strength 1..3) or null
export function cleanProps(pr) {
  if (!pr || typeof pr !== 'object') return null;
  const out = {}, groups = new Set();
  for (const k of PROP_ORDER) {
    const v = pr[k]; if (!v) continue;
    const g = PROPS[k].group; if (g && groups.has(g)) continue; if (g) groups.add(g);
    out[k] = Math.max(1, Math.min(3, v | 0 || 1));
  }
  for (const k in pr) if (!PROPS[k] && pr[k] !== undefined && pr[k] !== null && pr[k] !== false) out[k] = pr[k];   // later properties (material, maker...) pass as they are
  return Object.keys(out).length ? out : null;
}
// a pot dish portion's properties from its profile's soul
export const dishProps = (food) => { const s = food?.soul; return s && s.tier > 0 ? (s.pol > 0 ? { blessed: Math.min(3, s.tier) } : s.pol < 0 ? { cursed: Math.min(3, s.tier) } : null) : null; };
const isDishSt = (st) => !!ITEMS[st?.id]?.kitchenFood;
export const propsKey = (pr) => (pr ? JSON.stringify(pr) : '');
// the stack as groups of alike items: [{ pr, n }] (last = top, the one that comes out first)
export function propRuns(st) {
  if (!st || !(st.n > 0)) return [];
  let runs;
  if (isDishSt(st)) runs = Array.isArray(st.dishes) ? st.dishes.filter(u => u && u.n > 0).map(u => ({ pr: dishProps(u.food), n: u.n })) : [{ pr: dishProps(st.food), n: st.n }];
  else runs = unitsOf(st).map(u => ({ pr: u.pr || null, n: u.n }));
  const out = [];
  for (const r of runs) { const l = out[out.length - 1]; if (l && propsKey(l.pr) === propsKey(r.pr)) l.n += r.n; else out.push({ pr: r.pr, n: r.n }); }
  return out;
}
// the properties of the item that comes out next (a run list is reconciled first: something may have used items
// off the top without knowing about runs, as essence.topEss does)
export function topProps(st) {
  if (!st) return null;
  if (isDishSt(st)) return dishProps(st.food);
  if (Array.isArray(st.units)) setUnits(st, unitsOf(st));
  return st.pr || null;
}
export const hasProp = (st, k) => !!topProps(st)?.[k];
export const countProp = (st, k) => propRuns(st).reduce((a, r) => a + (r.pr?.[k] ? r.n : 0), 0);
export const propsOf = topProps;
// are all items alike in their properties?
export function uniformProps(st) { const r = propRuns(st); return r.length <= 1 ? (r[0]?.pr || null) : undefined; }
// words for a property set: 'Blessed', 'Cursed II'
export function propWords(pr) { return PROP_ORDER.filter(k => pr?.[k]).map(k => PROPS[k].word + roman(pr[k])).join(' '); }
// the name: "Blessed Bread" when every item is blessed; the plain kind name for a mixed stack (the tooltip line says
// how many of each)
export function propName(st, d = ITEMS[st?.id]) {
  const base = st?.name || d?.display || d?.name || '?';
  if (st?.name) return base;
  const u = uniformProps(st), w = u ? propWords(u) : '';
  const wd = u?.wood && ITEMS[woodItem(u.wood)];   // all one wood: the wood's own name ("Fir Planks")
  if (wd) return w ? `${w} ${wd.display}` : wd.display;
  return w ? `${w} ${base}` : base;
}
// tooltip lines: "3 Bread (2 blessed)", the one that comes next, what its properties do
export function propLines(st, d = ITEMS[st?.id]) {
  const runs = propRuns(st); if (!runs.some(r => r.pr)) return [];
  const L = [], base = d?.display || d?.name || '?', n = runs.reduce((a, r) => a + r.n, 0);
  if (runs.some(r => r.pr?.wood) && uniformProps(st) === undefined) {   // a stack of look-alike woods: how many of each
    const by = new Map(); for (const r of runs) { const k = r.pr?.wood || ''; by.set(k, (by.get(k) || 0) + r.n); }
    const nm = (k) => (k ? ITEMS[woodItem(k)]?.display || k : base).replace(/ Planks$/, '').toLowerCase();
    L.push({ text: `${n} ${base} (${[...by].map(([k, c]) => `${c} ${nm(k)}`).join(', ')})`, color: '#e8dcc0' });
    const top = runs[runs.length - 1].pr?.wood || '';
    L.push({ text: `  next: ${nm(top)}`, color: '#c8bfa8', dim: true });
    if (!runs.some(r => PROP_ORDER.some(k => r.pr?.[k]))) return L;
  }
  if (runs.length > 1 && runs.some(r => PROP_ORDER.some(k => r.pr?.[k]))) {
    const parts = PROP_ORDER.map(k => { const c = runs.reduce((a, r) => a + (r.pr?.[k] ? r.n : 0), 0); return c ? `${c} ${PROPS[k].word.toLowerCase()}` : ''; }).filter(Boolean);
    L.push({ text: `${n} ${base} (${parts.join(', ')})`, color: '#e8dcc0' });
    const top = runs[runs.length - 1].pr;
    L.push({ text: `  next: ${top ? propWords(top).toLowerCase() : 'plain'}`, color: top ? PROPS[PROP_ORDER.find(k => top[k])]?.color : '#c8bfa8', dim: !top });
  }
  const top = topProps(st);
  for (const k of PROP_ORDER) if (top?.[k]) L.push({ text: `${PROPS[k].glyph} ${PROPS[k].word}${roman(top[k])} — ${PROPS[k].what}`, color: PROPS[k].color });
  if (top?.homegrown && top.field) L.push({ text: `sown and reaped by your own hand in ${top.field}${top.kitchen ? `; made at ${top.kitchen}` : ''}`, kind: 'lore', color: '#b8ae90' });
  return L;
}
// the soul ({ pol, tier }) properties give an item (blessed: holy, cursed: evil), or null
export function soulOfProps(pr) {
  for (const k of PROP_ORDER) if (pr?.[k] && PROPS[k].pol) return { pol: PROPS[k].pol, tier: Math.max(1, Math.min(3, pr[k] | 0 || 1)) };
  return null;
}
// the mark on the icon (the top item's): 'blessed' | 'cursed' | null
export function markOf(st) { const p = topProps(st); return p ? PROP_ORDER.find(k => p[k] && MARKS[k]) || null : null; }

// ---------------------------------------------------------------- old variant ids (aliases)
// item def alias: { of: 'bread', pr: { blessed: 1 } } (src/kitchen/pantry.js). The old ids stay registered (ids are
// positions) and hidden; every stack of one becomes the kind with the property.
export function aliasOf(id) { const a = ITEMS[id]?.alias; if (!a) return null; const to = BY_NAME[a.of]; return to === undefined || to === id ? null : { id: to, pr: a.pr || null }; }
const addProps = (pr, add) => cleanProps({ ...(add || {}), ...(pr || {}) });   // the item's own properties win over the alias's
// turn an old variant stack into its kind with the property, in place (nested containers too); returns the stack
export function normalize(st, depth = 0) {
  if (!st || typeof st !== 'object' || depth > 6) return st;
  const a = aliasOf(st.id);
  if (a) { st.id = a.id; mapProps(st, pr => addProps(pr, a.pr)); }
  if (Array.isArray(st.items)) for (const x of st.items) normalize(x, depth + 1);
  return st;
}
// give(id, n, extra) of an old id: the kind's id and the extras with the property
export function normalizeGive(id, extra) {
  const a = aliasOf(id); if (!a) return null;
  const e = { ...(extra || {}) };
  if (Array.isArray(e.units)) { const t = { id, n: e.units.reduce((s, u) => s + (u.n || 0), 0), ...e }; mapProps(t, pr => addProps(pr, a.pr)); delete t.id; delete t.n; return { id: a.id, extra: t }; }
  e.pr = addProps(e.pr, a.pr); if (!e.pr) delete e.pr;
  return { id: a.id, extra: e };
}
// a fresh stack of an item by name, old variant names included: variantStack('blessed_bread', 2) -> bread, blessed
export function variantStack(name, n = 1) {
  const id = BY_NAME[name]; if (id === undefined) return null;
  return normalize({ id, n });
}
// what an old variant name asks for in a recipe's needs: { id, pr } (pr null: any)
export function needOf(name) { const id = BY_NAME[name]; if (id === undefined) return null; return aliasOf(id) || { id, pr: null }; }
// ---------------------------------------------------------------- look-alike woods (the wood is a property)
// Leif 2026-12-01: "Why dont these wood types stack in the inventory? they should. they look exactly the same".
// Fir planks and spruce planks were two ids with the same picture. The world's own woods (flora families that have
// no classic counterpart) whose planks look the same as a classic wood's are that classic kind with the property
// { wood: 'fir' }: they stack with it, the name says "Fir Planks" while every item is fir, the block placed is the
// item's own wood (the world keeps its fir), and in the crafting grid the item is its own wood again (fir stairs,
// fir sticks). Classic woods (oak, spruce, birch, jungle/kapok, acacia, dark oak/duskwood, mangrove, cherry ...)
// never merge with each other. The pairs are the ones that paint the same tile (test/stacking-looks.test.mjs checks
// the pictures stay alike; when the art makes one different, take it out of this table).
export const WOOD_LOOKS = { fir: 'pine', jacaranda: 'oak', linden: 'birch', palm: 'birch', amberwood: 'acacia', mahogany: 'mangrove' };
export const woodItem = (w) => BY_NAME[w + '_planks'];
// mark the look-alike planks as aliases of their classic kind (run at registration: recipes.js finalizeRecipes)
export function applyWoodLooks() {
  for (const [w, to] of Object.entries(WOOD_LOOKS)) {
    const id = woodItem(w), k = woodItem(to); if (id === undefined || k === undefined || !ITEMS[id]) continue;
    ITEMS[id].alias = { of: to + '_planks', pr: { wood: w } };
  }
}
// the item as it really is (its own wood's id, the wood property dropped): crafting and placing use this
export function realItem(st) {
  const w = st?.pr?.wood; if (!w) return st;
  const id = woodItem(w); if (id === undefined) return st;
  const { wood: _w, ...rest } = st.pr, out = { ...st, id };
  if (Object.keys(rest).length) out.pr = rest; else delete out.pr;
  return out;
}
// placing a planks item of a look-alike wood sets its own wood's block (main.js HOOKS.place)
HOOKS.place.unshift((game, o) => { const w = o?.stack && topProps(o.stack)?.wood; if (!w || o.place !== o.stack.id) return; const id = woodItem(w); return id !== undefined && ITEMS[id]?.isBlock ? id : undefined; });

// does this property set have everything `want` asks for (strength at least)?
export function meetsProps(pr, want) { if (!want) return true; for (const k in want) if (!((pr?.[k] | 0) >= (want[k] | 0 || 1))) return false; return true; }

// ---------------------------------------------------------------- eating
// p: the player; pr: the properties of the item eaten; applySoul from src/kitchen/powers.js (passed in: no import cycle)
export function eatProps(p, pr, applySoul, game = null, rng = Math.random) {
  if (!p || !pr) return null;
  for (const k of PROP_ORDER) if (pr[k] && PROPS[k]) for (const [fx, lvl, ticks, ch, kind] of PROPS[k].eatFx || []) if (rng() < ch) p.fx?.add?.(fx, lvl, ticks, kind);
  const soul = soulOfProps(pr);
  return soul && applySoul ? applySoul(p, soul, game) : soul;
}

// does eating this item do anything beyond plain food (a soul or an effect)?
export const eatsProps = (pr) => !!pr && PROP_ORDER.some(k => pr[k] && (PROPS[k].pol || PROPS[k].eatFx?.length));
// the share of its food an item with these properties gives (rotten: a quarter)
export function foodMulOf(pr) { let m = 1; if (pr) for (const k of PROP_ORDER) if (pr[k] && PROPS[k].foodMul !== undefined) m *= PROPS[k].foodMul; return m; }

// ---------------------------------------------------------------- crafting
// the properties of a crafted stack: the recipe's own (r.props), else a property every ingredient shares (stackable
// outputs only). r.want: { itemName: props } an ingredient of that kind must carry. -> { ok, pr }
export function craftProps(r, units, outId) {
  const us = (units || []).filter(Boolean);
  if (r?.want) for (const [name, want] of Object.entries(r.want)) {
    const id = BY_NAME[name]; if (id === undefined) continue;
    if (!us.some(u => u.id === id && meetsProps(u.pr, want))) return { ok: false, pr: null };
  }
  if (r?.props) return { ok: true, pr: cleanProps(r.props) };
  if ((ITEMS[outId]?.maxStack || 64) <= 1 || !us.length) return { ok: true, pr: null };
  const k0 = propsKey(us[0].pr || null);
  return { ok: true, pr: k0 && us.every(u => propsKey(u.pr || null) === k0) ? cleanProps(us[0].pr) : null };
}

// ---------------------------------------------------------------- look
// a small mark in the top-right corner of a 32 px icon, drawn over the item's own picture (same look, still bread):
// blessed a pale gold four-point sparkle and a faint warm glow; cursed a violet-black wisp and a faint shadow
export const MARKS = {
  blessed: { wash: 'rgba(255,228,150,0.16)', px: [[26, 2, '#fff8d8'], [26, 4, '#fff8d8'], [24, 4, '#f0c850'], [28, 4, '#f0c850'], [26, 6, '#f0c850'], [26, 0, '#d8a830'], [22, 4, '#d8a830'], [30, 4, '#d8a830'], [26, 8, '#d8a830']] },
  rotten: { wash: 'rgba(70,90,20,0.28)', px: [[2, 24, '#6a7a2a'], [4, 26, '#8a9a3a'], [6, 22, '#4a5a1a'], [2, 28, '#3a4a12'], [8, 26, '#6a7a2a'], [4, 22, '#a8b84a']] },
  cursed: { wash: 'rgba(40,8,50,0.2)', px: [[28, 0, '#8a3aa0'], [26, 2, '#6a2a7a'], [28, 2, '#2a0a30'], [24, 4, '#6a2a7a'], [26, 4, '#2a0a30'], [26, 6, '#8a3aa0'], [28, 6, '#6a2a7a'], [30, 4, '#4a1a58']] },
};
export function drawMark(g, mark, size = 32) {
  const m = MARKS[mark]; if (!g || !m) return;
  const s = size / 32;
  g.save();
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = m.wash; g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = 'source-over';
  for (const [x, y, c] of m.px) { g.fillStyle = c; g.fillRect(x * s, y * s, 2 * s, 2 * s); }
  g.restore();
}

// ---------------------------------------------------------------- deep properties (Rust: core/src/loregen.rs)
// A second, procedural layer riding on stack.dp (array of small ids 0..55): provenance, scars, tempers, blessings,
// curses, school affinities and oddities. Folding happens in WASM; the result is per-axis multipliers used by combat,
// crafting, enchanting, trade and villager code. Needs `await core.ready()`; every function returns a neutral result
// otherwise so callers never branch. Names live here (presentation); numbers live in Rust.
import { rawExports } from './core/core.js';
export const DEEP_CATS = ['provenance', 'scar', 'temper', 'blessing', 'curse', 'affinity', 'oddity'];
export const DEEP_NAMES = [
  'War-forged', 'Royal-made', 'Grave-wrought', "Pilgrim's", 'Smuggled', 'Heirloom', 'Tribute', 'Salvaged',
  'Cracked', 'Charred', 'Bloodstained', 'Rust-eaten', 'Frostbitten', 'Gnawed', 'Soot-black', 'Notched',
  'Keen', 'Stout', 'Supple', 'Hard-tempered', 'Quicksilver', 'Heavy', 'Balanced', 'Hungering',
  'Hallowed', 'Dawn-kissed', 'Oathbound', 'Gentle-handed', 'Hearth-warm', "Saint's-marked", 'Lucky', 'Pilgrim-borne',
  'Hungering-dark', 'Whispering', 'Widow-made', 'Rotten-hearted', "Betrayer's", 'Cold-gripped', 'Blood-indebted', 'Hollow',
  'Bone-kin', 'Blood-kin', 'Hex-kin', 'Umbral-kin', 'Pyre-kin', 'Rime-kin', 'Verdant-kin', 'Void-kin',
  'Weeping', 'Silvered', 'Warm-to-touch', 'Humming', 'Ash-sweet', 'Sleepless', 'Feather-light', 'Grave-heavy'];
export const DEEP_AXES = ['damage', 'defence', 'craft', 'enchantCapacity', 'tradeValue', 'villagerRegard', 'durability'];
export const DEEP_CONTEXT = { combat: 0, craft: 1, enchant: 2, trade: 3, villager: 4 };
export const deepCat = (id) => DEEP_CATS[id >> 3];
export const deepName = (id) => DEEP_NAMES[id] || '?';
export const isDeepBlessing = (id) => id >= 24 && id < 32;
export const isDeepCurse = (id) => id >= 32 && id < 40;
const NEUTRAL = Object.freeze({ mul: Object.freeze({ damage: 1, defence: 1, craft: 1, enchantCapacity: 1, tradeValue: 1, villagerRegard: 1, durability: 1 }), enchantBonus: 0, score: 1 });
const rdLore = (n) => { const x = rawExports(); return new Float32Array(x.memory.buffer, x.lore_out(), n).slice(); };
/** fold a stack's (or id list's) deep properties; `school` 0..7 amplifies a matching affinity */
export function foldDeep(stackOrIds, { school = 255, context = 'combat' } = {}) {
  const ids = Array.isArray(stackOrIds) ? stackOrIds : stackOrIds?.dp;
  const x = rawExports();
  if (!ids?.length || !x?.lore_props_fold) return NEUTRAL;
  const n = Math.min(64, ids.length), p = new Uint8Array(x.memory.buffer, x.lore_in(), n); p.set(ids.slice(0, n));
  x.lore_props_fold(n, school, DEEP_CONTEXT[context] ?? 0);
  const o = rdLore(9), mul = {}; DEEP_AXES.forEach((k, i) => { mul[k] = +o[i].toFixed(4); });
  return { mul, enchantBonus: +o[7].toFixed(4), score: +o[8].toFixed(4) };
}
/** roll a coherent loot property set: align -1 (dark) .. 1 (holy), wear 0..1 (chance of a scar) */
export function rollDeep(worldSeed, itemSeed, { align = 0, wear = 0.3 } = {}) {
  const x = rawExports(); if (!x?.lore_props_roll) return [];
  const n = x.lore_props_roll(worldSeed >>> 0, itemSeed >>> 0, align, wear);
  return Array.from(rdLore(1 + n).subarray(1));
}
export const attachDeep = (stack, ids) => { if (stack && ids?.length) stack.dp = ids.slice(0, 6); return stack; };
export const deepWords = (stackOrIds) => (Array.isArray(stackOrIds) ? stackOrIds : stackOrIds?.dp || []).map(deepName).join(' ');
/** price a trade value through the deep trade axis; villager regard scales how willing a villager is to deal */
export const deepPrice = (base, stackOrIds, villagerMood = 0) => { const f = foldDeep(stackOrIds, { context: 'trade' }); return Math.max(1, Math.round(base * f.mul.tradeValue * (1 + 0.1 * villagerMood * (f.mul.villagerRegard - 1)))); };
