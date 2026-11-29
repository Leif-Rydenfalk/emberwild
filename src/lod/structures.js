// LOD structures (runs in the LOD worker), taken from the real structure plans, in two passes per site:
// 1. coarse (coarseSteps, milliseconds after the plan): the plan's pieces (towers, keep, gatehouse, every house and
//    barn) and its curtain walls painted into cells, so a castle or village shows its true layout 1-3 km out within
//    a second of its plan; 2. exact (columnsOf, seconds per castle, only for tiles within ~2 km): each site is
// emitted block by block (plan.emit, exactly what chunk generation writes) into a 16x16 column buffer that
// starts filled with the terrain, and every column keeps its top structure block. Columns raised above the
// original ground are the structure (paths and levelled yards stay terrain). The columns are then reduced to
// LOD cells of c blocks (c = 2..16 by the tile's cell size): coverage, a high percentile of the column tops
// (so towers and spires survive), the top block's atlas colour for the top face and the side colour for the
// walls, and adjacent cells of the same height and colours merge into one box. Cached per structure and c.
// A site whose plan cannot be built shows nothing (never a guessed shape).
// Box record (BOX_F floats): cx, cz, hx, hz, y0, y1, wallRGB, topRGB, roofH (0), angle (0), glow (0..1: share of the
// cell's columns holding a light source: torches, lanterns, fires, lit windows), 0
import { isStructgenKind, PLANNERS } from '../structgen/index.js';
import { RUIN_KINDS, fateFor, applyFate } from '../structgen/evil.js';
import { BLOCKS } from '../blocks.js';
import { lightTables } from '../light.js';

export const BOX_F = 12;
const STRUCT_BUDGET = 4000;               // boxes per structure before it steps to coarser cells (castles now carry farms, stables, lanes)
const TERR = 65535;                        // the terrain fill of the column buffer (never a real block id)
let COL = null;                            // block colours (blockcolors.js), set by the worker's init
export function setBlockColours(c) { COL = c; }
const pack = (r, g, b) => Math.round(Math.min(1, r) * 255) * 65536 + Math.round(Math.min(1, g) * 255) * 256 + Math.round(Math.min(1, b) * 255);
const skip = new Map();                    // block id -> true for plants / cross shapes / air-like (not a surface)
const emits = new Map();                   // block id -> its light level (torches, lamps, fires)
const lightOf = (b) => { let v = emits.get(b); if (v === undefined) { v = BLOCKS[b]?.light || 0; emits.set(b, v); } return v; };
const isSurface = (b) => { let v = skip.get(b); if (v === undefined) { const d = BLOCKS[b]; v = !!d && d.shape !== 'cross' && !d.liquid && d.name !== 'air'; skip.set(b, v); } return v; };

// ---- plans: the planner itself, not gen.st.planOf (the shared plan cache would keep ~190 full plans alive in each
// LOD worker, 1+ GB). A few plans stay in a small LRU so the coarse pass and the exact pass of one site share the
// ~0.3-1.5 s of planning (same planner and fate as planFor).
const plans = new Map(), PLAN_KEEP = 6;
const siteKey = (site) => (site.kind || site.type) + ':' + site.id + ':' + site.x + ':' + site.z;
function planOf(gen, site) {
  const key = siteKey(site);
  if (plans.has(key)) { const v = plans.get(key); plans.delete(key); plans.set(key, v); return v; }
  let plan = null;
  try {
    const kind = site.kind || site.type;
    plan = PLANNERS[kind](Object.assign({}, site, { plan: undefined }), gen.st.T, gen.st.seed);
    if (RUIN_KINDS.has(kind) && !plan.story?.ruin) applyFate(plan, site, fateFor(site, plan.story));
    if (!(plan.bb.x1 >= plan.bb.x0 && plan.bb.x1 - plan.bb.x0 < 1200 && plan.bb.z1 - plan.bb.z0 < 1200)) plan = null;
  } catch { plan = null; }
  plans.set(key, plan);
  if (plans.size > PLAN_KEEP) plans.delete(plans.keys().next().value);
  return plan;
}

// ---- coarse pass (milliseconds after the plan): the silhouette straight from the plan, no block emission ----
// The plan's pieces (every tower, keep, gatehouse, house, barn, inn: footprint + height) and its curtain walls (the
// thin, long, tall layer-1 ops) painted into cells of c blocks; a piece's top is its highest contained op (the
// roof), walls their op top. Colours from the plan's palette (stone for walls and towers, the roof block on
// buildings). This is what a castle 1-3 km out shows within a second of its plan; the exact pass (columnsOf) swaps
// in later where the tile is near enough to read the difference. Cached per site and c.
const coarse = new Map(), COARSE_KEEP = 400;
const hasCoarse = (site, c) => coarse.has(siteKey(site) + '|' + c);
const TOWERISH = new Set(['tower', 'keep', 'gatehouse', 'cells', 'citadel', 'lighthouse', 'watchtower']);
const colOf = (id, side) => COL && id != null && COL[id * 6] !== undefined ? pack(COL[id * 6 + (side ? 3 : 0)], COL[id * 6 + (side ? 4 : 1)], COL[id * 6 + (side ? 5 : 2)]) : pack(0.55, 0.53, 0.5);
export function* coarseSteps(gen, site, c) {
  const key = siteKey(site) + '|' + c;
  if (coarse.has(key)) { const v = coarse.get(key); coarse.delete(key); coarse.set(key, v); return v; }
  let res = null;
  try {
    const plan = planOf(gen, site);
    yield;
    if (plan) {
      const bb = plan.bb, T = plan.T, g0x = Math.floor(bb.x0 / c) * c, g0z = Math.floor(bb.z0 / c) * c;
      const nx = Math.ceil((bb.x1 + 1 - g0x) / c), nz = Math.ceil((bb.z1 + 1 - g0z) / c);
      if (nx * nz <= 90000) {
        const top = new Float32Array(nx * nz).fill(-1e9), cov = new Float32Array(nx * nz), kc = new Uint8Array(nx * nz), gr = new Float32Array(nx * nz);
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) gr[j * nx + i] = T.ground(g0x + i * c + c / 2, g0z + j * c + c / 2);
        yield;
        const paint = (b, y1, k) => {
          for (let j = Math.max(0, Math.floor((b.z0 - g0z) / c)); j <= Math.min(nz - 1, Math.floor((b.z1 - g0z) / c)); j++) for (let i = Math.max(0, Math.floor((b.x0 - g0x) / c)); i <= Math.min(nx - 1, Math.floor((b.x1 - g0x) / c)); i++) {
            const cx0 = g0x + i * c, cz0 = g0z + j * c, ox = Math.min(b.x1 + 1, cx0 + c) - Math.max(b.x0, cx0), oz = Math.min(b.z1 + 1, cz0 + c) - Math.max(b.z0, cz0);
            const f = ox * oz / (c * c); if (f < 0.15) continue;
            const q = j * nx + i; if (y1 < gr[q] + 3) continue;
            if (y1 > top[q]) { top[q] = y1; kc[q] = k; } cov[q] += f;
          }
        };
        const ops = plan.ops, L1 = ops.filter(o => Math.floor(o.k / 1e7) === 1);
        for (const o of L1) { const w = o.x1 - o.x0 + 1, d = o.z1 - o.z0 + 1, h = o.y1 - o.y0; if (Math.min(w, d) <= 9 && Math.max(w, d) >= 12 && h >= 8 && h <= 150) paint(o, o.y1 - 3, 1); }   // curtain walls
        const lights = [];
        for (const p of plan.pieces) {
          let y1 = -1e9;
          for (const o of L1) if (o.y1 - o.y0 <= 60 && o.x0 >= p.x0 - 2 && o.x1 <= p.x1 + 2 && o.z0 >= p.z0 - 2 && o.z1 <= p.z1 + 2 && o.y1 <= p.y1 && o.y1 > y1) y1 = o.y1;
          if (y1 < -1e8) y1 = p.y1 - 6;
          const tw = TOWERISH.has(String(p.tag).split(':')[0]);
          paint(p, y1, tw ? 2 : 3);
          // a window light or two per building (the exact pass brings every real one), a brazier atop a tower
          const mx = (p.x0 + p.x1) / 2, mz = (p.z0 + p.z1) / 2, gy = T.ground(Math.round(mx), Math.round(mz));
          if (tw) lights.push(mx, y1 + 1, mz, 10);
          else { const w = p.x1 - p.x0 + 1, d = p.z1 - p.z0 + 1, side = w >= d; lights.push(side ? mx : p.x0 - 0.5, gy + 3, side ? p.z1 + 1.5 : mz, 12); if (w + d > 14) lights.push(side ? mx : p.x1 + 1.5, gy + 3, side ? p.z0 - 0.5 : mz, 12); }
        }
        yield;
        const pal = plan.palette, stone = pal?.S?.main?.[0] ?? 4, roofB = pal?.R?.full ?? 5, wood = pal?.W?.planks ?? 5;
        const stoneC = colOf(stone, true), stoneT = colOf(stone, false), roofC = colOf(roofB, false), woodC = colOf(wood, true);
        const out = [];
        for (let j = 0; j < nz; j++) {
          let run = null;
          const flush = () => { if (run) out.push(run.x0 + run.n * c / 2, g0z + j * c + c / 2, run.n * c / 2, c / 2, run.y0, run.y1, run.wall, run.top, 0, 0, run.glow, 0); run = null; };
          for (let i = 0; i < nx; i++) {
            const q = j * nx + i;
            if (top[q] < -1e8 || cov[q] < 0.25) { flush(); continue; }
            const k = kc[q], y1 = Math.round(top[q]) + 1, y0 = gr[q] - 2, wall = k === 3 ? woodC : stoneC, tc = k === 3 ? roofC : stoneT, glow = k === 3 ? 0.5 : k === 2 ? 0.2 : 0;
            if (run && run.y1 === y1 && run.top === tc && run.wall === wall && run.n < 16) { run.n++; run.y0 = Math.min(run.y0, y0); continue; }
            flush();
            run = { x0: g0x + i * c, n: 1, y0, y1, wall, top: tc, glow };
          }
          flush();
        }
        if (out.length) res = { boxes: new Float32Array(out), lights: lights.length ? new Float32Array(lights.slice(0, 1600)) : null };
      }
    }
  } catch { res = null; }
  coarse.set(key, res);
  if (coarse.size > COARSE_KEEP) coarse.delete(coarse.keys().next().value);
  return res;
}

// ---- per structure: the real top surface, 1 block resolution (cached) ----
const columns = new Map();
const hasColumns = (site) => columns.has(siteKey(site));
// a generator (yields after every 16x16 column chunk, so the worker can slice the work); returns the columns
function* columnsOf(gen, site) {
  const key = siteKey(site);
  if (columns.has(key)) { const v = columns.get(key); columns.delete(key); columns.set(key, v); return v; }
  let res = null;
  try {
    const plan = planOf(gen, site);
    if (!plan) throw new Error('no plan');
    const bb = plan.bb, T = plan.T;
    if (bb.x1 >= bb.x0 && bb.x1 - bb.x0 < 1200 && bb.z1 - bb.z0 < 1200) {
      const X0 = bb.x0, Z0 = bb.z0, W = bb.x1 - bb.x0 + 1, D = bb.z1 - bb.z0 + 1, Y0 = Math.max(0, bb.y0 - 1), Y1 = bb.y1, HH = Y1 - Y0 + 1;
      const lights = [], top = new Int16Array(W * D).fill(-1), blk = new Uint16Array(W * D), side = new Uint16Array(W * D), gr = new Int16Array(W * D), lit = new Uint8Array(W * D), street = new Uint16Array(W * D);
      const buf = new Uint16Array(16 * 16 * HH);
      for (let cz = Math.floor(Z0 / 16) * 16; cz <= bb.z1; cz += 16) for (let cx = Math.floor(X0 / 16) * 16; cx <= bb.x1; cx += 16) {
        buf.fill(0);
        for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
          const g = Math.min(Y1, T.ground(cx + x, cz + z));
          for (let y = Y0; y <= g; y++) buf[((y - Y0) * 16 + z) * 16 + x] = TERR;
        }
        const sink = {
          set(x, y, z, b) { if (y >= Y0 && y <= Y1) buf[((y - Y0) * 16 + (z - cz)) * 16 + (x - cx)] = b; },
          get(x, y, z) { if (y < Y0 || y > Y1) return y < Y0 ? TERR : 0; const v = buf[((y - Y0) * 16 + (z - cz)) * 16 + (x - cx)]; return v === TERR ? 1 : v; },
        };
        plan.emit(sink, cx, Y0, cz, cx + 15, Y1, cz + 15);
        for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
          const wx = cx + x, wz = cz + z;
          if (wx < X0 || wx > bb.x1 || wz < Z0 || wz > bb.z1) continue;
          const g = T.ground(wx, wz), k = (wz - Z0) * W + (wx - X0);
          gr[k] = g;
          for (let y = Y1; y >= Math.max(Y0, g - 2); y--) { const b = buf[((y - Y0) * 16 + z) * 16 + x]; if (b && b !== TERR && lightOf(b) >= 10) { lit[k] = 1; lights.push(wx + 0.5, y + 0.5, wz + 0.5, lightOf(b)); break; } }
          for (let y = Y1; y > Math.max(Y0, g + 1); y--) {      // raised above the original ground: the structure
            const b = buf[((y - Y0) * 16 + z) * 16 + x];
            if (!b || b === TERR || !isSurface(b)) continue;
            top[k] = y; blk[k] = b;
            // the wall colour: the block at 40% of the way up from the ground (a tower's stone, not its roof cap)
            let sb = b;
            for (let yy = Math.min(y, Math.round(g + 1 + (y - g - 1) * 0.4)); yy > Math.max(Y0, g); yy--) { const v = buf[((yy - Y0) * 16 + z) * 16 + x]; if (v && v !== TERR && isSurface(v)) { sb = v; break; } }
            side[k] = sb;
            break;
          }
          if (top[k] < 0) for (let y = Math.min(Y1, g + 1); y >= Math.max(Y0, g - 1); y--) {   // ground cover the plan laid: streets, squares, paths
            const b = buf[((y - Y0) * 16 + z) * 16 + x];
            if (b === TERR) break;
            if (b && isSurface(b)) { street[k] = b; break; }
          }
        }
        yield;
      }
      // the light sources (windows, torches, lanterns, hearths, forges, beacons): at most 600 per structure
      let L = lights;
      if (L.length > 2400) { const step = L.length / 2400, o = []; for (let i = 0; i < 600; i++) { const q = Math.floor(i * step / 4) * 4; o.push(L[q], L[q + 1], L[q + 2], L[q + 3]); } L = o; }
      res = { X0, Z0, W, D, top, blk, side, gr, lit, street, lights: new Float32Array(L), cells: new Map() };
    }
  } catch { res = null; }
  columns.set(key, res);
  if (columns.size > 64) columns.delete(columns.keys().next().value);   // one summary per site, shared by every tile and level
  return res;
}

// ---- the columns reduced to boxes of c x c blocks (world-aligned), merged along x ----
function cellsOf(S, c) {
  if (S.cells.has(c)) return S.cells.get(c);
  const out = [], { X0, Z0, W, D, top, blk, side, gr, lit } = S;
  const gx0 = Math.floor(X0 / c) * c, gz0 = Math.floor(Z0 / c) * c, nx = Math.ceil((X0 + W - gx0) / c), nz = Math.ceil((Z0 + D - gz0) / c);
  const hs = [];
  for (let j = 0; j < nz; j++) {
    let run = null;
    const flush = () => { if (run) out.push(run.x0 + run.n * c / 2, gz0 + j * c + c / 2, run.n * c / 2, c / 2, run.y0, run.y1, run.wall, run.top, 0, 0, run.glow, 0); run = null; };
    for (let i = 0; i < nx; i++) {
      hs.length = 0;
      let gmin = 1e9, tb = 0, nl = 0;
      for (let z = gz0 + j * c; z < gz0 + (j + 1) * c; z++) for (let x = gx0 + i * c; x < gx0 + (i + 1) * c; x++) {
        if (x < X0 || z < Z0 || x >= X0 + W || z >= Z0 + D) continue;
        const k = (z - Z0) * W + (x - X0);
        if (top[k] >= 0) hs.push(k);
        if (gr[k] < gmin) gmin = gr[k];
        nl += lit[k];
      }
      if (hs.length < Math.max(1, c * c * 0.2)) { flush(); continue; }
      hs.sort((a, b) => top[a] - top[b]);
      const pick = hs[Math.min(hs.length - 1, Math.floor(hs.length * 0.75))], y1 = top[pick] + 1;
      // top face: the commonest top block among the higher half; walls: average side colour
      tb = blk[pick];
      let r = 0, g = 0, b = 0;
      for (const k of hs) { const o = side[k] * 6 + 3; r += COL ? COL[o] : 0.6; g += COL ? COL[o + 1] : 0.6; b += COL ? COL[o + 2] : 0.6; }
      const wall = pack(r / hs.length, g / hs.length, b / hs.length), tc = COL ? pack(COL[tb * 6], COL[tb * 6 + 1], COL[tb * 6 + 2]) : wall;
      const y0 = Math.min(gmin, y1 - 1) - 2;
      const glow = Math.min(1, nl / Math.max(1, hs.length) * 4);   // lit share of the built columns
      if (run && run.y1 === y1 && run.top === tc && Math.abs(run.wall - wall) < 1 && Math.abs(run.glow - glow) < 0.1 && run.n < 16) { run.n++; run.y0 = Math.min(run.y0, y0); continue; }
      flush();
      run = { x0: gx0 + i * c, n: 1, y0, y1, wall, top: tc, glow };
    }
    flush();
  }
  const f = out.length ? new Float32Array(out) : null;
  S.cells.set(c, f);
  return f;
}

// underground kinds never show from above (their emission would only cost time)
const UNDER = new Set(['dungeon_room', 'dungeon', 'mine', 'buried_treasure', 'fossil', 'deep_city', 'vault', 'sanctum']);
// the structgen sites whose centre lies in the tile. Near tiles (cells <= 8): every site (structures.js near);
// far tiles: the plan's burgs (castles, manors, settlements) resolved to their sites (cheap point lookups)
function sitesOf(gen, x0, z0, size, s) {
  const inTile = st => st && st.x >= x0 && st.z >= z0 && st.x < x0 + size && st.z < z0 + size && isStructgenKind(st.kind || st.type) && !UNDER.has(st.kind || st.type);
  if (s <= 8) return gen.st.near(0, x0, z0, x0 + size - 1, z0 + size - 1).filter(inTile);
  const out = [], seen = new Set();
  for (const b of gen.plan.query('burgs', x0, z0, x0 + size - 1, z0 + size - 1)) {
    if (b.geom.x < x0 || b.geom.z < z0 || b.geom.x >= x0 + size || b.geom.z >= z0 + size) continue;
    const st = gen.st.find(0, b.geom.x, b.geom.z);
    if (inTile(st) && !seen.has(st.id)) { seen.add(st.id); out.push(st); }
  }
  return out;
}

// boxes for one tile: its structures at c = clamp(s, 2, 16) blocks per cell (low-res far, 2-4 near).
// structureSteps yields often (the LOD worker runs it in slices between terrain jobs); structureBoxes runs it through
export function structureBoxes(gen, x0, z0, size, s) {   // -> boxes (Float32Array or null); structureSteps also gives lights
  const it = structureSteps(gen, x0, z0, size, s);
  let r; while (!(r = it.next()).done);
  return r.value?.boxes || null;
}
// Two passes per site. First the coarse pass (plan + milliseconds): every tower, wall and roof as cells from the
// plan itself, so a castle or village shows its real layout within a second of its plan, 1-3 km out. Then, for
// tiles near enough to read the difference (cells <= 32 blocks: structures at 2-8 block cells), the exact pass
// (block emission, seconds per castle) replaces it; farther out the coarse silhouette is the final one.
// maxNew: at most this many new plans per call, and one exact emission; more = true when work remains for this
// tile (lod.js queues it again). A site whose plan cannot be built shows nothing (never a guessed shape).
// exactOK(): false while chunk streaming is busy (the worker's pause.struct): the cheap coarse pass still runs, the
// block emission waits, so castles show up while flying and the chunk workers keep their cores
export function* structureSteps(gen, x0, z0, size, s, maxNew = Infinity, exactOK = () => true) {   // -> { boxes, lights: (x, y, z, level) x n, more } or null
  if (!gen.st?.near || !gen.plan || !COL) return null;
  let sites;
  try { sites = sitesOf(gen, x0, z0, size, s); } catch { return null; }
  // structures render two levels finer than their ring (a town 1 km out at 2-block cells, not 8), capped per
  // structure: a structure over budget steps back up a level
  const parts = [], lights = [];
  let n = 0, fresh = 0, exact = 0, more = false;
  const take = (b, l) => { if (b) { parts.push(b); n += b.length; } if (l && l.length) lights.push(l); };
  for (const site of sites) {
    const foot = site.foot || site.r || 16, c0 = Math.max(2, Math.min(16, s / 4));
    if (foot * 2 < c0 * 3 || (s >= 64 && foot < 40)) continue;              // too small to read at this distance
    const wantExact = c0 <= 8, cc = Math.max(4, c0);
    if (!hasColumns(site)) {
      if (!hasCoarse(site, cc)) {
        if (fresh >= maxNew) { more = true; continue; }                     // plan budget for this call: the rest next time
        fresh++;
        yield;
        const C = yield* coarseSteps(gen, site, cc);
        take(C?.boxes, C?.lights);
        if (wantExact && C) more = true;                                    // the exact pass follows in a later call
        continue;
      }
      const C = coarse.get(siteKey(site) + '|' + cc);
      if (!wantExact || !C || exact >= 1 || !exactOK()) { take(C?.boxes, C?.lights); if (wantExact && C) more = true; continue; }
      exact++;                                                              // one block emission per call (seconds for a castle)
    }
    yield;
    const S = yield* columnsOf(gen, site);
    if (!S) { const C = coarse.get(siteKey(site) + '|' + cc); take(C?.boxes, C?.lights); continue; }   // emission failed: the coarse silhouette stays
    let c = c0, b = cellsOf(S, c);
    while (b && b.length / BOX_F > STRUCT_BUDGET && c < 16) { c *= 2; b = cellsOf(S, c); }
    take(b, S.lights);
  }
  const cat = (list) => { const len = list.reduce((a, b) => a + b.length, 0); if (!len) return null; const o = new Float32Array(len); let i = 0; for (const b of list) { o.set(b, i); i += b.length; } return o; };
  return { boxes: cat(parts), lights: cat(lights), more };
}

// trees for the near rings beyond the real-block surface ring (cells of 2..4 blocks, ~480-768 blocks out): every tree
// at its exact place (flora.treesIn, the placement chunk generation uses) in its leaf and log colours, built as the
// tree's real shape at a few blocks' resolution, never a blob or a column (Leif 2026-11-29: "the LOD trees look
// horrible still"): a trunk; a broadleaf crown as a wide lower mass with a narrower rounded top turned 45 degrees
// (an octagonal, domed outline); a conifer as three tiers narrowing upward to a point
export function treeBoxes(gen, x0, z0, size) {
  if (typeof gen.flora?.treesIn !== 'function' || !COL) return null;
  let trees;
  try { trees = gen.flora.treesIn(gen, x0, z0, x0 + size, z0 + size); } catch { return null; }
  if (!trees.length) return null;
  const out = new Float32Array(trees.length * 4 * BOX_F), col = (id, side) => COL ? pack(COL[id * 6 + (side ? 3 : 0)], COL[id * 6 + (side ? 4 : 1)], COL[id * 6 + (side ? 5 : 2)]) : pack(0.3, 0.5, 0.2);
  let o = 0;
  const put = (a) => { out.set(a, o); o += BOX_F; };
  for (const t of trees) {
    const h = t.top - t.y, r = Math.max(1, t.r * (t.conifer ? 0.62 : 0.78)), tw = t.giant ? 1.2 : 0.5;
    const leaf = col(t.leaves, false), leafS = col(t.leaves, true), logC = t.log ? col(t.log, true) : pack(0.4, 0.3, 0.2);
    // per tree: a turn and a little shade so a wood never reads as a grid of equal shapes
    const turn = ((t.x * 73.13 + t.z * 41.7) % 1.57 + 1.57) % 1.57;
    if (t.conifer) {
      const cb = t.y + h * 0.22, ch = t.top - cb;
      put([t.x, t.z, tw, tw, t.y - 1, cb + ch * 0.2, logC, logC, 0, 0, 0, 0]);
      put([t.x, t.z, r, r, cb, cb + ch * 0.42, leafS, leaf, 0, turn, 0, 0]);
      put([t.x, t.z, r * 0.68, r * 0.68, cb + ch * 0.36, cb + ch * 0.7, leafS, leaf, 0, turn + 0.785, 0, 0]);
      put([t.x, t.z, r * 0.4, r * 0.4, cb + ch * 0.64, t.top - r * 0.5, leafS, leaf, r * 0.9, turn, 0, 0]);   // the point
    } else {
      const cb = t.y + h * 0.38, ch = t.top - cb;
      put([t.x, t.z, tw, tw, t.y - 1, cb + ch * 0.3, logC, logC, 0, 0, 0, 0]);
      put([t.x, t.z, r, r * 0.92, cb, cb + ch * 0.62, leafS, leaf, 0, turn, 0, 0]);
      put([t.x, t.z, r * 0.7, r * 0.7, cb + ch * 0.45, t.top, leafS, leaf, 0, turn + 0.785, 0, 0]);   // the dome, turned: an octagonal outline
      put([t.x, t.z, r * 0.82, r * 0.82, cb + ch * 0.18, cb + ch * 0.5, leafS, leaf, 0, turn + 0.785, 0, 0]);   // fills the lower corners round
    }
  }
  return out.subarray(0, o);
}

// town streets, squares and paths of every summarised structure touching the tile, as (texel, strength, colour)
// triples for the tile's terrain colour (lod.js applyRoads); texel layout as roadMask (cell centres: off 0.5)
export function streetTexels(x0, z0, size, s, G, off) {
  const acc = new Map();
  for (const S of columns.values()) {
    if (!S || !S.street || S.X0 > x0 + size || S.X0 + S.W < x0 || S.Z0 > z0 + size || S.Z0 + S.D < z0) continue;
    for (let j = 0; j < S.D; j++) for (let i = 0; i < S.W; i++) {
      const b = S.street[j * S.W + i]; if (!b) continue;
      const wx = S.X0 + i, wz = S.Z0 + j;
      const ti = Math.round((wx - x0) / s - off) + 1, tj = Math.round((wz - z0) / s - off) + 1;
      if (ti < 0 || tj < 0 || ti >= G || tj >= G) continue;
      const k = tj * G + ti; let a = acc.get(k); if (!a) acc.set(k, a = [0, 0, 0, 0]);
      a[0]++; if (COL) { a[1] += COL[b * 6]; a[2] += COL[b * 6 + 1]; a[3] += COL[b * 6 + 2]; }
    }
  }
  const out = [];
  for (const [k, a] of acc) { const m = Math.min(1, a[0] / (s * s)); if (m >= 0.15) out.push(k, m, COL ? pack(a[1] / a[0], a[2] / a[0], a[3] / a[0]) : -1); }
  return out;
}

// road lines for near tiles: rasterise the plan's routes into a per-texel strength (0..1)
export function roadMask(gen, x0, z0, size, s, G, off) {
  if (!gen.plan || s > 16) return null;
  let routes;
  try { routes = gen.plan.query('routes', x0 - s, z0 - s, x0 + size + 2 * s, z0 + size + 2 * s); } catch { return null; }
  if (!routes.length) return null;
  const m = new Float32Array(G * G);
  for (const r of routes) {
    if (r.type === 'junction' || r.geom.kind !== 'polyline') continue;
    const w = r.geom.w || 2, st = Math.min(1, (w * 1.6) / s);
    for (const [x, z] of r.geom.pts) {
      const i = Math.round((x - x0) / s - off) + 1, j = Math.round((z - z0) / s - off) + 1;
      if (i < 0 || j < 0 || i >= G || j >= G) continue;
      const k = j * G + i; if (m[k] < st) m[k] = st;
    }
  }
  return m;
}

// ---- 1:1 far structures (Leif 2026-11-29: "real 1:1 castles in the distance, not these ugly LOD castles which are
// blocky"): a site's real blocks, emitted exactly as chunk generation writes them (plan.emit), as sparse 16^3
// sections for the main thread to mesh with the chunk mesher and atlas (src/lod/farstruct.js). Terrain is left out
// (air: the LOD terrain is the ground), and so is anything more than 2 blocks under the original ground (cellars,
// foundations: never seen from afar). -> { x0, z0, x1, z1, secs: Int32Array (sx, sy, sz) x n, ids: Uint16Array n x 4096 } or null
export function siteList(gen, x0, z0, x1, z1) {
  if (!gen.st?.near) return [];
  return gen.st.near(0, x0, z0, x1, z1).filter(st => st && isStructgenKind(st.kind || st.type) && !UNDER.has(st.kind || st.type));
}
export { siteKey };
export function* siteSections(gen, site) {
  const plan = planOf(gen, site);
  if (!plan) return null;
  const bb = plan.bb, T = plan.T;
  const Y0 = Math.max(0, bb.y0 - 1), Y1 = bb.y1, HH = Y1 - Y0 + 1;
  const buf = new Uint16Array(16 * 16 * HH), ground = new Int16Array(256);
  const secs = [], parts = [];
  for (let cz = Math.floor(bb.z0 / 16) * 16; cz <= bb.z1; cz += 16) for (let cx = Math.floor(bb.x0 / 16) * 16; cx <= bb.x1; cx += 16) {
    buf.fill(0);
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const g = Math.min(Y1, T.ground(cx + x, cz + z)); ground[z * 16 + x] = g;
      for (let y = Y0; y <= g; y++) buf[((y - Y0) * 16 + z) * 16 + x] = TERR;
    }
    const sink = {
      set(x, y, z, b) { if (y >= Y0 && y <= Y1) buf[((y - Y0) * 16 + (z - cz)) * 16 + (x - cx)] = b; },
      get(x, y, z) { if (y < Y0 || y > Y1) return y < Y0 ? TERR : 0; const v = buf[((y - Y0) * 16 + (z - cz)) * 16 + (x - cx)]; return v === TERR ? 1 : v; },
    };
    plan.emit(sink, cx, Y0, cz, cx + 15, Y1, cz + 15);
    const sy0 = Math.floor(Y0 / 16), sy1 = Math.floor(Y1 / 16);
    for (let sy = sy0; sy <= sy1; sy++) {
      let ids = null;
      for (let ly = 0; ly < 16; ly++) {
        const y = sy * 16 + ly; if (y < Y0 || y > Y1) continue;
        for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
          const b = buf[((y - Y0) * 16 + z) * 16 + x];
          if (!b || b === TERR || y < ground[z * 16 + x] - 2) continue;
          (ids ||= new Uint16Array(4096))[(ly * 16 + z) * 16 + x] = b;   // section layout: x + z*16 + y*256
        }
      }
      if (ids) { secs.push(cx >> 4, sy, cz >> 4); parts.push(ids); }
    }
    yield;
  }
  if (!parts.length) return null;
  const ids = new Uint16Array(parts.length * 4096); parts.forEach((p, i) => ids.set(p, i * 4096));
  yield;
  hideInteriors(secs, ids);
  yield;
  const { lit, lights } = siteLight(secs, ids);
  return { x0: bb.x0, z0: bb.z0, x1: bb.x1, z1: bb.z1, y0: Y0, y1: Y1, secs: new Int32Array(secs), ids, lit, lights };
}
// The site's own lights (Leif 2026-11-29: "lights in the distance have to be the actual settlement lights"): every
// light-emitting block (torches, lanterns, braziers, lit windows, forges) floods its block light through the open
// cells of the site as the chunk lighting does (light.js: per RGB channel from the emitter's colour, level - 1 - the
// block's filter per step, stopped by full cubes), so the far mesh is lit by its own lamps exactly where and in the
// colour the chunk will be; the brighter ones (level >= 8) also go out as the night light points.
// -> lit: Uint16Array n x 4096 (packed r << 8 | g << 4 | b per cell, section layout), lights: Float32Array (x, y, z, level) x m
let LTB = null, LTBn = 0;
function siteLight(secs, ids) {
  if (!LTB || LTBn !== BLOCKS.length) { LTB = lightTables(BLOCKS, Math.max(1024, BLOCKS.length)); LTBn = BLOCKS.length; }
  const n = secs.length / 3, lit = new Uint16Array(n * 4096), at = new Map(), out = [];
  for (let i = 0; i < n; i++) at.set((secs[i * 3] * 4096 + secs[i * 3 + 2]) * 64 + secs[i * 3 + 1], i * 4096);
  const off = (x, y, z) => { const o = at.get(((x >> 4) * 4096 + (z >> 4)) * 64 + (y >> 4)); return o === undefined ? -1 : o + (x & 15) + ((z & 15) << 4) + ((y & 15) << 8); };
  const seeds = [];
  for (let i = 0; i < n; i++) {
    const bx = secs[i * 3] * 16, by = secs[i * 3 + 1] * 16, bz = secs[i * 3 + 2] * 16, o = i * 4096;
    for (let k = 0; k < 4096; k++) {
      const b = ids[o + k]; if (!b || !LTB.EMIT[b]) continue;
      const x = bx + (k & 15), z = bz + ((k >> 4) & 15), y = by + (k >> 8);
      seeds.push(x, y, z, b);
      if (LTB.EMIT[b] >= 8) out.push(x + 0.5, y + 0.5, z + 0.5, LTB.EMIT[b]);
    }
  }
  if (!seeds.length) return { lit: null, lights: null };
  const L = new Uint8Array(n * 4096), D = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];
  let q = new Int32Array(4096 * 4);
  for (let ch = 0; ch < 3; ch++) {
    const E = ch === 0 ? LTB.ER : ch === 1 ? LTB.EG : LTB.EB, F = ch === 0 ? LTB.FR : ch === 1 ? LTB.FG : LTB.FB, sh = 8 - ch * 4;
    L.fill(0);
    let qn = 0;
    const push = (x, y, z) => { if (qn + 3 > q.length) { const g = new Int32Array(q.length * 2); g.set(q); q = g; } q[qn++] = x; q[qn++] = y; q[qn++] = z; };
    for (let s = 0; s < seeds.length; s += 4) { const e = E[seeds[s + 3]], k = off(seeds[s], seeds[s + 1], seeds[s + 2]); if (e > L[k]) { L[k] = e; push(seeds[s], seeds[s + 1], seeds[s + 2]); } }
    for (let h = 0; h < qn; h += 3) {
      const x = q[h], y = q[h + 1], z = q[h + 2], l = L[off(x, y, z)];
      if (l <= 1) continue;
      for (let d = 0; d < 18; d += 3) {
        const nx = x + D[d], ny = y + D[d + 1], nz = z + D[d + 2], k = off(nx, ny, nz);
        if (k < 0) continue;
        const f = F[ids[k]]; if (f >= 15) continue;
        const nl = l - 1 - f;
        if (nl > L[k]) { L[k] = nl; push(nx, ny, nz); }
      }
    }
    for (let i = 0; i < L.length; i++) if (L[i]) lit[i] |= L[i] << sh;
  }
  return { lit, lights: new Float32Array(out) };
}
// Interiors are never seen from kilometres away, and they are half a castle's faces (rooms, floors, furniture): every
// cell that no axis ray from outside reaches (down from the sky, and in from the four sides) is filled with a dark
// opaque block, so the mesher drops the faces inside and a window or doorway reads as a dark opening
let FILL = -1, OPQ = null;
function hideInteriors(secs, ids) {
  if (FILL < 0) {
    OPQ = new Uint8Array(Math.max(1024, BLOCKS.length));
    for (const d of BLOCKS) if (d) OPQ[d.id] = d.opaque && d.shape === 'cube' ? 1 : 0;
    const by = (n) => BLOCKS.find(d => d && d.name === n && d.opaque && d.shape === 'cube');
    FILL = (by('black_concrete') || by('black_wool') || by('obsidian') || by('coal_block') || by('stone'))?.id ?? 0;
  }
  if (!FILL) return;
  const n = secs.length / 3;
  let sx0 = 1e9, sz0 = 1e9, sy0 = 1e9, sx1 = -1e9, sz1 = -1e9, sy1 = -1e9;
  for (let i = 0; i < n; i++) { sx0 = Math.min(sx0, secs[i * 3]); sx1 = Math.max(sx1, secs[i * 3]); sy0 = Math.min(sy0, secs[i * 3 + 1]); sy1 = Math.max(sy1, secs[i * 3 + 1]); sz0 = Math.min(sz0, secs[i * 3 + 2]); sz1 = Math.max(sz1, secs[i * 3 + 2]); }
  const W = (sx1 - sx0 + 1) * 16, D = (sz1 - sz0 + 1) * 16, H = (sy1 - sy0 + 1) * 16;
  if (W * D * H > 64e6) return;                              // a huge site: leave it as it is
  const at = new Int32Array((sx1 - sx0 + 1) * (sz1 - sz0 + 1) * (sy1 - sy0 + 1)).fill(-1);   // section grid -> offset in ids
  const SI = (sx, sy, sz) => ((sy - sy0) * (sz1 - sz0 + 1) + (sz - sz0)) * (sx1 - sx0 + 1) + (sx - sx0);
  for (let i = 0; i < n; i++) at[SI(secs[i * 3], secs[i * 3 + 1], secs[i * 3 + 2])] = i * 4096;
  const vis = new Uint8Array(W * D * H), V = (x, y, z) => (y * D + z) * W + x;
  const opq = (x, y, z) => { const o = at[SI(sx0 + (x >> 4), sy0 + (y >> 4), sz0 + (z >> 4))]; return o >= 0 && OPQ[ids[o + (x & 15) + ((z & 15) << 4) + ((y & 15) << 8)]] === 1; };
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) for (let y = H - 1; y >= 0; y--) { vis[V(x, y, z)] = 1; if (opq(x, y, z)) break; }   // from the sky
  for (let y = 0; y < H; y++) for (let z = 0; z < D; z++) {
    for (let x = 0; x < W; x++) { vis[V(x, y, z)] = 1; if (opq(x, y, z)) break; }
    for (let x = W - 1; x >= 0; x--) { vis[V(x, y, z)] = 1; if (opq(x, y, z)) break; }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    for (let z = 0; z < D; z++) { vis[V(x, y, z)] = 1; if (opq(x, y, z)) break; }
    for (let z = D - 1; z >= 0; z--) { vis[V(x, y, z)] = 1; if (opq(x, y, z)) break; }
  }
  // fill the unreached cells of the existing sections (an empty section stays empty: nothing to hide there)
  for (let i = 0; i < n; i++) {
    const bx = (secs[i * 3] - sx0) * 16, by = (secs[i * 3 + 1] - sy0) * 16, bz = (secs[i * 3 + 2] - sz0) * 16, o = i * 4096;
    for (let k = 0; k < 4096; k++) {
      const x = k & 15, z = (k >> 4) & 15, y = k >> 8;
      if (vis[V(bx + x, by + y, bz + z)]) continue;
      if (!OPQ[ids[o + k]]) ids[o + k] = FILL;
    }
  }
}
