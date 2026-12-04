// The place field: what an area has become from what was built and grown in it. Every block radiates its
// emanation (src/magic/emanation.js) into its surroundings by distance, indoors or out: a flower garden, an
// open-air shrine, a stone circle and a campfire clearing all make a field. Enclosure (walls, roof, a lit closed
// space, found by a bounded flood fill like main.js isHouse) only multiplies it (up to x1.5); it never gates it.
//
// Incremental and cheap: the world is cut into 4^3 cells, each cell keeps the short list of its emitting blocks
// (rebuilt lazily after a block change in it, 64 reads), and a query sums the emitters within R blocks of the
// query cell's centre. Results are cached per query cell until a block change nearby (16^3 region epochs) or a
// time-out. Nothing runs per frame: queries come from spawning, enchanting, resting items and the rare mote.
// Pure logic (no document, no three.js): the same code runs in the browser, the MP server and node tests.
import { BLOCKS } from '../blocks.js';
import * as OR from '../orient.js';
import * as core from '../core/core.js';
import { ASPECTS } from './aspects.js';
import { emanationOf, AK, AI } from './emanation.js';
import { ESS_EMIT } from './essence.js';
import { HOOKS } from '../registry.js';

export const CELL = 4, R = 8, SPAN = Math.ceil(R / CELL);   // query reach in cells
export const NEUTRAL = 0.05;                                 // below this the field changes nothing anywhere
const FALL = 3;                                              // distance scale of the falloff
const SOFT = 0.8;                                            // soft clamp: 1 - exp(-raw / SOFT)
const TTL = 600;                                             // ticks a cached field may live without edits
const POWER_SOFT = 3;                                        // summed weighted power for 63% of the full
// complementary aspects: together a place is more than the sum
export const HARMONY = [['warmth', 'comfort'], ['lore', 'light'], ['lore', 'sight'], ['life', 'light'], ['life', 'mend'], ['warmth', 'nourish'], ['comfort', 'ward'], ['luck', 'life'], ['lore', 'comfort']];
const POL = AK.map(k => ASPECTS[k].polarity || 0);
const HI = HARMONY.map(([a, b]) => [AI[a], AI[b]]).filter(([a, b]) => a !== undefined && b !== undefined);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const wallish = b => b < 0 || (b > 0 && !!(BLOCKS[b]?.solid || BLOCKS[b]?.door || BLOCKS[b]?.name === 'glass_pane'));
const opaque = b => b > 0 && !!BLOCKS[b]?.opaque;

export const NEUTRAL_FIELD = Object.freeze({ asp: Object.freeze({}), good: 0, dark: 0, twin: 0, harmony: 0, enclosure: 0, lit: 0, life: 0, dominant: null, mag: 0, polarity: 0, power: 0, emitters: 0 });

export class AuraField {
  constructor(world) {
    this.world = world; this.cells = new Map(); this.fcache = new Map(); this.epochs = new Map(); this.now = 0; this.softUntil = Infinity;
    this.stats = { builds: 0, queries: 0, hits: 0, fills: 0 };
  }
  setWorld(w) { if (w !== this.world) { this.world = w; this.clear(); } }
  // ---- drains: the Athanor takes a little of a region's excess power for a while (16^3 regions, recovers)
  regionKey(x, y, z) { return this.dimKey() + (Math.floor(x) >> 4) + ',' + (Math.floor(y) >> 4) + ',' + (Math.floor(z) >> 4); }
  drain(x, y, z, amt) { this.drains ||= new Map(); const k = this.regionKey(x, y, z); this.drains.set(k, Math.min(1, (this.drains.get(k) || 0) + amt)); }
  drainAt(x, y, z) { return this.drains?.get(this.regionKey(x, y, z)) || 0; }
  recover(f = 0.99) { if (!this.drains) return; for (const [k, v] of this.drains) { const n = v * f - 0.0002; if (n <= 0) this.drains.delete(k); else this.drains.set(k, n); } }
  saveDrains() { return this.drains ? [...this.drains].map(([k, v]) => [k, +v.toFixed(4)]) : []; }
  loadDrains(list) { this.drains = new Map(list || []); }
  clear() { this.cells.clear(); this.fcache.clear(); this.epochs.clear(); }
  dimKey() { return (this.world?.dim | 0) + '|'; }
  // ---- cells: the emitters of one 4^3 cell
  cell(cx, cy, cz) {
    const k = this.dimKey() + cx + ',' + cy + ',' + cz;
    let c = this.cells.get(k);
    if (c && !(c.partial && this.now - c.t > 100)) return c;
    const w = this.world, x0 = cx * CELL, y0 = cy * CELL, z0 = cz * CELL, dim = w?.dim | 0;
    const em = []; let partial = false;
    // placed blocks that carry their own essence (sparse, src/magic/essence.js EssenceMap): only looked up
    // when the cell's section holds any
    const ess = this.ess && this.ess.hasSection(dim, x0, y0, z0) ? this.ess : null;
    for (let y = y0; y < y0 + CELL; y++) for (let z = z0; z < z0 + CELL; z++) for (let x = x0; x < x0 + CELL; x++) {
      const b = w.get(x, y, z);
      if (b < 0) { partial = true; continue; }
      if (!b) continue;
      let e = emanationOf(b);
      const own = ess && ess.get(dim, x, y, z);
      if (own?.a) e = withEssence(e, own);
      if (e && !e.trace) em.push(x + 0.5, y + 0.5, z + 0.5, e);   // traces are too faint to sum (open terrain stays neutral)
    }
    c = { em, partial, t: this.now };
    this.stats.builds++;
    if (this.cells.size > 24000) { let n = 0; for (const kk of this.cells.keys()) { this.cells.delete(kk); if (++n > 6000) break; } }
    this.cells.set(k, c);
    return c;
  }
  // a block changed: its cell rebuilds on the next query, cached fields nearby expire
  invalidate(x, y, z, old, b) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const touchesEm = old === undefined || emanationOf(old) || emanationOf(b);
    const touchesWall = old === undefined || wallish(old) !== wallish(b) || opaque(old) !== opaque(b);
    if (!touchesEm && !touchesWall) return false;
    if (touchesEm) this.cells.delete(this.dimKey() + Math.floor(x / CELL) + ',' + Math.floor(y / CELL) + ',' + Math.floor(z / CELL));
    if (b !== undefined) core.auraSetCell(this.world, x, y, z, b);
    const rk = this.dimKey() + (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4);
    this.epochs.set(rk, (this.epochs.get(rk) || 0) + 1);
    return true;
  }
  epochSum(cx, cy, cz) {
    const lo = v => (v * CELL - R - 1) >> 4, hi = v => (v * CELL + CELL + R) >> 4, dk = this.dimKey();
    let s = 0;
    for (let ry = lo(cy); ry <= hi(cy); ry++) for (let rz = lo(cz); rz <= hi(cz); rz++) for (let rx = lo(cx); rx <= hi(cx); rx++) s += this.epochs.get(dk + rx + ',' + ry + ',' + rz) || 0;
    return s;
  }
  // ---- the field at a point (shared by every point of its 4^3 cell)
  at(x, y, z) {
    this.stats.queries++;
    const cx = Math.floor(Math.floor(x) / CELL), cy = Math.floor(Math.floor(y) / CELL), cz = Math.floor(Math.floor(z) / CELL);
    const k = this.dimKey() + cx + ',' + cy + ',' + cz, ep = this.epochSum(cx, cy, cz);
    const hit = this.fcache.get(k);
    if (hit && hit.ep === ep && this.now - hit.t < TTL) { this.stats.hits++; return HOOKS.fieldAt.length ? this.living(x, y, z, hit.f) : hit.f; }
    const f = this.compute(cx, cy, cz);
    if (this.fcache.size > 6000) { let n = 0; for (const kk of this.fcache.keys()) { this.fcache.delete(kk); if (++n > 2000) break; } }
    this.fcache.set(k, { ep, t: this.now, f });
    return HOOKS.fieldAt.length ? this.living(x, y, z, f) : f;
  }
  // the field when it is cached, or when this tick's budget for cold fields (softUntil, performance.now() ms; set by
  // the aura system each tick) is not spent; else null (the caller tries again later). Performance owner 2026-11-29:
  // a cold field reads ~7^3 cells of blocks; several in one tick (life attempts, bold hostiles) were 50-150 ms.
  soft(x, y, z) {
    if (!(performance.now() > this.softUntil)) return this.at(x, y, z);
    const cx = Math.floor(Math.floor(x) / CELL), cy = Math.floor(Math.floor(y) / CELL), cz = Math.floor(Math.floor(z) / CELL);
    const hit = this.fcache.get(this.dimKey() + cx + ',' + cy + ',' + cz);
    if (hit && hit.ep === this.epochSum(cx, cy, cz) && this.now - hit.t < TTL) return this.at(x, y, z);
    return null;
  }
  // living things on top of the cached block field (HOOKS.fieldAt: pets at home); never cached, they move
  living(x, y, z, f) { for (const h of HOOKS.fieldAt) { const r = h(this, x, y, z, f); if (r) f = r; } return f; }
  hasEssInBox(cx, cy, cz) {
    if (!this.ess) return false;
    const dim = this.world?.dim | 0;
    const x0 = (cx - SPAN) * CELL, x1 = (cx + SPAN) * CELL + CELL - 1;
    const y0 = (cy - SPAN) * CELL, y1 = (cy + SPAN) * CELL + CELL - 1;
    const z0 = (cz - SPAN) * CELL, z1 = (cz + SPAN) * CELL + CELL - 1;
    for (let sy = y0 >> 4; sy <= y1 >> 4; sy++)
      for (let sz = z0 >> 4; sz <= z1 >> 4; sz++)
        for (let sx = x0 >> 4; sx <= x1 >> 4; sx++)
          if (this.ess.hasSection(dim, sx << 4, sy << 4, sz << 4)) return true;
    return false;
  }
  compute(cx, cy, cz) {
    const qx = cx * CELL + CELL / 2, qy = cy * CELL + CELL / 2, qz = cz * CELL + CELL / 2;
    const raw = new Float64Array(AK.length);
    let n = 0, light = 0, pow = 0;
    let scanned = null;
    if (core.useWasm() && core.hasAura() && !this.hasEssInBox(cx, cy, cz)) {
      scanned = core.auraScan(this.world, cx, cy, cz, raw, BLOCKS, OR, emanationOf);
    }
    if (scanned) {
      n = scanned.n; pow = scanned.pow; light = scanned.light;
    } else {
      for (let dy = -SPAN; dy <= SPAN; dy++) for (let dz = -SPAN; dz <= SPAN; dz++) for (let dx = -SPAN; dx <= SPAN; dx++) {
        const em = this.cell(cx + dx, cy + dy, cz + dz).em;
        for (let i = 0; i < em.length; i += 4) {
          const ex = em[i] - qx, ey = em[i + 1] - qy, ez = em[i + 2] - qz, d = Math.sqrt(ex * ex + ey * ey + ez * ez);
          if (d > R) continue;
          const e = em[i + 3], wgt = (1 - d / R) / (1 + (d / FALL) * (d / FALL));
          for (const [ai, v] of e.nz) raw[ai] += v * wgt;
          if (e.pow) pow += e.pow * wgt;
          if (e.light) light = Math.max(light, e.light - d);
          n++;
        }
      }
    }
    if (!n) return NEUTRAL_FIELD;
    const a = new Float64Array(AK.length);
    for (let i = 0; i < a.length; i++) a[i] = raw[i] > 0 ? 1 - Math.exp(-raw[i] / SOFT) : 0;
    // opposed pairs dim each other (light against dark is discord, kept for the twin term)
    let goodRaw = 0, darkRaw = 0;
    for (let i = 0; i < a.length; i++) { if (POL[i] > 0) goodRaw += a[i] * POL[i]; else if (POL[i] < 0) darkRaw -= a[i] * POL[i]; }
    let harmony = 0; for (const [i, j] of HI) harmony += Math.sqrt(a[i] * a[j]);
    harmony = clamp(harmony, 0, 1);
    const lit = clamp(light / 12, 0, 1);
    const enclosure = this.enclosure(qx, qy, qz);
    // light and a closed, lit space amplify the good side; darkness amplifies the dark side; enclosure only boosts
    const gMul = (1 + 0.25 * harmony) * (0.85 + 0.3 * lit) * (1 + 0.5 * enclosure * (0.4 + 0.6 * lit));
    const dMul = (0.9 + 0.3 * (1 - lit)) * (1 + 0.25 * enclosure * (1 - lit));
    let good = clamp(1 - Math.exp(-goodRaw * 1.5 * gMul), 0, 1), dark = clamp(1 - Math.exp(-darkRaw * 1.3 * dMul), 0, 1);
    const discord = Math.sqrt(good * dark);
    const twin = good > 0.3 && dark > 0.3 ? +discord.toFixed(4) : 0;
    good = clamp(good - 0.15 * discord, 0, 1); dark = clamp(dark - 0.15 * discord, 0, 1);
    const asp = {}; let dom = null, top = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] < 0.005) continue;
      const v = +clamp(a[i] * (POL[i] >= 0 ? gMul * (1 - 0.15 * discord) : dMul * (1 - 0.15 * discord)), 0, 1).toFixed(4);
      asp[AK[i]] = v; if (v > top) { top = v; dom = AK[i]; }
    }
    const mag = Math.max(good, dark, top);
    const power = 1 - Math.exp(-pow / POWER_SOFT);   // wealth: a hall of gold and crystal approaches 1
    return Object.freeze({ asp: Object.freeze(asp), good: +good.toFixed(4), dark: +dark.toFixed(4), twin, harmony: +harmony.toFixed(4), enclosure: +enclosure.toFixed(3), lit: +lit.toFixed(3),
      life: asp.life || 0, dominant: dom, mag: +mag.toFixed(4), polarity: +(good - dark).toFixed(4), power: +power.toFixed(4), emitters: n });
  }
  // ---- enclosure 0..1: 1 for a closed space (walls, roof, doors), 0.5 for a large covered hall or cave,
  // a little for a porch; 0 in the open. Bounded flood fill (<= 512 cells, roof scan <= 12 up).
  enclosure(qx, qy, qz) {
    this.stats.fills++;
    if (core.useWasm() && core.hasAura()) {
      const v = core.auraEnclosure(this.world, qx, qy, qz, BLOCKS, OR, emanationOf, AK.length);
      if (v !== null) return v;
    }
    const w = this.world;
    let x0 = Math.floor(qx), y0 = Math.floor(qy) - 1, z0 = Math.floor(qz);
    // start in the air near the query point (rooms are at least two high: try the low and middle voxels)
    let found = false;
    for (const dy of [0, -1, 1, 2]) if (!wallish(w.get(x0, y0 + dy, z0))) { y0 += dy; found = true; break; }
    if (!found) return 0;
    const seen = new Set(), q = [x0, y0, z0];
    let roofed = 0, visits = 0;
    while (q.length) {
      const z = q.pop(), y = q.pop(), x = q.pop(), k = x + ',' + y + ',' + z;
      if (seen.has(k)) continue; seen.add(k); visits++;
      let roof = false;
      for (let u = 1; u <= 12; u++) { const b = w.get(x, y + u, z); if (b < 0 || opaque(b)) { roof = true; break; } }
      if (!roof) return +(0.35 * roofed / visits).toFixed(3);     // open sky: a porch at most
      roofed++;
      if (visits >= 512) return 0.5;                                // a big covered space (hall, cave)
      for (const [dx, dy, dz] of N6) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (!wallish(w.get(nx, ny, nz)) && !seen.has(nx + ',' + ny + ',' + nz)) q.push(nx, ny, nz);
      }
    }
    return visits >= 4 ? 1 : 0.3;
  }
}
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// a block's type emanation plus its own essence (x ESS_EMIT), as a fresh emitter record
function withEssence(e, own) {
  const v = new Float32Array(AK.length); if (e) v.set(e.v);
  for (const k in own.a) if (AI[k] !== undefined) v[AI[k]] += own.a[k] * ESS_EMIT;
  const nz = []; let mag = 0; for (let i = 0; i < v.length; i++) if (v[i] > 1e-4) { nz.push([i, v[i]]); mag += v[i]; }
  return { v, nz, light: e?.light || 0, mag, pow: (e?.pow || 0) + (own.t || 0) * 0.03 };
}
