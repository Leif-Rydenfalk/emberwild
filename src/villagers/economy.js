// Town economies. The structures builder generates towns and cities (streets, districts, markets, many buildings;
// fallen, rebuilding or thriving). A living town runs on its buildings: each building is a workplace with a job
// (the smith in the smithy, the baker at the oven, farmers in the fields, merchants at the market stalls), goods
// flow raw -> processed -> sold, the people eat, the market sells the surplus and buys what is short, prices follow
// supply and demand, caravans carry goods between towns on the roads, and a town grows or shrinks with its
// prosperity. A rebuilding town raises its fallen buildings one by one. Pure module, run by the hour (coarse when
// far, the same numbers when near), so a city of hundreds costs a few hundred operations an hour.
//
// Classic trade numbers stay the baseline: what a town is short of shows in its offers only through the classic
// `demand` field (trades.js price: base + floor(base * demand * mult)), raised within the range heavy classic use
// reaches (ECON_DEMAND_MAX) and never lowered below what classic restock left.

import { festivalDay } from './townlife.js';   // festival days are feast days
import { hasVillEcon, villEconViews, villEconHour, villEconPrices } from '../core/core.js';

// goods and what one unit is worth as food (food points) and at market (coin)
export const GOODS = {
  wheat: { food: 1, coin: 1 }, flour: { coin: 2 }, bread: { food: 5, coin: 4 }, fish: { food: 3, coin: 3 }, meat: { food: 4, coin: 3 },
  log: { coin: 1 }, planks: { coin: 0.5 }, stone: { coin: 0.3 }, ore: { coin: 2 }, coal: { coin: 1 }, ingot: { coin: 6 },
  meal: { food: 8, coin: 6 },   // cooked dishes from the tavern and inn kitchens (src/kitchen: soups, stews, pies)
  tools: { coin: 20 }, torch: { coin: 0.5 }, lichen: { food: 1, coin: 0.6 }, mushroom: { food: 2, coin: 1 }, glow: { coin: 3 }, wool: { coin: 2 }, cloth: { coin: 5 }, hide: { coin: 2 }, leather: { coin: 4 }, books: { coin: 12 },
};
// the item a good is in the classic trade tables
export const ITEM = { meal: 'sausage', torch: 'torch', lichen: 'lichen_tuft', glow: 'glow_lichen', mushroom: 'brown_mushroom', wheat: 'wheat', bread: 'bread', fish: 'raw_fish', meat: 'raw_meat', log: 'oak_log', planks: 'oak_planks', stone: 'cobblestone', ore: 'iron_ore', coal: 'coal', ingot: 'iron_ingot', tools: 'iron_pickaxe', wool: 'white_wool', cloth: 'white_wool', hide: 'leather', leather: 'leather', books: 'book' };
// jobs: which buildings hold them (by role tag), the classic trade the worker wears, slots per building, recipe per
// worker-hour (inputs consumed, outputs made); `sell` = a market job, `serve` = a service that only adds prosperity
export const JOBS = {
  farmer: { at: /field|farm|granary|orchard|croft|garden/, prof: 'farmer', slots: 2, out: { wheat: 1.2 } },
  herder: { at: /barn|stable|pasture|fold/, prof: 'shepherd', slots: 1, out: { wool: 0.3, hide: 0.2, meat: 0.4 } },
  fisher: { at: /dock|pier|wharf|fish/, prof: 'fisherman', slots: 2, out: { fish: 0.8 } },
  woodcutter: { at: /lumber|woodyard|forester/, prof: 'fletcher', slots: 2, out: { log: 1 } },
  carpenter: { at: /sawmill|carpent|workshop|joiner/, prof: 'fletcher', slots: 1, in: { log: 1 }, out: { planks: 4 } },
  miner: { at: /mine|quarry/, prof: 'mason', slots: 2, out: { ore: 0.4, coal: 0.5, stone: 2 } },
  // grain to the mill (the windmill or watermill grinds it), flour to the bakery, bread to the market (Leif: food,
  // windmills and markets are central); a bakery with no mill in town grinds its own, slowly
  miller: { at: /\bmill\b|windmill|watermill/, prof: 'farmer', slots: 1, in: { wheat: 3 }, out: { flour: 2 } },
  baker: { at: /bake|oven|kitchen|tavern|\binn\b|butch|brew/, prof: 'butcher', slots: 1, in: { flour: 2 }, out: { bread: 1 }, alt: { in: { wheat: 4 }, out: { bread: 1 } } },
  cook: { at: /tavern|\binn\b|kitchen|hall|feast/, prof: 'butcher', slots: 1, in: { meat: 0.5, wheat: 1 }, out: { meal: 1.5 }, alt: { in: { fish: 0.5, wheat: 1 }, out: { meal: 1.2 } } },   // the tavern cook
  smelter: { at: /smith|forge|foundry/, prof: 'armorer', slots: 1, in: { ore: 1, coal: 1 }, out: { ingot: 1 } },
  smith: { at: /smith|forge/, prof: 'toolsmith', slots: 1, in: { ingot: 2, planks: 1 }, out: { tools: 0.5 } },
  weaver: { at: /weav|loom|tailor|cloth/, prof: 'shepherd', slots: 1, in: { wool: 2 }, out: { cloth: 1 } },
  tanner: { at: /tann|leather/, prof: 'leatherworker', slots: 1, in: { hide: 1 }, out: { leather: 1 } },
  chandler: { at: /chandler|candle|carpent|workshop/, prof: 'cleric', slots: 1, in: { coal: 1, planks: 1 }, out: { torch: 4 } },
  scribe: { at: /library|scriptor|archive/, prof: 'librarian', slots: 1, in: { leather: 0.2 }, out: { books: 0.1 } },
  merchant: { at: /market|stall|shop|store|trader|exchange/, prof: 'cartographer', slots: 1, sell: 12 },
  cleric: { at: /chapel|church|temple|shrine/, prof: 'cleric', slots: 1, serve: 0.05 },
  guard: { at: /barrack|gate|tower|keep|watch/, prof: 'weaponsmith', slots: 2, serve: 0.03 },
};
// the order people are put to work: food first, then what feeds the trades
export const JOB_ORDER = ['farmer', 'fisher', 'miller', 'baker', 'cook', 'herder', 'woodcutter', 'miner', 'carpenter', 'smelter', 'smith', 'chandler', 'merchant', 'guard', 'weaver', 'tanner', 'cleric', 'scribe'];
// stalls sell what their trade sells (merchants rotate over these classic trades)
export const STALL_PROFS = ['farmer', 'butcher', 'fisherman', 'shepherd', 'leatherworker', 'cartographer', 'mason'];
export const EAT = 0.12;                                   // food points per person per hour (about three a day)
export const WEAR = { tools: 0.002, cloth: 0.003, planks: 0.01, glow: 0.0005, fish: 0.002 };   // per person per hour: tools wear, clothes, repairs; a little glow lichen and fish from below
// towns below (src/plan3d: holds, fungus villages, lake docks, forges) live on lichen and cave fish, grow glow lichen
// for light and trade it up the stair shafts for what the dark lacks: torches, iron, wool (src/plan3d/living.js
// belowOffers); their own recipes stand in for the surface ones
export const UNDER = {
  recipes: { farmer: { out: { lichen: 1.2, mushroom: 0.4, glow: 0.2 } }, baker: { in: { lichen: 3 }, out: { bread: 1 }, alt: null }, miner: { out: { ore: 0.6, coal: 0.6, stone: 2 } } },
  wear: { torch: 0.01, wool: 0.004, ingot: 0.003, glow: 0 },
  eat: ['bread', 'fish', 'mushroom', 'lichen'],
};
export const EAT_ORDER = ['meal', 'bread', 'fish', 'meat', 'wheat'];
export const HOUSE_ROOM = 4;                               // people per house
export const ECON_DEMAND_MAX = 6;
const GOOD_KEYS = Object.keys(GOODS);
const JOB_IDX = Object.fromEntries(JOB_ORDER.map((k, i) => [k, i]));
const JOB_SLOTS = JOB_ORDER.map(k => JOBS[k].slots);

function packEcon(E, v, day) {
  let ruinCount = 0, firstRuin = null;
  v.slots.fill(0);
  for (let i = 0; i < E.b.length; i++) {
    const x = E.b[i];
    if (x.ruined) { ruinCount++; if (!firstRuin) firstRuin = x; continue; }
    const sz = x.size || 1;
    if (x.jobs) {
      for (let k = 0; k < x.jobs.length; k++) {
        const ji = JOB_IDX[x.jobs[k]];
        if (ji !== undefined) v.slots[ji] += JOB_SLOTS[ji] * sz;
      }
    } else if (x.job) {
      const ji = JOB_IDX[x.job];
      if (ji !== undefined) v.slots[ji] += JOB_SLOTS[ji] * sz;
    }
  }
  const m = v.meta;
  m[0] = E.pop || 0;
  m[1] = E.under ? 1 : 0;
  m[2] = day ? 1 : 0;
  m[3] = ruinCount;
  m[4] = firstRuin ? (firstRuin.progress || 0) : 0;
  m[5] = E.coin || 0;
  m[6] = E.sold || 0;
  m[7] = E.bought || 0;
  m[8] = E.hours || 0;
  const st = E.stock, md = E.made;
  for (let g = 0; g < GOOD_KEYS.length; g++) {
    const k = GOOD_KEYS[g];
    v.stock[g] = st[k] || 0;
    v.made[g] = md[k] || 0;
  }
  return { ruinCount, firstRuin };
}

// the jobs a building holds (a smithy smelts and forges; a barn keeps herds; a sawmill saws, a mill bakes)
export function jobsOf(role) { if (/house|cottage|hut|home|dwelling|tenement/.test(role || '')) return []; return JOB_ORDER.filter(k => JOBS[k].at.test(role || '')).filter((k, _, a) => !(k === 'farmer' && a.length > 1)); }
// a big field or yard holds more hands: one more slot per 30 blocks of ground (fields), at most 8
export function sizeOf(x) { const b = x.box; if (!b || !/field|farm|orchard|garden|pasture/.test(x.role || '')) return 1; return Math.max(1, Math.min(8, Math.round((b.x1 - b.x0 + 1) * (b.z1 - b.z0 + 1) / 30))); }
export function jobOf(role) { return jobsOf(role)[0] || null; }
export const isHouse = role => /house|cottage|\bhut\b|home|dwelling|tenement|manor|townhouse|longhouse/.test(role || '');

// a town's economy from its buildings: [{ role, ruined? }], state 'fallen' | 'rebuilding' | 'thriving'
export function newEconomy(buildings, state = 'thriving', seed = 1, under = false) {
  const b = buildings.map((x, i) => ({ i, piece: x.piece, type: x.type, doorDir: x.doorDir, role: x.role, job: jobOf(x.role), jobs: jobsOf(x.role), size: sizeOf(x), house: isHouse(x.role), ruined: state === 'fallen' ? true : state === 'rebuilding' ? !!(x.ruined ?? ((Math.imul(seed + i, 2654435761) >>> 0) % 3 !== 0)) : !!x.ruined, door: x.door || null, box: x.box || null, progress: 0 }));
  const rooms = room(b);
  const pop = state === 'fallen' ? 0 : state === 'rebuilding' ? Math.max(2, Math.round(rooms * 0.3)) : Math.max(3, Math.round(rooms * 0.8));
  const stock = {}; for (const g in GOODS) stock[g] = 0;
  stock.wheat = pop * 4; stock.bread = pop; stock.planks = 20; stock.stone = 20;
  if (under) { stock.wheat = 0; stock.lichen = pop * 4; stock.torch = pop * 2; stock.glow = pop; }
  return { seed: seed | 0, under: !!under, state, b, pop, stock, coin: pop * 10, hours: 0, made: {}, sold: 0, bought: 0, hunger: 0, employed: 0, prosperity: state === 'thriving' ? 0.55 : 0.25, price: {}, caravans: 0, grew: 0, shrank: 0 };
}
export const room = b => b.filter(x => x.house && !x.ruined).length * HOUSE_ROOM + b.filter(x => !x.house && !x.ruined).length;
// workers per job this hour: every standing building's slots, filled in JOB_ORDER from the people (a few rest)
export function staff(E) {
  const out = {}; let free = Math.floor(E.pop * 0.85);
  // a rebuilding town puts its builders to work first (a third of its people), the trades share the rest
  const ruins = E.b.some(x => x.ruined);
  out.builder = ruins ? Math.min(free, Math.max(1, Math.ceil(E.pop * 0.3))) : 0; free -= out.builder;
  const slots = {}; for (const x of E.b) if (!x.ruined) for (const j of x.jobs || (x.job ? [x.job] : [])) slots[j] = (slots[j] || 0) + JOBS[j].slots * (x.size || 1);
  for (const k of JOB_ORDER) { const n = Math.min(free, slots[k] || 0); if (n > 0) { out[k] = n; free -= n; } }
  E.employed = E.pop ? (E.pop - free + out.builder) / E.pop : 0;
  return out;
}
// what one day needs of a good (people and the trades' inputs at full staff), for prices
export function dailyNeed(E, w) {
  if (w === undefined && hasVillEcon()) {
    const v = villEconViews();
    if (v) {
      packEcon(E, v, true);
      villEconPrices();
      E.employed = v.meta[12];
      const need = {};
      for (let g = 0; g < GOOD_KEYS.length; g++) need[GOOD_KEYS[g]] = v.need[g];
      return need;
    }
  }
  if (w === undefined) w = staff(E);
  const need = {}; for (const g in GOODS) need[g] = 0;
  for (const k in w) { const J = E.under && UNDER.recipes[k] ? { ...JOBS[k], ...UNDER.recipes[k] } : JOBS[k]; if (!J?.in) continue; for (const [g, n] of Object.entries(J.in)) need[g] += n * w[k] * 12; }
  for (const [g, n] of Object.entries(E.under ? { ...WEAR, ...UNDER.wear } : WEAR)) need[g] += n * E.pop * 24;
  const food = EAT * E.pop * 24; need.bread += food / GOODS.bread.food * 0.7; if (E.under) need.lichen += food * 0.3; else need.wheat += food * 0.3;
  return need;
}
// one hour. day: daylight hour (the trades work by day; people eat all day)
export function economyHour(E, day = true) {
  if (!E || E.state === 'fallen') return E;
  if (hasVillEcon()) {
    const v = villEconViews();
    if (v) {
      const { ruinCount, firstRuin } = packEcon(E, v, day);
      const ruinDone = villEconHour();
      const m = v.meta;
      E.hours = m[8];
      E.milling = m[9];
      E.hunger = m[10];
      E.famine = m[11] > 0.5;
      E.employed = m[12];
      E.coin = m[5];
      E.sold = m[6];
      E.bought = m[7];
      const st = E.stock, md = E.made, pr = {};
      for (let g = 0; g < GOOD_KEYS.length; g++) {
        const k = GOOD_KEYS[g];
        st[k] = v.stock[g];
        const mv = v.made[g];
        if (mv !== 0 || k in md) md[k] = mv;
        pr[k] = v.price[g];
      }
      E.price = pr;
      if (firstRuin) {
        firstRuin.progress = m[4];
        if (ruinDone) {
          firstRuin.ruined = false;
          firstRuin.progress = 1;
          if (ruinCount === 1 && E.state === 'rebuilding') E.state = 'thriving';
        }
      }
      return E;
    }
  }
  E.hours++; E.milling = 0;
  const w = staff(E), st = E.stock, made = E.made;
  if (day) for (const k in w) {
    const J0 = JOBS[k]; if (!J0 || J0.sell || J0.serve) continue;
    const J = E.under && UNDER.recipes[k] ? { ...J0, ...UNDER.recipes[k] } : J0;
    const run = (R, workers) => {
      let batches = workers;
      if (R.in) for (const [g, n] of Object.entries(R.in)) batches = Math.min(batches, (st[g] || 0) / n);
      if (batches <= 0) return 0;
      if (R.in) for (const [g, n] of Object.entries(R.in)) st[g] -= n * batches;
      for (const [g, n] of Object.entries(R.out)) { st[g] = (st[g] || 0) + n * batches; made[g] = (made[g] || 0) + n * batches; }
      return batches;
    };
    const done = run(J, w[k]);
    if (J.alt && done < w[k]) run(J.alt, (w[k] - done) * 0.6);   // short of the processed input: the slow way
    if (k === 'miller') E.milling = done;
  }
  // the people eat: a cooked meal first, then bread, fish, meat, then grain
  let want = EAT * E.pop;
  for (const g of E.under ? UNDER.eat : EAT_ORDER) { if (want <= 0) break; const f = GOODS[g].food, take = Math.min(st[g] || 0, want / f); st[g] -= take; want -= take * f; }
  E.hunger = E.pop ? Math.min(1, want / (EAT * E.pop)) : 0;
  E.famine = E.hunger > 0.35;                             // empty stalls, hungry folk (towns.js / index.js show it)
  for (const [g, n] of Object.entries(E.under ? { ...WEAR, ...UNDER.wear } : WEAR)) st[g] = Math.max(0, (st[g] || 0) - n * E.pop);
  // rebuilding: builders raise the fallen buildings, one at a time, with planks and stone
  if (day && w.builder) {
    const r = E.b.find(x => x.ruined);
    if (r && st.planks >= 1 && st.stone >= 1) { r.progress += 0.02 * w.builder; st.planks -= 0.5 * w.builder; st.stone -= 0.5 * w.builder; if (r.progress >= 1) { r.ruined = false; r.progress = 1; } }
    if (!E.b.some(x => x.ruined) && E.state === 'rebuilding') E.state = 'thriving';
  }
  // the market: merchants sell what is above two days' need, and buy what is short while there is coin
  if (day && w.merchant) {
    const need = dailyNeed(E, w); let cap = JOBS.merchant.sell * w.merchant;
    for (const g in GOODS) {
      const extra = (st[g] || 0) - 2 * need[g];
      if (extra > 0 && cap > 0) { const n = Math.min(extra, cap); st[g] -= n; cap -= n; E.coin += n * GOODS[g].coin; E.sold += n; }
    }
    for (const g of E.under ? ['torch', 'wool', 'ingot', 'planks', 'tools'] : ['bread', 'wheat', 'planks', 'stone', 'tools', 'coal', 'ore']) {
      const short = need[g] - (st[g] || 0);
      if (short > 0 && E.coin > 0) { const n = Math.min(short, E.coin / (GOODS[g].coin * 1.5), 8); st[g] += n; E.coin -= n * GOODS[g].coin * 1.5; E.bought += n; }
    }
  }
  E.price = prices(E, w);
  return E;
}
// price multipliers (1 = the classic base) from need against stock: 0.5 (glut) .. 2 (scarce)
export function prices(E, w) {
  if (w === undefined && hasVillEcon()) {
    const v = villEconViews();
    if (v) {
      packEcon(E, v, true);
      villEconPrices();
      E.employed = v.meta[12];
      const out = {};
      for (let g = 0; g < GOOD_KEYS.length; g++) out[GOOD_KEYS[g]] = v.price[g];
      return out;
    }
  }
  if (w === undefined) w = staff(E);
  const need = dailyNeed(E, w), out = {};
  for (const g in GOODS) { const n = need[g] + 0.5, s = (E.stock[g] || 0) + 0.5; out[g] = Math.max(0.5, Math.min(2, Math.sqrt(n / s))); }
  return out;
}
// prosperity (0..1) and the day's growth or shrinking: fed, employed, trading, housed, served
export function economyDay(E) {
  if (!E || E.state === 'fallen') return E;
  const serve = E.b.filter(x => !x.ruined && x.job && JOBS[x.job].serve).reduce((a, x) => a + JOBS[x.job].serve, 0);
  const tools = Math.min(1, (E.stock.tools || 0) / Math.max(1, E.pop * 0.05));
  const p = 0.4 * (1 - E.hunger) + 0.2 * Math.min(1, E.employed) + 0.15 * Math.min(1, E.coin / (40 + E.pop * 5)) + 0.1 * tools + 0.1 * Math.min(1, room(E.b) / Math.max(1, E.pop)) + Math.min(0.15, serve);
  E.prosperity = E.prosperity * 0.6 + Math.max(0, Math.min(1, p)) * 0.4;
  festivalFeast(E);
  const r = room(E.b);
  if (E.prosperity > 0.6 && E.pop < r && E.hunger < 0.1) { E.pop++; E.grew++; }
  else if ((E.prosperity < 0.3 || E.hunger > 0.5) && E.pop > 0) { E.pop--; E.shrank++; }
  else if (E.pop > r) { E.pop--; E.shrank++; }
  if (E.pop === 0 && E.state !== 'fallen') E.state = 'fallen';
  return E;
}
// a festival day (src/villagers/townlife.js festivalDay) is a feast: the town lays out meals for everyone, and a
// feast well laid lifts the town (joy); without meals the festival is thin. Returns the meals eaten or 0.
export const FEAST = { perHead: 0.5, joy: 0.04 };
export function festivalFeast(E, day = Math.floor((E.hours || 0) / 24)) {
  if (!E || !festivalDay(E.seed | 0, day, E.prosperity)) return 0;
  const want = E.pop * FEAST.perHead, have = E.stock.meal || 0, n = Math.min(want, have);
  E.stock.meal = have - n; E.feasts = (E.feasts || 0) + 1;
  if (want > 0) E.prosperity = Math.min(1, E.prosperity + FEAST.joy * (n / want));
  return n;
}
// what the town's shortages do to a classic offer's demand: only ever raised, at most ECON_DEMAND_MAX.
// The player buying a scarce good (take) or selling a glutted one (give) meets the classic "heavy use" price.
export function econDemand(E, o, goodOfItem) {
  const tg = goodOfItem(o.take?.id), gg = goodOfItem(o.give?.id);
  let d = 0;
  if (tg && E.price[tg] > 1.2) d = Math.max(d, Math.round((E.price[tg] - 1) * ECON_DEMAND_MAX));
  if (gg && E.price[gg] < 0.8) d = Math.max(d, Math.round((1 - E.price[gg]) * ECON_DEMAND_MAX));
  return Math.min(ECON_DEMAND_MAX, d);
}
// ---------- caravans between towns ----------
// the good with the widest price gap from a to b that a can spare; null when nothing is worth the road
export function caravanLoad(A, B, cap = 24) {
  let best = null;
  for (const g in GOODS) {
    const gap = (B.price[g] ?? 1) - (A.price[g] ?? 1), spare = (A.stock[g] || 0) - 2 * (dailyNeed(A)[g] || 0);
    if (gap > 0.35 && spare > 2 && (!best || gap > best.gap)) best = { good: g, n: Math.min(cap, Math.floor(spare)), gap };
  }
  return best;
}
export const CARAVAN = { every: 12, speed: 1, cap: 24 };   // hours between departures per town, blocks per second
export const travelHours = dist => Math.max(1, Math.round(dist / CARAVAN.speed * 20 / 1000));
export function deliver(A, B, load) {
  if (!load) return;
  const n = Math.min(load.n, A.stock[load.good] || 0); if (n <= 0) return 0;
  A.stock[load.good] -= n; B.stock[load.good] = (B.stock[load.good] || 0) + n;
  const v = n * GOODS[load.good].coin; A.coin += v * 1.1; B.coin = Math.max(0, B.coin - v); A.caravans++;
  return n;
}

// ---------- what the market stalls show ----------
// a stall shows what the town has of the goods it sells (its role names them: 'market stall food', ... or by turn),
// as blocks on its counter: none when the town has none of it (a famine empties the food stalls)
export const STALL_SHOW = {
  food: [['meal', 'cheese_wheel_0'], ['bread', 'straw_bale'], ['wheat', 'straw_bale'], ['flour', 'straw_bale'], ['fish', 'barrel'], ['meat', 'barrel']],
  produce: [['wheat', 'straw_bale'], ['bread', 'pumpkin'], ['fish', 'melon']],
  cloth: [['cloth', 'white_wool'], ['wool', 'white_wool'], ['leather', 'barrel']],
  tools: [['tools', 'anvil'], ['ingot', 'iron_bars']],
  wood: [['planks', 'oak_log'], ['log', 'oak_log']],
  stone: [['stone', 'cobblestone']],
  books: [['books', 'bookshelf']],
};
const STALL_KINDS = Object.keys(STALL_SHOW);
export function stallKind(role, i) {
  for (const k of STALL_KINDS) if (new RegExp(k).test(role || '')) return k;
  if (/fish|meat|bread|grain|bake/.test(role || '')) return 'food';
  return STALL_KINDS[i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2 + (i % (STALL_KINDS.length - 2))];
}
// the blocks one stall puts on its counter (up to 3): the good it has most of, then the next; [] when bare
export function stallGoods(E, kind) {
  const out = [];
  for (const [g, block] of STALL_SHOW[kind] || []) { const n = E.stock[g] || 0; if (n >= 4) out.push(block); if (n >= 40 && out.length < 3) out.push(block); if (out.length >= 3) break; }
  return out.slice(0, 3);
}
