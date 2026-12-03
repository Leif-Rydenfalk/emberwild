// LOD shaders. All terrain geometry is pulled on the GPU from a texture array of exact worldgen samples
// (one RGBA32F layer per tile, see src/lodworker.js): r = surface top, g = water top or -1,
// b = colour 0xRRGGBB, a = 1 for ice. Terrain is stepped columns (top + exposed sides; far tiles a column per
// 2 texels) while a column is a few pixels wide, sliding into a smooth surface where it would draw larger, STRUCT draws real structure silhouettes
// (src/lod/structures.js). FACET (a faceted heightfield) is kept for the placeholder ground only.
// Cells under loaded voxel chunks are collapsed in the vertex shader (no fragment discard), fog / sky
// colour are per vertex, so the fragment shader stays small.
import { N } from '../lodworker.js';
import { TONE_GLSL, EVIL_GLSL } from '../sky.js';   // HDR: linear radiance like the chunk shader (ewOut finishes on phones); EVIL_GLSL: the evil field darkens the ground
import { FLICKER_GLSL } from '../flicker.js';   // distant lights flicker with the same noise as near ones

const COMMON = `
attribute vec4 tile;                      // x0, z0, cell size, texture layer (per instance)
attribute float tfade;                    // 0 steady, +t fading in since t, -t fading out since t (lodTime, s)
uniform float lodTime;
uniform float phLayer;                    // lod.js PH: the placeholder layer
flat varying float vDF;                   // dither: >= 0 show where hash < vDF; < 0 show where hash >= -vDF
varying float vEmi;                       // emissive ground (texel flags >> 1: its light level / 15)
float glowOf(vec4 t) { return t.g > 0.0 ? 0.0 : floor(t.a * 0.5) / 15.0; }
float fadeOf(float t) { if (t == 0.0) return 1.0; float f = clamp((lodTime - abs(t)) / 0.25, 0.0, 1.0); return t > 0.0 ? f : -f; }   // = lod.js FADE_S
uniform highp sampler2DArray hmap;
uniform highp sampler2D mask;
uniform vec3 maskInfo;                    // chunk origin x, z, size
uniform mat4 lodProj;
uniform float fogNear, fogFar, sea, fogSky;
uniform vec3 skyTop, skyHor, sunDir, sunCol, keyDir, keyRad, fogColor;
uniform float hfog, hfogH, fogK, scatterK;
#ifndef SPLIT_N
#define SPLIT_N 0.75
#endif
// = lod.js SPLIT: a node of size S splits while the player is closer than splitOf(S) * S
float splitOf(float S) { return S <= 512.0 ? SPLIT_N : S <= 1024.0 ? max(0.5, SPLIT_N * 0.667) : S <= 2048.0 ? max(0.5, SPLIT_N * 0.5) : 0.5; }
#ifndef FAR_CELL
#define FAR_CELL 64.0
#endif
const float SEA = 120.0;
float hfogAmt(vec3 cam, vec3 p, float dens, float H){
  // exponential height fog, integrated analytically along the view ray: thick in valleys and over water,
  // thinning with altitude (mountain tops rise out of it)
  float d = distance(p, cam), dy = p.y - cam.y, b = 1.0 / H;
  float e0 = min(exp(-(cam.y - SEA) * b), 1.6);
  float k = abs(dy * b) > 0.001 ? (1.0 - exp(-dy * b)) / (dy * b) : 1.0;
  return 1.0 - exp(-dens * d * e0 * clamp(k, 0.0, 1e4));        // clamp: 0 x inf (no fog, terrain far below) is NaN
}
varying vec3 vWorld; varying float vFog; varying vec3 vSky; varying float vWet; varying float vDist;
const int NC = ${N};
vec3 skyAt(vec3 d) {
  float t = clamp(d.y * 1.6, 0.0, 1.0);                        // = sky.js SKY_F (horizon colour at and below 0)
  return mix(skyHor, skyTop, pow(t, 0.7)) + sunCol * pow(max(dot(d, sunDir), 0.0), 6.0) * 0.35;
}
// tile.w = layer, or -(layer + 1) for centre-sampled (column) data drawn as a smooth facet tile
vec4 cellAt(int i, int j) { return texelFetch(hmap, ivec3(i + 1, j + 1, int(abs(tile.w) + 0.5) - (tile.w < 0.0 ? 1 : 0)), 0); }
vec3 unpackCol(float p) { float r = floor(p / 65536.0); float g = floor((p - r * 65536.0) / 256.0); return vec3(r, g, p - r * 65536.0 - g * 256.0) / 255.0; }
// mask: 0 = no voxels, ramps to 1 over ~0.6 s after the chunk loads (lod.js updateMask)
float maskAt(vec2 xz) {
  ivec2 c = ivec2(floor(xz / 16.0)) - ivec2(maskInfo.xy);
  int n = int(maskInfo.z);
  if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return 0.0;
  return texelFetch(mask, c, 0).r;
}
// green: the real-block surface ring (src/lod/farsurf.js) shows this chunk, ramped like red over its dither-in
float surfAt(vec2 xz) {
  ivec2 c = ivec2(floor(xz / 16.0)) - ivec2(maskInfo.xy);
  int n = int(maskInfo.z);
  if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return 0.0;
  return texelFetch(mask, c, 0).g;
}
bool loadedAt(vec2 xz) { return maskAt(xz) > 0.999; }   // LOD stays under a chunk until its fade-in is done
bool loadedAround(vec2 xz) { return maskAt(xz + vec2(-0.5, -0.5)) > 0.999 && maskAt(xz + vec2(0.5, -0.5)) > 0.999 && maskAt(xz + vec2(-0.5, 0.5)) > 0.999 && maskAt(xz + vec2(0.5, 0.5)) > 0.999; }   // the columns on every side of a vertex are shown (a column edge samples both)
// under the surface ring the LOD hides, water too: the ring carries the real water surface (farmesh.js, water builder
// 2026-11-29 - a river narrower than an LOD cell had no LOD water and vanished under the ring)
// round 10: the LOD's own water stays over the ring (ringWater 0, default): the ring's water (lodworker.js, round 9) drew through the
// chunk water shader's blend fallback in the far pass (no screen copy there), so ring seas showed their dark seabed and kelp as
// patch-shaped holes in the LOD sea (QA flight start). The ring leaves its water out and the LOD water tops show over its bed,
// one sea all the way out. ?ringwater=1: the ring carries its water again
uniform float ringWater;
bool ringAt(vec2 xz, vec4 t) { return surfAt(xz) > 0.999 && (ringWater > 0.5 || !(t.g > 0.0)); }
// round 12: ICE was (0.72, 0.84, 0.98), a near-white that read as flat white lakes in snowy land; the chunks' ice (debian,
// r12/g0 i3-ice-near) shows a saturated blue (sRGB ~60, 140, 240), so the far ice is a blue a little greyer than the shallows
const vec3 SHALLOW = vec3(0.26, 0.6, 0.96), DEEP = vec3(0.13, 0.36, 0.86), ICE = vec3(0.32, 0.56, 0.9);
vec3 colOf(vec4 t, out float wet) {
  wet = 0.0;
  if (t.g > 0.0) {
    if (mod(t.a, 2.0) >= 1.0) return ICE;
    wet = 1.0;
    return mix(SHALLOW, DEEP, clamp((t.g - t.r) / 20.0, 0.0, 1.0));
  }
  return unpackCol(t.b);
}
void finish(vec3 w, bool hide, float wet) {
  vWorld = w;
  vec3 V = w - cameraPosition; float d = length(V); vec3 vd = V / max(d, 1e-3);
  float f1 = smoothstep(fogNear, fogFar, d);
  float f2 = (1.0 - exp(-d / 1000.0)) * 0.55 * mix(1.0, 0.55, clamp((w.y - sea) / 220.0, 0.0, 1.0));   // = world.js haze
  float hf = hfogAmt(cameraPosition, w, hfog * fogK, hfogH);   // = world.js height fog
  vFog = 1.0 - (1.0 - f1) * (1.0 - f2 * fogK) * (1.0 - hf);
  // = world.js: the fog is the sky in this direction (fogSky 1), else the flat fog colour with the sun's glow
  vec3 fc = fogColor + sunCol * pow(max(dot(vd, sunDir), 0.0), 6.0) * 0.35 * clamp(dot(fogColor, vec3(0.299, 0.587, 0.114)) * 1.6, 0.0, 1.0);
  vSky = mix(fc, skyAt(vd), fogSky) + keyRad * pow(max(dot(vd, keyDir), 0.0), 10.0) * 0.5 * hf * scatterK; vDist = d; vWet = wet; vDF = fadeOf(tfade);
  if (tile.z < 0.0) vFog = 1.0 - (1.0 - vFog) * 0.9;          // loading veil: a stand-in for finer tiles still on their way (a light veil: at 0.7 a whole view of preview tiles read as one blue haze plane, Leif 221337 "terrain is blue")
  if (abs(abs(tile.w) - phLayer) < 0.5) vFog = max(vFog, 0.45);   // placeholder ground (no tile yet): hazy land, not a sharp flat plane ("what's up with the terrain") and not the pure-haze grey sheet with caves seen through it (Leif 195333 "grey mess")
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * viewMatrix * vec4(w, 1.0);
}
`;

export const COMMON_GLSL = COMMON;   // the LOD fog / mask / finish() block, for other far drawers (lod/fartrees.js)
// position = (i, j, code); code = kind * 4 + corner
// STRIDE (define): 1 = one column per texel (cells of 2..32 blocks), 2 = one per 2 texels (far tiles, a quarter
// of the vertices). Cubic at every distance; as the camera nears the distance where the parent tile takes over,
// each column's top slides to the mean of its group (the parent's column), so level switches do not pop.
export const BOX_VERT = `
#ifndef STRIDE
#define STRIDE 1
#endif
varying vec3 vCol;
varying vec3 vNrm;                                    // smooth normal of the blended surface (corner gradient)
varying float vSm;                                    // 0 cubes, 1 smooth surface
varying float vCs;                                    // this tile's column size (blocks): the smooth zone shades one flat cell per column
varying float vAO;                                    // valley darkening: the corner below the ring of cells round it
flat varying vec4 vTl;                                // round 10 (COLRAY): the tile (x0, z0, column size, layer) for the fragment's column march
uniform float colRay;                                 // 1: beyond ~300 blocks the fragment marches the real block columns (BOX_FRAG COLRAY)
${COMMON}
const int NM = NC / STRIDE;                           // columns per tile edge in this mesh
float topOf(vec4 t) { return t.g > 0.0 ? t.g : floor(t.r); }
float smoothTop(vec4 t) { return t.g > 0.0 ? t.g : t.r - 0.5; }   // unfloored ground (same mean as the block tops)
vec4 cellM(int i, int j) { return cellAt(clamp(i * STRIDE, -1, NC + 1), clamp(j * STRIDE, -1, NC + 1)); }
int strideOf(float cell) { return cell >= FAR_CELL ? 2 : 1; }   // = lod.js FAR_STRIDE_CELL (the FAR_CELL define)
// mean top of the G x G group of this mesh's columns that one parent column covers
float groupTop(int i, int j, int G) {
  int i0 = i >= 0 ? (i / G) * G : -G, j0 = j >= 0 ? (j / G) * G : -G;
  float sum = 0.0;
  for (int a = 0; a < 4; a++) { if (a >= G) break; for (int b = 0; b < 4; b++) { if (b >= G) break; sum += topOf(cellM(i0 + a, j0 + b)); } }
  return sum / float(G * G);
}
// mean colour of that group (the parent column's colour), so colours morph with the heights
vec3 groupCol(int i, int j, int G) {
  int i0 = i >= 0 ? (i / G) * G : -G, j0 = j >= 0 ? (j / G) * G : -G;
  vec3 sum = vec3(0.0); float w;
  for (int a = 0; a < 4; a++) { if (a >= G) break; for (int b = 0; b < 4; b++) { if (b >= G) break; sum += colOf(cellM(i0 + a, j0 + b), w); } }
  return sum / float(G * G);
}
void main() {
  int i = int(position.x + 0.5) - 1, j = int(position.y + 0.5) - 1, code = int(position.z + 0.5);
  int kind = code / 4, corner = code - kind * 4;
  int c0 = corner & 1, c1 = corner >> 1;
  float s = abs(tile.z), cs = s * float(STRIDE);
  int gi, gj; float ya, yb = 0.0, skirt = 0.0; bool hide; vec4 A = cellM(i, j), B = A, C;
  int bi = i, bj = j;
  if (kind == 0) {                                   // top face of column (i, j)
    gi = i + c0; gj = j + c1;
    ya = topOf(A);
    vec2 ca = tile.xy + (vec2(i, j) + 0.5) * cs;
    hide = loadedAt(ca) || ringAt(ca, A);
  } else {                                           // side between A and B (+x for kind 1, +z for kind 2)
    bi = kind == 1 ? i + 1 : i; bj = kind == 1 ? j : j + 1;
    B = cellM(bi, bj);
    gi = kind == 1 ? i + 1 : i + c0; gj = kind == 1 ? j + c0 : j + 1;
    ya = topOf(A); yb = topOf(B);
    bool border = kind == 1 ? (i < 0 || i >= NM - 1) : (j < 0 || j >= NM - 1);
    if (border && c1 == 0) skirt = cs * 2.0 + 4.0;   // skirt toward a coarser neighbour tile
    vec2 ca = tile.xy + (vec2(i, j) + 0.5) * cs, cb = tile.xy + (vec2(bi, bj) + 0.5) * cs;
    hide = (loadedAt(ca) && loadedAt(cb)) || ringAt(ca, A) || ringAt(cb, B);   // a side next to ring ground: the ring has the real cliff
  }
  vec2 xz = tile.xy + vec2(gi, gj) * cs;
  // geomorph toward the parent's columns: parent tile size 2S takes over at Dp (lod.js SPLIT)
  float S2 = 2.0 * float(NC) * s, Dp = S2 * splitOf(S2);
  float m = smoothstep(0.7 * Dp, 0.97 * Dp, distance(cameraPosition.xz, xz));
  if (m > 0.0) {
    int G = (2 * strideOf(2.0 * s)) / STRIDE;       // 2, or 4 where the parent switches to the far stride
    ya = mix(ya, groupTop(i, j, G), m);
    if (kind != 0) yb = mix(yb, groupTop(bi, bj, G), m);
  }
  float y = kind == 0 ? ya : (c1 == 1 ? max(ya, yb) : min(ya, yb));
  C = kind == 0 || ya > yb ? A : B;
  float wet; vCol = colOf(C, wet); vEmi = glowOf(C);
  if (m > 0.0 && wet < 0.5) { int G = (2 * strideOf(2.0 * s)) / STRIDE; vCol = mix(vCol, groupCol(C == A ? i : bi, C == A ? j : bj, G), m); }   // colour geomorph (land; water keeps its depth colour)
  // cubes only while a column is small on screen (Leif 2026-11-29: "the LOD terrain in the distance with the huge
  // blocks looks very bad; it has to be more gradual"): a column of 4+ blocks drawn wider than ~3 px slides, with distance, into
  // a smooth surface through the mean of the 4 columns at each corner (sides shrink to nothing, colours blend).
  // Every vertex at a grid corner computes the same corner height and blend from the corner alone, so tops and
  // sides meet without cracks, and the blend is continuous in distance (no pop).
  // Voxel steps only near (Leif 2026-11-29: "less pixelated mountains: you shouldn't even notice the pixelation"):
  // cubes right beyond the chunks, fully smooth from ~320 blocks.
  // The smooth surface uses the unfloored heights (no 1-block contour terraces) and a per-corner normal.
  vec4 n00 = cellM(gi - 1, gj - 1), n10 = cellM(gi, gj - 1), n01 = cellM(gi - 1, gj), n11 = cellM(gi, gj);
  float h00 = smoothTop(n00), h10 = smoothTop(n10), h01 = smoothTop(n01), h11 = smoothTop(n11);
  float cy = 0.25 * (h00 + h10 + h01 + h11);
  // by distance only, the same for a tile and its parent, so a tile swap never changes the surface style (a
  // per-cell-size term made every swap pop: Leif 2026-11-29 "LOD terrain flickers ... when it moves around")
  float cd = max(distance(cameraPosition, vec3(xz.x, cy, xz.y)), 1.0);
  // no giant blocks at all (Leif 2026-11-29: "render them at their correct size but as pixel art, not a huge version of the same
  // block"): the far terrain is always the smooth surface, drawn as pixel art (the texel-grid shading below and lod.js's
  // half-resolution far pass); real-size blocks are the chunks' and the 1:1 ring's job
  // round 8 (Leif 2026-11-30, RENDER-SPEC rule 3: "we need pixelated terrain, not the 3D triangle terrain: it's too smooth"):
  // the real block tops (floored heights, the real generator's top block colour) as columns, rendered low-res by the far
  // pass, wherever a column is bigger than a big pixel on screen: all of the full-geometry band (lod.js SMOOTH_D). Beyond
  // it a column is under ~2 big pixels and the tops-only geometry (boxS) joins them at the corners (no gaps, no extra sides)
  float sm = smoothstep(285.0, 315.0, length(xz - cameraPosition.xz));
  vNrm = normalize(vec3((h00 + h01) - (h10 + h11), 2.0 * cs, (h00 + h10) - (h01 + h11)));
  vSm = sm; vCs = cs;
  { float hr = 0.25 * (smoothTop(cellM(gi - 2, gj - 1)) + smoothTop(cellM(gi + 1, gj)) + smoothTop(cellM(gi - 1, gj + 1)) + smoothTop(cellM(gi, gj - 2)));
    vAO = 1.0 - 0.38 * smoothstep(0.0, 1.0, (hr - cy) / (cs * 1.5 + 3.0)); }
  vTl = vec4(tile.xy, cs, tile.w);
  if (sm > 0.0) {
    float w0, w1, w2, w3;
    vec3 cc = 0.25 * (colOf(n00, w0) + colOf(n10, w1) + colOf(n01, w2) + colOf(n11, w3));
    // round 10 (spec rule 3; QA: far mountains past ~300 blocks still read as smooth slopes): with colRay the tops-only surface
    // lies on the columns' envelope (the highest of the 4 floored tops at each corner: never under a column) and the fragment
    // shader marches the view ray down through the real columns from it (BOX_FRAG COLRAY): stepped tops and sides, the same
    // triangles. Every corner vertex still computes its height from the corner alone (no cracks)
    if (colRay > 0.5) cy = max(max(topOf(n00), topOf(n10)), max(topOf(n01), topOf(n11)));
    y = mix(y, cy, sm);
    vCol = mix(vCol, cc, sm);
    wet = mix(wet, 0.25 * (w0 + w1 + w2 + w3), sm);
  }
  y -= skirt;
  finish(vec3(xz.x, y, xz.y), hide, wet);
}`;

// position = (i, j, kind): kind 0 surface vertex, 1 skirt vertex
export const FACET_VERT = `
varying vec3 vCol;
${COMMON}
void main() {
  int i = int(position.x + 0.5) - 1, j = int(position.y + 0.5) - 1;
  float s = abs(tile.z);
  vec4 t = cellAt(i, j);
  float y = max(t.r, t.g);
  vec2 xz = tile.xy + (vec2(i, j) + (tile.w < 0.0 ? 0.5 : 0.0)) * s;
  // geomorph: odd vertices slide onto the parent tile's surface as the camera nears the distance where the
  // parent takes over (lod.js SPLIT), so level switches do not pop
  if (tile.w >= 0.0 && ((i & 1) == 1 || (j & 1) == 1)) {
    float S2 = 2.0 * float(NC) * s, Dp = S2 * splitOf(S2);
    float k = smoothstep(0.7 * Dp, 0.97 * Dp, distance(cameraPosition.xz, xz));
    if (k > 0.0) {
      int ia = i - (i & 1), ib = i + (i & 1), ja = j - (j & 1), jb = j + (j & 1);
      vec4 a = cellAt(ia, ja), b = cellAt(ib, ja), c = cellAt(ia, jb), d = cellAt(ib, jb);
      y = mix(y, 0.25 * (max(a.r, a.g) + max(b.r, b.g) + max(c.r, c.g) + max(d.r, d.g)), k);
    }
  }
  if (position.z > 0.5) y -= s * 3.0 + 6.0;
  // round 15 (Leif 2026-12-01 001636; r15/own/verify4/v-3): a vertex used to collapse when the column it stood in was shown, so a
  // cell under a column not in yet collapsed too whenever a shown column touched its corners (a hole to the dome: stars under the
  // ground). Now only a vertex with shown columns on all four sides collapses: the LOD stays under every not-ready column
  if (loadedAround(xz)) y -= 600.0;                      // only when a coarse fallback tile covers loaded voxels
  float wet; vCol = colOf(t, wet); vEmi = glowOf(t);
  finish(vec3(xz.x, y, xz.y), false, wet);
}`;

// structure boxes (castles, towns, walls): instanced boxes with pitched roofs, hidden inside loaded chunks
export const STRUCT_VERT = `
flat varying vec3 vCol;
flat varying float vFade;
attribute float part;
attribute vec4 sa, sb, sc;                // (cx, cz, hx, hz), (y0, y1, wallRGB, roofRGB), (roofH, angle, fade, glow)
flat varying float vGlow;
${COMMON}
void main() {
  float c = cos(sc.y), sn = sin(sc.y);
  vec2 l = vec2(position.x * sa.z, position.z * sa.w), r = vec2(l.x * c - l.y * sn, l.x * sn + l.y * c);
  float y = mix(sb.x, sb.y, position.y);
  if (part > 2.5) { r = vec2(0.0); y = sb.y + sc.x; }
  if (part > 1.5 && sc.x < 0.1) { r = vec2(0.0); y = sb.y; }      // flat roof: the pyramid collapses to a point
  vCol = unpackCol(part > 0.5 ? sb.w : sb.z);
  vFade = max(maskAt(sa.xy), surfAt(sa.xy));                     // dithers out while its chunk or the surface ring fades in
  finish(vec3(sa.x + r.x, y, sa.y + r.y), vFade > 0.995, 0.0);
  vDF = fadeOf(sc.z);                                             // its tile cross-fades with the tile it replaces
  vEmi = 0.0;
  vGlow = part < 0.5 ? sc.w : sc.w * 0.4;                         // lights show mostly in the walls (windows, doorways)
}`;

const FRAG_BODY = `
uniform float daylight, vibrance, time, wet;
uniform float lodGrid;                    // 1: the old world-space texel grid + half-stop bands (?lodpx=1, A/B only); the pixel art is now the image filter (post.js pxArt)
uniform vec3 skyLight, ambient, skyTop, skyHor, sunDir, sunCol, keyDir, keyRad;
varying vec3 vWorld; varying float vFog; varying vec3 vSky; varying float vWet; varying float vDist;
flat varying float vDF;
varying float vEmi;
${TONE_GLSL}
${EVIL_GLSL}
uint hsh(ivec3 p) { uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(p.z) * 2246822519u; h = (h ^ (h >> 13u)) * 1274126177u; return h ^ (h >> 16u); }
float h01(ivec3 p) { return float(hsh(p) & 1023u) / 1023.0; }
// smooth value noise on a 2D grid (cell = 1 unit), 0..1
float vnoise(vec2 q, int salt) {
  vec2 i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  float a = h01(ivec3(c, salt)), b = h01(ivec3(c + ivec2(1, 0), salt)), d = h01(ivec3(c + ivec2(0, 1), salt)), e = h01(ivec3(c + ivec2(1, 1), salt));
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
// Simulated block textures (Leif 2026-11-29: far terrain "loading very quick with simulated textures"): a
// brightness multiplier built from what the near atlas looks like at each scale, picked by the ground's colour
// (grass, stone, sand, snow, dirt): 16 texels per block, the per-block variation, then 4- and 16-block mottling.
// Each octave fades out before its cell shrinks under ~3 px of the pixel footprint fw (metres per pixel): no sparkle
// or shimmer while moving, and the far ground still reads as textured instead of flat paint.
float simTex(vec3 p, vec3 n, vec3 col, float fw) {
  vec3 an = abs(n);
  vec2 q = an.y > 0.6 ? p.xz : an.x > an.z ? p.zy : p.xy;
  float top = an.y > 0.6 ? 1.0 : 0.0;
  float mx = max(col.r, max(col.g, col.b)), mn = min(col.r, min(col.g, col.b)), sat = mx > 0.0 ? (mx - mn) / mx : 0.0;
  float grass = clamp((col.g - max(col.r, col.b)) * 6.0, 0.0, 1.0);
  float snow = clamp((mn - 0.78) * 8.0, 0.0, 1.0);
  float sand = clamp((col.r - col.b) * 3.0 - 0.6, 0.0, 1.0) * clamp((col.g - col.b) * 4.0, 0.0, 1.0) * (1.0 - grass);
  float stone = clamp(1.0 - sat * 4.0, 0.0, 1.0) * (1.0 - snow);
  // amplitudes per octave: texel grain, block, 4-block, 16-block
  float aT = 0.10 + 0.12 * grass * top + 0.10 * stone - 0.06 * sand - 0.07 * snow;
  float aB = 0.08 + 0.04 * stone + 0.03 * grass;
  float a4 = 0.07 + 0.06 * grass + 0.03 * stone - 0.04 * snow;
  float a16 = 0.06 + 0.05 * grass + 0.03 * sand;
  float m = 1.0;
#ifndef MOBILE
  float kT = 1.0 - smoothstep(0.012, 0.025, fw);           // a texel (1/16 block) >= ~3 px
  if (kT > 0.0) {
    float t = h01(ivec3(ivec2(floor(q * 16.0)), 11));
    if (stone > 0.5) t = mix(t, vnoise(q * 3.0, 12), 0.5);   // stone: cracks and blotches, not pure grain
    m += (t - 0.5) * 2.0 * aT * kT;
  }
#endif
  float kB = 1.0 - smoothstep(0.2, 0.4, fw);               // a block >= ~3 px
  if (kB > 0.0) m += (h01(ivec3(floor(p))) - 0.5) * 2.0 * aB * kB;
  float k4 = 1.0 - smoothstep(0.7, 1.5, fw);               // smooth noise: its 4-block cells >= ~3 px
  if (k4 > 0.0) m += (vnoise(q * 0.25, 13) - 0.5) * 2.0 * a4 * k4;
  float k16 = 1.0 - smoothstep(3.0, 6.0, fw);
  if (k16 > 0.0) m += (vnoise(q * 0.0625, 14) - 0.5) * 2.0 * a16 * k16;
  // beyond that: forest / field patches at 64 blocks keep the far ground from going flat
  m += (vnoise(q / 64.0, 15) - 0.5) * 0.12 * (0.4 + grass) * (1.0 - smoothstep(12.0, 24.0, fw));
  return max(m, 0.2);
}
#ifndef BOX
uniform highp sampler2D mask; uniform vec3 maskInfo;
#endif
void main() {
#ifdef STRUCT
  if (vFade > 0.0 && float(hsh(ivec3(ivec2(gl_FragCoord.xy), 7)) & 255u) / 255.0 < vFade) discard;
#endif
#ifndef BOX
  // facet tiles (previews, veils, coarse fallbacks) collapse loaded chunks per VERTEX (y - 600), so a triangle with one
  // vertex in a loaded chunk became a long dark spike down through the ground, seen wherever the near ring still had a
  // hole (Leif 221541 "glitch and weird": black shards over the purple preview terrain after a teleport): every fragment
  // over a shown chunk is dropped here
  { ivec2 mc = ivec2(floor(vWorld.xz / 16.0)) - ivec2(maskInfo.xy); int mn = int(maskInfo.z);
    if (mc.x >= 0 && mc.y >= 0 && mc.x < mn && mc.y < mn && texelFetch(mask, mc, 0).r > 0.999) discard; }
#endif
#ifdef FADE
  // tile cross-fade: the same screen-space hash for the new and the old tile, so each pixel shows exactly one
  float hd = float(hsh(ivec3(ivec2(gl_FragCoord.xy), 3)) & 1023u) / 1023.0;
  if (vDF >= 0.0 ? hd >= vDF : hd < -vDF) discard;
#endif
  // facet normal; a degenerate face (a side shrunk to nothing, a collapsed skirt) has no cross product and
  // normalize(0) is NaN: those were the black specks over the far view by day (bloom spreads a NaN pixel)
  vec3 nx = cross(dFdx(vWorld), dFdy(vWorld)); float nl = length(nx);
  vec3 n = nl > 1e-10 ? nx / nl : vec3(0.0, 1.0, 0.0);
  float fw = max(max(fwidth(vWorld.x), fwidth(vWorld.z)), fwidth(vWorld.y));   // world metres per pixel (outside the branch; y too: steep faces)
  // ---- distant pixel art (Leif 2026-11-29: "triangle terrain IF we apply a heavy pixelation filter to make it look like
  // distant pixel art + proper lighting"). The land is shaded on a world-space texel grid on the facet plane (the dominant
  // axis' projection), a power-of-two cell of ~2 screen pixels: every input to the shading (colour, normal, smooth blend,
  // valley AO, fog) is taken at the cell's centre by extrapolating the varyings along their screen derivatives, so a cell is
  // one flat colour, never a gradient; light is then quantised in half-stop bands with a world-anchored 4x4 ordered dither.
  vec3 colS = vCol; float fogS = vFog; vec3 pxD = vec3(0.0); vec2 pxC = vec2(0.0); float pxS = 0.0;
#ifdef SMOOTHN
  vec3 nrmS = vNrm; float smS = vSm;
#endif
#ifdef AOV
  float aoS = vAO;
#endif
#ifndef STRUCT
  {
    vec3 dWx = dFdx(vWorld), dWy = dFdy(vWorld), dCx = dFdx(vCol), dCy = dFdy(vCol);
    float dFx = dFdx(vFog), dFy = dFdy(vFog);
#ifdef SMOOTHN
    vec3 dNx = dFdx(vNrm), dNy = dFdy(vNrm); float dSx = dFdx(vSm), dSy = dFdy(vSm);
#endif
#ifdef AOV
    float dAx = dFdx(vAO), dAy = dFdy(vAO);
#endif
    if (vWet < 0.99 && lodGrid > 0.5) {
      vec3 a3 = abs(n);
      int ax = a3.y >= a3.x && a3.y >= a3.z ? 1 : a3.x >= a3.z ? 0 : 2;
      vec2 q = ax == 1 ? vWorld.xz : ax == 0 ? vWorld.zy : vWorld.xy;
      pxS = exp2(ceil(log2(max(fw * 2.0, 0.0625))));
#ifdef SMOOTHN
      // beyond the columns (vSm, past ~300 blocks; coordinator 2026-11-30 for RENDER-SPEC rule 3: "may stay there ONLY if it
      // never reads as smooth"): every block column is ONE flat cell (colour, normal, AO taken at its centre), so the surface
      // reads as columns under the far view's 4 x 4 filter, never as a gradient across a slope. Columns are powers of two on
      // the world grid (tile size / 64), so the cells line up with the columns of the cube zone nearer in
      if (vSm > 0.5) pxS = max(pxS, vCs);
#endif
      pxC = floor(q / pxS);
      vec2 dq = (pxC + 0.5) * pxS - q;
      vec3 d = ax == 1 ? vec3(dq.x, 0.0, dq.y) : ax == 0 ? vec3(0.0, dq.y, dq.x) : vec3(dq.x, dq.y, 0.0);
      float nd = ax == 1 ? n.y : ax == 0 ? n.x : n.z, corr = -dot(n, d) / nd;   // back onto the facet plane
      if (ax == 1) d.y += corr; else if (ax == 0) d.x += corr; else d.z += corr;
      pxD = d;
      float m11 = dot(dWx, dWx), m12 = dot(dWx, dWy), m22 = dot(dWy, dWy), det = m11 * m22 - m12 * m12;
      if (abs(det) > 1e-14) {
        float r1 = dot(dWx, d), r2 = dot(dWy, d);
        float sa = clamp((m22 * r1 - m12 * r2) / det, -32.0, 32.0), sb = clamp((m11 * r2 - m12 * r1) / det, -32.0, 32.0);   // +-32 px: a whole far column's centre (vCs)
        colS = max(vCol + dCx * sa + dCy * sb, vec3(0.0)); fogS = clamp(vFog + dFx * sa + dFy * sb, 0.0, 1.0);
#ifdef SMOOTHN
        nrmS = vNrm + dNx * sa + dNy * sb; smS = clamp(vSm + dSx * sa + dSy * sb, 0.0, 1.0);
#endif
#ifdef AOV
        aoS = clamp(vAO + dAx * sa + dAy * sb, 0.0, 1.0);
#endif
      }
    }
  }
#endif
#ifdef COLRAY
  // round 10: the real block columns beyond the cube zone, at no triangle cost. From the envelope surface (BOX_VERT) the view
  // ray steps through the tile's columns (2D DDA over the height texture): the first column it meets is shaded with its own
  // floored top and colour, on its top face or on the side it enters through, so slopes read as stepped columns. A ray that
  // finds nothing within the steps keeps the envelope (silhouette edges: one column at most)
  bool colHit = false; vec3 colN = vec3(0.0, 1.0, 0.0);
  // round 11 (bounded for a weak GPU: Leif's M1): the march's length follows the column's size on screen (pxScale: far-pass
  // pixels per radian). Under ~0.4 of a far pixel a column's steps cannot show and the envelope stays; under 1 / 2 pixels a
  // miss is at most a pixel or two, so 8 / 16 steps; 24 only where a column is 2+ pixels
  float colPx = vTl.z * pxScale / max(vDist, 1.0);
  int maxK = colPx >= 2.0 ? 24 : colPx >= 1.0 ? 16 : 8;
  if (colRay > 0.5 && vSm > 0.0 && vWet < 0.5 && colPx > 0.4) {
    float cs = vTl.z; int lay = int(abs(vTl.w) + 0.5) - (vTl.w < 0.0 ? 1 : 0);
    vec3 D = normalize(vWorld - cameraPosition), Pq = vWorld;
    vec2 g = (Pq.xz - vTl.xy) / cs, Dg = D.xz / cs;
    ivec2 c = ivec2(floor(g)), st = ivec2(D.x >= 0.0 ? 1 : -1, D.z >= 0.0 ? 1 : -1);
    // a fragment exactly on a column edge belongs to the column the ray goes into
    if (abs(g.x - round(g.x)) < 1e-4 && D.x < 0.0) c.x = int(round(g.x)) - 1;
    if (abs(g.y - round(g.y)) < 1e-4 && D.z < 0.0) c.y = int(round(g.y)) - 1;
    int lastAx = -1;
    for (int k = 0; k < 24; k++) {
      if (k >= maxK) break;
      if (c.x < -1 || c.y < -1 || c.x > NCR / STRIDE || c.y > NCR / STRIDE) break;
      vec4 T = texelFetch(hmap, ivec3(clamp(c.x * STRIDE, -1, NCR + 1) + 1, clamp(c.y * STRIDE, -1, NCR + 1) + 1, lay), 0);
      float top = T.g > 0.0 ? T.g : floor(T.r);
      if (Pq.y <= top + 1e-3) {                                   // entered this column below its top: its side; first: on its top, or the facet itself (the cube band)
        if (k > 0) { colHit = true; colN = lastAx == 0 ? vec3(-float(st.x), 0.0, 0.0) : vec3(0.0, 0.0, -float(st.y)); }
        else if (Pq.y > top - 0.02) { colHit = true; colN = vec3(0.0, 1.0, 0.0); }
        if (colHit) { colS = colR(T); pxD = Pq - vWorld; }
        break;
      }
      float tx = abs(Dg.x) > 1e-6 ? ((float(c.x) + (st.x > 0 ? 1.0 : 0.0)) - g.x) / Dg.x : 1e9;
      float tz = abs(Dg.y) > 1e-6 ? ((float(c.y) + (st.y > 0 ? 1.0 : 0.0)) - g.y) / Dg.y : 1e9;
      float tn = max(min(tx, tz), 0.0);
      if (D.y < 0.0 && Pq.y + D.y * tn <= top) {                  // comes down onto this column's top
        float th = (top - Pq.y) / D.y; Pq += D * th; colHit = true; colN = vec3(0.0, 1.0, 0.0); colS = colR(T); pxD = Pq - vWorld;
        break;
      }
      Pq += D * tn; g += Dg * tn;
      if (tx < tz) { c.x += st.x; lastAx = 0; } else { c.y += st.y; lastAx = 1; }
    }
    if (colHit) { n = colN; smS = 0.0; }
  }
#endif
#ifdef SMOOTHN
  if (smS > 0.0 && dot(nrmS, nrmS) > 1e-8) n = normalize(mix(n, normalize(nrmS), smS));   // the blended surface shades smoothly, not per facet
#endif
  if (dot(n, cameraPosition - vWorld) < 0.0) n = -n;
  // HDR, as the chunk shader: sky ambient (radiance) with face shading + the key light by the facet normal
  vec3 alb = pow(colS, vec3(2.2)) * 0.75;                     // worldgen colours are display values
  if (pxS > 0.0) alb *= 1.0 + (h01(ivec3(ivec2(pxC), int(log2(pxS)) + 40)) - 0.5) * 0.12;   // per-texel value jitter (pixel-art grain)
  vec3 lit = skyLight + ambient, key = keyRad * max(dot(n, keyDir), 0.0) * 0.9;
  vec3 c;
  if (vWet > 0.99) {
    // water: world-space swell in three wavelengths (7, 45, 300 m); each fades out once its wavelength nears
    // the pixel footprint, so far sea keeps visible swell, a bluer-than-horizon reflection and sun glitter
    // without moire. Darker body than the sky so it never reads as pale ground.
    vec3 V = normalize(vWorld - cameraPosition);
    vec2 q = vWorld.xz, g = vec2(0.0);
    for (int o = 0; o < 3; o++) {
      float L = o == 0 ? 7.0 : o == 1 ? 45.0 : 300.0, a = 1.0 - smoothstep(L * 0.12, L * 0.45, fw);
      if (a <= 0.0) continue;
      float kk = 6.2832 / L, sp = time * sqrt(9.8 * kk) * 0.5;
      vec2 d1 = vec2(0.8, 0.6), d2 = vec2(-0.45, 0.89);
      g += a * 0.07 * (d1 * cos(dot(d1, q) * kk + sp) + d2 * cos(dot(d2, q) * kk * 1.37 - sp * 1.2 + float(o) * 2.1));
    }
    float wx = g.x * 6.0;
    vec3 wn = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 r = reflect(V, wn); r.y = abs(r.y);
    float t = clamp(r.y * 1.6, 0.0, 1.0);
    vec3 refl = mix(skyHor, skyTop, pow(t, 0.7));
    float fres = 0.06 + 0.5 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 5.0);
    float glint = pow(max(dot(r, sunDir), 0.0), 220.0) * 2.2 + pow(max(dot(r, sunDir), 0.0), 24.0) * 0.12;
    // round 12 (night sea too bright a blue): the body under the moon darkens and greys with the night grade (post.js night)
    float nW = clamp((0.5 - daylight) / 0.25, 0.0, 1.0);
    vec3 wb = alb * (lit + key) * (0.9 + 0.1 * wx); wb = mix(wb, vec3(dot(wb, vec3(0.2126, 0.7152, 0.0722))), 0.45 * nW) * (1.0 - 0.7 * nW);
    c = mix(wb, refl, fres * 0.7) + keyRad * glint * 6.0;
  } else {
    // the chunk shader's face shades (top 1, z sides 0.8, x sides 0.62, bottom 0.5), blended by the normal so
    // smooth far facets shade like the blocks they stand for
    float sh = max(n.y, 0.0) * n.y * 1.0 + n.z * n.z * 0.8 + n.x * n.x * 0.62 + min(n.y, 0.0) * n.y * 0.5;
#ifdef BOX
    alb *= simTex(vWorld + pxD - n * 0.02, n, colS, fw);
#endif
    if (wet > 0.01 && n.y > 0.5) alb *= mix(1.0, 0.62, wet * 0.7);   // = world.js: rain-wet ground darkens its top faces
    vec3 lt2 = lit * sh + key;
    // night: the same blue-violet fill and moonlit rim as the chunk shader (world.js), so far mountains never go black; the rim
    // on edges and slopes only (flat ground seen at a grazing angle lit whole far meadows)
    { float nightK = clamp(1.0 - daylight * 1.6, 0.0, 1.0);
      if (nightK > 0.0) { float rimV = pow(1.0 - abs(dot(n, normalize(cameraPosition - vWorld))), 3.0) * (1.0 - smoothstep(0.4, 0.8, abs(n.y))); lt2 += (vec3(0.035, 0.04, 0.09) * (0.55 + 0.45 * sh) + keyRad * rimV * 0.35) * nightK; } }
#ifdef AOV
    lt2 *= aoS;   // valleys and hollows darker (corner concavity, BOX_VERT)
#endif
    if (pxS > 0.0) {   // half-stop light bands, ordered dither on the texel grid (world-anchored: steady while moving)
      ivec2 bq = ivec2(pxC) & 3; int bi4 = bq.x + bq.y * 4;
      float th = (float(bi4 == 0 ? 0 : bi4 == 1 ? 8 : bi4 == 2 ? 2 : bi4 == 3 ? 10 : bi4 == 4 ? 12 : bi4 == 5 ? 4 : bi4 == 6 ? 14 : bi4 == 7 ? 6 : bi4 == 8 ? 3 : bi4 == 9 ? 11 : bi4 == 10 ? 1 : bi4 == 11 ? 9 : bi4 == 12 ? 15 : bi4 == 13 ? 7 : bi4 == 14 ? 13 : 5) + 0.5) / 16.0;
      float Ll = log2(max(dot(lt2, vec3(0.299, 0.587, 0.114)), 1e-5));
      lt2 *= exp2(floor(Ll * 2.0 + th) * 0.5 - Ll);
    }
    { vec2 ev = evilAt(vWorld.xz); if (ev.x + ev.y > 0.002) evilShade(ev, alb, lt2); }   // = world.js: evil ground dark and drained, holy warm (sky.js EVIL_GLSL)
    c = alb * lt2;
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  c = mix(c, vSky, fogS);
  // emissive ground (glow moss, magma): its own colour, at night, through most of the haze
  if (vEmi > 0.0) c += alb * vEmi * clamp(1.0 - daylight * 1.6, 0.0, 1.0) * 2.5 * (1.0 - vFog * 0.5);
#ifdef STRUCT
  if (vGlow > 0.0) {
    float night = clamp(1.0 - daylight * 1.6, 0.0, 1.0);
    vec3 bp2 = floor((vWorld - n * 0.02) * 0.5);
    // sparse (Leif 2026-11-29 195054: "what are these light blocks, they just look bad"): a wall of evenly lit cells read as a
    // lit grid; now a few windows per wall, the far light points (LIGHT_VERT) carry the rest
    float lit = float(hsh(ivec3(bp2) + ivec3(9, 0, 3)) & 255u) / 255.0 < vGlow * 0.12 ? 1.0 : 0.0;
    // far away a whole village is a few pixels: let the cell glow softly as well as by specks
    float far = smoothstep(800.0, 4000.0, vDist);
    c += vec3(1.0, 0.62, 0.28) * night * (lit * 1.6 * (1.0 - far) + vGlow * far * 0.6) * (1.0 - vFog * 0.6);
  }
#endif
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;
const COLRAY_HEAD = `#define COLRAY
#ifndef STRIDE
#define STRIDE 1
#endif
const int NCR = ${N};
flat varying vec4 vTl;
uniform float colRay;
uniform float pxScale;
uniform highp sampler2DArray hmap;
// = COMMON colOf (land: the packed top colour; water: its depth colour; ice)
vec3 colR(vec4 t) {
  if (t.g > 0.0) { if (mod(t.a, 2.0) >= 1.0) return vec3(0.32, 0.56, 0.9); /* = ICE (round 12) */ return mix(vec3(0.26, 0.6, 0.96), vec3(0.13, 0.36, 0.86), clamp((t.g - t.r) / 20.0, 0.0, 1.0)); }
  float p = t.b, r = floor(p / 65536.0), g = floor((p - r * 65536.0) / 256.0); return vec3(r, g, p - r * 65536.0 - g * 256.0) / 255.0;
}
`;
export const BOX_FRAG = `#define BOX\n#define SMOOTHN\n#define AOV\nvarying float vAO;\nvarying vec3 vCol;\nvarying vec3 vNrm;\nvarying float vSm;\nvarying float vCs;\n` + COLRAY_HEAD + FRAG_BODY;
export const FACET_FRAG = `varying vec3 vCol;\n` + FRAG_BODY;
export const FACET_FADE_FRAG = `#define FADE\nvarying vec3 vCol;\n` + FRAG_BODY;   // previews / veils mid cross-fade (smooth throughout: no cube-to-smooth pop)
export const BOX_FADE_FRAG = `#define BOX\n#define SMOOTHN\n#define AOV\nvarying float vAO;\n#define FADE\nvarying vec3 vCol;\nvarying vec3 vNrm;\nvarying float vSm;\nvarying float vCs;\n` + COLRAY_HEAD + FRAG_BODY;   // tiles mid cross-fade (discard only here)
export const STRUCT_FRAG = `#define BOX\n#define STRUCT\n#define FADE\nflat varying vec3 vCol;\nflat varying float vFade;\nflat varying float vGlow;\n` + FRAG_BODY;

// distant lights: every light source of the structure plans (windows, torches, lanterns, hearths, forges, beacons)
// as an HDR point sprite, size-attenuated but never under 1.5 px so a town at night is a cluster of warm specks on
// the horizon; flickers; only at night; hidden where the real chunk is shown (its own torches light it)
export const LIGHT_VERT = `
attribute float lv;                       // light level 1..15
uniform mat4 lodProj;
uniform float lodTime, daylight, pxScale, fogNear, fogFar;
uniform highp sampler2D mask;
uniform vec3 maskInfo;
varying float vI; varying vec3 vC;
${FLICKER_GLSL}
float maskAt(vec2 xz) {
  ivec2 c = ivec2(floor(xz / 16.0)) - ivec2(maskInfo.xy);
  int n = int(maskInfo.z);
  if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return 0.0;
  return texelFetch(mask, c, 0).r;
}
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0);
  float d = length(mv.xyz), h = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453);
  float night = clamp(1.0 - daylight * 1.6, 0.0, 1.0);
  // flicker.js noise, each light its own seed: warm windows and lanterns barely breathe, open torches a little more
  // lv: level, or level + 16 * (flicker kind + 1) where the source block is known (the surface ring's lamps)
  float kd = floor(lv / 16.0), lvl = lv - kd * 16.0;
  vec4 amp = h > 0.6 ? FL_TORCH : FL_LANTERN; float rate = 1.0;
  if (kd > 0.5) { int k = int(kd + 0.5) - 1; amp = k == 0 ? vec4(0.0) : k == 1 ? FL_LANTERN : k == 2 ? FL_CANDLE : k == 3 ? FL_TORCH : k == 4 ? FL_FIRE : k == 5 ? FL_COALS : k == 6 ? FL_LAVA : FL_MAGIC;
    rate = k == 5 ? 0.6 : k == 6 ? 0.4 : k == 7 ? 0.35 : 1.0; }
  float flick = ewFlick(ewFlickSeed(ivec3(floor(position))), lodTime, amp, rate);
  vI = night * (1.0 - step(0.999, maskAt(position.xz))) * flick * (lvl / 15.0);
  vI *= 1.0 - smoothstep(fogNear, fogFar, d) * 0.75;          // they pierce the haze, fading only at the horizon
  // far away a window is under a pixel: it keeps a 3-4 px soft disc and a little more energy, so a village 2-3 km
  // out is a warm cluster on the dark hillside (Leif: "lights in the far distance at night"), not lost specks
  float far = smoothstep(400.0, 3000.0, d);
  vI *= 1.0 + far * 1.2;
  gl_PointSize = vI > 0.01 ? clamp(1.1 * pxScale / max(d, 1.0), 2.5 + 1.5 * far, 14.0) : 0.0;
  gl_Position = lodProj * mv;
  vC = mix(vec3(1.0, 0.52, 0.2), vec3(1.0, 0.76, 0.42), h);
}`;
export const LIGHT_FRAG = `
varying float vI; varying vec3 vC;
${TONE_GLSL}
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float a = exp(-dot(q, q) * 12.0);
  if (vI * a < 0.004) discard;
  gl_FragColor = vec4(ewOut(vC * vI * a * 6.0), 1.0);   // 1.5x (Leif: "too few lights from the castle", "too little light and contrast far away")
}`;

// ---------- far sections (src/lod/secgen.js + secmesh.js: Distant Horizons style voxel LOD) ----------
// One indexed mesh per section: voxel faces at cell width and real block height, coloured from the blocks' atlas
// means and tints (worker), lit like the chunk shader (sky light per face: skyV = sky^3 ambient, the key light where
// the sky is open, face shades 1 / 0.8 / 0.62 / 0.5, leaves' canopy floor), the chunk's macro variation and simulated
// block texture by world position, its fog / height fog / sky in the fog. A quad is hidden (collapsed, no discard)
// where its chunk is loaded or the surface ring shows it: the point half a block inside the quad from its corner
// (inf.x corner bits) is looked up in the chunk mask. SEC_FADE: the dither cross-fade between levels / at the ring.
const SEC_COMMON = `
attribute vec4 col;                       // rgb display colour, a = sky light / 15
attribute vec4 inf;                       // x: normal | corner u << 3 | corner v << 4 | kind << 5; y: emission level; z: water depth
uniform float tfade, lodTime;             // tfade: 0 steady, +t fading in since t, -t fading out since t (lodTime, s)
uniform highp sampler2D mask;
uniform vec3 maskInfo;
uniform mat4 lodProj;
uniform float fogNear, fogFar, sea, fogSky;
uniform vec3 skyTop, skyHor, sunDir, sunCol, keyDir, keyRad, fogColor;
uniform float hfog, hfogH, fogK, scatterK;
const float SEA = 120.0;
float hfogAmt(vec3 cam, vec3 p, float dens, float H){
  float d = distance(p, cam), dy = p.y - cam.y, b = 1.0 / H;
  float e0 = min(exp(-(cam.y - SEA) * b), 1.6);
  float k = abs(dy * b) > 0.001 ? (1.0 - exp(-dy * b)) / (dy * b) : 1.0;
  return 1.0 - exp(-dens * d * e0 * clamp(k, 0.0, 1e4));
}
vec3 skyAt(vec3 d) {
  float t = clamp(d.y * 1.6, 0.0, 1.0);
  return mix(skyHor, skyTop, pow(t, 0.7)) + sunCol * pow(max(dot(d, sunDir), 0.0), 6.0) * 0.35;
}
vec2 maskRG(vec2 xz) {
  ivec2 c = ivec2(floor(xz / 16.0)) - ivec2(maskInfo.xy);
  int n = int(maskInfo.z);
  if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return vec2(0.0);
  return texelFetch(mask, c, 0).rg;
}
varying vec3 vWorld; varying float vFog; varying vec3 vSky; varying float vDist;
varying vec3 vCol; varying float vSkyL; varying float vEmi; varying float vDepth;
flat varying float vNrm; flat varying float vKind; flat varying float vDF;
void main() {
  vec3 w = (modelMatrix * vec4(position, 1.0)).xyz;
  int f = int(inf.x + 0.5), nrm = f & 7, kind = f >> 5;
  float cu = float((f >> 3) & 1), cv = float((f >> 4) & 1);
  vec3 N = nrm == 0 ? vec3(1.0, 0.0, 0.0) : nrm == 1 ? vec3(-1.0, 0.0, 0.0) : nrm == 2 ? vec3(0.0, 1.0, 0.0) : nrm == 3 ? vec3(0.0, -1.0, 0.0) : nrm == 4 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 0.0, -1.0);
  vec3 U = nrm < 2 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), V = nrm < 2 || nrm > 3 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
  vec3 ip = w - (cu * 2.0 - 1.0) * 0.5 * U - (cv * 2.0 - 1.0) * 0.5 * V - N * 0.5;   // inside the quad, inside its column
  vec2 m = maskRG(ip.xz);
  bool hide = m.r > 0.999 || m.g > 0.999;   // the chunk (after its fade-in) or the surface ring shows it
  vWorld = w;
  vec3 Vd = w - cameraPosition; float d = length(Vd); vec3 vd = Vd / max(d, 1e-3);
  float f1 = smoothstep(fogNear, fogFar, d);
  float f2 = (1.0 - exp(-d / 1000.0)) * 0.55 * mix(1.0, 0.55, clamp((w.y - sea) / 220.0, 0.0, 1.0));   // = world.js haze
  float hf = hfogAmt(cameraPosition, w, hfog * fogK, hfogH);
  vFog = 1.0 - (1.0 - f1) * (1.0 - f2 * fogK) * (1.0 - hf);
  vec3 fc = fogColor + sunCol * pow(max(dot(vd, sunDir), 0.0), 6.0) * 0.35 * clamp(dot(fogColor, vec3(0.299, 0.587, 0.114)) * 1.6, 0.0, 1.0);
  vSky = mix(fc, skyAt(vd), fogSky) + keyRad * pow(max(dot(vd, keyDir), 0.0), 10.0) * 0.5 * hf * scatterK;
  vDist = d; vCol = col.rgb; vSkyL = col.a; vEmi = inf.y / 15.0; vDepth = inf.z / 255.0; vNrm = float(nrm); vKind = float(kind);
  float fd = tfade == 0.0 ? 1.0 : clamp((lodTime - abs(tfade)) / 0.25, 0.0, 1.0); vDF = tfade >= 0.0 ? fd : -fd;
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * viewMatrix * vec4(w, 1.0);
}`;
const SEC_FRAG_BODY = `
uniform float daylight, vibrance, time, wet;
uniform vec3 skyLight, ambient, skyTop, skyHor, sunDir, sunCol, keyDir, keyRad;
varying vec3 vWorld; varying float vFog; varying vec3 vSky; varying float vDist;
varying vec3 vCol; varying float vSkyL; varying float vEmi; varying float vDepth;
flat varying float vNrm; flat varying float vKind; flat varying float vDF;
${TONE_GLSL}
${EVIL_GLSL}
uint hsh(ivec3 p) { uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(p.z) * 2246822519u; h = (h ^ (h >> 13u)) * 1274126177u; return h ^ (h >> 16u); }
float h01(ivec3 p) { return float(hsh(p) & 1023u) / 1023.0; }
float vnoise(vec2 q, int salt) {
  vec2 i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  float a = h01(ivec3(c, salt)), b = h01(ivec3(c + ivec2(1, 0), salt)), d = h01(ivec3(c + ivec2(0, 1), salt)), e = h01(ivec3(c + ivec2(1, 1), salt));
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
void main() {
#ifdef SEC_FADE
  float hd = float(hsh(ivec3(ivec2(gl_FragCoord.xy), 3)) & 1023u) / 1023.0;
  if (vDF >= 0.0 ? hd >= vDF : hd < -vDF) discard;
#endif
  int nrm = int(vNrm + 0.5), kind = int(vKind + 0.5);
  vec3 n = nrm == 0 ? vec3(1.0, 0.0, 0.0) : nrm == 1 ? vec3(-1.0, 0.0, 0.0) : nrm == 2 ? vec3(0.0, 1.0, 0.0) : nrm == 3 ? vec3(0.0, -1.0, 0.0) : nrm == 4 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 0.0, -1.0);
  vec3 alb = pow(vCol, vec3(2.2));
  float fw = max(max(fwidth(vWorld.x), fwidth(vWorld.z)), fwidth(vWorld.y));   // world metres per pixel
  vec3 c;
  if (kind == 2) {
    // water (= the LOD sea before): depth colour, world-space swell fading at the pixel footprint, sky reflection, glint
    vec3 body = mix(vec3(0.26, 0.6, 0.96), vec3(0.13, 0.36, 0.86), clamp(vDepth * 2.0, 0.0, 1.0)) * vCol * 2.0;
    vec3 V = normalize(vWorld - cameraPosition);
    vec2 q = vWorld.xz, g = vec2(0.0);
    for (int o = 0; o < 3; o++) {
      float L = o == 0 ? 7.0 : o == 1 ? 45.0 : 300.0, a = 1.0 - smoothstep(L * 0.12, L * 0.45, fw);
      if (a <= 0.0) continue;
      float kk = 6.2832 / L, sp = time * sqrt(9.8 * kk) * 0.5;
      vec2 d1 = vec2(0.8, 0.6), d2 = vec2(-0.45, 0.89);
      g += a * 0.07 * (d1 * cos(dot(d1, q) * kk + sp) + d2 * cos(dot(d2, q) * kk * 1.37 - sp * 1.2 + float(o) * 2.1));
    }
    vec3 wn = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 r = reflect(V, wn); r.y = abs(r.y);
    vec3 refl = mix(skyHor, skyTop, pow(clamp(r.y * 1.6, 0.0, 1.0), 0.7));
    float fres = 0.06 + 0.5 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 5.0);
    float glint = pow(max(dot(r, sunDir), 0.0), 220.0) * 2.2 + pow(max(dot(r, sunDir), 0.0), 24.0) * 0.12;
    float nW = clamp((0.5 - daylight) / 0.25, 0.0, 1.0);   // round 12: = the LOD sea's night body
    vec3 wb = pow(body, vec3(2.2)) * 0.75 * (skyLight + ambient + keyRad * max(keyDir.y, 0.0) * 0.9); wb = mix(wb, vec3(dot(wb, vec3(0.2126, 0.7152, 0.0722))), 0.45 * nW) * (1.0 - 0.7 * nW);
    c = mix(wb, refl, fres * 0.7) + keyRad * glint * 6.0;
  } else {
    // the chunk's macro variation (two octaves at ~11 and ~37 blocks) and simulated block texture, fading at the footprint
    vec3 bp = floor(vWorld - n * 0.02);
    float mv = (vnoise(bp.xz / 11.0 + bp.y * 0.13, 11) - 0.5) * 0.10 + (vnoise(bp.xz / 37.0, 37) - 0.5) * 0.16;
    alb *= vec3(1.0 + mv * 1.3, 1.0 + mv, 1.0 + mv * 0.7);
    vec2 tq = abs(n.y) > 0.5 ? vWorld.xz : abs(n.x) > 0.5 ? vWorld.zy : vWorld.xy;
    float kB = 1.0 - smoothstep(0.2, 0.4, fw), kT = 1.0 - smoothstep(0.012, 0.025, fw);
    if (kB > 0.0) alb *= 1.0 + (h01(ivec3(bp)) - 0.5) * 0.16 * kB;
#ifndef MOBILE
    if (kT > 0.0) alb *= 1.0 + (h01(ivec3(ivec2(floor(tq * 16.0)), 11)) - 0.5) * 0.22 * kT;
#endif
    float sh = n.y > 0.5 ? 1.0 : n.y < -0.5 ? 0.5 : abs(n.x) > 0.5 ? 0.62 : 0.8;
    float skyL = vSkyL, skyV = skyL * skyL * skyL * skyL;   // ^4 as the chunk shader (world.js, contrast pass)
    float sunVis = kind == 1 ? smoothstep(0.35, 1.0, skyL) : smoothstep(0.8, 1.0, skyL);
    float kd = max(dot(n, keyDir), 0.0);
    if (kind == 1) alb *= mix(0.8, 1.0, smoothstep(0.15, 0.95, skyL));
    vec3 light = skyLight * skyV * sh + keyRad * kd * sunVis + ambient * sh;
    if (kind == 1) light = max(light, skyLight * 0.45 + keyRad * 0.14 * max(keyDir.y, 0.0));
    if (wet > 0.01 && n.y > 0.5 && skyL > 0.93) alb *= mix(1.0, 0.62, wet * 0.7);
    { vec2 ev = evilAt(vWorld.xz); if (ev.x + ev.y > 0.002) evilShade(ev, alb, light); }
    c = alb * light;
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  c = mix(c, vSky, vFog);
  if (vEmi > 0.0) c += alb * vEmi * clamp(1.0 - daylight * 1.6, 0.0, 1.0) * 2.5 * (1.0 - vFog * 0.5);   // lava, magma, glow moss at night
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;
export const SEC_VERT = SEC_COMMON;
export const SEC_FRAG = SEC_FRAG_BODY;
export const SEC_FADE_FRAG = '#define SEC_FADE\n' + SEC_FRAG_BODY;
