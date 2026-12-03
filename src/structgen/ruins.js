// Ruins of the old world: Keeper towers and pillared halls of lumen brick, a gutted keep, a roofless
// chapel. Everything is ruined (age forced), the story picks what broke it, decay does the rest: broken
// tops, collapse holes, rubble fans down the slope, vines.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H } from './core.js';
import { makePalette, Decay, biomeGroup } from './palette.js';
import { storyFor } from './story.js';
import { chestFor } from './below.js';
import { levelSite, tower, rubble, surfaceFor, curtain } from './arch.js';
import { keep } from './castle.js';
import { chapel } from './houses.js';
import { complex, connectDown, ladderShaft, tunnel, under } from './below.js';
import { settleAround } from './settlement.js';
import { fateFor } from './evil.js';
import { vineyard } from './vineyard.js';
import { SITE_RULES, WILD_FRUIT_RULE } from '../siterules.js';

export function planRuin(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8001, seed);
  const biome = T.biome(site.x, site.z), group = biomeGroup(biome), surf = surfaceFor(group);
  const story = plan.story = storyFor(site.kind === 'tower' ? 'tower' : 'ruin', rng.sub(1), { biome, ruined: true });
  story.living = false; story.age = 'ruined'; story.severity = Math.max(0.6, story.severity);
  const form = site.kind === 'tower' ? rng.wpick({ keeper_tower: 3, watch_tower: 1.5 }) : rng.wpick({ keeper_hall: 3, gutted_keep: 1.5, roofless_chapel: 1.5 });
  const keeper = form.startsWith('keeper');
  const P = makePalette(rng.sub(2), biome, story, keeper ? { stone: 'keeper', age: 'ruined' } : { age: 'ruined' });
  const D = new Decay(P, rng, story);
  const cx = site.x, cz = site.z, y = T.ground(cx, cz);
  plan.form = form;
  if (form === 'keeper_tower' || form === 'watch_tower') {
    const r = rng.int(2, 6), h = rng.int(12, 34);
    levelSite(plan, cx - r, cz - r, cx + r, cz + r, y - 1, { margin: 2, clear: 4, top: null, surface: surf, found: (x, q, z) => P.rough(x, q, z) });
    D.hole(cx + rng.int(-r, r), y + h * rng.range(0.6, 0.95), cz + rng.int(-r, r), r + 2);
    tower(plan, { cx, cz, y: y - 1, h, r, shape: keeper ? rng.pick(['round', 'oct']) : 'square', roof: 'flat', P, D, floorH: rng.int(5, 7), machi: !keeper && rng.chance(0.5), door: [rng.int(0, 3)], stairs: r >= 3 && rng.chance(0.7), windows: keeper && rng.chance(0.5), seed: P.seed, thick: r >= 4 ? 2 : 1 });
    site.r = r + 10;
    // what the tower once belonged to: stubs of wall running off, sometimes a second, lower tower
    const nw = rng.int(0, 2);
    for (let k = 0; k < nw; k++) {
      const d = rng.int(0, 3), L = rng.int(5, 15), [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][d];
      const ex = cx + dx * (r + L), ez = cz + dz * (r + L);
      levelSite(plan, Math.min(cx, ex) - 1, Math.min(cz, ez) - 1, Math.max(cx, ex) + 1, Math.max(cz, ez) + 1, y - 1, { margin: 1, clear: 2, top: null, surface: surf, found: (x, q, z) => P.rough(x, q, z) });
      curtain(plan, { ax: cx + dx * r, az: cz + dz * r, bx: ex, bz: ez, out: dx ? 2 : 0, y: y - 1, h: rng.int(4, Math.max(5, h >> 1)), t: rng.pick([1, 3]), P, D, batter: rng.chance(0.5), buttress: rng.pick([0, 5]), slitEvery: 0, innerParapet: false });
      if (rng.chance(0.4)) { const r2 = rng.int(2, 3); D.hole(ex, y + 6, ez, 3); tower(plan, { cx: ex, cz: ez, y: y - 1, h: rng.int(6, 12), r: r2, shape: rng.pick(['round', 'square']), roof: 'flat', P, D, stairs: false, door: [d ^ 1], seed: P.seed + k }); }
      site.r = Math.max(site.r, r + L + 6);
    }
    // under the tower: a Keeper vault or an older catacomb, reached by a hidden ladder in the rubble
    if (rng.chance(0.55)) {
      const lv = complex(plan, cx, cz, y - rng.int(14, 20), P, story, rng.sub(12), { role: keeper ? 'vault' : 'catacomb', levels: rng.int(1, 2), w: rng.int(20, 30), d: rng.int(18, 28) });
      const lx = cx + r + 2, lz = cz;
      ladderShaft(plan, lx, lz, lv.top.y, T.ground(lx, lz) + 1, P, { hidden: true });
      const a = lv.top.rooms.reduce((m, q) => (!m || Math.abs(q.cx - lx) + Math.abs(q.cz - lz) < Math.abs(m.cx - lx) + Math.abs(m.cz - lz) ? q : m), null);
      tunnel(plan, lx, lz, a.cx, a.cz, lv.top.y, P, { collapse: 0.05 });
      under(plan).push({ name: 'tower_vault', entry: [lx, T.ground(lx, lz) + 1, lz], targets: [[lv.far.cx, lv.deep.y, lv.far.cz]] });
    }
    rubble(plan, cx, cz, r + 8, 30 + h, [P.S.main[0], P.S.main[1], P.S.main[2], P.S.rough[0]], P.seed + 3);
  } else if (form === 'keeper_hall') {
    const hw = rng.int(5, 8), hl = rng.int(9, 15), along = rng.chance(0.5), wh = rng.int(6, 9);
    const x0 = cx - (along ? hl : hw), x1 = cx + (along ? hl : hw), z0 = cz - (along ? hw : hl), z1 = cz + (along ? hw : hl);
    levelSite(plan, x0, z0, x1, z1, y - 1, { margin: 2, clear: 2, top: null, surface: surf, found: (x, q, z) => P.rough(x, q, z) });
    plan.op(x0, y - 1, z0, x1, y + wh + 2, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
      const e = x === x0 || x === x1 || z === z0 || z === z1;
      if (D.keep(x, y - 1, z, 1e9) || H(x, 0, z, P.seed) > 0.3) c.set(x, y - 1, z, (x + z) % 5 === 0 ? P.trim(x, y - 1, z) : P.stone(x, y - 1, z));
      const a = along ? x - cx : z - cz, o = along ? z - cz : x - cx;
      const pillar = !e && Math.abs(o) === (along ? hw : hw) - 2 && a % 3 === 0;
      for (let q = y; q <= y + wh + 1; q++) {
        let b = 0;
        if (e && D.keep(x, q, z, y + wh, y)) b = q === y + 2 && ((along ? x : z) % 3 === 0) ? 0 : P.stone(x, q, z);
        if (e && (along ? z === z0 || z === z1 : x === x0 || x === x1) === false && Math.abs(a) <= 1 && q <= y + 3) b = 0;   // doorways at the ends
        if (pillar && q <= y + wh - Math.floor(H(x, 9, z, P.seed) * wh * 0.8)) b = B.lumen_pillar ?? P.S.trim;
        c.set(x, q, z, b);
      }
      if (!e && H(x, 1, z, P.seed) < 0.08) c.soft(x, y, z, P.S.main[1]);
      if (!e && H(x, 2, z, P.seed) < 0.06) c.soft(x, y, z, B.moss_block ?? B.mossy_cobblestone);
    }));
    // a raised dais at the far end with the Keepers' stone
    const ex = along ? x1 - 3 : cx, ez = along ? cz : z1 - 3;
    plan.op(ex - 1, y, ez - 1, ex + 1, y + 2, ez + 1, c => { c.box(ex - 1, y, ez - 1, ex + 1, y, ez + 1, (x, q, z) => P.trim(x, q, z)); c.set(ex, y + 1, ez, B.lore_tablet); });
    plan.mark(ex, y + 1, ez, { t: 'lore', kind: 'hall' });
    // a stair behind the dais goes down to the catacombs (half the halls)
    if (rng.chance(0.5)) {
      const lv = complex(plan, cx, cz, y - rng.int(13, 18), P, story, rng.sub(13), { role: 'catacomb', levels: rng.int(1, 3), w: rng.int(24, 36), d: rng.int(20, 32) });
      const sx = along ? x0 + 2 : cx - 4, sz = along ? cz - 4 : z0 + 2;
      connectDown(plan, sx, sz, y - 1, lv, P, rng, 'catacombs', [sx, y + 1, sz]);
    }
    const kx = along ? x0 + 3 : cx + 2, kz = along ? cz + 2 : z0 + 3;
    if (rng.chance(0.6)) { const cb = chestFor(story, rng.f()); plan.put(kx, y, kz, cb); plan.mark(kx, y, kz, { t: 'chest', table: 'ruin', kind: 'hall', rotten: cb !== B.chest }); }
    site.r = Math.max(x1 - cx, z1 - cz) + 8;
    rubble(plan, cx, cz, site.r, 40, [P.S.main[0], P.S.main[1], P.S.main[2], B.mossy_cobblestone], P.seed + 4);
  } else if (form === 'gutted_keep') {
    const hx = rng.int(5, 7), hz = rng.int(4, 6), nf = rng.int(2, 3), fh = rng.pick([5, 6]);
    levelSite(plan, cx - hx - 1, cz - hz - 1, cx + hx + 1, cz + hz + 1, y, { margin: 3, clear: 4, top: null, surface: surf, found: (x, q, z) => P.rough(x, q, z) });
    D.hole(cx + rng.int(-hx, hx), y + nf * fh, cz + rng.int(-hz, hz), 5);
    keep(plan, { cx, cz, hx, hz, y, nf, fh, P, D, story, rng: rng.sub(9), doorDir: rng.int(0, 3), roofK: 'flat', group });
    site.r = Math.max(hx, hz) + 12;
    rubble(plan, cx, cz, site.r, 60, [P.S.main[0], P.S.main[1], P.S.rough[0], B.gravel], P.seed + 5);
  } else {
    const r2 = rng.sub(7);
    story.flags.roofLoss = 1;
    const s = chapel(plan, cx, cz, y, rng.int(0, 3), { P, D, story, rng: r2, seed: P.seed, ground: surf });
    site.r = Math.max(s.x1 - s.x0, s.z1 - s.z0) + 8;
    rubble(plan, cx, cz, site.r, 30, [P.S.main[0], P.S.main[1], P.S.rough[0]], P.seed + 6);
  }
  plan.palette = P;
  // who lived here: the ruined hamlet round the tower (a field gone wild, pens, a well, huts), or the dark's camp where evil holds it
  { const outer = (site.foot ?? 40) - 3, inner = Math.max(6, site.r - 6); if (outer - inner >= 9) { try { settleAround(plan, site, T, seed, { P, story, cls: 'ruin', inner, outer, living: false, evil: fateFor(site, story) === 'evil', surf, budget: 0.7, wall: false }); } catch (e) { plan.settlementError = String(e && e.message || e); } } }
  // old vine rows by some ruins, gone half wild (planted on grass only, so walls and rubble stay)
  if (SITE_RULES.v >= WILD_FRUIT_RULE && /plain|savanna|hill|meadow/.test(String(biome))) {
    const vr = new Rand(site.id, 8511, seed);
    if (vr.chance(0.35)) vineyard(plan, { x0: cx + (vr.chance(0.5) ? 1 : -1) * vr.int(12, 18), z0: cz + vr.int(-8, 4), rows: 3, len: vr.int(6, 9), along: false, living: false, seed });
  }
  return plan;
}
