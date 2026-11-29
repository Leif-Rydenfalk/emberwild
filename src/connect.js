// Neighbour-dependent block shapes (the classic "connect" states), computed from the six neighbours so no extra
// block ids are needed. Pure (both threads): the JS mesher (worker.js meshRegion) asks shapeBoxes() for the boxes
// to draw, physics.js asks collideFor() for the boxes to collide with. Sections holding any of these blocks are
// meshed by the JS mesher (worker.js SPECIAL), since the wasm mesher (core/) only knows static boxes.
//
// CONTRACT (for core/ to take over later): connectKind(def) -> 'fence' | 'wall' | 'pane' | 'stairs' | 'door' |
// 'trace' | 'balustrade' | null. mask = connect bits from the neighbours: 1 +x, 2 -x, 4 +z, 8 -z (16: block above, walls).
// boxes are 1/16-unit [x0,y0,z0,x1,y1,z1] like def.boxes. nb(dx, dy, dz) returns the neighbour block id.
import { BLOCKS } from './blocks.js';

const KIND = new Map();
export function connectKind(d) {
  if (!d) return null;
  let k = KIND.get(d.id); if (k !== undefined) return k;
  const n = d.name || '';
  k = d.orientBase !== undefined ? null
    : /_fence$/.test(n) ? 'fence'
    : /_balustrade$/.test(n) && d.shape === 'boxes' ? 'balustrade'
    : /_wall$/.test(n) && d.shape === 'boxes' ? 'wall'
    : (/_pane$/.test(n) || /^iron_bars$/.test(n)) && d.shape === 'boxes' ? 'pane'
    : (d.stairs || /_stairs_(top_)?[0-3]$/.test(n)) && d.shape === 'boxes' ? 'stairs'
    : d.door && d.shape === 'boxes' ? 'door'
    : d.circuit === 'trace' ? 'trace'
    : null;
  KIND.set(d.id, k);
  return k;
}
const H4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];   // bit 1, 2, 4, 8
const full = id => { const d = id > 0 && BLOCKS[id]; return !!d && d.opaque && d.solid && d.shape === 'cube'; };
export function connectMask(kind, nb) {
  let m = 0;
  H4.forEach(([dx, dz], i) => {
    const id = nb(dx, 0, dz), d = id > 0 ? BLOCKS[id] : null, k = connectKind(d);
    let ok = false;
    if (kind === 'fence') ok = k === 'fence' || full(id) || (!!d?.gate && (d.gate.axis === 0 ? dz === 0 : dx === 0));   // classic: fences, full blocks, gates in line
    else if (kind === 'wall') ok = k === 'wall' || full(id) || (!!d?.gate && (d.gate.axis === 0 ? dz === 0 : dx === 0));
    else if (kind === 'balustrade') ok = k === 'balustrade' || !!d?.balPost || full(id) || (!!d?.gate && (d.gate.axis === 0 ? dz === 0 : dx === 0));   // balustrades, their posts, full blocks
    else if (kind === 'pane') ok = k === 'pane' || full(id) || k === 'wall';
    else if (kind === 'trace') ok = k === 'trace' || TRACE_TAKES(d) || (!full(nb(0, 1, 0)) && connectKind(BLOCKS[nb(dx, 1, dz)]) === 'trace') || (!full(id) && connectKind(BLOCKS[nb(dx, -1, dz)]) === 'trace');
    if (ok) m |= 1 << i;
  });
  if (kind === 'wall' && nb(0, 1, 0) > 0) m |= 16;
  return m;
}
const TRACE_TAKES = d => !!d && (!!d.lever || !!d.button || /_pressure_plate$|^glimmer_block$|^target_block$|^sun_gauge$|glimmer_(side_)?torch|hush_sensor/.test(d.name) || (d.circuit && /relay|gauge|watcher/.test(d.circuit)));

// ---------------------------------------------------------------- shapes
const ARM = {   // per direction bit: [visual boxes], built for +x and turned
  fence: [[7, 12, 10, 9, 15, 16], [7, 6, 10, 9, 9, 16]],
  wall: [[5, 0, 8, 11, 14, 16]],
  pane: [[7, 0, 9, 9, 16, 16]],
  trace: [[6, 0, 10, 10, 1, 16]],
  balustrade: [[4, 0, 13, 12, 3, 16], [3, 13, 13, 13, 16, 16]],
};
const POST = { balustrade: [3, 0, 3, 13, 13, 13], fence: [6, 0, 6, 10, 16, 10], wall: [4, 0, 4, 12, 16, 12], pane: [7, 0, 7, 9, 16, 9], trace: [5, 0, 5, 11, 1, 11] };
// turn a box made for the +z side to the side of bit i (1 +x, 2 -x, 4 +z, 8 -z)
function turn(b, i) {
  if (i === 2) return b;                                                 // +z (made that way)
  if (i === 3) return [b[0], b[1], 16 - b[5], b[3], b[4], 16 - b[2]];   // -z
  if (i === 0) return [b[2], b[1], b[0], b[5], b[4], b[3]];             // +x
  return [16 - b[5], b[1], b[0], 16 - b[2], b[4], b[3]];               // -x
}
// stone balustrade (src/content/arcane.js): a straight run is a plinth, a top rail and two turned balusters (foot, neck,
// belly, neck) per block; an end, corner or tee stands a square capped post with short plinth-and-rail arms
const BALUSTERS = c => [[c - 2, 3, 6, c + 2, 5, 10], [c - 1, 5, 7, c + 1, 7, 9], [c - 2, 7, 6, c + 2, 11, 10], [c - 1, 11, 7, c + 1, 13, 9]];
const BAL_RUN = [[4, 0, 0, 12, 3, 16], [3, 13, 0, 13, 16, 16], ...BALUSTERS(4).map(b => [b[2], b[1], b[0], b[5], b[4], b[3]]), ...BALUSTERS(12).map(b => [b[2], b[1], b[0], b[5], b[4], b[3]])];   // along z
export function connectBoxes(kind, mask) {
  const out = [], arms = ARM[kind];
  const straight = (mask & 15) === 3 || (mask & 15) === 12;
  if (kind === 'balustrade' && straight) return (mask & 15) === 12 ? BAL_RUN.map(b => b.slice()) : BAL_RUN.map(b => [b[2], b[1], b[0], b[5], b[4], b[3]]);
  if (kind === 'wall' && straight && !(mask & 16)) { const a = (mask & 15) === 3 ? [0, 0, 5, 16, 14, 11] : [5, 0, 0, 11, 14, 16]; return [a]; }   // a straight run without a post
  if (kind === 'trace' && (mask & 15) && ((mask & 15) === 1 || (mask & 15) === 2 || (mask & 15) === 4 || (mask & 15) === 8)) mask |= (mask & 3) ? 3 : 12;   // one link runs as a line
  if (!(kind === 'pane' && mask & 15 && straight)) out.push(POST[kind]);
  if (kind === 'balustrade') out.push([2, 13, 2, 14, 16, 14]);   // the post's cap
  for (let i = 0; i < 4; i++) if (mask & (1 << i)) for (const a of arms) out.push(turn(a, i));
  return out;
}
// stairs: classic inner and outer corners from the stair in front of / behind it. dir 0 high side +x, 1 -x, 2 +z, 3 -z
const SDIR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function stairOf(d) {
  if (!d) return null;
  if (d.stairs) return { dir: d.stairs.dir, top: false };
  const m = /_stairs_(top_)?([0-3])$/.exec(d.name || ''); return m ? { dir: +m[2], top: !!m[1] } : null;
}
export function stairBoxes(d, nb) {
  const s = stairOf(d); if (!s) return d.boxes;
  const [hx, hz] = SDIR[s.dir], same = o => o && o.top === s.top;
  const back = stairOf(BLOCKS[nb(hx, 0, hz)]), front = stairOf(BLOCKS[nb(-hx, 0, -hz)]);
  const perp = o => o && (SDIR[o.dir][0] !== 0) !== (hx !== 0);
  const slab = s.top ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16], y0 = s.top ? 0 : 8, y1 = s.top ? 8 : 16;
  const q = (x0, z0, x1, z1) => [x0, y0, z0, x1, y1, z1];
  const half = { 0: q(8, 0, 16, 16), 1: q(0, 0, 8, 16), 2: q(0, 8, 16, 16), 3: q(0, 0, 16, 8) };
  const quarter = (a, b) => { const xs = SDIR[a][0] || SDIR[b][0], zs = SDIR[a][1] || SDIR[b][1]; return q(xs > 0 ? 8 : 0, zs > 0 ? 8 : 0, xs > 0 ? 16 : 8, zs > 0 ? 16 : 8); };
  if (same(back) && perp(back)) return [slab, quarter(s.dir, back.dir)];                       // outer corner: only the quarter where both high sides meet
  if (same(front) && perp(front)) return [slab, half[s.dir], quarter(front.dir, (s.dir ^ 1))]; // inner corner: three quarters
  return [slab, half[s.dir]];
}
// doors: the hinge is on the side away from a neighbouring door of the same way (double doors open as a pair)
export function doorBoxes(d, nb) {
  const { axis, open } = d.door;
  if (!open) return d.boxes;
  const [dx, dz] = axis === 0 ? [1, 0] : [0, 1];
  const nd = BLOCKS[nb(-dx, 0, -dz)]?.door;
  const mirrored = !!nd && nd.axis === axis;   // a door on the hinge side: hinge on the other side
  if (axis === 0) return [mirrored ? [13, 0, 0, 16, 16, 16] : [0, 0, 0, 3, 16, 16]];
  return [mirrored ? [0, 0, 13, 16, 16, 16] : [0, 0, 0, 16, 16, 3]];
}
// what the JS mesher draws for a block with a connect kind
export function shapeBoxes(d, nb) {
  const k = connectKind(d); if (!k) return d.boxes;
  if (k === 'stairs') return stairBoxes(d, nb);
  if (k === 'door') return doorBoxes(d, nb);
  return connectBoxes(k, connectMask(k, nb));
}
// what physics collides with: fences and walls stand 1.5 high on every connected side
export function collideFor(d, nb) {
  const k = connectKind(d); if (!k || k === 'trace') return null;
  if (k === 'stairs' || k === 'door') return shapeBoxes(d, nb);
  const b = connectBoxes(k, connectMask(k, nb));
  return k === 'fence' || k === 'wall' || k === 'balustrade' ? b.map(q => [q[0], 0, q[2], q[3], 24, q[5]]) : b;
}
