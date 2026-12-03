// Standing orders: one sealed order, one task done for you for as long as the place stands. Leif 2026-11-29 (verbatim
// in the README, "Idea pool addition: power from what you build"): "You can create kitchens with lots of pots and chests
// and have orders for food staff to cook and farm for you in your farm, using order books and papers using your sigil.
// One sigil is one book telling someone to do something for you and helping you with farming, crafting in the kitchen,
// preparing feasts, moving items, trading, joining your army and fighting by your side, and a lot more. And it's very
// efficiently calculated with averages and available resources when you leave, so you can have basically as many
// bases as you wish."
//
//   posting    use a Sealed Writ, Sealed Scroll or Book of Law (items.js) on a place: sneak-use a pot (cook, or feast
//              when the words say so), use it on farmland or a crop (farm), on a chest (move items, or trade). The
//              words say what (ORDER_WORDS: cook, feast, farm, move, trade, follow); the block says where when the
//              words do not. A lectern still takes laws and writs (items.js). The sigil is spent; the order stands.
//   by hand    sneak-use a villager with it (talk.js): "follow / join my army / fight" swears them to you (the
//              war horn's band, src/army/followers.js, no lumen paid: the sigil paid); any other order binds that
//              villager to the nearest pot, field or chest it names.
//   near you   a worker of your village (or any willing folk near, by standing and the sigil's power) walks the way
//              with the classic AI's path finder (squad.js steer -> SERVICES.nav) and works with the real blocks:
//                cook    pantry chests -> the pot's own slots (recipe by kitchen/recipes.js), water, stirs; the pot
//                        cooks on its own fire (no fire, no food); served with bowls from the chests into a chest
//                feast   a feast's ingredients from the chests -> the feast set out on a table top by the order (at
//                        most ORD.feastMax standing), else into a chest
//                farm    the farmland round the order: ripe crops harvested and replanted, bare farmland sown from
//                        the chest's seeds; the harvest into the chest
//                move    chest -> chest (the one the words point to, else the nearest other); only what the words
//                        name, or everything
//                trade   the chest's goods carried to the nearest settlement of the world model and sold there for
//                        emeralds (its stores grow; its emeralds pay), the emeralds put in the chest
//   away       folded into the averaged model: when you come back (the place loaded again) each order catches up
//              hours x its measured cycles per hour (at most ORD.maxH), cycle by cycle with the real constraints:
//              ingredients and bowls in the chests, a lit fire under the pot, seeds, room in the chests, the
//              settlement's emeralds. Station strength (SERVICES.works.placePower at the station: what you built
//              round it) speeds the work. Food made feeds your settlement in the world model every hour.
//                build   (Leif's idea 2) a barn, well, balcony, granary, tower or bedroom, asked at the place it goes:
//                        use the writ on a wall (it goes out from that face) or on the ground. The part is planned from
//                        the land (structgen/additions.js: refused with the reason when it does not fit, the sigil kept),
//                        a villager lays it block by block, paid from chests within ORD.chestR (logs 4 wood, planks 1,
//                        stone 1); the order ends when it stands. Breaking the block asked on calls the builder off.
// Quiet but for building (what it needs and when it is done): no screen, no text; motes over the worker (gold: done, grey: wanting) and the classic sounds.
//   night      (round 4) workers sleep: from dusk to dawn (mobs/folk.js folkPhase 'sleep') the order waits, its worker
//              goes back to the folk's own night (bed, home) and comes back to the same step in the morning; nobody is
//              hired at night. The pot still cooks on its fire. Away, the averaged pace already counts whole days.
//   marker     (round 4) a standing banner of the realm (purple, a gold rune) stands beside the place an order is
//              posted (an air cell next to it, on solid ground), so you can see where your orders stand; it goes
//              when the order ends. Breaking it gives nothing and does not end the order (decor rec.town).
// Cost: one pass over the orders every ORD.every ticks (a few block reads each), chest lists refreshed in idle time.
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { AI, SERVICES, system } from '../registry.js';
import { R, onRealm } from './state.js';
import { sealedOf } from './items.js';
import { willing, bucket, pkeyOf } from './standing.js';
import { nearest, FLAG } from './model.js';
import { foodOf, notProduced } from './estate.js';
import { HS } from './home.js';
import { steer } from '../army/squad.js';
import { recruit } from '../army/followers.js';
import { POT, newPot, potTick, serve, containerFor, hasIngredients, addWater, stir, ING_SLOTS, heatOfBlock } from '../kitchen/pot.js';
import { POT_RECIPES, FEASTS, feastBase } from '../kitchen/recipes.js';
import { groupInputs } from '../kitchen/profile.js';
import { cropStage } from '../villagers/work.js';
import { dishJoins, joinDish } from '../stacking.js';
import { folkPhase } from '../mobs/folk.js';
import { planAddition, ADDITION_NAMES, isSoft, isNatural } from '../structgen/additions.js';
import { stepsFromCells, advance, nextMat, canPay } from '../villagers/build.js';
import { DECOR, dkey, markDirty } from '../decor.js';

export const ORD = {
  every: 20, nearR: 96, hireR: 40, chestR: 10, fieldR: 4, farR: 24,
  arrive: 2.4, walkT: 600, rest: 120, waitT: 4800, minWill: 0.2,
  carry: 64, water: 2, lay: 3, feastT: 600, feastMax: 4, tradeT: 500, tradeLot: 32,
  maxH: 72, max: 64, refresh: 1200, sleep: true,
  cycleT: { cook: 1600, feast: 2400, farm: 900, move: 500, trade: 1400 },   // ticks a cycle takes at a bare station (until measured)
  growH: 30,                                                                  // game hours a classic crop takes to ripen (away)
};
// the words an order is read for (first match wins, in this order)
export const ORDER_WORDS = {
  follow: ['follow', 'join', 'fight', 'escort', 'bodyguard', 'side', 'serve'],
  feast: ['feast', 'feasts', 'banquet', 'banquets'],
  cook: ['cook', 'cooks', 'kitchen', 'meal', 'meals', 'stew', 'stews', 'soup', 'soups', 'dinner', 'supper', 'dishes'],
  farm: ['farm', 'farming', 'harvest', 'sow', 'reap', 'crops', 'field', 'fields', 'plant'],
  trade: ['trade', 'sell', 'market', 'barter', 'merchant'],
  move: ['move', 'carry', 'haul', 'fetch', 'bring', 'store', 'stock', 'deliver'],
};
const cl = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const nameOf = id => ITEMS[id]?.name || BLOCKS[id]?.name || '';
const words = t => new Set(String(t || '').toLowerCase().split(/[^a-z]+/).filter(Boolean));

// ---------- pure: reading an order ----------
// the order a sealed text asks for at a block (name) -> kind | null
export function orderKind(text, block = null) {
  if (buildOf(text)) return 'build';
  const w = words(text);
  for (const [k, L] of Object.entries(ORDER_WORDS)) if (L.some(x => w.has(x))) return k;
  if (!block) return null;
  if (/pot$/.test(block)) return 'cook';
  if (/^farmland|^rich_farmland|^(wheat|carrots|potatoes|beetroots)_\d$/.test(block)) return 'farm';
  return null;
}
// a house part the words ask for ("build me a barn", or just "a well"): its name, else null (Leif's idea 2)
export function buildOf(text) {
  const w = words(text), part = ADDITION_NAMES.find(n => w.has(n));
  return part && (w.size <= 2 || ['build', 'add', 'raise', 'dig'].some(v => w.has(v))) ? part : null;
}
// the items an order names ("move the wheat and iron") -> Set of ids, or null for everything
export function itemFilter(text) {
  const out = new Set();
  for (const w of words(text)) {
    if (w.length < 3) continue;
    for (const n of [w, w.replace(/s$/, ''), w.replace(/es$/, '')]) {
      if (B[n] !== undefined) out.add(B[n]);
      for (const sfx of ['_ingot', '_seeds', '_block']) if (B[n + sfx] !== undefined) out.add(B[n + sfx]);
    }
  }
  for (const k of Object.values(ORDER_WORDS).flat()) if (B[k] !== undefined) out.delete(B[k]);
  return out.size ? out : null;
}

// ---------- pure: chests ----------
// chests: [{ k, items: [stack|null] x 27 }]
export function countIn(chests) { const c = new Map(); for (const ch of chests) for (const s of ch.items) if (s && s.n > 0 && !s.ench) c.set(s.id, (c.get(s.id) || 0) + s.n); return c; }
// take n of id (or of any id pred(id) allows) -> taken stacks (extras kept)
export function takeFrom(chests, id, n, pred = null) {
  const out = []; let left = n;
  for (const ch of chests) for (let i = 0; i < ch.items.length && left > 0; i++) {
    const s = ch.items[i]; if (!s || !(s.n > 0) || s.ench || (pred ? !pred(s.id) : s.id !== id)) continue;
    const k = Math.min(left, s.n); left -= k;
    const { n: _n, ...x } = s; out.push({ ...x, n: k });
    s.n -= k; if (s.n <= 0) ch.items[i] = null;
  }
  return out;
}
const sameExtras = (a, b) => { const { n: _a, ...x } = a, { n: _b, ...y } = b; return JSON.stringify(x) === JSON.stringify(y); };
// put a stack into the chests, as much as fits -> how many went in
export function putInto(chests, st) {
  const max = ITEMS[st.id]?.maxStack || BLOCKS[st.id]?.maxStack || 64; let left = st.n;
  for (const ch of chests) for (const s of ch.items) {
    if (!left) break; if (!s || s.id !== st.id || s.n >= max) continue;
    if (dishJoins(s, st)) { const src = { ...st, n: left }, k = joinDish(s, src, Math.min(max - s.n, left)); left -= k; continue; }   // dishes stack as the kitchen stacks them (stacking.js)
    if (sameExtras(s, st)) { const k = Math.min(max - s.n, left); s.n += k; left -= k; }
  }
  for (const ch of chests) for (let i = 0; i < ch.items.length && left > 0; i++) if (!ch.items[i]) { const k = Math.min(max, left); const { n: _n, ...x } = st; ch.items[i] = { ...x, n: k }; left -= k; }
  return st.n - left;
}
const room = chests => chests.reduce((a, ch) => a + ch.items.filter(s => !s).length, 0);

// ---------- pure: what a pot or a feast can be made of ----------
// the most specific pot recipe the chests can fill -> { r, take: [[id, n]] } | null (metal pot: named dishes; a wooden
// pot cooks a plain stew of whatever food there is)
function needIds(need) { if (Array.isArray(need)) return { ids: need.map(n => B[n]).filter(v => v !== undefined), n: 1 }; if (need.re) return { re: need.re, n: need.n }; return { ids: need.any.map(n => B[n]).filter(v => v !== undefined), n: need.n }; }
export function recipeTake(counts, kind = 'metal') {
  if (kind !== 'metal') {
    const take = []; let got = 0;
    for (const [id, n] of counts) { if (got >= 3) break; if (!(ITEMS[id]?.food > 0) && !/^(carrot|potato|beetroot|wheat|cabbage|onion|tomato|rice|brown_mushroom|red_mushroom)$/.test(nameOf(id))) continue; const k = Math.min(n, 3 - got); take.push([id, k]); got += k; }
    return got >= 2 ? { r: null, take } : null;
  }
  let best = null;
  for (const r of POT_RECIPES) {
    if (r.dry) continue;
    const left = new Map(counts), take = [];
    let ok = true;
    for (const need of r.needs) {
      const q = needIds(need); let got = 0;
      if (q.re) { for (const [id, have] of left) { if (got >= q.n) break; if (!have || !q.re.test(nameOf(id))) continue; const k = Math.min(have, q.n - got); left.set(id, have - k); take.push([id, k]); got += k; } }
      else for (const id of q.ids) { if (got >= q.n) break; const have = left.get(id) || 0; const k = Math.min(have, q.n - got); if (k > 0) { left.set(id, have - k); take.push([id, k]); got += k; } }
      if (got < q.n) { ok = false; break; }
    }
    if (!ok) continue;
    if (!best || (best.r.generic && !r.generic) || (!r.generic === !best.r.generic && r.needs.length > best.r.needs.length)) best = { r, take };
  }
  return best;
}
// a feast the chests can fill -> { fi, take: [[id, n]] } | null
export function feastTake(counts) {
  for (let fi = 0; fi < FEASTS.length; fi++) {
    const need = new Map(); let ok = true;
    for (const n of FEASTS[fi].ingredients) { const id = B[n]; if (id === undefined) { ok = false; break; } need.set(id, (need.get(id) || 0) + 1); }
    if (!ok) continue;
    if ([...need].every(([id, n]) => (counts.get(id) || 0) >= n)) return { fi, take: [...need] };
  }
  return null;
}
// one pot's worth, abstractly: what a cook makes of `take` in a pot of this kind -> [stacks] (portions served with
// the bowls the chests hold; the rest stays unmade) — the same pot math as a real pot (kitchen/pot.js)
export function cookAbstract(stacks, kind, bowls) {
  const be = newPot();
  stacks.slice(0, ING_SLOTS).forEach((s, i) => { be.slots[i] = { ...s }; });
  be.water = Math.min(ORD.water, POT[kind].water); be.stirs = 3; be.prog = POT[kind].cook;
  potTick(be, 1, kind, null);
  const out = []; let used = 0;
  while (be.cooked) {
    const need = containerFor(be);
    if (need !== null && used >= bowls) break;
    const st = serve(be, need !== null ? { id: need, n: 1 } : null); if (!st) break;
    if (need !== null) used++;
    out.push(st);
  }
  return { out, bowls: used };
}

// ---------- pure: catching up while away ----------
// how many cycles an order would have run in h hours (its measured pace, the station's strength)
export function cyclesFor(o, h) { const T = Math.max(100, o.cyc || ORD.cycleT[o.k] || 1200); return Math.floor(Math.min(ORD.maxH, Math.max(0, h)) * 1000 * (o.str || 1) / T); }
// one cycle done abstractly on the chests (and the model, for trade) -> made { id: n } | null when a constraint stops it
// env: { chests, out (chests to put into; defaults to chests), heat, pot ('metal'|'wood'), field: [crop kind per cell], sell(goods) -> emeralds }
export function cycleOnce(o, env) {
  const ch = env.chests, out = env.out || ch, made = {};
  const putAll = sts => { for (const s of sts) { const n = putInto(out, s); if (n) made[s.id] = (made[s.id] || 0) + n; if (n < s.n) return false; } return true; };
  switch (o.k) {
    case 'cook': {
      if (!(env.heat > 0)) return null;
      const pick = recipeTake(countIn(ch), env.pot || 'metal'); if (!pick) return null;
      const bowlsHave = countIn(ch).get(B.bowl) || 0;
      const taken = pick.take.flatMap(([id, n]) => takeFrom(ch, id, n));
      const { out: dishes, bowls } = cookAbstract(taken, env.pot || 'metal', bowlsHave);
      if (bowls) takeFrom(ch, B.bowl, bowls);
      if (!dishes.length) { for (const s of taken) putInto(ch, s); return null; }
      putAll(dishes); return made;
    }
    case 'feast': {
      const pick = feastTake(countIn(ch)); if (!pick) return null;
      for (const [id, n] of pick.take) takeFrom(ch, id, n);
      putAll([{ id: feastBase(pick.fi), n: 1 }]); return made;
    }
    case 'move': {
      const f = o.items ? new Set(o.items) : null;
      const st = ch.flatMap(c => c.items).find(s => s && s.n > 0 && !s.ench && (!f || f.has(s.id))); if (!st) return null;
      const room0 = room(out); if (!room0 && !out.some(c => c.items.some(s => s && s.id === st.id && s.n < 64))) return null;
      const t = takeFrom(ch, st.id, Math.min(ORD.carry, st.n));
      for (const s of t) { const n = putInto(out, s); if (n) made[s.id] = (made[s.id] || 0) + n; if (n < s.n) putInto(ch, { ...s, n: s.n - n }); }
      return Object.keys(made).length ? made : null;
    }
    case 'trade': {
      const lot = ch.flatMap(c => c.items).find(s => s && s.n > 0 && !s.ench && s.id !== B.lumen_shard && valueOf(s.id) > 0); if (!lot) return null;
      const n = Math.min(ORD.tradeLot, lot.n), pay = Math.floor(n * valueOf(lot.id) + (o.frac || 0));
      const got = env.sell ? env.sell(lot.id, n, pay) : pay; if (!(got >= 1)) return null;
      o.frac = (n * valueOf(lot.id) + (o.frac || 0)) - pay;
      takeFrom(ch, lot.id, n);
      putAll([{ id: B.lumen_shard, n: got }]); return made;
    }
  }
  return null;
}
// the farm's harvest over h hours away (classic crops ripen in ~ORD.growH hours, unloaded): yields into the chests
export function farmAway(o, env, h) {
  const made = {}, cells = env.field || [];
  const rounds = Math.min(ORD.maxH, h) / ORD.growH * (o.str || 1);
  o.fr = (o.fr || 0) + rounds; const whole = Math.floor(o.fr); o.fr -= whole;
  for (let k = 0; k < whole; k++) for (const kind of cells) for (const [n, c] of yieldOf(kind)) { const id = B[n]; if (id === undefined || c <= 0) continue; const put = putInto(env.chests, { id, n: c }); if (put) made[id] = (made[id] || 0) + put; }
  return made;
}
// classic harvest less the replanting: [name, n]
const YIELD = { wheat: [['wheat', 1], ['wheat_seeds', 1]], carrots: [['carrot', 2]], potatoes: [['potato', 2]], beetroots: [['beetroot', 1], ['beetroot_seeds', 1]] };
const SEED = { wheat: 'wheat_seeds', carrots: 'carrot', potatoes: 'potato', beetroots: 'beetroot_seeds' };
export const yieldOf = kind => YIELD[kind] || [];
// what one item fetches at a market (emeralds): about classic villager prices (20 wheat, 6 bread, 1 ingot ...)
export function valueOf(id) {
  const n = nameOf(id); if (!n || id === B.lumen_shard) return 0;
  if (/^(wheat|carrot|potato|beetroot|melon_slice|pumpkin|sweet_berries|apple|sugar_cane)$/.test(n)) return 1 / 20;
  if (/_ingot$|^diamond$|^skycrystal$/.test(n)) return n === 'gold_ingot' ? 1 / 3 : n === 'iron_ingot' ? 1 / 4 : 1;
  const f = foodOf(id); if (f > 0) return Math.min(0.5, f / 30);
  if (/_log$|_planks$|^cobblestone$|^stone$|^coal$/.test(n)) return 1 / 32;
  if (/^(leather|wool|string|paper|book|feather|bone)/.test(n)) return 1 / 12;
  return 0;
}

// ---------- live ----------
export const O = { list: [], uid: 1, wrapped: false, lastIdle: 0 };
export function resetOrders() { O.list = []; O.uid = 1; }
const hourOf = g => (g.ticks || 0) / 1000;
const keyAt = (dim, x, y, z) => `${dim}:${x},${y},${z}`;
const RE = /^(-?\d+):(-?\d+),(-?\d+),(-?\d+)$/;
function chestBlock(id) { const d = BLOCKS[id]; return !!d && (d.ui === 'chest' || /chest|barrel/.test(d.name || '')); }
// chests within r of (x, y, z) in the loaded world: [{ k, x, y, z, items }]
export function chestsAround(g, x, y, z, r = ORD.chestR) {
  const out = [], dim = g.world?.dim | 0;
  for (const [k, be] of g.blockEntities || []) {
    if (!Array.isArray(be?.items)) continue;
    const m = RE.exec(k); if (!m || +m[1] !== dim) continue;
    const cx = +m[2], cy = +m[3], cz = +m[4];
    if (Math.abs(cx - x) > r || Math.abs(cz - z) > r || Math.abs(cy - y) > 6) continue;
    if (!chestBlock(g.world.get(cx, cy, cz))) continue;
    out.push({ k, x: cx, y: cy, z: cz, items: be.items });
  }
  out.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  return out;
}
const isFarmland = id => /^(farmland|farmland_wet|rich_farmland)$/.test(nameOf(id));
function fieldCells(g, o) {
  const w = g.world, out = [];
  for (let x = o.x - ORD.fieldR; x <= o.x + ORD.fieldR; x++) for (let z = o.z - ORD.fieldR; z <= o.z + ORD.fieldR; z++) for (let y = o.y - 2; y <= o.y + 1; y++) if (isFarmland(w.get(x, y, z))) { out.push([x, y, z]); break; }
  return out;
}
// the station's strength: what you built round it (works placePower), 1 .. 1.6
function strengthAt(g, x, y, z) {
  let pp = null; try { pp = (SERVICES.works?.placePower || SERVICES.placePower)?.(g, x, y, z); } catch { pp = null; }
  return +(1 + 0.6 * cl((pp?.power || 0) / 1)).toFixed(3);
}
// a new standing order at a block
// the plan of an ordered house part at the block asked: the builder's job and what it needs from the chests
function planBuild(g, part, hit) {
  const w = g.world, get = (x, y, z) => w.get(x, y, z), p = g.player?.pos;
  const r = planAddition(part, { get, theirs: theirs(g), at: [hit.x, hit.y, hit.z], face: hit.n || [0, 1, 0], from: p ? [p.x, p.y, p.z] : null });
  if (r.why) return r;
  const job = { id: `order:${part}:${hit.x},${hit.y},${hit.z}`, kind: 'order', box: r.box, y: r.box.y, steps: stepsFromCells(r.cells, get), i: 0, ap: 0, placed: 0, skipped: 0, scaffold: [], done: false, door: null, beds: 0 };
  return { part, need: r.need, job, stock: { wood: 0, stone: 0, craft: 0 } };
}
const PAYS = { wood: [[/_log$/, 4], [/_planks$/, 1]], stone: [[/^(cobblestone|stone|stone_bricks|mossy_cobblestone|cobbled_duskstone|granite|andesite|diorite|tuff|sandstone)$/, 1]] };
// one more thing from the chests into the builder's stock (fittings are paid in wood)
function supply(o, chests, mat) {
  for (const [re, worth] of PAYS[mat === 'stone' ? 'stone' : 'wood']) for (const c of chests) {
    const st = c.items.find(s => s && s.n > 0 && !s.ench && !s.items && re.test(nameOf(s.id)));
    if (st) { takeFrom([c], st.id, 1); o.stock[mat] = (o.stock[mat] || 0) + worth; return true; }
  }
  return false;
}
// the builder replaces only air, plants, leaves and plain ground: never anything built
const bare = (w, x, y, z) => { const id = w.get(x, y, z); return isSoft(id) || isNatural(id); };
// (checked again as it builds: what you put in the way after ordering is left out, not broken)
const theirs = (g) => { const c = g.villagers?.claims; return c ? (x, y, z) => c.player(g.world, x, y, z) : null; };
const buildClaims = (g) => {
  const put = theirs(g);
  return { player: (w, x, y, z) => !bare(w, x, y, z) || (!!put && w.get(x, y, z) !== 0 && put(x, y, z)), free: bare, mark() {} };
};
function inTheWay(g, x, y, z) {
  const p = g.player?.pos;
  return !!p && Math.abs(p.x - (x + 0.5)) < 0.8 && Math.abs(p.z - (z + 0.5)) < 0.8 && y + 1 > p.y && y < p.y + 1.8;
}
export function buildStep(g, o, e, chests) {
  const job = o.job, w = g.world;
  if (o.ph === 'start') { const n = o.face || [0, 0]; goTo(g, o, e, [o.x + n[0], o.y, o.z + n[1]], 'build'); return; }
  if (!arrived(g, o, e)) return;
  for (let k = 0; k < ORD.lay && !job.done; k++) {
    const s = job.steps[job.ap];
    if (s && s[3] && inTheWay(g, s[0], s[1], s[2])) return;   // never built into you: the builder waits
    const mat = nextMat(job);
    if (mat && job.ap >= job.i && !canPay(o.stock, mat) && !supply(o, chests, mat)) { if (!o.told) { o.told = true; g.ui?.toast?.(`The builder of your ${o.part} needs ${mat === 'stone' ? 'stone' : 'wood'} in a chest by the order`); } refresh(g, o); return want(g, o, e, mat); }
    const before = job.ap;
    advance(job, w, buildClaims(g), o.stock, 1);
    if (job.ap === before && !job.done) break;
  }
  o.told = false; mote(g, o, e, true); e.attackAnim = 4;
  if (!job.done) return;
  g.ui?.toast?.(`Your ${o.part} is built${job.skipped ? ` (${job.skipped} blocks left out: something was there)` : ''}`);
  g.events?.emit?.('realm', 'built', { id: o.id, part: o.part, x: o.x, y: o.y, z: o.z });
  release(e); O.list.splice(O.list.indexOf(o), 1);
}
export function postOrder(g, o, hit) {
  const w = g.world, id = w.get(hit.x, hit.y, hit.z), block = nameOf(id);
  const k = orderKind(o.text, block); if (!k || k === 'follow') return null;
  let build = null;
  if (k === 'build') { build = planBuild(g, buildOf(o.text), hit); if (build.why) { g.ui?.toast?.(`Cannot build that here: ${build.why}`); return null; } }
  if (k === 'cook' && !BLOCKS[id]?.potKind) return null;
  if ((k === 'move' || k === 'trade') && !chestBlock(id)) return null;
  if (k === 'farm' && !isFarmland(id) && !cropStage(id) && !isFarmland(w.get(hit.x, hit.y - 1, hit.z))) return null;
  const at = k === 'farm' && cropStage(id) ? { x: hit.x, y: hit.y - 1, z: hit.z } : { x: hit.x, y: hit.y, z: hit.z };
  O.list = O.list.filter(q => { const same = q.x === at.x && q.y === at.y && q.z === at.z && q.dim === (w.dim | 0); if (same) unmarkOrder(g, q); return !same; });   // a new order at the same place replaces the old
  const rec = { id: O.uid++, k, face: hit.n ? [hit.n[0], hit.n[2]] : [0, 0], ...at, dim: w.dim | 0, a: o.a ?? 0.1, from: o.from || 'paper', by: o.by || pkeyOf(g), text: (o.text || '').slice(0, 200),
    items: k === 'move' ? (itemFilter(o.text) ? [...itemFilter(o.text)] : null) : null, dir: o.dir || null, fid: null,
    ph: 'idle', pt: 0, carry: [], made: {}, cycles: 0, cyc: 0, str: 1, away: null, food: 0, why: null, t0: g.ticks | 0 };
  if (build) Object.assign(rec, build);
  if (O.list.length >= ORD.max) unmarkOrder(g, O.list.shift());
  O.list.push(rec);
  refresh(g, rec);
  markOrder(g, rec);
  return rec;
}
function refresh(g, o) {
  o.str = strengthAt(g, o.x, o.y, o.z); o.rt = g.ticks | 0;
  const ch = chestsAround(g, o.x, o.y, o.z, o.k === 'move' ? ORD.farR : ORD.chestR);
  if (o.k === 'move') {
    const src = ch.find(c => c.x === o.x && c.y === o.y && c.z === o.z);
    const others = ch.filter(c => Math.hypot(c.x - o.x, c.z - o.z) >= 2.5);
    let dst = others[0] || null;
    if (o.dir) { const fit = others.filter(c => ((c.x - o.x) * o.dir[0] + (c.z - o.z) * o.dir[1]) / (Math.hypot(c.x - o.x, c.z - o.z) || 1) > 0.5); if (fit.length) dst = fit[0]; }
    else if (HS.base) { const hb = HS.base; const best = [...others].sort((a, b) => Math.hypot(a.x - hb.x, a.z - hb.z) - Math.hypot(b.x - hb.x, b.z - hb.z))[0]; if (best && Math.hypot(best.x - hb.x, best.z - hb.z) < Math.hypot((dst?.x ?? 1e9) - hb.x, (dst?.z ?? 1e9) - hb.z) - 4) dst = best; }
    o.src = src ? src.k : null; o.dst = dst ? dst.k : null;
  } else { o.src = ch[0]?.k || null; o.dst = o.src; o.chests = ch.slice(0, 4).map(c => c.k); }
  if (o.k === 'farm') o.cells = fieldCells(g, o).length;
}
const chestRec = (g, k) => { const be = k && g.blockEntities?.get(k); const m = k && RE.exec(k); return be && Array.isArray(be.items) && m ? { k, x: +m[2], y: +m[3], z: +m[4], items: be.items } : null; };
function chestsOf(g, o) { const ks = o.k === 'move' ? [o.src] : o.chests || [o.src]; return ks.map(k => chestRec(g, k)).filter(Boolean); }
function stillThere(g, o) {
  const id = g.world.get(o.x, o.y, o.z); if (id < 0) return true;      // not loaded: it stands until we see otherwise
  if (o.k === 'cook' || o.k === 'feast') return !!BLOCKS[id]?.potKind || (o.k === 'feast' && id > 0);
  if (o.k === 'farm') return isFarmland(id) || fieldCells(g, o).length > 0;
  if (o.k === 'build') return id > 0;   // breaking the block it was asked on calls the builder off
  return chestBlock(id);
}

// workers: folk of your village first, then any folk near who is willing
const wkOf = e => e.folk ? 'f:' + (e.folk.fid ?? e.id) : null;
function workerOf(g, o) {
  for (const e of g.entities?.list || []) if (!e.dead && e.orderId === o.id) return e;
  return null;
}
function hire(g, o) {
  let best = null, bs = -Infinity;
  for (const e of g.entities?.list || []) {
    if (e.dead || !e.folk || e.sworn || e.realmMsg || e.orderId || e.folk.baby || e.realmGoal) continue;
    if (o.fid != null && e.folk.fid !== o.fid) continue;
    const d = Math.hypot(e.pos.x - o.x, e.pos.z - o.z); if (d > ORD.hireR && o.fid == null) continue;
    const own = HS.sids?.has?.(e.folk.sid) || HS.sids?.includes?.(e.folk.sid);
    let w = 0; try { w = willing(g, e, { verb: 'help', authority: o.a, from: o.from }); } catch { w = 0.3; }
    if (own) w = Math.max(w, 0.6);
    if (o.fid == null && w < ORD.minWill) continue;
    const s = w * 2 - d / ORD.hireR + (own ? 1 : 0);
    if (s > bs) { bs = s; best = e; }
  }
  if (best) { best.orderId = o.id; best.orderGoal = null; }
  return best;
}
function release(e) { if (e) { e.orderId = null; e.orderGoal = null; } }
// the folk AI walks to e.orderGoal when it has one (paths through doors: squad.js steer, the classic nav)
function wrapAI() {
  if (O.wrapped || !AI.folk) return; O.wrapped = true;
  const prev = AI.folk;
  AI.folk = Object.assign((E, e, c) => {
    const og = e.orderGoal; if (!og) return prev(E, e, c);
    const dx = og[0] + 0.5 - e.pos.x, dz = og[2] + 0.5 - e.pos.z, d = Math.hypot(dx, dz);
    if (d < ORD.arrive - 0.6) { c.face?.(og[3] ?? dx, og[4] ?? dz); return { mx: 0, mz: 0 }; }
    const r = c.game ? steer(c.game, e, og[0] + 0.5, og[1], og[2] + 0.5, { doors: 'open' }) : null;
    if (r) { c.face?.(r.mx, r.mz); return r; }
    c.face?.(dx, dz); return { mx: dx / d, mz: dz / d };
  }, { _orders: true, _realm: prev._realm });
}
const at = (e, p) => Math.hypot(e.pos.x - (p[0] + 0.5), e.pos.z - (p[2] + 0.5)) < ORD.arrive && Math.abs(e.pos.y - p[1]) < 3;
function goTo(g, o, e, p, ph) { o.ph = ph; o.pt = g.ticks | 0; e.orderGoal = [p[0], p[1], p[2], (o.x - p[0]) || 0.01, (o.z - p[2]) || 0.01]; }
const arrived = (g, o, e) => !e.orderGoal || at(e, e.orderGoal) || (g.ticks | 0) - o.pt > ORD.walkT;
function mote(g, o, e, good) { const p = e?.pos || { x: o.x + 0.5, y: o.y + 1, z: o.z + 0.5 }; g.particles?.glints?.(p.x, p.y + 2, p.z, good ? 0xe8c040 : 0x8a8a8a, good ? 5 : 2); }
function want(g, o, e, why) { o.why = why; o.ph = 'rest'; o.pt = (g.ticks | 0) + ORD.rest * 4; if (e) e.orderGoal = null; mote(g, o, e, false); }
function note(o, made, g) {
  let food = 0;
  for (const id in made) { o.made[id] = (o.made[id] || 0) + made[id]; food += foodOf(+id) * made[id]; notProduced(+id, made[id]); }
  o.cycles++; o.why = null;
  const t = g.ticks | 0;
  if (o.cs) { const dt = t - o.cs; o.cyc = o.cyc ? Math.round(o.cyc * 0.7 + dt * 0.3) : dt; o.food = +(o.food * 0.7 + 0.3 * food * 1000 / Math.max(200, dt)).toFixed(3); }
  o.cs = t;
}
const stand = (o, p) => [p.x, p.y, p.z];
const beside = (c) => [c.x, c.y, c.z];
// ---------- the marker: a banner of the realm beside the post ----------
export const MARK_BANNER = { base: 'purple', layers: [['rune', 'yellow']] };
export function markOrder(g, o) {
  if (o.k === 'build') return null;   // a banner would stand in the builder's way
  const w = g.world; if (!w || B.decor_anchor_0 === undefined || B.banner === undefined || o.mark) return null;
  const air = (x, y, z) => w.get(x, y, z) === 0, ground = (x, y, z) => { const d = BLOCKS[w.get(x, y, z)]; return !!d?.solid && !d.liquid; };
  for (const dy of [0, 1]) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const x = o.x + dx, y = o.y + dy, z = o.z + dz;
    if (!air(x, y, z) || !air(x, y + 1, z) || !ground(x, y - 1, z)) continue;
    const k = dkey(w.dim | 0, x, y, z); if (DECOR.has(k)) continue;
    w.set(x, y, z, B.decor_anchor_0 + 4);
    DECOR.set(k, { kind: 'banner', a: 4, yaw: Math.atan2(-dx, -dz), item: B.banner, banner: { base: MARK_BANNER.base, layers: MARK_BANNER.layers.map(l => l.slice()) }, town: 'order:' + o.id });
    o.mark = [x, y, z];
    return o.mark;
  }
  return null;
}
export function unmarkOrder(g, o) {
  if (!o.mark || !g.world) return;
  const [x, y, z] = o.mark, k = dkey(o.dim | 0, x, y, z), rec = DECOR.get(k);
  if (rec?.town === 'order:' + o.id) { DECOR.delete(k); markDirty(k); if ((g.world.dim | 0) === (o.dim | 0) && BLOCKS[g.world.get(x, y, z)]?.anchor !== undefined) g.world.set(x, y, z, 0); }
  o.mark = null;
}
// ---------- night: workers sleep ----------
export const isNight = g => folkPhase(g.time ?? 6000) === 'sleep';
function sleepOrder(g, o) {
  if (o.ph === 'night') return;
  const e = workerOf(g, o);
  o.night = { ph: o.ph, goal: e?.orderGoal ? e.orderGoal.slice() : null };
  o.ph = 'night'; if (e) e.orderGoal = null;
}
function wakeOrder(g, o) {
  const n = o.night || {}; o.night = null;
  o.ph = n.ph && n.ph !== 'night' ? n.ph : 'idle'; o.pt = g.ticks | 0;
  const e = workerOf(g, o); if (e && n.goal) e.orderGoal = n.goal;
}
function step(g, o) {
  const t = g.ticks | 0;
  if (ORD.sleep && isNight(g)) return sleepOrder(g, o);
  if (o.ph === 'night') wakeOrder(g, o);
  if (o.ph === 'rest' && t < o.pt) return;
  let e = workerOf(g, o);
  if (!e) { e = hire(g, o); if (!e) { if (o.k === 'build' && !o.toldNobody) { o.toldNobody = true; g.ui?.toast?.(`No villager is near to build your ${o.part}: bring one within ${ORD.hireR} blocks`); } if (t - (o.lastWant || 0) > 1200) { o.lastWant = t; mote(g, o, null, false); } return; } o.ph = 'idle'; }
  if (o.ph === 'rest' || o.ph === 'idle') o.ph = 'start';
  if (t - (o.rt || 0) > ORD.refresh) { o.rt = t; if (g.idle) g.idle(() => refresh(g, o), 'realm-order-' + o.id); else refresh(g, o); }   // (a pass over the block entities and placePower: idle time)
  const ch = chestsOf(g, o), w = g.world;
  switch (o.k) {
    case 'cook': return cookStep(g, o, e, ch, w, t);
    case 'feast': return feastStep(g, o, e, ch, w, t);
    case 'farm': return farmStep(g, o, e, ch, w, t);
    case 'move': return moveStep(g, o, e, t);
    case 'trade': return tradeStep(g, o, e, ch, t);
    case 'build': return buildStep(g, o, e, ch);
  }
}
function carryTo(g, o, e, chests) {
  const made = {};
  o.carry = o.carry.filter(s => { const n = putInto(chests, s); if (n) made[s.id] = (made[s.id] || 0) + n; s.n -= n; return s.n > 0; });
  return made;
}
function cookStep(g, o, e, ch, w, t) {
  const pot = [o.x, o.y, o.z], kind = BLOCKS[w.get(o.x, o.y, o.z)]?.potKind;
  if (!kind) return;
  if (o.ph === 'start') { if (!ch.length) return want(g, o, e, 'chest'); goTo(g, o, e, beside(ch[0]), 'fetch'); return; }
  if (!arrived(g, o, e)) return;
  const be = g.blockEntity?.(o.x, o.y, o.z, 'kitchen_pot'); if (!be) return;
  if (o.ph === 'fetch') {
    if (be.cooked) { goTo(g, o, e, pot, 'serve'); return; }
    if (hasIngredients(be)) return want(g, o, e, 'busy');          // someone else's pot on the fire
    if (!(heatOfBlock(w.get(o.x, o.y - 1, o.z)) > 0)) return want(g, o, e, 'fire');
    const pick = recipeTake(countIn(ch), kind); if (!pick) return want(g, o, e, 'pantry');
    o.carry = pick.take.flatMap(([id, n]) => takeFrom(ch, id, n));
    goTo(g, o, e, pot, 'load'); return;
  }
  if (o.ph === 'load') {
    if (hasIngredients(be) || be.cooked) { for (const s of o.carry) putInto(ch, s); o.carry = []; return want(g, o, e, 'busy'); }
    let i = 0; for (const s of o.carry) { while (i < ING_SLOTS && be.slots[i]) i++; if (i >= ING_SLOTS) break; be.slots[i++] = s; }
    o.carry = [];
    while (be.water < ORD.water && addWater(be, kind)) { /* drawn from the well */ }
    stir(be, t); be.stirs = Math.max(be.stirs, 3);
    g.audio?.play?.('splash'); o.ph = 'cook'; o.pt = t; return;
  }
  if (o.ph === 'cook') {
    if (t - o.pt > ORD.waitT) return want(g, o, e, 'fire');
    if (!be.cooked) { if (Math.random() < 0.2) { stir(be, t); e.attackAnim = 6; } return; }
    o.ph = 'serve';
  }
  if (o.ph === 'serve') {
    const need = containerFor(be);
    while (be.cooked) {
      let bowl = null;
      if (need !== null) { const b = takeFrom(ch, need, 1); if (!b.length) break; bowl = b[0]; }
      const st = serve(be, bowl); if (!st) { if (bowl) putInto(ch, bowl); break; }
      o.carry.push(st);
    }
    if (!o.carry.length) return want(g, o, e, 'bowls');
    goTo(g, o, e, beside(ch[0] || o), 'store'); return;
  }
  if (o.ph === 'store') { const made = carryTo(g, o, e, ch); if (Object.keys(made).length) { note(o, made, g); mote(g, o, e, true); g.audio?.play?.('pop'); } o.ph = 'rest'; o.pt = t + ORD.rest; e.orderGoal = null; }
}
// a free table top near the order for a feast (air over a solid block, never in a wall), or null
function tableSpot(g, o) {
  const w = g.world; let standing = 0, spot = null;
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) for (let dy = -1; dy <= 1; dy++) {
    const x = o.x + dx, y = o.y + dy, z = o.z + dz, id = w.get(x, y, z);
    if (BLOCKS[id]?.feast !== undefined) { standing++; continue; }
    if (spot || id !== 0) continue;
    const below = w.get(x, y - 1, z), d = BLOCKS[below];
    if (d && d.solid && !d.potKind && !d.liquid && !chestBlock(below) && w.get(x, y + 1, z) === 0 && (dx || dz)) spot = [x, y, z];
  }
  return { spot, standing };
}
function feastStep(g, o, e, ch, w, t) {
  if (o.ph === 'start') { if (!ch.length) return want(g, o, e, 'chest'); goTo(g, o, e, beside(ch[0]), 'fetch'); return; }
  if (!arrived(g, o, e)) return;
  if (o.ph === 'fetch') {
    if (tableSpot(g, o).standing >= ORD.feastMax) return want(g, o, e, 'full');
    const pick = feastTake(countIn(ch)); if (!pick) return want(g, o, e, 'pantry');
    for (const [id, n] of pick.take) takeFrom(ch, id, n);
    o.fi = pick.fi; goTo(g, o, e, [o.x, o.y, o.z], 'make'); return;
  }
  if (o.ph === 'make') { if (!o.mk) o.mk = t; if (t - o.mk < ORD.feastT / (o.str || 1)) { if (Math.random() < 0.25) e.attackAnim = 6; return; } o.mk = 0;
    const id = feastBase(o.fi), { spot } = tableSpot(g, o), made = {};
    if (spot && BLOCKS[id]) { w.set(spot[0], spot[1], spot[2], id); made[id] = 1; g.particles?.glints?.(spot[0] + 0.5, spot[1] + 0.6, spot[2] + 0.5, 0xe8c040, 10); g.audio?.play?.('pop'); note(o, made, g); o.ph = 'rest'; o.pt = t + ORD.rest; e.orderGoal = null; return; }
    o.carry = [{ id, n: 1 }]; goTo(g, o, e, beside(ch[0] || o), 'store'); return;
  }
  if (o.ph === 'store') { const made = carryTo(g, o, e, ch); if (Object.keys(made).length) { note(o, made, g); mote(g, o, e, true); } o.ph = 'rest'; o.pt = t + ORD.rest; e.orderGoal = null; }
}
// the next cell of the field that wants work: a ripe crop, or bare farmland when there are seeds
function fieldWork(g, o, haveSeed) {
  const w = g.world; let best = null, bd = Infinity;
  for (const [x, y, z] of fieldCells(g, o)) {
    const up = w.get(x, y + 1, z), c = cropStage(up);
    const job = c?.ripe ? 'reap' : up === 0 && haveSeed ? 'sow' : null; if (!job) continue;
    const d = Math.hypot(x - o.x, z - o.z); if (d < bd) { bd = d; best = { job, at: [x, y + 1, z], kind: c?.kind }; }
  }
  return best;
}
function farmStep(g, o, e, ch, w, t) {
  const seedIn = () => { for (const k of Object.keys(SEED)) { const id = B[SEED[k]]; if (id !== undefined && (countIn(ch).get(id) || 0) > 0) return k; } return null; };
  const carrySeed = () => o.carry.find(s => Object.entries(SEED).some(([, n]) => B[n] === s.id));
  if (o.ph === 'start' || o.ph === 'field') {
    if (o.carry.reduce((a, s) => a + s.n, 0) >= ORD.carry) { goTo(g, o, e, beside(ch[0] || o), 'store'); return; }
    const job = fieldWork(g, o, !!carrySeed() || !!seedIn());
    if (!job) { if (o.carry.length && ch.length) { goTo(g, o, e, beside(ch[0]), 'store'); return; } return want(g, o, e, o.cells ? 'growing' : 'field'); }
    o.job = job; goTo(g, o, e, [job.at[0], job.at[1], job.at[2]], 'tend'); return;
  }
  if (!arrived(g, o, e)) return;
  if (o.ph === 'tend') {
    const j = o.job, [x, y, z] = j.at, up = w.get(x, y, z);
    if (j.job === 'reap') { const c = cropStage(up); if (c?.ripe) {
      for (const [n, k] of yieldOf(c.kind)) if (B[n] !== undefined) o.carry.push({ id: B[n], n: k });
      w.set(x, y, z, B[c.kind + '_0'] ?? 0); e.attackAnim = 6; g.audio?.play?.('break'); g.particles?.burst?.(x + 0.5, y + 0.4, z + 0.5, 0xc8b040, 4, 0.04);
    } }
    else if (j.job === 'sow' && up === 0) {
      let s = carrySeed();
      if (!s) { const k = seedIn(); if (k) { const got = takeFrom(ch, B[SEED[k]], 8); o.carry.push(...got); s = carrySeed(); } }
      if (s) { const kind = Object.keys(SEED).find(k => B[SEED[k]] === s.id); const crop = B[kind + '_0']; if (crop !== undefined) { w.set(x, y, z, crop); s.n--; if (s.n <= 0) o.carry.splice(o.carry.indexOf(s), 1); e.attackAnim = 6; } }
    }
    o.ph = 'field'; return;
  }
  if (o.ph === 'store') { const made = carryTo(g, o, e, ch); if (Object.keys(made).length) { note(o, made, g); mote(g, o, e, true); } else if (o.carry.length) return want(g, o, e, 'full'); o.ph = 'rest'; o.pt = t + ORD.rest; e.orderGoal = null; }
}
function moveStep(g, o, e, t) {
  const src = chestRec(g, o.src), dst = chestRec(g, o.dst);
  if (!src || !dst) { if (t - (o.rt || 0) > 100) refresh(g, o); return want(g, o, e, 'chest'); }
  if (o.ph === 'start') { goTo(g, o, e, beside(src), 'fetch'); return; }
  if (!arrived(g, o, e)) return;
  if (o.ph === 'fetch') {
    const f = o.items ? new Set(o.items) : null, st = src.items.find(s => s && s.n > 0 && !s.ench && (!f || f.has(s.id)));
    if (!st) return want(g, o, e, 'empty');
    o.carry = takeFrom([src], st.id, Math.min(ORD.carry, st.n)); goTo(g, o, e, beside(dst), 'store'); return;
  }
  if (o.ph === 'store') {
    const made = carryTo(g, o, e, [dst]);
    if (o.carry.length) { for (const s of o.carry) putInto([src], s); o.carry = []; }   // full: what did not fit goes back
    if (Object.keys(made).length) { note(o, made, g); mote(g, o, e, true); o.ph = 'start'; } else want(g, o, e, 'full');
  }
}
// the settlement of the world model a trader walks to, and its market: goods in, emeralds out
function marketOf(o) { const W = R.W; if (!W) return -1; return nearest(W.S, W.G, o.x, o.z, 1600, i => !(W.S.flags[i] & FLAG.evil) && W.S.owner[i] < 0); }
function sellAt(i) {
  return (id, n, pay) => { const W = R.W; if (!W || !(i >= 0)) return pay; const S = W.S, p = Math.min(pay, Math.floor(S.emerald[i])); if (p < 1) return 0; S.emerald[i] -= p; const f = foodOf(id); if (f > 0) S.food[i] += f * n; else S.goods[i] += n / 8; return p; };
}
function tradeStep(g, o, e, ch, t) {
  if (o.ph === 'start') { if (!ch.length) return want(g, o, e, 'chest'); goTo(g, o, e, beside(ch[0]), 'fetch'); return; }
  if (!arrived(g, o, e)) return;
  if (o.ph === 'fetch') {
    const lot = ch.flatMap(c => c.items).find(s => s && s.n > 0 && !s.ench && s.id !== B.lumen_shard && valueOf(s.id) > 0); if (!lot) return want(g, o, e, 'empty');
    o.carry = takeFrom(ch, lot.id, Math.min(ORD.tradeLot, lot.n));
    const i = marketOf(o), W = R.W; let away = [o.x + 14, o.y, o.z];
    if (i >= 0 && W) { const dx = W.S.x[i] - o.x, dz = W.S.z[i] - o.z, d = Math.hypot(dx, dz) || 1; away = [Math.round(o.x + dx / d * 16), o.y, Math.round(o.z + dz / d * 16)]; }
    o.mk = t; goTo(g, o, e, away, 'market'); return;
  }
  if (o.ph === 'market') {
    if (t - o.mk < ORD.tradeT) return;
    const i = marketOf(o), sell = sellAt(i); let got = 0;
    for (const s of o.carry) { const v = s.n * valueOf(s.id) + (o.frac || 0), pay = Math.floor(v); const p = sell(s.id, s.n, pay); if (p >= 1) { got += p; o.frac = v - pay; s.n = 0; } }
    o.carry = o.carry.filter(s => s.n > 0);
    if (got) o.carry.push({ id: B.lumen_shard, n: got });
    goTo(g, o, e, beside(ch[0] || o), 'store'); return;
  }
  if (o.ph === 'store') { const made = carryTo(g, o, e, ch); if (Object.keys(made).length) { note(o, made, g); mote(g, o, e, true); } o.ph = 'rest'; o.pt = t + ORD.rest; e.orderGoal = null; }
}

// home again: each order catches up the hours it stood unwatched, cycle by cycle, with what the chests hold
export function catchUpOrder(g, o, hours) {
  if (o.k === 'build') return {};   // a builder works only while the place is there to build on
  const ch = chestsOf(g, o); if (!ch.length || !(hours > 0)) return {};
  const made = {};
  const add = m => { for (const id in m) made[id] = (made[id] || 0) + m[id]; };
  if (o.k === 'farm') {
    const kinds = []; for (const [x, y, z] of fieldCells(g, o)) { const c = cropStage(g.world.get(x, y + 1, z)); if (c) kinds.push(c.kind); }
    add(farmAway(o, { chests: ch, field: kinds }, hours));
  } else {
    const env = { chests: o.k === 'move' ? ch.slice(0, 1) : ch, out: o.k === 'move' ? [chestRec(g, o.dst)].filter(Boolean) : ch, heat: heatOfBlock(g.world.get(o.x, o.y - 1, o.z)), pot: BLOCKS[g.world.get(o.x, o.y, o.z)]?.potKind || 'metal', sell: sellAt(marketOf(o)) };
    if (o.k === 'move' && !env.out.length) return {};
    for (let n = cyclesFor(o, hours); n > 0; n--) { const m = cycleOnce(o, env); if (!m) break; add(m); }
  }
  for (const id in made) { o.made[id] = (o.made[id] || 0) + made[id]; notProduced(+id, made[id]); }
  return made;
}

// ---------- handing an order to a villager ----------
// -> true when the order was taken as a standing order (or an oath to your army); false: talk.js carries it as a post
export function orderByHand(g, e, st) {
  const o = sealedOf(st); if (!o || !e?.folk) return false;
  const k = orderKind(o.text); if (!k || k === 'build') return false;   // a house part is asked for at the house
  if (k !== 'follow' && (o.kind === 'law_book' || o.verbs?.length)) return false;    // a law, or a writ's deeds: carried to the settlement as before
  if (k === 'follow') {
    const r = recruit(g, e, Math.random, { paid: true, extra: Math.round(4 * (o.a || 0)) });
    if (r !== 'ok') return false;
    g.player.consumeHeld?.(1); g.audio?.play?.('bell'); return true;
  }
  const w = g.world, x0 = Math.floor(e.pos.x), y0 = Math.floor(e.pos.y), z0 = Math.floor(e.pos.z);
  let best = null, bd = Infinity;
  const want = k === 'cook' || k === 'feast' ? id => !!BLOCKS[id]?.potKind : k === 'farm' ? isFarmland : chestBlock;
  for (let dx = -ORD.farR; dx <= ORD.farR; dx++) for (let dz = -ORD.farR; dz <= ORD.farR; dz++) {
    const d = Math.hypot(dx, dz); if (d >= bd) continue;
    for (let dy = -3; dy <= 3; dy++) if (want(w.get(x0 + dx, y0 + dy, z0 + dz))) { best = { x: x0 + dx, y: y0 + dy, z: z0 + dz }; bd = d; break; }
  }
  if (!best) return false;
  const rec = postOrder(g, { ...o, text: o.text || k }, best); if (!rec) return false;
  rec.fid = e.folk.fid ?? null;
  release(workerOf(g, rec)); e.orderId = rec.id;
  g.player.consumeHeld?.(1);
  g.particles?.runes?.(e.pos.x, e.pos.y + 2, e.pos.z, 0xe8c040, 6, 0.6, 1); g.audio?.play?.('page');
  return true;
}
// posting at a block (items.js asks: a sealed thing used on anything but a lectern)
function postAt(g, hit, st) {
  const o = sealedOf(st); if (!o || !hit) return false;
  const id = g.world.get(hit.x, hit.y, hit.z);
  if (BLOCKS[id]?.potKind && !g.player?.sneak) return false;      // (a pot's own use comes first unless you sneak)
  const rec = postOrder(g, o, hit); if (!rec) return false;
  g.player.consumeHeld?.(1);
  g.particles?.runes?.(hit.x + 0.5, hit.y + 1.2, hit.z + 0.5, 0xe8c040, 6, 0.6, 1); g.audio?.play?.('page');
  g.events?.emit?.('realm', 'order', { id: rec.id, k: rec.k, x: rec.x, y: rec.y, z: rec.z });
  return true;
}
R.postOrder = postAt;

// ---------- the system ----------
export function tickOrders(g) {
  const p = g.player, t = g.ticks | 0, dim = g.world?.dim | 0, h = hourOf(g);
  if (!p?.pos || !g.world) return;
  wrapAI();
  for (const o of O.list.slice()) {
    const d = o.dim === dim ? Math.hypot(p.pos.x - o.x, p.pos.z - o.z) : Infinity;
    const near = d < ORD.nearR && g.world.loadedAt?.(o.x, o.z) !== false && g.world.get(o.x, o.y, o.z) >= 0;
    if (!near) { if (o.away == null) { o.away = h; release(workerOf(g, o)); o.ph = 'idle'; } continue; }
    if (!stillThere(g, o)) { release(workerOf(g, o)); unmarkOrder(g, o); O.list.splice(O.list.indexOf(o), 1); g.events?.emit?.('realm', 'orderEnd', { id: o.id, k: o.k }); continue; }
    if (!o.mark && t - (o.markT || 0) > 1200) { o.markT = t; markOrder(g, o); }   // (an order from before round 4, or a post with no room yet)
    if (o.away != null) { const hours = h - o.away; o.away = null; const got = catchUpOrder(g, o, hours); if (Object.keys(got).length) g.events?.emit?.('realm', 'orderAway', { id: o.id, k: o.k, got, hours: Math.round(hours) }); }
    try { step(g, o); } catch (err) { console.error(err); }
  }
}
// every model hour: what the orders cook and grow feeds your settlement (the base's) in the world model
onRealm((kind) => {
  if (kind !== 'hour' || !R.W || !O.list.length) return;
  const W = R.W;
  for (const o of O.list) { if (!(o.food > 0) || o.dim !== 0) continue; const i = nearest(W.S, W.G, o.x, o.z, 400, j => !(W.S.flags[j] & FLAG.evil)); if (i >= 0) W.S.food[i] += o.food; }
});
export const ordersSystem = system({
  name: 'realm_orders',
  tick(g) { if ((g.ticks | 0) % ORD.every === 0 && O.list.length) tickOrders(g); },
  save() { return { v: 1, uid: O.uid, list: O.list.map(o => ({ ...o, carry: o.carry.slice(0, 8) })) }; },
  load(o) { resetOrders(); if (o?.v === 1 && Array.isArray(o.list)) { O.list = o.list.map(q => ({ ...q, ph: 'idle', away: q.away ?? null })); O.uid = Math.max(1, o.uid | 0); } },
});
export { wkOf };
