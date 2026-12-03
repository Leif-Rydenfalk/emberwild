// Polarity: the one power model behind every mystical system (Leif: "let Fable design the evil and good system and
// power system and how it plays together ... everything contributes to souls and the mystery and power you're
// building"). Nothing here is ever shown as a number; the player feels it (dread.js, aura.js motes and tones,
// tiplines words) and sees it in what comes out of the bench, the kiln, the chest and the dog.
//
//   placeAt(game, x, y, z, p)   what a spot is, in one record: light / dark (the area field, src/magic/field.js, net
//                               of each other), evil / holy (the place: field, evil-held ruins, the Ember Realm and
//                               the Void, blighted or war-torn land), home (the base around, src/magic/base.js),
//                               wealth (field.power), souls (souls.js), pot (the player's deeds) and shadow (the dark
//                               power a player carried back from evil places, dread.js)
//   evilAt(game, x, y, z)       -> { evil, holy, field }: how evil or holy a spot is, 0..1 each (cached a few seconds)
//   itemPower(stack)            -> { p, pol, tier, soul, q, origin, rank }: what a thing carries, from its essence
//                               (remains carry their creature: a warlord's bone outranks a demon's feather)
//   craftContext(game, p, in)   -> the one context every craft bonus roll reads (aura.js outcome and enchants,
//                               haunt.js haunted making): process power P, haunt strength H, polarity, aspects
// Bounds: every output is 0..1 (or -1..1 for polarity); a neutral place for a new player is all zeros = classic.
// Pure logic (no document, no three.js); runs in the browser, the MP server and node tests. SERVICES.power exposes it.
import { SERVICES } from '../registry.js';
import { auraOf, baseMapOf, processAt } from './aura.js';
import { baseline } from './power.js';
import { topEss, essPower } from './essence.js';
import { CAP_SUM } from './whisper.js';
import { fateFor } from '../structgen/evil.js';

export const POLARITY = {
  REALM_EVIL: { 1: 0.55, 2: 0.3 },   // the Ember Realm is evil ground everywhere; the Void a cold, thin dark
  SITE_EVIL: 0.6, SITE_HOLY: 0.5,    // a ruin a host holds; a sanctum or shrine
  LAND: 0.5,                          // blighted or war-torn land (worldgen columns)
  EVIL_MIN: 0.35, HOLY_MIN: 0.35,     // below this a place is just a place
  SHADOW_IN_CRAFT: 0.5, SOULS_IN_CRAFT: 0.5,
  TTL: 600,                           // ticks (30 s): the evil field in sky.js revisits its 4096 cells on a slow cycle
};
// what each origin leans to (remains carry their own ess.pol; the rest by where they have been)
export const ORIGIN_POL = { haunted: -1, cursed: -1, evil: -1, void: -0.5, ember: -0.4, cave: -0.3, deep: -0.3, city: -0.3, cavern: -0.2, ruin: -0.1, holy: 1, blessed: 1, crystal: 0.6, tree: 0.3, fire: 0.1, frost: -0.1, sea: 0.1, wild: 0.2, charged: 0, made: 0, place: 0, found: 0, remains: 0, mixed: 0 };
const DARK_ASP = ['dark', 'decay', 'poison', 'frailty', 'chill'], LIGHT_ASP = ['light', 'life', 'mend', 'ward', 'luck', 'lore', 'comfort', 'warmth'];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const HOLY_SITES = /sanctum|shrine|temple|monastery|chapel|belfry|ossuary|pilgrim/;   // relic places (structgen/relics.js): the belfry, the ossuary and the pilgrims' graves are kept holy

// ---- the place
const cache = new Map();
export function clearPolarityCache() { cache.clear(); }
// soft (the per-tick callers that ask again: the dread meter, the horror, bold hostiles; performance round 5): a cold
// site (structureAtSoft) or a cold field past the aura's tick budget (soft()) is not worked out here; the answer leaves
// it out and is kept only 20 ticks, and an exact caller (loot, crafting, a kill) never takes such an answer
export function evilAt(game, x, y, z, soft = false) {
  if (!game?.world) return { evil: 0, holy: 0, field: null };
  const w = game.world, dim = w.dim | 0, now = game.ticks | 0;
  const k = dim + '|' + (Math.floor(x) >> 2) + ',' + (Math.floor(y) >> 2) + ',' + (Math.floor(z) >> 2);
  const hit = cache.get(k); if (hit && now - hit.t < (hit.cold ? 20 : POLARITY.TTL) && (soft || !hit.cold)) return hit.v;
  let cold = false, field = null;
  // (round 7) a slow part (over 2 ms) goes into ctx.budget as evil.field / evil.site / evil.fate / evil.col: the 119 ms
  // horror.evil (debian) and the 293-1540 ms dread ticks (Leif's M1) had no name inside evilAt
  const BG = game.budget; let tq = performance.now();
  const lap = (k) => { const n = performance.now(); if (n - tq > 2) BG?.rec('evil.' + k, n - tq, true); tq = n; };
  try { const a = auraOf(game); field = soft && a.soft ? a.soft(x, y + 1, z) : a.at(x, y + 1, z); if (!field && soft && a.soft) cold = true; } catch { field = null; }
  lap('field');
  const good = field?.good || 0, dark = field?.dark || 0;
  let evil = Math.max(0, dark - good), holy = Math.max(0, good - dark);
  if (POLARITY.REALM_EVIL[dim]) evil = Math.max(evil, POLARITY.REALM_EVIL[dim]);
  // the site: a ruin a host holds (occupied castles always), a sanctum
  try {
    const s = soft && game.gen?.structureAtSoft ? game.gen.structureAtSoft(dim, Math.floor(x), Math.floor(z)) : game.gen?.structureAt?.(dim, Math.floor(x), Math.floor(z));
    if (s === undefined && soft && game.gen?.structureAtSoft) cold = true;
    lap(soft ? 'site' : 'siteExact');
    if (s) {
      const kind = typeof s === 'string' ? s : s.kind || s.type || '', story = s.story || s.plan?.story || null;
      const fate = s.ruin || s.story?.ruin || s.plan?.story?.ruin || (s.state === 'occupied' ? 'evil' : story ? fateFor(s, story) : null);
      if (fate === 'evil') evil = Math.max(evil, POLARITY.SITE_EVIL);
      if (HOLY_SITES.test(kind) && !(fate === 'evil')) holy = Math.max(holy, POLARITY.SITE_HOLY);
      lap('fate');
    }
  } catch { /* no generator (tests, MP client) */ }
  // the land: blight and old wars (worldgen columns)
  try { const c = dim === 0 ? game.gen?.col?.(Math.floor(x), Math.floor(z)) : null; if (c) evil = Math.max(evil, POLARITY.LAND * Math.max(c.blight || 0, c.war ? 1 : 0)); } catch { /* not ready */ }
  lap('col');
  if (holy > 0 && evil > 0) { const d = Math.min(holy, evil); holy -= d * 0.5; evil -= d * 0.5; }   // a desecrated shrine is neither
  const v = { evil: +clamp(evil, 0, 1).toFixed(4), holy: +clamp(holy, 0, 1).toFixed(4), field };
  if (cache.size > 16384) { let n = 4096; for (const key of cache.keys()) { cache.delete(key); if (--n <= 0) break; } }   // drop the oldest quarter (it was cleared whole at 2048, below the sky field's 4096 cells: every call missed)
  cache.set(k, cold ? { t: now, v, cold } : { t: now, v });
  return v;
}
// everything a spot is, for the player p (any part may be 0)
export function placeAt(game, x, y, z, p) {
  const e = evilAt(game, x, y, z), f = e.field, home = homeAt(game, x, y, z);
  const souls = clamp(typeof SERVICES.soulLuck === 'function' ? SERVICES.soulLuck() : 0, 0, 1);
  const shadow = clamp(p?.pot?.shadow || 0, 0, 1);
  return {
    light: f?.good || 0, dark: f?.dark || 0, pol: +((f?.good || 0) - (f?.dark || 0)).toFixed(4),
    evil: e.evil, holy: e.holy, home, wealth: f?.power || 0, souls, pot: baseline(p), shadow,
    mag: Math.max(f?.mag || 0, e.evil, e.holy, home), field: f,
  };
}
export function homeAt(game, x, y, z) { try { return baseMapOf().at(game.world, x, y, z, game.ticks | 0).power || 0; } catch { return 0; } }
export const isEvil = e => (e?.evil || 0) >= POLARITY.EVIL_MIN;
export const isHoly = e => (e?.holy || 0) >= POLARITY.HOLY_MIN;

// ---- the thing
// polarity of an essence record: remains say it themselves; otherwise the origin, then the aspects
export function essPolarity(e) {
  if (!e) return 0;
  if (typeof e.pol === 'number') return clamp(e.pol, -1, 1);
  if (e.o && ORIGIN_POL[e.o]) return ORIGIN_POL[e.o];
  const a = e.a || {}; let d = 0, l = 0;
  for (const k of DARK_ASP) d += a[k] || 0; for (const k of LIGHT_ASP) l += a[k] || 0;
  return d + l > 0 ? +clamp((l - d) / (l + d), -1, 1).toFixed(3) : 0;
}
// what a stack carries (its top item): power p, polarity, tier, soul weight, make and one rank to compare by
export function itemPower(st) {
  const e = topEss(st);
  if (!e) return { p: 0, pol: 0, tier: 0, soul: 0, q: 0, origin: null, rank: 0 };
  const tier = clamp(e.t | 0, 0, 3), soul = Math.max(0, e.soul || 0), q = Math.max(0, e.q || 0), p = clamp(e.p || 0, 0, 1);
  const rank = tier + 2 * q + 2 * p + Math.min(2, soul / 25) + essPower(e) / CAP_SUM;
  return { p, pol: essPolarity(e), tier, soul, q, origin: e.o || null, rank: +rank.toFixed(3), words: e.w || null, from: e.from || null };
}
export const rankOf = (a, b) => itemPower(b).rank - itemPower(a).rank;   // sort: the strongest first
export const strongest = stacks => (stacks || []).filter(Boolean).sort(rankOf)[0] || null;

// ---- making
// the one context for every bonus roll at a bench: the process (base, surroundings, inputs), the haunt strength
// (what you carry, the place's dark and power, your souls and the shadow you brought home), the polarity
export function craftContext(game, p, inputs) {
  if (!game || !p?.pos) return { P: 0, H: 0, pol: 0, aspects: {}, cursed: false, place: null, pr: null };
  const pr = processAt(game, p.pos.x, p.pos.y, p.pos.z, p, inputs);
  const place = placeAt(game, p.pos.x, p.pos.y, p.pos.z, p), f = place.field;
  let inPol = 0, n = 0; for (const s of inputs || []) if (s) { inPol += itemPower(s).pol; n++; }
  const pol = clamp(0.5 * place.pol + 0.5 * (n ? inPol / n : 0) - 0.3 * place.shadow + 0.3 * (p.pot?.grace || 0), -1, 1);   // grace: the light lean claimed relics give (parity/claims.js)
  const aspects = { ...(f?.asp || {}) };
  return { P: pr.s, H: clamp(1 - (1 - POLARITY.SHADOW_IN_CRAFT * place.shadow) * (1 - POLARITY.SOULS_IN_CRAFT * place.souls), 0, 1), pol: +pol.toFixed(4), aspects, cursed: place.evil >= POLARITY.EVIL_MIN || place.shadow > 0.6, place, pr };
}

SERVICES.power = { at: placeAt, evilAt, itemPower, essPolarity, rankOf, strongest, craftContext, isEvil, isHoly };
