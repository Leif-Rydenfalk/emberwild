// Abandoned mines: a timber headframe over a shaft at the surface, then a jigsaw network of timbered
// galleries, crossings, turns, inclines, ladder shafts down to deeper levels and worked-out caverns.
// Rails along the main galleries (mine_track) with carts left on them (markers { t: 'cart', cart }), timber,
// ladders, barrels, windlasses. Working mines (site.living) are lit and kept; abandoned ones age (palette decay). The story collapses galleries (cave-ins with
// a trapped cart and bones), floods the lowest level or leaves a sealed ritual chamber.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, Occ, H, box } from './core.js';
import { makePalette, Decay } from './palette.js';
import { storyFor } from './story.js';
import { jigsaw } from './jigsaw.js';
import { levelSite, roof } from './arch.js';
import { chestFor, tunnel, under } from './below.js';

export function planMine(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7301, seed);
  const biome = T.biome(site.x, site.z);
  const story = plan.story = storyFor('mine', rng.sub(1), { biome, living: !!site.living });
  const P = makePalette(rng.sub(2), biome, story, { roof: 'shingle', wood: site.badlands ? 'dusk' : undefined });   // badlands mines: dark timber (classic)
  const D = new Decay(P, rng, story), sev = story.severity, F = story.flags;
  const occ = new Occ(8), sx = site.x, sz = site.z, gy = T.ground(sx, sz), my = site.y;
  const wood = P.W, post = wood.fence, beam = wood.planks, log = wood.log;
  const tw = rng.int(3, 5);             // timber interval: wide or tight framing per mine
  const ore = [B.iron_ore, B.coal_ore, B.copper_ore ?? B.iron_ore, B.gold_ore].filter(v => v !== undefined);
  const seam = rng.pick(ore);
  // frame helper: set at local coords through the piece frame
  const opL = (F, lb, fn) => { const wb = F.wbox(lb); plan.op(wb.x0, wb.y0, wb.z0, wb.x1, wb.y1, wb.z1, c => fn(c)); };
  const decayed = (x, y, z, p) => H(x, y, z, P.seed + 7) < p;
  const pieces = {
    gallery: {
      weight: 6, params: r => ({ len: r.int(7, 15), w: r.chance(0.3) ? 2 : 1 }), box: p => [-p.w - 1, -1, 0, p.w + 1, 3, p.len - 1],
      exits: p => [{ at: [0, 0, p.len], d: 'f' }, { at: [p.w + 1, 0, p.len >> 1], d: 'r', p: 0.22 }, { at: [-p.w - 1, 0, (p.len >> 1) - 1], d: 'l', p: 0.12 }],
      build(plan, Fm, p) {
        if (H(Fm.x, Fm.y, Fm.z, P.seed + 9) < 0.3) { const [x, y, z] = Fm.w(0, 0, (p.len >> 1) + 1), h = H(x, y, z, P.seed + 10); plan.mark(x, y, z, { t: 'cart', cart: h < 0.25 ? 'chest_cart' : 'mine_cart', ore: h > 0.25 && h < 0.7 ? 'seam' : null, table: h < 0.25 ? 'mine' : null }); }   // a cart on the rails (the vehicles system spawns it)
        if (H(Fm.x, Fm.y, Fm.z, P.seed + 6) < 0.25) { const [x, y, z] = Fm.w(p.w + 1, 0, p.len >> 1); plan.mark(x, y, z, { t: 'chest', table: 'mine', kind: 'mine', rotten: chestFor(story, H(x, y, z, P.seed)) !== B.chest }); }
        opL(Fm, [-p.w - 1, -1, 0, p.w + 1, 3, p.len - 1], c => {
          for (let lz = 0; lz < p.len; lz++) for (let lx = -p.w; lx <= p.w; lx++) {
            const [x, y, z] = Fm.w(lx, 0, lz);
            for (let k = 0; k <= 2; k++) c.set(x, y + k, z, 0);
            const fl = c.get(x, y - 1, z); if (fl === 0 || fl === B.water || fl === B.lava || fl === -1) c.set(x, y - 1, z, beam);
            if (H(x, 1, z, P.seed) < 0.04) c.set(x, y - 1, z, B.gravel);
            if (p.w === 1 ? lx === 0 : lx === 0) { if (B.mine_track !== undefined && (story.living || H(x, 2, z, P.seed) > 0.25)) c.set(x, y, z, B.mine_track); }   // rails (gaps where they were torn up)
            // timber set: two posts and a cap beam
            if (lz % tw === 1) {
              if (Math.abs(lx) === p.w && !decayed(x, 3, z, 0.15 * sev)) { c.set(x, y, z, post); c.set(x, y + 1, z, post); }
              if (!decayed(x, 4, z, 0.2 * sev)) c.set(x, y + 2, z, log);
            } else if (Math.abs(lx) === p.w && decayed(x, y + 2, z, 0.05 + (F.webs ? 0.12 : 0))) c.set(x, y + 2, z, B.silk_web);
            // the seam shows in the walls
            for (const s of [-1, 1]) { const [wx, wy, wz] = Fm.w(lx + s * (p.w + 1) * (Math.abs(lx) === p.w ? 1 : 0), 0, lz); if (Math.abs(lx) === p.w && H(wx, wy + 1, wz, P.seed + 3) < 0.07) c.set(wx, wy + 1, wz, seam); }
          }
          // a lantern on one post in every few sets
          for (let lz = 1; lz < p.len; lz += tw * 2) { const [x, y, z] = Fm.w(-p.w, 2, lz); if (H(x, y, z, P.seed + 5) < 0.4) c.set(x, y - 1, z, B.old_lantern); }
          // barrels / a chest in an alcove
          if (H(Fm.x, Fm.y, Fm.z, P.seed + 6) < 0.25) { const [x, y, z] = Fm.w(p.w + 1, 0, p.len >> 1); c.set(x, y, z, chestFor(story, H(x, y, z, P.seed))); c.set(x, y + 1, z, 0); }
          else if (H(Fm.x, Fm.y, Fm.z, P.seed + 8) < 0.3) { const [x, y, z] = Fm.w(-p.w, 0, (p.len >> 1) + 1); c.set(x, y, z, B.barrel); }
        });
      },
    },
    crossing: {
      weight: 2, box: [-3, -1, 0, 3, 4, 6], exits: [{ at: [0, 0, 7], d: 'f', p: 0.85 }, { at: [-4, 0, 3], d: 'l', p: 0.8 }, { at: [4, 0, 3], d: 'r', p: 0.8 }],
      build(plan, Fm) {
        opL(Fm, [-3, -1, 0, 3, 4, 6], c => {
          for (let lz = 0; lz <= 6; lz++) for (let lx = -3; lx <= 3; lx++) {
            const [x, y, z] = Fm.w(lx, 0, lz), edge = Math.abs(lx) === 3 || lz === 0 || lz === 6;
            if (edge && !(lx === 0 || lz === 3)) continue;
            for (let k = 0; k <= 3; k++) c.set(x, y + k, z, 0);
            c.set(x, y - 1, z, beam);
            if ((Math.abs(lx) === 2) && (lz === 1 || lz === 5)) { for (let k = 0; k <= 2; k++) c.set(x, y + k, z, log); }
            if (Math.abs(lx) <= 2 && lz >= 1 && lz <= 5 && (lz === 1 || lz === 5 || Math.abs(lx) === 2)) c.set(x, y + 3, z, log);
          }
          const [x, y, z] = Fm.w(0, 0, 3); c.set(x, y + 3, z, P.chain); c.set(x, y + 2, z, B.old_lantern);
        });
      },
    },
    incline: {
      weight: 2, params: r => ({ n: r.int(4, 8) }), box: p => [-2, -p.n - 1, 0, 2, 3, p.n + 1], exits: p => [{ at: [0, -p.n, p.n + 2], d: 'f' }],
      build(plan, Fm, p) {
        opL(Fm, [-2, -p.n - 1, 0, 2, 3, p.n + 1], c => {
          for (let lz = 0; lz <= p.n + 1; lz++) for (let lx = -1; lx <= 1; lx++) {
            const dy = -Math.min(lz, p.n), [x, y, z] = Fm.w(lx, dy, lz);
            for (let k = 0; k <= 3; k++) c.set(x, y + k, z, 0);
            c.set(x, y - 1, z, lz <= p.n && lz > 0 ? (lx === 0 ? P.S.rstair + Fm.dir('b') : P.rough(x, y - 1, z)) : beam);
            if (lz % 3 === 0 && Math.abs(lx) === 1) { c.set(x, y, z, post); c.set(x, y + 1, z, post); c.set(x, y + 2, z, log); }
          }
        });
      },
    },
    shaft: {
      weight: 1.5, max: 3, params: r => ({ n: r.int(10, 18) }), box: p => [-2, -p.n - 1, 0, 2, 3, 4], exits: p => [{ at: [0, -p.n, 5], d: 'f' }],
      build(plan, Fm, p) {
        opL(Fm, [-2, -p.n - 1, 0, 2, 3, 4], c => {
          for (let ly = -p.n; ly <= 2; ly++) for (let lz = 1; lz <= 3; lz++) for (let lx = -1; lx <= 1; lx++) {
            const [x, y, z] = Fm.w(lx, ly, lz);
            const wall = Math.abs(lx) === 1 && (lz === 1 || lz === 3);
            c.set(x, y, z, wall && (ly % 4 === 0) ? log : 0);
          }
          for (let ly = -p.n; ly <= 0; ly++) { const [x, y, z] = Fm.w(0, ly, 3); c.set(x, y, z, B.ladder); const [bx, by, bz] = Fm.w(0, ly, 4); if (c.get(bx, by, bz) === 0) c.set(bx, by, bz, P.rough(bx, by, bz)); }
          for (let lz = 0; lz <= 4; lz++) { const [x, y, z] = Fm.w(0, -p.n - 1, lz); c.set(x, y, z, beam); const [ax, ay, az] = Fm.w(0, -p.n, lz); c.set(ax, ay, az, lz === 3 ? B.ladder : 0); c.set(ax, ay + 1, az, lz === 3 ? B.ladder : 0); c.set(ax, ay + 2, az, 0); }
          // windlass over the shaft
          for (const lx of [-1, 1]) { const [x, y, z] = Fm.w(lx, 1, 2); c.set(x, y, z, post); }
          const [wx, wy, wz] = Fm.w(0, 2, 2); c.set(wx, wy, wz, log);
        });
      },
    },
    cavern: {
      weight: 1.2, max: 3, minDepth: 2, params: r => ({ hw: r.int(3, 6), L: r.int(7, 13), h: r.int(4, 6) }), box: p => [-p.hw - 1, -1, 0, p.hw + 1, p.h + 1, p.L],
      exits: p => [{ at: [0, 0, p.L + 1], d: 'f', p: 0.6 }, { at: [-p.hw - 2, 0, p.L >> 1], d: 'l', p: 0.5 }, { at: [p.hw + 2, 0, p.L >> 1], d: 'r', p: 0.5 }],
      build(plan, Fm, p) {
        if (story.flags.altar && !plan._altar) { plan._altar = true; p.altar = true; const [ax, ay, az] = Fm.w(0, 0, p.L >> 1); plan.mark(ax, ay, az, { t: 'lore', kind: 'mine', altar: true }); }
        { const [kx, ky, kz] = Fm.w(-2, 0, p.L - 2); if (H(kx, ky, kz, P.seed + 9) < 0.6) plan.mark(kx, ky, kz, { t: 'chest', table: 'mine', kind: 'mine', rotten: chestFor(story, H(kx, ky, kz, P.seed)) !== B.chest }); }
        opL(Fm, [-p.hw - 1, -1, 0, p.hw + 1, p.h + 1, p.L], c => {
          for (let lz = 0; lz <= p.L; lz++) for (let lx = -p.hw - 1; lx <= p.hw + 1; lx++) {
            const [x, y, z] = Fm.w(lx, 0, lz);
            const e = (Math.abs(lx) / (p.hw + 1)) ** 2 + ((lz - p.L / 2) / (p.L / 2 + 1)) ** 2;
            if (e > 1 && !(lx === 0)) continue;
            const hh = Math.round(p.h * (1 - e * 0.6) + H(x, 0, z, P.seed) * 1.5);
            for (let k = 0; k <= hh; k++) c.set(x, y + k, z, 0);
            if (H(x, 1, z, P.seed + 2) < 0.08) c.set(x, y, z, B.gravel);
            if (e > 0.75 && H(x, hh, z, P.seed + 4) < 0.25) c.set(x, y + hh, z, seam);
            if (lx % 4 === 0 && lz % 4 === 2 && e < 0.6) for (let k = 0; k < hh; k++) c.set(x, y + k, z, k === hh - 1 ? beam : log);
          }
          const [bx, by, bz] = Fm.w(2, 0, 2); c.set(bx, by, bz, B.barrel); c.set(bx, by + 1, bz, B.barrel);
          const [kx, ky, kz] = Fm.w(-2, 0, p.L - 2);
          if (H(kx, ky, kz, P.seed + 9) < 0.6) c.set(kx, ky, kz, chestFor(story, H(kx, ky, kz, P.seed)));
          if (p.altar) { const [ax, ay, az] = Fm.w(0, 0, p.L >> 1); c.set(ax, ay, az, B.altar_stone ?? B.obsidian); }
        });
      },
    },
    collapse: {
      weight: F.cavein ? 1 : 0.3, max: 2, minDepth: 3, terminal: true, params: r => ({ len: r.int(5, 9) }), box: p => [-2, -1, 0, 2, 3, p.len], exits: [],
      build(plan, Fm, p) {
        { const [tx, ty, tz] = Fm.w(-1, 0, 2); if (H(tx, ty, tz, P.seed + 3) < 0.5) plan.mark(tx, ty, tz, { t: 'lore', kind: 'mine' }); }
        opL(Fm, [-2, -1, 0, 2, 3, p.len], c => {
          for (let lz = 0; lz <= p.len; lz++) for (let lx = -1; lx <= 1; lx++) {
            const [x, y, z] = Fm.w(lx, 0, lz), fill = lz >= p.len - 3 + Math.floor(H(x, 0, z, P.seed) * 2);
            for (let k = 0; k <= 2; k++) c.set(x, y + k, z, fill ? (H(x, y + k, z, P.seed + 1) < 0.5 ? B.gravel : P.rough(x, y + k, z)) : (k === 0 && lz > p.len - 6 && H(x, k, z, P.seed + 2) < 0.4 ? B.gravel : 0));
            c.set(x, y - 1, z, beam);
            if (lz === 1 && Math.abs(lx) === 1) { c.set(x, y, z, post); c.set(x, y + 1, z, decayed(x, 1, z, 0.5) ? 0 : post); }
          }
          // a trapped cart (a barrel on planks) and the miners who did not get out
          const [cx2, cy2, cz2] = Fm.w(0, 0, p.len - 4); c.set(cx2, cy2, cz2, B.barrel);
          const [bx, by, bz] = Fm.w(1, 0, p.len - 5); c.set(bx, by, bz, B.bone_pile ?? B.ancient_bone_block);
          const [tx, ty, tz] = Fm.w(-1, 0, 2); if (H(tx, ty, tz, P.seed + 3) < 0.5) c.set(tx, ty, tz, B.lore_tablet);
        });
      },
    },
    spawner: {
      weight: 0.7, max: 2, minDepth: 2, terminal: true, box: [-3, -1, 0, 3, 4, 6], exits: [],
      build(plan, Fm) {
        { const [x, y, z] = Fm.w(0, 0, 3); plan.mark(x, y, z, { t: 'cage', mob: 'silk' }); }
        opL(Fm, [-3, -1, 0, 3, 4, 6], c => {
          for (let lz = 0; lz <= 6; lz++) for (let lx = -3; lx <= 3; lx++) {
            const [x, y, z] = Fm.w(lx, 0, lz), edge = Math.abs(lx) === 3 || lz === 6;
            for (let k = 0; k <= 3; k++) c.set(x, y + k, z, edge ? 0 : (H(x, y + k, z, P.seed + 11) < 0.25 ? B.silk_web : 0));
          }
          const [x, y, z] = Fm.w(0, 0, 3); c.set(x, y, z, B.spawner_cage);
        });
      },
    },
  };
  // a mine reached by an adit (a slot from a valley composition, or a hillside site): a timbered mouth in
  // the slope, a level drift into the hill to the workings; otherwise a headframe over a shaft
  if (site.adit) mineMouth(plan, site.adit, sx, sz, my, P, D, story, rng);
  else {
  // surface: headframe over the shaft and a small spoil heap
  const sh = rng.int(4, 6);
  levelSite(plan, sx - 4, sz - 4, sx + 4, sz + 4, gy, { margin: 2, clear: 10, top: null, found: (x, y, z) => P.rough(x, y, z), surface: T.biome(sx, sz) === 'desert' ? B.sand : B.grass });
  plan.op(sx - 4, my - 2, sz - 4, sx + 4, gy + sh + 6, sz + 4, c => {
    for (let x = sx - 4; x <= sx + 4; x++) for (let z = sz - 4; z <= sz + 4; z++) c.set(x, gy, z, Math.abs(x - sx) <= 1 && Math.abs(z - sz) <= 1 ? 0 : (H(x, 1, z, P.seed) < 0.4 ? B.gravel : beam));
    // shaft down to the first level with a ladder
    for (let y = my; y < gy + 1; y++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) c.set(sx + dx, y, sz + dz, (dx || dz) && (y - my) % 5 === 0 ? log : 0);
    for (let y = my; y <= gy; y++) c.set(sx, y, sz - 1, B.ladder);
    // headframe: four legs, a cross-beam, a windlass and a little roof
    const top = gy + sh;
    for (const [a, b] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) for (let y = gy + 1; y <= top; y++) if (!D.on || D.keep(sx + a, y, sz + b, top, gy)) c.set(sx + a, y, sz + b, log);
    for (let a = -2; a <= 2; a++) { if (!D.on || D.keep(sx + a, top, sz, top + 1, gy)) c.set(sx + a, top, sz, log); }
    c.set(sx, top - 1, sz, P.chain); c.set(sx, top - 2, sz, P.chain);
    c.set(sx - 3, gy + 1, sz + 2, B.barrel); c.set(sx + 3, gy + 1, sz - 2, B.barrel);
    c.set(sx + 3, gy + 1, sz + 3, B.oak_fence); c.set(sx + 3, gy + 2, sz + 3, story.living ? B.old_lantern : 0);
  });
  roof(plan, 'gable', sx - 2, sz - 2, sx + 2, sz + 2, gy + sh + 1, true, P.R, () => beam, D, { over: 1, loss: (F.roofLoss || 0.3) * sev, seed: P.seed });
  // spoil heap
  plan.op(sx + 5, gy - 2, sz - 6, sx + 12, gy + 6, sz + 2, c => c.cols(sx + 5, sz - 6, sx + 12, sz + 2, (x, z) => {
    const d = Math.hypot(x - sx - 8, z - sz + 2), h = Math.round(3.5 - d + H(x, 0, z, P.seed) * 1.2);
    const g = c.ground(x, z); for (let k = 1; k <= h; k++) c.set(x, g + k, z, H(x, k, z, P.seed + 1) < 0.6 ? B.gravel : P.rough(x, g + k, z));
  }), 2);
  if (rng.chance(0.6)) { plan.put(sx + 3, gy + 1, sz, B.lore_tablet); plan.mark(sx + 3, gy + 1, sz, { t: 'lore', kind: 'mine' }); }
  }
  // the surface works round the shaft: an open pit (copper and iron near the top), spoil heaps, a tool shed, and
  // for a working mine the smelter where the carts tip, lanterns on posts; each mine its own mix
  surfaceWorks(plan, site, T, P, story, rng.sub(900), sx, sz, gy, seam);
  // galleries: from the shaft foot, out along a few headings
  const R = site.r || 90;
  const bounds = { x0: sx - R, x1: sx + R, z0: sz - R, z1: sz + R, y0: my - 50, y1: gy - 6 };
  occ.add(box(sx - 2, my - 1, sz - 2, sx + 2, gy + 10, sz + 2), 'shaft');
  const heads = rng.shuffle([0, 1, 2, 3].filter(d => !site.adit || d !== site.adit.facing)).slice(0, rng.int(2, 3));
  let all = [];
  for (const h of heads) {
    const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][h];
    // every piece stays under rock: its roof below the ground at its corners (a mine never opens into the air)
    const fits = wb => [[wb.x0, wb.z0], [wb.x1, wb.z0], [wb.x0, wb.z1], [wb.x1, wb.z1], [(wb.x0 + wb.x1) >> 1, (wb.z0 + wb.z1) >> 1]].every(([a, b]) => T.ground(a, b) >= wb.y1 + 3);
    all = all.concat(jigsaw(plan, { pieces, rng: rng.sub(500 + h), occ, bounds, fits, maxDepth: rng.int(6, 10), maxPieces: rng.int(12, 26), pad: 0,
      cap(plan2, Fm) { const [x, y, z] = Fm.w(0, 0, 0); plan2.op(x - 1, y, z - 1, x + 1, y + 2, z + 1, c => { for (let k = 0; k <= 2; k++) c.soft(x, y + k, z, H(x, k, z, P.seed) < 0.5 ? B.gravel : 0); }); } },
    { x: sx + dx * 4, y: my, z: sz + dz * 4, h, piece: 'gallery' }));
  }
  plan.op(sx - 4, my - 1, sz - 4, sx + 4, my + 3, sz + 4, c => { for (const h of heads) { const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][h]; for (let t = 0; t <= 4; t++) for (let k = 0; k <= 2; k++) c.set(sx + dx * t, my + k, sz + dz * t, 0); } c.box(sx - 1, my, sz - 1, sx + 1, my + 2, sz + 1, (x, y, z) => x === sx && z === sz - 1 ? B.ladder : 0); });
  plan.mineParts = all; plan.palette = P;
  // the lowest level floods when the story says so
  if (F.flood) {
    let low = 1e9; for (const p of all) low = Math.min(low, p.box.y0 + 1);
    const lv = low + 1;
    for (const p of all) if (p.box.y0 + 1 <= lv) plan.op(p.box.x0, p.box.y0, p.box.z0, p.box.x1, lv, p.box.z1, c => c.box(p.box.x0, p.box.y0 + 1, p.box.z0, p.box.x1, lv, p.box.z1, (x, y, z) => c.get(x, y, z) === 0 ? B.water : -1), 2);
  }
  return plan;
}

// the mouth of an adit: a timber frame set into the hill face, a cut terrace in front, the spoil heap
// tipped down the slope, a cart (barrel on planks) left at the mouth; the drift runs level to the workings
function mineMouth(plan, ad, sx, sz, my, P, D, story, rng) {
  const [fx, fz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][ad.facing], px = fz ? 1 : 0, pz = fx ? 1 : 0, ax = ad.x, az = ad.z, ay = my;
  const log = P.W.log, beam = P.W.planks, T = plan.T;
  // the terrace in front of the mouth
  levelSite(plan, Math.min(ax, ax + fx * 5) - 2 * px, Math.min(az, az + fz * 5) - 2 * pz, Math.max(ax, ax + fx * 5) + 2 * px, Math.max(az, az + fz * 5) + 2 * pz, ay - 1, { margin: 2, clear: 5, top: B.gravel, found: (x, y, z) => P.rough(x, y, z) });
  // the drift from the mouth into the hill
  tunnel(plan, ax, az, sx, sz, ay, P, { xFirst: !!fx, collapse: story.flags.cavein ? 0.08 : 0 });
  plan.op(ax - 3, ay - 1, az - 3, ax + 3, ay + 5, az + 3, c => {
    for (const o of [-2, 2]) for (let q = ay; q <= ay + 3; q++) c.set(ax + px * o, q, az + pz * o, log);
    for (let o = -2; o <= 2; o++) { c.set(ax + px * o, ay + 3, az + pz * o, log); c.set(ax + px * o - fx, ay + 4, az + pz * o - fz, beam); }
    for (let o = -1; o <= 1; o++) for (let q = ay; q <= ay + 2; q++) c.set(ax + px * o, q, az + pz * o, 0);
    // retaining walls into the slope
    for (const o of [-3, 3]) for (let q = ay; q <= ay + 2; q++) for (let k = 0; k <= 2; k++) if (c.ground(ax + px * o - fx * k, az + pz * o - fz * k) >= q) c.set(ax + px * o - fx * k, q, az + pz * o - fz * k, P.rough(ax, q, az));
    c.set(ax + px * 2 + fx, ay, az + pz * 2 + fz, P.W.fence); c.set(ax + px * 2 + fx, ay + 1, az + pz * 2 + fz, story.living ? B.old_lantern : (D.on ? 0 : B.old_lantern));
    c.set(ax + fx * 2 - px, ay, az + fz * 2 - pz, B.barrel); c.set(ax + fx * 2, ay, az + fz * 2, P.W.slab);   // the cart
  });
  // spoil tipped down the slope beyond the terrace
  plan.op(ax + fx * 6 - 4, ay - 20, az + fz * 6 - 4, ax + fx * 12 + 4, ay + 4, az + fz * 12 + 4, c => {
    for (let k = 6; k <= 12; k++) for (let o = -3; o <= 3; o++) { const x = ax + fx * k + px * o, z = az + fz * k + pz * o, g = c.ground(x, z), h = Math.round(2.5 - Math.abs(o) * 0.7 - (k - 6) * 0.25 + H(x, 0, z, P.seed) * 0.8); for (let q = 1; q <= h; q++) c.soft(x, g + q, z, H(x, q, z, P.seed) < 0.6 ? B.gravel : P.rough(x, g + q, z)); }
  }, 2);
  plan.mark(ax + fx * 2 + px * 2, ay, az + fz * 2 + pz * 2, { t: 'mouth' });
  under(plan).push({ name: 'adit', entry: [ax + fx * 3, ay + 1, az + fz * 3], targets: [[sx, my, sz]] });
}

function surfaceWorks(plan, site, T, P, story, rng, sx, sz, gy, seam) {
  const living = !!story.living, pit = rng.chance(0.45), a0 = rng.f() * 6.283, sheds = rng.int(1, 2), heaps = rng.int(1, 3);
  const at = (d, a) => [Math.round(sx + Math.cos(a) * d), Math.round(sz + Math.sin(a) * d)];
  if (pit) {   // a terraced open pit, ore showing in its benches
    const [px, pz] = at(rng.int(18, 26), a0), rx = rng.int(7, 11), rz = rng.int(6, 9), depth = rng.int(5, 9), steps = rng.int(2, 3);
    plan.op(px - rx - 2, gy - depth - 6, pz - rz - 2, px + rx + 2, gy + 16, pz + rz + 2, c => c.cols(px - rx - 2, pz - rz - 2, px + rx + 2, pz + rz + 2, (x, z) => {
      const g = c.ground(x, z), m = Math.max(Math.abs(x - px) / rx, Math.abs(z - pz) / rz); if (m > 1) return;
      const bench = Math.min(steps, Math.floor((1 - m) * (steps + 1))), floor = g - Math.round(depth * bench / steps);
      for (let q = floor + 1; q <= g + 14; q++) c.set(x, q, z, 0);
      c.set(x, floor, z, H(x, 1, z, P.seed + 31) < 0.12 ? seam : H(x, 2, z, P.seed + 31) < 0.3 ? B.gravel : (B.stone ?? P.S.rough[0]));
      if (H(x, 3, z, P.seed + 31) < 0.08) c.set(x, floor - 1, z, seam);
    }), 1);
    plan.mark(px, gy, pz, { t: 'pit', ore: 'seam' });
  }
  for (let k = 0; k < heaps; k++) {   // spoil heaps
    const [hx, hz] = at(rng.int(10, 16), a0 + 2 + k * 1.3), r = rng.int(3, 5);
    plan.op(hx - r, gy - 3, hz - r, hx + r, gy + 8, hz + r, c => c.cols(hx - r, hz - r, hx + r, hz + r, (x, z) => { const d = Math.hypot(x - hx, z - hz), g = c.ground(x, z), h = Math.round(r - d + H(x, 4, z, P.seed) * 1.2); for (let q = 1; q <= h; q++) c.set(x, g + q, z, H(x, q, z, P.seed + 2) < 0.6 ? B.gravel : P.rough(x, g + q, z)); }), 2);
  }
  for (let k = 0; k < sheds + (living ? 1 : 0); k++) {   // tool sheds; the smelter of a working mine
    const [hx, hz] = at(rng.int(9, 13), a0 - 1.6 - k * 1.1), w = rng.int(4, 6), d = rng.int(4, 5), smelter = living && k === sheds;
    plan.op(hx - w, gy - 4, hz - d, hx + w, gy + 6, hz + d, c => {
      const g = c.ground(hx, hz);
      for (let x = hx - (w >> 1); x <= hx + (w >> 1); x++) for (let z = hz - (d >> 1); z <= hz + (d >> 1); z++) {
        const e = x === hx - (w >> 1) || x === hx + (w >> 1) || z === hz - (d >> 1) || z === hz + (d >> 1), corner = (x === hx - (w >> 1) || x === hx + (w >> 1)) && (z === hz - (d >> 1) || z === hz + (d >> 1));
        for (let q = c.ground(x, z) + 1; q < g + 1; q++) c.set(x, q, z, P.rough(x, q, z));
        c.set(x, g, z, P.W.planks);
        for (let q = g + 1; q <= g + 3; q++) c.set(x, q, z, corner ? P.W.log : e && q < g + 3 && !(z === hz + (d >> 1) && x === hx) ? (smelter ? P.stone(x, q, z) : P.W.planks) : 0);
        c.set(x, g + 4, z, P.W.slab);
      }
      if (smelter) { c.set(hx, g + 1, hz, living ? (B.blast_kiln_lit ?? B.blast_kiln) : B.blast_kiln); c.set(hx + 1, g + 1, hz, B.anvil ?? B.barrel); }
      else { c.set(hx - 1, g + 1, hz, B.barrel); c.set(hx + 1, g + 1, hz - 1, B.grindstone ?? B.barrel); }
    }, 2);
    if (!smelter && rng.chance(0.5)) plan.mark(hx, gy + 1, hz + 1, { t: 'chest', table: 'mine', kind: 'mine', rotten: !living });
  }
  if (living) for (let k = 0; k < 4; k++) { const [lx, lz] = at(6 + k * 3, a0 + k * 1.57); plan.op(lx, gy - 3, lz, lx, gy + 4, lz, c => { const g = c.ground(lx, lz); c.set(lx, g + 1, lz, P.W.fence); c.set(lx, g + 2, lz, P.W.fence); c.set(lx, g + 3, lz, P.lantern); }, 2); }
  plan.works = { pit, heaps, sheds, smelter: living };
}
