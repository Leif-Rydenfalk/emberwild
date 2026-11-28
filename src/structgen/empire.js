// Empire seats, outposts and war camps: the living strongholds of the dark powers (src/empires/lore.js), the
// woodland-mansion and pillager-outpost analogues of our world. Rare, huge and far from spawn (structures.js
// STORY_SITES minDist), each seat is planned once per instance like every structgen kind:
//
//   grounds    one levelled platform; a withered garden (dead duskwood, withered beds, gravel walks, bone urns,
//              banner posts down the drive); a wall with skull pillars and a gatehouse, or curtain walls and
//              corner towers (citadel)
//   seat       a main block (great hall + throne room below, war room + forbidden library above), two side
//              wings and a rear wing round an inner court with the summoning circle (the seat's heart), corner
//              towers with cones and black banners; a cathedral raises a spire over a tall nave
//   below      cells for prisoners under the main block, reached by a ladder from the great hall
//   decoration src/structgen/empire_rooms.js (throne, war table, armoury, barracks, ossuary, alchemy...)
//
// plan.empire records what the live system needs: the heart, throne, war table, gate and the garrison posts.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, Occ, DIRS, H, box } from './core.js';
import { makePalette } from './palette.js';
import { levelSite, roof, tower } from './arch.js';
import { under } from './below.js';
import { decorate, DARK } from './empire_rooms.js';
import { TABLES } from './loot.js';
import { seatLore, seatStory, factionOfCell, SEAT_CELL } from '../empires/lore.js';
const cellFaction = (site, seed) => site.faction ?? factionOfCell(Math.floor(site.x / SEAT_CELL), Math.floor(site.z / SEAT_CELL), seed);

const b = (n, f) => B[n] ?? (typeof f === 'string' ? B[f] : f) ?? B.cobblestone;

// ---------- palettes: the dark stones of the four powers ----------
const STONES = {
  gloom: () => ({ main: [b('gloomrock_bricks'), b('cracked_gloomrock_bricks'), b('polished_gloomrock')], rough: [b('gloomrock'), b('cobbled_duskstone'), b('gloomrock')], trim: b('polished_gloomrock'), slab: b('gloomrock_brick_slab'), wall: b('gloomrock_brick_wall'), stair: b('gloomrock_brick_stairs_0', 108), rstair: b('polished_gloomrock_stairs_0', 104) }),
  bone: () => ({ main: [b('gloomrock_bricks'), b('ancient_bone_block'), b('gloomrock_bricks')], rough: [b('gloomrock'), b('gloomrock'), b('cobbled_duskstone')], trim: b('ancient_bone_block'), slab: b('gloomrock_brick_slab'), wall: b('gloomrock_brick_wall'), stair: b('gloomrock_brick_stairs_0', 108), rstair: b('polished_gloomrock_stairs_0', 104) }),
  basalt: () => ({ main: [b('polished_basalt'), b('abyssal_basalt'), b('gloomrock_bricks')], rough: [b('abyssal_basalt'), b('gloomrock'), b('abyssal_basalt')], trim: b('obsidian'), slab: b('gloomrock_brick_slab'), wall: b('gloomrock_brick_wall'), stair: b('polished_gloomrock_stairs_0', 108), rstair: b('gloomrock_brick_stairs_0', 104) }),
  soot: () => ({ main: [b('soot_bricks'), b('cracked_soot_bricks'), b('polished_soot_stone')], rough: [b('soot_stone'), b('cinderstone'), b('soot_stone')], trim: b('gilded_soot_stone', 'polished_soot_stone'), slab: b('soot_brick_slab'), wall: b('soot_brick_wall'), stair: b('soot_brick_stairs_0', 108), rstair: b('polished_soot_stone_stairs_0', 104) }),
  pale: () => ({ main: [b('pale_bricks'), b('cracked_pale_bricks'), b('polished_palestone')], rough: [b('palestone'), b('palestone'), b('violet_pale_tiles', 'palestone')], trim: b('pale_pillar'), slab: b('pale_brick_slab'), wall: b('pale_brick_wall'), stair: b('pale_brick_stairs_0', 108), rstair: b('pale_brick_stairs_0', 104) }),
  dusk: () => ({ main: [b('duskstone_bricks'), b('cracked_duskstone_bricks'), b('polished_duskstone')], rough: [b('cobbled_duskstone'), b('gloomrock'), b('cobbled_duskstone')], trim: b('polished_gloomrock'), slab: b('duskstone_brick_slab', 'gloomrock_brick_slab'), wall: b('gloomrock_brick_wall'), stair: b('gloomrock_brick_stairs_0', 108), rstair: b('polished_gloomrock_stairs_0', 104) }),
};
export function empirePalette(rng, faction, story, stoneK) {
  const P = makePalette(rng, 'dark_forest', story, { stone: 'dusk', wood: 'dusk', roof: 'slate', age: 'pristine' });
  const S = STONES[stoneK](), seed = P.seed;
  const mix = rng.range(0.05, 0.3);
  P.S = S; P.stoneK = stoneK;
  P.stone = (x, y, z) => { const h = H(x, y, z, seed); return h < mix * 0.5 ? S.main[1] : h < mix ? S.main[2] : S.main[0]; };
  P.rough = (x, y, z) => S.rough[Math.floor(H(x, y, z, seed + 1) * 3)];
  P.trim = () => S.trim;
  P.R = { full: rng.chance(0.3) ? b('black_glazed_tiles', 'slate_tiles') : b('slate_tiles'), stair: b('slate_stairs_0', 104), slab: S.slab, name: 'slate' };
  P.glass = b(faction.glass, 'glass_pane');
  P.banner = (axisX) => DARK().banner(axisX, faction.banner);
  P.carpet = b(faction.accent + '_carpet', 'black_carpet'); P.wool = b(faction.accent + '_wool', 'black_wool');
  P.lantern = b('soul_anchor_4', 'old_lantern');
  // the realms' own timber: emberheart for the Hoard, veil wood for the isles
  if (faction.wood === 'emberheart') P.W = Object.assign({}, P.W, { planks: b('hewn_emberheart_bark', 'duskwood_planks'), log: b('hewn_emberheart_log', 'duskwood_log'), slab: b('emberheart_slab', 'oak_slab'), fence: b('emberheart_fence', 'oak_fence') });
  if (faction.wood === 'veil') P.W = Object.assign({}, P.W, { planks: b('veil_log', 'duskwood_planks'), log: b('veil_log', 'duskwood_log') });
  if (faction.dim === 1 && faction.banner === 'gold') { P.lantern = b('ember_lantern', 'old_lantern'); P.R = Object.assign({}, P.R, { full: b('gilded_soot_stone', 'gold_block') }); }
  return P;
}

// ---------- one building block: walls, floors, windows, partitions, stairs, roof; returns its rooms ----------
// o: { x0, z0, x1, z1 (outer walls), y, fhs: [heights], rooms: [[types per floor, along the long axis]], doors: [[x, z, floor, w, h]],
//      roof, P, rng, tag, backDir (dir of the far end for rooms that want one), stairs }
function hall(plan, o) {
  const { x0, z0, x1, z1, y, P } = o, fhs = o.fhs, H0 = fhs.reduce((a, v) => a + v, 0), top = y + H0;
  const axisX = (x1 - x0) >= (z1 - z0), L0 = axisX ? x0 + 1 : z0 + 1, L1 = axisX ? x1 - 1 : z1 - 1, S0 = axisX ? z0 + 1 : x0 + 1, S1 = axisX ? z1 - 1 : x1 - 1;
  const bases = []; { let q = y; for (const f of fhs) { bases.push(q); q += f; } }
  // rooms along the long axis per floor: partition positions
  const parts = fhs.map((_, fi) => {
    const types = o.rooms[fi] || ['store'], n = types.length, len = L1 - L0 + 1, out = [];
    let a = L0;
    for (let k = 0; k < n; k++) { const e = k === n - 1 ? L1 : Math.min(L1 - 4 * (n - k - 1), a + Math.max(4, Math.round(len / n)) - 1); out.push([a, e, types[k]]); a = e + 2; }
    return out;
  });
  // stairwell per floor (to the floor above): along the long axis inside the first room, against side S0 or S1
  const wells = fhs.slice(0, -1).map((fh, fi) => { const side = fi & 1 ? S1 : S0, a0 = parts[fi][0][0] + 1; return { side, a0, a1: a0 + fh - 1, fi }; });
  const inWell = (a, s, fi) => { const w = wells[fi]; return w && s === w.side && a >= w.a0 && a < w.a1; };   // floor openings of the floor above floor fi
  const doorAt = new Map(); for (const d of o.doors || []) for (let k = -((d[3] || 1) >> 1); k <= ((d[3] || 1) >> 1); k++) { const dx = axisX ? 0 : 0; void dx; doorAt.set((d[0] + (d.ax === 'x' ? k : 0)) + ',' + (d[1] + (d.ax === 'z' ? k : 0)), d); }
  const winE = o.winEvery || 3;
  plan.op(x0, y, z0, x1, top, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
    const a = axisX ? x : z, s = axisX ? z : x, edgeA = a === L0 - 1 || a === L1 + 1, edgeS = s === S0 - 1 || s === S1 + 1;
    if (edgeA || edgeS) {
      const corner = edgeA && edgeS, pil = !corner && ((edgeS ? a - L0 : s - S0) % 4 === 0);
      const door = doorAt.get(x + ',' + z);
      for (let fi = 0; fi < fhs.length; fi++) {
        const q0 = bases[fi], fh = fhs[fi];
        for (let q = q0; q < q0 + fh; q++) {
          let blk = corner || pil ? P.trim(x, q, z) : P.stone(x, q, z);
          if (q === q0 && fi > 0) blk = P.trim(x, q, z);          // string course at each floor
          const rel = q - q0, win = !corner && !pil && rel >= 2 && rel <= fh - 2 && ((edgeS ? a - L0 : s - S0) % winE === 2) && !(fi === 0 && rel < 2);
          if (win) blk = P.glass;
          if (door && (door[2] || 0) === fi && rel >= 1 && rel <= (door[4] || 2)) blk = 0;
          c.set(x, q, z, blk);
        }
      }
      c.set(x, top - 1, z, P.trim(x, top - 1, z));
      return;
    }
    for (let fi = 0; fi < fhs.length; fi++) {
      const q0 = bases[fi], fh = fhs[fi];
      const isPart = parts[fi].some(([, e], k) => k < parts[fi].length - 1 && a === e + 1);
      const floorBlk = fi === 0 ? (((x + z) & 1) ? P.S.trim ?? P.trim(x, q0, z) : P.S.main[0]) : (inWell(a, s, fi - 1) ? 0 : P.W.planks);
      c.set(x, q0, z, floorBlk);
      for (let q = q0 + 1; q < q0 + fh; q++) {
        if (isPart) { const mid = (S0 + S1) >> 1, open = Math.abs(s - mid) <= (fi === 0 && o.wideDoors ? 1 : 0) && q <= q0 + 3; c.set(x, q, z, open ? 0 : P.stone(x, q, z)); }
        else c.set(x, q, z, 0);
      }
    }
  }));
  // stairs: a straight run up each well (high side toward the run's end)
  for (const w of wells) {
    const q0 = bases[w.fi], fh = fhs[w.fi], dir = axisX ? 0 : 2;
    const xs = axisX ? w.a0 : w.side, zs = axisX ? w.side : w.a0;
    const xe = axisX ? w.a1 : w.side, ze = axisX ? w.side : w.a1;
    plan.op(Math.min(xs, xe), q0 + 1, Math.min(zs, ze), Math.max(xs, xe), q0 + fh + 2, Math.max(zs, ze), c => {
      for (let k = 0; k < fh; k++) { const a = w.a0 + k, x = axisX ? a : w.side, z = axisX ? w.side : a; c.set(x, q0 + 1 + k, z, (P.S.stair ?? 108) + dir); c.set(x, q0 + 2 + k, z, 0); c.set(x, q0 + 3 + k, z, 0); }
    });
  }
  if (o.roof !== 'none') roof(plan, o.roof || 'steep', x0, z0, x1, z1, top, axisX, P.R, (x, q, z) => P.stone(x, q, z), null, { over: 1 });
  else plan.op(x0, top, z0, x1, top + 1, z1, c => c.cols(x0, z0, x1, z1, (x, z) => { const e = x === x0 || x === x1 || z === z0 || z === z1; c.set(x, top, z, P.trim(x, top, z)); if (e && ((x + z) & 1) === 0) c.set(x, top + 1, z, P.S.wall); }));
  plan.piece(box(x0, y, z0, x1, top, z1), o.tag || 'empire_block');
  // rooms (interior rects), with their doors (partition doorways, stair cells) for the decorators
  const rooms = [];
  parts.forEach((list, fi) => list.forEach(([a0, a1, type], k) => {
    const r = axisX ? { x0: a0, x1: a1, z0: S0, z1: S1 } : { x0: S0, x1: S1, z0: a0, z1: a1 };
    const mid = (S0 + S1) >> 1, doors = [];
    if (k > 0) doors.push(axisX ? [a0, mid] : [mid, a0]);
    if (k < list.length - 1) doors.push(axisX ? [a1, mid] : [mid, a1]);
    for (const w of [wells[fi], wells[fi - 1]]) if (w) for (let a = w.a0; a <= w.a1; a++) if (a >= a0 && a <= a1) doors.push(axisX ? [a, w.side] : [w.side, a]);
    for (const d of o.doors || []) if ((d[2] || 0) === fi) doors.push([Math.max(r.x0, Math.min(r.x1, d[0])), Math.max(r.z0, Math.min(r.z1, d[1]))]);
    rooms.push(Object.assign(r, { y: bases[fi], h: fhs[fi] - 1, fi, type, doors, axisX, back: k === list.length - 1 ? (axisX ? 0 : 2) : (axisX ? 1 : 3), first: k === 0, last: k === list.length - 1 }));
  }));
  return { rooms, top, axisX };
}

// ---------- archetypes ----------
const ARCH = {
  mansion:   { mw: [25, 31], md: [17, 21], mfh: [[8, 6]], ww: [11, 13], wl: [10, 16], wfh: [5, 5, 5], cd: [15, 21], rd: [11, 13], rfh: [5, 5], roof: 'steep', wroof: 'steep', towers: 4, wall: 'low', spire: false },
  citadel:   { mw: [23, 29], md: [17, 21], mfh: [[7, 6, 6]], ww: [11, 13], wl: [10, 14], wfh: [6, 5], cd: [15, 19], rd: [11, 13], rfh: [6, 5], roof: 'none', wroof: 'none', towers: 4, wall: 'curtain', spire: false },
  cathedral: { mw: [17, 21], md: [25, 31], mfh: [[14]], ww: [11, 13], wl: [8, 12], wfh: [6, 5], cd: [13, 17], rd: [11, 13], rfh: [7], roof: 'steep', wroof: 'hip', towers: 2, wall: 'low', spire: true },
};

export function planEmpireSeat(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8101, seed);
  const lore = seatLore(site.id, seed, cellFaction(site, seed));
  const F = (FACTIONS_REF.F || {})[lore.faction];
  const story = plan.story = seatStory('empire_seat', lore);
  const A = ARCH[lore.archetype];
  const P = empirePalette(rng.sub(2), F, story, F.stone), D = DARK();
  plan.empire = { faction: lore.faction, name: lore.name, lore, posts: [], heart: null, throne: null, war: null, gate: null, banners: [] };
  const cx = site.x, cz = site.z, front = rng.int(0, 3), [fx, fz] = DIRS[front];
  // local frame: a across the front, b from the facade toward the back
  const mw = rng.odd(A.mw[0], A.mw[1]), md = rng.int(A.md[0], A.md[1]), hm = mw >> 1;
  const ww = rng.odd(A.ww[0], A.ww[1]), wf = rng.int(A.wl[0], A.wl[1]) * (rng.chance(0.75) ? 1 : 0), cd = rng.int(A.cd[0], A.cd[1]), rd = rng.int(A.rd[0], A.rd[1]);
  const wfh = A.wfh.slice(0, rng.int(Math.max(1, A.wfh.length - 1), A.wfh.length)), mfh = rng.pick(A.mfh).slice(), rfh = A.rfh.slice();
  const GF = rng.int(20, 26), GB = md + cd + rd + rng.int(6, 10), GW = hm + ww + rng.int(8, 12);
  const bc = Math.round((GB - (GF + wf)) / 2);
  const W = (a, bb) => fx ? [cx - fx * (bb - bc), cz + a] : [cx + a, cz - fz * (bb - bc)];
  const R = (a0, b0, a1, b1) => { const [x0, z0] = W(a0, b0), [x1, z1] = W(a1, b1); return [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]; };
  const backDir = front ^ 1;
  // ground level: the median of the grounds
  const [gx0, gz0, gx1, gz1] = R(-GW, -GF - wf, GW, GB);
  const hs = []; for (let x = gx0; x <= gx1; x += 6) for (let z = gz0; z <= gz1; z += 6) hs.push(T.ground(x, z)); hs.sort((p, q) => p - q);
  const y = hs[Math.floor(hs.length * 0.5)];
  const surf = F.dim === 1 ? b('ashsoil', 'withered_grass') : F.dim === 2 ? b('palestone', 'withered_grass') : D.wgrass;
  levelSite(plan, gx0, gz0, gx1, gz1, y, { margin: 6, clear: F.dim === 1 ? 40 : 14, top: surf, surface: surf, found: (x, q, z) => P.rough(x, q, z), retain: (x, q, z) => P.rough(x, q, z) });
  const occ = new Occ(8);
  // ---- the main block, the wings, the rear wing ----
  const blocks = [];
  const mr = R(-hm, 0, hm, md - 1), mainRooms = mfh.length === 1 ? [['throne']] : mfh.length === 2 ? [['great_hall', 'throne'], ['war_room', 'forbidden_library']] : [['great_hall', 'throne'], ['war_room', 'forbidden_library'], ['bedchamber', 'treasury']];
  const [mdx, mdz] = W(0, 0);
  blocks.push({ r: mr, fhs: mfh, rooms: mainRooms, doors: [Object.assign([mdx, mdz, 0, 3, 4], { ax: fx ? 'z' : 'x' })], roof: A.roof, tag: 'empire_main' });
  const wingRooms = (side) => {
    const pool = side < 0 ? [['barracks', 'armoury'], ['barracks', 'alchemy'], ['bedchamber', 'store']] : [['kitchen', 'armoury'], ['library', mfh.length === 1 ? 'war_room' : 'guard'], ['bedchamber', 'store']];
    if (mfh.length === 1 && side < 0) pool[1] = ['forbidden_library', 'alchemy'];
    return pool.slice(0, wfh.length);
  };
  for (const side of [-1, 1]) {
    const a0 = side < 0 ? -hm - ww : hm + 1, a1 = side < 0 ? -hm - 1 : hm + ww;
    const r = R(a0, -wf, a1, md + cd + rd - 1);
    // doors: into the court, and through to the main block (both walls, ground floor)
    const inner = side < 0 ? a1 : a0, [ix, iz] = W(inner, md + (cd >> 1)), [jx, jz] = W(inner, md >> 1), [kx, kz] = W(inner - side, md >> 1);
    const outDoor = W(side < 0 ? a0 : a1, md + (cd >> 1));
    blocks.push({ r, fhs: wfh, rooms: wingRooms(side), doors: [[ix, iz, 0, 1, 3], [jx, jz, 0, 1, 3], [outDoor[0], outDoor[1], 0, 1, 2]], extraMain: [kx, kz], roof: A.wroof, tag: 'empire_wing' });
  }
  const rr = R(-hm, md + cd, hm, md + cd + rd - 1), [rdx, rdz] = W(0, md + cd);
  blocks.push({ r: rr, fhs: rfh, rooms: rfh.length === 1 ? [['ossuary', 'summoning']] : [['ossuary', 'summoning'], ['treasury', 'bedchamber']], doors: [Object.assign([rdx, rdz, 0, 3, 3], { ax: fx ? 'z' : 'x' })], roof: A.roof === 'none' ? 'none' : A.wroof, tag: 'empire_rear' });
  // the main block's side doors (to the wings) and its court door
  const [cdx, cdz] = W(0, md - 1);
  blocks[0].doors.push(Object.assign([cdx, cdz, 0, 3, 3], { ax: fx ? 'z' : 'x' }));
  for (const k of [1, 2]) blocks[0].doors.push([blocks[k].extraMain[0], blocks[k].extraMain[1], 0, 1, 3]);
  const allRooms = [];
  for (const bl of blocks) {
    const [x0, z0, x1, z1] = bl.r;
    occ.add(box(x0, y, z0, x1, y + 40, z1), bl.tag);
    const res = hall(plan, { x0, z0, x1, z1, y, fhs: bl.fhs, rooms: bl.rooms, doors: bl.doors, roof: bl.roof, P, rng, tag: bl.tag, wideDoors: true, winEvery: lore.archetype === 'cathedral' && bl.tag === 'empire_main' ? 2 : 3 });
    bl.top = res.top;
    // rooms facing away from the main door put their far wall to the back
    for (const r of res.rooms) { if (bl.tag === 'empire_main' && r.type === 'throne') r.back = backDir; allRooms.push(r); }
  }
  for (const r of allRooms) decorate(plan, P, rng.sub(300 + allRooms.indexOf(r)), r, story, plan.empire);
  // ---- the inner court: the summoning circle, the seat's heart ----
  {
    const [x0, z0, x1, z1] = R(-hm, md, hm, md + cd - 1);
    const ccx = (x0 + x1) >> 1, ccz = (z0 + z1) >> 1, r = Math.min(x1 - x0, z1 - z0) / 2 - 2;
    const items = [];
    plan.op(x0, y, z0, x1, y + 6, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
      const d = Math.hypot(x - ccx, z - ccz);
      c.set(x, y, z, Math.abs(d - r) < 0.6 ? P.trim(x, y, z) : d < r ? (H(x, 0, z, P.seed) < 0.55 ? D.blight : D.tiles) : (H(x, 1, z, P.seed) < 0.3 ? b('gravel') : D.wgrass));
      for (let q = y + 1; q <= y + 6; q++) c.set(x, q, z, 0);
      if (d >= r + 1.5 && H(x, 2, z, P.seed) < 0.12) c.set(x, y + 1, z, D.shrub);
    }), 1);
    const n = 8 + 4 * (r > 6 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const a = k / n * 6.2832, x = Math.round(ccx + Math.cos(a) * r), z = Math.round(ccz + Math.sin(a) * r);
      const pillar = k % 2 === 0;
      items.push([x, y + 1, z, pillar ? P.trim(x, y + 1, z) : D.boneBlock]); if (pillar) items.push([x, y + 2, z, P.trim(x, y + 2, z)]);
      items.push([x, y + (pillar ? 3 : 2), z, pillar ? D.soul : D.skull]); if (pillar) items.push([x, y + 4, z, D.skull]);
    }
    // the altar: obsidian steps, the cage on top (it still breeds), flasks of death round it, a rift frame
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) items.push([ccx + a, y + 1, ccz + c, a === 0 && c === 0 ? D.altar : D.obsidian]);
    items.push([ccx, y + 2, ccz, D.cage]);
    for (const [a, c] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) items.push([ccx + a, y + 2, ccz + c, D.flasks[0] ?? D.candle]);
    for (const [a, c] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) { items.push([ccx + a, y + 1, ccz + c, D.bones]); }
    plan.op(x0, y, z0, x1, y + 6, z1, c => { for (const [x, q, z, v] of items) c.set(x, q, z, v); }, 1);
    plan.mark(ccx, y + 2, ccz, { t: 'cage', mob: 'gloom_magus' });
    plan.mark(ccx, y + 1, ccz, { t: 'empire_heart' });
    plan.empire.heart = [ccx, y + 2, ccz];
    plan.empire.posts.push({ x: ccx + 3, y: y + 1, z: ccz, tag: 'mage', room: 'summoning' });
    plan.piece(box(x0, y, z0, x1, y + 6, z1), 'court');
  }
  // ---- towers at the outer corners (cones, black banners), a spire for a cathedral ----
  {
    const tr = lore.archetype === 'citadel' ? 4 : 3;
    const corners = A.towers === 4 ? [[-hm - ww, -wf], [hm + ww, -wf], [-hm - ww, md + cd + rd - 1], [hm + ww, md + cd + rd - 1]] : [[-hm - ww, -wf], [hm + ww, -wf]];
    corners.forEach(([a, bb], k) => {
      const [tx, tz] = W(a, bb), hh = (blocks[1].top - y) + rng.int(6, 11);
      tower(plan, { cx: tx, cz: tz, y, h: hh, r: tr, shape: lore.archetype === 'citadel' ? 'square' : 'round', roof: lore.archetype === 'citadel' ? 'flat' : 'cone', P, D: null, floorH: 6, machi: lore.archetype === 'citadel', door: [], stairs: true, stairPhase: k * 2, banner: P.banner(true), R: P.R, seed: P.seed + k, slits: true });
      plan.piece(box(tx - tr, y, tz - tr, tx + tr, y + hh, tz + tr), 'tower');
      // a black banner hung from the top on two faces
      plan.op(tx - tr - 1, y + hh - 5, tz - tr - 1, tx + tr + 1, y + hh, tz + tr + 1, c => { for (let q = y + hh - 4; q <= y + hh - 2; q++) { c.set(tx + tr + 1, q, tz, P.banner(false)); c.set(tx, q, tz - tr - 1, P.banner(true)); } }, 2);
    });
    if (A.spire) {
      const [sx, sz] = W(0, -4), sh = (blocks[0].top - y) + rng.int(12, 18);
      tower(plan, { cx: sx, cz: sz, y, h: sh, r: 4, shape: 'oct', roof: 'cone', roofH: rng.int(14, 20), P, D: null, floorH: 7, door: [front], stairs: true, banner: P.banner(true), R: P.R, seed: P.seed + 9, windows: true });
      plan.piece(box(sx - 4, y, sz - 4, sx + 4, y + sh, sz + 4), 'spire');
      // a rose window of the faction's glass on the nave front
      const [rx, rz] = W(0, 0), rq = y + mfh[0] - 5;
      plan.op(rx - 4, rq - 3, rz - 4, rx + 4, rq + 3, rz + 4, c => { for (let a = -3; a <= 3; a++) for (let q = -3; q <= 3; q++) { const d = Math.hypot(a, q); if (d > 3.2 || d < 0.5) continue; const x = fx ? rx : rx + a, z = fx ? rz + a : rz; c.set(x, rq + q, z, d > 2.4 || ((a + q) & 1) ? P.glass : P.trim(x, rq + q, z)); } }, 2);
    }
  }
  // ---- the cells below the main block (ladder down from the great hall's corner) ----
  {
    const [x0, z0, x1, z1] = mr, dy = y - 7, axisX = (x1 - x0) >= (z1 - z0);
    const items = [], mid = axisX ? (z0 + z1) >> 1 : (x0 + x1) >> 1;
    const ia0 = (axisX ? x0 : z0) + 2, ia1 = (axisX ? x1 : z1) - 2;
    plan.op(x0 + 1, dy - 1, z0 + 1, x1 - 1, y - 1, z1 - 1, c => c.box(x0 + 1, dy - 1, z0 + 1, x1 - 1, y - 1, z1 - 1, (x, q, z) => {
      const e = x === x0 + 1 || x === x1 - 1 || z === z0 + 1 || z === z1 - 1 || q === dy - 1 || q === y - 1;
      if (e) return q === y - 1 ? -1 : P.rough(x, q, z);
      const s = axisX ? z : x, a = axisX ? x : z;
      // corridor down the middle, cells either side behind iron bars, solid walls between cells
      if (Math.abs(s - mid) <= 1) return 0;
      if (Math.abs(s - mid) === 2) return (a - ia0) % 4 === 0 ? P.stone(x, q, z) : (q <= dy + 2 ? D.bars : P.stone(x, q, z));
      return (a - ia0) % 4 === 0 ? P.stone(x, q, z) : (q <= dy + 2 ? 0 : P.stone(x, q, z));
    }));
    for (let a = ia0 + 1; a <= ia1 - 1; a++) {
      if ((a - ia0) % 4 === 0) continue;
      for (const s of [mid - 3, mid + 3]) {
        const x = axisX ? a : s, z = axisX ? s : a, hh = H(x, 3, z, P.seed);
        if (hh < 0.35) items.push([x, dy, z, D.bones]); else if (hh < 0.45) items.push([x, dy, z, D.skull]);
        if (hh > 0.85) items.push([x, dy + 2, z, D.chain]);
      }
    }
    // a cage at the far end of the corridor, candles along it
    const ex = axisX ? ia1 : mid, ez = axisX ? mid : ia1;
    items.push([ex, dy, ez, D.cage]);
    for (let a = ia0; a <= ia1; a += 5) items.push([axisX ? a : mid + 1, dy, axisX ? mid + 1 : a, D.candle]);
    plan.op(x0 + 2, dy, z0 + 2, x1 - 2, dy + 3, z1 - 2, c => { for (const [x, q, z, v] of items) c.set(x, q, z, v); }, 1);
    plan.mark(ex, dy, ez, { t: 'cage', mob: 'cleaver' });
    // the ladder: from the great hall floor (corner) to the corridor
    const lx = axisX ? ia0 : mid, lz = axisX ? mid : ia0;
    plan.op(lx, dy, lz, lx, y + 1, lz, c => { for (let q = dy; q <= y; q++) c.set(lx, q, lz, B.ladder); c.set(lx, y + 1, lz, 0); });
    under(plan).push({ name: 'empire_cells', entry: [lx, y + 1, lz], targets: [[axisX ? (ia0 + ia1) >> 1 : mid, dy, axisX ? mid : (ia0 + ia1) >> 1]] });
    plan.empire.posts.push({ x: axisX ? (ia0 + ia1) >> 1 : mid, y: dy, z: axisX ? mid : (ia0 + ia1) >> 1, tag: 'jailer', room: 'cells' });
    plan.piece(box(x0 + 1, dy - 1, z0 + 1, x1 - 1, y - 1, z1 - 1), 'cells');
  }
  // ---- grounds: the withered garden, the drive with banner posts, dead trees, the wall and gate ----
  {
    const [g0, h0, g1, h1] = [gx0, gz0, gx1, gz1];
    const [dax, daz] = W(0, -GF - wf), [dbx, dbz] = W(0, -wf - 1);
    const items = [];
    const courtR = R(-hm, md, hm, md + cd - 1), rects = blocks.map(bl => [bl.r[0] - 1, bl.r[1] - 1, bl.r[2] + 1, bl.r[3] + 1]).concat([courtR]);
    const inBuild = (x, z) => { for (const q of rects) if (x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3]) return true; return false; };
    const drive = (x, z) => fx ? Math.abs(z - dax) <= 1 && (fx > 0 ? x <= dax && x >= dbx : x >= dax && x <= dbx) : Math.abs(x - dax) <= 1 && (fz > 0 ? z <= daz && z >= dbz : z >= daz && z <= dbz);
    const ops = [], seedG = P.seed;
    // the garden is painted per column at emit time (cheap plans; a section pays only for its own columns)
    plan.op(g0 + 1, y, h0 + 1, g1 - 1, y + 2, h1 - 1, c => c.cols(g0 + 1, h0 + 1, g1 - 1, h1 - 1, (x, z) => {
      if (inBuild(x, z)) return;
      const hh = H(x, 5, z, seedG);
      if (drive(x, z)) { c.set(x, y, z, hh < 0.15 ? D.blight : b('gravel')); return; }
      const gxm = ((x - g0) % 7 + 7) % 7, gzm = ((z - h0) % 7 + 7) % 7;
      if (gxm === 0 || gzm === 0) { c.set(x, y, z, hh < 0.7 ? b('gravel') : D.wgrass); return; }
      c.set(x, y, z, hh < 0.3 ? D.blight : D.wgrass);
      if (gxm === 3 && gzm === 3 && hh < 0.35) return;
      if (gxm === 3 && gzm === 3 && hh < 0.5) { c.set(x, y + 1, z, P.trim(x, y + 1, z)); c.set(x, y + 2, z, D.bones); }
      else if (hh > 0.82) c.set(x, y + 1, z, D.shrub);
      else if ((gxm === 1 || gxm === 5) && (gzm === 1 || gzm === 5) && hh < 0.4) c.set(x, y + 1, z, D.bars);
    }), 1);
    for (let x = g0 + 3; x <= g1 - 1; x += 7) for (let z = h0 + 3; z <= h1 - 1; z += 7) { const hh = H(x, 5, z, seedG); if (hh < 0.35 && !inBuild(x, z) && !drive(x, z)) ops.push(['tree', x, z, 3 + Math.floor(hh * 12)]); }
    // banner posts down the drive every 5, both sides
    const dl = GF;
    for (let k = 2; k < dl; k += 5) for (const s of [-3, 3]) {
      const [x, z] = W(s, -wf - 1 - k);
      items.push([x, y + 1, z, P.S.wall]); items.push([x, y + 2, z, P.S.wall]); items.push([x, y + 3, z, P.trim(x, y + 3, z)]);
      items.push([x, y + 4, z, D.skull]);
      const bxx = x + (fx ? 0 : Math.sign(s)), bzz = z + (fx ? Math.sign(s) : 0);
      items.push([bxx, y + 3, bzz, P.banner(!!fx)]); items.push([bxx, y + 2, bzz, P.banner(!!fx)]);
      plan.empire.banners.push([bxx, y + 3, bzz]);
    }
    plan.op(g0, y, h0, g1, y + 5, h1, c => { for (const [x, q, z, v] of items) c.set(x, q, z, v); }, 1);
    for (const [, x, z, hgt] of ops) plan.op(x - 2, y + 1, z - 2, x + 2, y + hgt + 2, z + 2, c => {
      const log = b('duskwood_log');
      for (let q = 1; q <= hgt; q++) c.set(x, y + q, z, log);
      const h1v = H(x, 6, z, P.seed); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (H(x + dx, 7, z + dz, P.seed) < 0.45) { c.set(x + dx, y + hgt - 1, z + dz, log); if (h1v < 0.5) c.set(x + dx * 2, y + hgt, z + dz * 2, log); }
    }, 2);
    // the wall: a low gloomrock wall with skull pillars and soul fires (or curtain walls and towers for a citadel)
    const [ga, gb] = W(0, -GF - wf);
    if (A.wall === 'curtain') {
      const t0 = { P, D: null, y, h: 9, t: 3, buttress: 0, slitEvery: 5, string: 5 };
      const xs = [g0 + 1, g1 - 1], zs = [h0 + 1, h1 - 1];
      const gateOn = front;   // the side the gate is on
      const side = (d) => d === 0 ? { ax: xs[1], az: zs[0], bx: xs[1], bz: zs[1], out: 0 } : d === 1 ? { ax: xs[0], az: zs[0], bx: xs[0], bz: zs[1], out: 1 } : d === 2 ? { ax: xs[0], az: zs[1], bx: xs[1], bz: zs[1], out: 2 } : { ax: xs[0], az: zs[0], bx: xs[1], bz: zs[0], out: 3 };
      for (let d = 0; d < 4; d++) { const s = side(d), along = s.az === s.bz, g = d === gateOn ? (along ? [ga - 2, ga + 2] : [gb - 2, gb + 2]) : null; curtainWall(plan, Object.assign({}, t0, s, { gate: g, gateH: 5 })); }
      for (const [x, z] of [[xs[0], zs[0]], [xs[1], zs[0]], [xs[0], zs[1]], [xs[1], zs[1]]]) { tower(plan, { cx: x, cz: z, y, h: 14, r: 4, shape: 'square', roof: 'flat', P, D: null, floorH: 6, machi: true, door: [], stairs: true, banner: P.banner(true), R: P.R, seed: P.seed + x, slits: true }); plan.piece(box(x - 4, y, z - 4, x + 4, y + 14, z + 4), 'tower'); }
    } else {
      plan.op(g0, y, h0, g1, y + 5, h1, c => {
        const per = (x, z) => x === g0 || x === g1 || z === h0 || z === h1;
        for (let x = g0; x <= g1; x++) for (const z of [h0, h1]) wallCol(c, x, z);
        for (let z = h0 + 1; z < h1; z++) for (const x of [g0, g1]) wallCol(c, x, z);
        function wallCol(c2, x, z) {
          if (!per(x, z)) return;
          const isGate = fx ? (x === ga && Math.abs(z - gb) <= 2) : (z === gb && Math.abs(x - ga) <= 2);
          if (isGate) return;
          const k = (fx ? z : x) + (fx ? x : z), pil = ((x - g0) % 6 === 0 && (z === h0 || z === h1)) || ((z - h0) % 6 === 0 && (x === g0 || x === g1));
          if (pil) { for (let q = y + 1; q <= y + 3; q++) c2.set(x, q, z, P.trim(x, q, z)); c2.set(x, y + 4, z, ((k >> 1) & 1) ? D.skull : D.soul); }
          else { c2.set(x, y + 1, z, P.S.wall); c2.set(x, y + 2, z, P.S.wall); if (H(x, 8, z, P.seed) < 0.5) c2.set(x, y + 3, z, D.bars); }
        }
      }, 1);
      // the gatehouse: two small towers and banners
      for (const s of [-3, 3]) { const [tx, tz] = W(s, -GF - wf); tower(plan, { cx: tx, cz: tz, y, h: 10, r: 2, shape: 'round', roof: 'cone', P, D: null, floorH: 5, door: [], stairs: false, banner: P.banner(true), R: P.R, seed: P.seed + s }); plan.piece(box(tx - 2, y, tz - 2, tx + 2, y + 10, tz + 2), 'tower'); }
    }
    plan.empire.gate = [ga, y + 1, gb];
    plan.empire.posts.push({ x: ga - fx * 3, y: y + 1, z: gb - fz * 3, tag: 'gate', room: 'gate' });
  }
  if (rng.chance(0.6)) { const [lx, lz] = W(2, -2); plan.put(lx, y + 1, lz, b('lore_tablet')); plan.mark(lx, y + 1, lz, { t: 'lore', kind: 'empire' }); }
  site.r = Math.max(gx1 - cx, cx - gx0, gz1 - cz, cz - gz0) + 8;
  site.y = y;
  plan.palette = P; plan.occ = occ; plan.empire.y = y; plan.empire.front = front; plan.empire.r = site.r;
  return plan;
}
// a thin wrapper so the curtain import stays lazy (arch.curtain)
import { curtain } from './arch.js';
import { settleAround } from './settlement.js';
function curtainWall(plan, w) { return curtain(plan, w); }

// ---------- outposts: a watch tower over a palisade yard with cages and a war standard ----------
export function planEmpireOutpost(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8202, seed);
  const lore = seatLore(site.seatId ?? site.id, seed, cellFaction(site, seed));
  const F = (FACTIONS_REF.F || {})[lore.faction];
  const story = plan.story = seatStory('empire_outpost', lore, { outpost: true });
  const P = empirePalette(rng.sub(2), F, story, rng.pick(['gloom', 'basalt', F.stone])), D = DARK();
  plan.empire = { faction: lore.faction, name: lore.name, lore, posts: [], heart: null, gate: null, banners: [], outpost: true };
  const cx = site.x, cz = site.z, y = T.ground(cx, cz), Rr = rng.int(10, 14);
  levelSite(plan, cx - Rr, cz - Rr, cx + Rr, cz + Rr, y, { margin: 4, clear: 10, top: D.wgrass, surface: D.wgrass, found: (x, q, z) => P.rough(x, q, z) });
  // the tower: square, three floors, a flat top with the war standard
  const th = rng.int(17, 23), tr = 4;
  tower(plan, { cx, cz, y, h: th, r: tr, shape: rng.pick(['square', 'square', 'oct']), roof: 'flat', P, D: null, floorH: 6, machi: true, door: [rng.int(0, 3)], stairs: true, banner: P.banner(true), R: P.R, seed: P.seed, slits: true });
  plan.piece(box(cx - tr, y, cz - tr, cx + tr, y + th, cz + tr), 'tower');
  const items = [];
  // the standard on top: a pole of walls, black banners, a skull and a soul fire
  for (let q = 2; q <= 5; q++) items.push([cx, y + th + q, cz, P.S.wall]);
  items.push([cx, y + th + 6, cz, D.skull]); for (let q = 3; q <= 5; q++) { items.push([cx + 1, y + th + q, cz, P.banner(false)]); items.push([cx, y + th + q, cz + 1, P.banner(true)]); }
  plan.empire.heart = [cx, y + th + 2, cz]; plan.mark(cx, y + th + 2, cz, { t: 'empire_heart' });
  // the yard: a palisade of duskwood logs and iron bars, cages, a tent, weapon racks
  for (let a = -Rr; a <= Rr; a++) for (const s of [-Rr, Rr]) for (const [x, z] of [[cx + a, cz + s], [cx + s, cz + a]]) {
    const gate = Math.abs(a) <= 1 && s === Rr;
    if (gate) continue;
    const hh = H(x, 1, z, P.seed);
    items.push([x, y + 1, z, b('duskwood_log')]); items.push([x, y + 2, z, hh < 0.5 ? b('duskwood_log') : D.bars]);
    if (((a + Rr) % 6) === 0) { items.push([x, y + 3, z, D.skull]); }
  }
  const cages = 3;   // one still breeds raiders, one holds a captive bellward (the caged golem), one a gleaner (the caged allay)
  for (let k = 0; k < cages; k++) {
    const a = k / cages * 6.28 + rng.f(), x = Math.round(cx + Math.cos(a) * (Rr - 4)), z = Math.round(cz + Math.sin(a) * (Rr - 4));
    const top = k === 1 ? 4 : 3;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let q = 1; q <= top; q++) if (Math.abs(dx) === 1 || Math.abs(dz) === 1 || q === top) items.push([x + dx, y + q, z + dz, q === top ? P.W.planks : D.bars]);
    // the first cage still breeds raiders; the second holds a captive bellward (the classic caged iron golem)
    items.push([x, y + 1, z, k === 0 ? D.cage : k === 1 ? 0 : D.bones]);
    if (k === 0) plan.mark(x, y + 1, z, { t: 'cage', mob: 'reaver' });
    if (k === 1) { items.push([x, y + 2, z, 0]); items.push([x, y + 3, z, 0]); plan.mark(x, y + 1, z, { t: 'caged', mob: 'bellward' }); (plan.empire.caged ||= []).push([x, y + 1, z, 'bellward']); }
    if (k === 2) { items[items.length - 1] = [x, y + 1, z, 0]; items.push([x, y + 2, z, 0]); plan.mark(x, y + 1, z, { t: 'caged', mob: 'gleaner' }); (plan.empire.caged ||= []).push([x, y + 1, z, 'gleaner']); }
  }
  for (let k = 0; k < 4; k++) { const a = rng.f() * 6.28, x = Math.round(cx + Math.cos(a) * (tr + 3)), z = Math.round(cz + Math.sin(a) * (tr + 3)); items.push([x, y + 1, z, H(x, 2, z, P.seed) < 0.5 ? D.rack : D.barrel]); }
  const chx = cx + tr + 2, chz = cz - 1; items.push([chx, y + 1, chz, B.chest]); plan.mark(chx, y + 1, chz, { t: 'chest', table: 'empire_outpost', kind: 'empire_outpost', rotten: false });
  // banner posts at the gate
  for (const s of [-2, 2]) { const x = cx + s, z = cz + Rr; for (let q = 1; q <= 3; q++) items.push([x, y + q, z, P.S.wall]); items.push([x, y + 4, z, D.soul]); items.push([x, y + 3, z + 1, P.banner(true)]); items.push([x, y + 2, z + 1, P.banner(true)]); plan.empire.banners.push([x, y + 3, z + 1]); }
  plan.op(cx - Rr - 1, y, cz - Rr - 1, cx + Rr + 1, y + th + 7, cz + Rr + 2, c => { for (const [x, q, z, v] of items) c.set(x, q, z, v); }, 2);
  for (let k = 0; k < 4; k++) plan.empire.posts.push({ x: cx + [3, -3, 0, 0][k] * 2, y: y + 1, z: cz + [0, 0, 3, -3][k] * 2, tag: k === 0 ? 'captain' : 'soldier', room: 'yard' });
  plan.empire.gate = [cx, y + 1, cz + Rr]; plan.empire.y = y;
  site.r = Rr + 6; site.y = y;
  plan.palette = P;
  // the raiders' camp round the palisade (settlement.js, evil style): blighted ground, cages, stakes and skulls, a stable with
  // their horses and a wagon, a smithy and fletcher, a mine they work captives in, gallows, black banners, a wall of stakes
  { const outer = (site.foot ?? 48) - 3, inner = Rr + 3; if (outer - inner >= 9) { try { settleAround(plan, site, T, seed, { P, story, cls: 'outpost', inner, outer, living: true, evil: true, gateDir: 2, gate: [cx, cz + Rr + 2], surf: D.wgrass, budget: 0.8 }); } catch (e) { plan.settlementError = String(e && e.message || e); } } }
  return plan;
}

// ---------- war camps: forward camps the empires raise toward a target (tents, a horn post, cages) ----------
export function planWarCamp(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8303, seed);
  const lore = seatLore(site.seatId ?? site.id, seed, cellFaction(site, seed));
  const F = (FACTIONS_REF.F || {})[lore.faction];
  const story = plan.story = seatStory('war_camp', lore, { outpost: true });
  const P = empirePalette(rng.sub(2), F, story, F.stone), D = DARK();
  plan.empire = { faction: lore.faction, name: lore.name, lore, posts: [], heart: null, gate: null, banners: [], camp: true };
  const cx = site.x, cz = site.z, y = T.ground(cx, cz), Rr = rng.int(8, 11);
  const items = [];
  const tents = rng.int(3, 5), cloth = [b('black_wool'), P.wool];
  for (let k = 0; k < tents; k++) {
    const a = k / tents * 6.2832 + rng.f() * 0.5, tx = Math.round(cx + Math.cos(a) * (Rr - 3)), tz = Math.round(cz + Math.sin(a) * (Rr - 3)), axisX = rng.chance(0.5);
    for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) {
      const q = 3 - Math.abs(axisX ? v : u); if (q <= 0) continue;
      const x = tx + u, z = tz + v, side = Math.abs(axisX ? v : u) === 2 || Math.abs(axisX ? u : v) === 2;
      for (let qq = 1; qq <= q; qq++) if (side || qq === q) items.push([x, T.ground(x, z) + qq, z, cloth[(k + qq) & 1]]);
    }
  }
  // the horn post with the standard, a campfire, cages
  for (let q = 1; q <= 5; q++) items.push([cx, y + q, cz, P.S.wall]);
  items.push([cx, y + 6, cz, D.skull]); for (let q = 3; q <= 5; q++) items.push([cx + 1, y + q, cz, P.banner(false)]);
  items.push([cx + 3, y + 1, cz + 2, b('campfire', 'soul_anchor_4')]);
  items.push([cx - 3, y + 1, cz - 2, D.cage]); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { items.push([cx - 3 + dx, y + 1, cz - 2 + dz, D.bars]); items.push([cx - 3 + dx, y + 2, cz - 2 + dz, D.bars]); }
  plan.mark(cx - 3, y + 1, cz - 2, { t: 'cage', mob: 'reaver' });
  items.push([cx - 2, y + 1, cz + 3, B.chest]); plan.mark(cx - 2, y + 1, cz + 3, { t: 'chest', table: 'empire_outpost', kind: 'war_camp', rotten: false });
  for (let k = 0; k < 6; k++) { const a = rng.f() * 6.28, r = rng.range(2, Rr), x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r); items.push([x, T.ground(x, z) + 1, z, H(x, 1, z, P.seed) < 0.5 ? D.rack : D.bones]); }
  plan.op(cx - Rr - 3, y - 4, cz - Rr - 3, cx + Rr + 3, y + 8, cz + Rr + 3, c => { for (const [x, q, z, v] of items) c.soft(x, q, z, v); }, 1);
  plan.empire.heart = [cx, y + 1, cz]; plan.mark(cx, y + 1, cz, { t: 'empire_heart' });
  plan.empire.posts.push({ x: cx + 2, y: y + 1, z: cz, tag: 'captain', room: 'camp' }, { x: cx - 2, y: y + 1, z: cz + 1, tag: 'soldier', room: 'camp' });
  plan.empire.y = y; site.r = Rr + 4; site.y = y;
  plan.palette = P;
  return plan;
}

// factions are read through a late-bound reference (src/empires/lore.js imports nothing from structgen)
import { FACTIONS, REALM_FACTIONS } from '../empires/lore.js';
const FACTIONS_REF = { F: Object.assign({}, FACTIONS, REALM_FACTIONS) };

// ---------- loot: the seat's rooms (classic woodland-mansion and outpost tables under our names) ----------
const P = (rolls, entries, empty = 0) => ({ rolls, entries, empty });
Object.assign(TABLES, {
  // the mansion chest: lead, a golden apple, discs, a bucket, iron, a name tag, chain armour, a gem hoe, books
  empire_seat: [P([1, 3], [['lead', 20, 1, 1], ['golden_apple', 15, 1, 1], ['disc_hush', 15, 1, 1], ['disc_coin', 15, 1, 1], ['name_tag', 20, 1, 1], ['chain_chestplate', 10, 1, 1], ['skycrystal_hoe', 15, 1, 1], ['skycrystal_chestplate', 5, 1, 1], ['enchanted_book', 10, 1, 1]]),
    P([1, 4], [['iron_ingot', 10, 1, 4], ['gold_ingot', 5, 1, 4], ['bread', 20, 1, 1], ['wheat', 20, 1, 4], ['bucket', 10, 1, 1], ['coal', 15, 1, 4], ['string', 15, 1, 4], ['melon_seeds', 10, 2, 4], ['pumpkin_seeds', 10, 2, 4], ['beetroot_seeds', 10, 2, 4]]),
    P([3, 3], [['bone', 10, 1, 8], ['rift_breath', 10, 1, 8], ['string', 10, 1, 8], ['elixir_death', 2, 1, 1]])],
  // the outpost chest: wheat, potatoes, carrots, dark logs, string, arrows, iron, a book
  empire_outpost: [P([2, 3], [['wheat', 7, 3, 5]]), P([1, 2], [['potato', 5, 2, 5], ['carrot', 5, 3, 5]]), P([1, 3], [['duskwood_log', 1, 2, 3]]),
    P([2, 3], [['string', 4, 1, 6], ['arrow', 4, 2, 7], ['iron_ingot', 3, 1, 3], ['enchanted_book', 1, 1, 1], ['raider_pennant', 1, 1, 1]])],
  war_room: [P([2, 5], [['raider_pennant', 4, 1, 2], ['arrow', 6, 4, 16], ['iron_ingot', 5, 1, 4], ['old_coin', 6, 2, 9], ['book', 3, 1, 2], ['faded_letter', 4, 1, 2], ['crossbow', 2, 1, 1, { worn: true }], ['iron_sword', 3, 1, 1, { worn: true }], ['paper', 4, 1, 4]], 1)],
  forbidden_library: [P([2, 5], [['book', 6, 1, 3], ['enchanted_book', 4, 1, 1], ['faded_letter', 4, 1, 2], ['candle', 4, 1, 3], ['elixir_death', 3, 1, 1], ['elixir_lore', 2, 1, 1], ['void_eye', 1, 1, 1], ['bone', 4, 1, 4], ['rift_breath', 3, 1, 2]], 1)],
  empire_alchemy: [P([2, 5], [['elixir_death', 5, 1, 2], ['elixir_iron', 2, 1, 1], ['elixir_embers', 2, 1, 1], ['potion', 4, 1, 2], ['splash_potion', 2, 1, 1], ['bone_meal', 4, 1, 4], ['red_mushroom', 3, 1, 3], ['rift_breath', 3, 1, 3], ['soured_cap', 2, 1, 2]], 1)],
  empire_relic: [P([2, 3], [['undying_knot', 3, 1, 1], ['golden_apple', 4, 1, 2], ['enchanted_book', 5, 1, 2], ['skycrystal', 4, 1, 3], ['gold_ingot', 6, 2, 6], ['heart_of_dawn', 0.3, 1, 1], ['elixir_death', 4, 1, 2], ['raider_pennant', 3, 1, 1]]),
    P([2, 4], [['old_coin', 6, 4, 12], ['gold_block', 1, 1, 1], ['lumen_shard', 4, 1, 4], ['tarnished_key', 2, 1, 1]])],
});

// ---------- scene elements and true footprints ----------
export const EMPIRE_ELEMENTS = {
  empire_seat: { footprint: [56, 84], needs: { dry: true, flat: 16, far: 2500 }, relations: ['rules', 'overlooks', 'secluded'], joins: { road: 'drive', garden: 'withered', banners: true }, living: 1 },
  realm_seat: { footprint: [56, 84], needs: { realm: 'ember or void' }, relations: ['rules', 'guards'], joins: { plinth: true, banners: true }, living: 1 },
  empire_outpost: { footprint: [14, 48], needs: { dry: true, flat: 6, far: 1200 }, relations: ['watches', 'faces'], joins: { trampled: true, banners: true }, living: 1 },
  war_camp: { footprint: [10, 18], needs: { dry: true }, relations: ['faces', 'near-road'], joins: { trampled: true }, living: 1 },
};
// the realm seats near a box (called by structures.js near() for dims 1 and 2). st: the Structures instance.
export const REALM_SEAT_CELL = { gilded_hoard: 1800, silt_throne_vale: 3000 };
export function realmSeatsNear(st, dim, x0, z0, x1, z1) {
  const out = []; if (st._noRealmSeats) return out;
  const pad = EMPIRE_FOOT.realm_seat + 8;
  // keep clear of the realm's great places (bastions, fortresses, halls); small fossils and gates give way
  const clear = (x, z) => { st._noRealmSeats = true; try { return !st.near(dim, x - 140, z - 140, x + 140, z + 140).some(o => { const k = o.kind || o.type, f = o.foot ?? (o.r || 0) + 6; return k !== 'realm_seat' && f > 12 && Math.hypot(o.x - x, o.z - z) < EMPIRE_FOOT.realm_seat + f + 8; }); } finally { st._noRealmSeats = false; } };
  const inBox = s => s.x + pad >= x0 && s.x - pad <= x1 && s.z + pad >= z0 && s.z - pad <= z1;
  if (dim === 1) {
    for (const [faction, C] of Object.entries(REALM_SEAT_CELL)) {
      const salt = faction === 'gilded_hoard' ? 90 : 91;
      for (let gx = Math.floor((x0 - pad) / C); gx <= Math.floor((x1 + pad) / C); gx++) for (let gz = Math.floor((z0 - pad) / C); gz <= Math.floor((z1 + pad) / C); gz++) {
        if ((gx === 0 && gz === 0) || st.h(gx, salt, gz) > (faction === 'gilded_hoard' ? 0.45 : 0.5)) continue;
        for (let k = 0; k < 12; k++) {
          const x = gx * C + 200 + Math.floor(st.h(gx, salt + 10 + k, gz) * (C - 400)), z = gz * C + 200 + Math.floor(st.h(gx, salt + 20 + k, gz) * (C - 400));
          if (faction === 'silt_throne_vale' && st.gen.e2?.n2 && !(st.gen.e2.n2(x / 50, z / 50) > 0.3)) continue;   // the Ash Vale only
          const s = { type: 'realm_seat', kind: 'realm_seat', dim: 1, faction, x, z, y: faction === 'gilded_hoard' ? 60 : 50, r: 60, foot: EMPIRE_FOOT.realm_seat, id: (gx * 7487 + gz * 9173 + salt * 131) | 0 };
          if (!clear(x, z)) continue;
          if (inBox(s)) out.push(s);
          break;
        }
      }
    }
  } else if (dim === 2 && st.gen.voidIslesNear) {
    for (const is of st.gen.voidIslesNear(x0 - pad, z0 - pad, x1 + pad, z1 + pad, 40)) {
      if (is.main || Math.hypot(is.gx, is.gz) <= 4) continue;                                    // the Pale City and its ring are the Warden's
      const city = !(st.h(Math.floor(is.gx / 8), 81, Math.floor(is.gz / 8)) > 0.3 || st.h(is.gx, 80, is.gz) > 0.7);
      if (city || Math.hypot(is.x, is.z) > 4000) continue;                                         // they ring the Pale City
      // one isle in an 8 x 8 block of the isle grid, in six blocks of ten
      const bx = Math.floor(is.gx / 8), bz = Math.floor(is.gz / 8), pick = Math.floor(st.h(bx, 87, bz) * 64);
      if (st.h(bx, 86, bz) > 0.6 || ((is.gx % 8 + 8) % 8) + 8 * ((is.gz % 8 + 8) % 8) !== pick) continue;
      const s = { type: 'realm_seat', kind: 'realm_seat', dim: 2, faction: 'shuttered_court_isles', x: Math.round(is.x), z: Math.round(is.z), y: Math.round(is.y), r: 60, foot: EMPIRE_FOOT.realm_seat, isle: is, id: (is.gx * 4973 + is.gz * 6311 + 17) | 0 };
      if (inBox(s)) out.push(s);
    }
  }
  return out;
}

// composition slots (src/terrain/compose): an element named here renders as that kind through sceneRenderer.
// A slot inside the spawn-distance rule (outposts 1200, seats 2500) must carry allowNearSpawn (a composed scene
// such as the guarded valley); the live system adopts it with src/empires/index.js adoptSite (gentler garrison).
export const EMPIRE_SCENE = { pillager_outpost: 'empire_outpost', empire_outpost: 'empire_outpost', war_camp: 'war_camp', forward_camp: 'war_camp' };
export const EMPIRE_MIN_DIST = { empire_seat: 2500, empire_outpost: 1200, war_camp: 600 };
export const slotAllowed = (kind, x, z, allowNearSpawn = false) => allowNearSpawn || Math.hypot(x, z) >= (EMPIRE_MIN_DIST[kind] ?? 0);
export const EMPIRE_FOOT = { realm_seat: 84, empire_seat: 84, empire_outpost: 24, war_camp: 18 };
// realm seats (the Ember realm's Gilded Hoard and the Ash Vale ossuary, the Void's Shuttered Court of the Isles):
// the same seat grammar in the realm's stones, standing on a plinth (Ember: cut into the rock as a hoard hall; Void:
// a slab over the outer isle). site.faction is one of REALM_FACTIONS (src/empires/lore.js REALM_SEAT by dim).
export function planRealmSeat(site, T, seed) {
  if (!site.faction || !REALM_FACTIONS[site.faction]) site.faction = site.dim === 2 ? 'shuttered_court_isles' : 'gilded_hoard';
  // the realm's own ground: a flat plinth base (the overworld heightmap means nothing there)
  if (site.dim) { const base = site.y - (site.dim === 1 ? 40 : 6); T = { ground: () => base, water: () => -1, biome: () => 'dark_forest' }; }
  const p = planEmpireSeat(site, T, seed);
  p.empire.realm = REALM_FACTIONS[site.faction].dim;
  return p;
}
export const EMPIRE_PLANNERS = { realm_seat: planRealmSeat, empire_seat: planEmpireSeat, empire_outpost: planEmpireOutpost, war_camp: planWarCamp };
