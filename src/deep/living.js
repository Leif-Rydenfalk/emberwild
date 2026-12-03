// The living Deep: who lives in its cities and halls, what their chests hold, the caravans on its roads, and the
// cities as evil settlements of the world's civilization model (src/realm/model.js FLAG.evil | FLAG.deep).
//   deepLootAt(gen, x, y, z)   resolveLoot's answer for a chest below the floor of the world (structures.js asks)
//   deepCitySites(gen, ...)     the deep cities in a box as settlement rows for the civilization model, and their
//                               road tunnels as edges (registerDeepCities adds both to a Settlements/Roads pair)
//   system 'deep'               main thread: residents set down once per city when the player first comes near
//                               (merchants, guards, a cult, the hollowed poor), folk of the halls by district theme
//                               (markets trade, barracks keep guards, temples a cult), and trade caravans walking the
//                               road tunnels between cities (a haggler, a pack beast and guards)
// The places themselves are src/deep/plan.js + index.js; this file only reads them.
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { hash3 } from '../noise.js';
import './depth.js';   // system 'descent': the bell and the words that tell the depth
import { Rand } from '../structgen/core.js';
import { storyFor } from '../structgen/story.js';
import { system } from '../registry.js';
import { SEAL_TOP, isDeepY, levelOfY, levelFloor, cellAt, CELL, ROLE, citiesNear, cityAt, cityLinks, featuresNear, CITY_XZ, CITY_L } from './plan.js';
import { deepInfo, entrancesAround } from './index.js';

// ---------- loot ----------
const FINDS = ['gold_ingot', 'azurite', 'skycrystal', 'heartstone', 'embersteel_scrap', 'old_coin'];
export function deepLootAt(gen, x, y, z) {
  if (!gen?.col || y > SEAL_TOP || !isDeepY(y)) return null;
  const k = levelOfY(y), c = cellAt(gen, k, Math.floor(x / CELL), Math.floor(z / CELL));
  const city = citiesNear(gen, x, y, z, 0).find(q => Math.hypot(q.x - x, q.z - z) < q.R);
  const kind = city ? 'deep_city' : c.theme === 'crypt' ? 'crypt' : c.theme === 'barracks' || c.theme === 'prison' ? 'barracks' : c.theme === 'market' || c.theme === 'warren' ? 'store' : 'deep_city';
  const id = (city ? city.id : hash3(c.gx, k, c.gz, gen.seed | 0) * 1e9) | 0;
  const pseudo = { id, kind, story: storyFor('deep_city', new Rand(id, 9001, gen.seed), {}), palette: null, markers: new Map(), under: [] };
  const tier = Math.min(4, 2 + Math.floor((-y - 1000) / 1500));
  const hints = FINDS.slice(0, 2 + tier).filter(n => B[n] !== undefined).map(n => [n, 2]);
  const ctx = { group: 'cave', y, dist: Math.hypot(x, z), flags: pseudo.story?.flags || {}, kind, living: true, seed: id, depth: -y, tier };
  return { source: 'deep', kind, table: kind, ctx, hints, rotten: false, scene: null, plan: null, pseudo };
}

// ---------- the cities in the civilization model ----------
// settlement rows: { x, z, y, kind (KIND: 2 town, 4 city), flags: evil | deep, seed, name, cx, cz, deepId }; roads: [i, j]
export function deepCitySites(gen, x0, z0, x1, z1, levels = 4) {
  const sites = [], at = new Map(), roads = [];
  for (let gj = 0; gj < levels; gj++) for (let gx = Math.floor(x0 / CITY_XZ); gx <= Math.floor(x1 / CITY_XZ); gx++) for (let gz = Math.floor(z0 / CITY_XZ); gz <= Math.floor(z1 / CITY_XZ); gz++) {
    const c = cityAt(gen, gx, gj, gz); if (!c) continue;
    at.set(c.id, sites.length);
    sites.push({ x: c.x, z: c.z, y: c.fy, kind: c.size === 'town' ? 2 : 4, flags: 32 | 64, seed: c.id, name: c.name, cx: gx, cz: gz, deepId: c.id, R: c.R });
  }
  for (const s of sites) {
    const c = cityAt(gen, s.cx, Math.floor(levelOfY(s.y) / CITY_L), s.cz), L = cityLinks(gen, c);
    for (const r of L.roads) {
      const o = citiesNear(gen, r.bx, r.fb, r.bz, 4).find(q => q.id !== c.id && Math.hypot(q.x - r.bx, q.z - r.bz) <= q.R + 2);
      if (o && at.has(o.id)) roads.push([at.get(c.id), at.get(o.id)]);
    }
  }
  return { sites, roads };
}
// add them to a Settlements / Roads pair (src/realm/model.js); returns the new rows' indices
export function registerDeepCities(S, R, gen, box, people = null) {
  const { sites, roads } = deepCitySites(gen, box.x0, box.z0, box.x1, box.z1, box.levels || 4), first = S.n, idx = [];
  for (const s of sites) {
    const pop = s.kind === 4 ? 600 + (s.seed & 511) : 180 + (s.seed & 127), ppl = people ? people(s.kind) : { child: pop * 0.15, student: pop * 0.05, adult: pop * 0.6, elder: pop * 0.15, wizard: pop * 0.05 };
    idx.push(S.add({ x: s.x, z: s.z, y: s.y, kind: s.kind, flags: s.flags, seed: s.seed, cx: s.cx, cz: s.cz, ...ppl, food: pop * 4, goods: pop * 3, emerald: pop * 0.6, stone: pop * 5, houses: Math.ceil(pop / 4), walls: 0.8, militia: pop * 0.15, prosper: 0.5, light: 0.1, dread: 0.9, link: { deep: s.deepId, name: s.name } }));
  }
  for (const [a, b] of roads) R.add(first + a, first + b);
  return idx;
}

// ---------- residents, hall folk, caravans (main thread) ----------
const CITY_FOLK = { ember_haggler: 5, cinder_thane: 3, reaver: 3, cleaver: 2, hexwright: 1, gloom_magus: 1, hollowed_folk: 4 };
const ROLE_FOLK = { trade: ['ember_haggler', 'ember_haggler', 'reaver'], guard: ['reaver', 'cleaver', 'cinder_thane'], cult: ['hexwright', 'gloom_magus'], folk: ['hollowed_folk', 'hollowed_folk'], dead: [] };
const DONE = new Set(), HALLS = new Set(), CAR = { next: 0, live: [] };
const open = (w, x, y, z) => { const a = w.get(x, y, z), b = w.get(x, y + 1, z), f = w.get(x, y - 1, z); return a === 0 && b === 0 && f > 0 && BLOCKS[f]?.solid !== false && !BLOCKS[f]?.liquid; };
function spot(w, cx, cy, cz, r, rand) {
  for (let t = 0; t < 24; t++) {
    const x = Math.floor(cx + (rand() - 0.5) * 2 * r), z = Math.floor(cz + (rand() - 0.5) * 2 * r);
    for (const dy of [1, 2, 0, 3, -1]) if (open(w, x, cy + dy, z)) return [x, cy + dy, z];
  }
  return null;
}
function settle(g, type, at, home) {
  const e = g.entities.spawn(type, at[0] + 0.5, at[1], at[2] + 0.5); if (!e) return null;
  e.persist = true; e.deep = true; e.ai = e.ai || {}; e.ai.home = home || at;
  return e;
}
export function placeCityResidents(g, c, rand = Math.random) {
  let n = 0;
  const scale = c.size === 'great' ? 1.5 : c.size === 'town' ? 0.7 : 1;
  for (const [type, k] of Object.entries(CITY_FOLK)) for (let q = 0; q < Math.round(k * scale); q++) {
    const inMarket = type === 'ember_haggler', at = spot(g.world, c.x, c.fy, c.z, inMarket ? 20 : c.R * 0.7, rand);
    if (at && (inMarket ? Math.hypot(at[0] - c.x, at[2] - c.z) > 9 : true) && settle(g, type, at)) n++;
  }
  return n;
}
function hallTick(g, p) {
  const k = levelOfY(p.y), gx = Math.floor(p.x / CELL), gz = Math.floor(p.z / CELL), c = cellAt(g.gen, k, gx, gz);
  const key = (c.gx >> 3) + ',' + k + ',' + (c.gz >> 3);   // once per district quarter and level
  if (HALLS.has(key)) return;
  HALLS.add(key); if (HALLS.size > 4000) HALLS.clear();
  const pool = ROLE_FOLK[ROLE[c.theme]] || [];
  if (!pool.length || hash3(gx, k, gz, g.gen.seed | 0) < 0.35) return;
  const fy = levelFloor(k);
  for (let q = 0; q < 2 + (hash3(gx, k, gz, 9) * 3 | 0); q++) { const at = spot(g.world, p.x, fy, p.z, 18, Math.random); if (at && Math.hypot(at[0] - p.x, at[2] - p.z) > 6) settle(g, pool[q % pool.length], at); }
}
// a caravan: comes down the road toward the player from one end, walks to the other
function caravanTick(g, p) {
  if (g.ticks < CAR.next || CAR.live.length) return;
  CAR.next = g.ticks + 2400 + Math.floor(Math.random() * 3600);
  const F = featuresNear(g.gen, Math.floor(p.x) - 24, Math.floor(p.y) - 8, Math.floor(p.z) - 24, Math.floor(p.x) + 24, Math.floor(p.y) + 8, Math.floor(p.z) + 24);
  const r = F.roads[0]; if (!r) return;
  const along = (p.x - r.ax) * r.ux + (p.z - r.az) * r.uz, dir = Math.random() < 0.5 ? 1 : -1, start = along - dir * 28;
  if (start < 2 || start > r.len - 2) return;
  const sx = r.ax + r.ux * start, sz = r.az + r.uz * start, f = Math.round(r.fa + (r.fb - r.fa) * start / r.len);
  const goal = dir > 0 ? [r.bx, r.fb + 1, r.bz] : [r.ax, r.fa + 1, r.az];
  for (const [type, o] of [['reaver', 0], ['ember_haggler', 2], ['ironhorn', 4], ['ember_haggler', 6], ['cleaver', 8]]) {
    const x = Math.floor(sx - r.ux * dir * o), z = Math.floor(sz - r.uz * dir * o);
    for (const dy of [1, 2, 0, 3]) if (open(g.world, x, f + dy, z)) { const e = settle(g, type, [x, f + dy, z]); if (e) { e.caravan = { goal }; e.persist = false; CAR.live.push(e); } break; }
  }
}
function steerCaravans(g) {
  CAR.live = CAR.live.filter(e => !e.dead && g.entities.list.includes(e));
  for (const e of CAR.live) {
    if (e.ai?.target && e.ai.target !== g.player) continue;
    const [gx, , gz] = e.caravan.goal, dx = gx - e.pos.x, dz = gz - e.pos.z, d = Math.hypot(dx, dz);
    if (d < 4) { e.caravan = null; continue; }
    const s = (e.def?.speed || 0.1) * 0.8;
    e.vel.x = dx / d * s; e.vel.z = dz / d * s; e.yaw = Math.atan2(-dx, -dz);
  }
  CAR.live = CAR.live.filter(e => e.caravan);
}
// /deep (cheat): the way down and the places below, for players with cheats and for screenshots
//   /deep            the nearest entrance mouth            /deep level N    that entrance's door on level N
//   /deep city       the plaza of the nearest city below    /deep info       where you are
function deepCommand(a, g) {
  const p = g.player, say = m => g.ui?.chat?.(m, 'sys'), x = Math.floor(p.pos.x), z = Math.floor(p.pos.z);
  const go = (tx, ty, tz) => { p.pos.set(tx + 0.5, ty, tz + 0.5); p.prev?.copy?.(p.pos); p.vel?.set?.(0, 0, 0); p.frozen = true; };
  if (a[0] === 'info') { say(JSON.stringify(deepInfo(g.gen, x, Math.floor(p.pos.y), z))); return; }
  if (a[0] === 'city') {
    const y = Math.min(Math.floor(p.pos.y), levelFloor(12)), c = citiesNear(g.gen, x, y, z, 2000).sort((u, v) => Math.hypot(u.x - x, u.z - z) - Math.hypot(v.x - x, v.z - z))[0];
    if (!c) { say('no city near'); return; }
    go(c.x + 12, c.fy + 1, c.z + 12); say(`${c.name} (${c.size}), y ${c.fy}`); return;
  }
  const e = entrancesAround(g.gen, x, z, 4000)[0];
  if (!e) { say('no way down within 4000 blocks'); return; }
  if (a[0] === 'level') { const k = Math.max(0, +a[1] || 0), fy = levelFloor(k); if (fy < e.yBot) { say('that stair ends at y ' + e.yBot); return; } go(e.x + e.a + 3, fy + 1, e.z); say(`level ${k}, y ${fy + 1}`); return; }
  go(e.x + e.a + 3, e.yTop + 1, e.z); say(`a way down by the ${e.host} at ${e.x} ${e.z}`);
}
system({
  name: 'deep',
  tick(g) {
    if (g.mods?.commands && !g.mods.commands.deep) g.mods.commands.deep = { fn: deepCommand, help: '/deep [city|level N|info]', mod: 'deep', cheat: true };
    if (!g.gen?.col || g.world?.dim !== 0) return;
    const p = g.player?.pos; if (!p || p.y > SEAL_TOP) { if (g.deepAmbience) g.deepAmbience = null; return; }
    if (CAR.live.length) steerCaravans(g);
    if (g.ticks % 40 !== 23) return;
    g.deepAmbience = deepInfo(g.gen, Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));   // for the sound builder: where, level, theme, city
    if (!isDeepY(p.y)) return;
    for (const c of citiesNear(g.gen, p.x, p.y, p.z, 64)) {
      const kept = g.meta ? (g.meta.deepDone ||= {}) : null, k = g.gen.seed + ':' + c.id;
      if (DONE.has(k) || kept?.[c.id] || Math.abs(c.fy - p.y) > 40) continue;
      if (g.world.loadedAt && !g.world.loadedAt(c.x, c.z, c.fy)) continue;
      DONE.add(k); if (kept) kept[c.id] = 1;
      try { placeCityResidents(g, c); } catch (e) { console.error('deep residents', e); }
    }
    try { hallTick(g, p); caravanTick(g, p); } catch (e) { console.error('deep folk', e); }
  },
});
