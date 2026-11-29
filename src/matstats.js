// Per-stack material stats: the read path of src/materials.js, kept free of heavy imports (only blocks.js) so
// enchant.js, player.js and any worker can use it. stack.mat.f holds factors around the classic tier values.
import { ITEMS } from './blocks.js';
import { whisperFactors, powerFactors } from './magic/whisper.js';   // the stack's essence aspects (stack.ess, src/magic/essence.js)
import { identityFactors } from './magic/identity.js';   // a found thing's own make, age and trait (ess.i)

const BAND = 0.1;
// Leif: build the exact classic game first, then the advanced systems. While `variance` is off (the default) every
// tool and armour piece of a tier plays exactly the classic numbers, whatever wood or stone it was made of, and gear
// carries no material aspects. Crafting still records stack.mat (the material and its factors), so turning this on
// later needs no migration. The aura / essence whisper below is a separate system and is not gated here.
export const MATERIAL_FLAGS = { variance: false };
export const setMaterialVariance = on => { MATERIAL_FLAGS.variance = !!on; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// The item def as this stack plays it: classic base (balance.js, on the def) x the stack's material factors.
// Without stack.mat it is the def itself (zero cost). Cached per stack and mat object.
const views = new WeakMap();
export function statDef(stack) {
  if (!stack) return undefined;
  const d = ITEMS[stack.id]; if (!d) return d;
  const m = MATERIAL_FLAGS.variance ? stack.mat : null, es = stack.ess, wa = es?.a || stack.aura?.a, pf = powerFactors(es), idf = identityFactors(es?.i); if ((!m || !m.f) && !wa && !pf && !idf) return d;   // the stack's own essence (src/magic/essence.js)
  const c = views.get(stack); if (c && c.m === m && c.wa === wa && c.es === es) return c.v;
  const f = m?.f || {}, v = Object.create(d), wf = whisperFactors(wa) || { dur: 1, spd: 1, dmg: 1, ench: 1 };   // the whisper multiplies inside the band
  const inBand = (base, x) => clamp(Math.round(base * x), Math.ceil(base * (1 - BAND)), Math.floor(base * (1 + BAND)));   // integers never round out of the band
  if (d.durability) v.durability = Math.max(1, Math.round(inBand(d.durability, (f.dur ?? 1) * wf.dur) * (pf?.dur ?? 1) * (idf?.dur ?? 1)));   // process power on top of the band (<= +25%), the thing's own identity (0.88..1.15)
  if (d.speed) v.speed = +(d.speed * (f.spd ?? 1) * wf.spd * (pf?.spd ?? 1) * (idf?.spd ?? 1)).toFixed(3);
  if (d.damage) v.damage = +(d.damage * (f.dmg ?? 1) * wf.dmg * (pf?.dmg ?? 1) * (idf?.dmg ?? 1)).toFixed(2);
  const base = d.enchantability ?? CLASSIC_ENCH(d);
  if (base) v.enchantability = Math.max(1, Math.round(inBand(base, (f.ench ?? 1) * wf.ench) * (idf?.ench ?? 1)));
  if (d.armor) v.armor = Object.assign({}, d.armor, { toughness: +((d.armor.toughness || 0) + (f.tough || 0) + (pf?.tgh || 0)).toFixed(2) });   // forge legend: toughness
  v.matAspects = m?.asp || {};
  if (wa) v.placeAspects = wa;
  views.set(stack, { m, wa, es, v });
  return v;
}
// classic enchantability by material prefix (same numbers as src/enchant.js, kept here so this stays import-free of it)
const TOOL_ENCH = { wooden: 15, stone: 5, iron: 14, gold: 22, golden: 22, skycrystal: 10, embersteel: 15, flint: 5 };
const ARMOR_ENCH = { leather: 15, chain: 12, iron: 9, gold: 25, golden: 25, skycrystal: 10, embersteel: 15 };
function CLASSIC_ENCH(d) { const mat = d.name.split('_')[0]; return d.armor ? ARMOR_ENCH[mat] ?? 9 : d.tool && d.tool !== 'shears' ? TOOL_ENCH[mat] ?? 10 : 0; }
// the material aspects a stack carries (for the enchanting and magic rounds)
export const stackAspects = st => (MATERIAL_FLAGS.variance && st?.mat?.asp) || {};   // material aspects only with variance on

