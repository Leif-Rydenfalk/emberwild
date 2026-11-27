// Individual animals (Leif: "pets with bugs and life times and stats ... pet breeding and animal breeding"). Every
// tamed or bred animal carries a small genome: five genes (0..1), a few heritable quirks (small flaws and gifts,
// "bugs"), a lifespan and its lineage. Horses also carry the classic stats (health 15-30, speed, jump strength) and
// pass them on with the exact classic formula: (mother + father + one fresh roll) / 3 (src/balance.js).
// Genes follow the same rule plus a small drift, so selective breeding improves a line slowly and the herd drifts
// back toward the middle when left alone. Pure logic: no three.js, no document (browser, MP server, node tests).
import { horseHealth, horseSpeed, horseJump, inheritHorseStat, HORSE } from '../balance.js';

export const GENES = ['strength', 'speed', 'vitality', 'loyalty', 'temperament'];
export const PET = {
  DRIFT: 0.04,                 // a gene's random drift per generation (+-)
  STAR_DRIFT: 0.02,            // a starborn parent leans its foal's genes up by this
  QUIRK_KEEP: 0.5,             // each parent quirk passes with this chance
  QUIRK_GAIN: 1 / 12,          // a foal gains a fresh quirk
  QUIRK_LOSE: 1 / 20,          // ... or sheds one it would have had
  QUIRK_MAX: 3,
  WILD_QUIRK: 0.25,            // a wild animal carries one quirk
  // natural lifespan in game days (20 min each) at vitality 0.5; x0.8 .. x1.2 by vitality, quirks +-15%
  LIFE: { greymaw: 140, hearthcat: 160, dunrunner: 220, longear: 240, muleling: 260 },
  LIFE_DEFAULT: 120,
  ELDER: 0.85,                 // share of the life after which it is an elder (a little slower)
};
// w: weight in a roll; flaw: a "bug". Effects are read by src/pets/bond.js (statMods) and src/pets/index.js.
export const QUIRKS = {
  limp:       { w: 4, flaw: true, glyph: 'ᛚ', speed: -0.06 },                // walks a little slower
  water_shy:  { w: 4, flaw: true, glyph: 'ᛗ' },                              // will not jump into water after you; leaves it fast
  skittish:   { w: 4, flaw: true, glyph: 'ᛉ' },                              // never starts a fight; backs off when badly hurt
  frail:      { w: 3, flaw: true, glyph: 'ᚾ', health: -2 },   // health +-2: +-5% of its build (inside the 0.9-1.1 spread)
  short_lived: { w: 2, flaw: true, glyph: 'ᛁ', life: -0.15 },
  stout:      { w: 3, glyph: 'ᛒ', health: 2 },
  keen:       { w: 3, glyph: 'ᛟ', reach: 4 },                               // notices foes from further off
  bold:       { w: 2, glyph: 'ᛏ', dmg: 0.05 },
  homebody:   { w: 3, glyph: 'ᚺ', home: 1 },                                // its home share of the field is doubled
  lucky:      { w: 2, glyph: 'ᛃ', luck: true },                             // now and then turns up a small find
  long_lived: { w: 1, glyph: 'ᛜ', life: 0.15, rare: true },
  starborn:   { w: 0.3, glyph: 'ᛝ', rare: true },                          // its foals' genes lean upward a little
};
export const QUIRK_KEYS = Object.keys(QUIRKS);
const clamp01 = v => Math.max(0, Math.min(1, v));
const r3 = v => +v.toFixed(3);
export function weightedQuirk(rng, except = []) {
  const pool = QUIRK_KEYS.filter(k => !except.includes(k)); let sum = 0;
  for (const k of pool) sum += QUIRKS[k].w;
  let u = rng() * sum;
  for (const k of pool) { u -= QUIRKS[k].w; if (u <= 0) return k; }
  return pool[pool.length - 1] || null;
}
export const isHorse = t => t === 'dunrunner' || t === 'longear' || t === 'muleling' || t === 'packhorn';
// classic llama strength: 1 + rand(3), or 1 + rand(5) one time in 25
export const llamaStrength = (rng = Math.random) => 1 + Math.floor(rng() * (rng() < 0.04 ? 5 : 3));
// classic stat rolls per kind: horses roll all three, donkeys and mules roll health only
export function rollHorseStats(type, rng = Math.random) {
  const hp = horseHealth(rng);
  if (type === 'longear') return { health: hp, speed: HORSE.donkey.speed, jump: HORSE.donkey.jump };
  if (type === 'muleling') return { health: hp, speed: HORSE.mule.speed, jump: HORSE.mule.jump };
  if (type === 'packhorn') return { health: hp, speed: 0.175, jump: 0.5, strength: llamaStrength(rng) };
  return { health: hp, speed: r3(horseSpeed(rng) * 1000) / 1000, jump: r3(horseJump(rng)) };
}
// a foal's classic stats from its parents (each stat on its own: (a + b + fresh) / 3)
export function inheritHorseStats(a, b, type, rng = Math.random) {
  if (type === 'packhorn') {   // classic: strength 1 + rand(max of the parents), 3% one more, at most 5; health as horses
    const s = Math.min(5, 1 + Math.floor(rng() * Math.max(a.strength || 1, b.strength || 1)) + (rng() < 0.03 ? 1 : 0));
    return { health: inheritHorseStat(a.health, b.health, horseHealth(rng)), speed: 0.175, jump: 0.5, strength: s };
  }
  const f = rollHorseStats(type === 'muleling' ? 'dunrunner' : type, rng);
  const fresh = type === 'longear' ? { ...f, speed: HORSE.donkey.speed, jump: HORSE.donkey.jump } : f;
  return { health: inheritHorseStat(a.health, b.health, fresh.health), speed: inheritHorseStat(a.speed, b.speed, fresh.speed), jump: inheritHorseStat(a.jump, b.jump, fresh.jump) };
}
// a wild individual: genes bunch around the middle (sum of three rolls), sometimes one quirk
export function rollGenome(type, rng = Math.random) {
  const genes = {};
  for (const k of GENES) genes[k] = r3((rng() + rng() + rng()) / 3);
  const quirks = rng() < PET.WILD_QUIRK ? [weightedQuirk(rng)] : [];
  return { type, genes, quirks, gen: 0, parents: null };
}
// the foal of two genomes (either may be missing: a wild parent rolls one on the spot)
export function inheritGenome(a, b, type, rng = Math.random) {
  a ||= rollGenome(type, rng); b ||= rollGenome(type, rng);
  const lean = (a.quirks?.includes('starborn') || b.quirks?.includes('starborn')) ? PET.STAR_DRIFT : 0;
  const genes = {};
  for (const k of GENES) {
    const fresh = (rng() + rng() + rng()) / 3, drift = (rng() * 2 - 1) * PET.DRIFT + lean;
    genes[k] = r3(clamp01(((a.genes?.[k] ?? 0.5) + (b.genes?.[k] ?? 0.5) + fresh) / 3 + drift));
  }
  let quirks = [];
  for (const q of new Set([...(a.quirks || []), ...(b.quirks || [])])) if (QUIRKS[q] && rng() < PET.QUIRK_KEEP) quirks.push(q);
  if (quirks.length && rng() < PET.QUIRK_LOSE) quirks.splice(Math.floor(rng() * quirks.length), 1);
  if (rng() < PET.QUIRK_GAIN) { const q = weightedQuirk(rng, quirks); if (q) quirks.push(q); }
  quirks = quirks.slice(0, PET.QUIRK_MAX);
  return { type, genes, quirks, gen: Math.max(a.gen || 0, b.gen || 0) + 1, parents: [a.uid ?? null, b.uid ?? null] };
}
// lifespan in ticks (24000 a day)
export function lifespanTicks(g) {
  const base = PET.LIFE[g.type] ?? PET.LIFE_DEFAULT;
  let mul = 0.8 + 0.4 * (g.genes?.vitality ?? 0.5);
  for (const q of g.quirks || []) mul *= 1 + (QUIRKS[q]?.life || 0);
  return Math.round(base * mul * 24000);
}
export const hasQuirk = (g, q) => !!g?.quirks?.includes(q);
