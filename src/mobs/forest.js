// Forest predators (Leif 2026-11-29: the forest must feel "dangerous": "wolves/predators stalking at night, rare
// large dangerous beasts in old dark woods"). Two hostiles with the 'stalker' brain: they shadow you between the
// trees, hold still and circle when you look at them, close in while your back is turned, and pounce when near,
// when hurt or when you are weak; at dawn they melt back into the woods.
//   gloomwolf   packs of 2-3 at night in forests and taiga, never in the gentle land round spawn (minDanger 0.15)
//   hollowstag  a huge antlered thing with pale eyes, alone, at night in old and dark woods far out (minDanger 0.6)
// Spawn rows ride the classic hostile spawner (spawns.js: dark, night, the danger thinning near spawn, caps) and
// danger scaling (systems/parity/ai/danger.js) grows them further out. The cosmetic menace is src/forestlife.js.
// Their art and motion (crouch, freeze, circle, leap; the stag's wrong gait, head tilt and charge): src/mobs/art/species/forest.js.
import { BY_NAME as B } from '../blocks.js';
import { MOBS } from '../entities.js';
import { AI } from '../registry.js';
import { addSpawn } from '../spawns.js';
import { quad, hunt, wander } from './hostile.js';

const WOODS = ['forest', 'flower_forest', 'birch_forest', 'old_birch_forest', 'dark_forest', 'pine_taiga', 'old_pine_taiga', 'old_spruce_taiga', 'snowy_taiga', 'windswept_forest', 'fir_grove'];
const OLD = ['dark_forest', 'old_pine_taiga', 'old_spruce_taiga', 'old_birch_forest'];
const def = (name, o) => (MOBS[name] = Object.assign({ display: name, w: 0.6, h: 0.9, health: 20, speed: 0.1, xp: 5, drops: [], dims: [0] }, o));

def('gloomwolf', { display: 'Gloomwolf', w: 0.7, h: 1.2, health: 14, speed: 0.13, ai: 'stalker', damage: 4, hostile: true, xp: 5, pounce: 5, leap: 0.42, voice: 'wolf', voicePitch: 0.8,
  drops: [[B.bone, 0, 1, 0.8], [B.raw_meat ?? B.bone, 0, 1, 0.5]],
  model: () => quad({ body: '#2a2a30', head: '#232329', legc: '#1c1c22', eye: '#ffb030', glowEye: true, bw: 6, bh: 6, bl: 12, hw: 6, hh: 6, hd: 5, leg: 8, lw: 2 }) });
def('hollowstag', { display: 'Hollowstag', w: 1.3, h: 2.6, health: 60, speed: 0.12, ai: 'stalker', damage: 8, knock: 1.2, hostile: true, xp: 30, pounce: 6, atkCd: 30, charge: 1.7, voice: 'wolf', voicePitch: 0.5,
  drops: [[B.bone, 1, 4, 1], [B.raw_meat ?? B.bone, 1, 3, 1], [B.leather ?? B.bone, 0, 2, 0.6]],
  model: () => quad({ body: '#1a1814', head: '#14120f', legc: '#100e0b', eye: '#d8e8ff', glowEye: true, horn: '#5a5040', bw: 10, bh: 10, bl: 18, hw: 7, hh: 7, hd: 8, leg: 16, lw: 3, s: 1.5 }) });

// the stalker: shadow, freeze when watched, close in from behind, pounce. ai.mode tells the art what it is doing
// (src/mobs/art/species/forest.js: the crouch, the freeze, the circling lean, the leap, the stag's lowered charge):
// roam | flee | stalk | freeze | circle | hunt. A def with leap springs at you from a few blocks (e.leap counts the
// ticks of the jump for the animator); a def with charge runs you down faster once it commits.
export const stalk = AI.stalker = (E, e, c) => {
  const g = c.game, p = g.player, ai = e.ai;
  if (e.health < (ai.hp ?? e.def.health)) ai.angry = 600;
  ai.hp = e.health; if (ai.angry > 0) ai.angry--;
  if (ai.leapCd > 0) ai.leapCd--;
  if (e.leap > 0) e.leap--;
  ai.spd = 1; ai.mode = 'roam';
  if ((g.daylight ?? 0) > 0.55 && !(ai.angry > 0)) { if (c.dist < 28) { ai.spd = 1.2; ai.mode = 'flee'; c.face(-c.dx, -c.dz); return { mx: -c.dx, mz: -c.dz }; } return wander(e, c); }   // dawn: back into the woods
  if (!c.target) return wander(e, c, null, 16, 0.4);
  const yaw = p.yaw || 0, L = c.dist || 1, seen = (-c.dx * -Math.sin(yaw) + -c.dz * -Math.cos(yaw)) / L > 0.72;   // the player looks this way
  if (ai.angry > 0 || c.dist < e.def.pounce || (p.health ?? 20) <= 8) {
    ai.spd = e.def.charge && c.dist > 3 ? e.def.charge : 1.35; ai.mode = 'hunt'; ai.hold = 0;
    // the pounce: a low spring at you from 2-5 blocks, on the ground, once in a while
    if (e.def.leap && e.vel && e.onGround && c.dist > 2.2 && c.dist < e.def.pounce && !(ai.leapCd > 0) && Math.abs(c.dy || 0) < 1.5) {
      const l = Math.hypot(c.dx, c.dz) || 1; e.vel.y = 0.36; e.vel.x += c.dx / l * e.def.leap; e.vel.z += c.dz / l * e.def.leap;
      ai.leapCd = 70 + ((Math.random() * 40) | 0); e.leap = 12;
    }
    return hunt(E, e, c);
  }
  c.face(c.dx, c.dz);
  if (seen) {   // watched: hold still, then drift sideways round you
    ai.circ ??= Math.random() < 0.5 ? 1 : -1; ai.hold = (ai.hold || 0) + 1;
    if (ai.hold < 50) { ai.mode = 'freeze'; return { mx: 0, mz: 0 }; }
    ai.spd = 0.55; ai.mode = 'circle'; return { mx: -c.dz * ai.circ, mz: c.dx * ai.circ };
  }
  ai.hold = 0; ai.spd = 0.85; ai.mode = 'stalk'; return { mx: c.dx, mz: c.dz };   // unseen: closer
};

addSpawn('overworld', 'monster', { type: 'gloomwolf', w: 40, n: [2, 3], biomes: WOODS, cave: false, minDanger: 0.15, cap: 4 });
addSpawn('overworld', 'monster', { type: 'hollowstag', w: 2, n: [1, 1], biomes: OLD, cave: false, minDanger: 0.6, cap: 1 });
