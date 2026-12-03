// WP5 raiders: reaver (bow) and its captain, cleaver (axe), hexwright (caster who calls rift wisps),
// ironhorn (siege beast). They hunt folk, bellwards and the player; patrols follow their captain.
// Manor residents are placed once per manor. Main thread only.
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { ILLAGERS } from '../balance.js';
import { biped, quad, cube, hunt, wander, tickFx, shootAt, nearestMob, strike, V3 } from './hostile.js';

export const isRaidPrey = e => !e.dead && (e.def.folk || e.def.golem);
const def = (name, o) => (MOBS[name] = Object.assign({ display: name, w: 0.6, h: 1.95, health: 24, speed: 0.1, xp: 6, dims: [0], hostile: true, raider: true, drops: [] }, o));
const GREY = '#7a8a8a', CLOTH = '#3a3a44', DARK = '#2a2a30';

// walk to the patrol leader, or to the raid's bell, when nothing is in reach
function roam(E, e, c) {
  const ai = e.ai;
  if (ai.leader) {
    const L = E.list.find(o => o.id === ai.leader && !o.dead);
    if (!L) ai.leader = 0;
    else if (Math.hypot(L.pos.x - e.pos.x, L.pos.z - e.pos.z) > 4) { c.face(L.pos.x - e.pos.x, L.pos.z - e.pos.z); return { mx: L.pos.x - e.pos.x, mz: L.pos.z - e.pos.z }; }
    else return { mx: 0, mz: 0 };
  }
  if (ai.goal) {
    const dx = ai.goal[0] - e.pos.x, dz = ai.goal[1] - e.pos.z;
    if (Math.hypot(dx, dz) > (e.raid ? 6 : 4)) { c.face(dx, dz); return { mx: dx, mz: dz }; }
    if (!e.raid) ai.goal = [e.pos.x + (Math.random() - 0.5) * 160, e.pos.z + (Math.random() - 0.5) * 160];
  }
  return wander(e, c);
}
const preyRange = e => (e.raid ? 48 : 16);

// ---------- reaver ----------
// the classic crossbow (CrossbowAttackGoal): charge 25 ticks, hold it loaded (a bolt shows on the bow) for
// 20-40 ticks, loose it at a target within 8 blocks; the bolt flies at 1.6 b/t for 3.5-5 damage (Normal)
export function crossbowStep(ai, inRange, rand = Math.random) {
  const C = ILLAGERS.reaver;
  if (!ai.loaded) { ai.cbT = (ai.cbT || 0) + 1; if (ai.cbT >= C.charge) { ai.loaded = true; ai.cbT = 0; ai.cbWait = C.hold[0] + Math.floor(rand() * (C.hold[1] - C.hold[0])); } return null; }
  if (ai.cbWait > 0) { ai.cbWait--; return null; }
  if (!inRange) return null;
  ai.loaded = false; ai.cbT = 0;
  return C.crossbow[0] + Math.round(rand() * (C.crossbow[1] - C.crossbow[0]) * 2) / 2;
}
const showLoaded = e => { const b = e.model?.bolt; if (b) b.visible = !!e.ai.loaded; const a = e.model?.arms?.[1]; if (a && e.ai.loaded) a.rotation.x = -Math.PI / 2; };
function reaverAI(E, e, c) {
  tickFx(e);
  const g = c.game, ai = e.ai, R = ILLAGERS.reaver.range;
  if (c.target && c.dist < 18) {
    c.face(c.dx, c.dz);
    const dmg = crossbowStep(ai, c.dist <= R);
    if (dmg != null) { const pr = shootAt(E, e, c, ILLAGERS.reaver.power, 'crossbow_fire'); if (pr) { pr.dmg = dmg; pr.bolt = true; } e.attackAnim = 8; }
    showLoaded(e);
    return c.dist > R ? { mx: c.dx, mz: c.dz } : c.dist < 5 ? { mx: -c.dx, mz: -c.dz } : { mx: 0, mz: 0 };
  }
  const m = nearestMob(E, e, preyRange(e), isRaidPrey);
  if (m) {
    const dx = m.e.pos.x - e.pos.x, dz = m.e.pos.z - e.pos.z; c.face(dx, dz);
    const dmg = crossbowStep(ai, m.d <= R);
    if (dmg != null) { e.attackAnim = 8; g.audio?.play?.('crossbow_fire', e.pos); strike(E, e, m.e, dmg, 0.3); }   // bolts only hit the player in entities.js; at folk it is resolved at once
    showLoaded(e);
    return m.d > R ? { mx: dx, mz: dz } : m.d < 4 ? { mx: -dx, mz: -dz } : { mx: 0, mz: 0 };
  }
  showLoaded(e);
  return roam(E, e, c);
}
// a reaver holds a crossbow: stock, limbs, and the bolt that shows while it is loaded
function withCrossbow(m) {
  const a = m.arms?.[1]; if (!a) return m;
  const stock = cube(1.5, 1.5, 9, '#5a3a22'); stock.position.set(0, -10 / 16, -4 / 16); a.add(stock);
  const limbs = cube(9, 1, 1.5, '#3a2a1a'); limbs.position.set(0, -10 / 16, -8 / 16); a.add(limbs);
  const bolt = cube(0.8, 0.8, 8, '#b8b0a0'); bolt.position.set(0, -9 / 16, -6 / 16); bolt.visible = false; a.add(bolt);
  m.bolt = bolt;
  return m;
}
AI.reaver = reaverAI;
def('reaver', { display: 'Reaver', ai: 'reaver', damage: 4, drops: [[B.arrow, 0, 2, 1], [B.lumen_shard, 0, 1, 0.1], [B.crossbow, 1, 1, 0.085]],   // pillager: its crossbow 8.5%
  model: () => withCrossbow(biped({ skin: GREY, shirt: '#5a4a3a', pants: CLOTH, eye: '#202020', nose: true, armc: '#5a4a3a' })) });
def('reaver_captain', { display: 'Reaver Captain', ai: 'reaver', damage: 4, captain: true, health: 24, xp: 10,
  drops: [[B.raider_pennant, 1, 1, 1], [B.arrow, 0, 2, 1], [B.lumen_shard, 0, 1, 0.2], [B.crossbow, 1, 1, 0.085]],
  model: () => {
    const m = withCrossbow(biped({ skin: GREY, shirt: '#5a4a3a', pants: CLOTH, eye: '#202020', nose: true, armc: '#5a4a3a' }));
    const pole = cube(1, 26, 1, '#5a4030'); pole.position.set(0, 26 / 16, 3 / 16); m.root.add(pole);
    const flag = cube(10, 14, 0.6, '#d8d0c0'); flag.position.set(0, 32 / 16, 3.5 / 16); m.root.add(flag);
    const mark = cube(4, 4, 0.8, '#8a1a1a'); mark.position.set(0, 33 / 16, 3.5 / 16); m.root.add(mark);
    return m;
  } });

// ---------- cleaver ----------
AI.cleaver = (E, e, c) => { tickFx(e); return hunt(E, e, c, { prey: isRaidPrey, range: preyRange(e) }) || roam(E, e, c); };
def('cleaver', { display: 'Cleaver', ai: 'cleaver', damage: 9, speed: 0.11, drops: [[B.lumen_shard, 0, 1, 0.2], [B.iron_axe, 1, 1, 0.08]],
  model: () => biped({ skin: GREY, shirt: DARK, pants: '#1a1a20', eye: '#202020', nose: true, held: '#8a8a90', armc: DARK }) });

// ---------- hexwright and its rift wisps ----------
AI.hexwright = (E, e, c) => {
  tickFx(e);
  const g = c.game, ai = e.ai, p = g.player;
  ai.sum = (ai.sum ?? 120) - 1; ai.fang = (ai.fang ?? 60) - 1;
  let t = c.target && c.dist < 20 ? p : null, td = t ? c.dist : 1e9;
  if (!t) { const m = nearestMob(E, e, preyRange(e), isRaidPrey); if (m) { t = m.e; td = m.d; } }
  if (!t) return roam(E, e, c);
  const dx = t.pos.x - e.pos.x, dz = t.pos.z - e.pos.z; c.face(dx, dz);
  if (ai.sum <= 0) {
    ai.sum = 340; e.attackAnim = 12;
    const mine = E.list.filter(o => o.type === 'rift_wisp' && o.ai.owner === e.id && !o.dead).length;
    for (let k = mine; k < 3; k++) { const v = E.spawn('rift_wisp', e.pos.x + (Math.random() - 0.5) * 2, e.pos.y + 1.5, e.pos.z + (Math.random() - 0.5) * 2); if (v) { v.ai.owner = e.id; v.raid = e.raid; } }
    g.particles.burst(e.pos.x, e.pos.y + 2, e.pos.z, 0xc0d0ff, 16);
  } else if (ai.fang <= 0 && td < 14) {
    ai.fang = 100; e.attackAnim = 12;                              // a row of stone teeth from the ground to the target
    const n = Math.ceil(td);
    for (let k = 1; k <= n; k++) g.particles.burst(e.pos.x + dx / td * k, Math.floor(t.pos.y) + 0.3, e.pos.z + dz / td * k, 0xb8b0a0, 3, 0.2);
    strike(E, e, t, 6, 0.1);
  }
  return td < 8 ? { mx: -dx, mz: -dz } : td > 12 ? { mx: dx, mz: dz } : { mx: 0, mz: 0 };
};
def('hexwright', { display: 'Hexwright', ai: 'hexwright', damage: 0, health: 24, xp: 10, speed: 0.09,
  drops: [[B.undying_knot, 1, 1, 1], [B.lumen_shard, 0, 1, 0.5]],
  model: () => biped({ skin: GREY, shirt: '#2a2a3a', pants: '#2a2a3a', eye: '#202020', nose: true, robe: true, folded: true, armc: '#d8c070' }) });
AI.wisp = (E, e, c) => {
  const g = c.game, ai = e.ai, p = g.player;
  ai.life = (ai.life ?? 600 + Math.random() * 1800) - 1;
  if (ai.life <= 0 && g.ticks % 20 === 0) E.damage(e, 1, null, 0);
  let t = c.target ? p : null, td = t ? c.dist : 1e9;
  const m = nearestMob(E, e, Math.min(td, 24), isRaidPrey); if (m) { t = m.e; td = m.d; }
  if (!t) { e.vel.multiplyScalar(0.9); return; }
  const want = new V3(t.pos.x - e.pos.x, t.pos.y + 1 - e.pos.y, t.pos.z - e.pos.z).normalize().multiplyScalar(0.03);
  e.vel.add(want); e.vel.multiplyScalar(0.92); c.face(e.vel.x, e.vel.z);
  if (td < 1.4 && ai.cd === 0) { strike(E, e, t, e.def.damage, 0.2); ai.cd = 20; }
};
def('rift_wisp', { display: 'Rift Wisp', ai: 'wisp', w: 0.4, h: 0.8, health: 14, damage: 5, fly: true, speed: 0.12, xp: 3,
  model: () => { const m = biped({ skin: '#b8c8e8', shirt: '#9aaad8', pants: '#9aaad8', eye: '#ffffff', glow: true, s: 0.4 }); return m; } });

// ---------- ironhorn: the siege beast ----------
AI.ironhorn = (E, e, c) => {
  tickFx(e);
  const g = c.game, w = g.world, ai = e.ai;
  const h = hunt(E, e, c, { prey: isRaidPrey, range: preyRange(e), cd: 30 });
  // tramples leaves and crops in its way
  if (g.rules?.mobGriefing !== false && g.ticks % 10 === 0) {
    const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
    for (let dy = 0; dy < 3; dy++) {
      const x = e.pos.x + fx * 1.4, y = e.pos.y + dy, z = e.pos.z + fz * 1.4, b = w.get(x, y, z), d = BLOCKS[b];
      if (b > 0 && d && (d.name.includes('leaves') || d.name === 'wheat' || d.shape === 'cross') && d.hardness >= 0 && d.hardness < 1) w.set(x, y, z, 0);
    }
  }
  if (e.health < (ai.hp ?? e.def.health) && Math.random() < 0.3) {     // stunned by a block: a roar that throws back everything near
    for (const o of E.list) if (o !== e && !o.def.raider && o.pos.distanceTo(e.pos) < 4) { const dx = o.pos.x - e.pos.x, dz = o.pos.z - e.pos.z, l = Math.hypot(dx, dz) || 1; o.vel.x += dx / l; o.vel.z += dz / l; o.vel.y = 0.4; }
    g.particles.burst(e.pos.x, e.pos.y + 1.5, e.pos.z, 0xd0d0c0, 14, 0.4);
  }
  ai.hp = e.health;
  return h || roam(E, e, c);
};
def('ironhorn', { display: 'Ironhorn', ai: 'ironhorn', w: 1.95, h: 2.2, health: 100, damage: 12, knock: 1.5, speed: 0.09, xp: 20,
  drops: [[B.leather, 1, 3, 1], [B.lumen_shard, 0, 2, 0.5]],
  model: () => quad({ body: '#5a5a5a', head: '#4a4a4a', bw: 22, bh: 18, bl: 30, hw: 14, hh: 14, hd: 14, leg: 14, lw: 7, horn: '#d8d0b8', eye: '#ff3020', glowEye: true, s: 1.1 }) });

// ---------- manor residents: placed once per manor when the player first comes near ----------
const M = { manors: {} };
system({
  name: 'wp5_raiders',
  tick(g) {
    if (g.ticks % 100 !== 50 || g.world.dim !== 0) return;
    const p = g.player, s = (g.gen?.structureAtSoft || g.gen?.structureAt)?.call(g.gen, 0, Math.floor(p.pos.x), Math.floor(p.pos.z));   // soft: undefined while cold (round 5)
    if (!s || (s.kind || s.type) !== 'manor' || M.manors[s.id]) return;
    if (Math.hypot(s.x - p.pos.x, s.z - p.pos.z) > 40) return;
    M.manors[s.id] = 1;
    const y = g.world.top(s.x, s.z, p.pos.y + 24);
    const list = ['cleaver', 'cleaver', 'hexwright', 'cleaver'];
    list.forEach((t, k) => { const a = k * 1.57, e = g.entities.spawn(t, s.x + Math.cos(a) * 4 + 0.5, (y > -Infinity ? y : p.pos.y) + 1, s.z + Math.sin(a) * 4 + 0.5); if (e) e.ai.goal = [s.x, s.z]; });
  },
  save() { return M; },
  load(o) { M.manors = o?.manors || {}; },
});
