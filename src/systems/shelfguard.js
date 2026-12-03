// Haunted shelves defend their books (Leif 2026-11-30, report 144842: "when damaging bookshelves and stealing the books
// in a haunted place like this ghosts and the books should protect themselves especially magic ones and they are bound
// to this place so they should spawn monsters and try to kill you and lots of effects must show up and sounds when
// breaking them. the more you take and the more powerful the books the worse it gets").
// It never strikes unwarned: the first book taken makes the shelves stir (sound, gloom, a line); the ghosts come only
// if you go on or do not put it back for a few seconds. Ways out: put the books back (the ghosts it called fade), or
// leave. Shelves a player placed (be.mine), living places, Creative and Peaceful wake nothing.
import { system } from '../registry.js';
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { magicOf } from '../enchant.js';
import { isShelf } from '../shelves.js';
import { HAUNTS } from '../mobs/ghost.js';
import { kindKnown, NO_WORKER } from '../spawns.js';
import { playGhost } from '../audio/ghost.js';

export const GUARD = { near: 7, leave: 24, grace: 100, wake: 3, step: 6, maxPer: 4, maxAlive: 6, broken: 4, calm: 600 };
export const GUARD_MSG = { stir: 'The shelves stir. Put it back, or leave.', wake: 'The books defend themselves.', calm: 'The shelves grow still.' };
const HOUSES = ['castle', 'manor', 'hall', 'tower'];   // these also stand lived in: only the dark ones among them guard

// what a stack is worth to the shelves: one per book, magic ones much more
export const worthOf = (items) => (items || []).reduce((a, s) => a + (s ? (s.n || 1) + magicOf(s) : 0), 0);
export const hauntedKind = (kind, dread = 0) => dread >= 0.6 || (!!kind && HAUNTS.includes(kind) && (!HOUSES.includes(kind) || dread >= 0.15));

// state: { anger, warnedAt (null = still), woken (anger already answered), calmAt }
// -> { state, say: null | 'stir' | 'wake' | 'calm', ghosts (how many to call now) }
export function guardStep(state, taken, now) {
  const s = { anger: 0, warnedAt: null, woken: 0, calmAt: 0, ...state };
  let say = null, ghosts = 0;
  if (taken) { s.anger = Math.max(0, s.anger + taken); s.calmAt = now + GUARD.calm; }
  if (s.warnedAt !== null && (s.anger === 0 || (!s.woken && now > s.calmAt))) return { state: { anger: 0, warnedAt: null, woken: 0, calmAt: 0 }, say: 'calm', ghosts };
  if (s.warnedAt === null) {
    if (s.anger > 0) { s.warnedAt = now; say = 'stir'; }
  } else if (now - s.warnedAt >= GUARD.grace && s.anger >= (s.woken ? s.woken + GUARD.step : 1)) {
    // a single plain book left alone is forgiven; more than that, or kept past a second grace, is not
    if (s.woken || s.anger >= GUARD.wake || now - s.warnedAt >= GUARD.grace * 2) {
      ghosts = Math.min(GUARD.maxPer, 1 + Math.floor((s.anger - s.woken) / GUARD.step));
      s.woken = s.anger; say = 'wake';
    }
  }
  return { state: s, say, ghosts };
}

let G = null;
const fresh = (g) => ({ game: g, seen: new Map(), own: new Set(), broken: [], state: {}, at: null, called: [] });
const of = (g) => (G && G.game === g ? G : (G = fresh(g)));
export function shelfBroken(g, was, x, y, z) {
  const S = of(g), p = g.player;
  if (isShelf(was) && p?.mode !== 'creative' && (g.world?.dim ?? 0) === 0 && !S.own.has(x + ',' + y + ',' + z)) S.broken.push([x, y, z]);
}
export const guardState = () => G;
const dimKey = (k) => /^(-?\d+):(-?\d+),(-?\d+),(-?\d+)$/.exec(k);

function haunted(g, x, z) {
  const kn = kindKnown(g, x, z);
  if (kn === undefined) return undefined;   // asked: next time
  const st = kn === NO_WORKER ? g.gen?.structureAt?.(0, x, z) : kn;
  return hauntedKind(typeof st === 'string' ? st : st?.kind || st?.type || null, g.player.dread || 0);
}
function airNear(w, p, x, y, z, rng) {
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(x + (rng() - 0.5) * 10), b = y + Math.floor(rng() * 3) - 1, c = Math.floor(z + (rng() - 0.5) * 10);
    if (w.get(a, b, c) === 0 && w.get(a, b + 1, c) === 0 && Math.hypot(a - p.pos.x, c - p.pos.z) >= 3) return [a + 0.5, b, c + 0.5];
  }
  return null;
}
function answer(g, r, rng) {
  const p = g.player, [x, y, z] = G.at, P = g.particles;
  const motes = (n) => { if (P?.gloom) for (let k = 0; k < n; k++) P.gloom(x + 0.5 + (rng() - 0.5) * 3, y + rng() * 2, z + 0.5 + (rng() - 0.5) * 3, 1, 0.14); };
  if (r.say === 'stir') { motes(14); playGhost(g, 'whisper', { x, y, z }, 0.09); g.ui?.toast?.(GUARD_MSG.stir, 'lore'); }
  if (r.say === 'calm') {
    g.ui?.toast?.(GUARD_MSG.calm, 'lore'); playGhost(g, 'sigh', { x, y, z }, 0.05);
    for (const e of G.called) if (!e.dead) g.entities.remove?.(e);
    G.called = [];
  }
  if (r.say !== 'wake' || g.rules?.difficulty === 'peaceful') return;
  motes(40); playGhost(g, 'shriek', { x, y, z }, 0.08); playGhost(g, 'dread', { x, y, z }, 0.07); g.ui?.toast?.(GUARD_MSG.wake, 'lore');
  if (G.state.anger >= GUARD.step * 2) p.fx?.add?.('blindness', 1, 50);
  G.called = G.called.filter(e => !e.dead);
  for (let k = 0; k < r.ghosts && G.called.length < GUARD.maxAlive; k++) {
    const at = airNear(g.world, p, x, y, z, rng); if (!at) continue;
    const e = g.entities.spawn('ghost', at[0], at[1], at[2]); if (e) G.called.push(e);
  }
}

// one look round: what left the shelves near the player since the last one
export function guardTick(g, rng = Math.random) {
  const p = g.player, w = g.world;
  if (!p?.pos || !w || p.dead || p.mode === 'creative' || p.mode === 'spectator' || (w.dim ?? 0) !== 0) return;
  of(g);
  const now = g.ticks | 0;
  if (G.at && Math.hypot(p.pos.x - G.at[0], p.pos.y - G.at[1], p.pos.z - G.at[2]) > GUARD.leave) G = fresh(g);   // you left: they stay behind
  let taken = 0;
  for (const [k, be] of g.blockEntities || []) {
    const m = dimKey(k); if (!m || +m[1] !== 0 || !be?.filled) continue;
    const x = +m[2], y = +m[3], z = +m[4];
    if (Math.abs(x - p.pos.x) > GUARD.near || Math.abs(y - p.pos.y) > GUARD.near || Math.abs(z - p.pos.z) > GUARD.near || !isShelf(w.get(x, y, z))) continue;
    const spot = x + ',' + y + ',' + z;
    if (be.mine) { G.own.add(spot); continue; }
    const v = worthOf(be.items), old = G.seen.get(spot);
    if (old === undefined || old === v) { G.seen.set(spot, v); continue; }
    const h = haunted(g, x, z); if (h === undefined) continue;   // not known yet: asked, looked at again
    G.seen.set(spot, v);
    if (h) { taken += old - v; G.at = [x, y, z]; }
  }
  // shelves broken since (the 'mine' event: most were never opened, so they have no block entity to watch)
  G.broken = G.broken.filter(([x, y, z]) => {
    const h = haunted(g, x, z); if (h === undefined) return true;
    if (h) { taken += GUARD.broken + (G.seen.get(x + ',' + y + ',' + z) || 0); G.at = [x, y, z]; }
    G.seen.delete(x + ',' + y + ',' + z);
    return false;
  });
  if (!G.at) return;
  const r = guardStep(G.state, taken, now); G.state = r.state;
  if (r.say) answer(g, r, rng);
  if (r.say === 'calm') G.at = null;
}

let hooked = null;
system({
  name: 'shelfguard',
  tick(g) {
    if (hooked !== g && g.events?.on) { hooked = g; g.events.on('mine', (was, x, y, z) => shelfBroken(g, was, x, y, z)); }
    if ((g.ticks | 0) % 10 === 0) guardTick(g);
  },
});
