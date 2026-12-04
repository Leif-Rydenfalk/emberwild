// Classic recipe parity: maps the classic list (src/classic/recipes_ref.js, classic names) onto our names, then
// audits our tables against it and fills them. Leif: "exactly the same systems as Minecraft, then we build the
// advanced systems."
//   names    classic name -> our id through the world importer's item map (src/mcimport/blockmap.js mapItem),
//            exact only: when several classic names land on one of ours, the one whose name is ours wins and the
//            others count as missing items (e.g. oak_boat -> oak_planks is the importer keeping the wood, not a boat)
//   tags     classic item tags -> our material tags (src/materials.js), which may be wider (any cobble-like)
//   audit()  runs every classic recipe through our real matcher / smelt table / stonecutter / smithing / fuel
//   apply()  adds what is missing, replaces exact recipes that give a different result for a classic grid
import { BY_NAME as B, ITEMS } from '../blocks.js';
import { mapItem } from '../mcimport/blockmap.js';
import { WOODS } from '../content/woods.js';
import '../content/imported.js';
import { tag, woodFamily } from '../materials.js';
import { cuts, CUT_EXTRA, resetCuts } from '../stonecut.js';
import { smith } from '../smithing.js';
import { REF, FUEL_REF } from './recipes_ref.js';

let NAMES = null;
const refNames = () => {
  const s = new Set(), add = x => { if (typeof x === 'string' && x[0] !== '#') s.add(x); };
  for (const r of REF) { add(r.o); add(r.i); add(r.tpl); add(r.base); add(r.add); if (r.k) Object.values(r.k).forEach(add); if (Array.isArray(r.i)) r.i.forEach(add); }
  for (const k in FUEL_REF) add(k);
  for (const k of ['soul_sand', 'soul_soil', 'egg', 'blue_egg', 'brown_egg', 'bamboo_block', 'stripped_bamboo_block']) add(k);
  return s;
};
function resolveNames() {
  const out = new Map(), byId = new Map();
  for (const n of refNames()) {
    // the importer's map first (it knows stone_slab is our plain_stone_slab), our own name as the fallback
    const m = mapItem(n); let id = m.curio ? undefined : m.id;
    if ((id === undefined || id === 0) && B[n] !== undefined && !ITEMS[B[n]]?.hidden) id = B[n];
    if (!id || !ITEMS[id]) { out.set(n, null); continue; }
    out.set(n, id); (byId.get(id) || byId.set(id, []).get(id)).push(n);
  }
  // name -> 'exact' | 'lossy': when several classic names land on one of ours, the one with our name wins, else the
  // first in list order (poppy before red tulip for red_flower, soul sand before soul soil for ashsoil)
  const quality = new Map();
  for (const [id, ns] of byId) {
    const own = ns.find(n => n === ITEMS[id].name) ?? ns[0];
    for (const n of ns) quality.set(n, n === own ? 'exact' : 'lossy');
  }
  return { id: out, quality };
}
// our id for a classic name (exact mappings only)
export function idOf(n, role = 'in') {
  NAMES ||= resolveNames();
  const id = NAMES.id.get(n); if (!id) return null;
  const q = NAMES.quality.get(n);
  return q === 'exact' ? id : null;
}
export const resetNames = () => { NAMES = null; TAG_CACHE.clear(); };

// classic tag -> { ours: what our recipe should accept (live array), members: the classic members mapped (to test) }
const MAT_TAG = { planks: 'planks', wooden_tool_materials: 'planks', logs: 'log', logs_that_burn: 'log', wool: 'wool', wool_carpets: 'carpet', wooden_slabs: 'wooden_slab',
  stone_tool_materials: 'cobble', stone_crafting_materials: 'cobble', coals: 'coal', sand: 'sand', saplings: 'sapling' };
const CLASSIC_MEMBERS = {
  stone_tool_materials: ['cobblestone', 'blackstone', 'cobbled_deepslate'], stone_crafting_materials: ['cobblestone', 'blackstone', 'cobbled_deepslate'],
  coals: ['coal', 'charcoal'], sand: ['sand', 'red_sand'], soul_fire_base_blocks: ['soul_sand', 'soul_soil'], eggs: ['egg', 'blue_egg', 'brown_egg'],
  bamboo_blocks: ['bamboo_block', 'stripped_bamboo_block'],
  beds: ['white', 'red', 'black'].map(c => c + '_bed'), shulker_boxes: ['shulker_box'], bundles: ['bundle'],
};
// the importer's crimson and warped: their wood never burns (classic)
export const NETHER_WOOD = new Set([WOODS.crimson, WOODS.warped]);
const unique = a => [...new Set(a.filter(x => x))];
const TAG_CACHE = new Map();
export function tagOf(t) {
  if (TAG_CACHE.has(t)) return TAG_CACHE.get(t);
  const v = tagOf0(t); TAG_CACHE.set(t, v); return v;
}
function tagOf0(t) {
  const n = t.slice(1);
  const wood = /^(.+)_(logs|stems)$/.exec(n);
  if (wood && WOODS[wood[1]]) { const f = WOODS[wood[1]]; const ids = tag('log').filter(id => woodFamily(id) === f); return { ours: ids, members: ids }; }
  if (n === 'logs_that_burn') { const ids = tag('log').filter(id => !NETHER_WOOD.has(woodFamily(id))); return { ours: ids, members: ids }; }
  if (MAT_TAG[n]) { const ours = tag(MAT_TAG[n]); return { ours, members: CLASSIC_MEMBERS[n] ? unique(CLASSIC_MEMBERS[n].map(x => idOf(x))) : ours.slice() }; }
  if (CLASSIC_MEMBERS[n]) { const ids = unique(CLASSIC_MEMBERS[n].map(x => idOf(x))); return { ours: ids, members: ids }; }
  return { ours: [], members: [] };
}
const slot = v => (typeof v === 'string' && v[0] === '#') ? tagOf(v) : { ours: idOf(v), members: [idOf(v)].filter(x => x) };
const missingNames = r => {
  const m = [], chk = (v, role) => { if (typeof v !== 'string') return; if (v[0] === '#') { if (!tagOf(v).members.length) m.push(v); } else if (!idOf(v, role)) m.push(v); };
  if (r.o) chk(r.o, 'out');
  if (r.k) Object.values(r.k).forEach(v => chk(v));
  if (Array.isArray(r.i)) r.i.forEach(v => chk(v)); else chk(r.i);
  if (r.t === 'smith') { chk(r.tpl); if (r.base[0] !== '#') chk(r.base); if (r.add[0] !== '#') chk(r.add); }
  return m;
};

// ---------------------------------------------------------------- crafting simulation
// grids built from the classic recipe with trial members (k-th member of each tag slot), 3x3
function grids(r) {
  const out = [];
  const slots = r.t === 'shaped' ? Object.fromEntries(Object.entries(r.k).map(([c, v]) => [c, slot(v)])) : null;
  const ins = r.t === 'shapeless' ? r.i.map(slot) : null;
  const sizes = (slots ? Object.values(slots) : ins).map(s => s.members.length);
  if (sizes.some(x => !x)) return [];
  const trials = Math.min(4, Math.max(...sizes));
  for (let k = 0; k < trials; k++) {
    const g = new Array(9).fill(0), pick = s => s.members[Math.floor(k * s.members.length / trials)];
    if (slots) r.p.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ' ') g[y * 3 + x] = pick(slots[ch]); }));
    else ins.forEach((s, i) => { g[i] = pick(s); });
    out.push(g);
  }
  return out;
}
const GRIDS = new Map();
const gridsOf = r => GRIDS.get(r) || (GRIDS.set(r, grids(r)), GRIDS.get(r));
function checkCraft(R, r) {
  const want = idOf(r.o, 'out'), miss = missingNames(r);
  if (miss.length) return { st: 'unmapped', miss };
  for (const g of gridsOf(r)) {
    const m = R.matchRecipe(g, 3);
    if (!m) return { st: 'missing', grid: g };
    if (m.out !== want || m.n !== r.n) return { st: 'wrong', grid: g, got: m };
  }
  return { st: 'ok' };
}

// ---------------------------------------------------------------- audit
export function audit(R) {
  TAG_CACHE.clear(); GRIDS.clear();
  const res = { total: REF.length, ok: 0, missing: [], wrong: [], unmapped: [], byKind: {}, items: new Map() };
  const note = (r, st, extra) => {
    const k = (res.byKind[r.t] ||= { total: 0, ok: 0 }); k.total++;
    if (st === 'ok') { res.ok++; k.ok++; return; }
    res[st].push(Object.assign({ r }, extra));
    if (st === 'unmapped') for (const n of extra.miss) res.items.set(n, (res.items.get(n) || 0) + 1);
  };
  for (const r of REF) {
    if (r.t === 'shaped' || r.t === 'shapeless') { const c = checkCraft(R, r); note(r, c.st, c); continue; }
    const miss = missingNames(r);
    if (miss.length) { note(r, 'unmapped', { miss }); continue; }
    if (r.t === 'cook') {
      const want = idOf(r.o, 'out'), ins = r.i[0] === '#' ? tagOf(r.i).members : [idOf(r.i)];
      const bad = ins.filter(i => R.SMELT[i] !== want);
      const info = ins.filter(i => { const f = R.SMELT_INFO[i]; return !f || f.xp !== r.xp || f.s !== r.s; });
      note(r, bad.length ? (bad.some(i => R.SMELT[i] !== undefined) ? 'wrong' : 'missing') : info.length ? 'wrong' : 'ok', { bad: bad.map(i => ITEMS[i].name), info: info.length });
    } else if (r.t === 'cut') {
      const i = idOf(r.i), o = idOf(r.o, 'out'), c = cuts(i).find(x => x.out === o);
      note(r, !c ? 'missing' : c.n !== r.n ? 'wrong' : 'ok', { got: c?.n });
    } else if (r.t === 'smith') {
      const tpl = { id: idOf(r.tpl), n: 1 };
      if (r.o) { const got = smith(tpl, { id: idOf(r.base), n: 1 }, { id: idOf(r.add), n: 1 }); note(r, got?.result?.id === idOf(r.o, 'out') ? 'ok' : got ? 'wrong' : 'missing', {}); }
      else { const got = smith(tpl, { id: idOf('iron_chestplate'), n: 1 }, { id: idOf('gold_ingot'), n: 1 }); note(r, got?.kind === 'trim' ? 'ok' : 'missing', {}); }
    }
  }
  // fuel: every classic fuel by name or tag
  res.fuel = { total: 0, ok: 0, wrong: [] };
  for (const [k, v] of Object.entries(FUEL_REF)) {
    const ids = k[0] === '#' ? fuelTag(k) : [idOf(k)].filter(x => x);
    for (const id of ids) { res.fuel.total++; if (R.FUEL[id] === v) res.fuel.ok++; else res.fuel.wrong.push([ITEMS[id].name, R.FUEL[id], v]); }
  }
  return res;
}
// fuel tags our registry knows by name (classic: every wooden thing of a kind)
let _fuelWoodCache = null, _fuelWoodN = -1;
function fuelWoodItems() {
  const n = Object.keys(ITEMS).length;
  if (_fuelWoodCache && _fuelWoodN === n) return _fuelWoodCache;
  _fuelWoodN = n;
  const out = [];
  for (const k in ITEMS) {
    const d = ITEMS[k];
    if (d && !d.hidden && (d.sound === 'wood' || !d.isBlock) && woodFamily(d)) out.push(d);
  }
  return (_fuelWoodCache = out);
}
function fuelTag(k) {
  const n = k.slice(1);
  const by = re => { const out = []; for (const d of fuelWoodItems()) if (re.test(d.name)) out.push(d.id); return out; };
  switch (n) {
    case 'logs': return tag('log').filter(id => !ITEMS[id].hidden && !/^emberheart|^glimmerwood|charred/.test(ITEMS[id].name));
    case 'planks': return tag('planks').filter(id => !/^emberheart|^glimmerwood/.test(ITEMS[id].name));
    case 'wooden_slabs': return tag('wooden_slab').filter(id => !ITEMS[id].hidden && !/^emberheart|^glimmerwood/.test(ITEMS[id].name));
    case 'wool': return tag('wool'); case 'wool_carpets': return tag('carpet'); case 'saplings': return tag('sapling');
    case 'wooden_stairs': return by(/_stairs_0$/); case 'wooden_fences': return by(/_fence$/); case 'fence_gates': return by(/_fence_gate_00$/);
    case 'wooden_trapdoors': return by(/_trapdoor$/); case 'wooden_doors': return by(/_door$/).filter(id => !ITEMS[id].isBlock);
    default: return [];
  }
}

// ---------------------------------------------------------------- apply (fill our tables)
// R: recipes.js module. Returns { added, replaced, smelt, cuts, fuel }.
export const CLASSIC_SRC = 'classic';
// opts.since: only recipes from this index on are new (a package loaded late): only the classic grids one of them
// takes are checked again, and smelting, cuts and fuel are left as they are
export function apply(R, opts = {}) {
  const st = { added: 0, replaced: [], smelt: 0, cuts: 0, fuel: 0 };
  let fresh = null;
  if (opts.since !== undefined) { fresh = R.RECIPES.slice(opts.since).filter(x => x.src !== CLASSIC_SRC); if (!fresh.length) return st; }
  else { resetNames(); GRIDS.clear(); }   // the registry may have grown since the last run
  const classicRefs = new Set();
  for (let i = 0; i < R.RECIPES.length; i++) { const x = R.RECIPES[i]; if (x.src === CLASSIC_SRC && x._ref) classicRefs.add(x._ref); }
  for (const r of REF) {
    if (r.t !== 'shaped' && r.t !== 'shapeless') continue;
    if (fresh) { const gs = gridsOf(r); if (!gs.some(g => fresh.some(x => R.recipeFits(x, g, 3)))) continue; }
    let c = checkCraft(R, r);
    if (c.st === 'ok' || c.st === 'unmapped') continue;
    // an exact recipe that gives something else for this classic grid goes; a generic one is outranked
    for (let guard = 0; guard < 4 && c.st === 'wrong'; guard++) {
      const base = Object.getPrototypeOf(c.got) === Object.prototype ? c.got : Object.getPrototypeOf(c.got);
      const exact = (base.shapeless || Object.values(base.key)).every(v => !Array.isArray(v));
      if (!exact || base.src === CLASSIC_SRC) break;
      const i = R.RECIPES.indexOf(base); if (i < 0) break;
      if (R.removeRecipeAt) R.removeRecipeAt(i); else { R.RECIPES.splice(i, 1); R.invalidateRecipes?.(); }
      st.replaced.push(`${base.src}: ${ITEMS[base.out]?.name} x${base.n}`);
      c = checkCraft(R, r);
    }
    if (c.st === 'ok') continue;
    if (classicRefs.has(r)) continue;   // added before and still outranked: reported by audit()
    const out = idOf(r.o, 'out'), generic = r.t === 'shaped' ? Object.values(r.k).some(v => v[0] === '#') : r.i.some(v => v[0] === '#');
    const val = v => { const s = slot(v); return Array.isArray(s.ours) ? s.ours : s.ours; };
    const before = R.RECIPES.length;
    if (r.t === 'shaped') R.shaped(r.p, Object.fromEntries(Object.entries(r.k).map(([ch, v]) => [ch, val(v)])), out, r.n, CLASSIC_SRC, { _ref: r });
    else R.shapeless(r.i.map(val), out, r.n, CLASSIC_SRC, { _ref: r });
    classicRefs.add(r);
    // a generic classic recipe must outrank generic package recipes for the same grid: it goes first
    if (generic && R.RECIPES.length > before) {
      if (R.promoteLast) R.promoteLast(); else { R.RECIPES.unshift(R.RECIPES.pop()); R.invalidateRecipes?.(); }
    }
    st.added++;
  }
  if (fresh) return st;
  // smelting (furnace, blast furnace, smoker, campfire) with classic xp per recipe
  for (const r of REF) {
    if (r.t !== 'cook' || missingNames(r).length) continue;
    const want = idOf(r.o, 'out');
    for (const i of r.i[0] === '#' ? tagOf(r.i).members : [idOf(r.i)]) {
      if (R.SMELT[i] !== want) { R.SMELT[i] = want; st.smelt++; }
      R.SMELT_INFO[i] = { xp: r.xp, s: r.s };
      R.SMELT_XP_BY_OUT[ITEMS[want].name] ??= r.xp;
    }
  }
  // stonecutter: classic cuts the registry-derived table does not have
  for (const r of REF) {
    if (r.t !== 'cut' || missingNames(r).length) continue;
    const i = idOf(r.i), o = idOf(r.o, 'out'), have = cuts(i).find(x => x.out === o);
    if (have && have.n === r.n) continue;
    if (!(CUT_EXTRA[i] ||= []).some(x => x.out === o)) { CUT_EXTRA[i].push({ out: o, n: r.n }); st.cuts++; }
  }
  resetCuts();
  // nether wood: no fuel, no charcoal
  for (const t of ['log', 'planks', 'wooden_slab', 'wooden']) for (const id of tag(t)) if (NETHER_WOOD.has(woodFamily(id))) { delete R.FUEL[id]; if (t === 'log' && R.SMELT[id] === B.charcoal) delete R.SMELT[id]; }
  // fuel: classic burn times exactly
  for (const [k, v] of Object.entries(FUEL_REF)) for (const id of k[0] === '#' ? fuelTag(k) : [idOf(k)].filter(x => x)) if (R.FUEL[id] !== v) { R.FUEL[id] = v; st.fuel++; }
  return st;
}
