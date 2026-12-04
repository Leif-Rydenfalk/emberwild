// Villager respect, leadership, and better trades.
// Leif Rydenfalk (2026-12-04): "when you kill amonter and save villagers and they are nearby they start respecitng
// you as aleader and your power increases and tehy give you beetter trade and give you a buf with better trdes."
//
// Pure DOM-free module (safe on server and in Node tests). Hooks into:
//   - src/realm/standing.js   (standing, deed, RS.rumours, pledged)
//   - src/magic/power.js      (addDeed: rescue, leadership, feast -> player.pot power rises)
//   - src/mobs/folk.js        (FOLK_STATE, gossipV, gossipOf, folkEntity, spawnFolk, makeFolk)
//   - src/trades.js           (price, takeAmount: standing stages + Grateful buff)
//   - src/decor.js            (sigil banners honouring the leader by the bell)
//   - src/villagers/build.js  (makeJob, groundAt: village wall, watch post, farm projects)
//   - src/army/followers.js   (volunteers from Protector onward)
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { system, SERVICES } from '../registry.js';
import { standing, deed, bucket, keyOf, pkeyOf, pledged, RS, ST, placeAt } from '../realm/standing.js';
import { addDeed } from '../magic/power.js';
import { FOLK_STATE as S, gossipV, gossipOf, folkEntity, spawnFolk, makeFolk, pidOf } from '../mobs/folk.js';
import { profOf } from '../trades.js';
import { mulberry } from '../noise.js';
import { DECOR, dkey, markDirty } from '../decor.js';
import { groundAt } from './build.js';
import { planExpansionJob } from './expand.js';

// ---------- stages & tuning ----------
export const RESPECT_STAGES = ['stranger', 'helper', 'protector', 'champion', 'leader'];
export const STAGE_LABELS = ['Stranger', 'Helper', 'Protector', 'Champion', 'Leader'];
// Minimum standing { r: respect, t: trust, k: known } for each stage (or settlement pledged -> leader)
export const STAGE_THRESHOLDS = [
  { r: 0,    t: 0,    k: 0 },
  { r: 0.22, t: 0.24, k: 0.12 }, // helper
  { r: 0.40, t: 0.36, k: 0.24 }, // protector
  { r: 0.58, t: 0.48, k: 0.38 }, // champion
  { r: 0.76, t: 0.60, k: 0.52 }, // leader
];
// Trade price cuts by standing stage (0..4) and Grateful buff level (1..5)
export const STAGE_BUY_CUT = [0, 0.05, 0.12, 0.20, 0.28];
export const gratefulCut = lvl => (lvl > 0 ? Math.min(0.35, 0.15 + 0.05 * (lvl - 1)) : 0);

export const RESPECT = {
  witnessR: 24,            // blocks within which a villager can witness a monster kill
  directR: 10,             // monster this close to a villager counts as a direct rescue
  earshotR: 6,             // always aware when a monster dies this close
  childMul: 1.8,           // saving a child weighs more
  injuredMul: 1.7,         // saving an injured villager weighs more
  directMul: 1.6,          // monster directly threatening/panicking them
  gratefulTicks: 6000,     // 5 minutes for a standard rescue blessing
  feastTicks: 18000,       // 15 minutes for a Feast of Thanks blessing
  feastScore: 4.5,         // rescue score within window that triggers a Feast of Thanks
  feastWindow: 600,        // 30 s combat window to accumulate a big rescue
  feastCd: 12000,          // 10 min cooldown between feasts per settlement
  giftCd: 2400,            // 2 min cooldown per villager for on-the-spot rescue gifts
  warnCd: 48000,           // 2 days before a harm warning expires
  runnerEvery: 40,
  runnerThreatR: 28,
  runnerMinD: 14,
  runnerMaxD: 96,
  runnerCd: 1800,          // 90 s between runner alerts per village
  doorR: 3.2,              // player distance from a village door for it to open respectfully
  doorFolkR: 8.5,          // a villager within this range opens/holds the door
  creditChampion: 16,      // max emerald credit at Champion
  creditLeader: 40,        // max emerald credit at Leader
  debtGrace: 120000,       // 5 game days before overdue debt reminder
  commissionTicks: 24000,  // 1 game day for standard commission
  masterCommissionTicks: 36000,
  caravanEvery: 200,
  caravanCd: 36000,        // 1.5 game days between honour caravans seeking the player
  caravanStay: 36000,
};

// ---------- state (persisted via villager_respect system) ----------
export const RESP = {
  stage: {},        // sid -> highest reached stage per player key: { [pkey]: { [sid]: stage } }
  deeds: {},        // sid -> { spider: n, raider: n, undead: n, horror: n, beast: n }
  saved: {},        // sid -> [{ fid, name, family, by, count, asChild, injured, lastTick }]
  window: {},       // sid -> { score, at, count }
  feastAt: {},      // sid -> last feast tick
  warned: {},       // `${pkey}:${sid}` -> { at, count, raidAbandon }
  debt: {},         // `${pkey}:${sid}` -> { owed, since, reminded }
  commissions: {},  // `${pkey}:${fid}` -> { sid, fid, prof, item, name, cost, due, ready, ench, lore, maker }
  banners: {},      // sid -> [[x, y, z], ...] honour sigil banners placed
  runnerAt: {},     // sid -> last tick a runner/bell alert fired
  openDoors: [],    // [{ x, y, z, at }] doors opened respectfully for the leader
  caravanAt: -1e9,  // last tick an honour caravan sought out the player
  honourCaravan: null,
  projects: {},     // `${sid}:${kind}` -> last tick requested
  hooksInstalled: null,
};

export function resetRespect() {
  RESP.stage = {}; RESP.deeds = {}; RESP.saved = {}; RESP.window = {}; RESP.feastAt = {};
  RESP.warned = {}; RESP.debt = {}; RESP.commissions = {}; RESP.banners = {};
  RESP.runnerAt = {}; RESP.openDoors = []; RESP.caravanAt = -1e9; RESP.honourCaravan = null;
  RESP.projects = {}; RESP.hooksInstalled = null;
}

// ---------- deterministic dark-fantasy folk & family names ----------
const FIRST_NAMES = [
  'Maren', 'Bram', 'Tove', 'Sola', 'Halvar', 'Astrid', 'Orin', 'Freya', 'Kael', 'Eira',
  'Torin', 'Hilda', 'Viggo', 'Signe', 'Aldric', 'Nora', 'Fen', 'Ylva', 'Rowan', 'Bera',
  'Ulf', 'Runa', 'Garrick', 'Asta', 'Oswin', 'Soren', 'Kira', 'Leifur', 'Edith', 'Caleb',
];
const HOUSE_NAMES = [
  'Ash-Hearth', 'Mossgate', 'Millbrook', 'Briarwood', 'Stonewell', 'Pineward',
  'Frostvale', 'Ironbark', 'Reedhollow', 'Duskfield', 'Thornwatch', 'Ambercroft',
];
export function folkName(v) {
  if (!v) return 'a villager';
  if (v.name) return v.name;
  const s = (v.seed ?? v.fid ?? 1) >>> 0;
  return FIRST_NAMES[s % FIRST_NAMES.length];
}
export function familyName(v) {
  if (!v) return 'the hearth';
  const s = ((v.seed ?? v.fid ?? 1) >>> 4) >>> 0;
  return HOUSE_NAMES[s % HOUSE_NAMES.length];
}
export function fullFolkName(v) { return `${folkName(v)} of ${familyName(v)}`; }

// ---------- standing stage helpers ----------
export function stageFromStanding(s, isPledged = false) {
  if (!s) return 0;
  let st = 0;
  for (let i = 1; i < STAGE_THRESHOLDS.length; i++) {
    const th = STAGE_THRESHOLDS[i];
    if (s.respect >= th.r && s.trust >= th.t && s.known >= th.k) st = i;
  }
  if (isPledged && s.trust >= 0.45) st = Math.max(st, 4);
  return st;
}
export function respectStage(g, who, pkey = pkeyOf(g)) {
  const s = standing(g, who, pkey);
  let sid = null;
  if (typeof who === 'string') sid = who.replace(/^s:/, '');
  else if (who?.folk?.sid) sid = who.folk.sid;
  else if (who?.sid) sid = who.sid;
  else if (who?.id) sid = String(who.id);
  const k = sid != null ? keyOf(g, 's:' + sid) : null;
  const rawSid = k?.startsWith('s:') ? k.slice(2) : sid;
  const isPledged = rawSid != null && pledged(g, rawSid, pkey);
  const stage = stageFromStanding(s, isPledged);
  return { stage, name: RESPECT_STAGES[stage], label: STAGE_LABELS[stage], standing: s, pledged: isPledged };
}
// Cached per-settlement respect stage (refreshed every 20 ticks or on deed/promotion) so AI.folk stays O(1) per tick
export function cachedStage(g, sid, pkey = pkeyOf(g)) {
  if (!sid) return 0;
  const s = S.settlements[sid];
  const ticks = g?.ticks | 0;
  if (s && s._rStageT === (ticks >> 4) && s._rStageP === pkey) return s._rStage;
  const st = respectStage(g, sid, pkey).stage;
  if (s) { s._rStage = st; s._rStageT = ticks >> 4; s._rStageP = pkey; }
  return st;
}
function invalidateStageCache(sid) {
  const s = sid && S.settlements[sid];
  if (s) s._rStageT = -1;
}
function liveFolkEntity(g, v) {
  const e = folkEntity(v.fid);
  if (e && !e.dead) return e;
  return (g.entities?.list || []).find(o => o && !o.dead && o.folk === v) || null;
}
export function highestStage(g, pkey = pkeyOf(g)) {
  let best = 0;
  for (const s of Object.values(S.settlements)) {
    const st = respectStage(g, s.id, pkey).stage;
    if (st > best) best = st;
  }
  const B0 = bucket(g, pkey);
  for (const k of Object.keys(B0.recs || {})) {
    if (!k.startsWith('s:')) continue;
    const st = respectStage(g, k, pkey).stage;
    if (st > best) best = st;
  }
  return best;
}

// ---------- line of sight & witness scoring (A.1) ----------
const hyp = (a, b) => Math.hypot(a, b);
const blocksSight = id => id > 0 && !!BLOCKS[id]?.solid && !BLOCKS[id]?.transparent && !BLOCKS[id]?.door && !/glass|fence|bars|leaves|torch|lantern/.test(BLOCKS[id]?.name || '');

export function hasSight(world, x0, y0, z0, x1, y1, z1) {
  if (!world?.get) return true;
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1.5) return true;
  const steps = Math.min(24, Math.ceil(dist * 1.5));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const id = world.get(Math.floor(x0 + dx * t), Math.floor(y0 + dy * t), Math.floor(z0 + dz * t));
    if (id < 0) continue;
    if (blocksSight(id)) return false;
  }
  return true;
}

export function monsterWeight(mob) {
  if (!mob) return 1;
  if (mob.def?.boss) return 3.0;
  if (mob.elite) return 2.0;
  if (mob.def?.raider || mob.raid) return 1.5;
  if ((mob.maxHealth || mob.def?.health || 20) >= 30) return 1.3;
  return 1.0;
}

export function classifyMonster(mob) {
  const t = String(mob?.type || mob?.def?.name || '').toLowerCase();
  if (/spider|crawler|web|arach|silkmoth/.test(t)) return 'spider';
  if (mob?.def?.raider || mob?.raid || /reaver|cleaver|hexwright|ironhorn|pillager|vindicator|ravager|evoker|bog_crone/.test(t)) return 'raider';
  if (mob?.def?.undead || /zombie|mirewalker|skeleton|bone|hollowed|drowned|husk|wither|cinder|bog_body|grave/.test(t)) return 'undead';
  if (/warden|stalker|horror|void|shadow|phantom|ghost|wraith|ghast|shrieker/.test(t)) return 'horror';
  return 'beast';
}

export function witnessWeight(ent, mob, ticks = 0) {
  const v = ent.folk;
  if (!v) return 0;
  const d = Math.hypot(ent.pos.x - mob.pos.x, ent.pos.z - mob.pos.z);
  let w = 1.0;
  const direct = d <= RESPECT.directR || (v.panicAt !== undefined && ticks - v.panicAt <= 200) || mob.ai?.target === ent;
  if (direct) w *= RESPECT.directMul;
  if (v.baby) w *= RESPECT.childMul;
  const maxHp = ent.maxHealth || ent.def?.health || 20;
  if (ent.health < maxHp * 0.75) w *= RESPECT.injuredMul;
  return +w.toFixed(3);
}

// Find all living, awake villagers who saw (or were directly threatened by) the monster kill
export function findWitnesses(g, mob) {
  const E = g.entities?.list;
  if (!E || !mob?.pos) return [];
  const out = [], ticks = g.ticks | 0;
  for (const e of E) {
    if (!e || e.dead || !e.folk || e.folk.wayfarer || e.folk.hidden || e.folk.alive === false) continue;
    if (e.folk.act?.name === 'sleep' || e.mesh?.rotation?.x) continue; // asleep: did not witness the fight
    const d = Math.hypot(e.pos.x - mob.pos.x, e.pos.z - mob.pos.z);
    if (d > RESPECT.witnessR || Math.abs(e.pos.y - mob.pos.y) > 10) continue;
    const aware = d <= RESPECT.earshotR || hasSight(g.world, e.pos.x, e.pos.y + 1.4, e.pos.z, mob.pos.x, mob.pos.y + 1.0, mob.pos.z);
    if (!aware) continue;
    const weight = witnessWeight(e, mob, ticks);
    out.push({ ent: e, folk: e.folk, d, weight, child: !!e.folk.baby, injured: e.health < (e.maxHealth || e.def?.health || 20) * 0.75 });
  }
  out.sort((a, b) => b.weight - a.weight || a.d - b.d);
  return out;
}

// ---------- on-the-spot rescue gift (B.2) ----------
const RESCUE_GIFTS = {
  farmer: [['bread', 3], ['golden_carrot', 1], ['apple', 3]],
  butcher: [['cooked_pork', 2], ['cooked_chicken', 3], ['bread', 2]],
  fisherman: [['cooked_silverfin', 2], ['bread', 2]],
  weaponsmith: [['iron_sword', 1], ['lumen_shard', 2], ['iron_ingot', 2]],
  armorer: [['shield', 1], ['lumen_shard', 2], ['iron_ingot', 2]],
  toolsmith: [['iron_pickaxe', 1], ['iron_axe', 1], ['lumen_shard', 2]],
  fletcher: [['arrow', 12], ['bow', 1], ['lumen_shard', 1]],
  cleric: [['lumen_shard', 2], ['sunshard', 1], ['torch', 6]],
  librarian: [['lumen_shard', 2], ['book', 1], ['lantern', 1]],
  cartographer: [['compass', 1], ['lumen_shard', 2], ['torch', 6]],
  mason: [['lumen_shard', 2], ['stone_bricks', 8]],
  shepherd: [['lumen_shard', 1], ['bread', 2], ['white_wool', 3]],
  leatherworker: [['leather', 3], ['lumen_shard', 1]],
  none: [['bread', 2], ['lumen_shard', 1], ['apple', 2]],
};
export function pickRescueGift(prof, weight, seed) {
  const pool = RESCUE_GIFTS[profOf(prof)] || RESCUE_GIFTS.none;
  // Big rescue prefers emeralds or tools
  if (weight >= 2.2 && B.lumen_shard !== undefined) return ['lumen_shard', Math.min(5, Math.max(2, Math.round(weight)))];
  for (let i = 0; i < pool.length; i++) {
    const pick = pool[(seed + i) % pool.length];
    if (B[pick[0]] !== undefined) return pick;
  }
  return B.bread !== undefined ? ['bread', 2] : B.lumen_shard !== undefined ? ['lumen_shard', 1] : null;
}

export function giveRescueGift(g, ent, weight) {
  const v = ent?.folk, p = g.player;
  if (!v || !p || v.baby) return null;
  const ticks = g.ticks | 0;
  if (v.rescueGiftAt !== undefined && ticks - v.rescueGiftAt < RESPECT.giftCd) return null;
  const pick = pickRescueGift(v.prof || 'none', weight, (v.seed ^ ticks) >>> 0);
  if (!pick) return null;
  const id = B[pick[0]];
  if (id === undefined) return null;
  v.rescueGiftAt = ticks;
  const left = p.give ? p.give(id, pick[1]) : pick[1];
  if (left > 0) g.entities?.dropItem?.(id, left, ent.pos.x, ent.pos.y + 1.0, ent.pos.z);
  g.particles?.hearts?.(ent.pos.x, ent.pos.y + 2.1, ent.pos.z, 4);
  g.particles?.glints?.(ent.pos.x, ent.pos.y + 1.8, ent.pos.z, 0xf5c85c, 6, 0.4);
  g.audio?.play?.('pop');
  return { item: pick[0], id, n: pick[1], from: folkName(v) };
}

// ---------- personal saved-villager offer (B.6), deed offers (B.5), leader hidden stock (B.4) ----------
const resolveItem = n => (Array.isArray(n) ? n.map(resolveItem).find(x => x !== undefined) : typeof n === 'number' ? n : B[n]);
function makeOffer(giveName, gn, takeName, tn, o = {}) {
  const gid = resolveItem(giveName), tid = resolveItem(takeName);
  if (gid === undefined || tid === undefined) return null;
  const offer = {
    give: { id: gid, n: Math.max(1, gn) },
    take: { id: tid, n: Math.max(1, tn) },
    uses: 0, max: o.max ?? 6, xp: o.xp ?? 10, demand: 0, tier: 0,
    mult: o.mult ?? 0.05, specialTag: o.tag || 'saved',
  };
  if (o.buy) offer.buy = true;
  if (o.ench) offer.take.ench = o.ench;
  if (o.name) offer.take.name = o.name;
  if (o.lore) offer.take.lore = o.lore;
  if (o.give2) { const g2 = resolveItem(o.give2); if (g2 !== undefined) offer.give2 = { id: g2, n: o.g2n || 1 }; }
  return offer;
}

const PERSONAL_POOLS = {
  farmer:       [['lumen_shard', 1, 'golden_apple', 1, { max: 3 }], ['lumen_shard', 1, 'golden_carrot', 4, { max: 6 }]],
  butcher:      [['lumen_shard', 1, 'cooked_pork', 10, { max: 8 }], ['raw_pork', 4, 'lumen_shard', 2, { buy: true, max: 8 }]],
  fisherman:    [['lumen_shard', 2, 'cooked_silverfin', 10, { max: 6 }], ['lumen_shard', 4, 'fishing_rod', 1, { max: 2, ench: { lure: 2 } }]],
  weaponsmith:  [['lumen_shard', 4, 'iron_sword', 1, { max: 2, ench: { sharpness: 2 } }], ['lumen_shard', 9, 'skycrystal_sword', 1, { max: 1, ench: { sharpness: 2 } }]],
  armorer:      [['lumen_shard', 3, 'shield', 1, { max: 2, ench: { unbreaking: 2 } }], ['lumen_shard', 6, 'iron_chestplate', 1, { max: 2, ench: { protection: 2 } }]],
  toolsmith:    [['lumen_shard', 4, 'iron_pickaxe', 1, { max: 2, ench: { efficiency: 2, unbreaking: 2 } }], ['lumen_shard', 8, 'skycrystal_pickaxe', 1, { max: 1, ench: { efficiency: 2 } }]],
  fletcher:     [['lumen_shard', 1, 'arrow', 24, { max: 8 }], ['lumen_shard', 4, 'bow', 1, { max: 2, ench: { power: 2 } }]],
  cleric:       [['lumen_shard', 2, 'xp_bottle', 2, { max: 6 }], ['lumen_shard', 3, 'potion', 1, { max: 4 }]],
  librarian:    [['lumen_shard', 4, 'name_tag', 1, { max: 3 }], ['lumen_shard', 3, 'lantern', 4, { max: 6 }]],
  cartographer: [['lumen_shard', 2, 'compass', 1, { max: 3 }], ['lumen_shard', 6, 'void_eye', 1, { max: 2 }]],
  mason:        [['lumen_shard', 1, 'stone_bricks', 16, { max: 10 }], ['stone', 10, 'lumen_shard', 2, { buy: true, max: 10 }]],
  shepherd:     [['lumen_shard', 1, 'bed', 1, { max: 3 }], ['lumen_shard', 1, 'banner', 2, { max: 4 }]],
  leatherworker:[['lumen_shard', 3, 'saddle', 1, { max: 2 }], ['leather', 3, 'lumen_shard', 2, { buy: true, max: 8 }]],
  none:         [['lumen_shard', 1, 'bread', 8, { max: 6 }], ['lumen_shard', 2, 'golden_apple', 1, { max: 2 }]],
};

export function ensurePersonalOffer(v, pkey = 'p') {
  if (!v || v.baby || v.simple) return null;
  v.personalOffers ||= {};
  if (v.personalOffers[pkey]) return v.personalOffers[pkey];
  const prof = profOf(v.prof) || 'none';
  const pool = PERSONAL_POOLS[prof] || PERSONAL_POOLS.none;
  const r = mulberry(((v.seed >>> 0) ^ 0x51a7e1) >>> 0);
  const start = Math.floor(r() * pool.length);
  for (let i = 0; i < pool.length; i++) {
    const [g, gn, t, tn, opts] = pool[(start + i) % pool.length];
    const offer = makeOffer(g, gn, t, tn, { ...opts, tag: 'saved', lore: `Kept for you by ${folkName(v)}` });
    if (offer) { v.personalOffers[pkey] = offer; return offer; }
  }
  return null;
}

// B.5: Trades unlocked by the kinds of monsters you drove off for this village
const DEED_TRADES = {
  spider: {
    profs: new Set(['shepherd', 'fletcher', 'leatherworker']),
    offers: [
      ['string', 6, 'lumen_shard', 2, { buy: true, max: 8, tag: 'deed', lore: 'Silk bought at a hunter\'s rate' }],
      ['lumen_shard', 2, 'banner', 2, { max: 4, tag: 'deed', lore: 'Woven from spider-silk thread' }],
      ['lumen_shard', 2, 'bed', 1, { max: 3, tag: 'deed', lore: 'Fine silk-quilted bedding' }],
    ],
  },
  raider: {
    profs: new Set(['weaponsmith', 'armorer', 'fletcher', 'toolsmith']),
    offers: [
      ['lumen_shard', 5, 'iron_sword', 1, { max: 2, ench: { sharpness: 3 }, tag: 'deed', lore: 'Tempered against raiders' }],
      ['lumen_shard', 4, 'shield', 1, { max: 2, ench: { unbreaking: 3 }, tag: 'deed', lore: 'Iron-bound war shield' }],
      ['lumen_shard', 2, 'tipped_arrow', 8, { max: 6, tag: 'deed', lore: 'Fletched for the defence' }],
    ],
  },
  undead: {
    profs: new Set(['cleric', 'librarian', 'weaponsmith']),
    offers: [
      ['lumen_shard', 2, 'sunshard', 2, { max: 6, tag: 'deed', lore: 'Light against the risen' }],
      ['lumen_shard', 2, 'glow_lamp', 2, { max: 6, tag: 'deed', lore: 'Wards the threshold' }],
      ['lumen_shard', 3, 'xp_bottle', 2, { max: 6, tag: 'deed', lore: 'Distilled from hallowed ash' }],
    ],
  },
  horror: {
    profs: new Set(['cleric', 'cartographer', 'librarian', 'armorer']),
    offers: [
      ['lumen_shard', 4, 'dusk_membrane', 2, { max: 4, tag: 'deed', lore: 'Salvaged from the deep dusk' }],
      ['lumen_shard', 6, 'void_eye', 1, { max: 2, tag: 'deed', lore: 'Gifted to one who faced the dark' }],
      ['lumen_shard', 2, 'lantern', 4, { max: 6, tag: 'deed', lore: 'Steady flame against dread' }],
    ],
  },
  beast: {
    profs: new Set(['butcher', 'leatherworker', 'farmer', 'mason']),
    offers: [
      ['lumen_shard', 1, 'cooked_pork', 8, { max: 8, tag: 'deed', lore: 'Hunter\'s share' }],
      ['lumen_shard', 3, 'saddle', 1, { max: 2, tag: 'deed', lore: 'Cured from wild hide' }],
      ['lumen_shard', 1, 'bread', 8, { max: 8, tag: 'deed', lore: 'Safe-field harvest' }],
    ],
  },
};

// B.4: Hidden stock shown only to Champions (1 offer) and Leaders (2 offers)
const HIDDEN_STOCK = {
  weaponsmith:  [['lumen_shard', 12, 'skycrystal_sword', 1, { max: 1, ench: { sharpness: 3, unbreaking: 2 } }], ['lumen_shard', 10, 'skycrystal_axe', 1, { max: 1, ench: { sharpness: 2 } }]],
  armorer:      [['lumen_shard', 14, 'skycrystal_chestplate', 1, { max: 1, ench: { protection: 3 } }], ['lumen_shard', 10, 'skycrystal_helmet', 1, { max: 1, ench: { protection: 2 } }]],
  toolsmith:    [['lumen_shard', 11, 'skycrystal_pickaxe', 1, { max: 1, ench: { efficiency: 3, unbreaking: 2 } }], ['lumen_shard', 6, 'skycrystal', 1, { max: 3 }]],
  cleric:       [['lumen_shard', 4, 'golden_apple', 1, { max: 3 }], ['lumen_shard', 5, 'dusk_membrane', 2, { max: 3 }]],
  librarian:    [['lumen_shard', 5, 'xp_bottle', 4, { max: 4 }], ['lumen_shard', 8, 'name_tag', 2, { max: 2 }]],
  cartographer: [['lumen_shard', 7, 'void_eye', 1, { max: 2 }], ['lumen_shard', 6, 'skycrystal', 1, { max: 3 }]],
  farmer:       [['lumen_shard', 3, 'golden_apple', 1, { max: 4 }], ['lumen_shard', 2, 'golden_carrot', 6, { max: 6 }]],
  fletcher:     [['lumen_shard', 8, 'bow', 1, { max: 1, ench: { power: 3, unbreaking: 2 } }], ['lumen_shard', 3, 'tipped_arrow', 12, { max: 4 }]],
  butcher:      [['lumen_shard', 2, 'cooked_pork', 12, { max: 6 }], ['lumen_shard', 4, 'golden_apple', 1, { max: 2 }]],
  fisherman:    [['lumen_shard', 6, 'fishing_rod', 1, { max: 1, ench: { luck: 3, lure: 2 } }], ['lumen_shard', 3, 'cooked_silverfin', 12, { max: 6 }]],
  mason:        [['lumen_shard', 4, 'lumen_pillar', 2, { max: 4 }], ['lumen_shard', 2, 'quartz_block', 4, { max: 6 }]],
  shepherd:     [['lumen_shard', 2, 'banner', 3, { max: 4 }], ['lumen_shard', 4, 'bed', 2, { max: 3 }]],
  leatherworker:[['lumen_shard', 4, 'saddle', 1, { max: 2 }], ['lumen_shard', 6, 'leather_chestplate', 1, { max: 2, ench: { protection: 3 } }]],
  none:         [['lumen_shard', 4, 'golden_apple', 1, { max: 2 }], ['lumen_shard', 6, 'skycrystal', 1, { max: 2 }]],
};

export function extraOffersFor(g, s, v, pkey = pkeyOf(g)) {
  if (!v || v.wayfarer || v.simple) return [];
  const out = [];
  const prof = profOf(v.prof) || 'none';
  // 1. Saved villager's own personal offer (B.6)
  if (v.savedBy?.[pkey]) {
    const po = ensurePersonalOffer(v, pkey);
    if (po) out.push(po);
  }
  // 2. Trades by deed at this village (B.5)
  const sid = s?.id || v.sid;
  const deeds = sid ? RESP.deeds[sid] : null;
  if (deeds) {
    v._deedOffers ||= {};
    for (const [cat, count] of Object.entries(deeds)) {
      if (!(count > 0)) continue;
      const spec = DEED_TRADES[cat];
      if (!spec || !spec.profs.has(prof)) continue;
      const k = `${cat}:${prof}`;
      if (!v._deedOffers[k]) {
        const pick = spec.offers[(v.seed >>> 0) % spec.offers.length];
        v._deedOffers[k] = makeOffer(pick[0], pick[1], pick[2], pick[3], pick[4]);
      }
      if (v._deedOffers[k]) out.push(v._deedOffers[k]);
    }
  }
  // 3. Hidden stock for Champions & Leaders (B.4)
  const stage = respectStage(g, s ? s.id : v, pkey).stage;
  if (stage >= 3) {
    const count = stage >= 4 ? 2 : 1;
    const pool = HIDDEN_STOCK[prof] || HIDDEN_STOCK.none;
    v._leaderOffers ||= [];
    for (let i = 0; i < Math.min(count, pool.length); i++) {
      if (!v._leaderOffers[i]) {
        const [gn, gcnt, tn, tcnt, opts] = pool[i];
        v._leaderOffers[i] = makeOffer(gn, gcnt, tn, tcnt, { ...opts, tag: 'leader', lore: 'Hidden stock kept for our leader' });
      }
      if (v._leaderOffers[i]) out.push(v._leaderOffers[i]);
    }
  }
  return out;
}

// ---------- credit for trusted leaders (B.7) ----------
const dkeyOf = (pkey, sid) => `${pkey}:${sid}`;
export function debtOf(g, sid, pkey = pkeyOf(g)) {
  return sid ? (RESP.debt[dkeyOf(pkey, sid)]?.owed || 0) : 0;
}
export function creditLimit(g, sid, pkey = pkeyOf(g)) {
  if (!sid) return 0;
  const w = RESP.warned[dkeyOf(pkey, sid)];
  if (w && w.count >= 2 && ((g?.ticks | 0) - w.at) < RESPECT.warnCd) return 0;
  const { stage } = respectStage(g, sid, pkey);
  if (stage >= 4) return RESPECT.creditLeader;
  if (stage >= 3) return RESPECT.creditChampion;
  return 0;
}
export function canUseCredit(g, sid, shortfall, pkey = pkeyOf(g)) {
  if (!sid || shortfall <= 0) return false;
  return debtOf(g, sid, pkey) + shortfall <= creditLimit(g, sid, pkey);
}
export function recordDebt(g, sid, amount, pkey = pkeyOf(g)) {
  if (!sid || amount <= 0) return 0;
  const k = dkeyOf(pkey, sid);
  const rec = (RESP.debt[k] ||= { owed: 0, since: g?.ticks | 0, reminded: 0 });
  if (rec.owed === 0) rec.since = g?.ticks | 0;
  rec.owed += amount;
  return rec.owed;
}
export function repayDebt(g, sid, amount, pkey = pkeyOf(g)) {
  if (!sid || amount <= 0) return { paid: 0, remaining: 0, cleared: false };
  const k = dkeyOf(pkey, sid), rec = RESP.debt[k];
  if (!rec || rec.owed <= 0) return { paid: 0, remaining: 0, cleared: false };
  const paid = Math.min(rec.owed, amount);
  rec.owed -= paid;
  const cleared = rec.owed <= 0;
  if (cleared) {
    delete RESP.debt[k];
    deed(g, 'promise_kept', 1, 's:' + sid, pkey);
    g.ui?.toast?.('Your debt is settled. The folk nod in quiet respect.', 'realm-say');
  }
  return { paid, remaining: rec.owed || 0, cleared };
}

// ---------- commissions: order a named masterwork item (B.8) ----------
const COMMISSIONS = {
  weaponsmith:  { item: 'skycrystal_sword', alt: 'iron_sword', cost: 8, title: 'Hearth-Blade', ench: { sharpness: 3, unbreaking: 2 }, ticks: RESPECT.masterCommissionTicks },
  armorer:      { item: 'skycrystal_chestplate', alt: 'iron_chestplate', cost: 10, title: 'Warden Plate', ench: { protection: 3, unbreaking: 2 }, ticks: RESPECT.masterCommissionTicks },
  toolsmith:    { item: 'skycrystal_pickaxe', alt: 'iron_pickaxe', cost: 8, title: 'Deep-Delver Pick', ench: { efficiency: 3, unbreaking: 2 }, ticks: RESPECT.masterCommissionTicks },
  fletcher:     { item: 'bow', alt: 'crossbow', cost: 6, title: 'Watchtower Bow', ench: { power: 3, unbreaking: 2 }, ticks: RESPECT.commissionTicks },
  cleric:       { item: 'golden_apple', alt: 'xp_bottle', cost: 5, title: 'Hallowed Offering', n: 2, ticks: RESPECT.commissionTicks },
  librarian:    { item: 'enchanted_book', alt: 'book', cost: 7, title: 'Chronicle of the Protector', ench: { sharpness: 3 }, ticks: RESPECT.commissionTicks },
  cartographer: { item: 'void_eye', alt: 'compass', cost: 6, title: 'Wayfinder\'s Glass', ticks: RESPECT.commissionTicks },
  mason:        { item: 'lumen_pillar', alt: 'stone_bricks', cost: 4, title: 'Honour Stonework', n: 8, ticks: RESPECT.commissionTicks },
  shepherd:     { item: 'banner', alt: 'bed', cost: 4, title: 'Woven Leader\'s Standard', ticks: RESPECT.commissionTicks },
  farmer:       { item: 'golden_apple', alt: 'golden_carrot', cost: 4, title: 'First-Harvest Reserve', n: 2, ticks: RESPECT.commissionTicks },
};
export function commissionBlueprint(v, stage = 0) {
  if (!v || v.baby || v.simple || v.wayfarer || stage < 2) return null;
  const prof = profOf(v.prof);
  const spec = COMMISSIONS[prof];
  if (!spec) return null;
  const id = B[spec.item] ?? B[spec.alt];
  if (id === undefined) return null;
  const cost = Math.max(2, spec.cost - Math.max(0, stage - 2));
  return { ...spec, id, prof, cost, n: spec.n || 1, label: `${folkName(v)}'s ${spec.title}` };
}
export function activeCommission(g, v, pkey = pkeyOf(g)) {
  if (!v) return null;
  return RESP.commissions[`${pkey}:${v.fid}`] || null;
}
export function placeCommission(g, v, pkey = pkeyOf(g)) {
  const p = g.player;
  if (!v || !p) return { ok: false, reason: 'none' };
  const s = v.sid ? S.settlements[v.sid] : null;
  const { stage } = respectStage(g, s ? s.id : v, pkey);
  const bp = commissionBlueprint(v, stage);
  if (!bp) return { ok: false, reason: 'stage' };
  const k = `${pkey}:${v.fid}`;
  if (RESP.commissions[k]) return { ok: false, reason: 'busy', commission: RESP.commissions[k] };
  const payId = B.lumen_shard;
  if (payId === undefined) return { ok: false, reason: 'currency' };
  if (p.mode !== 'creative' && (p.count?.(payId) || 0) < bp.cost) return { ok: false, reason: 'cost', cost: bp.cost };
  if (p.mode !== 'creative') p.take?.(payId, bp.cost);
  const now = g.ticks | 0;
  const comm = RESP.commissions[k] = {
    sid: v.sid || null, fid: v.fid, prof: bp.prof, id: bp.id, n: bp.n,
    name: bp.label, ench: bp.ench ? { ...bp.ench } : null,
    lore: `Commissioned from ${fullFolkName(v)}`,
    cost: bp.cost, orderedAt: now, due: now + bp.ticks, maker: folkName(v),
  };
  g.audio?.play?.('pop');
  g.ui?.toast?.(`${folkName(v)} sets to work on ${bp.label}. Return in a day.`, 'realm-say');
  g.events?.emit?.('respect', 'commission', comm);
  return { ok: true, commission: comm };
}
export function collectCommission(g, v, pkey = pkeyOf(g)) {
  const p = g.player;
  if (!v || !p) return null;
  const k = `${pkey}:${v.fid}`, c = RESP.commissions[k];
  if (!c || (g.ticks | 0) < c.due) return null;
  delete RESP.commissions[k];
  const extra = { name: c.name, lore: c.lore, ess: { v: 1, o: 'commissioned', p: 0.45, q: 4 } };
  if (c.ench) extra.ench = { ...c.ench };
  const left = p.give ? p.give(c.id, c.n, extra) : c.n;
  if (left > 0) g.entities?.dropItem?.(c.id, left, p.pos.x, p.pos.y + 1, p.pos.z, extra);
  g.audio?.play?.('level');
  g.ui?.toast?.(`${c.maker} hands you ${c.name}.`, 'realm-say');
  g.events?.emit?.('respect', 'commissionDone', c);
  return { id: c.id, n: c.n, ...extra };
}

// ---------- Feast of Thanks (B.10) ----------
export function triggerFeastOfThanks(g, s, p, baseLevel = 2) {
  if (!s || !p) return false;
  const ticks = g.ticks | 0;
  if (RESP.feastAt[s.id] !== undefined && ticks - RESP.feastAt[s.id] < RESPECT.feastCd) return false;
  RESP.feastAt[s.id] = ticks;
  const at = s.bell || [Math.floor(p.pos.x), Math.floor(p.pos.y), Math.floor(p.pos.z)];
  const lvl = Math.min(5, Math.max(3, baseLevel + 2));
  p.fx?.add?.('grateful', lvl, RESPECT.feastTicks);
  addDeed(p, 'feast', 1);
  deed(g, 'feast_thanks', 1, 's:' + s.id);
  gossipOf(s, pidOf(g)).add('major_positive', 8);
  s.food = Math.min(64, (s.food || 0) + 10);
  if (s.vx?.econ) { s.vx.econ.prosperity = Math.min(1, (s.vx.econ.prosperity || 0) + 0.06); s.vx.econ.feasts = (s.vx.econ.feasts || 0) + 1; }
  g.audio?.play?.('chapter');
  g.particles?.burst?.(at[0] + 0.5, at[1] + 3, at[2] + 0.5, 0xffd870, 32, 0.25);
  try { SERVICES.food?.shareFeast?.(g, at[0], at[1], at[2], { effects: [], soul: { pol: 1 } }, { name: 'feast of thanks' }); } catch {}
  for (const v of s.folk || []) {
    if (!v.alive) continue;
    const e = folkEntity(v.fid);
    if (e && !e.dead && e.onGround) { e.vel && (e.vel.y = 0.28); g.particles?.hearts?.(e.pos.x, e.pos.y + 2.1, e.pos.z, 2); }
  }
  g.ui?.toast?.('The hearth bell rings for a Feast of Thanks! The folk bless your trades.', 'realm-say');
  g.events?.emit?.('respect', 'feast', { sid: s.id, level: lvl, ticks: RESPECT.feastTicks });
  return true;
}

// ---------- Rumour travels via traders & roads (A.4) ----------
export function spreadRescueRumour(g, s, mobCat, weight, pkey = pkeyOf(g)) {
  if (!s) return 0;
  let spread = 0;
  const from = s.bell;
  // Immediate word carried by active caravans departing from or arriving at this settlement
  for (const c of g.villagers?.state?.caravans || []) {
    if (c.from !== s.id && c.to !== s.id) continue;
    const other = c.from === s.id ? c.to : c.from;
    const os = S.settlements[other];
    if (!os) continue;
    const B0 = bucket(g, pkey), k = keyOf(g, 's:' + other);
    if (!k) continue;
    const rec = B0.recs[k] || (B0.recs[k] = { r: ST.stranger.r, t: ST.stranger.t, f: 0, k: 0, at: g.ticks | 0 });
    const w = Math.min(0.4, 0.14 * weight);
    rec.r = +(rec.r + (1 - rec.r) * 0.08 * w).toFixed(4);
    rec.t = +(rec.t + (1 - rec.t) * 0.07 * w).toFixed(4);
    rec.k = +(rec.k + (1 - rec.k) * 0.22 * w).toFixed(4);
    spread++;
  }
  // Ensure neighbouring loaded settlements hear via RS.rumours even without full world_sim
  for (const o of Object.values(S.settlements)) {
    if (o === s || !o.bell || !from) continue;
    const d = hyp(o.bell[0] - from[0], o.bell[2] - from[2]);
    if (d > ST.rumourRange) continue;
    placeAt('s:' + o.id, o.bell[0], o.bell[2]);
    const w = Math.max(0.06, 0.35 * Math.exp(-d / ST.rumourFall) * Math.min(2, weight));
    RS.rumours.push({ to: keyOf(g, 's:' + o.id), kind: 'rescue', amt: Math.min(2, weight * 0.6), w: +w.toFixed(4), due: (g.ticks | 0) + Math.max(200, Math.round(d * 8)), pkey });
    spread++;
  }
  // A nearby wayfarer hears of the rescue and softens their prices too
  if (S.wayfarer) {
    const we = folkEntity(S.wayfarer.fid);
    if (we && from && hyp(we.pos.x - from[0], we.pos.z - from[2]) < 96) {
      S.wayfarer.heardRescue = (S.wayfarer.heardRescue || 0) + 1;
      spread++;
    }
  }
  return spread;
}

// ---------- Stage promotion celebration (A.2) ----------
const PROMO_LINES = [
  '',
  'The folk remember your hand. They speak of you as a Helper.',
  'Doors open at your step. They call you Protector.',
  'Songs of your deeds travel the road. You are named Champion.',
  'The hearth bell answers your name. The village looks to you as Leader.',
];
export function checkStagePromotion(g, s, p, pkey = pkeyOf(g)) {
  if (!s || !p) return 0;
  const info = respectStage(g, s.id, pkey);
  const byP = (RESP.stage[pkey] ||= {});
  const prev = byP[s.id] ?? 0;
  if (info.stage > prev) {
    byP[s.id] = info.stage;
    invalidateStageCache(s.id);
    addDeed(p, 'leadership', info.stage);
    // Joining the player's realm at Leader stage
    if (info.stage >= 4 && s.vx) { s.vx.realm ||= {}; s.vx.realm[pkey] = true; }
    const at = s.bell || [p.pos.x, p.pos.y, p.pos.z];
    g.particles?.burst?.(at[0] + 0.5, at[1] + 2.5, at[2] + 0.5, 0xf5c85c, 18, 0.18);
    g.audio?.play?.(info.stage >= 3 ? 'chapter' : 'level');
    g.ui?.toast?.(PROMO_LINES[info.stage], 'realm-say');
    g.events?.emit?.('respect', 'stage', { sid: s.id, stage: info.stage, name: info.name, prev });
  } else if (info.stage < prev) {
    byP[s.id] = info.stage;
    g.events?.emit?.('respect', 'stage', { sid: s.id, stage: info.stage, name: info.name, prev });
  }
  return info.stage;
}

// ---------- Core rescue handler (Leif's core loop + A.1, A.4, A.9, B.1, B.2, B.5, B.6, B.10) ----------
export function onMonsterKill(g, mob) {
  if (!mob?.def?.hostile || !g?.player) return null;
  const p = g.player, ticks = g.ticks | 0;
  const credit = (mob.playerHitAt !== undefined && ticks - mob.playerHitAt <= 100) || (mob.lastHitBy?.sworn && mob.lastHitAt !== undefined && ticks - mob.lastHitAt <= 100);
  if (!credit) return null;
  const witnesses = findWitnesses(g, mob);
  if (!witnesses.length) return null;

  const pkey = pkeyOf(g), pid = pidOf(g), mMul = monsterWeight(mob), cat = classifyMonster(mob);
  let totalWeight = 0;
  const bySid = new Map();
  for (const w of witnesses) {
    const score = +(w.weight * mMul).toFixed(3);
    totalWeight += score;
    const v = w.folk;
    // Personal memory of being saved (A.9)
    v.name ||= folkName(v);
    v.savedBy ||= {};
    const mem = (v.savedBy[pkey] ||= { count: 0, lastTick: 0, mobs: [], asChild: false, injured: false, family: familyName(v) });
    mem.count++; mem.lastTick = ticks;
    if (!mem.mobs.includes(cat)) mem.mobs.push(cat);
    if (w.child) mem.asChild = true;
    if (w.injured) mem.injured = true;
    // Personal gossip & standing
    gossipV(v, pid).add('minor_positive', Math.max(4, Math.round(score * 6)));
    if (w.child || w.injured) gossipV(v, pid).add('major_positive', 3);
    deed(g, 'rescue', Math.min(3, score * 0.7), w.ent, pkey);
    ensurePersonalOffer(v, pkey);
    // Warm gratitude particles over witness
    g.particles?.glints?.(w.ent.pos.x, w.ent.pos.y + 2.1, w.ent.pos.z, 0xf5c85c, 5, 0.35);
    if (v.sid) {
      const arr = bySid.get(v.sid) || [];
      arr.push({ ...w, score });
      bySid.set(v.sid, arr);
    }
  }

  // Player power rises from saving villagers (Leif's verbatim idea)
  const powerGain = addDeed(p, 'rescue', Math.min(6, totalWeight));

  // Grateful timed trading blessing (B.1)
  const prevLvl = p.fx?.level?.('grateful') || 0;
  const rawLvl = totalWeight >= 5 ? 3 : totalWeight >= 2.2 ? 2 : 1;
  const nextLvl = Math.min(5, Math.max(rawLvl, prevLvl + (totalWeight >= 1.5 ? 1 : 0)));
  p.fx?.add?.('grateful', nextLvl, RESPECT.gratefulTicks);

  // Per-settlement updates: standing, deeds, memory, rumour, feast, promotion
  let feast = false;
  for (const [sid, list] of bySid) {
    const s = S.settlements[sid];
    if (!s) continue;
    if (s.bell) placeAt('s:' + sid, s.bell[0], s.bell[2]);
    const sWeight = Math.min(5, list.reduce((a, b) => a + b.score, 0));
    deed(g, 'rescue', sWeight, 's:' + sid, pkey);
    gossipOf(s, pid).add('minor_positive', Math.max(3, Math.round(sWeight * 5)));
    // Track monster category slain for Trades by Deed (B.5)
    const dm = (RESP.deeds[sid] ||= {});
    dm[cat] = (dm[cat] || 0) + 1;
    // Village memory log (A.9)
    const log = (RESP.saved[sid] ||= []);
    for (const w of list) {
      const rec = log.find(r => r.fid === w.folk.fid && r.by === pkey);
      if (rec) { rec.count++; rec.lastTick = ticks; rec.asChild ||= w.child; rec.injured ||= w.injured; }
      else log.push({ fid: w.folk.fid, name: folkName(w.folk), family: familyName(w.folk), by: pkey, count: 1, asChild: w.child, injured: w.injured, lastTick: ticks });
    }
    if (log.length > 32) log.splice(0, log.length - 32);
    // Rumour to traders & neighbouring villages (A.4)
    spreadRescueRumour(g, s, cat, sWeight, pkey);
    // Feast of Thanks check (B.10)
    const win = RESP.window[sid];
    if (win && ticks - win.at <= RESPECT.feastWindow) { win.score += sWeight; win.count++; win.at = ticks; }
    else RESP.window[sid] = { score: sWeight, at: ticks, count: 1 };
    if (RESP.window[sid].score >= RESPECT.feastScore || (list.length >= 3 && sWeight >= 3.5) || mob.elite || mob.def?.boss) {
      if (triggerFeastOfThanks(g, s, p, nextLvl)) feast = true;
    }
    checkStagePromotion(g, s, p, pkey);
  }

  // On-the-spot gift from the most directly saved adult witness (B.2)
  const giver = witnesses.find(w => !w.child) || null;
  const gift = giver ? giveRescueGift(g, giver.ent, totalWeight) : null;

  const result = { witnesses: witnesses.length, totalWeight: +totalWeight.toFixed(2), powerGain, grateful: p.fx?.level?.('grateful') || nextLvl, cat, gift, feast };
  g.events?.emit?.('respect', 'rescue', result);
  return result;
}

// ---------- Harm warning & raid abandonment (A.10) ----------
export function onVillagerHurt(g, e, fatal = false) {
  const v = e?.folk;
  if (!v || !v.sid || !g?.player) return null;
  const pkey = pkeyOf(g), k = dkeyOf(pkey, v.sid), ticks = g.ticks | 0;
  const info = respectStage(g, v.sid, pkey);
  const w = (RESP.warned[k] ||= { at: -1e9, count: 0, raidAbandon: 0 });
  if (fatal) {
    w.count = Math.max(2, w.count + 2); w.at = ticks;
    g.player.fx?.remove?.('grateful');
    deed(g, 'murder', 1, e, pkey);
    deed(g, 'murder', 0.8, 's:' + v.sid, pkey);
    invalidateStageCache(v.sid);
    g.ui?.toast?.(`You struck down ${folkName(v)}. The village turns cold in dread.`, 'realm-say');
    const s = S.settlements[v.sid];
    if (s) { removeHonourBanners(g, s); checkStagePromotion(g, s, g.player, pkey); }
    g.events?.emit?.('respect', 'betrayal', { sid: v.sid, kind: 'murder' });
    return 'murder';
  }
  // First strike while respected: solemn warning before severe drop
  if (info.stage >= 1 && (w.count === 0 || ticks - w.at > RESPECT.warnCd)) {
    w.count = 1; w.at = ticks;
    deed(g, 'harm_warn', 1, e, pkey);
    deed(g, 'harm_warn', 0.5, 's:' + v.sid, pkey);
    invalidateStageCache(v.sid);
    g.particles?.burst?.(e.pos.x, e.pos.y + 2.1, e.pos.z, 0x808080, 8, 0.08);
    g.ui?.toast?.(`"Stay your hand — we trusted you." (${folkName(v)} flinches back.)`, 'realm-say');
    g.events?.emit?.('respect', 'warning', { sid: v.sid, kind: 'harm', fid: v.fid });
    return 'warn';
  }
  w.count++; w.at = ticks;
  g.player.fx?.remove?.('grateful');
  deed(g, 'cruelty', 1.5, e, pkey);
  deed(g, 'cruelty', 1.0, 's:' + v.sid, pkey);
  invalidateStageCache(v.sid);
  g.ui?.toast?.('The folk recoil from you. Your standing here has fallen.', 'realm-say');
  const s = S.settlements[v.sid];
  if (s) {
    if (respectStage(g, v.sid, pkey).stage < 2) removeHonourBanners(g, s);
    checkStagePromotion(g, s, g.player, pkey);
  }
  g.events?.emit?.('respect', 'betrayal', { sid: v.sid, kind: 'cruelty' });
  return 'drop';
}

export function onRaidEnded(g, kind, raid) {
  if (!raid?.sid || !g?.player) return null;
  const s = S.settlements[raid.sid];
  const pkey = pkeyOf(g);
  if (kind === 'won') {
    if (s) triggerFeastOfThanks(g, s, g.player, 3);
    if (s) checkStagePromotion(g, s, g.player, pkey);
    return 'won';
  }
  if (kind !== 'lost' && kind !== 'stopped') return null;
  const info = respectStage(g, raid.sid, pkey);
  if (info.stage < 1) return null;
  const k = dkeyOf(pkey, raid.sid), ticks = g.ticks | 0;
  const w = (RESP.warned[k] ||= { at: -1e9, count: 0, raidAbandon: 0 });
  w.raidAbandon = (w.raidAbandon || 0) + 1; w.at = ticks;
  g.player.fx?.remove?.('grateful');
  if (w.raidAbandon === 1) {
    deed(g, 'ignored', 1.2, 's:' + raid.sid, pkey);
    g.ui?.toast?.('You left them when the raid horns blew. Their trust wavers.', 'realm-say');
    g.events?.emit?.('respect', 'warning', { sid: raid.sid, kind: 'abandon_raid' });
    if (s) checkStagePromotion(g, s, g.player, pkey);
    return 'warn';
  }
  deed(g, 'abandon_raid', 1.5, 's:' + raid.sid, pkey);
  g.ui?.toast?.('Abandoned to the raiders again — your banners are taken down.', 'realm-say');
  if (s) { removeHonourBanners(g, s); checkStagePromotion(g, s, g.player, pkey); }
  g.events?.emit?.('respect', 'betrayal', { sid: raid.sid, kind: 'abandon_raid' });
  return 'drop';
}

// ---------- Physical cues: bow/nod, open doors, reserved seat (A.3) ----------
export function respectPose(g, e, dist, busy, stageHint = null) {
  const v = e?.folk;
  if (!v || !v.sid || busy || v.baby || v.wayfarer || dist > 6.5) { e.bow = 0; return 0; }
  const stage = stageHint ?? respectStage(g, v.sid).stage;
  if (stage <= 0) { e.bow = 0; return 0; }
  const target = stage >= 4 ? 0.68 : stage >= 2 ? 0.45 : 0.25;
  e.bow = dist < 4.5 ? target : target * 0.5;
  return stage;
}

export function isReservedSeat(g, s, seat) {
  if (!s?.seats?.length || !seat) return false;
  const { stage } = respectStage(g, s.id);
  if (stage < 3) return false;
  // Reserve the seat closest to the hearth/bell for the Champion/Leader
  const ref = s.warm?.[0] || s.bell;
  let best = null, bd = Infinity;
  for (const p of s.seats) {
    const d = Math.hypot(p[0] - ref[0], p[2] - ref[2]);
    if (d < bd) { bd = d; best = p; }
  }
  return !!best && best[0] === seat[0] && best[1] === seat[1] && best[2] === seat[2];
}

export function tickRespectDoors(g) {
  const p = g.player, w = g.world;
  if (!p?.pos || !w?.get || !g.toggleDoor) return;
  const ticks = g.ticks | 0;
  // Close doors we opened once the player walks clear
  for (let i = RESP.openDoors.length - 1; i >= 0; i--) {
    const d = RESP.openDoors[i];
    if (ticks - d.at > 80 && Math.hypot(p.pos.x - d.x - 0.5, p.pos.z - d.z - 0.5) > 3.5) {
      const blk = BLOCKS[w.get(d.x, d.y, d.z)];
      if (blk?.door?.open) g.toggleDoor(d.x, d.y, d.z);
      RESP.openDoors.splice(i, 1);
    }
  }
  // Check nearby settlement where player is Protector+
  const px = Math.floor(p.pos.x), py = Math.floor(p.pos.y), pz = Math.floor(p.pos.z);
  let activeS = null;
  for (const s of Object.values(S.settlements)) {
    if (!s.bell || hyp(s.bell[0] - px, s.bell[2] - pz) > (s.r || 48) + 8) continue;
    if (respectStage(g, s.id).stage >= 2) { activeS = s; break; }
  }
  if (!activeS) return;
  // Needs at least one living villager within doorFolkR
  const hasFolk = (g.entities?.list || []).some(e => e.folk && !e.dead && !e.folk.baby && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) <= RESPECT.doorFolkR);
  if (!hasFolk) return;
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 0; dy <= 1; dy++) {
    const x = px + dx, y = py + dy, z = pz + dz;
    const def = BLOCKS[w.get(x, y, z)];
    if (!def?.door || def.door.open || def.powerOnly) continue;
    if (Math.hypot(x + 0.5 - p.pos.x, z + 0.5 - p.pos.z) <= RESPECT.doorR) {
      const by = def.door.up ? y - 1 : y;
      g.toggleDoor(x, by, z);
      RESP.openDoors.push({ x, y: by, z, at: ticks });
      return;
    }
  }
}

// ---------- Your sigil appears: honour banners & lanterns (A.7) ----------
export const HONOUR_BANNER = { base: 'purple', layers: [['border', 'yellow'], ['chevron', 'yellow'], ['rune', 'white']] };
const naturalGround = id => /^(grass|dirt|coarse_dirt|snowy_grass|podzol|sand|gravel|trodden_path|cobblestone|stone_bricks)$/.test(BLOCKS[id]?.name || '');

export function bannerSpot(w, claims, [bx, by, bz], skip = []) {
  for (const [dx, dz] of [[-2, 0], [0, -2], [2, 0], [0, 2], [-3, 1], [3, -1], [-1, 3], [1, -3]]) {
    const x = bx + dx, z = bz + dz;
    if (skip.some(p => p[0] === x && p[2] === z)) continue;
    for (let y = by + 2; y >= by - 3; y--) {
      if (!naturalGround(w.get(x, y, z))) continue;
      const b1 = w.get(x, y + 1, z), b2 = w.get(x, y + 2, z);
      if (b1 === 0 && b2 === 0 && (!claims || (claims.free(w, x, y + 1, z) && claims.free(w, x, y + 2, z)))) return [x, y + 1, z];
      break;
    }
  }
  return null;
}

export function placeHonourBanner(g, s, claims = g.villagers?.claims) {
  const w = g.world;
  if (!w || !s?.bell || B.decor_anchor_0 === undefined || B.banner === undefined) return null;
  const list = (RESP.banners[s.id] ||= []);
  const at = bannerSpot(w, claims, s.bell, list);
  if (!at) return null;
  const [x, y, z] = at, k = dkey(w.dim | 0, x, y, z);
  w.set(x, y, z, B.decor_anchor_0 + 4);
  claims?.mark?.(x, y, z);
  const yaw = Math.atan2(s.bell[0] - x, s.bell[2] - z);
  DECOR.set(k, { kind: 'banner', a: 4, yaw, item: B.banner, banner: { base: HONOUR_BANNER.base, layers: HONOUR_BANNER.layers.map(l => l.slice()) }, town: 'honour:' + s.id });
  markDirty(k);
  list.push(at);
  g.particles?.glints?.(x + 0.5, y + 1.4, z + 0.5, 0xf5c85c, 10, 0.5);
  return at;
}

export function removeHonourBanners(g, s) {
  const list = RESP.banners[s?.id];
  if (!list?.length || !g?.world) return 0;
  let n = 0;
  for (const [x, y, z] of list) {
    const k = dkey(g.world.dim | 0, x, y, z), rec = DECOR.get(k);
    if (rec?.town === 'honour:' + s.id) { DECOR.delete(k); markDirty(k); n++; }
    if (BLOCKS[g.world.get(x, y, z)]?.anchor !== undefined) g.world.set(x, y, z, 0);
  }
  delete RESP.banners[s.id];
  return n;
}

export function tickHonourMarks(g) {
  const p = g.player?.pos;
  if (!p || (g.world?.dim | 0) !== 0) return;
  for (const s of Object.values(S.settlements)) {
    if (!s.bell || s.dormant || hyp(s.bell[0] - p.x, s.bell[2] - p.z) > 72) continue;
    if (g.world.get(...s.bell) < 0) continue;
    const { stage } = respectStage(g, s.id);
    const want = stage >= 4 ? 2 : stage >= 2 ? 1 : 0;
    const have = (RESP.banners[s.id] || []).length;
    if (have < want) {
      const at = placeHonourBanner(g, s);
      if (at) {
        g.ui?.toast?.(want >= 2 ? 'Your sigil flies beside the hearth bell.' : 'The folk have raised your banner in honour.', 'realm-say');
        g.events?.emit?.('respect', 'banner', { sid: s.id, at, count: have + 1 });
      }
    }
  }
}

// ---------- Village warning bell & runner (A.8) ----------
export function tickVillageWarning(g) {
  const p = g.player, E = g.entities?.list;
  if (!p?.pos || !E || (g.world?.dim | 0) !== 0) return null;
  const ticks = g.ticks | 0;
  for (const s of Object.values(S.settlements)) {
    if (!s.bell || s.dormant) continue;
    if (RESP.runnerAt[s.id] !== undefined && ticks - RESP.runnerAt[s.id] < RESPECT.runnerCd) continue;
    const dp = hyp(s.bell[0] - p.pos.x, s.bell[2] - p.pos.z);
    if (dp < RESPECT.runnerMinD || dp > RESPECT.runnerMaxD) continue;
    if (respectStage(g, s.id).stage < 2) continue;
    const threat = E.find(m => m.def?.hostile && !m.dead && hyp(m.pos.x - s.bell[0], m.pos.z - s.bell[2]) <= RESPECT.runnerThreatR);
    if (!threat) continue;
    RESP.runnerAt[s.id] = ticks;
    s.rungAt = ticks;
    g.audio?.play?.('chapter');
    g.particles?.glints?.(s.bell[0] + 0.5, s.bell[1] + 1.2, s.bell[2] + 0.5, 0xffd870, 10, 0.5);
    // Highlight approaching monsters briefly
    for (const m of E) if (m.def?.hostile && !m.dead && hyp(m.pos.x - s.bell[0], m.pos.z - s.bell[2]) <= RESPECT.runnerThreatR + 8) { m.fx?.add?.('glow', 1, 160); m.glowUntil = ticks + 160; }
    // Dispatch an adult villager runner toward the player
    const runnerV = (s.folk || []).find(v => v.alive && !v.baby && !v.hidden && liveFolkEntity(g, v));
    const re = runnerV ? liveFolkEntity(g, runnerV) : null;
    if (re) {
      re.respectRunner = { until: ticks + 300, sid: s.id, warned: false, bell: s.bell.slice() };
      re.vel && (re.vel.y = 0.2);
    }
    const label = runnerV ? folkName(runnerV) : 'A runner';
    g.ui?.toast?.(`The hearth bell tolls! ${label} runs to warn you — monsters approach the village!`, 'realm-say');
    g.events?.emit?.('respect', 'warning_bell', { sid: s.id, runner: runnerV?.fid ?? null, threat: threat.type });
    return { sid: s.id, runner: runnerV?.fid ?? null, threat: threat.type };
  }
  return null;
}

// ---------- A voice in the village: walls, watch posts, farms (A.6) ----------
export function planPalisade(get, bell, dirX, dirZ) {
  const steps = [], len = 7, wallBlk = B.cobblestone ?? B.stone_bricks ?? B.oak_log;
  const topBlk = B.stone_bricks ?? B.oak_fence ?? wallBlk;
  if (wallBlk === undefined) return steps;
  const cx = Math.round(bell[0] + dirX * 11), cz = Math.round(bell[2] + dirZ * 11);
  const tx = -dirZ, tz = dirX; // tangent along the wall
  for (let i = -Math.floor(len / 2); i <= Math.floor(len / 2); i++) {
    const x = Math.round(cx + tx * i), z = Math.round(cz + tz * i);
    const y = groundAt(get, x, z, bell[1] + 8);
    if (y === -Infinity) continue;
    steps.push([x, y + 1, z, wallBlk], [x, y + 2, z, wallBlk], [x, y + 3, z, topBlk]);
  }
  return steps;
}

export function planWatchPost(get, bell, dirX, dirZ) {
  const steps = [];
  const log = B.oak_log ?? B.cobblestone, plank = B.oak_planks ?? log, fence = B.oak_fence ?? plank, lamp = B.lantern ?? B.torch;
  if (log === undefined) return steps;
  const cx = Math.round(bell[0] + dirX * 10), cz = Math.round(bell[2] + dirZ * 10);
  const y = groundAt(get, cx, cz, bell[1] + 8);
  if (y === -Infinity) return steps;
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    for (let h = 1; h <= 4; h++) steps.push([cx + dx, y + h, cz + dz, log]);
  }
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) steps.push([cx + dx, y + 4, cz + dz, plank]);
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) steps.push([cx + dx, y + 5, cz + dz, fence]);
  if (lamp !== undefined) steps.push([cx, y + 5, cz, lamp]);
  return steps;
}

export function planVillageFarm(get, bell, dirX, dirZ) {
  const steps = [];
  const soil = B.farmland ?? B.dirt, water = B.water, crop = B.wheat_0 ?? B.wheat, fence = B.oak_fence;
  if (soil === undefined) return steps;
  const cx = Math.round(bell[0] + dirX * 10), cz = Math.round(bell[2] + dirZ * 10);
  const y = groundAt(get, cx, cz, bell[1] + 8);
  if (y === -Infinity) return steps;
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    if (dx === 0 && dz === 0 && water !== undefined) { steps.push([cx, y, cz, water]); continue; }
    steps.push([cx + dx, y, cz + dz, soil]);
    if (crop !== undefined) steps.push([cx + dx, y + 1, cz + dz, crop]);
  }
  if (fence !== undefined) {
    for (let k = -3; k <= 3; k++) {
      steps.push([cx + k, y + 1, cz - 3, fence], [cx + k, y + 1, cz + 3, fence]);
      if (Math.abs(k) < 3) steps.push([cx - 3, y + 1, cz + k, fence], [cx + 3, y + 1, cz + k, fence]);
    }
  }
  return steps;
}

export function requestVillageProject(g, s, kind, dir = null) {
  if (!s || !g?.world) return { ok: false, reason: 'none' };
  const pkey = pkeyOf(g);
  const { stage } = respectStage(g, s.id, pkey);
  if (stage < 2) return { ok: false, reason: 'stage' };
  const ticks = g.ticks | 0, pk = `${s.id}:${kind}`;
  if (RESP.projects[pk] !== undefined && ticks - RESP.projects[pk] < 6000) return { ok: false, reason: 'cooldown' };
  const get = (x, y, z) => g.world.get(x, y, z);
  const p = g.player?.pos;
  let dx = dir?.[0] ?? (p ? p.x - s.bell[0] : 1), dz = dir?.[1] ?? (p ? p.z - s.bell[2] : 0);
  const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  // Snap primary direction to cardinal axis for clean voxel geometry
  if (Math.abs(dx) >= Math.abs(dz)) { dx = dx >= 0 ? 1 : -1; dz = 0; } else { dz = dz >= 0 ? 1 : -1; dx = 0; }
  const mapKind = { wall: 'wall', watchpost: 'watch_post', watch_post: 'watch_post', farm: 'farm_terrace', farm_terrace: 'farm_terrace', yard: 'yard', workshop: 'workshop', gatehouse: 'gatehouse', silo: 'silo' };
  const expKind = mapKind[kind];
  let job = null;
  if (expKind && ['yard', 'workshop', 'gatehouse', 'silo'].includes(expKind)) {
    const cx = Math.round(s.bell[0] + dx * 12), cz = Math.round(s.bell[2] + dz * 12);
    job = planExpansionJob(g, s, expKind, { x: cx, z: cz, dx, dz, claims: g.villagers?.claims });
  }
  if (!job) {
    const steps = kind === 'wall' ? planPalisade(get, s.bell, dx, dz)
      : (kind === 'watchpost' || kind === 'watch_post') ? planWatchPost(get, s.bell, dx, dz)
      : (kind === 'farm' || kind === 'farm_terrace') ? planVillageFarm(get, s.bell, dx, dz) : [];
    if (!steps.length) return { ok: false, reason: 'site' };
    job = { id: `proj:${kind}:${s.id}:${ticks}`, kind: 'project', project: kind, box: null, y: s.bell[1], steps, i: 0, ap: 0, placed: 0, skipped: 0, scaffold: [], done: false, door: null, beds: 0 };
  }
  const vx = s.vx || (s.vx = { stock: { wood: 12, stone: 12, craft: 0, raw: 0 }, jobs: [], fields: [] });
  vx.stock ||= { wood: 12, stone: 12, craft: 0, raw: 0 };
  vx.stock.wood = Math.max(vx.stock.wood || 0, 20);
  vx.stock.stone = Math.max(vx.stock.stone || 0, 20);
  (vx.jobs ||= []).push(job);
  if (kind === 'farm' || kind === 'farm_terrace') (vx.fields ||= []).push({ x: Math.round(s.bell[0] + dx * 10), y: s.bell[1] - 1, z: Math.round(s.bell[2] + dz * 10) });
  RESP.projects[pk] = ticks;
  const labels = { wall: 'a stone palisade', watchpost: 'a watch post', watch_post: 'a watch post', farm: 'a new farm plot', farm_terrace: 'a new farm terrace', yard: 'a work yard', workshop: 'a village workshop', gatehouse: 'a fortified gatehouse', silo: 'a stockpile silo' };
  g.ui?.toast?.(`The village builders gather to raise ${labels[kind] || kind}.`, 'realm-say');
  g.events?.emit?.('respect', 'project', { sid: s.id, kind, steps: job.steps.length });
  return { ok: true, job };
}

// ---------- Caravans seek you out with rare wares (B.9) ----------
const HONOUR_CARAVAN_WARES = [
  ['skycrystal', 4, 1], ['golden_apple', 3, 1], ['xp_bottle', 2, 2], ['dusk_membrane', 4, 1],
  ['void_eye', 6, 1], ['aged_wine', 5, 1], ['lantern', 1, 4], ['name_tag', 6, 1],
  ['golden_carrot', 2, 4], ['saddle', 4, 1], ['glow_lamp', 2, 2], ['oak_sapling', 1, 6],
];
export function honourCaravanOffers(seed) {
  const r = mulberry(seed >>> 0);
  const pool = HONOUR_CARAVAN_WARES.filter(w => B[w[0]] !== undefined);
  const out = [];
  for (let k = 0; k < 6 && pool.length; k++) {
    const [name, cost, n] = pool.splice(Math.floor(r() * pool.length), 1)[0];
    out.push({ give: { id: B.lumen_shard, n: cost }, take: { id: B[name], n }, uses: 0, max: 4, xp: 5, demand: 0, tier: 0, mult: 0.05, specialTag: 'caravan' });
  }
  return out;
}

export function spawnHonourCaravan(g) {
  const p = g.player;
  if (!p?.pos || !g.world || (g.world.dim | 0) !== 0) return null;
  const ticks = g.ticks | 0;
  const seed = (Math.imul(ticks + 17, 2654435761) ^ (g.seed | 0)) >>> 0;
  const a = (seed % 628) / 100, dist = 20;
  const x = Math.floor(p.pos.x + Math.cos(a) * dist), z = Math.floor(p.pos.z + Math.sin(a) * dist);
  const y = g.world.top ? g.world.top(x, z, p.pos.y + 24) : groundAt((ax, ay, az) => g.world.get(ax, ay, az), x, z, p.pos.y + 24);
  if (!(y > -Infinity) || BLOCKS[g.world.get(x, y, z)]?.liquid) return null;
  const v = makeFolk(seed);
  v.wayfarer = true; v.honourCaravan = true; v.offers = honourCaravanOffers(seed);
  v.leave = ticks + RESPECT.caravanStay; v.home = [Math.floor(p.pos.x), Math.floor(p.pos.y), Math.floor(p.pos.z)];
  RESP.honourCaravan = v; RESP.caravanAt = ticks;
  let ent = null;
  try { ent = spawnFolk(g, v, [x, y, z]); } catch {}
  if (ent) { ent.realmGoal = [p.pos.x, p.pos.z]; ent.realmStop = 4; }
  g.ui?.toast?.('A merchant caravan bearing your mark has sought out your door with rare wares.', 'realm-say');
  g.events?.emit?.('respect', 'caravan', { fid: v.fid, offers: v.offers.length });
  return { v, ent };
}

export function tickHonourCaravan(g) {
  const ticks = g.ticks | 0;
  if (RESP.honourCaravan) {
    const v = RESP.honourCaravan, e = folkEntity(v.fid);
    if (ticks > v.leave || v.alive === false) {
      if (e && g.entities?.list?.includes(e)) { g.particles?.burst?.(e.pos.x, e.pos.y + 1, e.pos.z, 0xf5c85c, 12); g.entities.remove(e); }
      RESP.honourCaravan = null;
    } else if (e && g.player?.pos) {
      const d = hyp(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z);
      if (d > 5 && d < 40) e.realmGoal = [g.player.pos.x, g.player.pos.z];
      else e.realmGoal = null;
    }
    return;
  }
  if ((g.daylight ?? 1) < 0.5 || ticks - RESP.caravanAt < RESPECT.caravanCd) return;
  if (highestStage(g) >= 3) spawnHonourCaravan(g);
}

// ---------- Overdue debt check ----------
function tickDebts(g) {
  const ticks = g.ticks | 0;
  for (const [k, rec] of Object.entries(RESP.debt)) {
    if (!rec || rec.owed <= 0) { delete RESP.debt[k]; continue; }
    if (ticks - rec.since > RESPECT.debtGrace && ticks - (rec.reminded || 0) > 24000) {
      rec.reminded = ticks;
      const sid = k.split(':').slice(1).join(':');
      deed(g, 'promise_broken', 0.4, 's:' + sid);
      g.ui?.toast?.(`A quiet reminder: you still owe ${rec.owed} emeralds to the village.`, 'realm-say');
    }
  }
}

// ---------- Memory greeting line (A.2 & A.9) ----------
const STAGE_GREETS = {
  stranger: ['...', 'Keep to the road, traveller.', 'We do not know you.'],
  helper: ['You lent a hand when we needed it.', 'Good to see you again, friend.', 'Our lamps burn steadier since you came.'],
  protector: ['Protector. The gate is open to you.', 'Our children sleep easier with you on the road.', 'Say the word and we will build or walk with you.'],
  champion: ['Champion! A seat by the hearth is kept for you.', 'The caravans carry your name to the next valley.', 'Our finest wares are yours — even on your word alone.'],
  leader: ['My Leader. Your sigil hangs by our bell.', 'Command us and the village answers.', 'Everything we have kept in reserve is open to you.'],
};

export function memoryLine(g, v, pkey = pkeyOf(g)) {
  if (!v) return null;
  const mem = v.savedBy?.[pkey];
  const s = v.sid ? S.settlements[v.sid] : null;
  const info = respectStage(g, s ? s.id : v, pkey);
  // Check if a commission is ready!
  const comm = activeCommission(g, v, pkey);
  if (comm) {
    if ((g.ticks | 0) >= comm.due) return `Your ${comm.name} is ready — take it, ${info.label}.`;
    return `I am still working on ${comm.name}. Give me a little more time.`;
  }
  // Personal memory of rescue (A.9)
  if (mem) {
    const fam = mem.family || familyName(v);
    if (mem.asChild) return `House ${fam} speaks of you every night — you saved our young one.`;
    if (mem.injured) return `I was bleeding when you felled that beast. ${folkName(v)} owes you a life.`;
    return `I remember when you saved me, ${info.stage >= 2 ? info.label : 'friend'}. House ${fam} keeps a special trade for you.`;
  }
  // Family member remembers someone saved in this village (A.9)
  const vFam = familyName(v);
  const kin = (RESP.saved[v.sid] || []).find(r => r.by === pkey && r.family === vFam);
  if (kin) return `You saved ${kin.name} of our house (${vFam}). We will not forget it.`;
  // Stage greeting (A.2)
  const pool = STAGE_GREETS[info.name] || STAGE_GREETS.stranger;
  return pool[((g.ticks | 0) / 100 | 0 ^ (v.fid | 0)) % pool.length];
}

// ---------- Event hooks & live system ----------
function installHooks(g) {
  if (!g?.events?.on || RESP.hooksInstalled === g.events) return;
  RESP.hooksInstalled = g.events;
  g.events.on('kill', e => {
    if (!e) return;
    if (e.def?.hostile) onMonsterKill(g, e);
    else if (e.folk && e.def?.folk) {
      const byMob = e.lastHitAt >= (g.ticks | 0) - 2 ? e.lastHitBy : null;
      if (!byMob && g.player?.pos && Math.hypot(g.player.pos.x - e.pos.x, g.player.pos.z - e.pos.z) < 10) onVillagerHurt(g, e, true);
    }
  });
  g.events.on('raid', (kind, raid) => onRaidEnded(g, kind, raid));
  g.respect = {
    stage: who => respectStage(g, who),
    highest: () => highestStage(g),
    debt: sid => debtOf(g, sid),
    creditLimit: sid => creditLimit(g, sid),
    repay: (sid, amt) => repayDebt(g, sid, amt),
    commission: v => placeCommission(g, v),
    collect: v => collectCommission(g, v),
    project: (s, kind, dir) => requestVillageProject(g, s, kind, dir),
    state: RESP,
  };
}

export const respectSystem = system({
  name: 'villager_respect',
  tick(g) {
    if (!g?.player || !g.world) return;
    installHooks(g);
    const t = g.ticks | 0;
    if ((g.world.dim | 0) !== 0) return;
    if (t % 10 === 4) tickRespectDoors(g);
    if (t % RESPECT.runnerEvery === 17) tickVillageWarning(g);
    if (t % 100 === 37) tickHonourMarks(g);
    if (t % RESPECT.caravanEvery === 83) tickHonourCaravan(g);
    if (t % 600 === 111) tickDebts(g);
  },
  save() {
    return {
      stage: RESP.stage, deeds: RESP.deeds, saved: RESP.saved, feastAt: RESP.feastAt,
      warned: RESP.warned, debt: RESP.debt, commissions: RESP.commissions,
      banners: RESP.banners, caravanAt: RESP.caravanAt, projects: RESP.projects,
    };
  },
  load(o) {
    resetRespect();
    if (!o || typeof o !== 'object') return;
    RESP.stage = o.stage || {}; RESP.deeds = o.deeds || {}; RESP.saved = o.saved || {};
    RESP.feastAt = o.feastAt || {}; RESP.warned = o.warned || {}; RESP.debt = o.debt || {};
    RESP.commissions = o.commissions || {}; RESP.banners = o.banners || {};
    RESP.caravanAt = o.caravanAt ?? -1e9; RESP.projects = o.projects || {};
  },
});
