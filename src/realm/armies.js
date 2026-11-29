// Huge armies in aggregate: regiments, not entities. A regiment is one row in a struct-of-arrays store (typed
// arrays: position, goal, count, kind, owner, morale, supply, state), so a million soldiers across the world are a
// few thousand rows and one hour of the whole world's war is one pass over them (well under a millisecond).
// `tickRegiments` touches only the typed arrays and plain numbers: it can run as is in a Worker (transfer the
// buffers), and the live glue (index.js) runs it in-line once per in-game hour. Battles far from the player are
// resolved abstractly by `battle` (Lanchester's square law in rounds, with the squad's morale rules from
// src/army/squad.js deciding who breaks); near the player a capped number of real entities stands in for the
// regiments (`materializePlan`, proportional representation: each entity carries count/n soldiers).
// Pure logic: no DOM, no three.js, no world.
import { morale as squadMorale, SQUAD } from '../army/squad.js';
import { armorReduce } from '../balance.js';

// unit kinds: one row each, abstract stats close to their mobs (src/mobs/raiders.js, empire.js)
//   hp, dmg per blow, armor points, ranged (blows land from range: first rounds), speed (blocks per in-game hour,
//   an army on the march), mob (the entity that stands in for it near the player), wiz (counts as a wizard)
export const KINDS = [
  { key: 'levy',     hp: 24,  dmg: 4,  armor: 0, ranged: false, speed: 160, mob: 'reaver' },
  { key: 'archer',   hp: 24,  dmg: 4,  armor: 0, ranged: true,  speed: 160, mob: 'reaver' },
  { key: 'cleaver',  hp: 24,  dmg: 9,  armor: 2, ranged: false, speed: 150, mob: 'cleaver' },
  { key: 'ironhorn', hp: 100, dmg: 12, armor: 6, ranged: false, speed: 120, mob: 'ironhorn' },
  { key: 'magus',    hp: 24,  dmg: 7,  armor: 0, ranged: true,  speed: 150, mob: 'gloom_magus', wiz: true },
  { key: 'hexwright', hp: 24, dmg: 8,  armor: 0, ranged: true,  speed: 140, mob: 'hexwright', wiz: true },
  { key: 'captain',  hp: 24,  dmg: 5,  armor: 4, ranged: false, speed: 160, mob: 'reaver_captain' },
  { key: 'militia',  hp: 20,  dmg: 3,  armor: 2, ranged: false, speed: 100, mob: 'hearthfolk' },   // defenders
  { key: 'golem',    hp: 100, dmg: 15, armor: 8, ranged: false, speed: 60,  mob: 'bellward' },   // defenders
  { key: 'wizard',   hp: 24,  dmg: 9,  armor: 2, ranged: true,  speed: 150, mob: 'hearthfolk', wiz: true },   // the realm's wizards (light against the dark)
  { key: 'soldier',  hp: 24,  dmg: 6,  armor: 6, ranged: false, speed: 140, mob: 'hearthfolk' },             // a levied soldier of the realm
];
export const KIND = Object.fromEntries(KINDS.map((k, i) => [k.key, i]));
// one soldier's fighting worth: damage it deals per round and the punishment it takes (hp through armour)
const POW = KINDS.map(k => k.dmg * (k.ranged ? 1.25 : 1));
const TOUGH = KINDS.map(k => k.hp * k.dmg / Math.max(0.5, armorReduce(k.dmg, k.armor)));
export const powerOfKind = i => POW[i];

export const ST = { idle: 0, march: 1, siege: 2, battle: 3, retreat: 4, rout: 5, garrison: 6, live: 7 };
export const REG = { max: 2000, supplyDays: 4, desert: 0.01, moraleBack: 0.01, routSpeed: 1.3, routLoss: 0.02 };

// ---------- the regiment store (struct of arrays) ----------
export class Regiments {
  constructor(cap = 256) { this.n = 0; this.free = []; this.alloc(cap); }
  alloc(cap) {
    const old = this.cap ? this : null; this.cap = cap;
    const F64 = ['x', 'z', 'tx', 'tz'], F32 = ['count', 'morale', 'supply', 'slow'], I32 = ['owner', 'camp'], U8 = ['kind', 'state', 'alive'];
    for (const k of F64) { const a = new Float64Array(cap); if (old?.[k]) a.set(old[k]); this[k] = a; }
    for (const k of F32) { const a = new Float32Array(cap); if (old?.[k]) a.set(old[k]); this[k] = a; }
    for (const k of I32) { const a = new Int32Array(cap); if (old?.[k]) a.set(old[k]); this[k] = a; }
    for (const k of U8) { const a = new Uint8Array(cap); if (old?.[k]) a.set(old[k]); this[k] = a; }
  }
  add(o) {
    let i = this.free.length ? this.free.pop() : this.n++;
    if (i >= this.cap) this.alloc(this.cap * 2);
    this.x[i] = o.x; this.z[i] = o.z; this.tx[i] = o.tx ?? o.x; this.tz[i] = o.tz ?? o.z;
    this.count[i] = o.count; this.morale[i] = o.morale ?? 1; this.supply[i] = o.supply ?? 1; this.slow[i] = 1;
    this.owner[i] = o.owner ?? -1; this.camp[i] = o.camp ?? -1; this.kind[i] = o.kind ?? 0; this.state[i] = o.state ?? ST.idle; this.alive[i] = 1;
    return i;
  }
  kill(i) { if (!this.alive[i]) return; this.alive[i] = 0; this.count[i] = 0; this.camp[i] = -1; this.free.push(i); }
  *live() { for (let i = 0; i < this.n; i++) if (this.alive[i]) yield i; }
  total(owner = null) { let s = 0; for (let i = 0; i < this.n; i++) if (this.alive[i] && (owner === null || this.owner[i] === owner)) s += this.count[i]; return s; }
  // compact plain form for the world save (only living rows)
  save() {
    const rows = [];
    for (let i = 0; i < this.n; i++) if (this.alive[i]) rows.push([+this.x[i].toFixed(1), +this.z[i].toFixed(1), +this.tx[i].toFixed(1), +this.tz[i].toFixed(1), Math.round(this.count[i]), +this.morale[i].toFixed(3), +this.supply[i].toFixed(3), this.owner[i], this.camp[i], this.kind[i], this.state[i] === ST.live ? ST.march : this.state[i]]);
    return rows;
  }
  static load(rows) {
    const R = new Regiments(Math.max(256, (rows?.length || 0) * 2));
    for (const r of rows || []) { const [x, z, tx, tz, count, morale, supply, owner, camp, kind, state] = r; R.add({ x, z, tx, tz, count, morale, supply, owner, camp, kind, state }); }
    return R;
  }
}

// ---------- the hour of the whole world's armies (worker-friendly: typed arrays and numbers only) ----------
// home: Float64Array [x0, z0, x1, z1, ...] the seat of owner k; homeR: its domain radius. ward: Float64Array
// [x, z, r, ...] the beacons' wards (morale and supply bleed inside them). Returns soldiers lost to desertion.
export function tickRegiments(R, dtH, home, homeR = 900, ward = null) {
  let lost = 0;
  const n = R.n, X = R.x, Z = R.z, TX = R.tx, TZ = R.tz, C = R.count, M = R.morale, S = R.supply, K = R.kind, A = R.alive, T = R.state, O = R.owner, SL = R.slow;
  const W = ward ? ward.length / 3 : 0;
  for (let i = 0; i < n; i++) {
    if (!A[i]) continue;
    const st = T[i]; if (st === ST.live) continue;            // the live glue moves materialized regiments
    // move toward the goal
    if (st === ST.march || st === ST.retreat || st === ST.rout) {
      const dx = TX[i] - X[i], dz = TZ[i] - Z[i], d = Math.sqrt(dx * dx + dz * dz);
      if (d > 0.5) { const s = Math.min(d, KINDS[K[i]].speed * dtH * SL[i] * (st === ST.rout ? REG.routSpeed : 1)); X[i] += dx / d * s; Z[i] += dz / d * s; }
    }
    // supply: full at home, bleeds away from it; hunger thins the ranks
    const o = O[i] * 2, hx = o >= 0 ? home[o] : X[i], hz = o >= 0 ? home[o + 1] : Z[i];
    const hdx = X[i] - hx, hdz = Z[i] - hz, atHome = hdx * hdx + hdz * hdz < homeR * homeR;
    if (atHome) S[i] = Math.min(1, S[i] + dtH / 12);
    else S[i] = Math.max(0, S[i] - dtH / (24 * REG.supplyDays));
    let mo = M[i] + (S[i] > 0.2 ? REG.moraleBack : -REG.moraleBack * 2) * dtH;
    if (O[i] >= 0) for (let k = 0; k < W; k++) { const wx = X[i] - ward[k * 3], wz = Z[i] - ward[k * 3 + 1], wr = ward[k * 3 + 2]; if (wx * wx + wz * wz < wr * wr) { mo -= 0.03 * dtH; S[i] = Math.max(0, S[i] - dtH / 24); } }
    M[i] = mo < 0 ? 0 : mo > 1 ? 1 : mo;
    if (S[i] <= 0 || st === ST.rout) { const d = C[i] * (st === ST.rout ? REG.routLoss : REG.desert) * dtH; C[i] -= d; lost += d; }
    if (C[i] < 1) R.kill(i);
  }
  return lost;
}

// ---------- abstract battle ----------
// sides: [{ kind, count, morale? }] (regiments or stand-ins); wall: the defenders' walls multiply their toughness.
// Rounds of Lanchester's square law: each side's casualties = the other's power / its own toughness. Morale per
// side from squad.js's morale() (the odds, the losses, its health), and below SQUAD.breakMorale a side breaks and
// routs (the winner cuts down a share of the fleeing). Returns { winner: 'a'|'b'|'none', lossA, lossB, rounds,
// a: [survivors per input row], b: [...] }.
export function battle(a, b, { wallB = 1, maxRounds = 60, rate = 0.08, boldA = 0, boldB = 0 } = {}) {
  const A = a.map(r => ({ kind: r.kind, n: r.count, m: r.morale ?? 1 })), B = b.map(r => ({ kind: r.kind, n: r.count, m: r.morale ?? 1 }));
  const startA = A.reduce((s, r) => s + r.n, 0), startB = B.reduce((s, r) => s + r.n, 0);
  const side = (L) => { let n = 0, p = 0, t = 0, m = 0; for (const r of L) { n += r.n; p += r.n * POW[r.kind]; t += r.n * TOUGH[r.kind]; m += r.n * r.m; } return { n, p, t: n ? t / n : 1, m: n ? m / n : 0 }; };
  const take = (L, dead) => { const n = L.reduce((s, r) => s + r.n, 0); if (n <= 0) return; const f = Math.min(1, dead / n); for (const r of L) r.n -= r.n * f; };
  let round = 0, winner = 'none';
  for (; round < maxRounds; round++) {
    const sa = side(A), sb = side(B);
    if (sa.n < 1 || sb.n < 1) break;
    const ranged = round < 2;
    const pA = ranged ? A.reduce((s, r) => s + (KINDS[r.kind].ranged ? r.n * POW[r.kind] : 0), 0) : sa.p;
    const pB = ranged ? B.reduce((s, r) => s + (KINDS[r.kind].ranged ? r.n * POW[r.kind] : 0), 0) : sb.p;
    const deadB = rate * pA * (0.6 + 0.4 * sa.m) / (sb.t * wallB), deadA = rate * pB * (0.6 + 0.4 * sb.m) / sa.t;
    take(B, deadB * 0.2); take(A, deadA * 0.2);
    // morale: the squad's rule, with the odds scaled to its four-soldier window
    const na = side(A).n, nb = side(B).n, tot = na + nb || 1;
    const mA = squadMorale({ leaderNear: A.some(r => r.kind === KIND.captain && r.n >= 1), allies: 8 * na / tot, foes: 8 * nb / tot, lost: 10 * (1 - na / startA), health: 0.6 + 0.4 * (na / startA), bold: boldA });
    const mB = squadMorale({ leaderNear: B.some(r => r.kind === KIND.captain && r.n >= 1), allies: 8 * nb / tot, foes: 8 * na / tot, lost: 10 * (1 - nb / startB), health: 0.6 + 0.4 * (nb / startB), bold: boldB + (wallB > 1 ? 0.1 : 0) });
    for (const r of A) r.m = Math.min(r.m, mA); for (const r of B) r.m = Math.min(r.m, mB);
    if (mA < SQUAD.breakMorale && mA <= mB) { winner = 'b'; take(A, na * 0.15); break; }
    if (mB < SQUAD.breakMorale) { winner = 'a'; take(B, nb * 0.15); break; }
  }
  const na = side(A).n, nb = side(B).n;
  if (winner === 'none') winner = na >= 1 && nb < 1 ? 'a' : nb >= 1 && na < 1 ? 'b' : 'none';
  return { winner, rounds: round, lossA: startA - na, lossB: startB - nb, a: A.map(r => Math.max(0, r.n)), b: B.map(r => Math.max(0, r.n)) };
}
export const sidePower = L => L.reduce((s, r) => s + r.count * POW[r.kind] * Math.sqrt(TOUGH[r.kind]), 0);

// ---------- materialization: how many real entities stand in for which regiment near the player ----------
// regs: [{ i, count }] the regiments in range; cap: the most entities the whole war may put near players.
// Each regiment gets a share proportional to its soldiers (at least one while it has any, never more than its
// count); each entity carries rep = count / n soldiers (a death costs the regiment rep soldiers).
export function materializePlan(regs, cap = 24) {
  const live = regs.filter(r => r.count >= 1);
  const total = live.reduce((s, r) => s + r.count, 0); if (!total || cap <= 0) return [];
  live.sort((a, b) => b.count - a.count);
  const out = []; let used = 0;
  for (const r of live) {
    if (used >= cap) break;
    const n = Math.max(1, Math.min(Math.floor(r.count), Math.round(cap * r.count / total), cap - used));
    out.push({ i: r.i, n, rep: r.count / n }); used += n;
  }
  return out;
}
