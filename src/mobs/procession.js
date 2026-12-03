// The Long Walk: on some quiet nights a line of grey shades crosses the land near you, carrying nothing, saying
// nothing. A bell far off tells it first. They never hurt anyone. Come close and they are gone, all but the last,
// who stops; speak to it (use) and it tells one thing and leaves a shard. At most six, for ninety seconds, then
// nothing. Which nights follows from the world's seed and the day. One look every five seconds; no frame work.
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { BY_NAME as B } from '../blocks.js';
import { hash3 } from '../noise.js';
import { W } from '../weather.js';
import { biped } from './hostile.js';
import { vanish } from './death.js';
import { nightOf } from '../systems/rarenights.js';
import { MOB_VOICES } from '../audio/voices.js';

export const WALK = { chance: 1 / 7, first: 2, from: 14000, to: 20000, count: 6, gap: 2.6, off: 26, life: 1800, shy: 5, pace: 0.0045 };
export const LAST_WORDS = [
  '"We are walking to where the bell was. It is not there. We walk."',
  '"The front of the line has forgotten why. I am the back. I remember a little."',
  '"Do not count us. The one who counted joined."',
  '"There was a house here, with your kind of light in it."',
];
export const walksOn = (seed, day) => day >= WALK.first && !nightOf(seed, day) && hash3(day | 0, 911, 7, seed | 0) < WALK.chance;

const model = () => { const m = biped({ skin: '#b8bcc8', shirt: '#707888', pants: '#707888', eye: '#000', glow: false }); m.legs.forEach(l => (l.visible = false)); return m; };
MOBS.pilgrim_shade = { display: 'Pilgrim Shade', w: 0.6, h: 1.9, health: 10, speed: 0.1, xp: 0, drops: [], dims: [0], fly: true, ai: 'pilgrim', death: 'dissolve', model, onInteract: ask };
Object.assign(MOB_VOICES, { pilgrim_shade: ['wisp', 0.45] });

export function ask({ game: g, ent: e }) {
  if (e.dead || !e.ai.last) return;
  g.ui?.toast?.(LAST_WORDS[(e.skin >>> 0) % LAST_WORDS.length]);
  g.entities?.dropItem?.(B.lumen_shard, 2, e.pos.x, e.pos.y + 1, e.pos.z);
  vanish(g.entities, e);
}
AI.pilgrim = (E, e, c) => {
  const g = c.game, ai = e.ai;
  ai.age = (ai.age || 0) + 1;
  if (ai.age > WALK.life || e.hurt > 0 || (c.dist < WALK.shy && !ai.last)) { vanish(E, e); return { mx: 0, mz: 0 }; }
  e.ghostA = Math.min(0.8, ai.age / 120) * Math.min(1, (WALK.life - ai.age) / 120);
  const w = g.world, gy = w.top ? w.top(Math.floor(e.pos.x), Math.floor(e.pos.z), e.pos.y + 3) : -1;
  if (gy > 0) e.vel.y += Math.max(-0.02, Math.min(0.02, (gy + 1.15 - e.pos.y) * 0.02));
  const stop = ai.last && c.dist < WALK.shy + 2;
  if (stop) c.face(c.dx, c.dz);
  else { e.vel.x += (ai.hx || 0) * WALK.pace; e.vel.z += (ai.hz || 0) * WALK.pace; c.face(ai.hx || 0, ai.hz || 1); }
  e.vel.multiplyScalar?.(0.9);
  return { mx: 0, mz: 0 };
};
AI.pilgrim.paritySafe = true;

// the line, crossing in front of the player from one side -> how many came
export function startWalk(g, rng = Math.random) {
  const E = g.entities, w = g.world, p = g.player?.pos;
  if (!E?.spawn || !w?.top || !p || (E.list || []).some(e => e.type === 'pilgrim_shade' && !e.dead)) return 0;
  const a = rng() * Math.PI * 2, ox = Math.sin(a), oz = Math.cos(a), hx = -oz, hz = ox;
  let n = 0, last = null;
  for (let k = 0; k < WALK.count; k++) {
    const x = p.x + ox * WALK.off - hx * (k - 2) * WALK.gap, z = p.z + oz * WALK.off - hz * (k - 2) * WALK.gap;
    const y = w.top(Math.floor(x), Math.floor(z), p.y + 20);
    if (!(y > 0) || Math.abs(y + 1 - p.y) > 20) continue;
    const e = E.spawn('pilgrim_shade', x, y + 1.15, z); if (!e) continue;
    Object.assign(e.ai, { hx, hz, last: false }); e.ghostA = 0; last = e; n++;
  }
  if (last) last.ai.last = true;
  return n;
}
let done = -1;
export function tickWalk(g, day = W.day) {
  const t = g.time | 0, p = g.player?.pos;
  if (done === day || t < WALK.from || t >= WALK.to || (g.world?.dim | 0) !== 0 || g.rules?.rareNights === false || !p) return 0;
  if (!walksOn((g.gen?.seed ?? g.seed ?? 0) | 0, day)) return 0;
  if (g.world.skyExposed && !g.world.skyExposed(Math.floor(p.x), Math.floor(p.y) + 1, Math.floor(p.z))) return 0;   // under a roof: wait
  const n = startWalk(g); if (!n) return 0;
  done = day;
  g.audio?.play?.('bell');
  g.ui?.toast?.('A bell, very far off. Something is walking.', 'lore');
  return n;
}
export const procession = system({
  name: 'procession',
  tick(g) { if (g.ticks % 100 === 0) tickWalk(g); },
  save: () => ({ done }),
  load(o) { done = o?.done ?? -1; },
});
