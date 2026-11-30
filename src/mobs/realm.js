// WP5 realm and structure mobs: ember hagglers (barter for gold), cinder boars, ash striders (walk on lava,
// a mount for WP6), the void city's pale shells (levitating bolts), the deep city's listener (hunts by sound),
// the vault's gale wisps (wind bolts) and the drowned citadel's tide sentinels with their three elders
// (mining weariness). Main thread only.
import * as THREE from '../../vendor/three.module.js';
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import '../gameplay_blocks.js';
import { SMELT } from '../recipes.js';
import { EFFECTS } from '../effects.js';
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { mulberry } from '../noise.js';
import { REALM } from '../balance.js';
import { code as potionCode } from '../brewing.js';
import { biped, quad, cube, hunt, wander, tickFx, strike, nearestMob, V3 } from './hostile.js';

if (B.cinder_pork !== undefined) SMELT[B.cinder_pork] = B.seared_cinder_pork;
const def = (name, o) => (MOBS[name] = Object.assign({ display: name, w: 0.6, h: 1.95, health: 20, speed: 0.1, xp: 5, drops: [], dims: [0] }, o));

// ---------- bolts (homing shell bolts, wind bolts) ----------
const bolts = [];
function bolt(g, kind, from, owner, target) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicMaterial({ color: kind === 'shell' ? 0xe8e0ff : 0xc8e8ff }));
  mesh.position.copy(from); g.entities.group.add(mesh);
  const dir = new V3(target.pos.x - from.x, target.pos.y + 1 - from.y, target.pos.z - from.z).normalize();
  bolts.push({ kind, pos: from.clone(), vel: dir.multiplyScalar(kind === 'shell' ? 0.25 : 0.6), owner, mesh, age: 0 });
}
function tickBolts(g) {
  const p = g.player, w = g.world;
  for (const b of [...bolts]) {
    b.age++;
    if (b.kind === 'shell') { const want = new V3(p.pos.x - b.pos.x, p.pos.y + 1 - b.pos.y, p.pos.z - b.pos.z).normalize().multiplyScalar(0.25); b.vel.lerp(want, 0.08); }
    b.pos.add(b.vel); b.mesh.position.copy(b.pos); b.mesh.rotation.y += 0.3;
    const blk = w.get(b.pos.x, b.pos.y, b.pos.z);
    const hitP = !p.dead && Math.abs(b.pos.x - p.pos.x) < 0.6 && Math.abs(b.pos.z - p.pos.z) < 0.6 && b.pos.y > p.pos.y - 0.2 && b.pos.y < p.pos.y + 2;
    if (hitP) {
      if (b.kind === 'shell') { p.hurt(4, b.owner?.def.display || 'projectile', b.pos); p.fx?.add('levitation', 1, 200); }
      else { p.hurt(1, b.owner?.def.display || 'projectile', b.pos); const l = Math.hypot(b.vel.x, b.vel.z) || 1; p.vel.x += b.vel.x / l * 1.2; p.vel.z += b.vel.z / l * 1.2; p.vel.y = 0.6; }
    }
    if (hitP || b.age > (b.kind === 'shell' ? 300 : 60) || (blk > 0 && BLOCKS[blk]?.solid)) {
      if (b.kind === 'gust') g.particles.burst(b.pos.x, b.pos.y, b.pos.z, 0xe0f0ff, 12, 0.35);
      g.entities.group.remove(b.mesh); bolts.splice(bolts.indexOf(b), 1);
    }
  }
}

// ---------- ember realm ----------
// the classic barter table (balance.js REALM.barter: 18 entries, weight 459). The older rows stay readable as
// BARTER_V1 for saves and mods that looked at them.
export const BARTER_V1 = [
  ['obsidian', 40, 1, 1], ['string', 20, 3, 9], ['flint', 40, 2, 5], ['leather', 40, 2, 4], ['spore_sac', 40, 2, 8],
  ['ember_quartz', 20, 5, 12], ['sunshard_dust', 20, 2, 6], ['arrow', 30, 4, 12], ['magma_rock', 40, 2, 6],
  ['ember_core', 8, 1, 1], ['void_eye', 3, 1, 1], ['enchanted_book', 5, 1, 1], ['iron_ingot', 10, 1, 3],
];
export const BARTER = REALM.barter;
export function barterRoll(rand = Math.random) {
  const pool = BARTER.filter(b => B[b[0]] !== undefined);
  let tot = 0; for (const b of pool) tot += b[1];
  let r = rand() * tot;
  for (const [name, w, a, n, o] of pool) {
    r -= w;
    if (r >= 0) continue;
    const out = { id: B[name], n: a + Math.floor(rand() * (n - a + 1)) };
    if (o?.ench) out.ench = { [o.ench]: 1 + Math.floor(rand() * 3) };          // soul speed I-III
    if (o?.potion) out.dmg = potionCode(o.potion);
    return out;
  }
  return null;
}
AI.haggler = (E, e, c) => {
  tickFx(e);
  const g = c.game, ai = e.ai;
  if (e.health < (ai.hp ?? e.def.health) && !(e.lastHitAt >= g.ticks - 2) && c.dist < 8) {
    for (const o of E.list) if (o.type === 'ember_haggler' && o.pos.distanceTo(e.pos) < 16) o.ai.angry = 600;   // they stand together
  }
  ai.hp = e.health;
  if (ai.barter > 0) {
    c.face(c.dx, c.dz);
    if (--ai.barter === 0) { const r = barterRoll(); if (r) E.dropItem(r.id, r.n, e.pos.x, e.pos.y + 1, e.pos.z, r.ench ? { ench: r.ench } : undefined); }
    return { mx: 0, mz: 0 };
  }
  if (ai.angry > 0) { ai.angry--; const h = hunt(E, e, { ...c, target: !g.player.dead && g.player.mode !== 'creative' && c.dist < 20 }); if (h) return h; }
  return wander(e, c);
};
def('ember_haggler', { display: 'Ember Haggler', ai: 'haggler', dims: [1], fireproof: true, damage: 5, health: 16, speed: 0.1,
  drops: [[B.gold_ingot, 0, 1, 0.4], [B.ember_quartz, 0, 2, 0.5]],
  onInteract: ({ game: g, ent: e, stack }) => {
    if (!stack || stack.id !== B.gold_ingot || e.ai.barter > 0 || e.ai.angry > 0) return;
    g.player.consumeHeld(); e.ai.barter = 120; g.audio.play('pop');
  },
  model: () => biped({ skin: '#d89a7a', shirt: '#7a3a1a', pants: '#4a2a10', eye: '#ffe060', nose: true, armc: '#d89a7a', cap: '#c8a030' }) });
def('cinder_boar', { display: 'Cinder Boar', ai: 'hunter', dims: [1], fireproof: true, hostile: true, w: 1.4, h: 1.4, health: 40, damage: 6, knock: 1.0, speed: 0.09, xp: 5,
  drops: [[B.cinder_pork, 2, 4, 1], [B.leather, 0, 1, 0.5]],
  model: () => quad({ body: '#a0604a', head: '#8a4a3a', bw: 16, bh: 14, bl: 20, hw: 12, hh: 10, hd: 12, leg: 8, lw: 5, tusk: '#f0e0c0', eye: '#ff6020', glowEye: true }) });
// the ash strider walks on the lava sea (WP6 makes it rideable: def.mount)
AI.strider = (E, e, c) => {
  const w = c.game.world;
  const inL = w.get(e.pos.x, e.pos.y + 0.2, e.pos.z) === B.lava, onL = w.get(e.pos.x, e.pos.y - 0.1, e.pos.z) === B.lava;
  if (inL) e.vel.y = 0.12; else if (onL) { e.vel.y = 0.08; e.onGround = true; }
  e.cold = !inL && !onL;
  const r = wander(e, c, e.ai.home ||= [e.pos.x, e.pos.y, e.pos.z], 20, 0.7);
  if (e.cold) { r.mx *= 0.4; r.mz *= 0.4; }
  return r;
};
def('ash_strider', { display: 'Ash Strider', ai: 'strider', dims: [1], fireproof: true, w: 0.9, h: 1.7, health: 20, speed: 0.08, xp: 1,
  mount: { saddle: true, speed: 0.14, lava: true }, drops: [[B.string, 2, 5, 1]],
  model: () => {
    const g = new THREE.Group(), body = cube(14, 10, 14, '#9a3a2a'); body.position.y = 1.15; g.add(body);
    const head = new THREE.Group(); head.position.set(0, 1.2, -0.45); g.add(head);
    for (let k = 0; k < 6; k++) { const h = cube(1, 5, 1, '#5a1a10'); h.position.set(-0.35 + k * 0.14, 0.75 + (k % 2) * 0.04, 0); body.add(h); h.position.y = 0.45; }
    const legs = [];
    for (const sx of [-1, 1]) { const piv = new THREE.Group(); piv.position.set(sx * 0.22, 0.85, 0); const l = cube(3, 14, 3, '#5a2a2a'); l.position.y = -0.43; piv.add(l); g.add(piv); legs.push(piv); }
    return { root: g, head, legs, arms: [] };
  } });

// ---------- void isles: the pale shell ----------
AI.shell = (E, e, c) => {
  const g = c.game, ai = e.ai;
  e.vel.set(0, 0, 0); if (ai.at) e.pos.set(ai.at[0], ai.at[1], ai.at[2]); else ai.at = [e.pos.x, e.pos.y, e.pos.z];
  const lid = e.model.lid; if (lid) lid.position.y = (ai.open > 0 ? 0.6 : 0.5);
  if (ai.open > 0) ai.open--;
  if (c.target && c.dist < 16 && ai.cd === 0) { ai.cd = 20 + Math.floor(Math.random() * 90); ai.open = 30; bolt(g, 'shell', e.pos.clone().add(new V3(0, 0.6, 0)), e, g.player); }
};
def('pale_shell', { display: 'Pale Shell', ai: 'shell', dims: [2], hostile: true, w: 1, h: 1, health: 30, speed: 0, damage: 0, fly: true, xp: 5,
  drops: [[B.pale_husk, 0, 1, 0.5]],
  model: () => {
    const g = new THREE.Group(), base = cube(16, 8, 16, '#a898c0'); base.position.y = 0.25; g.add(base);
    const lid = cube(16, 8, 16, '#b8a8d0'); lid.position.y = 0.5; g.add(lid);
    const head = new THREE.Group(); head.position.y = 0.5; const core = cube(6, 6, 6, '#e8e0a0', true); head.add(core); g.add(head);
    return { root: g, head, legs: [], arms: [], lid };
  } });

// ---------- the deep city: the listener ----------
AI.listener = (E, e, c) => {
  const g = c.game, ai = e.ai, p = g.player;
  ai.idle = (ai.idle || 0) + 1;
  const moving = Math.hypot(p.vel?.x || 0, p.vel?.z || 0) > 0.04 && !p.sneak;
  if (c.dist < 16 && (moving || c.dist < 3) && !p.dead && p.mode !== 'creative') { ai.heard = [p.pos.x, p.pos.y, p.pos.z]; ai.idle = 0; ai.anger = Math.min(150, (ai.anger || 0) + 2); }
  if (ai.idle > 1200) { g.particles.burst(e.pos.x, e.pos.y + 1, e.pos.z, 0x103040, 30, 0.3); E.remove(e); return; }   // sinks back into the ground
  if (!ai.heard) return { mx: 0, mz: 0 };
  const dx = ai.heard[0] - e.pos.x, dz = ai.heard[2] - e.pos.z, d = Math.hypot(dx, dz);
  c.face(dx, dz);
  if (c.dist < 2.6 && ai.cd === 0 && !p.dead) { strike(E, e, p, e.def.damage, 1.2); ai.cd = 18; e.attackAnim = 8; }
  ai.boom = (ai.boom ?? 100) - 1;
  if (ai.anger > 80 && c.dist > 4 && c.dist < 15 && ai.boom <= 0) {                 // a pulse of sound through walls and armour
    ai.boom = 100;
    for (let k = 1; k < c.dist; k++) g.particles.burst(e.pos.x + c.dx / c.dist * k, e.pos.y + 1.8 + c.dy / c.dist * k, e.pos.z + c.dz / c.dist * k, 0x40e0e0, 2, 0.05);
    p.hurt(10, 'magic', e.pos);
  }
  if (d < 1.5) ai.heard = null;
  return { mx: dx, mz: dz };
};
def('listener', { display: 'The Listener', ai: 'listener', hostile: true, mini: true, w: 0.9, h: 2.9, health: 500, damage: 22, speed: 0.11, xp: 5, fireproof: true,
  drops: [[B.hush_echo, 1, 3, 1]],
  model: () => {
    const m = biped({ skin: '#0a3a4a', shirt: '#08303a', pants: '#06242c', eye: '#0a3a4a', s: 1.45, arm: 5 });
    for (const sx of [-1, 1]) { const horn = cube(1, 6, 4, '#40e0e0', true); horn.position.set(sx * 5 / 16, 9 / 16, 0); m.head.add(horn); }
    const heart = cube(3, 3, 1, '#40e0e0', true); heart.position.set(0, 20 / 16, -2.6 / 16); m.root.add(heart);
    return m;
  } });

// ---------- vaults: the gale wisp ----------
AI.gale = (E, e, c) => {
  tickFx(e);
  const g = c.game, ai = e.ai;
  if (!c.target) return wander(e, c);
  c.face(c.dx, c.dz);
  if (e.onGround && ai.cd % 30 === 0 && Math.random() < 0.3) { e.vel.y = 0.7; const a = Math.random() * 6.283; e.vel.x += Math.sin(a) * 0.3; e.vel.z += Math.cos(a) * 0.3; }
  if (ai.cd === 0 && c.dist < 16) { ai.cd = 40; bolt(g, 'gust', e.pos.clone().add(new V3(0, 1.2, 0)), e, g.player); }
  return c.dist < 4 ? { mx: -c.dx, mz: -c.dz } : c.dist > 10 ? { mx: c.dx, mz: c.dz } : { mx: 0, mz: 0 };
};
def('gale_wisp', { display: 'Gale Wisp', ai: 'gale', hostile: true, w: 0.6, h: 1.8, health: 30, damage: 1, speed: 0.12, xp: 10,
  drops: [[B.gust_core, 1, 2, 1]],
  model: () => {
    const g = new THREE.Group(), head = new THREE.Group(); head.position.y = 1.45;
    const hm = cube(8, 8, 8, '#c8e8ff', true, 0.9); head.add(hm); g.add(head);
    for (let k = 0; k < 3; k++) { const r = cube(10 - k * 3, 2, 10 - k * 3, '#e0f4ff', false, 0.6); r.position.y = 1.0 - k * 0.3; g.add(r); }
    return { root: g, head, legs: [], arms: [], body: hm };
  } });

// ---------- the drowned citadel: tide sentinels and their elders ----------
function sentinelAI(E, e, c) {
  tickFx(e);
  const g = c.game, ai = e.ai, p = g.player, inW = E.inWater(e);
  if (inW) { e.vel.y = e.vel.y * 0.5 + 0.075; e.vel.y += (Math.random() - 0.5) * 0.02; }       // hover in the water
  if (e.health < (ai.hp ?? e.def.health) && c.dist < 3 && !(e.lastHitAt >= g.ticks - 2)) p.hurt(2, e.def.display, e.pos);   // spines
  ai.hp = e.health;
  if (e.def.elder && g.ticks % 1200 === (e.id % 1200) && c.dist < 50 && p.mode !== 'creative') p.fx?.add('weariness', 3, 6000);
  if (c.target && c.dist < 15) {
    c.face(c.dx, c.dz);
    ai.beam = (ai.beam || 0) + 1;
    if (ai.beam % 4 === 0) { const f = ai.beam / 80; g.particles.spark(e.pos.x + c.dx * f, e.pos.y + e.h / 2 + c.dy * f, e.pos.z + c.dz * f, 0xffe080); }
    if (ai.beam >= 80) { ai.beam = 0; p.hurt(e.def.damage, e.def.display, null); }
    return { mx: 0, mz: 0 };
  }
  ai.beam = 0;
  return inW ? wander(e, c) : { mx: 0, mz: 0 };
}
AI.sentinel = sentinelAI;
const sentinelModel = (s, col) => () => {
  const g = new THREE.Group(), body = cube(12, 12, 12, col); body.position.y = 0.4; g.add(body);
  const head = new THREE.Group(); head.position.set(0, 0.4, -0.38); const eye = cube(4, 4, 1, '#f0f0d0', true); head.add(eye); g.add(head);
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]]) { const sp = cube(1.5, 1.5, 1.5, '#e8d8a0'); sp.position.set(x * 0.45, 0.4 + y * 0.45, z * 0.45); g.add(sp); }
  const tail = new THREE.Group(); tail.position.set(0, 0.4, 0.4); const t = cube(6, 6, 10, col); t.position.z = 0.3; tail.add(t); g.add(tail);
  g.scale.setScalar(s);
  return { root: g, head, legs: [tail], arms: [] };
};
def('tide_sentinel', { display: 'Tide Sentinel', ai: 'sentinel', hostile: true, w: 0.85, h: 0.85, health: 30, damage: 6, speed: 0.08, xp: 10,
  drops: [[B.tide_scale, 0, 2, 1]], model: sentinelModel(1, '#5a9a8a') });
def('elder_sentinel', { display: 'Elder Sentinel', ai: 'sentinel', hostile: true, mini: true, elder: true, w: 2, h: 2, health: 80, damage: 8, speed: 0.05, xp: 10,
  drops: [[B.tide_scale, 2, 4, 1], [B.lens_shard ?? B.tide_scale, 1, 1, 1]], model: sentinelModel(2.3, '#c8c0b0') });

// ---------- residents placed once per structure, and the listener's ears ----------
const S = { citadels: {}, cities: {}, deep: {} };
function structNear(g) { const p = g.player, s = (g.gen?.structureAtSoft || g.gen?.structureAt)?.call(g.gen, g.world.dim, Math.floor(p.pos.x), Math.floor(p.pos.z)); return s ? { s, kind: s.kind || s.type } : null; }
function heard(g, x, y, z, loud = 1) {
  if (g.world.dim !== 0) return;
  const s = (g.gen?.structureAtSoft || g.gen?.structureAt)?.call(g.gen, 0, Math.floor(x), Math.floor(z));   // soft: undefined while cold (round 5)
  if (!s || (s.kind || s.type) !== 'deep_city' || (s.y !== undefined && Math.abs(y - s.y) > 32)) return;
  const d = (S.deep[s.id] ||= { alert: 0 });
  d.alert += loud;
  const L = g.entities.list.find(e => e.type === 'listener' && !e.dead);
  if (L) { L.ai.heard = [x, y, z]; L.ai.idle = 0; L.ai.anger = Math.min(150, (L.ai.anger || 0) + 10 * loud); return; }
  if (d.alert >= 4) {
    d.alert = 0;
    const e = g.entities.spawn('listener', x + (Math.random() - 0.5) * 8, y, z + (Math.random() - 0.5) * 8);
    if (e) { e.ai.heard = [x, y, z]; g.particles.burst(e.pos.x, e.pos.y, e.pos.z, 0x103040, 40, 0.4); g.audio.play('boss'); }
  }
}
export function onSound(g, x, y, z, kind) { heard(g, x, y, z, kind === 'loud' ? 2 : 1); }
function hook(g) {
  if (g.__wp5m === g.events) return; g.__wp5m = g.events;
  g.events.on('sound', (x, y, z, kind) => onSound(g, x, y, z, kind));   // WP2 emitSound
  g.events.on('mine', (was, x, y, z) => heard(g, x, y, z, 1));
  g.events.on('kill', (e) => { if (e.type === 'elder_sentinel' && e.cid && S.citadels[e.cid]) S.citadels[e.cid].left--; });
}
system({
  name: 'wp5_realm',
  tick(g) {
    hook(g);
    tickBolts(g);
    const p = g.player;
    if (p.fx?.level('levitation') && !EFFECTS.levitation) p.vel.y = Math.max(p.vel.y, 0.09 * p.fx.level('levitation'));   // until WP4 owns it
    if (g.ticks % 40 === 0 && g.world.dim === 0 && !p.sneak && Math.hypot(p.vel.x, p.vel.z) > 0.12) heard(g, p.pos.x, p.pos.y, p.pos.z, 0.5);
    for (const e of g.entities.list) if (e.def.elder && e.ai.home) { const h = e.ai.home; if (Math.hypot(e.pos.x - h[0], e.pos.z - h[2]) > 12) { e.vel.x += Math.sign(h[0] - e.pos.x) * 0.01; e.vel.z += Math.sign(h[2] - e.pos.z) * 0.01; } }
    if (g.ticks % 100 !== 25) return;
    const n = structNear(g); if (!n) return;
    const { s, kind } = n, r = mulberry((s.id >>> 0) || 1);
    if (Math.hypot(s.x - p.pos.x, s.z - p.pos.z) > 64) return;
    if (kind === 'citadel') {
      const c = (S.citadels[s.id] ||= { left: 3 });
      const alive = g.entities.list.filter(e => e.type === 'elder_sentinel' && e.cid === s.id && !e.dead).length;
      for (let k = alive; k < c.left; k++) {
        // the structure plan knows where the elders keep watch (structgen/sea.js: two wing chambers and the penthouse)
        const el = (s.plan || g.gen?.st?.planOf?.(s))?.elders?.[k], a = k * 2.1, x = el ? el[0] + 0.5 : s.x + Math.cos(a) * 10, z = el ? el[2] + 0.5 : s.z + Math.sin(a) * 10, y = el ? el[1] : (s.y ?? p.pos.y) + 6;
        const e = g.entities.spawn('elder_sentinel', x, y, z); if (e) { e.cid = s.id; e.ai.home = [x, y, z]; }
      }
    } else if (kind === 'void_city' && g.world.dim === 2 && !S.cities[s.id]) {
      S.cities[s.id] = 1;
      for (let k = 0; k < 4; k++) {
        const x = Math.floor(s.x + (r() - 0.5) * s.r * 1.4), z = Math.floor(s.z + (r() - 0.5) * s.r * 1.4), y = g.world.top(x, z, (s.y ?? p.pos.y) + 40);
        if (y > -Infinity && Math.abs(y - p.pos.y) < 60) g.entities.spawn('pale_shell', x + 0.5, y + 1, z + 0.5);
      }
    }
  },
  save() { return S; },
  load(o) { S.citadels = o?.citadels || {}; S.cities = o?.cities || {}; S.deep = {}; },
});
export const REALM_STATE = S;
