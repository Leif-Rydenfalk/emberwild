// Empire troops: the warlord (a captain who leads raids and holds the seats) and the gloom magus (the dark
// mage of the empires: curses, summoned spirits, a withering field that corrupts the ground, darkness). The
// rank and file are the classic raiders of src/mobs/raiders.js (reaver, cleaver, hexwright, ironhorn).
// Evoker-like: a gloom magus always drops an Undying Knot (the totem analogue) and often an Elixir of Death.
import * as THREE from '../../vendor/three.module.js';
import { BY_NAME as B } from '../blocks.js';
import { MOBS } from '../entities.js';
import { AI } from '../registry.js';
import { biped, cube, hunt, wander, nearestMob, strike } from './hostile.js';
import { isRaidPrey } from './raiders.js';
import { corruptPatch } from '../empires/corrupt.js';

export const EMPIRE_MOB = { curseEvery: 160, summonEvery: 320, witherEvery: 240, witherR: 4, corruptN: 6 };
const def = (name, o) => (MOBS[name] = Object.assign({ display: name, w: 0.6, h: 1.95, health: 24, speed: 0.1, xp: 6, dims: [0], hostile: true, raider: true, drops: [] }, o));
const GREY = '#6a7676';
function roam(E, e, c) {
  const ai = e.ai;
  if (ai.leader) { const L = E.list.find(o => o.id === ai.leader && !o.dead); if (!L) ai.leader = 0; else if (Math.hypot(L.pos.x - e.pos.x, L.pos.z - e.pos.z) > 4) { c.face(L.pos.x - e.pos.x, L.pos.z - e.pos.z); return { mx: L.pos.x - e.pos.x, mz: L.pos.z - e.pos.z }; } else return { mx: 0, mz: 0 }; }
  if (ai.goal) { const dx = ai.goal[0] - e.pos.x, dz = ai.goal[1] - e.pos.z; if (Math.hypot(dx, dz) > 6) { c.face(dx, dz); return { mx: dx, mz: dz }; } }
  return wander(e, c, ai.home, 10);
}
const range = e => (e.raid ? 48 : 20);

// ---------- warlord ----------
AI.warlord = (E, e, c) => {
  const g = c.game, ai = e.ai;
  const h = hunt(E, e, c, { prey: isRaidPrey, range: range(e) });
  // the war horn: once in a while the troops near it grow bold and quick
  ai.horn = (ai.horn ?? 200) - 1;
  if (h && ai.horn <= 0) {
    ai.horn = 600;
    for (const o of E.list) if (o !== e && o.def.raider && !o.dead && o.pos.distanceTo(e.pos) < 16) { o.fx?.add('swift', 1, 200); o.bold = Math.max(o.bold || 0, 1); }
    g.audio?.sfx?.('raidhorn', { pos: { x: e.pos.x, y: e.pos.y + 2, z: e.pos.z } });
  }
  return h || roam(E, e, c);
};
def('warlord', { display: 'Warlord', ai: 'warlord', health: 40, damage: 7, speed: 0.105, xp: 20, captain: true, armor: 6,
  drops: [[B.raider_pennant, 1, 1, 1], [B.banner_sable_x ?? B.black_wool, 1, 1, 0.5], [B.iron_axe, 1, 1, 0.15], [B.lumen_shard, 1, 3, 0.6]],
  model: () => {
    const m = biped({ skin: GREY, shirt: '#1e1a22', pants: '#141018', eye: '#d02020', nose: true, held: '#9a9aa0', armc: '#2a2430' });
    const crest = cube(8, 3, 8, '#3a3440'); crest.position.set(0, 33 / 16, 0); m.root.add(crest);
    const plume = cube(2, 6, 6, '#8a1a1a'); plume.position.set(0, 37 / 16, 0); m.root.add(plume);
    return m;
  } });

// ---------- gloom magus ----------
AI.gloom_magus = (E, e, c) => {
  const g = c.game, ai = e.ai, p = g.player;
  ai.curse = (ai.curse ?? 60) - 1; ai.summon = (ai.summon ?? 120) - 1; ai.wither = (ai.wither ?? 90) - 1;
  let t = c.target && c.dist < 22 ? p : null, td = t ? c.dist : 1e9;
  if (!t) { const m = nearestMob(E, e, range(e), isRaidPrey); if (m) { t = m.e; td = m.d; } }
  if (!t) return roam(E, e, c);
  const dx = t.pos.x - e.pos.x, dz = t.pos.z - e.pos.z; c.face(dx, dz);
  if (ai.summon <= 0) {
    // summoned spirits: rift wisps (the conclave and the court) or the risen dead (the silt throne)
    ai.summon = EMPIRE_MOB.summonEvery; e.attackAnim = 12;
    const kind = e.faction === 'silt_throne' ? 'mirewalker' : 'rift_wisp';
    const mine = E.list.filter(o => o.ai?.owner === e.id && !o.dead).length;
    for (let k = mine; k < 2; k++) { const v = E.spawn(kind, e.pos.x + (Math.random() - 0.5) * 3, e.pos.y + (kind === 'rift_wisp' ? 1.5 : 0), e.pos.z + (Math.random() - 0.5) * 3); if (v) { v.ai.owner = e.id; v.raid = e.raid; v.emp = e.emp; } }
    g.particles?.burst?.(e.pos.x, e.pos.y + 2, e.pos.z, 0x40205a, 18);
  } else if (ai.curse <= 0 && td < 16) {
    // a curse: weakness, slowness, darkness or a moment of blindness
    ai.curse = EMPIRE_MOB.curseEvery; e.attackAnim = 10;
    const C = [['weakness', 1, 200], ['slow', 1, 160], ['gloom', 1, 220], ['blindness', 1, 60]][Math.floor(Math.random() * 4)];
    t.fx?.add?.(C[0], C[1], C[2]);
    g.particles?.burst?.(t.pos.x, t.pos.y + 1.2, t.pos.z, 0x20102a, 14, 0.3);
  } else if (ai.wither <= 0 && td < 10) {
    // the withering field: decay on everything living near the target, and the ground there turns
    ai.wither = EMPIRE_MOB.witherEvery; e.attackAnim = 12;
    const r = EMPIRE_MOB.witherR;
    if (t === p || Math.hypot(p.pos.x - t.pos.x, p.pos.z - t.pos.z) < r) p.fx?.add('decay', 1, 100);
    for (const o of E.list) if (!o.dead && !o.def.raider && o.pos.distanceTo(t.pos) < r) { o.fx?.add?.('decay', 1, 100); }
    if (g.rules?.mobGriefing !== false) {
      const w = g.world, list = corruptPatch((x, y, z) => w.get(x, y, z), (x, z) => w.top(x, z, Math.floor(t.pos.y) + 4), t.pos.x, t.pos.z, r, EMPIRE_MOB.corruptN, Math.random, (x, y, z) => !w.modified?.get?.((w.dim | 0) + '|' + (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4))?.has?.((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)), 0.1);
      if (list.length) { w.setMany(list); g.events?.emit?.('empire', 'corrupted', list.length); }
    }
    for (let k = 0; k < 10; k++) g.particles?.burst?.(t.pos.x + (Math.random() - 0.5) * r * 2, t.pos.y + 0.2, t.pos.z + (Math.random() - 0.5) * r * 2, 0x2a3a1a, 3, 0.15);
  }
  if (td < 3 && ai.cd === 0) { strike(E, e, t, 3, 0.3); ai.cd = 30; }
  return td < 8 ? { mx: -dx, mz: -dz } : td > 13 ? { mx: dx, mz: dz } : { mx: 0, mz: 0 };
};
def('gloom_magus', { display: 'Gloom Magus', ai: 'gloom_magus', health: 24, damage: 3, speed: 0.09, xp: 12,
  drops: [[B.undying_knot, 1, 1, 1], [B.elixir_death ?? B.lumen_shard, 1, 1, 0.5], [B.lumen_shard, 0, 1, 0.5]],
  model: () => {
    const m = biped({ skin: '#5a6060', shirt: '#14101c', pants: '#14101c', eye: '#b060ff', nose: true, robe: true, folded: true, armc: '#5a2a8a' });
    const hood = cube(9, 5, 9, '#0e0a14'); hood.position.set(0, 30.5 / 16, 0); m.root.add(hood);
    return m;
  } });
void THREE;
