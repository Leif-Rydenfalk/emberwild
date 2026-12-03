// Walking reach for generator tests (architecture pass 2026-12-03): a breadth-first flood over the block grid with the
// same moves the mob navigation makes (src/systems/parity/ai/nav.js: step up one with room over the head, drop up to
// maxFall, climb ladders, open doors), so "reachable" here means a villager or the player can walk there.
//   reachFrom(get, [x, y, z], { box, prof, max }) -> Set of 'x,y,z' feet cells
//   standCell(get, x, z, yHint) -> the feet y of the first standable cell at or above yHint (or null)
import { standable, passable } from '../src/systems/parity/ai/nav.js';
import { BLOCKS } from '../src/blocks.js';

export const WALKER = { h: 2, maxFall: 3, climb: false, swim: false, doors: 'open', fly: false, noGap: true, wide: false };
const K = (x, y, z) => x + ',' + y + ',' + z;

export function reachFrom(get, from, o = {}) {
  const prof = o.prof || WALKER, bx = o.box, max = o.max || 400000;
  const inBox = (x, y, z) => !bx || (x >= bx.x0 && x <= bx.x1 && z >= bx.z0 && z <= bx.z1 && y >= bx.y0 && y <= bx.y1);
  const seen = new Set([K(...from)]), q = [from];
  const climb = (x, y, z) => !!BLOCKS[get(x, y, z)]?.climb;
  const pass = (x, y, z) => passable(get(x, y, z), prof);
  while (q.length && seen.size < max) {
    const [x, y, z] = q.shift();
    const add = (a, b, c) => { const k = K(a, b, c); if (!seen.has(k) && inBox(a, b, c)) { seen.add(k); q.push([a, b, c]); } };
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (standable(get, nx, y, nz, prof)) { add(nx, y, nz); continue; }
      if (pass(x, y + prof.h, z) && standable(get, nx, y + 1, nz, prof)) { add(nx, y + 1, nz); continue; }
      let ok = true; for (let k = 0; k < prof.h; k++) if (!pass(nx, y + k, nz)) ok = false;
      if (!ok) continue;
      for (let fy = y - 1, d = 1; d <= prof.maxFall + 1; fy--, d++) { if (!pass(nx, fy + 1, nz)) break; if (standable(get, nx, fy, nz, prof)) { if (d <= prof.maxFall) add(nx, fy, nz); break; } }
    }
    if (climb(x, y, z) && standable(get, x, y + 1, z, prof)) add(x, y + 1, z);
    if (climb(x, y - 1, z) && standable(get, x, y - 1, z, prof)) add(x, y - 1, z);   // down a ladder
    else if (BLOCKS[get(x, y - 1, z)]?.trapdoor && climb(x, y - 2, z)) add(x, y - 2, z);   // through the trapdoor (opened) onto the ladder
  }
  return seen;
}

export function standCell(get, x, z, yHint, span = 12) {
  for (let y = yHint - span; y <= yHint + span; y++) if (standable(get, x, y, z, WALKER)) return y;
  return null;
}
// reached anywhere in a column range (x, z) at y within [ya, yb]?
export function reachedIn(seen, x0, z0, x1, z1, ya, yb) {
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = ya; y <= yb; y++) if (seen.has(K(x, y, z))) return true;
  return false;
}
