// Arcane enchantments, run like the classic table: bookshelves at the classic ring raise the three offer levels,
// a per-player seed (changes only after enchanting) fixes the offers, enchantability per material shifts the
// modified level, weighted picks with exclusions and the halving chance give extra enchantments. The anvil and
// grindstone use the classic cost math. Names and glyphs are ours; every enchantment maps to shared aspects.
import { normalize } from './itemprops.js';
import { ITEMS } from './blocks.js';
import { mulberry } from './noise.js';
import { statDef } from './matstats.js';   // per-stack material stats (enchantability, durability)
import { ASPECT_OF_ENCHANT, ASPECTS, ASPECT_KEYS } from './magic/aspects.js';
import { addWhisper } from './magic/whisper.js';   // elixirs worked into gear at the anvil
import { REFINE } from './magic/elixirs.js';
import { migrateEssence } from './magic/essence.js';
import { tradeKnowledge } from './magic/books.js';

// ---------- roster ----------
// Names are the classic Minecraft ones (Leif 2026-11-28); keys stay as saved. Leif: special enchantments stack
// ("it's magic, it shouldn't be limited"): Smite and Bane of Arthropods go with Sharpness, Fire / Blast / Projectile
// Protection with Protection. Silk Touch x Fortune, Mending x Infinity, Riptide x Loyalty/Channeling, Multishot x
// Piercing, Depth Strider x Frost Walker keep their classic exclusions (they are mechanical opposites).
// weight: classic rarity weight (10 common, 5 uncommon, 2 rare, 1 very rare): table pick odds and anvil price.
// min(l)/maxc(l): the modified-level window in which level l can be picked at the table.
// applies: may carry it (anvil, books, commands). table: offered at the table (defaults to applies).
// group: same group conflicts. excl: extra one-way-listed conflicts (checked both ways).
// treasure: never from the table (loot, trades, fishing). curse: bad, survives the grindstone.
const isRod = d => d?.name === 'fishing_rod' || !!d?.rod;
const isTrident = d => d?.name === 'trident' || !!d?.trident;
const isCrossbow = d => d?.name === 'crossbow' || !!d?.crossbow;
const isBow = d => d?.name === 'bow' || !!d?.bow;
const DIG = ['pick', 'axe', 'shovel', 'hoe'];
const dig = d => DIG.includes(d?.tool);
const sword = d => d?.tool === 'sword';
const melee = d => d?.tool === 'sword' || d?.tool === 'axe';
const armor = d => !!d?.armor;
const slot = s => d => d?.armor?.slot === s;
const wings = d => d?.name === 'drift_wings' || !!d?.wings;
const durable = d => !!d?.durability;
const span = (a, b, w) => ({ min: l => a + (l - 1) * b, maxc: l => a + (l - 1) * b + w });
const std = (a, b) => ({ min: l => a + (l - 1) * b, maxc: l => 1 + l * 10 + 50 });
const fixed = (a, m) => ({ min: () => a, maxc: () => m });
const E = (key, name, max, weight, cost, o) => ({ key, name, max, weight, ...cost, ...o });

export const ENCHANTS = [
  // melee
  E('keen', 'Sharpness', 5, 10, span(1, 11, 20), { kind: 'dmg', applies: melee, table: sword }),                     // sharpness
  E('gravebane', 'Smite', 5, 5, span(5, 8, 20), { kind: 'dmg', applies: melee, table: sword }),                   // smite
  E('chitinbane', 'Bane of Arthropods', 5, 5, span(5, 8, 20), { kind: 'dmg', applies: melee, table: sword }),                 // bane of arthropods
  E('thrust', 'Knockback', 2, 5, std(5, 20), { applies: sword }),                                                        // knockback
  E('flamebrand', 'Fire Aspect', 2, 2, std(10, 20), { applies: sword }),                                               // fire aspect
  E('spoils', 'Looting', 3, 2, std(15, 9), { applies: sword }),                                                        // looting
  E('widearc', 'Sweeping Edge', 3, 2, span(5, 9, 15), { applies: sword }),                                                 // sweeping edge
  // tools
  E('swiftdig', 'Efficiency', 5, 10, span(1, 10, 50), { applies: d => dig(d) || d?.tool === 'shears', table: dig }),   // efficiency
  E('gentlehand', 'Silk Touch', 1, 1, fixed(15, 61), { group: 'drop', applies: dig }),                                // silk touch
  E('bounty', 'Fortune', 3, 2, std(15, 9), { group: 'drop', applies: dig }),                                           // fortune
  E('endurance', 'Unbreaking', 3, 5, std(5, 8), { applies: durable }),                                                 // unbreaking
  // bow
  E('power', 'Power', 5, 10, span(1, 10, 15), { applies: isBow }),                                                    // power
  E('recoil', 'Punch', 2, 2, span(12, 20, 25), { applies: isBow }),                                                  // punch
  E('flame', 'Flame', 1, 2, fixed(20, 50), { applies: isBow }),                                                       // flame
  E('boundless', 'Infinity', 1, 1, fixed(20, 50), { group: 'xpuse', applies: isBow }),                               // infinity
  // armour
  E('warding', 'Protection', 4, 10, span(1, 11, 11), { kind: 'ward', applies: armor }),                                 // protection
  E('emberward', 'Fire Protection', 4, 5, span(10, 8, 8), { kind: 'ward', applies: armor }),                               // fire protection
  E('blastward', 'Blast Protection', 4, 2, span(5, 8, 8), { kind: 'ward', applies: armor }),                                // blast protection
  E('shaftward', 'Projectile Protection', 4, 5, span(3, 6, 6), { kind: 'ward', applies: armor }),                                // projectile protection
  E('featherstep', 'Feather Falling', 4, 5, span(5, 6, 6), { applies: slot(3) }),                                         // feather falling
  E('gills', 'Respiration', 3, 2, { min: l => 10 * l, maxc: l => 10 * l + 30 }, { applies: slot(0) }),                      // respiration
  E('tidehand', 'Aqua Affinity', 1, 2, fixed(1, 41), { applies: slot(0) }),                                                // aqua affinity
  E('bramblehide', 'Thorns', 3, 1, std(10, 20), { applies: armor, table: slot(1) }),                             // thorns
  E('tidestride', 'Depth Strider', 3, 2, { min: l => 10 * l, maxc: l => 10 * l + 15 }, { group: 'boots', applies: slot(3) }),   // depth strider
  E('rimewalk', 'Frost Walker', 2, 2, { min: l => 10 * l, maxc: l => 10 * l + 15 }, { group: 'boots', treasure: true, applies: slot(3) }),   // frost walker
  E('soulstride', 'Soul Speed', 3, 1, { min: l => 10 * l, maxc: l => 10 * l + 15 }, { treasure: true, noTrade: true, applies: slot(3) }), // soul speed
  E('hushstep', 'Swift Sneak', 3, 1, { min: l => 25 * l, maxc: l => 25 * l + 50 }, { treasure: true, noTrade: true, applies: slot(2) }),     // swift sneak
  // fishing rod
  E('deepluck', 'Luck of the Sea', 3, 2, std(15, 9), { applies: isRod }),                                                    // luck of the sea
  E('lurecall', 'Lure', 3, 2, std(15, 9), { applies: isRod }),                                                    // lure
  // spear (trident)
  E('homing', 'Loyalty', 3, 5, { min: l => 5 + l * 7, maxc: () => 50 }, { group: 'spear', applies: isTrident }),       // loyalty
  E('undertow', 'Riptide', 3, 2, { min: l => 10 + l * 7, maxc: () => 50 }, { group: 'spear', excl: ['stormcall'], applies: isTrident }), // riptide
  E('stormcall', 'Channeling', 1, 1, fixed(25, 50), { applies: isTrident }),                                           // channeling
  E('harpoon', 'Impaling', 5, 2, span(1, 8, 20), { applies: isTrident }),                                              // impaling
  // crossbow
  E('triadshot', 'Multishot', 1, 2, fixed(20, 50), { excl: ['skewer'], applies: isCrossbow }),                       // multishot
  E('skewer', 'Piercing', 4, 10, { min: l => 1 + (l - 1) * 10, maxc: () => 50 }, { applies: isCrossbow }),             // piercing
  E('quickdraw', 'Quick Charge', 3, 5, { min: l => 12 + (l - 1) * 20, maxc: () => 50 }, { applies: isCrossbow }),       // quick charge
  // treasure for everything that wears
  E('rekindle', 'Mending', 1, 2, { min: l => 25 * l, maxc: l => 25 * l + 50 }, { group: 'xpuse', treasure: true, applies: durable }),  // mending
  E('clinging', 'Curse of Binding', 1, 1, fixed(25, 50), { treasure: true, curse: true, applies: d => armor(d) || wings(d) }),       // binding
  E('fading', 'Curse of Vanishing', 1, 1, fixed(25, 50), { treasure: true, curse: true, applies: durable }),                            // vanishing
];
for (const e of ENCHANTS) e.table ||= e.applies;
export const ENCH_BY_KEY = Object.fromEntries(ENCHANTS.map(e => [e.key, e]));

// classic role -> our key (also the migration table: classic ids and older Emberwild keys translate on load)
export const CLASSIC = {
  sharpness: 'keen', smite: 'gravebane', bane_of_arthropods: 'chitinbane', knockback: 'thrust', fire_aspect: 'flamebrand',
  looting: 'spoils', sweeping_edge: 'widearc', efficiency: 'swiftdig', silk_touch: 'gentlehand', fortune: 'bounty',
  unbreaking: 'endurance', power: 'power', punch: 'recoil', flame: 'flame', infinity: 'boundless', protection: 'warding',
  fire_protection: 'emberward', blast_protection: 'blastward', projectile_protection: 'shaftward', feather_falling: 'featherstep',
  respiration: 'gills', aqua_affinity: 'tidehand', thorns: 'bramblehide', depth_strider: 'tidestride', frost_walker: 'rimewalk',
  soul_speed: 'soulstride', swift_sneak: 'hushstep', luck_of_the_sea: 'deepluck', lure: 'lurecall', loyalty: 'homing',
  riptide: 'undertow', channeling: 'stormcall', impaling: 'harpoon', multishot: 'triadshot', piercing: 'skewer',
  quick_charge: 'quickdraw', mending: 'rekindle', binding_curse: 'clinging', vanishing_curse: 'fading',
};
export const ENCH_RENAMES = {
  ...CLASSIC, sweeping: 'widearc', wide_arc: 'widearc', keen_edge: 'keen', luck: 'deepluck', triad_shot: 'triadshot',
  curse_of_clinging: 'clinging', curse_of_fading: 'fading', binding: 'clinging', vanishing: 'fading',
};
// translate old keys in place (Leif: always translate old items); unknown keys (mods) are kept
export function migrateEnch(ench) {
  if (!ench || typeof ench !== 'object') return ench;
  let out = null;
  for (const k in ench) {
    const to = ENCH_RENAMES[k];
    if (to && to !== k && !ENCH_BY_KEY[k]) { out ||= { ...ench }; delete out[k]; out[to] = Math.max(out[to] || 0, ench[k]); }
  }
  return out || ench;
}
export function migrateStack(st) {
  if (st && st.ench) st.ench = migrateEnch(st.ench);
  if (st && (st.aura || st.m !== undefined || st.ess || st.units)) migrateEssence(st);   // old per-stack fields -> one essence record; run lists reconciled
  if (st && (ITEMS[st.id]?.alias || Array.isArray(st.items))) normalize(st);   // old variant ids (blessed_bread) -> the kind with the property (src/itemprops.js)
  return st;
}
export function migrateStacks(arr) { for (const s of arr || []) migrateStack(s); return arr; }

// ---------- aspects (shared vocabulary in src/magic/aspects.js) ----------
// first = main aspect. aspects.js's own ench lists win where they name the key; the rest is listed here
// until the kitchen builder folds them into ASPECTS[*].ench (see ASPECT_TODO).
const OWN_ASPECTS = {
  keen: ['might'], gravebane: ['light', 'might'], chitinbane: ['dark', 'poison'], thrust: ['might'], flamebrand: ['warmth'],
  spoils: ['luck'], widearc: ['might', 'swift'], swiftdig: ['haste'], gentlehand: ['cleanse'], bounty: ['luck'],
  endurance: ['binding', 'nourish'], power: ['might'], recoil: ['might'], flame: ['warmth'], boundless: ['binding', 'mend'],
  warding: ['ward'], emberward: ['ward', 'warmth'], blastward: ['ward'], shaftward: ['ward', 'swift'], featherstep: ['levity'],
  gills: ['breath'], tidehand: ['breath', 'haste'], bramblehide: ['poison', 'ward'], tidestride: ['swift', 'breath'],
  rimewalk: ['chill'], soulstride: ['dark', 'swift'], hushstep: ['swift', 'dark'], deepluck: ['luck', 'sight'],
  lurecall: ['sight', 'luck'], homing: ['binding'], undertow: ['swift', 'breath'], stormcall: ['light', 'might'],
  harpoon: ['might', 'breath'], triadshot: ['might'], skewer: ['might'], quickdraw: ['haste'], rekindle: ['mend'],
  clinging: ['binding'], fading: ['decay', 'dark'],
};
export const ASPECT_OF = {};
for (const e of ENCHANTS) {
  const main = ASPECT_OF_ENCHANT[e.key], own = OWN_ASPECTS[e.key] || [];
  ASPECT_OF[e.key] = main ? [main, ...own.filter(a => a !== main)] : own;
  e.aspects = ASPECT_OF[e.key];
}
export const ASPECT_TODO = ENCHANTS.filter(e => !ASPECT_OF_ENCHANT[e.key]).map(e => e.key);   // not yet in aspects.js

// ---------- the place (src/magic/field.js): what the table stands in ----------
// Classic is the baseline: at a neutral field (nothing built around, or no field passed) every number, pick and
// random draw is exactly the classic table. A field tilts the weights toward the enchantments whose aspects the
// place carries (a warm library toward endurance and warding, a bone shrine toward damage, with a chance of a
// curse riding along); its POWER (collected wealth in blocks: gold, gems, quartz, banners, candles, skulls ...)
// deepens the modified level and evens the rarity weights (higher, more varied offers at the same cost); a place
// strong in both light and dark makes the rare twinned offer: one level more and a treasure enchantment.
export const ALIGN = {};   // key -> [[aspect, weight]]
for (const e of ENCHANTS) {
  const m = new Map(); e.aspects.forEach((a, i) => m.set(a, i ? 0.5 : 1));
  for (const k of ASPECT_KEYS) if (ASPECTS[k].ench.includes(e.key)) m.set(k, Math.max(m.get(k) || 0, 0.7));
  ALIGN[e.key] = [...m];
}
const DARKISH = e => e.kind === 'dmg' || e.aspects.some(a => a === 'might' || a === 'dark' || a === 'poison');
const KINDLY = e => e.key === 'endurance' || e.kind === 'ward' || e.aspects.some(a => a === 'mend' || a === 'ward' || a === 'levity');
export const PLACE = { NEUTRAL: 0.05, MAXMUL: 2.5, LEVEL: 6, FLATTEN: 0.4, CURSE: 0.3, TWIN: 0.12 };
// field -> bias for the table, or null when the place is neutral (classic)
export function placeBias(field) {
  if (!field || !(Math.max(field.mag || 0, field.power || 0) >= PLACE.NEUTRAL)) return null;
  const a = field.asp || {}, mul = {};
  for (const e of ENCHANTS) {
    let s = 0; for (const [k, w] of ALIGN[e.key]) s += w * (a[k] || 0);
    if (DARKISH(e)) s += 0.5 * (field.dark || 0);
    if (KINDLY(e)) s += 0.4 * (field.good || 0);
    mul[e.key] = +(1 + (PLACE.MAXMUL - 1) * Math.min(1, s)).toFixed(4);
  }
  const dark = field.dark || 0, good = field.good || 0, power = field.power || 0;
  return { mul, levelAdd: Math.round(PLACE.LEVEL * power), flatten: PLACE.FLATTEN * power,
    curse: dark > 0.3 && dark > good ? +(PLACE.CURSE * (dark - 0.3) / 0.7).toFixed(4) : 0,
    twin: field.twin ? +Math.min(PLACE.TWIN, field.twin * 0.3).toFixed(4) : 0 };
}
// ---------- power grows with play (Leif 2026-11-28) ----------
// "the more you've enchanted, the more enchanted gear, books, bookshelves and magical things near, your experience,
// haunted / evil / good magic, candles and valuables, the stronger enchants become". The place field (src/magic/field.js
// and aura.js enchantFieldAt) already carries the haunted / good / dark magic, candles and valuables and the home;
// growthOf adds what the player has done and the enchanted things gathered near. A new player at a bare table
// grows nothing (exactly classic); growth below GROW.MIN changes nothing. Never shown as a number (tableLore words).
export const GROW = { ENCH: 0.3, LEVEL: 0.15, MAGIC: 0.35, POT: 0.2, MIN: 0.05, HOME: 0.6 };
// enchants: enchantments this player has made; level: XP level; magic: enchantment levels gathered near the table
// (enchanted books in its shelves, enchanted gear in chests and racks around, what the player carries); pot: power.js baseline
export function growthOf({ enchants = 0, level = 0, magic = 0, pot = 0 } = {}) {
  const s = GROW.ENCH * Math.min(1, Math.log10(1 + Math.max(0, enchants)) / 2) + GROW.LEVEL * Math.min(1, Math.max(0, level) / 60)
    + GROW.MAGIC * Math.min(1, Math.max(0, magic) / 60) + GROW.POT * Math.min(1, Math.max(0, pot));
  return +Math.min(1, s).toFixed(4);
}
// the player's pot (src/magic/power.js baselineOf, same curve; kept here so the table needs no import of power.js)
export const potLevel = pts => { const L = Math.log(1 + Math.max(0, pts || 0) / 50); return L / (L + 8); };
// the player's growth at the table
export const playerGrowth = (p, magic = 0) => growthOf({ enchants: p?.pot?.ench || 0, level: p?.level || 0, magic, pot: potLevel(p?.pot?.pts) });
// the field the table reads, deepened by growth (power 0..1 adds up to PLACE.LEVEL modified levels, evens rarities)
export function growField(field, g) {
  if (!(g >= GROW.MIN)) return field;
  const f = field || { asp: {}, mag: 0, power: 0 };
  return { ...f, power: +(1 - (1 - (f.power || 0)) * (1 - GROW.HOME * g)).toFixed(4), mag: Math.max(f.mag || 0, PLACE.NEUTRAL + 0.01), grow: g };
}
// good books beyond the classic fifteen shelves (shelves.js enchantPower luck, 0..1) deepen the place: rarer picks
// come up more often and reach a little further. Only ever adds; no luck = the field unchanged.
export function luckField(field, luck) {
  if (!(luck > 0)) return field;
  const f = field || { asp: {}, mag: 0, power: 0 }, l = Math.min(1, luck);
  return { ...f, power: +(1 - (1 - (f.power || 0)) * (1 - 0.5 * l)).toFixed(4), mag: Math.max(f.mag || 0, PLACE.NEUTRAL + 0.01), luck: l };
}
// enchantment levels a stack (and what it holds) carries: the 'magic' that gathers near a table
export function magicOf(st) {
  if (!st || typeof st !== 'object') return 0;
  let m = 0; for (const k in st.ench || {}) m += st.ench[k] | 0;
  m *= Math.max(1, st.n | 0);
  if (Array.isArray(st.units)) { m = 0; for (const u of st.units) for (const k in u?.ench || {}) m += (u.ench[k] | 0) * Math.max(1, u.n | 0); }
  if (Array.isArray(st.items)) for (const x of st.items) m += magicOf(x);
  if (Array.isArray(st.books)) for (const x of st.books) m += magicOf(x);
  return m;
}
const biased = (list, bias) => bias ? list.map(a => ({ ...a, weight: a.weight ** (1 - bias.flatten) * (bias.mul[a.key] ?? 1) })) : list;

// ---------- conflicts ----------
export function conflicts(a, b) {
  if (a === b) return false;
  const ea = ENCH_BY_KEY[a], eb = ENCH_BY_KEY[b];
  if (!ea || !eb) return false;
  if (ea.group && ea.group === eb.group) return true;
  return !!(ea.excl?.includes(b) || eb.excl?.includes(a));
}
const isBookDef = d => d?.name === 'book' || d?.name === 'enchanted_book';
// can `key` go on this stack given what it already carries?
export function canAdd(stack, key) {
  const e = ENCH_BY_KEY[key], d = ITEMS[stack?.id]; if (!e || !d) return false;
  if (!(isBookDef(d) || e.applies(d))) return false;
  for (const k in stack.ench || {}) if (conflicts(k, key)) return false;
  return true;
}

// ---------- names and runes ----------
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
export const roman = l => ROMAN[l] || String(l);
export function enchantName(key, lvl) {
  const e = ENCH_BY_KEY[key];
  return (e ? e.name : key) + (e && e.max > 1 ? ' ' + roman(lvl) : '');
}
// the rune an unknown enchantment shows as (same formula as the item tooltip)
export const sigil = key => RUNES[(key.length * 7 + key.charCodeAt(0)) % RUNES.length];

// ---------- enchantability (classic per material) ----------
const TOOL_ENCH = { wooden: 15, stone: 5, iron: 14, gold: 22, golden: 22, skycrystal: 10, embersteel: 15 };
const ARMOR_ENCH = { leather: 15, chain: 12, iron: 9, gold: 25, golden: 25, skycrystal: 10, embersteel: 15, turtle: 9 };
export function enchantability(d) {
  if (!d) return 0;
  if (d.enchantability !== undefined) return d.enchantability;
  if (d.name === 'book') return 1;
  const mat = d.name.split('_')[0];
  if (d.armor) return ARMOR_ENCH[mat] ?? 9;
  if (d.tool && d.tool !== 'shears') return TOOL_ENCH[mat] ?? 10;
  if (isBow(d) || isCrossbow(d) || isTrident(d) || isRod(d)) return 1;
  return 0;
}

// ---------- bookshelves ----------
// classic ring: every spot 2 away (|dx|==2 or |dz|==2) at the table's height and one above, counted when the
// spot halfway between table and shelf is air (or replaceable). get(x,y,z) -> block id; isShelf(id); isOpen(id).
export const SHELF_OFFSETS = [];
for (let dy = 0; dy <= 1; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++)
  if (Math.abs(dx) === 2 || Math.abs(dz) === 2) SHELF_OFFSETS.push([dx, dy, dz]);
export function countBookshelves(get, x, y, z, isShelf, isOpen = id => id === 0) {
  let n = 0;
  for (const [dx, dy, dz] of SHELF_OFFSETS)
    if (isShelf(get(x + dx, y + dy, z + dz)) && isOpen(get(x + Math.trunc(dx / 2), y + dy, z + Math.trunc(dz / 2)))) n++;
  return Math.min(15, n);
}

// ---------- the table ----------
const rint = (r, n) => Math.floor(r() * n);
// classic offer level for slot 0..2 with b bookshelves (fresh base each slot)
export function offerLevel(r, slotK, b) {
  b = Math.max(0, Math.min(15, b | 0));
  const base = rint(r, 8) + 1 + (b >> 1) + rint(r, b + 1);
  return slotK === 0 ? Math.max(Math.floor(base / 3), 1) : slotK === 1 ? Math.floor(base * 2 / 3) + 1 : Math.max(base, b * 2);
}
function weighted(r, list) {
  let t = 0; for (const a of list) t += a.weight;
  let x = rint(r, t);
  for (const a of list) { x -= a.weight; if (x < 0) return a; }
  return list[list.length - 1];
}
// enchantments (at their highest fitting level) available at this modified level
export function available(d, level, treasure = false) {
  const book = d?.name === 'book';
  const out = [];
  for (const e of ENCHANTS) {
    if (e.treasure && !treasure) continue;
    if (!book && !e.table(d)) continue;
    for (let l = e.max; l >= 1; l--) if (e.min(l) <= level && level <= e.maxc(l)) { out.push({ key: e.key, lvl: l, weight: e.weight }); break; }
  }
  return out;
}
// classic selection: modified level from enchantability, a weighted pick, then extras while rand(50) <= level, halving
export function selectEnchants(r, d, level, treasure = false, bias = null) {
  const ench = enchantability(d); if (!ench) return [];
  level += 1 + rint(r, Math.floor(ench / 4) + 1) + rint(r, Math.floor(ench / 4) + 1);
  const f = (r() + r() - 1) * 0.15;
  level = Math.max(1, Math.round(level + level * f));
  if (bias?.levelAdd) level += bias.levelAdd;   // a powerful place reaches further at the same cost
  let avail = biased(available(d, level, treasure), bias);
  const out = [];
  if (!avail.length) return out;
  out.push(weighted(r, avail));
  while (rint(r, 50) <= level) {
    const last = out[out.length - 1];
    avail = avail.filter(a => a.key !== last.key && !conflicts(a.key, last.key));
    if (!avail.length) break;
    out.push(weighted(r, avail));
    level = Math.floor(level / 2);
  }
  return out.map(({ key, lvl }) => ({ key, lvl }));
}
// three offers for this item: [{ slot, level, cost, list:[{key,lvl}], ench, hint:{key,lvl}, glyphs, key, lvl, bonus }]
// (slots that classic leaves empty are left out; key/lvl/bonus = first two picks, for older callers)
// `id` may be the stack itself: its material then sets the enchantability (within +-10% of the classic value)
// `field`: the place field at the table (game.aura.at(x, y, z), src/magic/field.js); omitted or neutral = classic
export function rollEnchants(id, shelves, seed, field = null) {
  const d = id && typeof id === 'object' ? statDef(id) : ITEMS[id];
  if (!enchantability(d)) return [];
  const bias = placeBias(field);
  const r = mulberry(seed | 0), out = [];
  const levels = [0, 1, 2].map(k => offerLevel(r, k, shelves));
  levels.forEach((level, k) => {
    if (level < k + 1) return;
    const rr = mulberry(((seed | 0) + k) >>> 0);
    const list = selectEnchants(rr, d, level, false, bias);
    if (d.name === 'book' && list.length > 1) list.splice(rint(rr, list.length), 1);
    if (!list.length) return;
    const place = bias ? placeOffer(list, d, k, bias, mulberry((((seed | 0) ^ 0x5bd1e995) + k * 7919) >>> 0)) : null;
    const hint = list[rint(rr, list.length)];
    const gr = mulberry(((seed | 0) * 31 + k * 977 + 7) >>> 0);
    let glyphs = ''; const gn = 3 + rint(gr, 4); for (let i = 0; i < gn; i++) glyphs += RUNES[rint(gr, RUNES.length)];
    const o = { slot: k, level, cost: k + 1, list, ench: Object.fromEntries(list.map(e => [e.key, e.lvl])), hint, glyphs,
      key: list[0].key, lvl: list[0].lvl, bonus: list[1] || null };
    if (place) o[place] = true;   // 'twinned' | 'cursed' (hidden; the outcome is the only tell)
    out.push(o);
  });
  return out;
}
// the place's own touch on one offer (its own random stream, so the classic draws stay untouched):
// twinned (third slot, strong light and dark together): the first pick one level up and a treasure enchantment;
// cursed (a dark place): a curse rides along and the strongest damage-like pick gains a level
function placeOffer(list, d, k, bias, pr) {
  const book = d.name === 'book', fits = e => (book || e.applies(d)) && !list.some(x => x.key === e.key || conflicts(x.key, e.key));
  if (bias.twin && k === 2 && pr() < bias.twin) {
    const e0 = ENCH_BY_KEY[list[0].key]; if (e0) list[0].lvl = Math.min(e0.max, list[0].lvl + 1);
    const tr = ENCHANTS.filter(e => e.treasure && !e.curse && !e.noTrade && fits(e)).sort((a, b) => (bias.mul[b.key] ?? 1) - (bias.mul[a.key] ?? 1) || (a.key < b.key ? -1 : 1));
    if (tr.length) list.push({ key: tr[0].key, lvl: 1 });
    return 'twinned';
  }
  if (bias.curse && !book && pr() < bias.curse) {
    const cs = ENCHANTS.filter(e => e.curse && fits(e)); if (!cs.length) return null;
    list.push({ key: cs[Math.floor(pr() * cs.length)].key, lvl: 1 });
    const dmg = list.filter(x => DARKISH(ENCH_BY_KEY[x.key] || { aspects: [] }) && !ENCH_BY_KEY[x.key]?.curse).sort((a, b) => b.lvl - a.lvl)[0];
    if (dmg) dmg.lvl = Math.min(ENCH_BY_KEY[dmg.key].max, dmg.lvl + 1);
    return 'cursed';
  }
  return null;
}
// enchant a stack with an offer: books become enchanted books
// Crafting-table enchantments are a separate system (Leif): a crafted item keeps them in ench (so every effect reads
// them) and lists their keys in stack.cench; the table enchants it once more (stack.tabled marks that).
// An item can go on the table when it has never been table-enchanted: no enchantments, or only crafted ones.
export function canTable(st) {
  const d = ITEMS[st?.id]; if (!d || !enchantability(d)) return false;
  if (st.tabled) return false;
  const keys = Object.keys(st.ench || {}); if (!keys.length) return true;
  return !!st.cench && keys.every(k => k in st.cench);
}
export function applyOffer(stack, offer, enchBookId = byName('enchanted_book')) {
  const out = JSON.parse(JSON.stringify(stack));
  if (ITEMS[out.id]?.name === 'book') { out.id = enchBookId; out.n = 1; }
  const ench = { ...(out.ench || {}) };
  for (const k in offer.ench) {   // a crafted enchantment met again at the table grows like an anvil merge
    const a = ench[k] || 0, b = offer.ench[k], e = ENCH_BY_KEY[k];
    ench[k] = a && a === b ? Math.min((e?.max || b) + 1, a + 1) : Math.max(a, b);
  }
  out.ench = ench; out.tabled = true;
  return out;
}
// ---------- crafting-table enchantments (Leif 2026-11-28) ----------
// A separate system from the enchanting table: (1) what is crafted from enchanted things inherits their enchantments
// (an enchanted stick makes an enchanted tool); enchanted books only ever go into shelves whole (shelves.js), never
// melt into the result; (2) crafting in a powerful home (the process power P of src/magic/power.js, 0..1: the base,
// the field, the maker, what stands around) can enchant even a stick, the place's own aspects choosing what.
// Crafting enchanted things costs a few experience levels (stack.craftCost, paid by ui.js craftOnce). The keys are
// listed in stack.cench, so the item can still go on the enchanting table once (canTable).
export const CRAFT_ENCH = { MIN: 0.45, CHANCE: 0.6, COST_MAX: 5 };
const NEVER_CRAFT = /^(book|enchanted_book|bookshelf|book_stack|written_book|quill_book)$/;
export function craftEnchant(st, inputs, P = 0, asp = null, seed = 0) {
  const d = ITEMS[st?.id]; if (!d || NEVER_CRAFT.test(d.name)) return st;
  const ench = {};
  for (const s of inputs || []) {
    if (!s?.ench || isBookDef(ITEMS[s.id])) continue;
    for (const k in migrateEnch(s.ench)) if (ENCH_BY_KEY[k]) ench[k] = Math.max(ench[k] || 0, s.ench[k] | 0);
  }
  if (P >= CRAFT_ENCH.MIN) {
    const r = mulberry((seed | 0) ^ 0x2f6b9d1);
    if (r() < CRAFT_ENCH.CHANCE * (P - CRAFT_ENCH.MIN) / (1 - CRAFT_ENCH.MIN) + 0.05) {
      // the place's aspects pick; enchantments that fit the thing first, but a stick takes what the home gives
      const a = asp || {}, score = e => ALIGN[e.key].reduce((t, [k, w]) => t + w * (a[k] || 0), 0);
      const pool = ENCHANTS.filter(e => !e.curse && !e.treasure && !Object.keys(ench).some(k => conflicts(k, e.key)));
      const fit = pool.filter(e => e.applies(d)), from = fit.length ? fit : pool;
      const list = from.map(e => ({ key: e.key, weight: e.weight * (1 + 4 * score(e)) }));
      if (list.length) {
        const pick = weighted(() => r(), list.map(x => ({ ...x, weight: Math.max(1, Math.round(x.weight * 10)) })));
        const e = ENCH_BY_KEY[pick.key], lvl = Math.max(1, Math.min(e.max, 1 + Math.floor((P - CRAFT_ENCH.MIN) * 2 * e.max * r())));
        ench[pick.key] = Math.max(ench[pick.key] || 0, lvl);
      }
    }
  }
  const keys = Object.keys(ench); if (!keys.length) return st;
  st.ench = { ...(st.ench || {}), ...ench };
  st.cench = Object.fromEntries(keys.map(k => [k, 1]));
  let sum = 0; for (const k of keys) sum += ench[k];
  st.craftCost = Math.max(1, Math.min(CRAFT_ENCH.COST_MAX, 1 + (sum >> 1)));
  return st;
}
export const nextSeed = seed => ((Math.imul(seed | 0, 1103515245) + 12345) & 0x7fffffff);
// random enchanting at a fixed level (loot chests, fishing treasure, enchanted trades; treasure allowed for loot)
export function enchantAtLevel(id, level, r = Math.random, treasure = false) {
  const d = ITEMS[id]; const list = selectEnchants(r, d?.name === 'enchanted_book' ? ITEMS[byName('book')] : d, level, treasure);
  return list.length ? Object.fromEntries(list.map(e => [e.key, e.lvl])) : undefined;
}
// librarian book: any tradeable enchantment at a random level; price 2 + rand(5 + 10l) + 3l, doubled for treasure
export function tradeBook(r = Math.random, knowledge = 0.3) {
  if (knowledge && r() < knowledge) return tradeKnowledge(r);   // librarians also sell knowledge books by rarity (src/magic/books.js)
  const pool = ENCHANTS.filter(e => !e.noTrade);
  const e = pool[rint(r, pool.length)], l = 1 + rint(r, e.max);
  const price = Math.min(64, (2 + rint(r, 5 + l * 10) + 3 * l) * (e.treasure ? 2 : 1));
  return { ench: { [e.key]: l }, price };
}

// ---------- anvil ----------
// rarity multiplier: item 1/2/4/8 by weight, halved (min 1) when it comes from a book
export function anvilMult(key, fromBook) {
  const w = ENCH_BY_KEY[key]?.weight ?? 2;
  const m = w >= 10 ? 1 : w >= 5 ? 2 : w >= 2 ? 4 : 8;
  return fromBook ? Math.max(1, m / 2) : m;
}
// prior work: `work` counts anvil uses, the penalty is 2^work - 1 (classic 0,1,3,7,15,31 ...)
export const workPenalty = w => 2 ** (w || 0) - 1;
const isBook = st => ITEMS[st?.id]?.name === 'enchanted_book';
function byName(n) { for (const id in ITEMS) if (ITEMS[id].name === n) return +id; return 0; }
// which right-hand item repairs this left item
export function repairMaterial(d) {
  const n = d?.name || '';
  if (d?.repairWith) return x => x === d.repairWith;
  if (n.startsWith('wooden_')) return x => x.endsWith('_planks');
  if (n.startsWith('stone_')) return x => x === 'cobblestone' || x.startsWith('cobbled_') || /^(mossy_cobblestone|soot_stone|gloomrock|umbral_stone|abyssal_basalt|primeval_stone|granite|diorite|andesite|tuff)$/.test(x);   // any cobble-like (src/materials.js tag cobble)
  if (n.startsWith('iron_') || n.startsWith('chain_')) return x => x === 'iron_ingot';
  if (n.startsWith('gold_') || n.startsWith('golden_')) return x => x === 'gold_ingot';
  if (n.startsWith('skycrystal_')) return x => x === 'skycrystal';
  if (n.startsWith('embersteel_')) return x => x === 'embersteel_ingot';
  if (n.startsWith('leather_')) return x => x === 'leather';
  if (n === 'drift_wings') return x => x === 'dusk_membrane' || x === 'night_membrane';   // classic: phantom membrane mends elytra (balance.js REALM.wings)
  return null;
}
// -> { result, cost, use: right-hand items consumed, tooExpensive } or null when nothing happens
export function anvilCombine(left, right, rename, creative) {
  if (!left) return null;
  const ld = statDef(left); if (!ld) return null;   // the stack's own durability (material)
  const out = migrateStack(JSON.parse(JSON.stringify(left)));
  let cost = 0, use = 0, changed = false;
  if (right) {
    const rd = ITEMS[right.id]; if (!rd) return null;
    const re = migrateEnch(right.ench) || {};
    const mat = ld.durability && repairMaterial(ld);
    if (mat && mat(rd.name)) {
      // each unit of the material mends a quarter of the full durability, 1 level each
      let dmg = left.dmg || 0, step = Math.min(dmg, Math.floor(ld.durability / 4));
      if (step <= 0) return null;
      while (step > 0 && use < right.n) { dmg -= step; use++; cost++; step = Math.min(dmg, Math.floor(ld.durability / 4)); }
      out.dmg = dmg; changed = true;
    } else if (rd.elixir && rd.elixir.asp) {
      // an elixir worked into gear: a bounded whisper of its aspects on the stack (src/magic/whisper.js caps)
      if (!(ld.durability || ld.armor)) return null;
      const add = {}; for (const k in rd.elixir.asp) add[k] = rd.elixir.asp[k] * REFINE;
      if (!addWhisper(out, add, 1)) return null;
      cost += 3; use = 1; changed = true;
    } else {
      const fromBook = isBook(right);
      if (!(right.id === left.id || fromBook)) return null;
      if (ld.durability && !fromBook && (left.dmg || 0) > 0) {
        const keep = (ld.durability - (left.dmg || 0)) + (ld.durability - (right.dmg || 0)) + Math.floor(ld.durability * 12 / 100);
        const dmg = Math.max(0, ld.durability - keep);
        if (dmg < (left.dmg || 0)) { out.dmg = dmg; cost += 2; changed = true; }
      }
      let ok = false, rejected = false;
      for (const k in re) {
        const e = ENCH_BY_KEY[k]; if (!e) continue;
        const cur = out.ench?.[k] || 0, add = re[k];
        let fits = creative || isBook(left) || e.applies(ld);
        for (const o in out.ench || {}) if (o !== k && conflicts(o, k)) fits = false;
        if (!fits) { rejected = true; cost += 1; continue; }
        ok = true;
        const lvl = Math.min(e.max, cur === add ? cur + 1 : Math.max(cur, add));
        if (lvl !== cur) { out.ench = out.ench || {}; out.ench[k] = lvl; }
        cost += anvilMult(k, fromBook) * lvl;
      }
      if (rejected && !ok) return null;
      // a merge that changes nothing on the item gives no result
      if (JSON.stringify(out.ench || {}) !== JSON.stringify(migrateEnch(left.ench) || {})) changed = true;
      use = 1;
    }
  }
  const enchCost = cost;
  if (rename !== undefined && rename !== (left.name || '')) { out.name = rename || undefined; cost += 1; changed = true; }
  if (!changed || cost <= 0) return null;
  const renameOnly = cost === 1 && enchCost === 0;
  let total = cost + workPenalty(left.work) + (right ? workPenalty(right.work) : 0);
  if (renameOnly && total >= 40) total = 39;
  out.work = Math.max(left.work || 0, right?.work || 0) + (renameOnly ? 0 : 1);
  if (right && left.m !== undefined) out.m = +(((left.m || 0) + (right.m || 0)) / 2).toFixed(4);
  return { result: out, cost: total, use: Math.max(use, right ? 1 : 0), tooExpensive: total >= 40 && !creative };
}

// ---------- grindstone ----------
// strips every enchantment but curses; two of the same item merge (5% bonus durability). Refund: half to all of
// the summed minimum table levels of what was removed. -> { result, xp } or null
export function grind(a, b = null, rnd = Math.random) {
  if (!a && !b) return null;
  if (a && b && a.id !== b.id) return null;
  const st = a || b, d = statDef(st); if (!d) return null;   // the stack's own durability (material)
  if (a && b && !d.durability) return null;
  let t = 0, curses = null, removed = false;
  for (const s of [a, b]) for (const [k, l] of Object.entries(migrateEnch(s?.ench) || {})) {
    const e = ENCH_BY_KEY[k];
    if (e?.curse) { curses ||= {}; curses[k] = Math.max(curses[k] || 0, l); } else { removed = true; if (e) t += e.min(Math.min(l, e.max)); }
  }
  const merge = !!(a && b);
  if (!removed && !merge) return null;
  const out = JSON.parse(JSON.stringify(st)); delete out.ench; out.n = 1;
  if (curses) out.ench = curses;
  if (merge) {
    const keep = (d.durability - (a.dmg || 0)) + (d.durability - (b.dmg || 0)) + Math.floor(d.durability * 5 / 100);
    out.dmg = Math.max(0, d.durability - keep);
  }
  out.work = curses ? Object.keys(curses).length : 0;
  if (isBook(st) && !curses) { out.id = byName('book'); delete out.work; }
  const h = Math.ceil(t / 2);
  return { result: out, xp: h ? h + Math.floor(rnd() * h) : 0 };
}

// ---------- experience (classic values; callers drop orbs through xporbs.spawnXp) ----------
export const xpNeed = level => level < 16 ? 2 * level + 7 : level < 31 ? 5 * level - 38 : 9 * level - 158;
export function totalXpFor(level) { let t = 0; for (let l = 0; l < level; l++) t += xpNeed(l); return t; }
// ore -> [min, max] when mined without Gentlehand
export const ORE_XP = { coal_ore: [0, 2], azurite_ore: [2, 5], skycrystal_ore: [3, 7], emerald_ore: [3, 7], redstone_ore: [1, 5], quartz_ore: [2, 5], heartstone_ore: [7, 12] };
// smelted output -> xp per item (fractions add up and round by chance, as classic)
export const SMELT_XP = { iron_ingot: 0.7, copper_ingot: 0.7, gold_ingot: 1, skycrystal: 1, azurite: 0.2, coal: 0.1, glass: 0.1, stone: 0.1, brick: 0.3, cooked_meat: 0.35, cooked_chicken: 0.35, cooked_fish: 0.35, charcoal: 0.15, dried_kelp: 0.1, embersteel_ingot: 2 };
export function smeltXp(name, n = 1, rnd = Math.random) { const x = (SMELT_XP[name] ?? 0.1) * n, f = Math.floor(x); return f + (rnd() < x - f ? 1 : 0); }
export const breedXp = (rnd = Math.random) => 1 + Math.floor(rnd() * 7);   // 1-7
export const fishXp = (rnd = Math.random) => 1 + Math.floor(rnd() * 6);    // 1-6
// kill (Java Mob.getExperienceReward): a monster's own reward (default 5) + 1-3 for every piece of gear it carries
// (armour and held weapon); an animal 1 + rand(3) (the shared animal default xp 2 means 'classic animal');
// def.xpRange [lo, hi] for mobs with a span (slimes by size, bosses are fixed by def.xp)
export function killXp(def, worn = 0, rnd = Math.random) {
  if (Array.isArray(def?.xpRange)) return def.xpRange[0] + Math.floor(rnd() * (def.xpRange[1] - def.xpRange[0] + 1));
  if (!def?.hostile && (def?.xp === undefined || (def.xp === 2 && !def.boss))) return 1 + Math.floor(rnd() * 3);
  let x = def?.xp ?? (def?.hostile ? 5 : 0);
  if (x > 0) for (let i = 0; i < worn; i++) x += 1 + Math.floor(rnd() * 3);
  return x;
}
// gear pieces a mob carries (mobworld gear: armour slots and the hand)
export const wornCount = e => !e?.gear ? 0 : (e.gear.armor || []).filter(Boolean).length + (e.gear.hand ? 1 : 0);
// ---------- Looting and Fortune (Java loot functions) ----------
// looting_enchant on a drop: + round(L * U(0, 1)) items; a chance drop (random_chance_with_looting): p + 0.01 L
export const lootingExtra = (L, rnd = Math.random) => L > 0 ? Math.round(L * rnd()) : 0;
export const lootingChance = (p, L) => p >= 1 ? 1 : p + 0.01 * (L | 0);
// one mob drop entry [id, lo, hi, chance] -> count (0 = nothing)
export function mobDropCount(lo, hi, chance, L = 0, rnd = Math.random) {
  if (!(rnd() < lootingChance(chance, L))) return 0;
  return Math.max(0, lo + Math.floor(rnd() * (hi - lo + 1)) + lootingExtra(L, rnd));
}
// held gear a mob drops: 8.5% + 1% per Looting level (Java equipment drop chance)
export const gearDropChance = (L = 0) => 0.085 + 0.01 * (L | 0);
// Fortune: ore_drops count * (max(0, rand(F + 2) - 1) + 1); uniform_bonus_count + rand(0..F); crops binomial(F + 3, 4/7)
export const fortuneOre = (n, F, rnd = Math.random) => F > 0 ? n * (Math.max(0, Math.floor(rnd() * (F + 2)) - 1) + 1) : n;
export const fortuneUniform = (n, F, rnd = Math.random) => F > 0 ? n + Math.floor(rnd() * (F + 1)) : n;
export function fortuneCrop(n, F, rnd = Math.random) { let k = n; for (let i = 0; i < F + 3; i++) if (rnd() < 0.5714286) k++; return k; }
// ---------- mob equipment (Java Mob.populateDefaultEquipmentSlots and ...Enchantments) ----------
// regional difficulty: difficulty (1 easy, 2 normal, 3 hard) x (0.75 + day factor + chunk factor); the special
// multiplier clamps it: < 2 -> 0, > 4 -> 1, else (d - 2) / 2. It scales the armour chance (15%), pick-up (55%) and
// the enchanting chances (weapon 25%, each armour piece 50%) at level 5 + mult * rand(18).
export function regionalDifficulty(diff, worldTicks = 0, inhabitedTicks = 0, moon = 0.5) {
  if (!(diff > 0)) return 0;
  const day = Math.max(0, Math.min(1, (worldTicks - 72000) / 1440000)) * 0.25;
  let chunk = Math.max(0, Math.min(1, inhabitedTicks / 3600000)) * (diff === 3 ? 1 : 0.75);
  chunk += Math.max(0, Math.min(day, moon * 0.25));
  if (diff === 1) chunk *= 0.5;
  return diff * (0.75 + day + chunk);
}
export const specialMultiplier = d => d < 2 ? 0 : d > 4 ? 1 : (d - 2) / 2;
export const MOON_BRIGHTNESS = [1, 0.75, 0.5, 0.25, 0, 0.25, 0.5, 0.75];
export function mobGearEnchant(st, mult, weapon, rnd = Math.random) {
  if (!st || !(mult > 0) || !(rnd() < (weapon ? 0.25 : 0.5) * mult)) return st;
  const e = enchantAtLevel(st.id, Math.floor(5 + mult * Math.floor(rnd() * 18)), rnd); if (e) st.ench = e;
  return st;
}

// ---------- enchantment effects (pure helpers; shared files call them through hooks) ----------
const lv = (stack, k) => stack?.ench?.[k] || 0;
// extra melee damage against this mob def: keen for all (classic 0.5 + 0.5 per level), bane kinds +2.5/level
export function damageBonus(stack, mobDef) {
  const k = lv(stack, 'keen');
  let b = k ? 0.5 * k + 0.5 : 0;   // classic (Java) Sharpness: +1, +1.5, +2 ... (balance.js sharpnessBonus)
  const nm = mobDef ? (mobDef.name || mobDef.display || '') : '';
  const undead = !!(mobDef && (mobDef.undead || mobDef.burns || /skeleton|bone|mire/.test(nm)));
  const bug = !!(mobDef && (mobDef.arthropod || mobDef.climbs || /crawler|spider|pest/.test(nm)));
  const aquatic = !!(mobDef && (mobDef.aquatic || mobDef.swims || /fish|squid|tide|drowned/.test(nm)));
  if (undead) b += 2.5 * lv(stack, 'gravebane');
  if (bug) b += 2.5 * lv(stack, 'chitinbane');
  if (aquatic) b += 2.5 * lv(stack, 'harpoon');
  // rare abilities a strong forge can give (src/magic/power.js): ember edge bites all but the fireproof,
  // nightbite all but the undead
  const ab = stack?.ess?.k;
  if (ab === 'ember_edge' && !mobDef?.fireproof) b += 1;
  if (ab === 'nightbite' && !undead) b += 1;
  return b;
}
// classic protection points (EPF): warding 1/level any, emberward 2 fire, blastward 2 explosion, shaftward 2
// projectile, featherstep 3 fall; capped at 20 -> 4% each. cause: 'fire' | 'lava' | 'explode' | 'arrow' | 'fall' | ...
export function protectionReduction(armorList, cause) {
  let p = 0;
  for (const a of armorList || []) {
    if (!a?.ench) continue;
    if (cause !== 'void' && cause !== 'starve') p += lv(a, 'warding');
    if (cause === 'fire' || cause === 'lava' || cause === 'burn') p += 2 * lv(a, 'emberward');
    if (cause === 'explode' || cause === 'explosion') p += 2 * lv(a, 'blastward');
    if (cause === 'arrow' || cause === 'projectile') p += 2 * lv(a, 'shaftward');
    if (cause === 'fall') p += 3 * lv(a, 'featherstep');
  }
  return Math.min(20, p) * 0.04;
}
// burn time multiplier from emberward (classic: -15% per level of the best piece)
export const burnTimeMul = armorList => 1 - Math.min(0.6, 0.15 * Math.max(0, ...(armorList || []).map(a => lv(a, 'emberward'))));
// endurance: chance a use costs durability (tools 1/(l+1), armour 0.6 + 0.4/(l+1))
export const wearChance = (stack, isArmor) => { const l = lv(stack, 'endurance'); return isArmor ? 0.6 + 0.4 / (l + 1) : 1 / (l + 1); };
// sweep: share of the hit dealt to mobs next to the target (classic l/(l+1))
export const sweepShare = stack => { const l = lv(stack, 'widearc'); return l ? l / (l + 1) : 0; };
// rekindle: experience mends 2 durability per point; returns the xp left over for the player
export function mendWithXp(stack, xp) {
  if (!lv(stack, 'rekindle') || !stack.dmg) return xp;
  const rep = Math.min(xp * 2, stack.dmg);   // Java ExperienceOrb.repairPlayerItems: 2 durability per point, value -= repaired / 2
  stack.dmg -= rep;
  return xp - Math.floor(rep / 2);
}
// gentlehand: a block with a remapped drop (ore -> coal etc.) drops itself instead
export const gentleDrop = (stack, blockDef) => lv(stack, 'gentlehand') && blockDef && blockDef.hardness >= 0 ? blockDef.id : null;
// bramblehide: 15% per level per armour piece to return 1-4 damage
export function brambleDamage(armorList, rnd = Math.random) {
  let d = 0; for (const a of armorList || []) { const l = lv(a, 'bramblehide'); if (l && rnd() < 0.15 * l) d += 1 + Math.floor(rnd() * 4); }
  return d;
}
export const keepsArrow = bow => lv(bow, 'boundless') > 0;
export const arrowKnock = bow => 0.6 * lv(bow, 'recoil');
export const waterDigMul = helmet => (lv(helmet, 'tidehand') ? 5 : 1);
export const waterSpeedMul = boots => 1 + lv(boots, 'tidestride') / 3 * 1.5;
export const airBonusTicks = helmet => 300 * lv(helmet, 'gills');                     // extra breath
export const fishingLuck = rod => lv(rod, 'deepluck');
export const lureTicks = rod => 100 * lv(rod, 'lurecall');   // subtract from the bite wait
export const pierceCount = xbow => lv(xbow, 'skewer');       // mobs a bolt passes through
export const chargeTicks = xbow => Math.max(0, 25 - 5 * lv(xbow, 'quickdraw'));
export const soulSpeedMul = boots => { const l = lv(boots, 'soulstride'); return l ? 1.105 + 0.03 * l : 1; };
export const sneakSpeedMul = legs => Math.min(1, 0.3 + 0.15 * lv(legs, 'hushstep'));
export const isCursed = (stack, k) => lv(stack, k) > 0;
