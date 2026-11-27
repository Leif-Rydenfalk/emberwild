// The discovery curve: places teach by showing. No text, only placement. Structures set up small still
// lifes of a mechanic in use (a cold kiln with ore in its mouth and coal beside it, a workbench with sticks
// and planks next to a broken pick, a tilled plot with a hoe and seeds), and which stations a player can
// meet depends on how far from the world's centre (spawn) and how deep the place is:
//   near (< ~600):  crafting table, kiln, chest, torches, farm, bed, worn wooden/stone tools
//   middle:         smoke oven, loom, fletching table, stonecutter, cooking pot, cauldron, grindstone, brewing
//   far/deep/rare:  blast kiln, smithing table, anvil (rare), arcane (enchanting) table, beacon
// Every station a structure places goes through station(): a station that is not yet "in season" at that
// distance becomes a humbler one (or nothing). A scene hints and gives a little (1-3 ore, a few coal),
// never a shortcut. Stations drop themselves when broken (classic rules), so finding one is useful.
import { BY_NAME as B } from '../blocks.js';
import { H } from './core.js';

// station -> [distance where it can first appear, distance where it reaches full odds, max odds per
// eligible spot, substitute when not allowed]. Depth (below y 48) counts as extra distance.
export const CURVE = {
  crafting_table: [0, 0, 1, null], kiln: [0, 0, 1, 'crafting_table'], composter: [0, 200, 1, null], campfire: [0, 0, 1, null], bed: [0, 0, 1, null],
  cooking_pot: [300, 800, 1, 'kiln'], smoke_oven: [400, 900, 1, 'kiln'], loom: [400, 900, 1, null], lectern: [500, 1000, 1, 'bookshelf'],
  fletching_table: [500, 1000, 1, 'crafting_table'], stonecutter: [500, 1000, 1, null], cauldron: [600, 1200, 1, null], grindstone: [600, 1200, 1, null],
  cartography_table: [600, 1200, 1, null], barrel: [0, 0, 1, null], brewing_stand: [900, 1800, 0.8, 'cauldron'],
  blast_kiln: [1000, 2000, 0.8, 'kiln'], smithing_table: [1200, 2500, 0.7, 'crafting_table'],
  anvil: [1500, 3500, 0.5, 'grindstone'], arcane_table: [1800, 4000, 0.35, 'lectern'], beacon: [5000, 10000, 0.15, null],
};
const RARE = new Set(['anvil', 'arcane_table', 'beacon']);
export const DEPTH_BONUS = (y) => (y < 48 ? Math.min(1500, (48 - y) * 25) : 0);
// some places are where rare stations are expected (castles, living smithies, deep ruins): odds x mult
const HOST_BONUS = { castle: 2.5, manor: 1.5, dungeon: 1.4, hall: 1.6, tower: 1.3, settlement: 1.6 };

export function distOf(plan) { const s = plan.site; return Math.hypot(s.x || 0, s.z || 0); }
// the block for a wanted station at (x, y, z) in this plan, honouring the curve; records what was placed
export function station(plan, name, x, y, z, o = {}) {
  const C = CURVE[name];
  const rec = n => { (plan.stations || (plan.stations = {}))[n] = (plan.stations[n] || 0) + 1; return B[n]; };
  if (!C || B[name] === undefined) return B[name] ?? null;
  const eff = distOf(plan) + DEPTH_BONUS(y);
  const [d0, d1, pmax, sub] = C;
  let p = eff < d0 ? 0 : d1 <= d0 ? 1 : Math.min(1, (eff - d0) / (d1 - d0));
  p *= Math.min(RARE.has(name) ? 0.75 : 1, pmax * (o.bonus ?? HOST_BONUS[plan.kind] ?? 1));
  if (o.living && name !== 'anvil' && name !== 'arcane_table' && name !== 'beacon') p = Math.max(p, 0.9);   // a lived-in place has its tools
  if (H(x, y, z, (plan.id * 7 + name.length * 131) | 0) < p) return rec(name);
  return sub ? station(plan, sub, x, y, z, o) : null;
}

// ---- teaching scenes ----
// each: rooms it fits, min/max room size, tier distance, and a builder that returns items [[x,y,z,block]]
// plus markers. (x0..x1, z0..z1) is the free floor patch; y the floor block; d the wall side it backs onto.
const S = (name, o) => Object.assign({ name }, o);
export const SCENES = [
  S('cold_kiln', { rooms: ['cottage', 'house', 'kitchen', 'store', 'smithy', 'cellar'], from: 0, w: 2,
    build(ctx) { const { put, x, z, y, side, mark } = ctx; const k = ctx.st('kiln', x, y + 1, z); if (!k) return false;
      put(x, y + 1, z, k); mark(x, y + 1, z, { t: 'state', type: 'kiln', slots: ctx.kilnSlots() });
      put(side[0], y + 1, side[1], ctx.st('crafting_table', side[0], y + 1, side[1])); } }),
  S('workbench', { rooms: ['cottage', 'house', 'store', 'shop', 'barracks'], from: 0, w: 2,
    build(ctx) { const { put, x, z, y, side, chest } = ctx; put(x, y + 1, z, ctx.st('crafting_table', x, y + 1, z)); chest(side[0], side[1], 'workbench'); } }),
  S('kitchen_pot', { rooms: ['kitchen', 'cottage'], from: 300, w: 2,
    build(ctx) { const { put, x, z, y, side, chest } = ctx; const p = ctx.st('cooking_pot', x, y + 1, z); if (!p || p === B.kiln) return false; put(x, y + 1, z, p); chest(side[0], side[1], 'kitchen_scene'); } }),
  S('smoke_room', { rooms: ['kitchen', 'store'], from: 400, w: 2,
    build(ctx) { const { put, x, z, y, side, mark } = ctx; const k = ctx.st('smoke_oven', x, y + 1, z); if (!k || k === B.kiln) return false; put(x, y + 1, z, k);
      mark(x, y + 1, z, { t: 'state', type: 'kiln', slots: [{ id: B.raw_meat ?? B.raw_beef, n: 1 + ctx.int(2) }, { id: B.coal, n: 1 + ctx.int(2) }, null] }); put(side[0], y + 1, side[1], B.barrel); } }),
  S('fletcher', { rooms: ['barracks', 'shop', 'store', 'armoury'], from: 500, w: 2,
    build(ctx) { const { put, x, z, y, side, chest } = ctx; const f = ctx.st('fletching_table', x, y + 1, z); if (f !== B.fletching_table) return false; put(x, y + 1, z, f); chest(side[0], side[1], 'fletcher'); } }),
  S('mason', { rooms: ['store', 'shop', 'smithy', 'cottage'], from: 500, w: 3,
    build(ctx) { const { put, x, z, y, side, P } = ctx; const s = ctx.st('stonecutter', x, y + 1, z); if (!s) return false; put(x, y + 1, z, s);
      put(side[0], y + 1, side[1], P.S.slab); put(side[2], y + 1, side[3], B.stone_bricks); put(side[2], y + 2, side[3], P.S.stair + 0); } }),
  S('weaver', { rooms: ['shop', 'bedroom', 'store'], from: 400, w: 2,
    build(ctx) { const { put, x, z, y, side, chest } = ctx; const l = ctx.st('loom', x, y + 1, z); if (!l) return false; put(x, y + 1, z, l); chest(side[0], side[1], 'weaver'); } }),
  S('compost', { rooms: ['cottage', 'store', 'house'], from: 0, w: 2,
    build(ctx) { const { put, x, z, y, side, chest } = ctx; put(x, y + 1, z, ctx.st('composter', x, y + 1, z) ?? B.barrel); chest(side[0], side[1], 'farm'); } }),
  S('brewing', { rooms: ['chapel', 'library', 'cellar', 'ritual', 'store'], from: 900, w: 2,
    build(ctx) { const { put, x, z, y, side, chest } = ctx; const b = ctx.st('brewing_stand', x, y + 1, z); if (!b) return false; put(x, y + 1, z, b); put(side[0], y + 1, side[1], ctx.st('cauldron', side[0], y + 1, side[1]) ?? B.barrel); chest(side[2], side[3], 'brewing'); } }),
  S('forge', { rooms: ['smithy', 'armoury'], from: 0, w: 3,
    build(ctx) { const { put, x, z, y, side, chest, mark } = ctx;
      const k = ctx.st('blast_kiln', x, y + 1, z); put(x, y + 1, z, k); mark(x, y + 1, z, { t: 'state', type: 'kiln', slots: ctx.kilnSlots(true) });
      const a = ctx.st('anvil', side[0], y + 1, side[1]); if (a) put(side[0], y + 1, side[1], a);
      const t = ctx.st('smithing_table', side[2], y + 1, side[3]); if (t) put(side[2], y + 1, side[3], t);
      chest(side[4], side[5], 'forge'); } }),
  S('arcane', { rooms: ['library', 'ritual', 'treasury'], from: 1800, w: 5, big: true,
    build(ctx) { const { put, x, z, y } = ctx; const t = ctx.st('arcane_table', x, y + 1, z); if (t !== B.arcane_table) return false;
      put(x, y + 1, z, t);
      // the classic ring: shelves two away, open space between (some missing in ruins)
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { if (Math.max(Math.abs(a), Math.abs(b)) !== 2 || (a === 0 && Math.abs(b) === 2)) continue; for (let q = 1; q <= 2; q++) if (!ctx.ruin || H(x + a, y + q, z + b, ctx.seed) > 0.35) put(x + a, y + q, z + b, B.bookshelf); }
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) put(x + a, y + 1, z + b, 0); } }),
  S('beacon', { rooms: ['treasury', 'ritual', 'library'], from: 4000, w: 3, big: true,
    build(ctx) { const { put, x, z, y } = ctx; const b = ctx.st('beacon', x, y + 2, z); if (b !== B.beacon) return false;
      // the old plinth: worked stone with a single iron block left under the light (the rest was carried off)
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) put(x + a, y + 1, z + c, a === 0 && c === 0 ? B.iron_block : (ctx.ruin && H(x + a, 1, z + c, ctx.seed) < 0.4 ? B.mossy_cobblestone : ctx.P.trim(x + a, y + 1, z + c)));
      put(x, y + 2, z, b); } }),
];

// scene loot (small): [item, min, max, chance]
export const SCENE_LOOT = {
  workbench: [['stick', 2, 4, 1], ['oak_planks', 2, 4, 1], ['wooden_pickaxe', 1, 1, 0.8, 'worn'], ['flint', 1, 1, 0.3]],
  kitchen_scene: [['wheat', 1, 3, 0.9], ['potato', 1, 2, 0.6], ['carrot', 1, 2, 0.6], ['bowl', 1, 2, 0.7]],
  fletcher: [['arrow', 2, 6, 1], ['feather', 1, 3, 0.8], ['flint', 1, 2, 0.8], ['stick', 1, 3, 0.6]],
  weaver: [['white_wool', 1, 3, 0.9], ['string', 1, 3, 0.8], ['banner', 1, 1, 0.3]],
  farm: [['wheat_seeds', 2, 5, 1], ['wooden_hoe', 1, 1, 0.7, 'worn'], ['bone_meal', 1, 2, 0.5], ['bucket', 1, 1, 0.15]],
  brewing: [['glass_flask', 1, 2, 0.9], ['ember_wart', 1, 2, 0.4], ['sugar', 1, 2, 0.5], ['potion', 1, 1, 0.15]],
  forge: [['iron_ore', 1, 3, 1], ['coal', 2, 4, 1], ['iron_ingot', 1, 1, 0.3], ['stone_pickaxe', 1, 1, 0.5, 'worn']],
};

// try to set one scene in a room. room: {x0,z0,x1,z1,y,h}; used: Set of 'x,z' taken; returns name or null
export function teachIn(plan, room, type, story, rng, put, used, chestAt, P) {
  const w = room.x1 - room.x0 + 1, d = room.z1 - room.z0 + 1;
  const cands = SCENES.filter(s => s.rooms.includes(type) && Math.min(w, d) >= (s.big ? s.w : 2) && Math.max(w, d) >= s.w);
  const force = (plan.forceTeach || []).filter(n => !(plan.teach || []).some(t => t.name === n));
  if (!cands.length || (rng.f() > (story.living ? 0.6 : 0.45) && !cands.some(c => force.includes(c.name)))) return null;
  rng.shuffle(cands);
  cands.sort((a, b) => (force.includes(b.name) ? 1 : 0) - (force.includes(a.name) ? 1 : 0));
  const free = (x, z) => x >= room.x0 && x <= room.x1 && z >= room.z0 && z <= room.z1 && !used.has(x + ',' + z);
  for (const sc of cands) {
    // a spot: big scenes in the middle, others along a wall with neighbours along it
    const spots = [];
    if (sc.big) spots.push([(room.x0 + room.x1) >> 1, (room.z0 + room.z1) >> 1, 0, 1]);
    else { for (let x = room.x0; x <= room.x1; x++) { spots.push([x, room.z0, 1, 0]); spots.push([x, room.z1, 1, 0]); } for (let z = room.z0; z <= room.z1; z++) { spots.push([room.x0, z, 0, 1]); spots.push([room.x1, z, 0, 1]); } rng.shuffle(spots); }
    for (const [x, z, ax, az] of spots.slice(0, 8)) {
      const side = [x + ax, z + az, x - ax, z - az, x + 2 * ax, z + 2 * az];
      const need = sc.big ? [[x, z]] : [[x, z], [side[0], side[1]], [side[2], side[3]]];
      if (!need.every(([a, b]) => free(a, b))) continue;
      const items = [], marks = [];
      const ctx = { x, z, y: room.y, side, P, ruin: !story.living, seed: P.seed,
        put: (a, q, b, blk) => { if (blk !== null && blk !== undefined) items.push([a, q, b, blk]); },
        mark: (a, q, b, m) => marks.push([a, q, b, m]),
        chest: (a, b, table) => { if (!free(a, b)) return; const blk = chestAt(a, b, table); if (blk) items.push([a, room.y + 1, b, blk]); },
        st: (n, a, q, b) => station(plan, n, a, q, b, { living: story.living }),
        int: (n) => Math.floor(H(x, room.y, z, P.seed + n * 17) * (n + 1)),
        kilnSlots: (forge) => { const ore = H(x, 1, z, P.seed) < 0.7 ? (B.iron_ore) : (B.raw_iron ?? B.iron_ore), h = H(x, 2, z, P.seed);
          // cold: ore in, fuel beside (or in); half-smelted: one ingot waiting in the output
          return h < 0.5 ? [{ id: ore, n: 1 + Math.floor(H(x, 3, z, P.seed) * 3) }, { id: B.coal, n: 1 + Math.floor(H(x, 4, z, P.seed) * 3) }, null]
            : [{ id: ore, n: 1 }, null, { id: B.iron_ingot, n: 1 + (forge && H(x, 5, z, P.seed) < 0.2 ? 1 : 0) }]; },
      };
      if (sc.build(ctx) === false) continue;
      for (const it of items) used.add(it[0] + ',' + it[2]);
      for (const [a, b] of need) used.add(a + ',' + b);
      for (const [a, q, b, m] of marks) plan.mark(a, q, b, m);
      (plan.teach || (plan.teach = [])).push({ name: sc.name, x, y: room.y + 1, z, story: story.event || story.fate });
      return { name: sc.name, items };
    }
  }
  return null;
}
