// Manors: a main block with wings in one of several plans (L, U, T, H or a lone block), two or three
// storeys, a portico at the door, a walled forecourt garden with hedged beds and a fountain, a stable or
// coach house, a cellar. The story sets the end: plague (nailed doors, beds with bones), fire (a burned
// wing), a ritual gone wrong (the cellar chamber with the altar), or slow abandonment.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, Occ, DIRS, H, box } from './core.js';
import { makePalette, Decay, biomeGroup } from './palette.js';
import { storyFor } from './story.js';
import { levelSite, surfaceFor, vines } from './arch.js';
import { house, houseSpec, placeHouse } from './houses.js';
import { furnish } from './interior.js';
import { path } from './castle.js';
import { complex, connectDown, under } from './below.js';
import { settleAround } from './settlement.js';
import { fateFor } from './evil.js';

export function planManor(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7501, seed);
  const biome = T.biome(site.x, site.z), group = biomeGroup(biome);
  const story = plan.story = storyFor('manor', rng.sub(1), { biome, living: !!site.living, ruined: !site.living });
  const P = makePalette(rng.sub(2), biome, story, { roof: group === 'desert' ? 'flat' : rng.wpick({ slate: 4, clay: 3, shingle: 1 }), stone: group === 'desert' ? 'sand' : rng.wpick({ grey: 3, brick: 2, dusk: group === 'dark' ? 4 : 0.5, rubble: 1 }) });
  const D = new Decay(P, rng, story), sev = story.severity, F = story.flags, living = story.living;
  const occ = new Occ(8), surf = surfaceFor(group);
  const cx = site.x, cz = site.z, front = rng.int(0, 3), [fx, fz] = DIRS[front];
  const plan2 = rng.wpick({ L: 2, U: 3, T: 1.5, H: 1.5, block: 1 });
  const floors = rng.int(2, 3), fh = rng.pick([5, 5, 6]);
  const style = rng.pick(['stone', 'stone', 'mixed', P.plaster ? 'timber' : 'stone']);
  const roofK = P.R.name === 'flat' ? 'flat' : rng.pick(['hip', 'steep', 'hip']);
  // main block along the front (local frame: a = along the front, b = depth toward the back)
  const mw = rng.int(19, 29), md = rng.int(11, 15);
  const wl = rng.int(9, 15), ww = rng.int(8, 11);
  const toW = (a, b) => [cx + (fx ? -fx * b : a), cz + (fz ? -fz * b : a)];
  const rectW = (a0, b0, a1, b1) => { const [x0, z0] = toW(a0, b0), [x1, z1] = toW(a1, b1); return [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]; };
  const blocks = [];
  blocks.push({ r: rectW(-(mw >> 1), 0, mw - (mw >> 1) - 1, md - 1), main: true, floors, door: front });
  const ha = mw >> 1;
  if (plan2 === 'L' || plan2 === 'U' || plan2 === 'H') blocks.push({ r: rectW(-ha, -wl, -ha + ww - 1, -1), floors: floors - (rng.chance(0.4) ? 1 : 0), door: front });
  if (plan2 === 'U' || plan2 === 'H') blocks.push({ r: rectW(ha - ww + 1, -wl, ha, -1), floors: floors - (rng.chance(0.4) ? 1 : 0), door: front });
  if (plan2 === 'H') { blocks.push({ r: rectW(-ha, md, -ha + ww - 1, md + wl - 1), floors: floors - 1, door: front ^ 1 }); blocks.push({ r: rectW(ha - ww + 1, md, ha, md + wl - 1), floors: floors - 1, door: front ^ 1 }); }
  if (plan2 === 'T') blocks.push({ r: rectW(-(ww >> 1), md, (ww >> 1), md + wl), floors, door: front ^ 1 });
  // terrain: one platform for the house, a forecourt garden in front
  let gx0 = 1e9, gz0 = 1e9, gx1 = -1e9, gz1 = -1e9; for (const b of blocks) { gx0 = Math.min(gx0, b.r[0]); gz0 = Math.min(gz0, b.r[1]); gx1 = Math.max(gx1, b.r[2]); gz1 = Math.max(gz1, b.r[3]); }
  const gl = rng.int(12, 20);
  const wingsFront = plan2 === 'L' || plan2 === 'U' || plan2 === 'H';
  const [cx0, cz0, cx1, cz1] = rectW(-ha - 2, (wingsFront ? -wl - 1 : -1) - gl + 1, ha + 2, wingsFront ? -wl - 1 : -1);
  const all = [Math.min(gx0, cx0) - 2, Math.min(gz0, cz0) - 2, Math.max(gx1, cx1) + 2, Math.max(gz1, cz1) + 2];
  const hs = []; for (let x = all[0]; x <= all[2]; x += 5) for (let z = all[1]; z <= all[3]; z += 5) hs.push(T.ground(x, z)); hs.sort((a, b) => a - b);
  const y = hs[Math.floor(hs.length * 0.55)];
  site.r = Math.max(all[2] - cx, cx - all[0], all[3] - cz, cz - all[1]) + 4;
  levelSite(plan, all[0], all[1], all[2], all[3], y, { margin: 4, clear: floors * fh + 16, surface: surf, top: surf, found: (x, q, z) => P.rough(x, q, z), retain: (x, q, z) => P.rough(x, q, z) });
  // the court between the wings: gravel with a mounting block
  if (wingsFront) { const [q0, r0, q1, r1] = rectW(-ha + ww, -wl, ha - ww, -1); plan.op(q0, y, r0, q1, y, r1, c => c.box(q0, y, r0, q1, y, r1, (x, q, z) => H(x, 1, z, P.seed) < (living ? 0.1 : 0.4) ? surf : B.gravel), 1); }
  // the burned wing / the plague
  const burnWing = !living && (F.burn || rng.chance(0.15)) ? rng.int(0, blocks.length - 1) : -1;
  const roomsMain = [['hall', 'kitchen'], [rng.pick(['library', 'bedroom']), 'bedroom'], ['bedroom', rng.pick(['store', 'library', 'chapel'])]];
  const roomsWing = () => [[rng.pick(['library', 'store', 'chapel', 'kitchen'])], [rng.pick(['bedroom', 'library'])], ['bedroom']];
  blocks.forEach((b, i) => {
    const [x0, z0, x1, z1] = b.r;
    occ.add(box(x0, y, z0, x1, y + 30, z1), 'block');
    const bs = Object.assign({}, story);
    if (i === burnWing) { bs.flags = Object.assign({}, F, { burn: 1, roofLoss: 1 }); bs.severity = Math.max(0.8, sev); bs.age = 'ruined'; }
    const BP = i === burnWing ? makePalette(rng.sub(40 + i), biome, bs, { stone: P.stoneK, wood: P.woodK, roof: P.roofK }) : P;
    const BD = i === burnWing ? new Decay(BP, rng, bs) : D;
    house(plan, { x0, z0, x1, z1, y, floors: Math.max(1, b.floors), fh, style, roof: roofK, axisX: (x1 - x0) >= (z1 - z0), door: b.door, chimney: rng.chance(0.7) ? (rng.chance(0.5) ? 1 : -1) : 0, porch: 0, winEvery: rng.pick([2, 3]), over: 1,
      rooms: b.main ? roomsMain : roomsWing(), P: BP, D: BD, story: bs, rng: rng.sub(50 + i), seed: P.seed + i * 131, margin: 0, ground: surf, role: 'manor' });
  });
  // portico: two columns and a slab roof over the main door, steps down
  {
    const [mx0, mz0, mx1, mz1] = blocks[0].r, dcx = fx ? (fx > 0 ? mx1 : mx0) : (mx0 + mx1) >> 1, dcz = fz ? (fz > 0 ? mz1 : mz0) : (mz0 + mz1) >> 1;
    const px = (o, s) => [dcx + fx * o + (fx ? 0 : s), dcz + fz * o + (fz ? 0 : s)];
    plan.op(dcx - 4, y, dcz - 4, dcx + 4, y + fh + 1, dcz + 4, c => {
      for (const s of [-2, 2]) { const [x, z] = px(3, s); for (let q = y + 1; q <= y + fh - 1; q++) c.set(x, q, z, q === y + fh - 1 ? P.trim(x, q, z) : P.S.trim); }
      for (let o = 1; o <= 3; o++) for (let s = -2; s <= 2; s++) { const [x, z] = px(o, s); c.set(x, y + fh, z, P.S.slab); c.set(x, y, z, P.trim(x, y, z)); }
      for (let s = -1; s <= 1; s++) { const [x, z] = px(4, s); c.set(x, y, z, P.S.rstair + (front ^ 1)); }
      if (living) { const [x, z] = px(1, -1); c.set(x, y + fh - 1, z, P.lantern); const [x2, z2] = px(1, 1); c.set(x2, y + fh - 1, z2, P.lantern); }
    });
  }
  // forecourt garden: hedged beds, gravel walks, a fountain, a wall with gate posts
  {
    const g0 = cx0, h0 = cz0, g1 = cx1, h1 = cz1, fcx = (g0 + g1) >> 1, fcz = (h0 + h1) >> 1;
    const hedge = rng.pick([B.oak_leaves, B.pine_leaves, B.birch_leaves].filter(Boolean));
    const overgrown = !living;
    plan.op(g0, y, h0, g1, y + 3, h1, c => c.cols(g0, h0, g1, h1, (x, z) => {
      const edge = x === g0 || x === g1 || z === h0 || z === h1;
      const along = fx ? z : x, dpt = fx ? x : z, ca = fx ? fcz : fcx, cd = fx ? fcx : fcz;
      const walk = Math.abs(along - ca) <= 1 || Math.abs(dpt - cd) <= 1;
      if (edge) { const gate = Math.abs(along - ca) <= 1 && ((fx ? x : z) === (fx ? (fx > 0 ? g1 : g0) : (fz > 0 ? g1 : g0)) || (fx ? x : z) === (fx ? (fx > 0 ? g0 : g1) : (fz > 0 ? h0 : h1))); if (!gate) { c.set(x, y + 1, z, P.S.wall); if (((x + z) % 6) === 0) { c.set(x, y + 1, z, P.trim(x, y + 1, z)); c.set(x, y + 2, z, living ? P.lantern : P.S.wall); } } return; }
      if (walk) { c.set(x, y, z, H(x, 0, z, P.seed) < (overgrown ? 0.4 : 0.1) ? surf : B.gravel); return; }
      const bedEdge = (Math.abs(along - ca) === 2 || Math.abs(dpt - cd) === 2 || (Math.abs(along - ca) % 5 === 0));
      if (bedEdge && hedge !== undefined && (living || H(x, 1, z, P.seed) > 0.35)) c.set(x, y + 1, z, hedge);
      else if (H(x, 2, z, P.seed) < (living ? 0.25 : 0.12)) c.set(x, y + 1, z, [B.red_flower, B.yellow_flower, B.bluebell ?? B.red_flower, B.tall_grass ?? 0][Math.floor(H(x, 4, z, P.seed) * 4)]);
      if (overgrown && H(x, 3, z, P.seed) < 0.15) c.set(x, y + 1, z, B.tall_grass ?? 0);
    }), 1);
    // fountain
    plan.op(fcx - 2, y, fcz - 2, fcx + 2, y + 4, fcz + 2, c => {
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const e = Math.abs(a) === 2 || Math.abs(b) === 2; c.set(fcx + a, y, fcz + b, P.trim(fcx + a, y, fcz + b)); c.set(fcx + a, y + 1, fcz + b, e ? P.S.slab : (living ? B.water : (F.flood ? B.water : 0))); }
      for (let q = y + 1; q <= y + 3; q++) c.set(fcx, q, fcz, q === y + 3 ? P.S.slab : P.S.trim);
    }, 2);
    occ.add(box(g0, y, h0, g1, y + 4, g1 > h1 ? h1 : h1), 'garden');
    path(plan, fcx + fx * ((g1 - g0) >> 1) + fx * 2, fcz + fz * ((h1 - h0) >> 1) + fz * 2, fcx + fx * 14, fcz + fz * 14, null, P, living, 1);
  }
  // stable / coach house to one side
  {
    const side = rng.chance(0.5) ? 1 : -1;
    const spec = houseSpec(rng.sub(900), 'barn', P, story);
    const [sx, sz] = toW(side * (ha + 6 + (spec.w >> 1)), md >> 1);
    const half = (Math.max(spec.w, spec.d) >> 1) + 1;
    const bb = box(sx - half, y, sz - half, sx + half, y + 20, sz + half);
    if (occ.test(bb, 2)) { occ.add(bb, 'stable'); placeHouse(plan, spec, sx, sz, T.ground(sx, sz), front, { P, D, story, rng: rng.sub(901), seed: P.seed + 901, ground: surf, role: 'stable' }); }
  }
  // the cellar: under the main block; a ritual chamber when the story says so
  {
    const [mx0, mz0, mx1, mz1] = blocks[0].r;
    const cy = y - 6, ritual = F.altar || (story.lore && /hex|ritual|eye|void/i.test(story.event || '')) || rng.chance(0.2);
    plan.op(mx0 + 1, cy - 1, mz0 + 1, mx1 - 1, y - 1, mz1 - 1, c => c.box(mx0 + 1, cy - 1, mz0 + 1, mx1 - 1, y - 1, mz1 - 1, (x, q, z) => {
      const e = x === mx0 + 1 || x === mx1 - 1 || z === mz0 + 1 || z === mz1 - 1 || q === cy - 1 || q === y - 1;
      return e ? (q === y - 1 ? -1 : P.stone(x, q, z)) : 0;
    }));
    const lx = mx0 + 2, lz = mz0 + 2;
    plan.op(lx, cy, lz, lx, y + 1, lz, c => { for (let q = cy; q <= y; q++) c.set(lx, q, lz, B.ladder); });
    furnish(plan, P, rng.sub(950), { x0: mx0 + 2, z0: mz0 + 2, x1: mx1 - 2, z1: mz1 - 2, y: cy - 1, h: 5, doors: [[lx, lz]] }, ritual ? 'ritual' : 'cellar', story);
    if (ritual) plan.mark((mx0 + mx1) >> 1, cy, (mz0 + mz1) >> 1, { t: 'cage', mob: 'hexwright' });
    under(plan).push({ name: 'manor_cellar', entry: [lx, y + 1, lz], targets: [[(mx0 + mx1) >> 1, cy, (mz0 + mz1) >> 1]] });
    // the family crypt or the hexwrights' deeper rooms, behind the cellar
    if (ritual || F.hidden || rng.chance(0.4)) {
      const lv = complex(plan, (mx0 + mx1) >> 1, (mz0 + mz1) >> 1, cy - 11, P, story, rng.sub(960), { role: ritual ? 'vault' : 'catacomb', levels: rng.int(1, 2), w: rng.int(22, 32), d: rng.int(20, 28) });
      connectDown(plan, mx1 - 5, mz1 - 5, cy - 1, lv, P, rng, 'manor_crypt', [lx, y + 1, lz]);
    }
  }
  if (!living) for (let k = 0; k < 10; k++) { const b = rng.pick(blocks).r, side = rng.int(0, 3), [dx, dz] = DIRS[side]; const x = dx ? (dx > 0 ? b[2] + 1 : b[0] - 1) : rng.int(b[0] + 1, b[2] - 1), z = dz ? (dz > 0 ? b[3] + 1 : b[1] - 1) : rng.int(b[1] + 1, b[3] - 1); if (F.overgrow || rng.chance(0.4)) vines(plan, x, y + fh * 2 - 1, z, rng.int(2, fh * 2 - 2)); }
  if (rng.chance(0.5)) { const [lx, lz] = toW(2, -2); plan.put(lx, y + 1, lz, B.reading_stand); plan.mark(lx, y + 1, lz, { t: 'lore', kind: 'manor' }); }
  plan.palette = P; plan.occ = occ;
  // the manor's estate (settlement.js): a home farm with its animals, the stables and coach, a park with statues and a fountain,
  // tenants' cottages, workshops, a well, lamps and lanes; the dark's version where an evil host took the house
  { const outer = (site.foot ?? 72) - 4, inner = site.r + 1; if (outer - inner >= 10) { try { settleAround(plan, site, T, seed, { P, story, cls: 'manor', inner, outer, living, gateDir: front, gate: [cx + fx * (inner + 1), cz + fz * (inner + 1)], occ, evil: fateFor(site, story) === 'evil', surf }); } catch (e) { plan.settlementError = String(e && e.message || e); } } }
  return plan;
}
