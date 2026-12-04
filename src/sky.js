// Sky dome with day/night gradient, sun, moon, stars, blocky drifting clouds, realm moods; particles.
import { PXG } from './pxgrid.js';   // the internal pixel grid (clouds keep their on-screen resolution)
import * as THREE from '../vendor/three.module.js';
import { Simplex } from './noise.js';
import { SERVICES } from './registry.js';   // SERVICES.power.evilAt (src/magic/polarity.js): the evil field (updateEvil)

// ---------- HDR look (see post.js): every scene shader writes LINEAR RADIANCE; textures decode sRGB in
// hardware; the grade exposes, tonemaps (ACES fit) and encodes. When the grade pass is off (phones), the same
// shaders finish the frame themselves through ewOut (toneInline = 1). Light units: noon sun ~1.9 on a face
// square to it, sky ambient ~0.75, sky dome ~2 (so the sky reads brighter than shade), torches ~3 at the
// source, emissive x5; exposure (auto, Sky.adapt) maps a sunny field to ~0.42.
// ONE LOOK (Leif 2026-11-29: "stop clamping the colors ... color correction and the style like a movie"): AgX (Sobotka /
// Blender fit). The exposed radiance is inset (a little chroma rotation toward white), log2-encoded over 16.5 stops,
// run through the fitted sigmoid and outset again: highlights roll to white hue-preservingly, no per-channel clip, no
// blanket desaturation. ewGradeP is the film grade in display-linear light (a true contrast curve about middle grey, a
// plain saturation, a hair of lift); the grade pass (post.js) and the inline path (phones, ewOut) use the same code.
export const TONE_GLSL = `
uniform float exposure, toneInline;
vec3 agxContrast(vec3 x){ vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
vec3 ewTone(vec3 c){   // exposed linear radiance -> display-linear 0..1
  const mat3 inset = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 outset = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  c = inset * max(c, vec3(1e-6));
  c = clamp((log2(c) + 12.47393) / 16.5, 0.0, 1.0);
  c = outset * agxContrast(c);
  return pow(clamp(c, 0.0, 1.0), vec3(2.2));
}
vec3 ewGradeP(vec3 c, float sat, float con, float lift){
  c = 0.18 * pow(max(c, vec3(0.0)) / 0.18, vec3(con));        // contrast about middle grey (0.18 stays put)
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, sat);                                      // saturation, every hue alike
  return clamp(c + lift * (1.0 - c), 0.0, 1.0);                 // filmic blacks: never crushed to zero
}
vec3 ewOut(vec3 c){
  if (toneInline > 0.5) c = pow(ewGradeP(ewTone(c * exposure), 1.24, 1.18, 0.0), vec3(1.0 / 2.2));   // art director: phones match the cinematic look (post.js LOOKS)
  return c;
}`;
// Water normals: one 64x64 tileable wave height field (integer-frequency sines), stored as normal xz in RG.
// The chunk shader samples it twice at pixel-snapped world positions drifting in two directions (8 Hz steps):
// gentle pixel waves and stepped sun glitter for two texture reads, no per-pixel trig.
export function makeWaterNormals() {
  const N = 64, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4);
  const waves = [[1, 0, 1.0, 0.3], [0, 1, 0.8, 1.7], [2, 1, 0.5, 2.9], [1, -2, 0.45, 0.8], [3, 2, 0.25, 4.1], [-4, 3, 0.18, 5.3], [5, -1, 0.12, 0.6]];
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) { let v = 0; for (const [a, b, amp, ph] of waves) v += amp * Math.sin(2 * Math.PI * (a * x + b * z) / N + ph); h[z * N + x] = v; }
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const hx = h[z * N + (x + 1) % N] - h[z * N + (x + N - 1) % N], hz = h[((z + 1) % N) * N + x] - h[((z + N - 1) % N) * N + x];
    const nx = -hx * 0.5, nz = -hz * 0.5, o = (z * N + x) * 4;
    d[o] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255))); d[o + 1] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255))); d[o + 2] = 128; d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
// contrast (Leif 2026-11-29: "we need more contrast between light; light must have a greater effect"): the sun is the
// light and the sky only fills the shade, so a sunlit face sits ~3 stops over the same face in shade (was ~2: flat);
// the eye meters both (adapt), so a sunny field keeps its exposure and the shade alone goes deeper
export const SKYK = 2.1, SUNK = 2.6, AMBK = 0.62;   // scene-referred range (Leif 2026-11-29: bright sun, deep but readable shadows; AgX rolls the highlights)
// The evil field (Leif 2026-11-28: "the ground getting dark" in evil zones): Sky.updateEvil keeps a 64 x 64 texture of
// 4-block cells around the camera (rg = evil, holy 0..1 from SERVICES.power.evilAt), linear filtered; the chunk and LOD
// shaders darken, cool and desaturate the ground under evil, warm it faintly under holy. One texture read + ~12 ALU.
export const EVIL_GLSL = `
uniform sampler2D evilTex; uniform vec2 evilOrg; uniform float evilSpan, evilOn;
vec2 evilAt(vec2 xz){ if (evilOn < 0.5) return vec2(0.0); vec2 u = (xz - evilOrg) / evilSpan; vec2 e = texture2D(evilTex, u).rg;
  vec2 b = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.92, u); return e * b.x * b.y; }   // fades out toward the field's edge
void evilShade(vec2 ev, inout vec3 alb, inout vec3 light){
  float l = dot(alb, vec3(0.299, 0.587, 0.114));
  alb = mix(alb, vec3(l) * vec3(0.86, 0.82, 0.96), ev.x * 0.6);                     // colour drains, a cold cast stays
  light *= mix(vec3(1.0), vec3(0.34, 0.36, 0.44), ev.x * 0.85);                      // the ground goes dark and cold
  light *= 1.0 + vec3(0.22, 0.14, 0.04) * ev.y;                                      // holy: a faint warm breath
}`;
export const linc = (c) => [Math.pow(Math.max(0, c[0]), 2.2), Math.pow(Math.max(0, c[1]), 2.2), Math.pow(Math.max(0, c[2]), 2.2)];
const SKY_V = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`;
// Live weather field (shared by the volumetric clouds, the sky's cirrus and the chunk shader's cloud shadows; JS mirror of
// the fronts: frontAt). One 256 x 256 weather map (Sky.bakeWeather, WX_F on the GPU every 4th frame: large-scale fbm
// coverage, worley cumulus clusters, a cloud-type / height channel, a stretched cirrus channel) tiles over 3 km and
// evolves in time as the noise's third axis, so clouds form and dissolve in place over minutes instead of only
// scrolling (wmapB / wphase remain for the CPU rows path, Sky.startCpuWeather); the wind advects the whole field
// (windOff); the storm fronts (weather.js rain / thunder -> stormBias, a ~2.4 km noise) close the sky, lower and tower the clouds.
export const CLOUD_FIELD = `
uniform vec2 windOff; uniform float stormBias, cphase;
uniform sampler2D wmapA; uniform float wphase, wspan;
#ifndef ONE_WMAP
uniform sampler2D wmapB;   // the CPU rows path's cross-fade partner; ONE_WMAP (the chunk shader: Apple's 16 texture units) reads wmapA only
#endif
float cfh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cfn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cfh(i), cfh(i + vec2(1.0, 0.0)), f.x), mix(cfh(i + vec2(0.0, 1.0)), cfh(i + vec2(1.0, 1.0)), f.x), f.y); }
float stormAt(vec2 wp){ vec2 p = (wp + windOff) / 2400.0; return clamp((cfn(p) * 0.65 + cfn(p * 2.3 + 7.1) * 0.35) + stormBias - 0.55, 0.0, 1.0) * 1.8; }
#ifdef ONE_WMAP
vec4 weatherAt(vec2 wp){ return texture2D(wmapA, (wp + windOff) / wspan); }
#else
vec4 weatherAt(vec2 wp){ vec2 uv = (wp + windOff) / wspan; vec4 a = texture2D(wmapA, uv); return wphase > 0.001 ? mix(a, texture2D(wmapB, uv), wphase) : a; }
#endif   // the GPU map evolves in place (wphase 0): one read
// coverage 0..1 of the low deck: the regional field x the cumulus cells (G), opened by fair weather (cover ~0.6: a third
// of the sky), closed by the storm fronts; the volumetric deck (VOL_F dens) carves its shapes inside this, the chunk and
// grass shaders shade under it (cloud shadows)
float deckCover(vec4 W, float st, float cover){ float th = cover - st * 0.45; return smoothstep(th - 0.12, th + 0.28, W.r * 0.55 + W.g * 0.7 + st * 0.25); }
float cloudCover(vec2 wp, float cover){ vec4 W = weatherAt(wp); float st = min(stormAt(wp), 1.0); return smoothstep(0.3, 0.85, deckCover(W, st, cover)); }   // shade where the billows mostly fill the deck (VOL_F thresholds them by the same coverage)
float cellDensity(sampler2D mk, vec2 c){ return 0.0; }   // the box-cloud mask is gone (one look: volumetric clouds); older callers
`;
// The weather map, baked on the GPU (Sky.bakeWeather: a 256 x 256 pass every 4th frame, ~0.05 ms) from periodic noise that
// evolves in TIME as its third axis: coverage cells grow, merge and dissolve where they stand over minutes (Leif: "evolving",
// not scrolling), the cumulus clusters breathe, the cloud type drifts. Replaces the CPU rows (makeWeatherRows, kept as the
// mirror / fallback) that cost 1-3 ms a frame on the M1. Channels as the CPU map: R coverage (~rank-equalised), G cumulus
// clusters (inverted worley x fbm x streets), B type / height, A cirrus (streaks 4:1 along x). Tiles over wspan.
const WX_F = `
uniform float wtime; varying vec2 vUv;
float wh2(vec2 p, vec2 per){ p = mod(p, per); return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wh3(vec3 p, vec2 per){ p.xy = mod(p.xy, per); p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wn3(vec3 x, vec2 per){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wh3(i, per), wh3(i + vec3(1,0,0), per), f.x), mix(wh3(i + vec3(0,1,0), per), wh3(i + vec3(1,1,0), per), f.x), f.y),
             mix(mix(wh3(i + vec3(0,0,1), per), wh3(i + vec3(1,0,1), per), f.x), mix(wh3(i + vec3(0,1,1), per), wh3(i + vec3(1,1,1), per), f.x), f.y), f.z); }
float wfbm(vec3 x, vec2 per, int oct){ float v = 0.0, a = 0.5, w = 0.0; for (int o = 0; o < 3; o++) { if (o >= oct) break; v += a * wn3(x, per); w += a; x.xy *= 2.0; x.z = x.z * 1.7 + 3.1; per *= 2.0; a *= 0.55; } return v / w; }
void main(){
  vec2 p = vUv; float z = wtime;
  float cov = smoothstep(0.2, 0.68, wfbm(vec3(p * 4.0, z * 0.0055), vec2(4.0), 3));              // structures of ~400-900 blocks, a lattice step every ~3 min; the window flattens the fbm's histogram (~10 % a decile, measured) as the CPU map's rank-equalisation did
  vec2 g = p * 10.0, ci = floor(g); float f1 = 9.0;                                                  // cumulus clusters: 10 cells (~300 blocks), their seeds breathe
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = ci + vec2(float(i), float(j)); float h1 = wh2(c, vec2(10.0)), h2 = wh2(c + 31.0, vec2(10.0));
    vec2 pt = c + vec2(h1, h2) + 0.18 * vec2(sin(z * 0.07 + h1 * 6.2832), cos(z * 0.06 + h2 * 6.2832)); f1 = min(f1, length(g - pt)); }
  float cluster = max(0.0, 1.0 - f1 * 1.1) * (0.55 + 0.45 * wfbm(vec3(p * 14.0, z * 0.01 + 7.0), vec2(14.0), 2));
  // single cumulus: 28 cells (~110 blocks), each its own size, height and LIFE: it grows, matures and dissolves where it
  // stands over 4-9 minutes, then the next one rises at a new spot of its cell (both ends of a life are empty: no pop)
  vec2 g2 = p * 28.0, c2 = floor(g2); float cu = 0.0, tall = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = c2 + vec2(float(i), float(j));
    float h3 = wh2(c + 43.0, vec2(28.0)), h4 = wh2(c + 71.0, vec2(28.0)), lt = z / (240.0 + 300.0 * h3) + h4, life = fract(lt), gen = floor(lt);
    float h1 = wh2(c + gen * 1.618, vec2(28.0)), h2 = wh2(c + 17.0 + gen * 2.414, vec2(28.0));
    float grow = smoothstep(0.0, 0.3, life) * (1.0 - smoothstep(0.65, 1.0, life)), size = (0.38 + 0.62 * h1) * grow;
    vec2 pt = c + 0.5 + (vec2(h1, h2) - 0.5) * 0.6;
    float k = max(0.0, 1.0 - length(g2 - pt) / max(0.06, size * 0.95));
    if (k > cu) { cu = k; tall = h2 * grow; } }
  float type = wfbm(vec3(p * 3.0, z * 0.004 + 3.0), vec2(3.0), 2);
  float street = 0.5 + 0.5 * sin(6.2832 * (p.x * 19.0 + p.y * 14.0) + wfbm(vec3(p * 9.0, z * 0.01 + 5.0), vec2(9.0), 2) * 3.0);   // wind-aligned rows ~130 blocks apart
  float cir = wfbm(vec3(p * vec2(6.0, 24.0), z * 0.006 + 9.0), vec2(6.0, 24.0), 3);
  // G: the cells (a cluster packs strong ones, open sky between holds a few small ones); B: how tall (the region's
  // type x the cell's own vigour: flat stratocumulus .. fair cumulus .. a towering congestus here and there)
  float cells = cu * (0.4 + 0.6 * cluster) * (0.85 + 0.15 * street) + cluster * 0.22;
  gl_FragColor = vec4(cov, clamp(cells, 0.0, 1.0), clamp(type * (0.45 + 0.75 * tall), 0.0, 1.0), cir);
}`;
// The cloud shape noise, baked once on the GPU (Sky.bakeNoise, first frame; the CPU twin makeNoise3 is the mirror / fallback):
// a 32^3 RGBA8 3D texture (WebGL3DRenderTarget, one draw per layer), repeat-wrapped and trilinear in hardware: ONE read a
// sample (the packed 2D slices it replaces took two reads and a mix). Periodic value fbm (R from 4 cells, B from 8),
// inverted worley billows (G 8 cells, A 16 cells).
const NOISE_F = `
uniform float slice;
float nh(vec3 p, float per){ p = mod(p, per); p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float nval(vec3 x, float f){ x = x * f / 32.0; vec3 i = floor(x), q = fract(x); q = q * q * (3.0 - 2.0 * q);
  return mix(mix(mix(nh(i, f), nh(i + vec3(1,0,0), f), q.x), mix(nh(i + vec3(0,1,0), f), nh(i + vec3(1,1,0), f), q.x), q.y),
             mix(mix(nh(i + vec3(0,0,1), f), nh(i + vec3(1,0,1), f), q.x), mix(nh(i + vec3(0,1,1), f), nh(i + vec3(1,1,1), f), q.x), q.y), q.z); }
float nworley(vec3 x, float cells, float k){ float s = 32.0 / cells; vec3 c0 = floor(x / s); float f1 = 9.0;
  for (int dz = -1; dz <= 1; dz++) for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) { vec3 c = c0 + vec3(float(dx), float(dy), float(dz));
    vec3 pt = (c + vec3(nh(c + k, cells), nh(c + k + 7.0, cells), nh(c + k + 13.0, cells))) * s; f1 = min(f1, length(x - pt) / s); }
  return max(0.0, 1.0 - f1); }
void main(){
  vec3 p = vec3(floor(gl_FragCoord.xy), slice);
  float r = nval(p, 4.0) * 0.55 + nval(p + 11.0, 8.0) * 0.3 + nval(p + 23.0, 16.0) * 0.15;
  float b = nval(p + 5.0, 8.0) * 0.55 + nval(p + 17.0, 16.0) * 0.3 + nval(p + 29.0, 32.0) * 0.15;
  gl_FragColor = vec4(r, nworley(p + 0.5, 8.0, 3.0), b, nworley(p + 0.5, 16.0, 9.0));
}`;
// Volumetric clouds (the one look; Leif 2026-11-29: "real cloud fields ... form or move like real clouds"; "these clouds don't
// look natural, no variety, no natural formations"; "the sky flickers so much"). A raymarch through the low deck at a third
// of the screen on high (a quarter / fifth lower, a sixth on phones) with TEMPORAL REPROJECTION: each pixel finds the world point of its cloud, projects it
// with last frame's camera and keeps 92 % of what was there, so the jittered steps converge to a still picture (a pixel
// that misses every cloud reprojects at a far depth and still keeps its history: thin edges do not blink).
// Shapes (Schneider's Nubis model): the weather map says where cells stand (coverage x cumulus cells), how tall (type x the
// cell's vigour: flat stratocumulus 45 blocks .. fair cumulus .. towering congestus ~300; storm cells ~500 with an anvil);
// a height gradient gives the flat base and rounded shoulders; a perlin-worley billow noise is then THRESHOLDED by that
// coverage, so cloud edges follow the billows (cauliflower outlines, holes, separate turrets) instead of the map's
// contours, and a fine noise erodes the edges (wispy at the base, cauliflower above). Light: optical depth toward the
// sun (or moon) from 3 taps, three multiple-scattering octaves (Wrenninge / Hillaire), a Henyey-Greenstein forward lobe
// (silver lining), Beer-Powder edges, sky ambient darker toward the base. The sun's colour comes from its air mass
// (Sky.update: white at noon, gold, orange, red at the horizon, then nothing; the moon takes over only once both are
// dark, so the light never jumps sides). The dome composites the result behind the terrain (no clouds over land).
const VOL_V = `varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const VOL_F = `
precision highp sampler3D;
uniform mat4 cloudMat, prevVP; uniform sampler2D volPrev; uniform highp sampler3D noise3; uniform float volReproj, volSteps;
uniform vec3 camPos, sunDir, litDir, sunCol, cloudLit, cloudShade, horizon, boltPos; uniform float time, ccover, cy, frame, flash; uniform vec2 cwind;
varying vec2 vNdc;
${CLOUD_FIELD}
float rmp(float v, float a, float b){ return clamp((v - a) / max(b - a, 1e-4), 0.0, 1.0); }
// the cell's top above the base (blocks)
float topOf(vec4 W, float st){ return 45.0 + 240.0 * smoothstep(0.15, 0.85, W.b) * (0.35 + 0.65 * W.g) + st * (110.0 + 320.0 * W.g); }
// density at p given the weather there (W) and the storm front (st); det = detail weight (0 for the light taps; fades with
// distance so far clouds are not sampled below their detail: no shimmer)
float dens(vec3 p, vec4 W, float st, float det){
  float top = topOf(W, st), h = (p.y - cy) / top;
  if (h <= 0.0 || h >= 1.0) return 0.0;
  float cov = deckCover(W, st, ccover);
  if (cov < 0.01) return 0.0;
  // height gradient: a flat base, shoulders rounding in toward the top (taller types keep their width higher); a storm
  // cell spreads into an anvil under the tropopause
  float grad = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.4 + 0.25 * W.b, 1.0, h));
  grad = max(grad, st * W.g * smoothstep(0.72, 0.86, h) * (1.0 - smoothstep(0.92, 1.0, h)) * 1.3);
  vec3 q = p + vec3(cwind.x, 0.0, cwind.y) * (h * top * 0.18 + time * 1.5);   // drift; the wind shears the tops downwind
  vec4 n1 = texture(noise3, q / 560.0 + vec3(0.0, 0.0, time * 0.00035));    // the z axis churns the billows slowly
  float pw = rmp(n1.g + n1.r * (1.0 - n1.g), 0.55, 0.92);                    // perlin-worley billows, stretched to 0..1 (raw deciles 0.60 .. 0.88)
  float d = rmp(pw, 1.0 - cov * grad, 1.0);                                   // coverage thresholds the billows
  if (d <= 0.0) return 0.0;
  if (det > 0.0) { vec4 n2 = texture(noise3, q / 130.0 + vec3(0.37, 0.11, time * 0.0011));
    float hf = mix(1.0 - n2.b, n2.a, smoothstep(0.05, 0.45, h));              // wispy at the base, cauliflower above
    d = rmp(d, hf * 0.6 * det, 1.0); }
  return d * (0.45 + 0.55 * cov);
}
float hg(float c, float g){ float g2 = g * g; return (1.0 - g2) / (4.0 * 3.1416 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
void main(){
  vec4 pp = cloudMat * vec4(vNdc, 1.0, 1.0); vec3 d = normalize(pp.xyz / pp.w - camPos);
  vec4 o = vec4(0.0); float tMean = 1200.0; bool hit = false;
  float B1 = cy + 300.0 + 440.0 * clamp(stormBias * 1.6, 0.0, 1.0);          // the slab holds the tallest cell of the hour
  if (abs(d.y) > 1e-4 || (camPos.y >= cy && camPos.y <= B1)) {
    float t0 = 0.0, t1 = 1100.0;
    if (abs(d.y) > 1e-4) {
      float ta = (cy - camPos.y) / d.y, tb = (B1 - camPos.y) / d.y;
      t0 = max(min(ta, tb), 0.0); t1 = max(ta, tb);
    }
    if (t1 > t0 && t0 < 18000.0 && (d.y > -0.3 || camPos.y > cy)) {   // (above the slab looking up, both are behind: nothing to march)
      hit = true; tMean = max(t0, 60.0);
      t1 = min(t1, t0 + 1100.0);   // shorter segments = finer steps (far puffs smaller than a step blinked)
      int N = int(volSteps); float dt = (t1 - t0) / float(N);
      // interleaved-gradient jitter (fixed per pixel) stepped by the golden ratio each frame: neighbours and successive
      // frames take different offsets through the step, so the history and the upsample filter average them out
      float j = fract(fract(52.9829189 * fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y)) + frame * 0.618034);
      vec3 acc = vec3(0.0); float tr = 1.0, wsum = 0.0, tw = 0.0;
      float cosT = dot(d, litDir), phase = hg(cosT, 0.6) * 12.57 * 0.6 + 0.4;      // forward lobe (silver lining) + isotropic share
      float phase2 = hg(cosT, 0.3) * 12.57 * 0.6 + 0.4, phase3 = hg(cosT, 0.15) * 12.57 * 0.6 + 0.4;
      vec3 sunRad = cloudLit * 1.3, amb = cloudShade * 0.72;
      float low = smoothstep(0.35, 0.0, litDir.y) * smoothstep(-0.12, 0.02, litDir.y);   // a low sun lights the bellies from the side
      vec2 e0 = (camPos + d * t0).xz, e1 = (camPos + d * t1).xz; float st0 = min(stormAt(e0), 1.0), st1 = min(stormAt(e1), 1.0);
      for (int i = 0; i < 40; i++) {
        if (i >= N || tr < 0.015) break;
        float t = t0 + (float(i) + j) * dt; vec3 p = camPos + d * t;
        float st = mix(st0, st1, float(i) / float(N)), det = smoothstep(1800.0, 500.0, t);
        vec4 W = weatherAt(p.xz);
        float den = dens(p, W, st, det);
        if (den > 0.003) {
          float h = clamp((p.y - cy) / topOf(W, st), 0.0, 1.0);
          // optical depth toward the light: 3 taps (near, mid, far), no detail
          float tau = (dens(p + litDir * 10.0, W, st, 0.0) * 14.0 + dens(p + litDir * 34.0, W, st, 0.0) * 30.0
                     + dens(p + litDir * 85.0, weatherAt(p.xz + litDir.xz * 85.0), st, 0.0) * 55.0) * 0.14;   // self-shadowing: sunlit crowns, shaded cores
          float ms = exp(-tau) * phase + 0.5 * exp(-tau * 0.4) * phase2 + 0.32 * exp(-tau * 0.1) * phase3;   // multiple-scattering octaves (the last keeps deep cloud from going black)
          float powder = 1.0 - exp(-den * 8.0) * 0.55;
          vec3 col = sunRad * ms * powder * (1.0 - 0.72 * st) + amb * (0.18 + 0.82 * h * h) * (1.0 - 0.6 * st);   // dark bellies, bright crowns; storm cells: slate, heavy
          col *= mix(vec3(1.0), vec3(0.74, 0.79, 0.9), st);                                                 // dark-fantasy storms: cold slate
          col += sunRad * low * (1.0 - h) * exp(-tau * 0.35) * 0.8;                                           // golden undersides at sunrise / sunset
          if (flash > 0.01) col += vec3(0.75, 0.8, 1.0) * 7.0 * flash * (0.35 + 0.65 * exp(-length(p.xz - boltPos.xz) / 350.0)) * (0.4 + 0.6 * st) * (1.2 - h);   // lightning inside the storm
          float a = 1.0 - exp(-den * dt * 0.12);
          acc += col * a * tr; tw += t * a * tr; wsum += a * tr; tr *= 1.0 - a;
        }
      }
      float hz = 1.0 - exp(-t0 * 0.00045), al = 1.0 - tr;   // aerial perspective: distant decks take the horizon's haze and thin out
      float farFade = 1.0 - smoothstep(3500.0, 14000.0, t0);   // melt cleanly into the horizon instead of cutting off in a razor slit at d.y = 0
      o = vec4(mix(acc, horizon * al, hz * 0.85) * farFade, al * (1.0 - 0.4 * hz) * farFade);
      if (wsum > 1e-4) tMean = tw / wsum;
    }
  }
  // temporal reprojection: the cloud's world point (or, for a miss, a point far along the ray) through last frame's
  // camera; blend where it lands on screen
  if (volReproj > 0.5 && hit) {
    vec4 pc = prevVP * vec4(camPos + d * tMean, 1.0);
    if (pc.w > 0.0) { vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
      if (all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)))) { vec4 pv = texture2D(volPrev, puv);
        o = mix(o, pv, 0.95); } }   // 95 % history, always: a 'fast path' for clouds appearing made thin puffs blink (measured: 0.55 % of sky pixels changed > 9/765 a frame)
  }
  gl_FragColor = o;
}`;
const SKY_AT = `
vec3 skyAt(vec3 d){
  float t = clamp(d.y * 1.6, 0.0, 1.0);
  vec3 c = mix(horizon, top, pow(t, 0.7));
  float s = max(dot(d, sunDir), 0.0);
  return c + sunCol * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.6);
}`;
// The sky (one dome, every effect a few ALU on sky pixels only; branches on uniforms, all radiance, HDR):
// - atmosphere: zenith / horizon by sun height (sky.js update), a Mie-like halo and glow around the sun, the
//   golden hour as orange / pink / purple bands stacked over the horizon on the sun's side, the blue hour after
// - night: a faint milky band with pixel grain, shooting stars, auroras (cold biomes), the stars are points
// - weather: high cirrus streaks (a second cloud layer, projected), distant rain shafts, a rainbow after rain
// - realms: Ember Realm smouldering glow and ash drift below, Void nebula veils
const SKY_F = `
uniform vec3 top, horizon, sunDir, sunCol; uniform float stars, time, rain;
uniform float golden, blueHour, night, aurora, rainbow, realm, cirrus, milky, moonK, haze, alto; uniform vec3 cloudLit, cloudShade;
uniform vec3 meteorA, meteorB; uniform float meteorP;
uniform vec3 camPos; uniform mat3 skyRot;
varying vec3 vDir;
${CLOUD_FIELD}
${TONE_GLSL}
float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hsh(i), hsh(i + vec2(1.0, 0.0)), f.x), mix(hsh(i + vec2(0.0, 1.0)), hsh(i + vec2(1.0, 1.0)), f.x), f.y); }
// Single-scattering atmosphere (Rayleigh + Mie), analytic: Kasten-Young air mass for the view and the sun, zenith optical
// depths of a clear 8 km atmosphere (Rayleigh 0.046 / 0.108 / 0.265) plus an aerosol load (haze: humid biomes, rain),
// in-scatter = sun x (beta_R phi_R + beta_M phi_M) / beta x (1 - T_view) x T_sun, with T_sun taken at the mean height
// of the scattering along the view (high when looking up, so the zenith stays blue while the horizon reddens). Cheap:
// the bake runs it on 131k texels every 3rd frame, never per screen pixel. Gives the blue hour's gradient, the golden
// hour's orange horizon on the sun's side, pale humid horizons, and a sun that reddens as it sets.
float airMass(float y){ y = max(y, 0.0); return 1.0 / (y + 0.15 * pow(93.885 - degrees(asin(y)), -1.253)); }
vec3 atmos(vec3 d, vec3 sd, float hz, float rainK){
  vec3 tR = vec3(0.0464, 0.108, 0.265), tM = vec3(0.018 + 0.09 * hz), tau = tR + tM;
  float mu = max(d.y, 0.0), mv = airMass(mu), ms = airMass(sd.y) * mix(0.3, 1.0, pow(1.0 - mu, 2.0));
  vec3 Tv = exp(-tau * mv), Ts = exp(-tau * ms) * smoothstep(-0.14, 0.02, sd.y);   // the sun fades out below the horizon
  float c = dot(d, sd), g = 0.76 - 0.1 * hz, phR = 0.75 * (1.0 + c * c), phM = 0.5 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
  vec3 S = (tR * phR + tM * phM) / tau * (1.0 - Tv) * Ts * 7.0;
  float l = dot(S, vec3(0.2126, 0.7152, 0.0722));
  return mix(S, vec3(l) * 0.8, rainK * 0.75);   // rain: the sky greys and loses its colour
}
void main(){
#ifdef BAKE
  // baked: this texel's direction on the equirect sky texture (longitude x latitude)
  float lon = vUv.x * 6.2832 - 3.1416, lat = vUv.y * 3.1416 - 1.5708;
  vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
#else
  vec3 d = normalize(vDir);
#endif
  // pixel-art sky: the direction is quantised to ~0.35 degree steps for every pattern below
  vec3 dq = floor(d * 160.0) / 160.0;
  float t = clamp(d.y * 1.6, 0.0, 1.0);
  vec3 c = mix(horizon, top, pow(t, 0.7));
  float s = max(dot(d, sunDir), 0.0);
  if (realm < 0.5) {
    // the overworld sky: the authored mood gradient (biome tint, weather grey, fog colour) meets the scattered sky; the
    // scattering carries the day's colour (55 % while the sun is up), the gradient keeps the biome and the night
    float dayK = smoothstep(-0.12, 0.1, sunDir.y) * 0.55;
    vec3 sc = atmos(d, sunDir, haze, rain);
    c = mix(c, sc, dayK);
    // the moon: a soft cold Mie halo and a faint lightening of the sky round it by phase
    vec3 md = -sunDir; float sm = max(dot(d, md), 0.0);
    c += vec3(0.5, 0.6, 0.9) * moonK * (0.006 / pow(1.64 - 1.6 * sm, 1.5) + 0.05 * pow(sm, 4.0)) * (1.0 + haze);   // night builder: 0.02 made the sky round the moon ~2.5 (as bright as the disc: the disc vanished in a white blot); the disc + corona carry the brilliance now
  }
  // sun: the wide warm glow here; the sharp halo and disc are added per pixel by the dome (SKY_DOME_F)
  c += sunCol * pow(s, 6.0) * 0.35;
  // aerosol (Mie) forward scattering: a Henyey-Greenstein lobe (g 0.8) round the sun, stronger in humid / rainy air
  c += sunCol * (0.36 / pow(1.64 - 1.6 * s, 1.5)) * 0.012 * (1.0 + 2.0 * rain + haze);
  // golden hour: bands over the horizon, strongest toward the sun, fading round the sky
  if (golden > 0.01) {
    float side = 0.35 + 0.65 * pow(max(dot(normalize(d.xz + 1e-4), normalize(sunDir.xz + 1e-4)), 0.0), 1.5);
    float h = max(d.y, -0.02);
    vec3 band = vec3(1.6, 0.62, 0.22) * exp(-h * 14.0)             // orange at the horizon
              + vec3(1.1, 0.45, 0.62) * exp(-pow((h - 0.12) * 9.0, 2.0)) * 0.8   // pink above
              + vec3(0.42, 0.28, 0.75) * exp(-pow((h - 0.3) * 6.0, 2.0)) * 0.6;   // purple higher
    c += band * golden * side * 0.55;
  }
  if (blueHour > 0.01) c = mix(c, vec3(0.05, 0.09, 0.32) * (0.6 + 0.8 * t), blueHour * 0.55 * smoothstep(-0.05, 0.4, d.y));
  // high cirrus streaks: a thin second layer, streaked along the wind, lit warm at the edges of the day
  if (cirrus > 0.01 && d.y > 0.03) {
    vec2 p = d.xz / max(d.y, 0.03) * 6.0 + vec2(time * 0.012, 0.0);   // smooth directions: the quantised ones drew stair-stepped streaks
    float cw = weatherAt(camPos.xz + d.xz / max(d.y, 0.05) * 2200.0).a;   // the weather field's cirrus channel on a 2.2 km-high plane: sheets and gaps
    float n = vn(vec2(p.x * 0.35, p.y * 2.4)) * 0.65 + vn(vec2(p.x * 0.9, p.y * 5.5) + 7.3) * 0.35;
    float k = smoothstep(0.5, 0.9, n * (0.5 + 1.0 * cw)) * smoothstep(0.03, 0.2, d.y) * cirrus;   // soft edges: wisps, not cut-outs
    vec3 lit = horizon * 1.2 + vec3(1.6, 0.75, 0.45) * golden * 1.2 + sunCol * pow(s, 4.0) * 0.6;
    c = mix(c, lit, k * 0.55);
  }
  // altocumulus: a mid layer (1.4 km) of soft rounded puffs in patches and rows, over the cumulus and under the cirrus,
  // drifting with the fronts; lit by the hour like the deck (cloudLit / cloudShade: white, gold, red, moonlit). Puffs
  // ~100 blocks (3+ bake texels where they show), fading out toward the horizon: no aliasing grain
  if (alto > 0.01 && d.y > 0.08) {
    vec2 pw = camPos.xz * 0.35 + d.xz / max(d.y, 0.08) * 1400.0 + windOff * 1.6;
    vec4 Wa = weatherAt(pw * 0.7 + vec2(1700.0, -900.0));
    float patchK = smoothstep(0.58, 0.8, Wa.a * 0.55 + (1.0 - Wa.r) * 0.5) * alto;   // patches, not the whole sky
    if (patchK > 0.01) {
      vec2 q = pw / 130.0; q = vec2(q.x * 0.8 + q.y * 0.6, -q.x * 0.6 + q.y * 0.8);            // loose rows across the wind
      float puff = vn(q * vec2(1.0, 1.4)) * 0.55 + vn(q * 2.3 + 5.1) * 0.3 + vn(q * 5.1 + 2.7) * 0.15;
      float k = smoothstep(0.5, 0.85, puff) * patchK * smoothstep(0.08, 0.35, d.y);
      float lit = 0.75 + 0.5 * pow(s, 3.0);
      c = mix(c, cloudLit * lit * 0.8 + cloudShade * 0.4, k * 0.5);
    }
  }
  // distant rain shafts: grey columns hanging below the cloud base near the horizon
  if (d.y < 0.3 && d.y > -0.05) {
    // rain falls under the storms of the cloud field: where it is stormy ~900 blocks out in this direction
    float far = stormAt(camPos.xz + normalize(dq.xz + 1e-4) * 900.0);
    float a = atan(dq.z, dq.x);
    // the shafts drift round slowly and fade in and out (a smooth noise along the azimuth: no re-rolled pattern, no pop)
    float col = smoothstep(0.45, 0.6, vn(vec2(a * 9.0 + time * 0.004, time * 0.01))) * smoothstep(0.3, 0.05, d.y) * smoothstep(-0.05, 0.03, d.y) * smoothstep(0.45, 0.8, far);
    float streak = 0.8 + 0.2 * vn(vec2(a * 400.0, d.y * 60.0 + time * 0.8));
    c = mix(c, horizon * 0.55, col * 0.6 * streak);
  }
  // rainbow after rain: 42 degrees round the point opposite the sun, pixel-stepped spectrum
  if (rainbow > 0.01 && d.y > -0.02) {
    float ang = degrees(acos(clamp(dot(dq, -sunDir), -1.0, 1.0)));
    float x = (ang - 40.0) / 3.2;
    if (x > 0.0 && x < 1.0) {
      float q = floor(x * 7.0) / 6.0;
      vec3 rb = clamp(abs(fract(q * 0.85 + vec3(0.0, 0.66, 0.33)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
      c += rb * rainbow * 0.35 * smoothstep(-0.02, 0.15, d.y);
    }
  }
  // night: milky band (a great circle tilted across the sky, grainy pixel dust), auroras, shooting stars
  if (night > 0.01) {
    // the Milky Way on clear moonless nights: rotates with the celestial sky (skyRot) so its dust band stays locked to the stars
    vec3 dg = skyRot * d, dgq = floor(dg * 160.0) / 160.0;
    vec3 gN = normalize(vec3(0.35, 0.5, 0.79)), gB = normalize(cross(gN, vec3(0.0, 1.0, 0.0)));
    float gz = dot(dg, gN), band = exp(-pow(gz / 0.16, 2.0)), core = exp(-pow(gz / 0.07, 2.0)) * smoothstep(-0.3, 0.7, dot(dg, gB));
    float dust = vn(dgq.xz * 38.0 + dgq.y * 21.0) * 0.6 + hsh(floor(dgq.xz * 300.0)) * 0.4;
    float lane = 1.0 - 0.7 * smoothstep(0.52, 0.72, vn(dgq.xz * 7.0 + dgq.y * 4.0 + 3.1)) * band;
    c += (vec3(0.5, 0.55, 0.8) * band + vec3(0.9, 0.75, 0.6) * core * 0.8) * lane * dust * night * (0.06 + 0.2 * milky) * smoothstep(0.0, 0.25, d.y);
    if (aurora > 0.01 && d.y > 0.08) {
      // Leif 2026-11-29: "the northern lights are shifting too rapidly and flickering and animating non-smoothly". Slow,
      // flowing curtains: every term is continuous in time and ~8x slower than before (the rays were a fresh random value
      // per column, re-rolled 0.6x a second: the flicker); soft vertical rays ripple along the curtain, its lower hem
      // folds slowly, and the whole display breathes over tens of seconds. Green low, violet up top.
      float a = atan(dq.z, dq.x), at = time;
      float wave = sin(a * 4.0 + at * 0.03 + sin(a * 9.0 - at * 0.045) * 0.75);
      float hem = 0.1 + 0.05 * sin(a * 3.0 + at * 0.02) + 0.025 * sin(a * 7.0 - at * 0.033);   // the curtain's lower edge
      float curtain = smoothstep(0.3, 1.0, wave) * smoothstep(hem, hem + 0.1, d.y) * smoothstep(0.75, 0.32, d.y);
      float rays = 0.6 + 0.4 * vn(vec2(a * 36.0 + sin(at * 0.05 + a * 2.0) * 1.5, d.y * 1.5 + at * 0.04));   // smooth noise: streaks along the angle, slow drift
      float breathe = 0.78 + 0.22 * sin(at * 0.07 + 0.6) * sin(at * 0.031 + 2.0);
      vec3 ac = mix(vec3(0.15, 1.2, 0.55), vec3(0.75, 0.3, 1.0), smoothstep(hem + 0.12, 0.58, d.y));
      c += ac * curtain * rays * breathe * aurora * night * 0.35;
    }
    // Meteors render per-frame on SKY_DOME_F's rotating pixel-art grid (zero 3-frame bake stutter; cuts skyRT re-bakes)
  }
  // realms: the Ember Realm smoulders below and ash drifts; the Void has slow nebula veils
  if (realm > 0.5 && realm < 1.5) {
    float n = vn(dq.xz / max(abs(dq.y) + 0.2, 0.2) * 3.0 + vec2(time * 0.03, time * 0.01));
    c += vec3(0.5, 0.12, 0.03) * smoothstep(0.35, -0.2, d.y) * (0.6 + 0.6 * n);
    c += vec3(0.9, 0.3, 0.08) * step(0.996, hsh(floor(dq.xz * 220.0 + vec2(0.0, time * 1.5)))) * 0.6;
  } else if (realm > 1.5) {
    float n = vn(dq.xz * 4.0 + dq.y * 3.0 + time * 0.01) * 0.6 + vn(dq.xz * 9.0 - time * 0.02) * 0.4;
    c += mix(vec3(0.25, 0.05, 0.4), vec3(0.05, 0.25, 0.45), vn(dq.zx * 2.0)) * smoothstep(0.5, 0.85, n) * 0.35;
  }
  gl_FragColor = vec4(c, 1.0);   // radiance into the sky texture
}`;
// The dome: one texture read of the baked sky (Sky.renderClouds bakes it every 3 frames into a 1024 x 512
// equirect target at radiance) plus the sun's halo and disc per pixel. The full sky above costs a fixed 131k
// pixels a bake instead of every screen pixel every frame (the dome is drawn first, so it shaded the whole
// screen: 13.8 ms on Leif's M1 at v0.29).
// Performance / Classic sky: a plain gradient with the sun's glow and disc, per pixel, no bake, no extras
// Curated folklore constellations on the rotating SKY_N = 224 celestial cube grid (Gemini 4 Neon, Idea #5):
// Each star is welded permanently to an integer (fc, ix, iy) cell strictly inside the face-edge safe zone ([-108, 108])
// so recognizable dark-fantasy asterisms rotate in 100% lockstep unison with the sky pixel filter and never split on seams.
export const SKY_N = 224;
export const CONSTELLATIONS = [
  { name: 'The Fallen Crown', face: 0, stars: [
    [-18, 22, 1, [1.08, 0.94, 0.72]], [-10, 16, 0, [1.0, 0.98, 0.95]], [-2, 24, 1, [0.82, 0.90, 1.12]],
    [6, 16, 0, [1.0, 0.98, 0.95]], [14, 22, 1, [1.08, 0.94, 0.72]], [-2, 12, 0, [1.10, 0.72, 0.56]],
  ] },
  { name: 'The Broken Bell', face: 2, stars: [
    [12, 38, 1, [1.10, 0.90, 0.60]], [6, 30, 0, [0.96, 0.98, 1.04]], [18, 30, 0, [0.96, 0.98, 1.04]],
    [2, 20, 1, [0.80, 0.88, 1.12]], [22, 20, 0, [1.0, 0.96, 0.92]], [12, 16, 1, [1.12, 0.64, 0.48]],
  ] },
  { name: 'The Hound', face: 3, stars: [
    [-26, 28, 1, [0.78, 0.88, 1.12]], [-18, 24, 0, [1.0, 1.0, 1.0]], [-8, 26, 0, [1.0, 0.98, 0.94]],
    [0, 34, 1, [1.08, 0.90, 0.64]], [-14, 16, 0, [0.92, 0.96, 1.06]],
  ] },
  { name: 'The Lantern Bearer', face: 4, stars: [
    [-12, 42, 1, [1.12, 0.88, 0.54]], [-12, 32, 0, [1.0, 0.98, 0.94]], [-12, 20, 0, [0.96, 0.98, 1.04]],
    [-4, 34, 0, [1.0, 0.98, 0.95]], [4, 38, 1, [1.12, 0.92, 0.62]], [4, 28, 0, [0.80, 0.88, 1.12]],
  ] },
  { name: 'The Pale Stag', face: 5, stars: [
    [16, 44, 1, [0.80, 0.90, 1.14]], [8, 38, 0, [0.96, 0.98, 1.04]], [24, 38, 0, [0.96, 0.98, 1.04]],
    [16, 30, 1, [1.04, 0.98, 0.90]], [10, 20, 0, [1.0, 1.0, 1.0]], [22, 20, 0, [1.0, 1.0, 1.0]],
  ] },
  { name: 'The Weeping Spire', face: 0, stars: [
    [34, -22, 1, [0.76, 0.88, 1.14]], [34, -32, 0, [1.0, 0.98, 0.96]], [34, -42, 0, [0.94, 0.96, 1.06]],
    [26, -34, 0, [1.08, 0.90, 0.64]], [42, -34, 0, [1.08, 0.90, 0.64]],
  ] },
];
export const CONSTELLATION_GLSL = (() => {
  const byFace = new Map();
  for (const c of CONSTELLATIONS) {
    if (!byFace.has(c.face)) byFace.set(c.face, []);
    byFace.get(c.face).push(...c.stars);
  }
  const branches = [...byFace.entries()].map(([f, list]) => {
    const checks = list.map(([x, y, big, col]) =>
      `if (ic == ivec2(${x}, ${y})) { col = vec3(${col[0]}, ${col[1]}, ${col[2]}); big = ${big ? 'true' : 'false'}; return true; }`
    ).join('\n    ');
    return `  if (fc == ${f}) {\n    ${checks}\n  }`;
  }).join('\n');
  return `bool loreStar(int fc, ivec2 ic, out vec3 col, out bool big){\n${branches}\n  return false;\n}`;
})();

// Rare-night star tint and density cohesion (Idea #8): bit-for-bit [1,1,1,1] on ordinary nights.
export function computeStarMood(mood, moodK) {
  if (!mood?.tint || !(moodK > 0.005)) return [1, 1, 1, 1];
  const k = Math.min(1, moodK), t = mood.tint, b = mood.bright ?? 1;
  let target = [1, 1, 1, 1];
  if (t[0] > t[2] * 1.3) target = [1.08, 0.86, 0.82, 0.72];       // red moon: ember cast, muted faint stars
  else if (t[1] > t[0] * 1.15) target = [0.88, 1.06, 0.96, 0.95]; // green fire: pale jade-silver starlight
  else if (b >= 1.3) target = [0.94, 0.98, 1.12, 1.22];           // silver night: crisp luminous silver-blue
  return target.map((v) => 1 + (v - 1) * k);
}

// Adaptive skyRT bake cadence (Idea #9): cuts steady-state M1 tile-memory writes in half with zero visual drift.
export function shouldBakeSky(prevSig, curSig, framesSince, forced = false) {
  if (forced || !prevSig) return true;
  if (curSig.dim !== prevSig.dim) return true;
  if (curSig.flash > 0.01) return true;
  if (Math.abs(curSig.sunY - prevSig.sunY) > 0.0025) return true;
  if (Math.abs(curSig.rain - prevSig.rain) > 0.005 || Math.abs(curSig.storm - prevSig.storm) > 0.005) return true;
  if (Math.abs(curSig.haze - prevSig.haze) > 0.008 || Math.abs(curSig.moodK - prevSig.moodK) > 0.01) return true;
  if (Math.abs(curSig.aurora - prevSig.aurora) > 0.01 || Math.abs(curSig.rainbow - prevSig.rainbow) > 0.01) return true;
  if (Math.hypot(curSig.camX - prevSig.camX, curSig.camZ - prevSig.camZ) > 24) return true;
  const maxCadence = (curSig.aurora > 0.05 || curSig.rainbow > 0.05) ? 3 : 6;
  return framesSince >= maxCadence;
}

const SKY_BAKE_V = `varying vec2 vUv; varying vec3 vDir; void main(){ vUv = position.xy * 0.5 + 0.5; vDir = vec3(0.0, 1.0, 0.0); gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SKY_DOME_F = `
uniform sampler2D skyTex, volTex; uniform vec3 sunDir, sunCol, meteorA, meteorB; uniform float volOn, deckOn, starFade, time, moonK, night, meteorP; uniform vec2 volRes, volTexel; uniform vec4 starMood;
uniform mat4 projectionMatrix; uniform mat3 skyRot;
varying vec3 vDir;
${TONE_GLSL}
// procedural pixel art (Leif 2026-11-29 + 2026-12-04: "the pixel filter and the sky shoudl rotate with eachtoehr"):
// the equi-angular cube-map pixel grid (SKY_N = 224 cells per 90-degree face, matching SKY_PX 220 at default FOV and
// invariant to sprint/spyglass FOV changes) rotates WITH the celestial sky (skyRot). Every star, curated folklore
// constellation, and meteor cell lives permanently on this rotating grid in 100% locked unison.
const float SKY_N = ${SKY_N}.0;
float bay4(ivec2 q){ q &= 3; int i = q.x + q.y * 4;
  return (float(i == 0 ? 0 : i == 1 ? 8 : i == 2 ? 2 : i == 3 ? 10 : i == 4 ? 12 : i == 5 ? 4 : i == 6 ? 14 : i == 7 ? 6 : i == 8 ? 3 : i == 9 ? 11 : i == 10 ? 1 : i == 11 ? 9 : i == 12 ? 15 : i == 13 ? 7 : i == 14 ? 13 : 5) + 0.5) / 16.0; }
float sh1(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
${CONSTELLATION_GLSL}
void main(){
  vec3 d = normalize(vDir);
  // Rotate ray into celestial sky space so the pixel-art cube grid rotates in unison with the sky itself
  vec3 dr = skyRot * d;
  vec3 a3 = abs(dr); int fc; vec2 fu;
  if (a3.y >= a3.x && a3.y >= a3.z) { fc = dr.y > 0.0 ? 0 : 1; fu = dr.xz / a3.y; }
  else if (a3.x >= a3.z) { fc = dr.x > 0.0 ? 2 : 3; fu = dr.zy / a3.x; }
  else { fc = dr.z > 0.0 ? 4 : 5; fu = dr.xy / a3.z; }
  float cq = 1.5707963 / SKY_N;
  vec2 gf = atan(fu) / cq;
  // Idea #4: clamp ic strictly to [-SKY_N/2, SKY_N/2 - 1] so cube-face edges never overflow or double-hash
  vec2 ic = clamp(floor(gf), vec2(-SKY_N * 0.5), vec2(SKY_N * 0.5 - 1.0));
  vec2 fuv = fract(gf), uc = tan((ic + 0.5) * cq);
  vec3 drc = normalize(fc == 0 ? vec3(uc.x, 1.0, uc.y) : fc == 1 ? vec3(uc.x, -1.0, uc.y) : fc == 2 ? vec3(1.0, uc.y, uc.x) : fc == 3 ? vec3(-1.0, uc.y, uc.x) : fc == 4 ? vec3(uc.x, uc.y, 1.0) : vec3(uc.x, uc.y, -1.0));
  // Rotate quantized cell centre back to world space (skyRot is orthogonal, so drc * skyRot == R * drc)
  vec3 dc = normalize(drc * skyRot);
  float ec = asin(clamp(dc.y, -1.0, 1.0)), ac = atan(dc.z, dc.x);
  ivec2 cell = ivec2(ic) + ivec2(fc * 7, fc * 3);
  float th = bay4(cell);
  vec2 uv = vec2(ac / 6.2832 + 0.5, ec / 3.1416 + 0.5);
  vec3 c = texture2D(skyTex, uv).rgb;
  // round 15 (Leif 2026-12-01 001636 "we need a better fallback instead of showing the sky"): below the horizon the dome is
  // only ever seen through a column not in yet (he looked down through one and saw the night sky's stars under the ground)
  // or past the LOD range, so there it is the ground's stand-in: the horizon haze of that azimuth, no sun glow, darkening
  // with depth (earth, not sky). Clouds still composite (flying above the deck looks down on it)
  float below = smoothstep(0.0, -0.06, dc.y);
  if (below > 0.0) { vec3 hz = texture2D(skyTex, vec2(uv.x, 0.5)).rgb; c = mix(c, hz * mix(1.0, 0.4, clamp(-dc.y * 3.0, 0.0, 1.0)), below); }
  float s = max(dot(dc, sunDir), 0.0) * (1.0 - below);
  c += sunCol * (pow(s, 64.0) * 0.8 + pow(s, 600.0) * 4.0);
  float skyL = dot(c, vec3(0.299, 0.587, 0.114));
  // light bands: quarter stops, dithered (the gradient steps like a painted sky)
  { float L = log2(max(skyL, 1e-6)); c *= exp2(floor(L * 4.0 + th) * 0.25 - L); }
  // crisp pixel-art stars + curated folklore constellations locked permanently to the rotating celestial pixel grid
  if (starFade > 0.005 && dc.y > -0.02) {
    ivec2 ici = ivec2(ic);
    vec3 lCol = vec3(1.0); bool lBig = false;
    bool isLore = loreStar(fc, ici, lCol, lBig);
    // Idea #4: edge-cell seam guard prevents procedural stars from splitting/double-drawing on the 12 cube edges
    bool seamSafe = all(lessThan(abs(ic + 0.5), vec2(SKY_N * 0.5 - 1.5)));
    bool drawStar = isLore;
    bool big = lBig;
    vec3 sc = lCol;
    float b = 1.02, tw = 1.0;
    if (!isLore && seamSafe) {
      vec2 sid = ic + vec2(float(fc) * 257.0, float(fc) * 131.0);
      float h0 = sh1(sid);
      float gz = dot(drc, normalize(vec3(0.35, 0.5, 0.79)));
      float mw = exp(-pow(gz / 0.19, 2.0));
      float clus = smoothstep(0.84, 0.99, sh1(floor(ic / 9.0) + vec2(float(fc) * 41.0, 17.0)));
      float prob = (0.0095 + 0.022 * mw + 0.028 * clus) * starMood.a;
      if (h0 < prob) {
        float h1 = sh1(sid + 19.7), h2 = sh1(sid + 53.3), h3 = sh1(sid + 89.1);
        drawStar = true;
        big = h1 > 0.93;
        b = 0.34 + pow(h2, 3.6) * 0.86;
        sc = h3 < 0.12 ? vec3(0.72, 0.84, 1.1) : h3 < 0.19 ? vec3(1.1, 0.88, 0.55) : h3 < 0.22 ? vec3(1.1, 0.55, 0.45) : vec3(1.0);
        tw = big ? 1.0 : 1.0 + 0.06 * sin(time * (0.8 + 1.2 * h3) + h3 * 6.2832);
      }
    }
    if (drawStar) {
      float pxStep = max(length(dFdx(gf)), length(dFdy(gf)));
      bool hit = big ? (all(greaterThanEqual(fuv, vec2(0.04))) && all(lessThanEqual(fuv, vec2(0.96))))
                     : (length(fuv - 0.5) <= min(0.49, max(0.35, pxStep * 0.74)));
      if (hit) {
        // Idea #7: gentle lunar glare & bright cirrus/aurora dimming (hero/lore stars resist stronger than faint dust)
        float sm = max(dot(dc, -sunDir), 0.0);
        float glare = (1.0 - (isLore ? 0.42 : 0.68) * pow(sm, 10.0) * moonK) / (1.0 + skyL * (isLore ? 0.55 : 1.35));
        // Idea #8: rare-night star cohesion (bit-for-bit neutral 1.0 on ordinary nights)
        vec3 stCol = sc * starMood.rgb * (b * tw);
        float hz = smoothstep(-0.02, 0.04, dc.y);
        c = mix(c, stCol * stCol * 4.6, clamp(starFade * hz * glare, 0.0, 1.0));
      }
    }
  }
  // Idea #6: shooting stars rendered per-frame directly on the quantized rotating sky cells (lockstep unison, zero bake stutter)
  if (meteorP >= 0.0 && night > 0.01 && dc.y > 0.0) {
    vec3 hd = normalize(mix(meteorA, meteorB, meteorP)), tl = normalize(mix(meteorA, meteorB, max(0.0, meteorP - 0.18)));
    vec3 ab = hd - tl; float u = clamp(dot(dc - tl, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    float dist = length(dc - (tl + ab * u));
    c += vec3(1.4, 1.3, 1.1) * step(dist, 0.0045) * u * u * night * 2.2;
  }
  if (volOn > 0.5 && deckOn < 0.5) {   // when deckOn > 0.5, DECK_F owns the whole cloud layer so there is never a horizon seam or double-draw
    vec4 cl = projectionMatrix * vec4(mat3(viewMatrix) * dc, 0.0);   // the cell centre's screen point in the cloud target
    vec2 cu = cl.w > 1e-4 ? clamp(cl.xy / cl.w * 0.5 + 0.5, volTexel * 0.5, 1.0 - volTexel * 0.5) : gl_FragCoord.xy * volRes;
    vec4 v = texture2D(volTex, cu);
    float a = clamp(floor(v.a * 6.0 + th) / 6.0, 0.0, 1.0);          // cover in six steps: crisp, dithered edges
    vec3 vc = v.a > 1e-3 ? v.rgb / v.a : vec3(0.0);                   // the cloud's own colour (premultiplied in the target)
    { float L = log2(max(dot(vc, vec3(0.299, 0.587, 0.114)), 1e-6)); vc *= exp2(floor(L * 3.0 + fract(th + 0.5)) / 3.0 - L); }   // third-stop light bands
    c = c * (1.0 - a) + vc * a; }
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;

// THE CLOUD DECK FROM ABOVE (Leif 2026-11-29 ~22:00: "I can't be above the clouds; they don't render when I fly above
// them"). The volumetric layer (VOL_F) already marches down into the slab from above, but it only reached the screen
// through the sky dome, which every mountain, chunk and far tile covers. With the camera at or above the cloud base this
// pass lays the same cloud target over the world after the opaque pass: depth-tested at the deck's mid height (a peak
// rising through the deck covers it, the ground under it is covered), read once per 4 x 4 big pixel with the dome's
// six cover steps and third-stop light bands (the same pixel-art character), and inside the slab the march starts at the
// eye, so flying through a cloud is mist. The dome then leaves out the clouds below its horizon (no double layer).
const DECK_V = `varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`;
const DECK_F = `
#ifndef BP
#define BP 4
#endif
uniform sampler2D volTex; uniform highp sampler2D farDep; uniform vec2 volRes, volTexel, farPadOff; uniform vec4 farDepInfo; uniform mat4 cloudMat, deckVP; uniform vec3 camPos, camFwd; uniform float cy;
varying vec2 vNdc;
${TONE_GLSL}
float dk4(ivec2 q){ q &= 3; int i = q.x + q.y * 4;
  return (float(i == 0 ? 0 : i == 1 ? 8 : i == 2 ? 2 : i == 3 ? 10 : i == 4 ? 12 : i == 5 ? 4 : i == 6 ? 14 : i == 7 ? 6 : i == 8 ? 3 : i == 9 ? 11 : i == 10 ? 1 : i == 11 ? 9 : i == 12 ? 15 : i == 13 ? 7 : i == 14 ? 13 : 5) + 0.5) / 16.0; }
void main(){
  vec4 pp = cloudMat * vec4(vNdc, 1.0, 1.0); vec3 d = normalize(pp.xyz / pp.w - camPos);
  float mid = cy + 90.0, t;
  if (camPos.y > mid) {
    t = d.y < -0.001 ? (mid - camPos.y) / d.y : 2500.0;
  } else if (camPos.y >= cy) {
    t = d.y < -0.002 ? max(60.0, (cy - camPos.y) / d.y) : d.y > 0.002 ? max(120.0, (mid - camPos.y) / d.y) : 350.0;
  } else {
    if (d.y <= 0.001) discard;
    t = (cy - camPos.y) / d.y;
  }
  ivec2 big = ivec2(gl_FragCoord.xy) / BP;   // BP: the big pixel in buffer pixels (src/pxgrid.js; 4 at full resolution)
  vec2 cu = clamp((vec2(big * BP) + 0.5 * float(BP)) * volRes, volTexel * 0.5, 1.0 - volTexel * 0.5);
  vec4 v = texture2D(volTex, cu);
  float th = dk4(big), a = clamp(floor(v.a * 6.0 + th) / 6.0, 0.0, 1.0);
  if (a < 0.01) discard;
  if (farDepInfo.z > 0.5) {   // occlude clouds behind distant mountain peaks from farRT depth
    ivec2 fsz = textureSize(farDep, 0);
    ivec2 fp = clamp(ivec2(floor(gl_FragCoord.xy * farDepInfo.w + farPadOff)), ivec2(0), fsz - 1);
    float fd = texelFetch(farDep, fp, 0).r;
    if (fd < 0.99999) {
      float zn = fd * 2.0 - 1.0;
      float zFar = 2.0 * farDepInfo.x * farDepInfo.y / (farDepInfo.y + farDepInfo.x - zn * (farDepInfo.y - farDepInfo.x));
      float farDist = zFar / max(dot(d, camFwd), 0.05);
      a *= smoothstep(t - 120.0, t + 60.0, farDist);
      if (a < 0.01) discard;
    }
  }
  vec3 vc = v.a > 1e-3 ? v.rgb / v.a : vec3(0.0);
  { float L = log2(max(dot(vc, vec3(0.299, 0.587, 0.114)), 1e-6)); vc *= exp2(floor(L * 3.0 + fract(th + 0.5)) / 3.0 - L); }
  vec4 cp = deckVP * vec4(camPos + d * min(t, 12000.0), 1.0);
  gl_FragDepth = clamp(cp.z / cp.w * 0.5 + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(ewOut(vc) * a, a);                              // premultiplied; the mask alpha is kept (blend)
}`;

// Sky and light moods. Colours are display values (see post.js: one raw pipeline). fog = horizon always.
// Overworld light: dayLight is calibrated so a top face in full noon sun gets exactly 1.0 (texture = icon):
// dayLight * (1 + 0.04 bounce) + ambient = 1.0 per channel. Night is cool moonlight, dark but readable;
// ambient is what a sealed cave gets without a torch (nearly black, as it should be).
const MOODS = {
  0: { dayTop: [0.22, 0.44, 0.93], dayHor: [0.6, 0.75, 0.96], nightTop: [0.02, 0.014, 0.068], nightHor: [0.075, 0.05, 0.18], sunset: [1.0, 0.56, 0.28],   // art director 2026-11-29: deeper sky, blue (not grey-white) aerial haze, golden dusk, violet night; night builder (art reference 04 / 05): violet-blue night top, glowing violet mist at the horizon
    dayLight: [0.928, 0.923, 0.904], nightLight: [0.78, 0.86, 1.05], ambient: [0.035, 0.04, 0.06] },
  // Ember Realm: a warm dark haze, light from below (lava) and a dim red ambient, never neon red
  1: { fixed: true, top: [0.13, 0.045, 0.03], hor: [0.34, 0.13, 0.07], skyLight: [0, 0, 0], ambient: [0.34, 0.22, 0.17] },
  // Void: cold purple
  2: { fixed: true, top: [0.022, 0.014, 0.05], hor: [0.1, 0.07, 0.17], skyLight: [0.6, 0.56, 0.84], ambient: [0.1, 0.09, 0.15], stars: 1 },
};

// Rare-night atmospheric wash (dark fantasy, systems/rarenights.js): when a special night is active (red moon,
// green fire, silver night), ease its palette into the nocturnal moonlight key, fog, horizon and moonlit clouds
// while preserving luminance and leaving daytime and ordinary nights bit-for-bit untouched. Pure helper (tested).
export function applyMoodWash(out, u, mood, moodK, night) {
  if (!mood?.tint || !(moodK > 0.005) || !(night > 0.05)) return false;
  const k = Math.min(1, moodK) * Math.min(1, (night - 0.05) / 0.45);
  const t = mood.tint, avg = Math.max(0.05, (t[0] + t[1] + t[2]) / 3);
  const nr = Math.min(2.2, Math.max(0.2, t[0] / avg)), ng = Math.min(2.2, Math.max(0.2, t[1] / avg)), nb = Math.min(2.2, Math.max(0.2, t[2] / avg));
  const wash = (c, s) => {
    if (!c) return;
    const lum = Math.max(0, c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722);
    c.r = Math.max(0, c.r + (lum * nr - c.r) * s);
    c.g = Math.max(0, c.g + (lum * ng - c.g) * s);
    c.b = Math.max(0, c.b + (lum * nb - c.b) * s);
  };
  wash(out.keyRad, 0.58 * k);
  if (out.keyRad) out.keyRad.multiplyScalar(1 + (Math.min(1.6, Math.max(0.7, mood.bright ?? 1)) - 1) * 0.35 * k);
  wash(out.fog, 0.32 * k);
  wash(u?.horizon?.value, 0.32 * k);
  wash(u?.cloudLit?.value, 0.45 * k);
  wash(out.skyLight, 0.25 * k);
  return true;
}

// The moon (Leif 2026-11-29: "make a huge-looking dark fantasy moon"; later the same day: "the moon must shine bright" and
// "the moon must be smaller, and make it not look exactly like our moon: it should be a fantasy moon"). Size and placement
// are constants the scene / vista builders may tune: size = the disc's width at MOON.dist (37 at 300 = ~7 degrees high in
// the sky), horizonScale = how much bigger it looks rising / setting (the moon illusion, ~9.5 degrees), offset = a nudge
// added to its direction (opposite the sun) before normalising, halo = the corona quad's width, bright = the lit disc's radiance (over the glow threshold at night exposure: the disc blooms, the AgX
// shoulder keeps its seas readable).
export const MOON = { size: 37, dist: 300, halo: 230, horizonScale: 1.35, offset: [0, 0, 0], bright: 0.95 };   // 2.7 and 1.5 washed the disc to a cream blob under the night exposure + bloom + halation (seas gone); the corona carries the glow
// The disc (Leif 2026-11-29: "keep the colours simple like the real moon, just dark spots and bigger dark spots ... just
// don't make it look like our moon"; ~21:35: "the moon has too many pixels; it needs to be lower resolution and look more
// like pixel art, like maybe 16x16"): a true 16 x 16 pixel-art sprite (moonSprite below: a pixel circle, four real-moon
// greys, our own seas and craters, a darker rim), read with nearest sampling so every sprite pixel is one hard square.
// The phase is lit per sprite pixel from the sphere normal at its centre (weather.moon 0 full .. 4 new): the terminator
// steps by whole pixels and the half moon is exactly 8 columns. The dark side in faint earthshine. Neutral high in the sky,
// a little amber low (blood-red over cursed ground). Clouds in front veil it per sprite pixel (volTex read at the pixel's
// centre on screen) and scatter its light (the soft halo behind it brightens).
export const MOON_PX = 16;
export function moonSprite() {
  const N = MOON_PX, A = new Uint8Array(N * N);   // 0 outside, 1 highland, 2 light grey, 3 sea grey, 4 dark grey
  const span = [[5, 10], [3, 12], [2, 13], [1, 14], [1, 14], [0, 15], [0, 15], [0, 15], [0, 15], [0, 15], [0, 15], [1, 14], [1, 14], [2, 13], [3, 12], [5, 10]];
  for (let y = 0; y < N; y++) for (let x = span[y][0]; x <= span[y][1]; x++) A[y * N + x] = 1;
  const at = (x, y) => x >= 0 && y >= 0 && x < N && y < N ? A[y * N + x] : 0, set = (x, y, v) => { if (at(x, y)) A[y * N + x] = Math.max(A[y * N + x], v); };
  // seas (row 0 is the top): a big one low right, one high left, a small one high right, a strip low left
  const sea = (cx, cy, rx, ry, deep) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2; if (d < 1) set(x, y, deep && d < 0.3 ? 4 : 3); } };
  sea(10.5, 10.5, 3.2, 2.4, true); sea(5, 5, 2.6, 2.0, true); sea(11.5, 4, 1.5, 1.2, false); sea(3.5, 11, 1.4, 1.8, false);
  for (const [x, y] of [[8, 8], [13, 7], [6, 13], [9, 2], [2, 8], [12, 13]]) set(x, y, 4);   // craters: one dark pixel each
  for (const [x, y] of [[7, 3], [3, 3], [14, 9], [9, 14]]) set(x, y, 2);                     // pale ray spots
  const rim = new Uint8Array(N * N);   // a darker rim: highland pixels on the edge of the disc go one grey down
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (A[y * N + x] === 1 && (!at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1))) rim[y * N + x] = 1;
  const grey = [0, 236, 196, 150, 112], D = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, v = A[i] ? grey[rim[i] ? 2 : A[i]] : 0, o = ((N - 1 - y) * N + x) * 4; D[o] = D[o + 1] = D[o + 2] = v; D[o + 3] = A[i] ? 255 : 0; }   // texture row 0 = the bottom (uv.y up)
  const t = new THREE.DataTexture(D, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
const MOON_V = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99995; }`;
const MOON_F = `
uniform float phase, moonK, volOn, time, bright; uniform vec3 tint; uniform sampler2D volTex, moonMap; uniform vec2 volRes; varying vec2 vUv;
${TONE_GLSL}
void main(){
  vec2 cell = floor(vUv * ${MOON_PX}.0), cu = (cell + 0.5) / ${MOON_PX}.0;
  vec4 m = texture2D(moonMap, cu); if (m.a < 0.5) discard;
  vec2 p = cu * 2.0 - 1.0; float z = sqrt(max(0.0, 1.0 - dot(p, p))); vec3 n = vec3(p, z);
  float ph = phase * 0.7853982; vec3 L = vec3(-sin(ph), 0.0, cos(ph));
  float lit = step(0.0, dot(n, L));                                    // a crisp terminator, whole sprite pixels
  vec3 col = tint * m.r * (lit * bright + 0.03) * moonK;
  // the cloud veil at this sprite pixel's centre on screen (one value per sprite pixel, never per screen pixel)
  vec2 du = dFdx(vUv), dv = dFdy(vUv); float det = du.x * dv.y - du.y * dv.x; vec2 d = cu - vUv;
  vec2 off = abs(det) > 1e-12 ? vec2(d.x * dv.y - d.y * dv.x, du.x * d.y - du.y * d.x) / det : vec2(0.0);
  float cl = volOn > 0.5 ? texture2D(volTex, clamp((gl_FragCoord.xy + off) * volRes, vec2(0.001), vec2(0.999))).a : 0.0;
  gl_FragColor = vec4(ewOut(col), 1.0 - smoothstep(0.25, 0.9, cl) * 0.88);   // a hard pixel edge; thin veils let the disc shine through, thick cloud hides it
}`;
// the corona: a soft cold glow round the disc (blooms), a faint 22-degree ring, the aureole of thin cloud in front
// (cloud alpha 0.15 .. 0.8 brightens and widens it: moonlight scattering through the veil)
const HALO_F = `
uniform float moonK, volOn, ringK, phase, hr; uniform vec3 tint; uniform sampler2D volTex; uniform vec2 volRes; varying vec2 vUv;
${TONE_GLSL}
void main(){
  vec2 d = vUv * 2.0 - 1.0; float r = length(d); if (r > 1.0) discard;
  float cl = volOn > 0.5 ? texture2D(volTex, gl_FragCoord.xy * volRes).a : 0.0, veil = smoothstep(0.1, 0.5, cl) * (1.0 - smoothstep(0.7, 1.0, cl));
  float rd = r * hr;                                                  // in disc radii (halo quad / disc)
  float glow = 0.55 * exp(-(rd - 1.0) * 2.4) * step(1.0, rd) + 0.1 * exp(-rd * 0.6) + veil * 0.5 * exp(-rd * 0.8);
  float ring = (ringK + veil * 0.6) * 0.05 * exp(-pow((rd / 4.4 - 0.86) * 22.0, 2.0));
  vec3 col = tint * (glow + ring) * moonK * (1.0 - smoothstep(0.75, 1.0, r)) * (1.0 - cl * 0.55);
  gl_FragColor = vec4(ewOut(col), clamp(dot(col, vec3(0.3, 0.5, 0.2)) * 2.0, 0.0, 1.0));
}`;

const lerpc = (A, B, t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
export class Sky {
  constructor(scene) {
    this.u = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunCol: { value: new THREE.Color(1, 0.9, 0.7) }, stars: { value: 0 }, starFade: { value: 0 }, starMood: { value: new THREE.Vector4(1, 1, 1, 1) }, skyRot: { value: new THREE.Matrix3() }, time: { value: 0 },
      camPos: { value: new THREE.Vector3() }, cloudLit: { value: new THREE.Color(1, 1, 1) }, cloudShade: { value: new THREE.Color(0.5, 0.55, 0.65) },
      cloudOn: { value: 1 }, rain: { value: 0 },
      cloudSteps: { value: 0 },   // unused since the box clouds (perf.js / mobile.js still write it)
      cmask: { value: null }, cdrift: { value: 0 }, ccover: { value: 0.62 },
      wmapA: { value: null }, wmapB: { value: null }, wphase: { value: 0 }, wspan: { value: 3072 }, cwind: { value: new THREE.Vector2(0.8, 0.6) },   // the weather field (makeWeather)
      volPrev: { value: null }, prevVP: { value: new THREE.Matrix4() }, volReproj: { value: 0 }, volSteps: { value: 24 },   // cloud reprojection
      cy: { value: 330 },
      windOff: { value: new THREE.Vector2() }, stormBias: { value: 0 }, cphase: { value: 0 },
      volTex: { value: null }, volOn: { value: 0 }, deckOn: { value: 0 }, deckVP: { value: new THREE.Matrix4() }, volRes: { value: new THREE.Vector2(1, 1) }, volTexel: { value: new THREE.Vector2(1, 1) }, cloudMat: { value: new THREE.Matrix4() }, frame: { value: 0 },
      farDep: { value: null }, farDepInfo: { value: new THREE.Vector4(2, 32768, 0, 1) }, farPadOff: { value: new THREE.Vector2(0, 0) }, camFwd: { value: new THREE.Vector3(0, 0, -1) },
      noise3: { value: null }, litDir: { value: new THREE.Vector3(0, 1, 0) }, boltPos: { value: new THREE.Vector3(0, 0, 0) },   // the cloud noise (makeNoise3), the light that shapes the clouds (sun by day, moon by night), the last bolt
      moonK: { value: 0 }, haze: { value: 0.3 },   // the moon's light by phase x night (sky halo, moonlit clouds); aerosol load (humid biomes, rain)
      exposure: { value: 0.42 }, toneInline: { value: 0 },
      alto: { value: 0 }, golden: { value: 0 }, blueHour: { value: 0 }, milky: { value: 0 }, night: { value: 0 }, aurora: { value: 0 }, rainbow: { value: 0 }, realm: { value: 0 }, cirrus: { value: 0.6 }, flash: { value: 0 },
      meteorA: { value: new THREE.Vector3(1, 0.5, 0) }, meteorB: { value: new THREE.Vector3(0, 0.4, 1) }, meteorP: { value: -1 } };   // main.js points these at world.uniforms' objects
    this.cloudScale = 0;   // unused since the box clouds (no render target any more)
    this.u2 = this.u;   // the second box-cloud layer's uniform set is gone (one look); main.js still points u2.exposure at the shared object
    this._sunDir = new THREE.Vector3(); this._moonDir = new THREE.Vector3();
    // morning/evening light (warm, gold not orange) and the clouds at those hours
    this._dusk = new THREE.Color(0.9, 0.87, 0.97); /* the sky's fill at the edges of the day stays cool (art director: warm gold key, cooler fill, never radioactive orange) */ this._duskLit = new THREE.Color(1.0, 0.56, 0.3); this._duskShade = new THREE.Color(0.5, 0.32, 0.42);   // clouds at the edges of the day: deep gold / rose tops, violet shade
    this.weather = { rain: 0, thunder: 0, flash: 0, moon: 0 };
    // baked sky texture (radiance) and the pass that draws it
    this.skyRT = new THREE.WebGLRenderTarget(1024, 512, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
    this.u.skyTex = { value: this.skyRT.texture };
    { const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      const bm = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SKY_BAKE_V, fragmentShader: 'varying vec2 vUv;\n' + SKY_F, defines: { BAKE: '' }, depthTest: false, depthWrite: false });
      this.bakeQuad = new THREE.Mesh(tri, bm); this.bakeQuad.frustumCulled = false;
      this.bakeScene = new THREE.Scene(); this.bakeScene.name = 'skybake'; this.bakeScene.add(this.bakeQuad); this.bakeCam = new THREE.Camera(); this.bakeN = 0; }
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 16), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SKY_V, fragmentShader: SKY_DOME_F, side: THREE.BackSide, depthWrite: false }));
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    scene.add(this.dome);
    { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      this.deck = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: DECK_V, fragmentShader: DECK_F, defines: { BP: PXG.BP }, transparent: true, depthWrite: false, depthTest: true,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
      this.deck.frustumCulled = false; this.deck.renderOrder = -5; this.deck.visible = false; this.deck.name = 'clouddeck'; scene.add(this.deck); }
    // sun, moon, glow and stars draw in the OPAQUE pass right after the dome (renderOrder -9), before the far
    // terrain (-8) and the world, alpha-blended but writing no depth: every mountain, LOD hill, block and cloud
    // then covers them. (As transparent objects they drew after everything and showed through far terrain,
    // whose depth is cleared before the near world.) CustomBlending = alpha blend without the transparent flag.
    // Keep destination alpha untouched (blendSrcAlpha: Zero, blendDstAlpha: One) so sub-pixel stars, sun, sunGlow and
    // veiled moon never drop the sky dome's 1.0 alpha below 0.996 and falsely trigger post.js pxArt() big-pixel snapping.
    const SKYOBJ = { depthWrite: false, transparent: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
    const sq = (col, size) => new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color: col, fog: false, ...SKYOBJ }));
    this.sun = sq(0xfff2b0, 40);
    this.sunGlow = sq(0xffc070, 110); this.sunGlow.material.opacity = 0.25;
    this.sun.material.color.multiplyScalar(24); this.sunGlow.material.color.multiplyScalar(3);   // HDR: the disc blooms
    const gc = document.createElement('canvas'); gc.width = gc.height = 64;
    const gg = gc.getContext('2d'), grad = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = grad; gg.fillRect(0, 0, 64, 64);
    this.sunGlow.material.map = new THREE.CanvasTexture(gc);
    // the moon (MOON, MOON_F / HALO_F): a 16 x 16 pixel-art disc (moonSprite) with phases and a soft corona, both hidden / veiled by clouds
    this.moonU = { moonMap: { value: moonSprite() }, phase: { value: 0 }, moonK: { value: 1 }, ringK: { value: 0 }, tint: { value: new THREE.Color(0.82, 0.9, 1.12) }, time: this.u.time, bright: { value: MOON.bright }, hr: { value: MOON.halo / MOON.size },
      volTex: this.u.volTex, volRes: this.u.volRes, volOn: this.u.volOn, exposure: this.u.exposure, toneInline: this.u.toneInline };
    this.moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: this.moonU, vertexShader: MOON_V, fragmentShader: MOON_F, fog: false, ...SKYOBJ }));
    this.moonGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: this.moonU, vertexShader: MOON_V, fragmentShader: HALO_F, fog: false, depthWrite: false, transparent: false, blending: THREE.AdditiveBlending }));
    this.moon.frustumCulled = this.moonGlow.frustumCulled = false; this.moonGlow.renderOrder = -9; this.moon.renderOrder = -8.5;
    scene.add(this.moon, this.moonGlow);
    { // pixel sun: a round 16 px disc with a stepped rim (nearest filtered)
      const pc = document.createElement('canvas'); pc.width = pc.height = 16; const pg = pc.getContext('2d');
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const r = Math.hypot(x - 7.5, y - 7.5); if (r < 7.6) { const k = r < 5 ? 255 : r < 6.6 ? 215 : 160; pg.fillStyle = `rgba(255,255,255,${k / 255})`; pg.fillRect(x, y, 1, 1); } }
      const pt = new THREE.CanvasTexture(pc); pt.magFilter = pt.minFilter = THREE.NearestFilter; pt.generateMipmaps = false;
      this.sun.material.map = pt;
    }
    // the clouds hide what is behind them: sun, moon and their glows fade by the cloud layer's alpha at their pixel (they draw
    // after the dome, which composites the clouds, so they showed through every cloud before)
    const behindClouds = (mat) => { mat.onBeforeCompile = (sh) => { sh.uniforms.volTex = this.u.volTex; sh.uniforms.volRes = this.u.volRes; sh.uniforms.volOn = this.u.volOn;
      sh.fragmentShader = 'uniform sampler2D volTex; uniform vec2 volRes; uniform float volOn;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (volOn > 0.5) gl_FragColor.a *= 1.0 - texture2D(volTex, gl_FragCoord.xy * volRes).a;'); }; };
    for (const m of [this.sun, this.sunGlow]) { m.renderOrder = -9; behindClouds(m.material); scene.add(m); }
    this._meteor = { t: 0, next: 20 }; this._rainPeak = 0; this._rainbowT = 0;
    this.buildClouds(scene);
    this.buildBolt(scene);
    this.out = { fog: new THREE.Color(), skyLight: new THREE.Color(), ambient: new THREE.Color(), daylight: 1, keyDir: new THREE.Vector3(0, 1, 0), keyRad: new THREE.Color(), grade: null };
    // stars: fixed points on a sphere, square pixels, no twinkle; the field turns slowly with the time of night
    // dense pixel star field: a scatter, 14 constellation-like clusters, more stars along the milky band, a few
    // coloured ones (blue-white, gold, red)
    const N = 4200, sp = new Float32Array(N * 3), sc = new Float32Array(N * 3), ss = new Float32Array(N);
    let seed = 1234567; const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) ^ Math.imul(seed + 0x6d2b79f5, 3266489917)) >>> 0) / 4294967296;
    const unit = () => { const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u); return [r * Math.cos(th), u, r * Math.sin(th)]; };
    const centres = Array.from({ length: 14 }, unit), bandN = [0.35, 0.5, 0.79], bl = Math.hypot(...bandN);
    for (let i = 0; i < N; i++) {
      let v = unit(); const kind = rnd();
      if (kind < 0.22) { const c = centres[(rnd() * centres.length) | 0], s2 = 0.06 + rnd() * 0.05; v = [c[0] + (rnd() - 0.5) * s2, c[1] + (rnd() - 0.5) * s2, c[2] + (rnd() - 0.5) * s2]; }
      else if (kind < 0.5) { const dd = (v[0] * bandN[0] + v[1] * bandN[1] + v[2] * bandN[2]) / bl; v = v.map((x, k) => x - bandN[k] / bl * dd * (0.85 + rnd() * 0.1)); }
      const l = Math.hypot(...v) || 1; v = v.map(x => x / l);
      sp.set([v[0] * 350, v[1] * 350, v[2] * 350], i * 3);
      const b = 0.3 + rnd() ** 4 * 0.9, tint = rnd();
      sc.set(tint < 0.1 ? [b * 0.72, b * 0.84, b * 1.1] : tint < 0.17 ? [b * 1.1, b * 0.88, b * 0.55] : tint < 0.2 ? [b * 1.1, b * 0.55, b * 0.45] : [b, b, b], i * 3);
      ss[i] = rnd() < 0.05 ? 3 : rnd() < 0.25 ? 2 : 1;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3)); sg.setAttribute('px', new THREE.BufferAttribute(ss, 1));
    this.starU = { res: { value: new THREE.Vector2(1, 1) }, fade: this.u.starFade, ratio: { value: 1 }, time: this.u.time, exposure: this.u.exposure, toneInline: this.u.toneInline, volTex: this.u.volTex, volRes: this.u.volRes, volOn: this.u.volOn };
    this.stars = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: this.starU, vertexColors: true, ...SKYOBJ,
      // Stars are now rendered directly inside SKY_DOME_F on the rotating celestial cube-map pixel grid so they rotate
      // in 100% locked unison with the sky pixel filter; this mesh is kept (hidden) for uniform/rotation compatibility.
      vertexShader: `attribute float px; uniform float ratio, time; uniform vec2 res; varying vec3 vC; varying float vHy, vS; varying vec2 vAt;
        void main(){ float ph = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453); float tw = px < 1.5 ? 1.0 + 0.06 * sin(time * (0.8 + 1.2 * ph) + ph * 6.2832) : 1.0; vC = color * tw;
          vS = px > 2.5 ? max(2.0, floor(1.5 * ratio + 0.5)) : max(1.0, floor(0.7 * ratio + 0.5)); gl_PointSize = vS + 2.0;
          vec3 d = normalize(mat3(modelMatrix) * position); vHy = d.y; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 0.0); gl_Position.z = gl_Position.w * 0.9999;
          vAt = (gl_Position.xy / gl_Position.w * 0.5 + 0.5) * res; }`,
      fragmentShader: `uniform float fade, volOn; uniform sampler2D volTex; uniform vec2 volRes; varying vec3 vC; varying float vHy, vS; varying vec2 vAt; ${TONE_GLSL} void main(){ if (vHy < -0.02) discard; vec2 cv = clamp(vec2(0.5 * (vS + 1.0)) - abs(gl_FragCoord.xy - vAt), 0.0, 1.0); float cover = cv.x * cv.y; if (cover <= 0.0) discard; float hz = smoothstep(-0.02, 0.04, vHy); float cl = volOn > 0.5 ? texture2D(volTex, gl_FragCoord.xy * volRes).a : 0.0; gl_FragColor = vec4(ewOut(vC * vC * 4.6), fade * hz * (1.0 - cl) * cover); }`,
    }));
    this.stars.renderOrder = -9; this.stars.frustumCulled = false; this.stars.visible = false; scene.add(this.stars);
    this._skyRot4 = new THREE.Matrix4();
    const vp = new THREE.Vector4();
    this.stars.onBeforeRender = (r) => { r.getCurrentViewport(vp); this.starU.res.value.set(vp.z, vp.w); };   // the target's size in pixels
  }

  // The weather maps (CLOUD_FIELD weatherAt): 256 x 256 RGBA texels, 12 blocks each, tiling over 3 km.
  //   R coverage: 3-octave simplex fbm (structures of ~400-900 blocks), rank-equalised so 'cover' is a sky fraction
  //   G cumulus clusters: inverted worley (cells ~300 blocks, jittered) x a medium fbm: clumps of puffs with gaps and streets
  //   B type / height: slow fbm (0 flat stratocumulus .. 1 tall cumulus), a hint of wind-aligned streets
  //   A cirrus: fbm stretched 4:1 along the wind, thresholded in the sky shader
  // Two maps blend by wphase over WBLEND seconds; when the blend completes the next map is built row by row
  // (one row a frame), so clouds grow and dissolve where they stand and the CPU never hitches.
  makeWeatherRows(d, seed, y0, y1) {
    const N = 256, n = this._wnoise ||= {}, S = n[seed] ||= new Simplex(seed);
    const cs = 24, cells = N / cs, hp = (cx, cy, k) => { const v = Math.sin(((cx % cells + cells) % cells) * 127.1 + ((cy % cells + cells) % cells) * 311.7 + k * 74.7 + seed) * 43758.5453; return v - Math.floor(v); };
    const fb = (x, y, o, sc) => { let v = 0, a = 1, f = 1 / sc, w = 0; for (let k = 0; k < o; k++) { v += a * S.n2(x * f, y * f); w += a; a *= 0.5; f *= 2; } return v / w; };
    // tileable: four shifted samples blended (as the old mask did)
    const tile = (fn, x, y) => { const u = x / N, w = y / N; return (fn(x, y) * (1 - u) + fn(x - N, y) * u) * (1 - w) + (fn(x, y - N) * (1 - u) + fn(x - N, y - N) * u) * w; };
    for (let y = y0; y < y1; y++) for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      const cov = tile((a, b) => fb(a, b, 3, 48), x, y) * 0.5 + 0.5;
      // worley F1 on a jittered grid (tiles since the cell count divides N)
      let f1 = 9; const cx = Math.floor(x / cs), cy = Math.floor(y / cs);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const px = (cx + i + hp(cx + i, cy + j, 1)) * cs, py = (cy + j + hp(cx + i, cy + j, 2)) * cs; const dd = Math.hypot(x + 0.5 - px, y + 0.5 - py) / cs; if (dd < f1) f1 = dd; }
      const clump = Math.max(0, 1 - f1 * 1.25) * (0.55 + 0.45 * (tile((a, b) => fb(a, b, 2, 14), x, y) * 0.5 + 0.5));
      const type = tile((a, b) => fb(a, b, 2, 90), x, y) * 0.5 + 0.5, street = 0.5 + 0.5 * Math.sin((x * 0.8 + y * 0.6) * 0.42 + tile((a, b) => fb(a, b, 2, 30), x, y) * 3);
      const cir = tile((a, b) => fb(a * 0.25 + b * 0.1, b * 0.9, 3, 22), x, y) * 0.5 + 0.5;
      d[o] = Math.round(Math.min(1, Math.max(0, cov)) * 255); d[o + 1] = Math.round(Math.min(1, clump * (0.8 + 0.2 * street)) * 255);
      d[o + 2] = Math.round(Math.min(1, Math.max(0, type)) * 255); d[o + 3] = Math.round(Math.min(1, Math.max(0, cir)) * 255);
    }
  }
  buildClouds(scene) {
    const N = 256, mk = () => { const t = new THREE.DataTexture(new Uint8Array(N * N * 4), N, N, THREE.RGBAFormat, THREE.UnsignedByteType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; return t; };
    this.wmaps = [mk(), mk()]; this.wseed = 4242; this.wphase = 0; this.wtime = 0;
    // the cloud shape noise: baked once on the GPU on the first frame (bakeNoise, NOISE_F); makeNoise3 is the CPU twin
    this.noiseRT = new THREE.WebGL3DRenderTarget(32, 32, 32, { depthBuffer: false });
    { const t = this.noiseRT.texture; t.type = THREE.UnsignedByteType; t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.generateMipmaps = false; }
    this.u.noise3.value = this.noiseRT.texture;
    // the weather map is baked on the GPU (bakeWeather, WX_F) into one target that both map slots point at (wphase 0): the
    // field evolves in place every 4th frame. cpuWeather = true (no renderer, tests) takes the CPU rows path instead
    // (makeWeatherRows / tickWeather: map A at boot ~0.3 s on the M1, map B a row every 3rd frame, blended over 240 s).
    this.wxRT = new THREE.WebGLRenderTarget(N, N, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false });
    this.u.wmapA.value = this.u.wmapB.value = this.wxRT.texture; this.u.wphase.value = 0;
    { const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      this.wxU = { wtime: { value: 0 } };
      this.wxQuad = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: this.wxU, vertexShader: SKY_BAKE_V, fragmentShader: WX_F, depthTest: false, depthWrite: false })); this.wxQuad.frustumCulled = false;
      this.wxScene = new THREE.Scene(); this.wxScene.name = 'skywx'; this.wxScene.add(this.wxQuad); this.wxN = 0; }
  }
  // the CPU weather path (cpuWeather): map A now, map B row by row (tickWeather)
  startCpuWeather() {
    const N = 256; this.cpuWeather = true;
    this.makeWeatherRows(this.wmaps[0].image.data, this.wseed, 0, N); this.equalise(this.wmaps[0].image.data); this.wmaps[0].needsUpdate = true;
    this.u.wmapA.value = this.wmaps[0]; this.u.wmapB.value = this.wmaps[1]; this.wphase = 0;
    this.wgen = { seed: this.wseed + 1, row: 0 };   // rank-equalised when its last row lands (tickWeather)
  }
  // the cloud shape noise, once (first frame): 32 layers of 32 x 32 texels of NOISE_F into the 3D target (VOL_F noise3)
  bakeNoise(renderer) {
    if (this._noiseBaked || !this.noiseRT) return; this._noiseBaked = true;
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const nu = { slice: { value: 0 } };
    const q = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: nu, vertexShader: SKY_BAKE_V, fragmentShader: NOISE_F, depthTest: false, depthWrite: false })); q.frustumCulled = false;
    const sc = new THREE.Scene(); sc.add(q);
    const prev = renderer.getRenderTarget();
    for (let z = 0; z < 32; z++) { nu.slice.value = z; renderer.setRenderTarget(this.noiseRT, z); renderer.render(sc, this.bakeCam); }
    renderer.setRenderTarget(prev);
    q.material.dispose(); tri.dispose();
  }
  // GPU weather bake: every 4th frame, 256 x 256 texels of WX_F; wtime advances in update (tickWeather), x wspeed for time-lapses
  bakeWeather(renderer) {
    this.bakeNoise(renderer);
    if (this.cpuWeather || !this.wxRT) return;
    if ((this.wxN = (this.wxN + 1) & 3) !== 1 && this._wxInit) return;
    this.wxU.wtime.value = this.wtime; this._wxInit = true;
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(this.wxRT); renderer.render(this.wxScene, this.bakeCam); renderer.setRenderTarget(prev);
  }
  // The cloud shape noise's CPU twin (VOL_F noise3; the game bakes it on the GPU, bakeNoise): a 32^3 tileable RGBA
  // Data3DTexture, R value fbm (3 octaves from 4 cells), G inverted worley (8 cells: the billows), B a finer fbm (from 8
  // cells), A fine inverted worley (16 cells: cauliflower). Repeat-wrapped, trilinear. ~15 ms.
  makeNoise3() {
    const N = 32, d = new Uint8Array(N * N * N * 4);
    const h = (x, y, z, k) => { const v = Math.sin((((x % N) + N) % N) * 127.1 + (((y % N) + N) % N) * 311.7 + (((z % N) + N) % N) * 74.7 + k * 19.19) * 43758.5453; return v - Math.floor(v); };
    const sm = (t) => t * t * (3 - 2 * t);
    const val = (x, y, z, f, k) => {   // value noise on an f-cell lattice over the tile (tiles since f divides N)
      const s = N / f, gx = x / s, gy = y / s, gz = z / s, ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz), fx = sm(gx - ix), fy = sm(gy - iy), fz = sm(gz - iz);
      const L = (a, b, c) => h(a * s, b * s, c * s, k + f);
      const l = (a, b, t) => a + (b - a) * t;
      return l(l(l(L(ix, iy, iz), L(ix + 1, iy, iz), fx), l(L(ix, iy + 1, iz), L(ix + 1, iy + 1, iz), fx), fy), l(l(L(ix, iy, iz + 1), L(ix + 1, iy, iz + 1), fx), l(L(ix, iy + 1, iz + 1), L(ix + 1, iy + 1, iz + 1), fx), fy), fz);
    };
    const worley = (x, y, z, cells, k) => {   // inverted F1 on a jittered grid
      const s = N / cells, cx = Math.floor(x / s), cy = Math.floor(y / s), cz = Math.floor(z / s); let f1 = 9;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const ax = cx + dx, ay = cy + dy, az = cz + dz, px = (ax + h(ax * s, ay * s, az * s, k)) * s, py = (ay + h(ax * s, ay * s, az * s, k + 1)) * s, pz = (az + h(ax * s, ay * s, az * s, k + 2)) * s;
        const dd = Math.hypot(x - px, y - py, z - pz) / s; if (dd < f1) f1 = dd;
      }
      return Math.max(0, 1 - f1);
    };
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const px = x, py = y, o = ((z * N + y) * N + x) * 4;
      const r = val(px, py, z, 4, 1) * 0.55 + val(px, py, z, 8, 2) * 0.3 + val(px, py, z, 16, 3) * 0.15;
      const b = val(px, py, z, 8, 4) * 0.55 + val(px, py, z, 16, 5) * 0.3 + val(px, py, z, 32, 6) * 0.15;
      d[o] = Math.round(r * 255); d[o + 1] = Math.round(worley(px + 0.5, py + 0.5, z + 0.5, 8, 7) * 255);
      d[o + 2] = Math.round(b * 255); d[o + 3] = Math.round(worley(px + 0.5, py + 0.5, z + 0.5, 16, 11) * 255);
    }
    const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
    return t;
  }
  equalise(d) {
    const N2 = d.length / 4, hist = new Uint32Array(257); for (let i = 0; i < N2; i++) hist[d[i * 4] + 1]++;
    for (let k = 1; k <= 256; k++) hist[k] += hist[k - 1];
    for (let i = 0; i < N2; i++) d[i * 4] = Math.min(255, Math.round(hist[d[i * 4]] / N2 * 255));
  }
  // weather evolution: the blend A -> B advances over WBLEND seconds; done, B becomes A and a new B is built a row a frame
  tickWeather(dt) {
    const WBLEND = 240; dt *= this.wspeed || 1;   // wspeed: time-lapse factor (debshot sequences)
    this.wtime += dt;                                // the GPU bake's evolution axis (bakeWeather)
    if (!this.cpuWeather) return;
    if (this.wgen) {
      if (((this._wtick = (this._wtick || 0) + 1) % 3) !== 0) return;   // one row every 3rd frame (~1 ms each): a map in ~13 s, no stutter
      const N = 256, t = this.wmaps[1], y0 = this.wgen.row, y1 = Math.min(N, y0 + 1);
      this.makeWeatherRows(t.image.data, this.wgen.seed, y0, y1); this.wgen.row = y1;
      if (y1 >= N) { this.equalise(t.image.data); t.needsUpdate = true; this.wgen = null; this.wphase = 0; }
      return;   // the old A stays fully shown while B is being drawn (wphase 0)
    }
    this.wphase = Math.min(1, this.wphase + dt / WBLEND); this.u.wphase.value = this.wphase;
    if (this.wphase >= 1) {   // swap: B is the picture now; draw the next map into the old A buffer
      this.wmaps.reverse(); this.u.wmapA.value = this.wmaps[0]; this.u.wmapB.value = this.wmaps[1]; this.u.wphase.value = 0; this.wphase = 0;
      this.wgen = { seed: (this.wseed += 1), row: 0 };
    }
  }
  // the volumetric clouds into the low-res target (ping-pong for the temporal reprojection), every frame on desktop,
  // every other frame on phones; cloudQ (settings / perf.js) picks the step count and the resolution
  renderVolume(renderer, cam) {
    const u = this.u, on = this.cloudStyle !== 'off' && u.cloudOn.value > 0.5 && cam;
    u.volOn.value = on ? 1 : 0;
    if (!on) { u.deckOn.value = 0; if (this.deck) this.deck.visible = false; return; }
    if (!this.volRT) {
      const mk = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      this.volRT = [mk(), mk()]; this.volI = 0;
      const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      this.volQuad = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VOL_V, fragmentShader: VOL_F, depthTest: false, depthWrite: false }));
      this.volQuad.frustumCulled = false; this.volScene = new THREE.Scene(); this.volScene.name = 'clouds'; this.volScene.add(this.volQuad); this._db = new THREE.Vector2(); this._prevVP = new THREE.Matrix4();
      // both history targets exist on the GPU before the first frame samples one (an unallocated target bound as a sampler raises GL errors)
      { const prevT = renderer.getRenderTarget(); for (const r of this.volRT) { r.setSize(4, 4); renderer.setRenderTarget(r); renderer.clear(); } renderer.setRenderTarget(prevT); }
    }
    const mobile = !!this.game?.mobile, q = this.cloudQ ?? 2;
    if (mobile && ((this._volN = (this._volN || 0) + 1) & 1)) return;
    const db = renderer.getDrawingBufferSize(this._db), k = mobile ? 1 / 6 : q >= 2 ? 1 / 3 : q === 1 ? 0.25 : 0.2;   // a third of the screen on high: the billows' detail survives
    const kk = Math.min(1, k / PXG.K);   // the same cloud resolution on screen on the half-resolution grid (src/pxgrid.js): the sky look stays
    const w = Math.max(1, Math.round(db.x * kk)), h = Math.max(1, Math.round(db.y * kk));
    const cur = this.volRT[this.volI], prev = this.volRT[this.volI ^ 1];
    // a quality / window change resizes only the target drawn now; the history keeps its old size (it is read by
    // normalised uv) so the picture never restarts from one noisy frame (a flicker on every adaptive-quality step before)
    if (cur.width !== w || cur.height !== h) cur.setSize(w, h);
    u.volRes.value.set(1 / db.x, 1 / db.y); u.volTexel.value.set(1 / w, 1 / h); u.frame.value = (u.frame.value + 1) % 64;
    u.volSteps.value = mobile ? 14 : q >= 2 ? 32 : q === 1 ? 22 : 16;   // the loop's cap is 40 (VOL_F)
    cam.updateMatrixWorld(); u.cloudMat.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    u.volPrev.value = prev.texture; u.prevVP.value.copy(this._prevVP); u.volReproj.value = this._vpInit ? 1 : 0;
    const prevT = renderer.getRenderTarget(); renderer.setRenderTarget(cur); renderer.render(this.volScene, this.bakeCam); renderer.setRenderTarget(prevT);
    u.volTex.value = cur.texture; this.volI ^= 1;
    // the deck over the world from the cloud base up (DECK_F)
    const deck = cam.position.y > u.cy.value - 10; u.deckOn.value = deck ? 1 : 0; if (this.deck) this.deck.visible = deck;
    if (deck) { u.deckVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.camFwd.value.set(0, 0, -1).applyQuaternion(cam.quaternion); }
    this._prevVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this._vpInit = true;
  }
  // (main.js calls this before the frame) adaptive skyRT bake cadence (Idea #9): cuts steady-state M1 tile writes in half
  renderClouds(renderer, cam) {
    if (!this.dome.visible || !renderer) return;
    this.bakeWeather(renderer);
    this.renderVolume(renderer, cam);
    const u = this.u;
    const sig = { dim: u.realm.value, sunY: u.sunDir.value.y, rain: u.rain.value, storm: u.stormBias.value, haze: u.haze.value,
      moodK: this._moodK || 0, aurora: u.aurora.value, rainbow: u.rainbow.value, flash: u.flash.value, camX: u.camPos.value.x, camZ: u.camPos.value.z };
    const forced = !this._skyBaked || this.bakeN <= 0 && !this._skySig;
    this._skyFrames = (this._skyFrames || 0) + 1;
    if (!shouldBakeSky(this._skySig, sig, this._skyFrames, forced)) { this.skyBakeSkipped = (this.skyBakeSkipped || 0) + 1; return; }
    this._skySig = sig; this._skyFrames = 0; this.bakeN = 2;
    this.skyBakeCount = (this.skyBakeCount || 0) + 1;
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(this.skyRT); renderer.render(this.bakeScene, this.bakeCam); renderer.setRenderTarget(prev);
    this._skyBaked = true;
  }

  // time: 0..24000 (0 = sunrise), returns lighting for the world shader
  update(time, dim, cam, dawnRestored) {
    const M = MOODS[dim];
    this.dome.position.copy(cam.position);
    const out = this.out;
    this.u.time.value = performance.now() / 1000;
    const show = dim === 0;
    this.tickBolt(Math.min(0.1, this._lastT ? this.u.time.value - this._lastT : 0.016));
    this.sun.visible = this.moon.visible = this.sunGlow.visible = show;
    this.u.camPos.value.copy(cam.position);
    this.u.cloudOn.value = show && this.cloudsEnabled !== false ? 1 : 0;
    const air = this.biomeAir(cam, dim);
    this.u.realm.value = dim; this.u.time.value = performance.now() / 1000;
    if (M.fixed) {
      this.u.golden.value = this.u.blueHour.value = this.u.aurora.value = this.u.rainbow.value = 0; this.u.night.value = dim === 2 ? 1 : 0; this.u.meteorP.value = -1; this.moonGlow.visible = false;
      this.u.rain.value = 0;
      // realm biomes (Emberwood, Ash Vale, Basalt Scar ...; Void Heart ...) tint the haze around you
      const hor = air ? lerpc(M.hor, air.fog, 0.6) : M.hor, top = air ? lerpc(M.top, air.sky || air.fog.map(v => v * 0.35), 0.5) : M.top;
      this.u.top.value.setRGB(...top); this.u.horizon.value.setRGB(...hor);
      this.u.sunCol.value.setRGB(0, 0, 0); this.u.stars.value = M.stars || 0;
      out.fog.setRGB(...hor); out.skyLight.setRGB(...M.skyLight); out.ambient.setRGB(...M.ambient);
      out.daylight = dim === 2 ? 1 : 0;
      if (this.starU) { this.starU.fade.value = dim === 2 ? 0.9 : 0; this.stars.position.copy(cam.position); }
      this.u.skyRot.value.identity();
      out.keyRad.setRGB(0, 0, 0); out.keyDir.set(0, 1, 0);
      this.toRadiance(out, dim, 0, 0);
      return out;
    }
    const a = (time / 24000) * Math.PI * 2;
    const sunDir = this._sunDir.set(Math.cos(a), Math.sin(a), 0.25).normalize();
    this.u.sunDir.value.copy(sunDir);
    const day = THREE.MathUtils.smoothstep(sunDir.y, -0.18, 0.25);
    const dusk = Math.max(0, 1 - Math.abs(sunDir.y) * 4) * (sunDir.y > -0.3 ? 1 : 0);
    const lerp = (A, Bc, t) => [A[0] + (Bc[0] - A[0]) * t, A[1] + (Bc[1] - A[1]) * t, A[2] + (Bc[2] - A[2]) * t];
    // the biome around you shifts the day sky the classic way (warmer biomes paler, colder ones bluer), muted
    // to the calm palette; the horizon/fog follows the biome fog
    const dayTop = air?.sky ? lerp(M.dayTop, [air.sky[0] * 0.82, air.sky[1] * 0.88, air.sky[2] * 0.93], 0.6) : M.dayTop;
    const dayHor = air?.fog ? lerp(M.dayHor, [air.fog[0] * 0.95, air.fog[1] * 0.97, air.fog[2] * 0.95], 0.5) : M.dayHor;
    let top = lerp(M.nightTop, dayTop, day), hor = lerp(M.nightHor, dayHor, day);
    hor = lerp(hor, M.sunset, dusk * 0.65);
    if (!dawnRestored) { top = lerp(top, [top[0] * 0.9 + 0.05, top[1] * 0.85, top[2] * 0.8], 0.25); }
    { // biome sky character, eased: desert hazy warm, taiga / snow cold and clear, swamp humid green-grey, jungle humid
      const nm = this._air?.name || '', T = /desert|badlands|savanna|mesa/.test(nm) ? [[1.06, 1.0, 0.86], [1.08, 1.0, 0.86]] : /swamp|mangrove/.test(nm) ? [[0.9, 0.97, 0.86], [0.95, 1.0, 0.88]]
        : /jungle|rainforest|bamboo/.test(nm) ? [[0.95, 1.0, 0.95], [0.98, 1.02, 0.96]] : /snow|frozen|ice|frost|taiga|tundra|fir|peaks/.test(nm) ? [[0.9, 0.98, 1.08], [0.94, 0.99, 1.06]] : [[1, 1, 1], [1, 1, 1]];
      const e = this._skyT || (this._skyT = [[1, 1, 1], [1, 1, 1]]);
      for (let a = 0; a < 2; a++) for (let i = 0; i < 3; i++) e[a][i] += (T[a][i] - e[a][i]) * 0.02;
      top = top.map((v, i) => v * e[0][i]); hor = hor.map((v, i) => v * (1 + (e[1][i] - 1) * day));
    }
    this.u.top.value.setRGB(...top); this.u.horizon.value.setRGB(...hor);
    this.u.sunCol.value.setRGB(1.0, 0.75 + day * 0.2, 0.45 + day * 0.4).multiplyScalar(Math.max(0, sunDir.y + 0.2));
    this.u.stars.value = 0;
    this.starU.fade.value = Math.max(0, 1 - day * 1.6) * (dim === 0 ? 1 : 0);
    this.starU.ratio.value = Math.max(1, Math.round(window.devicePixelRatio || 1) * 0.5 + 0.5);
    this.stars.position.copy(cam.position);
    this.stars.rotation.set(0.35, 0, a);                                          // turns with the night, tilted pole
    this._skyRot4.makeRotationFromEuler(this.stars.rotation);
    this.u.skyRot.value.setFromMatrix4(this._skyRot4).transpose();                // world -> celestial space so SKY_DOME_F's pixel grid rotates with the sky
    out.fog.setRGB(...hor);
    out.daylight = 0.25 + day * 0.75;                                            // night floor: moonlight you can read by
    out.skyLight.setRGB(...lerp(M.nightLight, M.dayLight, day)).lerp(this._dusk, dusk * 0.7);
    out.ambient.setRGB(...M.ambient);
    const place = (m, dir, dist) => { m.position.copy(cam.position).addScaledVector(dir, dist); m.lookAt(cam.position); };
    place(this.sun, sunDir, 300); place(this.sunGlow, sunDir, 310); this.placeMoon(sunDir, cam);
    this.sunGlow.material.opacity = 0.18 + dusk * 0.3;
    this.skyDrama(sunDir, day, cam);
    {   // the weather field: fronts and wind (liveWeather), the slow A -> B evolution, the deck sinking under a storm
      const u = this.u;
      // the sky's cover wanders over the hours (clear ~0.72 .. ~50 % cloud at 0.5) and closes as rain builds (stormBias,
      // eased over ~a minute in liveWeather): clear -> building -> overcast -> rain -> clearing, with the fronts on top
      u.ccover.value = 0.6 + 0.08 * Math.sin(u.time.value * 0.0011 + 1.3) + 0.06 * Math.sin(u.time.value * 0.00041 + 4.2) - 0.22 * Math.min(1, u.stormBias.value * 1.6);   // two slow periods (~95 and ~255 min): fair, broken, near-clear and grey spells do not repeat on a clock
      this.liveWeather(cam);
      this.tickWeather(this._dt ?? 0.016);
      u.cy.value += ((330 - Math.min(1, this.frontAt(cam.position.x, cam.position.z)) * 45) - u.cy.value) * 0.01;   // the deck sinks under a storm
      if (this.game?.wind) u.cwind.value.set(this.game.wind.dir[0], this.game.wind.dir[1]);
    }
    // clouds take the light of the hour: white at noon, gold and rose at the edges of the day, slate at night
    // (lit cloud tops stay at or under 1.0 so they never trip the glow; the silver lining near the sun may)
    // the sun's light on the deck through its air mass (Kasten-Young, the sky shader's Rayleigh + a little aerosol), seen
    // from cloud height (a few degrees lower than the ground still sees it): white at noon, gold, orange, red at the
    // horizon, then nothing. The moon's light rises from nothing only once the sun's is gone (litDir switches sides at
    // -0.06 where both are 0: no jump)
    const ys = sunDir.y + 0.035, am = ys > 0 ? 1 / (ys + 0.15 * Math.pow(93.885 - Math.asin(Math.min(1, ys)) * 57.2958, -1.253)) : 40;
    const sunT = [0.045, 0.085, 0.19].map((tau) => Math.exp(-tau * (Math.min(am, 40) - 1)) * THREE.MathUtils.smoothstep(ys, -0.02, 0.04));
    const moonlit = (0.25 + 0.75 * this.moonLight()) * THREE.MathUtils.smoothstep(-sunDir.y, 0.06, 0.22), nightLit = [0.095 * moonlit, 0.115 * moonlit, 0.2 * moonlit];   // night builder: under the brighter full-moon exposure (1.5) the old 0.15 / 0.17 / 0.26 made a moonlit sky of cirrus look like day   // moonlit clouds: bright under a full moon, near-black at new moon
    const sunLit = [0.96 * sunT[0], 0.955 * sunT[1], 0.94 * sunT[2]];
    this.u.cloudLit.value.setRGB(sunLit[0] + nightLit[0], sunLit[1] + nightLit[1], sunLit[2] + nightLit[2]);
    const nm = 0.25 + 0.75 * this.moonLight();
    this.u.cloudShade.value.setRGB(...lerp([0.05 * nm, 0.06 * nm, 0.1 * nm], [0.6, 0.64, 0.74], day)).lerp(this._duskShade, dusk * 0.6);
    // the light that shapes the clouds (phase lobe, light taps, silver lining): the sun while it is up, the moon by night
    this.u.litDir.value.copy(sunDir.y > -0.06 ? sunDir : this._moonDir.copy(sunDir).negate());
    this.shadeWeather(out);
    // key light: the sun by day (warm, gold at the edges of the day), the moon by night (cool, faint)
    this.nightLight(cam);   // every frame (eased), so the night's light is current the moment the sun goes
    const sunUp = THREE.MathUtils.smoothstep(sunDir.y, -0.04, 0.18), moonUp = THREE.MathUtils.smoothstep(-sunDir.y, -0.04, 0.18);
    const rainDim = 1 - Math.min(0.85, this.weather.rain * 0.85);
    if (sunUp > 0.001) { out.keyDir.copy(sunDir); out.keyRad.setRGB(...linc(lerp([1.0, 0.93, 0.82], [1.0, 0.82, 0.6], dusk))).multiplyScalar(SUNK * sunUp * rainDim); }
    else {   // moonlight (nightLight): phase x elevation x the cloud between you and the moon; silver, from the moon's direction
      const nl = this._nl, classic = this.nightDark() === 'classic';
      out.keyDir.copy(this._moonDir); out.keyRad.setRGB(0.6, 0.76, 1.0).multiplyScalar(classic ? 0.11 * moonUp * rainDim : 0.42 * nl.moon * rainDim); }   // night builder (Leif: "the moon must shine bright"): a full moon in a clear sky is a crisp silver key you can explore by, ~2.5-3 stops over its shade
    this.toRadiance(out, dim, day, dusk);
    return out;
  }
  // display-authored moods -> linear radiance for the HDR shaders (dome, clouds, fog, ambient)
  toRadiance(out, dim, day, dusk) {
    const u = this.u, L = (c, k) => { c.setRGB(...linc([c.r, c.g, c.b])).multiplyScalar(k); };
    const hor = [u.horizon.value.r, u.horizon.value.g, u.horizon.value.b];
    const K = dim === 0 ? SKYK : 0.45;   // realm haze is dim: their light comes from below, not from the sky
    L(u.top.value, K); L(u.horizon.value, K); L(u.sunCol.value, K); L(out.fog, K);
    L(u.cloudLit.value, SKYK * 1.05); L(u.cloudShade.value, SKYK * 0.9);
    // sky ambient: the hour's sky light (daylight baked in) plus a share of the horizon colour, so shade is
    // blue by day; realms: their own ambient carries the light
    const dl = out.daylight, sl = linc([out.skyLight.r, out.skyLight.g, out.skyLight.b]), hl = linc(hor);
    // night darkness (Options; Leif: "pitch dark at night except lights, scarier"): the visual sky light fades to
    // ~0 on a moonless night (full moon: a faint cold blue), fog and sky go dark instead of grey; gameplay light
    // levels (mob spawning) are untouched, this is shading only
    const nd = this.nightDark(), night = dim === 0 ? Math.max(0, Math.min(1, 1 - day)) : 0;
    // night sky light, physically driven (Leif: "pitch dark on moonless nights with clouds"): starlight + airglow as a tiny
    // floor and the moon's light scattered by the sky, both blocked by the cloud overhead (nightLight); 'dark' lifts it a little
    const nl = this._nl || { moon: this.moonLight(), sky: 1 }, phys = 0.012 * nl.sky + 0.2 * nl.moon * (0.35 + 0.65 * nl.sky);   // contrast pass: the moon's fill 0.3 -> 0.2, its key 0.32 -> 0.42 (lit tops silver, shade dark)   // night builder: the moonlit sky fills the shade a little more (0.16 sank it into AgX's toe: pure black), the brighter key (0.32) keeps the moon shadows crisp
    const nightK = nd === 'pitch' ? phys : nd === 'dark' ? 0.08 + 1.6 * phys : 1;
    const nk = 1 - night * (1 - nightK);
    if (night > 0 && nd !== 'classic') { for (const c of [u.top.value, u.horizon.value, out.fog, u.cloudLit.value, u.cloudShade.value]) c.multiplyScalar(0.25 + 0.75 * nk); }
    if (dim === 0) out.skyLight.setRGB(...[0, 1, 2].map(i => (sl[i] * 0.55 + hl[i] * SKYK * 0.25) * dl * AMBK * nk));
    else out.skyLight.setRGB(...sl.map(v => v * 0.8));
    L(out.ambient, dim === 0 ? 0.6 : 1.6);
    if (dim === 0 && this._moodK > 0.005) applyMoodWash(out, u, this._mood, this._moodK, night);
    // dread (src/magic/dread.js, game.dreadDim 0..~0.6): evil places are dimmer and colder; shading only, gameplay
    // light untouched; eased so it creeps in rather than switches
    const dd = this.game?.dreadDim || 0, cur = this._dread || 0, dr = this._dread = cur + (dd - cur) * 0.05;
    if (dr > 0.005) {
      out.skyLight.multiplyScalar(1 - 0.75 * dr); out.ambient.multiplyScalar(1 - 0.5 * dr);
      for (const c of [u.top.value, u.horizon.value, out.fog]) { c.multiplyScalar(1 - 0.55 * dr); c.b *= 1 + 0.15 * dr; }   // a violet-grey cast
    }
  }
  // Eye adaptation from the light field (no GPU readback, works on phones): a few cells around the eye and
  // along the view (3, 7, 14 blocks) are metered on the terrain's light scale, plus the sky when you look up;
  // exposure = key / metered^0.72 (partial adaptation: caves get brighter but stay darker than day), eased
  // over ~1 s. Clamped to 0.12..4.
  adapt(world, cam, dt) {
    const u = world.uniforms, e = u.exposure; if (!e) return;
    const L = (c) => c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
    const amb = L(this.out.skyLight), key = L(this.out.keyRad) * (this.out.keyDir.y > 0 ? 1 : 0), floor = L(this.out.ambient);
    const d = this._fw || (this._fw = new THREE.Vector3()); cam.getWorldDirection(d);
    let sum = 0, n = 0;
    for (const t of [0, 3, 7, 14]) {
      const x = cam.position.x + d.x * t, y = cam.position.y + d.y * t, z = cam.position.z + d.z * t;
      const v = world._light ? world._light(x, y, z) : -1;
      if (v < 0) continue;
      const s = (v >> 4) / 15, b = (v & 15) / 15;
      sum += amb * s * s + key * 0.55 * (s > 0.9 ? 1 : 0) + 1.4 * b * b * 0.5 + floor; n++;   // block light weighs less (contrast pass: a torch pool stays brighter than the dark round it)
    }
    let R = n ? sum / n : amb + key * 0.55;
    if (d.y > 0) R = R * (1 - d.y * 0.5) + L(this.out.fog) * 0.6 * d.y * 0.5;    // looking at the sky
    // pitch nights: the eye adapts only a little (no night vision), so the dark stays dark and torches glow
    const nd = this.nightDark(), nightK = this.u.night ? this.u.night.value : 0;
    let eMax = nd === 'pitch' ? 4 - (3.2 - 0.3 * (this._nl?.moon || 0)) * nightK : nd === 'dark' ? 4 - 2.2 * nightK : 4;   // contrast pass: full moon 1.1, moonless 0.8 (was 1.5 / 1.1)   // a clear full moon lets the eye open a little more (1.5 vs 1.1): a silver land you can explore by
    if (this._dread > 0.005) eMax *= 1 - 0.5 * this._dread;   // under dread the eye will not open: the dark stays dark (src/magic/dread.js)
    // caves (no sky at the eye): the eye barely adapts, so a torch stays a small pool and the dark stays dark
    { const v = world._light ? world._light(cam.position.x, cam.position.y, cam.position.z) : -1; if (v >= 0 && (v >> 4) < 3) eMax = Math.min(eMax, 0.62); }   // contrast pass: 0.9 -> 0.62 (day 0.42): unlit caves stay dark, torch pools carry them
    const target = Math.min(eMax, Math.max(0.12, 0.42 * Math.pow(1.4 / Math.max(R, 0.004), 0.72)));
    if (!this._eInit) { e.value = target; this._eInit = true; }
    // steady: a deadband (metering jitter of a few % as you turn or bob does not move the exposure), a slower
    // adaptation when looking up (the sky must not pump), and at most 0.7 stop / s either way
    const sm = this._eSm = (this._eSm ?? target) + (target - (this._eSm ?? target)) * (1 - Math.exp(-Math.min(0.25, dt) / 0.35));
    const want = Math.abs(Math.log2(sm / e.value)) < 0.06 ? e.value : sm, tc = d.y > 0.2 ? 1.6 : 0.9;
    let nv = e.value + (want - e.value) * (1 - Math.exp(-Math.min(0.25, dt) / tc));
    const lim = Math.pow(2, 0.7 * Math.min(0.25, dt)); nv = Math.min(e.value * lim, Math.max(e.value / lim, nv));
    e.value = nv;
  }
  // golden hour, blue hour, night, aurora (cold biomes), rainbow after rain, shooting stars, cirrus, moon halo
  skyDrama(sunDir, day, cam) {
    const u = this.u, y = sunDir.y, dt = Math.min(0.1, this._lastT ? u.time.value - this._lastT : 0.016); this._lastT = u.time.value; this._dt = dt;   // _dt: this frame's step for the blocks after skyDrama (tickWeather read 0 from _lastT before)
    const sm = THREE.MathUtils.smoothstep;
    u.golden.value = y > -0.12 ? Math.max(0, 1 - Math.abs(y - 0.06) / 0.24) : 0;      // a long golden hour around sunrise / sunset
    u.blueHour.value = y < -0.02 ? Math.max(0, 1 - Math.abs(y + 0.14) / 0.12) : 0;    // the blue hour just after / before
    const night = u.night.value = 1 - day;
    const r = this.weather.rain || 0;
    u.cirrus.value = (0.45 + 0.3 * Math.sin(u.time.value * 0.004)) * (1 - Math.min(1, r * 1.5));
    u.alto.value = Math.max(0, 0.15 + 0.6 * Math.sin(u.time.value * 0.0009 + 2.0)) * (1 - Math.min(1, r * 2 + u.stormBias.value));   // altocumulus spells come and go over ~2 h
    u.flash.value = this.weather.flash || 0;
    u.milky.value = (1 - this.moonLight()) * (1 - Math.min(1, r * 2));
    u.moonK.value = this.moonLight() * night * (1 - Math.min(1, r * 1.5));   // the moon's halo and its light on the sky
    const humid = /swamp|mangrove|river|jungle|rainforest|bamboo|lake|ocean|beach/.test(this._air?.name || '') ? 0.55 : /desert|badlands|savanna|mesa/.test(this._air?.name || '') ? 0.45 : 0.25;   // aerosol: humid air and dust haze
    u.haze.value += (humid + r * 0.6 - u.haze.value) * Math.min(1, dt * 0.2);
    // aurora: cold biomes at night, eased
    const cold = /snow|frozen|ice|frost|taiga|tundra|fir|glacier|peaks/.test(this._air?.name || '') ? 1 : 0;
    u.aurora.value += (Math.max(cold, this.mood?.aurora || 0) * night - u.aurora.value) * Math.min(1, dt * 0.3);   // mood: a rare night (systems/rarenights.js)
    // rainbow: once the rain has stopped after a real shower, with the sun up and behind you, for ~90 s
    this._rainPeak = Math.max(this._rainPeak * (r > 0.05 ? 1 : 0.9995), r);
    if (this._rainPeak > 0.35 && r < 0.05 && y > 0.05 && y < 0.6) { this._rainbowT = 90; this._rainPeak = 0; }
    this._rainbowT = Math.max(0, this._rainbowT - dt);
    u.rainbow.value = Math.min(1, this._rainbowT / 20) * sm(y, 0.02, 0.12);
    // shooting stars: rare streaks across the night sky, 0.9 s each
    const m = this._meteor;
    if (night > 0.6) {
      m.next -= dt;
      if (m.next <= 0 && m.t <= 0) { const a = Math.random() * 6.283, h = 0.35 + Math.random() * 0.4, dir = Math.random() * 6.283;
        u.meteorA.value.set(Math.cos(a), h, Math.sin(a)).normalize(); u.meteorB.value.set(Math.cos(a) + Math.cos(dir) * 0.5, h - 0.25, Math.sin(a) + Math.sin(dir) * 0.5).normalize();
        m.t = 0.9; m.next = 18 + Math.random() * 45; }
    }
    if (m.t > 0) { m.t -= dt; u.meteorP.value = 1 - m.t / 0.9; } else u.meteorP.value = -1;
    // the moon's soft halo
    this.moonGlow.visible = night > 0.05 && this.moon.visible;   // round 15: no halo of a set moon (placeMoon)
    this.moonU.moonK.value = (0.35 + 0.65 * this.moonLight()) * (1 - Math.min(0.85, r)) * Math.min(1, night * 1.5 + 0.25);   // faint in daylight, full at night
    this.moonU.ringK.value = Math.min(1, u.cirrus.value * 1.2) * night;                                                   // the 22-degree ring wants high ice cloud
    this.moonU.phase.value = ((this.weather.moon || 0) % 8 + 8) % 8;
    // a rare night's own moon (a full face); eased here, coloured in placeMoon, which sets tint and brightness anew each frame
    if (this.mood) { this._mood = this.mood; this.moonU.phase.value = 0; }
    this._moodK = (this._moodK || 0) + ((this.mood ? 1 : 0) - (this._moodK || 0)) * Math.min(1, dt * 0.5);
    const smd = computeStarMood(this._mood, this._moodK * night);
    u.starMood.value.set(smd[0], smd[1], smd[2], smd[3]);
  }
  // copy the per-frame light/sky values into a material uniform set that has these keys (world, LOD)
  feed(wu) {
    const o = this.out, u = this.u;
    if (wu.hfog) {
      // height fog: a light base haze; morning mist (sunrise to mid-morning) hugging valleys, rivers and lakes,
      // thicker in humid biomes and in rain, thin in deserts; realms: their own low haze
      const sd = u.sunDir.value, nm = this._air?.name || '', dim = u.realm.value;
      const humid = /swamp|mangrove|river|jungle|rainforest|bamboo|lake|ocean|beach/.test(nm) ? 1.6 : /desert|badlands|savanna|mesa/.test(nm) ? 0.35 : 1;
      const mist = dim === 0 && sd.x > 0 ? (1 - THREE.MathUtils.smoothstep(sd.y, 0.08, 0.45)) * THREE.MathUtils.smoothstep(sd.y, -0.2, -0.02) : 0;
      const night = u.night.value * 0.35, rain = this.localRain ?? (this.weather.rain || 0);
      // rain pulls the fog in (light rain moderately, storms much closer) and it rises out of the valleys; after rain
      // a light mist lingers in the low ground for a few minutes; eased so walking into a storm cell is smooth
      const dt = Math.min(0.1, this._fogT ? u.time.value - this._fogT : 0.016); this._fogT = u.time.value;
      this._wetFog = (this._wetFog || 0) + (rain - (this._wetFog || 0)) * Math.min(1, dt * 0.25);
      this._after = Math.max(0, Math.max((this._after || 0) - dt / 240, this._wetFog > 0.3 ? 1 : 0) * (rain > 0.1 ? 0 : 1) + (rain > 0.1 ? 0 : 0));
      if (rain > 0.1) this._after = 1;
      const k = dim === 0 ? 1 : 0.5;
      const wf = this._wetFog, storm = this.frontAt ? this.frontAt(this.game?.camera?.position.x ?? 0, this.game?.camera?.position.z ?? 0) : 0;
      const after = rain > 0.1 ? 0 : (this._after || 0);
      wu.hfog.value = (0.0022 + 0.009 * mist * humid + 0.002 * night * humid + wf * (0.008 + 0.014 * Math.min(1, storm)) + 0.005 * after + 0.016 * (this.weather.fog || 0)) * k;
      wu.hfogH.value = dim === 0 ? (38 - 24 * mist) * (1 - after * 0.5) + wf * 60 + (this.weather.fog || 0) * 45 : 60;
    }
    if (wu.windOff) { wu.windOff.value.copy(u.windOff.value); wu.stormBias.value = u.stormBias.value; wu.cphase.value = u.cphase.value; }
    if (wu.cmask) { wu.cdrift.value = u.cdrift.value; wu.ccover.value = u.ccover.value; wu.cy.value = u.cy.value; wu.cshadow.value = u.cloudOn.value > 0.5 && this.cloudStyle !== 'off' ? 0.6 * (1 - 0.5 * (this.weather.rain || 0)) : 0;
      if (wu.wmapA) { wu.wmapA.value = u.wmapA.value; wu.wmapB.value = u.wmapB.value; wu.wphase.value = u.wphase.value; wu.wspan.value = u.wspan.value; } }
    if (wu.evilTex) this.updateEvil(wu);
    if (wu.snowK) { const cold = /snow|frozen|ice|frost|taiga|tundra|fir|peaks|glacier/.test(this._air?.name || '') ? 1 : 0; wu.snowK.value += (cold - wu.snowK.value) * 0.02; }   // snow shading (world.js snowy)
    wu.keyDir?.value.copy(o.keyDir); wu.keyRad?.value.copy(o.keyRad);
    wu.skyTop?.value.copy(u.top.value); wu.skyHor?.value.copy(u.horizon.value); wu.fogSun?.value.copy(u.sunCol.value);
  }
  // the live cloud field: weather.js's rain / thunder bias the fronts up; the front field drifts with the wind;
  // the rain you see and feel is local (stormAt under you); one wind for clouds, grass, particles and sound
  liveWeather(cam) {
    const u = this.u, w = this.weather, t = u.time.value;
    const ang = 0.6 + t * 0.004 + Math.sin(t * 0.0007) * 0.8, storm = (w.rain || 0) * 0.55 + (w.thunder || 0) * 0.3;
    const dte = Math.min(0.1, this._woT ? t - this._woT : 0.016);
    u.stormBias.value += (storm - u.stormBias.value) * Math.min(1, dte / (storm > u.stormBias.value ? 45 : 90));   // fronts build over ~45 s, clear over ~90 s (Leif: evolving, not switching)
    const sp = 1.2 + storm * 3;   // front speed (blocks / s)
    this._wo = this._wo || [0, 0]; const dt = Math.min(0.1, this._woT ? t - this._woT : 0); this._woT = t;
    this._wo[0] -= Math.cos(ang) * sp * dt; this._wo[1] -= Math.sin(ang) * sp * dt;
    u.windOff.value.set(this._wo[0], this._wo[1]);
    u.cphase.value = t * 0.012;
    const here = this.frontAt(cam.position.x, cam.position.z), local = THREE.MathUtils.smoothstep(here, 0.3, 0.75);
    this.localRain = (w.rain || 0) * (0.15 + 0.85 * local);
    if (this.game) this.game.wind = { dir: [Math.cos(ang), Math.sin(ang)], strength: 0.5 + 0.35 * Math.sin(t * 0.05) + storm * 1.2 + here * 0.4 };
  }
  // JS mirror of CLOUD_FIELD stormAt (same hash, same octaves)
  frontAt(x, z) {
    const h = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
    const n = (a, b) => { const i = Math.floor(a), j = Math.floor(b); let f = a - i, g = b - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
      return (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) + (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g; };
    const u = this.u, px = (x + u.windOff.value.x) / 2400, pz = (z + u.windOff.value.y) / 2400;
    return Math.max(0, Math.min(1, n(px, pz) * 0.65 + n(px * 2.3 + 7.1, pz * 2.3 + 7.1) * 0.35 + u.stormBias.value - 0.55)) * 1.8;
  }
  // Lightning (weather.js emits 'lightning' x, y, z when a bolt strikes near the player): a jagged HDR line from the
  // cloud base down to the strike with two short branches, drawn for ~0.35 s with a flicker; depth-tested, so the
  // land hides its foot behind a hill. The sky flash (weather.flash) lights the clouds and the land at the same time.
  buildBolt(scene) {
    const N = 48, pos = new Float32Array(N * 2 * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.boltU = { boltK: { value: 0 }, exposure: this.u.exposure, toneInline: this.u.toneInline };
    this.bolt = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: this.boltU, depthWrite: false, transparent: true,
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float boltK; ${TONE_GLSL} void main(){ gl_FragColor = vec4(ewOut(vec3(5.0, 5.5, 8.0) * boltK), min(1.0, boltK * 2.0)); }` }));
    this.bolt.frustumCulled = false; this.bolt.visible = false; this.bolt.renderOrder = 2; this.bolt.name = 'lightning'; scene.add(this.bolt);
    this._boltT = 0; this._boltN = 0;
  }
  strike(x, y, z) {
    if (!this.bolt) return;
    const P = this.bolt.geometry.attributes.position.array, top = this.u.cy.value - 2, segs = 22;
    let n = 0, px = x + 0.5, py = top, pz = z + 0.5;
    const put = (ax, ay, az, bx, by, bz) => { if (n + 6 > P.length) return; P[n++] = ax; P[n++] = ay; P[n++] = az; P[n++] = bx; P[n++] = by; P[n++] = bz; };
    const branch = (bx, by, bz, len) => { let cx = bx, cy = by, cz = bz, dx = (Math.random() - 0.5) * 6, dz = (Math.random() - 0.5) * 6; for (let i = 0; i < len; i++) { const nx = cx + dx + (Math.random() - 0.5) * 3, ny = cy - 3 - Math.random() * 4, nz = cz + dz + (Math.random() - 0.5) * 3; put(cx, cy, cz, nx, ny, nz); cx = nx; cy = ny; cz = nz; } };
    const step = (top - y) / segs;
    for (let i = 0; i < segs; i++) {
      const t = (i + 1) / segs, nx = x + 0.5 + (Math.random() - 0.5) * 8 * (1 - t) + (x + 0.5 - px) * 0.0, ny = top - step * (i + 1), nz = z + 0.5 + (Math.random() - 0.5) * 8 * (1 - t);
      put(px, py, pz, nx, ny, nz);
      if (i === 7 || i === 13) branch(nx, ny, nz, 5);
      px = nx; py = ny; pz = nz;
    }
    this._boltN = n / 3; this.bolt.geometry.setDrawRange(0, this._boltN); this.bolt.geometry.attributes.position.needsUpdate = true;
    this._boltT = 0.35; this.bolt.visible = true;
    this.u.boltPos.value.set(x, top, z);   // the storm cloud glows from inside around the bolt (VOL_F flash)
  }
  tickBolt(dt) {
    if (this.game?.events && !this._boltHooked) { this._boltHooked = true; try { this.game.events.on('lightning', (x, y, z) => this.strike(x, y, z)); } catch (e) { /* no event bus */ } }
    if (!this.bolt || this._boltT <= 0) { if (this.bolt) this.bolt.visible = false; return; }
    this._boltT -= dt;
    const f = Math.max(0, this._boltT / 0.35), flick = Math.sin(this.u.time.value * 90) > -0.3 ? 1 : 0.35;
    this.boltU.boltK.value = f * f * flick; this.bolt.visible = this._boltT > 0;
  }
  // The evil field texture (EVIL_GLSL): 64 x 64 cells of 4 blocks (a 256-block square) around the camera, rg = evil, holy.
  // One row (64 evilAt calls, cached per 4^3 cell by polarity.js) a frame: a full refresh every ~1 s. When the camera
  // leaves the middle third the field re-centres by shifting the cells it already has, so nothing jumps; new cells are 0
  // until their row comes round. Overworld only (realms carry their own mood through sky and ambient).
  updateEvil(wu) {
    const g = this.game, cam = g?.camera?.position, N = 64, C = 4;
    const evilAt = SERVICES.power?.evilAt;
    if (!g || !cam || !evilAt || (g.world?.dim | 0) !== 0 || g.settings?.evilField === false) { wu.evilOn.value = 0; return; }
    if (!this.evilTex) {
      this.evilData = new Uint8Array(N * N * 2);
      this.evilTex = new THREE.DataTexture(this.evilData, N, N, THREE.RGFormat, THREE.UnsignedByteType);
      this.evilTex.minFilter = this.evilTex.magFilter = THREE.LinearFilter; this.evilTex.generateMipmaps = false; this.evilTex.needsUpdate = true;
      this.evilOrg = [1e9, 1e9]; this.evilRow = 0;
      wu.evilTex.value = this.evilTex; wu.evilSpan.value = N * C;
    }
    const d = this.evilData, want = [Math.floor(cam.x / C) * C - N * C / 2, Math.floor(cam.z / C) * C - N * C / 2];
    if (Math.abs(want[0] - this.evilOrg[0]) > N * C / 6 || Math.abs(want[1] - this.evilOrg[1]) > N * C / 6) {
      const dx = Math.round((want[0] - this.evilOrg[0]) / C), dz = Math.round((want[1] - this.evilOrg[1]) / C);
      if (Math.abs(dx) < N && Math.abs(dz) < N) {   // shift what we have
        const old = d.slice(); d.fill(0);
        for (let j = 0; j < N; j++) { const sj = j + dz; if (sj < 0 || sj >= N) continue; for (let i = 0; i < N; i++) { const si = i + dx; if (si < 0 || si >= N) continue; d[(j * N + i) * 2] = old[(sj * N + si) * 2]; d[(j * N + i) * 2 + 1] = old[(sj * N + si) * 2 + 1]; } }
      } else d.fill(0);
      this.evilOrg = want; wu.evilOrg.value.set(want[0], want[1]);
    }
    // round 9: the generator's part (the site there, blighted / war land) comes from LOD worker 0 (lod.js evilAsk): a first
    // query in a new region planned it on this thread (sky.feed up to 0.5-1.8 s in the QA flights); the aura part is read
    // here only where the aura field has it cached (AuraField.soft), so nothing here can plan or scan. ?noevilw: as before
    if (this.evilAsync) { this.evilFromWorker(g, cam, d, N, C); wu.evilOn.value = 1; return; }
    // up to 16 cells a frame inside a 0.4 ms budget: evilAt walks auras and asks the generator for the structure there
    // (0.1-0.6 ms a cell, 7-12 ms for some, up to ~430 ms when a region plans for the first time; its own 5 s cache
    // expires before this 4096-cell field comes round, so every call is a miss). The field itself is the cache: it
    // refreshes slowly (~20-30 s for all of it; evil creeps in anyway), stops after the first slow cell, and after a
    // slow one waits frames in proportion, so the "sky" phase averages <= 0.4 ms here (it was 5-22 ms on the M1)
    if (this._evilWait > 0) { this._evilWait--; wu.evilOn.value = 1; return; }
    const t0 = performance.now(); let n = 0;
    while (n < 16) {
      const j = this.evilRow, i = this.evilCol || 0, z = this.evilOrg[1] + (j + 0.5) * C;
      let e = 0, h = 0;
      try { const r = evilAt(g, this.evilOrg[0] + (i + 0.5) * C, cam.y, z); e = r?.evil || 0; h = r?.holy || 0; } catch (err) { /* not ready */ }
      d[(j * N + i) * 2] = Math.max(0, Math.min(255, Math.round(e * 255))); d[(j * N + i) * 2 + 1] = Math.max(0, Math.min(255, Math.round(h * 255)));
      n++; this.evilCol = i + 1; if (this.evilCol >= N) { this.evilCol = 0; this.evilRow = (this.evilRow + 1) % N; }
      const used = performance.now() - t0;
      if (used > 0.4) { if (used > 1.5) this._evilWait = Math.min(90, Math.ceil(used / 0.4)); break; }
    }
    if (n) this.evilTex.needsUpdate = true; wu.evilOn.value = 1;
  }
  // the evil field from the worker's site / land grid and the cached aura (updateEvil): magic/polarity.js evilAt's terms
  // (SITE_EVIL 0.6, SITE_HOLY 0.5, LAND 0.5, a holy and an evil place cancel half), cells refreshed in 512-cell batches,
  // the whole 64 x 64 field about every 20 s; up to 256 cells a frame combined (array reads, a cached aura lookup)
  evilFromWorker(g, cam, d, N, C) {
    const now = performance.now(), ox = this.evilOrg[0], oz = this.evilOrg[1], NN = N * N;
    let G = this.evG;
    if (!G || G.x0 !== ox || G.z0 !== oz) {
      const old = G; G = this.evG = { x0: ox, z0: oz, E: new Uint8Array(NN), H: new Uint8Array(NN), have: new Uint8Array(NN), next: 0, wait: 0, cyc: now, ci: 0 };
      if (old) {   // keep what the shifted grid already knows
        const dx = Math.round((ox - old.x0) / C), dz = Math.round((oz - old.z0) / C);
        for (let j = 0; j < N; j++) { const sj = j + dz; if (sj < 0 || sj >= N) continue; for (let i = 0; i < N; i++) { const si = i + dx; if (si < 0 || si >= N) continue; const a = j * N + i, b = sj * N + si; G.E[a] = old.E[b]; G.H[a] = old.H[b]; G.have[a] = old.have[b]; } }
      }
    }
    if (G.next >= NN && now - G.cyc > 20000) { G.next = 0; G.cyc = now; }
    if (G.next < NN && (!G.wait || now - G.wait > 10000)) {
      const i0 = G.next, n = Math.min(512, NN - i0), grid = G;
      const ok = this.evilAsync({ x0: ox, z0: oz, N, C, i0, n, P: { site: 0.6, holy: 0.5, land: 0.5, holyRe: 'sanctum|shrine|temple|monastery|chapel|belfry|ossuary|pilgrim' } }, (r) => {
        grid.wait = 0;
        if (this.evG !== grid || r.x0 !== grid.x0 || r.z0 !== grid.z0) return;
        grid.E.set(r.E, r.i0); grid.H.set(r.Hh, r.i0); grid.have.fill(1, r.i0, r.i0 + r.n);
      });
      if (ok) { G.wait = now; G.next += n; }
    }
    const A = g.aura && typeof g.aura.soft === 'function' ? g.aura : null;
    // cached aura cells only: soft() computes a cold cell while the aura system's tick budget (softUntil) is open
    const su = A ? A.softUntil : 0; if (A) A.softUntil = 0;
    let changed = false;
    const t0 = performance.now();
    for (let k = 0; k < 256; k++) {
      if ((k & 31) === 31 && performance.now() - t0 > 0.3) break;
      const c = G.ci; G.ci = (G.ci + 1) % NN;
      if (!G.have[c]) continue;
      const i = c % N, j = (c / N) | 0;
      let ev = G.E[c] / 255, ho = G.H[c] / 255;
      if (A) { let f = null; try { f = A.soft(ox + (i + 0.5) * C, cam.y + 1, oz + (j + 0.5) * C); } catch { f = null; } if (f) { const gd = f.good || 0, dk = f.dark || 0; ev = Math.max(ev, dk - gd); ho = Math.max(ho, gd - dk); } }
      if (ho > 0 && ev > 0) { const m = Math.min(ho, ev); ho -= m * 0.5; ev -= m * 0.5; }
      const e8 = Math.max(0, Math.min(255, Math.round(ev * 255))), h8 = Math.max(0, Math.min(255, Math.round(ho * 255)));
      if (d[c * 2] !== e8 || d[c * 2 + 1] !== h8) { d[c * 2] = e8; d[c * 2 + 1] = h8; changed = true; }
    }
    if (A) A.softUntil = su;
    if (changed) this.evilTex.needsUpdate = true;
  }
  // the moon opposite the sun (+ MOON.offset): huge, and bigger and amber near the horizon (the moon illusion, the long
  // air path); the corona follows it
  placeMoon(sunDir, cam) {
    const md = this._moonDir.copy(sunDir).negate(); md.x += MOON.offset[0]; md.y += MOON.offset[1]; md.z += MOON.offset[2]; md.normalize();
    const low = 1 - THREE.MathUtils.smoothstep(md.y, 0.0, 0.35), sc = 1 + (MOON.horizonScale - 1) * low;
    for (const [m, w, d] of [[this.moon, MOON.size * sc, MOON.dist], [this.moonGlow, MOON.halo * sc, MOON.dist + 5]]) {
      m.position.copy(cam.position).addScaledVector(md, d); m.lookAt(cam.position); m.scale.set(w, w, 1); }
    this.moonU.bright.value = MOON.bright; this.moonU.hr.value = MOON.halo / MOON.size;
    this.moonU.tint.value.setRGB(0.96 + 0.3 * low, 0.97 - 0.12 * low, 1.0 - 0.45 * low);   // neutral moon-grey high, a little amber low
    const ev = Math.min(1, (this._dread || 0) * 2.5); if (ev > 0.01) this.moonU.tint.value.lerp(this._bloodMoon ||= new THREE.Color(1.5, 0.32, 0.18), ev);   // evil nights (art reference 01 / 02): a blood-red moon over cursed ground (dread, src/magic/dread.js)
    if (this._moodK > 0.01) {   // a rare night (systems/rarenights.js): its colour and brightness
      const k = this._moodK, c = this.moonU.tint.value, t = this._mood.tint;
      c.setRGB(c.r + (t[0] - c.r) * k, c.g + (t[1] - c.g) * k, c.b + (t[2] - c.b) * k);
      this.moonU.bright.value = MOON.bright * (1 + (this._mood.bright - 1) * k);
    }
    // round 15: a set moon used to draw to 0.2 under the horizon, where it showed through a column not in yet (r15/own/verify5/m-3)
    this.moon.visible = this.sun.visible && md.y > -0.03;   // the glow follows in skyDrama (it runs after this)
  }
  // The night's light (Leif 2026-11-29: "the darkness of the environment depends on the amount of clouds above and the
  // moon position ... pitch dark on moonless nights with clouds"): moon = phase illumination x elevation (none below the
  // horizon) x the transmittance of the cloud where the ray to the moon pierces the deck; sky = the transmittance of the
  // cloud overhead (blocks starlight, airglow and the moonlit sky). Both eased over ~2 s, so moonlight sweeps over the land
  // as clouds pass. New moon + overcast = near black; full moon in a clear sky = a readable silver landscape.
  nightLight(cam) {
    const md = this._moonDir, u = this.u, nl = this._nl ||= { moon: 0, sky: 1, t: 0 };
    const now = u.time.value, dt = Math.min(0.25, nl.t ? now - nl.t : 0.016); nl.t = now;
    const x = cam.position.x, z = cam.position.z, up = Math.max(0, u.cy.value - cam.position.y);
    const above = this.cloudAbove(x, z), k = md.y > 0.03 ? up / md.y : 0;
    const toMoon = md.y > 0.03 ? this.cloudAbove(x + md.x * Math.min(k, 3000), z + md.z * Math.min(k, 3000)) : above;
    const moonT = 1 - 0.93 * toMoon, skyT = 1 - 0.85 * above;
    const moon = this.moonLight() * THREE.MathUtils.smoothstep(md.y, -0.02, 0.22) * moonT;
    const e = 1 - Math.exp(-dt / 1.8); nl.moon += (moon - nl.moon) * e; nl.sky += (skyT - nl.sky) * e;
    return nl;
  }
  // JS mirror of the weather bake's regional coverage (WX_F channel R: the same periodic fbm, sin-free hash) and the fronts,
  // through deckCover / cloudCover's shading curve: 0 clear .. 1 closed sky above (x, z). The cumulus cells (G) are taken
  // at their mean; ~40 hash lookups.
  cloudAbove(x, z) {
    const u = this.u, span = u.wspan.value, f = (v) => v - Math.floor(v), F = Math.fround;
    let px = f((x + u.windOff.value.x) / span), py = f((z + u.windOff.value.y) / span);
    const h3 = (a, b, c, per) => { a = ((a % per) + per) % per; b = ((b % per) + per) % per; a = f(F(a * 0.3183099 + 0.1)) * 17; b = f(F(b * 0.3183099 + 0.1)) * 17; c = f(F(c * 0.3183099 + 0.1)) * 17; return f(F(a * b * c * (a + b + c))); };
    const n3 = (X, Y, Z, per) => { const i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z); let a = X - i, b = Y - j, c = Z - k; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c);
      const L = (di, dj, dk) => h3(i + di, j + dj, k + dk, per), l = (p, q, t) => p + (q - p) * t;
      return l(l(l(L(0, 0, 0), L(1, 0, 0), a), l(L(0, 1, 0), L(1, 1, 0), a), b), l(l(L(0, 0, 1), L(1, 0, 1), a), l(L(0, 1, 1), L(1, 1, 1), a), b), c); };
    let X = px * 4, Y = py * 4, Z = this.wtime * 0.0055, per = 4, v = 0, a = 0.5, w = 0;
    for (let o = 0; o < 3; o++) { v += a * n3(X, Y, Z, per); w += a; X *= 2; Y *= 2; Z = Z * 1.7 + 3.1; per *= 2; a *= 0.55; }
    const ss = (e0, e1, t) => { t = Math.max(0, Math.min(1, (t - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    const R = ss(0.2, 0.68, v / w), st = Math.min(1, this.frontAt(x, z)), th = u.ccover.value - st * 0.45;
    return ss(0.3, 0.85, ss(th - 0.12, th + 0.28, R * 0.55 + 0.25 * 0.7 + st * 0.25));
  }
  nightDark() { return this.game?.settings?.nightDark || 'pitch'; }
  // the moon's light by phase (weather.js: 0 full .. 4 new): 1 at full moon, 0 at new moon
  moonLight() { const ph = this.weather.moon || 0; return (1 + Math.cos(ph * Math.PI / 4)) / 2; }
  // weather.js feeds this every tick: { rain 0..1, thunder 0..1, flash 0..1, moon phase 0..7 }
  setWeather(w) { if (w && typeof w === 'object') Object.assign(this.weather, w); }
  // biome sky / fog / water around the camera (main.js sets this.airAt = (dim, x, z) => gen.biomeAirAt(...)):
  // five samples (centre + 32 blocks each way) every 10 frames, eased over ~2 s so walking across a border
  // fades the sky instead of switching it
  biomeAir(cam, dim) {
    if (!this.airAt) return null;
    const b = this._air || (this._air = { sky: null, fog: null, water: null, dim: -1, n: 0, t: {} });
    if (b.dim !== dim) { b.dim = dim; b.sky = b.fog = b.water = null; b.n = 0; }
    // one sample every other frame (airAt may compute a worldgen column: ~ms); the five of a ring land over 10 frames,
    // never five in one frame (the "sky" phase spiked on the M1)
    if (b.n-- <= 0) {
      if (dim === 0 && this.airAsync && b.wait && performance.now() - b.wait < 1500) { b.n = 0; return this.airBlend(b); }   // one question at a time (re-asked if lost)
      b.n = 1; const acc = b.acc || (b.acc = { sky: [0, 0, 0, 0], fog: [0, 0, 0, 0], water: [0, 0, 0, 0] }), k5 = b.k = ((b.k || 0) + 1) % 5;
      const [dx, dz] = [[0, 0], [32, 0], [-32, 0], [0, 32], [0, -32]][k5];
      let a = null;
      // overworld: asked of the LOD worker (round 9: the main thread's first column near a castle planned the settlement
      // there, 'sky' long tasks of 1.0-1.8 s); the answer lands a frame or a few later and counts like a sampled one
      const as = dim === 0 && this.airAsync;
      if (as) {
        const now = performance.now();
        const k = k5, x = cam.position.x + dx, z = cam.position.z + dz;
        b.wait = now;
        const ok = as(x, z, (r) => { b.wait = 0; if (b.dim === 0) this.airTake(b, acc, r, k, dx, dz); });
        if (ok) return this.airBlend(b);
        b.wait = 0;
      }
      try { a = this.airAt(dim, cam.position.x + dx, cam.position.z + dz); } catch (e) { /* worldgen not ready */ }
      this.airTake(b, acc, a, k5, dx, dz);
    }
    return this.airBlend(b);
  }
  airTake(b, acc, a, k5, dx, dz) {
    {
      if (a) {
        if (!dx && !dz) b.name = a.biome;   // the biome you stand in (post.js BIOME_GRADE)
        for (const k of ['sky', 'fog', 'water']) if (a[k]) { const v = acc[k]; v[0] += a[k][0]; v[1] += a[k][1]; v[2] += a[k][2]; v[3]++; }
      }
      if (k5 === 4) { for (const k of ['sky', 'fog', 'water']) { const v = acc[k]; b.t[k] = v[3] ? [v[0] / v[3], v[1] / v[3], v[2] / v[3]] : null; v[0] = v[1] = v[2] = v[3] = 0; } }
    }
  }
  airBlend(b) {
    for (const k of ['sky', 'fog', 'water']) {
      const t = b.t[k]; if (!t) { b[k] = null; continue; }
      if (!b[k]) b[k] = t.slice(); else for (let i = 0; i < 3; i++) b[k][i] += (t[i] - b[k][i]) * 0.03;
    }
    return b.fog || b.sky ? b : null;
  }
  // under water: fog of the biome's water colour; clear warm seas ~30 blocks, cold and swamp water murkier,
  // deeper (less sky light at the eye) and night darker. skyLevel = sky light 0..15 at the eye (-1 unknown)
  waterFog(daylight, skyLevel) {
    const w = this._air?.water || [0.247, 0.463, 0.894];
    let clarity = Math.min(1.3, Math.max(0.6, 0.62 + (w[1] - 0.3) * 1.25)) * (w[2] > 0.6 ? 1 : 0.7);
    const depth = 0.45 + 0.55 * Math.min(1, Math.max(0, skyLevel < 0 ? 1 : skyLevel / 15));
    const k = 0.62 * (0.22 + 0.78 * daylight) * (0.6 + 0.4 * depth), l = (w[0] * 0.299 + w[1] * 0.587 + w[2] * 0.114);
    const out = this._wf || (this._wf = { col: new THREE.Color(), near: 0, far: 24 });
    out.col.setRGB(...linc([(l + (w[0] - l) * 0.85) * k, (l + (w[1] - l) * 0.85) * k, (l + (w[2] - l) * 0.85) * k])).multiplyScalar(SKYK * 0.8);   // radiance
    out.near = 0; out.far = Math.min(36, 30 * clarity) * (0.55 + 0.45 * daylight) * (0.6 + 0.4 * depth);
    return out;
  }
  // rain greys and darkens the overworld sky, thunder more, a lightning flash lights it for a moment
  shadeWeather(out) {
    const { thunder: t = 0, flash: f = 0 } = this.weather, u = this.u, r = this.localRain ?? (this.weather.rain || 0);   // the rain under you (liveWeather)
    u.rain.value = r;
    if (r < 0.01 && f < 0.01) return;
    const dark = r * 0.5 + t * 0.3;
    const towards = (c, g, k) => { c.r += (g - c.r) * k; c.g += (g - c.g) * k; c.b += (g - c.b) * k; };
    out.daylight *= 1 - dark * 0.55;
    out.skyLight.multiplyScalar(1 - dark * 0.5);
    const grey = 0.32 * (1 - t * 0.5) * (0.3 + out.daylight);
    towards(u.top.value, grey, dark); towards(u.horizon.value, grey * 1.1, dark); towards(out.fog, grey * 1.1, dark);
    u.sunCol.value.multiplyScalar(1 - Math.min(1, r * 1.2)); u.stars.value *= 1 - r;
    u.cloudLit.value.multiplyScalar(1 - dark * 0.6); u.cloudShade.value.multiplyScalar(1 - dark * 0.5);
    if (f > 0.01) { const k = f * 0.8; out.skyLight.r += k; out.skyLight.g += k; out.skyLight.b += k * 1.1; towards(u.top.value, 0.9, f * 0.6); out.daylight = Math.min(1, out.daylight + f * 0.5); }
    this.sunGlow.material.opacity *= 1 - r;
  }
}

// Scalar light for things three.js lights (mobs, hand, particles), on the terrain's scale: what a top face in
// that cell gets (sky light x daylight, or block light) plus ambient. openLight = the same in open sky.
// The scene lights carry openLight; entities multiply their colour by litAt / openLight (entities.js).
const lum = (c) => c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
// HDR: in radiance (the world shader's units): sky ambient x sky^2 + the key light where the sky is open +
// torch light x block^2 + the floor.
// the light field at a point as an RGB radiance (terrain units): sky ambient x sky^3, the key light where the sky
// is open, torch / block light warm x block^2, the floor. Particles, creatures and items use it (Leif: "particles
// must be lit by the torch").
export function lightRGBAt(world, x, y, z, out) {
  const u = world.uniforms, v = world._light ? world._light(x, y, z) : -1;
  const s = v < 0 ? 1 : (v >> 4) / 15, b = v < 0 ? 0 : (v & 15) / 15, s3 = s * s * s;
  const kr = u.keyRad?.value, kd = u.keyDir?.value, sl = u.skyLight.value, am = u.ambient.value, key = kr && s > 0.9 ? Math.max(kd.y, 0.2) * 0.7 : 0;
  const tb = Math.pow(b, 3.4);   // = world.js block-light curve (small pools)
  // block light here is one scalar level: tint it like the terrain's typical lamp (linear ~2300 K, light.js kelvin)
  out[0] = sl.r * s3 + (kr ? kr.r * key : 0) + 2.3 * tb + am.r;
  out[1] = sl.g * s3 + (kr ? kr.g * key : 0) + 1.1 * tb + am.g;
  out[2] = sl.b * s3 + (kr ? kr.b * key : 0) + 0.35 * tb + am.b;
  // the torch in hand (world.js heldLight): particles, chips and items near you light up like the terrain does
  const hl = u.heldLight?.value;
  if (hl && hl.w > 0) {
    const h = Math.max(0, 1 - Math.hypot(x - hl.x, y - hl.y, z - hl.z) / hl.w), hc = u.heldLightColor.value, k = Math.pow(h, 3.4) * 2.3 / 1.0;   // hc is perceptual: decode (2.2) to linear
    out[0] = Math.max(out[0], sl.r * s3 + am.r + Math.pow(hc.r, 2.2) * k); out[1] = Math.max(out[1], sl.g * s3 + am.g + Math.pow(hc.g, 2.2) * k); out[2] = Math.max(out[2], sl.b * s3 + am.b + Math.pow(hc.b, 2.2) * k);
  }
  // Vibrant: the traced light list (every light block within ~24 blocks) lights mobs, items and particles too,
  // with the same small-pool curve as the surfaces (no occlusion here)
  if (u.vibOn?.value > 0.5 && u.pLightN?.value > 0) {
    const P = u.pLights.value, Cc = u.pLightCol.value; let r = 0, g = 0, b2 = 0;
    for (let i = 0; i < u.pLightN.value; i++) { const l = P[i], d = Math.hypot(x - l.x, y - l.y, z - l.z), f = Math.max(0, 1 - d / (l.w * 0.75)), k = f * f * f * 2.3; r += Cc[i].x * k; g += Cc[i].y * k; b2 += Cc[i].z * k; }
    out[0] = Math.max(out[0], out[0] - 2.3 * tb + r); out[1] = Math.max(out[1], out[1] - 1.1 * tb + g); out[2] = Math.max(out[2], out[2] - 0.35 * tb + b2);
  }
  return out;
}
export function litAt(world, x, y, z) {
  const u = world.uniforms, v = world._light ? world._light(x, y, z) : -1;
  if (v < 0) return openLight(world);
  const s = (v >> 4) / 15, b = (v & 15) / 15;
  const key = u.keyRad ? lum(u.keyRad.value) * Math.max(0, u.keyDir.value.y) * (s > 0.9 ? 1 : 0) : 0;
  const hl = u.heldLight?.value, hb = hl && hl.w > 0 ? Math.max(0, 1 - Math.hypot(x - hl.x, y - hl.y, z - hl.z) / hl.w) : 0;   // + the torch in hand
  return lum(u.skyLight.value) * s * s + key + 1.8 * Math.pow(Math.max(b, hb), 3.4) + lum(u.ambient.value);
}
export function openLight(world) {
  const u = world.uniforms, key = u.keyRad ? lum(u.keyRad.value) * Math.max(0, u.keyDir.value.y) : 0;
  return Math.max(0.02, (world.dim === 1 ? 0 : lum(u.skyLight.value)) + key + lum(u.ambient.value));
}

// Particles moved to src/particles.js (2026-11-29): one instanced, alpha-tested pixel-sprite renderer (block chips,
// smoke, flames, runes, motes, wisps, drops). lightRGBAt above still lights them.
