// Food in the world: where the pantry comes from and where the dishes go, through the systems that already exist
// (no second economy: the town economy is src/villagers/economy.js, the trades src/trades.js).
//   seeds     tall grass and ferns now and then give a small field seed of the land around (biome pools in pantry.js
//             CROPS[].wild; never orchard fruit, vines, bushes or trees); in evil places the dark ones (deathcap, mandrake), in holy places angelica
//   loot      chests first opened in an evil place sometimes hold the dark pantry (grave salt, deep truffles,
//             mandrake); in a holy place blessed salt and angelica (HOOKS.loot)
//   trades    tavern cooks (the butcher trade) sell sausages, cheese, mead and their handwritten notes; farmers sell
//             the new seeds and buy the harvest; clerics sell blessed bread and angelica
//   notes     the cook's notes teach dishes (p.known): the secret ones first (src/recipebook.js shows them then)
//   brewing   new brewing-stand ingredients: angelica mends, nightshade poisons, mandrake gives night sight,
//             saffron luck
//   recipes   breads, sausages, butter, the rack and the crock, blessed salt and bread, seeds; the oven and the
//             campfire cook the new raw foods
// SERVICES.food (powers.js) is the hook the kingdom builder reads.
import { variantStack } from '../itemprops.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { HOOKS } from '../registry.js';
import { CROPS } from './pantry.js';
import { SITE_RULES, ORCHARD_RULE } from '../siterules.js';
import { MENU_RECIPES, MENU_FEASTS, MENU_SMELT } from './menu.js';
import { evilAt, POLARITY } from '../magic/polarity.js';

const creative = g => g?.player?.mode === 'creative';
export const WORLDFOOD = { SEED_CHANCE: 0.05, LOOT_EVIL: 0.35, LOOT_HOLY: 0.35, NOTES_TEACH: 3 };

// ---------------------------------------------------------------- wild seeds from tall grass
export function wildSeedFor(biome, place = null, rng = Math.random) {
  let pool;
  // grass hides small field seeds only: fruit, vines, bushes and trees grow on their own plants (flora/wildfruit.js)
  // worlds with ORCHARD_RULE grow mushrooms wild (flora/wildfruit.js), so there grass gives none
  const small = CROPS.filter(c => c.soil !== 'orchard' && c.soil !== 'colony' && !(SITE_RULES.v >= ORCHARD_RULE && c.soil === 'shroom' && c.wild instanceof RegExp));
  if (place && place.evil >= POLARITY.EVIL_MIN) pool = small.filter(c => c.wild === 'evil');
  else if (place && place.holy >= POLARITY.HOLY_MIN) pool = small.filter(c => c.wild === 'holy');
  else pool = small.filter(c => c.wild instanceof RegExp && c.wild.test(biome || 'plains'));
  if (!pool.length) pool = small.filter(c => c.wild instanceof RegExp && c.soil === 'farmland');
  return pool.length ? pool[(rng() * pool.length) | 0].plant : null;
}
function grassSeeds() {
  for (const n of ['tall_grass', 'wood_fern', 'tall_grass_top', 'large_fern']) {
    const d = BLOCKS[B[n]]; if (!d || d._kitchenSeeds) continue;
    const orig = d.onBreak; d._kitchenSeeds = true;
    d.onBreak = function (o) {
      const r = orig?.call(this, o);
      const { game, x, y, z } = o || {};
      if (game && !creative(game) && Math.random() < WORLDFOOD.SEED_CHANCE) {
        let biome = 'plains', place = null;
        try { biome = game.gen?.column?.(x, z)?.biome || 'plains'; } catch { /* no generator */ }
        try { place = evilAt(game, x, y, z); } catch { /* no field */ }
        const seed = wildSeedFor(String(biome), place);
        if (seed && B[seed] !== undefined) game.entities?.dropItem?.(B[seed], 1, x + 0.5, y + 0.5, z + 0.5);
      }
      return r;
    };
  }
}

// ---------------------------------------------------------------- loot
export function lootFor(place, rng = Math.random) {
  if (place.evil >= POLARITY.EVIL_MIN && rng() < WORLDFOOD.LOOT_EVIL) return [['grave_salt', 1 + (rng() * 3 | 0)], ['deep_truffle', rng() < 0.5 ? 1 : 0], ['mandrake_root', rng() < 0.4 ? 1 : 0], ['deathcap', rng() < 0.4 ? 1 + (rng() * 2 | 0) : 0]].filter(e => e[1] > 0);
  if (place.holy >= POLARITY.HOLY_MIN && rng() < WORLDFOOD.LOOT_HOLY) return [['blessed_salt', 1 + (rng() * 2 | 0)], ['angelica', 1 + (rng() * 2 | 0)], ['blessed_bread', rng() < 0.4 ? 1 : 0]].filter(e => e[1] > 0);
  return [];
}
function lootHook(game, be, x, y, z) {
  if (!Array.isArray(be?.items)) return;
  let place; try { place = evilAt(game, x, y, z); } catch { return; }
  for (const [n, k] of lootFor(place)) {
    const st = variantStack(n, k); if (!st) continue;   // grave salt -> salt, cursed (src/itemprops.js)
    const i = be.items.findIndex(s => !s); if (i < 0) return;
    be.items[i] = st;
  }
}

// ---------------------------------------------------------------- the cook's notes
// teach up to n dishes the player does not know yet, the secret ones first; returns their item ids
export function teachNotes(p, n = WORLDFOOD.NOTES_TEACH, rng = Math.random) {
  if (!p) return [];
  p.known ||= new Set();
  const all = [...MENU_RECIPES.map(r => ({ id: B[r.key], secret: !!r.secret })), ...MENU_FEASTS.map(f => ({ id: B[f.name + '_0'], secret: !!f.secret }))].filter(e => e.id !== undefined && !p.known.has(e.id));
  const sorted = [...all.filter(e => e.secret), ...all.filter(e => !e.secret).sort(() => rng() - 0.5)];
  const got = sorted.slice(0, n).map(e => e.id);
  for (const id of got) p.known.add(id);
  return got;
}
function wireNotes() {
  const d = ITEMS[B.cooks_notes]; if (!d) return;
  d.onUse = ({ game }) => {
    const p = game.player, got = teachNotes(p);
    if (!got.length) { game.ui?.toast?.('▤ ✓'); return; }
    if (!creative(game)) p.consumeHeld?.();
    game.ui?.toast?.('▤ ' + got.map(id => ITEMS[id]?.display || '').join(', '));
    game.audio?.play?.('page'); game.ui?.refresh?.();
  };
}

// ---------------------------------------------------------------- trades (the classic offer shape, lazy names)
const E = 'lumen_shard';
const buy = (item, n, max = 16) => ({ give: item, gn: n, take: E, tn: 1, max, mult: 0.05, buy: true });
const sell = (cost, item, n = 1, max = 12) => ({ give: E, gn: cost, take: item, tn: n, max, mult: 0.05 });
export const FOOD_TRADES = {
  butcher: [[sell(1, 'sausage', 4, 16), buy('garlic', 16)], [sell(2, 'aged_cheese', 2), sell(1, 'mead', 1)], [sell(3, 'cooks_notes', 1, 6), buy('saffron', 6, 12)], [sell(2, 'smoked_fish', 3), sell(4, 'cooks_notes', 1, 6)], [sell(6, 'cooks_notes', 1, 4)]],
  farmer: [[sell(1, 'barley_seeds', 6, 16), sell(1, 'oat_seeds', 6, 16), buy('corn', 18)], [sell(1, 'leek_seeds', 4), sell(1, 'pepper_seeds', 4), sell(2, 'grapevine_cutting', 2), sell(2, 'apple_sapling', 1), sell(2, 'strawberry_runner', 3), sell(2, 'raspberry_cane_cutting', 2), buy('turnip', 18)], [sell(2, 'saffron_corm', 2), sell(2, 'pear_sapling', 1), sell(2, 'plum_sapling', 1), sell(2, 'sweet_cherry_sapling', 1), sell(2, 'quince_sapling', 1), sell(2, 'fig_cutting', 1), sell(2, 'elder_cutting', 2), sell(2, 'bilberry_sprig', 3), sell(2, 'blackcurrant_cutting', 2), sell(2, 'gooseberry_cutting', 2), buy('cucumber', 18)], [sell(1, 'rye_bread', 3)], []],
  cleric: [[sell(2, 'blessed_bread', 2)], [sell(3, 'angelica', 2)], [sell(4, 'blessed_salt', 3)], [], []],
};
async function addTrades() {
  try {
    const { TRADES } = await import('../trades.js');
    for (const [prof, tiers] of Object.entries(FOOD_TRADES)) {
      const T = TRADES[prof]; if (!T || T._kitchenFood) continue; T._kitchenFood = true;
      tiers.forEach((offers, i) => { if (T[i]) T[i].push(...offers); });
    }
  } catch (e) { /* no trades in this build */ }
}

// ---------------------------------------------------------------- brewing links
async function addBrewing() {
  try { const br = await import('../brewing.js'); Object.assign(br.EFFECT_ING, { angelica: 'mend', nightshade_berries: 'poison', mandrake_root: 'night_sight', saffron: 'luck', mint: 'swift' }); } catch { /* no brewing */ }
}

// ---------------------------------------------------------------- crafting and the oven (recipes.js api)
let menuRecipesDone = false;
export function addMenuRecipes(m) {
  if (!m?.shapeless || menuRecipesDone) return; menuRecipesDone = true;
  const src = 'kitchen', ok = (...ns) => ns.every(n => B[n] !== undefined);
  const SL = (ins, out, n = 1, o) => { if (ok(...ins, out)) m.shapeless(ins.map(x => B[x]), B[out], n, src, o); };
  const SH = (pat, key, out, n = 1) => { if (Object.values(key).every(v => B[v] !== undefined) && B[out] !== undefined) m.shaped(pat, Object.fromEntries(Object.entries(key).map(([k, v]) => [k, B[v]])), B[out], n, src); };
  SH(['SSS', 'TTT', 'S S'], { S: 'stick', T: 'straw' }, 'drying_rack');
  SH(['B B', 'B B', 'BBB'], { B: 'brick' }, 'crock');
  SL(['minced_beef', 'minced_beef', 'salt'], 'raw_sausage', 2);
  SL(['pale_husk', 'salt', 'barley'], 'raw_blood_pudding', 1, { want: { salt: { cursed: 1 } } });   // cursed salt (src/itemprops.js)
  SL(['milk_bucket'], 'butter', 2);
  SH(['RRR'], { R: 'rye' }, 'rye_bread'); SH(['BBB'], { B: 'barley' }, 'barley_bread');
  SL(['oats', 'oats', 'butter'], 'oatcakes', 2);
  // blessings are properties, not items (Leif 2026-11-30): salt and angelica bless salt; bread, angelica and blessed
  // salt bless bread; it stays salt and bread and stacks with the plain ones (src/itemprops.js)
  SL(['salt', 'angelica'], 'salt', 2, { props: { blessed: 1 } });
  SL(['bread', 'angelica', 'salt'], 'bread', 1, { props: { blessed: 1 }, want: { salt: { blessed: 1 } } });
  SL(['bread', 'honey_bottle', 'gold_nugget'], 'sacred_loaf', 1, { want: { bread: { blessed: 1 } } });
  SL(['corn'], 'corn_seeds', 2); SL(['red_pepper'], 'pepper_seeds', 2); SL(['cucumber'], 'cucumber_seeds', 2); SL(['turnip'], 'turnip_seeds', 2);
  SL(['leek'], 'leek_seeds', 1); SL(['barley'], 'barley_seeds', 1); SL(['oats'], 'oat_seeds', 1); SL(['rye'], 'rye_seeds', 1);
  // two fruit make one to plant (a vine only from its cutting)
  for (const c of CROPS) if (c.pick && c.soil === 'orchard' && c.name !== 'grapevine') SL([c.crop, c.crop], c.plant, 1);
  SL(['paper', 'paper', 'string', 'apple'], 'orchard_ledger', 1);
  if (m.SMELT) for (const [a, b] of Object.entries(MENU_SMELT)) if (ok(a, b) && m.SMELT[B[a]] === undefined) m.SMELT[B[a]] = B[b];
}

let installed = false;
export function installWorldFood() {
  if (installed) return; installed = true;
  grassSeeds(); wireNotes();
  HOOKS.loot.push(lootHook);
  addTrades(); addBrewing();
}
