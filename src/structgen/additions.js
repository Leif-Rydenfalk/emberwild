// House parts added to a place that already stands (Leif's approved ideas 2 and 3): a barn with its paddock, a well,
// a balcony with its stair, a granary, a tower, a bedroom annex. Each is its own module (footprint, ground rule,
// blocks) planned from the live world; a builder places the cells one by one (villagers/build.js advance).
// Used by standing orders (realm/orders.js, kind 'build') and by growing villages (villagers/grow.js).
// Rules: nothing solid is ever replaced except plain ground, nothing floats, no water under a footprint, ground may
// differ by two blocks (filled underneath), every door has a path or step outside it.
// Pure: get(x, y, z) -> block id.
import { BLOCKS, ITEMS, BY_NAME as B, BED, BED_DIRS } from '../blocks.js';

const NATURAL = /^(grass|dirt|coarse_dirt|snowy_grass|podzol|sand|red_sand|gravel|stone|trodden_path|mud)$/;
export const isNatural = (id) => NATURAL.test(BLOCKS[id]?.name || '');
// what a builder may clear: air, leaves and wild growth. Everything else that is not solid (torches, crops, saplings,
// lanterns, rails, wires, empty store piles) is somebody's and stays.
const WILD = /^(tall_grass|red_flower|yellow_flower|red_mushroom|brown_mushroom|withered_shrub|wood_fern|bluebell|meadow_daisy|wildflowers|fallen_petals|faint_moss|hanging_vines|hanging_roots|glow_lichen|sunflower|sunflower_top|snow_layer_\d)$/;
const LITTER = /^(tall_grass|snow_layer_\d)$/;   // grows or falls by itself: never counted as put there by someone
export const isSoft = (id) => { const d = BLOCKS[id]; return id === 0 || (!!d && !d.liquid && (!!d.leaves || WILD.test(d.name))); };

// a frame in front of the anchor: u across, v away from it
function frame(o) {
  const [ax, , az] = o.at;
  let fx = o.face?.[0] || 0, fz = o.face?.[2] || 0, top = false;
  if (!fx && !fz) {   // used on the ground: build away from whoever asked, the door toward them
    top = true;
    const dx = ax - (o.from?.[0] ?? ax), dz = az - (o.from?.[2] ?? az - 1);
    if (Math.abs(dx) > Math.abs(dz)) fx = Math.sign(dx); else fz = Math.sign(dz) || 1;
  }
  const rx = -fz, rz = fx;
  return { fx, fz, top, to: (u, v, gap) => [ax + rx * u + fx * (v + gap), az + rz * u + fz * (v + gap)] };
}
// the ground at (x, z) near height y: the highest solid, non-leaf block; null over water or nothing
function groundAt(get, x, z, y) {
  for (let q = y + 4; q >= y - 10; q--) {
    const id = get(x, q, z), d = BLOCKS[id];
    if (id < 0 || d?.liquid) return null;
    if (id > 0 && d.solid && !isSoft(id)) return q;   // (leaves and a snow layer are not the ground)
  }
  return null;
}

// the modules: u range, depth, height over the floor, and what stands where (set(u, v, h, id); h = 0 is the floor)
export const ADDITIONS = {
  barn: {
    u: [-3, 7], d: 7, h: 5, gap: 3, door: 0,
    build(set, P, F) {
      for (let u = -3; u <= 3; u++) for (let v = 0; v < 7; v++) {
        set(u, v, 0, B.coarse_dirt);
        const wall = u === -3 || u === 3 || v === 0 || v === 6, corner = (u === -3 || u === 3) && (v === 0 || v === 6);
        for (let h = 1; h <= 3; h++) set(u, v, h, !wall ? 0 : corner ? P.log : v === 0 && (u === 0 || u === 1) ? 0 : P.planks);
        set(u, v, 4, P.planks);
        if (Math.abs(u) <= 1) set(u, v, 5, P.planks);
      }
      for (const [u, v, h] of [[-2, 5, 1], [-1, 5, 1], [-2, 5, 2], [2, 5, 1]]) set(u, v, h, B.straw_bale);
      set(-2, 1, 1, B.torch);
      // the paddock beside it, its gate on the front
      for (let u = 4; u <= 7; u++) for (let v = 1; v <= 5; v++) if (u === 4 || u === 7 || v === 1 || v === 5) set(u, v, 1, P.fence);
      set(5, 1, 1, B['oak_fence_gate_' + (F.fx ? 1 : 0) + '0'] ?? 0);
    },
  },
  well: {
    u: [-1, 1], d: 3, h: 4, gap: 3, door: 0,
    build(set, P) {
      for (let u = -1; u <= 1; u++) for (let v = 0; v < 3; v++) {
        const mid = u === 0 && v === 1;
        set(u, v, -1, B.cobblestone); set(u, v, 0, mid ? B.water : B.cobblestone);
        set(u, v, 1, mid ? 0 : B.cobblestone); set(u, v, 4, P.slab);
      }
      for (const [u, v] of [[-1, 0], [1, 0], [-1, 2], [1, 2]]) { set(u, v, 2, P.fence); set(u, v, 3, P.fence); }
    },
  },
  granary: {
    u: [-2, 2], d: 5, h: 5, gap: 3, door: 0, step: true,
    build(set, P) {
      for (let u = -2; u <= 2; u++) for (let v = 0; v < 5; v++) {
        const corner = Math.abs(u) === 2 && (v === 0 || v === 4), wall = Math.abs(u) === 2 || v === 0 || v === 4;
        if (corner) set(u, v, 1, P.log);
        set(u, v, 2, P.planks);                                    // raised: dry, and no rats
        for (let h = 3; h <= 4; h++) set(u, v, h, !wall ? 0 : corner ? P.log : v === 0 && u === 0 ? 0 : P.planks);
        set(u, v, 5, P.planks);
      }
      set(0, -1, 1, P.planks);
      for (const u of [-1, 1]) { set(u, 3, 3, B.sack_stack); set(u, 2, 3, B.straw_bale); }
    },
  },
  tower: {
    u: [-2, 2], d: 5, h: 9, gap: 3, door: 0,
    build(set, P) {
      const ring = [[0, 1], [1, 1], [1, 2], [1, 3], [0, 3], [-1, 3], [-1, 2], [-1, 1]];   // the stair: one block up a step
      for (let u = -2; u <= 2; u++) for (let v = 0; v < 5; v++) {
        const wall = Math.abs(u) === 2 || v === 0 || v === 4;
        set(u, v, 0, B.cobblestone);
        for (let h = 1; h <= 7; h++) set(u, v, h, !wall ? 0 : v === 0 && u === 0 && h <= 2 ? 0 : P.stone);
        set(u, v, 8, wall ? P.stone : u === -1 ? 0 : P.planks);   // the way up through the top floor
        set(u, v, 9, wall && ((u + v) & 1) === 0 ? P.stone : 0);
      }
      ring.forEach(([u, v], k) => { for (let h = 1; h <= k; h++) set(u, v, h, P.stone); });
      set(0, 2, 1, B.torch); set(0, 2, 9, B.torch);
    },
  },
  bedroom: {
    u: [-2, 2], d: 5, h: 4, gap: 1, door: 4,   // flush against the wall it was asked on, the door on the far side
    build(set, P, F) {
      for (let u = -2; u <= 2; u++) for (let v = 0; v < 5; v++) {
        const wall = Math.abs(u) === 2 || v === 0 || v === 4, corner = Math.abs(u) === 2 && (v === 0 || v === 4);
        set(u, v, 0, P.planks);
        for (let h = 1; h <= 3; h++) set(u, v, h, !wall ? 0 : corner ? P.log : h === 2 && Math.abs(u) === 2 && v === 2 ? B.glass : P.planks);
        set(u, v, 4, P.planks);
      }
      const door = ITEMS[B.oak_door].places + (F.fx ? 4 : 0);   // the item places the block
      set(0, 4, 1, door); set(0, 4, 2, door + 1);
      const dir = BED_DIRS.findIndex(([dx, , dz]) => dx === F.fx && dz === F.fz);
      set(-1, 1, 1, BED[0][dir]); set(-1, 2, 1, BED[1][dir]);
      set(1, 1, 1, B.torch);
    },
  },
  balcony: {
    u: [-2, 2], d: 2, h: 2, gap: 1, door: null, hung: true,
  },
};
export const ADDITION_NAMES = Object.keys(ADDITIONS);
const PAL = () => ({ planks: B.oak_planks, log: B.oak_log, fence: B.oak_fence, slab: B.oak_slab ?? B.oak_planks, stone: B.stone_bricks });

// -> { kind, cells: [x, y, z, id, ...], box: { x0, z0, x1, z1, y }, need: { wood, stone } } or { why }
// o.theirs(x, y, z): somebody (not the folk) put what is there; such a voxel is never built over
export function planAddition(kind, o) {
  const M = ADDITIONS[kind]; if (!M) return { why: 'nobody knows how to build that' };
  const F = frame(o), P = { ...PAL(), ...(o.pal || {}) }, get = o.get, ay = o.at[1], cells = new Map();
  const put = (x, y, z, id) => cells.set(x + ',' + y + ',' + z, [x, y, z, id]);
  const gap = F.top && !M.hung ? 0 : M.gap;
  let floor;
  if (M.hung) {   // a balcony hangs on a wall at the height asked, a stair down along it
    if (F.top) return { why: 'a balcony goes on a wall' };
    floor = ay;
    const col = (u, v) => { const [x, z] = F.to(u, v, 1); const g = groundAt(get, x, z, floor - 1); return { x, z, g }; };
    const base = col(0, 1).g;
    if (base === null || floor - base < 3 || floor - base > 6) return { why: 'a balcony needs a wall three to six blocks over the ground' };
    const H = floor - base;
    for (let u = -2; u <= 1 + H; u++) for (let v = 0; v < 2; v++) {
      const { x, z, g } = col(u, v);
      if (u > 2 && v === 1) continue;
      if (g === null || g >= floor) return { why: 'something is in the way' };
      for (let y = g + 1; y <= floor + 2; y++) if (!isSoft(get(x, y, z))) return { why: 'something is in the way' };
      if (u <= 2) {
        put(x, floor, z, P.planks);
        const rail = v === 1 || u === -2 || (u === 2 && v === 1);
        put(x, floor + 1, z, rail ? P.fence : 0); put(x, floor + 2, z, 0);
        if (v === 1 && Math.abs(u) === 2) for (let y = g + 1; y < floor; y++) put(x, y, z, P.fence);   // its posts
      } else {
        const top = floor - (u - 2);
        for (let y = g + 1; y <= top; y++) put(x, y, z, P.planks);   // a solid stair
        for (let y = top + 1; y <= floor + 2; y++) put(x, y, z, 0);
      }
    }
  } else {
    // the ground under the footprint
    let lo = Infinity, hi = -Infinity;
    const ground = new Map();
    for (let u = M.u[0]; u <= M.u[1]; u++) for (let v = 0; v < M.d; v++) {
      const [x, z] = F.to(u, v, gap), g = groundAt(get, x, z, ay);
      if (g === null) return { why: 'there is water or no ground there' };
      if (!isNatural(get(x, g, z))) return { why: 'something is built there already' };
      ground.set(u + ',' + v, g); lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    if (hi - lo > 2) return { why: 'the ground there is too uneven' };
    floor = hi;
    for (let u = M.u[0]; u <= M.u[1]; u++) for (let v = 0; v < M.d; v++) {
      const [x, z] = F.to(u, v, gap), g = ground.get(u + ',' + v);
      for (let y = floor + 1; y <= floor + M.h; y++) if (!isSoft(get(x, y, z))) return { why: 'something is in the way' };
      for (let y = g + 1; y <= floor; y++) put(x, y, z, B.dirt);
      for (let y = Math.max(floor, g) + 1; y <= floor + M.h; y++) if (get(x, y, z) !== 0) put(x, y, z, 0);
    }
    M.build((u, v, h, id) => { const [x, z] = F.to(u, v, gap); if (id !== 0 || get(x, floor + h, z) !== 0) put(x, floor + h, z, id); else cells.delete(x + ',' + (floor + h) + ',' + z); }, P, F);
    // the way in: a path from the door to what asked for it (a bedroom: away from the house)
    const away = M.door > 0;
    for (let i = 1; i <= 2; i++) {   // (two blocks: it stops short of what asked)
      const [x, z] = F.to(0, away ? M.d - 1 + i : -i, gap), g = groundAt(get, x, z, floor);
      if (g === null || Math.abs(g - floor) > 1 || !/^(grass|dirt|coarse_dirt|snowy_grass)$/.test(BLOCKS[get(x, g, z)]?.name || '') || !isSoft(get(x, g + 1, z))) continue;
      if (!(M.step && i === 1)) put(x, g, z, B.trodden_path);
      if (i === 1 && M.step) for (let y = g + 1; y <= floor + 1; y++) put(x, y, z, P.planks);
    }
  }
  for (const [x, y, z, id] of cells.values()) {   // nothing of anybody's is built over: the whole part is refused
    const now = get(x, y, z);
    if (now === 0 || now === id) continue;
    if (!isSoft(now) && !isNatural(now)) return { why: 'something is built or placed there already' };
    if (o.theirs?.(x, y, z) && !LITTER.test(BLOCKS[now]?.name || '')) return { why: 'something you put there is in the way' };
  }
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const need = { wood: 0, stone: 0 }, flat = [];
  for (const [x, y, z, id] of cells.values()) {
    flat.push(x, y, z, id);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  for (const [, , , id] of cells.values()) { const m = costOf(id); if (m) need[m]++; }
  return { kind, cells: flat, box: { x0, z0, x1, z1, y: floor }, need };
}
// what a block is paid in: stone, wood (everything made: fences, beds, glass, bales), or nothing (earth, water, air)
export function costOf(id) {
  const n = BLOCKS[id]?.name || '';
  if (!id || /^(dirt|coarse_dirt|trodden_path|water)$/.test(n)) return null;
  return /stone|cobble|brick/.test(n) ? 'stone' : 'wood';
}
