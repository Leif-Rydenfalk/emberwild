// Medieval castles. One plan per instance, drawn from wide ranges: single or concentric wards, ward
// proportions, corner/mid tower shapes and sizes, roof forms, gate side and gatehouse form, moat or ditch
// on flat land and terraced wards on hills, keep form (rectangular with bartizans, or a round shell keep),
// bailey buildings along the curtain, dungeon cells under the keep. The story picks the damage: a breach
// on the side the siege came from, burned roofs, plague graves in the bailey, a collapsed tower.
import { buildEstate } from './estate.js';
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, Occ, DIRS, H, box } from './core.js';
import { makePalette, Decay, biomeGroup } from './palette.js';
import { storyFor } from './story.js';
import { chestFor } from './below.js';
import { levelSite, tower, curtain, roof, rubble, vines, surfaceFor } from './arch.js';
import { house, houseSpec } from './houses.js';
import { furnish } from './interior.js';
import { siegeCampInto } from './sites.js';
import { complex, connectDown, sallyPort } from './below.js';
import { settleAround } from './settlement.js';

const sideOf = (d) => d;   // 0 east(+x) 1 west 2 south(+z) 3 north

export function planCastle(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 7101, seed);
  const biome = T.biome(site.x, site.z), group = biomeGroup(biome);
  // occupied: the host holds it whole (built held, in black stone with sable banners; evil.js fills it afterwards)
  if (site.state === 'occupied') site.dark = true;
  const held = site.living || site.state === 'held' || site.state === 'occupied';
  const story = plan.story = storyFor('castle', rng.sub(1), { biome, x: site.x, z: site.z, living: !!held, ruined: !held });
  // states of the realm: fallen (the story's own end), besieged (a camp outside, a breach), rebuilding
  // (scaffolds, lighter damage, someone has come back), held (lived in)
  if (site.state === 'besieged') Object.assign(story.flags, { siegeCamp: true, breach: true });
  if (site.heraldry !== undefined) story.heraldry = site.heraldry;   // the banners of its town or its realm
  if (site.state === 'rebuilding') { story.rebuilding = true; story.severity *= 0.55; story.age = 'weathered'; }
  const dark = !!site.dark;   // the dark castle of a valley composition: black stone, sable banners, looming
  if (dark) { story.heraldry = 3; if (story.living) { story.living = false; } }
  const roofK = group === 'desert' && !dark ? 'flat' : dark ? 'slate' : rng.wpick({ slate: 5, clay: 3 });
  const P = makePalette(rng.sub(2), biome, story, { roof: roofK, stone: dark ? 'dusk' : group === 'desert' ? 'sand' : group === 'dark' ? rng.wpick({ dusk: 3, grey: 2 }) : rng.wpick({ grey: 6, rubble: 1, brick: group === 'birch' ? 2 : 0.3 }) });
  const D = new Decay(P, rng, story), living = story.living, sev = story.severity, F = story.flags;
  const occ = new Occ(8);
  const surf = surfaceFor(group);
  // ---- proportions ----
  // size: small (one tight ward, a tall keep), medium (one curtain), large, huge (concentric, 150-300 across,
  // a keep 40-80 high). The slot or site may fix it; else drawn.
  const size = site.size || rng.wpick({ small: 3, medium: 4, large: 2, huge: 1.2 });
  const SZ = { small: [9, 12, 8, 11, 0], medium: [14, 20, 12, 18, 0.25], large: [20, 30, 18, 26, 0.7], huge: [44, 66, 40, 60, 1] }[size];
  const concentric = rng.chance(SZ[4]);
  const ix = rng.int(SZ[0], SZ[1]), iz = rng.int(SZ[2], SZ[3]);
  plan.size = size;
  const hW = dark ? rng.pick([10, 12]) : rng.pick([8, 8, 10, 10]), fl = hW / 2;
  const cx = site.x, cz = site.z;
  // ward floor: high percentile of the ground in the inner ward (cut the hilltop, build up the edges)
  const hs = [];
  for (let dx = -ix; dx <= ix; dx += 4) for (let dz = -iz; dz <= iz; dz += 4) hs.push(T.ground(cx + dx, cz + dz));
  hs.sort((a, b) => a - b);
  const y = hs[Math.floor(hs.length * 0.55)];
  // gate faces the lowest side (the approach), sometimes turned
  let gateDir = 0, lowest = 1e9;
  for (let d = 0; d < 4; d++) { const [dx, dz] = DIRS[d], g = T.ground(cx + dx * (ix + 14), cz + dz * (iz + 14)); if (g < lowest) { lowest = g; gateDir = d; } }
  if (rng.chance(0.2)) gateDir = rng.int(0, 3);
  if (site.facing !== undefined) gateDir = site.facing;   // a slot says where the approach comes from
  const ob = size === 'huge' ? [12, 22] : size === 'large' ? [9, 14] : [7, 11];
  const outer = concentric ? [rng.int(...ob), rng.int(...ob), rng.int(...ob), rng.int(...ob)] : null;   // +x, -x, +z, -z margins
  if (outer) outer[gateDir] += rng.int(3, 9);                                                       // a deeper outer bailey before the gate
  // the outer ward sits on its own terrace: lower than the inner ward when the land falls away
  let y2 = y;
  if (outer) { const h2 = []; for (let dx = -ix - 8; dx <= ix + 8; dx += 5) for (let dz = -iz - 8; dz <= iz + 8; dz += 5) if (Math.abs(dx) > ix || Math.abs(dz) > iz) h2.push(T.ground(cx + dx, cz + dz)); h2.sort((a, b) => a - b); y2 = Math.min(y, Math.max(y - 6, h2[h2.length >> 1])); }
  const W1 = { x0: cx - ix, z0: cz - iz, x1: cx + ix, z1: cz + iz, y, h: hW };
  const W2 = outer ? { x0: W1.x0 - outer[1], z0: W1.z0 - outer[3], x1: W1.x1 + outer[0], z1: W1.z1 + outer[2], y: y2, h: hW - 3 } : null;
  const OUT = W2 || W1;
  // moat when the surroundings are flat enough and not a desert
  let moat = null;
  {
    const ring = []; const m = 6;
    for (let a = 0; a < 16; a++) { const t = a / 16 * 6.283; ring.push(T.ground(Math.round((OUT.x0 + OUT.x1) / 2 + Math.cos(t) * ((OUT.x1 - OUT.x0) / 2 + m)), Math.round((OUT.z0 + OUT.z1) / 2 + Math.sin(t) * ((OUT.z1 - OUT.z0) / 2 + m)))); }
    const mn = Math.min(...ring), mx = Math.max(...ring);
    if (group !== 'desert' && mx - mn <= 5 && mn >= OUT.y - 6 && rng.chance(0.75)) moat = { d: rng.int(3, 4), w: rng.int(3, 5), level: mn - 1 };
    else if (mx - mn <= 9 && rng.chance(0.4)) moat = { d: rng.int(3, 4), w: rng.int(3, 4), level: mn - 1, dry: true };
  }
  site.r = Math.max(OUT.x1 - cx, cx - OUT.x0, OUT.z1 - cz, cz - OUT.z0) + (moat ? moat.d + moat.w + 2 : 4);
  plan.palette = P;
  // ---- terrain: wards levelled (inner terrace above outer), moat dug ----
  const found = (x, yy, z) => P.rough(x, yy, z);
  if (W2) levelSite(plan, W2.x0, W2.z0, W2.x1, W2.z1, y2, { margin: 4, clear: 30, surface: surf, top: surf, found, retain: found });
  levelSite(plan, W1.x0, W1.z0, W1.x1, W1.z1, y, { margin: W2 ? 0 : 4, clear: 30, surface: surf, top: surf, found, retain: found });
  // undercrofts (Leif: "all space must be used"): where the ward floor stands on more than 4 blocks of fill, the fill
  // is vaulted storerooms on pillars every 4, reached by ladders through the ward floor; the outer 3 stay solid
  for (const Wd of [W1, W2].filter(Boolean)) {
    const fy = Wd === W1 ? y : y2, gx0 = Wd.x0 + 3, gx1 = Wd.x1 - 3, gz0 = Wd.z0 + 3, gz1 = Wd.z1 - 3;
    if (gx1 - gx0 < 4 || gz1 - gz0 < 4) continue;
    plan.op(gx0, fy - 40, gz0, gx1, fy, gz1, c => c.cols(gx0, gz0, gx1, gz1, (x, z) => {
      const g = c.ground(x, z); if (fy - g < 5) return;
      const pillar = (x - gx0) % 4 === 0 && (z - gz0) % 4 === 0;
      if (pillar) return;
      for (let q = g + 1; q <= fy - 2; q++) c.set(x, q, z, 0);
      c.set(x, g, z, P.rough(x, g, z));
      if ((x - gx0) % 8 === 2 && (z - gz0) % 8 === 2) { c.set(x, fy - 2, z, P.chain); c.set(x, fy - 3, z, living ? P.lantern : 0); }
      if ((x - gx0) % 16 === 6 && (z - gz0) % 16 === 6) { for (let q = g + 1; q <= fy; q++) c.set(x, q, z, B.ladder); c.set(x, fy + 1, z, 0); }   // the way down
      else if ((x + z) % 7 === 0 && H(x, 2, z, P.seed) < 0.4) c.set(x, g + 1, z, H(x, 3, z, P.seed) < 0.5 ? B.barrel : (B.straw_bale ?? B.barrel));
    }), 1);
  }
  if (moat) {
    const m0 = moat.d, m1 = moat.d + moat.w - 1, lv = moat.level, wet = !moat.dry;
    const X0 = OUT.x0 - m1 - 1, X1 = OUT.x1 + m1 + 1, Z0 = OUT.z0 - m1 - 1, Z1 = OUT.z1 + m1 + 1;
    plan.op(X0, lv - 4, Z0, X1, lv + 40, Z1, c => c.cols(X0, Z0, X1, Z1, (x, z) => {
      const d = Math.max(OUT.x0 - x, x - OUT.x1, OUT.z0 - z, z - OUT.z1);
      if (d < m0 || d > m1) return;
      const g = c.ground(x, z), edge = d === m0 || d === m1, bottom = lv - (edge ? 1 : 2) - (wet ? 0 : 0);
      for (let yy = bottom + 1; yy <= Math.max(g, lv) + 6; yy++) c.set(x, yy, z, wet && yy <= lv ? B.water : 0);
      c.set(x, bottom, z, wet ? (H(x, 1, z, P.seed) < 0.3 ? B.gravel : B.dirt) : (H(x, 2, z, P.seed) < 0.4 ? B.gravel : B.dirt));
      if (!wet && H(x, 3, z, P.seed) < 0.2) c.set(x, bottom + 1, z, B.tall_grass ?? 0);
    }), 0);
  }
  // ---- the story's damage plan ----
  const breach = (F.breach && !living) ? { side: story.side === gateDir ? (story.side + 2) & 3 : story.side, r: 2.5 + sev * 3 } : null;
  const collapsedTower = !living && sev > 0.6 && rng.chance(0.7);
  // ---- walls and towers for one ward ----
  const towerShapeK = rng.wpick({ round: 6, square: 3, oct: 2 }), midShapeK = rng.chance(0.6) ? towerShapeK : rng.pick(['round', 'square']);
  const towerRoof = group === 'desert' ? 'flat' : rng.wpick({ cone: 5, pyramid: 2, flat: 2 });
  const roofStyle = towerRoof === 'flat' ? 'flat' : rng.wpick({ all: 3, corners: 2, lifted: 2 });   // which towers get roofs, and whether they sit above a walk
  const machiAll = rng.chance(0.6);
  const towers = [];
  const ward = (Wd, isOuter) => {
    const { x0, z0, x1, z1 } = Wd, yy = Wd.y, h = Wd.h;
    const rc = isOuter ? 3 : rng.int(3, 4), rm = isOuter ? 2 : rng.int(2, 3);
    const gate = (gateDir === 0 || gateDir === 1) ? (cz + rng.int(-3, 3)) : (cx + rng.int(-3, 3));
    const gateX = gateDir === 0 ? x1 : gateDir === 1 ? x0 : null, gateZ = gateDir === 2 ? z1 : gateDir === 3 ? z0 : null;
    // corner towers
    const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    const pts = corners.map(([x, z]) => ({ x, z, r: rc, shape: towerShapeK, corner: true }));
    // mid towers along long sides (not where the gatehouse goes)
    const sides = [[x0, z0, x1, z0, 3], [x1, z0, x1, z1, 0], [x0, z1, x1, z1, 2], [x0, z0, x0, z1, 1]];
    const spacing = rng.int(20, 28);
    for (const [ax, az, bx, bz, out] of sides) {
      const len = Math.abs(bx - ax) + Math.abs(bz - az), n = Math.floor(len / spacing);
      for (let k = 1; k <= n; k++) {
        const t = k / (n + 1), mx = Math.round(ax + (bx - ax) * t), mz = Math.round(az + (bz - az) * t);
        const along = out < 2 ? mz : mx;
        if (out === gateDir && Math.abs(along - gate) < 10) continue;
        pts.push({ x: mx, z: mz, r: rm, shape: midShapeK, out });
      }
    }
    // curtain walls (corner to corner; towers then hollow their own interiors)
    for (const [ax, az, bx, bz, out] of sides) {
      const isGate = out === gateDir;
      const w = { ax, az, bx, bz, out, y: yy, h, t: 3, P, D, string: rng.int(3, h - 3), buttress: rng.pick([0, 6, 7, 8]), slitEvery: rng.pick([4, 5, 6]), gate: isGate ? [gate - 1, gate + 1] : null, gateH: 4 };
      curtain(plan, w);
      if (breach && breach.side === out && !isOuter === !W2) {
        const t = rng.range(0.3, 0.7), bxp = Math.round(ax + (bx - ax) * t), bzp = Math.round(az + (bz - az) * t);
        D.hole(bxp, yy + h * 0.55, bzp, breach.r + 1.5);
        D.hole(bxp, yy + h + 2, bzp, breach.r + 3);
        const [ox, oz] = DIRS[out];
        rubble(plan, bxp + ox * 4, bzp + oz * 4, 6, 40 + Math.round(sev * 30), [P.S.rough[0], P.S.main[0], P.S.main[1], B.gravel], P.seed + 17);
        rubble(plan, bxp - ox * 3, bzp - oz * 3, 4, 16, [P.S.rough[0], P.S.main[1]], P.seed + 18, yy);
      }
    }
    for (const t of pts) {
      const th = h + rng.int(5, 10) + (t.corner ? rng.int(1, 4) : 0);
      const tRoof = roofStyle === 'corners' && !t.corner ? 'flat' : towerRoof;
      const toward = [];
      // walkway doors: corners open to both adjacent walls, mid towers to both sides along their wall
      if (t.corner) { toward.push([t.x === x0 ? 0 : 1, h]); toward.push([t.z === z0 ? 2 : 3, h]); }
      else { const ax = t.out < 2; toward.push([ax ? 2 : 0, h]); toward.push([ax ? 3 : 1, h]); }
      const inDir = t.corner ? (t.x === x0 ? 0 : 1) : (t.out === 0 ? 1 : t.out === 1 ? 0 : t.out === 2 ? 3 : 2);
      const T0 = { cx: t.x, cz: t.z, y: yy, h: th, r: t.r, shape: t.shape, roof: tRoof === 'cone' && t.shape === 'square' ? 'pyramid' : tRoof, roofLift: roofStyle === 'lifted' ? 2 : 0, roofOver: roofStyle === 'lifted' ? -1 : 0, P, D, floorH: fl, machi: machiAll && t.r >= 3,
        door: [inDir], doorsAt: toward, stairs: t.r >= 3, stairPhase: rng.int(0, 7), banner: P.banner(true), R: P.R, seed: P.seed + t.x * 3 + t.z, roofLoss: living ? 0 : (F.roofLoss || 0.3) * sev, stringEvery: rng.int(5, 8), thick: t.r >= 4 ? 2 : 1 };
      if (collapsedTower && towers.length === 2) { D.hole(t.x, yy + th, t.z, t.r + 3); T0.roofLoss = 1; rubble(plan, t.x, t.z, t.r + 6, 50, [P.S.main[0], P.S.main[1], P.S.rough[0]], P.seed + 31); }
      towers.push(T0);
      occ.add(box(t.x - t.r - 1, yy, t.z - t.r - 1, t.x + t.r + 1, yy + th + 12, t.z + t.r + 1), 'tower');
    }
    for (const T0 of towers.slice(-pts.length)) { tower(plan, T0); plan.piece(box(T0.cx - T0.r, T0.y, T0.cz - T0.r, T0.cx + T0.r, T0.y + T0.h + 8, T0.cz + T0.r), 'tower'); }
    // wall-walk stairs from the ward up to the walkway on two inner faces
    for (const [ax, az, bx, bz, out] of rng.shuffle(sides.slice()).slice(0, 2)) {
      if (out === gateDir) continue;
      const alongX = az === bz, [ox, oz] = DIRS[out];
      const s0 = (alongX ? Math.min(ax, bx) : Math.min(az, bz)) + rc + 3, line = (alongX ? az : ax) - (alongX ? oz : ox) * 2;
      const sx = alongX ? s0 : line, sz = alongX ? line : s0;
      const dir = alongX ? 0 : 2;
      const sb = box(alongX ? sx : sx - 1, yy, alongX ? sz - 1 : sz, alongX ? sx + h : sx + 1, yy + h, alongX ? sz + 1 : sz + h);
      if (!occ.test(sb)) continue;
      occ.add(sb, 'stair');
      plan.op(sb.x0, yy, sb.z0, sb.x1, yy + h + 2, sb.z1, c => { for (let k = 0; k < h; k++) { const x = alongX ? sx + k : sx, z = alongX ? sz : sz + k; for (let q = yy + 1; q <= yy + k; q++) c.set(x, q, z, P.rough(x, q, z)); if (!D.on || D.keep(x, yy + k + 1, z, 1e9)) c.set(x, yy + k + 1, z, P.S.rstair + dir); c.set(x, yy + k + 2, z, 0); c.set(x, yy + k + 3, z, 0); } });
    }
    return { gate, gateX, gateZ };
  };
  // the ward floors and paths reserve space for the gate passage
  if (W2) ward(W2, true);
  const g1 = ward(W1, false);
  // ---- gatehouses (outer and inner, on the gate side) ----
  const gatehouse = (Wd, gate, outerMost) => {
    const yy = Wd.y, h = Wd.h, axZ = gateDir < 2;      // wall runs along z when the gate faces x
    const [ox, oz] = DIRS[gateDir];
    const line = gateDir === 0 ? Wd.x1 : gateDir === 1 ? Wd.x0 : gateDir === 2 ? Wd.z1 : Wd.z0;
    const gr = rng.int(2, 3), gshape = rng.pick(['round', 'round', 'square', towerShapeK]), depth = rng.int(5, 7), gh = h + 3;
    const P2 = (along, out) => axZ ? [line + ox * out, along] : [along, line + oz * out];
    // the gate block: passage 3 wide, guard room above, crenellated top
    const a0 = gate - 3, a1 = gate + 3, o0 = -depth, o1 = 1;
    const [bx0, bz0] = P2(a0, Math.min(o0, o1) * (ox + oz)), [bx1, bz1] = P2(a1, Math.max(o0, o1) * (ox + oz));
    const gb = box(bx0, yy, bz0, bx1, yy + gh + 2, bz1);
    occ.add(box(gb.x0 - 1, yy, gb.z0 - 1, gb.x1 + 1, gb.y1, gb.z1 + 1), 'gate');
    plan.piece(gb, 'gatehouse');
    const sgn = ox + oz;
    plan.op(gb.x0, yy - 2, gb.z0, gb.x1, yy + gh + 2, gb.z1, c => c.cols(gb.x0, gb.z0, gb.x1, gb.z1, (x, z) => {
      const along = axZ ? z : x, out = ((axZ ? x : z) - line) * sgn;   // out: 1 = outer face of wall, negative inward
      const edgeA = Math.abs(along - gate) === 3, edgeO = out === o0 || out === o1;
      for (let k = 0; k <= gh + 2; k++) {
        const q = yy + k;
        let b = 0;
        const passage = Math.abs(along - gate) <= 1 && k >= 1 && k <= 4;
        if (k === 0) b = Math.abs(along - gate) <= 1 ? P.rough(x, q, z) : P.trim(x, q, z);
        else if (passage) b = 0;
        else if (edgeA || edgeO) b = k === 5 || k === gh ? P.trim(x, q, z) : P.stone(x, q, z);
        else if (k === 5) b = (Math.abs(along - gate) <= 1 && (out & 1) === 0 && out < 0) ? 0 : P.plank(x, q, z);   // guard-room floor with murder holes
        else if (k === gh) b = P.trim(x, q, z);
        if (k > gh) b = (edgeA || edgeO) && (k === gh + 1 || ((along + out) & 1) === 0) ? P.stone(x, q, z) : 0;
        // windows / slits in the guard room
        if (k === 7 && edgeO && Math.abs(along - gate) === 1) b = 0;
        if (D.on && !D.keep(x, q, z, yy + gh + 2, yy)) b = 0;
        c.set(x, q, z, b);
      }
    }));
    // portcullis at the outer face: raised when held, down and broken in ruins
    const raised = living || rng.chance(0.4);
    {
      const [px0, pz0] = P2(gate - 1, 0), [px1, pz1] = P2(gate + 1, 0);
      plan.op(Math.min(px0, px1), yy + 1, Math.min(pz0, pz1), Math.max(px0, px1), yy + 4, Math.max(pz0, pz1), c => c.box(Math.min(px0, px1), yy + 1, Math.min(pz0, pz1), Math.max(px0, px1), yy + 4, Math.max(pz0, pz1), (x, q, z) => {
        if (raised) return q === yy + 4 ? P.bars : 0;
        return H(x, q, z, P.seed + 41) < 0.15 * sev ? 0 : P.bars;
      }));
    }
    // flanking towers
    for (const s of [-1, 1]) {
      const [tx, tz] = P2(gate + s * (3 + gr), 0);
      const inDir = gateDir ^ 1;
      const T0 = { cx: tx, cz: tz, y: yy, h: gh + rng.int(2, 4), r: gr, shape: gshape, roof: gshape === 'square' && towerRoof === 'cone' ? 'pyramid' : towerRoof, P, D, floorH: fl, machi: machiAll, door: [inDir], doorsAt: [[axZ ? (s < 0 ? 2 : 3) : (s < 0 ? 0 : 1), h]], stairs: true, banner: P.banner(!axZ), R: P.R, seed: P.seed + tx * 5 + tz, roofLoss: living ? 0 : (F.roofLoss || 0.3) * sev };
      tower(plan, T0);
      occ.add(box(tx - gr - 1, yy, tz - gr - 1, tx + gr + 1, yy + 40, tz + gr + 1), 'tower');
      plan.piece(box(tx - gr, yy, tz - gr, tx + gr, yy + T0.h + 8, tz + gr), 'tower');
    }
    // banners hanging over the gate arch on the outer face
    const [qa, qb] = P2(gate - 2, 2), [qc, qd] = P2(gate + 2, 2);
    plan.op(Math.min(qa, qc), yy + 5, Math.min(qb, qd), Math.max(qa, qc), yy + 8, Math.max(qb, qd), c => {
      for (const s of [-2, 2]) { const [x, z] = P2(gate + s, 2); if (living || H(x, 5, z, P.seed) < 0.4) { c.set(x, yy + 7, z, P.banner(!axZ)); c.set(x, yy + 6, z, P.banner(!axZ)); } }
    });
    // drawbridge across the moat (or a causeway over the ditch)
    if (outerMost && moat) {
      const L = moat.d + moat.w + 1;
      const broken = !living && rng.chance(0.5);
      const [ex0, ez0] = P2(gate - 1, 2), [ex1, ez1] = P2(gate + 1, 1 + L);
      const bb = box(ex0, yy - 1, ez0, ex1, yy + 7, ez1);
      plan.op(bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1, c => c.cols(bb.x0, bb.z0, bb.x1, bb.z1, (x, z) => {
        const out = ((axZ ? x : z) - line) * sgn, along = axZ ? z : x;
        if (broken && out > L * 0.4 && out < L * 0.8) return;
        c.set(x, yy, z, (out - 2) % 4 === 3 ? P.log(x, yy, z) : P.plank(x, yy, z));
        c.set(x, yy - 1, z, Math.abs(along - gate) === 1 && (out % 3 === 0) ? P.W.log : -1);
        c.box(x, yy + 1, z, x, yy + 4, z, 0);
        if (Math.abs(along - gate) === 1 && out === L) c.set(x, yy + 1, z, P.W.fence);
      }));
      // chains from the gatehouse face down to the bridge end
      for (const s of [-1, 1]) {
        const pts = []; for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([Math.round(2 + (L - 2) * t), Math.round(yy + 7 - 6 * t)]); }
        const [cx0, cz0] = P2(gate + s, 2), [cx1, cz1] = P2(gate + s, L);
        plan.op(Math.min(cx0, cx1), yy, Math.min(cz0, cz1), Math.max(cx0, cx1), yy + 7, Math.max(cz0, cz1), c => {
          if (broken) return;
          let last = null;
          for (const [o, q] of pts) { const [x, z] = P2(gate + s, o); if (last) for (let qq = Math.min(last, q); qq <= Math.max(last, q); qq++) c.soft(x, qq, z, P.chain); c.soft(x, q, z, P.chain); last = q; }
        });
      }
    }
    // approach path from the gate outward following the land
    if (outerMost) {
      const L = (moat ? moat.d + moat.w + 1 : 0) + rng.int(10, 18);
      const [ax0, az0] = P2(gate - 1, 2 + (moat ? moat.d + moat.w : 0)), [ax1, az1] = P2(gate + 1, L);
      const ab = box(ax0, yy - 20, az0, ax1, yy + 6, az1);
      plan.op(ab.x0, ab.y0, ab.z0, ab.x1, ab.y1, ab.z1, c => c.cols(ab.x0, ab.z0, ab.x1, ab.z1, (x, z) => {
        const out = ((axZ ? x : z) - line) * sgn, g = c.ground(x, z), t = Math.min(1, (out - 2) / Math.max(1, L - 2)), want = Math.round(yy + (g - yy) * t);
        for (let q = g + 1; q < want; q++) c.set(x, q, z, B.dirt);
        for (let q = want + 1; q <= Math.max(g, want) + 4; q++) c.set(x, q, z, 0);
        c.set(x, want, z, H(x, 2, z, P.seed) < 0.3 ? B.gravel : living ? B.cobblestone : (H(x, 3, z, P.seed) < 0.5 ? B.trodden_path : B.gravel));
      }), 0);
    }
  };
  if (W2) gatehouse(W2, (gateDir < 2 ? cz : cx) + rng.int(-2, 2), true);
  gatehouse(W1, g1.gate, !W2);
  // ---- a winding approach up the mountain (slot path, or switchbacks down the steepest side) ----
  if (site.approach || dark) approach(plan, site, OUT, gateDir, P, living, rng.sub(66));
  // ---- keep ----
  const kRound = rng.chance(0.2);
  const backDir = gateDir ^ 1;
  const kGrow = { small: 0, medium: 1, large: 3, huge: 5 }[size];
  const kx = kRound ? 0 : rng.int(5, 8) + kGrow, kz = kRound ? 0 : rng.int(4, 7) + kGrow, kr = kRound ? rng.int(6, 8) + kGrow : 0;
  const kHalfX = kRound ? kr : kx, kHalfZ = kRound ? kr : kz;
  const [bdx, bdz] = DIRS[backDir];
  const centre = rng.chance(0.3);
  let kcx = centre ? cx : cx + bdx * (ix - kHalfX - 5), kcz = centre ? cz : cz + bdz * (iz - kHalfZ - 5);
  kcx += bdx ? 0 : rng.int(-3, 3); kcz += bdz ? 0 : rng.int(-3, 3);
  const kf = { small: rng.int(3, 4), medium: rng.int(3, 5), large: rng.int(5, 7), huge: rng.int(8, 12) }[size] + (dark ? 1 : 0), kfh = rng.pick([5, 6]), kTop = y + kf * kfh;
  const kb = box(kcx - kHalfX - 1, y, kcz - kHalfZ - 1, kcx + kHalfX + 1, kTop + 10, kcz + kHalfZ + 1);
  occ.add(box(kb.x0 - 2, y, kb.z0 - 2, kb.x1 + 2, kb.y1, kb.z1 + 2), 'keep');
  plan.piece(kb, 'keep');
  if (kRound) {
    tower(plan, { cx: kcx, cz: kcz, y, h: kf * kfh, r: kr, shape: 'round', roof: towerRoof === 'flat' ? 'flat' : 'cone', P, D, floorH: kfh, machi: true, door: [gateDir], stairs: true, banner: P.banner(true), R: P.R, windows: true, thick: 2, seed: P.seed + 3, roofLoss: living ? 0 : (F.roofLoss || 0.4) * sev, roofH: Math.round(kr * 1.4) });
    for (let f = 0; f < kf; f++) furnish(plan, P, rng.sub(60 + f), { x0: kcx - kr + 3, z0: kcz - 2, x1: kcx - 2, z1: kcz + 2, y: y + f * kfh, h: kfh - 1, doors: [[kcx - 1, kcz]] }, ['store', 'great_hall', 'throne', 'bedroom'][f] || 'library', story);
  } else keep(plan, { cx: kcx, cz: kcz, hx: kx, hz: kz, y, nf: kf, fh: kfh, P, D, story, rng: rng.sub(70), doorDir: gateDir, roofK: towerRoof, group });
  // ---- bailey buildings against the inner faces of the curtain ----
  const roles = rng.shuffle(['kitchen', 'barracks', 'armoury', 'stable', 'chapel', 'smithy', 'store', 'hall'].filter(() => rng.chance(0.85)));
  const slots = [];
  for (const [Wd, isOuter] of [[W1, false]].concat(W2 ? [[W2, true]] : [])) {
    for (let d = 0; d < 4; d++) {
      const [dx, dz] = DIRS[d], alongX = d >= 2;
      const line = d === 0 ? Wd.x1 : d === 1 ? Wd.x0 : d === 2 ? Wd.z1 : Wd.z0;
      const a0 = (alongX ? Wd.x0 : Wd.z0) + 6, a1 = (alongX ? Wd.x1 : Wd.z1) - 6;
      let a = a0 + rng.int(0, 3);
      while (a < a1 - 5) {
        const len = rng.int(7, 12), dep = isOuter ? rng.int(5, Math.max(5, Math.min(8, (outer[d] ?? 8) - 2))) : rng.int(5, 8);
        const e = Math.min(a + len - 1, a1);
        const inner = line - (dx + dz) * 2, far = inner - (dx + dz) * (dep - 1);
        const bb = alongX ? box(a, Wd.y, Math.min(inner, far), e, Wd.y + 14, Math.max(inner, far)) : box(Math.min(inner, far), Wd.y, a, Math.max(inner, far), Wd.y + 14, e);
        if (e - a >= 5 && (!isOuter || true)) slots.push({ bb, d, isOuter, y: Wd.y });
        a = e + rng.int(2, 5);
      }
    }
  }
  rng.shuffle(slots);
  let ri = 0;
  for (const sl of slots) {
    if (ri >= roles.length) break;
    if (!occ.test(sl.bb, 1)) continue;
    // a W2 slot must not sit inside W1
    if (sl.isOuter && !(sl.bb.x1 < W1.x0 - 2 || sl.bb.x0 > W1.x1 + 2 || sl.bb.z1 < W1.z0 - 2 || sl.bb.z0 > W1.z1 + 2)) continue;
    const role = roles[ri++] || rng.pick(['store', 'barracks', 'stable']);
    occ.add(sl.bb, 'building');
    const spec = houseSpec(rng.sub(200 + ri), role === 'hall' || role === 'chapel' ? 'longhouse' : role === 'smithy' ? 'smithy' : role === 'stable' ? 'barn' : 'farmhouse', P, story);
    const roomT = { kitchen: [['kitchen', 'store']], barracks: [['barracks'], ['barracks']], armoury: [['armoury', 'store']], stable: [['stable', 'store']], chapel: [['chapel']], smithy: [['smithy']], store: [['store', 'store']], hall: [['great_hall']] }[role];
    const s = Object.assign(spec, { x0: sl.bb.x0, z0: sl.bb.z0, x1: sl.bb.x1, z1: sl.bb.z1, y: sl.y, door: sl.d ^ 1, P, D, story, rng: rng.sub(300 + ri), seed: P.seed + ri * 97, rooms: roomT, role, style: rng.pick(['stone', 'stone', 'mixed', spec.style]), roof: group === 'desert' ? 'flat' : rng.pick(['gable', 'steep', 'hip', 'gable']), margin: 0, ground: surf, porch: 0, chimney: role === 'kitchen' || role === 'smithy' || role === 'hall' ? 1 : 0 });
    if (role === 'chapel') { s.winEvery = 2; s.fh = 6; s.P = Object.assign({}, P, { glass: B.red_stained_glass ?? P.glass }); }
    s.axisX = sl.d >= 2;
    // the wing on the breached side came down in the siege: a collapse hole and no roof
    if (breach && sl.d === breach.side) { D.hole((sl.bb.x0 + sl.bb.x1) >> 1, sl.y + 4, (sl.bb.z0 + sl.bb.z1) >> 1, 4 + sev * 2); s.story = Object.assign({}, story, { flags: Object.assign({}, F, { roofLoss: 1 }), severity: 1, age: 'ruined' }); }
    s.floors = role === 'barracks' ? 2 : 1;
    s.jetty = false;
    if (s.floors === 1) s.rooms = [s.rooms[0]];
    house(plan, s);
  }
  // ---- courtyard: well, paths, plague graves, overgrowth ----
  const wellX = (kcx + cx) >> 1 + 0, wellZ = (kcz + cz) >> 1;
  {
    let wx = cx - bdx * 4 + (bdx ? 0 : rng.int(-5, 5)), wz = cz - bdz * 4 + (bdz ? 0 : rng.int(-5, 5));
    const wb = box(wx - 2, y, wz - 2, wx + 2, y + 4, wz + 2);
    if (occ.test(wb)) { occ.add(wb, 'well'); well(plan, wx, wz, y, P, story); }
    void wellX; void wellZ;
  }
  // path from inner gate to keep door
  {
    const [gx, gz] = gateDir === 0 ? [W1.x1 - 2, g1.gate] : gateDir === 1 ? [W1.x0 + 2, g1.gate] : gateDir === 2 ? [g1.gate, W1.z1 - 2] : [g1.gate, W1.z0 + 2];
    const [tx, tz] = [kcx - DIRS[backDir][0] * (kHalfX + 2), kcz - DIRS[backDir][1] * (kHalfZ + 2)];
    path(plan, gx, gz, tx, tz, y, P, living, 1);
  }
  if (F.graves && !living) graves(plan, rng.sub(90), W2 || W1, y2, occ, P);
  if (!living && (F.overgrow || P.age.vines > 0)) {
    for (let k = 0; k < 40; k++) {
      const side = rng.int(0, 3), Wd = rng.chance(0.5) && W2 ? W2 : W1, [dx, dz] = DIRS[side];
      const x = dx ? (dx > 0 ? Wd.x1 + 2 : Wd.x0 - 2) : rng.int(Wd.x0 + 4, Wd.x1 - 4), z = dz ? (dz > 0 ? Wd.z1 + 2 : Wd.z0 - 2) : rng.int(Wd.z0 + 4, Wd.z1 - 4);
      vines(plan, x, Wd.y + Wd.h - rng.int(0, 2), z, rng.int(2, Wd.h - 1));
    }
  }
  // the besiegers' camp is still out there, facing the breach; scaling ladders against the walls
  if (!living && F.siegeCamp) {
    const sd = breach ? breach.side : story.side, [sx, sz] = DIRS[sd], d = Math.min(site.r + 22, 76);
    siegeCampInto(plan, cx + sx * d, cz + sz * d, Math.atan2(-sz, -sx), rng.int(12, 18), P, rng.sub(95));
    site.r += 40;
  }
  if (!living && (F.ladders || F.breach)) for (let k = 0; k < rng.int(1, 4); k++) {
    const sd = rng.int(0, 3), [lx, lz] = DIRS[sd], Wd = W2 || W1, a = rng.range(0.2, 0.8);
    const x = lx ? (lx > 0 ? Wd.x1 + 2 : Wd.x0 - 2) : Math.round(Wd.x0 + (Wd.x1 - Wd.x0) * a), z = lz ? (lz > 0 ? Wd.z1 + 2 : Wd.z0 - 2) : Math.round(Wd.z0 + (Wd.z1 - Wd.z0) * a);
    const top = Wd.y + Wd.h - rng.int(0, 3);
    plan.op(x, Wd.y - 20, z, x, top, z, c => { for (let q = c.ground(x, z) + 1; q <= top; q++) c.soft(x, q, z, B.ladder); }, 2);
  }
  // rebuilding: scaffolds of poles and planks against stretches of the curtain, new timber on old stone
  if (story.rebuilding) for (let k = 0; k < (size === 'huge' ? 6 : 3); k++) {
    const sd = rng.int(0, 3), Wd = rng.chance(0.5) && W2 ? W2 : W1, [dx, dz] = DIRS[sd], a = rng.range(0.2, 0.8);
    const x = dx ? (dx > 0 ? Wd.x1 + 3 : Wd.x0 - 3) : Math.round(Wd.x0 + (Wd.x1 - Wd.x0) * a), z = dz ? (dz > 0 ? Wd.z1 + 3 : Wd.z0 - 3) : Math.round(Wd.z0 + (Wd.z1 - Wd.z0) * a);
    const L = rng.int(4, 8), alongX = !!dz;
    plan.op(x - L, Wd.y - 20, z - L, x + L, Wd.y + Wd.h + 3, z + L, c => {
      for (let t = -L; t <= L; t++) { const px = alongX ? x + t : x, pz = alongX ? z : z + t, g = c.ground(px, pz);
        for (let q = g + 1; q <= Wd.y + Wd.h; q++) { if (t % 3 === 0) c.soft(px, q, pz, P.W.fence); else if ((q - Wd.y) % 4 === 0) c.soft(px, q, pz, P.W.slab); } }
    }, 2);
  }
  // dungeon cells under the keep
  const cl = cells(plan, kcx, kcz, y - 7, kHalfX, kHalfZ, P, D, story, rng.sub(80), gateDir);
  // below the cells: the old dungeon levels; from the cells a sally port runs out under the walls
  {
    const lv = complex(plan, kcx, kcz, cl.y - 12, P, story, rng.sub(81), { role: rng.pick(['cells', 'vault', 'catacomb']), levels: rng.int(1, 2), w: rng.int(26, 38), d: rng.int(22, 32) });
    connectDown(plan, cl.ex, cl.ez, cl.y - 1, lv, P, rng, 'castle_dungeon', [cl.sx, y + 1, cl.sz]);
    // the way down stays open whatever the keep built over it: a ladder through the floor, headroom above
    plan.op(cl.sx, y - 1, cl.sz, cl.sx, y + 2, cl.sz, c => { c.set(cl.sx, y, cl.sz, B.ladder); c.set(cl.sx, y - 1, cl.sz, B.ladder); c.set(cl.sx, y + 1, cl.sz, 0); c.set(cl.sx, y + 2, cl.sz, 0); }, 3);
    const cellsAlongX = kHalfX >= kHalfZ; let best = 0, low = 1e9; for (let d = 0; d < 4; d++) { if (d === gateDir || (d < 2) === cellsAlongX) continue; const [dx, dz] = DIRS[d], g = T.ground(kcx + dx * (site.r + 10), kcz + dz * (site.r + 10)); if (g < low) { low = g; best = d; } }
    sallyPort(plan, kcx, kcz, cl.y, best, P, story, rng.sub(82), 92 - Math.max(Math.abs(kcx - cx), Math.abs(kcz - cz)));
    plan.under[plan.under.length - 1].entry = [cl.sx, y + 1, cl.sz];
  }
  // lore: one stone, sometimes
  if (rng.chance(0.5)) { const lx = kcx - DIRS[backDir][0] * (kHalfX + 3) + 2, lz = kcz - DIRS[backDir][1] * (kHalfZ + 3) + 2; plan.put(lx, y + 1, lz, B.lore_tablet); plan.mark(lx, y + 1, lz, { t: 'lore', kind: 'castle' }); }
  // a living castle: guards spawn hook
  if (living) plan.mark(cx, y + 1, cz, { t: 'spawn', mob: 'guard', n: rng.int(3, 7) });
  plan.occ = occ; plan.gateDir = gateDir;
  // the estate round a landmark castle (estate.js): its village, mill, chapel, fields, towers, paths
  if (site.estate) {
    let half = 0; for (const o of occ.list) if (o.y1 > y - 3) half = Math.max(half, o.x1 - cx, cx - o.x0, o.z1 - cz, cz - o.z0);
    buildEstate(plan, site, T, seed, { P, story, gateDir, castleR: Math.round(half * 1.15) + 4, half: half + 2 });
  }
  // the life round the walls (settlement.js): farms with animals, stables and wagons, workshops, a market, a mine, a park with
  // statues, lamps, lanes and bridges, an enclosure by class; evil where the dark holds it. Inside the site's footprint; round an
  // estate it keeps off the estate's village and places.
  {
    const E = plan.estate, L = E?.layout;
    const blocked = (x, z, r) => {
      if (E && E.places.some(p => Math.hypot(p.x - x, p.z - z) < r + 10)) return true;
      if (L) { const { x0, z0, N, mask } = L.grid; for (let b2 = -r; b2 <= r; b2 += 2) for (let a = -r; a <= r; a += 2) { const i = x + a - x0, j = z + b2 - z0; if (i >= 0 && j >= 0 && i < N && j < N && mask[j * N + i] !== 0 && mask[j * N + i] !== 8) return true; } }
      return false;
    };
    const outer = E ? E.r - 2 : (site.foot ?? site.r + 26) - 4, inner = site.r + 2;
    if (outer - inner >= 10) {
      const [gdx, gdz] = DIRS[gateDir];
      try { settleAround(plan, site, T, seed, { P, story, cls: 'castle', inner, outer, living: !!living, gateDir, gate: [cx + gdx * (inner + 2), cz + gdz * (inner + 2)], blocked: E ? blocked : null, occ, evil: dark || site.state === 'occupied', surf, budget: E ? 0.8 : 1 }); } catch (e) { plan.settlementError = String(e && e.message || e); }
    }
  }
  return plan;
}

// rectangular keep: buttressed walls with string courses, bartizans, machicolated parapet, hip roof,
// external stair to a first-floor door, great hall with fireplace and banners, throne room, solar/library
export function keep(plan, k) {
  const { cx, cz, hx, hz, y, nf, fh, P, D, story, rng } = k, living = story.living, sev = story.severity;
  const x0 = cx - hx, x1 = cx + hx, z0 = cz - hz, z1 = cz + hz, top = y + nf * fh;
  const [ddx, ddz] = DIRS[k.doorDir], door1 = { x: ddx ? (ddx > 0 ? x1 : x0) : cx + rng.int(-2, 2), z: ddz ? (ddz > 0 ? z1 : z0) : cz + rng.int(-2, 2) };
  const bEvery = rng.pick([3, 4, 4, 5]);
  const fireSide = rng.int(0, 3) === k.doorDir ? (k.doorDir ^ 1) : rng.int(0, 3);
  const flue = fireSide === k.doorDir ? null : (() => { const [fx, fz] = DIRS[fireSide]; return { x: fx ? (fx > 0 ? x1 - 1 : x0 + 1) : cx, z: fz ? (fz > 0 ? z1 - 1 : z0 + 1) : cz }; })();
  const roofLoss = living ? 0 : (story.flags.roofLoss || 0.4) * sev;
  // walls + floors + windows + buttresses
  plan.op(x0 - 1, y - 1, z0 - 1, x1 + 1, top + 2, z1 + 1, c => c.cols(x0 - 1, z0 - 1, x1 + 1, z1 + 1, (x, z) => {
    const ex = x === x0 || x === x1, ez = z === z0 || z === z1, out = x < x0 || x > x1 || z < z0 || z > z1;
    const along = (ex && !ez) ? z - z0 : x - x0;
    if (out) {
      // pilaster buttresses and corner clasping buttresses, battered base
      const ox = x < x0 || x > x1, oz = z < z0 || z > z1;
      if (ox && oz) return;
      const a = ox ? z - z0 : x - x0, isB = a % bEvery === 0;
      for (let q = y - 1; q <= y + 1; q++) c.set(x, q, z, q === y + 1 ? P.S.slab : P.rough(x, q, z));
      if (isB) {
        const bt = top - 2;
        for (let q = y + 1; q <= bt; q++) if (D.keep(x, q, z, top, y)) c.set(x, q, z, P.stone(x, q, z));
        if (D.keep(x, bt + 1, z, top, y)) c.set(x, bt + 1, z, P.S.stair + (ox ? (x < x0 ? 0 : 1) : (z < z0 ? 2 : 3)));
      }
      return;
    }
    for (let f = 0; f < nf; f++) {
      const fy = y + f * fh;
      const interiorFloor = !ex && !ez;
      c.set(x, fy, z, interiorFloor ? (f === 0 ? P.trim(x, fy, z) : (D.on && !D.keep(x, fy, z, 1e9) && sev > 0.6 ? 0 : P.plank(x, fy, z))) : P.trim(x, fy, z));
      for (let q = fy + 1; q < fy + fh; q++) {
        if (interiorFloor) { c.set(x, q, z, 0); continue; }
        let b = P.stone(x, q, z);
        const corner = ex && ez;
        const win = !corner && along % bEvery === (bEvery >> 1) && along > 1;
        if (win && f === 0 && q === fy + 2) b = 0;                                  // arrow slits below
        if (win && f > 0 && q >= fy + 2 && q <= fy + 3) b = living || H(x, q, z, P.seed) > 0.5 ? P.glass : 0;
        if (win && f > 0 && q === fy + 4 && fh >= 6) b = P.S.stair + (ex ? 2 : 0);   // arched head
        if (f === 1 && x === door1.x && z === door1.z && q <= fy + 2) b = living ? 90 + (ddx ? 1 : 0) * 4 + (q - fy - 1) : 0;
        if (f === 0 && x === door1.x && z === door1.z && q <= fy + 2 && rng.chance(0)) b = 0;
        if (!D.keep(x, q, z, top, y)) b = 0;
        c.set(x, q, z, b);
      }
    }
    // roof deck
    c.set(x, top, z, P.trim(x, top, z));
  }));
  // external stair up to the first-floor door, along the gate face
  {
    const n = fh, along = ddx ? 2 : 0;
    const sdir = rng.chance(0.5) ? 1 : -1;
    const sb = [];
    for (let s = 1; s <= n; s++) {
      const ax = ddx ? door1.x + ddx : door1.x - sdir * (n - s + 1), az = ddx ? door1.z - sdir * (n - s + 1) : door1.z + ddz;
      sb.push([ax, az, y + s, ddx ? (sdir > 0 ? 2 : 3) : (sdir > 0 ? 0 : 1)]);
    }
    void along;
    const lx = ddx ? door1.x + ddx : door1.x, lz = ddz ? door1.z + ddz : door1.z;
    plan.op(Math.min(...sb.map(s => s[0]), lx) - 1, y, Math.min(...sb.map(s => s[1]), lz) - 1, Math.max(...sb.map(s => s[0]), lx) + 1, y + n + 3, Math.max(...sb.map(s => s[1]), lz) + 1, c => {
      for (const [x, z, q, d] of sb) { for (let yy = y + 1; yy < q; yy++) c.set(x, yy, z, P.rough(x, yy, z)); c.set(x, q, z, P.S.stair + d); c.set(x, q + 1, z, 0); c.set(x, q + 2, z, 0); }
      for (let yy = y + 1; yy < y + n; yy++) c.set(lx, yy, lz, P.rough(lx, yy, lz));
      c.set(lx, y + n, lz, P.trim(lx, y + n, lz)); c.set(lx, y + n + 1, lz, 0); c.set(lx, y + n + 2, lz, 0);
      if (living) { c.set(lx + (ddx ? 0 : -1), y + n + 1, lz + (ddz ? 0 : -1), P.W.fence); c.set(lx + (ddx ? 0 : -1), y + n + 2, lz + (ddz ? 0 : -1), P.lantern); }
    });
  }
  // internal stair flights between floors (alternating ends)
  for (let f = 0; f < nf; f++) {
    const fy = y + f * fh, alongX = hx >= hz, dir = (f & 1) ? 1 : 0;
    const sx0 = alongX ? (dir === 0 ? x0 + 2 : x1 - 2) : x1 - 1, sz0 = alongX ? z1 - 1 : (dir === 0 ? z0 + 2 : z1 - 2);
    plan.op(Math.min(sx0, sx0 + (alongX ? (dir ? -fh : fh) : 0)), fy, Math.min(sz0, sz0 + (alongX ? 0 : (dir ? -fh : fh))), Math.max(sx0, sx0 + (alongX ? (dir ? -fh : fh) : 0)), fy + fh + 2, Math.max(sz0, sz0 + (alongX ? 0 : (dir ? -fh : fh))), c => {
      for (let s = 0; s < fh; s++) {
        const x = alongX ? sx0 + (dir ? -s : s) : sx0, z = alongX ? sz0 : sz0 + (dir ? -s : s);
        const st = (alongX ? (dir ? 1 : 0) : (dir ? 3 : 2));
        if (!D.on || D.keep(x, fy + s + 1, z, 1e9) || sev < 0.6) c.set(x, fy + s + 1, z, P.S.stair + st);
        for (let q = fy + s + 2; q <= fy + fh + (s > fh - 3 ? 2 : 0); q++) if (q === fy + fh || q > fy + s + 1) { if (q >= fy + fh && s < fh - 3) continue; c.set(x, q, z, 0); }
        if (s >= fh - 3) c.set(x, fy + fh, z, 0);
      }
    });
  }
  // fireplace and flue through every floor above the hall
  if (flue) {
    const [fx, fz] = DIRS[fireSide];
    const hall = y + fh;   // great hall on the first floor
    plan.op(flue.x - 1, y, flue.z - 1, flue.x + 1, top + 4, flue.z + 1, c => {
      const px = fx ? 0 : 1, pz = fz ? 0 : 1;
      for (let q = hall + 1; q <= top + 3; q++) for (const o of [-1, 0, 1]) {
        const x = flue.x + px * o, z = flue.z + pz * o;
        if (q > top && o !== 0) continue;
        let b = P.trim(x, q, z);
        if (q <= hall + 2 && o === 0) b = q === hall + 1 ? B.campfire ?? B.torch : 0;
        if (q === hall + 3 && o === 0) b = P.S.slab === B.stone_slab ? P.trim(x, q, z) : P.trim(x, q, z);
        if (q > hall + fh - 1 && q < top && o !== 0) b = P.stone(x, q, z);
        if (!D.keep(x, q, z, top + 3, y)) b = 0;
        c.set(x, q, z, b);
      }
    });
  }
  // rooms per floor
  const types = [['store', 'armoury'], ['great_hall'], [rng.pick(['throne', 'throne', 'chapel'])], [rng.pick(['library', 'bedroom']), 'bedroom']];
  for (let f = 0; f < nf; f++) {
    const fy = y + f * fh, t = types[Math.min(f, 3)];
    const doors = [[door1.x - ddx, door1.z - ddz]];
    const alongX = hx >= hz;
    doors.push(alongX ? [(f & 1) ? x1 - 2 : x0 + 2, z1 - 1] : [x1 - 1, (f & 1) ? z1 - 2 : z0 + 2]);
    if (f > 0) doors.push(alongX ? [((f - 1) & 1) ? x1 - 2 - fh : x0 + 2 + fh, z1 - 1] : [x1 - 1, ((f - 1) & 1) ? z1 - 2 - fh : z0 + 2 + fh]);
    if (flue) doors.push([flue.x, flue.z]);
    if (t.length > 1) {
      const mid = alongX ? cx : cz;
      plan.op(alongX ? mid : x0 + 1, fy + 1, alongX ? z0 + 1 : mid, alongX ? mid : x1 - 1, fy + fh - 1, alongX ? z1 - 1 : mid, c => c.box(alongX ? mid : x0 + 1, fy + 1, alongX ? z0 + 1 : mid, alongX ? mid : x1 - 1, fy + fh - 1, alongX ? z1 - 1 : mid, (x, q, z) => ((alongX ? z : x) === (alongX ? cz : cx) && q <= fy + 2) || (alongX ? z === z1 - 1 : x === x1 - 1) ? 0 : D.keep(x, q, z, top, y) ? P.stone(x, q, z) : 0));
      furnish(plan, P, rng.sub(f * 2), { x0: x0 + 1, z0: z0 + 1, x1: alongX ? mid - 1 : x1 - 1, z1: alongX ? z1 - 1 : mid - 1, y: fy, h: fh - 1, doors, axisX: alongX }, t[0], story);
      furnish(plan, P, rng.sub(f * 2 + 1), { x0: alongX ? mid + 1 : x0 + 1, z0: alongX ? z0 + 1 : mid + 1, x1: x1 - 1, z1: z1 - 1, y: fy, h: fh - 1, doors, axisX: alongX }, t[1], story);
    } else furnish(plan, P, rng.sub(f * 2), { x0: x0 + 1, z0: z0 + 1, x1: x1 - 1, z1: z1 - 1, y: fy, h: fh - 1, doors, axisX: alongX }, t[0], story);
    // banners on the inner walls of the hall
    if (f === 1) plan.op(x0 + 1, fy + 2, z0 + 1, x1 - 1, fy + 4, z1 - 1, c => {
      for (let x = x0 + 2; x <= x1 - 2; x += bEvery) for (const z of [z0 + 1, z1 - 1]) if (living || H(x, fy, z, P.seed) < 0.5) { c.soft(x, fy + 3, z, P.banner(true)); c.soft(x, fy + 4, z, P.banner(true)); }
    });
  }
  // top: machicolated parapet, bartizans on the corners, hip roof inside
  plan.op(x0 - 1, top - 1, z0 - 1, x1 + 1, top + 2, z1 + 1, c => c.cols(x0 - 1, z0 - 1, x1 + 1, z1 + 1, (x, z) => {
    const e = x === x0 - 1 || x === x1 + 1 || z === z0 - 1 || z === z1 + 1;
    if (!e) return;
    const keep = q => D.keep(x, q, z, top + 2, y);
    if (((x + z) & 1) === 0 && keep(top - 1)) c.set(x, top - 1, z, P.S.wall);
    if (keep(top)) c.set(x, top, z, P.trim(x, top, z));
    if (keep(top + 1)) c.set(x, top + 1, z, P.stone(x, top + 1, z));
    if ((((x + z) >> 1) & 1) === 0 && keep(top + 2)) c.set(x, top + 2, z, P.stone(x, top + 2, z));
  }));
  for (const [bx, bz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    plan.op(bx - 2, top - 3, bz - 2, bx + 2, top - 1, bz + 2, c => { for (let q = top - 3; q <= top - 1; q++) for (const [a, b2] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (q > top - 3 || (a === 0 && b2 === 0)) if (D.keep(bx + a, q, bz + b2, top, y)) c.set(bx + a, q, bz + b2, P.trim(bx + a, q, bz + b2)); });
    tower(plan, { cx: bx, cz: bz, y: top, h: rng.int(4, 6), r: 2, shape: 'round', roof: k.roofK === 'flat' ? 'flat' : 'cone', P, D, stairs: false, batter: false, footing: false, door: [bx === x0 ? 0 : 1], slits: true, R: P.R, banner: P.banner(true), seed: P.seed + bx + bz, roofLoss: roofLoss, roofH: 5 });
  }
  if (k.roofK !== 'flat') roof(plan, rng.chance(0.6) ? 'hip' : 'steep', x0 + 1, z0 + 1, x1 - 1, z1 - 1, top + 1, hx >= hz, P.R, (x, q, z) => P.stone(x, q, z), D, { over: 0, loss: roofLoss, seed: P.seed + 5 });
  // banners down the gate face under the parapet
  plan.op(x0 - 2, top - 6, z0 - 2, x1 + 2, top - 2, z1 + 2, c => {
    for (let a = -1; a <= 1; a += 2) {
      const x = ddx ? (ddx > 0 ? x1 + 1 : x0 - 1) : cx + a * (bEvery >> 1) * 2, z = ddz ? (ddz > 0 ? z1 + 1 : z0 - 1) : cz + a * (bEvery >> 1) * 2;
      if (!living && H(x, 1, z, P.seed) < 0.5) continue;
      for (let q = top - 5; q <= top - 3; q++) c.soft(x, q, z, P.banner(ddz !== 0));
    }
  });
  plan.mark(cx, y + fh + 1, cz, { t: 'room', room: 'great_hall' });
  // the last stand: barrels and planks heaped against the hall door from inside, and those who held it
  if (!living && (story.flags.breach || story.flags.siegeCamp || story.flags.boarded)) {
    const ix = door1.x - ddx, iz = door1.z - ddz, hy = y + fh + 1, px = ddx ? 0 : 1, pz = ddz ? 0 : 1;
    plan.op(ix - 2, hy, iz - 2, ix + 2, hy + 2, iz + 2, c => {
      for (const o of [-1, 0, 1]) { c.set(ix + px * o, hy, iz + pz * o, o ? B.barrel : P.W.planks); if (!o || H(ix, o, iz, P.seed) < 0.5) c.set(ix + px * o, hy + 1, iz + pz * o, o ? P.W.planks : B.barrel); }
      c.soft(ix - ddx, hy, iz - ddz, B.bone_pile ?? 0); c.soft(ix - ddx + px, hy, iz - ddz + pz, B.weapon_rack ?? 0);
    }, 2);
    plan.scenes = (plan.scenes || []).concat('last_stand');
  }
}

// cells under the keep: a vaulted passage, barred cells both sides, a stair up into the keep store
function cells(plan, cx, cz, y, hx, hz, P, D, story, rng, gateDir) {
  const alongX = hx >= hz, L = Math.max(4, (alongX ? hx : hz) - 1), sev = story.severity;
  const x0 = alongX ? cx - L : cx - 1, x1 = alongX ? cx + L : cx + 1, z0 = alongX ? cz - 1 : cz - L, z1 = alongX ? cz + 1 : cz + L;
  const cw = 3;
  plan.op(x0 - 4, y - 1, z0 - 4, x1 + 4, y + 5, z1 + 4, c => c.cols(x0 - 4, z0 - 4, x1 + 4, z1 + 4, (x, z) => {
    const a = alongX ? x - cx : z - cz, o = alongX ? z - cz : x - cx;
    if (Math.abs(a) > L + 1 || Math.abs(o) > 5) return;
    for (let q = y - 1; q <= y + 4; q++) {
      let b;
      const wall = Math.abs(a) === L + 1 || Math.abs(o) === 5 || q === y - 1 || q === y + 4;
      if (wall) b = q === y - 1 ? P.rough(x, q, z) : P.stone(x, q, z);
      else if (Math.abs(o) <= 1) b = 0;                                 // passage
      else if (Math.abs(o) === 2) b = (((a + L) % (cw + 1)) === 0) ? P.stone(x, q, z) : (q <= y + 2 ? (H(x, q, z, P.seed + 61) < 0.1 * sev ? 0 : P.bars) : P.stone(x, q, z));
      else b = (((a + L) % (cw + 1)) === 0) ? P.stone(x, q, z) : 0;   // cell interiors, dividing walls
      if (q === y && b === 0 && Math.abs(o) >= 3 && H(x, q, z, P.seed + 62) < 0.2) b = B.straw_bale ?? 0;
      c.set(x, q, z, b);
    }
  }));
  // contents of cells: bones, chains
  plan.op(x0 - 4, y, z0 - 4, x1 + 4, y + 3, z1 + 4, c => {
    for (let a = -L; a <= L; a++) for (const o of [-4, 4]) {
      const x = alongX ? cx + a : cx + o, z = alongX ? cz + o : cz + a;
      if (((a + L) % (cw + 1)) === 0) continue;
      const h = H(x, 1, z, P.seed + 63);
      if (h < 0.3 + sev * 0.4) c.set(x, y, z, B.bone_pile ?? B.ancient_bone_block);
      else if (h < 0.75) c.set(x, y + 3, z, P.chain);
    }
    c.set(cx, y + 3, cz, P.lantern);
  });
  // stair up to the keep's ground floor
  const [sx, sz] = alongX ? [cx + L, cz] : [cx, cz + L];
  plan.op(sx - 1, y, sz - 1, sx + 1, y + 8, sz + 1, c => { for (let q = y; q <= y + 7; q++) { c.set(sx, q, sz, B.ladder); if (q > y + 3) c.set(sx, q, sz, B.ladder); } c.set(sx, y + 7, sz, 0); });
  if (rng.chance(0.6)) { const tx = alongX ? cx - L : cx - 4, tz = alongX ? cz - 4 : cz - L; const cb = chestFor(story, rng.f()); plan.put(tx, y, tz, cb); plan.mark(tx, y, tz, { t: 'chest', table: 'cell', kind: 'castle', rotten: cb !== B.chest }); }
  plan.piece(box(x0 - 4, y - 1, z0 - 4, x1 + 4, y + 4, z1 + 4), 'cells');
  void gateDir;
  // ends of the passage: a (the far end, for the sally port), e (a cell-row corner for the stair down), s (ladder up)
  return { y, sx, sz, ax: alongX ? cx - L : cx, az: alongX ? cz : cz - L, ex: alongX ? cx - L : cx - 1, ez: alongX ? cz - 1 : cz - L };
}

export function well(plan, x, z, y, P, story) {
  // parametric: depth, a round or square kerb, and its head (a slab roof on posts, a winch beam, a pyramid cap or open)
  const h = H(x, 11, z, P.seed), deep = 4 + Math.floor(H(x, 12, z, P.seed) * 6), head = Math.floor(h * 4), round = H(x, 13, z, P.seed) < 0.4, postH = 2 + (H(x, 14, z, P.seed) < 0.5 ? 1 : 0);
  plan.op(x - 1, y - deep - 1, z - 1, x + 1, y + postH + 3, z + 1, c => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const rim = a || b, corner = a && b;
      for (let q = y - deep; q <= y; q++) c.set(x + a, q, z + b, rim ? P.rough(x + a, q, z + b) : q < y - 1 ? (story.living ? B.water : (story.flags.bones ? B.bone_pile ?? 0 : 0)) : 0);
      if (rim && !(round && corner)) c.set(x + a, y + 1, z + b, P.trim(x + a, y + 1, z + b));
    }
    c.set(x, y, z, story.living ? B.water : 0);
    if (head === 0) {   // slab roof on four posts
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let q = 1; q <= postH; q++) c.set(x + a, y + q + (round ? 0 : 1) - (round ? 0 : 1), z + b, P.W.fence);
      c.box(x - 1, y + postH + 1, z - 1, x + 1, y + postH + 1, z + 1, P.W.slab);
    } else if (head === 1) {   // a winch beam on two posts
      for (const a of [-1, 1]) for (let q = 2; q <= postH + 1; q++) c.set(x + a, y + q, z, P.W.fence);
      for (let a = -1; a <= 1; a++) c.set(x + a, y + postH + 2, z, P.W.log);
    } else if (head === 2) {   // a stone cap on corner pillars
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let q = 2; q <= postH + 1; q++) c.set(x + a, y + q, z + b, P.trim(x + a, y + q, z + b));
      c.box(x - 1, y + postH + 2, z - 1, x + 1, y + postH + 2, z + 1, P.S.slab); c.set(x, y + postH + 2, z, P.trim(x, y, z));
    }
    if (story.living && head !== 3) c.set(x, y + postH, z, P.chain);
  });
}
// a path between two points at ground level (follows the land); width 2
export function path(plan, x0, z0, x1, z1, y, P, living, L = 0) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0), 1);
  const pts = []; for (let k = 0; k <= n; k++) pts.push([Math.round(x0 + (x1 - x0) * k / n), Math.round(z0 + (z1 - z0) * k / n)]);
  plan.op(Math.min(x0, x1) - 1, (y ?? 0) - 60, Math.min(z0, z1) - 1, Math.max(x0, x1) + 1, (y ?? 300) + 60, Math.max(z0, z1) + 1, c => {
    for (const [x, z] of pts) for (const [a, b] of [[0, 0], [1, 0], [0, 1]]) {
      const px = x + a, pz = z + b;
      if (px < c.x0 || px > c.x1 || pz < c.z0 || pz > c.z1) continue;
      const g = y ?? c.ground(px, pz), top = c.get(px, g, pz);
      // a stream or a pond across the way: a plank bridge at the water line, rails on the sides
      const wl = c.T.water ? c.T.water(px, pz) : -1;
      if (y === null && wl > g) { c.set(px, wl, pz, P.W.planks); c.set(px, wl + 1, pz, (a || b) && H(px, 3, pz, P.seed) < (living ? 1 : 0.6) ? P.W.fence : 0); c.set(px, wl + 2, pz, 0); continue; }
      if (top === 0 || top === -1) continue;
      if (top === B.grass || top === B.dirt || top === B.sand || top === B.snowy_grass || top === B.leaf_litter || top === B.gravel || top === B.trodden_path || top === B.cobblestone || top === B.mossy_cobblestone) {
        const h = H(px, 9, pz, P.seed);
        c.set(px, g, pz, living ? (h < 0.6 ? B.cobblestone : B.gravel) : h < 0.35 ? B.gravel : h < 0.5 ? B.mossy_cobblestone : B.trodden_path);
      }
    }
  }, L);
}
function graves(plan, rng, Wd, y, occ, P) {
  const n = rng.int(5, 14), gx = rng.int(Wd.x0 + 5, Wd.x1 - 12), gz = rng.int(Wd.z0 + 5, Wd.z1 - 10);
  const bb = box(gx, y, gz, gx + 9, y + 3, gz + 7);
  if (!occ.test(bb)) return;
  occ.add(bb, 'graves');
  plan.op(gx, y, gz, gx + 9, y + 2, gz + 7, c => {
    for (let k = 0; k < n; k++) {
      const x = gx + (k % 5) * 2, z = gz + Math.floor(k / 5) * 3;
      c.set(x, y, z, B.dirt); c.set(x, y, z + 1, B.dirt);
      c.set(x, y + 1, z, H(x, 1, z, P.seed) < 0.6 ? P.S.wall : B.oak_fence);
    }
  });
}

// switchbacks from the outer gate down toward the valley floor: legs of 10-18 blocks turning across the
// slope, a ground-following lane with a few broken lantern posts and a waymark stone where it begins
function approach(plan, site, OUT, gateDir, P, living, rng) {
  const T = plan.T, [gx, gz] = DIRS[gateDir];
  let x = gateDir === 0 ? OUT.x1 + 8 : gateDir === 1 ? OUT.x0 - 8 : (OUT.x0 + OUT.x1) >> 1, z = gateDir === 2 ? OUT.z1 + 8 : gateDir === 3 ? OUT.z0 - 8 : (OUT.z0 + OUT.z1) >> 1;
  const pts = site.approach ? site.approach.slice() : [[x, z]];
  if (!site.approach) {
    // each leg heads away from the gate and swings to whichever side falls away faster (the lane takes
    // the easy line down the shoulder, turning back on itself like a mule track)
    let side = rng.chance(0.5) ? 1 : -1;
    for (let leg = 0; leg < 9; leg++) {
      const L = rng.int(10, 16);
      const cand = [side, -side].map(sd => { const dx = gx + (gz ? sd : 0) * 0.6, dz = gz + (gx ? sd : 0) * 0.6, nx = Math.round(x + dx * L * 0.75), nz = Math.round(z + dz * L * 0.75); return [T.ground(nx, nz), nx, nz, sd]; });
      cand.sort((a, b) => a[0] - b[0]);
      const pick = leg % 2 === 0 ? cand[0] : cand[1].slice(0, 1)[0] - cand[0][0] < 4 ? cand[1] : cand[0];
      x = pick[1]; z = pick[2]; pts.push([x, z]); side = -pick[3];
      if (leg >= 2 && T.ground(x, z) < site.y - 30) break;
    }
  }
  for (let k = 0; k + 1 < pts.length; k++) path(plan, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], null, P, living, 1);
  plan.op(Math.min(...pts.map(p => p[0])) - 2, -64, Math.min(...pts.map(p => p[1])) - 2, Math.max(...pts.map(p => p[0])) + 2, 400, Math.max(...pts.map(p => p[1])) + 2, c => {
    pts.forEach(([px, pz], k) => { if (k % 2) return; const lx = px + 2, g = c.ground(lx, pz); c.soft(lx, g + 1, pz, P.W.fence); if (living || H(lx, 1, pz, P.seed) < 0.5) c.soft(lx, g + 2, pz, living ? P.lantern : P.W.fence); });
    const [ex, ez] = pts[pts.length - 1], g = c.ground(ex + 2, ez + 2); c.soft(ex + 2, g + 1, ez + 2, P.S.main[1]); c.soft(ex + 2, g + 2, ez + 2, P.S.wall);
  }, 2);
  plan.approach = pts;
}
