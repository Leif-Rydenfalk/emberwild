// Great furnaces and empowered metal (Leif 2026-11-29: "the furnace should actually work. Having lava and huge
// structures around furnaces makes them a lot stronger, and you can build bigger furnaces by surrounding furnaces
// with lava and power, making them better and giving ability to the smelted ore: legendary powerful evil and/or good
// ore." ... "keep them as ideas, not as law. We must feel what is balanced and fun. And keep the core Minecraft normal.")
//
//  strength  DYNAMIC (Leif 2026-11-29: "A shell is what exactly? ... Make it dynamic"): no shell, no tier thresholds.
//            The one surroundings model (src/works/surround.js, profile 'forge' in src/works/machines.js) reads what
//            stands around a kiln (lava and fire by it and near it, walls and roof of any masonry, a chimney, bellows,
//            anvils, other kilns, shelves and racks, holy and dark things) and the place's power and lean, and gives
//            one continuous strength S 0..1. Something must burn by it, or it is exactly a classic kiln. The names
//            (Hot kiln, Forge, Great furnace, Legend forge / Hellforge / Sunforge) are only labels on S (tier = the
//            label's index). Cached per kiln, dropped when a block changes within reach.
//  smelt     faster (need), more items per fuel (burnMul), a chance of one more ingot from ore (yield), more
//            experience, all on S; from the Forge label up it smelts what plain kilns cannot (GREAT_SMELT)
//  empower   ore smelted at a Forge or above may come out with a forge grade (ess.fg 1..4) and a polarity (ess.pol): lava, soul
//            fire, skulls and evil ground pull it dark (power with a price: carried, it gnaws your hunger); beacons,
//            gold, altars, candles and holy ground pull it bright. Rare at the top.
//  chain     the thing remembers each step (ess.ch: [step, grade, pol sign, where]): m mined (a deep, cursed or holy
//            ore), s smelted, c crafted in a place of power, e enchanted there. The steps stack with a diminishing
//            cap: L = 1 - prod(1 - w * s) -> gear factors 1 + LEGEND_MAX * L (ess.L), read by whisper.js powerFactors
//            next to the bench outcome. Modest for most (one step ~ +5..15%), extraordinary only when every step
//            was strong (about +55%), and the enchanting step can lift one enchantment past its classic top.
// Pure (no document, no three.js); node tests drive it with a fake world.
import { BLOCKS, ITEMS, BY_NAME } from '../blocks.js';
import { hash3 } from '../noise.js';
import { scanAround, groundOf, leanAround, roleOf, clearRoles, StationCache } from '../works/surround.js';
import { machineOf, labelFor, PROFILES } from '../works/machines.js';

export const FORGE = {
  SCAN_TTL: 200,
  NEED_MIN: 0.2,                    // never faster than a fifth of the classic time
  HEAT_PER_S: 4,                    // heat = 4 x S (S the forge's strength 0..1): need = base / (1 + 2 S)
  YIELD: 0.35, YIELD_POW: 1.5,      // chance of one more ingot from ore at a Forge or above: 0.35 x S^1.5
  // empowerment: chance the ore reaches the forge's own grade (EMP0 + EMP_S x S); else one grade lower at half of the rest
  EMPOWER: [0, 0, 0.3, 0.3, 0.28], EMP0: 0.15, EMP_S: 0.2, EMPOWER_INPUT: 0.12,   // + this x the ore's own tier / 3 (deep, cursed, holy ore)
  LEGEND_MAX: 0.6,                  // the chain's cap on gear factors (on top of the bench's +25%)
  W: { m: 0.3, s: 0.6, c: 0.5, e: 0.4 },
  NAMES: PROFILES.forge.labels.map(l => l[1]),
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// ---- what stands around a kiln: the one surroundings model every station reads (src/works/surround.js)
export const scanForge = scanAround;
export { groundOf, roleOf as kindOf, clearRoles as clearKinds };
export const leanOf = leanAround;
// everything about one forge: { tier (label index 0..4), S (0..1), heat, lean, power, label, meter, next, parts, s }
// pp: the placePower reading at the kiln (src/works/place.js): what the place looks like and is made of
export function forgeOf(get, x, y, z, place = null, pp = null) {
  const s = scanAround(get, x, y, z);
  s.deco = pp?.power || 0; s.ppol = pp?.polarity || 0;
  const r = machineOf('forge', s, place);
  return { tier: r.tier, S: r.S, heat: +(FORGE.HEAT_PER_S * r.S).toFixed(4), lean: r.lean, power: r.power, label: r.label, meter: r.meter, next: r.next, parts: r.parts, s };
}
export const forgeName = f => !f?.tier ? FORGE.NAMES[0] : labelFor('forge', f.S ?? PROFILES.forge.labels[f.tier][0], f.lean || 0);

// ---- the cache: one record per kiln, dropped when a block changes within reach
export class ForgeCache {
  constructor(c = null) { this.c = c || new StationCache(FORGE.SCAN_TTL); }
  get(dim, x, y, z, now, make) { return this.c.get('forge', dim, x, y, z, now, make); }
  touch(dim, x, y, z) { this.c.touch(dim, x, y, z); }
  clear() { this.c.clear(); }
}

// ---- smelting
// ticks one item needs at this forge (base = the station's classic time)
export const needOf = (f, base = 200) => !f?.tier ? base : Math.max(Math.round(base * FORGE.NEED_MIN), Math.round(base / (1 + 0.5 * f.heat)));
// items per fuel, as a factor (a hot forge wastes less)
export const burnMulOf = f => !f?.tier ? 1 : +Math.min(2, 1 + 0.25 * f.heat).toFixed(3);
export const xpMulOf = f => !f?.tier ? 1 : +(1 + (f.S ?? 0.25 * f.tier)).toFixed(3);
export const yieldOf = f => (f?.tier || 0) < 2 ? 0 : +(FORGE.YIELD * Math.pow(f.S ?? 0.25 * f.tier, FORGE.YIELD_POW)).toFixed(4);
// what only a forge smelts: input name -> [output name, count, min tier] (used only when the classic table has no recipe)
export const GREAT_SMELT = {
  raw_iron_block: ['iron_ingot', 9, 2], raw_gold_block: ['gold_ingot', 9, 2], raw_copper_block: ['copper_ingot', 9, 2],
  buried_slag: ['embersteel_scrap', 1, 3], magma_rock: ['obsidian', 1, 2], ancient_bone_block: ['bone_meal', 9, 2],
};
const byName = n => BY_NAME[n];
const gsIds = new Map();
// -> { out, n } or null
export function greatRecipe(inId, tier) {
  const n = ITEMS[inId]?.name; const r = n && GREAT_SMELT[n]; if (!r || tier < r[2]) return null;
  let out = gsIds.get(r[0]); if (out === undefined) { out = byName(r[0]) ?? -1; gsIds.set(r[0], out); }
  return out >= 0 ? { out, n: r[1] } : null;
}

// ---- empowerment at the forge
const ORE_OUT = /_ingot$|_scrap$|^skycrystal$|^azurite$|^verdant|^sunshard$|^lumen/;
export const empowerable = outId => ORE_OUT.test(ITEMS[outId]?.name || '');
const POL_SIGN = p => p <= -0.25 ? -1 : p >= 0.25 ? 1 : 0;
const qPol = p => Math.round(clamp(p, -1, 1) * 4) / 4;
const INPUT_POL = { haunted: -1, cursed: -1, evil: -1, void: -0.5, ember: -0.5, holy: 1, blessed: 1, crystal: 0.5 };
// where a mined ore came from, as a chain word
const mineWhere = e => e.o === 'deep' || e.o === 'cave' || e.o === 'cavern' ? 'deep' : e.o === 'holy' || e.o === 'blessed' || e.o === 'crystal' ? 'holy' : e.o === 'ember' ? 'ember' : e.o === 'void' ? 'void' : e.o === 'haunted' || e.o === 'cursed' || e.o === 'evil' || e.o === 'city' ? 'cursed' : e.o === 'ruin' ? 'ruin' : null;
// the grade one smelted item reaches: 0 (plain) .. 4; r = a 0..1 roll, inT = the ore's own tier 0..3
export function gradeRoll(tier, r, inT = 0, S = undefined) {
  if (tier < 2) return 0;
  const odds = (S === undefined ? FORGE.EMPOWER[tier] : FORGE.EMP0 + FORGE.EMP_S * clamp(S, 0, 1)) + FORGE.EMPOWER_INPUT * clamp(inT, 0, 3) / 3;
  if (r < odds) return tier;
  if (r < odds + (1 - odds) * 0.5) return tier - 1;
  return 0;
}
// the essence of one smelted item at forge f: base = what the plain kiln would give (may be null), inEss = the
// ore's essence, roll = 0..1. Returns the essence to use (base itself when nothing changes: classic stays classic)
export function empowerEss(base, inEss, f, roll, outId) {
  if (!f || f.tier < 2 || !empowerable(outId)) return base;
  const inT = inEss?.t | 0, g = gradeRoll(f.tier, roll, inT, f.S);
  if (!g) return base;
  const inPol = typeof inEss?.pol === 'number' ? inEss.pol : INPUT_POL[inEss?.o] || 0;
  const pol = qPol(0.75 * f.lean + 0.25 * inPol);
  const ch = [];
  const mw = inEss && inT > 0 ? mineWhere(inEss) : null;
  if (mw) ch.push(['m', inT, POL_SIGN(inPol), mw]);
  ch.push(['s', g, POL_SIGN(pol), f.tier === 4 ? (pol <= -0.25 ? 'hell' : pol >= 0.25 ? 'sun' : 'legend') : f.tier === 3 ? 'great' : 'forge']);
  const e = base ? { ...base } : { v: 1, o: 'made', t: 0, a: {} };
  e.fg = Math.max(g, e.fg || 0);
  if (pol) e.pol = pol; else delete e.pol;
  e.ch = ch;
  return e;
}

// ---- the chain: strength of one step, the stacked legend, gear factors
export const stepS = st => clamp((st[1] || 0) / 4, 0, 1) * (0.7 + 0.3 * Math.abs(st[2] || 0));
export function legendOf(ch) {
  let keep = 1;
  for (const st of ch || []) keep *= 1 - (FORGE.W[st[0]] || 0) * stepS(st);
  return +clamp(1 - keep, 0, 1).toFixed(4);
}
// gear factors from a legend 0..1 (each >= 1; a boat or a cart reads spd as its speed)
export function legendFactors(L, d = null) {
  if (!(L > 0)) return null;
  const x = +(1 + FORGE.LEGEND_MAX * L).toFixed(3), o = { dur: x };
  if (!d || d.damage) o.dmg = x;
  if (!d || d.speed || d.tool || d.vehicle || d.boat || d.cart) o.spd = +(1 + 0.6 * FORGE.LEGEND_MAX * L).toFixed(3);   // speed grows slower
  if (!d || d.armor) o.tgh = +(3 * L).toFixed(2);   // armour toughness points
  return o;
}
const MAX_STEPS = 6;
// join the inputs' chains for a crafted thing: the strongest metal's chain carries (others do not add up: one
// strong ingot is not three)
export function bestChain(inputs) {
  let best = null, bl = -1;
  for (const s of inputs || []) { const ch = s?.ess?.ch; if (!ch) continue; const l = legendOf(ch); if (l > bl) { bl = l; best = s.ess; } }
  return best;
}
// grade of a crafting or enchanting place: P = process power 0..1, place = placeAt record
export function placeGrade(P, place) {
  const v = clamp(0.6 * (P || 0) + 0.5 * Math.max(place?.evil || 0, place?.holy || 0) + 0.3 * (place?.home || 0), 0, 1);
  return v >= 0.8 ? 4 : v >= 0.6 ? 3 : v >= 0.4 ? 2 : v >= 0.25 ? 1 : 0;
}
const placeWord = place => (place?.evil || 0) >= 0.35 ? 'cursed' : (place?.holy || 0) >= 0.35 ? 'holy' : (place?.home || 0) >= 0.3 ? 'home' : 'power';
const placeLean = place => clamp((place?.holy || 0) - (place?.evil || 0) + 0.3 * (place?.pol || 0), -1, 1);
// the crafting step: st is the crafted output (its ess already made by craftedEss); inputs the grid; P the process
// power; place the placeAt record. Mutates st.ess (ch, fg, pol, L) and st.name for named gear. -> true when changed
export function craftStep(st, inputs, P, place, seed = 0) {
  const d = ITEMS[st?.id]; if (!d) return false;
  const src = bestChain(inputs), g = placeGrade(P, place);
  if (!src && g < 2) return false;   // only metal of a forge, or a strong place, carries
  const ch = (src?.ch || []).slice(-MAX_STEPS + 1);
  const lean = placeLean(place);
  if (g > 0) ch.push(['c', g, POL_SIGN(lean), placeWord(place)]);
  if (!ch.length) return false;
  const e = st.ess ? { ...st.ess } : { v: 1, o: 'made', t: 0, a: {} };
  e.ch = ch;
  e.fg = Math.max(src?.fg || 0, g >= 3 ? g - 1 : 0) || undefined; if (!e.fg) delete e.fg;
  const pol = qPol(0.6 * (src?.pol || 0) + 0.4 * lean); if (pol) e.pol = pol; else delete e.pol;
  const gear = !!(d.durability || d.armor || d.boat || d.cart || d.vehicle);
  if (gear) {
    const L = legendOf(ch); if (L > 0) e.L = L; else delete e.L;
    // a second, stacked ability on the strongest gear (the bench's own stays): dark and bright choose
    if (L >= 0.45 && !e.k2) { const k2 = pickAbility(d, e.pol || 0, e.k, seed); if (k2) e.k2 = k2; }
  }
  st.ess = e;
  if (gear && d.maxStack === 1) { const nm = legendName(st); if (nm) st.name = nm; }
  return true;
}
const DARK_AB = ['nightbite', 'ember_edge'], LIGHT_AB = ['mending_touch', 'warding', 'keen_sight'];
const AB_FITS = { ember_edge: d => d.tool === 'sword' || d.tool === 'axe', nightbite: d => d.tool === 'sword' || d.tool === 'axe', warding: d => !!d.armor, mending_touch: d => !!d.durability, keen_sight: d => ['pick', 'axe', 'shovel', 'hoe'].includes(d.tool) };
function pickAbility(d, pol, have, seed) {
  const pool = (pol < 0 ? [...DARK_AB, ...LIGHT_AB] : pol > 0 ? [...LIGHT_AB, ...DARK_AB] : [...LIGHT_AB, ...DARK_AB]).filter(k => k !== have && AB_FITS[k](d));
  if (!pool.length) return null;
  return pol ? pool[0] : pool[Math.floor(hash3(seed | 0, d.id | 0, 3, 4111) * pool.length)];
}
// the enchanting step: after the table enchanted st (ench set), in a place of power. -> true when changed.
// A strong chain lifts one enchantment a level, past its classic top only at the very top (L >= 0.6).
export function enchantStep(st, P, place, maxOf = () => 5, seed = 0) {
  const d = ITEMS[st?.id]; if (!d || !st.ench || !(d.durability || d.armor)) return false;   // gear only (books stay classic)
  const e0 = st.ess, g = placeGrade(P, place);
  if (!e0?.ch && g < 2) return false;
  const e = e0 ? { ...e0 } : { v: 1, o: 'made', t: 0, a: {} };
  const ch = (e.ch || []).slice(-MAX_STEPS + 1);
  if (g > 0) ch.push(['e', g, POL_SIGN(placeLean(place)), placeWord(place)]);
  e.ch = ch;
  const L = legendOf(ch); if (d.durability || d.armor) e.L = L;
  st.ess = e;
  const r = hash3(seed | 0, d.id | 0, ch.length, 6271);
  if (r < L) {
    const keys = Object.keys(st.ench).sort((a, b) => st.ench[b] - st.ench[a] || (a < b ? -1 : 1));
    const k = keys.find(k => st.ench[k] < maxOf(k) + (L >= 0.6 ? 1 : 0));
    if (k) st.ench = { ...st.ench, [k]: st.ench[k] + 1 };
  }
  if (d.maxStack === 1) { const nm = legendName(st); if (nm) st.name = nm; }
  return true;
}
// a name for strong gear (minimal: one word before the classic name)
export function legendName(st) {
  const e = st?.ess, L = e?.L || 0; if (L < 0.3) return null;
  const pol = e.pol || 0, top = L >= 0.55;
  const w = pol <= -0.25 ? (top ? 'Hellforged' : 'Shadowforged') : pol >= 0.25 ? (top ? 'Sunforged' : 'Dawnforged') : (top ? 'Legendary' : 'Greatforged');
  const d = ITEMS[st.id]; return `${w} ${d?.display || (d?.name || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}`;
}
// rarity a forge record gives (stacking.js itemRarity): grade 2 rare, 3 epic, 4 legendary; gear by its legend
export function forgeRarity(e) {
  if (!e) return 0;
  const g = e.fg || 0, L = e.L || 0;
  return Math.max(g >= 4 ? 4 : g >= 3 ? 3 : g >= 2 ? 2 : g >= 1 ? 1 : 0, L >= 0.55 ? 4 : L >= 0.4 ? 3 : L >= 0.2 ? 2 : L > 0 ? 1 : 0);
}
// the price of dark power: what an evil forged thing gnaws while carried (provenance.js counts it like a cursed thing)
export const forgePrice = e => (e?.pol || 0) <= -0.5 && ((e.fg || 0) >= 3 || (e.L || 0) >= 0.4) ? 2 : (e?.pol || 0) <= -0.25 && ((e.fg || 0) >= 2 || (e.L || 0) >= 0.2) ? 1 : 0;
// what a smith (src/realm, villagers) gives for a thing over the classic price: 1 plain .. ~4 legendary (hook only)
export const smithValue = st => { const e = st?.ess; if (!e) return 1; return +(1 + 0.5 * (e.fg || 0) + 4 * (e.L || 0)).toFixed(2); };

// ---- words (tiplines.js): one line per step, minimal
const STEP = { m: 'mined', s: 'smelted', c: 'made', e: 'enchanted' };
const WHERE = { deep: 'in the deep', holy: 'in a holy place', ember: 'in the Ember Realm', void: 'in the Void', cursed: 'in a cursed place', ruin: 'in a ruin',
  forge: 'in a forge', great: 'in a great furnace', legend: 'in a legend forge', hell: 'in a hellforge', sun: 'in a sunforge', home: 'at a strong home', power: 'in a place of power' };
const GRADE = ['', '◦', '•', '●', '✦'];
export function forgeLines(e) {
  if (!e?.ch?.length) return [];
  const L = [];
  for (const st of e.ch) L.push({ text: `${GRADE[st[1] | 0] || '◦'} ${STEP[st[0]] || st[0]} ${WHERE[st[3]] || ''}`.trim(), color: st[2] < 0 ? '#c07ad8' : st[2] > 0 ? '#ffe08a' : '#ffb060', cls: 'mystic' });
  return L;
}
