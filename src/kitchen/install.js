// Kitchen behaviour: block entities (pots, stove, cutting board), block and item use, eating pot food,
// the skillet, new crops on farmland / rich soil / paddies, compost, Nourishment and Comfort, recipes.
// Node-safe: no document at import (screens build DOM only when opened).
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { SYSTEMS, BE_TYPES, BE_TICK, UI_SCREENS } from '../registry.js';
import { EFFECTS } from '../effects.js';
import { TABLES } from '../cooking.js';
import { CROP, CROP_KINDS, cropTick, lightAt, growChance, isWater } from '../farming.js';
import * as POT from './pot.js';
import { profileOf, applyProfile, computeProfile } from './profile.js';
import { cutResult, cutsFor, skilletResult, SKILLET_TICKS, FEASTS, POT_RECIPES, craftingList } from './recipes.js';
import { slushIcon } from './paint.js';
import { dishRuns } from '../stacking.js';
import { auraOf } from '../magic/aura.js';
import { potScreen, stoveScreen } from './screens.js';
import { CROPS } from './pantry.js';
import { tickPowers, installPowers, onEatItem, shareFeast } from './powers.js';
import { wirePreserves } from './preserve.js';
import { installOrchard, tellTales, tomatoRopeTick, plantColony, butcher, addLarderRecipes } from './orchardplay.js';
import { installWorldFood, addMenuRecipes } from './worldfood.js';
import { evilAt, POLARITY } from '../magic/polarity.js';

export const KSTATE = { eat: null, skillet: null, game: null, smelt: {} };
const FUEL_FALLBACK = { coal: 8, stick: 0.5, oak_planks: 1.5, oak_log: 1.5, bamboo: 0.25 };
export const fuelOf = id => TABLES.fuel?.[id] ?? FUEL_FALLBACK[ITEMS[id]?.name];
const creative = g => g.player?.mode === 'creative';
const drop = (game, id, n, x, y, z, extra) => { if (id !== undefined && n > 0) game.entities?.dropItem?.(id, n, x + 0.5, y + 0.7, z + 0.5, extra); };
const giveOrDrop = (game, st) => { const { id, n, ...ex } = st; const left = game.player.give(id, n, Object.keys(ex).length ? ex : null); if (left && game.stash?.([{ ...st, n: left }])) return; if (left) drop(game, id, left, game.player.pos.x, game.player.pos.y, game.player.pos.z, Object.keys(ex).length ? ex : null); };

// ---------------------------------------------------------------- effects (registered into effects.js)
EFFECTS.nourishment ??= { glyph: 'ᛠ', color: '#e0a040' };   // no hunger drain while it lasts (healing still costs)
EFFECTS.comfort ??= { glyph: 'ᚦ', color: '#d8b080' };       // shrugs off slowness and cold
export function tickFoodEffects(p) {
  if (!p?.fx) return;
  if (p.fx.level('nourishment') && !(p.health < 20 && p.food >= 18)) p.exhaustion = 0;
  if (p.fx.level('comfort')) { if (p.fx.on.slow) p.fx.remove('slow'); if (p.freeze) p.freeze = 0; if (p.cold) p.cold = 0; }
  tickPowers(KSTATE.game, p);   // well fed, craving, blessed (src/kitchen/powers.js)
}

// ---------------------------------------------------------------- crops
export const KITCHEN_CROP_KINDS = ['tomatoes', 'onions', 'cabbages', 'rice'];
// wild crops for flora / worldgen pools (the mature block, the climate it likes, what breaking gives)
export const WILD_CROPS = [
  { crop: 'tomatoes', block: 'tomatoes_3', temp: [0.4, 1], humid: [0, 1], ground: ['grass'] },
  { crop: 'onions', block: 'onions_3', temp: [-0.2, 0.6], humid: [-1, 0.6], ground: ['grass'] },
  { crop: 'cabbages', block: 'cabbages_3', temp: [-0.5, 0.4], humid: [-0.2, 1], ground: ['grass'] },
  { crop: 'rice', block: 'rice_3', temp: [0.2, 1], humid: [0.4, 1], ground: ['mud', 'grass'], nearWater: true },
];
export const RICH_SOIL = { points: 4, extraStage: 0.15, mult: 1.25 };
// the pantry's crops (src/kitchen/pantry.js): soil, light window, harvest by hand for bushes and fruit trees
export const SOILS = { colony: () => new Set([B.rich_soil, B.rich_farmland]), farmland: () => FARMLANDS(), shroom: () => new Set([B.dirt, B.grass, B.rich_soil, B.rich_farmland, B.farmland, B.farmland_wet, B.podzol, B.moss_block, B.mycelium].filter(v => v !== undefined)), orchard: () => new Set([B.grass, B.dirt, B.farmland, B.farmland_wet, B.rich_soil, B.rich_farmland, B.podzol].filter(v => v !== undefined)) };
function addMenuCrops() {
  for (const c of CROPS) {
    const base = B[c.name + '_0']; if (base === undefined) continue;
    CROP_KINDS[c.name] = { soil: c.soil, scale: c.soil === 'orchard' ? 0.35 : 0.5, light: c.light[0], maxLight: c.light[1], bm: 'ages8', pick: c.pick, holy: c.soul?.pol > 0, menu: true };
    for (let s = 0; s < 4; s++) {
      CROP[base + s] = { kind: c.name, stage: s, stages: 4, base, rule: CROP_KINDS[c.name] };
      const d = BLOCKS[base + s], mature = s === 3;
      Object.assign(d, mature ? { drop: B[c.crop], dropN: c.n } : { drop: c.pick && s > 0 ? B[c.plant] : B[c.plant] });
      if (mature && c.extra) d.onBreak = ({ x, y, z, game }) => { if (!creative(game) && Math.random() < c.extra[1]) drop(game, B[c.extra[0]], 1, x, y, z); };
      if (c.pick) {   // perennials (vine, bush, tree, colony): breaking gives the planting item back, a ripe one its fruit too
        d.drop = B[c.plant]; delete d.dropN;
        if (mature) d.onBreak = ({ x, y, z, game }) => { if (!creative(game)) drop(game, B[c.crop], c.n[0] + Math.floor(Math.random() * (c.n[1] - c.n[0] + 1)), x, y, z); };
      }
      if (c.pick) { const pick = ({ game, x, y, z }) => pickCrop(game, x, y, z); d.onUse = pick; d.kitchenUse = pick; }
    }
  }
}
// bushes and fruit trees: the ripe crop is picked by hand and grows back
export function pickCrop(game, x, y, z, rng = Math.random) {
  const id = game.world.get(x, y, z), c = CROP[id]; if (!c?.rule?.pick || c.stage < 3) return false;
  const pc = CROPS.find(q => q.name === c.kind); if (!pc) return false;
  drop(game, B[pc.crop], pc.n[0] + Math.floor(rng() * (pc.n[1] - pc.n[0] + 1)), x, y, z);
  game.world.set(x, y, z, c.base + 1); game.audio?.play?.('pop');
  return true;
}
// growth: the crop's light window (mandrake and nightshade only in the dark, angelica only in full light, faster
// in holy places), its soil, rich soil helps
export function menuCropTick(game, x, y, z, id, rng = Math.random) {
  const w = game.world, c = CROP[id], r = c.rule; if (c.stage >= c.stages - 1) return true;
  const below = w.get(x, y - 1, z); if (!SOILS[r.soil]?.().has(below)) return true;
  const L = lightAt(w, x, y, z); if (L < r.light || L > r.maxLight) return true;
  const rich = below === B.rich_farmland || below === B.rich_soil;
  let p = growChance(below === B.farmland_wet ? 6 : rich ? 7 : r.soil === 'farmland' ? 2 : 4, r.scale) * (rich ? RICH_SOIL.mult : 1);
  if (r.holy) { try { if (evilAt(game, x, y, z).holy >= POLARITY.HOLY_MIN) p *= 2; } catch { /* no field */ } }
  if (rng() < p) w.set(x, y, z, id + 1);
  return true;
}
function addCrops() {
  addMenuCrops();
  CROP_KINDS.tomatoes = { soil: 'farmland', scale: 0.5, light: 9, bm: 'ages8' };
  CROP_KINDS.onions = { soil: 'farmland', scale: 0.5, light: 9, bm: 'ages8' };
  CROP_KINDS.cabbages = { soil: 'farmland', scale: 0.5, light: 9, bm: 'ages8' };
  CROP_KINDS.rice = { soil: 'paddy', scale: 0.5, light: 9, bm: 'ages8' };
  for (const kind of KITCHEN_CROP_KINDS) { const base = B[kind + '_0']; for (let s = 0; s < 4; s++) CROP[base + s] = { kind, stage: s, stages: 4, base, rule: CROP_KINDS[kind] }; }
  const mature = { tomatoes: ['tomato', [1, 3], 'tomato_seeds', 0.5], onions: ['onion', [2, 4]], cabbages: ['cabbage', [1, 1], 'cabbage_seeds', 1], rice: ['rice_panicle', [1, 2], 'rice', 1] };
  for (const kind of KITCHEN_CROP_KINDS) {
    const base = B[kind + '_0'], seed = BLOCKS[base].kcSeed, [crop, n, extra, ch] = mature[kind];
    for (let s = 0; s < 4; s++) {
      const d = BLOCKS[base + s];
      Object.assign(d, s === 3 ? { drop: B[crop], dropN: n } : { drop: B[seed] });
      if (s === 3 && extra) d.onBreak = ({ x, y, z, game }) => { if (!creative(game) && Math.random() < ch) drop(game, B[extra], 1 + (Math.random() < 0.3 ? 1 : 0), x, y, z); };
    }
  }
}
const FARMLANDS = () => new Set([B.farmland, B.farmland_wet, B.rich_farmland]);
const PADDY_GROUND = () => new Set([B.dirt, B.grass, B.farmland, B.farmland_wet, B.mud, B.rich_soil, B.rich_farmland, B.sand, B.clay]);
// plant a kitchen seed item on `hit`; rice goes into water above soil
export function plantKitchen(game, hit, stack) {
  const d = ITEMS[stack.id], base = d?.kitchenPlants, w = game.world; if (base === undefined || !hit || hit.n?.[1] !== 1) return false;
  const above = w.get(hit.x, hit.y + 1, hit.z);
  const soil = CROP[base]?.rule?.soil;
  if (CROP[base]?.kind === 'rice') { if (!PADDY_GROUND().has(hit.id) || !(isWater(above) || above === 0 && waterNear(w, hit.x, hit.y + 1, hit.z))) return false; }
  else if (soil && soil !== 'farmland' && SOILS[soil]) { if (!SOILS[soil]().has(hit.id) || above !== 0) return false; }
  else if (!FARMLANDS().has(hit.id) || above !== 0) return false;
  w.set(hit.x, hit.y + 1, hit.z, base);
  game.audio?.place?.('grass');
  if (!creative(game)) game.player?.consumeHeld?.();
  return true;
}
// vanilla crops on rich farmland (their own items only know farmland)
function plantOnRich(game, hit, stack) {
  const d = ITEMS[stack.id]; if (!d || hit.n?.[1] !== 1 || game.world.get(hit.x, hit.y + 1, hit.z) !== 0) return false;
  const base = d.kitchenPlants ?? d.plants ?? (d.places !== undefined && CROP[d.places] ? d.places : undefined);
  if (base === undefined || CROP[base]?.rule?.soil !== 'farmland') return false;
  game.world.set(hit.x, hit.y + 1, hit.z, base); game.audio?.place?.('grass');
  if (!creative(game)) game.player?.consumeHeld?.();
  return true;
}
const waterNear = (w, x, y, z) => [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]].some(([a, b, c]) => isWater(w.get(x + a, y + b, z + c)));
// growth on rich farmland: wet-farmland odds and better, plus a chance of an extra stage
export function richGrow(game, x, y, z, id, rng = Math.random) {
  const w = game.world, c = CROP[id]; if (!c) return false;
  if (c.rule.light && lightAt(w, x, y, z) < c.rule.light) return true;
  if (c.stage >= c.stages - 1) return true;
  let pts = 1 + RICH_SOIL.points;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dz) continue; const s = w.get(x + dx, y - 1, z + dz); pts += (s === B.rich_farmland ? 4 : s === B.farmland_wet ? 3 : s === B.farmland ? 1 : 0) / 4; }
  const p = (c.rule.fixed ?? growChance(pts, c.rule.scale)) * RICH_SOIL.mult;
  if (rng() < p) w.set(x, y, z, Math.min(c.base + c.stages - 1, id + 1 + (rng() < RICH_SOIL.extraStage ? 1 : 0)));
  return true;
}
export function riceTick(game, x, y, z, id, rng = Math.random) {
  const w = game.world, c = CROP[id];
  if (!PADDY_GROUND().has(w.get(x, y - 1, z)) || !waterNear(w, x, y, z)) return true;
  if (lightAt(w, x, y, z) < 9 || c.stage >= c.stages - 1) return true;
  const rich = w.get(x, y - 1, z) === B.rich_farmland || w.get(x, y - 1, z) === B.rich_soil;
  if (rng() < growChance(rich ? 7 : 4, c.rule.scale) * (rich ? RICH_SOIL.mult : 1)) w.set(x, y, z, id + 1);
  return true;
}
export function compostTick(game, x, y, z, rng = Math.random) {
  const w = game.world; let ch = 0.08;
  for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]) { const n = w.get(x + a, y + b, z + c); if (isWater(n) || /mushroom/.test(BLOCKS[n]?.name || '')) ch += 0.04; }
  if (rng() < ch) w.set(x, y, z, B.rich_soil);
  return true;
}

// ---------------------------------------------------------------- pots
export function potKindAt(game, x, y, z) { return BLOCKS[game.world.get(x, y, z)]?.potKind || null; }
export function potUse({ game, x, y, z, stack }) {
  const kind = potKindAt(game, x, y, z); if (!kind) return false;
  const p = game.player, d = stack && ITEMS[stack.id], be = game.blockEntity(x, y, z, 'kitchen_pot');
  if (d?.name === 'water_bucket') {
    if (POT.addWater(be, kind)) { if (!creative(game)) { p.consumeHeld(); p.give(B.bucket, 1); } game.audio?.play?.('splash'); game.particles?.burst?.(x + 0.5, y + 0.8, z + 0.5, 0x5080d0, 8, 0.05); }
    return true;
  }
  if (d && (d.name === 'stick' || d.name === 'wooden_spoon')) {
    if (POT.stir(be, game.ticks || 0)) { game.particles?.burst?.(x + 0.5, y + 0.8, z + 0.5, 0xc0a080, 4, 0.04); game.audio?.play?.('swim'); if (d.name === 'wooden_spoon') p.damageHeld?.(1); }
    game.swing = 6; return true;
  }
  const need = POT.containerFor(be);
  if (be.cooked && ((need !== null && stack?.id === need) || (!stack && need === null))) {
    const out = POT.serve(be, stack ? { id: stack.id, n: 1 } : null);
    if (out) { if (stack && !creative(game)) p.consumeHeld(); giveOrDrop(game, out); game.audio?.play?.('pop'); }
    return true;
  }
  game.openBlockUI?.(BLOCKS[game.world.get(x, y, z)], x, y, z);
  return true;
}
function potTicker(game, be, x, y, z) {
  const kind = potKindAt(game, x, y, z); if (!kind) return;
  const heat = POT.heatBelow(game.world, x, y, z);
  let home = null; try { const f = auraOf(game).at(x, y + 1, z); if (f?.asp) home = { mag: f.mag, asp: f.asp }; } catch { /* no aura yet */ }
  const { ev, remainders } = POT.potTick(be, heat, kind, home);
  for (const r of remainders) drop(game, r.id, r.n, x, y, z);
  POT.autoServe(be);
  const pr = game.particles;
  if (ev === 'done') { game.audio?.play?.('splash'); pr?.burst?.(x + 0.5, y + 0.9, z + 0.5, parseInt((POT.currentProfile(be)?.color || '#a08060').slice(1), 16), 12, 0.06); }
  if (ev) game.events?.emit?.('kitchen', ev === 'burnt' ? 'burnt' : 'done', [x, y, z]);
  if (ev === 'burnt') pr?.burst?.(x + 0.5, y + 1, z + 0.5, 0x222222, 16, 0.08);
  if (heat > 0 && (be.water || be.cooked) && Math.random() < 0.12) pr?.spark?.(x + 0.3 + Math.random() * 0.4, y + 0.75, z + 0.3 + Math.random() * 0.4, be.burn > 0.4 ? 0x3a3a3a : 0xdde4ee);
}

// ---------------------------------------------------------------- stove
export const newStove = () => ({ slots: [null], burn: 0, burnMax: 0 });
export function stoveTick(be, demand) {
  if (be.burn > 0) be.burn--;
  if (be.burn <= 0 && demand) {
    const f = be.slots[0], v = f && fuelOf(f.id);
    if (v) { be.burn = be.burnMax = Math.round(v * 200); if (ITEMS[f.id]?.name === 'lava_bucket') be.slots[0] = { id: B.bucket, n: 1 }; else if (--f.n <= 0) be.slots[0] = null; }
  }
  return be.burn > 0;
}
function stoveTicker(game, be, x, y, z) {
  const w = game.world, id = w.get(x, y, z); if (id !== B.stove && id !== B.stove_lit) return;
  const above = game.blockEntities?.get?.(game.beKey?.(x, y + 1, z));
  const demand = !!(above && above.slots && (POT.hasIngredients(above) || above.cooked)) || (KSTATE.skillet && KSTATE.skillet.at === `${x},${y},${z}`);
  const lit = stoveTick(be, demand);
  if (lit && id === B.stove) w.set(x, y, z, B.stove_lit);
  if (!lit && id === B.stove_lit) w.set(x, y, z, B.stove);
  if (lit && Math.random() < 0.08) game.particles?.spark?.(x + 0.5, y + 1.02, z + 0.5, 0xff8a30);
}

// ---------------------------------------------------------------- cutting board
export function boardUse({ game, x, y, z, stack }) {
  const p = game.player, d = stack && ITEMS[stack.id], be = game.blockEntity(x, y, z, 'kitchen_board');
  const on = be.items[0];
  if (d?.knife) {
    let target = on, fromOff = false;
    if (!target && p.offhand?.[0] && cutsFor(p.offhand[0].id)) { target = p.offhand[0]; fromOff = true; }
    const res = target && cutResult(target.id, d.knifeBonus || 0);
    if (!res) return true;
    for (const [id, n] of res) drop(game, id, n, x, y, z);
    if (--target.n <= 0) { if (fromOff) p.offhand[0] = null; else be.items[0] = null; }
    p.damageHeld?.(1); game.audio?.play?.('hit'); game.events?.emit?.('kitchen', 'chop', [x, y, z]); game.particles?.burst?.(x + 0.5, y + 0.2, z + 0.5, 0xd8c8a0, 6, 0.05); game.swing = 6; game.ui?.refresh?.();
    return true;
  }
  if (!stack && on) { giveOrDrop(game, on); be.items[0] = null; return true; }
  if (stack && !on && cutsFor(stack.id)) { const { id, n, ...ex } = stack; be.items[0] = { id, n: 1, ...ex }; if (!creative(game)) p.consumeHeld(); game.audio?.place?.('wood'); return true; }
  return true;
}

// ---------------------------------------------------------------- feasts
const feastCache = new Map();
export function feastProfile(fi) {
  if (feastCache.has(fi)) return feastCache.get(fi);
  const f = FEASTS[fi], items = f.ingredients.map(n => ({ id: B[n], n: 1 })).filter(s => s.id !== undefined);
  const prof = computeProfile(items, { water: f.container ? 1 : 0.0001, kind: 'metal', portions: f.servings, recipe: { key: f.portion, mult: 1.3, effects: f.effects, soul: f.soul || null } }).profile;
  feastCache.set(fi, prof); return prof;
}
export function feastUse({ game, x, y, z, stack }) {
  const w = game.world, id = w.get(x, y, z), d = BLOCKS[id]; if (d?.feast === undefined) return false;
  const f = FEASTS[d.feast], p = game.player;
  if (f.container && stack?.id !== B[f.container]) return true;
  if (f.container && !creative(game)) p.consumeHeld();
  const prof = feastProfile(d.feast);
  giveOrDrop(game, { id: B[f.portion], n: 1, food: prof });
  if (f.group) shareFeast(game, x, y, z, prof, f);   // the table shares: pets, followers and folk around it
  w.set(x, y, z, d.feastStage >= f.servings - 1 ? 0 : id + 1);
  game.audio?.play?.('eat');
  return true;
}

// a part-eaten pie, cake or board broken by hand still gives the slices it held (bowl feasts need the bowl)
export function feastBreak({ x, y, z, game }) {
  const d = this?.feast !== undefined ? this : BLOCKS[game.world.get(x, y, z)]; if (creative(game) || d?.feast === undefined) return;
  const f = FEASTS[d.feast];
  for (let k = d.feastStage; k < f.servings; k++) drop(game, B[f.portion], 1, x, y, z, { food: feastProfile(d.feast) });
}

// ---------------------------------------------------------------- placed single-serve dishes
// sneak + use a plated dish on a block puts it down as a plate block; using the plate eats it, breaking it gives it back
export function placeDish(game, hit, stack) {
  const d = ITEMS[stack?.id], blk = d && B['placed_' + d.name]; if (blk === undefined || !hit) return false;
  const n = hit.n || [0, 1, 0], x = hit.x + n[0], y = hit.y + n[1], z = hit.z + n[2], w = game.world;
  if (w.get(x, y, z) !== 0 || !BLOCKS[w.get(x, y - 1, z)]?.solid) return false;
  w.set(x, y, z, blk);
  const be = game.blockEntity(x, y, z, 'kitchen_plate'); const { n: _n, ...rest } = stack; be.stack = { ...rest, n: 1 };
  if (!creative(game)) game.player.consumeHeld();
  game.audio?.place?.('wool'); game.events?.emit?.('kitchen', 'plate', [x, y, z]);
  return true;
}
export function plateUse({ game, x, y, z }) {
  const be = game.blockEntity(x, y, z, 'kitchen_plate'), st = be?.stack, p = game.player; if (!st) { game.world.set(x, y, z, 0); return true; }
  const prof = profileOf(st);
  if (prof && p.food >= 20 && !creative(game) && !prof.effects?.length) return true;
  if (prof) applyProfile(p, prof);
  p.tried?.eat?.add(st.id); be.stack = null; game.world.set(x, y, z, 0);
  game.audio?.play?.('eat'); game.events?.emit?.('kitchen', 'crunch', [x, y, z]); game.events?.emit?.('eat', st.id);
  return true;
}
const plateBreak = ({ x, y, z, game }) => { const be = game.blockEntity?.(x, y, z, 'kitchen_plate'), st = be?.stack; if (st && !creative(game)) { const { id, n, ...ex } = st; drop(game, id, 1, x, y, z, Object.keys(ex).length ? ex : null); } };

// ---------------------------------------------------------------- wild crops: the worldgen hook
// worldgen (another team's files) calls wildCropAt(temp, humid, groundName, nearWater, rng) for a grass/mud column
// and, when it returns a block name, sets B[name] on top (decoration pass, ~1 in 40 meadow columns).
export function wildCropAt(temp, humid, ground, nearWater, rng = Math.random) {
  const ok = WILD_CROPS.filter(c => temp >= c.temp[0] && temp <= c.temp[1] && humid >= c.humid[0] && humid <= c.humid[1] && c.ground.includes(ground) && (!c.nearWater || nearWater));
  return ok.length ? ok[(rng() * ok.length) | 0].block : null;
}

// ---------------------------------------------------------------- eating pot food (hold, 32 ticks)
export function foodOnUse({ game, hit, stack }) {
  const p = game.player;
  if (hit && !p.sneak && hit.def?.kitchenUse?.({ game, hit, stack, x: hit.x, y: hit.y, z: hit.z })) return;
  if (hit && hit.def?.ui && !p.sneak) { game.openBlockUI?.(hit.def, hit.x, hit.y, hit.z); return; }
  const prof = profileOf(stack); if (!prof) return;
  if (p.food >= 20 && !creative(game) && !prof.effects?.length) return;
  if (!KSTATE.eat || KSTATE.eat.slot !== p.sel) KSTATE.eat = { slot: p.sel, start: game.ticks, last: game.ticks };
  KSTATE.eat.last = game.ticks;
}
export const EAT_TICKS = 32;
export function tickEat(game, rng = Math.random) {
  const e = KSTATE.eat; if (!e) return null;
  const p = game.player, s = p.inv[p.sel], d = s && ITEMS[s.id];
  if (p.sel !== e.slot || !d?.kitchenFood || game.ticks - e.last > 8) { KSTATE.eat = null; return null; }
  const t = game.ticks - e.start;
  if (t % 4 === 0) { game.audio?.play?.('eat'); game.particles?.burst?.(p.pos.x - Math.sin(p.yaw || 0) * 0.4, p.pos.y + 1.4, p.pos.z - Math.cos(p.yaw || 0) * 0.4, parseInt((profileOf(s)?.color || '#a08060').slice(1), 16), 3, 0.05); }
  if (t < EAT_TICKS) return null;
  KSTATE.eat = null;
  return eatStack(game, p.sel, rng);
}
// eat the stack in inventory slot i now (also used by tests); returns the effects that took
export function eatStack(game, i, rng = Math.random) {
  const p = game.player, s = p.inv[i], d = s && ITEMS[s.id], prof = profileOf(s); if (!prof) return null;
  const got = applyProfile(p, prof, rng);
  p.tried?.eat?.add(s.id);
  const cont = d.servedIn ? B[d.servedIn] : undefined;   // the bowl, or the flask of a drink
  if (!creative(game)) { if (cont !== undefined && s.n <= 1) p.inv[i] = { id: cont, n: 1 }; else if (--s.n <= 0) p.inv[i] = null; if (cont !== undefined && s.n > 1) p.give(cont, 1); }
  game.audio?.play?.('burp'); if (game.ui) game.ui.lastStats = null; game.ui?.refresh?.();
  game.events?.emit?.('eat', s.id);
  return got;
}

// ---------------------------------------------------------------- skillet (hold on a heat source, offhand item)
export function skilletOnUse({ game, hit }) {
  const p = game.player;
  if (hit && !p.sneak && hit.def?.kitchenUse && !POT.heatOfBlock(hit.id)) { hit.def.kitchenUse({ game, hit, stack: p.held(), x: hit.x, y: hit.y, z: hit.z }); return; }
  if (!hit || !(POT.heatOfBlock(hit.id) > 0 || hit.id === B.stove)) return;
  const off = p.offhand?.[0]; if (!off || skilletResult(off.id, KSTATE.smelt) === null) return;
  const at = `${hit.x},${hit.y},${hit.z}`;
  if (!KSTATE.skillet || KSTATE.skillet.at !== at) KSTATE.skillet = { at, start: game.ticks, last: game.ticks, hit };
  KSTATE.skillet.last = game.ticks;
}
export function tickSkillet(game) {
  const st = KSTATE.skillet; if (!st) return;
  const p = game.player, off = p.offhand?.[0];
  if (game.ticks - st.last > 8 || ITEMS[p.held()?.id]?.name !== 'skillet' || !off || POT.heatOfBlock(game.world.get(st.hit.x, st.hit.y, st.hit.z)) <= 0) { if (game.ticks - st.last > 8 || !off) KSTATE.skillet = null; return; }
  const t = game.ticks - st.start;
  if (t % 5 === 0) game.particles?.spark?.(p.pos.x - Math.sin(p.yaw || 0) * 0.5, p.pos.y + 1.2, p.pos.z - Math.cos(p.yaw || 0) * 0.5, 0xe8e0d0);
  if (t < SKILLET_TICKS) return;
  const out = skilletResult(off.id, KSTATE.smelt); if (out === null) { KSTATE.skillet = null; return; }
  if (--off.n <= 0) p.offhand[0] = null;
  giveOrDrop(game, { id: out, n: 1 }); p.damageHeld?.(1); game.audio?.play?.('fuse'); game.events?.emit?.('kitchen', 'sizzle');
  st.start = game.ticks; game.ui?.refresh?.();
}

// ---------------------------------------------------------------- item and block wiring
const potFoodTint = s => profileOf(s)?.color;
// what one portion does: food, then each effect (name, seconds, chance) and its cure/poison, good green, bad red
const FX_GOOD = '#8fe07a', FX_BAD = '#ff7a6a';
function portionLines(prof, label) {
  const L = [{ text: `${label}${prof.gilded ? 'Gilded ' : ''}${prof.name}  +${prof.nutrition} food, +${prof.saturation} saturation`, color: prof.color }];
  for (const e of prof.effects || []) {
    const fx = EFFECTS[e.key], pct = Math.round((e.chance ?? 1) * 100);
    L.push({ text: `  ${fx?.glyph || '•'} ${e.key}${e.level > 1 ? ' ' + e.level : ''} ${Math.round(e.ticks / 20)}s${pct < 100 ? ` (${pct}%)` : ''}`, color: fx?.bad ? FX_BAD : FX_GOOD });
  }
  if (prof.home) L.push({ text: '  the home lends its strength', color: FX_GOOD });
  if (prof.cures) L.push({ text: `  cures poison (${Math.round(prof.cures * 100)}%)`, color: FX_GOOD });
  if (!(prof.effects || []).length && !prof.cures) L.push({ text: '  no special effects', dim: true });
  return L;
}
// the portion eaten first, then the next different one in line (a stack keeps every recipe's portions apart)
const potFoodTip = s => {
  const prof = profileOf(s); if (!prof) return null;
  const runs = dishRuns(s), mixed = runs.length > 1;
  const lines = portionLines(prof, mixed ? `First (×${runs[runs.length - 1].n}): ` : '');
  if (mixed) {
    const next = runs[runs.length - 2]; if (next?.food) lines.push(...portionLines(next.food, `Next (×${next.n}): `));
    if (runs.length > 2) lines.push({ text: `+${runs.length - 2} more kind${runs.length > 3 ? 's' : ''} below`, dim: true });
  }
  return { tint: prof.color, glyphs: `+${prof.nutrition} ◆`, lines };
};
function wireItems() {
  for (const d of Object.values(ITEMS)) {
    if (!d) continue;
    if (d.kitchenFood) Object.assign(d, { onUse: foodOnUse, tintOf: d.plated || d.ownIcon ? undefined : potFoodTint, tipOf: potFoodTip, ...(d.plated || d.ownIcon ? {} : { iconOf: s => slushIcon(profileOf(s)) }) });
    if (d.plated) d.useOnBlock = ({ game, hit, stack }) => !!game.player?.sneak && placeDish(game, hit, stack);
    if (d.kitchenPlants !== undefined && !d.food) d.onUse = ({ game, hit, stack }) => { plantKitchen(game, hit, stack); };
    if (d.kitchenPlants !== undefined && d.food) d.useOnBlock = ({ game, hit, stack }) => plantKitchen(game, hit, stack);
  }
  ITEMS[B.skillet].onUse = skilletOnUse;
}
// main.js asks an item's onUse / useOnBlock before the block's onUse. Until it asks blocks first (hook),
// items owned by other packages get a thin wrapper: aimed at a kitchen block (not sneaking) the block decides.
export function wrapForeignItems() {
  for (const d of Object.values(ITEMS)) {
    if (!d || d.kitchenFood || d._kitchenWrap) continue;
    for (const k of ['onUse', 'useOnBlock']) {
      const orig = d[k]; if (typeof orig !== 'function') continue;
      d[k] = function (o) { const h = o?.hit; if (h && !o.game?.player?.sneak && h.def?.kitchenUse?.({ ...o, x: h.x, y: h.y, z: h.z })) return true; return orig.call(this, o); };
    }
    d._kitchenWrap = true;
  }
}
function wireBlocks() {
  for (const n of ['wooden_pot', 'cooking_pot']) Object.assign(BLOCKS[B[n]], { onUse: potUse, kitchenUse: potUse, onPlace: ({ x, y, z, game }) => game.blockEntity(x, y, z, 'kitchen_pot') });
  for (const n of ['stove', 'stove_lit']) Object.assign(BLOCKS[B[n]], { onPlace: ({ x, y, z, game }) => game.blockEntity(x, y, z, 'kitchen_stove') });
  Object.assign(BLOCKS[B.cutting_board], { onUse: boardUse, kitchenUse: boardUse });
  for (const d of BLOCKS) if (d?.feast !== undefined) { Object.assign(d, { onUse: feastUse, kitchenUse: feastUse }); if (d.feastStage > 0 && !FEASTS[d.feast].container) d.onBreak = feastBreak; }
  const hoe = ({ game, x, y, z, stack }) => {
    const d = stack && ITEMS[stack.id];
    if (d?.tool === 'hoe' && game.world.get(x, y + 1, z) === 0) { game.world.set(x, y, z, B.rich_farmland); game.audio?.place?.('gravel'); game.player.damageHeld?.(1); game.swing = 6; return true; }
    return false;
  };
  const soilUse = o => hoe(o) || plantColony(o);
  BLOCKS[B.rich_soil].onUse = soilUse; BLOCKS[B.rich_soil].kitchenUse = soilUse;
  const richPlant = ({ game, hit, x, y, z, stack }) => { if (!stack) return false; const h = hit || { x, y, z, id: game.world.get(x, y, z), n: [0, 1, 0] }; return ITEMS[stack.id]?.kitchenPlants !== undefined ? plantKitchen(game, h, stack) : plantOnRich(game, h, stack); };
  BLOCKS[B.rich_farmland].onUse = richPlant; BLOCKS[B.rich_farmland].kitchenUse = richPlant;
  for (const d of BLOCKS) if (d?.placedDish) Object.assign(d, { onUse: plateUse, kitchenUse: plateUse, onBreak: plateBreak });
  BE_TYPES.kitchen_plate = () => ({ stack: null });
  UI_SCREENS.kitchen_plate = (game, be, x, y, z) => plateUse({ game, x, y, z });
  BE_TYPES.kitchen_pot = POT.newPot;
  BE_TYPES.kitchen_stove = newStove;
  BE_TYPES.kitchen_board = () => ({ items: [null] });
  BE_TICK.kitchen_pot = potTicker;
  BE_TICK.kitchen_stove = stoveTicker;
  UI_SCREENS.kitchen_board = (game, be, x, y, z) => boardUse({ game, x, y, z, stack: game.player.held() });
  UI_SCREENS.kitchen_feast = (game, be, x, y, z) => feastUse({ game, x, y, z, stack: game.player.held() });
}
// screens build their DOM only when opened
UI_SCREENS.kitchen_pot = potScreen;
UI_SCREENS.kitchen_stove = stoveScreen;

// ---------------------------------------------------------------- recipes (runtime, after every module evaluated)
let recipesDone = false;
export function addKitchenRecipes(m) {
  if (recipesDone || !m?.shaped) return false;
  recipesDone = true;
  const src = 'kitchen', out = n => B[n] ?? B[n + '_0'];
  for (const [kind, pat, key, name, n, o] of craftingList()) {
    if (out(name) === undefined) continue;
    if (kind === 'shaped') m.shaped(pat, key, out(name), n, src); else if (pat.every(x => x !== undefined)) m.shapeless(pat, out(name), n, src, o);
  }
  KSTATE.smelt = m.SMELT;
  const S = { minced_beef: 'beef_patty', bacon: 'cooked_bacon', ham: 'smoked_ham', chicken_cuts: 'cooked_chicken_cuts', fish_slice: 'cooked_fish_slice', egg: 'fried_egg' };
  for (const [a, b] of Object.entries(S)) if (B[a] !== undefined && m.SMELT[B[a]] === undefined) m.SMELT[B[a]] = B[b];
  if (m.FUEL) { m.FUEL[B.straw] ??= 0.25; m.FUEL[B.rope] ??= 0.25; m.FUEL[B.cutting_board] ??= 1; }
  addLarderRecipes(m);
  addMenuRecipes(m);   // breads, sausages, stations, blessings, the oven and campfire for the new foods
  return true;
}
export const loadKitchenRecipes = () => import('../recipes.js').then(m => { addKitchenRecipes(m); return m; });

// ---------------------------------------------------------------- the system (first in line for random ticks)
export const kitchenSystem = {
  name: 'kitchen',
  randomTick(game, x, y, z, id) {
    if (id === B.organic_compost) return compostTick(game, x, y, z);
    if (id === B.tomato_rope || id === B.tomato_rope_ripe) return tomatoRopeTick(game, x, y, z, id);
    const c = CROP[id]; if (!c) return false;
    if (id === B.tomatoes_3) tomatoRopeTick(game, x, y, z, id);
    if (c.kind === 'rice') return riceTick(game, x, y, z, id);
    if (c.rule?.menu) return menuCropTick(game, x, y, z, id);
    if (game.world.get(x, y - 1, z) === B.rich_farmland) return richGrow(game, x, y, z, id);
    if (KITCHEN_CROP_KINDS.includes(c.kind)) return cropTick(game, x, y, z, id);
    return false;
  },
  tick(game) {
    KSTATE.game = game;
    if (!game._kitchenWrapped) { game._kitchenWrapped = true; wrapForeignItems(); game.events?.on?.('kill', e => butcher(game, e)); game.events?.on?.('eat', (id, info) => { if (!ITEMS[id]?.kitchenFood) onEatItem(game, id, info?.pr || null); }); }
    tickFoodEffects(game.player);
    if ((game._taleClock = (game._taleClock || 0) + 1) % 40 === 0) tellTales(game);
    tickEat(game);
    tickSkillet(game);
  },
};
let installed = false;
export function install() {
  if (installed) return; installed = true;
  addCrops(); wireItems(); wireBlocks(); wirePreserves(); installPowers(); installWorldFood(); installOrchard();
  const i = SYSTEMS.findIndex(s => s.name === 'kitchen'); if (i >= 0) SYSTEMS.splice(i, 1);
  SYSTEMS.unshift(kitchenSystem);
  for (const r of POT_RECIPES) POT.FOOD_ITEM[r.key] = B[r.key];
  for (const f of FEASTS) POT.FOOD_ITEM[f.portion] = B[f.portion];
  for (const n of ['slush', 'stew', 'soup', 'broth', 'porridge', 'mash', 'char']) POT.FOOD_ITEM[n] = B['kitchen_' + n];
  loadKitchenRecipes().catch(e => console.error('kitchen recipes', e));
}
