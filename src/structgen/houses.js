// Houses and village buildings: one parametric builder (footprint, storeys, wall style, jetty, roof form,
// pitch, chimney, porch, windows, rooms) and role generators that draw wide parameter ranges, so two
// buildings of the same role rarely match.
import { BY_NAME as B } from '../blocks.js';
import { H, DIRS } from './core.js';
import { roof, levelSite, DOOR, vines, tower } from './arch.js';
import { furnish } from './interior.js';
import { cellar, complex, connectDown } from './below.js';
import { SITE_RULES } from '../siterules.js';
import { layoutFloors, ROOMS } from './rooms.js';

const ddxOf = d => DIRS[d][0], ddzOf = d => DIRS[d][1];
// spec: { x0,z0,x1,z1, y, floors, fh, style, roof, axisX, door, chimney, jetty, rooms, work, P, D, story, porch, seed, ground,
//         balcony (a balcony over a roofed porch), wideWin (two-wide windows), tallWin (two-high windows, default on) }
export function house(plan, s) {
  const { P, D, story } = s, y = s.y, fh = s.fh || 4, nf = s.floors || 1, seed = s.seed | 0;
  const living = story?.living, sev = story?.severity ?? 0.5, flags = story?.flags || {};
  const jet = s.jetty && nf > 1 ? 1 : 0, axisX = s.axisX;
  const roofY = y + nf * fh;
  // footprint per floor (upper floors jut out along the cross axis)
  const fp = f => f === 0 || !jet ? [s.x0, s.z0, s.x1, s.z1] : axisX ? [s.x0, s.z0 - 1, s.x1, s.z1 + 1] : [s.x0 - 1, s.z0, s.x1 + 1, s.z1];
  const [tx0, tz0, tx1, tz1] = fp(nf - 1);
  const top = roofY - 1;
  // ground: platform with a stone plinth, terrain blended around
  // terrain: on a steep plot or at the water's edge the house stands on stilts with steps down to the
  // ground; otherwise one platform, cut into the hill and built up on the low side (terraced margins)
  const corners = [[s.x0, s.z0], [s.x1, s.z0], [s.x0, s.z1], [s.x1, s.z1]].map(([a, b]) => [plan.T.ground(a, b), plan.T.water ? plan.T.water(a, b) : -1]);
  const lo = Math.min(...corners.map(c => c[0])), wetPlot = corners.some(([g, w]) => w > g);
  if (s.stilts ?? (wetPlot || y - lo > 3)) {
    s.stilts = true;
    plan.op(s.x0 - 1, y - 30, s.z0 - 1, s.x1 + 1, y + nf * fh + 10, s.z1 + 1, c => c.cols(s.x0, s.z0, s.x1, s.z1, (x, z) => {
      const g = c.ground(x, z), post = ((x - s.x0) % 3 === 0 || x === s.x1) && ((z - s.z0) % 3 === 0 || z === s.z1);
      c.box(x, y + 1, z, x, y + nf * fh + 8, z, 0);
      if (post) for (let q = Math.min(g, y - 1); q < y; q++) c.set(x, q, z, P.W.log);
    }), 0);
    // steps from the door down to the ground (built after the walls, below)
    s.steps = true;
  } else levelSite(plan, s.x0, s.z0, s.x1, s.z1, y, { margin: s.margin ?? 2, clear: nf * fh + 10, surface: s.ground ?? B.grass, found: (x, yy, z) => P.rough(x, yy, z), retain: (x, yy, z) => P.rough(x, yy, z) });
  const doorD = s.door, [ddx, ddz] = DIRS[doorD];
  const doorX = ddx ? (ddx > 0 ? s.x1 : s.x0) : (s.doorOff ?? ((s.x0 + s.x1) >> 1)), doorZ = ddz ? (ddz > 0 ? s.z1 : s.z0) : (s.doorOff ?? ((s.z0 + s.z1) >> 1));
  const boarded = flags.boarded && !living;
  const roofLoss = living ? (s.roofWear || 0) : Math.min(1, (flags.roofLoss || 0.15) * sev * (flags.burn ? 1.3 : 1) + (story?.age === 'ruined' ? 0.35 : 0));
  const winEvery = s.winEvery || 3, tallWin = s.tallWin ?? true, wideWin = !!s.wideWin && winEvery >= 4;
  // the porch: a roofed porch on two posts before the door (living or kept houses); on a house of two storeys or more it carries
  // the balcony (Leif 2026-12-01: "there sohuldeb a balcony"), reached by a door from the room over the entrance
  const jutDoor = jet && (axisX ? ddzOf(s.door) !== 0 : ddxOf(s.door) !== 0);
  const chimSides = s.chimneys >= 2 ? [1, -1] : s.chimney ? [s.chimney] : [];
  // a chimney on the door's gable stands aside of the porch (3 along from the middle) when the wall is wide enough, else no roofed porch
  const doorOnGable = axisX ? ddxOf(s.door) !== 0 : ddzOf(s.door) !== 0, chimOnDoor = doorOnGable && chimSides.includes(ddxOf(s.door) + ddzOf(s.door));
  const gableSpan = axisX ? s.z1 - s.z0 : s.x1 - s.x0, chimAside = chimOnDoor && gableSpan >= 7, chimClash = chimOnDoor && !chimAside;
  const roofed = !!s.porch && !s.arcade && !s.steps && !chimClash && (living || (story?.severity ?? 0.5) < 0.5) && !/:/.test(s.role || '');
  const balc = roofed && nf > 1 && (s.balcony ?? false);
  s.balconyBuilt = balc;
  const pd = roofed ? 2 + (balc && jutDoor ? 1 : 0) : 0;
  // walls of every floor
  plan.op(tx0, y, tz0, tx1, top, tz1, c => {
    for (let f = 0; f < nf; f++) {
      const [a0, b0, a1, b1] = fp(f), fy = y + f * fh;
      const style = s.style === 'mixed' ? (f === 0 ? 'stone' : 'timber') : s.style;
      c.cols(a0, b0, a1, b1, (x, z) => {
        const ex = x === a0 || x === a1, ez = z === b0 || z === b1, corner = ex && ez;
        // floor
        c.set(x, fy, z, f === 0 ? (ex || ez ? P.rough(x, fy, z) : P.plank(x, fy, z)) : P.plank(x, fy, z));
        for (let k = 1; k < fh; k++) {
          const yy = fy + k;
          if (!(ex || ez)) { c.set(x, yy, z, 0); continue; }
          const along = ex ? z - b0 : x - a0, len = ex ? b1 - b0 : a1 - a0;
          const post = corner || (style !== 'stone' && along % winEvery === 0) ;
          let blk;
          if (style === 'stone') blk = corner ? ((k & 1) ? P.trim(x, yy, z) : P.stone(x, yy, z)) : P.stone(x, yy, z);
          else if (style === 'mud') blk = corner ? P.log(x, yy, z) : (k === fh - 1 ? P.log(x, yy, z) : P.stone(x, yy, z));
          else if (style === 'plank') blk = post ? P.log(x, yy, z) : P.plank(x, yy, z);
          else blk = post || k === fh - 1 ? P.log(x, yy, z) : (P.plaster || P.plank(x, yy, z));
          if (f === 0 && k === 1 && style !== 'stone' && style !== 'mud') blk = P.rough(x, yy, z);
          // an arcade (market hall): the ground floor stands open on posts
          if (f === 0 && s.arcade) blk = (corner || along % 3 === 0) ? (style === 'stone' ? P.trim(x, yy, z) : P.log(x, yy, z)) : k === fh - 1 ? P.log(x, yy, z) : 0;
          // windows
          // windows (Leif 2026-12-01: "maybe a bigger window"): two high on every storey of 4 or more, two wide on wide-windowed houses
          const wm = along % winEvery, wmid = winEvery >> 1;
          const isWin = !corner && along > 1 && along < len - 1 && (wm === wmid || (wideWin && wm === wmid + 1 && along < len - 2)) && (k === 2 || (k === 3 && fh >= 4 && tallWin));
          if (isWin && !(f === 0 && s.arcade)) blk = s.barred ? P.bars : living || H(x, yy, z, seed + 3) > 0.45 + sev * 0.4 ? (s.shutters ? P.W.fence : P.glass) : 0;
          // door
          if (f === 0 && x === doorX && z === doorZ && (k === 1 || k === 2)) blk = boarded ? P.plank(x, yy, z) : living ? DOOR(ddx ? 1 : 0, k - 1) : 0;
          if (f === 0 && x === doorX && z === doorZ && k === 3) blk = P.trim(x, yy, z);
          if (D && D.on && !D.keep(x, yy, z, 1e9, y)) blk = 0;
          c.set(x, yy, z, blk);
        }
      });
      // jetty brackets under the overhang
      if (f > 0 && jet) c.cols(a0, b0, a1, b1, (x, z) => {
        const outX = axisX ? false : (x === a0 || x === a1), outZ = axisX ? (z === b0 || z === b1) : false;
        if ((outX || outZ) && ((axisX ? x - a0 : z - b0) % winEvery === 0)) c.set(x, fy - 1, z, P.S.stair + (axisX ? (z === b0 ? 2 : 3) : (x === a0 ? 0 : 1)));
      });
    }
  });
  // stilt houses: a stair from the door down to the ground (or to the water)
  // (worlds since siteRules 2: the stilt stair is the approach below, with fence posts under every step, so it runs down or
  // cuts up the bank to the real ground in front of the door)
  const stiltWalk = s.steps && SITE_RULES.v >= 2;
  if (s.steps && !stiltWalk) {
    const [sx, sz] = [doorX + ddx, doorZ + ddz], SR = 6;   // (worlds since siteRules 2: the stair reaches the ground however far down)
    // where the stair meets the ground (structgen/yard.js starts the farmstead's paths there)
    for (let k = 1; k <= SR + 1; k++) {
      const x = sx + ddx * k, z = sz + ddz * k, g = plan.T.ground(x, z), w = plan.T.water ? plan.T.water(x, z) : -1;
      if (y - k <= Math.max(g, w) || k === SR + 1) { s.entrance = { x, z, h: g, wet: w > g, corridor: Array.from({ length: k + 1 }, (_, t) => [doorX + ddx * t, doorZ + ddz * t]) }; break; }
    }
    plan.op(sx - SR * Math.abs(ddx) - 1, y - 30, sz - SR * Math.abs(ddz) - 1, sx + SR * Math.abs(ddx) + 1, y + 2, sz + SR * Math.abs(ddz) + 1, c => {
      c.set(sx, y, sz, P.W.planks);
      for (let k = 1; k <= 30; k++) {
        const x = sx + ddx * k, z = sz + ddz * k, q = y - k, g = c.ground(x, z), w = c.T.water ? c.T.water(x, z) : -1;
        if (q <= Math.max(g, w)) break;
        c.set(x, q, z, 100 + (ddx ? (ddx > 0 ? 1 : 0) : (ddz > 0 ? 3 : 2)));   // oak steps descending away from the door
        for (let p = Math.max(g, w) + 1; p < q; p++) if ((k & 1) === 0) c.set(x, p, z, P.W.fence);
        c.set(x, q + 1, z, 0); c.set(x, q + 2, z, 0);
      }
    }, 1);
  }
  // boarded door: a plank cross on the outside
  // (worlds since siteRules 2: bars across the doorway itself, standing on the sill, not a post hung in the air outside)
  if (boarded && SITE_RULES.v >= 2) plan.op(doorX, y + 1, doorZ, doorX, y + 2, doorZ, c => { c.set(doorX, y + 1, doorZ, P.W.fence); c.set(doorX, y + 2, doorZ, P.W.fence); }, 2);
  else if (boarded) plan.op(doorX + ddx, y + 1, doorZ + ddz, doorX + ddx, y + 2, doorZ + ddz, c => { c.soft(doorX + ddx, y + 2, doorZ + ddz, P.W.fence); });
  // every house keeps a reachable door (Leif): late pass, after fences, wings, yards and vegetation: the door itself, and the
  // two cells outside it (and the cell inside) free and two high, so nothing built later walls it in
  if (!boarded) plan.op(doorX - 2, y, doorZ - 2, doorX + 2, y + 3, doorZ + 2, c => {
    for (let q = 1; q <= 2; q++) {
      c.set(doorX, y + q, doorZ, living ? DOOR(ddx ? 1 : 0, q - 1) : 0);
      for (const t of [1, 2]) c.set(doorX + ddx * t, y + q, doorZ + ddz * t, 0);
      c.set(doorX - ddx, y + q, doorZ - ddz, 0);
    }
    c.soft(doorX + ddx, y, doorZ + ddz, P.S.slab);   // a threshold step where the ground outside lies lower
    c.set(doorX + ddx, y + 3, doorZ + ddz, c.get(doorX + ddx, y + 3, doorZ + ddz) === P.W.fence ? 0 : -1);
    // (siteRules 5) headroom to step up off the doorstep where the land rises: the eave over the door is cut
    if (SITE_RULES.v >= 5) c.set(doorX + ddx, y + 3, doorZ + ddz, 0);
  }, 2);
  // roof
  const gable = (x, yy, z) => (D && D.on && !D.keep(x, yy, z, 1e9)) ? 0 : (s.style === 'stone' ? P.stone(x, yy, z) : (P.plaster && H(x, yy, z, seed) < 0.8 ? P.plaster : P.plank(x, yy, z)));
  roof(plan, s.roof, tx0, tz0, tx1, tz1, roofY, axisX, s.R || P.R, gable, null, { over: s.over ?? 1, loss: roofLoss, seed: seed + 9, trim: P.trim(0, 0, 0), rafter: flags.burn ? (B.charred_planks ?? P.W.log) : P.W.log });
  // chimney on a gable end, outside
  for (const chim of s.chimneys >= 2 ? [1, -1] : s.chimney ? [s.chimney] : []) {
    const end = chim > 0 ? 1 : 0;
    const off = chimAside && chim === ddxOf(s.door) + ddzOf(s.door) ? 3 : 1;
    const cxp = axisX ? (end ? tx1 + 1 : tx0 - 1) : ((tx0 + tx1) >> 1) + off, czp = axisX ? ((tz0 + tz1) >> 1) + off : (end ? tz1 + 1 : tz0 - 1);
    const span = axisX ? (tz1 - tz0) : (tx1 - tx0), ch = roofY + (s.roof === 'steep' ? span : span >> 1) + 2;
    plan.op(cxp, y - 8, czp, cxp, ch + 1, czp, c => {
      const g = c.ground(cxp, czp);
      for (let yy = Math.min(g, y); yy <= ch; yy++) if (!D || !D.on || D.keep(cxp, yy, czp, ch, y)) c.set(cxp, yy, czp, P.rough(cxp, yy, czp));
      if (!D || !D.on) c.set(cxp, ch + 1, czp, P.S.wall);
    });
  }
  // the porch. Plain: a lantern on a post and a bench by the door. Roofed: a plank deck on a stone footing, two log posts, a slab
  // roof (or, on a house of two storeys, the balcony's floor with a railing), the bench and lantern under it
  const lat = ddx ? [0, 1] : [1, 0], at = (t, a) => [doorX + ddx * t + lat[0] * a, doorZ + ddz * t + lat[1] * a];
  const benchDir = 100 + (ddx ? (ddx > 0 ? 1 : 0) : (ddz > 0 ? 3 : 2));
  if (s.porch && !roofed) plan.op(doorX + ddx * 2 - 1, y, doorZ + ddz * 2 - 1, doorX + ddx * 2 + 1, y + 3, doorZ + ddz * 2 + 1, c => {
    const lx = doorX + ddx + (ddx ? 0 : 1), lz = doorZ + ddz + (ddz ? 0 : 1);
    if (living || H(lx, 1, lz, seed) < 0.4) { c.set(lx, y + 1, lz, P.W.fence); c.set(lx, y + 2, lz, living ? P.lantern : 0); }
    const bx = doorX + ddx - (ddx ? 0 : 1), bz = doorZ + ddz - (ddz ? 0 : 1);
    c.soft(bx, y + 1, bz, s.porch === 2 ? B.barrel : benchDir);
    c.soft(doorX + ddx, y, doorZ + ddz, P.S.slab);   // a stone step down to the path
  });
  if (roofed) {
    // the op spans from the wall plane (the balcony door) out to the posts
    const ex = [at(0, -1), at(pd, 1)], bx0 = Math.min(ex[0][0], ex[1][0]), bx1 = Math.max(ex[0][0], ex[1][0]), bz0 = Math.min(ex[0][1], ex[1][1]), bz1 = Math.max(ex[0][1], ex[1][1]);
    const roofAt = y + fh, w1 = balc && jutDoor ? 1 : 0;   // three clear under it: a walker can step up onto the first step at its edge
    plan.op(bx0, y - 12, bz0, bx1, roofAt + 2, bz1, c => {
      for (let t = 1; t <= pd; t++) for (let a = -1; a <= 1; a++) {
        const [x, z] = at(t, a), g = c.ground(x, z);
        for (let q = Math.max(g + 1, y - 12); q < y; q++) c.set(x, q, z, P.rough(x, q, z));
        c.set(x, y, z, P.W.planks);
        for (let q = y + 1; q < roofAt; q++) c.set(x, q, z, t === pd && a !== 0 ? P.W.log : 0);   // the posts at the outer corners
        if (t > w1) c.set(x, roofAt, z, balc ? P.W.planks : P.W.slab);
        if (balc && t > w1) c.set(x, roofAt + 1, z, (t === pd || a !== 0) && !(t === pd && a === 0 && false) ? P.W.fence : 0);
      }
      const [bx, bz] = at(1, -1), [lx, lz] = at(1, 1);
      c.set(bx, y + 1, bz, s.porch === 2 ? B.barrel : benchDir);                  // a bench by the door, out of the way
      if (living) { c.set(lx, y + 1, lz, P.W.fence); c.set(lx, y + 2, lz, P.lantern); }
      if (balc) { const [wx, wz] = at(w1, 0); c.set(wx, y + fh + 1, wz, living ? DOOR(ddx ? 1 : 0, 0) : 0); c.set(wx, y + fh + 2, wz, living ? DOOR(ddx ? 1 : 0, 1) : 0); }
    }, 1);
  }
  // the approach (Leif 2026-12-01: "a more reacahble entrance like how do they evne get up"): from the threshold (or the porch's edge)
  // straight out, the walk follows the land within one block a step; where the land falls away a stair of real steps on a masonry
  // footing goes down to it (railed on the high part), where it rises the stair is cut into the bank, three clear over every step.
  // Reads only c.ground and the platform's own blend (levelSite: margin m, smoothstep), never neighbouring voxels.
  if ((stiltWalk || (!boarded && !s.steps)) && s.approach !== false && !/:/.test(s.role || '')) {
    const m = s.margin ?? 2, t0 = Math.max(1, pd), MAXA = stiltWalk ? 30 : 12, st = stiltWalk ? 100 : P.S.stair ?? 100, OPPD = [1, 0, 3, 2];
    const wat = (x, z) => plan.T.water ? plan.T.water(x, z) : -1;
    const surf = (x, z, t) => { const g = plan.T.ground(x, z); if (stiltWalk) return Math.max(g, wat(x, z)); if (t > m) return g; const u = t / (m + 1); return Math.round(y + (g - y) * u * u * (3 - 2 * u)); };
    const walk = []; let L = y;
    for (let t = t0 + 1; t <= t0 + MAXA; t++) {
      const [x, z] = at(t, 0), T0 = surf(x, z, t), Ln = T0 > L ? L + 1 : T0 < L ? L - 1 : L;
      walk.push([x, z, Ln, T0, Ln > L ? doorD : Ln < L ? OPPD[doorD] : -1]); L = Ln;
      if (Ln === T0 && t > m + 1) { const [x2, z2] = at(t + 1, 0); if (Math.abs(surf(x2, z2, t + 1) - Ln) <= 1) break; }
    }
    { const e = walk[walk.length - 1]; s.entrance = { x: e[0], z: e[1], h: e[2], stair: e[2] !== e[3], wet: stiltWalk && wat(e[0], e[1]) > plan.T.ground(e[0], e[1]), corridor: [...Array.from({ length: t0 + 1 }, (_, t) => at(t, 0)), ...walk.slice(0, -1).map(w => [w[0], w[1]])] }; }
    if (stiltWalk || walk.some(w => w[4] >= 0)) {
      s.approachBuilt = true;
      const xs = walk.map(w => w[0]).concat(doorX + ddx), zs = walk.map(w => w[1]).concat(doorZ + ddz);
      plan.op(Math.min(...xs) - 1, y - 32, Math.min(...zs) - 1, Math.max(...xs) + 1, y + MAXA + 4, Math.max(...zs) + 1, c => {
        // a stilt house's landing before the door, on a post
        if (stiltWalk) { const [lx, lz] = at(1, 0), g = c.ground(lx, lz); if (g < y) { for (let q = Math.max(g + 1, y - 31); q < y; q++) c.set(lx, q, lz, P.W.log); c.set(lx, y, lz, P.W.planks); } for (let q = y + 1; q <= y + 3; q++) c.set(lx, q, lz, 0); }   // (headroom to step up a cut stair)
        for (const [x, z, Lk, Tk, dir] of walk) {
          const g = c.ground(x, z);
          for (let q = Math.max(g + 1, Lk - 31); q < Lk; q++) c.set(x, q, z, stiltWalk ? P.W.fence : P.rough(x, q, z));      // the footing (a stilt stair: a post)
          c.set(x, Lk, z, dir >= 0 ? st + dir : (Lk === Tk ? (c.get(x, Lk, z) || P.S.slab) : P.rough(x, Lk, z)));
          for (let q = Lk + 1; q <= Lk + 3; q++) c.set(x, q, z, 0);                                  // headroom
          if (Lk - Tk >= 2 && !stiltWalk) for (const a of [-1, 1]) {                                                // a railing where it stands high
            const sx = x + lat[0] * a, sz = z + lat[1] * a, gs = c.ground(sx, sz);
            if (gs < Lk - 1) { for (let q = Math.max(gs + 1, Lk - 30); q <= Lk; q++) c.set(sx, q, sz, P.rough(sx, q, sz)); c.set(sx, Lk + 1, sz, P.W.fence); }
          }
        }
      }, 2);
    }
  }
  // (no approach built: a boarded door, a shed) the front step is still recorded, the ground just past the porch
  if (!s.entrance) { const t = Math.max(1, pd) + 1, [x, z] = at(t, 0), m = s.margin ?? 2, g = plan.T.ground(x, z), u = t / (m + 1); s.entrance = { x, z, h: t > m ? g : Math.round(y + (g - y) * u * u * (3 - 2 * u)), corridor: Array.from({ length: t }, (_, k) => at(k, 0)) }; }
  // rooms. Floors are joined by a working staircase (Leif 2026-11-28: "WORKING staircases, no block stopping you"): a straight run
  // of fh steps along a wall, the last step set in the upper floor's plane, two holes in that floor over the top steps for headroom;
  // a ladder only where the room is too small for a run. Stair cells and the holes are kept clear of furniture (room.keep).
  // the cellar stair: from the inner corner (ix1, iz0) down along the wall toward -x (or -z), when the floor is long enough for a run
  // of 4 steps and a landing; its cells and the opening over it stay clear of furniture on the ground floor
  const cIn = [s.x0 + 1, s.z0 + 1, s.x1 - 1, s.z1 - 1], CD = 4;
  // rooms with a purpose (rooms.js, worlds since siteRules 5): each storey cut into bays along the ridge, one room each, joined
  // by doors in plank partitions; the stair (or ladder) and the cellar hatch in an end bay
  let lay = null;
  if (s.program && SITE_RULES.v >= 5) {
    const LC = axisX ? cIn[3] - cIn[1] + 1 : cIn[2] - cIn[0] + 1, runs = nf > 1 && LC >= fh + 2;
    const stairEnd = nf <= 1 ? -1 : runs ? (axisX ? (ddx > 0 ? 0 : 1) : (ddz > 0 ? 0 : 1)) : (axisX ? 0 : 1);
    lay = layoutFloors(s.program, s.household || { n: 1 }, { ix0: cIn[0], iz0: cIn[1], ix1: cIn[2], iz1: cIn[3], axisX, dIn: axisX ? doorX - ddx : doorZ - ddz, stairEnd, cellarEnd: s.cellar ? (axisX ? 1 : 0) : -1, stairExtra: runs ? 2 : 1, fh, nf });
  }
  let cRun = null;
  const runCells = r => Array.from({ length: CD + 1 }, (_, k) => [cIn[2] + r[0] * k, cIn[1] + r[1] * k]);
  const nearDoor = cs => cs.some(([a, b2]) => Math.abs(a - (doorX - ddx)) <= 1 && Math.abs(b2 - (doorZ - ddz)) <= 1);   // never the stairwell inside the door
  if (s.cellar && s.x1 - s.x0 >= 4 && s.z1 - s.z0 >= 4 && s.cellarType !== 'crypt') {
    for (const r of lay ? [axisX ? [0, 1] : [-1, 0]] : [[-1, 0], [0, 1]]) if ((r[0] ? cIn[2] - cIn[0] : cIn[3] - cIn[1]) + 1 >= CD + 2 && !nearDoor(runCells(r))) { cRun = r; break; }
  }
  const cCells = cRun ? runCells(cRun) : [];
  let keepNext = [], doorsNext = [], bedsLaid = 0;
  // the dwelling record (architecture tests, villagers): the door, its facing, every room per storey
  const rec = { door: [doorX, y, doorZ], dir: doorD, x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, y, floors: nf, fh, role: s.role || 'house', living: !!living, boarded: !!boarded, rooms: [] };
  if (lay) {
    rec.household = s.household; rec.merged = lay.merged; rec.axisX = axisX;
    if (s.household && s.household.drawn === undefined) s.household.drawn = s.household.n;   // how many the household was drawn with
    // who lives here is who has a bed (rooms.js fits the beds to the rooms)
    const beds = lay.floors.reduce((a, F) => a + F.rooms.reduce((b, r) => b + (r.beds || 0), 0), 0);
    if (s.household && beds < s.household.n) s.household.n = Math.max(1, beds);
  }
  (plan.dwellings || (plan.dwellings = [])).push(rec);
  s.rec = rec;
  for (let f = 0; f < nf; f++) {
    const [a0, b0, a1, b1] = fp(f), fy = y + f * fh;
    const ix0 = a0 + 1, iz0 = b0 + 1, ix1 = a1 - 1, iz1 = b1 - 1;
    const types = (s.rooms && s.rooms[f]) || ['cottage'];
    const w1b = balc && jutDoor ? 1 : 0;
    const doors = (f === 0 ? [[doorX - ddx, doorZ - ddz]] : f === 1 && balc ? [[doorX + ddx * (w1b - 1), doorZ + ddz * (w1b - 1)]] : []).concat(doorsNext);
    const keep = keepNext.slice().concat(f === 0 ? cCells : []); keepNext = []; doorsNext = [];
    const split = !lay && types.length > 1 && (axisX ? ix1 - ix0 : iz1 - iz0) >= 6;
    const ladder = [ix0, iz1];
    let run = null;
    if (f < nf - 1) {
      // the run: along the cross axis when the floor is split (so it stays in one half), else along the longer side; up the wall
      // away from the door, ascending away from the door's end
      const Lx = ix1 - ix0 + 1, Lz = iz1 - iz0 + 1, alongX = split || lay ? !axisX : (Lx >= Lz);
      const L = alongX ? Lx : Lz;
      if (L >= fh + 2) {
        const wallZ = ddz > 0 ? iz0 : iz1, wallX = ddx > 0 ? ix0 : ix1;   // the wall opposite the door (or a side wall)
        const asc = alongX ? (ddx > 0 ? -1 : 1) : (ddz > 0 ? -1 : 1);
        // the first step stands one cell in from the end wall, so the foot of the stairs is a room cell a walker can reach
        const sx = alongX ? (asc > 0 ? ix0 + 1 : ix1 - 1) : wallX, sz = alongX ? wallZ : (asc > 0 ? iz0 + 1 : iz1 - 1);
        const dir = alongX ? (asc > 0 ? 0 : 1) : (asc > 0 ? 2 : 3);
        run = { sx, sz, ax: alongX ? asc : 0, az: alongX ? 0 : asc, dir, cells: [] };
        for (let k = 1; k <= fh; k++) run.cells.push([sx + run.ax * (k - 1), sz + run.az * (k - 1)]);
        run.landing = [sx + run.ax * fh, sz + run.az * fh];
        if (f === 0 && cRun && run.cells.concat([[sx - run.ax, sz - run.az]]).some(([a, b2]) => cCells.some(([p, q]) => p === a && q === b2))) cRun = null;
        for (const c0 of run.cells) keep.push(c0);
        const px = run.az !== 0 ? 1 : 0, pz = run.ax !== 0 ? 1 : 0;   // across the run
        keep.push([sx - run.ax, sz - run.az], [sx - run.ax + px, sz - run.az + pz], [sx - run.ax - px, sz - run.az - pz], [sx + px, sz + pz], [sx - px, sz - pz]);   // the foot of the stairs and its sides stay clear
        keepNext = run.cells.slice().concat([run.landing]); doorsNext = [run.landing];   // the floor above opens over the whole run
      } else { doors.push(ladder); keepNext = [ladder]; doorsNext = [ladder]; }
    }
    if (f === 0 && s.cellar && ix1 - ix0 >= 2 && iz1 - iz0 >= 2) doors.push([ix1, iz0]);
    if (lay) {
      const L = lay.floors[f], cross = axisX ? ((iz0 + iz1) >> 1) : ((ix0 + ix1) >> 1), hh = s.household || { n: 1 };
      const ways = [];
      // the partitions: plank walls across the house, a door in each (open where nobody lives)
      for (const wa of L.walls) {
        const px0 = axisX ? wa : ix0, px1 = axisX ? wa : ix1, pz0 = axisX ? iz0 : wa, pz1 = axisX ? iz1 : wa;
        plan.op(px0, fy + 1, pz0, px1, fy + fh - 1, pz1, c => c.box(px0, fy + 1, pz0, px1, fy + fh - 1, pz1, (x, yy, z) => {
          const onDoor = (axisX ? z : x) === cross && yy <= fy + 2;
          if (onDoor) return living ? DOOR(axisX ? 1 : 0, yy - fy - 1) : 0;
          return (D && D.on && !D.keep(x, yy, z, 1e9, y)) ? 0 : P.plank(x, yy, z);
        }));
        ways.push(axisX ? [wa - 1, cross] : [cross, wa - 1], axisX ? [wa + 1, cross] : [cross, wa + 1]);
      }
      for (const r of L.rooms) {
        const box2 = axisX ? { x0: r.a0, z0: iz0, x1: r.a1, z1: iz1 } : { x0: ix0, z0: r.a0, x1: ix1, z1: r.a1 };
        const inR = ([x, z]) => x >= box2.x0 && x <= box2.x1 && z >= box2.z0 && z <= box2.z1;
        const def = ROOMS[r.name], o = Object.assign({ clearWay: true, work: /hearth|living|workshop/.test(r.name) ? s.work : null, items: s.items, rich: s.rich }, def.opts(hh, r));
        bedsLaid += furnish(plan, P, s.rng, Object.assign({ y: fy, h: fh - 1, doors: doors.filter(inR).concat(ways.filter(inR)), keep }, box2), def.furnish, story, o) || 0;
        rec.rooms.push(Object.assign({ y: fy, type: def.furnish, purpose: r.name, needs: r.needs, beds: r.beds, f }, box2));
      }
    } else if (split) {
      // split along the ridge axis with a plank partition and a doorway
      const mid = axisX ? ((ix0 + ix1) >> 1) + (H(seed, f, 1, 3) < 0.5 ? 0 : 1) : ((iz0 + iz1) >> 1);
      const cross = axisX ? ((iz0 + iz1) >> 1) : ((ix0 + ix1) >> 1);
      plan.op(axisX ? mid : ix0, fy + 1, axisX ? iz0 : mid, axisX ? mid : ix1, fy + fh - 1, axisX ? iz1 : mid, c => c.box(axisX ? mid : ix0, fy + 1, axisX ? iz0 : mid, axisX ? mid : ix1, fy + fh - 1, axisX ? iz1 : mid, (x, yy, z) => {
        const onDoor = (axisX ? z : x) === cross && yy <= fy + 2;
        return onDoor ? 0 : (D && D.on && !D.keep(x, yy, z, 1e9, y)) ? 0 : P.plank(x, yy, z);
      }));
      const dA = axisX ? [mid - 1, cross] : [cross, mid - 1], dB = axisX ? [mid + 1, cross] : [cross, mid + 1];
      furnish(plan, P, s.rng, { x0: ix0, z0: iz0, x1: axisX ? mid - 1 : ix1, z1: axisX ? iz1 : mid - 1, y: fy, h: fh - 1, doors: doors.concat([dA]), keep }, types[0], story, { work: s.work });
      rec.rooms.push({ x0: ix0, z0: iz0, x1: axisX ? mid - 1 : ix1, z1: axisX ? iz1 : mid - 1, y: fy, type: types[0], f }, { x0: axisX ? mid + 1 : ix0, z0: axisX ? iz0 : mid + 1, x1: ix1, z1: iz1, y: fy, type: types[1], f });
      furnish(plan, P, s.rng, { x0: axisX ? mid + 1 : ix0, z0: axisX ? iz0 : mid + 1, x1: ix1, z1: iz1, y: fy, h: fh - 1, doors: doors.concat([dB]), keep }, types[1], story, { work: f === 0 ? null : s.work, items: s.items, rich: s.rich });
    } else { furnish(plan, P, s.rng, { x0: ix0, z0: iz0, x1: ix1, z1: iz1, y: fy, h: fh - 1, doors, keep }, types[0], story, { work: s.work, items: s.items, rich: s.rich }); rec.rooms.push({ x0: ix0, z0: iz0, x1: ix1, z1: iz1, y: fy, type: types[0], f }); }
    // the way up: the stair run (late layer, so no furniture or partition overwrites a step or a hole), else the ladder
    if (f < nf - 1 && run) {
      const R = run, st = P.S.stair !== undefined && s.style === 'stone' ? P.S.stair : 100, x0r = Math.min(R.sx, R.landing[0]), x1r = Math.max(R.sx, R.landing[0]), z0r = Math.min(R.sz, R.landing[1]), z1r = Math.max(R.sz, R.landing[1]);
      plan.op(x0r, fy + 1, z0r, x1r, fy + fh + 2, z1r, c => {
        R.cells.forEach(([cx2, cz2], i) => {
          const k = i + 1;
          c.set(cx2, fy + k, cz2, st + R.dir);                         // the step (the last one set in the upper floor's plane)
          for (let q = fy + k + 1; q <= fy + fh + 2 && q <= fy + k + 3; q++) c.set(cx2, q, cz2, 0);   // headroom over every step: a walker 1.8 high climbing half-steps needs three clear above each (holes through the floor above)
          for (let q = fy + 1; q < fy + k; q++) c.set(cx2, q, cz2, k === fh ? P.plank(cx2, q, cz2) : 0);   // open under the run, a post under the top step
        });
        c.set(R.landing[0], fy + fh + 1, R.landing[1], 0); c.set(R.landing[0], fy + fh + 2, R.landing[1], 0);
      }, 2);
      plan.stairs = (plan.stairs || []).concat([{ x: R.sx, y: fy + 1, z: R.sz, dir: R.dir, n: fh, top: [R.landing[0], fy + fh + 1, R.landing[1]] }]);
    } else if (f < nf - 1) plan.op(ladder[0], fy + 1, ladder[1], ladder[0], fy + fh + 2, ladder[1], c => { for (let k = 1; k <= fh; k++) c.set(ladder[0], fy + k, ladder[1], B.ladder); c.set(ladder[0], fy + fh + 1, ladder[1], 0); c.set(ladder[0], fy + fh + 2, ladder[1], 0); }, 2);
  }
  // (rooms with a purpose) the household is who has a bed: a lived-in house that could not lay a bed for someone says so
  if (lay && living && s.household) { if (bedsLaid < s.household.n) s.household.n = Math.max(1, bedsLaid); }
  // a cellar under the ground floor, down a ladder through a trapdoor (a crypt under a chapel)
  if (s.cellar && s.x1 - s.x0 >= 4 && s.z1 - s.z0 >= 4) {
    plan.cellarAt = cellar(plan, s.x0 + 1, s.z0 + 1, s.x1 - 1, s.z1 - 1, y, P, story, s.rng.sub(23), { lx: s.x1 - 1, lz: s.z0 + 1, type: s.cellarType, run: cRun, depth: cRun ? CD : undefined, stair: s.style === 'stone' ? P.S.stair : undefined });
    s.cellarInfo = plan.cellarAt;
    rec.rooms.push({ x0: plan.cellarAt.x0, z0: plan.cellarAt.z0, x1: plan.cellarAt.x1, z1: plan.cellarAt.z1, y: plan.cellarAt.cy - 1, type: 'cellar', f: -1 });
    (plan.cellars || (plan.cellars = [])).push(Object.assign({ y, ladder: [s.x1 - 1, s.z0 + 1], role: s.role }, plan.cellarAt));   // secret.js joins cellars by hidden tunnels
  }
  // overgrowth: vines on the walls of old houses
  if (!living && (flags.overgrow || D?.a.vines > 0)) for (let k = 0; k < 4; k++) {
    const side = Math.floor(H(seed, k, 1, 5) * 4), [vx, vz] = DIRS[side];
    const x = vx ? (vx > 0 ? s.x1 + 1 : s.x0 - 1) : s.x0 + 1 + Math.floor(H(seed, k, 2, 5) * (s.x1 - s.x0 - 1)), z = vz ? (vz > 0 ? s.z1 + 1 : s.z0 - 1) : s.z0 + 1 + Math.floor(H(seed, k, 3, 5) * (s.z1 - s.z0 - 1));
    if (H(seed, k, 4, 5) < 0.6) vines(plan, x, top, z, 2 + Math.floor(H(seed, k, 5, 5) * (top - y - 1)));
  }
  plan.piece({ x0: s.x0, y0: y, z0: s.z0, x1: s.x1, y1: roofY + 8, z1: s.z1 }, s.role || 'house');
}

// ---------- role generators: draw a house spec of a role with wide ranges ----------
// rng: Rand; P: palette; returns spec without position (w, d along x/z, floors, ...)
export function houseSpec(rng, role, P, story) {
  const roofs = P.R.name === 'flat' ? ['flat'] : P.R.name === 'thatch' ? ['gable', 'hip', 'steep'] : ['gable', 'gable', 'steep', 'hip'];
  const styles = P.stoneK === 'sand' || P.stoneK === 'mud' ? ['mud', 'stone'] : P.plaster ? ['timber', 'timber', 'mixed', 'stone', 'plank'] : ['plank', 'stone', 'mixed'];
  const s = { role, style: rng.pick(styles), roof: rng.pick(roofs), floors: 1, fh: rng.pick([4, 4, 5]), chimney: rng.chance(0.55) ? (rng.chance(0.5) ? 1 : -1) : 0, porch: rng.chance(0.6) ? rng.int(1, 2) : 0, winEvery: rng.pick([2, 3, 3, 4]), over: rng.pick([0, 1, 1, 1]) };
  switch (role) {
    case 'hut': s.w = rng.odd(5, 7); s.d = rng.odd(5, 7); s.rooms = [['cottage']]; s.fh = 4; s.style = rng.pick(['plank', P.plaster ? 'timber' : 'plank', 'mud'].filter(x => x !== 'mud' || styles.includes('mud'))); break;
    case 'cottage': s.w = rng.int(6, 9); s.d = rng.int(5, 8); s.rooms = [['cottage']]; break;
    case 'longhouse': s.w = rng.int(11, 15); s.d = rng.int(6, 8); s.rooms = [['cottage', 'store']]; s.roof = s.roof === 'flat' ? 'flat' : rng.pick(['steep', 'gable', 'hip']); break;
    case 'townhouse': s.w = rng.int(7, 10); s.d = rng.int(6, 9); s.floors = 2; s.jetty = s.style === 'timber' || s.style === 'mixed' ? rng.chance(0.7) : false; s.rooms = [['cottage', 'kitchen'], ['bedroom']]; break;
    case 'farmhouse': s.w = rng.int(9, 12); s.d = rng.int(7, 9); s.floors = rng.chance(0.4) ? 2 : 1; s.rooms = [['kitchen', 'cottage'], ['bedroom', 'store']]; break;
    case 'smithy': s.w = rng.int(7, 10); s.d = rng.int(6, 8); s.style = rng.pick(['stone', 'mixed', s.style]); s.rooms = [['smithy']]; s.chimney = 1; break;
    case 'tavern': s.w = rng.int(11, 14); s.d = rng.int(8, 10); s.floors = 2; s.jetty = rng.chance(0.5); s.rooms = [['hall', 'kitchen'], ['bedroom', 'bedroom']]; s.chimney = 1; break;
    case 'granary': s.w = rng.int(6, 8); s.d = rng.int(6, 8); s.rooms = [['store']]; s.porch = 0; break;
    case 'barn': s.w = rng.int(10, 14); s.d = rng.int(8, 10); s.fh = 6; s.style = rng.pick(['plank', 'plank', s.style]); s.rooms = [['stable', 'store']]; s.roof = s.roof === 'flat' ? 'flat' : 'steep'; s.chimney = 0; break;
    // a villa (Leif 2026-12-01: "there should be more villas"): two or three storeys, stone or a stone ground floor, a hipped or gabled
    // roof, chimneys at both ends, tall paired windows, a roofed porch with the balcony over it, a hall and kitchen below, bedrooms over
    case 'villa': s.w = rng.int(11, 14); s.d = rng.int(9, 11); s.floors = rng.chance(0.35) ? 3 : 2; s.fh = 5; s.style = rng.pick(styles.includes('mud') ? ['stone', 'mud'] : ['stone', 'mixed', 'mixed', P.plaster ? 'timber' : 'stone']); s.roof = s.roof === 'flat' ? 'flat' : rng.pick(['hip', 'hip', 'gable']); s.chimneys = 2; s.porch = 1; s.balcony = true; s.winEvery = 4; s.wideWin = true; s.rooms = [['hall', 'kitchen'], ['bedroom', 'library'], ['bedroom', 'bedroom']]; break;
    case 'shop': s.w = rng.int(6, 8); s.d = rng.int(6, 8); s.floors = rng.chance(0.5) ? 2 : 1; s.rooms = [['shop'], ['bedroom']]; break;
    default: s.w = 7; s.d = 6; s.rooms = [['cottage']];
  }
  if (s.floors === 1 && s.roof !== 'flat' && rng.chance(0.2)) s.fh = 5;
  // features by size: two-storey houses often carry a balcony over a roofed porch, larger ones get two-wide windows and a chimney
  if (s.floors > 1 && s.balcony === undefined) { s.balcony = rng.chance(0.6); if (s.balcony) s.porch = s.porch || 1; }
  if (s.w >= 9 && s.winEvery >= 3 && s.wideWin === undefined && rng.chance(0.5)) { s.winEvery = 4; s.wideWin = true; }
  if (!s.chimney && !s.chimneys && role !== 'granary' && role !== 'barn' && rng.chance(0.5)) s.chimney = rng.chance(0.5) ? 1 : -1;
  // cellars: most farmhouses, townhouses and taverns, some cottages; dug deeper in a hard story
  s.cellar = rng.chance({ villa: 0.7, farmhouse: 0.5, townhouse: 0.5, tavern: 0.7, longhouse: 0.4, cottage: 0.3, hut: 0.15, granary: 0.4 }[role] ?? 0.2);
  s.axisX = s.w >= s.d ? !rng.chance(0.15) : rng.chance(0.15);
  return s;
}

// place a spec at (x,z) facing door dir; returns the spec with coordinates
export function placeHouse(plan, spec, x, z, y, door, ctx) {
  const s = Object.assign({}, spec, ctx);
  const w = door < 2 ? spec.d : spec.w, d = door < 2 ? spec.w : spec.d;   // keep the long side along the street
  s.x0 = x - (w >> 1); s.x1 = s.x0 + w - 1; s.z0 = z - (d >> 1); s.z1 = s.z0 + d - 1;
  s.axisX = door < 2 ? !spec.axisX : spec.axisX;
  s.y = y; s.door = door;
  house(plan, s);
  return s;
}

// a chapel: nave + optional bell tower; stained glass, pews, altar
export function chapel(plan, x, z, y, door, ctx) {
  const { P, D, story, rng } = ctx;
  const L = rng.int(11, 16), Wd = rng.odd(7, 9), alongX = door < 2;
  const x0 = alongX ? x - (L >> 1) : x - (Wd >> 1), x1 = alongX ? x0 + L - 1 : x0 + Wd - 1, z0 = alongX ? z - (Wd >> 1) : z - (L >> 1), z1 = alongX ? z0 + Wd - 1 : z0 + L - 1;
  const s = { x0, z0, x1, z1, y, floors: 1, fh: rng.int(6, 7), style: 'stone', roof: P.R.name === 'flat' ? 'flat' : 'steep', axisX: alongX, door, chimney: 0, porch: 0, winEvery: 2, rooms: [['chapel']], P, D, story, rng, seed: ctx.seed, role: 'chapel', ground: ctx.ground };
  // stained glass palette for this chapel
  const glass = ['red_stained_glass', 'blue_stained_glass', 'yellow_stained_glass', 'purple_stained_glass', 'green_stained_glass'].map(n => B[n]).filter(v => v !== undefined);
  const P2 = Object.assign({}, P, { glass: glass.length ? glass[Math.floor(H(ctx.seed, 1, 2, 3) * glass.length)] : P.glass });
  s.P = P2;
  s.cellar = true; s.cellarType = 'crypt';
  house(plan, s);
  // under the crypt, sometimes, the catacombs: levels of burial rooms, corridors that loop
  if (s.cellarInfo && (story.flags.graves || rng.chance(0.35))) {
    const ci = s.cellarInfo, lv = complex(plan, (x0 + x1) >> 1, (z0 + z1) >> 1, ci.cy - 11, P, story, rng.sub(44), { role: 'catacomb', levels: rng.int(1, 2) });
    connectDown(plan, ci.x0, ci.z1 - 2, ci.cy - 1, lv, P, rng, 'catacombs', [ci.x1, y + 1, ci.z0]);
  }
  if (rng.chance(0.75)) {
    const [dx, dz] = DIRS[door];
    const tx = alongX ? (dx > 0 ? x1 - 2 : x0 + 2) : (rng.chance(0.5) ? x0 - 3 : x1 + 3), tz = alongX ? (rng.chance(0.5) ? z0 - 3 : z1 + 3) : (dz > 0 ? z1 - 2 : z0 + 2);
    levelSite(plan, tx - 2, tz - 2, tx + 2, tz + 2, y, { margin: 1, clear: 4, surface: ctx.ground, found: (a, b, c) => P.rough(a, b, c) });
    tower(plan, { cx: tx, cz: tz, y, h: s.fh + rng.int(6, 10), r: 2, shape: 'square', roof: P.R.name === 'flat' ? 'flat' : 'pyramid', P, D, stairs: false, slits: true, R: P.R, roofLoss: story.living ? 0 : (story.flags.roofLoss || 0.2) * story.severity, seed: ctx.seed, door: [door] });
    plan.put(tx, y + s.fh + 4, tz, B.dusk_bell);
  }
  return s;
}
