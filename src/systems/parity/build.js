// Building parity: stairs (facing, upside-down) and slabs (top halves, doubling into the full block) for every
// family the importer made; coloured plaster powder that sets in water (concrete), fired clay dyed in 16 colours
// and glazed in the kiln; travel chests that keep what they hold (shulker box); the rift chest, one private store
// that every rift chest opens (ender chest); recipe unlocks when you first hold an ingredient.
import * as BAL from '../../balance.js';
import { canMerge, mixInto, tailCopy } from '../../magic/essence.js';   // similar things bundle; each item keeps its essence
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, UI_SCREENS } from '../../registry.js';
import { shaped, shapeless, SMELT, RECIPES } from '../../recipes.js';
import { FAMILY, COLOR_IDS } from '../../content/imported.js';
import { COLOR_BEDS } from '../../content/parity.js';
import { tag } from '../../materials.js';
import { familyOf, bundleAccepts, isBookStack, isBasket, isCrate, roomIn, sortBasket, CAPACITY, sortBooks, counted as countedBox, dishJoins, joinDish, splitDish } from '../../stacking.js';   // a bundle holds one family (Leif 2026-11-27)
import { orientedId, orientable, facingToward, sixWay, baseOf } from '../../orient.js';

// ---------------------------------------------------------------- stairs and slabs
export const STAIR = new Map(), SLAB = new Map();   // any member id -> its family list
for (const f of Object.values(FAMILY)) {
  if (f.stairs?.length === 8) for (const id of f.stairs) STAIR.set(id, f);
  if (f.slab?.length === 2) for (const id of f.slab) SLAB.set(id, f);
}
const look = g => { const p = g.player; return { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) }; };
// stairs: dir 0 high side +x, 1 -x, 2 +z, 3 -z (the high side away from you); upside down from a ceiling or the upper half of a side
export function stairId(f, lx, lz, n, py) {
  const dir = Math.abs(lx) > Math.abs(lz) ? (lx > 0 ? 0 : 1) : (lz > 0 ? 2 : 3);
  const top = n[1] < 0 || (n[1] === 0 && py - Math.floor(py) > 0.5);
  return f.stairs[(top ? 4 : 0) + dir];
}
function cellFor(g, hit) {
  const hd = hit.def || BLOCKS[g.world.get(hit.x, hit.y, hit.z)];
  if (hd?.replaceable && !hd.liquid) return [hit.x, hit.y, hit.z];
  return [hit.x + hit.n[0], hit.y + hit.n[1], hit.z + hit.n[2]];
}
const free = (g, x, y, z) => { const c = g.world.get(x, y, z); return c >= 0 && (c === 0 || BLOCKS[c]?.replaceable); };
const overlapsPlayer = (g, x, y, z) => { const p = g.player, hw = p.w / 2; return x < p.pos.x + hw && x + 1 > p.pos.x - hw && y < p.pos.y + p.h && y + 1 > p.pos.y && z < p.pos.z + hw && z + 1 > p.pos.z - hw; };
function placeAt(g, x, y, z, id, stack) { g.world.set(x, y, z, id); g.audio?.place?.(BLOCKS[id]?.sound); g.player.consumeHeld(1); g.ui?.refillHeld?.(stack); g.swing = 6; return true; }
export function useStairs({ game: g, hit, stack }) {
  const f = STAIR.get(stack.id); if (!f || !hit || g.player.sneak && BLOCKS[g.world.get(hit.x, hit.y, hit.z)]?.ui) return false;
  if (BLOCKS[g.world.get(hit.x, hit.y, hit.z)]?.ui && !g.player.sneak) return false;
  const [x, y, z] = cellFor(g, hit); if (!free(g, x, y, z) || overlapsPlayer(g, x, y, z)) return true;
  const L = look(g); return placeAt(g, x, y, z, stairId(f, L.x, L.z, hit.n, hit.p?.y ?? y), stack);
}
export function useSlab({ game: g, hit, stack }) {
  const f = SLAB.get(stack.id); if (!f || !hit) return false;
  if (BLOCKS[g.world.get(hit.x, hit.y, hit.z)]?.ui && !g.player.sneak) return false;
  const [bottom, top] = f.slab, here = g.world.get(hit.x, hit.y, hit.z);
  // onto the open face of a half of the same kind: it becomes the full block
  if ((here === bottom && hit.n[1] > 0) || (here === top && hit.n[1] < 0)) return f.full ? placeAt(g, hit.x, hit.y, hit.z, f.full, stack) : false;
  const [x, y, z] = cellFor(g, hit), there = g.world.get(x, y, z);
  if ((there === bottom || there === top) && f.full) return placeAt(g, x, y, z, f.full, stack);   // the other half of a cell that has one
  if (!free(g, x, y, z) || overlapsPlayer(g, x, y, z)) return true;
  const upper = hit.n[1] < 0 || (hit.n[1] === 0 && (hit.p?.y ?? y) - Math.floor(hit.p?.y ?? y) > 0.5);
  return placeAt(g, x, y, z, upper ? top : bottom, stack);
}
for (const f of Object.values(FAMILY)) {
  if (f.stairs?.length === 8 && ITEMS[f.stairs[0]] && !BLOCKS[f.stairs[0]].stairs) ITEMS[f.stairs[0]].useOnBlock = useStairs;   // core oak/cobble/brick stairs keep main.js
  if (f.slab?.length === 2 && ITEMS[f.slab[0]]) ITEMS[f.slab[0]].useOnBlock = useSlab;
}

// ---------------------------------------------------------------- colours: plaster (concrete), fired clay, glazed tiles
const COLORS16 = Object.keys(COLOR_IDS.plaster || {});
export function setsTo(id, nbs) {
  const d = BLOCKS[id]; if (!d?.powder || !d.color) return id;
  const wet = nbs.some(n => n > 0 && BLOCKS[n]?.liquid && (BLOCKS[n].fluid || BLOCKS[n].name) === 'water');
  return wet ? (B[d.color + '_concrete'] ?? COLOR_IDS.plaster?.[d.color] ?? id) : id;
}
for (const c of COLORS16) {
  const dye = B[c + '_dye'], powder = COLOR_IDS.plaster_powder?.[c], clay = COLOR_IDS.fired_clay?.[c], glazed = COLOR_IDS.glazed_tiles?.[c];
  if (dye !== undefined && powder !== undefined) shapeless([dye, B.sand, B.sand, B.sand, B.sand, B.gravel, B.gravel, B.gravel, B.gravel], powder, 8, 'parity');
  if (dye !== undefined && clay !== undefined && B.fired_clay !== undefined && c !== 'plain') shaped(['CCC', 'CDC', 'CCC'], { C: B.fired_clay, D: dye }, clay, 8, 'parity');
  if (clay !== undefined && glazed !== undefined) SMELT[clay] ??= glazed;
}
if (B.fired_clay !== undefined && B.clay !== undefined) {   // classic: a clay block fires to fired clay (terracotta); clay lumps to bricks
  SMELT[B.clay] = B.fired_clay;
  if (B.clay_lump !== undefined && B.brick !== undefined) { SMELT[B.clay_lump] ??= B.brick; if (!RECIPES.some(r => r.out === B.bricks && r.key && Object.values(r.key).includes(B.brick))) shaped(['BB', 'BB'], { B: B.brick }, B.bricks, 1, 'parity'); if (!RECIPES.some(r => r.out === B.clay && r.key)) shaped(['LL', 'LL'], { L: B.clay_lump }, B.clay, 1, 'parity'); }
}

// coloured beds: 3 wool of a colour over 3 planks, or any bed + a dye (classic)
{
  const beds = [B.bed, ...Object.values(COLOR_BEDS)];
  for (const [c, id] of Object.entries(COLOR_BEDS)) {
    const wool = B[c + '_wool'], dye = B[c + '_dye'];
    if (wool !== undefined) shaped(['WWW', 'PPP'], { W: wool, P: tag('planks') }, id, 1, 'parity');
    if (dye !== undefined) shapeless([beds, dye], id, 1, 'parity');
  }
  if (B.red_dye !== undefined) shapeless([beds, B.red_dye], B.bed, 1, 'parity');
}

// ---------------------------------------------------------------- travel chests keep their things
const TRAVEL = new Set(Object.values(COLOR_IDS.travel_chest || {}));
const isTravel = id => TRAVEL.has(baseOf(id));
export function breakTravel({ x, y, z, game: g }) {
  const id = g.world.get(x, y, z), k = g.beKey(x, y, z), be = g.blockEntities.get(k);
  // contents ride on the item as a compact list with slots (no empty entries: the UI counts stack.items like a bundle's)
  const items = be?.items?.some(Boolean) ? be.items.map((s, slot) => (s ? { ...s, slot } : null)).filter(Boolean) : null;
  g.blockEntities.delete(k); g.world.set(x, y, z, 0);
  g.particles?.chips?.(x, y, z, BLOCKS[id].tiles.side, 32, 18); g.audio?.brk?.(BLOCKS[id].sound);
  if (g.player.mode !== 'creative' || items) g.entities.dropItem(baseOf(id), 1, x + 0.5, y + 0.4, z + 0.5, items ? { items } : null);
  g.events?.emit?.('mine', id, x, y, z);
  return false;   // handled: main.js must not spill the contents
}
export function placeTravel({ game: g, hit, stack }) {
  if (!stack.items || !hit) return false;
  if (BLOCKS[g.world.get(hit.x, hit.y, hit.z)]?.ui && !g.player.sneak) return false;
  const [x, y, z] = cellFor(g, hit); if (!free(g, x, y, z) || overlapsPlayer(g, x, y, z)) return true;
  const p = g.player, L = look(g), id = orientable(stack.id) ? orientedId(stack.id, facingToward(L.x, Math.sin(p.pitch || 0), L.z, sixWay(stack.id))) : stack.id;
  g.world.set(x, y, z, id);
  const be = g.blockEntity(x, y, z, 'chest'); be.items = new Array(27).fill(null);
  for (const it of stack.items) if (it) { const { slot, ...st } = it; const i = slot >= 0 && slot < 27 && !be.items[slot] ? slot : be.items.indexOf(null); if (i >= 0) be.items[i] = st; }
  g.audio?.place?.(BLOCKS[id].sound); if (p.mode !== 'creative') p.inv[p.sel] = null; g.ui?.refresh?.(); g.swing = 6;
  return true;
}
// a travel chest never goes inside another one (classic)
export const nestable = (st) => !(st && isTravel(st.id));
for (const id of TRAVEL) { if (BLOCKS[id]) BLOCKS[id].onBreak = breakTravel; if (ITEMS[id]) { ITEMS[id].useOnBlock = placeTravel; ITEMS[id].maxStack = 1; ITEMS[id].noNest = true; } }
for (const d of BLOCKS) if (d && d.orientBase !== undefined && TRAVEL.has(d.orientBase)) d.onBreak = breakTravel;
if (B.plain_travel_chest !== undefined && B.chest !== undefined && B.tide_shard !== undefined) shaped(['S', 'C', 'S'], { S: B.tide_shard, C: B.chest }, B.plain_travel_chest, 1, 'parity');
for (const c of COLORS16) { const t = COLOR_IDS.travel_chest?.[c], dye = B[c + '_dye']; if (t !== undefined && dye !== undefined && B.plain_travel_chest !== undefined) shapeless([B.plain_travel_chest, dye], t, 1, 'parity', { keep: true }); }

// ---------------------------------------------------------------- the rift chest: one store for you, wherever
export const RIFT = { items: new Array(27).fill(null) };
UI_SCREENS.rift_chest = (g) => { g.ui.chestScreen(RIFT.items); g.audio?.play?.('teleport'); };
if (B.rift_chest !== undefined) shaped(['OOO', 'OEO', 'OOO'], { O: B.obsidian, E: B.void_eye }, B.rift_chest, 1, 'parity');

// ---------------------------------------------------------------- recipe unlocks (classic: when an ingredient is first held)
const keyIds = r => { const out = new Set(); const add = v => { if (Array.isArray(v)) v.forEach(add); else if (typeof v === 'number') out.add(v); }; if (r.shapeless) r.shapeless.forEach(add); if (r.key) Object.values(r.key).forEach(add); return out; };
let byIngredient = null, nR = -1;
export function unlocksFor(id) {
  if (!byIngredient || RECIPES.length !== nR) { nR = RECIPES.length; byIngredient = new Map(); for (const r of RECIPES) for (const i of keyIds(r)) { if (!byIngredient.has(i)) byIngredient.set(i, new Set()); byIngredient.get(i).add(r.out); } }
  return byIngredient.get(id) || new Set();
}
export function unlockFrom(p, ids) { let n = 0; for (const id of ids) for (const out of unlocksFor(id)) if (!p.known.has(out)) { p.known.add(out); n++; } return n; }

let installed = null;
system({
  name: 'parity_build',
  tick(g) {
    if (installed !== g) { installed = g; g.events?.on?.('pickup', id => unlockFrom(g.player, [id])); }
    if (g.ticks % 40 === 0 && g.player?.known) unlockFrom(g.player, g.player.inv.filter(Boolean).map(s => s.id));
  },
  onNeighbor(g, x, y, z, old, b, isNb) {
    const id = isNb ? g.world.get(x, y, z) : b; if (!(id > 0) || !BLOCKS[id]?.powder) return;
    const w = g.world, n = setsTo(id, [w.get(x + 1, y, z), w.get(x - 1, y, z), w.get(x, y + 1, z), w.get(x, y - 1, z), w.get(x, y, z + 1), w.get(x, y, z - 1)]);
    if (n !== id) w.set(x, y, z, n);
  },
  save() { return { rift: RIFT.items }; },
  load(o) { RIFT.items = (o?.rift || new Array(27).fill(null)); while (RIFT.items.length < 27) RIFT.items.push(null); },
});

// ---------------------------------------------------------------- bundles (classic weights; an override on the UI
// instance, ui.js untouched): any item goes in; each weighs 64 / its stack size, a bundle inside weighs 4 + its
// contents; 64 in all; stacks keep every field (enchantments, wear, names)
export const BUNDLE = BAL.PARITY.BUNDLE;
// every bundle kind: the gathered bundle and the importer's dyed bundles (def.bundle)
export const isBundleDef = d => !!d && (d.name === 'gathered_bundle' || !!d.bundle);   // classic numbers live in src/balance.js
export function weightOf(st) {
  if (!st) return 0;
  if (st.items && isBundleDef(ITEMS[st.id])) return BUNDLE.nested + bundleWeight(st);
  return (BUNDLE.cap / (ITEMS[st.id]?.maxStack || 64)) * (st.n || 1);
}
export function bundleWeight(b) { return (b.items || []).reduce((t, x) => t + weightOf(x), 0); }
// Leif 2026-11-27: "completely different items like iron ore, copper ingots and beds cannot be bundled together":
// only things with a bundle family go in (src/stacking.js), never blocks, beds, tools, armour or other bundles
export function bundleable(st) {
  const d = st && ITEMS[st.id];
  if (!d || d.noNest || isBundleDef(d)) return false;
  return !!familyOf(st.id);
}
export function bundlePut(b, st) {
  b.items ||= [];
  if (st === b || !bundleAccepts(b, st)) return 0;   // one family per bundle, fixed by its first thing
  const books = isBookStack(b), counted = countedBox(b);   // book stacks, baskets, crates and the family containers count things one by one   // book stacks, baskets and crates count things one by one
  const per = counted ? 1 : st.items && isBundleDef(ITEMS[st.id]) ? weightOf({ ...st, n: 1 }) : BUNDLE.cap / (ITEMS[st.id]?.maxStack || 64);
  const room = counted ? roomIn(b) : BUNDLE.cap - bundleWeight(b), k = Math.min(st.n, Math.floor(room / per + 1e-9)); if (k <= 0) return 0;
  const { n, ...extra } = st, plain = !st.items;   // similar things bundle together, each keeping its essence
  if (plain && !books && Array.isArray(st.dishes)) {   // mixed dishes carry one recipe per portion: moved by the dish rules, the top ones first
    const to = b.items.find(x => !x.items && dishJoins(x, st) && x.n + k <= (ITEMS[st.id]?.maxStack || 64));
    if (to) joinDish(to, st, k); else if (k < n) b.items.push(splitDish(st, k)); else { b.items.push({ ...st }); st.n = 0; }
    if (isBasket(b)) sortBasket(b);
    return k;
  }
  const same = plain && b.items.find(x => x.id === st.id && !x.items && canMerge(x, st) && x.n + k <= (ITEMS[st.id]?.maxStack || 64));
  if (same) { mixInto(same, st, k); same.n += k; } else if (books) { for (let j = 0; j < k; j++) { b.items.push(tailCopy(st, 1)); st.n--; } st.n += k; } else b.items.push(st.items ? { ...extra, id: st.id, n: k } : tailCopy(st, k));   // (each book the top one each time: st.n restored, lowered by k below)
  if (books) b.items = sortBooks(b.items);   // by category, rarity, quality
  if (isBasket(b)) sortBasket(b);   // the food that spoils soonest on top: it comes out and is eaten first
  st.n -= k; return k;
}
// the watchdog counts what a bundle (or a travel chest) holds, all the way down, so nested bundles are covered too
export const countThings = (s) => (!s ? 0 : s.items ? s.items.reduce((t, x) => t + countThings(x), 0) : s.n || 0);
system({
  name: 'parity_bundles',
  tick(g) {
    const ui = g.ui;
    if (ui && !ui.parityBundles && ui.bundlePut) {
      ui.parityBundles = true; ui.bundleable = bundleable; ui.bundlePut = bundlePut;
      ui.bundleCount = b => countThings(b);
      ui.countItems = function (extra = []) {
        let n = 0; const add = s => { n += countThings(s); }, p = this.game.player;
        for (const s of p.inv) add(s); for (const s of p.armor || []) add(s); for (const s of p.offhand || []) add(s);
        for (const arr of new Set([...(this.watchArrs || []), ...extra])) if (arr !== p.inv && arr !== p.armor && arr !== p.offhand) for (const s of arr) add(s);
        add(this.cursor); return n;
      };
    }
  },
});
