// Emberwild v3 structures: what is left of a story that already happened. Rare and biome-bound, placed on
// jittered sites inside large cells (never a visible grid), built deterministically per world position so a
// structure crossing chunk borders is cut identically in every chunk. The story is in the places; the few
// inscriptions are short, worn and never explain.
import { SITE_RULES } from './siterules.js';
import { hash3, mulberry } from './noise.js';
import { TP } from './terrain/params.js';
import { BY_NAME as B, ITEMS, BED } from './blocks.js';
import './gameplay_blocks.js';
import { RELIC_R, RELIC_KINDS } from './structgen/relics.js';
import { ARCANE_R, ARCANE_KINDS } from './structgen/arcane.js';
import { landmarkSite, waysideSite, realmRoadSite, REALM } from './structgen/land.js';
import { planFor, isStructgenKind, sceneRenderer, placeFromScene, SCENE_KIND } from './structgen/index.js';
import { realmSeatsNear } from './structgen/empire.js';
import { tableFor, rollTable, weather, rngAt, CLASSIC_KINDS } from './structgen/loot.js';
import { composeChest } from './structgen/contents.js';
import { settle, conditionOf, dwellingAt, wealthAt, wealthLevel, purposeRole, freshFood, OLD_T } from './structgen/lootlogic.js';
import { storyFor } from './structgen/story.js';
import { Rand } from './structgen/core.js';
import { biomeGroup, parentBiome } from './structgen/palette.js';
import { STRUCTURES as BIOME_STRUCTURES } from './terrain/biomes.js';
import * as COMPOSE from './terrain/compose/index.js';
import { worldTerrain } from './structgen/terrain.js';
import { registerRenderer } from './terrain/compose/registry.js';
import { buildSanctum } from './structgen/sanctum.js';
import { evilScatter } from './structgen/evil_decor.js';
import './structgen/eye.js';   // thrown void eyes point to the nearest sanctum
import './structgen/written.js';   // letters from chests can be read
import { inscription } from './structgen/story.js';
import { tabletAt as loreRuinTablet, lootAt as loreRuinLoot } from './lore/ruinsite.js';   // dynasty ruins (Rust chronicle)
import { SCENE_LOOT } from './structgen/teach.js';
import { makeEss } from './magic/essence.js';
import { deepLootAt } from './deep/living.js';   // chests below the floor of the world (src/deep)
import { underLootAt, underLoreAt } from './plan3d/living.js';   // chests and tablets of the underworld (plan3d)
import { libraryBooks } from './magic/books.js';
import { familyOf } from './stacking.js';
import { REALM_KINDS, REALM_FOOT } from './structgen/realm_index.js';   // lore & realms: bastions (4 kinds), ember fortress, fossils
import { BASTION_KINDS } from './structgen/realm_bastion.js';
const isRealmPlan = k => REALM_KINDS.has(k) || k === 'realm_seat';   // + the empires' realm seats (structgen/empire.js)

const WORLD_H = 384, SEA = 120;
let ACTIVE = null;
export function setActiveStructures(s) { ACTIVE = s; }
// scene elements placed by the composition layer are built by structgen (terrain view cached per generator)
registerRenderer('structgen', sceneRenderer(gen => gen._sgT || (gen._sgT = worldTerrain(gen))));

// cell size (blocks) and chance per cell; real spacing is larger because sites must suit the land
export const RARITY = {
  settlement: { cell: 3800, p: 0.85 }, ruin: { cell: 3000, p: 0.3 }, watchtower: { cell: 4400, p: 0.8 },
  vault: { cell: 544, p: 1 }, ember_hall: { cell: 256 }, void_city: {},
  // the density layers (structgen/land): a landmark every ~640 blocks (castles of every size, towns and
  // cities, manors), and a wayside place every ~128 (homes, inns, waystations, shrines, towers, huts)
  landmark: { cell: 640, p: 0.9 }, wayside: { cell: 112, p: 0.95 },   // vault: trial-chamber analogue, classic 34-chunk spacing
};
const SETTLE_BIOMES = { plains: 'oak', meadow: 'birch', forest: 'oak', birch_forest: 'birch', pine_taiga: 'pine', snowy_tundra: 'pine', desert: 'mud', savanna: 'amber' };

// ---------- the few words that remain ----------
// pools of fragments; a tablet shows 1-2 of them. Many are only marks.
const MARKS = ['· | ·', '| | | |', '◦ ◦ ·', '— · —', '☼ · ·', '· ☼', '◦ | ◦ |', '‖ · ‖'];
const FRAG = {
  settlement: ['ring at dusk.', 'Ivo. Maren. the small one.', 'for Aud, who walked east', 'keep the lamps lit', 'do not go below the stones',
    'the ninth winter', '░░ did not come back from the high road', 'traded the last lens for grain', 'it was brighter, she said', 'one more for the bell'],
  ruin: ['…tended…', 'KEEP░░S OF L░░EN', 'by the ninth lamp', 'not ours to ░░░', 'it was given. it was', 'we opened', 'the quiet one wore the sigil', '░░░ the heart ░░░'],
  desert_ruin: ['the sun was kept here', 'water for the lamps', '░░ ░░ ░░', 'south, then down'],
  jungle_ruin: ['grown over. let it.', 'the roots remember', 'we left before ░░'],
  sunken: ['the water rose. we', 'below the tide line', '░░ ░░░ ░'],
  watchtower: ['no fires east tonight', 'the last signal was not answered', 'watch the gate'],
  vault: ['SEALED', 'not before dawn', 'what we kept here, we', 'who holds the key', '░░░ ░░░ ░░░'],
  waystone: ['you are not the first', 'follow the old road', 'here we parted'],
  ember_hall: ['they fell burning', 'the bridge was for leaving', 'ash. ash. ash.', 'count the cores'],
  void_city: ['hollow', 'it came home here', 'the light was carried this way', 'quiet. quiet.'],
};
const TITLE = { settlement: 'Scratched board', ruin: 'Worn tablet', desert_ruin: 'Sand-worn tablet', jungle_ruin: 'Mossy tablet', sunken: 'Drowned tablet',
  watchtower: 'Carved post', vault: 'Seal stone', waystone: 'Waystone', ember_hall: 'Charred plaque', void_city: 'Pale shard', wild: 'Worn stone' };

// loot lives in structgen/loot.js (classic-style tables per kind and room)

// every profession station (living hamlets draw one per house by trade: structgen/village.js stationFor)
export const WORKSTATIONS = ['blast_kiln', 'smoke_oven', 'cartography_table', 'brewing_stand', 'composter', 'barrel', 'fletching_table', 'cauldron', 'lectern', 'stonecutter', 'loom', 'smithing_table', 'grindstone', 'anvil'];
// share of settlements and castles still lived in (the world is broken: most are ruins)
export const LIVING = { settlement: 0.8, castle: 0.75, manor: 0.75, homestead: 0.94 };   // Leif: most places complete and lived in

// ---------- chunk canvas ----------
class Canvas {
  constructor(d, ox, oz, hmax) { this.d = d; this.ox = ox; this.oz = oz; this.hmax = hmax; }
  in(x, z) { const lx = x - this.ox, lz = z - this.oz; return lx >= 0 && lz >= 0 && lx < 16 && lz < 16; }
  set(x, y, z, b) {
    const lx = x - this.ox, lz = z - this.oz;
    if (lx < 0 || lz < 0 || lx > 15 || lz > 15 || y < 1 || y >= this.hmax || b === undefined) return;
    const i = lx + (lz << 4) + (y << 8);
    if (this.d[i] !== B.bedrock) this.d[i] = b;
  }
  get(x, y, z) { const lx = x - this.ox, lz = z - this.oz; if (lx < 0 || lz < 0 || lx > 15 || lz > 15 || y < 0 || y >= this.hmax) return -1; return this.d[lx + (lz << 4) + (y << 8)]; }
  box(x0, y0, z0, x1, y1, z1, b) {
    const ax = Math.max(x0, this.ox), bx = Math.min(x1, this.ox + 15), az = Math.max(z0, this.oz), bz = Math.min(z1, this.oz + 15);
    for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) for (let y = y0; y <= y1; y++) this.set(x, y, z, typeof b === 'function' ? b(x, y, z) : b);
  }
  touches(x0, z0, x1, z1) { return x1 >= this.ox && x0 <= this.ox + 15 && z1 >= this.oz && z0 <= this.oz + 15; }
  // fill down from y-1 to the ground so nothing floats
  footing(x, y, z, b, max = 12) {
    if (!this.in(x, z)) return;
    for (let k = 1; k <= max; k++) { const g = this.get(x, y - k, z); if (g < 0) return; if (g !== 0 && g !== B.water && g !== B.tall_grass && g !== B.fern && !isLeafy(g)) return; this.set(x, y - k, z, b); }
  }
}
const LEAFY = new Set();
function isLeafy(g) {
  if (!LEAFY.size) for (const n of ['oak_leaves', 'birch_leaves', 'pine_leaves', 'amberwood_leaves', 'duskwood_leaves', 'canopy_leaves', 'hanging_vines', 'red_flower', 'yellow_flower', 'bluebell', 'meadow_daisy', 'dead_bush', 'reeds', 'oak_log', 'birch_log', 'pine_log']) if (B[n] !== undefined) LEAFY.add(B[n]);
  return LEAFY.has(g);
}

// ---- site cells and reach shared from the sites worker (generation speed, 2026-12-03) ----
// A chunk worker's first section in a new area used to derive every site cell round it (_cell / _raw / _crowded, the
// compose planner's clearOfSites, the road net's nodes) and plan whole towns and castles only to learn their reach: 1.5-3.3 s
// per cold section in node (bench/genprof.mjs), paid again by each of the 4-5 chunk workers. The sites worker already
// derives the same cells and reaches ~3 s ahead of the player (sitescan.js sitewarm); it now also broadcasts them
// (sitesworker.js, BroadcastChannel 'ew-sites'), as pristine copies taken when each cell was first derived (before a
// plan moved or resized its site), and every chunk / LOD worker adopts the keys it does not have yet: exactly the
// values it would derive itself, so its sections are the same (bench/genshare.mjs checks the hashes).
export const SITES_CHANNEL = 'ew-sites';
let SHARE_ST = null, SHARE_BC = null;
export const SHARE_STATS = { msgs: 0, entries: 0, reach: 0 };
export const tpKey = () => JSON.stringify(TP);
function shareListen(st) {
  if (globalThis.EW_SITES_WORKER || globalThis.EW_SHARE_SITES === false || typeof BroadcastChannel === 'undefined') return;
  if (typeof window !== 'undefined' || typeof globalThis.postMessage !== 'function') return;   // workers only (the main thread has sitescan.js)
  SHARE_ST = st;
  if (!SHARE_BC) { try { SHARE_BC = new BroadcastChannel(SITES_CHANNEL); SHARE_BC.onmessage = (e) => { try { SHARE_ST?.adoptShared(e.data); } catch { /* derived locally instead */ } }; SHARE_BC.unref?.(); } catch { SHARE_BC = null; } }
}

export class Structures {
  constructor(gen) { this.gen = gen; this.seed = gen.seed; this.sites = new Map(); this._wk = null; this._wv = null; this.T = worldTerrain(gen); shareListen(this); }
  // m: { seed, tp, entries: [[key, site]], reach: [[key, r]] } from the sites worker (pristine site copies, see above)
  adoptShared(m) {
    if (!m || m.seed !== this.seed || this.gen.imp || m.tp !== tpKey()) return 0;
    const M = this.sites, same = new Map();
    if (M.size + (m.entries?.length || 0) > SITE_CACHE) return 0;   // never trigger the cache clear from here
    let n = 0;
    if (m.entries) {
      // an object the worker keeps under two keys (a raw candidate and its cell) stays one object here, as derived locally
      for (const [k, v] of m.entries) { const mine = M.get(k); if (v && mine) same.set(v, mine); }
      for (const [k, v] of m.entries) if (!M.has(k)) { M.set(k, v && same.has(v) ? same.get(v) : v); n++; }
    }
    if (m.reach?.length) { const RC = this._reachC || (this._reachC = new Map()); for (const [k, r] of m.reach) if (!RC.has(k)) RC.set(k, r); }
    SHARE_STATS.msgs++; SHARE_STATS.entries += n; SHARE_STATS.reach += m.reach?.length || 0;
    return n;
  }
  h(a, b, c, k = 0) { return hash3(a, b, c, this.seed + 1000 + k); }

  // ---------- site selection (cached per cell) ----------
  // raw candidate of a cell (land suitability only), cached
  _raw(type, gx, gz) {
    const key = 'r' + type + gx + ',' + gz;
    if (this.sites.has(key)) return this.sites.get(key);
    if (this._soft) throw SOFT_COLD;   // findSoft: a cold cell is the sites worker's job (performance round 5)
    let s = null;
    try { s = ALL_SPECS[type] ? this._site_spec(type, gx, gz) : this['_site_' + type](gx, gz); } catch (e) { s = null; }
    if (s) s.foot = footOf(s);
    if (this.sites.size > SITE_CACHE) this.sites.clear();
    this.sites.set(key, s);
    return s;
  }
  // the site of a cell after spacing: a surface site is dropped when a raw site that comes earlier in
  // PRIORITY (or of the same type in an earlier cell) lies within foot1 + foot2 + SPACING. Comparing
  // against raw candidates only keeps this deterministic and free of recursion; it never asks scenes.
  _cell(type, gx, gz) {
    const key = type + gx + ',' + gz;
    if (this.sites.has(key)) return this.sites.get(key);
    let s = this._raw(type, gx, gz);
    if (s && PRIO[type] !== undefined && this._crowded(s, type, gx, gz)) s = null;
    // an imported world's blend band stays clear (the seam between an imported map and our terrain)
    if (s && this._inImportBand(s)) s = null;
    // the ground round the world's spawn (beside the waystone) stays open: no footprint within 40 blocks
    if (s && !this._wsBusy) { const w = this.waystone(); if (Math.hypot(s.x - w.x, s.z - w.z) < (s.foot || s.r + 6) + SPAWN_CLEAR) s = null; }
    if (this.sites.size > SITE_CACHE) this.sites.clear();
    this.sites.set(key, s);
    return s;
  }
  // ground the flora keeps clear (a castle's glacis, estate.js): discs touching chunk (cx, cz), cached per chunk
  clearDiscs(cx, cz) {
    const m = this._clr || (this._clr = new Map()), k = cx * 65537 + cz; let v = m.get(k);
    if (v) return v;
    v = []; const x0 = cx * 16, z0 = cz * 16;
    for (const s of this.near(0, x0, z0, x0 + 15, z0 + 15)) {
      // (worlds since siteRules 2: a homestead's yard too, structgen/yard.js)
      const r = s.estate ? clearRadius(s) : SITE_RULES.v >= 2 && s.kind === 'homestead' ? YARD_CLEAR : 0;
      if (r && Math.hypot(Math.max(0, Math.abs(s.x - (x0 + 8)) - 8), Math.max(0, Math.abs(s.z - (z0 + 8)) - 8)) < r) v.push([s.x, s.z, r]);
    }
    if (m.size > 4096) m.clear(); m.set(k, v); return v;
  }
  _inImportBand(s) { const g = this.gen; return !!(g && g.importDist && g.importDist(s.x, s.z) < IMPORT_BAND); }   // importDist is Infinity without an imported world
  _crowded(s, type, gx, gz) {
    const p = PRIO[type];
    if (type !== 'settlement') { const w = this.waystone(); if (Math.hypot(w.x - s.x, w.z - s.z) < s.foot + 10 + SPACING) return true; }
    if (type !== 'settlement' && !this._stBusy && Math.hypot(s.x, s.z) < 900) for (const t of this.starters()) if (Math.hypot(t.x - s.x, t.z - s.z) < s.foot + t.foot + SPACING) return true;
    for (const u of SURFACE) {
      const pu = PRIO[u]; if (pu > p) break;
      const C = cellOf(u), reach = s.foot + FOOT_MAX[u] + SPACING;
      for (let ux = Math.floor((s.x - reach) / C); ux <= Math.floor((s.x + reach) / C); ux++) for (let uz = Math.floor((s.z - reach) / C); uz <= Math.floor((s.z + reach) / C); uz++) {
        if (u === type && (ux > gx || (ux === gx && uz >= gz))) continue;
        const t = this._raw(u, ux, uz);
        if (t && Math.hypot(t.x - s.x, t.z - s.z) < s.foot + t.foot + SPACING) return true;
      }
    }
    return false;
  }
  _cands(type, gx, gz, n, margin) {
    const R = RARITY[type], out = [];
    if (this.h(gx, 1, gz, type.length * 7) > R.p) return out;
    for (let k = 0; k < n; k++) out.push([gx * R.cell + margin + this.h(gx, 2 + k, gz, type.length) * (R.cell - 2 * margin), gz * R.cell + margin + this.h(gx, 20 + k, gz, type.length) * (R.cell - 2 * margin)]);
    return out;
  }
  _site_settlement(gx, gz) {
    const g = this.gen;
    for (const [x0, z0] of this._cands('settlement', gx, gz, 8, 200)) {
      const x = Math.round(x0), z = Math.round(z0);
      const c = g._base(x, z);
      if (c.land < 0.95 || c.mtn > 0.25 || c.rt < 14 || c.h < SEA + 3 || c.h > 210 || c.bw > 0.2 || c.sw > 0.3) continue;
      const bio = this._biomeName(x, z, c);
      if (!SETTLE_BIOMES[bio]) continue;
      let ok = true, mn = 1e9, mx = -1e9;
      const r = 34 + Math.floor(this.h(gx, 40, gz) * 14);
      for (let k = 0; k < 12 && ok; k++) {
        const a = k / 12 * 6.283, rr = k % 2 ? r : r * 0.5, b = g._base(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
        if (b.rt < 10 || b.land < 0.9 || b.h < SEA + 2) ok = false;
        mn = Math.min(mn, b.h); mx = Math.max(mx, b.h);
      }
      if (!ok || mx - mn > 14) continue;
      for (const size of [520, 160]) { const L = g._lake(Math.floor(x / size), Math.floor(z / size), size); if (L && Math.hypot(L.x - x, L.z - z) < L.r * 1.4 + r + 20) ok = false; }
      if (!ok) continue;
      // _base heights: the full column asks for the settlements itself
      if (SITE_RULES.v && !Number.isFinite(this.siteRough(x, z, c.h, 60, (a, b) => g._base(a, b).h))) continue;
      const living = this.h(gx, 41, gz) < LIVING.settlement, type = living ? 'settlement' : 'village_ruin';
      return { type, kind: type, living, x, z, y: Math.round(c.h), r, style: SETTLE_BIOMES[bio], biome: bio, id: (gx * 7349 + gz * 1931) | 0, gx, gz };
    }
    return null;
  }
  _biomeName(x, z, c) {
    // climate-only biome guess used before full columns exist (matches WorldGen._compute order)
    const T = c.T - Math.max(0, c.h - 170) / 230;
    if (T < -0.62) return 'snowy_tundra';
    if (T < -0.3) return 'pine_taiga';
    if (c.dw > 0.4 || (T > 0.38 && c.Hm < -0.1)) return 'desert';
    if (T > 0.38) return c.Hm < 0.28 ? 'savanna' : 'rainforest';
    if (c.Hm < -0.32) return 'plains';
    if (c.Hm < -0.05) return c.h > 150 ? 'meadow' : 'plains';
    if (c.Hm < 0.3) return 'forest';
    return 'dark_forest';
  }
  _site_ruin(gx, gz) {
    const g = this.gen;
    for (const [x0, z0] of this._cands('ruin', gx, gz, 6, 120)) {
      const x = Math.round(x0), z = Math.round(z0), c = g.col(x, z);
      if (this.settlementNear(x, z, 160)) continue;
      const bn = g.biomes[c.biome].name;
      let kind;
      if (c.water > c.h) { if (!isOcean(bn)) continue; if (c.h < SEA - 34) continue; kind = 'sunken'; }
      else if (c.river < 4 || c.lake || c.road) continue;
      else if (biomeGroup(bn) === 'desert') kind = 'desert_ruin';
      else if (bn === 'rainforest' || bn === 'swamp') kind = 'jungle_ruin';
      else if (bn === 'snowy_peaks' || bn === 'stony_peaks') continue;
      else kind = this.h(gx, 50, gz) < 0.5 ? 'tower' : 'hall';
      if (kind !== 'sunken' && g._slope(x, z, c.h) > 3) continue;
      return { type: kind === 'tower' || kind === 'hall' ? 'ruin' : kind, kind, x, z, y: c.h, r: kind === 'hall' ? 16 : 12, id: (gx * 9157 + gz * 3343 + 1) | 0, gx, gz };
    }
    return null;
  }
  _site_watchtower(gx, gz) {
    const g = this.gen;
    let best = null;
    for (const [x0, z0] of this._cands('watchtower', gx, gz, 10, 60)) {
      const x = Math.round(x0), z = Math.round(z0), c = g.col(x, z);
      if (c.h < 190 || c.water >= 0 || g._slope(x, z, c.h) > 2) continue;
      if (!best || c.h > best.y) best = { type: 'watchtower', x, z, y: c.h, r: 5, id: (gx * 4241 + gz * 7717 + 2) | 0, gx, gz };
    }
    return best;
  }
  _site_vault(gx, gz) {
    const g = this.gen;
    for (const [x0, z0] of this._cands('vault', gx, gz, 4, 80)) {
      const x = Math.round(x0), z = Math.round(z0), c = g.col(x, z);
      if (c.water >= 0 || c.h > 260 || g._slope(x, z, c.h) > 2 || this.settlementNear(x, z, 120)) continue;
      return { type: 'vault', x, z, y: c.h, vy: 18 + Math.floor(this.h(gx, 60, gz) * 12), r: 14, id: (gx * 2903 + gz * 6007 + 3) | 0, gx, gz };
    }
    return null;
  }
  waystone() {
    if (this._wv !== null) return this._wv;
    const g = this.gen;
    this._wsBusy = true;   // site checks below must not ask for the waystone while it is being found
    for (let r = 0; r < 3000; r += 12) for (let a = 0; a < 12; a++) {
      const x = Math.round(Math.cos(a / 12 * 6.283) * r) + 18, z = Math.round(Math.sin(a / 12 * 6.283) * r) + 18, c = g.col(x, z);
      if (!(c.water < 0 && c.h > SEA + 1 && c.h < 200 && c.river > 6 && !c.road && g._slope(x, z, c.h) <= 1)) continue;
      // open, level ground all round (the world's spawn stands here): within 2 blocks over a 12-block ring,
      // no trees or rock walls hemming it in
      let ok = true; for (let k = 0; k < 16 && ok; k++) { const t = k / 16 * 6.283; for (const rr of [5, 9, 12]) { const q = g.col(Math.round(x + Math.cos(t) * rr), Math.round(z + Math.sin(t) * rr)); if (Math.abs(q.h - c.h) > 2 || q.water >= 0) { ok = false; break; } } }
      if (ok) return (this._wsBusy = false, this._wv = { type: 'waystone', x, z, y: c.h, r: 5, id: 77 });
    }
    return (this._wsBusy = false, this._wv = { type: 'waystone', x: 18, z: 18, y: g.col(18, 18).h, r: 5, id: 77 });
  }

  // nearest buried treasure within ~2 km (for charts)
  treasureNear(x, z) {
    const C = CLASSIC_SITES.buried_treasure.cell, gx0 = Math.floor(x / C), gz0 = Math.floor(z / C);
    let best = null, bd = 1e18;
    for (let r = 0; r <= 6 && !best; r++) for (let gx = gx0 - r; gx <= gx0 + r; gx++) for (let gz = gz0 - r; gz <= gz0 + r; gz++) {
      if (Math.max(Math.abs(gx - gx0), Math.abs(gz - gz0)) !== r) continue;
      const s = this._cell('buried_treasure', gx, gz); if (s) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < bd) { bd = d; best = s; } }
    }
    return best;
  }
  // ---- density layers ----
  _site_landmark(gx, gz) { return landmarkSite(this, gx, gz); }
  _site_wayside(gx, gz) { return waysideSite(this, gx, gz); }
  // the first places a new player meets: a few small abandoned farmsteads 150-650 blocks from the centre,
  // each a still life of the basics (a cold kiln with ore, a workbench, a tilled plot with seeds and a hoe)
  starters() {
    if (this._st) return this._st;
    const g = this.gen, out = [];
    this._stBusy = true;
    for (let k = 0; k < 4; k++) {
      const a0 = this.h(k, 501, 7) * 6.283, r0 = 150 + k * 120 + this.h(k, 502, 7) * 90;
      for (let t = 0; t < 16; t++) {
        const a = a0 + t * 0.4, r = r0 + (t & 3) * 12, x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r), c = g.col(x, z);
        if (c.water >= 0 || c.h <= SEA + 1 || c.river < 5 || c.road || g._slope(x, z, c.h) > 2) continue;
        const s = { type: 'homestead', kind: 'homestead', starter: true, living: false, x, z, y: c.h, r: 22, id: (90001 + k * 7919) | 0 };
        s.foot = footOf(s);
        if (out.some(o => Math.hypot(o.x - x, o.z - z) < o.foot + s.foot + SPACING) || this._crowded(s, 'homestead', 1e9, 1e9) || this._inImportBand(s)) continue;
        const w = this.waystone(); if (Math.hypot(w.x - x, w.z - z) < s.foot + SPAWN_CLEAR) continue;
        out.push(s); break;
      }
    }
    this._stBusy = false;
    return (this._st = out);
  }
  // settlement whose levelled ground may cover (x,z); called by WorldGen._compute for every column
  settlementNear(x, z, pad = 0) {
    const S = RARITY.settlement.cell, gx = Math.floor(x / S), gz = Math.floor(z / S);
    const k = gx * 100003 + gz;
    let s;
    if (this._wk === k) s = this._ws; else { s = this._cell('settlement', gx, gz); this._wk = k; this._ws = s; }
    if (!s) return null;
    return Math.abs(x - s.x) < s.r + 20 + pad && Math.abs(z - s.z) < s.r + 20 + pad ? s : null;
  }

  // all instances whose footprint touches the box. reach: also the instances whose structgen PLAN reaches the box
  // beyond their declared footprint (a plan's true bounding radius, reachOf; cached per site). Chunk generation
  // (place, emitSection) and find() ask with reach, so every block a plan writes is built in chunks exactly as
  // the far view (src/lod/structures.js) draws it; siting and spacing keep the declared footprint.
  near(dim, x0, z0, x1, z1, reach = false) {
    const out = [];
    const hit = (s, f) => s.x + f >= x0 && s.x - f <= x1 && s.z + f >= z0 && s.z - f <= z1;
    if (dim === 0) {
      for (const t of ['settlement', 'ruin', 'watchtower', 'vault', 'landmark', 'wayside']) {
        const S = RARITY[t].cell;
        const cap = reach ? REACH_MAX[t] : 0, pad = Math.max(FOOT_MAX[t], cap) + 8;
        for (let gx = Math.floor((x0 - pad) / S); gx <= Math.floor((x1 + pad) / S); gx++) for (let gz = Math.floor((z0 - pad) / S); gz <= Math.floor((z1 + pad) / S); gz++) {
          const s = this._cell(t, gx, gz); if (!s) continue;
          if (hit(s, s.foot + 4) || (reach && hit(s, cap) && hit(s, this.reachOf(s)))) out.push(s);
        }
      }
      this._nearSpecs(out, x0, z0, x1, z1, reach);
      // realm roads are no longer a structure: the plan's trunk layer carries each realm's capital->member links
      // and the one road system (plan2d/routes.js roadNet, terrain/compose/roads.js) grades and draws them
      for (const t of this.starters()) if (t.x + t.foot >= x0 && t.x - t.foot <= x1 && t.z + t.foot >= z0 && t.z - t.foot <= z1) out.push(t);
      const w = this.waystone();
      if (w.x + 10 >= x0 && w.x - 10 <= x1 && w.z + 10 >= z0 && w.z - 10 <= z1) out.push(w);   // its clearing reaches 9.5 out
    } else if (dim === 1) {
      const S = 256;
      for (let gx = Math.floor((x0 - 24) / S); gx <= Math.floor((x1 + 24) / S); gx++) for (let gz = Math.floor((z0 - 24) / S); gz <= Math.floor((z1 + 24) / S); gz++) {
        if (this.h(gx, 70, gz) > 0.55 && !(gx === 0 && gz === 0)) continue;
        const s = { type: 'ember_hall', x: gx * S + 4, z: gz * S + 4, y: 58, r: 12, id: (gx * 811 + gz * 1213 + 4) | 0 };
        if (s.x + 14 >= x0 && s.x - 14 <= x1 && s.z + 14 >= z0 && s.z - 14 <= z1) out.push(s);
      }
      const GS = 640;   // ruined gates on the bridges (the classic portal spacing): cold frames the war left
      for (let gx = Math.floor((x0 - 20) / GS); gx <= Math.floor((x1 + 20) / GS); gx++) for (let gz = Math.floor((z0 - 20) / GS); gz <= Math.floor((z1 + 20) / GS); gz++) {
        if (this.h(gx, 78, gz) > 0.85) continue;
        const onX = this.h(gx, 79, gz) < 0.5, line = Math.floor(this.h(gx, 80, gz) * 2) * 256 + 4;
        const along = Math.floor(this.h(gx, 81, gz) * (GS - 40)) + 20;
        const s = { type: 'ember_gate', kind: 'ember_gate', x: onX ? gx * GS + along : Math.floor(gx * GS / 256) * 256 + line, z: onX ? Math.floor(gz * GS / 256) * 256 + line : gz * GS + along, y: 59, r: 8, foot: 12, id: (gx * 6271 + gz * 3301 + 8) | 0, alongX: onX };
        if (s.x + 9 >= x0 && s.x - 9 <= x1 && s.z + 9 >= z0 && s.z - 9 <= z1) out.push(s);
      }
      const BS = 432;   // bastion ruins: the classic 27-chunk regions, 60% bastion (the rest is the hall-and-bridge fortress)
      for (let gx = Math.floor((x0 - 20) / BS); gx <= Math.floor((x1 + 20) / BS); gx++) for (let gz = Math.floor((z0 - 20) / BS); gz <= Math.floor((z1 + 20) / BS); gz++) {
        if (gx === 0 && gz === 0) continue;
        // classic nether complex: bastion 3 : fortress 2 per region (balance.js REALM.complex); a bastion is one of four kinds
        const bx = gx * BS + 60 + Math.floor(this.h(gx, 72, gz) * (BS - 120)), bz = gz * BS + 60 + Math.floor(this.h(gx, 73, gz) * (BS - 120));
        const s = this.h(gx, 71, gz) > 0.6
          ? { type: 'ember_fortress', kind: 'ember_fortress', x: bx, z: bz, y: 58, r: REALM_FOOT.ember_fortress, foot: REALM_FOOT.ember_fortress, id: (gx * 3571 + gz * 2741 + 9) | 0 }
          : { type: 'bastion', kind: 'bastion', variant: BASTION_KINDS[Math.floor(this.h(gx, 74, gz) * 4) & 3], x: bx, z: bz, y: 40, r: REALM_FOOT.bastion, foot: REALM_FOOT.bastion, id: (gx * 3571 + gz * 2741 + 6) | 0 };
        const F = s.foot + 1;
        if (s.x + F >= x0 && s.x - F <= x1 && s.z + F >= z0 && s.z - F <= z1) out.push(s);
      }
      const FS = 96;    // fossils of the Unlit in the Ash Vale (soul-silt valleys)
      for (let gx = Math.floor((x0 - 10) / FS); gx <= Math.floor((x1 + 10) / FS); gx++) for (let gz = Math.floor((z0 - 10) / FS); gz <= Math.floor((z1 + 10) / FS); gz++) {
        if (this.h(gx, 82, gz) > 0.35) continue;
        const fx = gx * FS + 12 + Math.floor(this.h(gx, 83, gz) * (FS - 24)), fz = gz * FS + 12 + Math.floor(this.h(gx, 84, gz) * (FS - 24));
        if (this.gen.e2?.n2 && !(this.gen.e2.n2(fx / 50, fz / 50) > 0.3)) continue;
        const s = { type: 'ember_fossil', kind: 'ember_fossil', x: fx, z: fz, y: 34 + Math.floor(this.h(gx, 85, gz) * 24), r: 8, foot: REALM_FOOT.ember_fossil, id: (gx * 2903 + gz * 6007 + 11) | 0 };
        if (s.x + 9 >= x0 && s.x - 9 <= x1 && s.z + 9 >= z0 && s.z - 9 <= z1) out.push(s);
      }
      const HS = 56;    // the boneyards: fields of the war's dead, denser where the region's evil is higher
      for (let gx = Math.floor((x0 - 26) / HS); gx <= Math.floor((x1 + 26) / HS); gx++) for (let gz = Math.floor((z0 - 26) / HS); gz <= Math.floor((z1 + 26) / HS); gz++) {
        const ev = this.h(Math.floor(gx / 5), 91, Math.floor(gz / 5)) * 0.6 + this.h(gx, 92, gz) * 0.4;   // evil level of the district (slow noise + local)
        if (this.h(gx, 93, gz) > 0.25 + ev * 0.5 || (gx === 0 && gz === 0)) continue;
        const s = { type: 'ember_boneyard', kind: 'ember_boneyard', x: gx * HS + 12 + Math.floor(this.h(gx, 94, gz) * (HS - 24)), z: gz * HS + 12 + Math.floor(this.h(gx, 95, gz) * (HS - 24)), y: 58, r: 22, foot: 24, evil: ev, id: (gx * 4409 + gz * 3181 + 13) | 0 };
        if (s.x + 25 >= x0 && s.x - 25 <= x1 && s.z + 25 >= z0 && s.z - 25 <= z1) out.push(s);
      }
      for (const r of realmSeatsNear(this, 1, x0, z0, x1, z1)) out.push(r);   // the Gilded Hoard and the Ash Vale ossuary
    } else if (dim === 2) {
      const VS = 1100;  // drifting ships
      for (let gx = Math.floor((x0 - 20) / VS); gx <= Math.floor((x1 + 20) / VS); gx++) for (let gz = Math.floor((z0 - 20) / VS); gz <= Math.floor((z1 + 20) / VS); gz++) {
        if ((gx === 0 && gz === 0) || this.h(gx, 74, gz) > 0.5) continue;
        const s = { type: 'void_ship', kind: 'void_ship', x: gx * VS + 80 + Math.floor(this.h(gx, 75, gz) * (VS - 160)), z: gz * VS + 80 + Math.floor(this.h(gx, 76, gz) * (VS - 160)), y: 110 + Math.floor(this.h(gx, 77, gz) * 50), r: 14, id: (gx * 6151 + gz * 4421 + 7) | 0 };
        if (s.x + 15 >= x0 && s.x - 15 <= x1 && s.z + 15 >= z0 && s.z - 15 <= z1) out.push(s);
      }
      for (const is of this.gen.voidIslesNear(x0, z0, x1, z1, 40)) {
        if (is.main || Math.hypot(is.gx, is.gz) <= 3 || this.h(Math.floor(is.gx / 8), 81, Math.floor(is.gz / 8)) > 0.3 || this.h(is.gx, 80, is.gz) > 0.7) continue;
        const s = { type: 'void_city', x: Math.round(is.x), z: Math.round(is.z), y: Math.round(is.y), r: REALM_FOOT.void_city, foot: REALM_FOOT.void_city, isle: is, id: (is.gx * 557 + is.gz * 991 + 5) | 0 };   // structgen/realm_void.js (legacy _build_void_city is the fallback)
        if (s.x + s.r >= x0 && s.x - s.r <= x1 && s.z + s.r >= z0 && s.z - s.r <= z1) out.push(s);
      }
      for (const is of this.gen.voidIslesNear(x0, z0, x1, z1, 40)) {   // groves, henges and gateways on the isles
        if (Math.hypot(is.gx, is.gz) <= 1) continue;
        const pick = this.h(is.gx, 96, is.gz), kind = pick < 0.35 ? 'void_grove' : pick < 0.55 ? 'void_henge' : pick < 0.7 ? 'void_gateway' : null;
        if (!kind || is.r < 10) continue;
        const a = this.h(is.gx, 97, is.gz) * 6.283, d = kind === 'void_grove' ? 0 : is.r * 0.3;
        const s = { type: kind, kind, x: Math.round(is.x + Math.cos(a) * d), z: Math.round(is.z + Math.sin(a) * d), y: Math.round(is.y), isle: is, id: (is.gx * 811 + is.gz * 1303 + 17) | 0 };
        s.r = REALM_FOOT[kind]; s.foot = s.r;
        if (s.x + s.r >= x0 && s.x - s.r <= x1 && s.z + s.r >= z0 && s.z - s.r <= z1) out.push(s);
      }
      for (const r of realmSeatsNear(this, 2, x0, z0, x1, z1)) out.push(r);   // the Shuttered Court of the Isles
    }
    return out;
  }
  // find() without cold work on this thread (performance round 5): a cold structureAt planned a town or castle here,
  // 0.8-1.8 s in one frame (tick:folk 1.1 s, villagers.found 1.8 s, relics, the horror's evilAt). With the sites
  // worker live (softOk), a cell or a plan's reach not yet in the cache gives undefined ("not known yet") and nothing
  // is planned; the worker's warm-up (sitescan.js sitewarm) brings both in. The same answer as find() once warm. A
  // cold spot asks the worker for a small warm-up of its own (onCold, merged even when the cache is past its warm cap); one
  // that stays cold for SOFT_WAIT ms is answered by find() itself.
  findSoft(dim, x, z) {
    if (!this.softOk || dim !== 0) return this.find(dim, x, z);
    if (!this._st || this._wv === null || !this._sanct) { if (this.listsPending) return undefined; this.starters(); this.waystone(); this.sanctums(); }   // the one-off lists, never half-made in soft mode (round 7: from the sites worker while listsPending)
    this._soft = true;
    try { return this.find(dim, x, z); } catch (e) { if (e !== SOFT_COLD) throw e; } finally { this._soft = false; }
    const M = this._softMiss || (this._softMiss = new Map()), k = (x >> 6) * 65536 + (z >> 6), t = performance.now(), t0 = M.get(k);
    try { this.onCold?.(x, z); } catch { /* the worker warms this spot (sitescan.js; one at a time) */ }
    if (t0 === undefined) { if (M.size > 256) M.clear(); M.set(k, t); this.softMisses = (this.softMisses || 0) + 1; return undefined; }
    if (t - t0 < (this.coldWait ? this.coldWait() : SOFT_WAIT)) return undefined;
    M.delete(k); this.softHard = (this.softHard || 0) + 1;
    const r = this.find(dim, x, z), ms = performance.now() - t; if (!(ms <= (this.softHardMax || 0))) this.softHardMax = +ms.toFixed(1);   // (round 7) the census shows what these cost
    return r;
  }
  find(dim, x, z) {
    let best = null, bd = 1e9;
    for (const s of this.near(dim, x - 2, z - 2, x + 2, z + 2, dim === 0)) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd && d < Math.max(s.r + 10, s.foot || 0, dim === 0 ? this.reachOf(s) * Math.SQRT2 : 0)) { bd = d; best = s; } }
    if (best && !best.town) { const t = townRecordOf(this.seed, best.id); if (t) best.town = t; }   // a worker planned it: its record, no plan here
    return best;
  }

  place(d, dim, cx, cz) {
    const ox = cx * 16, oz = cz * 16;
    const cv = new Canvas(d, ox, oz, dim === 1 ? 256 : WORLD_H);
    if (dim === 1) this._ember_bridges(cv);
    for (const s of this.near(dim, ox, oz, ox + 15, oz + 15, dim === 0)) {
      const k = s.kind || s.type;
      if ((dim === 0 || isRealmPlan(k)) && isStructgenKind(k)) { try { this.planOf(s).emit(cv, ox, 1, oz, ox + 15, cv.hmax - 1, oz + 15); continue; } catch (e) { if (dim === 0) throw e; } }
      const fn = this['_build_' + k];
      if (fn) fn.call(this, cv, s);
    }
  }
  // true reach of an overworld instance: the bounding radius (Chebyshev, blocks from the centre) of everything its
  // structgen plan writes (plan.bb); 0 for legacy builders (they clip to r + 4 themselves). Cached per site (on the
  // site and in a per-world map that outlives the site cache), so each plan is measured once.
  reachOf(s) {
    if (s._reach !== undefined) return s._reach;
    const key = (s.kind || s.type) + ':' + s.id + ':' + s.x + ':' + s.z, c = this._reachC || (this._reachC = new Map());
    let r = c.get(key);
    if (r === undefined) {
      if (this._soft) throw SOFT_COLD;   // findSoft: the plan is measured in the sites worker's warm-up
      r = 0;
      if (isStructgenKind(s.kind || s.type)) { try { const b = this.planOf(s).bb; if (b.x0 <= b.x1) r = Math.max(s.x - b.x0, b.x1 - s.x, s.z - b.z0, b.z1 - s.z); } catch (e) { r = 0; } }
      if (c.size > 60000) c.delete(c.keys().next().value);
      c.set(key, r);
    }
    return (s._reach = r);
  }
  // the structgen plan of an overworld instance (built once, cached on the site)
  planOf(s) { if (/^void_(city|grove|henge|gateway)$/.test(s.kind || s.type) && s.top === undefined) s.top = this.gen._voidTop?.(s.x, s.z) ?? -1; return planFor(s, this.T, this.seed); }
  // generate one 16^3 section's worth of a structure into a sink {set, get} (sections API)
  emitSection(sink, dim, cx, cy, cz) {
    const ox = cx * 16, oy = cy * 16, oz = cz * 16;
    for (const s of this.near(dim, ox, oz, ox + 15, oz + 15, dim === 0)) if ((dim === 0 || isRealmPlan(s.kind || s.type)) && isStructgenKind(s.kind || s.type)) this.planOf(s).emit(sink, ox, oy, oz, ox + 15, oy + 15, oz + 15);
  }

  // ---------- shared pieces ----------
  _decay(x, y, z, s, p) { return hash3(x, y, z, this.seed + s.id * 13) < p; }
  _lumen(x, y, z, s, moss = 0.3) { const r = hash3(x, y, z, this.seed + s.id); return r < moss ? B.mossy_lumen_bricks : r < moss + 0.25 ? B.cracked_lumen_bricks : B.lumen_bricks; }
  _tablet(cv, x, y, z, s, p = 1, block = B.lore_tablet) { if (this.h(s.id, 91, 0) < p) cv.set(x, y, z, block); }
  _chest(cv, x, y, z, s, p = 1) { if (this.h(s.id, 92, x * 3 + z) < p) cv.set(x, y, z, B.chest); }
  _rubble(cv, s, x, z, r, n, mats) {
    const g = this.gen;
    for (let k = 0; k < n; k++) {
      const a = this.h(s.id, 200 + k, 1) * 6.283, rr = this.h(s.id, 300 + k, 2) * r;
      const bx = Math.round(x + Math.cos(a) * rr), bz = Math.round(z + Math.sin(a) * rr);
      if (!cv.in(bx, bz)) continue;
      const y = g.col(bx, bz).h + 1;
      cv.set(bx, y, bz, mats[k % mats.length]);
    }
  }
  _vines(cv, x, y, z, n) { for (let k = 0; k < n; k++) { if (cv.get(x, y - k, z) !== 0) return; cv.set(x, y - k, z, B.hanging_vines); } }

  // settlements, Keeper towers and halls are built by structgen (village.js, ruins.js)
  _build_desert_ruin(cv, s) {
    const y = s.y - 5;
    if (!cv.touches(s.x - 12, s.z - 12, s.x + 12, s.z + 12)) return;
    const sandTo = s.y + Math.floor(this.h(s.id, 3, 3) * 3);
    for (let lv = 0; lv < 5; lv++) {
      const r = 9 - lv * 2, yy = y + lv * 3;
      for (let x = s.x - r; x <= s.x + r; x++) for (let z = s.z - r; z <= s.z + r; z++) for (let k = 0; k < 3; k++) {
        const edge = Math.abs(x - s.x) === r || Math.abs(z - s.z) === r;
        if (lv === 4 && this._decay(x, yy + k, z, s, 0.4)) continue;
        cv.set(x, yy + k, z, edge ? (k === 1 && (x + z) % 3 === 0 ? B.carved_sandstone : B.sandstone) : B.sandstone);
      }
    }
    cv.box(s.x - 2, y + 1, s.z - 2, s.x + 2, y + 3, s.z + 2, 0);
    cv.box(s.x, y + 1, s.z, s.x, y + 15, s.z, 0);
    for (let k = 1; k <= 14; k++) cv.set(s.x, y + k, s.z - 1, B.ladder);
    this._chest(cv, s.x + 2, y + 1, s.z + 2, s, 0.8); this._tablet(cv, s.x - 2, y + 1, s.z + 2, s, 0.5);
    // drifting sand buries the lower steps
    for (let x = s.x - 12; x <= s.x + 12; x++) for (let z = s.z - 12; z <= s.z + 12; z++) {
      if (!cv.in(x, z)) continue;
      const d = Math.max(Math.abs(x - s.x), Math.abs(z - s.z));
      if (d < 3) continue;
      const to = sandTo - Math.max(0, d - 9);
      for (let yy = this.gen.col(x, z).h + 1; yy <= to; yy++) if (cv.get(x, yy, z) === 0) cv.set(x, yy, z, B.sand);
    }
  }
  _build_jungle_ruin(cv, s) {
    const y = s.y;
    if (!cv.touches(s.x - 10, s.z - 10, s.x + 10, s.z + 10)) return;
    for (let lv = 0; lv < 3; lv++) {
      const r = 7 - lv * 2, yy = y + lv * 2;
      for (let x = s.x - r; x <= s.x + r; x++) for (let z = s.z - r; z <= s.z + r; z++) {
        for (let k = 0; k < 2; k++) cv.set(x, yy + k, z, this._decay(x, yy + k, z, s, 0.5) ? B.mossy_cobblestone : this._lumen(x, yy + k, z, s, 0.6));
        if (lv === 0) cv.footing(x, yy, z, B.mossy_cobblestone, 6);
        if ((Math.abs(x - s.x) === r || Math.abs(z - s.z) === r) && this._decay(x, 5, z, s, 0.2)) this._vines(cv, x + Math.sign(x - s.x), yy + 1, z + Math.sign(z - s.z), 3);
      }
    }
    const t = y + 6;
    cv.box(s.x - 2, t, s.z - 2, s.x + 2, t + 3, s.z + 2, (x, yy, z) => (Math.abs(x - s.x) === 2 || Math.abs(z - s.z) === 2) && !(z === s.z + 2 && x === s.x && yy < t + 2) && !this._decay(x, yy, z, s, 0.25) ? B.mossy_lumen_bricks : 0);
    cv.box(s.x - 2, t + 4, s.z - 2, s.x + 2, t + 4, s.z + 2, (x, yy, z) => this._decay(x, yy, z, s, 0.4) ? 0 : B.mossy_cobblestone);
    this._tablet(cv, s.x, t, s.z - 1, s, 0.5); this._chest(cv, s.x + 1, t, s.z, s, 0.7);
  }
  _build_sunken(cv, s) {
    const y = s.y, wet = (x, yy, z) => yy <= SEA ? B.water : 0;
    if (!cv.touches(s.x - 12, s.z - 12, s.x + 12, s.z + 12)) return;
    for (let x = s.x - 7; x <= s.x + 7; x++) for (let z = s.z - 9; z <= s.z + 9; z++) {
      const ex = Math.abs(x - s.x) === 7, ez = Math.abs(z - s.z) === 9;
      if (!cv.in(x, z)) continue;
      const g = this.gen.col(x, z).h;
      cv.set(x, g, z, this._decay(x, 0, z, s, 0.3) ? B.gravel : this._lumen(x, g, z, s, 0.5));
      const wh = (ex || ez) ? Math.floor(5 * (Math.sin((x - z) * 0.5 + s.id) * 0.5 + 0.5)) : ((x - s.x) % 4 === 0 && (z - s.z) % 3 === 0 && !ex ? 2 + (this.h(x, 1, z) * 5 | 0) : 0);
      for (let k = 1; k <= 7; k++) cv.set(x, g + k, z, k <= wh ? (ex || ez ? this._lumen(x, g + k, z, s, 0.6) : B.lumen_pillar) : wet(x, g + k, z));
    }
    const g = this.gen.col(s.x, s.z).h;
    this._chest(cv, s.x, g + 1, s.z, s, 0.8); this._tablet(cv, s.x + 2, g + 1, s.z - 4, s, 0.3);
  }

  // ---------- mountain watchtower ----------
  _build_watchtower(cv, s) {
    const y = s.y, H = 12;
    if (!cv.touches(s.x - 4, s.z - 4, s.x + 4, s.z + 4)) return;
    for (let x = s.x - 2; x <= s.x + 2; x++) for (let z = s.z - 2; z <= s.z + 2; z++) {
      const e = Math.abs(x - s.x) === 2 || Math.abs(z - s.z) === 2;
      cv.set(x, y, z, B.cobblestone); cv.footing(x, y, z, B.cobblestone, 14);
      for (let k = 1; k <= H + 2; k++) {
        let b = 0;
        if (e && k <= H) b = k % 5 === 0 && (x === s.x || z === s.z) ? 0 : hash3(x, y + k, z, this.seed + s.id) < 0.3 ? B.mossy_cobblestone : hash3(x, y + k, z, this.seed + 2) < 0.4 ? B.cracked_stone_bricks : B.stone_bricks;
        if (k === H) b = B.pine_planks;
        if (e && k > H && (x + z) % 2 === 0 && !this._decay(x, k, z, s, 0.4)) b = B.stone_bricks;
        cv.set(x, y + k, z, b);
      }
    }
    for (let k = 1; k < H; k++) cv.set(s.x - 1, y + k, s.z - 1, B.ladder);
    cv.set(s.x - 1, y + H, s.z - 1, 0);
    cv.set(s.x + 2, y + 1, s.z, 0); cv.set(s.x + 2, y + 2, s.z, 0);
    this._chest(cv, s.x + 1, y + H + 1, s.z + 1, s, 0.7); cv.set(s.x, y + H + 1, s.z, B.old_lantern);
    this._tablet(cv, s.x + 1, y + 1, s.z + 1, s, 0.3, B.reading_stand);
  }

  // ---------- buried vault: a pale disk on the surface, a shaft, a sealed door ----------
  _build_vault(cv, s) {
    const y = s.y, vy = s.vy;
    if (!cv.touches(s.x - 14, s.z - 14, s.x + 14, s.z + 14)) return;
    // surface marker: broken ring of pillars round a dark disk
    for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
      const d = Math.hypot(dx, dz), x = s.x + dx, z = s.z + dz;
      if (d > 4.5) continue;
      cv.set(x, y, z, d < 2 ? B.dusk_tiles : this._decay(x, 1, z, s, 0.3) ? B.mossy_cobblestone : B.cobbled_duskstone);
      cv.box(x, y + 1, z, x, y + 16, z, 0);
    }
    for (let p = 0; p < 6; p++) {
      const a = p / 6 * 6.283, x = s.x + Math.round(Math.cos(a) * 6), z = s.z + Math.round(Math.sin(a) * 6), h = 1 + (this.h(s.id, p, 7) * 5 | 0);
      cv.footing(x, y + 1, z, B.lumen_bricks, 6);
      for (let k = 1; k <= h; k++) cv.set(x, y + k, z, k === h ? B.cracked_lumen_bricks : B.lumen_pillar);
    }
    // shaft
    for (let yy = vy + 1; yy < y; yy++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const e = dx || dz;
      cv.set(s.x + dx, yy, s.z + dz, !e ? 0 : dx === -1 && dz === 0 ? 0 : B.dusk_tiles);
    }
    for (let yy = vy + 1; yy < y; yy++) { cv.set(s.x - 1, yy, s.z, B.ladder); cv.set(s.x - 2, yy, s.z, B.dusk_tiles); }
    cv.set(s.x, y, s.z, 0); cv.set(s.x - 1, y, s.z, 0);
    // antechamber
    cv.box(s.x - 4, vy - 1, s.z - 4, s.x + 4, vy + 5, s.z + 4, (x, yy, z) => (Math.abs(x - s.x) === 4 || Math.abs(z - s.z) === 4 || yy === vy - 1 || yy === vy + 5) ? B.dusk_tiles : 0);
    cv.set(s.x + 3, vy, s.z + 3, B.old_lantern);
    // corridor and the seal
    cv.box(s.x - 1, vy - 1, s.z + 4, s.x + 1, vy + 3, s.z + 9, (x, yy, z) => Math.abs(x - s.x) === 1 || yy === vy - 1 || yy === vy + 3 ? B.dusk_tiles : 0);
    cv.box(s.x - 1, vy, s.z + 9, s.x + 1, vy + 2, s.z + 9, B.vault_seal);
    // inner chamber
    cv.box(s.x - 4, vy - 1, s.z + 10, s.x + 4, vy + 5, s.z + 18, (x, yy, z) => (Math.abs(x - s.x) === 4 || z === s.z + 10 || z === s.z + 18 || yy === vy - 1 || yy === vy + 5) ? B.dusk_tiles : 0);
    cv.box(s.x - 1, vy, s.z + 10, s.x + 1, vy + 2, s.z + 10, B.vault_seal);
    cv.set(s.x, vy, s.z + 16, B.lumen_pillar); cv.set(s.x, vy + 1, s.z + 16, B.lore_tablet);
    this._chest(cv, s.x - 3, vy, s.z + 17, s, 1); this._chest(cv, s.x + 3, vy, s.z + 17, s, 0.5);
    cv.set(s.x - 3, vy + 4, s.z + 14, B.old_lantern); cv.set(s.x + 3, vy + 4, s.z + 14, B.old_lantern);
  }

  _build_waystone(cv, s) {
    const y = s.y;
    if (!cv.touches(s.x - 10, s.z - 10, s.x + 10, s.z + 10)) return;
    // the clearing round the stone (the world's spawn stands 4 blocks south of it): open sky, firm footing
    for (let dz = -9; dz <= 9; dz++) for (let dx = -9; dx <= 9; dx++) {
      const x = s.x + dx, z = s.z + dz;
      if (!cv.in(x, z) || Math.hypot(dx, dz) > 9.5) continue;
      cv.box(x, y + 1, z, x, y + 40, z, 0);
      if (Math.max(Math.abs(dx), Math.abs(dz)) > 3) { cv.set(x, y, z, B.grass); cv.footing(x, y, z, B.dirt, 6); }
    }
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const x = s.x + dx, z = s.z + dz;
      cv.set(x, y, z, (Math.abs(dx) + Math.abs(dz)) % 3 === 0 ? B.mossy_cobblestone : this._decay(x, 0, z, s, 0.3) ? B.cracked_stone_bricks : B.stone_bricks);
      cv.footing(x, y, z, B.cobblestone, 6);
      cv.box(x, y + 1, z, x, y + 16, z, 0);
      if (Math.abs(dx) === 3 && Math.abs(dz) === 3) { const h = 2 + ((dx + dz + 6) % 3); for (let k = 1; k <= h; k++) cv.set(x, y + k, z, k === h ? B.cracked_stone_bricks : B.mossy_stone_bricks); }
    }
    cv.set(s.x, y + 1, s.z, B.lore_tablet);
    cv.set(s.x - 2, y + 1, s.z + 2, B.chest);
    cv.set(s.x + 1, y + 1, s.z + 1, B.torch);
  }

  // ---------- ember realm: a broken fortress network ----------
  _ember_bridges(cv) {
    const S = 256, ox = cv.ox, oz = cv.oz;
    for (let z = oz; z < oz + 16; z++) for (let x = ox; x < ox + 16; x++) {
      const mz = ((z - 4) % S + S) % S, mx = ((x - 4) % S + S) % S;
      const onX = mz <= 2 || mz >= S - 2, onZ = mx <= 2 || mx >= S - 2;
      if (!onX && !onZ) continue;
      const along = onX ? x : z, line = onX ? Math.round((z - 4) / S) : Math.round((x - 4) / S), off = onX ? (mz <= 2 ? mz : mz - S) : (mx <= 2 ? mx : mx - S);
      const seg = Math.floor(along / 24), nearSpawn = Math.abs(x) < 40 && Math.abs(z) < 40;
      const broken = !nearSpawn && hash3(seg, line, onX ? 1 : 2, this.seed + 61) < 0.2;
      if (broken && hash3(x, 0, z, this.seed) < 0.85) continue;
      cv.set(x, 56, z, B.ember_bricks); cv.set(x, 57, z, hash3(x, 57, z, this.seed) < 0.15 ? B.cracked_ember_bricks : B.ember_bricks);
      cv.set(x, 58, z, hash3(x, 58, z, this.seed) < 0.2 ? B.cracked_ember_bricks : B.ember_bricks);
      for (let y = 59; y <= 63; y++) cv.set(x, y, z, Math.abs(off) === 2 && y === 59 ? B.ember_bricks : 0);
      if (Math.abs(off) === 2 && ((along % 16) + 16) % 16 === 0) cv.set(x, 60, z, B.ember_lantern);
      if (off === 0 && ((along % 32) + 32) % 32 === 0) for (let y = 28; y < 56; y++) cv.set(x, y, z, B.ember_bricks);
    }
  }
  _build_ember_hall(cv, s) {
    const R = 10, y = 58;
    if (!cv.touches(s.x - R, s.z - R, s.x + R, s.z + R)) return;
    for (let x = s.x - R; x <= s.x + R; x++) for (let z = s.z - R; z <= s.z + R; z++) {
      const e = Math.abs(x - s.x) === R || Math.abs(z - s.z) === R, gap = (Math.abs(x - s.x) <= 2 || Math.abs(z - s.z) <= 2);
      cv.set(x, y, z, hash3(x, y, z, this.seed + 5) < 0.2 ? B.cracked_ember_bricks : B.ember_bricks);
      const top = e ? 8 + Math.floor((Math.sin((x + z) * 0.3 + s.id) * 0.5 + 0.5) * 6) : 13;
      for (let k = 1; k <= 13; k++) {
        let b = 0;
        if (e && k <= top && !(gap && k <= 4)) b = hash3(x, y + k, z, this.seed + 6) < 0.25 ? B.cracked_ember_bricks : B.ember_bricks;
        if (k === 13 && !e && !this._decay(x, 13, z, s, 0.45)) b = B.ember_bricks;
        cv.set(x, y + k, z, b);
      }
      if (!e && (x - s.x) % 5 === 0 && (z - s.z) % 5 === 0 && (x !== s.x || z !== s.z)) for (let k = 1; k < 13; k++) cv.set(x, y + k, z, B.ember_bricks);
    }
    for (let yy = 28; yy < y; yy++) for (const [a, b] of [[-R, -R], [R, -R], [-R, R], [R, R]]) cv.set(s.x + a, yy, s.z + b, B.ember_bricks);
    cv.set(s.x, y + 1, s.z, B.ember_lantern);
    if (!(s.x === 4 && s.z === 4)) { this._chest(cv, s.x + 3, y + 1, s.z - 3, s, 0.9); this._tablet(cv, s.x - 3, y + 1, s.z + 3, s, 0.4); }
  }

  // ---------- void isles: a city that broke apart ----------
  _build_void_city(cv, s) {
    const is = s.isle, n = 2 + (s.id & 3);
    if (!cv.touches(s.x - s.r - 4, s.z - s.r - 4, s.x + s.r + 4, s.z + s.r + 4)) return;
    for (let t = 0; t < n; t++) {
      const a = this.h(s.id, t, 1) * 6.283, d = this.h(s.id, t, 2) * is.r * 0.5, tx = Math.round(s.x + Math.cos(a) * d), tz = Math.round(s.z + Math.sin(a) * d);
      const R = 2 + (this.h(s.id, t, 3) * 2 | 0), H = 8 + (this.h(s.id, t, 4) * 26 | 0), base = this.gen._voidTop(tx, tz);
      if (base < 0) continue;
      for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
        const x = tx + dx, z = tz + dz, e = Math.abs(dx) === R || Math.abs(dz) === R;
        if (!cv.in(x, z)) continue;
        const top = base + H - Math.floor((this.h(x, t, z) * 0.6) * H * (e ? 1 : 0));
        for (let k = 0; k <= H; k++) {
          const y = base + k;
          let b = 0;
          if (k === 0 || (e && y <= top)) b = (Math.abs(dx) === R && Math.abs(dz) === R) ? B.pale_pillar : hash3(x, y, z, this.seed + 8) < 0.3 ? B.cracked_pale_bricks : B.pale_bricks;
          if (e && k % 6 === 3 && (dx === 0 || dz === 0)) b = 0;
          if (!e && k % 8 === 0 && k > 0 && !this._decay(x, y, z, s, 0.5)) b = B.pale_bricks;
          cv.set(x, y, z, b);
        }
      }
      if (t === 0) { this._chest(cv, tx, base + 1, tz, s, 0.8); this._tablet(cv, tx + 1, base + 1, tz, s, 0.35); }
    }
  }
}

// ---------- public queries (main thread) ----------
// Text shown by a tablet / reading stand at (x,y,z): short, worn, ambiguous.
export function loreAt(x, y, z, dim = 0) {
  if (dim === 0 && ACTIVE) { const lr = loreRuinTablet(ACTIVE.seed, x, z); if (lr) return lr; }
  if (dim === 0 && ACTIVE) { const u = underLoreAt(ACTIVE.gen, x, y, z); if (u) return u; }
  const s = ACTIVE ? ACTIVE.find(dim, x, z) : null;
  const kind = s ? (s.kind || s.type) : 'wild';
  if (s && (dim === 0 || isRealmPlan(kind)) && isStructgenKind(kind)) {
    // the place's own story: one worn line (two at most), sometimes only a mark; altars say less
    const P = ACTIVE.planOf(s), st = P.story, m = P.markerAt(x, y, z), hsh = k => hash3(x, y + k, z, ACTIVE.seed + 4242);
    const pages = [];
    if (hsh(0) < 0.2) pages.push(MARKS[Math.floor(hsh(1) * MARKS.length)]);
    else { pages.push(inscription(st, hsh(2))); if (hsh(3) < 0.25 && st.lines.length > 1) { const p2 = inscription(st, hsh(4)); if (p2 !== pages[0]) pages.push(p2); } }
    if (m && m.altar && st.secret && hsh(5) < 0.5) pages.push(st.secret.text);
    if (['tower', 'hall', 'castle'].includes(kind) && hsh(7) < 0.35) { const t = ACTIVE.sanctumNear(x, z); if (t) { const a = Math.atan2(t.z - z, t.x - x); pages.push('below, ' + ['toward sunrise', 'toward the warm wind', 'toward sunset', 'toward the cold'][((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4]); } }
    return { id: kind + ':' + s.id + ':' + Math.floor(hsh(0) * 1e6), kind, title: st.title || TITLE[kind] || TITLE.wild, pages, story: { who: st.who, event: st.event, state: st.state } };
  }
  const key = kind === 'tower' || kind === 'hall' ? 'ruin' : kind;
  const pool = FRAG[key] && FRAG[key].length ? FRAG[key] : MARKS;
  const hsh = (k) => hash3(x, y + k, z, (ACTIVE ? ACTIVE.seed : 0) + 4242);
  const pages = [];
  const r0 = hsh(0);
  if (r0 < 0.3) pages.push(MARKS[Math.floor(hsh(1) * MARKS.length)]);
  else {
    pages.push(pool[Math.floor(hsh(2) * pool.length)]);
    if (hsh(3) < 0.3) { const p2 = pool[Math.floor(hsh(4) * pool.length)]; if (p2 !== pages[0]) pages.push(p2); }
    if (hsh(5) < 0.25) pages.push(MARKS[Math.floor(hsh(6) * MARKS.length)]);
  }
  // some old stones point, vaguely, toward the nearest keeper sanctum
  if (ACTIVE && dim === 0 && ['ruin', 'waystone', 'vault', 'watchtower', 'trail_ruin', 'sanctum'].includes(key) && hsh(7) < 0.4) {
    const t = ACTIVE.sanctumNear(x, z);
    if (t) { const a = Math.atan2(t.z - z, t.x - x), w = ['toward sunrise', 'toward the warm wind', 'toward sunset', 'toward the cold'][((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4]; pages.push(key === 'sanctum' ? 'deeper' : 'below, ' + w); }
  }
  return { id: key + ':' + (Math.floor(r0 * 1e6)), kind: key, title: TITLE[key] || TITLE.wild, pages };
}
// Which table a generated chest at (x,y,z) rolls, and why: the room it stands in (plan marker), else its
// structure kind, else a structure the composition layer placed there, else a small mixed cache.
export const LOOT_STATS = { marker: 0, kind: 0, scene: 0, cache: 0 };
// composition elements (and their lore kinds) -> tables
const SCENE_TABLE = { dungeon: 'dungeon', vault: 'vault', ruin_hall: 'ruin', lone_house: 'cellar', root_cellar: 'cellar', war: 'battlefield', plague: 'plague_pit', village: 'house',
  frozen_crypt: 'crypt', sealed_circle: 'vault', collapsed_hall: 'ruin', grey_farm: 'house', grave_field: 'crypt', battle_scar: 'battlefield', growth_heart: 'vault', castle: 'castle', watchtower: 'watchtower',
  waystone: 'waystone', hermit_hut: 'hermit_hut', sunken: 'sunken', raider_camp: 'siege_camp', tower: 'ruin', mine: 'mine', tomb: 'tomb', shipwreck: 'shipwreck' };
export function resolveLoot(x, y, z, dim = 0) {
  if (dim === 0 && ACTIVE && y < -1024) { const u = deepLootAt(ACTIVE.gen, x, y, z); if (u) return u; }   // the Deep's own chests (depth sets the tier)
  if (dim === 0 && ACTIVE) { const u = underLootAt(ACTIVE.gen, x, y, z); if (u) return u; }   // an underworld site's own chest (depth sets the tier)
  let s = ACTIVE ? ACTIVE.find(dim, x, z) : null, plan = null, m = null, source = 'kind';
  if (!s && ACTIVE && dim === 0) {
    // a scene element built by structgen (castle_ruin, burned_village, ...) is not in our own site cells
    // (structgen builds a scene element to its own true footprint, wider than the element's slot radius)
    for (const e of COMPOSE.elementsIn(ACTIVE.gen, x - 110, z - 110, x + 110, z + 110)) {
      if (e.renderer !== 'structgen' || !SCENE_KIND[e.name]) continue;
      const kind = SCENE_KIND[e.name];
      const r = placeFromScene({ kind, x: e.x, z: e.z, y: kind === 'castle' || kind === 'village_ruin' ? undefined : e.y, id: e.id, living: false }, { terrain: ACTIVE.gen._sgT || (ACTIVE.gen._sgT = ACTIVE.T), seed: ACTIVE.gen.seed });
      if (r && r.plan.markerAt(x, y, z)) { s = r.site; plan = r.plan; source = 'scene'; break; }
    }
    // a scene element worldgen built itself (frozen crypt, root cellar, grey farm, ...): its story kind
    if (!s) for (const e of COMPOSE.elementsIn(ACTIVE.gen, x - 2, z - 2, x + 2, z + 2)) {
      const t = SCENE_TABLE[e.name] || SCENE_TABLE[e.def?.story] || null;
      if (t) return { source: 'scene', kind: e.name, table: t, ctx: { group: biomeGroup(ACTIVE.T.biome(x, z)), y, dist: Math.hypot(x, z), flags: {}, kind: e.name }, hints: [], rotten: true, scene: null, plan: null };
    }
  }
  const kind = s ? (s.kind || s.type) : null;
  if (s && (dim === 0 || isRealmPlan(kind)) && isStructgenKind(kind)) { plan = plan || ACTIVE.planOf(s); m = plan.markerAt(x, y, z); if (m) source = source === 'scene' ? 'scene' : 'marker'; }
  let tname = m && m.table && CLASSIC_KINDS.has(m.table) ? m.table : CLASSIC_KINDS.has(kind) ? (m && m.table && tableFor(m.table) ? m.table : kind) : m && m.table ? m.table : kind === 'tower' || kind === 'hall' ? 'ruin' : kind;
  if (!tname || !tableFor(tname)) { tname = kind && tableFor(kind) ? kind : 'cache'; if (!s) source = 'cache'; }
  const story = plan ? plan.story : null;
  const ctx = { group: ACTIVE ? biomeGroup(ACTIVE.T.biome(x, z)) : 'temperate', y, dist: Math.hypot(x, z), flags: story ? story.flags : {}, kind, living: !!(story && story.living) };
  const hints = story ? (story.lootHints || []).filter(n => B[n] !== undefined).map(n => [n, 2]) : [];
  // legacy kinds have no plan: their story still comes from the lore (cached on the site)
  let pseudo = null;
  if (!plan && s) pseudo = s._lootPlan || (s._lootPlan = { id: s.id | 0, kind, story: storyFor(kind, new Rand(s.id | 0, 9001, ACTIVE ? ACTIVE.seed : 0), {}), palette: null, markers: new Map(), under: [] });
  ctx.seed = s ? s.id | 0 : hash3(x, 0, z, 77) * 1e6 | 0;
  return { source, kind, table: tname, ctx, hints, rotten: !!(m && m.rotten), scene: m && m.scene, plan, pseudo };
}
// Deterministic chest contents for a generated chest at (x,y,z): [{id, n, slot, dmg?}]
// luck at the moment a chest is first opened (the feature builder's lootLuck(game, { depth, underground, place }):
// depth, the underworld, haunted and evil places, the home's aura, the player's souls). Registered by the game
// (setLootLuck); the classic and story tables stay the base, luck only adds on top (luckLayer)
let LUCK_FN = null;
export function setLootLuck(fn) { LUCK_FN = typeof fn === 'function' ? fn : null; }
// A notable object built into a site near (x,y,z) (statues, wells, fountains: structgen/beauty.js plan.objects), with
// the site's story, for src/magic/objectlore.js; null when there is none
export function objectNear(x, y, z, dim = 0) {
  const s = ACTIVE ? ACTIVE.find(dim, x, z) : null, kind = s ? (s.kind || s.type) : null;
  if (!s || !(dim === 0 || isRealmPlan(kind)) || !isStructgenKind(kind)) return null;
  let P; try { P = ACTIVE.planOf(s); } catch { return null; }
  let best = null, bd = 1e9;
  for (const o of P?.objects || []) { const d = Math.max(Math.abs(o.x - x), Math.abs(o.z - z)); if (d <= o.r && y >= o.y - 8 && y <= o.y + 8 && d < bd) { best = o; bd = d; } }
  if (!best) return null;
  const st = P.story || null;
  return { ...best, site: kind, siteId: s.id | 0, story: st ? { names: st.names || null, who: st.who || null, event: st.event || null, ruin: st.ruin || null, living: !!st.living } : null };
}
// What a generated chest at (x,y,z) is part of, for its character and its things' stories (src/magic/chestlore.js):
// { table, kind, classic, group, depth, story: { names, who, event, state, ruin, age, living } | null }
export function chestStoryAt(x, y, z, dim = 0) {
  let R; try { R = resolveLoot(x, y, z, dim); } catch { return null; }
  const st = (R.plan || R.pseudo)?.story || null, g = ACTIVE ? ACTIVE.T.ground(x, z) : y;
  // the room, its wealth and what became of it (structgen/lootlogic.js; barrels of drink: drinks_game.js)
  const plan0 = R.plan || R.pseudo, found = dwellingAt(plan0, x, y, z), house = found?.house || null;
  const role = house?.role === 'tavern' || house?.role === 'inn' ? 'tavern' : purposeRole(found) || R.table;
  return {
    role, level: wealthLevel(wealthAt(plan0, x, y, z, R.kind, house)), cond: conditionOf(plan0?.story, house),
    table: R.table, kind: R.kind, classic: CLASSIC_KINDS.has(R.kind) || CLASSIC_KINDS.has(R.table), group: R.ctx?.group || 'temperate', depth: Math.max(0, g - y),
    story: st ? { names: st.names || null, who: st.who || null, event: st.event || null, state: st.state || null, ruin: st.ruin || null, age: st.age || null, living: !!st.living } : null,
  };
}
export function lootAt(x, y, z, dim = 0) {
  if (dim === 0 && ACTIVE) { const lr = loreRuinLoot(ACTIVE.seed, x, y, z); if (lr) return lr; }
  return lootFinish(lootParts(x, y, z, dim, !!LUCK_FN)); }
// lootAt in two halves (performance round 4): lootParts resolves the chest's place (a cold structure plan: up to seconds
// for a castle) and can run in the sites worker (src/sitesworker.js loot); lootFinish asks the game's luck (the
// player's aura, src/systems/parity/souls.js) and lays it on, here. Plain data in between.
export function lootParts(x, y, z, dim = 0, wantLuck = true) {
  const base = lootBase(x, y, z, dim); let o = null;
  if (wantLuck) try { const R = resolveLoot(x, y, z, dim), g = ACTIVE ? ACTIVE.T.ground(x, z) : y, st = (R.plan || R.pseudo)?.story; o = { depth: Math.max(0, g - y), underground: y < g - 6, place: R.kind, dim, evil: st?.ruin === 'evil', haunted: /plague|battlefield|haunted/.test(R.kind || '') || st?.ruin === 'evil', x, y, z }; } catch (e) { o = null; }
  return { base, o, x, y, z, seed: ACTIVE ? ACTIVE.seed : 0 };
}
export function lootFinish(P) {
  const out = P.base;
  if (!LUCK_FN) return out;
  let luck = 0;
  if (P.o) try { const v = LUCK_FN(P.o); luck = typeof v === 'number' ? v : (v?.luck ?? v?.bonus ?? 0); } catch (e) { luck = 0; }
  return luckLayer(out, Math.max(0, Math.min(1, luck)), rngAt(P.x, P.y, P.z, P.seed + 4419));
}
// luck 0..1 on top of a chest: arms and armour gain an essence (power, a little more bite or wear, a deed now and
// then), books grow rarer and finer, and a lucky chest gains a rare book or an enchanted one
export function luckLayer(out, luck, r) {
  if (!(luck > 0)) return out;
  const walk = L => { for (const st of L) { if (Array.isArray(st.items)) walk(st.items);
    const d = ITEMS[st.id];
    if (d && (d.durability || d.armor) && r() < luck * 0.7) { const e = st.ess ? { ...st.ess } : { v: 1, o: 'found', t: 1, a: {} }; e.p = Math.max(e.p || 0, Math.round(Math.min(1, 0.3 + luck * 0.7 * r() + 0.2) * 20) / 20); e.f = Object.assign({}, e.f, { dur: +(1 + luck * 0.15 * (0.5 + r())).toFixed(3), ...(d.damage ? { dmg: +(1 + luck * 0.1 * (0.5 + r())).toFixed(3) } : {}) }); if (r() < luck * 0.4) e.d = [...new Set([...(e.d || []), luck > 0.6 ? 'shadow_tempered' : 'raid_tested'])]; st.ess = e; if (st.dmg) st.dmg = Math.floor(st.dmg * (1 - luck * 0.6)); }
    if (st.book && r() < luck * 0.6) { st.book = { ...st.book, r: Math.min(3, (st.book.r | 0) + 1), q: Math.min(3, (st.book.q | 0) + (r() < luck ? 1 : 0)) }; }
  } };
  walk(out);
  if (r() < luck * 0.45 && out.length < 27) { const b = libraryBooks({ n: 1, seed: Math.floor(r() * 1e9), minRarity: luck > 0.6 ? 'rare' : 'common', power: 0.4 + luck * 0.6 })[0]; const used = new Set(out.map(s => s.slot)); let slot = Math.floor(r() * 27); while (used.has(slot)) slot = (slot + 1) % 27; if (b) out.push(Object.assign(b, { slot })); }
  return out;
}
function lootBase(x, y, z, dim = 0) {
  const R = resolveLoot(x, y, z, dim), seed = ACTIVE ? ACTIVE.seed : 0;
  LOOT_STATS[R.source]++;
  if (R.scene) { const out = sceneLoot(x, y, z, R.scene, R.rotten, seed); return R.rotten ? settle(out, 'abandoned', rngAt(x, y, z, seed + 4416)) : out; }
  const r = rngAt(x, y, z, seed + 4412);
  if (CLASSIC_KINDS.has(R.kind) || CLASSIC_KINDS.has(R.table)) {   // classic analogue: the classic table, exactly
    const out = rollTable(tableFor(R.table), r, R.ctx, [], true);
    if (R.table === 'evil_hoard') darken(out, R.ctx, r);
    if (!(R.plan || R.pseudo)?.story?.living) for (const q of out) if (freshFood(ITEMS[q.id]?.name)) q.fr = { t: OLD_T };   // classic counts, but nothing in a dead place is fresh
    // charts lead to the nearest buried treasure (classic treasure maps)
    for (const st of out) if (st.id === B.tide_chart && ACTIVE) { const t = ACTIVE.treasureNear(x, z); if (t) { const tp = ACTIVE.planOf(t)?.treasure; st.target = tp ? [tp[0], tp[2]] : [t.x, t.z]; st.title = 'Tide chart'; } }
    return out;
  }
  // a pantry shelf: the house's provisions in baskets (and a crate in a big house)
  // where it stands: the house, its wealth and what became of it (structgen/lootlogic.js)
  const plan0 = R.plan || R.pseudo, found = dwellingAt(plan0, x, y, z), cond = conditionOf(plan0?.story, found?.house || null);
  const lvl = wealthLevel(wealthAt(plan0, x, y, z, R.kind, found?.house || null));
  // a lived-in house keeps its larder in baskets; any other pantry is composed like a room
  if ((purposeRole(found) || R.table) === 'pantry' && cond === 'intact' && lvl >= 2 && r() < 0.45) return pantryLoot(R, r);
  // story first (room role x site identity x story state), a 20-30% share of classic luck
  const out = composeChest(x, y, z, R.table, R.plan || R.pseudo, R.ctx, r).stacks;
  if (cond === 'intact' && lvl >= 1) provision(out, R, r);
  if (R.hints.length && r() < 0.35) { const [n] = R.hints[Math.floor(r() * R.hints.length)]; out.push({ id: B[n], n: 1, slot: (out.length * 7 + 3) % 27 }); }
  // a looted ruin (story fate 'looted'): the plunderers left little, and that little worn
  const fate = (R.plan || R.pseudo)?.story?.ruin, story0 = (R.plan || R.pseudo)?.story;
  aged(out, story0, r);
  if (story0?.living && cond === 'intact') { for (let i = out.length - 1; i >= 0; i--) if (JUNK.has(ITEMS[out[i].id]?.name) && lvl >= 2) out.splice(i, 1); grand(out, R, r); }   // a lived-in room holds no junk; a great one holds the best
  const kept = fate === 'looted' ? out.filter(() => r() < 0.3).map(st => { const d = ITEMS[st.id]; if (d && d.durability) st.dmg = Math.floor(d.durability * (0.6 + r() * 0.35)); return st; }) : out;
  return settle(R.rotten || fate === 'looted' ? weather(kept, r) : kept, cond, r).map(({ src, ...s }) => s);
}
// food as people keep it (src/stacking.js food family, content/pile.js 32408-32409): loose food in a kitchen, a market
// stall or a farm goes into baskets; cellars, stores, granaries and castle stores keep provision crates of baskets
const PRODUCE = ['bread', 'apple', 'potato', 'carrot', 'beetroot', 'cabbage', 'onion', 'egg', 'cooked_meat', 'smoked_ham', 'raw_meat', 'melon_slice', 'honey_bottle', 'pumpkin_pie', 'cookie'];
function basketOf(items) { const id = B.basket; if (id === undefined || !items.length) return null; return { id, n: 1, items }; }
function produce(r, n) { const ids = PRODUCE.map(k => B[k]).filter(v => v !== undefined), out = []; for (let k = 0; k < n && ids.length; k++) { const id = ids[Math.floor(r() * ids.length)], prev = out.find(s => s.id === id); const m = 2 + Math.floor(r() * 7); if (prev) prev.n = Math.min(64, prev.n + m); else out.push({ id, n: m }); } return out; }
function crateOf(r, nb) { const id = B.provision_crate; if (id === undefined) return null; const items = []; for (let k = 0; k < nb; k++) { const bk = basketOf(produce(r, 2 + Math.floor(r() * 3))); if (bk) items.push(bk); } return items.length ? { id, n: 1, items } : null; }
const freeSlot = (out, r) => { const used = new Set(out.map(s => s.slot)); let slot = Math.floor(r() * 27); for (let k = 0; k < 27 && used.has(slot); k++) slot = (slot + 1) % 27; return used.has(slot) ? -1 : slot; };
export function provision(out, R, r) {
  const t = String(R.table).replace(/^scene:/, '');
  if (/kitchen|house|cottage|shop|stall|market|farm|tavern|inn|hall/.test(t)) {   // loose food into one basket
    const food = out.filter(s => !s.items && familyOf(s.id) === 'food' && !ITEMS[s.id]?.isBlock);
    if (food.length >= 2) { const bk = basketOf(food.map(({ slot, ...st }) => st)); if (bk) { const slot = food[0].slot; for (const f of food) out.splice(out.indexOf(f), 1); out.push(Object.assign(bk, { slot })); } }
  }
  if (/cellar|store|granary|larder|storeroom|barracks/.test(t) && r() < 0.7) { const c = crateOf(r, 1 + Math.floor(r() * 3)), slot = freeSlot(out, r); if (c && slot >= 0) out.push(Object.assign(c, { slot })); }
  return out;
}
export function pantryLoot(R, r) {
  const out = [], rich = (R.plan?.site?.size === 'huge' || R.plan?.site?.size === 'large' || R.kind === 'castle');
  const nb = 1 + Math.floor(r() * 3) + (rich ? 2 : 0);
  for (let k = 0; k < nb; k++) { const bk = basketOf(produce(r, 2 + Math.floor(r() * 3))), slot = freeSlot(out, r); if (bk && slot >= 0) out.push(Object.assign(bk, { slot })); }
  if (rich || r() < 0.4) { const c = crateOf(r, 2 + Math.floor(r() * 3)), slot = freeSlot(out, r); if (c && slot >= 0) out.push(Object.assign(c, { slot })); }
  return out;
}
// what only ruins hold
export const JUNK = new Set(['silk_web', 'cobweb', 'kitchen_slush', 'bone', 'potsherd', 'string', 'rotten_flesh', 'faded_letter', 'bowl', 'stick', 'flint', 'straw']);
// a great house's rooms by their importance (Leif: "the king's room ... some cobweb in its main chest"): the rank of
// the place (a huge castle, a city) x the room (treasury, throne, royal chambers, library, great hall) adds gold,
// gems, rare books (magic/books.js libraryBooks), fine arms with the smith's mark, golden apples and coin
const RANK = { huge: 3, large: 2, medium: 1, small: 0, city: 3, town: 2, village: 0, hamlet: 0 };
const ROOM_W = { treasury: 3, throne: 3, royal: 3, great_hall: 2, library: 2, hall: 1, keep: 2, bedroom: 1, chapel: 1, armoury: 1 };
export function grand(out, R, r) {
  const site = R.plan?.site || {}, rank = (RANK[site.size] ?? (R.kind === 'castle' ? 1 : 0)) + (R.kind === 'castle' || R.kind === 'manor' || R.kind === 'empire_seat' ? 1 : 0);
  const room = ROOM_W[String(R.table).replace(/^scene:/, '')] ?? 0, w = rank * room;
  if (w < 2) return out;
  const put = (name, lo, hi) => { const id = B[name]; if (id === undefined || out.length >= 27) return; const used = new Set(out.map(s => s.slot)); let slot = Math.floor(r() * 27); while (used.has(slot)) slot = (slot + 1) % 27; out.push({ id, n: lo + Math.floor(r() * (hi - lo + 1)), slot }); };
  put('gold_ingot', 2 + w, 4 + w * 2); put('old_coin', 8 + w * 4, 16 + w * 8);
  if (w >= 4) { put('azurite', 1, 2 + (w >> 2)); put('verdant_gem', 1, 1 + (w >> 3)); }
  if (w >= 6) { put('golden_apple', 1, 1 + (w >= 9 ? 1 : 0)); put('keeper_token', 1, 1); put('skycrystal', 1, 2); }
  const books = String(R.table) === 'library' ? 3 + (w >> 1) : w >= 4 ? 1 + (w >> 2) : 0;
  if (books) for (const b of libraryBooks({ n: Math.min(books, 8), seed: (R.ctx?.seed | 0) + out.length * 31, minRarity: w >= 6 ? 'rare' : 'common', power: 0.5 + w * 0.05 })) { if (out.length >= 27) break; const used = new Set(out.map(s => s.slot)); let slot = Math.floor(r() * 27); while (used.has(slot)) slot = (slot + 1) % 27; out.push(Object.assign(b, { slot })); }
  if (w >= 6) for (const n of ['embersteel_sword', 'iron_chestplate']) { const id = B[n]; if (id === undefined || out.length >= 27) continue; const used = new Set(out.map(s => s.slot)); let slot = Math.floor(r() * 27); while (used.has(slot)) slot = (slot + 1) % 27; out.push({ id, n: 1, slot, ess: { v: 1, o: 'made', t: 2, a: {}, p: 0.9, f: { dur: 1.1, ...(ITEMS[id]?.damage ? { dmg: 1.08 } : {}) }, d: ['smith_blessed'] } }); }
  return out;
}
// contents as old as the place: tools and arms worn, and less food the longer it was left (food never spoils:
// Leif); a lived-in place keeps its full larder
export function aged(out, story, r) {
  if (!story || story.living) return out;
  const keep = story.age === 'ruined' ? 0.35 : story.age === 'pristine' ? 0.8 : 0.55;
  const all = []; const walk = L => { for (let i = L.length - 1; i >= 0; i--) { const st = L[i]; if (familyOf(st.id) === 'food' && !Array.isArray(st.items)) { if (r() > keep) { L.splice(i, 1); continue; } st.n = Math.max(1, Math.round(st.n * keep)); } all.push(st); if (Array.isArray(st.items)) walk(st.items); } }; walk(out);   // baskets and crates too
  for (const st of all) {
    const d = ITEMS[st.id]; if (d && d.durability && !st.dmg) st.dmg = Math.floor(d.durability * (0.35 + r() * 0.45));
  }
  return out;
}
// the evil host's hoard: arms and armour tempered in its darkness (an essence of the dark with the shadow-tempered
// deed and a little more bite), stronger the further from spawn the hold lies
function darken(out, ctx, r) {
  const d0 = ctx?.dist ?? 0, t = d0 < 1500 ? 1 : d0 < 4000 ? 2 : 3;
  for (const st of out) {
    const d = ITEMS[st.id]; if (!d || !(d.durability || d.armor)) continue;
    const e = makeEss('haunted', t, { dark: 0.12 * t, decay: 0.04 * t, might: 0.03 * t });
    if (!e) continue;
    e.p = Math.round(Math.min(1, 0.25 * t + r() * 0.2) * 20) / 20; e.d = ['shadow_tempered'];
    if (d.damage) e.f = { dmg: +(1 + 0.04 * t + r() * 0.03).toFixed(3) };
    st.ess = e;
  }
  return out;
}

// A teaching scene's chest: the few things that make the still life make sense (sticks and planks by a
// broken pick, seeds and a hoe by a tilled plot). Small on purpose; old chests keep less and wear tools.
export function sceneLoot(x, y, z, scene, rotten = false, seed = 0) {
  const r = mulberry((hash3(x, y, z, seed + 4414) * 4294967296) >>> 0), out = [], used = new Set();
  for (const [name, lo, hi, p, worn] of SCENE_LOOT[scene] || []) {
    const id = B[name]; if (id === undefined || r() > p * (rotten ? 0.7 : 1)) continue;
    let slot = Math.floor(r() * 27); while (used.has(slot)) slot = (slot + 1) % 27; used.add(slot);
    const d = ITEMS[id], st = { id, n: lo + Math.floor(r() * (hi - lo + 1)), slot };
    if (d && d.durability && (worn || rotten)) st.dmg = Math.floor(d.durability * (0.55 + r() * 0.4));
    out.push(st);
  }
  return out;
}
// Pre-filled block entities of structure stations (a kiln with ore in its mouth): { slots } or null
export function stateAt(x, y, z, dim = 0) {
  const s = ACTIVE ? ACTIVE.find(dim, x, z) : null;
  if (!s || dim !== 0 || !isStructgenKind(s.kind || s.type)) return null;
  const m = ACTIVE.planOf(s).markerAt(x, y, z);
  return m && m.t === 'state' ? { slots: m.slots.map(v => v && Object.assign({}, v)) } : null;
}

// Old chests in bad state: fewer stacks, worn. Food has spoiled, tools are nearly broken (stack.dmg), the
// rest is scraps; now and then something the place's story left (hints) or a small treasure survived.
export function rottenLoot(x, y, z, table, hints = [], seed = 0) {
  const r = rngAt(x, y, z, seed + 4413), ctx = { group: 'temperate', y, dist: Math.hypot(x, z), flags: {} };
  return weather(rollTable(tableFor(table) || tableFor('cache'), r, ctx, hints), r);
}

// =====================================================================================================
// v3.1: the wider family of places (mines, dungeons, tombs, wrecks, a citadel, a manor, camps, the
// sanctum, the deep city, trail ruins, broken gates; a bastion in the Ember Realm; a ship in the Void).
// All rare, biome-bound, deterministic. Dangerous ones hold a spawner_cage (behaviour wired by the game).
// =====================================================================================================
// where: land (dry, gentle), under (below land), coast (beach/shallow sea), deep (deep ocean floor), swamp
export const SPECS = {
  mine: { cell: 192, p: 0.85, where: 'under', r: 100, ore: true },   // common where ore is rich (orePotential), ~2x classic          // classic mineshaft odds (~0.4% of chunks)
  dungeon: { cell: 1500, p: 0.7, where: 'under', r: 34 },
  tomb: { cell: 512, p: 1, where: 'land', biomes: ['desert'], r: 14 },
  jungle_shrine: { cell: 512, p: 1, where: 'land', biomes: ['rainforest'], r: 9 },
  hermit_hut: { cell: 512, p: 1, where: 'swamp', biomes: ['swamp'], r: 6 },
  snow_dome: { cell: 512, p: 1, where: 'land', biomes: ['snowy_tundra'], r: 5 },
  shipwreck: { cell: 384, p: 1, where: 'coast', r: 12 },
  citadel: { cell: 512, p: 1, where: 'deep', r: 31 },
  manor: { cell: 1280, p: 1, where: 'land', biomes: ['dark_forest'], r: 50, flat: 4 },   // classic woodland mansion: 80-chunk spacing, dark forest only
  raider_camp: { cell: 512, p: 0.2, where: 'land', biomes: ['plains', 'savanna', 'pine_taiga', 'meadow'], r: 14 },
  sanctum: { cell: 10000, p: 0.95, where: 'under', r: 44 },
  deep_city: { cell: 384, p: 1, where: 'under', r: 58 },
  trail_ruin: { cell: 544, p: 1, where: 'land', biomes: ['plains', 'meadow', 'forest', 'birch_forest', 'pine_taiga', 'savanna'], r: 10 },
  ruined_gate: { cell: 600, p: 1, where: 'landsea', r: 10 },   // classic spacing again: essential progression (obsidian, flint striker) must be easy to find (Leif)          // classic ruined portal spacing (40 chunks)
  // structgen kinds (appended: earlier type indices, and so earlier sites, stay where they were)
  castle: { cell: 9000, p: 0.9, where: 'castle', r: 75 },
};
// small story places (structgen sites.js). Kept out of SPECS until src/lore maps them (lone_house <- homestead,
// burned_farmstead; new lore kinds battlefield, siege_camp, plague_pit); they use the built-in story fallback.
export const STORY_SITES = {
  homestead: { cell: 520, p: 0.9, where: 'land', biomes: ['plains', 'meadow', 'forest', 'birch_forest', 'pine_taiga', 'savanna', 'snowy_tundra', 'dark_forest', 'swamp', 'desert'], r: 22 },
  burned_farmstead: { cell: 2600, p: 0.5, where: 'land', biomes: ['plains', 'meadow', 'forest', 'birch_forest', 'savanna', 'pine_taiga'], r: 22 },
  battlefield: { cell: 3800, p: 0.6, where: 'land', biomes: ['plains', 'meadow', 'savanna', 'snowy_tundra', 'pine_taiga', 'badlands'], r: 38 },
  siege_camp: { cell: 4600, p: 0.5, where: 'land', r: 26 },
  plague_pit: { cell: 3200, p: 0.5, where: 'land', r: 14 },
  // empire seats and outposts (structgen/empire.js, src/empires): rare, huge, living, never near spawn (minDist)
  empire_seat: { cell: 9000, p: 0.95, where: 'land', biomes: ['dark_forest', 'forest', 'plains', 'meadow', 'pine_taiga', 'savanna', 'snowy_tundra', 'birch_forest', 'swamp', 'badlands'], r: 52, minDist: 2500 },
  empire_outpost: { cell: 3600, p: 0.6, where: 'land', r: 18, minDist: 1200 },
};
// remaining classic overworld structures (structgen/classic.js), classic spacing; not spaced against the
// others (classic places them independently), out of SPECS until src/lore maps them
export const CLASSIC_SITES = {
  ocean_ruin: { cell: 320, p: 1, where: 'sea', r: 24 },                                       // 20 chunks
  buried_treasure: { cell: 320, p: 0.35, where: 'beachonly', r: 4 },                            // ~1% of beach chunks
  desert_well: { cell: 1024, p: 0.6, where: 'land', biomes: ['desert'], r: 4 },              // 1 in ~1000 desert chunks
  village: { cell: 448, p: 1, where: 'land', biomes: ['plains', 'meadow', 'desert', 'savanna', 'pine_taiga', 'snowy_tundra', 'forest', 'birch_forest', 'swamp', 'badlands', 'rainforest', 'dark_forest'], r: 60 },   // living villages near everywhere (Leif: "more alive villages"), closer than classic
  dungeon_room: { cell: 48, p: 0.9, where: 'under', r: 6 },                                    // the classic small spawner dungeon
  war_beast: { cell: 448, p: 0.55, where: 'fossil', r: 46 },   // the warlords' summoned beasts, on the surface or entombed
  fossil: { cell: 128, p: 0.25, where: 'fossil', biomes: ['desert', 'swamp', 'badlands'], r: 14 },   // 1 in 64 chunks in desert and swamp
};
// dark-fantasy set pieces (structgen/relics.js): seen from far off, read up close; rare, outside the spawn's clear ground
const FORESTED = ['forest', 'dark_forest', 'pine_taiga', 'birch_forest', 'meadow', 'snowy_tundra', 'plains', 'swamp', 'fir_grove', 'elderwood', 'gloamwood', 'blighted_woods', 'veilwood', 'shadow_vale', 'snowy_taiga', 'old_spruce_taiga', 'windswept_forest', 'riparian_forest'];
export const RELIC_SITES = {
  fallen_colossus: { cell: 1400, p: 0.7, where: 'land', r: RELIC_R.fallen_colossus, minDist: 300 },
  god_bones: { cell: 1200, p: 0.7, where: 'land', r: RELIC_R.god_bones, minDist: 400 },
  black_spire: { cell: 1500, p: 0.65, where: 'land', r: RELIC_R.black_spire, minDist: 500 },
  lone_belfry: { cell: 720, p: 0.7, where: 'land', r: RELIC_R.lone_belfry, minDist: 150 },
  candle_ossuary: { cell: 900, p: 0.6, where: 'land', r: RELIC_R.candle_ossuary, minDist: 150 },
  pilgrim_graves: { cell: 760, p: 0.7, where: 'land', r: RELIC_R.pilgrim_graves, minDist: 120 },
  hollow_god_shrine: { cell: 1100, p: 0.6, where: 'land', r: RELIC_R.hollow_god_shrine, minDist: 300 },
  thorn_crown: { cell: 1600, p: 0.55, where: 'land', r: RELIC_R.thorn_crown, minDist: 400 },
  crag_needles: { cell: 640, p: 0.8, where: 'land', biomes: FORESTED, r: RELIC_R.crag_needles, minDist: 200 },
  chasm_bridge: { cell: 1300, p: 0.6, where: 'land', biomes: FORESTED, r: RELIC_R.chasm_bridge, minDist: 300 },
};
// magical architecture (structgen/arcane.js): flying castles rare and seen from far, the smaller pieces scattered wider
export const ARCANE_SITES = {
  sky_castle: { cell: 2400, p: 0.75, where: 'land', r: ARCANE_R.sky_castle, minDist: 350 },
  levitating_rings: { cell: 1100, p: 0.6, where: 'land', r: ARCANE_R.levitating_rings, minDist: 150 },
  arcane_obelisk: { cell: 950, p: 0.6, where: 'land', r: ARCANE_R.arcane_obelisk, minDist: 120 },
  arcane_portal: { cell: 1050, p: 0.6, where: 'land', r: ARCANE_R.arcane_portal, minDist: 150 },
  gothic_gate: { cell: 1300, p: 0.65, where: 'land', r: ARCANE_R.gothic_gate, minDist: 220 },
  crag_stair: { cell: 1700, p: 0.6, where: 'land', biomes: FORESTED, r: ARCANE_R.crag_stair, minDist: 260 },
};
const ALL_SPECS = Object.assign({}, SPECS, STORY_SITES, CLASSIC_SITES, RELIC_SITES, ARCANE_SITES);
// which biomes each classic kind may stand in comes from the biome table (src/terrain/biomes.js STRUCTURES);
// other kinds keep their own lists, matched through the biome's parent family
const KIND_STRUCT = { village: 'village', raider_camp: 'outpost', tomb: 'desert_temple', jungle_shrine: 'jungle_temple', hermit_hut: 'witch_hut', snow_dome: 'igloo', manor: 'mansion',
  citadel: 'monument', ocean_ruin: 'ocean_ruin', shipwreck: 'shipwreck', buried_treasure: 'buried_treasure', trail_ruin: 'trail_ruins', fossil: 'fossil' };
const biomeOk = (type, list, bn) => { const T = KIND_STRUCT[type] && BIOME_STRUCTURES[KIND_STRUCT[type]]; if (T) return T.includes(bn) || T.includes(parentBiome(bn)); return !list || list.includes(bn) || list.includes(parentBiome(bn)); };
const isOcean = bn => /ocean/.test(bn) || /ocean/.test(parentBiome(bn)), isDeep = bn => /deep/.test(bn) && isOcean(bn), isBeach = bn => /beach|shore/.test(bn) || parentBiome(bn) === 'beach';
// true footprints (radius in blocks of everything a build writes, measured over 120 instances per kind,
// test/structgen.test.mjs keeps them honest); legacy builders fit in r + 6
export const FOOT = { castle: 100, settlement: 70, village_ruin: 70, manor: 72, tower: 40, hall: 40, homestead: 32, burned_farmstead: 32, battlefield: 36, siege_camp: 26, plague_pit: 24, empire_seat: 84, empire_outpost: 48, war_camp: 18, vault: 20, watchtower: 8, waystone: 8 };
const footOf = s => s.foot ?? FOOT[s.kind || s.type] ?? FOOT[s.type] ?? (s.r + 6);
// largest footprint a cell of each type can hold (search pads)
const FOOT_MAX = { settlement: 80, ruin: 40, watchtower: 8, vault: 20, landmark: 285, wayside: 48 };   // ruin / wayside: towers and halls carry a hamlet (settlement.js)   // landmark: a huge castle and its estate
for (const t of Object.keys(ALL_SPECS)) FOOT_MAX[t] = Math.max(FOOT[t] ?? 0, ALL_SPECS[t].r + 6);
// the farthest a plan of each density layer may reach (near(..., reach)): chunks search this far for plans that
// spill past their declared footprint. A small wayside castle carries its estate (castle.js / estate.js: 45 +
// ESTATE_R.small) though its siting foot is 45; a town's lanes run a few blocks past its foot.
// test/structreach.test.mjs keeps every measured plan inside these
export const REACH_MAX = { settlement: FOOT_MAX.settlement + 8, ruin: FOOT_MAX.ruin + 8, watchtower: FOOT_MAX.watchtower + 8, vault: FOOT_MAX.vault + 8, landmark: FOOT_MAX.landmark + 16, wayside: 140 };
// spacing between surface sites (earlier wins); underground kinds (mine, dungeon, sanctum, deep city) are free
export const SPAWN_CLEAR = 40;
// town records relayed from the chunk workers (worker.js plans towns as it generates them; the main thread gets
// only the compact record, never the plan): seed:id -> site.town
const TOWNS = new Map();
export function acceptTownRecord(m) { if (m && m.town) { TOWNS.set(m.seed + ':' + m.id, m.town); if (TOWNS.size > 4000) TOWNS.delete(TOWNS.keys().next().value); } }
export const townRecordOf = (seed, id) => TOWNS.get(seed + ':' + id) || null;
const YARD_CLEAR = 29;   // structgen/yard.js YARD_R (26) and its graded banks
const clearRadius = s => ({ small: 30, medium: 45, large: 62, huge: 100 }[s.size] || 45) + 16;   // the castle's reach plus its glacis (estate.js)
// how rich the ground is in metal (a broad province field, 0..1; copper and iron country): mines cluster in it.
// A proxy until worldgen exposes its ore density (gen.oreRich); deterministic per seed
export function orePotential(seed, x, z) {
  const f = (s, k) => { const xi = Math.floor(x / s), zi = Math.floor(z / s), fx = x / s - xi, fz = z / s - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz), h = (a, b) => hash3(a, k, b, seed + 9311);
    return (h(xi, zi) * (1 - u) + h(xi + 1, zi) * u) * (1 - v) + (h(xi, zi + 1) * (1 - u) + h(xi + 1, zi + 1) * u) * v; };
  return Math.min(1, f(900, 1) * 0.7 + f(260, 2) * 0.45);
}
export const IMPORT_BAND = 48;   // no structure within 48 blocks of an imported world (gen.importDist; plan2d/imported.js)
const SOFT_COLD = { cold: true }, SOFT_WAIT = 30000;   // a spot still cold after 30 s (its spot warm-up lost) is planned here   // findSoft (performance round 5)
const SITE_CACHE = 150000;   // site cells kept (a clear mid-query re-derives cells in another order; keep it rare)
export const SPACING = 6;   // overlap prevention only (Leif: many structures, seen several at once)
const SURFACE = ['settlement', 'landmark', 'village', 'castle', 'empire_seat', 'manor', 'vault', 'watchtower', 'ruin', 'tomb', 'jungle_shrine', 'raider_camp', 'empire_outpost', 'citadel', 'hermit_hut', 'snow_dome', 'shipwreck', 'trail_ruin', 'ruined_gate', 'battlefield', 'siege_camp', 'burned_farmstead', 'plague_pit', ...RELIC_KINDS, ...ARCANE_KINDS, 'homestead', 'wayside'];   // relic set pieces are rare: they win over the dense homesteads and wayside places
const PRIO = Object.fromEntries(SURFACE.map((t, i) => [t, i]));
const cellOf = t => (RARITY[t] && RARITY[t].cell) || ALL_SPECS[t].cell;
const SPEC_TYPES = Object.keys(ALL_SPECS);
Object.assign(FRAG, {
  mine: ['shift 9. the seam ran deeper', 'do not wake the silk'], dungeon: [], tomb: ['step lightly'], jungle_shrine: ['three, then the fourth'],
  hermit_hut: ['the frogs know', 'ask the water'], snow_dome: ['under the floor'], shipwreck: ['bound for ░░ with lamps', 'the light went down with her'],
  citadel: ['the tide keeps it'], manor: ['the house remembers its guests'], raider_camp: ['take the lamps. leave the rest'],
  sanctum: ['the door that waits', 'twelve eyes, and it opens', 'we sealed it from this side'], deep_city: ['quiet.', 'hush', '…they listened…'],
  trail_ruin: ['☼ ◦ ☼'], ruined_gate: ['it burned through'], bastion: ['the gold stayed. we did not'], void_ship: ['it sailed off the edge'],
});
Object.assign(TITLE, { mine: 'Pit sign', dungeon: 'Scratched stone', tomb: 'Tomb stone', jungle_shrine: 'Mossy tablet', hermit_hut: 'Damp note', snow_dome: 'Frosted note',
  shipwreck: 'Logbook page', citadel: 'Drowned tablet', manor: 'Dusty page', raider_camp: 'Torn order', sanctum: 'Keeper stone', deep_city: 'Silent stone',
  trail_ruin: 'Painted shard', ruined_gate: 'Scorched stone', bastion: 'Charred plaque', void_ship: 'Pale shard' });

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
Object.assign(Structures.prototype, {
  // ---------- generic site selection ----------
  _site_spec(type, gx, gz) {
    const S = ALL_SPECS[type], g = this.gen, ti = SPEC_TYPES.indexOf(type) + 11;
    if (this.h(gx, 1, gz, ti * 31) > S.p) return null;
    const m = Math.max(S.r + 30, 80);
    let best = null, bestRough = Infinity;
    for (let k = 0; k < 8; k++) {
      let rough = 0;
      const x = Math.round(gx * S.cell + m + this.h(gx, 2 + k, gz, ti) * (S.cell - 2 * m)), z = Math.round(gz * S.cell + m + this.h(gx, 20 + k, gz, ti) * (S.cell - 2 * m));
      const c = g.col(x, z), bn = g.biomes[c.biome].name;
      if (!biomeOk(type, S.biomes, bn)) continue;
      if (S.minDist && Math.hypot(x, z) < S.minDist) continue;
      if (S.ore && orePotential(this.seed, x, z) < 0.4) continue;   // mines follow the ore country   // empire seats and outposts keep away from spawn
      const dry = c.water < 0 && c.h > SEA + 1;
      if (S.where === 'land') {
        if (!dry || c.river < 5 || c.road || c.mtn > 0.4 || g._slope(x, z, c.h) > (S.flat ? 1 : 2) || this.settlementNear(x, z, S.r + 60)) continue;
        { let wet = false; for (let k = 0; k < 16 && !wet; k++) for (const f of [0.35, 0.7, 1]) { const w = g.col(Math.round(x + Math.cos(k * 0.3927) * S.r * f), Math.round(z + Math.sin(k * 0.3927) * S.r * f)); if (w.water > w.h) { wet = true; break; } } if (wet) continue; }   // nature first: dry footprint only
        if (S.flat) { let mn = 1e9, mx = -1e9; for (const [a, b] of [[-S.r, -S.r], [S.r, -S.r], [-S.r, S.r], [S.r, S.r]]) { const hh = g.col(x + a, z + b).h; mn = Math.min(mn, hh); mx = Math.max(mx, hh); } if (mx - mn > 10) continue; }
      } else if (S.where === 'under') { if (!dry || c.h < SEA + 6) continue; }
      else if (S.where === 'coast') { if (!(isBeach(bn) || (isOcean(bn) && !isDeep(bn) && c.h > SEA - 22))) continue; }
      else if (S.where === 'deep') { if (!isDeep(bn) || c.h > SEA - 26) continue; }
      else if (S.where === 'swamp') { if (c.h < SEA - 3) continue; }
      else if (S.where === 'sea') { if (!isOcean(bn) || c.water <= c.h || c.h < SEA - 40) continue; }
      else if (S.where === 'beachonly') { if (bn !== 'beach' || c.water >= 0) continue; }
      else if (S.where === 'fossil') { if (c.h < SEA + 12) continue; }
      else if (S.where === 'landsea') { if (!dry && !((isOcean(bn) || isBeach(bn)) && c.h > SEA - 20)) continue; if (dry && (c.river < 4 || c.road || g._slope(x, z, c.h) > 3)) continue; }
      else if (S.where === 'castle') { const cs = this._castleSite(x, z, c, bn); if (!cs) continue; if (!best || cs.score > best.score) best = Object.assign(cs, { type, kind: type, id: (gx * 7919 + gz * 104729 + ti * 1299709) | 0, gx, gz, r: S.r, living: this.h(gx, 63, gz, ti) < LIVING.castle }); continue; }
      if (type === 'village' && SITE_RULES.v) { rough = this.siteRough(x, z, c.h); if (rough >= bestRough) continue; }   // the flattest of the cell's spots, never a ravine
      const s = { type, kind: type, x, z, y: c.h, r: S.r, id: (gx * 7919 + gz * 104729 + ti * 1299709) | 0, gx, gz };
      const u = this.h(gx, 61, gz, ti);
      if (type === 'mine') { s.y = Math.min(c.h - 22, 34 + Math.floor(u * 40)); if ((BIOME_STRUCTURES.mesa_mineshaft || ['badlands']).includes(bn)) { s.y = c.h - 9; s.badlands = true; } }   // badlands mines run shallow, out into the canyon walls
      if (type === 'mine') {   // where the ore is (worldgen's oreRichness: the chunk ore draws replayed): the richest metal decides
        let best = null;
        if (g.oreRichness) for (const k of ['copper', 'iron', 'coal']) { const o = g.oreRichness(x, z, k, { r: 1 }); if (o && (!best || o.richness > best.richness)) best = o; }
        if (best && best.richness < 1.05) continue;   // a poor seam: no one dug here
        if (best) { s.ore = best.kind; s.richness = +best.richness.toFixed(2); if (!s.badlands && best.bestY !== undefined && best.bestY !== null) s.y = Math.max(16, Math.min(c.h - 22, best.bestY)); }
        s.living = this.h(gx, 65, gz, ti) < 0.3 + Math.min(0.4, ((best?.richness ?? 1) - 1) * 0.2);   // working mines where the ore is richest
      }
      if (type === 'dungeon') s.y = Math.min(c.h - 14, 14 + Math.floor(u * 60));
      if (type === 'dungeon_room') s.y = Math.min(c.h - 10, 10 + Math.floor(u * 70));
      if (type === 'village') { const lv = this.h(gx, 66, gz, ti) < 0.78; s.kind = lv ? 'settlement' : 'village_ruin'; s.living = lv; s.size = this.h(gx, 67, gz, ti) < 0.35 ? 'hamlet' : 'village'; s.foot = s.size === 'hamlet' ? 56 : 80; s.r = s.foot - 10; s.biome = bn; }   // room for the farms, pens, mine and park at the edge (settlement.js)
      if (type === 'sanctum') s.y = Math.min(c.h - 24, 26 + Math.floor(u * 14));
      if (type === 'deep_city') { s.y = 12 + Math.floor(u * 8); if (c.h < 190 || c.mtn < 0.3) continue; }   // classic: only in the deep dark under mountains
      if (s.y < 8) continue;
      if (type === 'manor') s.living = this.h(gx, 64, gz, ti) < LIVING.manor;
      if (type === 'homestead') s.living = this.h(gx, 64, gz, ti) < LIVING.homestead;
      if (type === 'village' && SITE_RULES.v) { best = s; bestRough = rough; if (rough < 14) break; continue; }
      return s;
    }
    return best;
  },
  // how bad the ground round a village would be (Leif v0.53.59: a village sunk in a forest ravine "is the worst possible
  // location"): walls above, drops below, and sitting lower than the land around. Infinity: not here at all
  siteRough(x, z, h, r = 60, at = (a, b) => this.gen.col(a, b).h) {
    let up = 0, down = 0, mean = 0;
    for (let k = 0; k < 16; k++) for (const f of [0.5, 1]) { const d = at(Math.round(x + Math.cos(k * 0.3927) * r * f), Math.round(z + Math.sin(k * 0.3927) * r * f)) - h; up = Math.max(up, d); down = Math.max(down, -d); mean += d / 32; }
    if (up > 22 || down > 32 || mean > 5) return Infinity;
    return up + down * 0.6 + Math.max(0, mean) * 3;
  },
  // a castle wants high ground that commands its surroundings, dry and not too broken on top
  _castleSite(x, z, c, bn) {
    if (c.water >= 0 || c.h < SEA + 4 || c.h > 250 || ['ocean', 'deep_ocean', 'river', 'beach', 'swamp', 'snowy_peaks', 'mushroom_isles'].includes(bn)) return null;
    if (c.road || c.river < 8 || this.settlementNear(x, z, 140)) return null;
    const g = this.gen;
    let mn = 1e9, mx = -1e9, ring = 0;
    for (const [a, b] of [[-26, -26], [26, -26], [-26, 26], [26, 26], [0, 0], [0, 26], [26, 0], [0, -26], [-26, 0], [-13, -13], [13, 13], [13, -13], [-13, 13]]) { const h = g.col(x + a, z + b).h; mn = Math.min(mn, h); mx = Math.max(mx, h); if (g.col(x + a, z + b).water >= 0) return null; }
    for (let k = 0; k < 24; k++) { const w = g.col(Math.round(x + Math.cos(k * 0.2618) * 40), Math.round(z + Math.sin(k * 0.2618) * 40)); if (w.water > w.h) return null; }
    if (mx - mn > 12) return null;
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; ring += g.col(Math.round(x + Math.cos(a) * 60), Math.round(z + Math.sin(a) * 60)).h; }
    const prom = c.h - ring / 8;
    return { x, z, y: c.h, score: prom * 1.5 - (mx - mn) * 1.5 };
  },
  // Keeper sanctums (stronghold analogue) on the classic rings round the world centre: 3 at 1280-2816
  // blocks, 6 at 4352-5888, 10, 15, 21, 28, 36, then 9 in the eighth ring (128 in all), evenly spread
  // round each ring from a seeded start angle. Thrown void eyes lead to the nearest one.
  sanctums() {
    if (this._sanct) return this._sanct;
    const RINGS = [3, 6, 10, 15, 21, 28, 36, 9], g = this.gen, out = [];
    RINGS.forEach((n, i) => {
      const a0 = this.h(i, 601, 3) * 6.283, lo = 1280 + 3072 * i, hi = 2816 + 3072 * i;
      for (let j = 0; j < n; j++) {
        const a = a0 + j * 6.283 / n, d = lo + this.h(i, 602 + j, 3) * (hi - lo), x = Math.round(Math.cos(a) * d), z = Math.round(Math.sin(a) * d);
        // nature first: shift to the nearest spot where the whole footprint lies under solid ground
        let px = x, pz = z, r = this._sanctumY(px, pz);
        for (let k = 1; r.mn < 25 && k <= 12; k++) { const a2 = k * 2.4, d2 = k * 24; px = x + Math.round(Math.cos(a2) * d2); pz = z + Math.round(Math.sin(a2) * d2); r = this._sanctumY(px, pz); }
        out.push({ type: 'sanctum', kind: 'sanctum', x: px, z: pz, y: r.y, layers: r.layers, r: 44, foot: 50, id: ((i * 100 + j) * 7919 + 5) | 0, ring: i });
      }
    });
    return (this._sanct = out);
  },
  // nearest keeper sanctum (for clues / a pointing item): {x,y,z} or null
  sanctumNear(x, z, cells = 2) {
    let best = null, bd = 1e18;
    for (const s of this.sanctums()) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < bd) { bd = d; best = s; } }
    void cells;
    // portal: the hall's frame centre (sanctum.js builds the twelve frames around X,Z at layer A's floor y)
    return best && { x: best.x, y: best.y, z: best.z, portal: { x: best.x + 0.5, y: best.y + 1, z: best.z + 0.5 } };
  },
  _nearSpecs(out, x0, z0, x1, z1, reach = false) {
    for (const s of this.sanctums()) if (s.x + s.r + 4 >= x0 && s.x - s.r - 4 <= x1 && s.z + s.r + 4 >= z0 && s.z - s.r - 4 <= z1) out.push(s);
    for (const t of SPEC_TYPES) {
      if (t === 'sanctum') continue;   // sanctums sit on the classic rings (sanctums())
      const S = ALL_SPECS[t], spill = Math.max(0, 2 * Math.max(S.r + 30, 80) - S.cell), cap = Math.max(S.r + 16, FOOT_MAX[t] + 8), pad = cap + spill;   // small cells: _site_spec's margin can put a site outside its cell
      for (let gx = Math.floor((x0 - pad) / S.cell); gx <= Math.floor((x1 + pad) / S.cell); gx++) for (let gz = Math.floor((z0 - pad) / S.cell); gz <= Math.floor((z1 + pad) / S.cell); gz++) {
        const s = this._cell(t, gx, gz); if (!s) continue;
        const f = Math.max(s.r + 4, s.foot || 0), hit = g => s.x + g >= x0 && s.x - g <= x1 && s.z + g >= z0 && s.z - g <= z1;
        if (hit(f) || (reach && hit(cap) && hit(this.reachOf(s)))) out.push(s);   // reach: the plan's true extent (near)
      }
    }
  },
  _carveAir(cv, x, y, z, s, wet) { cv.set(x, y, z, wet && y <= SEA ? B.water : 0); },
  _mix(x, y, z, s, a, b, p) { return hash3(x, y, z, this.seed + s.id * 7) < p ? b : a; },

  // mines and dungeons are built by structgen (mine.js, dungeon.js)
  // ---------- sand-buried tomb ----------
  _build_tomb(cv, s) {
    const y = s.y, R = 10;
    if (!cv.touches(s.x - R - 4, s.z - R - 4, s.x + R + 4, s.z + R + 4)) return;
    for (let lv = 0; lv < 6; lv++) {
      const r = R - lv * 2, y0 = y + lv * 3;
      if (r < 0) break;
      cv.box(s.x - r, y0, s.z - r, s.x + r, y0 + 2, s.z + r, (x, yy, z) => (Math.abs(x - s.x) === r || Math.abs(z - s.z) === r) && yy === y0 + 1 && (x + z) % 3 === 0 ? B.carved_sandstone : B.sandstone);
    }
    for (let x = s.x - R; x <= s.x + R; x++) for (let z = s.z - R; z <= s.z + R; z++) cv.footing(x, y, z, B.sandstone, 8);
    // hall and entrance
    cv.box(s.x - 4, y + 1, s.z - 4, s.x + 4, y + 6, s.z + 4, 0);
    cv.box(s.x + 4, y + 1, s.z - 1, s.x + R, y + 3, s.z + 1, 0);
    cv.box(s.x - 4, y, s.z - 4, s.x + 4, y, s.z + 4, (x, yy, z) => (Math.abs(x - s.x) + Math.abs(z - s.z)) % 3 === 0 ? B.painted_tile : B.sandstone);
    cv.set(s.x, y, s.z, B.painted_tile);
    // the hidden chamber below: a pressure tile over buried kegs
    const cy = y - 11;
    cv.box(s.x, cy + 5, s.z, s.x, y - 1, s.z, 0);
    cv.box(s.x - 4, cy - 1, s.z - 4, s.x + 4, cy + 4, s.z + 4, (x, yy, z) => Math.abs(x - s.x) === 4 || Math.abs(z - s.z) === 4 || yy === cy - 1 || yy === cy + 4 ? B.sandstone : 0);
    cv.box(s.x - 1, cy - 2, s.z - 1, s.x + 1, cy - 2, s.z + 1, B.blastkeg);
    cv.set(s.x, cy, s.z, B.pressure_tile);
    for (const [a, b] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) cv.set(s.x + a, cy, s.z + b, B.chest);
    // drifted sand
    const to = y + 2 + Math.floor(this.h(s.id, 3, 3) * 3);
    for (let x = s.x - R - 3; x <= s.x + R + 3; x++) for (let z = s.z - R - 3; z <= s.z + R + 3; z++) {
      if (!cv.in(x, z)) continue;
      const d = Math.max(Math.abs(x - s.x), Math.abs(z - s.z)); if (d < 5) continue;
      for (let yy = this.gen.col(x, z).h + 1; yy <= to - Math.max(0, d - R); yy++) if (cv.get(x, yy, z) === 0 && !(Math.abs(z - s.z) <= 1 && x > s.x)) cv.set(x, yy, z, B.sand);
    }
    if (this.h(s.id, 95, 4) < 0.75) for (let yy = y - 2; yy <= y + 9; yy++) evilScatter(cv, s.x, s.z, R, yy, this.seed + s.id, 0.6);   // haunted: bone heaps, webs, blood, soul fire
  },

  // ---------- overgrown jungle shrine ----------
  _build_jungle_shrine(cv, s) {
    const y = s.y, hx = 5, hz = 6;
    if (!cv.touches(s.x - hx - 2, s.z - hz - 2, s.x + hx + 2, s.z + hz + 2)) return;
    const M = (x, yy, z) => this._mix(x, yy, z, s, B.cobblestone, B.mossy_cobblestone, 0.55);
    for (let x = s.x - hx; x <= s.x + hx; x++) for (let z = s.z - hz; z <= s.z + hz; z++) cv.footing(x, y, z, B.mossy_cobblestone, 8);
    cv.box(s.x - hx, y, s.z - hz, s.x + hx, y + 9, s.z + hz, (x, yy, z) => {
      const e = Math.abs(x - s.x) === hx || Math.abs(z - s.z) === hz, fl = yy === y || yy === y + 5 || yy === y + 9;
      if (yy === y + 9 && (Math.abs(x - s.x) > hx - 1 || Math.abs(z - s.z) > hz - 1)) return 0;
      return e || fl ? M(x, yy, z) : 0;
    });
    cv.box(s.x - 1, y + 1, s.z + hz, s.x + 1, y + 3, s.z + hz, 0);                 // door
    cv.set(s.x - 2, y + 5, s.z - 2, 0); cv.set(s.x - 2, y + 4, s.z - 3, 0);
    for (let k = 1; k <= 4; k++) cv.set(s.x - 2, y + k, s.z - 2 - (k < 4 ? 0 : 1), B.ladder);
    // three levers on the back wall; the fourth thing is behind it
    for (const o of [-2, 0, 2]) cv.set(s.x + o, y + 2, s.z - hz + 1, B.stone_lever);
    cv.box(s.x - 1, y - 4, s.z - hz + 1, s.x + 1, y - 1, s.z - hz + 3, (x, yy, z) => yy === y - 4 ? B.mossy_cobblestone : 0);
    cv.set(s.x, y - 3, s.z - hz + 2, B.chest);
    cv.set(s.x + 3, y + 6, s.z + 3, B.chest);
    this._tablet(cv, s.x - 3, y + 6, s.z - 4, s, 0.5);
    for (let x = s.x - hx - 1; x <= s.x + hx + 1; x++) for (let z = s.z - hz - 1; z <= s.z + hz + 1; z++) if ((Math.abs(x - s.x) === hx + 1 || Math.abs(z - s.z) === hz + 1) && this._decay(x, 7, z, s, 0.35)) this._vines(cv, x, y + 8, z, 3 + (this.h(x, 1, z) * 5 | 0));
  },

  // ---------- swamp hermit hut on stilts ----------
  _build_hermit_hut(cv, s) {
    const fy = Math.max(SEA, s.y) + 3;
    if (!cv.touches(s.x - 4, s.z - 4, s.x + 4, s.z + 4)) return;
    for (const [a, b] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) for (let yy = s.y - 2; yy < fy; yy++) cv.set(s.x + a, yy, s.z + b, B.oak_log);
    cv.box(s.x - 3, fy, s.z - 3, s.x + 3, fy + 4, s.z + 3, (x, yy, z) => {
      const e = Math.abs(x - s.x) === 3 || Math.abs(z - s.z) === 3;
      if (yy === fy) return B.pine_planks; if (yy === fy + 4) return B.oak_planks;
      return e ? (yy === fy + 2 && (x === s.x || z === s.z) ? B.glass_pane : B.pine_planks) : 0;
    });
    cv.set(s.x, fy + 1, s.z + 3, 90); cv.set(s.x, fy + 2, s.z + 3, 91);
    cv.box(s.x - 1, fy, s.z + 4, s.x + 1, fy, s.z + 5, B.pine_planks);
    cv.set(s.x - 2, fy + 1, s.z - 2, B.chest); cv.set(s.x + 2, fy + 1, s.z - 2, B.crafting_table);
    cv.set(s.x + 2, fy + 1, s.z + 1, B.brown_mushroom); cv.set(s.x, fy + 3, s.z, B.old_lantern);
    this._tablet(cv, s.x - 2, fy + 1, s.z + 1, s, 0.4, B.reading_stand);
  },

  // ---------- snow dome hut with a hidden basement ----------
  _build_snow_dome(cv, s) {
    const y = s.y;
    if (!cv.touches(s.x - 5, s.z - 5, s.x + 5, s.z + 8)) return;
    for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) for (let dy = 0; dy <= 4; dy++) {
      const d = Math.hypot(dx, dz, dy * 1.1);
      if (d > 4.5) continue;
      cv.set(s.x + dx, y + 1 + dy, s.z + dz, d > 3.5 ? B.snow_block : 0);
    }
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) { cv.set(s.x + dx, y, s.z + dz, B.snow_block); cv.footing(s.x + dx, y, s.z + dz, B.snow_block, 6); }
    cv.box(s.x - 1, y + 1, s.z + 3, s.x + 1, y + 3, s.z + 6, (x, yy, z) => Math.abs(x - s.x) === 1 || yy === y + 3 ? B.snow_block : 0);
    cv.box(s.x - 1, y, s.z + 3, s.x + 1, y, s.z + 6, B.snow_block);
    cv.set(s.x - 2, y + 1, s.z - 1, BED[0][0]); cv.set(s.x - 2, y + 1, s.z, BED[1][0]); cv.set(s.x + 2, y + 1, s.z - 1, B.kiln); cv.set(s.x + 2, y + 1, s.z + 1, B.crafting_table); cv.set(s.x - 2, y + 1, s.z + 1, B.torch);
    if (this.h(s.id, 9, 9) < 0.45) {
      const by = y - 9;
      cv.set(s.x, y, s.z, B.canvas);
      for (let yy = by + 1; yy < y; yy++) { cv.set(s.x, yy, s.z, 0); cv.set(s.x, yy, s.z - 1, B.ladder); }
      cv.box(s.x - 4, by - 1, s.z - 3, s.x + 4, by + 3, s.z + 3, (x, yy, z) => Math.abs(x - s.x) === 4 || Math.abs(z - s.z) === 3 || yy === by - 1 || yy === by + 3 ? B.stone_bricks : 0);
      cv.box(s.x + 2, by, s.z - 2, s.x + 3, by + 2, s.z + 2, (x, yy, z) => x === s.x + 2 ? B.glass_pane : 0);
      cv.set(s.x - 3, by, s.z - 2, B.chest); cv.set(s.x - 3, by, s.z + 2, B.bookshelf); cv.set(s.x - 2, by + 2, s.z, B.old_lantern);
      this._tablet(cv, s.x - 3, by, s.z, s, 0.6, B.reading_stand);
    }
  },

  // ---------- shipwreck ----------
  _build_shipwreck(cv, s) {
    const along = s.id & 1, half = 9, y = s.y;
    if (!cv.touches(s.x - 12, s.z - 12, s.x + 12, s.z + 12)) return;
    const broken = this.h(s.id, 3, 1) < 0.4, P = s.id & 2 ? B.oak_planks : B.pine_planks, L = s.id & 2 ? B.oak_log : B.pine_log;
    const W = (x, yy, z, b) => cv.set(along ? z : x, yy, along ? x : z, b);
    const cx = along ? s.z : s.x, cz = along ? s.x : s.z;
    for (let t = -half; t <= half; t++) {
      if (broken && t > 4) continue;
      const w = 2 - (Math.abs(t) > 6 ? 1 : 0) - (Math.abs(t) > 8 ? 1 : 0), tilt = Math.round(t * 0.08);
      for (let o = -w - 1; o <= w + 1; o++) for (let k = 0; k <= 6; k++) {
        const x = cx + t, z = cz + o, yy = y + k + tilt;
        let b = -1;
        const side = Math.abs(o) === w + 1;
        if (k === 0 && !side) b = P;
        else if (side && k >= 1 && k <= 3) b = this._decay(x, yy, z, s, 0.2) ? -2 : P;
        else if (k === 3 && !side && !this._decay(x, yy, z, s, 0.45)) b = P;
        else if (t >= 6 && k >= 4 && k <= 6 && (side || Math.abs(t) === half || k === 6)) b = P;
        else if (!side && k >= 1 && k <= 5) b = -2;
        if (b === -2) { W(x, yy, z, yy <= SEA ? B.water : 0); continue; }
        if (b >= 0) W(x, yy, z, b);
      }
    }
    for (const [t, h] of [[-3, 8], [3, broken ? 3 : 10]]) for (let k = 1; k <= h; k++) W(cx + t, y + k, cz, L);
    W(cx + 7, y + 4, cz, B.chest); W(cx - 6, y + 1, cz, B.chest);
    this._tablet(cv, along ? cz + 1 : cx + 7, y + 4, along ? cx + 7 : cz + 1, s, 0.3, B.reading_stand);
  },

  // ---------- drowned citadel ----------
  _build_citadel(cv, s) {
    const y = s.y, R = 16;
    if (!cv.touches(s.x - R - 2, s.z - R - 2, s.x + R + 2, s.z + R + 2)) return;
    const T = (x, yy, z) => { const r = hash3(x, yy, z, this.seed + s.id); return r < 0.5 ? B.tidestone_bricks : r < 0.8 ? B.tidestone : B.dark_tidestone; };
    const wet = (yy) => yy <= SEA ? B.water : 0;
    // outer ring wall with gates
    for (let x = s.x - R; x <= s.x + R; x++) for (let z = s.z - R; z <= s.z + R; z++) {
      if (!cv.in(x, z)) continue;
      const e = Math.max(Math.abs(x - s.x), Math.abs(z - s.z));
      cv.set(x, y, z, T(x, y, z)); cv.footing(x, y, z, B.tidestone, 10);
      if (e === R) for (let k = 1; k <= 7; k++) cv.set(x, y + k, z, (Math.abs(x - s.x) <= 1 || Math.abs(z - s.z) <= 1) && k <= 4 ? wet(y + k) : this._decay(x, k, z, s, 0.15) ? wet(y + k) : T(x, y + k, z));
      if (e === R && Math.abs(x - s.x) === R && Math.abs(z - s.z) === R) for (let k = 8; k <= 10; k++) cv.set(x, y + k, z, k === 10 ? B.tide_lantern : B.tidestone_bricks);
    }
    // stepped keep, hollow
    for (let tier = 0; tier < 3; tier++) {
      const r = 8 - tier * 2, y0 = y + 1 + tier * 6;
      for (let x = s.x - r; x <= s.x + r; x++) for (let z = s.z - r; z <= s.z + r; z++) for (let k = 0; k < 6; k++) {
        const e = Math.abs(x - s.x) === r || Math.abs(z - s.z) === r, fl = k === 5;
        const door = Math.abs(x - s.x) <= 1 && k >= 1 && k <= 3 && Math.abs(z - s.z) === r;
        cv.set(x, y0 + k, z, (e || fl) && !door ? T(x, y0 + k, z) : wet(y0 + k));
      }
      for (const [a, b] of [[-r, -r], [r, -r], [-r, r], [r, r]]) cv.set(s.x + a, y0 + 6, s.z + b, B.tide_lantern);
      cv.set(s.x + r - 2, y0, s.z - r + 2, B.spawner_cage);
    }
    cv.box(s.x - 1, y + 1, s.z - 1, s.x + 1, y + 2, s.z + 1, (x, yy, z) => (x + z + yy) % 2 ? B.gold_block : B.dark_tidestone);
    cv.set(s.x - 5, y + 1, s.z + 5, B.chest); cv.set(s.x + 3, y + 7, s.z - 3, B.chest);
    this._tablet(cv, s.x + 5, y + 1, s.z + 5, s, 0.3);
  },

  // manors are built by structgen (manor.js)
  // ---------- raider camp ----------
  _build_raider_camp(cv, s) {
    const y = s.y, H = 18;
    if (!cv.touches(s.x - 15, s.z - 15, s.x + 15, s.z + 15)) return;
    for (let x = s.x - 3; x <= s.x + 3; x++) for (let z = s.z - 3; z <= s.z + 3; z++) {
      const corner = Math.abs(x - s.x) === 3 && Math.abs(z - s.z) === 3, e = Math.abs(x - s.x) === 3 || Math.abs(z - s.z) === 3;
      cv.footing(x, y + 1, z, B.cobblestone, 8);
      for (let k = 1; k <= H; k++) {
        let b = 0;
        if (corner) b = B.duskwood_log;
        else if (k % 6 === 0) b = B.duskwood_planks;
        else if (e && k % 6 >= 4) b = B.duskwood_planks;
        cv.set(x, y + k, z, b);
      }
    }
    for (let x = s.x - 4; x <= s.x + 4; x++) for (let z = s.z - 4; z <= s.z + 4; z++) { cv.set(x, y + H, z, B.duskwood_planks); if (Math.abs(x - s.x) === 4 || Math.abs(z - s.z) === 4) cv.set(x, y + H + 1, z, B.oak_fence); }
    for (let k = 1; k <= H; k++) { cv.set(s.x - 2, y + k, s.z - 2, B.ladder); }
    cv.set(s.x + 2, y + H + 1, s.z + 2, B.chest); cv.set(s.x, y + H + 1, s.z, B.old_lantern);
    // tents
    const nt = 2 + (s.id & 1);
    for (let t = 0; t < nt; t++) {
      const a = t / nt * 6.283 + (s.id & 7), tx = Math.round(s.x + Math.cos(a) * 10), tz = Math.round(s.z + Math.sin(a) * 10), ty = this.gen.col(tx, tz).h;
      if (!cv.touches(tx - 3, tz - 3, tx + 3, tz + 3)) continue;
      for (let o = -2; o <= 2; o++) for (let l = -2; l <= 2; l++) {
        const k = 2 - Math.abs(o);
        cv.set(tx + o, ty + 1 + k, tz + l, (l + t) % 2 ? B.red_wool : B.canvas);
        for (let kk = 1; kk <= k; kk++) if (Math.abs(l) < 2) cv.set(tx + o, ty + kk, tz + l, 0);
      }
    }
    // a cage and a fire
    const cx = s.x + 6, cz = s.z - 6, cy = this.gen.col(cx, cz).h;
    if (cv.touches(cx - 2, cz - 2, cx + 2, cz + 2)) {
      cv.box(cx - 1, cy + 1, cz - 1, cx + 1, cy + 3, cz + 1, (x, yy, z) => yy === cy + 3 ? B.oak_planks : (x === cx && z === cz) ? 0 : B.glass_pane);
    }
    const fx = s.x - 6, fz = s.z + 5, fyy = this.gen.col(fx, fz).h;
    cv.set(fx, fyy, fz, B.cobblestone); cv.set(fx, fyy + 1, fz, B.torch);
    for (let yy = y - 1; yy <= y + 6; yy++) evilScatter(cv, s.x, s.z, 13, yy, this.seed + s.id, 0.8);   // the dark leaves its marks: bones, webs, blood, chains
  },

  // ---------- keeper sanctum (deep, few per world) ----------
  _build_sanctum(cv, s) {
    if (s.layers === undefined) { const r = this._sanctumY(s.x, s.z); s.y = r.y; s.layers = r.layers; }
    buildSanctum(cv, s, { B, hash3, seed: this.seed, bed: BED, chest: (c, x, y, z, p) => this._chest(c, x, y, z, s, p), tablet: (c, x, y, z, p) => this._tablet(c, x, y, z, s, p), ground: (x, z) => this.gen.col(x, z).h, wet: (x, z) => { const c = this.gen.col(x, z); return c.water > c.h || c.river < 2; } });
  },
  // a sanctum sits wholly below the lowest ground (sea floor included) of its 88-block footprint, so never flooded
  _sanctumY(x, z) {
    const g = this.gen; let mn = 1e9;
    for (let a = -40; a <= 40; a += 10) for (let b = -40; b <= 40; b += 10) mn = Math.min(mn, g.col(x + a, z + b).h);
    const top = mn - 17, layers = top >= 20 ? 2 : 1;
    return { y: Math.max(layers > 1 ? 18 : 8, Math.min(top, 54)), layers, mn };
  },
  _deepPlan(s) {
    if (s.plan) return s.plan;
    const r = mulberry((hash3(s.id, 4414, 0, this.seed) * 4294967296) >>> 0), bl = [];
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      if (Math.abs(i) <= 1 && Math.abs(j) <= 1) continue;
      const bx = s.x + i * 14 + Math.round((r() - 0.5) * 4), bz = s.z + j * 14 + Math.round((r() - 0.5) * 4);
      if (Math.hypot(bx - s.x, bz - s.z) > 44 || r() < 0.25) { r(); r(); r(); continue; }
      bl.push({ x: bx, z: bz, hx: 3 + Math.floor(r() * 2), hz: 3 + Math.floor(r() * 2), h: 4 + Math.floor(r() * 9), chest: r() < 0.3, cage: r() < 0.18 });
    }
    return (s.plan = { bl });
  },
  _build_deep_city(cv, s) {
    const y = s.y, R = 56, RY = 24, g = this.gen;
    if (!cv.touches(s.x - R, s.z - R, s.x + R, s.z + R)) return;
    const P = this._deepPlan(s);
    for (let x = cv.ox; x < cv.ox + 16; x++) for (let z = cv.oz; z < cv.oz + 16; z++) {
      const q = ((x - s.x) ** 2 + (z - s.z) ** 2) / (R * R);
      if (q >= 1) continue;
      const top = Math.min(y + Math.floor(RY * Math.sqrt(1 - q)), g.col(x, z).h - 10);
      for (let yy = y; yy <= top; yy++) cv.set(x, yy, z, 0);
      const vein = hash3(x >> 1, 3, z >> 1, this.seed + s.id) < 0.12 || hash3(x, 4, z, this.seed) < 0.04;
      cv.set(x, y - 1, z, vein ? B.hush_vein : q < 0.8 ? (((x - s.x) % 14 + 14) % 14 < 3 || ((z - s.z) % 14 + 14) % 14 < 3 ? B.polished_duskstone : B.duskstone_bricks) : B.duskstone);
      for (let yy = y - 6; yy < y - 1; yy++) { const b = cv.get(x, yy, z); if (b === 0 || b === B.water || b === B.lava) cv.set(x, yy, z, B.duskstone); }
      if (hash3(x, 5, z, this.seed + s.id) < 0.006) cv.set(x, y, z, B.hush_bloom);
    }
    for (const b of P.bl) {
      if (!cv.touches(b.x - b.hx, b.z - b.hz, b.x + b.hx, b.z + b.hz)) continue;
      for (let x = b.x - b.hx; x <= b.x + b.hx; x++) for (let z = b.z - b.hz; z <= b.z + b.hz; z++) {
        const e = Math.abs(x - b.x) === b.hx || Math.abs(z - b.z) === b.hz;
        const wh = e ? b.h - Math.floor(hash3(x, 1, z, this.seed + s.id) * b.h * 0.6) : 0;
        for (let k = 0; k < b.h; k++) {
          let v = 0;
          if (e && k < wh && !(Math.abs(x - b.x) <= 0 && k < 3)) v = hash3(x, y + k, z, this.seed + 2) < 0.1 ? B.hush_vein : B.duskstone_bricks;
          if (k === b.h - 1 && !e && !this._decay(x, k, z, s, 0.5)) v = B.polished_duskstone;
          cv.set(x, y + k, z, v);
        }
      }
      if (b.chest) cv.set(b.x + 1, y, b.z + 1, B.chest);
      if (b.cage) cv.set(b.x - 1, y, b.z - 1, B.spawner_cage);
    }
    // the hollow gate at the centre
    if (cv.touches(s.x - 11, s.z - 3, s.x + 11, s.z + 3)) {
      for (let x = s.x - 10; x <= s.x + 10; x++) for (let k = 0; k <= 16; k++) for (let z = s.z - 2; z <= s.z + 2; z++) {
        const inner = Math.abs(x - s.x) <= 7 && k <= 13;
        if (inner) continue;
        cv.set(x, y + k, z, (Math.abs(x - s.x) === 8 || k === 14) && Math.abs(z - s.z) <= 1 ? B.hush_vein : B.polished_duskstone);
      }
      cv.set(s.x, y, s.z + 4, B.chest); cv.set(s.x, y, s.z - 4, B.chest);
      this._tablet(cv, s.x + 4, y, s.z + 4, s, 0.5);
    }
  },

  // ---------- buried trail ruins ----------
  _build_trail_ruin(cv, s) {
    const y0 = s.y - 7;
    if (!cv.touches(s.x - 11, s.z - 11, s.x + 11, s.z + 11)) return;
    const loose = s.id & 1 ? B.loose_gravel : B.loose_sand;
    const rooms = [[0, 0, 4, 3], [7, 2, 3, 3], [-6, -4, 3, 3], [1, -7, 3, 2]];
    for (const [ox, oz, hx, hz] of rooms) {
      const cx = s.x + ox, cz = s.z + oz;
      for (let x = cx - hx; x <= cx + hx; x++) for (let z = cz - hz; z <= cz + hz; z++) {
        if (!cv.in(x, z)) continue;
        const e = Math.abs(x - cx) === hx || Math.abs(z - cz) === hz, top = this.gen.col(x, z).h;
        cv.set(x, y0, z, (x + z) % 3 === 0 ? B.painted_tile : B.fired_clay);
        const wh = 4 + Math.floor(hash3(x, 2, z, this.seed + s.id) * 4);
        for (let yy = y0 + 1; yy < top; yy++) cv.set(x, yy, z, e && yy <= y0 + wh ? (hash3(x, yy, z, this.seed) < 0.5 ? B.mud_bricks : B.fired_clay) : hash3(x, yy, z, this.seed + 6) < 0.6 ? loose : B.dirt);
        if (!e && hash3(x, 8, z, this.seed + s.id) < 0.06) cv.set(x, y0 + 1, z, B.painted_urn);
      }
    }
    // the only hint at the surface: a stub of old wall
    for (let k = 0; k <= 1; k++) cv.set(s.x + 4, this.gen.col(s.x + 4, s.z).h + 1 + k, s.z, k ? B.fired_clay : B.mud_bricks);
  },

  // ---------- ruined gate fragment ----------
  _build_ruined_gate(cv, s) {
    const y = s.y, ax = s.id & 1;
    if (!cv.touches(s.x - 6, s.z - 6, s.x + 6, s.z + 6)) return;
    for (let dx = -5; dx <= 5; dx++) for (let dz = -5; dz <= 5; dz++) {
      const x = s.x + dx, z = s.z + dz;
      if (!cv.in(x, z) || Math.hypot(dx, dz) > 4.5 + hash3(x, 1, z, this.seed) * 1.5) continue;
      const t = this.gen.col(x, z).h, r = hash3(x, 2, z, this.seed + s.id);
      cv.set(x, t, z, r < 0.45 ? B.cinderstone : r < 0.55 ? B.magma_rock : r < 0.7 ? B.gravel : cv.get(x, t, z));
    }
    for (let a = -1; a <= 2; a++) for (let k = 0; k <= 4; k++) {
      const edge = a === -1 || a === 2 || k === 0 || k === 4;
      if (!edge) continue;
      if (this._decay(a, k, 0, s, 0.35)) continue;
      cv.set(ax ? s.x : s.x + a, y + 1 + k, ax ? s.z + a : s.z, this._decay(a, k, 1, s, 0.15) ? B.magma_rock : B.obsidian);
    }
    for (let k = 0; k < 3; k++) if (!this._decay(k, 9, 9, s, 0.4)) cv.set(s.x + 3 + k, this.gen.col(s.x + 3 + k, s.z + 2).h + 1, s.z + 2, B.obsidian);
    this._chest(cv, s.x - 2, y + 1, s.z - 2, s, 0.6);
  },

  // ---------- ember realm: a ruined gate on a bridge deck ----------
  _build_ember_gate(cv, s) {
    const y = s.y;
    if (!cv.touches(s.x - 9, s.z - 9, s.x + 9, s.z + 9)) return;
    const ax = s.alongX;   // the bridge runs along x: the frame stands across it
    for (let a = -1; a <= 2; a++) for (let k = 0; k <= 4; k++) {
      if (!(a === -1 || a === 2 || k === 0 || k === 4) || this._decay(a, k, 3, s, 0.3)) continue;
      const x = ax ? s.x : s.x + a, z = ax ? s.z + a : s.z;
      cv.set(x, y + k, z, this._decay(a, k, 4, s, 0.25) ? (B.weeping_obsidian ?? B.obsidian) : B.obsidian);
    }
    for (let dx = -5; dx <= 5; dx++) for (let dz = -5; dz <= 5; dz++) { const x = s.x + dx, z = s.z + dz, r = hash3(x, 1, z, this.seed + s.id); if (Math.hypot(dx, dz) < 5 && cv.get(x, 58, z) === B.ember_bricks && r < 0.5) cv.set(x, 58, z, r < 0.35 ? B.cinderstone : B.magma_rock); }
    const kx = s.x + (ax ? 2 : 0), kz = s.z + (ax ? 0 : 2);
    if (this.h(s.id, 92, 1) < 0.8) cv.set(kx, y, kz, B.chest);
  },
  // ---------- ember realm: bastion ruin ----------
  _build_bastion(cv, s) {
    const R = 15, y = s.y, H = 34;
    if (!cv.touches(s.x - R, s.z - R, s.x + R, s.z + R)) return;
    const A = (x, yy, z) => { const r = hash3(x, yy, z, this.seed + s.id); return r < 0.25 ? B.cracked_ashen_bricks : r < 0.3 ? B.gilded_ashen_bricks : B.ashen_bricks; };
    for (let x = s.x - R; x <= s.x + R; x++) for (let z = s.z - R; z <= s.z + R; z++) {
      if (!cv.in(x, z)) continue;
      const e = Math.max(Math.abs(x - s.x), Math.abs(z - s.z));
      const wallTop = e === R ? H - Math.floor(hash3(x, 0, z, this.seed + s.id) * 8) : 0;
      for (let k = 0; k <= H + 1; k++) {
        let b = 0;
        if (k === 0) b = A(x, y, z);
        else if (e === R && k <= wallTop) b = (k % 9 === 4 && (Math.abs(x - s.x) <= 1 || Math.abs(z - s.z) <= 1)) ? 0 : A(x, y + k, z);
        else if (e === R && k === wallTop + 1 && (x + z) % 2 === 0) b = A(x, y + k, z);
        else if (k === 16 && (Math.abs(x - s.x) <= 1 || Math.abs(z - s.z) <= 1) && !this._decay(x, k, z, s, 0.15)) b = A(x, y + k, z);
        cv.set(x, y + k, z, b);
      }
      if ((e === R && (x - s.x) % 6 === 0 && (z - s.z) % 6 === 0) || e === R && Math.abs(x - s.x) === R && Math.abs(z - s.z) === R) for (let yy = 28; yy < y; yy++) cv.set(x, yy, z, B.ashen_bricks);
    }
    // treasure room
    cv.box(s.x - 4, y, s.z - 4, s.x + 4, y + 6, s.z + 4, (x, yy, z) => Math.abs(x - s.x) === 4 || Math.abs(z - s.z) === 4 || yy === y + 6 ? (Math.abs(x - s.x) <= 1 && yy <= y + 3 && z === s.z + 4 ? 0 : A(x, yy, z)) : yy === y ? B.gilded_ashen_bricks : 0);
    cv.box(s.x - 1, y + 1, s.z - 1, s.x + 1, y + 1, s.z - 1, B.gold_block);
    cv.set(s.x - 3, y + 1, s.z + 3, B.chest); cv.set(s.x + 3, y + 1, s.z + 3, B.chest); cv.set(s.x, y + 5, s.z, B.ember_lantern);
    cv.set(s.x + 8, y + 1, s.z - 8, B.spawner_cage); cv.set(s.x - 8, y + 17, s.z + 8, B.spawner_cage);
    this._tablet(cv, s.x, y + 1, s.z + 2, s, 0.3);
  },

  // ---------- void isles: floating ship ----------
  _build_void_ship(cv, s) {
    const y = s.y, half = 12;
    if (!cv.touches(s.x - 14, s.z - 6, s.x + 14, s.z + 6)) return;
    for (let t = -half; t <= half; t++) {
      const w = t > 8 ? 1 : t < -9 ? 2 : 3, keel = Math.abs(t) > 9 ? 1 : 0;
      for (let o = -w; o <= w; o++) for (let k = 0; k <= 4; k++) {
        const x = s.x + t, z = s.z + o, side = Math.abs(o) === w, bot = k === 0;
        let b = -1;
        if (bot && Math.abs(o) <= w - 1 + keel) b = B.pale_bricks;
        else if (side && k <= 2) b = this._decay(x, k, z, s, 0.08) ? -1 : B.pale_bricks;
        else if (k === 2 && !side) b = B.veil_log === undefined ? B.pale_bricks : B.cracked_pale_bricks;
        else if (k <= 1 && !side) b = 0;
        if (b >= 0) cv.set(x, y + k, z, b);
      }
      if (Math.abs(t) <= 3) for (let o = -1; o <= 1; o++) cv.set(s.x + t, y - 1, s.z + o, B.pale_bricks);
    }
    for (let k = 3; k <= 14; k++) cv.set(s.x, y + k, s.z, B.veil_log);
    for (let k = 6; k <= 12; k++) for (let o = -3; o <= 3; o++) if (Math.abs(o) <= 3 - ((k - 6) >> 2)) cv.set(s.x + 1, y + k, s.z + o, B.purple_wool);
    cv.set(s.x + half, y + 3, s.z, B.void_crystal);
    cv.set(s.x - 10, y + 1, s.z, B.chest); cv.set(s.x - 9, y + 3, s.z, B.old_lantern);
    this._tablet(cv, s.x - 10, y + 1, s.z + 1, s, 0.4);
  },
});
