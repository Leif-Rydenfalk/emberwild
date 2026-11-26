// Brewing: potion kinds, the ingredient chains, the brewing stand step, splash / lingering / arrow strength.
// Pure (node-safe). A potion is a stack of one of four form items (potion, splash_potion, lingering_potion,
// tipped_arrow) whose `dmg` field carries the code: code = kind * 4 + variant (0 base, 1 long, 2 strong).
// `dmg` survives drops, pickup, chests and saves everywhere already, and none of the form items has durability.
import { ITEMS, BY_NAME } from './blocks.js';
import { EFFECTS, isUndead } from './effects.js';

// fx: [effect, level, ticks]; long / strong replace fx when that variant exists
export const KINDS = [
  { key: 'water', base: true },
  { key: 'awkward', base: true },
  { key: 'mundane', base: true },
  { key: 'thick', base: true },
  { key: 'cure', fx: [['cure', 1, 0]] },                                      // the cure-all: clears every effect
  { key: 'swift', fx: [['swift', 1, 3600]], long: [['swift', 1, 9600]], strong: [['swift', 2, 1800]] },
  { key: 'slow', fx: [['slow', 1, 1800]], long: [['slow', 1, 4800]], strong: [['slow', 4, 400]] },
  { key: 'might', fx: [['might', 1, 3600]], long: [['might', 1, 9600]], strong: [['might', 2, 1800]] },
  { key: 'mend', fx: [['mend', 1, 900]], long: [['mend', 1, 1800]], strong: [['mend', 2, 450]] },
  { key: 'fire_ward', fx: [['fire_ward', 1, 3600]], long: [['fire_ward', 1, 9600]] },
  { key: 'night_sight', fx: [['night_sight', 1, 3600]], long: [['night_sight', 1, 9600]] },
  { key: 'invis', fx: [['invis', 1, 3600]], long: [['invis', 1, 9600]] },
  { key: 'water_breath', fx: [['water_breath', 1, 3600]], long: [['water_breath', 1, 9600]] },
  { key: 'leap', fx: [['leap', 1, 3600]], long: [['leap', 1, 9600]], strong: [['leap', 2, 1800]] },
  { key: 'heal', fx: [['heal', 1, 0]], strong: [['heal', 2, 0]] },
  { key: 'harm', fx: [['harm', 1, 0]], strong: [['harm', 2, 0]] },
  { key: 'poison', fx: [['poison', 1, 900]], long: [['poison', 1, 1800]], strong: [['poison', 2, 432]] },
  { key: 'weakness', fx: [['weakness', 1, 1800]], long: [['weakness', 1, 4800]] },
  { key: 'slow_fall', fx: [['slow_fall', 1, 1800]], long: [['slow_fall', 1, 4800]] },
  { key: 'bulwark', fx: [['slow', 4, 400], ['ward', 3, 400]], long: [['slow', 4, 800], ['ward', 3, 800]], strong: [['slow', 6, 400], ['ward', 4, 400]] },
  { key: 'luck', fx: [['luck', 1, 6000]] },
];
export const KIND = Object.fromEntries(KINDS.map((k, i) => [k.key, i]));
export const code = (key, v = 0) => KIND[key] * 4 + v;
export const kindOf = c => KINDS[(c | 0) >> 2] || KINDS[0];
export const variantOf = c => (c | 0) & 3;

// ingredients by item name. Several names can fill one role; the first registered one is used in recipes.
export const ING = {
  base: 'ember_wart',                  // water -> awkward
  thick: 'sunshard_dust',              // water -> thick (on water only; on a potion it amplifies)
  cure: 'bone',                        // water -> cure-all
  extend: ['glimmer_dust', 'azurite'], // base -> long (glimmer dust comes from WP2; azurite works until then)
  amplify: 'sunshard_dust',            // base -> strong
  corrupt: 'soured_cap',               // turns an effect into its opposite
  splash: 'spore_sac',                 // drinkable -> splash
  linger: 'rift_breath',               // splash -> lingering
  fuel: 'ember_dust',                  // 20 brews per dust
};
// awkward + X -> effect
export const EFFECT_ING = {
  reed_stalk: 'swift', ember_dust: 'might', gilded_slice: 'heal', red_mushroom: 'poison', hush_echo: 'mend',
  ember_quartz: 'fire_ward', glowcap: 'night_sight', tide_scale: 'water_breath', cloudstone: 'leap',
  feather: 'slow_fall', heartstone: 'bulwark', lumen_shard: 'luck',
};
// corrupt: effect -> opposite (variant kept where the target has it)
export const CORRUPT = { swift: 'slow', leap: 'slow', night_sight: 'invis', heal: 'harm', poison: 'harm', water: 'weakness', awkward: 'weakness', mundane: 'weakness', thick: 'weakness' };

export const FORMS = ['potion', 'splash_potion', 'lingering_potion', 'tipped_arrow'];
export const formOf = id => FORMS.indexOf(ITEMS[id]?.name);          // -1 when not a potion form
const nameOf = id => ITEMS[id]?.name;
const isRole = (role, name) => Array.isArray(ING[role]) ? ING[role].includes(name) : ING[role] === name;
export const isFuel = id => nameOf(id) === ING.fuel;

// one ingredient on one code (form ignored) -> new code or null
export function transform(c, ingName) {
  const k = kindOf(c), v = variantOf(c);
  if (k.key === 'water') {
    if (ingName === ING.base) return code('awkward');
    if (ingName === ING.thick) return code('thick');
    if (ingName === ING.cure) return code('cure');
    if (ingName === ING.corrupt) return code('weakness');
    if (EFFECT_ING[ingName] || isRole('extend', ingName)) return code('mundane');
    return null;
  }
  if (k.key === 'awkward') {
    if (EFFECT_ING[ingName]) return code(EFFECT_ING[ingName]);
    if (ingName === ING.corrupt) return code('weakness');
    return null;
  }
  if (k.key === 'mundane' || k.key === 'thick') return ingName === ING.corrupt ? code('weakness') : null;
  if (k.base) return null;
  if (isRole('extend', ingName)) return v === 0 && k.long ? KIND[k.key] * 4 + 1 : null;
  if (isRole('amplify', ingName)) return v === 0 && k.strong ? KIND[k.key] * 4 + 2 : null;
  if (ingName === ING.corrupt && CORRUPT[k.key]) {
    const t = KINDS[KIND[CORRUPT[k.key]]];
    const tv = (v === 1 && t.long) || (v === 2 && t.strong) ? v : 0;
    return KIND[t.key] * 4 + tv;
  }
  return null;
}
// one ingredient on one bottle stack -> the new stack, or null when nothing happens
export function brewStack(stack, ingId) {
  if (!stack) return null;
  const f = formOf(stack.id), ing = nameOf(ingId);
  if (f < 0 || f > 2 || !ing) return null;
  const c = stack.dmg | 0;
  if (ing === ING.splash) return f === 0 ? { id: BY_NAME.splash_potion, n: 1, dmg: c } : null;
  if (ing === ING.linger) return f === 1 ? { id: BY_NAME.lingering_potion, n: 1, dmg: c } : null;
  const t = transform(c, ing);
  return t === null ? null : { id: stack.id, n: 1, dmg: t };
}
export const canBrew = (bottles, ingId) => !!ingId && bottles.some(b => brewStack(b, ingId));

// what drinking / being hit applies: [[effect, level, ticks]]
export function effectsOf(c) {
  const k = kindOf(c), v = variantOf(c);
  return (v === 1 && k.long) || (v === 2 && k.strong) || k.fx || [];
}
// apply a code to an Effects host (player.fx or e.fx). scale 0..1 (splash distance), dur multiplier per form
export const FORM_DUR = [1, 1, 0.25, 0.125];
export function applyCode(fx, c, scale = 1, durMul = 1) {
  if (!fx) return 0;
  let n = 0;
  for (const [e, lvl, t] of effectsOf(c)) {
    if (e === 'cure') { fx.cure?.(); n++; continue; }
    if (EFFECTS[e]?.instant) { fx.instant(e, lvl, scale); n++; continue; }
    const ticks = Math.round(t * scale * durMul);
    if (ticks >= 20) { fx.add(e, lvl, ticks); n++; }
  }
  return n;
}
// splash: everyone in an 8 x 4.25 x 8 box around the impact; strength 1 - dist / 4 (a direct hit counts as 1)
export const SPLASH_R = 4;
export function splashScale(cx, cy, cz, t, direct = false) {
  if (direct) return 1;
  const hx = t.pos.x, hy = t.pos.y + (t.h || 1.8) / 2, hz = t.pos.z;
  if (Math.abs(hx - cx) > SPLASH_R || Math.abs(hz - cz) > SPLASH_R || hy < cy - 2.125 || hy > cy + 2.125) return 0;
  const d = Math.hypot(hx - cx, hy - cy, hz - cz);
  return d >= SPLASH_R ? 0 : 1 - d / SPLASH_R;
}
export function splashTargets(cx, cy, cz, targets, directHit = null) {
  const out = [];
  for (const t of targets) { if (!t || t.dead) continue; const s = splashScale(cx, cy, cz, t, t === directHit); if (s > 0) out.push([t, s]); }
  return out;
}
// lingering cloud: radius 3, 30 s, shrinks over time and by 0.5 per dose; doses at 1/4 duration, per target every 20 ticks
export function makeCloud(x, y, z, c) { return { x, y, z, c, r: 3, t: 600, dose: {} }; }
export function cloudStep(cloud, targets, ticks) {
  cloud.t--; cloud.r -= 0.0025;
  const hits = [];
  if (cloud.t % 5 === 0) for (const t of targets) {
    if (!t || t.dead) continue;
    const id = t.id ?? 'p';
    if ((cloud.dose[id] || -1e9) > ticks - 20) continue;
    if (Math.hypot(t.pos.x - cloud.x, t.pos.z - cloud.z) > cloud.r || t.pos.y + (t.h || 1.8) < cloud.y - 0.5 || t.pos.y > cloud.y + 1.5) continue;
    cloud.dose[id] = ticks; hits.push(t); cloud.r -= 0.5;
  }
  return { hits, alive: cloud.t > 0 && cloud.r > 0.5 };
}

// colour of a code: weighted mix of its effect colours (water stays blue)
export function tintOf(c) {
  const k = kindOf(c);
  if (k.key === 'water') return '#385dc6';
  if (k.base) return k.key === 'awkward' ? '#5a6ad0' : k.key === 'thick' ? '#7a70c8' : '#6a7ae0';
  if (k.key === 'cure') return '#f4f0e8';
  let r = 0, g = 0, b = 0, n = 0;
  for (const [e, lvl] of effectsOf(c)) { const h = EFFECTS[e]?.color || '#888888'; const w = lvl; r += parseInt(h.slice(1, 3), 16) * w; g += parseInt(h.slice(3, 5), 16) * w; b += parseInt(h.slice(5, 7), 16) * w; n += w; }
  const hx = v => Math.round(v / (n || 1)).toString(16).padStart(2, '0');
  return '#' + hx(r) + hx(g) + hx(b);
}
// a glyph line for tooltips: effect glyphs, level as strokes, time as dots (no words)
export function glyphsOf(c) {
  const v = variantOf(c);
  return effectsOf(c).map(([e, lvl, t]) => e === 'cure' ? '◯' : (EFFECTS[e]?.glyph || '?') + 'ᛁ'.repeat(Math.max(0, lvl - 1)) + (t ? '·'.repeat(Math.min(4, Math.ceil(t / 2400))) : '')).join(' ') + (v === 1 ? ' +' : v === 2 ? ' ^' : '');
}

// ---------- brewing stand block entity ----------
// slots: [bottle, bottle, bottle, ingredient, fuel]; fuel: charges left (20 per dust); brew: ticks left
export const BREW_TICKS = 400, FUEL_CHARGES = 20;
export const newStand = () => ({ slots: [null, null, null, null, null], fuel: 0, brew: 0, ingId: 0 });
// returns 'done' when a brew finished this tick, 'start' when one began, else null
export function standTick(be) {
  const s = be.slots, ing = s[3], bottles = [s[0], s[1], s[2]];
  if (be.fuel <= 0 && s[4] && isFuel(s[4].id)) { be.fuel = FUEL_CHARGES; if (--s[4].n <= 0) s[4] = null; }
  const can = ing && canBrew(bottles, ing.id);
  if (be.brew > 0) {
    if (!can || ing.id !== be.ingId) { be.brew = 0; return null; }
    if (--be.brew > 0) return null;
    for (let i = 0; i < 3; i++) { const r = brewStack(s[i], ing.id); if (r) s[i] = r; }
    if (--ing.n <= 0) s[3] = null;
    return 'done';
  }
  if (can && be.fuel > 0) { be.brew = BREW_TICKS; be.fuel--; be.ingId = ing.id; return 'start'; }
  return null;
}
// every code reachable from water with the stand's ingredients (for tests and a future recipe view)
export function reachable() {
  const ings = new Set([ING.base, ING.thick, ING.cure, ING.amplify, ING.corrupt, ...ING.extend, ...Object.keys(EFFECT_ING)]);
  const seen = new Set([0]), q = [0];
  while (q.length) { const c = q.shift(); for (const i of ings) { const t = transform(c, i); if (t !== null && !seen.has(t)) { seen.add(t); q.push(t); } } }
  return seen;
}
export const undeadTarget = t => !!t?.def && isUndead(t.def);
