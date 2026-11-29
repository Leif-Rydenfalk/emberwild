// LOD shaders. All terrain geometry is pulled on the GPU from a texture array of exact worldgen samples
// (one RGBA32F layer per tile, see src/lodworker.js): r = surface top, g = water top or -1,
// b = colour 0xRRGGBB, a = 1 for ice. Terrain is cubic at every distance (stepped columns, top + exposed
// sides, flat stepped water; far tiles a column per 2 texels), STRUCT draws real structure silhouettes
// (src/lod/structures.js). FACET (a faceted heightfield) is kept for the placeholder ground only.
// Cells under loaded voxel chunks are collapsed in the vertex shader (no fragment discard), fog / sky
// colour are per vertex, so the fragment shader stays small.
import { N } from '../lodworker.js';
import { TONE_GLSL, EVIL_GLSL } from '../sky.js';   // HDR: linear radiance like the chunk shader (ewOut finishes on phones); EVIL_GLSL: the evil field darkens the ground

const COMMON = `
attribute vec4 tile;                      // x0, z0, cell size, texture layer (per instance)
attribute float tfade;                    // 0 steady, +t fading in since t, -t fading out since t (lodTime, s)
uniform float lodTime;
flat varying float vDF;                   // dither: >= 0 show where hash < vDF; < 0 show where hash >= -vDF
varying float vEmi;                       // emissive ground (texel flags >> 1: its light level / 15)
float glowOf(vec4 t) { return t.g > 0.0 ? 0.0 : floor(t.a * 0.5) / 15.0; }
float fadeOf(float t) { if (t == 0.0) return 1.0; float f = clamp((lodTime - abs(t)) / 0.5, 0.0, 1.0); return t > 0.0 ? f : -f; }
uniform highp sampler2DArray hmap;
uniform highp sampler2D mask;
uniform vec3 maskInfo;                    // chunk origin x, z, size
uniform mat4 lodProj;
uniform float fogNear, fogFar, sea, fogSky;
uniform vec3 skyTop, skyHor, sunDir, sunCol, keyDir, keyRad, fogColor;
uniform float hfog, hfogH, fogK, scatterK;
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
  return 1.0 - exp(-dens * d * e0 * max(k, 0.0));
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
bool loadedAt(vec2 xz) { return maskAt(xz) > 0.999; }   // LOD stays under a chunk until its fade-in is done
const vec3 SHALLOW = vec3(0.26, 0.6, 0.96), DEEP = vec3(0.13, 0.36, 0.86), ICE = vec3(0.72, 0.84, 0.98);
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
  if (tile.z < 0.0) vFog = 1.0 - (1.0 - vFog) * 0.7;          // loading veil: a stand-in for finer tiles still on their way
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * viewMatrix * vec4(w, 1.0);
}
`;

// position = (i, j, code); code = kind * 4 + corner
// STRIDE (define): 1 = one column per texel (cells of 2..32 blocks), 2 = one per 2 texels (far tiles, a quarter
// of the vertices). Cubic at every distance; as the camera nears the distance where the parent tile takes over,
// each column's top slides to the mean of its group (the parent's column), so level switches do not pop.
export const BOX_VERT = `
#ifndef STRIDE
#define STRIDE 1
#endif
flat varying vec3 vCol;
${COMMON}
const int NM = NC / STRIDE;                           // columns per tile edge in this mesh
float topOf(vec4 t) { return t.g > 0.0 ? t.g : floor(t.r); }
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
    hide = loadedAt(tile.xy + (vec2(i, j) + 0.5) * cs);
  } else {                                           // side between A and B (+x for kind 1, +z for kind 2)
    bi = kind == 1 ? i + 1 : i; bj = kind == 1 ? j : j + 1;
    B = cellM(bi, bj);
    gi = kind == 1 ? i + 1 : i + c0; gj = kind == 1 ? j + c0 : j + 1;
    ya = topOf(A); yb = topOf(B);
    bool border = kind == 1 ? (i < 0 || i >= NM - 1) : (j < 0 || j >= NM - 1);
    if (border && c1 == 0) skirt = cs * 2.0 + 4.0;   // skirt toward a coarser neighbour tile
    hide = loadedAt(tile.xy + (vec2(i, j) + 0.5) * cs) && loadedAt(tile.xy + (vec2(bi, bj) + 0.5) * cs);
  }
  vec2 xz = tile.xy + vec2(gi, gj) * cs;
  // geomorph toward the parent's columns: parent tile size 2S takes over at Dp (lod.js SPLIT)
  float S2 = 2.0 * float(NC) * s, Dp = S2 * (S2 <= 512.0 ? 0.75 : 0.5);
  float m = smoothstep(0.7 * Dp, 0.97 * Dp, distance(cameraPosition.xz, xz));
  if (m > 0.0) {
    int G = (2 * strideOf(2.0 * s)) / STRIDE;       // 2, or 4 where the parent switches to the far stride
    ya = mix(ya, groupTop(i, j, G), m);
    if (kind != 0) yb = mix(yb, groupTop(bi, bj, G), m);
  }
  float y = kind == 0 ? ya : (c1 == 1 ? max(ya, yb) : min(ya, yb));
  C = kind == 0 || ya > yb ? A : B;
  y -= skirt;
  float wet; vCol = colOf(C, wet); vEmi = glowOf(C);
  if (m > 0.0 && wet < 0.5) { int G = (2 * strideOf(2.0 * s)) / STRIDE; vCol = mix(vCol, groupCol(C == A ? i : bi, C == A ? j : bj, G), m); }   // colour geomorph (land; water keeps its depth colour)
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
    float S2 = 2.0 * float(NC) * s, Dp = S2 * (S2 <= 512.0 ? 0.75 : 0.5);
    float k = smoothstep(0.7 * Dp, 0.97 * Dp, distance(cameraPosition.xz, xz));
    if (k > 0.0) {
      int ia = i - (i & 1), ib = i + (i & 1), ja = j - (j & 1), jb = j + (j & 1);
      vec4 a = cellAt(ia, ja), b = cellAt(ib, ja), c = cellAt(ia, jb), d = cellAt(ib, jb);
      y = mix(y, 0.25 * (max(a.r, a.g) + max(b.r, b.g) + max(c.r, c.g) + max(d.r, d.g)), k);
    }
  }
  if (position.z > 0.5) y -= s * 3.0 + 6.0;
  if (loadedAt(xz)) y -= 600.0;                      // only when a coarse fallback tile covers loaded voxels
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
  vFade = maskAt(sa.xy);                                          // dithers out while its chunk fades in
  finish(vec3(sa.x + r.x, y, sa.y + r.y), vFade > 0.995, 0.0);
  vDF = fadeOf(sc.z);                                             // its tile cross-fades with the tile it replaces
  vEmi = 0.0;
  vGlow = part < 0.5 ? sc.w : sc.w * 0.4;                         // lights show mostly in the walls (windows, doorways)
}`;

const FRAG_BODY = `
uniform float daylight, vibrance, time, wet;
uniform vec3 skyLight, ambient, skyTop, skyHor, sunDir, sunCol, keyDir, keyRad;
varying vec3 vWorld; varying float vFog; varying vec3 vSky; varying float vWet; varying float vDist;
flat varying float vDF;
varying float vEmi;
${TONE_GLSL}
${EVIL_GLSL}
uint hsh(ivec3 p) { uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(p.z) * 2246822519u; h = (h ^ (h >> 13u)) * 1274126177u; return h ^ (h >> 16u); }
void main() {
#ifdef STRUCT
  if (vFade > 0.0 && float(hsh(ivec3(ivec2(gl_FragCoord.xy), 7)) & 255u) / 255.0 < vFade) discard;
#endif
#ifdef FADE
  // tile cross-fade: the same screen-space hash for the new and the old tile, so each pixel shows exactly one
  float hd = float(hsh(ivec3(ivec2(gl_FragCoord.xy), 3)) & 1023u) / 1023.0;
  if (vDF >= 0.0 ? hd >= vDF : hd < -vDF) discard;
#endif
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, cameraPosition - vWorld) < 0.0) n = -n;
  // HDR, as the chunk shader: sky ambient (radiance) with face shading + the key light by the facet normal
  vec3 alb = pow(vCol, vec3(2.2)) * 0.75;                     // worldgen colours are display values
  vec3 lit = skyLight + ambient, key = keyRad * max(dot(n, keyDir), 0.0) * 0.9;
  vec3 c;
  float fw = max(fwidth(vWorld.x), fwidth(vWorld.z));         // world metres per pixel (outside the branch)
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
    c = mix(alb * (lit + key) * (0.9 + 0.1 * wx), refl, fres * 0.7) + keyRad * glint * 6.0;
  } else {
    // the chunk shader's face shades (top 1, z sides 0.8, x sides 0.62, bottom 0.5), blended by the normal so
    // smooth far facets shade like the blocks they stand for
    float sh = max(n.y, 0.0) * n.y * 1.0 + n.z * n.z * 0.8 + n.x * n.x * 0.62 + min(n.y, 0.0) * n.y * 0.5;
#if defined(BOX) && !defined(MOBILE)
    // block texture feel: per-block brightness speckle, fading out with distance
    vec3 bp = floor(vWorld - n * 0.02);
    float tx = float(hsh(ivec3(bp)) & 255u) / 255.0;
    sh *= 1.0 + (tx - 0.5) * 0.16 * (1.0 - smoothstep(120.0, 500.0, vDist));
#endif
    if (wet > 0.01 && n.y > 0.5) alb *= mix(1.0, 0.62, wet * 0.7);   // = world.js: rain-wet ground darkens its top faces
    vec3 lt2 = lit * sh + key;
    { vec2 ev = evilAt(vWorld.xz); if (ev.x + ev.y > 0.002) evilShade(ev, alb, lt2); }   // = world.js: evil ground dark and drained, holy warm (sky.js EVIL_GLSL)
    c = alb * lt2;
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  c = mix(c, vSky, vFog);
  // emissive ground (glow moss, magma): its own colour, at night, through most of the haze
  if (vEmi > 0.0) c += alb * vEmi * clamp(1.0 - daylight * 1.6, 0.0, 1.0) * 2.5 * (1.0 - vFog * 0.5);
#ifdef STRUCT
  if (vGlow > 0.0) {
    float night = clamp(1.0 - daylight * 1.6, 0.0, 1.0);
    vec3 bp2 = floor((vWorld - n * 0.02) * 0.5);
    float lit = float(hsh(ivec3(bp2) + ivec3(9, 0, 3)) & 255u) / 255.0 < vGlow * 0.55 ? 1.0 : 0.0;
    // far away a whole village is a few pixels: let the cell glow softly as well as by specks
    float far = smoothstep(800.0, 4000.0, vDist);
    c += vec3(1.0, 0.62, 0.28) * night * (lit * 2.2 * (1.0 - far) + vGlow * far * 1.6) * (1.0 - vFog * 0.6);
  }
#endif
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;
export const BOX_FRAG = `#define BOX\nflat varying vec3 vCol;\n` + FRAG_BODY;
export const FACET_FRAG = `varying vec3 vCol;\n` + FRAG_BODY;
export const FACET_FADE_FRAG = `#define FADE\nvarying vec3 vCol;\n` + FRAG_BODY;   // previews / veils mid cross-fade (smooth throughout: no cube-to-smooth pop)
export const BOX_FADE_FRAG = `#define BOX\n#define FADE\nflat varying vec3 vCol;\n` + FRAG_BODY;   // tiles mid cross-fade (discard only here)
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
  float flick = 0.8 + 0.2 * sin(lodTime * (6.0 + h * 5.0) + h * 40.0) * sin(lodTime * 2.3 + h * 17.0);
  vI = night * (1.0 - step(0.999, maskAt(position.xz))) * flick * (lv / 15.0);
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
  gl_FragColor = vec4(ewOut(vC * vI * a * 4.0), 1.0);
}`;
