// Architecture kit: terrain adaptation, walls, roofs, towers, houses. Every function adds ops to a Plan;
// nothing is rasterised here. Coordinates are world blocks. A "floor y" is the y of the floor block itself
// (people stand at y+1). Directions follow core.DIRS (0 +x, 1 -x, 2 +z, 3 -z); stairs: base + dir where dir
// names the high side.
import { BY_NAME as B } from '../blocks.js';
import { H, SKIP, DIRS } from './core.js';

const AIRISH = () => AIR_SET || (AIR_SET = new Set([0, B.tall_grass, B.red_flower, B.yellow_flower, B.bluebell, B.meadow_daisy, B.wood_fern, B.withered_shrub, B.fern, B.dead_bush,
  B.oak_leaves, B.birch_leaves, B.pine_leaves, B.amberwood_leaves, B.duskwood_leaves, B.canopy_leaves, B.gloam_leaves, B.elder_leaves, B.veil_leaves, B.hanging_vines,
  B.oak_log, B.birch_log, B.pine_log, B.amberwood_log, B.duskwood_log, B.canopy_log, B.snow_layer_1, B.snow_layer_2, B.reeds].filter(v => v !== undefined)));
let AIR_SET = null;
export const surfaceFor = group => group === 'desert' ? B.sand : group === 'north' ? B.snowy_grass ?? B.grass : B.grass;

// ---------------- terrain adaptation ----------------
// Level a footprint to floor y: fill foundations up from the ground, cut terrain above, clear vegetation,
// and blend a margin around it into the natural slope (embankments / cuttings, i.e. terracing). Returns
// the op. opts: { margin, clear (air height above floor), top (block for the levelled surface or null to
// leave the floor to the building), found (fn foundation block), wall (retaining wall on steep fills) }
export function levelSite(plan, x0, z0, x1, z1, y, o = {}) {
  const m = o.margin ?? 3, clear = o.clear ?? 8, top = o.top, surf = o.surface ?? B.grass, found = o.found || (() => B.cobblestone);
  const dirt = o.dirt ?? B.dirt, hard = o.retain;
  return plan.op(x0 - m, y - 48, z0 - m, x1 + m, y + clear + 24, z1 + m, c => c.cols(x0 - m, z0 - m, x1 + m, z1 + m, (x, z) => {
    const g = c.ground(x, z);
    const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1), d = Math.max(dx, dz);
    if (d === 0) {
      // inside: foundation from ground to y-1 (+ y when top given), air above up to clear (and down to cut terrain)
      for (let yy = Math.max(g + 1, y - 48); yy < y; yy++) c.set(x, yy, z, found(x, yy, z));
      c.set(x, y, z, top !== undefined && top !== null ? top : found(x, y, z));
      const hi = Math.max(g + 6, y + clear);
      c.box(x, y + 1, z, x, hi, z, 0);
      return;
    }
    if (d > m) return;
    if (d > 0 && c.wet(x, z)) return;   // never dump the blend bank into a river or lake
    // margin: blend between the platform and the natural ground
    const t = d / (m + 1), want = Math.round(y + (g - y) * t * t * (3 - 2 * t));
    if (g < want) {
      const steep = want - g > 3 && hard;
      for (let yy = g + 1; yy <= want; yy++) c.set(x, yy, z, steep && d === 1 ? hard(x, yy, z) : yy === want ? surf : dirt);
    } else if (g > want) {
      c.set(x, want, z, surf);
      for (let yy = want + 1; yy <= g + 6; yy++) c.set(x, yy, z, 0);
    } else {
      // same height: only clear plants close to walls
      if (d <= 1) for (let yy = g + 1; yy <= g + 6; yy++) { const b = c.get(x, yy, z); if (b !== SKIP && AIRISH().has(b)) c.set(x, yy, z, 0); }
    }
  }), 0);
}
// foundation pillars under a footprint that sits on uneven ground (no cutting): fill from floor down to ground
export function footing(plan, x0, z0, x1, z1, y, mat) {
  return plan.op(x0, y - 48, z0, x1, y, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
    const g = c.ground(x, z);
    for (let yy = Math.max(g - 1, y - 48); yy < y; yy++) c.set(x, yy, z, typeof mat === 'function' ? mat(x, yy, z) : mat);
  }), 0);
}
// clear plants and loose logs from a box (no terrain change)
export function clearPlants(plan, x0, y0, z0, x1, y1, z1) {
  return plan.op(x0, y0, z0, x1, y1, z1, c => c.box(x0, y0, z0, x1, y1, z1, (x, y, z) => { const b = c.get(x, y, z); return b !== SKIP && b !== 0 && AIRISH().has(b) ? 0 : SKIP; }));
}

// ---------------- roofs ----------------
// kind: gable | steep | hip | flat | none. Walls end at yb-1; roof starts at yb (eaves hang one lower).
// R = palette roof {full, stair, slab}; gable(x,y,z) paints gable-end fill; D = Decay (holes for ruins)
export function roof(plan, kind, x0, z0, x1, z1, yb, axisX, R, gable, D, o = {}) {
  const over = o.over ?? 1, keep = (x, y, z) => !D || !D.on || D.keep(x, y, z, 1e9);
  const loss = o.loss || 0, seed = o.seed || 0;
  // ruined roofs lose their covering in coherent patches; where it is gone the rafters show
  const lost = (x, y, z) => loss > 0 && (H(Math.floor(x / 3), 0, Math.floor(z / 3), seed) < loss * 0.9 || H(x, y, z, seed + 1) < loss * 0.25);
  const rafter = o.rafter, ra = (x, z) => ((axisX ? x : z) % 3 + 3) % 3 === 0;
  const put = (c, x, y, z, b) => { if (!keep(x, y, z)) return; if (lost(x, y, z)) { if (rafter && ra(x, z) && loss < 0.95) c.set(x, y, z, rafter); return; } c.set(x, y, z, b); };
  if (kind === 'flat') {
    return plan.op(x0 - 1, yb, z0 - 1, x1 + 1, yb + 1, z1 + 1, c => c.cols(x0, z0, x1, z1, (x, z) => {
      const e = x === x0 || x === x1 || z === z0 || z === z1;
      put(c, x, yb, z, e ? (o.trim ?? R.full) : R.slab ?? R.full);
      if (e && ((x + z) & 1) === 0) put(c, x, yb + 1, z, o.trim ?? R.full);
    }));
  }
  if (kind === 'hip') {
    const ax0 = x0 - over, ax1 = x1 + over, az0 = z0 - over, az1 = z1 + over, n = Math.ceil(Math.min(ax1 - ax0, az1 - az0) / 2) + 1;
    return plan.op(ax0, yb - over, az0, ax1, yb + n, az1, c => {
      for (let k = 0; k <= n; k++) {
        const y = yb - over + k, X0 = ax0 + k, X1 = ax1 - k, Z0 = az0 + k, Z1 = az1 - k;
        if (X0 > X1 || Z0 > Z1) break;
        const ridgeX = Z1 - Z0 <= 1, ridgeZ = X1 - X0 <= 1;
        c.cols(X0, Z0, X1, Z1, (x, z) => {
          const onX0 = x === X0, onX1 = x === X1, onZ0 = z === Z0, onZ1 = z === Z1;
          if (!(onX0 || onX1 || onZ0 || onZ1)) { if (ridgeX || ridgeZ) put(c, x, y, z, R.full); return; }
          if (R.stair < 0 || ((onX0 || onX1) && (onZ0 || onZ1))) { put(c, x, y, z, R.full); return; }
          if (ridgeX && !(onX0 || onX1)) { put(c, x, y, z, onZ0 && onZ1 ? R.full : R.stair + (onZ0 ? 2 : 3)); return; }
          if (ridgeZ && !(onZ0 || onZ1)) { put(c, x, y, z, onX0 && onX1 ? R.full : R.stair + (onX0 ? 0 : 1)); return; }
          put(c, x, y, z, R.stair + (onZ0 ? 2 : onZ1 ? 3 : onX0 ? 0 : 1));
        });
        // underside fill one row in so the roof reads solid from below
        if (k > 0) c.cols(X0, Z0, X1, Z1, (x, z) => { if (x === X0 || x === X1 || z === Z0 || z === Z1) put(c, x, y - 1, z, R.full === B.thatch ? B.thatch : R.full); });
      }
    });
  }
  // gable / steep: ridge along x when axisX
  const steep = kind === 'steep' ? 2 : 1;
  const A0 = axisX ? x0 : z0, A1 = axisX ? x1 : z1, S0 = axisX ? z0 : x0, S1 = axisX ? z1 : x1;
  const half = Math.ceil((S1 - S0 + 2 * over) / 2) + 1;
  const W = (c, a, s, y, b) => axisX ? put(c, a, y, s, b) : put(c, s, y, a, b);
  const lo = axisX ? 2 : 0, hi = axisX ? 3 : 1;   // stair dirs: high side toward the ridge
  const top = yb - over + half * steep + 2;
  const bx = axisX ? [A0 - over, S0 - over, A1 + over, S1 + over] : [S0 - over, A0 - over, S1 + over, A1 + over];
  return plan.op(bx[0], yb - over, bx[1], bx[2], top, bx[3], c => {
    for (let k = 0; ; k++) {
      const s0 = S0 - over + k, s1 = S1 + over - k;
      if (s0 > s1) break;
      for (let st = 0; st < steep; st++) {
        const y = yb - over + k * steep + st, upper = st === steep - 1;
        for (let a = A0 - over; a <= A1 + over; a++) {
          if (s0 === s1) { W(c, a, s0, y, R.full); continue; }
          const b0 = upper && R.stair >= 0 ? R.stair + lo : R.full, b1 = upper && R.stair >= 0 ? R.stair + hi : R.full;
          W(c, a, s0, y, b0); W(c, a, s1, y, b1);
          // underside: one row below the eave line keeps the slope thick from inside
          if (k > 0 && st === 0 && s1 - s0 > 1) { W(c, a, s0, y - 1, R.full); W(c, a, s1, y - 1, R.full); }
        }
        // gable end walls
        if (y >= yb) for (const a of [A0, A1]) for (let s = s0 + 1; s < s1; s++) W(c, a, s, y, gable(axisX ? a : s, y, axisX ? s : a));
      }
      if (s0 === s1 || s0 + 1 === s1) {
        if (s0 + 1 === s1 && R.slab !== undefined) for (let a = A0 - over; a <= A1 + over; a++) { W(c, a, s0, yb - over + k * steep + steep, R.slab); W(c, a, s1, yb - over + k * steep + steep, R.slab); }
        break;
      }
    }
  });
}

// ---------------- towers ----------------
// shape: round | square | oct. r = outer radius. Returns {top, inside(dx,dz)}.
export function towerShape(shape, r) {
  if (shape === 'square') return (dx, dz) => Math.max(Math.abs(dx), Math.abs(dz)) <= r;
  if (shape === 'oct') return (dx, dz) => Math.abs(dx) <= r && Math.abs(dz) <= r && Math.abs(dx) + Math.abs(dz) <= r * 1.42;
  return (dx, dz) => dx * dx + dz * dz <= (r + 0.45) * (r + 0.45);
}
// a tower: { cx, cz, y (floor), h (walls), r, shape, roof: cone|pyramid|flat|none, floors, P, D, slits, door:[dirs], machi, stairs, banner, stringEvery }
export function tower(plan, t) {
  const { cx, cz, y, h, r, P, D } = t, shape = t.shape || 'round', ins = towerShape(shape, r), inn = towerShape(shape, r - (t.thick ?? 1));
  const top = y + h, fl = t.floorH || 5, R0 = r + 1, machi = t.machi;
  const isWall = (dx, dz) => ins(dx, dz) && !inn(dx, dz);
  const stringY = new Set(); for (let k = t.stringEvery || 7; k < h - 1; k += t.stringEvery || 7) stringY.add(y + k);
  const doorAt = (dx, dz, yy) => (t.door || []).some(d => { const [ddx, ddz] = DIRS[d]; return yy > y && yy <= y + 3 && (ddx ? Math.sign(dx) === ddx && dz === 0 && Math.abs(dx) >= r - 1 : Math.sign(dz) === ddz && dx === 0 && Math.abs(dz) >= r - 1); });
  const extraDoor = (dx, dz, yy) => (t.doorsAt || []).some(([d, dy]) => { const [ddx, ddz] = DIRS[d]; return yy > y + dy && yy <= y + dy + 2 && (ddx ? Math.sign(dx) === ddx && Math.abs(dz) <= (t.doorW || 0) && Math.abs(dx) >= r - 1 : Math.sign(dz) === ddz && Math.abs(dx) <= (t.doorW || 0) && Math.abs(dz) >= r - 1); });
  // base batter (plinth one wider), foundation down to the ground, body, floors, slits
  plan.op(cx - R0, y - 48, cz - R0, cx + R0, top, cz + R0, c => {
    c.cols(cx - R0, cz - R0, cx + R0, cz + R0, (x, z) => {
      const dx = x - cx, dz = z - cz;
      if (t.footing !== false && towerShape(shape, r + 1)(dx, dz)) { const g = c.ground(x, z), fd = t.found || P.rough; for (let q = Math.max(g - 1, y - 48); q < y; q++) c.set(x, q, z, fd(x, q, z)); }   // t.found: what the footing is (a gothic castle's crag rock)
      const inP = towerShape(shape, r + 1)(dx, dz) && !ins(dx, dz);
      if (inP && t.batter !== false) for (let yy = y - 1; yy <= y + 1; yy++) if (!D || D.keep(x, yy, z, top, y)) c.set(x, yy, z, yy === y + 1 ? P.S.slab : P.rough(x, yy, z));
      if (!ins(dx, dz)) return;
      const wall = isWall(dx, dz);
      for (let yy = y; yy <= top; yy++) {
        if (yy === y) { c.set(x, yy, z, wall ? P.rough(x, yy, z) : P.trim(x, yy, z)); continue; }
        if (wall) {
          let b = stringY.has(yy) ? P.trim(x, yy, z) : P.stone(x, yy, z);
          const ang = Math.atan2(dz, dx), slitRow = ((yy - y) % fl === 3 || (yy - y) % fl === 2) && yy < top - 2 && yy > y + 1;
          const facing = Math.abs(dx) === Math.max(Math.abs(dx), Math.abs(dz)) ? (dz === 0) : (dx === 0);
          if (t.slits !== false && slitRow && facing && !t.windows) b = 0;
          if (t.windows && slitRow && facing && (yy - y) % fl === 2) b = P.glass;
          if (t.windows && slitRow && facing && (yy - y) % fl === 3) b = P.glass;
          void ang;
          if (doorAt(dx, dz, yy) || extraDoor(dx, dz, yy)) b = 0;
          c.set(x, yy, z, D && !D.keep(x, yy, z, t.roof === 'cone' || t.roof === 'pyramid' ? 1e9 : top, y) ? 0 : b);   // a roofed tower keeps the walls its roof stands on
        } else {
          const isFloor = (yy - y) % fl === 0 && yy < top;
          c.set(x, yy, z, isFloor ? (D && !D.keep(x, yy, z, 1e9) ? 0 : P.plank(x, yy, z)) : 0);
        }
      }
    });
  });
  // spiral stair around a central newel (ring of 8 around the centre), rises 1 per cell
  if (t.stairs !== false && r >= 3) {
    const ring = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    const off = (t.stairPhase ?? 0) & 7;
    plan.op(cx - 1, y, cz - 1, cx + 1, top, cz + 1, c => {
      for (let yy = y + 1; yy <= top; yy++) c.set(cx, yy, cz, P.trim(cx, yy, cz));
      for (let i = 0; i < 8; i++) {
        const [ax, az] = ring[(i + off) & 7], [bx, bz] = ring[(i + off + 1) & 7];
        const mdx = bx - ax, mdz = bz - az, dir = Math.abs(mdx) >= Math.abs(mdz) ? (mdx > 0 ? 0 : 1) : (mdz > 0 ? 2 : 3);
        for (let yy = y + 1 + i; yy < top; yy += 8) {
          // clear headroom on the ring, then the step
          c.set(cx + ax, yy, cz + az, D && !D.keep(cx + ax, yy, cz + az, 1e9) && yy > y + 3 ? 0 : P.S.stair + dir);
          c.set(cx + ax, yy + 1, cz + az, 0); c.set(cx + ax, yy + 2, cz + az, 0);
        }
      }
    });
  }
  // top: machicolated parapet (projects one out on corbels), merlons, or a roof
  const py = top + 1;
  const pr = machi ? r + 1 : r, pIns = towerShape(shape, pr), pInn = towerShape(shape, pr - 1);
  plan.op(cx - pr - 1, top - 2, cz - pr - 1, cx + pr + 1, py + 2, cz + pr + 1, c => c.cols(cx - pr, cz - pr, cx + pr, cz + pr, (x, z) => {
    const dx = x - cx, dz = z - cz;
    if (!pIns(dx, dz)) return;
    const edge = !pInn(dx, dz), keep = (yy) => !D || D.keep(x, yy, z, t.roof === 'cone' || t.roof === 'pyramid' ? 1e9 : top + 2, y);   // a roof's parapet stays (it carries the roof)
    if (machi && !ins(dx, dz)) {
      // corbel under the projecting parapet; every other one left open as a murder hole
      const corb = ((x + z) & 1) === 0;
      if (corb && keep(top - 1)) c.set(x, top - 1, z, P.S.wall);
      if (corb && keep(top)) c.set(x, top, z, P.trim(x, top, z));
    }
    if (keep(top)) c.set(x, top, z, edge && machi && !ins(dx, dz) ? (((x + z) & 1) === 0 ? P.trim(x, top, z) : 0) : P.trim(x, top, z));
    if (edge) {
      if (keep(py)) c.set(x, py, z, P.stone(x, py, z));
      const merlon = shape === 'round' ? ((Math.floor((Math.atan2(dz, dx) + 3.2) * pr * 0.5)) & 1) === 0 : (((dx + dz) & 1) === 0 || (Math.abs(dx) === pr && Math.abs(dz) === pr));
      if (merlon && keep(py + 1) && ((t.roof !== 'cone' && t.roof !== 'pyramid') || t.roofLift)) c.set(x, py + 1, z, P.stone(x, py + 1, z));
    }
  }));
  if (t.roof === 'cone' || t.roof === 'pyramid') {
    const rr = pr + (t.roofOver ?? 0), hh = t.roofH || Math.round(rr * (t.roof === 'cone' ? 1.9 : 1.4)), base = py + (t.roofLift ?? 0);
    const R = t.R || P.R, shapeIns = (q) => towerShape(t.roof === 'cone' ? (shape === 'square' ? 'square' : 'round') : 'square', q);
    plan.op(cx - rr, py, cz - rr, cx + rr, base + hh + 3, cz + rr, c => {
      // a drum under a lifted roof: the wall-walk runs round it behind the merlons
      if (t.roofLift) { const Ii = towerShape(shape, rr - 1), Io = towerShape(shape, rr); c.cols(cx - rr, cz - rr, cx + rr, cz + rr, (x, z) => { const dx = x - cx, dz = z - cz; if (!Io(dx, dz)) return; for (let q = py; q < base; q++) if (!D || D.keep(x, q, z, base, py)) c.set(x, q, z, Ii(dx, dz) ? 0 : (q === base - 1 ? P.trim(x, q, z) : P.stone(x, q, z))); }); }
      for (let k = 0; k <= hh; k++) {
        const q = rr * (1 - k / (hh + 1)), qi = q - 1.15, qn = rr * (1 - (k + 1) / (hh + 1));
        const I = shapeIns(q), Ii = shapeIns(qi), In = shapeIns(qn), yy = base + k;
        const qr = Math.ceil(q);
        c.cols(cx - qr, cz - qr, cx + qr, cz + qr, (x, z) => {
          const dx = x - cx, dz = z - cz;
          if (!I(dx, dz) || (Ii(dx, dz) && qi > 0.6)) return;
          if (D && D.on && !D.keep(x, yy, z, 1e9)) return;
          if (t.roofLoss && H(x, yy, z, (t.seed || 0) + 77) < t.roofLoss) return;
          let b = R.full;
          if (R.stair >= 0 && !In(dx, dz) && (dx !== 0 || dz !== 0)) {
            const ax = Math.abs(dx), az = Math.abs(dz);
            if (ax !== az) b = R.stair + (ax > az ? (dx < 0 ? 0 : 1) : (dz < 0 ? 2 : 3));
          }
          c.set(x, yy, z, b);
        });
      }
      // finial: a spire post with a pennant
      if (!t.roofLoss || t.roofLoss < 0.2) { c.set(cx, base + hh + 1, cz, B.oak_fence); c.set(cx, base + hh + 2, cz, B.oak_fence); if (t.banner) c.set(cx + 1, base + hh + 2, cz, t.banner); }
    });
  }
  return { top, py };
}

// ---------------- wall runs ----------------
// a straight curtain wall from (ax,az) to (bx,bz) along x or z (axis-aligned), thickness t (odd), height h
// above floor y. out = dir index of the outer face. Walkway on top, crenellated parapet outside, low
// parapet inside, battered plinth, buttresses, string course, arrow slits.
export function curtain(plan, w) {
  const { P, D, y, h, out } = w, t = w.t || 3, ht = t >> 1, alongX = w.az === w.bz;
  const a0 = Math.min(alongX ? w.ax : w.az, alongX ? w.bx : w.bz), a1 = Math.max(alongX ? w.ax : w.az, alongX ? w.bx : w.bz), s = alongX ? w.az : w.ax;
  const [ox, oz] = DIRS[out], so = alongX ? oz : ox;   // +1/-1: outward along the cross axis
  const top = y + h, bEvery = w.buttress || 0, sEvery = w.slitEvery || 0;
  const X = (a, q) => alongX ? a : s + q, Z = (a, q) => alongX ? s + q : a;
  const bx0 = alongX ? a0 : s - ht - 2, bx1 = alongX ? a1 : s + ht + 2, bz0 = alongX ? s - ht - 2 : a0, bz1 = alongX ? s + ht + 2 : a1;
  return plan.op(bx0, y - 48, bz0, bx1, top + 3, bz1, c => {
    for (let a = a0; a <= a1; a++) for (let q = -ht - 2; q <= ht + 2; q++) {
      const x = X(a, q), z = Z(a, q);
      if (!(x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1)) continue;
      const g = c.ground(x, z), qo = q * so;   // qo > 0 is outside
      const keepWall = yy => !D || D.keep(x, yy, z, t.roof === 'cone' || t.roof === 'pyramid' ? 1e9 : top + 2, y);
      if (Math.abs(q) <= ht) {
        // foundation down to the ground (walls step down a slope), then the body
        for (let yy = Math.max(g - 1, y - 48); yy <= y; yy++) c.set(x, yy, z, yy < y - 1 && w.found ? w.found(x, yy, z) : P.rough(x, yy, z));   // w.found: the footing below the plinth
        for (let yy = y + 1; yy <= top; yy++) {
          let b = Math.abs(q) === ht ? (w.string && (yy - y) === w.string ? P.trim(x, yy, z) : P.stone(x, yy, z)) : P.rough(x, yy, z);
          if (yy === top) b = P.trim(x, yy, z);
          if (sEvery && qo === ht && (a - a0) % sEvery === (sEvery >> 1) && (yy === y + Math.floor(h * 0.55) || yy === y + Math.floor(h * 0.55) + 1)) b = 0;
          if (w.gate && a >= w.gate[0] && a <= w.gate[1] && yy <= y + (w.gateH || 4)) b = 0;
          c.set(x, yy, z, keepWall(yy) ? b : 0);
        }
        // walkway is the top course; clear above
        c.set(x, top + 1, z, 0); c.set(x, top + 2, z, 0);
        if (qo === ht) {
          // outer parapet: merlons 2 high with crenels between
          const merl = ((a - a0) % 3) !== 1;
          if (keepWall(top + 1)) c.set(x, top + 1, z, P.stone(x, top + 1, z));
          if (merl && keepWall(top + 2)) c.set(x, top + 2, z, P.stone(x, top + 2, z));
        } else if (qo === -ht && w.innerParapet !== false && keepWall(top + 1) && (a - a0) % 7 !== 3) c.set(x, top + 1, z, P.S.wall);
      } else if (qo === ht + 1) {
        // outside: battered plinth and pilaster buttresses
        if (w.batter !== false) for (let yy = Math.max(g - 1, y - 48); yy <= y + 1; yy++) c.set(x, yy, z, yy === y + 1 ? P.S.slab : yy < y - 1 && w.found ? w.found(x, yy, z) : P.rough(x, yy, z));
        if (bEvery && (a - a0) % bEvery === 0 && a !== a0 && a !== a1) {
          const bt = top - 3;
          for (let yy = y + 2; yy <= bt; yy++) if (keepWall(yy)) c.set(x, yy, z, P.stone(x, yy, z));
          if (keepWall(bt + 1)) c.set(x, bt + 1, z, P.S.stair + (alongX ? (so > 0 ? 3 : 2) : (so > 0 ? 1 : 0)));
        }
      } else if (qo === ht + 2 && bEvery && (a - a0) % bEvery === 0 && a !== a0 && a !== a1) {
        // deep buttress foot
        for (let yy = Math.max(g - 1, y - 48); yy <= y + 2; yy++) c.set(x, yy, z, yy === y + 2 ? P.S.stair + (alongX ? (so > 0 ? 3 : 2) : (so > 0 ? 1 : 0)) : yy < y - 1 && w.found ? w.found(x, yy, z) : P.rough(x, yy, z));
      }
    }
  });
}

// ---------------- simple helpers ----------------
export function hollowBox(plan, x0, y0, z0, x1, y1, z1, wall, floor, ceil) {
  return plan.op(x0, y0, z0, x1, y1, z1, c => c.box(x0, y0, z0, x1, y1, z1, (x, y, z) => {
    if (y === y0) return floor ? floor(x, y, z) : SKIP;
    if (y === y1) return ceil ? ceil(x, y, z) : SKIP;
    return x === x0 || x === x1 || z === z0 || z === z1 ? wall(x, y, z) : 0;
  }));
}
// rubble scattered on the ground around (cx,cz) within r: n blocks from mats; on ground or floor y
export function rubble(plan, cx, cz, r, n, mats, seed, floorY = null) {
  const pts = [];
  for (let k = 0; k < n; k++) {
    const a = H(seed, k, 1, 9) * 6.2832, d = Math.sqrt(H(seed, k, 2, 9)) * r;
    pts.push([Math.round(cx + Math.cos(a) * d), Math.round(cz + Math.sin(a) * d), mats[Math.floor(H(seed, k, 3, 9) * mats.length)], H(seed, k, 4, 9) < 0.25 ? 2 : 1]);
  }
  return plan.op(cx - r - 1, (floorY ?? -64) - 48, cz - r - 1, cx + r + 1, (floorY ?? 400) + 4, cz + r + 1, c => {
    for (const [x, z, b, n2] of pts) { const g = floorY ?? c.ground(x, z); for (let k = 1; k <= n2; k++) c.soft(x, g + k, z, b); }
  }, 2);
}
// hanging vines down the outside of a wall face
// hanging vines down a wall face (callers pass a cell just outside a wall). Reads only the voxel it
// writes, so a section-clipped build equals a full one.
export function vines(plan, x, y, z, len) {
  return plan.op(x, y - len, z, x, y, z, c => { for (let k = 0; k < len; k++) c.soft(x, y - k, z, B.hanging_vines); }, 2);
}
export const DOOR = (axis, up) => 90 + axis * 4 + up;
