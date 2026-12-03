// More living and unliving kinds (our own designs, classic-style stats), each on the brain framework (ai/brain.js):
// undead by place (bog bodies in swamps, grave knights by battlefields and castles, bone riders on the plains at
// night), cave dwellers (burrowers out of gravel and dirt, glow crawlers, the deep stalker that hunts by sound),
// wildlife (deer, wild boar, birds by day, owls by night, fireflies), and rare named elites with loot.
import { BY_NAME as B, BLOCKS, ITEMS } from '../../blocks.js';
import { stampIdentity, identSeed } from '../../magic/identity.js';   // a champion's spoils are one of a kind
import { system, AI } from '../../registry.js';
import { MOBS } from '../../entities.js';
import { biped, quad, cube } from '../../mobs/hostile.js';
import { addSpawn } from '../../spawns.js';
import { navigate } from './ai/nav.js';
import * as THREE from '../../../vendor/three.module.js';

const D = (name, o) => (MOBS[name] = Object.assign({ display: name, w: 0.6, h: 1.95, health: 20, speed: 0.1, xp: 5, drops: [], dims: [0] }, o));
// ---------------------------------------------------------------- undead
D('bog_body', { display: 'Bog Body', ai: 'zombie', hostile: true, undead: true, burns: false, damage: 3, onHit: { slow: [1, 100] }, drops: [[B.raw_meat, 0, 2, 1], [B.brown_mushroom ?? B.bone, 0, 1, 0.3]],
  model: () => biped({ skin: '#6a5a3a', shirt: '#3a3a20', pants: '#2a2a18', eye: '#c8c060', forward: true }) });
D('grave_knight', { display: 'Grave Knight', ai: 'zombie', hostile: true, undead: true, burns: true, health: 30, damage: 5, xp: 10, knockResist: 0.5, gearAlways: true, drops: [[B.iron_ingot, 0, 2, 1], [B.bone, 0, 2, 1]],
  model: () => biped({ skin: '#8a8a90', shirt: '#6a6a74', pants: '#4a4a54', eye: '#d04020', cap: '#9a9aa4', forward: true, held: '#b0b0b8' }) });
D('bone_rider', { display: 'Bone Rider', ai: 'skeleton', hostile: true, undead: true, burns: true, health: 25, damage: 3, speed: 0.15, w: 1.2, h: 2.6, xp: 10, drops: [[B.bone, 1, 3, 1], [B.arrow, 0, 3, 1], [B.saddle ?? B.bone, 0, 1, 0.1]],
  model: () => { const r = quad({ body: '#d8d4c4', bw: 10, bh: 10, bl: 20, hw: 6, hh: 8, hd: 10, leg: 14, lw: 3, eye: '#202020' }), s = biped({ skin: '#e0dcd0', shirt: '#c8c4b8', pants: '#b8b4a8', eye: '#202020' }); s.root.position.y = 1.1; s.root.scale.setScalar(0.85); r.root.add(s.root); return r; } });
// ---------------------------------------------------------------- caves
D('burrower', { display: 'Burrower', ai: 'zombie', hostile: true, w: 0.8, h: 0.6, health: 12, damage: 2, speed: 0.12, xp: 3, maxFall: 4, drops: [[B.flint, 0, 1, 0.5], [B.gravel, 0, 2, 1]],
  model: () => quad({ body: '#7a6a5a', bw: 8, bh: 6, bl: 12, hw: 6, hh: 5, hd: 5, leg: 3, lw: 2, eye: '#f0d060', tusk: '#e8e0c8' }) });
D('glow_crawler', { display: 'Glow Crawler', ai: 'spider', hostile: true, climbs: true, w: 0.9, h: 0.5, health: 12, damage: 2, speed: 0.14, xp: 5, drops: [[B.string, 0, 2, 1], [B.sunshard_dust ?? B.string, 0, 1, 0.3]],
  model: () => quad({ body: '#1a3a3a', head: '#2a5a5a', bw: 10, bh: 5, bl: 10, hw: 7, hh: 5, hd: 5, leg: 4, lw: 1.5, eye: '#60ffd0', glowEye: true, legs6: true }) });
D('deep_stalker', { display: 'Deep Stalker', ai: 'deepstalker', hostile: true, w: 0.8, h: 2.2, health: 40, damage: 7, speed: 0.11, xp: 15, drops: [[B.hush_shard ?? B.bone, 1, 2, 1]],
  model: () => biped({ skin: '#2a2e34', shirt: '#1a1e24', pants: '#14181c', eye: '#2a2e34', tall: true, s: 1.15 }) });
// hunts by sound alone: steps, broken blocks; blind to a still, quiet player
AI.deepstalker = (E, e, c) => {   // its own name: 'stalker' is the forest's (mobs/forest.js) and this overwrote it
  const g = c.game, p = g.player;
  if (e.hurt > 8) e.mem = { x: p.pos.x, y: p.pos.y, z: p.pos.z, t: g.ticks };
  const moving = p && !p.sneak && Math.hypot(p.vel?.x || 0, p.vel?.z || 0) > 0.03 && c.dist < 16;
  if (moving) e.mem = { x: p.pos.x, y: p.pos.y, z: p.pos.z, t: g.ticks };
  if (e.mem && g.ticks - e.mem.t < 200) {
    if (c.dist < 2 && e.ai.cd === 0) { p.hurt(e.def.damage, e.def.display, e.pos, e); e.ai.cd = 20; e.attackAnim = 8; }
    const r = navigate(g, e, e.mem.x, e.mem.y, e.mem.z); if (r.jump && e.onGround) e.vel.y = 0.42; e.ai.spd = 1; if (r.arrived) e.mem = null; return { mx: r.mx, mz: r.mz };
  }
  return AI.zombie ? { mx: 0, mz: 0 } : { mx: 0, mz: 0 };
};
// ---------------------------------------------------------------- wildlife
D('fallow_deer', { display: 'Deer', ai: 'deer', w: 0.9, h: 1.6, health: 10, speed: 0.12, xp: 2, drops: [[B.raw_meat ?? B.leather, 1, 2, 1], [B.leather, 0, 1, 1]],
  model: () => quad({ body: '#a07040', head: '#a87848', bw: 8, bh: 8, bl: 16, hw: 5, hh: 6, hd: 7, leg: 14, lw: 2, horn: '#d8c8a0', eye: '#101010' }) });
// skittish: bolts away from a player who comes near without sneaking
AI.deer = (E, e, c) => {
  const p = c.game.player;
  if (p && !p.sneak && c.dist < 10) { e.ai.flee = 60; }
  return AI.passive(E, e, { ...c, game: c.game });
};
D('wild_boar', { display: 'Boar', ai: 'boar_w', w: 0.9, h: 0.9, health: 14, damage: 3, speed: 0.1, xp: 3, drops: [[B.raw_pork ?? B.raw_meat, 1, 3, 1], [B.leather, 0, 1, 1]],
  model: () => quad({ body: '#4a3428', head: '#3a2a20', bw: 9, bh: 8, bl: 14, hw: 7, hh: 6, hd: 6, leg: 5, lw: 3, tusk: '#e8e0c8', eye: '#101010' }) });
AI.boar_w = (E, e, c) => {   // neutral: charges whoever hurts it
  if (e.hurt > 8) e.ai.angry = 300;
  if (e.ai.angry > 0) { e.ai.angry--; const p = c.game.player; if (c.dist < 1.8 && e.ai.cd === 0) { p.hurt(e.def.damage, e.def.display, e.pos, e); e.ai.cd = 20; } const r = navigate(c.game, e, p.pos.x, p.pos.y, p.pos.z); if (r.jump && e.onGround) e.vel.y = 0.42; return { mx: r.mx, mz: r.mz }; }
  return AI.passive(E, e, c);
};
const birdModel = (body, wing, s = 1) => () => { const g = new THREE.Group(), b = cube(4, 4, 6, body); b.position.y = 0.3; g.add(b); const wings = []; for (const sx of [-1, 1]) { const w = cube(5, 0.6, 4, wing); w.position.set(sx * 0.22, 0.35, 0); g.add(w); wings.push(w); } g.scale.setScalar(s); return { root: g, head: b, legs: [], arms: [], wings }; };
D('songbird', { display: 'Bird', ai: 'bird', fly: true, ambient: true, w: 0.4, h: 0.4, health: 3, speed: 0.1, xp: 1, drops: [[B.feather, 0, 1, 1]], model: birdModel('#8a6a4a', '#5a4a3a') });
D('barn_owl', { display: 'Owl', ai: 'bird', fly: true, ambient: true, night: true, w: 0.5, h: 0.6, health: 6, speed: 0.08, xp: 1, drops: [[B.feather, 0, 2, 1]], model: birdModel('#d8c8a0', '#a8987a', 1.3) });
D('firefly', { display: 'Firefly', ai: 'bird', fly: true, ambient: true, night: true, w: 0.2, h: 0.2, health: 1, speed: 0.04, xp: 0, drops: [], glow: true,
  model: () => { const g = new THREE.Group(), b = cube(1.5, 1.5, 1.5, '#e8ff80', true); b.position.y = 0.1; g.add(b); return { root: g, head: null, legs: [], arms: [] }; } });
AI.bird = (E, e, c) => {   // flits between points a few blocks up; day birds roost at night, night birds by day (they rest on the ground)
  const g = c.game, day = (g.daylight ?? 1) > 0.5, awake = e.def.night ? !day : day, ai = e.ai;
  if (!awake) { e.vel.y -= 0.02; e.vel.x *= 0.8; e.vel.z *= 0.8; return { mx: 0, mz: 0 }; }
  if (!ai.goal || ai.t <= 0 || Math.hypot(ai.goal.x - e.pos.x, ai.goal.z - e.pos.z) < 1) { ai.t = 40 + Math.random() * 80; const top = g.world.top?.(e.pos.x, e.pos.z, e.pos.y + 20) ?? e.pos.y; ai.goal = { x: e.pos.x + (Math.random() - 0.5) * 16, y: Math.max(top + 2, e.pos.y + (Math.random() - 0.5) * 3), z: e.pos.z + (Math.random() - 0.5) * 16 }; }
  if (c.dist < 4 && g.player && !g.player.sneak) { ai.goal.y += 0.3; ai.goal.x += (e.pos.x - g.player.pos.x) * 0.2; ai.goal.z += (e.pos.z - g.player.pos.z) * 0.2; }   // startled up and away
  const dx = ai.goal.x - e.pos.x, dy = ai.goal.y - e.pos.y, dz = ai.goal.z - e.pos.z, l = Math.hypot(dx, dy, dz) || 1, sp = e.def.speed * 0.3;
  e.vel.x += dx / l * sp; e.vel.y += dy / l * sp + 0.01; e.vel.z += dz / l * sp; e.vel.x *= 0.9; e.vel.y *= 0.9; e.vel.z *= 0.9;
  for (const w of e.model?.wings || []) w.rotation.z = Math.sin((g.ticks || 0) * 1.6) * 0.7 * Math.sign(w.position.x);
  e.yaw = Math.atan2(-dx, -dz);
  return { mx: 0, mz: 0 };
};

// ---------------------------------------------------------------- where they live (classic-style weights and packs)
const NIGHT_PLAINS = ['plains', 'meadow', 'savanna'];
for (const [cat, row] of [
  ['monster', { type: 'bog_body', w: 60, n: [2, 4], biomes: ['swamp', 'mangrove_swamp'], cave: false }],
  ['monster', { type: 'grave_knight', w: 80, n: [1, 2], structure: 'battlefield', anyLight: false }],
  ['monster', { type: 'grave_knight', w: 30, n: [1, 1], structure: 'castle' }],
  ['monster', { type: 'bone_rider', w: 8, n: [1, 1], biomes: NIGHT_PLAINS, cave: false }],
  ['monster', { type: 'burrower', w: 40, n: [2, 3], cave: true }],
  ['monster', { type: 'glow_crawler', w: 30, n: [1, 2], cave: true }],
  ['monster', { type: 'deep_stalker', w: 6, n: [1, 1], cave: true, deep: true, cap: 1 }],
  ['creature', { type: 'fallow_deer', w: 8, n: [2, 4], ground: ['grass'], biomes: ['forest', 'birch_forest', 'dark_forest', 'meadow', 'pine_taiga', 'aspen', 'beech'] }],
  ['creature', { type: 'wild_boar', w: 6, n: [2, 4], ground: ['grass', 'coarse_dirt'], biomes: ['forest', 'dark_forest', 'savanna', 'pine_taiga'] }],
  ['ambient', { type: 'songbird', w: 10, n: [2, 4], cave: false, anyLight: true }],
  ['ambient', { type: 'barn_owl', w: 4, n: [1, 1], cave: false, anyLight: true }],
  ['ambient', { type: 'firefly', w: 10, n: [4, 8], biomes: ['swamp', 'meadow', 'plains', 'mangrove_swamp'], cave: false, anyLight: true }],
]) addSpawn('overworld', cat, row);

// ---------------------------------------------------------------- elites: rare named champions with loot
export const ELITE = { chance: 0.01, health: 3, damage: 1.5, names: ['the Hollow-Eyed', 'Gravewarden', 'the Long Night', 'Ashjaw', 'the Rot King', 'Old Marrow', 'the Lantern-Thief'] };
export function makeElite(e, rnd = Math.random) {
  e.elite = true; e.health = Math.round(e.health * ELITE.health); e.dmgMul = (e.dmgMul || 1) * ELITE.damage; e.persist = true;
  e.tag = (e.def.display || 'Champion') + ' ' + ELITE.names[Math.floor(rnd() * ELITE.names.length)];
  e.eliteLoot = [[B.gold_ingot, 2, 5], [B.iron_ingot, 2, 6], [B.golden_apple, 1, 1], [B.enchanted_book ?? B.book, 1, 1]].filter(([id]) => id !== undefined);
  e.mesh?.scale?.setScalar?.(1.15);
  return e;
}
let installed = null;
system({
  name: 'parity_bestiary',
  tick(g) {
    if (installed === g || !g.entities) return; installed = g; globalThis.__parityTHREE ||= g.THREE;
    const E = g.entities, s0 = E.spawn.bind(E);
    E.spawn = (...a) => { const e = s0(...a); if (e?.def?.hostile && !e.def.boss && !e.def.mini && Math.random() < ELITE.chance) makeElite(e); return e; };
    g.events?.on?.('kill', e => { if (e?.elite) (e.eliteLoot || []).forEach(([id, a, b], j) => { const st = (ITEMS[id]?.maxStack || 64) <= 1 ? stampIdentity({ id, n: 1 }, identSeed(g.seed | 0, e.pos.x, e.pos.y, e.pos.z, ((g.ticks | 0) + j) & 0xffff, id), { place: 'on the body of a champion of the dark', origin: 'evil', strong: true }) : null; E.dropItem(id, a + Math.floor(Math.random() * (b - a + 1)), e.pos.x, e.pos.y + 0.5, e.pos.z, st?.ess ? { ess: st.ess } : null); }); });   // a champion's spoils are one of a kind (src/magic/identity.js)
  },
});
