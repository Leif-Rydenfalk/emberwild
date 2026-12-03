// Interior decoration: furniture sets per room type, placed against walls and in the middle of a room,
// with the story deciding what is left (looted, burned, bones of the plague, webs of long abandonment).
// Chests, tablets and cages are registered as plan markers so lootAt/loreAt know their piece type.
// Lived-in rooms are cozy (architecture pass slice 2, 2026-12-03): beds with a chest at the foot, a table with chairs
// (content/furniture.js; each seat is a plan marker {t:'seat', dir}), a hearth in a wall, bookshelves, rugs, lanterns on
// tables and hung where nobody walks. A last pass walks the room from its doors and drops a bed, seat, chest or hearth
// nobody can reach (the walking-path rule); door rings and stair runs (room.keep) are never furnished.
import { BY_NAME as B, BLOCKS, BED, BED_DIRS } from '../blocks.js';
import { station, teachIn } from './teach.js';
import { H, SKIP } from './core.js';
import { chestFor } from './below.js';
import { orientedId } from '../orient.js';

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
  for (const [kx, kz] of room.keep || []) used.add(key(kx, kz));   // stair runs and the holes over them (houses.js) stay clear
  // a stair run also keeps its sides free (where the walker steps on and off it), as well as the door rings: no furniture, no lantern
  for (const [kx, kz] of room.keep || []) for (let i = 0; i < 4; i++) { const nx = kx + [1, -1, 0, 0][i], nz = kz + [0, 0, 1, -1][i]; if (nx >= x0 && nx <= x1 && nz >= z0 && nz <= z1) used.add(key(nx, nz)); }
  const kept = new Set(used);
  const living = story?.living, ruin = !living, sev = story?.severity ?? 0.5, flags = story?.flags || {};
  const cozy = !!living && !o.noCozy && B.chair_0 !== undefined;   // lived-in rooms get the furniture of slice 2
  const sid = (plan.id * 7 + x0 * 13 + z0 * 31) | 0;
  const looted = (k) => ruin && H(sid, k, 3, 51) < 0.25 + sev * 0.35;
  const items = [];   // [x, y, z, block]
  const units = [];   // things a walker must be able to reach: { cells: [[x, z]] } (beds, seats, chests, hearths)
  const DX = [1, -1, 0, 0], DZ = [0, 0, 1, -1];
  const put = (x, yy, z, blk) => { if (blk === undefined || blk === null) return; items.push([x, yy, z, blk]); used.add(key(x, z)); };
  const free = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && !used.has(key(x, z));
  // wall-adjacent cells with the direction pointing into the room
  const edge = [];
  for (let x = x0; x <= x1; x++) { edge.push([x, z0, 2]); if (z1 !== z0) edge.push([x, z1, 3]); }
  for (let z = z0 + 1; z < z1; z++) { edge.push([x0, z, 0]); if (x1 !== x0) edge.push([x1, z, 1]); }
  rng.shuffle(edge);
  const take = (n, f) => { let k = 0; for (const [x, z, d] of edge) { if (k >= n) break; if (!free(x, z)) continue; if (f(x, z, d) !== false) k++; } return k; };
  const chest = (x, z, table) => { if (looted(x * 3 + z)) return; const blk = chestFor(story, H(x, y, z, sid + 91)); put(x, y + 1, z, blk); units.push({ cells: [[x, z]] }); plan.mark(x, y + 1, z, { t: 'chest', table: table || type, kind: plan.kind, rotten: blk !== B.chest }); };
  // two-block bed: head against the wall at (x, z), foot one step into the room (d = core dir into the room)
  const INTO_BED = [3, 2, 1, 0];   // bed dir is foot -> head, i.e. back toward the wall
  const bed = (x, z, d) => {
    const bd = INTO_BED[d], [fx, , fz] = BED_DIRS[bd], foot = [x - fx, z - fz];
    if (!free(foot[0], foot[1]) || BED === undefined) return false;
    units.push({ cells: [[x, z], foot], rank: 0 });
    // an old bed: the bedding rotted away, a frame left (or nothing but straw); a lived-in house keeps its beds
    if (ruin) { const h = H(x, 6, z, sid); if (h < 0.3) { put(x, y + 1, z, b('straw_bale', P.W.slab)); return; } if (h < 0.85) { put(x, y + 1, z, P.W.slab); put(foot[0], y + 1, foot[1], P.W.slab); return; } }
    plan.mark(x, y + 1, z, { t: 'bed', dir: bd, kind: plan.kind });
    // a lived-in bed has its chest at the foot (the bedding, the winter things), where the room has the space for it
    if (living && cozy && !o.noFootChest) { const cx2 = foot[0] - fx, cz2 = foot[1] - fz; if (free(cx2, cz2) ) chest(cx2, cz2, type); }
    // a lived-in bed in the house's own colour (the 16 coloured beds, content/parity.js), else the red bed
    const BC = ['white', 'light_gray', 'brown', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink', 'gray', 'black'], cn = BC[Math.floor(H(x, 8, z, sid) * BC.length)], cb = B[cn + '_cot'];
    if (living && cb !== undefined && H(x, 9, z, sid) < 0.85) { const OPP = [1, 0, 3, 2]; put(foot[0], y + 1, foot[1], orientedId(cb, OPP[bd])); put(x, y + 1, z, orientedId(cb + 1, bd)); return; }
    put(foot[0], y + 1, foot[1], BED[0][bd]); put(x, y + 1, z, BED[1][bd]);
  };
  // stations follow the discovery curve (teach.js): distance from spawn and depth decide what can stand here
  const st = (name, x, z) => station(plan, name, x, y + 1, z, { living }) ?? 0;
  const stId = (id, x, z) => { const n = BLOCKS[id]?.name; return n ? (station(plan, n, x, y + 1, z, { living }) ?? 0) : id; };
  const W = room.w ?? (x1 - x0 + 1), D = room.d ?? (z1 - z0 + 1), big = W * D > 40;
  // a teaching scene first (a still life of a mechanic in use), then the usual furniture around it
  // (rooms with a purpose, rooms.js: the room's own furniture first, the teaching scene in what is left)
  const scene = () => { if (!o.noScene) {
    const sc = teachIn(plan, room, type, story || { living: false }, rng.sub(5), null, used, (a, b2, table) => {
      if (looted(a * 5 + b2)) return null;
      const blk = chestFor(story, H(a, y, b2, sid + 93)); units.push({ cells: [[a, b2]] }); plan.mark(a, y + 1, b2, { t: 'chest', table: 'scene:' + table, scene: table, kind: plan.kind, rotten: blk !== B.chest }); return blk;
    }, P);
    if (sc) for (const it of sc.items) items.push(it);
  } };
  if (!o.clearWay) scene();
  const ceil = y + h;          // first solid y above the room
  // a hanging light goes where nobody walks up a stair or through a door: the cell nearest the middle that is not kept
  const lightCell = () => {
    const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
    let best = null, bd = 1e9;
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { if (kept.has(key(x, z))) continue; const d = Math.abs(x - cx) + Math.abs(z - cz); if (d < bd) { bd = d; best = [x, z]; } }
    return best;
  };
  const light = () => {
    const lc = lightCell(); if (!lc) return;
    const [cx, cz] = lc;
    if (big && h >= 4) { if (h >= 5) { items.push([cx, ceil - 1, cz, P.chain]); items.push([cx, ceil - 2, cz, P.chandelier]); } else items.push([cx, ceil - 1, cz, P.chandelier]); }
    else if (h >= 4) { if (!ruin || H(sid, 5, 5, 3) < 0.5) items.push([cx, ceil - 1, cz, P.lantern]); }
    else if (!ruin || H(sid, 5, 5, 3) < 0.5) {
      // under 4 clear a hanging light is at head height: stand it on a piece of furniture against a wall instead (never over a walking cell)
      const hasTop = (x, z) => items.some(it => it[0] === x && it[2] === z && it[1] === y + 2);
      const sol = items.filter(it => it[1] === y + 1 && !kept.has(key(it[0], it[2])) && BLOCKS[it[3]]?.solid !== false && !hasTop(it[0], it[2]) && it[3] !== B.campfire && !/chest|bed|cot|chair/.test(BLOCKS[it[3]]?.name || ''));
      if (sol.length) { const it = sol[Math.floor(H(sid, 6, 6, 3) * sol.length)]; items.push([it[0], y + 2, it[2], P.lantern]); }
    }
  };
  // a seat: a chair whose back is on side `back` (0 +x, 1 -x, 2 +z, 3 -z); the sitter faces the other way (plan marker 'seat')
  const OPP4 = [1, 0, 3, 2];
  const seatAt = (x, z, back) => { put(x, y + 1, z, B.chair_0 + back); units.push({ cells: [[x, z]] }); plan.mark(x, y + 1, z, { t: 'seat', dir: OPP4[back], kind: plan.kind }); };
  const inRoom = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  // a table with a candle or a lantern on it and chairs on up to n of its sides, each facing it
  const tableSet = (n) => {
    const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
    // (rooms with a purpose: anywhere off the walls, nearest the middle first, where a chair can stand by it)
    const spots = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
    if (o.clearWay) for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) spots.push([x - cx, z - cz]);
    for (const [ox, oz] of spots) {
      const tx = cx + ox, tz = cz + oz;
      if (o.clearWay && ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, c]) => free(tx + a, tz + c))) continue;
      if (!free(tx, tz) || tx <= x0 || tx >= x1 || tz <= z0 || tz >= z1) continue;
      put(tx, y + 1, tz, B.table ?? P.W.planks); if (o.clearWay) units.push({ cells: [[tx, tz]], rank: 0.5 });   // (rooms.js: the table is kept clear of, after the beds and the fire)
      const top = H(tx, 3, tz, sid) < 0.5 ? b('candle', 'torch') : (H(tx, 4, tz, sid) < 0.6 ? P.lantern : b('flower_pot', 0));
      if (top && h >= 3) items.push([tx, y + 2, tz, top]);
      const sides = [[1, 0, 0], [-1, 0, 1], [0, 1, 2], [0, -1, 3]]; rng.shuffle(sides);
      let k = 0; for (const [dx, dz, back] of sides) { if (k >= n) break; if (free(tx + dx, tz + dz) && inRoom(tx + dx, tz + dz)) { seatAt(tx + dx, tz + dz, back); k++; } }
      return true;
    }
    return false;
  };
  // a hearth in a wall: a fire in a stone surround with a hood over it; the cell in front stays clear to stand and warm at
  const hearth = (x, z, d) => {
    if (B.campfire === undefined || h < 3) return false;
    const fx = x + DX[d], fz = z + DZ[d];
    if (!free(fx, fz) || kept.has(key(fx, fz))) return false;
    const stone = b('stone_bricks', 'cobblestone');
    put(x, y + 1, z, B.campfire); items.push([x, y + 2, z, stone]);
    for (const [sx, sz] of d < 2 ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]) if (free(x + sx, z + sz)) put(x + sx, y + 1, z + sz, stone);
    used.add(key(fx, fz));
    units.push({ cells: [[x, z]], rank: 0, fire: true });
    plan.mark(x, y + 1, z, { t: 'hearth', dir: d, kind: plan.kind });
  };
  const longTable = (axisX) => {
    const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
    const a0 = (axisX ? x0 : z0) + 2, a1 = (axisX ? x1 : z1) - 2;
    for (let a = a0; a <= a1; a++) {
      const x = axisX ? a : cx, z = axisX ? cz : a;
      if (ruin && H(x, y, z, sid) < 0.12 * sev) continue;
      put(x, y + 1, z, P.W.planks);
      let top = TABLE_TOP()[Math.floor(H(x, 2, z, sid) * 5)]; if (ruin && top === b('flower_pot', 0)) top = B.withered_shrub ?? 0;   // no fresh flowers in an old house
      if (living && !top && H(x, 6, z, sid) < 0.6) top = [B.apple_pie_0, B.cooking_pot, B.melon, B.honey_block].filter(v => v !== undefined)[Math.floor(H(x, 7, z, sid) * 4) % 4] ?? 0;   // a meal laid out
      if (top) items.push([x, y + 2, z, top]);
      // benches both sides (stairs facing the table)
      for (const s of [-1, 1]) {
        const bx = axisX ? x : x + s, bz = axisX ? z + s : z;
        if (free(bx, bz) && (a - a0) % 4 !== 3) { const back = axisX ? (s < 0 ? 3 : 2) : (s < 0 ? 1 : 0); if (cozy) seatAt(bx, bz, back); else put(bx, y + 1, bz, stair(100, back)); }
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
      if (cozy) {   // the lived-in house: bed with its chest, hearth, table and chairs, shelves, a flower pot
        if (o.beds) {   // rooms.js: a bed for everyone who lives here, the fire, the table, then the work
          take(o.beds, (x, z, d) => bed(x, z, d)); take(1, (x, z, d) => hearth(x, z, d)); tableSet(Math.min(4, Math.max(2, o.beds))); take(1, (x, z) => chest(x, z, 'house'));
          if (o.work) take(1, (x, z) => put(x, y + 1, z, stId(o.work, x, z) || B.barrel));
        } else {
          take(1, (x, z, d) => bed(x, z, d)); if (W * D >= 30) take(1, (x, z, d) => bed(x, z, d));
          if (W >= 4 && D >= 3) take(1, (x, z, d) => hearth(x, z, d));
          if (o.work) take(1, (x, z) => put(x, y + 1, z, stId(o.work, x, z) || B.barrel));
          tableSet(W * D >= 30 ? 3 : 2);
        }
        take(1, (x, z) => chest(x, z, 'house'));
        take(1, (x, z) => put(x, y + 1, z, b('bookshelf')));
        take(rng.int(1, 2), (x, z) => put(x, y + 1, z, rng.pick([b('barrel'), st('crafting_table', x, z), b('flower_pot', 0), b('bookshelf')])));
        light(); break;
      }
      take(1, (x, z, d) => bed(x, z, d));
      if (o.work) take(1, (x, z) => put(x, y + 1, z, stId(o.work, x, z) || B.barrel));
      { const pick = rng.pick(['smoke_oven', 'kiln', 'campfire_out']); take(1, (x, z) => put(x, y + 1, z, pick === 'campfire_out' ? b('campfire_out', 'kiln') : st(pick, x, z))); }
      take(1, (x, z) => chest(x, z, 'house'));
      take(rng.int(1, 3), (x, z) => put(x, y + 1, z, rng.pick([b('barrel'), st('crafting_table', x, z), b('straw_bale'), b('bookshelf'), b('flower_pot', 0)])));
      const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
      if (free(cx, cz) && W >= 3 && D >= 3) { put(cx, y + 1, cz, P.W.planks); items.push([cx, y + 2, cz, b('candle', 'torch')]); if (free(cx + 1, cz)) put(cx + 1, y + 1, cz, stair(100, 1)); }
      light(); break;
    }
    case 'bedroom': if (cozy) { take(o.beds ?? Math.min(3, Math.max(1, (W * D) >> 4)), (x, z, d) => bed(x, z, d)); take(1, (x, z) => chest(x, z, 'bedroom')); take(1, (x, z) => put(x, y + 1, z, b('bookshelf'))); if (W >= 4 && D >= 4) tableSet(1); light(); break; }
      take(Math.min(3, Math.max(1, (W * D) >> 4)), (x, z, d) => bed(x, z, d)); take(1, (x, z) => chest(x, z, 'bedroom')); take(1, (x, z) => put(x, y + 1, z, b('bookshelf'))); take(1, (x, z) => { put(x, y + 1, z, P.W.planks); items.push([x, y + 2, z, b('candle', 'torch')]); }); light(); break;
    case 'kitchen': if (o.hearth && cozy) { take(1, (x, z, d) => hearth(x, z, d)); tableSet(Math.min(4, Math.max(2, o.seats ?? 2))); } if (o.hearth && o.work) take(1, (x, z) => put(x, y + 1, z, stId(o.work, x, z) || B.barrel));   // rooms.js: the hearth room's fire, the trade's bench by it
    { const k2 = [rng.pick(['smoke_oven', 'kiln']), rng.pick(['smoke_oven', 'kiln'])]; let ki = 0; take(2, (x, z) => put(x, y + 1, z, st(k2[ki++ & 1], x, z))); } take(rng.int(2, 4), (x, z) => put(x, y + 1, z, b('barrel'))); take(1, (x, z) => chest(x, z, 'kitchen')); take(1, (x, z) => put(x, y + 1, z, b('campfire', 'kiln'))); if (o.hearth && cozy) { /* its table is laid */ } else if (W >= 5 && D >= 5) longTable(ax); else if (cozy && W >= 3 && D >= 3) tableSet(2); light(); break;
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
    // rooms.js: a pantry (shelves of provisions, barrels, a sack of grain), a washroom (a basin of water, a tub, a towel
    // rail), a shrine (a stone with candles and flowers, a lectern)
    case 'pantry': take(1, (x, z) => put(x, y + 1, z, b('barrel'))); take(1, (x, z) => put(x, y + 1, z, b('straw_bale'))); if (W * D > 8) take(1, (x, z) => put(x, y + 1, z, b('barrel'))); light(); break;
    case 'wash': take(1, (x, z) => put(x, y + 1, z, b('cauldron', 'barrel'))); take(1, (x, z) => put(x, y + 1, z, b('water_trough', 'barrel'))); take(1, (x, z) => put(x, y + 1, z, P.W.fence)); light(); break;
    case 'shrine': take(1, (x, z) => { put(x, y + 1, z, P.trim(x, y + 1, z)); items.push([x, y + 2, z, b('candle', 'torch')]); }); take(1, (x, z) => put(x, y + 1, z, b('flower_pot', 0))); if (W * D > 6) take(1, (x, z) => put(x, y + 1, z, st('lectern', x, z) || b('bookshelf'))); light(); break;
    case 'storeroom': take(1, (x, z) => chest(x, z, 'store')); take(1, (x, z) => put(x, y + 1, z, b('barrel')));   // rooms.js: a farm's store (and on, as a store)
    // falls through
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
  if (o.clearWay) scene();
  // a pantry shelf in kitchens, cellars and stores: the provisions in baskets and crates (structures.js pantryLoot)
  if (B.pantry_shelf !== undefined && /kitchen|cellar|store|pantry/.test(type) && !looted(77)) take(1, (x, z) => { put(x, y + 1, z, B.pantry_shelf); plan.mark(x, y + 1, z, { t: 'chest', table: 'pantry', kind: plan.kind }); });
  // a lived-in room is cozy (Leif: "carpets and cozy fireplaces and ovens cooking with food"): a patterned rug, a
  // lit oven with food cooking (its slots: structures.js stateAt), a pot on the table, hangings on the walls, a pet
  const extra = [];
  if (living && !o.noCozy) {
    if (/cottage|house|kitchen|hall|great_hall|workshop/.test(type) && B.smoke_oven_lit !== undefined) take(1, (x, z) => {
      put(x, y + 1, z, B.smoke_oven_lit);
      const food = [B.raw_meat, B.raw_beef, B.potato, B.raw_chicken].filter(v => v !== undefined), fuel = [B.charcoal, B.coal, P.W.log].filter(v => v !== undefined);
      plan.mark(x, y + 1, z, { t: 'state', type: 'kiln', slots: [{ id: food[Math.floor(H(x, 1, z, sid) * food.length)], n: 1 + Math.floor(H(x, 2, z, sid) * 3) }, { id: fuel[0], n: 2 + Math.floor(H(x, 3, z, sid) * 4) }, B.cooked_meat !== undefined ? { id: B.cooked_meat, n: 1 + Math.floor(H(x, 4, z, sid) * 2) } : null] });
    });
    if (/cottage|house|kitchen|hall/.test(type) && B.cooking_pot !== undefined) take(1, (x, z) => { put(x, y + 1, z, P.W.planks); items.push([x, y + 2, z, B.cooking_pot]); });
    // a rug lies on any cell with no piece of furniture and no stair (the cell before a hearth and the aisles by a stair run are walked on)
    const occ = new Set(items.filter(it => it[1] === y + 1).map(it => key(it[0], it[2]))), stairCells = new Set((room.keep || []).map(([a, c]) => key(a, c)));
    const rugOk = (x, z) => !occ.has(key(x, z)) && !stairCells.has(key(x, z)) && !(room.doors || []).some(([a, c]) => a === x && c === z);
    const CARPETS = ['red', 'blue', 'green', 'yellow', 'brown', 'cyan', 'purple', 'orange', 'light_blue', 'magenta'].map(c => B[c + '_carpet']).filter(v => v !== undefined);
    if (CARPETS.length && W >= 3 && D >= 3 && type !== 'smithy' && type !== 'store' && type !== 'storeroom' && type !== 'stable' && type !== 'cell') {
      const c1 = CARPETS[Math.floor(H(sid, 21, 1, 3) * CARPETS.length)], c2 = CARPETS[Math.floor(H(sid, 22, 1, 3) * CARPETS.length)];
      const rx0 = x0 + 1, rx1 = x1 - 1, rz0 = z0 + 1, rz1 = z1 - 1;
      for (let x = rx0; x <= rx1; x++) for (let z = rz0; z <= rz1; z++) if (rugOk(x, z)) { const border = x === rx0 || x === rx1 || z === rz0 || z === rz1; extra.push([x, y + 1, z, border ? c1 : ((x + z) % 3 === 0 ? c1 : c2)]); }
    }
    // painted urns in rich rooms, with something worth keeping in them (structures.js stateAt slots)
    if (B.painted_urn !== undefined && ((o.rich ?? 0) > 0.65 || /throne|treasury|great_hall|library/.test(type))) take(1 + (W * D > 40 ? 1 : 0), (x, z) => { put(x, y + 1, z, B.painted_urn); const g2 = [B.gold_ingot, B.old_coin, B.azurite, B.honey_bottle].filter(v => v !== undefined); plan.mark(x, y + 1, z, { t: 'state', type: 'urn', slots: [{ id: g2[Math.floor(H(x, 9, z, sid) * g2.length)], n: 1 + Math.floor(H(x, 10, z, sid) * 6) }] }); });
    // a kitchen: herbs drying from the beams along one wall, a counter of slabs with a barrel and the pot
    if (type === 'kitchen' && h >= 3) { let k = 0; for (const [x, z] of edge) { if (k >= 4) break; extra.push([x, y + h - 1, z, k & 1 ? (B.oak_leaves ?? P.W.fence) : (B.straw_bale ?? P.W.fence)]); k++; } take(2, (x, z) => put(x, y + 1, z, H(x, 5, z, sid) < 0.5 ? P.W.slab : B.barrel)); }
    // hangings: the house's colours on a wall or two, above the furniture
    if (h >= 4) { let k = 0; for (const [x, z, d] of edge) { if (k >= 2) break; if (H(x, 7, z, sid) > 0.25) continue; extra.push([x, y + 3, z, B[(d < 2 ? 'banner_' + (P.bannerName || 'crimson') + '_z' : 'banner_' + (P.bannerName || 'crimson') + '_x')] ?? P.wool]); k++; } }
    // paintings (Leif 2026-11-28: "paintings and decoration inside structures"): one or two framed pictures on the walls, hung
    // above head height where the room is tall enough, else over the furniture; the motif by the room (a king in halls)
    if (B.painting_vale_x !== undefined && h >= 3) { const motifs = /hall|throne|great_hall|library/.test(type) ? ['king', 'hunt', 'ship', 'vale'] : ['vale', 'ship', 'hunt', 'vale']; let k = 0; for (const [x, z, d] of edge) { if (k >= (W * D > 30 ? 2 : 1)) break; if (H(x, 33, z, sid) > 0.3) continue; const m = motifs[Math.floor(H(x, 34, z, sid) * motifs.length)], id = B['painting_' + m + (d < 2 ? '_z' : '_x')]; if (id === undefined) continue; extra.push([x, y + (h >= 4 ? 3 : 2), z, id]); k++; } }
    if (/cottage|house|bedroom|hall/.test(type) && H(sid, 31, 2, 5) < 0.4) plan.mark((x0 + x1) >> 1, y + 1, (z0 + z1) >> 1, { t: 'spawn', mob: H(sid, 32, 2, 5) < 0.5 ? 'cat' : 'dog', pet: true, n: 1, passive: true });   // a pet (the folk system spawns it)
  }
  // the story's marks: bones, webs, debris
  if (ruin) {
    if (flags.bones && H(sid, 11, 1, 3) < flags.bones * sev) take(1 + (sev > 0.8 ? 1 : 0), (x, z) => put(x, y + 1, z, b('bone_pile', 'bone_block')));
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) if (H(x, ceil, z, sid) < 0.25 + sev * 0.3) extra.push([x, ceil - 1, z, b('silk_web', 0)]);
    if (flags.overgrow) for (let k = 0; k < 3; k++) { const x = x0 + Math.floor(H(sid, k, 7, 1) * W), z = z0 + Math.floor(H(sid, k, 8, 1) * D); if (free(x, z)) extra.push([x, y + 1, z, H(sid, k, 9, 1) < 0.5 ? b('tall_grass', 0) : b('oak_leaves', 0)]); }
  }
  // the walking-path rule: from the doors (and the stair run), every bed, seat, chest and hearth has a free cell beside it
  // that a walker reaches; what cannot be reached is dropped (last placed first), with its marker
  const solidAt = (blk) => { const d = BLOCKS[blk]; return !!d && d.solid !== false && !/carpet/.test(d.name || ''); };
  // door rings and stair runs stay clear of anything solid at walking height, whatever put it there (herbs, hangings, a hood)
  for (const arr of [items, extra]) for (let i = arr.length - 1; i >= 0; i--) { const it = arr[i]; if (it[1] > y && kept.has(key(it[0], it[2])) && (it[1] <= y + 2 ? solidAt(it[3]) : true)) arr.splice(i, 1); }   // any height: a painting over the ladder breaks the ladder
  const walkRule = () => { for (const u of units) u.tried = false; if (units.length && (room.doors?.length || room.keep?.length)) {
    const blockedSet = () => { const s = new Set(); for (const arr of [items, extra]) for (const [x, yy, z, blk] of arr) if ((yy === y + 1 || yy === y + 2) && solidAt(blk)) s.add(key(x, z)); return s; };
    for (let pass = 0; pass < (o.clearWay ? 14 : 8); pass++) {
      const blocked = blockedSet(), seen = new Set(), q = [];
      const start = (x, z) => { const k = key(x, z); if (inRoom(x, z) && !blocked.has(k) && !seen.has(k)) { seen.add(k); q.push([x, z]); } };
      const d0 = (room.doors || [])[0] || (room.keep || [])[0];
      if (!d0) break;
      start(d0[0], d0[1]); for (let i = 0; i < 4; i++) start(d0[0] + DX[i], d0[1] + DZ[i]);
      for (let qi = 0; qi < q.length; qi++) { const [x, z] = q[qi]; for (let i = 0; i < 4; i++) start(x + DX[i], z + DZ[i]); }
      if (!q.length) break;
      // every other door cell and stair cell must be reached from the first door: else clear the furniture on the shortest way to it
      const need = [...(room.doors || []).slice(1), ...(room.keep || [])].filter(([x, z]) => inRoom(x, z) && !seen.has(key(x, z)));
      // the shortest way over every room cell from the reached ones (a free cell costs 0, a furnished one 1, under a kept unit
      // `uc`) to a goal cell; returns the last cell or null
      const prev = new Map();
      const wayTo = (goal, own, uc) => {
        const dist = new Map(), bk = [[...seen]]; for (const k of seen) dist.set(k, 0);
        const unitAt = new Set(); if (uc > 1) for (const u of units) if (!u.dead) for (const [ux, uz] of u.cells) unitAt.add(key(ux, uz));
        for (let w = 0; w < bk.length && w < 400; w++) for (let ci = 0; ci < (bk[w] || []).length; ci++) {
          const k = bk[w][ci]; if (dist.get(k) !== w) continue;
          const [x, z] = k.split(',').map(Number);
          for (let i = 0; i < 4; i++) {
            const nx = x + DX[i], nz = z + DZ[i], nk = key(nx, nz);
            if (!inRoom(nx, nz) || (own && own.has(nk))) continue;
            const nd = w + (blocked.has(nk) ? (unitAt.has(nk) ? uc : 1) : 0);
            if (dist.has(nk) && dist.get(nk) <= nd) continue;
            dist.set(nk, nd); prev.set(nk, k);
            if (goal(nx, nz)) return nk;
            (bk[nd] || (bk[nd] = [])).push(nk);
          }
        }
        return null;
      };
      const clearWay = (found, why) => {
        for (let k = found; k && !seen.has(k); k = prev.get(k)) {
          const [x, z] = k.split(',').map(Number);
          const cells = [[x, z]];
          for (const u of units) if (!u.dead && u.cells.some(([ux, uz]) => ux === x && uz === z)) { u.dead = true; cells.push(...u.cells); }   // a bed goes whole
          for (const [cx, cz] of cells) {
            for (const arr of [items, extra]) for (let i = arr.length - 1; i >= 0; i--) if (arr[i][0] === cx && arr[i][2] === cz && (arr[i][1] === y + 1 || arr[i][1] === y + 2)) arr.splice(i, 1);
            plan.markers.delete(cx + ',' + (y + 1) + ',' + cz);
          }
        }
      };
      if (need.length && o.clearWay) {
        const firm = new Set(units.filter(u => !u.dead && (u.rank ?? 1) < 1).flatMap(u => u.cells.map(([a, c]) => key(a, c))));   // never through a bed, the fire or the table
        const [tx, tz] = need[0]; let found = wayTo((x, z) => x === tx && z === tz, firm, 6);
        if (!found) found = wayTo((x, z) => x === tx && z === tz, null, 1);
        if (found) { clearWay(found, 'door'); continue; }
      }
      // (as it always was: worlds made before keep their rooms)
      if (need.length && !o.clearWay) {
        const [tx, tz] = need[0], dist = new Map(), prev = new Map(), dq = [];
        for (const k of seen) { dist.set(k, 0); dq.push(k); }
        // 0-1 BFS over every room cell: a free cell costs 0, a furnished one 1
        let cur = dq, w = 0, found = null;
        while (cur.length && !found && w < 200) {
          const nxt = [];
          for (let ci = 0; ci < cur.length && !found; ci++) {
            const k = cur[ci]; if (dist.get(k) !== w) continue;
            const [x, z] = k.split(',').map(Number);
            for (let i = 0; i < 4; i++) {
              const nx = x + DX[i], nz = z + DZ[i], nk = key(nx, nz);
              if (!inRoom(nx, nz)) continue;
              const c = blocked.has(nk) ? 1 : 0, nd = w + c;
              if (dist.has(nk) && dist.get(nk) <= nd) continue;
              dist.set(nk, nd); prev.set(nk, k);
              if (nx === tx && nz === tz) { found = nk; break; }
              (c ? nxt : cur).push(nk);
            }
          }
          cur = nxt; w++;
        }
        if (found) {
          for (let k = found; k && !seen.has(k); k = prev.get(k)) {
            const [x, z] = k.split(',').map(Number);
            const cells = [[x, z]];
            for (const u of units) if (!u.dead && u.cells.some(([ux, uz]) => ux === x && uz === z)) { u.dead = true; cells.push(...u.cells); }   // a bed goes whole
            for (const [cx, cz] of cells) {
              for (const arr of [items, extra]) for (let i = arr.length - 1; i >= 0; i--) if (arr[i][0] === cx && arr[i][2] === cz && (arr[i][1] === y + 1 || arr[i][1] === y + 2)) arr.splice(i, 1);
              plan.markers.delete(cx + ',' + (y + 1) + ',' + cz);
            }
          }
          continue;
        }
      }
      // (rooms with a purpose, rooms.js) a bed or a hearth no one can reach: clear the furniture on the way to it (a chair, a
      // barrel; another bed only where nothing else will do) rather than drop the thing the room is for
      if (o.clearWay) {
        const reachedU = u => u.cells.some(([x, z]) => seen.has(key(x, z)) || DX.some((_, k) => seen.has(key(x + DX[k], z + DZ[k]))));
        const u = units.filter(q => !q.dead && !q.tried && !reachedU(q)).sort((a, b) => (a.rank ?? 1) - (b.rank ?? 1))[0];
        if (u) {
          u.tried = true;
          const own = new Set(u.cells.map(([x, z]) => key(x, z)));
          const rk = q => q.rank ?? 1, ui = units.indexOf(u);
          units.forEach((q, i) => { if (q !== u && !q.dead && (rk(q) < rk(u) || (rk(q) === rk(u) && (rk(u) === 0 || i < ui)))) for (const [x, z] of q.cells) own.add(key(x, z)); });   // never through what the room is for more (beds and the hearth, then the first placed)
          const found = wayTo((x, z) => !own.has(key(x, z)) && u.cells.some(([ux, uz]) => Math.abs(ux - x) + Math.abs(uz - z) === 1), own, 6);
          if (found) { clearWay(found, 'unit'); continue; }
        }
      }
      let bad = -1;
      for (let i = units.length - 1; i >= 0 && bad < 0; i--) {
        const u = units[i]; if (u.dead) continue;
        if (!u.cells.some(([x, z]) => seen.has(key(x, z)) || DX.some((_, k) => seen.has(key(x + DX[k], z + DZ[k]))))) bad = i;
      }
      if (bad < 0) break;
      const u = units[bad]; u.dead = true;
      for (const [x, z] of u.cells) {
        for (const arr of [items, extra]) for (let i = arr.length - 1; i >= 0; i--) if (arr[i][0] === x && arr[i][2] === z && (arr[i][1] === y + 1 || arr[i][1] === y + 2)) arr.splice(i, 1);
        plan.markers.delete(x + ',' + (y + 1) + ',' + z);
      }
    }
  } };
  walkRule();
  // (rooms with a purpose) a bed for everyone: a bed the rule had to drop is laid again where there is room, and walked again
  // (what was cleared away is free again: the cells under live furniture and the kept ones stay taken)
  const refree = () => { used.clear(); for (const k of kept) used.add(k); for (const it of items) if (it[1] === y + 1) used.add(key(it[0], it[2])); for (const u of units) if (!u.dead) for (const [a, c] of u.cells) used.add(key(a, c)); };
  if (o.clearWay && o.beds) { const live = units.filter(u => u.rank === 0 && u.cells.length === 2 && !u.dead).length; if (live < o.beds) { refree(); take(o.beds - live, (x, z, d) => bed(x, z, d)); walkRule(); } }
  // (rooms with a purpose) the table the household eats at: laid again where there is room if the way to a bed took it
  if (o.clearWay && o.fire && cozy && !units.some(u => u.rank === 0.5 && !u.dead)) { refree(); if (tableSet(2)) walkRule(); }
  // (rooms with a purpose) the room the household cooks and warms in has its fire: where the walls are taken, a piece of loose
  // furniture (a barrel, a shelf) makes way for the hearth
  if (o.clearWay && o.fire && !units.some(u => u.fire && !u.dead) && !items.some(it => it[3] === B.smoke_oven_lit || it[3] === B.campfire)) {
    const uc = new Set(units.filter(u => !u.dead && (u.rank ?? 1) < 1).flatMap(u => u.cells.map(([a, c]) => key(a, c))));
    for (const [x, z, d] of edge) {
      const fx = x + DX[d], fz = z + DZ[d];
      if (kept.has(key(x, z)) || uc.has(key(x, z)) || kept.has(key(fx, fz)) || uc.has(key(fx, fz)) || !inRoom(fx, fz)) continue;
      for (const u of units) if (!u.dead && u.cells.some(([a, c]) => (a === x && c === z) || (a === fx && c === fz))) u.dead = true;   // a chest or a chair makes way
      for (const [cx, cz] of [[x, z], [fx, fz]]) { for (const arr of [items, extra]) for (let i = arr.length - 1; i >= 0; i--) if (arr[i][0] === cx && arr[i][2] === cz && arr[i][1] > y && arr[i][1] <= y + 2) arr.splice(i, 1); used.delete(key(cx, cz)); plan.markers.delete(cx + ',' + (y + 1) + ',' + cz); }
      if (h < 3 && B.smoke_oven_lit !== undefined) { put(x, y + 1, z, B.smoke_oven_lit); units.push({ cells: [[x, z]], rank: 0, fire: true }); break; }   // under a low ceiling: a lit oven, not an open fire
      if (hearth(x, z, d) !== false) break;
    }
    walkRule();
  }
  // (rooms with a purpose) the room the household lives in has somewhere to keep things: loose furniture makes way for a chest
  if (o.clearWay && o.fire && cozy && ![...items, ...extra].some(it => /chest|barrel|pantry_shelf/.test(BLOCKS[it[3]]?.name || ''))) {
    const firm = new Set(units.filter(u => !u.dead && (u.rank ?? 1) < 1).flatMap(u => u.cells.map(([a, c]) => key(a, c))));
    for (const [x, z] of edge) {
      if (kept.has(key(x, z)) || firm.has(key(x, z))) continue;
      for (const u of units) if (!u.dead && u.cells.some(([a, c]) => a === x && c === z)) u.dead = true;
      for (const arr of [items, extra]) for (let i = arr.length - 1; i >= 0; i--) if (arr[i][0] === x && arr[i][2] === z && arr[i][1] > y && arr[i][1] <= y + 2) arr.splice(i, 1);
      plan.markers.delete(x + ',' + (y + 1) + ',' + z); used.delete(key(x, z));
      chest(x, z, 'house'); break;
    }
    walkRule();
  }
  // (rooms with a purpose) every room has a light: where none is left on the furniture, a lantern hung under the ceiling
  if (o.clearWay && h >= 3 && ![...items, ...extra].some(it => /lantern|candle|chandelier|torch|bulb/.test(BLOCKS[it[3]]?.name || ''))) { const lc = lightCell(); if (lc) items.push([lc[0], y + h, lc[1], P.lantern]); }
  const all = items.concat(extra), bedsLive = units.filter(u => u.rank === 0 && u.cells.length === 2 && !u.dead).length;
  if (!all.length) return bedsLive;
  let mx0 = 1e9, my0 = 1e9, mz0 = 1e9, mx1 = -1e9, my1 = -1e9, mz1 = -1e9;
  for (const [x, yy, z] of all) { mx0 = Math.min(mx0, x); mx1 = Math.max(mx1, x); my0 = Math.min(my0, yy); my1 = Math.max(my1, yy); mz0 = Math.min(mz0, z); mz1 = Math.max(mz1, z); }
  plan.op(mx0, my0, mz0, mx1, my1, mz1, c => { for (const [x, yy, z, blk] of all) if (blk !== SKIP) c.set(x, yy, z, blk); });
  return bedsLive;   // (the beds laid, for rooms.js: who lives here is who has a bed)
}
