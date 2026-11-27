// Bastions (classic bastion-remnant roles) of the Gilded Deep: ruined halls of Orlhame that fell into the Ember
// with the embers (src/lore/saga.js GILDED_DEEP). Four classic kinds, equally likely:
//   housing   the Warrens: three storeys of cells round an open court, a ramp, the most chests (bastion_other)
//   stables   the Boar Pens: two pen floors joined by ramps, ember fungus on turf, boars (bastion_hoglin_stable)
//   treasure  the Hoard: an open hall round a basalt forge-heart with a magma core and a crown of gold, a raised
//             ring with four spans, two magma spawners, thanes (bastion_treasure)
//   bridge    the Gilded Span: a gate keep and a long bridge to a gate tower (bastion_bridge; its first pool is the lodestone)
// Soot stone (blackstone) throughout, gilded patches, gold blocks, chains, soul lanterns. Each kind has a mural in
// gilded stone on a wall (saga MURALS), a worn tablet with the saga's lines, and story-driven decay.
// Every write is a pure function of world position (one voxel op), so any section cut gives the same blocks.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, SKIP } from './core.js';
import { storyFor } from './story.js';
import { sagaLines, MURALS, sagaMural } from '../lore/saga.js';

export const BASTION_KINDS = ['housing', 'stables', 'treasure', 'bridge'];
const id = (n, f) => B[n] ?? (f !== undefined ? B[f] ?? f : 0);

export function planBastion(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8301, seed);
  const kind = site.variant && BASTION_KINDS.includes(site.variant) ? site.variant : BASTION_KINDS[rng.int(0, 3)];
  site.variant = kind; plan.variant = kind;
  const cx = site.x, cz = site.z, y0 = site.y ?? 40, pid = plan.id;
  // story: the lore's bastion story, led by the saga's lines for this kind of bastion
  plan.story = storyFor('bastion', rng.sub(1), {});
  const sk = 'bastion_' + kind;
  plan.story.lines = sagaLines(sk, rng.sub(2).r, 3).concat(plan.story.lines || []);
  plan.story.saga = sk;
  const M = {
    wall: id('soot_bricks', 'ashen_bricks'), crack: id('cracked_soot_bricks', 'cracked_ashen_bricks'), pol: id('polished_soot_stone', 'soot_stone'),
    raw: id('soot_stone', 'cinderstone'), gild: id('gilded_soot_stone', 'gilded_ashen_bricks'), chis: id('chiseled_soot_stone', 'soot_bricks'),
    gold: B.gold_block, bas: id('smooth_basalt', 'soot_stone'), basp: id('polished_basalt', 'smooth_basalt'), magma: B.magma_rock, lava: B.lava,
    chain: id('iron_chain', 0), lamp: id('soul_lantern', 'ember_lantern'), bars: id('iron_bars', 0), turf: id('ember_turf', 'ashsoil'), fungus: id('ember_fungus', 0),
  };
  const decay = 0.05 + (plan.story.severity ?? 0.5) * 0.08;
  const stone = (x, y, z, base = M.wall) => { const u = H(x, y, z, pid); return u < decay ? 0 : u < 0.22 ? M.crack : u < 0.25 ? M.gild : base; };
  const ragged = (x, z, top, amp = 6) => top - Math.floor(H(x, 0, z, pid + 7) * amp);
  const P = { M, stone, ragged, cx, cz, y0, pid, rng };
  const B0 = (kind === 'bridge' ? BRIDGE : kind === 'stables' ? STABLES : kind === 'treasure' ? TREASURE : HOUSING)(P);
  const R = B0.R, X1 = B0.xMax ?? R;
  site.r = Math.max(R, X1);
  // layer 0: carve the volume clear of cinderstone, then the voxel function of the build (layer 1)
  plan.op(cx - R, y0 + 1, cz - R, cx + X1, y0 + B0.H + 2, cz + R, c => c.box(cx - R, y0 + 1, cz - R, cx + X1, y0 + B0.H + 2, cz + R, (x, y, z) => (B0.keep && B0.keep(x - cx, y - y0, z - cz) ? SKIP : 0)), 0);
  plan.op(cx - R, y0 - 16, cz - R, cx + X1, y0 + B0.H + 2, cz + R, c => c.box(cx - R, y0 - 16, cz - R, cx + X1, y0 + B0.H + 2, cz + R, (x, y, z) => B0.vox(x - cx, y - y0, z - cz, x, y, z)));
  // the mural: a 5 x 5 picture in gilded stone set into a wall
  const mural = MURALS[sagaMural(sk, rng.sub(3).r) || 'ring_sun'];
  if (B0.mural && mural) {
    const [mx, my, mz, ax] = B0.mural;   // lower-left corner, ax: 'x' runs along x, 'z' along z
    for (let r = 0; r < 5; r++) for (let k = 0; k < 5; k++) {
      const ch = mural[4 - r][k], b = ch === 'G' ? M.gild : ch === 'L' ? M.lamp : M.chis;
      const x = cx + mx + (ax === 'x' ? k : 0), z = cz + mz + (ax === 'z' ? k : 0), y = y0 + my + r;
      plan.op(x, y, z, x, y, z, c => c.set(x, y, z, b), 2);
    }
  }
  // chests, tablets and cages: blocks + markers (lootAt reads the marker's classic table)
  const table = { housing: 'bastion_other', stables: 'bastion_hoglin_stable', treasure: 'bastion_treasure', bridge: 'bastion_bridge' }[kind];
  for (const [dx, dy, dz] of B0.chests) { const x = cx + dx, y = y0 + dy, z = cz + dz; plan.op(x, y, z, x, y, z, c => c.set(x, y, z, B.chest), 2); plan.mark(x, y, z, { t: 'chest', table, kind: 'bastion' }); }
  for (const [dx, dy, dz] of B0.tablets) { const x = cx + dx, y = y0 + dy, z = cz + dz; plan.op(x, y, z, x, y, z, c => c.set(x, y, z, B.lore_tablet), 2); plan.mark(x, y, z, { t: 'lore', altar: kind === 'treasure' }); }
  for (const [dx, dy, dz] of B0.cages || []) { const x = cx + dx, y = y0 + dy, z = cz + dz; plan.op(x, y, z, x, y, z, c => c.set(x, y, z, B.spawner_cage), 2); plan.mark(x, y, z, { t: 'cage', mob: 'magma_blob' }); }
  plan.residents = B0.residents;
  plan.piece({ x0: cx - R, y0: y0, z0: cz - R, x1: cx + X1, y1: y0 + B0.H, z1: cz + R }, 'bastion_' + kind);
  return plan;
}

// footing: pillars under the outer wall every 6 down into the lava sea
const pillar = (dx, dz, R) => (Math.abs(dx) >= R - 1 || Math.abs(dz) >= R - 1) && ((dx + 600) % 6 === 0 || (dz + 600) % 6 === 0) && Math.abs(dx) <= R && Math.abs(dz) <= R;
function outer(P, R, Hh, dx, dy, dz, x, y, z) {
  const e = Math.max(Math.abs(dx), Math.abs(dz));
  if (e > R) return SKIP;
  if (dy < 0) return pillar(dx, dz, R) && (Math.abs(dx) === R || Math.abs(dz) === R) ? P.M.raw : SKIP;
  if (e >= R - 1) {
    const top = P.ragged(x, z, Hh);
    const gate = Math.min(Math.abs(dx), Math.abs(dz)) <= 1 && dy >= 1 && dy <= 4;
    if (gate) return 0;
    if (dy <= top) return P.stone(x, y, z, dy % 7 === 0 ? P.M.pol : P.M.wall);
    if (dy === top + 1 && e === R && (dx + dz) % 2 === 0) return P.stone(x, y, z);
    return 0;
  }
  return null;   // inside: the kind decides
}

function TREASURE(P) {
  const R = 20, Hh = 28, { M } = P;
  return {
    R, H: Hh,
    vox(dx, dy, dz, x, y, z) {
      const o = outer(P, R, Hh, dx, dy, dz, x, y, z); if (o !== null) return o;
      const ax = Math.abs(dx), az = Math.abs(dz), e = Math.max(ax, az), d = Math.hypot(dx, dz);
      if (dy < 0) return SKIP;
      if (dy === 0) return d < 4.5 && d > 2.5 ? M.lava : e <= 2 ? M.bas : (H(x, 1, z, P.pid) < 0.05 ? M.gild : M.pol);
      // the forge-heart: basalt shell, magma core, crown of gold
      if (e <= 2 && dy <= 10) return e <= 1 ? M.magma : (H(x, y, z, P.pid + 3) < 0.15 ? M.magma : M.basp);
      if (e <= 1 && dy === 11) return M.gold;
      if (e <= 1 && dy === 12 && H(x, y, z, P.pid + 4) < 0.5) return M.gold;
      // gold heaped round the heart on the floor
      if (dy === 1 && d > 4.5 && d < 7 && H(x, 2, z, P.pid) < 0.35) return H(x, 3, z, P.pid) < 0.5 ? M.gold : M.gild;
      // the raised ring and its four spans to the heart
      if (dy === 12 && e >= 7 && e <= 10) return P.stone(x, y, z, M.pol);
      if (dy === 12 && Math.min(ax, az) <= 1 && e > 2 && e < 7) return M.wall;
      if (dy === 13 && e === 7 && (ax + az) % 2 === 0 && !(Math.min(ax, az) <= 1)) return M.bars || 0;
      // ring supports
      if (dy < 12 && (e === 8 || e === 10) && ax % 5 === 0 && az % 5 === 0) return M.wall;
      // chains hanging from the wall tops toward the heart
      if (dy > 14 && dy < 24 && ax === 0 && az === 12) return M.chain || 0;
      if (dy > 14 && dy < 24 && az === 0 && ax === 12) return M.chain || 0;
      if (dy === 13 && e === 10 && ax === az) return M.lamp;
      return 0;
    },
    chests: [[8, 13, 8], [-8, 13, -8]],
    cages: [[9, 13, 0], [-9, 13, 0]],
    tablets: [[0, 13, 9]],
    mural: [-2, 3, -(R - 2), 'x'],
    residents: { ember_haggler: 2, cinder_thane: 4 },
  };
}

function HOUSING(P) {
  const R = 20, Hh = 26, { M } = P, floors = [0, 9, 18];
  return {
    R, H: Hh,
    vox(dx, dy, dz, x, y, z) {
      const o = outer(P, R, Hh, dx, dy, dz, x, y, z); if (o !== null) return o;
      const ax = Math.abs(dx), az = Math.abs(dz), e = Math.max(ax, az);
      if (dy < 0) return SKIP;
      const ring = e >= R - 9;
      if (dy === 0) return e <= 3 ? (e <= 1 ? M.gold : M.lava) : M.pol;
      if (ring && floors.includes(dy)) return H(x, y, z, P.pid + 9) < 0.04 ? 0 : P.stone(x, y, z, M.pol);
      // cell walls: across the ring every 7, with a doorway on the court side; the court-side wall has windows
      const st = floors.findLast(f => f < dy), k = dy - st;
      if (ring && st !== undefined && k <= 6) {
        const along = ax >= az ? dz : dx, inner = e === R - 9;
        if (inner) return k >= 2 && k <= 3 && ((along + 600) % 4 === 0) ? 0 : (k <= 1 && ((along + 600) % 7 === 3)) ? 0 : P.stone(x, y, z);
        if ((along + 600) % 7 === 0 && !(e === R - 6 && k <= 2)) return P.stone(x, y, z);
        if (k === 1 && e === R - 2 && (along + 600) % 7 === 4 && H(x, y, z, P.pid + 11) < 0.3) return M.gild;   // a gold mark in every cell
      }
      // a ramp in the court climbing to each storey
      if (!ring && dx >= -9 && dx <= -6) { const h = Math.floor((dz + 10) * 0.9); if (dz >= -10 && dz <= 10 && dy === h) return M.wall; }
      if (!ring && dx >= 6 && dx <= 9) { const h = 9 + Math.floor((10 - dz) * 0.9); if (dz >= -10 && dz <= 10 && dy === h) return M.wall; }
      if (!ring && dy === 8 && e === 10 && ax % 3 === 0) return M.lamp;
      return 0;
    },
    chests: [[14, 1, 6], [-15, 10, -4], [5, 19, 15], [-6, 1, -15]],
    tablets: [[13, 1, -3], [-3, 10, 14]],
    mural: [-(R - 2), 2, -2, 'z'],
    residents: { ember_haggler: 6, cinder_thane: 1 },
  };
}

function STABLES(P) {
  const R = 18, Hh = 20, { M } = P;
  return {
    R, H: Hh,
    vox(dx, dy, dz, x, y, z) {
      const o = outer(P, R, Hh, dx, dy, dz, x, y, z); if (o !== null) return o;
      const ax = Math.abs(dx), az = Math.abs(dz), e = Math.max(ax, az);
      if (dy < 0) return SKIP;
      // the lower pen: turf in patches with ember fungus (what the boars come back for)
      if (dy === 0) return H(x, 5, z, P.pid) < 0.45 ? M.turf : M.pol;
      if (dy === 1 && M.fungus && H(x, 6, z, P.pid) < 0.06 && H(x, 5, z, P.pid) < 0.45) return M.fungus;
      // the upper pen ring and its rail
      if (dy === 9 && e >= R - 7) return P.stone(x, y, z, M.pol);
      if (dy === 10 && e === R - 7 && (ax + az) % 2 === 0 && !(Math.min(ax, az) <= 1)) return M.bars || 0;
      if (dy === 10 && e >= R - 6 && H(x, 7, z, P.pid) < 0.04 && M.fungus) return M.fungus;
      // ramps the forge-boars climbed (two, diagonal)
      for (const s of [-1, 1]) if (dz * s >= 8 && dz * s <= 9) { const h = Math.floor((dx * s + 10) * 0.5); if (dx * s >= -10 && dx * s <= 8 && dy === h && h <= 9) return M.wall; }
      // pen dividers on the lower floor
      if (dy >= 1 && dy <= 2 && (ax === 6 || az === 6) && e <= 10 && (ax + az) % 3 !== 0) return M.bars || P.stone(x, y, z);
      // the cold bellows: a broken frame of chiseled stone and chain at the centre
      if (e <= 1 && dy >= 1 && dy <= 4 && (ax + az + dy) % 2 === 0) return M.chis;
      if (e <= 1 && dy >= 5 && dy <= 8 && ax === az) return M.chain || 0;
      return 0;
    },
    chests: [[13, 10, 13], [-13, 10, -12]],
    tablets: [[-12, 10, 13], [3, 1, -3]],
    mural: [-2, 1, (R - 2), 'x'],
    residents: { cinder_boar: 5, ember_haggler: 2 },
  };
}

function BRIDGE(P) {
  const R = 10, Hh = 18, L = 32, T = 5, { M } = P;   // keep half-size, bridge end (dx), gate tower half-size
  return {
    R, H: Hh, xMax: L + T,
    vox(dx, dy, dz, x, y, z) {
      const ax = Math.abs(dx), az = Math.abs(dz), e = Math.max(ax, az);
      // the keep
      if (dx <= R) {
        const o = outer(P, R, Hh, dx, dy, dz, x, y, z); if (o !== null) return o;
        if (dy < 0) return SKIP;
        if (dy === 0 || dy === 8) return H(x, y, z, P.pid + 2) < 0.05 && dy === 8 ? 0 : M.pol;
        if (dy === 1 && e <= 1) return M.gold;
        if (dy === 7 && e === 6 && ax % 3 === 0) return M.lamp;
        return 0;
      }
      // the span: a 5-wide deck with a rail, arches into the lava every 8
      if (dx < L - T) {
        if (az > 3) return SKIP;
        if (dy === 0) return az <= 2 ? (H(x, y, z, P.pid + 5) < 0.04 ? 0 : P.stone(x, y, z, M.pol)) : SKIP;
        if (dy === 1 && az === 3) return (dx % 2 === 0) ? P.stone(x, y, z) : SKIP;
        if (dy === 1 && az === 2 && (dx % 8 === 0)) return M.lamp;
        if (dy < 0 && az <= 2) { const ph = ((dx % 8) + 8) % 8, arch = Math.min(ph, 8 - ph); return arch === 0 ? M.raw : dy === -1 && arch <= 2 ? M.wall : SKIP; }
        return SKIP;
      }
      // the gate tower
      const tx = dx - L, at = Math.max(Math.abs(tx), az);
      if (at > T) return SKIP;
      if (dy < 0) return at === T && (Math.abs(tx) === T && az === T) ? M.raw : SKIP;
      if (dy === 0) return M.pol;
      const top = P.ragged(x, z, 13, 4);
      if (at === T) return dy <= top ? (az <= 1 && tx === -T && dy <= 3 ? 0 : P.stone(x, y, z)) : 0;
      if (dy === top - 1 && at < T) return M.wall;
      return 0;
    },
    keep: (dx, dy, dz) => dx > R && dx < L - T,   // the span runs over open lava: do not carve the cavern there
    chests: [[L + 2, 1, 2], [-6, 9, 6]],
    tablets: [[L - 2, 1, -3], [6, 1, -6]],
    mural: [-(R - 2), 2, -2, 'z'],
    residents: { ember_haggler: 3, cinder_thane: 1 },
  };
}
