// Law and direction: what you write, seal and send, and how the settlements answer. Leif 2026-11-29: "You do law and
// order using books and the enchanting table too: holy sacred law on books, which act as the enchants of the village
// and world as they are sent out and given to your scouts and mailmen. You need lots of power for the books to have
// any credibility; the more powerful you are, the more people listen and give you more power." ... "Signed with
// diamonds and gold: your sigil plus your power ... That's one law."
//
//   terms     a law's words are read for what it asks (LAWS: trade, defence, labour, farm, light, school, sanctuary,
//             levy, tithe, roads); a symbol laid beside it in the grid adds its term (a torch: light). `readTerms`.
//   sealing   the sigil's power (0..1, src/realm/items.js: diamonds and gold, empowered at the enchanting table
//             with XP and magic power) is the law's authority; the medium weighs it (word < paper < scroll <
//             book < law, standing.js MEDIUM).
//   a law     delivered to a settlement's lectern (or carried there by a messenger) it becomes one of the
//             settlement's laws (at most LAW.max): each term multiplies a priority row of its own simulation
//             (S.pri, civ.js): 1 + LAW.gain * authority * obedience. Obedience is the settlement's willingness
//             (standing.js willing with the order { verb: 'law', authority, from }) and it is reviewed every day:
//             a law nobody believes fades; a law obeyed feeds your power back (the loop: `obeyed` per day).
//   a writ    a one-off order on paper: it posts jobs to the settlement's work queue (W.jobs): build walls, raise a
//             levy, muster wizards, march to a place, send tribute, lay a road, send a scout. People take jobs by
//             willingness and free hands (standing x authority); progress is hours of work; done, the job acts on
//             the model (walls, regiments of your realm, a road, emeralds carried to you, a scout who comes back
//             with a map).
//   posts     a writ or law handed to a messenger walks the roads at a walker's pace (W.posts) and is delivered.
//   scouts    walk out in a direction, see the land, the settlements and the hosts, and come back (W.scouts):
//             the live glue turns what they saw into a drawn chart (src/realm/scouting.js).
// Pure: no DOM, no world. ctx.willing(i, order) -> 0..1 comes from standing.js (the live glue binds it).
import { P, NP, FLAG, KIND } from './model.js';
import { REALM, WAR } from './war.js';
import { ST, KIND as UK } from './armies.js';
import { movePeople } from './civ.js';

export const LAW = { max: 4, gain: 1.6, fade: 0.08, keep: 0.2, obeyed: 2 };
// the words (and symbols) a law is read for
export const LAWS = {
  trade:     { p: P.trade,     words: ['trade', 'market', 'caravan', 'merchant', 'goods', 'commerce'], symbols: ['lumen_shard', 'lumen_block'] },
  defence:   { p: P.defence,   words: ['defend', 'defence', 'defense', 'wall', 'walls', 'watch', 'militia', 'guard', 'arms'], symbols: ['shield', 'iron_sword', 'stone_sword'] },
  labour:    { p: P.labour,    words: ['build', 'labour', 'labor', 'work', 'house', 'houses', 'mason'], symbols: ['bricks', 'stone_bricks', 'cobblestone'] },
  farm:      { p: P.farm,      words: ['farm', 'harvest', 'sow', 'field', 'fields', 'bread', 'grain', 'granary'], symbols: ['wheat', 'wheat_seeds', 'bread'] },
  light:     { p: P.light,     words: ['light', 'lamp', 'lamps', 'torch', 'torches', 'lantern', 'dawn', 'darkness', 'dark'], symbols: ['torch', 'lantern', 'glow_lamp', 'sunshard'] },
  school:    { p: P.school,    words: ['school', 'teach', 'learn', 'learning', 'wizard', 'wizards', 'magic', 'study', 'children'], symbols: ['book', 'bookshelf'] },
  sanctuary: { p: P.sanctuary, words: ['sanctuary', 'refuge', 'refugee', 'refugees', 'shelter', 'welcome', 'mercy'], symbols: ['hearth_bell', 'bed'] },
  levy:      { p: P.levy,      words: ['levy', 'soldier', 'soldiers', 'muster', 'army', 'host', 'march'], symbols: ['war_horn', 'iron_axe'] },
  tithe:     { p: P.tithe,     words: ['tithe', 'tribute', 'tax', 'taxes', 'emeralds', 'gold'], symbols: ['gold_ingot'] },
  roads:     { p: P.roads,     words: ['road', 'roads', 'path', 'paths', 'bridge', 'highway'], symbols: ['gravel', 'trodden_path'] },
};
export const LAW_KEYS = Object.keys(LAWS);
// a writ's verbs (one-off jobs) and the work they take (worker-hours per unit)
export const VERBS = {
  walls:   { words: ['walls', 'wall', 'fortify', 'palisade'], need: 600, standing: 'build' },
  levy:    { words: ['levy', 'muster', 'soldiers', 'raise', 'army'], need: 200, standing: 'fight' },
  wizards: { words: ['wizards', 'wizard', 'mages', 'magi'], need: 150, standing: 'fight' },
  march:   { words: ['march', 'go to', 'attack', 'free', 'relieve'], need: 20, standing: 'march' },
  defend:  { words: ['defend', 'hold', 'garrison', 'protect'], need: 20, standing: 'defend' },
  tribute: { words: ['tribute', 'send', 'emeralds', 'gifts', 'tithe'], need: 40, standing: 'tribute' },
  road:    { words: ['road', 'path', 'connect'], need: 300, standing: 'build' },
  scout:   { words: ['scout', 'explore', 'map', 'chart', 'find'], need: 10, standing: 'scout' },
  build:   { words: ['build', 'houses', 'school', 'raise houses'], need: 400, standing: 'build' },
  light:   { words: ['light', 'lamps', 'torches'], need: 120, standing: 'help' },
  // ambassadors: settlers sent out to found a hamlet (or a farmstead) of your realm (foundColony below)
  found:   { words: ['found', 'settle', 'colony', 'colonies', 'outpost', 'ambassador', 'ambassadors', 'embassy', 'homestead', 'farmstead', 'settlement'], need: 240, standing: 'build' },
};
// a colony: COLONY.min..max blocks out from the settlement that sends it (the way the order points, toward the place
// it names, else outward from spawn), clear of every other settlement; COLONY.settlers people go
export const COLONY = { min: 240, max: 520, clear: 200, settlers: 12, minAdults: 20, food: 4, wood: 30 };
const cl = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9 ,.\n'-]/g, ' ');

// what a text (and symbol items) asks for: { terms: { light: 1, ... }, verbs: [{ verb, n?, to? }], to? }
export function readTerms(text, symbols = [], names = null) {
  const t = norm(text), words = new Set(t.split(/[^a-z]+/).filter(Boolean)), terms = {};
  for (const [k, L] of Object.entries(LAWS)) {
    let n = 0; for (const w of L.words) if (words.has(w)) n++;
    for (const s of symbols) if (L.symbols.includes(s)) n++;
    if (n) terms[k] = Math.min(2, n);
  }
  const verbs = [];
  for (const [v, V] of Object.entries(VERBS)) if (V.words.some(w => (w.includes(' ') ? t.includes(w) : words.has(w)))) {
    const m = t.match(new RegExp('(\\d{1,7})\\s*(?:' + V.words.map(w => w.replace(' ', '\\s+')).join('|') + ')')) || t.match(new RegExp('(?:' + V.words.map(w => w.replace(' ', '\\s+')).join('|') + ')\\s*(\\d{1,7})'));
    verbs.push({ verb: v, n: m ? +m[1] : null, ...(v === 'found' && /farm|field|harvest|grain/.test(t) ? { farm: true } : {}) });
  }
  // a place named in the text (to <name>, or any known settlement name)
  let to = null;
  if (names) { for (const [name, i] of names) if (name.length > 2 && t.includes(name.toLowerCase())) { to = i; break; } }
  const dir = /\bnorth\b/.test(t) ? [0, -1] : /\bsouth\b/.test(t) ? [0, 1] : /\beast\b|sunrise/.test(t) ? [1, 0] : /\bwest\b|sunset/.test(t) ? [-1, 0] : null;
  return { terms, verbs, to, dir };
}

// ---------- laws on a settlement ----------
// W.laws: { [i]: [{ terms, a, from, by, at, obey }] }
export function deliverLaw(W, i, law, willingness = 1) {
  const L = (W.laws ||= {})[i] ||= [];
  const rec = { terms: { ...law.terms }, a: cl(law.a ?? 0), from: law.from || 'law', by: law.by ?? null, at: W.hour, obey: cl(willingness), title: law.title || null };
  L.push(rec); if (L.length > LAW.max) L.shift();
  applyLaws(W, i);
  W.ev.push({ t: 'law', i, terms: Object.keys(rec.terms), a: rec.a, obey: rec.obey });
  return rec;
}
// recompute settlement i's priority rows from its laws
export function applyLaws(W, i) {
  const S = W.S, L = W.laws?.[i] || [];
  for (let p = 0; p < NP; p++) S.pri[i * NP + p] = 1;
  for (const l of L) for (const [k, n] of Object.entries(l.terms)) {
    const row = LAWS[k]?.p; if (row === undefined) continue;
    S.pri[i * NP + row] *= 1 + LAW.gain * l.a * l.obey * Math.min(2, n) / (n > 1 ? 1.5 : 1);
  }
}
// once a game day: obedience is reviewed; returns the obedience-weighted count (it feeds the lawgiver's power)
export function reviewLaws(W, ctx) {
  let obeyed = 0;
  for (const [si, L] of Object.entries(W.laws || {})) {
    const i = +si; if (!W.S.alive[i]) { delete W.laws[si]; continue; }
    for (const l of L) {
      const w = ctx.willing ? ctx.willing(i, { verb: 'law', authority: l.a, from: l.from }) : l.obey;
      l.obey = cl(l.obey + (w - l.obey) * 0.5);
      if (l.obey < LAW.keep) l.a *= 1 - LAW.fade;
      else obeyed += l.obey * l.a * (1 + Object.keys(l.terms).length * 0.25);
    }
    W.laws[si] = L.filter(l => l.a > 0.03);
    applyLaws(W, i);
  }
  return obeyed;
}

// ---------- the work queue ----------
// a job: { id, verb, i (settlement that works it), to (target settlement), n, need, done, a, from, at, takers, state }
export function postJob(W, job) {
  const V = VERBS[job.verb]; if (!V) return null;
  const j = { id: (W.nextJob = (W.nextJob || 0) + 1), verb: job.verb, i: job.i, to: job.to ?? null, dir: job.dir ?? null, n: job.n ?? null, ...(job.farm ? { farm: true } : {}), need: job.need ?? V.need * (job.verb === 'levy' || job.verb === 'wizards' ? Math.max(1, (job.n || 100) / 100) : 1), done: 0, a: cl(job.a ?? 0.3), from: job.from || 'paper', at: W.hour, takers: 0, state: 'posted', by: job.by ?? null };
  (W.jobs ||= []).push(j);
  W.ev.push({ t: 'job', id: j.id, verb: j.verb, i: j.i, state: 'posted' });
  return j;
}
export function jobsOf(W, filter = {}) { return (W.jobs || []).filter(j => (filter.i === undefined || j.i === filter.i) && (filter.state === undefined || j.state === filter.state) && (filter.verb === undefined || j.verb === filter.verb)); }
// one hour of the queue: each settlement's free hands take up its jobs by willingness
export function tickJobs(W, dtH, ctx) {
  const S = W.S, out = [];
  for (const j of W.jobs || []) {
    if (j.state === 'done' || j.state === 'refused') continue;
    const i = j.i; if (!S.alive[i] || S.owner[i] >= 0) { j.state = 'refused'; W.ev.push({ t: 'job', id: j.id, verb: j.verb, i, state: 'refused' }); continue; }
    const V = VERBS[j.verb], w = ctx.willing ? ctx.willing(i, { verb: V.standing, authority: j.a, from: j.from, settlement: i }) : 0.5;
    const hands = Math.max(0, S.adult[i] - S.militia[i] - S.levied[i]);
    j.takers = Math.round(hands * w * 0.25);
    if (j.state === 'posted' && W.hour - j.at > 24 * 3 && j.takers < 1) { j.state = 'refused'; W.ev.push({ t: 'job', id: j.id, verb: j.verb, i, state: 'refused' }); continue; }
    if (j.takers >= 1 && j.state === 'posted') { j.state = 'taken'; W.ev.push({ t: 'job', id: j.id, verb: j.verb, i, state: 'taken', takers: j.takers }); }
    j.done += j.takers * dtH;
    if (j.done >= j.need) { j.state = 'done'; out.push(j); finish(W, j, ctx); W.ev.push({ t: 'job', id: j.id, verb: j.verb, i, state: 'done', to: j.to }); }
  }
  if ((W.jobs || []).length > 200) W.jobs = W.jobs.filter(j => j.state !== 'done' && j.state !== 'refused' || W.hour - j.at < 48);
  return out;
}
// your regiments near settlement i
export function realmRegsNear(W, i, r = 200) { const A = W.A, S = W.S, out = []; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === REALM && Math.hypot(A.x[a] - S.x[i], A.z[a] - S.z[i]) < r) out.push(a); return out; }
function finish(W, j, ctx) {
  const S = W.S, A = W.A, i = j.i;
  switch (j.verb) {
    case 'walls': S.walls[i] = Math.min(1.5, S.walls[i] + 0.35); break;
    case 'build': S.houses[i] += 4; if (S.kind[i] >= KIND.village) S.school[i] += 6; break;
    case 'light': S.light[i] = Math.min(1, S.light[i] + 0.3); break;
    case 'levy': {
      const n = Math.min(j.n || 100, S.adult[i] * 0.3 * cl(0.5 + j.a)); if (n < 1) break;
      S.adult[i] -= n; S.levied[i] += 0;      // (they leave the settlement: the regiment is theirs now)
      A.add({ x: S.x[i] + 20, z: S.z[i] + 20, count: n, owner: REALM, kind: UK.soldier, state: ST.garrison, camp: i });
      W.ev.push({ t: 'levy', i, n: Math.round(n) }); break;
    }
    case 'wizards': {
      const n = Math.min(j.n || S.wizard[i], S.wizard[i] * 0.8); if (n < 1) break;
      S.wizard[i] -= n;
      A.add({ x: S.x[i] - 20, z: S.z[i] + 20, count: n, owner: REALM, kind: UK.wizard, state: ST.garrison, camp: i });
      W.ev.push({ t: 'levy', i, n: Math.round(n), wizards: true }); break;
    }
    case 'march': case 'defend': {
      const to = j.to ?? i, regs = realmRegsNear(W, i, 400);
      for (const a of regs) { A.state[a] = ST.march; A.tx[a] = S.x[to] + (a % 3 - 1) * 15; A.tz[a] = S.z[to] + 15; A.camp[a] = to; }
      W.ev.push({ t: 'muster', i, to, regs: regs.length }); break;
    }
    case 'tribute': {
      const e = Math.min(S.emerald[i] * 0.25 * cl(0.4 + j.a), 64 * 9); if (e < 1) break;
      S.emerald[i] -= e;
      (W.posts ||= []).push({ kind: 'tribute', from: i, to: 'player', emerald: Math.round(e), at: W.hour, t: 0 });
      W.ev.push({ t: 'tribute', i, n: Math.round(e) }); break;
    }
    case 'road': { if (j.to != null && j.to !== i) { W.R.add(i, j.to); W.ev.push({ t: 'road', i, to: j.to }); } break; }
    case 'found': foundColony(W, j); break;
    case 'scout': {
      const d = j.dir || [Math.cos(j.id), Math.sin(j.id)];
      (W.scouts ||= []).push({ id: j.id, from: i, x: S.x[i], z: S.z[i], dx: d[0], dz: d[1], out: 0, range: 1500 + 2500 * j.a, t: 0, back: false, seen: [], hosts: [], by: j.by });
      W.ev.push({ t: 'scoutOut', i, id: j.id }); break;
    }
  }
}

// ---------- ambassadors: a colony of your realm ----------
// -> the new settlement's index, or -1 (too few people, no clear land). W.colonies rows are made real by the live glue
// (src/realm/colonies.js): settlers, a bell and the villagers' own builders, out of sight and never near your builds.
export function foundColony(W, j) {
  const S = W.S, i = j.i, C = COLONY;
  if (!S.alive[i] || S.adult[i] < C.minAdults) return -1;
  let ux, uz;
  if (j.dir) { ux = j.dir[0]; uz = j.dir[1]; }
  else if (j.to != null && j.to !== i && S.alive[j.to]) { const dx = S.x[j.to] - S.x[i], dz = S.z[j.to] - S.z[i], d = Math.hypot(dx, dz) || 1; ux = dx / d; uz = dz / d; }
  else { const sp = W.spawn || { x: 0, z: 0 }, dx = S.x[i] - sp.x, dz = S.z[i] - sp.z, d = Math.hypot(dx, dz); const a = d > 1 ? Math.atan2(dz, dx) : j.id * 2.39996; ux = Math.cos(a); uz = Math.sin(a); }
  let spot = null;
  for (let k = 0; k < 10 && !spot; k++) {
    const turn = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.35, c = Math.cos(turn), s = Math.sin(turn), vx = ux * c - uz * s, vz = ux * s + uz * c;
    const d = C.min + (C.max - C.min) * ((j.id * 0.618 + k * 0.37) % 1), x = S.x[i] + vx * d, z = S.z[i] + vz * d;
    if (W.landOk && !W.landOk(x, z)) continue;
    let clear = true; for (const q of W.G?.near(x, z, C.clear) || []) if (S.alive[q] && Math.hypot(S.x[q] - x, S.z[q] - z) < C.clear) { clear = false; break; }
    if (clear) spot = { x: Math.round(x), z: Math.round(z) };
  }
  if (!spot) { W.ev.push({ t: 'job', id: j.id, verb: 'found', i, state: 'noland' }); return -1; }
  const n = S.add({ x: spot.x, z: spot.z, y: S.y[i], kind: KIND.hamlet, seed: (S.seed[i] * 31 + j.id * 977) | 0, mother: i, flags: FLAG.daughter, skill: S.skill[i], prosper: 0.4, light: 0.3, founded: W.hour, food: 0, houses: 2, fields: j.farm ? 6 : 2 });
  const moved = movePeople(S, i, n, C.settlers * (1 + j.a));
  S.food[n] = moved * C.food * 6; S.food[i] = Math.max(0, S.food[i] - moved * C.food * 6); S.wood[n] = C.wood; S.wood[i] = Math.max(0, S.wood[i] - C.wood);
  for (let p = 0; p < NP; p++) S.pri[n * NP + p] = S.pri[i * NP + p];
  if (j.farm) S.pri[n * NP + P.farm] *= 1.8;
  W.G?.put?.(n, spot.x, spot.z); W.R.add(i, n);
  (W.colonies ||= []).push({ i: n, from: i, x: spot.x, z: spot.z, by: j.by ?? null, farm: !!j.farm, at: W.hour, real: false, sid: null });
  W.ev.push({ t: 'founded', i: n, from: i, n: Math.round(moved), colony: true, by: j.by ?? null });
  return n;
}

// ---------- tithes by law, levies by law: what a settlement sends on its own each day ----------
export function lawDay(W, ctx) {
  const S = W.S, A = W.A;
  for (const si of Object.keys(W.laws || {})) {
    const i = +si; if (!S.alive[i] || S.owner[i] >= 0) continue;
    const tithe = S.pri[i * NP + P.tithe] - 1, levy = S.pri[i * NP + P.levy] - 1;
    if (tithe > 0.05 && S.emerald[i] > 4) { const e = S.emerald[i] * 0.05 * tithe; S.emerald[i] -= e; (W.posts ||= []).push({ kind: 'tribute', from: i, to: 'player', emerald: Math.round(e), at: W.hour, t: 0 }); }
    if (levy > 0.05 && S.adult[i] > 20) {
      const n = S.adult[i] * 0.02 * levy; S.adult[i] -= n;
      let reg = -1; for (const a of realmRegsNear(W, i, 120)) if (A.kind[a] === UK.soldier && A.state[a] === ST.garrison) { reg = a; break; }
      if (reg >= 0) A.count[reg] += n; else A.add({ x: S.x[i] + 20, z: S.z[i] + 20, count: n, owner: REALM, kind: UK.soldier, state: ST.garrison, camp: i });
      const wz = S.wizard[i] * 0.05 * levy * (S.pri[i * NP + P.school] > 1 ? 1 : 0.3);
      if (wz >= 1) { S.wizard[i] -= wz; let wr = -1; for (const a of realmRegsNear(W, i, 120)) if (A.kind[a] === UK.wizard && A.state[a] === ST.garrison) { wr = a; break; } if (wr >= 0) A.count[wr] += wz; else A.add({ x: S.x[i] - 20, z: S.z[i] + 20, count: wz, owner: REALM, kind: UK.wizard, state: ST.garrison, camp: i }); }
    }
  }
  // roads by law: builders lay a road to the nearest unconnected neighbour now and then
  for (const si of Object.keys(W.laws || {})) {
    const i = +si, r = S.pri[i * NP + P.roads] - 1; if (r <= 0.1 || !S.alive[i]) continue;
    if (((W.hour / 24) | 0) % Math.max(1, Math.round(4 / r)) !== 0) continue;
    let best = -1, bd = 1800 ** 2;
    for (const j of (W.G?.near(S.x[i], S.z[i], 1800) || [])) { if (j === i || !S.alive[j] || W.R.has(i, j) || S.flags[j] & FLAG.evil) continue; const d = (S.x[j] - S.x[i]) ** 2 + (S.z[j] - S.z[i]) ** 2; if (d < bd) { bd = d; best = j; } }
    if (best >= 0) { W.R.add(i, best); W.ev.push({ t: 'road', i, to: best }); }
  }
}

// ---------- messengers and scouts on the roads ----------
export const WALK = 120;    // blocks a messenger or scout walks in an hour
export function tickPosts(W, dtH, ctx) {
  const S = W.S, arrived = [];
  W.posts = (W.posts || []).filter(p => {
    const from = p.from >= 0 ? { x: S.x[p.from], z: S.z[p.from] } : p.at0 || { x: 0, z: 0 };
    const to = p.to === 'player' ? ctx.home || ctx.player || from : { x: S.x[p.to], z: S.z[p.to] };
    p.len ||= Math.max(1, Math.hypot(to.x - from.x, to.z - from.z) * 1.2);
    p.t += WALK * dtH / p.len;
    if (p.t < 1) return true;
    arrived.push(p);
    if (p.to !== 'player' && p.law) deliverLaw(W, p.to, p.law, ctx.willing ? ctx.willing(p.to, { verb: 'law', authority: p.law.a, from: p.law.from }) : 0.5);
    if (p.to !== 'player' && p.writ) for (const v of p.writ.verbs || []) postJob(W, { ...v, i: p.to, a: p.writ.a, from: p.writ.from, to: p.writ.to ?? null, dir: p.writ.dir, by: p.writ.by });
    W.ev.push({ t: 'post', kind: p.kind, to: p.to, from: p.from, emerald: p.emerald || 0, scout: p.scout });
    return false;
  });
  // scouts: out along their bearing, seeing what lies near, then home
  for (const sc of W.scouts || []) {
    if (sc.done) continue;
    const home = { x: S.x[sc.from], z: S.z[sc.from] };
    if (!sc.back) { sc.x += sc.dx * WALK * dtH; sc.z += sc.dz * WALK * dtH; sc.out += WALK * dtH; if (sc.out >= sc.range) sc.back = true; }
    else { const dx = home.x - sc.x, dz = home.z - sc.z, d = Math.hypot(dx, dz); if (d <= WALK * dtH) { sc.x = home.x; sc.z = home.z; sc.done = W.hour; W.ev.push({ t: 'scouted', id: sc.id, i: sc.from, seen: sc.seen.length, hosts: sc.hosts.length }); continue; } sc.x += dx / d * WALK * dtH; sc.z += dz / d * WALK * dtH; }
    for (const i of W.G?.near(sc.x, sc.z, 500) || []) if (S.alive[i] && !sc.seen.includes(i) && Math.hypot(S.x[i] - sc.x, S.z[i] - sc.z) < 500) sc.seen.push(i);
    const A = W.A; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] >= 0 && Math.hypot(A.x[a] - sc.x, A.z[a] - sc.z) < 600) { if (!sc.hosts.some(h => h[0] === a)) sc.hosts.push([a, Math.round(A.x[a]), Math.round(A.z[a]), Math.round(A.count[a]), A.owner[a]]); }
    if (sc.hosts.length > 64) sc.hosts.length = 64;
  }
  W.scouts = (W.scouts || []).filter(s => !s.done || W.hour - s.done < 24 * 10);
  return arrived;
}
export { WAR };
