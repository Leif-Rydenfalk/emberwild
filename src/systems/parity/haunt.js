// Haunted making (Leif: "it randomizes and makes the chance greater of getting enchants and special effects on your
// swords and weapons when you craft. If you have this in your inventory and in your system, all of your items have a
// higher chance of getting special effects"). Every crafted weapon, tool or piece of armour rolls for a bonus: a
// classic enchantment (any that fits, levels drawn low-heavy) or one of our special effects (power.js ABILITIES).
// The chance and strength rise with what you carry (haunted and other strong-aura things, diminishing) and with the
// place (the home / base field: its dark and its power, aura.js), with a random swing per craft; haunted sources
// bring a small curse risk. No numbers are shown anywhere (the UX builder keeps tips wordless).
import { ITEMS, BY_NAME as B } from '../../blocks.js';
import { HOOKS, system } from '../../registry.js';
import { ENCHANTS, ENCH_BY_KEY, canAdd } from '../../enchant.js';
import { ABILITIES } from '../../magic/power.js';
import { essPower } from '../../magic/essence.js';
import { auraOf, processAt } from '../../magic/aura.js';

export const HAUNT = { base: 0.02, max: 0.45, curve: 1.2, swing: [0.6, 1.4], carryEach: [0, 0.12, 0.22, 0.35], auraEach: 0.08, carryMax: 0.75, place: { dark: 0.6, power: 0.3, process: 0.4 }, special: 0.25, curse: 0.12, levelPow: 2, shadow: 0.5 };
// what you carry: haunted things by tier, other strong-aura things by their power; 1 - prod(1 - s) with a cap
export function carryScore(stacks) {
  let keep = 1;
  for (const s of stacks || []) {
    if (!s?.ess) continue;
    const e = s.ess, t = Math.max(0, Math.min(3, e.t | 0));
    let v = e.o === 'haunted' || e.o === 'cursed' ? HAUNT.carryEach[t] || HAUNT.carryEach[1] : essPower(e) * HAUNT.auraEach * 3;
    if (!(v > 0)) continue;
    v *= Math.min(2, 1 + Math.log2(Math.max(1, s.n || 1)) * 0.15);   // a stack counts a little more than one
    keep *= 1 - Math.min(0.6, v);
  }
  return Math.min(HAUNT.carryMax, 1 - keep);
}
export const hauntedCarry = stacks => (stacks || []).some(s => s?.ess && (s.ess.o === 'haunted' || s.ess.o === 'cursed'));
// the place: the field's dark and power and the whole process score (home, base, fire, smith ...)
export function placeScore(field, processS = 0) {
  const P = HAUNT.place, f = field || {};
  return Math.min(1, P.dark * (f.dark || 0) + P.power * (f.power || 0) + P.process * (processS || 0));
}
// the chance of a bonus at haunt strength H (0..1) before the per-craft swing: ~2% bare, ~45% at full
export const chanceAt = H => HAUNT.base + (HAUNT.max - HAUNT.base) * Math.pow(Math.max(0, Math.min(1, H)), HAUNT.curve);
export const strengthOf = (carry, place) => 1 - (1 - carry) * (1 - place);
const gearDef = d => !!d && !d.isBlock && (!!d.durability || !!d.armor);
// roll the bonus on a crafted stack; returns what it added ({ ench } | { ability } | { curse } | null)
export function rollBonus(st, H, cursed = false, rnd = Math.random) {
  const d = ITEMS[st?.id]; if (!gearDef(d)) return null;
  const sw = HAUNT.swing[0] + (HAUNT.swing[1] - HAUNT.swing[0]) * rnd();
  if (rnd() >= Math.min(0.95, chanceAt(H) * sw)) return null;
  const out = {};
  if (cursed && rnd() < HAUNT.curse * (0.5 + H)) {   // a haunted source sometimes leaves a curse along with it
    const cs = ENCHANTS.filter(e => e.curse && e.applies(d) && canAdd(st, e.key));
    if (cs.length) { const c = cs[Math.floor(rnd() * cs.length)]; (st.ench ||= {})[c.key] = 1; out.curse = c.key; }
  }
  if (rnd() < HAUNT.special * (0.5 + H)) {   // one of our special effects (only one per thing)
    const fit = Object.entries(ABILITIES).filter(([, A]) => A.gear(d)).map(([k]) => k);
    if (fit.length && !st.ess?.k) { st.ess = { ...(st.ess || { v: 1, o: 'made', t: 0, a: {} }), k: fit[Math.floor(rnd() * fit.length)] }; out.ability = st.ess.k; return out; }
  }
  const pool = ENCHANTS.filter(e => !e.curse && e.applies(d) && canAdd(st, e.key));
  if (!pool.length) return Object.keys(out).length ? out : null;
  let tw = 0; for (const e of pool) tw += e.weight;   // classic rarity weights
  let r = rnd() * tw, pick = pool[0]; for (const e of pool) { r -= e.weight; if (r < 0) { pick = e; break; } }
  const lvl = Math.max(1, Math.min(pick.max, 1 + Math.floor(pick.max * H * Math.pow(rnd(), HAUNT.levelPow))));   // higher levels rarer
  (st.ench ||= {})[pick.key] = Math.max(st.ench[pick.key] || 0, lvl);
  out.ench = [pick.key, lvl];
  return out;
}

let G = null;
export function hauntCraft(st) {
  const g = G, p = g?.player; if (!p?.pos || !gearDef(ITEMS[st?.id])) return;
  const carried = [...(p.inv || []), ...(p.armor || []), ...(p.offhand || [])];
  let field = null, proc = 0;
  try { field = auraOf(g).at(p.pos.x, p.pos.y + 1, p.pos.z); } catch { field = null; }
  try { proc = processAt(g, p.pos.x, p.pos.y, p.pos.z, p, []).s || 0; } catch { proc = 0; }
  let H = strengthOf(carryScore(carried), placeScore(field, proc));
  for (const f of HOOKS.soulCraft || []) H = f(H);   // souls (souls.js) make making luckier too
  // the shadow brought home from evil places (src/magic/dread.js, in the pot): luckier, stranger, a little cursed
  const shadow = Math.max(0, Math.min(1, p.pot?.shadow || 0));
  if (shadow > 0) H = strengthOf(H, HAUNT.shadow * shadow);
  rollBonus(st, H, hauntedCarry(carried) || (field?.dark || 0) > 0.5 || shadow > 0.6);
}
// pushed on the first tick, so it runs after aura.js's own craft hook (which sets the stack's essence)
system({ name: 'parity_haunt', tick(g) { G = g; if (!HOOKS.craft.includes(hauntCraft)) HOOKS.craft.push(hauntCraft); } });
export { ENCH_BY_KEY, B };
