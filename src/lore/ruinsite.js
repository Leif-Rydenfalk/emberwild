// Lore ruins in the world: places the Rust loregen dynasties' ruins (src/lore/chronicle.js ruin()) at their lore
// coordinates, with the relics still lying there (relic(): enchant seed + propIds + deep props), a hazard kit from the
// dynasty's cause of fall, and tablets whose inscriptions come from the dynasty and its rulers.
// LAZY: nothing is generated at boot. The first chunk query for a seed reads the 12 dynasty positions (O(1) each in Rust);
// a ruin's full record (ruin, relics, inscription) is built the first time a chunk, chest or tablet touches it.
// Without the core wasm (available() false) there are no lore ruins and nothing is cached, so a later call can still succeed.
import * as ch from './chronicle.js';
import { enchant, SCHOOLS } from '../magic/procgen.js';
import { hash3 } from '../noise.js';
import { BY_NAME as B } from '../blocks.js';

export const N_DYN = 12;
export const FOOT = { temple: 12, keep: 15, 'dungeon-citadel': 17, barrow: 11, hamlet: 14 };   // half-width (square) of what each kind writes
export const RELIC_ITEM = { crown: 'golden_helmet', blade: 'iron_sword', chalice: 'bowl', tome: 'written_book', mask: 'iron_helmet', ring: 'old_coin', banner: 'banner',
  reliquary: 'old_lantern', lantern: 'soul_lantern', scepter: 'golden_sword', plate: 'iron_chestplate', bell: 'old_coin' };
// the hazard kit per fall cause (ch.CAUSES order): what lies about the place because of how the house ended
export const HAZARDS = [
  { name: 'war-torn', blocks: ['cobblestone', 'bone', 'banner'], note: 'broken arms and bones' },        // 0 conquest
  { name: 'plague-rot', blocks: ['silk_web', 'bone', 'blighted_soil'], note: 'webs and the blighted dead' },   // 1 plague
  { name: 'cursed', blocks: ['weeping_obsidian', 'soul_lantern', 'blighted_soil'], note: 'weeping stone and cold light' },   // 2 curse
  { name: 'barren', blocks: ['gravel', 'bone', 'sand'], note: 'dust and bone' },                         // 3 famine
  { name: 'riven', blocks: ['cracked_stone_bricks', 'gravel', 'cobblestone'], note: 'a rift through the walls' },   // 4 schism
  { name: 'scorched', blocks: ['coal_block', 'obsidian', 'lava'], note: 'a rite-circle ringed with lava' },    // 5 sorcerous rite
  { name: 'drowned', blocks: ['mud', 'mossy_cobblestone', 'water'], note: 'standing water and mud' },       // 6 drowned
  { name: 'untouched', blocks: ['stone_bricks', 'old_lantern', 'torch'], note: 'strangely whole' },        // 7 vanished
];

const memo = new Map();   // seed -> { sites: [{i, x, z, R?, kind?}], full: Map<i, record> }
function sitesOf(ws) {
  if (!ch.available()) return null;
  let m = memo.get(ws); if (m) return m;
  const sites = [];
  for (let i = 0; i < N_DYN; i++) { const d = ch.dynasty(ws, i, N_DYN); if (d) sites.push({ i, x: Math.round(d.x), z: Math.round(d.z) }); }
  if (memo.size > 8) memo.clear();
  memo.set(ws, m = { sites, full: new Map() }); return m;
}
const KIND_OF = (ws, i) => { const r = ch.ruin(ws, i, N_DYN); return r && r.kind; };

/** the full record of dynasty i's ruin (built once): ruin + dynasty + relics still inside (with ready-made item stacks) + inscription pages */
export function ruinRecord(ws, i) {
  const m = sitesOf(ws); if (!m) return null;
  let rec = m.full.get(i); if (rec) return rec;
  const s = m.sites.find(q => q.i === i); if (!s) return null;
  const ru = ch.ruin(ws, i, N_DYN), d = ch.dynasty(ws, i, N_DYN); if (!ru || !d) return null;
  const relics = ch.ruinRelics(ws, i, N_DYN);
  rec = { ...ru, x: s.x, z: s.z, R: FOOT[ru.kind] || 12, dyn: d, relics, hazardKit: HAZARDS[ru.hazard] || HAZARDS[7], pages: inscriptionPages(ws, i, ru, d, relics) };
  m.full.set(i, rec); return rec;
}

/** inscriptions from the dynasty: its founding and fall, its last ruler, then a line per relic left in the place */
export function inscriptionPages(ws, i, ru, d, relics) {
  const last = ch.ruler(ws, i, d.rulers - 1, N_DYN), first = ch.ruler(ws, i, 0, N_DYN);
  const pages = [
    `${d.name} of ${d.culture} ruled here from year ${d.founded} to year ${d.fell}. It ${d.cause}.`,
    `${first.name} raised these stones. ${last.name}, ${last.trait}, ${last.fate}.`,
  ];
  if (d.rival >= 0) { const r = ch.dynasty(ws, d.rival, N_DYN); if (r && d.causeId === 0) pages.push(`The banners of ${r.name} came over the wall.`); }
  if (ru.sealed) pages.push(`Sealed, for the ${ru.school} will not rest. Do not open.`);
  for (const r of relics) pages.push(`${r.name}: ${r.blurb}`);
  if (!relics.length) pages.push('The house kept nothing here that the years have not taken.');
  return pages;
}

/** ruin whose square footprint (+margin) contains world x,z; null when none or no core */
export function ruinNear(ws, x, z, margin = 0) {
  const m = sitesOf(ws); if (!m) return null;
  for (const s of m.sites) {
    const R = (s.R ??= FOOT[KIND_OF(ws, s.i)] || 12) + margin;
    if (Math.abs(x - s.x) <= R && Math.abs(z - s.z) <= R) return ruinRecord(ws, s.i);
  }
  return null;
}
/** ruins touching chunk (cx, cz) */
export function ruinsInChunk(ws, cx, cz) {
  const m = sitesOf(ws); if (!m) return [];
  const x0 = cx * 16, z0 = cz * 16, out = [];
  for (const s of m.sites) {
    // cheap reject with the largest footprint before asking the kind
    if (s.x < x0 - 17 || s.x > x0 + 32 || s.z < z0 - 17 || s.z > z0 + 32) continue;
    const R = (s.R ??= FOOT[KIND_OF(ws, s.i)] || 12);
    if (s.x + R >= x0 && s.x - R <= x0 + 15 && s.z + R >= z0 && s.z - R <= z0 + 15) out.push(ruinRecord(ws, s.i));
  }
  return out;
}

// ---------------------------------------------------------------------- stamping (chunk-independent: every block is a pure function of world x,y,z)
const blk = (n) => B[n] ?? 0;
/**
 * write the ruins of chunk (cx, cz) into d (chunk block array, idx = x + z*16 + y*256). `gen` supplies gen.seed and gen.col(x, z).h.
 * Returns the number of ruins touched. Only the walls/floor/hazards; the chest and tablet are ordinary blocks resolved by lootAt / loreAt.
 */
export function stampChunk(gen, d, cx, cz, WORLD_H = 384, SEA = 120) {
  const ws = gen.seed >>> 0, list = ruinsInChunk(ws, cx, cz); if (!list.length) return 0;
  const ox = cx * 16, oz = cz * 16;
  for (const r of list) stampRuin(gen, d, ox, oz, r, ws, WORLD_H, SEA);
  return list.length;
}
function stampRuin(gen, d, ox, oz, r, ws, WORLD_H, SEA) {
  const seed = ws + 7001 + r.dynasty * 131, h = (x, y, z, k = 0) => hash3(x, y + k, z, seed);
  const y0 = Math.max(gen.col(r.x, r.z).h, SEA + 1), R = r.R, S = R - 1;
  const wallH = Math.max(2, 3 + r.floors), decay = r.decay;
  const wall = blk(r.hazard === 7 ? 'stone_bricks' : r.kind === 'hamlet' ? 'cobblestone' : 'stone_bricks'), cracked = blk('cracked_stone_bricks'), moss = blk('mossy_stone_bricks');
  const kit = r.hazardKit.blocks.map(blk);
  const set = (x, y, z, id) => { const lx = x - ox, lz = z - oz; if (lx < 0 || lx > 15 || lz < 0 || lz > 15 || y < 1 || y >= WORLD_H) return; d[lx + (lz << 4) + (y << 8)] = id; };
  const stoneAt = (x, y, z) => { const t = h(x, y, z, 3); return t < 0.18 + decay * 0.2 ? cracked : t < 0.4 + decay * 0.25 ? moss : wall; };
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const x = ox + lx, z = oz + lz, dx = x - r.x, dz = z - r.z, ax = Math.abs(dx), az = Math.abs(dz);
    if (ax > R || az > R) continue;
    const g = gen.col(x, z).h;
    // level the site: fill to the floor, cut the hill and the trees above it
    for (let y = g + 1; y <= y0; y++) set(x, y, z, blk('cobblestone'));
    for (let y = y0 + 1; y <= y0 + 14; y++) set(x, y, z, 0);
    const edge = Math.max(ax, az);
    // floor of the courtyard, patchy with age
    if (edge <= S) set(x, y0, z, h(x, y0, z, 1) < 0.25 + decay * 0.3 ? blk('gravel') : stoneAt(x, y0, z));
    else { set(x, y0, z, blk(h(x, y0, z, 2) < 0.5 ? 'cobblestone' : 'gravel')); continue; }
    // outer wall ring with a gate on the south side, ragged top by decay
    if (edge === S && !(dz > 0 && ax <= 1)) {
      const hh = Math.round(wallH * (1 - decay * h(x, 0, z, 4) * 0.9));
      for (let y = y0 + 1; y <= y0 + hh; y++) set(x, y, z, stoneAt(x, y, z));
    }
    stampInterior(r, set, h, x, z, dx, dz, ax, az, y0, wallH, wall, kit, decay);
  }
  // centre: the relic chest (+ tablet), walled by obsidian when sealed
  const cx = r.x, cz = r.z, cy = y0 + 1;
  if (r.relicsLeft > 0 || r.sealed) set(cx, cy, cz, blk('chest'));
  set(cx + 1, cy, cz, blk('lore_tablet'));
  if (r.sealed) for (let ex = -2; ex <= 2; ex++) for (let ez = -2; ez <= 2; ez++) { if (Math.max(Math.abs(ex), Math.abs(ez)) !== 2 && !(ex === 0 && ez === 0) && !(ex === 1 && ez === 0)) continue;
    for (let y = y0; y <= y0 + 3; y++) if (!(ex === 0 && ez === 0 && y <= cy) && !(ex === 1 && ez === 0 && y <= cy)) set(cx + ex, y, cz + ez, blk('weeping_obsidian')); }
}
function stampInterior(r, set, h, x, z, dx, dz, ax, az, y0, wallH, wall, kit, decay) {
  const e = Math.max(ax, az);
  // kind features
  if (r.kind === 'temple' && ((ax === 4 || az === 4) && (ax <= 4 && az <= 4)) && (ax === 4 && az === 4 || (ax + az) % 2 === 0) && h(x, 5, z) > decay * 0.6)
    for (let y = y0 + 1; y <= y0 + wallH + 1; y++) set(x, y, z, blk('stone_bricks'));
  else if (r.kind === 'keep' && e === 5 && h(x, 6, z) > decay * 0.7) for (let y = y0 + 1; y <= y0 + wallH + 3 - Math.floor(h(x, 7, z) * 3); y++) set(x, y, z, wall);
  else if (r.kind === 'dungeon-citadel' && e === 6 && !(dz > 0 && ax <= 1)) { for (let y = y0 + 1; y <= y0 + wallH + 1; y++) set(x, y, z, blk('iron_bars')); }
  else if (r.kind === 'barrow' && e <= 6) { const top = Math.round(Math.sqrt(Math.max(0, 36 - dx * dx - dz * dz))); for (let y = y0 + 1; y <= y0 + top; y++) { const hollow = (ax <= 2 && az <= 2 && y <= y0 + 3) || (ax === 0 && dz > 0 && y <= y0 + 2);   // burial chamber with a south passage
    set(x, y, z, hollow ? 0 : y === y0 + top ? blk('moss_block') : blk('mud')); } }
  else if (r.kind === 'hamlet' && ((ax >= 5 && ax <= 8 && az >= 5 && az <= 8 && (ax === 5 || ax === 8 || az === 5 || az === 8)))) for (let y = y0 + 1; y <= y0 + 2 - (h(x, 8, z) < decay ? 1 : 0); y++) if (h(x, y, z, 9) > decay * 0.5) set(x, y, z, blk('cobblestone'));
  // hazards by cause: scatter from the kit; a ring or pits for the dramatic ones
  const t = h(x, 11, z), cause = r.hazard;
  if (e > 1 && e < R_SCATTER(r)) {
    if (cause === 5 && e === 8 && h(x, 12, z) < 0.35) set(x, y0, z, blk('lava'));                      // rite circle: pits of lava in the floor
    else if (cause === 6 && t < 0.2 && e > 2) { set(x, y0, z, blk('water')); }                                // drowned: standing pools
    else if (cause === 2 && t < 0.05) set(x, y0, z, blk('weeping_obsidian'));
    else if (cause === 4 && Math.abs(dx - dz * 0.5) < 1) set(x, y0, z, blk('gravel'));                       // the rift line
    else if (t > 0.97 && cause !== 7) { const s = kit[Math.floor(h(x, 13, z) * kit.length) % kit.length]; if (s && s !== blk('lava') && s !== blk('water')) set(x, y0 + 1, z, s); }
  }
  if (cause === 7 && e === 3 && ax === az) set(x, y0 + 1, z, blk('torch'));
}
const R_SCATTER = (r) => r.R - 1;

// ---------------------------------------------------------------------- queries (tablets and chests)
/** the tablet text at a lore ruin (loreAt shape) or null */
export function tabletAt(ws, x, z) {
  const r = ruinNear(ws >>> 0, x, z, 2); if (!r) return null;
  const k = Math.abs(hash3(x, 0, z, ws) * 1e6) | 0;
  return { id: 'lore_ruin:' + r.dynasty + ':' + k, kind: 'lore_ruin', title: r.name, pages: r.pages.slice(0, 5), story: { who: r.dyn.name, event: r.cause, state: 'ruin' }, curse: r.curse, hazard: r.hazardKit.name };
}
/** chest contents at a lore ruin: the relics still lying there as stacks { id, n, name, dp, pe? } (null when this chest is not a lore ruin's) */
export function lootAt(ws, x, y, z) {
  const r = ruinNear(ws >>> 0, x, z, 1); if (!r || Math.abs(x - r.x) > 1 || Math.abs(z - r.z) > 1) return null;
  const out = r.relics.map((rl, slot) => {
    const id = blk(RELIC_ITEM[rl.kind]) || blk('old_coin'), st = { id, n: 1, slot, name: rl.name, dp: rl.propIds.slice(), text: rl.blurb };
    if (ch.available()) { const e = enchant(ws >>> 0, rl.enchantSeed >>> 0, { tier: rl.tier, catalyst: 'relic dust' }); if (e) st.pe = { t: e.title, s: e.primaryId, s2: e.secondary ? SCHOOLS.indexOf(e.secondary) : -1, p: e.potency, i: e.instability, w: e.power, k: e.tier, r: e.runes.map(q => q.id), c: e.curses.map(q => q.id), y: e.synergies.map(q => q.id), f: e.forgotten, seed: rl.enchantSeed >>> 0 }; }
    return st;
  });
  if (r.relicsLeft < 1) out.push({ id: blk('old_coin'), n: 2 + (hash3(r.x, 0, r.z, ws) * 6 | 0), slot: 13 });
  return out;
}
/** test hook */
export const _reset = () => memo.clear();
