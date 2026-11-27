// Classic placement: torches, glimmer torches, buttons and levers go on the wall you click (wall variants), ladders
// hug the wall you click, trapdoors take the upper half from a ceiling or the upper half of a side, snow layers
// stack (8 make a snow block), scaffolding holds up to 6 out from a supported post and falls beyond.
import * as BAL from '../../balance.js';
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, HOOKS } from '../../registry.js';
import { orientedId, DIRS, baseOf } from '../../orient.js';

const OPP = [1, 0, 3, 2];
// every facing of a coloured bed knows its part and the way from foot to head (main.js bedOther, sleep, respawn)
let bedsMarked = 0;
export function markBeds() {
  if (bedsMarked === BLOCKS.length) return; bedsMarked = BLOCKS.length;
  for (const d of BLOCKS) if (d?.bedColor && d.orientBase === undefined) for (let f = 0; f < 4; f++) { const v = BLOCKS[orientedId(d.id, f)]; if (v) v.bed = { part: d.bedPart, dir: d.bedPart ? f : OPP[f] }; }
}
const dirOf = (dx, dz) => DIRS.findIndex(v => v[0] === dx && v[1] === 0 && v[2] === dz);   // 0 +z, 1 -z, 2 +x, 3 -x
export const WALL_OF = { torch: 'side_torch', glimmer_torch: 'glimmer_side_torch', wooden_button: 'wooden_side_button', stone_button: 'stone_side_button', stone_lever: 'stone_side_lever' };
const solid = id => id > 0 && !!BLOCKS[id]?.solid && !BLOCKS[id]?.liquid;
const occupied = (g, x, y, z) => { const p = g.player, hw = p.w / 2; return x < p.pos.x + hw && x + 1 > p.pos.x - hw && y < p.pos.y + p.h && y + 1 > p.pos.y && z < p.pos.z + hw && z + 1 > p.pos.z - hw; };
function put(g, x, y, z, id, stack) { g.world.set(x, y, z, id); g.audio?.place?.(BLOCKS[id]?.sound); g.player.consumeHeld(1); g.ui?.refillHeld?.(stack); g.swing = 6; BLOCKS[id]?.onPlace?.({ x, y, z, game: g }); return true; }
const trapTops = new Map();
function trapTop(base) {
  if (!trapTops.size) for (const d of BLOCKS) if (d?.trapdoor && !d.trapdoor.open && d.id !== d.trapdoor.base) trapTops.set(d.trapdoor.base, d.id);
  return trapTops.get(base);
}
export function placeHook(g, o) {
  const { hit, place, x, y, z, stack } = o, w = g.world, n = hit.n, name = BLOCKS[place]?.name;
  const cur = w.get(x, y, z); if (cur < 0) return true;
  const free = cur === 0 || BLOCKS[cur]?.replaceable;
  // snow layers stack onto a layer (the layer you clicked, or the one in the cell)
  const lay = id => { const m = /^snow_layer_(\d)$/.exec(BLOCKS[id]?.name || ''); return m ? +m[1] : 0; };
  if (lay(place) === 1) {
    for (const [cx, cy, cz] of [[hit.x, hit.y, hit.z], [x, y, z]]) { const k = lay(w.get(cx, cy, cz)); if (k) return put(g, cx, cy, cz, k >= 7 ? B.snow_block : B['snow_layer_' + (k + 1)], stack); }
    return undefined;
  }
  if (!free) return undefined;
  if (BLOCKS[place]?.bedColor && BLOCKS[place].bedPart === 0) {   // coloured beds: foot here, head one further along your look (as main.js does the red bed)
    markBeds();
    const p = g.player, fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), dir = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 2 : 3) : (fz > 0 ? 0 : 1);
    const [dx, , dz] = DIRS[dir], hx = x + dx, hz = z + dz, hb = w.get(hx, y, hz);
    if (hb < 0 || !(hb === 0 || BLOCKS[hb]?.replaceable) || !solid(w.get(hx, y - 1, hz)) || !solid(w.get(x, y - 1, z))) return true;
    if (occupied(g, x, y, z) || occupied(g, hx, y, hz)) return true;
    const foot = baseOf(place);
    w.setMany([[x, y, z, orientedId(foot, OPP[dir])], [hx, y, hz, orientedId(foot + 1, dir)]]);
    g.audio?.place?.('wool'); p.consumeHeld(1); g.ui?.refillHeld?.(stack); g.swing = 6; return true;
  }
  if (WALL_OF[name] && n[1] === 0) {
    const wid = B[WALL_OF[name]]; if (wid === undefined || !solid(w.get(hit.x, hit.y, hit.z))) return undefined;
    return put(g, x, y, z, orientedId(wid, dirOf(-n[0], -n[2])), stack);
  }
  if (name === 'ladder' && n[1] === 0) { if (!solid(w.get(hit.x, hit.y, hit.z))) return true; return put(g, x, y, z, orientedId(place, dirOf(-n[0], -n[2])), stack); }
  const td = BLOCKS[place]?.trapdoor;
  if (td && !td.open && place === td.base) {
    const upper = n[1] < 0 || (n[1] === 0 && (hit.p?.y ?? y) - Math.floor(hit.p?.y ?? y) > 0.5), top = trapTop(td.base);
    if (upper && top !== undefined) { if (occupied(g, x, y, z)) return true; return put(g, x, y, z, top, stack); }
  }
  return undefined;
}
HOOKS.place.push(placeHook);

// ---------------------------------------------------------------- scaffolding
export const SCAFFOLD = BAL.PARITY.SCAFFOLD;   // classic numbers live in src/balance.js
// how far a scaffold cell is from a supported post (0 = on solid ground or on a post); > reach: it falls
export function scaffoldDistance(get, x, y, z, seen = new Set()) {
  const S = B.scaffold, k = x + ',' + y + ',' + z; if (seen.has(k)) return 99; seen.add(k);
  const below = get(x, y - 1, z);
  if (below < 0 || (below > 0 && below !== S && BLOCKS[below]?.solid)) return 0;
  if (below === S) return scaffoldDistance(get, x, y - 1, z, seen);
  let best = 99;
  const q = [[x, y, z, 0]], seen2 = new Set([k]);
  while (q.length) {
    const [cx, cy, cz, d] = q.shift(); if (d >= SCAFFOLD.reach) continue;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, nz = cz + dz, kk = nx + ',' + cy + ',' + nz; if (seen2.has(kk) || get(nx, cy, nz) !== S) continue; seen2.add(kk);
      const b = get(nx, cy - 1, nz);
      if (b < 0 || (b > 0 && BLOCKS[b]?.solid) || b === S) { best = Math.min(best, d + 1); continue; }
      q.push([nx, cy, nz, d + 1]);
    }
  }
  return best;
}
system({
  name: 'parity_place',
  tick() { markBeds(); },
  onNeighbor(g, x, y, z, old, b, isNb) {
    const w = g.world, get = (a, c, e) => w.get(a, c, e);
    const id = isNb ? w.get(x, y, z) : b;
    if (id !== B.scaffold || B.scaffold === undefined) return;
    if (scaffoldDistance(get, x, y, z) > SCAFFOLD.reach) { w.set(x, y, z, 0); g.entities?.dropItem?.(B.scaffold, 1, x + 0.5, y + 0.3, z + 0.5); }
  },
});
export { ITEMS, baseOf };
