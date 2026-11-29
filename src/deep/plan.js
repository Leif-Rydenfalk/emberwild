// The Deep, the plan: where everything below the floor of the world is, as pure functions of (seed, grid cell).
// No voxels here (src/deep/index.js emits them per section). Every lookup is a small cached hash of a grid cell, so
// any section anywhere, any depth, asks only the few cells around it and nothing is stored until visited.
//
//   y -1025 .. -1032   the bedrock floor of the world (ordinary bedrock, ragged on top, solid below -1029)
//   y <= -1041         the Deep: levels of 16 blocks, level k = section cy -66 - k, floor at y LEVEL0_Y - 16 k, forever
//
//   levels     an endless maze per level (8-block cells, bond percolation above the threshold: one infinite web)
//              in districts of 64 x 64 blocks x 4 levels, each with a theme (halls, crypts, markets, forges, temples,
//              libraries, prisons, cisterns, warrens, barracks); stair wells join one level to the next
//   caverns    cathedral caverns (256-block cells x 12 levels): ribbed domes, twin colonnades, an altar
//   abysses    chasms (1024-block cells x 96 levels) hundreds of blocks deep with a lava floor and bridges across
//   cities     deep cities (768-block cells x 32 levels): a domed cavern, walls and gates, towers with floors and
//              walkways, a market plaza and a great shaft down to the city below
//   roads      tunnels between neighbouring cities (x and z neighbours, and a diagonal sometimes), and from a city
//              shaft's foot to the city below: the trade network
//   shafts     great stair shafts through tens to hundreds of levels (320-block cells x 128 levels), a door on
//              every level; and the entrance shafts from the surface (src/deep/entrances.js)
import { hash3 } from '../noise.js';

export const SEAL_TOP = -1025, SEAL_SOLID = -1029, SEAL_BOT = -1032;
export const SEAL_CY = -65, LEVEL0_CY = -66, LEVEL0_Y = -1056, LH = 16;
export const levelFloor = k => LEVEL0_Y - LH * k;
export const levelOfY = y => LEVEL0_CY - Math.floor(y / 16);   // valid for y <= -1041
export const isDeepY = y => y <= LEVEL0_Y + 15;
export const mod = (a, n) => ((a % n) + n) % n;

export const CELL = 8, DISTRICT = 64, DISTRICT_L = 4;
export const THEMES = ['hall', 'crypt', 'market', 'forge', 'temple', 'library', 'prison', 'cistern', 'warren', 'barracks'];
// room share, edge-open share, room heights, who lives there (mob pools for the living system)
export const THEME = {
  hall:     { room: 0.7, open: 0.68, h: [7, 13] },
  crypt:    { room: 0.55, open: 0.58, h: [4, 6] },
  market:   { room: 0.75, open: 0.72, h: [6, 9] },
  forge:    { room: 0.6, open: 0.62, h: [6, 10] },
  temple:   { room: 0.6, open: 0.6, h: [8, 14] },
  library:  { room: 0.6, open: 0.6, h: [6, 9] },
  prison:   { room: 0.5, open: 0.56, h: [4, 6] },
  cistern:  { room: 0.6, open: 0.6, h: [6, 11] },
  warren:   { room: 0.45, open: 0.6, h: [4, 6] },
  barracks: { room: 0.6, open: 0.62, h: [5, 7] },
};
export const ROLE = { market: 'trade', forge: 'trade', warren: 'folk', barracks: 'guard', temple: 'cult', prison: 'guard', crypt: 'dead', hall: 'guard', library: 'cult', cistern: 'none' };

function lru(m, k, v, max) { if (m.size >= max) m.delete(m.keys().next().value); m.set(k, v); return v; }
export function cacheOf(g) { return g._deepC || (g._deepC = { cell: new Map(), city: new Map(), cav: new Map(), aby: new Map(), sh: new Map(), links: new Map(), ent: new Map() }); }
const H = (g, a, b, c, k) => hash3(a, b, c, (g.seed | 0) + k);

// ---------------- levels: districts, cells, edges ----------------
export function themeAt(g, x, z, k) {
  const dx = Math.floor(x / DISTRICT), dz = Math.floor(z / DISTRICT), dl = Math.floor(k / DISTRICT_L);
  return THEMES[Math.floor(H(g, dx, dl, dz, 71001) * THEMES.length)];
}
// the edge between cell (gx, gz) and (gx + 1, gz) on level k (ax 0), or (gx, gz) and (gx, gz + 1) (ax 1)
function edge(g, gx, gz, k, ax) {
  const t = THEME[themeAt(g, gx * CELL, gz * CELL, k)];
  return H(g, gx * 2 + ax, k, gz, 71011) < t.open;
}
// one maze cell: { solid, room, h, theme, e (1 +x, 2 -x, 4 +z, 8 -z) }
export function cellAt(g, k, gx, gz) {
  const C = cacheOf(g).cell, key = gx + ',' + gz + ',' + k;
  let c = C.get(key);
  if (c) return c;
  const theme = themeAt(g, gx * CELL, gz * CELL, k), t = THEME[theme];
  const e = (edge(g, gx, gz, k, 0) ? 1 : 0) | (edge(g, gx - 1, gz, k, 0) ? 2 : 0) | (edge(g, gx, gz, k, 1) ? 4 : 0) | (edge(g, gx, gz - 1, k, 1) ? 8 : 0);
  const room = e !== 0 && H(g, gx, k, gz, 71021) < t.room;
  const h = room ? t.h[0] + Math.floor(H(g, gx, k, gz, 71023) * (t.h[1] - t.h[0] + 1)) : 4;
  c = { solid: e === 0, room, h, theme, e, gx, gz, k };
  return lru(C, key, c, 60000);
}
// a stair well from level k down to level k + 1 in this cell (both cells open)
export function stairAt(g, k, gx, gz) {
  if (k < 0 || H(g, gx, k, gz, 71031) >= 0.06) return false;
  return !cellAt(g, k, gx, gz).solid && !cellAt(g, k + 1, gx, gz).solid;
}

// ---------------- cathedral caverns ----------------
export const CAV_XZ = 256, CAV_L = 12;
export function cavernAt(g, gx, gj, gz) {
  const C = cacheOf(g).cav, key = gx + ',' + gj + ',' + gz;
  if (C.has(key)) return C.get(key);
  let c = null;
  if (gj >= 0 && H(g, gx, gj, gz, 72001) < 0.2) {
    const h = q => H(g, gx, gj, gz, 72010 + q);
    const kf = gj * CAV_L + 8 + Math.floor(h(1) * 4), room = LH * (kf - gj * CAV_L) - 8;
    const rx = Math.round(28 + h(2) * 34), rz = Math.round(28 + h(3) * 34);
    c = { kind: 'cavern', x: Math.round(gx * CAV_XZ + 70 + h(4) * (CAV_XZ - 140)), z: Math.round(gz * CAV_XZ + 70 + h(5) * (CAV_XZ - 140)), kf, fy: levelFloor(kf), rx, rz, hc: Math.min(room, Math.round(36 + h(6) * 60)), id: (gx * 7349 + gj * 1031 + gz * 9173) | 0 };
  }
  return lru(C, key, c, 4000);
}

// ---------------- abysses ----------------
export const ABY_XZ = 1024, ABY_L = 96;
export function abyssAt(g, gx, gj, gz) {
  const C = cacheOf(g).aby, key = gx + ',' + gj + ',' + gz;
  if (C.has(key)) return C.get(key);
  let a = null;
  if (gj >= 0 && H(g, gx, gj, gz, 73001) < 0.45) {
    const h = q => H(g, gx, gj, gz, 73010 + q), ax = h(1) < 0.5 ? 0 : 1, len = Math.round(400 + h(2) * 500);
    const kA = gj * ABY_L + 2 + Math.floor(h(3) * 30), kB = kA + 20 + Math.floor(h(4) * 40);
    const ox = gx * ABY_XZ, oz = gz * ABY_XZ;
    a = { kind: 'abyss', ax, a0: (ax === 0 ? ox : oz) + 60 + Math.round(h(5) * (ABY_XZ - 120 - len)), len, p0: (ax === 0 ? oz : ox) + 200 + Math.round(h(6) * (ABY_XZ - 400)),
      w: Math.round(8 + h(7) * 12), kA, kB, top: levelFloor(kA) + 15, bot: levelFloor(kB), ph1: h(8) * 6.283, ph2: h(9) * 6.283, id: (gx * 5323 + gj * 811 + gz * 6007) | 0 };
  }
  return lru(C, key, a, 2000);
}
export const abyssCentre = (a, t) => a.p0 + 18 * Math.sin(t / 61 + a.ph1) + 9 * Math.sin(t / 23 + a.ph2);
export const abyssHalf = (a, t) => { const e = Math.min(t - a.a0, a.a0 + a.len - t); return e < 0 ? -1 : a.w * Math.min(1, e / 40 + 0.15); };
export const bridgeAt = (g, a, m, k) => H(g, a.id, m, k, 73101) < 0.5;
export const BRIDGE_EVERY = 37;

// ---------------- cities and their roads ----------------
export const CITY_XZ = 768, CITY_L = 32;
export function cityAt(g, gx, gj, gz) {
  const C = cacheOf(g).city, key = gx + ',' + gj + ',' + gz;
  if (C.has(key)) return C.get(key);
  let c = null;
  if (gj >= 0 && H(g, gx, gj, gz, 74001) < 0.55) {
    const h = q => H(g, gx, gj, gz, 74010 + q);
    const kf = gj * CITY_L + 10 + Math.floor(h(1) * 12), room = LH * (kf - gj * CITY_L) - 12;
    const R = Math.round(60 + h(2) * 60);
    c = { kind: 'city', gx, gj, gz, x: Math.round(gx * CITY_XZ + 150 + h(3) * (CITY_XZ - 300)), z: Math.round(gz * CITY_XZ + 150 + h(4) * (CITY_XZ - 300)), kf, fy: levelFloor(kf), R,
      hd: Math.min(room, Math.round(56 + h(5) * 80)), id: (gx * 92821 + gj * 3121 + gz * 68917 + 7) | 0, wealth: h(6), size: R > 100 ? 'great' : R > 80 ? 'city' : 'town' };
    c.name = cityName(c.id);
  }
  return lru(C, key, c, 4000);
}
const SYL = ['Ur', 'Mor', 'Gal', 'Vesh', 'Kar', 'Thul', 'Nag', 'Sorr', 'Ix', 'Dral', 'Uth', 'Zel', 'Grav', 'Ost', 'Mal', 'Khar'];
const END = ['goth', 'mire', 'deep', 'hollow', 'maw', 'rest', 'vault', 'spire', 'grave', 'throne', 'reach', 'gate'];
export function cityName(id) { const a = (id >>> 0) % SYL.length, b = (a + 1 + ((id >>> 4) >>> 0) % (SYL.length - 1)) % SYL.length, c = ((id >>> 8) >>> 0) % END.length; return SYL[a] + SYL[b].toLowerCase() + ' ' + END[c].charAt(0).toUpperCase() + END[c].slice(1); }

// a road tunnel between two points (floors fa, fb); the centre line is straight, the floor steps evenly
function road(ax, az, fa, bx, bz, fb, id, kind) {
  const dx = bx - ax, dz = bz - az, len = Math.max(1, Math.hypot(dx, dz));
  return { kind, ax, az, fa, bx, bz, fb, ux: dx / len, uz: dz / len, len, id,
    x0: Math.min(ax, bx) - 5, x1: Math.max(ax, bx) + 5, z0: Math.min(az, bz) - 5, z1: Math.max(az, bz) + 5, y0: Math.min(fa, fb) - 1, y1: Math.max(fa, fb) + 7 };
}
const edgePt = (c, ux, uz) => [Math.round(c.x + ux * (c.R - 2)), Math.round(c.z + uz * (c.R - 2))];
// the roads and the great shaft of a city (its own: links to +x, +z, +x+z neighbours and down to the city below)
export function cityLinks(g, c) {
  const L = cacheOf(g).links, key = c.gx + ',' + c.gj + ',' + c.gz;
  if (L.has(key)) return L.get(key);
  const out = { roads: [], shaft: null };
  const link = (o, kind) => {
    if (!o) return;
    const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d;
    const [ax, az] = edgePt(c, ux, uz), [bx, bz] = edgePt(o, -ux, -uz);
    out.roads.push(road(ax, az, c.fy, bx, bz, o.fy, c.id * 3 + out.roads.length, kind));
  };
  link(cityAt(g, c.gx + 1, c.gj, c.gz), 'road');
  link(cityAt(g, c.gx, c.gj, c.gz + 1), 'road');
  if (H(g, c.gx, c.gj, c.gz, 74101) < 0.3) link(cityAt(g, c.gx + 1, c.gj, c.gz + 1), 'road');
  // the great shaft in the plaza, down to the city below (then a road from its foot), or into the levels
  const below = cityAt(g, c.gx, c.gj + 1, c.gz);
  const a = 4, toward = below ? [below.x - c.x, below.z - c.z] : [1, 0];
  const ph = Math.abs(toward[0]) >= Math.abs(toward[1]) ? (toward[0] >= 0 ? 0 : 8) : (toward[1] >= 0 ? 12 : 4);
  const yBot = below ? below.fy : levelFloor(c.kf + 12 + Math.floor(H(g, c.gx, c.gj, c.gz, 74103) * 20));
  out.shaft = { kind: 'city_shaft', x: c.x, z: c.z, a, yTop: c.fy, yBot, ph, doors: true, wall: 'dread_bricks', parapet: true, id: c.id };
  if (below) {
    const [ex, ez] = doorDir(ph), sx = c.x + ex * (a + 2), sz = c.z + ez * (a + 2);
    const dx = below.x - sx, dz = below.z - sz, d = Math.hypot(dx, dz) || 1, [bx, bz] = edgePt(below, -dx / d, -dz / d);
    out.roads.push(road(sx, sz, below.fy, bx, bz, below.fy, c.id * 3 + 7, 'deep_road'));
  }
  return lru(L, key, out, 4000);
}
// the step at the top of a helix faces this way (see index.js shaftVoxel): ph 0 +x, 4 -z, 8 -x, 12 +z
export const doorDir = ph => ph === 0 ? [1, 0] : ph === 4 ? [0, -1] : ph === 8 ? [-1, 0] : [0, 1];

// ---------------- great shafts ----------------
export const SH_XZ = 320, SH_L = 128;
export function greatShaftAt(g, gx, gj, gz) {
  const C = cacheOf(g).sh, key = gx + ',' + gj + ',' + gz;
  if (C.has(key)) return C.get(key);
  let s = null;
  if (gj >= 0 && H(g, gx, gj, gz, 75001) < 0.5) {
    const h = q => H(g, gx, gj, gz, 75010 + q), kTop = gj * SH_L + Math.floor(h(1) * 64), n = 30 + Math.floor(h(2) * 170);
    s = { kind: 'great_shaft', x: Math.round(gx * SH_XZ + 40 + h(3) * (SH_XZ - 80)), z: Math.round(gz * SH_XZ + 40 + h(4) * (SH_XZ - 80)), a: 2 + Math.floor(h(5) * 4),
      yTop: levelFloor(kTop), yBot: levelFloor(kTop + n), ph: [0, 4, 8, 12][Math.floor(h(6) * 4)], doors: true, wall: 'dread_bricks', id: (gx * 6151 + gj * 997 + gz * 4583) | 0 };
  }
  return lru(C, key, s, 4000);
}

// ---------------- everything near a box ----------------
const levelsOf = (y0, y1) => [Math.max(0, levelOfY(Math.min(y1, LEVEL0_Y + 15))), Math.max(0, levelOfY(y0))];
export function featuresNear(g, x0, y0, z0, x1, y1, z1) {
  const out = { caverns: [], abysses: [], cities: [], roads: [], shafts: [] };
  if (y0 > LEVEL0_Y + 15) return out;
  const [kLo, kHi] = levelsOf(y0, y1);
  const span = (S, pad, f) => { for (let gx = Math.floor((x0 - pad) / S); gx <= Math.floor((x1 + pad) / S); gx++) for (let gz = Math.floor((z0 - pad) / S); gz <= Math.floor((z1 + pad) / S); gz++) f(gx, gz); };
  // caverns
  for (let gj = Math.floor(kLo / CAV_L); gj <= Math.floor(kHi / CAV_L); gj++) span(CAV_XZ, 0, (gx, gz) => {
    const c = cavernAt(g, gx, gj, gz);
    if (c && c.x + c.rx >= x0 && c.x - c.rx <= x1 && c.z + c.rz >= z0 && c.z - c.rz <= z1 && c.fy - 1 <= y1 && c.fy + c.hc >= y0) out.caverns.push(c);
  });
  // abysses (a chasm wanders up to 27 blocks off its line)
  for (let gj = Math.floor(kLo / ABY_L); gj <= Math.floor(kHi / ABY_L); gj++) span(ABY_XZ, 0, (gx, gz) => {
    const a = abyssAt(g, gx, gj, gz); if (!a || a.bot - 3 > y1 || a.top < y0) return;
    const [t0, t1, p0, p1] = a.ax === 0 ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
    if (t1 < a.a0 || t0 > a.a0 + a.len || p1 < a.p0 - 27 - a.w - 8 || p0 > a.p0 + 27 + a.w + 8) return;
    out.abysses.push(a);
  });
  // cities, their roads and shafts (a road runs up to two cells across; a shaft at most 32 levels + 20 down)
  const cities = new Set();
  for (let gj = Math.floor(kLo / CITY_L) - 1; gj <= Math.floor(kHi / CITY_L); gj++) span(CITY_XZ, CITY_XZ * 1.5, (gx, gz) => {
    const c = cityAt(g, gx, gj, gz); if (!c) return;
    const L = cityLinks(g, c);
    if (c.x + c.R >= x0 && c.x - c.R <= x1 && c.z + c.R >= z0 && c.z - c.R <= z1 && c.fy - 1 <= y1 && c.fy + c.hd >= y0) cities.add(c);
    for (const r of L.roads) if (r.x1 >= x0 && r.x0 <= x1 && r.z1 >= z0 && r.z0 <= z1 && r.y1 >= y0 && r.y0 <= y1) out.roads.push(r);
    const s = L.shaft; if (s && shaftTouches(s, x0, y0, z0, x1, y1, z1)) out.shafts.push(s);
  });
  out.cities = [...cities];
  for (let gj = Math.floor(kLo / SH_L) - 2; gj <= Math.floor(kHi / SH_L); gj++) span(SH_XZ, 0, (gx, gz) => {
    const s = greatShaftAt(g, gx, gj, gz); if (s && shaftTouches(s, x0, y0, z0, x1, y1, z1)) out.shafts.push(s);
  });
  return out;
}
export const shaftTouches = (s, x0, y0, z0, x1, y1, z1) => s.x + s.a + 10 >= x0 && s.x - s.a - 10 <= x1 && s.z + s.a + 10 >= z0 && s.z - s.a - 10 <= z1 && s.yBot <= y1 && s.yTop + 6 >= y0;

// cities within r blocks (3D-ish: same city slab) of a point, for the living system, the sim and the dev tools
export function citiesNear(g, x, y, z, r) {
  const out = [];
  if (y > LEVEL0_Y + 15) return out;
  const k = levelOfY(y), gj0 = Math.floor(k / CITY_L);
  for (let gj = gj0 - 1; gj <= gj0 + 1; gj++) for (let gx = Math.floor((x - r) / CITY_XZ); gx <= Math.floor((x + r) / CITY_XZ); gx++) for (let gz = Math.floor((z - r) / CITY_XZ); gz <= Math.floor((z + r) / CITY_XZ); gz++) {
    const c = cityAt(g, gx, gj, gz); if (c && Math.hypot(c.x - x, c.z - z) <= r + c.R && Math.abs(c.fy - y) <= r + c.hd) out.push(c);
  }
  return out;
}
