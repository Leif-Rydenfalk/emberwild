// Powered builds and machinery in play (the pure parts: surround.js, machines.js, book.js). One cache of stations
// (every kiln, enchanting table, brewing stand and millstone that ticked or was opened), kept fresh by block changes;
// the brewing hall and the mill ticks; the enchanting hall for the table screen; the Book of Works (item, recipe,
// loot, smiths' and librarians' trades, pages unlocked as you build); quiet in-world feedback (motes, dust, vapour,
// sparks that grow with a station's strength; a soft chime and the new name when a station reaches one); and
// SERVICES.works for other builders (the kingdom's smiths, warlord forges, town halls).
// Main thread and MP server (imported by main.js after content); no three.js. The screens are src/works/ui.js.
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { BE_TICK, BE_TYPES, UI_SCREENS, HOOKS, SERVICES, system } from '../registry.js';
import { hash3 } from '../noise.js';
import { scanAround, StationCache, tierAt, meterOf } from './surround.js';
import { machineOf, PROFILES, KINDS, BREW, brewGrade, millRate, millResult, MILL, hallField, serviceOf, labelFor } from './machines.js';
import { PLANS, PLAN_NAMES, KIND_OF, noteWork, pagesFor, worksOf } from './book.js';
import { placeAt } from '../magic/polarity.js';
import { placeScan, restedOf, restedWord, PP } from './place.js';
import { forgeAt, forgeCache } from '../magic/forgesys.js';

export const stations = new StationCache(200);
const hooked = new WeakSet();
function hook(game) {
  if (hooked.has(game) || !game.events?.on) return;
  hooked.add(game);
  game.events.on('neighbor', (x, y, z) => { stations.touch(game.world?.dim | 0, x, y, z); places.touch(game.world?.dim | 0, x, y, z); });
  game.events.on('sleep', () => { try { onSleep(game); } catch (e) { console.error(e); } });
}

// ---- power from what you build: ONE function for the whole game (src/works/place.js)
// placePower(g, x, y, z, r = 6) -> { power, polarity, wealth, art, comfort, craft, light, heat, shelves, food, dark, holy,
// plants, variety, symmetry, encl, height, n, built }; cached per spot, dropped when a block near it changes
const places = new StationCache(400, PP.R + 1);
export function placePower(g, x, y, z, r = PP.R, fresh = false) {
  hook(g);
  const w = g.world; x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  const make = () => {
    const dim = w.dim | 0, chests = [];
    for (const [k, be] of g.blockEntities || []) {
      const m = /^(-?\d+):(-?\d+),(-?\d+),(-?\d+)$/.exec(k); if (!m || +m[1] !== dim) continue;
      if (Math.abs(+m[2] - x) > r || Math.abs(+m[4] - z) > r || +m[3] < y + PP.DY0 || +m[3] > y + PP.DY1) continue;
      for (const st of be?.items || []) if (st) chests.push(st);
    }
    let monsters = 0;
    for (const e of g.entities?.list || []) if (e?.def?.hostile && !e.dead && !e.tamed && Math.abs(e.pos.x - x) <= r && Math.abs(e.pos.z - z) <= r && Math.abs(e.pos.y - y) <= 6) monsters++;
    const pl = placeOf(g, x, y, z);
    return placeScan((a, b, c) => w.get(a, b, c), x, y, z, r, { chests, monsters, field: { good: pl?.light || 0, dark: pl?.dark || 0 }, xp: xpPower(g.player) });
  };
  if (fresh) return make();
  return places.get('pp' + r, w.dim | 0, x, y, z, g.ticks | 0, make);
}
// experience is power too: lifetime experience points (power.js pot: by.xp = 0.5 a point) on a log curve, 0..1
// (1000 points ~0.5, 10k ~0.67, 100k ~0.75)
export const xpPower = p => { const pts = (p?.pot?.by?.xp || 0) / 0.5; return +(1 - 1 / (1 + Math.log10(1 + pts / 100))).toFixed(3); };
// the bed: the room you sleep in gives a boon every night, and the richest one is your seat
function onSleep(g) {
  const p = g.player, b = p?.spawn?.bed; if (!b) return null;
  const pp = placePower(g, b[0], b[1], b[2], 5, true);
  const fx = restedOf(pp);
  for (const [e, l, t] of fx) p.fx?.add?.(e, l, t);
  if (fx.length) g.ui?.toast?.(`☾ ${restedWord(pp.power)}`);
  noteBase(p, g.world?.dim | 0, b, pp);
  return pp;
}
export function noteBase(p, dim, b, pp) {
  if (!p) return null;
  p.pot ||= { v: 1, pts: 0, by: {} };
  const cur = p.pot.base, worth = +(pp.wealth + 0.5 * pp.power).toFixed(3);
  const same = cur && cur.dim === dim && cur.x === b[0] && cur.y === b[1] && cur.z === b[2];
  if (!cur || same || worth >= (cur.worth || 0)) p.pot.base = { dim, x: b[0], y: b[1], z: b[2], worth, power: pp.power, wealth: pp.wealth, polarity: pp.polarity };
  return p.pot.base;
}
// the main base: the richest place this player has slept ({ dim, x, y, z, worth, power, wealth, polarity } or null)
export const homeBase = (g, p = g?.player) => p?.pot?.base || null;
export { onSleep };
const placeOf = (game, x, y, z) => { try { return placeAt(game, x + 0.5, y, z + 0.5, game.player); } catch { return null; } };
// the enchanting table's own extras: the classic ring's shelves (they stay classic) and the magic kept near
let enchantPowerFn = null;
import('../shelves.js').then(m => { enchantPowerFn = m.enchantPower; }).catch(() => {});
// the strength record of the station of `kind` at (x, y, z) (cached; rescanned when a block near it changes)
export function stationAt(game, kind, x, y, z, extra = null) {
  hook(game);
  if (kind === 'forge') return forgeRecord(forgeAt(game, x, y, z));
  const w = game.world;
  return stations.get(kind, w.dim | 0, x, y, z, game.ticks | 0, () => {
    const s = scanAround((a, b, c) => w.get(a, b, c), x, y, z);
    if (kind === 'enchant') {
      const ep = extra || (enchantPowerFn ? safe(() => enchantPowerFn(game, x, y, z)) : null);
      s.ring = ep?.shelves || 0; s.extraBook = Math.max(0, s.book - s.ring); s.magic = ep?.magic || 0;
    }
    const pp = safe(() => placePower(game, x, y, z)); s.deco = pp?.power || 0; s.ppol = pp?.polarity || 0;
    return lend(game, machineOf(kind, s, placeOf(game, x, y, z)), x, y, z);
  });
}
// Rooms power each other (Leif's approved idea 4): no blueprint, only nearness. A working room within LEND.reach blocks
// lends part of its own strength (before any loan, so two rooms cannot pump each other) to a station that is itself
// built up: a library or a forge to a brewery, a forge or a brewery to a library, a forge to a mill. A bare station
// stays exactly classic. Worked out only when a station is rescanned, from the records already cached.
export const LEND = { reach: 20, share: 0.15, most: 0.15, from: { enchant: ['forge', 'brew'], brew: ['forge', 'enchant'], mill: ['forge'] } };
export function lend(game, rec, x, y, z) {
  if (!rec || !(rec.S > 0) || !LEND.from[rec.kind]) return rec;
  const dim = game.world.dim | 0, best = {};
  for (const c of [...stations.near(dim, x, y, z, LEND.reach), ...forgeCache().c.near(dim, x, y, z, LEND.reach)]) {
    if (!LEND.from[rec.kind].includes(c.kind)) continue;
    const S = c.f?.own ?? c.f?.S ?? 0; if (S > (best[c.kind]?.S || 0)) best[c.kind] = { S, label: c.f.label };
  }
  const lent = Object.values(best); if (!lent.length) return rec;
  const add = Math.min(LEND.most, lent.reduce((a, b) => a + LEND.share * b.S, 0)), S = +(rec.S + (1 - rec.S) * add).toFixed(4), P = PROFILES[rec.kind];
  return { ...rec, own: rec.S, S, tier: tierAt(P, S), label: labelFor(rec.kind, S, rec.lean), meter: +meterOf(P, S).toFixed(3), lent: lent.map(l => l.label) };
}
const safe = f => { try { return f(); } catch { return null; } };
const forgeRecord = f => ({ kind: 'forge', S: f.S || 0, tier: f.tier, label: f.label || PROFILES.forge.labels[0][1], lean: f.lean || 0, power: f.power || 0, parts: f.parts || {}, next: f.next, meter: f.meter || 0, s: f.s });
// the hall around an enchanting table (ui.js enchantScreen): { rec, field(f) -> the table's field deepened }
export function hallAt(game, x, y, z, ep = null) {
  const rec = stationAt(game, 'enchant', x, y, z, ep);
  return { rec, field: f => hallField(f, rec) };
}

// ---- the brewing hall: the stand's own tick (content/alchemy.js) with the hall around it
const baseBrew = BE_TICK.brewing;
if (baseBrew && !baseBrew.works) {
  const brewTick = (game, be, x, y, z) => {
    const h = stationAt(game, 'brew', x, y, z), S = h.S || 0;
    if (S > 0 && be.brew > 1) { be.acc = (be.acc || 0) + BREW.SPEED * S; while (be.acc >= 1 && be.brew > 1) { be.brew--; be.acc--; } }
    const was = be.brew, fuel = be.fuel, before = be.slots.slice(0, 3);
    baseBrew(game, be, x, y, z);
    if (S > 0 && was === 0 && be.brew > 0 && be.fuel < fuel && Math.random() < BREW.FUEL_KEEP * S) be.fuel++;   // the hall keeps the fire
    if (was === 1 && be.brew === 0) {
      const g = brewGrade(S);
      if (g) for (let i = 0; i < 3; i++) if (be.slots[i] && be.slots[i] !== before[i]) be.slots[i].bh = g;
    }
    if (S > 0.25 && be.brew > 0 && Math.random() < 0.05 * S) game.particles?.mist?.(x + 0.5 + (Math.random() - 0.5) * 2, y + 1.2, z + 0.5 + (Math.random() - 0.5) * 2, h.lean <= -0.35 ? 0x80d060 : h.lean >= 0.35 ? 0xfff0c0 : 0xd0a0ff);
  };
  brewTick.works = true;
  BE_TICK.brewing = brewTick;
}

// ---- the mill
BE_TYPES.millstone = () => ({ type: 'millstone', slots: [null, null], progress: 0 });
const millIn = (be) => { const s = be.slots[0]; const n = s && ITEMS[s.id]?.name; return n || null; };
export function millTick(game, be, x, y, z, roll = Math.random) {
  const w = game.world; if (w.get(x, y, z) !== B.millstone) return null;
  const h = stationAt(game, 'mill', x, y, z), S = h.S || 0;
  be.S = S; be.nm = h.label; be.m = h.meter; be.nx = h.next;
  const inName = millIn(be), res = inName && millResult(inName, S, 0.5);
  const out = res && B[res.out];
  if (!res || out === undefined) { be.progress = 0; return null; }
  const o = be.slots[1];
  if (o && (o.id !== out || o.n + res.n > (ITEMS[out]?.maxStack || 64))) return null;   // output full
  be.progress = (be.progress || 0) + millRate(S);
  if (Math.random() < 0.04 + 0.1 * S) game.particles?.spark?.(x + 0.5 + (Math.random() - 0.5) * 0.8, y + 1.05, z + 0.5 + (Math.random() - 0.5) * 0.8, 0xd8d0b8);
  if (be.progress < MILL.NEED) return null;
  be.progress = 0;
  const r = millResult(inName, S, roll());
  if (be.slots[1]) be.slots[1].n += r.n; else be.slots[1] = { id: out, n: r.n };
  if (--be.slots[0].n <= 0) be.slots[0] = null;
  game.events?.emit?.('mill', out, r.n);
  return r;
}
BE_TICK.millstone = (game, be, x, y, z) => { millTick(game, be, x, y, z); };
if (B.millstone !== undefined) BLOCKS[B.millstone].onPlace = ({ x, y, z, game }) => game.blockEntity(x, y, z, 'millstone');

// ---- the screens (main thread only)
if (typeof document !== 'undefined') import('./ui.js').then(m => {
  UI_SCREENS.millstone = (game, be, x, y, z) => m.millScreen(game, be || game.blockEntity(x, y, z, 'millstone'), x, y, z);
  if (B.book_of_works !== undefined) ITEMS[B.book_of_works].onUse = ({ game, hit }) => {
    const p = game.player; let at = null;
    const kind = hit && KIND_OF[hit.def?.name];
    if (kind) { const r = stationAt(game, kind, hit.x, hit.y, hit.z); const n = noteWork(p, kind, r); if (n?.up) announce(game, r); at = { kind, rec: r }; }
    m.bookScreen(game, at);
  };
}).catch(e => console.error(e));

// ---- noticing works: a station you stand by or use opens its page; reaching a new name chimes once
function announce(game, r) {
  game.audio?.sfx?.('tier', { tier: r.tier | 0 });   // the Book of Works chime: higher names fuller (audio/moments.js)
  game.ui?.toast?.(`⚒ ${r.label}`);
  game.events?.emit?.('flag', 'works_' + r.kind);
}
export function noticeNear(game, p = game.player, R = 5) {
  if (!p?.pos) return 0;
  const dim = game.world?.dim | 0, px = Math.floor(p.pos.x), py = Math.floor(p.pos.y), pz = Math.floor(p.pos.z);
  let n = 0;
  for (const c of [...stations.near(dim, px, py, pz, R), ...(forgeCache().c?.near?.(dim, px, py, pz, R) || [])]) {
    const r = c.kind === 'forge' ? forgeRecord(c.f) : c.f; if (!r) continue;
    const res = noteWork(p, r.kind || c.kind, r); n++;
    if (res?.up) announce(game, { ...r, kind: r.kind || c.kind });
  }
  return n;
}
// motes above strong stations near the player (what you built shows itself)
const MOTE = { forge: 0xff7a20, enchant: 0xb890ff, brew: 0xd0a0ff, mill: 0xd8d0b8 };
function motes(game) {
  const p = game.player; if (!p?.pos || !game.particles?.spark) return;
  const dim = game.world?.dim | 0, px = Math.floor(p.pos.x), py = Math.floor(p.pos.y), pz = Math.floor(p.pos.z);
  for (const c of stations.near(dim, px, py, pz, 24)) {
    const r = c.f; if (!r || !(r.S > 0.15) || c.kind === 'mill') continue;
    if (Math.random() > r.S * 0.8) continue;
    const col = r.lean <= -0.35 ? 0xa040e0 : r.lean >= 0.35 ? 0xffe08a : MOTE[c.kind];
    const a = Math.random() * Math.PI * 2, d = 1 + Math.random() * 2.5;
    game.particles.spark(c.x + 0.5 + Math.cos(a) * d, c.y + 0.6 + Math.random() * 2, c.z + 0.5 + Math.sin(a) * d, col);
  }
}
system({
  name: 'works',
  tick(game) {
    hook(game);
    const t = game.ticks | 0;
    if (t % 10 === 0) motes(game);
    if (t % 40 === 7) noticeNear(game);
  },
});

// ---- recipes: the stations' parts and the book
HOOKS.recipes.push(({ shaped, shapeless }) => {
  const ok = (...n) => n.every(k => B[k] !== undefined);
  const P = ['oak_planks', 'birch_planks', 'pine_planks'].map(n => B[n]).filter(v => v !== undefined);
  if (ok('millstone', 'stone', 'iron_ingot')) shaped([' S ', 'SIS', 'PPP'], { S: B.stone, I: B.iron_ingot, P }, B.millstone, 1, 'works');
  if (ok('bellows', 'leather', 'iron_ingot')) shaped(['PPP', 'LLL', ' I '], { P, L: B.leather, I: B.iron_ingot }, B.bellows, 1, 'works');
  if (ok('potion_shelf', 'glass_flask')) shaped(['PPP', 'FFF', 'PPP'], { P, F: B.glass_flask }, B.potion_shelf, 1, 'works');
  if (ok('relic_shelf', 'bone', 'gold_nugget')) shaped(['PPP', 'BGB', 'PPP'], { P, B: B.bone, G: B.gold_nugget }, B.relic_shelf, 1, 'works');
  const shard = ['cave_crystal_shard', 'skycrystal'].map(n => B[n]).filter(v => v !== undefined);
  if (ok('crystal_shelf') && shard.length) shaped(['PPP', 'CCC', 'PPP'], { P, C: shard }, B.crystal_shelf, 1, 'works');
  if (ok('book_of_works', 'book', 'brick')) shapeless([B.book, B.brick], B.book_of_works, 1, 'works');
});

// ---- found: in chests by shelves, anvils or kilns (libraries, smithies, ruins); sold by smiths and librarians
export const BOOK_LOOT = { CHANCE: 0.3, R: 5 };
const LOOT_NEAR = /^(bookshelf|chiseled_bookshelf|anvil|smithing_table|kiln|blast_kiln|lectern)/;
export function lootBook(game, be, x, y, z) {
  if (!Array.isArray(be?.items) || B.book_of_works === undefined || be.items.some(s => s?.id === B.book_of_works)) return false;
  const w = game.world; let near = false;
  for (let dy = -1; dy <= 2 && !near; dy++) for (let dz = -BOOK_LOOT.R; dz <= BOOK_LOOT.R && !near; dz++) for (let dx = -BOOK_LOOT.R; dx <= BOOK_LOOT.R; dx++) if (LOOT_NEAR.test(BLOCKS[w.get(x + dx, y + dy, z + dz)]?.name || '')) { near = true; break; }
  if (!near || hash3(x, y, z, (game.seed | 0) ^ 0x30b5) >= BOOK_LOOT.CHANCE) return false;
  const i = be.items.findIndex(s => !s); if (i < 0) return false;
  be.items[i] = { id: B.book_of_works, n: 1 };
  return true;
}
HOOKS.loot.push(lootBook);
(async () => {
  try {
    const { TRADES } = await import('../trades.js');
    const offer = (cost) => ({ give: 'lumen_shard', gn: cost, take: 'book_of_works', tn: 1, max: 4, mult: 0.05 });
    if (B.book_of_works === undefined || B.lumen_shard === undefined) return;
    for (const [prof, tier, cost] of [['toolsmith', 0, 3], ['armorer', 0, 3], ['weaponsmith', 0, 3], ['smith', 0, 3], ['librarian', 1, 4], ['mason', 1, 4]]) {
      const T = TRADES[prof]; if (!T?.[tier] || T._works) continue; T._works = true; T[tier].push(offer(cost));
    }
  } catch { /* no trades in this build */ }
})();

// ---- for other builders
// an example build: kind, index (0 smallest .. the great one) -> [[dx, dy, dz, block name]]
export const planOf = (kind, i = 0) => { const L = PLANS[kind]; return L ? L[Math.max(0, Math.min(L.length - 1, i | 0))]() : []; };
SERVICES.works = {
  kinds: KINDS, profiles: PROFILES, at: stationAt, hall: hallAt, plan: planOf, planNames: PLAN_NAMES, label: labelFor,
  // a station's strength as a factor for the kingdom's sim: { speed, quality, grade } (1 at a bare station, <= 1.6):
  // a town's smithy (forge), its library (enchant), its mill; warlord forge-keeps read grade for their gear
  serviceOf, strength: (kind, s, place) => machineOf(kind, s, place),
  note: noteWork, pages: pagesFor, progress: worksOf, stations: () => stations,
  placePower, homeBase, rested: restedOf,
};
SERVICES.placePower = placePower;   // the one power-from-what-you-build reading (forge, enchanting, machines, the kingdom)
SERVICES.homeBase = homeBase;       // the richest bed you sleep in: the kingdom's seat
export { serviceOf };
