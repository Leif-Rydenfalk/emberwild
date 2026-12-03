// What stacks with what (Leif 2026-11-27: "most things should stack; that's why we have the bundle system: to let
// more things stack, similar things that make sense").
//  1. Bundle families: a bundle holds ONE family, fixed by its first thing. Beds, blocks, tools, armour and things
//     without a family never go in. familyOf / bundleFamily / bundleAccepts are the single source of the rule
//     (ui.js and the parity bundle code both ask here).
//  2. Stack sizes: things that were unstackable without a classic reason stack: pot meals, stews and soups (16, and
//     different recipes of the same dish stack too, one profile per portion in stack.dishes), flasks of the same kind
//     (16), buckets of the same content (16). Tools, weapons, armour, books, charts, vehicles stay 1.
import { ITEMS, BY_NAME as BY_NAME_REF } from './blocks.js';
import { CATEGORIES as BOOK_CATEGORIES } from './magic/books.js';
import { statDef } from './matstats.js';
import { identityRarity } from './magic/identity.js';
import { forgeRarity } from './magic/forge.js';
import { stageOf, CLOCK } from './magic/freshness.js';   // how warm and fresh food is (baskets keep the warmest on top)
import { unitsOf } from './magic/essence.js';   // what a stack really plays (material variance, essence power): quality reads this   // the aura builder's book kinds (stack.book = { cat, r, q, pages })

// ---------------------------------------------------------------- 1. families
export const FAMILIES = ['arrows', 'flasks', 'coins', 'keys', 'maps', 'scraps', 'food', 'papers', 'books', 'flowers', 'seeds', 'ores', 'ingots', 'gems', 'dyes', 'fibres', 'mushrooms', 'berries'];
export const FAMILY_GLYPH = { arrows: '➶', flasks: '⚗', coins: '◎', keys: '⚷', maps: '▧', scraps: '☠', food: '◆', papers: '▭', books: '▤', flowers: '✿', seeds: '∴', ores: '◆', ingots: '▬', gems: '◇', dyes: '◉', fibres: '≈', mushrooms: '♠', berries: '●' };
const cache = new Map();
export function familyOf(id) {
  if (cache.has(id)) return cache.get(id);
  const d = ITEMS[id], n = d?.name || '';
  let f = null;
  if (!d || d.durability || d.armor || d.vehicle || d.bundle || n === 'gathered_bundle' || d.bed || /bed$|_bed_/.test(n) || d.ui || d.decor) f = null;
  else if (!d.isBlock && (d.ammo === 'arrow' || /(^|_)arrow$/.test(n))) f = 'arrows';                   // a quiver
  else if (!d.isBlock && (d.potion !== undefined || d.elixir || /^glass_flask$|_bottle$/.test(n))) f = 'flasks';   // a flask rack
  else if (!d.isBlock && /coin$/.test(n) && !/^disc_/.test(n)) f = 'coins';                              // a purse
  else if (!d.isBlock && /(^|_)key$/.test(n)) f = 'keys';                                                 // a key ring
  else if (!d.isBlock && /chart$|^map$|_map$/.test(n) && !/^tome_/.test(n)) f = 'maps';                   // a map case
  else if (!d.isBlock && /^bone$|_scrap$|^scrap|rotten_flesh|^shard_of|^fragment/.test(n)) f = 'scraps';  // a scrap sack
  else if (!d.isBlock && (d.food || d.kitchenFood) && !d.elixir && d.potion === undefined) f = 'food';   // baskets (Leif: "food grouped together like books")
  else if (!d.isBlock && (d.paper || /^(paper|scroll|note|letter|sketch|map_fragment|faded_letter|parchment|page)$/.test(n))) f = 'papers';   // gather into folios
  else if (!d.isBlock && !d.bookStack && !d.folio && (d.bookKind || d.book || /^tome_/.test(n) || /(^|_)(book|tome|codex|grimoire|manual|almanac|bestiary)(_of_|$)/.test(n))) f = 'books';   // every kind of book: book stacks only (Leif 2026-11-30: "book of works and all books should be able to be put in book stacks": book_of_works, law_book ...)
  else if (/seed|sapling|propagule/.test(n)) f = 'seeds';
  else if (/mushroom|fungus/.test(n)) f = 'mushrooms';
  else if (d.flower || /flower|tulip|rose|poppy|daisy|orchid|allium|lily|petal|blossom|bluet|cornflower|dandelion/.test(n)) f = 'flowers';
  else if (/_dye$|^ink_sac$|pigment/.test(n)) f = 'dyes';
  else if ((/_ore$|^raw_|_raw$|^coal$|^charcoal$/.test(n)) && !/_block$/.test(n)) f = 'ores';   // ore, raw metal, coal; never a raw metal block
  else if (/ingot|nugget/.test(n)) f = 'ingots';
  else if (/gem|diamond|emerald|azurite|skycrystal|quartz|amethyst|shard$|crystal$/.test(n) && !d.isBlock) f = 'gems';
  else if (/^string$|feather|leather|hide|wool_tuft|thread|fibre|fiber/.test(n) && !d.isBlock) f = 'fibres';
  else if (/berr(y|ies)|cherr|grape/.test(n) && d.food) f = 'berries';
  cache.set(id, f);
  return f;
}
export const isBundleItem = (d) => !!d && (d.name === 'gathered_bundle' || !!d.bundle);
export const isBookStack = (x) => !!ITEMS[x?.id ?? x]?.bookStack;
export const isFolio = (x) => !!ITEMS[x?.id ?? x]?.folio;
export const isBasket = (x) => !!ITEMS[x?.id ?? x]?.basket;
export const isCrate = (x) => !!ITEMS[x?.id ?? x]?.crate;
export const CRATE_SLOTS = 64;   // baskets per provision crate (Leif: every container holds 64)
// room left in a container, counted the way it fills: books and food one by one, a crate by its baskets
export const capacityOf = (b) => (isCrate(b) ? CRATE_SLOTS : ITEMS[b?.id]?.cap ?? CAPACITY);   // what the tooltip says it holds
export function roomIn(b) {
  if (isCrate(b)) return CRATE_SLOTS - (b.items || []).reduce((t, x) => t + (x?.n || 0), 0);
  return (ITEMS[b?.id]?.cap ?? CAPACITY) - leafCount(b);
}
// Containers nest (Leif: "papers and scripts forming books forming book piles forming bookshelves"): a folio holds
// papers; a book stack holds books and folios; a bundle holds one other family; a placed bookshelf holds book
// stacks and books. Every leaf keeps its full data; counts roll up through leafCount; at most DEPTH levels; no cycles.
export const DEPTH = 4;
export const leafCount = (s) => (!s ? 0 : Array.isArray(s.items) ? s.items.reduce((t, x) => t + leafCount(x), 0) : s.n || 0);
export const depthOf = (s) => (!s || !Array.isArray(s.items) ? 0 : 1 + s.items.reduce((m, x) => Math.max(m, depthOf(x)), 0));
const holds = (a, b) => a === b || (Array.isArray(a?.items) && a.items.some(x => holds(x, b)));
// what a container of this kind takes (by the child's family, or the child being a container of a lower level)
function kindAccepts(b, st) {
  const f = familyOf(st.id);
  if (isFolio(b)) return f === 'papers';
  if (isBasket(b)) return f === 'food' || ITEMS[st.id]?.holds === 'food';   // a basket also takes a food bunch (the upgrade)
  const holds = ITEMS[b.id]?.holds; if (holds) return f === holds;            // the family containers (quiver, pouch, rack, ...)
  if (isCrate(b)) return isBasket(st);
  if (isBookStack(b)) return f === 'books' || isFolio(st);
  if (isBundleItem(ITEMS[st.id])) return false;   // bundles never nest in bundles
  return !!f && !['books', 'papers', 'food', 'arrows', 'flasks', 'coins', 'keys', 'maps', 'scraps'].includes(f);   // those have containers of their own
}
// the container a family gathers in: books in a book stack, everything else in a bundle
// the container things of a family are pressed into (a free one: no crafting); families without their own use a bundle
export const FAMILY_CONTAINER = { books: 'book_stack', papers: 'folio', food: 'food_bunch', arrows: 'quiver', seeds: 'seed_pouch', flowers: 'bouquet', ores: 'ore_sack', gems: 'gem_pouch', flasks: 'flask_rack', coins: 'purse', keys: 'key_ring', scraps: 'scrap_sack', maps: 'map_case' };
export const containerFor = (fam) => BY_NAME_REF[FAMILY_CONTAINER[fam]] ?? BY_NAME_REF.gathered_bundle;
// containers that count their things one by one (each keeps all its data) rather than by classic bundle weight
export const counted = (b) => { const d = ITEMS[b?.id]; return !!d && (d.bookStack || d.basket || d.crate || !!d.holds); };
export const CAPACITY = 64;   // things per bundle, books per book stack
// the family a bundle holds: its first thing's (null when empty)
export function bundleFamily(b) { const first = (b?.items || []).find(x => x && x.n > 0); return first ? familyOf(first.id) : null; }
// may this stack go into this bundle?
export function bundleAccepts(b, st) {
  if (!b || !st || holds(st, b)) return false;   // never into itself (no cycles)
  if (!kindAccepts(b, st)) return false;
  if (depthOf(st) + 1 > DEPTH - 1) return false;   // the tree stays shallow enough to read (a shelf is the last level)
  const f = familyOf(st.id);
  if (st.ench && f !== 'books') return false;     // enchanted books are books; other enchanted things stay out
  if (isBookStack(b) || isFolio(b) || isBasket(b) || isCrate(b) || ITEMS[b.id]?.holds) return true;  // their kinds are the family rule
  const bf = bundleFamily(b); return !bf || bf === f;
}
// a bundle from an older save that holds several families: keep the family most of its things belong to, hand the
// rest back (caller gives them to the inventory or drops them). Returns the stacks taken out.
export function splitMixed(b) {
  const items = (b?.items || []).filter(x => x && x.n > 0); if (!items.length) return [];
  if (isBookStack(b) || isFolio(b) || isBasket(b) || isCrate(b) || ITEMS[b.id]?.holds) { b.items = items.filter(x => kindAccepts(b, x)); return items.filter(x => !kindAccepts(b, x)); }
  // a plain bundle: things that belong in a container of their own (food, books, papers) and no-family things leave
  const by = new Map(); for (const x of items) { const f = kindAccepts(b, x) ? familyOf(x.id) : '-'; by.set(f, (by.get(f) || 0) + x.n); }
  if (by.size === 1 && !by.has('-')) { b.items = items; return []; }
  const keep = [...by].filter(([f]) => f !== '-').sort((a, c) => c[1] - a[1])[0]?.[0];
  const stays = (x) => kindAccepts(b, x) && familyOf(x.id) === keep;
  b.items = items.filter(stays);
  return items.filter(x => !stays(x));
}

// ---------------------------------------------------------------- 2. stack sizes
// Leif 2026-11-27: "make all stacks ... be 64. All of the stacks and types of stacks should be 64." Every item that
// is not an individual stacks to 64: food and dishes, flasks, buckets, eggs, snowballs, pearls, signs, banners, beds...
// Individuals stay single: tools, weapons and armour (durability), vehicles, containers, books, maps, music discs,
// saddles and bardings, the spyglass.
export function applyStackPolicy() {
  let changed = 0;
  for (const id in ITEMS) {
    const d = ITEMS[id]; if (!d || (d.maxStack || 64) >= 64) continue;
    const n = d.name || '';
    if (d.durability || d.armor || d.vehicle || d.bundle || d.disc !== undefined || d.barding || /^saddle$|spyglass/.test(n)) continue;
    const f = familyOf(+id); if (f === 'books' || f === 'maps') continue;
    d.maxStack = 64; changed++;
  }
  return changed;
}
applyStackPolicy();

// dishes of the same kind stack whatever their recipe: each portion keeps its own profile. stack.dishes is a run list
// [{ food, n }] (last run = top, eaten / taken first); stack.food always mirrors the top so every reader sees the
// portion that comes next. A stack whose portions are all alike has no run list.
const fKey = (f) => (f ? JSON.stringify(f) : '');
export const isDish = (id) => !!ITEMS[id]?.kitchenFood;
export function dishRuns(st) {
  const n = Math.max(0, st?.n | 0); if (!n) return [];
  if (!Array.isArray(st.dishes)) return [{ food: st.food ?? null, n }];
  const r = st.dishes.filter(u => u && u.n > 0).map(u => ({ food: u.food ?? null, n: u.n | 0 }));
  let sum = r.reduce((a, u) => a + u.n, 0);
  while (sum > n && r.length) { const t = r[r.length - 1], k = Math.min(t.n, sum - n); t.n -= k; sum -= k; if (!t.n) r.pop(); }
  if (sum < n) r.push({ food: r.length ? r[r.length - 1].food : st.food ?? null, n: n - sum });
  return r;
}
export function setDishRuns(st, runs) {
  const r = [];
  for (const u of runs) { if (!(u.n > 0)) continue; const l = r[r.length - 1]; if (l && fKey(l.food) === fKey(u.food)) l.n += u.n; else r.push({ food: u.food, n: u.n }); }
  if (r.length <= 1) delete st.dishes; else st.dishes = r;
  const top = r[r.length - 1]?.food; if (top) st.food = top; else delete st.food;
  return st;
}
// bring the run list in line with the count (after something ate or took portions without knowing about runs)
export function reconcileDish(st) { if (st && Array.isArray(st.dishes)) setDishRuns(st, dishRuns(st)); return st; }
// may dish b join dish a (same kind; recipes may differ; every other field equal)?
export function dishJoins(a, b) {
  if (!a || !b || a.id !== b.id || !isDish(a.id)) return false;
  const { n: _a, food: _f, dishes: _d, ...x } = a, { n: _b, food: _g, dishes: _e, ...y } = b;
  return JSON.stringify(x) === JSON.stringify(y);
}
// move the top k portions of src onto dst (both counts are updated)
export function joinDish(dst, src, k) {
  k = Math.max(0, Math.min(k | 0, src.n | 0)); if (!k) return 0;
  const from = dishRuns(src), moved = [];
  let left = k; while (left > 0 && from.length) { const t = from[from.length - 1], m = Math.min(t.n, left); moved.unshift({ food: t.food, n: m }); t.n -= m; left -= m; if (!t.n) from.pop(); }
  setDishRuns(dst, [...dishRuns(dst), ...moved]); dst.n += k;
  src.n -= k; setDishRuns(src, from);
  return k;
}
// take the top k portions of st as a new stack (st keeps the rest)
export function splitDish(st, k) {
  const out = { ...st, n: 0 }; delete out.dishes; delete out.food;
  joinDish(out, st, k);
  return out;
}

// ---------------------------------------------------------------- 3. books (Leif: categories, rarity, quality)
// The aura/enchanting builder owns what a book is; here only how it is read for showing and sorting. Tolerant
// readers: a book's own record (st.book) first, then plain fields, then what its kind implies.
export const BOOK_CATS = ['empty', ...Object.keys(BOOK_CATEGORIES), 'written', 'enchanted', 'other'];
export const CAT_COLOR = { empty: '#c8b89a', written: '#5a7a3a', enchanted: '#6a3aa8', other: '#4a5a7a', ...Object.fromEntries(Object.entries(BOOK_CATEGORIES).map(([k, c]) => [k, c.color])) };
export const RARITY_COLOR = ['#9a9a9a', '#6ad06a', '#4aa8ff', '#c070ff', '#ffb347'];
const RARITY_NAMES = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };
// stack.book = { cat, r: 0..3 (common, uncommon, rare, legendary), q: 0..3 } (src/magic/books.js); classic books by kind
export function bookMeta(st) {
  const d = ITEMS[st?.id] || {}, b = st?.book || {};
  let cat = b.cat ?? st?.cat ?? d.bookKind;
  if (!BOOK_CATS.includes(cat)) cat = d.name === 'book' ? 'empty' : d.name === 'enchanted_book' || st?.ench ? 'enchanted' : /written|quill/.test(d.name || '') ? 'written' : 'other';
  let r = b.r ?? b.rarity ?? st?.rarity;
  if (typeof r === 'string') r = RARITY_NAMES[r] ?? 0;
  else if (typeof r === 'number' && (b.r !== undefined)) r = [0, 1, 2, 4][Math.max(0, Math.min(3, r | 0))];   // the book record's 4 steps -> the 5 colours
  if (typeof r !== 'number') r = st?.ench ? Math.min(4, Object.values(st.ench).reduce((a, v) => a + (v | 0), 0) >> 1) : 0;
  let q = b.q ?? b.quality ?? st?.quality ?? 0; if (typeof q !== 'number') q = 0;
  return { cat, rarity: Math.max(0, Math.min(4, r | 0)), quality: Math.max(0, Math.min(3, q | 0)) };
}
// inside a book stack: by category, then rarest first, then best first (stable otherwise)
export function sortBooks(items) {
  const key = (s) => { const m = bookMeta(s); return [BOOK_CATS.indexOf(m.cat), -m.rarity, -m.quality]; };
  return items.map((s, i) => [key(s), i, s]).sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1] || a[0][2] - b[0][2] || a[1] - b[1]).map(x => x[2]);
}

// ---------------------------------------------------------------- 4. rarity and quality of any item (Leif: "you
// should know if it's a good item"): one 0..4 rarity (common, uncommon, rare, epic, legendary) and one 0..3
// quality (worn, fair, fine, masterwork) for every stack, read from what it carries
export const RARITY_NAMES5 = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export const QUALITY_NAMES = ['worn', 'fair', 'fine', 'masterwork'];
export function itemRarity(st) {
  if (!st) return 0;
  if (familyOf(st.id) === 'books' && (st.book || st.ench)) return bookMeta(st).rarity;
  if (typeof st.rarity === 'number') return Math.max(0, Math.min(4, st.rarity | 0));
  let r = 0;
  if (st.ench) { const lv = Object.values(st.ench).reduce((a, v) => a + (v | 0), 0); r = lv >= 8 ? 4 : lv >= 5 ? 3 : lv >= 3 ? 2 : 1; }
  const q = itemQuality(st); if (q === 3) r = Math.max(r, 1);
  if ((st.ess?.p || 0) >= 0.5) r = Math.max(r, 2); else if ((st.ess?.p || 0) >= 0.25) r = Math.max(r, 1);
  if (st.ess?.i) r = Math.max(r, identityRarity(st.ess.i));   // a found thing's trait (src/magic/identity.js)
  if (st.ess?.fg || st.ess?.L) r = Math.max(r, forgeRarity(st.ess));   // forge metal and what it became (src/magic/forge.js)
  return r;
}
// null when the stack carries nothing that says how good it is
export function itemQuality(st) {
  if (!st) return null;
  if (familyOf(st.id) === 'books' && st.book) return bookMeta(st).quality;
  if (typeof st.quality === 'number') return Math.max(0, Math.min(3, st.quality | 0));
  // gear: how its played numbers stand against the classic thing of its kind (only what really plays counts)
  const d = ITEMS[st.id], v = d && (d.durability || d.damage || d.speed) ? statDef(st) : null;
  if (v && v !== d) {
    const rs = [['durability'], ['damage'], ['speed']].filter(([k]) => d[k] > 0).map(([k]) => v[k] / d[k]);
    if (rs.length) { const m = rs.reduce((a, x) => a + x, 0) / rs.length; if (Math.abs(m - 1) > 0.004) return m >= 1.06 ? 3 : m >= 1.02 ? 2 : m >= 0.98 ? 1 : 0; }
  }
  const q = st.ess?.q ?? st.food?.quality; if (typeof q === 'number') return q >= 0.08 ? 3 : q >= 0.04 ? 2 : q >= 0.01 ? 1 : 0;
  return null;
}
// a container's things: how many carry a quality, the average and the best, and how they spread over the 4 steps
export function qualitySummary(st) {
  const dist = [0, 0, 0, 0]; let n = 0, sum = 0, best = -1, rare = 0;
  const walk = (s) => { if (!s) return; if (Array.isArray(s.items)) { s.items.forEach(walk); return; } const q = itemQuality(s), c = s.n || 1; rare = Math.max(rare, itemRarity(s)); if (q === null) return; dist[q] += c; n += c; sum += q * c; best = Math.max(best, q); };
  walk(st);
  return { n, avg: n ? sum / n : null, best: n ? best : null, dist, rare };
}

// a basket keeps its warmest, freshest food on top (it comes out and is eaten first, while the bonus lasts)
export function sortFood(items, ageOf) {
  return items.map((s, i) => [ageOf(s), i, s]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
// how warm or fresh a food stack is (food never spoils): 3 still steaming, 2 warm, 1 fresh, 0 plain (its best item)
export function foodWarmth(st, now = CLOCK.now) {
  if (!st) return 0;
  const runs = Array.isArray(st.units) ? unitsOf(st) : [{ fr: st.fr }];
  return runs.reduce((m, u) => Math.max(m, u.fr ? 3 - stageOf(st.id, u.fr, now).stage : 0), 0);
}
export const foodAge = (st, now) => 3 - foodWarmth(st, now);   // (older readers: higher = less of a bonus)
export const sortBasket = (b, now) => { if (b?.items) b.items = sortFood(b.items, (s) => foodWarmth(s, now)); return b; };   // the warmest on top: eaten while it lasts

// containers pressed together for free (bundles, book stacks, folios, the family containers) are wrappings, not
// items: they appear when things are grouped and go when the last thing leaves. Crafted ones (baskets, crates, dyed
// bundles) are real items: they stay when emptied and count like any item.
export function freeContainer(id) {
  const d = ITEMS[id?.id ?? id]; if (!d) return false;
  return d.name === 'gathered_bundle' || !!d.bookStack || !!d.folio || !!d.holds;
}
