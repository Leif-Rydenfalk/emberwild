// The folk's chores in the world: tending fields (till, plant, harvest and replant), felling trees (and
// planting a sapling where one stood), quarrying surface stone, lighting torches at dusk, mending their
// houses and cooking at a hearth. Each finder looks a little at a time (a cursor or a few samples per call) so
// no folk ever scans the land in one tick. Only voxels nobody edited, or the folk's own, are touched.
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { groundAt, matOf } from './build.js';

const name = id => BLOCKS[id]?.name || '';
export const CROPS = ['wheat', 'carrots', 'potatoes', 'beetroots'];
const cropBase = k => B[k + '_0'];
export function cropStage(id) { const m = /^(wheat|carrots|potatoes|beetroots)_(\d)$/.exec(name(id)); return m ? { kind: m[1], stage: +m[2], ripe: +m[2] >= 3 } : null; }
const isGround = id => /^(grass|dirt|snowy_grass|coarse_dirt|podzol)$/.test(name(id));
const isLog = id => /_log$/.test(name(id)) && !BLOCKS[id]?.leaves;
const isRock = id => /^(stone|cobblestone|sandstone|granite|andesite|diorite|tuff|duskstone|slate|cobbled_duskstone|red_sandstone)$/.test(name(id));

// ---------- fields ----------
// a field: 5 x 5 around a water cell, on the ground at y. cells: what each wants next
export function fieldCells(f) { const out = []; for (let x = f.x - 2; x <= f.x + 2; x++) for (let z = f.z - 2; z <= f.z + 2; z++) if (x !== f.x || z !== f.z) out.push([x, f.y, z]); return out; }
export function fieldTask(get, f) {
  for (const [x, y, z] of fieldCells(f)) {
    const g = get(x, y, z), up = get(x, y + 1, z);
    if (g < 0) continue;
    if (isGround(g) && (up === 0 || !BLOCKS[up]?.solid)) return { kind: 'till', at: [x, y, z] };
    if ((g === B.farmland || g === B.farmland_wet) && up === 0) return { kind: 'plant', at: [x, y, z] };
    const c = cropStage(up); if (c?.ripe) return { kind: 'harvest', at: [x, y, z], crop: c.kind };
  }
  return null;
}
export function countFieldWork(get, fields) { let n = 0; for (const f of fields) for (const [x, y, z] of fieldCells(f)) { const g = get(x, y, z), up = get(x, y + 1, z); if (isGround(g) || ((g === B.farmland || g === B.farmland_wet) && up === 0) || cropStage(up)?.ripe) n++; } return n; }
// do one field chore; returns food/raw gained
export function doField(w, claims, f, t, seq = 0) {
  const [x, y, z] = t.at, set = (a, b, c, id) => { w.set(a, b, c, id); claims?.mark(a, b, c); };
  if (t.kind === 'till') { if (w.get(x, y + 1, z) !== 0) set(x, y + 1, z, 0); set(x, y, z, B.farmland); if (w.get(f.x, f.y, f.z) !== B.water) set(f.x, f.y, f.z, B.water); return { raw: 0 }; }
  if (t.kind === 'plant') { const k = CROPS[(x * 3 + z + seq) & 3]; const id = cropBase(k) ?? B.wheat_0; set(x, y + 1, z, id); return { raw: 0 }; }
  if (t.kind === 'harvest') { set(x, y + 1, z, cropBase(t.crop) ?? B.wheat_0); return { raw: 2, food: t.crop === 'wheat' ? 0 : 1 }; }
  return { raw: 0 };
}
// a free 5 x 5 patch for a new field (natural flat ground, no player voxels)
export function fieldSiteOk(w, claims, x, y, z) {
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    const g = w.get(x + dx, y, z + dz), up = w.get(x + dx, y + 1, z + dz);
    if (!isGround(g) || (up !== 0 && BLOCKS[up]?.solid)) return false;
    if (claims && (claims.player(w, x + dx, y, z + dz) || claims.player(w, x + dx, y + 1, z + dz))) return false;
  }
  return true;
}

// ---------- trees ----------
// a few random columns around `at` per call; a natural log standing on the ground is a tree
export function findTree(w, claims, at, r = 24, tries = 24, rnd = Math.random) {
  for (let k = 0; k < tries; k++) {
    const x = Math.round(at[0] + (rnd() * 2 - 1) * r), z = Math.round(at[2] + (rnd() * 2 - 1) * r);
    for (let y = at[1] + 8; y > at[1] - 8; y--) {
      const id = w.get(x, y, z); if (id < 0) break;
      if (isLog(id) && isGround(w.get(x, y - 1, z)) && claims?.free(w, x, y, z) !== false) return [x, y, z];
      if (BLOCKS[id]?.solid && !BLOCKS[id]?.leaves && !isLog(id)) break;
    }
  }
  return null;
}
// fell the trunk (only natural or own logs, at most 12) and plant a sapling of its kind where it stood
export function fellTree(w, claims, base) {
  const [x, y0, z] = base; let n = 0, fam = null;
  for (let y = y0; y < y0 + 12; y++) {
    const id = w.get(x, y, z); if (!isLog(id) || claims?.free(w, x, y, z) === false) break;
    fam ||= name(id).replace(/_log$/, '');
    w.set(x, y, z, 0); claims?.mark(x, y, z); n++;
  }
  const sap = B[fam + '_sapling'] ?? B.oak_sapling;
  if (n && sap !== undefined && w.get(x, y0, z) === 0 && isGround(w.get(x, y0 - 1, z))) { w.set(x, y0, z, sap); claims?.mark(x, y0, z); }
  return n * 4;                                         // planks' worth of wood
}

// ---------- surface stone ----------
// the quarry: exposed natural rock near `at` (sampled), or a pit dug at a chosen spot when the land has none
export function findRock(w, claims, at, r = 24, tries = 20, rnd = Math.random, avoid = []) {
  for (let k = 0; k < tries; k++) {
    const x = Math.round(at[0] + (rnd() * 2 - 1) * r), z = Math.round(at[2] + (rnd() * 2 - 1) * r);
    if (avoid.some(b => x >= b.x0 - 2 && x <= b.x1 + 2 && z >= b.z0 - 2 && z <= b.z1 + 2)) continue;
    const y = groundAt((a, b, c) => w.get(a, b, c), x, z, at[1] + 10);
    if (y === -Infinity) continue;
    if (isRock(w.get(x, y, z)) && claims?.free(w, x, y, z) !== false) return [x, y, z];
  }
  return null;
}
// dig at a quarry cell: the top natural block of the 3 x 3 pit (down to 5 below its rim); returns stone got
export function quarry(w, claims, q) {
  for (let d = 0; d <= 5; d++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const x = q[0] + dx, y = q[1] - d, z = q[2] + dz, id = w.get(x, y, z);
    if (id <= 0 || BLOCKS[id]?.liquid || claims?.free(w, x, y, z) === false) continue;
    if (!isRock(id) && !isGround(id) && !/^(sand|gravel|clay)$/.test(name(id))) continue;
    w.set(x, y, z, 0); claims?.mark(x, y, z);
    return isRock(id) ? 1 : 0;
  }
  return -1;                                            // worked out
}

// ---------- light at dusk ----------
export function litNear(get, x, y, z, r = 4) {
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -1; dy <= 3; dy++) if ((BLOCKS[get(x + dx, y + dy, z + dz)]?.light || 0) >= 10) return true;
  return false;
}
// spots that want a torch: given points (doors, the plaza, field corners), the first dark one with room
export function darkSpot(get, spots) {
  for (const [x, y, z] of spots) {
    if (litNear(get, x, y, z)) continue;
    if (get(x, y, z) === 0 && BLOCKS[get(x, y - 1, z)]?.solid && BLOCKS[get(x, y - 1, z)]?.opaque) return [x, y, z];
  }
  return null;
}
// ---------- cooking ----------
export const COOK_RAW = 3, COOK_FOOD = 5;               // three sheaves of grain or roots make a hot meal
export function isHearth(id) { return /kitchen_pot|campfire|kiln|smoke_oven|stove|hearth/.test(name(id)) && !/bell/.test(name(id)); }
export { matOf };
