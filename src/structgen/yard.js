// Yards: the things round a home as modules (Leif 2026-12-03: "houses and generation of procedural structures and their
// accessories must be completely modular. each room and each part of the structure its own system and module with its
// own properties and random generation. all of the fences and farms with proper rules and entrances and paths and things
// connected together. no floating fences"; 19:22: "each feature like a farm ... able to be added to any home or house or
// structure and generated dynamically around it. with its own rules ... with paths connecting everything. with trees
// cleared around it and paths cleared for a clear entrance in and out. it must look like someone is living here").
//
// A module (defineModule) declares its footprint (size), its properties (props, drawn from its own seeded stream), its
// ground rules (how much the land may rise under it, dry ground, the biomes it suits), where it likes to stand round the
// house (side, band), its entrance (a gate in its fence, a door, or the side it is worked from) and its own generator.
// The composer (Yard) places modules round any house on the real terrain:
//  - every footprint is graded to one level (cut and filled, banks blended one block out), so a fence or a post
//    stands on ground the module made itself: never floating, never buried;
//  - nothing overlaps (a gap between modules, the house's platform and its stair kept free);
//  - every entrance is joined to the house's front step by a walkable path (no step over one block), found over the
//    graded ground; a module whose entrance cannot be reached is not built; a lane runs out of the yard;
//  - trees and plants are cleared over footprints and paths (and the flora keeps a disc round the yard clear:
//    structures.js clearDiscs).
// Everything is a pure function of the terrain view and the seed, so any cut of the world builds the same blocks.
import { SITE_RULES } from '../siterules.js';
import { storeIdFor } from '../storepile.js';
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { DIRS, H } from './core.js';
import { placeHouse } from './houses.js';
import { DOOR } from './arch.js';

const smooth = t => t * t * (3 - 2 * t);
const MB = 1;        // the graded bank round a module
const GAP = 3;       // free cells between two modules' footprints (bank, path, bank)
export const YARD_R = 26;   // how far round the house centre a homestead's yard reaches (the flora keeps it clear)

// ---------- the module registry ----------
export const MODULES = Object.create(null);
// def: { size(rng, o) -> [w, d] (outer footprint, fence included), props(rng, o), maxRise, side: front|side|back|any,
//        band: [min, max] (blocks out from the house's reserved ground), fenced, gen(plan, m, yard), ok?(o),
//        serves: the needs of the household it meets (rooms.js NEEDS), uses: the room of the house it supplies (its path
//        runs to the front door, which opens into the hearth room) }
export function defineModule(name, def) { return (MODULES[name] = Object.assign({ name, maxRise: 2, side: 'any', band: [0, 10], fenced: false, props: () => ({}) }, def)); }

// plants, leaves and logs: natural cover a footprint or a path clears away (never ground, water or built blocks)
let COVER = null;
const cover = () => COVER || (COVER = new Set(Object.entries(B).filter(([n, id]) => { const d = BLOCKS[id]; return d?.isBlock && !d.liquid && (/leaves|_log$|sapling|mushroom|vine|bush|shrub|flower|fern|reeds|daisy|bluebell|tall_grass|wildflowers|snow_layer|glowcap/.test(n) || (!d.solid && /grass|plant|weed|moss_carpet|clover/.test(n))); }).map(([, id]) => id)));
const isCover = b => b > 0 && cover().has(b);

const CROPS = () => ['wheat', 'carrots', 'potatoes', 'beetroots', 'cabbages'].filter(c => B[c + '_0'] !== undefined && B[c + '_3'] !== undefined);
const gateFor = (dir, open = false) => B['oak_fence_gate_' + (dir >= 2 ? 0 : 1) + (open ? 1 : 0)] ?? 0;   // a gate across a wall facing +-z runs along x (axis 0)

// ---------- the composer ----------
// o: { house (placeHouse record with .entrance), cx, cz, R, P, D, story, rng, surf, living, burned, seed }
export class Yard {
  constructor(plan, o) {
    this.plan = plan; this.o = o; this.T = plan.T;
    const R = this.R = o.R ?? YARD_R, h = o.house;
    this.X0 = o.cx - R - 3; this.Z0 = o.cz - R - 3; this.N = 2 * R + 7;
    const N = this.N, n = N * N;
    this.g = new Int32Array(n); this.wet = new Uint8Array(n); this.Y = new Int32Array(n);
    this.own = new Int16Array(n).fill(-1);   // -1 free, -2 the house and its walls' foot, -5 its outer bank, -3 its stair/approach, -4 the front step, k: module k's footprint
    this.bank = new Int16Array(n).fill(-1);  // module whose graded bank a cell lies in
    this.path = new Uint8Array(n);
    this.ext = new Uint8Array(n);   // paths laid by others (a village's lanes): joined, never laid again
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = this.X0 + i, z = this.Z0 + j, k = i * N + j, g = this.T.ground(x, z), w = this.T.water ? this.T.water(x, z) : -1;
      this.g[k] = g; this.Y[k] = g; this.wet[k] = w > g ? 1 : 0;
    }
    // the house: its platform, the blended bank round it (levelSite, margin 2) and the stair or walk in front of the door
    const m = h.stilts ? 0 : (h.margin ?? 2);
    this.hb = { x0: h.x0, z0: h.z0, x1: h.x1, z1: h.z1 }; this.hm = m;
    this.each(h.x0 - m - 1, h.z0 - m - 1, h.x1 + m + 1, h.z1 + m + 1, (x, z, k) => {
      const d = Math.max(h.x0 - x, 0, x - h.x1, h.z0 - z, 0, z - h.z1);
      this.own[k] = d <= 1 ? -2 : -5;   // a path may cross the house's outer bank, never along its walls
      if (h.stilts || d > m) return;
      if (d === 0) { this.Y[k] = h.y; return; }
      if (this.wet[k]) return;
      const t = d / (m + 1); this.Y[k] = Math.round(h.y + (this.g[k] - h.y) * smooth(t));
    });
    const e = h.entrance || { x: h.x0 - 1, z: h.z0 - 1, h: this.T.ground(h.x0 - 1, h.z0 - 1), corridor: [] };
    for (const [x, z] of e.corridor) this.each(x - 1, z - 1, x + 1, z + 1, (xx, zz, k) => { this.own[k] = -3; });
    this.start = { x: e.x, z: e.z, h: e.h, wet: !!e.wet };
    const sk = this.k(e.x, e.z);
    if (sk >= 0) { this.own[sk] = -4; this.path[sk] = 1; this.Y[sk] = e.h; }
    this.mods = []; this.paths = [];
  }
  k(x, z) { const i = x - this.X0, j = z - this.Z0; return i < 0 || j < 0 || i >= this.N || j >= this.N ? -1 : i * this.N + j; }
  each(x0, z0, x1, z1, f) { for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = this.k(x, z); if (k >= 0) f(x, z, k); } }
  at(x, z) { const k = this.k(x, z); return k < 0 ? this.T.ground(x, z) : this.Y[k]; }   // the yard's finished ground height
  inYard(x, z) { return Math.max(Math.abs(x - this.o.cx), Math.abs(z - this.o.cz)) <= this.R; }

  // can a footprint stand here? (inside the yard, dry, off the house's ground, apart from the others and the paths, the land
  // under it rising no more than its rule allows)
  fits(def, b) {
    if (!this.inYard(b.x0 - MB, b.z0 - MB) || !this.inYard(b.x1 + MB, b.z1 + MB)) return null;
    // (summed tables of the cells a part may not take: another part anywhere in its gap ring, anything at all under its
    // footprint and bank; the same answer as walking every cell, kept until a part is laid)
    const S = this._sat || (this._sat = this.sat());
    if (S.sum(S.gap, b.x0 - GAP, b.z0 - GAP, b.x1 + GAP, b.z1 + GAP) || S.sum(S.inner, b.x0 - MB, b.z0 - MB, b.x1 + MB, b.z1 + MB)) return null;
    let lo = 1e9, hi = -1e9, sum = 0, n = 0;
    this.each(b.x0, b.z0, b.x1, b.z1, (x, z, k) => { const g = this.g[k]; if (g < lo) lo = g; if (g > hi) hi = g; sum += g; n++; });
    if (hi - lo > def.maxRise) return null;
    return Math.round(sum / n);
  }
  sat() {
    const N = this.N, M = N + 1, gap = new Int32Array(M * M), inner = new Int32Array(M * M);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const k = i * N + j, o = (i + 1) * M + (j + 1);
      const a = this.own[k] >= 0 ? 1 : 0, c = (this.own[k] !== -1 || this.path[k] || this.wet[k]) ? 1 : 0;
      gap[o] = a + gap[o - M] + gap[o - 1] - gap[o - M - 1]; inner[o] = c + inner[o - M] + inner[o - 1] - inner[o - M - 1];
    }
    const X0 = this.X0, Z0 = this.Z0;
    return { gap, inner, sum: (T, x0, z0, x1, z1) => {
      let i0 = x0 - X0, j0 = z0 - Z0, i1 = x1 - X0, j1 = z1 - Z0;
      if (i0 < 0) i0 = 0; if (j0 < 0) j0 = 0; if (i1 > N - 1) i1 = N - 1; if (j1 > N - 1) j1 = N - 1;
      if (i1 < i0 || j1 < j0) return 0;
      return T[(i1 + 1) * M + (j1 + 1)] - T[i0 * M + (j1 + 1)] - T[(i1 + 1) * M + j0] + T[i0 * M + j0];
    } };
  }
  // grade a footprint to y and blend its bank (or undo it: undo = the saved heights)
  grade(m) {
    const saved = [];
    this.each(m.x0 - MB, m.z0 - MB, m.x1 + MB, m.z1 + MB, (x, z, k) => {
      saved.push([k, this.Y[k], this.own[k], this.bank[k]]);
      const d = Math.max(m.x0 - x, 0, x - m.x1, m.z0 - z, 0, z - m.z1);
      if (d === 0) { this.Y[k] = m.y; this.own[k] = m.i; }
      else { this.Y[k] = Math.round(m.y + (this.g[k] - m.y) * smooth(d / (MB + 1))); this.bank[k] = m.i; }
    });
    return saved;
  }
  // the cheapest walkable way from (x, z) to any path cell: 4-way steps, never more than one block up or down, never through
  // a footprint, the house or water; returns the cells (from the start to the joint) or null
  route(sx, sz, goal) {
    const N = this.N, n = N * N, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), s = this.k(sx, sz);
    if (s < 0) return null;
    // a binary heap on typed arrays (the same order of pops as the array-of-pairs heap it replaced: worlds keep their paths)
    let hd = this._hd, hk = this._hk, len = 0;
    if (!hd) { hd = this._hd = new Float64Array(1024); hk = this._hk = new Int32Array(1024); }
    const push = (d, k) => {
      if (len === hd.length) { const a = new Float64Array(len * 2), b = new Int32Array(len * 2); a.set(hd); b.set(hk); hd = this._hd = a; hk = this._hk = b; }
      let i = len++; hd[i] = d; hk[i] = k;
      while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= hd[i]) break; const td = hd[p], tk = hk[p]; hd[p] = hd[i]; hk[p] = hk[i]; hd[i] = td; hk[i] = tk; i = p; }
    };
    let popD = 0;
    const pop = () => {
      const topD = hd[0], topK = hk[0]; len--;
      if (len > 0) {
        hd[0] = hd[len]; hk[0] = hk[len]; let i = 0;
        for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < len && hd[l] < hd[m]) m = l; if (r < len && hd[r] < hd[m]) m = r; if (m === i) break; const td = hd[m], tk = hk[m]; hd[m] = hd[i]; hk[m] = hk[i]; hd[i] = td; hk[i] = tk; i = m; }
      }
      popD = topD; return topK;
    };
    const noise = this._noise || (this._noise = new Float64Array(n).fill(NaN));
    push(0, s); dist[s] = 0;
    const goalAt = goal || (k => this.path[k] === 1 && !this.ext[k] && k !== s);   // (a village's lanes are crossed, not joined: the way runs to this house)
    while (len) {
      const k = pop(), d = popD; if (d > dist[k]) continue;
      if (goalAt(k)) { const out = []; for (let q = k; q >= 0; q = prev[q]) out.push(q); return out.reverse(); }
      const i = (k / N) | 0, j = k - i * N;
      for (const [a, b] of DIRS) {
        const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue;
        const q = ii * N + jj;
        if (this.wet[q] || (this.own[q] !== -1 && this.own[q] !== -4 && this.own[q] !== -5 && !(this.path[q]))) continue;
        if (!this.inYard(this.X0 + ii, this.Z0 + jj) && !goal) continue;
        const dh = Math.abs(this.Y[q] - this.Y[k]); if (dh > 1) continue;
        let u = noise[q]; if (u !== u) u = noise[q] = H(this.X0 + ii, 31, this.Z0 + jj, this.o.seed);
        const nd = d + (this.path[q] ? 0.4 : 1) + dh * 0.6 + u * 0.35;
        if (nd < dist[q]) { dist[q] = nd; prev[q] = k; push(nd, q); }
      }
    }
    return null;
  }
  // (siteRules 5) the cells from which the paths can be walked to, as things stand: a way in that touches none of them is
  // not searched for (most of a crowded village yard's tries)
  reachMap() {
    const N = this.N, n = N * N, seen = new Uint8Array(n);
    if (!this._iny) { this._iny = new Uint8Array(n); for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) this._iny[i * N + j] = this.inYard(this.X0 + i, this.Z0 + j) ? 1 : 0; }
    const src = []; for (let k = 0; k < n; k++) if (this.path[k] === 1 && !this.ext[k]) src.push(k);
    this.reachFrom(seen, src);
    return seen;
  }
  // grow a reach map from new path cells (an over-reach once a part is laid across an old way: the route still decides)
  reachFrom(seen, src) {
    const N = this.N, iny = this._iny, own = this.own, wet = this.wet, path = this.path, Y = this.Y, q = [];
    for (const k of src) { seen[k] = 1; q.push(k); }
    for (let h = 0; h < q.length; h++) {
      const k = q[h], i = (k / N) | 0, j = k - i * N;
      for (let d = 0; d < 4; d++) {
        const ii = d === 0 ? i + 1 : d === 1 ? i - 1 : i, jj = d === 2 ? j + 1 : d === 3 ? j - 1 : j;
        if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue;
        const r = ii * N + jj; if (seen[r] || wet[r] || !iny[r]) continue;
        const o = own[r]; if (!(o === -1 || o === -4 || o === -5 || path[r])) continue;
        if (Math.abs(Y[r] - Y[k]) > 1) continue;
        seen[r] = 1; q.push(r);
      }
    }
  }
  lay(cells) { for (const k of cells) this.path[k] = 1; this.paths.push(cells); this._sat = null; if (this._pre) this.reachFrom(this._pre, cells.filter(k => !this.ext[k])); }

  // place one module of kind `name`; returns the module record or null
  // (def.small: a smaller, steeper-tolerant form the module falls back to where its full size finds no ground: a hillside
  // croft still gets a patch of field)
  add(name, rng, def = MODULES[name]) {
    if (!def || (def.ok && !def.ok(this.o))) return null;
    const props = def.props(rng, this.o), [w0, d0] = def.size(rng, this.o, props), h = this.o.house;
    const door = h.door ?? 0, base = Math.atan2(DIRS[door][1], DIRS[door][0]);
    const spread = { front: [0, 1.1], side: [Math.PI / 2, 0.7], back: [Math.PI, 1.0], any: [0, Math.PI] }[def.side];
    const hcx = (h.x0 + h.x1) / 2, hcz = (h.z0 + h.z1) / 2, hx = (h.x1 - h.x0) / 2, hz = (h.z1 - h.z0) / 2;
    const pre = SITE_RULES.v >= 5 ? (this._pre || (this._pre = this.reachMap())) : null;   // (kept until a path is laid)
    for (let t = 0, T = this.o.tries ?? 24; t < T; t++) {
      const sgn = rng.chance(0.5) ? 1 : -1, a = base + sgn * spread[0] + (rng.f() * 2 - 1) * spread[1];
      const ca = Math.cos(a), sa = Math.sin(a), rot = rng.chance(0.5), w = rot ? d0 : w0, d = rot ? w0 : d0;
      for (let r = def.band[0]; r <= def.band[1]; r++) {
        // out from the house's reserved ground along the ray, r blocks of air between
        const reach = Math.max(Math.abs(ca) > 1e-6 ? (hx + this.hm + 2 + MB + w / 2 + r) / Math.abs(ca) : 1e9, 0), reachZ = Math.abs(sa) > 1e-6 ? (hz + this.hm + 2 + MB + d / 2 + r) / Math.abs(sa) : 1e9;
        const L = Math.min(reach, reachZ), mx = Math.round(hcx + ca * L - (w - 1) / 2), mz = Math.round(hcz + sa * L - (d - 1) / 2);
        const b = { x0: mx, z0: mz, x1: mx + w - 1, z1: mz + d - 1 }, y = this.fits(def, b);
        if (y === null) continue;
        const m = Object.assign(b, { i: this.mods.length, name, def, props, y, w, d, rng, terrace: !!def.terrace });
        const saved = this.grade(m);
        // the entrance: a gate (or door, or work side) in the middle of the side that faces the house's front step
        const sides = [0, 1, 2, 3].map(s => { const [dx, dz] = DIRS[s], ex = dx ? (dx > 0 ? b.x1 + 1 : b.x0 - 1) : (b.x0 + b.x1) >> 1, ez = dz ? (dz > 0 ? b.z1 + 1 : b.z0 - 1) : (b.z0 + b.z1) >> 1; return [dx * (this.start.x - ex) + dz * (this.start.z - ez), s, ex, ez]; }).sort((p, q) => q[0] - p[0]);
        let done = null;
        for (const [, s, ex, ez] of sides.slice(0, 2)) {
          const ek = this.k(ex, ez); if (ek < 0 || this.wet[ek] || this.own[ek] !== -1) continue;
          if (Math.abs(this.Y[ek] - y) > 1) continue;   // the step from the gate to the bank outside it
          const Y0 = this.Y[ek]; if (def.door) this.Y[ek] = y;   // a door's apron lies level with the floor (the house keeps the doorway clear two out)
          if (pre && !DIRS.some(([a, c]) => { const q = this.k(ex + a, ez + c); return q >= 0 && pre[q] && this.own[q] !== m.i && Math.abs(this.Y[q] - this.Y[ek]) <= 1; })) { this.Y[ek] = Y0; continue; }
          const cells = this.route(ex, ez); if (!cells) { this.Y[ek] = Y0; continue; }
          const [dx, dz] = DIRS[s]; m.side = s; m.gate = [ex - dx, ez - dz]; m.entrance = [ex, ez]; this.lay(cells); done = cells; break;
        }
        if (!done) { for (const [k, Y, own, bank] of saved) { this.Y[k] = Y; this.own[k] = own; this.bank[k] = bank; } continue; }
        this.mods.push(m);
        return m;
      }
    }
    if (def.small) { const r = this.add(name, rng, Object.assign(Object.create(def), def.small, { small: null, noTerrace: true })); if (r || SITE_RULES.v < 5) return r; }
    // (worlds since siteRules 5) difficult ground: a terrace cut into the slope and built up on its low side, faced with
    // stone where the fill stands two or more high, for a module that finds no gentler ground
    if (SITE_RULES.v >= 5 && !def.terrace && !def.noTerrace && !this.o.village && def.maxRise < 6) return this.add(name, rng, Object.assign(Object.create(def), def.small || {}, { small: null, terrace: true, maxRise: (def.small?.maxRise ?? def.maxRise) + 4, band: [0, 12] }));
    return null;
  }
  // a lane out of the yard on the door's side: the way in and out
  lane() {
    const h = this.o.house, [dx, dz] = DIRS[h.door ?? 0], R = this.R;
    const goal = k => { const i = (k / this.N) | 0, j = k - i * this.N, x = this.X0 + i, z = this.Z0 + j; return Math.max(Math.abs(x - this.o.cx), Math.abs(z - this.o.cz)) >= R && dx * (x - this.o.cx) + dz * (z - this.o.cz) >= R * 0.5; };
    const st = this.k(this.start.x, this.start.z); if (st < 0 || this.start.wet) return null;
    const cells = this.route(this.start.x, this.start.z, goal);
    if (cells) { this.lay(cells); this.exit = cells[cells.length - 1]; }
    return cells;
  }
  // write it all: the grading, the paths, then every module's own generator
  build() {
    const plan = this.plan, o = this.o, P = o.P, surf = o.surf ?? B.grass;
    for (const m of this.mods) {
      const x0 = m.x0 - MB, z0 = m.z0 - MB, x1 = m.x1 + MB, z1 = m.z1 + MB;
      let lo = 1e9, hi = -1e9; this.each(x0, z0, x1, z1, (x, z, k) => { lo = Math.min(lo, this.g[k], this.Y[k]); hi = Math.max(hi, this.g[k], this.Y[k]); });
      plan.op(x0, lo - 2, z0, x1, hi + 14, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
        const k = this.k(x, z), g = this.g[k], want = this.Y[k], inside = this.own[k] === m.i;
        if (this.wet[k] || (!inside && this.bank[k] !== m.i)) return;
        const face = m.terrace && want - g >= 2 && (!inside || x === m.x0 || x === m.x1 || z === m.z0 || z === m.z1);   // a terrace's stone face
        if (g < want) for (let q = g + 1; q < want; q++) c.set(x, q, z, face ? (P?.rough ? P.rough(x, q, z) : B.cobblestone) : B.dirt);
        c.set(x, want, z, surf);
        for (let q = want + 1; q <= Math.max(g, want) + 12; q++) { if (q <= g || inside) c.set(x, q, z, 0); else { const b = c.get(x, q, z); if (isCover(b)) c.set(x, q, z, 0); } }
      }), 0);
    }
    if (this.paths.length) {
      const cells = [...new Set(this.paths.flat())].filter(k => (this.own[k] !== -4 || !this.o.house.entrance?.stair) && !this.ext[k]);
      if (cells.length) { const xs = cells.map(k => this.X0 + ((k / this.N) | 0)), zs = cells.map(k => this.Z0 + k % this.N), ys = cells.map(k => this.Y[k]);
      const set = new Set(cells), living = o.living;
      plan.op(Math.min(...xs), Math.min(...ys) - 1, Math.min(...zs), Math.max(...xs), Math.max(...ys) + 12, Math.max(...zs), c => c.cols(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), (x, z) => {
        const k = this.k(x, z); if (!set.has(k)) return;
        const y = this.Y[k], u = H(x, 41, z, o.seed);
        c.set(x, y, z, living ? (u < 0.82 ? B.trodden_path : B.gravel) : u < 0.5 ? B.trodden_path : u < 0.75 ? B.gravel : surf);
        for (let q = y + 1; q <= y + 12; q++) { const b = c.get(x, q, z); if (isCover(b)) c.set(x, q, z, 0); }
      }), 0); }
    }
    for (const m of this.mods) m.def.gen(plan, m, this);
    // what each part is for: the needs it meets and the room it supplies, joined to the front door by its path
    this.serves = {}; this.links = [];
    for (const m of this.mods) { for (const n of m.def.serves || []) (this.serves[n] || (this.serves[n] = [])).push(m.name); this.links.push({ name: m.name, serves: m.def.serves || [], uses: m.def.uses ?? null, gate: m.gate }); }
    plan.yard = this;
  }
}

// ---------- shared pieces ----------
// a fence round the footprint's edge at its graded level, a gate in the entrance; broken (gaps, never floating) on a ruin
function fenceRing(plan, m, yard, o = {}) {
  const y = m.y, P = yard.o.P, F = P?.W?.fence ?? B.oak_fence, [gx, gz] = m.gate, keep = o.keep ?? 1, seed = yard.o.seed;
  plan.op(m.x0, y + 1, m.z0, m.x1, y + 1, m.z1, c => c.cols(m.x0, m.z0, m.x1, m.z1, (x, z) => {
    if (x !== m.x0 && x !== m.x1 && z !== m.z0 && z !== m.z1) return;
    if (x === gx && z === gz) { if (keep >= 1 || H(x, 43, z, seed) < keep) c.set(x, y + 1, z, gateFor(m.side, !yard.o.living)); return; }
    if (keep >= 1 || H(x, 42, z, seed) < keep) c.set(x, y + 1, z, F);
  }), 1);
}
const interior = m => [m.x0 + 1, m.z0 + 1, m.x1 - 1, m.z1 - 1];

// ---------- the modules ----------
// a fenced field: rows of one crop along a water channel, a gate facing the house, sometimes a scarecrow
defineModule('field', {
  serves: ['grow'], uses: 'pantry',
  maxRise: 4, side: 'back', band: [1, 9], fenced: true,
  props: (rng, o) => ({ crop: rng.pick(CROPS()), scarecrow: rng.chance(0.45) }),
  size: rng => [rng.int(7, 13), rng.int(6, 10)],
  small: { size: rng => [rng.int(6, 8), rng.int(5, 7)], maxRise: 5, side: 'any', band: [0, 12] },
  gen(plan, m, yard) {
    const { y } = m, o = yard.o, burned = o.burned, living = o.living, seed = o.seed, [ix0, iz0, ix1, iz1] = interior(m);
    const alongX = m.w >= m.d, mid = alongX ? (iz0 + iz1) >> 1 : (ix0 + ix1) >> 1;
    const sc = m.props.scarecrow && !burned ? [alongX ? ix0 + 1 + ((m.w - 2) >> 2) : (mid === ix0 + 1 ? ix1 - 1 : ix0 + 1), alongX ? (mid === iz0 + 1 ? iz1 - 1 : iz0 + 1) : iz0 + 1 + ((m.d - 2) >> 2)] : null;
    { const [dx, dz] = DIRS[m.side]; let kx = m.gate[0] - dx, kz = m.gate[1] - dz; if (dx) kz += kz + 1 <= iz1 ? 1 : -1; else kx += kx + 1 <= ix1 ? 1 : -1; m.chestAt = [kx, kz]; }   // the farmer's chest just inside the gate
    plan.op(ix0, y - 1, iz0, ix1, y + 4, iz1, c => c.cols(ix0, iz0, ix1, iz1, (x, z) => {
      const onMid = alongX ? z === mid : x === mid;
      if (burned) { c.set(x, y, z, H(x, 1, z, seed) < 0.5 ? B.gravel : B.dirt); return; }
      if (onMid && (living || H(x, 4, z, seed) < 0.5)) { c.set(x, y, z, B.water); c.set(x, y - 1, z, B.dirt); return; }
      if (x === m.chestAt[0] && z === m.chestAt[1]) { c.set(x, y, z, B.dirt); return; }
      if (sc && x === sc[0] && z === sc[1]) { c.set(x, y, z, B.dirt); const F = o.P?.W?.fence ?? B.oak_fence; c.set(x, y + 1, z, F); c.set(x, y + 2, z, F); c.set(x, y + 3, z, B.pumpkin ?? B.straw_bale); return; }
      if (living) { c.set(x, y, z, B.farmland); c.set(x, y + 1, z, B[m.props.crop + '_' + (1 + Math.floor(H(x, 2, z, seed) * 3))] ?? 0); return; }
      const tilled = H(x, 5, z, seed) < 0.6, u = H(x, 3, z, seed);
      c.set(x, y, z, tilled ? B.farmland : B.dirt);
      if (u < 0.15 && tilled) c.set(x, y + 1, z, B[m.props.crop + '_0'] ?? 0); else if (u < 0.4) c.set(x, y + 1, z, B.tall_grass ?? 0);
    }), 1);
    fenceRing(plan, m, yard, { keep: burned ? 0.45 : living ? 1 : 0.75 });
  },
});
// an animal pen: grass trodden to dirt, a trough and a bale inside, the beasts (a spawn marker)
defineModule('pen', {
  serves: ['grow'], uses: 'pantry',
  maxRise: 3, side: 'side', band: [1, 9], fenced: true,
  props: rng => ({ mob: rng.pick(['sheep', 'cow', 'pig', 'chicken']), n: rng.int(2, 4) }),
  size: rng => [rng.int(6, 10), rng.int(6, 9)],
  gen(plan, m, yard) {
    const { y } = m, o = yard.o, seed = o.seed, [ix0, iz0, ix1, iz1] = interior(m);
    // the trough and bale in the corners away from the gate
    const fx = m.gate[0] - m.x0 < m.x1 - m.gate[0] ? ix1 : ix0, fz = m.gate[1] - m.z0 < m.z1 - m.gate[1] ? iz1 : iz0;
    plan.op(ix0, y, iz0, ix1, y + 2, iz1, c => c.cols(ix0, iz0, ix1, iz1, (x, z) => {
      if (H(x, 2, z, seed) < 0.35) c.set(x, y, z, B.dirt);
      if (o.burned) return;
      if (x === fx && z === fz && o.living) c.set(x, y + 1, z, B.water_trough ?? B.straw_bale);
      else if (x === fx && z === (fz === iz0 ? iz0 + 1 : iz1 - 1) && (o.living || H(x, 3, z, seed) < 0.5)) c.set(x, y + 1, z, B.straw_bale);
    }), 1);
    fenceRing(plan, m, yard, { keep: o.burned ? 0.4 : o.living ? 1 : 0.7 });
    if (o.living) plan.mark((ix0 + ix1) >> 1, y + 1, (iz0 + iz1) >> 1, { t: 'spawn', mob: m.props.mob, n: m.props.n, passive: true });
  },
});
// a kitchen garden: a small fenced plot of mixed greens, a compost bin in the corner
defineModule('garden', {
  serves: ['grow', 'waste'], uses: 'hearth',
  maxRise: 2, side: 'side', band: [0, 6], fenced: true,
  ok: o => !o.burned,
  props: rng => ({ crops: [rng.pick(CROPS()), rng.pick(CROPS())] }),
  size: rng => [rng.int(5, 7), rng.int(5, 6)],
  gen(plan, m, yard) {
    const { y } = m, o = yard.o, seed = o.seed, [ix0, iz0, ix1, iz1] = interior(m);
    const cx = m.gate[0] > (m.x0 + m.x1) / 2 ? ix0 : ix1, cz = m.gate[1] > (m.z0 + m.z1) / 2 ? iz0 : iz1;
    plan.op(ix0, y, iz0, ix1, y + 1, iz1, c => c.cols(ix0, iz0, ix1, iz1, (x, z) => {
      if (x === cx && z === cz) { c.set(x, y + 1, z, o.living ? (B.composter_4 ?? B.barrel) : B.composter_1 ?? 0); return; }
      const crop = m.props.crops[(x + z) & 1];
      c.set(x, y, z, B.farmland);
      if (o.living || H(x, 6, z, seed) < 0.4) c.set(x, y + 1, z, B[crop + '_' + (1 + Math.floor(H(x, 7, z, seed) * 3))] ?? 0);
    }), 1);
    fenceRing(plan, m, yard, { keep: o.living ? 1 : 0.8 });
  },
});
// a well: a stone kerb over a shaft of water, a roof on posts or a winch beam, the bucket chain hung from it
defineModule('well', {
  serves: ['water', 'wash'], uses: 'hearth',
  maxRise: 2, side: 'front', band: [0, 6],
  ok: o => !o.burned,
  props: rng => ({ head: rng.pick(['roof', 'winch']), deep: rng.int(4, 8), postH: rng.int(2, 3) }),
  size: () => [5, 5],
  gen(plan, m, yard) {
    const { y } = m, o = yard.o, P = o.P, x = m.x0 + 2, z = m.z0 + 2, { head, deep, postH } = m.props, F = P?.W?.fence ?? B.oak_fence;
    const rough = (a, b, c) => P?.rough ? P.rough(a, b, c) : B.cobblestone;
    plan.op(x - 1, y - deep - 1, z - 1, x + 1, y + postH + 3, z + 1, c => {
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const rim = a || b;
        for (let q = y - deep; q <= y; q++) c.set(x + a, q, z + b, rim ? rough(x + a, q, z + b) : q < y ? (o.living ? B.water : 0) : 0);
        if (rim) c.set(x + a, y + 1, z + b, rough(x + a, y + 1, z + b));
      }
      c.set(x, y - deep - 1, z, rough(x, y - deep - 1, z));
      if (head === 'roof') {
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let q = 2; q <= postH + 1; q++) c.set(x + a, y + q, z + b, F);
        c.box(x - 1, y + postH + 2, z - 1, x + 1, y + postH + 2, z + 1, P?.W?.slab ?? B.oak_slab);
        if (o.living) c.set(x, y + postH + 1, z, B.iron_chain ?? 0);   // hung from the roof's underside
      } else {
        for (const a of [-1, 1]) for (let q = 2; q <= postH + 1; q++) c.set(x + a, y + q, z, F);
        for (let a = -1; a <= 1; a++) c.set(x + a, y + postH + 2, z, P?.W?.log ?? B.oak_log);
        if (o.living) c.set(x, y + postH + 1, z, B.iron_chain ?? 0);   // hung from the beam
      }
      // (siteRules 5) a trough on the far side of the kerb, to wash and water the beasts at
      if (SITE_RULES.v >= 5 && o.living && m.gate && B.water_trough !== undefined) c.set(2 * x - m.gate[0], y + 1, 2 * z - m.gate[1], B.water_trough);
    }, 1);
  },
});
// a woodpile: split logs stacked two high on a chopping stump's ground
defineModule('woodpile', {
  serves: ['heat'], uses: 'hearth',
  maxRise: 2, side: 'side', band: [0, 4],
  props: rng => ({ len: rng.int(2, 4), high: rng.int(1, 2) }),
  size: (rng, o, p) => [p.len + 2, 3],
  // (siteRules 5: a short stack anywhere round the house where no row finds room)
  small: { props: rng => ({ len: 1, high: rng.int(1, 2) }), maxRise: 3, side: 'any', band: [0, 12], ok: o => SITE_RULES.v >= 5 },
  gen(plan, m, yard) {
    const { y } = m, o = yard.o, P = o.P, log = o.burned ? (B.charred_planks ?? P?.W?.log) : (P?.W?.log ?? B.oak_log), alongX = m.w >= m.d;
    plan.op(m.x0, y + 1, m.z0, m.x1, y + 3, m.z1, c => {
      for (let k = 0; k < m.props.len; k++) {
        const x = alongX ? m.x0 + 1 + k : m.x0 + 1, z = alongX ? m.z0 + 1 : m.z0 + 1 + k;
        if (SITE_RULES.v >= 3 && !o.burned) {   // real piles (src/storepile.js): they hold wood, and the folk burn and restack it
          const lvl = o.living ? (m.props.high > 1 && k < m.props.len - 1 ? 5 : 3) : 1;
          c.set(x, y + 1, z, storeIdFor('woodpile', lvl, alongX ? 1 : 0));   // log ends out to the front of the row
          continue;
        }
        c.set(x, y + 1, z, log);
        if (m.props.high > 1 && k < m.props.len - 1 && !o.burned) c.set(x, y + 2, z, log);
      }
      // (siteRules 5) the chopping block at the row's end, where the wood is split
      if (SITE_RULES.v >= 5 && o.living) for (const k of [m.props.len, -1]) {   // (at the row's end, or its start: never in the way in)
        const x = alongX ? m.x0 + 1 + k : m.x0 + 1, z = alongX ? m.z0 + 1 : m.z0 + 1 + k;
        if (x < m.x0 || z < m.z0 || x > m.x1 || z > m.z1 || (m.gate && x === m.gate[0] && z === m.gate[1])) continue;
        c.set(x, y + 1, z, P?.W?.log ?? B.oak_log); break;
      }
    }, 1);
  },
});
// haystacks: bales stacked by the fields
defineModule('hay', {
  serves: ['grow'], uses: 'store',
  maxRise: 2, side: 'back', band: [0, 8],
  props: rng => ({ n: rng.int(2, 4) }),
  size: () => [4, 4],
  gen(plan, m, yard) {
    const { y } = m, o = yard.o, bale = o.burned ? (B.charred_planks ?? B.straw_bale) : B.straw_bale;
    plan.op(m.x0 + 1, y + 1, m.z0 + 1, m.x0 + 2, y + 2, m.z0 + 2, c => {
      for (let k = 0; k < 4; k++) { const x = m.x0 + 1 + (k & 1), z = m.z0 + 1 + (k >> 1); if (k < m.props.n) { c.set(x, y + 1, z, bale); if (k === 0 && !o.burned) c.set(x, y + 2, z, bale); } }
    }, 1);
  },
});
// a lamp post by the way to the door
defineModule('lamp', {
  serves: ['light'], uses: null,
  maxRise: 1, side: 'front', band: [0, 3],
  ok: o => o.living,
  size: () => [3, 3],
  gen(plan, m, yard) {
    const { y } = m, P = yard.o.P, x = m.x0 + 1, z = m.z0 + 1, F = P?.W?.fence ?? B.oak_fence;
    plan.op(x, y + 1, z, x, y + 3, z, c => { c.set(x, y + 1, z, F); c.set(x, y + 2, z, F); c.set(x, y + 3, z, P?.lantern ?? B.old_lantern); }, 1);
  },
});
// a shed: a small store house (houses.js) on the module's graded ground, its door toward the house
defineModule('shed', {
  serves: ['store', 'work'], uses: 'store',
  maxRise: 3, side: 'side', band: [1, 8], door: true,
  ok: o => o.living,   // (a ruined roof leaves loose tiles hanging: an empty farm has no shed)
  props: rng => ({ sw: rng.pick([5, 5, 6, 7]), style: rng.pick(['plank', 'plank', 'stone']), over: rng.pick([0, 1]) }),
  size: (rng, o, p) => [p.sw + 2, p.sw + 2],
  gen(plan, m, yard) {
    const o = yard.o, P = o.P, sw = m.props.sw;
    const sp = { w: sw, d: sw, floors: 1, fh: 4, style: m.props.style, roof: P?.R?.name === 'flat' ? 'flat' : 'gable', rooms: [['store']], chimney: 0, porch: 0, winEvery: 4, over: m.props.over, axisX: true, role: 'shed', margin: 0, stilts: false, approach: false };
    const s = placeHouse(plan, sp, m.x0 + 1 + (sw >> 1), m.z0 + 1 + (sw >> 1), m.y, m.side, { P, D: o.D, story: o.story, rng: m.rng.sub(5), seed: (o.seed + 61 + m.i) | 0, ground: o.surf, role: 'shed' });
    const [dx, dz] = DIRS[m.side];
    m.door = [dx ? (dx > 0 ? s.x1 : s.x0) : (s.x0 + s.x1) >> 1, dz ? (dz > 0 ? s.z1 : s.z0) : (s.z0 + s.z1) >> 1];
    m.gate = [m.door[0] + dx, m.door[1] + dz];   // the shed's way in: the apron before its door
  },
});

// (siteRules 5) a privy behind the house: a plank hut over the pit, a door toward the path, a slab roof
defineModule('privy', {
  serves: ['waste'], uses: null,
  maxRise: 2, side: 'back', band: [2, 10], door: true,
  ok: o => !o.burned,
  size: () => [3, 3],
  gen(plan, m, yard) {
    const { y } = m, o = yard.o, P = o.P, [gx, gz] = m.gate, [dx] = DIRS[m.side], plank = P?.W?.planks ?? B.oak_planks;
    plan.op(m.x0, y, m.z0, m.x1, y + 3, m.z1, c => {
      for (let x = m.x0; x <= m.x1; x++) for (let z = m.z0; z <= m.z1; z++) {
        const ring = x === m.x0 || x === m.x1 || z === m.z0 || z === m.z1;
        if (!ring) { c.set(x, y, z, B.composter_1 ?? B.dirt); c.set(x, y + 1, z, 0); c.set(x, y + 2, z, 0); }
        else if (x === gx && z === gz) { c.set(x, y + 1, z, o.living ? DOOR(dx ? 1 : 0, 0) : 0); c.set(x, y + 2, z, o.living ? DOOR(dx ? 1 : 0, 1) : 0); }
        else { c.set(x, y + 1, z, plank); c.set(x, y + 2, z, plank); }
        c.set(x, y + 3, z, P?.W?.slab ?? B.oak_slab);
      }
    }, 1);
  },
});
// (siteRules 5) a water butt by the house where there is no well: a cauldron of rainwater and a barrel
defineModule('butt', {
  serves: ['water'], uses: 'hearth',
  maxRise: 3, side: 'any', band: [0, 10],
  ok: o => !o.burned,
  size: () => [3, 3],
  gen(plan, m, yard) {
    const { y } = m, x = m.x0 + 1, z = m.z0 + 1;
    plan.op(x, y + 1, z, x + 1, y + 1, z, c => { c.set(x, y + 1, z, B.cauldron ?? B.barrel); c.set(x + 1, y + 1, z, B.barrel); }, 1);
  },
});
// (siteRules 5) a compost heap where no privy or garden finds room
defineModule('compost', {
  serves: ['waste'], uses: null,
  maxRise: 3, side: 'any', band: [0, 12],
  size: () => [3, 3],
  gen(plan, m, yard) {
    const { y } = m, x = m.x0 + 1, z = m.z0 + 1, o = yard.o;
    plan.op(x, y + 1, z, x, y + 1, z, c => c.set(x, y + 1, z, o.living ? (B.composter_4 ?? B.composter) : (B.composter_1 ?? B.composter)), 1);
  },
});

// the mix of a home's yard by how it lives: [module, chance] in placing order (large first)
export const YARD_MIX = {
  farmstead: [['field', 1], ['field', 0.35], ['pen', 0.7], ['pen', 0.25], ['shed', 0.55], ['garden', 0.5], ['well', 0.6], ['woodpile', 1], ['hay', 0.5], ['lamp', 0.8]],
  starter: [['field', 1], ['garden', 1], ['pen', 0.6], ['well', 0.5], ['woodpile', 1], ['lamp', 1]],
  vacant: [['garden', 1], ['field', 0.5], ['well', 0.6], ['woodpile', 1]],
  burned: [['field', 1], ['pen', 0.5], ['woodpile', 1], ['hay', 0.4]],   // (no shed: a burned roof leaves loose tiles)
};
// (siteRules 5) every home has water, fuel, food growing and somewhere for its waste: the well, the privy and the woodpile
// always asked for, then for any need still unmet the next part that meets it
export const YARD_MIX5 = {
  farmstead: [['field', 1], ['field', 0.35], ['pen', 0.7], ['pen', 0.25], ['shed', 0.55], ['well', 1], ['garden', 0.5], ['privy', 1], ['woodpile', 1], ['hay', 0.5], ['lamp', 0.8]],
  starter: [['field', 1], ['garden', 1], ['pen', 0.6], ['well', 1], ['privy', 1], ['woodpile', 1], ['lamp', 1]],
  vacant: [['garden', 1], ['field', 0.5], ['well', 1], ['privy', 1], ['woodpile', 1]],
  burned: YARD_MIX.burned,
  // a village house: the village has the well, the fields and the lanes; a house keeps its garden, woodpile and privy
  village: [['garden', 0.7], ['woodpile', 1], ['privy', 1]],
};
export const YARD_NEEDS = { water: ['well', 'butt'], heat: ['woodpile'], grow: ['field', 'garden'], waste: ['privy', 'compost', 'garden'] };

// compose a yard round a placed house: draw the mix, place each module (its own seeded stream), the lane out, build
// (o.needs: the needs the yard must meet, rooms.js; o.met: those the village meets already)
export function composeYard(plan, o, mix) {
  const yard = new Yard(plan, o), rng = o.rng;
  if (o.prep) { o.prep(yard); const sk = yard.k(yard.start.x, yard.start.z); if (sk >= 0) { yard.ext[sk] = 0; yard.path[sk] = 1; } }   // (the front step is this yard's own)
  for (const [name, p] of mix) { const r = rng.sub(97 + yard.mods.length * 13 + name.length); if (rng.chance(p)) yard.add(name, r); }
  if (o.needs && SITE_RULES.v >= 5) for (const need of o.needs) {
    if ((o.met || []).includes(need) || yard.mods.some(m => (m.def.serves || []).includes(need))) continue;
    for (const name of YARD_NEEDS[need] || []) if (yard.add(name, rng.sub(311 + need.length * 7 + name.length))) break;
  }
  if (!o.noLane) yard.lane();
  yard.build();
  return yard;
}
