// More animals with classic roles: bear (neutral, snowy lands), llama (neutral, spits, meadows and savanna),
// dolphin (neutral, oceans, gives swimmers grace), squid (ink), turtle (beaches, scutes, turtle shell helmet),
// axolotl (hunts fish and drowned, plays dead), frog (swamps, hops and swims). Our internal names, real displays.
import * as THREE from '../../../vendor/three.module.js';
import { MOBS } from '../../entities.js';
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, AI, HOOKS } from '../../registry.js';
import { addSpawn } from '../../spawns.js';
import { shaped } from '../../recipes.js';

const mats = new Map();
const mat = c => { if (!mats.has(c)) mats.set(c, new THREE.MeshLambertMaterial({ color: c })); return mats.get(c).clone(); };
const box = (w, h, d, c) => new THREE.Mesh(new THREE.BoxGeometry(w / 16, h / 16, d / 16), mat(c));
function body(o) {   // a four-legged (or legless) box animal
  const g = new THREE.Group(), s = o.s || 1, leg = o.leg || 0;
  const b = box(o.bw, o.bh, o.bl, o.body); b.position.y = (leg + o.bh / 2) / 16; g.add(b);
  const head = new THREE.Group(); head.position.set(0, (leg + o.bh * (o.headY ?? 0.8)) / 16, -o.bl / 32); g.add(head);
  const hm = box(o.hw, o.hh, o.hd, o.head || o.body); hm.position.z = -o.hd / 32; head.add(hm);
  for (const sx of [-1, 1]) { const e = box(1.2, 1.2, 0.4, o.eye || '#151515'); e.position.set(sx * o.hw / 40, o.hh / 80, -o.hd / 16 - 0.01); head.add(e); }
  if (o.ears) for (const sx of [-1, 1]) { const e = box(o.ears[0], o.ears[1], 1, o.earc || o.head || o.body); e.position.set(sx * o.hw / 40, o.hh / 32 + o.ears[1] / 32, -o.hd / 32); head.add(e); }
  if (o.fin) { const f = box(1, 4, 4, o.fin); f.position.set(0, (leg + o.bh) / 16 + 0.1, 0); g.add(f); }
  if (o.shell) { const sh = box(o.bw + 2, 3, o.bl + 2, o.shell); sh.position.y = (leg + o.bh) / 16 + 0.05; g.add(sh); }
  if (o.tentacles) for (let i = 0; i < 8; i++) { const t = box(1.5, 8, 1.5, o.body); const a = i / 8 * 6.28; t.position.set(Math.cos(a) * o.bw / 40, -0.1, Math.sin(a) * o.bw / 40); g.add(t); }
  if (o.gills) for (const sx of [-1, 1]) { const gl = box(3, 3, 1, o.gills); gl.position.set(sx * (o.hw / 32 + 0.06), o.hh / 32, -o.hd / 32); head.add(gl); }
  const legs = [];
  if (leg) { const lx = o.bw / 2 - (o.lw || 2) / 2, lz = o.bl / 2 - (o.lw || 2) / 2; for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const lg = new THREE.Group(); lg.position.set(sx * lx / 16, leg / 16, sz * lz / 16); const m = box(o.lw || 2, leg, o.lw || 2, o.legc || o.body); m.position.y = -leg / 32; lg.add(m); g.add(lg); legs.push(lg); } }
  g.scale.setScalar(s);
  return { root: g, head, legs, arms: [] };
}

// ---------------------------------------------------------------- behaviour
const wet = (w, x, y, z) => { const b = w.get(Math.floor(x), Math.floor(y), Math.floor(z)); return b > 0 && BLOCKS[b]?.liquid && (BLOCKS[b].fluid || BLOCKS[b].name) === 'water'; };
function retaliate(E, e, c, range = 16) {   // neutral: hit it and it comes for you
  if (e.hurt > 8 && !e.def.passiveOnly) e.ai.angry = 400;
  if (!(e.ai.angry > 0) || c.game.player.dead || c.game.player.mode === 'creative') return null;
  e.ai.angry--;
  if (c.dist > range) { e.ai.angry = 0; return null; }
  c.face?.(c.dx, c.dz);
  if (c.dist < 1.6 + e.w / 2 && e.ai.cd === 0 && Math.abs(c.dy) < 2) { c.game.player.hurt(e.def.damage, e.def.display, e.pos, e); e.ai.cd = 20; e.attackAnim = 8; }
  return { mx: c.dx, mz: c.dz };
}
AI.bear = (E, e, c) => retaliate(E, e, c) || (AI.grazer ? AI.grazer(E, e, c) : null);
AI.llama = (E, e, c) => {
  if (e.hurt > 8) e.ai.angry = 200;
  if (e.ai.angry > 0 && !c.game.player.dead) {
    e.ai.angry--; c.face?.(c.dx, c.dz);
    if (e.ai.cd === 0 && c.dist < 12 && E.shoot) {
      e.ai.cd = 40; const T = c.game.THREE || THREE;
      E.shoot('arrow', new T.Vector3(e.pos.x, e.pos.y + e.h * 0.85, e.pos.z), new T.Vector3(c.dx, c.dy + 1.2, c.dz), e, 0.6);
      const pr = E.projectiles?.[E.projectiles.length - 1]; if (pr) { pr.dmg = 1; pr.spit = true; pr.mesh?.scale?.set?.(2, 2, 0.15); pr.mesh?.material?.color?.set?.(0xe8e8d0); }
    }
    return { mx: 0, mz: 0 };
  }
  return AI.grazer ? AI.grazer(E, e, c) : null;
};
function swimmer(E, e, c) {   // the fish walk, at the def's own speed
  return AI.fish ? AI.fish(E, e, c) : null;
}
AI.dolphin = (E, e, c) => {
  const r = retaliate(E, e, c, 12);
  if (r && wet(c.game.world, e.pos.x, e.pos.y + 0.2, e.pos.z)) { const l = Math.hypot(c.dx, c.dy, c.dz) || 1; e.vel.x += c.dx / l * 0.03; e.vel.y += c.dy / l * 0.03; e.vel.z += c.dz / l * 0.03; return { mx: 0, mz: 0 }; }
  const p = c.game.player;
  if (c.dist < 10 && p.inWater && p.sprint) GRACE.t = Math.max(GRACE.t, 100);   // swimming alongside: grace
  return swimmer(E, e, c);
};
AI.squid = (E, e, c) => {
  if (e.hurt === 9 && c.game.particles) c.game.particles.burst(e.pos.x, e.pos.y + 0.4, e.pos.z, 0x101018, 30, 0.2);   // ink
  return swimmer(E, e, c);
};
AI.turtle = (E, e, c) => (wet(c.game.world, e.pos.x, e.pos.y + 0.2, e.pos.z) ? swimmer(E, e, c) : AI.grazer ? AI.grazer(E, e, c) : null);
AI.axolotl = (E, e, c) => {
  const g = c.game, w = g.world;
  if (e.health < e.def.health / 3 && !(e.ai.dead > 0) && !e.ai.played) { e.ai.dead = 200; e.ai.played = true; }   // plays dead, mends
  if (e.ai.dead > 0) { e.ai.dead--; e.vel.x = e.vel.z = 0; if (e.ai.dead % 20 === 0) e.health = Math.min(e.def.health, e.health + 1); return { mx: 0, mz: 0 }; }
  if (e.health >= e.def.health) e.ai.played = false;
  if (!wet(w, e.pos.x, e.pos.y + 0.2, e.pos.z)) return AI.grazer ? AI.grazer(E, e, c) : null;
  let prey = null, pd = 8;
  for (const o of E.list) { if (o === e || o.dead || !(o.def?.ai === 'fish' || /tidewalker|sentinel/.test(o.type))) continue; const d = Math.hypot(o.pos.x - e.pos.x, o.pos.y - e.pos.y, o.pos.z - e.pos.z); if (d < pd) { pd = d; prey = o; } }
  if (prey) {
    const dx = prey.pos.x - e.pos.x, dy = prey.pos.y - e.pos.y, dz = prey.pos.z - e.pos.z, l = Math.hypot(dx, dy, dz) || 1;
    e.vel.x += dx / l * 0.03; e.vel.y += dy / l * 0.03; e.vel.z += dz / l * 0.03; c.face?.(dx, dz);
    if (l < 1.2 && e.ai.cd === 0) { E.damage(prey, e.def.damage, e.pos, 0.3); e.ai.cd = 20; }
    return { mx: 0, mz: 0 };
  }
  return swimmer(E, e, c);
};
AI.frog = (E, e, c) => {
  const w = c.game.world;
  if (wet(w, e.pos.x, e.pos.y + 0.2, e.pos.z)) return swimmer(E, e, c);
  if (e.onGround && e.ai.cd === 0 && Math.random() < 0.05) { const a = Math.random() * 6.28; e.vel.y = 0.42; e.vel.x = Math.sin(a) * 0.18; e.vel.z = Math.cos(a) * 0.18; e.ai.cd = 30; }
  return { mx: 0, mz: 0 };
};

// ---------------------------------------------------------------- the roster
const D = o => Object.assign({ dims: [0], xp: 2, parityFauna: true }, o);
Object.assign(MOBS, {
  frostbear: D({ display: 'Bear', w: 1.4, h: 1.4, health: 30, damage: 6, speed: 0.1, ai: 'bear', drops: [[B.silverfin, 0, 2, 1], [B.rosefin, 0, 2, 0.25]], xp: 5,
    model: () => body({ bw: 14, bh: 14, bl: 20, body: '#f0f0ec', hw: 9, hh: 8, hd: 8, ears: [2, 2], leg: 10, lw: 5 }) }),
  packhorn: D({ display: 'Llama', w: 0.9, h: 1.87, health: 22, onSpawn: (E, e) => { e.health = 15 + Math.floor(Math.random() * 16); }, damage: 1, speed: 0.08, ai: 'llama', drops: [[B.leather, 0, 2, 1]], breed: ['hay_bale'],
    model: () => body({ bw: 10, bh: 10, bl: 16, body: ['#d8c8a8', '#8a6a48', '#f0ece4', '#5a4a3a'][(Math.random() * 4) | 0], hw: 6, hh: 14, hd: 6, headY: 1.6, ears: [1.5, 3], leg: 12, lw: 3 }) }),
  tidesong: D({ display: 'Dolphin', w: 0.9, h: 0.6, health: 10, damage: 3, speed: 0.12, ai: 'dolphin', fly: true, drops: [[B.silverfin, 0, 1, 1]], xp: 2,
    model: () => body({ bw: 8, bh: 7, bl: 18, body: '#7a8ca0', hw: 6, hh: 6, hd: 7, fin: '#6a7a8e' }) }),
  inkling: D({ display: 'Squid', w: 0.8, h: 0.8, health: 10, speed: 0.06, ai: 'squid', fly: true, drops: [[B.ink_sac, 1, 3, 1]], xp: 1,
    model: () => body({ bw: 12, bh: 14, bl: 12, body: '#2a3a5a', hw: 0.1, hh: 0.1, hd: 0.1, tentacles: true, eye: '#d0d0d0' }) }),
  shellback: D({ display: 'Turtle', w: 1.2, h: 0.4, health: 30, speed: 0.03, ai: 'turtle', drops: [[B.seagrass ?? B.hanging_vines, 0, 2, 1]], xp: 2, onSpawn: (E, e) => { if (Math.random() < 0.1) { e.age = -24000; e.mesh?.scale?.setScalar?.(0.4); } },
    model: () => body({ bw: 12, bh: 4, bl: 14, body: '#4a7a3a', shell: '#3a5a2a', hw: 5, hh: 4, hd: 5, leg: 2, lw: 3 }) }),
  mireling: D({ display: 'Axolotl', w: 0.75, h: 0.42, health: 14, damage: 2, speed: 0.08, ai: 'axolotl', fly: true, fishItem: false, drops: [], xp: 1,
    model: () => body({ bw: 7, bh: 4, bl: 12, body: ['#f0a0b8', '#a07050', '#e0d060', '#60c0e0'][(Math.random() * 4) | 0], gills: '#e04070', hw: 7, hh: 4, hd: 5, leg: 2, lw: 2 }) }),
  croaker: D({ display: 'Frog', w: 0.5, h: 0.5, health: 10, speed: 0.06, ai: 'frog', drops: [], xp: 1,
    model: () => body({ bw: 7, bh: 4, bl: 8, body: ['#b8783a', '#5a8a3a', '#d8d0b8'][(Math.random() * 3) | 0], hw: 7, hh: 3, hd: 4, headY: 1.2, leg: 2, lw: 2 }) }),
});
export const FAUNA = ['frostbear', 'packhorn', 'tidesong', 'inkling', 'shellback', 'mireling', 'croaker'];
export const FAUNA_SPAWNS = [
  ['creature', { type: 'frostbear', w: 2, n: [1, 2], ground: ['snow_block', 'snowy_grass', 'ice'], biomes: ['snowy_tundra', 'frozen_ocean', 'ice_spikes'], cap: 2 }],
  ['creature', { type: 'packhorn', w: 3, n: [2, 4], ground: ['grass'], biomes: ['savanna', 'meadow', 'windswept_hills', 'mountains'], cap: 6 }],
  ['creature', { type: 'shellback', w: 3, n: [2, 4], ground: ['sand'], biomes: ['beach'], cap: 5 }],
  ['creature', { type: 'croaker', w: 6, n: [2, 4], ground: ['grass', 'mud', 'clay'], biomes: ['swamp', 'mangrove_swamp'], cap: 5 }],
  ['water', { type: 'tidesong', w: 2, n: [1, 2], biomes: ['ocean', 'deep_ocean', 'warm_ocean'], anyLight: true, cap: 3 }],
  ['water', { type: 'inkling', w: 6, n: [2, 4], biomes: ['ocean', 'deep_ocean', 'river'], anyLight: true, cap: 6 }],
  ['water', { type: 'mireling', w: 3, n: [1, 3], biomes: ['lush_caves', 'swamp', 'river'], anyLight: true, cap: 4 }],
];
// dolphin's grace: swimming beside a dolphin, your strokes carry further
export const GRACE = { t: 0 };
HOOKS.playerMove.push((p, input) => {
  if (GRACE.t > 0) { GRACE.t--; if (p.inWater && (input.forward || input.strafe)) { const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw); p.vel.x += (-sin * input.forward + cos * input.strafe) * 0.02; p.vel.z += (-cos * input.forward - sin * input.strafe) * 0.02; } }
  return undefined;
});
// turtle shell: water breathing for 10 s, given while the head is above water (so it runs out under it)
// a baby turtle growing up sheds a scute (classic: the only source)
export function growTurtles(g, list) { for (const e of list) if (e.type === 'shellback' && e.age < 0 && !e.dead) { e.age += 20; if (e.age >= 0) { e.age = 0; e.mesh?.scale?.setScalar?.(1); g.entities.dropItem(B.scute, 1, e.pos.x, e.pos.y + 0.3, e.pos.z); } } }
export function shellTick(p) { const h = p.armor[0]; if (h && ITEMS[h.id]?.name === 'turtle_shell' && !p.headInWater) p.fx?.add?.('water_breath', 1, 200); }
if (B.turtle_shell !== undefined && B.scute !== undefined) shaped(['SSS', 'S S'], { S: B.scute }, B.turtle_shell, 1, 'parity');

let spawnsAdded = false;
system({
  name: 'parity_fauna',
  tick(g) {
    if (!spawnsAdded) { spawnsAdded = true; for (const [cat, row] of FAUNA_SPAWNS) addSpawn('overworld', cat, { ...row }); }
    if (g.player && g.ticks % 20 === 0) { shellTick(g.player); growTurtles(g, g.entities?.list || []); }
  },
});
