// Plant interactions, data-driven: one rule table per block id built from the flora data (families,
// flowers, compounds, plants) and the classic plants, so every species gets its actions without
// one-off code. Rules:
//   harvest: right-click (no sneak, not holding bone meal) gives the plant's contents without breaking it
//            and turns it into its picked state: { give: [[item, lo, hi]], to: id }   (classic sweet berry
//            bush: ripe ages 2-3 give 1-2 / 2-3 berries and go back to age 1)
//   regrow:  random-tick chance to grow back: { p, to }   (classic random-tick rates, light 9+ for bushes)
//   bone:    bone meal effect (function) for plant types farming.js does not know
//   shear:   shears breaking it: drop itself and leave a stump that regrows   { drop, to }
//   prickly: walking through hurts 1 and slows (classic sweet berry bush, not at age 0)
// Plus: shears on a pumpkin carve it (4 seeds), resin tapped from resinous logs by hand, fruit-bearing
// leaves (apples, cherries) as a visible state, glow berries on glowberry vines. New ids 30740-30760
// (orient: false). Node-safe; farming.js calls extraBoneMeal() after its own cases.
import { BLOCKS, ITEMS, BY_NAME, TEX, registerBlock, registerItem } from '../blocks.js';
import { HOOKS, system } from '../registry.js';
import { addPainter, painterFor } from '../textures.js';
import { mulberry, seedFromString } from '../noise.js';
import { FAMILY } from './materials.js';
import { PLANTS, FLOWERS } from './plants.js';
import { COMPOUNDS } from './compound.js';
import { speciesFor } from './species.js';
import { growTree } from './grow.js';
import { flowerDye } from '../materials.js';

const B = BY_NAME;
export const ACT = new Map();          // block id -> rule
export const FRUIT_OF = new Map();     // leaf id (plain or underside) -> fruiting leaf id
export const PLAIN_OF = new Map();     // fruiting leaf id -> plain leaf id
export const BLOSSOM_OF = new Map();   // leaf id -> blossoming leaf id (fruit trees in flower)
export const FRUIT_ITEM = new Map();   // fruiting leaf id -> the fruit it gives
export const NEW = {};                 // name -> id of the blocks / items registered here
const RESIN_WOODS = new Set(['pine', 'fir', 'larch', 'juniper', 'amberwood']);
const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));

// ---- painters: derived from a base tile (picked states drop their fruit pixels; fruiting leaves add fruit)
const hsl = px => { const r = px[0] / 255, g = px[1] / 255, b = px[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; if (mx === mn) return [0, 0, l]; const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s, l]; };
function strip(base, test) {
  return (img, r, k) => {
    const p = painterFor(base); if (p) p(img, r, k);
    for (let i = 0; i < 1024; i += 4) if (img[i + 3] > 8 && test(hsl([img[i], img[i + 1], img[i + 2]]))) img[i + 3] = 0;
  };
}
function withFruit(base, col, n, size) {
  return (img, r, k) => {
    const p = painterFor(base); if (p) p(img, r, k);
    const q = mulberry(seedFromString(base + '|fruit'));
    for (let f = 0; f < n; f++) {
      const x = 1 + ((q() * 13) | 0), y = 1 + ((q() * 13) | 0);
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        const i = ((y + dy) * 16 + x + dx) * 4, c = dx + dy === 0 ? col[1] : col[0];
        img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 254;   // 254: never biome-tinted
      }
    }
  };
}
function stumpPainter(img, r) {
  for (let i = 0; i < 1024; i++) img[i] = 0;
  const put = (x, y, c) => { const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255; };
  for (const [x0, h, d] of [[5, 5, -1], [8, 7, 0], [11, 4, 1]]) { let x = x0; for (let y = 15; y > 15 - h; y--) { put(x, y, [92 + (y & 1) * 10, 66, 40]); if (y === 15 - h + 2) x += d; } put(x, 15 - h, [96, 150, 70]); }
}
function berryIcon(img) {
  for (let i = 0; i < 1024; i++) img[i] = 0;
  const put = (x, y, c) => { const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255; };
  for (const [x, y] of [[5, 6], [9, 5], [7, 9], [10, 10], [4, 10]]) { put(x, y, [255, 176, 48]); put(x + 1, y, [255, 214, 96]); put(x, y + 1, [214, 120, 24]); put(x + 1, y + 1, [240, 150, 40]); }
  for (let y = 2; y < 6; y++) put(8, y, [58, 122, 42]);
}

// ---- registration (flora.js calls this after the tree tiles; ids 30740-30760)
let registered = false;
export function registerPlantStates() {
  if (registered) return; registered = true;
  const cross = (id, name, tex, base, o = {}) => registerBlock(id, name, Object.assign({ tex, shape: 'cross', hardness: 0, sound: 'grass', anim: 1, replaceable: false, orient: false, drop: 0, dropChance: 1, dropN: [1, 1], drops: [], fastTools: ['sword', 'hoe', 'shears'], display: BLOCKS[base]?.display }, o));
  if (B.glowberry_vine !== undefined) {
    addPainter('glowberry_vine_bare', strip('glowberry_vine', ([h, s, l]) => h > 18 && h < 60 && s > 0.55 && l > 0.4));
    NEW.glowberry_vine_bare = cross(30740, 'glowberry_vine_bare', 'glowberry_vine_bare', B.glowberry_vine, { climb: true, replaceable: true, hidden: true }).id;
  }
  if (PLANTS.blossom_shrub) {
    addPainter('blossom_shrub_bare', strip('blossom_shrub', ([h, s, l]) => l > 0.78));
    NEW.blossom_shrub_bare = cross(30741, 'blossom_shrub_bare', 'blossom_shrub_bare', PLANTS.blossom_shrub, { drop: B.stick ?? 0, dropN: [0, 1], drops: [[B.stick ?? 0, 0, 1, 1]], shearDrop: PLANTS.blossom_shrub, hidden: true }).id;
    addPainter('shrub_stump', stumpPainter);
    NEW.shrub_stump = cross(30743, 'shrub_stump', 'shrub_stump', PLANTS.blossom_shrub, { anim: 0, drop: B.stick ?? 0, drops: [[B.stick ?? 0, 1, 1, 1]], display: 'Shrub Stump', hidden: true }).id;
  }
  if (PLANTS.prickly_pear) {
    addPainter('prickly_pear_bare', strip('prickly_pear', ([h, s, l]) => (h > 290 || h < 22) && s > 0.35));
    NEW.prickly_pear_bare = cross(30742, 'prickly_pear_bare', 'prickly_pear_bare', PLANTS.prickly_pear, { anim: 0, hidden: true }).id;
  }
  // fruit-bearing leaves: apples on oak and beech, cherries on cherry
  let id = 30744;
  for (const [fam, col, n, size] of [['oak', [[200, 30, 36], [255, 120, 110]], 5, 2], ['beech', [[186, 44, 30], [240, 130, 90]], 4, 2], ['cherry', [[150, 10, 30], [230, 60, 80]], 9, 1]]) {
    const lid = fam === 'oak' ? B.oak_leaves : FAMILY[fam]?.leaves, d = BLOCKS[lid]; if (!d) { id++; continue; }
    const tile = TEX.names[d.tiles.side], name = d.name + '_fruit', fid = id++;
    addPainter(tile + '_fruit', withFruit(tile, col, n, size));
    const fd = registerBlock(fid, name, { tex: tile + '_fruit', opaque: false, cutout: true, filter: 1, hardness: d.hardness ?? 0.2, sound: 'grass', anim: 1, light: d.light || 0, family: d.family || fam,
      leaves: true, orient: false, hidden: true, display: d.display, shearDrop: lid, shearDrops: [[lid, 1, 1, 1]], fastTools: ['sword', 'hoe', 'shears'], fruitOf: lid });
    for (const k of ['drop', 'dropChance', 'dropN', 'saplingDrop']) Object.defineProperty(fd, k, { get: () => BLOCKS[lid][k], set() {}, enumerable: true, configurable: true });
    Object.defineProperty(fd, 'drops', { get: () => { const b = BLOCKS[lid], base = b.drops ?? (b.drop ? [[b.drop, 1, 1, b.dropChance ?? 1]] : []); return [...base, [B.apple ?? 1020, 1, 1, 1]]; }, set() {}, enumerable: true, configurable: true });
    FRUIT_OF.set(lid, fid); PLAIN_OF.set(fid, lid); NEW[name] = fid;
  }
  // cherries: their own fruit
  addPainter('item_cherries', (img) => { for (let i = 0; i < 1024; i++) img[i] = 0; const put = (x, y, c) => { const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255; };
    for (const [x, y] of [[4, 9], [9, 10]]) for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) put(x + dx, y + dy, dx + dy === 0 ? [240, 90, 100] : [160, 16, 36]);
    for (let k = 0; k < 5; k++) { put(5 + k, 8 - k, [70, 110, 40]); put(10 - (k >> 1), 9 - k, [70, 110, 40]); } });
  if (!ITEMS[30761]) NEW.cherries = registerItem(30761, 'cherries', { food: 2, sat: 0.2, display: 'Cherries' }).id;
  for (const [fid, lid] of PLAIN_OF) FRUIT_ITEM.set(fid, BLOCKS[lid]?.family === 'cherry' ? NEW.cherries : B.apple);
  // apple trees in flower: white-pink blossom on the leaves (spring-like variant), setting fruit later
  if (B.oak_leaves !== undefined) {
    const d = BLOCKS[B.oak_leaves], tile = TEX.names[d.tiles.side], bid = 30747;
    addPainter(tile + '_blossom', withFruit(tile, [[250, 236, 240], [255, 190, 210]], 14, 1));
    const bd = registerBlock(bid, 'oak_leaves_blossom', { tex: tile + '_blossom', opaque: false, cutout: true, filter: 1, hardness: d.hardness ?? 0.2, sound: 'grass', anim: 1,
      family: 'oak', leaves: true, orient: false, hidden: true, display: d.display, shearDrop: B.oak_leaves, shearDrops: [[B.oak_leaves, 1, 1, 1]], fastTools: ['sword', 'hoe', 'shears'], blossomOf: B.oak_leaves });
    for (const k of ['drop', 'dropChance', 'dropN', 'drops', 'saplingDrop']) Object.defineProperty(bd, k, { get: () => BLOCKS[B.oak_leaves][k], set() {}, enumerable: true, configurable: true });
    BLOSSOM_OF.set(B.oak_leaves, bid); NEW.oak_leaves_blossom = bid;
  }
  // glow berries: the classic item (eat 2, plants a glowberry vine under a block)
  addPainter('item_glow_berries', berryIcon);
  if (!ITEMS[30760]) NEW.glow_berries = registerItem(30760, 'glow_berries', { food: 2, sat: 0.2, display: 'Glow Berries' }).id;
}
// fruiting state for a leaf id (plain or its underside)
export const fruitFor = id => FRUIT_OF.get(BLOCKS[id]?.underOf ?? id);

// ---- the rule table (built lazily: farming, imported content and flowers register after flora)
let built = false;
function rule(id, o) { if (id === undefined || id === null || !BLOCKS[id]) return; ACT.set(id, Object.assign(ACT.get(id) || {}, o)); }
export function buildActions() {
  if (built && ACT.size) return ACT;
  if (!B.bramble_bush_0 && !PLANTS.berry_bush) return ACT;   // too early (content not registered yet)
  built = true; ACT.clear();
  const berries = B.bramble_berries;
  // classic sweet berry bush (bramble_bush_0..3): ripe at 2-3, back to age 1; prickly above age 0
  if (B.bramble_bush_0 !== undefined) {
    for (let s = 1; s < 4; s++) rule(B.bramble_bush_0 + s, { prickly: true, shear: { to: B.bramble_bush_0, ripe: s >= 2 } });
    rule(B.bramble_bush_0 + 2, { harvest: { give: [[berries, 1, 2]], to: B.bramble_bush_0 + 1, color: 0xc02040 } });
    rule(B.bramble_bush_0 + 3, { harvest: { give: [[berries, 2, 3]], to: B.bramble_bush_0 + 1, color: 0xc02040 } });
  }
  // wild berry bush (flora): full of berries; picked, it becomes a classic bush at age 1
  if (PLANTS.berry_bush) rule(PLANTS.berry_bush, { prickly: true, harvest: { give: [[berries, 1, 3]], to: B.bramble_bush_0 !== undefined ? B.bramble_bush_0 + 1 : PLANTS.berry_bush, color: 0xc02040 }, shear: { drop: PLANTS.berry_bush, to: B.bramble_bush_0 } });
  // blossom shrub: petals (dye), bare, regrows; shears leave a stump that regrows
  if (NEW.blossom_shrub_bare) {
    const petal = B.white_dye ?? B.pink_dye;
    rule(PLANTS.blossom_shrub, { harvest: { give: [[petal, 1, 2]], to: NEW.blossom_shrub_bare, color: 0xf4f0e0 }, shear: { drop: PLANTS.blossom_shrub, to: NEW.shrub_stump } });
    rule(NEW.blossom_shrub_bare, { regrow: { p: 0.06, light: 9, to: PLANTS.blossom_shrub }, bone: grow(PLANTS.blossom_shrub), shear: { drop: PLANTS.blossom_shrub, to: NEW.shrub_stump } });
    rule(NEW.shrub_stump, { regrow: { p: 0.05, light: 9, to: NEW.blossom_shrub_bare }, bone: grow(NEW.blossom_shrub_bare) });
  }
  // glowberry vines (cave vines): pick the berries, the light goes out; bone meal (or slow regrowth) brings them back
  if (NEW.glowberry_vine_bare && NEW.glow_berries) {
    rule(B.glowberry_vine, { harvest: { give: [[NEW.glow_berries, 1, 1]], to: NEW.glowberry_vine_bare, color: 0xffb030 } });
    rule(NEW.glowberry_vine_bare, { regrow: { p: 0.02, to: B.glowberry_vine }, bone: grow(B.glowberry_vine) });
  }
  if (PLANTS.glow_fruit) rule(PLANTS.glow_fruit, { harvest: { give: [[PLANTS.glow_fruit, 1, 1]], to: 0, color: 0xffe080 } });
  // fruit on leaves: pick the apples / cherries; plain leaves of those families bear again (slowly), bone meal at once
  for (const [plain, fruit] of FRUIT_OF) {
    rule(fruit, { harvest: { give: [[FRUIT_ITEM.get(fruit) ?? B.apple, 1, 1]], to: plain, color: 0xd02828 } });
    rule(plain, { regrow: { p: 1 / 500, to: fruit, leaf: true }, bone: grow(fruit) });
  }
  // blossoming apple leaves: petals (pink dye) when picked; the blossom sets fruit over time
  for (const [plain, bl] of BLOSSOM_OF) rule(bl, { harvest: { give: [[B.pink_dye, 1, 1]], to: plain, color: 0xffd0e0 }, regrow: { p: 1 / 300, to: FRUIT_OF.get(plain) ?? plain }, bone: grow(FRUIT_OF.get(plain)) });
  // prickly pear: its fruit/flower; bare pads regrow
  if (NEW.prickly_pear_bare) {
    const fl = B.cactus_flower ?? B.red_dye;
    rule(PLANTS.prickly_pear, { prickly: true, harvest: { give: [[fl, 1, 1]], to: NEW.prickly_pear_bare, color: 0xe04080 } });
    rule(NEW.prickly_pear_bare, { prickly: true, regrow: { p: 0.04, to: PLANTS.prickly_pear }, bone: grow(PLANTS.prickly_pear) });
  }
  if (B.cactus_flower !== undefined && BLOCKS[B.cactus_flower]?.isBlock) rule(B.cactus_flower, { harvest: { give: [[B.cactus_flower, 1, 1]], to: 0, color: 0xf080a0 } });
  // flowers: picking takes the petals (the flower's dye: 1, tall flowers 2), the grass it stood in stays;
  // bone meal drops a copy (classic)
  for (const f of FLOWERS) {
    const dye = flowerDye(f.id);
    if (f.tall) {
      const h = dye !== undefined ? { give: [[dye, 2, 2]], to: 0, tall: true, color: 0xff80c0 } : null;
      rule(f.id, { harvest: h, bone: dropCopy(f.id) }); rule(f.top, { harvest: h, bone: dropCopy(f.id), top: true });
    } else rule(f.id, { harvest: dye !== undefined ? { give: [[dye, 1, 1]], to: 0, color: 0xff80c0 } : null, bone: dropCopy(f.id) });
  }
  for (const c of COMPOUNDS) {
    const d = BLOCKS[c.id], flowers = c.parts.filter(p => BLOCKS[p]?.flower), rest = c.parts.filter(p => !BLOCKS[p]?.flower);
    const shroom = c.parts.find(p => MUSHROOMS().has(p));
    if (d.tall === 'top') continue;
    if (flowers.length) {
      const give = flowers.map(p => flowerDye(BLOCKS[p].pair !== undefined && BLOCKS[p].tall ? p : p)).filter(v => v !== undefined).map(v => [v, d.tall ? 2 : 1, d.tall ? 2 : 1]);
      const grass = rest[0] ?? 0;
      rule(c.id, { harvest: give.length ? { give, to: d.tall ? 0 : grass, tall: !!d.tall, color: 0xff80c0 } : null, bone: dropCopy(flowers[0]) });
    } else if (shroom !== undefined) {
      rule(c.id, { harvest: { give: [[BLOCKS[shroom].drop || shroom, 1, 1]], to: c.parts.find(p => p !== shroom) ?? 0, color: 0xc8a070 } });
    }
  }
  // herbs: desert sage leaves (purple blossoms) -> dye; the plant stays as a dry shrub
  if (PLANTS.desert_sage) rule(PLANTS.desert_sage, { harvest: { give: [[B.purple_dye, 1, 1]], to: PLANTS.dry_shrub ?? 0, color: 0xa070d0 } });
  // mushrooms: picked whole; bone meal grows a giant one (40%, classic)
  for (const m of MUSHROOMS()) rule(m, { harvest: { give: [[BLOCKS[m].drop || m, 1, 1]], to: 0, color: 0xc8a070 }, bone: bigMushroom(m) });
  // grasses: bone meal grows tufts a size up, then into two-block tall grass (classic grass -> tall grass)
  for (const pal of ['lush', 'meadow', 'dry', 'frost']) {
    const s = PLANTS[`tuft_${pal}_short`], m = PLANTS[`tuft_${pal}_mid`], t = PLANTS[`tuft_${pal}_tall`], g = pal === 'dry' ? 'golden' : 'lush';
    rule(s, { bone: grow(m) }); rule(m, { bone: grow(t) }); rule(t, { bone: growTall(PLANTS['tallgrass_' + g], PLANTS[`tallgrass_${g}_top`]) });
  }
  if (B.tall_grass !== undefined) rule(B.tall_grass, { bone: growTall(PLANTS.tallgrass_lush, PLANTS.tallgrass_lush_top) });
  if (PLANTS.fern) rule(PLANTS.fern, { bone: grow(PLANTS.bracken) });
  if (B.moss_block !== undefined) rule(B.moss_block, { bone: mossSpread });
  // shears take grass, ferns, dead bushes, leaves, vines and seagrass whole (classic)
  for (const d of BLOCKS) {
    if (!d || d.shearDrop !== undefined || d.crop !== undefined || /^bramble_bush/.test(d.name)) continue;
    if (d.leaves || /_leaves(_\d+)?$/.test(d.name) || /^(tall_grass|wood_fern|withered_shrub|hanging_vines?|seagrass|tall_seagrass|kelp|glow_vine)$/.test(d.name)) { d.shearDrop = d.orientBase ?? d.id; d.shearDrops = [[d.shearDrop, 1, 1, 1]]; }
  }
  return ACT;
}
let MUSH = null;
const MUSHROOMS = () => MUSH || (MUSH = new Set(['tan_cap', 'spotted_toadstool', 'ink_cap', 'chanterelle', 'glowshroom', 'violet_glowcap', 'pale_glowcap', 'red_mushroom', 'brown_mushroom', 'glowcap'].map(n => B[n]).filter(v => v !== undefined && BLOCKS[v]?.shape === 'cross')));

// ---- bone meal effects
const grow = to => (game, x, y, z) => { if (to === undefined) return false; game.world.set(x, y, z, to); return true; };
const growTall = (b, t) => (game, x, y, z) => { if (b === undefined || t === undefined || game.world.get(x, y + 1, z) !== 0) return false; game.world.setMany([[x, y, z, b], [x, y + 1, z, t]]); return true; };
const dropCopy = id => (game, x, y, z) => { game.entities?.dropItem?.(id, 1, x + 0.5, y + 0.5, z + 0.5); return true; };
function mossSpread(game, x, y, z, rng) {
  const w = game.world; if (w.get(x, y + 1, z) !== 0) return false;
  const soft = id => id === B.stone || id === B.dirt || id === B.grass || id === B.cobblestone;
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    if (Math.abs(dx) + Math.abs(dz) > 4 || rng() > 0.6) continue;
    for (let dy = 1; dy >= -1; dy--) {
      const g = w.get(x + dx, y + dy, z + dz);
      if (!(g === B.moss_block || soft(g)) || w.get(x + dx, y + dy + 1, z + dz) !== 0) continue;
      if (g !== B.moss_block) w.set(x + dx, y + dy, z + dz, B.moss_block);
      const q = rng(); if (q < 0.3) w.set(x + dx, y + dy + 1, z + dz, q < 0.18 ? PLANTS.moss_carpet : q < 0.26 ? PLANTS.fern : PLANTS.tuft_lush_mid);
      break;
    }
  }
  return true;
}
// giant mushroom from the tree system's mushroom species (cap by the small mushroom's colour)
const CAP_OF = { spotted_toadstool: 'cap_red', red_mushroom: 'cap_red', tan_cap: 'cap_tan', brown_mushroom: 'cap_tan', ink_cap: 'cap_tan', chanterelle: 'cap_tan', glowshroom: 'cap_glow', violet_glowcap: 'cap_glow', pale_glowcap: 'cap_glow', glowcap: 'cap_glow' };
const capSpecies = new Map();
function mushroomSpecies(seed, cap) {
  const k = seed + '|' + cap; if (capSpecies.has(k)) return capSpecies.get(k);
  let S = null;
  for (const biome of ['mushroom_fields', 'dark_forest', 'magical_forest', 'swamp']) for (const g of [true, false]) for (let v = 0; v < 8 && !S; v++) { const q = speciesFor(seed, biome, {}, v, g); if (q && q.shape === 'mushroom' && q.family === cap) S = q; }
  capSpecies.set(k, S); return S;
}
const bigMushroom = m => (game, x, y, z, rng) => {
  const w = game.world, cap = CAP_OF[BLOCKS[m].name], S = cap && mushroomSpecies(game.seed ?? 1, cap);
  if (!S) return false;
  if (rng() >= 0.4) return true;   // the dose is used either way (classic)
  for (let k = 1; k <= 6; k++) if (w.get(x, y + k, z) !== 0) return true;
  const edits = [[x, y, z, 0]];
  growTree((tx, ty, tz, id) => edits.push([tx, ty, tz, id]), (tx, ty, tz) => (tx === x && ty === y && tz === z ? 0 : w.get(tx, ty, tz)), x, y, z, S, mulberry(seedFromString(`${x},${y},${z}`) ^ ((rng() * 1e9) | 0)));
  w.setMany(edits);
  return true;
};
// called by farming.applyBoneMeal for ids it does not handle; true = the dose was used
export function extraBoneMeal(game, x, y, z, rng = Math.random) {
  buildActions();
  const a = ACT.get(game.world.get(x, y, z));
  if (!a || !a.bone) return false;
  if (a.top) return a.bone(game, x, y - 1, z, rng);
  return a.bone(game, x, y, z, rng) === true;
}

// ---- harvest (right-click)
export function harvest(game, x, y, z, rng = Math.random) {
  buildActions();
  const w = game.world, id = w.get(x, y, z), a = ACT.get(id), h = a?.harvest;
  if (!h) return false;
  for (const [it, lo, hi] of h.give) { const n = ri(rng, lo, hi); if (it !== undefined && n > 0) game.entities?.dropItem?.(it, n, x + 0.5, y + 0.5, z + 0.5); }
  if (h.tall) {   // both halves go (petals picked from a tall flower)
    const by = a.top ? y - 1 : y;
    w.setMany([[x, by, z, 0], [x, by + 1, z, 0]]);
  } else w.set(x, y, z, h.to ?? 0);
  game.particles?.burst?.(x + 0.5, y + 0.6, z + 0.5, h.color ?? 0x80ff80, 8, 0.12);
  game.audio?.play?.('pop');
  return true;
}
// shears breaking a bush: the bush (or its ripe berries) comes off, the stump stays and regrows
function shearBreak(game, x, y, z, a, rng = Math.random) {
  const s = a.shear, w = game.world, creative = game.player?.mode === 'creative';
  if (!creative) {
    if (s.drop !== undefined) game.entities?.dropItem?.(s.drop, 1, x + 0.5, y + 0.4, z + 0.5);
    if (s.ripe && B.bramble_berries !== undefined) game.entities?.dropItem?.(B.bramble_berries, ri(rng, 1, 2), x + 0.5, y + 0.4, z + 0.5);
    game.player?.damageHeld?.(1);
  }
  w.set(x, y, z, s.to ?? 0);
  game.particles?.burst?.(x + 0.5, y + 0.5, z + 0.5, 0x6a9a40, 10, 0.15);
  game.audio?.play?.('pop');
  return true;
}
// shears on a pumpkin: carved pumpkin + 4 seeds (classic)
export function carvePumpkin(game, x, y, z) {
  const w = game.world; if (w.get(x, y, z) !== B.pumpkin || B.carved_pumpkin === undefined) return false;
  w.set(x, y, z, B.carved_pumpkin);
  game.entities?.dropItem?.(B.pumpkin_seeds, 4, x + 0.5, y + 1.1, z + 0.5);
  game.player?.damageHeld?.(1); game.audio?.play?.('pop');
  return true;
}
// resin: tap a resinous log by hand (pine, fir, larch, juniper, amberwood); each log gives again after ~5 min
export function tapResin(game, x, y, z) {
  const id = game.world.get(x, y, z), d = BLOCKS[id], fam = d && (d.family || d.name.replace(/_log$/, ''));
  if (!d || !/_log$/.test(d.name) || !RESIN_WOODS.has(fam) || B.resin_clump === undefined) return false;
  const T = game._resinTaps ||= new Map(), k = x + ',' + y + ',' + z, now = game.ticks ?? 0;
  if (T.has(k) && now - T.get(k) < 6000) return false;
  T.set(k, now); if (T.size > 4096) T.delete(T.keys().next().value);
  game.entities?.dropItem?.(B.resin_clump, 1, x + 0.5, y + 0.5, z + 0.5);
  game.particles?.burst?.(x + 0.5, y + 0.5, z + 0.5, 0xd89020, 6, 0.08);
  game.audio?.play?.('pop');
  return true;
}
// right-click dispatch (registry HOOKS.click, before items and block UIs)
export function useOnPlant(game) {
  const p = game.player; if (!p || p.sneak) return false;
  const hit = game.target?.().hit; if (!hit) return false;
  const s = p.held?.(), held = s?.id;
  if (held !== undefined && held === B.bone_meal) return false;   // bone meal: farming's path
  buildActions();
  const id = hit.id ?? game.world.get(hit.x, hit.y, hit.z);
  if (held === B.shears && carvePumpkin(game, hit.x, hit.y, hit.z)) { game.swing = 6; return true; }
  if (ACT.get(id)?.harvest && harvest(game, hit.x, hit.y, hit.z)) { game.swing = 6; return true; }
  if (!s && tapResin(game, hit.x, hit.y, hit.z)) { game.swing = 6; return true; }
  return false;
}
// glow berries planted under a block (classic: they hang)
function plantGlowBerries({ game, hit }) {
  if (!hit || hit.n?.[1] !== -1 || B.glowberry_vine === undefined) return false;
  const w = game.world, y = hit.y - 1;
  if (w.get(hit.x, y, hit.z) !== 0 || !BLOCKS[hit.id]?.solid) return false;
  w.set(hit.x, y, hit.z, NEW.glowberry_vine_bare ?? B.glowberry_vine);
  if (game.player?.mode !== 'creative') game.player?.consumeHeld?.();
  game.audio?.place?.('grass');
  return true;
}

// ---- install: handlers on the blocks, the click hook, the system (random ticks, prickly bushes)
let installed = false;
export function installPlantActions() {
  if (installed) return; installed = true;
  HOOKS.click.push((game, what) => (what === 'use' ? useOnPlant(game) === true : undefined));
}
let handlers = false;
function attachHandlers() {
  if (handlers || !buildActions().size) return; handlers = true;
  for (const [id, a] of ACT) {
    if (!a.shear) continue;
    const d = BLOCKS[id], prev = d.onBreak;
    d.onBreak = (o) => {
      if (o.game.player?.held?.()?.id === B.shears) { shearBreak(o.game, o.x, o.y, o.z, a); return false; }
      return prev ? prev(o) : undefined;
    };
  }
  if (NEW.glow_berries && ITEMS[NEW.glow_berries]) ITEMS[NEW.glow_berries].useOnBlock = plantGlowBerries;
}
const lightAt = (w, x, y, z) => (w.light ? w.light(x, y, z) : w.lightAt ? w.lightAt(x, y, z) : 15);
export const plantActions = system({
  name: 'flora.actions',
  randomTick(game, x, y, z, id) {
    const a = ACT.get(id); if (!a || !a.regrow) return false;
    const g = a.regrow;
    if (Math.random() >= g.p) return !g.leaf;   // leaves: let other systems (decay checks) see them too
    if (g.light && lightAt(game.world, x, y + 1, z) < g.light) return true;
    if (g.leaf && game.world.get(x, y - 1, z) !== 0) return false;   // fruit hangs on the crown's underside
    game.world.set(x, y, z, g.to);
    return true;
  },
  tick(game) {
    if (!handlers) attachHandlers();
    const p = game.player; if (!p || !p.pos || p.mode === 'creative') return;
    const w = game.world, x = Math.floor(p.pos.x), z = Math.floor(p.pos.z), y = Math.floor(p.pos.y + 0.05);
    const last = game._pricklyLast; game._pricklyLast = [p.pos.x, p.pos.z];
    const a = ACT.get(w.get(x, y, z)) || ACT.get(w.get(x, y + 1, z));
    if (!a?.prickly) return;
    if (p.vel) { p.vel.x *= 0.8; p.vel.z *= 0.8; if (p.vel.y > 0) p.vel.y *= 0.75; }   // stuck in the bush
    if (last && Math.hypot(p.pos.x - last[0], p.pos.z - last[1]) > 0.003) p.hurt?.(1, 'cactus');
  },
});
