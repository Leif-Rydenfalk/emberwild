// Hearthfolk trading, the classic system with our own folk: thirteen trades, each set by a workstation block,
// five tiers (novice .. master) unlocked by trade experience, two new offers per tier drawn from the trade's
// pool, uses before an offer locks, restock at the workstation (twice a day, see mobs/folk.js), prices that move
// with demand, with what the folk say about you (gossip) and with the hero mark after a raid is beaten.
// Currency: lumen shards. Copper (common in our worlds) is bought by the smiths and the mason, and copper coins by
// the food trades (the coin is named lazily: its offers appear once the item is registered). Pure module (no three.js, no document): node tests import it.
import { BY_NAME as B } from './blocks.js';
import { mulberry } from './noise.js';
import { shaped } from './recipes.js';                  // pulls gameplay_blocks.js (workstations, villager items) first

// ---------- pools ----------
// Entries name items lazily (strings), so items another package registers later still resolve. An entry whose
// item is missing in this build is skipped before the draw (a missing second payment item is waived). Experience per tier follows the classic numbers.
const XP_BUY = [2, 10, 20, 30, 30], XP_SELL = [1, 5, 10, 15, 30];
const E = 'lumen_shard';
// the player gives n of `item`, gets `out` shards
const buy = (item, n, max = 16, o = {}) => ({ give: item, gn: n, take: E, tn: o.out || 1, max, xp: o.xp, mult: o.mult ?? 0.05, buy: true });
// the player pays `cost` shards (plus an optional second item), gets n of `item`
const sell = (cost, item, n = 1, max = 12, o = {}) => ({ give: E, gn: cost, take: item, tn: n, max, xp: o.xp, mult: o.mult ?? 0.05, special: o.special, give2: o.give2, g2n: o.g2n });
const gear = (cost, item, o = {}) => sell(cost, item, 1, o.max ?? 12, { mult: 0.2, ...o });
const ench = (cost, item, o = {}) => sell(cost, item, 1, 3, { mult: 0.2, special: 'ench', ...o });
const book = (o = {}) => sell(0, 'enchanted_book', 1, 12, { mult: 0.2, special: 'book', give2: 'book', g2n: 1, ...o });
const BELL = sell(36, 'hearth_bell', 1, 12);
// small change: the player pays copper coins for an everyday thing, or is paid in coins for one
const coinSell = (coins, item, n = 1, max = 16) => ({ give: 'copper_coin', gn: coins, take: item, tn: n, max, mult: 0.05 });
const coinBuy = (item, n, coins, max = 16) => ({ give: item, gn: n, take: 'copper_coin', tn: coins, max, mult: 0.05, buy: true });

export const TRADES = {
  armorer: [
    [buy('coal', 15), gear(7, 'iron_leggings'), gear(4, 'iron_boots'), gear(5, 'iron_helmet'), gear(9, 'iron_chestplate'), buy('copper_ingot', 10), gear(2, 'copper_helmet'), gear(4, 'copper_chestplate'), gear(3, 'copper_leggings'), gear(2, 'copper_boots')],
    [buy('iron_ingot', 4, 12), BELL, gear(1, 'chain_boots'), gear(3, 'chain_leggings')],
    [buy('lava_bucket', 1, 12), buy('skycrystal', 1, 12), gear(1, 'chain_helmet'), gear(4, 'chain_chestplate'), gear(5, 'shield')],
    [ench(19, 'skycrystal_leggings'), ench(13, 'skycrystal_boots')],
    [ench(13, 'skycrystal_helmet'), ench(21, 'skycrystal_chestplate')],
  ],
  butcher: [
    [buy('raw_chicken', 14), buy('raw_pork', 7), buy('raw_rabbit', 4), sell(1, 'rabbit_stew', 1), buy('copper_coin', 8), coinSell(4, 'cooked_chicken', 1), coinBuy('raw_chicken', 4, 3)],
    [buy('coal', 15), sell(1, 'cooked_pork', 5, 16), sell(1, 'cooked_chicken', 8, 16)],
    [buy('raw_meat', 7), buy('raw_beef', 10)],
    [buy('dried_kelp_block', 10, 12), buy('dried_kelp', 32, 12)],
    [buy('bramble_berries', 10, 12)],
  ],
  cartographer: [
    [buy('paper', 24), sell(7, ['empty_map', 'book']), sell(7, 'compass')],
    [buy('glass_pane', 11), sell(13, 'tide_chart', 1, 12, { mult: 0.2, give2: 'compass', g2n: 1 })],
    [buy('compass', 1, 12), sell(14, 'wild_chart', 1, 12, { mult: 0.2, give2: 'compass', g2n: 1 })],
    [sell(7, 'item_frame'), sell(3, 'banner'), sell(3, 'white_banner')],
    [sell(8, 'globe_pattern'), sell(12, 'void_eye', 1, 3)],
  ],
  cleric: [
    [buy('rotten_flesh', 32), buy('pale_husk', 8), sell(1, 'ember_dust', 2), sell(1, 'redstone', 2)],
    [buy('gold_ingot', 3, 12), sell(1, 'azurite', 1)],
    [buy('rabbit_foot', 2, 12), sell(4, 'sunshard', 1)],
    [buy('glass_flask', 9, 12), buy('turtle_scute', 4, 12), sell(5, 'dusk_membrane', 1)],
    [buy('ember_wart', 22, 12), sell(3, 'xp_bottle', 1), sell(3, 'potion', 1)],
  ],
  farmer: [
    [buy('wheat', 20), buy('potato', 26), buy('carrot', 22), buy('beetroot', 15), sell(1, 'bread', 6, 16), buy('copper_coin', 8), coinSell(3, 'bread', 1), coinBuy('apple', 4, 3)],
    [buy('pumpkin', 6, 12), sell(1, 'pumpkin_pie', 4), sell(1, 'apple', 4, 16)],
    [buy('melon', 4, 12), sell(3, 'cookie', 18)],
    [sell(1, 'cake', 1), sell(1, 'mushroom_stew', 1), sell(1, 'beetroot_soup', 1)],
    [sell(3, 'golden_carrot', 3), sell(4, 'golden_apple', 1, 6)],
  ],
  fisherman: [
    [buy('string', 20), buy('coal', 10), sell(1, 'cooked_silverfin', 6, 16, { give2: 'silverfin', g2n: 6 }), sell(3, 'silverfin_bucket', 1, 16), buy('copper_coin', 8), coinSell(4, 'cooked_silverfin', 1), coinBuy('silverfin', 3, 4)],
    [buy('silverfin', 15), sell(1, 'cooked_rosefin', 6, 16, { give2: 'rosefin', g2n: 6 }), sell(2, 'campfire', 1)],
    [buy('rosefin', 13), ench(8, 'fishing_rod')],
    [buy('glassfish', 6, 12)],
    [buy('spinepuff', 4, 12), sell(3, 'glassfish_bucket', 1, 12)],
  ],
  fletcher: [
    [buy('stick', 32), sell(1, 'arrow', 16), sell(1, 'flint', 10, 12, { give2: 'gravel', g2n: 10 })],
    [buy('flint', 26, 12), gear(2, 'bow')],
    [buy('string', 14), gear(3, 'crossbow')],
    [buy('feather', 24), ench(7, 'bow')],
    [buy('tripwire_hook', 8, 12), ench(8, 'crossbow'), sell(2, 'tipped_arrow', 5, 12, { give2: 'arrow', g2n: 5 })],
  ],
  leatherworker: [
    [buy('leather', 6), gear(3, 'leather_leggings'), gear(7, 'leather_chestplate')],
    [buy('flint', 26, 12), gear(5, 'leather_helmet'), gear(4, 'leather_boots')],
    [buy('rabbit_hide', 9, 12), gear(7, 'leather_chestplate')],
    [buy('turtle_scute', 4, 12), gear(6, ['leather_horse_armor', 'saddle'])],
    [sell(6, 'saddle', 1), gear(5, 'leather_helmet')],
  ],
  librarian: [
    [buy('paper', 24), sell(9, 'bookshelf', 1), book()],
    [buy('book', 4, 12), sell(1, 'glow_lamp', 1), book()],
    [buy('ink_sac', 5, 12), buy('azurite', 5, 12), sell(1, 'glass', 4), book()],
    [buy('writable_book', 2, 12), sell(5, 'compass'), sell(4, 'clock'), book()],
    [sell(20, 'name_tag', 1)],
  ],
  mason: [
    [buy('clay', 10), sell(1, 'bricks', 3, 16), buy('copper_ingot', 10), sell(1, 'cut_copper', 4, 16)],
    [buy('stone', 20), sell(1, 'cracked_stone_bricks', 4, 16), sell(1, 'mossy_stone_bricks', 4, 16), sell(1, 'copper_grate', 4, 16), sell(1, 'chiseled_copper', 2, 16)],
    [buy('cobbled_duskstone', 16), buy('palestone', 16), sell(1, 'polished_duskstone', 4, 16), sell(1, 'duskstone_bricks', 4, 16)],
    [buy('ember_quartz', 12, 12), sell(1, 'rust_clay', 1), sell(1, 'cream_clay', 1), sell(1, 'painted_tile', 1)],
    [sell(1, 'quartz_block', 1), sell(1, 'lumen_pillar', 1)],
  ],
  shepherd: [
    [buy('white_wool', 18), buy('brown_wool', 18), buy('black_wool', 18), buy('gray_wool', 18), gear(2, 'shears')],
    [buy('white_dye', 12), buy('gray_dye', 12), buy('black_dye', 12), buy('light_blue_dye', 12), buy('lime_dye', 12),
      sell(1, 'white_wool', 1, 16), sell(1, 'red_wool', 1, 16), sell(1, 'blue_wool', 1, 16), sell(1, 'white_carpet', 4, 16), sell(1, 'red_carpet', 4, 16)],
    [buy('yellow_dye', 12), buy('light_gray_dye', 12), buy('orange_dye', 12), buy('red_dye', 12), buy('pink_dye', 12), sell(3, 'bed', 1)],
    [buy('brown_dye', 12), buy('purple_dye', 12), buy('blue_dye', 12), buy('green_dye', 12), buy('magenta_dye', 12), buy('cyan_dye', 12), sell(3, 'banner', 1)],
    [sell(2, 'painting', 3)],
  ],
  toolsmith: [
    [buy('coal', 15), gear(1, 'stone_axe'), gear(1, 'stone_shovel'), gear(1, 'stone_pickaxe'), gear(1, 'stone_hoe'), buy('copper_ingot', 10), gear(2, 'copper_pickaxe'), gear(2, 'copper_axe'), gear(1, 'copper_shovel')],
    [buy('iron_ingot', 4, 12), BELL],
    [buy('flint', 30, 12), ench(1, 'iron_axe'), ench(1, 'iron_shovel'), ench(1, 'iron_pickaxe'), gear(4, 'skycrystal_hoe', { max: 3 })],
    [buy('skycrystal', 1, 12), ench(12, 'skycrystal_axe'), ench(5, 'skycrystal_shovel')],
    [ench(13, 'skycrystal_pickaxe')],
  ],
  weaponsmith: [
    [buy('coal', 15), gear(3, 'iron_axe'), ench(2, 'iron_sword'), buy('copper_ingot', 10), gear(2, 'copper_sword'), gear(2, 'copper_axe')],
    [buy('iron_ingot', 4, 12), BELL],
    [buy('flint', 24, 12)],
    [buy('skycrystal', 1, 12), ench(12, 'skycrystal_axe')],
    [ench(8, 'skycrystal_sword')],
  ],
  // the old hamlet blacksmith at an anvil (kept for worlds made before the thirteen trades)
  smith: [
    [buy('coal', 15), gear(5, 'iron_axe'), gear(7, 'iron_sword')],
    [buy('iron_ingot', 4, 12), gear(9, 'iron_chestplate')],
    [buy('flint', 24, 12), gear(6, 'iron_helmet'), sell(1, 'bucket', 1)],
    [buy('skycrystal', 1, 12, { out: 2 }), ench(14, 'iron_pickaxe')],
    [ench(30, 'skycrystal_pickaxe'), ench(24, 'skycrystal_sword')],
  ],
};
// old save names -> the classic ones
export const PROF_ALIAS = { weaver: 'shepherd', scribe: 'librarian', fisher: 'fisherman' };
export const PROFESSIONS = ['armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher', 'leatherworker', 'librarian', 'mason', 'shepherd', 'toolsmith', 'weaponsmith'];
export const TIER_XP = [0, 10, 70, 150, 250];
export const TIER_NAMES = ['', '', '', '', ''];          // the folk never say what rank they are
export const OFFERS_PER_TIER = 2;
export const profOf = p => PROF_ALIAS[p] || p;

// a name, an id, or a list of names (the first one this build has: the classic item, then a stand-in)
const resolve = n => (n == null ? undefined : Array.isArray(n) ? n.map(resolve).find(x => x !== undefined) : typeof n === 'number' ? n : B[n]);
// Build a villager's offers up to its current tier (deterministic per villager seed and tier).
export function offersFor(v, enchantRoll) {
  const out = [];
  const tiers = TRADES[profOf(v.prof)];
  if (!tiers) return out;
  for (let t = 0; t <= v.tier && t < tiers.length; t++) {
    const r = mulberry(((v.seed >>> 0) ^ Math.imul(t + 1, 0x9e3779b1)) >>> 0);
    const pool = tiers[t].filter(e => resolve(e.give) !== undefined && resolve(e.take) !== undefined);
    for (let k = 0; k < OFFERS_PER_TIER && pool.length; k++) {
      const e = pool.splice(Math.floor(r() * pool.length), 1)[0];
      const take = resolve(e.take);
      const o = { give: { id: resolve(e.give), n: e.gn }, take: { id: take, n: e.tn }, uses: 0, max: e.max,
        xp: e.xp ?? (e.buy ? XP_BUY : XP_SELL)[t], demand: 0, tier: t, mult: e.mult };
      if (resolve(e.give2) !== undefined) o.give2 = { id: resolve(e.give2), n: e.g2n };   // a missing second item is waived
      if (e.special && enchantRoll) {
        // the roll gives the enchantment, or { ench, price } for a librarian book (enchant.js tradeBook)
        const got = enchantRoll(take, t, r, e.special), priced = got && got.price !== undefined && typeof got.ench === 'object';
        o.take.ench = priced ? got.ench : got;
        if (priced && got.id !== undefined) { o.take.id = got.id; if (got.book) o.take.book = got.book; if (!Object.keys(got.ench || {}).length) delete o.take.ench; }   // a librarian's knowledge book (src/magic/books.js)
        if (e.special === 'book') o.give.n = priced ? got.price : bookPrice(o.take.ench, r);
        if (e.special === 'ench') o.give.n = Math.min(64, e.gn + Math.floor(r() * 15));   // the classic 5-19 enchant cost
      }
      if (e.special === 'book' && !o.take.ench) o.give.n = 5 + Math.floor(r() * 10);
      out.push(o);
    }
  }
  return out;
}
// enchanted books: 2 + 3 per level + a random part, as in the classic librarian
export function bookPrice(ench, r = Math.random) {
  const lvl = Math.max(1, ...Object.values(ench || {}));
  return Math.min(64, 2 + 3 * lvl + Math.floor(r() * (5 + lvl * 10)));
}
// The price of the first payment item. Classic offers (they carry `mult`):
//   base + max(0, floor(base * demand * mult)) - floor(rep * mult) - hero cut - standing cut - grateful cut, clamped to 1..64,
//   hero cut = max(1, floor((0.3 + 0.0625 * (level - 1)) * base)) while the player carries the hero mark.
//   standing cut (villagers/respect.js): stage 1..4 -> 5%, 12%, 20%, 28% off; grateful I..V -> 15%..35% off.
// Offers from before the thirteen trades (no `mult`) keep the old gentle rule.
const STAGE_CUT = [0, 0.05, 0.12, 0.20, 0.28];
export function price(o, rep = 0, hero = o.hero || 0, extra = null) {
  const base = o.give.n;
  const stage = Math.max(0, Math.min(4, (extra?.stage ?? o.stage ?? 0) | 0));
  const grateful = Math.max(0, Math.min(5, (extra?.grateful ?? o.grateful ?? 0) | 0));
  if (o.mult === undefined) {
    const demand = Math.max(0, Math.floor(base * o.demand * 0.05));
    const discount = Math.floor(Math.max(-10, Math.min(30, rep)) / 10);
    let p = base + demand - discount;
    if (stage > 0) p -= stage >= 2 ? Math.max(1, Math.floor(STAGE_CUT[stage] * base)) : Math.floor(STAGE_CUT[stage] * base);
    if (grateful > 0) p -= Math.max(1, Math.floor(Math.min(0.35, 0.15 + 0.05 * (grateful - 1)) * base));
    return Math.max(1, Math.min(64, p));
  }
  let p = base + Math.max(0, Math.floor(base * (o.demand || 0) * o.mult)) - Math.floor(rep * o.mult);
  if (hero > 0) p -= Math.max(1, Math.floor((0.3 + 0.0625 * (hero - 1)) * base));
  if (stage > 0) p -= stage >= 2 ? Math.max(1, Math.floor(STAGE_CUT[stage] * base)) : Math.floor(STAGE_CUT[stage] * base);
  if (grateful > 0) p -= Math.max(1, Math.floor(Math.min(0.35, 0.15 + 0.05 * (grateful - 1)) * base));
  return Math.max(1, Math.min(64, p));
}
// What the player receives from an offer: standing stage and the Grateful buff raise returns (especially when selling to folk).
export function takeAmount(o, stage = o.stage || 0, grateful = o.grateful || 0) {
  let n = o.take?.n || 1;
  const st = Math.max(0, Math.min(4, stage | 0)), gr = Math.max(0, Math.min(5, grateful | 0));
  if (o.buy) {
    if (st >= 4 && gr >= 3) n += 2;
    else if (st >= 3 || gr >= 2) n += 1;
  } else if (n > 1 && st >= 4 && gr >= 2) {
    n += 1;
  }
  return Math.max(1, Math.min(64, n));
}
// restock: uses reset; demand rises for offers used more than half their uses and falls otherwise (classic
// demand += uses - (max - uses)), never below zero so the folk forgive a glut within a few days
export function restock(v) {
  for (const o of v.offers) {
    if (o.mult === undefined) o.demand = Math.max(0, o.demand + (o.uses > o.max / 2 ? 1 : -1));
    else o.demand = Math.max(0, (o.demand || 0) + o.uses - (o.max - o.uses));
    o.uses = 0;
  }
}
export const needsRestock = v => !!v.offers?.some(o => o.uses > 0);

// ---------- recipes for the stations and gear this module brings ----------
let recipesDone = false;
export function addVillagerRecipes() {
  if (recipesDone) return; recipesDone = true;
  const src = 'villagers';
  if (B.cauldron !== undefined) shaped(['I I', 'I I', 'III'], { I: B.iron_ingot }, B.cauldron, 1, src);
  const L = B.leather;
  if (L !== undefined) {
    const pat = { helmet: ['LLL', 'L L'], chestplate: ['L L', 'LLL', 'LLL'], leggings: ['LLL', 'L L', 'L L'], boots: ['L L', 'L L'] };
    for (const [s, p] of Object.entries(pat)) if (B['leather_' + s] !== undefined) shaped(p, { L }, B['leather_' + s], 1, src);
  }
}
addVillagerRecipes();
