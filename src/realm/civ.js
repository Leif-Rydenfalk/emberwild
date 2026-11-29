// The living civilization: one hour of every settlement in the world, and its caravans. Leif 2026-11-29: "the
// civilization should thrive and be simulated either way, but you give law and direction to your goals. People
// should work either way and build houses and expand and farm and have babies and schools to raise them."
//
// Each settlement, each hour, on its own:
//   people   children are born (adults, food, room in the houses), grow up into students where there are school
//            seats (skilled grown-ups) or straight into unskilled work, grown-ups age into elders, elders die;
//            hunger kills the weak first. A school with light and emeralds sends some students on as wizards.
//   work     the grown-ups not on watch split their hands between the fields, building (houses, fields, walls,
//            schools, mending harm), crafting goods and keeping the lamps lit, by need and by the settlement's
//            priorities (S.pri, 1 = its custom; laws multiply them, src/realm/law.js).
//   growth   crowded and thriving, a settlement grows a size (hamlet, village, town, city) and sends folk out to
//            found a daughter hamlet with a road home.
//   trade    every few hours a settlement with goods to spare sends a horse caravan down a road to the neighbour
//            that needs them most; it is paid in emeralds on arrival, and both thrive.
//   mood     prosperity follows food, goods, housing, light and safety; dread follows the threat the war writes
//            into S.threat (src/realm/war.js), less what light, walls and a watch keep away.
// Events are returned as plain rows { t, i, ... } (the live glue turns the few near players into signs and the
// rest into rumour). Pure: typed arrays and numbers (worker-friendly).
import { KIND, FLAG, P, NP, GEN, Grid } from './model.js';
import { rngOf } from '../lore/fragments.js';

export const CIV = {
  eat: 0.1,            // food a person eats per hour
  farm: 0.4,           // food a farmer grows per hour on a field
  fieldPer: 1,         // farmers one field keeps busy
  land: [80, 420],     // fields the land round a settlement holds (by its seed); beyond it a town lives on caravans of food
  craft: 0.12,         // goods a crafter makes per hour (times skill)
  birth: 0.0016,       // births per adult per hour at best (room and food bring it down)
  childH: 96, studentH: 72, adultH: 960, elderH: 240,   // hours in each age (a game day is 24)
  death: { child: 0.00003, adult: 0.00004 },
  houseCap: 5,         // people a house shelters
  housePrice: { wood: 10, stone: 4 }, houseWork: 30,    // materials and worker-hours per house
  fieldWork: 8, wallWork: 400, seatWork: 20, mendWork: 60,
  gather: 0.5,         // wood or stone a builder brings in per hour
  wizard: 0.004,       // share of graduates who go on as wizards at a lit school, per unit of the school law
  wizardCost: 2,       // emeralds a wizard's training costs
  grow: [40, 180, 700, Infinity, Infinity],             // pop at which a hamlet, village, town grows a size
  daughter: { crowd: 1.05, prosper: 0.55, pop: 45, gapH: 96, folk: 0.12, min: 260, max: 620, clear: 220, cap: 20000 },
  caravan: { everyH: 8, speed: 220, min: 30, share: 0.3, maxOut: 2, pay: 0.25, maxLive: 4000 },
  dread: { follow: 0.08, light: 0.35, walls: 0.25, watch: 0.4 },
  prosper: { follow: 0.02 },
};
const cl = x => (x < 0 ? 0 : x > 1 ? 1 : x);

// one hour (dtH hours, coarse steps allowed) for every settlement. W: { S, R, C, hour, ev[] }
// (i0, i1: a slice of the settlements, so the live glue can spread one hour over several game ticks; the last
// slice, i1 >= S.n, also runs the daughters and the caravans)
// tail = false: the last slice leaves the daughters and caravans to civTail (the live glue runs them as a phase of their own)
export function tickCiv(W, dtH = 1, i0 = 0, i1 = Infinity, tail = true) {
  const S = W.S, n = Math.min(S.n, i1), ev = W.ev || (W.ev = []), pri = S.pri;
  for (let i = i0; i < n; i++) {
    if (!S.alive[i]) continue;
    const pop = S.child[i] + S.student[i] + S.adult[i] + S.elder[i] + S.wizard[i];
    if (pop < 0.5) { if (!(S.flags[i] & FLAG.ruined)) { S.flags[i] |= FLAG.ruined; ev.push({ t: 'fallen', i, why: 'empty' }); } S.child[i] = S.student[i] = S.adult[i] = S.elder[i] = S.wizard[i] = 0; continue; }
    if (S.flags[i] & FLAG.ruined) { S.flags[i] &= ~FLAG.ruined; ev.push({ t: 'resettled', i }); }
    const o = i * NP, held = S.owner[i] >= 0;
    // ---- the watch: dread and the defence law put grown-ups on the walls
    const watchShare = Math.min(0.6, (0.04 + 0.3 * S.dread[i]) * pri[o + P.defence]);
    S.militia[i] += (S.adult[i] * watchShare - S.militia[i]) * Math.min(1, 0.1 * dtH);
    const hands = Math.max(0, S.adult[i] - S.militia[i] - S.levied[i]) * (held ? 0.6 : 1) + S.elder[i] * 0.15 + S.student[i] * 0.1;
    // ---- needs decide the split of hands
    const days = S.food[i] / Math.max(1, pop * CIV.eat * 24);
    const hunger = cl(1 - days / 3), crowd = pop / Math.max(1, S.houses[i] * CIV.houseCap);
    let wF = (0.35 + 0.9 * hunger) * pri[o + P.farm];
    let wB = (0.08 + 0.4 * cl(crowd - 0.8) + 0.3 * S.harm[i] + 0.1 * cl(S.dread[i] - S.walls[i])) * pri[o + P.labour];
    let wG = 0.22 * pri[o + P.trade] * (1 - 0.6 * hunger);
    let wL = (0.03 + 0.08 * S.dread[i]) * pri[o + P.light];
    const wS = 0.02 * pri[o + P.school] * (S.child[i] > S.school[i] ? 1 : 0.2);
    const sum = wF + wB + wG + wL + wS || 1;
    const farmers = hands * wF / sum, builders = hands * (wB + wS) / sum, crafters = hands * wG / sum, lamps = hands * wL / sum;
    // ---- food
    const fieldEff = Math.min(1, S.fields[i] * CIV.fieldPer / Math.max(1, farmers));
    const grown = farmers * fieldEff * CIV.farm * (0.6 + 0.4 * S.skill[i]) * (1 - 0.3 * S.dread[i]) * (1 - 0.5 * S.harm[i]) * dtH;
    S.food[i] += grown - pop * CIV.eat * dtH;
    if (held) { const tithe = Math.max(0, S.food[i]) * 0.02 * dtH; S.food[i] -= tithe; S.goods[i] *= 1 - 0.02 * dtH; }
    let starved = 0;
    if (S.food[i] < 0) {          // famine: the weak first
      const short = -S.food[i] / CIV.eat / 24;       // people-days unfed
      starved = Math.min(pop * 0.02 * dtH, short * 0.05);
      takeWeak(S, i, starved); S.food[i] = 0;
      S.grief[i] = cl(S.grief[i] + starved / Math.max(1, pop) * 4);
      if (starved >= 1 && (W.hour % 24 === 0)) ev.push({ t: 'famine', i, n: starved });
    }
    // ---- work: gathering and building
    const bw = builders * dtH;
    S.wood[i] += bw * CIV.gather * 0.6; S.stone[i] += bw * CIV.gather * 0.4;
    let work = bw;
    if (S.harm[i] > 0) { const m = Math.min(S.harm[i], work * 0.5 / CIV.mendWork); S.harm[i] -= m; work -= m * CIV.mendWork; }
    if (crowd > 0.85 && work > 0) {
      const can = Math.min(work / CIV.houseWork, S.wood[i] / CIV.housePrice.wood, S.stone[i] / CIV.housePrice.stone);
      if (can > 0) { const before = Math.floor(S.houses[i]); S.houses[i] += can; S.wood[i] -= can * CIV.housePrice.wood; S.stone[i] -= can * CIV.housePrice.stone; work -= can * CIV.houseWork; if (Math.floor(S.houses[i]) > before) ev.push({ t: 'built', i, what: 'house', n: Math.floor(S.houses[i]) - before }); }
    }
    if (farmers > S.fields[i] * CIV.fieldPer * 0.9 && work > 0 && S.fields[i] < landOf(S, i)) { const f = Math.min(work * 0.5 / CIV.fieldWork, farmers * 0.05); S.fields[i] += f; work -= f * CIV.fieldWork; }
    if (work > 0 && S.child[i] + S.student[i] > S.school[i] && S.kind[i] >= KIND.village) { const f = Math.min(work * 0.3 / CIV.seatWork, 1) * pri[o + P.school]; const before = S.school[i]; S.school[i] += f; work -= f * CIV.seatWork; if (before < 1 && S.school[i] >= 1) ev.push({ t: 'built', i, what: 'school' }); }
    const wallWant = cl(0.1 + S.dread[i] * 0.9) * Math.min(2, pri[o + P.defence]) * (S.kind[i] >= KIND.town ? 1 : 0.6);
    if (work > 0 && S.walls[i] < wallWant && S.stone[i] > 20) { const f = Math.min(work * 0.6 / CIV.wallWork, S.stone[i] / 2000); S.walls[i] += f; S.stone[i] -= f * 1000; work -= f * CIV.wallWork; }
    // ---- goods and light
    S.goods[i] += crafters * CIV.craft * (0.4 + S.skill[i]) * dtH;
    S.light[i] += (cl(lamps / Math.max(1, pop * 0.035)) - S.light[i]) * Math.min(1, 0.02 * dtH);
    S.emerald[i] += Math.max(0, S.goods[i] - pop * 3) * 0.0005 * dtH;      // goods sold to wayfarers
    // ---- people: births and ages
    const room = cl((1.25 - crowd) * 2), fed = cl(days / 2);
    const born = S.adult[i] * CIV.birth * room * fed * (0.4 + S.prosper[i]) * (1 - 0.5 * S.dread[i]) * dtH;
    const c2 = S.child[i] / CIV.childH * dtH, s2 = S.student[i] / CIV.studentH * dtH, a2 = S.adult[i] / CIV.adultH * dtH, e2 = S.elder[i] / CIV.elderH * dtH;
    const seats = cl((S.school[i] - S.student[i]) / Math.max(1, c2 * CIV.studentH)) * (S.school[i] > 0 ? 1 : 0);
    const toSchool = c2 * seats, toWork = c2 - toSchool;
    const lit = S.light[i] > 0.5 && S.school[i] >= 1 && S.emerald[i] > CIV.wizardCost;
    const wiz = lit ? Math.min(s2 * cl(CIV.wizard * pri[o + P.school] * pri[o + P.light] * (0.5 + S.faith[i])) , S.emerald[i] / CIV.wizardCost) : 0;
    S.child[i] += born - c2 - S.child[i] * CIV.death.child * dtH;
    S.student[i] += toSchool - s2;
    const grads = s2 - wiz, nA = S.adult[i] + grads + toWork;
    S.skill[i] = cl((S.skill[i] * S.adult[i] + 0.85 * grads + 0.2 * toWork) / Math.max(1, nA));
    S.adult[i] = nA - a2 - S.adult[i] * CIV.death.adult * dtH;
    S.elder[i] += a2 - e2;
    S.wizard[i] += wiz - S.wizard[i] / (CIV.adultH + CIV.elderH) * dtH; S.emerald[i] -= wiz * CIV.wizardCost;
    if (born >= 0.5 && (W.hour % 24 === 6)) ev.push({ t: 'born', i, n: born * 24 / dtH });
    // ---- mood
    const safe = 1 - S.dread[i], goodsPC = cl(S.goods[i] / Math.max(1, pop) / 2);
    const target = 0.28 * cl(days / 4) + 0.2 * goodsPC + 0.2 * safe + 0.14 * cl(1.2 - crowd) + 0.1 * S.light[i] + 0.08 * cl(S.emerald[i] / Math.max(1, pop)) - 0.3 * S.harm[i] - (held ? 0.25 : 0);
    S.prosper[i] += (cl(target) - S.prosper[i]) * Math.min(1, CIV.prosper.follow * dtH);
    const D = CIV.dread, keepOff = D.light * S.light[i] + D.walls * S.walls[i] + D.watch * cl(S.militia[i] / Math.max(1, pop) * 5);
    S.dread[i] += (cl(S.threat[i] * (1 - keepOff) + (held ? 0.6 : 0) + 0.3 * S.grief[i]) - S.dread[i]) * Math.min(1, D.follow * dtH);
    S.grief[i] *= Math.max(0, 1 - 0.01 * dtH);
    // ---- size
    const pop2 = pop + born - starved;
    if (S.kind[i] < KIND.castle && pop2 > CIV.grow[S.kind[i]] && S.kind[i] !== KIND.castle) {
      const k = S.kind[i] === KIND.town ? KIND.city : S.kind[i] + 1; S.kind[i] = k; ev.push({ t: 'grown', i, kind: k });
    }
  }
  if (tail && i1 >= S.n) civTail(W, dtH);
}
export function civTail(W, dtH = 1) { daughters(W, dtH); caravans(W, dtH); }
export const landOf = (S, i) => CIV.land[0] + (CIV.land[1] - CIV.land[0]) * (((S.seed[i] >>> 8) & 255) / 255) * (S.kind[i] >= 3 ? 1.5 : 1);
// the weak die first: elders, children, then grown-ups
export function takeWeak(S, i, n) {
  for (const k of ['elder', 'child', 'student', 'adult', 'wizard']) { if (n <= 0) break; const t = Math.min(S[k][i], n * (k === 'adult' ? 1 : 0.6)); S[k][i] -= t; n -= t; }
  if (n > 0) for (const k of ['elder', 'child', 'student', 'adult', 'wizard']) { const t = Math.min(S[k][i], n); S[k][i] -= t; n -= t; }
}
// people move (refugees, settlers, levies): a share of each age from a to b (b < 0: they are lost)
export function movePeople(S, a, b, n) {
  const pop = S.child[a] + S.student[a] + S.adult[a] + S.elder[a]; if (pop <= 0 || n <= 0) return 0;
  const f = Math.min(1, n / pop);
  for (const k of ['child', 'student', 'adult', 'elder']) { const t = S[k][a] * f; S[k][a] -= t; if (b >= 0) S[k][b] += t; }
  return pop * f;
}

// ---------- daughters: a crowded, thriving settlement founds a hamlet nearby ----------
function daughters(W, dtH) {
  const S = W.S, D = CIV.daughter;
  if (S.n >= D.cap || (W.hour | 0) % 6 !== 0) return;
  const G = W.G || (W.G = Grid.of(S));
  for (let i = 0, n = S.n; i < n; i++) {
    if (!S.alive[i] || S.owner[i] >= 0 || S.flags[i] & (FLAG.evil | FLAG.deep)) continue;
    const pop = S.pop(i), crowd = pop / Math.max(1, S.houses[i] * CIV.houseCap);
    const full = S.fields[i] >= landOf(S, i) * 0.95 && S.food[i] < pop * CIV.eat * 24 * 2;
    if ((crowd < D.crowd && !full) || S.prosper[i] < D.prosper || pop < D.pop || W.hour - S.founded[i] < D.gapH || S.dread[i] > 0.5) continue;
    const r = rngOf((S.seed[i] ^ (W.hour | 0) * 2654435761) | 0);
    let spot = null;
    for (let k = 0; k < 6 && !spot; k++) {
      const a = r() * Math.PI * 2, d = D.min + r() * (D.max - D.min), x = S.x[i] + Math.cos(a) * d, z = S.z[i] + Math.sin(a) * d;
      if (W.landOk && !W.landOk(x, z)) continue;
      let clear = true; for (const j of G.near(x, z, D.clear)) if (S.alive[j] && Math.hypot(S.x[j] - x, S.z[j] - z) < D.clear) { clear = false; break; }
      if (clear) spot = { x, z };
    }
    S.founded[i] = W.hour;                   // (tried: next try a few days on)
    if (!spot) continue;
    const j = S.add({ x: spot.x, z: spot.z, y: S.y[i], kind: KIND.hamlet, seed: (S.seed[i] * 31 + (W.hour | 0)) | 0, mother: i, flags: FLAG.daughter, skill: S.skill[i] * 0.9, prosper: 0.35, light: 0.2, founded: W.hour, food: 0, houses: 2, fields: 2 });
    const moved = movePeople(S, i, j, pop * D.folk);
    S.food[j] = moved * 4; S.food[i] -= Math.min(S.food[i], moved * 4); S.wood[j] = 30; S.wood[i] = Math.max(0, S.wood[i] - 30);
    for (let p = 0; p < NP; p++) S.pri[j * NP + p] = S.pri[i * NP + p];     // a daughter keeps her mother's laws
    G.put(j, spot.x, spot.z); W.R.add(i, j);
    W.ev.push({ t: 'founded', i: j, from: i, n: moved });
  }
}

// ---------- caravans ----------
// a caravan's road length in blocks and the hours it takes
export const roadLen = (S, a, b) => Math.hypot(S.x[a] - S.x[b], S.z[a] - S.z[b]) * 1.25;
function caravans(W, dtH) {
  const S = W.S, R = W.R, C = W.C, K = CIV.caravan, ev = W.ev;
  // on the road
  for (let c = 0; c < C.n; c++) {
    if (!C.alive[c]) continue;
    C.t[c] += K.speed * dtH / Math.max(1, C.len[c]);
    if (C.t[c] < 1) continue;
    const a = C.from[c], b = C.to[c];
    if (S.alive[b] && !(S.flags[b] & FLAG.ruined)) {
      S.goods[b] += C.goods[c]; S.food[b] += C.food[c];
      const pay = (C.goods[c] + C.food[c] * 0.5) * K.pay; const paid = Math.min(pay, S.emerald[b] * 0.5 + pay * 0.2);
      S.emerald[b] -= Math.min(S.emerald[b], paid); S.emerald[a] += paid + C.emerald[c];
      S.prosper[a] = cl(S.prosper[a] + 0.01); S.prosper[b] = cl(S.prosper[b] + 0.01);
      ev.push({ t: 'caravan', i: b, from: a, c: C.id[c], goods: C.goods[c], food: C.food[c] });
    } else { S.goods[a] += C.goods[c] * 0.5; }
    C.kill(c);
  }
  // departures: each settlement every few hours, staggered
  const every = K.everyH, h = W.hour | 0;
  if (C.live() >= K.maxLive) return;
  const outN = W._out && W._out.length >= S.n ? W._out.fill(0) : (W._out = new Uint8Array(S.cap));
  for (let c = 0; c < C.n; c++) if (C.alive[c] && C.from[c] < outN.length) outN[C.from[c]]++;
  for (let i = 0; i < S.n; i++) {
    if (!S.alive[i] || (i + h) % every !== 0 || S.flags[i] & FLAG.ruined) continue;
    const pop = S.pop(i), spare = S.goods[i] - pop * 1.2, spareFood = S.food[i] - pop * CIV.eat * 24 * 4;
    if (spare < K.min && spareFood < K.min * 4) continue;
    if (S.owner[i] >= 0) continue;
    const tradeP = S.pri[i * NP + P.trade]; if (tradeP <= 0.05) continue;
    if (outN[i] >= K.maxOut * Math.max(1, tradeP)) continue;
    let best = -1, bs = 0;
    for (const j of R.neighbours(i, S.n)) {
      if (!S.alive[j] || S.flags[j] & FLAG.ruined || S.owner[j] >= 0) continue;
      if ((S.flags[j] & FLAG.evil) !== (S.flags[i] & FLAG.evil)) continue;      // the dark trades with the dark
      const pj = Math.max(1, S.pop(j)), needG = cl(1 - S.goods[j] / (pj * 2)), needF = cl(1 - S.food[j] / (pj * CIV.eat * 24 * 3));
      const sc = (needG * (spare > 0 ? 1 : 0) + needF * (spareFood > 0 ? 1.5 : 0) + 0.1) * (1 - 0.6 * S.threat[j]) * (S.pri[j * NP + P.trade]) / (1 + roadLen(S, i, j) / 1500);
      if (sc > bs) { bs = sc; best = j; }
    }
    if (best < 0) continue;
    const goods = Math.max(0, spare) * K.share, food = Math.max(0, spareFood) * K.share * 0.5;
    if (goods + food < K.min) continue;
    S.goods[i] -= goods; S.food[i] -= food;
    const id = (W.nextCaravan = (W.nextCaravan || 0) + 1);
    C.add({ from: i, to: best, len: roadLen(S, i, best), goods, food, horses: Math.max(1, Math.min(12, Math.round((goods + food) / 60))), guards: Math.round(Math.min(8, S.militia[i] * 0.1 * S.pri[i * NP + P.defence])), id });
    ev.push({ t: 'depart', i, to: best, c: id });
  }
}
export { GEN };
