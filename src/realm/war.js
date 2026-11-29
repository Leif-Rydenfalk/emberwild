// Evil rises: the warlords of the world and their hosts, one hour at a time, in aggregate. Leif 2026-11-29: "huge
// armies and huge evil warlords with names"; "the more kingdoms you find, the more people look up to you for help ...
// so you help them against the more and more dangerous evil". There is no one final boss: the warlords are many,
// they rise one after another, and the end is ten beacons and a million wizards (src/realm/beacons.js).
//
//   rise      the n-th warlord of the world (src/realm/warlords.js, deterministic by seed) rises at his seat when
//             the dark is deep enough: time, his distance from the world's heart and your growing power and realm
//             all hasten it (`evilLevel`). His seat becomes a dark settlement of the model (FLAG.evil | FLAG.seat).
//   muster    his host grows at the seat as regiments (src/realm/armies.js rows: up to thousands of soldiers each),
//             fed by the dark itself, by the dark settlements of the Deep and by the places he holds.
//   campaign  rested and strong, he picks a target by his temper (the hungry go for granaries, the cruel for the
//             weak, the cunning for the rich, the zealous for the lit and for you) and marches; on the way his
//             regiments take caravans; at the walls they besiege (abstract battles, an hour at a time, against the
//             watch, the walls, the wizards and any regiment of your realm there).
//   sack      a fallen settlement is burned, stripped or held (by temper); its people die or flee as refugees to
//             their neighbours. A held one tithes to him until it is freed.
//   threat    every hour each settlement's S.threat is the weight of the hosts near it (civ.js turns it into dread).
// Your own regiments (owner REALM = -2) are levied by law (src/realm/law.js), garrison, march and fight the same way.
// Pure: no DOM, no world. Rows of events are pushed to W.ev for the live glue (signs near players, rumour far).
import { Regiments, tickRegiments, battle, KIND as UK, ST, KINDS, materializePlan } from './armies.js';
import { makeWarlord, TEMPERS } from './warlords.js';
import { FACTIONS } from '../empires/lore.js';
import { KIND, FLAG, P, NP, Grid } from './model.js';
import { movePeople, takeWeak } from './civ.js';
import { rngOf } from '../lore/fragments.js';

export const REALM = -2;            // owner of the player's regiments
export const WAR = {
  lords: 24,                        // warlords a world holds (they rise one by one)
  firstH: 120,                      // the first rises on the fifth day after the dark wakes (awaken; it starts quiet)
  awakeLagH: 48,                    // the dark wakes with your 50th villager (src/realm/home.js); the first rises two days later
  gapH: 120,                        // then about one every five days, sooner as evil deepens
  capBase: 300, capMax: 160000,     // a host's ceiling: capBase * (1 + level)^3 (one warlord)
  muster: 0.02,                     // share of the ceiling mustered per hour at full strength
  regSize: 4000,                    // soldiers in a full regiment
  reach: 900, reachPer: 500,        // how far he strikes from his seat, growing with the level
  heart: 900, heartDays: 30,        // the world's heart (spawn) is spared at first: no target within heart blocks, shrinking to 0 by heartDays
  restH: 36, marchShare: 0.6, need: 2.2,
  arrive: 90, engage: 160, threatR: 1600,
  siegeRounds: 10, rate: 0.6,
  ambushR: 180,
  sack: { cruel: 'burn', hungry: 'strip', cunning: 'hold', zealous: 'hold' },
};
const cl = x => (x < 0 ? 0 : x > 1 ? 1 : x);

// how deep the dark is: days, your power and realm, the lord's distance from the world's heart
export function evilLevel(W, ctx = {}, dist = 4000) {
  const days = W.awakeAt == null ? 0 : Math.max(0, (W.hour || 0) - W.awakeAt) / 24;
  return days / 40 + 3 * (ctx.power || 0) + Math.min(3, (ctx.pledged || 0) / 12) + dist / 8000;
}
export const hostCap = (L) => Math.min(WAR.capMax, WAR.capBase * (1 + L) ** 3);

export function initWar(W, seed, spawn = { x: 0, z: 0 }) {
  W.seed = seed | 0; W.spawn = spawn;
  W.lords = []; W.A = new Regiments(512); W.nextLordAt = WAR.firstH;
  if (W.awakeAt === undefined) W.awakeAt = null;
}
// Leif 2026-11-29: "The warlords should start once I have my first 50 villagers in my own village I control / 50
// workers. Not before, because you need to be able to be unbothered and play the game of Minecraft normally first."
// Until then the dark is latent (W.awakeAt null): no warlord rises, no host musters, evilLevel's days stand still.
export function awaken(W, hour = W.hour, lag = WAR.awakeLagH) {
  if (W.awakeAt != null) return false;
  W.awakeAt = hour | 0; W.nextLordAt = Math.max(W.lords.length ? W.nextLordAt : 0, W.awakeAt + lag);
  W.ev.push({ t: 'awake', hour: W.awakeAt });
  return true;
}
// troop mix of a faction as [unit kind, weight]
function troopMix(faction) {
  const T = FACTIONS[faction]?.troops || { reaver: 3, cleaver: 1 };
  const map = { reaver: UK.levy, cleaver: UK.cleaver, ironhorn: UK.ironhorn, hexwright: UK.hexwright, gloom_magus: UK.magus, bog_crone: UK.magus, rift_wisp: UK.magus, reaver_captain: UK.captain };
  const out = []; for (const [k, w] of Object.entries(T)) if (map[k] !== undefined) out.push([map[k], w]);
  out.push([UK.archer, 1], [UK.captain, 0.15]);
  return out;
}
function rise(W, ctx) {
  const n = W.lords.length; if (n >= WAR.lords) return null;
  const lord = makeWarlord(W.seed, n, W.spawn);
  lord.risen = W.hour; lord.rest = WAR.restH;
  // his seat: a dark castle in the model (the live glue makes it a real place when a player comes near)
  const S = W.S;
  lord.sid = S.add({ x: lord.seat.x, z: lord.seat.z, kind: KIND.castle, owner: n, flags: FLAG.evil | FLAG.seat, adult: 200, child: 0, elder: 0, food: 5000, goods: 800, houses: 60, walls: 1, militia: 120, prosper: 0.5, dread: 0, light: 0, seed: (W.seed ^ n * 7) | 0, founded: W.hour });
  W.G?.put(lord.sid, lord.seat.x, lord.seat.z);
  W.lords.push(lord);
  W.ev.push({ t: 'rise', lord: n, i: lord.sid });
  return lord;
}
export const lordAlive = l => l && !l.fallen && !l.banished;
const hostAt = (W, k, home = true) => { const A = W.A, l = W.lords[k]; let s = 0; for (let i = 0; i < A.n; i++) if (A.alive[i] && A.owner[i] === k && (!home || A.state[i] === ST.idle || A.state[i] === ST.garrison && A.camp[i] === l.sid)) s += A.count[i]; return s; };

export function tickWar(W, dtH = 1, ctx = {}) {
  const S = W.S, A = W.A, ev = W.ev, G = W.G || (W.G = Grid.of(S));
  // ---- rising
  const L0 = evilLevel(W, ctx, 4000);
  if (W.awakeAt != null && !W.banished && W.hour >= W.nextLordAt && W.lords.length < WAR.lords) { rise(W, ctx); W.nextLordAt = W.hour + Math.max(24, WAR.gapH / (1 + 0.5 * L0)); }
  // ---- the regiments move, hunger and the wards
  const home = new Float64Array(Math.max(2, W.lords.length * 2));
  W.lords.forEach((l, k) => { home[k * 2] = l.seat.x; home[k * 2 + 1] = l.seat.z; });
  tickRegiments(A, dtH, home, 900, ctx.wards || null, REALM);
  // ---- one pass over the regiments: each lord's host, what stands at home, each place's garrison
  const nL = W.lords.length, host = new Float64Array(nL), homeN = new Float64Array(nL), garr = W._garr && W._garr.length >= S.cap ? W._garr.fill(0) : (W._garr = new Float32Array(S.cap));
  for (let a = 0; a < A.n; a++) {
    if (!A.alive[a]) continue; const k = A.owner[a]; if (k < 0 || k >= nL) continue;
    host[k] += A.count[a];
    if (A.state[a] === ST.idle || (A.state[a] === ST.garrison && A.camp[a] === W.lords[k].sid)) homeN[k] += A.count[a];
    if ((A.state[a] === ST.garrison || A.state[a] === ST.siege) && A.camp[a] >= 0 && A.camp[a] < garr.length) garr[A.camp[a]] += A.count[a];
  }
  const heldN = new Int32Array(nL); for (let i = 0; i < S.n; i++) if (S.alive[i] && S.owner[i] >= 0 && S.owner[i] < nL && !(S.flags[i] & FLAG.seat)) heldN[S.owner[i]]++;
  W._host = host;
  // the dark cities (the Deep's, src/deep/living.js) send their young to the nearest warlord's host
  if (nL && (W.hour | 0) % 6 === 0) for (let i = 0; i < S.n; i++) {
    if (!S.alive[i] || !(S.flags[i] & FLAG.evil) || S.flags[i] & FLAG.seat || S.adult[i] < 20) continue;
    let best = -1, bd = Infinity; for (let k = 0; k < nL; k++) { const l = W.lords[k]; if (!lordAlive(l)) continue; const d = (l.seat.x - S.x[i]) ** 2 + (l.seat.z - S.z[i]) ** 2; if (d < bd) { bd = d; best = k; } }
    if (best < 0) break;
    const n = S.adult[i] * 0.003 * 6 * dtH; S.adult[i] -= n; W.lords[best].muster += n;
  }
  // ---- each warlord
  W.lords.forEach((l, k) => {
    if (!lordAlive(l)) return;
    const dist = Math.hypot(l.seat.x - W.spawn.x, l.seat.z - W.spawn.z), L = evilLevel(W, ctx, dist), cap = hostCap(L);
    const T = TEMPERS[l.temper];
    // muster at the seat: the dark, his held places and the Deep's dark cities
    const held = heldN[k], hk = l.hostSize = host[k];
    if (hk < cap) {
      const add = Math.min(cap - hk, cap * WAR.muster * dtH * (1 + 0.15 * held) * (S.alive[l.sid] && S.owner[l.sid] === k ? 1 : 0.2));
      l.muster += add;
      if (l.muster >= Math.min(WAR.regSize, Math.max(40, cap * 0.05))) { addRegiments(W, k, l, l.muster); l.muster = 0; }
    }
    // a campaign under way?
    if (l.war) { stepCampaign(W, k, l, dtH); return; }
    if ((l.rest -= dtH) > 0) return;
    const atHome = homeN[k];
    if (atHome < Math.max(30, cap * 0.2)) return;
    const tgt = pickTarget(W, k, l, L, T, ctx, G);
    if (tgt < 0) { l.rest = WAR.restH / 2; return; }
    // march: enough to win, as he reckons it
    const want = Math.max(defenceOf(W, tgt) * WAR.need, 30), regs = [];
    let sent = 0;
    for (let i = 0; i < A.n && sent < Math.min(want, atHome * WAR.marchShare + 1); i++) {
      if (!A.alive[i] || A.owner[i] !== k || !(A.state[i] === ST.idle || (A.state[i] === ST.garrison && A.camp[i] === l.sid))) continue;
      A.state[i] = ST.march; A.tx[i] = S.x[tgt] + (i % 5 - 2) * 12; A.tz[i] = S.z[tgt] + ((i >> 2) % 5 - 2) * 12; A.camp[i] = tgt; regs.push(i); sent += A.count[i];
    }
    if (!regs.length) return;
    l.war = { target: tgt, regs, at: W.hour, siege: 0, sent };
    ev.push({ t: 'march', lord: k, i: tgt, n: Math.round(sent), from: l.sid });
  });
  // ---- held places free themselves when their garrison is gone
  for (let i = 0; i < S.n; i++) {
    const k = S.owner[i]; if (k < 0 || !S.alive[i] || S.flags[i] & FLAG.seat) continue;
    if (!lordAlive(W.lords[k]) || garr[i] < 1) { S.owner[i] = -1; ev.push({ t: 'freed', i, lord: k }); }
  }
  // ---- your regiments against theirs in the field
  fieldBattles(W, ctx);
  // ---- caravans on the roads near marching hosts
  ambush(W);
  // ---- the threat each settlement feels
  threat(W, ctx);
  // ---- a seat taken: the warlord falls
  W.lords.forEach((l, k) => {
    if (!lordAlive(l)) return;
    if (!S.alive[l.sid] || S.owner[l.sid] !== k) { fall(W, k, 'seat'); }
  });
}
export function hostOfLord(W, k) { const A = W.A; let s = 0; for (let i = 0; i < A.n; i++) if (A.alive[i] && A.owner[i] === k) s += A.count[i]; return s; }
export function totalEvil(W) { const A = W.A; let s = 0; for (let i = 0; i < A.n; i++) if (A.alive[i] && A.owner[i] >= 0) s += A.count[i]; return s; }
function addRegiments(W, k, l, n) {
  const mix = troopMix(l.faction), tot = mix.reduce((s, m) => s + m[1], 0), r = rngOf((W.seed ^ k * 977 ^ (W.hour | 0)) | 0), A = W.A;
  // fill the seat's standing regiments first (one row per kind, up to a full regiment), then raise new ones
  const at = {}; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === k && A.state[a] === ST.garrison && A.camp[a] === l.sid && A.count[a] < WAR.regSize) at[A.kind[a]] = a;
  for (const [kind, w] of mix) {
    const c = n * w / tot; if (c < 1) continue;
    const a0 = at[kind];
    if (a0 !== undefined) { A.count[a0] += c; continue; }
    const a = r() * Math.PI * 2, d = 20 + r() * 60;
    A.add({ x: l.seat.x + Math.cos(a) * d, z: l.seat.z + Math.sin(a) * d, count: c, owner: k, kind, state: ST.garrison, camp: l.sid, morale: 1, supply: 1 });
  }
}
// the defence of settlement i as a warlord reckons it (soldier-equivalents)
export function defenceOf(W, i) {
  const S = W.S;
  return (S.militia[i] + S.wizard[i] * 2) * (1 + 2 * S.walls[i]) + realmAt(W, i) * 1.5;
}
function realmAt(W, i, r = WAR.engage) {
  const A = W.A, S = W.S; let s = 0;
  for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === REALM && Math.abs(A.x[a] - S.x[i]) < r && Math.abs(A.z[a] - S.z[i]) < r) s += A.count[a];
  return s;
}
function garrisonOf(W, i, k) { const A = W.A; let s = 0; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === k && A.camp[a] === i && (A.state[a] === ST.garrison || A.state[a] === ST.siege)) s += A.count[a]; return s; }
function pickTarget(W, k, l, L, T, ctx, G) {
  const S = W.S, reach = WAR.reach + WAR.reachPer * L, heartR = WAR.heart * Math.max(0, 1 - (W.hour / 24) / WAR.heartDays);
  let best = -1, bs = 0;
  for (const i of G.near(l.seat.x, l.seat.z, reach)) {
    if (!S.alive[i] || S.flags[i] & (FLAG.evil | FLAG.ruined) || S.owner[i] >= 0) continue;
    const d = Math.hypot(S.x[i] - l.seat.x, S.z[i] - l.seat.z); if (d > reach) continue;
    if (W.wardAt && W.wardAt(S.x[i], S.z[i])) continue;               // under a lit beacon's ward
    if (Math.hypot(S.x[i] - W.spawn.x, S.z[i] - W.spawn.z) < heartR) continue;
    const pop = S.pop(i), def = defenceOf(W, i) + 20;
    let sc = (pop * (0.3 + S.prosper[i])) / def / (1 + d / 900);
    if (l.temper === 'hungry') sc *= 1 + S.food[i] / Math.max(1, pop * 2.4 * 3);
    if (l.temper === 'cruel') sc *= 1 + 2 / (1 + def / 50);
    if (l.temper === 'cunning') sc *= 1 + S.emerald[i] / Math.max(1, pop) * 0.5;
    if (l.temper === 'zealous') sc *= 1 + S.light[i] + S.wizard[i] / Math.max(1, pop) * 20;
    if (ctx.pledgedSet?.has(i)) sc *= 1 + 2 * (ctx.power || 0) + 0.5;     // the dark comes for those who follow you
    sc *= 0.7 + 0.6 * T.raid / 1.4;
    if (sc > bs) { bs = sc; best = i; }
  }
  return best;
}
function stepCampaign(W, k, l, dtH) {
  const S = W.S, A = W.A, war = l.war, i = war.target, ev = W.ev;
  war.regs = war.regs.filter(a => A.alive[a] && A.owner[a] === k && (A.state[a] === ST.march || A.state[a] === ST.siege || A.state[a] === ST.live));
  if (!war.regs.length) { endCampaign(W, k, l, false); return; }
  // who has arrived
  const at = [];
  for (const a of war.regs) {
    if (A.state[a] === ST.march && Math.hypot(A.x[a] - S.x[i], A.z[a] - S.z[i]) < WAR.arrive) A.state[a] = ST.siege;
    if (A.state[a] === ST.siege) at.push(a);
  }
  if (W.hour - war.at > 24 * 6) { endCampaign(W, k, l, false); return; }     // a march that never arrives turns back
  if (!at.length || W.liveSiege?.has(i)) return;                     // (a siege a player stands in is fought for real)
  if (!war.siege) { war.siege = W.hour; ev.push({ t: 'siege', lord: k, i, n: Math.round(at.reduce((s, a) => s + A.count[a], 0)) }); }
  const res = siegeHour(W, i, at, k);
  if (res === 'a') sack(W, k, l, i, at);
  else if (res === 'b') { ev.push({ t: 'held', i, lord: k }); endCampaign(W, k, l, true); S.grief[i] = cl(S.grief[i] + 0.2); l.lost++; }
}
// one hour of siege at settlement i: returns 'a' (taken), 'b' (the host broke) or null (it goes on)
export function siegeHour(W, i, at, k) {
  const S = W.S, A = W.A;
  const atk = at.map(a => ({ kind: A.kind[a], count: A.count[a], morale: A.morale[a] }));
  const realm = []; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === REALM && Math.hypot(A.x[a] - S.x[i], A.z[a] - S.z[i]) < WAR.engage) realm.push(a);
  const def = [{ kind: UK.militia, count: Math.max(0, S.militia[i]) + 0.25 * S.adult[i] * cl(S.dread[i]), morale: 0.7 + 0.3 * S.prosper[i] }, { kind: UK.wizard, count: S.wizard[i], morale: 1 }, ...realm.map(a => ({ kind: A.kind[a], count: A.count[a], morale: A.morale[a] }))].filter(r => r.count >= 1);
  if (!def.length) return 'a';
  const r = battle(atk, def, { wallB: 1 + 2 * S.walls[i], maxRounds: WAR.siegeRounds, rate: WAR.rate, boldB: S.pri[i * NP + P.defence] > 1 ? 0.1 : 0 });
  at.forEach((a, j) => { A.count[a] = r.a[j]; if (A.count[a] < 1) A.kill(a); });
  let d = 0;
  const mLost = def[0].kind === UK.militia ? def[0].count - r.b[0] : 0;
  if (mLost > 0) { const fromM = Math.min(S.militia[i], mLost); S.militia[i] -= fromM; S.adult[i] = Math.max(0, S.adult[i] - mLost); d++; }
  const wIdx = def.findIndex(x => x.kind === UK.wizard && x.count === S.wizard[i]);
  if (wIdx >= 0) S.wizard[i] = r.b[wIdx];
  realm.forEach((a, j) => { const idx = def.length - realm.length + j; A.count[a] = r.b[idx]; if (A.count[a] < 1) A.kill(a); });
  S.harm[i] = cl(S.harm[i] + 0.05); S.grief[i] = cl(S.grief[i] + 0.05);
  if (r.winner === 'a' || r.b.every(x => x < 1)) return 'a';
  if (r.winner === 'b' || r.a.every(x => x < 1)) return 'b';
  return null;
}
function sack(W, k, l, i, at) {
  const S = W.S, A = W.A, how = WAR.sack[l.temper] || 'burn', pop = S.pop(i), ev = W.ev;
  const kill = pop * (how === 'burn' ? 0.35 : 0.12), flee = pop * (how === 'burn' ? 0.45 : how === 'strip' ? 0.25 : 0.15);
  takeWeak(S, i, kill);
  const fled = refugees(W, i, flee);
  const loot = S.food[i] * (how === 'strip' ? 1 : 0.5) + S.goods[i] * 0.7 + S.emerald[i] * 0.8;
  S.food[i] *= how === 'strip' ? 0 : 0.5; S.goods[i] *= 0.3; S.emerald[i] *= 0.2;
  l.muster += loot * 0.05;
  S.harm[i] = how === 'burn' ? 1 : cl(S.harm[i] + 0.4); S.grief[i] = 1; S.militia[i] = 0;
  if (how === 'burn') { S.houses[i] *= 0.25; S.fields[i] *= 0.6; S.walls[i] *= 0.3; S.school[i] *= 0.3; }
  if (how === 'hold') {
    S.owner[i] = k;                                        // a garrison stays: the strongest arrived regiment
    let g = at[0]; for (const a of at) if (A.alive[a] && A.count[a] > A.count[g]) g = a;
    if (A.alive[g]) { A.state[g] = ST.garrison; A.camp[g] = i; l.war.regs = l.war.regs.filter(a => a !== g); }
  }
  l.won++; l.deeds.push([W.hour, how, i]); if (l.deeds.length > 12) l.deeds.shift();
  ev.push({ t: 'sack', lord: k, i, how, dead: Math.round(kill), fled: Math.round(fled) });
  endCampaign(W, k, l, true);
}
// people fleeing settlement i go to their nearest safe neighbours (by road), the sanctuaries first
export function refugees(W, i, n) {
  const S = W.S, R = W.R; let left = n, moved = 0;
  const nb = Array.from(R.neighbours(i, S.n)).filter(j => S.alive[j] && S.owner[j] < 0 && !(S.flags[j] & (FLAG.evil | FLAG.ruined)))
    .sort((a, b) => (S.pri[b * NP + P.sanctuary] - S.pri[a * NP + P.sanctuary]) || (S.threat[a] - S.threat[b]));
  for (const j of nb) { if (left < 1) break; const m = movePeople(S, i, j, left / Math.max(1, nb.length - nb.indexOf(j)) * (S.pri[j * NP + P.sanctuary] > 1 ? 1.5 : 1)); left -= m; moved += m; S.grief[j] = cl(S.grief[j] + 0.1); W.ev.push({ t: 'refugees', i: j, from: i, n: Math.round(m) }); }
  if (left > 0) movePeople(S, i, -1, left * 0.5);         // some are lost on the roads
  return moved;
}
function endCampaign(W, k, l, done) {
  const A = W.A;
  for (const a of l.war?.regs || []) if (A.alive[a] && A.owner[a] === k) { A.state[a] = A.state[a] === ST.rout ? ST.rout : ST.retreat; A.tx[a] = l.seat.x; A.tz[a] = l.seat.z; A.camp[a] = l.sid; }
  l.war = null; l.rest = WAR.restH * (done ? 1 : 0.5);
}
// regiments that reach home stand at the seat again
export function settleHome(W) {
  const A = W.A;
  for (let a = 0; a < A.n; a++) {
    if (!A.alive[a] || A.owner[a] < 0) continue;
    const l = W.lords[A.owner[a]]; if (!l) continue;
    if ((A.state[a] === ST.retreat || A.state[a] === ST.rout) && Math.hypot(A.x[a] - l.seat.x, A.z[a] - l.seat.z) < 120) { A.state[a] = ST.garrison; A.camp[a] = l.sid; A.morale[a] = Math.max(A.morale[a], 0.5); }
  }
}
// your regiments meet theirs: field battles, and your march on a held place or a seat
function fieldBattles(W, ctx) {
  const A = W.A, S = W.S, ev = W.ev;
  settleHome(W);
  for (let a = 0; a < A.n; a++) {
    if (!A.alive[a] || A.owner[a] !== REALM || A.state[a] === ST.live) continue;
    const foes = [];
    for (let b = 0; b < A.n; b++) if (A.alive[b] && A.owner[b] >= 0 && A.state[b] !== ST.live && Math.abs(A.x[b] - A.x[a]) < WAR.engage && Math.abs(A.z[b] - A.z[a]) < WAR.engage) foes.push(b);
    if (!foes.length) continue;
    const mine = []; for (let c = 0; c < A.n; c++) if (A.alive[c] && A.owner[c] === REALM && A.state[c] !== ST.live && Math.abs(A.x[c] - A.x[a]) < WAR.engage && Math.abs(A.z[c] - A.z[a]) < WAR.engage) mine.push(c);
    const atSeat = foes.some(b => A.state[b] === ST.garrison);
    const r = battle(mine.map(c => ({ kind: A.kind[c], count: A.count[c], morale: A.morale[c] })), foes.map(b => ({ kind: A.kind[b], count: A.count[b], morale: A.morale[b] })), { maxRounds: WAR.siegeRounds, rate: WAR.rate, wallB: atSeat ? 1.5 : 1, boldA: 0.1 });
    mine.forEach((c, j) => { A.count[c] = r.a[j]; if (A.count[c] < 1) A.kill(c); });
    foes.forEach((b, j) => { A.count[b] = r.b[j]; if (A.count[b] < 1) A.kill(b); else if (r.winner === 'a') { A.state[b] = ST.rout; const l = W.lords[A.owner[b]]; if (l) { A.tx[b] = l.seat.x; A.tz[b] = l.seat.z; } } });
    ev.push({ t: 'battle', x: A.x[a], z: A.z[a], won: r.winner === 'a', lost: Math.round(r.lossA), slain: Math.round(r.lossB) });
    // a held settlement or a seat left without a garrison is freed / taken (the per-hour checks free it)
    if (r.winner === 'a') for (const i of (W.G || Grid.of(S)).near(A.x[a], A.z[a], WAR.engage)) if (S.owner[i] >= 0 && S.flags[i] & FLAG.seat && garrisonOf(W, i, S.owner[i]) < 1) { S.owner[i] = -1; S.flags[i] &= ~FLAG.evil; ev.push({ t: 'seatTaken', i, lord: W.lords.findIndex(l => l.sid === i) }); }
  }
}
function ambush(W) {
  const A = W.A, C = W.C, S = W.S, ev = W.ev;
  if (!C || !C.n) return;
  for (let a = 0; a < A.n; a++) {
    if (!A.alive[a] || A.owner[a] < 0 || A.state[a] !== ST.march) continue;
    for (let c = 0; c < C.n; c++) {
      if (!C.alive[c]) continue;
      const p = C.at(c, S); if (Math.abs(p.x - A.x[a]) > WAR.ambushR || Math.abs(p.z - A.z[a]) > WAR.ambushR) continue;
      if (C.guards[c] * 3 > A.count[a]) continue;
      const l = W.lords[A.owner[a]]; if (l) l.muster += (C.goods[c] + C.food[c]) * 0.05;
      ev.push({ t: 'ambush', i: C.from[c], to: C.to[c], c: C.id[c], x: p.x, z: p.z, lord: A.owner[a] });
      C.kill(c);
    }
  }
}
function threat(W, ctx) {
  const S = W.S, A = W.A, G = W.G, R2 = WAR.threatR;
  S.threat.fill(0, 0, S.n);
  for (let a = 0; a < A.n; a++) {
    if (!A.alive[a] || A.owner[a] < 0) continue;
    const st = A.state[a], w = st === ST.siege ? 1.5 : st === ST.march ? 1 : 0.4;
    for (const i of G.near(A.x[a], A.z[a], R2)) {
      const d = Math.hypot(S.x[i] - A.x[a], S.z[i] - A.z[a]); if (d > R2) continue;
      S.threat[i] += w * A.count[a] / (S.pop(i) * 0.6 + 120) * (1 - d / R2);
    }
  }
  for (let i = 0; i < S.n; i++) { if (S.flags[i] & FLAG.evil) { S.threat[i] = 0; continue; } let t = S.threat[i]; if (W.wardAt && W.wardAt(S.x[i], S.z[i])) t *= 0.2; S.threat[i] = Math.min(1.5, t); }
}
export function fall(W, k, how = 'slain') {
  const l = W.lords[k]; if (!lordAlive(l)) return;
  l.fallen = true; l.fell = { at: W.hour, how };
  const A = W.A;
  for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === k) { A.state[a] = ST.rout; A.morale[a] = 0; }   // the host breaks and scatters
  const S = W.S; if (S.alive[l.sid] && S.owner[l.sid] === k) { S.owner[l.sid] = -1; }
  S.flags[l.sid] &= ~FLAG.evil;
  W.ev.push({ t: 'fall', lord: k, how, i: l.sid });
}
// near players: which regiments to show as how many real soldiers (src/realm/armies.js materializePlan)
export function regimentsNear(W, x, z, r) {
  const A = W.A, out = [];
  for (let a = 0; a < A.n; a++) if (A.alive[a] && Math.abs(A.x[a] - x) < r && Math.abs(A.z[a] - z) < r) out.push({ i: a, count: A.count[a], owner: A.owner[a], kind: A.kind[a], state: A.state[a] });
  return out;
}
export { materializePlan, KINDS, ST };
