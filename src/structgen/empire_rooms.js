// Empire seat rooms: the dark furnishing of a living evil seat. Every room is one op over its floor box, a
// short list of [x, y, z, block] puts painted in order (so a section cut equals a full build). The dark side
// is built in, not painted on: skulls, bone, soul anchors, spawner cages, black banners and set flasks of the
// Elixir of Death are the blocks src/magic/emanation.js reads as the strongest dark, so a seat's field is
// strongly dark in its throne room, summoning circle, ossuary and cells (tested in test/empires.test.mjs).
import { BY_NAME as B, BED, BED_DIRS } from '../blocks.js';
import { H } from './core.js';
import { furnish } from './interior.js';
import { station } from './teach.js';

const b = (n, f) => B[n] ?? (typeof f === 'string' ? B[f] : f) ?? B.cobblestone;
export const DARK = () => ({
  skull: b('ash_skull', 'bone_pile'), bones: b('bone_pile', 'ancient_bone_block'), boneBlock: b('ancient_bone_block', 'bone_pile'),
  soul: b('soul_anchor_4', 'soul_anchor'), soulDim: b('soul_anchor', 'obsidian'), cage: b('spawner_cage', 'iron_bars'), flask: b('set_elixir_death', 'candle'),
  candle: b('candle', 'torch'), chain: b('iron_chain', 'oak_fence'), bars: b('iron_bars', 'oak_fence'), chandelier: b('chandelier', 'old_lantern'),
  altar: b('altar_stone', 'obsidian'), obsidian: b('obsidian'), blight: b('blighted_soil', 'dirt'), wgrass: b('withered_grass', 'grass'), shrub: b('withered_shrub', 'dead_bush'),
  rack: b('weapon_rack', 'oak_fence'), shelf: b('bookshelf'), lectern: b('lectern', 'reading_stand'), web: b('silk_web', 0), rift: b('rift_frame', 'obsidian'),
  void: b('void_crystal', 'obsidian'), tiles: b('black_glazed_tiles', 'polished_gloomrock'), carpetB: b('black_carpet', 'black_wool'), carpetR: b('red_carpet', 'red_wool'),
  carpetP: b('purple_carpet', 'purple_wool'), barrel: b('barrel', 'oak_planks'), banner: (axisX, n = 'sable') => B['banner_' + n + (axisX ? '_x' : '_z')] ?? b('black_wool'),
  flasks: ['set_elixir_death', 'set_elixir_death', 'set_elixir_lore', 'set_elixir_iron', 'set_elixir_embers'].map(n => B[n]).filter(v => v !== undefined),
});

// room: { x0, z0, x1, z1 (interior), y (floor block), h (clear height), doors: [[x, z]], back (dir 0..3 of the far wall), axisX, type }
// returns the item list painted by one op (and records garrison posts and the seat's special places on plan.empire)
export function decorate(plan, P, rng, room, story, E) {
  const D = DARK(), { x0, z0, x1, z1, y } = room, h = room.h || 4, sid = (plan.id * 13 + x0 * 7 + z0 * 31) | 0;
  if (x1 - x0 < 1 || z1 - z0 < 1) return;
  const items = [], used = new Set(), key = (x, z) => x + ',' + z;
  for (const [dx, dz] of room.doors || []) for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) used.add(key(dx + a, dz + c));
  const free = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && !used.has(key(x, z));
  const put = (x, yy, z, blk, claim = true) => { if (blk === undefined || blk === null) return; items.push([x, yy, z, blk]); if (claim && yy <= y + 2) used.add(key(x, z)); };
  const chest = (x, z, table) => { put(x, y + 1, z, B.chest); plan.mark(x, y + 1, z, { t: 'chest', table, kind: plan.kind, rotten: false }); };
  const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1, W = x1 - x0 + 1, Dd = z1 - z0 + 1, ax = W >= Dd;
  const back = room.back ?? (ax ? 0 : 2), [bx, bz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][back];
  // the far wall row and the inward direction from it
  const farX = bx > 0 ? x1 : bx < 0 ? x0 : null, farZ = bz > 0 ? z1 : bz < 0 ? z0 : null;
  const along = (bx !== 0);   // the room's depth runs along x
  const corners = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]];
  // wall-adjacent cells with the dir pointing into the room
  const edge = [];
  for (let x = x0; x <= x1; x++) { edge.push([x, z0, 2]); edge.push([x, z1, 3]); }
  for (let z = z0 + 1; z < z1; z++) { edge.push([x0, z, 0]); edge.push([x1, z, 1]); }
  // black banners high on the walls, every 4 (they hang over whatever stands below)
  const banners = (n = 'sable', every = 4, yy = y + Math.min(h - 1, 3)) => {
    for (const [x, z, d] of edge) {
      const onX = d === 2 || d === 3, s = onX ? x : z;
      if (((s + sid) % every + every) % every) continue;
      if (corners.some(([a, c]) => a === x && c === z)) continue;
      items.push([x, yy, z, D.banner(onX, n)]); if (h >= 5) items.push([x, yy + 1, z, D.banner(onX, n)]);
    }
    // mounted skulls between the banners (half way along each bay)
    for (const [x, z, d] of edge) { const onX = d === 2 || d === 3, s = onX ? x : z; if (((s + sid + (every >> 1)) % every + every) % every) continue; if (!corners.some(([a, c]) => a === x && c === z)) items.push([x, yy, z, D.skull]); }
  };
  const ceilingLight = () => { if (h >= 5) { items.push([cx, y + h - 1, cz, D.chain]); items.push([cx, y + h - 2, cz, D.chandelier]); } else items.push([cx, y + h - 1, cz, D.chandelier]); };
  const skullCorners = () => { for (const [x, z] of corners) if (free(x, z)) { put(x, y + 1, z, D.boneBlock); put(x, y + 2, z, D.skull, false); } };
  const post = (tag) => (plan.empire.posts.push({ x: cx, y: y + 1, z: cz, tag, room: room.type }));
  const T = room.type;
  switch (T) {
    case 'throne': {
      // a dais against the far wall: three rows of polished stone, a step down, the throne, soul fires and skulls
      const span = along ? Dd : W, mid = along ? cz : cx;
      for (let dd = 0; dd < 3; dd++) for (let q = -(span >> 1) + 1; q <= (span >> 1) - 1; q++) {
        const x = along ? farX - bx * dd : mid + q, z = along ? mid + q : farZ - bz * dd;
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        put(x, y + 1, z, dd === 2 ? P.S.slab : P.trim(x, y + 1, z));
      }
      const tx = along ? farX - bx : cx, tz = along ? cz : farZ - bz, inDir = [1, 0, 3, 2][back];
      put(tx, y + 2, tz, (P.S.stair ?? 108) + back, false); void inDir;
      const sideA = along ? [[tx, tz - 1], [tx, tz + 1]] : [[tx - 1, tz], [tx + 1, tz]];
      for (const [sx, sz] of sideA) { put(sx, y + 2, sz, P.S.wall, false); put(sx, y + 3, sz, D.skull, false); }
      const wx = along ? farX : cx, wz = along ? cz : farZ;
      put(wx, y + 2, wz, D.obsidian, false); put(wx, y + 3, wz, D.banner(!along)); put(wx, y + 4, wz, D.banner(!along)); put(wx, y + 5, wz, D.skull, false);
      // soul fires at the dais corners, skulls on them
      for (const s of [-1, 1]) {
        const q = (span >> 1) - 1, x = along ? farX - bx * 2 : cx + s * q, z = along ? cz + s * q : farZ - bz * 2;
        if (x >= x0 && x <= x1 && z >= z0 && z <= z1) { put(x, y + 2, z, D.soul, false); put(x, y + 3, z, D.skull, false); }
      }
      // pillars down both sides with black banners between, a carpet runner to the dais
      const depth = along ? W : Dd;
      for (let k = 2; k < depth - 3; k += 4) for (const s of [-1, 1]) {
        const q = (span >> 1) - 1, x = along ? farX - bx * k : cx + s * q, z = along ? cz + s * q : farZ - bz * k;
        if (!free(x, z) || q < 2) continue;
        for (let yy = y + 1; yy < y + h; yy++) put(x, yy, z, (yy - y) % 3 === 2 ? D.skull : D.boneBlock, yy === y + 1);
        if (h >= 6) put(x, y + h - 1, z, D.chain, false);
      }
      for (let k = 3; k < depth; k++) { const x = along ? farX - bx * k : cx, z = along ? cz : farZ - bz * k; if (x >= x0 && x <= x1 && z >= z0 && z <= z1) put(x, y + 1, z, H(x, 1, z, sid) < 0.5 ? D.carpetB : D.carpetR, false); }
      // a cage under a grate in the middle of the floor: the throne room breeds its own guard
      { const mx = along ? (x0 + x1 + bx) >> 1 : cx, mz = along ? cz : (z0 + z1 + bz) >> 1; items.push([mx, y, mz, D.cage]); plan.mark(mx, y, mz, { t: 'cage', mob: 'cleaver' }); }
      // the relic behind the throne
      const rx = along ? farX : cx + 1, rz = along ? cz + 1 : farZ;
      { items.push([rx, y + 2, rz, B.chest]); plan.mark(rx, y + 2, rz, { t: 'chest', table: 'empire_relic', kind: plan.kind, rotten: false }); }
      plan.empire.throne = [tx, y + 2, tz];
      banners('sable', 3); ceilingLight(); post('ruler');
      break;
    }
    case 'war_room': {
      // a long war table with the armies marked in banners, candles and a flask; lecterns at the ends; racks
      const a0 = (ax ? x0 : z0) + 2, a1 = (ax ? x1 : z1) - 2;
      for (let a = a0; a <= a1; a++) for (const s of [0, 1]) {
        const x = ax ? a : cx + s - (W > 4 ? 0 : 0), z = ax ? cz + s : a;
        if (x > x1 || z > z1) continue;
        put(x, y + 1, z, P.W.planks);
        const hsh = H(x, 3, z, sid), top = hsh < 0.18 ? D.banner(ax, 'crimson') : hsh < 0.3 ? D.banner(ax, 'azure') : hsh < 0.42 ? D.banner(ax, 'gold') : hsh < 0.55 ? D.banner(ax, 'sable') : hsh < 0.7 ? D.candle : hsh < 0.76 ? (D.flasks[0] ?? D.candle) : 0;
        if (top) items.push([x, y + 2, z, top]);
      }
      for (const a of [a0 - 1, a1 + 1]) { const x = ax ? a : cx, z = ax ? cz : a; if (free(x, z)) put(x, y + 1, z, D.lectern); }
      let n = 0; for (const [x, z] of edge) { if (n > 5) break; if (!free(x, z) || H(x, 7, z, sid) > 0.35) continue; put(x, y + 1, z, D.rack); n++; }
      for (const [x, z] of edge) if (free(x, z) && H(x, 8, z, sid) < 0.2) { chest(x, z, 'war_room'); break; }
      plan.empire.war = [cx, y + 1, cz]; plan.mark(cx, y + 2, cz, { t: 'lore', kind: 'empire_war' });
      banners('sable', 4); ceilingLight(); skullCorners(); post('captain');
      break;
    }
    case 'forbidden_library': {
      // shelves on every wall to the ceiling, skulls and candles on the shelves, a lectern ring, the Elixir set out
      for (const [x, z] of edge) { if (!free(x, z) || H(x, 4, z, sid) < 0.12) continue; for (let yy = y + 1; yy < y + Math.min(h, 4); yy++) put(x, yy, z, D.shelf, yy === y + 1); if (H(x, 5, z, sid) < 0.25) items.push([x, y + Math.min(h, 4), z, H(x, 6, z, sid) < 0.5 ? D.skull : D.candle]); }
      const st = station(plan, 'arcane_table', cx, y + 1, cz, { living: true }) ?? D.lectern;
      put(cx, y + 1, cz, st);
      for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) if (free(cx + dx, cz + dz)) put(cx + dx, y + 1, cz + dz, H(cx + dx, 2, cz + dz, sid) < 0.5 ? D.lectern : D.flask);
      for (const [dx, dz] of [[2, 2], [-2, -2], [2, -2], [-2, 2]]) if (free(cx + dx, cz + dz)) put(cx + dx, y + 1, cz + dz, D.soul);
      for (const [x, z] of edge) if (free(x, z)) { chest(x, z, 'forbidden_library'); break; }
      plan.mark(cx + 1, y + 1, cz, { t: 'lore', kind: 'empire' });
      ceilingLight(); post('mage');
      break;
    }
    case 'summoning': {
      // an indoor circle (the ritual hall): a ring of soul anchors with skulls, blight inside, a cage on the altar
      const r = Math.max(2, Math.min(W, Dd) / 2 - 1.5);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const d = Math.hypot(x - cx, z - cz);
        if (Math.abs(d - r) < 0.55) items.push([x, y, z, P.trim(x, y, z)]);
        else if (d < r - 0.5) items.push([x, y, z, (H(x, 0, z, sid) < 0.5 ? D.tiles : D.blight)]);
      }
      for (let k = 0; k < 8; k++) { const a = k / 8 * 6.2832, x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r); if (x < x0 || x > x1 || z < z0 || z > z1) continue; put(x, y + 1, z, k & 1 ? D.boneBlock : D.soul); put(x, y + 2, z, D.skull, false); }
      put(cx, y + 1, cz, D.altar); put(cx, y + 2, cz, D.cage, false);
      plan.mark(cx, y + 2, cz, { t: 'cage', mob: 'gloom_magus' });
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(cx + dx, y + 1, cz + dz, D.flasks[(dx + dz + 4) % Math.max(1, D.flasks.length)] ?? D.candle);
      banners('sable', 3); post('mage');
      break;
    }
    case 'ossuary': {
      // walls of bone, skulls in niches, bone piles on the floor, candles
      for (const [x, z] of edge) { if (!free(x, z)) continue; for (let yy = y + 1; yy < y + Math.min(h, 4); yy++) put(x, yy, z, H(x, yy, z, sid) < 0.3 ? D.skull : D.boneBlock, yy === y + 1); }
      for (let x = x0 + 2; x <= x1 - 2; x += 2) for (let z = z0 + 2; z <= z1 - 2; z += 2) if (free(x, z) && H(x, 9, z, sid) < 0.55) put(x, y + 1, z, H(x, 10, z, sid) < 0.6 ? D.bones : D.candle);
      for (const [x, z] of edge) if (free(x, z)) { chest(x, z, 'crypt'); break; }
      ceilingLight(); post('guard');
      break;
    }
    case 'alchemy': {
      // the dark brewery: brewing stands and cauldrons, shelves of set flasks, barrels, a chest of reagents
      const stations = ['brewing_stand', 'cauldron', 'brewing_stand'];
      let k = 0;
      for (const [x, z] of edge) {
        if (!free(x, z)) continue;
        const hsh = H(x, 11, z, sid);
        if (k < stations.length && hsh < 0.3) { put(x, y + 1, z, station(plan, stations[k], x, y + 1, z, { living: true }) ?? D.barrel); k++; continue; }
        if (hsh < 0.55) { put(x, y + 1, z, P.W.planks); items.push([x, y + 2, z, D.flasks[Math.floor(H(x, 12, z, sid) * D.flasks.length)] ?? D.candle]); continue; }
        if (hsh < 0.7) put(x, y + 1, z, D.barrel);
      }
      for (const [x, z] of edge) if (free(x, z)) { chest(x, z, 'empire_alchemy'); break; }
      put(cx, y + 1, cz, D.altar); items.push([cx, y + 2, cz, D.flask]);
      ceilingLight(); skullCorners(); post('mage');
      break;
    }
    case 'cells': {
      // handled by the dungeon builder (cells line its corridor); here: chains and bones in one cell
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if (H(x, 13, z, sid) < 0.12) put(x, y + 1, z, D.bones);
      items.push([cx, y + h - 1, cz, D.chain]);
      break;
    }
    case 'kennel': {
      // iron cages for the war beasts, a cage that still breeds them
      for (const [x, z] of edge) if (free(x, z)) put(x, y + 1, z, D.bars);
      put(cx, y + 1, cz, D.cage); plan.mark(cx, y + 1, cz, { t: 'cage', mob: 'cleaver' });
      for (let x = x0 + 1; x <= x1 - 1; x++) for (let z = z0 + 1; z <= z1 - 1; z++) if (free(x, z) && H(x, 14, z, sid) < 0.15) put(x, y + 1, z, D.bones);
      post('guard');
      break;
    }
    default: {
      // an ordinary room of a living seat: the shared furniture sets, then the dark overlay (banners high on the
      // walls, skulls in the corners, a soul fire) so even barracks and kitchens lie in the seat's field
      const map = { great_hall: 'great_hall', barracks: 'barracks', armoury: 'armoury', bedchamber: 'bedroom', kitchen: 'kitchen', store: 'store', library: 'library', treasury: 'treasury', guard: 'barracks' };
      furnish(plan, P, rng.sub(17), room, map[T] || 'store', story, { noScene: T !== 'kitchen' && T !== 'armoury' });
      banners('sable', 5);
      for (const [x, z] of corners) if (H(x, 15, z, sid) < 0.5) items.push([x, y + Math.min(h - 1, 3), z, D.skull]);
      for (const [qx, qz] of [[(x0 + cx) >> 1, (z0 + cz) >> 1], [(x1 + cx + 1) >> 1, (z1 + cz + 1) >> 1]]) { items.push([qx, y + h - 1, qz, D.chain]); items.push([qx, y + h - 2, qz, D.soulDim]); items.push([qx, y + h - 3, qz, D.skull]); }
      if (T === 'great_hall') { for (let k = 0; k < 4; k++) { const [x, z] = corners[k]; items.push([x, y + 1, z, D.soul]); items.push([x, y + 2, z, D.skull]); } }
      if (T === 'armoury') { let n = 0; for (const [x, z] of edge) { if (n >= 4) break; if (H(x, 16, z, sid) < 0.3) { items.push([x, y + 2, z, D.rack]); n++; } } }
      if (T === 'treasury') { items.push([cx, y + 1, cz, B.chest]); plan.mark(cx, y + 1, cz, { t: 'chest', table: 'empire_relic', kind: plan.kind, rotten: false }); }
      post(T === 'barracks' || T === 'guard' ? 'soldier' : T === 'armoury' ? 'guard' : 'servant');
    }
  }
  const top = y + Math.max(h, 6);
  plan.op(x0, y, z0, x1, top, z1, c => { for (const [x, yy, z, v] of items) c.set(x, yy, z, v); }, 1);
}

// a garrison bed row for barracks wings that have room for it (two-block beds against the wall)
export function bedRow(items, x, z, y, d) {
  const INTO = [3, 2, 1, 0], bd = INTO[d], [fx, , fz] = BED_DIRS[bd];
  items.push([x - fx, y + 1, z - fz, BED[0][bd]]); items.push([x, y + 1, z, BED[1][bd]]);
}
