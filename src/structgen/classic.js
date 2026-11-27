// Classic progression teachers under our names. The ruined gate (ruined-portal analogue): a broken rift
// gate frame of obsidian with weeping obsidian and missing pieces, so a player learns the frame's shape
// (4 wide x 5 high, inner 2 x 3) long before building one; ember stone and magma spill round it as if
// the other side burned through; sometimes a little lava; a chest with the classic ruined-portal loot.
// Variants by setting: standing, leaning, fallen flat, half buried (desert sand), sunken (ocean floor),
// overgrown (jungle, swamp), on a mountain ledge, and rarely a giant frame. Story: one of the gates the
// Sundering tore open; it went cold when the war ended.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, SKIP } from './core.js';
import { storyFor } from './story.js';
import { biomeGroup } from './palette.js';

export function planRuinedGate(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8101, seed);
  const biome = T.biome(site.x, site.z), group = biomeGroup(biome);
  plan.story = storyFor('ruined_gate', rng.sub(1), { biome });
  const wet = T.water(site.x, site.z) > T.ground(site.x, site.z);
  const variant = wet ? 'sunken' : group === 'desert' ? rng.wpick({ buried: 3, standing: 1, fallen: 1 }) : group === 'jungle' || group === 'wet' ? rng.wpick({ overgrown: 3, leaning: 1 }) : biome.includes('peaks') || group === 'north' ? rng.wpick({ ledge: 2, standing: 1, fallen: 1 }) : rng.wpick({ standing: 3, leaning: 2, fallen: 2 });
  const giant = rng.chance(0.05);
  const w = giant ? rng.int(6, 8) : 4, h = giant ? rng.int(7, 10) : 5;      // outer frame size
  const alongX = rng.chance(0.5), cx = site.x, cz = site.z, g = T.ground(cx, cz);
  const missing = rng.range(0.15, 0.4), weep = rng.range(0.1, 0.3), lean = variant === 'leaning';
  const base = variant === 'buried' ? g - Math.floor(h / 2) : variant === 'sunken' ? g : g + 1;
  plan.variant = variant; plan.giant = giant;
  site.r = Math.max(w, h) + 8;
  // the scorched ground: ember stone, magma, gravel, in a ragged patch
  const R = Math.max(w, h) + 3;
  plan.op(cx - R, g - 3, cz - R, cx + R, g + 2, cz + R, c => c.cols(cx - R, cz - R, cx + R, cz + R, (x, z) => {
    const d = Math.hypot(x - cx, z - cz) / R + H(x, 0, z, plan.id) * 0.35;
    if (d > 1) return;
    const gy = c.ground(x, z), u = H(x, 1, z, plan.id + 3);
    c.set(x, gy, z, u < 0.5 ? B.cinderstone : u < 0.62 ? B.magma_rock : u < 0.78 ? B.gravel : c.get(x, gy, z));
    if (d < 0.5 && H(x, 2, z, plan.id) < 0.25) c.set(x, gy - 1, z, B.cinderstone);
  }), 0);
  // the frame
  const cells = [];
  for (let a = 0; a < w; a++) for (let k = 0; k < h; k++) {
    if (!(a === 0 || a === w - 1 || k === 0 || k === h - 1)) continue;
    if ((a === 0 || a === w - 1) && (k === 0 || k === h - 1) && !giant && rng.chance(0.5)) continue;   // corners optional (as in the frame rule)
    cells.push([a - (w >> 1), k]);
  }
  plan.op(cx - w - 2, g - 12, cz - w - 2, cx + w + 2, g + h + 12, cz + w + 2, c => {
    for (const [a, k] of cells) {
      if (H(a, k, plan.id, 5) < missing) continue;
      let x, y, z;
      if (variant === 'fallen') { x = alongX ? cx + a : cx + k - (h >> 1); z = alongX ? cz + k - (h >> 1) : cz + a; y = c.ground(x, z) + 1; }
      else { const off = lean && k > 1 ? Math.floor(k / 3) : 0; x = alongX ? cx + a : cx + off; z = alongX ? cz + off : cz + a; y = base + k; }
      c.set(x, y, z, H(a, k, plan.id, 7) < weep ? (B.weeping_obsidian ?? B.obsidian) : B.obsidian);
    }
    // fallen pieces nearby, the inside clear of earth
    for (let i = 0; i < 4; i++) { const x = cx + Math.round((H(i, 1, plan.id, 9) - 0.5) * 8), z = cz + Math.round((H(i, 2, plan.id, 9) - 0.5) * 8); c.soft(x, c.ground(x, z) + 1, z, B.obsidian); }
    if (variant !== 'fallen') for (let a = 1; a < w - 1; a++) for (let k = 1; k < h - 1; k++) { const x = alongX ? cx + a - (w >> 1) : cx, z = alongX ? cz : cz + a - (w >> 1), y = base + k; if (y > c.ground(x, z) || variant === 'buried') c.set(x, y, z, variant === 'sunken' && y <= T.water(x, z) ? B.water : 0); }
  });
  // gold left in the ember stone (a block or two), lava in a pocket sometimes, vines on overgrown ones
  plan.op(cx - 5, g - 4, cz - 5, cx + 5, g + h + 2, cz + 5, c => {
    if (H(plan.id, 3, 3, 1) < 0.25) { const x = cx + 2, z = cz - 2; c.set(x, c.ground(x, z), z, B.gold_block); }
    if (!wet && H(plan.id, 4, 4, 1) < 0.3) { const x = cx - 3, z = cz + 3, gy = c.ground(x, z); c.set(x, gy, z, B.lava); c.set(x + 1, gy, z, B.magma_rock); c.set(x, gy, z + 1, B.magma_rock); }
    if (variant === 'overgrown') for (let k = 0; k < 6; k++) { const x = cx + Math.round((H(k, 5, plan.id, 1) - 0.5) * 6), z = cz + Math.round((H(k, 6, plan.id, 1) - 0.5) * 6); c.soft(x, c.ground(x, z) + 1, z, B.oak_leaves ?? 0); }
  }, 2);
  // the chest: classic ruined-gate loot (structures.js lootAt, CLASSIC_KINDS)
  const kx = cx + (alongX ? 0 : 3), kz = cz + (alongX ? 3 : 0), kg = T.ground(kx, kz);
  plan.op(kx, kg + 1, kz, kx, kg + 1, kz, c => c.set(kx, kg + 1, kz, B.chest), 2);
  plan.mark(kx, kg + 1, kz, { t: 'chest', table: 'ruined_gate', kind: 'ruined_gate' });
  return plan;
}

// ---------- ocean ruins (cold: stone brick; warm: sandstone), small or big, classic 20-chunk spacing ----------
// Story: harbour towns the rising water took after the Sundering broke the sea walls.
export function planOceanRuin(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8201, seed);
  const biome = T.biome(site.x, site.z), warm = biomeGroup(biome) === 'desert' || biomeGroup(biome) === 'savanna' || biomeGroup(biome) === 'jungle' || rng.chance(0.3);
  plan.story = storyFor('sunken', rng.sub(1), { biome, ruined: true });
  const big = rng.chance(0.3), n = big ? rng.int(3, 6) : 1, mats = warm ? [B.sandstone, B.cut_sandstone ?? B.sandstone, B.sandstone] : [B.stone_bricks, B.cracked_stone_bricks, B.mossy_stone_bricks];
  plan.variant = (warm ? 'warm' : 'cold') + (big ? '_big' : '_small');
  const rooms = [];
  for (let k = 0; k < n; k++) { const a = rng.f() * 6.283, d = k ? rng.int(8, 16) : 0; rooms.push([Math.round(site.x + Math.cos(a) * d), Math.round(site.z + Math.sin(a) * d), rng.int(2, big ? 5 : 4), rng.int(2, 5), rng.int(2, big ? 5 : 4), rng.pick(['box', 'box', 'round', 'apse'])]); }   // each room its own size, height and plan
  site.r = big ? 24 : 10;
  for (const [cx, cz, hw, wh, hd, shape] of rooms) {
    const inside = (x, z, a, b2) => shape === 'round' ? ((x - cx) / (a + 0.5)) ** 2 + ((z - cz) / (b2 + 0.5)) ** 2 <= 1 : shape === 'apse' ? (z - cz <= 0 ? Math.abs(x - cx) <= a : ((x - cx) / (a + 0.5)) ** 2 + ((z - cz) / (b2 + 0.5)) ** 2 <= 1) : Math.abs(x - cx) <= a && Math.abs(z - cz) <= b2;
    plan.op(cx - hw, -64, cz - hd, cx + hw, 400, cz + hd, c => c.cols(cx - hw, cz - hd, cx + hw, cz + hd, (x, z) => {
      if (!inside(x, z, hw, hd)) return;
      const g = c.ground(x, z), e = !inside(x, z, hw - 1, hd - 1), top = e ? Math.floor(wh * (0.4 + H(x, 1, z, plan.id) * 0.8)) : 0;
      c.set(x, g, z, mats[Math.floor(H(x, 0, z, plan.id + 1) * 3)]);
      for (let k = 1; k <= top; k++) if (H(x, k, z, plan.id + 2) > 0.25) c.set(x, g + k, z, mats[Math.floor(H(x, k, z, plan.id + 3) * 3)]);
      if (!e && H(x, 9, z, plan.id) < 0.15) c.set(x, g + 1, z, warm ? (B.loose_sand ?? B.sand) : (B.loose_gravel ?? B.gravel));   // brushable sand and gravel
      if (H(x, 5, z, plan.id) < 0.08) c.soft(x, g + 1, z, B.kelp ?? 0, true);
    }));
    if (rng.chance(big ? 0.6 : 0.5)) { const g = T.ground(cx, cz); plan.put(cx, g + 1, cz, B.chest); plan.mark(cx, g + 1, cz, { t: 'chest', table: big ? 'ocean_ruin_big' : 'ocean_ruin_small', kind: 'ocean_ruin' }); }
  }
  return plan;
}

// ---------- buried treasure: a chest under the beach sand; the charts in wrecks and ruins lead here ----------
export function planBuriedTreasure(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8301, seed);
  // parameters: where under the sand, how deep, and the signs above (a cross of stones, a driftwood log, bones, nothing)
  const x = site.x + rng.int(-2, 2), z = site.z + rng.int(-2, 2), g = T.ground(x, z), y = g - rng.int(2, 5);
  const sign = rng.wpick({ none: 2, cross: 2, log: 1.5, bones: 1, cairn: 1 }), arm = rng.int(1, 2), la = rng.int(0, 3), ll = rng.int(2, 4), lo = rng.int(-3, 3);
  plan.story = storyFor('shipwreck', rng.sub(1), { ruined: true });
  plan.op(x - 5, y, z - 5, x + 5, g + 3, z + 5, c => {
    c.set(x, y, z, B.chest); for (let q = y + 1; q <= g; q++) c.set(x, q, z, B.sand);
    // the dug-over sand above it: a patch of its own shape (the only sign some treasures have)
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if ((a || b) && H(x + a, 3, z + b, site.id) < 0.45 - Math.hypot(a, b) * 0.1) { const gg = c.ground(x + a, z + b); c.set(x + a, gg, z + b, B.loose_sand ?? B.sand); }
    if (sign === 'cross') for (let k = -arm; k <= arm; k++) { c.set(x + k, c.ground(x + k, z + k), z + k, B.gravel); c.set(x + k, c.ground(x + k, z - k), z - k, B.gravel); }
    else if (sign === 'log') { const [dx, dz] = [[1, 0], [0, 1], [1, 0], [0, 1]][la]; for (let k = 0; k < ll; k++) { const a = x + lo * dz + dx * k, b = z + lo * dx + dz * k; c.soft(a, c.ground(a, b) + 1, b, B.oak_log); } }
    else if (sign === 'bones') { for (let k = 0; k < 3; k++) { const a = x + Math.round((H(site.id, k, 1, 9) - 0.5) * 6), b = z + Math.round((H(site.id, k, 2, 9) - 0.5) * 6); c.soft(a, c.ground(a, b) + 1, b, B.bone_pile ?? B.gravel); } }
    else if (sign === 'cairn') { const a = x + lo, b = z - lo; c.soft(a, c.ground(a, b) + 1, b, B.cobblestone); if (arm > 1) c.soft(a, c.ground(a, b) + 2, b, B.cobblestone); }
  });
  plan.mark(x, y, z, { t: 'chest', table: 'buried_treasure', kind: 'buried_treasure' });
  site.r = 6; plan.treasure = [x, y, z];
  return plan;
}

// ---------- desert well: a sandstone basin with water and a little roof; brushable sand round it ----------
export function planDesertWell(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8401, seed), x = site.x + Math.floor(H(site.id, 1, 2, 13) * 7) - 3, z = site.z + Math.floor(H(site.id, 3, 4, 13) * 7) - 3, g = T.ground(x, z);
  plan.story = storyFor('desert_ruin', rng.sub(1), { ruined: true });
  // each well its own: depth, roof (slab canopy, flat stone, or none: fallen), a bucket left, sand drifts
  const depth = rng.int(2, 5), roofK = rng.wpick({ slab: 3, flat: 1, fallen: 1 }), drift = rng.range(0.2, 0.7), pr = rng.int(2, 3), ph = rng.int(2, 3), erode = rng.range(0.1, 0.4);
  plan.op(x - 4, g - 6, z - 4, x + 4, g + 5, z + 4, c => {
    for (let a = -pr; a <= pr; a++) for (let b = -pr; b <= pr; b++) { if ((Math.abs(a) === pr || Math.abs(b) === pr) && Math.abs(a) + Math.abs(b) > 2 && H(x + a, 4, z + b, plan.id) < erode) continue; c.set(x + a, g, z + b, B.sandstone); c.box(x + a, g + 1, z + b, x + a, g + 5, z + b, 0); }
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if ((Math.abs(a) === 3 || Math.abs(b) === 3) && H(x + a, 2, z + b, plan.id) < drift) c.soft(x + a, c.ground(x + a, z + b) + 1, z + b, B.sand);
    for (let q = g - depth; q < g - 2; q++) c.set(x, q, z, B.water);
    if (roofK === 'fallen') c.soft(x + 2, g + 1, z - 2, B.sandstone_slab ?? B.sandstone);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { if (a || b) c.set(x + a, g + 1, z + b, B.sandstone_slab ?? B.sandstone); }
    for (let q = g - 2; q <= g; q++) c.set(x, q, z, B.water);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (roofK !== 'fallen' || H(x + a, 3, z + b, plan.id) < 0.4) { for (let q = 2; q <= ph + 1; q++) c.set(x + a, g + q, z + b, B.sandstone); }
    if (roofK !== 'fallen') c.box(x - 1, g + ph + 2, z - 1, x + 1, g + ph + 2, z + 1, roofK === 'flat' ? B.sandstone : (B.sandstone_slab ?? B.sandstone));
    if (H(x, 7, z, plan.id) < 0.4) c.soft(x + 1, g + 1, z + 1, B.barrel);
    // the desert creeping back: sand heaped on the platform and against the kerb, its own drift every time
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const d = Math.max(Math.abs(a), Math.abs(b)); if (d < 2) continue; const hh = H(x + a, 9, z + b, plan.id + site.id); if (hh < drift * 0.55) { const gg = c.ground(x + a, z + b); const top = d <= pr ? g + 1 : gg + 1; c.soft(x + a, top, z + b, B.sand); if (hh < drift * 0.15) c.soft(x + a, top + 1, z + b, B.sand); } }
    for (const [a, b] of [[2, 0], [-2, 1], [0, -2]]) if (H(x + a, 1, z + b, plan.id) < 0.6) c.set(x + a, g - 1, z + b, B.loose_sand ?? B.sand);
  });
  site.r = 4;
  return plan;
}

// ---------- fossils: a buried skeleton of bone blocks (and sometimes coal where the flesh was) ----------
export function planFossil(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8501, seed), g = T.ground(site.x, site.z), y = g - rng.int(9, 22), along = rng.chance(0.5);
  const L = rng.int(6, 14), coal = rng.chance(0.3);
  // the beast: spine curve (amplitude, phase), rib span and spacing, a skull at one end, its own tilt
  const amp = rng.range(0, 1.8), ph = rng.f() * 6.283, ribK = rng.int(2, 4), ribEvery = rng.int(2, 3), skull = rng.chance(0.6), head = rng.pick([-1, 1]), tilt = rng.range(-0.25, 0.25);
  plan.op(site.x - L - 3, y - 6, site.z - L - 3, site.x + L + 3, y + 9, site.z + L + 3, c => {
    for (let t = -L / 2; t <= L / 2; t++) {
      const bend = Math.round(Math.sin(t / L * 3.1 + ph) * amp), yy = y + Math.round(t * tilt);
      const sx = along ? site.x + Math.round(t) : site.x + bend, sz = along ? site.z + bend : site.z + Math.round(t);
      c.set(sx, yy, sz, B.ancient_bone_block);                                                   // spine
      const kr = Math.max(1, ribK - (Math.abs(t) > L / 3 ? 1 : 0));
      if (Math.round(t) % ribEvery === 0 && Math.abs(t) < L / 2 - 1) for (let k = 1; k <= kr; k++) for (const sgn of [-1, 1]) {   // ribs
        const rx = along ? sx : sx + sgn * k, rz = along ? sz + sgn * k : sz, ry = yy + (k === kr ? -1 : k === 1 ? 1 : 2);
        if (H(rx, ry, rz, plan.id) > 0.15) c.set(rx, ry, rz, B.ancient_bone_block);
        if (coal && k === 2 && H(rx, 9, rz, plan.id) < 0.5) c.set(along ? sx : sx + sgn, yy + 1, along ? sz + sgn : sz, B.coal_ore);
      }
    }
    if (skull) { const e = head * Math.round(L / 2 + 1), cx = along ? site.x + e : site.x, cz = along ? site.z : site.z + e, cy = y + Math.round(e * tilt); for (let a = -1; a <= 1; a++) for (let b = 0; b <= 1; b++) for (let q = 0; q <= 1; q++) if (H(cx + a, cy + q, cz + b, plan.id + 3) > 0.3) c.set(along ? cx + b * head : cx + a, cy + q, along ? cz + a : cz + b * head, B.ancient_bone_block); }
  });
  site.r = L + 3;
  return plan;
}

// ---------- the ruined gate across a valley mouth (valley composition slot) ----------
// A curtain wall from one valley side to the other with a gatehouse of two towers in the middle and towers
// where the wall meets the slopes. The valley's lords held it; the story says how it fell: a breach on one
// side with its rubble fan, the portcullis down and broken, the bones of the last watch in the gate passage.
import { tower, curtain, levelSite as lvl, rubble as rub } from './arch.js';
import { makePalette, Decay } from './palette.js';
export function planValleyGate(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8601, seed);
  const biome = T.biome(site.x, site.z);
  const story = plan.story = storyFor('castle', rng.sub(1), { biome, ruined: true });
  story.living = false; story.age = 'ruined'; story.severity = Math.max(0.55, story.severity);
  const P = makePalette(rng.sub(2), biome, story, { stone: site.dark ? 'dusk' : undefined, roof: 'slate' }), D = new Decay(P, rng, story);
  const f = site.facing ?? 0, alongX = f >= 2, W = site.span || rng.int(18, 30), cx = site.x, cz = site.z;
  const gs = [];   // ground along the wall line
  for (let a = -W; a <= W; a += 3) gs.push(T.ground(alongX ? cx + a : cx, alongX ? cz : cz + a));
  gs.sort((a, b) => a - b);
  const y = gs[Math.floor(gs.length * 0.4)], h = rng.int(7, 10), gr = rng.int(3, 4);
  const at = a => alongX ? [cx + a, cz] : [cx, cz + a];
  // walls from the gate towers out to the slopes (the curtain's foundation follows the ground down)
  for (const sgn of [-1, 1]) {
    const [ax, az] = at(sgn * (2 + gr)), [bx, bz] = at(sgn * W);
    curtain(plan, { ax, az, bx, bz, out: f, y, h, t: 3, P, D, string: rng.int(3, h - 3), buttress: rng.pick([0, 6, 7]), slitEvery: 5 });
  }
  // the breach: on one side, a hole through the wall and its rubble fan outward
  const bs = rng.chance(0.5) ? 1 : -1, ba = bs * rng.int(Math.floor(W * 0.4), Math.floor(W * 0.8)), [bx, bz] = at(ba);
  D.hole(bx, y + h * 0.5, bz, 3 + story.severity * 2); D.hole(bx, y + h + 2, bz, 5);
  const [fx, fz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][f];
  rub(plan, bx + fx * 4, bz + fz * 4, 6, 50, [P.S.main[0], P.S.main[1], P.S.rough[0], B.gravel], P.seed + 21);
  // gate towers and the end towers on the slopes
  for (const a of [-(2 + gr), 2 + gr, -W, W]) {
    const [tx, tz] = at(a), end = Math.abs(a) === W;
    tower(plan, { cx: tx, cz: tz, y: end ? Math.max(y, T.ground(tx, tz)) : y, h: h + rng.int(3, 7), r: end ? rng.int(2, 3) : gr, shape: rng.pick(['round', 'square']), roof: 'flat', P, D, floorH: 5, machi: !end, door: [f ^ 1], stairs: !end && gr >= 3, seed: P.seed + a });
  }
  // the gate passage: arch, broken portcullis, the last watch
  plan.op(cx - 3, y - 1, cz - 3, cx + 3, y + h + 2, cz + 3, c => {
    for (let o = -1; o <= 1; o++) for (let q = y + 1; q <= y + 4; q++) { const [x, z] = at(o); c.set(x, q, z, q === y + 4 || H(x, q, z, P.seed + 3) < 0.35 ? P.bars : 0); }
    for (let o = -1; o <= 1; o++) { const [x, z] = at(o); c.set(x, y, z, P.rough(x, y, z)); for (let q = y + 5; q <= y + h; q++) c.set(x, q, z, q === y + 5 || q === y + h ? P.trim(x, q, z) : P.stone(x, q, z)); }
    const [kx, kz] = at(0); c.soft(kx - fx, y + 1, kz - fz, B.bone_pile ?? 0); c.soft(kx - fx + (alongX ? 1 : 0), y + 1, kz - fz + (alongX ? 0 : 1), B.weapon_rack ?? 0);
  }, 2);
  // where the wall crosses running water, a water gate: an arch over the stream with a grate
  plan.op(alongX ? cx - W : cx - 2, y - 12, alongX ? cz - 2 : cz - W, alongX ? cx + W : cx + 2, y + 6, alongX ? cz + 2 : cz + W, c => {
    for (let a = -W; a <= W; a++) for (let q = -1; q <= 1; q++) {
      const [x, z] = alongX ? [cx + a, cz + q] : [cx + q, cz + a], w = T.water(x, z), g = T.ground(x, z);
      if (w <= g) continue;
      for (let k = g + 1; k <= w; k++) c.set(x, k, z, B.water);
      for (let k = w + 1; k <= w + 2; k++) c.set(x, k, z, q === 0 && k === w + 1 ? P.bars : 0);
    }
  }, 2);
  lvl(plan, alongX ? cx - 3 : cx - 4, alongX ? cz - 4 : cz - 3, alongX ? cx + 3 : cx + 4, alongX ? cz + 4 : cz + 3, y, { margin: 3, clear: 5, top: B.gravel, found: (x, q, z) => P.rough(x, q, z) });
  site.r = W + 8;
  plan.palette = P; plan.breachAt = [bx, bz];
  return plan;
}

// ---------- the classic small dungeon: one mossy room, a spawner cage, one or two chests ----------
export function planDungeonRoom(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9201, seed), y = site.y + Math.floor(H(site.id, 7, 8, 17) * 3) - 1, x = site.x + Math.floor(H(site.id, 1, 2, 17) * 5) - 2, z = site.z + Math.floor(H(site.id, 3, 4, 17) * 5) - 2;
  plan.story = storyFor('dungeon', rng.sub(1), { ruined: true });
  // parameters: the room's half sizes and height, the breaches where the caves broke in, a fallen pillar, clutter
  const hx = rng.int(2, 4), hz = rng.int(2, 4), h = rng.int(3, 5), breaches = rng.int(0, 3), moss = rng.range(0.25, 0.8), clutter = rng.range(0.03, 0.15);
  const br = Array.from({ length: breaches }, () => [rng.int(0, 3), rng.f(), rng.int(1, 2)]);
  const broken = (a, q, b) => br.some(([side, t, w]) => { const along = side < 2 ? b - (z - hz) : a - (x - hx), len = side < 2 ? 2 * hz : 2 * hx, onSide = side === 0 ? a === x + hx + 1 : side === 1 ? a === x - hx - 1 : side === 2 ? b === z + hz + 1 : b === z - hz - 1; return onSide && Math.abs(along - Math.round(t * len)) <= w && q >= y && q <= y + 1 + w; });
  plan.op(x - hx - 2, y - 2, z - hz - 2, x + hx + 2, y + h + 1, z + hz + 2, c => c.box(x - hx - 2, y - 2, z - hz - 2, x + hx + 2, y + h + 1, z + hz + 2, (a, q, b) => {
    // the shell is rough: masonry bulges into the rock round it, its own pattern every time
    if (Math.abs(a - x) === hx + 2 || Math.abs(b - z) === hz + 2 || q === y - 2 || q === y + h + 1) return H(a, q, b, plan.id + 9) < 0.3 ? B.cobblestone : SKIP;
    const wall = Math.abs(a - x) === hx + 1 || Math.abs(b - z) === hz + 1 || q === y - 1 || q === y + h;
    if (wall && broken(a, q, b)) return 0;
    if (!wall) return q === y && H(a, q, b, plan.id + 5) < clutter ? (H(a, 2, b, plan.id) < 0.5 ? (B.bone_pile ?? 0) : (B.cobweb ?? 0)) : 0;
    return H(a, q, b, plan.id) < (q === y - 1 ? moss + 0.2 : moss) ? B.mossy_cobblestone : B.cobblestone;
  }));
  plan.put(x, y, z, B.spawner_cage); plan.mark(x, y, z, { t: 'cage', mob: rng.pick(['crawler', 'mirewalker', 'bones']) });
  const n = rng.chance(0.5) ? 2 : 1;
  for (let k = 0; k < n; k++) { const side = rng.int(0, 3), t = rng.int(-1, 1), cx = side === 0 ? x + hx : side === 1 ? x - hx : x + t * (hx - 1), cz = side === 2 ? z + hz : side === 3 ? z - hz : z + t * (hz - 1); if (cx === x && cz === z) continue; plan.put(cx, y, cz, B.chest); plan.mark(cx, y, cz, { t: 'chest', table: 'dungeon', kind: 'dungeon_room' }); }
  site.r = 7;
  return plan;
}
