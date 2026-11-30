// Lost people hiding in ruins and cellars (round 4). The villagers package puts 0-3 hidden survivors into a dormant ruin
// settlement (villagers/index.js dormantSettlement, revive.js hiddenCount; v.hidden = true, no entity). This system lets
// the player find them by ear, with no text and no marker:
//   spot      for a dormant settlement near you that still holds hidden folk: an enclosed air cell under the ground (a
//             cellar: two open cells, floor below, roof above, walls close on at least three sides, within SPOT.h blocks
//             of the bell and up to SPOT.down below it), else an enclosed room at ground level. Searched a few hundred
//             block reads at a time (game.idle when it exists, else one slice per tick), cached per settlement.
//   knocks    within KNOCK.r blocks of the spot, every 4-9 s: three soft knocks (basedrum) 0.25 s apart, now and then a
//             muffled voice.
//   rescue    stand within RESCUE.r blocks of the spot (dig down, find the door): the hidden folk step out. With your own
//             village (HS.sids, or the base's hamlet) they walk there to live (they join that settlement, so the realm's
//             count of yours rises); without one they thank you with a few Emeralds (lumen shards) and stay to wake their
//             own village. A deed 'answered' (standing.js), a warm particle burst, g.events 'realm' 'rescued'.
//   save      {v, done: [settlement ids]} only: a settlement whose survivors came out never hides anyone again.
// Cost: one cheap pass every TICK_EVERY ticks over the settlement table (no allocation); a search slice is capped by reads.
import { system } from '../registry.js';
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { spawnFolk } from '../mobs/folk.js';
import { deed } from './standing.js';
import { HS } from './home.js';
let VILL = null;
import('../villagers/index.js').then(m => { VILL = m; }).catch(() => {});

export const LOST = {
  tickEvery: 20,            // ticks between two passes
  near: 64,                 // settlements this near the player are searched
  later: (fn, ms) => { if (typeof setTimeout !== 'function') return; const h = setTimeout(fn, ms); h?.unref?.(); },   // tests replace this
};
export const SPOT = { h: 12, down: 10, up: 1, reads: 320, wall: 6, minWalls: 3 };
export const KNOCK = { r: 24, gapMin: 80, gapSpan: 100, pitch: 4, knocks: 3, gapMs: 250, voice: 0.3 };
export const RESCUE = { r: 2.5 };

export const L = { sliced: false, by: {}, next: {}, done: {}, stats: { reads: 0, found: 0, knocks: 0, rescued: 0 } };
export function resetLost() { L.by = {}; L.next = {}; L.done = {}; L.stats = { reads: 0, found: 0, knocks: 0, rescued: 0 }; }

const solid = id => id > 0 && !!BLOCKS[id]?.solid && !BLOCKS[id].liquid;
const open = id => id === 0 || (id > 0 && !BLOCKS[id]?.solid && !BLOCKS[id]?.liquid);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// A search record for one settlement: the cells are numbered (column-major over a box around the bell) and visited in
// order, SPOT.reads block reads per slice. Pure given get(x,y,z): exported for the tests.
export function newSearch(bell) {
  const w = 2 * SPOT.h + 1, levels = SPOT.down + SPOT.up + 1;
  return { bx: bell[0] | 0, by: bell[1] | 0, bz: bell[2] | 0, i: 0, n: w * w * levels, w, levels, best: null, score: -1, done: false, unloaded: 0, reads: 0 };
}
export function searchStep(get, sr, budget = SPOT.reads) {
  let reads = 0;
  const rd = (x, y, z) => { reads++; const v = get(x, y, z); if (v === undefined || v < 0) { sr.unloaded++; return 1; } return v; };   // unknown counts as wall: never a spot in unloaded land
  while (sr.i < sr.n && reads < budget) {
    const k = sr.i++, lv = k % sr.levels, c = (k / sr.levels) | 0, dx = (c % sr.w) - SPOT.h, dz = ((c / sr.w) | 0) - SPOT.h;
    const x = sr.bx + dx, z = sr.bz + dz, y = sr.by + SPOT.up - lv;       // from just above the bell level down to SPOT.down below it
    const cellar = y <= sr.by - 2;
    if (!open(rd(x, y, z)) || !solid(rd(x, y - 1, z)) || !open(rd(x, y + 1, z))) continue;
    if (!solid(rd(x, y + 2, z)) && !solid(rd(x, y + 3, z))) continue;       // a roof
    let walls = 0;
    for (const [ax, az] of DIRS) for (let d = 1; d <= SPOT.wall; d++) if (solid(rd(x + ax * d, y, z + az * d))) { walls++; break; }
    if (walls < SPOT.minWalls) continue;
    const hd = Math.hypot(dx, dz), score = (cellar ? 1000 : 0) + walls * 100 - hd + 20;
    if (score > sr.score) { sr.score = score; sr.best = { x, y, z, kind: cellar ? 'cellar' : 'room' }; }
    if (cellar && walls === 4 && hd < 6) { sr.i = sr.n; break; }               // a good cellar right under the bell: enough
  }
  sr.reads += reads; L.stats.reads += reads;
  if (sr.i >= sr.n) sr.done = true;
  return sr.done;
}

const hiddenIn = s => { for (const v of s.folk) if (v.hidden && v.alive !== false) return true; return false; };
function search(g, id, s) {
  let sr = L.by[id];
  if (!sr) sr = L.by[id] = newSearch(s.bell);
  if (sr.done || sr.busy) return;
  if (typeof g.idle !== 'function') { if (L.sliced) return; L.sliced = true; }   // inline: one slice per pass in all, never several settlements in one tick
  const get = (x, y, z) => g.world.get(x, y, z), key = 'lost:' + id;
  const run = () => {
    if (searchStep(get, sr)) {
      sr.busy = false; if (sr.best) L.stats.found++;
      else if (sr.unloaded) { sr.retryAt = (g.ticks | 0) + 600; }            // part of the land was not loaded yet: look again later
    } else if (typeof g.idle === 'function') g.idle(run, key); else sr.busy = false;
  };
  if (typeof g.idle === 'function') { sr.busy = true; g.idle(run, key); } else run();
}
export const spotOf = id => (L.by[id]?.done ? L.by[id].best : null);

function knock(g, sp, id) {
  const pos = { x: sp.x + 0.5, y: sp.y + 0.5, z: sp.z + 0.5 };
  for (let k = 0; k < KNOCK.knocks; k++) {
    const f = () => { g.audio?.note?.('basedrum', KNOCK.pitch + (k === 1 ? 1 : 0), pos); L.stats.knocks++; };
    if (k === 0) f(); else LOST.later(f, KNOCK.gapMs * k);
  }
  if (Math.random() < KNOCK.voice) LOST.later(() => g.audio?.speakAt?.('villager', pos, 0.4), KNOCK.gapMs * 3 + 200);
}

// where the rescued go: your own village's settlement record, or null
function homeTarget(g, all) {
  for (const id of HS.sids) { const s = all[id]; if (s && s.vx?.home) return s; }
  for (const id of HS.sids) { if (all[id]) return all[id]; }
  try { const h = VILL?.homeOf?.(g); if (h) return VILL.homeSettlement(g, h); } catch (e) { /* no village yet */ }
  return null;
}
export function rescue(g, id, s, sp) {
  const all = g.folk?.state?.settlements || {}, target = homeTarget(g, all), out = [];
  const at = [sp.x, sp.y - 1, sp.z];
  for (const v of s.folk) if (v.hidden && v.alive !== false) out.push(v);
  if (!out.length) return 0;
  for (const v of out) {
    v.hidden = false; v.fearful = false;
    try { spawnFolk(g, v, at); } catch (e) { /* headless without folk models */ }
    if (target && target !== s) { s.folk = s.folk.filter(o => o !== v); v.sid = target.id; v.home = null; v.bed = null; v.work = null; v.want = null; v.survivor = false; target.folk.push(v); }
  }
  L.done[id] = 1; L.stats.rescued += out.length;
  const x = sp.x + 0.5, y = sp.y + 1, z = sp.z + 0.5;
  let gift = 0;
  if (!target && B.lumen_shard !== undefined) { gift = 2 + (out.length * 2); g.entities?.dropItem?.(B.lumen_shard, gift, x, y, z); }
  g.particles?.burst?.(x, y + 0.8, z, 0xffc070, 14, 0.12);
  try { deed(g, 'answered', 0.5, { x: sp.x, z: sp.z }); } catch (e) { /* standing not ready */ }
  g.events?.emit?.('realm', 'rescued', { sid: id, n: out.length, home: target ? target.id : null, gift, x: sp.x, y: sp.y, z: sp.z });
  return out.length;
}

export function tickLost(g, t = g.ticks | 0) {
  const p = g.player?.pos, all = g.folk?.state?.settlements;
  if (!p || !all || (g.world?.dim | 0) !== 0) return;
  L.sliced = false;
  for (const id in all) {
    const s = all[id];
    if (!s.dormant || !s.bell || !s.folk) continue;
    const hx = s.bell[0] - p.x, hz = s.bell[2] - p.z;
    if (hx * hx + hz * hz > LOST.near * LOST.near) continue;
    if (!hiddenIn(s)) continue;
    if (L.done[id]) { s.folk = s.folk.filter(v => !(v.hidden && v.alive !== false)); continue; }   // (rebuilt after a load: already rescued)
    const sr = L.by[id];
    if (!sr) { search(g, id, s); continue; }
    if (!sr.done) { search(g, id, s); continue; }
    if (!sr.best) { if (sr.retryAt && t >= sr.retryAt) delete L.by[id]; continue; }
    const sp = sr.best, dx = sp.x + 0.5 - p.x, dy = sp.y + 0.5 - p.y, dz = sp.z + 0.5 - p.z, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 <= RESCUE.r * RESCUE.r) { rescue(g, id, s, sp); continue; }
    if (d2 > KNOCK.r * KNOCK.r) { continue; }
    const nx = L.next[id];
    if (nx === undefined) L.next[id] = t + 20 + ((Math.random() * 60) | 0);
    else if (t >= nx) { knock(g, sp, id); L.next[id] = t + KNOCK.gapMin + ((Math.random() * KNOCK.gapSpan) | 0); }
  }
}

export const lostSystem = system({
  name: 'realm_lost',
  tick(g) { const t = g.ticks | 0; if (t % LOST.tickEvery === 0) tickLost(g, t); },
  save() { const done = Object.keys(L.done); return done.length ? { v: 1, done } : { v: 1 }; },
  load(o) { resetLost(); if (o?.v === 1 && Array.isArray(o.done)) for (const id of o.done) L.done[String(id)] = 1; },
});
