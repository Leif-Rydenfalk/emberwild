// Parametric buildings: every building type (params.js TYPES) is a grammar over a typed parameter set
// (derive(): footprint, storeys, storey height, roof shape and covering, walls, jetty, chimneys, windows,
// door, porch, balcony, dormers, sign, awning, towers, yard features, interior richness, decay), built from
// a handful of massing rules (block, L, court, hall, nave, tower, windmill, open ground) and parts (yard
// features, details). No fixed blueprints: every size, count, colour and placement comes from the
// parameters, the seed, the plot and the land.
import { BY_NAME as B } from '../blocks.js';
import { H, DIRS } from './core.js';
import { house } from './houses.js';
import { tower, levelSite } from './arch.js';
import { makePalette, Decay } from './palette.js';
import { cellar } from './below.js';
import { TUNE } from './params.js';
import { SITE_RULES } from '../siterules.js';

const b = (n, f) => B[n] ?? (f !== undefined ? (typeof f === 'string' ? B[f] : f) : B.oak_planks);
const WOOL = c => B[c + '_wool'] ?? B.white_wool;
const STAIR_OUT = [1, 0, 3, 2];   // stair dir whose high side faces into the wall for an outward face d

// the building rect and door of a plot (layout2d) -> a built building; returns its record
// ctx: { P (the settlement's palette), biome, story (this building's), living, rng, seed, surf, y, T }
export function buildType(plan, plot, p, ctx) {
  const [x0, z0, x1, z1] = plot.b, door = plot.door, y = ctx.y, rng = ctx.rng, story = ctx.story, living = !!story.living;
  const HP = makePalette(rng.sub(1), ctx.biome, story, { stone: ctx.P.stoneK, wood: ctx.P.woodK, roof: p.roofMat === 'flat' && ctx.P.R.name !== 'flat' ? 'flat' : p.roofMat });
  const D = new Decay(HP, rng.sub(2), story);
  // copper details on the well-off: copper lamps (bulbs) by age, a storm rod on the ridge
  if (p.roofMat === 'copper' || p.wealth > 0.88) { const st = HP.R.name === 'copper' ? HP.R.stage : story.living ? 0 : 2, nm = ['copper_bulb', 'tarnished_copper_bulb', 'weathered_copper_bulb', 'verdigris_copper_bulb'][st]; if (B[nm] !== undefined) HP.lantern = B[(story.living ? 'waxed_' : '') + nm] ?? B[nm]; }
  const work = ctx.work !== undefined ? ctx.work : (p.work || []).map(n => B[n]).find(v => v !== undefined) ?? null;
  const rec = { x0, z0, x1, z1, y, floors: p.floors, fh: p.fh, door, role: p.role, type: p.type, params: p };
  const base = { P: HP, D, story, rng: rng.sub(3), seed: (ctx.seed + x0 * 31 + z0 * 17) | 0, ground: ctx.surf, role: p.type };
  const wear = Math.max(0, Math.min(1, TUNE.wearBase + (1 - (p.wealth ?? 0.5)) * TUNE.wearPoor + (living ? 0 : TUNE.wearRuin)));
  const g = { plan, p, HP, D, ctx, rng, y, living, x0, z0, x1, z1, door, work, base, wear };
  switch (p.mass) {
    case 'open': openGround(g); rec.floors = 0; rec.fh = 3; break;
    case 'tower': towerType(g); rec.floors = 1; rec.fh = p.fh; break;
    case 'windmill': windmill(g); rec.floors = 1; rec.fh = p.fh; break;
    case 'nave': nave(g); rec.floors = 1; break;
    case 'court': court(g); break;
    default: block(g, rec);
  }
  if (p.mass !== 'open') { yard(g, plot); weather(g, plot); }
  if (g.hs) { rec.hs = g.hs; rec.plot = plot; }
  return rec;
}

// ---------- block / L / hall: the parametric house ----------
function spec(g, o) {
  const { p, work, base } = g, rooms = [];
  for (let f = 0; f < (o.floors ?? p.floors); f++) rooms.push(p.rooms[Math.min(f, p.rooms.length - 1)]);
  return Object.assign({}, base, {
    floors: p.floors, fh: p.fh, style: p.style, roof: p.roof, chimney: p.chimneys ? (H(g.x0, 1, g.z0, 3) < 0.5 ? 1 : -1) : 0, chimneys: p.chimneys,
    jetty: p.jetty, porch: p.porch || (p.balcony ? 1 : 0), balcony: p.balcony, wideWin: (p.wealth ?? 0) > 0.55 && p.winEvery >= 4, winEvery: p.winEvery, over: p.over, rooms, work, items: p.items, rich: p.rich, cellar: p.cellar,
    program: p.program, household: p.household,   // rooms with a purpose (rooms.js, siteRules 5)
    shutters: !p.glass, barred: p.barred, arcade: p.mass === 'hall', stilts: p.stilts ? true : undefined, roofWear: g.wear > 0.45 ? (g.wear - 0.45) * 0.12 : 0,
  }, o);
}
function block(g, rec) {
  const { plan, p, x0, z0, x1, z1, door, y } = g;
  let bx0 = x0, bz0 = z0, bx1 = x1, bz1 = z1;
  const axisX = (x1 - x0) >= (z1 - z0);
  const s = spec(g, { x0: bx0, z0: bz0, x1: bx1, z1: bz1, y, axisX, door });
  house(plan, s);
  g.hs = s;   // the house as built (its entrance, margin, rooms): a village yard is composed round it (yard.js)
  g.balconyBuilt = !!s.balconyBuilt;   // houses.js built the balcony over a roofed porch: details() leaves it
  rec.doorAt = [s.x0, s.z0];
  const roofY = y + p.floors * p.fh;
  // the L: a wing off the back at one end (manors, inns), as tall as the house or one storey less
  if (p.mass === 'L') {
    const [dx, dz] = DIRS[door], back = [-dx, -dz], ww = Math.min(7, Math.max(5, ((door < 2 ? z1 - z0 : x1 - x0) >> 1))), wd = 6 + (H(x0, 2, z0, 5) < 0.5 ? 1 : 0);
    const end = H(x0, 3, z0, 7) < 0.5;
    let wx0, wz0, wx1, wz1;
    if (door < 2) { wx0 = back[0] > 0 ? x1 + 1 : x0 - wd; wx1 = wx0 + wd - 1; wz0 = end ? z0 : z1 - ww + 1; wz1 = wz0 + ww - 1; }
    else { wz0 = back[1] > 0 ? z1 + 1 : z0 - wd; wz1 = wz0 + wd - 1; wx0 = end ? x0 : x1 - ww + 1; wx1 = wx0 + ww - 1; }
    house(plan, spec(g, { x0: wx0, z0: wz0, x1: wx1, z1: wz1, y, axisX: door >= 2 ? false : true, door: door, floors: Math.max(1, p.floors - (H(x0, 4, z0, 9) < 0.5 ? 1 : 0)), porch: 0, cellar: false, chimneys: 0, chimney: 0, seed: g.base.seed + 77, role: p.type + ':wing', program: null, household: null }));
  }
  details(g, axisX, roofY);
  if (p.tower) cornerTower(g, roofY);
  if (p.roofMat === 'copper' && B.storm_rod !== undefined && p.roof !== 'flat') {   // a storm rod at the ridge's end
    const span = axisX ? (z1 - z0) : (x1 - x0), ry = roofY + (p.roof === 'steep' ? span : span >> 1) + 1, rx = axisX ? x0 + 1 : (x0 + x1) >> 1, rz = axisX ? (z0 + z1) >> 1 : z0 + 1;
    plan.op(rx, ry - 2, rz, rx, ry + 2, rz, c => c.soft(rx, ry, rz, B.storm_rod), 2);
  }
}
// dormers, balcony, sign, awning, hoist, door canopy/lantern: small parts on the massing
function details(g, axisX, roofY) {
  const { plan, p, HP, x0, z0, x1, z1, door, y, living } = g, [dx, dz] = DIRS[door];
  const fx = dx ? (dx > 0 ? x1 : x0) : 0, fz = dz ? (dz > 0 ? z1 : z0) : 0;   // the front wall plane
  const along = dx ? [z0, z1] : [x0, x1], mid = (along[0] + along[1]) >> 1;
  const at = (a, out) => dx ? [fx + dx * out, a] : [a, fz + dz * out];
  const keep = (x, yy, z) => living || !g.D.on || g.D.keep(x, yy, z, roofY, y);
  // dormers: on the long sides, in the roof, glazed
  if (p.dormers && p.roof !== 'flat') {
    const sides = axisX ? [z0, z1] : [x0, x1], n = p.dormers, L0 = axisX ? x0 : z0, L1 = axisX ? x1 : z1;
    plan.op(x0 - 1, roofY - 1, z0 - 1, x1 + 1, roofY + 3, z1 + 1, c => {
      for (let k = 0; k < n; k++) for (const sd of sides) {
        const a = Math.round(L0 + (L1 - L0) * (k + 1) / (n + 1)), out = sd === sides[0] ? -1 : 1;
        for (const o of [-1, 0, 1]) {
          const X = axisX ? a + o : sd, Z = axisX ? sd : a + o;
          if (!keep(X, roofY + 1, Z)) continue;
          c.set(X, roofY, Z, o === 0 ? HP.glass : HP.W.planks); c.set(X, roofY + 1, Z, o === 0 ? HP.W.planks : HP.W.planks);
          const OX = axisX ? X : X + out, OZ = axisX ? Z + out : Z;
          c.set(OX, roofY + 1, OZ, HP.R.slab ?? HP.W.slab);
        }
      }
    }, 2);
  }
  // a balcony on the upper floor over the door
  if (p.balcony && !g.balconyBuilt) {
    const fy = y + p.fh, len = Math.min(5, (along[1] - along[0]) - 2), a0 = mid - (len >> 1);
    plan.op(Math.min(...[a0, a0 + len].map(a => at(a, 2)[0])) - 1, fy, Math.min(...[a0, a0 + len].map(a => at(a, 2)[1])) - 1, Math.max(...[a0, a0 + len].map(a => at(a, 2)[0])) + 1, fy + 3, Math.max(...[a0, a0 + len].map(a => at(a, 2)[1])) + 1, c => {
      for (let a = a0; a <= a0 + len; a++) {
        const [ox, oz] = at(a, 1), [wx, wz] = at(a, 0);
        if (!keep(ox, fy, oz)) continue;
        c.set(ox, fy, oz, HP.W.slab); if (a === a0 || a === a0 + len || living || H(ox, 5, oz, 3) < 0.6) c.set(ox, fy + 1, oz, HP.W.fence);
        if (a === mid) { c.set(wx, fy + 1, wz, 0); c.set(wx, fy + 2, wz, 0); }
      }
    }, 2);
  }
  // the trade's sign: a bracket by the door with a cloth in the trade's colour
  if (p.sign) {
    const [sx, sz] = at(mid + 2 <= along[1] - 1 ? mid + 2 : mid - 2, 1);
    plan.op(sx, y + 1, sz, sx, y + 4, sz, c => { c.set(sx, y + 4, sz, HP.W.fence); if (living || H(sx, 3, sz, 9) < 0.5) c.set(sx, y + 3, sz, WOOL(p.colour)); }, 2);
  }
  // a shopfront awning over the ground floor, goods on a counter below
  if (p.awning) {
    const a0 = along[0] + 1, a1 = along[1] - 1, s0 = at(a0, 1), s1 = at(a1, 1);
    plan.op(Math.min(s0[0], s1[0]), y + 1, Math.min(s0[1], s1[1]), Math.max(s0[0], s1[0]), y + 3, Math.max(s0[1], s1[1]), c => {
      for (let a = a0; a <= a1; a++) {
        const [ox, oz] = at(a, 1);
        if (Math.abs(a - mid) <= 0) continue;
        if (living || H(ox, 3, oz, 11) < 0.45) c.set(ox, y + 3, oz, (a & 1) ? WOOL(p.colour) : B.white_wool);
        if (Math.abs(a - mid) >= 2 && (living ? (a & 1) : H(ox, 1, oz, 5) < 0.3)) c.soft(ox, y + 1, oz, (a % 3 === 0) ? B.barrel : HP.W.slab);
      }
    }, 2);
  }
  // a hoist beam under the warehouse gable
  if (p.hoist) {
    const [hx, hz] = at(mid, 1), top = y + p.floors * p.fh - 1;
    plan.op(hx, top - 3, hz, hx, top, hz, c => { c.set(hx, top, hz, HP.W.log); c.set(hx, top - 1, hz, HP.chain); c.set(hx, top - 2, hz, HP.chain); }, 2);
  }
  // the door: a slab canopy (the well-off) or a lantern beside it
  if (p.door !== 'plain' && living) {
    const [ox, oz] = at(mid, 1), [lx, lz] = at(mid + 1, 1);
    plan.op(Math.min(ox, lx), y + 2, Math.min(oz, lz), Math.max(ox, lx), y + 3, Math.max(oz, lz), c => {
      if (p.door === 'canopy') c.soft(ox, y + 3, oz, HP.S.slab); else c.soft(lx, y + 2, lz, HP.lantern);
    }, 2);
  }
}
function cornerTower(g, roofY) {
  const { plan, p, HP, D, x0, z0, x1, z1, door, y, living } = g, [dx, dz] = DIRS[door];
  const tx = dx > 0 ? x0 + 2 : dx < 0 ? x1 - 2 : (H(x0, 1, z0, 13) < 0.5 ? x0 + 2 : x1 - 2), tz = dz > 0 ? z0 + 2 : dz < 0 ? z1 - 2 : (H(x0, 2, z0, 13) < 0.5 ? z0 + 2 : z1 - 2);
  tower(plan, { cx: tx, cz: tz, y, h: roofY - y + 4 + Math.round(H(x0, 3, z1, 17) * 5), r: 2, shape: H(x1, 1, z1, 19) < 0.5 ? 'square' : 'round', roof: HP.R.name === 'flat' ? 'flat' : H(x1, 2, z0, 23) < 0.5 ? 'cone' : 'pyramid', P: HP, D, stairs: false, door: [], R: HP.R, banner: p.wealth > 0.6 ? HP.banner(true) : undefined, seed: g.base.seed + 5, roofLoss: living ? 0 : 0.4 });
}

// ---------- court: wings round a yard (monasteries, big inns) ----------
function court(g) {
  const { plan, p, x0, z0, x1, z1, door, y } = g, t = p.wealth > 0.5 ? 6 : 5, [dx, dz] = DIRS[door];
  const wings = [
    { x0, z0, x1, z1: z0 + t - 1, axisX: true, side: 2 }, { x0, z0: z1 - t + 1, x1, z1, axisX: true, side: 3 },
    { x0, z0: z0 + t, x1: x0 + t - 1, z1: z1 - t, axisX: false, side: 0 }, { x0: x1 - t + 1, z0: z0 + t, x1, z1: z1 - t, axisX: false, side: 1 },
  ];
  wings.forEach((w, k) => {
    const front = (door === 3 && w.side === 2) || (door === 2 && w.side === 3) || (door === 1 && w.side === 0) || (door === 0 && w.side === 1);
    // the front wing's door faces the street, the others' face the court
    const wd = front ? door : w.side;
    const rooms = [p.rooms[k % p.rooms.length]];
    house(plan, spec(g, { x0: w.x0, z0: w.z0, x1: w.x1, z1: w.z1, y, axisX: w.axisX, door: wd, floors: k === 0 || front ? p.floors : Math.max(1, p.floors - (k & 1)), rooms, cellar: k === 0 && p.cellar, chimneys: 0, chimney: k === 1 ? 1 : 0, porch: 0, seed: g.base.seed + k * 13, role: p.type + ':wing' }));
  });
  // the court: a garden and a well
  const cx0 = x0 + t, cz0 = z0 + t, cx1 = x1 - t, cz1 = z1 - t;
  if (cx1 - cx0 >= 2 && cz1 - cz0 >= 2) { garden(g, { x0: cx0, z0: cz0, x1: cx1, z1: cz1 }, 'cloister'); well(g, (cx0 + cx1) >> 1, (cz0 + cz1) >> 1); }
  if (p.tower) cornerTower(g, y + p.floors * p.fh);
}

// ---------- nave: chapels, temples, the cathedral (aisles, transept, west towers) ----------
function nave(g) {
  const { plan, p, HP, D, x0, z0, x1, z1, door, y, living, rng } = g;
  const glass = ['red_stained_glass', 'blue_stained_glass', 'yellow_stained_glass', 'purple_stained_glass', 'green_stained_glass'].map(n => B[n]).filter(v => v !== undefined);
  const P2 = Object.assign({}, HP, { glass: glass.length ? glass[Math.floor(H(x0, 1, z0, 29) * glass.length)] : HP.glass });
  const axisX = (x1 - x0) >= (z1 - z0), Lx0 = axisX ? x0 : x0, len = axisX ? x1 - x0 : z1 - z0, wid = axisX ? z1 - z0 : x1 - x0;
  const towers = p.type === 'cathedral' ? 2 : p.tower ? 1 : 0, tw = towers ? 5 : 0;
  // the west end (one end of the long axis) carries the towers; the nave runs from there
  const west = H(x0, 2, z0, 31) < 0.5;
  const nx0 = axisX ? (west ? x0 + tw : x0) : x0, nx1 = axisX ? (west ? x1 : x1 - tw) : x1, nz0 = axisX ? z0 : (west ? z0 + tw : z0), nz1 = axisX ? z1 : (west ? z1 : z1 - tw);
  // side aisles (big naves): lower lean-to strips along both long sides
  const aisle = wid >= 10 ? 2 : 0;
  const s = Object.assign({}, g.base, { P: P2, x0: axisX ? nx0 : nx0 + aisle, z0: axisX ? nz0 + aisle : nz0, x1: axisX ? nx1 : nx1 - aisle, z1: axisX ? nz1 - aisle : nz1, y, floors: 1, fh: p.fh, style: 'stone', roof: HP.R.name === 'flat' ? 'flat' : 'steep', axisX, door, chimney: 0, porch: 0, winEvery: 2, rooms: [['chapel']], cellar: true, cellarType: 'crypt', role: p.type });
  if (aisle) {
    for (const sd of [0, 1]) {
      const a = axisX ? { x0: nx0, x1: nx1, z0: sd ? nz1 - aisle + 1 : nz0, z1: sd ? nz1 : nz0 + aisle - 1 } : { z0: nz0, z1: nz1, x0: sd ? nx1 - aisle + 1 : nx0, x1: sd ? nx1 : nx0 + aisle - 1 };
      house(plan, Object.assign({}, g.base, { P: P2, ...a, y, floors: 1, fh: Math.max(4, p.fh - 4), style: 'stone', roof: 'flat', axisX, door: axisX ? (sd ? 2 : 3) : (sd ? 0 : 1), chimney: 0, porch: 0, winEvery: 2, rooms: [['chapel']], cellar: false, role: p.type + ':aisle' }));
    }
  }
  house(plan, s);
  // transept: a crossing block, its ridge across the nave
  if (p.transept) {
    const m = axisX ? (nx0 + nx1) >> 1 : (nz0 + nz1) >> 1, hw = 3;
    house(plan, Object.assign({}, g.base, { P: P2, x0: axisX ? m - hw : x0, x1: axisX ? m + hw : x1, z0: axisX ? z0 : m - hw, z1: axisX ? z1 : m + hw, y, floors: 1, fh: p.fh, style: 'stone', roof: s.roof, axisX: !axisX, door, chimney: 0, porch: 0, winEvery: 2, rooms: [['chapel']], cellar: false, role: p.type + ':transept' }));
  }
  // towers at the west end (bell in the first)
  for (let k = 0; k < towers; k++) {
    const tx = axisX ? (west ? x0 + 2 : x1 - 2) : (towers === 2 ? (k ? x1 - 2 : x0 + 2) : (x0 + x1) >> 1), tz = axisX ? (towers === 2 ? (k ? z1 - 2 : z0 + 2) : (z0 + z1) >> 1) : (west ? z0 + 2 : z1 - 2);
    const th = p.fh + 8 + Math.round(H(x0, k, z1, 37) * 8) + (p.type === 'cathedral' ? 8 : 0) + (p.gothic ? 6 : 0);
    tower(plan, { cx: tx, cz: tz, y, h: th, r: 2, shape: 'square', roof: HP.R.name === 'flat' ? 'flat' : p.type === 'cathedral' ? 'cone' : 'pyramid', roofH: p.gothic && HP.R.name !== 'flat' ? 14 : undefined, P: HP, D, stairs: false, slits: true, R: HP.R, roofLoss: living ? 0 : 0.5 * (g.ctx.story.severity ?? 0.5), seed: g.base.seed + k, door: [door] });
    if (k === 0) plan.put(tx, y + th - 3, tz, B.dusk_bell);
  }
}

// ---------- towers: watchtower, bell tower ----------
function towerType(g) {
  const { plan, p, HP, D, x0, z0, x1, z1, door, y, living } = g, r = Math.max(2, ((x1 - x0) >> 1)), cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
  tower(plan, { cx, cz, y, h: p.fh, r, shape: p.wealth > 0.5 ? 'square' : H(cx, 1, cz, 41) < 0.5 ? 'round' : 'oct', roof: HP.R.name === 'flat' ? 'flat' : p.bell ? 'pyramid' : H(cx, 2, cz, 43) < 0.5 ? 'cone' : 'flat', P: HP, D, stairs: true, slits: true, machi: !p.bell && p.wealth > 0.4, R: HP.R, banner: HP.banner(true), roofLoss: living ? 0 : 0.5, seed: g.base.seed, door: [door] });
  if (p.bell) plan.put(cx, y + p.fh - 2, cz, B.dusk_bell);
  else if (living) plan.put(cx, y + p.fh + 1, cz, HP.lantern);
}
// ---------- windmill: a tapering tower, a cap, four sails facing the wind ----------
function windmill(g) {
  const { plan, p, HP, D, x0, z0, x1, z1, door, y, living } = g, cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1, r = 3;
  tower(plan, { cx, cz, y, h: p.fh, r, shape: p.style === 'stone' ? 'round' : 'oct', roof: 'cone', P: Object.assign({}, HP, { stone: p.style === 'stone' ? HP.stone : HP.plank }), D, stairs: true, R: HP.R, roofLoss: living ? 0 : 0.5, seed: g.base.seed, door: [door] });
  // sails on the face opposite the door (the wind side), a cross of four arms
  const [dx, dz] = DIRS[door], sx = cx - dx * (r + 1), sz = cz - dz * (r + 1), hub = y + p.fh - 1, arm = 6 + Math.round(H(cx, 3, cz, 47) * 3), broken = living ? -1 : Math.floor(H(cx, 4, cz, 53) * 4);
  plan.op(sx - (dx ? 0 : arm + 1), hub - arm - 1, sz - (dz ? 0 : arm + 1), sx + (dx ? 0 : arm + 1), hub + arm + 1, sz + (dz ? 0 : arm + 1), c => {
    c.set(sx, hub, sz, HP.W.log);
    for (let k = 0; k < 4; k++) {
      if (k === broken) continue;
      for (let t = 1; t <= arm; t++) {
        const u = k === 0 ? t : k === 1 ? -t : 0, v = k === 2 ? t : k === 3 ? -t : 0;
        const X = dx ? sx : sx + u, Z = dz ? sz : sz + u, Y = hub + v;
        c.set(X, Y, Z, HP.W.fence);
        // the cloth: one side of each arm
        if (t > 1 && (living || H(X, Y, Z, 59) < 0.5)) { const cu = k < 2 ? 0 : 1, cv = k < 2 ? 1 : 0; c.set(dx ? X : X + cu * (k === 2 ? 1 : -1), Y + cv * (k === 0 ? 1 : -1), dz ? Z : Z, B.white_wool); }
      }
    }
  }, 2);
}

// ---------- open ground: well, fountain, graveyard, garden, orchard ----------
function openGround(g) {
  const { plan, p, x0, z0, x1, z1, y, ctx } = g;
  levelSite(plan, x0, z0, x1, z1, y, { margin: 1, clear: 5, surface: ctx.surf, found: (a, b2, c) => g.HP.rough(a, b2, c) });
  const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
  switch (p.open) {
    case 'well': well(g, cx, cz); break;
    case 'fountain': fountain(g, cx, cz, Math.max(2, Math.min(x1 - x0, z1 - z0) >> 1)); break;
    case 'graveyard': graves(g, { x0, z0, x1, z1 }, true); break;
    case 'garden': garden(g, { x0, z0, x1, z1 }, p.wealth > 0.6 ? 'flowers' : 'kitchen'); break;
    case 'orchard': orchard(g, { x0, z0, x1, z1 }); break;
    case 'apiary': apiary(g, { x0, z0, x1, z1 }); break;
  }
}
// a well: round or square, one or two wide, a roof on posts or a winch frame, depth by the land
export function well(g, x, z) {
  const { plan, HP, living, y } = g, h = H(x, 7, z, g.base.seed), r = h < 0.3 ? 1 : 1, square = h < 0.6, roofK = Math.floor(H(x, 8, z, g.base.seed) * 3), deep = 5 + Math.floor(H(x, 9, z, g.base.seed) * 5);
  plan.op(x - r - 1, y - deep - 1, z - r - 1, x + r + 1, y + 5, z + r + 1, c => {
    for (let a = -r; a <= r; a++) for (let b2 = -r; b2 <= r; b2++) {
      const rim = Math.abs(a) === r || Math.abs(b2) === r, corner = Math.abs(a) === r && Math.abs(b2) === r;
      if (!square && corner) continue;
      for (let q = y - deep; q <= y; q++) c.set(x + a, q, z + b2, rim ? HP.rough(x + a, q, z + b2) : q < y - 1 ? (living ? B.water : 0) : 0);
      if (rim) c.set(x + a, y + 1, z + b2, HP.trim(x + a, y + 1, z + b2));
    }
    if (roofK === 0) { for (const [a, b2] of [[-r, 0], [r, 0]]) { c.set(x + a, y + 2, z + b2, HP.W.fence); c.set(x + a, y + 3, z + b2, HP.W.fence); } for (let a = -r; a <= r; a++) c.set(x + a, y + 4, z, HP.W.log); if (living) c.set(x, y + 3, z, HP.chain); }
    else { for (const [a, b2] of [[-r, -r], [r, -r], [-r, r], [r, r]]) if (square) { c.set(x + a, y + 2, z + b2, HP.W.fence); c.set(x + a, y + 3, z + b2, HP.W.fence); } if (square) for (let a = -r - (roofK === 2 ? 1 : 0); a <= r + (roofK === 2 ? 1 : 0); a++) for (let b2 = -r; b2 <= r; b2++) c.set(x + a, y + 4, z + b2, roofK === 2 ? (HP.R.slab ?? HP.W.slab) : HP.W.slab); if (living) c.set(x, y + 3, z, HP.chain); }
  });
}
// a fountain: a basin (round, square or eight-sided) of radius r, a column, water
export function fountain(g, x, z, r) {
  const { plan, HP, living, y } = g, shape = Math.floor(H(x, 1, z, g.base.seed + 3) * 3), colH = 1 + Math.floor(H(x, 2, z, g.base.seed + 3) * 3), top = H(x, 3, z, g.base.seed + 3);
  const inside = (a, b2, rr) => shape === 0 ? a * a + b2 * b2 <= (rr + 0.4) ** 2 : shape === 1 ? Math.max(Math.abs(a), Math.abs(b2)) <= rr : Math.abs(a) + Math.abs(b2) <= rr * 1.4 && Math.max(Math.abs(a), Math.abs(b2)) <= rr;
  plan.op(x - r, y - 1, z - r, x + r, y + colH + 3, z + r, c => {
    for (let a = -r; a <= r; a++) for (let b2 = -r; b2 <= r; b2++) {
      if (!inside(a, b2, r)) continue;
      const rim = !inside(a, b2, r - 1);
      c.set(x + a, y - 1, z + b2, HP.trim(x + a, y - 1, z + b2));
      if (rim) { c.set(x + a, y, z + b2, HP.trim(x + a, y, z + b2)); c.set(x + a, y + 1, z + b2, HP.S.slab); }
      else c.set(x + a, y, z + b2, living ? B.water : (H(x + a, 1, z + b2, 61) < 0.5 ? B.gravel : B.mossy_cobblestone));
    }
    for (let q = 1; q <= colH; q++) c.set(x, y + q, z, HP.S.wall ?? HP.trim(x, y + q, z));
    c.set(x, y + colH + 1, z, top < 0.4 ? (living ? HP.lantern : 0) : top < 0.7 ? HP.trim(x, y, z) : (living ? B.water : 0));
  }, 2);
}
// graves: rows of headstones and mounds, a wall or fence round them, a yew; one grave holds a story
function graves(g, r, walled) {
  const { plan, HP, living } = g, sp = 2 + Math.floor(H(r.x0, 1, r.z0, 67) * 2), fence = H(r.x0, 2, r.z0, 67) < 0.5, gy = g.y;
  plan.op(r.x0, gy - 1, r.z0, r.x1, gy + 5, r.z1, c => c.cols(r.x0, r.z0, r.x1, r.z1, (x, z) => {
    const y = c.ground(x, z), edge = x === r.x0 || x === r.x1 || z === r.z0 || z === r.z1;
    if (edge && walled) { if ((x + z) % 7 === 3) return; c.set(x, y + 1, z, fence ? HP.W.fence : (HP.S.wall ?? HP.W.fence)); return; }
    if ((x - r.x0) % sp === 1 && (z - r.z0) % 3 === 1 && H(x, 3, z, 71) < 0.8) { c.set(x, y + 1, z, H(x, 4, z, 73) < 0.5 ? (HP.S.wall ?? HP.trim(x, y, z)) : HP.trim(x, y + 1, z)); c.set(x, y, z + 1, B.coarse_dirt ?? B.dirt); }
  }), 2);
  const tx = r.x1 - 1, tz = r.z1 - 1; tree(g, tx, tz, 'yew');
  plan.mark((r.x0 + r.x1) >> 1, gy + 1, (r.z0 + r.z1) >> 1, { t: 'lore', kind: plan.kind, grave: true });
}
// a garden: fenced beds (kitchen crops, herbs, flowers) with a path between
function garden(g, r, kind) {
  const { plan, HP, living } = g, gy = g.y;
  const crops = kind === 'flowers' || kind === 'cloister' ? ['red_flower', 'yellow_flower', 'bluebell'] : ['wheat_', 'carrots_', 'potatoes_', 'beetroots_'];
  const along = (r.x1 - r.x0) >= (r.z1 - r.z0), mid = along ? (r.z0 + r.z1) >> 1 : (r.x0 + r.x1) >> 1;
  plan.op(r.x0, gy - 2, r.z0, r.x1, gy + 3, r.z1, c => c.cols(r.x0, r.z0, r.x1, r.z1, (x, z) => {
    if (c.wet(x, z)) return;   // nature first
    const y = c.ground(x, z), edge = x === r.x0 || x === r.x1 || z === r.z0 || z === r.z1;
    for (let q = y + 1; q <= y + 2; q++) c.set(x, q, z, 0);
    if (edge) { if (kind !== 'cloister' && H(x, 1, z, 79) < (living ? 0.95 - g.wear * 0.25 : 0.5)) c.set(x, y + 1, z, HP.W.fence); return; }
    if ((along ? z : x) === mid) { c.set(x, y, z, B.trodden_path ?? B.gravel); return; }
    const n = crops[Math.floor(H(x >> 1, 2, z >> 1, 83) * crops.length)];
    if (n.endsWith('_')) { c.set(x, y, z, B.farmland); if (living || H(x, 3, z, 89) < 0.3) c.set(x, y + 1, z, B[n + (1 + Math.floor(H(x, 4, z, 97) * 3))] ?? B.wheat_1); }
    else if (living || H(x, 5, z, 101) < 0.4) c.set(x, y + 1, z, B[n] ?? 0);
  }), 2);
}
function orchard(g, r) {
  const sp = 4 + Math.floor(H(r.x0, 1, r.z0, 103) * 2);
  for (let x = r.x0 + 2; x <= r.x1 - 1; x += sp) for (let z = r.z0 + 2; z <= r.z1 - 1; z += sp) if (H(x, 2, z, 107) < 0.9) tree(g, x, z, 'fruit');
}
function tree(g, x, z, kind) {
  const { plan, living } = g, h = 3 + Math.floor(H(x, 1, z, 109) * 2), leaf = kind === 'yew' ? (B.pine_leaves ?? B.oak_leaves) : (B.oak_leaves), log = kind === 'yew' ? (B.pine_log ?? B.oak_log) : B.oak_log;
  plan.op(x - 2, g.y - 2, z - 2, x + 2, g.y + h + 3, z + 2, c => {
    const y = c.ground(x, z);
    for (let q = 1; q <= h; q++) c.set(x, y + q, z, log);
    for (let a = -2; a <= 2; a++) for (let b2 = -2; b2 <= 2; b2++) for (let q = h - 1; q <= h + 1; q++) {
      const d = Math.abs(a) + Math.abs(b2) + Math.max(0, q - h);
      if (d <= 2 + (q < h + 1 ? 1 : 0) && (a || b2 || q > h) && H(x + a, q, z + b2, 113) < 0.85) c.soft(x + a, y + q, z + b2, leaf);
    }
  }, 2);
}

// ---------- the yard behind the building: the trade's features ----------
function yard(g, plot) {
  const { plan, p, HP, living } = g, [bx0, bz0, bx1, bz1] = plot.b, [dx, dz] = DIRS[g.door];
  // the yard: the plot beyond the building, away from the street
  let r;
  if (dx > 0) r = { x0: plot.x0, z0: plot.z0, x1: bx0 - 1, z1: plot.z1 }; else if (dx < 0) r = { x0: bx1 + 1, z0: plot.z0, x1: plot.x1, z1: plot.z1 };
  else if (dz > 0) r = { x0: plot.x0, z0: plot.z0, x1: plot.x1, z1: bz0 - 1 }; else r = { x0: plot.x0, z0: bz1 + 1, x1: plot.x1, z1: plot.z1 };
  const feats = p.yard || [];
  if (!feats.length || r.x1 < r.x0 || r.z1 < r.z0) return;
  // split the yard among its features along the street
  const alongX = dz !== 0, n = feats.length, A0 = alongX ? r.x0 : r.z0, A1 = alongX ? r.x1 : r.z1, step = Math.max(1, Math.floor((A1 - A0 + 1) / n));
  feats.forEach((f, k) => {
    const a0 = A0 + k * step, a1 = k === n - 1 ? A1 : a0 + step - 1;
    const part = alongX ? { x0: a0, x1: a1, z0: r.z0, z1: r.z1 } : { z0: a0, z1: a1, x0: r.x0, x1: r.x1 };
    if (part.x1 - part.x0 < 1 || part.z1 - part.z0 < 1) return;
    feature(g, f, part);
  });
}
function feature(g, f, r) {
  const { plan, p, HP, living, y } = g, cx = (r.x0 + r.x1) >> 1, cz = (r.z0 + r.z1) >> 1, sd = g.base.seed;
  const ops = (fn, L = 2) => plan.op(r.x0, y - 3, r.z0, r.x1, y + 5, r.z1, fn, L);
  const keep = (x, q, z) => H(x, q, z, sd + 7) < (living ? 0.97 - g.wear * 0.2 : 0.6);
  switch (f) {
    case 'forge': ops(c => {   // an open forge under a lean-to: fire, anvil, posts and a slab roof
      const x0 = cx - 1, x1 = cx + 1, z0 = cz - 1, z1 = cz + 1;
      for (const [a, b2] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) for (let q = 1; q <= 3; q++) c.set(a, y + q, b2, HP.W.fence);
      for (let a = x0; a <= x1; a++) for (let b2 = z0; b2 <= z1; b2++) if (keep(a, 4, b2)) c.set(a, y + 4, b2, HP.W.slab);
      c.set(cx, y + 1, cz, living ? (B.campfire ?? B.blast_kiln) : (B.campfire_out ?? B.cobblestone)); c.soft(x1, y + 1, cz, B.anvil ?? B.iron_block);
    }); break;
    case 'vats': ops(c => { for (let x = r.x0 + 1; x <= r.x1 - 1; x += 2) for (let z = r.z0 + 1; z <= r.z1 - 1; z += 2) if (H(x, 1, z, sd) < 0.8) c.set(x, y + 1, z, H(x, 2, z, sd) < 0.7 ? (B.cauldron ?? B.barrel) : B.barrel); }); break;
    case 'dyepools': ops(c => {   // pools of coloured water lined with dyed clay
      const cols = ['red', 'blue', 'yellow', 'green', 'purple', 'orange', 'cyan'];
      for (let x = r.x0 + 1; x + 1 <= r.x1 - 1; x += 3) for (let z = r.z0 + 1; z + 1 <= r.z1 - 1; z += 3) {
        const col = WOOL(cols[Math.floor(H(x, 3, z, sd) * cols.length)]);
        for (let a = -1; a <= 2; a++) for (let b2 = -1; b2 <= 2; b2++) { const rim = a < 0 || a > 1 || b2 < 0 || b2 > 1; c.set(x + a, y, z + b2, rim ? HP.rough(x + a, y, z + b2) : (living ? B.water : col)); if (!rim) c.set(x + a, y - 1, z + b2, col); }
      }
    }); break;
    case 'racks': ops(c => {   // drying racks: posts with cloth (dyer, weaver), hides (tanner) or fish
      const alongX = (r.x1 - r.x0) >= (r.z1 - r.z0), cloth = p.type === 'tannery' ? (B.brown_wool ?? B.white_wool) : p.type === 'dock_shed' || p.type === 'fishmonger' ? B.white_wool : WOOL(p.colour);
      for (let a = alongX ? r.x0 + 1 : r.z0 + 1; a <= (alongX ? r.x1 - 1 : r.z1 - 1); a++) {
        const x = alongX ? a : cx, z = alongX ? cz : a, post = (a % 3) === 0;
        if (post) { c.set(x, y + 1, z, HP.W.fence); c.set(x, y + 2, z, HP.W.fence); }
        c.set(x, y + 3, z, HP.W.fence);
        if (!post && keep(x, 2, z)) c.set(x, y + 2, z, cloth);
      }
    }); break;
    case 'stack_log': case 'stack_plank': case 'stack_stone': case 'stack_barrel': case 'stack_pot': case 'stack_ore': ops(c => {
      const blk = { stack_log: HP.W.log, stack_plank: HP.W.planks, stack_stone: HP.S.main[0], stack_barrel: B.barrel, stack_pot: B.fired_clay ?? B.bricks, stack_ore: B.coal_ore ?? B.gravel }[f];
      for (let x = r.x0 + 1; x <= r.x1 - 1; x++) for (let z = r.z0 + 1; z <= r.z1 - 1; z++) { const h = Math.floor(H(x, 5, z, sd + f.length) * 3); for (let q = 1; q <= h; q++) if (keep(x, q, z)) c.set(x, y + q, z, blk); }
    }); break;
    case 'kiln': ops(c => {   // a brick kiln: a small dome with the fire at its mouth
      for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) for (let q = 1; q <= 3; q++) { if (q === 3 && (a || b2) && Math.abs(a) + Math.abs(b2) > 1) continue; if (keep(cx + a, q, cz + b2)) c.set(cx + a, y + q, cz + b2, B.bricks); }
      c.set(cx, y + 1, cz, living ? (B.kiln_lit ?? B.kiln) : B.kiln); c.set(cx, y + 2, cz, 0); c.set(cx, y + 4, cz, B.bricks);
    }); break;
    case 'target': ops(c => { c.set(cx, y + 1, cz, HP.W.fence); c.set(cx, y + 2, cz, B.straw_bale); for (let x = r.x0 + 1; x <= r.x1 - 1; x += 3) c.soft(x, y + 1, r.z0 + 1, B.straw_bale); }); break;
    case 'pen': case 'stable_yard': ops(c => c.cols(r.x0, r.z0, r.x1, r.z1, (x, z) => {
      const edge = x === r.x0 || x === r.x1 || z === r.z0 || z === r.z1;
      if (edge && !(x === cx || z === cz) && keep(x, 1, z)) c.set(x, y + 1, z, HP.W.fence);
      else if (!edge && H(x, 6, z, sd) < 0.12) c.set(x, y + 1, z, B.straw_bale);
      else if (!edge && f === 'stable_yard' && x === r.x0 + 1 && z === r.z0 + 1) c.set(x, y + 1, z, B.cauldron ?? B.barrel);
    })); break;
    case 'garden': garden(g, r, p.type === 'herbalist' ? 'flowers' : 'kitchen'); break;
    case 'graves': graves(g, r, false); break;
    case 'fountain': fountain(g, cx, cz, Math.max(1, Math.min(r.x1 - r.x0, r.z1 - r.z0) >> 1)); break;
    case 'well': well(g, cx, cz); break;
    case 'pier': pier(g, r); break;
    case 'wheel': wheel(g); break;
  }
}
// a pier: from the yard toward the nearest water, planks on posts
function pier(g, r) {
  const { plan, HP, living, y } = g, T = plan.T, cx = (r.x0 + r.x1) >> 1, cz = (r.z0 + r.z1) >> 1;
  let best = null;
  for (let d = 0; d < 4; d++) { const [dx, dz] = DIRS[d]; for (let t = 1; t < 22; t++) { const x = cx + dx * t, z = cz + dz * t; if (T.water && T.water(x, z) > T.ground(x, z)) { if (!best || t < best.t) best = { d, t }; break; } } }
  if (!best) return;
  const [dx, dz] = DIRS[best.d], L = best.t + 6, wl = Math.round(T.water(cx + dx * best.t, cz + dz * best.t));
  plan.op(Math.min(cx, cx + dx * L) - 1, wl - 12, Math.min(cz, cz + dz * L) - 1, Math.max(cx, cx + dx * L) + 1, wl + 3, Math.max(cz, cz + dz * L) + 1, c => {
    for (let t = 1; t <= L; t++) for (const o of [0, 1]) {
      const x = cx + dx * t + (dx ? 0 : o), z = cz + dz * t + (dz ? 0 : o), gr = c.ground(x, z);
      if (gr > wl) continue;
      if (living || H(x, 1, z, 127) < 0.7) c.set(x, wl + 1, z, HP.W.planks);
      if (t % 3 === 0 && o === 0) for (let q = gr + 1; q <= wl; q++) c.set(x, q, z, HP.W.log);
    }
    c.soft(cx + dx * L, wl + 2, cz + dz * L, B.barrel);
  }, 2);
}
// a water wheel on the mill's side wall
function wheel(g) {
  const { plan, HP, living, x0, z0, x1, z1, door, y } = g, [dx, dz] = DIRS[door], side = dx ? 2 : 0, R = 3;
  const wx = dx ? (x0 + x1) >> 1 : x1 + 1, wz = dx ? z1 + 1 : (z0 + z1) >> 1, hub = y + 1;
  plan.op(wx - (dx ? R : 0), hub - R, wz - (dz ? R : 0), wx + (dx ? R : 0), hub + R, wz + (dz ? R : 0), c => {
    for (let a = -R; a <= R; a++) for (let v = -R; v <= R; v++) {
      const d = Math.hypot(a, v), rim = d > R - 0.7 && d <= R + 0.3, spoke = a === 0 || v === 0;
      if (!(rim || (spoke && d <= R))) continue;
      if (!living && H(a, v, wx, 131) < 0.3) continue;
      c.set(dx ? wx + a : wx, hub + v, dx ? wz : wz + a, rim ? HP.W.planks : HP.W.log);
    }
  }, 2);
}

// ---------- wear: the imperfections of a lived-in (or abandoned) place, by wear (age, decay, poverty) ----------
// weeds at the foundations, a path worn to the door, clutter in the yard (barrels, firewood, a chopping
// block, crates, a laundry line), all placed from the plot's own hash and the building's rng (never in ops)
function weather(g, plot) {
  const { plan, HP, living, x0, z0, x1, z1, door, y, rng, wear } = g, [dx, dz] = DIRS[door];
  const sd = g.base.seed + 404;
  const weeds = [B.tall_grass, B.fern, B.red_flower, B.yellow_flower, B.dead_bush, B.bluebell].filter(v => v !== undefined);
  // weeds round the foundations
  plan.op(x0 - 1, y - 1, z0 - 1, x1 + 1, y + 2, z1 + 1, c => {
    for (let x = x0 - 1; x <= x1 + 1; x++) for (let z = z0 - 1; z <= z1 + 1; z++) {
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) continue;
      if (H(x, 3, z, sd) < 0.12 + wear * 0.45) c.soft(x, y + 1, z, weeds[Math.floor(H(x, 4, z, sd) * weeds.length)]);
    }
  }, 2);
  // a worn path from the door out to the lane (2-5 blocks, a little crooked)
  const doorX = dx ? (dx > 0 ? x1 : x0) : (x0 + x1) >> 1, doorZ = dz ? (dz > 0 ? z1 : z0) : (z0 + z1) >> 1, plen = 2 + Math.floor(H(x0, 5, z0, sd) * 4);
  // walkable: each step at most one block up or down from the last (from the door sill at the floor), filled
  // below and cleared two blocks above
  const lane = plan.laneSurface || null;
  // (siteRules 5) where the house built its own stair up to the door (houses.js approach) the worn path does not cut it away
  if (!(SITE_RULES.v >= 5 && g.hs?.approachBuilt)) plan.op(doorX - 2, y - 8, doorZ - 2, doorX + 2 + dx * plen, y + 8, doorZ + 2 + dz * plen, c => {
    let prev = y;
    for (let k = 1; k <= plen; k++) {
      const wob = k > 1 ? Math.round((H(k, 6, x0, sd) - 0.5) * 1.2) : 0, x = doorX + dx * k + (dx ? 0 : wob), z = doorZ + dz * k + (dz ? 0 : wob), gg = c.ground(x, z);
      const want = lane && lane(x, z) !== null ? lane(x, z) : gg, t = Math.min(k <= 2 ? y : 1e9, Math.max(prev - 1, Math.min(prev + 1, want)));   // the first steps never rise above the sill: the door stays walkable (Leif)
      for (let q = gg + 1; q < t; q++) c.set(x, q, z, B.dirt);
      c.set(x, t, z, H(x, 7, z, sd) < 0.6 ? (B.trodden_path ?? B.gravel) : (B.coarse_dirt ?? B.gravel));
      c.set(x, t + 1, z, 0); c.set(x, t + 2, z, 0);
      prev = t;
      if (lane && lane(x, z) !== null) break;   // reached the street
    }
  }, 2);
  // clutter in the yard and by the walls
  const n = Math.round(rng.range(0.5, 2) + wear * 4), items = [];
  for (let k = 0; k < n; k++) {
    const side = rng.int(0, 3), [sx, sz] = DIRS[side];
    if (side === door) { rng.f(); rng.f(); continue; }   // keep the front clear
    const t = rng.f(), kind = rng.wpick({ barrel: 3, firewood: 3, block: 1.5, crate: 1.5, laundry: living ? 1.2 : 0.01, tool: 1 });
    const x = sx ? (sx > 0 ? x1 + 1 : x0 - 1) : Math.round(x0 + 1 + t * (x1 - x0 - 2)), z = sz ? (sz > 0 ? z1 + 1 : z0 - 1) : Math.round(z0 + 1 + t * (z1 - z0 - 2));
    items.push([x, z, kind, sx, sz]);
  }
  for (const [x, z, kind, sx, sz] of items) {
    const ax = sx ? 0 : 1, az = sz ? 0 : 1;   // along the wall
    plan.op(x - 4, y, z - 4, x + 4, y + 4, z + 4, c => {
      const put = (a, q, b2, v) => c.soft(a, q, b2, v);
      switch (kind) {
        case 'barrel': put(x, y + 1, z, B.barrel); if (H(x, 1, z, sd) < 0.4) put(x + ax, y + 1, z + az, B.barrel); if (H(x, 2, z, sd) < 0.2) put(x, y + 2, z, B.barrel); break;
        case 'firewood': for (let k = 0; k < 2 + Math.floor(H(x, 3, z, sd) * 3); k++) { put(x + ax * k, y + 1, z + az * k, HP.W.log); if (H(x + k, 4, z, sd) < 0.5) put(x + ax * k, y + 2, z + az * k, HP.W.log); } break;
        case 'block': put(x, y + 1, z, HP.W.log); if (H(x, 5, z, sd) < 0.6) put(x + ax, y + 1, z + az, HP.W.slab); break;
        case 'crate': put(x, y + 1, z, HP.W.planks); if (H(x, 6, z, sd) < 0.5) put(x, y + 2, z, HP.W.slab); break;
        case 'tool': put(x, y + 1, z, H(x, 7, z, sd) < 0.5 ? (B.grindstone ?? B.barrel) : (B.composter ?? HP.W.slab)); break;
        case 'laundry': {   // two posts out from the wall and a line of cloth between them
          const ox = x + sx * 2, oz = z + sz * 2, L = 3 + Math.floor(H(x, 8, z, sd) * 3);
          for (let k = 0; k <= L; k++) { const px = ox + ax * k, pz = oz + az * k; if (k === 0 || k === L) { put(px, y + 1, pz, HP.W.fence); put(px, y + 2, pz, HP.W.fence); } put(px, y + 3, pz, HP.W.fence); if (k > 0 && k < L && H(px, 9, pz, sd) < 0.7) put(px, y + 2, pz, B[['white_wool', 'light_gray_wool', 'brown_wool', 'blue_wool'][Math.floor(H(px, 10, pz, sd) * 4)]] ?? B.white_wool); }
          break;
        }
      }
    }, 2);
  }
}

// an apiary: hives on stands in rows among flowers, a fence round it
function apiary(g, r) {
  const { plan, HP, living } = g, gy = g.y, fl = [B.red_flower, B.yellow_flower, B.bluebell].filter(v => v !== undefined);
  plan.op(r.x0, gy - 2, r.z0, r.x1, gy + 3, r.z1, c => c.cols(r.x0, r.z0, r.x1, r.z1, (x, z) => {
    const y = c.ground(x, z), edge = x === r.x0 || x === r.x1 || z === r.z0 || z === r.z1;
    for (let q = y + 1; q <= y + 2; q++) c.set(x, q, z, 0);
    if (edge) { if (H(x, 1, z, 211) < (living ? 0.9 : 0.5)) c.set(x, y + 1, z, HP.W.fence); return; }
    if ((x - r.x0) % 2 === 0 && (z - r.z0) % 3 === 1) { c.set(x, y + 1, z, HP.W.slab); if (living || H(x, 2, z, 213) < 0.4) c.set(x, y + 2, z, B.hive ?? B.barrel); }
    else if (fl.length && H(x, 3, z, 215) < (living ? 0.5 : 0.2)) c.set(x, y + 1, z, fl[Math.floor(H(x, 4, z, 217) * fl.length)]);
  }), 2);
  if (living) plan.mark((r.x0 + r.x1) >> 1, gy + 1, (r.z0 + r.z1) >> 1, { t: 'spawn', mob: 'bee', n: 3, passive: true });
}
// a market stall: posts, an awning in dyed wool, a counter, and the goods of its trade on show
export const STALL_GOODS = {
  produce: ['pumpkin', 'melon', 'straw_bale'], bread: ['straw_bale', 'barrel', 'wooden_pot'], meat: ['smoke_oven', 'barrel', 'barrel'], fish: ['barrel', 'barrel', 'cauldron'],
  cloth: ['white_wool', 'red_wool', 'blue_wool', 'yellow_wool'], tools: ['anvil', 'grindstone', 'barrel'], pottery: ['flower_pot', 'wooden_pot', 'fired_clay'], spices: ['flower_pot', 'barrel', 'red_flower'],
  potions: ['brewing_stand', 'cauldron', 'barrel'], honey: ['hive', 'honey_block', 'barrel'] };
export function marketStall(plan, sx, sz, g, alongX, kind, P, living, awn, seed) {
  const hx = alongX ? 1 : 0, hz = alongX ? 0 : 1, goods = (STALL_GOODS[kind] || STALL_GOODS.produce).map(n => B[n]).filter(v => v !== undefined), ph = 3 + (H(sx, 1, sz, seed) < 0.3 ? 1 : 0);
  plan.op(sx - 1 - hx, g, sz - 1 - hz, sx + 1 + hx, g + ph + 1, sz + 1 + hz, c => {
    for (const [a2, b2] of [[-1 - hx, -1 - hz], [1 + hx, -1 - hz], [-1 - hx, 1 + hz], [1 + hx, 1 + hz]]) for (let q = 1; q <= ph; q++) c.set(sx + a2, g + q, sz + b2, P.W.fence);
    for (let a2 = -1 - hx; a2 <= 1 + hx; a2++) for (let b2 = -1 - hz; b2 <= 1 + hz; b2++) if (living || H(sx + a2, 4, sz + b2, seed) > 0.45) c.set(sx + a2, g + ph + 1, sz + b2, ((a2 + b2 + 10) & 1) ? awn : B.white_wool ?? awn);
    for (let t = -1; t <= 1; t++) { const x = sx + t * hx, z = sz + t * hz; c.set(x, g + 1, z, P.W.slab); if (living && goods.length) c.set(x, g + 2, z, goods[(t + 1 + Math.floor(H(x, 5, z, seed) * goods.length)) % goods.length]); }
    // crates and baskets round it
    if (living) for (const [a2, b2] of [[2 + hx, 0], [-2 - hx, 0]]) if (H(sx + a2, 6, sz + b2, seed) < 0.5) c.soft(sx + (alongX ? a2 : 0), g + 1, sz + (alongX ? 0 : a2), H(sx, 7, sz, seed) < 0.5 ? B.barrel : P.W.planks);
  }, 2);
}
