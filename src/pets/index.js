// Pets and bred animals: the live glue (system 'pets'). Classic first (src/animals.js holds taming, feeding,
// breeding, sit/follow/teleport and the wolf's targets); this adds what classic leaves to the game:
//   - horses, donkeys and mules roll the classic stats on first sight (health 15-30, speed, jump) and foals inherit
//     them with the classic formula; an untamed horse is tamed by riding it (temper, bucks)
//   - every tamed or bred animal is an individual (src/pets/genome.js): genes, quirks, lifespan, lineage
//   - bond, mood and home (src/pets/bond.js): time together and deeds raise the bond, which lifts the stats a
//     little; pets that live at the owner's home add to its field (HOOKS.fieldAt) and a good field cheers them
//   - the owner's attacker and last target, for the wolves (and followers, src/army/followers.js)
//   - cats keep creepers off and bring morning gifts; lucky pets turn up small finds
//   - pets follow their owner through a portal when they were following; the rest wait where they were
//   - a natural end after a long life (game rule petAgeing, on by default): quiet, nothing it carried is lost
// Ownership is per player (the session key in multiplayer, 'p' alone). Pure logic: no three.js, no document.
import { BY_NAME as B, ITEMS } from '../blocks.js';
import { system, HOOKS } from '../registry.js';
import { TAMING, HORSE } from '../balance.js';
import { ANIMAL_HOOKS, HORSES, SPECIES, useOnAnimal, snapshotOne, queueRestore, restore as restoreAnimal, rideTameStep } from '../animals.js';
import { rollGenome, inheritGenome, rollHorseStats, inheritHorseStats, lifespanTicks, PET, hasQuirk } from './genome.js';
import { installPanel, horseScreen, rideHud } from './panel.js';
import { bondTime, bondDeed, statMods, yieldOf, petAspects, homeAspectsAt, mergeField, moodTarget, panelRows, HOME, BOND } from './bond.js';

export const PETS = { uid: 1, memory: [], homes: [], roster: new Map(), lastDim: null, follow: [], game: null };
const MEMORY_MAX = 200;
const rand = Math.random;
export function resetPets() { PETS.uid = 1; PETS.memory = []; PETS.homes = []; PETS.roster = new Map(); PETS.lastDim = null; PETS.follow = []; }

// ---------- owners ----------
export const keyOfPlayer = p => (p?._session ? String(p._session.key ?? p._session.name ?? 'p') : String(p?.pid ?? 'p'));
export const ownerKey = g => keyOfPlayer(g?.player);
export function playersOf(g) { return g.sessions ? [...g.sessions].map(s => s.player).filter(Boolean) : g.player ? [g.player] : []; }
export function ownerOf(g, key) {
  for (const p of playersOf(g)) if (keyOfPlayer(p) === key) return p;
  return null;
}
const isOwner = (e, key) => e.owner === key || (e.owner === 'player' && key === 'p');
// the owner's attacker and last target, read by src/animals.js petFoe and src/army/followers.js
function foesOf(g, key) { const F = (g._petFoes ||= {}); return (F[key] ||= { attacker: null, attackedAt: -1e9, target: null, targetAt: -1e9 }); }
HOOKS.playerHurt.push((p, amount, cause, from, attacker) => {
  const g = p?.game || PETS.game;
  if (g && attacker && attacker !== p && attacker.def && !attacker.dead) { const f = foesOf(g, keyOfPlayer(p)); f.attacker = attacker; f.attackedAt = g.ticks ?? 0; }
  return undefined;
});

// ---------- individuals ----------
const newUid = () => PETS.uid++;
const baseHealth = e => (e.hs ? e.hs.health : e.type === 'greymaw' && e.tamed ? TAMING.greymaw.tameHealth : e.def?.health || 10);
// a tamed animal's genome grows from what it already was (its individual record, src/mobs/individual.js)
export function genomeFromIndividual(type, ind, rng = rand) {
  const g = rollGenome(type, rng); if (!ind) return g;
  const to01 = v => Math.max(0, Math.min(1, +((v - 0.85) / 0.3).toFixed(3)));
  g.genes.strength = to01(ind.stats.damage); g.genes.speed = to01(ind.stats.speed); g.genes.vitality = to01(ind.stats.health);
  const map = { limp: 'limp', frail: 'frail', cowardly: 'skittish', keen_eyed: 'keen', hardy: 'stout', strong: 'bold' };
  const q = [...(ind.traits || []), ...(ind.defects || [])].map(k => map[k]).filter(Boolean);
  if (q.length) g.quirks = [...new Set(q)].slice(0, PET.QUIRK_MAX);
  return g;
}
export function ensurePet(e, rng = rand) {
  if (!e.pet) e.pet = { uid: newUid(), genome: genomeFromIndividual(e.type, e.ind, rng), bond: 0, happy: 0.5, ageT: 0 };
  else if (e.pet.uid >= PETS.uid) PETS.uid = e.pet.uid + 1;
  e.pet.genome ||= rollGenome(e.type, rng);
  return e.pet;
}
export function ensureHorse(e, rng = rand) {
  if (!HORSES.has(e.type) || e.hs) return;
  e.hs = rollHorseStats(e.type, rng);
  const full = !e.maxHealth || e.health >= (e.maxHealth || e.def?.health || 0);
  e.maxHealth = e.hs.health; if (full) e.health = e.maxHealth;
}
// stats onto the entity: max health (keeps the share it had), pace (e.bold, entities.js), bite (e.petMods, animals.js)
export function applyMods(e) {
  const p = e.pet; if (!p) return null;
  const life = lifespanTicks(p.genome), elder = (p.ageT || 0) > life * PET.ELDER;
  const m = statMods(p, elder, HORSES.has(e.type));
  e.petMods = m;
  if (e.ind) { e.ind.taken = 1; e.ind.speed = 1; }   // the individual record stays (looks, abilities); the genome rules its numbers
  if (e.tamed) {
    const want = Math.max(1, Math.round(baseHealth(e) * m.hp + m.hpAdd));
    if (want !== e.maxHealth) { const share = e.maxHealth ? e.health / e.maxHealth : 1; e.maxHealth = want; e.health = Math.min(want, Math.max(1, Math.round(share * want))); }
    e.bold = m.speed;
  }
  return m;
}
ANIMAL_HOOKS.tamed = (g, e) => {
  const p = ensurePet(e); ensureHorse(e);
  if (e.owner === 'player') e.owner = ownerKey(g);
  bondDeed(p, 'tamed', dayOf(g)); applyMods(e);
};
ANIMAL_HOOKS.bred = (g, a, b, c, rng = rand) => {
  ensureHorse(a, rng); ensureHorse(b, rng);
  const ga = a.pet?.genome && { ...a.pet.genome, uid: a.pet.uid }, gb = b.pet?.genome && { ...b.pet.genome, uid: b.pet.uid };
  const genome = inheritGenome(ga, gb, c.type, rng);
  genome.parents = [a.pet?.uid ?? null, b.pet?.uid ?? null];
  c.pet = { uid: newUid(), genome, bond: 0, happy: 0.5, ageT: 0 };
  if (!c.tamed) c.pet.yield = yieldOf(genome);
  if (HORSES.has(c.type) && a.hs && b.hs) { c.hs = inheritHorseStats(a.hs, b.hs, c.type, rng); c.maxHealth = c.hs.health; c.health = c.maxHealth; }
  if (c.tamed) applyMods(c);
  for (const o of [a, b]) if (o.pet && o.tamed) bondDeed(o.pet, 'fed', dayOf(g));
};
ANIMAL_HOOKS.owns = (g, e) => isOwner(e, ownerKey(g));
// the horse's inventory: sneak + use on it, or the inventory key while riding it (classic)
ANIMAL_HOOKS.inventory = (g, e) => (e.tamed && isOwner(e, ownerKey(g)) ? horseScreen(g, e, e.pet ? panelRows(e, e.pet) : []) : false);
HOOKS.inventory.push(g => { const e = g.player?.riding?.() || ridden(g); return e && HORSES.has(e.type) && e.tamed ? ANIMAL_HOOKS.inventory(g, e) : undefined; });
HOOKS.render.push(g => rideHud(g, ridden(g)));
function ridden(g) { for (const e of g.entities?.list || []) if (e.rider && e.rider === g.player && !e.dead) return e; return null; }
ANIMAL_HOOKS.fed = (g, e, r) => { if (e.tamed && e.pet && r !== 'tame-fail') bondDeed(e.pet, 'fed', dayOf(g)); };
ANIMAL_HOOKS.panel = (g, e) => {
  if (!isOwner(e, ownerKey(g)) || !e.pet) return false;
  const rows = panelRows(e, e.pet, { lifeShare: Math.min(1, (e.pet.ageT || 0) / lifespanTicks(e.pet.genome)) });
  PETS.lastPanel = rows;
  g.ui?.companionPanel?.(rows, e);
  g.particles?.burst?.(e.pos.x, e.pos.y + e.h, e.pos.z, 0xc8a8ff, 4, 0.05);
  return true;
};
const dayOf = g => Math.floor((g.ticks || 0) / 24000);
const ageingOn = g => g.rules?.petAgeing !== false && (typeof g.rules?.get !== 'function' || g.rules.get('petAgeing') !== false);

// ---------- the natural end: quiet; it keeps nothing of yours ----------
export function spill(g, e) {
  const E = g.entities, at = (id, n, extra) => E?.dropItem?.(id, n, e.pos.x, e.pos.y + 0.5, e.pos.z, extra);
  for (const st of e.chest || []) if (st) { const { id, n, ...x } = st; at(id, n, Object.keys(x).length ? x : undefined); }
  e.chest = null;
}
export function passAway(g, e) {
  spill(g, e);
  if (e.saddled && B.saddle !== undefined) g.entities?.dropItem?.(B.saddle, 1, e.pos.x, e.pos.y + 0.5, e.pos.z);
  if (e.barding) { const { id, n, ...x } = e.barding; g.entities?.dropItem?.(id, n, e.pos.x, e.pos.y + 0.5, e.pos.z, Object.keys(x).length ? x : undefined); }
  e.saddled = false; e.barding = null;
  PETS.memory.push({ uid: e.pet.uid, type: e.type, tag: e.tag || null, gen: e.pet.genome?.gen || 0, parents: e.pet.genome?.parents || null, owner: e.owner, bond: +(e.pet.bond || 0).toFixed(3) });
  if (PETS.memory.length > MEMORY_MAX) PETS.memory.splice(0, PETS.memory.length - MEMORY_MAX);
  PETS.roster.delete(e.pet.uid);
  g.particles?.burst?.(e.pos.x, e.pos.y + e.h * 0.6, e.pos.z, 0xf0f0ff, 14, 0.04);
  if (e.mesh?.rotation) e.mesh.rotation.z = Math.PI / 2;
  e.health = 0; e.dead = 1; e.passed = true;   // no drops, no experience: entities.js lets it fade
  g.events?.emit?.('pet', 'passed', e);
}

// ---------- per pet, every 20 ticks ----------
const STEP = 20;
function bedOf(p) { const b = p?.spawn?.bed; return Array.isArray(b) ? b : null; }
const near = (a, x, y, z, r) => Math.hypot(a.x - x, a.y - y, a.z - z) < r;
const LUCKY_FINDS = ['feather', 'string', 'bone', 'wheat_seeds', 'flint', 'gold_nugget'];
export function stepPet(g, e, rng = rand) {
  const p = e.pet, key = e.owner === 'player' ? 'p' : e.owner, o = ownerOf(g, key), day = dayOf(g);
  const sameDim = o && (e.dim ?? g.world?.dim) === (g.world?.dim ?? 0);
  const d = o && sameDim ? Math.hypot(o.pos.x - e.pos.x, o.pos.y - e.pos.y, o.pos.z - e.pos.z) : Infinity;
  if (d < BOND.NEAR) bondTime(p, STEP);
  if (e.rider && e.vel && Math.hypot(e.vel.x, e.vel.z) > 0.05) bondDeed(p, 'ride', day);
  // home: sat down (or slept beside) within reach of the owner's bed
  const bed = bedOf(o);
  if (bed && e.sit && near(e.pos, bed[0] + 0.5, bed[1], bed[2] + 0.5, HOME.LIVES)) p.home = bed.slice();
  const atHome = !!p.home && near(e.pos, p.home[0] + 0.5, p.home[1], p.home[2] + 0.5, HOME.LIVES);
  // mood eases toward what the place is
  let f = null; try { f = g.aura?.at?.(e.pos.x, e.pos.y + 0.5, e.pos.z) || null; } catch { f = null; }
  const want = moodTarget(f, atHome); p.happy = +((p.happy ?? 0.5) + (want - (p.happy ?? 0.5)) * 0.05).toFixed(3);
  const m = applyMods(e);
  if (atHome && (g.ticks || 0) % HOME.MEND_EVERY < STEP && p.happy > 0.5 && e.health < e.maxHealth && rng() < p.happy) e.health = Math.min(e.maxHealth, e.health + 1);
  if (atHome && day !== p.homeDay) { p.homeDay = day; bondDeed(p, 'home', day); }
  // lucky: about once in six days, near its owner, a small find at its feet
  if (m?.lucky && d < 8 && p.luckDay !== day && rng() < 1 / (6 * 24000 / STEP)) {
    p.luckDay = day; const n = LUCKY_FINDS[Math.floor(rng() * LUCKY_FINDS.length)];
    if (B[n] !== undefined) g.entities?.dropItem?.(B[n], 1, e.pos.x, e.pos.y + 0.3, e.pos.z);
  }
  // water-shy: out of the water quickly
  if (m?.waterShy && g.entities?.inWater?.(e) && e.vel) e.vel.y = Math.max(e.vel.y, 0.12);
  // ageing: slowly, a little slower in a good home; never while ridden
  if (ageingOn(g)) {
    p.ageT = (p.ageT || 0) + Math.round(STEP * (atHome && p.happy > 0.6 ? 0.9 : 1));
    if (p.ageT >= lifespanTicks(p.genome) && !e.rider) { passAway(g, e); return 'passed'; }
  }
  if (e.model?.collar) e.model.collar.visible = !!e.tamed;
  if (e.model?.packs) e.model.packs.visible = !!e.chest;
  // its share of the home field
  if (atHome && m) PETS.homes.push({ x: e.pos.x, y: e.pos.y, z: e.pos.z, dim: e.dim ?? 0, asp: petAspects(e.type, p, m) });
  // roster: where it is, whether it follows (for portals)
  PETS.roster.set(p.uid, { snap: snapshotOne(e), follow: !e.sit && d < 16, owner: key, dim: e.dim ?? 0 });
  return null;
}
// a pet's share of the field (HOOKS.fieldAt): only near homes with pets; capped
HOOKS.fieldAt.push((field, x, y, z, f) => {
  if (!PETS.homes.length) return undefined;
  const dim = field.world?.dim | 0, list = PETS.homes.filter(h => (h.dim | 0) === dim);
  return list.length ? mergeField(f, homeAspectsAt(list, x, y, z)) : undefined;
});

// ---------- cats: creepers keep away; morning gifts ----------
export function scareCreepers(E) {
  const cats = E.list.filter(o => o.type === 'hearthcat' && !o.dead); if (!cats.length) return 0;
  let n = 0;
  for (const c of E.list) {
    if (c.type !== 'bloomer' || c.dead) continue;
    for (const cat of cats) {
      const dx = c.pos.x - cat.pos.x, dz = c.pos.z - cat.pos.z, d = Math.hypot(dx, dz);
      if (d >= TAMING.catScare) continue;
      if (c.ai) c.ai.fuse = 0;
      if (c.vel) { c.vel.x += dx / (d || 1) * 0.06; c.vel.z += dz / (d || 1) * 0.06; }
      n++; break;
    }
  }
  return n;
}
export function catGift(g, rng = rand) {
  const p = g.player, key = ownerKey(g), out = [];
  for (const e of g.entities?.list || []) {
    if (e.type !== 'hearthcat' || !e.tamed || e.dead || e.sit || !isOwner(e, key) || Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) > 16) continue;
    if (rng() >= TAMING.giftChance) continue;
    let sum = 0; for (const [, w] of TAMING.gifts) sum += w; let u = rng() * sum, pick = TAMING.gifts[0][0];
    for (const [n, w] of TAMING.gifts) { u -= w; if (u <= 0) { pick = n; break; } }
    if (B[pick] !== undefined) { g.entities.dropItem(B[pick], 1, e.pos.x, e.pos.y + 0.3, e.pos.z); out.push(pick); }
  }
  return out;
}

// ---------- llama caravans: a led llama draws the llamas near it into a line (classic: 9 blocks, up to 10) ----------
export function caravans(g, E) {
  const L = HORSE.llama, llamas = E.list.filter(e => e.type === 'packhorn' && !e.dead);
  if (!llamas.length) return 0;
  const byId = new Map(llamas.map(e => [e.id, e]));
  const rootOf = e => { let r = e, k = 0; while (r?.caravan && k++ < L.caravanMax) r = byId.get(r.caravan); return r; };
  const lengthOf = root => llamas.filter(o => rootOf(o) === root).length;
  let n = 0;
  for (const e of llamas) {
    if (e.leash) { e.caravan = null; continue; }
    const head = e.caravan && byId.get(e.caravan), root = head && rootOf(head);
    if (head && (!root?.leash || Math.hypot(head.pos.x - e.pos.x, head.pos.z - e.pos.z) > 16)) e.caravan = null;
    if (!e.caravan) {   // join the tail of a led line within reach
      for (const o of llamas) {
        if (o === e || !(o.leash || o.caravan) || llamas.some(x => x.caravan === o.id)) continue;
        const r = rootOf(o); if (!r?.leash || rootOf(o) === e || lengthOf(r) >= L.caravanMax) continue;
        if (Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < L.caravan) { e.caravan = o.id; break; }
      }
    }
    const h = e.caravan && byId.get(e.caravan);
    if (h && e.vel) { const dx = h.pos.x - e.pos.x, dz = h.pos.z - e.pos.z, d = Math.hypot(dx, dz); if (d > L.gap) { const k = Math.min(0.1, (d - L.gap) * 0.03); e.vel.x += dx / d * k; e.vel.z += dz / d * k; if (h.pos.y - e.pos.y > 0.6 && e.onGround) e.vel.y = 0.42; } n++; }
  }
  return n;
}

// ---------- portals: following pets come along, the rest wait where they were ----------
function travelled(g) {
  const list = g.entities?.list || [], here = new Set(list.filter(e => e.pet).map(e => e.pet.uid)), stay = [];
  for (const [uid, r] of PETS.roster) {
    if (here.has(uid)) continue;
    PETS.roster.delete(uid);
    if (r.follow && r.dim !== g.world.dim && ownerOf(g, r.owner)) PETS.follow.push(r);
    else stay.push(r.snap);
  }
  queueRestore(stay);
}
function bringFollowers(g) {
  if (!PETS.follow.length) return;
  const keep = [];
  for (const r of PETS.follow) {
    const o = ownerOf(g, r.owner);
    if (!o || o.frozen || !o.onGround) { keep.push(r); continue; }
    const s = { ...r.snap, x: o.pos.x + (rand() - 0.5) * 2, y: o.pos.y, z: o.pos.z + (rand() - 0.5) * 2, dim: g.world.dim, leash: undefined };
    const e = restoreAnimal(g, s); if (e) { e.dim = g.world.dim; e.sit = false; }
  }
  PETS.follow = keep;
}

// ---------- the system ----------
let bound = null;
function bind(g) {
  if (bound === g) return; bound = g; PETS.game = g;
  installPanel(g);
  // horse foods registered after the animals package (hay bale): feedable too
  for (const n of Object.keys(HORSE.food)) { const d = B[n] !== undefined && ITEMS[B[n]]; if (d && !d.onUseEntity) d.onUseEntity = ({ game, ent, stack }) => { useOnAnimal(game, ent, stack); }; }
  g.events?.on?.('kill', e => {
    if (e?.chest) spill(g, e);
    const k = e?.lastHitBy; if (k?.pet && k.tamed && (g.ticks || 0) - (e.lastHitAt ?? -1e9) < 100) bondDeed(k.pet, e.def?.hostile ? 'kill' : 'fight', dayOf(g));
  });
  g.events?.on?.('sleep', () => {
    catGift(g);
    const bed = bedOf(g.player), key = ownerKey(g);
    if (bed) for (const e of g.entities?.list || []) if (e.pet && e.tamed && isOwner(e, key) && near(e.pos, bed[0] + 0.5, bed[1], bed[2] + 0.5, HOME.LIVES)) e.pet.home = bed.slice();
  });
}
export const petsSystem = system({
  name: 'pets',
  tick(g) {
    const E = g.entities; if (!E?.list || !g.world) return;
    bind(g);
    const t = g.ticks | 0, dim = g.world.dim | 0;
    if (PETS.lastDim !== null && PETS.lastDim !== dim) travelled(g);
    PETS.lastDim = dim;
    bringFollowers(g);
    const step = t % STEP === 0;
    if (step) PETS.homes = [];
    for (const e of E.list) {
      if (e.dead || !SPECIES[e.type]) continue;
      if (HORSES.has(e.type)) {
        ensureHorse(e);
        if (e.rider && !e.tamed) { const r = rideTameStep(g, e, rand, keyOfPlayer(e.rider)); if (r === 'buck') { g.dismount?.(); if (e.vel) e.vel.y = 0.3; } }
      }
      if (e.tamed && !e.pet) { ensurePet(e); if (e.owner === 'player') e.owner = ownerKey(g); applyMods(e); }
      if (e.tamed && step && e.pet) stepPet(g, e);
      if (step && e.model) { if (e.model.saddle) e.model.saddle.visible = !!e.saddled; if (e.model.packs) e.model.packs.visible = !!e.chest; }
      // the owner's last target (a melee hit by the player marks it, entities.js damage)
      if (e.playerHitAt !== undefined && e.playerHitAt >= t - 1 && !e.tamed) { const f = foesOf(g, ownerKey(g)); f.target = e; f.targetAt = e.playerHitAt; }
    }
    if (t % 4 === 0) scareCreepers(E);
    caravans(g, E);
  },
  save() { return { uid: PETS.uid, memory: PETS.memory, follow: PETS.follow.map(r => r.snap) }; },
  load(o) {
    resetPets();
    PETS.uid = Math.max(1, o?.uid | 0); PETS.memory = Array.isArray(o?.memory) ? o.memory.slice(-MEMORY_MAX) : [];
    if (o?.follow?.length) queueRestore(o.follow);   // in the middle of a portal: they wait where the owner arrives next
  },
});
export { hasQuirk };
