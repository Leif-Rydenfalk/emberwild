// WP3 fishing: the rod, a bobber with bite timing (5-30 s, shortened by lure), loot tables (fish 85%,
// junk 10%, treasure 5%, shifted by luck), fish buckets. Node-safe: the bobber is plain data; its mesh is
// made through game.THREE only when the game has one. Enchant keys read from the rod: ench.lure, ench.luck
// (WP4 names the enchantments; these are the stack keys this module reads).
import { ITEMS, BLOCKS, BY_NAME as B } from './blocks.js';
import { system } from './registry.js';
import { enchantAtLevel, fishXp } from './enchant.js';
import { spawnXp } from './xporbs.js';
import { stampIdentity } from './magic/identity.js';

// weighted entries by item name (resolved lazily so ids from every package are known)
export const LOOT = {
  fish: [['silverfin', 60], ['rosefin', 25], ['glassfish', 2], ['spinepuff', 13]],
  junk: [['bowl', 10], ['leather', 10], ['bone', 10], ['stick', 5], ['string', 5], ['wheat_seeds', 5], ['potsherd', 3], ['kelp', 10], ['bramble_berries', 5]],
  treasure: [['bow', 1, { ench: true }], ['enchanted_book', 1, { ench: true }], ['fishing_rod', 1, { ench: true }], ['name_tag', 1], ['spiral_shell', 1], ['tide_scale', 1]],
};
// category odds in percent for a luck level (the genre's luck table: junk 10/8.1/6.1/4.2, treasure 5/7.1/9.2/11.3)
export function categoryOdds(luck = 0) {
  const L = Math.max(0, luck | 0);
  const junk = Math.max(0, 10 - 1.95 * L), treasure = 5 + 2.1 * L;
  return { fish: 100 - junk - treasure, junk, treasure };
}
function pickW(list, rng) {
  const ok = list.filter(e => B[e[0]] !== undefined);
  let t = 0; for (const e of ok) t += e[1];
  let x = rng() * t; for (const e of ok) { x -= e[1]; if (x <= 0) return e; }
  return ok[ok.length - 1];
}
// one catch: { cat, id, n, extra }
export function rollCatch(rng = Math.random, luck = 0) {
  const o = categoryOdds(luck), r = rng() * 100;
  const cat = r < o.treasure ? 'treasure' : r < o.treasure + o.junk ? 'junk' : 'fish';
  const e = pickW(LOOT[cat], rng);
  let extra = e[2]?.ench ? { ench: treasureEnch(e[0], rng) } : undefined;
  if (cat === 'treasure' && (ITEMS[B[e[0]]]?.maxStack || 64) <= 1) { const st = stampIdentity({ id: B[e[0]], n: 1, ...(extra || {}) }, Math.floor(rng() * 4294967296) >>> 0, { place: 'at the bottom of the water', origin: 'sea' }); extra = { ...(extra || {}), ess: st.ess, ...(st.dmg ? { dmg: st.dmg } : {}) }; }   // treasure from the deep water is one of a kind (src/magic/identity.js)
  return { cat, id: B[e[0]], n: 1, extra };
}
// treasure gear and books come enchanted at level 30, treasure enchantments allowed (classic)
function treasureEnch(name, rng) { return B[name] !== undefined ? enchantAtLevel(B[name], 30, rng, true) : undefined; }
// ticks until a bite: 5-30 s at 20 ticks/s, minus 5 s per lure level
export const biteDelay = (rng = Math.random, lure = 0) => Math.max(20, 100 + Math.floor(rng() * 501) - (lure | 0) * 100);

const isWater = id => id === B.water || (id > 0 && !!BLOCKS[id] && (BLOCKS[id].water === true || (BLOCKS[id].liquid && BLOCKS[id].name.startsWith('water'))));
// bobber: 'fly' -> 'float' (waiting) -> 'bite' (20-40 ticks to reel) -> back to 'float'; 'ground' on land
export class Bobber {
  constructor(x, y, z, vx, vy, vz, { lure = 0, rng = Math.random } = {}) {
    this.pos = { x, y, z }; this.vel = { x: vx, y: vy, z: vz }; this.state = 'fly'; this.wait = 0; this.biteT = 0; this.lure = lure; this.rng = rng; this.age = 0; this.bites = 0;
  }
  step(world) {
    this.age++;
    const p = this.pos, v = this.vel, at = () => world.get(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
    if (this.state === 'fly') {
      v.y -= 0.03; v.x *= 0.92; v.y *= 0.92; v.z *= 0.92;
      p.x += v.x; p.y += v.y; p.z += v.z;
      const b = at();
      if (isWater(b)) { this.state = 'float'; v.x = v.y = v.z = 0; this.wait = biteDelay(this.rng, this.lure); }
      else if (b > 0 && BLOCKS[b]?.solid) { this.state = 'ground'; v.x = v.y = v.z = 0; p.y = Math.floor(p.y) + 1.02; }
      return this.state;
    }
    if (this.state === 'ground') return this.state;
    // float at the surface of the water column
    if (isWater(world.get(Math.floor(p.x), Math.floor(p.y + 0.5), Math.floor(p.z)))) p.y += 0.05;
    else if (!isWater(at())) { p.y -= 0.05; if (!isWater(world.get(Math.floor(p.x), Math.floor(p.y - 1), Math.floor(p.z))) && !isWater(at())) { this.state = 'ground'; return this.state; } }
    if (this.state === 'float') { if (--this.wait <= 0) { this.state = 'bite'; this.biteT = 20 + Math.floor(this.rng() * 21); this.bites++; } }
    else if (this.state === 'bite') { if (--this.biteT <= 0) { this.state = 'float'; this.wait = biteDelay(this.rng, this.lure); } }
    return this.state;
  }
}

// ---------- in-game rod ----------
let bob = null;
function aim(game) {
  if (game.THREE && game.camera) { const v = new game.THREE.Vector3(0, 0, -1).applyQuaternion(game.camera.quaternion); return v; }
  const p = game.player, c = Math.cos(p.pitch || 0); return { x: -Math.sin(p.yaw) * c, y: Math.sin(p.pitch || 0), z: -Math.cos(p.yaw) * c };
}
function makeMesh(game) {
  const T = game.THREE; if (!T || !game.scene) return null;
  const g = new T.Group();
  const top = new T.Mesh(new T.SphereGeometry(0.07, 6, 4), new T.MeshBasicMaterial({ color: 0xd02020 })); top.position.y = 0.04; g.add(top);
  const bot = new T.Mesh(new T.SphereGeometry(0.07, 6, 4), new T.MeshBasicMaterial({ color: 0xf0f0f0 })); bot.position.y = -0.03; g.add(bot);
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
  const line = new T.Line(geo, new T.LineBasicMaterial({ color: 0x202020 }));
  game.scene.add(g); game.scene.add(line);
  return { g, line };
}
function dropMesh(game, b) { if (b?.mesh) { game.scene.remove(b.mesh.g); game.scene.remove(b.mesh.line); b.mesh.line.geometry.dispose?.(); } }
export function cast(game, stack) {
  const p = game.player, d = aim(game);
  const b = new Bobber(p.pos.x + d.x * 0.4, p.pos.y + 1.5, p.pos.z + d.z * 0.4, d.x * 0.9, d.y * 0.9 + 0.15, d.z * 0.9, { lure: stack?.ench?.lurecall || stack?.ench?.lure || 0 });
  b.luck = (stack?.ench?.deepluck || stack?.ench?.luck || 0) + (p.fx?.luck?.() || 0); b.dim = game.world.dim;
  try { b.mesh = makeMesh(game); } catch { b.mesh = null; }
  bob = b; game.audio?.play?.('bow');
  return b;
}
export function reel(game) {
  const b = bob; if (!b) return null;
  const p = game.player; let got = null;
  if (b.state === 'bite') {
    got = rollCatch(Math.random, b.luck);
    if (got.id !== undefined) {
      game.entities?.dropItem?.(got.id, got.n, b.pos.x, b.pos.y + 0.3, b.pos.z, got.extra);
      const dr = game.entities?.drops?.[game.entities.drops.length - 1];
      if (dr?.vel) { const dx = p.pos.x - b.pos.x, dy = p.pos.y - b.pos.y, dz = p.pos.z - b.pos.z, l = Math.hypot(dx, dy, dz) || 1; dr.vel.set(dx * 0.1, dy * 0.1 + Math.sqrt(l) * 0.08, dz * 0.1); }
      if (game.scene) spawnXp(game, p.pos.x, p.pos.y + 0.5, p.pos.z, fishXp()); else p.addXp?.(fishXp());
      game.events?.emit?.('fish', got.id, got.cat);
    }
    p.damageHeld?.(1);
  } else if (b.state === 'ground') p.damageHeld?.(2);
  dropMesh(game, b); bob = null;
  game.audio?.play?.('splash');
  return got;
}
export const activeBobber = () => bob;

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
}
export const fishingSystem = system({
  name: 'wp3.fishing',
  tick(game) {
    const b = bob; if (!b) return;
    const p = game.player, held = p.held?.();
    if (!held || held.id !== B.fishing_rod || b.dim !== game.world.dim || Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) > 32 || b.age > 20 * 120) { dropMesh(game, b); bob = null; return; }
    const before = b.state, st = b.step(game.world);
    if (st === 'bite' && before !== 'bite') { game.audio?.play?.('splash'); game.particles?.burst?.(b.pos.x, b.pos.y + 0.1, b.pos.z, 0xc0e0ff, 10, 0.12); }
    if (b.mesh) {
      const dip = st === 'bite' ? -0.18 : Math.sin(b.age * 0.15) * 0.03;
      b.mesh.g.position.set(b.pos.x, b.pos.y + dip, b.pos.z);
      const a = b.mesh.line.geometry.attributes.position, s = Math.sin(p.yaw), c = Math.cos(p.yaw);
      a.setXYZ(0, p.pos.x - s * 0.6 - c * 0.35, p.pos.y + 1.9, p.pos.z - c * 0.6 + s * 0.35); a.setXYZ(1, b.pos.x, b.pos.y + dip + 0.05, b.pos.z); a.needsUpdate = true;
      b.mesh.line.geometry.computeBoundingSphere?.();
    }
  },
});
