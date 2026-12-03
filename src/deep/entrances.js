// The ways down: a few surface places hide a crypt stair that goes all the way to the Deep. Rare and unannounced:
// a ring of old stone in the grass a few steps from a wayside shrine, outside a castle's walls, by a hall or a ruin,
// with two worn posts and a lintel over a narrow spiral stair. It winds down through the rock, the caves and the
// underworld, through the bedrock floor of the world, and on past every level of the Deep (a door on each) to its
// foot somewhere below y -3200.
// Hosts come from the structure cells (structures.js _cell): wayside (112), landmark (640), ruin (3000).
import { hash3 } from '../noise.js';
import { SITE_RULES } from '../siterules.js';
import { cacheOf, levelFloor } from './plan.js';

const HOSTS = [
  // type, cell, kinds -> [chance, distance from the site centre (r = the site's radius)]
  ['wayside', 112, { shrine: [0.12, () => 7], castle: [0.45, r => r + 9], hall: [0.25, () => 12], tower: [0.06, () => 10] }],
  ['landmark', 640, { castle: [0.4, r => r + 12], manor: [0.12, r => r + 6] }],
  ['ruin', 3000, { '*': [0.7, r => (r || 16) + 5] }],
];
export const ENTRANCE_A = 2;

function hostEntrance(g, type, gx, gz, kinds) {
  const C = cacheOf(g).ent, key = type + gx + ',' + gz;
  if (C.has(key)) return C.get(key);
  let e = null;
  try {
    const s = g.st && g.st._cell(type, gx, gz);
    const rule = s && (kinds[s.kind] || kinds['*']);
    if (rule && hash3(gx, 3, gz, (g.seed | 0) + 76001 + type.length) < rule[0]) e = placeMouth(g, s, rule[1](s.r || 16), type, gx, gz);
  } catch (err) { e = null; }
  if (C.size > 20000) C.clear();
  C.set(key, e);
  return e;
}
// a dry, level spot at that distance from the site (eight tries round it)
function placeMouth(g, s, dist, type, gx, gz) {
  const a0 = hash3(gx, 5, gz, (g.seed | 0) + 76003) * 6.283;
  for (let t = 0; t < 8; t++) {
    const a = a0 + t * 0.785, x = Math.round(s.x + Math.cos(a) * dist), z = Math.round(s.z + Math.sin(a) * dist);
    const c = g.col(x, z); if (c.water >= 0 || c.h < 60) continue;
    let lo = c.h, hi = c.h;
    for (const [ox, oz] of [[-3, -3], [3, -3], [-3, 3], [3, 3], [0, 4], [4, 0], [0, -4], [-4, 0]]) { const h = g.col(x + ox, z + oz).h; lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (hi - lo > 3) continue;
    const foot = 135 + Math.floor(hash3(gx, 7, gz, (g.seed | 0) + 76005) * 120);
    return { kind: 'entrance', host: s.kind || type, hostType: type, hx: s.x, hz: s.z, x, z, a: ENTRANCE_A, yTop: c.h, yBot: levelFloor(foot), ph: 0, doors: true, wall: 'stone_bricks', mouth: true, church: SITE_RULES.v >= 4, id: (gx * 48611 + gz * 96769 + type.length) | 0 };
  }
  return null;
}
// entrance shafts whose column touches the box (x0..x1, z0..z1)
export function entrancesNear(g, x0, z0, x1, z1) {
  const out = [];
  for (const [type, S, kinds] of HOSTS) {
    const pad = type === 'landmark' ? 200 : type === 'ruin' ? 120 : 40;
    for (let gx = Math.floor((x0 - pad) / S); gx <= Math.floor((x1 + pad) / S); gx++) for (let gz = Math.floor((z0 - pad) / S); gz <= Math.floor((z1 + pad) / S); gz++) {
      const e = hostEntrance(g, type, gx, gz, kinds);
      const m = e && (e.church ? 7 : e.a + 3);
      if (e && e.x + m >= x0 && e.x - m <= x1 && e.z + m >= z0 && e.z - m <= z1) out.push(e);
    }
  }
  return out;
}
// the nearest ways down to (x, z) within r blocks (dev tools, tests, the /locate command)
export function entrancesAround(g, x, z, r) {
  return entrancesNear(g, x - r, z - r, x + r, z + r).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
}
