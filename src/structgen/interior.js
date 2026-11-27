// Interior decoration: furniture sets per room type, placed against walls and in the middle of a room,
// with the story deciding what is left (looted, burned, bones of the plague, webs of long abandonment).
// Chests, tablets and cages are registered as plan markers so lootAt/loreAt know their piece type.
import { BY_NAME as B, BLOCKS, BED, BED_DIRS } from '../blocks.js';
import { station, teachIn } from './teach.js';
import { H, SKIP } from './core.js';
import { chestFor } from './below.js';

const b = (n, f) => B[n] ?? (f !== undefined ? (typeof f === 'string' ? B[f] : f) : B.oak_planks);
const stair = (base, dir) => base + dir;
// table: full plank block with something on it (candle / lantern) one up
export const TABLE_TOP = () => [b('candle', 'torch'), 0, 0, b('flower_pot', 0), 0];

// room = { x0, z0, x1, z1 (interior, inclusive), y (floor block), h (clear height), doors: [[x, z]], axisX }
export function furnish(plan, P, rng, room, type, story, o = {}) {
  const { x0, z0, x1, z1, y } = room, h = room.h || 3;
  if (x1 < x0 || z1 < z0) return;
  const used = new Set(), key = (x, z) => x + ',' + z;
  for (const [dx, dz] of room.doors || []) for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) used.add(key(dx + a, dz + c));
  const living = story?.living, ruin = !living, sev = story?.severity ?? 0.5, flags = story?.flags || {};
  const sid = (plan.id * 7 + x0 * 13 + z0 * 31) | 0;
  const looted = (k) => ruin && H(sid, k, 3, 51) < 0.25 + sev * 0.35;
  const items = [];   // [x, y, z, block]
  const put = (x, yy, z, blk) => { if (blk === undefined || blk === null) return; items.push([x, yy, z, blk]); used.add(key(x, z)); };
  const free = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && !used.has(key(x, z));
  // wall-adjacent cells with the direction pointing into the room
  const edge = [];
  for (let x = x0; x <= x1; x++) { edge.push([x, z0, 2]); if (z1 !== z0) edge.push([x, z1, 3]); }
  for (let z = z0 + 1; z < z1; z++) { edge.push([x0, z, 0]); if (x1 !== x0) edge.push([x1, z, 1]); }
  rng.shuffle(edge);
  const take = (n, f) => { let k = 0; for (const [x, z, d] of edge) { if (k >= n) break; if (!free(x, z)) continue; if (f(x, z, d) !== false) k++; } return k; };
  const chest = (x, z, table) => { if (looted(x * 3 + z)) return; const blk = chestFor(story, H(x, y, z, sid + 91)); put(x, y + 1, z, blk); plan.mark(x, y + 1, z, { t: 'chest', table: table || type, kind: plan.kind, rotten: blk !== B.chest }); };
  // two-block bed: head against the wall at (x, z), foot one step into the room (d = core dir into the room)
  const INTO_BED = [3, 2, 1, 0];   // bed dir is foot -> head, i.e. back toward the wall
  const bed = (x, z, d) => {
    const bd = INTO_BED[d], [fx, , fz] = BED_DIRS[bd], foot = [x - fx, z - fz];
    if (!free(foot[0], foot[1]) || BED === undefined) return false;
    put(foot[0], y + 1, foot[1], BED[0][bd]); put(x, y + 1, z, BED[1][bd]);
  };
  // stations follow the discovery curve (teach.js): distance from spawn and depth decide what can stand here
  const st = (name, x, z) => station(plan, name, x, y + 1, z, { living }) ?? 0;
  const stId = (id, x, z) => { const n = BLOCKS[id]?.name; return n ? (station(plan, n, x, y + 1, z, { living }) ?? 0) : id; };
  const W = room.w ?? (x1 - x0 + 1), D = room.d ?? (z1 - z0 + 1), big = W * D > 40;
  // a teaching scene first (a still life of a mechanic in use), then the usual furniture around it
  if (!o.noScene) {
    const sc = teachIn(plan, room, type, story || { living: false }, rng.sub(5), null, used, (a, b2, table) => {
      if (looted(a * 5 + b2)) return null;
      const blk = chestFor(story, H(a, y, b2, sid + 93)); plan.mark(a, y + 1, b2, { t: 'chest', table: 'scene:' + table, scene: table, kind: plan.kind, rotten: blk !== B.chest }); return blk;
    }, P);
    if (sc) for (const it of sc.items) items.push(it);
  }
  const ceil = y + h;          // first solid y above the room
  const light = () => {
    const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
    if (big && h >= 4) { if (h >= 5) { items.push([cx, ceil - 1, cz, P.chain]); items.push([cx, ceil - 2, cz, P.chandelier]); } else items.push([cx, ceil - 1, cz, P.chandelier]); }
    else if (!ruin || H(sid, 5, 5, 3) < 0.5) items.push([cx, ceil - 1, cz, P.lantern]);
  };
  const longTable = (axisX) => {
    const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
    const a0 = (axisX ? x0 : z0) + 2, a1 = (axisX ? x1 : z1) - 2;
    for (let a = a0; a <= a1; a++) {
      const x = axisX ? a : cx, z = axisX ? cz : a;
      if (ruin && H(x, y, z, sid) < 0.12 * sev) continue;
      put(x, y + 1, z, P.W.planks);
      const top = TABLE_TOP()[Math.floor(H(x, 2, z, sid) * 5)];
      if (top) items.push([x, y + 2, z, top]);
      // benches both sides (stairs facing the table)
      for (const s of [-1, 1]) {
        const bx = axisX ? x : x + s, bz = axisX ? z + s : z;
        if (free(bx, bz) && (a - a0) % 4 !== 3) put(bx, y + 1, bz, stair(100, axisX ? (s < 0 ? 3 : 2) : (s < 0 ? 1 : 0)));
      }
    }
  };
  const runner = (axisX) => {
    const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
    for (let a = axisX ? x0 : z0; a <= (axisX ? x1 : z1); a++) { const x = axisX ? a : cx, z = axisX ? cz : a; if (!used.has(key(x, z)) && !(ruin && H(x, 1, z, sid) < 0.3)) items.push([x, y + 1, z, P.carpet]); }
  };
  const ax = room.axisX ?? (W >= D);
  switch (type) {
    case 'cottage': case 'house': {
      take(1, (x, z, d) => bed(x, z, d));
      if (o.work) take(1, (x, z) => put(x, y + 1, z, stId(o.work, x, z) || B.barrel));
      { const pick = rng.pick(['smoke_oven', 'kiln', 'campfire_out']); take(1, (x, z) => put(x, y + 1, z, pick === 'campfire_out' ? b('campfire_out', 'kiln') : st(pick, x, z))); }
      take(1, (x, z) => chest(x, z, 'house'));
      take(rng.int(1, 3), (x, z) => put(x, y + 1, z, rng.pick([b('barrel'), st('crafting_table', x, z), b('straw_bale'), b('bookshelf'), b('flower_pot', 0)])));
      const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
      if (free(cx, cz) && W >= 3 && D >= 3) { put(cx, y + 1, cz, P.W.planks); items.push([cx, y + 2, cz, b('candle', 'torch')]); if (free(cx + 1, cz)) put(cx + 1, y + 1, cz, stair(100, 1)); }
      light(); break;
    }
    case 'bedroom': take(Math.min(3, Math.max(1, (W * D) >> 4)), (x, z, d) => bed(x, z, d)); take(1, (x, z) => chest(x, z, 'bedroom')); take(1, (x, z) => put(x, y + 1, z, b('bookshelf'))); take(1, (x, z) => { put(x, y + 1, z, P.W.planks); items.push([x, y + 2, z, b('candle', 'torch')]); }); light(); break;
    case 'kitchen': { const k2 = [rng.pick(['smoke_oven', 'kiln']), rng.pick(['smoke_oven', 'kiln'])]; let ki = 0; take(2, (x, z) => put(x, y + 1, z, st(k2[ki++ & 1], x, z))); } take(rng.int(2, 4), (x, z) => put(x, y + 1, z, b('barrel'))); take(1, (x, z) => chest(x, z, 'kitchen')); take(1, (x, z) => put(x, y + 1, z, b('campfire', 'kiln'))); if (W >= 5 && D >= 5) longTable(ax); light(); break;
    case 'hall': case 'great_hall': longTable(ax); if (W >= 7 || D >= 7) runner(!ax); light();
      if (big) { const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1; for (const [dx, dz] of [[-3, 0], [3, 0]]) { const lx = ax ? cx + dx * 2 : cx, lz = ax ? cz : cz + dx * 2; void dz; if (lx > x0 && lx < x1 && lz > z0 && lz < z1) items.push([lx, ceil - 1, lz, P.chandelier]); } }
      break;
    case 'library': take(edge.length, (x, z, d) => { if (H(x, 1, z, sid) < 0.2) return false; for (let k = 1; k <= Math.min(3, h - 1); k++) items.push([x, y + k, z, ruin && H(x, k, z, sid) < 0.2 * sev ? 0 : B.bookshelf]); used.add(key(x, z)); });
      for (let x = x0 + 2; x <= x1 - 2; x += 3) for (let z = z0 + 2; z <= z1 - 2; z += 3) if (free(x, z)) { put(x, y + 1, z, H(x, 3, z, sid) < 0.5 ? (st('lectern', x, z) || P.W.planks) : P.W.planks); if (H(x, 4, z, sid) < 0.5) items.push([x, y + 2, z, b('candle', 'torch')]); }
      light(); if (H(sid, 1, 1, 77) < 0.5) { const tx = x0 + 1, tz = z0 + 1; if (free(tx, tz)) { put(tx, y + 1, tz, B.reading_stand); plan.mark(tx, y + 1, tz, { t: 'lore', kind: plan.kind }); } }
      break;
    case 'armoury': { const want = Array.from({ length: Math.max(2, edge.length >> 2) }, () => rng.pick(['weapon_rack', 'weapon_rack', 'anvil', 'grindstone', 'smithing_table'])); let wi = 0; take(want.length, (x, z) => { const n = want[wi++]; put(x, y + 1, z, n === 'weapon_rack' ? b('weapon_rack', 'oak_fence') : (st(n, x, z) || b('weapon_rack', 'oak_fence'))); }); } take(2, (x, z) => chest(x, z, 'armoury')); light(); break;
    case 'barracks': { let n = 0; take(edge.length, (x, z, d) => { if (n++ % 3) return false; return bed(x, z, d); }); take(2, (x, z) => chest(x, z, 'barracks')); take(2, (x, z) => put(x, y + 1, z, b('weapon_rack', 'oak_fence'))); light(); break; }
    case 'chapel': {
      // altar at the far end along the long axis, pews facing it
      const far = ax ? x1 : z1, cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
      const ax_ = ax ? far : cx, az_ = ax ? cz : far;
      put(ax_, y + 1, az_, flags.altar ? b('altar_stone', 'obsidian') : b('quartz_block', 'stone_bricks'));
      items.push([ax_, y + 2, az_, b('candle', 'torch')]);
      for (const s of [-1, 1]) { const px = ax ? far : cx + s, pz = ax ? cz + s : far; if (free(px, pz)) { put(px, y + 1, pz, b('candle', 'torch')); } }
      for (let a = (ax ? x0 : z0) + 1; a <= far - 2; a += 2) for (let q = (ax ? z0 : x0); q <= (ax ? z1 : x1); q++) {
        if (Math.abs(q - (ax ? cz : cx)) < 1) continue;
        const x = ax ? a : q, z = ax ? q : a;
        if (free(x, z) && !(ruin && H(x, 7, z, sid) < 0.3 * sev)) put(x, y + 1, z, stair(100, ax ? 1 : 3));
      }
      runner(ax); light();
      if (flags.altar) plan.mark(ax_, y + 1, az_, { t: 'lore', kind: plan.kind, altar: true });
      break;
    }
    case 'throne': {
      const far = ax ? x1 : z1, cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1, dirIn = ax ? 0 : 2;
      for (let q = -2; q <= 2; q++) for (let dd = 0; dd < 3; dd++) { const x = ax ? far - dd : cx + q, z = ax ? cz + q : far - dd; if (x >= x0 && x <= x1 && z >= z0 && z <= z1) put(x, y + 1, z, dd === 2 ? P.S.slab : P.trim(x, y + 1, z)); }
      const tx = ax ? far - 1 : cx, tz = ax ? cz : far - 1;
      items.push([tx, y + 2, tz, stair(P.S.stair, dirIn)]);
      items.push([ax ? far : cx, y + 2, ax ? cz : far, b('gold_block')]);
      items.push([ax ? far : cx, y + 3, ax ? cz : far, P.banner(!ax)]);
      runner(ax); light();
      break;
    }
    case 'store': case 'cellar': take(Math.max(3, edge.length >> 1), (x, z) => { const r = H(x, 9, z, sid); put(x, y + 1, z, r < 0.4 ? b('barrel') : r < 0.6 ? b('straw_bale') : r < 0.8 ? P.W.planks : b('barrel')); if (r > 0.8 && h > 2) items.push([x, y + 2, z, b('barrel')]); }); take(1, (x, z) => chest(x, z, 'store')); break;
    case 'cell': take(1, (x, z) => put(x, y + 1, z, flags.bones !== undefined || ruin ? b('bone_pile', 'bone_block') : b('straw_bale'))); take(1, (x, z) => { items.push([x, y + h - 1, z, P.chain]); used.add(key(x, z)); }); if (H(sid, 2, 2, 9) < 0.3) take(1, (x, z) => chest(x, z, 'cell')); break;
    case 'smithy': take(1, (x, z) => put(x, y + 1, z, st('anvil', x, z) || b('barrel'))); take(1, (x, z) => put(x, y + 1, z, st('blast_kiln', x, z))); take(1, (x, z) => put(x, y + 1, z, st('grindstone', x, z) || b('barrel'))); take(2, (x, z) => put(x, y + 1, z, b('barrel'))); take(1, (x, z) => chest(x, z, 'smithy')); light(); break;
    case 'stable': { let k = 0; take(edge.length, (x, z) => { const r = k++ % 3; put(x, y + 1, z, r === 0 ? P.W.fence : r === 1 ? b('straw_bale') : 0); }); break; }
    case 'crypt': for (let x = x0 + 1; x <= x1 - 1; x += 3) for (let z = z0 + 1; z <= z1 - 1; z += 2) { if (!free(x, z) || !free(x + 1, z)) continue; put(x, y + 1, z, P.trim(x, y + 1, z)); put(x + 1, y + 1, z, P.trim(x + 1, y + 1, z)); items.push([x, y + 2, z, P.S.slab]); items.push([x + 1, y + 2, z, P.S.slab]); }
      take(2, (x, z) => put(x, y + 1, z, b('bone_pile', 'bone_block'))); take(1, (x, z) => put(x, y + 1, z, b('candle', 'torch'))); take(1, (x, z) => chest(x, z, 'crypt')); break;
    case 'shop': take(2, (x, z) => put(x, y + 1, z, b('barrel'))); if (o.work) take(1, (x, z) => put(x, y + 1, z, stId(o.work, x, z) || B.barrel)); take(1, (x, z) => chest(x, z, 'house')); light(); break;
    // a trade's workshop: its tools along the walls (stations follow the discovery curve), a bench, stock, a chest
    case 'workshop': {
      const list = (o.items && o.items.length ? o.items : ['crafting_table', 'barrel']).slice();
      let wi = 0; take(Math.min(edge.length, list.length + (W * D > 30 ? 2 : 0)), (x, z) => { const n = list[wi++ % list.length]; const v = st(n, x, z) || b(n, 'barrel'); put(x, y + 1, z, v); });
      if (o.work) take(1, (x, z) => put(x, y + 1, z, stId(o.work, x, z) || B.barrel));
      take(rng.int(1, 3), (x, z) => put(x, y + 1, z, H(x, 4, z, sid) < 0.5 ? b('barrel') : P.W.planks));
      take(1, (x, z) => chest(x, z, 'house'));
      if ((o.rich ?? 0) > 0.6) runner(ax);
      light(); break;
    }
    // a bathhouse: a sunken pool in the middle, benches round it
    case 'bath': {
      const px0 = x0 + 2, px1 = x1 - 2, pz0 = z0 + 2, pz1 = z1 - 2;
      for (let x = px0; x <= px1; x++) for (let z = pz0; z <= pz1; z++) { const rim = x === px0 || x === px1 || z === pz0 || z === pz1; items.push([x, y, z, rim ? P.trim(x, y, z) : (living ? B.water : (H(x, 2, z, sid) < 0.5 ? B.gravel : B.water))]); used.add(key(x, z)); }
      take(edge.length >> 1, (x, z, d) => put(x, y + 1, z, stair(100, [1, 0, 3, 2][d])));
      light(); break;
    }
    case 'treasury': take(rng.int(2, 4), (x, z) => chest(x, z, 'treasury')); take(2, (x, z) => put(x, y + 1, z, b('gold_block'))); light(); break;
    case 'ritual': { const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1; put(cx, y + 1, cz, b('altar_stone', 'obsidian')); plan.mark(cx, y + 1, cz, { t: 'lore', kind: plan.kind, altar: true }); for (const [a, c] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) if (free(cx + a, cz + c)) { put(cx + a, y + 1, cz + c, b('candle', 'torch')); } take(2, (x, z) => put(x, y + 1, z, b('bone_pile', 'bone_block'))); break; }
    default: light();
  }
  // the story's marks: bones, webs, debris
  const extra = [];
  if (ruin) {
    if (flags.bones && H(sid, 11, 1, 3) < flags.bones * sev) take(1 + (sev > 0.8 ? 1 : 0), (x, z) => put(x, y + 1, z, b('bone_pile', 'bone_block')));
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) if (H(x, ceil, z, sid) < 0.25 + sev * 0.3) extra.push([x, ceil - 1, z, b('silk_web', 0)]);
    if (flags.overgrow) for (let k = 0; k < 3; k++) { const x = x0 + Math.floor(H(sid, k, 7, 1) * W), z = z0 + Math.floor(H(sid, k, 8, 1) * D); if (free(x, z)) extra.push([x, y + 1, z, H(sid, k, 9, 1) < 0.5 ? b('tall_grass', 0) : b('oak_leaves', 0)]); }
  }
  const all = items.concat(extra);
  if (!all.length) return;
  let mx0 = 1e9, my0 = 1e9, mz0 = 1e9, mx1 = -1e9, my1 = -1e9, mz1 = -1e9;
  for (const [x, yy, z] of all) { mx0 = Math.min(mx0, x); mx1 = Math.max(mx1, x); my0 = Math.min(my0, yy); my1 = Math.max(my1, yy); mz0 = Math.min(mz0, z); mz1 = Math.max(mz1, z); }
  plan.op(mx0, my0, mz0, mx1, my1, mz1, c => { for (const [x, yy, z, blk] of all) if (blk !== SKIP) c.set(x, yy, z, blk); });
}
