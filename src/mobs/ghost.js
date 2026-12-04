// Ghosts (Leif 2026-11-30: "Ghosts should look horrifying and with a lot more creepy sounds"; README "Horror monsters" 3).
// A floating, legless, see-through shape in a torn shroud with a skull face and a jaw that drops open as it comes for
// you. It haunts ruins, evil castles and tombs at night and in the dark; it drifts low over the ground and flickers;
// looked at straight it fades and slides away, then comes back from behind; a rising wail, then the lunge: its touch
// chills (slowness, weakness). The sun unmakes it (no loot); killed, it dissolves and leaves a little dust.
// Voices: src/audio/ghost.js (moan, whisper, breath, wail, shriek, sigh). Look: src/mobs/art/species/horror.js ghost.
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { BY_NAME as B } from '../blocks.js';
import { addSpawn } from '../spawns.js';
import { MOB_VOICES, MOB_SAMPLES } from '../audio/voices.js';
import { playGhost } from '../audio/ghost.js';
import { biped } from './hostile.js';

export const GHOST = { hover: 1.3, drift: 0.012, lunge: 0.05, reach: 1.7, stare: 0.04, wailAt: 7, touch: [4, [['slow', 2, 80], ['weakness', 1, 120]]], fadeMin: 0.12 };
export const HAUNTS = ['ruin', 'castle', 'manor', 'village_ruin', 'tower', 'hall', 'tomb', 'crypt', 'ruined_gate', 'graveyard', 'trail_ruin', 'ruined_watchtower'];
const SOUL = B.soul_dust ?? B.ectoplasm ?? B.ember_dust ?? B.bone_meal;
export const ghostLoot = (e, c) => [[B.bone_meal ?? B.bone, 1 + Math.floor(c.rng() * 2)], [SOUL, c.rng() < 0.12 + 0.04 * (c.looting || 0) ? 1 : 0]];

MOBS.ghost = { display: 'Ghost', w: 0.6, h: 1.9, health: 20, speed: 0.1, ai: 'ghost', damage: GHOST.touch[0], hostile: true, dims: [0], fly: true, undead: true, death: 'dissolve', vanish: 'sun', xpBonus: 3,
  drops: [[B.bone_meal ?? B.bone, 1, 2, 1]], loot: ghostLoot,
  model: () => { const m = biped({ skin: '#d8d8d0', shirt: '#b0b8c0', pants: '#b0b8c0', eye: '#000', glow: false }); m.legs.forEach(l => (l.visible = false)); return m; } };
Object.assign(MOB_VOICES, { ghost: ['wisp', 0.6] });
Object.assign(MOB_SAMPLES, { ghost: { s: 'mob_ghost', rate: 0.7, lp: 1800 } });

// is the player looking straight at it (within a narrow cone, as the enderman's stare)?
export function staredAt(p, e) {
  if (!p || p.pitch === undefined) return false;
  const L = { x: -Math.sin(p.yaw) * Math.cos(p.pitch), y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * Math.cos(p.pitch) };
  const vx = e.pos.x - p.pos.x, vy = e.pos.y + (e.h || 1.9) * 0.8 - (p.pos.y + (p.eye || 1.6)), vz = e.pos.z - p.pos.z, vl = Math.hypot(vx, vy, vz) || 1;
  return (L.x * vx + L.y * vy + L.z * vz) / vl > 1 - GHOST.stare - 0.4 / vl;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
AI.ghost = (E, e, c) => {
  const g = c.game, p = g.player, ai = e.ai, w = g.world, now = g.ticks | 0;
  ai.fade ??= 1; e.ghostA ??= 1;
  if (e.hurt === 9) playGhost(g, 'shriek', { x: e.pos.x, y: e.pos.y + 1.5, z: e.pos.z }, 0.06);
  // hover over the ground, a slow bob
  const gy = w.top ? w.top(Math.floor(e.pos.x), Math.floor(e.pos.z), e.pos.y + 2) : e.pos.y - 1;
  const want = (gy > -1e8 ? gy + 1 : e.pos.y) + GHOST.hover * 0.4 + Math.sin(now * 0.05 + (e.id | 0)) * 0.25;
  e.vel.y += clamp((want - e.pos.y) * 0.02, -0.02, 0.02);
  let gx = 0, gz = 0;
  const seen = c.target && staredAt(p, e) && c.dist < 28;
  if (seen) {   // looked at: it fades and slides out of the view, sideways
    ai.fade = Math.max(GHOST.fadeMin, ai.fade - 0.08); ai.hide = 40;
    const sx = -(p.pos.z - e.pos.z), sz = p.pos.x - e.pos.x, l = Math.hypot(sx, sz) || 1, s = (e.id & 1) ? 1 : -1;
    gx = sx / l * s * 1.4 - c.dx / (c.dist || 1) * 0.5; gz = sz / l * s * 1.4 - c.dz / (c.dist || 1) * 0.5; ai.wailed = false;
  } else if (c.target) {
    ai.fade = Math.min(1, ai.fade + (ai.hide > 0 ? 0.01 : 0.04)); if (ai.hide > 0) ai.hide--;
    gx = c.dx; gz = c.dz;
    // come round behind you: aim a little to your back while far
    if (c.dist > 4) { const bx = Math.sin(p.yaw), bz = Math.cos(p.yaw); gx += bx * 3; gz += bz * 3; }
    if (c.dist < GHOST.wailAt && !ai.wailed && ai.fade > 0.6) { ai.wailed = true; ai.lunge = 30; g.audio?.horror?.triggerHush?.(g, 1.8, 'wail'); playGhost(g, 'wail', { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z }, 0.07); }
    if (ai.lunge > 0) ai.lunge--;
    if (c.dist < GHOST.reach && ai.cd === 0 && Math.abs(c.dy + 0.4) < 2) {
      if (p.hurt(e.def.damage, e.def.display, e.pos, e)) for (const [n, l, t] of GHOST.touch[1]) p.fx?.add?.(n, l, t);
      ai.cd = 30; e.attackAnim = 8; ai.wailed = false;
    }
  } else {
    ai.fade = Math.min(1, ai.fade + 0.02);
    if (!(ai.wt > now)) { const a = Math.random() * 6.283; ai.wx = Math.sin(a); ai.wz = Math.cos(a); ai.wt = now + 80 + Math.random() * 120; }
    gx = ai.wx; gz = ai.wz;
  }
  const l = Math.hypot(gx, gz);
  const sp = (c.target ? (ai.lunge > 0 ? GHOST.lunge : GHOST.drift * 2) : GHOST.drift) * (seen ? 1.5 : 1);
  if (l > 0.01) { e.vel.x += gx / l * sp; e.vel.z += gz / l * sp; c.face(seen ? c.dx : gx, seen ? c.dz : gz); }
  e.vel.multiplyScalar(0.9);
  // flicker: now and then it gutters like a bad candle
  const fl = (Math.sin(now * 0.9 + (e.id | 0)) > 0.93) ? 0.45 : 1;
  e.ghostA = ai.fade * fl;
  e.ghostJaw = clamp(1 - (c.dist - 1.5) / 7, 0, 1) * (c.target ? 1 : 0.15) + (ai.lunge > 0 ? 0.3 : 0);
  // its voice: moans, whispers and breath, rare and irregular, louder near
  if (c.dist < 24 && Math.random() < 0.006) playGhost(g, c.dist < 8 ? (Math.random() < 0.5 ? 'whisper' : 'breath') : 'moan', { x: e.pos.x, y: e.pos.y + 1.5, z: e.pos.z }, c.dist < 8 ? 0.05 : 0.04);
  return { mx: 0, mz: 0 };
};
AI.ghost.paritySafe = true;   // it floats: the walkers' drop guard does not apply

// hurt: a shriek; death: the long sigh as it dissolves
let hooked = null;
system({
  name: 'ghosts',
  tick(g) {
    if (hooked === g || !g.events?.on) return; hooked = g;
    g.events.on('kill', (e) => { if (e?.type === 'ghost') playGhost(g, 'sigh', { x: e.pos.x, y: e.pos.y + 1.4, z: e.pos.z }, 0.06); });
  },
});

// they haunt ruins, castles and tombs (in the dark, night or day), and very rarely walk the open land at night
export const ROWS = [
  addSpawn('overworld', 'monster', { type: 'ghost', w: 60, n: [1, 2], structures: HAUNTS, cap: 3 }),
  addSpawn('overworld', 'monster', { type: 'ghost', w: 2, n: [1, 1], night: true, cave: false, minDanger: 0.5, cap: 1, capR: 64 }),
];
