// Beauty (Leif 2026-11-28: "scatter them with vegetation and beautiful gardens and parks and structures for beauty: statues,
// and a lot more; bridges"): lamp posts, benches, flower beds, hedgerows, procedural block statues (knights, kings, horses,
// beasts, gargoyles, obelisks), fountains, parks, bridges, ornamental trees, gazebos, lanes, and wells whose 2x2 pool at the
// bottom refills for ever (the two-source rule, src/fluids.js). Every op reads only the voxel it writes (c.soft / c.get on
// the same cell) and finds its ground through c.ground, so any cut of the world gives the same blocks. Styles: style.js.
import { BY_NAME as B } from '../blocks.js';
import { DIRS, H } from './core.js';
import { pickAt } from './style.js';

const STAIR = (base, d) => base + d;   // stair bases: oak 100, cobble 104, brick 108 (palette.js)
const OAK_STAIR = 100, COB_STAIR = 104;

// ---- a lamp post: a post with a lantern; variants by hash: plain, tall with an arm and a chain, a stone pillar, a double arm ----
export function lampPost(plan, x, z, S, salt, o = {}) {
  const v = o.variant ?? Math.floor(H(x, 41, z, salt) * 4), lamp = S.lamp || (S.evil ? 0 : B.torch), post = S.lampPost, chain = B.iron_chain ?? post;
  const dir = o.dir ?? Math.floor(H(x, 42, z, salt) * 4), [dx, dz] = DIRS[dir];
  plan.op(x - 1, -64, z - 1, x + 1, 400, z + 1, c => {
    const g = c.ground(x, z); if (c.wet(x, z)) return;
    const put = (a, q, b2, v2) => c.soft(a, g + q, b2, v2);
    if (v === 0) { put(x, 1, z, post); put(x, 2, z, post); put(x, 3, z, lamp); }
    else if (v === 1) { for (let q = 1; q <= 4; q++) put(x, q, z, post); put(x + dx, 4, z + dz, post); put(x + dx, 3, z + dz, chain); put(x + dx, 2, z + dz, lamp); }
    else if (v === 2) { put(x, 1, z, S.statue?.plinth ?? S.wall); put(x, 2, z, S.wall); put(x, 3, z, S.wall); put(x, 4, z, lamp); }
    else { for (let q = 1; q <= 4; q++) put(x, q, z, post); for (const s of [1, -1]) { put(x + dx * s, 4, z + dz * s, post); put(x + dx * s, 3, z + dz * s, lamp); } }
    if (S.evil && S.skull && H(x, 43, z, salt) < 0.5) put(x, v === 2 ? 5 : v === 0 ? 4 : 5, z, S.skull);   // a skull on the dark's lamps
  }, 2);
}

// ---- a bench facing dir (a wayside bench block where there is one, else a pair of stairs) ----
export function bench(plan, x, z, dir, S, salt) {
  const [dx, dz] = DIRS[dir], alongX = dz !== 0;
  plan.op(x - 1, -64, z - 1, x + 1, 400, z + 1, c => {
    const g = c.ground(x, z); if (c.wet(x, z)) return;
    const blk = B.wayside_bench ?? STAIR(S.evil ? COB_STAIR : OAK_STAIR, [1, 0, 3, 2][dir]);
    c.soft(x, g + 1, z, blk); c.soft(x + (alongX ? 1 : 0), g + 1, z + (alongX ? 0 : 1), blk);
    void dx;
  }, 2);
}

// ---- a flower bed: a kerb of slabs (or a low wall) round raised beds of blossom; peasants plant flowers straight in the earth; evil: blighted earth, dead shrubs and bones ----
export function flowerBed(plan, x0, z0, x1, z1, S, salt, o = {}) {
  plan.op(x0, -64, z0, x1, 400, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
    if (c.wet(x, z)) return;
    const g = c.ground(x, z), edge = x === x0 || x === x1 || z === z0 || z === z1, u = H(x, 44, z, salt);
    if (S.evil) { c.set(x, g, z, pickAt(S.ground, x, 1, z, salt) || B.coarse_dirt); if (!edge && u < 0.4) c.soft(x, g + 1, z, u < 0.08 ? pickAt(S.bones, x, 2, z, salt) : pickAt(S.deadPlants, x, 3, z, salt)); else if (edge && u < 0.3) c.soft(x, g + 1, z, S.wall); return; }
    if (edge && !S.peasant) { c.soft(x, g + 1, z, S.royal ? (S.statue.plinth ?? B.stone_slab) : (B.stone_slab ?? S.wall)); return; }
    if (edge) { if (u < 0.6) c.soft(x, g + 1, z, S.fence); return; }
    if (S.beds.length && !S.peasant && (o.raised ?? true)) { const bed = S.beds[Math.floor(H(x >> 1, 45, z >> 1, salt) * S.beds.length)]; c.soft(x, g + 1, z, bed); }
    else if (u < (S.living ? 0.85 : 0.4)) c.soft(x, g + 1, z, pickAt(S.flowers, x, 46, z, salt));
  }), 2);
}

// ---- a hedgerow along a polyline: leaves one or two high, a gap now and then (a gate), topiary balls at the ends in royal places ----
export function hedge(plan, pts, S, salt, o = {}) {
  if (!S.hedge || pts.length < 2) return;
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const cells = [];
  for (let k = 0; k + 1 < pts.length; k++) { const [ax, az] = pts[k], [bx, bz] = pts[k + 1], n = Math.max(Math.abs(bx - ax), Math.abs(bz - az), 1); for (let t = 0; t < n; t++) cells.push([Math.round(ax + (bx - ax) * t / n), Math.round(az + (bz - az) * t / n)]); }
  cells.push(pts[pts.length - 1]);
  plan.op(x0, -64, z0, x1, 400, z1, c => {
    cells.forEach(([x, z], i) => {
      if (c.wet(x, z)) return;
      const g = c.ground(x, z), gap = o.gapEvery && i % o.gapEvery === (o.gapEvery >> 1);
      if (gap) return;
      if (!S.living && H(x, 47, z, salt) < 0.35) { c.soft(x, g + 1, z, pickAt(S.plants, x, 48, z, salt)); return; }
      c.soft(x, g + 1, z, S.hedge);
      if (S.hedgeTall >= 2 && (o.tall || H(x >> 2, 49, z >> 2, salt) < 0.6)) c.soft(x, g + 2, z, S.hedge);
      if (S.royal && (i === 0 || i === cells.length - 1)) { c.soft(x, g + 2, z, S.hedge); c.soft(x, g + 3, z, S.hedge); }   // topiary at the ends
    });
  }, 2);
}

// ---- statues: block figures on a plinth. kinds: knight, king, horse, beast (a hound / wyrm), gargoyle, obelisk, bust, monolith.
// facing: dir the figure looks toward. Recorded in plan.statues for the report. ----
export const STATUE_KINDS = ['knight', 'king', 'horse', 'beast', 'gargoyle', 'obelisk', 'bust', 'monolith'];
export function statue(plan, x, z, S, kind, facing, salt, o = {}) {
  const T = plan.T, y = o.y ?? T.ground(x, z), M = S.statue, [fx, fz] = DIRS[facing], sx = fz !== 0 ? 1 : 0, sz = fx !== 0 ? 1 : 0;   // s: sideways
  (plan.objects || (plan.objects = [])).push({ kind: 'statue', sub: kind, x, y, z, r: kind === 'horse' || kind === 'beast' ? 3 : 2, evil: !!(o.dark || S.evil) });   // a notable object with a story (src/magic/objectlore.js)
  const main = o.dark || S.evil ? M.dark || M.main : M.main, trim = M.trim, plinth = M.plinth ?? trim, gold = M.gold || trim, eye = M.eye;
  const R = kind === 'horse' || kind === 'beast' ? 2 : 1, bh = kind === 'obelisk' || kind === 'monolith' ? 1 : 2;
  const cells = [];   // [dx, dy, dz, block] relative to (x, y, z), dy from the plinth top
  const add = (a, q, b2, v) => { if (v) cells.push([a, q, b2, v]); };
  // plinth: 3x3 (or 5x5 for mounts), stepped
  for (let a = -R; a <= R; a++) for (let b2 = -R; b2 <= R; b2++) { add(a, 0, b2, plinth); if (bh > 1 && Math.abs(a) < R && Math.abs(b2) < R) add(a, 1, b2, trim); }
  const top = bh;   // first figure block height
  const fwd = (k, q, s = 0, v) => add(fx * k + sx * s, q, fz * k + sz * s, v);   // k forward, s sideways
  switch (kind) {
    case 'knight': {   // legs, torso, helmet; a shield (banner) on the left arm, a sword (fence) in the right, a plume
      for (let q = 0; q < 2; q++) fwd(0, top + q, 0, main);
      fwd(0, top + 2, 0, main); fwd(0, top + 3, 0, main); fwd(0, top + 4, 0, trim);   // body, head
      fwd(0, top + 2, -1, main); fwd(0, top + 2, 1, main);                              // shoulders
      fwd(1, top + 2, -1, S.banner(fz !== 0)); fwd(0, top + 3, 1, S.fence); fwd(0, top + 5, 0, S.evil ? (S.soulFire || trim) : (B.red_wool ?? trim));   // shield, sword, plume
      break;
    }
    case 'king': {   // a seated figure: throne back, body, head with a gold crown, a cape in the banner colour
      for (let q = 0; q < 3; q++) fwd(-1, top + q, 0, trim); fwd(-1, top, -1, trim); fwd(-1, top, 1, trim);
      fwd(0, top, 0, main); fwd(0, top + 1, 0, main); fwd(0, top + 2, 0, main); fwd(0, top + 3, 0, gold);
      fwd(0, top + 1, -1, S.wool); fwd(0, top + 1, 1, S.wool); fwd(1, top, 0, main); fwd(1, top + 1, 1, S.fence);   // cape, knees, sceptre
      break;
    }
    case 'horse': case 'beast': {   // four legs, a long body, a raised head; the beast has horns and soul-lit eyes
      const L = kind === 'horse' ? 3 : 4;
      for (const k of [-1, L - 2]) for (const s of [-1, 1]) fwd(k, top, s, main);           // legs
      for (let k = -1; k < L - 1; k++) for (const s of [-1, 0, 1]) fwd(k, top + 1, s, main); // body
      fwd(L - 1, top + 2, 0, main); fwd(L - 1, top + 3, 0, main); fwd(L, top + 3, 0, kind === 'beast' ? trim : main);   // neck, head
      fwd(-2, top + 1, 0, kind === 'horse' ? S.fence : main);                               // tail
      if (kind === 'horse') { for (let k = 0; k < L - 1; k++) fwd(k, top + 2, 0, k === 0 ? S.carpet : 0); fwd(L - 1, top + 4, 0, S.fence); }   // saddle cloth, mane
      else { for (const s of [-1, 1]) fwd(L - 1, top + 4, s, S.skull || trim); if (eye) fwd(L + 1, top + 3, 0, eye); }   // horns, a burning eye
      break;
    }
    case 'gargoyle': {   // a crouched winged thing on a tall pillar
      for (let q = 0; q < 3; q++) fwd(0, top + q, 0, trim);
      fwd(0, top + 3, 0, main); fwd(1, top + 3, 0, main); fwd(1, top + 4, 0, main); for (const s of [-1, 1]) { fwd(0, top + 4, s, main); fwd(-1, top + 5, s, main); }
      if (eye) fwd(2, top + 4, 0, eye);
      break;
    }
    case 'obelisk': { const hgt = o.h ?? 6 + Math.floor(H(x, 51, z, salt) * 4); for (let q = 0; q < hgt; q++) fwd(0, top + q, 0, q === hgt - 1 ? gold : q % 3 === 2 ? trim : main); break; }
    case 'monolith': { const hgt = o.h ?? 5 + Math.floor(H(x, 52, z, salt) * 3); for (let q = 0; q < hgt; q++) { fwd(0, top + q, 0, main); if (q < hgt - 2) fwd(0, top + q, 1, main); } if (eye) fwd(1, top + hgt - 2, 0, eye); break; }
    default: fwd(0, top, 0, trim); fwd(0, top + 1, 0, main); fwd(0, top + 2, 0, S.evil ? (S.skull || main) : main);   // a bust on a column
  }
  let dy1 = 0; for (const c of cells) dy1 = Math.max(dy1, c[1]);
  const ex = R + 3, lantern = S.lamp;
  plan.op(x - ex, y - 40, z - ex, x + ex, y + dy1 + 2, z + ex, c => {
    // plinth footing to the ground, the figure above
    for (let a = -R; a <= R; a++) for (let b2 = -R; b2 <= R; b2++) { const g = c.ground(x + a, z + b2); for (let q = Math.max(g + 1, y - 40); q < y; q++) c.set(x + a, q, z + b2, plinth); }
    for (const [a, q, b2, v] of cells) if (S.living || H(x + a, q, z + b2, salt + 3) > 0.12) c.set(x + a, y + q, z + b2, v); else c.set(x + a, y + q, z + b2, 0);
    for (let a = -R; a <= R; a++) for (let b2 = -R; b2 <= R; b2++) for (let q = dy1 + 1; q <= dy1 + 2; q++) c.set(x + a, y + q, z + b2, 0);
    // lanterns at the plinth corners (royal and good places), bone piles at the dark's feet
    if (lantern && !S.evil && !S.peasant) for (const [a, b2] of [[-R - 1, -R - 1], [R + 1, R + 1]]) { const g = c.ground(x + a, z + b2); c.soft(x + a, g + 1, z + b2, S.lampPost); c.soft(x + a, g + 2, z + b2, lantern); }
    if (S.evil) for (const [a, b2] of [[-R - 1, 0], [R + 1, 1], [0, R + 1]]) if (H(x + a, 1, z + b2, salt) < 0.6) { const g = c.ground(x + a, z + b2); c.soft(x + a, g + 1, z + b2, pickAt(S.bones, x + a, 2, z + b2, salt)); }
  }, 2);
  (plan.statues || (plan.statues = [])).push({ kind, x, y, z, facing });
  return { x, y, z, r: R + 1, top: y + dy1 };
}

// ---- a fountain: a basin ring of radius r round a 2x2 (or wider) pool of water (infinite: the two-source rule), a column with a
// bowl above it, tiered in royal places; the dark's fountain is dry, with soul fire in the bowl and bones in the basin ----
export function fountainAt(plan, x, z, r, S, salt, o = {}) {
  const T = plan.T, y = o.y ?? T.ground(x, z), M = S.statue, rim = M.plinth ?? S.wall, inner = M.trim, shape = Math.floor(H(x, 53, z, salt) * 3), tiers = S.royal ? 2 : 1;
  (plan.objects || (plan.objects = [])).push({ kind: 'well', sub: 'fountain', x, y, z, r: r + 1, evil: !!S.evil });
  const inside = (a, b2, rr) => shape === 0 ? a * a + b2 * b2 <= (rr + 0.4) ** 2 : shape === 1 ? Math.max(Math.abs(a), Math.abs(b2)) <= rr : Math.abs(a) + Math.abs(b2) <= rr * 1.4 && Math.max(Math.abs(a), Math.abs(b2)) <= rr;
  const water = S.evil ? 0 : (S.living ? B.water : (H(x, 54, z, salt) < 0.5 ? B.water : 0));
  plan.op(x - r - 1, y - 40, z - r - 1, x + r + 1, y + tiers * 2 + 4, z + r + 1, c => {
    for (let a = -r; a <= r; a++) for (let b2 = -r; b2 <= r; b2++) {
      if (!inside(a, b2, r)) continue;
      const g = c.ground(x + a, z + b2); for (let q = Math.max(g + 1, y - 40); q < y; q++) c.set(x + a, q, z + b2, rim);
      const isRim = !inside(a, b2, r - 1);
      c.set(x + a, y, z + b2, isRim ? rim : inner);
      if (isRim) { c.set(x + a, y + 1, z + b2, (a === 0 || b2 === 0) && S.royal ? inner : (B.stone_slab ?? rim)); c.set(x + a, y + 2, z + b2, 0); }
      else { c.set(x + a, y + 1, z + b2, water || (S.evil && H(x + a, 55, z + b2, salt) < 0.3 ? pickAt(S.bones, x + a, 1, z + b2, salt) : (water ? water : (H(x + a, 56, z + b2, salt) < 0.4 ? B.gravel : B.mossy_cobblestone)))); c.set(x + a, y + 2, z + b2, 0); }
    }
    // the column and its bowl(s)
    const colH = 2 + (tiers - 1) * 2;
    for (let q = 1; q <= colH; q++) c.set(x, y + q, z, S.wall);
    for (let t = 0; t < tiers; t++) { const q = y + 2 + t * 2; for (const [a, b2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(x + a, q, z + b2, t === tiers - 1 ? (B.stone_slab ?? rim) : inner); }
    c.set(x, y + colH + 1, z, S.evil ? (S.soulFire || 0) : (water ? B.water : (S.lamp || 0)));
  }, 2);
  (plan.fountains || (plan.fountains = [])).push({ x, y, z, r });
}

// ---- a small ornamental or orchard tree: a trunk and a rounded crown; the dark's trees are dead (bare, forked) ----
export function tree(plan, x, z, S, salt, kind = 'round') {
  const h = 3 + Math.floor(H(x, 57, z, salt) * 3), log = S.treeLog, leaf = S.treeLeaf, fruit = kind === 'fruit';
  plan.op(x - 2, -64, z - 2, x + 2, 400, z + 2, c => {
    if (c.wet(x, z)) return;
    const y = c.ground(x, z);
    for (let q = 1; q <= h; q++) c.soft(x, y + q, z, log);
    if (!leaf || S.evil) { for (const [a, b2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (H(x + a, 58, z + b2, salt) < 0.6) { c.soft(x + a, y + h, z + b2, log); if (H(x + a, 59, z + b2, salt) < 0.4) c.soft(x + a, y + h + 1, z + b2, log); } return; }
    for (let a = -2; a <= 2; a++) for (let b2 = -2; b2 <= 2; b2++) for (let q = h - 1; q <= h + 1; q++) {
      const d = Math.abs(a) + Math.abs(b2) + Math.max(0, q - h);
      if (d <= 2 + (q < h + 1 ? 1 : 0) && (a || b2 || q > h) && H(x + a, q, z + b2, salt + 60) < 0.85) c.soft(x + a, y + q, z + b2, leaf);
    }
    if (fruit && B.apple !== undefined) { /* apples are items; the crown stands for the fruit */ }
  }, 2);
}

// ---- a gazebo / pavilion: posts, a railing, a pyramid roof of slabs, a bench and a lantern inside ----
export function gazebo(plan, x, z, S, salt) {
  const T = plan.T, y = T.ground(x, z), r = 2, post = S.evil ? S.log : (S.royal ? S.wall : S.post), roofB = S.royal ? (B.stone_slab ?? S.slab) : S.slab;
  plan.op(x - r - 1, y - 20, z - r - 1, x + r + 1, y + 7, z + r + 1, c => {
    for (let a = -r; a <= r; a++) for (let b2 = -r; b2 <= r; b2++) {
      const g = c.ground(x + a, z + b2); for (let q = Math.max(g + 1, y - 20); q <= y; q++) c.set(x + a, q, z + b2, q === y ? (S.royal ? S.statue.plinth : S.planks) : S.rough(x + a, q, z + b2));
      const edge = Math.abs(a) === r || Math.abs(b2) === r, corner = Math.abs(a) === r && Math.abs(b2) === r;
      for (let q = 1; q <= 3; q++) c.set(x + a, y + q, z + b2, corner ? post : (edge && q === 1 && !(a === 0 || b2 === 0) ? S.fence : 0));
      c.set(x + a, y + 4, z + b2, roofB);
      if (Math.abs(a) <= 1 && Math.abs(b2) <= 1) c.set(x + a, y + 5, z + b2, roofB);
    }
    c.set(x, y + 6, z, S.royal ? (S.statue.gold || roofB) : roofB); c.set(x, y + 3, z, S.lamp || 0);
    c.set(x - 1, y + 1, z, B.wayside_bench ?? S.slab); c.set(x + 1, y + 1, z, B.wayside_bench ?? S.slab);
    for (let q = 1; q <= 3; q++) c.set(x, y + q, z + r, 0);   // the way in
  }, 1);
}

// ---- a park: lawn in a hedged (or walled) rectangle, a cross or ring of gravel walks, flower beds in the quarters, a statue or a
// fountain at the centre, trees at the corners, benches and lamps along the walks. The dark's park is a field of stakes:
// blighted ground, bones, cages, soul fires, gallows, black banners. ----
export function park(plan, cx, cz, rx, rz, S, salt, o = {}) {
  const T = plan.T, x0 = cx - rx, z0 = cz - rz, x1 = cx + rx, z1 = cz + rz, ring = H(cx, 61, cz, salt) < 0.4;
  // a royal garden walk (ref 07): worn flagstone walks inside a stone balustrade on capped posts, posts flanking the gaps
  const bal = !!S.royal && !S.evil && B.stone_balustrade !== undefined;
  const walk = (x, z) => { const dx = x - cx, dz = z - cz; if (ring) { const e = (dx / rx) ** 2 + (dz / rz) ** 2; return (e > 0.3 && e < 0.5) || Math.abs(dx) <= 1 || Math.abs(dz) <= 1; } return Math.abs(dx) <= 1 || Math.abs(dz) <= 1; };
  // ground: walks, lawn, blight
  plan.op(x0, -64, z0, x1, 400, z1, c => c.cols(x0, z0, x1, z1, (x, z) => {
    if (c.wet(x, z)) return;
    const g = c.ground(x, z), edge = x === x0 || x === x1 || z === z0 || z === z1, dx = x - cx, dz = z - cz;
    for (let q = g + 1; q <= g + 3; q++) { const v = c.get(x, q, z); if (v > 0 && CLEAR().has(v)) c.set(x, q, z, 0); }
    if (S.evil) { if (H(x >> 1, 62, z >> 1, salt) < 0.8) c.set(x, g, z, pickAt(S.ground, x, 63, z, salt) || B.coarse_dirt); }
    if (edge) { const gap = Math.abs(dx) <= 1 && Math.abs(dz) === rz || Math.abs(dz) <= 1 && Math.abs(dx) === rx; if (!gap) c.soft(x, g + 1, z, S.evil ? (H(x, 64, z, salt) < 0.5 ? S.fence : (S.cage || S.fence)) : bal ? ((dx + dz) % 4 === 0 || (Math.abs(dx) === rx && Math.abs(dz) === rz) || Math.abs(dx) === 2 && Math.abs(dz) === rz || Math.abs(dz) === 2 && Math.abs(dx) === rx ? B.balustrade_post : B.stone_balustrade) : S.hedge || S.fence); return; }
    if (walk(x, z)) { if (bal && H(x, 65, z, salt) < 0.8) { c.set(x, g, z, B.flagstone); return; } c.set(x, g, z, H(x, 65, z, salt) < S.pathMix[0] ? S.path[0] : H(x, 66, z, salt) < S.pathMix[1] ? S.path[1] : S.path[2]); return; }
    if (S.evil) { const u = H(x, 67, z, salt); if (u < 0.05) c.soft(x, g + 1, z, pickAt(S.bones, x, 68, z, salt)); else if (u < 0.09 && S.soulFire) c.soft(x, g + 1, z, S.soulFire); else if (u < 0.3) c.soft(x, g + 1, z, pickAt(S.deadPlants, x, 69, z, salt)); else if (u < 0.33) { c.soft(x, g + 1, z, S.post); c.soft(x, g + 2, z, S.post); c.soft(x, g + 3, z, S.skull || S.post); } return; }   // stakes with skulls
    if (!S.living && H(x, 70, z, salt) < 0.3) c.soft(x, g + 1, z, pickAt(S.plants.concat(S.flowers), x, 71, z, salt));
  }), 1);
  // beds in the quarters (not the dark's), trees at the corners, benches and lamps by the walks
  const qx = Math.max(2, (rx - 3) >> 1), qz = Math.max(2, (rz - 3) >> 1);
  if (!S.evil && rx >= 5 && rz >= 5) for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const bx = cx + sx * (2 + qx), bz = cz + sz * (2 + qz); if (H(bx, 72, bz, salt) < 0.75) flowerBed(plan, bx - Math.min(2, qx - 1), bz - Math.min(2, qz - 1), bx + Math.min(2, qx - 1), bz + Math.min(2, qz - 1), S, salt); }
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) if (H(sx, 73, sz, salt + cx) < 0.8) tree(plan, cx + sx * (rx - 2), cz + sz * (rz - 2), S, salt + 7);
  for (const [a, b2, d] of [[-rx + 2, 2, 0], [rx - 2, -2, 1], [2, -rz + 2, 2], [-2, rz - 2, 3]]) { if (S.evil) continue; if (H(a, 74, b2, salt) < 0.7) bench(plan, cx + a, cz + b2, d, S, salt); }
  for (const [a, b2] of [[-rx, -2], [rx, 2], [-2, -rz], [2, rz]]) if (S.lamp) lampPost(plan, cx + a, cz + b2, S, salt);
  // the centre
  const u = H(cx, 75, cz, salt);
  let centre;
  if (S.evil) { centre = statue(plan, cx, cz, S, u < 0.35 ? 'monolith' : u < 0.6 ? 'gargoyle' : u < 0.8 ? 'beast' : 'knight', Math.floor(u * 4), salt); gallows(plan, cx + rx - 3, cz - rz + 3, S, salt); }
  else if (u < 0.45 && rx >= 4) { fountainAt(plan, cx, cz, Math.min(3, rx - 2), S, salt); centre = { kind: 'fountain' }; }
  else centre = statue(plan, cx, cz, S, S.royal ? (u < 0.7 ? 'king' : 'horse') : (u < 0.6 ? 'knight' : u < 0.8 ? 'obelisk' : 'bust'), Math.floor(H(cx, 76, cz, salt) * 4), salt);
  if (o.gazebo ?? (rx >= 7 && rz >= 7 && !S.evil && H(cx, 77, cz, salt) < 0.5)) gazebo(plan, cx + rx - 4, cz + rz - 4, S, salt);
  (plan.parks || (plan.parks = [])).push({ x: cx, z: cz, rx, rz, evil: !!S.evil });
  return centre;
}

// ---- the gallows: two posts, a beam, a chain; bones below ----
export function gallows(plan, x, z, S, salt) {
  plan.op(x - 2, -64, z - 1, x + 2, 400, z + 1, c => { const g = c.ground(x, z); if (c.wet(x, z)) return; for (const a of [-1, 1]) for (let q = 1; q <= 4; q++) c.soft(x + a, g + q, z, S.log); c.soft(x, g + 4, z, S.log); c.soft(x, g + 3, z, B.iron_chain ?? S.fence); c.soft(x, g + 2, z, S.skull || 0); c.soft(x + 2, g + 1, z, pickAt(S.bones, x, 1, z, salt)); c.soft(x, g, z, B.gravel); }, 2);
}

// ---- a bridge from a to b (straight, axis-aligned preferred): a plank or stone deck one above the water, rising to an arch in the
// middle, rails on both sides, pillars to the river bed every few blocks, a lamp at each end. Only over water columns; the banks
// get a step. Returns the deck points or null when no water lies between. ----
export function bridge(plan, ax, az, bx, bz, S, salt, o = {}) {
  const T = plan.T, n = Math.max(Math.abs(bx - ax), Math.abs(bz - az), 1), pts = [];
  let wl = -1, wetN = 0;
  for (let t = 0; t <= n; t++) { const x = Math.round(ax + (bx - ax) * t / n), z = Math.round(az + (bz - az) * t / n), w = T.water(x, z); pts.push([x, z]); if (w > T.ground(x, z)) { wetN++; wl = Math.max(wl, w); } }
  if (wetN < 2 || wl < 0) return null;
  // stone bridges: a deck of worn flags (the dark's in its black stone), stone balustrades between capped posts (ref 07)
  const flag = B.flagstone, stone = S.royal || S.evil || o.stone, deck = stone ? (S.evil || flag === undefined ? (S.evil ? S.stone : S.trim) : () => flag) : null, plank = S.planks
  const railAt = (i) => !stone ? S.fence : B.stone_balustrade === undefined ? S.wall : (i <= 1 || i >= n - 1 || i % 4 === 0 ? B.balustrade_post : B.stone_balustrade), alongX = Math.abs(bx - ax) >= Math.abs(bz - az);
  const rise = stone ? Math.min(2, Math.max(1, n >> 3)) : 1, y0 = wl + 1;
  const x0 = Math.min(ax, bx) - 1, x1 = Math.max(ax, bx) + 1, z0 = Math.min(az, bz) - 1, z1 = Math.max(az, bz) + 1;
  plan.op(x0, wl - 30, z0, x1, y0 + rise + 4, z1, c => {
    pts.forEach(([x, z], i) => {
      const t = i / n, h = Math.round(Math.sin(t * Math.PI) * rise), y = y0 + h, g = c.ground(x, z), w = c.T.water(x, z), wet = w > g;
      if (!wet && g >= y) return;   // the bank stands higher than the deck: the deck meets it
      for (const s of [-1, 0, 1]) {
        const px = alongX ? x : x + s, pz = alongX ? z + s : z, side = s !== 0;
        if (!side) { c.set(px, y, pz, deck ? deck(px, y, pz) : plank); c.set(px, y + 1, pz, 0); c.set(px, y + 2, pz, 0); c.set(px, y + 3, pz, 0); }
        else if (S.living || H(px, 78, pz, salt) < 0.7) { c.set(px, y, pz, deck ? deck(px, y, pz) : plank); c.set(px, y + 1, pz, railAt(i)); c.set(px, y + 2, pz, 0); }
        // the deck spans the water from bank to bank (nature first: the stream below stays open water); abutments on the banks only
        if (!wet && g < y - 1) for (let q = g + 1; q < y; q++) c.set(px, q, pz, stone ? deck(px, q, pz) : S.log);
      }
      if ((i === 1 || i === n - 1) && S.lamp) for (const s of [-1, 1]) { const px = alongX ? x : x + s, pz = alongX ? z + s : z; c.set(px, y + 2, pz, S.lamp); }
    });
  }, 1);
  (plan.bridges || (plan.bridges = [])).push({ a: [ax, az], b: [bx, bz], y: y0 });
  return pts;
}

// ---- a lane between two points: gently swaying, following the ground a step at a time (dirt fill below a rise), the style's path
// stone, cleared above, a lamp post every `lampEvery` cells where the style lights its ways. Nature first: never over water. ----
export function lane(plan, a, b, S, salt, o = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) return [];
  const n = Math.max(2, Math.ceil(L)), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, sway = o.sway ?? Math.min(3, L / 12);
  const pts = []; for (let k = 0; k <= n; k++) { const t = k / n, sw = Math.sin(t * Math.PI) * Math.sin(t * 5 + salt * 0.01) * sway; const p = [Math.round(a[0] + (b[0] - a[0]) * t - uz * sw), Math.round(a[1] + (b[1] - a[1]) * t + ux * sw)]; if (!pts.length || pts[pts.length - 1][0] !== p[0] || pts[pts.length - 1][1] !== p[1]) pts.push(p); }
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const wide = o.wide ?? 1, T = plan.T, yA = T.ground(a[0], a[1]);
  plan.op(x0 - 1, yA - 40, z0 - 1, x1 + 1, yA + 40, z1 + 1, c => {
    let prev = c.ground(pts[0][0], pts[0][1]);
    for (const [x, z] of pts) {
      if (c.T.water(x, z) > c.ground(x, z)) { continue; }
      const g = c.ground(x, z), t = Math.max(prev - 1, Math.min(prev + 1, g));
      for (let s = 0; s < wide; s++) {
        const px = Math.abs(ux) >= Math.abs(uz) ? x : x + s, pz = Math.abs(ux) >= Math.abs(uz) ? z + s : z;
        if (s && c.T.water(px, pz) > c.ground(px, pz)) continue;
        const gg = c.ground(px, pz);
        for (let q = gg + 1; q < t; q++) c.set(px, q, pz, B.dirt);
        const h = H(px, 79, pz, salt);
        c.set(px, t, pz, !S.living && h < 0.35 ? (B.grass ?? B.dirt) : h < S.pathMix[0] ? S.path[0] : h < S.pathMix[1] ? S.path[1] : S.path[2]);
        for (let q = t + 1; q <= t + 2; q++) { const v = c.get(px, q, pz); if (v > 0 && CLEAR().has(v)) c.set(px, q, pz, 0); }
      }
      prev = t;
    }
  }, 1);
  if (o.lampEvery && S.lamp) pts.forEach(([x, z], i) => { if (i % o.lampEvery === (o.lampEvery >> 1) && i > 1 && i < pts.length - 2) lampPost(plan, x + (Math.abs(ux) >= Math.abs(uz) ? 0 : 2), z + (Math.abs(ux) >= Math.abs(uz) ? 2 : 0), S, salt, { variant: 0 }); });
  return pts;
}

// ---- a well whose water never runs dry: a stone shaft one wide with a 2x2 pool at the bottom (two sources refill the drawn one),
// a kerb, and one of several heads (slab roof on posts, winch beam, stone cap, open with a bucket chain). The dark's wells are
// rimmed in black stone with bones on the kerb; peasant wells are a plank frame. ----
export function wellInfinite(plan, x, z, y, S, salt, o = {}) {
  (plan.objects || (plan.objects = [])).push({ kind: 'well', sub: 'well', x, y, z, r: 2, evil: !!S.evil });   // a notable object with a story (src/magic/objectlore.js)
  const deep = o.deep ?? 4 + Math.floor(H(x, 81, z, salt) * 5), head = o.head ?? Math.floor(H(x, 82, z, salt) * 4), postH = 2 + (H(x, 83, z, salt) < 0.5 ? 1 : 0);
  const kerb = S.evil ? S.trim : S.peasant ? S.planks : S.statue.plinth ?? S.trim, rough = S.rough, post = S.post, water = S.water;
  plan.op(x - 1, y - deep - 2, z - 1, x + 1, y + postH + 3, z + 1, c => {
    for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) {
      const rim = a || b2;
      for (let q = y - deep - 1; q <= y; q++) {
        const pool = q <= y - deep + 1 && a >= 0 && b2 >= 0;   // the 2x2 pool: the shaft cell and its +x / +z / +xz neighbours, two courses deep
        c.set(x + a, q, z + b2, pool || (!rim && q < y - 1) ? water : rim ? rough(x + a, q, z + b2) : 0);
      }
      c.set(x + a, y - deep - 2, z + b2, rough(x + a, y - deep - 2, z + b2));
      if (rim) c.set(x + a, y + 1, z + b2, kerb);
    }
    c.set(x, y, z, water); c.set(x, y + 1, z, 0);
    if (head === 0) { for (const [a, b2] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let q = 2; q <= postH + 1; q++) c.set(x + a, y + q, z + b2, post); c.box(x - 1, y + postH + 2, z - 1, x + 1, y + postH + 2, z + 1, S.slab); if (S.lamp) c.set(x, y + postH + 1, z, S.lamp); }
    else if (head === 1) { for (const a of [-1, 1]) for (let q = 2; q <= postH + 1; q++) c.set(x + a, y + q, z, post); for (let a = -1; a <= 1; a++) c.set(x + a, y + postH + 2, z, S.log); c.set(x, y + postH + 1, z, B.iron_chain ?? post); }
    else if (head === 2) { for (const [a, b2] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let q = 2; q <= postH + 1; q++) c.set(x + a, y + q, z + b2, S.wall); c.box(x - 1, y + postH + 2, z - 1, x + 1, y + postH + 2, z + 1, B.stone_slab ?? S.slab); c.set(x, y + postH + 2, z, kerb); }
    else { c.set(x, y + 2, z, B.iron_chain ?? post); c.set(x, y + 3, z, S.log); }
    if (S.evil && S.skull) c.set(x + 1, y + 2, z + 1, S.skull);
  }, 1);
  (plan.wells || (plan.wells = [])).push({ x, y, z, infinite: true });
}

let CLR = null;
export function CLEAR() {
  if (CLR) return CLR;
  CLR = new Set();
  for (const [n, id] of Object.entries(B)) if (/_leaves$|^tall_grass$|flower|^bluebell$|bush|sapling|^reeds$|^vine|^fern$|^wood_fern$|^meadow_daisy$|^wildflowers$|^withered_(shrub|grass)$|^snow_layer/.test(n) && !/planks|flowerbed/.test(n)) CLR.add(id);
  return CLR;
}
