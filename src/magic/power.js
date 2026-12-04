// Power: what you have done stacks into what you make (Leif: "everything you build and all experience you have and
// all monsters you kill and all bases you take over and everything you do is added to your pot, and when you build
// things next your power level is in this block or thing you smelt ... So it stacks.").
//
//  pot      per player (player.pot, saved with the player, so each MP player has their own): deeds add points with
//           a log curve (grows forever, slowly); baseline(pot) in 0..1 is the player's power level
//  process  when smelting or crafting: the BASE around the station (src/magic/base.js: everything built there,
//           its installations and what goes on in it; the dominant term), the personal baseline (small), the area field at the station (good, dark, wealth), what stands
//           around it (fire, lava, anvil or smithing table, a working smith folk, bookshelves, elixir flasks), the
//           inputs' own power and the station's history -> a score 0..1, stored on the output's essence (ess.p) so it
//           chains down the production line (ore in a strong forge -> ingots -> tools)
//  outcome  crafted gear rolls (seeded per craft) small bonus stats within caps, rare deeds (named marks) and rare
//           abilities tied to aspects; failure is never worse than classic, power 0 is exactly classic
// Bonuses: at most +25% on a stat at the far end, abilities rare. Pure logic (no document, no three.js).
import { shelfLike } from '../shelflook.js';
import { BLOCKS, ITEMS } from '../blocks.js';
import { hash3, seedFromString } from '../noise.js';
import { powerOf } from './emanation.js';
import { essPower, topEss } from './essence.js';

// ---- the pot
export const DEEDS = {
  place: 1,          // x block value (1 + 20 x wealth power + essence)
  xp: 0.5,           // per experience point
  kill: 5, boss: 500, raid: 200, trade: 3, discovery: 20, house: 50, smelt: 0.5, craft: 1,
  rescue: 25, leadership: 80, feast: 60,   // saving villagers in sight, rising as their leader, village feasts of thanks
  flag: { house: 50, boss: 500, raidWon: 200, crystals: 150, enchanted: 10, smithed: 15, brewed: 5, voidGate: 200, emberGate: 100, visited1: 100, visited2: 200, disc: 5, brushed: 5, undying: 30 },
};
export const POT_K = 50, POT_C = 8;   // baseline = L / (L + C), L = ln(1 + points / K): 50 pts 0.08, 5k 0.37, 1M 0.55
export const baselineOf = pts => { const L = Math.log(1 + Math.max(0, pts || 0) / POT_K); return +(L / (L + POT_C)).toFixed(4); };
export function potOf(p) { if (!p) return null; if (!p.pot || typeof p.pot !== 'object') p.pot = { v: 1, pts: 0, by: {} }; return p.pot; }
export function addDeed(p, kind, amount = 1) {
  const pot = potOf(p); if (!pot || !(amount > 0)) return 0;
  const w = typeof DEEDS[kind] === 'number' ? DEEDS[kind] : 1, add = w * amount;
  pot.pts = +(pot.pts + add).toFixed(3); pot.by[kind] = +((pot.by[kind] || 0) + add).toFixed(3);
  return add;
}
export const baseline = p => baselineOf(p?.pot?.pts);
// what placing a block adds: its value (wealth power, carried essence)
export const placeValue = (id, ess) => 1 + 20 * powerOf(id) + 400 * essPower(ess);

// ---- process power at a station
const FIRE = /^campfire$|^fire_\d|^kiln_lit$|^blast_kiln_lit$|^smoke_oven_lit$|fireplace|hearth/;
const SMITHY = /^anvil$|_anvil$|^smithing_table$/;
export const SMITH_PROFS = new Set(['armorer', 'toolsmith', 'weaponsmith']);
// what stands around (x, y, z): a 9x5x9 scan (only at craft time or once per station refresh)
export function surroundings(world, x, y, z, entities) {
  const o = { fire: 0, lava: 0, smithy: 0, shelves: 0, flasks: 0, smith: 0 };
  for (let dy = -2; dy <= 2; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
    const b = world.get(x + dx, y + dy, z + dz); if (b <= 0) continue;
    const n = BLOCKS[b]?.name || '';
    if (FIRE.test(n)) o.fire++;
    else if (n === 'lava' || /^lava_/.test(n)) o.lava++;
    else if (SMITHY.test(n)) o.smithy++;
    else if (shelfLike(n) === 'bookshelf') o.shelves++;
    else if (/^set_elixir_/.test(n)) o.flasks++;
  }
  for (const e of entities || []) if (e?.folk && SMITH_PROFS.has(e.folk.prof) && !e.dead && Math.abs(e.pos.x - x) < 8 && Math.abs(e.pos.z - z) < 8 && Math.abs(e.pos.y - y) < 4) o.smith++;
  return o;
}
// the base around the station (src/magic/base.js) is the dominant term; the personal pot a small modifier
export const PROCESS = { HOME: 0.5, BASE: 0.1, GOOD: 0.08, DARK: 0.05, WEALTH: 0.07, FIRE: 0.06, LAVA: 0.08, SMITHY: 0.05, SMITH: 0.08, SHELF: 0.005, SHELF_MAX: 0.04, FLASK: 0.02, FLASK_MAX: 0.06, INPUT: 0.15, HISTORY: 0.04 };
// -> { s: 0..1, parts } (s = 0 at a bare station for a new player: classic)
export function processScore({ home = 0, base = 0, field = null, around = null, inputP = 0, made = 0 }) {
  const P = PROCESS, a = around || {}, f = field || {};
  const parts = {
    home: P.HOME * home, base: P.BASE * base, good: P.GOOD * (f.good || 0), dark: P.DARK * (f.dark || 0), wealth: P.WEALTH * (f.power || 0),
    fire: a.fire ? P.FIRE : 0, lava: a.lava ? P.LAVA : 0, smithy: a.smithy ? P.SMITHY : 0, smith: a.smith ? P.SMITH : 0,
    shelves: Math.min(P.SHELF_MAX, P.SHELF * (a.shelves || 0)), flasks: Math.min(P.FLASK_MAX, P.FLASK * (a.flasks || 0)),
    input: P.INPUT * inputP, history: P.HISTORY * Math.min(1, Math.log10(1 + (made || 0)) / 3),
  };
  let s = 0; for (const k in parts) s += parts[k];
  return { s: +Math.min(1, s).toFixed(4), parts };
}
// chaining: a strong process on strong inputs is stronger still (never above 1); quantized to 0.05 so the
// outputs of one forge stack together
export { chainP } from './essence.js';
export const inputPower = inputs => { let m = 0, n = 0; for (const s of inputs || []) if (s) { n++; m += topEss(s)?.p || 0; } return n ? m / n : 0; };   // the item each input gives

// ---- outcomes on crafted gear
export const OUTCOME = { STAT_MAX: 0.25, STAT_CHANCE: 0.6, DEED_CHANCE: 0.3, DEEDS_MAX: 2, ABILITY_CHANCE: 0.15 };
// named marks a thing can earn (from how it was made, or later from what it went through)
export const DEED_MARKS = {
  forged_in_flame: { glyph: 'ᚦ', when: o => o.around?.fire && o.around?.lava },
  smith_blessed: { glyph: 'ᛗ', when: o => o.around?.smith },
  hearth_made: { glyph: 'ᛟ', when: o => (o.field?.good || 0) > 0.4 },
  shadow_tempered: { glyph: 'ᛞ', when: o => (o.field?.dark || 0) > 0.4 },
  lore_bound: { glyph: 'ᛚ', when: o => (o.around?.shelves || 0) >= 6 },
  raid_tested: { glyph: 'ᚱ', when: () => false },          // earned in a won raid (aura.js), never at the bench
};
// rare abilities by the dominant aspect of the place and the inputs (bounded, read by enchant.js / aura.js hooks)
export const ABILITIES = {
  ember_edge: { from: ['warmth'], gear: d => d.tool === 'sword' || d.tool === 'axe', glyph: 'ᚲ' },   // +1 melee damage unless the target is fireproof
  nightbite: { from: ['dark', 'decay'], gear: d => d.tool === 'sword' || d.tool === 'axe', glyph: 'ᛜ' },   // +1 melee damage against the living (not the undead)
  warding: { from: ['ward', 'comfort'], gear: d => !!d.armor, glyph: 'ᛉ' },                         // worn: incoming damage x0.95 per piece (max 3)
  mending_touch: { from: ['life', 'mend', 'lore'], gear: d => !!d.durability, glyph: 'ᛒ' },          // held or worn: mends 1 every 10 s
  keen_sight: { from: ['light', 'sight', 'luck'], gear: d => DIGS.has(d.tool), glyph: 'ᛊ' },        // tools: +5% dig speed
};
const DIGS = new Set(['pick', 'axe', 'shovel', 'hoe']);
// roll the outcome for crafted gear `st` at process power P; mutates st.ess (adds p, f, d, k). Deterministic per seed.
export function rollOutcome(st, P, ctx = {}, seed = 0) {
  const d = ITEMS[st?.id]; if (!d || !(d.durability || d.armor) || !(P > 0)) return st;
  const r = k => hash3(seed | 0, k, st.id | 0, 9157);
  const f = {};
  for (const [i, k] of ['dur', 'spd', 'dmg'].entries()) {
    if (k === 'spd' && !d.speed && !DIGS.has(d.tool)) continue;
    if (k === 'dmg' && !d.damage) continue;
    if (r(i) < OUTCOME.STAT_CHANCE * P) f[k] = +(1 + OUTCOME.STAT_MAX * P * (0.3 + 0.7 * r(10 + i))).toFixed(3);
  }
  const deeds = [];
  for (const [k, m] of Object.entries(DEED_MARKS)) if (deeds.length < OUTCOME.DEEDS_MAX && m.when(ctx) && r(20 + deeds.length + k.length) < OUTCOME.DEED_CHANCE * P) deeds.push(k);
  let ability = null;
  if (r(40) < OUTCOME.ABILITY_CHANCE * P * P) {
    const asp = ctx.aspects || {};
    const fit = Object.entries(ABILITIES).filter(([, A]) => A.gear(d)).map(([k, A]) => [k, A.from.reduce((s, a) => s + (asp[a] || 0), 0)]).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    if (fit.length && fit[0][1] > 0) ability = fit[0][0];
  }
  const e = st.ess ? { ...st.ess } : { v: 1, o: 'made', t: 0, a: {} };
  e.p = Math.round(P * 20) / 20;
  if (Object.keys(f).length) e.f = f;
  if (deeds.length) e.d = deeds;
  if (ability) e.k = ability;
  st.ess = e;
  return st;
}
export const craftSeed = (inputs, salt = 0) => seedFromString(JSON.stringify((inputs || []).map(s => { const e = s && topEss(s); return s ? [s.id, e?.p || 0, e?.o || 0] : 0; })) + ':' + salt) >>> 0;
export { powerFactors } from './whisper.js';   // statDef reads it (dependency-free there)
export const hasAbility = (st, k) => st?.ess?.k === k || st?.ess?.k2 === k;   // k2: the forge chain's stacked ability (src/magic/forge.js)
