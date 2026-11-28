// The ember fortress (classic nether-fortress role): the hall-and-bridge stronghold the last Keeper host built in
// the Ember to gather the fallen cores and make a new sun (src/lore/saga.js DESCENT). Ember bricks (nether bricks)
// throughout. A central hall of two floors, four covered bridge-corridors with fence windows, and at their ends:
//   +x the lampwraith balcony: a raised dais with a spawner cage (classic blaze spawner), stairs, a rail
//   -x the wart garden: two soul-silt beds of ember wart (classic nether wart room) with stairs down to them
//   +z a gate tower with a chest       -z a broken span that ends over the lava
// Chests in the corridor alcoves roll the classic nether_bridge table. Charred skeletons and lampwraiths spawn in
// its bounds (src/mobs/realm_folk.js, classic weights). Tablets carry the host's names; a mural shows three lamps.
// Also the ember fossil: bones of the Unlit, buried in the Ash Vale (classic nether fossil role).
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, SKIP } from './core.js';
import { storyFor } from './story.js';
import { makeoverFortress } from './realm_horror.js';
import { sagaLines, MURALS } from '../lore/saga.js';

const id = (n, f) => B[n] ?? (f !== undefined ? B[f] ?? f : 0);

export function planEmberFortress(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8401, seed);
  const cx = site.x, cz = site.z, y0 = site.y ?? 50, pid = plan.id;
  plan.story = storyFor('ember_fortress', rng.sub(1), {});
  plan.story.lines = sagaLines('ember_fortress', rng.sub(2).r, 3, 0.05).concat(plan.story.lines || []);
  plan.story.saga = 'ember_fortress';
  const M = {
    brick: id('ember_bricks'), crack: id('cracked_ember_bricks', 'ember_bricks'), chis: id('chiseled_ember_bricks', 'ember_bricks'), fence: id('ember_brick_fence', 'iron_bars'),
    blood: id('blood_ember_bricks', 'ember_bricks'), soil: id('ashsoil'), wart: id('ember_wart_3', 0), lamp: id('soul_lantern', 'ember_lantern'), lava: B.lava, gild: id('gilded_soot_stone', 'gold_block'),
  };
  const sev = plan.story.severity ?? 0.5;
  const st = (x, y, z) => { const u = H(x, y, z, pid); return u < 0.03 + sev * 0.05 ? 0 : u < 0.2 ? M.crack : M.brick; };
  const R = 9, HH = 12, ARM = 36, W = 2;
  const vox = (dx, dy, dz, x, y, z) => {
    const ax = Math.abs(dx), az = Math.abs(dz), e = Math.max(ax, az);
    // the hall
    if (e <= R) {
      if (dy < 0) return (ax === R && az === R) || (e === R && (ax + az) % 6 === 0) ? M.brick : SKIP;
      if (dy === 0 || dy === HH) return dy === HH && H(x, y, z, pid + 1) < 0.1 + sev * 0.2 ? 0 : M.brick;
      if (dy === 6 && e >= 4 && e < R) return M.brick;                         // the upper floor round a well of air
      if (e === R) { if (Math.min(ax, az) <= W - 1 && dy >= 1 && dy <= 4) return 0; if ((dy === 2 || dy === 3 || dy === 8 || dy === 9) && Math.min(ax, az) % 3 === 0) return M.fence; return st(x, y, z); }
      if (e === 4 && dy === 5 && ax === az) return M.lamp;
      return 0;
    }
    // the four bridge-corridors and their ends
    const along = ax >= az ? dx : dz, side = ax >= az ? az : ax, dir = ax >= az ? (dx > 0 ? 0 : 1) : (dz > 0 ? 2 : 3), d = Math.abs(along);
    if (d > ARM + 6) return SKIP;
    if (d <= ARM - 1 || dir === 3) {
      if (dir === 3 && d > ARM - 10) {                                         // the broken span: deck only, falling away
        if (side > W || dy !== 0) return SKIP;
        return H(x, 0, z, pid + 3) < (d - (ARM - 10)) / 10 ? SKIP : st(x, y, z);
      }
      if (side > W) return SKIP;
      if (dy < 0) return side <= W && (d % 8 === 0) ? M.brick : dy === -1 && side <= W && (d % 8 <= 1 || d % 8 >= 7) ? M.brick : SKIP;
      if (dy === 0 || dy === 5) return dy === 5 && H(x, y, z, pid + 4) < sev * 0.3 ? 0 : M.brick;
      if (side === W) { if ((dy === 2 || dy === 3) && d % 4 === 2) return M.fence; if (dy <= 4) return st(x, y, z); }
      if (side === W - 1 && dy === 4 && d % 8 === 4) return M.lamp;
      return dy <= 4 ? 0 : SKIP;
    }
    // ends: a 13 x 13 room / platform centred at ARM + 4 along the arm
    const lx = d - (ARM + 4), lz = side, le = Math.max(Math.abs(lx), lz);
    if (le > 6) return SKIP;
    if (dir === 0) {                                                           // the lampwraith balcony
      if (dy < 0) return (Math.abs(lx) === 6 && lz === 6) ? M.brick : SKIP;
      if (dy === 0) return M.brick;
      if (le === 6 && dy === 1 && (lx + lz) % 2 === 0) return M.fence;
      if (le <= 1 && dy <= 2) return M.chis;                                  // the dais
      if (le === 2 && dy === 1 && lx === -2) return M.brick;                  // a step up
      return 0;
    }
    if (dir === 1) {                                                           // the wart garden (walled room)
      if (dy < 0) return (Math.abs(lx) === 6 && lz === 6) ? M.brick : SKIP;
      if (dy === 0 || dy === 7) return M.brick;
      if (le === 6) { if (lz <= W - 1 && lx === 6 && dy <= 4) return 0; return (dy === 3 || dy === 4) && (lx + lz) % 3 === 0 ? M.fence : st(x, y, z); }
      if (dy === 1 && lz >= 2 && lz <= 4 && Math.abs(lx) <= 4) return M.soil;
      if (dy === 2 && lz >= 2 && lz <= 4 && Math.abs(lx) <= 4 && H(x, y, z, pid + 6) < 0.8) return M.wart;
      if (dy === 1 && lz === 5) return M.brick;                               // the bed's kerb
      if (dy === 6 && le === 3 && Math.abs(lx) === lz) return M.lamp;
      return 0;
    }
    // dir 2: the gate tower
    if (le > 4) return SKIP;
    if (dy < 0) return (Math.abs(lx) === 4 && lz === 4) ? M.brick : SKIP;
    if (dy === 0 || dy === 9) return M.brick;
    if (le === 4) return lz <= W - 1 && lx === -4 && dy <= 4 ? 0 : (dy === 6 && (lx + lz) % 2 === 0 ? M.fence : st(x, y, z));
    return 0;
  };
  const X0 = cx - ARM - 6, X1 = cx + ARM + 6, Z0 = cz - ARM - 6, Z1 = cz + ARM + 6;
  site.r = ARM + 6;
  // carve the corridors' air (layer 0, only inside the arms and rooms), then the build
  plan.op(X0, y0 + 1, Z0, X1, y0 + HH, Z1, c => c.box(X0, y0 + 1, Z0, X1, y0 + HH, Z1, (x, y, z) => { const v = vox(x - cx, y - y0, z - cz, x, y, z); return v === SKIP ? SKIP : 0; }), 0);
  plan.op(X0, y0 - 26, Z0, X1, y0 + HH, Z1, c => c.box(X0, y0 - 26, Z0, X1, y0 + HH, Z1, (x, y, z) => vox(x - cx, y - y0, z - cz, x, y, z)));
  // mural of three lamps on the hall's inner wall (-z side)
  const mural = MURALS.three_lamps;
  for (let r = 0; r < 5; r++) for (let k = 0; k < 5; k++) {
    const ch = mural[4 - r][k], b = ch === 'G' ? M.gild : ch === 'L' ? M.lamp : M.chis, x = cx - 2 + k, y = y0 + 7 + r, z = cz - R + 1;
    if (ch !== '.') plan.op(x, y, z, x, y, z, c => c.set(x, y, z, b), 2);
  }
  // chests in corridor alcoves (classic nether_bridge), the balcony cage, tablets
  const at = (dir, d, s, dy) => [dir === 0 ? cx + d : dir === 1 ? cx - d : cx + s, y0 + dy, dir === 2 ? cz + d : dir === 3 ? cz - d : cz + s];
  const chests = [at(0, 20, -1, 1), at(2, ARM + 4, 2, 1), rng.chance(0.5) ? at(1, 16, 1, 1) : null].filter(Boolean);
  for (const [x, y, z] of chests) { plan.op(x, y, z, x, y, z, c => c.set(x, y, z, B.chest), 2); plan.mark(x, y, z, { t: 'chest', table: 'ember_fortress', kind: 'ember_fortress' }); }
  const [kx, ky, kz] = at(0, ARM + 4, 0, 3);
  plan.op(kx, ky, kz, kx, ky, kz, c => c.set(kx, ky, kz, B.spawner_cage), 2); plan.mark(kx, ky, kz, { t: 'cage', mob: 'lampwraith' });
  for (const [x, y, z] of [[cx + 3, y0 + 1, cz + 3], at(1, ARM + 4, -4, 1)]) { plan.op(x, y, z, x, y, z, c => c.set(x, y, z, B.lore_tablet), 2); plan.mark(x, y, z, { t: 'lore', altar: true }); }
  makeoverFortress(plan, cx, cz, y0, { R, HH, ARM, pid });
  plan.residents = { cinder_skeleton: 3, lampwraith: 2 };
  plan.piece({ x0: X0, y0, z0: Z0, x1: X1, y1: y0 + HH, z1: Z1 }, 'ember_fortress');
  return plan;
}

// a fossil of the Unlit: a spine and ribs of ancient bone, written only into solid ground (buried; caves and the
// vale's slopes lay parts of it open)
export function planEmberFossil(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8501, seed);
  const cx = site.x, cz = site.z, y0 = site.y ?? 40, bone = id('ancient_bone_block', 'bone_block');
  const len = rng.int(9, 15), alongX = rng.chance(0.5), rib = rng.int(3, 5), tilt = rng.int(-1, 1);
  plan.story = { kind: 'ember_fossil', lines: sagaLines('ember_fossil', rng.sub(2).r, 2), flags: {}, living: false, lootHints: [], state: 'ruined', saga: 'ember_fossil' };
  const cells = [];
  for (let k = 0; k < len; k++) {
    const a = k - (len >> 1), yy = y0 + Math.round(a * tilt * 0.2);
    cells.push([a, yy, 0]);
    if (k % 2 === 0 && k > 1 && k < len - 1) for (const s of [-1, 1]) for (let h = 1; h <= rib; h++) cells.push([a, yy + h, s * Math.round(Math.sin(h / rib * 2.6) * 3)]);
  }
  for (let k = 0; k < 6; k++) cells.push([(len >> 1) + 1 + (k % 2), y0 + 1 + (k >> 1) - 1, (k % 3) - 1]);   // the skull
  site.r = 8;
  plan.op(cx - 9, y0 - 4, cz - 9, cx + 9, y0 + 9, cz + 9, c => {
    for (const [a, y, s] of cells) {
      const x = alongX ? cx + a : cx + s, z = alongX ? cz + s : cz + a, g = c.get(x, y, z);
      if (g !== SKIP && g !== 0 && g !== B.lava && g !== B.bedrock) c.set(x, y, z, bone);
    }
  });
  return plan;
}
