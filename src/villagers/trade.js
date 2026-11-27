// Trade with the folk, beyond the classic offers (trades.js): a thriving settlement trades better, your
// standing with the folk shows in gifts, and they feel your home's field. Pure functions; index.js applies them.
//
// prosperity in [0, 1]: people, finished homes, a full larder, stock in store, a warm field at the plaza, and
// the trade done there (vx.boost, at most +0.25).
export function prosperity(s, field = 0.5) {
  const vx = s.vx || {}, st = vx.stock || {};
  const pop = s.folk.filter(v => v.alive && !v.baby).length;
  const homes = (vx.jobs || []).filter(j => j.done && (j.kind === 'house' || j.kind === 'repair')).length + (s.id.startsWith('set:') ? 3 : 0);
  const p = 0.25 * Math.min(1, pop / 8) + 0.2 * Math.min(1, homes / 5) + 0.2 * Math.min(1, (s.food || 0) / 32)
    + 0.15 * Math.min(1, ((st.wood || 0) + (st.stone || 0)) / 120) + 0.2 * field
    + Math.min(0.25, vx.boost || 0);                  // trade kicks life: each trade adds a little (index.js), bounded
  return Math.max(0, Math.min(1, p));
}
// Classic trade numbers are the baseline (src/balance.js CLASSIC.trades; trades.js prices and uses): an ordinary
// settlement adds nothing. Only a thriving one (prosperity above 0.6) is kinder: up to 3 reputation points on
// prices and one extra use per offer at restock. It never makes a price dearer than classic.
export const THRIVING = 0.6;
export const repBonus = p => (p > THRIVING ? Math.round((p - THRIVING) / (1 - THRIVING) * 3) : 0);
export const restockBonus = p => (p > 0.8 ? 1 : 0);
// a gift: once a day at most, when the folk think well of you; what they give comes from what they have
export const GIFT_REP = 15;
export function giftFor(rep, prof, stock, roll) {
  if (rep < GIFT_REP || roll > 0.12 + Math.min(0.2, (rep - GIFT_REP) / 200)) return null;
  const pool = GIFTS[prof] || GIFTS.none;
  const pick = pool[Math.floor(roll * 997) % pool.length];
  return pick;
}
export const GIFTS = {
  farmer: [['bread', 2], ['carrot', 3], ['apple', 2]], fisherman: [['cooked_fish', 1], ['bread', 1]], butcher: [['cooked_pork', 1], ['bread', 1]],
  mason: [['stone_bricks', 4], ['clay', 4]], cleric: [['torch', 4], ['glowcap', 1]], librarian: [['book', 1], ['paper', 3]],
  cartographer: [['paper', 3], ['compass', 1]], fletcher: [['arrow', 8], ['stick', 4]], shepherd: [['white_wool', 2]],
  leatherworker: [['leather', 2]], toolsmith: [['iron_nugget', 4], ['stone_pickaxe', 1]], weaponsmith: [['iron_nugget', 4]],
  armorer: [['iron_nugget', 4]], none: [['red_flower', 1], ['yellow_flower', 1], ['bread', 1], ['apple', 1]],
};
// how they react to the field of your home: 'warm' (they linger and hum), 'cold' (they keep away), or null
export function homeMood(field) { return field >= 0.62 ? 'warm' : field <= 0.38 ? 'cold' : null; }
