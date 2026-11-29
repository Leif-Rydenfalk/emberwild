// Identity: every found thing is one of a kind (Leif 2026-11-29: "all things in the world should have special
// effects and a story and an RNG associated with them; all things you loot and all chests must be different").
//
// One small seeded record rides on the item's essence as ess.i (src/magic/essence.js), so it is saved with the
// item, travels with it through every stack, chest and drop, and needs no new save field:
//   { s: seed, k: maker's craft, mk: maker's name, ag: age (an age of the canon), mq: make -2..2, w: wear 0..3,
//     or?: origin aspect (deep fire sea frost evil wild holy), tr?: a rare trait, ln: one line of its story }
// The line is written once, from where it was found (src/magic/chestlore.js gives the place and its story), in the
// world's voice (src/lore/voice.js: short, concrete, ending on an image) and kept, so a later change of the word
// lists never rewrites a thing the player already owns.
//
// Effects (real, bounded, words only; classic numbers stay the average):
//   make     durability +-4% a step, speed and damage +-1.5% a step (the bell is centred on plain)
//   age      very old things take enchantment a little easier and have a little less life in them
//   wear     unique gear found used carries real damage (st.dmg), light at most where the loot came unworn
//   origin   a whisper of the place's aspect on gear (fire: warmth, frost: chill, sea: breath, deep: binding and
//            might, evil: dark and decay, wild: luck and life, holy: light and ward), at most half a whisper:
//            the provenance and aura systems already turn those into play (a warm blade burns, a sea thing helps
//            you breathe, a cold one slows what it strikes)
//   trait    ~7% of unique gear (more in strong places): one small edge or a trade-off; ~1% a strong one; some
//            traits are the bench abilities (warding, mending touch, keen sight, ember edge, nightbite)
//   All factors are held to [MIN, MAX] (0.88 .. 1.15) after every part is multiplied in.
// Stacks: unique gear (maxStack 1) never stacks anyway. Stackable things keep Leif's rule (similar things always
// bundle): a chest gives every stack one identity (its bucket), so a stack of bread from one larder is one run and
// bread from another larder is a second run of the same stack (essence units, src/magic/essence.js).
// Pure (no DOM, no three.js): matstats.js reads identityFactors, tiplines.js identityLines.
import { ITEMS } from '../blocks.js';
import { hash3 } from '../noise.js';

export const IDENT = {
  V: 1,
  TRAIT: 0.07, TRAIT_PLACE: 0.08, STRONG: 0.012,   // trait odds on unique gear: base, + in a strong place, strong share
  MQ: { dur: 0.04, spd: 0.015, dmg: 0.015 },        // per make step
  OLD: { ench: 1.05, dur: 0.97 },                    // the two oldest ages
  ORIGIN_MAX: 0.015,                                 // half a whisper (CAP_EACH 0.03)
  MIN: 0.88, MAX: 1.15,
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
// a 0..1 roll of a seed (k picks the question)
export const roll = (s, k) => hash3(s | 0, k | 0, 0x51ed, 7331);
const pick = (s, k, xs) => xs[Math.floor(roll(s, k) * xs.length) % xs.length];
// the seed of one generated thing: the world, the place and the slot it lies in, what it is
export const identSeed = (worldSeed, x, y, z, slot = 0, id = 0) => Math.floor(hash3(x | 0, y | 0, z | 0, ((worldSeed | 0) * 31 + (slot | 0) * 131 + (id | 0) * 7) | 0) * 4294967296) >>> 0;

// ---- the ages (the canon, src/lore/voice.js CANON.ages, oldest first; the first and the last never made things)
export const AGES = ['Lamp Age', 'Long Noon', 'Reddening', 'Sundering', 'Taking', 'Greying', 'Long Dusk', 'Rekindling'];
const AGE_P = [0.04, 0.08, 0.1, 0.12, 0.14, 0.18, 0.22, 0.12];   // the old is rare, the Long Dusk is most of what is left
function rollAge(s) { let u = roll(s, 3); for (let i = 0; i < AGE_P.length; i++) { u -= AGE_P[i]; if (u < 0) return i; } return 6; }
export const isOld = ag => (ag | 0) <= 1;

// ---- makers
const FIRST = ['Oren', 'Hessa', 'Maren', 'Tobin', 'Ilse', 'Garrow', 'Wenna', 'Corwin', 'Ada', 'Bram', 'Sefa', 'Ulric', 'Nell', 'Havel', 'Ysolde', 'Piet', 'Rhosyn', 'Edda', 'Joss', 'Talia', 'Aldo', 'Brisa', 'Cato', 'Dara', 'Fenn', 'Gisla', 'Ivo', 'Kesta', 'Lorne', 'Mira', 'Osk', 'Runa'];
const LAST = ['Ashby', 'Coldhand', 'of the Ford', 'Greyhill', 'Tallow', 'Wickmere', 'Stonefield', 'Ember', 'Hollin', 'Marsh', 'Underbell', 'of Orlhame', 'Brack', 'Fennick', 'Lowe', 'Sorrel', 'Thorne', 'Vane', 'Wren', 'Yarrow'];
export const makerName = s => `${pick(s, 11, FIRST)} ${pick(s, 12, LAST)}`;
// what kind of hand made a thing
export function craftOf(id) {
  const d = ITEMS[id]; if (!d) return 'hand'; const n = d.name || '';
  if (/^leather_|saddle|lead$/.test(n)) return 'tanner';
  if (/bow$|arrow|crossbow/.test(n)) return 'bowyer';
  if (d.armor || d.tool || d.durability || /sword|axe|mace|shield|ingot|nugget|chain|key|_knife/.test(n)) return 'smith';
  if (/letter|paper|book|chart|map|scroll|ledger/.test(n)) return 'scribe';
  if (/potion|flask|mushroom|herb|sugar|honey|remed/.test(n)) return 'herbwife';
  if (/bread|cookie|pie|cooked|smoked|stew|baked|ham|bacon/.test(n)) return 'cook';
  if (/seed|wheat|potato|carrot|beet|apple|cabbage|onion|tomato|melon|egg|berr|kelp|straw/.test(n)) return 'farmer';
  if (/wool|string|banner|cloth|rope|hide|feather/.test(n)) return 'weaver';
  if (/candle|torch|lamp|lantern|wick/.test(n)) return 'chandler';
  if (/coin|token|gem|crystal|azurite|quartz|lumen|gold_block|lens/.test(n)) return 'jeweller';
  if (/bone|skull|sherd|potsherd|bowl|urn|pot$/.test(n)) return 'potter';
  return 'hand';
}
const MADE = {
  smith: ['forged by {mk}', 'hammered out by {mk}', 'struck on {mk}\'s anvil', '{mk} put a mark on it'],
  bowyer: ['strung by {mk}', 'shaped by {mk} the bowyer'],
  tanner: ['tanned and stitched by {mk}', 'cut from one hide by {mk}'],
  scribe: ['written in {mk}\'s hand', 'copied out by {mk} the scribe'],
  herbwife: ['gathered by {mk}', 'stoppered by {mk} the herbwife'],
  cook: ['baked by {mk}', 'put up for the winter by {mk}'],
  farmer: ['grown in {mk}\'s field', 'gathered by {mk} at the end of summer'],
  weaver: ['spun by {mk}', 'woven on {mk}\'s loom'],
  chandler: ['dipped by {mk}', 'made by {mk} the chandler'],
  jeweller: ['cut by {mk}', 'weighed and stamped by {mk}'],
  potter: ['fired by {mk}', 'kept by {mk}'],
  hand: ['made by {mk}', 'owned once by {mk}'],
};
// what it has seen, by where it was (origin) and what happened to the place (fate)
const SAW = {
  evil: ['it was there when the Hunger came', 'something sat beside it in the dark for years', 'it is cold in a way the weather does not explain', 'it smells of ash and old prayers said backwards'],
  holy: ['it was left at a shrine as thanks', 'someone prayed over it until the candle went out', 'it is warm where a hand held it', 'it remembers the bell'],
  fire: ['it was pulled out of a fire', 'the soot never washed off', 'it still smells of the burning'],
  frost: ['it was found frozen to the floor', 'frost grows on it first', 'it was carried through a winter that did not end'],
  sea: ['salt has been in it a long time', 'it came up in a net', 'it was in the water when the bells drowned'],
  deep: ['it has not seen the sun since the Sundering', 'it was found far under the roots of the hills', 'the deep stone kept it'],
  wild: ['roots grew around it', 'a fox kept it in its den', 'moss had begun to write on it'],
  looted: ['the plunderers missed it', 'it was dropped in a hurry'],
  burned: ['the fire took the rest of the room'],
  flooded: ['the water came up to the latch and stayed'],
  haunted: ['nobody would go near it after dark'],
  living: ['it is still in use', 'someone will miss it tonight'],
  new: ['it is still warm from the making', 'it has not yet been used in anger', 'it smells of the workshop', 'the maker would not say who it was meant for'],
  none: ['nobody has touched it since', 'dust lay on it like a cloth', 'it waited', 'its owner did not come back for it', 'it outlasted the hand that made it'],
};
export const WEAR_WORDS = ['', 'used', 'worn', 'battered'];
export const MAKE_WORDS = { '-2': 'brittle', '-1': 'rough', 0: '', 1: 'fine', 2: 'masterwork' };
const ORIGIN_ASP = { fire: { warmth: 1 }, frost: { chill: 1 }, sea: { breath: 1 }, deep: { binding: 0.6, might: 0.4 }, evil: { dark: 0.6, decay: 0.4 }, wild: { luck: 0.5, life: 0.5 }, holy: { light: 0.6, ward: 0.4 } };
export const ORIGIN_WORDS = { fire: 'warm, as if it had been near a fire', frost: 'cold to the touch', sea: 'it smells of the sea', deep: 'heavy with the deep', evil: 'darkened by an evil place', wild: 'the wild is in it', holy: 'blessed by a holy place' };

// ---- traits (gear only). f: factors, k: a bench ability (src/magic/power.js ABILITIES), good / bad: the words
const isWeapon = d => !!d.damage && (d.tool === 'sword' || d.tool === 'axe' || /sword|mace|axe/.test(d.name || ''));
const DIGS = new Set(['pick', 'axe', 'shovel', 'hoe']);
export const TRAITS = {
  steadfast: { gear: d => !!d.durability, f: { dur: 1.12 }, good: 'refuses to wear out' },
  keen: { gear: isWeapon, f: { dmg: 1.06 }, good: 'bites deeper than its kind' },
  quick: { gear: d => DIGS.has(d.tool) || isWeapon(d), f: { spd: 1.06 }, good: 'light and quick in the hand' },
  thirsting: { gear: isWeapon, f: { dmg: 1.09, dur: 0.9 }, good: 'strikes hard', bad: 'and spends itself doing it' },
  heavy: { gear: isWeapon, f: { dmg: 1.05, spd: 0.95 }, good: 'lands like a hammer', bad: 'slow to swing' },
  fragile_gift: { gear: d => !!d.durability, f: { dur: 0.9, ench: 1.1 }, good: 'magic takes to it easily', bad: 'but it is fragile' },
  storied: { gear: d => !!d.durability, f: { ench: 1.08 }, good: 'old words cling to it; enchantment comes easier' },
  warded: { gear: d => !!d.armor, k: 'warding', good: 'turns a little of every blow' },
  mending: { gear: d => !!d.durability, k: 'mending_touch', good: 'mends itself, slowly' },
  far_seeing: { gear: d => DIGS.has(d.tool), k: 'keen_sight', good: 'finds the seam in the stone' },
  ember_bitten: { gear: d => d.tool === 'sword' || d.tool === 'axe', k: 'ember_edge', good: 'warm in the hand; it burns what it cuts' },
  night_edge: { gear: d => d.tool === 'sword' || d.tool === 'axe', k: 'nightbite', good: 'cuts the living deeper' },
  // strong (rare)
  oathbound: { strong: true, gear: d => !!d.durability, f: { dur: 1.15, dmg: 1.08, spd: 1.04 }, good: 'it was sworn on, and it keeps the oath' },
  kingsmark: { strong: true, gear: d => !!d.durability, f: { dur: 1.1, ench: 1.12 }, good: 'made for a crown; it remembers' },
  grave_cold: { strong: true, gear: isWeapon, f: { dmg: 1.1, dur: 0.95 }, k: 'nightbite', good: 'taken from a grave; it cuts the living to the bone', bad: 'it does not like to be kept' },
};
// which traits each place leans to
const TRAIT_LEAN = { evil: ['thirsting', 'night_edge', 'grave_cold', 'heavy'], holy: ['warded', 'mending', 'steadfast', 'kingsmark'], fire: ['ember_bitten', 'heavy'], deep: ['far_seeing', 'steadfast'], sea: ['quick', 'storied'], frost: ['steadfast', 'keen'], wild: ['quick', 'mending'] };
function rollTrait(s, d, origin, strongPlace) {
  const p = IDENT.TRAIT + (strongPlace ? IDENT.TRAIT_PLACE : 0);
  if (roll(s, 21) >= p) return null;
  const strong = roll(s, 22) < IDENT.STRONG / p;
  const fits = Object.entries(TRAITS).filter(([, T]) => !!T.strong === strong && T.gear(d)).map(([k]) => k);
  if (!fits.length) return null;
  const lean = (TRAIT_LEAN[origin] || []).filter(k => fits.includes(k));
  return lean.length && roll(s, 23) < 0.5 ? pick(s, 24, lean) : pick(s, 25, fits);
}
function rollMake(s) { const u = roll(s, 4); return u < 0.06 ? -2 : u < 0.27 ? -1 : u < 0.73 ? 0 : u < 0.94 ? 1 : 2; }   // a bell centred on plain (mean 0)

// ---- the record
// ctx: { place?: 'in a soldier's footlocker', site?: 'in a fallen castle', after?: 'after the fire', origin?: aspect key, fate?: story state,
//        owner?: a name, strong?: bool (an evil or holy place), unique?: force the unique path }
export function makeIdentity(s, id, ctx = {}) {
  s = s >>> 0;
  const d = ITEMS[id] || {}, unique = ctx.unique ?? ((d.maxStack || 64) <= 1);
  const k = craftOf(id), mk = ctx.maker || makerName(s), ag = ctx.age ?? rollAge(s), mq = rollMake(s);
  const or = ctx.origin && ORIGIN_ASP[ctx.origin] ? ctx.origin : null;
  const i = { s, k, mk, ag, mq, w: 0 };
  if (or) i.or = or;
  if (unique) { const tr = rollTrait(s, d, or, !!ctx.strong); if (tr) i.tr = tr; }
  i.ln = storyLine(i, ctx);
  return i;
}
// one line, the world's voice: who made it and when, where it lay, what it saw (the image last)
export function storyLine(i, ctx = {}) {
  const s = i.s, made = pick(s, 31, MADE[i.k] || MADE.hand).replace('{mk}', i.mk), age = AGES[i.ag] || AGES[6];
  const first = `${made[0].toUpperCase()}${made.slice(1)} in the ${age}`;
  const sawKey = ctx.saw && SAW[ctx.saw] ? ctx.saw : i.or && SAW[i.or] && roll(s, 32) < 0.7 ? i.or : ctx.fate && SAW[ctx.fate] && roll(s, 33) < 0.6 ? ctx.fate : 'none';
  const where = [ctx.site, sawKey === ctx.fate ? '' : ctx.after].filter(Boolean).join(' ');   // the fate is told once
  const lay = ctx.place ? `it lay ${ctx.place}${where ? ' ' + where : ''}` : '';
  const saw = pick(s, 34, SAW[sawKey]);
  const owner = ctx.owner && roll(s, 35) < 0.35 ? `; ${ctx.owner} kept it` : '';
  return lay && roll(s, 36) < 0.8 ? `${first}${owner}; ${lay}, and ${saw}.` : `${first}${owner}; ${saw}.`;
}

// ---- stamping a stack (mutates st; returns st). Unique gear gets its own record; a stackable its bucket record.
export function stampIdentity(st, s, ctx = {}) {
  if (!st || ITEMS[st.id] === undefined) return st;
  const e0 = st.ess && typeof st.ess === 'object' ? st.ess : null;
  if (e0?.i) return st;   // a thing keeps the identity it has
  const d = ITEMS[st.id], unique = (d.maxStack || 64) <= 1;
  const i = makeIdentity(s, st.id, { ...ctx, unique });
  const e = e0 ? { ...e0 } : { v: 1, o: null, t: 0, a: {} };
  if (unique && (d.durability || d.armor)) {
    // wear: what the loot already says (st.dmg), else at most light use
    const dur = d.durability || 0;
    if (dur && st.dmg > 0) i.w = st.dmg >= dur * 0.55 ? 3 : st.dmg >= dur * 0.3 ? 2 : 1;
    else if (dur && !ctx.fresh && roll(i.s, 41) < 0.35) { i.w = 1; st.dmg = Math.max(1, Math.floor(dur * (0.04 + 0.08 * roll(i.s, 42)))); }
    // the place's aspect as half a whisper
    if (i.or) { const a = { ...(e.a || {}) }, P = ORIGIN_ASP[i.or]; for (const k of Object.keys(P).sort()) a[k] = Math.max(a[k] || 0, +(IDENT.ORIGIN_MAX * P[k] * (0.5 + 0.5 * roll(i.s, 43))).toFixed(5)); e.a = a; if (!e.o) e.o = i.or; }
    const T = i.tr && TRAITS[i.tr]; if (T?.k && !e.k) e.k = T.k;
    if (!e.o) e.o = 'found';
  }
  e.i = i;
  st.ess = e;
  return st;
}

// a thing bought from one of the folk (ui.js tradeScreen): made by that villager (a name from its seed, the same hand
// on everything it sells), new (no wear), of this age; every sale its own roll (the villager's trade xp and the
// offer's use count make the seed). Only unique gear: bought commons stay plain so they bundle with their kind.
export function stampBought(st, v, o) {
  if (!st || ITEMS[st.id] === undefined || (ITEMS[st.id].maxStack || 64) > 1) return st;
  const vs = (v?.seed >>> 0) || 1, k = ((v?.xp | 0) * 64 + (o?.uses | 0)) | 0;
  const s = Math.floor(hash3(vs | 0, ((o?.tier | 0) * 4099 + (st.id | 0)) | 0, k, 0x7a1e) * 4294967296) >>> 0;
  const prof = String(v?.prof || 'trader').replace(/_/g, ' ');
  return stampIdentity(st, s, { place: `on ${/^[aeiou]/i.test(prof) ? 'an' : 'a'} ${prof}'s bench`, maker: makerName(vs), age: 7, fresh: true, saw: 'new' });
}

// ---- effects: factors around 1 for statDef (src/matstats.js); null when the record changes nothing
export function identityFactors(i) {
  if (!i || typeof i !== 'object') return null;
  const mq = clamp(i.mq | 0, -2, 2), T = i.tr ? TRAITS[i.tr] : null, old = isOld(i.ag);
  if (!mq && !old && !T?.f) return null;
  const f = { dur: 1 + IDENT.MQ.dur * mq, spd: 1 + IDENT.MQ.spd * mq, dmg: 1 + IDENT.MQ.dmg * mq, ench: 1 };
  if (old) { f.ench *= IDENT.OLD.ench; f.dur *= IDENT.OLD.dur; }
  if (T?.f) for (const k in T.f) f[k] *= T.f[k];
  for (const k in f) f[k] = +clamp(f[k], IDENT.MIN, IDENT.MAX).toFixed(4);
  return f;
}
// how rare a thing's identity makes it (stacking.js itemRarity): a trait 2, a strong trait 3, masterwork 1
export const identityRarity = i => !i ? 0 : i.tr && TRAITS[i.tr]?.strong ? 3 : i.tr ? 2 : (i.mq | 0) >= 2 ? 1 : 0;

// ---- words (tiplines.js): the story first, then what it does, never a number
export function identityLines(i, d = {}) {
  if (!i || typeof i !== 'object') return [];
  const L = [], gear = !!(d.durability || d.armor || d.damage);
  const desc = [MAKE_WORDS[clamp(i.mq | 0, -2, 2)], WEAR_WORDS[i.w | 0], isOld(i.ag) ? 'very old' : ''].filter(Boolean);
  if (desc.length) L.push({ text: desc.join(', '), kind: 'note' });
  if (i.ln) L.push({ text: `“${i.ln}”`, kind: 'lore' });
  if (gear) {
    if ((i.mq | 0) > 0) L.push({ text: 'holds up better than its kind', kind: 'good' });
    else if ((i.mq | 0) < 0) L.push({ text: 'wears faster than its kind', kind: 'bad' });
    if (isOld(i.ag)) L.push({ text: 'enchantment comes easier to old things, but it has less life left', kind: 'note' });
    if (i.or && ORIGIN_WORDS[i.or]) L.push({ text: ORIGIN_WORDS[i.or], kind: 'note' });
    const T = i.tr && TRAITS[i.tr];
    if (T) { L.push({ text: T.good, kind: T.strong ? 'rare' : 'good' }); if (T.bad) L.push({ text: T.bad, kind: 'bad' }); }
  }
  return L;
}
