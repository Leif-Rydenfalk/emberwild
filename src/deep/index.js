// The Deep (Leif 2026-11-29): below the bedrock floor of the world, an endless dark civilization: hundreds and
// thousands of levels of maze, halls, crypts, markets, forges, temples, libraries, prisons and cisterns, cathedral
// caverns, abysses with bridges, domed cities with towers and walkways, road tunnels between them and great stair
// shafts through them; reached from the surface by rare crypt stairs (entrances.js).
//
// Emission is per 16^3 section, from the seed only (plan.js answers every "what is here"), so the deep is seamless
// across section borders, nothing is stored until a section is visited, and a section far below costs the same as
// one just under the bedrock. Worker-side (worldgen.generateSection).
//   deepSection(g, cx, cy, cz)            a whole section at cy <= -65 (the bedrock floor and everything below)
//   deepPass(g, d, base, ox, oy, oz)       above the floor: carves the entrance shafts into a finished section
// Mostly dark: light only where the folk below keep it (markets, forges, temples, city streets), and in their own
// cursed colours (cursed_lantern, blood_lantern, soul_brazier); the lava of forges and abysses.
import { hash3, mulberry } from '../noise.js';
import { BY_NAME as B } from '../blocks.js';
import '../content/deep.js';
import { SEAL_TOP, SEAL_SOLID, SEAL_BOT, SEAL_CY, LEVEL0_Y, LH, levelFloor, levelOfY, mod, CELL, cellAt, stairAt, THEME, featuresNear, abyssCentre, abyssHalf, bridgeAt, BRIDGE_EVERY, doorDir, isDeepY } from './plan.js';
import { entrancesNear } from './entrances.js';
import { BANDS, bandOf } from './depth.js';
import { SITE_RULES } from '../siterules.js';

export * from './plan.js';
export { entrancesNear, entrancesAround } from './entrances.js';
export const DEEP_TOP_CY = SEAL_CY;   // sections cy <= this are the Deep's (worldgen dispatch)

let I = null;   // block ids, resolved once (content registers before the first section)
function ids() {
  if (I) return I;
  const b = n => B[n] ?? B.stone;
  I = {
    rock: b('deep_rock'), basalt: b('abyssal_basalt'), primeval: b('primeval_stone'), bedrock: B.bedrock,
    bricks: b('dread_bricks'), tiles: b('dread_tiles'), pillar: b('dread_pillar'), gilt: b('dread_gilt'), cursed: b('cursed_lantern'), blood: b('blood_lantern'),
    brazier: b('soul_brazier'), stone_bricks: b('stone_bricks'), mossy: b('mossy_stone_bricks'), cracked: b('cracked_stone_bricks'),
    bone: b('bone_bricks'), ossuary: b('ossuary_wall'), bones: b('ancient_bone_block'), skull: b('skull_candle'), pbasalt: b('polished_basalt'), chained: b('chained_stone'),
    hunger: b('hunger_stone'), altar: b('hunger_altar'), obsidian: b('obsidian'), lava: B.lava, water: B.water, magma: b('magma_rock'), anvil: b('anvil'), barrel: b('barrel'),
    shelf: b('bookshelf'), books: B.book_stack ?? b('bookshelf'), bars: b('iron_bars'), web: B.silk_web ?? B.cobweb ?? 0, chest: b('chest'), table: b('crafting_table'),
    wood: b('dead_wood'), wool: [b('purple_wool'), b('red_wool'), b('black_wool'), b('magenta_wool')], carpet: b('red_carpet'), merlon: b('spiked_merlon'), finial: b('crowned_finial'),
    tracery: b('gothic_tracery'), glass: b('purple_stained_glass'), lamp: b('lantern'), maze: b('maze_stone'), hold: b('hold_bricks'),
    stairs: [B.flagstone_stairs_0, B.flagstone_stairs_1, B.flagstone_stairs_2, B.flagstone_stairs_3].map(v => v ?? b('stone_bricks')),
    ore: { coal: B.deep_coal_ore, iron: B.deep_iron_ore, gold: B.deep_gold_ore, azurite: B.deep_azurite_ore, sky: B.deep_skycrystal_ore, heart: B.heartstone_ore },
  };
  return I;
}
const IDX = (x, y, z) => x + (z << 4) + (y << 8);
export const SECTION_STATS = { n: 0, ms: 0 };

// =====================================================================================================
// a whole section of the Deep
// =====================================================================================================
export function deepSection(g, cx, cy, cz) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  let K = ids(); const seed = g.seed | 0, ox = cx * 16, oy = cy * 16, oz = cz * 16;
  const d = new Uint16Array(4096);
  // rock: deep rock with bands of basalt and primeval stone every few dozen levels
  const k0 = cy <= SEAL_CY - 1 ? levelOfY(oy) : -1;
  // worlds since siteRules 4: the lamps of the Deep tell the depth (warm, cold, red)
  if (SITE_RULES.v >= 4 && k0 >= 0) K = { ...K, cursed: B[BANDS[bandOf(oy + 8)].lamp] ?? K.cursed };
  const rock = k0 < 0 ? K.rock : [K.rock, K.rock, K.basalt, K.rock, K.primeval][Math.floor(k0 / 24) % 5];
  d.fill(rock);
  if (cy === SEAL_CY) sealRows(d, K, ox, oy, oz, seed);
  else ores(g, d, K, rock, cx, cy, cz, oy);
  if (cy < SEAL_CY) levelPass(g, d, K, k0, ox, oy, oz);
  const F = featuresNear(g, ox, oy, oz, ox + 15, oy + 15, oz + 15);
  for (const c of F.caverns) cavernPass(g, d, K, c, ox, oy, oz);
  for (const a of F.abysses) abyssPass(g, d, K, a, ox, oy, oz);
  for (const c of F.cities) cityPass(g, d, K, c, ox, oy, oz);
  for (const r of F.roads) roadPass(d, K, r, ox, oy, oz);
  // the stair wells of this level and the one above (a 16-block helix from one floor to the next)
  if (cy < SEAL_CY) for (const s of levelStairs(g, k0, ox, oz)) shaftPass(d, K, s, ox, oy, oz);
  for (const s of F.shafts) shaftPass(d, K, s, ox, oy, oz);
  if (oy + 15 >= levelFloor(260)) for (const e of entrancesNear(g, ox, oz, ox + 15, oz + 15)) if (e.yBot <= oy + 15) shaftPass(d, K, e, ox, oy, oz);
  if (t0) { SECTION_STATS.n++; SECTION_STATS.ms += performance.now() - t0; }
  return d;
}
// above the floor of the world: only the entrance shafts (after caves and the underworld have been carved)
export function deepPass(g, d, base, ox, oy, oz) {
  const es = entrancesNear(g, ox, oz, ox + 15, oz + 15);
  if (!es.length) return;
  const K = ids();
  for (const e of es) if (e.yBot <= oy + 15 && e.yTop + (e.church ? 10 : 6) >= oy) shaftPass(d, K, e, ox, oy, oz, base);
}

// ---------------- the bedrock floor of the world ----------------
function sealRows(d, K, ox, oy, oz, seed) {
  for (let ly = 0; ly < 16; ly++) {
    const y = oy + ly;
    if (y > SEAL_TOP || y < SEAL_BOT) continue;
    const p = y <= SEAL_SOLID ? 1 : (SEAL_TOP + 1 - y) / (SEAL_TOP + 1 - SEAL_SOLID + 1);
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) if (p >= 1 || hash3(ox + lx, y, oz + lz, seed + 77001) < p) d[IDX(lx, ly, lz)] = K.bedrock;
  }
}
function ores(g, d, K, rock, cx, cy, cz, oy) {
  const rng = mulberry((hash3(cx, cy, cz, (g.seed | 0) + 77011) * 4294967296) >>> 0), depth = -oy, m = 1 + depth / 2500;
  const plan = [[K.ore.coal, 0.3, 5, 10], [K.ore.iron, 0.6, 4, 9], [K.ore.gold, 0.3 * m, 3, 7], [K.ore.azurite, 0.25 * m, 3, 7], [K.ore.sky, 0.08 * m, 2, 4], [K.ore.heart, 0.04 * m, 1, 3]];
  for (const [id, p, n0, n1] of plan) {
    if (id === undefined) continue;
    for (let q = p; q > 0; q -= 1) {
      if (rng() >= q) continue;
      let x = (rng() * 16) | 0, y = (rng() * 16) | 0, z = (rng() * 16) | 0;
      const n = n0 + ((rng() * (n1 - n0 + 1)) | 0);
      for (let s = 0; s < n; s++) {
        if (x >= 0 && x < 16 && y >= 0 && y < 16 && z >= 0 && z < 16) { const i = IDX(x, y, z); if (d[i] === rock) d[i] = id; }
        const r = (rng() * 6) | 0; if (r === 0) x++; else if (r === 1) x--; else if (r === 2) z++; else if (r === 3) z--; else if (r === 4) y++; else y--;
      }
    }
  }
}

// ---------------- one level of the maze ----------------
// air height of a column (0: rock) and what it is (1 corridor, 2 room, 3 door) from the cell rules; world coords
const COL = { h: 0, kind: 0 };
function column(g, k, x, z) {
  const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL), u = x - gx * CELL, v = z - gz * CELL, c = cellAt(g, k, gx, gz);
  COL.h = 0; COL.kind = 0;
  if (c.solid) return COL;
  if (c.room) {
    if (u >= 1 && v >= 1) { COL.h = c.h; COL.kind = 2; return COL; }
    if (u === 0 && v === 0) return COL;
    if (u === 0) { if (c.e & 2) { const w = cellAt(g, k, gx - 1, gz); if (w.room) { COL.h = Math.min(c.h, w.h); COL.kind = 2; } else if (v >= 2 && v <= 4) { COL.h = 4; COL.kind = 3; } } return COL; }
    if (c.e & 8) { const n = cellAt(g, k, gx, gz - 1); if (n.room) { COL.h = Math.min(c.h, n.h); COL.kind = 2; } else if (u >= 2 && u <= 4) { COL.h = 4; COL.kind = 3; } }
    return COL;
  }
  const inU = u >= 2 && u <= 4, inV = v >= 2 && v <= 4;
  let open = inU && inV;
  if (!open && inV) open = u > 4 ? !!(c.e & 1) : !!(c.e & 2);
  if (!open && inU) open = v > 4 ? !!(c.e & 4) : !!(c.e & 8);
  if (open) { COL.h = (u === 3 || v === 3) ? 4 : 3; COL.kind = 1; }
  return COL;
}
const FLOOR = { hall: 'tiles', crypt: 'bone', market: 'tiles', forge: 'pbasalt', temple: 'hunger', library: 'tiles', prison: 'rock', cistern: 'pbasalt', warren: 'rock', barracks: 'pbasalt' };
const WALL = { hall: 'bricks', crypt: 'ossuary', market: 'bricks', forge: 'basalt', temple: 'hunger', library: 'bricks', prison: 'bricks', cistern: 'pbasalt', warren: 'rock', barracks: 'bricks' };
const AH = new Uint8Array(18 * 18), AK = new Uint8Array(18 * 18);
function levelPass(g, d, K, k, ox, oy, oz) {
  // air heights over the section and a one-block border (walls need their neighbours, across section borders too)
  for (let j = 0; j < 18; j++) for (let i = 0; i < 18; i++) { const c = column(g, k, ox + i - 1, oz + j - 1); AH[i + j * 18] = c.h; AK[i + j * 18] = c.kind; }
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const q = lx + 1 + (lz + 1) * 18, h = AH[q], x = ox + lx, z = oz + lz;
    const c = cellAt(g, k, Math.floor(x / CELL), Math.floor(z / CELL));
    if (h) {
      d[IDX(lx, 0, lz)] = K[FLOOR[c.theme]] ?? K.rock;
      for (let ly = 1; ly <= h; ly++) d[IDX(lx, ly, lz)] = 0;
      d[IDX(lx, h + 1, lz)] = K[WALL[c.theme]] ?? K.rock;
      if (AK[q] === 2) roomDecor(g, d, K, c, lx, lz, x, z, k);
      else if (AK[q] === 1 && (x & 7) === 3 && (z & 7) === 3 && hash3(x, k, z, (g.seed | 0) + 77101) < 0.04) d[IDX(lx, 4, lz)] = K.cursed;   // a rare lamp at a crossing
    } else {
      // a wall: faced with the theme's masonry up to the tallest air beside it
      const m = Math.max(AH[q - 1], AH[q + 1], AH[q - 18], AH[q + 18]);
      if (m) { const wm = K[WALL[c.theme]] ?? K.rock; for (let ly = 1; ly <= m + 1 && ly < 16; ly++) d[IDX(lx, ly, lz)] = wm; }
    }
  }
}
// furniture of a room column by its theme (inside the cell: u, v 1..7), all from world coordinates
function roomDecor(g, d, K, c, lx, lz, x, z, k) {
  const u = mod(x, CELL), v = mod(z, CELL), h = c.h, seed = g.seed | 0, r = hash3(x, k, z, seed + 77201), rc = hash3(c.gx, k, c.gz, seed + 77203);
  const set = (ly, id) => { if (ly >= 1 && ly <= h && id) d[IDX(lx, ly, lz)] = id; };
  const edgeU = u === 1 || u === 7, edgeV = v === 1 || v === 7, corner = (u === 2 || u === 6) && (v === 2 || v === 6), centre = u === 4 && v === 4;
  switch (c.theme) {
    case 'hall':
      if (corner && h >= 7) for (let ly = 1; ly <= h; ly++) set(ly, K.pillar);
      else if (centre && rc < 0.15) set(h, K.cursed);
      else if (v === 4 && rc < 0.5 && u >= 1) set(1, K.carpet);
      break;
    case 'crypt':
      if ((edgeU || edgeV) && (u + v) % 2 === 0) { set(1, K.bones); if (r < 0.06) set(2, K.skull); }
      else if (v === 4 && u >= 3 && u <= 5) { set(1, K.pbasalt); if (u === 5 && rc < 0.12) set(1, K.chest); }
      else if (r < 0.03 && K.web) set(h, K.web);
      break;
    case 'market': {
      const su = u <= 3 ? u - 1 : u - 5, sv = v <= 3 ? v - 1 : v - 5;   // two stalls per room: 1..3 and 5..7
      if (su < 0 || sv < 0 || su > 2 || sv > 2 || (u <= 3) !== (v <= 3)) { if (centre && rc < 0.7) set(Math.min(h, 4), K.cursed); break; }
      const st = hash3(c.gx * 2 + (u > 3 ? 1 : 0), k, c.gz, seed + 77211);
      if (st > 0.8) break;
      if ((su === 0 || su === 2) && (sv === 0 || sv === 2)) { set(1, K.wood); set(2, K.wood); }
      else if (su === 1 && sv === 1) set(1, st < 0.25 ? K.chest : K.barrel);
      set(3, K.wool[Math.floor(st * 5) % 4]);
      break;
    }
    case 'forge':
      if (v === 4 && u >= 2 && u <= 6) d[IDX(lx, 0, lz)] = K.lava;
      else if ((v === 3 || v === 5) && u >= 2 && u <= 6) d[IDX(lx, 0, lz)] = K.obsidian;
      else if (corner) set(1, (u + v) % 4 === 0 ? K.anvil : K.barrel);
      else if (edgeU && edgeV) set(1, K.magma);
      break;
    case 'temple':
      if (centre) set(1, K.altar);
      else if ((u === 2 || u === 6) && v === 4) set(1, K.brazier);
      else if (edgeU && edgeV) for (let ly = 1; ly <= h; ly++) set(ly, K.obsidian);
      else if (u === 4 && v === 6) set(1, K.carpet);
      break;
    case 'library':
      if ((edgeU && v >= 2 && v <= 6 && u === (rc < 0.5 ? 1 : 7)) || (edgeV && u >= 2 && u <= 6 && v === (rc < 0.5 ? 7 : 1))) { for (let ly = 1; ly < h; ly++) set(ly, K.shelf); }
      else if (centre) { set(1, K.table); if (rc < 0.4) set(2, K.books); }
      else if (r < 0.02) set(1, K.skull);
      break;
    case 'prison':
      if (v === 3 && u >= 1 && u !== 4) { set(1, K.bars); set(2, K.bars); set(3, K.bars); }
      else if (v === 1 && (u === 2 || u === 6)) set(1, K.chained);
      else if (v === 2 && r < 0.08) set(1, K.bones);
      else if (r < 0.04 && K.web) set(h, K.web);
      break;
    case 'cistern':
      if (corner) for (let ly = 1; ly <= h; ly++) set(ly, K.pillar);
      else if (u >= 2 && u <= 6 && v >= 2 && v <= 6) d[IDX(lx, 0, lz)] = K.water;
      break;
    case 'warren':
      if (corner && r < 0.4) set(1, r < 0.15 ? K.chest : K.barrel);
      else if (centre && rc < 0.25) set(Math.min(h, 3), K.cursed);
      else if (centre) set(1, K.table);
      break;
    case 'barracks':
      if (edgeU && (v === 3 || v === 5)) set(1, K.barrel);
      else if (edgeV && u === 4) set(1, K.anvil);
      else if (centre && rc < 0.3) set(h, K.blood);
      break;
  }
}
// the stair wells in a section's cells: from this level down (its floor opens) and from the level above (arriving)
function levelStairs(g, k, ox, oz) {
  const out = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const gx = Math.floor(ox / CELL) + i, gz = Math.floor(oz / CELL) + j;
    for (const kk of [k - 1, k]) if (stairAt(g, kk, gx, gz)) out.push({ kind: 'stair', x: gx * CELL + 4, z: gz * CELL + 4, a: 2, yTop: levelFloor(kk), yBot: levelFloor(kk + 1), ph: 0, doors: false, wall: null });
  }
  return out;
}

// ---------------- stair shafts: a 16-block helix per turn, the step at s = 0 on the floor of every level ----------------
// s = which sixteenth of the turn (dx, dz) lies in, rotated by ph; a step where (y + s) % 16 == 0. Outer ring steps are
// stair blocks facing up the helix, inner ones full blocks; a = 2 keeps a newel post, wider shafts an open drop.
// position along the square ring of radius c = max(|dx|, |dz|), 0 at (c, 0), counter-clockwise (toward +z first), 0..8c-1;
// RING_UP = the stair facing of that cell: the high side toward the next step up (idx - 1): 0 +x, 1 -x, 2 +z, 3 -z
let RING_UP = 0;
function ringIdx(dx, dz, c) {
  if (dx === c && dz >= 0 && dz < c) { RING_UP = 3; return dz; }
  if (dz === c) { RING_UP = dx === c ? 3 : 0; return c + (c - dx); }
  if (dx === -c) { RING_UP = dz === c ? 0 : 2; return 3 * c + (c - dz); }
  if (dz === -c) { RING_UP = dx === -c ? 2 : 1; return 5 * c + (dx + c); }
  RING_UP = dz === -c ? 1 : 3; return 7 * c + (dz + c);
}
// s: which sixteenth of the turn the cell is in (rotated by ph); a step where (y + s) % 16 == 0, so every level's floor
// (y % 16 == 0) has the step at s = 0, the side doorDir(ph) faces
export function stepS(dx, dz, ph) { const c = Math.max(Math.abs(dx), Math.abs(dz)); return c === 0 ? 0 : (Math.floor(ringIdx(dx, dz, c) * 2 / c) + ph) & 15; }
export function isStep(dx, dz, y, ph) { return mod(y + stepS(dx, dz, ph), 16) === 0; }
function upStair(K, dx, dz, a) { ringIdx(dx, dz, a); return K.stairs[RING_UP]; }
function shaftPass(d, K, s, ox, oy, oz, base = 0) {
  const a = s.a, R = a + 1, [ex, ez] = doorDir(s.ph), wall = s.wall ? (K[s.wall === 'dread_bricks' ? 'bricks' : 'stone_bricks'] ?? K.bricks) : 0;
  const reach = s.doors ? R + 8 : R + (s.mouth ? 1 : 0);
  const x0 = Math.max(0, s.x - reach - ox), x1 = Math.min(15, s.x + reach - ox), z0 = Math.max(0, s.z - reach - oz), z1 = Math.min(15, s.z + reach - oz);
  if (x0 > x1 || z0 > z1) return;
  const top = s.yTop, bot = s.yBot;
  for (let lz = z0; lz <= z1; lz++) for (let lx = x0; lx <= x1; lx++) {
    const dx = ox + lx - s.x, dz = oz + lz - s.z, ch = Math.max(Math.abs(dx), Math.abs(dz));
    for (let ly = 0; ly < 16; ly++) {
      const y = oy + ly; if (y < bot || y > top + (s.church ? 10 : 5)) continue;
      const i = base + IDX(lx, ly, lz);
      if (s.church) {
        const inside = Math.abs(dx) <= CHURCH_X && Math.abs(dz) <= CHURCH_Z;
        if (y > top) { if (inside || (dx === 0 && Math.abs(dz) === CHURCH_Z + 1 && y <= top + 3)) churchVoxel(d, i, K, s, dx, dz, ch, y - top); continue; }
        if (inside && ch > R && y >= top - 3) { d[i] = K.stone_bricks; continue; }   // the floor and its footing
      }
      if (y > top) { if (s.mouth || s.parapet) mouthVoxel(d, i, K, s, dx, dz, ch, y - top); continue; }
      if (ch <= a) {
        if (y === bot) { d[i] = wall || K.tiles; continue; }
        if (a === 2 && ch === 0) { d[i] = wall || K.pillar; continue; }
        if (ch >= a - 1 && ch >= 1 && isStep(dx, dz, y, s.ph)) { d[i] = ch === a ? upStair(K, dx, dz, a) : (wall || K.tiles); continue; }
        d[i] = 0;
        continue;
      }
      if (!s.doors && !wall) continue;
      // the door of each level in the Deep (ly 1..3 above a floor), out to the maze
      const deep = isDeepY(y), k = deep ? levelOfY(y) : 0, ly2 = deep ? y - levelFloor(k) : -1;
      const along = dx * ex + dz * ez, lat = Math.abs(dx * ez - dz * ex), inDoor = s.doors && deep && along >= R && lat <= 1 && levelFloor(k) >= bot && levelFloor(k) <= top;
      if (ch === R) {
        if (inDoor && ly2 >= 1 && ly2 <= 3) d[i] = 0;
        else if (wall) d[i] = y <= SEAL_TOP ? K.bricks : wall;   // old stone above the floor of the world, theirs below
        continue;
      }
      if (inDoor && along <= R + 8) { if (ly2 === 0) { if (d[i] === 0 || d[i] === K.lava) d[i] = K.tiles; } else if (ly2 >= 1 && ly2 <= 3) d[i] = 0; }
    }
  }
}
// above the top: the crypt head of an entrance (ring of worn stone, two posts and a lintel by the top step), or the
// low parapet of a city shaft; clears the inside up to 4 above
function mouthVoxel(d, i, K, s, dx, dz, ch, up) {
  const a = s.a;
  if (ch > a + 1) return;
  const topS = mod(-s.yTop, 16), sAt = stepS(dx, dz, s.ph), near = Math.min(mod(sAt - topS, 16), mod(topS - sAt, 16)) <= 2;
  if (s.parapet) { if (ch === a + 1 && up === 1) d[i] = near ? 0 : K.bricks; else if (ch <= a && up <= 4) d[i] = 0; return; }
  const worn = ((dx * 31 + dz * 17 + up * 7) & 7) < 3 ? K.mossy : ((dx * 13 + dz * 29) & 3) === 0 ? K.cracked : K.stone_bricks;
  if (ch === a + 1) {
    const gateEdge = !near && (mod(sAt - topS, 16) === 3 || mod(topS - sAt, 16) === 3) && (Math.abs(dx) === a + 1) !== (Math.abs(dz) === a + 1);
    if (gateEdge && up <= 3) d[i] = K.stone_bricks;
    else if (up === 4 && near) d[i] = worn;   // the lintel over the gap
    else if (up === 1 && !near) d[i] = worn;   // the low ring
    else if (up <= 4) d[i] = 0;
    return;
  }
  if (up <= 4) d[i] = 0;
}

// the church over a stair (worlds since siteRules 4): 11 x 13, a door at each end, tall windows, a gabled roof, pews,
// and in the middle of the floor the stair behind its low rail
export const CHURCH_X = 5, CHURCH_Z = 6;
function churchVoxel(d, i, K, s, dx, dz, ch, up) {
  const ax = Math.abs(dx), az = Math.abs(dz), roof = 5 + CHURCH_X - ax;
  if (az > CHURCH_Z) { d[i] = 0; return; }                                   // the step outside each door
  if (up > roof) { d[i] = 0; return; }
  if (up === roof) { d[i] = K.bricks; return; }
  if (ax === CHURCH_X || az === CHURCH_Z) {
    if (az === CHURCH_Z && dx === 0 && up <= 3) { d[i] = 0; return; }        // the doors
    if (ax === CHURCH_X && (az === 2 || az === 4) && up >= 2 && up <= 3) { d[i] = K.glass; return; }
    d[i] = ((dx * 31 + dz * 17 + up * 7) & 7) < 2 ? K.mossy : K.stone_bricks;
    return;
  }
  if (ch <= s.a + 1) { d[i] = 0; mouthVoxel(d, i, K, s, dx, dz, ch, up); return; }
  if (up === 1 && az === 5 && ax >= 2 && ax <= 3) { d[i] = ax === 3 ? K.stone_bricks : K.wood; return; }   // pews
  d[i] = up === 2 && ax === 3 && az === 5 ? K.lamp : 0;
}

// ---------------- cathedral caverns ----------------
function cavernPass(g, d, K, c, ox, oy, oz) {
  const long = c.rx >= c.rz ? 0 : 1, rl = long === 0 ? c.rx : c.rz, rs = long === 0 ? c.rz : c.rx;
  const x0 = Math.max(0, c.x - c.rx - ox), x1 = Math.min(15, c.x + c.rx - ox), z0 = Math.max(0, c.z - c.rz - oz), z1 = Math.min(15, c.z + c.rz - oz);
  for (let lz = z0; lz <= z1; lz++) for (let lx = x0; lx <= x1; lx++) {
    const dx = ox + lx - c.x, dz = oz + lz - c.z, e2 = (dx / c.rx) ** 2 + (dz / c.rz) ** 2;
    if (e2 >= 1) continue;
    const top = c.hc * Math.sqrt(1 - e2), tl = long === 0 ? dx : dz, ts = long === 0 ? dz : dx;
    const colX = mod(tl, 12), pillar = Math.abs(Math.abs(ts) - Math.round(rs * 0.45)) <= 1 && colX >= 5 && colX <= 7 && Math.abs(tl) < rl * 0.8;
    const rib = colX === 6, altarEnd = tl > rl * 0.72 && Math.abs(ts) <= 2;
    for (let ly = 0; ly < 16; ly++) {
      const dy = oy + ly - c.fy, i = IDX(lx, ly, lz);
      if (dy < 0 || dy > top) continue;
      if (dy === 0) { d[i] = ((Math.floor(tl / 3) + Math.floor(ts / 3)) & 1) ? K.tiles : K.pbasalt; continue; }
      if (top - dy < 1.5 && rib) { d[i] = K.bricks; continue; }   // ribs under the vault
      if (pillar) { d[i] = colX === 6 && Math.abs(Math.abs(ts) - Math.round(rs * 0.45)) === 0 ? K.pillar : (dy % 9 === 0 ? K.gilt : K.bricks); continue; }
      if (altarEnd && dy === 1) { d[i] = Math.abs(ts) === 0 ? K.altar : K.obsidian; continue; }
      if (dy === 1 && colX === 4 && Math.abs(Math.abs(ts) - Math.round(rs * 0.45)) === 2 && Math.abs(tl) < rl * 0.8) { d[i] = K.brazier; continue; }
      d[i] = 0;
    }
  }
}

// ---------------- abysses ----------------
function abyssPass(g, d, K, a, ox, oy, oz) {
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const x = ox + lx, z = oz + lz, t = a.ax === 0 ? x : z, p = a.ax === 0 ? z : x;
    const hw = abyssHalf(a, t); if (hw < 0) continue;
    const off = p - abyssCentre(a, t);
    if (Math.abs(off) > hw + 7) continue;
    const m = Math.round((t - a.a0 - 20) / BRIDGE_EVERY), tb = a.a0 + 20 + m * BRIDGE_EVERY, onB = Math.abs(t - tb) <= 1, railB = Math.abs(t - tb) === 2;
    for (let ly = 0; ly < 16; ly++) {
      const y = oy + ly, i = IDX(lx, ly, lz);
      if (y < a.bot - 3 || y > a.top) continue;
      const k = levelOfY(y), lyk = y - levelFloor(k), bridge = k > a.kA && k < a.kB && bridgeAt(g, a, m, k);
      if (Math.abs(off) <= hw) {
        if (y <= a.bot) { d[i] = y === a.bot - 3 ? K.basalt : K.lava; continue; }   // a lava floor level with the maze floors (it cannot run into the halls)
        if (bridge && onB && lyk === 0) { d[i] = K.tiles; continue; }
        if (bridge && railB && lyk === 1) { d[i] = K.bars; continue; }
        if (bridge && railB && lyk === 0) { d[i] = K.bricks; continue; }
        d[i] = 0;
      } else if (bridge && onB && Math.abs(off) <= hw + 7 && lyk >= 0 && lyk <= 3) d[i] = lyk === 0 ? K.tiles : 0;   // the bridge's landings run into the walls
    }
  }
}

// ---------------- deep cities ----------------
const PLOT = 14;
function towerOf(g, c, pi, pj) {
  const px = c.x + pi * PLOT + 7, pz = c.z + pj * PLOT + 7, rp = Math.hypot(px - c.x, pz - c.z);
  if (rp > c.R - 16 || rp < 26) return 0;
  const h = hash3(pi, c.id, pj, (g.seed | 0) + 78001);
  if (h > 0.86) return 0;
  const room = c.hd * Math.sqrt(Math.max(0, 1 - (rp / c.R) ** 2)) - 8;
  return Math.max(0, Math.min(room, Math.round(10 + h * h * 1.6 * (room - 10) * (1.15 - rp / c.R))));
}
function cityPass(g, d, K, c, ox, oy, oz) {
  const seed = g.seed | 0, R = c.R;
  const x0 = Math.max(0, c.x - R - ox), x1 = Math.min(15, c.x + R - ox), z0 = Math.max(0, c.z - R - oz), z1 = Math.min(15, c.z + R - oz);
  for (let lz = z0; lz <= z1; lz++) for (let lx = x0; lx <= x1; lx++) {
    const dx = ox + lx - c.x, dz = oz + lz - c.z, r2 = dx * dx + dz * dz;
    if (r2 >= R * R) continue;
    const r = Math.sqrt(r2), top = Math.max(16, c.hd * Math.sqrt(1 - r2 / (R * R)));
    const pi = Math.floor((dx + 2) / PLOT - 0.5), pj = Math.floor((dz + 2) / PLOT - 0.5);   // plot index (plots start 5 blocks past a street)
    const pu = mod(dx + 2 - 7, PLOT), pv = mod(dz + 2 - 7, PLOT);   // 0..3 street, 4 kerb, 5..13 the house
    const wallRing = r >= R - 8 && r < R - 5, gate = Math.abs(dx) <= 3 || Math.abs(dz) <= 3, plaza = r < 24;
    const th = !plaza && !wallRing && r < R - 8 ? towerOf(g, c, pi, pj) : 0, inHouse = th && pu >= 5 && pv >= 5;
    for (let ly = 0; ly < 16; ly++) {
      const dy = oy + ly - c.fy, i = IDX(lx, ly, lz);
      if (dy < 0 || dy > top) continue;
      if (top - dy < 1) continue;   // the dome
      if (dy === 0) { d[i] = plaza || (pu < 4 || pv < 4) ? K.tiles : K.pbasalt; continue; }
      let b = 0;
      if (wallRing) {
        if (dy <= 12 && !(gate && dy <= 6)) b = dy === 12 && ((Math.round(Math.atan2(dz, dx) * R) & 1)) ? 0 : (dy === 6 ? K.gilt : K.bricks);
        if (dy === 13 && !gate && (Math.round(Math.atan2(dz, dx) * R / 2) & 1)) b = K.merlon;
      } else if (plaza) b = plazaVoxel(g, K, c, dx, dz, r, dy, seed);
      else if (inHouse) b = houseVoxel(g, K, c, pi, pj, pu, pv, dy, th, seed);
      else if (th === 0 && pu >= 5 && pv >= 5) b = 0;   // an empty plot: a yard
      else if (pu < 4 && pv < 4 && pu === 1 && pv === 1 && dy <= 5 && hash3(pi, c.id, pj, seed + 78011) < 0.7) b = dy === 5 ? K.cursed : K.pbasalt;   // lamp posts at the crossings
      else b = walkway(g, K, c, pi, pj, pu, pv, dy, th);
      d[i] = b;
    }
  }
}
function houseVoxel(g, K, c, pi, pj, pu, pv, dy, th, seed) {
  const wallU = pu === 5 || pu === 13, wallV = pv === 5 || pv === 13, wall = wallU || wallV;
  if (dy > th) {   // the roof: a stepped spire
    const q = dy - th - 1;
    if (q > 4) return 0;
    if (q === 4) return pu === 9 && pv === 9 ? K.finial : 0;
    return pu >= 5 + q && pu <= 13 - q && pv >= 5 + q && pv <= 13 - q ? (q === 3 ? K.gilt : K.bricks) : (q === 0 && (pu === 5 || pu === 13) && (pv === 5 || pv === 13) ? K.merlon : 0);
  }
  const fl = dy % 6 === 0, mid = pu === 9 || pv === 9 || pu === 8 || pu === 10 || pv === 8 || pv === 10;
  if (wall) {
    if (wallU && wallV) return K.pillar;
    if (dy <= 3 && pv >= 8 && pv <= 10 && pu === 5) return 0;   // the street door
    if (dy % 12 >= 1 && dy % 12 <= 3 && dy > 6 && pv >= 8 && pv <= 10 && wallU) return 0;   // walkway doors at the tiers
    if (dy % 6 === 3 && mid && (pu === 9 || pv === 9)) return hash3(pi * 31 + dy, c.id, pj, seed + 78021) < 0.3 ? K.tracery : 0;
    return fl ? K.gilt : K.bricks;
  }
  if (fl) return pu === 6 && pv === 6 ? 0 : K.tiles;
  if (dy % 6 === 5 && pu === 9 && pv === 9 && hash3(pi, c.id * 7 + dy, pj, seed + 78031) < 0.35) return K.cursed;
  if (dy % 6 === 1 && (pu === 12 || pv === 12) && hash3(pi * 13 + pu, dy, pj * 13 + pv, seed + 78041) < 0.06) return hash3(pi, dy, pj, seed + 78043) < 0.3 ? K.chest : K.barrel;
  return 0;
}
// walkways over the streets between towers, at the tiers (12, 24, 36 ...)
function walkway(g, K, c, pi, pj, pu, pv, dy, th) {
  if (dy % 12 !== 0 && dy % 12 !== 1) return 0;
  const tier = dy - (dy % 12);
  if (tier < 12) return 0;
  // a street between this plot and the next: pu < 4 runs north-south (bridge east-west on pv 8..10), pv < 4 the other way
  if (pu < 5 && pv >= 7 && pv <= 11) {
    const a = towerOf(g, c, pi - (pu < 4 ? 1 : 0), pj), b = towerOf(g, c, pi, pj);
    if (a > tier + 4 && b > tier + 4) return dy % 12 === 0 ? (pv === 7 || pv === 11 ? K.bricks : K.tiles) : (pv === 7 || pv === 11 ? K.bars : 0);
  }
  if (pv < 5 && pu >= 7 && pu <= 11) {
    const a = towerOf(g, c, pi, pj - (pv < 4 ? 1 : 0)), b = towerOf(g, c, pi, pj);
    if (a > tier + 4 && b > tier + 4) return dy % 12 === 0 ? (pu === 7 || pu === 11 ? K.bricks : K.tiles) : (pu === 7 || pu === 11 ? K.bars : 0);
  }
  return 0;
}
function plazaVoxel(g, K, c, dx, dz, r, dy, seed) {
  if (r < 7) return 0;   // the great shaft's parapet is drawn by the shaft
  if (r < 8.5 && dy === 1) { const a = Math.atan2(dz, dx) / 0.7853981; return Math.abs(a - Math.round(a)) < 0.12 ? K.brazier : 0; }
  if (r >= 10 && r < 21) {   // the market: stalls on a 5-block grid
    const su = mod(dx, 5), sv = mod(dz, 5), st = hash3(Math.floor(dx / 5), c.id, Math.floor(dz / 5), seed + 78051);
    if (st > 0.6) return 0;
    if ((su === 0 || su === 4) && (sv === 0 || sv === 4)) return dy <= 3 ? K.wood : dy === 4 ? K.wool[Math.floor(st * 7) % 4] : 0;
    if (dy === 4) return K.wool[Math.floor(st * 7) % 4];
    if (su === 2 && sv === 2 && dy === 3) return K.cursed;
    if (su === 2 && sv >= 1 && sv <= 3 && dy === 1) return sv === 2 && st < 0.2 ? K.chest : K.barrel;
    return 0;
  }
  if (r >= 21 && dy === 1 && mod(Math.round(Math.atan2(dz, dx) * 21), 9) === 0) return K.cursed;
  return 0;
}

// ---------------- road tunnels ----------------
function roadPass(d, K, rd, ox, oy, oz) {
  const x0 = Math.max(0, rd.x0 - ox), x1 = Math.min(15, rd.x1 - ox), z0 = Math.max(0, rd.z0 - oz), z1 = Math.min(15, rd.z1 - oz);
  for (let lz = z0; lz <= z1; lz++) for (let lx = x0; lx <= x1; lx++) {
    const px = ox + lx - rd.ax, pz = oz + lz - rd.az, along = px * rd.ux + pz * rd.uz, lat = px * rd.uz - pz * rd.ux;
    if (along < -1 || along > rd.len + 1 || Math.abs(lat) > 3.5) continue;
    const t = Math.max(0, Math.min(1, along / rd.len)), f = Math.round(rd.fa + (rd.fb - rd.fa) * t);
    const fN = Math.round(rd.fa + (rd.fb - rd.fa) * Math.max(0, Math.min(1, (along + 1) / rd.len))), fP = Math.round(rd.fa + (rd.fb - rd.fa) * Math.max(0, Math.min(1, (along - 1) / rd.len)));
    const al = Math.abs(lat), edge = al > 2.5, lamp = edge && mod(Math.round(along), 32) === 0;
    let st = 0;
    if (fN > f || fP > f) {   // the floor rises ahead (or behind): a stair block, high side toward the rise
      const sx = fN > f ? rd.ux : -rd.ux, sz = fN > f ? rd.uz : -rd.uz;
      st = Math.abs(sx) >= Math.abs(sz) ? (sx > 0 ? K.stairs[0] : K.stairs[1]) : (sz > 0 ? K.stairs[2] : K.stairs[3]);
    }
    for (let ly = 0; ly < 16; ly++) {
      const dy = oy + ly - f, i = IDX(lx, ly, lz);
      if (dy < -1 || dy > 6) continue;
      if (dy === -1) { if (d[i] === 0 || d[i] === K.lava) d[i] = K.bricks; continue; }   // the road's own bed (a bridge over open air)
      if (dy === 0) { d[i] = al <= 1.5 ? K.tiles : K.pbasalt; continue; }
      if (dy === 1 && st && !edge) { d[i] = st; continue; }
      if (lamp && dy === 3) { d[i] = K.cursed; continue; }
      if (dy <= (edge ? 4 : 5)) d[i] = 0;
      else if (dy === (edge ? 5 : 6) && d[i] === 0) d[i] = K.bricks;   // a vault where the tunnel crosses open air
    }
  }
}

// a description of where (x, y, z) is in the Deep (ambience, the debug HUD, tests)
export function deepInfo(g, x, y, z) {
  if (y > SEAL_TOP) return null;
  if (!isDeepY(y)) return { where: 'floor', y };
  const k = levelOfY(y), c = cellAt(g, k, Math.floor(x / CELL), Math.floor(z / CELL));
  const F = featuresNear(g, x, y, z, x, y, z);
  const city = F.cities.find(q => Math.hypot(q.x - x, q.z - z) < q.R);
  return { where: city ? 'city' : F.caverns.length ? 'cavern' : F.abysses.length ? 'abyss' : F.roads.length ? 'road' : c.room ? 'room' : 'maze', level: k, theme: c.theme, city: city ? { name: city.name, id: city.id, size: city.size } : null };
}
export { LH, LEVEL0_Y, SEAL_TOP };
void THEME;
