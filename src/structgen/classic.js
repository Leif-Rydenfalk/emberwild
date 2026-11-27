// Classic progression teachers under our names. The ruined gate (ruined-portal analogue): a broken rift
// gate frame of obsidian with weeping obsidian and missing pieces, so a player learns the frame's shape
// (4 wide x 5 high, inner 2 x 3) long before building one; ember stone and magma spill round it as if
// the other side burned through; sometimes a little lava; a chest with the classic ruined-portal loot.
// Variants by setting: standing, leaning, fallen flat, half buried (desert sand), sunken (ocean floor),
// overgrown (jungle, swamp), on a mountain ledge, and rarely a giant frame. Story: one of the gates the
// Sundering tore open; it went cold when the war ended.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H } from './core.js';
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
