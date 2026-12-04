// Mobs (box-model creatures with walk/attack animations and simple AI), projectiles, item drops
// and the Hollow Warden boss.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, ITEMS, BY_NAME as B } from './blocks.js';
import { stampIdentity, identSeed } from './magic/identity.js';   // unique drops are one of a kind
import { move, rayAABB, boxFree, PHYS } from './physics.js';
import { mulberry, seedFromString } from './noise.js';
import { AI, VEHICLE_TYPES, HOOKS } from './registry.js';
import { hitFx } from './effects.js';
import { knockFrom, resistOf } from './systems/parity/ai/knock.js';
import { explode as parityExplode } from './systems/parity/mobworld.js';
import { Effects, FX_CTX } from './effects.js';
import { spawnTick } from './spawns.js';
import { killXp, wornCount, mobDropCount } from './enchant.js';
import { balanceMobs, projectileCause, stackModels, PLAYER_KILL_WINDOW, animalXp } from './balance.js';
import { spawnXp } from './xporbs.js';
import { canMerge, mixInto } from './magic/essence.js';   // similar ground items bundle, each keeps its essence
import { arrowHit } from './content/alchemy.js';
import { litAt, openLight, lightRGBAt } from './sky.js';
const DROPFIX = !/[?&]dropfix=0(&|$)/.test(globalThis.location?.search || '');   // hue-keeping readable floor + torch breathing: on by default (Leif: drops were pink / purple); ?dropfix=0 is the old per-channel floor
import { flicker, FK, flickerSeed } from './flicker.js';   // drops in torch light breathe like the terrain's light (round 15)
import * as MW from './magic/wire.js';   // deep-property loot (lazy WASM)
import { rollLoot, beginDeath, deathTick } from './mobs/death.js';   // death by body type, loot where the body rests (README "Horror monsters")
import { difficulty as diffOf, deepShade } from './spawns.js';

// render plug-ins: mobBatch(group) -> { update(list) } draws the art mobs instanced (src/mobs/art/batch.js)
export const RENDER_HOOKS = { mobBatch: null };
const fluidOf = d => d?.fluid || (d?.liquid ? d.name : null);

const texCache = {};
const RED = new THREE.Color(1, 0.35, 0.35);
function partTex(col, face, seed) {
  const k = col + face + seed;
  if (texCache[k]) return texCache[k];
  const c = document.createElement('canvas'); c.width = c.height = 8;
  const g = c.getContext('2d'), r = mulberry(seedFromString(k));
  const base = new THREE.Color(col);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const f = 0.85 + r() * 0.25;
    g.fillStyle = `rgb(${base.r * 255 * f | 0},${base.g * 255 * f | 0},${base.b * 255 * f | 0})`; g.fillRect(x, y, 1, 1);
  }
  if (face) {
    const [ec, pc, mouth] = face.split('|');
    g.fillStyle = ec; g.fillRect(1, 3, 2, 1); g.fillRect(5, 3, 2, 1);
    g.fillStyle = pc; g.fillRect(2, 3, 1, 1); g.fillRect(5, 3, 1, 1);
    if (mouth) { g.fillStyle = mouth; g.fillRect(2, 5, 4, 1); }
  }
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;   // HDR: painted colours decode to linear
  return (texCache[k] = t);
}
function box(w, h, d, col, face, glow) {
  const side = new THREE.MeshLambertMaterial({ map: partTex(col, '', w + h), emissive: glow ? new THREE.Color(col) : 0x000000, emissiveIntensity: glow ? 0.8 : 0 });
  const mats = [side, side, side, side, face ? new THREE.MeshLambertMaterial({ map: partTex(col, face, 'f'), emissive: glow ? new THREE.Color(col) : 0, emissiveIntensity: glow ? 0.8 : 0 }) : side, side];
  const m = new THREE.Mesh(new THREE.BoxGeometry(w / 16, h / 16, d / 16), mats);
  return m;
}
// a part hangs from a pivot at its top so legs and arms swing naturally
function limb(w, h, d, col, x, y, z) {
  const piv = new THREE.Group(); piv.position.set(x / 16, y / 16, z / 16);
  const m = box(w, h, d, col); m.position.y = -h / 32; piv.add(m);
  return piv;
}

export function quadruped(o) {
  const g = new THREE.Group(), s = o.s || 1;
  const body = box(o.bw, o.bh, o.bl, o.body); body.position.set(0, (o.leg + o.bh / 2) / 16, 0); g.add(body);
  const head = new THREE.Group(); head.position.set(0, (o.leg + o.bh) / 16, -o.bl / 32 - 1 / 16);
  const hm = box(o.hw, o.hh, o.hd, o.head, o.face); hm.position.set(0, 0, -o.hd / 32); head.add(hm);
  if (o.snout) { const sn = box(4, 3, 1, o.snout); sn.position.set(0, -o.hh / 32 + 2 / 16, -o.hd / 16 - 0.5 / 16); head.add(sn); }
  if (o.beak) { const bk = box(4, 2, 2, o.beak); bk.position.set(0, -1 / 16, -o.hd / 16 - 1 / 16); head.add(bk); }
  g.add(head);
  const legs = [];
  const lx = o.bw / 2 - o.lw / 2, lz = o.bl / 2 - o.lw / 2;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    if (o.twoLegs && sz > 0) continue;
    const l = limb(o.lw, o.leg, o.lw, o.legc || o.body, sx * lx, o.leg, sz * lz * (o.twoLegs ? 0 : 1)); g.add(l); legs.push(l);
  }
  g.scale.setScalar(s);
  return { root: g, head, legs, arms: [] };
}
function biped(o) {
  const g = new THREE.Group(), s = o.s || 1;
  const body = box(8, 12, 4, o.shirt, null, o.glow); body.position.set(0, 18 / 16, 0); g.add(body);
  const head = new THREE.Group(); head.position.set(0, 24 / 16, 0);
  const hm = box(8, 8, 8, o.skin, o.face, o.glow); hm.position.y = 4 / 16; head.add(hm); g.add(head);
  const legs = [limb(4, 12, 4, o.pants, -2, 12, 0), limb(4, 12, 4, o.pants, 2, 12, 0)];
  const arms = [limb(o.arm || 4, 12, o.arm || 4, o.armc || o.skin, -6, 24, 0), limb(o.arm || 4, 12, o.arm || 4, o.armc || o.skin, 6, 24, 0)];
  legs.forEach(l => g.add(l)); arms.forEach(a => g.add(a));
  if (o.forward) arms.forEach(a => (a.rotation.x = -Math.PI / 2));
  g.scale.setScalar(s);
  return { root: g, head, legs, arms };
}

export const MOBS = {
  woolback: { display: 'Woolback', w: 0.9, h: 1.3, health: 8, speed: 0.07, ai: 'passive', dims: [0],
    drops: [[B.white_wool, 1, 2, 1], [B.raw_meat, 1, 2, 1]], xp: 2,
    model: () => quadruped({ bw: 8, bh: 8, bl: 14, body: '#f4f0f8', head: '#d8c0a8', face: '#20202a|#000|', hw: 6, hh: 6, hd: 7, leg: 10, lw: 3, legc: '#d8c0a8', s: 1.05 }) },
  snoutling: { display: 'Snoutling', w: 0.9, h: 0.9, health: 10, speed: 0.07, ai: 'passive', dims: [0],
    drops: [[B.raw_meat, 1, 3, 1], [B.leather, 0, 2, 1]], xp: 2,
    model: () => quadruped({ bw: 10, bh: 8, bl: 14, body: '#ff9ab8', head: '#ff9ab8', face: '#fff|#000|', snout: '#ff7aa0', hw: 8, hh: 8, hd: 8, leg: 6, lw: 4 }) },
  cluckling: { display: 'Cluckling', w: 0.4, h: 0.7, health: 4, speed: 0.06, ai: 'passive', dims: [0],
    drops: [[B.feather, 0, 2, 1], [B.raw_chicken, 1, 1, 1]], xp: 1,
    model: () => quadruped({ bw: 6, bh: 6, bl: 8, body: '#fff8e8', head: '#fff8e8', face: '#000|#000|', beak: '#ffb020', hw: 4, hh: 6, hd: 3, leg: 5, lw: 1, legc: '#ffb020', twoLegs: true }) },
  mirewalker: { display: 'Mirewalker', w: 0.6, h: 1.95, health: 20, speed: 0.1, ai: 'melee', damage: 3, hostile: true, dims: [0], burns: true,
    drops: [[B.raw_meat, 0, 2, 1], [B.iron_ingot, 1, 1, 0.03]], xp: 5,
    model: () => biped({ skin: '#4aa86a', shirt: '#2a5a8a', pants: '#3a3060', face: '#101010|#ff3030|#203020', forward: true }) },
  bone_archer: { display: 'Bone Archer', w: 0.6, h: 1.99, health: 20, speed: 0.1, ai: 'archer', damage: 3, hostile: true, dims: [0], burns: true,
    drops: [[B.bone, 0, 2, 1], [B.arrow, 0, 2, 1]], xp: 5,
    model: () => biped({ skin: '#e8e4d8', shirt: '#d8d4c8', pants: '#c8c4b8', face: '#202020|#202020|#404040', arm: 2 }) },
  crawler: { display: 'Crawler', w: 1.4, h: 0.9, health: 16, speed: 0.13, ai: 'melee', climbs: true, damage: 2, hostile: true, dims: [0],
    drops: [[B.string, 0, 2, 1]], xp: 5,
    model: () => quadruped({ bw: 10, bh: 6, bl: 12, body: '#3a2a2a', head: '#2a1a1a', face: '#ff2020|#ff8080|', hw: 8, hh: 7, hd: 7, leg: 7, lw: 2, s: 1.1 }) },
  bloomer: { display: 'Bloomer', w: 0.6, h: 1.7, health: 20, speed: 0.09, ai: 'bloomer', hostile: true, dims: [0],
    drops: [[B.spore_sac, 1, 2, 1]], xp: 5,
    model: () => { const m = quadruped({ bw: 8, bh: 16, bl: 6, body: '#6ad04a', head: '#8af06a', face: '#102010|#000|#102010', hw: 8, hh: 8, hd: 8, leg: 6, lw: 4 }); m.head.position.z = 0; m.head.children[0].position.z = 0; return m; } },
  cinder_imp: { display: 'Cinder Imp', w: 4, h: 4, health: 10, speed: 0.08, ai: 'flyer', flyHover: 8, flyKeep: 14, flyRange: 48, shootEvery: 60, damage: 5, hostile: true, dims: [1], fly: true, fireproof: true,
    drops: [[B.ember_core, 1, 1, 0.6], [B.sunshard_dust, 0, 2, 1]], xp: 10,
    model: () => { const m = biped({ skin: '#ff8a20', shirt: '#c03a10', pants: '#802010', face: '#fff0a0|#ff2000|#300', glow: true, s: 0.7 }); return m; } },
  magma_blob: { display: 'Magma Blob', w: 1.0, h: 1.0, health: 12, speed: 0.12, ai: 'hopper', damage: 4, hostile: true, dims: [1], fireproof: true,
    drops: [[B.ember_core, 0, 1, 0.3], [B.coal, 0, 2, 1]], xp: 4,
    model: () => { const g = new THREE.Group(); const b = box(16, 16, 16, '#d0400a', '#ffe060|#ff8000|#ffe060', true); b.position.y = 0.5; g.add(b); return { root: g, head: null, legs: [], arms: [], body: b }; } },
  voidling: { display: 'Voidling', w: 0.6, h: 2.6, health: 40, speed: 0.12, ai: 'voidling', damage: 6, hostile: true, dims: [2, 0], teleports: true,
    drops: [[B.void_eye, 0, 1, 0.25], [B.obsidian, 0, 1, 0.5]], xp: 8,
    model: () => { const m = biped({ skin: '#1a1028', shirt: '#140a20', pants: '#140a20', face: '#d070ff|#ffffff|', s: 1 }); m.legs.forEach(l => l.scale.y = 1.7); m.arms.forEach(a => a.scale.y = 1.6); m.root.children.forEach(c => { if (c !== m.legs[0] && c !== m.legs[1]) c.position.y += 0.5; }); m.legs.forEach(l => l.position.y += 0.5); return m; } },
  cinder_skeleton: { display: 'Charred Skeleton', w: 0.7, h: 2.4, health: 20, speed: 0.11, ai: 'melee', damage: 6, hostile: true, dims: [1], fireproof: true,
    drops: [[B.coal, 0, 1, 1], [B.bone, 0, 2, 1], [B.ash_skull, 1, 1, 0.04]], xp: 6, onHit: { decay: [1, 200] },
    model: () => { const m = biped({ skin: '#2a2622', shirt: '#1e1a18', pants: '#1e1a18', face: '#ff5020|#ffb040|#3a3632', arm: 2, s: 1.2 }); return m; } },
  ashen_triad: { display: 'Ashen Triad', w: 1.4, h: 3.4, health: 300, speed: 0.2, ai: 'triad', damage: 8, hostile: true, dims: [0, 1, 2], fly: true, boss: true, fireproof: true,
    drops: [[B.triad_star, 1, 1, 1]], xp: 50,
    model: () => {
      const g = new THREE.Group();
      const spine = box(4, 20, 4, '#2a2622'); spine.position.y = 1.2; g.add(spine);
      const ribs = box(16, 3, 6, '#3a3632'); ribs.position.y = 2.2; g.add(ribs);
      const heads = [];
      for (const [x, y, s] of [[0, 3.0, 9], [-0.8, 2.7, 6], [0.8, 2.7, 6]]) {
        const h = new THREE.Group(); h.position.set(x, y, 0);
        const hm = box(s, s, s, '#3a3632', '#ff5020|#ffd060|#1a1614', true); h.add(hm); g.add(h); heads.push(h);
      }
      return { root: g, head: heads[0], heads, legs: [], arms: [] };
    } },
  hollow_warden: { display: 'The Hollow Warden', w: 3, h: 4, health: 240, speed: 0.25, ai: 'boss', damage: 10, hostile: true, dims: [2], fly: true, boss: true, fireproof: true,
    drops: [[B.heart_of_dawn, 1, 1, 1]], xp: 500,
    model: () => {
      const g = new THREE.Group();
      const body = box(16, 24, 10, '#201830', null, false); body.position.y = 2; g.add(body);
      const head = new THREE.Group(); head.position.y = 3.2;
      const hm = box(14, 14, 14, '#2a2038', '#b060ff|#ffffff|#b060ff', true); hm.position.y = 0.4; head.add(hm); g.add(head);
      const wings = [];
      for (const s of [-1, 1]) {
        const wp = new THREE.Group(); wp.position.set(s * 0.5, 3, 0.4);
        const w = box(40, 2, 18, '#3a2858'); w.position.x = s * 1.25; wp.add(w); g.add(wp); wings.push(wp);
      }
      const core = box(6, 6, 6, '#ffb040', null, true); core.position.set(0, 2, -0.35); g.add(core);
      g.scale.setScalar(1.3);
      return { root: g, head, legs: [], arms: [], wings };
    } },
};

let nextId = 1;
const def0 = e => e.def || {};
// body turning (Leif 2026-11-29: "NPCs spin around"): whatever heading the AI set this tick, the body turns toward it
// at a bounded rate (calm folk and animals slower than a fighting monster) and ignores a change under ~2 degrees
// (steering noise), so a heading that flips about never spins the body; bosses and their set pieces turn freely
export const TURN = { calm: 0.16, fight: 0.45, dead: 0.035 };
function turnToward(e, from, want) {
  if (from === undefined || want === from || e.def.boss || e.def.ai === 'triad' || e.def.fly) return want;
  let d = want - from; d = Math.atan2(Math.sin(d), Math.cos(d));
  if (Math.abs(d) < TURN.dead) return from;
  const lim = e.def.hostile || e.ai?.angry > 0 || e.tamed ? TURN.fight : TURN.calm;
  return from + Math.max(-lim, Math.min(lim, d));
}
// is there a one-block rise just ahead (dirx, dirz unit) that a 1.25 jump clears, with the body's room above it?
function riseAhead(w, e, dx, dz) {
  const hw = (e.w || 0.6) / 2 - 0.02, x = e.pos.x + dx * 0.3, z = e.pos.z + dz * 0.3, y = e.pos.y, h = e.h || 1.8;
  if (boxFree(w, x - hw, y + 0.05, z - hw, x + hw, y + 1, z + hw)) return false;          // nothing in the way at the feet
  return boxFree(w, x - hw, y + 1.25, z - hw, x + hw, y + 1.25 + h, z + hw) && boxFree(w, e.pos.x - hw, y + h, e.pos.z - hw, e.pos.x + hw, y + h + 1.25, e.pos.z + hw);   // clear over it, and headroom to rise
}
// the light a dropped item is tinted with: the brighter of two cells per channel, lifted to a readable luminance floor.
// keepHue: scale the colour (hue stays, so grey cobblestone is not tinted pink / purple under a blue night or a warm torch);
// not keepHue: the old per-channel floor
export function dropLight(A, B, fl, keepHue = true) {
  let cr = Math.max(A[0], B[0]), cg = Math.max(A[1], B[1]), cb = Math.max(A[2], B[2]);
  const lm = cr * 0.299 + cg * 0.587 + cb * 0.114;
  if (!keepHue) return [Math.max(cr, fl), Math.max(cg, fl), Math.max(cb, fl)];
  if (lm < fl) { if (lm > 0.02) { const k = Math.min(6, fl / lm); cr *= k; cg *= k; cb *= k; } else { cr = fl; cg = fl * 0.95; cb = fl * 0.85; } }
  return [cr, cg, cb];
}
export class Entities {
  constructor(game) {
    this.game = game; this.list = []; this.projectiles = []; this.drops = []; this.vehicles = []; this.primed = [];
    this.group = new THREE.Group(); game.scene.add(this.group);
    this.spawnTimer = 0;
    balanceMobs(MOBS);   // classic Normal health/damage/xp from src/balance.js, over every mob package's numbers
  }
  clear() {
    for (const e of [...this.list, ...this.projectiles, ...this.drops]) this.group.remove(e.mesh);
    for (const k of this.primed || []) if (k.mesh) this.group.remove(k.mesh);
    this.list = []; this.projectiles = []; this.drops = []; this.primed = [];
  }
  spawn(type, x, y, z) {
    const def = MOBS[type]; if (!def) return null;
    const skin = (Math.random() * 2 ** 31) | 0;   // the look (coat, markings, breed) of art models (src/mobs/art); kept as e.skin
    const m = def.model(skin);
    const e = { id: nextId++, type, def, pos: new THREE.Vector3(x, y, z), prev: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(),
      w: def.w, h: def.h, yaw: Math.random() * 6.28, health: def.health, model: m, mesh: m.root, walk: 0, hurt: 0, dead: 0, skin,
      onGround: false, ai: { t: 0, wx: 0, wz: 0, cd: 0, fuse: 0 }, burn: 0 };
    e.fx = new Effects(e);
    this.group.add(m.root);
    this.list.push(e);
    return e;
  }
  dropItem(id, n, x, y, z, extra) {
    if (!id || n <= 0) return;
    const def = ITEMS[id]; if (!def) return;
    const mesh = this.game.itemMesh(id, extra?.items ? { id, n, ...extra } : null);   // a dropped bundle shows what it holds
    mesh.scale.setScalar(0.25);
    const d = { id, n, extra, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3((Math.random() - 0.5) * 0.15, 0.2, (Math.random() - 0.5) * 0.15),
      w: 0.25, h: 0.25, mesh, age: 0, onGround: false, spin: Math.random() * 6.283 };
    this.group.add(mesh); this.drops.push(d);
    return d;
  }
  // a lit blastkeg, like classic primed TNT: it hops, falls, flashes and goes off when its fuse runs out
  // (80 ticks when lit by hand or a mechanism, 10-30 when another blast sets it off)
  prime(x, y, z, r = 4, fuse = 80) {
    let mesh = null;
    try {
      mesh = this.game.itemMesh(B.blastkeg); mesh.scale.setScalar(0.98);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m => m.clone()) : mesh.material.clone();
      this.group.add(mesh);
    } catch { mesh = null; }
    this.primed.push({ pos: new THREE.Vector3(x + 0.5, y, z + 0.5), vel: new THREE.Vector3((Math.random() - 0.5) * 0.04, 0.2, (Math.random() - 0.5) * 0.04), w: 0.98, h: 0.98, fuse, r, mesh, onGround: false });
    this.game.audio?.play?.('fuse');
  }
  tickPrimed() {
    const w = this.game.world;
    for (const k of [...this.primed]) {
      k.vel.y -= 0.04;
      const m = move(w, k, k.vel.x, k.vel.y, k.vel.z);
      k.onGround = m.onGround; if (m.hitY) k.vel.y = 0;
      k.vel.multiplyScalar(0.98); if (k.onGround) { k.vel.x *= 0.7; k.vel.z *= 0.7; }
      if (--k.fuse <= 0) {
        this.primed.splice(this.primed.indexOf(k), 1); if (k.mesh) this.group.remove(k.mesh);
        this.explode(k.pos.x, k.pos.y + 0.06, k.pos.z, k.r);
      }
    }
  }
  shoot(kind, from, dir, owner, power = 1, sound) {   // sound: false = the caller plays its own, a name = that one at the shooter
    const g = kind === 'arrow' ? new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.6), new THREE.MeshLambertMaterial({ color: 0x9a6a3a }))
      : kind === 'skull' ? new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), new THREE.MeshBasicMaterial({ color: 0x2a2622 }))
      : new THREE.Mesh(new THREE.SphereGeometry(kind === 'void' ? 0.4 : 0.3, 8, 6), new THREE.MeshBasicMaterial({ color: kind === 'void' ? 0xc070ff : 0xff8020 }));
    const speed = kind === 'arrow' ? 2.2 * power : kind === 'void' ? 0.9 : 0.7;
    const p = { kind, pos: from.clone(), vel: dir.clone().normalize().multiplyScalar(speed), owner, mesh: g, age: 0,
      dmg: kind === 'arrow' ? Math.ceil(6 * power) : kind === 'void' ? 8 : 5, stuck: false, grav: kind === 'arrow' ? 0.05 : 0 };
    g.position.copy(p.pos);
    this.group.add(g); this.projectiles.push(p);
    if (sound !== false) this.game.audio.play(sound || (kind === 'arrow' ? 'bow' : 'shoot'), sound ? from : undefined);
  }
  remove(e) { this.group.remove(e.mesh); this.list.splice(this.list.indexOf(e), 1); }

  // in a ravine's shadow the sun does not reach the undead that rose there (spawns.js deepShade; asked once per column)
  walledIn(e) {
    const x = Math.floor(e.pos.x), y = Math.floor(e.pos.y), z = Math.floor(e.pos.z), k = x + ',' + y + ',' + z;
    if (e._shadeAt !== k) { e._shadeAt = k; e._shade = deepShade(this.game.world, x, y, z); }
    return e._shade;
  }
  damage(e, amount, from, knock = 0.4, fire = 0) {
    if (e.hurt > 0 || e.dead) return false;
    if (from && from === this.game.player?.pos) e.playerHitAt = this.game.ticks ?? 0;   // melee by the player
    e.health -= amount; e.hurt = 10;
    if (fire) e.burn = Math.max(e.burn, fire);
    if (from && knock > 0) { const vy = e.vel.y; knockFrom(e, from, knock, resistOf(e.def)); if (e.def.fly) e.vel.y = vy; }   // classic knockback (src/systems/parity/ai/knock.js)
    const dist = this.game.player.pos.distanceTo(e.pos);
    this.game.audio.mob(e.type, 'hurt', dist); this.game.audio.play('hit');
    if (e.def.ai === 'passive') e.ai.flee = 100;
    if (e.def.teleports && Math.random() < 0.6) this.teleport(e);
    if (e.health <= 0) this.kill(e);
    return true;
  }
  kill(e) {
    e.dead = 1;
    this.game.audio.mob(e.type, 'death', this.game.player.pos.distanceTo(e.pos));
    const looting = this.game.lootBonus || 0;
    let loot = [], xp = 0;
    if (!(e.age < 0)) {   // babies drop nothing
      // the loot is rolled now and spills where the body comes to rest (src/mobs/death.js); def.loot rules (voidlings, the
      // Nightfiend, ghosts) or the drops table with item properties (rotten flesh). Java: count + round(Looting x U),
      // chance + 1%/level (enchant.js)
      const ctx = { difficulty: diffOf(this.game), looting, rng: Math.random, game: this.game };
      for (const [id, n, extra] of rollLoot(e.def, e, ctx, mobDropCount)) {
        const u = (ITEMS[id]?.maxStack || 64) <= 1 ? stampIdentity({ id, n: 1 }, identSeed(this.game.seed | 0, e.pos.x, e.pos.y, e.pos.z, ((this.game.ticks | 0) ^ (e.id | 0)) & 0xffff, id), { place: `on the body of ${/^[aeiou]/i.test(e.type || '') ? 'an' : 'a'} ${String(e.def.display || e.type || 'beast').replace(/_/g, ' ').toLowerCase()}`, origin: e.def.undead || e.def.boss ? 'evil' : null, strong: !!e.def.boss }) : null;   // a unique drop is one of a kind (src/magic/identity.js)
        { const ex0 = u?.ess ? { ...(extra || {}), ess: u.ess } : extra; loot.push([id, n, u ? MW.lootExtra(this.game, ex0, id, e.pos.x, e.pos.y, e.pos.z, { evil: e.def.undead || e.def.boss ? 1 : 0 }) : ex0]); }
      }
      // classic: experience only for a kill the player took part in (hit within the last 100 ticks), as orbs
      const g = this.game, credit = e.playerHitAt !== undefined && (g.ticks ?? 0) - e.playerHitAt <= PLAYER_KILL_WINDOW;
      xp = credit ? killXp(e.def, wornCount(e)) + (e.def.xpBonus || 0) : 0;   // classic reward: monsters 5 + 1-3 per piece of gear, animals 1-3 (enchant.js)
    }
    beginDeath(this, e, loot, xp);
    this.game.events.emit('kill', e);
  }
  spawnXp(g, x, y, z, n) { spawnXp(g, x, y, z, n); }
  teleport(e) {
    const w = this.game.world;
    for (let k = 0; k < 10; k++) {
      const x = Math.floor(e.pos.x + (Math.random() - 0.5) * 16), z = Math.floor(e.pos.z + (Math.random() - 0.5) * 16);
      const y = w.top(x, z, e.pos.y + 8);
      if (y > 0 && Math.abs(y - e.pos.y) < 16 && w.get(x, y + 1, z) === 0 && w.get(x, y + 2, z) === 0 && w.get(x, y + 3, z) === 0) {
        this.game.particles.burst(e.pos.x, e.pos.y + 1, e.pos.z, 0xb060ff, 20);
        e.pos.set(x + 0.5, y + 1, z + 0.5); e.prev.copy(e.pos);
        this.game.audio.play('teleport'); return;
      }
    }
  }
  // byMob: blasts from mobs leave blocks alone when the mobGriefing rule is off
  // classic explosion: one implementation, src/systems/parity/mobworld.js (numbers in balance.js)
  explode(x, y, z, r, byMob) { return parityExplode(this, x, y, z, r, byMob); }

  tick() {
    if (this.primed.length) this.tickPrimed();
    const g = this.game, p = g.player, w = g.world;
    const day = g.daylight > 0.5;
    FX_CTX.game = g;
    // per-type cost (frame-rate builder 2026-11-29): each entity's time goes to tickBy 'ent:<type>' (perf samples, the F3
    // spike log), so a spiking kind of entity shows by name
    const TB = g.tickBy ||= { n: 0 }; let lastE = null, lastT = performance.now(), thinkMs = 0, moveMs = 0; const tL0 = lastT;
    const TY = this._tyMs ||= new Map(); TY.clear();
    const charge = (now) => { if (lastE) { const k = lastE._tbKey ||= 'ent:' + (lastE.type || '?'); TB[k] = (TB[k] || 0) + now - lastT; TY.set(k, (TY.get(k) || 0) + now - lastT); } };   // (the key kept on the mob: no string per mob per tick)
    PHYS.lodLeft = 3;
    for (const e of [...this.list]) {
      { const now = performance.now(); charge(now); lastE = e; lastT = now; }
      e.prev.copy(e.pos);
      if (e.dead) { ++e.dead; try { deathTick(this, e); } catch (err) { console.error(err); } if (e.dead > (e.deathT || 20)) this.remove(e); continue; }   // the body by its death style (src/mobs/death.js)
      if (e.hurt > 0) e.hurt--;
      const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, dy = p.pos.y - e.pos.y, dist = Math.sqrt(dx * dx + dy * dy + dz * dz);   // (not Math.hypot: it allocates per call in V8; round 5)
      // classic despawn: at once beyond 128; past 32 a 1 in 800 chance a tick once idle 30 s (monsters; not named, tamed, leashed, ridden)
      if (!e.def.boss && !e.persist && !e.tamed && !e.leash && !e.tag && !e.rider && (dist > 128 || (def0(e).hostile && dist > 32 && (e.idle = (e.idle || 0) + 1) > 600 && Math.random() < 1 / 800))) { e.onDespawn?.(e); this.remove(e); continue; }   // onDespawn: chunk animals are kept with their chunk (parity populate.js)
      if (dist <= 32) e.idle = 0;
      if (!w.loadedAt(e.pos.x, e.pos.z, e.pos.y) || Math.abs(dy) > 64) continue;   // only simulated in loaded sections near the player
      const def = e.def, ai = e.ai, tAi = performance.now();   // tAi: the brain's share of the entity's time (TB 'ent.think'; the rest is 'ent.move')
      ai.t--; if (ai.cd > 0) ai.cd--;
      if (e.fx) for (const k in e.fx.on) { e.fx.tick(g); break; }   // the one place mob effects tick
      if (e.dead) continue;
      let mx = 0, mz = 0, jump = false;
      const target = def.hostile && !(e.allied > (g.ticks | 0)) && !p.dead && p.mode !== 'creative' && p.mode !== 'spectator' && !(p.fx?.hidden() && dist > 2.5) && dist < (def.boss ? 120 : 20 * (e.ind?.sight || 1));   // e.ind: the mob's own perception (src/mobs/individual.js)
      const face = (tx, tz) => { if (tx * tx + tz * tz > 0.0025) e.yaw = Math.atan2(-tx, -tz); };   // a near-zero heading (arrived, nudged) keeps the facing
      const yaw0 = e.yaw;
      if (Math.random() < 0.004) { const ts = performance.now(); g.audio.mob(e.type, 'idle', dist); TB['ent.sound'] = (TB['ent.sound'] || 0) + performance.now() - ts; }   // (its own bucket: a voice may be synthesized)
      // burning in daylight
      if (def.burns && day && g.world.dim === 0 && w.skyExposed(e.pos.x, e.pos.y + 1.8, e.pos.z) && !this.inWater(e) && !this.walledIn(e)) e.burn = Math.max(e.burn, 40);
      if (e.burn > 0) { e.burn--; if (e.burn % 20 === 0 && !def.fireproof) this.damage(e, 1, null, 0); if (Math.random() < 0.3) { if (g.particles.flame) g.particles.flame(e.pos.x + (Math.random() - 0.5) * (e.w || 0.6) * 0.6, e.pos.y + Math.random() * (e.h || 1), e.pos.z + (Math.random() - 0.5) * (e.w || 0.6) * 0.6, 1, 0.8); else g.particles.spark(e.pos.x, e.pos.y + Math.random() * e.h, e.pos.z, 0xff8020); } }
      if (def.ai === 'passive' && !AI.passive) {   // AI.passive (src/systems/parity/ai/brain.js) takes over when present
        if (ai.flee > 0) { ai.flee--; mx = -dx; mz = -dz; face(mx, mz); }
        else if (ai.t <= 0) { ai.t = 60 + Math.random() * 120; const a = Math.random() * 6.28; const go = Math.random() < 0.6; ai.wx = go ? Math.sin(a) : 0; ai.wz = go ? Math.cos(a) : 0; }
        if (!ai.flee) { mx = ai.wx; mz = ai.wz; if (mx || mz) face(mx, mz); }
        // follow player holding wheat
        if (p.held()?.id === B.wheat && dist < 8 && dist > 2) { mx = dx; mz = dz; face(dx, dz); }
      } else if ((def.ai === 'melee' || def.ai === 'voidling') && !AI[def.ai]) {
        if (target && (def.ai !== 'voidling' || e.health < def.health || dist < 5)) {
          mx = dx; mz = dz;
          for (const h of HOOKS.mobSteer) { const r = h(g, e, p.pos.x, p.pos.y, p.pos.z); if (r) { mx = r.mx; mz = r.mz; break; } }   // paths round walls (parity)
          face(mx, mz);
          if (dist < 1.6 + def.w / 2 && ai.cd === 0 && Math.abs(dy) < 2) { p.hurt(def.damage + e.fx.damageAdd(def.damage), def.display, e.pos, e); ai.cd = 20; e.attackAnim = 8; if (def.onHit) hitFx(p, def.onHit, this.game.rules?.difficulty ?? this.game.difficulty ?? 'normal'); }
        } else if (ai.t <= 0) { ai.t = 80 + Math.random() * 100; const a = Math.random() * 6.28; ai.wx = Math.random() < 0.5 ? Math.sin(a) : 0; ai.wz = Math.cos(a) * (ai.wx ? 1 : 0); }
        else { mx = ai.wx; mz = ai.wz; if (mx || mz) face(mx, mz); }
      } else if (def.ai === 'archer' && !AI.archer) {
        if (target) {
          face(dx, dz);
          if (dist > 10) { mx = dx; mz = dz; } else if (dist < 6) { mx = -dx; mz = -dz; }
          if (ai.cd === 0 && dist < 16) {
            ai.cd = 40;
            const from = e.pos.clone().add(new THREE.Vector3(0, 1.5, 0));
            const aim = new THREE.Vector3(dx, dy + 1.2 + dist * 0.06, dz);
            this.shoot('arrow', from, aim, e, 0.7);
          }
        }
      } else if (def.ai === 'bloomer' && !AI.bloomer) {
        if (target) {
          face(dx, dz);
          if (dist < 3) { ai.fuse++; if (ai.fuse === 1) g.audio.play('fuse', e.pos); if (ai.fuse > 30) { this.explode(e.pos.x, e.pos.y + 0.8, e.pos.z, e.charged ? 6 : 3, true); e.dead = 1; e.health = 0; this.group.remove(e.mesh); this.list.splice(this.list.indexOf(e), 1); continue; } }
          else { ai.fuse = Math.max(0, ai.fuse - 1); mx = dx; mz = dz; }
        }
        const s = 1 + Math.max(0, ai.fuse) / 60 + (ai.fuse > 0 ? Math.sin(ai.fuse) * 0.05 : 0);
        e.mesh.scale.setScalar(s);
      } else if (def.ai === 'hopper') {
        if (target) face(dx, dz);
        if (e.onGround && ai.cd === 0) { ai.cd = 25 + Math.random() * 20; e.vel.y = 0.45; const l = target ? Math.hypot(dx, dz) || 1 : 1; const a = Math.random() * 6.28; e.vel.x = target ? dx / l * 0.25 : Math.sin(a) * 0.15; e.vel.z = target ? dz / l * 0.25 : Math.cos(a) * 0.15; }
        if (target && dist < 1.4 && e.ai.hitcd !== true) { p.hurt(def.damage, def.display, e.pos, e); e.ai.hitcd = true; setTimeout(() => (e.ai.hitcd = false), 1000); }
      } else if (def.ai === 'flyer' && !AI.flyer) {
        if (target) {
          face(dx, dz);
          const want = new THREE.Vector3(dx, dy + 4, dz);
          if (dist < 8) want.multiplyScalar(-0.5);
          want.normalize().multiplyScalar(def.speed * 0.5); e.vel.add(want);
          if (ai.cd === 0 && dist < 24) { ai.cd = 60; this.shoot('fire', e.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), new THREE.Vector3(dx, dy + 1.5, dz), e); }
        } else { e.vel.x += (Math.random() - 0.5) * 0.02; e.vel.y += (Math.random() - 0.5) * 0.02; e.vel.z += (Math.random() - 0.5) * 0.02; }
        e.vel.multiplyScalar(0.92);
      } else if (def.ai === 'boss') this.bossAI(e, dx, dy, dz, dist);
      else if (def.ai === 'triad') this.triadAI(e, dx, dy, dz, dist);
      else if (AI[def.ai]) { const r = AI[def.ai](this, e, { dx, dy, dz, dist, target, game: g, face }); if (r) { mx = r.mx ?? mx; mz = r.mz ?? mz; if (r.jump) e.wantUp = 2; } }
      const tMv = performance.now(); TB['ent.think'] = (TB['ent.think'] || 0) + tMv - tAi; thinkMs += tMv - tAi;
      e.yaw = turnToward(e, yaw0, e.yaw);
      const l = Math.sqrt(mx * mx + mz * mz);
      if (!def.fly && def.ai !== 'hopper') {
        if (l > 0.01) {
          const sp = def.speed * (ai.spd || (ai.flee ? 1.6 : 1)) * e.fx.speedMul() * (e.bold || 1) * (e.ind?.speed || 1);   // ai.spd: the brain's pace (walk 1, chase 1.2, panic 1.25..)   // e.bold: a dark place emboldens (src/magic/aura.js)
          e.vel.x += mx / l * sp * 0.3; e.vel.z += mz / l * sp * 0.3;
        }
      }
      const inW = this.inWater(e);
      let r;
      if (def.fly) {
        r = move(w, e, e.vel.x, e.vel.y, e.vel.z, 0);
      } else {
        r = move(w, e, e.vel.x, e.vel.y, e.vel.z, 0.6);
        if (e.noClimb > 0) e.noClimb--;
        // ladders and vines (classic): inside a climbable cell a mob that wants up (its path goes up) or walks into
        // the wall climbs at 0.2 a tick, never falls faster than 0.15, and creeps sideways
        { const lb = BLOCKS[w.get(Math.floor(e.pos.x), Math.floor(e.pos.y + 0.01), Math.floor(e.pos.z))], lh = BLOCKS[w.get(Math.floor(e.pos.x), Math.floor(e.pos.y + 1), Math.floor(e.pos.z))];
          if (lb?.climb || lh?.climb) { if (e.wantUp > 0 || r.hitX || r.hitZ) e.vel.y = 0.2 + 0.08; else e.vel.y = Math.max(e.vel.y, -0.15 + 0.08); e.vel.x = Math.max(-0.15, Math.min(0.15, e.vel.x)); e.vel.z = Math.max(-0.15, Math.min(0.15, e.vel.z)); } }
        if (e.wantUp > 0) e.wantUp--;
        // a wall bump jumps only where a jump gets over it: a one-block rise straight ahead with room above (not a
        // 1.5 fence, a two-high wall, a neighbour's push sideways or a nudge with no intent to walk there)
        if (r.hitX || r.hitZ) { if (inW || (e.onGround && l > 0.01 && riseAhead(w, e, mx / l, mz / l))) jump = true; if (def.climbs && !(e.noClimb > 0)) e.vel.y = 0.2; }
        if (def.climbs && r.hitY && e.vel.y > 0 && !r.onGround) e.noClimb = 40;   // a climber that meets an overhang lets go (no wedging under eaves)
        // classic jump: 0.42 is the next tick's rise (gravity starts after it), a full 1.25-block jump; taking
        // gravity off it at once left mobs 0.83 high, under every one-block step
        const jumped = jump && e.onGround && !inW;
        if (jumped) e.vel.y = 0.42;
        if (inW) { if (jump && e.onGround) e.vel.y = 0.42; e.vel.y = Math.min(e.vel.y + 0.05, 0.1); }
        if (!jumped) e.vel.y = (e.vel.y - 0.08) * 0.98;
        const fr = r.onGround ? 0.546 : 0.91;
        if (def.ai !== 'hopper' || r.onGround) { e.vel.x *= fr; e.vel.z *= fr; }
        if (r.hitY) e.vel.y = Math.max(0, e.vel.y) * 0;
        if (r.onGround && e.vel.y < 0) e.vel.y = 0;
      }
      e.onGround = r.onGround;
      e.walk0 = e.walk; { const wx = e.pos.x - e.prev.x, wz = e.pos.z - e.prev.z; e.walk += Math.sqrt(wx * wx + wz * wz); }   // walk0: the animator interpolates the stride between ticks
      e.inW = inW; e.climb = def.climbs && (r.hitX || r.hitZ) && !r.onGround ? 4 : Math.max(0, (e.climb || 0) - 1);
      if (fluidOf(BLOCKS[w.get(e.pos.x, e.pos.y + 0.3, e.pos.z)]) === 'lava' && !def.fireproof && !e.fx.level('fire_ward')) { this.damage(e, 4, null, 0); e.burn = 100; }
      { const d = performance.now() - tMv; TB['ent.move'] = (TB['ent.move'] || 0) + d; moveMs += d; }
    }
    charge(performance.now()); lastE = null;
    PHYS.lodLeft = Infinity;
    g.budget?.rec('ent.think', thinkMs, true); g.budget?.rec('ent.move', moveMs, true); g.budget?.rec('ent.mobs', performance.now() - tL0, true); if (g.budget) for (const [k, v] of TY) g.budget.rec(k, v, true);   // (round 4: the mob loop's parts in the budget report)
    if (PHYS.lodN) { TB['phys.lod'] = (TB['phys.lod'] || 0) + PHYS.lodMs; TB['phys.lodN'] = (TB['phys.lodN'] || 0) + PHYS.lodN; PHYS.lodMs = 0; PHYS.lodN = 0; }   // (the player's moves since the last tick included)
    let tq = performance.now();
    for (const v of [...this.vehicles]) { const T = VEHICLE_TYPES[v.kind]; if (T) try { T.tick(g, v); } catch (err) { console.error(err); } }
    { const t = performance.now(); TB['ent.vehicles'] = (TB['ent.vehicles'] || 0) + t - tq; tq = t; }
    this.tickProjectiles(); this.tickDrops();
    { const t = performance.now(); TB['ent.drops'] = (TB['ent.drops'] || 0) + t - tq; g.budget?.rec('ent.drops', t - tq, true); tq = t; }
    this.spawning();
    { const d = performance.now() - tq; TB['ent.spawning'] = (TB['ent.spawning'] || 0) + d; g.budget?.rec('ent.spawning', d, true); }   // (parts of 'entities' in the budget report)
  }
  inWater(e) { return fluidOf(BLOCKS[this.game.world.get(e.pos.x, e.pos.y + 0.4, e.pos.z)]) === 'water'; }

  bossAI(e, dx, dy, dz, dist) {
    const g = this.game, ai = e.ai;
    ai.phase = (ai.phase || 0) + 1;
    // heal from remaining void crystals
    const crystals = g.voidCrystals?.() || [];
    ai.beam = null;
    if (crystals.length && e.health < e.def.health && ai.phase % 20 === 0) e.health = Math.min(e.def.health, e.health + 2);
    if (crystals.length) ai.beam = crystals.reduce((a, c) => (!a || c.distanceTo(e.pos) < a.distanceTo(e.pos) ? c : a), null);
    const t = ai.phase / 120;
    let want;
    if (ai.dive > 0) { ai.dive--; want = new THREE.Vector3(dx, dy + 1, dz); if (dist < 3 && ai.cd === 0) { g.player.hurt(e.def.damage, e.def.display, e.pos, e); ai.cd = 30; ai.dive = 0; } }
    else {
      want = new THREE.Vector3(Math.cos(t) * 32 - e.pos.x, 88 + Math.sin(t * 3) * 6 - e.pos.y, Math.sin(t) * 32 - e.pos.z);
      if (ai.phase % 200 === 0) { ai.dive = 80; g.audio.mob('hollow_warden', 'idle', 0); }
    }
    want.normalize().multiplyScalar(0.06); e.vel.add(want); e.vel.multiplyScalar(0.9);
    e.yaw = Math.atan2(-dx, -dz);
    if (ai.phase % 70 === 0 && dist < 90) this.shoot('void', e.pos.clone().add(new THREE.Vector3(0, 3, 0)), new THREE.Vector3(dx, dy - 2, dz), e);
  }

  // the summoned three-headed boss: wakes slowly, hovers, rains skulls, splits stone around it when hurt
  triadAI(e, dx, dy, dz, dist) {
    const g = this.game, ai = e.ai;
    ai.age = (ai.age || 0) + 1;
    if (ai.age < 200) {                                     // waking: invulnerable, gathering health, then a blast
      e.health = Math.min(e.def.health, 1 + ai.age * 1.5); e.hurt = 2; e.vel.set(0, 0.01, 0);
      if (ai.age % 10 === 0) g.particles.burst(e.pos.x, e.pos.y + 2, e.pos.z, 0x3a3030, 8, 0.3);
      if (ai.age === 199) { this.explode(e.pos.x, e.pos.y + 1, e.pos.z, 7, true); g.audio.play('boss'); }
      return;
    }
    const want = new THREE.Vector3(dx, dy + 6 + Math.sin(ai.age / 30) * 2, dz);
    if (dist < 10) want.multiplyScalar(-0.3);
    want.normalize().multiplyScalar(0.035); e.vel.add(want); e.vel.multiplyScalar(0.9);
    e.yaw = Math.atan2(-dx, -dz);
    if (ai.age % 22 === 0 && dist < 48) {
      const h = (ai.age / 22) % 3, off = [[0, 3.3], [-0.8, 3.0], [0.8, 3.0]][h];
      const from = e.pos.clone().add(new THREE.Vector3(off[0], off[1], 0));
      this.shoot('skull', from, new THREE.Vector3(dx, dy + 1, dz), e);
    }
    if (e.health < e.def.health / 2 && ai.age % 60 === 0) this.explode(e.pos.x, e.pos.y + 1.5, e.pos.z, 2, true);
  }

  tickProjectiles() {
    const g = this.game, w = g.world, p = g.player;
    for (const pr of [...this.projectiles]) {
      pr.age++;
      if (pr.age > 600) { this.group.remove(pr.mesh); this.projectiles.splice(this.projectiles.indexOf(pr), 1); continue; }
      if (pr.stuck) continue;
      const from = pr.pos.clone(), step = pr.vel.clone(), len = step.length();
      const dir = step.clone().normalize();
      // entity hits
      let hit = null, ht = len;
      const cands = pr.owner === p ? this.list : [p];
      for (const e of cands) {
        if (e === pr.owner || e.dead || pr.skip?.has(e)) continue;   // skip: mobs a piercing bolt already went through
        const hw = (e.w || 0.6) / 2, h = e.h || 1.8;
        const r = rayAABB(from, dir, [e.pos.x - hw, e.pos.y, e.pos.z - hw], [e.pos.x + hw, e.pos.y + h, e.pos.z + hw]);
        if (r && r.t < ht) { ht = r.t; hit = e; }
      }
      // block hits
      const steps = Math.ceil(len / 0.25);
      let blockHit = null;
      for (let i = 1; i <= steps && !blockHit; i++) {
        const q = from.clone().addScaledVector(dir, Math.min(len, i * 0.25));
        if (q.distanceTo(from) > ht) break;
        const b = w.get(q.x, q.y, q.z);
        if (b > 0 && BLOCKS[b].solid) blockHit = { q, b };
        else if (b > 0 && BLOCKS[b].name === 'void_crystal') blockHit = { q, b };
      }
      if (hit && !blockHit && HOOKS.projectileHit.length) { let fly = false; for (const h of HOOKS.projectileHit) if (h(this, pr, hit) === true) fly = true; if (fly) { pr.pos.add(step); pr.mesh.position.copy(pr.pos); continue; } }   // parity: piercing bolts, thrown spears
      if (hit && !blockHit) {
        if (hit === p) {
          if (p.hurt(pr.dmg, projectileCause(pr.kind), from, pr.owner !== p ? pr.owner : null)) { if (pr.fx) for (const [n, l, t] of pr.fx) p.fx?.add(n, l, t); }
          if (pr.kind === 'skull') p.fx?.add('decay', 2, 200);
        } else { if (pr.owner === p) hit.playerHitAt = g.ticks ?? 0; this.damage(hit, pr.dmg, from, 0.5 + (pr.knock || 0), pr.flame ? 80 : 0); g.audio.play('arrowhit'); }
        if (pr.pot !== undefined && pr.pot !== null) try { arrowHit(g, hit, pr.pot); } catch (err) { console.error(err); }
        if (pr.kind === 'fire') hit.burn = 60;
        this.group.remove(pr.mesh); this.projectiles.splice(this.projectiles.indexOf(pr), 1); continue;
      }
      if (blockHit) {
        if (blockHit.b === B.void_crystal) {
          const q = blockHit.q;
          w.set(q.x, q.y, q.z, 0);
          this.explode(Math.floor(q.x) + 0.5, Math.floor(q.y) + 0.5, Math.floor(q.z) + 0.5, 2);
        }
        if (pr.kind === 'arrow') { pr.stuck = true; pr.pos.copy(blockHit.q); pr.mesh.position.copy(pr.pos); g.audio.play('arrowhit'); pr.age = Math.max(pr.age, 400); }
        else { if (pr.kind === 'void' || pr.kind === 'skull') this.explode(blockHit.q.x, blockHit.q.y, blockHit.q.z, pr.kind === 'skull' ? 1.2 : 1.5, true); this.group.remove(pr.mesh); this.projectiles.splice(this.projectiles.indexOf(pr), 1); }
        continue;
      }
      pr.pos.add(step);
      pr.vel.y -= pr.grav; pr.vel.multiplyScalar(0.99);
      pr.mesh.position.copy(pr.pos);
      pr.mesh.lookAt(pr.pos.clone().add(pr.vel));
      if (pr.kind !== 'arrow' && Math.random() < 0.6) g.particles.spark(pr.pos.x, pr.pos.y, pr.pos.z, pr.kind === 'void' ? 0xc070ff : 0xff9030);
    }
  }
  tickDrops() {
    const g = this.game, w = g.world, p = g.player;
    // the merge candidates from a 4-block grid of this tick's drops (the 3 x 3 cells round a drop hold every drop within
    // reach even after this tick's moves; checked in list order as before): the all-pairs walk was O(n^2) on a pile
    // (ent.drops 3-13 ms a tick on Leif's M1, v0.53.72; performance round 3)
    let grid = null; const gk = (x, z) => Math.floor(x / 4) * 65536 + Math.floor(z / 4);
    const near = (d) => {
      if (!grid) { grid = new Map(); this.drops.forEach((o, i) => { o._i = i; const k = gk(o.pos.x, o.pos.z); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(o); }); }
      const out = [], cx = Math.floor(d.pos.x / 4), cz = Math.floor(d.pos.z / 4);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = grid.get((cx + a) * 65536 + cz + b); if (l) for (const o of l) out.push(o); }
      return out.length > 1 ? out.sort((u, v) => u._i - v._i) : out;
    };
    if (!this.drops.length) return;
    for (const d of [...this.drops]) {
      d.age++;
      if (d.age > 6000 || d.n <= 0) { d._gone = true; if (d.mesh.material?.userData?.own) d.mesh.material.dispose(); this.group.remove(d.mesh); this.drops.splice(this.drops.indexOf(d), 1); continue; }
      // like items lying close together merge into one stack (classic item merging), checked every 10 ticks
      if (d.age % 10 === 0 && !d.extra?.ench) {   // drops with the same extras (essence) merge too, others never
        const max = ITEMS[d.id]?.maxStack || 64;
        for (const o of near(d)) {
          if (o === d || o._gone || o.n <= 0 || o.id !== d.id || d.n >= max || (o.extra || d.extra) && !canMerge({ id: d.id, ...(d.extra || {}) }, { id: o.id, ...(o.extra || {}) })) continue;
          if (Math.abs(o.pos.x - d.pos.x) > 1.25 || Math.abs(o.pos.z - d.pos.z) > 1.25 || Math.abs(o.pos.y - d.pos.y) > 0.75) continue;
          const k = Math.min(o.n, max - d.n);
          if (o.extra?.ess || d.extra?.ess || o.extra?.units || d.extra?.units) { const x = { ...(d.extra || {}), n: d.n }; mixInto(x, { ...(o.extra || {}), n: o.n }, k); delete x.n; d.extra = Object.keys(x).length ? x : undefined; }   // each item keeps its essence (units)
          d.n += k; o.n -= k; if (o.age > d.age) d.age = o.age;
        }
      }
      // a drop lying still on the ground moves one tick in ten (performance owner 2026-11-29: piles of drops cost up to
      // 107 ms a tick on Leif's M1); a dug block under it is found within half a second, then it falls as before
      // (round 6) a resting drop's own cell is checked on its move ticks only (one in ten): a block placed on it pushes
      // it up within half a second, and a pile no longer reads the world twice per drop per tick
      if (d.rest > 0 && d.age % 10 !== 0) { /* resting */ } else {
      const r = move(w, d, d.vel.x, d.vel.y, d.vel.z, 0);
      d.vel.y = (d.vel.y - 0.04) * 0.98; if (r.onGround) { d.vel.x *= 0.6; d.vel.z *= 0.6; d.vel.y = 0; }
      d.rest = r.onGround && Math.abs(d.vel.x) + Math.abs(d.vel.z) < 0.003 ? (d.rest || 1) : 0;
      const ib = w.get(d.pos.x, d.pos.y, d.pos.z); if (ib > 0 && BLOCKS[ib].solid) { d.pos.y += 0.1; d.rest = 0; }
      }
      const ex = d.pos.x - p.pos.x, ey = d.pos.y - (p.pos.y + 0.6), ez = d.pos.z - p.pos.z, dist = Math.sqrt(ex * ex + ey * ey + ez * ez);   // (no Vector3 a drop a tick)
      if (d.age > (d.delay ?? 10) && dist < 1.25 && !p.dead) {
        const left = g.ui?.pickup ? g.ui.pickup(d.id, d.n, d.extra) : p.give(d.id, d.n, d.extra);   // small things group into bundles (ui.js pickup)
        if (left < d.n) { g.audio.play('item_pop'); g.events.emit('pickup', d.id, d.n - left); }
        d.n = left;
        if (!d.n) { d._gone = true; if (d.mesh.material?.userData?.own) d.mesh.material.dispose(); this.group.remove(d.mesh); this.drops.splice(this.drops.indexOf(d), 1); }
      }   // classic: items don't drift toward you; only XP orbs are pulled in
    }
  }
  // natural spawning: the per-realm, per-biome tables in spawns.js (cages, the Triad and the Warden spawn in main.js)
  spawning() {
    if (this.game.rules?.doMobSpawning === false) return 0;
    return spawnTick(this);
  }
  // the pre-table rule set, kept for reference and for mods that call it
  spawningLegacy() {
    const g = this.game, w = g.world, p = g.player;
    if (++this.spawnTimer < 20) return;
    this.spawnTimer = 0;
    const hostile = this.list.filter(e => e.def.hostile).length, passive = this.list.length - hostile;
    const dim = w.dim;
    for (let attempt = 0; attempt < 3; attempt++) {
      const a = Math.random() * 6.28, r = 24 + Math.random() * 32;
      const x = Math.floor(p.pos.x + Math.cos(a) * r), z = Math.floor(p.pos.z + Math.sin(a) * r);
      if (!w.loadedAt(x, z)) continue;
      // cap per 3D region: no more than 6 mobs within 24 blocks of the spawn point
      if (this.list.filter(e => Math.abs(e.pos.x - x) < 24 && Math.abs(e.pos.z - z) < 24 && Math.abs(e.pos.y - p.pos.y) < 32).length >= 6) continue;
      if (dim === 0) {
        const night = g.daylight < 0.35;
        // surface or cave floor
        let y = w.top(x, z, p.pos.y + 40);
        if (y < 0 || Math.abs(y - p.pos.y) > 40 || !w.loadedAt(x, z, y + 1)) continue;   // only near the player's height
        const cave = Math.random() < 0.5;
        if (cave) { const yy = Math.floor(p.pos.y + (Math.random() - 0.5) * 24); if (w.get(x, yy - 1, z) > 0 && BLOCKS[w.get(x, yy - 1, z)].solid && w.get(x, yy, z) === 0 && w.get(x, yy + 1, z) === 0 && !w.skyExposed(x, yy, z)) y = yy - 1; else continue; }
        const ground = w.get(x, y, z);
        if (ground === B.water || ground === B.lava || BLOCKS[ground]?.liquid) continue;
        if (w.get(x, y + 1, z) !== 0 || w.get(x, y + 2, z) !== 0) continue;
        const dark = cave || night;
        if (dark && hostile < 18 && !w.lightNear(x, y + 1, z, 6)) {
          const pool = ['mirewalker', 'mirewalker', 'bone_archer', 'crawler', 'bloomer', ...(Math.random() < 0.08 ? ['voidling'] : [])];
          this.spawn(pool[(Math.random() * pool.length) | 0], x + 0.5, y + 1, z + 0.5);
        } else if (!cave && !night && passive < 12 && ground === B.grass) {
          const t = ['woolback', 'snoutling', 'cluckling'][(Math.random() * 3) | 0];
          const n = 1 + (Math.random() * 3) | 0;
          for (let k = 0; k < n; k++) this.spawn(t, x + 0.5 + k * 0.7, y + 1, z + 0.5);
        }
      } else if (dim === 1 && hostile < 14) {
        const yy = Math.floor(p.pos.y + (Math.random() - 0.5) * 30);
        if (w.get(x, yy, z) === 0 && w.get(x, yy + 1, z) === 0) {
          if (Math.random() < 0.15 && w.get(x, yy - 1, z) > 0) this.spawn('cinder_skeleton', x + 0.5, yy, z + 0.5);
          else if (Math.random() < 0.55) this.spawn('cinder_imp', x + 0.5, yy, z + 0.5);
          else if (w.get(x, yy - 1, z) > 0 && BLOCKS[w.get(x, yy - 1, z)].solid) this.spawn('magma_blob', x + 0.5, yy, z + 0.5);
        }
      } else if (dim === 2 && hostile < 6) {
        const y = w.top(x, z, p.pos.y + 40);
        if (y > 0 && Math.abs(y - p.pos.y) < 40 && w.get(x, y, z) === B.palestone) this.spawn('voidling', x + 0.5, y + 1, z + 0.5);
      }
    }
  }

  // interpolate + animate
  render(alpha, time) {
    const pf = this.game.perf;
    let st = pf ? performance.now() : 0;
    for (const e of this.list) {
      const m = e.model;
      e.mesh.position.lerpVectors(e.prev, e.pos, alpha);
      let dyaw = e.yaw - (e.ryaw ?? e.yaw); dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      e.ryaw = (e.ryaw ?? e.yaw) + dyaw * 0.25;
      e.mesh.rotation.y = e.ryaw;
      if (m.anim) {   // art models (src/mobs/art): walk cycles, head look, grazing, tails, wings, swimming, death
        if (m.reskin && e.skin !== undefined && e.skin !== m.skin) { m.reskin(e.skin); e._mats = null; }
        m.anim(e, time, this.game, alpha);
        if (e.attackAnim > 0) e.attackAnim--;
        if (e.def.fly && !e.def.boss) e.mesh.position.y += Math.sin(time * 3 + e.id) * 0.06;
        if (m.body && (e.type === 'magma_blob' || m.sp?.blob)) m.body.scale.y = e.onGround ? 0.85 : 1.15;
      } else {
        const sw = Math.sin(e.walk * 2.2) * Math.min(1, Math.sqrt(e.vel.x * e.vel.x + e.vel.z * e.vel.z) * 12);
        m.legs.forEach((l, i) => (l.rotation.x = (i % 2 ? sw : -sw) * 0.9 * (m.legs.length === 4 && i >= 2 ? -1 : 1)));
        m.arms.forEach((a, i) => (a.rotation.x = e.type === 'mirewalker' ? -Math.PI / 2 + Math.sin(time * 3 + i) * 0.08 : (i ? -sw : sw) * 0.6));
        if (e.attackAnim > 0) { e.attackAnim--; m.arms.forEach(a => (a.rotation.x -= 0.4)); }
        if (m.wings) m.wings.forEach((wg, i) => (wg.rotation.z = (i ? 1 : -1) * Math.sin(time * 4) * 0.5));
        if (e.def.fly && !m.wings) e.mesh.position.y += Math.sin(time * 4 + e.id) * 0.1;
        if (m.body && e.type === 'magma_blob') m.body.scale.y = e.onGround ? 0.85 : 1.15;
        if (e.dead) { const st2 = e.deathStyle, d = e.dead + alpha; if (st2 === 'dissolve') { e.mesh.position.y += Math.min(0.5, d * 0.02); e.mesh.scale.setScalar(Math.max(0.05, 1 - d / 34)); } else if (st2 === 'burn') { e.mesh.rotation.z = Math.min(Math.PI / 2, d * 0.06); e.mesh.scale.setScalar(Math.max(0.2, 1 - d / 40)); } else e.mesh.rotation.z = Math.min(Math.PI / 2, d * 0.15); }
      }
      const red = (e.hurt > 0 && !e.dead) || (e.dead > 0 && e.dead < 4 && !e.vanishing);   // the hurt flash; a dead body keeps its own colours (it chars, thins or sinks: src/mobs/death.js)
      // light: the scene lights give the face shading at the open-sky level (main.js lightG); the colour scales by
      // this spot's light over that, on the terrain's scale (post.js litAt), so a mob reads like the blocks
      // around it: same at noon, dark in a cave, warm-lit by a torch. Brighter of its cell and the one above, so
      // a cell that is re-lighting (reads 0 for a moment) never turns it black.
      if ((e.litT = (e.litT || 0) - 1) <= 0) {
        e.litT = 10; const w = this.game.world;
        e.lit = w.brightnessAt ? Math.max(litAt(w, e.pos.x, e.pos.y + e.h * 0.6, e.pos.z), litAt(w, e.pos.x, e.pos.y + e.h + 0.5, e.pos.z) * 0.9) / (this.game.lightG || 1) : 1;
      }
      const shade = Math.round(Math.min(6, e.lit ?? 1) * 20 * (e.dead && e.deathStyle === 'burn' ? Math.max(0.12, 1 - e.dead / 14) : 1)) / 20;   // a burning body chars
      if (red !== e.red || shade !== e.shade) {
        e.red = red; e.shade = shade;
        let mats = e._mats;
        if (!mats) {
          mats = e._mats = [];
          e.mesh.traverse(o => {
            if (!o.material) return;
            if (Array.isArray(o.material)) { for (const mm of o.material) mats.push(mm); }
            else mats.push(o.material);
          });
        }
        for (let mi = 0; mi < mats.length; mi++) {
          const mm = mats[mi];
          if (!mm.userData.base) mm.userData.base = mm.color.clone();
          mm.color.copy(red ? RED : mm.userData.base).multiplyScalar(red ? 1 : shade);
        }
      }
    }
    if (pf) { const t1 = performance.now(); pf.sub('ent', 'anim', t1 - st); st = t1; }
    if (RENDER_HOOKS.mobBatch) try { (this.batch ||= RENDER_HOOKS.mobBatch(this.group)).update(this.list, this.game.camera); } catch (err) { console.error(err); RENDER_HOOKS.mobBatch = null; this.batch?.clear?.(this.list); }
    if (pf) { const t1 = performance.now(); pf.sub('ent', 'batch', t1 - st); st = t1; }
    for (const k of this.primed) {
      if (!k.mesh) continue;
      const a = Math.min(1, ((this.game.alpha ?? 1))), y = k.pos.y + 0.49;
      k.mesh.position.set(k.pos.x, y, k.pos.z);
      const flash = ((k.fuse / 5) | 0) % 2 === 0, swell = k.fuse < 10 ? 1 + (1 - k.fuse / 10) * 0.2 : 1;
      k.mesh.scale.setScalar(0.98 * swell);
      for (const mm of [].concat(k.mesh.material)) mm.color?.setScalar(flash ? 2.2 : 1);
    }
    for (const d of this.drops) {
      // dropped items are unlit (like the classic ones) and take the brighter of their cell and the one above,
      // so an item lying where a block was just broken is not black while that chunk re-lights
      if ((d.litT = (d.litT || 0) - 1) <= 0) {
        d.litT = 15;
        const w = this.game.world, b = Math.max(w.brightnessAt?.(d.pos.x, d.pos.y + 0.3, d.pos.z) ?? 1, w.brightnessAt?.(d.pos.x, d.pos.y + 1.3, d.pos.z) ?? 1);
        if (!d.mesh.material.userData.own) {
          const m0 = d.mesh.material;
          // Standardize alphaTest so Three.js shares ONE cached MeshBasicMaterial shader program across drops (prevents mid-play progNew compiles)
          d.mesh.material = new THREE.MeshBasicMaterial({ map: m0.map, alphaTest: m0.alphaTest > 0 ? 0.1 : 0, side: m0.side, transparent: false });
          d.mesh.material.userData.own = true;
        }
        { // HDR: the light field at the item (rgb: warm by a torch), the brighter of its cell and the one above, never
          // below a readable floor (exposure-relative, classic items stay crisp); glowing items light themselves
          const w2 = this.game.world, A = lightRGBAt(w2, d.pos.x, d.pos.y + 0.3, d.pos.z, [0, 0, 0]), B2 = lightRGBAt(w2, d.pos.x, d.pos.y + 1.3, d.pos.z, [0, 0, 0]);
          const fl = 0.4 / Math.max(0.05, w2.uniforms.exposure?.value || 0.4), glow = BLOCKS[d.id ?? d.stack?.id]?.light ? 3 : 1;
          // the readable floor keeps the HUE (round 15: a per-channel floor of ~1 under a warm 2.3 red read pink / purple):
          // lift the luminance to the floor by scaling, never by adding grey to the weak channels
          const [cr, cg, cb] = dropLight(A, B2, fl, DROPFIX);
          d.litRGB = [cr * glow, cg * glow, cb * glow];
          d.litWarm = Math.max(0, Math.min(1, (cr - cb) / Math.max(cr, 0.05) * 1.4)) * (d.litRGB[0] > 1.15 ? 1 : 0.4);
          d.mesh.material.color.setRGB(d.litRGB[0], d.litRGB[1], d.litRGB[2]); }
        for (const c of d.mesh.children) c.material = d.mesh.material;
      } else if (DROPFIX && d.litRGB && d.litWarm > 0.05) {
        // a warm (torch / fire lit) drop breathes with the same noise as the light grid's flames, per frame, cheap
        const f = 1 + (flicker(FK.TORCH, flickerSeed(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(d.pos.z)), time) - 1) * 1.2 * d.litWarm, L = d.litRGB;
        d.mesh.material.color.setRGB(L[0] * f, L[1] * f, L[2] * f);
      }
      // classic stacks on the ground show 1-5 models (balance.js stackModels)
      const want = stackModels(d.n);
      if (d.models !== want) {
        d.models = want;
        for (const c of [...d.mesh.children]) d.mesh.remove(c);
        for (let k = 1; k < want; k++) { const c = new THREE.Mesh(d.mesh.geometry, d.mesh.material); const a = k * 2.4; c.position.set(Math.cos(a) * 0.35, k * 0.18, Math.sin(a) * 0.35); c.rotation.y = a; d.mesh.add(c); }
      }
      d.mesh.position.set(d.pos.x, d.pos.y + 0.15 + Math.sin(time * 2.5 + d.age * 0.01) * 0.06, d.pos.z);
      d.mesh.rotation.y = time * 1.4 + (d.spin || 0);
    }
    if (pf) pf.sub('ent', 'drops', performance.now() - st);
  }
}
