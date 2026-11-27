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

// goods and what one unit is worth as food (food points) and at market (coin)
export const GOODS = {
  wheat: { food: 1, coin: 1 }, bread: { food: 5, coin: 4 }, fish: { food: 3, coin: 3 }, meat: { food: 4, coin: 3 },
  log: { coin: 1 }, planks: { coin: 0.5 }, stone: { coin: 0.3 }, ore: { coin: 2 }, coal: { coin: 1 }, ingot: { coin: 6 },
  tools: { coin: 20 }, wool: { coin: 2 }, cloth: { coin: 5 }, hide: { coin: 2 }, leather: { coin: 4 }, books: { coin: 12 },
};
// the item a good is in the classic trade tables
export const ITEM = { wheat: 'wheat', bread: 'bread', fish: 'raw_fish', meat: 'raw_meat', log: 'oak_log', planks: 'oak_planks', stone: 'cobblestone', ore: 'iron_ore', coal: 'coal', ingot: 'iron_ingot', tools: 'iron_pickaxe', wool: 'white_wool', cloth: 'white_wool', hide: 'leather', leather: 'leather', books: 'book' };
// jobs: which buildings hold them (by role tag), the classic trade the worker wears, slots per building, recipe per
// worker-hour (inputs consumed, outputs made); `sell` = a market job, `serve` = a service that only adds prosperity
export const JOBS = {
  farmer: { at: /field|farm|granary|orchard|croft/, prof: 'farmer', slots: 2, out: { wheat: 1.2 } },
  herder: { at: /barn|stable|pasture|fold/, prof: 'shepherd', slots: 1, out: { wool: 0.3, hide: 0.2, meat: 0.4 } },
  fisher: { at: /dock|pier|wharf|fish/, prof: 'fisherman', slots: 2, out: { fish: 0.8 } },
  woodcutter: { at: /lumber|woodyard|forester/, prof: 'fletcher', slots: 2, out: { log: 1 } },
  carpenter: { at: /sawmill|carpent|workshop|joiner/, prof: 'fletcher', slots: 1, in: { log: 1 }, out: { planks: 4 } },
  miner: { at: /mine|quarry/, prof: 'mason', slots: 2, out: { ore: 0.4, coal: 0.5, stone: 2 } },
  baker: { at: /bake|oven|mill|kitchen|tavern|inn/, prof: 'butcher', slots: 1, in: { wheat: 3 }, out: { bread: 1 } },
  smelter: { at: /smith|forge|foundry/, prof: 'armorer', slots: 1, in: { ore: 1, coal: 1 }, out: { ingot: 1 } },
  smith: { at: /smith|forge/, prof: 'toolsmith', slots: 1, in: { ingot: 2, planks: 1 }, out: { tools: 0.5 } },
  weaver: { at: /weav|loom|tailor|cloth/, prof: 'shepherd', slots: 1, in: { wool: 2 }, out: { cloth: 1 } },
  tanner: { at: /tann|leather/, prof: 'leatherworker', slots: 1, in: { hide: 1 }, out: { leather: 1 } },
  scribe: { at: /library|scriptor|archive/, prof: 'librarian', slots: 1, in: { leather: 0.2 }, out: { books: 0.1 } },
  merchant: { at: /market|stall|shop|store|trader|exchange/, prof: 'cartographer', slots: 1, sell: 12 },
  cleric: { at: /chapel|church|temple|shrine/, prof: 'cleric', slots: 1, serve: 0.05 },
  guard: { at: /barrack|gate|tower|keep|watch/, prof: 'weaponsmith', slots: 2, serve: 0.03 },
};
// the order people are put to work: food first, then what feeds the trades
export const JOB_ORDER = ['farmer', 'fisher', 'baker', 'herder', 'woodcutter', 'miner', 'carpenter', 'smelter', 'smith', 'merchant', 'guard', 'weaver', 'tanner', 'cleric', 'scribe'];
// stalls sell what their trade sells (merchants rotate over these classic trades)
export const STALL_PROFS = ['farmer', 'butcher', 'fisherman', 'shepherd', 'leatherworker', 'cartographer', 'mason'];
export const EAT = 0.12;                                   // food points per person per hour (about three a day)
export const WEAR = { tools: 0.002, cloth: 0.003, planks: 0.01 };   // per person per hour: tools wear, clothes, repairs
export const HOUSE_ROOM = 4;                               // people per house
export const ECON_DEMAND_MAX = 6;

// the jobs a building holds (a smithy smelts and forges; a barn keeps herds; a sawmill saws, a mill bakes)
export function jobsOf(role) { if (/house|cottage|hut|home|dwelling|tenement/.test(role || '')) return []; return JOB_ORDER.filter(k => JOBS[k].at.test(role || '')).filter((k, _, a) => !(k === 'farmer' && a.length > 1)); }
export function jobOf(role) { return jobsOf(role)[0] || null; }
export const isHouse = role => /house|cottage|hut|home|dwelling|tenement|manor|townhouse|longhouse/.test(role || '');

// a town's economy from its buildings: [{ role, ruined? }], state 'fallen' | 'rebuilding' | 'thriving'
export function newEconomy(buildings, state = 'thriving', seed = 1) {
  const b = buildings.map((x, i) => ({ i, piece: x.piece, role: x.role, job: jobOf(x.role), jobs: jobsOf(x.role), house: isHouse(x.role), ruined: state === 'fallen' ? true : state === 'rebuilding' ? !!(x.ruined ?? ((Math.imul(seed + i, 2654435761) >>> 0) % 3 !== 0)) : !!x.ruined, door: x.door || null, box: x.box || null, progress: 0 }));
  const rooms = room(b);
  const pop = state === 'fallen' ? 0 : state === 'rebuilding' ? Math.max(2, Math.round(rooms * 0.3)) : Math.max(3, Math.round(rooms * 0.8));
  const stock = {}; for (const g in GOODS) stock[g] = 0;
  stock.wheat = pop * 4; stock.bread = pop; stock.planks = 20; stock.stone = 20;
  return { state, b, pop, stock, coin: pop * 10, hours: 0, made: {}, sold: 0, bought: 0, hunger: 0, employed: 0, prosperity: state === 'thriving' ? 0.55 : 0.25, price: {}, caravans: 0, grew: 0, shrank: 0 };
}
export const room = b => b.filter(x => x.house && !x.ruined).length * HOUSE_ROOM + b.filter(x => !x.house && !x.ruined).length;
// workers per job this hour: every standing building's slots, filled in JOB_ORDER from the people (a few rest)
export function staff(E) {
  const out = {}; let free = Math.floor(E.pop * 0.85);
  // a rebuilding town puts its builders to work first (a third of its people), the trades share the rest
  const ruins = E.b.some(x => x.ruined);
  out.builder = ruins ? Math.min(free, Math.max(1, Math.ceil(E.pop * 0.3))) : 0; free -= out.builder;
  const slots = {}; for (const x of E.b) if (!x.ruined) for (const j of x.jobs || (x.job ? [x.job] : [])) slots[j] = (slots[j] || 0) + JOBS[j].slots;
  for (const k of JOB_ORDER) { const n = Math.min(free, slots[k] || 0); if (n > 0) { out[k] = n; free -= n; } }
  E.employed = E.pop ? (E.pop - free + out.builder) / E.pop : 0;
  return out;
}
// what one day needs of a good (people and the trades' inputs at full staff), for prices
export function dailyNeed(E, w = staff(E)) {
  const need = {}; for (const g in GOODS) need[g] = 0;
  for (const k in w) { const J = JOBS[k]; if (!J?.in) continue; for (const [g, n] of Object.entries(J.in)) need[g] += n * w[k] * 12; }
  for (const [g, n] of Object.entries(WEAR)) need[g] += n * E.pop * 24;
  const food = EAT * E.pop * 24; need.bread += food / GOODS.bread.food * 0.7; need.wheat += food * 0.3;
  return need;
}
// one hour. day: daylight hour (the trades work by day; people eat all day)
export function economyHour(E, day = true) {
  if (!E || E.state === 'fallen') return E;
  E.hours++;
  const w = staff(E), st = E.stock, made = E.made;
  if (day) for (const k in w) {
    const J = JOBS[k]; if (!J || J.sell || J.serve) continue;
    let batches = w[k];
    if (J.in) for (const [g, n] of Object.entries(J.in)) batches = Math.min(batches, (st[g] || 0) / n);
    if (batches <= 0) continue;
    if (J.in) for (const [g, n] of Object.entries(J.in)) st[g] -= n * batches;
    for (const [g, n] of Object.entries(J.out)) { st[g] = (st[g] || 0) + n * batches; made[g] = (made[g] || 0) + n * batches; }
  }
  // the people eat: bread, fish, meat, then grain
  let want = EAT * E.pop;
  for (const g of ['bread', 'fish', 'meat', 'wheat']) { if (want <= 0) break; const f = GOODS[g].food, take = Math.min(st[g] || 0, want / f); st[g] -= take; want -= take * f; }
  E.hunger = E.pop ? Math.min(1, want / (EAT * E.pop)) : 0;
  for (const [g, n] of Object.entries(WEAR)) st[g] = Math.max(0, (st[g] || 0) - n * E.pop);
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
    for (const g of ['bread', 'wheat', 'planks', 'stone', 'tools', 'coal', 'ore']) {
      const short = need[g] - (st[g] || 0);
      if (short > 0 && E.coin > 0) { const n = Math.min(short, E.coin / (GOODS[g].coin * 1.5), 8); st[g] += n; E.coin -= n * GOODS[g].coin * 1.5; E.bought += n; }
    }
  }
  E.price = prices(E, w);
  return E;
}
// price multipliers (1 = the classic base) from need against stock: 0.5 (glut) .. 2 (scarce)
export function prices(E, w = staff(E)) {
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
  const r = room(E.b);
  if (E.prosperity > 0.6 && E.pop < r && E.hunger < 0.1) { E.pop++; E.grew++; }
  else if ((E.prosperity < 0.3 || E.hunger > 0.5) && E.pop > 0) { E.pop--; E.shrank++; }
  else if (E.pop > r) { E.pop--; E.shrank++; }
  if (E.pop === 0 && E.state !== 'fallen') E.state = 'fallen';
  return E;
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
