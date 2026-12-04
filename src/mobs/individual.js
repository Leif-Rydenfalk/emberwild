// Every mob is an individual (Leif: "every mob is special and has abilities and stats; every one is procedural,
// with defects and damage"). On first sight each mob gets `e.ind`, a small record that the AI reads for behaviour
// and the art reads for looks:
//   e.ind = { v, seed, stats: { health, damage, speed, defence, perception },   // multipliers, classic average 1
//             traits: [...], defects: [...], scars: [...], abilities: [...], age: 'young'|'adult'|'old' }
// Stats spread a little (0.9-1.1 from the roll) and traits and defects move them, and every stat is divided by its
// exact expected value, so the average of each species stays its classic number (test/companions.test.mjs).
// Applied here: health and defence as damage taken (e.ind.taken: entities.damage wrapper; never changes
// def.health, which AI code compares against), damage onto the player (e.dmgMul, player.js hurt), pace
// (e.ind.speed, entities.js), perception (e.ind.sight, entities.js target range), and a few abilities that need no
// new AI: regenerating, the wolf alpha's pack bonus, fire arrows (projectile fire). The rest are flags for the
// parity AI builder (door_breaker, webber, cowardly ...) and the mob art builder (scars: missing_armor,
// torn_wing, broken_horn, scarred_eye, torn_ear, scarred).
// Knowing: a mob's record shows in the inspector once you know its kind (kills, or a bestiary page: magic/books).
// Pure logic (no three.js, no document).
import { system, HOOKS } from '../registry.js';

export const IND = { V: 1, SPREAD: 0.2 };   // base roll: 0.9 + 0.2 * (three-roll mean)
const STATS = ['health', 'damage', 'speed', 'defence', 'perception'];
// p: chance per individual (kinds in `only` alone); m: stat multipliers (defence: < 1 takes less)
export const TRAITS = {
  strong:     { p: 0.07, m: { damage: 1.15 }, glyph: 'ᚦ' },
  swift:      { p: 0.07, m: { speed: 1.1 }, glyph: 'ᚱ' },
  keen_eyed:  { p: 0.07, m: { perception: 1.3 }, glyph: 'ᛟ' },
  tough_hide: { p: 0.07, m: { defence: 1.15 }, glyph: 'ᛒ' },
  hardy:      { p: 0.06, m: { health: 1.15 }, glyph: 'ᚺ' },
  frenzied:   { p: 0.04, m: { damage: 1.1, speed: 1.05, health: 0.9 }, glyph: 'ᛉ', hostileOnly: true },
  cowardly:   { p: 0.05, m: { damage: 0.9 }, glyph: 'ᚾ' },   // AI: flees when hurt
};
export const DEFECTS = {
  limp:       { p: 0.06, m: { speed: 0.88 }, glyph: 'ᛚ' },
  half_blind: { p: 0.05, m: { perception: 0.6 }, glyph: 'ᛗ', scar: 'scarred_eye' },
  frail:      { p: 0.06, m: { health: 0.85 }, glyph: 'ᛁ' },
  old:        { p: 0.06, m: { speed: 0.94, health: 0.92, damage: 0.95 }, glyph: 'ᛜ' },
  torn_hide:  { p: 0.05, m: { defence: 1.12 }, glyph: 'ᛞ', scar: 'scarred' },
};
// body size: a range per kind (most 0.9-1.1); bigger is tougher and hits harder, a little slower. Babies keep their
// half size on top of it. The art builder draws size and proportions from e.ind.size and e.ind.seed.
export const SIZE = {
  crawler: [0.6, 1.8], vein_crawler: [0.6, 1.8], greymaw: [0.85, 1.2], duskfox: [0.85, 1.15], frostbear: [0.8, 1.3],
  lowhorn: [0.85, 1.15], woolback: [0.85, 1.15], snoutling: [0.85, 1.15], cluckling: [0.85, 1.15], burrowkit: [0.8, 1.2],
  silverfin: [0.7, 1.4], rosefin: [0.7, 1.4], glassfish: [0.7, 1.3], ironhorn: [0.9, 1.15],
  gel_cube_small: [1, 1], gel_cube_medium: [1, 1], gel_cube_big: [1, 1], magma_blob: [1, 1],   // splitting cubes keep their classic sizes
};
export const sizeRange = type => SIZE[type] || (/^gel_/.test(type) ? [1, 1] : [0.9, 1.1]);
export const SIZE_FX = { health: 1, damage: 0.5, speed: -0.25 };   // stat x size^k
// u: the mean of three rolls (bunched in the middle); the middle maps to 1x, the ends to the range's ends
export const sizeOf = (u, [lo, hi]) => (u < 0.5 ? 1 - (1 - lo) * (0.5 - u) * 2 : 1 + (hi - 1) * (u - 0.5) * 2);
// the density of the mean of three uniform rolls (Irwin-Hall, n = 3, scaled to 0..1)
const ih3 = u => { const x = 3 * u; return 3 * (x < 1 ? x * x / 2 : x < 2 ? (-2 * x * x + 6 * x - 3) / 2 : (3 - x) * (3 - x) / 2); };
const SIZE_E = new Map();
export function sizeExpect(type) {   // E[size^k] for each affected stat, by numeric integration
  if (SIZE_E.has(type)) return SIZE_E.get(type);
  const R = sizeRange(type), N = 3000, E = {};
  for (const st in SIZE_FX) { let acc = 0; for (let i = 0; i < N; i++) { const u = (i + 0.5) / N; acc += ih3(u) * sizeOf(u, R) ** SIZE_FX[st]; } E[st] = acc / N; }
  SIZE_E.set(type, E); return E;
}
// abilities: rare, by kind
const SKELETONS = ['bone_archer', 'frost_archer', 'bog_archer', 'cinder_skeleton', 'reaver'];
const ZOMBIES = ['mirewalker', 'dune_walker', 'tidewalker', 'hollowed_folk'];
const SPIDERS = ['crawler', 'vein_crawler'];
export const ABILITIES = {
  fire_arrows:   { p: 0.05, only: SKELETONS, glyph: 'ᚲ' },          // its arrows set you alight
  door_breaker:  { p: 0.06, only: ZOMBIES, glyph: 'ᛈ' },            // breaks doors on any difficulty (AI)
  webber:        { p: 0.06, only: SPIDERS, glyph: 'ᛪ' },             // leaves cobweb where it fights (AI)
  alpha:         { p: 0.08, only: ['greymaw'], glyph: 'ᛊ' },        // its pack near it bites 10% harder
  regenerating:  { p: 0.015, glyph: 'ᛇ' },                          // mends 1 health every 5 s
};
// scars by body: the art builder draws them
export function scarsFor(def, type, rng) {
  if (rng() >= 0.12) return [];
  const pool = ['scarred', 'torn_ear'];
  if (def?.fly) pool.push('torn_wing', 'torn_wing');
  if (/horn|ironhorn|lowhorn|craghorn/.test(type)) pool.push('broken_horn', 'broken_horn');
  if (def?.armor || def?.raider || def?.hostile && /archer|walker|cleaver|reaver|skeleton/.test(type)) pool.push('missing_armor');
  return [pool[Math.floor(rng() * pool.length)]];
}
const has = (o, type, def) => (!o.only || o.only.includes(type)) && (!o.hostileOnly || def?.hostile);
// the exact expected value of each stat for a kind (base roll 1; each trait or defect on with its chance)
const EXPECT = new Map();
export function expected(type, def) {
  const k = type + (def?.hostile ? '!' : ''); if (EXPECT.has(k)) return EXPECT.get(k);
  const E = Object.fromEntries(STATS.map(s => [s, 1]));
  for (const T of [TRAITS, DEFECTS]) for (const o of Object.values(T)) { if (!has(o, type, def)) continue; for (const s in o.m) E[s] *= 1 - o.p + o.p * o.m[s]; }
  const SE = sizeExpect(type); for (const s in SE) E[s] *= SE[s];
  EXPECT.set(k, E); return E;
}
export const skip = (e) => !e?.def || e.def.boss || e.def.mini || e.def.folk || e.def.sworn || e.def.vehicle || e.def.ethereal;
export function rollIndividual(type, def, rng = Math.random, seed = 0) {
  const base = () => 1 - IND.SPREAD / 2 + IND.SPREAD * ((rng() + rng() + rng()) / 3);
  const stats = Object.fromEntries(STATS.map(s => [s, base()]));
  const size = +sizeOf((rng() + rng() + rng()) / 3, sizeRange(type)).toFixed(3);
  for (const st in SIZE_FX) stats[st] *= size ** SIZE_FX[st];
  const traits = [], defects = [], abilities = [];
  for (const [k, o] of Object.entries(TRAITS)) if (has(o, type, def) && rng() < o.p) { traits.push(k); for (const s in o.m) stats[s] *= o.m[s]; }
  for (const [k, o] of Object.entries(DEFECTS)) if (has(o, type, def) && rng() < o.p) { defects.push(k); for (const s in o.m) stats[s] *= o.m[s]; }
  for (const [k, o] of Object.entries(ABILITIES)) if (has(o, type, def) && rng() < o.p) abilities.push(k);
  const E = expected(type, def);
  for (const s of STATS) stats[s] = +(stats[s] / E[s]).toFixed(4);
  const scars = scarsFor(def, type, rng);
  for (const d of defects) if (DEFECTS[d].scar && !scars.includes(DEFECTS[d].scar)) scars.push(DEFECTS[d].scar);
  const age = defects.includes('old') ? 'old' : rng() < 0.1 ? 'young' : 'adult';
  return { v: IND.V, seed: seed >>> 0, type, size, stats, traits, defects, scars, abilities, age };
}
function mulberry(a) { a >>>= 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// put the record on a mob and the numbers the engine reads
export function applyIndividual(e, ind) {
  e.ind = ind;
  const s = ind.stats, pet = !!e.pet || !!e.hs;   // tamed and bred animals: their own genome and classic horse stats rule
  ind.taken = pet ? 1 : +(s.defence / s.health).toFixed(4);   // health and hide: as a share of each hit taken
  ind.speed = pet ? 1 : s.speed;
  ind.sight = s.perception;
  if (!pet) e.dmgMul = s.damage;
  fitBody(e);
  return e;
}
// the hitbox follows the body (babies: half of it, src/animals.js makeBaby keeps baseW/baseH as the adult's)
export function fitBody(e) {
  const k = e.ind?.size || 1, d = e.def; if (!d?.w || !d?.h) return false;
  const baby = (e.age || 0) < 0, w = d.w * k * (baby ? 0.5 : 1), h = d.h * k * (baby ? 0.5 : 1);
  if (baby) { e.baseW = d.w * k; e.baseH = d.h * k; }
  if (Math.abs((e.w || 0) - w) < 1e-6 && Math.abs((e.h || 0) - h) < 1e-6) return false;
  e.w = w; e.h = h; return true;
}
export function individualOf(g, e, rng) {
  if (e.ind || skip(e)) return e.ind || null;
  const seed = ((g?.seed | 0) * 2654435761 ^ (e.id | 0) * 40503 ^ (g?.ticks | 0)) >>> 0;
  return applyIndividual(e, rollIndividual(e.type, e.def, rng || mulberry(seed), seed)).ind;
}

// ---------- knowing: what you can see of it (0 nothing, 1 its build, 2 its traits and defects, 3 all) ----------
export function knowLevel(p, type) {
  if (p?.knowledge?.mobs?.includes?.(type)) return 3;   // a bestiary page (src/magic/books.js)
  const n = p?.knowledge?.mobKills?.[type] || 0;
  return n >= 5 ? 2 : n >= 1 ? 1 : 0;
}
export function noteKill(p, type) {
  if (!p) return 0;
  const K = (p.knowledge && typeof p.knowledge === 'object') ? p.knowledge : (p.knowledge = {});
  K.mobKills ||= {}; return (K.mobKills[type] = (K.mobKills[type] || 0) + 1);
}
const pip = v => { const k = Math.max(0, Math.min(5, Math.round((v - 0.75) / 0.5 * 5))); return '●'.repeat(k) + '○'.repeat(5 - k); };   // 0.75..1.25 on five pips
const GL = { health: '♥', damage: 'ᚦ', speed: 'ᚱ', defence: 'ᛒ', perception: 'ᛟ' };
export function inspectRows(e, level) {
  const I = e?.ind; if (!I || level <= 0) return [];
  const rows = [['♥', pip(1 / (I.taken || 1)), '#e05060']];
  if (level >= 1) for (const s of ['damage', 'speed', 'perception']) rows.push([GL[s], pip(I.stats[s]), '#d8d0c0']);
  if (level >= 2) { const t = [...I.traits.map(k => TRAITS[k]?.glyph), ...I.defects.map(k => DEFECTS[k]?.glyph)].filter(Boolean).join(' '); if (t) rows.push(['ᛉ', t, '#e8c050']); }
  if (level >= 3 && I.abilities.length) rows.push(['ᛝ', I.abilities.map(k => ABILITIES[k]?.glyph).join(' '), '#c8a8ff']);
  return rows;
}
export function inspect(g, e) {
  const rows = inspectRows(e, knowLevel(g.player, e.type)); if (!rows.length) return false;
  g.ui?.companionPanel?.(rows, e); return true;
}

// ---------- the system: records on first sight, the few abilities that need no new AI ----------
let bound = null;
function bind(g) {
  if (bound === g) return; bound = g;
  const E = g.entities;
  if (E?.damage && !E.damage.individual) { const d0 = E.damage.bind(E); E.damage = (e, amt, ...r) => d0(e, e?.ind?.taken ? amt * e.ind.taken : amt, ...r); E.damage.individual = true; }
  g.events?.on?.('kill', e => { if (e && e.playerHitAt !== undefined && (g.ticks ?? 0) - e.playerHitAt <= 100) noteKill(g.player, e.type); });
}
export const individualsSystem = system({
  name: 'individuals',
  tick(g) {
    const E = g.entities; if (!E?.list) return;
    bind(g);
    const t = g.ticks | 0;
    for (const e of E.list) {
      if (e.dead) continue;
      if (!e.ind) { if (!skip(e)) individualOf(g, e); continue; }
      const A = e.ind.abilities; if (!A.length) continue;
      if (A.includes('regenerating') && t % 100 === 0) { const max = e.maxHealth || e.def.health; if (e.health < max) e.health = Math.min(max, e.health + 1); }
      if (A.includes('alpha') && t % 20 === 0) for (const o of E.list) if (o !== e && o.type === e.type && !o.dead && !o.tamed && !e.tamed && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < 8) o.packUntil = t + 40;
    }
    if (t % 20 === 0) for (const e of E.list) { if (!e.ind) continue; fitBody(e); if (!e.tamed && !e.pet) e.dmgMul = e.ind.stats.damage * (e.packUntil > t ? 1.1 : 1); }
    for (const pr of E.projectiles || []) if (!pr.indFire && pr.owner?.ind?.abilities?.includes('fire_arrows') && pr.kind === 'arrow') { pr.indFire = true; pr.fire = Math.max(pr.fire || 0, 100); }
  },
});
HOOKS.playerHurt.push((p, amount, cause, from, attacker) => {   // fire arrows: the shot sets you alight
  if (attacker?.ind?.abilities?.includes('fire_arrows') && cause === 'arrow') p.burnT = Math.max(p.burnT || 0, 100);   // classic flame: 5 s
  return undefined;
});
// the inspector: sneak with an empty hand at a creature you know (one with no use of its own) shows its record
HOOKS.click.push((g, what) => {
  if (what !== 'use' || !g.player?.sneak || g.player.held?.() || typeof g.target !== 'function') return undefined;
  let ent = null; try { ent = g.target()?.ent || null; } catch { return undefined; }
  if (!ent?.ind || ent.def?.onInteract) return undefined;
  return inspect(g, ent) ? true : undefined;
});
