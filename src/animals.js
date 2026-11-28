// WP3 animals: love mode and breeding (5-minute cooldown), babies that grow up in 20 minutes, breeding
// foods per species, taming (greymaw, hearthcat, dunrunner), shearing with regrowth from grazing, dyeing,
// milking, egg laying and throwing, leads, name tags, persistence of pets, a light spawner for the new
// species, and the AI behaviours registered in registry.AI. Node-safe: entity meshes are touched only
// through optional fields, so tests use plain objects. Mob defs and models live in src/mobs/animals.js.
import { ITEMS, BLOCKS, BY_NAME as B, WOOL_COLORS } from './blocks.js';
import { system, AI } from './registry.js';
import { CROP, applyBoneMeal, poisonName } from './farming.js';
import { addSpawn } from './spawns.js';
import { breedXp } from './enchant.js';
import { spawnXp } from './xporbs.js';
import { TAMING, HORSE } from './balance.js';

export const LOVE_TICKS = 600, BREED_COOLDOWN = 6000, BABY_TICKS = 24000, EGG_MIN = 6000, EGG_MAX = 12000;
const MEATS = ['raw_meat', 'cooked_meat', 'raw_chicken', 'cooked_chicken', 'raw_beef', 'steak', 'raw_rabbit', 'cooked_rabbit'];
const FLOWERS = ['red_flower', 'yellow_flower', 'bluebell', 'meadow_daisy'];
// type -> rules. breed: item names; needsTame: only tamed adults breed; tame: { items, chance } or temper feeding
export const SPECIES = {
  woolback: { breed: ['wheat'], shear: true },
  snoutling: { breed: ['carrot', 'potato', 'beetroot'] },
  cluckling: { breed: ['wheat_seeds', 'beetroot_seeds', 'melon_seeds', 'pumpkin_seeds'], eggs: true },
  lowhorn: { breed: ['wheat'], milk: true },
  craghorn: { breed: ['wheat'], milk: true },
  burrowkit: { breed: ['carrot', 'golden_carrot', 'yellow_flower'] },
  // horse, donkey, mule: classic feeding (heal, temper, foal growth from src/balance.js HORSE.food); tamed only by riding
  dunrunner: { breed: ['golden_carrot', 'golden_apple'], needsTame: true, horse: true },
  longear: { breed: ['golden_carrot', 'golden_apple'], needsTame: true, horse: true },
  muleling: { breed: [], needsTame: true, horse: true, sterile: true },
  packhorn: { breed: ['hay_bale', 'straw_bale'], needsTame: true, horse: true, llama: true },   // llama: tamed by riding, packs, caravans, not steered
  greymaw: { breed: MEATS, needsTame: true, tame: TAMING.greymaw, heal: MEATS, collar: true },
  hearthcat: { breed: ['silverfin', 'rosefin'], needsTame: true, tame: TAMING.hearthcat, collar: true },
  duskfox: { breed: ['bramble_berries'] },
  bloomwing: { breed: FLOWERS },
};
const ids = names => names.map(n => B[n]).filter(x => x !== undefined);
export const HORSES = new Set(Object.keys(SPECIES).filter(k => SPECIES[k].horse));
// other packages listen here (src/pets): tamed(game, e), bred(game, a, b, child, rng), fed(game, e, result), panel(game, e) -> true
export const ANIMAL_HOOKS = { tamed: null, bred: null, fed: null, panel: null, owns: null, inventory: null };   // inventory(game, e) -> true: the horse screen opened (src/pets/panel.js)   // owns(game, e) -> false: someone else's pet
export const breedFoods = type => ids(SPECIES[type]?.breed || []);
export const isBreedFood = (type, id) => breedFoods(type).includes(id);
const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z);
const isBaby = e => (e.age || 0) < 0;
const rand = () => Math.random();

// ---------- feeding, love, babies ----------
// Feed `e` one item `id`. Returns 'grow' | 'heal' | 'tame' | 'tame-fail' | 'temper' | 'love' | null (not eaten).
// `stack` (optional) is the stack the item came from: its essence (a warlord's bone, src/systems/parity/remains.js)
// reaches the pets layer through ANIMAL_HOOKS.fed(game, e, r, stack)
export function feed(game, e, id, rng = rand, stack = null) {
  const r = feed0(game, e, id, rng);
  if (r) ANIMAL_HOOKS.fed?.(game, e, r, stack);
  return r;
}
export const maxHealthOf = e => e.maxHealth || e.def?.health || 10;
export function tame(game, e, owner = 'player') {
  e.tamed = true; e.owner = owner; e.persist = true;
  if (e.type === 'greymaw') { e.maxHealth = TAMING.greymaw.tameHealth; e.health = e.maxHealth; }   // classic: a tamed wolf has 20 health
  ANIMAL_HOOKS.tamed?.(game, e);
  return e;
}
// classic horse feeding: heal, raise the temper (never tames by itself), speed up a foal; golden food breeds a tamed adult
const horseFood = t => (SPECIES[t]?.llama ? HORSE.llama.food : HORSE.food);
export const maxTemperOf = e => (SPECIES[e.type]?.llama ? HORSE.llama.maxTemper : HORSE.maxTemper);
function feedHorse(game, e, name, id) {
  const f = horseFood(e.type)[name]; if (!f) return null;
  const [heal, temper, grow] = f, hurt = e.health < maxHealthOf(e), baby = isBaby(e);
  let used = false;
  if (hurt && heal) { e.health = Math.min(maxHealthOf(e), e.health + heal); used = true; }
  if (baby && grow) { e.age = Math.min(0, e.age + grow); if (e.age === 0) growUp(e); used = true; }
  if (!e.tamed && temper && (e.temper || 0) < maxTemperOf(e)) { e.temper = Math.min(maxTemperOf(e), (e.temper || 0) + temper); used = true; }
  if (e.tamed && !baby && isBreedFood(e.type, id) && !SPECIES[e.type].sterile && !((e.breedCd || 0) > 0 || (e.love || 0) > 0)) { e.love = LOVE_TICKS; return 'love'; }
  return used ? (hurt && heal ? 'heal' : baby ? 'grow' : 'temper') : null;
}
// ridden untamed (once per tick): 1 in 50 it decides; rand(100) < temper tames, else +5 temper and it throws the rider
export function rideTameStep(game, e, rng = rand, owner = 'player') {
  if (e.tamed || !HORSES.has(e.type)) return null;
  if (rng() * HORSE.rideCheck >= 1) return null;
  const max = maxTemperOf(e);
  if ((e.temper || 0) > 0 && Math.floor(rng() * max) < (e.temper || 0)) { tame(game, e, owner); hearts(game, e); game.audio?.play?.('level'); return 'tame'; }
  e.temper = Math.min(max, (e.temper || 0) + HORSE.temperOnBuck);
  game.particles?.burst?.(e.pos.x, e.pos.y + e.h, e.pos.z, 0x6a6a6a, 4, 0.08);
  return 'buck';
}
function feed0(game, e, id, rng) {
  const sp = SPECIES[e.type]; if (!sp || e.dead) return null;
  const name = ITEMS[id]?.name;
  if (sp.tame && !e.tamed && sp.tame.items.includes(name)) {
    if (rng() < sp.tame.chance) { tame(game, e); e.sit = true; return 'tame'; }
    return 'tame-fail';
  }
  if (sp.horse) return feedHorse(game, e, name, id);
  if (sp.heal?.includes(name) && e.tamed && e.health < maxHealthOf(e)) { e.health = Math.min(maxHealthOf(e), e.health + (ITEMS[id].food || 2)); return 'heal'; }
  if (!isBreedFood(e.type, id)) return null;
  if (isBaby(e)) { e.age = Math.min(0, e.age + Math.ceil(-e.age * 0.1)); if (e.age === 0) growUp(e); return 'grow'; }
  if (sp.needsTame && !e.tamed) return null;
  if ((e.breedCd || 0) > 0 || (e.love || 0) > 0) return null;
  e.love = LOVE_TICKS;
  return 'love';
}
// a horse and a donkey make a mule (classic); mules never breed
const MULE_PAIR = new Set(['dunrunner', 'longear']);
export const childType = (a, b) => (a.type === b.type ? a.type : MULE_PAIR.has(a.type) && MULE_PAIR.has(b.type) ? 'muleling' : null);
export function canMate(a, b) {
  return a !== b && !!childType(a, b) && !SPECIES[a.type]?.sterile && !a.dead && !b.dead && a.love > 0 && b.love > 0 && !isBaby(a) && !isBaby(b);
}
export function makeBaby(e) {
  if (isBaby(e)) return e;
  e.age = -BABY_TICKS; e.baseW = e.w; e.baseH = e.h; e.w *= 0.5; e.h *= 0.5;
  e.mesh?.scale?.multiplyScalar?.(0.5);
  return e;
}
export function growUp(e) {
  e.age = 0;
  if (e.baseW) { e.w = e.baseW; e.h = e.baseH; e.mesh?.scale?.multiplyScalar?.(2); }
}
export function breed(game, a, b, rng = rand) {
  if (!canMate(a, b)) return null;
  a.love = b.love = 0; a.breedCd = b.breedCd = BREED_COOLDOWN; a.mate = b.mate = null;
  const x = (a.pos.x + b.pos.x) / 2, y = Math.max(a.pos.y, b.pos.y), z = (a.pos.z + b.pos.z) / 2;
  const c = game.entities.spawn(childType(a, b), x, y, z); if (!c) return null;
  makeBaby(c); c.bred = true; c.persist = true;
  if (a.tamed || b.tamed) { c.tamed = true; c.owner = a.tamed ? a.owner : b.owner; if (c.type === 'greymaw') c.maxHealth = c.health = TAMING.greymaw.tameHealth; }
  ANIMAL_HOOKS.bred?.(game, a, b, c, rng);
  if (SPECIES[a.type]?.shear) { c.wool = rng() < 0.5 ? a.wool : b.wool; if (c.wool) tintWool(c); }
  if (game.scene) spawnXp(game, x, y + 0.5, z, breedXp(rng)); else game.player?.addXp?.(breedXp(rng));   // orbs at the pair
  game.particles?.burst?.(x, y + 0.6, z, 0xff6080, 10);
  return c;
}

// ---------- wool, milk, eggs ----------
export const WOOL_HEX = { white: 0xf4f0f8, red: 0xc03030, orange: 0xe07a20, yellow: 0xe8d030, lime: 0x70c030, green: 0x4a7a20, cyan: 0x30a0b0, light_blue: 0x6aa8e0, blue: 0x3040b0, purple: 0x8040b0, magenta: 0xc050c0, pink: 0xf0a0c0, brown: 0x7a4a2a, gray: 0x5a5a5a, light_gray: 0xa0a0a0, black: 0x2a2a2a };
function tintBody(e, hexv) {
  const body = e.model?.root?.children?.[0]; if (!body?.material) return;
  for (const m of [].concat(body.material)) if (m.color) { m.color.setHex(hexv); m.userData && (m.userData.base = m.color.clone()); }
}
function tintWool(e) { tintBody(e, e.sheared ? 0xd8c0a8 : WOOL_HEX[e.wool || 'white'] ?? 0xf4f0f8); }
function tintCollar(e) {
  const m = e.model; if (!m?.head || !e.mesh) return;
  const hexv = WOOL_HEX[e.collar || 'red'] ?? 0xc03030, c = m.collar;
  if (c?.material?.color) c.material.color.setHex(hexv);
}
export function woolBlock(color) { return B[(color || 'white') + '_wool'] ?? B.white_wool; }
export function shear(game, e, rng = rand) {
  if (!SPECIES[e.type]?.shear || e.sheared || isBaby(e) || e.dead) return 0;
  const n = 1 + Math.floor(rng() * 3) + (rng() < (e.pet?.yield || 0) ? 1 : 0);   // e.pet.yield: a well-bred sheep (src/pets, <= 0.1)
  e.sheared = true; tintWool(e);
  game.entities?.dropItem?.(woolBlock(e.wool), n, e.pos.x, e.pos.y + 1, e.pos.z);
  return n;
}
export function dye(e, color) {
  if (SPECIES[e.type]?.collar) { if (!e.tamed || !color || e.collar === color) return false; e.collar = color; tintCollar(e); return true; }   // classic: dye a tamed pet's collar
  if (!SPECIES[e.type]?.shear || !color || e.wool === color) return false;
  e.wool = color; tintWool(e); return true;
}
// grazing: a sheared adult eats the grass under it (grass -> dirt) about once per 1000 ticks and regrows
export function graze(game, e, rng = rand) {
  if (!e.sheared || e.dead) return false;
  if (rng() > (isBaby(e) ? 1 / 50 : 1 / 1000)) return false;
  const w = game.world, x = Math.floor(e.pos.x), y = Math.floor(e.pos.y - 0.5), z = Math.floor(e.pos.z);
  if (w.get(x, y + 1, z) === B.tall_grass) w.set(x, y + 1, z, 0);
  else if (w.get(x, y, z) === B.grass) w.set(x, y, z, B.dirt);
  else return false;
  e.sheared = false; tintWool(e);
  if (isBaby(e)) e.age = Math.min(0, e.age + 1200);
  return true;
}
export const nextEggDelay = (rng = rand) => EGG_MIN + Math.floor(rng() * (EGG_MAX - EGG_MIN + 1));
// egg throw: 1/8 hatches, and 1/32 of those hatches four
export function hatchCount(rng = rand) { if (rng() >= 1 / 8) return 0; return rng() < 1 / 32 ? 4 : 1; }

// ---------- per-tick animal bookkeeping ----------
export function tickAnimal(game, e, list, rng = rand) {
  const sp = SPECIES[e.type]; if (!sp || e.dead) return;
  if (e.breedCd > 0) e.breedCd--;
  if (e.age < 0 && ++e.age >= 0) growUp(e);
  if (e.love > 0) {
    e.love--;
    if (!e.mate || !canMate(e, e.mate)) { e.mate = null; for (const o of list) if (canMate(e, o) && dist(e, o) < 8) { e.mate = o; o.mate = e; break; } }
    if (e.mate) {
      const d = dist(e, e.mate);
      if (d < 1.6) breed(game, e, e.mate, rng);
      else if (e.vel && !e.def?.fly) { e.vel.x += (e.mate.pos.x - e.pos.x) / d * 0.02; e.vel.z += (e.mate.pos.z - e.pos.z) / d * 0.02; }
    }
    if (rng() < 0.05) game.particles?.burst?.(e.pos.x, e.pos.y + e.h, e.pos.z, 0xff6080, 2, 0.05);
  }
  if (sp.eggs && !isBaby(e)) {
    if (e.eggT === undefined) e.eggT = nextEggDelay(rng);
    if (--e.eggT <= 0) { e.eggT = Math.round(nextEggDelay(rng) * (1 - (e.pet?.yield || 0))); game.entities?.dropItem?.(B.egg, 1, e.pos.x, e.pos.y + 0.3, e.pos.z); game.audio?.play?.('pop'); }
  }
  if (sp.shear && e.sheared && e.onGround) graze(game, e, rng);
  // tempt: built-in passive AI only follows wheat; follow the other breeding foods too
  const p = game.player;
  if (p && e.vel && e.def?.ai === 'passive' && !e.ai?.flee) {
    const h = p.held?.(); const dd = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
    if (h && h.id !== B.wheat && isBreedFood(e.type, h.id) && dd < 8 && dd > 2) { e.vel.x += (p.pos.x - e.pos.x) / dd * 0.02; e.vel.z += (p.pos.z - e.pos.z) / dd * 0.02; }
  }
  if (e.leash) tickLeash(game, e);
}
export function tickLeash(game, e) {
  const p = game.player, a = e.leash.holder === 'player' ? (p ? { x: p.pos.x, y: p.pos.y, z: p.pos.z } : null) : { x: e.leash.x + 0.5, y: e.leash.y, z: e.leash.z + 0.5 };
  if (!a) return;
  const dx = a.x - e.pos.x, dy = a.y - e.pos.y, dz = a.z - e.pos.z, d = Math.hypot(dx, dy, dz);
  if (d > 10) { e.leash = null; game.entities?.dropItem?.(B.lead, 1, e.pos.x, e.pos.y + 0.5, e.pos.z); return; }
  if (d > 4 && e.vel) { const k = Math.min(0.12, (d - 4) * 0.03); e.vel.x += dx / d * k; e.vel.z += dz / d * k; if (dy > 1 && e.onGround) e.vel.y = 0.42; }
}

// ---------- item uses on animals ----------
function consume(game) { if (game.player?.mode !== 'creative') game.player?.consumeHeld?.(); }
function hearts(game, e, ok = true) { game.particles?.burst?.(e.pos.x, e.pos.y + e.h, e.pos.z, ok ? 0xff6080 : 0x6a6a6a, ok ? 8 : 4, 0.08); }
export function useOnAnimal(game, e, stack) {
  if (!stack || !e) return false;
  const d = ITEMS[stack.id]; if (!d) return false;
  if (d.name === 'shears') { if (shear(game, e)) { game.player?.damageHeld?.(1); game.audio?.play?.('pop'); return true; } return false; }
  if (d.name === 'lead') {
    if (e.leash) { e.leash = null; game.player?.give?.(B.lead, 1); return true; }
    if (e.def?.hostile) return false;
    e.leash = { holder: 'player' }; consume(game); return true;
  }
  if (d.name === 'chest') { if (chestOn(game, e)) { consume(game); return true; } return false; }
  if (d.name === 'name_tag') { if (!stack.name) return false; e.tag = stack.name; e.persist = true; consume(game); return true; }
  if (d.dye) { if (dye(e, d.dye)) { consume(game); return true; } return false; }
  if (d.name === 'bucket') {
    if (SPECIES[e.type]?.milk && !isBaby(e)) { consume(game); game.player?.give?.(B.milk_bucket, 1); game.audio?.play?.('splash'); return true; }
    if (e.def?.fishItem && B[e.type + '_bucket'] !== undefined) { e.dead = 1; game.entities?.remove?.(e); consume(game); game.player?.give?.(B[e.type + '_bucket'], 1); game.audio?.play?.('splash'); return true; }
    return false;
  }
  const r = feed(game, e, stack.id, rand, stack);
  if (!r) return false;
  consume(game); game.audio?.play?.('eat');
  hearts(game, e, r !== 'tame-fail' && r !== 'temper');
  return true;
}
// empty hand on a tamed pet toggles sitting; the mount framework (WP6) can take over dunrunner via def.mount
// sneak with an empty hand: a chested donkey or mule opens its packs, a tamed pet shows what you know of it (src/pets)
export function interact(game, e) {
  const sneak = !!game.player?.sneak;
  if (sneak && e.tamed && HORSES.has(e.type)) { if (ANIMAL_HOOKS.inventory?.(game, e)) return true; if (e.chest) { game.ui?.chestScreen?.(e.chest); return true; } }   // classic: sneak + use opens the horse's inventory
  if (e.tamed && ANIMAL_HOOKS.owns && !ANIMAL_HOOKS.owns(game, e)) return false;   // another player's pet minds only its owner
  if (sneak && e.tamed && ANIMAL_HOOKS.panel?.(game, e)) return true;
  if (e.tamed && (e.type === 'greymaw' || e.type === 'hearthcat')) { e.sit = !e.sit; if (e.vel) { e.vel.x = e.vel.z = 0; } return true; }
  if (HORSES.has(e.type) && !isBaby(e) && !e.rider && game.mount) { game.mount(e); return true; }   // untamed: ride to tame (rideTameStep)
  return false;
}
// a chest on a tamed adult donkey or mule (15 slots) or llama (3 x its strength), saved with it, spilled when it dies
export function chestOn(game, e) {
  if (!e.tamed || e.chest || isBaby(e) || !(e.type === 'longear' || e.type === 'muleling' || e.type === 'packhorn')) return false;
  e.chest = new Array(e.type === 'packhorn' ? 3 * (e.hs?.strength || 1) : HORSE.chestSlots).fill(null); e.persist = true; game.audio?.play?.('equip_leather');
  return true;
}

// ---------- thrown eggs ----------
const eggs = [];
function aimDir(game) {
  if (game.THREE && game.camera) { const v = new game.THREE.Vector3(0, 0, -1).applyQuaternion(game.camera.quaternion); return { x: v.x, y: v.y, z: v.z }; }
  const p = game.player, c = Math.cos(p.pitch || 0);
  return { x: -Math.sin(p.yaw) * c, y: Math.sin(p.pitch || 0), z: -Math.cos(p.yaw) * c };
}
export function throwEgg(game) {
  const p = game.player, d = aimDir(game);
  const o = { pos: { x: p.pos.x + d.x * 0.5, y: p.pos.y + 1.5 + d.y * 0.5, z: p.pos.z + d.z * 0.5 }, vel: { x: d.x * 1.5, y: d.y * 1.5, z: d.z * 1.5 }, age: 0, mesh: null };
  try { o.mesh = game.itemMesh?.(B.egg); if (o.mesh) { o.mesh.scale.setScalar(0.2); game.entities.group.add(o.mesh); } } catch { o.mesh = null; }
  eggs.push(o); consume(game);
  return o;
}
export function tickEggs(game, rng = rand) {
  const w = game.world;
  for (let i = eggs.length - 1; i >= 0; i--) {
    const o = eggs[i]; o.age++;
    const steps = 3; let hit = false;
    for (let s = 0; s < steps && !hit; s++) {
      o.pos.x += o.vel.x / steps; o.pos.y += o.vel.y / steps; o.pos.z += o.vel.z / steps;
      const b = w.get(Math.floor(o.pos.x), Math.floor(o.pos.y), Math.floor(o.pos.z));
      if (b > 0 && BLOCKS[b]?.solid) hit = true;
      for (const e of game.entities?.list || []) if (!e.dead && Math.abs(e.pos.x - o.pos.x) < e.w / 2 + 0.1 && Math.abs(e.pos.z - o.pos.z) < e.w / 2 + 0.1 && o.pos.y > e.pos.y && o.pos.y < e.pos.y + e.h) { hit = true; game.entities.damage?.(e, 0, o.pos, 0.2); break; }
    }
    o.vel.y -= 0.03; o.vel.x *= 0.99; o.vel.y *= 0.99; o.vel.z *= 0.99;
    if (o.mesh) o.mesh.position.set(o.pos.x, o.pos.y, o.pos.z);
    if (hit || o.age > 200) {
      eggs.splice(i, 1);
      if (o.mesh) game.entities.group.remove(o.mesh);
      game.particles?.burst?.(o.pos.x, o.pos.y, o.pos.z, 0xf0e8d0, 8, 0.1);
      if (hit) for (let k = hatchCount(rng); k > 0; k--) { const c = game.entities.spawn?.('cluckling', o.pos.x - o.vel.x, o.pos.y + 0.2, o.pos.z - o.vel.z); if (c) makeBaby(c); }
    }
  }
}

// ---------- AI behaviours (registry.AI) ----------
function wander(e, ai, rng, still = 0.4) {
  if (ai.t <= 0) { ai.t = 60 + rng() * 120; const a = rng() * 6.28, go = rng() > still; ai.wx = go ? Math.sin(a) : 0; ai.wz = go ? Math.cos(a) : 0; }
  return { mx: ai.wx, mz: ai.wz };
}
function towards(e, x, z, face) { const mx = x - e.pos.x, mz = z - e.pos.z; face?.(mx, mz); return { mx, mz }; }
function tempted(e, ctx) { const h = ctx.game.player?.held?.(); return h && isBreedFood(e.type, h.id) && ctx.dist < 8 && ctx.dist > 2; }
function parentOf(ents, e) { let best = null, bd = 16; for (const o of ents.list) if (o !== e && o.type === e.type && !isBaby(o) && !o.dead) { const d = dist(e, o); if (d < bd) { bd = d; best = o; } } return best && bd > 3 ? best : null; }

// grazers: lowhorn, craghorn, dunrunner, burrowkit (hops)
AI.grazer = (ents, e, ctx) => {
  const ai = e.ai, R = Math.random;
  if (e.hurt > 8) ai.flee = 100;
  let r;
  if (ai.flee > 0) { ai.flee--; r = { mx: -ctx.dx, mz: -ctx.dz }; }
  else if (e.sit) r = { mx: 0, mz: 0 };
  else if (e.mate) r = towards(e, e.mate.pos.x, e.mate.pos.z);
  else if (tempted(e, ctx)) r = { mx: ctx.dx, mz: ctx.dz };
  else if (isBaby(e) && (ai.parent ||= parentOf(ents, e)) && !ai.parent.dead && dist(e, ai.parent) > 3) r = towards(e, ai.parent.pos.x, ai.parent.pos.z);
  else r = wander(e, ai, R, e.type === 'craghorn' ? 0.6 : 0.4);
  if (r.mx || r.mz) ctx.face?.(r.mx, r.mz);
  if (e.def.hops && e.onGround && (r.mx || r.mz) && R() < 0.15) e.vel.y = 0.32;
  if (e.def.leaps && e.onGround && (r.mx || r.mz) && R() < 0.01) e.vel.y = 0.6;
  // burrowkits nibble ripe carrots
  if (e.type === 'burrowkit' && R() < 0.002) { const w = ctx.game.world, x = Math.floor(e.pos.x), y = Math.floor(e.pos.y), z = Math.floor(e.pos.z), c = CROP[w.get(x, y, z)]; if (c?.kind === 'carrots' && c.stage > 0) w.set(x, y, z, c.base + c.stage - 1); }
  return r;
};
// pets: greymaw (follows, sits, defends, bites when wronged) and hearthcat (follows, sits, skittish when wild)
AI.pet = (ents, e, ctx) => {
  const ai = e.ai, g = ctx.game, p = g.player, R = Math.random;
  if (e.sit) { e.vel.x *= 0.5; e.vel.z *= 0.5; return { mx: 0, mz: 0 }; }
  if (e.hurt > 8 && !e.tamed) { if (e.type === 'greymaw') ai.angry = 400; else ai.flee = 80; }
  const attack = (t, dmg) => {
    const d = dist(e, t); ctx.face?.(t.pos.x - e.pos.x, t.pos.z - e.pos.z);
    if (d < 1.5 + (t.w || 0.6) / 2 && ai.cd === 0) { ai.cd = 20; e.attackAnim = 8; if (t === p) p.hurt?.(dmg, e.def.display, e.pos, e); else { t.lastHitBy = e; t.lastHitAt = g.ticks ?? 0; ents.damage?.(t, dmg, e.pos, 0.4); } }
    return towards(e, t.pos.x, t.pos.z);
  };
  if (ai.angry > 0 && p && !p.dead && p.mode !== 'creative') { ai.angry--; return attack(p, e.def.damage || 2); }
  if (ai.flee > 0) { ai.flee--; return { mx: -ctx.dx, mz: -ctx.dz }; }
  if (e.tamed) {
    const F = TAMING.follow, mods = e.petMods;
    if (e.type === 'greymaw' && !(mods?.skittish && e.health < maxHealthOf(e) * 0.3)) {
      if (!ai.foe || ai.foe.dead || dist(e, ai.foe) > 16 + (mods?.reach || 0)) ai.foe = petFoe(ents, e, p, g, mods);
      if (ai.foe) return attack(ai.foe, (e.def.damage || TAMING.greymaw.bite) * (mods?.dmg || 1));
    }
    if (ctx.dist > F.teleport && !(mods?.waterShy && p.inWater) && p.onGround && g.world.get(Math.floor(p.pos.x), Math.floor(p.pos.y - 1), Math.floor(p.pos.z)) > 0) { e.pos.x = p.pos.x + (R() - 0.5) * 2; e.pos.y = p.pos.y; e.pos.z = p.pos.z + (R() - 0.5) * 2; e.prev?.copy?.(e.pos); ai.follow = false; return { mx: 0, mz: 0 }; }
    if (e.mate) return towards(e, e.mate.pos.x, e.mate.pos.z);
    // classic follow: start past 10 blocks, stop within 2
    if (ctx.dist > F.start) ai.follow = true; else if (ctx.dist < F.stop) ai.follow = false;
    if (ai.follow) { ctx.face?.(ctx.dx, ctx.dz); return { mx: ctx.dx, mz: ctx.dz }; }
    return wander(e, ai, R, 0.7);
  }
  if (e.type === 'greymaw' && R() < 0.002 && !ai.prey) { let best = null, bd = 12; for (const o of ents.list) if ((o.type === 'woolback' || o.type === 'burrowkit' || o.type === 'duskfox') && !o.dead) { const d = dist(e, o); if (d < bd) { bd = d; best = o; } } ai.prey = best; }   // wild wolves hunt sheep, rabbits and foxes
  if (ai.prey) { if (ai.prey.dead || dist(e, ai.prey) > 20 || R() < 0.002) ai.prey = null; else return attack(ai.prey, e.def.damage || TAMING.greymaw.bite); }
  if (e.type === 'hearthcat' && ctx.dist < 5 && !tempted(e, ctx) && !SPECIES.hearthcat.tame.items.includes(ITEMS[p.held?.()?.id]?.name)) return { mx: -ctx.dx, mz: -ctx.dz };
  return wander(e, ai, R);
};
// classic wolf targets: whoever hurt the owner, whatever the owner hit last, and skeletons; never creepers, never the
// owner's other tamed animals or followers. game._petFoes (src/pets) holds the owner's attacker and last target.
const SKELETONS = new Set(['bone_archer', 'frost_archer', 'bog_archer', 'cinder_skeleton']);
export function petFoe(ents, e, p, g, mods) {
  const ok = o => o && !o.dead && o !== e && o.type !== 'bloomer' && !o.def?.boss && !(o.tamed && o.owner === e.owner) && !(o.sworn && o.sworn === e.owner) && dist(e, o) < 16 + (mods?.reach || 0);
  const f = g?._petFoes?.[e.owner] || g?._petFoes?.player;
  if (f) { if (ok(f.attacker) && (g.ticks ?? 0) - f.attackedAt < 200) return f.attacker; if (!mods?.skittish && ok(f.target) && (g.ticks ?? 0) - f.targetAt < 200) return f.target; }
  if (mods?.skittish) return null;
  for (const o of ents.list) if (SKELETONS.has(o.type) && ok(o) && dist(e, o) < 12) return o;
  return null;
}
// duskfox: sleeps by day, hunts clucklings and burrowkits at night, raids bramble bushes, wary of the player
AI.fox = (ents, e, ctx) => {
  const ai = e.ai, g = ctx.game, R = Math.random;
  if (e.hurt > 8) ai.flee = 100;
  if (ai.flee > 0) { ai.flee--; return { mx: -ctx.dx, mz: -ctx.dz }; }
  e.sleeping = (g.daylight ?? 1) > 0.5 && !e.mate && ctx.dist > 4 && (e.sleeping || R() < 0.002);
  if (e.sleeping) return { mx: 0, mz: 0 };
  if (e.mate) return towards(e, e.mate.pos.x, e.mate.pos.z);
  if (!e.tamed && ctx.dist < 6) return { mx: -ctx.dx, mz: -ctx.dz };
  if ((g.daylight ?? 1) < 0.5) {
    if (!ai.prey || ai.prey.dead || dist(e, ai.prey) > 16) { ai.prey = null; for (const o of ents.list) if ((o.type === 'cluckling' || o.type === 'burrowkit') && !o.dead && dist(e, o) < 12) { ai.prey = o; break; } }
    if (ai.prey) { const d = dist(e, ai.prey); if (d < 1.4 && ai.cd === 0) { ai.cd = 20; ents.damage?.(ai.prey, 2, e.pos, 0.3); } return towards(e, ai.prey.pos.x, ai.prey.pos.z, ctx.face); }
  }
  if (R() < 0.01) { const w = g.world, x = Math.floor(e.pos.x), y = Math.floor(e.pos.y), z = Math.floor(e.pos.z); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]]) { const c = CROP[w.get(x + dx, y, z + dz)]; if (c?.kind === 'bramble' && c.stage >= 2) { w.set(x + dx, y, z + dz, c.base + 1); break; } } }
  return wander(e, ai, R);
};
// bloomwing: flies between flowers and crops near its home and pollinates crops (one stage); stings when hit
AI.bee = (ents, e, ctx) => {
  const ai = e.ai, g = ctx.game, w = g.world, R = Math.random, p = g.player;
  e.home ||= { x: e.pos.x, y: e.pos.y, z: e.pos.z };
  if (e.hurt > 8 && !e.stung) ai.angry = 600;
  let tx, ty, tz;
  if (ai.angry > 0 && p && !e.stung && p.mode !== 'creative') {
    ai.angry--; tx = p.pos.x; ty = p.pos.y + 1; tz = p.pos.z;
    if (ctx.dist < 1.4) { p.hurt?.(2, e.def.display, e.pos); p.fx?.add?.(poisonName(), 1, 200); e.stung = true; ai.angry = 0; ai.dieIn = 400; }
  } else {
    if (ai.dieIn && --ai.dieIn <= 0) { ents.damage?.(e, 99, null, 0); return; }
    if (!ai.goal || ai.t <= 0) {
      ai.t = 100 + R() * 100;
      const pollen = e.pollen;
      for (let k = 0; k < 24 && !ai.goal; k++) {
        const x = Math.floor(e.home.x + (R() - 0.5) * 16), z = Math.floor(e.home.z + (R() - 0.5) * 16);
        for (let dy = 3; dy >= -4; dy--) { const y = Math.floor(e.home.y) + dy, b = w.get(x, y, z); if (b <= 0) continue; const d = BLOCKS[b]; if (pollen ? CROP[b] : (FLOWERS.includes(d?.name) || d?.flower)) { ai.goal = { x: x + 0.5, y: y + 0.5, z: z + 0.5, crop: !!pollen }; } break; }
      }
      if (!ai.goal) ai.goal = { x: e.home.x + (R() - 0.5) * 8, y: e.home.y + R() * 3, z: e.home.z + (R() - 0.5) * 8 };
    }
    tx = ai.goal.x; ty = ai.goal.y + 0.4; tz = ai.goal.z;
    if (Math.hypot(tx - e.pos.x, ty - e.pos.y, tz - e.pos.z) < 0.8) {
      if (ai.goal.crop) { const x = Math.floor(tx), y = Math.floor(ai.goal.y), z = Math.floor(tz); if (CROP[w.get(x, y, z)] && R() < 0.5) applyBoneMeal(g, x, y, z, () => 0.99); e.pollen = false; }
      else if (ai.goal.crop === false) e.pollen = true;
      ai.goal = null;
    }
  }
  const dx = tx - e.pos.x, dy = ty - e.pos.y, dz = tz - e.pos.z, l = Math.hypot(dx, dy, dz) || 1;
  e.vel.x += dx / l * 0.012; e.vel.y += dy / l * 0.012 + Math.sin((ai.t || 0) * 0.3) * 0.004; e.vel.z += dz / l * 0.012;
  e.vel.x *= 0.9; e.vel.y *= 0.9; e.vel.z *= 0.9;
  ctx.face?.(dx, dz);
};
// fish: swim inside water, flop and dry out on land; spinepuff swells near the player and stings on touch
AI.fish = (ents, e, ctx) => {
  const ai = e.ai, g = ctx.game, w = g.world, R = Math.random;
  const wet = (x, y, z) => { const b = w.get(Math.floor(x), Math.floor(y), Math.floor(z)); return b === B.water || (b > 0 && BLOCKS[b]?.name?.startsWith('water')); };
  if (wet(e.pos.x, e.pos.y + 0.1, e.pos.z)) {
    ai.dry = 0;
    if (ai.t <= 0 || ai.fy === undefined) { ai.t = 40 + R() * 80; const a = R() * 6.28; ai.fx = Math.sin(a); ai.fz = Math.cos(a); ai.fy = (R() - 0.5) * 0.6; }
    if (e.hurt > 8) { ai.fx = -ctx.dx; ai.fz = -ctx.dz; const l = Math.hypot(ai.fx, ai.fz) || 1; ai.fx /= l; ai.fz /= l; }
    const nx = e.pos.x + ai.fx * 0.6, ny = e.pos.y + ai.fy * 0.6 + 0.1, nz = e.pos.z + ai.fz * 0.6;
    if (!wet(nx, ny, nz)) { ai.fx = -ai.fx; ai.fz = -ai.fz; ai.fy = -ai.fy; }
    const sp = e.def.speed * (e.hurt > 0 ? 2 : 1);
    e.vel.x += ai.fx * sp * 0.15; e.vel.y += ai.fy * sp * 0.1; e.vel.z += ai.fz * sp * 0.15;
    e.vel.x *= 0.85; e.vel.y *= 0.85; e.vel.z *= 0.85;
    ctx.face?.(ai.fx, ai.fz);
  } else {
    e.vel.y = (e.vel.y - 0.08) * 0.98; e.vel.x *= 0.8; e.vel.z *= 0.8;
    if (e.onGround && R() < 0.1) { e.vel.y = 0.3; e.vel.x = (R() - 0.5) * 0.3; e.vel.z = (R() - 0.5) * 0.3; }
    if (++ai.dry > 300 && ai.dry % 20 === 0) ents.damage?.(e, 1, null, 0);
  }
  if (e.type === 'spinepuff') {
    const near = ctx.dist < 2.5, s = near ? 1.6 : 1;
    if (e.mesh?.scale && e.puff !== s) { e.mesh.scale.setScalar(s); e.puff = s; }
    const p = g.player;
    if (near && ctx.dist < 1.3 && ai.cd === 0 && p && p.mode !== 'creative') { ai.cd = 30; p.hurt?.(1, e.def.display, e.pos); p.fx?.add?.(poisonName(), 1, 140); }
  }
};

// ---------- spawning: rows in WP5's per-biome tables (spawns.js) ----------
const W = ['ocean', 'deep_ocean', 'river'];
export const SPAWN_ROWS = [
  ['creature', { type: 'lowhorn', w: 8, n: [2, 4], ground: ['grass'], notBiomes: ['desert', 'dark_forest'] }],
  ['creature', { type: 'dunrunner', w: 5, n: [2, 4], ground: ['grass'], biomes: ['plains', 'savanna', 'meadow'] }],
  ['creature', { type: 'longear', w: 1, n: [1, 3], ground: ['grass'], biomes: ['plains', 'meadow'] }],
  ['creature', { type: 'burrowkit', w: 4, n: [2, 3], ground: ['grass', 'snowy_grass', 'sand'], biomes: ['plains', 'meadow', 'desert', 'snowy_tundra', 'forest', 'birch_forest', 'pine_taiga'] }],
  ['creature', { type: 'craghorn', w: 6, n: [1, 3], ground: ['grass', 'stone', 'snow_block', 'snowy_grass'], biomes: ['stony_peaks', 'snowy_peaks'] }],
  ['creature', { type: 'greymaw', w: 3, n: [2, 4], ground: ['grass', 'snowy_grass'], biomes: ['forest', 'pine_taiga', 'snowy_tundra', 'birch_forest'], cap: 4 }],
  ['creature', { type: 'hearthcat', w: 2, n: [1, 1], ground: ['grass'], biomes: ['rainforest', 'plains', 'meadow'], cap: 2 }],
  ['creature', { type: 'duskfox', w: 4, n: [1, 2], ground: ['grass', 'snowy_grass'], biomes: ['pine_taiga', 'snowy_tundra', 'forest'], cap: 3 }],
  ['creature', { type: 'bloomwing', w: 3, n: [1, 2], ground: ['grass'], biomes: ['meadow', 'plains', 'sky_meadow', 'birch_forest'], cap: 3 }],
  ['water', { type: 'silverfin', w: 10, n: [2, 4], biomes: W, anyLight: true, cap: 8 }],
  ['water', { type: 'rosefin', w: 5, n: [2, 4], biomes: ['river', 'ocean'], anyLight: true, cap: 6 }],
  ['water', { type: 'glassfish', w: 2, n: [1, 3], biomes: ['ocean', 'beach'], anyLight: true, cap: 6 }],
  ['water', { type: 'spinepuff', w: 2, n: [1, 1], biomes: ['ocean', 'deep_ocean'], anyLight: true, cap: 2 }],
];
// def.onSpawn for land animals (spawns.js calls it): one in ten natural spawns is a baby
export const onAnimalSpawn = (E, e) => { if (Math.random() < 0.1) makeBaby(e); };

// ---------- persistence: tamed, named, leashed, dyed or baby animals survive a reload ----------
// saddle and barding: parity riding; collar, chest, horse stats (hs), maxHealth, bred and pet (stats, bond, lineage): src/pets
const KEEP = ['tamed', 'owner', 'sit', 'tag', 'persist', 'wool', 'sheared', 'age', 'breedCd', 'temper', 'eggT', 'saddled', 'barding', 'collar', 'chest', 'hs', 'maxHealth', 'bred', 'pet', 'skin', 'ind'];   // ind: the individual record (src/mobs/individual.js)   // skin: the coat / markings / breed of its model (src/mobs/art)
export const keeps = e => SPECIES[e.type] && !e.dead && !!(e.tamed || e.tag || e.leash || e.wool || e.age < 0 || e.persist || e.bred);
export function snapshotOne(e) {
  const o = { type: e.type, x: +e.pos.x.toFixed(2), y: +e.pos.y.toFixed(2), z: +e.pos.z.toFixed(2), health: e.health, dim: e.dim };
  for (const k of KEEP) if (e[k] !== undefined && e[k] !== null && e[k] !== false) o[k] = e[k];
  if (e.leash) o.leash = e.leash.holder === 'player' ? { holder: 'player' } : { x: e.leash.x, y: e.leash.y, z: e.leash.z };
  return o;
}
export function snapshot(list) {
  return list.filter(keeps).map(snapshotOne);
}
export function restore(game, o) {
  const e = game.entities.spawn(o.type, o.x, o.y, o.z); if (!e) return null;
  for (const k of KEEP) if (o[k] !== undefined) e[k] = o[k];
  if (o.age < 0) { const a = o.age; e.age = 0; makeBaby(e); e.age = a; }
  if (o.health) e.health = o.health;
  if (o.leash) e.leash = o.leash;
  if (o.wool || o.sheared) tintWool(e);
  if (o.collar) tintCollar(e);
  return e;
}
let pending = null, lastGame = null;
// animals that are not in the loaded world any more (left behind in another realm): restored when it is visited
export function queueRestore(list) { if (list?.length) pending = (pending || []).concat(list); }
export const pendingAnimals = () => pending || [];

// ---------- install and system ----------
let installed = false;
export function install() {
  if (installed) return; installed = true;
  for (const [cat, row] of SPAWN_ROWS) addSpawn('overworld', cat, row);
  const use = ({ game, ent, stack }) => { useOnAnimal(game, ent, stack); };
  const names = new Set(['shears', 'lead', 'name_tag', 'bucket', ...Object.values(SPECIES).flatMap(s => [...s.breed, ...(s.tame?.items || []), ...(s.heal || [])]), ...Object.keys(HORSE.food), ...Object.keys(HORSE.llama.food), 'chest']);
  for (const n of names) if (B[n] !== undefined && ITEMS[B[n]]) ITEMS[B[n]].onUseEntity = use;
  for (const d of Object.values(ITEMS)) if (d?.dye) d.onUseEntity = use;
  ITEMS[B.egg].onUse = ({ game }) => { throwEgg(game); };
  ITEMS[B.milk_bucket].onUse = ({ game }) => { const p = game.player; p.fx?.clear?.(); if (p.mode !== 'creative') { p.consumeHeld?.(); p.give?.(B.bucket, 1); } game.audio?.play?.('burp'); };
  ITEMS[B.lead].onUse = ({ game, hit }) => {
    if (!hit || !/fence/.test(hit.def?.name || '')) return;
    for (const e of game.entities.list) if (e.leash?.holder === 'player') e.leash = { x: hit.x, y: hit.y, z: hit.z };
  };
}
export const animalSystem = system({
  name: 'wp3.animals',
  tick(game) {
    const ents = game.entities; if (!ents) return;
    lastGame = game;
    if (!game._wp3dyes) { game._wp3dyes = true; for (const d of Object.values(ITEMS)) if (d?.dye && !d.onUseEntity) d.onUseEntity = ({ game: g, ent, stack }) => { useOnAnimal(g, ent, stack); }; }
    if (pending) { const keep = []; for (const o of pending) { if ((o.dim ?? 0) !== game.world.dim) { keep.push(o); continue; } if (game.world.loadedAt?.(o.x, o.z, o.y) === false) { keep.push(o); continue; } restore(game, o); } pending = keep.length ? keep : null; }
    const list = ents.list;
    for (const e of list) if (SPECIES[e.type]) { e.dim ??= game.world.dim; tickAnimal(game, e, list); }
    tickEggs(game);
  },
  save() { return { keep: snapshot(lastGame?.entities?.list || []).concat(pending || []) }; },
  load(o) { pending = o?.keep?.length ? o.keep.slice() : null; },
});
