// Settlement styles (Leif 2026-11-28: "stylized, in good, evil, peasant and royal styles, different classes"). A style
// is the set of blocks and tastes a settlement decorates itself with: lamps, fences, walls, path stone, hedges, flowers
// (or bones), statue stone, banners, the ground it stands on. Picked per instance from the site's state and class, so
// a held castle's village is good or royal, a hamlet peasant, a dark or occupied place evil. Pure data from the palette.
import { BY_NAME as B } from '../blocks.js';
import { H } from './core.js';

export const STYLES = ['good', 'evil', 'peasant', 'royal'];
const b = (n, f) => (B[n] !== undefined ? B[n] : f);
const first = (...ns) => { for (const n of ns) if (B[n] !== undefined) return B[n]; return 0; };

// which style a place takes: dark / occupied / evil-held -> evil; large held castles, manors and capitals -> royal;
// hamlets, homesteads, poor villages -> peasant; everything else held -> good. A fallen place keeps the style it had
// (its decoration decays with it).
export function styleFor(site, story, o = {}) {
  if (o.evil || site.dark || site.state === 'occupied' || /^(empire_outpost|war_camp|empire_seat)$/.test(site.kind || '')) return 'evil';
  const u = H(site.id | 0, 61, 7, 4201);
  if (o.cls === 'manor' || site.capital || site.size === 'city') return u < 0.8 ? 'royal' : 'good';
  if (o.cls === 'castle') return site.size === 'huge' || site.size === 'large' ? (u < 0.7 ? 'royal' : 'good') : (u < 0.3 ? 'royal' : 'good');
  if (site.size === 'hamlet' || o.cls === 'homestead' || o.cls === 'ruin') return u < 0.85 ? 'peasant' : 'good';
  if (o.cls === 'village') return u < 0.45 ? 'peasant' : u < 0.9 ? 'good' : 'royal';
  return u < 0.5 ? 'good' : 'peasant';
}

// the style's blocks; P: the place's palette (palette.js), living: tended or decayed
export function makeStyle(name, P, living = true) {
  const W = P.W, S = P.S;
  const flowers = ['red_flower', 'yellow_flower', 'bluebell', 'meadow_daisy', 'wildflowers', 'sunflower'].map(n => B[n]).filter(v => v !== undefined);
  const beds = ['flowerbed_red', 'flowerbed_yellow', 'flowerbed_blue', 'flowerbed_white'].map(n => B[n]).filter(v => v !== undefined);
  const base = {
    name, living,
    fence: W.fence, gate: first(W.fence === B.pine_fence ? 'pine_fence_gate_00' : 'oak_fence_gate_00', 'oak_fence_gate_00') || W.fence,
    post: W.fence, log: W.log, planks: W.planks, slab: W.slab,
    wall: S.wall, stone: (x, y, z) => P.stone(x, y, z), trim: (x, y, z) => P.trim(x, y, z), rough: (x, y, z) => P.rough(x, y, z),
    path: [B.gravel, B.trodden_path ?? B.gravel, B.cobblestone], pathMix: [0.3, 0.7],
    lamp: living ? (P.lantern ?? B.torch) : 0, lampDead: 0, lampPost: W.fence,
    hedge: b('oak_leaves', 0), hedgeTall: 2,
    flowers, beds, plants: [b('tall_grass', 0), b('wood_fern', 0)].filter(Boolean),
    statue: { main: b('smooth_stone', B.stone_bricks), trim: b('polished_andesite', B.stone_bricks), bright: b('marble', B.quartz_block), dark: b('black_marble', B.duskstone_bricks), gold: B.gold_block, eye: b('candle', 0) },
    banner: axisX => P.banner(axisX), wool: P.wool, carpet: P.carpet,
    treeLog: W.log, treeLeaf: b('oak_leaves', 0),
    ground: null, deadPlants: [], bones: [], soulFire: 0, cage: B.iron_bars ?? W.fence,
    water: B.water,
    evil: false,
  };
  switch (name) {
    case 'royal': return Object.assign(base, {
      fence: S.wall ?? W.fence, lampPost: S.wall ?? W.fence, wall: S.wall, path: [B.cobblestone, S.trim, b('smooth_stone', B.stone_bricks)], pathMix: [0.5, 0.85],
      hedge: b('pine_leaves', b('oak_leaves', 0)), hedgeTall: 2, statue: Object.assign(base.statue, { main: b('marble', b('quartz_block', B.stone_bricks)), trim: b('chiseled_quartz', b('carved_stone_bricks', B.stone_bricks)), plinth: b('polished_andesite', B.stone_bricks) }),
      royal: true,
    });
    case 'peasant': return Object.assign(base, {
      fence: W.fence, lampPost: W.fence, wall: W.fence, path: [B.gravel, B.trodden_path ?? B.gravel, B.coarse_dirt ?? B.dirt], pathMix: [0.35, 0.8],
      hedge: b('oak_leaves', 0), hedgeTall: 1, beds: [], statue: Object.assign(base.statue, { main: B.cobblestone, trim: B.stone_bricks, plinth: B.cobblestone }),
      lamp: living ? (B.torch ?? P.lantern) : 0, peasant: true,
    });
    case 'evil': {
      const dark = ['duskstone_bricks', 'cobbled_duskstone', 'gloomrock', 'ashen_bricks'].map(n => B[n]).filter(v => v !== undefined);
      return Object.assign(base, {
        evil: true,
        fence: b('duskwood_fence', W.fence), post: b('duskwood_fence', W.fence), log: b('duskwood_log', W.log), planks: b('duskwood_planks', W.planks), slab: W.slab,
        lampPost: b('duskwood_fence', W.fence), wall: b('cobbled_duskstone_wall', b('duskstone_brick_wall', S.wall)),
        stone: (x, y, z) => dark[Math.floor(H(x, y, z, P.seed + 77) * dark.length)] ?? S.main[0], trim: () => b('polished_duskstone', S.trim), rough: (x, y, z) => b('cobbled_duskstone', S.rough[0]),
        path: [b('soul_silt', B.gravel), b('cobbled_duskstone', B.cobblestone), b('gloomrock', B.gravel)], pathMix: [0.4, 0.75],
        lamp: b('soul_lantern', b('soul_torch', 0)), lampDead: 0,
        hedge: b('duskwood_leaves', b('withered_shrub', 0)), hedgeTall: 1,
        flowers: [b('withered_shrub', 0), b('withered_grass', 0), b('hush_bloom', 0), b('spore_bloom', 0)].filter(Boolean), beds: [], plants: [b('withered_shrub', 0)].filter(Boolean),
        statue: { main: b('black_marble', b('polished_duskstone', B.duskstone_bricks)), trim: b('chiseled_duskstone', b('polished_duskstone', B.duskstone_bricks)), plinth: b('duskstone_bricks', B.cobblestone), bright: b('ancient_bone_block', B.bone_bricks), dark: b('black_marble', B.obsidian), gold: b('gold_block', 0), eye: b('soul_torch', b('soul_lantern', 0)) },
        banner: axisX => B['banner_sable' + (axisX ? '_x' : '_z')] ?? B.black_wool, wool: B.black_wool, carpet: b('black_carpet', B.red_carpet),
        treeLog: b('duskwood_log', W.log), treeLeaf: 0,
        ground: [b('blighted_soil', 0), b('soul_silt', 0), b('gloomrock', 0), b('coarse_dirt', B.dirt)].filter(Boolean), deadPlants: [b('withered_shrub', 0), b('withered_grass', 0)].filter(Boolean),
        bones: [b('bone_pile', 0), b('ancient_bone_block', 0), b('bone_bricks', 0)].filter(Boolean), skull: b('ancient_bone_block', 0), soulFire: b('soul_campfire', b('campfire', 0)), cage: B.iron_bars ?? W.fence,
      });
    }
    default: return Object.assign(base, { good: true, statue: Object.assign(base.statue, { plinth: b('polished_andesite', B.stone_bricks) }) });
  }
}
// pick from a style's list by position hash
export const pickAt = (list, x, y, z, s) => list.length ? list[Math.floor(H(x, y, z, s) * list.length) % list.length] : 0;
