// Your own village, how you treat its people, your fame, and the gate of the dark (Leif 2026-11-29, verbatim in the
// README "Idea pool addition: power from what you build"): "The warlords should start once I have my first 50 villagers
// in my own village I control / 50 workers. Not before, because you need to be able to be unbothered and play the game
// of Minecraft normally first." ... "If you lock up your villagers you're considered evil, but they still work for you
// ... The good path is to let them be free ... and then you attract so many more ... the best talent and philosophers
// to your library and art exhibitions." ... "In the beginning, when you steal other villagers' beds, they don't care or
// know who you are yet; they just think you're weird and wake you up." And: "All paintings attract philosophers and
// writers and villagers ... You always attract by your deeds and rumours and experience. The more experience points you
// gain, the more people know about you ... Experience is power too."
//
//   base       homeBase(g) of the powered-builds package (SERVICES.homeBase, src/works/index.js): the richest bed you
//              have slept in (player.pot.base); without it, the bed you sleep in (classic respawn point). The kingdom
//              grows from here (the model's ctx.home), never from a button.
//   power      placePower(g, x, y, z, r) of the same package (SERVICES.placePower, src/works/place.js) -> { power,
//              polarity, wealth, art, comfort, food, shelves, dark ... }
//              (everything you built simply adds up: paintings, gold, books, food, no combinations); until it exists a
//              cheap budgeted scan of the base (basePowerScan) gives the same fields.
//   village    the villagers gathered at your base count as yours: the base's own hamlet (villagers/index.js
//              homeSettlement), bells you set down and any pledged settlement within HOME.villageR of the base.
//   treatment  one villager at a time (idle, budgeted, no allocation): a flood fill over the cells a villager can
//              walk (oak doors open, iron doors and fences do not) from where they stand; a small closed pen is
//              "locked" (enclosed), reaching HOME.escapeR blocks or a big walled town is "free". The share of locked
//              villagers is your path: evil (they still work, farm and breed, but fear spreads, fewer come and no
//              talent), good (free: many more come, the best talent and philosophers), mixed.
//   fame       lifetime experience earned (not the current level: spent levels still made you known) plus deeds and
//              rumours (standing's world record): known-ness everywhere (standing.js reads xpFame).
//   attraction arrivals per day = fame + your base's placePower (art, food, wealth, library, comfort), saturating, by
//              path, slower as the village fills; they walk in from the road when you are home (pending while away).
//   gate       50 of your own villagers wake the dark (war.js awaken): lore and a far omen first, the first warlord
//              WAR.awakeLagH later. Before that, nothing of the war reaches your region.
//   beds       a bed a villager has claimed: sleep in it before they respect you and you are woken (they think you are
//              weird); once they respect your power they let you, and nobody touches the bed you sleep in.
// Pure parts are exported for node tests; the live parts run from src/realm/index.js.
import { SERVICES } from '../registry.js';
import { BLOCKS } from '../blocks.js';
import { shelfLike } from '../shelflook.js';
import { standable, folkEntity, setProfession } from '../mobs/folk.js';
import { xpFame } from './standing.js';
export { xpFame };

export const HOME = {
  gate: 50,                 // your own villagers that wake the dark
  villageR: 96,             // blocks from the base that count as your village
  escapeR: 14,              // a villager who can walk this far from where they stand is free
  fillBudget: 900,          // cells a flood fill may visit (more: a big walled town, free enough; ~0.5 ms)
  fillEvery: 160,           // ticks between two villagers' fills
  countEvery: 200,          // ticks between two counts of the village
  scanEvery: 2400,          // ticks between two fallback scans of the base
  evilShare: 0.5, goodShare: 0.15,
  arriveCap: 8,             // arrivals waiting while you are away
  arriveGap: 500,           // ticks between two arrivals walking in
  respect: 0.45, power: 0.35,   // a villager lets you have the bed at this respect, or at this power with some respect
  omenAt: 30,               // from this many villagers, a far omen now and then (the dark stirs, far away)
};
const cl = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const sat = (x, half) => 1 - Math.exp(-Math.max(0, x) / half);

// ---------- pure: the gate, the path, fame, attraction, beds ----------
// -> the hour the dark woke (latched: once awake it stays awake), or null while latent
export function warlordGate(count, awakeAt, hour, gate = HOME.gate) {
  if (awakeAt != null) return awakeAt;
  return count >= gate ? hour : null;
}
export function treatmentOf(locked, tested) {
  if (!(tested > 0)) return { share: 0, path: 'unknown' };
  const share = locked / tested;
  return { share, path: share >= HOME.evilShare ? 'evil' : share <= HOME.goodShare ? 'good' : 'mixed' };
}
export function fameOf({ xpEarned = 0, known = 0 } = {}) { return 1 - (1 - cl(known)) * (1 - xpFame(xpEarned)); }
// arrivals per game day and who they are. Every input 0..1 except count (villagers already yours) and freeShare.
// Everything adds up (no combinations); each term saturates; the good path draws far more and the best talent.
export function attraction({ fame = 0, power = 0, art = 0, food = 0, wealth = 0, library = 0, comfort = 0, share = 0, path = 'unknown', count = 0 } = {}) {
  const pull = 0.9 * fame + 0.7 * power + 0.8 * art + 0.7 * food + 0.5 * wealth + 0.6 * library + 0.4 * comfort;
  const freeMul = path === 'evil' ? 0.35 : path === 'mixed' ? 0.7 : 1;
  const fill = 1 / (1 + count / 70);                       // the fuller the village, the slower it fills
  const perDay = +(0.25 + 4.2 * sat(pull, 1.6) * freeMul * fill).toFixed(4);
  const talent = path === 'evil' ? 0 : +cl((0.6 * art + 0.6 * library + 0.3 * fame) * (1 - share) * 0.6).toFixed(4);
  return { perDay, talent, pull: +pull.toFixed(4) };
}
// sleeping in a bed: 'sleep' (yours, nobody's, or they let you) or 'woken' (theirs, and they do not know you yet)
export function bedVerdict({ owner = false, respect = 0, power = 0, own = false } = {}) {
  if (!owner || own) return 'sleep';
  if (respect >= HOME.respect || (power >= HOME.power && respect >= 0.2)) return 'sleep';
  return 'woken';
}

// ---------- pure: is a villager enclosed? (no allocation: one scratch table reused) ----------
const FS = { keys: new Int32Array(8192), gen: new Uint16Array(8192), g: 1, q: new Int32Array(HOME.fillBudget * 4) };
const pack = (dx, dy, dz) => ((dx + 512) & 1023) | (((dz + 512) & 1023) << 10) | (((dy + 256) & 511) << 20);
function seen(k) {
  const K = FS.keys, G = FS.gen, m = K.length - 1;
  let h = Math.imul(k, 0x9e3779b1) >>> 19 & m;
  for (;;) {
    if (G[h] !== FS.g) { G[h] = FS.g; K[h] = k; return false; }
    if (K[h] === k) return true;
    h = (h + 1) & m;
  }
}
// get(x, y, z) -> block id (-1 unloaded). -> true (enclosed), false (free) or null (not loaded: cannot tell)
export function enclosed(get, x0, y0, z0, { escapeR = HOME.escapeR, budget = HOME.fillBudget } = {}) {
  if (++FS.g > 65000) { FS.g = 1; FS.gen.fill(0); }
  // stand where they stand (a villager in a bed lies a little high; a fall of one block is fine)
  if (!standable(get, x0, y0, z0)) { if (standable(get, x0, y0 + 1, z0)) y0++; else if (standable(get, x0, y0 - 1, z0)) y0--; }
  const q = FS.q; let head = 0, tail = 0, n = 0;
  q[tail++] = 0; q[tail++] = 0; q[tail++] = 0; seen(pack(0, 0, 0));
  const R2 = escapeR * escapeR;
  while (head < tail) {
    const dx = q[head++], dy = q[head++], dz = q[head++];
    if (++n > budget) return false;                            // a big walled place: free enough to come and go
    if (dx * dx + dz * dz >= R2) return false;                 // out and away
    for (let s = 0; s < 4; s++) {
      const nx = dx + (s === 0 ? 1 : s === 1 ? -1 : 0), nz = dz + (s === 2 ? 1 : s === 3 ? -1 : 0);
      for (let sy = -1; sy <= 1; sy++) {
        const ny = dy + sy, k = pack(nx, ny, nz);
        if (seen(k)) continue;
        const wx = x0 + nx, wy = y0 + ny, wz = z0 + nz;
        if (get(wx, wy, wz) < 0) return null;
        if (!standable(get, wx, wy, wz)) continue;
        if (sy === 1 && get(x0 + dx, y0 + dy + 2, z0 + dz) > 0 && BLOCKS[get(x0 + dx, y0 + dy + 2, z0 + dz)]?.solid) continue;   // no head room to step up
        if (tail + 3 > q.length) return false;
        q[tail++] = nx; q[tail++] = ny; q[tail++] = nz;
        break;                                                  // one height per column step
      }
    }
  }
  return true;
}

// ---------- the adapter to the powered-builds package (src/works) ----------
let WORKS = null;
import('../works/index.js').then(m => { WORKS = m; }).catch(() => {});
const fnOf = name => { const s = SERVICES[name] || SERVICES.works?.[name]; if (typeof s === 'function') return s; const m = WORKS?.[name]; return typeof m === 'function' ? m : null; };
const asXYZ = o => Array.isArray(o) ? (o.length >= 3 && o.every(Number.isFinite) ? [o[0], o[1], o[2]] : null)
  : o && Number.isFinite(o.x) ? [o.x, o.y ?? 64, o.z] : o?.bed ? asXYZ(o.bed) : o?.at ? asXYZ(o.at) : null;
// -> { x, y, z, bed: [x, y, z] | null, from: 'works' | 'bed' | 'home' } or null
export function baseOf(g) {
  const hb = fnOf('homeBase');
  if (hb) { try { const o = hb(g), at = asXYZ(o); if (at && (o.dim | 0) === 0) return { x: at[0], y: at[1], z: at[2], bed: asXYZ(o?.bed) || at, room: o, from: 'works' }; } catch (e) { /* the package is still being built */ } }
  if ((g.world?.dim | 0) !== 0) return null;
  const b = g.player?.spawn?.bed;
  if (Array.isArray(b)) return { x: b[0], y: b[1], z: b[2], bed: b.slice(), from: 'bed' };
  const h = g.meta?.homes?.[0];
  if (h?.bed) return { x: h.bed[0], y: h.bed[1], z: h.bed[2], bed: h.bed.slice(), from: 'home' };
  return null;
}
// what a base is worth: placePower of the package when it speaks the new contract (g, x, y, z, r); else the scan
export function powerOf(g, base, cache) {
  const pp = fnOf('placePower');
  if (pp && pp.length !== 1) {
    try { const o = pp(g, base.x, base.y, base.z, 8); if (o && typeof o === 'object') return normPower(o); if (Number.isFinite(o)) return normPower({ power: o }); } catch (e) { /* fall back */ }
  }
  return cache || ZERO;
}
const ZERO = Object.freeze({ power: 0, polarity: 0, wealth: 0, art: 0, comfort: 0, food: 0, library: 0, from: 'none' });
const normPower = o => ({ power: cl(+o.power || 0), polarity: Math.max(-1, Math.min(1, +o.polarity || 0)), wealth: cl(+o.wealth || 0), art: cl(+o.art || 0), comfort: cl(+o.comfort || 0), food: cl(+(o.food ?? o.comfort * 0.5) || 0), library: cl(+(o.library ?? o.shelves ?? 0) || 0), dark: cl(+o.dark || 0), from: 'works' });
// the fallback: a budgeted scan of the base's box, block names to the five things people come for
const KIND_OF = new Map();
function kindOf(id) {
  let k = KIND_OF.get(id); if (k !== undefined) return k;
  const n = shelfLike(BLOCKS[id]?.name || '');
  k = /^(gold|skycrystal|lumen|diamond|emerald|iron)_block$|^amethyst|crystal_block|^beacon$/.test(n) ? 1
    : /^decor_anchor|painting|banner|^flower_pot|_carpet$|glazed|^candle|statue|^item_frame/.test(n) ? 2
    : /^bookshelf$|^lectern$|^enchanting_table$|^arcane_table$|^chiseled_bookshelf/.test(n) ? 3
    : /^hay|farmland|^(wheat|carrots|potatoes|beetroot)_[4-7]$|^kitchen|^smoker|^barrel$|^composter/.test(n) ? 4
    : BLOCKS[id]?.bed || /_wool$|^campfire$|fireplace|lantern|^chest$/.test(n) ? 5 : 0;
  KIND_OF.set(id, k); return k;
}
export function basePowerScan(get, x0, y0, z0, r = 12, decorCount = 0) {
  const c = [0, 0, 0, 0, 0, 0];
  for (let dy = -4; dy <= 8; dy++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) { const id = get(x0 + dx, y0 + dy, z0 + dz); if (id > 0) c[kindOf(id)]++; }
  const wealth = sat(c[1], 12), art = sat(c[2] + 2 * decorCount, 10), library = sat(c[3], 14), food = sat(c[4], 40), comfort = sat(c[5], 10);
  const power = 1 - (1 - wealth * 0.5) * (1 - art * 0.4) * (1 - library * 0.4) * (1 - food * 0.2) * (1 - comfort * 0.2);
  return { power: +power.toFixed(4), polarity: 0, wealth: +wealth.toFixed(4), art: +art.toFixed(4), comfort: +comfort.toFixed(4), food: +food.toFixed(4), library: +library.toFixed(4), from: 'scan' };
}

// ---------- live: the village at your base, its people, fame, the gate ----------
import { R } from './state.js';
import { deed, bucket, pkeyOf, standing } from './standing.js';
import { awaken } from './war.js';
import { makeWarlord } from './warlords.js';
import { baseline } from '../magic/power.js';
import { hash3 } from '../noise.js';
import { tickEstates } from './estate.js';
import { nearest, FLAG } from './model.js';
let VILL = null;
import('../villagers/index.js').then(m => { VILL = m; }).catch(() => {});

// one live record (not saved: rebuilt in a few seconds; what must persist lives in standing's bucket B.home)
export const HS = { base: null, count: 0, sids: [], power: ZERO, scan: null, scanAt: -1e9, fillI: 0, fillAt: 0, locked: 0, tested: 0, path: 'unknown', share: 0,
  lastXp: null, arriveAt: 0, omenAt: -1e9, installed: new WeakSet() };
export function resetHome() { Object.assign(HS, { base: null, count: 0, sids: [], power: ZERO, scan: null, scanAt: -1e9, fillI: 0, fillAt: 0, locked: 0, tested: 0, path: 'unknown', share: 0, lastXp: null, arriveAt: 0, omenAt: -1e9 }); }
const totalXp = p => { const L = p?.level | 0; let t = 0; for (let l = 0; l < L; l++) t += l < 16 ? 2 * l + 7 : l < 31 ? 5 * l - 38 : 9 * l - 158; return t + (p?.xp || 0); };
// persistent part of your home, per player (saved with standing)
export const homeRec = (g, B = bucket(g)) => (B.home ||= { xp: 0, day: -1, pending: 0, arrived: 0, talent: 0, peak: 0, path: 'unknown' });
export function xpEarned(g) {
  const H = homeRec(g), pot = g.player?.pot;
  return Math.max(H.xp || 0, (pot?.by?.xp || 0) / 0.5);
}
export function fameNow(g) { const w = standing(g, 'world'); return fameOf({ xpEarned: xpEarned(g), known: w.known }); }

// is this folk settlement yours? (the base's hamlet, a bell you set, a pledged place) and near the base
function isOwn(s, base, key) {
  if (!s?.bell || Math.hypot(s.bell[0] - base.x, s.bell[2] - base.z) > HOME.villageR + (s.vx?.home ? 0 : 16)) return false;
  return !!(s.vx?.home || s.vx?.kind === 'bell' || s.vx?.realm?.[key] || String(s.id).startsWith('ham:'));
}
export function ownVillage(g, base = HS.base) {
  const all = g.folk?.state?.settlements; HS.sids.length = 0;
  if (!base || !all) return 0;
  const key = pkeyOf(g); let n = 0;
  for (const id in all) { const s = all[id]; if (!isOwn(s, base, key)) continue; HS.sids.push(id); for (const v of s.folk) if (v.alive && !v.hidden) n++; }
  return n;
}
// one villager's flood fill (round robin over your village): penned or free
function fillStep(g) {
  const all = g.folk?.state?.settlements; if (!all || !HS.sids.length) return;
  const get = (x, y, z) => g.world.get(x, y, z);
  let k = HS.fillI++;
  for (const id of HS.sids) { const s = all[id]; if (!s) continue; for (const v of s.folk) { if (!v.alive || v.hidden) continue; if (k-- > 0) continue;
    const e = folkEntity(v.fid);
    const at = e && !e.dead ? [Math.floor(e.pos.x), Math.floor(e.pos.y), Math.floor(e.pos.z)] : v.bed ? [v.bed[0], v.bed[1], v.bed[2]] : null;
    if (!at) return;
    const r = enclosed(get, at[0], at[1], at[2]);
    if (r !== null) v.penned = r;
    return;
  } }
  HS.fillI = 0;     // wrapped round: start over
}
function pathOf(g) {
  const all = g.folk?.state?.settlements; let locked = 0, tested = 0;
  for (const id of HS.sids) { const s = all?.[id]; if (!s) continue; for (const v of s.folk) if (v.alive && !v.hidden && v.penned !== undefined) { tested++; if (v.penned) locked++; } }
  HS.locked = locked; HS.tested = tested;
  const t = treatmentOf(locked, tested); HS.path = t.path; HS.share = t.share;
  return t;
}
// the ground a little out from the base, on the side of the world's heart (the road people come by)
function arrivalSpot(g, base) {
  const w = g.world;
  for (let k = 0; k < 8; k++) {
    const a = (g.ticks * 0.618 + k * 0.785) % 6.283, r = 28 + k * 2, x = Math.floor(base.x + Math.cos(a) * r), z = Math.floor(base.z + Math.sin(a) * r);
    if (!w.loadedAt?.(x, z)) continue;
    const y = w.top?.(x, z, Math.min(250, base.y + 30)); if (!(y > 0)) continue;
    const b = BLOCKS[w.get(x, y, z)]; if (!b?.solid || b.liquid) continue;
    if (w.get(x, y + 1, z) !== 0 && BLOCKS[w.get(x, y + 1, z)]?.solid) continue;
    return [x, y, z];
  }
  return null;
}
function arrive(g, base, H) {
  if (!VILL?.homeSettlement || !VILL.spawnSurvivorAt || !base.bed) return false;
  const at = arrivalSpot(g, base); if (!at) return false;
  const s = VILL.homeSettlement(g, base.bed);
  const v = VILL.spawnSurvivorAt(g, at, { sid: s.id, seed: (Math.imul(H.arrived + 1, 2654435761) ^ (g.seed | 0)) >>> 0 });
  if (!v) return false;
  H.arrived++; H.pending--;
  // the best talent comes to a free place with art and books: philosophers and writers to your library
  const a = attraction({ ...HS.power, fame: fameNow(g), share: HS.share, path: HS.path, count: HS.count });
  if (hash3(H.arrived, g.seed | 0, 77, 9311) < a.talent ) {
    const prof = hash3(H.arrived, 3, 5, 7) < 0.6 ? 'librarian' : 'cartographer';
    try { setProfession(v, prof); v.tier = 2; v.xp = 70; v.locked = true; v.talent = prof === 'librarian' ? 'philosopher' : 'writer'; H.talent++; } catch { /* trades missing in a test world */ }
  }
  g.events?.emit?.('realm', 'arrived', { v, talent: v.talent || null, path: HS.path });
  return true;
}
// a far omen while the dark is latent: a horn from where the first warlord will rise
function omen(g, W) {
  const p = g.player?.pos; if (!p) return;
  const l = makeWarlord(W.seed, W.lords.length, W.spawn), dx = l.seat.x - p.x, dz = l.seat.z - p.z, d = Math.hypot(dx, dz) || 1;
  try { g.audio?.sfx?.('raidhorn', { pos: { x: p.x + dx / d * 110, y: p.y + 14, z: p.z + dz / d * 110 }, volume: 0.25 }); } catch {}
  g.events?.emit?.('realm', 'omen', { lord: W.lords.length, x: l.seat.x, z: l.seat.z });
}

// the live step (from src/realm/index.js tick)
export function tickHome(g, W, t = g.ticks | 0) {
  const p = g.player; if (!p) return;
  installBeds(g);
  const H = homeRec(g);
  // lifetime experience: only what is gained counts (spent levels made you no less known)
  if (t % 20 === 0) { const cur = totalXp(p); if (HS.lastXp !== null && cur > HS.lastXp) H.xp = (H.xp || 0) + (cur - HS.lastXp); HS.lastXp = cur; }
  if (t - HS.fillAt >= HOME.fillEvery && HS.sids.length) { HS.fillAt = t; if (g.idle) g.idle(() => fillStep(g), 'realm-fill'); else fillStep(g); }
  if (t % 100 === 50) estates(g, W);
  if (t % HOME.countEvery !== 0) return;
  const base = HS.base = baseOf(g);
  if (!base) { HS.count = 0; return; }
  HS.count = ownVillage(g, base);
  H.peak = Math.max(H.peak || 0, HS.count);
  HS.power = powerOf(g, base, fallbackPower(g, base, t));
  pathOf(g); H.path = HS.path;
  // the gate of the dark
  if (W && W.awakeAt == null) {
    const at = warlordGate(HS.count, W.awakeAt, W.hour);
    if (at != null) { awaken(W, W.hour); R.dirty = true; omen(g, W); g.events?.emit?.('realm', 'awake', { count: HS.count }); }
    else if (HS.count >= HOME.omenAt && t - HS.omenAt > 48000 && g.daylight < 0.3) { HS.omenAt = t; omen(g, W); }
  }
  // your people: once a day, who came and how you are known for how you keep them
  const day = Math.floor(t / 24000);
  if (day !== H.day) {
    const first = H.day < 0; H.day = day;
    if (!first) {
      const a = attraction({ ...HS.power, fame: fameNow(g), share: HS.share, path: HS.path, count: HS.count });
      const n = Math.floor(a.perDay) + (hash3(day, g.seed | 0, 13, 4441) < a.perDay % 1 ? 1 : 0);
      H.pending = Math.min(HOME.arriveCap, (H.pending || 0) + n);
      if (HS.tested >= 2 && HS.path === 'evil') deed(g, 'captor', HS.share, { x: base.x, z: base.z });
      else if (HS.tested >= 2 && HS.path === 'good') deed(g, 'free_hand', 1, { x: base.x, z: base.z });
    }
  }
  // they walk in from the road while you are home, one at a time
  if (H.pending > 0 && p.pos && Math.hypot(p.pos.x - base.x, p.pos.z - base.z) < 128 && t - HS.arriveAt >= HOME.arriveGap && (g.daylight ?? 1) > 0.3) { HS.arriveAt = t; arrive(g, base, H); }
  // nobody touches your bed once they respect you
  guardBed(g, base);
}
// every base you keep produces at its measured rate while you are away (src/realm/estate.js)
function estates(g, W) {
  const B = bucket(g), list = B.estates ||= {}, bases = [];
  if (HS.base) bases.push(HS.base);
  for (const h of g.meta?.homes || []) if (h?.bed && (h.dim | 0) === 0) bases.push({ x: h.bed[0], y: h.bed[1], z: h.bed[2] });
  const near = W ? (x, z) => nearest(W.S, W.G, x, z, 200, i => !(W.S.flags[i] & FLAG.evil)) : null;
  for (const e of tickEstates(g, list, bases, W, near)) { g.events?.emit?.('realm', 'estate', e); try { g.audio?.play?.('click'); } catch {} }
}
function fallbackPower(g, base, t) {
  if (fnOf('placePower')) return HS.scan;
  if (t - HS.scanAt >= HOME.scanEvery) { HS.scanAt = t; const run = () => { HS.scan = basePowerScan((x, y, z) => g.world.get(x, y, z), base.x, base.y, base.z); }; if (g.idle) g.idle(run, 'realm-basescan'); else run(); }
  return HS.scan;
}

// ---------- beds ----------
const bedKey = b => b[0] + ',' + b[1] + ',' + b[2];
function respectIn(g, s) {
  const i = R.links?.get?.(String(s.id));
  const st = standing(g, 's:' + (i !== undefined ? i : s.id));      // unlinked: your fame reaches it before you do
  return st.respect;
}
// the villager whose bed this is (foot), and where they live
export function bedOwner(g, foot) {
  const all = g.folk?.state?.settlements; if (!all) return null;
  const k = bedKey(foot);
  for (const id in all) { const s = all[id]; if (!s?.bell || Math.abs(s.bell[0] - foot[0]) > (s.r || 48) + 16 || Math.abs(s.bell[2] - foot[2]) > (s.r || 48) + 16) continue;
    for (const v of s.folk) if (v.alive && v.bed && bedKey(v.bed) === k) return { v, s }; }
  return null;
}
function guardBed(g, base) {
  const bed = base.bed || g.player?.spawn?.bed; if (!bed) return;
  const all = g.folk?.state?.settlements; if (!all) return;
  const k = bedKey(bed);
  for (const id in all) {
    const s = all[id]; if (!s?.bell || Math.hypot(s.bell[0] - bed[0], s.bell[2] - bed[2]) > (s.r || 48) + 16) continue;
    if (!(s.vx?.home || isOwn(s, base, pkeyOf(g))) && bedVerdict({ owner: true, respect: respectIn(g, s), power: baseline(g.player) }) !== 'sleep') continue;
    s.reserved ||= [];
    if (!s.reserved.some(r => bedKey(r) === k)) s.reserved.push(bed.slice());
    for (const v of s.folk) if (v.bed && bedKey(v.bed) === k) v.bed = null;
  }
}
// sleeping: wraps the game's sleep once (no edit to main.js): in a bed a villager has claimed, before they respect
// you, you lie down, and they come and wake you (nothing else happens: no night skipped, no spawn set)
export function installBeds(g) {
  if (HS.installed.has(g) || typeof g.sleep !== 'function') return;
  HS.installed.add(g);
  const orig = g.sleep.bind(g);
  g.sleep = (x, y, z) => {
    try {
      const d = BLOCKS[g.world.get(x, y, z)];
      let foot = [x, y, z];
      if (d?.bed && d.bed.part === 1 && g.bedOther) { const o = g.bedOther(x, y, z, d); if (o) foot = o; }
      const own = g.player?.spawn?.bed && bedKey(g.player.spawn.bed) === bedKey(foot);
      const o = !own && bedOwner(g, foot);
      if (o) {
        const verdict = bedVerdict({ owner: true, respect: respectIn(g, o.s), power: baseline(g.player), own: false });
        if (verdict === 'woken') { wake(g, o, foot); return; }
        o.v.bed = null; (o.s.reserved ||= []).push(foot.slice());      // they let you have it, and find another
      }
    } catch (e) { console.error(e); }
    return orig(x, y, z);
  };
}
const WOKEN = ['Hey. That is my bed.', 'Up. Up! Not there.', '...who are you?', 'You are in my bed.', 'Strange one. Out.'];
function wake(g, o, foot) {
  if ((g.daylight ?? 0) > 0.4) return;                          // by day it is just a bed
  try { document.body.classList.add('sleeping'); } catch {}
  setTimeout(() => {
    try { document.body.classList.remove('sleeping'); } catch {}
    const e = folkEntity(o.v.fid);
    if (e && !e.dead) { e.pos.x = foot[0] + 1.5; e.pos.z = foot[2] + 0.5; e.realmFace = true; g.particles?.burst?.(e.pos.x, e.pos.y + 2.1, e.pos.z, 0x606060, 5); }
    try { g.ui?.toast?.(WOKEN[(o.v.fid >>> 0) % WOKEN.length], 'realm-say'); } catch {}
    try { g.audio?.mob?.('villager', 'hurt', 2); } catch {}
    g.events?.emit?.('realm', 'woken', { sid: o.s.id, fid: o.v.fid });
  }, 700);
}
