// Books (Leif: "many different kinds of books, different rarity, different categories, different quality; empty
// books you need to fill with knowledge at an enchanting table"). Content side: the kinds, the rolls, what reading
// one teaches. Pure (no document, no three.js); src/content/books.js registers the items, aura.js wires the
// table, loot and librarians.
//
// A book is an individual (maxStack 1): stack.book = { v, cat, r: rarity 0..3, q: quality 0..3, pages: [keys], fam? }.
// Reading it (use) teaches its pages: the knowledge-gated tooltips open from reading instead of trying everything
// (a bestiary page shows that creature's numbers, herbalism a plant's effects, a tome the names of its enchantments).
// Classic enchanted books are untouched (classic numbers); the 'enchant' tomes here only teach names.
import { ITEMS, BY_NAME as B } from '../blocks.js';
import { hash3 } from '../noise.js';
import { ASPECT_KEYS } from './aspects.js';

export const BOOK_ITEM0 = 2028;
export const RARITY = ['common', 'uncommon', 'rare', 'legendary'];
export const QUALITY = ['worn', 'fair', 'fine', 'masterwork'];
export const RARITY_GLYPH = ['᛫', '᛫᛫', '᛫᛫᛫', 'ᛝ'], QUALITY_GLYPH = ['ᚢ', 'ᚨ', 'ᛟ', 'ᛞ'];
// categories: item name, display, colour, what the table needs to write it
export const CATEGORIES = {
  enchant:   { item: 'tome_enchant', display: 'Tome of Enchantment', color: '#7a3ac8', needs: c => c.shelves >= 1 },
  lore:      { item: 'tome_lore', display: 'Book of Lore', color: '#8a5a2a', needs: c => c.shelves >= 3 || (c.asp.lore || 0) >= 0.2 },
  recipes:   { item: 'tome_recipes', display: 'Book of Craft', color: '#6a6a3a', needs: () => true },
  charts:    { item: 'tome_charts', display: 'Book of Charts', color: '#2a6a8a', needs: c => c.shelves >= 6 || (c.asp.sight || 0) >= 0.2 },
  bestiary:  { item: 'tome_bestiary', display: 'Bestiary', color: '#6a1a1a', needs: c => (c.dark || 0) >= 0.15 || c.shelves >= 10 },
  herbalism: { item: 'tome_herbalism', display: 'Herbal', color: '#3a8a3a', needs: c => (c.asp.life || 0) >= 0.15 },
  alchemy:   { item: 'tome_alchemy', display: 'Book of Alchemy', color: '#a03a8a', needs: c => (c.asp.cleanse || 0) >= 0.1 || (c.asp.lore || 0) >= 0.3 || c.flasks > 0 },
  aspects:   { item: 'tome_aspects', display: 'Book of Aspects', color: '#c8a8ff', needs: c => (c.mag || 0) >= 0.4 || (c.power || 0) >= 0.3 },
};
export const CAT_KEYS = Object.keys(CATEGORIES);
CAT_KEYS.forEach((k, i) => { CATEGORIES[k].id = BOOK_ITEM0 + i; });
// enchantment families (what an 'enchant' tome teaches)
export const FAMILIES = {
  blades: ['keen', 'gravebane', 'chitinbane', 'thrust', 'flamebrand', 'spoils', 'widearc'],
  tools: ['swiftdig', 'gentlehand', 'bounty', 'endurance'],
  bows: ['power', 'recoil', 'flame', 'boundless', 'triadshot', 'skewer', 'quickdraw'],
  armour: ['warding', 'emberward', 'blastward', 'shaftward', 'featherstep', 'gills', 'tidehand', 'bramblehide', 'tidestride'],
  waters: ['deepluck', 'lurecall', 'homing', 'undertow', 'stormcall', 'harpoon'],
  old: ['rekindle', 'rimewalk', 'soulstride', 'hushstep', 'clinging', 'fading'],
};
// pools of page keys per category; providers can be swapped in (aura.js sets the creature list on the main thread)
const POOLS = {
  enchant: fam => FAMILIES[fam] || FAMILIES.blades,
  lore: () => ['first_dawn', 'the_unlit', 'the_hush', 'the_keepers', 'the_triad', 'ember_realm', 'the_void', 'the_greying', 'hearthfolk', 'old_roads', 'deep_city', 'sanctums'],
  recipes: () => Object.values(ITEMS).filter(d => d && (d.tool || d.armor || d.ui || /lantern|bed|anvil|kiln|stand|table|athanor/.test(d.name)) && !d.hidden).map(d => d.id).slice(0, 400),
  charts: () => ['sanctum', 'deep_city', 'castle', 'manor', 'tomb', 'jungle_shrine', 'citadel', 'shipwreck', 'trail_ruin', 'raider_camp', 'plague_pit', 'battlefield', 'colossal_cavern', 'crystal_network'],
  bestiary: () => [],
  herbalism: () => Object.values(ITEMS).filter(d => d && (d.flower || d.food && /berry|apple|mushroom|cap|root|leaf|herb|sage|carrot|potato|beet|wheat|melon|pumpkin/.test(d.name) || /mushroom|_cap$|toadstool|chanterelle|sage|berry_bush/.test(d.name))).map(d => d.id),
  alchemy: () => ['swift', 'slow', 'haste', 'might', 'ward', 'leap', 'mend', 'decay', 'glow', 'night_sight', 'water_breath', 'fire_ward', 'invis', 'poison', 'weakness', 'slow_fall', 'levitation', 'luck', 'absorption', 'heal', 'harm'],
  aspects: () => ASPECT_KEYS,
};
export function setPool(cat, fn) { POOLS[cat] = fn; }
export const poolOf = (cat, fam) => (POOLS[cat]?.(fam) || []).slice();

// ---- the table: what it can write here (field at the table, the classic shelf count, the base's power)
export function tableCategories({ field = null, shelves = 0, power = 0, flasks = 0 } = {}) {
  const c = { asp: field?.asp || {}, dark: field?.dark || 0, mag: field?.mag || 0, power: Math.max(power, field?.power || 0), shelves, flasks };
  return CAT_KEYS.filter(k => CATEGORIES[k].needs(c));
}
// rarity and quality from process power P (0 = a plain table: mostly common and fair, never legendary)
export function rollRarity(P, u) {
  const w = [1, 0.25 + 0.6 * P, 0.04 + 0.45 * P, P > 0.2 ? 0.12 * P * P : 0];
  let t = w.reduce((a, b) => a + b, 0), x = u * t;
  for (let i = 0; i < 4; i++) { x -= w[i]; if (x < 0) return i; }
  return 3;
}
export function rollQuality(P, u) { return Math.max(0, Math.min(3, Math.floor(u * 2 + P * 2.2 + (u > 0.97 ? 1 : 0)))); }
export const PAGES = [2, 4, 7, 12], QF = [0.6, 0.8, 1, 1.3];
export const pageCount = (r, q) => Math.max(1, Math.round(PAGES[r] * QF[q]));
// a written book of category `cat` (seeded): the record and the stack
export function makeBook(cat, P = 0, seed = 0, o = {}) {
  const C = CATEGORIES[cat]; if (!C) return null;
  const h = k => hash3(seed | 0, k, cat.length * 31 + 7, 4099);
  const r = o.r ?? rollRarity(P, h(1)), q = o.q ?? rollQuality(P, h(2));
  const fam = cat === 'enchant' ? o.fam || Object.keys(FAMILIES)[Math.floor(h(3) * Object.keys(FAMILIES).length)] : undefined;
  const pool = poolOf(cat, fam);
  const n = r === 3 ? Math.min(pool.length, 24) : Math.min(pool.length, pageCount(r, q));
  const pages = [];
  for (let i = 0; pages.length < n && i < pool.length * 3; i++) { const k = pool[Math.floor(h(10 + i) * pool.length)]; if (!pages.includes(k)) pages.push(k); }
  const book = { v: 1, cat, r, q, pages, ...(fam ? { fam } : {}) };
  return { id: C.id, n: 1, book };
}
// filling an empty book at the table: classic-like costs (levels and lapis-analogue), rarer = dearer
export function fillCost(r, q) { return { levels: 1 + r + (q >= 3 ? 1 : 0), lapis: 1 + (r >> 1) }; }
export function fillBook(cat, { P = 0, seed = 0, fam } = {}) {
  const st = makeBook(cat, P, seed, { fam }); if (!st) return null;
  return { result: st, ...fillCost(st.book.r, st.book.q) };
}
// table offers for an empty book (to sit beside the classic enchant offers): one per writable category
export function bookOffers(ctx, P, seed) {
  return tableCategories(ctx).map((cat, i) => { const f = fillBook(cat, { P, seed: (seed | 0) + i * 7919 }); return { cat, ...f, glyphs: CATEGORIES[cat].display.slice(0, 1) + RARITY_GLYPH[f.result.book.r] }; });
}

// ---- reading
export function knowledgeOf(p) {
  if (!p) return null;
  const k = p.knowledge && typeof p.knowledge === 'object' ? p.knowledge : (p.knowledge = {});
  for (const c of ['lore', 'charts', 'mobs', 'herbs', 'potions', 'aspects', 'read']) if (!Array.isArray(k[c])) k[c] = [];
  return k;
}
const addAll = (arr, xs) => { let n = 0; for (const x of xs) if (!arr.includes(x)) { arr.push(x); n++; } return n; };
// what reading a book teaches -> number of new things learned
export function readBook(p, book) {
  if (!p || !book?.cat) return 0;
  const K = knowledgeOf(p), pages = book.pages || [];
  let n = 0;
  switch (book.cat) {
    case 'enchant': for (const e of pages) if (p.knownEnch && !p.knownEnch.has(e)) { p.knownEnch.add(e); n++; } break;
    case 'recipes': for (const id of pages) if (p.known && !p.known.has(id)) { p.known.add(id); n++; } break;
    case 'herbalism': n = addAll(K.herbs, pages); for (const id of pages) p.tried?.eat?.add(id); break;
    case 'bestiary': n = addAll(K.mobs, pages); break;
    case 'alchemy': n = addAll(K.potions, pages); break;
    case 'aspects': n = addAll(K.aspects, pages); break;
    case 'charts': n = addAll(K.charts, pages); break;
    case 'lore': n = addAll(K.lore, pages); break;
  }
  return n;
}
// the knowledge gates other systems ask (tooltips: "do they know this?")
export const knowsMob = (p, type) => !!p?.knowledge?.mobs?.includes(type);
export const knowsHerb = (p, id) => !!p?.knowledge?.herbs?.includes(id);
export const knowsAspect = (p, k) => !!p?.knowledge?.aspects?.includes(k);
export const knowsPotion = (p, fx) => !!p?.knowledge?.potions?.includes(fx);
// the book's own little tooltip mark: rarity and quality glyphs, tinted by category
export const bookTip = st => { const b = st?.book; if (!b) return null; return { tint: CATEGORIES[b.cat]?.color || '#c8c0b0', glyphs: RARITY_GLYPH[b.r | 0] + ' ' + QUALITY_GLYPH[b.q | 0] }; };

// ---- loot and librarians
// a book for a loot chest: deeper and stranger places hold rarer, better ones (tier 0..3)
export function lootBook(u, tier = 0, seed = 0, cats = CAT_KEYS) {
  const cat = cats[Math.floor(u * cats.length) % cats.length];
  return makeBook(cat, Math.min(1, 0.05 + 0.3 * tier), seed);
}
// a librarian's knowledge book (r = trade rng): price by rarity, classic emerald-like range
export function tradeKnowledge(r) {
  const cats = ['lore', 'recipes', 'charts', 'herbalism', 'bestiary', 'alchemy', 'enchant'];
  const st = makeBook(cats[Math.floor(r() * cats.length)], 0.15 + r() * 0.35, Math.floor(r() * 1e9));
  return { ench: {}, price: Math.min(64, 4 + st.book.r * 9 + st.book.q * 3 + Math.floor(r() * 6)), id: st.id, book: st.book };
}
export const isEmptyBook = st => st?.id === B.book;

// ---- for builders (structures: royal rooms, great libraries): plain generators of real book items
// bookFor({ cat, rarity, quality, seed, fam }) -> one book stack ({ id, n: 1, book }); rarity / quality by name
// ('rare', 'masterwork') or number, omitted = rolled from `power` (0..1, default 0.6); cat omitted = any category
export function bookFor({ cat, rarity, quality, seed = 0, fam, power = 0.6 } = {}) {
  const ix = (v, names) => v === undefined ? undefined : typeof v === 'number' ? Math.max(0, Math.min(3, v | 0)) : Math.max(0, names.indexOf(v));
  const c = cat && CATEGORIES[cat] ? cat : CAT_KEYS[Math.floor(hash3(seed | 0, 1, 2, 811) * CAT_KEYS.length)];
  return makeBook(c, power, seed, { r: ix(rarity, RARITY), q: ix(quality, QUALITY), fam });
}
// a shelf's or room's worth: n books, rarity at least minRarity, from cats (default all), deterministic by seed
export function libraryBooks({ n = 6, seed = 0, minRarity = 0, maxRarity = 3, cats = CAT_KEYS, power = 0.7 } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = (seed | 0) * 7919 + i * 104729, cat = cats[Math.floor(hash3(s, 3, i, 911) * cats.length)];
    const b = makeBook(cat, power, s);
    b.book.r = Math.max(ix0(minRarity), Math.min(ix0(maxRarity), b.book.r));
    const pool = poolOf(cat, b.book.fam), want = b.book.r === 3 ? Math.min(pool.length, 24) : Math.min(pool.length, pageCount(b.book.r, b.book.q));
    for (let k = 0; b.book.pages.length < want && k < pool.length * 3; k++) { const x = pool[Math.floor(hash3(s, 50 + k, 7, 977) * pool.length)]; if (!b.book.pages.includes(x)) b.book.pages.push(x); }
    out.push(b);
  }
  return out;
}
const ix0 = v => typeof v === 'number' ? v : Math.max(0, RARITY.indexOf(v));
