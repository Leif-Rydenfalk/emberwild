// Game-side wiring for the Rust/WASM magic + lore generators (core/src/magic.rs, loregen.rs).
// Zero static imports so any file can import this cheaply; procgen.js / itemprops.js / chronicle.js are lazy-loaded
// after the core wasm is up (load()). Every function degrades to a neutral result until then and when WASM is absent.
// Never holds a wasm memory view across a call: the generator modules copy out immediately.
let P = null, I = null, L = null, _p = null;
export function load() {
  return _p ||= Promise.all([import('./procgen.js'), import('../itemprops.js'), import('../lore/chronicle.js')])
    .then(([p, i, l]) => { P = p; I = i; L = l; return true; }).catch(e => { console.warn('EW-magicwire', e); return false; });
}
export const loaded = () => !!P;
export const mods = () => ({ P, I, L });
const hash = (...a) => { let h = 2166136261; for (const v of a) { h = Math.imul(h ^ ((v | 0) >>> 0), 16777619); h ^= h >>> 13; } return h >>> 0; };
export const seedOf = (g, ...k) => hash(g?.seed | 0, ...k);
const classOf = (d) => (d?.armor || d?.slot ? 'armor' : d?.tool && !d?.sword ? 'tool' : d?.damage || d?.sword ? 'weapon' : 'trinket');

// ------------------------------------------------------------------ enchant table / forge (procgen.enchant + catalysts)
export const catalysts = () => (P ? P.CATALYSTS : []);
/** preview (no state change): the procedural enchantment this stack would get with this catalyst at this table */
export function previewEnchant(g, stack, catalyst = 0, tier = 2, d = null) {
  if (!P?.available() || !stack) return null;
  return P.enchant(g.seed | 0, hash(g.enchantSeed | 0, stack.id | 0, stack.ver | 0), { cls: classOf(d), tier, catalyst });
}
/** commit: compact record on the stack (`pe`) plus abilities (`ab`) and a deep property seed (`dp`) */
export function applyEnchant(g, stack, catalyst = 0, tier = 2, d = null) {
  const e = previewEnchant(g, stack, catalyst, tier, d); if (!e) return null;
  const itemSeed = hash(g.enchantSeed | 0, stack.id | 0, stack.ver | 0);
  stack.pe = { t: e.title, s: e.primaryId, s2: e.secondary ? P.SCHOOLS.indexOf(e.secondary) : -1, p: e.potency, i: e.instability, w: e.power, k: e.tier,
    r: e.runes.map(r => r.id), c: e.curses.map(c => c.id), y: e.synergies.map(y => y.id), f: e.forgotten, seed: itemSeed >>> 0 };
  const ab = [];
  for (let k = 0; k < Math.min(3, 1 + (e.tier >> 1)); k++) { const a = P.ability(g.seed | 0, e.primaryId, Math.min(4, e.tier + k), itemSeed + k); if (a) ab.push(a); }
  stack.ab = ab;
  if (!stack.dp?.length && I) I.attachDeep(stack, I.rollDeep(g.seed | 0, itemSeed, { align: e.curses.length ? -0.3 : 0.2, wear: 0.1 }));
  return e;
}
export const enchantCost = (e) => e ? { levels: 2 + e.tier, lapis: 1 + (e.tier > 2 ? 1 : 0) } : null;
export const peDamageMul = (st) => (st?.pe ? 1 + Math.min(0.5, st.pe.w * 0.05) - Math.min(0.2, st.pe.c.length * 0.03) : 1);

// ------------------------------------------------------------------ combat
/** extra melee multiplier from a held stack's deep props and procedural enchantment */
export function combatMul(stack, school = 255) {
  if (!I || !stack || (!stack.dp && !stack.pe)) return 1;
  return (I.foldDeep(stack, { school: stack.pe?.s ?? school, context: 'combat' }).mul.damage) * peDamageMul(stack);
}
export function defenceMul(stacks) {
  if (!I) return 1; let m = 1;
  for (const s of stacks || []) if (s?.dp) m *= I.foldDeep(s, { context: 'combat' }).mul.defence;
  return m;
}

// ------------------------------------------------------------------ loot (rollDeep)
/** attach deep properties to a unique drop's extra; returns the (possibly new) extra */
export function lootExtra(g, extra, id, x, y, z, { evil = 0, holy = 0, wear = 0.3 } = {}) {
  if (!I || !P) return extra;
  const ids = I.rollDeep(g.seed | 0, hash(id, Math.floor(x), Math.floor(y), Math.floor(z), g.ticks | 0), { align: holy - evil, wear });
  return ids.length ? { ...(extra || {}), dp: ids.slice(0, 6) } : extra;
}

// ------------------------------------------------------------------ trade + villagers
/** give a for-sale unique item its deep props once (deterministic per villager+offer), return nothing */
export function tradeStock(g, v, o, idx, maxStack = 64) {
  if (!I || !o?.take || o.take.dp || (o.take.n || 1) > 1 || maxStack > 1) return;
  const ids = I.rollDeep(g.seed | 0, hash(v.id | 0, idx | 0, o.take.id | 0), { align: 0.2, wear: 0.15 });
  if (ids.length) o.take.dp = ids.slice(0, 6);
}
/** price (first payment item count) through the deep trade axis; villager rep is the mood (-1..1) */
export function tradeCost(cost, o, v) {
  if (!I || !o?.take?.dp) return cost;
  return Math.max(1, Math.min(64, I.deepPrice(cost, o.take, Math.max(-1, Math.min(1, (v?.rep || 0) / 20)))));
}
/** villager regard from what the player is carrying in hand: a rep bonus for FOLK_HOOKS.rep */
export function regardBonus(g) {
  if (!I) return 0; const s = g?.player?.held?.(); if (!s?.dp) return 0;
  return Math.round((I.foldDeep(s, { context: 'villager' }).mul.villagerRegard - 1) * 10);
}

// ------------------------------------------------------------------ presentation (tooltip + ability UI)
export function deepLines(st) {
  const L = [];
  if (!st || (!st.dp && !st.pe)) return L;
  if (st.dp?.length && I) L.push({ text: `◈ ${I.deepWords(st)}`, color: '#d8c8a0', dim: true });
  if (st.pe && P) {
    L.push({ text: `✦ ${st.pe.t} · ${P.SCHOOLS[st.pe.s]}${st.pe.f != null ? ' · Forgotten' : ''}`, color: '#c8a0ff' });
    L.push({ text: `${(st.pe.r || []).map(P.runeGlyph).join('')}  ${(st.pe.r || []).map(P.runeName).join(' ')}`, color: '#b090e0', dim: true });
    for (const c of st.pe.c || []) L.push({ text: `▾ ${P.CURSE_NAMES[c] || 'Curse'}`, color: '#ff8080' });
  }
  for (const a of st.ab || []) L.push({ text: `✧ ${a.name} (${a.kind}${a.trigger ? ', ' + a.trigger : ''})`, color: '#ffe08a', dim: true });
  return L;
}

/** abilities screen model: the held stack's abilities and the tradition tree (Rust abilityTree) for its school */
export function abilityModel(g, stack) {
  if (!P?.available()) return { ready: false, own: [], tree: [], tradition: null };
  const own = stack?.ab || [], school = stack?.pe?.s ?? 0, trad = school + 8 * (g.traditionIdx | 0);
  const tree = P.abilityTree(g.seed | 0, trad, 12) || [];
  const dyn = L?.available() ? L.nearestRuin(g.seed | 0, g.player?.pos?.x || 0, g.player?.pos?.z || 0) : null;
  return { ready: true, own, tree, tradition: tree[0]?.tradition || null, school: P.SCHOOLS[school], nearestRuin: dyn };
}
