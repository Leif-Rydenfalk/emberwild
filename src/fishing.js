// Fishing, the classic Java way (Leif 2026-11-29: "make fishing the same as in Minecraft"). Our code and art; the
// numbers are the classic fishing hook's (Java 1.16+), per tick at 20 ticks/s:
//   cast    the hook leaves the eye 0.3 ahead, speed 0.6/len + 0.5 (+ a tiny gaussian) along the look, gravity 0.03
//           out of water, drag 0.92; it sticks to the first mob or dropped item it touches (hooked), lies on blocks
//   bobbing in any water (source or flowing, in rain too) it floats at the surface (8/9 of the block): a random spring
//           (v.y -= d * rand * 0.2, x/z damped 0.9) makes it bob by itself
//   wait    lured = 100-600 ticks minus 100 per Lure level; then the fish approaches for 20-80 ticks; then it bites for
//           20-40 ticks (the reel window). Each tick counts 1, +1 with 25% chance in rain, -1 with 50% chance with no
//           open sky above (a roof, a cave): rain is ~20% faster, a roof ~2x slower. Lure-phase splashes appear
//           2.5-6 blocks out; the fish's wake (two small particles per tick, a V) runs from 2-8 blocks into the
//           bobber; the bite: a splash sound, bubbles and wake burst, the bobber is pulled under
//   reel    during a bite: one roll on the fishing table at the hook (it flies to you), 1-6 XP as orbs, rod -1;
//           with a mob or item hooked: pulled toward you by 0.1 x the gap, rod -5 (mob) / -3 (item); hook lying on
//           a block: rod -2; nothing: free. The line breaks (the hook is gone, free) beyond 32 blocks, when the rod
//           leaves your hands or you change worlds; a hook lying on a block is gone after 1200 ticks
//   loot    fish 85 (q -1) / junk 10 (q -2) / treasure 5 (q +2): weight = floor(max(w + q x luck, 0)), luck = Luck of
//           the Sea level + the Luck effect level. Treasure only from open water: a 5x5 area, from the layer below
//           the hook up 3 layers, all water source below and all air or lily pads above (calculateOpenWater)
// Kept extras (they do not change the feel): one-of-a-kind treasure (src/magic/identity.js, the world rule for
// unique loot), Unbreaking through player.damageHeld, the 'fish' event (advancements, the catch sound), fish buckets.
// Node-safe: the Bobber is plain data and reports what it did in bobber.fx; meshes, particles and sounds only when the
// game has them. Enchant keys read from the rod: ench.lurecall (Lure), ench.deepluck (Luck of the Sea).
import { ITEMS, BLOCKS, BY_NAME as B } from './blocks.js';
import { system, HOOKS } from './registry.js';
import { enchantAtLevel, fishXp } from './enchant.js';
import { spawnXp } from './xporbs.js';
import { stampIdentity } from './magic/identity.js';
import { code as potionCode } from './brewing.js';
import { rainingAt, climateAt } from './weather.js';

// ---------- the classic numbers ----------
export const FISH = {
  lured: [100, 600], lurePerLevel: 100, approach: [20, 80], nibble: [20, 40],
  gravity: 0.03, drag: 0.92, surface: 8 / 9, maxDist: 32, groundLife: 1200,
  rainChance: 0.25, roofChance: 0.5, wear: { fish: 1, ground: 2, item: 3, mob: 5 },
};
const nextInt = (r, a, b) => a + Math.floor(r() * (b - a + 1));   // Mth.nextInt: a..b inclusive
const nextFloat = (r, a, b) => a + r() * (b - a);
const gauss = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r());

// ---------- loot (gameplay/fishing) ----------
// category: [weight, quality]; entries by item name (resolved lazily so ids from every package are known).
// Real items where the classic one exists here; ours where it is called something else: Snare Hook (tripwire hook),
// Rotten Food (rotten flesh), Spiral Shell (nautilus shell), Flask of water (water bottle), our four fish.
export const CATEGORY = { fish: [85, -1], junk: [10, -2], treasure: [5, 2] };
export const LOOT = {
  fish: [['silverfin', 60], ['rosefin', 25], ['glassfish', 2], ['spinepuff', 13]],                 // cod, salmon, tropical fish, pufferfish
  junk: [['lily_pad', 17], ['leather_boots', 10, { wear: 0.9 }], ['leather', 10], ['bone', 10], ['potion', 10, { potion: 'water' }],
    ['string', 5], ['fishing_rod', 2, { wear: 0.9 }], ['bowl', 10], ['stick', 5], ['ink_sac', 1, { n: 10 }], ['snare_hook', 10],
    ['rotten_food', 10], ['bamboo', 10, { jungle: true }]],
  treasure: [['bow', 1, { ench: true, wear: 0.25 }], ['enchanted_book', 1, { ench: true }], ['fishing_rod', 1, { ench: true, wear: 0.25 }],
    ['name_tag', 1], ['spiral_shell', 1], ['saddle', 1]],
};
// category weights for a luck level; treasure only from open water
export function categoryWeights(luck = 0, openWater = true) {
  const o = {};
  for (const [k, [w, q]] of Object.entries(CATEGORY)) o[k] = Math.max(Math.floor(w + q * luck), 0);
  if (!openWater) o.treasure = 0;
  return o;
}
// the same in percent
export function categoryOdds(luck = 0, openWater = true) {
  const w = categoryWeights(luck, openWater), t = w.fish + w.junk + w.treasure || 1;
  return { fish: w.fish / t * 100, junk: w.junk / t * 100, treasure: w.treasure / t * 100 };
}
function pickW(list, rng, jungle) {
  const ok = list.filter(e => B[e[0]] !== undefined && (!e[2]?.jungle || jungle));
  let t = 0; for (const e of ok) t += e[1];
  let x = rng() * t; for (const e of ok) { x -= e[1]; if (x < 0) return e; }
  return ok[ok.length - 1];
}
// set_damage: durability left is uniform in [0, max] of the full (classic loot function)
function wornDmg(id, max, rng) { const D = ITEMS[id]?.durability; if (!D) return undefined; return Math.min(D - 1, Math.max(0, Math.floor((1 - rng() * max) * D))); }
// one catch: { cat, id, n, extra }. opts: openWater (default true), jungle (bamboo can bite)
export function rollCatch(rng = Math.random, luck = 0, { openWater = true, jungle = false } = {}) {
  const w = categoryWeights(luck, openWater), r = rng() * (w.fish + w.junk + w.treasure);
  const cat = r < w.fish ? 'fish' : r < w.fish + w.junk ? 'junk' : 'treasure';
  const e = pickW(LOOT[cat], rng, jungle), id = B[e[0]], o = e[2] || {};
  let extra;
  if (o.ench) { const en = enchantAtLevel(id, 30, rng, true); if (en) extra = { ench: en }; }   // level 30, treasure kinds allowed
  if (o.wear) { const d = wornDmg(id, o.wear, rng); if (d !== undefined) extra = { ...(extra || {}), dmg: d }; }
  if (o.potion) extra = { ...(extra || {}), dmg: potionCode(o.potion) };
  if (cat === 'treasure' && (ITEMS[id]?.maxStack || 64) <= 1) { const st = stampIdentity({ id, n: 1, ...(extra || {}) }, Math.floor(rng() * 4294967296) >>> 0, { place: 'at the bottom of the water', origin: 'sea' }); extra = { ...(extra || {}), ess: st.ess, ...(st.dmg ? { dmg: st.dmg } : {}) }; }   // treasure from the deep water is one of a kind (src/magic/identity.js)
  return { cat, id, n: o.n || 1, extra };
}
// lured ticks before the fish starts its approach (100-600, -100 per Lure level; <= 0: it comes at once)
export const biteDelay = (rng = Math.random, lure = 0) => nextInt(rng, FISH.lured[0], FISH.lured[1]) - (lure | 0) * FISH.lurePerLevel;

// ---------- blocks ----------
const defOf = id => (id > 0 ? BLOCKS[id] : null);
export const isWater = id => id === B.water || (id > 0 && !!BLOCKS[id] && (BLOCKS[id].fluid === 'water' || BLOCKS[id].water === true || BLOCKS[id].aquatic === true || (BLOCKS[id].liquid && BLOCKS[id].name.startsWith('water'))));
const isLava = id => id > 0 && BLOCKS[id]?.fluid === 'lava';
const solid = id => { const d = defOf(id); return !!d && d.solid !== false && !d.liquid && !isWater(id); };
// the fluid height of a water cell (classic getHeight: (8 - level) / 9, a full 1 with water above)
function waterHeight(w, x, y, z) {
  const id = w.get(x, y, z); if (!isWater(id)) return 0;
  if (isWater(w.get(x, y + 1, z))) return 1;
  const m = /^water_flow_(\d)$/.exec(BLOCKS[id]?.name || '');
  return m ? (8 - +m[1]) / 9 : FISH.surface;
}
// open water (classic calculateOpenWater): layers y-1..y+2 of the 5x5 round the hook; each layer is all water
// sources (inside) or all air / lily pads (above); inside layers first, then above layers, nothing else
const SRC = id => id === B.water || (id > 0 && BLOCKS[id]?.aquatic === true && !/lily/.test(BLOCKS[id].name));
const AIRISH = id => id === 0 || (id > 0 && BLOCKS[id]?.name === 'lily_pad');
export function openWaterAt(w, x, y, z) {
  let t = 'invalid';
  for (let i = -1; i <= 2; i++) {
    let lt = null;
    for (let dx = -2; dx <= 2 && lt !== 'invalid'; dx++) for (let dz = -2; dz <= 2; dz++) {
      const id = w.get(x + dx, y + i, z + dz), bt = AIRISH(id) ? 'above' : SRC(id) ? 'inside' : 'invalid';
      if (lt === null) lt = bt; else if (lt !== bt) { lt = 'invalid'; break; }
    }
    if (lt === 'invalid') return false;
    if (lt === 'above' && t === 'invalid') return false;
    if (lt === 'inside' && t === 'above') return false;
    t = lt;
  }
  return true;
}
// open sky over a cell: world.skyExposed in the game; anything above blocks it otherwise
function seesSkyDefault(w, x, y, z) {
  if (w.skyExposed) return w.skyExposed(x, y, z);
  for (let k = y + 1; k < y + 64; k++) if (w.get(x, k, z) > 0) return false;
  return true;
}

// ---------- the hook ----------
// state: 'fly' (in the air) | 'ground' (lying on a block) | 'float' (bobbing, waiting) | 'bite' (the reel window) |
// 'hooked' (stuck in a mob or item) | 'gone'. phase while in water: 'wait' (lured) | 'approach' | 'bite'.
// fx: what this tick showed, for the game to draw and play: land, splash (lure-phase), wake, bubble, bite.
export class Bobber {
  constructor(x, y, z, vx, vy, vz, { lure = 0, luck = 0, rng = Math.random } = {}) {
    this.pos = { x, y, z }; this.prev = { x, y, z }; this.vel = { x: vx, y: vy, z: vz };
    this.state = 'fly'; this.lure = lure | 0; this.luck = luck; this.rng = rng;
    this.lured = 0; this.approach = 0; this.nibble = 0; this.fishAngle = 0; this.openWater = true; this.outOfWater = 0;
    this.life = 0; this.age = 0; this.bites = 0; this.onGround = false; this.hookedIn = null; this.fx = [];
  }
  get phase() { return this.nibble > 0 ? 'bite' : this.approach > 0 ? 'approach' : 'wait'; }
  get biting() { return this.nibble > 0; }
  // the ticks until the next bite when nothing speeds it or slows it (lured + approach), for tests and tools
  get wait() { return Math.max(0, this.lured) + this.approach; }
  // world: get(x, y, z) (+ skyExposed). env: raining(x, y, z), seesSky(x, y, z), targets: [{ pos, w, h, vel }]
  step(world, env = {}) {
    this.age++; this.fx.length = 0;
    const p = this.pos, v = this.vel, R = this.rng; this.prev.x = p.x; this.prev.y = p.y; this.prev.z = p.z;
    if (this.state === 'gone') return this.state;
    if (this.onGround) { if (++this.life >= FISH.groundLife) return (this.state = 'gone'); } else this.life = 0;
    const bx = Math.floor(p.x), by = Math.floor(p.y), bz = Math.floor(p.z);
    if (isLava(world.get(bx, by, bz))) { this.fx.push({ k: 'burn', x: p.x, y: p.y, z: p.z }); return (this.state = 'gone'); }
    const f = waterHeight(world, bx, by, bz), wet = f > 0;
    if (this.state === 'hooked') {
      const e = this.hookedIn;
      if (!e || e.dead || e.removed || e.health <= 0 || (e.n !== undefined && e.n <= 0)) { this.hookedIn = null; this.state = 'fly'; }
      else { p.x = e.pos.x; p.y = e.pos.y + (e.h || 0.25) * 0.8; p.z = e.pos.z; return this.state; }
    }
    if (this.state === 'fly' || this.state === 'ground') {
      if (wet) { v.x *= 0.3; v.y *= 0.2; v.z *= 0.3; this.state = 'float'; this.onGround = false; this.fx.push({ k: 'land', x: p.x, y: by + f, z: p.z, speed: Math.hypot(v.x, v.y, v.z) }); return this.state; }
    } else {   // bobbing
      let d = p.y + v.y - by - f; if (Math.abs(d) < 0.01) d += Math.sign(d) * 0.1;
      v.x *= 0.9; v.y -= d * R() * 0.2; v.z *= 0.9;
      if (this.nibble <= 0 && this.approach <= 0) this.openWater = true;
      else this.openWater = this.openWater && this.outOfWater < 10 && openWaterAt(world, bx, by, bz);
      if (wet) {
        this.outOfWater = Math.max(0, this.outOfWater - 1);
        if (this.nibble > 0) v.y += -0.1 * R() * R();
        this.catching(world, env, bx, by, bz);
      } else this.outOfWater = Math.min(10, this.outOfWater + 1);
    }
    if (!wet) v.y -= FISH.gravity;
    const hit = this.move(world, env);
    if (hit) { this.hookedIn = hit; this.state = 'hooked'; v.x = v.y = v.z = 0; return this.state; }
    if ((this.state === 'fly' || this.state === 'ground') && (this.onGround || this.hcol)) { v.x = v.y = v.z = 0; }
    v.x *= FISH.drag; v.y *= FISH.drag; v.z *= FISH.drag;
    if (this.state === 'fly' && this.onGround) this.state = 'ground';
    else if (this.state === 'ground' && !this.onGround) this.state = 'fly';
    else if ((this.state === 'float' || this.state === 'bite') && !wet && this.onGround) { this.state = 'ground'; this.nibble = this.approach = this.lured = 0; }
    else if (this.state === 'float' || this.state === 'bite') this.state = this.nibble > 0 ? 'bite' : 'float';
    return this.state;
  }
  // a point hook with block collision, in sub-steps of at most 0.4 (no tunnelling); hooks the first target touched while flying
  move(world, env) {
    const p = this.pos, v = this.vel, n = Math.max(1, Math.ceil(Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) / 0.4));
    const at = (x, y, z) => world.get(Math.floor(x), Math.floor(y), Math.floor(z));
    this.onGround = false; this.hcol = false;
    for (let i = 0; i < n; i++) {
      const ny = p.y + v.y / n;
      if (solid(at(p.x, ny, p.z))) { if (v.y < 0) { p.y = Math.floor(ny) + 1; this.onGround = true; } v.y = 0; } else p.y = ny;
      const nx = p.x + v.x / n; if (solid(at(nx, p.y + 0.05, p.z))) { this.hcol = true; v.x = 0; } else p.x = nx;
      const nz = p.z + v.z / n; if (solid(at(p.x, p.y + 0.05, nz))) { this.hcol = true; v.z = 0; } else p.z = nz;
      if (this.state === 'fly' && env.targets) for (const e of env.targets) {
        if (!e?.pos || e.dead) continue;
        const hw = (e.w || 0.25) / 2 + 0.125, h = e.h || 0.25;
        if (Math.abs(p.x - e.pos.x) < hw && Math.abs(p.z - e.pos.z) < hw && p.y + 0.25 > e.pos.y && p.y < e.pos.y + h) return e;
      }
      if (this.onGround && v.x === 0 && v.z === 0) break;
    }
    return null;
  }
  // classic catchingFish: the lure wait, the approach with its wake, the bite
  catching(world, env, bx, by, bz) {
    const R = this.rng, p = this.pos, ay = by + 1;
    let i = 1;
    if (R() < FISH.rainChance && env.raining?.(bx, ay, bz)) i++;
    if (R() < FISH.roofChance && !(env.seesSky ? env.seesSky(bx, ay, bz) : seesSkyDefault(world, bx, ay, bz))) i--;
    if (this.nibble > 0) { if (--this.nibble <= 0) { this.lured = 0; this.approach = 0; } return; }
    if (this.approach > 0) {
      this.approach -= i;
      if (this.approach > 0) {
        this.fishAngle += (R() - R()) * 9.188;   // triangle(0, 9.188)
        const a = this.fishAngle * Math.PI / 180, s = Math.sin(a), c = Math.cos(a);
        const x = p.x + s * this.approach * 0.1, y = Math.floor(p.y) + 1, z = p.z + c * this.approach * 0.1;
        if (isWater(world.get(Math.floor(x), y - 1, Math.floor(z)))) {
          if (R() < 0.15) this.fx.push({ k: 'bubble', x, y: y - 0.1, z, vx: s, vy: 0.1, vz: c });
          const fs = s * 0.04, fc = c * 0.04;
          this.fx.push({ k: 'wake', x, y, z, vx: fc, vy: 0.01, vz: -fs }, { k: 'wake', x, y, z, vx: -fc, vy: 0.01, vz: fs });
        }
      } else {
        this.nibble = nextInt(R, FISH.nibble[0], FISH.nibble[1]); this.bites++;
        this.fx.push({ k: 'bite', x: p.x, y: p.y + 0.5, z: p.z, pitch: 1 + (R() - R()) * 0.4 });
      }
      return;
    }
    if (this.lured > 0) {
      this.lured -= i;
      let ch = 0.15;
      if (this.lured < 20) ch += (20 - this.lured) * 0.05; else if (this.lured < 40) ch += (40 - this.lured) * 0.02; else if (this.lured < 60) ch += (60 - this.lured) * 0.01;
      if (R() < ch) {
        const a = nextFloat(R, 0, 360) * Math.PI / 180, d = nextFloat(R, 25, 60);
        const x = p.x + Math.sin(a) * d * 0.1, y = Math.floor(p.y) + 1, z = p.z + Math.cos(a) * d * 0.1;
        if (isWater(world.get(Math.floor(x), y - 1, Math.floor(z)))) this.fx.push({ k: 'splash', x, y, z, n: 2 + Math.floor(R() * 2) });
      }
      if (this.lured <= 0) { this.fishAngle = nextFloat(R, 0, 360); this.approach = nextInt(R, FISH.approach[0], FISH.approach[1]); }
      return;
    }
    this.lured = biteDelay(R, this.lure);
    if (this.lured <= 0) { this.fishAngle = nextFloat(R, 0, 360); this.approach = nextInt(R, FISH.approach[0], FISH.approach[1]); }
  }
  // reel in: { wear, catch, pulled } (classic retrieve). owner: { x, y, z } feet of the one reeling
  retrieve(owner, { jungle = false } = {}) {
    let wear = 0, got = null, pulled = null;
    if (this.hookedIn) {
      const e = this.hookedIn; pulled = e;
      const dx = (owner.x - e.pos.x) * 0.1, dy = (owner.y - e.pos.y) * 0.1, dz = (owner.z - e.pos.z) * 0.1;
      if (e.vel) { e.vel.x += dx; e.vel.y += dy; e.vel.z += dz; }
      wear = e.n !== undefined && e.def === undefined ? FISH.wear.item : FISH.wear.mob;
    } else if (this.nibble > 0) {
      got = rollCatch(this.rng, this.luck, { openWater: this.openWater, jungle });
      wear = FISH.wear.fish;
    }
    if (this.onGround) wear = FISH.wear.ground;
    this.state = 'gone';
    return { wear, catch: got, pulled };
  }
}
// the classic throw from the eye: dir is the look vector, yaw the player's heading (for straight up / down)
export function throwFrom(eye, dir, yaw = 0, rng = Math.random) {
  const h = Math.hypot(dir.x, dir.z);
  const hx = h > 1e-4 ? dir.x / h : -Math.sin(yaw), hz = h > 1e-4 ? dir.z / h : -Math.cos(yaw);
  const ty = Math.max(-5, Math.min(5, h > 1e-4 ? dir.y / h : Math.sign(dir.y) * 5));
  const len = Math.hypot(1, ty), k = 0.6 / len + 0.5 + gauss(rng) * 0.0045;
  return { x: eye.x + hx * 0.3, y: eye.y, z: eye.z + hz * 0.3, vx: hx * k, vy: ty * k, vz: hz * k };
}

// ---------- in-game rod ----------
let bob = null;
const isRod = s => !!s && s.id === B.fishing_rod;
function aim(game) {
  if (game.THREE && game.camera) return new game.THREE.Vector3(0, 0, -1).applyQuaternion(game.camera.quaternion);
  const p = game.player, c = Math.cos(p.pitch || 0); return { x: -Math.sin(p.yaw || 0) * c, y: Math.sin(p.pitch || 0), z: -Math.cos(p.yaw || 0) * c };
}
const LINE_SEG = 16;
function makeMesh(game) {
  const T = game.THREE; if (!T || !game.scene) return null;
  const g = new T.Group();
  const top = new T.Mesh(new T.SphereGeometry(0.065, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), new T.MeshBasicMaterial({ color: 0xc41e1e })); g.add(top);
  const bot = new T.Mesh(new T.SphereGeometry(0.065, 8, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new T.MeshBasicMaterial({ color: 0xeeeeea })); g.add(bot);
  const tip = new T.Mesh(new T.CylinderGeometry(0.008, 0.008, 0.06, 4), new T.MeshBasicMaterial({ color: 0x2a2a2a })); tip.position.y = 0.09; g.add(tip);
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(new Float32Array((LINE_SEG + 1) * 3), 3));
  const line = new T.Line(geo, new T.LineBasicMaterial({ color: 0x1a1a1a }));
  line.frustumCulled = false;
  game.scene.add(g); game.scene.add(line);
  return { g, line };
}
// every geometry and material of the bobber goes with it (performance owner 2026-11-29: only the line's geometry was
// disposed, so each cast left 3 geometries and 4 materials on the GPU and in the renderer's maps)
function dropMesh(game, b) {
  if (!b?.mesh) return;
  game.scene.remove(b.mesh.g); game.scene.remove(b.mesh.line);
  const free = (o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); };
  b.mesh.g.traverse?.(free); free(b.mesh.line);
  b.mesh = null;
}
function discard(game, b) { dropMesh(game, b); if (bob === b) bob = null; if (game.bobber === b) game.bobber = null; }
const jungleAt = (game, x, z) => { try { return /rainforest|bamboo|jungle/.test(climateAt(game, x, z).biome || ''); } catch { return false; } };

export function cast(game, stack) {
  const p = game.player, eye = { x: p.pos.x, y: p.pos.y + (p.eye ?? 1.62), z: p.pos.z };
  const t = throwFrom(eye, aim(game), p.yaw || 0);
  const b = new Bobber(t.x, t.y, t.z, t.vx, t.vy, t.vz, { lure: stack?.ench?.lurecall || stack?.ench?.lure || 0 });
  b.luck = (stack?.ench?.deepluck || stack?.ench?.luck || 0) + (p.fx?.luck?.() || 0); b.dim = game.world.dim;
  try { b.mesh = makeMesh(game); } catch { b.mesh = null; }
  bob = b; game.bobber = b; game.audio?.play?.('whoosh');   // the throw (game.bobber: the live hook, for tools and shots)
  return b;
}
function wearRod(p, n) {
  if (!n) return;
  if (isRod(p.held?.())) return p.damageHeld?.(n);
  const s = p.offhand?.[0]; if (!isRod(s) || p.mode === 'creative') return;
  s.dmg = (s.dmg || 0) + n; if (s.dmg >= (ITEMS[s.id]?.durability || 64)) p.offhand[0] = null;
}
export function reel(game) {
  const b = bob; if (!b) return null;
  const p = game.player;
  const r = b.retrieve(p.pos, { jungle: b.nibble > 0 && jungleAt(game, b.pos.x, b.pos.z) }), got = r.catch;
  if (got && got.id !== undefined) {
    game.entities?.dropItem?.(got.id, got.n, b.pos.x, b.pos.y, b.pos.z, got.extra);
    const dr = game.entities?.drops?.[game.entities.drops.length - 1];
    if (dr?.vel) { const dx = p.pos.x - b.pos.x, dy = p.pos.y - b.pos.y, dz = p.pos.z - b.pos.z, l = Math.hypot(dx, dy, dz); dr.vel.set(dx * 0.1, dy * 0.1 + Math.sqrt(l) * 0.08, dz * 0.1); }
    if (game.scene) spawnXp(game, p.pos.x, p.pos.y + 0.5, p.pos.z + 0.5, fishXp()); else p.addXp?.(fishXp());
    game.events?.emit?.('fish', got.id, got.cat);
  }
  wearRod(p, r.wear);
  discard(game, b);
  game.audio?.play?.('whoosh');   // the retrieve
  return got;
}
export const activeBobber = () => bob;

// what the bobber showed this tick -> particles and sounds (src/particles.js named emitters and emit())
const SPR_DUST = 7;   // particles.js SPR.DUST (kept as a number: this module stays node-safe)
function showFx(game, b) {
  const ps = game.particles, A = game.audio;
  for (const f of b.fx) {
    if (f.k === 'wake') ps?.emit?.({ x: f.x, y: f.y + 0.02, z: f.z, litY: f.y + 0.5, vx: f.vx, vy: 0, vz: f.vz, c: 0xe8f0f8, life: 8 / (Math.random() * 0.8 + 0.2) / 20, size: 0.08, spr: SPR_DUST, grav: 0, drag: 0.4 });
    else if (f.k === 'bubble') ps?.bubble?.(f.x, f.y, f.z, 0.03, 0.5);
    else if (f.k === 'splash') { for (let i = 0; i < f.n; i++) ps?.waterPip?.(f.x + (Math.random() - 0.5) * 0.2, f.y - 0.12, f.z + (Math.random() - 0.5) * 0.2); }
    else if (f.k === 'land') { ps?.waterSplash?.(f.x, f.y - 0.12, f.z, Math.min(0.4, 0.1 + f.speed), null, { r: 0.12 }); A?.sfx?.('splash', { pos: { x: f.x, y: f.y, z: f.z }, size: 0.3 }); }
    else if (f.k === 'bite') {
      A?.sfx?.('splash', { pos: { x: f.x, y: f.y, z: f.z }, size: 0.5 });
      for (let i = 0; i < 6; i++) {
        const x = f.x + (Math.random() - 0.5) * 0.5, z = f.z + (Math.random() - 0.5) * 0.5;
        ps?.bubble?.(x, f.y - 0.6, z, 0.05, 0.4);
        ps?.emit?.({ x, y: f.y - 0.38, z, litY: f.y, vx: (Math.random() - 0.5) * 0.2, vy: 0, vz: (Math.random() - 0.5) * 0.2, c: 0xe8f0f8, life: 0.6, size: 0.06, spr: SPR_DUST, grav: 0, drag: 3 });
      }
      ps?.splash?.(f.x, f.y - 0.38, f.z, 6, 0.08);
    } else if (f.k === 'burn') { ps?.smoke?.(f.x, f.y, f.z, 0.4); A?.play?.('fizz'); }
  }
}
// the rod tip: in front of the eye, low right (first person)
function rodTip(game, out) {
  const T = game.THREE, cam = game.camera, p = game.player;
  if (T && cam) {
    const f = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), r = new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), u = new T.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    out.x = cam.position.x + f.x * 0.7 + r.x * 0.32 + u.x * 0.05; out.y = cam.position.y + f.y * 0.7 + r.y * 0.32 + u.y * 0.05; out.z = cam.position.z + f.z * 0.7 + r.z * 0.32 + u.z * 0.05;
  } else { const s = Math.sin(p.yaw || 0), c = Math.cos(p.yaw || 0); out.x = p.pos.x - s * 0.6 - c * 0.35; out.y = p.pos.y + 1.9; out.z = p.pos.z - c * 0.6 + s * 0.35; }
  return out;
}
const TIP = { x: 0, y: 0, z: 0 };
// per frame: the bobber between ticks, the line sagging from the rod tip (classic: y follows (f^2 + f) / 2)
function renderBobber(game, dt, alpha = 1) {
  const b = bob; if (!b?.mesh) return;
  const a = Math.max(0, Math.min(1, alpha)), x = b.prev.x + (b.pos.x - b.prev.x) * a, y = b.prev.y + (b.pos.y - b.prev.y) * a + 0.02, z = b.prev.z + (b.pos.z - b.prev.z) * a;
  b.mesh.g.position.set(x, y, z);
  const t = rodTip(game, TIP), dx = x - t.x, dy = y + 0.12 - t.y, dz = z - t.z, P = b.mesh.line.geometry.attributes.position;
  for (let i = 0; i <= LINE_SEG; i++) { const f = i / LINE_SEG; P.setXYZ(i, t.x + dx * f, t.y + dy * (f * f + f) * 0.5, t.z + dz * f); }
  P.needsUpdate = true;
}

// fish bucket: empties water with the fish into the targeted spot
function emptyFishBucket(game, hit, stack) {
  if (!hit) return;
  const d = ITEMS[stack.id], w = game.world, x = hit.x + hit.n[0], y = hit.y + hit.n[1], z = hit.z + hit.n[2];
  const cur = w.get(x, y, z); if (cur < 0 || (cur !== 0 && !isWater(cur) && !BLOCKS[cur]?.replaceable)) return;
  if (w.dim === 1) { game.audio?.play?.('fuse'); }
  else { w.set(x, y, z, B.water); game.entities?.spawn?.(d.fishMob, x + 0.5, y + 0.3, z + 0.5); }
  const p = game.player;
  if (p.mode !== 'creative') { p.consumeHeld?.(); p.give?.(B.bucket, 1); }
  game.audio?.play?.('splash');
}

let installed = false;
export function install() {
  if (installed) return; installed = true;
  ITEMS[B.fishing_rod].onUse = ({ game, stack }) => { if (bob) reel(game); else cast(game, stack); };
  for (const d of Object.values(ITEMS)) if (d?.fishMob) d.onUse = ({ game, hit, stack }) => emptyFishBucket(game, hit, stack);
  HOOKS.render.push(renderBobber);
}
export const fishingSystem = system({
  name: 'wp3.fishing',
  tick(game) {
    const b = bob; if (!b) return;
    const p = game.player;
    const dist = Math.hypot(b.pos.x - p.pos.x, b.pos.y - p.pos.y, b.pos.z - p.pos.z);
    // the line breaks: rod out of both hands, another world, more than 32 blocks
    if (p.dead || !(isRod(p.held?.()) || isRod(p.offhand?.[0])) || b.dim !== game.world.dim || dist > FISH.maxDist) { discard(game, b); return; }
    const E = game.entities, env = {
      raining: (x, y, z) => rainingAt(game, x, y, z),
      seesSky: game.world.skyExposed ? (x, y, z) => game.world.skyExposed(x, y, z) : undefined,
      targets: b.state === 'fly' && E ? [...(E.list || []), ...(E.drops || [])] : null,
    };
    b.step(game.world, env);
    showFx(game, b);
    if (b.state === 'gone') discard(game, b);
  },
});
