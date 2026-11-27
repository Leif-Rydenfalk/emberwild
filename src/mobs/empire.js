// Empire troops: the warlord (a captain who leads raids and holds the seats) and the gloom magus (the dark
// mage of the empires: curses, summoned spirits, a withering field that corrupts the ground, darkness). The
// rank and file are the classic raiders of src/mobs/raiders.js (reaver, cleaver, hexwright, ironhorn).
// Evoker-like: a gloom magus always drops an Undying Knot (the totem analogue) and often an Elixir of Death.
import * as THREE from '../../vendor/three.module.js';
import { BY_NAME as B } from '../blocks.js';
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { BLOCKS, ITEMS } from '../blocks.js';
import { ILLAGERS } from '../balance.js';
import { DECOR } from '../decor.js';
import { steerTo, PathBudget } from '../villagers/path.js';
import { steer as squadSteer, sharedGet } from '../army/squad.js';
import { biped, cube, hunt, wander, nearestMob, strike, shootAt } from './hostile.js';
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

// ---------- the mirror magus: the illusioner analogue (classic: 32 hp, a bow, blindness, four mirror images) ----------
export const MIRROR = { health: 32, blindEvery: 340, blindTicks: 400, imagesEvery: 340, images: 4, imageLife: 60, range: 16 };
AI.mirror_magus = (E, e, c) => {
  const g = c.game, ai = e.ai, p = g.player;
  ai.blind = (ai.blind ?? 120) - 1; ai.imgs = (ai.imgs ?? 200) - 1;
  if (!(c.target && c.dist < 22)) return roam(E, e, c);
  c.face(c.dx, c.dz);
  if (ai.imgs <= 0) {
    // it turns unseen for a moment and four images of it scatter round it
    ai.imgs = MIRROR.imagesEvery; e.fx?.add?.('invis', 1, MIRROR.imageLife);
    for (let k = 0; k < MIRROR.images; k++) { const a = k / MIRROR.images * 6.283, m = E.spawn('mirror_image', e.pos.x + Math.cos(a) * 3, e.pos.y, e.pos.z + Math.sin(a) * 3); if (m) { m.ai.life = MIRROR.imageLife; m.ai.of = e.id; } }
    g.particles?.burst?.(e.pos.x, e.pos.y + 1.2, e.pos.z, 0x6080ff, 20, 0.3);
  } else if (ai.blind <= 0 && c.dist < MIRROR.range) {
    ai.blind = MIRROR.blindEvery; e.attackAnim = 10; p.fx?.add?.('blindness', 1, MIRROR.blindTicks);
  } else if (ai.cd === 0 && c.dist < MIRROR.range) { ai.cd = 40; shootAt(E, e, c, 0.6); }
  return c.dist > 12 ? { mx: c.dx, mz: c.dz } : c.dist < 6 ? { mx: -c.dx, mz: -c.dz } : { mx: 0, mz: 0 };
};
AI.mirror_image = (E, e, c) => { e.ai.life = (e.ai.life ?? 60) - 1; if (e.ai.life <= 0) { e.health = 0; E.damage?.(e, 99, null, 0); return { mx: 0, mz: 0 }; } return wander(e, c); };
def('mirror_magus', { display: 'Mirror Magus', ai: 'mirror_magus', dims: [0, 2], health: MIRROR.health, damage: 4, speed: 0.09, xp: 12, raider: true,
  drops: [[B.bow, 1, 1, 0.085], [B.lumen_shard, 0, 1, 0.5]],
  model: () => biped({ skin: '#5a6070', shirt: '#1a2a5a', pants: '#1a2a5a', eye: '#a0c0ff', nose: true, robe: true, armc: '#2a3a7a', held: '#6a4a2a' }) });
def('mirror_image', { display: 'Mirror Magus', ai: 'mirror_image', health: 1, damage: 0, speed: 0.09, xp: 0, hostile: false, raider: true, drops: [],
  model: () => biped({ skin: '#5a6070', shirt: '#1a2a5a', pants: '#1a2a5a', eye: '#a0c0ff', nose: true, robe: true, armc: '#2a3a7a', held: '#6a4a2a', glow: true }) });

// ---------- doors: raiders open wooden doors in a raid; a cleaver (vindicator) breaks them on Hard (classic 240 ticks) ----------
export const DOORS = { breakTicks: 240, every: 5 };
export function doorAhead(get, e) {
  const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
  for (const d of [0.7, 1.1]) for (const dy of [0, 1]) {
    const x = Math.floor(e.pos.x + fx * d), y = Math.floor(e.pos.y) + dy, z = Math.floor(e.pos.z + fz * d), id = get(x, y, z), dd = BLOCKS[id]?.door;
    if (dd && !dd.open && !BLOCKS[id].powerOnly) return { x, y: dd.up ? y - 1 : y, z, id: dd.up ? id - 1 : id, d: Object.assign({}, dd, { up: 0 }) };
  }
  return null;
}
// the two ids of the door at its lower half, opened (or the same door, closed)
export function doorOpened(id, d) { const fam = id - (d.axis * 4 + d.open * 2 + d.up); const base = fam + d.axis * 4 + 2; return [base, base + 1]; }
export function doorTick(g, e, rand = Math.random) {
  if (!e.def.raider || e.dead || !(e.raid || e.emp != null)) return null;
  const w = g.world, D = doorAhead((x, y, z) => w.get(x, y, z), e);
  if (!D) { e.ai.doorT = 0; return null; }
  const hard = (g.rules?.difficulty ?? g.difficulty) === 'hard', breaker = e.type === 'cleaver' && hard && g.rules?.mobGriefing !== false;
  if (breaker) {
    const k = D.x + ',' + D.y + ',' + D.z;
    if (e.ai.doorK !== k) { e.ai.doorK = k; e.ai.doorT = 0; }
    e.ai.doorT = (e.ai.doorT || 0) + DOORS.every; e.attackAnim = 6;
    if (e.ai.doorT >= DOORS.breakTicks) { w.setMany([[D.x, D.y, D.z, 0], [D.x, D.y + 1, D.z, 0]]); e.ai.doorT = 0; g.audio?.play?.('break'); return 'broke'; }
    return 'breaking';
  }
  if (!e.raid) return null;                 // only a raid opens doors (classic: raiders in a raid open them)
  const [a, b2] = doorOpened(D.id, D.d); w.setMany([[D.x, D.y, D.z, a], [D.x, D.y + 1, D.z, b2]]); g.audio?.play?.('door');
  return 'opened';
}
system({ name: 'raider_doors', perPlayer: false, tick(g) {
  if ((g.ticks | 0) % DOORS.every) return;
  const lists = g.ents ? [g.ents[0]] : [g.entities];
  for (const E of lists) if (E) for (const e of E.list) if (e.def?.raider && (e.raid || e.emp != null)) doorTick(g, e);
} });

// ---------- the gleaner: the allay analogue, a small light spirit kept in outpost cages ----------
// Classic allay: hand it an item and it seeks matching items lying within 32 blocks, carries them (up to a
// stack) and brings them to you; empty-handed use takes its item back. It never strays far from you.
export const GLEANER = { seek: 32, follow: 64, deliver: 2, health: 20, noteR: 16, noteTicks: 600, danceR: 10, dupCd: 6000, shard: 'cave_crystal_shard' };
// a jukebox playing within reach of a point (decor.js DECOR records: 'dim:x,y,z' -> { disc })
export function jukeboxNear(dim, x, y, z, r = GLEANER.danceR) {
  for (const [k, rec] of DECOR) { if (!rec?.disc || !k.startsWith(dim + ':')) continue; const [a, b2, c] = k.slice(k.indexOf(':') + 1).split(',').map(Number); if (Math.hypot(a - x, b2 - y, c - z) <= r) return [a, b2, c]; }
  return null;
}
function gleanerUse({ game, ent, stack }) {
  const p = game.player;
  // dancing to a jukebox and given a cave crystal shard, it splits in two (classic: an amethyst shard, 5 minutes apart)
  if (stack && ITEMS[stack.id]?.name === GLEANER.shard && ent.dancing && (ent.dupAt ?? 0) <= (game.ticks | 0)) {
    p.consumeHeld?.(1); ent.dupAt = (game.ticks | 0) + GLEANER.dupCd;
    const E = game.entities, twin = E?.spawn?.('gleaner', ent.pos.x + 0.3, ent.pos.y, ent.pos.z + 0.3);
    if (twin) twin.dupAt = ent.dupAt;
    game.particles?.burst?.(ent.pos.x, ent.pos.y + 0.5, ent.pos.z, 0xd8a0ff, 14);
    return;
  }
  if (stack && !ent.like) { ent.like = stack.id; ent.owner = p; ent.carry = 0; p.consumeHeld?.(1); game.particles?.burst?.(ent.pos.x, ent.pos.y + 0.5, ent.pos.z, 0x9ad8ff, 8); return; }
  if (!stack && ent.like) { p.give?.(ent.like, 1 + (ent.carry || 0)); ent.like = null; ent.carry = 0; }
}
AI.gleaner = (E, e, c) => {
  const g = c.game, ai = e.ai, owner = e.owner && !e.owner.dead ? e.owner : null;
  let goal = null;
  const now = g.ticks | 0, note = e.noteAt && (e.noteUntil ?? 0) > now ? e.noteAt : null;
  if ((now + (e.id | 0)) % 20 === 0) e.dancing = !!jukeboxNear(g.world?.dim | 0, e.pos.x, e.pos.y, e.pos.z);
  if (e.dancing) { e.yaw = (e.yaw || 0) + 0.3; }
  if (e.like && owner) {
    const max = ITEMS[e.like]?.maxStack ?? 64;
    if ((e.carry || 0) < max - 1) {
      let best = null, bd = GLEANER.seek;
      for (const d of E.drops || []) { if (d.id !== e.like || d.n <= 0) continue; const dd = Math.hypot(d.pos.x - e.pos.x, d.pos.y - e.pos.y, d.pos.z - e.pos.z); const hx = note ? note[0] : owner.pos.x, hz = note ? note[2] : owner.pos.z; if (dd < bd && Math.hypot(d.pos.x - hx, d.pos.z - hz) < (note ? GLEANER.noteR : GLEANER.follow)) { bd = dd; best = d; } }
      if (best) { goal = best.pos; if (bd < 1.2) { const k = Math.min(best.n, max - 1 - (e.carry || 0)); e.carry = (e.carry || 0) + k; best.n -= k; } }
    }
    const home = note ? { x: note[0] + 0.5, y: note[1], z: note[2] + 0.5 } : owner.pos;   // a note block it heard calls it for 30 s
    if (!goal && e.carry > 0) {
      goal = home;
      if (Math.hypot(home.x - e.pos.x, home.z - e.pos.z) < GLEANER.deliver) { E.dropItem?.(e.like, e.carry, home.x, home.y + 1, home.z); e.carry = 0; }
    }
    if (!goal && Math.hypot(home.x - e.pos.x, home.z - e.pos.z) > 6) goal = home;
  }
  if (!goal) { e.vel.multiplyScalar?.(0.9); ai.t = (ai.t || 0) - 1; return; }
  const dx = goal.x - e.pos.x, dy = goal.y + 1 - e.pos.y, dz = goal.z - e.pos.z, l = Math.hypot(dx, dy, dz) || 1;
  e.vel.x += dx / l * 0.02; e.vel.y += dy / l * 0.02; e.vel.z += dz / l * 0.02; e.vel.multiplyScalar?.(0.9); c.face(dx, dz);
};
MOBS.gleaner = { display: 'Gleaner', ai: 'gleaner', w: 0.35, h: 0.6, health: GLEANER.health, speed: 0.1, xp: 0, dims: [0, 1, 2], fly: true, hostile: false, drops: [], onInteract: gleanerUse,
  model: () => { const m = biped({ skin: '#a8e0ff', shirt: '#7ac0f0', pants: '#7ac0f0', eye: '#203050', glow: true, s: 0.35 }); const wing = cube(14, 6, 0.5, '#d8f0ff', true, 0.6); wing.position.set(0, 20 / 16, 3 / 16); m.root.add(wing); return m; } };
void ILLAGERS;
// a note block heard within 16 blocks calls every gleaner near it (glimmer.js emits 'note')
let noteHooked = null;
export function hearNote(E, now, x, y, z) {
  let n = 0;
  for (const e of E?.list || []) if (e.type === 'gleaner' && !e.dead && Math.hypot(e.pos.x - x, e.pos.y - y, e.pos.z - z) <= GLEANER.noteR) { e.noteAt = [x, y, z]; e.noteUntil = now + GLEANER.noteTicks; n++; }
  return n;
}
system({ name: 'gleaner_music', perPlayer: false, tick(g) {
  if (noteHooked === g.events || !g.events?.on) return; noteHooked = g.events;
  g.events.on('note', (x, y, z) => hearNote(g.ents?.[g.world?.dim | 0] || g.entities, g.ticks | 0, x, y, z));
} });

// ---------- raiders find their prey through rooms, doors and stairs ----------
// When a raider's target (the player, or folk in a raid) is out of its line of sight (inside a house, upstairs),
// it walks a budgeted A* path (villagers/path.js) instead of straight at the wall; doors on the way open (above).
export const RAID_PATH = { budget: new PathBudget(3, 700), losEvery: 10, range: 48 };
const solidAt = (w, x, y, z, get = null) => { const b = (get || w.get.bind(w))(Math.floor(x), Math.floor(y), Math.floor(z)); const d = BLOCKS[b]; return b < 0 || (!!d?.solid && !d.door && d.shape !== 'cross'); };
export function lineOfSight(w, a, b, get = null) {
  const dx = b.x - a.x, dy = (b.y + 1.5) - (a.y + 1.5), dz = b.z - a.z, n = Math.ceil(Math.hypot(dx, dy, dz) * 2);
  for (let k = 1; k < n; k++) { const t = k / n; if (solidAt(w, a.x + dx * t, a.y + 1.5 + dy * t, a.z + dz * t, get)) return false; }
  return true;
}
function preyOf(E, e, c, range) {
  let best = c.target ? c.game.player : null, bd = best ? c.dist : range;
  for (const o of E.list) { if (o === e || o.dead || !isRaidPrey(o)) continue; const d = Math.hypot(o.pos.x - e.pos.x, o.pos.y - e.pos.y, o.pos.z - e.pos.z); if (d < bd) { bd = d; best = o; } }
  return best;
}
export function raidSteer(E, e, c, out) {
  if (!(e.raid || e.emp != null) || e.def.fly || !out) return out;
  // a squad member out of the fight takes its slot, marches on the target or falls back (src/army/squad.js)
  const I = e.sqIntent;
  const doors = e.type === 'cleaver' && (c.game.rules?.difficulty ?? c.game.difficulty) === 'hard' && c.game.rules?.mobGriefing !== false ? 'break' : e.raid ? 'open' : null;
  if (I && I.kind !== 'attack' && I.kind !== 'hold' && !(c.target && c.dist < 8)) {
    const r = squadSteer(c.game, e, I.x, e.pos.y, I.z, { doors }) || { mx: I.x - e.pos.x, mz: I.z - e.pos.z };
    c.face?.(r.mx, r.mz); return Object.assign({}, out, { mx: r.mx, mz: r.mz });
  }
  const g = c.game, w = g.world, ai = e.ai, t = preyOf(E, e, c, RAID_PATH.range);
  if (!t) return out;
  if (!ai.losT || (g.ticks | 0) >= ai.losT) { ai.losT = (g.ticks | 0) + RAID_PATH.losEvery; ai.los = lineOfSight(w, e.pos, t.pos, sharedGet(g)); }
  if (ai.los) return out;
  const st = squadSteer(g, e, t.pos.x, t.pos.y, t.pos.z, { doors }) || steerTo(g, e, [Math.floor(t.pos.x), Math.floor(t.pos.y + 0.01), Math.floor(t.pos.z)], RAID_PATH.budget);
  return Object.assign({}, out, { mx: st.mx, mz: st.mz });
}
for (const name of ['reaver', 'cleaver', 'hexwright', 'ironhorn', 'warlord', 'gloom_magus']) {
  const f = AI[name]; if (!f || f.raidSteered) continue;
  const wrapped = (E, e, c) => raidSteer(E, e, c, f(E, e, c));
  wrapped.raidSteered = true; AI[name] = wrapped;
}
