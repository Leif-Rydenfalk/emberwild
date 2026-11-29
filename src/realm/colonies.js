// Ambassadors: colonies of your realm made real. Leif 2026-11-29 (verbatim, README "Idea pool addition"): "Ambassadors
// spreading your orders and setting up settlements and farms for you and building buildings for you."
//   the order   a writ (or a scroll's copies, carried by messengers to every settlement it names) with "found / settle
//               / colony / outpost / ambassador" (law.js VERBS.found; "farm" in the words: a farmstead) posts a job;
//               done, the settlement sends settlers out (law.js foundColony): a new hamlet of the world model, pledged
//               to you for good, its road home, its mother's laws (a farmstead farms harder).
//   real        when its place is loaded and you are not looking on (farther than COL.sightR, nearer than COL.buildR)
//               and no build of yours is near it (villagers' claims, COL.clearR), it becomes a real hamlet: the
//               villagers package's own founding (newSettlement 'ham:' + its settlers: they raise the bell, dig the
//               well, set the pot on the fire, lay fields and roads and build their houses with the structure
//               generator's house plans, a step at a time, never on a voxel you placed).
//   kingdom     its villagers belong to your realm (vx.realm), so it counts for the war horn's band and your kingdom.
import { BLOCKS } from '../blocks.js';
import { R, onRealm, emitRealm } from './state.js';
import { bucket, pkeyOf } from './standing.js';
import { FLAG } from './model.js';
import { rebuildGrid } from './world.js';

export const COL = { sightR: 112, buildR: 420, clearR: 28, tries: 8, every: 200, settlers: 3 };
let VILL = null;
import('../villagers/index.js').then(m => { VILL = m; }).catch(() => {});
export const setVillagers = m => { VILL = m; };

onRealm((kind, a) => {
  const g = R.game, W = R.W; if (!g || !W) return;
  if (kind === 'hour') {
    for (const e of a) if (e.t === 'founded' && e.colony) {
      const B = bucket(g, e.by || pkeyOf(g)), sid = String(e.i);
      if (!B.pledged[sid]) B.pledged[sid] = g.ticks || 1;
      (B.colonies ||= {})[sid] = W.hour + 1;                     // yours for good (standing.js never unpledges a colony)
      emitRealm('pledge', e.i); R.dirty = true;
    }
  } else if (kind === 'tick' && ((a?.ticks | 0) % COL.every) === 0) realizeNear(a, W);
});
// the nearest colony that may become real now -> it is founded in idle time (one per pass)
export function realizeNear(g, W) {
  const p = g.player?.pos; if (!p || (g.world?.dim | 0) !== 0 || !W.colonies?.length) return null;
  for (const c of W.colonies) {
    if (c.real || (c.next ?? 0) > (g.ticks | 0)) continue;
    const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < COL.sightR || d > COL.buildR) continue;
    if (g.world.loadedAt?.(c.x, c.z) === false) continue;
    if (g.idle) g.idle(() => found(g, W, c), 'realm-colony-' + c.i); else found(g, W, c);
    return c;
  }
  return null;
}
export function found(g, W, c) {
  if (c.real || R.W !== W || !VILL?.newSettlement || !g.villagers?.spawnSurvivor) return false;
  const w = g.world, claims = g.villagers?.claims, t = g.ticks | 0, key = c.by || pkeyOf(g);
  for (let k = 0; k < COL.tries; k++) {
    const a = k * 2.39996, r = k ? 10 + k * 9 : 0, x = Math.round(c.x + Math.cos(a) * r), z = Math.round(c.z + Math.sin(a) * r);
    if (w.loadedAt?.(x, z) === false) continue;
    if (claims?.claimed?.(w, x, z, COL.clearR, t)) continue;          // never near anything you built
    const y = w.top(x, z, 250); if (!(y > 0)) continue;
    const top = BLOCKS[w.get(x, y, z)];
    if (!top?.solid || top.liquid || top.leaves || BLOCKS[w.get(x, y + 1, z)]?.liquid) continue;
    const bell = [x, y + 1, z], s = VILL.newSettlement(g, 'ham:' + bell.join(), bell, 44);
    s.vx.realm ||= {}; s.vx.realm[key] = true; s.vx.colony = { i: c.i, farm: !!c.farm };
    for (let n = (s.folk || []).filter(v => v.alive).length; n < COL.settlers + (c.farm ? 1 : 0); n++) g.villagers.spawnSurvivor([x + (n % 3) - 1, y, z + 2 + ((n / 3) | 0)], { sid: s.id, seed: (c.i * 7919 + n * 104729) >>> 0 });
    c.real = true; c.sid = s.id; c.x = x; c.z = z;
    const S = W.S; S.x[c.i] = x; S.z[c.i] = z; S.y[c.i] = y + 1; S.flags[c.i] |= FLAG.real | FLAG.visited; S.link[c.i] = String(s.id); R.links.set(String(s.id), c.i);
    rebuildGrid(W);
    g.events?.emit?.('realm', 'colony', { i: c.i, sid: s.id, x, z }); R.dirty = true;
    return true;
  }
  c.next = t + 6000;           // no clear ground here now: try again later
  return false;
}
