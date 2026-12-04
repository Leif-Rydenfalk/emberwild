// Standing: what the people of the world think of you. Every person, settlement and kingdom keeps a memory of
// you; your deeds change it, and word of them travels between settlements by travellers and rumour, so places
// you never set foot in come to know you. No number is ever shown; you notice it by how people answer.
// Leif 2026-11-29: "you manually talk to people and get followers and create orders, and more and more people
// respond and notice you and answer and help you, and you notice by them doing more and more things you say".
// Leif 2026-11-29 (correction): there is no one final boss; the Hollow Warden is one great deed among many.
// The end is an army of a million wizards and ten beacons, and standing grows from all you do and your power.
//
// API (used by src/realm/index.js, law.js through ctx.willing, talk.js; pure logic, no DOM, no three.js):
//   standing(g, who, pkey?) -> { respect, trust, fear, known } each 0..1
//       who: 'f:<fid>' a person (folk record id), 's:<settlement id>', 'k:<kingdom id>', 'world' (your fame),
//            a folk entity (e.folk), a folk record ({ fid, sid }), a settlement ({ id, bell }), or a bare
//            settlement id string. A person without a memory of their own answers with their settlement's.
//       Your power (src/magic/power.js baseline of player.pot) is felt by those who know you: it lifts
//       respect and fear on read (never stored).
//   willing(g, who, order, pkey?) -> 0..1, the chance this person (or place) takes up the order
//       order: { verb, authority?: 0..1 (the sigil's power on a written order, builder C), from?: 'word' |
//       'paper' | 'scroll' | 'book' | 'law', settlement?: id it is meant for, target? }
//       (authority: the sigil's power on a sealed writ or law, src/realm/items.js)
//   deed(g, kind, amount = 1, where?, pkey?) -> the change at `where` ({ before, after } of the place/person)
//       kind: a key of DEEDS (warden, boss, warlord_slain, defend, raid_won, protect, gift, trade, heal,
//       promise_kept, promise_broken, cruelty, murder, theft, built, met, answered, ignored ...); unknown kinds
//       count as a small good deed. where: as `who` above, or { x, z }, or null (the player's position).
//   events: g.events.emit('standing', kind, payload)
//       'change'   { who, deed, before, after, pkey }   a deed changed someone's mind (and the world's fame)
//       'rumour'   { who, deed, after, pkey }            word of a deed reached a far settlement
//       'pledge'   { who, sid, pkey }                    a settlement pledged itself to you (hidden threshold)
//       'unpledge' { who, sid, pkey }                    a settlement took its pledge back
//       'kingdom'  { pkey, pledged }                     enough have pledged: a kingdom exists (never announced)
//   pledged(g, sid, pkey?) -> bool;  pledges(g, pkey?) -> [sid];  kingdomOf(g, pkey?) -> null | { at, pledged }
//   realmDev(g, pkey?) -> a plain snapshot of everything (tests, devtools)
// State lives in RS and is saved by the world_sim system (src/realm/index.js) in meta.systems.world_sim. Settlement keys are
// 's:<i>', i the settlement's index in the world model (src/realm/model.js); a villagers settlement id ('set:..') maps
// to it through HOOK.simOf.
import { hash3 } from '../noise.js';

export const RS_VERSION = 1;
// Links to the one world model (src/realm/index.js binds them): simOf(folk settlement id) -> the model's settlement
// index (or null), placeOf(id) -> { x, z }, placesNear(x, z, r) -> [id], neighbours(id) -> [id] (by road).
// Without them (tests, a world without the model) RS.places serves as before.
export const HOOK = { simOf: null, placeOf: null, placesNear: null, neighbours: null };
export const RS = { v: RS_VERSION, by: {}, places: {}, rumours: [], ticks: 0 };
export function resetStanding() { RS.v = RS_VERSION; RS.by = {}; RS.places = {}; RS.rumours = []; RS.ticks = 0; }

// ---------- tuning (hidden from the player; tests read it) ----------
export const ST = {
  stranger: { r: 0.1, t: 0.2, f: 0, k: 0 },     // what a person thinks of someone they have never heard of
  fameShare: 0.5,                              // a new place starts with this much of your fame
  worldShare: 0.15,                            // a local deed adds this share to your fame
  powerRespect: 0.35, powerFear: 0.2,          // your power, felt by those who know you
  rumourRange: 2400,                           // blocks a local deed's rumour carries
  rumourFall: 1400,                            // e-folding distance of a rumour's weight
  rumourTicksPerBlock: 30,                     // travellers walk ~800 blocks a day
  rumourMax: 600,
  spreadEvery: 1000, spreadNear: 4, spreadRate: 0.04, spreadRange: 1800,
  dayTicks: 24000, fearDecay: 0.04, settle: 0.004, personDrift: 0.08,
  pledge: { r: 0.55, t: 0.45, k: 0.5, jitter: 0.15, minFolk: 2, unpledgeGap: 0.2 },
  kingdomAt: 3,                                // pledged settlements before a kingdom simply exists
  persons: 4000,
  xpKnown: 0.6,                                // lifetime experience makes you known everywhere (xpFame, at most this share)
};
// lifetime experience earned -> 0..1 (Leif: "The more experience points you gain, the more people know about you"):
// 100 xp a little, ~2,000 well known, 10,000 a legend
export const xpFame = xp => 1 - Math.exp(-Math.max(0, xp || 0) / 2200);
const xpOfBucket = (g, B) => Math.max(B.home?.xp || 0, (g?.player?.pot?.by?.xp || 0) / 0.5);
// per deed: change to respect, trust, fear, known (per unit amount), scope and how far its rumour carries
export const DEEDS = {
  warden: { r: 0.45, t: 0.15, f: 0.3, k: 0.7, scope: 'world', rumour: 1 },     // The Hollow Warden: a great deed, not the end
  boss: { r: 0.3, t: 0.1, f: 0.2, k: 0.5, scope: 'world', rumour: 0.9 },
  warlord_slain: { r: 0.35, t: 0.15, f: 0.25, k: 0.5, scope: 'world', rumour: 0.9 },
  defend: { r: 0.3, t: 0.35, f: 0.05, k: 0.4, rumour: 0.7 },                 // a settlement defended from an army
  raid_won: { r: 0.2, t: 0.25, f: 0.03, k: 0.3, rumour: 0.5 },
  protect: { r: 0.015, t: 0.02, k: 0.02, rumour: 0.05 },                    // a monster slain at their door
  rescue: { r: 0.08, t: 0.09, k: 0.1, rumour: 0.35 },                       // a monster slain in sight of villagers (witnessed rescue)
  feast_thanks: { r: 0.14, t: 0.16, k: 0.18, rumour: 0.55 },                // a great rescue celebrated with a village feast
  abandon_raid: { r: -0.14, t: -0.22, f: 0.04, rumour: 0.45 },              // abandoned a village in a raid
  harm_warn: { r: -0.02, t: -0.05, f: 0.06, rumour: 0.05 },                 // first strike on a villager: warning before full fallout
  gift: { r: 0.03, t: 0.07, k: 0.08, rumour: 0.1 },                         // per unit of value
  trade: { r: 0.01, t: 0.03, k: 0.05, rumour: 0.05 },
  heal: { r: 0.08, t: 0.15, k: 0.12, rumour: 0.3 },                         // a turned one cured, a wound tended
  built: { r: 0.05, t: 0.05, k: 0.05, rumour: 0.1 },
  answered: { r: 0.12, t: 0.2, k: 0.1, rumour: 0.4 },                       // a plea for help answered
  promise_kept: { r: 0.04, t: 0.12, rumour: 0.1 },
  met: { k: 0.15, t: 0.01 },                                                // spoken to: they know your face
  ignored: { r: -0.05, t: -0.12, rumour: 0.2 },                             // a plea left unanswered
  promise_broken: { r: -0.1, t: -0.3, rumour: 0.4 },
  theft: { r: -0.03, t: -0.12, f: 0.02, rumour: 0.2 },
  cruelty: { r: -0.05, t: -0.15, f: 0.15, k: 0.05, rumour: 0.2 },           // struck one of them
  murder: { r: -0.15, t: -0.4, f: 0.35, k: 0.2, rumour: 0.6 },              // killed one of them
  captor: { r: -0.02, t: -0.06, f: 0.08, k: 0.03, rumour: 0.15 },           // a day of keeping your people penned (home.js)
  free_hand: { r: 0.02, t: 0.05, k: 0.03, rumour: 0.12 },                   // a day of letting them come and go
};
// what each order asks of a person: the standing it needs (0..1 on the score below)
export const VERBS = {
  greet: 0, news: 0.02, trade: 0.02, come: 0.22, follow: 0.28, help: 0.3, gather: 0.3, build: 0.35, defend: 0.35,
  guard: 0.4, scout: 0.4, fight: 0.5, march: 0.55, swear: 0.55, tribute: 0.6, settle: 0.45, law: 0.45,
};
export const MEDIUM = { word: 0.4, paper: 0.7, scroll: 0.85, book: 1, law: 1.1 };
export const WILL = { r: 0.55, t: 0.35, f: 0.12, soft: 0.07, authority: 0.3, pledged: 0.12, kingdom: 0.05, sworn: 0.4, home: 0.12, max: 0.98 };

// ---------- records ----------
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const r4 = x => Math.round(x * 1e4) / 1e4;
const pkeyOf = g => { const p = g?.player; return p?._session ? String(p._session.key ?? p._session.name ?? 'p') : String(p?.pid ?? 'p'); };
export function bucket(g, pkey = pkeyOf(g)) {
  return (RS.by[pkey] ||= { recs: {}, pledged: {}, kingdom: null, deeds: {}, last: null, pleas: {}, tribute: {} });
}
// a saturating step: good deeds fill what is left, bad ones take from what there is
export function nudge(x, d) { return clamp01(d >= 0 ? x + d * (1 - x) : x + d * x); }
function apply(rec, D, amt, w = 1) {
  const n = Math.max(1, Math.min(20, Math.round(Math.abs(amt)))), part = Math.abs(amt) / n;   // a big gift counts as several
  for (let i = 0; i < n; i++) {
    if (D.r) rec.r = nudge(rec.r, D.r * part * w);
    if (D.t) rec.t = nudge(rec.t, D.t * part * w);
    if (D.f) rec.f = nudge(rec.f, D.f * part * w);
    if (D.k) rec.k = nudge(rec.k, D.k * part * w);
  }
  rec.r = r4(rec.r); rec.t = r4(rec.t); rec.f = r4(rec.f); rec.k = r4(rec.k);
  return rec;
}
const view = rec => ({ respect: rec.r, trust: rec.t, fear: rec.f, known: rec.k });
const copy = rec => ({ r: rec.r, t: rec.t, f: rec.f, k: rec.k });

// register where a settlement or kingdom seat stands (spreading uses it); the realm system syncs these
export function placeAt(id, x, z, extra = {}) { const p = (RS.places[id] ||= { x, z }); p.x = x; p.z = z; Object.assign(p, extra); return p; }
const folkState = g => g?.folk?.state?.settlements || {};
function findFolk(g, fid) {
  for (const s of Object.values(folkState(g))) for (const v of s.folk || []) if (v.fid === fid) return v;
  return null;
}
// who -> a record key ('f:12', 's:ham:3', 'k:veyl', 'world') and, for a person, the settlement key
export function keyOf(g, who) {
  if (who == null) return null;
  if (typeof who === 'string') {
    if (who === 'world' || /^[fk]:/.test(who)) return who;
    if (who.startsWith('s:')) { const inner = who.slice(2); if (HOOK.simOf && !/^\d+$/.test(inner)) { const i = HOOK.simOf(inner); if (i != null) return 's:' + i; } return who; }
    if (HOOK.simOf && !/^\d+$/.test(who)) { const i = HOOK.simOf(who); if (i != null) return 's:' + i; }
    return 's:' + who;
  }
  if (typeof who === 'number') return 'f:' + who;
  if (who.folk && who.folk.fid !== undefined) return 'f:' + who.folk.fid;
  if (who.fol?.folk?.fid !== undefined) return 'f:' + who.fol.folk.fid;       // a sworn follower remembers as the folk it was
  if (who.fid !== undefined) return 'f:' + who.fid;
  if (who.kingdom !== undefined) return 'k:' + who.kingdom;
  if (who.id !== undefined) return keyOf(g, String(who.id));
  return null;
}
function sidOfPerson(g, key, B) {
  const rec = B.recs[key]; if (rec?.sid != null) return rec.sid;
  const v = findFolk(g, +key.slice(2)); if (v?.sid == null) return null;
  const i = HOOK.simOf ? HOOK.simOf(v.sid) : null;
  return i != null ? String(i) : v.sid;
}
const placeAt2 = id => (HOOK.placeOf ? HOOK.placeOf(id) : null) || RS.places[id] || null;
const placesNear = (x, z, r) => HOOK.placesNear ? HOOK.placesNear(x, z, r) : Object.keys(RS.places).filter(id => id.startsWith('s:') && Math.hypot(RS.places[id].x - x, RS.places[id].z - z) <= r);
// a fresh record: a stranger, coloured by your fame (word reaches places before you do)
function fresh(B) {
  const w = B.recs.world, s = ST.stranger, a = ST.fameShare;
  if (!w) return copy(s);
  return { r: r4(s.r + (Math.max(s.r, w.r) - s.r) * a), t: r4(s.t + (w.t - s.t) * a), f: r4(w.f * a), k: r4(w.k * a) };
}
function recOf(g, B, key, create) {
  let rec = B.recs[key];
  if (rec || !create) return rec || null;
  if (key.startsWith('f:')) {
    const sid = sidOfPerson(g, key, B), s = sid != null ? recOf(g, B, 's:' + sid, true) : null;
    rec = s ? copy(s) : fresh(B); if (sid != null) rec.sid = sid;
    prune(B);
  } else rec = fresh(B);
  rec.at = RS.ticks;
  return (B.recs[key] = rec);
}
function prune(B) {
  const ks = Object.keys(B.recs).filter(k => k.startsWith('f:'));
  if (ks.length < ST.persons) return;
  ks.sort((a, b) => (B.recs[a].k - B.recs[b].k) || ((B.recs[a].at || 0) - (B.recs[b].at || 0)));
  for (const k of ks.slice(0, ks.length - ST.persons + 1)) delete B.recs[k];
}
// what is remembered at key (no power on top); null = no one there has heard of you yet
function raw(g, B, key) {
  const rec = B.recs[key]; if (rec) return rec;
  if (key.startsWith('f:')) { const sid = sidOfPerson(g, key, B); if (sid != null && B.recs['s:' + sid]) return B.recs['s:' + sid]; }
  return fresh(B);
}
const powerOf = g => { const pts = g?.player?.pot?.pts || 0, L = Math.log(1 + Math.max(0, pts) / 50); return L / (L + 8); };   // = power.js baselineOf

// ---------- the contract ----------
export function standing(g, who, pkey = pkeyOf(g)) {
  const key = keyOf(g, who); if (!key) return view(ST.stranger);
  const B = bucket(g, pkey), rec = raw(g, B, key), k = rec.k + (1 - rec.k) * ST.xpKnown * xpFame(xpOfBucket(g, B)), P = powerOf(g) * k;
  return { respect: r4(rec.r + (1 - rec.r) * ST.powerRespect * P), trust: rec.t, fear: r4(rec.f + (1 - rec.f) * ST.powerFear * P), known: r4(k) };
}
// the willingness curve: a soft step from "will not" to "will" around what the order needs
export function willScore(s, opts = {}) {
  const W = WILL;
  let score = W.r * s.respect + W.t * s.trust + (opts.loyal ? 0 : W.f * s.fear);
  if (opts.sworn) score += W.sworn;
  if (opts.pledged) score += W.pledged;
  if (opts.kingdom) score += W.kingdom;
  if (opts.home) score += W.home;
  const med = MEDIUM[opts.from] ?? MEDIUM.word;
  score += W.authority * clamp01(opts.authority || 0) * med * (0.3 + 0.7 * s.known);   // a sigil means what your name means to them
  return score;
}
export function willCurve(score, need, known = 1, soft = WILL.soft) {
  const reach = 0.35 + 0.65 * clamp01(known);                 // those who barely know you hesitate whatever you ask
  const x = 1 / (1 + Math.exp(-(score - need) / soft));
  return r4(Math.min(WILL.max, x * reach));
}
export function willing(g, who, order = {}, pkey = pkeyOf(g)) {
  const verb = order?.verb || 'help', need = VERBS[verb] ?? 0.4;
  if (need <= 0) return WILL.max;
  const key = keyOf(g, who), s = standing(g, who, pkey), B = bucket(g, pkey);
  let sid = null;
  if (key?.startsWith('s:')) sid = key.slice(2);
  else if (key?.startsWith('f:')) sid = sidOfPerson(g, key, B);
  const sworn = !!(who && typeof who === 'object' && who.sworn && String(who.sworn) === String(pkey));
  const home = order.settlement != null && sid != null && String(order.settlement) === String(sid) && (verb === 'defend' || verb === 'build' || verb === 'guard');
  const loyal = verb === 'swear' || verb === 'march';           // fear never makes a sworn heart
  const score = willScore(s, { sworn, pledged: sid != null && !!B.pledged[sid], kingdom: !!B.kingdom, home, loyal, authority: order.authority, from: order.from });
  return willCurve(score, need, sworn ? 1 : s.known);
}

// a deed: changes the place (and the person) where it happened, the world's fame, and sends word outward
export function deed(g, kind, amount = 1, where = null, pkey = pkeyOf(g)) {
  const D = DEEDS[kind] || { r: 0.02, t: 0.02, k: 0.03, rumour: 0.05 };
  const B = bucket(g, pkey), now = RS.ticks = g?.ticks ?? RS.ticks;
  B.deeds[kind] = (B.deeds[kind] || 0) + amount;
  let key = null;
  if (where == null && g?.player?.pos) where = { x: g.player.pos.x, z: g.player.pos.z };
  if (where && typeof where === 'object' && where.x !== undefined && where.fid === undefined && !where.folk && where.id === undefined) {
    const sid = nearestPlace(where.x, where.z, 96); key = sid;
  } else key = keyOf(g, where);
  // the world's fame
  const W = recOf(g, B, 'world', true);
  apply(W, D, amount, D.scope === 'world' ? 1 : ST.worldShare);
  let out = null;
  if (key && key !== 'world') {
    const rec = recOf(g, B, key, true), before = view(rec);
    apply(rec, D, amount); rec.at = now;
    out = { who: key, deed: kind, before, after: view(rec), pkey };
    if (key.startsWith('f:') && rec.sid != null) apply(recOf(g, B, 's:' + rec.sid, true), D, amount, 0.5);   // the hamlet hears it from them
    g?.events?.emit?.('standing', 'change', out);
  } else g?.events?.emit?.('standing', 'change', out = { who: 'world', deed: kind, before: null, after: view(W), pkey });
  B.last = { kind, at: now, where: key };
  // word travels: to every known place (world deeds), or the near ones, weaker with distance, later with distance
  const from = key && key.startsWith('s:') ? placeAt2(key) : key?.startsWith('f:') ? placeAt2('s:' + B.recs[key]?.sid) : null;
  const at = from || (g?.player?.pos ? { x: g.player.pos.x, z: g.player.pos.z } : null);
  if (D.rumour > 0 && at) {
    // a world deed is heard everywhere known (and the near places); a local one only within its range
    const ids = new Set(placesNear(at.x, at.z, ST.rumourRange));
    if (D.scope === 'world') for (const k of Object.keys(B.recs)) if (k.startsWith('s:')) ids.add(k);
    for (const pid of ids) {
      if (pid === key || (key?.startsWith('f:') && pid === 's:' + B.recs[key]?.sid)) continue;
      const p = placeAt2(pid); if (!p) continue;
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      const w = D.scope === 'world' ? 0.85 * D.rumour : d > ST.rumourRange ? 0 : D.rumour * Math.exp(-d / ST.rumourFall);
      if (w < 0.03) continue;
      const jit = hash3(Math.floor(p.x), Math.floor(p.z), now & 0xffff, 4111);
      RS.rumours.push({ to: pid, kind, amt: amount, w: r4(w), due: now + Math.round(d * ST.rumourTicksPerBlock * (0.7 + 0.6 * jit)), pkey });
    }
  }
  if (RS.rumours.length > ST.rumourMax) { RS.rumours.sort((a, b) => b.w - a.w); RS.rumours.length = ST.rumourMax; }
  return out;
}
export function nearestPlace(x, z, r = Infinity) {
  let best = null, bd = r;
  for (const id of placesNear(x, z, Number.isFinite(r) ? r : 1e9)) { const p = placeAt2(id); if (!p) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = id; } }
  return best;
}

// ---------- time: rumours arrive, travellers carry word between neighbours, fear fades ----------
export function tickStanding(g, now = g?.ticks ?? RS.ticks) {
  const prev = RS.ticks; RS.ticks = now;
  if (RS.rumours.length) {
    const keep = [];
    for (const m of RS.rumours) {
      if (m.due > now) { keep.push(m); continue; }
      const B = bucket(g, m.pkey), rec = recOf(g, B, m.to, true), D = DEEDS[m.kind] || {};
      apply(rec, D, m.amt, m.w);
      if (m.w >= 0.2) g?.events?.emit?.('standing', 'rumour', { who: m.to, deed: m.kind, after: view(rec), pkey: m.pkey });
    }
    RS.rumours = keep;
  }
  const step = ST.spreadEvery;
  if (Math.floor(now / step) !== Math.floor(prev / step)) spread(g);
  if (Math.floor(now / ST.dayTicks) !== Math.floor(prev / ST.dayTicks) && now > prev) settleDay();
}
// travellers: each place hears from its nearest neighbours what they think of you
export function spread(g) {
  for (const B of Object.values(RS.by)) {
    const told = [];
    for (const [a, ra] of Object.entries(B.recs)) {
      if (!a.startsWith('s:') || ra.k < 0.05) continue;
      const pa = placeAt2(a); if (!pa) continue;
      let near;
      if (HOOK.neighbours) near = HOOK.neighbours(a).map(b => { const pb = placeAt2(b); return pb ? [b, Math.hypot(pb.x - pa.x, pb.z - pa.z)] : null; }).filter(Boolean);
      else near = placesNear(pa.x, pa.z, ST.spreadRange).filter(b => b !== a).map(b => [b, Math.hypot(RS.places[b].x - pa.x, RS.places[b].z - pa.z)]).sort((x, y) => x[1] - y[1]).slice(0, ST.spreadNear);
      for (const [b, d] of near) {
        if (d >= ST.spreadRange) continue;
        const w = ST.spreadRate * ra.k * (1 - d / ST.spreadRange);
        if (w > 0.002) told.push([b, ra, w]);
      }
    }
    for (const [b, ra, w] of told) {
      const rb = B.recs[b] || (B.recs[b] = { ...fresh(B), at: RS.ticks });
      if (ra.k * 0.8 > rb.k) rb.k = r4(rb.k + (ra.k * 0.8 - rb.k) * w * 4);
      rb.r = r4(rb.r + (ra.r - rb.r) * w); rb.t = r4(rb.t + (ra.t - rb.t) * w); rb.f = r4(rb.f + (ra.f - rb.f) * w * 0.5);
    }
  }
}
function settleDay() {
  for (const B of Object.values(RS.by)) for (const [k, rec] of Object.entries(B.recs)) {
    rec.f = r4(rec.f * (1 - ST.fearDecay));
    rec.r = r4(rec.r + (ST.stranger.r - rec.r) * ST.settle * (rec.r > ST.stranger.r ? 0.5 : 1));
    rec.t = r4(rec.t + (ST.stranger.t - rec.t) * ST.settle);
    if (k.startsWith('f:') && rec.sid != null) {                 // a person comes round to what their hamlet says
      const s = B.recs['s:' + rec.sid];
      if (s) { rec.r = r4(rec.r + (s.r - rec.r) * ST.personDrift); rec.t = r4(rec.t + (s.t - rec.t) * ST.personDrift); }
    }
  }
}

// ---------- pledges and the kingdom: hidden thresholds, never announced ----------
export const jitterOf = sid => { let h = 0; const s = String(sid); for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return hash3(h, 7, 13, 9091); };
export function wouldPledge(rec, sid, folk = Infinity) {
  const P = ST.pledge, j = jitterOf(sid) * P.jitter;
  return !!rec && folk >= P.minFolk && rec.r >= P.r + j && rec.t >= P.t + j && rec.k >= P.k;
}
// -> list of [kind, sid] that changed (pledge / unpledge / kingdom)
export function reviewPledges(g, pkey = pkeyOf(g), folkCount = null) {
  const B = bucket(g, pkey), out = [];
  for (const [key, rec] of Object.entries(B.recs)) {
    if (!key.startsWith('s:')) continue;
    const sid = key.slice(2), n = folkCount ? folkCount(sid) : Infinity;
    const eff = standing(g, key, pkey), view2 = { r: eff.respect, t: eff.trust, k: eff.known };
    if (!B.pledged[sid] && wouldPledge(view2, sid, n)) { B.pledged[sid] = RS.ticks || 1; out.push(['pledge', sid]); g?.events?.emit?.('standing', 'pledge', { who: key, sid, pkey }); }
    else if (B.pledged[sid] && String(B.own) !== sid && !B.colonies?.[sid] && (rec.t < ST.pledge.t - ST.pledge.unpledgeGap || n === 0)) { delete B.pledged[sid]; out.push(['unpledge', sid]); g?.events?.emit?.('standing', 'unpledge', { who: key, sid, pkey }); }
  }
  const n = Object.keys(B.pledged).length;
  if (!B.kingdom && n >= ST.kingdomAt) { B.kingdom = { at: RS.ticks || 1, pledged: n }; out.push(['kingdom', null]); g?.events?.emit?.('standing', 'kingdom', { pkey, pledged: n }); }
  else if (B.kingdom) B.kingdom.pledged = n;               // a kingdom, once it exists, is not unmade by one lost pledge
  return out;
}
export const pledged = (g, sid, pkey = pkeyOf(g)) => !!bucket(g, pkey).pledged[sid];
export const pledges = (g, pkey = pkeyOf(g)) => Object.keys(bucket(g, pkey).pledged);
export const kingdomOf = (g, pkey = pkeyOf(g)) => bucket(g, pkey).kingdom;

// ---------- save ----------
export function saveStanding() { return JSON.parse(JSON.stringify({ v: RS_VERSION, by: RS.by, places: RS.places, rumours: RS.rumours, ticks: RS.ticks })); }
export function loadStanding(o) {
  resetStanding();
  if (!o || typeof o !== 'object') return;
  RS.by = o.by && typeof o.by === 'object' ? o.by : {};
  for (const B of Object.values(RS.by)) { B.recs ||= {}; B.pledged ||= {}; B.deeds ||= {}; B.pleas ||= {}; B.tribute ||= {}; B.kingdom ??= null; }
  RS.places = o.places || {}; RS.rumours = Array.isArray(o.rumours) ? o.rumours : []; RS.ticks = o.ticks | 0;
}
export function realmDev(g, pkey = pkeyOf(g)) {
  const B = bucket(g, pkey);
  return { pkey, fame: standing(g, 'world', pkey), records: JSON.parse(JSON.stringify(B.recs)), pledged: Object.keys(B.pledged), kingdom: B.kingdom, deeds: { ...B.deeds }, rumours: RS.rumours.filter(m => m.pkey === pkey).length, places: Object.keys(RS.places).length };
}
export { pkeyOf };
