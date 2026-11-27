// Underworld site planners: one parametric planner per kind, all built from plan3d/kit.js on a structgen Plan.
// ctx: { kind, x, y, z (centre, y = first air above the floor), rx, rz, h, below (how far it cuts under the floor),
//        yMin (lowest y it may touch), band, fam, twist, danger 0..3, tier 0..4, id, seed, rng (structgen Rand) }
// Every planner leaves: the carved place inside a rock mantle, gate passages at the four sides (ctx.gates),
// lights where people live (darkness elsewhere), chests/cages/tablets as plan markers, plan.sounds for the
// sound builder, and who lives there: plan.residents (mob kind -> count), plan.town (folk: the villagers
// system's duck-typed town record), plan.garrison (evil: posts, raids), plan.food (what the folk grow and trade).
import { BY_NAME as B } from '../blocks.js';
import { H } from '../structgen/core.js';
import { id, materials, mantle, room, dome, pillar, put, postLamp, chest, cage, tablet, sound, gatePassages, scatter, isOpen } from './kit.js';

const T = {};   // kind -> planner(plan, ctx, M)
export const SITE_KINDS = () => Object.keys(T);

// ---------- folk: villages of survivors, Aurwright holds, lake docks, forges ----------
T.survivor_village = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, moss = id('moss_block'), mud = id('mud_bricks'), plank = M.plank;
  dome(plan, x, y, z, rx, rz, h, { floor: id('cobbled_duskstone', 'cobblestone'), seed: c.seed });
  const huts = scatter(rng, x, z, rx - 5, rz - 5, 4 + rng.int(0, 4), { min: 8, max: 0.85 }), bld = [];
  huts.forEach(([hx, hz], i) => {
    const w = rng.int(2, 3), d = rng.int(2, 3), hh = 3, wall = i % 2 ? mud : plank;
    room(plan, hx - w + 1, y, hz - d + 1, hx + w - 1, y + hh - 1, hz + d - 1, M, { wall, ceil: id('oak_slab', 'stone_slab') });
    plan.op(hx, y, hz - d, hx, y + 1, hz - d, q => { q.set(hx, y, hz - d, 0); q.set(hx, y + 1, hz - d, 0); }, 2);   // the doorway
    put(plan, hx - w + 1, y, hz + d - 1, id('bed_head_0', 'white_wool'));
    if (i === 0) chest(plan, hx + w - 1, y, hz + d - 1, M, 'kitchen', c); else if (i % 2) chest(plan, hx + w - 1, y, hz + d - 1, M, 'house', c);
    put(plan, hx, y + hh - 1, hz, M.light === id('deep_lantern') ? M.light : id('deep_lantern'));
    bld.push({ role: i === 0 ? 'bakery' : 'house', box: [hx - w, y, hz - d, hx + w, y + hh, hz + d], door: [3, hx] });
  });
  // fungus farm, glow-lichen garden, a fish pond, the bread oven
  const fx = x + Math.round(rx * 0.45), fz = z - Math.round(rz * 0.45);
  plan.op(fx - 4, y - 1, fz - 3, fx + 4, y, fz + 3, q => { for (let a = -4; a <= 4; a++) for (let b = -3; b <= 3; b++) { q.set(fx + a, y - 1, fz + b, id('fungus_bed')); q.set(fx + a, y, fz + b, (a + b) & 1 ? id('brown_mushroom') : (H(a, 1, b, c.seed) < 0.5 ? id('red_mushroom') : 0)); } }, 2);
  const gx2 = x - Math.round(rx * 0.45), gz2 = z + Math.round(rz * 0.45);
  plan.op(gx2 - 4, y - 1, gz2 - 3, gx2 + 4, y, gz2 + 3, q => { for (let a = -4; a <= 4; a++) for (let b = -3; b <= 3; b++) { q.set(gx2 + a, y - 1, gz2 + b, moss); q.set(gx2 + a, y, gz2 + b, (a & 1) ? id('glow_lichen') : 0); } }, 2);
  const px = x - Math.round(rx * 0.45), pz = z - Math.round(rz * 0.45);
  plan.op(px - 3, y - 3, pz - 3, px + 3, y - 1, pz + 3, q => { for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { if (a * a + b * b > 10) continue; q.set(px + a, y - 1, pz + b, M.water); q.set(px + a, y - 2, pz + b, a * a + b * b > 4 ? id('gravel') : M.water); q.set(px + a, y - 3, pz + b, id('gravel')); } }, 2);
  plan.mark(px, y - 1, pz, { t: 'fish', fish: 'cave_fish' });
  put(plan, x + 3, y, z + 3, id('smoke_oven_lit', 'kiln_lit'));
  put(plan, x + 3, y, z - 3, id('campfire', 'torch'));
  for (const [lx, lz] of [[x + 6, z + 6], [x - 6, z - 6], [x + 6, z - 6], [x - 6, z + 6]]) postLamp(plan, lx, y, lz, M, 2);
  sound(plan, x, y + 2, z, 'village', Math.max(rx, rz));
  plan.residents = { hearthfolk: 3 + rng.int(0, 3) };
  plan.food = ['lichen_bread', 'cave_fish', 'brown_mushroom', 'lichen_tuft'];
  plan.town = { size: 'village', state: 'thriving', under: true, people: 'below-folk', buildings: bld, centre: [x, y, z], market: [x, y, z] };
};
T.hold_town = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, pil = id('hold_pillar'), trim = id('gilded_hold_trim'), bricks = id('hold_bricks'), stone = id('hold_stone');
  // the great hall along x: pillared nave, vaulted
  const hw = Math.max(5, Math.round(rz * 0.28)), hh = Math.min(h - 2, 14 + rng.int(0, 8));
  room(plan, x - rx + 4, y, z - hw, x + rx - 4, y + hh - 1, z + hw, M, { floor: id('polished_duskstone'), wall: bricks });
  for (let px = x - rx + 8; px <= x + rx - 8; px += 6) for (const pz of [z - hw + 2, z + hw - 2]) { pillar(plan, px, pz, y, y + hh - 1, pil); put(plan, px, y + hh - 3, pz + (pz < z ? 1 : -1), id('deep_lantern')); }
  plan.op(x - rx + 4, y + hh - 1, z - hw, x + rx - 4, y + hh - 1, z + hw, q => q.cols(x - rx + 4, z - hw, x + rx - 4, z + hw, (a, b) => { if (Math.abs(b - z) === hw) q.set(a, y + hh - 1, b, trim); }), 2);
  // the great gate at -x: a towering arch framed in gilded trim with bars above the door
  plan.op(x - rx - 1, y - 1, z - 5, x - rx + 4, y + 9, z + 5, q => {
    for (let b = -5; b <= 5; b++) for (let k = 0; k <= 9; k++) { const open = Math.abs(b) <= 2 && k <= 5 - Math.max(0, Math.abs(b) - 1); for (let a = x - rx - 1; a <= x - rx + 3; a++) q.set(a, y + k, z + b, open ? 0 : (Math.abs(b) === 3 || k === 7 ? trim : bricks)); }
    for (let b = -2; b <= 2; b++) q.set(x - rx + 3, y + 6, z + b, M.bars);
  }, 2);
  // side halls: forge, mushroom farm, the homes carved in the walls (two storeys, a gallery)
  const sideW = Math.round(rx * 0.42), sideD = rz - hw - 4, bld = [];
  const forge = [x + Math.round(rx * 0.45), z + hw + 2 + Math.round(sideD / 2)], farm = [x + Math.round(rx * 0.45), z - hw - 2 - Math.round(sideD / 2)];
  room(plan, forge[0] - sideW, y, forge[1] - Math.round(sideD / 2), forge[0] + sideW, y + 8, forge[1] + Math.round(sideD / 2), M, { floor: stone, wall: bricks });
  plan.op(forge[0] - sideW + 2, y - 1, forge[1] - 1, forge[0] + sideW - 2, y - 1, forge[1] + 1, q => { for (let a = forge[0] - sideW + 2; a <= forge[0] + sideW - 2; a++) { q.set(a, y - 1, forge[1], M.lava); q.set(a, y - 2, forge[1], stone); } }, 2);   // the lava channel (in a trough)
  for (let k = -2; k <= 2; k++) { put(plan, forge[0] + k * 3, y, forge[1] + 3, k & 1 ? id('anvil') : id('blast_kiln_lit', 'kiln_lit')); }
  chest(plan, forge[0] + sideW - 1, y, forge[1] - 3, M, 'smithy', c);
  room(plan, farm[0] - sideW, y, farm[1] - Math.round(sideD / 2), farm[0] + sideW, y + 9, farm[1] + Math.round(sideD / 2), M, { floor: id('fungus_bed'), wall: bricks });
  plan.op(farm[0] - sideW, y, farm[1] - Math.round(sideD / 2), farm[0] + sideW, y + 4, farm[1] + Math.round(sideD / 2), q => q.cols(farm[0] - sideW, farm[1] - Math.round(sideD / 2), farm[0] + sideW, farm[1] + Math.round(sideD / 2), (a, b) => {
    const r = H(a, 5, b, c.seed); if (Math.abs(b - farm[1]) < 2) return;
    if (r < 0.06 && ((a + b) % 5 === 0)) { for (let k = 0; k < 3; k++) q.set(a, y + k, b, id('giant_fungus_stem')); q.set(a, y + 3, b, id('giant_fungus_cap')); }
    else q.set(a, y, b, r < 0.5 ? id('brown_mushroom') : r < 0.75 ? id('red_mushroom') : 0);
  }), 2);
  for (const [a, b] of [forge, farm]) for (const s of [-1, 1]) put(plan, a + s * sideW, y + 5, b, id('deep_lantern'));   // hung on the end walls
  bld.push({ role: 'smith', box: [forge[0] - sideW, y, forge[1] - 4, forge[0] + sideW, y + 8, forge[1] + 4] }, { role: 'farm', box: [farm[0] - sideW, y, farm[1] - 4, farm[0] + sideW, y + 9, farm[1] + 4] });
  // homes in the walls of the west half: niches on both sides of the nave, two storeys with a gallery
  for (let hx = x - rx + 10; hx < x - 4; hx += 6) for (const side of [-1, 1]) for (const lvl of [0, 5]) {
    const zz = z + side * (hw + 1), z2 = z + side * (hw + 4);
    room(plan, hx - 1, y + lvl, Math.min(zz, z2), hx + 1, y + lvl + 2, Math.max(zz, z2), M, { floor: lvl ? bricks : undefined });
    put(plan, hx, y + lvl, z2, id('bed_head_0', 'white_wool')); if (H(hx, lvl, side, c.seed) < 0.5) chest(plan, hx + 1, y + lvl, z2, M, 'house', c);
    put(plan, hx - 1, y + lvl + 2, z2, id('deep_lantern'));
    if (lvl) plan.op(hx - 3, y + 4, z + side * (hw - 1), hx + 3, y + 4, z + side * hw, q => q.cols(hx - 3, Math.min(z + side * (hw - 1), z + side * hw), hx + 3, Math.max(z + side * (hw - 1), z + side * hw), (a, b) => q.set(a, y + 4, b, bricks)), 2);   // gallery
    bld.push({ role: 'house', box: [hx - 1, y + lvl, Math.min(zz, z2), hx + 1, y + lvl + 2, Math.max(zz, z2)] });
  }
  // the thane's seat at the east end and the hoard below it
  pillar(plan, x + rx - 7, z + 4, y, y + 1, trim, 1); put(plan, x + rx - 7, y + 2, z + 4, id('gold_block')); chest(plan, x + rx - 5, y, z + 3, M, 'treasury', c);
  tablet(plan, x + rx - 5, y, z - 3, M);
  for (const s of [-1, 1]) plan.op(x - rx + 7, y, z + s * hw, x - rx + 7, y + 4, z + s * hw, q => { for (let k = 0; k <= 4; k++) q.set(x - rx + 7, y + k, z + s * hw, id('ladder')); }, 2);   // up to the galleries
  sound(plan, x, y + hh / 2, z, 'hall', rx); sound(plan, forge[0], y + 2, forge[1], 'forge', 16);
  plan.residents = { hearthfolk: 6 + rng.int(0, 5), ironhorn: 1 };
  plan.food = ['brown_mushroom', 'red_mushroom', 'lichen_bread', 'cooked_cave_fish'];
  plan.town = { size: 'town', state: 'thriving', under: true, people: 'aurwrights', buildings: bld, centre: [x, y, z], market: [x, y, z] };
};
T.lake_dock = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, plank = M.plank, log = M.log;
  dome(plan, x, y, z, rx, rz, h, { floor: id('gravel'), seed: c.seed });
  // the lake: most of the floor, 4-7 deep, a gravel shore ring
  const lr = 0.72, deep = 4 + rng.int(0, 3);
  plan.op(x - rx, y - deep - 1, z - rz, x + rx, y - 1, z + rz, q => q.cols(x - rx, z - rz, x + rx, z + rz, (a, b) => {
    const e = ((a - x) / (rx * lr)) ** 2 + ((b - z) / (rz * lr)) ** 2; if (e > 1) return;
    const dd = Math.max(1, Math.round(deep * (1 - e)));
    for (let k = 1; k <= dd; k++) q.set(a, y - k, b, M.water);
    q.set(a, y - dd - 1, b, id('gravel'));
  }), 1);
  plan.mark(x + Math.round(rx * 0.3), y - 1, z, { t: 'fish', fish: 'cave_fish' });
  // docks: plank piers on log posts out from the shore, a boathouse, drying racks, lanterns
  const piers = 2 + rng.int(0, 2);
  for (let i = 0; i < piers; i++) {
    const a = (i / piers) * 6.283 + rng.f(), sx = Math.round(x + Math.cos(a) * rx * 0.78), sz = Math.round(z + Math.sin(a) * rz * 0.78), dx = Math.sign(x - sx) || 1, dz = Math.sign(z - sz) || 1;
    const L = Math.round(Math.min(rx, rz) * 0.4);
    plan.op(Math.min(sx, sx + dx * L) - 1, y - deep - 1, Math.min(sz, sz + dz * L) - 1, Math.max(sx, sx + dx * L) + 1, y + 1, Math.max(sz, sz + dz * L) + 1, q => {
      for (let k = 0; k <= L; k++) { const px = sx + Math.round(dx * k * 0.7), pz = sz + Math.round(dz * k * 0.7); for (const o of [-1, 0, 1]) q.set(px + (Math.abs(dx) > 0 ? 0 : o), y - 1, pz + (Math.abs(dx) > 0 ? o : 0), plank); if (k % 4 === 0) for (let d = 2; d <= deep + 1; d++) q.set(px, y - d, pz, log); if (k === L) q.set(px, y, pz, M.fence); }
    }, 2);
    postLamp(plan, sx + Math.round(dx * L * 0.7), y, sz + Math.round(dz * L * 0.7) + 1, M, 1);
  }
  const bh = [x - Math.round(rx * 0.82), z]; room(plan, bh[0] - 3, y, bh[1] - 3, bh[0] + 3, y + 3, bh[1] + 3, M, { wall: plank, ceil: id('oak_slab') });
  chest(plan, bh[0] - 2, y, bh[1] + 2, M, 'store', c); put(plan, bh[0], y + 3, bh[1], id('deep_lantern'));
  for (let k = -2; k <= 2; k++) put(plan, bh[0] + 5, y + 1, bh[1] + k, M.fence);
  sound(plan, x, y, z, 'water', rx);
  plan.residents = { hearthfolk: 2 + rng.int(0, 2) };
  plan.food = ['cave_fish', 'cooked_cave_fish', 'lichen_tuft'];
  plan.town = { size: 'hamlet', state: 'thriving', under: true, people: 'below-folk', buildings: [{ role: 'fisher', box: [bh[0] - 3, y, bh[1] - 3, bh[0] + 3, y + 3, bh[1] + 3] }], centre: [x, y, z], market: [bh[0] + 4, y, bh[1]] };
  c.deck = plank;
};
T.lava_forge = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, eb = id('ember_bricks'), mg = id('magma_rock');
  room(plan, x - rx + 2, y, z - rz + 2, x + rx - 2, y + Math.min(h - 2, 16), z + rz - 2, M, { floor: eb, wall: id('cracked_ember_bricks', 'ember_bricks') });
  // lava troughs in a cross, kilns and anvils along them, bellows platforms
  plan.op(x - rx + 4, y - 2, z - rz + 4, x + rx - 4, y - 1, z + rz - 4, q => q.cols(x - rx + 4, z - rz + 4, x + rx - 4, z + rz - 4, (a, b) => {
    if ((Math.abs(a - x) === 6 || Math.abs(b - z) === 6) && Math.abs(a - x) > 2 && Math.abs(b - z) > 2) { q.set(a, y - 1, b, M.lava); q.set(a, y - 2, b, mg); }
  }), 2);
  for (const s of [-1, 1]) for (let k = -3; k <= 3; k++) {
    put(plan, x + k * 4, y, z + s * 8, k & 1 ? id('anvil') : id('blast_kiln_lit', 'kiln_lit'));
    put(plan, x + s * 8, y, z + k * 4, k & 1 ? id('smithing_table', 'anvil') : id('smoke_oven_lit', 'kiln_lit'));
  }
  for (let k = 0; k < 4; k++) pillar(plan, x + (k & 1 ? 1 : -1) * Math.round(rx * 0.6), z + (k & 2 ? 1 : -1) * Math.round(rz * 0.6), y, y + Math.min(h - 3, 15), eb, 1);
  chest(plan, x - rx + 4, y, z - rz + 4, M, 'armoury', c); chest(plan, x + rx - 4, y, z + rz - 4, M, 'smithy', c);
  sound(plan, x, y + 2, z, 'forge', rx);
  plan.residents = { hearthfolk: 2 + rng.int(0, 3), ironhorn: 1 };
  plan.town = { size: 'hamlet', state: 'thriving', under: true, people: 'smiths', buildings: [{ role: 'smith', box: [x - 8, y, z - 8, x + 8, y + 6, z + 8] }], centre: [x, y, z], market: [x, y, z] };
};

// ---------- ruins: mines, quarries, catacombs, labyrinths, lost cities, halls, chasms ----------
T.mine_works = (plan, c, M) => {
  const { x, y, z, rx, rz, rng } = c, log = M.log, plank = M.plank, track = id('mine_track'), web = id('silk_web');
  const levels = 2 + rng.int(0, 1), step = 6, oreIds = [id('deep_iron_ore', 'iron_ore'), id('deep_coal_ore', 'coal_ore'), id('deep_gold_ore', 'gold_ore'), id('copper_ore', 'iron_ore')];
  for (let L = 0; L < levels; L++) {
    const ly = y - L * 7;
    if (ly - 2 < c.yMin) break;
    for (let k = -Math.floor(rz / step); k <= Math.floor(rz / step); k++) {
      const zz = z + k * step;
      room(plan, x - rx + 2, ly, zz - 1, x + rx - 2, ly + 2, zz + 1, M);
      plan.op(x - rx + 2, ly - 1, zz - 1, x + rx - 2, ly + 3, zz + 1, q => {
        for (let a = x - rx + 2; a <= x + rx - 2; a++) {
          if (isOpen(q.get(a, ly - 1, zz))) q.set(a, ly - 1, zz, plank);
          if (((a - x) % 5 + 5) % 5 === 0) { q.set(a, ly, zz - 1, log); q.set(a, ly + 1, zz - 1, log); q.set(a, ly, zz + 1, log); q.set(a, ly + 1, zz + 1, log); q.set(a, ly + 2, zz - 1, plank); q.set(a, ly + 2, zz, plank); q.set(a, ly + 2, zz + 1, plank); }
          else if (k === 0 || (a & 7) === 3) q.set(a, ly, zz, track);
          if (H(a, ly, zz, c.seed) < 0.05) q.set(a, ly + 1, zz + (a & 1 ? 1 : -1), web);
          if (H(a, ly + 9, zz, c.seed) < 0.12) q.set(a, ly + 1, zz + (a & 1 ? 2 : -2), oreIds[(a + zz) & 3]);   // the seam they followed
        }
      }, 2);
    }
    room(plan, x - 1, ly, z - rz + 2, x + 1, ly + 2, z + rz - 2, M);   // the cross drift
    if (L > 0) { plan.op(x + 3, ly, z, x + 3, ly + 7, z, q => { for (let k = 0; k < 7; k++) q.set(x + 3, ly + k, z, id('ladder')); }, 3); room(plan, x + 2, ly, z - 1, x + 4, ly + 7, z + 1, M, { L: 1 }); }
    chest(plan, x - rx + 3, ly, z + (L & 1 ? 1 : -1) * step, M, 'mine', c);
    put(plan, x + 2, ly + 1, z + 1, M.torch);
  }
  sound(plan, x, y, z, 'drip', rx);
  plan.residents = { stone_mite: 2, vein_crawler: 1, burrower: 2 };
};
T.quarry = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, rock = M.rock, steps = Math.min(6, Math.max(3, Math.floor((y - c.yMin - 4) / 5)));
  // a vast stepped pit cut downward from the gate level, the benches showing cut blocks; cranes of log and chain
  const HX = s => Math.round(rx * (1 - s / (steps + 1.5))), HZ = s => Math.round(rz * (1 - s / (steps + 1.5)));
  for (let s = 0; s <= steps; s++) room(plan, x - HX(s), y - s * 5, z - HZ(s), x + HX(s), y + Math.min(h - 2, 18), z + HZ(s), M, { floor: s === steps ? id('gravel') : undefined, L: 1 });
  const bench = (a, b, s) => Math.abs(a - x) <= HX(s) && Math.abs(b - z) <= HZ(s) && !(s < steps && Math.abs(a - x) <= HX(s + 1) && Math.abs(b - z) <= HZ(s + 1));
  plan.op(x - rx, y - steps * 5 - 1, z - rz, x + rx, y + 2, z + rz, q => q.cols(x - rx, z - rz, x + rx, z + rz, (a, b) => {
    const r = H(a, 2, b, c.seed); if (r > 0.035) return;
    for (let s = 0; s <= steps; s++) if (bench(a, b, s)) { const sy = y - s * 5; q.set(a, sy, b, rock); if (r < 0.012) q.set(a, sy + 1, b, rock); }
  }), 2);
  // ladders down every bench face; cranes on the rim reaching out over the pit
  for (let s = 1; s <= steps; s++) { const lx = x + HX(s), sy = y - s * 5; plan.op(lx, sy, z + 2, lx, sy + 4, z + 2, q => { for (let k = 0; k <= 4; k++) q.set(lx, sy + k, z + 2, id('ladder')); }, 3); }
  for (let k = 0; k < 3; k++) {
    const cx2 = x + Math.round([-0.6, 0.3, 0.6][k] * rx), cz2 = z - rz + 1, reach = rz - HZ(1) + 4;   // off the gate road
    pillar(plan, cx2, cz2, y, y + 9, M.log); plan.op(cx2, y + 9, cz2, cx2, y + 9, cz2 + reach, q => { for (let b = 0; b <= reach; b++) q.set(cx2, y + 9, cz2 + b, M.log); for (let d = 1; d <= 5; d++) q.set(cx2, y + 9 - d, cz2 + reach, M.chain); }, 2);
  }
  chest(plan, x - rx + 1, y, z + rz - 1, M, 'mine', c); tablet(plan, x + 2, y - steps * 5, z + 2, M);
  sound(plan, x, y - steps * 2, z, 'echo', rx);
  plan.residents = { burrower: 2 + Math.round(c.danger) };
  c.deck = M.plank;
};
T.catacomb = (plan, c, M) => mazeSite(plan, c, M, 'catacomb');
T.labyrinth = (plan, c, M) => mazeSite(plan, c, M, c.twist === 'flooded' ? 'flooded' : c.twist === 'crystal_grown' || c.fam.name === 'crystal' ? 'crystal' : c.band.key === 'abyss' && c.rng.chance(0.4) ? 'crystal' : c.rng.chance(0.3) ? 'flooded' : 'stone');
T.lost_city = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng, tier } = c, gilded = tier >= 2 || c.twist === 'gilded';
  const ash = id('ashen_bricks'), crack = id('cracked_ashen_bricks'), gold = gilded ? id('gilded_ashen_bricks') : id('ashen_bricks');
  dome(plan, x, y, z, rx, rz, h, { floor: id('polished_duskstone'), wallH: Math.round(h * 0.6), seed: c.seed });
  // a grid of streets; ruined houses, towers, a stepped palace at the heart
  const cell = 11;
  for (let a = -Math.floor(rx / cell); a <= Math.floor(rx / cell); a++) for (let b = -Math.floor(rz / cell); b <= Math.floor(rz / cell); b++) {
    if (!a && !b) continue;
    const bx = x + a * cell, bz = z + b * cell; if (((a * cell) / (rx - 6)) ** 2 + ((b * cell) / (rz - 6)) ** 2 > 0.85) continue;
    if (Math.abs(a * cell) < 3 || Math.abs(b * cell) < 3) continue;
    const r = H(a, 11, b, c.seed), bh = 4 + Math.floor(r * (r < 0.15 ? 18 : 7)), w = 3 + Math.floor(H(a, 12, b, c.seed) * 2);
    plan.op(bx - w, y, bz - w, bx + w, y + bh, bz + w, q => q.cols(bx - w, bz - w, bx + w, bz + w, (p, s) => {
      const edge = Math.abs(p - bx) === w || Math.abs(s - bz) === w, top = y + bh - Math.floor(H(p, 1, s, c.seed) * (r < 0.6 ? 4 : 1));
      for (let k = y; k <= Math.min(top, q.y1); k++) {
        if (edge) q.set(p, k, s, (k - y) % 5 === 4 ? gold : H(p, k, s, c.seed) < 0.25 ? crack : ash);
        else if ((k - y) % 5 === 4 && k < y + bh - 4) q.set(p, k, s, ash);   // floors, only as high as every wall still stands
      }
      if (edge && (p === bx || s === bz)) { q.set(p, y, s, 0); q.set(p, y + 1, s, 0); }
    }), 2);
    if (H(a, 13, b, c.seed) < 0.35) chest(plan, bx + 1, y, bz + 1, M, 'deep_city', c);
    if (H(a, 14, b, c.seed) < 0.2 && c.danger > 0.6) cage(plan, bx - 1, y, bz - 1, M, 'voidling');
  }
  for (let s = 0; s < 5; s++) plan.op(x - 9 + s * 2, y + s, z - 9 + s * 2, x + 9 - s * 2, y + s, z + 9 - s * 2, q => q.box(x - 9 + s * 2, y + s, z - 9 + s * 2, x + 9 - s * 2, y + s, z + 9 - s * 2, s === 4 ? gold : ash), 2);
  plan.op(x - 2, y, z - 9, x + 2, y + 4, z + 9, q => { for (let k = 0; k < 5; k++) for (let b = -9 + k * 2; b <= -8 + k * 2; b++) for (let a = -1; a <= 1; a++) q.set(x + a, y + k, z + b, ash); }, 2);
  tablet(plan, x, y + 5, z, M); chest(plan, x + 1, y + 5, z + 1, M, 'treasury', c);
  sound(plan, x, y + 6, z, 'hall', rx);
  c.gateFrom = Math.max(4, Math.min(rx, rz) - 10);   // the streets stop at the palace steps
  if (c.danger > 0.8) plan.residents = { voidling: 1 + Math.round(c.danger), deep_stalker: c.danger > 1.3 ? 1 : 0 };
};
T.pillared_hall = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, step = 9 + rng.int(0, 4), pw = 1 + (rng.chance(0.4) ? 1 : 0);
  room(plan, x - rx + 2, y, z - rz + 2, x + rx - 2, y + h - 3, z + rz - 2, M, { floor: M.floor, wall: M.wall, ceil: M.wall });
  for (let a = x - rx + step; a <= x + rx - step; a += step) for (let b = z - rz + step; b <= z + rz - step; b += step) {
    if (Math.abs(a - x) <= 3 || Math.abs(b - z) <= 3) continue;
    const broken = H(a, 4, b, c.seed) < 0.18, top = broken ? y + Math.floor(h * (0.2 + H(a, 5, b, c.seed) * 0.5)) : y + h - 3;
    pillar(plan, a, b, y, top, M.trim, pw);
    if (!broken) { pillar(plan, a, b, y + h - 5, y + h - 3, M.wall, pw + 1); for (let d = 1; d <= 4; d++) put(plan, a + pw + 1, y + h - 5 - d, b, M.chain); put(plan, a + pw + 1, y + h - 10, b, id('deep_lantern')); }
  }
  pillar(plan, x, z, y, y + 2, M.trim, 3); pillar(plan, x, z, y + 3, y + 3, M.floor, 2); put(plan, x, y + 4, z, id('ancient_bone_block'));
  chest(plan, x + 2, y + 4, z, M, c.tier >= 3 ? 'treasury' : 'vault', c); tablet(plan, x - 2, y + 4, z, M);
  sound(plan, x, y + h / 2, z, 'echo', Math.max(rx, rz));
  c.gateFrom = Math.max(4, Math.min(rx, rz) - 4);
  plan.residents = { deep_stalker: 1, gloom_magus: c.danger > 1.2 ? 1 : 0, ['elite:deep_stalker']: c.danger > 1.8 ? 1 : 0 };
};
T.chasm_bridge = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, across = rng.chance(0.5), bottom = Math.max(c.yMin + 2, y - 64), w = 6 + rng.int(0, 8);
  // a chasm the whole length of the site (across x or z), floored with lava, water or bones; the gate road
  // crosses it as an arched bridge with chain rails; a broken lower bridge below it
  const [ax0, az0, ax1, az1] = across ? [x - w, z - rz + 2, x + w, z + rz - 2] : [x - rx + 2, z - w, x + rx - 2, z + w];
  room(plan, ax0, bottom, az0, ax1, y + Math.min(h - 2, 20), az1, M, { L: 1 });
  const fl = c.band.key === 'abyss' || c.twist === 'lava_lit' ? M.lava : rng.chance(0.5) ? M.water : id('bone_pile', 'gravel');
  plan.op(ax0, bottom, az0, ax1, bottom + 1, az1, q => q.box(ax0, bottom, az0, ax1, bottom + (fl === M.water ? 1 : 0), az1, fl), 2);
  plan.op(ax0, bottom - 1, az0, ax1, bottom - 1, az1, q => q.box(ax0, bottom - 1, az0, ax1, bottom - 1, az1, M.rock), 2);
  const lowY = Math.round((y + bottom) / 2);
  plan.op(across ? ax0 : x - 1, lowY - 1, across ? z - 1 : az0, across ? ax1 : x + 1, lowY - 1, across ? z + 1 : az1, q => q.cols(across ? ax0 : x - 1, across ? z - 1 : az0, across ? ax1 : x + 1, across ? z + 1 : az1, (a, b) => {
    const t = across ? Math.abs(a - x) : Math.abs(b - z); if (t > w - 4 - (H(a, 3, b, c.seed) < 0.5 ? 1 : 0)) q.set(a, lowY - 1, b, M.wall);   // the broken stubs, still held by the chasm walls
  }), 2);
  sound(plan, x, y - 10, z, fl === M.lava ? 'lava' : 'wind', 32);
  c.deck = M.wall; c.rail = M.fence;
};

// ---------- evil holdings ----------
T.hunger_temple = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, hs = id('hunger_stone'), obs = id('obsidian'), alt = id('hunger_altar');
  room(plan, x - rx + 2, y, z - rz + 2, x + rx - 2, y + h - 3, z + rz - 2, M, { floor: hs, wall: hs, ceil: hs });
  // a stepped well descending to the altar: the Hunger is below, always
  const sr = Math.min(rx, rz) - 6;
  for (let s = 0; s < 4; s++) room(plan, x - sr + s * 3, y - s - 1, z - sr + s * 3, x + sr - s * 3, y - s - 1, z + sr - s * 3, M, { L: 2 });
  put(plan, x, y - 4, z, alt, 3); put(plan, x, y - 3, z, id('campfire', 'magma_rock'), 3);
  for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283, px = Math.round(x + Math.cos(a) * (sr + 2)), pz = Math.round(z + Math.sin(a) * (sr + 2)); pillar(plan, px, pz, y, y + h - 3, obs); put(plan, px + (Math.cos(a) > 0 ? -1 : 1), y + 3, pz, id('magma_rock')); }
  chest(plan, x + 1, y - 4, z, M, 'evil_hoard', c); tablet(plan, x - 1, y - 4, z, M);
  for (let k = 0; k < 1 + Math.round(c.danger); k++) cage(plan, x + (k & 1 ? 1 : -1) * (sr + 2), y, z + (k & 2 ? 1 : -1) * (sr + 2), M, 'hexwright');
  sound(plan, x, y, z, 'chant', rx);
  plan.residents = { hexwright: 2 + Math.round(c.danger), gloom_magus: c.danger > 1 ? 1 : 0 };
  c.gateFrom = Math.max(4, Math.min(rx, rz) - sr - 2);
  plan.garrison = { faction: 'hunger', posts: [[x, y, z]], throne: [x, y - 4, z], raids: false };
};
T.prison = (plan, c, M) => {
  const { x, y, z, rx, rz, rng } = c, wall = M.wall, bars = M.bars;
  // a long hall of cells on two tiers with a gallery, the warden's room at the end
  const len = rx - 3, cw = 5;
  room(plan, x - len, y, z - 3, x + len, y + 9, z + 3, M, { floor: M.floor, wall });
  for (const side of [-1, 1]) for (const lvl of [0, 5]) for (let a = x - len + 2; a <= x + len - 6; a += cw) {
    const z0 = z + side * 4, z1 = z + side * 8;
    room(plan, a, y + lvl, Math.min(z0, z1), a + cw - 2, y + lvl + 3, Math.max(z0, z1), M, { floor: lvl ? wall : undefined, wall });
    plan.op(a, y + lvl, z + side * 4, a + cw - 2, y + lvl + 3, z + side * 4, q => { for (let p = a; p <= a + cw - 2; p++) for (let k = 0; k <= 2; k++) q.set(p, y + lvl + k, z + side * 4, bars); }, 2);
    const r = H(a, lvl, side, c.seed);
    if (r < 0.25) put(plan, a + 1, y + lvl, z + side * 7, id('bone_pile', 'gravel')); else if (r < 0.4) chest(plan, a + 1, y + lvl, z + side * 7, M, 'cell', c);
    if (lvl) plan.op(a - 1, y + 4, z + side * 3, a + cw - 1, y + 4, z + side * 3, q => { for (let p = a - 1; p <= a + cw - 1; p++) q.set(p, y + 4, z + side * 3, wall); }, 2);
  }
  room(plan, x + len - 4, y, z - 2, x + len - 1, y + 3, z + 2, M, {}); chest(plan, x + len - 2, y, z, M, 'barracks', c);
  for (let a = x - len + 3; a <= x + len - 3; a += 8) put(plan, a, y + 9, z, M.chain), put(plan, a, y + 8, z, M.chain), put(plan, a, y + 7, z, M.light);   // hung from the vault
  sound(plan, x, y + 2, z, 'chains', rx);
  plan.residents = { hollowed_folk: 3 + Math.round(c.danger * 2), reaver: 1 };
  plan.garrison = { faction: 'wardens', posts: [[x + len - 3, y, z]], raids: false };
};
T.dark_fortress = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, black = id('cracked_duskstone_bricks', 'duskstone_bricks'), wall = id('duskstone_bricks'), banner = id('black_carpet', 'red_wool');
  dome(plan, x, y, z, rx, rz, h, { floor: id('cobbled_duskstone', 'cobblestone'), wallH: Math.round(h * 0.7), seed: c.seed });
  // curtain walls 10 high round a court, four towers, a keep, the gatehouses (the gate passages cut them)
  const wx = rx - 8, wz = rz - 8, wh = Math.min(h - 6, 11);
  plan.op(x - wx - 1, y, z - wz - 1, x + wx + 1, y + wh + 1, z + wz + 1, q => q.cols(x - wx - 1, z - wz - 1, x + wx + 1, z + wz + 1, (a, b) => {
    const ex = Math.abs(a - x) >= wx - 1, ez = Math.abs(b - z) >= wz - 1; if (!ex && !ez) return;
    for (let k = y; k <= y + wh; k++) q.set(a, k, b, H(a, k, b, c.seed) < 0.2 ? black : wall);
    if (((a + b) & 1) && (Math.abs(a - x) === wx + 1 || Math.abs(b - z) === wz + 1)) q.set(a, y + wh + 1, b, wall);   // crenels
  }), 2);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { pillar(plan, x + sx * wx, z + sz * wz, y, y + wh + 5, wall, 2); put(plan, x + sx * (wx - 3), y + wh - 2, z + sz * wz, M.light); }   // on the tower's court face
  room(plan, x - 6, y, z - 6, x + 6, y + Math.min(h - 4, 14), z + 6, M, { wall, ceil: wall });
  plan.op(x - 2, y, z - 7, x + 2, y + 3, z - 6, q => q.box(x - 1, y, z - 7, x + 1, y + 2, z - 6, 0), 2);
  pillar(plan, x + 3, z + 3, y, y + 1, black, 1); chest(plan, x + 3, y, z + 5, M, 'evil_hoard', c); put(plan, x + 3, y + 2, z + 3, banner);
  plan.mark(x + 3, y, z + 1, { t: 'spawn', mob: c.danger > 1.5 ? 'warlord' : 'reaver_captain', boss: true, n: 1 });
  const posts = [];
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { posts.push([x + sx * (wx - 3), y, z + sz * (wz - 3)]); if (H(sx, 2, sz, c.seed) < 0.3 + c.danger * 0.15) cage(plan, x + sx * (wx - 4), y, z + sz * (wz - 4), M, 'reaver'); }
  chest(plan, x + wx - 3, y, z, M, 'armoury', c); chest(plan, x - wx + 3, y, z, M, 'barracks', c);
  for (const [a, b] of [[x + 8, z + 8], [x - 8, z - 8], [x + 8, z - 8], [x - 8, z + 8]]) put(plan, a, y, b, id('campfire', 'torch'));
  sound(plan, x, y + 3, z, 'drums', rx);
  plan.residents = { reaver: 3 + Math.round(c.danger * 2), cleaver: 1 + Math.round(c.danger), hexwright: c.danger > 1 ? 1 : 0, ['elite:cleaver']: c.danger > 1.2 ? 1 : 0 };
  plan.garrison = { faction: 'dark_empire', posts, throne: [x + 3, y + 2, z + 3], raids: true, reach: 220 };
};
T.lich_tomb = (plan, c, M) => {
  const { x, y, z, rx, rz, rng } = c, wall = M.wall, slab = id('stone_slab'), bone = id('bone_bricks');
  // antechamber, a long hall of sarcophagi, the sealed inner sanctum with the lich's dais
  const len = rx - 3;
  room(plan, x - len, y, z - 5, x + len, y + 7, z + 5, M, { floor: bone, wall: bone, ceil: wall });
  for (let a = x - len + 4; a <= x + len - 12; a += 4) for (const s of [-1, 1]) { pillar(plan, a, z + s * 3, y, y, wall); put(plan, a, y + 1, z + s * 3, slab); if (H(a, s, 3, c.seed) < 0.3) put(plan, a, y + 1, z + s * 4, id('candle_4_lit', 'torch')); }
  room(plan, x + len - 10, y, z - rz + 3, x + len - 2, y + 9, z + rz - 3, M, { floor: wall, wall: bone });
  pillar(plan, x + len - 6, z + 4, y, y + 1, id('obsidian'), 1); put(plan, x + len - 6, y + 2, z + 4, id('ash_skull', 'ancient_bone_block'));
  plan.mark(x + len - 6, y, z + 2, { t: 'spawn', mob: 'gloom_magus', boss: true, n: 1 });
  chest(plan, x + len - 3, y, z + 3, M, 'tomb', c); chest(plan, x + len - 4, y, z - 3, M, 'evil_hoard', c); tablet(plan, x - len + 1, y, z, M);
  for (let k = 0; k < 2 + Math.round(c.danger); k++) cage(plan, x - len + 6 + k * 7, y, z + (k & 1 ? 4 : -4), M, 'bone_archer');
  sound(plan, x, y + 2, z, 'tomb', rx);
  plan.residents = { bone_archer: 2 + Math.round(c.danger), gloom_magus: 1, ['elite:bone_archer']: 1 };
  plan.garrison = { faction: 'the_dead', posts: [[x, y, z]], throne: [x + len - 6, y + 2, z + 4], raids: false };
};
T.hush_deep = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, hb = id('hush_bricks'), vein = id('hush_vein'), bloom = id('hush_bloom', 'pale_glowcap'), pale = id('pale_pillar');
  dome(plan, x, y, z, rx, rz, h, { floor: hb, seed: c.seed });
  // pale halls with no lamps by vow; hush veins in the floor; the listeners' sensors and shriekers
  plan.op(x - rx, y - 1, z - rz, x + rx, y, z + rz, q => q.cols(x - rx, z - rz, x + rx, z + rz, (a, b) => {
    const r = H(a, 9, b, c.seed); if (((a - x) / rx) ** 2 + ((b - z) / rz) ** 2 > 0.9) return;
    if (r < 0.08) q.set(a, y - 1, b, vein); else if (r < 0.1) q.set(a, y, b, bloom); else if (r < 0.104) q.set(a, y, b, id('hush_shrieker', 'hush_sensor')); else if (r < 0.11) q.set(a, y, b, id('hush_sensor', 'hush_vein'));
  }), 2);
  for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283 + 0.4, px = Math.round(x + Math.cos(a) * rx * 0.5), pz = Math.round(z + Math.sin(a) * rz * 0.5); if (Math.abs(px - x) < 5 || Math.abs(pz - z) < 5) continue; pillar(plan, px, pz, y, y + Math.round(h * 0.7), pale, 1); }
  room(plan, x - 4, y, z - 4, x + 4, y + 5, z + 4, M, { wall: hb, ceil: hb }); chest(plan, x, y, z + 2, M, 'sanctum', c); tablet(plan, x, y, z - 2, M);
  sound(plan, x, y, z, 'silence', rx);
  plan.residents = { voidling: 2 + Math.round(c.danger), hushwing: 1, deep_stalker: 1 + (c.danger > 2 ? 1 : 0), ['elite:deep_stalker']: c.danger > 1.5 ? 1 : 0 };
  plan.garrison = { faction: 'hush', posts: [[x, y, z]], raids: false };
};

// ---------- beasts: nests, broods, the roots of the Ember ----------
const nest = (big) => (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, resin = id('brood_resin'), sac = id('brood_sac'), bone = id('bone_pile', 'gravel');
  dome(plan, x, y, z, rx, rz, h, { floor: resin, wallH: Math.round(h * 0.4), seed: c.seed });
  // resin crust on the walls and floor, sacs in clusters, chambers of eggs, bones of the eaten
  plan.op(x - rx, y - 1, z - rz, x + rx, y + 1, z + rz, q => q.cols(x - rx, z - rz, x + rx, z + rz, (a, b) => {
    const e = ((a - x) / rx) ** 2 + ((b - z) / rz) ** 2, r = H(a, 6, b, c.seed); if (e > 0.95) return;
    if (r < 0.05) q.set(a, y, b, sac); else if (r < 0.09) q.set(a, y, b, bone); else if (r < 0.11 && big) { q.set(a, y, b, resin); q.set(a, y + 1, b, sac); }
  }), 2);
  const pods = big ? 3 + rng.int(0, 2) : 1 + rng.int(0, 1), mobs = big ? ['vein_crawler', 'glow_crawler', 'crawler'] : ['crawler', 'glow_crawler', 'burrower'];
  for (const [px, pz] of scatter(rng, x, z, rx - 6, rz - 6, pods, { min: 10 })) { room(plan, px - 3, y, pz - 3, px + 3, y + 4, pz + 3, M, { floor: resin, wall: resin }); plan.op(px - 3, y, pz, px + 3, y + 1, pz, q => { q.set(px - 3, y, pz, 0); q.set(px - 3, y + 1, pz, 0); }, 2); cage(plan, px, y, pz, M, rng.pick(mobs), mobs); put(plan, px + 2, y, pz + 2, sac); }
  chest(plan, x + 2, y, z + 2, M, big ? 'dungeon' : 'cache', c);
  sound(plan, x, y, z, 'skitter', rx);
  plan.residents = big ? { vein_crawler: 2 + Math.round(c.danger * 2), glow_crawler: 2, crawler: 1, ['elite:glow_crawler']: c.danger > 1.4 ? 1 : 0 } : { crawler: 1 + Math.round(c.danger), glow_crawler: 1, burrower: 1 };
};
T.monster_nest = nest(false);
T.brood_nest = nest(true);
T.ember_roots = (plan, c, M) => {
  const { x, y, z, rx, rz, h, rng } = c, root = id('ember_root'), mg = id('magma_rock'), eb = id('cracked_ember_bricks', 'ember_bricks');
  dome(plan, x, y, z, rx, rz, h, { floor: mg, seed: c.seed });
  // roots of the Ember Realm: great curving roots from the vault to the floor, lava pools in troughs, a fallen shrine
  const nr = 4 + rng.int(0, 4);
  for (let k = 0; k < nr; k++) {
    const a0 = rng.f() * 6.283, d0 = rng.range(0.2, 0.7), x0 = x + Math.cos(a0) * rx * d0, z0 = z + Math.sin(a0) * rz * d0, sw = rng.range(4, 10), ph = rng.f() * 6.283, rr = rng.range(1.2, 2.4);
    const top = y + h + 2;   // into the vault: every root is held by the rock above
    plan.op(Math.floor(x0 - sw - 3), y - 1, Math.floor(z0 - sw - 3), Math.ceil(x0 + sw + 3), top, Math.ceil(z0 + sw + 3), q => {
      for (let yy = Math.max(q.y0, y - 1); yy <= Math.min(q.y1, top); yy++) {
        const t = (yy - y) / Math.max(1, top - y), cx2 = x0 + Math.cos(ph + t * 3) * sw * t, cz2 = z0 + Math.sin(ph + t * 3) * sw * t, r2 = rr * (1.4 - t * 0.6);
        for (let a = Math.floor(cx2 - r2); a <= Math.ceil(cx2 + r2); a++) for (let b = Math.floor(cz2 - r2); b <= Math.ceil(cz2 + r2); b++) if ((a - cx2) ** 2 + (b - cz2) ** 2 <= r2 * r2) q.set(a, yy, b, root);
      }
    }, 2);
  }
  for (const [px, pz] of scatter(rng, x, z, rx - 6, rz - 6, 3 + rng.int(0, 3), { min: 9 })) plan.op(px - 2, y - 2, pz - 2, px + 2, y - 1, pz + 2, q => { for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (a * a + b * b <= 5) { q.set(px + a, y - 1, pz + b, M.lava); q.set(px + a, y - 2, pz + b, mg); } }, 2);
  room(plan, x - 4, y, z - 4, x + 4, y + 4, z + 4, M, { wall: (a, b, cc) => b - y < 1 + Math.floor(H(a, 0, cc, c.seed) * 4) ? eb : 0 });   // a fallen shrine: walls broken from the top down chest(plan, x, y, z, M, 'bastion', c); tablet(plan, x + 2, y, z, M);
  cage(plan, x + Math.round(rx * 0.5), y, z, M, 'cinder_imp');
  sound(plan, x, y, z, 'lava', rx);
  plan.residents = { cinder_imp: 1 + Math.round(c.danger), magma_blob: 1, burrower: 1 };
};

// ---------- mazes: procedural labyrinths with themes ----------
// recursive backtracker on an n x m grid (cells 2 blocks + 1 wall), seeded; a few loops knocked through;
// two levels joined by stairs at the far corners; the treasure room at the heart
export function maze(rng, n, m, loops = 0.06) {
  const W = 2 * n + 1, Hh = 2 * m + 1, g = new Uint8Array(W * Hh).fill(1), seen = new Uint8Array(n * m), st = [[0, 0]];
  seen[0] = 1; g[1 + W] = 0;
  while (st.length) {
    const [cx, cz] = st[st.length - 1], nb = [];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = cx + dx, b = cz + dz; if (a >= 0 && b >= 0 && a < n && b < m && !seen[a + b * n]) nb.push([a, b, dx, dz]); }
    if (!nb.length) { st.pop(); continue; }
    const [a, b, dx, dz] = nb[Math.floor(rng.f() * nb.length)];
    seen[a + b * n] = 1; g[(2 * cx + 1 + dx) + (2 * cz + 1 + dz) * W] = 0; g[(2 * a + 1) + (2 * b + 1) * W] = 0; st.push([a, b]);
  }
  for (let i = 0; i < n * m * loops; i++) { const a = 1 + Math.floor(rng.f() * (W - 2)), b = 1 + Math.floor(rng.f() * (Hh - 2)); if ((a + b) & 1) g[a + b * W] = 0; }
  return { W, H: Hh, g, open: (i, j) => i >= 0 && j >= 0 && i < W && j < Hh && g[i + j * W] === 0 };
}
const THEMES = {
  catacomb: { wall: 'bone_bricks', floor: 'cobbled_duskstone', ceil: 'duskstone_bricks', light: 'candle_4_lit', deco: 'bone_pile', mob: 'mirewalker', table: 'crypt' },
  stone: { wall: 'maze_stone', floor: 'polished_duskstone', ceil: 'maze_stone', light: null, deco: 'moss_block', mob: 'burrower', alt: ['stone_mite'], table: 'vault' },
  crystal: { wall: 'cave_crystal', floor: 'lumen_bricks', ceil: 'lumen_bricks', light: 'crystal_cluster', deco: 'crystal_cluster', mob: 'glow_crawler', alt: ['voidling'], table: 'treasury' },
  flooded: { wall: 'mossy_stone_bricks', floor: 'stone_bricks', ceil: 'stone_bricks', light: null, deco: 'water', mob: 'tidewalker', table: 'vault' },
};
function mazeSite(plan, c, M, theme) {
  const { x, y, z, rx, rz, rng } = c, th = THEMES[theme], wall = id(th.wall, 'stone_bricks'), floor = id(th.floor), ceil = id(th.ceil), lamp = th.light ? id(th.light) : 0, deco = id(th.deco);
  const s = 3, n = Math.max(3, Math.floor((2 * rx - 12) / (2 * s))), m = Math.max(3, Math.floor((2 * rz - 12) / (2 * s))), levels = c.band.key === 'shallow' ? 1 : 2;
  plan.mazeTheme = theme;
  for (let L = 0; L < levels; L++) {
    const ly = y - L * 5, mz = maze(rng, n, m), X0 = x - Math.floor(mz.W * s / 2), Z0 = z - Math.floor(mz.H * s / 2);
    if (ly - 1 < c.yMin) break;
    // the outer ring corridor (the gates land on it) and the maze inside
    room(plan, X0 - 3, ly, Z0 - 3, X0 + mz.W * s + 2, ly + 3, Z0 + mz.H * s + 2, M, { floor, wall, ceil, L: 1 });
    plan.op(X0, ly - 1, Z0, X0 + mz.W * s - 1, ly + 4, Z0 + mz.H * s - 1, q => q.cols(X0, Z0, X0 + mz.W * s - 1, Z0 + mz.H * s - 1, (a, b) => {
      const i = Math.floor((a - X0) / s), j = Math.floor((b - Z0) / s), open = mz.open(i, j), r = H(a, ly, b, c.seed);
      for (let k = 0; k <= 3; k++) q.set(a, ly + k, b, open ? 0 : wall);
      if (open && theme === 'flooded') q.set(a, ly - 1, b, M.water);   // wade the channels: the water sits below the walking level, held by the floor round it
      if (open && theme === 'catacomb' && r < 0.03) q.set(a, ly, b, deco);
      if (!open && r < 0.02 && lamp && (theme !== 'catacomb' || ((a + b) & 1))) q.set(a, ly + 1, b, lamp);
    }), 2);
    // entrances from the ring at the middle of each side, stairs between levels at two corners
    plan.op(X0 - 1, ly, Z0 - 1, X0 + mz.W * s, ly + 2, Z0 + mz.H * s, q => {
      const mx = X0 + (Math.floor(mz.W / 2) | 1) * s + 1, mzz = Z0 + (Math.floor(mz.H / 2) | 1) * s + 1;
      for (let k = 0; k <= 2; k++) for (let t = -1; t <= s + 1; t++) { q.set(mx, ly + k, Z0 + t, 0); q.set(mx, ly + k, Z0 + mz.H * s - 1 - t, 0); q.set(X0 + t, ly + k, mzz, 0); q.set(X0 + mz.W * s - 1 - t, ly + k, mzz, 0); }
    }, 2);
    if (L > 0) for (const [a, b] of [[X0 - 2, Z0 - 2], [X0 + mz.W * s + 1, Z0 + mz.H * s + 1]]) plan.op(a, ly, b, a, ly + 5, b, q => { for (let k = 0; k <= 5; k++) q.set(a, ly + k, b, k === 5 ? 0 : id('ladder')); }, 3);
    // the heart: an open room with the hoard (and its keeper)
    room(plan, x - 3, ly, z - 3, x + 3, ly + 3, z + 3, M, { L: 2 });
    plan.op(x - 3, ly - 1, z - 3, x + 3, ly, z + 3, q => { q.box(x - 3, ly, z - 3, x + 3, ly, z + 3, 0); q.box(x - 3, ly - 1, z - 3, x + 3, ly - 1, z + 3, floor); }, 2);   // a dry floor at the heart
    chest(plan, x, ly, z, M, L === levels - 1 ? th.table : 'crypt', c); if (lamp) put(plan, x + 2, ly, z + 2, lamp);
    if (c.danger > 0.3) cage(plan, x - 2, ly, z - 2, M, th.mob, th.alt);
    plan.op(x - 1, ly, z - 3, x + 1, ly + 2, z + 3, q => { for (let k = 0; k <= 2; k++) for (let b = z - 3; b <= z + 3; b++) if (b !== z) { q.set(x, ly + k, b, 0); } }, 2);
  }
  tablet(plan, x - rx + 3, y, z, M);
  sound(plan, x, y, z, theme === 'flooded' ? 'drip' : 'echo', rx);
  plan.residents = theme === 'catacomb' ? { mirewalker: 2 + Math.round(c.danger), bone_archer: 1 } : theme === 'crystal' ? { glow_crawler: 2 } : theme === 'stone' ? { burrower: 2, deep_stalker: c.danger > 1.2 ? 1 : 0 } : { tidewalker: 2 };
  c.gateFrom = 7;   // the gate passages stop at the ring: the maze stays a maze
}

// a small carved crossroads where routes meet without a site: a lamp in the inhabited bands, dark below
T.junction = (plan, c, M) => {
  const { x, y, z } = c;
  room(plan, x - 3, y, z - 3, x + 3, y + 4, z + 3, M, { floor: M.floor });
  pillar(plan, x, z, y, y + 4, M.trim);
  if (c.band.key === 'shallow' || c.band.key === 'deep') put(plan, x + 1, y + 3, z, id('deep_lantern'));
};

// plan one site: the rock mantle, the planner, the gates
export function planSite(plan, ctx) {
  const M = materials(ctx.fam);
  ctx.M = M;
  const pad = 3;
  mantle(plan, ctx.x - ctx.rx - pad, ctx.y - ctx.below - 3, ctx.z - ctx.rz - pad, ctx.x + ctx.rx + pad, ctx.y + ctx.h + 3, ctx.z + ctx.rz + pad, M.rock, ctx.seed);
  (T[ctx.kind] || T.junction)(plan, ctx, M);
  gatePassages(plan, ctx, M, { from: ctx.gateFrom, deck: ctx.deck, rail: ctx.rail });
  plan.kind = ctx.kind;
  return plan;
}
