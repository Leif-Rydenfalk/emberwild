// Living underworld: who lives in the underworld's sites, what their chests and tablets hold, and the dark's raids.
//   underLootAt(gen, x, y, z)  resolveLoot's answer for a chest a planner marked (structures.js asks first):
//                              the planner's table, the site's story, a share of deep finds rising with depth
//   underLoreAt(gen, x, y, z)  a tablet's words in a site below (the saga's underworld: Orlhame, the Hunger, the Hush)
//   system 'underworld'        main thread: residents set down once per site when the player first comes near
//                              (only sites without a town record: the dark's garrisons, nests, tombs; towns are
//                              peopled by the villagers' town life, which can use belowOffers for their trades),
//                              and raids: a dark fortress within reach sends a band up into the mines and
//                              tunnels above it at night
// The places themselves are plan3d/index.js + sites.js; this file only reads them.
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { hash3 } from '../noise.js';
import { Rand } from '../structgen/core.js';
import { storyFor } from '../structgen/story.js';
import { system } from '../registry.js';
import { siteAt, sitePlan, sitesNear, sitesNearKnown, siteRecord, ambienceAt } from './index.js';
import { sites, coldExpired, noteCold } from '../sitescan.js';   // the site's record planned in the sites worker (performance round 3)

// ---------- loot ----------
const DEEP_FINDS = [[], ['gold_ingot', 'azurite'], ['skycrystal', 'gold_ingot', 'azurite'], ['skycrystal', 'heartstone', 'embersteel_scrap'], ['heartstone', 'embersteel_ingot', 'skycrystal']];
const STORY_KIND = { folk: 'settlement', ruin: 'deep_city', evil: 'dungeon', beast: 'dungeon', none: 'deep_city' };
export function underLootAt(gen, x, y, z) {
  if (!gen?.col) return null;
  const n = siteAt(gen, x, y, z); if (!n || n.kind === 'junction') return null;
  const plan = sitePlan(gen, n), m = plan.markerAt(x, y, z); if (!m || m.t !== 'chest') return null;
  const living = n.role === 'folk';
  const pseudo = plan._lootPlan || (plan._lootPlan = { id: n.id | 0, kind: n.kind, story: storyFor(STORY_KIND[n.role] || 'deep_city', new Rand(n.id | 0, 9001, gen.seed), {}), palette: null, markers: new Map(), under: [] });
  if (pseudo.story) pseudo.story.living = living;
  const hints = (DEEP_FINDS[n.tier] || []).filter(k => B[k] !== undefined).map(k => [k, 2]);
  const ctx = { group: 'cave', y, dist: Math.hypot(x, z), flags: pseudo.story?.flags || {}, kind: n.kind, living, seed: n.id | 0, depth: n.depth, tier: n.tier };
  return { source: 'marker', kind: n.kind, table: m.table, ctx, hints, rotten: !living && n.role !== 'evil', scene: null, plan: null, pseudo };
}

// ---------- tablets ----------
const WORDS = {
  hold_town: ['the hold keeps its fire', 'gold holds the light without hunger', 'Orlhame fell; its children dug on', 'the thane counts the lamps each night'],
  survivor_village: ['we came down when the sky went quiet', 'bread of lichen, fish without eyes, and still we live', 'trade with the ones above: they have light'],
  lake_dock: ['the fish here have never seen the sun', 'cast where the lantern does not reach'],
  lava_forge: ['the forge-boars drove the bellows here once', 'quench in the cold, never in the Hush'],
  lost_city: ['Orlhame. the floor broke beneath us', 'the gilded halls went down with the embers', 'we set every lens the Keepers cut'],
  pillared_hall: ['the pillars hold up the world. do not count them', 'here the Deep Choir sang'],
  labyrinth: ['the way in is the way out, turned', 'left, and left, and never back'],
  catacomb: ['the plague dead rest here, uneasy', 'we laid them deep so the sickness slept'],
  hunger_temple: ['feed it and it is quiet a while', 'the Hunger is below. always below', 'what burns gives; what gives is eaten'],
  prison: ['they kept the Takers\' folk here', 'count the days by the drip'],
  dark_fortress: ['the front moves up by night', 'from here, the mines above'],
  lich_tomb: ['it would not die, so they sealed it', 'do not wake the keeper of bones'],
  hush_deep: ['quiet.', 'it listens', 'no lamps, by vow'],
  ember_roots: ['the roots of the Ember drink the rock', 'warm. too warm. turn back'],
  chasm_bridge: ['the bridge was cut from both sides', 'down there the river burns'],
  quarry: ['the stone of the great halls came from here', 'the cranes still stand'],
  mine_works: ['the seam ran deeper than the map'],
};
export function underLoreAt(gen, x, y, z) {
  if (!gen?.col) return null;
  const n = siteAt(gen, x, y, z); if (!n || n.kind === 'junction') return null;
  const m = sitePlan(gen, n).markerAt(x, y, z); if (!m || m.t !== 'tablet') return null;
  const pool = WORDS[n.kind] || ['…'], h = k => hash3(x, y + k, z, gen.seed + 32661), pages = [pool[Math.floor(h(1) * pool.length)]];
  if (h(2) < 0.4 && pool.length > 1) { const p2 = pool[Math.floor(h(3) * pool.length)]; if (p2 !== pages[0]) pages.push(p2); }
  if (n.depth > 1600) pages.push('deeper');
  return { id: 'under:' + n.kind + ':' + n.id, kind: n.kind, title: n.role === 'evil' ? 'Black tablet' : n.role === 'folk' ? 'Hold stone' : 'Deep tablet', pages, story: { who: n.kind, event: 'below', state: n.role } };
}

// ---------- trade: food from below for what the folk below lack (light, iron, wool) ----------
export function belowOffers(seed, food) {
  const r = (k) => hash3(seed | 0, k, 7, 32671), C = B.lumen_shard ?? B.emerald, out = [];
  if (C === undefined) return out;
  const sell = [['lichen_bread', 4], ['cooked_cave_fish', 3], ['glow_lichen', 4], ['brown_mushroom', 6], ['lichen_tuft', 12]].filter(([n]) => B[n] !== undefined && (!food || food.includes(n) || n === 'glow_lichen'));
  const buy = [['torch', 16], ['iron_ingot', 3], ['white_wool', 6], ['wheat', 12], ['coal', 10]].filter(([n]) => B[n] !== undefined);
  for (const [n, k] of sell.slice(0, 3)) out.push({ give: { id: C, n: 1 }, take: { id: B[n], n: k }, uses: 0, max: 8 + Math.floor(r(out.length) * 6), xp: 2, demand: 0, tier: 0 });
  for (const [n, k] of buy.slice(0, 2 + Math.floor(r(9) * 2))) out.push({ give: { id: B[n], n: k }, take: { id: C, n: 1 }, uses: 0, max: 12, xp: 2, demand: 0, tier: 0 });
  return out;
}

// ---------- cages: an underworld cage spawns the mob its planner marked (main.js tickCages asks first) ----------
export function underCageMob(gen, x, y, z) {
  if (!gen?.col) return null;
  const n = siteAt(gen, x, y, z); if (!n || n.kind === 'junction') return null;
  const m = sitePlan(gen, n).markerAt(x, y, z);
  const pool = m?.t === 'cage' ? [m.mob, ...(m.alt || [])] : null;
  return pool ? pool[Math.floor(Math.random() * pool.length)] : null;
}

// ---------- residents and raids (main thread) ----------
const DONE = new Set(), RAID = { next: 0 };
function floorSpot(w, n, rand) {
  for (let t = 0; t < 24; t++) {
    const x = Math.floor(n.x + (rand() - 0.5) * n.rx * 1.2), z = Math.floor(n.z + (rand() - 0.5) * n.rz * 1.2);
    for (const dy of [0, 1, -1, 2, -2, 4, 5, -4]) { const y = n.y + dy; if (w.get(x, y, z) === 0 && w.get(x, y + 1, z) === 0) { const f = w.get(x, y - 1, z); if (f > 0 && BLOCKS[f]?.solid !== false && !BLOCKS[f]?.liquid) return [x, y, z]; } }
  }
  return null;
}
export function placeUnderResidents(g, n, rand = Math.random, rec = siteRecord(g.gen, n)) {   // rec: the sites worker's record, else planned here
  const want = rec?.residents; if (!want) return 0;
  if (rec.town) return 0;   // a town's people come from the villagers' town life (src/villagers); here only garrisons, nests, tombs
  let placed = 0;
  for (const [spec, count] of Object.entries(want)) for (let k = 0; k < count; k++) {
    const elite = spec.startsWith('elite:'), type = elite ? spec.slice(6) : spec;
    const at = floorSpot(g.world, n, rand); if (!at) continue;
    const e = g.entities.spawn(type, at[0] + 0.5, at[1], at[2] + 0.5); if (!e) continue;
    if (elite && !e.elite) import('../systems/parity/bestiary.js').then(m => m.makeElite?.(e)).catch(() => {});
    e.persist = true; e.ai = e.ai || {}; e.ai.home = at; e.under = n.kind; placed++;
  }
  return placed;
}
// a raid: a band from a dark fortress below comes up the network toward the player in the mines above
function raidTick(g) {
  const p = g.player.pos, ground = g.gen.col(Math.floor(p.x), Math.floor(p.z)).h;
  if (p.y > ground - 12 || g.ticks < RAID.next || (g.daylight ?? 0) > 0.4) return;
  RAID.next = g.ticks + 6000 + Math.floor(Math.random() * 6000);
  const src = sitesNear(g.gen, p.x, p.y - 128, p.z, 240).find(n => n.kind === 'dark_fortress' && n.y < p.y);
  if (!src) return;
  const rec = siteRecord(g.gen, src); if (!rec.garrison?.raids || Math.hypot(src.x - p.x, src.z - p.z) > (rec.garrison.reach || 200)) return;
  const band = ['reaver', 'reaver', 'cleaver', src.danger > 1.5 ? 'reaver_captain' : 'hollowed_folk'];
  for (const type of band) {
    for (let t = 0; t < 10; t++) {
      const a = Math.random() * 6.283, x = Math.floor(p.x + Math.cos(a) * 18), z = Math.floor(p.z + Math.sin(a) * 18), y = Math.floor(p.y);
      if (g.world.get(x, y, z) === 0 && g.world.get(x, y + 1, z) === 0 && g.world.get(x, y - 1, z) > 0) { const e = g.entities.spawn(type, x + 0.5, y, z + 0.5); if (e) { e.raid = 'below'; e.ai = e.ai || {}; e.ai.target = g.player; } break; }
    }
  }
}
// ambienceAt with the site's sounds from the sites worker (its plan is not made here): null until they are back
const SOUNDS = new Map(), COLD = { k: null, t: 0 };
function underAmbience(g, x, y, z) {
  const n = siteAt(g.gen, x, y, z); if (!n || n.kind === 'junction') return null;
  const k = g.gen.seed + ':' + n.id; let s = SOUNDS.get(k);
  if (s === undefined) {
    SOUNDS.set(k, s = null); if (SOUNDS.size > 64) SOUNDS.delete(SOUNDS.keys().next().value);
    if (!sites.under(g, n, (rec) => { SOUNDS.set(k, rec ? rec.sounds || [] : false); })) { SOUNDS.delete(k); return ambienceAt(g.gen, x, y, z); }
  }
  if (s === false) { SOUNDS.delete(k); return null; }      // the worker could not: asked again next time
  if (!s) return null;
  let best = null, bd = 1e9;
  for (const q of s) { const dd = Math.hypot(q.x - x, q.y - y, q.z - z); if (dd < q.r && dd < bd) { bd = dd; best = q; } }
  return { kind: n.kind, tag: best ? best.tag : 'still', size: Math.max(n.rx, n.rz, n.h), depth: n.depth, lit: n.role === 'folk' };
}
system({
  name: 'underworld',
  tick(g) {
    if (!g.gen?.col || g.world?.dim !== 0 || g.ticks % 40 !== 17) return;
    const p = g.player?.pos; if (!p) return;
    // with the sites worker warming the nodes round the player, only known nodes (round 5: a cold node was 170 ms here in
    // flight); a spot cold for 8 s is made here as before
    let near = g.gen.st?.softOk ? sitesNearKnown(g.gen, p.x, p.y, p.z, 72) : sitesNear(g.gen, p.x, p.y, p.z, 72);
    if (near === undefined) { const ck = Math.floor(p.x / 64) + ',' + Math.floor(p.y / 64) + ',' + Math.floor(p.z / 64); if (COLD.k !== ck) { COLD.k = ck; COLD.t = performance.now(); } const exp = coldExpired(COLD.t); if (!exp) { sites.nodes(g, p.x, p.y, p.z); near = []; } else { const tc = performance.now(); near = sitesNear(g.gen, p.x, p.y, p.z, 72); noteCold('underworld', performance.now() - tc); COLD.k = null; } }
    for (const n of near) {
      const k = g.gen.seed + ':' + n.id, kept = g.meta ? (g.meta.underDone ||= {}) : null; if (DONE.has(k) || kept?.[n.id] || Math.abs(n.y - p.y) > 40 || Math.hypot(n.x - p.x, n.z - p.z) > Math.max(n.rx, n.rz) + 24) continue;
      if (g.world.loadedAt && !g.world.loadedAt(n.x, n.z, n.y)) continue;
      DONE.add(k); if (kept) kept[n.id] = 1;   // once per world (saved with the world's meta)
      // the site's plan (100-350 ms cold: a 346 ms underworld tick at a load on debian) is made in the sites worker; the
      // residents are set down when its record comes back (a tick or two later); without a worker it is planned here
      const put = (rec) => { try { placeUnderResidents(g, n, Math.random, rec || siteRecord(g.gen, n)); } catch (e) { console.error('underworld residents', e); } };
      if (!sites.under(g, n, (rec) => { if (g.world?.dim === 0) put(rec); })) put(null);
    }
    try { raidTick(g); } catch (e) { console.error('underworld raid', e); }
    // the sound builder reads g.underAmbience (tag, size, depth, lit) for echoing halls, forges, water, silence
    g.underAmbience = p.y < g.gen.col(Math.floor(p.x), Math.floor(p.z)).h - 8 ? underAmbience(g, Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) : null;
  },
});
