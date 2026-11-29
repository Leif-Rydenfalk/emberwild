// The economy round a structure (Leif 2026-11-28: "one structure is not enough: it must have a whole economy around it: wagons
// and horses and stables and farms with animals and mines and everything you need in a settlement"). Farms with crops and an
// irrigation channel, pens with animals (spawn markers the parity populate system turns into livestock), stables with horses,
// hen coops, wagons and carts, mine mouths with rails and a cart, workshops of every trade (buildings.js types), a market, walls
// and gates by class. Every op reads only the voxel it writes and finds its ground through c.ground (section cut == full build).
import { BY_NAME as B } from '../blocks.js';
import { DIRS, H, Rand } from './core.js';
import { makePalette, biomeGroup } from './palette.js';
import { derive } from './params.js';
import { buildType, marketStall, STALL_GOODS } from './buildings.js';
import { pickAt } from './style.js';
import { lampPost, wellInfinite, CLEAR } from './beauty.js';

const b = (n, f) => (B[n] !== undefined ? B[n] : f);
export const ANIMALS = { cow: 2, sheep: 3, pig: 2, chicken: 3, goat: 1, horse: 1.5, rabbit: 0.5 };

// ---- a typed building (params.js / buildings.js grammar) at (x, z) with its door toward `face` ----
export function typedBuilding(plan, type, x, z, face, ctx, extra = {}) {
  const { T, P, biome, story, living, seed, surf, cls, wealth } = ctx, r2 = new Rand((ctx.salt * 17 + x * 131 + z * 7) | 0, 7402, seed);
  const p = derive(type, { cls: cls || 'village', wealth: wealth ?? (living ? 0.5 : 0.35), ward: 'green', group: biomeGroup(biome), edge: 0.7 }, r2.sub(1));
  Object.assign(p, extra); if (extra.yard) p.yard = extra.yard.slice(); if (extra.yd !== undefined) p.yd = extra.yd;
  const door = face, [ddx, ddz] = DIRS[door];
  const fw = door < 2 ? p.d : p.w, fd = door < 2 ? p.w : p.d, yd = p.yd || 0;
  // the building at the front of its plot, the yard behind (away from the face)
  const x0 = x - (fw >> 1) + (ddx ? Math.round(ddx * yd / 2) : 0), z0 = z - (fd >> 1) + (ddz ? Math.round(ddz * yd / 2) : 0);
  const bx = [x0, z0, x0 + fw - 1, z0 + fd - 1];
  const plot = { b: bx, door, x0: Math.min(bx[0], ddx > 0 ? bx[0] - yd : bx[0]), x1: Math.max(bx[2], ddx < 0 ? bx[2] + yd : bx[2]), z0: Math.min(bx[1], ddz > 0 ? bx[1] - yd : bx[1]), z1: Math.max(bx[3], ddz < 0 ? bx[3] + yd : bx[3]) };
  // the core's materials where they are palette families (an empire palette names its own stones: those fall back to the biome's)
  const STONES = ['grey', 'rubble', 'dusk', 'sand', 'mud', 'brick', 'keeper'], WOODS = ['oak', 'birch', 'pine', 'dusk', 'amber', 'canopy'], ROOFS = ['slate', 'clay', 'thatch', 'shingle', 'stone', 'flat', 'copper'];
  const HP = makePalette(r2.sub(2), biome, story, { stone: STONES.includes(ctx.stoneK || P.stoneK) ? (ctx.stoneK || P.stoneK) : undefined, wood: r2.chance(0.8) && WOODS.includes(P.woodK) ? P.woodK : undefined, roof: r2.chance(0.7) && ROOFS.includes(P.roofK) ? P.roofK : undefined });
  const hs = [T.ground(bx[0], bx[1]), T.ground(bx[2], bx[1]), T.ground(bx[0], bx[3]), T.ground(bx[2], bx[3]), T.ground(x, z)].sort((a, c) => a - c);
  const rec = buildType(plan, plot, p, { P: HP, biome, story, rng: r2.sub(3), seed: HP.seed, surf, y: hs[2], T, work: living ? (p.work?.[0] ? B[p.work[0]] : null) : null });
  rec.type = type; rec.plot = plot; rec.params = p;
  return rec;
}
// half extent of a typed building's plot (for reservation before it is built)
export function typedHalf(type) { const t = { stable: 9, barn: 9, farmhouse: 8, smithy: 7, carpenter: 8, cooper: 6, tannery: 8, masons_yard: 8, windmill: 5, granary: 5, bakery: 6, weaver: 6, potter: 6, butcher: 6, apiary: 5, chapel: 9, watchtower: 4, cottage: 6, hut: 4, longhouse: 8, tavern: 8, inn: 10, warehouse: 8, brewery: 8 }; return t[type] ?? 7; }

// ---- an animal pen: a fence ring with a gate, a trough, straw, a shelter in one corner; the animals as a spawn marker ----
export function pen(plan, x0, z0, x1, z1, S, salt, o = {}) {
  const T = plan.T, cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1, animal = o.animal || 'sheep', n = o.n ?? 2 + Math.floor(H(cx, 91, cz, salt) * 3), gateSide = Math.floor(H(cx, 92, cz, salt) * 4);
  const [gx, gz] = DIRS[gateSide], gateAt = gx ? [gx > 0 ? x1 : x0, cz] : [cx, gz > 0 ? z1 : z0];
  const shelter = o.shelter ?? (x1 - x0 >= 6 && z1 - z0 >= 5), fence = S.fence, living = S.living;
  plan.op(x0, -64, z0, x1, 400, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
    if (c.wet(x, z)) return;
    const g = c.ground(x, z), edge = x === x0 || x === x1 || z === z0 || z === z1;
    for (let q = g + 1; q <= g + 2; q++) { const v = c.get(x, q, z); if (v > 0 && CLEAR().has(v)) c.set(x, q, z, 0); }
    if (edge) { if (x === gateAt[0] && z === gateAt[1]) { c.soft(x, g + 1, z, living ? (S.gate || fence) : 0); return; } if (living || H(x, 93, z, salt) > 0.3) c.soft(x, g + 1, z, fence); return; }
    const u = H(x, 94, z, salt);
    if (S.evil) { if (u < 0.5) c.set(x, g, z, pickAt(S.ground, x, 95, z, salt) || B.coarse_dirt); if (u > 0.93) c.soft(x, g + 1, z, pickAt(S.bones, x, 96, z, salt)); return; }
    if (u < 0.12) c.set(x, g, z, B.coarse_dirt ?? B.dirt);   // trampled ground
    else if (u < 0.17 && living) c.soft(x, g + 1, z, B.straw_bale);
    // the shelter: a lean-to of posts and a slab roof in the far corner
    if (shelter && x >= x1 - 3 && x <= x1 - 1 && z >= z1 - 3 && z <= z1 - 1) { if ((x === x1 - 3 || x === x1 - 1) && (z === z1 - 3 || z === z1 - 1)) { c.soft(x, g + 1, z, S.post); c.soft(x, g + 2, z, S.post); } c.soft(x, g + 3, z, S.slab); if (x === x1 - 2 && z === z1 - 2 && living) c.soft(x, g + 1, z, B.straw_bale); }
    if (x === x0 + 1 && z === z0 + 1 && living) c.soft(x, g + 1, z, B.water_trough ?? B.cauldron ?? 0);
  }), 2);
  if (living && !S.evil) plan.mark(cx, T.ground(cx, cz) + 1, cz, { t: 'spawn', mob: animal, n, passive: true });
  (plan.pens || (plan.pens = [])).push({ x0, z0, x1, z1, animal, n: living ? n : 0 });
}

// ---- a hen coop: a raised hutch on posts (planks, a slab roof, a ramp) in a small fenced run ----
export function coop(plan, x, z, S, salt) {
  const T = plan.T, r = 3, living = S.living;
  plan.op(x - r, -64, z - r, x + r, 400, z + r, c => c.cols(x - r, z - r, x + r, z + r, (a, b2) => {
    if (c.wet(a, b2)) return;
    const g = c.ground(a, b2), edge = Math.abs(a - x) === r || Math.abs(b2 - z) === r;
    for (let q = g + 1; q <= g + 2; q++) { const v = c.get(a, q, b2); if (v > 0 && CLEAR().has(v)) c.set(a, q, b2, 0); }
    if (edge) { if (!(a === x && b2 === z + r) && (living || H(a, 97, b2, salt) > 0.3)) c.soft(a, g + 1, b2, S.fence); return; }
    const hut = Math.abs(a - x) <= 1 && b2 <= z - 1 && b2 >= z - 2;
    if (hut) { c.soft(a, g + 1, b2, S.post); c.soft(a, g + 2, b2, S.planks); c.soft(a, g + 3, b2, (a === x && b2 === z - 1) ? 0 : S.planks); c.soft(a, g + 4, b2, S.slab); if (a === x && b2 === z - 1) c.soft(a, g + 3, b2, living ? b('straw_bale', S.planks) : 0); }
    else if (a === x && b2 === z) c.soft(a, g + 1, b2, 100 + 3);   // the ramp (a stair up to the hutch)
    else if (H(a, 98, b2, salt) < 0.15 && living) c.soft(a, g + 1, b2, b('straw_bale', 0));
  }), 2);
  if (living && !S.evil) plan.mark(x + 1, T.ground(x + 1, z + 1) + 1, z + 1, { t: 'spawn', mob: 'chicken', n: 3 + Math.floor(H(x, 99, z, salt) * 3), passive: true });
}

// ---- a wagon: four wheels, a plank bed with fenced sides, a shaft forward, its load (hay, barrels, sacks, planks, a wool canopy on a
// covered wagon). A broken wagon in dead places: a wheel off, planks gone. axisX: the wagon points along x. ----
export function wagon(plan, x, z, axisX, S, salt, o = {}) {
  const T = plan.T, g0 = T.ground(x, z), living = S.living, kind = o.kind || ['hay', 'barrels', 'covered', 'planks', 'stone'][Math.floor(H(x, 101, z, salt) * 5)];
  const wheel = axisX ? b('wagon_wheel_z', 0) : b('wagon_wheel_x', 0), broken = !living && H(x, 102, z, salt) < 0.6;
  const L = 2, Wd = 1;   // half length along the axis (cells -L..L -> 5 long incl. shaft), half width
  const at = (k, s) => axisX ? [x + k, z + s] : [x + s, z + k];
  plan.op(x - 3, g0 - 4, z - 3, x + 3, g0 + 5, z + 3, c => {
    const y = c.ground(x, z) + 1;
    const wet = c.wet(x, z); if (wet) return;
    // wheels at the sides, bed between them, sides on the bed, the shaft forward
    for (const k of [-1, 1]) for (const s of [-Wd - 1, Wd + 1]) { if (broken && k === 1 && s > 0) continue; const [a, b2] = at(k, s); c.soft(a, y, b2, wheel); }
    for (let k = -L; k <= L - 1; k++) for (let s = -Wd; s <= Wd; s++) { const [a, b2] = at(k, s); if (broken && H(a, 103, b2, salt) < 0.3) continue; c.soft(a, y, b2, S.planks); }
    for (let k = -L; k <= L - 1; k++) for (const s of [-Wd, Wd]) { const [a, b2] = at(k, s); if (kind !== 'covered' && (living || H(a, 104, b2, salt) < 0.6)) c.soft(a, y + 1, b2, S.fence); }
    for (const k of [L, L + 1]) { const [a, b2] = at(k, 0); c.soft(a, y, b2, S.fence); }
    // the load
    const load = kind === 'hay' ? b('straw_bale', S.planks) : kind === 'barrels' ? B.barrel : kind === 'planks' ? S.planks : kind === 'stone' ? S.rough(x, y, z) : 0;
    if (load && (living || !broken)) for (let k = -L + 1; k <= L - 2; k++) { const [a, b2] = at(k, 0); c.soft(a, y + 1, b2, load); if (kind === 'hay' && H(a, 105, b2, salt) < 0.5) c.soft(a, y + 2, b2, load); }
    if (kind === 'covered') { const cloth = S.evil ? B.black_wool : [B.white_wool, B.white_wool, B.red_wool, B.brown_wool ?? B.white_wool][Math.floor(H(x, 106, z, salt) * 4)]; for (let k = -L; k <= L - 1; k++) { for (const s of [-Wd, Wd]) { const [a, b2] = at(k, s); c.soft(a, y + 1, b2, cloth); c.soft(a, y + 2, b2, cloth); } const [a, b2] = at(k, 0); c.soft(a, y + 3, b2, cloth); if (!living && H(a, 107, b2, salt) < 0.4) c.set(a, y + 3, b2, 0); } }
    if (S.evil) { const [a, b2] = at(-L, 0); c.soft(a, y + 1, b2, pickAt(S.bones, a, 1, b2, salt)); }
  }, 2);
  (plan.wagons || (plan.wagons = [])).push({ x, z, kind, axisX, broken });
}

// ---- hitching posts and a trough by a stable door ----
export function hitching(plan, x, z, axisX, S, salt) {
  plan.op(x - 2, -64, z - 2, x + 2, 400, z + 2, c => {
    for (let k = -1; k <= 1; k++) { const a = axisX ? x + k : x, b2 = axisX ? z : z + k, g = c.ground(a, b2); if (c.wet(a, b2)) continue; c.soft(a, g + 1, b2, S.post); if (k === 0) c.soft(a, g + 2, b2, S.post); }
    const a = axisX ? x : x + 1, b2 = axisX ? z + 1 : z, g = c.ground(a, b2); if (!c.wet(a, b2) && S.living) c.soft(a, g + 1, b2, B.water_trough ?? B.cauldron ?? 0);
  }, 2);
}

// ---- a stable: the barn building with its yard pen, horses in the pen, hitching posts, a wagon, hay ----
export function stable(plan, x, z, face, S, ctx) {
  const rec = typedBuilding(plan, 'stable', x, z, face, ctx, { yard: ['pen'], yd: 6 });
  const [ddx, ddz] = DIRS[face], T = plan.T;
  // the yard lies behind the building (away from the face): horses stand there
  const yx = ddx ? (ddx > 0 ? rec.x0 - 4 : rec.x1 + 4) : (rec.x0 + rec.x1) >> 1, yz = ddz ? (ddz > 0 ? rec.z0 - 4 : rec.z1 + 4) : (rec.z0 + rec.z1) >> 1;
  if (S.living && !S.evil) plan.mark(yx, T.ground(yx, yz) + 1, yz, { t: 'spawn', mob: 'horse', n: 2 + Math.floor(H(x, 108, z, ctx.salt) * 3), passive: true });
  if (S.evil && S.living) plan.mark(yx, T.ground(yx, yz) + 1, yz, { t: 'spawn', mob: 'horse', n: 1 + Math.floor(H(x, 108, z, ctx.salt) * 2), passive: true });
  // in front: hitching posts to one side of the door, a wagon to the other
  const fx = ddx ? (ddx > 0 ? rec.x1 + 3 : rec.x0 - 3) : (rec.x0 + rec.x1) >> 1, fz = ddz ? (ddz > 0 ? rec.z1 + 3 : rec.z0 - 3) : (rec.z0 + rec.z1) >> 1;
  const sx = ddx ? 0 : 1, sz = ddz ? 0 : 1;
  hitching(plan, fx + sx * 3, fz + sz * 3, !!ddz, S, ctx.salt);
  wagon(plan, fx - sx * 4, fz - sz * 4, !!ddx, S, ctx.salt, { kind: H(x, 109, z, ctx.salt) < 0.5 ? 'hay' : 'covered' });
  if (S.living && H(x, 110, z, ctx.salt) < 0.5) plan.mark(fx - sx * 4 + (ddx ? ddx * 3 : 0), T.ground(fx, fz) + 1, fz - sz * 4 + (ddz ? ddz * 3 : 0), { t: 'cart', cart: 'mine_cart', load: 'wheat' });
  (plan.stables || (plan.stables = [])).push({ x, z, horses: S.living ? 2 : 0 });
  return rec;
}

// ---- a farm: a field (or two) of crops with a water channel down the middle (irrigation: a line of sources), a scarecrow,
// haystacks, a composter, pumpkins and melons on the headland, cane by water. Evil: blighted earth, dead stalks, bones. ----
const CROPS = [['wheat_', 4], ['carrots_', 4], ['potatoes_', 4], ['beetroots_', 4], ['wheat_', 4]];
export function farm(plan, cx, cz, S, salt, o = {}) {
  const fw = o.fw ?? 4 + Math.floor(H(cx, 111, cz, salt) * 4), fd = o.fd ?? 5 + Math.floor(H(cx, 112, cz, salt) * 5), alongX = H(cx, 113, cz, salt) < 0.5;
  const x0 = cx - fw, x1 = cx + fw, z0 = cz - fd, z1 = cz + fd, living = S.living;
  const crop = CROPS[Math.floor(H(cx, 114, cz, salt) * CROPS.length)], gourd = H(cx, 115, cz, salt) < 0.5 ? b('pumpkin', 0) : b('melon', 0);
  plan.op(x0, -64, z0, x1, 400, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
    if (c.wet(x, z)) return;
    const g = c.ground(x, z), edge = x === x0 || x === x1 || z === z0 || z === z1;
    for (let q = g + 1; q <= g + 3; q++) c.set(x, q, z, 0);
    if (edge) { c.set(x, g, z, S.log); if ((living || S.evil) && (x + z) % 3 === 0) c.set(x, g + 1, z, S.evil ? (H(x, 116, z, salt) < 0.3 ? (S.skull || S.fence) : S.fence) : S.fence); return; }
    const channel = alongX ? z === cz : x === cx, headland = alongX ? (x === x0 + 1 || x === x1 - 1) : (z === z0 + 1 || z === z1 - 1);
    if (S.evil) { c.set(x, g, z, channel ? (b('soul_silt', B.dirt)) : pickAt(S.ground, x, 117, z, salt) || B.coarse_dirt); const u = H(x, 118, z, salt); if (u < 0.3) c.set(x, g + 1, z, pickAt(S.deadPlants, x, 119, z, salt)); else if (u < 0.36) c.set(x, g + 1, z, pickAt(S.bones, x, 120, z, salt)); else if (u < 0.4) c.set(x, g + 1, z, B.wheat_0 ?? 0); return; }
    if (channel) { c.set(x, g, z, B.water); return; }
    if (headland && gourd) { c.set(x, g, z, B.farmland); if (living && H(x, 121, z, salt) < 0.5) c.set(x, g + 1, z, gourd); return; }
    if (living) { c.set(x, g, z, B.farmland); const st = 1 + Math.floor(H(x, 122, z, salt) * 3); c.set(x, g + 1, z, B[crop[0] + st] ?? B.wheat_1); }
    else { const tilled = H(x, 123, z, salt) < 0.55; c.set(x, g, z, tilled ? B.farmland : B.dirt); const h = H(x, 124, z, salt); if (h < 0.12 && tilled) c.set(x, g + 1, z, B[crop[0] + '0'] ?? 0); else if (h < 0.35) c.set(x, g + 1, z, B.tall_grass ?? 0); }
  }), 1);
  // the headland furniture: a scarecrow, haystacks, a composter, a water barrel
  const hx = alongX ? x1 + 2 : cx, hz = alongX ? cz : z1 + 2;
  plan.op(hx - 3, -64, hz - 3, hx + 3, 400, hz + 3, c => {
    if (!c.wet(hx, hz)) { const g = c.ground(hx, hz); c.soft(hx, g + 1, hz, S.post); c.soft(hx, g + 2, hz, S.post); c.soft(hx, g + 3, hz, S.evil ? (S.skull || 0) : (b('carved_pumpkin', b('pumpkin', B.straw_bale)))); c.soft(hx + 1, g + 3, hz, S.post); c.soft(hx - 1, g + 3, hz, S.post); }
    for (const [a, b2] of [[2, 1], [2, 2], [3, 1], [-2, 2]]) { const x = hx + a, z = hz + b2; if (c.wet(x, z)) continue; const g = c.ground(x, z); if (S.evil) { if (H(x, 125, z, salt) < 0.5) c.soft(x, g + 1, z, pickAt(S.bones, x, 2, z, salt)); continue; } if (living || H(x, 125, z, salt) < 0.5) c.soft(x, g + 1, z, B.straw_bale); if (living && H(x, 126, z, salt) < 0.4) c.soft(x, g + 2, z, B.straw_bale); }
    if (living && !S.evil) { const x = hx - 2, z = hz - 1; if (!c.wet(x, z)) { const g = c.ground(x, z); c.soft(x, g + 1, z, b('composter', B.barrel)); c.soft(x - 1, g + 1, z, B.barrel); } }
  }, 2);
  (plan.farms || (plan.farms = [])).push({ x0, z0, x1, z1, crop: crop[0].replace('_', ''), living });
  return { x0, z0, x1, z1 };
}

// ---- a mine mouth: where the ground rises in `facing`, a timbered adit bores into the hill with rails on the floor, lamps, a cart
// (marker: the vehicles system spawns it), timber frames every 3; on flat ground a shaft headframe with a windlass instead. Round
// it: a spoil heap, stacked ore, a tool shed of barrels, rails running out to a loading bay. ----
export function mineMouth(plan, x, z, facing, S, salt, o = {}) {
  const T = plan.T, [fx, fz] = DIRS[facing], y = T.ground(x, z), rail = b('mine_track', 0), post = S.log, beam = S.planks, living = S.living;
  const L = o.len ?? 10 + Math.floor(H(x, 131, z, salt) * 6), seam = [B.coal_ore, B.iron_ore, b('copper_ore', B.iron_ore), B.gold_ore].filter(v => v !== undefined)[Math.floor(H(x, 132, z, salt) * 4) % 4];
  // does the hill rise? the ground L cells in should stand 4+ above the mouth
  const hill = T.ground(x + fx * L, z + fz * L) >= y + 4 && T.ground(x + fx * (L >> 1), z + fz * (L >> 1)) >= y + 2;
  const sx = fz !== 0 ? 1 : 0, sz = fx !== 0 ? 1 : 0;
  const X0 = Math.min(x - sx * 3, x + fx * L - sx * 3, x - fx * 5), X1 = Math.max(x + sx * 3, x + fx * L + sx * 3, x - fx * 5), Z0 = Math.min(z - sz * 3, z + fz * L - sz * 3, z - fz * 5), Z1 = Math.max(z + sz * 3, z + fz * L + sz * 3, z - fz * 5);
  if (hill) {
    plan.op(X0, y - 3, Z0, X1, y + 40, Z1, c => {
      for (let t = -4; t <= L; t++) for (let s = -2; s <= 2; s++) {
        const px = x + fx * t + sx * s, pz = z + fz * t + sz * s, g = c.ground(px, pz), inHill = g >= y + 3 && t >= 0;
        const wall = Math.abs(s) === 2, frame = t >= 0 && t % 3 === 0;
        if (t < 0) {   // the cut terrace before the mouth: rails out to the bay
          if (c.wet(px, pz)) continue;
          for (let q = Math.max(g + 1, y - 3); q <= y; q++) c.set(px, q, pz, S.rough(px, q, pz)); c.set(px, y, pz, Math.abs(s) <= 1 ? S.rough(px, y, pz) : B.gravel);
          for (let q = y + 1; q <= Math.max(y + 3, g + 1); q++) c.set(px, q, pz, 0);
          if (s === 0 && rail) c.set(px, y + 1, pz, rail);
          continue;
        }
        if (!inHill) {   // an open cut where the hill has not risen yet: a timber frame stands free
          if (wall) { if (frame) for (let q = 1; q <= 3; q++) c.set(px, y + q, pz, post); }
          else { for (let q = y + 1; q <= y + 3; q++) c.set(px, q, pz, 0); if (frame) c.set(px, y + 4, pz, beam); c.set(px, y, pz, s === 0 ? S.rough(px, y, pz) : S.rough(px, y, pz)); if (s === 0 && rail) c.set(px, y + 1, pz, rail); }
          continue;
        }
        if (wall) { for (let q = 1; q <= 3; q++) c.set(px, y + q, pz, frame ? post : S.rough(px, y + q, pz)); c.set(px, y + 4, pz, frame ? beam : S.rough(px, y + 4, pz)); continue; }
        c.set(px, y, pz, H(px, 133, pz, salt) < 0.15 ? seam : S.rough(px, y, pz));
        for (let q = 1; q <= 3; q++) c.set(px, y + q, pz, 0);
        c.set(px, y + 4, pz, frame ? beam : (H(px, 134, pz, salt) < 0.1 ? seam : S.rough(px, y + 4, pz)));
        if (s === 0 && rail && (living || H(px, 135, pz, salt) > 0.2)) c.set(px, y + 1, pz, rail);
        if (frame && s === 1 && t > 0) c.set(px, y + 3, pz, living ? (S.lamp || B.torch) : (H(px, 136, pz, salt) < 0.3 ? B.torch : 0));
        if (t === L && Math.abs(s) <= 1) { c.set(px, y + 1, pz, H(px, 137, pz, salt) < 0.5 ? seam : S.rough(px, y + 1, pz)); c.set(px, y + 2, pz, seam); c.set(px, y + 3, pz, S.rough(px, y + 3, pz)); }   // the working face
      }
    }, 1);
    if (rail) plan.mark(x + fx * 2, y + 1, z + fz * 2, { t: 'cart', cart: H(x, 138, z, salt) < 0.4 ? 'chest_cart' : 'mine_cart', ore: 'seam', table: 'mine' });
    (plan.under || (plan.under = [])).push({ name: 'mine_mouth', entry: [x - fx, y + 1, z - fz], targets: [[x + fx * (L - 1), y + 1, z + fz * (L - 1)]] });
  } else {
    // a shaft with a headframe: four legs, a windlass beam, a little roof; the shaft drops 8-14 with a ladder
    const depth = 8 + Math.floor(H(x, 139, z, salt) * 7);
    plan.op(x - 3, y - depth - 2, z - 3, x + 3, y + 7, z + 3, c => {
      for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) { const rim = a || b2; for (let q = y - depth; q <= y; q++) c.set(x + a, q, z + b2, rim ? S.rough(x + a, q, z + b2) : 0); if (!rim) { c.set(x, y - depth - 1, z, S.rough(x, y, z)); for (let q = y - depth; q <= y + 1; q++) c.set(x, q, z, B.ladder); } }
      for (const [a, b2] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) { const g = c.ground(x + a, z + b2); for (let q = g + 1; q <= y + 5; q++) c.set(x + a, q, z + b2, post); }
      for (let a = -2; a <= 2; a++) { c.set(x + a, y + 5, z, beam); c.set(x + a, y + 6, z - 1, S.slab); c.set(x + a, y + 6, z, S.slab); c.set(x + a, y + 6, z + 1, S.slab); }
      c.set(x, y + 4, z, B.iron_chain ?? post); c.set(x, y + 3, z, B.iron_chain ?? post);
      if (rail) for (let t = 2; t <= 5; t++) { const px = x + fx * t, pz = z + fz * t, g = c.ground(px, pz); if (!c.wet(px, pz)) { c.set(px, g, pz, S.rough(px, g, pz)); c.set(px, g + 1, pz, rail); } }
    }, 1);
    (plan.under || (plan.under = [])).push({ name: 'mine_shaft', entry: [x, y + 1, z], targets: [[x, y - depth + 1, z]] });
  }
  // round the mouth: a spoil heap, stacked ore, a shed of barrels, a lamp
  const bx = x - fx * 3 + sx * 4, bz = z - fz * 3 + sz * 4;
  plan.op(bx - 4, -64, bz - 4, bx + 4, 400, bz + 4, c => {
    for (let a = -2; a <= 2; a++) for (let b2 = -2; b2 <= 2; b2++) { const px = bx + a, pz = bz + b2; if (c.wet(px, pz)) continue; const d = Math.hypot(a, b2), g = c.ground(px, pz); if (d > 2.3) continue; const hh = Math.max(0, Math.round(2.2 - d)); for (let q = 1; q <= hh; q++) c.soft(px, g + q, pz, H(px, q, pz, salt) < 0.2 ? seam : B.gravel); }
    for (const [a, b2] of [[3, -2], [3, -1], [4, -2]]) { const px = bx + a, pz = bz + b2; if (c.wet(px, pz)) continue; const g = c.ground(px, pz); c.soft(px, g + 1, pz, H(px, 141, pz, salt) < 0.5 ? B.barrel : seam); }
  }, 2);
  if (S.lamp) lampPost(plan, x - fx * 2 - sx * 3, z - fz * 2 - sz * 3, S, salt, { variant: 1, dir: facing });
  (plan.mines || (plan.mines = [])).push({ x, z, facing, hill, seam });
  return { hill };
}

// ---- a market: stalls round a small square with a well (or a statue) in the middle, crates, a notice post, lamps ----
export function market(plan, cx, cz, r, S, P, salt, o = {}) {
  const T = plan.T, living = S.living, goods = Object.keys(STALL_GOODS), n = o.n ?? 3 + Math.floor(H(cx, 151, cz, salt) * 4);
  const wools = ['red_wool', 'yellow_wool', 'blue_wool', 'white_wool', 'green_wool', 'orange_wool'].map(k => B[k]).filter(v => v !== undefined);
  // the square's floor
  plan.op(cx - r, -64, cz - r, cx + r, 400, cz + r, c => c.cols(cx - r, cz - r, cx + r, cz + r, (x, z) => { if (c.wet(x, z)) return; const d = Math.hypot(x - cx, z - cz); if (d > r + 0.3) return; const g = c.ground(x, z); for (let q = g + 1; q <= g + 2; q++) { const v = c.get(x, q, z); if (v > 0 && CLEAR().has(v)) c.set(x, q, z, 0); } const h = H(x, 152, z, salt); c.set(x, g, z, h < S.pathMix[0] ? S.path[0] : h < S.pathMix[1] ? S.path[1] : S.path[2]); }), 1);
  for (let k = 0; k < n; k++) {
    const a = k / n * 6.283 + H(k, 153, cx, salt) * 0.4, sx = Math.round(cx + Math.cos(a) * (r - 2)), sz = Math.round(cz + Math.sin(a) * (r - 2));
    if (T.water(sx, sz) > T.ground(sx, sz)) continue;
    const kind = goods[Math.floor(H(sx, 154, sz, salt) * goods.length)], awn = S.evil ? B.black_wool : wools[Math.floor(H(sx, 155, sz, salt) * wools.length)];
    marketStall(plan, sx, sz, T.ground(sx, sz), Math.abs(Math.cos(a)) < 0.7, kind, P, living && !S.evil, awn, salt + k);
    (plan.stalls || (plan.stalls = [])).push({ x: sx, z: sz, goods: kind });
  }
  if (o.well ?? true) wellInfinite(plan, cx, cz, T.ground(cx, cz), S, salt);
  if (S.lamp) for (const [a, b2] of [[r - 1, 0], [-r + 1, 0]]) lampPost(plan, cx + a, cz + b2, S, salt, { variant: 3 });
  if (B.road_signpost !== undefined) plan.op(cx + 1, -64, cz + r - 1, cx + 1, 400, cz + r - 1, c => { const g = c.ground(cx + 1, cz + r - 1); c.soft(cx + 1, g + 1, cz + r - 1, S.post); c.soft(cx + 1, g + 2, cz + r - 1, B.road_signpost); }, 2);
}

// ---- an enclosure round a settlement by class: a peasant palisade of logs, a good low stone wall with hedges, a royal brick wall with
// pillars and lamps, the dark's stakes with iron bars, skulls and black banners. Gaps where `gaps` (angles) say the lanes leave,
// a gate (two pillars, a lintel, banners, lamps) at each. ----
export function enclosure(plan, cx, cz, R, S, salt, gaps = [], o = {}) {
  const T = plan.T, kind = o.kind || (S.royal ? 'brick' : S.evil ? 'stakes' : S.peasant ? 'palisade' : 'lowwall');
  const gapAt = a => gaps.some(g => Math.abs(((a - g + 9.42) % 6.283) - 3.14) < (o.gapW ?? 0.12));
  const steps = Math.round(R * 7);
  plan.op(cx - R - 1, -64, cz - R - 1, cx + R + 1, 400, cz + R + 1, c => {
    let last = null;
    for (let k = 0; k < steps; k++) {
      const a = k / steps * 6.283, x = Math.round(cx + Math.cos(a) * R), z = Math.round(cz + Math.sin(a) * R);
      if (last && last[0] === x && last[1] === z) continue; last = [x, z];
      if (gapAt(a) || c.wet(x, z)) continue;   // (no clip test here: a point's writes clip themselves, so every cut agrees)
      const g = c.ground(x, z), u = H(x, 161, z, salt), pillar = k % 9 === 0;
      for (let q = g + 1; q <= g + 4; q++) { const v = c.get(x, q, z); if (v > 0 && CLEAR().has(v)) c.set(x, q, z, 0); }
      if (kind === 'palisade') { const hh = 3 + (u < 0.3 ? 1 : 0); for (let q = 1; q <= hh; q++) if (S.living || H(x, q, z, salt) > 0.3) c.set(x, g + q, z, q === hh ? S.fence : S.log); }
      else if (kind === 'lowwall') { c.set(x, g + 1, z, S.wall); if (pillar) { c.set(x, g + 1, z, S.trim(x, g + 1, z)); c.set(x, g + 2, z, S.wall); if (k % 18 === 0) c.set(x, g + 3, z, S.lamp || 0); } else if (u < 0.3 && S.hedge) c.set(x, g + 2, z, S.hedge); }
      else if (kind === 'brick') { for (let q = 1; q <= 3; q++) c.set(x, g + q, z, pillar ? S.trim(x, g + q, z) : (S.living || H(x, q, z, salt) > 0.15) ? S.stone(x, g + q, z) : 0); c.set(x, g + 4, z, pillar ? (k % 18 === 0 && S.lamp ? S.lamp : S.trim(x, g + 4, z)) : (u < 0.5 ? S.wall : 0)); }
      else { const hh = 2 + (u < 0.5 ? 1 : 0); for (let q = 1; q <= hh; q++) c.set(x, g + q, z, q === hh && u < 0.4 ? (S.cage || S.fence) : S.log); if (pillar) c.set(x, g + hh + 1, z, S.skull || S.fence); else if (u > 0.85 && S.bones.length) c.soft(x, g + hh + 1, z, pickAt(S.bones, x, 1, z, salt)); if (k % 14 === 7) { c.set(x, g + hh + 1, z, S.banner(Math.abs(Math.cos(a)) < 0.7)); } }
    }
  }, 1);
  // gates at the gaps
  for (const ga of gaps) {
    const gx = Math.round(cx + Math.cos(ga) * R), gz = Math.round(cz + Math.sin(ga) * R), alongX = Math.abs(Math.cos(ga)) < 0.7;
    gate(plan, gx, gz, alongX, S, salt, kind);
  }
  (plan.walls || (plan.walls = [])).push({ x: cx, z: cz, r: R, kind });
}
export function gate(plan, gx, gz, alongX, S, salt, kind = 'lowwall') {
  const sx = alongX ? 1 : 0, sz = alongX ? 0 : 1, h = kind === 'palisade' ? 4 : kind === 'brick' ? 5 : kind === 'stakes' ? 4 : 3;
  plan.op(gx - 3, -64, gz - 3, gx + 3, 400, gz + 3, c => {
    const g = c.ground(gx, gz); if (c.wet(gx, gz)) return;
    for (const s of [-2, 2]) { const x = gx + sx * s, z = gz + sz * s; for (let q = 1; q <= h; q++) c.set(x, g + q, z, kind === 'palisade' ? S.log : kind === 'stakes' ? S.log : S.trim(x, g + q, z)); c.set(x, g + h + 1, z, kind === 'stakes' ? (S.skull || S.fence) : (S.lamp || (kind === 'brick' ? S.trim(x, g, z) : S.fence))); }
    for (let s = -1; s <= 1; s++) { const x = gx + sx * s, z = gz + sz * s; for (let q = 1; q <= h - 1; q++) c.set(x, g + q, z, 0); c.set(x, g + h, z, kind === 'brick' || kind === 'lowwall' ? S.trim(x, g + h, z) : S.log); c.set(x, g, z, S.path[2]); }
    for (const s of [-1, 1]) { const x = gx + sx * s, z = gz + sz * s; c.set(x, g + h - 1, z, S.banner(!alongX)); }
    if (kind === 'stakes') { c.set(gx, g + h - 1, gz, B.iron_chain ?? 0); c.soft(gx + sz * 2, g + 1, gz + sx * 2, pickAt(S.bones, gx, 1, gz, salt)); }
  }, 2);
  (plan.gates || (plan.gates = [])).push({ x: gx, z: gz });
}

// ---- a graveyard: rows of gravestones (one with a lore marker), mounds, a yew, a wall or fence; the dark's: open graves, bones ----
// o.dense: stones every second column (round a gothic castle the dead lie close)
export function graveyard(plan, x0, z0, x1, z1, S, salt, o = {}) {
  const T = plan.T, sp = o.dense ? 2 : 2 + Math.floor(H(x0, 171, z0, salt) * 2), stone = b('gravestone', S.wall);
  plan.op(x0, -64, z0, x1, 400, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
    if (c.wet(x, z)) return;
    const g = c.ground(x, z), edge = x === x0 || x === x1 || z === z0 || z === z1;
    for (let q = g + 1; q <= g + 2; q++) { const v = c.get(x, q, z); if (v > 0 && CLEAR().has(v)) c.set(x, q, z, 0); }
    if (edge) { if ((x + z) % 7 === 3) return; c.soft(x, g + 1, z, S.peasant ? S.fence : S.wall); return; }
    if (S.evil && H(x, 172, z, salt) < 0.5) c.set(x, g, z, pickAt(S.ground, x, 173, z, salt) || B.coarse_dirt);
    const stoneAt = (a, b2) => (a - x0) % sp === 1 && (b2 - z0) % 3 === 1 && H(a, 174, b2, salt) < 0.85;
    if (stoneAt(x, z)) c.soft(x, g + 1, z, S.evil && H(x, 175, z, salt) < 0.4 ? (S.skull || stone) : stone);
    else if (z > z0 + 1 && stoneAt(x, z - 1)) {   // the mound before the stone (its own column): opened by the dark now and then
      if (S.evil && H(x, 176, z - 1, salt) < 0.35) { c.set(x, g, z, 0); c.set(x, g - 1, z, pickAt(S.bones, x, 3, z, salt) || B.dirt); } else c.set(x, g, z, B.coarse_dirt ?? B.dirt);
    } else if (!S.evil && H(x, 177, z, salt) < 0.08) c.soft(x, g + 1, z, pickAt(S.flowers, x, 178, z, salt));
  }), 2);
  // the one grave that tells a story: a row cell near the middle, its stone forced (lore markers must sit on a block)
  const gx = x0 + 1 + sp * Math.max(0, Math.floor(((x0 + x1) / 2 - x0 - 1) / sp)), gz = z0 + 1 + 3 * Math.max(0, Math.floor(((z0 + z1) / 2 - z0 - 1) / 3));
  if (!(T.water(gx, gz) > T.ground(gx, gz))) { const gy0 = T.ground(gx, gz) + 1; plan.op(gx, gy0, gz, gx, gy0, gz, c => c.set(gx, gy0, gz, stone), 2); plan.mark(gx, gy0, gz, { t: 'lore', kind: plan.kind, grave: true }); }
}
