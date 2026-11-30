// Far entities: the living things beyond chunk range, drawn by the LOD as cheap boxes through the structure
// instancing (src/lod.js fillStructs): one small box per soldier (a 0.6 x 1.8 column in the faction's colour), a
// banner pole where a group is 6 or more, so an empire's patrols marching across a valley, the garrison at a camp
// and the muster outside a seat read from kilometres away like the castles do. Inside loaded chunks the real
// entities take over (the struct shader collapses boxes whose chunk is shown).
// Providers: any system can register one (villagers, animals, raids): (game, px, pz, range, out) pushes
// { x, z, n, kind, col, colB } groups into out. The empire provider here reads src/empires (EMPIRES.sim.E).
// Box record (BOX_F floats, see src/lod/structures.js): cx, cz, hx, hz, y0, y1, wallRGB, topRGB, roofH, angle, glow, 0
import { BOX_F } from './structures.js';
// round 12 (perf builder: Math.hypot allocates on every call in V8, 24-46 MB/s of garbage in flight): sqrt in the per-frame paths
const hypR = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);

const providers = [];
export function registerFarProvider(fn) { if (typeof fn === 'function' && !providers.includes(fn)) providers.push(fn); }

const pack = (r, g, b) => Math.round(Math.min(1, r) * 255) * 65536 + Math.round(Math.min(1, g) * 255) * 256 + Math.round(Math.min(1, b) * 255);
// faction colours (coat / banner); unknown factions get a colour from their name
const FACTION = {
  gilded_hoard: [[0.78, 0.55, 0.16], [0.95, 0.75, 0.2]], silt_throne_vale: [[0.36, 0.42, 0.3], [0.2, 0.55, 0.3]],
  shuttered_court_isles: [[0.5, 0.48, 0.62], [0.8, 0.8, 0.95]], unbelled_host: [[0.3, 0.3, 0.34], [0.6, 0.1, 0.1]],
};
const hashCol = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 2654435761) >>> 0; return [[0.3 + (h & 255) / 512, 0.3 + ((h >> 8) & 255) / 512, 0.3 + ((h >> 16) & 255) / 512], [0.5 + (h & 255) / 512, 0.3, 0.3]]; };
export const factionColours = (f) => FACTION[f] || hashCol(String(f || 'host'));
const hash = (x, z) => { let k = (x * 374761393 + z * 668265263) | 0; k = Math.imul(k ^ (k >>> 13), 1274126177); return ((k ^ (k >>> 16)) >>> 0) / 4294967296; };

// ---- the empire provider: patrols on the move, camp garrisons, the muster outside each seat ----
let EMP = null, empTried = false;
function empires() {
  if (!empTried) { empTried = true; import('../empires/index.js').then(m => { EMP = m.EMPIRES; }, () => {}); }   // dynamic: no import cycle with main.js
  return EMP?.sim?.E || null;
}
export function empireGroups(game, px, pz, range, out) {
  const E = empires(); if (!E) return;
  const list = Array.isArray(E) ? E : (E instanceof Map ? [...E.values()] : Object.values(E));
  for (const e of list) {
    if (!e || e.realm) continue;                                     // other realms: not in this sky
    const [col, colB] = factionColours(e.faction);
    const near = (x, z) => hypR(x - px, z - pz) <= range;
    for (const p of e.patrols || []) if (!p.live && p.n > 0 && near(p.x, p.z)) out.push({ x: p.x, z: p.z, n: Math.min(p.n, 12), kind: 'patrol', col, colB, dir: Math.atan2((p.gz ?? p.z) - p.z, (p.gx ?? p.x) - p.x) });
    for (const c of e.camps || []) if (near(c.x, c.z)) out.push({ x: c.x, z: c.z + 14, n: Math.min(c.garrison || 6, 12), kind: 'camp', col, colB });
    if (e.army > 0 && e.woke >= 0 && near(e.x, e.z)) out.push({ x: e.x, z: e.z + 44, n: Math.min(e.army, 24), kind: 'muster', col, colB });   // the standing army drilling south of the walls
  }
}
registerFarProvider(empireGroups);

// -> Float32Array of box records (or null): every provider's groups laid out as soldiers on the ground
export function farEntityBoxes(game, px, pz, range, max = 1200) {
  const groups = [];
  for (const f of providers) { try { f(game, px, pz, range, groups); } catch { /* a provider's error never costs the far view */ } }
  if (!groups.length) return null;
  const gen = game.gen || game.world?.gen, dim = game.world?.dim || 0;
  const ground = (x, z) => { try { const q = gen?.lodSample?.(dim, x, z); if (!q) return null; return q.water > q.h ? null : q.h + 1; } catch { return null; } };
  const out = [];
  let n = 0;
  for (const g of groups) {
    if (!(g.n > 0) || hypR(g.x - px, g.z - pz) > range) continue;   // providers may ignore the range
    const wall = pack(...g.col), top = pack(g.col[0] * 0.7, g.col[1] * 0.6, g.col[2] * 0.55), banner = pack(...g.colB);
    const rows = Math.ceil(Math.sqrt(g.n)), dir = g.dir ?? 0, c = Math.cos(dir), s = Math.sin(dir);
    for (let i = 0; i < g.n && n < max; i++) {
      const r = Math.floor(i / rows), q = i % rows, jx = (hash(g.x + i, g.z) - 0.5) * 0.6, jz = (hash(g.z - i, g.x) - 0.5) * 0.6;
      const lx = (q - (rows - 1) / 2) * 1.6 + jx, lz = (r - (rows - 1) / 2) * 1.6 + jz;      // a loose block, facing the way they march
      const x = g.x + lx * c - lz * s, z = g.z + lx * s + lz * c, y = ground(x, z);
      if (y === null) continue;
      out.push(x, z, 0.3, 0.3, y, y + 1.8, wall, top, 0, dir, 0, 0); n++;
    }
    if (g.n >= 6 && n < max) { const y = ground(g.x, g.z); if (y !== null) { out.push(g.x, g.z, 0.12, 0.12, y, y + 4.2, wall, wall, 0, 0, 0, 0); out.push(g.x + 0.7, g.z, 0.7, 0.08, y + 3.1, y + 4.1, banner, banner, 0, dir, 0, 0); n += 2; } }   // banner pole + cloth
  }
  if (!out.length) return null;
  if (out.length % BOX_F) throw new Error('farEntityBoxes: record size');
  return new Float32Array(out);
}
