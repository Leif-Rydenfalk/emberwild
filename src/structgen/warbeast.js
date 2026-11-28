// The war-beasts the warlords summoned in the great wars: huge skeletons (wyrm, titan, hydra) lying on the surface or
// entombed underground, each with the summoning circle that raised it and a relic chest of artifacts. Bone blocks only
// where they stand clear of water; underground ones sit in a carved barrow chamber.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, SKIP } from './core.js';

const bone = () => B.ancient_bone_block, pile = () => B.bone_pile ?? B.ancient_bone_block;

export function planWarBeast(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8801, seed);
  const kind = rng.pick(['wyrm', 'wyrm', 'titan', 'hydra']), under = rng.chance(0.4), along = rng.chance(0.5);
  const cx = site.x, cz = site.z, g = T.ground(cx, cz), y = under ? g - rng.int(10, 24) : g + 1;
  const L = kind === 'wyrm' ? rng.int(26, 42) : kind === 'titan' ? rng.int(18, 26) : rng.int(14, 20), RX = L + 8;
  site.r = RX; site.beast = kind; site.under = under;
  plan.story = { kind: 'war_beast', lines: ['the warlord called it, and it came', 'the circle is cold; the bones are not'], flags: {}, living: false, lootHints: [], state: 'ruined' };
  const cells = [];   // [a (along), s (side), h (height), kind: 0 bone 1 pile]
  const add = (a, s, h, t = 0) => cells.push([a, s, h, t]);
  const ph = rng.f() * 6.283, amp = rng.range(1, 3);
  const skull = (a0, s0, h0, dir, size) => {   // a boxy skull: cranium, snout, jaw gap, horns
    for (let a = 0; a < size * 2; a++) for (let s = -size; s <= size; s++) for (let h = 0; h < size; h++) {
      const edge = a === 0 || a === size * 2 - 1 || Math.abs(s) === size || h === size - 1 || h === 0;
      if (!edge) continue; if (h === 0 && a > size) continue;                  // open jaw
      if (a > size && (Math.abs(s) > size - 1 || h > size - 2)) continue;     // narrower snout
      if (H(a, s + 9, h, plan.id) > 0.12) add(a0 + dir * a, s0 + s, h0 + h);
    }
    for (const s of [-size, size]) for (let k = 1; k <= size; k++) add(a0 + dir * 2, s0 + s * (1 + k * 0.4 | 0) + Math.sign(s) * (k >> 1), h0 + size - 1 + k);   // horns
    for (const s of [-1, 1]) add(a0 + dir * (size + 1), s0 + s * (size - 2), h0 + size - 2, 1);                // sockets
  };
  const rib = (a, s0, span, h0) => { for (const sg of [-1, 1]) for (let k = 1; k <= span; k++) { const hh = Math.round(Math.sin(k / span * 1.6) * span * 0.9); if (H(a, k * sg, 1, plan.id) > 0.12) add(a, sg * k, h0 + hh); } };
  if (kind === 'wyrm') {
    for (let t = 0; t < L; t++) {
      const s = Math.round(Math.sin(t / L * 6.28 + ph) * amp), taper = Math.max(1, 4 - Math.floor(t / (L / 4)));
      add(t, s, 1); if (t < L * 0.7 && t > 4 && t % 2 === 0) rib(t, s, taper + 1, 1);
      if (t > L * 0.7) add(t, s, 2);
    }
    skull(-1, 0, 0, -1, 3);
    for (const sg of [-1, 1]) for (let k = 1; k <= 9; k++) { add(8 + (k >> 1), sg * (k + 3), 3 + (k > 5 ? 9 - k : k >> 1) + 1); if (k % 3 === 0) for (let f = 1; f <= 3; f++) add(8 + (k >> 1) + f, sg * (k + 3), 3 + (k >> 1)); }   // wing bones
  } else if (kind === 'titan') {
    skull(-1, 0, 0, -1, 4);
    for (let t = 0; t < L * 0.5; t++) { add(t, 0, 1); if (t % 2 === 0) rib(t, 0, 4, 1); }
    for (const sg of [-1, 1]) { for (let t = 2; t < L * 0.55; t++) add(t + 2, sg * (t < 4 ? 5 : 7 + (t >> 3)), 1); for (let t = 0; t < L * 0.5; t++) add(L * 0.5 + t, sg * 2, 1); add(L, sg * 2, 2, 1); }
  } else {
    for (let t = 0; t < L * 0.5; t++) { add(t, 0, 1); if (t % 2 === 0) rib(t, 0, 4, 1); }
    for (let n = -1; n <= 1; n++) { for (let k = 0; k < 10; k++) add(-k, n * (3 + (k >> 1)), 1 + (k >> 1) + (n === 0 ? 2 : 0)); skull(-11, n * 8, 5 + (n === 0 ? 2 : 0), -1, 2); }
  }
  // the summoning circle that raised it, and the artifacts
  const circle = [];
  const CR = 6, ccx = L + 6;
  for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; circle.push([Math.round(ccx + Math.cos(a) * CR), Math.round(Math.sin(a) * CR)]); }
  plan.op(cx - RX - 4, y - 8, cz - RX - 4, cx + RX + 4, y + 20, cz + RX + 4, c => {
    const pos = (a, s) => along ? [cx + a - (L >> 1), cz + s] : [cx + s, cz + a - (L >> 1)];
    if (under) {   // the barrow chamber: a carved cavern with a stone shell
      c.box(cx - RX, y - 3, cz - RX, cx + RX, y + 14, cz + RX, (x, yy, z) => { const dx = Math.abs(x - cx) / RX, dz = Math.abs(z - cz) / RX, dy = (yy - y - 4) / 9, d = dx * dx + dz * dz + dy * dy; return d < 0.8 ? 0 : d < 1 ? (yy < y ? B.cobbled_deepslate ?? B.cobblestone : B.stone) : SKIP; });
    }
    for (const [a, s, h, t] of cells) { const [x, z] = pos(a, s); if (c.wet(x, z)) continue; const gg = under ? y : c.ground(x, z); c.set(x, (under ? y : gg) + h - (under ? 1 : 0), z, t ? pile() : bone()); }
    for (const [a, s] of circle) { const [x, z] = pos(a, s), gg = under ? y : c.ground(x, z); if (c.wet(x, z)) continue; c.set(x, gg + (under ? 0 : 0), z, H(x, 1, z, plan.id) < 0.5 ? B.weeping_obsidian ?? B.obsidian : B.obsidian); if (H(x, 2, z, plan.id) < 0.3) c.set(x, gg + 1, z, B.iron_chain ?? 0); }
    const [ex, ez] = pos(ccx, 0), eg = under ? y : c.ground(ex, ez);
    if (!c.wet(ex, ez)) { c.set(ex, eg + 1, ez, B.chest); c.set(ex + 1, eg + 1, ez, B.weapon_rack ?? 0); c.set(ex - 1, eg + 1, ez, B.lore_tablet ?? 0); c.set(ex, eg, ez, B.obsidian); }
  }, 2);
  const [mx, mz] = along ? [cx + ccx - (L >> 1), cz] : [cx, cz + ccx - (L >> 1)];
  plan.mark(mx, (under ? y : g + 1) + 1, mz, { t: 'chest', table: 'cache', kind: 'war_beast' });
  plan.residents = under ? { cinder_skeleton: 0 } : undefined;
  return plan;
}
