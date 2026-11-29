// Great furnaces and empowered metal (Leif 2026-11-29: "the furnace should actually work. Having lava and huge
// structures around furnaces makes them a lot stronger, and you can build bigger furnaces by surrounding furnaces
// with lava and power, making them better and giving ability to the smelted ore: legendary powerful evil and/or good
// ore." ... "keep them as ideas, not as law. We must feel what is balanced and fun. And keep the core Minecraft normal.")
//
//  scan      what stands around a kiln (7x6x7 box + five chimney columns, ~350 reads): lava next to it and near it,
//            a lava moat, magma, soul fire, fire, the shell (bricks, stone bricks, cobble, obsidian, basalt, forge
//            bricks), the chimney height, anvils and smithing tables, linked furnaces, holy and dark things
//  heat      one number from the scan plus the place's power (polarity.js placeAt: field, base, evil, holy)
//  tier      0 kiln (exactly classic) .. 4 legend forge; T2+ needs a real shell, T3 a chimney, an anvil and lots of
//            lava, T4 a lava moat, a second furnace and a place of power. Cached per kiln, dropped when a block
//            changes within reach (onBlockChanged), rescanned at most every SCAN_TTL ticks
//  smelt     faster (need), more items per fuel (burnMul), a chance of one more ingot from ore (yield), more
//            experience; T2+ smelt what plain kilns cannot (GREAT_SMELT)
//  empower   ore smelted at T2+ may come out with a forge grade (ess.fg 1..4) and a polarity (ess.pol): lava, soul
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

export const FORGE = {
  BOX: 3, DY0: -2, DY1: 3, CHIMNEY: 10, SCAN_TTL: 200,
  HEAT: { LAVA_ADJ: 0.12, LAVA_ADJ_MAX: 4, LAVA: 0.025, LAVA_MAX: 24, MAGMA: 0.05, MAGMA_MAX: 6, SOUL: 0.06, SOUL_MAX: 4, FIRE: 0.04, FIRE_MAX: 4,
    SHELL: 0.006, SHELL_MAX: 100, CHIMNEY: 0.05, CHIMNEY_MAX: 6, ANVIL: 0.06, ANVIL_MAX: 2, FURNACE: 0.08, FURNACE_MAX: 4, MOAT: 0.2, MOAT_MIN: 10, POWER: 0.6 },
  TIERS: [
    null,
    { heat: 0.12, hot: 1 },   // something burning by it: lava, magma, soul fire or fire
    { heat: 0.6, shell: 20, lava: 2 },
    { heat: 1.3, shell: 45, lava: 6, chimney: 3, anvil: 1 },
    { heat: 2.0, shell: 70, lava: 10, chimney: 5, anvil: 1, moat: true, furnaces: 1, power: 0.45 },   // a forge alone lights its field to ~0.4: T4 wants a real place of power
  ],
  NEED_MIN: 0.2,                    // never faster than a fifth of the classic time
  YIELD: [0, 0, 0.08, 0.2, 0.33],   // chance of one more ingot from ore
  // empowerment: chance the ore reaches the forge's own grade; else one grade lower at half of the rest
  EMPOWER: [0, 0, 0.3, 0.3, 0.28], EMPOWER_INPUT: 0.12,   // + this x the ore's own tier / 3 (deep, cursed, holy ore)
  LEGEND_MAX: 0.6,                  // the chain's cap on gear factors (on top of the bench's +25%)
  W: { m: 0.3, s: 0.6, c: 0.5, e: 0.4 },
  NAMES: ['Kiln', 'Hot kiln', 'Forge', 'Great furnace', 'Legend forge'],
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// ---- what each block is to a forge (cached per id)
export const K = { NONE: 0, LAVA: 1, MAGMA: 2, SOUL: 3, SHELL: 4, FORGEBRICK: 5, FURNACE: 6, ANVIL: 7, HOLY: 8, DARK: 9, FIRE: 10 };
const kinds = new Map();
export function kindOf(id) {
  if (!(id > 0)) return 0;
  let k = kinds.get(id); if (k !== undefined) return k;
  const n = BLOCKS[id]?.name || '';
  k = /^lava($|_flow|_fall)/.test(n) ? K.LAVA
    : /^magma/.test(n) ? K.MAGMA
    : /^soul_(campfire|brazier|torch|fire|lantern)|^hanging_soul_lantern/.test(n) ? K.SOUL
    : n === 'forge_bricks' ? K.FORGEBRICK
    : /^(kiln|blast_kiln|smoke_oven)(_lit)?$/.test(n) ? K.FURNACE
    : /anvil$|^smithing_table$/.test(n) ? K.ANVIL
    : /^(beacon|gold_block|altar_stone|sunshard)$|^lumen_|^candle|[a-z]_candle$/.test(n) && !/skull/.test(n) ? K.HOLY
    : /^soul_anchor|skull|^bone_|_bone_block$/.test(n) ? K.DARK
    : /^fire_\d|^campfire$/.test(n) ? K.FIRE
    : /brick|^cobblestone$|^cobbled_|obsidian|basalt|blackstone|deepslate|^polished_|^stone$|soot_stone|duskstone/.test(n) && !/stairs|slab|wall|pane|fence/.test(n) ? K.SHELL
    : 0;
  kinds.set(id, k);
  return k;
}
export const clearKinds = () => kinds.clear();

// ---- the scan: get(x, y, z) -> block id
export function scanForge(get, x, y, z) {
  const o = { lavaAdj: 0, lava: 0, moat: 0, magma: 0, soul: 0, fire: 0, shell: 0, chimney: 0, anvil: 0, furnaces: 0, holy: 0, dark: 0 };
  const R = FORGE.BOX;
  for (let dy = FORGE.DY0; dy <= FORGE.DY1; dy++) for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    if (!dx && !dy && !dz) continue;
    const k = kindOf(get(x + dx, y + dy, z + dz)); if (!k) continue;
    const ch = Math.max(Math.abs(dx), Math.abs(dz));
    switch (k) {
      case K.LAVA: o.lava++; if (ch <= 1 && dy >= -1 && dy <= 1) o.lavaAdj++; if (ch >= 2 && dy <= 0 && dy >= -1) o.moat++; break;
      case K.MAGMA: o.magma++; break;
      case K.SOUL: o.soul++; break;
      case K.FIRE: o.fire++; break;
      case K.SHELL: o.shell++; break;
      case K.FORGEBRICK: o.shell += 2; o.magma += 0.5; break;
      case K.FURNACE: o.furnaces++; break;
      case K.ANVIL: o.anvil++; break;
      case K.HOLY: o.holy++; break;
      case K.DARK: o.dark++; break;
    }
  }
  // the chimney: the tallest run of shell straight above the kiln or one of its four neighbours
  for (const [cx, cz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    let h = 0;
    for (let dy = 1; dy <= FORGE.CHIMNEY; dy++) { const k = kindOf(get(x + cx, y + dy, z + cz)); if (k === K.SHELL || k === K.FORGEBRICK) h++; else if (h || dy > 2) break; }
    if (h > o.chimney) o.chimney = h;
  }
  o.magma = Math.floor(o.magma);
  return o;
}

// ---- heat and tier from a scan and the place's power (0..1)
export function heatOf(s, power = 0) {
  const H = FORGE.HEAT, m = (v, max) => Math.min(max, v || 0);
  return +(H.LAVA_ADJ * m(s.lavaAdj, H.LAVA_ADJ_MAX) + H.LAVA * m(s.lava, H.LAVA_MAX) + H.MAGMA * m(s.magma, H.MAGMA_MAX) + H.SOUL * m(s.soul, H.SOUL_MAX)
    + H.FIRE * m(s.fire, H.FIRE_MAX) + H.SHELL * m(s.shell, H.SHELL_MAX) + H.CHIMNEY * m(s.chimney, H.CHIMNEY_MAX) + H.ANVIL * m(s.anvil, H.ANVIL_MAX)
    + H.FURNACE * m(s.furnaces, H.FURNACE_MAX) + (s.moat >= H.MOAT_MIN ? H.MOAT : 0) + H.POWER * clamp(power, 0, 1)).toFixed(4);
}
export function tierOf(s, heat, power = 0) {
  let t = 0;
  for (let i = 1; i < FORGE.TIERS.length; i++) {
    const q = FORGE.TIERS[i];
    if (heat < q.heat) break;
    if (q.hot && (s.lava || 0) + (s.magma || 0) + (s.soul || 0) + (s.fire || 0) < q.hot) break;
    if (q.shell && s.shell < q.shell) break;
    if (q.lava && s.lava < q.lava) break;
    if (q.chimney && s.chimney < q.chimney) break;
    if (q.anvil && s.anvil < q.anvil) break;
    if (q.moat && !(s.moat >= FORGE.HEAT.MOAT_MIN)) break;
    if (q.furnaces && s.furnaces < q.furnaces) break;
    if (q.power && power < q.power) break;
    t = i;
  }
  return t;
}
// evil and holy ground: what the land is (a sanctum, a held ruin, the Ember Realm, blight) counts in full; what only
// the area field says (the forge's own bricks and fire light it) counts half
export function groundOf(place) {
  const ev = place?.evil || 0, ho = place?.holy || 0;
  if (place?.light === undefined) return { ev, ho };
  const net = Math.max(0, (place.light || 0) - (place.dark || 0)), netD = Math.max(0, (place.dark || 0) - (place.light || 0));
  return { ev: ev > netD + 0.01 ? ev : 0.5 * ev, ho: ho > net + 0.01 ? ho : 0.5 * ho };
}
// the place's lean: -1 dark .. 1 bright (lava and soul fire pull dark a little, evil ground a lot; holy ground and
// holy things bright)
export function leanOf(s, place = null) {
  // (a forge's own bricks, fire and anvil light the area field a little: lava and magma pull back the other way, so
  // a great furnace in an ordinary place is neither)
  const { ev, ho } = groundOf(place);
  const things = 0.08 * Math.min(5, s.holy || 0) - 0.08 * Math.min(5, s.dark || 0) - 0.06 * Math.min(4, s.soul || 0) - 0.01 * Math.min(16, s.lava || 0) - 0.015 * Math.min(6, s.magma || 0);
  return +clamp(ho - ev + things, -1, 1).toFixed(3);
}
// everything about one forge: { tier, heat, lean, power, s }
export function forgeOf(get, x, y, z, place = null) {
  const s = scanForge(get, x, y, z);
  const g = groundOf(place), power = clamp(Math.max(0.5 * (place?.mag || 0), place?.home || 0, g.ev, g.ho), 0, 1);
  const heat = heatOf(s, power), tier = tierOf(s, heat, power);
  return { tier, heat: tier ? heat : 0, rawHeat: heat, lean: leanOf(s, place), power, s };
}
export const forgeName = f => !f?.tier ? FORGE.NAMES[0] : f.tier === 4 ? (f.lean <= -0.35 ? 'Hellforge' : f.lean >= 0.35 ? 'Sunforge' : FORGE.NAMES[4]) : FORGE.NAMES[f.tier];

// ---- the cache: one record per kiln, dropped when a block changes within reach
export class ForgeCache {
  constructor() { this.m = new Map(); }
  key(dim, x, y, z) { return (dim | 0) + '|' + x + ',' + y + ',' + z; }
  get(dim, x, y, z, now, make) {
    const k = this.key(dim, x, y, z), c = this.m.get(k);
    if (c && now - c.t < FORGE.SCAN_TTL && !c.dirty) return c.f;
    const f = make(); this.m.set(k, { t: now, f, d: dim | 0, x, y, z });
    if (this.m.size > 4096) this.m.delete(this.m.keys().next().value);
    return f;
  }
  // a block changed: every kiln whose scan covers it rescans next tick
  touch(dim, x, y, z) {
    const R = FORGE.BOX + 1;
    for (const c of this.m.values()) if (c.d === (dim | 0) && Math.abs(c.x - x) <= R && Math.abs(c.z - z) <= R && y >= c.y + FORGE.DY0 - 1 && y <= c.y + FORGE.CHIMNEY + 1) c.dirty = true;
  }
  clear() { this.m.clear(); }
}

// ---- smelting
// ticks one item needs at this forge (base = the station's classic time)
export const needOf = (f, base = 200) => !f?.tier ? base : Math.max(Math.round(base * FORGE.NEED_MIN), Math.round(base / (1 + 0.5 * f.heat)));
// items per fuel, as a factor (a hot forge wastes less)
export const burnMulOf = f => !f?.tier ? 1 : +Math.min(2, 1 + 0.25 * f.heat).toFixed(3);
export const xpMulOf = f => 1 + 0.25 * (f?.tier || 0);
export const yieldOf = f => FORGE.YIELD[f?.tier || 0] || 0;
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
export function gradeRoll(tier, r, inT = 0) {
  if (tier < 2) return 0;
  const odds = FORGE.EMPOWER[tier] + FORGE.EMPOWER_INPUT * clamp(inT, 0, 3) / 3;
  if (r < odds) return tier;
  if (r < odds + (1 - odds) * 0.5) return tier - 1;
  return 0;
}
// the essence of one smelted item at forge f: base = what the plain kiln would give (may be null), inEss = the
// ore's essence, roll = 0..1. Returns the essence to use (base itself when nothing changes: classic stays classic)
export function empowerEss(base, inEss, f, roll, outId) {
  if (!f || f.tier < 2 || !empowerable(outId)) return base;
  const inT = inEss?.t | 0, g = gradeRoll(f.tier, roll, inT);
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
