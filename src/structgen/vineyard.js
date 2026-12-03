// Rows of grape vines with an oak post at each end (src/flora/wildfruit.js is the wild side of the same plant).
// Tended rows are dug to dirt and full; abandoned ones have gaps. Only natural grass or dirt is planted, so the rows
// never cut into walls, floors, paths or water.
import { BY_NAME as B } from '../blocks.js';
import { H } from './core.js';

// o: { x0, z0, rows, len, along (rows run along x), living, seed }
export function vineyard(plan, { x0, z0, rows, len, along, living, seed }) {
  if (B.grapevine_3 === undefined) return;
  const x1 = x0 + (along ? len : rows * 2) - 1, z1 = z0 + (along ? rows * 2 : len) - 1;
  const y = plan.T.ground(x0, z0);
  plan.op(x0, y - 20, z0, x1, y + 20, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
    const i = along ? x - x0 : z - z0, row = along ? z - z0 : x - x0;
    if (row % 2 || c.wet(x, z)) return;   // a walking row between the vines
    const g = c.ground(x, z), soil = c.get(x, g, z), above = c.get(x, g + 1, z);
    if ((soil !== B.grass && soil !== B.dirt) || (above !== 0 && above !== B.tall_grass)) return;
    if (i === 0 || i === len - 1) { c.set(x, g + 1, z, B.oak_fence); return; }
    if (!living && H(x, 5, z, seed) < 0.4) return;
    c.set(x, g, z, B.dirt);
    c.set(x, g + 1, z, H(x, 6, z, seed) < (living ? 0.7 : 0.5) ? B.grapevine_3 : B.grapevine_2);
  }));
}
