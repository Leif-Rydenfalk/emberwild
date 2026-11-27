// The settlement's store: real chests with real stacks. The folk's ledger (vx.stock: wood, stone, raw, and the
// larder s.food) is kept equal to what the store chests hold plus a small abstract remainder (a log split into
// planks, a loaf not yet baked, everything while there is no chest yet). Each sync folds both ways: what the folk
// spent or earned since the last sync goes into or out of the chests as stacks; what the player took out or put
// in shows in the ledger. Store chests are only ever ones the folk placed or ones standing inside a house the folk
// built; a player's chest anywhere else is never touched.
//
// Cooking at a kitchen pot uses the kitchen's own rules (src/kitchen/pot.js): a recipe from POT_RECIPES filled
// from the store, water from the well, stirring, bowls in the bowl slot, portions served into the store.
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { POT, ING_SLOTS, BOWL_SLOT, OUT_SLOT, hasIngredients, addWater, stir } from '../kitchen/pot.js';
import { POT_RECIPES } from '../kitchen/recipes.js';

const nm = id => (ITEMS[id]?.name ?? BLOCKS[id]?.name) || '';
export const RAW = new Set(['wheat', 'carrot', 'potato', 'beetroot', 'cabbage', 'onion', 'tomato', 'rice', 'pumpkin', 'pumpkin_slice', 'apple', 'bramble_berries', 'egg', 'brown_mushroom', 'red_mushroom', 'sugar']);
// what one item is worth to the ledger: [class, units]
export function worth(id) {
  if (!id) return null;
  const n = nm(id);
  if (RAW.has(n)) return ['raw', 1];
  if (/_planks$/.test(n)) return ['wood', 1];
  if (/_log$/.test(n)) return ['wood', 4];
  if (/^(cobblestone|stone|cobbled_duskstone|sandstone|mud_bricks|stone_bricks)$/.test(n)) return ['stone', 1];
  if (ITEMS[id]?.kitchenFood) return ['food', 6];
  if (ITEMS[id]?.food > 0) return ['food', ITEMS[id].food];
  return null;
}
export const MATS = ['wood', 'stone', 'raw', 'food'];
const maxOf = id => ITEMS[id]?.maxStack ?? BLOCKS[id]?.maxStack ?? 64;
export function totals(chests) {
  const t = { wood: 0, stone: 0, raw: 0, food: 0 };
  for (const items of chests) for (const st of items) { if (!st) continue; const w = worth(st.id); if (w) t[w[0]] += w[1] * st.n; }
  return t;
}
// add n of an item into the first chests with room; returns what did not fit
export function putItem(chests, id, n, extra) {
  const mx = extra ? 1 : maxOf(id);
  for (const items of chests) for (let i = 0; i < items.length && n > 0; i++) {
    const st = items[i];
    if (st && st.id === id && !extra && !st.food && st.n < mx) { const k = Math.min(n, mx - st.n); st.n += k; n -= k; }
  }
  for (const items of chests) for (let i = 0; i < items.length && n > 0; i++) if (!items[i]) { const k = Math.min(n, mx); items[i] = { id, n: k, ...(extra || {}) }; n -= k; }
  return n;
}
// take up to `units` of a class (largest stacks last so a whole log is broken only when needed); returns units taken
export function takeUnits(chests, mat, units) {
  let got = 0;
  for (const items of chests) for (let i = 0; i < items.length && got < units; i++) {
    const st = items[i]; if (!st) continue;
    const w = worth(st.id); if (!w || w[0] !== mat) continue;
    while (st.n > 0 && got < units) { st.n--; got += w[1]; }
    if (st.n <= 0) items[i] = null;
  }
  return got;
}
// take named items (any of `names`), n of them; returns the stacks taken
export function takeNamed(chests, names, n = 1) {
  const out = [];
  for (const items of chests) for (let i = 0; i < items.length && n > 0; i++) {
    const st = items[i]; if (!st || !names.includes(nm(st.id))) continue;
    const k = Math.min(n, st.n); st.n -= k; n -= k; out.push({ id: st.id, n: k, ...(st.food ? { food: st.food } : {}) });
    if (st.n <= 0) items[i] = null;
  }
  return out;
}
const UNIT = { wood: () => B.oak_planks, stone: () => B.cobblestone, raw: () => B.wheat, food: () => B.bread };
// fold the ledger and the chests together. vx: { stock, carry, last }, larder: s (s.food)
export function syncStore(vx, s, chests) {
  const cur = { ...vx.stock, food: s.food };
  // first sync: everything the folk own is still abstract (no chest has seen it); it goes in now
  if (!vx.last$) vx.carry = { wood: cur.wood || 0, stone: cur.stone || 0, raw: cur.raw || 0, food: cur.food || 0 };
  vx.carry ||= { wood: 0, stone: 0, raw: 0, food: 0 };
  const last = vx.last$ || cur;
  const C = totals(chests);
  for (const m of MATS) {
    const delta = (cur[m] || 0) - (last[m] || 0);
    let want = Math.max(0, C[m] + (vx.carry[m] || 0) + delta);   // what the folk should own now
    // make the chests hold `want` (whole units), the rest stays abstract in carry
    let have = C[m];
    if (have > want) { takeUnits(chests, m, have - want); have = totals(chests)[m]; }
    const unit = m === 'food' ? (ITEMS[B.bread]?.food || 5) : 1;
    let room = Math.floor((want - have) / unit);
    if (room > 0 && chests.length) { const left = putItem(chests, UNIT[m](), room); have += (room - left) * unit; }
    vx.carry[m] = Math.max(0, want - have);
    if (m === 'food') s.food = want; else vx.stock[m] = want;
  }
  vx.last$ = { ...vx.stock, food: s.food };
  return C;
}
// a store chest is the folk's own (placed by them) or stands inside a house they built
export const isChest = id => /chest$|^barrel$/.test(BLOCKS[id]?.name || '');
export function storeAllowed(pos, mine, houseBoxes) {
  if (mine) return true;
  const [x, y, z] = pos;
  return houseBoxes.some(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && y >= b.y && y <= b.y + 12);
}

// ---------- the kitchen pot ----------
// what a recipe needs, filled from the chests if every need can be met (all or nothing)
function fillRecipe(chests, r) {
  const plan = [];
  const count = names => { let n = 0; for (const items of chests) for (const st of items) if (st && names.includes(nm(st.id))) n += st.n; return n; };
  const used = {};
  for (const need of r.needs) {
    const names = Array.isArray(need) ? need : need.any, n = Array.isArray(need) ? 1 : need.n || 1;
    const pick = names.find(x => count([x]) - (used[x] || 0) >= n);
    if (!pick) return null;
    used[pick] = (used[pick] || 0) + n; plan.push([pick, n]);
  }
  return plan;
}
export function pickRecipe(chests) {
  for (const r of POT_RECIPES) { if (r.key === 'tomato_sauce') continue; const p = fillRecipe(chests, r); if (p) return { r, p }; }
  return null;
}
// one visit by a cook: collect what is served, keep bowls in, fill a recipe, water, stir. Returns what happened.
export function tendPot(be, kind, chests, o = {}) {
  const out = { served: 0, filled: null, stirred: false };
  const res = be.slots[OUT_SLOT];
  if (res) { if (putItem(chests, res.id, res.n, res.food ? { food: res.food } : null) === 0) { be.slots[OUT_SLOT] = null; out.served = res.n; } }
  if (be.cooked) {
    if (!be.slots[BOWL_SLOT]) { const bw = takeNamed(chests, ['bowl'], 4)[0]; if (bw) be.slots[BOWL_SLOT] = bw; else if (o.makeBowls?.()) be.slots[BOWL_SLOT] = { id: B.bowl, n: 4 }; }
    return out;
  }
  if (!hasIngredients(be)) {
    const pr = pickRecipe(chests); if (!pr) return out;
    let i = 0;
    for (const [name, n] of pr.p) for (const st of takeNamed(chests, [name], n)) { be.slots[i++] = st; if (i >= ING_SLOTS) break; }
    out.filled = pr.r.key;
  }
  if (o.water) while (addWater(be, kind)) { /* from the well */ }
  out.stirred = stir(be, o.ticks ?? 0);
  return out;
}
export const potKind = id => BLOCKS[id]?.potKind || (BLOCKS[id]?.name === 'cooking_pot' ? 'metal' : BLOCKS[id]?.name === 'wooden_pot' ? 'wood' : null);
export { POT };
