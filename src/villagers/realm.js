// The player's realm. Leif: "as you build bigger and bigger, the whole world and all villagers get stronger
// because of trade, so your kingdom spreads too." The realm is the player's home and every settlement they woke,
// founded or trade with. Prosperity (bounded, 0..1) sets what a settlement can afford: the folk's gear, how many
// guards and how hard they hit, how big and how well its houses are built, which trades it has room for and how
// far its newcomers have already learned their trade. Pure module.
//
// Classic trade prices stay the baseline (see trade.js): nothing here changes an offer's price or a trade's XP.

// gear by tier: 0 none, 1 leather and stone, 2 chain and iron tools, 3 iron, 4 skycrystal
export const GEAR = [
  { armor: null, tool: 'wooden', weapon: null },
  { armor: 'leather', tool: 'stone', weapon: 'stone_sword' },
  { armor: 'chain', tool: 'iron', weapon: 'iron_sword' },
  { armor: 'iron', tool: 'iron', weapon: 'iron_sword' },
  { armor: 'skycrystal', tool: 'skycrystal', weapon: 'skycrystal_sword' },
];
export const tierOf = p => (p >= 0.85 ? 4 : p >= 0.65 ? 3 : p >= 0.45 ? 2 : p >= 0.25 ? 1 : 0);
export const gearOf = p => GEAR[tierOf(p)];
// guards: how many of the adults keep watch, and what a guard is worth
export function guards(p, adults) { return Math.min(adults, adults > 0 ? 1 + Math.floor(p * 4) : 0); }
export function guardStats(p) { const t = tierOf(p); return { damage: 4 + 2 * t, health: 20 + 5 * t, armor: GEAR[t].armor }; }
// houses: the role grows and the stone gets better with prosperity
export function houseRole(p, n) { return n === 0 ? 'hut' : p >= 0.85 && n % 4 === 3 ? 'villa' : p >= 0.8 ? (n % 2 ? 'townhouse' : 'farmhouse') : p >= 0.55 ? (n % 3 === 2 ? 'farmhouse' : 'cottage') : 'cottage'; }
export function palettePick(p) { return p >= 0.75 ? { stone: 'grey', roof: 'slate' } : p >= 0.5 ? { stone: 'grey' } : {}; }
// trades a settlement has room for (more stations as it thrives): 4 at first, all 13 when it is rich
export const tradeSlots = p => Math.min(13, 4 + Math.floor(p * 10));
// the tier a newcomer starts its trade at (taught at home), at most journeyman; offers and prices stay classic
export const apprenticeTier = p => Math.min(2, Math.max(0, tierOf(p) - 1));

// strength of a realm: its settlements' people and prosperity, its trade and the player's own home
// s: [{ pop, prosperity, trades }], home: { field (0..1), wealth (0..1) }
export function realmStrength(list, home = {}) {
  let v = 0;
  for (const s of list) v += (s.pop || 0) * (0.4 + (s.prosperity || 0)) + Math.min(40, s.trades || 0) * 0.15;
  v += 6 * (home.field ?? 0.5) + 6 * (home.wealth ?? 0);
  return Math.round(v * 10) / 10;
}
// how a settlement holds against the shadow: its own guards and the realm behind it (bounded)
export function resistance(p, adults, strength) { const g = guardStats(p); return Math.min(0.9, guards(p, adults) * g.damage / 60 + Math.min(0.4, strength / 150)); }
// a daughter hamlet: a thriving, crowded settlement sends a few folk out to found one nearby
export const DAUGHTER = { prosperity: 0.7, pop: 8, gap: 3 * 24000, min: 60, max: 110, folk: 3 };
export function wantsDaughter(s, ticks) {
  const vx = s.vx || {}, pop = s.folk.filter(v => v.alive && !v.baby).length;
  return (vx.prosperity || 0) >= DAUGHTER.prosperity && pop >= DAUGHTER.pop && ticks - (vx.daughterAt ?? -1e9) >= DAUGHTER.gap;
}
