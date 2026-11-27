// Instant edits: when the player breaks or places a block, the touched sections are re-meshed right here on
// the main thread (a few ms) and shown as override meshes the same frame, while the old geometry of those
// sections is collapsed in its group mesh. The worker's full re-mesh (final RGB light, fluids, plants)
// replaces the overrides when it arrives. Pure apart from the inputs, so it runs in node tests.
//
// meshLocal(getId, getLight, cx, cy, cz, tb) -> { opaque, cutout, trans } | null
//   getId(x, y, z)    block id at world cell (-1 = unloaded: drawn as solid stone)
//   getLight(x, y, z) packed light (sky << 4 | block) from the last lighting pass, or -1 if unknown
//   tb                mesher tables ({ BLOCKS, T, COLS, ROWS, SHAPES, ...blockTables }); see tablesFor()
// Vertex positions are section-local (0..16), like the worker's section meshes.
import { createMesher, blockTables } from './core/mesh-js.js';
import { lightTables } from './light.js';
import { resolveShape, IS_CONNECT, registerShapes, SHAPES } from './shapes.js';

const M = 2, RX = 16 + 2 * M, RZ = RX, RY = 16 + 2 * M, RA = RX * RZ, RN = RA * RY, BASE = M + M * RX + M * RA;
const R = { region: new Uint16Array(RN), shape: new Uint16Array(RN), sky: new Uint8Array(RN), LR: new Uint8Array(RN), LG: new Uint8Array(RN), LB: new Uint8Array(RN), RX, RZ, RY };
let mesher = null, mesherTb = null;

let cached = null;
// tables for the main-thread mesher (rebuilt when blocks were registered since)
export function tablesFor(BLOCKS, COLS, ROWS) {
  if (cached && cached.n === BLOCKS.length) return cached.tb;
  registerShapes();
  const n = Math.max(1024, BLOCKS.length);
  const tb = { BLOCKS, T: lightTables(BLOCKS, n), COLS, ROWS, SHAPES, ...blockTables(BLOCKS, n) };
  cached = { n: BLOCKS.length, tb };
  return tb;
}

export function meshLocal(getId, getLight, cx, cy, cz, tb, stoneId = 1) {
  if (mesherTb !== tb) { mesher = createMesher(R, tb); mesherTb = tb; }
  const x0 = cx * 16 - M, y0 = cy * 16 - M, z0 = cz * 16 - M;
  let any = false;
  for (let y = 0; y < RY; y++) for (let z = 0; z < RZ; z++) {
    let i = z * RX + y * RA;
    for (let x = 0; x < RX; x++, i++) {
      let id = getId(x0 + x, y0 + y, z0 + z);
      if (id < 0) id = stoneId;
      R.region[i] = id;
      if (id) any = true;
      const l = getLight(x0 + x, y0 + y, z0 + z);
      const s = l < 0 ? 0 : l >> 4, b = l < 0 ? 0 : l & 15;   // unknown light: dark, never full bright
      R.sky[i] = s; R.LR[i] = b; R.LG[i] = b; R.LB[i] = b;
    }
  }
  if (!any) return null;
  // neighbour-dependent shapes (fences, walls, stair corners) for the section cells
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
    let ri = BASE + z * RX + y * RA;
    for (let x = 0; x < 16; x++, ri++) {
      const id = R.region[ri];
      R.shape[ri] = IS_CONNECT[id] ? resolveShape(id, (dx, dy, dz) => R.region[ri + dx + dz * RX + dy * RA]) : 0;
    }
  }
  return mesher(BASE, 0);
}
