// The want wall (README "Gameplay: things to do", section 4 item 1; round 4 of the world simulation). Every living
// town keeps a wall of item frames by its market: each upper frame shows something the town lacks, read straight
// from its economy (src/villagers/economy.js: the goods whose price is pushed up by need against stock), and the
// frame under it shows the emerald (lumen shard) it pays. Use the upper frame holding that thing: the town takes
// what it still needs (one stack at most), the emeralds drop at the wall, the town's stock and its standing for you
// rise. When the town has enough, the frame empties. No text: a frame, an item, emeralds.
//   the wall     found once per town in idle time: a solid wall two blocks high with open air in front, 3-12 blocks
//                from the market's centre (s.bell), up to WANT.slots columns side by side along it; the frames are
//                decor anchors (src/decor.js, kind 'frame') placed in that air, marked rec.town (breaking one gives
//                nothing, src/decor.js decorBreak) and saved with the decor.
//   the wants    the goods with price > WANT.price whose item exists, the dearest first; how many: what two days
//                need less the stock (WANT.minN..WANT.maxN); the pay: value x price / WANT.coin, at least one,
//                from the town's coin (no wants while it has less than one emerald's worth).
//   cost         a town within WANT.near of the player is looked at every WANT.every ticks (a few reads); the wall
//                search (~1-2k block reads) runs once per town in g.idle; nothing per frame.
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { system, HOOKS } from '../registry.js';
import { DECOR, dkey, markDirty } from '../decor.js';
import { GOODS, ITEM, dailyNeed, newEconomy, prices } from '../villagers/economy.js';
import { goodOfItem } from '../villagers/towns.js';
import { deed } from './standing.js';
import { R, emitRealm } from './state.js';

export const WANT = { every: 40, near: 64, slots: 3, price: 1.25, done: 1.1, coin: 24, minN: 4, maxN: 32, r0: 3, r1: 12, refresh: 1000 };
const solid = id => id > 0 && !!BLOCKS[id]?.solid && (!BLOCKS[id].shape || BLOCKS[id].shape === 'cube') && !BLOCKS[id].liquid;
const air = id => id === 0;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// a wall anchor index for the normal pointing out of the wall (building.js normalToAnchor: 0 +x, 1 -x, 2 +z, 3 -z)
const anchorOf = (nx, nz) => (nx > 0 ? 0 : nx < 0 ? 1 : nz > 0 ? 2 : 3);

// ---------- the wants (pure) ----------
// the town's wants from its economy E: [{ good, id, n, price }] dearest first, at most `slots`
export function wantsOf(E, slots = WANT.slots) {
  if (!E || E.state === 'fallen' || !E.price || (E.coin || 0) < WANT.coin) return [];
  const need = dailyNeed(E), out = [];
  for (const g in GOODS) {
    const pr = E.price[g] || 1, id = B[ITEM[g]];
    if (pr <= WANT.price || id === undefined || g === 'tools' && E.under) continue;
    const n = Math.round(Math.max(WANT.minN, Math.min(WANT.maxN, 2 * (need[g] || 0) - (E.stock[g] || 0))));
    out.push({ good: g, id, n, price: pr });
  }
  out.sort((a, b) => b.price - a.price || (a.good < b.good ? -1 : 1));
  return out.slice(0, slots);
}
// what n of a good pays at its price (fractional emeralds; the wall carries the rest to the next delivery)
export const payFor = (good, n, price) => (GOODS[good]?.coin || 0) * n * price / WANT.coin;

// ---------- finding the wall ----------
// up to `slots` adjacent columns of a solid wall two high with air in front and ground under, near (bx, by, bz)
export function findWall(get, bx, by, bz, slots = WANT.slots) {
  let best = null;
  for (let r = WANT.r0; r <= WANT.r1 && !best; r++) {
    for (let dx = -r; dx <= r && !best; dx++) for (const dz of (Math.abs(dx) === r ? range(-r, r) : [-r, r])) {
      const x = bx + dx, z = bz + dz;
      for (const y of [by, by + 1, by - 1]) {
        if (!air(get(x, y, z)) || !air(get(x, y + 1, z)) || !solid(get(x, y - 1, z))) continue;
        for (const [wx, wz] of DIRS) {
          if (!solid(get(x + wx, y, z + wz)) || !solid(get(x + wx, y + 1, z + wz))) continue;
          // run along the wall (the tangent) from here
          const tx = wz !== 0 ? 1 : 0, tz = wx !== 0 ? 1 : 0, cols = [[x, z]];
          for (let k = 1; cols.length < slots && k < slots + 2; k++) {
            const cx = x + tx * k, cz = z + tz * k;
            if (air(get(cx, y, cz)) && air(get(cx, y + 1, cz)) && solid(get(cx + wx, y, cz + wz)) && solid(get(cx + wx, y + 1, cz + wz))) cols.push([cx, cz]); else break;
          }
          if (!best || cols.length > best.cols.length) best = { y, a: anchorOf(-wx, -wz), cols };
          if (best.cols.length >= slots) break;
        }
        if (best) break;
      }
    }
  }
  return best;
}
function range(a, b) { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; }

// ---------- the state ----------
export const WW = { walls: {}, pending: new Set(), last: -1 };   // walls: sid -> { dim, a, y, cols, at } (saved)
function setFrame(g, x, y, z, a, held, extra) {
  const w = g.world, k = dkey(w.dim, x, y, z);
  if (!DECOR.has(k)) { if (!air(w.get(x, y, z)) || B.decor_anchor_0 === undefined) return null; w.set(x, y, z, B.decor_anchor_0 + a); DECOR.set(k, { kind: 'frame', a, item: B.item_frame, held: null, rot: 0, town: extra.town }); }
  const rec = DECOR.get(k); if (!rec || !rec.town) return null;
  const was = rec.held?.id ?? null, now = held ? held.id : null;
  rec.held = held ? { id: held.id, n: 1 } : null; Object.assign(rec, extra);
  if (was !== now) markDirty(k);
  return rec;
}
// the town's frames as its wants say (upper: the want, lower: an emerald while it pays)
export function showWants(g, s, wall) {
  const E = s.vx?.econ, wants = wantsOf(E, wall.cols.length);
  // a want already up keeps its count and what it has paid while the town still lacks it; free columns take the rest
  const shown = wall.cols.map(([x, z]) => { const up = DECOR.get(dkey(g.world.dim, x, wall.y + 1, z)), keep = up?.want && wants.find(o => o.good === up.want.good); return keep ? { ...up.want, price: keep.price } : null; });
  const free = wants.filter(o => !shown.some(w => w && w.good === o.good));
  wall.cols.forEach(([x, z], k) => {
    const w0 = shown[k] ? null : free.shift();
    const want = shown[k] || (w0 ? { good: w0.good, id: w0.id, n: w0.n, price: w0.price, owed: 0 } : null);
    setFrame(g, x, wall.y + 1, z, wall.a, want ? { id: want.id } : null, { town: s.id, want });
    setFrame(g, x, wall.y, z, wall.a, want && B.lumen_shard !== undefined ? { id: B.lumen_shard } : null, { town: s.id, pays: !!want });
  });
  wall.at = g.ticks | 0;
}

// ---------- delivering ----------
// the held stack on a want frame: what the town takes and pays; null when this is not a want wall frame
export function deliver(g, x, y, z, stack) {
  const k = dkey(g.world.dim, x, y, z), rec = DECOR.get(k);
  if (!rec?.town) return null;
  const s = g.folk?.state?.settlements?.[rec.town], E = s?.vx?.econ;
  const want = rec.want || DECOR.get(dkey(g.world.dim, x, y + 1, z))?.want;
  const up = rec.want ? rec : DECOR.get(dkey(g.world.dim, x, y + 1, z));
  if (!want || !E || !stack || goodOfItem(stack.id) !== want.good) return { took: 0, paid: 0, refused: true };
  const n = Math.min(stack.n | 0, want.n | 0); if (n <= 0) return { took: 0, paid: 0, refused: true };
  const owed = (want.owed || 0) + payFor(want.good, n, want.price || E.price[want.good] || 1);
  const paid = Math.max(want.n - n <= 0 ? 1 : 0, Math.min(Math.floor(owed), Math.floor((E.coin || 0) / WANT.coin)));
  want.owed = Math.max(0, owed - paid); want.n -= n;
  E.stock[want.good] = (E.stock[want.good] || 0) + n; E.coin = Math.max(0, (E.coin || 0) - paid * WANT.coin);
  if (want.n <= 0) { // filled: the frames empty
    setFrame(g, x, up === rec ? y : y + 1, z, rec.a, null, { want: null });
    setFrame(g, x, up === rec ? y - 1 : y, z, rec.a, null, { pays: false });
  }
  return { took: n, paid, good: want.good, left: Math.max(0, want.n), sid: rec.town };
}

function onClick(g, what) {
  if (what !== 'use') return undefined;
  const p = g.player; if (!p || p.dead) return undefined;
  const hit = g.target?.()?.hit; if (!hit) return undefined;
  const rec = DECOR.get(dkey(g.world.dim, hit.x, hit.y, hit.z)); if (!rec?.town) return undefined;
  const st = p.held(), r = deliver(g, hit.x, hit.y, hit.z, st);
  const cx = hit.x + 0.5, cy = hit.y + 0.5, cz = hit.z + 0.5;
  if (!r || r.refused) { g.particles?.burst?.(cx, cy, cz, 0x606060, 4); g.audio?.play?.('click'); g.swing = 6; return true; }
  p.consumeHeld(r.took);
  if (r.paid > 0 && B.lumen_shard !== undefined) g.entities?.dropItem?.(B.lumen_shard, r.paid, cx, cy, cz);
  g.particles?.glints?.(cx, cy + 0.3, cz, 0xe8c040, 6);
  g.audio?.play?.(r.left ? 'click' : 'level');
  deed(g, 'trade', 1, { x: hit.x, z: hit.z });
  if (!r.left) deed(g, 'answered', 0.3, { x: hit.x, z: hit.z });
  g.events?.emit?.('realm', 'want', r); emitRealm('want', r);
  g.ui?.refresh?.(); g.swing = 6;
  return true;
}
HOOKS.click.push(onClick);

// ---------- the system ----------
export function tickWalls(g) {
  const p = g.player?.pos, all = g.folk?.state?.settlements; if (!p || !all || (g.world?.dim | 0) !== 0) return;
  for (const id in all) {
    const s = all[id], E = s?.vx?.econ; if (!E || E.state === 'fallen' || s.dormant || !s.bell) continue;
    const dx = s.bell[0] - p.x, dz = s.bell[2] - p.z; if (dx * dx + dz * dz > WANT.near * WANT.near) continue;
    const wall = WW.walls[id];
    if (wall === undefined) {
      if (WW.pending.has(id)) continue;
      WW.pending.add(id);
      const find = () => { WW.pending.delete(id); if (WW.walls[id] !== undefined) return; const get = (x, y, z) => g.world.get(x, y, z); const w = findWall(get, s.bell[0], s.bell[1], s.bell[2]); WW.walls[id] = w ? { dim: 0, a: w.a, y: w.y, cols: w.cols, at: -1e9 } : null; if (w) showWants(g, s, WW.walls[id]); };
      if (g.idle) g.idle(find, 'realm-want-' + id); else find();
      continue;
    }
    if (wall && (g.ticks | 0) - wall.at >= WANT.refresh) showWants(g, s, wall);
  }
}
export const wantWallSystem = system({
  name: 'realm_wantwall',
  tick(g) { if ((g.ticks | 0) % WANT.every === 0) tickWalls(g); },
  save() { return { walls: WW.walls }; },
  load(o) { WW.walls = o?.walls && typeof o.walls === 'object' ? o.walls : {}; WW.pending.clear(); for (const k in WW.walls) if (WW.walls[k]) WW.walls[k].at = -1e9; },
});
// dev tools and screenshots (the bundled build has no module paths): game.systems.find(s => s.name === 'realm_wantwall').dev
wantWallSystem.dev = { findWall, showWants, wantsOf, WW, newEconomy, prices };
export function resetWantWalls() { WW.walls = {}; WW.pending.clear(); }
export { onClick as clickWant };
