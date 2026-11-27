// Orientable blocks: blocks with a distinct `front` tile (kilns, ovens, benches, chests, lanterns...)
// and asymmetric box-shaped workstations get facing variants, so the important face can look at the
// player who placed it. The base id faces +z (old saves keep rendering exactly as before); the
// variants are extra block ids registered deterministically on the main thread and in every worker
// (same call point: after all block/mod registration, before tables / atlas).
//
// dir: 0 +z (base), 1 -z, 2 +x, 3 -x, 4 +y (up), 5 -y (down); up/down only for SIX_WAY blocks.
// A variant def is a copy of the base def (same name, ui, drop, display) with:
//   ftiles: [tile +x, -x, +y, -y, +z, -z]   per-face tiles (mesher reads these when present)
//   frot:   quarter turns of the top/bottom textures
//   boxes / collide rotated around the block centre (box-shaped blocks)
//   orientBase, facing
// Ids: a compact dedicated range ORIENT_FIRST..ORIENT_LAST (20000-27999), allocated in sorted base-id
// order (registration is deterministic, so every thread and the importer agree); bases registered
// later (mods) are appended. 4000-19999 is free again for new blocks.
// Older saves used OLD_FIRST + base*6 + dir - 1 (4000+): migrateOldId / migrateSection map those.
import { BLOCKS, ITEMS } from './blocks.js';

export const ORIENT_FIRST = 20000, ORIENT_LAST = 27999;
export const OLD_FIRST = 4000, OLD_LAST = 4000 + 6 * 4096 - 1;
let nextId = ORIENT_FIRST;
export const DIRS = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
// face index (mesher FACES order +x, -x, +y, -y, +z, -z) that carries the front for each dir
const FRONT_FACE = [4, 5, 0, 1, 2, 3];
const BOX_ORIENT = /^(anvil|grindstone|lectern|stonecutter|loom|cartography_table|fletching_table|smithing_table|barrel)$/;
const SIX_WAY = /barrel|ram_block|watcher_block|thrower|dispenser|dropper|observer/;
const NEVER = /door|stairs|slab|trapdoor|fence|wall|pane|bed|sign/;
// pillars (logs, bark-less hewn logs, quartz and violet pillars, basalt, bone, hay, cane bundles): the end tile follows
// the axis of the face clicked. dir 0 (base) stands upright, dir 1 lies along z, dir 2 along x (parity package).
const PILLAR = /(_log|_stem|_hyphae|pillar|basalt|bone_block|hay_bale|hay_block|cane_bundle|seaweed_bale)$/;
export const isPillar = (d) => !!d && d.shape === 'cube' && !!d.tiles && d.tiles.top !== d.tiles.side && (d.pillar === true || (d.pillar !== false && PILLAR.test(d.name)));

const baseOfId = new Map(), facingOfId = new Map(), variants = new Map();   // variants: base -> [ids by dir]

export function isOrientable(d) {
  if (!d || !d.isBlock || d.orientBase !== undefined || d.stairs || d.door || NEVER.test(d.name)) return false;
  if (d.orient === false) return false;
  if (d.orient) return true;
  if (isPillar(d)) return true;
  if (d.shape === 'cube' && d.tiles && d.tiles.front !== d.tiles.side) return true;
  if (d.shape === 'boxes' && (BOX_ORIENT.test(d.name) || (d.tiles && d.tiles.front !== d.tiles.side))) return true;
  return false;
}
export const isSixWay = (d) => !!d && (d.orient === 6 || (d.shape === 'cube' && SIX_WAY.test(d.name)));

// rotate a box [x0,y0,z0,x1,y1,z1] (1/16 units) so that its +z side ends up facing dir (0..3)
export function rotateBox(b, dir) {
  if (!dir) return b.slice();
  const pts = [[b[0], b[2]], [b[3], b[5]]].map(([x, z]) =>
    dir === 1 ? [16 - x, 16 - z] : dir === 2 ? [z, 16 - x] : [16 - z, x]);
  return [Math.min(pts[0][0], pts[1][0]), b[1], Math.min(pts[0][1], pts[1][1]), Math.max(pts[0][0], pts[1][0]), b[4], Math.max(pts[0][1], pts[1][1])];
}

function variantDef(base, id, dir) {
  const t = base.tiles, side = t.side, front = t.front;
  if (isPillar(base)) {   // dir 1: along z (ends on +z/-z), dir 2: along x (ends on +x/-x); faces +x, -x, +y, -y, +z, -z
    const ftiles = dir === 2 ? [t.top, t.bottom, side, side, side, side] : [side, side, side, side, t.top, t.bottom];
    // frotSide: quarter turns of the side faces (+x, -x, +y, -y, +z, -z) so the bark grain runs along the log (JS mesher; core/ to follow)
    return Object.assign({}, base, { id, ftiles, frot: dir === 2 ? 1 : 0, frotSide: dir === 2 ? [0, 0, 0, 0, 1, 1] : [1, 1, 0, 0, 0, 0], orientBase: base.id, facing: dir, axis: dir === 2 ? 0 : 2, creative: false, hidden: true });
  }
  const ftiles = [side, side, t.top, t.bottom, side, side];
  if (dir >= 4) { ftiles[2] = dir === 4 ? front : t.bottom; ftiles[3] = dir === 4 ? t.bottom : front; }
  else ftiles[FRONT_FACE[dir]] = front;
  const d = Object.assign({}, base, { id, ftiles, frot: base.frotTable?.[dir] ?? [0, 2, 1, 3, 0, 0][dir], orientBase: base.id, facing: dir, creative: false, hidden: true });   // frotTable: a block's own top turns (beds)
  if (base.boxes) d.boxes = base.boxes.map(b => rotateBox(b, dir < 4 ? dir : 0));
  if (base.collide) d.collide = base.collide.map(b => rotateBox(b, dir < 4 ? dir : 0));
  return d;
}

// idempotent; call again after more blocks are registered (new bases are appended in id order)
export function registerOrientations() {
  const bases = BLOCKS.filter(isOrientable).map(d => d.id).sort((a, b) => a - b);
  bases.forEach((bid) => {
    if (variants.has(bid)) return;
    const base = BLOCKS[bid], ids = [bid], n = isPillar(base) ? 3 : isSixWay(base) ? 6 : 4;
    for (let dir = 1; dir < 6; dir++) {
      if (dir >= n) { ids.push(bid); continue; }
      const id = nextId++;
      if (id > ORIENT_LAST) throw new Error('orient: facing id range exhausted');
      if (BLOCKS[id] && BLOCKS[id].orientBase === undefined) throw new Error(`orient: id ${id} is taken by ${BLOCKS[id].name}`);
      const d = variantDef(base, id, dir);
      BLOCKS[id] = d; if (!ITEMS[id]) ITEMS[id] = d;
      baseOfId.set(id, bid); facingOfId.set(id, dir);
      ids.push(id);
    }
    variants.set(bid, ids);
  });
  rebuildBase();
  return bases.length;
}

// fast id -> base id table (identity for everything that is not a facing variant)
export let BASE = new Uint16Array(0);
function rebuildBase() {
  BASE = new Uint16Array(BLOCKS.length); for (let i = 0; i < BASE.length; i++) BASE[i] = i;
  for (const [id, b] of baseOfId) BASE[id] = b;
}
export const baseOf = (id) => baseOfId.get(id) ?? id;
// an id from a save written with the old formula (OLD_FIRST + base*6 + dir - 1) -> today's id
export function migrateOldId(id) {
  if (id < OLD_FIRST || id > OLD_LAST) return id;
  const k = id - OLD_FIRST, base = Math.floor(k / 6), dir = (k % 6) + 1;
  return variants.has(base) ? orientedId(base, dir) : id;
}
// the same for a chunkstore Section (palette, raw ids or uniform id), in place; true if changed
export function migrateSection(sec) {
  let ch = false;
  const m = (v) => { const w = migrateOldId(v); if (w !== v) ch = true; return w; };
  if (sec.d === null) sec.id = m(sec.id);
  else if (sec.bits === 16) for (let i = 0; i < sec.d.length; i++) sec.d[i] = m(sec.d[i]);
  else for (let k = 0; k < sec.n; k++) sec.pal[k] = m(sec.pal[k]);
  return ch;
}
export const facingOf = (id) => facingOfId.get(id) ?? 0;
// the id of base (or of any of its variants) facing dir; non-orientable ids come back unchanged
export function orientedId(id, dir) {
  const v = variants.get(baseOf(id));
  return v ? v[dir] ?? v[0] : id;
}
export const orientable = (id) => variants.has(baseOf(id));
export const sixWay = (id) => { const v = variants.get(baseOf(id)); return !!v && v[4] !== v[0]; };

// pillar axis from the normal of the face clicked: [nx, ny, nz] -> dir (0 upright, 1 along z, 2 along x)
export const pillarDir = (n) => (n && n[0] ? 2 : n && n[2] ? 1 : 0);
export const pillar = (id) => isPillar(BLOCKS[baseOf(id)]);
// facing for a block placed by a player looking along (lx, ly, lz): the front looks back at the player
export function facingToward(lx, ly, lz, six = false) {
  if (six && Math.abs(ly) > 0.7) return ly < 0 ? 4 : 5;
  if (Math.abs(lx) > Math.abs(lz)) return lx > 0 ? 3 : 2;
  return lz > 0 ? 1 : 0;
}
