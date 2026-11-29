// Life attracts life (Leif: "when you build life, more and more plants start showing up, and based on the other
// properties they're bad, good or mixed plants"). A slow step driven by the area field (src/magic/field.js):
// where the `life` aspect is high, plants appear by themselves on suitable natural ground nearby; the species
// follows the field's other aspects: warm, lit, comfortable places grow healthy flowers, herbs and berry bushes;
// dark and decaying ones thorny, ashen, withered or poisonous kinds; places strong in both grow strange glowing
// hybrids. Every new plant radiates life itself, so a garden feeds itself, but the rate saturates (local
// density, a cap per 16x16 area that slowly recovers) so it never overruns a build. Never inside a building,
// never on floors, paths the player walks, or anything but soil (moss on natural stone, vines under natural
// canopy); it only fills air, never breaks a block. Pure logic.
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { FLOWERS } from '../flora/plants.js';
import { hash3 } from '../noise.js';
import { secKey } from '../chunkstore.js';

export const LIFE = { MIN: 0.05, RATE: 0.04, AREA_CAP: 24, LOCAL_MAX: 6, REACH: 16, RECOVER: 12000, ATTEMPTS: 3 };
const SOIL_N = ['grass', 'dirt', 'coarse_dirt', 'moss_block', 'forest_floor', 'rich_soil', 'withered_grass', 'ashsoil', 'needle_floor'];
const STONE_N = ['stone', 'cobblestone', 'mossy_cobblestone', 'andesite', 'granite', 'diorite', 'tuff'];
const CANOPY = id => { const d = BLOCKS[id]; return !!d && (!!d.leaves || /_leaves(_\d+)?$|_log$/.test(d.name)); };
// species lists by mood (repeats = weight); flowers come from the flora registry (short ones only)
const LISTS = {
  healthy: ['berry_bush', 'berry_bush', 'blossom_shrub', 'blossom_shrub', 'desert_sage', 'desert_sage', 'fern', 'fern', 'fern', 'oak_sapling', 'birch_sapling'],
  healthyShade: ['fern', 'fern', 'tan_cap', 'chanterelle', 'chanterelle'],
  withered: ['ashen_tuft', 'ashen_tuft', 'ashen_tuft', 'withered_shrub', 'withered_shrub', 'withered_shrub', 'dead_bush', 'dead_bush', 'dead_bush', 'bramble_bush_0', 'bramble_bush_0'],
  witheredShade: ['spotted_toadstool', 'spotted_toadstool', 'ink_cap', 'ink_cap', 'ashen_tuft'],
  hybrid: ['glowfern', 'glowfern'],
  hybridShade: ['glowshroom', 'violet_glowcap', 'glowfern'],
};
let SETS = null, setsN = -1;
export function lifeSets() {
  const n = Object.keys(B).length;
  if (SETS && n === setsN) return SETS;
  setsN = n; SETS = {};
  for (const k in LISTS) SETS[k] = LISTS[k].map(x => B[x]).filter(id => id !== undefined && BLOCKS[id]);
  const short = FLOWERS.filter(f => !f.top && BLOCKS[f.id] && !BLOCKS[f.id].tall);
  SETS.healthy.push(...short.filter(f => !f.magic).map(f => f.id));       // plain flowers are the bulk of a healthy garden
  SETS.hybrid.push(...short.filter(f => f.magic).map(f => f.id));
  SETS.soil = new Set(SOIL_N.map(x => B[x]).filter(x => x !== undefined));
  SETS.stone = new Set(STONE_N.map(x => B[x]).filter(x => x !== undefined));
  SETS.all = new Set(Object.values(SETS).flatMap(v => Array.isArray(v) ? v : []).concat([B.moss_carpet, B.hanging_vine, B.glow_vine].filter(x => x !== undefined)));
  SETS.healthyKeys = new Set(SETS.healthy.concat(SETS.healthyShade)); SETS.witheredKeys = new Set(SETS.withered.concat(SETS.witheredShade)); SETS.hybridKeys = new Set(SETS.hybrid.concat(SETS.hybridShade));
  return SETS;
}
// was this voxel written after generation (a player edit, or anything set since)? FakeWorld: its edit map
export function editedAt(w, x, y, z) {
  if (w.editedAt) return w.editedAt(x, y, z);
  if (w.modified instanceof Map) { const mm = w.modified.get((w.dim | 0) + '|' + secKey(x >> 4, y >> 4, z >> 4)); return !!mm && mm.has((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)); }
  if (w.m instanceof Map && w.key) return w.m.has(w.key(x, y, z));
  return false;
}
export function freshLifeState() { return { areas: new Map(), trod: [], trodSet: new Set(), placed: 0 }; }
// remember where players walk (their paths stay clear)
export function tread(state, x, z) {
  const k = Math.floor(x) + ',' + Math.floor(z); if (state.trodSet.has(k)) return;
  state.trod.push(k); state.trodSet.add(k);
  if (state.trod.length > 2048) state.trodSet.delete(state.trod.shift());
}
const trodNear = (state, x, z) => { for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (state.trodSet.has((x + dx) + ',' + (z + dz))) return true; return false; };
function area(state, dim, x, z, now) {
  const k = dim + '|' + (x >> 4) + ',' + (z >> 4);
  let a = state.areas.get(k);
  if (!a) { a = { n: 0, t: now }; state.areas.set(k, a); }
  const steps = Math.floor((now - a.t) / LIFE.RECOVER);
  if (steps > 0) { a.n = Math.max(0, a.n - steps); a.t += steps * LIFE.RECOVER; }
  return a;
}
// the mood of a field: which kind of life it calls
export function lifeMood(f) {
  const g = f.good || 0, d = f.dark || 0;
  if (d > 0.1 && d > g * 1.3) return 'withered';
  if (g > 0.1 && d > 0.1) return 'hybrid';
  return 'healthy';
}

// one growth step around (px, py, pz): -> list of [x, y, z, id] placed
export function lifeStep(world, field, px, py, pz, rng, state, now = 0, seed = 0) {
  const S = lifeSets(), out = [], dim = world.dim | 0;
  for (let at = 0; at < LIFE.ATTEMPTS; at++) {
    const x = Math.floor(px + (rng() * 2 - 1) * LIFE.REACH), z = Math.floor(pz + (rng() * 2 - 1) * LIFE.REACH);
    const gate = rng(), pick = rng();
    // the ground: the highest solid with air above within a band around the player
    let y = null;
    for (let yy = Math.floor(py) + 6; yy >= Math.floor(py) - 10; yy--) {
      const b = world.get(x, yy, z); if (b < 0) break;
      if (b > 0 && BLOCKS[b]?.solid) { if (world.get(x, yy + 1, z) === 0) y = yy; break; }
      if (b > 0 && !BLOCKS[b]?.replaceable) break;
    }
    if (y === null) continue;
    const f = field.soft ? field.soft(x, y + 1, z) : field.at(x, y + 1, z); if (!f) continue;   // a cold field past this tick's budget: another time
    const life = f.asp.life || 0;
    if (life < LIFE.MIN) continue;
    const a = area(state, dim, x, z, now);
    if (a.n >= LIFE.AREA_CAP) continue;
    const p = LIFE.RATE * Math.sqrt((life - LIFE.MIN) / (1 - LIFE.MIN)) * (1 - a.n / LIFE.AREA_CAP);
    if (gate >= p) continue;
    if (f.enclosure >= 0.5 || trodNear(state, x, z)) continue;          // inside a building; a path
    const g = world.get(x, y, z), soil = S.soil.has(g), stone = S.stone.has(g);
    if (!soil && !stone) continue;                                      // floors, roads, anything built
    let shade = false, roofEdited = false;
    for (let u = 2; u <= 9; u++) { const b = world.get(x, y + u, z); if (b > 0 && BLOCKS[b]?.opaque) { shade = true; roofEdited = editedAt(world, x, y + u, z) && !CANOPY(b); break; } }
    if (roofEdited) continue;                                           // under a player's roof or porch
    // grass creeps over bare soil first
    if (g === B.dirt && B.grass !== undefined && f.good >= f.dark) {
      let nb = false; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (world.get(x + dx, y, z + dz) === B.grass) nb = true;
      if (nb && !editedAt(world, x, y, z)) { world.set(x, y, z, B.grass); a.n++; state.placed++; out.push([x, y, z, B.grass]); continue; }
    }
    let n = 0;
    for (let dy = 0; dy <= 2 && n < LIFE.LOCAL_MAX; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const b = world.get(x + dx, y + dy, z + dz); if (b > 0 && (S.all.has(b) || BLOCKS[b]?.shape === 'cross')) n++; }
    if (n >= LIFE.LOCAL_MAX) continue;                                  // saturated: it never overruns
    const mood = lifeMood(f);
    let id, tx = x, ty = y + 1, tz = z;
    if (stone) {
      if (!shade || editedAt(world, x, y, z) || mood === 'withered' || B.moss_carpet === undefined) continue;
      id = B.moss_carpet;
    } else if (shade && pick < 0.25 && mood !== 'withered') {
      // a vine under natural canopy, hanging into open air
      let top = null; for (let u = 2; u <= 9; u++) { const b = world.get(x, y + u, z); if (b > 0) { top = CANOPY(b) && !editedAt(world, x, y + u, z) ? y + u : null; break; } }
      if (top === null || world.get(x, top - 1, z) !== 0 || world.get(x, top - 2, z) !== 0) continue;
      id = mood === 'hybrid' ? B.glow_vine ?? B.hanging_vine : B.hanging_vine; ty = top - 1;
      if (id === undefined) continue;
    } else {
      const list = S[mood + (shade ? 'Shade' : '')]; if (!list?.length) continue;
      // species come in patches (4x4 hash), with a little scatter
      const h = pick < 0.7 ? hash3(x >> 2, 0, z >> 2, (seed | 0) + mood.length * 7919) : rng();
      id = list[Math.floor(h * list.length) % list.length];
    }
    if (world.get(tx, ty, tz) !== 0) continue;
    world.set(tx, ty, tz, id); a.n++; state.placed++; out.push([tx, ty, tz, id]);
  }
  return out;
}
export function saveLife(state) {
  return { areas: [...state.areas].filter(([, a]) => a.n > 0).slice(-4000).map(([k, a]) => [k, a.n, a.t]), trod: state.trod.slice(-2048), placed: state.placed };
}
export function loadLife(o) {
  const s = freshLifeState(); if (!o) return s;
  for (const [k, n, t] of o.areas || []) s.areas.set(k, { n, t });
  for (const k of o.trod || []) { s.trod.push(k); s.trodSet.add(k); }
  s.placed = o.placed || 0;
  return s;
}
