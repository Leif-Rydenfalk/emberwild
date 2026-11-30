// Home aura: the quiet system that lets a place become what it is built to be (Leif: "I don't want it to be
// forcing ... all blocks have an effects system on their surroundings, so that your home becomes what you build
// it to be. And it affects spells and enchanting and tools."). Never a quest, a meter or a line of text; vanilla
// play stays classic and the field only nudges. Discovered by noticing: a faint mote now and then, a warm room
// tone, outcomes, and (knowledge-gated) a glyph on things that carry a whisper.
//
//   field      src/magic/field.js (area field from src/magic/emanation.js), game.aura.at(x, y, z) for everyone
//   enchanting src/enchant.js rollEnchants(..., field) and placeBias (the table reads the field at itself)
//   whispers   stacks made, mended, kept (chests, stands, pots, racks) or used in a strong field carry a bounded
//              stack.aura (src/magic/whisper.js) worth a few percent (matstats.js statDef, effect lengths)
//   effects    HOOKS.effectAdd: effects taken inside a field (or from a stack that whispers) last a little longer
//   sleep      a cozy, lit, enclosed bed gives a faint rested mend
//   mobs       HOOKS.spawnMul: a good field keeps monsters off a little more than light alone, a dark one draws
//              them; dark fields make nearby hostiles a little bolder (e.bold, entities.js)
//   life       src/magic/life.js: life attracts life
//   Athanor    collects the excess power of a place into glass flasks as elixirs (src/magic/elixirs.js)
//   essence    every stack and block is an individual (src/magic/essence.js): natural blocks give an essence by
//              where they lie when mined, placed blocks keep their item's (sparse map, saved), regions in strong
//              fields charge over time and what is mined or kept there takes it
// Registered as the 'aura' system (registry SYSTEMS); pure logic, so it runs on the MP server too.
import { ITEMS, BLOCKS, BY_NAME as B } from '../blocks.js';
import { system, HOOKS, BE_TYPES, BE_TICK, SERVICES } from '../registry.js';
import { ASPECTS, ASPECT_OF_EFFECT } from './aspects.js';
import { AuraField, NEUTRAL } from './field.js';
import { addWhisper, whisperOf } from './whisper.js';
import { ELIXIR_BY_KIND, ATHANOR, elixirKind, athanorStrength } from './elixirs.js';
import { lifeStep, freshLifeState, saveLife, loadLife, tread, editedAt } from './life.js';
import { EssenceMap, NaturalContext, naturalEss, chargedEss, stronger, craftedEss, topEss, mapUnits, unitsOf } from './essence.js';
import { primaryClass } from '../materials.js';
import { BaseMap } from './base.js';
import { lootBook, bookOffers, setPool } from './books.js';
import { CLOCK, stamp, preserve, placeRate, rotAway, perishable, stampOf } from './freshness.js';
import { hash3 } from '../noise.js';
import { addDeed, potOf, baseline, placeValue, DEEDS, surroundings, processScore, chainP, inputPower, rollOutcome, craftSeed, DEED_MARKS, ABILITIES, hasAbility } from './power.js';
import { mulberry } from '../noise.js';
import { EFFECTS } from '../effects.js';
import { craftEnchant } from '../enchant.js';
import { LIFE, KEEP } from './base.js';
import './polarity.js';   // the one power model (SERVICES.power): light / dark, evil / holy, what a thing carries
import './dread.js';      // evil places: dread, the shadow carried home, haunted loot (system 'dread')
import { siteContext, provenanceEss, plainFiller } from './provenance.js';   // where a thing was won shapes it (system 'provenance': the effects in play)

export const AURA = {
  WHISPER_MIN: 0.15,      // a field aspect below this leaves no whisper
  CRAFT: 0.5, REST: 0.03, USE: 0.01,   // whisper rates: made here, kept here (per visit, ~10 s), held here (per ~10 s)
  EFFECT: 0.12, HELD: 2,  // effect length: +12% at a full matching field, + 2x the held stack's whisper (<= +6%)
  SPAWN_GOOD: 0.6, SPAWN_DARK: 0.6, BOLD: 0.08,
  MOTE: 0.3, TONE: 0.35,
};
let G = null;   // the game the hooks read (set every tick; the MP server runs one game)

// the field for a game (created on first use, follows world swaps)
export function auraOf(game) {
  if (!game) return null;
  let a = game.aura;
  if (!(a instanceof AuraField)) a = game.aura = new AuraField(game.world);
  a.setWorld(game.world);
  a.ess = essMap;
  a.now = game.ticks | 0;
  return a;
}
const playersOf = g => g.sessions ? [...g.sessions].map(s => s.player).filter(Boolean) : g.player ? [g.player] : [];

// ---- whispers
export function imbuable(st) {
  const d = st && ITEMS[st.id];
  return !!d && !d.isBlock && !d.elixir && !!(d.durability || d.armor || st.food || d.potion !== undefined || d.maxStack === 1);
}
// add the place's strongest aspects to a stack at `rate` (1 = fill the room once); -> true when it changed
export function imbue(st, field, rate) {
  if (!imbuable(st) || !field || field.mag < AURA.WHISPER_MIN) return false;
  const top = Object.entries(field.asp).filter(([, v]) => v >= AURA.WHISPER_MIN).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3);
  if (!top.length) return false;
  return addWhisper(st, Object.fromEntries(top), rate);
}
// tooltip glyph for a stack that whispers (the UI shows it only after the player has used the thing)
const essGlyph = e => { if (!e?.a) return '·'; let b = null, v = 0; for (const k in e.a) if (e.a[k] > v) { v = e.a[k]; b = k; } const fx = b && ASPECTS[b]?.fx?.[0]; return (b && EFFECTS[fx]?.glyph) || 'ᛜ'; };
export function auraTip(st) {
  if (st?.units) {   // a stack of individuals: one small glyph group per run (plain items as a dot), top last
    const runs = unitsOf(st); if (runs.length > 1) {
      const top = runs[runs.length - 1].ess, w = whisperOf({ ess: top });
      return { glyphs: runs.map(u => essGlyph(u.ess) + (u.n > 1 ? '' + u.n : '')).join(' '), tint: w ? ASPECTS[w.aspect]?.color || '#c8c0b0' : '#c8c0b0', aspect: w?.aspect || null, runs: runs.length };
    }
  }
  const w = whisperOf(st), e = st?.ess; if (!w && !e?.d && !e?.k && !e?.f) return null;
  const fx = w && ASPECTS[w.aspect]?.fx?.[0];
  let glyphs = w ? EFFECTS[fx]?.glyph || 'ᛜ' : '';
  for (const d of e?.d || []) glyphs += DEED_MARKS[d]?.glyph || '';      // the marks of how it was made or what it went through
  if (e?.k) glyphs += ABILITIES[e.k]?.glyph || '';
  if (e?.f) glyphs += '᛫'.repeat(Math.min(3, Object.keys(e.f).length));   // it is better than it looks
  return { glyphs, tint: w ? ASPECTS[w.aspect]?.color || '#c8c0b0' : '#d8c890', aspect: w?.aspect || null };
}

// ---- hooks (no-ops at a neutral field, so classic play is unchanged)
HOOKS.effectAdd.push((target, name, level, ticks) => {
  if (!G || !target?.pos || !(ticks > 0) || ticks > 1e6 || EFFECTS[name]?.instant) return undefined;
  const k = ASPECT_OF_EFFECT[name]; if (!k) return undefined;
  const f = auraOf(G).at(target.pos.x, target.pos.y + 0.5, target.pos.z);
  let bonus = AURA.EFFECT * (f.asp[k] || 0);
  const held = typeof target.held === 'function' ? target.held() : null;
  bonus += AURA.HELD * ((topEss(held)?.a || held?.aura?.a)?.[k] || 0);   // the item in use (the top of the stack)
  return bonus >= 0.005 ? Math.round(ticks * (1 + bonus)) : undefined;
});
export function spawnFactor(f) {
  if (!f || f.mag < NEUTRAL) return 1;
  return Math.max(0.25, Math.min(1.6, (1 - AURA.SPAWN_GOOD * f.good * (0.6 + 0.4 * f.enclosure)) * (1 + AURA.SPAWN_DARK * f.dark)));
}
HOOKS.spawnMul.push((g, x, y, z) => spawnFactor(auraOf(g).at(x, y, z)));
HOOKS.craft.push((st, inputs) => {
  // what went in: gear averages its inputs' essence, stackables keep one only when all inputs share it
  const ind = imbuable(st), e = craftedEss(inputs, ind);
  if (e) st.ess = e;
  // food: made now, as old as its oldest perishable input; salt preserves it
  if (perishable(st.id)) {
    const ins = (inputs || []).filter(s => s && perishable(s.id)), salted = (inputs || []).some(s => s?.id === B.salt);
    const t0 = Math.min(CLOCK.now, ...ins.map(s => s.fr?.t ?? CLOCK.now));
    st.fr = { ...stampOf(t0), ...(salted ? { k: 'salted' } : {}) };
  }
  const p = G?.player; if (!p?.pos) return;
  if (!ind) {   // not gear: a powerful home can still enchant it, and enchanted inputs pass on (enchant.js craftEnchant)
    const pr = processAt(G, p.pos.x, p.pos.y, p.pos.z, p, inputs), f = auraOf(G).at(p.pos.x, p.pos.y + 1, p.pos.z);
    craftEnchant(st, inputs, chainP(pr.s, inputPower(inputs)), { ...f.asp, ...(st.ess?.a || {}) }, craftSeed(inputs, Math.floor((G.ticks | 0) / 6000)));
    return;
  }
  const f = auraOf(G).at(p.pos.x, p.pos.y + 1, p.pos.z);
  imbue(st, f, AURA.CRAFT);
  // the whole process: the base around, the bench's surroundings, the maker, the inputs -> outcome (gear only)
  const pr = processAt(G, p.pos.x, p.pos.y, p.pos.z, p, inputs);
  const P = chainP(pr.s, inputPower(inputs));
  const before = JSON.stringify([st.ess, st.ench]);
  if (P > 0) rollOutcome(st, P, { around: pr.around, field: f, aspects: { ...f.asp, ...(st.ess?.a || {}) } }, craftSeed(inputs, Math.floor((G.ticks | 0) / 6000)));
  try { SERVICES.forge?.craftStep?.(st, inputs, P, SERVICES.power?.at?.(G, p.pos.x, p.pos.y, p.pos.z, p), craftSeed(inputs, 91)); } catch (e) { console.error(e); }   // forge metal and a place of power stack (src/magic/forge.js)
  craftEnchant(st, inputs, P, { ...f.asp, ...(st.ess?.a || {}) }, craftSeed(inputs, 77 + Math.floor((G.ticks | 0) / 6000)));   // the enchanting builder's: a powerful home enchants crafted things
  felt(G, p, P, f, JSON.stringify([st.ess, st.ench]) !== before);
});
// what the maker feels at the bench (client only): motes in the place's colour when the process is strong, a soft
// chime only when the thing came out better than classic (rare, never forced; the words come later, in the tooltip)
function felt(game, p, P, f, changed) {
  if (typeof document === 'undefined' || !p?.pos || !(P >= 0.2)) return;
  const col = f?.dominant && ASPECTS[f.dominant]?.color, dark = (f?.dark || 0) > (f?.good || 0);
  const c = dark ? 0x7a3aa8 : typeof col === 'string' && /^#[0-9a-f]{6}$/i.test(col) ? parseInt(col.slice(1), 16) : 0xf0d890;
  if (game.particles?.runes) game.particles.runes(p.pos.x, p.pos.y + 1.0, p.pos.z, c, 1 + Math.round(3 * P), 0.7, 1.0);   // particles.js: faint runes drifting round the maker (never confetti)
  else if (game.particles?.burst) game.particles.burst(p.pos.x, p.pos.y + 1.2, p.pos.z, c, 2 + Math.round(6 * P), 0.03);
  if (changed && P >= 0.5) game.audio?.play?.('enchant');
}

// ---- essence of blocks
const essMap = new EssenceMap(), natCtx = new NaturalContext();
const FILLER = new Set(['stone', 'cobble', 'earth', 'dirt', 'sand', 'gravel', 'clay', 'snow', 'ice', 'block']);
let charges = new Map(), pending = null;
export const ESSENCE = { CHARGE_TICKS: 72000, CHARGE_MIN: 0.3 };   // a strong place charges fully in ~3 days nearby
const regionKey = (dim, x, y, z) => dim + '|' + (Math.floor(x) >> 4) + ',' + (Math.floor(y) >> 4) + ',' + (Math.floor(z) >> 4);
export const chargeTier = c => c >= 0.9 ? 3 : c >= 0.6 ? 2 : c >= 0.3 ? 1 : 0;
export function chargeAt(game, x, y, z) { return charges.get(regionKey(game.world?.dim | 0, x, y, z)) || 0; }
// the block's light for natural essence: the brightest face (-1 when the world has no light data)
function faceLight(w, x, y, z) {
  if (!w.blockLightAt) return -1;
  let L = -1; for (const [dx, dy, dz] of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) L = Math.max(L, w.blockLightAt(x + dx, y + dy, z + dz));
  return L;
}
// what a block at (x, y, z) carries when it is mined: its stored essence, else where it lies; a charged place
// adds its own when stronger
export function blockEssence(game, x, y, z, id) {
  const w = game.world, dim = w?.dim | 0, d = BLOCKS[id];
  if (!d || d.liquid || id <= 0) return null;
  let e = essMap.get(dim, x, y, z);
  if (!e && !editedAt(w, x, y, z)) {
    e = naturalEss(natCtx.of(game, x, y, z), x, y, z, faceLight(w, x, y, z), game.seed | 0);
    // plain filler (stone, cobble, dirt, gravel) only takes essence from truly special places, so a day of
    // digging still fills one stack; ores, gems, bones, crystal and everything rarer carry caves and depth too
    if (e && (e.o === 'cave' || e.o === 'deep') && FILLER.has(primaryClass(id))) e = null;
  }
  // the environment: depth, heat, cold, water, magic, evil, how hard it was to win (ores and coal gain a make with depth)
  if (!editedAt(w, x, y, z) && !plainFiller(id, e)) { try { e = provenanceEss(siteContext(game, x, y, z, id), id, e, x, y, z, game.seed | 0); } catch { /* keep the natural record */ } }
  const t = chargeTier(chargeAt(game, x, y, z));
  if (t) e = stronger(e, chargedEss(auraOf(game).at(x, y, z), t));
  return e || null;
}
HOOKS.blockDrop.push((game, x, y, z, id) => { const e = blockEssence(game, x, y, z, id); return e ? { ess: e } : undefined; });
// a placed stack's essence goes into the block (confirmed by the block change that follows)
HOOKS.place.push((game, o) => { pending = o.stack ? { x: o.x, y: o.y, z: o.z, ess: topEss(o.stack), t: game.ticks | 0 } : null; return undefined; });   // the top item is the one placed
function blockChanged(game, x, y, z, old, b) {
  const dim = game.world?.dim | 0;
  if (pending && pending.x === x && pending.y === y && pending.z === z && Math.abs((game.ticks | 0) - pending.t) <= 2 && b > 0) {
    addDeed(game.player, 'place', placeValue(b, pending.ess));   // everything you build goes into your pot
    const had = !!pending.ess; if (had) essMap.set(dim, x, y, z, pending.ess); pending = null; return had;
  }
  if ((b === 0 || BLOCKS[b]?.liquid) && essMap.get(dim, x, y, z)) { essMap.set(dim, x, y, z, null); return true; }
  return false;
}
// regions near players in strong fields gain charge (bounded); sampled at the centre and two corners
function chargeStep(game, a, ps, dt = 200) {
  let cold = 0;   // a few cold cells a round are computed anyway, so every section warms up and charges in time
  const dim = game.world?.dim | 0, at = a.soft ? (x, y, z) => a.soft(x, y, z) ?? (cold++ < 3 ? a.at(x, y, z) : null) : (x, y, z) => a.at(x, y, z);
  for (const p of ps) {
    if (!p?.pos) continue;
    const rx = Math.floor(p.pos.x) >> 4, ry = Math.floor(p.pos.y) >> 4, rz = Math.floor(p.pos.z) >> 4;
    for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const X = (rx + dx) * 16, Y = (ry + dy) * 16, Z = (rz + dz) * 16;
      // within the tick's field budget (field.js soft: cold cells past ~2 ms answer null): 81 cold field cells in one
      // tick were a 75 ms aura spike (debian probe, performance owner 2026-11-29); a cold section charges next round
      const f1 = at(X + 8, Y + 8, Z + 8), f2 = f1 && at(X + 3, Y + 3, Z + 3), f3 = f2 && at(X + 12, Y + 12, Z + 12);
      if (!f3) continue;
      const mag = Math.max(f1.mag, f2.mag, f3.mag);
      if (mag < ESSENCE.CHARGE_MIN) continue;
      const k = dim + '|' + (rx + dx) + ',' + (ry + dy) + ',' + (rz + dz);
      charges.set(k, Math.min(1, (charges.get(k) || 0) + (mag - 0.2) * dt / ESSENCE.CHARGE_TICKS));
    }
  }
}

// ---- sleeping in a cozy home
export function restedTicks(f) {
  const cozy = (f.good || 0) * (0.5 + 0.5 * (f.enclosure || 0)) * (0.6 + 0.4 * (f.lit || 0));
  return cozy > 0.25 ? Math.round(100 + 400 * Math.min(1, cozy)) : 0;
}
function onSleep(game) {
  const p = game.player, bed = p?.spawn?.bed; if (!bed || !p.fx) return;
  const t = restedTicks(auraOf(game).at(bed[0], bed[1] + 1, bed[2]));
  if (t) { p.fx.add('mend', 1, t); if (p.exhaustion !== undefined) p.exhaustion = 0; }
}

// ---- resting: block entities near players, a few per visit (cursor over the map)
function restStep(game, budget = 24) {
  const bes = game.blockEntities; if (!bes?.size) return 0;
  const a = auraOf(game), prefix = (game.world.dim | 0) + ':', ps = playersOf(game);
  if (!game._auraIt) game._auraIt = bes.entries();
  let n = 0, done = 0;
  while (n < budget) {
    const r = game._auraIt.next();
    if (r.done) { game._auraIt = null; break; }
    n++;
    const [k, be] = r.value; if (!k.startsWith(prefix)) continue;
    const [x, y, z] = k.slice(prefix.length).split(',').map(Number);
    if (!ps.some(p => Math.abs(p.pos.x - x) < 96 && Math.abs(p.pos.z - z) < 96)) continue;
    if (STATIONS.has(be.type)) refreshStation(game, be, x, y, z, ps);
    const list = [...(be.items || []), ...(be.slots || []), ...(be.item ? [be.item] : [])].filter(Boolean);
    freshStep(game, be, x, y, z, list);
    if (be.items) baseMap.keep(game.world.dim | 0, x, y, z, keptValue(list), game.ticks | 0);   // a hoard of enchanted gear and things of power lifts the base

    const tier = chargeTier(chargeAt(game, x, y, z));
    if (!tier && !list.some(imbuable)) continue;
    const f = a.at(x, y, z), ch = tier ? chargedEss(f, tier) : null;
    for (const st of list) {
      if (imbuable(st)) { if (imbue(st, f, AURA.REST)) done++; }
      else if (ch && !ITEMS[st.id]?.elixir) { const before = JSON.stringify([st.ess, st.units]); mapUnits(st, e => stronger(e, ch)); if (JSON.stringify([st.ess, st.units]) !== before) done++; }   // every kept item charges, each in its own run
    }
  }
  return done;
}

// what a container's contents are worth to the base (src/magic/base.js KEEP): enchanted gear, things of power,
// books, remains of the dead (Leif: "enchanted gear stored ... everything contributes")
export function keptValue(list) {
  let v = 0;
  for (const st of list || []) {
    if (!st) continue;
    const d = ITEMS[st.id], e = topEss(st), n = Math.min(8, st.n || 1);
    if (st.ench && Object.keys(st.ench).length) v += KEEP.ench * Math.min(4, Object.keys(st.ench).length) * 0.5 * n;
    if (e?.p >= 0.3) v += KEEP.power * e.p * n;
    if (st.book || /book|tome|folio/.test(d?.name || '')) v += KEEP.book * n;
    if (e?.o === 'remains' || e?.o === 'haunted' || e?.o === 'cursed') v += KEEP.remains * (1 + (e.t | 0)) * n;
  }
  return +Math.min(80, v).toFixed(2);
}
// who lives and works around each player (every ~10 s): a farm of animals and the folk at their chores keep a base
// busy (src/magic/base.js LIFE, the activity term; it decays, so an empty barn fades)
function census(game, ps) {
  const list = game.entities?.list; if (!list?.length) return 0;
  const dim = game.world?.dim | 0, now = game.ticks | 0; let n = 0;
  for (const e of list) {
    if (e.dead || !e.def || e.def.hostile) continue;
    const near = ps.some(p => p?.pos && Math.abs(p.pos.x - e.pos.x) < LIFE.R && Math.abs(p.pos.z - e.pos.z) < LIFE.R && Math.abs(p.pos.y - e.pos.y) < 24);
    if (!near) continue;
    const w = e.folk ? LIFE.folk : e.pet || e.tamed ? LIFE.pet : e.def.animal || e.def.ai === 'passive' || e.def.breed || e.bred ? LIFE.animal : 0;
    if (!w) continue;
    baseMap.bump(dim, e.pos.x, e.pos.y, e.pos.z, w, now); n++;
  }
  return n;
}

// ---- freshness of kept food: stamp what is new, credit the time a cold or closed place kept it (for the whole
// time since the last visit, so it holds while away), let what rotted rot (src/magic/freshness.js)
const SMOKED = { smoke_oven: 'smoked', campfire: 'dried' };
function freshStep(game, be, x, y, z, list) {
  const now = game.ticks | 0, food = list.filter(st => perishable(st.id)); if (!food.length) { be._ft = now; return; }
  const dt = be._ft === undefined ? 0 : now - be._ft; be._ft = now;
  let rate = 1;
  if (dt > 0) {
    const c = natCtx.of(game, x, y, z); let cold = false; try { cold = (game.gen?.column?.(x, z)?.temp ?? 1) < 0; } catch { }
    rate = placeRate(game.world, x, y, z, { surf: c.dim ? null : c.surf, cold, barrel: be.type === 'barrel' || /barrel/.test(BLOCKS[game.world.get(x, y, z)]?.name || '') });
  }
  const outK = SMOKED[be.type];
  for (const st of food) {
    stamp(st, now, outK && be.slots && st === be.slots[2] ? outK : undefined);
    if (dt > 0) preserve(st, dt, rate);
    rotAway(st, now);
  }
}
// ---- the Athanor
BE_TYPES.athanor = () => ({ slots: [null, null, null, null], charge: 0 });
export function athanorStep(field, be, x, y, z) {
  const f = field.at(x, y + 1, z), drained = field.drainAt(x, y, z);
  const excess = Math.max(0, athanorStrength(f) - drained - ATHANOR.BASE);
  const flask = be.slots.findIndex(s => s && s.id === B.glass_flask);
  if (flask < 0 || excess <= 0) return null;
  be.charge = Math.min(1.5, (be.charge || 0) + excess * ATHANOR.RATE);
  if (be.charge < 1) return null;
  const kind = elixirKind(f); if (!kind) return null;
  const e = ELIXIR_BY_KIND[kind];
  be.slots[flask] = { id: e.item, n: 1 };
  be.charge -= 1;
  field.drain(x, y, z, ATHANOR.DRAIN);   // a little of the excess is gone for a while; the base field never
  return kind;
}
BE_TICK.athanor = (game, be, x, y, z) => {
  if (((game.ticks | 0) + x * 7 + z * 13) % 100) return;
  const k = athanorStep(auraOf(game), be, x, y, z);
  if (k && game.particles?.motes) { const h = parseInt(ELIXIR_BY_KIND[k].color.slice(1), 16); game.particles.mist ? game.particles.mist(x + 0.5, y + 1.1, z + 0.5, h, 2, 0.25) : game.particles.motes(x + 0.5, y + 1.1, z + 0.5, h, 2, 0.3); }
  else if (k && game.particles?.spark) game.particles.spark(x + 0.5, y + 1.1, z + 0.5, ELIXIR_BY_KIND[k].color);
};
// right click: a glass flask goes in; a finished elixir comes out
export function athanorUse({ game, x, y, z, stack }) {
  const be = game.blockEntity?.(x, y, z, 'athanor'); if (!be) return false;
  const p = game.player;
  const done = be.slots.findIndex(s => s && ITEMS[s.id]?.elixir);
  if (done >= 0 && stack?.id !== B.glass_flask) { const s = be.slots[done]; be.slots[done] = null; const left = p.give(s.id, 1); if (left) game.dropStack?.(s, x + 0.5, y + 1, z + 0.5); game.audio?.play?.('click'); return true; }
  if (stack?.id === B.glass_flask) {
    const i = be.slots.findIndex(s => !s); if (i < 0) return false;
    be.slots[i] = { id: B.glass_flask, n: 1 }; p.consumeHeld(1); game.audio?.play?.('click'); game.ui?.refresh?.();
    return true;
  }
  return false;
}
if (B.athanor !== undefined) BLOCKS[B.athanor].onUse = athanorUse;
let recipesAdded = false;
export function addAuraRecipes(m) {
  if (recipesAdded || !m?.shaped || B.athanor === undefined) return false;
  recipesAdded = true;
  // classic-like: a kiln under a glass dome, gold and copper bands (cf. the enchanting table's book, gems, obsidian)
  m.shaped([' F ', 'GKG', 'CCC'], { F: B.glass_flask, G: B.gold_ingot, K: B.kiln, C: B.copper_ingot ?? B.iron_ingot }, B.athanor, 1, 'aura');
  // salt from dried kelp; salt with raw meat or fish keeps it for weeks (src/magic/freshness.js)
  if (B.salt !== undefined && B.dried_kelp !== undefined) m.shapeless([B.dried_kelp, B.dried_kelp], B.salt, 1, 'aura');
  if (B.salt !== undefined) for (const id in ITEMS) { const d = ITEMS[id]; if (d?.food && /^raw_|^mutton$|^ham$|^bacon$|^fish_slice$|^silverfin$|^rosefin$|^chicken_cuts$|^minced_beef$/.test(d.name)) m.shapeless([+id, B.salt], +id, 1, 'aura'); }
  return true;
}
function loadRecipes() { import('../recipes.js').then(m => addAuraRecipes(m)).catch(e => console.error('aura recipes', e)); }

// ---- noticing: motes and room tone (client only)
function notice(game, rng) {
  const p = game.player; if (!p?.pos) return;
  const f = auraOf(game).at(p.pos.x, p.pos.y + 1, p.pos.z);
  if (game.particles?.spark && f.mag >= AURA.MOTE && f.dominant && rng() < 0.35 * f.mag) {
    const c = ASPECTS[f.dominant].color, n = 1 + (rng() < 0.3 ? 1 : 0), hex = typeof c === 'string' ? parseInt(c.slice(1), 16) : c;
    for (let i = 0; i < n; i++) {
      const x = p.pos.x + (rng() - 0.5) * 8, y = p.pos.y + 0.5 + rng() * 2, z = p.pos.z + (rng() - 0.5) * 8;
      if (game.particles.runes && rng() < 0.3) game.particles.runes(x, y, z, hex, 1, 0.2, 0.9); else if (game.particles.motes) game.particles.motes(x, y, z, hex, 1, 0.2, 1.2); else game.particles.spark(x, y, z, c);
    }
  }
  return f;
}
function roomTone(game, rng) {
  const au = game.audio, p = game.player; if (!au?.ctx || !au.tone || !p?.pos) return;
  const f = auraOf(game).at(p.pos.x, p.pos.y + 1, p.pos.z);
  if (f.enclosure < 0.5 || rng() > 0.35) return;
  const t = au.ctx.currentTime + 0.05;
  if (f.good >= AURA.TONE && f.good > f.dark) { au.tone(t, 130.81, 3.5, 0.007, 'sine'); au.tone(t + 0.4, 196, 3, 0.005, 'sine'); }
  else if (f.dark >= AURA.TONE) { au.tone(t, 98, 3.5, 0.006, 'sine'); au.tone(t + 0.6, 103.83, 3, 0.004, 'sine'); }
}

// ---- power: the base, the maker's pot, the process (src/magic/base.js, src/magic/power.js)
const baseMap = new BaseMap();
export const baseMapOf = () => baseMap;
const surrCache = new Map();
// process score at (x, y, z) for player p (cached a few seconds per spot: crafting previews ask often)
export function processAt(game, x, y, z, p, inputs, made = 0) {
  const w = game.world, now = game.ticks | 0, X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), k = (w?.dim | 0) + '|' + X + ',' + Y + ',' + Z;
  let c = surrCache.get(k);
  if (!c || now - c.t > 100) {
    const site = natCtx.of(game, X, Y, Z).site;
    c = { t: now, around: surroundings(w, X, Y, Z, game.entities?.list), home: baseMap.at(w, X, Y, Z, now, undefined, site), field: auraOf(game).at(X, Y + 1, Z) };
    if (surrCache.size > 256) surrCache.clear();
    surrCache.set(k, c);
  }
  const r = processScore({ home: c.home.power, base: baseline(p), field: c.field, around: c.around, inputP: inputPower(inputs), made });
  r.around = c.around; r.home = c.home;
  return r;
}
const STATIONS = new Set(['kiln', 'blast_kiln', 'smoke_oven', 'campfire', 'brewing']);
const nearestPlayer = (ps, x, z) => { let b = null, bd = Infinity; for (const p of ps) { const d = Math.abs(p.pos.x - x) + Math.abs(p.pos.z - z); if (d < bd) { bd = d; b = p; } } return b; };
// a station's process score (refreshed while players are near; read where it turns out its product)
function refreshStation(game, be, x, y, z, ps) {
  const p = nearestPlayer(ps, x, z);
  const pr = processAt(game, x, y, z, p, be.slots?.slice(0, 1), be.made || 0);
  be.proc = { s: pr.s, t: game.ticks | 0 };
  if (be.burn > 0) baseMap.bump(game.world?.dim | 0, x, y, z, 0.5, game.ticks | 0);   // a burning furnace is activity
}
function onDeeds(game) {
  const ev = game.events, P = () => game.player;
  ev.on('kill', e => {
    const p = P(); if (!p || !e?.def) return;
    if (e.def.boss) addDeed(p, 'boss'); else if (e.def.hostile) addDeed(p, 'kill');
    // activity at the base: a kill counts, a sacrifice in a dark place counts double
    const f = e.pos ? auraOf(game).at(e.pos.x, e.pos.y, e.pos.z) : null;
    if (e.pos) baseMap.bump(game.world?.dim | 0, e.pos.x, e.pos.y, e.pos.z, f && f.dark > 0.3 ? 2 : 1, game.ticks | 0);
  });
  ev.on('xp', n => { if (n > 0) addDeed(P(), 'xp', n); });
  ev.on('trade', () => addDeed(P(), 'trade'));
  ev.on('lore', () => addDeed(P(), 'discovery'));
  ev.on('smelt', (res, n) => addDeed(P(), 'smelt', n || 1));
  ev.on('flag', k => { const w = DEEDS.flag[k]; if (w) addDeed(P(), 'flag', w); });
  ev.on('raid', (kind) => {
    if (kind !== 'won') return; const p = P(); if (!p) return;
    addDeed(p, 'raid');
    for (const st of [p.held?.(), ...(p.armor || [])]) if (st && imbuable(st) && (ITEMS[st.id]?.durability || ITEMS[st.id]?.armor)) {   // the gear that held the line earns its mark
      const e = st.ess ? { ...st.ess } : { v: 1, o: 'made', t: 0, a: {} };
      const d = new Set(e.d || []); if (d.size < 3) { d.add('raid_tested'); e.d = [...d]; st.ess = e; }
    }
  });
  ev.on('mine', (was, x, y, z) => { const d = BLOCKS[was]; if (d?.crop !== undefined && x !== undefined) baseMap.bump(game.world?.dim | 0, x, y, z, 0.3, game.ticks | 0); });   // harvests
}
// abilities (rare, bounded): warding armour, mending touch; ember edge / nightbite live in enchant.js damageBonus
HOOKS.playerHurt.push((p, amount) => {
  let n = 0; for (const a of p.armor || []) if (hasAbility(a, 'warding')) n++;
  return n ? amount * Math.pow(0.95, Math.min(3, n)) : undefined;
});
function mendStep(ps) {
  for (const p of ps) for (const st of [p.held?.(), ...(p.armor || [])]) if (st?.dmg > 0 && hasAbility(st, 'mending_touch')) st.dmg--;
}
// the enchanting table reads the place and the base: a powerful base deepens it like collected wealth
export function enchantFieldAt(game, x, y, z) {
  const f = auraOf(game).at(x, y, z), home = baseMap.at(game.world, x, y, z, game.ticks | 0).power;
  if (!(home > 0.02)) return f;
  return { ...f, power: +(1 - (1 - (f.power || 0)) * (1 - 0.6 * home)).toFixed(4), mag: Math.max(f.mag, 0.06) };
}

// ---- books (src/magic/books.js): generated chests hold some, rarer in stranger places; the table can write them
export const BOOK_LOOT = { CHANCE: 0.3 };
HOOKS.loot.push((game, be, x, y, z) => {
  const items = be.items; if (!Array.isArray(items)) return;
  const u = k => hash3(x, y + k, z, (game.seed | 0) + 6007);
  if (u(0) >= BOOK_LOOT.CHANCE) return;
  const c = natCtx.of(game, x, y, z), depth = Math.max(0, c.surf - y);
  const tier = c.dim ? 3 : c.crystal || c.colossal ? 3 : c.site === 'sanctum' || c.site === 'deep_city' ? 3 : c.site || depth > 60 ? 2 : depth > 10 ? 1 : 0;
  const slot = items.findIndex((s, i) => !s && i >= Math.floor(u(1) * items.length)); const at = slot >= 0 ? slot : items.indexOf(null);
  if (at >= 0) items[at] = lootBook(u(2), tier, Math.floor(u(3) * 1e9));
});
// what an enchanting table at (x, y, z) can write into an empty book, with the process power behind it:
// [{ cat, result, levels, lapis, glyphs }] (the UI shows them beside the classic offers)
export function bookOffersAt(game, x, y, z, shelves, seed = 0) {
  const f = enchantFieldAt(game, x, y + 1, z), p = game.player;
  const pr = processAt(game, x, y, z, p, []);
  return bookOffers({ field: f, shelves, power: pr.home?.power || 0, flasks: pr.around?.flasks || 0 }, pr.s, seed);
}
let mobPool = false;

// ---- the system
let life = freshLifeState(), slept = new WeakSet();
export const AuraSystem = system({
  name: 'aura',
  tick(game) {
    G = game;
    const a = auraOf(game), t = game.ticks | 0;
    CLOCK.now = t;
    if (a instanceof AuraField) a.softUntil = performance.now() + 2;   // cold fields within ~2 ms a tick (field.js soft)
    if (pendingDrains) { a.loadDrains(pendingDrains); pendingDrains = null; }
    if (B.athanor !== undefined && BLOCKS[B.athanor].onUse !== athanorUse) BLOCKS[B.athanor].onUse = athanorUse;
    if (!recipesAdded && t % 200 === 1) loadRecipes();
    if (!mobPool && typeof document !== 'undefined' || !mobPool && game.sessions) { mobPool = true; import('../entities.js').then(m => setPool('bestiary', () => Object.keys(m.MOBS || {}))).catch(() => {}); }   // the creatures a bestiary can describe
    if (game.events?.on && !slept.has(game.events)) { slept.add(game.events); game.events.on('sleep', () => onSleep(game)); onDeeds(game); }
    const ps = playersOf(game);
    // its steps in the tick's budget telemetry (src/budget.js: 'aura.<step>' max per report)
    const BG = game.budget; let tq = BG ? performance.now() : 0;
    const lap = BG ? (k) => { const n = performance.now(); if (n - tq > 0.05) BG.rec('aura.' + k, n - tq, true); tq = n; } : () => {};
    lap('setup');
    if (t % 10 === 0) for (const p of ps) if (p?.pos && p.onGround !== false) tread(life, p.pos.x, p.pos.z);
    if (t % 100 === 0) a.recover();
    lap('recover');
    const rng = mulberry(((game.seed | 0) * 31 + t) >>> 0);
    if (t % 20 === 0) for (const p of ps) if (p?.pos && game.world?.dim !== 1) lifeStep(game.world, a, p.pos.x, p.pos.y, p.pos.z, rng, life, t, game.seed | 0);
    lap('life');
    if (t % 40 === 7) bold(game, a, ps);
    lap('bold');
    if (t % 200 === 113) chargeStep(game, a, ps);
    if (t % 200 === 157) mendStep(ps);
    lap('charge+mend');
    if (t % 200 === 61) for (const p of ps) for (const st of [...(p.inv || []), ...(p.offhand || [])]) if (st && perishable(st.id)) { stamp(st, t); rotAway(st, t); }   // food in hand ages at the normal rate
    if (t % 10 === 0) {   // know the base before anyone crafts; a first scan of a new area is heavy, so it runs in idle time
      const warm = () => { for (const p of ps) if (p?.pos) baseMap.prewarm(game.world, p.pos.x, p.pos.y, p.pos.z); };
      if (typeof game.idle === 'function') game.idle(warm, 'aura-prewarm'); else warm();
    }
    lap('rot+prewarm');
    if (t % 200 === 97) census(game, ps);
    lap('census');
    if (t % 200 === 13) {
      restStep(game);
      for (const p of ps) { const h = p.held?.(); if (h && imbuable(h)) imbue(h, a.at(p.pos.x, p.pos.y + 1, p.pos.z), AURA.USE); }
    }
    if (typeof document !== 'undefined') {
      if (t % 40 === 21) notice(game, rng);
      if (t % 600 === 300) roomTone(game, rng);
    }
    lap('rest+notice');
  },
  onNeighbor(game, x, y, z, old, b, isNb) {
    if (isNb) return;
    const a = auraOf(game);
    baseMap.change(game.world?.dim | 0, x, y, z, old, b);
    if (blockChanged(game, x, y, z, old, b)) a.invalidate(x, y, z); else a.invalidate(x, y, z, old, b);
  },
  save() {
    const a = G?.aura;
    return { v: 2, life: saveLife(life), drains: a instanceof AuraField ? a.saveDrains() : [], ess: essMap.save(), charge: [...charges].filter(([, c]) => c >= 0.01).map(([k, c]) => [k, +c.toFixed(4)]), act: baseMap.saveActivity(G?.ticks | 0), kept: baseMap.saveKept(G?.ticks | 0) };
  },
  load(o) { life = loadLife(o?.life); pendingDrains = o?.drains || []; essMap.load(o?.ess); charges = new Map(o?.charge || []); natCtx.clear(); baseMap.clear(); baseMap.loadActivity(o?.act, 0); baseMap.loadKept(o?.kept, 0); surrCache.clear(); },
});
let pendingDrains = null;
// dark places embolden hostiles a little (e.bold, read by entities.js); evil places make them deadly (Leif: "make
// the monsters deadly or feel deadly and powerful"): e.evilK 0..1 (src/magic/polarity.js evilAt) quickens them
// (bold), hardens their blows (dread.js playerHurt hook, at most x1.5) and is the mob-art lane's cue for glowing
// eyes and size
export const EVIL_MOB = { BOLD: 0.25, HIT: 0.5 };
function bold(game, a, ps) {
  const evilAt = SERVICES.power?.evilAt;
  for (const e of game.entities?.list || []) {
    if (!e.def?.hostile || e.dead) continue;
    if (!ps.some(p => Math.abs(p.pos.x - e.pos.x) < 40 && Math.abs(p.pos.z - e.pos.z) < 40)) { if (e.bold) e.bold = 1; if (e.evilK) e.evilK = 0; continue; }
    const f = a.soft ? a.soft(e.pos.x, e.pos.y + 0.5, e.pos.z) : a.at(e.pos.x, e.pos.y + 0.5, e.pos.z); if (!f) continue;   // cold past the budget: keeps its last boldness
    let ev = 0; if (evilAt) { try { ev = evilAt(game, e.pos.x, e.pos.y, e.pos.z, true).evil; } catch { ev = 0; } }
    e.evilK = ev >= 0.1 ? +ev.toFixed(3) : 0;
    e.bold = f.dark > 0.1 || e.evilK ? +(1 + AURA.BOLD * f.dark + EVIL_MOB.BOLD * e.evilK).toFixed(3) : 1;
  }
}
// tests and tools: the live life state
export const lifeState = () => life;
export function resetAura() { life = freshLifeState(); G = null; essMap.load(null); charges = new Map(); natCtx.clear(); pending = null; baseMap.clear(); baseMap.act.clear(); baseMap.kept.clear(); surrCache.clear(); }
export const essenceMap = () => essMap;
export const chargeMap = () => charges;
