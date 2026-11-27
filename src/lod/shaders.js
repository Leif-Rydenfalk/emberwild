// LOD shaders. All terrain geometry is pulled on the GPU from a texture array of exact worldgen samples
// (one RGBA32F layer per tile, see src/lodworker.js): r = surface top, g = water top or -1,
// b = colour 0xRRGGBB, a = 1 for ice. One shared instanced mesh per style:
//  BOX   near rings (2..16 blocks per cell): stepped columns, top + exposed sides, flat stepped water;
//        morphs into a smooth surface between morphNear and morphFar so it meets the far rings seamlessly
//  else  far rings: faceted heightfield with skirts.
// Cells under loaded voxel chunks are collapsed in the vertex shader (no fragment discard), fog / sky
// colour / water reflection are per vertex, so the fragment shader stays tiny.
import { N } from '../lodworker.js';

const COMMON = `
attribute vec4 tile;                      // x0, z0, cell size, texture layer (per instance)
uniform highp sampler2DArray hmap;
uniform highp sampler2D mask;
uniform vec3 maskInfo;                    // chunk origin x, z, size
uniform mat4 lodProj;
uniform float fogNear, fogFar, sea, morphNear, morphFar;
uniform vec3 skyTop, skyHor, sunDir, sunCol;
varying vec3 vWorld; varying float vFog; varying vec3 vSky; varying float vWet; varying float vDist;
const int NC = ${N};
vec3 skyAt(vec3 d) {
  float t = clamp(d.y * 1.6, 0.0, 1.0);                        // = sky.js SKY_F (horizon colour at and below 0)
  return mix(skyHor, skyTop, pow(t, 0.7)) + sunCol * pow(max(dot(d, sunDir), 0.0), 6.0) * 0.35;
}
// tile.w = layer, or -(layer + 1) for centre-sampled (column) data drawn as a smooth facet tile
vec4 cellAt(int i, int j) { return texelFetch(hmap, ivec3(i + 1, j + 1, int(abs(tile.w) + 0.5) - (tile.w < 0.0 ? 1 : 0)), 0); }
vec3 unpackCol(float p) { float r = floor(p / 65536.0); float g = floor((p - r * 65536.0) / 256.0); return vec3(r, g, p - r * 65536.0 - g * 256.0) / 255.0; }
bool loadedAt(vec2 xz) {
  ivec2 c = ivec2(floor(xz / 16.0)) - ivec2(maskInfo.xy);
  int n = int(maskInfo.z);
  if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return false;
  return texelFetch(mask, c, 0).r > 0.5;
}
const vec3 SHALLOW = vec3(0.26, 0.6, 0.96), DEEP = vec3(0.13, 0.36, 0.86), ICE = vec3(0.72, 0.84, 0.98);
vec3 colOf(vec4 t, out float wet) {
  wet = 0.0;
  if (t.g > 0.0) {
    if (t.a > 0.5) return ICE;
    wet = 1.0;
    return mix(SHALLOW, DEEP, clamp((t.g - t.r) / 20.0, 0.0, 1.0));
  }
  return unpackCol(t.b);
}
void finish(vec3 w, bool hide, float wet) {
  vWorld = w;
  vec3 V = w - cameraPosition; float d = length(V); vec3 vd = V / max(d, 1e-3);
  float f1 = smoothstep(fogNear, fogFar, d);
  float f2 = (1.0 - exp(-d / 1400.0)) * 0.45 * mix(1.0, 0.55, clamp((w.y - sea) / 220.0, 0.0, 1.0));   // = world.js haze
  vFog = 1.0 - (1.0 - f1) * (1.0 - f2);
  vSky = skyAt(vd); vDist = d; vWet = wet;
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * viewMatrix * vec4(w, 1.0);
}
`;

// position = (i, j, code); code = kind * 4 + corner
export const BOX_VERT = `
flat varying vec3 vCol;
${COMMON}
float topOf(vec4 t) { return t.g > 0.0 ? t.g : floor(t.r); }
float cornerH(int gi, int gj) { return 0.25 * (topOf(cellAt(gi - 1, gj - 1)) + topOf(cellAt(gi, gj - 1)) + topOf(cellAt(gi - 1, gj)) + topOf(cellAt(gi, gj))); }
void main() {
  int i = int(position.x + 0.5) - 1, j = int(position.y + 0.5) - 1, code = int(position.z + 0.5);
  int kind = code / 4, corner = code - kind * 4;
  int c0 = corner & 1, c1 = corner >> 1;
  float s = tile.z;
  int gi, gj; float y, skirt = 0.0; bool hide; vec4 C;
  vec4 A = cellAt(i, j);
  if (kind == 0) {                                   // top face of cell (i, j)
    gi = i + c0; gj = j + c1;
    y = topOf(A); C = A;
    hide = loadedAt(tile.xy + (vec2(i, j) + 0.5) * s);
  } else {                                           // side between A and B (+x for kind 1, +z for kind 2)
    vec4 B = kind == 1 ? cellAt(i + 1, j) : cellAt(i, j + 1);
    gi = kind == 1 ? i + 1 : i + c0; gj = kind == 1 ? j + c0 : j + 1;
    float ya = topOf(A), yb = topOf(B);
    C = ya > yb ? A : B;
    y = c1 == 1 ? max(ya, yb) : min(ya, yb);
    bool border = kind == 1 ? (i < 0 || i >= NC - 1) : (j < 0 || j >= NC - 1);
    if (border && c1 == 0) skirt = s * 2.0 + 4.0;   // skirt toward a coarser neighbour tile
    vec2 cb = kind == 1 ? vec2(i + 1, j) : vec2(i, j + 1);
    hide = loadedAt(tile.xy + (vec2(i, j) + 0.5) * s) && loadedAt(tile.xy + (cb + 0.5) * s);
  }
  vec2 xz = tile.xy + vec2(gi, gj) * s;
  float m = smoothstep(morphNear, morphFar, distance(cameraPosition.xz, xz));
  if (m > 0.0) y = mix(y, cornerH(gi, gj), m);   // blend toward the smooth surface of the far rings
  y -= skirt;
  float wet; vCol = colOf(C, wet);
  finish(vec3(xz.x, y, xz.y), hide, wet);
}`;

// position = (i, j, kind): kind 0 surface vertex, 1 skirt vertex
export const FACET_VERT = `
varying vec3 vCol;
${COMMON}
void main() {
  int i = int(position.x + 0.5) - 1, j = int(position.y + 0.5) - 1;
  float s = tile.z;
  vec4 t = cellAt(i, j);
  float y = max(t.r, t.g);
  if (position.z > 0.5) y -= s * 3.0 + 6.0;
  vec2 xz = tile.xy + (vec2(i, j) + (tile.w < 0.0 ? 0.5 : 0.0)) * s;
  if (loadedAt(xz)) y -= 600.0;                      // only when a coarse fallback tile covers loaded voxels
  float wet; vCol = colOf(t, wet);
  finish(vec3(xz.x, y, xz.y), false, wet);
}`;

const FRAG_BODY = `
uniform float daylight, vibrance, time;
uniform vec3 skyLight, ambient, skyTop, skyHor, sunDir, sunCol;
varying vec3 vWorld; varying float vFog; varying vec3 vSky; varying float vWet; varying float vDist;
uint hsh(ivec3 p) { uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(p.z) * 2246822519u; h = (h ^ (h >> 13u)) * 1274126177u; return h ^ (h >> 16u); }
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, cameraPosition - vWorld) < 0.0) n = -n;
  vec3 lit = skyLight * (daylight + 0.04) + ambient;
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
    c = mix(vCol * lit * (0.9 + 0.1 * wx), refl, fres * 0.7) + sunCol * glint;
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
    c = vCol * 0.88 * lit * sh;
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  gl_FragColor = vec4(mix(c, vSky, vFog), 1.0);
}`;
export const BOX_FRAG = `#define BOX\nflat varying vec3 vCol;\n` + FRAG_BODY;
export const FACET_FRAG = `varying vec3 vCol;\n` + FRAG_BODY;
