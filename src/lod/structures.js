// LOD structures (runs in the LOD worker), taken from the real structure plans: each structgen site is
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

// ---- per structure: the real top surface, 1 block resolution (cached) ----
const columns = new Map();
const siteKey = (site) => (site.kind || site.type) + ':' + site.id + ':' + site.x + ':' + site.z;
const hasColumns = (site) => columns.has(siteKey(site));
// a generator (yields after every 16x16 column chunk, so the worker can slice the work); returns the columns
function* columnsOf(gen, site) {
  const key = siteKey(site);
  if (columns.has(key)) { const v = columns.get(key); columns.delete(key); columns.set(key, v); return v; }
  let res = null;
  try {
    // the planner itself, not gen.st.planOf: the shared plan cache would keep ~190 full plans alive in each LOD
    // worker (1+ GB); here a plan is garbage once its columns are taken (same planner and fate as planFor)
    const kind = site.kind || site.type, plan = PLANNERS[kind](Object.assign({}, site, { plan: undefined }), gen.st.T, gen.st.seed);
    if (RUIN_KINDS.has(kind) && !plan.story?.ruin) applyFate(plan, site, fateFor(site, plan.story));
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
// maxNew: at most this many sites not yet summarised per call (each costs a plan + emission); more = true if some wait
export function* structureSteps(gen, x0, z0, size, s, maxNew = Infinity) {   // -> { boxes, lights: (x, y, z, level) x n, more } or null
  if (!gen.st?.near || !gen.plan || !COL) return null;
  let sites;
  try { sites = sitesOf(gen, x0, z0, size, s); } catch { return null; }
  // structures render two levels finer than their ring (a town 1 km out at 2-block cells, not 8), capped per
  // structure: a structure over budget steps back up a level
  const parts = [], lights = [];
  let n = 0, fresh = 0, more = false;
  for (const site of sites) {
    const foot = site.foot || site.r || 16, c0 = Math.max(2, Math.min(16, s / 4));
    if (foot * 2 < c0 * 3 || (s >= 64 && foot < 40)) continue;              // too small to read at this distance
    if (!hasColumns(site)) { if (fresh >= maxNew) { more = true; continue; } fresh++; }
    yield;
    const S = yield* columnsOf(gen, site);
    if (!S) continue;                                                       // no plan: nothing, never a guess
    let c = c0, b = cellsOf(S, c);
    while (b && b.length / BOX_F > STRUCT_BUDGET && c < 16) { c *= 2; b = cellsOf(S, c); }
    if (b) { parts.push(b); n += b.length; }
    if (S.lights.length) lights.push(S.lights);
  }
  const cat = (list) => { const len = list.reduce((a, b) => a + b.length, 0); if (!len) return null; const o = new Float32Array(len); let i = 0; for (const b of list) { o.set(b, i); i += b.length; } return o; };
  return { boxes: cat(parts), lights: cat(lights), more };
}

// trees for the near rings (cells of 2..4 blocks): every tree at its exact place (flora.treesIn, the placement chunk
// generation uses) as a trunk box and a crown box in its leaf and log colours, so the voxel tree that later
// replaces it stands in the same spot with the same silhouette
export function treeBoxes(gen, x0, z0, size) {
  if (typeof gen.flora?.treesIn !== 'function' || !COL) return null;
  let trees;
  try { trees = gen.flora.treesIn(gen, x0, z0, x0 + size, z0 + size); } catch { return null; }
  if (!trees.length) return null;
  const out = new Float32Array(trees.length * 2 * BOX_F), col = (id, side) => COL ? pack(COL[id * 6 + (side ? 3 : 0)], COL[id * 6 + (side ? 4 : 1)], COL[id * 6 + (side ? 5 : 2)]) : pack(0.3, 0.5, 0.2);
  let o = 0;
  for (const t of trees) {
    const h = t.top - t.y, cb = t.y + h * (t.conifer ? 0.25 : 0.4), r = Math.max(1, t.r * (t.conifer ? 0.7 : 0.85)), tw = t.giant ? 1.2 : 0.5;
    const leaf = col(t.leaves, false), leafS = col(t.leaves, true), logC = t.log ? col(t.log, true) : pack(0.4, 0.3, 0.2);
    out.set([t.x, t.z, tw, tw, t.y - 1, cb, logC, logC, 0, 0, 0, 0], o); o += BOX_F;
    out.set([t.x, t.z, r, r, cb, t.top, leafS, leaf, t.conifer ? r * 0.8 : 0, 0, 0, 0], o); o += BOX_F;   // conifers get a pointed crown
  }
  return out;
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
