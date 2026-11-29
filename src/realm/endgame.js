// Scouts' charts, the beacons in the world, light against the dark, and the places of power's defences (places.js).
//   charts     a scout home from the road (law.js scouts) sends what they saw to you by messenger: a drawn chart
//              (the parity charts, src/systems/parity/navigate.js) centred on their road, its land sketched from
//              the generator a strip at a time, marked: white the settlements they passed, red the hosts, black a
//              warlord's seat, an X an old beacon place.
//   beacons    each of the ten sites calls to you with the sacred choir (src/audio/callers.js). A vanilla beacon set
//              on a full frame (a 3x3 of iron, gold, emerald or diamond blocks under it) within BEACON.siteR of a site
//              lights its old fire (beacons.js lightBeacon: no host within 400); break it and the fire goes out.
//   light      monsters spawn by darkness and light, not height: under a lit beacon's ward they spawn less, near a
//              settlement in proportion to how well it keeps its lamps (its light law), and after the dawn (all ten
//              lit and a million wizards) hardly at all.
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { HOOKS } from '../registry.js';
import { R, onRealm } from './state.js';
import { FLAG, nearest } from './model.js';
import { siteAt, lightBeacon, douseBeacon, wardAt, BEACON } from './beacons.js';
import { baseline } from '../magic/power.js';
import { MOBS } from '../entities.js';
import { isSignificant, identity, strength, defenders, radiusOf } from './places.js';
import { pledged, standing, deed } from './standing.js';
import { makeBook } from '../magic/books.js';
import { ST } from './armies.js';
import { hash3 } from '../noise.js';

export const END = { frameBlocks: ['iron_block', 'gold_block', 'lumen_block', 'skycrystal_block'], lightSpawn: 0.6, wardSpawn: 0.45, dawnSpawn: 0.12, settleR: 140 };

// ---------- charts from scouts ----------
let NAV = null;
import('../systems/parity/navigate.js').then(m => { NAV = m; }).catch(() => {});
export function scoutChart(g, W, sc) {
  if (!NAV?.newMap || !sc) return null;
  const S = W.S, home = { x: S.x[sc.from], z: S.z[sc.from] };
  const fx = home.x + sc.dx * sc.range * 0.5, fz = home.z + sc.dz * sc.range * 0.5;
  const scale = sc.range > 2200 ? 4 : 3, k = 128 << scale;
  const id = NAV.newMap(g, fx, fz, scale, 0), m = NAV.MAPS[id];
  m.x0 = Math.round(fx - k / 2); m.z0 = Math.round(fz - k / 2); m.sketch = 0;
  for (const i of sc.seen || []) if (S.alive[i]) m.marks.push({ x: Math.round(S.x[i]), z: Math.round(S.z[i]), c: S.flags[i] & FLAG.seat ? 'black' : S.owner[i] >= 0 ? 'purple' : 'white' });
  for (const h of sc.hosts || []) m.marks.push({ x: h[1], z: h[2], c: 'red' });
  for (const b of W.beacons || []) if (Math.abs(b.x - fx) < k / 2 && Math.abs(b.z - fz) < k / 2) m.marks.push({ x: b.x, z: b.z, c: b.lit ? 'gold' : 'x' });
  return id;
}

// ---------- the beacons ----------
function frameOk(g, x, y, z) {
  const ok = new Set(END.frameBlocks.map(n => B[n]).filter(v => v !== undefined));
  let n = 0; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (ok.has(g.world.get(x + dx, y - 1, z + dz))) n++;
  return n >= 9;
}
function onBlock(g, x, y, z, old, b) {
  const W = R.W; if (!W || g.world?.dim !== 0 || B.beacon === undefined) return;
  if (b !== B.beacon && old !== B.beacon) return;
  const site = siteAt(W, x, z, BEACON.siteR); if (!site) return;
  if (b === B.beacon) {
    if (!frameOk(g, x, y, z)) { g.particles?.burst?.(x + 0.5, y + 1.2, z + 0.5, 0x606060, 6); return; }
    const r = lightBeacon(W, site, baseline(g.player), 'p');
    if (r === 'lit') {
      site.at = [x, y, z]; R.dirty = true;
      g.particles?.runes?.(x + 0.5, y + 1.5, z + 0.5, 0xffe890, 16, 1.2, 2);
      g.audio?.play?.('level');
      g.events?.emit?.('realm', 'beacon', { k: site.id, x, z, lit: W.beacons.filter(q => q.lit).length });
      g.events?.emit?.('flag', 'beacon');
    } else if (r === 'dark') g.particles?.burst?.(x + 0.5, y + 1.2, z + 0.5, 0x402040, 10);
  } else if (site.lit && site.at && site.at[0] === x && site.at[1] === y && site.at[2] === z) { douseBeacon(W, site); R.dirty = true; g.events?.emit?.('realm', 'douse', { k: site.id }); }
}
// the choir: every site calls (registered once per world)
let CALLERS = null, calledFor = null;
import('../audio/callers.js').then(m => { CALLERS = m.callers; }).catch(() => {});
function registerCallers(g, W) {
  if (!CALLERS || calledFor === W) return;
  calledFor = W;
  for (const b of W.beacons || []) {
    let y = 80; try { const c = g.gen?.col?.(b.x, b.z); if (c && Number.isFinite(c.h)) y = c.h + 2; } catch {}
    try { CALLERS.add({ id: 'beacon:' + b.id, x: b.x, y, z: b.z, kind: 'beacon', family: 'beacon', r: BEACON.siteR }); } catch (e) { console.error(e); }
  }
}

// ---------- light against the dark: monster spawns ----------
HOOKS.spawnMul.push((g, x, y, z) => {
  const W = R.W; if (!W || g.world?.dim !== 0) return 1;
  if (W.banished) return END.dawnSpawn;
  let m = 1;
  if (wardAt(W, x, z)) m *= END.wardSpawn;
  const i = nearest(W.S, W.G, x, z, END.settleR, j => !(W.S.flags[j] & FLAG.evil));
  if (i >= 0) m *= 1 - END.lightSpawn * W.S.light[i];
  return m;
});

// ---------- places of power: the alarm, the defenders, the books ----------
export const GUARD = { cooldown: 900, warnFirst: true, live: 10, ring: [8, 18] };
const ALARM = new Map();      // i -> { at, warned, ids }
function placeAt(W, x, z) {
  for (const i of W.G.near(x, z, 120)) if (isSignificant(W, i) && Math.hypot(W.S.x[i] - x, W.S.z[i] - z) < radiusOf(W, i)) return i;
  return -1;
}
function welcome(g, W, i) {
  if (W.S.flags[i] & (FLAG.evil | FLAG.seat) && W.S.owner[i] >= 0) return false;
  if (W.S.owner[i] >= 0) return false;                     // held by a warlord: his garrison answers
  if (pledged(g, String(i))) return true;
  const s = standing(g, 's:' + i); return s.respect > 0.75 && s.trust > 0.6;
}
export function alarm(g, x, y, z, why) {
  const W = R.W; if (!W || g.world?.dim !== 0 || g.player?.mode === 'creative') return null;
  const i = placeAt(W, x, z); if (i < 0 || welcome(g, W, i)) return null;
  const evil = !!(W.S.flags[i] & (FLAG.evil | FLAG.seat)) || W.S.owner[i] >= 0, t = g.ticks | 0;
  if (!evil && why === 'mine') return null;     // (digging in a free town is no crime; its chests are)
  const A = (ALARM.get(i) || ALARM.set(i, { at: -1e9, warned: 0, ids: [] }).get(i));
  A.ids = A.ids.filter(id => g.entities.list.some(e => e.id === id && !e.dead));
  if (!evil && why === 'chest' && !A.warned) { A.warned = t; deed(g, 'theft', 0.5, 's:' + i); g.particles?.burst?.(x + 0.5, y + 1.5, z + 0.5, 0x606060, 8); return 'warned'; }
  if (!evil) deed(g, 'theft', why === 'chest' ? 1 : 0.2, 's:' + i);
  if (t - A.at < GUARD.cooldown || A.ids.length >= GUARD.live) return 'watching';
  A.at = t;
  const D = defenders(W, i, GUARD.live - A.ids.length), id = identity(W, i);
  // an evil place calls on its garrison: the soldiers that come are the garrison's own (each one slain costs it)
  let reg = -1; for (let a = 0; a < W.A.n; a++) if (W.A.alive[a] && W.A.camp[a] === i && W.A.owner[a] >= 0 && W.A.state[a] === ST.garrison) { reg = a; break; }
  const kinds = evil ? (id.tier > 0.7 ? ['cleaver', 'gloom_magus', 'ironhorn', 'reaver'] : ['reaver', 'cleaver', 'reaver']) : ['bellward'];
  for (let k = 0; k < D.n; k++) {
    const type = kinds[k % kinds.length]; if (!MOBS[type]) continue;
    const a = (hash3(i, k, t & 0xffff, 77) * 6.283), r = GUARD.ring[0] + hash3(k, i, 5, 78) * (GUARD.ring[1] - GUARD.ring[0]);
    const gx = Math.floor(x + Math.cos(a) * r), gz = Math.floor(z + Math.sin(a) * r);
    if (!g.world.loadedAt?.(gx, gz)) continue;
    const gy = g.world.top(gx, gz, (y | 0) + 24); if (!(gy > 0)) continue;
    const e = g.entities.spawn(type, gx + 0.5, gy + 1, gz + 0.5); if (!e) continue;
    e.persist = false; e.realmGuard = i; e.health = Math.round((e.health || 20) * D.hp); e.maxHealth = e.health;
    if (e.ai) { e.ai.angry = 1200; e.ai.goal = [x, z]; }
    if (reg >= 0) { e.realmReg = reg; e.realmRep = 1; }
    A.ids.push(e.id);
  }
  g.audio?.sfx?.(evil ? 'raidhorn' : 'bell', { pos: { x: W.S.x[i], y: y + 8, z: W.S.z[i] } });
  g.events?.emit?.('realm', 'alarm', { i, why, n: A.ids.length, strength: D.s });
  return 'alarm';
}
// chests in a place of power keep books of its craft: the stronger the place, the rarer
const BOOK_OF = { light: 'enchant', ward: 'enchant', mend: 'herbalism', might: 'enchant', sight: 'charts', swift: 'aspects', haste: 'aspects', luck: 'lore', levity: 'aspects', warmth: 'recipes', cleanse: 'alchemy', nourish: 'recipes', breath: 'aspects', dark: 'bestiary', decay: 'bestiary', poison: 'alchemy', chill: 'aspects', frailty: 'bestiary', binding: 'enchant' };
HOOKS.loot.push((game, be, x, y, z) => {
  const W = R.W; if (!W || !Array.isArray(be?.items) || game.world?.dim !== 0) return;
  const i = placeAt(W, x, z); if (i < 0) return;
  const id = identity(W, i), s = strength(W, i), h = hash3(x, y, z, (W.seed | 0) + 9311);
  if (h > 0.25 + 0.5 * id.tier) return;
  const slot = be.items.findIndex(q => !q); if (slot < 0) return;
  const book = makeBook(BOOK_OF[id.aspects[0]] || 'lore', Math.min(1, 0.3 + 0.7 * id.tier * (0.5 + 0.5 * s)), (h * 1e9) | 0);
  if (book) be.items[slot] = book;
});

let listening = null;
onRealm((kind, a) => {
  const W = R.W; if (!W) return;
  if (kind === 'tick') {
    const g = a;
    if (listening !== g.events && g.events?.on) {
      listening = g.events;
      g.events.on('neighbor', (x, y, z, old, b) => { try { onBlock(g, x, y, z, old, b); } catch (e) { console.error(e); } });
      g.events.on('chest', (k) => { try { const m = /:(-?\d+),(-?\d+),(-?\d+)$/.exec(String(k)); if (m) alarm(g, +m[1], +m[2], +m[3], 'chest'); } catch (e) { console.error(e); } });
      g.events.on('mine', (was, x, y, z) => { try { if (Number.isFinite(x)) alarm(g, x, y, z, 'mine'); } catch (e) { console.error(e); } });
    }
    if ((g.ticks | 0) % 200 === 0) registerCallers(g, W);
  }
  if (kind === 'hour') for (const e of a) if (e.t === 'scouted') (W.posts ||= []).push({ kind: 'chart', from: e.i, to: 'player', scout: e.id, at: W.hour, t: 0 });
});
export { frameOk };
