// Classic support rules at run time: things that stand on a block (plants, flowers, grass, saplings, crops,
// mushrooms, carpets, tracks, pressure plates, doors, snow layers, glimmer trace) pop off and drop when the block
// under them goes; hanging vines and roots when their ceiling (or the vine above) goes; tall plants go as a pair;
// torches, lanterns, levers and buttons stay while any face touches a solid block. A settle pass runs over every
// section as it arrives, so cells generated floating (plants in the air, water or lava with nothing holding it)
// are dealt with once: unsupported things drop, fluids with an open side or open floor get a fluid update.
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system } from '../../registry.js';
import { baseOf, facingOf, DIRS } from '../../orient.js';

const EXEMPT = /^(silk_web|cobweb|crystal_cluster|crystal_sprout|dripstone_spike|pale_flame|fire|soul_fire|ember_fire|glow_fungus)$/;
const HANG = /(hanging_vines?|glow_vine|glowberry_vine|weeping_|twisting_|_roots_hanging|spore_blossom)$/;
const ANY_FACE = /(^torch$|glimmer_torch|_lantern$|^old_lantern$|lever|_button$|^candle$|^chain$)/;
// what holds a block up: 'floor' | 'hang' | 'any' | null
const KIND = new Map();
export function supportOf(d) {
  if (!d || !d.isBlock) return null;
  let k = KIND.get(d.id); if (k === undefined) { k = supportKind(d); KIND.set(d.id, k); }
  return k;
}
function supportKind(d) {
  const n = BLOCKS[baseOf(d.id)]?.name || d.name;
  if (EXEMPT.test(n) || d.liquid || d.shape === 'portal') return null;
  if (d.wallMount) return 'wall';
  if (HANG.test(n)) return 'hang';
  if (ANY_FACE.test(n)) return 'any';
  if (d.shape === 'cross' || d.crop !== undefined || d.carpet || d.rail || /_pressure_plate$|^pressure_tile$|^snow_layer_|^moss_carpet$/.test(n) || d.circuit === 'trace' || d.circuit === 'snare' && n === 'snare_wire' || d.door || d.tall || n === 'cactus' || n === 'reeds' || n === 'lily_pad') return 'floor';
  return null;
}
const solidTop = id => id < 0 || (id > 0 && !!BLOCKS[id]?.solid && !BLOCKS[id]?.liquid);
const solidAny = id => id < 0 || (id > 0 && !!BLOCKS[id]?.solid);
export function supported(w, x, y, z, id = w.get(x, y, z)) {
  const d = BLOCKS[id], kind = supportOf(d); if (!kind) return true;
  const n = BLOCKS[baseOf(id)]?.name || d.name, below = w.get(x, y - 1, z), above = w.get(x, y + 1, z), bd = BLOCKS[below];
  if (below < 0 && kind !== 'hang') return true;   // an unloaded section: never judge across the edge
  if (kind === 'hang') { if (above < 0) return true; if (solidAny(above) || BLOCKS[above]?.name === n || (HANG.test(BLOCKS[above]?.name || '') )) return true; return /vines?$/.test(n) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => solidAny(w.get(x + dx, y, z + dz))); }
  if (kind === 'wall') { const f = DIRS[facingOf(id)] || DIRS[0], a = w.get(x + f[0], y + f[1], z + f[2]); return solidAny(a); }
  if (kind === 'any') return solidAny(below) || solidAny(above) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => solidAny(w.get(x + dx, y, z + dz)));
  if (d.door) return d.door.up ? !!BLOCKS[below]?.door : solidTop(below);
  if (d.tall === 'top') return !!BLOCKS[below]?.tall;
  if (d.tall === 'bottom') return solidTop(below) && (above < 0 || BLOCKS[above]?.tall === 'top');
  if (n === 'reeds') return below === id || solidTop(below);
  if (n === 'cactus') return below === id || /sand/.test(bd?.name || '');
  if (n === 'lily_pad') return !!bd?.liquid && (bd.fluid || bd.name) === 'water';
  if (n === 'kelp') return solidTop(below) || below === id;
  if (/_reef_fan$/.test(n)) return solidAny(below) || solidAny(above) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => solidAny(w.get(x + dx, y, z + dz)));
  if (/_top$/.test(n) && bd && bd.shape === 'cross') return true;   // two-cell flora tops on their stem
  return solidTop(below) || (d.shape === 'cross' && !!bd && bd.name === n && /vine|kelp|bamboo|cane/.test(n));
}
// the drop a popped block gives (the hand rules of main.js breakBlock: chance drops, multi-drops)
export function popDrops(d, rnd = Math.random) {
  const out = [];
  if (d.drops) { for (const [di0, lo, hi, ch] of d.drops) { const di = typeof di0 === 'function' ? di0() : di0; if (di && rnd() < ch) { const k = lo + Math.floor(rnd() * (hi - lo + 1)); if (k > 0) out.push([di, k]); } } return out; }
  if (d.dropChance !== undefined && rnd() > d.dropChance) return out;
  const drop = d.door?.up ? 0 : d.drop;
  if (drop) out.push([baseOf(drop), d.dropN ? d.dropN[0] + Math.floor(rnd() * (d.dropN[1] - d.dropN[0] + 1)) : 1]);
  return out;
}
// opts: world.set options; the settle pass passes GEN ({ generated: true }): a fix of what generation left is not a
// player edit, so world.modified (saves, backups) does not grow with exploration
export const GEN = Object.freeze({ generated: true });
export function pop(g, x, y, z, id = g.world.get(x, y, z), opts = undefined) {
  const d = BLOCKS[id]; if (!d) return;
  // water plants leave their water behind (never an air pocket in a lake or the sea)
  const w = g.world, wet = id => id > 0 && !!BLOCKS[id]?.liquid && (BLOCKS[id].fluid || BLOCKS[id].name) === 'water';
  const under = d.aquatic || /seagrass|kelp|_reef_|coral|lily/.test(d.name) || wet(w.get(x, y + 1, z)) || [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => wet(w.get(x + dx, y, z + dz))).length >= 2;
  w.set(x, y, z, under && !/lily/.test(d.name) && B.water !== undefined ? B.water : 0, opts);
  for (const [di, k] of popDrops(d)) g.entities?.dropItem?.(di, k, x + 0.5, y + 0.3, z + 0.5);
  if (d.tall === 'bottom' && BLOCKS[g.world.get(x, y + 1, z)]?.tall === 'top') g.world.set(x, y + 1, z, 0, opts);   // the pair goes together, one drop
}
export function check(g, x, y, z) {
  const id = g.world.get(x, y, z); if (!(id > 0)) return false;
  if (supported(g.world, x, y, z, id)) return false;
  pop(g, x, y, z, id); return true;
}

// ---------------------------------------------------------------- settle pass over arriving sections
const FLUID = id => id > 0 && !!BLOCKS[id]?.fluid;
const pending = [], settled = new Set(), Q = { head: 0 };
export const SETTLE_FLUID_MAX = 64;   // fluid updates one section may ask for (generation leftovers are a few cells, never a sea)
export const SETTLE_PER_TICK = 4;
// generated blocks that need a one-time touch when their section first arrives (id -> fn(g, x, y, z, id, edited, opts));
// opts (GEN) goes on to their world.set calls
export const SETTLE = new Map();
// the biomes builder's bubble column marker (31226, a plant shape) becomes real water, and fluids.js turns that into
// the rising or sinking column its floor calls for (bubble_rise / bubble_sink, push, drag and air)
for (const d of BLOCKS) if (d?.bubbles && !d.liquid) SETTLE.set(d.id, (g, x, y, z, id, ed, opts) => { if (B.water !== undefined) g.world.set(x, y, z, B.water, opts); });
const edited = (g, x, y, z) => { const m = g.world.modified?.get?.(`${g.world.dim}|${x >> 4},${y >> 4},${z >> 4}`); return !!m && m.has?.((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)); };
// lyA..lyB: a slice of rows (the tick resumes a section over several ticks); deadline (performance.now() ms): stop after
// the row that passes it, next = the row to resume at (lyB when the slice is done)
export function settleSection(g, cx, cy, cz, get = (x, y, z) => g.world.get(x, y, z), lyA = 0, lyB = 16, deadline = Infinity) {
  const x0 = cx * 16, y0 = cy * 16, z0 = cz * 16; let fixed = 0, fluids = 0;
  const col = g.world.column?.(cx, cz), sec = col?.secs?.get?.(cy);
  if (g.world.column && !col) return { fixed, fluids, next: lyB };   // not loaded any more (flown past): nothing to touch
  if (sec && sec.d === null && !(supportOf(BLOCKS[sec.id]) || FLUID(sec.id) || SETTLE.has(sec.id))) return { fixed, fluids, next: lyB };   // one id, nothing to settle
  // cell by cell (next may be a fraction of a row: a row with many pops stops after the pop that passes the deadline)
  const cA = Math.round(lyA * 256), cB = lyB * 256;
  for (let c = cA; c < cB; c++) {
    if (c > cA && (c & 255) === 0 && performance.now() > deadline) return { fixed, fluids, next: c / 256 };
    const lx = c & 15, lz = (c >> 4) & 15, ly = c >> 8;
    const x = x0 + lx, y = y0 + ly, z = z0 + lz, id = sec ? sec.get(c) : get(x, y, z);
    if (!(id > 0)) continue;
    const d = BLOCKS[id];
    const st = SETTLE.get(id); if (st) { { const tp = performance.now(); st(g, x, y, z, id, edited(g, x, y, z), GEN); g.budget?.rec?.('support.settle', performance.now() - tp, true); } if (g.world.get(x, y, z) !== id) { if (performance.now() > deadline && c + 1 < cB) return { fixed, fluids, next: (c + 1) / 256 }; continue; } }
    if (d.fluid) {
      // only cells generation truly left unsupported: a fluid with air right under it (floating), or a flowing cell
      // with no fluid beside or above it (an orphan). Water beside water, stone, beach or plants is a body: left alone.
      if (fluids >= SETTLE_FLUID_MAX) continue;
      const below = get(x, y - 1, z);
      let bad = below === 0;
      if (!bad && d.flow && d.flow !== 0) { bad = !FLUID(get(x, y + 1, z)) && ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => FLUID(get(x + dx, y, z + dz))); }
      if (bad) { g.schedule?.(x, y, z, 2 + (fluids % 20), 'fluid'); fluids++; }
    } else if (supportOf(d) && !supported(g.world, x, y, z, id)) {
      { const tp = performance.now(); pop(g, x, y, z, id, GEN); g.budget?.rec?.('support.pop', performance.now() - tp, true); } fixed++;   // (one pop is a world.set: light, remesh, listeners; its own budget sub-entry, round 4)
      if (performance.now() > deadline && c + 1 < cB) return { fixed, fluids, next: (c + 1) / 256 };   // a pop is a world.set (light, remesh): the deadline is checked after each
    }
  }
  return { fixed, fluids, next: lyB };
}

let installed = null;
export const Support = system({
  name: 'parity_support',
  onNeighbor(g, x, y, z, old, b, isNb) {
    if (!isNb && b > 0 && BLOCKS[b]?.bubbles && !BLOCKS[b].liquid && B.water !== undefined) { g.world.set(x, y, z, B.water); return; }
    if (!isNb) return;   // a neighbour of the changed cell: does it still stand?
    const id = g.world.get(x, y, z); if (id > 0 && supportOf(BLOCKS[id])) check(g, x, y, z);
  },
  tick(g) {
    const w = g.world;
    if (installed !== w && w?.onMsg) {   // note the sections each mesh message brings
      installed = w; const m0 = w.onMsg.bind(w);
      w.onMsg = (m) => { const r = m0(m); try { if (m?.t === 'mesh' && m.data && m.dim === w.dim) for (const cy in m.data) { const k = w.dim + ':' + m.cx + ',' + cy + ',' + m.cz; if (!settled.has(k)) { if (settled.size > 200000) settled.clear(); settled.add(k); pending.push([m.cx, +cy, m.cz, w.dim]); } } } catch { /* keep the mesher going */ } return r; };   // each section once (remeshes come again and again)
    }
    if (Q.head >= pending.length || g.player?.frozen) return;
    // up to SETTLE_PER_TICK sections, but stop once ~1.5 ms is spent (exploring delivers sections in bursts). A section
    // goes a row at a time against the deadline (performance owner 2026-11-29: a whole section with many blocks to pop
    // was a 133 ms tick on Leif's M1, and a 4-row slice still spiked tick:parity_support); an unfinished one resumes
    // first next time. The queue is read by index (pending.shift() on thousands of queued sections was O(n) a call).
    const t0 = performance.now(), deadline = g.budget?.deadline ? g.budget.deadline(1.5) : t0 + 1.5;   // never past the tick's shared budget (src/budget.js)
    for (let k = 0; k < SETTLE_PER_TICK * 16 && Q.head < pending.length && (k === 0 || performance.now() < deadline); k++) {
      const e = pending[Q.head], [cx, cy, cz, dim] = e, ly = e[4] || 0;
      if (dim !== w.dim) { Q.head++; continue; }
      const r = settleSection(g, cx, cy, cz, undefined, ly, 16, deadline);
      if (r.next < 16) e[4] = r.next; else Q.head++;
    }
    if (Q.head > 4096 && Q.head * 2 > pending.length) { pending.splice(0, Q.head); Q.head = 0; }   // drop the done prefix now and then
  },
});
export { ITEMS, B };
