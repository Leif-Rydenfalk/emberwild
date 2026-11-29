// Provenance: where a thing comes from shapes what it is (Leif: "every item, material and creature drop gets
// detailed properties and effects from where it comes from: depth, biome, realm, heat, cold, water, darkness, magic
// or evil nearby, how hard it was to obtain ... origins must cause real effects in play"). Lore words, never numbers.
//
//   siteContext(game, x, y, z)       the place at mine time: depth, realm, climate (temperature, humidity, magic),
//                                    ocean, what stands around (lava, fire, water, ice, snow), light, evil, hostiles
//                                    near, and the block's own hardness and tool tier (how hard it was to win)
//   provenanceEss(ctx, id, base, ..) the per-unit essence: the natural origin record (src/magic/essence.js) plus
//                                    the environment's aspects (depth: binding, might, chill; heat: warmth; cold:
//                                    chill; water: breath; magic: light, sight; evil: dark, decay; hard-won: might)
//                                    and, for ores and coal, a make (ess.q) that improves with depth and danger
//   effects in play (system 'provenance', every second; all bounded, 0 when nothing is carried = classic):
//     breath on worn or held things  -> you drown slower (air returns a little while under water)
//     warmth                         -> cold leaves you, you do not freeze; a warm weapon sets its mark alight
//     chill                          -> a cold weapon slows what it strikes a moment
//     cursed / haunted things carried -> hunger drains faster
//     fuel from fire or deep coal     -> burns longer (src/magic/essence.js fuelBonus, read by the kiln)
//     quality (ess.q) and aspects already move durability, speed, damage and enchantability a few percent
//     (src/systems/parity/quality.js, src/magic/whisper.js) and effect lengths (aura.js effect hook)
// Pure logic (no document, no three.js).
import { BLOCKS, ITEMS } from '../blocks.js';
import { system, HOOKS } from '../registry.js';
import { hash3 } from '../noise.js';
import { makeEss, topEss } from './essence.js';
import { CAP_EACH } from './whisper.js';
import { materialOf, primaryClass } from '../materials.js';
import { evilAt } from './polarity.js';
import { forgePrice } from './forge.js';

export const PROV = {
  STEP: 0.0025,                 // aspects are rounded to this so same-place drops still stack
  DEPTH0: 30, DEPTH1: 220,      // where depth begins to speak, where it is full
  HOT: 0.6, COLD: -0.1,         // climate temperature thresholds
  ORE_DEPTH: 80,                // every ORE_DEPTH blocks down, ore and coal gain one make level (to +2)
  EVERY: 20,
  BREATH: 6, HUNGER: 0.3, WARM: 1, CHILL_SLOW: 40, WARM_BURN: 40,
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const q4 = v => Math.round(v / PROV.STEP) * PROV.STEP;
const SEA = 120;
const ORE = /_ore$|^raw_[a-z]+$|^coal$|^ancient_debris|^ember_ore|_debris$/;
const FIRE = /^fire_\d|^campfire|^soul_campfire|_lit$|^lava$|^lava_|^magma/;
const WATERY = /^water$|^water_|^kelp|^seagrass|^bubble/;
const ICY = /ice$|^snow|^powder_snow|^frosted/;
const FILLER = new Set(['stone', 'cobble', 'earth', 'dirt', 'sand', 'gravel', 'clay', 'snow', 'ice', 'block']);
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// ---- the place
// plain filler (stone, dirt, gravel ...) that carries no natural record is classic without a look (a day of digging
// stays cheap and stacks); everything else reads the place
export const plainFiller = (id, base) => !base && FILLER.has(primaryClass(id)) && !isOre(id);
const climateCache = new Map();   // column climate per 8x8 (TTL by tick)
export function siteContext(game, x, y, z, id) {
  const w = game.world, dim = w?.dim | 0, d = BLOCKS[id] || {};
  let surf = 64, temp = 0.5, humid = 0.5, magic = 0, biome = null, ocean = false;
  const ck = dim + '|' + (x >> 3) + ',' + (z >> 3), now = game.ticks | 0;
  let cl = climateCache.get(ck);
  if (!cl || now - cl.t > 600) {
    cl = { t: now, surf, temp, humid, magic, biome, ocean };
    try { const c = game.gen?.column?.(x, z); if (c) { cl.surf = c.h ?? surf; cl.biome = c.biome || null; cl.ocean = !!c.ocean; if (c.climate) { cl.temp = c.climate.temp ?? temp; cl.humid = c.climate.humid ?? humid; cl.magic = c.climate.magic || 0; } } } catch { /* no generator */ }
    if (climateCache.size > 4096) climateCache.clear();
    climateCache.set(ck, cl);
  }
  ({ surf, temp, humid, magic, biome, ocean } = cl);
  let lava = 0, fire = 0, water = 0, ice = 0;
  if (w?.get) for (const [dx, dy, dz] of N6) {   // the six neighbours: what touched it
    const b = w.get(x + dx, y + dy, z + dz); if (b <= 0) continue;
    const n = BLOCKS[b]?.name || '';
    if (n === 'lava' || /^lava_/.test(n)) lava++; else if (FIRE.test(n)) fire++; else if (WATERY.test(n) || BLOCKS[b]?.liquid) water++; else if (ICY.test(n)) ice++;
  }
  let light = -1; try { light = w.blockLightAt ? w.blockLightAt(x, y + 1, z) : -1; } catch { light = -1; }
  let evil = 0; try { evil = evilAt(game, x, y, z).evil; } catch { evil = 0; }
  let hostiles = 0; for (const e of game.entities?.list || []) if (e?.def?.hostile && !e.dead && Math.abs(e.pos.x - x) < 12 && Math.abs(e.pos.z - z) < 12 && Math.abs(e.pos.y - y) < 8) hostiles++;
  return { dim, depth: Math.max(0, (dim ? SEA : surf) - y), temp, humid, magic, biome, ocean, lava, fire, water, ice, light, evil, hostiles, hardness: d.hardness || 0, tier: d.tier || 0 };
}

// ---- the record
// the environment's aspects for a thing won at ctx (0.03 is the cap of one aspect: a whisper, never a shout)
export function environmentAspects(ctx) {
  const a = {}, add = (k, v) => { if (v > 0) a[k] = q4(Math.min(CAP_EACH, (a[k] || 0) + v)); };
  const deep = clamp((ctx.depth - PROV.DEPTH0) / (PROV.DEPTH1 - PROV.DEPTH0), 0, 1);
  if (deep > 0) { add('binding', CAP_EACH * 0.6 * deep); add('might', CAP_EACH * 0.4 * deep); if (deep > 0.5) add('chill', CAP_EACH * 0.5 * (deep - 0.5) * 2); }
  if (ctx.lava || ctx.fire || ctx.dim === 1) add('warmth', CAP_EACH * (ctx.dim === 1 ? 0.6 : 0) + CAP_EACH * 0.25 * Math.min(2, ctx.lava + ctx.fire * 0.5));
  if (ctx.temp >= PROV.HOT && !ctx.water) add('warmth', CAP_EACH * 0.3 * clamp((ctx.temp - PROV.HOT) / 0.4, 0, 1));
  if (ctx.temp <= PROV.COLD || ctx.ice) add('chill', CAP_EACH * (0.4 * clamp((PROV.COLD - ctx.temp) / 0.5, 0, 1) + 0.2 * Math.min(2, ctx.ice)));
  if (ctx.water || ctx.ocean) add('breath', CAP_EACH * (ctx.ocean ? 0.5 : 0.25) + CAP_EACH * 0.1 * Math.min(3, ctx.water));
  if (ctx.magic >= 0.3) { add('light', CAP_EACH * 0.5 * clamp((ctx.magic - 0.3) / 0.7, 0, 1)); add('sight', CAP_EACH * 0.3 * clamp((ctx.magic - 0.3) / 0.7, 0, 1)); }
  if (ctx.evil >= 0.35) { add('dark', CAP_EACH * 0.6 * ctx.evil); add('decay', CAP_EACH * 0.3 * ctx.evil); }
  if (ctx.light >= 0 && ctx.light <= 1 && ctx.depth > 10) add('dark', CAP_EACH * 0.15);
  if (ctx.hardness >= 5 || ctx.tier >= 2 || ctx.hostiles >= 2) add('might', CAP_EACH * 0.2 * clamp((ctx.hardness - 4) / 10 + ctx.tier * 0.2 + ctx.hostiles * 0.15, 0, 1));   // hard-won: obsidian-hard, high tiers, a fight
  return a;
}
// the origin word when the natural record has none: what spoke loudest
export function environmentOrigin(ctx, a) {
  if (ctx.evil >= 0.35) return 'evil';
  if (ctx.lava || ctx.fire) return 'fire';
  if (ctx.ocean || ctx.water >= 2) return 'sea';
  if (ctx.depth > PROV.DEPTH1 * 0.6) return 'deep';
  if ((a.chill || 0) >= CAP_EACH * 0.3) return 'frost';
  return null;
}
// how good a unit of ore or coal is, by depth and danger (the make, ess.q on the -2..2 scale of quality.js: the
// bell stays, the deep and the hard-won shift it up; never above +2)
export function oreQuality(ctx, x, y, z, seed = 0) {
  const bonus = Math.min(2, Math.floor(ctx.depth / PROV.ORE_DEPTH)) + (ctx.hostiles >= 3 ? 1 : 0) + (ctx.dim ? 1 : 0);
  if (!bonus) return undefined;   // shallow and safe: the ordinary per-unit bell (quality.js) rolls it, classic
  const u = hash3(x, y, z, (seed | 0) + 9101), bell = u < 0.06 ? -2 : u < 0.3 ? -1 : u < 0.7 ? 0 : u < 0.94 ? 1 : 2;
  return clamp(bell + bonus, -2, 2);
}
export const isOre = id => { const d = ITEMS[id]; if (!d) return false; const m = materialOf(id); return ORE.test(d.name) || m?.cls === 'ore' || primaryClass(id) === 'ore'; };
// the per-unit essence of block `id` won at ctx; `base` is the natural origin record (or null) -> record or null
export function provenanceEss(ctx, id, base, x, y, z, seed = 0) {
  const env = environmentAspects(ctx), filler = FILLER.has(primaryClass(id)) && !isOre(id);
  const ore = isOre(id), q = ore ? oreQuality(ctx, x, y, z, seed) : base?.q;
  // plain filler only remembers truly special places (the natural record decides), so a day of digging still stacks
  if (filler && !base) return null;
  const a = { ...(base?.a || {}) };
  for (const k in env) a[k] = Math.max(a[k] || 0, env[k]);
  if (!Object.keys(a).length && !q) return base || null;
  const o = base?.o || environmentOrigin(ctx, a) || (ore && q !== undefined ? 'deep' : null);
  if (!o && !q) return base || null;
  if (!o && !Object.keys(a).length) return makeEss(null, base?.t | 0, {}, q, base);   // a make alone (deep ore in a plain place)
  const strength = Object.values(env).reduce((s, v) => s + v, 0);
  const t = Math.max(base?.t | 0, strength >= CAP_EACH * 1.5 ? 2 : strength >= CAP_EACH * 0.6 ? 1 : 0);
  return makeEss(o || 'wild', t, a, q, base);
}

// ---- effects in play
// the aspects a player wears and holds (each item's whisper is capped, so this is small) -> { aspect: sum }, cursed count
export function carriedAspects(p) {
  const out = {}; let cursed = 0;
  for (const st of [p.held?.(), ...(p.armor || []), ...(p.offhand || [])]) {
    const e = st && topEss(st); if (!e) continue;
    for (const k in e.a || {}) out[k] = (out[k] || 0) + e.a[k];
    if (e.o === 'cursed') cursed += 2; else if (e.o === 'haunted') cursed += 1;
    cursed += forgePrice(e);   // dark forged power has its price (src/magic/forge.js)
  }
  return { a: out, cursed };
}
const k01 = v => clamp((v || 0) / (3 * CAP_EACH), 0, 1);   // three full whispers = the full touch
// one step for a player (pure in its inputs; mutates p): -> what it did
export function touchStep(p, c) {
  const did = {};
  const breath = k01(c.a.breath), warm = k01(c.a.warmth), cursedK = clamp(c.cursed / 4, 0, 1);
  if (breath > 0 && p.inWater && p.air !== undefined && p.air < 300) { const n = Math.round(PROV.BREATH * breath); p.air = Math.min(300, p.air + n); did.breath = n; }
  if (warm > 0) { if (p.freeze > 0) { p.freeze = Math.max(0, p.freeze - PROV.WARM * warm); did.warm = true; } if (p.frozenT > 0) p.frozenT = Math.max(0, p.frozenT - PROV.WARM * warm); if (p.fx?.on?.chill && warm > 0.5) { delete p.fx.on.chill; did.warm = true; } }
  if (cursedK > 0 && p.exhaustion !== undefined && p.mode !== 'creative') { p.exhaustion += PROV.HUNGER * cursedK; did.hunger = +(PROV.HUNGER * cursedK).toFixed(3); }
  return did;
}
// a weapon's touch on what it strikes (HOOKS.melee from main.js): cold slows a moment, warm sets alight a moment
export function meleeTouch(ent, stack) {
  const e = stack && topEss(stack); if (!e?.a || !ent || ent.dead) return null;
  const chill = k01(e.a.chill), warm = k01(e.a.warmth), out = {};
  if (chill > 0 && ent.fx?.add) { ent.fx.add('slow', 1, Math.round(PROV.CHILL_SLOW * chill)); out.slow = true; }
  if (warm > 0 && !ent.def?.fireproof && !(ent.burn > 0)) { ent.burn = Math.round(PROV.WARM_BURN * warm); out.burn = true; }
  return Object.keys(out).length ? out : null;
}
HOOKS.melee ||= [];
HOOKS.melee.push((game, ent, stack) => { const r = meleeTouch(ent, stack); if (r?.burn && game.particles?.spark) game.particles.spark(ent.pos.x, ent.pos.y + (ent.h || 1) * 0.6, ent.pos.z, 0xff9040); return undefined; });

const playersOf = g => g.sessions ? [...g.sessions].map(s => s.player).filter(Boolean) : g.player ? [g.player] : [];
export const ProvenanceSystem = system({
  name: 'provenance',
  tick(g) {
    if ((g.ticks | 0) % PROV.EVERY !== 0) return;
    for (const p of playersOf(g)) if (p?.pos && !p.dead) touchStep(p, carriedAspects(p));
  },
});
