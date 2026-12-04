// GPU leaf field (tree foliage builder). Leif 2026-11-29: "use the new foliage system for the leaves of trees instead of just
// blocks"; "no block leaves should be rendered, just using the foliage system; we keep the block for collision, breaking and
// placing, but it's rendered using the foliage system dynamically, and connecting branches in a nice way".
// The same approach as the grass field (grassfield.js): every leaf is its own tiny pixel-art sprite generated in the vertex
// shader from its instance id; the CPU only keeps one record per leaf block.
// - Ownership: every loaded chunk column this field has scanned draws its leaves HERE and never as cube faces (the chunk
//   shader skips leaf faces in the columns of leafCov, world.js); a column over the block budget keeps its cube faces; beyond
//   the loaded chunks the far ring / LOD canopies take over (src/lod/*). Exactly one renderer per leaf block.
// - CPU: per chunk column every leaf block: position, species tile, the light next to it (brightest open neighbour), which
//   of its six faces are open (not leaf / solid cube), leaves right above it, and for some blocks a branch: the nearest log
//   block of the tree (within 5) and its bark tile. Rescanned when the chunk object changes (streamed in), when a block in or
//   next to it changes (a broken / placed leaf shows the same frame), and one column every half second (light).
// - Bands (one draw each, the block record an instanced attribute with divisor lpb = the band's leaves per block): the 3 x 3
//   chunks round the camera, the ring at chunk distance 2, 3-4, and the rest of the loaded range. A leaf exists while its
//   index < the density at its distance (full: 22 at the feet, 10 at 16, 5 at 32, 2 from 64 on; leaves grow with distance
//   so far crowns keep their mass at a few sprites per block; closed blocks a third, none beyond 32).
// - Leaf: hashed place inside the block, pushed up to 0.3 past the open faces and pulled in at convex corners (soft, round,
//   non-cubic crowns); a camera-facing pixel sprite (hard texels, never under a screen pixel): a pointed lens with a midrib at
//   one of 8 angles, a round leaf, or a 3-needle tuft for conifers; texels from the species tile (art, colours, variants),
//   holes in its mean tone; biome tint and the chunk leaves' per-tree tone noise.
// - Branch (leaf index 0 of a block with one, within 2 x R): a thin bark-textured strip from the log's surface to the leaf
//   block, tapering 2.5 -> 1 texels, its tip riding the crown's sway (root fixed).
// - Light once per leaf: sky light^2, the sun through the canopy (sky mask x a sun-side term), torch light, ambient; crown
//   shade (dark deep in the block and under other leaves, bright at open faces and the top); a warm rim toward the sun.
// - Wind: the grass field's travelling gusts move crown patches together (plus a slow ~5-block crown lean), each leaf
//   flutters on its own frequency and phase, gusts flip a few to their paler underside.
// Tiers follow the Grass Field option (full / some / off); phones get 'some'. Cost: see LEAF_TIERS and stats.
import * as THREE from '../vendor/three.module.js';
import * as core from './core/core.js';
import { BLOCKS } from './blocks.js';
import { isLeaf } from './core/mesh-js.js';
import { TONE_GLSL } from './sky.js';
// round 12 (perf builder: Math.hypot allocates on every call in V8, 24-46 MB/s of garbage in flight): sqrt in the per-frame paths
const hypR = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);

// N: leaves per block at the feet, at knee 2 (16), at R, from 2R on (plus the core, plus a branch slot); bands: [max chunk
// distance, sprites per block = 1 core + leaves]
export const LEAF_TIERS = {
  full: { R: 32, N: [14, 6, 3, 1], knees: [6, 16], bands: [[1, 15], [2, 7], [4, 4], [1e9, 2]], maxBlocks: 200000 },
  some: { R: 20, N: [6, 3, 1.5, 0], knees: [5, 12], bands: [[1, 7], [2, 4], [4, 3], [1e9, 1]], maxBlocks: 50000 },
  off: null,
};
export const CONIFER = /pine|spruce|fir\b|fir_|larch|cedar|hemlock|yew|cypress|conifer|juniper/;
export const LOG = /(^|_)(log|wood|stem|trunk)$/;
export const STRIDE = 12;  // floats per block record: x, y, z, tile | light, open mask, leaves above, flags (1 conifer, 2 branch, 4 snow on top) | log dx, dy, dz, bark tile
export const COV = 128;    // the coverage map: COV x COV chunk slots (toroidal, 2048 blocks)
export const NB = 4;
// frame-rate builder 2026-11-29: bands past the camera's 3 x 3 chunks are split into NS angular sectors round the camera
// chunk, one draw each, and a sector outside the view frustum is not drawn (~60 % of the far leaves are behind or beside
// you at a 70 degree fov; the vertex work of a sprite field is its main cost on the M1). Same leaves, same density.
export const NS = 8;

const VERT = `
uniform sampler2D atlas, tileInfo, tintMap, tileMean; uniform float cols, rows, time, windStr, pxW, leafFR, lpb, tileMeanOn;
uniform vec2 windDir; uniform vec4 cnt; uniform vec2 knees;
uniform vec3 skyLight, ambient, keyDir, keyRad, torchLight; uniform float fogNear, fogFar;
attribute vec4 lb, lc, ld;
varying vec2 vQ; varying vec3 vLight, vTint, vBase; varying vec3 vF;   // vF: fog, (unused), rim
flat varying vec4 vS;   // nT (texels across), shape (0 lens, 1 round, 2 needles, 3 branch), angle, tile
flat varying vec4 vO;   // tile texel offset xy, flip (paler underside 0..1), midrib shade
vec4 hash44(vec4 p4){ p4 = fract(p4 * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
float lfh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lfn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lfh(i), lfh(i + vec2(1.0, 0.0)), f.x), mix(lfh(i + vec2(0.0, 1.0)), lfh(i + vec2(1.0, 1.0)), f.x), f.y); }   // = sky.js cfn (the chunk leaves' tone noise)
vec2 tileUV(float tile, vec2 f){ float tc = mod(tile, cols), tr = floor(tile / cols), e = 0.0005; return vec2((tc + e + f.x * (1.0 - 2.0 * e)) / cols, 1.0 - (tr + 1.0 - e - f.y * (1.0 - 2.0 * e)) / rows); }
void main(){
  float id = float(gl_InstanceID), k = mod(id, lpb);
  vec3 bp = lb.xyz, bc = bp + 0.5;
  float d = distance(bc, cameraPosition);
  int m = int(lc.y + 0.5);
  bool inner = m == 0;
  // index 0: the block's core (a dark, full cluster: the block's whole volume reads as leaves); 1: its branch (if any); then leaves
  bool core = k < 0.5, br = mod(floor(lc.w / 2.0), 2.0) > 0.5 && k > 0.5 && k < 1.5 && d < leafFR * 2.0;
  // density at this distance (leaves per block), a third for closed blocks (none far away); a leaf grows in as it arrives
  float n = d < knees.x ? cnt.x : d < knees.y ? mix(cnt.x, cnt.y, (d - knees.x) / (knees.y - knees.x))
          : d < leafFR ? mix(cnt.y, cnt.z, (d - knees.y) / max(leafFR - knees.y, 1.0)) : mix(cnt.z, cnt.w, clamp((d - leafFR) / leafFR, 0.0, 1.0));
  if (inner) { if (d > leafFR) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } n = max(1.0, n * 0.34); }
  // leaves behind the leaves you see (Leif 2026-11-29: "don't render the leaves behind the leaves you see, since the
  // individual leaf blocks are basically fully opaque"): a closed block more than 12 blocks off keeps only its dark core (the
  // crown round it hides the rest), and a block whose open faces all look away from the camera (with a 1.5-block margin
  // past each face plane, so silhouettes seen edge-on keep their leaves) keeps only its core beyond 6 blocks
  if (!core && !br && d > 6.0) {
    vec3 cr = cameraPosition - bc;
    int vm = (cr.x > -1.0 ? 1 : 0) | (cr.x < 1.0 ? 2 : 0) | (cr.y > -1.0 ? 4 : 0) | (cr.y < 1.0 ? 8 : 0) | (cr.z > -1.0 ? 16 : 0) | (cr.z < 1.0 ? 32 : 0);
    if ((inner && d > 12.0) || (!inner && (m & vm) == 0)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  }
  float grow = core || br ? 1.0 : clamp(n - (k - 1.0), 0.0, 1.0);
  if (grow <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 c0 = projectionMatrix * viewMatrix * vec4(bc, 1.0);
  float rr = br ? 6.0 : 1.6, mx = rr * projectionMatrix[0][0], my = rr * projectionMatrix[1][1];
  if (c0.w < -rr || abs(c0.x) > c0.w + mx || abs(c0.y) > c0.w + my) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 hb = vec4(mod(bp, 4096.0), k);
  vec4 A = hash44(hb + 0.37), B = hash44(hb * 1.13 + 17.1), C = hash44(hb * 0.71 + 51.7);
  // place: hashed inside the block, pulled in at convex corners (round crowns), pushed past the open faces (soft silhouette)
  vec3 q = A.xyz - 0.5;
  vec3 oP = vec3((m & 1) != 0 ? 1.0 : 0.0, (m & 4) != 0 ? 1.0 : 0.0, (m & 16) != 0 ? 1.0 : 0.0);
  vec3 oN = vec3((m & 2) != 0 ? 1.0 : 0.0, (m & 8) != 0 ? 1.0 : 0.0, (m & 32) != 0 ? 1.0 : 0.0);
  vec3 side = mix(oN, oP, step(0.0, q));                     // 1 where the leaf sits on an open side of that axis
  vec3 edge = side * step(0.22, abs(q));
  float corner = edge.x + edge.y + edge.z;
  if (corner > 1.5) q *= corner > 2.5 ? 0.62 : 0.78;
  q += sign(q) * side * (B.xyz * B.xyz) * 0.3;
  // crown shade: how near the open faces this leaf is (0 deep, 1 at a face), the leaves above, the top
  vec3 ex = side * (0.5 + abs(q));
  float e = inner ? 0.0 : clamp(max(ex.x, max(ex.y, ex.z)), 0.0, 1.0);
  vec3 outD = vec3(oP - oN) + sign(q) * side * 0.6 + vec3(0.0, 0.15, 0.0);
  outD = dot(outD, outD) > 1e-4 ? normalize(outD) : vec3(0.0, 1.0, 0.0);
  if (core) e = 0.3;
  float shade = (core ? 0.6 : inner ? 0.42 : mix(0.56, 1.02, e)) * (1.0 - 0.1 * lc.z) * (oP.y > 0.5 && q.y > 0.1 ? 1.08 : 1.0);
  // wind: crown patches move together with the travelling gusts and a slow ~5-block lean; each leaf flutters on its own
  float along = dot(bc.xz, windDir);
  float g1 = sin(along * 0.35 - time * 2.2 + 2.0 * sin(dot(bc.xz, vec2(0.11, 0.07)) + time * 0.4));
  float g2 = sin(along * 1.1 - time * 3.7 + bc.y * 0.3);
  float gust = 0.45 + 0.45 * g1 + 0.2 * g2;
  float cph = sin(bc.x * 0.23 + 1.7) * 2.1 + cos(bc.z * 0.19) * 2.3 + sin((bc.x + bc.z) * 0.11) * 1.4;
  float crownSw = windStr * gust * 0.09 + sin(time * 0.7 + cph) * 0.035 * (0.3 + windStr) * (0.55 + 0.45 * gust);
  vec3 sway = vec3(windDir.x, -0.15 * abs(crownSw), windDir.y) * crownSw;
  sway.xz = windDir * crownSw;
  float fr = 3.0 + 4.0 * C.x, ph = C.y * 6.2832;
  float fl = (0.012 + 0.035 * windStr * (0.5 + gust)) * (0.4 + 0.6 * e);
  vec3 disp = sway + vec3(sin(time * fr + ph), 0.6 * sin(time * fr * 1.3 + ph * 2.0), cos(time * fr * 0.9 + ph)) * fl;
  vec3 pc = bc + q + disp;
  float dist = max(distance(pc, cameraPosition), 1e-3);
  if (dist < (core ? 1.2 : 0.7) && !br) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }   // inside a crown: no screen-filling sprites at the lens
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float tile = br ? ld.w : lb.w;
  vec3 pw;
  if (br) {
    // a branch: from the log's surface toward this leaf block, its tip riding the crown's sway; tapering, bark textured
    vec3 L = bc + ld.xyz, dir = normalize(-ld.xyz);
    vec3 a = L + dir * 0.45, b = bc + sway + (A.xyz - 0.5) * 0.3;
    float t = position.y + 0.5;
    vec3 sd = cross(b - a, pc - cameraPosition); sd = dot(sd, sd) > 1e-6 ? normalize(sd) : right;
    float W = max(mix(2.5, 1.0, t) / 16.0, dist * pxW * 1.2);
    pw = mix(a, b, t) + sd * position.x * W;
    vQ = vec2(position.x + 0.5, t * length(b - a) * 16.0);
    pc = mix(a, b, 0.5);
  } else if (core) {
    // the core: one camera-facing tile-textured cluster a little over the block, ragged round edge (fragment), crown sway only
    pc = bc + sway * 0.7;
    pw = pc + (right * position.x + up * position.y) * (18.0 / 16.0);
    vQ = position.xy * 18.0;
    vS = vec4(18.0, 4.0, 0.0, 0.0);
  } else {
    // the sprite: nT texels across, a texel never under one screen pixel; far leaves grow to keep the mass (fewer of them)
    bool con = mod(lc.w, 2.0) > 0.5;
    float shape = con ? 2.0 : (B.w < 0.22 ? 1.0 : 0.0);
    float nT = shape == 2.0 ? 6.0 + floor(C.z * 3.0) : shape == 1.0 ? 5.0 + floor(C.z * 2.0) : 5.0 + floor(C.z * 3.0);
    float sc = clamp(sqrt(16.0 / max(n, 1.0)), 1.05, 3.5) * (0.9 + 0.25 * C.w);
    float tex = max(sc / 16.0, dist * pxW), S = tex * nT * grow;
    pw = pc + (right * position.x + up * position.y) * S;
    vQ = position.xy * nT;
    vS = vec4(nT, shape, floor(B.w * 97.0), 0.0);
  }
  // colour: the tile (a hashed variant), the mean of a few opaque texels fills its holes
  ivec2 TI = ivec2(int(mod(tile, 1024.0)), int(floor(tile / 1024.0)) * 8);
  vec4 info = floor(texelFetch(tileInfo, TI, 0) * 255.0 + 0.5);
  float vc = info.r;
  if (vc > 1.5 && !br) {
    int v = int(floor(lfh(bp.xz + bp.y * 7.31) * vc));
    vec4 tv = floor(texelFetch(tileInfo, TI + ivec2(0, 1 + v / 2), 0) * 255.0 + 0.5);
    float t2 = (v % 2 == 0) ? tv.r + tv.g * 256.0 : tv.b + tv.a * 256.0;
    if (t2 > 0.5) tile = t2;
  }
  if (tileMeanOn > 0.5) {
    vec4 tmB = texelFetch(tileMean, ivec2(int(mod(tile, 1024.0)), int(floor(tile / 1024.0))), 0);
    vBase = tmB.a > 0.5 ? tmB.rgb : (br ? vec3(0.25, 0.18, 0.1) : vec3(0.12, 0.3, 0.08));
  } else {
    vec3 acc = vec3(0.0); float wsum = 0.0;
    for (int i = 0; i < 3; i++) {
      vec2 f = (floor(hash44(vec4(float(i) * 3.1, tile, 7.0, 1.0)).xy * 10.0) + 3.5) / 16.0;
      vec4 t = texture2D(atlas, tileUV(tile, f));
      if (t.a > 0.5) { acc += t.rgb; wsum += 1.0; }
    }
    vBase = wsum > 0.5 ? acc / wsum : (br ? vec3(0.25, 0.18, 0.1) : vec3(0.12, 0.3, 0.08));
  }
  float kind = mod(info.b, 128.0);
  vec3 tintDef = texelFetch(tileInfo, TI + ivec2(0, 7), 0).rgb * 2.55;
  vec3 tm = kind == 1.0 || kind == 2.0 ? tintDef * texelFetch(tintMap, ivec2(mod(bp.x, 1024.0), mod(bp.z, 1024.0)), 0).rgb * 2.0 : kind == 3.0 ? tintDef : vec3(1.0);
  tm = pow(tm, vec3(2.2));
  float sky = floor(lc.x / 16.0) / 15.0, blkL = mod(lc.x, 16.0) / 15.0;
  if (!br) {
    float hv = lfn(bp.xz / 5.3 + bp.y * 0.07 + 11.0) * 2.0 - 1.0;   // every tree its own tone (as the chunk leaves)
    tm *= vec3(1.0 + 0.16 * hv, 1.0 + 0.04 * hv, 1.0 - 0.14 * hv) * (0.9 + 0.18 * lfn(bp.xz / 3.7 + bp.y * 0.1 + 4.0));
    vTint = tm * shade * (0.9 + 0.2 * A.w) * mix(0.8, 1.0, smoothstep(0.15, 0.95, sky)) * (mod(lc.w, 2.0) > 0.5 ? vec3(0.72, 0.8, 0.86) : vec3(1.0));   // conifers: deep, cool, dark (art reference 05)
  } else vTint = tm * 0.7;
  // snow on the crown (flag 4: a snow layer lies on this leaf block; the chunk mesh leaves that layer out where this field
  // draws, worker.js leafFirst): the leaves facing up carry it, white (Leif 220610 "snow on dynamic particle leaves")
  if (!br && mod(floor(lc.w / 4.0), 2.0) > 0.5 && outD.y > 0.1) { vBase = vec3(0.92, 0.94, 0.98); vTint = vec3(shade * (0.9 + 0.2 * A.w)); }
  // light once per leaf: sky light^2, the sun through the canopy (sky mask x the sun side), torch light, ambient
  float sunSide = br ? 0.6 : 0.55 + 0.7 * max(dot(outD, keyDir), 0.0);
  float sunVis = smoothstep(0.35, 1.0, sky) * (inner ? 0.3 : core ? 0.45 : mix(0.45, 1.0, e));
  vLight = skyLight * sky * sky + keyRad * 0.6 * sunVis * sunSide + torchLight * vec3(1.0, 0.48, 0.15) * blkL * blkL + ambient;
  float rim = br || core ? 0.0 : 0.34 * sunVis * e * pow(max(dot(normalize(pc - cameraPosition), keyDir), 0.0), 4.0);
  float flip = smoothstep(0.82, 1.0, sin(time * fr * 0.37 + ph * 3.0)) * smoothstep(0.3, 0.9, windStr * gust) * e;
  if (br) vS = vec4(0.0, 3.0, 0.0, tile); else vS.w = tile;
  vO = vec4(floor(C.zw * 16.0), flip, vS.x >= 6.0 ? 0.86 : 1.0);
  vF = vec3(smoothstep(fogNear, fogFar, dist), 0.0, rim);
  gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}`;
const FRAG = `
uniform sampler2D atlas; uniform float cols, rows; uniform vec3 keyRad, fogColor;
varying vec2 vQ; varying vec3 vLight, vTint, vBase; varying vec3 vF;
flat varying vec4 vS; flat varying vec4 vO;
${TONE_GLSL}
vec2 tileUV(float tile, vec2 f){ float tc = mod(tile, cols), tr = floor(tile / cols), e = 0.0005; return vec2((tc + e + f.x * (1.0 - 2.0 * e)) / cols, 1.0 - (tr + 1.0 - e - f.y * (1.0 - 2.0 * e)) / rows); }
float seg(vec2 p, vec2 b){ float h = clamp(dot(p, b) / dot(b, b), 0.0, 1.0); return length(p - b * h); }
void main(){
  float nT = vS.x, shape = vS.y, h = nT * 0.5;
  if (shape > 3.5) {             // a block's core: the tile's texels, holes filled darker, a ragged round edge
    vec2 tx = floor(vQ + h), p = tx + 0.5 - h;
    float rd = length(p) * 0.55 + max(abs(p.x), abs(p.y)) * 0.45, hh = fract(sin(dot(tx + vO.xy, vec2(12.9898, 78.233))) * 43758.5453);
    if (rd > 7.6 + (hh - 0.5) * 2.2) discard;
    vec4 t = texture2D(atlas, tileUV(vS.w, (mod(vO.xy + tx, 16.0) + 0.5) / 16.0));
    vec3 alb = (t.a > 0.5 ? t.rgb : vBase * 0.7) * vTint * (0.9 + 0.2 * hh);
    gl_FragColor = vec4(ewOut(mix(alb * vLight, fogColor, vF.x)), 1.0); return;
  }
  if (shape > 2.5) {             // a branch: bark texels along the strip
    vec4 b = texture2D(atlas, tileUV(vS.w, vec2(0.3 + 0.4 * vQ.x, fract(floor(vQ.y) / 16.0 + 0.03))));
    vec3 alb = (b.a > 0.5 ? b.rgb : vBase) * vTint * (vQ.x > 0.6 ? 0.8 : 1.0);
    gl_FragColor = vec4(ewOut(mix(alb * vLight, fogColor, vF.x)), 1.0); return;
  }
  vec2 tx = floor(vQ + h), p = tx + 0.5 - h;                    // this texel of the leaf's pixel grid, centred
  float a = vS.z * 0.7854, cs = cos(a), sn = sin(a);
  vec2 ax = vec2(cs, sn);
  float u = dot(p, ax), v = dot(p, vec2(-sn, cs)), rib = 1.0;
  if (shape < 0.5) {             // a pointed lens with a midrib
    float L = h - 0.1, Wd = nT * 0.3;
    if (abs(u) > L || abs(v) > Wd * (1.0 - (u * u) / (L * L)) + 0.35) discard;
    if (abs(v) < 0.5 && abs(u) < L - 0.6) rib = vO.w;
  } else if (shape < 1.5) {      // a round leaf
    if (length(p) > h - 0.05) discard;
  } else {                       // a drooping needle spray: a central twig angled down, two side needles
    float r = h - 0.2, a0 = -1.5708 + (fract(vS.z * 0.37) - 0.5) * 1.4;
    vec2 b1 = vec2(cos(a0), sin(a0)) * r, b2 = vec2(cos(a0 + 0.9), sin(a0 + 0.9)) * r * 0.85, b3 = vec2(cos(a0 - 0.9), sin(a0 - 0.9)) * r * 0.85;
    if (min(seg(p, b1), min(seg(p, b2), seg(p, b3))) > 0.5) discard;
  }
  // the species tile's own texel here (its art and colours); a hole takes the tile's mean tone
  vec2 ft = (mod(vO.xy + tx, 16.0) + 0.5) / 16.0;
  vec4 t = texture2D(atlas, tileUV(vS.w, ft));
  vec3 alb = (t.a > 0.5 ? t.rgb : vBase) * vTint * rib;
  alb *= 0.92 + 0.16 * clamp(p.y / max(h, 1.0) + 0.5, 0.0, 1.0);   // the upper texels catch the light
  alb = mix(alb, alb * vec3(1.25, 1.3, 1.05) + vec3(0.01, 0.012, 0.004), vO.z * 0.6);   // flipped by a gust: the paler underside
  vec3 light = vLight + keyRad * vF.z * vec3(1.0, 0.95, 0.55);
  gl_FragColor = vec4(ewOut(mix(alb * light, fogColor, vF.x)), 1.0);
}`;

function quad() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
  return g;
}
const D6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const LORD = [2, 0, 1, 4, 5, 3];   // the light probe order: top first
let SNOW = new Uint8Array(0);       // snow layer block ids (flag 4: snow on the crown)
const h3 = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export class LeafField {
  constructor(game) {
    this.game = game; this.tier = 'off'; this.T = null; this.active = false;
    this.stats = { blocks: 0, branches: 0, bands: [0, 0, 0, 0], instances: 0, chunks: 0, scanMs: 0, uploadKB: 0 };
    const wu = game.world.uniforms, gu = game.grass?.u;
    for (const k of ['leafFR', 'leafCov']) if (!wu[k]) wu[k] = { value: k === 'leafFR' ? 0 : null };
    this.covData = new Uint8Array(COV * COV * 4);
    this.cov = new THREE.DataTexture(this.covData, COV, COV, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.cov.magFilter = this.cov.minFilter = THREE.NearestFilter; this.cov.generateMipmaps = false; this.cov.needsUpdate = true;
    wu.leafCov.value = this.cov;
    this.u = {
      time: wu.time || { value: 0 }, windStr: gu?.windStr || wu.windStr || { value: 0.6 }, windDir: gu?.windDir || wu.windDir || { value: new THREE.Vector2(0.8, 0.6) },
      pxW: { value: 0.002 }, leafFR: { value: 32 }, cnt: { value: new THREE.Vector4(22, 10, 5, 2) }, knees: { value: new THREE.Vector2(6, 16) },
      tileMean: { value: null }, tileMeanOn: { value: 0 },
    };
    this._meanCanvas = null;
    this.updateTileMean();
    const share = (k, def) => { this.u[k] = wu[k] || { value: def }; };
    share('atlas', null); share('tileInfo', null); share('tintMap', null); share('cols', 32); share('rows', 64);
    share('skyLight', new THREE.Color(1, 0.97, 0.9)); share('ambient', new THREE.Color(0.05, 0.05, 0.08)); share('keyDir', new THREE.Vector3(0.3, 0.9, 0.3)); share('keyRad', new THREE.Color(1.5, 1.3, 1.0)); share('torchLight', new THREE.Color(2.2, 2.15, 2.1));
    share('fogColor', new THREE.Color(0.6, 0.8, 1)); share('fogNear', 200); share('fogFar', 400); share('exposure', 0.42); share('toneInline', 0);
    this.bands = Array.from({ length: NB }, (_, i) => {
      const lpb = { value: 1 };
      const mat = new THREE.ShaderMaterial({ uniforms: Object.assign({}, this.u, { lpb }), vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide });
      mat.name = 'leaffield';
      const secs = Array.from({ length: i === 0 ? 1 : NS }, (_, j) => {
        const mesh = new THREE.Mesh(quad(), mat);
        mesh.frustumCulled = false; mesh.renderOrder = 0.5; mesh.name = 'leaffield-' + i + (j ? '.' + j : ''); mesh.visible = false;
        game.scene?.add(mesh);
        return { mesh, cap: 0, n: 0, buf: null, data: null, members: [], lists: [], box: new THREE.Box3() };
      });
      return { mesh: secs[0].mesh, secs, lpb, maxCh: 0, n: 0, members: [], lists: [] };
    });
    this._fr = new THREE.Frustum(); this._pm = new THREE.Matrix4();
    this.lists = new Map();   // chunk key -> { ref, data: Float32Array, n, branches }
    this._key = ''; this.queue = []; this.dirty = new Set(); this._assembleT = 0; this._farT = 0; this._refreshT = 0; this._ri = 0; this._nChunks = -1;
    this._nBlocks = -1; this.refreshIds();
    game.world.blockListeners?.push((x, y, z) => this.onBlock(x, y, z));
  }
  // Precompute per-tile opaque mean RGB once from game.atlasCanvas into a tiny 1024xH SRGB DataTexture so VERT does 1
  // cache-hot texelFetch instead of 3 random texture2D(atlas) fetches + 3 hash44 calls per leaf vertex (~2.7M fetches/frame saved on M1).
  updateTileMean() {
    const cv = this.game?.atlasCanvas;
    if (!cv || cv === this._meanCanvas) return;
    try {
      const ctx = cv.getContext?.('2d'); if (!ctx) return;
      const W = cv.width, H = cv.height, cols = (W / 16) | 0, rows = (H / 16) | 0, total = cols * rows;
      if (!total) return;
      const px = ctx.getImageData(0, 0, W, H).data;
      const th = Math.max(1, Math.ceil(total / 1024)), out = new Uint8Array(1024 * th * 4);
      for (let t = 0; t < total; t++) {
        const tx = (t % cols) * 16, ty = ((t / cols) | 0) * 16;
        let r = 0, g = 0, b = 0, n = 0;
        for (let py = 3; py < 13; py++) {
          const rb = ((ty + py) * W + tx) * 4;
          for (let px2 = 3; px2 < 13; px2++) {
            const o = rb + px2 * 4;
            if (px[o + 3] > 127) { r += px[o]; g += px[o + 1]; b += px[o + 2]; n++; }
          }
        }
        const dst = t * 4;
        if (n > 0) { out[dst] = (r / n + 0.5) | 0; out[dst + 1] = (g / n + 0.5) | 0; out[dst + 2] = (b / n + 0.5) | 0; out[dst + 3] = 255; }
      }
      this._meanTex?.dispose?.();
      const tex = this._meanTex = new THREE.DataTexture(out, 1024, th, THREE.RGBAFormat, THREE.UnsignedByteType);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
      this.u.tileMean.value = tex; this.u.tileMeanOn.value = 1;
      this._meanCanvas = cv;
    } catch { this.u.tileMeanOn.value = 0; }
  }
  // per block id: leaf (1 broadleaf, 2 conifer) and its tile; closed = a solid cube or a leaf (no face open there); logs
  refreshIds() {
    const n = BLOCKS.length; this._nBlocks = n;
    const L = Math.max(n, 65536);
    this.LF = new Uint8Array(L); this.TILE = new Uint16Array(L); this.CLOSED = new Uint8Array(L); this.LOGT = new Uint16Array(L);
    this.VALID = new Uint8Array(L); this._wasmTbl = false;
    BLOCKS.forEach((b, i) => {
      if (!b) return;
      this.VALID[i] = 1;
      if (isLeaf(b) && b.tiles) { this.LF[i] = CONIFER.test(b.name) ? 2 : 1; this.TILE[i] = b.tiles.side ?? b.tiles.top ?? 0; this.CLOSED[i] = 1; }
      else if (b.solid && b.shape === 'cube' && !b.cutout && !b.translucent) this.CLOSED[i] = 1;
      const base = String(b.name || '').replace(/_(x|y|z|ns|ew|ud|axis.*)$/, '');
      if (b.shape === 'cube' && b.tiles && LOG.test(base) && !/stripped|planks/.test(b.name)) this.LOGT[i] = (b.tiles.side ?? b.tiles.top ?? 0) || 1;
    });
  }
  setTier(tier) {
    const T = this.failed ? null : LEAF_TIERS[tier] || null;
    if (T === this.T) return;
    this.T = T; this.tier = T ? tier : 'off'; this.active = !!T;
    if (!T) { for (const b of this.bands) { for (const c of b.secs) { c.mesh.visible = false; c.mesh.geometry.instanceCount = 0; c.members = []; c.lists = []; } b.members = []; b.lists = []; } this.game.world.uniforms.leafFR.value = 0; this.lists.clear(); this.covData.fill(0); this.cov.needsUpdate = true; this.covVer = (this.covVer || 0) + 1; return; }
    this.u.leafFR.value = T.R; this.u.cnt.value.set(...T.N); this.u.knees.value.set(...T.knees);
    this.bands.forEach((b, i) => { b.maxCh = T.bands[i][0]; b.lpb.value = T.bands[i][1]; b.members = []; b.lists = []; for (const c of b.secs) { c.cap = 0; c.buf = null; c.members = []; c.lists = []; } });   // a new divisor: fresh buffers
    this._key = ''; this.lists.clear();
  }
  onBlock(x, y, z) {
    if (!this.active) return;
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16), lx = x - cx * 16, lz = z - cz * 16;
    const mark = (a, b) => { const k = a + ',' + b; if (this.lists.has(k)) this.dirty.add(k); };
    mark(cx, cz);
    if (lx === 0) mark(cx - 1, cz); if (lx === 15) mark(cx + 1, cz); if (lz === 0) mark(cx, cz - 1); if (lz === 15) mark(cx, cz + 1);
    this._editNow = true;   // the edit shows the same frame
  }
  // one chunk column: every leaf block as a record (see STRIDE)
  scanChunk(cx, cz) {
    const w = this.game.world, c = w.chunks?.get?.(w.key(cx, cz)); if (!c || !c.secs) return null;
    if (BLOCKS.length !== this._nBlocks) this.refreshIds();
    const LF = this.LF, TL = this.TILE, CL = this.CLOSED, LG = this.LOGT;
    if (SNOW.length < BLOCKS.length) { SNOW = new Uint8Array(Math.max(65536, BLOCKS.length)); BLOCKS.forEach((b, i) => { if (b?.snowLayer) SNOW[i] = 1; }); this._wasmTbl = false; }
    const secs = c.secs, light = c.light, x0 = cx * 16, z0 = cz * 16;
    const has = (s, T) => s.d === null ? T[s.id] > 0 : (s.pal && s.bits !== 16 ? s.pal.subarray(0, s.n).some((id) => T[id] > 0) : true);
    // the sections that hold leaves or logs, one above and below them decoded into one flat column (fast neighbour reads)
    let lo = Infinity, hi = -Infinity;
    for (const [cy, s] of secs) if (has(s, LF) || has(s, LG)) { lo = Math.min(lo, cy); hi = Math.max(hi, cy); }
    const meta = { ref: c, ns: secs.size, nl: light?.size ?? 0, secs: [...secs.values()], branches: 0 };
    if (lo > hi) return Object.assign(meta, { data: new Float32Array(0), n: 0 });
    lo--; hi++;
    const ny = (hi - lo + 1) * 16, y0 = lo * 16;
    // Rust/WASM 1:1 path (core/src/fields.rs): fills padded 26x26xny block grid + 18x18x(ny+2) light grid and runs the entire scan in WASM
    if (core.hasLeafScan()) {
      if (!this._wasmTbl) this._wasmTbl = core.leafSetTables(LF, TL, CL, LG, SNOW, this.VALID);
      if (this._wasmTbl) {
        let { grid, light: lBuf } = core.leafPrep(ny);
        grid.fill(0);
        const secTmp = this._secTmp || (this._secTmp = new Uint16Array(4096));
        // Center chunk sections into [lx+5, lz+5]
        for (let cy = lo; cy <= hi; cy++) {
          const s = secs.get(cy); if (!s) continue;
          const ry0 = (cy - lo) * 16;
          if (s.d === null) {
            if (!s.id) continue;
            for (let ly = 0; ly < 16; ly++) {
              const rb = (ry0 + ly) * 676;
              for (let lz = 0; lz < 16; lz++) grid.fill(s.id, rb + (lz + 5) * 26 + 5, rb + (lz + 5) * 26 + 21);
            }
          } else {
            s.decode(secTmp, 0);
            if (grid.buffer.byteLength === 0) ({ grid, light: lBuf } = core.leafViews(ny));
            for (let ly = 0; ly < 16; ly++) {
              const rb = (ry0 + ly) * 676, sb = ly * 256;
              for (let lz = 0; lz < 16; lz++) grid.set(secTmp.subarray(sb + lz * 16, sb + lz * 16 + 16), rb + (lz + 5) * 26 + 5);
            }
          }
        }
        // Neighbor 5-block halo (covers 6-neighbor open mask + 5-block log search + inCrown raymarch)
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const nc = w.chunks?.get?.(w.key(cx + dx, cz + dz)); if (!nc?.secs) continue;
          const ax = dx < 0 ? 11 : 0, bx = dx > 0 ? 4 : 15, az = dz < 0 ? 11 : 0, bz = dz > 0 ? 4 : 15;
          for (let cy = lo; cy <= hi; cy++) {
            const ns = nc.secs.get(cy); if (!ns) continue;
            const ry0 = (cy - lo) * 16;
            if (ns.d === null) {
              if (!ns.id) continue;
              const ox = ax + dx * 16 + 5, wx = bx - ax + 1;
              for (let ly = 0; ly < 16; ly++) {
                const rb = (ry0 + ly) * 676;
                for (let lz2 = az; lz2 <= bz; lz2++) grid.fill(ns.id, rb + (lz2 + dz * 16 + 5) * 26 + ox, rb + (lz2 + dz * 16 + 5) * 26 + ox + wx);
              }
            } else {
              ns.decode(secTmp, 0);
              if (grid.buffer.byteLength === 0) ({ grid, light: lBuf } = core.leafViews(ny));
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
        // Light grid 18 x 18 x (ny + 2) for lx in -1..16, lz in -1..16, y in y0-1..y0+ny (0xFFFF = missing)
        if (lBuf.buffer.byteLength === 0) ({ grid, light: lBuf } = core.leafViews(ny));
        lBuf.fill(0xFFFF);
        const wl = w._light;
        if (light) {
          for (let cy = lo; cy <= hi; cy++) {
            const g = light.get(cy); if (g === undefined) continue;
            const ry0 = (cy - lo) * 16;
            if (typeof g === 'number') {
              const v = g < 0 ? 0xFFFF : g;
              for (let ly = 0; ly < 16; ly++) {
                const rb = (ry0 + ly + 1) * 324;
                for (let lz = 0; lz < 16; lz++) lBuf.fill(v, rb + (lz + 1) * 18 + 1, rb + (lz + 1) * 18 + 17);
              }
            } else {
              for (let ly = 0; ly < 16; ly++) {
                const rb = (ry0 + ly + 1) * 324, sb = ly * 256;
                for (let lz = 0; lz < 16; lz++) {
                  const dst = rb + (lz + 1) * 18 + 1, src = sb + lz * 16;
                  for (let lx = 0; lx < 16; lx++) lBuf[dst + lx] = g[src + lx];
                }
              }
            }
          }
          // Bottom/top 1-layer light caps (y0 - 1 and y0 + ny)
          for (const [ry, wy] of [[-1, y0 - 1], [ny, y0 + ny]]) {
            const g = light.get(wy >> 4); if (g === undefined) continue;
            const rb = (ry + 1) * 324;
            if (typeof g === 'number') {
              const v = g < 0 ? 0xFFFF : g;
              for (let lz = 0; lz < 16; lz++) lBuf.fill(v, rb + (lz + 1) * 18 + 1, rb + (lz + 1) * 18 + 17);
            } else {
              const sb = (wy & 15) << 8;
              for (let lz = 0; lz < 16; lz++) {
                const dst = rb + (lz + 1) * 18 + 1, src = sb + lz * 16;
                for (let lx = 0; lx < 16; lx++) lBuf[dst + lx] = g[src + lx];
              }
            }
          }
        } else if (wl) {
          for (let ry = -1; ry <= ny; ry++) {
            const wy = y0 + ry, rb = (ry + 1) * 324;
            for (let lz = 0; lz < 16; lz++) {
              const dst = rb + (lz + 1) * 18 + 1;
              for (let lx = 0; lx < 16; lx++) { const v = wl.call(w, x0 + lx, wy, z0 + lz); lBuf[dst + lx] = v < 0 ? 0xFFFF : v; }
            }
          }
        }
        // Side 1-block light borders (lx = -1, lx = 16, lz = -1, lz = 16)
        for (let ry = 0; ry < ny; ry++) {
          const wy = y0 + ry, rb = (ry + 1) * 324;
          for (let i = 0; i < 16; i++) {
            const v0 = wl ? wl.call(w, x0 - 1, wy, z0 + i) : 0xF0;
            const v1 = wl ? wl.call(w, x0 + 16, wy, z0 + i) : 0xF0;
            const v2 = wl ? wl.call(w, x0 + i, wy, z0 - 1) : 0xF0;
            const v3 = wl ? wl.call(w, x0 + i, wy, z0 + 16) : 0xF0;
            lBuf[rb + (i + 1) * 18 + 0] = v0 < 0 ? 0xFFFF : v0;
            lBuf[rb + (i + 1) * 18 + 17] = v1 < 0 ? 0xFFFF : v1;
            lBuf[rb + 0 * 18 + (i + 1)] = v2 < 0 ? 0xFFFF : v2;
            lBuf[rb + 17 * 18 + (i + 1)] = v3 < 0 ? 0xFFFF : v3;
          }
        }
        const res = core.leafScan(x0, y0, z0, ny);
        this.stats.wasmScans = (this.stats.wasmScans || 0) + 1;
        return Object.assign(meta, res);
      }
    }
    const F = this._flat && this._flat.length >= ny * 256 ? this._flat : (this._flat = new Uint16Array(ny * 256 * 2));
    for (let cy = lo; cy <= hi; cy++) { const s = secs.get(cy), off = (cy - lo) * 4096; if (s) s.decode(F, off); else F.fill(0, off, off + 4096); }
    const at = (lx, y, lz) => {
      if (y < y0 || y >= y0 + ny) return 0;
      if (lx >= 0 && lx < 16 && lz >= 0 && lz < 16) return F[(y - y0) * 256 + (lz << 4) + lx];
      return w.get ? w.get(x0 + lx, y, z0 + lz) : 0;
    };
    const lightAt = (lx, y, lz) => {
      if (lx >= 0 && lx < 16 && lz >= 0 && lz < 16 && light) { const g = light.get(y >> 4); if (g === undefined) return -1; return typeof g === 'number' ? g : g[lx + (lz << 4) + ((y & 15) << 8)]; }
      return w._light ? w._light(x0 + lx, y, z0 + lz) : 0xF0;
    };
    // the logs of this column (branch roots), bucketed by 4-block cells (a numeric cell key: the 27-cell search below ran
    // per branch candidate, and string keys were most of a scan's time)
    const logs = new Map(), LK = (gx, gy, gz) => ((gy + 2048) * 64 + (gz + 16)) * 64 + (gx + 16);
    const addLog = (lx, y, lz, t) => { const kk = LK(lx >> 2, y >> 2, lz >> 2); let a = logs.get(kk); if (!a) logs.set(kk, a = []); a.push(lx, y, lz, t); };
    for (let i = 0, N = ny * 256; i < N; i++) { const id = F[i]; if (!LG[id]) continue; addLog(i & 15, y0 + (i >> 8), (i >> 4) & 15, LG[id]); }
    // and the logs of the neighbouring columns within 5 blocks of this one (Leif 2026-11-29 "tree branches are sometimes
    // fucked": a leaf at a chunk border took the nearest log of its own chunk, often another tree's, and the strip crossed
    // open air); only sections that hold logs are read
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nc = w.chunks?.get?.(w.key(cx + dx, cz + dz)); if (!nc?.secs) continue;
      const ax = dx < 0 ? 11 : 0, bx = dx > 0 ? 4 : 15, az = dz < 0 ? 11 : 0, bz = dz > 0 ? 4 : 15;
      for (let cy = lo; cy <= hi; cy++) {
        const ns = nc.secs.get(cy); if (!ns || !has(ns, LG)) continue;
        for (let ly = 0; ly < 16; ly++) for (let lz2 = az; lz2 <= bz; lz2++) for (let lx2 = ax; lx2 <= bx; lx2++) {
          const id = ns.d === null ? ns.id : ns.get(lx2 + (lz2 << 4) + (ly << 8)); if (LG[id]) addLog(lx2 + dx * 16, cy * 16 + ly, lz2 + dz * 16, LG[id]);
        }
      }
    }
    // a strip must run inside the crown: every cell along it (from the log's surface to the leaf) is a leaf or a log, so
    // no twig ever hangs in open air, crosses a gap between trees or pokes out of the canopy
    const inCrown = (lx, y, lz, dx, dy, dz) => {
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz), n = Math.ceil(len * 2);
      for (let k = 1; k < n; k++) { const t = k / n, id = at(Math.floor(lx + 0.5 + dx * t), Math.floor(y + 0.5 + dy * t), Math.floor(lz + 0.5 + dz * t)); if (!LF[id] && !LG[id]) return false; }
      return true;
    };
    // records straight into a growing Float32Array (was a JS array of numbers, copied at the end)
    let out = this._scanOut && this._scanOut.length >= 4096 * STRIDE ? this._scanOut : (this._scanOut = new Float32Array(4096 * STRIDE)), no = 0, branches = 0;
    const NBO = [1, -1, 256, -256, 16, -16];   // D6 as flat-column offsets
    for (let y = y0 + ny - 1; y >= y0; y--) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      const fi = (y - y0) * 256 + (lz << 4) + lx, id = F[fi]; if (!LF[id]) continue;
      // inside the flat column (not on its x / z border, not at its top or bottom row) the neighbours are direct reads
      const inner = lx > 0 && lx < 15 && lz > 0 && lz < 15 && y > y0 && y < y0 + ny - 1;
      let mask = 0; for (let i = 0; i < 6; i++) { const nb = inner ? F[fi + NBO[i]] : at(lx + D6[i][0], y + D6[i][1], lz + D6[i][2]); if (!CL[nb] && !(nb > 0 && BLOCKS[nb] === undefined)) mask |= 1 << i; }
      // the light next to it: the brightest open neighbour (top first), else its own cell
      let sky = -1, blk = 0;
      if (mask) { let got = 0; for (let j = 0; j < 6; j++) { const i = LORD[j]; if (mask & (1 << i)) { const v = lightAt(lx + D6[i][0], y + D6[i][1], lz + D6[i][2]); if (v >= 0) { if ((v >> 4) > sky) sky = v >> 4; if ((v & 15) > blk) blk = v & 15; } if (++got >= 2) break; } } }
      else { const v = lightAt(lx, y, lz); if (v >= 0) { sky = v >> 4; blk = v & 15; } }
      if (sky < 0) { sky = 15; blk = 0; }
      let above = 0; for (let k = 1; k <= 3; k++) { if (LF[y + k < y0 + ny ? F[fi + k * 256] : at(lx, y + k, lz)]) above++; else break; }
      // a branch for ~40% of the blocks 1.8..5 from the tree's nearest log (the twigs that hold the crown)
      let bx = 0, by = 0, bz = 0, bt = 0, flags = (LF[id] === 2 ? 1 : 0) | (SNOW[y + 1 < y0 + ny ? F[fi + 256] : at(lx, y + 1, lz)] ? 4 : 0);
      if (logs.size && h3(x0 + lx, y, z0 + lz) < 0.4) {
        let best = 26;
        for (let gy = (y >> 2) - 1; gy <= (y >> 2) + 1; gy++) for (let gz = (lz >> 2) - 1; gz <= (lz >> 2) + 1; gz++) for (let gx = (lx >> 2) - 1; gx <= (lx >> 2) + 1; gx++) {
          const a = logs.get(LK(gx, gy, gz)); if (!a) continue;
          for (let j = 0; j < a.length; j += 4) { const dx = a[j] - lx, dy = a[j + 1] - y, dz = a[j + 2] - lz, dd = dx * dx + dy * dy + dz * dz; if (dd < best) { best = dd; bx = dx; by = dy; bz = dz; bt = a[j + 3]; } }
        }
        if (bt && best >= 3.2 && inCrown(lx + bx, y + by, lz + bz, -bx, -by, -bz)) { flags |= 2; branches++; } else bt = bx = by = bz = 0;
      }
      if (no + STRIDE > out.length) { const o2 = new Float32Array(out.length * 2); o2.set(out); out = this._scanOut = o2; }
      out[no] = x0 + lx; out[no + 1] = y; out[no + 2] = z0 + lz; out[no + 3] = TL[id]; out[no + 4] = sky * 16 + blk; out[no + 5] = mask;
      out[no + 6] = above; out[no + 7] = flags; out[no + 8] = bx; out[no + 9] = by; out[no + 10] = bz; out[no + 11] = bt; no += STRIDE;
    }
    let ya = Infinity, yb = -Infinity; for (let i = 1; i < no; i += STRIDE) { if (out[i] < ya) ya = out[i]; if (out[i] > yb) yb = out[i]; }
    return Object.assign(meta, { data: out.slice(0, no), n: no / STRIDE, branches, ya, yb });
  }
  // JS mirror of the chunk shader's leaf test (world.js leafCov): are the leaf blocks of column (x, z) drawn here (not as faces)?
  covers(x, z) { const cx = Math.floor(x / 16), cz = Math.floor(z / 16); return this.covData[((((cz % COV) + COV) % COV) * COV + (((cx % COV) + COV) % COV)) * 4] > 0; }
  bandOf(ch) { for (let i = 0; i < NB; i++) if (ch <= this.bands[i].maxCh) return i; return NB - 1; }
  // the bands' instance buffers from the chunk lists (nearest first, capped) and the coverage map from what was uploaded:
  // a column is covered (its cube faces skipped) exactly while a band draws its leaves
  assemble(force) {
    const T = this.T, cam = this.game.camera.position, pcx = Math.floor(cam.x / 16), pcz = Math.floor(cam.z / 16);
    const keys = [...this.lists.keys()].map((k) => { const [x, z] = k.split(',').map(Number); return [k, x, z, Math.max(Math.abs(x - pcx), Math.abs(z - pcz))]; }).sort((a, b) => a[3] - b[3]);
    const parts = this.bands.map(() => []); let total = 0;
    for (const [k, , , ch] of keys) { const L = this.lists.get(k); if (total + L.n > T.maxBlocks) continue; total += L.n; parts[this.bandOf(ch)].push(k); }
    let up = 0, covChanged = false, deferred = false;
    this.bands.forEach((b, i) => {
      // the band's columns by sector round the camera chunk (band 0, the 3 x 3 round you, is one)
      const NSb = b.secs.length, sk = b.secs.map(() => []);
      for (const k of parts[i]) {
        if (NSb === 1) { sk[0].push(k); continue; }
        const j = k.indexOf(','), x = +k.slice(0, j) - pcx, z = +k.slice(j + 1) - pcz;
        sk[Math.min(NSb - 1, Math.floor((Math.atan2(z, x) + Math.PI) / (2 * Math.PI) * NSb))].push(k);
      }
      let bandChanged = false;
      b.secs.forEach((c, si) => {
        const ks = sk[si], same = ks.length === c.members.length && ks.every((k, j) => k === c.members[j] && this.lists.get(k) === c.lists[j]);
        if (same && (c.buf || !ks.length)) return;
        if (i === NB - 1 && !force && this._farT < 0.5) { deferred = true; return; }   // the far band refreshes twice a second (big buffers)
        const Ls = ks.map((k) => this.lists.get(k)), n = Ls.reduce((s, L) => s + L.n, 0);
        if (n > c.cap || !c.buf) {
          const cap = Math.max(256, 1 << Math.ceil(Math.log2(n + 1)));
          c.data = new Float32Array(cap * STRIDE); c.buf = new THREE.InstancedInterleavedBuffer(c.data, STRIDE, b.lpb.value); c.buf.setUsage(THREE.DynamicDrawUsage);
          const g = quad(); g.setAttribute('lb', new THREE.InterleavedBufferAttribute(c.buf, 4, 0)); g.setAttribute('lc', new THREE.InterleavedBufferAttribute(c.buf, 4, 4)); g.setAttribute('ld', new THREE.InterleavedBufferAttribute(c.buf, 4, 8));
          c.mesh.geometry.dispose(); c.mesh.geometry = g; c.cap = cap;
        }
        let o = 0; for (const L of Ls) { c.data.set(L.data, o); o += L.data.length; }
        c.buf.clearUpdateRanges?.(); c.buf.addUpdateRange?.(0, Math.max(o, STRIDE)); c.buf.needsUpdate = true; up += o * 4;
        c.n = n; c.mesh.geometry.instanceCount = n * b.lpb.value; c.members = ks; c.lists = Ls; bandChanged = true;
        // the sector's bounds for the view test (the sway and sprite reach: 3 blocks)
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        ks.forEach((k, j) => { const q = k.indexOf(','), x = +k.slice(0, q), z = +k.slice(q + 1), L = Ls[j]; if (!L.n) return;
          x0 = Math.min(x0, x * 16); x1 = Math.max(x1, x * 16 + 16); z0 = Math.min(z0, z * 16); z1 = Math.max(z1, z * 16 + 16); y0 = Math.min(y0, L.ya ?? -64); y1 = Math.max(y1, (L.yb ?? 600) + 1); });
        if (x0 <= x1) c.box.min.set(x0 - 3, y0 - 3, z0 - 3), c.box.max.set(x1 + 3, y1 + 3, z1 + 3); else c.box.makeEmpty();
      });
      if (bandChanged) {
        b.members = b.secs.flatMap((c) => c.members); b.lists = b.secs.flatMap((c) => c.lists); b.n = b.secs.reduce((t, c) => t + c.n, 0); covChanged = true;
      }
      if (i === NB - 1 && bandChanged) this._farT = 0;
    });
    if (covChanged) {
      // the map is rebuilt in a scratch copy and only uploaded (and covVer bumped) when a column actually joined or left:
      // a band whose leaf data changed (light refresh, a re-sent section) covers the same columns, and every covVer bump
      // re-ran the chunk cull over every region (world.js applyCull, ~60 calls a frame while standing still)
      const nd = this._covNext ||= new Uint8Array(this.covData.length); nd.fill(0);
      for (const b of this.bands) for (const k of b.members) { const j = k.indexOf(','), x = +k.slice(0, j), z = +k.slice(j + 1); nd[((((z % COV) + COV) % COV) * COV + (((x % COV) + COV) % COV)) * 4] = 255; }
      let diff = false; for (let i = 0; i < nd.length; i += 4) if (nd[i] !== this.covData[i]) { diff = true; break; }
      if (diff) { this.covData.set(nd); this.cov.needsUpdate = true; this.covVer = (this.covVer || 0) + 1; }   // world.js cull: the chunk leaf ranges follow
    }
    this.stats.blocks = this.bands.reduce((s, b) => s + b.n, 0); this.stats.bands = this.bands.map((b) => b.n); this.stats.chunks = keys.length;
    this.stats.branches = this.bands.reduce((s, b) => s + (b.lists || []).reduce((t, L) => t + L.branches, 0), 0);
    this.stats.instances = this.bands.reduce((s, b) => s + b.secs.reduce((t, c) => t + c.mesh.geometry.instanceCount, 0), 0);
    this.stats.uploadKB = this.stats.uploadKB * 0.8 + up / 1024 * 0.2;
    return deferred;
  }
  update(dt) {
    const g = this.game, cam = g.camera, w = g.world;
    const on = this.active && g.playing && !g.player?.headInWater;
    // a sector out of the view is not drawn (the camera's matrices are this frame's: rotation is set before the fields update)
    const cull = on && typeof cam.updateMatrixWorld === 'function' && !!cam.projectionMatrix;
    if (cull) { cam.updateMatrixWorld(); this._fr.setFromProjectionMatrix(this._pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); }
    let drawn = 0;
    for (const b of this.bands) for (const c of b.secs) { c.mesh.visible = on && c.mesh.geometry.instanceCount > 0 && (!cull || b.secs.length === 1 || this._fr.intersectsBox(c.box)); if (c.mesh.visible) drawn += c.mesh.geometry.instanceCount; }
    this.stats.drawn = drawn;
    w.uniforms.leafFR.value = on ? this.T.R : 0;   // the chunk shader hides the covered leaf faces only while the field draws
    if (!on) return;
    // a shader that fails to compile on this GPU must not leave the trees bare (the chunk faces are hidden while on)
    if ((this._checkT = (this._checkT || 0) + dt) > 1 && (this._checks = (this._checks || 0) + 1) <= 20) {
      this._checkT = 0;
      for (const pr of g.renderer?.info?.programs || []) if (pr.name === 'leaffield' && pr.diagnostics && !pr.diagnostics.runnable) { console.warn('leaf field: shader failed, off', pr.diagnostics.vertexShader?.log || '', pr.diagnostics.fragmentShader?.log || ''); this.failed = true; this.setTier('off'); return; }
    }
    const t0 = performance.now();
    if (!this._meanCanvas && g.atlasCanvas) this.updateTileMean();
    const h = g.renderer?.domElement?.height || 1080; this.u.pxW.value = 2 * Math.tan((cam.fov || 75) * Math.PI / 360) / h;
    const pcx = Math.floor(cam.position.x / 16), pcz = Math.floor(cam.position.z / 16);
    const key = pcx + ',' + pcz + ',' + w.dim, nC = w.chunks?.size ?? 0;
    if (key !== this._key || nC !== this._nChunks) {
      // every loaded chunk column, nearest first; columns no longer loaded leave
      const moved = key !== this._key; this._key = key; this._nChunks = nC; this.queue = [];
      for (const k of w.chunks?.keys?.() || []) { const [x, z] = String(k).split(',').map(Number); if (Number.isFinite(x) && Number.isFinite(z)) this.queue.push([x, z, hypR(x - pcx, z - pcz)]); }
      this.queue.sort((a, b) => a[2] - b[2]);
      const want = new Set(this.queue.map(([x, z]) => x + ',' + z));
      for (const k of [...this.lists.keys()]) if (!want.has(k)) this.lists.delete(k);
      this._needA = true; if (moved) this._forceA = true;
    }
    // edits first (the same frame), then new / changed chunks, nearest first
    const per = g.mobile ? 1 : 2; let done = 0;
    for (const k of this.dirty) {
      if (done >= (this._editNow ? 4 : per)) break;   // round 11: an edit frame scans at most 4 columns (a burst of tick / support edits scanned every dirty column at once: 99 ms leaf frames in a flight)
      const [cx, cz] = k.split(',').map(Number), L = this.scanChunk(cx, cz);
      if (L) this.lists.set(k, L); else this.lists.delete(k);
      this.dirty.delete(k); this._needA = true; done++;
    }
    const edit = this._editNow; this._editNow = false;
    for (let i = 0; i < this.queue.length && done < per; i++) {
      const [cx, cz] = this.queue[i], k = cx + ',' + cz, c = w.chunks?.get?.(w.key(cx, cz)), L = this.lists.get(k);
      if (!c || (L && L.ref === c && L.ns === c.secs?.size && L.nl === (c.light?.size ?? 0))) continue;
      if (performance.now() - t0 > 3) break;   // a 3 ms scan budget a frame (edits above always go)   // cubic streaming: sections arrive into the same column
      const N = this.scanChunk(cx, cz); if (N) { this.lists.set(k, N); this._needA = true; } done++;
    }
    // light settles after a chunk arrives: refresh one column every half second, round robin (nearest third first)
    this._refreshT += dt;
    if (done < per && this._refreshT > 0.5 && this.queue.length) {
      this._refreshT = 0; const nq = Math.min(this.queue.length, 49), [cx, cz] = this.queue[this._ri++ % nq], k = cx + ',' + cz;
      if (this.lists.has(k)) { const N = this.scanChunk(cx, cz); if (N) { const O = this.lists.get(k); if (!sameData(O.data, N.data)) { this.lists.set(k, N); this._needA = true; } } }
    }
    // a section replaced in place (re-sent by the worker): checked for 16 columns a frame, rescanned when one changed
    for (let i = 0; i < 16 && this.queue.length && done < per; i++) {
      const [cx, cz] = this.queue[(this._si = ((this._si || 0) + 1) % this.queue.length)], k = cx + ',' + cz, L = this.lists.get(k), c = L?.ref;
      if (!L || !c?.secs) continue;
      let j = 0, changed = false; for (const sv of c.secs.values()) if (sv !== L.secs[j++]) { changed = true; break; }
      if (changed) { const N = this.scanChunk(cx, cz); if (N) { this.lists.set(k, N); this._needA = true; } done++; }
    }
    this._assembleT += dt; this._farT += dt;
    if (this._needA && (edit || this._assembleT > 0.1)) { this._assembleT = 0; this._needA = this.assemble(edit || this._forceA); this._forceA = false; }
    this.stats.scanMs = this.stats.scanMs * 0.9 + (performance.now() - t0) * 0.1;
  }
}
function sameData(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
