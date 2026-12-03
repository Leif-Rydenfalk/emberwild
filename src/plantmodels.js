// 3D modelled plants (foliage builder, Leif 2026-11-29: "modelled leaves; grass too needs 3D leaves, and mushrooms need to
// be 3D ... use our foliage system"). Near the camera every mushroom, flower, fern, bush, dead bush, crop and reed / cane /
// cattail stack the plant layer (grassfield.js) owns is drawn as a small procedural VOXEL model instead of two crossed quads:
// - mushrooms: stem + cap + cap top (dome, tall ink cone, chanterelle funnel, flat cap, spotted dome), 1-3 per cell; the
//   glowing kinds are emissive (cap bright, stem faint)
// - flowers: a 1-texel stem, two tilted leaves and a 3D head of a few voxels (disc of petals with a centre, cup / bell,
//   ball, spike of buds, star); clumps carry three flowers; tall flowers stand two blocks
// - ferns / bracken: 5-7 fronds, each a bent strip of three flat segments with a comb of leaflets (glowferns glow at the tips)
// - bushes / shrubs: a cluster of leafy voxel clumps (like the leaf field's sprites) on two twigs, berries / blossoms on the
//   surface; dead bushes are branching twigs
// - crops: grain stalks with leaves and ears (wheat, rice), leafy root tufts with a crown (carrots, potatoes, beets, onions),
//   heads (cabbage), nubs (ember wart, cinder bulbs), every growth stage its own height
// - reeds / cane / rush / cattails / bamboo: segmented stalks through the whole stack (node rings), leaves, cattail heads
// Every model is generated in the vertex shader (vertex pulling): one template of PARTS boxes x 3 camera-facing faces, the
// part index + the instance's family / variant / seed giving each box's centre, size, yaw and pitch; per-instance variation
// from the seed (count, size, lean, angles, shade). Colours come from the block's own tile (sampled once per tile from the
// atlas canvas: cap / petals, stem / leaves, accent), so every plant keeps its identity; tinted tiles take the biome tint.
// Wind and pushers shear every vertex by its height (root fixed, top most), so chained boxes always stay connected.
// Cost: the CPU lists only the model plants within modelR (one record per column, rebuilt when a scan changed something or
// the camera moved a block; ~0.1 ms), so the draw is (number of plants) x PARTS x 12 vertices; parts are ranked and the
// detail ones drop with distance (projected-size LOD), and at modelR the plant layer's crosses take over by the same dither.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, TEX } from './blocks.js';
import { TONE_GLSL } from './sky.js';
import { FLOWER_KINDS, variantsOf } from './textures.js';

// the near flower takes the same species set as its tile's variants (textures.js FLOWER_KINDS): head shape (the shader's hv
// 0 disc, 1 cup, 2 ball, 3 spike, 4 star; +8 clump) and the colours of that variant tile, picked per cell
const HEAD = { poppy: 0, tulip: 1, rose: 4, spike: 3, cluster: 8, dandelion: 2, buttercup: 0, sunflower: 0, daisy: 0, star: 4, bells: 1 };
export function flowerPick(tile, seed) {
  const kinds = FLOWER_KINDS[TEX.names[tile]]; if (!kinds) return null;
  const vs = variantsOf(tile), k = (seed >>> 7) % vs.length;
  return { tile: vs[k], shape: HEAD[kinds[k % kinds.length]] };
}
export const PARTS = 24;
export const FAM = { mushroom: 1, flower: 2, fern: 3, bush: 4, crop: 5, reed: 6, dead: 7, tuft: 8 };

// family + variant per block (by name: the 274+ cross plants come from many content packs)
export function classify(b) {
  if (!b || b.shape !== 'cross') return null;
  const n = b.name || '', glow0 = (b.light || 0) > 0 ? 1 : 0;
  // grass plants as 3D blades (Leif: "grass too needs 3D leaves"): tall grass, tufts, two-block tall grass, plume grass
  const tuft = /^(tall_grass|ashen_tuft|tuft_(lush|meadow|dry|frost)_(short|mid|tall)|tallgrass_(lush|golden)|tall_plumegrass|tall_plumegrass_in_grass)$/.exec(n);
  if (tuft) return { fam: FAM.tuft, v: (/dry|golden|ashen/.test(n) ? 1 : /frost/.test(n) ? 2 : 0) | (/plume/.test(n) ? 4 : 0) | ((/short/.test(n) ? 0 : /mid|^tall_grass$|ashen/.test(n) ? 1 : 2) << 3), glow: glow0 };
  if (/^(fern|bracken|glowfern)_and_/.test(n)) return { fam: FAM.fern, v: (/bracken/.test(n) ? 1 : 0) | (/glow/.test(n) ? 2 : 0), glow: glow0 };
  if (/fire|flame|web|crystal|reef|kelp|seagrass|bubble|dripstone|vine|tendril|_roots$|lichen|thorn|wall_|sapling|seedling|tuft|tall_grass|tallgrass|plumegrass|prickly|cactus|stem_\d|sprout|^rooted/.test(n) && !/_with_/.test(n)) return null;
  const glow = (b.light || 0) > 0 ? 1 : 0;
  if (/^fern_with|^bracken_with|^glowfern_with/.test(n)) return { fam: FAM.fern, v: (/bracken/.test(n) ? 1 : 0) | 4 | (/glow/.test(n) ? 2 : 0), glow };
  if (/fern|bracken/.test(n)) return { fam: FAM.fern, v: (/bracken/.test(n) ? 1 : 0) | (/glow/.test(n) ? 2 : 0), glow };
  if (/mushroom|toadstool|_cap$|glowcap|chanterelle|glowshroom|fungus$|ember_wart_block/.test(n)) {
    const v = /ink_cap/.test(n) ? 1 : /chanterelle/.test(n) ? 2 : /tan_cap|brown|pale/.test(n) ? 3 : /spotted|red_mushroom/.test(n) ? 4 : 0;
    return { fam: FAM.mushroom, v, glow };
  }
  if (/^(dead_bush|withered_shrub|dry_shrub|shrub_stump|blossom_shrub_bare|glowberry_vine_bare)$/.test(n)) return { fam: FAM.dead, v: 0, glow };
  if (/bush|shrub/.test(n)) { const st = /_(\d)$/.exec(n); return { fam: FAM.bush, v: (/berry|bramble/.test(n) ? 1 : /blossom/.test(n) ? 2 : 0) | ((st ? +st[1] : 3) << 2), glow }; }
  const crop = /^(wheat|rice|carrots|potatoes|beetroots|onions|cabbages|tomatoes|ember_wart|cinder_bulbs)_(\d)$/.exec(n);
  if (crop) { const k = { wheat: 0, rice: 0, carrots: 1, potatoes: 1, beetroots: 1, onions: 1, cabbages: 2, tomatoes: 2, ember_wart: 3, cinder_bulbs: 3 }[crop[1]]; return { fam: FAM.crop, v: (+crop[2] & 3) | (k << 2), glow }; }
  if (/^(reeds|rush|cattail|cattail_top|bamboo_shoot)$/.test(n)) return { fam: FAM.reed, v: /cattail/.test(n) ? 1 : /rush/.test(n) ? 2 : 0, glow };
  if (/_top$/.test(n)) return null;   // the upper half of a tall plant: the stack's bottom block decides
  if (/flower|daisy|bluebell|tulip|orchid|bloom|starwort|bellflower|puffball|spirelet|lace|trumpet|sprig|sunflower|foxspire|sun_crown|tiger_lily|hollycup|torch_lily|giant_globe|starlight_spire|desert_sage|clump_/.test(n)) {
    const v = /tulip|bellflower|bluebell|trumpet|hollycup/.test(n) ? 1 : /puffball|giant_globe/.test(n) ? 2 : /spirelet|sprig|lace|foxspire|spire|torch_lily|sage/.test(n) ? 3 : /orchid|tiger_lily|bloom/.test(n) ? 4 : 0;
    return { fam: FAM.flower, v: v | (/^clump_/.test(n) ? 8 : 0), glow };
  }
  return null;
}

const VERT = `
uniform sampler2D tintMap, tileInfo; uniform float time, windStr, modelR; uniform vec2 windDir;
uniform vec4 push[8]; uniform float pushN;
uniform vec3 skyLight, ambient, keyDir, keyRad, torchLight; uniform float fogNear, fogFar;
attribute vec4 i0, i1, i2;      // i0: cell x, base y, cell z, stack height; i1: family, variant, seed, light byte; i2: colours A, B, C (24-bit), tile
varying vec3 vCol, vLight, vAcc; varying vec2 vT; varying vec4 vX;   // vX: fog, model fade, pattern, emissive
varying vec3 vL;                 // the fragment in the box's own coordinates (-1..1 per axis): round clipping, gills, rims
flat varying float vSeed, vRound, vSp;
vec4 hash42(vec2 p){ vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
vec3 unpack(float v){ return pow(vec3(floor(v / 65536.0), mod(floor(v / 256.0), 256.0), mod(v, 256.0)) / 255.0, vec3(2.2)); }
const float T = 0.0625;
// a part: centre (cell-local, y up from the ground), half size, yaw, pitch, albedo, pattern, emissive, LOD rank, the
// sub-plant's height (for the shear) and lean
struct Part { vec3 c; vec3 h; float yaw, pitch; vec3 col; float pat, emis, rank, H; vec2 lean, tilt; float round, sp, layer; bool ok; };
vec3 upOf(float yaw, float p){ return vec3(sin(p) * sin(yaw), cos(p), sin(p) * cos(yaw)); }
// a mushroom (Leif 2026-11-29: "must look a lot more like mushrooms ... it can't just look like a block"): sub-block voxels
// clipped round (each box is cut to a circle around its axis in the fragment shader: octagon-to-round silhouettes), a
// tapered stem (a bulb at the foot for the stout kinds), a ring on the stem, a cap of three or four stacked round layers
// (dome, bell, funnel, flat umbrella, cone), gills on the underside, a lighter or darker rim, spots / streaks per species,
// a lean of its own. role: 0 stem (lower / whole), 1 stem upper, 2 ring, 3 cap rim (gills under it), 4 cap middle, 5 cap
// top, 6 crown. sp: 0 dome, 1 ink-cap bell, 2 chanterelle funnel, 3 flat brown / tan, 4 red spotted, 5 glowing cone,
// 6 button cluster, 7 pale ghost umbrella
void mushroom(inout Part P, int m, int role, float sp, float seed, float scl, float cnt, vec3 A, vec3 B, vec3 C, float glow){
  if (float(m) >= cnt) return;
  vec4 R = hash42(vec2(seed, float(m) + 40.0)), Q = hash42(vec2(seed, float(m) + 47.0));
  float ga = float(m) * 2.399 + R.x * 1.2;
  vec2 at = m == 0 ? (R.xy - 0.5) * 0.1 : vec2(cos(ga), sin(ga)) * (0.12 + 0.06 * float(m) + 0.06 * R.y);
  float s = (m == 0 ? 1.0 : 0.45 + 0.4 * R.z) * scl * (0.8 + 0.4 * R.w) * (sp == 6.0 ? 0.55 : 1.0);
  // per species (texels at s = 1): stem height / width, cap layers (width, height) rim..crown, ring
  float sh = 5.0, sw = 1.5, bulb = 1.0; vec4 cw = vec4(7.0, 6.2, 4.6, 2.6), ch = vec4(0.8, 1.2, 1.0, 0.6); float ring = 1.0, capY = 0.0;
  if (sp == 1.0) { sh = 7.0; sw = 1.2; cw = vec4(4.4, 4.0, 3.2, 2.0); ch = vec4(1.6, 2.0, 1.6, 1.0); capY = -2.4; ring = 0.0; }
  else if (sp == 2.0) { sh = 3.0; sw = 1.7; bulb = 0.8; cw = vec4(3.2, 5.0, 6.6, 0.0); ch = vec4(1.0, 1.0, 0.8, 0.0); ring = 0.0; }
  else if (sp == 3.0) { sh = 4.0; sw = 1.4; cw = vec4(8.0, 7.0, 5.0, 0.0); ch = vec4(0.7, 0.8, 0.5, 0.0); ring = 0.0; }
  else if (sp == 4.0) { sh = 5.5; sw = 2.0; bulb = 1.35; cw = vec4(8.2, 7.2, 5.6, 3.2); ch = vec4(1.0, 1.5, 1.2, 0.8); }
  else if (sp == 5.0) { sh = 6.0; sw = 1.0; cw = vec4(5.0, 4.0, 2.8, 1.4); ch = vec4(0.7, 1.0, 1.0, 0.9); ring = 0.0; }
  else if (sp == 6.0) { sh = 3.5; sw = 1.6; cw = vec4(5.0, 4.4, 3.0, 0.0); ch = vec4(1.0, 1.3, 1.0, 0.0); ring = 0.0; }
  else if (sp == 7.0) { sh = 7.5; sw = 1.0; cw = vec4(6.4, 5.2, 3.2, 0.0); ch = vec4(0.6, 0.6, 0.6, 0.0); }
  sh *= 0.85 + 0.3 * Q.x;
  P.ok = true; P.rank = m == 0 ? 0.0 : 1.0; P.round = 1.0; P.sp = sp;
  P.yaw = Q.y * 6.283 + float(role) * 0.393;                               // each layer turned a little: rounder from every side
  P.H = (sh + ch.x + ch.y + ch.z) * s * T;
  P.tilt = (Q.zw - 0.5) * (m == 0 ? 0.25 : 0.6);                           // leaning out of the cluster, the small ones more
  if (m > 0) P.tilt += normalize(at + 1e-4) * 0.25;
  float y = (sh + capY) * s;                                               // the cap's underside
  if (role == 0) { float hh = m == 0 ? sh * 0.45 : sh; P.c = vec3(at.x, hh * 0.5 * s * T, at.y); P.h = vec3(sw * (m == 0 ? bulb : 1.0) * s, hh * 0.5 * s, sw * (m == 0 ? bulb : 1.0) * s) * T * 0.5 + vec3(0.25 * T, 0.0, 0.25 * T); P.col = B; P.pat = 8.0; }
  else if (role == 1) { float y0 = sh * 0.45 * s, y1 = sh * s; P.c = vec3(at.x, (y0 + y1) * 0.5 * T, at.y); P.h = vec3(sw * 0.4 * s + 0.2, (y1 - y0) * 0.5, sw * 0.4 * s + 0.2) * T; P.col = B * 1.05; P.pat = 8.0; P.rank = 0.0; }
  else if (role == 2) { if (ring < 0.5) { P.ok = false; return; } P.c = vec3(at.x, sh * 0.72 * s * T, at.y); P.h = vec3((sw * 0.5 + 0.9) * s, 0.35 * s, (sw * 0.5 + 0.9) * s) * T; P.col = B * 1.15; P.pat = 9.0; P.rank = 1.0; }
  else {
    int li = role - 3; float w = cw[li], hh = ch[li];
    if (w <= 0.0) { P.ok = false; return; }
    for (int j = 0; j < 3; j++) if (j < li) y += ch[j] * s;
    w *= s * (0.9 + 0.2 * R.z); hh *= s;
    P.c = vec3(at.x, (y + hh * 0.5) * T, at.y); P.h = vec3(w * 0.5, hh * 0.5, w * 0.5) * T;
    P.col = A * (li == 0 ? 0.92 : 1.0 + 0.05 * float(li)); P.pat = 7.0 + float(li) * 0.01; P.layer = float(li);
    P.emis = glow * (sp == 5.0 ? 1.0 : 0.7);
    if (li >= 2) P.rank = m == 0 ? 1.0 : 2.0;
  }
  if (role <= 2) P.emis = glow * 0.15;
}
Part part(int i, float fam, float v, float seed, float n, vec3 A, vec3 B, vec3 C, float glow){
  Part P; P.c = vec3(0.0); P.h = vec3(0.0); P.yaw = 0.0; P.pitch = 0.0; P.col = A; P.pat = 0.0; P.emis = 0.0; P.rank = 0.0; P.H = 1.0; P.lean = vec2(0.0); P.tilt = vec2(0.0); P.round = 0.0; P.sp = 0.0; P.layer = 0.0; P.ok = false;
  vec4 S = hash42(vec2(seed, 1.7));
  if (fam == 1.0) {   // mushrooms: 1-3 of stem / cap / top
    // the first mushroom 7 parts (two-part stem, ring, four cap layers), up to four more of 4 (stem, three cap layers)
    float cnt = v == 6.0 ? 3.0 + floor(S.x * 2.99) : 1.0 + step(0.35, S.x) + step(0.7, S.z) + step(0.88, S.w);
    if (i < 7) mushroom(P, 0, i, v, seed, 1.0, cnt, A, B, C, glow);
    else if (i < 23) { int m = 1 + (i - 7) / 4, k = (i - 7) - (m - 1) * 4; mushroom(P, m, k == 0 ? 0 : k + 2, v, seed, 1.0, cnt, A, B, C, glow); }
  } else if (fam == 2.0) {   // flowers: stem, two leaves, a head of four boxes; clumps three
    int f = i / 7, k = i - f * 7;
    float nf = v >= 8.0 ? 3.0 : 1.0, hv = mod(v, 8.0);
    if (float(f) >= nf) return P;
    vec4 R = hash42(vec2(seed, float(f) + 9.0));
    vec2 at = f == 0 ? (R.xy - 0.5) * (nf > 1.0 ? 0.1 : 0.22) : vec2(cos(R.x * 6.283 + float(f) * 2.1), sin(R.x * 6.283 + float(f) * 2.1)) * (0.2 + 0.08 * R.y);
    float H = (0.40 + 0.22 * R.z) * (n > 1.5 ? 2.3 : 1.0) * (f > 0 ? 0.82 : 1.0);
    float yaw = R.w * 6.283;
    P.ok = true; P.H = H; P.lean = (R.yx - 0.5) * 0.16 * H; P.yaw = yaw;
    if (k == 0) { P.c = vec3(at.x, H * 0.5, at.y); P.h = vec3(0.5 * T, H * 0.5, 0.5 * T); P.col = B; }
    else if (k <= 2) {
      float lh = H * (k == 1 ? 0.3 : 0.16), len = (3.5 + 1.5 * R.z) * T * (n > 1.5 ? 1.5 : 1.0), py = k == 1 ? 1.0 : 1.15;
      P.yaw = yaw + (k == 1 ? 0.0 : 2.6); P.pitch = py; P.rank = 1.0;
      P.c = vec3(at.x, lh, at.y) + upOf(P.yaw, py) * len * 0.5; P.h = vec3(1.2 * T, len * 0.5, 0.25 * T); P.col = B * 0.85; P.pat = 5.0;
    } else {
      float y = H; P.col = A;
      if (hv == 1.0) {          // cup / bell: a cup of three texels, a lip, a dark throat
        if (k == 3) { P.c = vec3(at.x, y + 1.5 * T, at.y); P.h = vec3(1.5, 1.5, 1.5) * T; }
        else if (k == 4) { P.c = vec3(at.x, y + 3.2 * T, at.y); P.h = vec3(1.9, 0.3, 1.9) * T; P.col = A * 1.12; P.rank = 1.0; }
        else if (k == 5) { P.c = vec3(at.x, y + 3.3 * T, at.y); P.h = vec3(0.8, 0.3, 0.8) * T; P.col = C * 0.5; P.rank = 2.0; }
        else P.ok = false;
      } else if (hv == 2.0) {   // a ball (puffball, globe)
        if (k == 3) { P.c = vec3(at.x, y + 2.0 * T, at.y); P.h = vec3(2.0, 1.8, 2.0) * T; }
        else if (k == 4) { P.c = vec3(at.x, y + 2.0 * T, at.y); P.h = vec3(1.3, 2.4, 1.3) * T; P.col = A * 1.1; P.yaw += 0.785; P.rank = 1.0; }
        else P.ok = false;
      } else if (hv == 3.0) {   // a spike of buds narrowing upward
        float j = float(k - 3), sz = 1.3 - 0.22 * j;
        P.c = vec3(at.x, y + (1.0 + j * 2.2) * T, at.y); P.h = vec3(sz, 0.9, sz) * T; P.col = A * (1.0 + 0.06 * j); P.yaw += j * 0.6; P.rank = j > 1.5 ? 1.0 : 0.0;
      } else {                  // disc of petals (daisy, starwort, sunflower) or a star (orchid, lily)
        bool star = hv == 4.0;
        if (k == 3) { P.c = vec3(at.x, y + 0.6 * T, at.y); P.h = vec3(1.0, 0.8, 1.0) * T; P.col = C; }
        else if (k == 4) { P.c = vec3(at.x, y + 0.3 * T, at.y); P.h = star ? vec3(2.8, 0.4, 0.8) * T : vec3(2.8, 0.4, 1.0) * T; P.pitch = star ? 0.25 : 0.0; }
        else if (k == 5) { P.c = vec3(at.x, y + 0.3 * T, at.y); P.h = star ? vec3(0.8, 0.4, 2.8) * T : vec3(1.0, 0.4, 2.8) * T; P.pitch = star ? -0.25 : 0.0; }
        else { P.c = vec3(at.x, y + 0.25 * T, at.y); P.h = vec3(2.0, 0.35, 2.0) * T; P.yaw += 0.785; P.col = A * 0.88; P.rank = 2.0; }
      }
    }
  } else if (fam == 3.0) {   // ferns: fronds of three bent flat segments with leaflets
    if (i >= 21) { if (v >= 4.0) mushroom(P, 0, i == 21 ? 0 : i + 2 - 20, 0.0, seed + 0.37, 0.7, 1.0, C, vec3(0.8, 0.75, 0.62), vec3(0.9), glow); P.rank = max(P.rank, 1.0); return P; }
    int f = i / 3, k = i - f * 3;
    bool br = mod(v, 2.0) == 1.0;
    float F = (br ? 5.0 : 6.0) + step(0.5, S.x);
    if (float(f) >= F) return P;
    vec4 R = hash42(vec2(seed, float(f) + 21.0));
    float yaw = (float(f) + 0.35 * R.x) / F * 6.283 + S.y * 6.283;
    float a0 = (br ? 0.22 : 0.38) + 0.3 * R.y, da = 0.38 + 0.2 * R.z, L = (4.0 + 2.0 * R.w) * T * (br ? 1.35 : 1.0) * (0.85 + 0.3 * S.z);
    vec3 p = vec3(0.0, 0.02, 0.0);
    for (int j = 0; j < 2; j++) if (j < k) p += upOf(yaw, a0 + float(j) * da) * L;
    float a = a0 + float(k) * da, w = (k == 0 ? 2.6 : k == 1 ? 2.2 : 1.3) * T;
    P.ok = true; P.yaw = yaw; P.pitch = a; P.c = p + upOf(yaw, a) * L * 0.5; P.h = vec3(w, L * 0.5, 0.2 * T);
    P.col = A * (0.8 + 0.12 * float(k)) * (0.9 + 0.2 * R.x); P.pat = 2.0; P.rank = (k == 2 || f >= 5) ? 1.0 : 0.0; P.H = 0.55; P.lean = vec2(0.0);
    if (mod(floor(v / 2.0), 2.0) == 1.0 && k == 2) { P.col = C; P.emis = glow * 0.8; }
  } else if (fam == 4.0) {   // bushes: leafy clumps on twigs, berries / blossoms on the surface
    float st = floor(v / 4.0), kind = mod(v, 4.0), sc = 0.45 + 0.18 * st;
    vec4 R = hash42(vec2(seed, float(i) + 3.0));
    P.ok = true; P.H = 0.85 * sc; P.lean = vec2(0.0); P.yaw = R.w * 6.283; P.pat = 3.0;
    if (i < 16) {
      vec3 d = normalize(R.xyz - 0.5 + vec3(0.0, 0.08, 0.0)); float r = (i >= 12 ? 1.0 : pow(fract(R.w * 13.7), 0.4)) * 0.36 * sc;
      P.c = vec3(0.0, 0.4 * sc, 0.0) + d * r * vec3(1.0, 0.8, 1.0); P.c.y = max(P.c.y, 0.08);
      float hs = (1.5 + 1.1 * fract(R.z * 7.1)) * T * (0.7 + 0.3 * sc);
      P.h = vec3(hs); P.col = A * (0.68 + 0.4 * P.c.y / (0.8 * sc)) * (0.9 + 0.2 * fract(R.x * 5.3));
      P.rank = i < 8 ? 0.0 : i < 12 ? 1.0 : 2.0;
      if (i >= 12 && kind > 0.5) { P.h = vec3(0.8 * T); P.col = C; P.pat = 0.0; P.rank = 1.0; P.c = vec3(0.0, 0.4 * sc, 0.0) + d * (0.36 * sc + 0.5 * T) * vec3(1.0, 0.8, 1.0); }
    } else if (i < 18) { P.c = vec3((float(i) - 16.5) * 0.08, 0.1 * sc, 0.03); P.h = vec3(0.6 * T, 0.1 * sc, 0.6 * T); P.col = vec3(0.07, 0.045, 0.025); P.pat = 0.0; P.rank = 1.0; }
    else P.ok = false;
  } else if (fam == 7.0) {   // dead bush: branching twigs
    if (i >= 9) return P;
    int pi = i < 3 ? i : i - 3 * (i / 3);
    vec4 Rp = hash42(vec2(seed, float(pi) + 61.0)), R = hash42(vec2(seed, float(i) + 61.0));
    float yawP = float(pi) * 2.09 + S.x * 6.283, aP = 0.25 + 0.35 * Rp.x, LP = 0.26 + 0.16 * Rp.y;
    P.ok = true; P.H = 0.6; P.col = B * (0.8 + 0.3 * R.z); P.rank = i < 3 ? 0.0 : 1.0;
    if (i < 3) { P.yaw = yawP; P.pitch = aP; P.c = upOf(yawP, aP) * LP * 0.5; P.h = vec3(0.55 * T, LP * 0.5, 0.55 * T); }
    else { float yw = yawP + (R.x - 0.5) * 1.8, a = aP + 0.35 + 0.3 * R.y, L = 0.14 + 0.12 * R.w; vec3 b0 = upOf(yawP, aP) * LP * (i < 6 ? 0.55 : 0.85);
      P.yaw = yw; P.pitch = a; P.c = b0 + upOf(yw, a) * L * 0.5; P.h = vec3(0.45 * T, L * 0.5, 0.45 * T); }
  } else if (fam == 5.0) {   // crops by growth stage
    float st = mod(v, 4.0), kind = floor(v / 4.0), hs = 0.3 + 0.233 * st;
    if (kind == 0.0) {        // grain: five stalks, a leaf each, ears from stage 2
      int s = i / 3, k = i - s * 3; if (s >= 5) return P;
      vec4 R = hash42(vec2(seed, float(s) + 81.0));
      vec2 at = vec2(mod(float(s), 3.0) - 1.0, float(s / 3) - 0.5) * vec2(0.27, 0.36) + (R.xy - 0.5) * 0.12;
      float H = 0.85 * hs * (0.85 + 0.3 * R.z);
      P.ok = true; P.H = H; P.lean = (R.zw - 0.5) * 0.12 * H; P.yaw = R.w * 6.283;
      if (k == 0) { P.c = vec3(at.x, H * 0.5, at.y); P.h = vec3(0.5 * T, H * 0.5, 0.5 * T); P.col = st == 3.0 ? mix(B, C, 0.6) : B; }
      else if (k == 1) { float len = 0.12 + 0.12 * hs; P.pitch = 0.75; P.c = vec3(at.x, H * 0.35, at.y) + upOf(P.yaw, 0.75) * len * 0.5; P.h = vec3(0.9 * T, len * 0.5, 0.2 * T); P.col = B * 0.9; P.rank = 1.0; P.pat = 5.0; }
      else { if (st < 2.0) { P.ok = false; return P; } P.c = vec3(at.x, H + 2.0 * T, at.y); P.h = vec3(0.9, 2.2, 0.9) * T; P.col = st == 3.0 ? C : A * 1.1; P.pat = 6.0; }
    } else if (kind == 1.0) { // root crops: four tufts of three leaves, a crown at ripeness
      int s = i / 4, k = i - s * 4; if (s >= 4) return P;
      vec4 R = hash42(vec2(seed, float(s) + 91.0)), Q = hash42(vec2(seed, float(i) + 95.0));
      vec2 at = (vec2(mod(float(s), 2.0), float(s / 2)) - 0.5) * 0.46 + (R.xy - 0.5) * 0.1;
      P.ok = true; P.H = 0.4 * hs; P.lean = vec2(0.0);
      if (k < 3) { float len = (0.1 + 0.07 * st) * (0.8 + 0.4 * Q.x), a = 0.3 + 0.5 * Q.y; P.yaw = R.w * 6.283 + float(k) * 2.09; P.pitch = a;
        P.c = vec3(at.x, 0.0, at.y) + upOf(P.yaw, a) * len * 0.5; P.h = vec3(1.1 * T, len * 0.5, 0.25 * T); P.col = A * (0.85 + 0.2 * Q.z); P.pat = 5.0; P.rank = k == 2 ? 1.0 : 0.0; }
      else { if (st < 3.0) { P.ok = false; return P; } P.c = vec3(at.x, 0.6 * T, at.y); P.h = vec3(1.3, 0.8, 1.3) * T; P.col = C; P.rank = 1.0; }
    } else if (kind == 2.0) { // heads: a leafy ball (cabbage), tomatoes as a bush with fruit
      if (i >= 12) return P;
      vec4 R = hash42(vec2(seed, float(i) + 101.0));
      float r = (0.07 + 0.05 * st); vec3 d = normalize(R.xyz - 0.5);
      P.ok = true; P.H = 0.4; P.pat = 3.0; P.yaw = R.w * 6.283;
      P.c = vec3(0.0, r + 0.02, 0.0) + d * r * 0.8; P.h = vec3((1.2 + 0.8 * R.w) * T * (0.6 + 0.15 * st)); P.col = A * (0.75 + 0.35 * R.x); P.rank = i < 6 ? 0.0 : 1.0;
      if (i >= 9 && st >= 3.0) { P.col = C; P.h = vec3(1.0 * T); P.pat = 0.0; P.c = vec3(0.0, r + 0.02, 0.0) + d * (r + T); }
    } else {                  // nubs (ember wart, cinder bulbs)
      if (i >= 10) return P;
      vec4 R = hash42(vec2(seed, float(i / 2) + 111.0));
      vec2 at = (R.xy - 0.5) * 0.7; float hh = (1.0 + 2.0 * R.z) * (0.4 + 0.2 * st);
      P.ok = true; P.H = 0.3; P.yaw = R.w * 6.283;
      if (mod(float(i), 2.0) == 0.0) { P.c = vec3(at.x, hh * 0.5 * T, at.y); P.h = vec3(0.9, hh * 0.5, 0.9) * T; P.col = A * 0.8; }
      else { P.c = vec3(at.x, (hh + 1.0) * T, at.y); P.h = vec3(1.4, 1.0, 1.4) * T; P.col = A; P.emis = glow * 0.8; P.rank = 1.0; }
    }
  } else if (fam == 8.0) {   // grass tufts: ten 3D blades of two bent segments; plume grass carries plumes
    int b = i / 2, k = i - b * 2;
    float sz = floor(v / 8.0), dry = mod(v, 2.0), frost = mod(floor(v / 2.0), 2.0), plume = mod(floor(v / 4.0), 2.0);
    if (b >= 10) {
      if (plume < 0.5 || i >= 22) return P;
      vec4 R = hash42(vec2(seed, float(i) + 151.0)); vec2 at = (R.xy - 0.5) * 0.3;
      P.ok = true; P.H = n; P.lean = (R.zw - 0.5) * 0.1 * n;
      float hy = n - 0.15 - 0.2 * R.z;
      if (i == 20 || i == 21) { P.c = vec3(at.x, hy - 0.45, at.y); P.h = vec3(0.4 * T, 0.45, 0.4 * T); P.col = B; P.rank = 1.0; if (i == 21) { P.c.y = hy + 0.02; P.h = vec3(1.4 * T, 0.12, 1.4 * T); P.col = C; P.pat = 6.0; P.rank = 0.0; } }
      return P;
    }
    vec4 R = hash42(vec2(seed, float(b) + 141.0));
    float yaw = (float(b) + 0.4 * R.x) * 2.399 + S.y * 6.283;                       // golden-angle fan
    float a0 = 0.08 + 0.3 * R.y, da = 0.25 + 0.3 * R.z;
    float L = (0.16 + 0.12 * R.w) * (sz == 0.0 ? 0.55 : sz == 1.0 ? 0.85 : 1.15) * (n > 1.5 ? 2.0 : 1.0) * (plume > 0.5 ? 1.3 : 1.0);
    vec3 p = vec3(0.0); p.xz = (S.zw - 0.5) * 0.2 + (hash42(vec2(seed, float(b) + 171.0)).xy - 0.5) * 0.22;
    if (k == 1) p += upOf(yaw, a0) * L;
    float a = a0 + float(k) * da, w = (k == 0 ? 1.0 : 0.6) * T;
    P.ok = true; P.yaw = yaw; P.pitch = a; P.c = p + upOf(yaw, a) * L * 0.5; P.h = vec3(w, L * 0.5, 0.2 * T);
    P.H = L * 1.8; P.pat = 5.0; P.rank = b >= 7 ? 1.0 : 0.0;
    P.col = A * (0.75 + 0.3 * R.x) * (k == 1 ? 1.12 : 0.92);
    if (dry > 0.5 && R.y > 0.5) P.col = mix(P.col, C, 0.6);
    if (frost > 0.5 && k == 1) P.col = mix(P.col, vec3(0.8, 0.85, 0.9), 0.5);
  } else if (fam == 6.0 && v == 0.0) {   // sugar cane (Leif 2026-11-29 214312: "a lot more detail ... like actual grass at the base"; R298:
    // "more natural at the top and bottom"): a clump of 3-4 jointed stalks of clearly different heights (node rings every third
    // of a block), a blade leaf off a middle node and a long leaf arching out of the top of each, a thinner pale young shoot on
    // every stalk, feathery seed plumes over the two tall ones; at the foot dry papery sheaths hugging the clump and grass
    float nst = 3.0 + step(0.4, S.x);
    int st = i < 4 ? i : i < 12 ? (i - 4) / 2 : i < 16 ? i - 12 : i < 18 ? i - 16 : 0;   // the stalk this part belongs to
    vec4 R = hash42(vec2(seed, float(st) + 131.0));
    vec2 at = st == 0 ? (R.xy - 0.5) * 0.1 : vec2(cos(R.x * 6.283 + float(st) * 1.9), sin(R.x * 6.283 + float(st) * 1.9)) * (0.13 + 0.1 * R.y);
    float Ht = n - 0.3 - (st == 0 ? 0.08 * R.z : st == 1 ? 0.2 + 0.2 * R.z : 0.36 + 0.28 * R.z);
    if (i < 18) {
      if (float(st) >= nst) return P;
      P.ok = true; P.H = n; P.lean = (R.zw - 0.5) * 0.08 * n;
      if (i < 4) { P.yaw = R.w * 6.283; P.c = vec3(at.x, Ht * 0.5, at.y); P.h = vec3(st == 0 ? 1.3 * T : 1.1 * T, Ht * 0.5, st == 0 ? 1.3 * T : 1.1 * T); P.col = B * (0.88 + 0.18 * R.x); P.pat = 4.0; P.round = 1.0; }
      else if (i < 12) {
        int q = (i - 4) - st * 2; vec4 Q = hash42(vec2(seed, float(i) + 141.0));
        float ly, len, a;
        if (q == 0) { ly = Ht * (0.45 + 0.25 * Q.x); len = (0.42 + 0.34 * Q.y) * min(1.0, 0.55 + 0.25 * n); a = 0.7 + 0.5 * Q.z; P.yaw = R.w * 6.283 + (Q.w - 0.5) * 0.9; P.col = A * (0.8 + 0.25 * Q.x); }
        else { ly = Ht - 0.06; len = 0.36 + 0.26 * Q.y; a = 0.5 + 0.55 * Q.z; P.yaw = R.w * 6.283 + 3.1416 + (Q.w - 0.5) * 1.2; P.col = A * 1.18; }
        P.pitch = a; P.c = vec3(at.x, ly, at.y) + upOf(P.yaw, a) * len * 0.5; P.h = vec3(1.0 * T, len * 0.5, 0.2 * T); P.pat = 5.0;
      } else if (i < 16) {                     // the young shoot out of the top: thin and pale, narrowing the end
        float L = 0.2 + 0.12 * R.x;
        P.yaw = R.w * 6.283; P.c = vec3(at.x, Ht + L * 0.5, at.y); P.h = vec3(0.55 * T, L * 0.5, 0.55 * T); P.col = mix(A * 1.35, C, 0.15); P.round = 1.0;
      } else {                                 // a feathery plume over the two tallest stalks of a grown cane
        if (n < 2.0) { P.ok = false; return P; }
        P.yaw = R.w * 6.283; P.pitch = 0.18; P.c = vec3(at.x, Ht + 0.31 + 0.12 * R.x, at.y); P.h = vec3(1.5 * T, 0.17, 1.5 * T); P.col = mix(C, vec3(0.72, 0.68, 0.56), 0.55); P.pat = 0.5;
      }
    } else {                                   // the foot: two dry sheaths, four blades of grass
      int b = i - 18; vec4 Q = hash42(vec2(seed, float(b) + 151.0));
      P.ok = true; P.H = 0.5; P.pat = 5.0;
      float yw = float(b) * (b < 2 ? 3.1416 : 1.5708) + Q.x * 1.2;
      float a = b < 2 ? 0.12 + 0.2 * Q.y : 0.45 + 0.6 * Q.y, len = b < 2 ? 0.36 + 0.2 * Q.z : 0.28 + 0.24 * Q.z;
      P.yaw = yw; P.pitch = a; P.c = vec3(sin(yw), 0.0, cos(yw)) * 0.09 + upOf(yw, a) * len * 0.5; P.h = vec3(b < 2 ? 1.2 * T : 0.9 * T, len * 0.5, 0.2 * T);
      P.col = b < 2 ? C * (0.48 + 0.26 * Q.w) : A * (0.68 + 0.25 * Q.w); P.rank = b < 4 ? 0.0 : 1.0;
    }
  } else if (fam == 6.0) {   // reeds / cane / rush / cattails: segmented stalks through the stack
    int s = i / 6, k = i - s * 6;
    float ns = v == 2.0 ? 4.0 : v == 1.0 ? 2.0 + step(0.5, S.x) : 3.0;
    if (float(s) >= ns) return P;
    vec4 R = hash42(vec2(seed, float(s) + 131.0));
    vec2 at = s == 0 ? (R.xy - 0.5) * 0.12 : vec2(cos(R.x * 6.283 + float(s) * 1.9), sin(R.x * 6.283 + float(s) * 1.9)) * (0.16 + 0.12 * R.y);
    float Ht = n - 0.05 - 0.3 * R.z * (s > 0 ? 1.0 : 0.3), w = v == 2.0 ? 0.5 * T : v == 1.0 ? 0.6 * T : 1.0 * T;
    P.ok = true; P.H = n; P.lean = (R.zw - 0.5) * 0.1 * n; P.yaw = R.w * 6.283;
    if (k < 4) {
      float y0 = float(k), y1 = min(float(k) + 1.0, Ht);
      if (y0 >= Ht || float(k) >= n) { P.ok = false; return P; }
      P.c = vec3(at.x, (y0 + y1) * 0.5, at.y); P.h = vec3(w, (y1 - y0) * 0.5, w); P.col = B * (0.9 + 0.15 * R.x); P.pat = v == 0.0 ? 4.0 : 0.0;
    } else if (k == 4) {
      float ly = 0.25 + R.y * 0.5 * min(n, 2.0), len = 0.3 + 0.25 * R.z, a = 0.45 + 0.3 * R.x;
      P.yaw += 1.3; P.pitch = a; P.c = vec3(at.x, ly, at.y) + upOf(P.yaw, a) * len * 0.5; P.h = vec3(0.8 * T, len * 0.5, 0.2 * T); P.col = A * 0.9; P.rank = 1.0;
    } else {
      if (v != 1.0) { P.ok = false; return P; }
      P.c = vec3(at.x, Ht - 0.2, at.y); P.h = vec3(1.3 * T, 0.16, 1.3 * T); P.col = C;
    }
  }
  return P;
}
void main(){
  int pi = int(position.x + 0.5), fk = int(position.y + 0.5), cn = int(position.z + 0.5);
  vec3 base = vec3(i0.x + 0.5, i0.y, i0.z + 0.5);
  float d = length(base.xz - cameraPosition.xz);
  vec4 c0 = projectionMatrix * viewMatrix * vec4(base + vec3(0.0, 0.5, 0.0), 1.0);
  float mx = 1.6 * projectionMatrix[0][0], my = 1.6 * projectionMatrix[1][1];
  float fade = smoothstep(modelR * 0.8, modelR, d);
  if (d > modelR || abs(c0.x) > c0.w + mx || abs(c0.y) > c0.w + my || c0.w < -1.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // projected-size LOD: detail parts drop with distance (rank 2 within 6 blocks, rank 1 within 12)
  float lodMax = d < 6.0 ? 2.0 : d < 12.0 ? 1.0 : 0.0;
  float glow = mod(i1.y, 2.0), v = floor(i1.y / 2.0);
  // colours: tinted tiles take the biome tint (A and B are the plant's greens), C keeps its own
  ivec2 TI = ivec2(int(mod(i2.w, 1024.0)), int(floor(i2.w / 1024.0)) * 8);
  float tk = mod(floor(texelFetch(tileInfo, TI, 0).b * 255.0 + 0.5), 128.0);
  vec3 tint = tk > 0.5 && tk < 2.5 ? pow(texelFetch(tileInfo, TI + ivec2(0, 7), 0).rgb * 2.55 * texelFetch(tintMap, ivec2(mod(i0.xz, 1024.0)), 0).rgb * 2.0, vec3(2.2)) : vec3(1.0);
  vec3 A = unpack(i2.x) * tint, B = unpack(i2.y) * tint, C = unpack(i2.z);
  Part P = part(pi, i1.x, v, i1.z, i0.w, A, B, C, glow);
  if (!P.ok || P.rank > lodMax) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // the box: local axes from yaw / pitch, the face of axis fk turned toward the camera, corner cn
  float cy = cos(P.yaw), sy = sin(P.yaw), cp = cos(P.pitch), sp = sin(P.pitch);
  vec3 ax[3] = vec3[3](vec3(cy, 0.0, -sy), vec3(sp * sy, cp, sp * cy), vec3(cp * sy, -sp, cp * cy));
  float hs[3] = float[3](P.h.x, P.h.y, P.h.z);
  vec3 cw = base + P.c;
  vec3 n = ax[fk]; float sg = dot(n, cameraPosition - cw) >= 0.0 ? 1.0 : -1.0; n *= sg;
  int a1 = fk == 0 ? 1 : 0, a2 = fk == 2 ? 1 : 2;
  float u = (cn == 1 || cn == 2) ? 1.0 : -1.0, w = cn >= 2 ? 1.0 : -1.0;
  vec3 pw = cw + n * hs[fk] + ax[a1] * u * hs[a1] + ax[a2] * w * hs[a2];
  vT = vec2(u * hs[a1], w * hs[a2]) * 16.0; vT.x += float(fk) * 31.0;
  vec3 lc = vec3(0.0); lc[fk] = sg; lc[a1] = u; lc[a2] = w; vL = lc; vRound = P.round; vSp = P.sp + P.layer * 10.0;
  // wind and pushers shear by height (the root fixed): chained boxes stay joined
  float yl = max(pw.y - base.y, 0.0), t = clamp(yl / max(P.H, 0.05), 0.0, 1.3);
  vec4 H = hash42(i0.xz * 1.37 + 3.1);
  float along = dot(base.xz, windDir);
  float gust = 0.45 + 0.45 * sin(along * 0.35 - time * 2.2 + 2.0 * sin(dot(base.xz, vec2(0.11, 0.07)) + time * 0.4)) + 0.2 * sin(along * 1.1 - time * 3.7 + H.y * 2.0);
  float stiff = i1.x == 1.0 ? 0.025 : i1.x == 6.0 ? 0.11 + 0.06 * i0.w : i1.x == 4.0 ? 0.05 : i1.x == 8.0 ? 0.2 : 0.12;
  float sw = windStr * gust * stiff + sin(time * (1.3 + H.z) + H.w * 6.28) * stiff * 0.3 * (0.3 + windStr);
  vec2 off = (windDir * sw + vec2(-windDir.y, windDir.x) * sin(time * (0.9 + H.x) + H.y * 6.28) * stiff * 0.25 * windStr + P.lean) * t * t;
  for (int q = 0; q < 4; q++) {
    if (float(q) >= pushN) break;
    vec4 Q = push[q]; vec2 dp = base.xz - Q.xz; float L = length(dp);
    if (L < Q.w + 0.3 && abs(base.y - Q.y) < 2.0) { float f = 1.0 - L / (Q.w + 0.3); off += dp / max(L, 0.05) * f * (i1.x == 1.0 ? 0.03 : 0.35) * t * t * max(P.H, 0.3); }
  }
  pw.xz += off + P.tilt * yl;                                        // + a straight lean of its own (mushrooms)
  vCol = P.col; vAcc = C; vSeed = float(pi) * 7.13 + i1.z * 31.0;
  // light: the cell's sky / block light, the key light on this face (open sky only), torch light, ambient
  float L8 = i1.w, sky = floor(L8 / 16.0) / 15.0, blkL = mod(L8, 16.0) / 15.0;
  float sunVis = smoothstep(0.8, 1.0, sky);
  float ao = mix(0.55, 1.0, clamp(yl / max(P.H * 0.7, 0.1), 0.0, 1.0));   // darker near the root: the plant shades itself
  vLight = (skyLight * sky * sky * (0.78 + 0.22 * n.y) + keyRad * 0.75 * max(dot(n, keyDir), 0.0) * sunVis + keyRad * 0.12 * max(keyDir.y, 0.1) * sunVis + torchLight * vec3(1.0, 0.48, 0.15) * blkL * blkL + ambient) * ao;
  vX = vec4(smoothstep(fogNear, fogFar, distance(pw, cameraPosition)), fade, P.pat + float(fk) * 10.0, P.emis);
  gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}`;

const FRAG = `
uniform vec3 fogColor;
varying vec3 vCol, vLight, vAcc; varying vec2 vT; varying vec4 vX;
varying vec3 vL;
flat varying float vSeed, vRound, vSp;
${TONE_GLSL}
const int BAYER4[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayer4(vec2 fc){ ivec2 q = ivec2(fc) & 3; return (float(BAYER4[q.x + q.y * 4]) + 0.5) / 16.0; }
float h21(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main(){
  if (bayer4(gl_FragCoord.xy) < vX.y) discard;                 // the far edge hands over to the plant layer's crosses
  // round voxels: the box cut to a circle around its own vertical axis (octagonal to round silhouettes, no square blocks)
  float rr = length(vL.xz);
  if (vRound > 0.5 && rr > 1.1) discard;
  vec2 tx = floor(vT + 64.0);                                    // this face's texel (pixel art: 1/16 block)
  float r = h21(tx + vSeed), pat = mod(vX.z + 0.5, 10.0) - 0.5, face = floor((vX.z + 0.5) / 10.0);   // face: the box axis (1 = the top for an upright box)
  float ay = face == 0.0 ? vT.x : vT.y;                          // texels along the box's local y on a side face
  vec3 alb = vCol * (0.9 + 0.2 * r);
  if (pat >= 6.99 && pat < 7.5) {                                         // a mushroom cap layer: species textures, rim, gills
    float sp = mod(vSp, 10.0), layer = floor(vSp / 10.0 + 0.01), ang = atan(vL.z, vL.x);
    vec2 cp = vL.xz * 8.0;                                                  // ~texel cells across the cap
    float cr = h21(floor(cp + 16.0) + vSeed * 0.37);
    if (face == 1.0 && vL.y < 0.0) {                                        // the underside: gills radiating from the stem
      alb = mix(vAcc, vCol, 0.25) * (sp == 4.0 || sp == 7.0 ? 1.1 : 0.7) * vec3(1.0, 0.92, 0.88);
      if (mod(floor(ang * 7.64 + 0.5), 2.0) > 0.5) alb *= 0.62;
      if (rr < 0.3) alb *= 0.6;
    } else {
      if (rr > 0.82 || face != 1.0) alb *= sp == 3.0 || sp == 2.0 ? 0.82 : 1.1;        // the rim: a lighter (or darker) edge
      if ((sp == 4.0 || sp == 0.0 && vSeed > 60.0) && cr > (sp == 4.0 ? 0.8 : 0.9) && layer > 0.5) alb = vAcc * 1.05;   // pale spots
      if (sp == 3.0 || sp == 2.0 || sp == 7.0) alb *= 0.9 + 0.2 * sin(ang * 13.0 + cr * 2.0);                     // radial streaks
      if (sp == 1.0) alb *= mix(1.0, 0.55, smoothstep(0.0, -1.0, vL.y) * step(layer, 0.5));                      // an ink cap's dark dripping edge
      if (sp == 5.0) alb *= 0.85 + 0.3 * h21(floor(vL.xy * 4.0 + 9.0) + vSeed);
      if (layer > 2.5) alb *= 1.08;
    }
  } else if (pat >= 7.99 && pat < 8.5) {                                  // a stem: fibres along it
    alb *= 0.9 + 0.18 * h21(vec2(floor(atan(vL.z, vL.x) * 2.5), floor(vL.y * 3.0)) + vSeed);
  } else if (pat >= 8.99 && pat < 9.5) {                                  // the ring: a ragged skirt
    if (face != 1.0 && vL.y < -0.2 && r < 0.3) discard;
  }
  else if (pat == 1.0 && face == 1.0 && r > 0.82) alb = vAcc;              // a toadstool's spots on the cap
  else if (pat == 1.0 && face != 1.0 && r > 0.9) alb = vAcc * 0.9;
  else if (pat == 2.0 && face == 2.0) {                                    // a frond: midrib and a comb of leaflets
    float ac = abs(vT.x - 62.0), ln = vT.y;
    if (ac > 0.6 && mod(floor(ln + 64.0), 2.0) > 0.5) discard;
    if (ac < 0.6) alb *= 0.78;
  } else if (pat == 3.0) {                                                 // a leafy clump: ragged texels, light and dark leaves
    if (r < 0.14) discard;
    alb *= r > 0.7 ? 1.15 : r < 0.3 ? 0.8 : 1.0;
  } else if (pat == 0.5) {                                                 // a feathery plume: mostly air, ragged
    if (r < 0.58) discard;
    alb *= r > 0.84 ? 1.18 : 0.9;
  } else if (pat == 4.0 && face != 1.0) {                                  // a cane stalk: a node ring every third of a block, the waxy band under it
    float m = mod(ay + 64.0, 5.333);
    alb *= m < 0.9 ? 1.28 : m < 1.9 ? 0.78 : 0.96 + 0.08 * h21(vec2(tx.x, 0.0) + vSeed);
  } else if (pat == 5.0 && face == 2.0) {                                  // a leaf: a darker midrib, a lighter edge
    if (abs(vT.x - 62.0) < 0.5) alb *= 0.8;
  } else if (pat == 6.0) {                                                 // an ear of grain: kernels
    alb *= mod(floor(ay + 64.0), 2.0) > 0.5 ? 1.12 : 0.85;
  }
  vec3 col = alb * vLight + alb * vX.w * 2.2;
  gl_FragColor = vec4(ewOut(mix(col, fogColor, vX.x)), 1.0);
}`;

// the template: PARTS boxes x 3 faces x 4 corners (position = part, face axis, corner)
function templateGeometry() {
  const pos = [], idx = [];
  for (let p = 0; p < PARTS; p++) for (let f = 0; f < 3; f++) {
    const b = pos.length / 3;
    for (let c = 0; c < 4; c++) pos.push(p, f, c);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.instanceCount = 0;
  return g;
}

const FALLBACK = { 8: [[0.3, 0.55, 0.2], [0.25, 0.45, 0.15], [0.6, 0.5, 0.3]], 1: [[0.62, 0.2, 0.12], [0.85, 0.8, 0.7], [0.95, 0.92, 0.85]], 2: [[0.8, 0.25, 0.3], [0.25, 0.5, 0.15], [0.95, 0.8, 0.2]], 3: [[0.3, 0.55, 0.2], [0.25, 0.45, 0.15], [0.6, 0.9, 0.5]],
  4: [[0.25, 0.48, 0.18], [0.3, 0.22, 0.12], [0.7, 0.1, 0.12]], 5: [[0.35, 0.6, 0.2], [0.3, 0.55, 0.18], [0.85, 0.7, 0.3]], 6: [[0.4, 0.6, 0.25], [0.45, 0.65, 0.3], [0.4, 0.25, 0.12]], 7: [[0.5, 0.38, 0.22], [0.45, 0.33, 0.2], [0.6, 0.5, 0.3]] };
const pack = (c) => (Math.round(Math.max(0, Math.min(1, c[0])) * 255) * 65536) + (Math.round(Math.max(0, Math.min(1, c[1])) * 255) * 256) + Math.round(Math.max(0, Math.min(1, c[2])) * 255);

export class PlantModels {
  constructor(game, u) {
    this.game = game; this.u = u; this.R = 0; this.cap = 0; this.n = 0; this.stats = { models: 0, ms: 0 };
    u.modelR = u.modelR || { value: 0 };
    this.geo = templateGeometry(); this.grow(1024);
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 0.5; this.mesh.name = 'grassfield-models'; this.mesh.visible = false;
    game.scene.add(this.mesh);
    this.fam = new Uint8Array(65536); this.var = new Uint8Array(65536); this.pal = new Map(); this._pix = null; this._ver = -1;
    this.refreshIds();
  }
  refreshIds() { this.fam.fill(0); this.var.fill(0); BLOCKS.forEach((b, i) => { const c = classify(b); if (c) { this.fam[i] = c.fam; this.var[i] = (c.v << 1) | c.glow; } }); }
  grow(n) {
    this.cap = n; this.a0 = new Float32Array(n * 4); this.a1 = new Float32Array(n * 4); this.a2 = new Float32Array(n * 4);
    for (const [k, a] of [['i0', this.a0], ['i1', this.a1], ['i2', this.a2]]) { const at = new THREE.InstancedBufferAttribute(a, 4); at.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(k, at); }
  }
  // three colours per tile from the atlas canvas: A the dominant upper / non-green colour (cap, petals), B the stem /
  // lower colour, C the accent (spots, a flower's centre, berries, an ear); sRGB 0-1
  palette(tile, fam) {
    const key = tile * 8 + fam; let p = this.pal.get(key); if (p) return p;
    p = FALLBACK[fam].map(pack);
    try {
      const cv = this.game.atlasCanvas, cols = this.u.cols?.value || 32;
      if (cv && cv.getContext) {
        const ts = Math.round(cv.width / cols), tc = tile % cols, tr = Math.floor(tile / cols);
        const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(tc * ts, tr * ts, ts, ts).data;
        const up = [0, 0, 0, 0], lo = [0, 0, 0, 0], gr = [0, 0, 0, 0], ng = [0, 0, 0, 0]; let acc = null, accS = -1, brt = null, brtL = -1;
        for (let y = 0; y < ts; y++) for (let x = 0; x < ts; x++) {
          const o = (y * ts + x) * 4; if (d[o + 3] < 128) continue;
          const r = d[o] / 255, g = d[o + 1] / 255, b = d[o + 2] / 255, mxc = Math.max(r, g, b), mnc = Math.min(r, g, b), sat = mxc - mnc, lum = 0.3 * r + 0.59 * g + 0.11 * b;
          const add = (a, w = 1) => { a[0] += r * w; a[1] += g * w; a[2] += b * w; a[3] += w; };
          if (y < ts * 0.45) add(up); if (y > ts * 0.6) add(lo);
          const green = g >= r && g >= b * 0.95;
          if (green) add(gr); else add(ng, 0.2 + sat * sat * 4);
          if (lum > brtL) { brtL = lum; brt = [r, g, b]; }
          if (!green && sat > accS && (ng[3] === 0 || Math.abs(r - ng[0] / ng[3]) + Math.abs(g - ng[1] / ng[3]) > 0.25)) { accS = sat; acc = [r, g, b]; }
        }
        const av = (a, f) => (a[3] > 0 ? [a[0] / a[3], a[1] / a[3], a[2] / a[3]] : f);
        const F = FALLBACK[fam];
        let A, B, C;
        if (fam === 1) { A = av(up, F[0]); B = av(lo, F[1]); C = brt || F[2]; }
        else if (fam === 2) { A = av(ng, F[0]); B = av(gr, F[1]); C = acc || brt || F[2]; }
        else if (fam === 7) { A = av(up, F[0]); B = av(ng, av(lo, F[1])); C = brt || F[2]; }
        else { A = av(gr, av(up, F[0])); B = av(lo, A); C = ng[3] > 0.5 ? av(ng, F[2]) : acc || F[2]; }
        p = [pack(A), pack(B), pack(C)];
      }
    } catch (e) { /* no canvas (node tests): the fallback colours */ }
    this.pal.set(key, p); return p;
  }
  setRadius(R) { this.R = R; this.u.modelR.value = R; }
  // the instance list: every model plant column the field has scanned within R of the camera
  rebuild(field) {
    const t0 = performance.now(), cam = this.game.camera.position, S = field.S, P = field.plantData, MB = field.modelBlk, MT = field.modelTop, R = this.R;
    const atl = this.game.atlas; if (atl && atl.version !== this._ver) { this._ver = atl.version; this.pal.clear(); }
    let n = 0; const cx = Math.floor(cam.x), cz = Math.floor(cam.z);
    if (R > 0 && P && MB) for (let dz = -R; dz < R; dz++) for (let dx = -R; dx < R; dx++) {
      if (dx * dx + dz * dz > R * R) continue;
      const x = cx + dx, z = cz + dz, col = ((z % S) + S) % S * S + ((x % S) + S) % S, id = MB[col];
      if (!id) continue;
      const q = col * 16; if (!(P[q + 2] & 16)) continue;
      if (n >= this.cap) { if (this.cap >= 16384) break; const o = [this.a0, this.a1, this.a2]; this.grow(this.cap * 2); this.a0.set(o[0]); this.a1.set(o[1]); this.a2.set(o[2]); }
      const by = (P[q + 6] << 8 | P[q + 7]) - 32768, cnt = P[q + 2] & 15, top = MT[col] || id;
      const fam = this.fam[id]; let v = this.var[id];
      let tile = BLOCKS[cnt > 1 && fam === FAM.flower ? top : id]?.tiles?.side ?? 0;
      const k = n * 4, seed = ((x * 73856093) ^ (z * 19349663) ^ (by * 83492791)) >>> 0;
      const sp = fam === FAM.flower ? flowerPick(tile, seed) : null;
      if (sp) { tile = sp.tile; v = (sp.shape << 1) | (v & 1); }
      const pal = this.palette(tile, fam);
      this.a0[k] = x; this.a0[k + 1] = by; this.a0[k + 2] = z; this.a0[k + 3] = cnt;
      this.a1[k] = fam; this.a1[k + 1] = v; this.a1[k + 2] = (seed % 8191) / 8191 * 97 + 0.5; this.a1[k + 3] = P[q + 3];
      this.a2[k] = pal[0]; this.a2[k + 1] = pal[1]; this.a2[k + 2] = pal[2]; this.a2[k + 3] = tile;
      n++;
    }
    for (const k of ['i0', 'i1', 'i2']) { const at = this.geo.getAttribute(k); at.needsUpdate = true; at.clearUpdateRanges?.(); at.addUpdateRange?.(0, n * 4); }
    this.n = n; this.geo.instanceCount = n; this.stats.models = n; this.stats.ms = performance.now() - t0;
  }
}
