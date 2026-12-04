// GPU particle grass (foliage builder, Leif 2026-11-29: "a particle system ... every single grass straw is different, not just
// the texture, and a lot smaller ... hundreds per block ... each moving with the wind"; John Lin's voxel engine as the reference).
// Every blade is its own tiny world-space column of texels (pixel art: one quad, the fragment keeps the blade's texels), generated entirely in the vertex
// shader from its instance id (vertex pulling, no per-blade CPU data): the id picks a cell on a nested lattice around the
// camera (1/16, 1/8 and 1/4 block, coarser with distance; the coarse lattices are subsets of the fine one, so a blade never
// changes or jumps when its ring changes), the cell hashes into the blade (position, height, width, taper, lean direction and
// amount, curve, brightness, hue, dry tip, stiffness, natural frequency, phase, kind), and a rank order over the fine lattice
// decides which blades exist at a given density (hundreds per block at your feet, thinning with distance; a blade grows out
// of the ground as its density arrives, and the far edge shrinks and dithers into the block's own grass colour).
// The CPU only keeps a small surface map (one RGBA8 texel per world column in a toroidal S x S window around the camera:
// the top ground block's height, its ground type, sky / block light above it, a 2-bit sun-contact shade, "a plant block
// stands here"), rebuilt one or two chunk columns per frame nearest first and when a block changes.
// Shape: a strip of width w (about one screen pixel, never thinner) tapering to a point, bent by lean * t^curve, facing the
// camera only around its thin axis (a line cannot be seen to turn). Wind: a travelling gust field along the wind (two waves,
// 18 and 6 blocks, plus a slow drift) times the weather's wind strength, bending each blade along its length (root fixed,
// tip most) by its own stiffness, plus a small flutter at the blade's own frequency and phase; storms thrash, calm days
// barely move. Pushers (player, mobs) bend blades away and flatten them. Foliage lives in the same system: tall grass,
// flowers (a coloured head on a stem, one kind per patch), herbs (short wide dark leaves), in patches by hash.
// Colour: the biome grass tint (tintMap, like the terrain) x the ground type x the blade's own brightness / hue, dark at the
// root, light at the tip, some tips dry; lit like the terrain (sky light^2, the key light where the sky is open x the contact
// shade x the cloud deck's shadow x Vibrant screen shadows when on, torch light, the same fog). All light is computed ONCE
// PER BLADE in the vertex shader at the root (a blade is a few pixels wide: per-pixel light would only cost); the fragment
// shader is albedo x light, fog, tone, dither.
// Cost: the vertex shader rejects an instance as early as it can (outside the ring band -> no grass ground / height band ->
// outside the view frustum, the root projected with 2.5 blocks of room for the blade's reach), so only the blades on screen
// pay for the hashes, the wind and the light; the far rings keep 1-2 segments per blade.
// Tiers (Options "Grass Field"): full = 3 lattices to 32 blocks (~150k instances, 256 blades/block at the feet, three draws),
// some = 2 lattices to 16 blocks (~26k, 40/block). Phones default to some, desktops to full.
import * as THREE from '../vendor/three.module.js';
import * as core from './core/core.js';
import { BLOCKS, BY_NAME } from './blocks.js';
import { isLeaf } from './core/mesh-js.js';
import { TONE_GLSL, CLOUD_FIELD } from './sky.js';
import { PlantModels } from './plantmodels.js';
import { GroundCover } from './groundcover.js';   // fallen leaves, petals, twigs, needles, spores, ember flakes lying on the ground blocks   // 3D voxel models of the near plants (mushrooms, flowers, ferns, bushes, crops, reeds)
// round 12 (perf builder: Math.hypot allocates on every call in V8, 24-46 MB/s of garbage in flight): sqrt in the per-frame paths
const hypR = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);

// ground types (surface texel B & 15): [block names, density multiplier, tint multiplier (over the biome tint), flowers allowed]
export const GROUND = [
  null,
  { names: ['grass', 'meadow_grass', 'lush_grass'], dens: 1, tint: [0.30, 0.56, 0.22], flowers: true, tall: true },
  { names: ['moss_block', 'moss_carpet', 'glow_moss', 'deep_moss', 'glowmoss_block'], dens: 0.7, tint: [0.30, 0.62, 0.30], flowers: false, tall: false, short: true },
  { names: ['podzol', 'rooted_dirt'], dens: 0.45, tint: [0.42, 0.50, 0.22], flowers: true, tall: true },
  { names: ['dirt', 'ashsoil', 'coarse_dirt', 'packed_mud'], dens: 0, tint: [0.50, 0.58, 0.26], flowers: false, tall: false },
  { names: ['mud', 'farmland'], dens: 0, tint: [0.44, 0.60, 0.30], flowers: false, tall: true },
  { names: ['snowy_grass'], dens: 0.2, tint: [0.62, 0.64, 0.50], flowers: false, tall: false, short: true },
  // the grass-block families (foliage builder, Leif 2026-11-29: "all grass blocks and variations need designs"): their own
  // colours (not the biome tint), blades and ground cover (groundcover.js); `alt` names take the family's second palette
  // (surface texel bit 7)
  { names: ['spore_turf', 'fungal_turf', 'violet_turf'], alt: ['violet_turf'], dens: 0.5, tint: [0.56, 0.5, 0.58], abs: true, short: true },   // 7 mycelium-likes: lilac-grey fuzz, glowing spore stalks
  { names: ['ember_turf', 'glimmer_turf'], alt: ['glimmer_turf'], dens: 0.6, tint: [0.62, 0.16, 0.1], abs: true, short: true },              // 8 nylium-likes (the Ember realm): wiry crimson / teal, ember tips
  { names: ['withered_grass', 'blighted_soil'], dens: 0.5, tint: [0.55, 0.5, 0.3], abs: true },                                              // 9 withered: straw and grey
  // dirt, mud, farmland and paths grow nothing (Leif 2026-12-01: "i dont think dirt should have any grass at all. only grass
  // blocks"; replaces the 11-29 ask for sparse grass on all dirt). Their entries stay for the ground type and its twigs / stones
  // 10 paths
  { names: ['trodden_path', 'dirt_path', 'grass_path'], dens: 0, tint: [0.46, 0.54, 0.26], short: true },
];

// ---------- shaders ----------
const VERT = `
uniform sampler2D surf, tintMap, cano; uniform vec4 heldLight; uniform vec3 heldLightColor; uniform float surfS, sFine, dens0, gR, time, windStr, pxW, bitsOn;
uniform vec4 ring;                                       // this draw's lattice: spacing, half side (cells), chebyshev radius, inner radius
uniform vec4 win[8];                                     // the lattice bands drawn this frame (first column, first row, width, rows): viewWindow
uniform vec2 ringR;                                      // the first two rings' radii (density knees)
uniform vec2 windDir; uniform vec4 push[8]; uniform float pushN;
uniform vec3 typeTint[11];
uniform sampler2D shadowTex;
uniform vec3 skyLight, ambient, keyDir, keyRad, torchLight; uniform float fogNear, fogFar, vibOn, shadowK; uniform vec2 shadowSize;
uniform float cshadow, cy, stormHere, ccover;
varying vec3 vCol; varying vec3 vLight; varying vec3 vF; varying vec4 vB, vS, vAc; varying float vFk;
${CLOUD_FIELD}
vec4 hash42(vec2 p){ vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
float h21(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
// the Vibrant screen-space shadow (shared with the terrain) read once per blade at its root's screen position
float vibShadow(vec2 ndc, float myDist){
  vec2 lp = (ndc * 0.5 + 0.5) * shadowSize - 0.5, b = floor(lp), f = lp - b;
  float acc = 0.0, wsum = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(float(k & 1), float(k >> 1));
    vec4 s = texelFetch(shadowTex, ivec2(clamp(b + o, vec2(0.0), shadowSize - 1.0)), 0);
    float d = (s.g + s.b / 255.0) * 1024.0;
    float w = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y) * exp(-abs(d - myDist) * 4.0 / max(myDist * 0.02, 0.15));
    acc += s.r * w; wsum += w;
  }
  return wsum > 1e-4 ? acc / wsum : 1.0;
}
// the view window's bands (viewWindow; GRASS_BANDS of them): an instance id -> its lattice cell offset in the square
// integer math (review round 2): float mod / floor(id / w) could round k * w / w just below k on some GPUs
vec2 bandCell(vec4 B[8], int id){
  for (int i = 0; i < 8; i++) { ivec4 b = ivec4(B[i] + 0.5); int n = b.z * b.w; if (id < n) { int r = id / b.z; return vec2(b.xy + ivec2(id - r * b.z, r)); } id -= n; }
  return vec2(-1e6);
}
void main(){
  float s = ring.x;
  vec2 cc = floor(cameraPosition.xz / s) + bandCell(win, gl_InstanceID) - ring.y;   // lattice cell (only the view's part of the square is drawn)
  vec2 ctr = (cc + 0.5) * s, dxz = ctr - cameraPosition.xz;
  float cheb = max(abs(dxz.x), abs(dxz.y));
  // the cheap rejections first (most instances of the outer rings end here): outside this ring's band, no grass ground,
  // out of the height band, outside the view frustum (the root projected, with room for the blade's reach)
  if (cheb < ring.w || cheb >= ring.z) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 fine = floor(cc * (s / sFine) + 0.5);             // the fine-lattice cell this blade belongs to (the same blade from every ring)
  vec2 hp = mod(fine, 4096.0);
  vec4 A = hash42(hp);
  // rank inside the 4x4 fine block: 0 = the coarsest lattice, 1..3 the middle one, the rest the fine one; the coarse lattices
  // are subsets of the fine one (a blade never changes with its ring). Round 15 (Leif: a circle pattern from above): a blade
  // of the coarse lattices lands on a hashed texel of its own 4x4 (2x2) block instead of the lattice point (no grid, no moire),
  // and its threshold is hashed (not the cell's position in the block), so the density's fade never draws rings.
  vec2 m4 = mod(fine, 4.0), m2 = mod(fine, 2.0);
  float rank, thBase;
  vec2 jit = vec2(0.0);
  if (m4 == vec2(0.0)) { rank = 0.0; thBase = A.z * 0.95; jit = floor(hash42(hp + 201.3).xy * 4.0); }
  else if (m2 == vec2(0.0)) { rank = 1.0; thBase = 0.55 + A.z * 3.3; jit = floor(hash42(hp + 201.3).xy * 2.0); }
  else { rank = 4.0 + A.w * 12.0; thBase = rank + A.z * 0.5; }
  vec2 wp = (fine + 0.5 + jit) * sFine;                     // the root: a texel centre of the block's 16-texel grid (pixel art)
  ivec2 ti = ivec2(mod(floor(wp), surfS));
  vec4 T = floor(texelFetch(surf, ti, 0) * 255.0 + 0.5);
  float type = mod(T.b, 16.0);
  float ty = T.r * 256.0 + T.g - 32768.0 + 1.0;             // the ground: the top face of the surface block
  if (type < 0.5 || abs(ty - cameraPosition.y) > 48.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 c0 = projectionMatrix * viewMatrix * vec4(wp.x, ty, wp.y, 1.0);
  float mx = 2.5 * projectionMatrix[0][0], my = 2.5 * projectionMatrix[1][1];   // room for a tall blade leaning toward the camera at the screen edge
  if (abs(c0.x) > c0.w + mx || c0.y > c0.w + my || c0.y < -c0.w - my) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float d = length(wp - cameraPosition.xz);
  // a blade exists where its threshold < density (per 4x4 block), so each coarser ring draws exactly the finer ring's survivors
  float th = thBase;
  // density per 4x4 fine block by distance: dens0 at the feet, 4 at the first knee, 1 at the second, then the far ring complete
  float dens = d < ringR.x ? mix(dens0, 4.0, smoothstep(2.0, ringR.x, d)) : mix(4.0, 1.0, smoothstep(ringR.x, ringR.y, d));
  const float DM[11] = float[11](0.0, 1.0, 0.7, 0.45, 0.0, 0.0, 0.2, 0.5, 0.6, 0.5, 0.0);   // = GROUND dens: dirt, mud, paths bare
  float alt = T.b > 127.5 ? 1.0 : 0.0;
  float dm = DM[int(type)] * (mod(floor(T.b / 64.0), 2.0) > 0.5 ? 0.6 : 1.0);    // fewer blades where a plant block already stands
  float fallK = floor(texelFetch(cano, ti, 0).b * 255.0 + 0.5);   // a leaf crown this far above the ground (0 = none)
  if (fallK > 0.5 && fallK < 2.5) dm = 0.0;                 // under a low crown: the blades would show through the leaf sprites' gaps
  // ?gfbits=1 (default off): ground bits in the field's own sprites, from the stable coarse lattice (a few per 16x16 column):
  // twigs under trees, stones and twigs on bare dirt and paths (a short leaning stick, a 2x2-texel pebble)
  float bitP = bitsOn > 0.5 && rank < 0.5 ? (type == 4.0 || type == 10.0 ? 0.012 : fallK > 0.5 && type < 6.5 ? 0.03 : 0.0) : 0.0;
  vec4 J2 = hash42(hp + 9.9);
  bool bit = J2.x < bitP;
  float grow = bit ? 1.0 : clamp((dens * dm - th) * 2.0, 0.0, 1.0);     // grows out of the ground as the density reaches this blade
  float far = 1.0 - smoothstep(gR * 0.75, gR, d);           // the far edge shrinks into the ground
  if (grow <= 0.0 || far <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 B = hash42(hp + 57.31), C = hash42(hp + 113.7);
  // kind: 0 grass, 1 tall grass, 2 flower (one colour per patch), 3 herb; patches by block hash, flowers and tall grass on the
  // stable ranks so they never pop with distance; moss / snow / dirt keep short grass only
  vec2 blk = floor(wp);
  float pat1 = h21(floor(blk / 7.0) + 5.1), pat2 = h21(floor(blk / 5.0) + 9.7), pat3 = h21(floor(blk / 4.0) + 2.9);
  bool rich = type == 1.0 || type == 3.0 || type == 5.0;
  float kind = 0.0;
  if (rich && (type != 5.0) && rank < 0.5 && pat1 > 0.6 && B.x < 0.14) kind = 2.0;
  else if (rich && rank < 3.5 && pat2 > 0.68 && B.x < 0.35) kind = 1.0;
  else if (type != 6.0 && type < 6.5 && rank < 3.5 && pat3 > 0.74 && B.x < 0.3) kind = 3.0;
  // spore stalks (mycelium-likes), ember-tipped wires (nylium-likes), moss sporophytes: a 1-texel stalk with a bright tip
  if (kind == 0.0 && rank < 3.5 && ((type == 7.0 && B.x < 0.22) || (type == 8.0 && B.x < 0.3) || (type == 2.0 && pat3 > 0.5 && B.x < 0.12))) kind = 4.0;
  if (bit) kind = (fallK > 0.5 || J2.y < 0.3) ? 5.0 : 6.0;
  float flowerKind = floor(h21(floor(blk / 7.0) + 2.2) * 5.99);
  // the blade (pixel art, Leif 2026-11-29: "it must be stylized pixel-art ... not normal triangles"): a column of world
  // texels (1/16 block, never under one screen pixel), a whole number of rows tall; lean, wind and pushers shift each row by
  // whole texels (a stair-stepped pixel spine, moving texel by texel), flat colour steps per row. One camera-facing quad per
  // blade spans the spine's reach; the fragment shader keeps only the blade's own texels (hard pixel edges, no thin tris).
  float hb = B.y, tuft = 0.8 + 0.4 * cfn(wp / 3.5 + 1.3);
  float hgt = kind == 0.0 ? (0.19 + 0.32 * hb * hb) * tuft * (type == 2.0 || type == 6.0 ? 0.55 : type == 7.0 ? 0.4 : type == 8.0 ? 0.7 : type == 4.0 || type == 5.0 ? 0.6 : type == 10.0 ? 0.45 : 1.0) : kind == 1.0 ? 0.55 + 0.4 * hb : kind == 2.0 ? 0.36 + 0.2 * hb : kind == 4.0 ? (type == 2.0 ? 0.12 : 0.2) + 0.12 * hb : kind == 5.0 ? 0.13 + 0.09 * hb : kind == 6.0 ? 0.1 : 0.14 + 0.06 * hb;
  float leanA = B.w * 6.2832, leanL = (0.04 + 0.32 * C.x * C.x) * hgt, curve = 1.3 + 1.4 * C.y;
  float stiff = 0.25 + 0.75 * C.z, freq = 1.1 + 1.7 * C.w, phase = A.z * 6.2832;
  if (kind > 4.5) { leanL = kind == 5.0 ? hgt * (0.7 + 0.3 * C.x) : 0.0; curve = 1.0; }   // a twig leans on the ground, a pebble stands
  hgt *= kind > 4.5 ? far : grow * far;
  // wind: travelling gusts along the wind (18 and 6 block waves, drifting), flutter at the blade's own frequency and phase
  float along = dot(wp, windDir);
  float g1 = sin(along * 0.35 - time * 2.2 + 2.0 * sin(dot(wp, vec2(0.11, 0.07)) + time * 0.4));
  float g2 = sin(along * 1.1 - time * 3.7 + A.y * 2.0);
  float gust = 0.45 + 0.45 * g1 + 0.2 * g2;      // visible waves rolling over the meadow, not a uniform lean
  float flutter = sin(time * freq * 6.2832 + phase) * 0.08 * windStr;   // small: the meadow moves together in the gusts
  float amp = windStr * (0.9 * gust) * (1.0 - 0.6 * stiff) * hgt;
  vec2 wind = windDir * (amp + flutter * hgt) + vec2(-windDir.y, windDir.x) * (flutter * 0.5 * hgt);
  // pushers bend the blade away and flatten it
  vec2 pushOff = vec2(0.0); float squash = 1.0;
  for (int k = 0; k < 4; k++) {
    if (float(k) >= pushN) break;
    vec4 P = push[k]; vec2 dp = wp - P.xz; float L = length(dp);
    if (L < P.w && abs(ty - P.y) < 1.6) { float f = 1.0 - L / P.w; pushOff += dp / max(L, 0.05) * f * 0.8 * hgt; squash *= 1.0 - f * 0.5; }
  }
  vec2 lean = vec2(cos(leanA), sin(leanA)) * leanL, bend = kind > 4.5 ? vec2(0.0) : wind + pushOff;
  float sag = min(length(lean + bend) / max(hgt, 1e-3), 1.2);
  vec2 toCam = cameraPosition.xz - wp; float dist = max(length(toCam), 1e-3); toCam /= dist;
  vec2 rt = vec2(-toCam.y, toCam.x);
  float tex = max(1.0 / 16.0, dist * pxW);                 // one texel, at least one screen pixel
  float H = floor(hgt / tex + 0.5);                        // rows
  if (H < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float leanR = dot(lean, rt) / tex, windR = dot(bend, rt) / tex;   // the spine's reach across the view, texels at the tip
  float W = kind == 3.0 ? 3.0 : kind == 1.0 || kind == 6.0 ? 2.0 : (kind == 0.0 && B.z > 0.92 && H > 5.0 ? 2.0 : 1.0);
  float lo = min(0.0, leanR) + min(0.0, windR) - (W > 2.5 || kind == 2.0 ? 1.5 : 0.5) - 0.5;
  float hi = max(0.0, leanR) + max(0.0, windR) + (W > 2.5 || kind == 2.0 ? 1.5 : W - 0.5) + 0.5;
  float xt = mix(lo, hi, position.x + 0.5), yt = position.y * H;
  float rowH = tex * squash * (1.0 - 0.3 * sag * sag);
  vec3 pw = vec3(wp.x + rt.x * xt * tex, ty - 0.01 + yt * rowH, wp.y + rt.y * xt * tex);
  // colour: biome tint x ground type x the blade's own brightness and hue; flower heads keep their own colour
  vec3 tm = pow(texelFetch(tintMap, ivec2(mod(floor(wp.x), 1024.0), mod(floor(wp.y), 1024.0)), 0).rgb * 2.0, vec3(2.2));
  float dv = B.z - 0.5;
  vec3 tt = typeTint[int(type)];
  if (type > 6.5) { tm = vec3(1.0); if (alt > 0.5) tt = type == 7.0 ? vec3(0.22, 0.12, 0.34) : vec3(0.04, 0.3, 0.3); }   // the families keep their own colour
  vec3 col = tt * tm * (0.84 + 0.26 * B.y) * vec3(1.0 + dv * 0.14, 1.0, 1.0 - dv * 0.1);
  // tip accents: rgb + glow (spore stalks faintly, ember tips brightly; frost on snowy grass; moss capsules dull)
  vAc = type == 7.0 ? vec4(alt > 0.5 ? vec3(0.6, 0.35, 0.95) : vec3(0.85, 0.8, 0.6), 0.35) : type == 8.0 ? vec4(alt > 0.5 ? vec3(0.3, 1.0, 0.85) : vec3(1.0, 0.42, 0.08), 0.9)
      : type == 6.0 ? vec4(0.85, 0.9, 0.95, 0.0) : vec4(0.45, 0.22, 0.1, 0.0);
  // the meadow's own soft patches (value noise over 4-6 blocks): warmer and cooler, lighter and darker swathes, no per-blade speckle
  float pt = cfn(wp / 6.0 + 7.7) * 2.0 - 1.0;
  col *= vec3(1.0 + 0.05 * pt, 1.0 + 0.03 * pt, 1.0 - 0.05 * pt) * (0.9 + 0.2 * cfn(wp / 4.0 + 2.2));
  if (kind == 3.0) col *= vec3(0.75, 0.85, 0.8);
  if (kind == 5.0) col = vec3(0.17, 0.1, 0.045) * (0.8 + 0.5 * B.y);
  if (kind == 6.0) col = vec3(0.2, 0.19, 0.18) * (0.75 + 0.6 * B.y);
  col *= mix(0.62, 1.0, smoothstep(0.0, 0.85, hb));   // the short blades stand in the shade of the tall ones: depth in the sward from above
  if (kind == 1.0) col *= vec3(1.03, 1.0, 0.95);
  float dry = (C.x > (type == 9.0 ? 0.45 : type == 3.0 ? 0.8 : 0.93) && kind == 0.0) ? 1.0 : 0.0;
  vCol = col; vB = vec4(xt, yt, H, kind + dry * 0.5); vS = vec4(leanR, curve, windR, W); vFk = flowerKind;
  // light, once per blade at its root (a blade is a few pixels: per-pixel light would only cost): sky light^2, the key
  // light where the sky is open x the ground's contact shade x the Vibrant screen shadow x the cloud deck, torch light
  float sky = floor(T.a / 16.0) / 15.0, blkL = mod(T.a, 16.0) / 15.0, shade = floor(mod(T.b, 64.0) / 16.0) / 3.0;
  float d3 = distance(vec3(wp.x, ty, wp.y), cameraPosition);
  float sunVis = smoothstep(0.8, 1.0, sky) * shade;
  if (vibOn > 0.5 && d3 < 60.0) sunVis = mix(vibShadow(c0.xy / c0.w, d3), sunVis, smoothstep(48.0, 60.0, d3)) * smoothstep(0.05, 0.35, sky);
  if (cshadow > 0.0 && keyDir.y > 0.05 && ty < cy && d3 < 160.0) sunVis *= 1.0 - cshadow * cloudCover(wp + keyDir.xz / keyDir.y * (cy - ty), ccover);
  vLight = skyLight * sky * sky + keyRad * 0.6 * max(keyDir.y, 0.15) * sunVis + torchLight * vec3(1.0, 0.48, 0.15) * blkL * blkL + ambient;
  if (heldLight.w > 0.0) { float hh = clamp(1.0 - distance(vec3(wp.x, ty + 0.2, wp.y), heldLight.xyz) / heldLight.w, 0.0, 1.0); vLight += pow(heldLightColor, vec3(2.2)) * pow(hh, 3.4) * 2.3; }   // the torch in hand (world.js heldLight), as the terrain
  // the key light through a translucent blade toward the sun: a warm rim (x t in the fragment, strongest at the tip)
  float rim = 0.12 * sunVis * pow(max(dot(normalize(vec3(wp.x, ty, wp.y) - cameraPosition), keyDir), 0.0), 4.0);
  vF = vec3(smoothstep(fogNear, fogFar, d3), 1.0 - smoothstep(gR * 0.85, gR, d), rim);
  gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}`;
const FRAG = `
uniform vec3 keyRad, fogColor;
varying vec3 vCol; varying vec3 vLight; varying vec3 vF; varying vec4 vB, vS, vAc; varying float vFk;
${TONE_GLSL}
const int BAYER4[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayer4(vec2 fc){ ivec2 q = ivec2(fc) & 3; return (float(BAYER4[q.x + q.y * 4]) + 0.5) / 16.0; }
const vec3 PETAL[6] = vec3[6](vec3(0.85, 0.85, 0.7), vec3(0.65, 0.05, 0.04), vec3(0.06, 0.15, 0.7), vec3(0.9, 0.62, 0.04), vec3(0.75, 0.15, 0.5), vec3(0.3, 0.1, 0.65));
void main(){
  if (bayer4(gl_FragCoord.xy) > vF.y) discard;                 // dithered far edge (pixel art)
  // which texel of the blade's pixel grid this is: row from the ground, column from the stair-stepped spine
  float H = vB.z, row = min(floor(vB.y), H - 1.0), t = (row + 0.5) / H;
  // the lean is the blade's pixel shape (whole texels); wind and pushers slide each row smoothly (Leif: "move and sway
  // smoothly together with the pixel animation"): hard-edged texel rows, continuous motion
  float sp = floor(vS.x * pow(t, vS.y) + 0.5) + vS.z * t * t;
  float cf = vB.x - sp;
  float c = floor(cf + 0.5);
  float kind = floor(vB.w + 0.01), dry = fract(vB.w) > 0.25 ? 1.0 : 0.0, W = vS.w;
  bool head = kind == 2.0 && row >= H - 2.0 && H >= 4.0;
  bool on;
  if (head) on = abs(c) <= 1.0 && !(row == H - 1.0 && abs(c) == 1.0 && H > 5.0);            // a small cross / block of petals
  else if (kind == 3.0) on = row >= H - 1.0 ? c == 0.0 : abs(c) <= 1.0;                    // a short broad leaf
  else on = c >= 0.0 && c < (t > 0.55 ? 1.0 : W);                                          // 1-2 texels, the tip one texel
  if (!on) discard;
  // flat colour steps: dark root, mid, light, tip (4 bands), dry tips go straw; a 2-wide blade's second column a step darker
  float band = min(floor(t * 4.0), 3.0) / 3.0;
  vec3 alb = vCol * mix(0.45, 1.0, band) * (c > 0.5 && !head ? 0.82 : 1.0);
  if (dry > 0.5 && t > 0.6) alb = vec3(0.45, 0.38, 0.16) * (t > 0.85 ? 0.75 : 0.6);
  if (head) alb = (c == 0.0 && row == H - 2.0) ? vec3(0.9, 0.7, 0.1) : PETAL[int(vFk)] * (row == H - 1.0 ? 1.0 : 0.85);
  bool tip = (kind == 4.0 && row >= H - 1.0) || (vAc.w == 0.0 && vAc.r > 0.8 && t > 0.75 && kind == 0.0);   // a stalk's bright tip; frost on snowy blades
  if (tip) alb = vAc.rgb;
  vec3 light = vLight;
  if (!head) light += keyRad * vF.z * band;
  vec3 outc = alb * light + (tip ? vAc.rgb * vAc.w * 1.6 : vec3(0.0));
  gl_FragColor = vec4(ewOut(mix(outc, fogColor, vF.x)), 1.0);
}`;


// Falling leaves (same particle approach: no CPU per leaf). One instance per world column within leafR of the camera; the
// column's canopy texel (the lowest leaf block above its ground, the fall height, the light there) says whether a tree
// stands over it. Each column drops a leaf on its own period (20-70 s, shorter in wind), falling ~1 block/s with the
// wind's drift and a spiral flutter, tumbling as it falls, then lying on the ground for a moment and shrinking away.
const LEAF_V = `
uniform sampler2D cano, tintMap; uniform float surfS, time, windStr, leafR; uniform vec2 windDir;
uniform vec3 skyLight, keyDir, keyRad, ambient; uniform float fogNear, fogFar;
varying vec3 vCol; varying vec3 vLight; varying vec2 vQ; varying float vFog;
vec4 hash42(vec2 p){ vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
void main(){
  float id = float(gl_InstanceID), side = leafR * 2.0 + 1.0;
  vec2 cell = floor(cameraPosition.xz) + vec2(mod(id, side), floor(id / side)) - leafR;
  vec4 K = floor(texelFetch(cano, ivec2(mod(cell, surfS)), 0) * 255.0 + 0.5);
  if (K.b < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float ly = K.r * 256.0 + K.g - 32768.0, fall = K.b;
  vec4 H = hash42(cell * 0.731 + 11.3), H2 = hash42(cell * 1.317 + 71.9);
  float P = (20.0 + 50.0 * H.x) * (1.0 - 0.6 * clamp(windStr, 0.0, 1.0));
  float D = max(1.5, fall * (0.8 + 0.4 * H2.x)), L = 2.5;
  float tt = mod(time + H.y * P, P);
  if (tt > D + L) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float f = min(tt / D, 1.0), ta = min(tt, D);
  vec2 drift = windDir * windStr * 1.2 * ta * (0.5 + 0.5 * H.z) + vec2(sin(ta * 2.1 + H.w * 6.28), cos(ta * 1.7 + H.w * 4.0)) * 0.25 * f;
  vec2 xz = cell + 0.5 + (H.zw - 0.5) * 0.8 + drift;
  float y = ly - 0.05 - f * (fall - 0.06);
  float size = (0.14 + 0.08 * H2.y) * (1.0 - smoothstep(D + L - 0.8, D + L, tt));
  // tumbling while it falls (in the screen plane: it faces the camera), flat on the ground once landed
  float a = ta * (2.0 + 2.0 * H2.z) * (H2.w > 0.5 ? 1.0 : -1.0);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float lie = smoothstep(0.9, 1.0, f);
  right = normalize(mix(right, vec3(1.0, 0.0, 0.0), lie)); up = normalize(mix(up, vec3(0.0, 0.0, 1.0), lie));
  float cs = cos(a), sn = sin(a);
  vec3 pw = vec3(xz.x, y, xz.y) + (right * cs - up * sn) * (position.x * size) + (right * sn + up * cs) * (position.y * size * 0.7);
  vQ = position.xy;
  vec3 tm = pow(texelFetch(tintMap, ivec2(mod(cell, 1024.0)), 0).rgb * 2.0, vec3(2.2));
  vec3 leaf = mix(vec3(0.42, 0.56, 0.18), vec3(0.58, 0.34, 0.1), H2.x * H2.x) * (0.8 + 0.4 * H.y);
  vCol = tm * leaf;
  float sky = floor(K.a / 16.0) / 15.0;
  vLight = skyLight * sky * sky + keyRad * 0.5 * max(keyDir.y, 0.15) * smoothstep(0.6, 1.0, sky) + ambient;
  vFog = smoothstep(fogNear, fogFar, distance(pw, cameraPosition));
  gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}`;
const LEAF_F = `
uniform vec3 fogColor;
varying vec3 vCol; varying vec3 vLight; varying vec2 vQ; varying float vFog;
${TONE_GLSL}
void main(){
  vec2 q = (floor((vQ + 0.5) * 5.0) + 0.5) / 5.0 - 0.5;    // a pixel-art leaf: 5x5 texels, hard edges
  if (length(q * vec2(1.0, 1.4)) > 0.5) discard;
  gl_FragColor = vec4(ewOut(mix(vCol * vLight * (q.y > 0.05 ? 1.0 : 0.8), fogColor, vFog)), 1.0);
}`;

// Plants (Leif 2026-11-29: "use the new grass system for all plants and foliage"): every swaying cross plant (flowers,
// tall grass, ferns, saplings, crops, shrubs, reeds / cattails / cane stacks, hanging vines) within plantR is drawn here
// from its own block tile as two crossed pixel quads, bending with the same gust field (a stack bends from its base, a
// hanging strand swings from its anchor), pushed by you and mobs, and each texel column of the tile (a stem) sways on its
// own phase (stems only; heads move whole): hard pixels, smooth motion. The block stays for collision and interaction; the chunk shader skips its cross
// quads in the columns this field covers (world.js plantTex). Per column 4 texels in plantTex: [standing bottom tile,
// count, light] [top tile, base y] [hanging tile, length, light] [anchor y, tip tile]. Instances: column x level (0-3
// standing, 4-11 hanging), rejected in the vertex shader when the column has nothing at that level.
const PLANT_V = `
uniform sampler2D plantTex, tintMap, tileInfo; uniform float surfS, time, windStr, plantR, cols, rows; uniform vec2 windDir; uniform vec4 plantWin[8]; uniform float plantPer, plantUseList;
uniform vec4 push[8]; uniform float pushN; uniform float modelR;
uniform vec4 heldLight; uniform vec3 heldLightColor;
uniform vec3 skyLight, ambient, keyDir, keyRad, torchLight; uniform float fogNear, fogFar;
attribute vec3 plantInst;
varying vec2 vF2; varying vec3 vLight, vTint; varying vec4 vX;   // vF2: tile uv; vX: fog, edge fade, sway amount, stem seed
flat varying float vTileP, vMf;
vec4 hash42(vec2 p){ vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
// the view window's bands (viewWindow; GRASS_BANDS of them): an instance id -> its lattice cell offset in the square
// integer math (review round 2): float mod / floor(id / w) could round k * w / w just below k on some GPUs
vec2 bandCell(vec4 B[8], int id){
  for (int i = 0; i < 8; i++) { ivec4 b = ivec4(B[i] + 0.5); int n = b.z * b.w; if (id < n) { int r = id / b.z; return vec2(b.xy + ivec2(id - r * b.z, r)); } id -= n; }
  return vec2(-1e6);
}
void main(){
  vec2 cell; float lv;
  if (plantUseList > 0.5) {
    cell = plantInst.xy; lv = plantInst.z;
  } else {
    int per = max(1, int(plantPer + 0.5)), lvi = gl_InstanceID / per;   // plantWin: the view's bands of the 2 plantR square (viewWindow), plantPer their cells
    lv = float(lvi);
    cell = floor(cameraPosition.xz) + bandCell(plantWin, gl_InstanceID - lvi * per) - plantR;
  }
  ivec2 pc = ivec2(mod(cell, surfS)) * ivec2(4, 1);
  bool hang = lv > 3.5; float k = hang ? lv - 4.0 : lv;
  vec4 P0 = floor(texelFetch(plantTex, pc + ivec2(hang ? 2 : 0, 0), 0) * 255.0 + 0.5);
  float n = hang ? P0.b : mod(P0.b, 16.0);
  if (P0.r + P0.g < 0.5 || k >= n) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 ctr = cell + 0.5; float d = length(ctr - cameraPosition.xz);
  if (d > plantR) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // a modelled plant (plantmodels.js) inside modelR is drawn as its voxel model; the handover dithers (same formula there)
  vMf = !hang && P0.b > 15.5 && modelR > 0.0 ? smoothstep(modelR * 0.8, modelR, d) : 1.0;
  if (vMf <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 P1 = floor(texelFetch(plantTex, pc + ivec2(hang ? 3 : 1, 0), 0) * 255.0 + 0.5);
  float y0 = hang ? P1.r * 256.0 + P1.g - 32768.0 - k : P1.b * 256.0 + P1.a - 32768.0 + k;   // this level's cell
  vec4 c0 = projectionMatrix * viewMatrix * vec4(ctr.x, y0 + 0.5, ctr.y, 1.0);
  float mx = 1.6 * projectionMatrix[0][0], my = 1.6 * projectionMatrix[1][1];
  if (abs(c0.x) > c0.w + mx || abs(c0.y) > c0.w + my || c0.w < -1.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float tile = hang ? (k >= n - 1.0 && P1.b + P1.a > 0.0 ? P1.b + P1.a * 256.0 : P0.r + P0.g * 256.0) : (k >= n - 1.0 ? P1.r + P1.g * 256.0 : P0.r + P0.g * 256.0);
  vec4 H = hash42(cell * 1.37 + 3.1);
  float yv = position.y;
  // bend: a stack from its base (t along the whole stack), a strand from its anchor
  float t = hang ? (k + 1.0 - yv) / n : (k + yv) / n;
  float along = dot(ctr, windDir);
  float gust = 0.45 + 0.45 * sin(along * 0.35 - time * 2.2 + 2.0 * sin(dot(ctr, vec2(0.11, 0.07)) + time * 0.4)) + 0.2 * sin(along * 1.1 - time * 3.7 + H.y * 2.0);
  float reach = hang ? 0.12 + 0.07 * n : 0.1 + 0.12 * n;
  // stacks (cane, reeds) and strands bend as one stalk: no per-column sway, so the segments always meet (Leif: "sugarcane must be fixed")
  float sw = windStr * gust * reach + sin(time * (1.3 + H.z) + H.w * 6.28) * (0.03 + 0.05 * windStr) * (hang ? n * 0.6 : 1.0);
  vec2 off = (windDir * sw + vec2(-windDir.y, windDir.x) * sin(time * (0.9 + H.x) + H.y * 6.28) * 0.04 * windStr * n) * t * t;
  float squash = 1.0;
  if (!hang) for (int q = 0; q < 4; q++) {
    if (float(q) >= pushN) break;
    vec4 P = push[q]; vec2 dp = ctr - P.xz; float L = length(dp);
    if (L < P.w + 0.3 && abs(y0 - P.y) < 2.0) { float f = 1.0 - L / (P.w + 0.3); off += dp / max(L, 0.05) * f * 0.45 * t * t * n; squash *= 1.0 - 0.25 * f; }
  }
  // two crossed planes through the cell (the block's own look), turned a little and nudged per plant
  float ang = (position.z > 0.5 ? 2.356 : 0.785) + (H.x - 0.5) * 0.5;
  vec2 dir = vec2(cos(ang), sin(ang));
  vec2 base = ctr + (H.zw - 0.5) * (n > 1.0 || hang ? 0.0 : 0.25);
  vec3 pw = vec3(base.x + dir.x * position.x * 1.2 + off.x, y0 + yv * squash - (hang ? 0.0 : 0.01), base.y + dir.y * position.x * 1.2 + off.y);
  vF2 = vec2(position.x + 0.5, yv);
  vTileP = tile;
  // tint (grass, ferns ...) like the terrain: the tile's kind and tint from tileInfo x the biome tint map
  ivec2 TI = ivec2(int(mod(tile, 1024.0)), int(floor(tile / 1024.0)) * 8);
  float kind = mod(floor(texelFetch(tileInfo, TI, 0).b * 255.0 + 0.5), 128.0);
  vec3 tintDef = texelFetch(tileInfo, TI + ivec2(0, 7), 0).rgb * 2.55;
  vTint = kind > 0.5 && kind < 2.5 ? pow(tintDef * texelFetch(tintMap, ivec2(mod(cell, 1024.0)), 0).rgb * 2.0, vec3(2.2)) : vec3(1.0);
  float A = P0.a, sky = floor(A / 16.0) / 15.0, blkL = mod(A, 16.0) / 15.0;
  vLight = (skyLight * sky * sky + keyRad * 0.6 * max(keyDir.y, 0.15) * smoothstep(0.8, 1.0, sky) + torchLight * vec3(1.0, 0.48, 0.15) * blkL * blkL + ambient) * (hang ? 1.0 : mix(0.62, 1.0, min(t * 1.6, 1.0)));
  if (heldLight.w > 0.0) { float hh = clamp(1.0 - distance(vec3(ctr.x, y0 + 0.5, ctr.y), heldLight.xyz) / heldLight.w, 0.0, 1.0); vLight += pow(heldLightColor, vec3(2.2)) * pow(hh, 3.4) * 2.3; }   // the torch in hand
  float d3 = distance(pw, cameraPosition);
  vX = vec4(smoothstep(fogNear, fogFar, d3), smoothstep(plantR * 0.8, plantR, distance(vec3(ctr.x, y0 + 0.5, ctr.y), cameraPosition)), (n > 1.5 || hang ? 0.0 : windStr * yv * (0.6 + 0.4 * gust)), H.y * 37.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}`;
const PLANT_F = `
uniform sampler2D atlas; uniform float cols, rows, time; uniform vec3 fogColor;
varying vec2 vF2; varying vec3 vLight, vTint; varying vec4 vX;
flat varying float vTileP, vMf;
${TONE_GLSL}
const int BAYER4[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayer4(vec2 fc){ ivec2 q = ivec2(fc) & 3; return (float(BAYER4[q.x + q.y * 4]) + 0.5) / 16.0; }
void main(){
  if (bayer4(gl_FragCoord.xy) <= vX.y) discard;                 // the far edge hands over to the chunk's own quads (same dither)
  if (bayer4(gl_FragCoord.xy) >= vMf) discard;                  // the near edge hands over to the voxel model
  // each texel column of the tile is a stem with its own phase: it slides sideways smoothly, its pixels stay hard
  vec2 f = vF2; float colI = floor(f.x * 16.0);
  float ph = fract(sin(colI * 12.9898 + vX.w) * 43758.5453) * 6.2832;
  // only the stems (the lower part of the tile) sway per column; the upper part (a flower head, a fern frond's top) moves as
  // one sprite, so a head never splits into drifting columns (the "barcode" flowers, lead 2026-11-29)
  float own = sin(time * (1.7 + ph * 0.12) + ph), whole = sin(time * 1.9 + vX.w);
  f.x += mix(own, whole, smoothstep(0.3, 0.5, f.y)) * 0.035 * vX.z;
  if (f.x < 0.0 || f.x > 1.0) discard;
  float tc = mod(vTileP, cols), tr = floor(vTileP / cols), e = 0.0005;
  vec4 t = texture2D(atlas, vec2((tc + e + f.x * (1.0 - 2.0 * e)) / cols, 1.0 - (tr + 1.0 - e - f.y * (1.0 - 2.0 * e)) / rows));
  if (t.a < 0.5) discard;
  gl_FragColor = vec4(ewOut(mix(t.rgb * vTint * vLight, fogColor, vX.x)), 1.0);
}`;

// tiers: lattices [spacing, chebyshev radius, segments per blade], the field radius, the near density per 4x4 fine block
// (full: 16 = 256 pixel blades per block at your feet, 64 at 6 blocks, 16 beyond 14), the surface window; one quad per blade
export const TIERS = {
  full: { rings: [[1 / 16, 6, 1], [1 / 8, 14, 1], [1 / 4, 32, 1]], R: 32, D0: 16, S: 192, leafR: 20, plantR: 24, modelR: 0, coverR: 14 },   // modelR 0: no 3D plant models (Leif 2026-11-29: "I love the stylized pixelated foliage ... I don't like the 3D stuff")
  some: { rings: [[1 / 8, 6, 1], [1 / 4, 16, 1]], R: 16, D0: 10, S: 128, leafR: 12, plantR: 12, modelR: 0, coverR: 8 },
  off: null,
};
export const defaultTier = (mobile) => (mobile ? 'some' : 'full');
export const ringInstances = (T) => T.rings.reduce((n, [s, r]) => n + (2 * Math.ceil(r / s)) ** 2, 0);

// Rendering round 17 (Leif 2026-12-03: "optimize the rendering also. the rendering is waht lags"): the rings and the plants
// used to submit their whole square around the camera every frame (152 k blade + 27.6 k plant instances, 757 k triangles on
// Leif's M1), and the vertex shader threw away what lay behind you. Each draw now submits only the rectangle of its square
// that the view frustum's ground footprint can touch (the camera's 8 frustum corners, their xz hull clipped to the square,
// widened by `margin` blocks for a blade's reach and sway). The same cells map to the same blades (the lattice and every
// hash are unchanged; only which instance ids are submitted changes), so nothing pops: a blade outside the rectangle is
// one the shader would have rejected as off screen. Looking along the ground that is about 40-60 % of the square; looking
// straight down, all of it. Conservative by construction (the hull of the whole frustum, near and far).
// cam: the camera drawing it (onBeforeRender); lattice cell i (0..side) of an axis is floor(camPos / s) + i - off;
// out: per band (bands >= 1: the window's rows split into that many bands, each with its own column range, so a wedge-shaped
// footprint is followed far more tightly than by its bounding box) [first column, first row, width, rows] in cells, clamped
// to the square; returns the cells covered (sum of width x rows). ylo, yhi (optional): only the part of the frustum between
// these heights counts (the rings draw ground within 48 blocks of the eye's height: looking down, the frustum's far end
// deep under the ground no longer widens the window to the whole square)
const _wm = new THREE.Matrix4(), _wv = new THREE.Vector3(), _wc = new Float64Array(24), _wp = new Float64Array(64), _wq = new Float64Array(128), _wb = new Float64Array(128);
// Per-camera frustum corner cache: the 3 grass rings call viewWindow() back-to-back with the same camera every frame,
// so cache the Matrix4.invert() + 8 corner unprojections across rings (3x less frustum math per frame, identical result)
const _fcSig = new Float64Array(12); let _fcOk = false;
export const GRASS_BANDS = 8;   // = the shaders' bandCell loop and win[8] / plantWin[8]
const winBands = () => Array.from({ length: GRASS_BANDS }, (_, i) => new THREE.Vector4(0, 0, i ? 0 : 2, i ? 0 : 2));
// the uniform bands from viewWindow's out (null: the whole square as one band)
function setBands(V, W, side) { for (let b = 0; b < V.length; b++) { if (!W) V[b].set(0, 0, b ? 0 : side, b ? 0 : side); else V[b].set(W[b * 4], W[b * 4 + 1], W[b * 4 + 2], W[b * 4 + 3]); } }
export function viewWindow(cam, s, side, off, margin, out, bands = 1, ylo = -Infinity, yhi = Infinity) {
  for (let b = 0; b < bands; b++) { out[b * 4] = 0; out[b * 4 + 1] = 0; out[b * 4 + 2] = b ? 0 : side; out[b * 4 + 3] = b ? 0 : side; }
  if (!cam || !cam.projectionMatrix || !cam.matrixWorld) return side * side;
  const e = cam.matrixWorld.elements, pe = cam.projectionMatrix.elements, ex = e[12], ez = e[14];
  const hit = _fcOk &&
    _fcSig[0] === e[0] && _fcSig[1] === e[4] && _fcSig[2] === e[8] && _fcSig[3] === e[12] &&
    _fcSig[4] === e[13] && _fcSig[5] === e[14] && _fcSig[6] === e[1] && _fcSig[7] === e[9] &&
    _fcSig[8] === pe[0] && _fcSig[9] === pe[5] && _fcSig[10] === pe[10] && _fcSig[11] === pe[14];
  if (!hit) {
    _wm.copy(cam.projectionMatrix).invert();
    for (let k = 0; k < 8; k++) {
      _wv.set(k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1).applyMatrix4(_wm).applyMatrix4(cam.matrixWorld);
      if (!Number.isFinite(_wv.x) || !Number.isFinite(_wv.y) || !Number.isFinite(_wv.z)) { _fcOk = false; return side * side; }
      _wc[k * 3] = _wv.x; _wc[k * 3 + 1] = _wv.y; _wc[k * 3 + 2] = _wv.z;
    }
    _fcSig[0] = e[0]; _fcSig[1] = e[4]; _fcSig[2] = e[8]; _fcSig[3] = e[12];
    _fcSig[4] = e[13]; _fcSig[5] = e[14]; _fcSig[6] = e[1]; _fcSig[7] = e[9];
    _fcSig[8] = pe[0]; _fcSig[9] = pe[5]; _fcSig[10] = pe[10]; _fcSig[11] = pe[14];
    _fcOk = true;
  }
  // the frustum within the height slab: its corners inside, and where its 12 edges cross the slab's two planes
  let n = 0;
  for (let k = 0; k < 8; k++) { const y = _wc[k * 3 + 1]; if (y >= ylo && y <= yhi) { _wp[n++] = _wc[k * 3]; _wp[n++] = _wc[k * 3 + 2]; } }
  if (ylo > -Infinity || yhi < Infinity) for (let a = 0; a < 8; a++) for (let bit = 1; bit < 8; bit <<= 1) {
    if (a & bit) continue;
    const b = a | bit, ya = _wc[a * 3 + 1], yb = _wc[b * 3 + 1];
    for (let q = 0; q < 2; q++) { const Y = q ? yhi : ylo; if (Number.isFinite(Y) && (ya - Y) * (yb - Y) < 0) { const t = (Y - ya) / (yb - ya); _wp[n++] = _wc[a * 3] + (_wc[b * 3] - _wc[a * 3]) * t; _wp[n++] = _wc[a * 3 + 2] + (_wc[b * 3 + 2] - _wc[a * 3 + 2]) * t; } }   // no [ylo, yhi] array a frame
  }
  if (n < 2) { out[2] = 0; out[3] = 0; return 0; }
  // the square in world xz (cell edges), the hull of the 8 corners clipped to it, its bbox
  const ox = Math.floor(ex / s) - off, oz = Math.floor(ez / s) - off, x0 = ox * s, z0 = oz * s, x1 = (ox + side) * s, z1 = (oz + side) * s;
  const H = hullN(_wp, n / 2);   // indices into _wp, counter-clockwise
  let m = 0; for (const i of H) { _wq[m++] = _wp[i * 2]; _wq[m++] = _wp[i * 2 + 1]; }
  m = clipAxis(_wq, m, 0, x0 - margin, 1); m = clipAxis(_wq, m, 0, x1 + margin, -1); m = clipAxis(_wq, m, 1, z0 - margin, 1); m = clipAxis(_wq, m, 1, z1 + margin, -1);
  out[2] = 0; out[3] = 0;
  if (m < 2) return 0;
  let az = Infinity, bz = -Infinity;
  for (let i = 0; i < m; i += 2) { const z = _wq[i + 1]; if (z < az) az = z; if (z > bz) bz = z; }
  const r0 = Math.max(0, Math.floor((az - margin) / s) - oz), r1 = Math.min(side, Math.ceil((bz + margin) / s) - oz + 1);
  if (r1 <= r0) return 0;
  const per = Math.ceil((r1 - r0) / bands);
  let cells = 0;
  for (let b = 0, ra = r0; b < bands && ra < r1; b++, ra += per) {
    const rb = Math.min(r1, ra + per);
    // the polygon within this band's z (cell centres of rows ra..rb-1 lie in [(oz + ra) s, (oz + rb) s]), widened by margin
    for (let i = 0; i < m; i++) _wb[i] = _wq[i];
    let mb = clipAxis(_wb, m, 1, (oz + ra) * s - margin, 1); mb = clipAxis(_wb, mb, 1, (oz + rb) * s + margin, -1);
    if (mb < 2) continue;
    let ax = Infinity, bx = -Infinity;
    for (let i = 0; i < mb; i += 2) { const x = _wb[i]; if (x < ax) ax = x; if (x > bx) bx = x; }
    const c0 = Math.max(0, Math.floor((ax - margin) / s) - ox), c1 = Math.min(side, Math.ceil((bx + margin) / s) - ox + 1);
    if (c1 <= c0) continue;
    out[b * 4] = c0; out[b * 4 + 1] = ra; out[b * 4 + 2] = c1 - c0; out[b * 4 + 3] = rb - ra; cells += (c1 - c0) * (rb - ra);
  }
  return cells;
}
// convex hull (monotone chain) of the first np xz points in P
// (review round 2: the comparator and cross product are module functions over _hP, not two closures made every call)
const _hi = [], _hs = []; let _hP = null;
const _hcmp = (a, b) => _hP[a * 2] - _hP[b * 2] || _hP[a * 2 + 1] - _hP[b * 2 + 1];
const cr = (o, a, b) => (_hP[a * 2] - _hP[o * 2]) * (_hP[b * 2 + 1] - _hP[o * 2 + 1]) - (_hP[a * 2 + 1] - _hP[o * 2 + 1]) * (_hP[b * 2] - _hP[o * 2]);
function hullN(P, np) {
  _hP = P; _hi.length = 0; for (let i = 0; i < np; i++) _hi.push(i);
  _hi.sort(_hcmp);
  _hs.length = 0;
  if (np < 3) { for (const i of _hi) _hs.push(i); return _hs; }
  for (const i of _hi) { while (_hs.length >= 2 && cr(_hs[_hs.length - 2], _hs[_hs.length - 1], i) <= 0) _hs.pop(); _hs.push(i); }
  const lo = _hs.length + 1;
  for (let k = np - 2; k >= 0; k--) { const i = _hi[k]; while (_hs.length >= lo && cr(_hs[_hs.length - 2], _hs[_hs.length - 1], i) <= 0) _hs.pop(); _hs.push(i); }
  _hs.pop();
  return _hs;
}
// Sutherland-Hodgman against one axis-aligned half plane (axis 0 x, 1 z; keep sign * (v - c) >= 0) on the polygon in Q (m floats)
const _wr = new Float64Array(128);
function clipAxis(Q, m, ax, c, sign) {
  let k = 0;
  for (let i = 0; i < m; i += 2) {
    const j = (i + 2) % m, ai = Q[i + ax], aj = Q[j + ax], di = sign * (ai - c), dj = sign * (aj - c);
    if (di >= 0) { _wr[k++] = Q[i]; _wr[k++] = Q[i + 1]; }
    if ((di >= 0) !== (dj >= 0)) { const t = di / (di - dj); _wr[k++] = Q[i] + (Q[j] - Q[i]) * t; _wr[k++] = Q[i + 1] + (Q[j + 1] - Q[i + 1]) * t; }
  }
  for (let i = 0; i < k; i++) Q[i] = _wr[i];
  return k;
}

// a blade strip of K segments: vertices (x = -0.5 / 0.5 across, y = t along the blade), K quads
function stripGeometry(K) {
  const pos = [], idx = [];
  for (let j = 0; j <= K; j++) pos.push(-0.5, j / K, 0, 0.5, j / K, 0);
  for (let j = 0; j < K; j++) { const b = j * 2; idx.push(b, b + 1, b + 3, b, b + 3, b + 2); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.instanceCount = 0;
  return g;
}

// two crossed planes (position.z = plane), 4 rows each so a plant bends smoothly along its height
function plantGeometry() {
  const pos = [], idx = [];
  for (let p = 0; p < 2; p++) { const b0 = pos.length / 3; for (let j = 0; j <= 4; j++) pos.push(-0.5, j / 4, p, 0.5, j / 4, p); for (let j = 0; j < 4; j++) { const b = b0 + j * 2; idx.push(b, b + 1, b + 3, b, b + 3, b + 2); } }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.instanceCount = 0;
  g.setAttribute('plantInst', new THREE.InstancedBufferAttribute(new Float32Array(256 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  return g;
}
export const PLANT_LEVELS = 12;   // 0-3 a standing stack, 4-11 a hanging strand

export class GrassField {
  constructor(game) {
    this.game = game; this.tier = 'off'; this.active = false; this.stats = { instances: 0, scanMs: 0, cols: 0, win: [0, 0, 0, 0] };   // win: instances submitted at the last draw (rings 0-2, plants; viewWindow)
    this.noWin = /[?&]gfwin=0(&|$)/.test(globalThis.location?.search || '');   // ?gfwin=0: the whole squares, for A/B
    const wu = game.world.uniforms, gu = game.grass?.u;
    this.S = 0; this.surf = null; this.R = 0;
    this.u = {
      bitsOn: { value: /[?&]gfbits=1(&|$)/.test(globalThis.location?.search || '') ? 1 : 0 },
      surf: { value: null }, surfS: { value: 256 }, sFine: { value: 1 / 16 }, dens0: { value: 16 }, gR: { value: 48 }, pxW: { value: 0.002 },
      ringR: { value: new THREE.Vector2(8, 20) },
      push: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, pushN: { value: 0 },
      typeTint: { value: GROUND.map((g) => new THREE.Color(...(g ? g.tint : [1, 1, 1])).convertSRGBToLinear()) },
      time: wu.time, windStr: gu?.windStr || wu.windStr || { value: 0.6 }, windDir: gu?.windDir || wu.windDir || { value: new THREE.Vector2(0.8, 0.6) },
    };
    // the terrain's shared light / fog / shadow / cloud uniforms (the same objects, so they follow the sky feed); any the
    // chunk shader no longer carries (the lighting builder is collapsing the look modes) falls back to a neutral value
    const share = (k, def) => { this.u[k] = wu[k] || { value: def }; };
    share('tintMap', null); share('skyLight', new THREE.Color(1, 0.97, 0.9)); share('ambient', new THREE.Color(0.05, 0.05, 0.08)); share('keyDir', new THREE.Vector3(0.3, 0.9, 0.3)); share('keyRad', new THREE.Color(1.5, 1.3, 1.0)); share('torchLight', new THREE.Color(2.2, 2.15, 2.1));
    share('fogColor', new THREE.Color(0.6, 0.8, 1)); share('fogNear', 200); share('fogFar', 400); share('exposure', 0.42); share('toneInline', 0);
    share('heldLight', new THREE.Vector4()); share('heldLightColor', new THREE.Color(1.0, 0.61, 0.2)); this.u.cano = { value: null }; this.u.leafR = { value: 20 };
    share('vibOn', 0); share('shadowK', 0.5); share('shadowTex', null); share('shadowSize', new THREE.Vector2(1, 1));
    share('cmask', null); share('cshadow', 0); share('cdrift', 0); share('ccover', 0.6); share('cy', 330); share('stormHere', 0); share('cphase', 0); share('windOff', new THREE.Vector2()); share('stormBias', 0);
    share('wmapA', null); share('wmapB', null); share('wphase', 0); share('wspan', 3072);   // the weather field (sky.js CLOUD_FIELD, one look): every uniform the chunk declares must exist here or three throws on upload
    // one draw per ring (its own lattice and segment count); the uniforms are shared, `ring` is per draw
    this.rings = [0, 1, 2].map((i) => {
      const ring = { value: new THREE.Vector4(1, 1, 0, 0) }, win = { value: winBands() };
      const mesh = new THREE.Mesh(stripGeometry(4), new THREE.ShaderMaterial({ uniforms: Object.assign({}, this.u, { ring, win }), vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
      mesh.frustumCulled = false; mesh.renderOrder = 0.5; mesh.name = 'grassfield' + i; mesh.visible = false;
      // only the view's rectangle of the square (viewWindow); the full count is back after the draw (stats, tests)
      const W = new Array(GRASS_BANDS * 4).fill(0);
      mesh.onBeforeRender = (r, sc, cam, geo) => {
        const R = ring.value, side = R.y * 2; const full = geo.instanceCount; mesh.userData.full = full;
        if (this.noWin || !full) { setBands(win.value, null, side); return; }
        // the rings' ground lies within 48 blocks of the eye's height (VERT), a blade reaches ~3 up
        const ey = cam.matrixWorld.elements[13], n = viewWindow(cam, R.x, side, R.y, 3 + R.x, W, GRASS_BANDS, ey - 50, ey + 53);
        setBands(win.value, W, side); geo.instanceCount = Math.min(full, n); this.stats.win[i] = geo.instanceCount;
      };
      mesh.onAfterRender = (r, sc, cam, geo) => { if (mesh.userData.full !== undefined) geo.instanceCount = mesh.userData.full; };
      game.scene.add(mesh);
      return { mesh, ring, win, K: 4 };
    });
    this.mesh = this.rings[0].mesh;   // visibility probe (grass.js, tests)
    // falling leaves: one quad per column around the camera (see LEAF_V)
    { const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
      this.leafMesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: LEAF_V, fragmentShader: LEAF_F, side: THREE.DoubleSide }));
      this.leafMesh.frustumCulled = false; this.leafMesh.renderOrder = 0.5; this.leafMesh.name = 'grassfield-leaves'; this.leafMesh.visible = false;
      game.scene.add(this.leafMesh); }
    // plants: the shared plant texels / radius also tell the chunk shader which cross quads to skip (world.js plantTex)
    for (const k of ['plantTex', 'plantS', 'plantR']) if (!wu[k]) wu[k] = { value: k === 'plantTex' ? null : k === 'plantS' ? 1 : 0 };
    Object.assign(this.u, { plantTex: wu.plantTex, plantR: wu.plantR, plantWin: { value: winBands() }, plantPer: { value: 4 }, plantUseList: { value: 0 } });
    share('atlas', null); share('tileInfo', null); share('cols', 32); share('rows', 64);
    this.plantMesh = new THREE.Mesh(plantGeometry(), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: PLANT_V, fragmentShader: PLANT_F, side: THREE.DoubleSide }));
    this.plantMesh.frustumCulled = false; this.plantMesh.renderOrder = 0.5; this.plantMesh.name = 'grassfield-plants'; this.plantMesh.visible = false;
    this._plantVer = 0; this._plantPackVer = -1; this._plantCx = NaN; this._plantCz = NaN; this._plantsN = -1;
    { const W = new Array(GRASS_BANDS * 4).fill(0), pm = this.plantMesh;   // active plant list avoids submitting 200k+ empty plant triangles every frame
      pm.onBeforeRender = (r, sc, cam, geo) => {
        const R = this.u.plantR.value, side = R * 2, full = geo.instanceCount; pm.userData.full = full;
        if (!this.noWin && this._plantsN >= 0) {
          this.u.plantUseList.value = 1;
          geo.instanceCount = this._plantsN;
          this.stats.win[3] = this._plantsN; this.stats.plantsActive = this._plantsN;
          return;
        }
        this.u.plantUseList.value = 0;
        if (this.noWin || !full || !side) { setBands(this.u.plantWin.value, null, side || 2); this.u.plantPer.value = (side || 2) ** 2; return; }
        const n = viewWindow(cam, 1, side, R, 3, W, GRASS_BANDS);
        setBands(this.u.plantWin.value, W, side); this.u.plantPer.value = Math.max(1, n);
        geo.instanceCount = Math.min(full, n * PLANT_LEVELS); this.stats.win[3] = geo.instanceCount;
      };
      pm.onAfterRender = (r, sc, cam, geo) => { if (pm.userData.full !== undefined) geo.instanceCount = pm.userData.full; }; }
    game.scene.add(this.plantMesh);
    this.plantR = 0;
    this.byName = BY_NAME;   // the game's block table (probes / dioramas: tools and specs look plants up by name)
    this.models = new PlantModels(game, this.u); this.cover = new GroundCover(game, this.u); this._mKey = ''; this._mDirty = true;
    this.type = new Uint8Array(65536); this.alt = new Uint8Array(65536); this.leaf = new Uint8Array(65536); this.sway = new Uint8Array(65536); this.gFlags = new Uint8Array(65536); this._wasmTbl = false; this.refreshIds();
    this.sigs = new Map(); this.owner = new Map(); this.dirty = new Set(); this.queue = []; this.qi = 0; this._key = '';
    this.sunGen = 0; this._sunDir = new THREE.Vector3(0, 1, 0); this.stamp = new Map();
    // a block edit (break, place, a block set on the grass, water flowing over) rescans that one world column at once, so
    // its blades vanish / appear the same frame (Leif 2026-11-29: "the pixel grass doesn't get destroyed")
    game.world.blockListeners?.push((x, y, z) => this.onBlock(x, y, z));
  }
  onBlock(x, y, z) {
    if (!this.active || !this.S) return;
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16), k = cx + ',' + cz;
    if (this.owner.get(this.slotKey(cx, cz)) !== k) return;   // not in the window (a later scan picks it up)
    if (this.scanColumn(cx, cz, this._py ?? this.game.camera?.position.y ?? y, x - cx * 16, z - cz * 16)) this.surf.needsUpdate = this.cano.needsUpdate = this.plantT.needsUpdate = true;
  }
  refreshIds() {
    this.type.fill(0); this.alt.fill(0);
    GROUND.forEach((g, i) => { if (g) for (const n of g.names) if (BY_NAME[n] !== undefined) { this.type[BY_NAME[n]] = i; if (g.alt?.includes(n)) this.alt[BY_NAME[n]] = 128; } });
    this.leaf.fill(0); this.sway.fill(0); this.gFlags.fill(0);
    BLOCKS.forEach((b, i) => {
      if (!b) return;
      if (isLeaf(b)) this.leaf[i] = 1;
      if (b.shape === 'cross' && b.anim === 1 && b.tiles) this.sway[i] = 1;
      let fl = 0;
      if (b.solid && b.shape === 'cube') fl |= 1;
      if (b.shape === 'cross') fl |= 2;
      this.gFlags[i] = fl;
    });
    if (this.models) { this.models.refreshIds(); this.models.fam.forEach((f, i) => { if (f && BLOCKS[i]?.tiles) this.sway[i] = 1; }); }
    this._wasmTbl = false;
  }
  setTier(tier) {
    if (tier === this.tier) return;
    const T = TIERS[tier] || null; this.tier = T ? tier : 'off'; this.active = !!T;
    if (!T) { for (const r of this.rings) { r.mesh.visible = false; r.mesh.geometry.instanceCount = 0; } this.leafMesh.visible = false; this.leafMesh.geometry.instanceCount = 0; this.plantMesh.visible = false; this.plantMesh.geometry.instanceCount = 0; this.u.plantR.value = 0; this.plantR = 0; this.models.mesh.visible = false; this.models.setRadius(0); this.cover.mesh.visible = false; this.cover.setRadius(0); this.stats.instances = 0; return; }
    let total = 0, inner = 0;
    this.rings.forEach((r, i) => {
      const def = T.rings[i];
      if (!def) { r.ring.value.set(1, 1, 0, 0); r.mesh.geometry.instanceCount = 0; r.mesh.visible = false; return; }
      const [s, rad, K] = def, half = Math.ceil(rad / s);
      if (r.K !== K) { r.mesh.geometry.dispose(); r.mesh.geometry = stripGeometry(K); r.K = K; }
      r.ring.value.set(s, half, rad, inner); r.mesh.geometry.instanceCount = (half * 2) ** 2; total += (half * 2) ** 2; inner = rad;
    });
    this.u.ringR.value.set(T.rings[0][1], T.rings.length > 2 ? T.rings[1][1] : T.rings[0][1] + 8);
    this.u.sFine.value = T.rings[0][0]; this.u.dens0.value = T.D0; this.u.gR.value = T.R;
    this.stats.instances = total; this.R = T.R;
    this.u.leafR.value = T.leafR; this.leafMesh.geometry.instanceCount = (T.leafR * 2 + 1) ** 2;
    this.plantR = T.plantR; this.plantMesh.geometry.instanceCount = (T.plantR * 2) ** 2 * PLANT_LEVELS;
    this.models.setRadius(T.modelR || 0); this._mDirty = true; this.cover.setRadius(T.coverR || 0);
    if (this.S !== T.S) {
      this.S = T.S; this.surfData = new Uint8Array(T.S * T.S * 4); this.canoData = new Uint8Array(T.S * T.S * 4);
      this.surf?.dispose?.(); this.cano?.dispose?.();
      this.cano = new THREE.DataTexture(this.canoData, T.S, T.S, THREE.RGBAFormat, THREE.UnsignedByteType);
      this.cano.magFilter = this.cano.minFilter = THREE.NearestFilter; this.cano.generateMipmaps = false; this.cano.needsUpdate = true; this.u.cano.value = this.cano;
      this.surf = new THREE.DataTexture(this.surfData, T.S, T.S, THREE.RGBAFormat, THREE.UnsignedByteType);
      this.surf.magFilter = this.surf.minFilter = THREE.NearestFilter; this.surf.generateMipmaps = false; this.surf.needsUpdate = true;
      this.u.surf.value = this.surf; this.u.surfS.value = T.S;
      this.plantData = new Uint8Array(T.S * 4 * T.S * 4); this.plantT?.dispose?.();
      this.modelBlk = new Uint16Array(T.S * T.S); this.modelTop = new Uint16Array(T.S * T.S);
      this.plantT = new THREE.DataTexture(this.plantData, T.S * 4, T.S, THREE.RGBAFormat, THREE.UnsignedByteType);
      this.plantT.magFilter = this.plantT.minFilter = THREE.NearestFilter; this.plantT.generateMipmaps = false; this.plantT.needsUpdate = true;
      this.u.plantTex.value = this.plantT; this.game.world.uniforms.plantS && (this.game.world.uniforms.plantS.value = T.S);
      this.owner.clear(); this.stamp.clear(); this._key = '';
    }
  }
  // one chunk column into the surface window: the top ground block per (x, z) in the camera's height band
  scanColumn(cx, cz, py, onlyX = -1, onlyZ = -1) {
    const w = this.game.world, c = w.chunks?.get?.(w.key(cx, cz)); if (!c || !c.secs) return false;
    const S = this.S, D = this.surfData, C = this.canoData, TY = this.type, LF = this.leaf, kd = this.game.world.uniforms.keyDir.value;
    const yTop = Math.floor(py) + 40, yBot = Math.floor(py) - 40;
    const cys = [...c.secs.keys()].filter((cy) => cy * 16 <= yTop && cy * 16 + 15 >= yBot).sort((a, b) => b - a);
    const P = this.plantData, tileOf = (id) => BLOCKS[id]?.tiles?.side ?? 0;
    // Rust/WASM 1:1 path (core/src/fields.rs grass_scan): runs full 16x16 surface/canopy/plant scan + 6-step sun-contact shade
    if (onlyX < 0 && cys.length && core.hasGrassScan()) {
      if (!this._wasmTbl) this._wasmTbl = core.grassSetTables(TY, LF, this.sway, this.gFlags);
      if (this._wasmTbl) {
        const cyHi = cys[0], cyLo = cys[cys.length - 1], nSecs = cyHi - cyLo + 1;
        const gCyHi = Math.max(cyHi, (yTop + 6) >> 4), gCyLo = cyLo, gridY0 = gCyLo * 16, gridNy = (gCyHi - gCyLo + 1) * 16;
        let { secKind, secUni, grid } = core.grassPrep(nSecs, gridNy);
        secKind.fill(0); grid.fill(0);
        const secTmp = this._secTmp || (this._secTmp = new Uint16Array(4096));
        // Center column sections (c.secs across gCyLo..=gCyHi so sun rays up to +6 blocks above yTop see real blocks)
        for (let cy = gCyLo; cy <= gCyHi; cy++) {
          const s = c.secs.get(cy); if (!s) continue;
          const si = cy - cyLo;
          const ry0 = (cy - gCyLo) * 16;
          if (s.d === null) {
            if (si >= 0 && si < nSecs) { secKind[si] = 1; secUni[si] = s.id; }
            if (!s.id) continue;
            for (let ly = 0; ly < 16; ly++) {
              const rb = (ry0 + ly) * 676;
              for (let lz = 0; lz < 16; lz++) grid.fill(s.id, rb + (lz + 5) * 26 + 5, rb + (lz + 5) * 26 + 21);
            }
          } else {
            if (si >= 0 && si < nSecs) secKind[si] = 2;
            s.decode(secTmp, 0);
            if (grid.buffer.byteLength === 0) ({ secKind, secUni, grid } = core.grassViews(nSecs, gridNy));
            for (let ly = 0; ly < 16; ly++) {
              const rb = (ry0 + ly) * 676, sb = ly * 256;
              for (let lz = 0; lz < 16; lz++) grid.set(secTmp.subarray(sb + lz * 16, sb + lz * 16 + 16), rb + (lz + 5) * 26 + 5);
            }
          }
        }
        // Neighbor 5-block halo for sun-contact shadow raymarch (only when sun is up: kd.y > 0.05)
        if (kd.y > 0.05) {
          for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dz) continue;
            const nc = w.chunks?.get?.(w.key(cx + dx, cz + dz)); if (!nc?.secs) continue;
            const ax = dx < 0 ? 11 : 0, bx = dx > 0 ? 4 : 15, az = dz < 0 ? 11 : 0, bz = dz > 0 ? 4 : 15;
            for (let cy = gCyLo; cy <= gCyHi; cy++) {
              const ns = nc.secs.get(cy); if (!ns) continue;
              const ry0 = (cy - gCyLo) * 16;
              if (ns.d === null) {
                if (!ns.id) continue;
                const ox = ax + dx * 16 + 5, wx = bx - ax + 1;
                for (let ly = 0; ly < 16; ly++) {
                  const rb = (ry0 + ly) * 676;
                  for (let lz2 = az; lz2 <= bz; lz2++) grid.fill(ns.id, rb + (lz2 + dz * 16 + 5) * 26 + ox, rb + (lz2 + dz * 16 + 5) * 26 + ox + wx);
                }
              } else {
                ns.decode(secTmp, 0);
                if (grid.buffer.byteLength === 0) ({ secKind, secUni, grid } = core.grassViews(nSecs, gridNy));
                for (let ly = 0; ly < 16; ly++) {
                  const rb = (ry0 + ly) * 676, sb = ly * 256;
                  for (let lz2 = az; lz2 <= bz; lz2++) {
                    const dst = rb + (lz2 + dz * 16 + 5) * 26 + dx * 16 + 5;
                    for (let lx2 = ax; lx2 <= bx; lx2++) grid[dst + lx2] = secTmp[sb + (lz2 << 4) + lx2];
                  }
                }
              }
            }
          }
        }
        const out = core.grassScan(cyLo, nSecs, gridY0, gridNy, yBot, yTop, kd.x, kd.y, kd.z);
        for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
          const x = cx * 16 + lx, z = cz * 16 + lz, o = (((z % S) + S) % S * S + ((x % S) + S) % S) * 4;
          const r = (lz * 16 + lx) * 13;
          const hitY = out[r], id = out[r + 1], above = out[r + 2], leafY = out[r + 3], shade = out[r + 4];
          let ty = 0, fall = 0;
          if (hitY !== -2147483648) {
            ty = TY[id]; fall = leafY > hitY ? Math.min(255, leafY - hitY) : 0;
            const v = (ty || fall) && w._light ? w._light(x, hitY + 1, z) : 0xF0, lit = v < 0 ? 0xF0 : v;
            if (fall) { const ly = leafY + 32768; C[o] = (ly >> 8) & 255; C[o + 1] = ly & 255; C[o + 2] = fall; C[o + 3] = lit; }
            if (ty) {
              const yy = hitY + 32768;
              D[o] = (yy >> 8) & 255; D[o + 1] = yy & 255; D[o + 2] = ty | (shade << 4) | (above > 0 ? 64 : 0) | this.alt[id]; D[o + 3] = lit;
            }
          }
          if (!ty) { D[o] = 0; D[o + 1] = 0; D[o + 2] = 0; D[o + 3] = 0; }
          if (!fall) { C[o] = 0; C[o + 1] = 0; C[o + 2] = 0; C[o + 3] = 0; }
          const q = o * 4; for (let i = 0; i < 16; i++) P[q + i] = 0;
          this.modelBlk[o >> 2] = 0;
          const sN = out[r + 6];
          if (sN > 0) {
            const bot = out[r + 5], by = out[r + 7], top = out[r + 8], n = Math.min(sN, 4), tb = tileOf(bot), tt = sN > 4 ? tb : tileOf(top);
            if (tb > 0 && tt > 0) {
              const v = w._light ? w._light(x, by, z) : 0xF0, yy = by + 32768;
              P[q] = tb & 255; P[q + 1] = tb >> 8; P[q + 2] = n; P[q + 3] = v < 0 ? 0xF0 : v;
              P[q + 4] = tt & 255; P[q + 5] = tt >> 8; P[q + 6] = (yy >> 8) & 255; P[q + 7] = yy & 255;
              if (this.models.fam[bot] && sN <= 4) { P[q + 2] |= 16; this.modelBlk[o >> 2] = bot; this.modelTop[o >> 2] = top; }
            }
          }
          const hN = out[r + 10];
          if (hN > 0) {
            const top = out[r + 9], ty0 = out[r + 11], tip = out[r + 12], n = Math.min(hN, 8), th = tileOf(top), tp = hN > 8 ? 0 : tileOf(tip);
            if (th > 0) {
              const v = w._light ? w._light(x, ty0 - n + 1, z) : 0xF0, yy = ty0 + 32768;
              P[q + 8] = th & 255; P[q + 9] = th >> 8; P[q + 10] = n; P[q + 11] = v < 0 ? 0xF0 : v;
              P[q + 12] = (yy >> 8) & 255; P[q + 13] = yy & 255; P[q + 14] = tp & 255; P[q + 15] = tp >> 8;
            }
          }
        }
        this.stats.wasmScans = (this.stats.wasmScans || 0) + 1;
        this._mDirty = true; this._plantVer++;
        this.sigs.set(cx + ',' + cz, this.sigOf(c, py));
        return true;
      }
    }
    const SW = this.sway; let rN = 0, rTop = 0, rBot = 0, rTopY = 0, stand = null, hang = null;
    // plant runs on the way down: a run of swaying cross plants closed by a block below it stands on that block (a flower,
    // a crop on farmland, a cane stack); closed by air it hangs (vines under leaves, cave vines); the first of each is kept
    const step = (id, y) => {
      if (SW[id] === 1) { if (rN === 0) { rTop = id; rTopY = y; } rBot = id; rN++; return; }
      if (rN) { if (id === 0) { if (!hang) hang = [rTop, rN, rTopY, rBot]; } else if (!stand && id > 0) stand = [rBot, rN, y + 1, rTop]; rN = 0; }
    };
    const col = (lx, lz) => {
      // from the top down: the first solid cube with an open cell above it; leaf blocks are passed through (grass grows under
      // a tree) and the lowest one is remembered as the canopy over this column
      let above = -2, leafY = -1;   // the cell above the one being looked at: -2 unknown (the band starts here)
      rN = 0; stand = null; hang = null;
      const open = (a) => a === 0 || (a > 0 && (BLOCKS[a]?.shape === 'cross' || LF[a] === 1));
      for (const cy of cys) {
        const s = c.secs.get(cy);
        if (s.d === null) {   // a uniform section
          const id = s.id, def = BLOCKS[id];
          step(id, Math.min(cy * 16 + 15, yTop));
          if (LF[id] === 1) leafY = cy * 16;
          else if (id > 0 && def?.solid && def.shape === 'cube' && open(above) && cy * 16 + 15 <= yTop) return [cy * 16 + 15, id, above, leafY];
          above = id; continue;
        }
        const y0 = Math.min(cy * 16 + 15, yTop), y1 = Math.max(cy * 16, yBot);
        for (let y = y0; y >= y1; y--) {
          const id = s.get(lx + (lz << 4) + ((y & 15) << 8));
          step(id, y);
          if (LF[id] === 1) leafY = y;
          else if (id > 0 && open(above)) { const def = BLOCKS[id]; if (def?.solid && def.shape === 'cube') return [y, id, above, leafY]; }
          above = id;
        }
      }
      return null;
    };
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      if (onlyX >= 0 && (lx !== onlyX || lz !== onlyZ)) continue;
      const x = cx * 16 + lx, z = cz * 16 + lz, o = (((z % S) + S) % S * S + ((x % S) + S) % S) * 4;
      const hit = col(lx, lz);
      let ty = 0, fall = 0;
      if (hit) {
        const [y, id, above, leafY] = hit; ty = TY[id]; fall = leafY > y ? Math.min(255, leafY - y) : 0;
        const v = (ty || fall) && w._light ? w._light(x, y + 1, z) : 0xF0, lit = v < 0 ? 0xF0 : v;
        if (fall) { const ly = leafY + 32768; C[o] = (ly >> 8) & 255; C[o + 1] = ly & 255; C[o + 2] = fall; C[o + 3] = lit; }
        if (ty) {
          // contact shade: march 6 steps of 0.75 blocks toward the sun from just above the ground
          let shade = 3;
          if (kd.y > 0.05) for (let i = 1; i <= 6; i++) {
            const bx = Math.floor(x + 0.5 + kd.x * i * 0.75), by = Math.floor(y + 1.1 + kd.y * i * 0.75), bz = Math.floor(z + 0.5 + kd.z * i * 0.75);
            const b = w.get(bx, by, bz); if (b > 0 && BLOCKS[b]?.solid && BLOCKS[b].shape === 'cube') { shade = i <= 2 ? 0 : i <= 4 ? 1 : 2; break; }
          }
          const yy = y + 32768;
          D[o] = (yy >> 8) & 255; D[o + 1] = yy & 255; D[o + 2] = ty | (shade << 4) | (above > 0 ? 64 : 0) | this.alt[id]; D[o + 3] = lit;
        }
      }
      if (!ty) { D[o] = 0; D[o + 1] = 0; D[o + 2] = 0; D[o + 3] = 0; }
      if (!fall) { C[o] = 0; C[o + 1] = 0; C[o + 2] = 0; C[o + 3] = 0; }
      // plant texels (4 per column; see PLANT_V): at most 4 standing / 8 hanging cells, the rest stays with the chunk
      const q = o * 4; for (let i = 0; i < 16; i++) P[q + i] = 0;
      this.modelBlk[o >> 2] = 0;
      if (stand) {
        const [bot, n0, by, top] = stand, n = Math.min(n0, 4), tb = tileOf(bot), tt = n0 > 4 ? tb : tileOf(top);
        if (tb > 0 && tt > 0) {
          const v = w._light ? w._light(x, by, z) : 0xF0, yy = by + 32768;
          P[q] = tb & 255; P[q + 1] = tb >> 8; P[q + 2] = n; P[q + 3] = v < 0 ? 0xF0 : v;
          P[q + 4] = tt & 255; P[q + 5] = tt >> 8; P[q + 6] = (yy >> 8) & 255; P[q + 7] = yy & 255;
          if (this.models.fam[bot] && n0 <= 4) { P[q + 2] |= 16; this.modelBlk[o >> 2] = bot; this.modelTop[o >> 2] = top; }   // a voxel model near the camera (plantmodels.js)
        }
      }
      if (hang) {
        const [top, n0, ty0, tip] = hang, n = Math.min(n0, 8), th = tileOf(top), tp = n0 > 8 ? 0 : tileOf(tip);
        if (th > 0) {
          const v = w._light ? w._light(x, ty0 - n + 1, z) : 0xF0, yy = ty0 + 32768;
          P[q + 8] = th & 255; P[q + 9] = th >> 8; P[q + 10] = n; P[q + 11] = v < 0 ? 0xF0 : v;
          P[q + 12] = (yy >> 8) & 255; P[q + 13] = yy & 255; P[q + 14] = tp & 255; P[q + 15] = tp >> 8;
        }
      }
    }
    this._mDirty = true; this._plantVer++;
    if (onlyX < 0) this.sigs.set(cx + ',' + cz, this.sigOf(c, py));
    return true;
  }
  // the sections of this column inside the scan's height band (the column object and each section object): a column scanned
  // before all its sections had streamed in, or whose sections were replaced, is rescanned when this list changes (Leif
  // 2026-12-01: "why isn't grass showing up": a column scanned half-empty stayed empty until a block changed)
  sigOf(c, py) {
    const yTop = Math.floor(py) + 40, yBot = Math.floor(py) - 40, a = [c];
    for (const [cy, s] of c.secs) if (cy * 16 <= yTop && cy * 16 + 15 >= yBot) a.push(cy, s);
    return a;
  }
  sigSame(c, py, o) {
    if (!o || o[0] !== c) return false;
    const yTop = Math.floor(py) + 40, yBot = Math.floor(py) - 40; let n = 1;
    for (const [cy, s] of c.secs) if (cy * 16 <= yTop && cy * 16 + 15 >= yBot) { if (o[n] !== cy || o[n + 1] !== s) return false; n += 2; }
    return n === o.length;
  }
  // JS mirror of the chunk shader's plant test (world.js plantTex): does the plant layer draw the cross plant in cell (x, y, z)?
  plantCovers(x, y, z) {
    if (!this.plantData || !this.plantR) return false;
    const S = this.S, o = ((((z % S) + S) % S) * S + (((x % S) + S) % S)) * 16, d = this.plantData;
    const sb = (d[o + 6] << 8 | d[o + 7]) - 32768, ha = (d[o + 12] << 8 | d[o + 13]) - 32768;
    return (d[o] + d[o + 1] > 0 && y >= sb && y < sb + (d[o + 2] & 15)) || (d[o + 8] + d[o + 9] > 0 && y <= ha && y > ha - d[o + 10]);
  }
  clearSlot(cx, cz) {
    const S = this.S, D = this.surfData, C = this.canoData;
    for (let lz = 0; lz < 16; lz++) { const z = cz * 16 + lz, row = ((z % S) + S) % S * S; for (let lx = 0; lx < 16; lx++) { const o = (row + (((cx * 16 + lx) % S) + S) % S) * 4; D[o] = D[o + 1] = D[o + 2] = D[o + 3] = 0; C[o] = C[o + 1] = C[o + 2] = C[o + 3] = 0; this.plantData.fill(0, o * 4, o * 4 + 16); } }
    this._plantVer++;
  }
  // Compacts only active plant cells within plantR+4 into the plantInst attribute (Rust/WASM core/src/fields.rs or JS fallback).
  // Rebuilt only when plantData changes or the camera moves >= 4 blocks; eliminates ~97% of dead plant vertex/triangle work.
  rebuildPlants(cam) {
    if (!this.plantData || !this.plantR || !cam) return;
    const cx = Math.floor(cam.position.x), cz = Math.floor(cam.position.z);
    if (this._plantPackVer === this._plantVer && Math.abs(cx - this._plantCx) < 4 && Math.abs(cz - this._plantCz) < 4) return;
    this._plantPackVer = this._plantVer; this._plantCx = cx; this._plantCz = cz;
    const R = this.plantR + 4, S = this.S, g = this.plantMesh.geometry;
    let n = 0, src = null;
    if (core.hasPlantPack()) {
      const res = core.plantPack(this.plantData, S, cx, cz, R);
      if (res) { n = res.n; src = res.data; }
    } else {
      const D = this.plantData, side = R * 2, x0 = cx - R, z0 = cz - R;
      let buf = this._plantScratch || (this._plantScratch = new Float32Array(1024 * 3));
      for (let dz = 0; dz < side; dz++) {
        const wz = z0 + dz, row = (((wz % S) + S) % S) * S;
        for (let dx = 0; dx < side; dx++) {
          const wx = x0 + dx, o = (row + (((wx % S) + S) % S)) * 16;
          if (D[o] | D[o + 1]) {
            const ns = Math.min(4, D[o + 2] & 15);
            for (let lv = 0; lv < ns; lv++) {
              if ((n + 1) * 3 > buf.length) { const b2 = new Float32Array(buf.length * 2); b2.set(buf); buf = this._plantScratch = b2; }
              const k = n++ * 3; buf[k] = wx; buf[k + 1] = wz; buf[k + 2] = lv;
            }
          }
          if (D[o + 8] | D[o + 9]) {
            const nh = Math.min(8, D[o + 10]);
            for (let j = 0; j < nh; j++) {
              if ((n + 1) * 3 > buf.length) { const b2 = new Float32Array(buf.length * 2); b2.set(buf); buf = this._plantScratch = b2; }
              const k = n++ * 3; buf[k] = wx; buf[k + 1] = wz; buf[k + 2] = 4 + j;
            }
          }
        }
      }
      src = buf;
    }
    this._plantsN = n;
    this.stats.plantsActive = n;
    if (n > 0 && src) {
      let at = g.attributes.plantInst;
      if (!at || at.array.length < n * 3) {
        at = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(256, n * 2) * 3), 3).setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('plantInst', at);
      }
      at.array.set(src.subarray(0, n * 3));
      at.clearUpdateRanges?.(); at.addUpdateRange?.(0, n * 3); at.needsUpdate = true;
    }
  }
  slotKey(cx, cz) { const n = this.S >> 4; return (((cx % n) + n) % n) + ',' + (((cz % n) + n) % n); }
  // pushers: the player and the 3 nearest mobs bend the blades away (zero allocations per frame)
  updatePushers() {
    const g = this.game, P = this.u.push.value, cam = g.camera.position; let n = 0;
    const pp = g.player?.pos; if (pp) P[n++].set(pp.x, pp.y, pp.z, 0.9);
    const cx = cam.x, cz = cam.z;
    let d0 = 576, p0 = null, r0 = 0, d1 = 576, p1 = null, r1 = 0, d2 = 576, p2 = null, r2 = 0;
    const scan = (list) => {
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const e = list[i], p = e.pos; if (!p || e.dead) continue;
        const dx = p.x - cx, dz = p.z - cz, d2v = dx * dx + dz * dz;
        if (d2v >= d2) continue;
        const rr = e.w || e.r || 0.6;
        if (d2v < d0) { d2 = d1; p2 = p1; r2 = r1; d1 = d0; p1 = p0; r1 = r0; d0 = d2v; p0 = p; r0 = rr; }
        else if (d2v < d1) { d2 = d1; p2 = p1; r2 = r1; d1 = d2v; p1 = p; r1 = rr; }
        else { d2 = d2v; p2 = p; r2 = rr; }
      }
    };
    scan(g.entities?.list); scan(g.creatures?.list); scan(g.animals?.list);
    if (p0 && n < 4) P[n++].set(p0.x, p0.y, p0.z, Math.max(0.6, r0 + 0.3));
    if (p1 && n < 4) P[n++].set(p1.x, p1.y, p1.z, Math.max(0.6, r1 + 0.3));
    if (p2 && n < 4) P[n++].set(p2.x, p2.y, p2.z, Math.max(0.6, r2 + 0.3));
    this.u.pushN.value = n;
  }
  update(dt) {
    const g = this.game, cam = g.camera, w = g.world;
    const on = this.active && g.playing && !g.player?.headInWater;
    for (const r of this.rings) r.mesh.visible = on && r.mesh.geometry.instanceCount > 0;
    this.leafMesh.visible = on; this.plantMesh.visible = on && this.plantR > 0; this.models.mesh.visible = on && this.models.n > 0; this.cover.mesh.visible = on && this.cover.instances > 0;
    this.u.plantR.value = on ? this.plantR : 0;   // the chunk shader skips the covered cross quads only while the field draws them
    if (!on) return;
    const t0 = performance.now();
    this.updatePushers();
    // one screen pixel in world units per block of distance (blades never draw thinner than that)
    const h = g.renderer?.domElement?.height || 1080; this.u.pxW.value = 2 * Math.tan((cam.fov || 75) * Math.PI / 360) / h;
    // the sun moved: the contact shades age out (rescanned at low priority, nearest first)
    const kd = w.uniforms.keyDir.value;
    if (kd.y > 0.05 && this._sunDir.dot(kd) < 0.996) { this._sunDir.copy(kd); this.sunGen++; }
    const pcx = Math.floor(cam.position.x / 16), pcz = Math.floor(cam.position.z / 16), rc = Math.ceil(this.R / 16) + 1;
    const key = pcx + ',' + pcz + ',' + w.dim;
    if (key !== this._key) {
      this._key = key; this.queue = []; this.qi = 0; this._missing = false; this._retryT = 0;
      for (let dz = -rc; dz <= rc; dz++) for (let dx = -rc; dx <= rc; dx++) this.queue.push([pcx + dx, pcz + dz]);
      this.queue.sort((a, b) => hypR(a[0] - pcx, a[1] - pcz) - hypR(b[0] - pcx, b[1] - pcz));
      // slots in range that still hold another chunk: cleared now (no grass from far away), scanned below
      let cleared = false;
      for (const [cx, cz] of this.queue) { const sk = this.slotKey(cx, cz), k = cx + ',' + cz; if (this.owner.get(sk) !== k && this.owner.has(sk)) { this.clearSlot(cx, cz); this.owner.delete(sk); cleared = true; } }
      if (cleared) this.surf.needsUpdate = this.cano.needsUpdate = this.plantT.needsUpdate = true;
      { const keep = new Set(this.owner.values()); for (const k of this.stamp.keys()) if (!keep.has(k)) this.stamp.delete(k); }
      this._py = cam.position.y;
    }
    if (Math.abs(cam.position.y - (this._py ?? cam.position.y)) > 24) { this._py = cam.position.y; this.owner.clear(); this.qi = 0; }
    const per = g.mobile ? 1 : 2; let done = 0, changed = false;
    for (const k of this.dirty) { if (done >= per) break; const [cx, cz] = k.split(',').map(Number); if (this.scanColumn(cx, cz, cam.position.y)) { this.stamp.set(k, this.sunGen); changed = true; } this.dirty.delete(k); done++; }
    let miss = 0;
    while (done < per && miss < 8 && this.qi < this.queue.length) {
      const [cx, cz] = this.queue[this.qi++], k = cx + ',' + cz, sk = this.slotKey(cx, cz);
      if (this.owner.get(sk) === k) continue;
      if (!w.chunks?.get?.(w.key(cx, cz))) { miss++; this._missing = true; continue; }   // not streamed in yet: the pass restarts below
      if (this.scanColumn(cx, cz, cam.position.y)) { this.owner.set(sk, k); this.stamp.set(k, this.sunGen); changed = true; done++; }
    }
    // chunks were still streaming in: walk the list again after a moment (nearest first)
    if (this.qi >= this.queue.length && this._missing) { this._retryT = (this._retryT || 0) + dt; if (this._retryT > 0.5) { this.qi = 0; this._missing = false; this._retryT = 0; } }
    if (done < per && this.queue.length) {   // a column whose sections changed since its scan (streamed in late, replaced): rescan, a few checked per frame, nearest first
      const nq = this.queue.length; let chk = 0;
      for (let i = 0; i < nq && chk < 48 && done < per; i++) {
        const [cx, cz] = this.queue[(this._sigI = ((this._sigI || 0) + 1) % nq)], k = cx + ',' + cz;
        if (this.owner.get(this.slotKey(cx, cz)) !== k) continue;
        const c = w.chunks?.get?.(w.key(cx, cz)); chk++;
        if (c && c.secs && !this.sigSame(c, cam.position.y, this.sigs.get(k)) && this.scanColumn(cx, cz, cam.position.y)) { this.stamp.set(k, this.sunGen); changed = true; done++; }
      }
    }
    if (done < per) {   // the sun moved since this column's scan: refresh one, nearest first
      for (const [cx, cz] of this.queue) { const k = cx + ',' + cz; if (this.owner.get(this.slotKey(cx, cz)) === k && (this.stamp.get(k) ?? -1) !== this.sunGen) { if (this.scanColumn(cx, cz, cam.position.y)) { this.stamp.set(k, this.sunGen); changed = true; } break; } }
    }
    if (changed) this.surf.needsUpdate = this.cano.needsUpdate = this.plantT.needsUpdate = true;
    if (this.plantR > 0) this.rebuildPlants(cam);
    this.stats.cols = this.owner.size;
    { const mk = Math.floor(cam.position.x) + ',' + Math.floor(cam.position.z); if (this.models.R > 0 && (this._mDirty || mk !== this._mKey)) { this._mKey = mk; this._mDirty = false; this.models.rebuild(this); this.models.mesh.visible = this.models.n > 0; } }
    this.stats.scanMs = this.stats.scanMs * 0.9 + (performance.now() - t0) * 0.1;
  }
}
