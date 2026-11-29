// Neighbour-dependent shapes for the meshers: fences, walls, panes, traces, stair corners and door
// hinges. src/connect.js is the single source of truth for the boxes. This module gives every
// distinct box set a connect block can take a small shape index (shared by all blocks: an oak and a
// birch fence with the same arms use the same index; textures still come from the block id), so the
// wasm mesher (core/) can draw them: the worker writes, per cell of the section being meshed, the
// shape index into a region-sized array (0 = the block's own boxes) and the meshers emit those
// boxes instead of def.boxes. Block ids and saves are untouched; physics and raycasts ask connect.js
// directly (collideFor / shapeBoxes).
//
// Deterministic: registered in sorted block-id order on every thread (registerShapes, same call
// point as facings); a mod block registered later appends its new box sets.
import { BLOCKS } from './blocks.js';
import { connectKind, connectBoxes, shapeBoxes } from './connect.js';

export const SHAPES = [null];        // index -> boxes (index 0 = use def.boxes)
const byKey = new Map();              // boxes key -> index
const done = new Set();               // block ids enumerated
export let IS_CONNECT = new Uint8Array(0);   // id -> 1 when the block has a connect kind
const keyOf = (boxes) => boxes.map(b => b.join(',')).join(';');
function add(boxes) {
  if (!Array.isArray(boxes) || !boxes.length) return 0;
  const k = keyOf(boxes);
  let i = byKey.get(k);
  if (i === undefined) { i = SHAPES.length; SHAPES.push(boxes.map(b => b.slice())); byKey.set(k, i); }
  return i;
}

function stairInfo(d) {
  if (!d) return null;
  if (d.stairs) return { dir: d.stairs.dir, top: false };
  const m = /_stairs_(top_)?([0-3])$/.exec(d.name || ''); return m ? { dir: +m[2], top: !!m[1] } : null;
}

// every box set block d can show, via synthetic neighbours (stairs and doors) or all connect masks
function enumerate(d, reps) {
  const k = connectKind(d);
  if (k === 'fence' || k === 'pane' || k === 'trace' || k === 'balustrade') for (let m = 0; m < 16; m++) add(connectBoxes(k, m));
  else if (k === 'wall') for (let m = 0; m < 32; m++) add(connectBoxes(k, m));
  else if (k === 'stairs') {
    const s = stairInfo(d);
    add(shapeBoxes(d, () => 0));
    if (s) {
      const SD = [[1, 0], [-1, 0], [0, 1], [0, -1]][s.dir];
      for (let dir = 0; dir < 4; dir++) {
        const r = reps.stairs.get(dir + (s.top ? 4 : 0)); if (r === undefined) continue;
        add(shapeBoxes(d, (dx, dy, dz) => (dx === SD[0] && dz === SD[1] && !dy ? r : 0)));     // stair behind: outer corner
        add(shapeBoxes(d, (dx, dy, dz) => (dx === -SD[0] && dz === -SD[1] && !dy ? r : 0)));   // stair in front: inner corner
      }
    }
  } else if (k === 'door') {
    add(shapeBoxes(d, () => 0));
    const r = reps.door.get(d.door.axis);
    if (r !== undefined) add(shapeBoxes(d, () => r));
  }
}

// idempotent; returns the number of shape indices
export function registerShapes() {
  const reps = { stairs: new Map(), door: new Map() };
  for (const d of BLOCKS) {
    if (!d || !connectKind(d)) continue;
    const s = stairInfo(d); if (s && connectKind(d) === 'stairs') { const k = s.dir + (s.top ? 4 : 0); if (!reps.stairs.has(k)) reps.stairs.set(k, d.id); }
    if (d.door && connectKind(d) === 'door' && !reps.door.has(d.door.axis)) reps.door.set(d.door.axis, d.id);
  }
  IS_CONNECT = new Uint8Array(BLOCKS.length);
  for (const d of BLOCKS) {
    if (!d || !connectKind(d)) continue;
    IS_CONNECT[d.id] = 1;
    if (!done.has(d.id)) { done.add(d.id); enumerate(d, reps); }
  }
  return SHAPES.length - 1;
}

// shape index of block `id` with neighbours nb(dx, dy, dz) -> id; 0 = draw def.boxes as they are
export function resolveShape(id, nb) {
  if (!IS_CONNECT[id]) return 0;
  const d = BLOCKS[id], boxes = shapeBoxes(d, nb);
  if (!boxes || boxes === d.boxes) return 0;
  const i = byKey.get(keyOf(boxes));
  return i === undefined ? 0 : (d.boxes && keyOf(d.boxes) === keyOf(boxes) ? 0 : i);
}
// flat tables for core/: start offsets (n+1) and boxes (6 bytes each) per shape index
export function shapeTables() {
  const start = new Uint32Array(SHAPES.length + 1), all = [];
  for (let i = 0; i < SHAPES.length; i++) { start[i] = all.length / 6; for (const b of SHAPES[i] || []) all.push(...b); }
  start[SHAPES.length] = all.length / 6;
  return { start, boxes: Uint8Array.from(all) };
}
