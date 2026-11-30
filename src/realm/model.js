// The world's civilization as data: one model for every settlement, road and caravan in the world, whether or not
// anyone is near (Leif 2026-11-29: "The towns and cities are simulated either way, and they connect together and
// trade with horses and goods"). Struct-of-arrays stores (typed arrays), so thousands of settlements and millions
// of people are a few hundred kilobytes and one hour of the whole world is one pass over them. Pure data and
// helpers: no DOM, no three.js, no world; runs as is in a Worker (the buffers transfer).
//
//   Settlements  SoA: position, kind, people by age (children, students, adults, elders, wizards), skill, stock
//                (food, wood, stone, goods, emeralds), houses, school seats, fields, walls, militia, prosperity,
//                dread, light, harm, owner (-1 free folk, a warlord's index when held), flags (real, ruined,
//                daughter, visited), the law priorities (P_* rows, multipliers on its own behaviour) and a link to
//                the real generated settlement near players (`link`, the villagers system's id).
//   Roads        an undirected edge list between settlements (each joins its 2-3 nearest, and the far ones
//                bridge clusters); CSR adjacency rebuilt on change.
//   Caravans     SoA: from, to, progress, horses, goods and food carried, guards; they walk the road at a
//                horse's pace and can be taken on the way.
//   Grid         a hash grid (cell GRID blocks) for "who is near x,z" in O(1).
import { hash3 } from '../noise.js';
import { rngOf, placeOf } from '../lore/fragments.js';

export const MODEL_VERSION = 1;
// settlement kinds (by size; castle = walled seat of a lord)
export const KIND = { hamlet: 0, village: 1, town: 2, castle: 3, city: 4 };
export const KIND_NAMES = Object.keys(KIND);
export const FLAG = { real: 1, ruined: 2, daughter: 4, visited: 8, seat: 16, evil: 32, deep: 64 };   // evil: a dark settlement (the Deep's cities); deep: below the world (its roads are tunnels)
// law priorities: each row multiplies one part of a settlement's own behaviour (1 = its custom)
export const P = { trade: 0, defence: 1, labour: 2, farm: 3, light: 4, school: 5, sanctuary: 6, levy: 7, roads: 8, tithe: 9 };
export const NP = Object.keys(P).length;
export const GRID = 512;
export const GEN = {
  cell: 640,          // one candidate site per cell (like a village grid)
  radius: 16000,      // blocks from spawn the civilization is generated out to (~2.5k sites)
  keep: 0.62,         // share of cells with a settlement
  spawnClear: 0,      // keep the spawn cell? (0: the generator decides)
  roadNear: 3, roadMax: 1500,
};

const F32 = ['x', 'z', 'y', 'child', 'student', 'adult', 'elder', 'wizard', 'skill', 'food', 'wood', 'stone', 'goods', 'emerald', 'houses', 'school', 'fields', 'walls', 'militia', 'prosper', 'dread', 'light', 'harm', 'grief', 'founded', 'threat', 'levied', 'faith'];
const I32 = ['owner', 'seed', 'mother', 'cx', 'cz'];   // cx, cz: the generator cell (-1e9 for settlements founded later)
const U8 = ['kind', 'flags', 'alive'];

export class Settlements {
  constructor(cap = 1024) { this.n = 0; this.cap = 0; this.link = []; this.alloc(cap); }
  alloc(cap) {
    const old = this.cap ? this : null;
    for (const k of F32) { const a = new Float32Array(cap); if (old) a.set(this[k]); this[k] = a; }
    for (const k of I32) { const a = new Int32Array(cap); if (old) a.set(this[k]); this[k] = a; }
    for (const k of U8) { const a = new Uint8Array(cap); if (old) a.set(this[k]); this[k] = a; }
    const pr = new Float32Array(cap * NP); if (old) pr.set(this.pri); else pr.fill(1); if (old) pr.fill(1, this.cap * NP); this.pri = pr;
    this.cap = cap;
  }
  add(o) {
    const i = this.n++;
    if (i >= this.cap) this.alloc(this.cap * 2);
    for (const k of F32) this[k][i] = o[k] ?? 0;
    this.owner[i] = o.owner ?? -1; this.seed[i] = o.seed ?? (i * 2654435761) | 0; this.mother[i] = o.mother ?? -1; this.cx[i] = o.cx ?? -1e9; this.cz[i] = o.cz ?? -1e9;
    this.kind[i] = o.kind ?? 0; this.flags[i] = o.flags ?? 0; this.alive[i] = 1;
    if (o.skill === undefined) this.skill[i] = 0.3;
    if (o.prosper === undefined) this.prosper[i] = 0.4;
    for (let p = 0; p < NP; p++) this.pri[i * NP + p] = 1;
    this.link[i] = o.link ?? null;
    return i;
  }
  pop(i) { return this.child[i] + this.student[i] + this.adult[i] + this.elder[i] + this.wizard[i]; }
  pr(i, p) { return this.pri[i * NP + p]; }
  setPr(i, p, v) { this.pri[i * NP + p] = v; }
  totalPop() { let s = 0; for (let i = 0; i < this.n; i++) if (this.alive[i]) s += this.pop(i); return s; }
  // compact save: each column as base64 of its typed array (exact, and a few hundred KB for thousands of places)
  save() {
    const o = { n: this.n, link: this.link.slice(0, this.n), b64: {} };
    for (const k of [...F32, ...I32, ...U8]) o.b64[k] = toB64(this[k].subarray(0, this.n));
    o.b64.pri = toB64(this.pri.subarray(0, this.n * NP));
    return o;
  }
  static load(o) {
    const S = new Settlements(Math.max(1024, (o?.n || 0) * 2));
    if (!o || !o.n) return S;
    S.n = o.n;
    const get = (k, T, len) => (o.b64?.[k] ? fromB64(o.b64[k], T) : Array.isArray(o[k]) ? o[k] : null)?.slice?.(0, len);
    for (const k of F32) { const a = get(k, Float32Array, S.n); if (a) S[k].set(a); }
    for (const k of I32) { const a = get(k, Int32Array, S.n); if (a) S[k].set(a); }
    for (const k of U8) { const a = get(k, Uint8Array, S.n); if (a) S[k].set(a); }
    { const a = get('pri', Float32Array, S.n * NP); if (a) S.pri.set(a); }
    S.link = Array.isArray(o.link) ? o.link.slice(0, S.n) : [];
    while (S.link.length < S.n) S.link.push(null);
    return S;
  }
}
// typed array <-> base64 (browser and node)
export function toB64(a) {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  if (typeof Buffer !== 'undefined') return Buffer.from(u).toString('base64');
  let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(str, T) {
  let u;
  if (typeof Buffer !== 'undefined') { const b = Buffer.from(str, 'base64'); u = new Uint8Array(b.length); u.set(b); }
  else { const s = atob(str); u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); }
  return new T(u.buffer, 0, Math.floor(u.length / T.BYTES_PER_ELEMENT));
}

export class Caravans {
  constructor(cap = 256) { this.n = 0; this.cap = 0; this.free = []; this.alloc(cap); }
  alloc(cap) {
    const old = this.cap ? this : null;
    for (const k of ['t', 'len', 'goods', 'food', 'emerald', 'horses', 'guards']) { const a = new Float32Array(cap); if (old) a.set(this[k]); this[k] = a; }
    for (const k of ['from', 'to', 'id']) { const a = new Int32Array(cap); if (old) a.set(this[k]); this[k] = a; }
    { const a = new Uint8Array(cap); if (old) a.set(this.alive); this.alive = a; }
    this.cap = cap;
  }
  add(o) {
    const i = this.free.length ? this.free.pop() : this.n++;
    if (i >= this.cap) this.alloc(this.cap * 2);
    this.from[i] = o.from; this.to[i] = o.to; this.t[i] = 0; this.len[i] = o.len || 1;
    this.goods[i] = o.goods || 0; this.food[i] = o.food || 0; this.emerald[i] = o.emerald || 0; this.horses[i] = o.horses || 1; this.guards[i] = o.guards || 0;
    this.id[i] = o.id ?? i; this.alive[i] = 1;
    return i;
  }
  kill(i) { if (!this.alive[i]) return; this.alive[i] = 0; this.free.push(i); }
  live() { let c = 0; for (let i = 0; i < this.n; i++) c += this.alive[i]; return c; }
  // where caravan i is now (straight along its road)
  at(i, S) { const a = this.from[i], b = this.to[i], t = this.t[i]; return { x: S.x[a] + (S.x[b] - S.x[a]) * t, z: S.z[a] + (S.z[b] - S.z[a]) * t }; }
  save() {
    const rows = [];
    for (let i = 0; i < this.n; i++) if (this.alive[i]) rows.push([this.from[i], this.to[i], +this.t[i].toFixed(4), Math.round(this.len[i]), +this.goods[i].toFixed(1), +this.food[i].toFixed(1), +this.emerald[i].toFixed(1), this.horses[i], this.guards[i], this.id[i]]);
    return rows;
  }
  static load(rows) {
    const C = new Caravans(Math.max(256, (rows?.length || 0) * 2));
    for (const r of rows || []) { const i = C.add({ from: r[0], to: r[1], len: r[3], goods: r[4], food: r[5], emerald: r[6], horses: r[7], guards: r[8], id: r[9] }); C.t[i] = r[2]; }
    return C;
  }
}

// ---------- roads ----------
export class Roads {
  constructor() { this.a = []; this.b = []; this.adj = null; this.dirty = true; this.set = new Set(); }
  has(a, b) { return this.set.has(a < b ? a * 1048576 + b : b * 1048576 + a); }
  add(a, b) { if (a === b || this.has(a, b)) return false; this.a.push(a); this.b.push(b); this.set.add(a < b ? a * 1048576 + b : b * 1048576 + a); this.dirty = true; return true; }
  // CSR adjacency over n settlements
  build(n) {
    const deg = new Int32Array(n + 1);
    for (let e = 0; e < this.a.length; e++) { deg[this.a[e] + 1]++; deg[this.b[e] + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    const nb = new Int32Array(deg[n]), fill = deg.slice(0, n);
    for (let e = 0; e < this.a.length; e++) { nb[fill[this.a[e]]++] = this.b[e]; nb[fill[this.b[e]]++] = this.a[e]; }
    this.adj = { off: deg, nb, n }; this.dirty = false;
    return this.adj;
  }
  neighbours(i, n) { if (this.dirty || !this.adj || this.adj.n !== n) this.build(n); const A = this.adj; return A.nb.subarray(A.off[i], A.off[i + 1]); }
  save() { return [this.a.slice(), this.b.slice()]; }
  static load(o) { const R = new Roads(); if (Array.isArray(o)) for (let e = 0; e < (o[0]?.length || 0); e++) R.add(o[0][e], o[1][e]); return R; }
}

// ---------- spatial grid ----------
export class Grid {
  constructor(cell = GRID) { this.cell = cell; this.m = new Map(); }
  key(cx, cz) { return cx * 73856093 ^ cz * 19349663; }
  put(i, x, z) { const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)); let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(i); }
  // indices within r of x,z (by cell; caller filters exact distance when it matters)
  near(x, z, r, out = []) {
    const c = this.cell, x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c), z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const a = this.m.get(this.key(cx, cz)); if (a) for (const i of a) out.push(i); }
    return out;
  }
  static of(S) { const G = new Grid(); for (let i = 0; i < S.n; i++) G.put(i, S.x[i], S.z[i]); return G; }
  // i moved from (x0, z0) to (x1, z1): the same cells as Grid.of after the move (each cell's list stays ascending), without
  // rebuilding the whole grid (round 4: a rebuild per registered settlement, world_sim.link up to 58 ms)
  move(i, x0, z0, x1, z1) {
    const c = this.cell, k0 = this.key(Math.floor(x0 / c), Math.floor(z0 / c)), k1 = this.key(Math.floor(x1 / c), Math.floor(z1 / c));
    if (k0 === k1) return true;
    const a = this.m.get(k0), at = a ? a.indexOf(i) : -1; if (at < 0) return false;
    a.splice(at, 1); if (!a.length) this.m.delete(k0);
    let b = this.m.get(k1); if (!b) this.m.set(k1, b = []);
    let lo = 0, hi = b.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (b[mid] < i) lo = mid + 1; else hi = mid; }
    b.splice(lo, 0, i); return true;
  }
}
export function nearest(S, G, x, z, r = 4000, filter = null) {
  let best = -1, bd = r * r;
  for (const i of G.near(x, z, r)) {
    if (!S.alive[i] || (filter && !filter(i))) continue;
    const dx = S.x[i] - x, dz = S.z[i] - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ---------- generation: the civilization of a world, deterministic by seed ----------
// sites(cx, cz) (optional): the world generator's own settlement at that cell { x, z, kind } or null, so the sim's
// settlements stand where the real villages and castles will be generated; without it the model places its own.
export function cultureAt(seed, x, z) { const h = hash3(Math.floor(x / 4096), 0, Math.floor(z / 4096), seed ^ 0x51ab); return h < 0.6 ? 'hearth' : h < 0.8 ? 'old' : 'reaver'; }
export function nameOfSettlement(S, i) {
  const r = rngOf(S.seed[i]);
  const c = cultureAt(S.seed[i], S.x[i], S.z[i]);
  try { return placeOf(c === 'old' ? 'hearth' : c, r); } catch { return placeOf('hearth', r); }
}
export function seedPeople(kind, r) {
  const base = [14, 60, 220, 160, 900][kind] * (0.7 + 0.6 * r());
  return { child: base * 0.22, student: base * 0.08, adult: base * 0.55, elder: base * 0.15 };
}
// the world generator's landmark grid (structgen/land.js landmarkBase: 640-block cells, hash3(gx, 1, gz, seed + 7777)
// > 0.9 is an empty cell) guessed without sampling the land; the live glue refines a cell to the real site
// (position, kind, state) before any player comes near it (refineCell)
export function guessSite(seed, gx, gz, cell = GEN.cell) {
  const h = k => hash3(gx, k, gz, seed + 7777);
  if (h(1) > 0.9) return null;
  const hk = hash3(gx, 9, gz, seed ^ 0x1234);
  return { x: Math.round(gx * cell + 80 + h(2) * (cell - 160)), z: Math.round(gz * cell + 80 + h(20) * (cell - 160)), kind: hk < 0.3 ? 0 : hk < 0.62 ? 1 : hk < 0.8 ? 2 : hk < 0.95 ? 3 : 4, guess: true };
}
export function generate(seed, { spawn = { x: 0, z: 0 }, radius = GEN.radius, cell = GEN.cell, sites = null } = {}) {
  const S = new Settlements(4096), R = new Roads();
  const c0x = Math.floor((spawn.x - radius) / cell), c1x = Math.floor((spawn.x + radius) / cell);
  const c0z = Math.floor((spawn.z - radius) / cell), c1z = Math.floor((spawn.z + radius) / cell);
  for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
    let site = sites ? sites(cx, cz) : undefined;
    if (site === undefined) site = guessSite(seed, cx, cz, cell);
    if (!site) continue;
    const d = Math.hypot(site.x - spawn.x, site.z - spawn.z); if (d > radius) continue;
    const r = rngOf((seed * 31 + cx * 7919 + cz * 104729) | 0), kind = site.kind ?? 1;
    const ppl = seedPeople(kind, r), pop = ppl.child + ppl.student + ppl.adult + ppl.elder;
    S.add({ x: site.x, z: site.z, kind, seed: (seed ^ (cx * 73856093) ^ (cz * 19349663)) | 0, ...ppl, wizard: kind >= 3 ? pop * 0.01 : 0,
      skill: 0.25 + 0.3 * r(), food: pop * 6, wood: pop * 2, stone: pop * (kind >= 2 ? 3 : 1), goods: pop * 1.5, emerald: pop * 0.3 * (1 + kind),
      houses: Math.ceil(pop / 4.2), school: kind >= 1 ? Math.ceil(ppl.student * 1.2) : 0, fields: Math.ceil(ppl.adult * 0.45), walls: kind === 3 ? 0.8 : kind === 4 ? 0.6 : kind === 2 ? 0.3 : 0,
      militia: ppl.adult * 0.08, prosper: 0.3 + 0.4 * r(), light: 0.3 + 0.3 * r(), flags: site.real ? FLAG.real : 0, link: site.link ?? null, cx, cz });
  }
  connect(S, R);
  return { S, R };
}
// roads: each settlement to its nearest few, then bridge the clusters so the whole world is one road net
// G: a grid already equal to Grid.of(S) (registerSettlement passes the world's; round 4), else built here
export function connect(S, R, from = 0, G = Grid.of(S)) {
  for (let i = from; i < S.n; i++) {
    const cand = G.near(S.x[i], S.z[i], GEN.roadMax).filter(j => j !== i).map(j => [j, (S.x[j] - S.x[i]) ** 2 + (S.z[j] - S.z[i]) ** 2]).sort((a, b) => a[1] - b[1]);
    for (let k = 0; k < Math.min(GEN.roadNear, cand.length); k++) if (k < 2 || cand[k][1] < (GEN.roadMax * 0.6) ** 2) R.add(i, cand[k][0]);
  }
  // union-find over the roads; join each lone cluster to its nearest settlement in another cluster
  const par = Int32Array.from({ length: S.n }, (_, i) => i), find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (let e = 0; e < R.a.length; e++) par[find(R.a[e])] = find(R.b[e]);
  for (let pass = 0; pass < 6; pass++) {
    const roots = new Map();
    for (let i = 0; i < S.n; i++) { const r = find(i); if (!roots.has(r)) roots.set(r, []); roots.get(r).push(i); }
    if (roots.size <= 1) break;
    for (const [root, mem] of roots) {
      if (find(root) !== root) continue;
      let best = null, bd = Infinity;
      for (const i of mem) for (const j of G.near(S.x[i], S.z[i], GEN.roadMax * 3)) { if (find(j) === find(i)) continue; const d = (S.x[j] - S.x[i]) ** 2 + (S.z[j] - S.z[i]) ** 2; if (d < bd) { bd = d; best = [i, j]; } }
      if (best) { R.add(best[0], best[1]); par[find(best[0])] = find(best[1]); }
    }
  }
  return R;
}
