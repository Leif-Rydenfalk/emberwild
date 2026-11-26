// Hearthfolk trading: professions from workstations, five tiers unlocked by trading, prices that move with
// demand and with how you have treated the settlement, restocks twice a day. Currency: lumen shards.
import { BY_NAME as B } from './blocks.js';
import { mulberry } from './noise.js';

// [give id, give n, take id, take n, uses, xp]  (give = what the player pays)
const S = () => B.lumen_shard;
const T = {
  farmer: [
    [[B.wheat, 20, S(), 1, 16, 2], [B.pumpkin, 6, S(), 1, 12, 2], [S(), 1, B.bread, 6, 16, 1]],
    [[S(), 1, B.apple, 4, 16, 5], [B.wheat_seeds, 32, S(), 1, 12, 10]],
    [[S(), 3, B.golden_apple, 1, 6, 10], [B.cooked_meat, 8, S(), 1, 12, 20]],
    [[S(), 2, B.jack_lantern, 1, 12, 15]],
    [[S(), 4, B.glow_lamp, 2, 12, 30]],
  ],
  smith: [
    [[B.coal, 15, S(), 1, 16, 2], [S(), 5, B.iron_axe, 1, 12, 1], [S(), 7, B.iron_sword, 1, 12, 1]],
    [[B.iron_ingot, 4, S(), 1, 12, 10], [S(), 9, B.iron_chestplate, 1, 12, 5]],
    [[B.flint, 24, S(), 1, 12, 20], [S(), 6, B.iron_helmet, 1, 12, 10], [S(), 1, B.bucket, 1, 12, 10]],
    [[B.skycrystal, 1, S(), 2, 12, 30], [S(), 14, B.iron_pickaxe, 1, 3, 15, 'ench']],
    [[S(), 30, B.skycrystal_pickaxe, 1, 3, 30, 'ench'], [S(), 24, B.skycrystal_sword, 1, 3, 30, 'ench']],
  ],
  fletcher: [
    [[B.stick, 32, S(), 1, 16, 2], [S(), 1, B.arrow, 16, 12, 1], [B.flint, 26, S(), 1, 12, 2]],
    [[B.string, 14, S(), 1, 16, 10], [S(), 2, B.bow, 1, 12, 5]],
    [[B.feather, 24, S(), 1, 16, 20]],
    [[S(), 8, B.bow, 1, 3, 15, 'ench']],
    [[S(), 3, B.arrow, 32, 12, 30]],
  ],
  weaver: [
    [[B.string, 18, S(), 1, 16, 2], [S(), 1, B.white_wool, 3, 16, 1]],
    [[S(), 1, B.red_wool, 2, 16, 5], [S(), 1, B.blue_wool, 2, 16, 5]],
    [[S(), 3, B.bed, 1, 12, 10]],
    [[S(), 2, B.purple_wool, 4, 12, 15]],
    [[S(), 4, B.lime_wool, 8, 12, 30]],
  ],
  cartographer: [
    [[B.paper, 24, S(), 1, 16, 2], [S(), 7, B.compass ?? B.book, 1, 12, 1]],
    [[B.glass_pane, 11, S(), 1, 12, 10]],
    [[S(), 12, B.void_eye, 1, 3, 20]],
    [[S(), 7, B.obsidian, 4, 12, 15]],
    [[S(), 8, B.riftstone, 1, 6, 30]],
  ],
  scribe: [
    [[B.paper, 24, S(), 1, 16, 2], [S(), 9, B.bookshelf, 1, 12, 1], [S(), 5, B.enchanted_book, 1, 12, 1, 'book']],
    [[B.book, 4, S(), 1, 12, 10], [S(), 1, B.glow_lamp, 1, 12, 5], [S(), 12, B.enchanted_book, 1, 12, 5, 'book']],
    [[B.azurite, 5, S(), 1, 12, 20], [S(), 18, B.enchanted_book, 1, 12, 10, 'book']],
    [[S(), 5, B.arcane_table, 1, 6, 15], [S(), 24, B.enchanted_book, 1, 12, 15, 'book']],
    [[S(), 20, B.name_tag, 1, 12, 30]],
  ],
  fisher: [
    [[B.string, 20, S(), 1, 16, 2], [S(), 1, B.cooked_chicken, 6, 16, 1]],
    [[B.raw_meat, 10, S(), 1, 16, 10]],
    [[B.reed_stalk, 24, S(), 1, 12, 20]],
    [[S(), 3, B.water_bucket, 1, 12, 15]],
    [[S(), 1, B.golden_apple, 1, 6, 30]],
  ],
};
export const PROFESSIONS = Object.keys(T);
export const TIER_XP = [0, 10, 70, 150, 250];
export const TIER_NAMES = ['', '', '', '', ''];          // the folk never say what rank they are

// Build a villager's offers for its current tier (deterministic per villager seed).
export function offersFor(v, enchantRoll) {
  const r = mulberry(v.seed);
  const out = [];
  const tiers = T[v.prof] || T.farmer;
  for (let t = 0; t <= v.tier && t < tiers.length; t++) {
    const pool = tiers[t].slice();
    for (let k = 0; k < Math.min(2, pool.length); k++) {
      const [gi, gn, ti, tn, uses, xp, special] = pool.splice(Math.floor(r() * pool.length), 1)[0];
      if (gi === undefined || ti === undefined) continue;
      const o = { give: { id: gi, n: gn }, take: { id: ti, n: tn }, uses: 0, max: uses, xp, demand: 0, tier: t };
      if (special && enchantRoll) o.take.ench = enchantRoll(ti, t, r, special);
      out.push(o);
    }
  }
  return out;
}
// price after demand and reputation (only the first payment item moves; the shard price never drops below 1)
export function price(o, rep) {
  const base = o.give.n;
  const demand = Math.max(0, Math.floor(base * o.demand * 0.05));
  const discount = Math.floor(Math.max(-10, Math.min(30, rep)) / 10);
  return Math.max(1, Math.min(64, base + demand - discount));
}
export function restock(v) {
  for (const o of v.offers) { o.demand = Math.max(0, o.demand + (o.uses > o.max / 2 ? 1 : -1)); o.uses = 0; }
}
