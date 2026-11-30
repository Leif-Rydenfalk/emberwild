// Instant edits: when the player breaks or places a block, the touched sections are re-meshed right here on
// the main thread (a few ms) and shown as override meshes the same frame, while the old geometry of those
// sections is collapsed in its group mesh. The worker's full re-mesh (final RGB light, fluids, plants)
// replaces the overrides when it arrives. Pure apart from the inputs, so it runs in node tests.
//
// meshLocal(getId, getLight, cx, cy, cz, tb) -> { opaque, cutout, trans } | null
//   getId(x, y, z)    block id at world cell (-1 = unloaded: drawn as solid stone)
//   getLight(x, y, z) packed light (sky << 4 | block) from the last lighting pass, or -1 if unknown; or
//                     65536 | sky << 12 | r << 8 | g << 4 | b (coloured block light, the far detail meshes)
//   tb                mesher tables ({ BLOCKS, T, COLS, ROWS, SHAPES, ...blockTables }); see tablesFor()
// Vertex positions are section-local (0..16), like the worker's section meshes.
import { createMesher, blockTables } from './core/mesh-js.js';
import { lightTables } from './light.js';
import { resolveShape, IS_CONNECT, registerShapes, SHAPES } from './shapes.js';

const M = 2, RX = 16 + 2 * M, RZ = RX, RY = 16 + 2 * M, RA = RX * RZ, RN = RA * RY, BASE = M + M * RX + M * RA;
const R = { region: new Uint16Array(RN), shape: new Uint16Array(RN), sky: new Uint8Array(RN), LR: new Uint8Array(RN), LG: new Uint8Array(RN), LB: new Uint8Array(RN), RX, RZ, RY };
let mesher = null, mesherTb = null;

let cached = null;
// the atlas was (re)built (world.js buildTileInfo): face tiles are atlas indices, so the tables are rebuilt on the next edit.
// Round 8 (Leif 235244, v0.53.73: "this texture comes up instantly when I break something, this brighter one"): keyed on
// the block count alone, tables built before the atlas settled kept old tile indices and the instant mesh drew other
// tiles (pale ice) until the worker's re-mesh landed
export function invalidateTables() { cached = null; mesher = null; mesherTb = null; }
// tables for the main-thread mesher (rebuilt when blocks were registered since)
export function tablesFor(BLOCKS, COLS, ROWS) {
  if (cached && cached.n === BLOCKS.length) return cached.tb;
  registerShapes();
  const n = Math.max(1024, BLOCKS.length);
  const tb = { BLOCKS, T: lightTables(BLOCKS, n), COLS, ROWS, SHAPES, ...blockTables(BLOCKS, n) };
  cached = { n: BLOCKS.length, tb };
  return tb;
}

// flv: far detail's encoding (cube faces with tile id + tile-local uv and vertex light; core/mesh-js.js R.flv)
export function meshLocal(getId, getLight, cx, cy, cz, tb, stoneId = 1, flv = false) {
  if (mesherTb !== tb) { mesher = createMesher(R, tb); mesherTb = tb; }
  R.flv = flv;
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
      if (l >= 65536) { R.sky[i] = (l >> 12) & 15; R.LR[i] = (l >> 8) & 15; R.LG[i] = (l >> 4) & 15; R.LB[i] = l & 15; continue; }   // packed RGB (far detail, src/lod/farmesh.js)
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

// Fast path (world.js instantSection): the region is filled straight from the 27 sections around cx,cy,cz instead
// of two callbacks per cell (8000 string-keyed column lookups cost several ms on an M1).
//   secAt(sx, sy, sz) -> Section | undefined (undefined = unloaded: solid stone)
//   lightAt(sx, sy, sz) -> number | Uint8Array (4096) | undefined (the section's last light grid)
//   opts.lv: volume-lit opaque faces (LV); opts.vol: also return the 20^3 RGBA light volume (worker.js lightVolume
//   layout) with the light of newly opened cells borrowed from their neighbours
// A cell that is open now but had no light (it was solid until this edit) borrows the brightest open neighbour,
// one step less (sky straight down keeps 15), like the light flood would give it.
export function meshSections(secAt, lightAt, cx, cy, cz, tb, opts = {}, stoneId = 1) {
  if (mesherTb !== tb) { mesher = createMesher(R, tb); mesherTb = tb; }
  const OPQ = tb.OPQ, reg = R.region, sky = R.sky, LR = R.LR;
  let any = false;
  for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const sec = secAt(cx + dx, cy + dy, cz + dz), lg = lightAt(cx + dx, cy + dy, cz + dz);
    // the part of this section inside the region (local coords)
    const lx0 = dx < 0 ? 16 - M : 0, lx1 = dx > 0 ? M : 16, ly0 = dy < 0 ? 16 - M : 0, ly1 = dy > 0 ? M : 16, lz0 = dz < 0 ? 16 - M : 0, lz1 = dz > 0 ? M : 16;
    const rx0 = dx < 0 ? 0 : dx === 0 ? M : M + 16, ry0 = dy < 0 ? 0 : dy === 0 ? M : M + 16, rz0 = dz < 0 ? 0 : dz === 0 ? M : M + 16;
    const uni = !sec ? stoneId : sec.d === null ? sec.id : -1, lu = lg === undefined ? 0 : typeof lg === 'number' ? lg : -1;
    if (uni > 0) any = true;
    for (let y = ly0; y < ly1; y++) for (let z = lz0; z < lz1; z++) {
      let ri = rx0 + (rz0 + z - lz0) * RX + (ry0 + y - ly0) * RA, li = lx0 + (z << 4) + (y << 8);
      for (let x = lx0; x < lx1; x++, ri++, li++) {
        const id = uni >= 0 ? uni : sec.get(li);
        reg[ri] = id; if (id) any = true;
        const l = lu >= 0 ? lu : lg[li];
        sky[ri] = l >> 4; LR[ri] = l & 15;
      }
    }
  }
  if (!any) return null;
  // borrow light into open cells that have none (just dug), two passes so a 2-deep hole fills too
  for (let pass = 0; pass < 2; pass++) for (let y = 1; y < RY - 1; y++) for (let z = 1; z < RZ - 1; z++) {
    let i = 1 + z * RX + y * RA;
    for (let x = 1; x < RX - 1; x++, i++) {
      if (sky[i] || LR[i] || OPQ[reg[i]]) continue;
      let s = 0, b = 0;
      for (const o of [1, -1, RX, -RX, -RA]) { const ss = sky[i + o] - 1, bb = LR[i + o] - 1; if (ss > s) s = ss; if (bb > b) b = bb; }
      const up = sky[i + RA]; if (up === 15) s = 15; else if (up - 1 > s) s = up - 1;
      if (LR[i + RA] - 1 > b) b = LR[i + RA] - 1;
      sky[i] = s; LR[i] = b;
    }
  }
  R.LG.set(LR); R.LB.set(LR);
  // shapes of the section cells
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
    let ri = BASE + z * RX + y * RA;
    for (let x = 0; x < 16; x++, ri++) {
      const id = reg[ri];
      R.shape[ri] = IS_CONNECT[id] ? resolveShape(id, (ddx, ddy, ddz) => reg[ri + ddx + ddz * RX + ddy * RA]) : 0;
    }
  }
  R.lv = !!opts.lv; R.flv = false;
  const out = mesher(BASE, 0) || { opaque: null, cutout: null, trans: null };
  R.lv = false;
  // light-volume texel of a world cell inside the region (after the borrow pass): [R, G, B, A] as lightVolume writes it
  const ox = cx * 16 - M, oy = cy * 16 - M, oz = cz * 16 - M;
  out.texel = (wx, wy, wz) => { const i = (wx - ox) + (wz - oz) * RX + (wy - oy) * RA; return [(sky[i] << 4) | LR[i], (LR[i] << 4) | LR[i], OPQ[reg[i]] ? 255 : 0, 0]; };
  if (opts.vol) {
    // 20^3 RGBA8, x fastest then y then z (worker.js lightVolume): R = sky << 4 | red, G = green << 4 | blue, B = opaque
    const v = new Uint8Array(8000 * 4); let o = 0;
    for (let z = 0; z < 20; z++) for (let y = 0; y < 20; y++) { let i = z * RX + y * RA; for (let x = 0; x < 20; x++, i++, o += 4) { v[o] = (sky[i] << 4) | LR[i]; v[o + 1] = (LR[i] << 4) | LR[i]; v[o + 2] = OPQ[reg[i]] ? 255 : 0; } }
    out.vol = v;
  }
  return out;
}
