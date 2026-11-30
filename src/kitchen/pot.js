// Pot block entity: 9 ingredient slots, a container slot (bowls), an output slot, a water level, a heat
// reading from the block below, cooking progress, stirring, overheating and burning. Pure logic; the
// content module wires it to blocks, screens and the world.
import { propRuns } from '../itemprops.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { freshFactor } from '../magic/freshness.js';
import { computeProfile, groupInputs } from './profile.js';
import { matchRecipe, RECIPE_BY_KEY } from './recipes.js';
import { sanctify } from './powers.js';

export const ING_SLOTS = 9, BOWL_SLOT = 9, OUT_SLOT = 10;
export const POT = {
  wood:  { cook: 400, safe: 500, span: 500, dry: 260, water: 2, speed: 0.85 },
  metal: { cook: 240, safe: 2400, span: 1200, dry: 700, water: 3, speed: 1.25 },
};
export const newPot = () => ({ slots: new Array(11).fill(null), water: 0, prog: 0, stirs: 0, heat: 0, over: 0, burn: 0, cooked: null, portions: 0, lastStir: -99 });

// heat a block gives the pot standing on it: 0 none ... 1.6 lava. Packages can set def.heat on their blocks.
const LIT = new Set(['campfire', 'kiln_lit', 'blast_kiln_lit', 'smoke_oven_lit', 'stove_lit']);
export function heatOfBlock(id) {
  const d = id > 0 ? BLOCKS[id] : null; if (!d) return 0;
  if (d.heat !== undefined) return d.heat;
  if (d.fire) return 1;
  if (LIT.has(d.name)) return d.name === 'campfire' ? 1 : 0.9;
  if ((d.fluid || (d.liquid ? d.name : '')) === 'lava') return 1.6;
  if (d.name === 'magma_rock') return 0.6;
  return 0;
}
export const heatBelow = (world, x, y, z) => heatOfBlock(world.get(x, y - 1, z));

const isBucketish = id => /_bucket$/.test(ITEMS[id]?.name || '');
export const hasIngredients = be => be.slots.slice(0, ING_SLOTS).some(Boolean);

// water from a bucket: returns true when it went in
export function addWater(be, kind = 'wood') {
  if (be.cooked || be.water >= POT[kind].water) return false;
  be.water++; return true;
}
export function takeWater(be) { if (be.cooked || be.water <= 0) return false; be.water--; return true; }
// a stirring action (stick or spoon). One counts per 10 ticks; it also pulls a finished pot back from burning.
export function stir(be, ticks = 0) {
  if (ticks - be.lastStir < 10) return false;
  be.lastStir = ticks;
  if (be.cooked) { be.over = Math.max(0, be.over - 80); return true; }
  if (!hasIngredients(be)) return false;
  be.stirs = Math.min(40, be.stirs + 1); return true;
}

// one tick with `heat` from below. Returns { ev: 'done' | 'burnt' | null, remainders: [stacks] }.
export function potTick(be, heat, kind = 'wood', home = null) {
  const P = POT[kind]; be.heat = heat; be.kind = kind;
  const res = { ev: null, remainders: [] };
  if (heat <= 0) return res;
  if (be.cooked) {
    be.over += heat;
    const was = be.burn;
    if (be.over > P.safe) be.burn = Math.min(1, (be.over - P.safe) / P.span);
    if (be.burn >= 1 && was < 1) res.ev = 'burnt';
    return res;
  }
  if (!hasIngredients(be)) return res;
  be.prog += heat * P.speed;
  if (!be.water) be.burn = Math.min(1, be.burn + heat / P.dry);   // a dry pot scorches while it cooks
  if (be.prog >= P.cook) {
    const items = [];
    for (let i = 0; i < ING_SLOTS; i++) {
      const s = be.slots[i]; if (!s) continue;
      const fz = freshFactor(s);   // stale ingredients make a poorer pot; blessed and cursed ones go in as themselves (src/itemprops.js)
      for (const r of propRuns(s)) items.push({ id: s.id, n: r.n, ...(s.m ? { m: s.m } : {}), ...(fz < 1 ? { fz } : {}), ...(r.pr ? { pr: r.pr } : {}) });
      if (isBucketish(s.id) && B.bucket !== undefined) res.remainders.push({ id: B.bucket, n: s.n });
      be.slots[i] = null;
    }
    const recipe = kind === 'metal' ? matchRecipe(groupInputs(items), be.water) : null;
    let portions = computeProfile(items, { water: be.water, stirs: be.stirs, kind, recipe, home }).portions;
    if (recipe?.portions) portions = recipe.portions(portions);
    be.cooked = { items, water: be.water, stirs: be.stirs, kind, recipe: recipe?.key || null, portions };
    be.portions = portions;
    be.water = 0; be.prog = 0; be.stirs = 0; be.over = 0;
    res.ev = 'done';
  }
  return res;
}

// the profile one portion has right now (burn included)
export function currentProfile(be) {
  const c = be.cooked; if (!c) return null;
  const prof = computeProfile(c.items, { water: c.water, stirs: c.stirs, kind: c.kind, burn: be.burn, recipe: c.recipe ? RECIPE_BY_KEY[c.recipe] : null, portions: c.portions }).profile;
  return c.place ? sanctify(prof, c.place) : prof;   // cooked at a shrine: blessed; in an evil place: tainted
}
// item id for a profile name: content.js fills FOOD_ITEM (name -> id)
export const FOOD_ITEM = {};
// a recipe's container: null (served by hand), a name (drinks: a glass flask) or the bowl
export const containerFor = be => { const r = be.cooked?.recipe && RECIPE_BY_KEY[be.cooked.recipe]; return r && r.container === null ? null : r && typeof r.container === 'string' && B[r.container] !== undefined ? B[r.container] : B.bowl; };
// serve one portion; `container` is the stack offered (a bowl), or null. Returns the food stack or null.
export function serve(be, container) {
  if (!be.cooked || be.portions <= 0) return null;
  const need = containerFor(be);
  if (need !== null && (!container || container.id !== need || container.n <= 0)) return null;
  const prof = currentProfile(be);
  const id = FOOD_ITEM[prof.name] ?? FOOD_ITEM.slush;
  if (need !== null) container.n--;
  if (--be.portions <= 0) { be.cooked = null; be.portions = 0; be.burn = 0; be.over = 0; }
  return { id, n: 1, food: prof };
}
// the UI container slot feeds the output slot
export function autoServe(be) {
  if (be.slots[OUT_SLOT] || !be.cooked) return false;
  const c = be.slots[BOWL_SLOT];
  const out = serve(be, c);
  if (!out) return false;
  if (c && c.n <= 0) be.slots[BOWL_SLOT] = null;
  be.slots[OUT_SLOT] = out; return true;
}
