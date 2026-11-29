// The Book of Works (Leif 2026-11-29: "It will be difficult for users to discover this ... if there's instructions
// for it like a recipe book for these larger recipes and builds"): a recipe-book companion for larger builds. One
// page per work (forge, enchanting hall, brewing hall, mill): the station, what makes it stronger (each as a block
// icon with a bar), example builds drawn layer by layer with block counts, what you have reached and what is next.
// Pages open as you go: a work's first page when you have used its station (or held the book near one), its great
// build once you reach its middle name; works you have never met show only their station's shadow.
// Progress lives on the player's pot (player.pot.works, saved with the player; each MP player has their own):
//   { seen: { kind: 1 }, best: { kind: S }, top: { kind: label } }
// Pure (no document): src/works/ui.js draws it.
import { PROFILES, KINDS, labelFor } from './machines.js';

// ---- example builds: [dx, dy, dz, block name] around the station at (0, 0, 0)
const ring = (r, dy, name, out = [], skip = () => false) => { for (let d = -r; d <= r; d++) for (const [a, b] of [[d, -r], [d, r], [-r, d], [r, d]]) if (!skip(a, b) && !out.some(p => p[0] === a && p[1] === dy && p[2] === b)) out.push([a, dy, b, name]); return out; };
const box = (r, dy0, dy1, name, open = () => false) => { const o = []; for (let dy = dy0; dy <= dy1; dy++) ring(r, dy, name, o, (a, b) => open(a, dy, b)); return o; };
const roof = (r, dy, name) => { const o = []; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) o.push([a, dy, b, name]); return o; };
const door = (a, dy, b) => b === 2 && Math.abs(a) <= 0 && dy <= 1;   // a door gap in the front wall

export const PLANS = {
  forge: [
    () => [[0, 0, 0, 'kiln'], [1, 0, 0, 'lava']],
    () => [[0, 0, 0, 'kiln'], [1, -1, 0, 'lava'], [-1, -1, 0, 'lava'], ...box(2, 0, 1, 'cobblestone', door), [2, 0, 3, 'anvil']],
    () => {
      const o = [[0, 0, 0, 'kiln']];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) o.push([a, -1, b, 'lava']);
      o.push(...box(2, 0, 1, 'stone_bricks', door), ...ring(2, 2, 'forge_bricks'), ...roof(1, 2, 'stone_bricks'));
      for (let dy = 3; dy <= 7; dy++) o.push([0, dy, -1, 'bricks']);
      o.push([1, 0, -1, 'bellows'], [2, 0, 3, 'anvil']);
      return o;
    },
    () => {
      const o = PLANS.forge[2]();
      o.push(...ring(3, -1, 'lava'), [1, 0, 1, 'kiln'], [-1, 0, -1, 'bellows'], [-2, 0, 3, 'smithing_table']);
      for (const a of [-3, 3]) o.push([a, 0, 4, 'weapon_rack'], [a, 1, 4, 'weapon_rack']);
      return o;
    },
  ],
  enchant: [
    () => [[0, 0, 0, 'arcane_table'], ...classicRing()],
    () => [[0, 0, 0, 'arcane_table'], ...classicRing(), ...box(3, 0, 1, 'bookshelf', (a, dy, b) => b === 3 && Math.abs(a) <= 1), [3, 2, 3, 'candle'], [-3, 2, 3, 'candle']],
    () => [...PLANS.enchant[1](), ...ring(3, 2, 'bookshelf'), ...roof(3, 3, 'stone_bricks'), [-3, 0, -3, 'crystal_shelf'], [3, 0, -3, 'crystal_shelf'], [-3, 1, -3, 'relic_shelf'], [3, 1, -3, 'relic_shelf'], [0, 2, -3, 'crystal_shelf']],
  ],
  brew: [
    () => [[0, 0, 0, 'brewing_stand'], [1, 0, 0, 'cauldron']],
    () => [[0, 0, 0, 'brewing_stand'], [1, 0, 0, 'cauldron'], [-1, 0, 0, 'cauldron'], [0, -1, 0, 'campfire'], [-2, 0, -2, 'potion_shelf'], [-1, 0, -2, 'potion_shelf'], [1, 0, -2, 'potion_shelf'], [2, 0, -2, 'potion_shelf']],
    () => [...PLANS.brew[1](), ...box(3, 0, 2, 'stone_bricks', (a, dy, b) => b === 3 && a === 0 && dy <= 1), ...roof(3, 3, 'stone_bricks'), [-2, 1, -2, 'potion_shelf'], [2, 1, -2, 'potion_shelf'], [-2, 0, 2, 'bookshelf'], [2, 0, 2, 'bookshelf'], [0, 0, -2, 'water'], [0, 1, -2, 'candle'], [2, 0, 0, 'cauldron']],
  ],
  mill: [
    () => [[0, 0, 0, 'millstone'], [1, 0, 0, 'water_flow_1'], [1, 0, 1, 'water_flow_2'], [1, 0, -1, 'water']],
    () => { const o = [[0, 0, 0, 'millstone'], ...box(2, 0, 2, 'oak_planks', (a, dy, b) => a === 2 || (b === 2 && a === 0 && dy <= 1)), ...roof(2, 3, 'oak_planks'), [-1, 0, -1, 'grindstone']]; for (let b = -2; b <= 2; b++) o.push([1, 0, b, b === -2 ? 'water' : 'water_flow_' + (Math.abs(b) + 1)], [2, -1, b, 'cobblestone']); return o; },
    () => { const o = [[0, 0, 0, 'millstone'], ...box(1, 0, 1, 'oak_planks', (a, dy, b) => b === 1 && a === 0 && dy === 0)]; for (let d = -3; d <= 3; d++) if (d) o.push([d, 2, -2, 'white_wool'], [0, 2 + d, -2, 'white_wool']); o.push([0, 2, -2, 'oak_log']); return o; },
  ],
};
function classicRing() { const o = []; for (let dy = 0; dy <= 1; dy++) for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if ((Math.abs(a) === 2 || Math.abs(b) === 2) && !(b === 2 && Math.abs(a) <= 1) && !(Math.abs(a) === 2 && Math.abs(b) === 2)) o.push([a, dy, b, 'bookshelf']); return o.slice(0, 15).concat(o.length < 15 ? [] : []); }
// where an example build stands (a windmill wants height); and its place (a legend forge wants a place of power)
export const PLAN_AT = { mill: [64, 64, 104], forge: [64, 64, 64, 64], enchant: [64, 64, 64], brew: [64, 64, 64] };
export const PLAN_NAMES = {
  forge: ['Hot kiln', 'Forge', 'Great furnace', 'Legend forge'],
  enchant: ['Enchanting table', 'Library', 'Great library'],
  brew: ['Still room', 'Brewery', 'Brewing hall'],
  mill: ['Water mill', 'Mill house', 'Windmill'],
};
// block name -> count, for a plan's caption
export function planCounts(plan) {
  const m = new Map();
  for (const p of plan) m.set(p[3], (m.get(p[3]) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
// a plan as layers seen from above: [{ dy, rows: [[name | null]] }], bottom first, cropped to its footprint
export function planLayers(plan) {
  if (!plan.length) return [];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [a, , b] of plan) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); z0 = Math.min(z0, b); z1 = Math.max(z1, b); }
  const ys = [...new Set(plan.map(p => p[1]))].sort((a, b) => a - b);
  return ys.map(dy => {
    const rows = Array.from({ length: z1 - z0 + 1 }, () => Array(x1 - x0 + 1).fill(null));
    for (const [a, y, b, n] of plan) if (y === dy) rows[b - z0][a - x0] = n;
    return { dy, rows };
  });
}

// ---- what makes each work stronger: term -> the block the page shows and a word
export const TERM_ICON = {
  heatAdj: ['lava', 'Fire beside'], heat: ['magma_rock', 'Heat around'], wall: ['stone_bricks', 'Walls & roof'], encl: ['bricks', 'Closed in'],
  chimney: ['bricks', 'Chimney'], bellows: ['bellows', 'Bellows'], smithy: ['anvil', 'Anvils'], station: ['kiln', 'More kilns'], shelf: ['weapon_rack', 'Shelves & racks'],
  extraBook: ['bookshelf', 'More shelves'], special: ['crystal_shelf', 'Crystal & relic shelves'], candle: ['candle', 'Candles & skulls'], magic: ['enchanted_book', 'Enchanted things near'],
  cauldron: ['cauldron', 'Cauldrons'], potion: ['potion_shelf', 'Potion shelves'], book: ['bookshelf', 'Books'], water: ['water_bucket', 'Water'],
  deco: ['gold_block', 'Decoration & wealth'], flow: ['water_bucket', 'Running water'], wind: ['white_wool', 'Wind & height'], sail: ['white_wool', 'Sails'], place: ['beacon', 'A place of power'],
};
export const STATION_OF = { forge: 'kiln', enchant: 'arcane_table', brew: 'brewing_stand', mill: 'millstone' };
export const WORK_NAME = { forge: 'Forges', enchant: 'Enchanting halls', brew: 'Brewing halls', mill: 'Mills' };
// station block name -> work kind
export const KIND_OF = { kiln: 'forge', kiln_lit: 'forge', blast_kiln: 'forge', blast_kiln_lit: 'forge', smoke_oven: 'forge', smoke_oven_lit: 'forge', arcane_table: 'enchant', enchanting_table: 'enchant', brewing_stand: 'brew', millstone: 'mill' };

// ---- progress
export function worksOf(p) {
  if (!p) return null;
  p.pot ||= { v: 1, pts: 0, by: {} };
  const w = p.pot.works && typeof p.pot.works === 'object' ? p.pot.works : (p.pot.works = { seen: {}, best: {}, top: {} });
  w.seen ||= {}; w.best ||= {}; w.top ||= {};
  return w;
}
// a station of `kind` with strength record r was used or stood by: -> { first, up: new label | null }
export function noteWork(p, kind, r) {
  const w = worksOf(p); if (!w || !PROFILES[kind]) return null;
  const first = !w.seen[kind]; w.seen[kind] = 1;
  const S = +(r?.S || 0).toFixed(3), was = w.best[kind] || 0;
  let up = null;
  if (S > was) {
    w.best[kind] = S;
    const t0 = tierOf(kind, was), t1 = tierOf(kind, S);
    if (t1 > t0) { up = r.label || labelFor(kind, S, r.lean || 0); w.top[kind] = up; }
  }
  return { first, up };
}
export const tierOf = (kind, S) => { const L = PROFILES[kind].labels; let t = 0; for (let i = 1; i < L.length; i++) if (S > 0 && S >= L[i][0]) t = i; return t; };
// the pages this player can read: [{ kind, open, plans: [index ...] , best, label, tier, next }]
export function pagesFor(p) {
  const w = worksOf(p) || { seen: {}, best: {}, top: {} };
  return KINDS.map(kind => {
    const open = !!w.seen[kind], best = w.best[kind] || 0, tier = tierOf(kind, best), L = PROFILES[kind].labels;
    const n = PLANS[kind].length;
    // the first build at once, the middle ones as you reach a name, the great one once you are past the middle
    const shown = !open ? [] : PLANS[kind].map((_, i) => i).filter(i => i === 0 || tier >= Math.min(L.length - 1, i + 1) - 1 || (i === n - 1 && tier >= Math.ceil((L.length - 1) / 2)));
    return { kind, open, plans: shown, best, tier, label: w.top[kind] || (open ? L[0][1] : null), nextLabel: L[Math.min(L.length - 1, tier + 1)][1], maxed: tier >= L.length - 1 };
  });
}
