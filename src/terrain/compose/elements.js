// Element catalogue. 'worldgen' elements are built here; 'structgen' and 'flora' elements are published
// through sceneAt()/elementsIn() for those builders to render their parts.
import { registerElement as E, registerRenderer } from './registry.js';
import { BY_TYPE, ellipsoid, rockOf } from '../features.js';
import { BY_NAME as B } from '../../blocks.js';
import { hash3, mulberry } from '../../noise.js';
import { ELEMENTS as SG, SCENE_KIND } from '../../structgen/index.js';

const SEA = 120;
// natural features reused from the feature registry
for (const [n, edge, needs, tags] of [
  ['arch', 'talus', { slope: [0, 3], water: 'dry' }, ['stone', 'frame']],
  ['spires', 'talus', { slope: [0, 3], water: 'dry' }, ['stone', 'high']],
  ['boulders', 'talus', { slope: [0, 3], water: 'dry' }, ['stone']],
  ['fallen_giant', 'litter', { slope: [0, 2], water: 'dry' }, ['wood', 'old']],
  ['giant_roots', 'litter', { slope: [0, 2], water: 'dry' }, ['wood', 'old']],
  ['standing_stones', 'rubble', { slope: [0, 1], water: 'dry' }, ['stone', 'sacred']],
  ['crystal_outcrop', 'glow', { slope: [0, 4], water: 'dry' }, ['stone', 'magic']],
  ['mushroom_rock', 'talus', { slope: [0, 2], water: 'dry' }, ['stone']],
  ['sinkhole', 'overgrowth', { slope: [0, 2], water: 'dry' }, ['hollow', 'water']],
]) E({ name: n, kind: 'feature', r: BY_TYPE[n].r, edge, needs, tags, feature: n });
// purposeful variants: the same shapes, given a reason by their scene
E({ name: 'sealed_circle', kind: 'feature', feature: 'standing_stones', opts: { sealed: true }, r: 16, edge: 'rubble', needs: { water: 'dry' }, tags: ['stone', 'sacred', 'entrance'], story: 'vault' });
E({ name: 'crystal_breach', kind: 'feature', feature: 'crystal_outcrop', r: 14, edge: 'glow', needs: { water: 'dry' }, tags: ['magic', 'entrance'] });
E({ name: 'collapsed_hall', kind: 'feature', feature: 'sinkhole', opts: { hall: true }, r: 22, edge: 'rubble', needs: { slope: [0, 2], water: 'dry', alt: [20, 260] }, tags: ['hollow', 'ruin', 'entrance'], story: 'ruin_hall' });
E({ name: 'frozen_crypt', kind: 'feature', feature: 'ice_cave', r: 48, edge: 'bones', needs: { slope: [0, 4], water: 'dry', alt: [20, 400], biomes: ['snowy_tundra', 'snowy_peaks', 'pine_taiga'] }, tags: ['grave', 'entrance'], story: 'dungeon' });
E({ name: 'felled_giant', kind: 'feature', feature: 'giant_roots', r: 34, edge: 'ash', needs: { slope: [0, 2], water: 'dry' }, tags: ['wood', 'war'] });
E({ name: 'aqueduct_span', kind: 'feature', feature: 'arch', r: 26, edge: 'talus', needs: { slope: [0, 4], water: 'dry' }, tags: ['stone', 'road'] });
E({ name: 'stump', kind: 'feature', r: 3, belt: 4, edge: 'ash', needs: { water: 'dry', slope: [0, 2] }, tags: ['wood', 'war'] });
E({ name: 'root_cellar', kind: 'story', r: 5, belt: 4, edge: 'litter', needs: { water: 'dry', slope: [0, 2] }, tags: ['hidden'], story: 'lone_house' });
// empire slots (rendered by structgen's EMPIRE_SCENE; the empires builder adopts them as live sites)
E({ name: 'pillager_outpost', kind: 'structure', r: 24, belt: 8, edge: 'ash', renderer: 'structgen', needs: { water: 'dry' }, story: 'raider_camp', tags: ['empire'] });
E({ name: 'war_camp', kind: 'structure', r: 18, belt: 8, edge: 'ash', renderer: 'structgen', needs: { water: 'dry' }, story: 'raider_camp', tags: ['empire'] });
E({ name: 'growth_heart', kind: 'structure', r: 6, belt: 0, edge: 'glow', renderer: 'none', tags: ['magic'], story: 'vault' });

// composition-only landforms and story marks built by worldgen
E({ name: 'high_point', kind: 'landform', r: 4, belt: 10, edge: 'talus', needs: { alt: [40, 400], slope: [0, 6], water: 'dry' }, tags: ['high', 'vista'] });
E({ name: 'water_edge', kind: 'landform', r: 4, belt: 6, edge: 'shingle', needs: { water: 'near', slope: [0, 3] }, tags: ['water'] });
E({ name: 'plunge_pool', kind: 'landform', r: 5, belt: 6, edge: 'shingle', needs: { water: 'dry', slope: [0, 4] }, tags: ['water', 'low'] });
E({ name: 'trail', kind: 'landform', r: 2, belt: 2, edge: 'path', tags: ['path'] });
E({ name: 'cairn', kind: 'feature', r: 2, belt: 3, edge: 'rubble', needs: { water: 'dry', slope: [0, 3] }, tags: ['stone', 'marker'] });
E({ name: 'battle_scar', kind: 'story', r: 22, belt: 14, edge: 'ash', needs: { water: 'dry', slope: [0, 3] }, tags: ['war'], story: 'war' });
E({ name: 'grave_field', kind: 'story', r: 9, belt: 6, edge: 'bones', needs: { water: 'dry', slope: [0, 2] }, tags: ['grave'], story: 'war' });
E({ name: 'plague_pit', kind: 'story', r: 6, belt: 12, edge: 'mud', needs: { water: 'dry', slope: [0, 2] }, tags: ['plague'], story: 'plague' });
E({ name: 'grey_farm', kind: 'story', r: 9, belt: 8, edge: 'bones', needs: { water: 'dry', slope: [0, 1] }, tags: ['plague', 'farm'], story: 'village' });
E({ name: 'dead_grove', kind: 'flora', r: 18, belt: 10, edge: 'ash', renderer: 'flora', needs: { water: 'dry' }, tags: ['plague', 'wood'] });
E({ name: 'bloom_glade', kind: 'flora', r: 10, belt: 8, edge: 'bloom', renderer: 'flora', needs: { water: 'dry', slope: [0, 2] }, tags: ['life'] });
// structures rendered by structgen (published with their slot, facing and story)
for (const [n, r, edge, needs, story] of [
  ['ruined_watchtower', 6, 'rubble', { slope: [0, 4], water: 'dry' }, 'watchtower'],
  ['castle_ruin', 22, 'rubble', { slope: [0, 3], water: 'dry', alt: [20, 300] }, 'castle'],
  ['siege_camp', 16, 'ash', { slope: [0, 2], water: 'dry' }, 'raider_camp'],
  ['burned_village', 30, 'ash', { slope: [0, 2], water: 'dry' }, 'village'],
  ['wayshrine', 4, 'rubble', { slope: [0, 2], water: 'dry' }, 'waystone'],
  ['hermitage', 6, 'overgrowth', { slope: [0, 2], water: 'dry' }, 'hermit_hut'],
  ['sunken_shrine', 8, 'shingle', { water: 'in' }, 'sunken'],
  ['broken_bridge', 10, 'rubble', { water: 'near' }, 'ruin_hall'],
]) {
  // the footprint comes from the builder that renders it (structgen declares [min, max] radius per kind)
  const fp = SG[SCENE_KIND[n]]?.footprint;
  E({ name: n, kind: 'structure', r: fp ? fp[1] : r, rMin: fp ? fp[0] : r, belt: fp ? Math.max(8, Math.round(fp[1] * 0.25)) : 8, edge, needs, renderer: 'structgen', story, tags: ['ruin'] });
}

// ---------- worldgen renderer ----------
const rng = (el, seed, k = 0) => mulberry((hash3(el.id, k, 91, seed) * 4294967296) >>> 0);
const BUILD = {
  feature(cv, el, sc, g) { BY_TYPE[el.def.feature].build(cv, Object.assign({ type: el.def.feature, x: el.x, z: el.z, y: el.y, r: el.r, id: el.id, facing: el.facing, span: el.span, rise: el.rise, thick: el.thick, leg: el.leg }, el.def.opts || {}), g); },
  stump(cv, el, sc, g) {
    // a felled trunk: a low ragged stump, charred on one side
    const r = rng(el, g.seed), R = 1.2 + r() * 1.6, H = 1 + (r() * 3 | 0), log = B.oak_log, y0 = g.col(el.x, el.z).h;
    for (let x = Math.floor(el.x - R); x <= el.x + R; x++) for (let z = Math.floor(el.z - R); z <= el.z + R; z++) {
      if (!cv.in(x, z) || Math.hypot(x - el.x, z - el.z) > R) continue;
      const top = y0 + H - (hash3(x, 0, z, 41) * 2 | 0);
      for (let y = y0 - 1; y <= top; y++) cv.set(x, y, z, hash3(x, y, z, 42) < 0.35 ? B.duskwood_log : log);
    }
  },
  root_cellar(cv, el, sc, g) {
    // a buried cellar under a trapdoor of planks: where someone hid what they could
    const y0 = g.col(el.x, el.z).h, fy = y0 - 6;
    for (let x = el.x - 3; x <= el.x + 3; x++) for (let z = el.z - 3; z <= el.z + 3; z++) for (let y = fy - 1; y <= y0 - 1; y++) {
      const e = Math.abs(x - el.x) === 3 || Math.abs(z - el.z) === 3 || y === fy - 1 || y === y0 - 1;
      cv.set(x, y, z, e ? (y === y0 - 1 ? B.dirt : hash3(x, y, z, 43) < 0.4 ? B.mossy_cobblestone : B.cobblestone) : 0);
    }
    cv.set(el.x, y0, el.z, B.oak_planks); cv.set(el.x, y0 - 1, el.z, 0);
    for (let y = fy; y < y0; y++) cv.set(el.x, y, el.z + 1, B.ladder);
    cv.set(el.x - 2, fy, el.z - 2, B.chest); cv.set(el.x + 2, fy, el.z - 2, B.chest); cv.set(el.x + 2, fy + 2, el.z + 2, B.torch);
  },
  plunge_pool(cv, el, sc, g) {
    const r = rng(el, g.seed), R = 3 + r() * 2.5;
    for (let x = el.x - 7; x <= el.x + 7; x++) for (let z = el.z - 7; z <= el.z + 7; z++) {
      if (!cv.in(x, z)) continue;
      const d = Math.hypot(x - el.x, z - el.z) + (hash3(x, 0, z, 3) - 0.5) * 1.4, top = g.col(x, z).h;
      if (d < R) { for (let y = top - 3; y <= top; y++) cv.set(x, y, z, y === top - 3 ? B.gravel : B.water); for (let y = top + 1; y < top + 6; y++) cv.set(x, y, z, 0); }
      else if (d < R + 1.5 && hash3(x, 1, z, 4) < 0.5) cv.set(x, top + 1, z, hash3(x, 2, z, 5) < 0.5 ? B.mossy_cobblestone : B.stone);
    }
  },
  cairn(cv, el, sc, g) {
    const r = rng(el, g.seed), y = g.col(el.x, el.z).h, H = 2 + (r() * 3 | 0);
    for (let k = 1; k <= H; k++) cv.set(el.x, y + k, el.z, k === H ? B.stone_slab : r() < 0.4 ? B.mossy_cobblestone : B.cobblestone);
    if (r() < 0.5) cv.set(el.x + 1, y + 1, el.z, B.cobblestone);
  },
  trail(cv, el, sc, g) {
    // a worn path between two points, following the ground; skips water
    const [a, b] = el.ends, n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
    for (let k = 0; k <= n; k++) {
      const t = k / n, w = Math.sin(t * Math.PI * 3 + el.id) * 3;
      const x = Math.round(a[0] + (b[0] - a[0]) * t + (b[1] - a[1]) / n * w), z = Math.round(a[1] + (b[1] - a[1]) * t - (b[0] - a[0]) / n * w);
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1]]) {
        if (!cv.in(x + dx, z + dz)) continue;
        const c = g.col(x + dx, z + dz);
        if (c.water >= 0) continue;
        if (hash3(x + dx, 3, z + dz, g.seed) < 0.82) cv.set(x + dx, c.h, z + dz, hash3(x + dx, 4, z + dz, g.seed) < 0.2 ? B.gravel : B.trodden_path);
        const ab = cv.get(x + dx, c.h + 1, z + dz); if (ab === B.tall_grass) cv.set(x + dx, c.h + 1, z + dz, 0);
      }
    }
  },
  battle_scar(cv, el, sc, g) {
    const r = rng(el, g.seed), n = 3 + (r() * 4 | 0);
    for (let k = 0; k < n; k++) {
      const cx = el.x + (r() - 0.5) * el.r * 1.6, cz = el.z + (r() - 0.5) * el.r * 1.6, R = 2.5 + r() * 4;
      for (let x = Math.floor(cx - R - 2); x <= cx + R + 2; x++) for (let z = Math.floor(cz - R - 2); z <= cz + R + 2; z++) {
        if (!cv.in(x, z)) continue;
        const d = Math.hypot(x - cx, z - cz) / R, top = g.col(x, z).h;
        if (d < 1) { const dep = Math.round(R * 0.5 * (1 - d * d)); for (let y = top - dep + 1; y <= top + 3; y++) cv.set(x, y, z, 0); cv.set(x, top - dep, z, hash3(x, 5, z, 6) < 0.5 ? B.scorched_earth ?? B.gravel : B.ashsoil); }
        else if (d < 1.35) cv.set(x, top + 1, z, hash3(x, 7, z, 8) < 0.5 ? B.scorched_earth ?? B.gravel : 0);
      }
    }
    for (let k = 0; k < 6; k++) { const x = Math.round(el.x + (r() - 0.5) * el.r * 2), z = Math.round(el.z + (r() - 0.5) * el.r * 2); if (cv.in(x, z)) { const y = g.col(x, z).h; cv.set(x, y + 1, z, r() < 0.5 ? B.oak_fence : B.ancient_bone_block); } }
  },
  grave_field(cv, el, sc, g) {
    const r = rng(el, g.seed), rows = 2 + (r() * 3 | 0), per = 3 + (r() * 4 | 0), a = r() * Math.PI;
    for (let i = 0; i < rows; i++) for (let j = 0; j < per; j++) {
      const u = (j - per / 2) * 2.5, v = (i - rows / 2) * 3, x = Math.round(el.x + Math.cos(a) * u - Math.sin(a) * v), z = Math.round(el.z + Math.sin(a) * u + Math.cos(a) * v);
      if (!cv.in(x, z) || r() < 0.15) continue;
      const y = g.col(x, z).h;
      cv.set(x, y + 1, z, r() < 0.3 ? B.cobblestone : r() < 0.5 ? B.stone_slab : B.mossy_cobblestone);
      if (r() < 0.4) cv.set(x, y + 2, z, B.stone_slab);
      cv.set(x + Math.round(Math.cos(a)), y, z + Math.round(Math.sin(a)), B.coarse_dirt ?? B.dirt);
    }
  },
  grey_farm(cv, el, sc, g) {
    // fields that greyed at the root: dead furrows, withered shrubs, a fallen fence line
    const r = rng(el, g.seed), a = r() * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
    for (let u = -8; u <= 8; u++) for (let v = -6; v <= 6; v++) {
      const x = Math.round(el.x + ca * u - sa * v), z = Math.round(el.z + sa * u + ca * v);
      if (!cv.in(x, z)) continue;
      const top = g.col(x, z).h, edge = Math.abs(u) === 8 || Math.abs(v) === 6;
      if (edge) { if (hash3(x, 13, z, 14) < 0.45) cv.set(x, top + 1, z, B.oak_fence); continue; }
      cv.set(x, top, z, v % 2 === 0 ? (B.farmland ?? B.dirt) : (B.blighted_soil ?? B.dirt));
      const ab = top + 1; cv.set(x, ab, z, 0);
      if (v % 2 === 0 && hash3(x, 15, z, 16) < 0.35) cv.set(x, ab, z, B.withered_shrub ?? B.dead_bush);
    }
  },
  plague_pit(cv, el, sc, g) {
    const r = rng(el, g.seed), R = 3.5 + r() * 2.5, y0 = g.col(el.x, el.z).h;
    for (let x = el.x - 8; x <= el.x + 8; x++) for (let z = el.z - 8; z <= el.z + 8; z++) {
      if (!cv.in(x, z)) continue;
      const d = Math.hypot(x - el.x, z - el.z), top = g.col(x, z).h;
      if (d < R) { const dep = 3 + Math.round(2 * (1 - d / R)); for (let y = top - dep + 1; y <= top + 2; y++) cv.set(x, y, z, 0); cv.set(x, top - dep, z, hash3(x, 9, z, 10) < 0.3 ? B.ancient_bone_block : B.mud); if (hash3(x, 11, z, 12) < 0.12) cv.set(x, top - dep + 1, z, B.ancient_bone_block); }
      else if (d < R + 1) cv.set(x, top, z, B.blighted_soil ?? B.mud);
    }
    for (const [dx, dz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) { const x = Math.round(el.x + dx * (R + 1.5)), z = Math.round(el.z + dz * (R + 1.5)); if (cv.in(x, z)) { const y = g.col(x, z).h; cv.set(x, y + 1, z, B.oak_fence); cv.set(x, y + 2, z, B.oak_fence); } }
    void y0;
  },
};
registerRenderer('worldgen', {
  build(cv, el, sc, g) {
    const def = el.def;
    const fn = def.feature ? BUILD.feature : BUILD[def.name];
    if (fn) fn(cv, el, sc, g);
  },
});
export { BUILD };
void ellipsoid; void rockOf; void SEA;
