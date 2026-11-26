// Compound plant cells: up to 3 plants sharing one voxel (grass + flower, fern + mushroom, tall grass
// + tall flower, wildflower clumps). Each compound is an ordinary cross block whose `parts` lists the
// atlas tiles of its plants; the mesher draws one crossed pair per part (see report: emitCross).
// Only combinations the generator really places are registered, from a fixed table, in fixed order.
import { BLOCKS, TEX } from '../blocks.js';
import { compoundBlock } from './ids.js';
import { FLOWERS, PLANTS } from './plants.js';
import { dropsOf } from './drops.js';

export const COMPOUNDS = [];          // { id, name, parts: [blockIds] }
const BY_KEY = new Map();
const keyOf = ids => ids.slice().sort((a, b) => a - b).join('+');
const PAIR = new Map();   // numeric key for the hot 2-part lookup (no string/array allocation)
export const compoundOf = (a, b, c) => {
  if (c) return BY_KEY.get(keyOf([a, b, c]));
  if (!a || !b) return undefined;
  return PAIR.get(a < b ? a * 4096 + b : b * 4096 + a);
};
export const CLUMPS = [];             // [flowerA, flowerB, compoundId] wildflower clumps
export const grassFor = f => f.magic ? PLANTS.tuft_lush_short : f.temp < -0.35 ? PLANTS.tuft_frost_short : f.humid < -0.45 ? PLANTS.tuft_dry_short : PLANTS.tuft_meadow_short;

function make(name, ids, o = {}) {
  const defs = ids.map(i => BLOCKS[i]);
  const main = defs.find(d => d.flower) || defs[0];
  const drops = defs.flatMap(dropsOf);
  const id = compoundBlock(name, Object.assign({
    shape: 'cross', tex: TEX.names[main.tiles.side], hardness: 0, sound: 'grass',
    anim: defs.some(d => d.anim === 1) ? 1 : main.anim, light: Math.max(...defs.map(d => d.light || 0)),
    replaceable: defs.every(d => d.replaceable), flower: defs.some(d => d.flower),
    parts: defs.map(d => d.tiles.side), partIds: ids.slice(),
    drop: main.drop, dropChance: main.dropChance ?? 1, dropN: main.dropN || [1, 1], drops,
    shearDrops: defs.flatMap(d => d.shearDrops || dropsOf(d)), fastTools: ['sword', 'hoe', 'shears'],
    display: main.display, compound: true,
  }, o));
  COMPOUNDS.push({ id, name, parts: ids.slice() });
  BY_KEY.set(keyOf(ids), id);
  if (ids.length === 2) PAIR.set(ids[0] < ids[1] ? ids[0] * 4096 + ids[1] : ids[1] * 4096 + ids[0], id);
  return id;
}

export function registerCompounds() {
  const P = PLANTS;
  const small = FLOWERS.filter(f => !f.tall);
  // 1. every everyday small flower standing in its natural short grass (48)
  for (const f of small.filter(q => !q.magic)) make(`${f.name}_in_grass`, [f.id, grassFor(f)]);
  // 2. shade floor: fern + mushroom (6)
  for (const [a, b] of [['fern', 'tan_cap'], ['fern', 'spotted_toadstool'], ['fern', 'chanterelle'], ['bracken', 'ink_cap'], ['glowfern', 'glowshroom'], ['glowfern', 'violet_glowcap']]) make(`${a}_with_${b}`, [P[b], P[a]]);
  // 3. mixed grasses (4) and fern in grass (2)
  for (const [a, b] of [['tuft_lush_mid', 'tuft_meadow_short'], ['tuft_dry_mid', 'tuft_lush_short'], ['tuft_meadow_tall', 'tuft_dry_short'], ['tuft_frost_mid', 'tuft_lush_short'], ['fern', 'tuft_lush_short'], ['bracken', 'tuft_dry_short']]) make(`${a}_and_${b}`, [P[a], P[b]]);
  // 4. tall flower growing through tall grass: bottom + top halves (16)
  for (const f of FLOWERS.filter(q => q.tall)) {
    const g = /plume|sun/.test(f.name) ? 'golden' : 'lush';
    const b = make(`tall_${f.name}_in_grass`, [f.id, P['tallgrass_' + g]], { tall: 'bottom' });
    const t = make(`tall_${f.name}_in_grass_top`, [f.top, P[`tallgrass_${g}_top`]], { tall: 'top', drop: 0, dropChance: 1, drops: [], shearDrops: [] });
    BLOCKS[b].pair = t; BLOCKS[t].pair = b;
  }
  // 5. three-part wildflower clumps: two flowers + grass (4)
  const nm = small.filter(f => !f.magic);
  for (let k = 0; k < 4; k++) {
    const a = nm[k * 12], b = nm[k * 12 + 5];
    CLUMPS.push([a.id, b.id, make(`clump_${a.name}_${b.name}`, [a.id, b.id, grassFor(a)])]);
  }
}
