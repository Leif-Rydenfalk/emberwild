// Loot that makes sense (Leif 2026-12-03: "the loot is the same in every crate. and rooms need purpose ... there should be
// different levels of wealth and different loot. and should an abandoned house have fresh bread? no of course not. it must
// be logical"). What a container holds follows from WHERE it stands (the room's purpose), HOW RICH the place was (five
// levels) and WHAT BECAME OF IT (lived in .. ruined). Every container draws its own theme and its own few things from it,
// so two crates in one house are not the same, and some are empty. Pure and node-safe; contents.js composes with it,
// structures.js asks it where a chest stands. Only never-opened chests ever see this (opened ones are saved).
import { BY_NAME as B, ITEMS } from '../blocks.js';
import { hash3 } from '../noise.js';
import { DAY } from '../magic/freshness.js';

// ---------------------------------------------------------------- wealth
export const WEALTH = ['destitute', 'poor', 'modest', 'wealthy', 'noble'];
export const wealthLevel = w => w < 0.16 ? 0 : w < 0.34 ? 1 : w < 0.6 ? 2 : w < 0.82 ? 3 : 4;
export const AMOUNT = [0.45, 0.7, 1, 1.25, 1.55];
const KIND_WEALTH = { castle: 0.8, manor: 0.84, empire_seat: 0.92, citadel: 0.85, vault: 0.9, treasury: 0.92, sanctum: 0.7, hermit_hut: 0.14, raider_camp: 0.28, siege_camp: 0.34, battlefield: 0.3,
  burned_farmstead: 0.24, plague_pit: 0.1, waystone: 0.3, watchtower: 0.4, snow_dome: 0.3, mine: 0.3, shipwreck: 0.55, tomb: 0.75, ruin: 0.45 };
const SIZE_UP = { huge: 0.16, large: 0.1, city: 0.16, town: 0.08, medium: 0.03 };
const unit = (a, b, c, d) => hash3(a | 0, b | 0, c | 0, d | 0);

// the house (plan.dwellings) and the room (its record, structgen/houses.js) a chest stands in
export function dwellingAt(plan, x, y, z) {
  for (const d of plan?.dwellings || []) {
    const fh = d.fh || 4;
    const room = (d.rooms || []).find(q => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1 && y > q.y && y <= q.y + fh);
    if (room) return { house: d, room };
    if (x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1 && y > d.y - 6 && y <= d.y + (d.floors || 1) * fh + 3) return { house: d, room: null };
  }
  return null;
}
// 0..1: the household's own wealth when the house has one (rooms.js), else the place's, with the house's own luck
export function wealthAt(plan, x, y, z, kind, house = null) {
  const hh = house?.household;
  if (hh && typeof hh.wealth === 'number') return hh.wealth;
  const k = kind || plan?.kind, site = plan?.site || {};
  const hx = house ? house.x0 : plan?.id ?? x >> 5, hz = house ? house.z0 : plan?.id ?? z >> 5;
  const base = KIND_WEALTH[k] ?? (typeof site.wealth === 'number' ? site.wealth : 0.14 + unit(plan?.id ?? 0, 5, 9, 731) * 0.5);
  const own = house ? (unit(hx, 17, hz, 733) - 0.5) * 0.4 : (unit(hx, 19, hz, 739) - 0.5) * 0.14;
  const role = house?.role === 'manor' || house?.role === 'villa' ? 0.3 : 0;
  return Math.max(0, Math.min(1, base + (SIZE_UP[site.size] || 0) + own + role));
}
// the purpose of the room a chest stands in -> the stock it keeps
const PURPOSE = { hearth: 'kitchen', living: 'house', bedroom: 'bedroom', pantry: 'pantry', wash: 'wash', study: 'library', shrine: 'shrine', store: 'store', cellar: 'cellar' };
const SMITHS = /smith|armorer|armourer/;
export const workRole = trade => SMITHS.test(trade || '') ? 'smithy' : 'workshop';
export function purposeRole(found) {
  const q = found?.room; if (!q) return null;
  if (q.purpose === 'workshop' || q.type === 'workshop') return workRole(found.house?.household?.trade);
  return PURPOSE[q.purpose] || (q.type === 'cellar' ? 'cellar' : null);
}

// ---------------------------------------------------------------- condition
// 'intact' (lived in), 'recent' (left lately), 'abandoned' (long), 'ruined', 'burned', 'looted', 'flooded', 'haunted'
export function conditionOf(st, house = null) {
  if (house && house.living) return 'intact';
  if (!st) return 'abandoned';
  if (st.living) return house && house.living === false ? 'abandoned' : 'intact';
  const f = st.flags || {}, s = st.severity ?? 0.5;
  if (f.burn && s > 0.45) return 'burned';
  if (f.flood) return 'flooded';
  if (st.state === 'haunted') return 'haunted';
  if (f.breach || f.boarded || (st.state === 'ruined' && s > 0.6 && st.age !== 'ruined')) return 'looted';
  if (st.age === 'ruined' || s > 0.72) return 'ruined';
  return s < 0.45 ? 'recent' : 'abandoned';
}
export const SCALE = { intact: 1, recent: 0.85, abandoned: 0.7, ruined: 0.5, haunted: 0.7, looted: 0.4, burned: 0.5, flooded: 0.6 };
export const EMPTY_CHANCE = { intact: 0.02, recent: 0.07, abandoned: 0.13, ruined: 0.22, haunted: 0.12, looted: 0.3, burned: 0.2, flooded: 0.15 };
const EMPTY_BY_WEALTH = [0.18, 0.09, 0.03, 0.01, 0];
export const emptyChance = (cond, lvl) => (EMPTY_CHANCE[cond] ?? 0.12) + EMPTY_BY_WEALTH[lvl];

// ---------------------------------------------------------------- what does not keep
const SOFT = /^(bread|egg|milk_bucket|dough|cookie|pumpkin_pie|melon_slice|mushroom_stew|red_mushroom|brown_mushroom|bramble_berries|tomato|grapes|butter|raw_.*|cooked_.*|bacon|.*_pie|.*_stew|.*_soup|.*_portion|kitchen_.*feast.*|sausage|steak|minced_.*|.*berries|strawberry|lettuce|spinach|cucumber|peach|pear|plum|cherries|cake.*)$/;
const ROOTS = /^(apple|carrot|potato|beetroot|cabbage|onion|turnip|parsnip|garlic|leek|pumpkin|squash|cheese|smoked_ham|lichen_bread)$/;   // keep a while
const KEEPS = /^(jerky|dried_.*|raisins|prunes|pickles|sauerkraut|pickled_.*|honey_bottle|salt|blessed_salt|wheat|barley|oats|rye|.*_seeds|sugar|aged_cheese|rotten_food|kitchen_slush|golden_.*|enchanted_.*|red_wine|young_wine|aged_wine|vintage_wine|mead|cider|ale|flat_ale|vinegar)$/;
// what time does to drink left standing: ale turns; wine turns, or in a few bottles ages into something better
const TURNS = { ale: [['flat_ale', 0.3], ['vinegar', 1]], flat_ale: [['vinegar', 1]], cider: [['vinegar', 0.6]], young_wine: [['vinegar', 0.8], ['red_wine', 1]], red_wine: [['vinegar', 0.4], ['aged_wine', 0.85]], aged_wine: [['vinegar', 0.2], ['vintage_wine', 0.6]] };
export const freshFood = name => !KEEPS.test(name || '') && (SOFT.test(name || '') || ROOTS.test(name || ''));
const ORGANIC = /^(paper|book|faded_letter|drawn_chart|wild_chart|white_wool|string|leather|feather|straw|stick|banner|.*_dye|.*_seeds|wheat|barley|oats|rye|candle)$/;
const IRONWARE = /^(iron_|chain_|shears|flint_striker|bucket|skillet|crossbow|mace)/;
// when food was made, for things a place has kept: long ago (stage 'plain': no freshness bonus, src/magic/freshness.js)
export const OLD_T = -40 * DAY;
export const STALE = cond => ({ t: cond === 'recent' ? -4 * DAY : OLD_T });

// the last word on a container: whatever composed it, time has passed. Walks baskets and crates; changes nothing in a
// lived-in place; safe to run twice (what it has judged carries fr).
export function settle(list, cond, r) {
  if (cond === 'intact' || !Array.isArray(list)) return list;
  const food = B.rotten_food;
  let rot = list.filter(s => s.id === food).length;
  for (let i = list.length - 1; i >= 0; i--) {
    const st = list[i]; if (!st) continue;
    const d = ITEMS[st.id], name = d?.name || '';
    if (Array.isArray(st.items)) { settle(st.items, cond, r); if (!st.items.length && !/chest|bundle/.test(name)) list.splice(i, 1); continue; }
    if (cond === 'burned' && ORGANIC.test(name)) { if (r() < 0.6) list.splice(i, 1); else Object.assign(st, { id: B.charcoal, n: Math.min(st.n, 3) }), delete st.text, delete st.title, delete st.fr, delete st.book; continue; }
    if (cond === 'flooded' && (name === 'paper' || name === 'book')) { list.splice(i, 1); continue; }
    if (TURNS[name] && cond !== 'recent') {
      if (st.fr && st.fr.t < 0) continue;
      const u = r(), to = TURNS[name].find(t => u < t[1])?.[0];
      if (to && B[to] !== undefined) st.id = B[to];
      st.fr = { t: OLD_T }; delete st.units; continue;
    }
    if (freshFood(name)) {
      if (st.fr && st.fr.t < 0) continue;   // judged before
      const keepsAWhile = ROOTS.test(name), left = cond === 'recent' ? (keepsAWhile ? 0.8 : 0.3) : cond === 'abandoned' && keepsAWhile ? 0.12 : 0;
      if (r() < left) { st.fr = STALE(cond); st.n = Math.max(1, Math.ceil(st.n / 2)); delete st.units; continue; }
      // what is left of it: rot, one small heap a container at most, or nothing at all
      if (food !== undefined && rot < 1 && cond !== 'burned' && r() < (cond === 'recent' ? 0.7 : 0.4)) { rot++; Object.assign(st, { id: food, n: Math.max(1, Math.min(3, st.n)) }); delete st.fr; delete st.units; delete st.ess; }
      else if (cond === 'burned' && r() < 0.3 && B.charcoal !== undefined) { Object.assign(st, { id: B.charcoal, n: 1 }); delete st.fr; delete st.units; }
      else list.splice(i, 1);
      continue;
    }
    if (d?.food && !st.fr) st.fr = STALE(cond);   // what keeps is still old
    // iron rusts, edges chip: the older and wetter, the worse
    if (d?.durability && (IRONWARE.test(name) || cond === 'ruined' || cond === 'flooded')) {
      const floor = { recent: 0.15, abandoned: 0.4, haunted: 0.4, looted: 0.5, burned: 0.55, flooded: 0.6, ruined: 0.65 }[cond] ?? 0.4;
      st.dmg = Math.min(d.durability - 1, Math.max(st.dmg | 0, Math.floor(d.durability * (floor + r() * 0.25))));
    }
  }
  return list;
}

// ---------------------------------------------------------------- stock
// A line: [item, lo, hi, minLevel, maxLevel, opts]. '$dye' the family's colour, '$tool:kind' a tool of the place's
// quality, '$trade' a thing of the household's craft, '$arm:kind' arms of the place's quality.
const L = (name, lo = 1, hi = lo, min = 0, max = 4, op) => [name, lo, hi, min, max, op];
const T = (w, pick, lines, min = 0, max = 4) => ({ w, pick, lines, min, max });
const worn = { worn: true };
const letter = write => L('faded_letter', 1, 1, 1, 4, { write, rare: true });

export const STOCK = {
  kitchen: [
    T(3, [2, 4], [L('bread', 1, 4, 0, 3), L('apple', 1, 3), L('cheese', 1, 3, 2), L('egg', 1, 5, 1), L('butter', 1, 2, 2), L('cooked_meat', 1, 3, 1), L('smoked_ham', 1, 1, 3), L('honey_bottle', 1, 2, 3), L('bowl', 1, 2)]),   // the bread bin
    T(2, [2, 4], [L('bowl', 1, 4), L('wooden_spoon', 1, 1), L('flint_knife', 1, 1, 0, 1, worn), L('iron_knife', 1, 1, 2, 4, worn), L('skillet', 1, 1, 2, 4, worn), L('glass_flask', 1, 4, 2), L('crock', 1, 2, 1), L('bucket', 1, 1, 2), L('candle', 1, 3, 1)]),   // crockery
    T(2, [2, 4], [L('wheat', 2, 7), L('barley', 2, 6, 1), L('oats', 2, 6), L('salt', 1, 3, 2), L('sugar', 1, 4, 2), L('potato', 2, 6), L('onion', 1, 4), L('dried_herbs', 1, 3, 1), L('bowl', 1, 2)]),   // dry goods
    T(2, [2, 4], [L('carrot', 2, 5), L('potato', 2, 5), L('cabbage', 1, 3), L('beetroot', 1, 4), L('onion', 1, 4), L('turnip', 1, 4, 0, 2), L('tomato', 1, 3, 1), L('raw_beef', 1, 2, 2), L('raw_chicken', 1, 2, 2), L('bacon', 1, 3, 2)]),   // for the pot
    T(1, [1, 3], [L('red_wine', 1, 3, 3), L('ale', 1, 3, 1), L('mug', 1, 3), L('mead', 1, 2, 2), L('cider', 1, 3, 1), L('pickles', 1, 3, 2), L('jerky', 1, 4, 1), L('pickled_onions', 1, 2, 2), L('honey_bottle', 1, 2, 3), L('glass_flask', 1, 2, 2)], 1),
  ],
  pantry: [
    T(3, [2, 4], [L('wheat', 3, 10), L('barley', 2, 8, 1), L('oats', 2, 7), L('rye', 2, 7, 0, 2), L('salt', 1, 4, 2), L('sugar', 1, 5, 2), L('bowl', 1, 2)]),   // sacks
    T(2, [2, 4], [L('pickles', 1, 4, 1), L('sauerkraut', 1, 4), L('pickled_beets', 1, 3, 1), L('pickled_onions', 1, 3, 1), L('dried_apple', 1, 5), L('dried_herbs', 1, 4), L('dried_mushrooms', 1, 4), L('honey_bottle', 1, 2, 3), L('crock', 1, 1, 1), L('glass_flask', 1, 3, 2)]),   // jars
    T(2, [2, 4], [L('potato', 2, 7), L('carrot', 2, 6), L('onion', 2, 5), L('cabbage', 1, 3), L('apple', 1, 6), L('turnip', 2, 5, 0, 2), L('cheese', 1, 3, 2), L('egg', 2, 6, 1)]),
    T(1, [1, 3], [L('smoked_ham', 1, 2, 2), L('jerky', 2, 6), L('dried_fish', 1, 4), L('smoked_sausage', 1, 3, 2), L('cheese', 1, 3, 2), L('bread', 2, 5)]),
  ],
  cellar: [
    T(2, [2, 4], [L('potato', 3, 8), L('carrot', 2, 6), L('beetroot', 1, 5), L('onion', 1, 5), L('apple', 2, 6), L('cabbage', 1, 3), L('pumpkin', 1, 2, 1)]),
    T(2, [2, 4], [L('ale', 1, 4, 1, 3), L('young_wine', 1, 3, 2, 3), L('red_wine', 1, 3, 3), L('aged_wine', 1, 3, 3), L('vintage_wine', 1, 2, 4), L('mead', 1, 3, 2), L('cider', 1, 4, 1), L('mug', 1, 4), L('glass_flask', 1, 4, 1)]),   // the drink
    T(1, [2, 3], [L('barley', 3, 8), L('grapes', 3, 9, 2), L('barley_seeds', 1, 5), L('grapevine_cutting', 1, 3, 2), L('mug', 1, 3), L('glass_flask', 1, 4, 2), L('bucket', 1, 1, 2), L('faded_letter', 1, 1, 1, 4, { write: 'brew' }), L('faded_letter', 1, 1, 2, 4, { write: 'vintner' })]),   // the brewer's corner
    T(2, [1, 4], [L('sauerkraut', 1, 4), L('pickles', 1, 4, 1), L('salt', 1, 4, 1), L('cheese', 1, 4, 2), L('aged_cheese', 1, 3, 3), L('smoked_ham', 1, 2, 2), L('honey_bottle', 1, 3, 3), L('crock', 1, 2)]),
    T(1, [1, 3], [L('coal', 2, 8), L('stick', 2, 8), L('rope', 1, 2, 1), L('bucket', 1, 1, 2), L('string', 1, 4), L('torch', 1, 5), L('flint', 1, 3)]),
  ],
  bedroom: [
    T(3, [2, 4], [L('white_wool', 1, 4, 1), L('$dye', 1, 2, 1, 4, { family: true }), L('leather_boots', 1, 1, 1, 3, worn), L('leather_chestplate', 1, 1, 2, 3, worn), L('leather_helmet', 1, 1, 1, 2, worn), L('string', 1, 3), L('straw', 1, 4, 0, 1), L('leather', 1, 2, 1)]),   // clothes and linen
    T(2, [2, 4], [L('faded_letter', 1, 1, 0, 4, { write: 'private' }), L('book', 1, 2, 2), L('candle', 1, 3), L('paper', 1, 4, 2), L('flower_pot', 1, 1, 1), L('feather', 1, 3), L('name_tag', 1, 1, 3), L('painting', 1, 1, 3), L('ink_sac', 1, 2, 2)]),   // keepsakes
    T(2, [1, 3], [L('copper_coin', 1, 4, 0, 1), L('copper_coin', 3, 12, 1, 3), L('old_coin', 1, 5, 2), L('gold_coin', 1, 3, 3), L('gold_nugget', 2, 6, 3), L('gold_ingot', 1, 3, 4), L('azurite', 1, 3, 4), L('verdant_gem', 1, 2, 4), L('golden_helmet', 1, 1, 4)], 0),   // the money box
    T(1, [1, 2], [L('candle', 1, 4), L('bowl', 1, 1), L('stick', 1, 3, 0, 1), L('bone', 1, 1, 0, 0), L('compass', 1, 1, 3), L('spyglass', 1, 1, 3), L('iron_knife', 1, 1, 2, 4, worn), letter('private')]),
  ],
  house: [
    T(2, [2, 4], [L('bread', 1, 3), L('apple', 1, 3), L('bowl', 1, 2), L('cheese', 1, 2, 2), L('potato', 1, 4), L('carrot', 1, 4), L('jerky', 1, 3, 1), L('cider', 1, 2, 1)]),
    T(2, [2, 4], [L('$tool:hoe', 1, 1, 0, 4, worn), L('$tool:axe', 1, 1, 0, 4, worn), L('$tool:shovel', 1, 1, 0, 4, worn), L('wheat_seeds', 1, 6), L('torch', 1, 5), L('flint', 1, 3), L('rope', 1, 2, 1), L('shears', 1, 1, 2, 4, worn)]),
    T(2, [2, 4], [L('$dye', 1, 2, 1, 4, { family: true }), L('string', 1, 4), L('white_wool', 1, 3), L('leather', 1, 3, 1), L('feather', 1, 4), L('candle', 1, 3), L('paper', 1, 3, 2), L('leather_boots', 1, 1, 1, 3, worn)]),
    T(1, [1, 3], [L('copper_coin', 1, 5), L('mug', 1, 2), L('old_coin', 1, 4, 2), L('gold_coin', 1, 2, 3), L('book', 1, 2, 2), L('faded_letter', 1, 1, 1, 4, { write: 'private' }), L('painting', 1, 1, 3), L('red_wine', 1, 2, 3), L('gold_ingot', 1, 2, 4)]),
    T(1, [1, 2], [L('stick', 2, 6), L('straw', 1, 5, 0, 1), L('bowl', 1, 1), L('coal', 1, 4), L('charcoal', 1, 4, 0, 2), L('oak_planks', 2, 8), L('bucket', 1, 1, 2)]),
  ],
  store: [
    T(2, [2, 4], [L('coal', 2, 9), L('charcoal', 2, 6), L('torch', 2, 8), L('$wood', 2, 8), L('stick', 3, 9), L('flint', 1, 4), L('oak_planks', 3, 10)]),   // fuel and timber
    T(2, [2, 4], [L('wheat', 2, 9), L('straw', 2, 8), L('wheat_seeds', 2, 8), L('barley_seeds', 1, 4, 1), L('bone_meal', 1, 4), L('barley', 2, 6, 1), L('$tool:hoe', 1, 1, 0, 4, worn)]),   // the farm's store
    T(2, [2, 4], [L('string', 1, 4), L('rope', 1, 3), L('leather', 1, 4, 1), L('white_wool', 1, 4), L('bucket', 1, 1, 1), L('shears', 1, 1, 1, 4, worn), L('lead', 1, 1, 2), L('saddle', 1, 1, 3), L('$tool:shovel', 1, 1, 0, 4, worn)]),
    T(1, [1, 3], [L('iron_ingot', 1, 4, 2), L('copper_ingot', 1, 4, 1), L('iron_nugget', 2, 8, 1), L('brick', 2, 8, 1), L('crock', 1, 2), L('glass_flask', 1, 3, 2), L('bowl', 1, 3)]),
  ],
  smithy: [
    T(3, [3, 5], [L('iron_ore', 1, 4, 0, 1), L('iron_ingot', 1, 4, 2), L('copper_ingot', 1, 4), L('coal', 2, 7), L('charcoal', 2, 6), L('iron_nugget', 2, 9, 1), L('gold_ingot', 1, 2, 4), L('flint', 1, 3)]),   // stock and fuel
    T(2, [2, 4], [L('$tool:pickaxe', 1, 1, 0, 4, { worn: true, unfinished: true }), L('$tool:axe', 1, 1, 0, 4, { worn: true, unfinished: true }), L('$tool:shovel', 1, 1, 0, 4, worn), L('shears', 1, 1, 1, 4, { worn: true, label: 'tongs' }), L('flint', 1, 3), L('coal', 1, 4), L('$tool:hoe', 1, 1, 0, 4, worn)]),   // work on the bench
    T(1, [2, 4], [L('$arm:sword', 1, 1, 1, 4, { worn: true, unfinished: true }), L('iron_helmet', 1, 1, 3, 4, worn), L('chain_chestplate', 1, 1, 2, 3, worn), L('arrow', 3, 10), L('iron_ingot', 1, 3, 1), L('coal', 1, 5), L('leather', 1, 3)]),
  ],
  workshop: [
    T(3, [2, 4], [L('$trade', 2, 6), L('$trade', 1, 5), L('$trade', 1, 4, 1), L('$trade', 1, 3, 2), L('stick', 2, 6), L('string', 1, 4), L('bowl', 1, 2)]),   // the craft's stock
    T(2, [2, 4], [L('$tool:axe', 1, 1, 0, 4, worn), L('$tool:pickaxe', 1, 1, 0, 4, worn), L('shears', 1, 1, 1, 4, worn), L('flint', 1, 3), L('oak_planks', 2, 9), L('stick', 2, 8), L('torch', 1, 4), L('iron_nugget', 1, 6, 2)]),
    T(1, [1, 3], [L('copper_coin', 2, 8), L('old_coin', 1, 5, 2), L('gold_coin', 1, 2, 3), L('paper', 1, 4, 1), L('faded_letter', 1, 1, 1, 4, { write: 'ledger' }), L('$trade', 1, 3)]),   // the till
  ],
  library: [
    T(3, [2, 4], [L('book', 1, 3), L('paper', 2, 7), L('book', 1, 4, 3), L('drawn_chart', 1, 1, 2), L('wild_chart', 1, 1, 2), L('faded_letter', 1, 1, 0, 4, { write: 'archive' })]),
    T(2, [2, 4], [L('paper', 2, 8), L('ink_sac', 1, 4), L('feather', 1, 3), L('candle', 1, 4), L('book', 1, 2), L('faded_letter', 1, 1, 0, 4, { write: 'archive' }), L('glass_flask', 1, 2, 2)]),
    T(1, [1, 3], [L('book', 1, 3), L('spyglass', 1, 1, 3), L('compass', 1, 1, 2), L('painting', 1, 1, 3), L('tarnished_key', 1, 1, 3, 4, { rare: true }), L('lens_shard', 1, 2, 3), L('paper', 1, 5)]),
  ],
  shrine: [
    T(2, [2, 3], [L('candle', 2, 6), L('white_candle', 1, 4, 2), L('blessed_salt', 1, 3, 1), L('angelica', 1, 3), L('paper', 1, 3), L('book', 1, 1, 2)]),
    T(1, [1, 3], [L('copper_coin', 1, 8), L('old_coin', 1, 5, 2), L('gold_coin', 1, 3, 3), L('red_wine', 1, 1, 3), L('honey_bottle', 1, 1, 2), L('apple', 1, 3), L('bread', 1, 2), L('candle', 1, 3)]),
  ],
  wash: [
    T(2, [2, 3], [L('bucket', 1, 1, 1), L('bowl', 1, 2), L('white_wool', 1, 4), L('string', 1, 2), L('dried_herbs', 1, 3), L('shears', 1, 1, 2, 4, worn), L('glass_flask', 1, 3, 2)]),
    T(1, [1, 2], [L('water_bucket', 1, 1, 1), L('flint_knife', 1, 1, 0, 1, worn), L('iron_knife', 1, 1, 2, 4, worn), L('candle', 1, 2), L('leather', 1, 2), L('honey_bottle', 1, 1, 3)]),
  ],
};
// arms and tools of a place of this wealth (the site's metal can lift them: far from spawn finer work survives)
export function qualityName(kind, lvl, metal, r) {
  let m = lvl <= 0 ? 'wooden' : lvl === 1 ? 'stone' : lvl === 4 && r() < 0.3 ? 'golden' : 'iron';
  if (metal === 'golden' && lvl >= 3) m = 'golden';
  if (kind === 'sword' && lvl <= 1) m = lvl ? 'stone' : 'wooden';
  return `${m}_${kind}`;
}
const TRADE_STOCK = { farmer: ['wheat', 'wheat_seeds', 'bone_meal', 'straw'], baker: ['wheat', 'bread', 'egg', 'sugar'], butcher: ['raw_beef', 'bacon', 'salt', 'jerky'], fisherman: ['string', 'dried_fish', 'salt', 'fishing_rod'],
  librarian: ['paper', 'book', 'ink_sac', 'leather'], cartographer: ['paper', 'drawn_chart', 'compass', 'ink_sac'], fletcher: ['stick', 'feather', 'flint', 'arrow'], shepherd: ['white_wool', 'string', 'shears', 'white_dye'],
  leatherworker: ['leather', 'string', 'rabbit_hide', 'saddle'], mason: ['cobblestone', 'brick', 'stone_bricks', 'flint'], cleric: ['candle', 'glass_flask', 'ember_wart', 'dried_herbs'], carpenter: ['oak_log', 'oak_planks', 'stick', 'iron_nugget'],
  brewer: ['barley', 'glass_flask', 'crock', 'honey_bottle'], vintner: ['grapes', 'grapevine_cutting', 'glass_flask', 'crock', 'red_wine'], none: ['stick', 'string', 'oak_planks', 'coal'] };

// one container's lines: it draws a theme that fits the wealth, then a few of its things. cx: { metal, wood, colour, trade,
// items (the household's craft) }. Returns [[name, n, op]]; r: () -> [0, 1)
export function stockLines(role, lvl, r, cx = {}) {
  const themes = (STOCK[role] || STOCK.store).filter(t => lvl >= t.min && lvl <= t.max);
  let u = r() * themes.reduce((a, t) => a + t.w, 0), theme = themes[0];
  for (const t of themes) { u -= t.w; if (u <= 0) { theme = t; break; } }
  const pool = theme.lines.filter(l => lvl >= l[3] && lvl <= l[4]).map(l => [r(), l]).sort((a, b) => a[0] - b[0]).map(e => e[1]);
  const want = theme.pick[0] + Math.floor(r() * (theme.pick[1] - theme.pick[0] + 1)) + (lvl >= 4 ? 1 : 0) - (lvl === 0 ? 1 : 0);
  const out = [];
  for (const [raw, lo, hi, , , op = {}] of pool) {
    if (out.length >= Math.max(1, want)) break;
    if (op.rare && r() > 0.35) continue;
    let name = raw;
    if (raw === '$dye') name = (cx.colour || 'red') + '_dye';
    else if (raw === '$wood') name = cx.wood || 'oak_log';
    else if (raw.startsWith('$tool:') || raw.startsWith('$arm:')) name = qualityName(raw.split(':')[1], lvl, cx.metal, r);
    else if (raw === '$trade') {
      const list = [...(cx.items || []), ...(TRADE_STOCK[cx.trade] || TRADE_STOCK.none)].filter(n => B[n] !== undefined);
      name = list[Math.floor(r() * list.length)];
    }
    if (!name || B[name] === undefined || out.some(l => l[0] === name)) continue;
    const d = ITEMS[B[name]];
    const n = d?.durability ? 1 : Math.max(1, Math.round((lo + Math.floor(r() * (hi - lo + 1))) * AMOUNT[lvl]));
    out.push([name, n, op]);
  }
  return out;
}
// what no poor house has lying in a chest, whatever luck says
const RICH = /^(gold_|golden_|embersteel|skycrystal|azurite|verdant_gem|enchanted|painting|saddle|name_tag|heart_|undying|disc_)/;
export const affordable = (name, lvl) => lvl >= 3 || !RICH.test(name) || (lvl === 2 && /^gold_(nugget|coin)$/.test(name));
