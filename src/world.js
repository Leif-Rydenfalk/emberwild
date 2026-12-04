// Main-thread world: cubic chunks with no height limit. Streams 16^3 sections in 3D - a vertical
// window around the player plus the surface band of every column in view (so the landscape shows
// while you are underground and caves stay unloaded while you are on the surface) - keeps the same
// sparse section storage the workers use (chunkstore.js) for physics and gameplay, applies edits
// and remeshes only the sections an edit (and its light) can reach. Every section is its own unit: requested with a
// priority of its own (distance, vertical offset, the visibility flood), its geometry a range in a pooled region buffer
// (src/secpool.js: one draw call per material per region of REG_XZ x REG_Y x REG_XZ sections), drawn, culled and evicted
// on its own, lit with the shared 3D light atlas (sky light + RGB block light, light.js).
import { acceptTownRecord } from './structures.js';
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, BY_NAME as B, blockOf, TEX } from './blocks.js';
import * as TX from './textures.js';
import { isLeaf, faceTile } from './core/mesh-js.js';
import * as OR from './orient.js';
import * as core from './core/core.js';
const { compileModule } = core;
import { compileGenModule, genLoad, genStats } from './core/genwasm.js';
import { meshLocal, meshSections, tablesFor, invalidateTables } from './editmesh.js';
import { FADE_MS } from './lod.js';
import * as W from './worldgen.js';
import { Section, secKey } from './chunkstore.js';
import { SecPool, PS as POOL_PS } from './secpool.js';
import { filterRGB, lightColor } from './light.js';
import { FLICKER_GLSL, FlickerField } from './flicker.js';   // light flicker: band-limited noise per source, never a sine
import { waterlogged } from './fluids.js';
import { TONE_GLSL, makeWaterNormals, CLOUD_FIELD, EVIL_GLSL } from './sky.js';
import { WAVE_GLSL } from './lod/watershade.js';   // the one water surface (waves, distance calm, sea Fresnel) shared with the LOD sea
import { isBladePlant } from './grass.js';
import { PROBE_GLSL } from './render/vibrant/probeglsl.js';   // Vibrant voxel GI probe lookup   // plants drawn as pixel blades near the camera (tileInfo flag 16)   // HDR finish (ewOut) shared with sky, clouds, particles, LOD
import { api, apiBase } from './profile.js';   // /api on this origin or the shared ops-1 server
import { SERVICES } from './registry.js';   // SERVICES.routeReply: caravan roads (src/villagers/routes.js)

const CW = W.CW ?? 16;
const LIGHT_REACH = 14;
const VW_NEAR = 4, VW_FAR = 2, NEAR_R2 = 16;   // vertical window (sections each way) near / far
// streaming tier 0 (the ground under and around the player and the first columns of the path ahead) goes out past the
// in-flight cap, at most this many at a time (round 14)
const GROUND_OUT = 16;
// round 15: the far column under the crosshair (beyond the ring, up to FAR_AIM blocks) streams as real blocks once the
// crosshair has rested on it FAR_AIM_DWELL ms; at most FAR_AIM_MAX such columns are held, each for FAR_AIM_HOLD ms after
// it was last aimed at, one job out at a time (QA 2026-12-03: at 100-400 m the castle's column was never requested)
const FAR_AIM = 400, FAR_AIM_MAX = 12, FAR_AIM_HOLD = 30000, FAR_AIM_DWELL = 500;
const BAND_BELOW = 6, BAND_ABOVE = 30;         // surface band around the 2D surface height (blocks)
// cubic chunks: section geometry lives in pooled region buffers of REG_XZ x REG_Y x REG_XZ sections (src/secpool.js);
// ?reg=XxY overrides (reg=8x4: 128-block-wide regions, fewer draw calls, coarser frustum culling)
const OREGLINT = () => globalThis.EW_OREGLINT ?? /[?&]oreglint=1(&|$)/.test(globalThis.location?.search || '');   // (a function: a shot script flips globalThis.EW_OREGLINT and calls buildTileInfo for an A/B)   // round 15: ore texels glint (not the rock round them); ?oreglint=1 turns it on (default off: the A/B was inconclusive)
const CAGEFIX = () => globalThis.EW_CAGEFIX ?? /[?&]cagefix=1(&|$)/.test(globalThis.location?.search || '');   // lantern iron stays dark; ?cagefix=1 turns the dark cage on (default off, unverified)
const TILEDRIFT = () => globalThis.EW_TILEDRIFT ?? /[?&]tiledrift=1(&|$)/.test(globalThis.location?.search || '');   // round 15: low-frequency tint drift on natural ground (default off until A/B'd)
const REGQ = String(globalThis.location?.search || '').match(/[?&]reg=(\d+)x(\d+)/);
const REG_XZ = REGQ ? +REGQ[1] : 4, REG_Y = REGQ ? +REGQ[2] : 4;

// LV (light volume, opaque material only): cube faces arrive greedy-merged with tile-local uv, a
// tile id and shade 0; the fragment shader repeats the atlas tile with fract(uv), takes light from
// the cell in front of the face in a per-section 20^3 volume (nearest: stepped, pixel-art bands)
// and computes AO per atlas texel from the volume's occupancy. Everything else keeps per-vertex
// smooth light. ls = the section's slot in the volume atlas.
const VERT = `
attribute vec4 lt;   // sky, block r, g, b (0..1)
attribute vec2 fx;   // shade*ao (0..255), anim id
attribute vec2 wf;   // chunk water: distance to shore (0..255 = 0..4+ blocks), depth (0..255 = 0..15+ blocks); 0 elsewhere
attribute float born;   // seconds (performance clock) the column appeared: dithered in over fadeS; 0 = shown
varying float vBorn;
uniform float time;
uniform vec2 windDir; uniform float windStr;   // the shared wind (grass.js / sky.js game.wind)
varying vec2 vUv; varying vec4 vLt; varying float vFog; varying vec3 vWorld; varying float vSh; varying float vAn; varying vec2 vWater;
#ifdef LV
attribute float tile; attribute float ls;
uniform vec2 lvSlots;
flat varying vec3 vBase; flat varying float vTile; varying vec3 vP0;
#endif
void main() {
  vec3 p = position;
  float an = fx.y;
  vec4 wp = modelMatrix * vec4(p, 1.0);
#ifdef LV
  vP0 = wp.xyz;   // before wind/wave: per-block hashes must not flicker
#endif
  if (an > 0.5 && an < 1.5) {
    // natural sway (Leif: "randomize the animation"): continuous time, a phase / speed / amplitude per position
    // (a function of the vertex's own position, so shared corners of merged leaf quads never crack), riding the
    // wind's gust wave that travels across the land, so neighbours move together but never in lockstep
    vec3 hp = floor(wp.xyz * 2.0 + 0.5);
    float h1 = fract(sin(dot(hp, vec3(12.9898, 78.233, 37.719))) * 43758.5453), h2 = fract(h1 * 157.31 + 0.37);
    float gust = 0.55 + 0.45 * sin(dot(wp.xz, windDir) * 0.05 - time * 1.1 + sin(dot(wp.xz, vec2(0.021, 0.034)) + time * 0.3) * 1.6);
    float sp = 1.1 + h2 * 1.3, amp = (0.025 + 0.03 * h1) * (0.4 + windStr * gust);
    float s = sin(time * sp + h1 * 6.2832 + dot(wp.xz, windDir) * 0.4) * amp + sin(time * sp * 2.3 + h2 * 6.2832) * amp * 0.35;
    wp.x += s * windDir.x + s * 0.3; wp.z += s * windDir.y;
    // crowns breathe together (living forest, Leif 2026-11-29): a slow lean shared by a ~5-block patch (a continuous
    // field of world xz, so a crown moves as one, its neighbours out of step, and shared corners never crack), swelling with the gusts
    float cph = sin(wp.x * 0.23 + 1.7) * 2.1 + cos(wp.z * 0.19) * 2.3 + sin((wp.x + wp.z) * 0.11) * 1.4;
    float lean = sin(time * 0.7 + cph) * 0.035 * gust * (0.3 + windStr);
    wp.x += lean * windDir.x; wp.z += lean * windDir.y;
  }
  if (an > 1.5 && an < 2.5) {
    // waves (water builder): two long swells riding the wind, a function of world xz only (merged sea quads share
    // corners with their neighbours, so the surface never cracks); amplitude grows with shore distance and depth
    // (wf: open sea heaves, a pond barely moves) and with the wind; always <= 0 so the top never lifts above the
    // 0.875 block line into the shore blocks. Wavelengths 11 and 19 blocks: a 16-wide merged quad still reads as a swell
    float sw = wf.x / 255.0, dp = wf.y / 255.0;
    float wfV = 1.0 - smoothstep(32.0, 84.0, length(wp.xz - cameraPosition.xz));   // calm vertex swell before the chunk-to-LOD sea border
    float amp = (0.012 + 0.07 * sw * smoothstep(0.05, 0.45, dp)) * (0.55 + 0.9 * windStr) * wfV;
    float ph = dot(wp.xz, windDir);
    float wv = sin(ph * 0.57 + wp.z * 0.11 - time * 1.35) * 0.6 + sin(ph * 0.33 - wp.x * 0.07 - time * 0.9 + 1.7) * 0.4;
    wp.y += (wv - 1.0) * amp;
  }
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  vUv = uv; vLt = lt; vFog = length(mv.xyz); vSh = fx.x / 255.0; vAn = an; vWater = wf / 255.0; vBorn = born;   // vWater.x shore 0..1, .y depth 0..1
#ifdef LV
  vTile = tile;
  vBase = vec3(mod(ls, lvSlots.x), mod(floor(ls / lvSlots.x), lvSlots.y), floor(ls / (lvSlots.x * lvSlots.y))) * 20.0;
#endif
}`;
const FRAG = `
const float SEA = ${(W.SEA ?? 64).toFixed(1)};
uniform sampler2D atlas;
uniform float pxNear;    // blocks: opaque and cutout chunk pixels beyond this join the screen pixel-art filter (alpha 0 = masked, post.js pxArt)
uniform float pxAvgOn;   // atlasPx: off by default (Leif 2026-11-29 201520: "slap a pixelation filter on the actual already-drawn image, not pixelate the texture": lod.js renderFar does that); ?pxavg=1 for A/B
uniform float daylight, time, fogNear, fogFar, alphaMul, gamma, vibrance;
uniform vec3 skyLight, torchLight, fogColor, ambient, heldLightColor;
uniform float bright;   // 0 'Moody' .. 1 'Bright' (settings.brightness): lifts dark levels, raises the cave floor
uniform float softLight;   // 1 = soft faint-light pools + cave floor (default), 0 = the previous hard curve (A/B)
uniform float fadeS;   // chunk dither-in time (s), lod.js FADE_MS
#ifdef FARLEAF
uniform float farLeaf;   // round 12: far-pass leaves as solid crowns (lod/fardraw.js), 0 = cutout as near (default; ?farleaf=1 on)
#endif
varying float vBorn;
uniform vec4 heldLight;   // xyz = world position, w = radius in blocks (0 = off): a torch in hand, live, no remesh
uniform vec3 sunDir, fogSun;   // fogSun: the sky's sun colour, for the warm haze toward the sun in the fog
uniform float uw;   // 0..1 camera under water: the diffuse daylight that fills shallow water (main.js)
// HDR (sky.js TONE_GLSL, post.js): linear radiance out. keyDir/keyRad = the sun (or moon) direction and radiance,
// skyLight = sky ambient radiance, skyTop/skyHor = the dome (radiance) for water reflections; tier = effects
// quality from the adaptive optimizer (0 phone/low: no contact shadows, stepped light; 1 high; 2 ultra)
uniform vec3 keyDir, keyRad, skyTop, skyHor;
uniform float tier;
uniform float snowK;   // 0..1 the camera is in a cold biome (sky.js feed): snow gets its soft wrap light, blue shade and sparkle
#define QT tier
uniform sampler2D cmask; uniform float cdrift, ccover, cy, cshadow;
// texture units (Leif's M1, 2026-11-29: "texture image units count exceeds MAX_TEXTURE_IMAGE_UNITS(16)" - the water
// variant failed to compile and water drew nothing; Apple GPUs and phones allow 16 per stage, tools/glcheck.mjs counts):
// one weather map (ONE_WMAP: the CPU path's cross-fade partner is dropped here), and the water variant leaves out the
// evil field, the voxel GI probes and the plant / leaf field masks it never uses
#define ONE_WMAP
${CLOUD_FIELD}
#ifdef WATERONLY
vec2 evilAt(vec2 xz){ return vec2(0.0); }
void evilShade(vec2 ev, inout vec3 alb, inout vec3 light){}
#else
${EVIL_GLSL}
#endif
uniform sampler2D waterN;   // sky.js makeWaterNormals: tileable wave normals (linear-filtered here: smooth water)
uniform vec2 windDir; uniform float windStr;   // the shared wind (waves run with it)
// water surface (water builder): the one wave field, its distance calm and the sea Fresnel are shared with the LOD sea
// (lod/watershade.js WAVE_GLSL: waveSlope, waveFade, seaFresnel), so the near and the far water cannot drift apart
${WAVE_GLSL}
uniform float hfog, hfogH, fogSky, wet;   // wet: 0..1 ground wetness (rain builds it, it dries after; main.js)
uniform float aoK, reflOn, leafFast, fogK, scatterK;   // Options (settings baseline v3): AO strength, water reflections, fast leaves, fog, volumetric in-scatter
float hfogAmt(vec3 cam, vec3 p, float dens, float H){
  // exponential height fog, integrated analytically along the view ray: thick in valleys and over water,
  // thinning with altitude (mountain tops rise out of it)
  float d = distance(p, cam), dy = p.y - cam.y, b = 1.0 / H;
  float e0 = min(exp(-(cam.y - SEA) * b), 1.6);
  float k = abs(dy * b) > 0.001 ? (1.0 - exp(-dy * b)) / (dy * b) : 1.0;
  return 1.0 - exp(-dens * d * e0 * max(k, 0.0));
}   // cloud shadows: the sky.js cloud mask projected along the key light
uniform float grassR;
uniform sampler2D plantTex; uniform float plantS, plantR;   // the particle plant field (grassfield.js): its columns' cross plants are drawn there
uniform sampler2D leafCov; uniform float leafFR;   // the particle leaf field (leaffield.js): leaf faces in its covered chunk columns are drawn there, never here
// Vibrant path (src/render/vibrant): sun shadows ray-marched through the voxel volume at low resolution; read
// with a depth-aware 2x2 lookup so block edges stay crisp. Guarded by EW_VIBRANT so One Look (vibOn == 0)
// frees 4 fragment samplers (shadowTex, giTex, lightTex, probeTex / reflTex) and reduces Apple M1 register pressure.
uniform float vibOn, shadowK, giOn; uniform vec2 shadowSize;
// traced point lights (render/vibrant/lights.js: the nearest light blocks) and the held light: visibility by a
// short DDA through the voxel volume, evaluated at the texel-snapped surface point (crisp 1/16-block light)
uniform highp sampler3D vox; uniform vec3 volMin; uniform float probeOn, voxOn;
uniform float lightOn, reflOnV;
#ifdef EW_VIBRANT
uniform sampler2D shadowTex, giTex, lightTex, reflTex;
uniform vec4 pLights[32]; uniform vec4 pLightCol[32]; uniform float pLightN;
#ifdef WATERONLY
uniform vec3 probeMin; vec3 probeFetch(ivec3 w){ return vec3(0.0); }
#else
${PROBE_GLSL}
#endif
// voxel GI: irradiance from the 8 probes around the texel-snapped point, weighted trilinearly, by facing (probes
// behind the surface count little) and by occupancy (probes inside blocks or behind a wall count ~nothing)
vec3 probeIrr(vec3 p, vec3 n){
  vec3 g = p / 2.0 - 0.5, b = floor(g), f = g - b; vec3 acc = vec3(0.0); float ws = 0.0;
  for (int k = 0; k < 8; k++) {
    vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2)), wv = mix(1.0 - f, f, o);
    vec3 pp = (b + o + 0.5) * 2.0, dir = normalize(pp - p);
    float w = wv.x * wv.y * wv.z * (0.05 + pow(dot(dir, n) * 0.5 + 0.5, 2.0));
    vec3 mid = p + n * 0.45 + (pp - p) * 0.5;
    if (texelFetch(vox, ivec3(mod(floor(pp), vec3(128.0, 64.0, 128.0))), 0).r > 0.5) w *= 0.02;
    if (texelFetch(vox, ivec3(mod(floor(mid), vec3(128.0, 64.0, 128.0))), 0).r > 0.5) w *= 0.08;
    acc += probeFetch(ivec3(b + o)) * w; ws += w;
  }
  return ws > 1e-5 ? acc / ws : vec3(0.0);
}
// traced water reflections at low resolution: rgb, a = +dist where the ray hit a block, -dist where it saw sky
#ifndef WATERONLY
vec4 vibRefl(float myDist){ return vec4(0.0); }   // only water reads the traced reflections (one texture unit saved elsewhere)
#else
vec4 vibRefl(float myDist){
  vec2 lp = gl_FragCoord.xy * shadowK - 0.5, b = floor(lp), f = lp - b;
  vec3 acc = vec3(0.0); float hit = 0.0, wsum = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(float(k & 1), float(k >> 1));
    vec4 s = texelFetch(reflTex, ivec2(clamp(b + o, vec2(0.0), shadowSize - 1.0)), 0);
    float w = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y) * exp(-abs(abs(s.a) - myDist) * 4.0 / max(myDist * 0.02, 0.15));
    acc += s.rgb * w; hit += (s.a > 0.0 ? 1.0 : 0.0) * w; wsum += w;
  }
  return wsum > 1e-4 ? vec4(acc / max(hit, 1e-4), hit / wsum) : vec4(0.0);
}
#endif
// traced local light at low resolution (shadows.js LIGHT_F)
vec3 vibLights(float myDist){
  vec2 lp = gl_FragCoord.xy * shadowK - 0.5, b = floor(lp), f = lp - b;
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(float(k & 1), float(k >> 1));
    vec4 s = texelFetch(lightTex, ivec2(clamp(b + o, vec2(0.0), shadowSize - 1.0)), 0);
    float w = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y) * exp(-abs(s.a - myDist) * 4.0 / max(myDist * 0.02, 0.15));
    acc += s.rgb * w; wsum += w;
  }
  return wsum > 1e-4 ? acc / wsum : vec3(0.0);
}
// voxel AO / one bounce (rgb multiplier of the sky ambient), depth-aware 2x2 like the shadows
#ifdef WATERONLY
vec3 vibGI(float myDist){ return vec3(1.0); }
#else
vec3 vibGI(float myDist){
  vec2 lp = gl_FragCoord.xy * shadowK - 0.5, b = floor(lp), f = lp - b;
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(float(k & 1), float(k >> 1));
    vec4 s = texelFetch(giTex, ivec2(clamp(b + o, vec2(0.0), shadowSize - 1.0)), 0);
    float w = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y) * exp(-abs(s.a - myDist) * 4.0 / max(myDist * 0.02, 0.15));
    acc += s.rgb * w; wsum += w;
  }
  return wsum > 1e-4 ? acc / wsum : vec3(1.0);
}
#endif
float vibShadow(float myDist){
  vec2 lp = gl_FragCoord.xy * shadowK - 0.5, b = floor(lp), f = lp - b;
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
#else
uniform vec3 probeMin;
vec3 probeIrr(vec3 p, vec3 n){ return vec3(0.0); }
vec4 vibRefl(float myDist){ return vec4(0.0); }
vec3 vibLights(float myDist){ return vec3(0.0); }
vec3 vibGI(float myDist){ return vec3(1.0); }
float vibShadow(float myDist){ return 1.0; }
#endif
// a reflected ray through the voxel volume (up to 24 cells): the first solid block's colour, lit roughly by the
// sky and the sun (rgb, a = 1 when it hit), else a = 0 and the caller uses the sky
vec4 traceReflN(vec3 from, vec3 rd, int n){
  vec3 ro = from - volMin; ivec3 cell = ivec3(floor(ro)), stp = ivec3(sign(rd));
  vec3 inv = 1.0 / max(abs(rd), vec3(1e-5)), tMax = (vec3(cell) + max(vec3(stp), 0.0) - ro) * sign(rd) * inv;
  tMax = mix(tMax, vec3(1e9), step(abs(rd), vec3(1e-5)));
  for (int i = 0; i < 28; i++) {
    if (i >= n) break;
    if (tMax.x < tMax.y && tMax.x < tMax.z) { cell.x += stp.x; tMax.x += inv.x; } else if (tMax.y < tMax.z) { cell.y += stp.y; tMax.y += inv.y; } else { cell.z += stp.z; tMax.z += inv.z; }
    if (any(lessThan(cell, ivec3(0))) || any(greaterThanEqual(cell, ivec3(128, 64, 128)))) break;
    vec4 v = texelFetch(vox, ivec3(mod(vec3(cell + ivec3(volMin)), vec3(128.0, 64.0, 128.0))), 0);
    if (v.r > 0.5) return vec4(pow(v.gba, vec3(2.2)) * (skyLight * 0.7 + keyRad * max(keyDir.y, 0.0) * 0.6 + ambient), 1.0);
  }
  return vec4(0.0);
}
vec4 traceRefl(vec3 from, vec3 rd){ return traceReflN(from, rd, 14); }   // > 0: blade plants within this distance are drawn by grass.js; their crossed planes fade in beyond
${TONE_GLSL}
float hash1(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// 4x4 ordered (Bayer) dither threshold 0..1 for this pixel: pixel-art fades (leaf far-fill, chunk hand-over)
const int BAYER4[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayer4(vec2 fc){ ivec2 q = ivec2(fc) & 3; return (float(BAYER4[q.x + q.y * 4]) + 0.5) / 16.0; }
vec3 skyAtW(vec3 d){ float t = clamp(d.y * 1.6, 0.0, 1.0); return mix(skyHor, skyTop, pow(t, 0.7)) + fogSun * pow(max(dot(d, sunDir), 0.0), 6.0) * 0.35; }
#ifdef WATERONLY
// screen copy (water builder, Leif 2026-11-29: "water reflection and a lot better texture and transparency"): World.grabScene
// copies the opaque scene's colour + depth once a frame right before the first water draw (one blit). Water then
// refracts the real floor through the waves, absorbs along the real path length (Beer-Lambert), foams where anything
// meets it, and mirrors what is on screen (screen-space reflections); the voxel ray covers what is off screen and the
// baked sky (skyPr: sky.js skyRT, equirect radiance, clouds) everything beyond
uniform sampler2D sceneCol; uniform highp sampler2D sceneDep; uniform float sceneOn; uniform vec2 sceneRes;
uniform mat4 projectionMatrix;
// depth -> view distance along -z. sceneZ = the depth row (P[2][2], P[3][2]) of the projection that drew the floor this
// water sees: the camera's for chunk water, the LOD's (near 2) for the surface ring's water (lod/fardraw.js)
uniform vec2 sceneZ;
float eyeZ(float d){ return sceneZ.y / ((d * 2.0 - 1.0) + sceneZ.x); }
vec2 toUV(vec3 v){ vec4 c = projectionMatrix * vec4(v, 1.0); return c.xy / c.w * 0.5 + 0.5; }
bool offUV(vec2 u){ return any(lessThan(u, vec2(0.0))) || any(greaterThan(u, vec2(1.0))); }
#ifdef WATERONLY
// the baked sky (clouds) in water reflections: fits the water variant's unit budget (14 of 16 with skyPr)
uniform sampler2D skyPr; uniform float skyPrOn;
vec3 skyProbe(vec3 d){
  if (skyPrOn < 0.5) return skyAtW(d);
  return texture2D(skyPr, vec2(atan(d.z, d.x) / 6.2832 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1416 + 0.5)).rgb;
}
#else
vec3 skyProbe(vec3 d){ return skyAtW(d); }
#endif
// screen-space reflection: march the reflected ray (view space) in growing steps against the copied depth, refine the
// crossing by bisection; rgb = the copied colour there (already lit, fogged, in output space), a = hit x edge fade
vec4 ssrTrace(vec3 pv, vec3 rv, float t0, int n){
  float t = t0, tp = 0.0;
  for (int i = 0; i < 22; i++) {
    if (i >= n) break;
    vec3 q = pv + rv * t;
    if (q.z > -0.1) break;
    vec2 u = toUV(q);
    if (offUV(u)) break;
    float d = texture2D(sceneDep, u).r;
    float sz = eyeZ(d), rz = -q.z;
    if (d < 0.99999 && rz > sz) {
      // tolerance = the ray's own depth advance this step (+ a quarter block): a thin wall is not a solid slab behind it,
      // and the LOD's depth (near 2, decoded here as if near 0.05: far hills read ~40x closer) rarely passes as a hit
      if (rz - sz < (t - tp) * max(-rv.z, 0.05) + 0.25) {
        float a = tp, b = t;
        for (int k = 0; k < 4; k++) { float m = (a + b) * 0.5; vec3 qm = pv + rv * m; if (-qm.z > eyeZ(texture2D(sceneDep, toUV(qm)).r)) b = m; else a = m; }
        u = toUV(pv + rv * b);
        vec2 e = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.95, u);
        return vec4(texture2D(sceneCol, u).rgb, e.x * e.y);
      }
    }
    tp = t; t *= 1.3;
  }
  return vec4(0.0);
}
// the sky as the camera sees it in direction rv (view space): sky pixels on screen carry the clouds, sun and moon
vec4 screenSky(vec3 rv){
  if (rv.z > -0.02) return vec4(0.0);
  vec2 u = toUV(rv * 1000.0);
  if (offUV(u) || texture2D(sceneDep, u).r < 0.99999) return vec4(0.0);
  vec2 e = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.92, u);
  return vec4(texture2D(sceneCol, u).rgb, e.x * e.y);
}
// vibrance + fog + output for one water layer (the copy path composes its layers itself, alpha 1)
vec3 wFin(vec3 x, vec3 fc, float f){ float l = dot(x, vec3(0.299, 0.587, 0.114)); return ewOut(mix(mix(vec3(l), x, vibrance), fc, f)); }
#endif
uniform sampler2D tintMap;   // rows 0..1023 grass/foliage tint, 1024.. biome water tint (worker.js tintGrid)
varying vec2 vUv; varying vec4 vLt; varying float vFog; varying vec3 vWorld; varying float vSh; varying float vAn; varying vec2 vWater;
#ifdef LV
precision highp sampler3D;
uniform sampler3D lightVol;
uniform sampler2D tileInfo;
uniform float cols, rows;
flat varying vec3 vBase; flat varying float vTile; varying vec3 vP0;
const float AOT[4] = float[4](1.0, 0.74, 0.52, 0.38);   // HDR/linear: crevices and inner corners read deep, open faces untouched
ivec3 LB;
float occ(ivec3 c) { return texelFetch(lightVol, LB + c, 0).b > 0.5 ? 1.0 : 0.0; }
float aoc(ivec3 F, ivec3 a, ivec3 b) {
  float s1 = occ(F + a), s2 = occ(F + b);
  return AOT[(s1 > 0.5 && s2 > 0.5) ? 3 : int(s1 + s2 + occ(F + a + b))];
}
// textures.js hash32 (same bits), used for variant choice and orientation
uint hash32(ivec3 p, uint s) {
  uint h = uint(p.x) * 0x27d4eb2du ^ uint(p.y) * 0x165667b1u ^ uint(p.z) * 0x9e3779b1u ^ s * 0x85ebca77u;
  h ^= h >> 15; h *= 0x2c1b3c6du; h ^= h >> 12; h *= 0x297a2d39u; h ^= h >> 15; return h;
}
float hf(ivec3 c, uint s) { return float(hash32(c, s) >> 8) / 16777216.0; }
// value noise on the block grid (input is per block, so the result stays pixel-stepped)
float vn(vec2 p, uint s) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  ivec2 k = ivec2(i);
  return mix(mix(hf(ivec3(k, 0), s), hf(ivec3(k + ivec2(1, 0), 0), s), f.x), mix(hf(ivec3(k + ivec2(0, 1), 0), s), hf(ivec3(k + ivec2(1, 1), 0), s), f.x), f.y);
}
// tile info, 8 rows per tile: 0 (count, flags, tint kind), 1-4 variant tiles (two u16 per texel),
// 5-6 variant weights, 7 default tint multiplier x100
ivec2 TI; float WT[8]; uint WTOT; int CNT; uint SALT;
int wpick(ivec3 p, uint s) {   // textures.js weightedPick (returns the variant index)
  uint k = hash32(p, s) % WTOT;
  for (int i = 0; i < 8; i++) { if (i >= CNT) break; uint w = uint(WT[i]); if (k < w) return i; k -= w; }
  return 0;
}
// textures.js pickVariant/finalPick, depth 0: a cell whose provisional pick equals an in-plane
// neighbour's that outranks it re-rolls, avoiding all neighbour provisional picks
int pickVariant(ivec3 p, int axis) {
  ivec3 nb[4];
  if (axis == 0) { nb[0] = ivec3(0, -1, 0); nb[1] = ivec3(0, 1, 0); nb[2] = ivec3(0, 0, -1); nb[3] = ivec3(0, 0, 1); }
  else if (axis == 1) { nb[0] = ivec3(-1, 0, 0); nb[1] = ivec3(1, 0, 0); nb[2] = ivec3(0, 0, -1); nb[3] = ivec3(0, 0, 1); }
  else { nb[0] = ivec3(-1, 0, 0); nb[1] = ivec3(1, 0, 0); nb[2] = ivec3(0, -1, 0); nb[3] = ivec3(0, 1, 0); }
  int mine = wpick(p, SALT);
  uint pr = hash32(p, SALT ^ 0x7f4au);
  int pk[4]; bool move = false;
  for (int k = 0; k < 4; k++) { pk[k] = wpick(p + nb[k], SALT); if (pk[k] == mine && hash32(p + nb[k], SALT ^ 0x7f4au) > pr) move = true; }
  if (!move) return mine;
  for (uint s = 1u; s < 10u; s++) { int v = wpick(p, SALT + s); if (v != mine && v != pk[0] && v != pk[1] && v != pk[2] && v != pk[3]) return v; }
  return mine;
}
vec2 atlasUV(float tile, vec2 f) {
  float tc = mod(tile, cols), tr = floor(tile / cols), e = 0.0005;
  return vec2((tc + e + f.x * (1.0 - 2.0 * e)) / cols, 1.0 - (tr + 1.0 - e - f.y * (1.0 - 2.0 * e)) / rows);
}
// PIXEL-ART TEXTURE AVERAGING (Leif 2026-11-29: "where heavy detail turns into noise and aliasing, pixelate and average
// instead of anti-aliasing; the farther, the more pixelated"; "the ground is too busy to read"; "so noisy trees"). The atlas
// was sampled without mipmaps, so a block face farther than ~40 blocks picked one random texel of its 16 x 16 per screen
// pixel: shimmering noise. Here the tile is read as cells of 2^L texels (L from the screen footprint: about one cell per
// pixel), each cell the exact mean of the texels under it (the atlas mip level L, prefiltered once at load: one fetch).
// Cells are anchored to the texture, so a pixel's colour only changes where a cell edge crosses it: stable pixel art.
vec4 atlasPx(float tile, vec2 f, float L) {
  if (L < 0.5) return textureLod(atlas, atlasUV(tile, f), 0.0);
  // the atlas carries mipmaps (main.js); a level-L texel is the exact box mean of a 2^L x 2^L cell of one tile (tiles are
  // 16-aligned, levels <= 4 never mix tiles; fetched at the cell centre with nearest filtering). Transparent texels are
  // stored black, so the mean of the opaque ones (alpha-weighted) is rgb / a
  float c = exp2(L);
  vec2 cc = (floor(f * 16.0 / c) + 0.5) * c / 16.0;
  vec4 s = textureLod(atlas, atlasUV(tile, cc), L);
  return vec4(s.a > 1e-3 ? s.rgb / s.a : s.rgb, s.a);
}
float variantTile(int v) {
  vec4 t = floor(texelFetch(tileInfo, TI + ivec2(0, 1 + v / 2), 0) * 255.0 + 0.5);
  return (v % 2 == 0) ? t.r + t.g * 256.0 : t.b + t.a * 256.0;
}
#endif
${FLICKER_GLSL}
uniform sampler2D flickTex;   // flicker.js FlickerField: the light grid's flicker on an 8-block lattice (r flame, g magic)
void main() {
  // the geometric face normal, taken here before any discard: derivatives after a non-uniform discard are undefined, and a
  // zero cross (a sliver triangle, far canopies) normalised to NaN, which the glow spread into big black boxes
  vec3 gCr = cross(dFdx(vWorld), dFdy(vWorld)), gN = dot(gCr, gCr) > 1e-30 ? normalize(gCr) : vec3(0.0, 1.0, 0.0);
  float pxL = 0.0;   // atlasPx level: cells of 2^pxL texels, about one per screen pixel (texels per pixel from the world footprint, taken before any discard)
  { float tp = 16.0 * max(length(dFdx(vWorld)), length(dFdy(vWorld))); pxL = tp < 1.4 || pxAvgOn < 0.5 ? 0.0 : clamp(floor(log2(tp / 1.4)) + 1.0, 1.0, 4.0); }
  vec2 uv = vUv;
  float an = vAn;
  // translucent split (water builder): a group that holds both water and glass/portals draws its translucent buffer
  // twice - once as water (depth-writing, WATERONLY) and once as the rest (no depth write, NOWATER, after it), so
  // glass behind water is hidden and glass in front blends over it: no order-dependent artefacts between the two
#ifdef WATERONLY
  if (!(an > 1.5 && an < 2.5)) discard;
  // round 12: a water wall seen from inside the water from above it (the mesher closes the water against columns not loaded
  // yet: a pale line round the edge of the loaded sea, over the LOD sea's hand-over) is never visible from above: under water
  // (uw) the walls stay
  if (!gl_FrontFacing && abs(gN.y) < 0.3 && uw < 0.01 && cameraPosition.y > vWorld.y) discard;
#endif
#ifdef NOWATER
  if (an > 1.5 && an < 2.5) discard;
#endif
  vec4 lt = vLt; float sh = vSh;
  // cold-biome share at this column (worker.js tintGrid alpha: 128 + 127 x cold): snow on tops, snow shading; snowC = this texel is snow
  float cold = clamp((texelFetch(tintMap, ivec2(int(mod(floor(vWorld.x), 1024.0)), int(mod(floor(vWorld.z), 1024.0))), 0).a * 255.0 - 128.0) / 127.0, 0.0, 1.0), snowC = 0.0;
  float aoF = 1.0; vec3 Nf = vec3(0.0); float contact = 1.0; float skyS = -1.0; vec3 blkS = vec3(-1.0); vec2 hg = vec2(0.0);   // hg: texture height gradient (derived normal map); skyS / blkS: texel-smoothed light
#ifdef LV
  // block faces with a tile id: variant per block (weighted, re-rolled once against the -T1/-T2
  // neighbours), random rotation/flip on natural tops, tint and two-octave macro noise
  bool tiled = vTile < 65534.5;
  ivec3 N = ivec3(0, 1, 0); vec3 cellB = floor(vP0); int flags = 0, kind = 0; vec3 tintDef = vec3(1.0); bool iceT = false; bool barkT = false; bool oreT = false; bool driftT = false; bool cageT = false; vec3 barkMul = vec3(1.0);   // iceT: packed / blue ice (tileInfo kind bit 128)
  float ovTile = 0.0; vec2 fo = vec2(0.0); float tile_ = 0.0; vec2 f_ = vec2(0.0);   // tile_ / f_: the face's tile and in-tile coordinate (atlasPx)
  if (tiled || vSh < 0.001) {
    vec3 nc = cross(dFdx(vP0), dFdy(vP0)), n = dot(nc, nc) > 1e-30 ? normalize(nc) : gN;
    if (dot(n, cameraPosition - vP0) < 0.0) n = -n;
    vec3 a = abs(n);
    N = a.x > a.y && a.x > a.z ? ivec3(int(sign(n.x)), 0, 0) : a.y > a.z ? ivec3(0, int(sign(n.y)), 0) : ivec3(0, 0, int(sign(n.z)));
    cellB = floor(vP0 - vec3(N) * 0.5);
  }
  ivec3 T1 = N.x != 0 ? ivec3(0, 0, 1) : ivec3(1, 0, 0), T2 = N.y != 0 ? ivec3(0, 0, 1) : ivec3(0, 1, 0);
  if (tiled) {
    float tile = vTile;
    TI = ivec2(int(mod(vTile, 1024.0)), int(floor(vTile / 1024.0)) * 8);
    vec4 info = floor(texelFetch(tileInfo, TI, 0) * 255.0 + 0.5);
    CNT = int(info.r); flags = int(info.g); kind = int(info.b) & 63; iceT = (int(info.b) & 128) != 0; barkT = (int(info.b) & 64) != 0;
    vec4 r7 = texelFetch(tileInfo, TI + ivec2(0, 7), 0);
    tintDef = r7.rgb * 2.55;
    int r7a = int(floor(r7.a * 255.0 + 0.5)); oreT = (r7a & 128) != 0; driftT = (r7a & 64) != 0; cageT = (r7a & 32) != 0;
    ovTile = info.a + float(r7a & 31) * 256.0;   // overlay tile (grass side over dirt), 0 = none
    ivec3 ci = ivec3(cellB);
    // bark sides (kind bit 64, textures 2026-11-29, Leif: "make it procedural ... not similar patterns"): the variant, a
    // texel shift (u and v) and a colour drift are keyed by the trunk column and face, never by y, so the grain runs on
    // unbroken up a trunk (the bark tiles wrap at 16) and no two trunks or faces line up the same
    ivec3 cv = barkT && N.y == 0 ? ivec3(ci.x, N.x * 2 + N.z, ci.z) : ci;
    if (CNT > 1) {
      vec4 w0 = floor(texelFetch(tileInfo, TI + ivec2(0, 5), 0) * 255.0 + 0.5), w1 = floor(texelFetch(tileInfo, TI + ivec2(0, 6), 0) * 255.0 + 0.5);
      WT = float[8](w0.r, w0.g, w0.b, w0.a, w1.r, w1.g, w1.b, w1.a);
      WTOT = 0u; for (int i = 0; i < 8; i++) if (i < CNT) WTOT += uint(WT[i]);
      if (WTOT == 0u) WTOT = 1u;
      SALT = uint(variantTile(0)) * 0x9e37u;
      tile = variantTile(pickVariant(barkT && N.y == 0 ? cv + ivec3(0, ci.y * 8, 0) : cv, N.x != 0 ? 0 : N.y != 0 ? 1 : 2));   // bark: per block up (R307)
    }
    fo = fract(vUv);
    // top/bottom faces: quarter turns + mirror (orient 2: any of 8, orient 1: transpose only)
    vec2 f = fract(vUv);
    if (barkT && N.y == 0) {
      uint hb = hash32(cv, 0x3c6eu), ht = hash32(ivec3(ci.x >> 2, 7, ci.z >> 2), 0x1d2bu);
      f = fract(f + vec2(float(hb & 15u), 0.0) / 16.0);
      float dr = float(ht & 255u) / 255.0 - 0.5, wr = float((ht >> 8) & 255u) / 255.0 - 0.5;   // per-tree value and warm/cool drift
      barkMul = vec3(1.0 + dr * 0.18 + wr * 0.07, 1.0 + dr * 0.18, 1.0 + dr * 0.18 - wr * 0.09);
    }
    if ((flags & 6) != 0 && N.y != 0) {
      uint h = hash32(ci, 0x5bd1u);
      // textures.js pickOrient: rotate (u,v) -> (1-v, u) o&3 times, then mirror u if o&4
      int k = (flags & 2) != 0 ? int(h & 7u) : ((h & 1u) != 0u ? 5 : 0);
      for (int i = 0; i < 3; i++) if (i < (k & 3)) f = vec2(1.0 - f.y, f.x);
      if ((k & 4) != 0) f.x = 1.0 - f.x;
    }
    // leaves (foliage builder): every block mirrors its leaf texel grid in u and/or v by its own hash, on every face
    // (4 looks per tile), so a canopy never reads as one repeated tile
    if ((flags & 8) != 0) { uint hl = hash32(ci, 0x7f4au); if ((hl & 1u) != 0u) f.x = 1.0 - f.x; if ((hl & 2u) != 0u) f.y = 1.0 - f.y; }
    // portal surfaces (anim 4 ember, 5 void): the painted vortex turns about the tile centre and a second, counter-
    // turning copy drifts over it, both snapped to the tile's texels (pixel art in motion), with a slow breathing swirl
    // (Leif 2026-11-28: "never goofy; mysterious, slow") ember: a slow turn with a counter-turning second layer and a faint
    // breathing swirl; void: no spin at all, the nebula drifts imperceptibly and the stars come from the parallax field below
    if (an > 3.5 && an < 5.5) {
      if (an < 4.5) {
        float ang = time * 0.16, cs = cos(ang), sn = sin(ang);
        vec2 pf = f - 0.5; pf += 0.025 * sin(pf.yx * 7.0 + time * 0.9);
        vec2 f1 = fract(vec2(pf.x * cs - pf.y * sn, pf.x * sn + pf.y * cs) + 0.5 + time * vec2(0.012, 0.008));
        vec2 f2 = fract(vec2(pf.x * cs + pf.y * sn, -pf.x * sn + pf.y * cs) * 0.85 + 0.5 - time * vec2(0.008, 0.014));
        f = (floor(f1 * 16.0) + 0.5) / 16.0; fo = (floor(f2 * 16.0) + 0.5) / 16.0;             // fo: the second layer's texel (sampled below)
      } else {
        vec2 f1 = fract(f + time * vec2(0.004, 0.0025)), f2 = fract(f * 0.5 + 0.25 - time * vec2(0.002, 0.003));
        f = (floor(f1 * 16.0) + 0.5) / 16.0; fo = (floor(f2 * 16.0) + 0.5) / 16.0;
      }
    }
    uv = atlasUV(tile, f); tile_ = tile; f_ = f;
#ifndef MOBILE
    // derived normal map: height from texel luminance, gradient from the next texel in u and v (inside the
    // tile), so faces catch the light at grazing angles; near terrain on the high tiers only
    if (tier > 0.5 && vFog < 48.0) {
      float h0 = dot(textureLod(atlas, uv, 0.0).rgb, vec3(0.3, 0.59, 0.11));
      float hu = dot(textureLod(atlas, atlasUV(tile, vec2(min(f.x + 1.0 / 16.0, 0.999), f.y)), 0.0).rgb, vec3(0.3, 0.59, 0.11));
      float hv = dot(textureLod(atlas, atlasUV(tile, vec2(f.x, min(f.y + 1.0 / 16.0, 0.999))), 0.0).rgb, vec3(0.3, 0.59, 0.11));
      hg = vec2(hu - h0, hv - h0);
    }
#endif
  }
  if (vSh < 0.001) {
    vec3 org = floor(cellB / 16.0) * 16.0;
    LB = ivec3(vBase) + 2;
    ivec3 F = ivec3(cellB - org) + N;
    vec4 tv = floor(texelFetch(lightVol, LB + F, 0) * 255.0 + 0.5);
    vec4 tb = floor(texelFetch(lightVol, LB + F - N, 0) * 255.0 + 0.5);   // the block's own cell: its emission
    lt = vec4(floor(tv.r / 16.0), mod(tv.r, 16.0), floor(tv.g / 16.0), mod(tv.g, 16.0));
    lt.yzw = max(lt.yzw, vec3(mod(tb.r, 16.0), floor(tb.g / 16.0), mod(tb.g, 16.0)));
    lt /= 15.0;
    // texel AO: the four corner AO values of this cell face, bilinear at atlas-texel steps
    float q = (floor(fract(dot(vP0, vec3(T1))) * 16.0) + 0.5) / 16.0, w = (floor(fract(dot(vP0, vec3(T2))) * 16.0) + 0.5) / 16.0;
    float ao = mix(1.0, mix(mix(aoc(F, -T1, -T2), aoc(F, T1, -T2), q), mix(aoc(F, -T1, T2), aoc(F, T1, T2), q), w), aoK);
    float shade = N.y > 0 ? 1.0 : N.y < 0 ? 0.5 : N.x != 0 ? 0.62 : 0.8;
    sh = shade * ao; aoF = ao; Nf = vec3(N);
#ifndef MOBILE
    if (QT > 0.5 && vFog < 64.0) {   // near terrain only: far pixels are many and the detail is sub-pixel there (Classic+: cq)
      // smooth sky AND block light across the face: bilinear toward the neighbouring cells' light at atlas-texel steps
      // (pixel-art gradient instead of hard per-block steps; a torch's pool falls off smoothly in 1/16-block pixels);
      // solid neighbours take the centre value
      vec2 d = vec2(q, w) - 0.5;
      ivec3 o1 = d.x < 0.0 ? -T1 : T1, o2 = d.y < 0.0 ? -T2 : T2;
      vec4 va = floor(texelFetch(lightVol, LB + F + o1, 0) * 255.0 + 0.5), vb = floor(texelFetch(lightVol, LB + F + o2, 0) * 255.0 + 0.5), vc = floor(texelFetch(lightVol, LB + F + o1 + o2, 0) * 255.0 + 0.5);
      float s0 = lt.x, sa = va.b > 127.5 ? s0 : floor(va.r / 16.0) / 15.0, sb = vb.b > 127.5 ? s0 : floor(vb.r / 16.0) / 15.0, sc = vc.b > 127.5 ? (sa + sb) * 0.5 : floor(vc.r / 16.0) / 15.0;
      float fx = abs(d.x), fy = abs(d.y);
      skyS = mix(mix(s0, sa, fx), mix(sb, sc, fx), fy);
      vec3 b0 = lt.yzw, ba = va.b > 127.5 ? b0 : vec3(mod(va.r, 16.0), floor(va.g / 16.0), mod(va.g, 16.0)) / 15.0, bb = vb.b > 127.5 ? b0 : vec3(mod(vb.r, 16.0), floor(vb.g / 16.0), mod(vb.g, 16.0)) / 15.0;
      vec3 bc = vc.b > 127.5 ? (ba + bb) * 0.5 : vec3(mod(vc.r, 16.0), floor(vc.g / 16.0), mod(vc.g, 16.0)) / 15.0;
      blkS = mix(mix(b0, ba, fx), mix(bb, bc, fx), fy);
      // voxel contact shadow: march toward the key light through this section's occupancy (the light volume
      // holds the section plus 2 cells around it), from the texel's own position, 4 (high) or 8 (ultra) steps
      if (lt.x > 0.8 && dot(Nf, keyDir) > 0.0 && vFog < 40.0 && vibOn < 0.5) {   // the Vibrant path traces real shadows instead
        vec3 o = floor((vP0 - org) * 16.0) / 16.0 + 1.0 / 32.0 + Nf * 0.02;
        int steps = QT > 1.5 ? 8 : 4;
        for (int i = 1; i <= 8; i++) {
          if (i > steps) break;
          ivec3 cc = ivec3(floor(o + keyDir * (float(i) * 0.75)));
          if (any(lessThan(cc, ivec3(-2))) || any(greaterThan(cc, ivec3(17)))) break;
          if (texelFetch(lightVol, LB + cc, 0).b > 0.5) { contact = 0.0; break; }
        }
      }
    }
#endif
  }
#endif
#ifdef LV
  vec4 t = tiled && !(an > 3.5 && an < 5.5) ? atlasPx(tile_, f_, pxL) : textureLod(atlas, uv, 0.0);
  if (tiled && pxL > 0.5 && (flags & 8) != 0) t.a = t.a >= 0.5 ? 1.0 : 0.0;   // leaves: a cell is leaf or gap (majority), never a half-transparent smear
  if (barkT) t.rgb *= barkMul;
  if (driftT && tiled) {   // natural ground: a stable low-frequency tint drift keyed to the block's world xz (about 24-block cells, 6 levels per block, never a gradient)
    vec2 dq = vec2(cellB.x, cellB.z);
    float dn = vn(dq / 24.0, 0x7d1fu) * 0.65 + vn(dq / 8.0, 0x31a5u) * 0.35, dl = (floor(dn * 6.0) / 5.0 - 0.5) * 2.0;
    t.rgb *= vec3(1.0 + 0.045 * dl, 1.0 + 0.012 * dl, 1.0 - 0.04 * dl);
  }
#else
  vec4 t = textureLod(atlas, uv, 0.0);
#endif
#if defined(LV) && !defined(EW_SOLID)
  // leaves (foliage builder): ragged silhouettes. About half of a canopy's block corners are chipped (the corner is shared by
  // its blocks, so every face meeting there loses the same Manhattan notch of 2..6 texels): a crown's outline is never a
  // stack of cubes. Near, the notch is a real gap; far away the far-fill below closes it again (the mass stays).
  if (tiled && (flags & 8) != 0 && t.a >= 0.3) {
    vec2 fp = vec2(fract(dot(vP0, vec3(T1))), fract(dot(vP0, vec3(T2))));
    ivec3 cw = ivec3(cellB) + ivec3(greaterThan(N, ivec3(0))) + (fp.x > 0.5 ? T1 : ivec3(0)) + (fp.y > 0.5 ? T2 : ivec3(0));
    float ch = hf(cw, 0x51a7u);
    if (ch < 0.5) {
      vec2 tx = floor(fp * 16.0), dc = vec2(fp.x > 0.5 ? 15.0 - tx.x : tx.x, fp.y > 0.5 ? 15.0 - tx.y : tx.y);
      if (dc.x + dc.y < 2.0 + ch * 9.0) t.a = 0.0;
    }
  }
  // fast leaves far away: canopies keep their mass (the atlas has no mipmaps, so far gaps flicker); holes fill
  // with the darkest leaf tone (tinted below like the leaf). Near: real alpha-tested gaps.
  // far-fill ramps in by distance with a 4x4 ordered dither (16 -> 48 blocks; everywhere when leaves are 'fast'), so a
  // canopy never pops from cutout to solid; the fill is the tile's own darkest tone (two inner texels, darkened)
  if (tiled && (flags & 8) != 0 && t.a < 0.3) {
    // Leif 2026-11-29: "leaves look horrible and black and opaque": near canopies are ALWAYS see-through (fast leaves too),
    // the fill only closes far gaps, and it is a mid leaf tone (never near-black); an empty sample never fills
    float fillK = (leafFast > 0.5 ? 0.85 : 0.6) * smoothstep(24.0, 64.0, vFog);
    if (fillK > bayer4(gl_FragCoord.xy)) {
      vec4 d1 = textureLod(atlas, atlasUV(vTile, vec2(0.53, 0.47)), 0.0), d2 = textureLod(atlas, atlasUV(vTile, vec2(0.28, 0.72)), 0.0), d3 = textureLod(atlas, atlasUV(vTile, vec2(0.72, 0.22)), 0.0);
      float wa = step(0.3, d1.a) + step(0.3, d2.a) + step(0.3, d3.a);
      if (wa > 0.5) t = vec4((d1.rgb * step(0.3, d1.a) + d2.rgb * step(0.3, d2.a) + d3.rgb * step(0.3, d3.a)) / wa * 0.72, 1.0);
    }
  }
  // portal: the counter-turning second layer blended over the first (fo set above), a brighter, breathing eye
  if (an > 3.5 && an < 5.5 && tiled) {
    vec4 t2 = textureLod(atlas, atlasUV(vTile, fo), 0.0); t = mix(t, t2, an < 4.5 ? 0.35 : 0.3);
    t.a = max(t.a, t2.a) * (0.9 + 0.1 * sin(time * 0.7 + vP0.y * 1.3));   // a slow breath, never a flicker
    if (an > 4.5) {
      // the End (void portal, gateway columns too): a window onto deep space. The painted nebula sinks to a near-black
      // teal; six star layers hang at increasing depths behind the surface, each an endless hashed field (one lit texel
      // per cell: pixel stars, no tiling) read where the view ray reaches that depth, so the layers slide against each
      // other as you move (true parallax). Cyan, violet, warm and white specks, deeper layers dimmer, a slow twinkle.
      vec3 Vd = normalize(vP0 - cameraPosition); float ct = max(abs(dot(Vd, vec3(N))), 0.25);
      vec3 star = vec3(0.0);
      for (int i = 0; i < 6; i++) {
        float fi = float(i), depth = 0.6 + fi * fi * 0.45, cs = 0.35 + fi * 0.22;   // cells grow with depth: sparser far fields
        vec3 q = vP0 + Vd * (depth / ct);
        vec2 lp = vec2(dot(q, vec3(T1)), dot(q, vec3(T2))) + vec2(time * (0.01 + fi * 0.004), fi * 7.3);
        vec2 cell = floor(lp / cs), h = vec2(hash1(cell + fi * 13.1), hash1(cell * 1.7 + fi * 3.3));
        vec2 tx = floor(lp * 16.0), sx = floor(cell * cs * 16.0 + h * (cs * 16.0 - 1.0));
        if (tx == sx && hash1(cell + 0.5 + fi) < 0.55) {
          float b = (0.35 + 0.65 * hash1(cell - fi)) / (1.0 + fi * 0.45);
          vec3 col = h.x < 0.2 ? vec3(0.5, 1.0, 0.9) : h.x < 0.35 ? vec3(0.75, 0.55, 1.0) : h.x < 0.45 ? vec3(1.0, 0.85, 0.6) : vec3(0.85, 0.95, 1.0);
          star += col * b * (0.8 + 0.2 * sin(time * 1.3 + h.y * 6.28));
        }
      }
      t.rgb = t.rgb * vec3(0.35, 0.5, 0.5) + vec3(0.004, 0.02, 0.022) + star * 0.9; t.a = max(t.a, 0.96);
      // gateway beam: the standing column's sides (a void portal pool has only tops) carry sparse motes rising slowly
      if (N.y == 0) { float yy = floor(vP0.y * 16.0 - time * 5.0); float mote = step(0.9, hash1(vec2(yy, floor(dot(vP0, vec3(T1)) * 16.0)))); t.rgb += vec3(0.55, 0.9, 0.85) * mote * 0.45 + vec3(0.02, 0.06, 0.06); }
    }
  }
#endif
#ifndef EW_SOLID
  // The opaque material (define EW_SOLID; never OPAQUE: three.js itself defines OPAQUE for every non-transparent material, which compiled the cutout material without its discard: the black foliage bug) compiles with no discard at all: its faces (cubes, solid boxes, lava) never have
  // alpha below 1, and a shader that can discard disables early hidden-surface removal on tile GPUs (Apple M1), so every
  // overdrawn layer ran this whole shader. Columns dithering in use the FADE twin (opaqueFade) for FADE_MS, then swap back.
#if defined(FARLEAF) && defined(LV)
  // round 12: leaves in the far pass (ring patches, far sites: lod/fardraw.js) as solid crowns. Their texture holes (a texel per
  // ~0.1-0.5 far pixel there) left a patch's tree crowns see-through after the far pass's area filter: trees that read as
  // half-faded ghosts until the chunks came. A hole takes a dark inner-leaf tone (tinted and lit as the leaf).
  if (farLeaf > 0.5 && tiled && (flags & 8) != 0 && t.a < 0.5) t = vec4(0.16, 0.2, 0.1, 1.0);
#endif
  if (t.a < 0.08) discard;
#ifdef LV
  // swaying cross plants the particle plant field (grassfield.js) draws in this column are not drawn here (foliage
  // builder): the field's per-column plant texels say which cells it covers; its far edge cross-fades by the same dither
#ifndef WATERONLY
  if (plantR > 0.0 && !tiled && an < 1.5 && vFog < plantR) {
    ivec2 pc = ivec2(mod(floor(vP0.xz), plantS)) * ivec2(4, 1);
    vec4 q0 = floor(texelFetch(plantTex, pc, 0) * 255.0 + 0.5), q1 = floor(texelFetch(plantTex, pc + ivec2(1, 0), 0) * 255.0 + 0.5);
    vec4 q2 = floor(texelFetch(plantTex, pc + ivec2(2, 0), 0) * 255.0 + 0.5), q3 = floor(texelFetch(plantTex, pc + ivec2(3, 0), 0) * 255.0 + 0.5);
    float cyP = floor(vP0.y - 0.002), sb = q1.b * 256.0 + q1.a - 32768.0, ha = q3.r * 256.0 + q3.g - 32768.0;
    bool cov = (q0.r + q0.g > 0.0 && cyP >= sb && cyP < sb + mod(q0.b, 16.0)) || (q2.r + q2.g > 0.0 && cyP <= ha && cyP > ha - q2.b);
    // a still cross plant (mushrooms) has no sway flag: only a modelled stack's cells (plantmodels.js, flag 16) and only
    // fragments strictly inside the cell (a neighbour's cube face lies on the cell boundary)
    if (an < 0.5) { vec3 fp = fract(vP0); cov = cov && q0.b > 15.5 && min(min(fp.x, fp.z), min(1.0 - max(fp.x, fp.z), min(fp.y, 1.0 - fp.y))) > 0.004; }
    if (cov && bayer4(gl_FragCoord.xy) > smoothstep(plantR * 0.8, plantR, vFog)) discard;
  }
  // leaf blocks are drawn by the particle leaf field (leaffield.js, Leif 2026-11-29: "no block leaves should be rendered"):
  // their cube faces are never drawn here in the chunk columns it covers (leafCov: 128 x 128 toroidal chunk slots, set exactly
  // while a leaf band draws that column), at any distance; uncovered columns (over its budget, field off) keep their faces
  if (leafFR > 0.0 && tiled && (flags & 8) != 0) {
    if (texelFetch(leafCov, ivec2(mod(floor(cellB.xz / 16.0), 128.0)), 0).r > 0.5) discard;
  }
#endif   // WATERONLY
#endif
#endif
#ifdef DEPTHONLY
  gl_FragColor = vec4((an > 1.5 && an < 2.5) ? 1.0 : 0.0, 0.0, 0.0, 1.0); return;   // Vibrant prepass: depth (real sway, leaf cutouts) + a water mask in R
#endif
  // chunk hand-over from the LOD: a new column dithers in over fadeS (4x4 ordered dither, pixel-art)
#ifdef FADE
  if (vBorn > 0.0) {
    float fa = (time - vBorn) / fadeS;
    if (fa < 1.0) {
      ivec2 q = ivec2(gl_FragCoord.xy) & 3;
      int bi = q.x + q.y * 4;
      float th = (float((bi == 0 ? 0 : bi == 1 ? 8 : bi == 2 ? 2 : bi == 3 ? 10 : bi == 4 ? 12 : bi == 5 ? 4 : bi == 6 ? 14 : bi == 7 ? 6 : bi == 8 ? 3 : bi == 9 ? 11 : bi == 10 ? 1 : bi == 11 ? 9 : bi == 12 ? 15 : bi == 13 ? 7 : bi == 14 ? 13 : 5)) + 0.5) / 16.0;
      if (fa < th) discard;
    }
  }
#endif
#if defined(LV) && !defined(EW_SOLID)
  if (grassR > 0.0 && !tiled && an > 0.001 && an < 1.5) {
    float tl = floor(vUv.x * cols) + floor((1.0 - vUv.y) * rows - 0.001) * cols;
    ivec2 TB = ivec2(int(mod(tl, 1024.0)), int(floor(tl / 1024.0)) * 8);
    if ((int(floor(texelFetch(tileInfo, TB, 0).g * 255.0 + 0.5)) & 16) != 0
        && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > smoothstep(grassR * 0.6, grassR, vFog)) discard;
  }
#endif
  // water takes its biome's classic colour (warm seas turquoise, cold ones deep blue, swamps grey-green),
  // blended over ~32 blocks like the grass tint
  if (an > 1.5 && an < 2.5) t.rgb *= pow(texelFetch(tintMap, ivec2(int(mod(floor(vWorld.x), 1024.0)), 1024 + int(mod(floor(vWorld.z), 1024.0))), 0).rgb * 2.0, vec3(2.2));   // display ratio -> linear
  // depth colour (engine vWater.y: 0..15+ blocks): turquoise shallows over sand, navy deep water, more opaque
  if (an > 1.5 && an < 2.5) {
    // Beer-Lambert absorption through the column below (vWater.y: 0..15+ blocks): red dies first, then green, so
    // the shallows stay clear turquoise over sand and the colour builds to navy with depth; alpha follows it
    // (floor and caustics show through a few blocks of water, the deep is near opaque)
    float dm = vWater.y * 15.0;
    vec3 absorb = exp(-vec3(0.55, 0.19, 0.08) * dm);
    t.rgb = mix(t.rgb * vec3(1.3, 1.5, 1.2), vec3(0.05, 0.16, 0.42) * (1.0 - absorb) + t.rgb * absorb, smoothstep(0.0, 0.5, vWater.y));
    t.a = clamp(0.5 + 0.75 * (1.0 - absorb.g), 0.5, 0.98);   // never below half: water always reads (Leif 2026-11-29)
  }
#ifdef LV
  if (tiled) {
    // tint: grass/foliage = the tile's tint x the climate ratio of this block; fixed species tint as is;
    // pixels with alpha 254 are marked "do not tint" (flowers etc.)
    bool keep = abs(t.a * 255.0 - 254.0) < 0.5;
    if (keep) t.a = 1.0;
    vec3 tm = kind == 1 || kind == 2 ? tintDef * texelFetch(tintMap, ivec2(mod(cellB.x, 1024.0), mod(cellB.z, 1024.0)), 0).rgb * 2.0 : kind == 3 ? tintDef : vec3(1.0);
    tm = pow(tm, vec3(2.2));   // tints are display-space ratios; the texture is linear here
    // leaves (foliage builder): every tree its own tone. Value noise over ~5 blocks (a crown stays one tone, the next tree
    // differs): warmer / yellower against cooler / bluer, a little lighter or darker; never a per-block speckle
    if ((flags & 8) != 0) {
      float hv = cfn(cellB.xz / 5.3 + cellB.y * 0.07 + 11.0) * 2.0 - 1.0;
      tm *= vec3(1.0 + 0.16 * hv, 1.0 + 0.04 * hv, 1.0 - 0.14 * hv) * (0.9 + 0.18 * cfn(cellB.xz / 3.7 + cellB.y * 0.1 + 4.0));
    }
    if (ovTile > 0.5) {
      // overlay over the (untinted) base: alpha > 200 = tinted grass, 44..96 = untinted shadow lip
      vec4 o = textureLod(atlas, atlasUV(ovTile, fo), 0.0);
      if (pxL > 0.5) o.rgb = atlasPx(ovTile, fo, pxL).rgb;   // far: the cell's mean colour; the alpha keeps its meaning (the overlay kind) from the texel itself
      float oa = o.a * 255.0;
      if (oa > 200.0) t.rgb = o.rgb * tm;
      else if (oa >= 44.0 && oa <= 96.0) t.rgb = mix(t.rgb, o.rgb, o.a);
    } else if (!keep) t.rgb *= tm;
    // macro variation: two octaves of block-stepped value noise at 11 and 37 blocks (no common period with 16)
    float m = (vn(cellB.xz / 11.0 + cellB.y * 0.13, 11u) - 0.5) * 0.10 + (vn(cellB.xz / 37.0, 37u) - 0.5) * 0.16;
    t.rgb *= vec3(1.0 + m * 1.3, 1.0 + m, 1.0 + m * 0.7);
    if ((flags & 128) != 0) {
      // snow (Leif 2026-11-29: "snow looks like shit"): a crisp near-white albedo that keeps the painted texel pattern as
      // soft blue-grey ripples (never a flat grey), the macro noise only whispers on it
      float sl = dot(t.rgb, vec3(0.3, 0.59, 0.11));
      t.rgb = mix(vec3(0.70, 0.78, 0.92), vec3(0.93, 0.95, 0.99), smoothstep(0.35, 0.85, sl));
      snowC = 1.0;
    } else if (cold > 0.25 && N.y > 0 && !(an > 1.5 && an < 2.5)) {
      // snow settles on leaves, roofs and every open top in cold biomes (tint-map alpha: the worker's cold-biome share):
      // whole texels, a ragged pixel edge where the cover thins, open sky only
      float cov = smoothstep(0.25, 0.8, cold) * smoothstep(0.82, 0.97, lt.x) * ((flags & 8) != 0 ? 0.9 : 1.0);
      vec2 tq = floor(vec2(dot(vP0, vec3(T1)), dot(vP0, vec3(T2))) * 8.0);   // 2x2 texel features (Leif 2026-12-01: "one-pixel snow features too noisy, try 2x2")
      float h = hf(ivec3(int(tq.x), int(tq.y), int(cellB.y)), 0x5a0fu);
      if (h < cov * 1.15 - 0.1) { float v = hf(ivec3(int(tq.x), int(tq.y), 7), 0x2b1du); t.rgb = mix(vec3(0.74, 0.81, 0.93), vec3(0.93, 0.95, 0.99), step(0.25, v) * (0.6 + 0.4 * v)); snowC = 1.0; }
    } else if (cold > 0.25 && N.y == 0 && (flags & 8) != 0 && lt.x > 0.8) {
      // a crown's sides: a ragged rim of snow along the top texel rows
      float fy = fract(vP0.y), tx = floor(dot(vP0, vec3(T1)) * 16.0);
      float lip = 1.0 - (1.0 + floor(hf(ivec3(int(tx), int(cellB.y), int(cellB.x + cellB.z)), 0x77e1u) * 3.0)) / 16.0;
      if (fy > lip && smoothstep(0.25, 0.8, cold) > 0.4) { t.rgb = vec3(0.86, 0.9, 0.97); snowC = 1.0; }
    }
  }
#endif
  // ---- HDR light, linear radiance (textures decode sRGB in hardware) ----
  // brightness option: classic-style lift of the dark end of the light levels
  lt = mix(lt, 1.0 - (1.0 - lt) * (1.0 - lt) * (1.0 - lt), bright * 0.55 * softLight);
  float skyL = skyS >= 0.0 ? skyS : lt.x;
  float skyV = skyL * skyL; skyV *= skyV;                     // sky visibility: occlusion matters (shade and interiors darker; ^4 since the contrast pass: a room lit by its door reads dark)
  vec3 blk = blkS.x >= 0.0 ? blkS : lt.yzw;   // texel-smoothed block light where the smoothing ran (QT > 0, near)
  // the surface point snapped to the texture's texel grid on the face plane: all local light resolves in crisp
  // 1/16-block pixels (no smooth circles)
  if (Nf == vec3(0.0)) { Nf = gN; if (dot(Nf, cameraPosition - vWorld) < 0.0) Nf = -Nf; }
  vec3 an3 = abs(Nf), axisN = step(vec3(max(an3.y, an3.z), max(an3.x, an3.z), max(an3.x, an3.y)), an3);
  vec3 pT = mix(floor(vWorld * 16.0 + 1e-3) / 16.0 + 1.0 / 32.0, vWorld, axisN);
#ifdef EW_VIBRANT
  bool vibL = vibOn > 0.5 && vFog < 40.0 && !(an > 1.5 && an < 2.5);
  vec3 traced = vec3(0.0); bool anyL = false;
  if (heldLight.w > 0.0) {
    float hd = distance(pT, heldLight.xyz), h = clamp(1.0 - hd / heldLight.w, 0.0, 1.0);
    if (vibL && lightOn > 0.5 && h > 0.0) anyL = true;   // traced at low resolution (vibLights below)
    else blk = max(blk, heldLightColor * h);
  }
  if (vibL && lightOn > 0.5) {
    for (int i = 0; i < 32; i++) { if (float(i) >= pLightN) break; if (distance(pT, pLights[i].xyz) < pLights[i].w) { anyL = true; break; } }
    if (anyL) traced = vibLights(vFog);
  }
#else
  vec3 traced = vec3(0.0); bool anyL = false;
  if (heldLight.w > 0.0) {
    float hd = distance(pT, heldLight.xyz), h = clamp(1.0 - hd / heldLight.w, 0.0, 1.0);
    blk = max(blk, heldLightColor * h);
  }
#endif
  // colour by temperature (light.js: torches ~1900 K amber, lanterns ~2500 K, lava deep orange), never by a
  // per-channel curve: the grid carries perceptual (sRGB-like) levels, and the flood takes one level per step from
  // every channel alike, so a torch's tail would starve to pure red. Every channel lost the same amount, so add it
  // back toward a warm dim neutral (dim light desaturates in the eye), decode the chroma to linear (2.2), and put the
  // falloff curve on the intensity only (a 3.4 power on the channels pushed every warm light to red: Leif 2026-11-29)
  float bmax = max(blk.r, max(blk.g, blk.b));
  vec3 chroma = blk + (1.0 - bmax) * vec3(1.0, 0.92, 0.82);   // the full loss back (0.6 let green starve first: a torch tail went pink-red at ~8 blocks); the hue holds, then fades to warm neutral
  chroma = pow(chroma / max(chroma.r, max(chroma.g, chroma.b)), vec3(2.2));
  // inverse-square-like falloff; faint levels (glowing plants, a torch's far tail) keep a soft tinted pool
  // ominous caves (Leif): small warm pools that fall off fast - bright within ~5-7 blocks of a torch, near-black by
  // ~10 (light levels for spawning are untouched; this is only the shading curve); faint glowing plants keep a pool
  blk = chroma * mix(pow(bmax, 3.4), bmax * 0.3, (1.0 - smoothstep(0.1, 0.45, bmax)) * softLight * 0.5);
  // flames flicker (flicker.js): band-limited noise, each 8-block cell its own phase (neighbouring lights never pulse
  // in sync), flames by warmth, cool magic light only breathes
  vec2 fq = texture2D(flickTex, (vWorld.xz * 0.125 + 0.5) / 16.0).rg * 0.8 + 0.6;   // flicker.js FIELD_CELL 8, FIELD_N 16
  vec3 bl = torchLight * blk * mix(fq.g, fq.r, smoothstep(0.15, 0.6, chroma.r - chroma.b));
  // face normal: from the light volume path, else the geometry
  if (Nf == vec3(0.0)) { Nf = gN; if (dot(Nf, cameraPosition - vWorld) < 0.0) Nf = -Nf; }
#ifdef LV
  vec3 Nl = Nf; if (hg != vec2(0.0)) Nl = normalize(Nf - (vec3(T1) * hg.x + vec3(T2) * hg.y) * 1.6);   // bumped normal for the key light
#else
  vec3 Nl = Nf;
#endif
  float kd = (an > 0.5 && an < 1.5) ? 0.6 : max(dot(Nl, keyDir), 0.0);   // swaying plants: soft wrap light
  float sunVis = smoothstep(0.8, 1.0, skyL) * contact;                   // open sky = in the sun; covered = shade
  // Vibrant: real shadows from the voxel ray march within the volume (64 blocks); the sky-light mask beyond
#ifdef EW_VIBRANT
  bool vib = vibOn > 0.5 && vFog < 60.0;
  if (vib) sunVis = mix(vibShadow(vFog), sunVis, smoothstep(48.0, 60.0, vFog)) * smoothstep(0.05, 0.35, skyL);
#else
  bool vib = false;
#endif
  // cloud shadows drifting over the land: the cloud cell above this point along the sun, hard pixel edges
  if (cshadow > 0.0 && QT > 0.5 && vFog < 160.0 && keyDir.y > 0.05 && vWorld.y < cy && !(an > 1.5 && an < 2.5)) {   // high tiers, near only   // not on water (cost at sea)
    vec2 cp = vWorld.xz + keyDir.xz / keyDir.y * (cy - vWorld.y);
    sunVis *= 1.0 - cshadow * cloudCover(cp, ccover);   // the live weather field (sky.js CLOUD_FIELD): soft-edged shadows of the volumetric deck
  }
#ifdef LV
  if ((flags & 8) != 0) {   // leaves: sun filters through the canopy, no solid shadow; crown shading: the covered inside and underside of a crown go darker (foliage builder)
    if (!vib) sunVis = smoothstep(0.35, 1.0, skyL);
    t.rgb *= mix(0.8, 1.0, smoothstep(0.15, 0.95, skyL));   // a crown's covered inside a little darker, never black
  }
  // canopy dapples (living forest, Leif 2026-11-29 "alive and breathing"): without Vibrant's traced leaf shadows a floor
  // under a crown is flat shade; give it drifting sun flecks: value noise on a 1/8-block grid that sways with the gusts
  if (!vib && (flags & 8) == 0 && N.y > 0 && vFog < 56.0 && keyDir.y > 0.08 && skyL > 0.45 && skyL < 0.97 && an < 0.5) {
    vec2 q = floor(vP0.xz * 8.0) / 8.0;
    vec2 sw = windDir * (sin(time * 0.9 + dot(q, vec2(0.11, 0.17))) * 0.35 + sin(time * 2.3 + q.x * 0.3) * 0.08) * (0.5 + windStr);
    float fl = vn(q * 0.9 + sw + vec2(time * 0.03, 0.0), 0x51u) * 0.65 + vn(q * 2.1 - sw * 1.6, 0x93u) * 0.35;
    float k = 1.0 - smoothstep(48.0, 56.0, vFog);
    sunVis = mix(sunVis, sunVis * 0.45 + smoothstep(0.6, 0.68, fl) * 0.8 * contact, k);
  }
#endif
#ifdef EW_VIBRANT
  vec3 giM = vib && giOn > 0.5 && !(an > 1.5 && an < 2.5) ? mix(vibGI(vFog), vec3(1.0), smoothstep(48.0, 60.0, vFog)) : vec3(1.0);   // Vibrant: voxel AO + bounce tint
  // Vibrant: near the traced lights the light grid only fills in (its flood goes round corners: a soft bounce),
  // the traced lights give the direct, shadowed, pixel-resolved light
  if (anyL) bl = max(bl * 0.3, traced);   // each traced light carries its own flicker (render/vibrant/lights.js)
#else
  vec3 giM = vec3(1.0);
#endif
  // Vibrant GI: inside the probe window the classic light grid is gone from the picture: ambient = the probes'
  // irradiance (sky, sun bounce, emitters' bounce, multi-bounce), direct = the sun (voxel shadows) and the traced
  // lights (every light block within ~24 blocks, shadowed); the grid stays for gameplay only
  // snow (Leif 2026-11-29: "better snow"): bright, unsaturated surfaces in cold biomes read as snow - soft wrap lighting
  // (drifts never go flat black on the shade side), a cool blue cast in the shade, and sparkle on the sunlit tops below
  float snowy = 0.0;
  { float lum = dot(t.rgb, vec3(0.299, 0.587, 0.114)), sat0 = max(t.rgb.r, max(t.rgb.g, t.rgb.b)) - min(t.rgb.r, min(t.rgb.g, t.rgb.b));
    snowy = max(snowC, max(snowK, cold) * smoothstep(0.62, 0.8, lum) * (1.0 - smoothstep(0.05, 0.14, sat0)) * (an < 0.5 || (an > 2.5 && an < 7.5) ? 1.0 : 0.0)); }
  // snow scatters: soft wrap light (drifts never go flat on the shade side), side faces lifted toward the top's level,
  // and the shade side takes the sky's cool blue (blue shadows), never a neutral grey
  if (snowy > 0.001) { kd = mix(kd, 0.4 + 0.6 * max(dot(Nl, keyDir), 0.0), snowy * 0.75); sh = mix(sh, 0.55 + 0.45 * sh, snowy * 0.6); }
  vec3 ambL = skyLight * skyV * sh * giM * mix(vec3(1.0), vec3(0.74, 0.88, 1.28), snowy);
#ifdef EW_VIBRANT
  vec3 pw = abs(pT - (probeMin + vec3(16.0, 8.0, 16.0)) * 2.0);
  float gIn = probeOn > 0.5 && vib ? (1.0 - smoothstep(24.0, 30.0, max(pw.x, pw.z))) * (1.0 - smoothstep(10.0, 14.0, pw.y)) : 0.0;
  if (gIn > 0.0) { ambL = mix(ambL, probeIrr(pT, Nf) * (0.8 + 0.2 * sh) * giM, gIn); bl = mix(bl, anyL ? traced : vec3(0.0), gIn); }
#endif
  vec3 light = ambL + keyRad * kd * sunVis * aoF + bl * aoF + ambient * sh;
  // night (art-reference gap list, Leif 192303-988 "why is the mountain black"): open ground keeps a blue-violet sky fill
  // and a moonlit rim on edges and slopes seen side-on (never flat ground at a grazing angle), so silhouettes read at night
  // instead of crushing to black; caves stay dark
  { float nightK = clamp(1.0 - daylight * 1.6, 0.0, 1.0) * skyV;
    if (nightK > 0.0) { float rimV = pow(1.0 - abs(dot(Nf, normalize(cameraPosition - vWorld))), 3.0) * (1.0 - smoothstep(0.4, 0.8, abs(Nf.y)));
      light += (vec3(0.035, 0.04, 0.09) * (0.55 + 0.45 * sh) + keyRad * rimV * 0.35) * nightK * aoF; } }
  // cave floor: never pitch black - a faint cool light so rock shapes still read
  light = max(light, vec3(0.6, 0.7, 1.0) * mix(0.004, 0.02, bright) * softLight);
  light = max(light, skyLight * 0.5 * uw);   // under water by day the reef reads 20-30 blocks out
  // wet ground and puddles: exposed top faces darken and pick up a sky sheen; low patches (pixel noise on the
  // block grid) become puddles with ripple rings while it rains
  float puddle = 0.0;
  if (wet > 0.01 && Nf.y > 0.5 && skyL > 0.93 && !(an > 1.5 && an < 2.5)) {
    vec2 pq = floor(vWorld.xz * 4.0) / 4.0;
    float pn = fract(sin(dot(floor(pq / 3.0), vec2(127.1, 311.7))) * 43758.5453) * 0.6 + fract(sin(dot(floor(pq * 0.5), vec2(269.5, 183.3))) * 43758.5453) * 0.4;
    puddle = smoothstep(0.72 - wet * 0.25, 0.8 - wet * 0.25, pn) * wet;
    t.rgb *= mix(1.0, 0.62, wet * 0.7) * mix(1.0, 0.75, puddle);
  }
#ifdef LV
  // leaves: light scatters through a canopy, so the faces seen through its gaps (a crown's inside) never go black
  // (foliage builder; Leif 2026-11-29: "leaves look horrible and black"): a floor of the sky's light plus a little sun
  if ((flags & 8) != 0) light = max(light, skyLight * 0.45 + keyRad * 0.14 * max(keyDir.y, 0.0));
#endif
  // evil zones (sky.js EVIL_GLSL): the ground goes dark, cold and drained; holy ground warms a little
  { vec2 ev = evilAt(vWorld.xz); if (ev.x + ev.y > 0.002) { vec3 alb = t.rgb; evilShade(ev, alb, light); t.rgb = alb; } }
  // bark (round 15; Leif 11-30 / 12-01 "logs look grey, foreground/background colour differs too much"): leaves keep a
  // scatter floor, trunks in the shade fell to the blue sky fill and read grey-violet next to them; a trunk shares the
  // canopy's warm bounce (sky-visible only, so caves and night stay dark) and its texels keep a little more chroma
#ifdef LV
  if (barkT) { light = max(light, skyLight * vec3(1.0, 0.84, 0.62) * 0.3 * skyL * skyL * daylight);
    float bl2 = dot(t.rgb, vec3(0.299, 0.587, 0.114)); t.rgb = max(vec3(0.0), mix(vec3(bl2), t.rgb, 1.2)); }
#endif
  vec3 c = t.rgb * light;
  if (snowy > 0.001 && Nf.y > 0.5 && sunVis > 0.2) {   // snow sparkle: a few texels glint toward the sun, twinkling with the step
    vec3 Rv = reflect(normalize(vWorld - cameraPosition), Nf); float sp = pow(max(dot(Rv, keyDir), 0.0), 18.0);
    // stable (Leif 2026-11-29: "these white dots are so noisy, they should be stable effects ... good while you're moving
    // but not when you're stationary"; "this glimmer effect is just weird"): no time term, a glint only lights where the
    // sun's mirror direction meets it, so it moves with you and holds still when you stand; by day, near, and softer
    vec3 tp = floor(vWorld * 8.0); float tw = fract(sin(dot(tp, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    c += keyRad * sunVis * snowy * clamp(daylight * 2.0 - 0.6, 0.0, 1.0) * (1.0 - smoothstep(16.0, 32.0, vFog)) * (step(0.985, tw) * sp * 1.1 + sp * 0.08);
  }
  if (puddle > 0.0) {
    vec3 Vd = normalize(vWorld - cameraPosition), Rr = reflect(Vd, vec3(0.0, 1.0, 0.0));
    float fr = 0.04 + 0.96 * pow(1.0 - max(-Vd.y, 0.0), 5.0);
    vec2 cell = floor(vWorld.xz * 2.0); float ph = fract(time * 0.8 + fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453));
    float ring = step(abs(length(fract(vWorld.xz * 2.0) - 0.5) - ph * 0.45), 0.03) * (1.0 - ph) * wet;
    c = mix(c, skyAtW(Rr), fr * puddle * 0.8) + vec3(ring * 0.15) * skyLight;
  }
#ifdef LV
  // leaves: sunlight through the canopy when looking toward the sun
  if ((flags & 8) != 0) {
    float back = pow(max(dot(normalize(vP0 - cameraPosition), keyDir), 0.0), 6.0) * skyL;
    c += t.rgb * keyRad * vec3(1.0, 0.95, 0.7) * back * 0.5;
  }
  // valuables (gold, azurite, skycrystal ... blocks; tileInfo flag 32): a specular sheen toward the key light and
  // pixel glints that twinkle (HDR, so they bloom instead of clipping)
  // polished / smooth / glazed / metal blocks (tileInfo flag 64): a soft specular sheen toward the key light
  if ((flags & 64) != 0) { vec3 Rp = reflect(normalize(vP0 - cameraPosition), Nl);
#ifdef EW_VIBRANT
    if (vibOn > 0.5 && vFog < 24.0) { vec4 tr = traceRefl(vP0 + Nf * 0.02, Rp); c += tr.rgb * tr.a * 0.18; }   // polished / metal: a faint traced reflection
#endif
    c += keyRad * pow(max(dot(Rp, keyDir), 0.0), 32.0) * 0.35 * sunVis + skyLight * pow(1.0 - max(dot(-normalize(vP0 - cameraPosition), Nf), 0.0), 4.0) * 0.12; }
  if ((flags & 32) != 0) {
    vec3 Rv = reflect(normalize(vP0 - cameraPosition), Nf);
    float sp = pow(max(dot(Rv, keyDir), 0.0), 24.0);
    vec3 tp = floor(vP0 * 16.0);
    float tw = fract(sin(dot(tp, vec3(12.9898, 78.233, 37.719)) + floor(time * 3.0 + hf(ivec3(tp), 7u) * 3.0)) * 43758.5453);
    c += t.rgb * keyRad * (sp * 1.6 + step(0.985, tw) * 3.0 * (0.3 + sp)) * sunVis + t.rgb * skyLight * step(0.99, tw) * 1.5;
  }
  // ores must shine (Leif 12-01 "ores must shine"): only the ore texels glint, never the rock round them. The mask is the
  // texel itself (textures.js exposes no ore mask): the vein ramps are coloured or near white, the host rock is grey.
  // A sheen toward the sun, a body of the local light, and single texels that twinkle (HDR, so they bloom)
  if (oreT) {
    float omx = max(t.r, max(t.g, t.b)), ochr = omx - min(t.r, min(t.g, t.b)), olm = dot(t.rgb, vec3(0.299, 0.587, 0.114));
    float om = max(smoothstep(0.16, 0.3, ochr), smoothstep(0.6, 0.8, olm)) * step(0.5, t.a);
    if (om > 0.0) {
      vec3 Rv = reflect(normalize(vP0 - cameraPosition), Nf);
      float sp = pow(max(dot(Rv, keyDir), 0.0), 20.0);
      vec3 tp = floor(vP0 * 16.0);
      float tw = fract(sin(dot(tp, vec3(12.9898, 78.233, 37.719)) + floor(time * 2.0 + hf(ivec3(tp), 7u) * 4.0)) * 43758.5453);
      c += t.rgb * om * (0.3 * light + keyRad * sunVis * (sp * 1.8 + step(0.93, tw) * 1.2) + (skyLight * skyV + bl) * step(0.93, tw) * 1.0);
    }
  }
  // caustics: drifting light lines on the tops of blocks under the sea (sky light dimmed by water above,
  // below sea level), stepped to 1/8 block so they stay pixel-art
  if (N.y >= 0 && (vP0.y < SEA - 0.5 || uw > 0.2) && lt.x > 0.15 && lt.x < 0.97) {
    // caustics from the same wave field as the surface above (bright where the refracted light converges), projected
    // along the sun onto floors and, weaker, onto walls; smooth and drifting with the wind (water builder); when the
    // camera is under water (uw) they shimmer on everything near, lakes above sea level included
    vec2 q = vP0.xz + keyDir.xz * 0.6 + vec2(0.0, vP0.y * 0.3);
    vec2 c1 = texture2D(waterN, (q + time * (windDir * 0.45 + vec2(0.3, 0.1))) / 9.0).rg, c2 = texture2D(waterN, (q * vec2(0.8, 1.1) - time * vec2(0.25, 0.45)) / 6.5).rg;
    float conv = smoothstep(0.6, 0.92, 1.0 - length(c1 + c2 - 1.0) * 2.2);
    c += t.rgb * keyRad * conv * lt.x * (N.y > 0 ? 0.9 : 0.45) * (1.0 + 0.8 * uw);
  }
#endif
  if (an > 6.5 && an < 7.5) {
    // a dim emitter (candles, glowing ores, crystals, glow moss; worker anim 7): only its bright, saturated texels
    // glow (the flame, the gems), the wax and the stone stay lit surfaces; breathing / flickering per block
    float mx = max(t.r, max(t.g, t.b)), gm = smoothstep(0.35, 0.8, mx) * smoothstep(0.12, 0.4, mx - min(t.r, min(t.g, t.b)));
    if (gm > 0.0) { uint fs = ewFlickSeed(ivec3(floor(vWorld - Nf * 0.01))); bool hot = t.r > t.b * 1.4;
      c += t.rgb * gm * 3.0 * ewFlick(fs, time, hot ? FL_LANTERN : FL_MAGIC, hot ? 1.0 : 0.35); }
  } else if (an > 2.5 && an < 6.5) {
    // the flame's own glow: the same per-block noise as the light it throws (flicker.js, lights.js), never a sine;
    // lava churns slowly, warm emitters flicker like a torch, cool ones (crystals, portals) breathe
    uint fs = ewFlickSeed(ivec3(floor(vWorld - Nf * 0.01)));
    float pulse = an < 3.5 ? ewFlick(fs, time, FL_LAVA, 0.4) : ewFlick(fs, time, t.r > t.b * 1.4 ? FL_TORCH : FL_MAGIC, t.r > t.b * 1.4 ? 1.0 : 0.35);
    // emissive, HDR: the body of the emitter (torch stick, lantern iron, dark lava crust) at 2.4-3.2x, its hot texels
    // (the flame, the lantern glass, lava's bright veins) far brighter, like a real flame against a lit wall, so they
    // pass the glow threshold (post.js Glow) at any exposure and bloom softly; lava's hot share is smaller (it is big)
    float hotT = smoothstep(0.5, 0.95, max(t.r, max(t.g, t.b))) * smoothstep(0.1, 0.35, max(t.r, max(t.g, t.b)) - min(t.r, min(t.g, t.b)));
    // the cage (iron, near black, low chroma) keeps its own dark: only its coloured / bright glass and flame glow
    bool cg = false;
#ifdef LV
    cg = cageT;
#endif
    float emx = max(t.r, max(t.g, t.b)), cageK = (1.0 - smoothstep(0.05, 0.2, emx - min(t.r, min(t.g, t.b)))) * (1.0 - smoothstep(0.3, 0.55, emx)) * (an > 5.5 && cg ? 1.0 : 0.0);
    c = t.rgb * (mix(an > 5.5 ? 2.4 : 3.2, 1.0, cageK) + hotT * (an > 5.5 ? 7.0 : 2.8)) * pulse;
    // portals (4 ember, 5 void): the bright filaments and the eye breathe past white so the glow pass picks them up
    if (an > 3.5 && an < 5.5) { float lum = dot(t.rgb, vec3(0.299, 0.587, 0.114)); c += t.rgb * smoothstep(0.35, 0.8, lum) * (1.2 + 0.5 * ewN1(time * 0.22 + vWorld.y * 0.45, fs)); }   // restrained: a soft glow, slow
  }
  float alpha = t.a * alphaMul;
  // the screen-copy water layers (WATERONLY + World.grabScene; composed at the end): back = the refracted floor,
  // wT = its transmittance through the water, body / foam / reflection on top; wS = screen-space hit (output space)
  bool wCP = false; vec3 wBack = vec3(0.0), wT = vec3(1.0), wBody = vec3(0.0), wFoamC = vec3(0.0), wRefl = vec3(0.0), wGlint = vec3(0.0);
  float wFoam = 0.0, wW = 0.0; vec4 wS = vec4(0.0);
  // ---- water surface (water builder): waves, foam, Fresnel sky + sun glint, flow; from below Snell's window ----
  if (an > 1.5 && an < 2.5 && abs(Nf.y) > 0.3) {
    vec3 Nu = Nf.y < 0.0 ? -Nf : Nf;   // Nf faces the camera; the surface normal here always points up
    // flow: a sloped surface runs downhill (its normal leans that way); flat water runs with the wind
    float slope = 1.0 - smoothstep(0.985, 1.0, Nu.y);
    vec2 flow = slope > 0.0 ? normalize(Nu.xz + vec2(1e-4)) * 1.6 : vec2(0.0);
    // roughness: open deep sea is rough (big wind waves), a shallow pond or a river edge calm
    float rough = clamp(vWater.x * 1.3, 0.0, 1.0) * smoothstep(0.03, 0.4, vWater.y) * (0.45 + 0.55 * windStr);
    // pixel water (Leif: "all rendering needs to be pixelated and look voxel"): the wave field is read at the 1/16-block
    // texel centre, so ripples, glints, foam and reflections break into texels like the blocks around them
    vec2 wq = floor(vWorld.xz * 16.0) / 16.0 + 1.0 / 32.0;
    // far out the texel-snapped wave field aliases into moire rings (a texel is a fraction of a pixel): it calms to the
    // mean surface with distance
    vec2 ws = waveSlope(wq, flow, rough), sl = ws * (0.09 + 0.24 * rough + 0.3 * slope) * waveFade(vFog);
    vec3 wv0 = normalize(vec3(-sl.x, 1.0, -sl.y));
    vec3 wn = normalize(mix(wv0, Nu, slope * 0.5));
    vec3 Vd = normalize(vWorld - cameraPosition);
    // the wave slope shades the surface itself a little (crests toward the sun brighten, troughs darken), which reads as
    // the refracted floor wobbling under the waves without a scene copy
    c *= 1.0 + dot(wv0.xz, keyDir.xz) * 0.35 * sunVis + (wv0.y - 1.0) * 1.2;
    // pixel-art surface texture: the wave crests pass as lighter texel streaks (they catch the sky), the troughs a
    // shade darker - the classic two-tone water tile, but moving with the real wave field
    float crest = dot(ws, vec2(0.8, 0.6)) + (hash1(floor(vWorld.xz * 16.0)) - 0.5) * 0.35;
    float nearT = 1.0 - smoothstep(20.0, 56.0, vFog);   // texel detail fades before the texels go sub-pixel (no moire far out)
    float ripA = (step(0.9, crest) * 0.2 + step(1.3, crest) * 0.15) * nearT;
    c *= 1.0 - step(crest, -0.9) * 0.18 * nearT;
    float thick = 0.0;
#ifdef WATERONLY
    wCP = sceneOn > 0.5 && cameraPosition.y > vWorld.y && Nu.y > 0.9;
    if (wCP) {
      // the floor through the water (screen copy): depth at the texel centre, so the path length - and with it the
      // colour, the clarity and the foam ring - steps in 1/16 texels like the blocks around it
      vec3 sv = (viewMatrix * vec4(vWorld, 1.0)).xyz; float sEye = -sv.z;
      vec2 suv = gl_FragCoord.xy / sceneRes;
      // (texel centres only near: far out a texel is sub-pixel and the snapped depth aliases into moire rings)
      vec3 tv = vFog < 40.0 ? (viewMatrix * vec4(wq.x, vWorld.y, wq.y, 1.0)).xyz : sv; vec2 tuv = vFog < 40.0 ? toUV(tv) : suv;
      float bz = offUV(tuv) ? 0.0 : eyeZ(texture2D(sceneDep, tuv).r);
      if (bz < -tv.z - 0.02) { bz = eyeZ(texture2D(sceneDep, suv).r); tv = sv; }   // the texel centre lands on something in front
      thick = clamp(bz + tv.z, 0.0, 400.0) * length(tv) / max(-tv.z, 1e-3);      // path length through the water
      // a floor that reads in front of the surface is not this water's floor: a copy without usable depth (a driver that
      // resolves MSAA depth to 0; Leif 2026-11-29: "a river is not being rendered at all") or another projection's depth
      // (the LOD) would give thickness 0 - fully clear, invisible water. Then the mesher's column depth along the view ray
      if (bz < -tv.z - 0.02) thick = vWater.y * 15.0 / max(abs(Vd.y), 0.08);
      // refraction: the floor shifts with this texel's wave normal (texel-blocky, pixel water), more through thicker water;
      // a shifted sample that lands on something above the surface keeps the straight view (no leaking shore into the water)
      vec2 off = (mat3(viewMatrix) * vec3(wn.x, 0.0, wn.z)).xy * min(thick, 3.0) * 0.55 * projectionMatrix[1][1] / max(sEye, 1.0);
      vec2 ruv = clamp(suv + off, vec2(0.0), vec2(1.0));
      if (eyeZ(texture2D(sceneDep, ruv).r) < sEye) ruv = suv;
      wBack = texture2D(sceneCol, ruv).rgb;
      // Beer-Lambert along the real path: red dies first, then green; a block of water is clear, five are teal, fifteen navy
      // x 0.55: at least 45 % water colour at the surface (Leif 2026-11-29 on v0.53.51: "water is still not visible at
      // all; fix water to have the pixel-art water look"): the floor shows through the shallows, but the water always reads
      // round 12: the floor fades out with distance (32 -> 84 blocks), so at the edge of the loaded area the chunks' sea is the
      // LOD sea's opaque body (lod/shaders.js), one look across the hand-over instead of a dark seabed against an opaque sea
      wT = exp(-vec3(0.62, 0.26, 0.15) * thick) * mix(0.82, 0.55, smoothstep(0.4, 3.0, thick)) * (1.0 - smoothstep(32.0, 84.0, vFog));
      // body colour = the LOD sea's (lod/shaders.js colOf + its lighting) from the real vertical depth, so chunk water,
      // the surface ring's water and the far LOD sea are one colour; the tinted water tile (c) adds its pattern up close
      float dV = thick * abs(Vd.y);
      vec3 seaC = pow(mix(vec3(0.26, 0.6, 0.96), vec3(0.13, 0.36, 0.86), clamp(dV / 20.0, 0.0, 1.0)), vec3(2.2)) * 0.75
                * (skyLight + ambient + keyRad * max(keyDir.y, 0.0) * 0.9) * mix(0.15, 1.0, skyV);
      wBody = mix(seaC, c, 0.7 * (1.0 - smoothstep(16.0, 64.0, vFog)));   // the pixel water tile up close, the sea colour far
      { float nW = clamp((0.5 - daylight) / 0.25, 0.0, 1.0);   // round 12: the night body darker and greyer, = the LOD sea (night grade)
        wBody = mix(wBody, vec3(dot(wBody, vec3(0.2126, 0.7152, 0.0722))), 0.45 * nW) * (1.0 - 0.7 * nW); }
      // foam where anything meets the water - the shore, a post, a boat, a leg - as a breathing ring of texels
      float vd = thick * abs(Vd.y), th = hash1(floor(vWorld.xz * 16.0) + 0.5);
      float ring = 1.0 - smoothstep(0.03, 0.16 + 0.07 * sin(time * 1.4 + th * 6.2832), vd);
      wFoam = step(th * 0.8 + 0.1, ring) * 0.85 * (1.0 - smoothstep(32.0, 72.0, vFog));   // texel foam: near only (sub-pixel far out = speckle)
      wFoamC = (skyLight * skyV + keyRad * max(keyDir.y, 0.0) * sunVis * 0.8 + ambient) * 0.9;
    }
#endif
    if ((vWater.x < 0.35 || slope > 0.0)) {
      // shore foam: lines rolling in toward the beach over the wave field, a wet white line at the sand; whitewater
      // where the surface slopes (rapids, falls); all lit like a white surface
      vec2 fp = wq + sl * 3.0;
      float lines = sin(vWater.x * 34.0 - time * 2.2 + texture2D(waterN, fp / 7.0).r * 4.0);
      float band = smoothstep(0.35, 0.8, lines) * (1.0 - smoothstep(0.0, 0.35, vWater.x));
      float edge = (1.0 - smoothstep(0.0, 0.07, vWater.x)) * 0.8;
      float white = slope * smoothstep(0.45, 0.9, texture2D(waterN, (wq * 1.7 + flow * time * 2.5) / 5.0).g);
      float foam = clamp(band * 0.7 + edge + white, 0.0, 1.0);
      vec3 foamC = (skyLight * skyV + keyRad * max(keyDir.y, 0.0) * sunVis * 0.8 + ambient) * 0.9;
      c = mix(c, foamC, foam * 0.85); alpha = mix(alpha, 1.0, foam * 0.9);
      wFoam = max(wFoam, foam * 0.85); wFoamC = foamC;
    }
    if (cameraPosition.y > vWorld.y) {
      // from above: Fresnel reflection of the dome and a sun glint path whose width follows the roughness
      // (open sea: a broad glittering path, a pond: a sharp dot); Classic keeps a flat-normal sky Fresnel only
      vec3 nR = wn;
      vec3 R = reflect(Vd, nR); R.y = abs(R.y);   // waves never mirror below the horizon
      float fr = 0.05 + 0.95 * pow(1.0 - max(dot(-Vd, nR), 0.0), 2.6);   // r15 wet: a stronger reflection at mid angles (was 0.02 + Schlick^5); = seaFresnel before its cap
      fr = min(1.0, fr + ripA);   // the crest texels catch the sky
      // grazing views (Leif: water at a low angle read as a pale white mirror): a wavy surface never mirrors fully - the
      // facets tilted toward you show the water's body between the reflecting ones, more so the rougher it is - so the
      // reflection tops out at ~0.72 (calm) .. 0.58 (open sea) and the hazy horizon it mirrors comes back a little deeper
      float graze = smoothstep(0.35, 0.9, 1.0 - max(-Vd.y, 0.0));
      fr = min(fr, mix(0.72, 0.58, rough) + ripA * 0.25);
#ifdef WATERONLY
      vec3 refl = skyProbe(R) * mix(0.12, 1.0, skyV) * mix(1.0, 0.82, graze);   // the baked sky (clouds) beyond everything; the pale horizon a little deeper at grazing views
      vec3 rv = mat3(viewMatrix) * R;
      // screen-space reflection first: shores, trees, houses and castles exactly as on screen, broken by the ripples
      if (wCP && reflOn > 0.5) { wS = ssrTrace((viewMatrix * vec4(wq.x, vWorld.y + 0.02, wq.y, 1.0)).xyz, rv, 0.12 + vFog * 0.012, QT > 0.5 ? (vFog < 64.0 ? 20 : 14) : 10); wS.a *= 1.0 - smoothstep(56.0, 88.0, vFog); }
#else
      vec3 refl = skyAtW(R) * mix(0.12, 1.0, skyV) * mix(1.0, 0.82, graze);
#endif
      if (reflOn > 0.5) {
        vec3 H = normalize(keyDir - Vd);
        float spec = pow(max(dot(wn, H), 0.0), mix(1200.0, 180.0, rough)) * mix(70.0, 18.0, rough);   // r15: a sharper, hotter sun glint
        // sparkles: single texels in the sun's path flash and die (5 a second, each texel its own phase)
        vec2 tid = floor(vWorld.xz * 16.0);
        float tw = hash1(tid * 0.731 + floor(time * 5.0 + hash1(tid) * 5.0) * 0.137);
        spec += step(0.975, tw) * pow(max(dot(R, keyDir), 0.0), 24.0) * 9.0 * nearT;
        vec3 gl = keyRad * spec * sunVis * (0.3 + 0.7 * skyV);
        refl += gl; wGlint = gl;
        float trA = 0.0;
        // Vibrant: shores, trees and houses mirrored in the water (traced through the voxel volume, sky where it misses)
#ifdef EW_VIBRANT
        if (vibOn > 0.5 && giOn > 0.5 && reflOnV > 0.5 && vFog < 48.0) { vec4 tr = vibRefl(vFog); trA = tr.a * (1.0 - smoothstep(36.0, 48.0, vFog)); refl = mix(refl, tr.rgb, trA); }   // traced at low resolution (shadows.js REFL_F)
        else
#endif
        if (voxOn > 0.5 && QT > 0.5 && vFog < 56.0 && wS.a < 0.98) {
          // the one look: the reflected ray marched through the voxel volume per pixel from the texel-snapped surface
          // point: shores, trees and houses mirror as blocks (pixel, voxel-true), sky where it escapes (off-screen fallback
          // of the screen-space reflection)
          vec4 tr = traceReflN(vec3(wq.x, vWorld.y + 0.06, wq.y), R, vFog < 24.0 ? 24 : 14);
          trA = tr.a * (1.0 - smoothstep(40.0, 56.0, vFog));
          refl = mix(refl, tr.rgb * mix(0.35, 1.0, skyV), trA);
        }
#ifdef WATERONLY
        // what escapes: the sky exactly as the camera sees it that way (clouds, sun, moon on screen), else the baked dome
        if (wCP && wS.a < 0.99) { vec4 sk = screenSky(rv); float ka = sk.a * (1.0 - trA) * (1.0 - wS.a) * mix(0.12, 1.0, skyV) * (1.0 - smoothstep(48.0, 88.0, vFog)); float A = wS.a + ka; if (A > 1e-3) wS = vec4((wS.rgb * wS.a + sk.rgb * ka) / A, A); }
#endif
      }
      // far out the LOD sea's weight (lod/watershade.js lodWater: seaFresnel of the calm open sea, the same law and cap as
      // fr here): the ring water meets it without a step (round 16 review: this was still the old LOD law, 2-4x weaker)
      float frL = seaFresnel(-Vd.y, 1.0);
      wRefl = refl - wGlint; wW = mix(fr * 0.92, frL, smoothstep(48.0, 160.0, vFog)) * (1.0 - wFoam * 0.6);
      c = mix(c, refl, fr * 0.92); alpha = mix(alpha, 1.0, fr);
    } else {
      // from below: Snell's window - straight up the surface is a clear pane (the sun a shimmering disc through it),
      // toward the rim it turns into a dark mirror of the water (total internal reflection)
      float cosT = max(dot(Vd, wn), 0.0);
      float tir = 1.0 - smoothstep(0.52, 0.74, cosT);
      vec3 rd = refract(Vd, -wn, 1.33);   // water -> air; zero (no disc) past the critical angle
      float sunDisc = pow(max(dot(rd, keyDir), 0.0), 48.0) * 2.5 * (1.0 - tir) * smoothstep(0.3, 0.9, lt.x);
      c = mix(c, fogColor * 1.15, tir * 0.9) + keyRad * sunDisc;
      alpha = mix(alpha, 1.0, tir * 0.85);
    }
  }
  // ---- ice and glass (water/snow builder; Leif 2026-11-29: "snow and ice look like shit"): anim 8 stained / clear glass,
  // 9 ice (translucent), packed / blue ice by tile (iceT). Fresnel mirror of the sky (and, Vibrant, of the scene traced
  // through the voxel volume), a crisp sun glint broken into texel facets (pixel, never a smooth blob), ice deepening
  // to blue along the path through the block, and its bright cracks twinkling like frost
  bool iceS = an > 8.5 && an < 9.5;
#ifdef LV
  iceS = iceS || iceT;
#endif
  if ((an > 7.5 && an < 9.5) || iceS) {
    vec3 Vd = normalize(vWorld - cameraPosition), Ng = dot(Nf, Vd) > 0.0 ? -Nf : Nf;
    vec3 tq = floor(vWorld * 16.0 - Ng * 0.01);
    vec3 jit = (vec3(hash1(tq.xy + tq.z * 0.37), hash1(tq.yz + 3.1), hash1(tq.zx + 7.7)) - 0.5) * (iceS ? 0.16 : 0.05);
    vec3 Nm = normalize(Ng + jit * (1.0 - abs(Ng)));
    float cv = max(dot(-Vd, Nm), 0.0), fr = 0.03 + 0.97 * pow(1.0 - cv, 5.0);
    vec3 R = reflect(Vd, Nm);
    vec3 refl = skyAtW(vec3(R.x, abs(R.y), R.z)) * mix(0.1, 1.0, skyV);
    if (voxOn > 0.5 && QT > 0.5 && vFog < 28.0) { vec4 tr = traceRefl(vWorld + Ng * 0.03, R); refl = mix(refl, tr.rgb * mix(0.4, 1.0, skyV), tr.a * (1.0 - smoothstep(20.0, 28.0, vFog))); }
    vec3 H = normalize(keyDir - Vd);
    float spec = pow(max(dot(Nm, H), 0.0), iceS ? 500.0 : 900.0) * (iceS ? 30.0 : 40.0) + pow(max(dot(Ng, H), 0.0), 48.0) * 0.25;
    if (iceS) {
      float lum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
      c *= mix(vec3(1.0), vec3(0.5, 0.72, 1.05), (1.0 - cv) * 0.55);   // blue depth: thicker at grazing views
      float tw = fract(sin(dot(tq, vec3(12.9898, 78.233, 37.719)) + floor(time * 1.5 + hash1(tq.xz) * 3.0)) * 43758.5453);
      c += keyRad * sunVis * smoothstep(0.7, 0.85, lum) * (step(0.93, tw) * 1.6 + pow(max(dot(R, keyDir), 0.0), 12.0) * 0.5);
      if (an > 8.5) alpha = mix(alpha, 0.97, (1.0 - cv) * 0.35);
    }
    c = mix(c, refl, fr * 0.9) + keyRad * spec * sunVis;
    alpha = mix(alpha, 1.0, fr * 0.85);
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  // fog = the sky at the horizon (same colour, same warm glow toward the sun), plus the aerial haze the far
  // terrain (lod/shaders.js) uses, so chunks hand over to the LOD and the sky without a seam
  vec3 V = (vWorld - cameraPosition) / max(vFog, 1e-3);
  vec3 fc = fogColor + fogSun * pow(max(dot(V, sunDir), 0.0), 6.0) * 0.35 * clamp(dot(fogColor, vec3(0.299, 0.587, 0.114)) * 1.6, 0.0, 1.0);
  // in open air the fog is the sky itself in this direction (gradient + the sun's glow), so terrain melts into
  // the dome exactly at the horizon; under water, in lava or blind it stays the flat fog colour (fogSky = 0)
#ifdef WATERONLY
  fc = mix(fc, skyProbe(normalize(vec3(V.x, max(V.y, 0.0), V.z))), fogSky);
#else
  fc = mix(fc, skyAtW(V), fogSky);
#endif
  float haze = (1.0 - exp(-vFog / 1000.0)) * 0.55 * mix(1.0, 0.55, clamp((vWorld.y - SEA) / 220.0, 0.0, 1.0));
  // height fog / morning mist (open sky only, so caves stay clear); light shafts at low sun: the key light
  // in-scattered toward the sun (analytic, no raymarch)
  float hf = hfogAmt(cameraPosition, vWorld, hfog * fogK, hfogH) * smoothstep(0.3, 0.9, lt.x);   // a few ALU: on every path (thin high up, denser in valleys / over water)
  fc += keyRad * pow(max(dot(V, keyDir), 0.0), 10.0) * 0.5 * hf * scatterK;
  if (uw > 0.01 && V.y > 0.02 && keyDir.y > 0.02) {
    // under water (water builder): light shafts - where the view ray meets the surface the wave field converges or
    // spreads the sun (the same map as the caustics), so the in-scattered sun comes down in bands drifting with the
    // waves; strongest looking up toward the sun, only where the surface above sees the sky (lt.x)
    float surfY = cameraPosition.y < SEA ? SEA : cameraPosition.y + 1.5;
    vec2 sp = cameraPosition.xz + V.xz * max(0.0, (surfY - cameraPosition.y) / V.y) + keyDir.xz * 2.0;
    vec2 s1 = texture2D(waterN, (sp + time * (windDir * 0.45 + vec2(0.3, 0.1))) / 9.0).rg, s2 = texture2D(waterN, (sp * 0.8 - time * vec2(0.25, 0.45)) / 6.0).rg;
    float conv = smoothstep(0.5, 0.95, 1.0 - length(s1 + s2 - 1.0) * 2.0);
    float toSun = pow(max(dot(V, keyDir), 0.0), 5.0) * (0.5 + 0.5 * V.y);
    fc += keyRad * (0.2 + 1.6 * conv) * toSun * uw * smoothstep(0.3, 0.9, lt.x) * scatterK * 0.45;
  }
  haze *= fogK;
  float f = 1.0 - (1.0 - smoothstep(fogNear, fogFar, vFog)) * (1.0 - haze) * (1.0 - hf);
  c = mix(c, fc, f);
#ifdef WATERONLY
  if (wCP) {
    // compose the water from the screen copy (alpha 1): the floor through Beer-Lambert absorption, the scattered body
    // colour, foam, then the reflection (screen-space hit / screen sky in output space over the traced / baked one)
    vec3 L = wBack * wT + wFin(wBody, fc, f) * (1.0 - wT);
    L = mix(L, wFin(wFoamC, fc, f), wFoam);
    vec3 r0 = wFin(wRefl, fc, f);
    vec3 rO = mix(r0, wS.rgb, wS.a * (1.0 - f)) + max(wFin(wRefl + wGlint, fc, f) - r0, vec3(0.0));
    gl_FragColor = vec4(mix(L, rO, wW), 1.0); return;
  }
#endif
#if defined(NOWATER) || defined(WATERONLY)
  gl_FragColor = vec4(ewOut(c), alpha);
#else
  // crisp only near (round 8; Leif 000230: "you should only see ... blocks very near and close ... so aliasing is never an
  // issue"): beyond pxNear the real blocks take the far view's big pixels too (one flat 4 x 4 colour per big pixel), so the
  // pixel-art look is the same on both sides of the chunk / ring hand-over at 96 blocks
  gl_FragColor = vec4(ewOut(c), vFog < pxNear ? 1.0 : 0.0);   // opaque and cutout: alpha 1 = crisp (alpha is the pixel-art mask, post.js pxArt)
#endif
}`;

const lightKey = (d) => {
  if (!d) return '15';
  const f = filterRGB(d);
  return d.light ? f.join() + '|' + d.light + '|' + lightColor(d).join() : f.join();
};
// tiles drawn as a base texture with an overlay on top (textures.js may export OVERLAY_BASE to extend)
const OVERLAY_BASE = { grass_side: 'dirt' };
// backup encoding lives in src/backupcodec.js (shared with src/backupworker.js)
export { encodeBackup, decodeBackup } from './backupcodec.js';
import { encodeBackup } from './backupcodec.js';
// round 12 (perf builder: Math.hypot allocates on every call in V8, 24-46 MB/s of garbage in flight): sqrt in the per-frame paths
const hypR = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);
// where idle workers plan ahead (World.prewarmTick): the player's position plus 4 s of horizontal velocity (vel is blocks
// per tick, 20 ticks/s), capped at 160 blocks (elytra); key = the 512-block road tile worldgen.prewarm centres on
export function prewarmPoint(pos, vel, secs = 4) {
  let dx = vel ? vel.x * 20 * secs : 0, dz = vel ? vel.z * 20 * secs : 0;
  const l = Math.sqrt(dx * dx + dz * dz); if (l > 160) { dx *= 160 / l; dz *= 160 / l; }
  const x = pos.x + dx, z = pos.z + dz;
  return { x, z, key: Math.floor((x - 256) / 512) + ',' + Math.floor((z - 256) / 512) };
}
const _frustum = new THREE.Frustum(), _m4 = new THREE.Matrix4(), _box = new THREE.Box3(), _v3 = new THREE.Vector3(), _dir = new THREE.Vector3();
// a chunk mesh's material: a plain material, or a one-element array while the cull hides some of its sections (three draws
// geometry.groups only for a material array)
const matOf = (mesh) => Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
const setMat = (mesh, mat) => { if (Array.isArray(mesh.material)) mesh.material[0] = mat; else mesh.material = mat; };
// section faces (worker.js FACES order) and the 15 face-pair bits of the worker's connectivity (sectionConn)
const CULL_PAIR = new Int8Array(36);
{ let k = 0; for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) { CULL_PAIR[a * 6 + b] = k; CULL_PAIR[b * 6 + a] = k; k++; } }

// The column maps (world.cols, world.chunks) keyed 'cx,cz' as before, with a numeric index beside them, so hot lookups
// (column, getRaw) never build a string. ver bumps on every change (world.column's one-entry cache checks it).
class ColMap extends Map {
  constructor() { super(); this.n = new Map(); this.ver = 0; }
  static key(cx, cz) { return (cx + 16777216) * 33554432 + (cz + 16777216); }   // exact for |cx|, |cz| < 2^24
  set(k, v) {
    super.set(k, v); this.ver++;
    const i = typeof k === 'string' ? k.indexOf(',') : -1;
    if (i > 0) this.n.set(ColMap.key(+k.slice(0, i), +k.slice(i + 1)), v);
    return this;
  }
  delete(k) {
    const r = super.delete(k); this.ver++;
    const i = typeof k === 'string' ? k.indexOf(',') : -1;
    if (i > 0) this.n.delete(ColMap.key(+k.slice(0, i), +k.slice(i + 1)));
    return r;
  }
  clear() { super.clear(); this.n.clear(); this.ver++; }
  getN(cx, cz) { return this.n.get(ColMap.key(cx, cz)); }
}

// a Map whose ver bumps on every change (world.band caches the edit tops on it)
class VerMap extends Map {
  constructor() { super(); this.ver = 0; }
  set(k, v) { this.ver++; return super.set(k, v); }
  delete(k) { this.ver++; return super.delete(k); }
  clear() { this.ver++; super.clear(); }
}

export class World {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.dim = 0;
    this.cols = new ColMap();           // key -> column state (also columns still waiting for their first sections)
    this.groups = new Map();            // 'rx,ry,rz' -> region: { pools: part -> SecPool, meshes, secr: 'cx,cz,cy' -> { part: [start, count] } } (regionOf)
    this.swapQ = new Map();             // 'cx,cz' -> pending mesh messages of that column (their sections swap in together)
    this.standIn = new Map();           // volume slot -> [cx, cz, cy, since]: drawn with a stand-in volume (lvFallback) until its own arrives
    this.overrides = new Map();         // 'cx,cz,cy' -> instant-edit section mesh { meshes, seq, gk } until the worker's re-mesh lands
    this.viewFirst = !/[?&]viewfirst=0/.test(globalThis.location?.search || '');   // default since v0.53 (continuous off-screen cost; walkbench m1: ahead 97.8 %, turn fill 0.59 s); ?viewfirst=0 = the v0.51 order
    this._jid = 0; this.out = new Map(); this.deferred = new Set();   // columns with a merged re-mesh waiting (job)   // job id -> { k: column key, w: worker, t } (job)
    this.tileOwner = new Map();         // '4x4 tile' -> worker index (jobWorker)
    this.fluidJobs = new Map();         // column -> sections touched by fluid flow this frame (setMany, flushed in pump)
    // full sections stored around the player's places ('dim|cx,cy,cz' -> Section msg; save.js saveFull/loadFull)
    this.pinned = new Map(); this.pinWant = new Set(); this.pinNew = new Set();
    this.editSeq = 0;
    this.chunks = new ColMap();         // key -> ready column { cx, cz, secs: Map(cy -> Section), meshes: [] }
    this.modified = new Map();          // 'dim|cx,cy,cz' -> Map(localIndex -> id): player edits only (saved to disk)
    this.editTops = new VerMap();       // 'dim|cx,cz' -> highest cy holding a placed block (ver: band() caches on it)
    this.rd = 8;
    this.rdCur = 2;                     // streaming: the view distance grows ring by ring up to rd
    this.gen = 0;
    this.inbox = [];                    // finished meshes wait here and are uploaded within a per-frame budget
    this.stats = { meshed: 0, meshMs: 0, secMs: 0, genMs: 0, colBytes: 0, uploads: 0, inflight: 0, editMs: 0, sections: 0 };
    this._lc = null; this._lk = '';     // last-column cache for get()
    // M1 (8 cores): 6 workers; leave two cores for the main thread and the GPU driver
    // chunk workers: leave the performance cores to the main and GPU threads. 8-10 cores (M1 = 4P+4E): 4;
    // 12+: 6; fewer: cores - 2. Each worker holds 230-300 MB, so fewer workers also cut memory (Leif's M1:
    // 23 ms per section under contention vs 2 ms alone). ?workers=N overrides.
    const cores = navigator.hardwareConcurrency || 4, qw = +(globalThis.location?.search?.match?.(/[?&]workers=(\d+)/)?.[1] || 0);
    // more workers where there are cores to spare (8-core M1: 5, was 4; 12+: up to 8). Not cores - 1: oversubscribed
    // workers got slower in total (fly bench, same load: 7 workers meshed 24 sections/s, 4 workers 48) because every
    // worker plans the same regions and they fight the main thread; revisit once worldgen shares region planning.
    // The workers' byte caps shrink with their number so together they stay near 1 GB (init maxBytes)
    const n = qw || game.mobile?.workers || (cores >= 12 ? Math.min(8, cores - 2) : cores >= 8 ? cores - 3 : Math.max(1, cores - 2));   // mobile: 2-3
    this.workers = [];
    // compile the wasm core & worldgen modules once here; every worker instantiates the same Module (no per-worker fetch)
    this.wasmModule = null;
    this.genModule = null;
    this.genHostHypot = null;
    try { compileModule().then(m => { this.wasmModule = m; core.ready(m); }, () => {}); } catch (e) { /* no wasm */ }
    try { compileGenModule().then(m => { this.genModule = m; genLoad(true, m).then(ok => { if (ok) this.genHostHypot = genStats.hostHypot; }); }, () => {}); } catch (e) { /* no wasm */ }
    this._wT = [];
    const mkWorker = () => {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w._heard = performance.now();
      w.onerror = (e) => { console.error('EW-worker error', e.message || e); this.lostWorker?.(w); };
      w.onmessage = (e) => {
        w._heard = performance.now();
        if (e.data.t === 'wstat') { const i = this.workers.indexOf(w); if (i >= 0) (this.stats.wstat ||= [])[i] = e.data.s; return; }
        if (e.data.t === 'gen') {   // relay a generated section to the other workers (no copy for the sender)
          const m = e.data; m.t = 'genput';
          for (const o of this.workers) if (o !== w) o.postMessage(m);
          this.stats.shared = (this.stats.shared || 0) + 1;
          return;
        }
        if (e.data.t === 'town') { acceptTownRecord(e.data); return; }   // a town a worker planned: its compact record (structures.js)
        if (e.data.t === 'route') { SERVICES.routeReply?.(e.data); return; }   // a caravan's road (src/villagers/routes.js)
        if (e.data.t === 'core') { this.stats.core = e.data; return; }
        if (e.data.t === 'texcheck') {   // worker tile indices are mapped to main's by name (worker.js mapTiles)
          this.stats.tex = e.data;
          if (e.data.nMissing) { const msg = `worker has ${e.data.nMissing} texture names main lacks: ${e.data.missing.join(', ')}`; console.warn('EW-tex', msg); globalThis.__ewErr?.('tex', msg); }
          return;
        }
        if (e.data.t === 'wlimport') {   // waterlogged cells of imported columns -> fluids.js gameplay set
          if (e.data.dim === this.dim) for (const [x, y, z] of e.data.cells) (this._wlAddRaw || ((k) => waterlogged.add(k)))(e.data.dim + ':' + x + ',' + y + ',' + z);
          return;
        }
        if (e.data.t === 'boot') { (this.stats.boot ||= [])[this.workers.indexOf(w)] = { ...e.data.boot, created: this._wT[this.workers.indexOf(w)] }; return; } if (e.data.t === 'error') { console.error('EW-worker job failed' + (e.data.tries ? ' (try ' + e.data.tries + ')' : ''), e.data.cx, e.data.cy, e.data.cz, e.data.msg); } e.data.at = performance.timeOrigin + performance.now(); if (e.data.urgent) this.inbox.unshift(e.data); else this.inbox.push(e.data); };
      return w;
    };
    this._mkWorker = mkWorker;
    for (let i = 0; i < n; i++) { this._wT.push(Math.round(performance.now())); this.workers.push(mkWorker()); }
    // every edit/state message goes to all workers; a mesh job goes to the worker owning that 4x4-column tile.
    // Registry/mod/debug messages are kept so a replaced worker (respawnWorker) gets the same state.
    this._replay = new Map();
    this.worker = { postMessage: (m, t) => {
      if (m && (m.t === 'register' || m.t === 'gendebug')) this._replay.set(m.t + ':' + (this._replay.size), m);
      else if (m && m.t === 'modgen') this._replay.set('modgen:' + m.key, m);
      for (const w of this.workers) w.postMessage(m);
    } };
    this.uniforms = {
      pxNear: { value: game.mobile || /[?&]pxnear=0(&|$)/.test(globalThis.location?.search || '') ? 1e9 : 64 },   // ?pxnear=0: chunks crisp to their edge (A/B)
      atlas: { value: null }, pxAvgOn: { value: /[?&]pxavg=1(&|$)/.test(globalThis.location?.search || '') ? 1 : 0 }, daylight: { value: 1 }, time: { value: 0 },
      // block light arrives already coloured per channel; torchLight is a gentle overall warmth/strength
      skyLight: { value: new THREE.Color(1.0, 0.97, 0.9) }, torchLight: { value: new THREE.Color(3.0, 2.8, 2.5) },   // HDR: emitter radiance at the source (contrast pass 2026-11-29: 2.2 -> 3.0, a touch warmer; the pool's hue stays light.js's); near neutral: the colour comes from light.js (a warm tint here pushed every torch toward red, Leif 2026-11-29)
      ambient: { value: new THREE.Color(0.05, 0.05, 0.08) }, fogColor: { value: new THREE.Color(0.6, 0.8, 1) },
      fogNear: { value: 80 }, fogFar: { value: 128 }, alphaMul: { value: 1 }, vibrance: { value: 1.0 },
      flickTex: { value: (this.flickField = new FlickerField()).tex },   // main.js updates it per frame
      heldLight: { value: new THREE.Vector4(0, 0, 0, 0) }, heldLightColor: { value: new THREE.Color(1.0, 0.61, 0.2) },   // = light.js K_TORCH (perceptual; the shader decodes it with the grid light)
      lightVol: { value: null }, lvSlots: { value: new THREE.Vector2(32, 16) }, cols: { value: 32 }, rows: { value: 32 },
      tileInfo: { value: null }, tintMap: { value: null }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, fogSun: { value: new THREE.Color(0, 0, 0) }, uw: { value: 0 },
      keyDir: { value: new THREE.Vector3(0, 1, 0) }, keyRad: { value: new THREE.Color(1.9, 1.7, 1.4) }, skyTop: { value: new THREE.Color() }, skyHor: { value: new THREE.Color() },
      tier: { value: 2 }, exposure: { value: 0.42 }, toneInline: { value: 0 }, grassR: { value: 0 }, plantTex: { value: null }, plantS: { value: 1 }, plantR: { value: 0 }, leafCov: { value: null }, leafFR: { value: 0 }, vibOn: { value: 0 }, giOn: { value: 1 }, shadowK: { value: 0.5 }, shadowTex: { value: null }, giTex: { value: null }, lightTex: { value: null }, lightOn: { value: 0 }, reflTex: { value: null }, reflOnV: { value: 0 }, vox: { value: null }, volMin: { value: new THREE.Vector3() }, pLights: { value: Array.from({ length: 32 }, () => new THREE.Vector4()) }, pLightCol: { value: Array.from({ length: 32 }, () => new THREE.Vector4()) }, pLightN: { value: 0 }, probeTex: { value: null }, probeMin: { value: new THREE.Vector3() }, probeOn: { value: 0 }, shadowSize: { value: new THREE.Vector2(1, 1) }, windDir: { value: new THREE.Vector2(0.8, 0.6) }, windStr: { value: 0.6 },
      waterN: { value: (() => { const t = makeWaterNormals(); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; })() }, hfog: { value: 0.0025 }, hfogH: { value: 35 }, fogSky: { value: 1 }, wet: { value: 0 }, aoK: { value: 1 }, reflOn: { value: 1 }, leafFast: { value: 0 }, fogK: { value: 1 }, scatterK: { value: 1 }, cmask: { value: null }, windOff: { value: new THREE.Vector2() }, stormBias: { value: 0 }, cphase: { value: 0 }, cdrift: { value: 0 }, ccover: { value: 0.6 }, cy: { value: 330 }, cshadow: { value: 0 },   // cloud shadows (sky.js feed); HDR (sky.js feed / adapt, main.js); waterN linear: smooth waves (water builder)
      evilTex: { value: null }, evilOrg: { value: new THREE.Vector2() }, evilSpan: { value: 256 }, evilOn: { value: 0 },   // the evil field (sky.js updateEvil, EVIL_GLSL)
      wmapA: { value: null }, wmapB: { value: null }, wphase: { value: 0 }, wspan: { value: 3072 },   // the weather field (sky.js feed): cloud shadows
      snowK: { value: 0 },   // cold biome around the camera (sky.js feed): snow shading
      voxOn: { value: 0 },   // the voxel volume (vox, volMin) is filled: Vibrant, or water reflections in the one look (main.js)
      bright: { value: 0.3 }, softLight: { value: 1 }, fadeS: { value: FADE_MS / 1000 },   // cave light: brightness option and soft faint-light pools (these were stuck inside a comment)
    };
    // ?core=js|wasm picks the worker kernels (default wasm); ?lv=0 turns the light volume off
    let q = null; try { q = new URLSearchParams(globalThis.location?.search || ''); } catch (e) { /* no location */ }
    this.coreMode = q?.get('core') === 'js' ? 'js' : 'wasm';
    this.lvOn = q?.get('lv') !== '0';
    this.share = q?.get('share') === '1';
    this.grabOff = q?.get('ssr') === '0';   // ?ssr=0: no water screen copy (grabScene), for A/B GPU timing
    // kill switch for instant edits (main-thread section re-mesh): ?instant=0, settings.instantEdits = false or world.instantEdits = false
    // on by default since v0.53: one ~1 ms section re-mesh (editmesh.js meshSections, volume-lit like the worker's), not
    // the old every-touched-section path that stuttered mining on the M1; ?instant=0 turns it off
    this.instantEdits = q?.get('instant') !== '0';
    // visibility culling (cull()): sections no line of sight can reach through air are not drawn; ?cull=0 turns it off
    this.cullOn = q?.get('cull') !== '0';
    // volumes of a queued swap go up over frames before its geometry (stageVols); ?stage=0: all in the swap's frame (A/B)
    this.stageOn = q?.get('stage') !== '0';
    this.lv = null;
    // mobile: one look everywhere (Leif 2026-11-29: same beautiful graphics on debian, mobile and Mac). MOBILE now only drops
    // the near-only heavy paths that the quality tier gates anyway (derived normal map, texel light smoothing / contact
    // shadows); variant re-roll, macro noise, flame flicker, leaf backlight, sheens, caustics and ripples run on phones too
    const mob = this.game.mobile ? { MOBILE: '' } : null;
    const mk = (o) => { const m = new THREE.ShaderMaterial(Object.assign({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG }, o)); if (mob) m.defines = Object.assign({}, m.defines, mob); return m; };
    this.mats = {
      // opaque: no discard in the shader (EW_SOLID), so tile GPUs resolve visibility before shading. A group whose columns
      // are still dithering in draws its opaque buffer with opaqueFade (FADE: the dither discard) and swaps back after FADE_MS
      // ?opq=0: the old cutout-style opaque shader (with discard), for A/B GPU timing only
      opaque: mk({ defines: Object.assign(q?.get('opq') === '0' ? { FADE: '' } : { EW_SOLID: '' }, this.lvOn ? { LV: '' } : {}) }),
      opaqueFade: mk({ defines: Object.assign({ FADE: '' }, this.lvOn ? { LV: '' } : {}) }),
      cutout: mk(Object.assign({ side: THREE.DoubleSide, defines: Object.assign({ FADE: '' }, this.lvOn ? { LV: '' } : {}) })),
      // translucent, split by the water builder: 'water' writes depth (water is a surface: what is behind it is hidden,
      // what is in front blends over it, in any draw order), 'trans' (glass, portals, ice) blends without depth after it.
      // A group buffer that holds only water draws with 'water', only glass with 'trans', both with both (meshFor).
      trans: mk(Object.assign({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: Object.assign({}, this.uniforms, { alphaMul: { value: 1 } }), defines: Object.assign({ NOWATER: '', FADE: '' }, this.lvOn ? { LV: '' } : {}) })),
      water: mk(Object.assign({ transparent: true, depthWrite: true, side: THREE.DoubleSide, uniforms: Object.assign({}, this.uniforms, { alphaMul: { value: 1 }, sceneCol: { value: null }, sceneDep: { value: null }, sceneOn: { value: 0 }, sceneRes: { value: new THREE.Vector2(1, 1) }, sceneZ: { value: new THREE.Vector2(-1, -0.1) }, skyPr: { value: null }, skyPrOn: { value: 0 } }), defines: Object.assign({ WATERONLY: '', FADE: '' }, this.lvOn ? { LV: '' } : {}) })),
    };
    // the water is pixel art (post.js pxArt): its colour blends as before, the target's alpha (the mask) is multiplied by
    // (1 - its alpha), so composed water (alpha 1) is fully masked
    Object.assign(this.mats.water, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    // screen copy for the water (grabScene): once per render, right before the first water draw
    this.mats.water.onBeforeRender = (r, s, cam) => { this.waterSeenT = performance.now(); try { this.grabScene(r); const e = cam.projectionMatrix.elements; this.mats.water.uniforms.sceneZ.value.set(e[10], e[14]); } catch (e) { this.mats.water.uniforms.sceneOn.value = 0; this.grabOff = true; console.warn('water screen copy off', e); } };
    // groups drawn with opaqueFade until their columns' dither-in is over (grp.fadeUntil, ms); pump swaps them to opaque.
    // Keyed by the group, its deadline on the group: a group re-swapped mid-fade keeps fading to its newest deadline (an
    // older entry used to swap the new buffer to opaque early: a column popped in half-dithered)
    this.fading = new Set();
    this._vibDef = false;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.blockListeners = [];
    this.quadIndex = null;
    this.hookWaterlogged();
  }
  // Toggle EW_VIBRANT define on chunk materials only when Vibrant is enabled (frees 4 fragment samplers in One Look default)
  setVibrant(on) {
    const want = !!on;
    if (this._vibDef === want) return;
    this._vibDef = want;
    for (const k in this.mats) {
      const m = this.mats[k]; if (!m) continue;
      if (want) m.defines.EW_VIBRANT = '';
      else delete m.defines.EW_VIBRANT;
      m.needsUpdate = true;
    }
  }
  // fluids.js keeps waterlogged cells in a Set keyed 'dim:x,y,z'; mirror every change to the
  // workers (they draw a water box in those cells) and remesh the touched section
  hookWaterlogged() {
    const S = waterlogged, add = S.add.bind(S), del = S.delete.bind(S), clr = S.clear.bind(S);
    this._wlAddRaw = add;   // imported cells: the workers already know them, no remesh per cell
    const note = (k, on) => {
      const [d, rest] = String(k).split(':'); if (+d !== this.dim || !rest) return;
      const [x, y, z] = rest.split(',').map(Number);
      this.worker.postMessage({ t: 'wl', dim: this.dim, cells: [[x, y, z, on]] });
      const c = this.chunks.get(this.key(x >> 4, z >> 4));
      if (c && c.want.has(y >> 4)) this.job(c, -2, { remesh: [y >> 4], geo: [y >> 4] });
    };
    S.add = (k) => { const had = S.has(k); add(k); if (!had) note(k, true); return S; };
    S.delete = (k) => { const r = del(k); if (r) note(k, false); return r; };
    S.clear = () => { clr(); this.worker.postMessage({ t: 'wl', dim: this.dim, reset: true, cells: [] }); };
  }
  syncWaterlogged() {
    const cells = [];
    for (const k of waterlogged) { const [d, rest] = String(k).split(':'); if (+d === this.dim && rest) cells.push([...rest.split(',').map(Number), true]); }
    this.worker.postMessage({ t: 'wl', dim: this.dim, reset: true, cells });
  }
  // brightness 0 ('Moody') .. 1 ('Bright'); default 0.3, just above moody. settings.brightness wins when set.
  setBrightness(v) { this.uniforms.bright.value = Math.max(0, Math.min(1, +v || 0)); }
  static BRIGHTNESS = [['Moody', 0], ['Dim', 0.3], ['Normal', 0.55], ['Bright', 1]];
  setAtlas(tex) { this.uniforms.atlas.value = tex; this.buildTileInfo(); }
  // depth-only twin of the chunk material (Vibrant shadow prepass): the same vertex sway and alpha cutouts
  depthMaterial() {
    return this._depthMat ||= new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      defines: Object.assign({ LV: '', DEPTHONLY: '' }, this.game.mobile ? { MOBILE: '' } : {}), side: THREE.DoubleSide });
  }

  // ---------- procedural texturing tables ----------
  // per tile id: variants (from textures.js variantsOf / VARIANT_BASE+VARIANT_COUNT, optional weights
  // VARIANT_WEIGHTS / variantWeights), TINTED (biome tint) and ROTATE (random top rotation/flip; by
  // default every tile with variants). 8 texel rows per tile, 1024 tiles per row block.
  // test: { variants: { tileOrName: [tiles...] }, weights: {...}, tinted: [...] } overrides textures.js
  buildTileInfo(test = null) {
    OR.registerOrientations();   // idempotent: picks up mod blocks registered since (rebuildAtlas calls this)
    try {   // warm the instant-edit mesher: the first edit must not pay for its tables or a cold JIT
      invalidateTables();   // built for this atlas (editmesh.js invalidateTables)
      const tb = tablesFor(BLOCKS, TX.COLS || 32, TX.ATLAS_ROWS || TX.COLS || 32);
      meshLocal((x, y, z) => (y < 8 ? (B.stone ?? 1) : 0), () => 240, 0, 0, 0, tb);
    } catch (e) { console.warn('editmesh warm-up', e); }
    const n = Math.max(1, TEX.names.length), H = 8 * Math.ceil(n / 1024), d = new Uint8Array(1024 * H * 4);
    const TX0 = TX;
    const TXo = test ? { ...TX0, variantsOf: (t) => test.variants?.[t] ?? test.variants?.[TEX.names[t]] ?? null, VARIANT_WEIGHTS: test.weights || {}, TINTED: new Set(test.tinted || []), ROTATE: test.rotate ? new Set(test.rotate) : undefined } : TX0;
    const idOf = (v) => typeof v === 'number' ? v : TEX.index[v];
    const has = (set, t) => !!set && (set.has ? (set.has(t) || set.has(TEX.names[t])) : Array.isArray(set) ? (set.includes(t) || set.includes(TEX.names[t])) : !!(set[t] || set[TEX.names[t]]));
    const leafTiles = new Set(), bladeTiles = new Set();
    for (const b of BLOCKS) if (isBladePlant(b) && b.tiles) bladeTiles.add(b.tiles.side);
    for (const b of BLOCKS) if (b && isLeaf(b) && b.tiles) for (const k of ['top', 'bottom', 'side', 'front']) leafTiles.add(b.tiles[k]);
    // textures.js builds its variant/tint tables in variantTables(); make sure they exist
    if (!test && TX.variantTables && (TX.TINT_KIND?.length || 0) < TEX.names.length) { try { TX.variantTables(); } catch (e) { /* tables optional */ } }
    const VC = TXo.VARIANT_COUNT || [], VW = TXo.VARIANT_WEIGHT || [], VO = TXo.VARIANT_ORIENT || [], TK = TXo.TINT_KIND || [], TR = TXo.TINT_RGB || [];
    for (let t = 0; t < n; t++) {
      let vs = null;
      try { vs = test ? TXo.variantsOf(t) : (VC[t] || 1) > 1 ? TXo.variantsOf(t) : null; } catch (e) { vs = null; }
      // overlays: e.g. grass_side = a dirt variant with grass_side_overlay composited on top
      const nm = TEX.names[t], ovBase = (TXo.OVERLAY_BASE || OVERLAY_BASE)[nm], ovName = nm + '_overlay';
      const ov = ovBase && TEX.index[ovName] !== undefined && TEX.index[ovBase] !== undefined ? TEX.index[ovName] : 0;
      if (ov) { const b = TEX.index[ovBase]; try { vs = (VC[b] || 1) > 1 ? TXo.variantsOf(b) : [b, b]; } catch (e) { vs = [b, b]; } }
      vs = (vs || []).map(idOf).filter(v => v >= 0).slice(0, 8);
      const cnt = vs.length > 1 ? vs.length : 0;
      const orient = VO[t] || (test && cnt > 1 ? 2 : 0);
      const kind = ov ? (TK[ov] || 1) : TK[t] || (has(TXo.TINTED, t) ? 1 : 0);
      const base = idOf(String(TEX.names[t] || '').split('#')[0]);
      const flags = (kind ? 1 : 0) | (orient === 2 ? 2 : orient === 1 ? 4 : 0) | (leafTiles.has(t) || leafTiles.has(base) ? 8 : 0) | (bladeTiles.has(t) || bladeTiles.has(base) ? 16 : 0) | (/gold|azurite|skycrystal|diamond|emerald|ruby|amethyst|sunshard|iron_block|silver|quartz|crystal/.test(nm || '') && !/ore|raw_/.test(nm || '') ? 32 : 0) | (/polished|smooth|glazed|_block$|tiles|bricks_glazed|quartz|marble|copper|iron_door|anvil/.test(nm || '') && !/ore|raw_|wool|dirt|sand|grass|snow|hay|clay$/.test(nm || '') ? 64 : 0);
      // 128: snow (water/snow builder: crisp white, cool blue shade, pixel sparkle in every biome); kind bit 128: packed /
      // blue ice (glassy sheen, sky reflection, glinting cracks). The base name carries them to every variant
      const bn = String(nm || '').split('#')[0];
      const snowF = /^(snow_block|drift_snow|powder_snow|snow)(_\d+)?$/.test(bn) ? 128 : 0, iceK = /^(packed_ice|blue_ice)$/.test(bn) ? 128 : 0;
      const x = t % 1024, y0 = Math.floor(t / 1024) * 8, at = (row) => ((y0 + row) * 1024 + x) * 4;
      const barkK = /_log(_mossy)?$/.test(bn) && !ov ? 64 : 0;   // bark side: column-keyed variant / shift / drift in the shader
      let o = at(0); d[o] = cnt; d[o + 1] = flags | snowF; d[o + 2] = kind | iceK | barkK; d[o + 3] = ov & 255;
      for (let v = 0; v < cnt; v++) { o = at(1 + (v >> 1)) + (v & 1) * 2; d[o] = vs[v] & 255; d[o + 1] = vs[v] >> 8; }
      for (let v = 0; v < cnt; v++) { o = at(5 + (v >> 2)) + (v & 3); d[o] = Math.max(1, Math.min(255, VW[vs[v]] || (test?.weights?.[v] ?? 8))); }
      o = at(7);
      const tt = ov || t;
      for (let c = 0; c < 3; c++) d[o + c] = Math.min(255, Math.round((TR.length > tt * 3 + c ? TR[tt * 3 + c] : 1) * 100));
      d[o + 3] = (ov >> 8) | (OREGLINT() && /_ore$/.test(bn) ? 128 : 0) | (CAGEFIX() && /lantern/.test(bn) ? 32 : 0) | (TILEDRIFT() && /^(stone|cobblestone|dirt|coarse_dirt|grass_top|sand|red_sand|gravel|sandstone_top|duskstone|mud|ashsoil)$/.test(bn) ? 64 : 0);   // row 7 alpha: overlay tile high byte, bit 128 ore glint, bit 64 tint drift
    }
    // the leaf tiles (flag 8) for the workers: they put leaf faces first in each section's cutout part (worker.js leafFirst)
    if (!test) { const lt = new Uint8Array(n); for (let t = 0; t < n; t++) lt[t] = d[((Math.floor(t / 1024) * 8) * 1024 + t % 1024) * 4 + 1] & 8 ? 1 : 0; const msg = { t: 'leaftiles', a: lt }; this._replay?.set('leaftiles', msg); this.worker?.postMessage(msg); }
    const tex = new THREE.DataTexture(d, 1024, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    this.uniforms.tileInfo.value?.dispose?.();
    this.uniforms.tileInfo.value = tex;
    this.uniforms.cols.value = TX0.COLS || 32; this.uniforms.rows.value = TX0.ATLAS_ROWS || this.uniforms.cols.value;
    if (!this.uniforms.tintMap.value) {
      const tm = new THREE.DataTexture(new Uint8Array(1024 * 2048 * 4).fill(128), 1024, 2048, THREE.RGBAFormat, THREE.UnsignedByteType);   // rows 0..1023 grass tint, 1024..2047 water tint (ratio x127.5, 128 = as painted)
      tm.minFilter = tm.magFilter = THREE.NearestFilter; tm.generateMipmaps = false; tm.needsUpdate = true;
      tm.onUpdate = () => { tm.image.data = null; };
      this.uniforms.tintMap.value = tm;
      this.tintStage = new THREE.DataTexture(new Uint8Array(256 * 4), 16, 16, THREE.RGBAFormat, THREE.UnsignedByteType);
      this.tintPos = new THREE.Vector2();
    }
    // allocate and upload the big textures now (startup), not in the middle of streaming
    if (this.lvOn && !this.lv) this.lvAtlas(1);
    const r = this.game.renderer;
    if (r?.initTexture) { r.initTexture(this.uniforms.tintMap.value); r.initTexture(tex); if (this.lv) r.initTexture(this.lv.tex); }
  }
  // biome tint of one column into the 1024x1024 toroidal tint map (world x,z mod 1024)
  tintUpload(cx, cz, grid) {
    const r = this.game.renderer, tm = this.uniforms.tintMap.value;
    if (!r || !tm) return;
    const x = ((cx * 16) % 1024 + 1024) % 1024, z = ((cz * 16) % 1024 + 1024) % 1024;
    this.texSub(tm, false, x, z, 0, 16, 16, 1, grid.length > 1024 ? grid.subarray(0, 1024) : grid);
    if (grid.length > 1024) this.texSub(tm, false, x, z + 1024, 0, 16, 16, 1, grid.subarray(1024, 2048));   // water tint
    this._bytes = (this._bytes || 0) + grid.byteLength;
  }

  // imported: { world, cols } for a world imported from a classic save (src/mcimport), else null
  init(seed, extraBlocks, imported = null) {
    this.seed = seed;
    // generation cache (src/gencache.js): seed + GEN_VERSION + build, LRU 300 MB desktop / 100 MB phone; ?gencache=0 off
    const gcOff = /[?&]gencache=0/.test(globalThis.location?.search || '');
    // keyed by the generator's fingerprint (built in by server/build.mjs, tools/genfp.mjs): worldgen changes ship without a
    // GEN_VERSION bump, so a code change must miss; keying by the build emptied the cache on every 20-minute release
    // (Leif's M1, v0.53.134: 0 hits in 1281 lookups). Unbundled dev pages have no fingerprint and key by the version.
    const genCache = gcOff ? null : { key: seed + '|' + (W.GEN_VERSION ?? 0) + '|' + (typeof __EW_GENFP__ === 'string' ? 'g' + __EW_GENFP__ : this.game.version || ''), cap: this.game.mobile ? 100e6 : 300e6 };
    // gencore: the Rust/WASM generator is on by default (Leif 2026-11-29: no shared world to keep identical yet); ?gencore=0 = JS
    const gencoreOn = !/[?&]gencore=0(&|$)/.test(globalThis.location?.search || '') && this.game.settings?.gencore !== false;
    this._initMsg = { t: 'init', texNames: [...TEX.names], seed, extraBlocks, core: this.coreMode, lv: this.lvOn, share: this.share, maxSecs: this.game.mobile?.maxSecs, maxBytes: this.game.mobile ? 0 : Math.min(160e6, 1000e6 / this.workers.length), imported, genCache, gencore: gencoreOn, wasmModule: this.coreMode === 'wasm' ? this.wasmModule : null, genModule: gencoreOn ? this.genModule : null, genHostHypot: gencoreOn ? this.genHostHypot : null };
    const lt = this._replay.get('leaftiles'); this._replay.clear(); if (lt) this._replay.set('leaftiles', lt);
    this.worker.postMessage(this._initMsg);
  }

  // ---------- light volume atlas (LV) ----------
  // one RGBA8 Data3DTexture of 32 x 16 x D slots, 20^3 texels each; a section with opaque geometry
  // owns a slot while it is shown. Grows (doubling D) when full; then every column re-sends volumes.
  lvAtlas(depth) {
    const SX = 32, SY = 16, W = SX * 20, H = SY * 20, D = depth * 20;
    // allocated on the GPU only (texStorage3D, zero-initialised by WebGL): no CPU zero buffer and no upload. Growing the atlas
    // 1024 -> 2048 slots used to build and upload a 64 MB array in the frame (swapVolMs 131 ms on Leif's M1)
    const tex = new THREE.Data3DTexture(null, W, H, D);
    tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
    tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.unpackAlignment = 1; tex.generateMipmaps = false;
    tex.source.dataReady = false;   // three r170: texStorage3D only, no texSubImage3D of image.data
    tex.needsUpdate = true;
    const old = this.lv;
    const staging = old?.staging || new THREE.Data3DTexture(new Uint8Array(8000 * 4), 20, 20, 20);
    staging.format = THREE.RGBAFormat; staging.type = THREE.UnsignedByteType; staging.unpackAlignment = 1;
    this.lv = { tex, SX, SY, depth, cap: SX * SY * depth, next: old ? old.next : 0, free: old ? old.free : [], staging, pos: new THREE.Vector3() };
    this.uniforms.lightVol.value = tex; this.uniforms.lvSlots.value.set(SX, SY);
    if (old) {
      this.stats.lvGrow = (this.stats.lvGrow || 0) + 1;
      // grow in place: copy every slot to the new (deeper) texture on the GPU, so slots stay valid and
      // nothing flashes black while volumes would otherwise be re-sent
      if (this.lvCopy(old.tex, tex, W, H, old.depth * 20)) {
        if (this.volQ) for (const e of this.volQ.values()) e.lv = this.lv;   // slots survived the copy: paced volumes still land (they were dropped: stale light after a growth)
      } else {
        this.stats.lvCopyFail = (this.stats.lvCopyFail || 0) + 1;
        this.volQ?.clear(); this.standIn.clear(); if (this.lv.filled) this.lv.filled.clear();
        for (const c of this.cols.values()) { c.slots.clear(); c.needVol.clear(); }
        this.lv.next = 0; this.lv.free = [];
        for (const c of this.chunks.values()) if (c.sent.length) this.job(c, 0, { force: true, vol: c.sent });
      }
      old.tex.dispose();
    }
  }
  // GPU copy of the old atlas into the new one, layer by layer (framebuffer layer -> copyTexSubImage3D)
  lvCopy(src, dst, W, H, layers) {
    const r = this.game.renderer; if (!r) return false;
    try {
      r.initTexture(dst);
      const gl = r.getContext(), ps = r.properties.get(src), pd = r.properties.get(dst);
      if (!ps.__webglTexture || !pd.__webglTexture) return false;
      const fb = gl.createFramebuffer();
      r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
      r.state.bindTexture(gl.TEXTURE_3D, pd.__webglTexture);
      for (let z = 0; z < layers; z++) {
        gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, ps.__webglTexture, 0, z);
        gl.copyTexSubImage3D(gl.TEXTURE_3D, 0, 0, 0, z, 0, 0, W, H);
      }
      r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      return true;
    } catch (e) { console.warn('lv atlas copy failed', e); return false; }
  }
  lvAlloc() {
    if (!this.lv) this.lvAtlas(1);
    const L = this.lv;
    if (L.free.length) return L.free.pop();
    if (L.next < L.cap) return L.next++;
    this.lvAtlas(L.depth * 2);   // full: grow in place (slots keep their volumes)
    return this.lv.next++;
  }
  // stand-in volume for a slot whose real one is still on its way: the section's last light grid (a freed
  // slot still holds another section's light - a sunlit one showed as a white flash), dark where unknown
  lvFallback(c, cy) {
    const v = new Uint8Array(20 * 20 * 20 * 4);
    let g = c.light.get(cy);
    // its own light not here yet: the nearest known section of the column (above first), else open sky above the
    // surface band and dark below it. An all-zero volume drew whole sections pitch black (tree canopies as black cubes).
    for (let k = 1; g === undefined && k <= 3; k++) g = c.light.get(cy + k) ?? c.light.get(cy - k);
    if (g === undefined) { const b = this.band(c); g = b && cy > b[0] + 1 ? 15 << 4 : 0; this.stats.lvGuess = (this.stats.lvGuess || 0) + 1; }
    let o = 0;
    for (let z = -2; z < 18; z++) for (let y = -2; y < 18; y++) for (let x = -2; x < 18; x++, o += 4) {
      const lx = x < 0 ? 0 : x > 15 ? 15 : x, ly = y < 0 ? 0 : y > 15 ? 15 : y, lz = z < 0 ? 0 : z > 15 ? 15 : z;
      const l = typeof g === 'number' ? g : g[lx + (lz << 4) + (ly << 8)], s = l >> 4, b = l & 15;
      v[o] = (s << 4) | b; v[o + 1] = (b << 4) | b;
    }
    return v;
  }
  lvFree(slot) { this.standIn.delete(slot); this.volQ?.delete(slot); if (this.lv && slot < this.lv.cap) { this.lv.free.push(slot); this.lv.filled?.delete(slot); } }
  lvUpload(slot, vol) {
    const L = this.lv, r = this.game.renderer;
    if (!L) return;
    (L.filled ||= new Set()).add(slot);   // slots holding a real volume (tests: never draw an empty one)
    if (!r) return;
    this._bytes = (this._bytes || 0) + vol.byteLength;
    this.texSub(L.tex, true, (slot % L.SX) * 20, (Math.floor(slot / L.SX) % L.SY) * 20, Math.floor(slot / (L.SX * L.SY)) * 20, 20, 20, 20, vol);
  }
  // raw texSubImage into a three texture: no gl.getParameter calls (renderer.copyTextureToTexture
  // queries unpack state, which forces a GPU round trip - seconds on a software GL, a stall on any)
  texSub(tex, is3D, x, y, z, w, h, d, data) {
    const r = this.game.renderer, gl = r.getContext();
    let p = r.properties.get(tex);
    if (!p.__webglTexture) { r.initTexture(tex); p = r.properties.get(tex); }
    if (!p.__webglTexture) return;
    r.state.bindTexture(is3D ? gl.TEXTURE_3D : gl.TEXTURE_2D, p.__webglTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (is3D) gl.texSubImage3D(gl.TEXTURE_3D, 0, x, y, z, w, h, d, gl.RGBA, gl.UNSIGNED_BYTE, data);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  key(cx, cz) { return cx + ',' + cz; }

  setDim(dim) {
    this.stats.dimT = performance.now(); this.stats.ttfr = null;
    for (const c of this.cols.values()) { this.disposeChunk(c); this.freeSlots(c); }
    for (const g of this.groups.values()) this.disposeGroup(g);
    for (const k of [...this.overrides.keys()]) this.dropOverride(k);
    this.groups.clear(); this.swapQ.clear(); this.volQ?.clear(); this.fading.clear(); this.standIn.clear(); this.tileOwner.clear(); this.cols.clear(); this.chunks.clear(); this.inbox.length = 0; this._lc = null;
    this.dim = dim; this.gen++; this.rdCur = 2; this.stats.inflight = 0; this.out.clear(); this._urgentOut = 0; this._groundOut = 0; this.deferred.clear();
    this.worker.postMessage({ t: 'dim', dim });
    this.editTops.clear();
    this.worker.postMessage(this._savedMsg(dim, true));
    // idle workers plan the region around the player (routes, composed scenes) before their first job
    const pp = this.game.player?.pos; if (pp) this.worker.postMessage({ t: 'prewarm', dim, x: pp.x, z: pp.z });
    this.syncWaterlogged();
  }
  // the player's edits and stored full sections of one realm, as the workers take them ('saved')
  _savedMsg(dim, tops = false) {
    const saved = [];
    for (const [k, m] of this.modified) {
      const [d, sk] = k.split('|');
      if (!(m instanceof Map)) continue;
      const [cx, cy, cz] = sk.split(',').map(Number);
      if (tops) this._noteEditTop(+d, cx, cy, cz, m);
      if (+d === dim) saved.push([sk, Uint16Array.from(m.keys()), Uint16Array.from(m.values())]);
    }
    const pins = [];
    for (const [k, msg] of this.pinned) { const [d, sk] = k.split('|'); if (+d === dim) pins.push([sk, msg]); }
    return { t: 'saved', dim, chunks: saved, pinned: pins };
  }
  // A worker that holds jobs but has said nothing for 30 s (killed for memory, wedged) is replaced by a fresh one with
  // the same state; its unanswered jobs are freed and their columns asked again. Before this, a lost worker kept its
  // jobs "in flight" for good: the cap filled, nothing streamed (chunks 0, inflight 21 after an hour) until a reload.
  respawnWorker(w) {
    const i = this.workers.indexOf(w); if (i < 0 || !this._initMsg) return;
    this.lostWorker(w);
    try { w.terminate?.(); } catch (e) { /* gone already */ }
    const nw = this._mkWorker();
    this.workers[i] = nw;
    nw.postMessage(Object.assign({}, this._initMsg, { wasmModule: this.coreMode === 'wasm' ? this.wasmModule : null }));
    for (const m of this._replay.values()) nw.postMessage(m);
    nw.postMessage({ t: 'dim', dim: this.dim });
    nw.postMessage(this._savedMsg(this.dim));
    const cells = []; for (const k of waterlogged) { const [d, rest] = String(k).split(':'); if (+d === this.dim && rest) cells.push([...rest.split(',').map(Number), true]); }
    nw.postMessage({ t: 'wl', dim: this.dim, reset: true, cells });
    // its columns' 2x2 groups are re-merged by the new worker as their columns are asked again
    for (const c of this.cols.values()) if (this.jobWorker(c.cx, c.cz) === nw) { c.sig = ''; }
    this.stats.respawns = (this.stats.respawns || 0) + 1;
    console.warn('EW-worker replaced', i);
    globalThis.__ewErr?.('worker', 'chunk worker ' + i + ' silent for 90 s: replaced');
  }
  // every second: free jobs nobody will answer (worker silent, or a reply lost), replace silent workers
  watchdog(now = performance.now()) {
    if (now - (this._wdT || 0) < 1000) return;
    // the frame loop was away (tab hidden, the page frozen, a long stall): that time does not count against the jobs out,
    // or every one of them "expired" on resume and the whole near ring was asked for again (a burst of re-merges and
    // geometry swaps right when the player comes back, on top of the replies that were waiting in the inbox)
    const gap = this._wdT ? now - this._wdT : 0;
    if (gap > 5000) { for (const o of this.out.values()) o.t += gap - 1000; this.stats.wdGaps = (this.stats.wdGaps || 0) + 1; }
    this._wdT = now;
    const s = this.stats;
    for (const [id, o] of this.out) {
      // Leif's M1 2026-11-29 (jobs 1-36 s, 4 workers replaced in 5 min, holes everywhere): a loaded machine's workers are
      // slow, not lost. Expiring a job at 20 s asked the column again on top of the queue that was already late, and the
      // queues snowballed; a job now waits 45 s when its worker is quiet, 2 minutes while the worker still talks
      const age = now - o.t, quiet = now - (o.w._heard || 0) > 15000;
      if (age < 45000 || (!quiet && age < 120000)) continue;
      this.out.delete(id); this.freedSlot(o);
      const c = this.cols.get(o.k); if (c && (!o.c || o.c === c)) { c.jobs = Math.max(0, c.jobs - 1); c.sig = ''; }
      s.expired = (s.expired || 0) + 1;
    }
    for (const w of [...this.workers]) {
      if (now - (w._heard || 0) < 90000) continue;   // replaced only after 90 s of silence (30 s replaced busy workers, losing their work and caches)
      let held = false; for (const o of this.out.values()) if (o.w === w) { held = true; break; }
      if (held) this.respawnWorker(w); else w._heard = now - 80000;   // idle and quiet: ask again in 10 s
    }
  }
  // generation statistics (F3 and perf samples): per worker queue / in flight / job ms, the generation split per
  // generated section (terrain, caves, flora, ores, structures, plan), plan reuse, first visits vs revisits, view fill
  genStats() {
    const ws = this.stats.wstat || [], outN = new Map();
    for (const o of this.out.values()) outN.set(o.w, (outN.get(o.w) || 0) + 1);
    const per = this.workers.map((w, i) => ({ q: ws[i]?.pending ?? null, out: outN.get(w) || 0, jobMs: ws[i]?.jobMs ?? null, secMs: ws[i]?.secMs ?? null, gens: ws[i]?.gens ?? 0, mb: ws[i]?.mb ?? null }));
    const split = {}, plan = { calls: 0, fresh: 0 }, visit = { first: 0, firstMs: 0, re: 0, reMs: 0 };
    let gens = 0;
    for (const w of ws) if (w) {
      gens += w.gens || 0;
      for (const k in w.gpMs || {}) split[k] = (split[k] || 0) + w.gpMs[k];
      plan.calls += w.plan?.calls || 0; plan.fresh += w.plan?.fresh || 0;
      const v = w.visit; if (v) { visit.firstMs += v.firstMs * v.first; visit.first += v.first; visit.reMs += v.reMs * v.re; visit.re += v.re; }
    }
    for (const k in split) split[k] = gens ? +(split[k] / gens).toFixed(2) : 0;
    if (visit.first) visit.firstMs = +(visit.firstMs / visit.first).toFixed(1); if (visit.re) visit.reMs = +(visit.reMs / visit.re).toFixed(1);
    const cache = { hits: 0, miss: 0, bytes: null, onW: 0, err: 0, why: null }; for (const w of ws) if (w?.cache) { cache.hits += w.cache.hits; cache.miss += w.cache.miss; if (w.cache.bytes != null) cache.bytes = w.cache.bytes; cache.onW += w.cache.on ? 1 : 0; cache.err += w.cache.err || 0; if (w.cache.why) cache.why = w.cache.why; }
    cache.on = cache.onW > 0;   // workers with the cache on (onW) and the last reason one went off (why)
    return { per, split, gens, cache, plan: { calls: plan.calls, reuse: plan.calls ? +(1 - plan.fresh / plan.calls).toFixed(3) : null }, visit, fillMs: this.stats.fillMs ?? null, fillMax: this.stats.fillMax ?? null };
  }
  // F3 lines (src/ui.js debug overlay)
  genStatsHTML() {
    const g = this.genStats(), f = (v) => v == null ? '·' : v;
    const per = g.per.map((p, i) => `w${i} q${f(p.q)}/${p.out} ${f(p.jobMs)}ms ${f(p.mb)}MB`).join(' &nbsp; ');
    const split = Object.entries(g.split).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(' · ');
    return `<br>Gen: ${per}<br>ms/section: ${split || '·'} (${g.gens} in 10 s) &nbsp; plan reuse ${g.plan.reuse == null ? '·' : Math.round(g.plan.reuse * 100) + '%'} &nbsp; cache ${g.cache.on ? g.cache.hits + ' hit / ' + g.cache.miss + ' miss' + (g.cache.bytes != null ? ' ' + Math.round(g.cache.bytes / 1e6) + ' MB' : '') : 'off'}<br>` +
      `jobs: new ${g.visit.first} (${g.visit.firstMs} ms) revisit ${g.visit.re} (${g.visit.reMs} ms) &nbsp; view fill ${g.fillMs == null ? '·' : (g.fillMs / 1000).toFixed(2) + ' s'} &nbsp; edit ${this.stats.editMs == null ? '·' : Math.round(this.stats.editMs) + ' ms'} instant ${this.stats.instantMs == null ? '·' : this.stats.instantMs.toFixed(2) + ' ms'}`;
  }
  // time to fill the view: from the first second with a hole in view until there is none (checked twice a second)
  fillTick(now) {
    if (now - (this._fillT || 0) < 500 || !this.game.camera) return; this._fillT = now;
    if (this.game.player?.frozen) return;
    const h = this.holes();
    if (h && !this._holeSince) this._holeSince = now;
    else if (!h && this._holeSince) { const ms = now - this._holeSince; this._holeSince = 0; this.stats.fillMs = Math.round(ms); this.stats.fillMax = Math.max(this.stats.fillMax || 0, Math.round(ms)); }
  }
  // why the world is not playable yet (perf.js stuck-boot watchdog): the first stage that has not happened
  bootReason() {
    const now = performance.now(), b = this.stats.boot || [], p = this.game.player?.pos;
    if (!this._initMsg) return 'world.init never called (start of the world did not get that far)';
    const bad = [];
    this.workers.forEach((w, i) => {
      const r = b[i];
      if (!r) bad.push(`w${i}: no boot message (worker script did not load)`);
      else if (r.init == null) bad.push(`w${i}: modules at ${r.modules} ms but no init`);
      else if (r.core == null) bad.push(`w${i}: wasm core not ready`);
      else if (now - (w._heard || 0) > 15000) bad.push(`w${i}: silent ${Math.round((now - w._heard) / 1000)} s`);
    });
    let have = 0, data = 0, meshed = 0;
    if (p) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const c = this.cols.get(this.key((Math.floor(p.x) >> 4) + dx, (Math.floor(p.z) >> 4) + dz)); if (c?.ready) have++; if (c?.gotData) data++; if (c?.jobs) meshed++; }
    let age = 0; for (const o of this.out.values()) age = Math.max(age, now - o.t);
    const st = `ring ${have}/9 ready, ${data}/9 with data, ${meshed} with jobs out; jobs sent ${this._jid}, in flight ${this.stats.inflight} (oldest ${Math.round(age / 1000)} s), inbox ${this.inbox.length}, swapQ ${this.swapQ.size}, under the player ${p ? this.loadedAt(p.x, p.z, p.y) : '?'}`;
    return (bad.length ? bad.join('; ') + '; ' : '') + st + (this.stats.expired ? `, ${this.stats.expired} jobs expired` : '') + (this.stats.respawns ? `, ${this.stats.respawns} workers replaced` : '');
  }
  // engine stats for the perf sample (src/perf.js): main-side map sizes and the workers' last 'wstat'
  perfSample() {
    const s = this.stats, ws = (s.wstat || []).filter(Boolean), sum = (k) => ws.reduce((a, w) => a + (w[k] || 0), 0), max = (k) => ws.reduce((a, w) => Math.max(a, w[k] || 0), 0);
    let maxAge = 0; const now = performance.now(); for (const o of this.out.values()) maxAge = Math.max(maxAge, now - o.t);
    const out = { out: this.out.size, outAgeMs: Math.round(maxAge), urgentOut: this._urgentOut || 0, deferred: this.deferred.size, inbox: this.inbox.length, swapQ: this.swapQ.size, volQ: this.volQ?.size || 0,
      overrides: this.overrides.size, standIn: this.standIn.size, standInAgeMs: (() => { let a = 0; const t = performance.now(); for (const v of this.standIn.values()) a = Math.max(a, t - v[3]); return Math.round(a); })(), groups: this.groups.size, cols: this.cols.size, tiles: this.tileOwner.size, lvCap: this.lv?.cap || 0, lvUsed: this.lv ? this.lv.next - this.lv.free.length : 0,
      pinned: this.pinned.size, modified: this.modified.size, voidHolds: this.game.stats_voidHolds || 0, editMs: s.editMsMax != null ? Math.round(s.editMsMax) : null, expired: s.expired || 0, respawns: s.respawns || 0,
      w: { secs: sum('secs'), meshed: sum('meshed'), mb: sum('mb'), mbMax: max('mb'), heapMB: max('heapMB') || null, pending: sum('pending'), pendingMax: max('pending'), colLists: sum('colLists'), pinned: max('pinned'), evicted: sum('evicted'),
        jobs: sum('jobs'), jobMs: max('jobMs'), secMs: max('secMs'), genMs: max('genMs'), mergeMs: max('mergeMs'), genColsLRU: max('genColsLRU') } };
    // what is held (eviction must keep these flat while exploring): columns, ready columns, light slots in use / capacity,
    // drawn sections, columns stuck with blocks but no mesh that were asked again; section-ready latency
    out.held = { cols: this.cols.size, chunks: this.chunks.size, slots: this.lv ? this.lv.next - this.lv.free.length : 0, slotCap: this.lv?.cap || 0, sections: s.sections, stuck: s.stuck || 0, culled: s.culled || 0 };
    out.depth = this.depthStats(ws);
    out.ready = this.readyLat();
    out.gen = this.genStats(); s.fillMax = null;
    s.editMsMax = null;
    return out;
  }
  // sections by depth below their column's 2D surface section: [above, surface, -1..-3, -4..-8, deeper]. held = main's block
  // data, sent = in the column's wanted list, drawn = visible to the cull flood; workers: kept, meshed, generated (n, ms
  // per 10 s) summed. Answers Leif 2026-11-29 "why are we generating caves 200 blocks underground while at the surface?"
  depthStats(ws = (this.stats.wstat || []).filter(Boolean)) {
    const g = this.game.gen, B = (cx, cy, cz) => { if (this.dim !== 0 || !g?._chunkTop) return 1; const d = (g._chunkTop(cx, cz) >> 4) - cy; return d < 0 ? 0 : d === 0 ? 1 : d <= 3 ? 2 : d <= 8 ? 3 : 4; };
    const held = [0, 0, 0, 0, 0], sent = [0, 0, 0, 0, 0], drawn = [0, 0, 0, 0, 0];
    for (const c of this.cols.values()) {
      for (const cy of c.secs.keys()) held[B(c.cx, cy, c.cz)]++;
      for (const cy of c.sent) { const b = B(c.cx, cy, c.cz); sent[b]++; if (this.visAt(c.cx, c.cz, cy)) drawn[b]++; }
    }
    const add = (k1, k2) => { const a = [0, 0, 0, 0, 0]; for (const w of ws) { const v = w.depth?.[k2 || k1]; if (v) for (let i = 0; i < 5; i++) a[i] += v[i] || 0; } return a; };
    return { held, sent, drawn, wHeld: add('held'), wMeshed: add('meshed'), wGen: add('gen'), wGenMs: add('genMs') };
  }
  _noteEditTop(dim, cx, cy, cz, m) {
    let any = false; for (const id of m.values()) if (id) { any = true; break; }
    if (!any) return;
    const k = dim + '|' + cx + ',' + cz;
    if (!(this.editTops.get(k) >= cy)) this.editTops.set(k, cy);
  }

  // ---------- terrain register: full sections around the player's places ----------
  // every section within 2 columns sideways and 2 sections up/down of an edit, chest, bed, home or the spawn
  // is stored as it is the first time it is loaded (generated base + edits) and loaded from storage forever
  // after, so later generator changes (caves, ores, ...) cannot alter anything there
  pinAround(x, y, z, dim = this.dim, rc = 2, rs = 2) {
    const cx = Math.floor(x) >> 4, cy = Math.floor(y) >> 4, cz = Math.floor(z) >> 4, lk = dim + '|' + cx + ',' + cy + ',' + cz;
    if (this._pinLast === lk) return; this._pinLast = lk;
    for (let dx = -rc; dx <= rc; dx++) for (let dz = -rc; dz <= rc; dz++) for (let dy = -rs; dy <= rs; dy++) {
      const k = dim + '|' + secKey(cx + dx, cy + dy, cz + dz);
      if (!this.pinned.has(k)) this.pinWant.add(k);
    }
  }
  pinTick() {
    if (!this.pinWant.size) return;
    // FPS builder 2026-12-03: wanted sections that never load (air sections nobody meshes, other dimensions' chests and
    // beds) stayed in pinWant for good and were string-split and looked up on every pump (176 after a 30 s walk; every
    // place the player ever built on a long save). Now a scan runs only when something it waits on changed: a new
    // section arrived, the dimension, the wanted or pinned set; each key is parsed once.
    // chunks.ver too: a section's data lands in this.cols (bumps _secIn) before its column joins this.chunks in
    // checkReady, maybe pumps later; without it the wanted section was never pinned while nothing else arrived
    const pinSig = () => this._secIn + '|' + this.chunks.ver + '|' + this.dim + '|' + this.pinWant.size + '|' + this.pinned.size;
    if (pinSig() === this._pinSig) return;
    const P = (this._pinParse ||= new Map());
    const list = [];
    for (const k of this.pinWant) {
      let p = P.get(k);
      if (!p) { const [d, sk] = k.split('|'), [cx, cy, cz] = sk.split(',').map(Number); p = [+d, sk, this.key(cx, cz), cy]; P.set(k, p); }
      if (p[0] !== this.dim) continue;
      const sec = this.chunks.get(p[2])?.secs.get(p[3]);
      if (!sec) continue;   // not loaded yet: stored when it is
      const msg = sec.toMsg(null), sk = p[1];
      this.pinned.set(k, msg); this.pinNew.add(k); this.pinWant.delete(k); P.delete(k); list.push([sk, msg]);
      if (list.length >= 64) break;
    }
    this._pinSig = list.length >= 64 ? null : pinSig();   // a full batch: the next pump goes on
    if (P.size > 4 * this.pinWant.size + 256) for (const k of P.keys()) if (!this.pinWant.has(k)) P.delete(k);   // cleared wants (a world load)
    if (list.length) { this.worker.postMessage({ t: 'pin', dim: this.dim, list }); if (this._bkw && this._bkPinned === this.pinned) this._bkw.postMessage({ t: 'pins', list: list.map(([sk, msg]) => [this.dim + '|' + sk, msg]) }); }
  }

  // ---------- server register: the whole save, versioned on the server (server/src/main.rs /api/worldsave) ----------
  // meta (every chest and container with its items, homes, spawn, flags, player), every player edit and every
  // stored full section. Posted with the save (at most every 2 minutes, or `now`), restorable by time.
  serverBackup(meta, now = false) {
    if (!meta?.name || typeof fetch !== 'function') return;
    const t = Date.now();
    if (!now && this._bkT && t - this._bkT < 120000) { this._bkLater = meta; return; }
    this._bkT = t; this._bkLater = null;
    const path = '/api/worldsave?world=' + encodeURIComponent(meta.name);
    try {
      // encoding and the POST run in src/backupworker.js; it holds its own copy of the full sections (sent once,
      // then only new ones), so the main thread only hands over meta and the sparse edits
      if (typeof Worker === 'function' && this._bkw !== false) {
        if (!this._bkw) { try { this._bkw = new Worker(new URL('./backupworker.js', import.meta.url), { type: 'module' }); this._bkw.onmessage = (e) => { this.stats.backup = e.data; }; } catch { this._bkw = false; } }
        if (this._bkw) {
          if (this._bkPinned !== this.pinned) { this._bkPinned = this.pinned; this._bkw.postMessage({ t: 'reset', pinned: [...this.pinned] }); }
          // the worker keeps every section's edits; only those changed since the last backup cross over (it copied every
          // edited section every 2 minutes, and saves grow with play). A replaced map (a load, a realm reset) sends all once
          const full = this._bkMods !== this.modified || this._bkSize > this.modified.size; this._bkMods = this.modified; this._bkSize = this.modified.size;
          const keys = full ? this.modified.keys() : (this._modDirty || []), mods = [];
          for (const k of keys) { const m = this.modified.get(k); mods.push(m instanceof Map ? [k, Uint16Array.from(m.keys()), Uint16Array.from(m.values())] : [k, null, null]); }
          this._modDirty = new Set();
          apiBase().then(b => this._bkw.postMessage({ t: 'backup', url: b + path, meta, mods, full }));
          return;
        }
      }
      const body = JSON.stringify(encodeBackup(meta, this.modified, this.pinned));
      api(path, { method: 'POST', body, keepalive: body.length < 60000 }).catch(() => {});
    } catch (e) { console.error('world backup', e); }
  }
  async backups(name) {
    const r = await api('/api/worldsaves?world=' + encodeURIComponent(name), { cache: 'no-store' }).catch(() => null);
    return r && r.ok ? r.json() : [];
  }
  // newest backup at or before `before` (ms), decoded: { meta, modified: Map, pinned: Map } or null
  async fetchBackup(name, before = Infinity) {
    const list = await this.backups(name), pick = list.find(b => b.t <= before);
    if (!pick) return null;
    const r = await api(`/api/worldsave?world=${encodeURIComponent(name)}&t=${pick.t}`, { cache: 'no-store' }).catch(() => null);
    return r && r.ok ? Object.assign(decodeBackup(await r.json()), { t: pick.t }) : null;
  }

  // ---------- instant edits ----------
  // hide one section's vertices inside its group mesh (zero their positions: degenerate quads), uploading
  // only that range
  collapse(grp, key) {
    const r = grp?.secr?.[key]; if (!r) return;
    for (const part in r) {
      const pl = grp.pools[part]; if (!pl) continue;
      const a = pl.geo.attributes.position, [s, n] = r[part];
      a.array.fill(0, s * 3, (s + n) * 3); a.addUpdateRange(s * 3, n * 3); a.needsUpdate = true;
    }
  }
  dropOverride(key) {
    const ov = this.overrides.get(key); if (!ov) return;
    for (const m of ov.meshes) { this.group.remove(m); m.geometry.index = null; m.geometry.dispose(); }
    this.overrides.delete(key);
  }
  // re-mesh section cx,cy,cz here and now from the main thread's blocks and last light, show it over the
  // collapsed old geometry; the worker's re-mesh replaces it
  instantSection(cx, cy, cz, cells = null) {
    const c = this.chunks.get(this.key(cx, cz));
    if (!c || !c.want.has(cy) || !c.secs.has(cy)) return;
    const t0 = performance.now();
    const tb = tablesFor(BLOCKS, TX.COLS || 32, TX.ATLAS_ROWS || TX.COLS || 32);
    const secAt = (sx, sy, sz) => this.column(sx, sz)?.secs.get(sy);
    const lightAt = (sx, sy, sz) => this.column(sx, sz)?.light.get(sy);
    let slot = this.lvOn ? c.slots.get(cy) : undefined;
    const parts = meshSections(secAt, lightAt, cx, cy, cz, tb, { lv: this.lvOn, vol: this.lvOn && slot === undefined }, B.stone ?? 1);
    if (!parts) return;
    if (this.lvOn) {
      if (slot === undefined) { slot = this.lvAlloc(); c.slots.set(cy, slot); c.needVol.add(cy); if (parts.vol) this.lvUpload(slot, parts.vol); }
      else if (cells && this.lv && this.game.renderer) {
        // patch only the edited cells' texels in every volume that holds them (a section's own and the 2-cell shells
        // of its neighbours): the rest keeps the worker's exact RGB light until its re-mesh lands
        const L = this.lv, px = new Uint8Array(4);
        for (const [x, y, z] of cells) {
          const tx = parts.texel(x, y, z); px[0] = tx[0]; px[1] = tx[1]; px[2] = tx[2]; px[3] = 0;
          for (let sx = (x - 2) >> 4; sx <= (x + 2) >> 4; sx++) for (let sy = (y - 2) >> 4; sy <= (y + 2) >> 4; sy++) for (let sz = (z - 2) >> 4; sz <= (z + 2) >> 4; sz++) {
            const nc = sx === cx && sz === cz ? c : this.cols.get(this.key(sx, sz)), sl = nc?.slots.get(sy);
            if (sl === undefined) continue;
            const vx = x - sx * 16 + 2, vy = y - sy * 16 + 2, vz = z - sz * 16 + 2;
            this.texSub(L.tex, true, (sl % L.SX) * 20 + vx, (Math.floor(sl / L.SX) % L.SY) * 20 + vy, Math.floor(sl / (L.SX * L.SY)) * 20 + vz, 1, 1, 1, px);
          }
        }
      }
    }
    const key = cx + ',' + cz + ',' + cy, gk = this.regKey(cx, cy, cz);
    const meshes = [];
    for (const part of ['opaque', 'cutout', 'trans']) {
      const p = parts[part]; if (!p || !p.v) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
      g.setAttribute('lt', new THREE.BufferAttribute(p.lt, 4, true));
      g.setAttribute('fx', new THREE.BufferAttribute(p.fx, 2, false));
      if (this.lvOn) { g.setAttribute('tile', new THREE.BufferAttribute(p.tile || new Uint16Array(p.v).fill(65535), 1, false)); g.setAttribute('ls', new THREE.BufferAttribute(new Uint16Array(p.v).fill(slot ?? 0), 1, false)); }
      g.setIndex(this.indexFor(p.v / 4)); g.setDrawRange(0, (p.v / 4) * 6);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(8, 8, 8), 14);
      for (const mesh of this.meshesFor(g, part, p)) {   // trans: water (depth) and/or glass (blend) meshes on one geometry
        mesh.position.set(cx * 16, cy * 16, cz * 16); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        meshes.push(mesh);
      }
    }
    // swap in the same frame: the new override goes in before the old one (or the group's range) goes out
    for (const m of meshes) this.group.add(m);
    this.dropOverride(key);
    this.overrides.set(key, { meshes, seq: this.editSeq, gk, key });
    const grp = this.groups.get(gk); if (grp) this.collapse(grp, key);
    this.stats.instantMs = performance.now() - t0;
  }
  disposeGroup(g) {
    for (const p of Object.values(g.pools || {})) p.dispose();
    for (const m of g.meshes) this.group.remove(m);
    g.pools = {}; g.meshes = [];
  }
  disposeChunk(c) {
    // detach the shared quad index first: disposing a geometry frees its index buffer on the GPU,
    // which would force every other chunk's shared index to be uploaded again
    for (const m of c.meshes) { this.group.remove(m); m.geometry.index = null; m.geometry.dispose(); }
    c.meshes = [];
  }
  // End-to-end texture audit of what is drawn: every volume-lit quad's tile attribute (the tile the worker wrote)
  // against main's block definition at that cell (the texture main paints at that index). Returns
  // { quads, checked, bad: [{ at, block, want, got }] }; 'bad' empty = every face shows its own texture.
  // devtools / tests: game.world.tileAudit()
  tileAudit(maxBad = 40) {
    const out = { quads: 0, checked: 0, bad: [], workerTex: this.stats.tex || null }, nm = (t) => TEX.names[t] ?? '#' + t;
    const axisOf = (n) => { const a = Math.abs(n[0]), b = Math.abs(n[1]), c = Math.abs(n[2]); return a > b && a > c ? 0 : b > c ? 1 : 2; };
    for (const g of this.groups.values()) for (const part in g.pools || {}) {
      const ga = g.pools[part].geo.attributes, P = ga.position?.array, T = ga.tile?.array, UV = ga.uv?.array; if (!P) continue;
      const o = { x: g.ox, y: g.oy, z: g.oz }, C = this.uniforms.cols.value, R = this.uniforms.rows.value;
      const quads = []; for (const sk in g.secr) { const r = g.secr[sk][part]; if (r) for (let k = r[0] / 4; k < (r[0] + r[1]) / 4; k++) quads.push(k); }   // drawn ranges only (freed ones are zero)
      for (const q of quads) {
        let t = T ? T[q * 4] : 65535; out.quads++;
        if (t === 65535) {   // atlas-uv quads (plants, liquids, parts): the tile the uv points into, as the shader samples it
          if (!UV) continue;
          let u = 0, v = 0; for (let k = 0; k < 4; k++) { u += UV[(q * 4 + k) * 2]; v += UV[(q * 4 + k) * 2 + 1]; }
          u /= 4; v /= 4; if (u < 0 || u > 1 || v < 0 || v > 1) continue;
          t = Math.floor(u * C) + Math.floor((1 - v) * R) * C;
        }
        const v = (k) => [P[(q * 4 + k) * 3] / POOL_PS + o.x, P[(q * 4 + k) * 3 + 1] / POOL_PS + o.y, P[(q * 4 + k) * 3 + 2] / POOL_PS + o.z];   // Int16 in 1/POOL_PS blocks
        const a = v(0), b = v(1), c = v(2), d = v(3);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], ax = axisOf(n);
        const cen = [0, 1, 2].map(i => (a[i] + b[i] + c[i] + d[i]) / 4);
        const nl = hypR(n[0], n[1], n[2]) || 1;
        if (Math.max(Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])) / nl < 0.9) {
          // plant crosses (diagonal) and sloped liquid tops: the quad's own cell
          const raw = this.getRaw(Math.floor(cen[0]), Math.floor(cen[1] - (n[1] / nl > 0.5 ? 0.25 : 0)), Math.floor(cen[2]));
          const def = raw > 0 ? BLOCKS[raw] : null; if (!def || !def.tiles) continue;
          const ok = Object.values(def.tiles).includes(t) || (def.parts || []).includes(t);   // compound plants: one sprite per part
          out.checked++; out.plants = (out.plants || 0) + 1;
          if (!ok && out.bad.length < maxBad) out.bad.push({ at: cen.map(x => Math.round(x * 2) / 2), block: def.name + ':' + nm(def.tiles.side), got: nm(t) });
          else if (!ok) out.more = (out.more || 0) + 1;
          continue;
        }
        // the two cells either side of the face; the drawn block is the one whose face (towards the other) has this tile
        const want = [];
        let ok = false, seen = false;
        for (const s of [1, -1]) {
          const p = cen.slice(); p[ax] -= s * 0.5;
          const raw = this.getRaw(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])); if (!(raw > 0)) continue;
          const def = BLOCKS[raw]; if (!def) continue;
          if (def.liquid) { seen = true; if (Object.values(def.tiles || {}).includes(t)) ok = true; else want.push(def.name + ':' + nm(def.tiles?.side)); continue; }
          if (def.shape && def.shape !== 'cube') { ok = true; continue; }
          seen = true;
          const f = ax * 2 + (s > 0 ? 0 : 1), e = faceTile(def, f);   // mesher face order +x, -x, +y, -y, +z, -z
          if (e === t) ok = true; else want.push(def.name + ':' + nm(e));
        }
        if (!seen) continue;
        out.checked++;
        if (!ok && out.bad.length < maxBad) out.bad.push({ at: cen.map(x => Math.round(x * 2) / 2), block: want.join(' | '), got: nm(t) });
        else if (!ok) out.more = (out.more || 0) + 1;
      }
    }
    // the shader's per-tile table (buildTileInfo): each variant a tile draws must be that tile's own family
    // (name#k of the same base), an overlay must be '<name>_overlay'
    const ti = this.uniforms.tileInfo?.value?.image?.data;
    if (ti) {
      const base = (n) => String(n || '').split('#')[0], fam = (n) => base(n);
      out.tileInfoBad = [];
      for (let t = 0; t < TEX.names.length; t++) {
        const x = t % 1024, y0 = Math.floor(t / 1024) * 8, at = (row) => ((y0 + row) * 1024 + x) * 4;
        if (at(7) + 3 >= ti.length) { out.tileInfoBad.push({ tile: TEX.names[t], why: 'outside tile info (' + ti.length / 4096 + ' rows)' }); continue; }
        const cnt = ti[at(0)], ov = ti[at(0) + 3] + ti[at(7) + 3] * 256;
        const own = TEX.names[t], ovName = ov ? TEX.names[ov] : null;
        if (ov && ovName !== own + '_overlay') out.tileInfoBad.push({ tile: own, why: 'overlay ' + ovName });
        for (let v = 0; v < cnt; v++) {
          const o = at(1 + (v >> 1)) + (v & 1) * 2, vt = ti[o] + ti[o + 1] * 256, vn = TEX.names[vt];
          const okFam = ov ? true : fam(vn) === fam(own);
          if (!okFam && out.tileInfoBad.length < maxBad) out.tileInfoBad.push({ tile: own, why: 'variant ' + v + ' is ' + vn });
        }
      }
    }
    return out;
  }
  // The atlas pixels: paint a fresh atlas from the current registries (packs, overrides, mods included) and
  // compare every 16x16 slot with the live atlas the game draws with. Returns { tiles, bad: [{ tile, name }] }:
  // a slot that differs was painted with something else (a stale or misdirected repaint). game.world.atlasAudit()
  atlasAudit(maxBad = 60) {
    const live = this.game.atlasCanvas; if (!live?.getContext || typeof document === 'undefined') return null;
    const fresh = TX.buildAtlas(document.createElement('canvas'));
    const W = Math.min(live.width, fresh.width), H = Math.min(live.height, fresh.height);
    const a = live.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, b = fresh.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const cols = W / 16, out = { tiles: TEX.names.length, size: [live.width, live.height, fresh.width, fresh.height], bad: [] };
    for (let t = 0; t < TEX.names.length; t++) {
      const x0 = (t % cols) * 16, y0 = Math.floor(t / cols) * 16; if (y0 + 16 > H) { out.bad.push({ tile: t, name: TEX.names[t], why: 'outside the live atlas' }); continue; }
      let diff = 0;
      for (let y = 0; y < 16 && !diff; y++) for (let x = 0; x < 16; x++) { const i = ((y0 + y) * W + x0 + x) * 4; if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]) > 12) { diff = 1; break; } }
      if (diff) { if (out.bad.length < maxBad) out.bad.push({ tile: t, name: TEX.names[t] }); else out.more = (out.more || 0) + 1; }
    }
    return out;
  }
  // a worker died: its unanswered jobs free their slots and their columns are asked again
  lostWorker(w) {
    for (const [id, o] of this.out) if (o.w === w) {
      this.out.delete(id); this.freedSlot(o);
      const c = this.cols.get(o.k); if (c && (!o.c || o.c === c)) { c.jobs = Math.max(0, c.jobs - 1); c.sig = ''; }
    }
  }
  freeSlots(c) { for (const s of c.slots.values()) this.lvFree(s); c.slots.clear(); c.needVol.clear(); }

  // Each 8x8-column tile belongs to one worker for good (4x4 had neighbours generated again in several
  // workers: a 6-worker walk generated 570 columns for 262 jobs) (it keeps that tile's section meshes and 2x2 group
  // lists). (Until v0.53 the spawn ring went to one worker so a region was planned once; serial building cost far
  // more than duplicate planning, and shared region planning is coming from worldgen.)
  // the worker that owns the structure whose reach covers column (cx, cz), or undefined. The route list (sites with a reach
  // of 24+ blocks within rd + 12 columns of the player, from gen.st._reachC) is rebuilt every 2 s; a site's worker is the
  // owner of its centre's tile when dealt, else its key's hash; the nearest site wins where reaches overlap. ?siteroute=0 off
  siteWorker(cx, cz) {
    const st = this.game.gen?.st, RC = st?._reachC; if (!RC?.size || this.workers.length < 2) return undefined;
    if (this.siteRouteOn === undefined) this.siteRouteOn = !/[?&]siteroute=0(&|$)/.test(globalThis.location?.search || '');
    if (!this.siteRouteOn) return undefined;
    const now = performance.now(), pp = this.game.player?.pos;
    if (!this._siteRoute || now - (this._siteRouteT || 0) > 2000 || RC.size !== this._siteRouteN) {
      this._siteRouteT = now; this._siteRouteN = RC.size;
      const R = (this.rd + 12) * CW, px = pp?.x ?? cx * CW, pz = pp?.z ?? cz * CW, list = [];
      for (const [key, r] of RC) {
        if (!(r >= 24)) continue;
        const p = key.split(':'), sx = +p[p.length - 2], sz = +p[p.length - 1];
        if (!Number.isFinite(sx) || !Number.isFinite(sz) || Math.abs(sx - px) > R + r || Math.abs(sz - pz) > R + r) continue;
        list.push([sx, sz, r, key]);
      }
      this._siteRoute = list; this.stats.siteRoutes = list.length;
    }
    const x = cx * CW + CW / 2, z = cz * CW + CW / 2; let best = null, bd = Infinity;
    for (const s of this._siteRoute) { const m = s[2] + CW; if (Math.abs(s[0] - x) > m || Math.abs(s[1] - z) > m) continue; const d = Math.abs(s[0] - x) + Math.abs(s[1] - z); if (d < bd) { bd = d; best = s; } }
    if (!best) return undefined;
    const SO = this._siteOwner ||= new Map(); let i = SO.get(best[3]);
    if (i === undefined) {
      const T = this.tileShift ?? 3, tk = ((best[0] >> 4) >> T) + ',' + ((best[1] >> 4) >> T);
      i = this.tileOwner.get(tk);
      if (i === undefined) { let h = 0; for (let n = 0; n < best[3].length; n++) h = (Math.imul(h, 31) + best[3].charCodeAt(n)) | 0; i = ((h >>> 0) % this.workers.length); this.tileOwner.set(tk, i); }
      SO.set(best[3], i);
    }
    return i < this.workers.length ? i : undefined;
  }
  jobWorker(cx, cz) {
    const T = this.tileShift ??= +(globalThis.location?.search?.match?.(/[?&]tile=(\d)/)?.[1] || 3);   // ?tile=2: the old 4x4 (A/B)
    // while the player waits for the ground (world start, teleport, realm change) the 2x2 groups around them are dealt
    // to the workers in turn, so every worker builds part of the spawn ring (one worker used to build it all: 23 s of
    // a 36 s boot on debian, the other workers idle). A group never splits (its merged mesh lives in one worker).
    const gk = 'g' + (cx >> 1) + ',' + (cz >> 1);
    let i = this.tileOwner.get(gk);
    if (i !== undefined) return this.workers[i];
    // round 15 (worldgen-speed builder: a town or castle that a worker's sections touch is planned again in every such worker,
    // 0.5-2.8 s each; a plan holds functions, so it cannot be shared): every column within one structure's reach goes to ONE
    // worker, the group bound there for good (stealGroup leaves it). The reach comes from the sites worker (gen.st._reachC)
    const sw = this.siteWorker(cx, cz);
    if (sw !== undefined) { this.tileOwner.set(gk, sw); (this._siteGroups ||= new Set()).add(gk); this.stats.siteRouted = (this.stats.siteRouted || 0) + 1; return this.workers[sw]; }
    const k = (cx >> T) + ',' + (cz >> T);
    i = this.tileOwner.get(k);
    if (i === undefined) {
      const n = this.workers.length, pp = this.game.player?.pos;
      const gx = (cx >> 1) * 2 + 1, gz = (cz >> 1) * 2 + 1, near = pp && Math.abs(gx - pp.x / 16) <= 3.5 && Math.abs(gz - pp.z / 16) <= 3.5;
      if (this.game.player?.frozen && near) { i = (this._deal = ((this._deal ?? -1) + 1) % n); this.tileOwner.set(gk, i); return this.workers[i]; }
      i = ((((cx >> T) * 7 + (cz >> T) * 13) % n) + n) % n;
      this.tileOwner.set(k, i);
    }
    return this.workers[i];
  }
  // list: the sections this column should show; data: sections whose blocks main needs;
  // remesh: sections whose light may have changed; geo: sections whose blocks changed
  // Every job has an id and gets exactly one answer (mesh or skip) with it; only answered ids free in-flight
  // slots, so counts never drift. Hard cap: beyond workers*8 in flight only edit/fluid jobs (p <= -2) go out;
  // a capped column is simply asked again by update().
  // Only a player-sized edit (p -3) may go past the cap, and at most 8 of those at a time. Re-meshes (fluid flow,
  // random ticks, light, neighbours) for a column that already has a job out, or over the cap, are merged into one
  // deferred re-mesh per column, sent by pump() when the column's job is answered and there is room (v0.51 on
  // Leif's M1: 470-580 jobs in flight from flowing water and ticks).
  capOf() { return this.workers.length * (this.game.mobile ? 6 : 8); }
  // a job's slot came back (answered, expired or its worker lost): the in-flight, urgent and ground counters follow
  freedSlot(o) {
    this.stats.inflight = Math.max(0, this.stats.inflight - 1);
    if (o?.u) this._urgentOut = Math.max(0, (this._urgentOut || 0) - 1);
    if (o?.g) this._groundOut = Math.max(0, (this._groundOut || 0) - 1);
  }
  job(c, p, { data = [], remesh = [], geo = [], force = false, list = c.sent, vol = [...c.needVol], need = [], vp = null, stream = false, ground = false } = {}) {
    // a volume-only request (a section drawn with a stand-in light volume) is cheap and visible: it goes past the
    // cap like an edit instead of waiting behind the streaming queue
    const volOnly = vol.length > 0 && !data.length && !need.length && !remesh.length && !geo.length && !force && !c.jobs;
    const full = this.stats.inflight >= this.capOf(), urgent = (p === -3 || volOnly) && (this._urgentOut || 0) < 16;
    const remeshOnly = !data.length && !need.length && !force;
    if (!urgent && remeshOnly && (c.jobs > 0 || full)) {
      const d = c.defer || (c.defer = { p, remesh: new Set(), geo: new Set() });
      d.p = Math.min(d.p, p); for (const s of remesh) d.remesh.add(s); for (const s of geo) d.geo.add(s);
      this.deferred.add(c); this.stats.deferred = (this.stats.deferred || 0) + 1;
      return false;
    }
    // the ground under and around the player and the path just ahead (streaming tier 0) are never capped: they are the
    // work that matters most, and a cap that let them wait behind far columns was round 13's streaming bug
    // (round 14: the bypass is bounded, GROUND_OUT at a time: on Leif's v0.53.134 the whole predicted path counted as ground
    // and 101-121 jobs were out on 5 workers against a cap of 40)
    if (!urgent && full && (!ground || (this._groundOut || 0) >= GROUND_OUT)) { c.sig = ''; this.stats.capped = (this.stats.capped || 0) + 1; return false; }
    if (c.defer) { for (const s of c.defer.remesh) remesh = [...remesh, s]; for (const s of c.defer.geo) geo = [...geo, s]; c.defer = null; this.deferred.delete(c); }
    const id = ++this._jid, w = this.jobWorker(c.cx, c.cz);
    (this._gAsked ||= new Set()).add((c.cx >> 1) + ',' + (c.cz >> 1));   // its 2x2 group now lives in that worker (stealGroup)
    this.out.set(id, { k: this.key(c.cx, c.cz), c, w, t: performance.now(), u: urgent, p, s: stream, g: ground });   // p: its priority (reprioritise keeps it current; cancels compare it)
    if (urgent) this._urgentOut = (this._urgentOut || 0) + 1;
    if (ground) this._groundOut = (this._groundOut || 0) + 1;
    this.stats.inflight++; c.jobs++;
    const tint = this.lvOn && !c.tinted;
    w.postMessage({ t: 'load', id, dim: this.dim, cx: c.cx, cz: c.cz, p, gen: this.gen, list, need, vp, stream, data, remesh, geo, force, vol, tint, es: this.editSeq, g: ground || undefined });
  }
  // a volume-only request for a ready column (sections drawn with a stand-in light volume), at most one every 2 s per column
  volAsk(c, p) {
    const now = performance.now();
    if (c.volAskT && now - c.volAskT < 2000) return false;
    c.volAskT = now;
    return this.job(c, p, {});
  }
  // upload finished meshes until the frame budget is spent (keeps frames smooth while the world streams in)
  // While loading (frozen) the caller passes a big budget; in play the budget is at most 2 ms, 1 ms
  // after a long frame, and a frame uploads at most ~1.5 MB of new geometry/volumes (the GPU upload
  // happens at render time, so bytes are paced too).
  pump(budgetMs = 4) {
    const t0 = performance.now(), s0 = this.stats;
    const su = this.game.sky?.u; if (su) { this.uniforms.sunDir.value.copy(su.sunDir.value); this.uniforms.fogSun.value.copy(su.sunCol.value); }
    const br = this.game.settings?.brightness; if (typeof br === 'number') this.uniforms.bright.value = Math.max(0, Math.min(1, br));
    const dt = this._pumpT ? t0 - this._pumpT : 16; this._pumpT = t0;
    const loading = budgetMs > 4;
    this.watchdog(t0); this.fillTick(t0); this._instBudget = 3;
    this.pinTick();
    for (const f of this.fluidJobs.values()) {   // fluid flow batched per column per frame
      const c = this.chunks.get(this.key(f.cx, f.cz)); if (!c) continue;
      const remesh = [...new Set([...f.lit, ...f.geo])].filter(s => c.want.has(s));
      if (remesh.length) this.job(c, -2, { remesh, geo: [...f.geo].filter(s => c.want.has(s)) });
    }
    this.fluidJobs.clear();
    // deferred re-meshes: one per column, once its job is answered, within the cap (nearest first is not needed:
    // these are few columns; the streaming ring has its own order)
    for (const c of this.deferred) {
      if (this.stats.inflight >= this.capOf()) break;
      if (!this.chunks.has(this.key(c.cx, c.cz)) && !this.cols.has(this.key(c.cx, c.cz))) { c.defer = null; this.deferred.delete(c); continue; }
      if (c.jobs || !c.defer) { if (!c.defer) this.deferred.delete(c); continue; }
      const d = c.defer; c.defer = null; this.deferred.delete(c);
      const remesh = [...new Set([...d.remesh, ...d.geo])].filter(s => c.want.has(s));
      if (remesh.length) this.job(c, d.p, { remesh, geo: [...d.geo].filter(s => c.want.has(s)) });
    }
    // phones: half the time and a third of the bytes per frame in play (smooth beats fast; Leif 2026-11-27)
    const mob = !!this.game.mobile;
    // Not less after a slow frame: a slow frame is GPU-bound (Leif's M1: GPU 125 ms, 8-18 fps) and the old 1 ms / 0.75 MB
    // after a long frame starved the arrivals: sections meshed in ~150 ms waited 5.6 s here (ready.main p50, v0.53.43).
    // Twice the time while the near ring has holes (columns within 2 of the player not shown yet)
    const pc = this.game.player?.pos, near = pc && this.nearHoles(Math.floor(pc.x / 16), Math.floor(pc.z / 16));
    const budget = loading ? budgetMs : (mob ? 2 : 4) * (near ? 2 : 1);
    const cap = loading ? Infinity : (mob ? 1e6 : 3e6) * (near ? 2 : 1);
    this._bytes = 0;
    while (this.inbox.length && performance.now() - t0 < budget && this._bytes < cap) {
      const m = this.inbox.shift();
      const s = this.stats;
      if (m.t === 'skip' || m.t === 'mesh') {
        const c = m.dim === this.dim && this.cols.get(this.key(m.cx, m.cz));
        // only an outstanding id frees a slot (a reply from before a realm change or a lost worker counts once); the job's
        // own column object is the one whose count drops: a column evicted and asked for again meanwhile is a new object,
        // and its reply used to zero the new column's count while its real job was still out (a second job, more churn)
        const o = m.id !== undefined ? this.out.get(m.id) : null;
        if (o && m.t === 'mesh') m.qt = performance.timeOrigin + o.t;   // when main asked (section-ready latency, doSwap)
        if (m.partial) { /* a batch of a job still running: its id stays out until the last batch */ }
        else if (m.id === undefined || this.out.delete(m.id)) {
          this.freedSlot(o);
          if (o?.c) { if (o.c === c) o.c.jobs = Math.max(0, o.c.jobs - 1); else if (c) s.staleCol = (s.staleCol || 0) + 1; }
          else if (c) c.jobs = Math.max(0, c.jobs - 1);
        }
        if (m.cancelled && c) c.sig = '';   // taken back (cancelStale): asked again if it is still wanted
        if (m.failed && c) { c.sig = ''; c.retryAt = performance.now() + 5000; }   // the worker gave up after its retries: ask again later
        // a skip for a column still owed volumes: ask once more, but not for a skip that merged into a pending job (that job
        // carries the request; re-asking on every such skip ping-ponged a message per frame) and at most every 2 s per column
        if (m.t === 'skip' && !m.merged && c && c.ready && !c.jobs && c.needVol.size) this.volAsk(c, 1);
        // a reply from before a realm change or world reload (gen): its geometry belongs to another world; the id was freed above
        if (m.gen !== undefined && m.gen !== this.gen) { s.staleGen = (s.staleGen || 0) + 1; continue; }
      }
      if (m.t !== 'mesh') continue;
      s.meshed++;
      s.meshMs = s.meshMs * 0.9 + (m.ms || 0) * 0.1;
      if (m.nsec) s.secMs = s.secMs * 0.9 + m.secMs * 0.1;
      if (m.gens) s.genMs = s.genMs * 0.9 + (m.genMs / m.gens) * 0.1;
      if (m.nbytes) { const b = m.bytes / m.nbytes; s.secBytes = s.secBytes ? s.secBytes * 0.95 + b * 0.05 : b; }
      this.onMsg(m);
    }
    // geometry swaps: at most one 2x2 group per frame in play (each is a GPU upload at render time);
    // everything while loading. Urgent edits were swapped at once in onMsg.
    // the nearest group first, and the groups right around the player always (the near ring never lags behind far ones)
    // columns done dithering in: their group's opaque buffer goes back to the discard-free material (same geometry, no upload)
    for (const grp of this.fading) if (!(grp.fadeUntil > t0)) { this.fading.delete(grp); for (const mesh of grp.meshes) if (matOf(mesh) === this.mats.opaqueFade) setMat(mesh, this.mats.opaque); }
    let swaps = 0;
    if (loading) { for (const [gk, e] of this.swapQ) { this.swapQ.delete(gk); this.doSwap(e); swaps++; } }
    else if (this.swapQ.size) {
      const pp = this.game.player?.pos, pgx = pp ? Math.floor(pp.x / 16) : 0, pgz = pp ? Math.floor(pp.z / 16) : 0;
      const order = [...this.swapQ].map(([gk, e]) => [gk, e, ((e.c.cx - pgx) ** 2 + (e.c.cz - pgz) ** 2) / 4]).sort((a, b) => a[2] - b[2]);   // in 2-column units (the old group scale)
      // a group's new light volumes go up over frames first (stageVols: fresh slots, the old mesh keeps drawing meanwhile);
      // the geometry swaps once all of them are in. A 2x2 swap used to upload every new section's 32 KB volume in its
      // frame (swapVolMs up to 72 ms on Leif's M1 while exploring). The near groups (d2 <= 2) may take a second swap
      // in a frame while it is under 6 ms
      // more than one swap a frame while the frame's time and upload bytes allow (one a frame left a fast flight's queue
      // seconds behind: section-ready latency p50 5.7 s on debian, 4.3 s of it waiting here)
      const swapMs = budget;
      for (const [gk, e, d2] of order) {
        const spent = performance.now() - t0;
        if (swaps >= 1 && (d2 > 2 ? spent > swapMs || this._bytes >= cap : spent > 6)) break;
        if (!swaps && d2 > 2 && spent > Math.max(budget, swapMs)) break;
        if (!this.stageVols(e, t0 + Math.max(budget, 1.5))) break;
        this.swapQ.delete(gk); this.doSwap(e); swaps++;
      }
    }
    if (!loading) this.compactTick(t0, budget);
    // paced light-volume updates (doSwap queues them): up to ~1.5 ms or 16 slots a frame, all while loading
    if (this.volQ?.size) {
      const tv = performance.now(); let n = 0;
      for (const [slot, e] of this.volQ) {
        if (!loading && (n >= 32 || performance.now() - tv > 2)) break;
        this.volQ.delete(slot); if (e.lv === this.lv) { this.lvUpload(slot, e.vol); n++; }
      }
      s0.volQ = this.volQ.size;
    }
    this.cull(performance.now());
    const ms = performance.now() - t0;
    s0.pumpMs = ms; s0.pumpBytes = this._bytes;
    if (!loading) { (this.pumpLog ||= []).push(ms); if (this.pumpLog.length > 1200) this.pumpLog.splice(0, 600); }
  }
  // ---------- visibility culling ----------
  // Which sections can be seen at all: a flood from the camera's section through section faces the workers found joined
  // by air (sectionConn), over the loaded box. Sections it never reaches (caves sealed under the ground you stand on, the
  // surface over the sealed cave you are in) are left out of their group's draw groups; nothing visible changes.
  // Conservative by construction: unknown connectivity counts as open, anything outside the box counts as visible, and the
  // flood ignores the view direction (three's per-mesh frustum test does that per frame), so turning never changes what
  // is hidden (Leif 2026-11-29: a frustum-based cull popped sections in for a frame when looking back fast). It runs
  // again only when the camera enters another section (at once, called again right before render) or new connectivity
  // landed (a mesh, a dug tunnel), at most every 100 ms for the latter. Typed arrays, no strings: ~1 ms (the string /
  // frustum flood measured 35-80 ms in node, 527 ms max on debian).
  cull(now = performance.now()) {
    const cam = this.game.camera;
    if (!this.cullOn || !cam || this.game.player?.frozen) return;
    cam.getWorldPosition(_v3);
    const cx = Math.floor(_v3.x / 16), cy = Math.floor(_v3.y / 16), cz = Math.floor(_v3.z / 16);
    const moved = cx !== this._cullCx || cy !== this._cullCy || cz !== this._cullCz;
    // the leaf field's coverage changed (columns joined / left its bands, field on / off): only the draw ranges change
    const lf = this.game?.leafField, lfs = (this.uniforms.leafFR?.value > 0 && !this.noLeafSkip ? 1 : 0) + ':' + (lf?.covVer || 0);   // noLeafSkip: A/B switch
    if (lfs !== this._lfSig) { this._lfSig = lfs; if (!moved && !this._connDirty && this.vis) { for (const grp of this.groups.values()) this.applyCull(grp); return; } }
    // a face that opened (a dug tunnel, a section back to unknown) re-floods within 100 ms: until then something visible
    // could stay hidden. Faces that only closed (a section streamed in: unknown counts as open) can wait 400 ms, since the
    // old verdict only draws more than needed meanwhile (streaming used to re-flood every 100 ms: ~4 ms each on debian)
    if (!moved && !(this._connDirty && now - (this._cullT || 0) >= (this._connGain ? 100 : 400))) return;
    this._cullCx = cx; this._cullCy = cy; this._cullCz = cz; this._cullT = now; this._connDirty = false; this._connGain = false;
    const t0 = performance.now();
    let y0 = Infinity, y1 = -Infinity; const R = Math.min(31, this.rd + 3);
    for (const c of this.cols.values()) if (c.sent.length) { y0 = Math.min(y0, c.sent[0]); y1 = Math.max(y1, c.sent[c.sent.length - 1]); }
    if (y0 === Infinity) return;
    y0 = Math.max(cy - 120, Math.min(y0, cy) - 1); y1 = Math.min(y0 + 254, Math.max(y1, cy) + 1);
    const D = 2 * R + 1, YN = y1 - y0 + 1, N = D * D * YN;
    let stamp = 0, enclosed = true, usedWasm = false;
    const wasmConn = core.cullPrep(N);
    if (wasmConn) {
      wasmConn.fill(0x7fff);
      for (const c of this.cols.values()) {
        const bx = c.cx - cx + R, bz = c.cz - cz + R; if (bx < 0 || bz < 0 || bx >= D || bz >= D || !c.conn?.size) continue;
        const base = (bx * D + bz) * YN;
        for (const [sy, bits] of c.conn) { const by = sy - y0; if (by >= 0 && by < YN) wasmConn[base + by] = bits; }
      }
      const res = core.cullFlood(D, YN, R, cy - y0);
      this._cullVis = res.vis;
      stamp = res.stamp;
      enclosed = res.enclosed;
      usedWasm = true;
    } else {
      if (!this._cullConn || this._cullConn.length < N) { this._cullConn = new Uint16Array(N); this._cullSeen = new Uint32Array(N * 7); this._cullVisJs = new Uint32Array(N); this._cullQ = new Int32Array(N * 7 * 2); this._cullStamp = 0; }
      const conn = this._cullConn, seen = this._cullSeen, visA = this._cullVis = this._cullVisJs, q = this._cullQ;
      stamp = this._cullStamp = (this._cullStamp + 1) >>> 0 || (seen.fill(0), visA.fill(0), 1);
      // connectivity per box node (x, z, y order), open where unknown
      conn.fill(0x7fff, 0, N);
      for (const c of this.cols.values()) {
        const bx = c.cx - cx + R, bz = c.cz - cz + R; if (bx < 0 || bz < 0 || bx >= D || bz >= D || !c.conn?.size) continue;
        const base = (bx * D + bz) * YN;
        for (const [sy, bits] of c.conn) { const by = sy - y0; if (by >= 0 && by < YN) conn[base + by] = bits; }
      }
      const DX = [YN * D, -YN * D, 1, -1, YN, -YN];   // face 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z in node index steps
      const start = ((R * D) + R) * YN + (cy - y0), cby = cy - y0;
      let qh = 0, qt = 0; q[qt++] = start; q[qt++] = 6; visA[start] = stamp; seen[start * 7 + 6] = stamp;
      while (qh < qt) {
        const n = q[qh++], ef = q[qh++], bits = conn[n];
        const by = n % YN, bz = ((n - by) / YN) % D, bx = ((n - by) / YN - bz) / D;
        for (let f = 0; f < 6; f++) {
          if (ef !== 6 && (f === ef || !(bits & (1 << CULL_PAIR[ef * 6 + f])))) continue;
          if (f === 0 ? bx < R : f === 1 ? bx > R : f === 2 ? by < cby : f === 3 ? by > cby : f === 4 ? bz < R : bz > R) continue;
          if ((f === 0 && bx === D - 1) || (f === 1 && bx === 0) || (f === 2 && by === YN - 1) || (f === 3 && by === 0) || (f === 4 && bz === D - 1) || (f === 5 && bz === 0)) continue;
          const nn = n + DX[f], nf = f ^ 1, sk = nn * 7 + nf;
          if (seen[sk] === stamp) continue; seen[sk] = stamp;
          visA[nn] = stamp; q[qt++] = nn; q[qt++] = nf;
        }
      }
      for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) for (let c2 = -1; c2 <= 1; c2++) {
        const by = cy - y0 + c2; if (by < 0 || by >= YN) continue;
        visA[((R + a) * D + (R + b2)) * YN + by] = stamp;
      }
      for (let bx = 0; bx < D && enclosed; bx++) for (let bz = 0; bz < D; bz++) {
        const base = (bx * D + bz) * YN;
        if (visA[base + YN - 1] === stamp) { enclosed = false; break; }
        if (bx === 0 || bz === 0 || bx === D - 1 || bz === D - 1) { for (let by = 0; by < YN; by++) if (visA[base + by] === stamp) { enclosed = false; break; } if (!enclosed) break; }
      }
    }
    const vis = this.vis = { cx, cz, y0, YN, D, R, stamp, enclosed, has: (k) => { const [x, z, y] = k.split(',').map(Number); return this.visAt(x, z, y); } };
    void vis;
    let hidden = 0;
    for (const grp of this.groups.values()) hidden += this.applyCull(grp);
    for (const ov of this.overrides.values()) { const v = this.vis.has(ov.key); for (const m of ov.meshes) m.visible = v; }
    this.stats.culled = hidden; this.stats.cullWasm = usedWasm; const ms = performance.now() - t0; this.stats.cullMs = Math.max(this.stats.cullMs || 0, ms); this.stats.cullLast = ms;
  }
  visAt(x, z, y) {
    const v = this.vis; if (!v) return true;
    const bx = x - v.cx + v.R, bz = z - v.cz + v.R, by = y - v.y0;
    if (bx < 0 || bz < 0 || by < 0 || bx >= v.D || bz >= v.D || by >= v.YN) return true;
    return this._cullVis[(bx * v.D + bz) * v.YN + by] === v.stamp;
  }
  // a region's draw groups over its visible section runs per pool (no hidden section: the whole used range, one draw call,
  // plain material); a run spans freed (zeroed) ranges between drawn sections, so holes cost no extra draw call. Hidden:
  // not reached by the flood, or a band section of a column not ready yet. Returns how many of its sections are hidden
  // Per call it only reads one state byte per section (0 drawn, 1 hidden, 2 leaf range skipped) into the group's cached list
  // (built with the ranges, so the keys are split once per layout, not per call) and redoes the draw groups only when a byte
  // changed: the flood calls this for every group, ~100 times a frame while streaming (r5 probe: 4.2 ms a frame in string
  // signatures before)
  applyCull(grp) {
    if (!grp.secr) return 0;
    let hidden = 0;
    const hid = grp.hid ||= new Set();
    const cull = this.cullOn && this.vis;
    // leaf faces of the columns the particle leaf field draws: the chunk shader discards all their fragments (leafCov), so
    // their range (the first r[2] vertices of the cutout part, worker.js leafFirst) is not drawn at all
    const lf = this.game?.leafField, lfOn = !this.noLeafSkip && !!lf?.covers && this.uniforms.leafFR?.value > 0;
    if (!grp.ranges) {   // per part, in buffer order; the section list (key, x, z, y, column key, has a leaf range)
      grp.ranges = {};
      const cl = grp.cl = [];
      for (const sk in grp.secr) {
        const p = sk.split(',').map(Number), i = cl.length, R = grp.secr[sk];
        cl.push([sk, p[0], p[1], p[2], p[0] + ',' + p[1], !!R.cutout?.[2]]);
        for (const part in R) { const r = R[part]; (grp.ranges[part] ||= []).push([i, r[0], r[1], r[2] || 0]); }
      }
      for (const part in grp.ranges) grp.ranges[part].sort((a, b) => a[1] - b[1]);
      grp.fl = new Uint8Array(cl.length); grp.cullSig = null;
    }
    const cl = grp.cl, fl = grp.fl;
    let changed = grp.cullSig === null, any = false;
    for (let i = 0; i < cl.length; i++) {
      const e = cl[i];
      const f = (cull && !this.visAt(e[1], e[2], e[3])) || this.held(this.cols.getN(e[1], e[2]), e[3]) ? 1 : lfOn && e[5] && lf.covers(e[1] * 16, e[2] * 16) ? 2 : 0;
      if (f === 1) hidden++;
      if (f) any = true;
      if (f !== fl[i]) { fl[i] = f; changed = true; }
    }
    if (!changed) return hidden;
    grp.cullSig = any ? 1 : 0;
    hid.clear(); for (let i = 0; i < cl.length; i++) if (fl[i] === 1) hid.add(cl[i][0]);
    const md = this.multiDraw();
    for (const part in grp.pools) {
      const pool = grp.pools[part], g = pool.geo, ranges = grp.ranges[part] || [];
      g.clearGroups();
      if (!any) {
        delete g._md;
        const vis = ranges.length > 0;
        for (const mesh of pool.meshes) { mesh.visible = vis; if (Array.isArray(mesh.material)) mesh.material = mesh.material[0]; }
        continue;
      }
      // the visible runs: one multiDrawElements for all of them where the browser has WEBGL_multi_draw (round 9: the
      // M1 spent ~15 ms a frame issuing ~630 chunk draw calls, one per run), else one draw group each
      const S = md ? (this._cullS || (this._cullS = [])) : null;
      if (S) S.length = 0;
      const add = md ? (s0, c0) => { S.push(s0 / 4 * 6 * 4, (c0 - s0) / 4 * 6); } : (s0, e0) => g.addGroup(s0 / 4 * 6, (e0 - s0) / 4 * 6, 0);
      let runStart = -1, runEnd = 0, drawn = false;
      for (const [i, start0, count0, lq] of ranges) {
        if (fl[i] === 1) { if (runStart >= 0) { add(runStart, runEnd); runStart = -1; } continue; }
        let start = start0, count = count0;
        if (lq && part === 'cutout' && fl[i] === 2) {
          if (runStart >= 0) { add(runStart, runEnd); runStart = -1; }
          start += lq; count -= lq; if (count <= 0) continue;
        }
        if (runStart < 0) runStart = start;
        runEnd = start + count; drawn = true;
      }
      if (runStart >= 0) add(runStart, runEnd);
      if (md) {
        const n = S.length / 2;
        if (!drawn || n === 0) {
          delete g._md;
          for (const mesh of pool.meshes) { mesh.visible = false; if (Array.isArray(mesh.material)) mesh.material = mesh.material[0]; }
          continue;
        }
        let mdo = g._md;
        if (!mdo || mdo.starts.length < n) mdo = g._md = { starts: new Int32Array(Math.max(4, n)), counts: new Int32Array(Math.max(4, n)), n };
        else mdo.n = n;
        for (let k = 0; k < n; k++) { mdo.starts[k] = S[k * 2]; mdo.counts[k] = S[k * 2 + 1]; }
        for (const mesh of pool.meshes) { mesh.visible = true; if (Array.isArray(mesh.material)) mesh.material = mesh.material[0]; }
        continue;
      }
      delete g._md;
      if (!drawn) {
        g.addGroup(0, 0, 0);
        for (const mesh of pool.meshes) { mesh.visible = false; if (!Array.isArray(mesh.material)) mesh.material = [mesh.material]; }
        continue;
      }
      for (const mesh of pool.meshes) { mesh.visible = true; if (!Array.isArray(mesh.material)) mesh.material = [mesh.material]; }
    }
    return hidden;
  }
  // WEBGL_multi_draw for the chunk pools' visible runs (?nomd: one draw group per run, as before)
  multiDraw() {
    if (this._md === undefined) {
      let ok = false;
      try { ok = !new URLSearchParams(globalThis.location?.search || '').has('nomd') && !!this.game?.renderer?.extensions?.has?.('WEBGL_multi_draw'); } catch { ok = false; }
      this._md = ok;
    }
    return this._md;
  }
  indexFor(quads) {
    if (!this.quadIndex || this.quadIndex.count < quads * 6) {
      let n = 1 << 14; while (n < quads) n <<= 1;
      const index = new Uint32Array(n * 6);
      for (let k = 0; k < n; k++) { const o = k * 4, j = k * 6; index[j] = o; index[j + 1] = o + 1; index[j + 2] = o + 2; index[j + 3] = o; index[j + 4] = o + 2; index[j + 5] = o + 3; }
      this.quadIndex = new THREE.BufferAttribute(index, 1);
    }
    return this.quadIndex;
  }
  onMsg(m) {
    if (m.t !== 'mesh' || m.dim !== this.dim) return;
    this.stats.uploads++;
    if (m.marks) this.game.onColumnMarkers?.(m.dim ?? this.dim, m.cx, m.cz, m.marks);   // structure markers (worker-planned)
    const k = this.key(m.cx, m.cz);
    const c = this.cols.get(k);
    if (!c) return;
    // block data always lands, whatever happens to this message's geometry (a newer group message may replace it).
    // The player's edits go on top again: the worker may have built this data before it received an edit made after
    // the request went out (the dug block came back as a solid in main's copy: physics and raycasts against a phantom)
    if (m.data) {
      for (const cy in m.data) if (c.want.has(+cy)) {
        const sec = Section.fromMsg(m.data[cy]), ed = this.modified.get(this.dim + '|' + secKey(m.cx, +cy, m.cz));
        if (ed instanceof Map) for (const [i, id] of ed) sec.set(i, id);
        if (!c.secs.has(+cy)) this.stats.sections++;
        c.secs.set(+cy, sec); this._secIn = (this._secIn || 0) + 1;   // every arrival (pinTick waits on it; stats.sections also falls on eviction)
      }
      c.gotData = true;
    }
    if (m.tint) { this.tintUpload(m.cx, m.cz, m.tint); c.tinted = true; }
    if (m.light) for (const cy in m.light) if (c.want.has(+cy)) c.light.set(+cy, m.light[cy]);
    // face connectivity (cull): the flood runs again only when some section's bits changed (unknown counts as open, so a
    // new all-open section changes nothing either); every mesh used to mark it dirty, a full re-flood per 100 ms while streaming
    if (m.conn) for (const [vx, vz, cy, bits] of m.conn) { const mc = vx === m.cx && vz === m.cz ? c : this.cols.get(this.key(vx, vz)); const cm = mc?.conn; if (!cm) continue; const o = cm.get(cy); if (o !== bits) { cm.set(cy, bits); const was = o ?? 0x7fff; if (was !== bits) { this._connDirty = true; if (bits & ~was) this._connGain = true; } } }
    if (c.editT && m.urgent) {
      const o = performance.timeOrigin, t = performance.now();
      this.stats.editMs = t - c.editT; this.stats.editMsMax = Math.max(this.stats.editMsMax || 0, this.stats.editMs);
      // the worker's clock (rt, st, wt) is not main's (its own timeOrigin: toWorker came out negative in Leif's dumps), so
      // only same-clock differences are kept: waitInWorker = received -> started (behind the section in progress and the
      // queue), inWorker = started -> answered, inQueue = main's inbox; transit = the rest of the total (both message hops)
      const inWorker = m.wt - (m.st || m.rt), waitW = m.st ? m.st - m.rt : 0, inQ = t + o - m.at;
      this.stats.editTrace = { total: Math.round(this.stats.editMs), waitInWorker: Math.round(waitW), inWorker: Math.round(inWorker), inQueue: Math.round(inQ), transit: Math.round(this.stats.editMs - inWorker - waitW - inQ) };
      c.editT = 0;
    }
    if (c.farOnly) { this.stats.farAimData = (this.stats.farAimData || 0) + 1; return; }   // a far-aim column outside the ring: blocks, light and connectivity kept, nothing drawn (farAimTick)
    // its sections join the column's queued swap (every message's sections land, in order, in one swap)
    const gk = k, prev = this.swapQ.get(gk);
    const e = { m, ms: [...(prev?.ms || []), m], c, vols: Object.assign({}, prev?.vols, m.vols || {}), staged: prev?.staged };   // staged: volumes the earlier ones already put up
    if (prev) this.swapQ.delete(gk);
    if (e.staged && m.vols) for (const k in m.vols) e.staged.delete(k);   // a newer volume for a staged slot: doSwap queues it
    if (m.urgent) this.doSwap(e); else this.swapQ.set(gk, e);
  }
  // section-ready latency percentiles over the last swaps (ms): total, wait (for a worker), work, transfer, main. reset: start over
  readyLat(reset = false) {
    const L = this.readyLog || [], keys = ['total', 'wait', 'work', 'xfer', 'main'], out = { n: L.length };
    keys.forEach((k, i) => { const s = L.map(r => r[i]).sort((a, b) => a - b), q = (p) => s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : 0; out[k] = { p50: q(0.5), p95: q(0.95), max: q(1) }; });
    if (reset) this.readyLog = [];
    return out;
  }
  // columns within 2 of the player that are not shown yet (checked at most 4x a second)
  nearHoles(pcx, pcz) {
    const now = performance.now();
    if (this._nhT && now - this._nhT < 250 && this._nhK === pcx + ',' + pcz) return this._nh;
    this._nhT = now; this._nhK = pcx + ',' + pcz; let n = 0;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const c = this.cols.get(this.key(pcx + dx, pcz + dz)); if (!c || !c.ready) n++; }
    return (this._nh = n);
  }
  // upload a queued swap's volumes for sections with no slot yet into fresh slots, until the deadline (at least 2 a call);
  // true once all are in. Existing slots are left to doSwap's paced queue (they still hold the old light, which the
  // drawn mesh uses). e.staged: 'cx,cz,cy' -> { mc, slot }, so doSwap skips their upload
  stageVols(e, until) {
    if (!this.lvOn || !e.vols || !this.game.renderer || !this.stageOn) return true;
    if (!e.stageList) { e.stageList = Object.keys(e.vols); e.stageI = 0; e.staged ||= new Map(); }
    let n = 0;
    while (e.stageI < e.stageList.length) {
      if (n >= 2 && performance.now() > until) { this.stats.staged = (this.stats.staged || 0) + 1; return false; }
      const k = e.stageList[e.stageI++], [vx, vz, cy] = k.split(',').map(Number), mc = this.cols.get(this.key(vx, vz));
      if (!mc || mc.slots.has(cy)) continue;
      const slot = this.lvAlloc(); mc.slots.set(cy, slot); this.lvUpload(slot, e.vols[k]); e.staged.set(k, { mc, slot }); n++;
    }
    return true;
  }
  // ---------- cubic chunks: sections in pooled region buffers ----------
  // Every 16^3 section is its own unit here: its geometry is a range in its region's pooled buffer per material part
  // (src/secpool.js; region = REG_XZ x REG_Y x REG_XZ sections, this.groups), written when its mesh lands, freed when it
  // leaves the window, hidden by the visibility flood on its own. A column's surface band (the part the far view stands
  // in for) is held back until the whole band is in, then shows at once and dithers in on the column's fade clock
  // (lod.js hands over on c.fadeT); sections outside the band (caves under you, air and builds above) show as they land.
  regKey(cx, cy, cz) { return Math.floor(cx / REG_XZ) + ',' + Math.floor(cy / REG_Y) + ',' + Math.floor(cz / REG_XZ); }
  region(cx, cy, cz, make = true) {
    const k = this.regKey(cx, cy, cz);
    let g = this.groups.get(k);
    if (!g && make) {
      const rx = Math.floor(cx / REG_XZ), ry = Math.floor(cy / REG_Y), rz = Math.floor(cz / REG_XZ);
      g = { key: k, rx, ry, rz, ox: rx * REG_XZ * 16, oy: ry * REG_Y * 16, oz: rz * REG_XZ * 16, pools: {}, meshes: [], secr: {}, n: 0, ranges: null, cullSig: null, members: [] };
      this.groups.set(k, g);
    }
    return g;
  }
  pool(g, part) {
    let p = g.pools[part];
    if (p) return p;
    const names = ['position', 'uv', 'lt', 'fx', 'born'];
    if (this.lvOn) names.push('tile', 'ls');
    if (part === 'trans') names.push('wf');
    p = g.pools[part] = new SecPool(names, (q) => this.indexFor(q), part === 'opaque' ? 1024 : 256);
    const hx = REG_XZ * 8, hy = REG_Y * 8;
    p.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(hx, hy, hx).multiplyScalar(POOL_PS), (Math.sqrt(2 * hx * hx + hy * hy) + 1) * POOL_PS);   // Int16 positions in 1/POOL_PS blocks (secpool.js)
    if (part !== 'trans') this.poolMesh(g, p, part, part === 'opaque' && g.fadeUntil > performance.now() ? this.mats.opaqueFade : this.mats[part], part === 'cutout' ? 1 : 0);
    return p;
  }
  poolMesh(g, p, part, mat, order) {
    const m = new THREE.Mesh(p.geo, mat); m.userData.part = part; m.renderOrder = order;
    m.position.set(g.ox, g.oy, g.oz); m.scale.setScalar(1 / POOL_PS); m.matrixAutoUpdate = false; m.updateMatrix();
    p.meshes.push(m); g.meshes.push(m); this.group.add(m); g.cullSig = null;
    return m;
  }
  // the column's band sections are held (not drawn) until the column is ready - except round the player: the column they
  // are in and its 8 neighbours draw every section as it lands. The play gate (main.js: loadedAt) lets the player walk
  // and stand wherever the section's BLOCKS are in, ready column or not, so holding the band there drew the ground they
  // stood on as nothing until the last band section landed (Leif 2026-11-29: "sometimes it decides to make the chunk I'm
  // in invisible"). Those columns skip the hand-over dither (checkReady): they are on screen already
  held(c, cy) {
    if (!c || c.ready || c.early) return false;
    if (this.nearPlayer(c)) { c.early = true; return false; }   // sticky: never hidden again once shown
    const b = this.band(c);
    return !b || (cy >= b[0] && cy <= b[1]);
  }
  nearPlayer(c) {
    const p = this.game.player?.pos; if (!p) return false;
    return Math.abs(c.cx - Math.floor(p.x / 16)) <= 1 && Math.abs(c.cz - Math.floor(p.z / 16)) <= 1;
  }
  // write section cy of column mc from part arrays P[part] (+ the range of it in that part: [start, count] or none);
  // org: the world position the arrays are relative to. Returns the region
  putSec(mc, cy, P, rg, org, vols, es) {
    mc.has ||= new Set(); mc.sb ||= new Map();
    const cx = mc.cx, cz = mc.cz, sk = cx + ',' + cz + ',' + cy, g = this.region(cx, cy, cz);
    const off = [org[0] - g.ox, org[1] - g.oy, org[2] - g.oz];
    const isNew = !mc.has.has(cy), now = performance.now();
    let born = mc.sb.get(cy) || 0;
    if (isNew) born = this.game.player?.frozen || this.held(mc, cy) ? 0 : now / 1000;   // held: born set when the column is ready
    else if (born && now - born * 1000 > FADE_MS) born = 0;
    if (born) mc.sb.set(cy, born); else mc.sb.delete(cy);
    let slot;
    if (this.lvOn) {
      const lit = (rg.opaque?.[1] || 0) + (rg.cutout?.[1] || 0) > 0, ov = this.overrides.get(sk);
      slot = mc.slots.get(cy);
      if (lit && slot === undefined) {
        slot = this.lvAlloc(); mc.slots.set(cy, slot);
        if (!vols?.[sk]) { mc.needVol.add(cy); this.lvUpload(slot, this.lvFallback(mc, cy)); this.standIn.set(slot, [cx, cz, cy, now]); }
      } else if (!lit && slot !== undefined && !(ov && ov.seq > (es ?? -1))) { this.lvFree(slot); mc.slots.delete(cy); mc.needVol.delete(cy); slot = undefined; }
    }
    const R = g.secr[sk] || {};
    if (!g.secr[sk]) g.n++;
    for (const part of ['opaque', 'cutout', 'trans']) {
      const r = rg[part], n = r ? r[1] : 0, old = R[part];
      if (!n) { if (old) { g.pools[part].release(old[0], old[1]); delete R[part]; } continue; }
      const p = this.pool(g, part), src = P[part];
      let s;
      if (old && old[1] >= n) { s = old[0]; if (old[1] > n) p.release(s + n, old[1] - n); }
      else { if (old) p.release(old[0], old[1]); s = p.alloc(n); }
      p.write(s, src, r[0], n, off, part === 'trans' ? 0 : slot, born);
      R[part] = r[2] ? [s, n, r[2]] : [s, n];   // [2]: leaf vertices at the start (worker.js leafFirst)
      this._bytes += n * 28;
      if (part === 'trans') {   // water writes depth, glass blends after it: a mesh for each kind the pool holds
        const fx = src.fx; let water = p.water, other = p.other;
        for (let i = r[0] * 2 + 1, e = (r[0] + n) * 2; i < e && !(water && other); i += 2) { if (fx[i] === 2) water = true; else other = true; }
        if (water && !p.water) { p.water = true; this.poolMesh(g, p, 'trans', this.mats.water, 2); }
        if (other && !p.other) { p.other = true; this.poolMesh(g, p, 'trans', this.mats.trans, 3); }
      }
    }
    if (Object.keys(R).length) g.secr[sk] = R; else { delete g.secr[sk]; g.n--; }
    mc.has.add(cy); g.ranges = null; g.cullSig = null;
    if (born && now - born * 1000 < FADE_MS) this.fadeRegion(g, born * 1000 + FADE_MS);
    return g;
  }
  fadeRegion(g, until) {
    g.fadeUntil = Math.max(g.fadeUntil || 0, until + 100); this.fading.add(g);
    for (const m of g.meshes) if (matOf(m) === this.mats.opaque) setMat(m, this.mats.opaqueFade);
  }
  // section cy of column c leaves: geometry, light slot, blocks, light and connectivity go
  dropSec(c, cy) {
    c.has ||= new Set(); c.sb ||= new Map();
    const sk = c.cx + ',' + c.cz + ',' + cy, g = this.region(c.cx, cy, c.cz, false);
    const R = g?.secr[sk];
    if (R) {
      for (const part in R) g.pools[part]?.release(R[part][0], R[part][1]);
      delete g.secr[sk]; g.n--; g.ranges = null; g.cullSig = null;
      if (g.n <= 0) this.dropRegion(g); else (this._cullTouch ||= new Set()).add(g);   // draw groups redone once (flushCull)
    }
    if (this.overrides.has(sk)) this.dropOverride(sk);
    const slot = c.slots.get(cy); if (slot !== undefined) { this.lvFree(slot); c.slots.delete(cy); }
    c.needVol.delete(cy); c.has.delete(cy); c.sb.delete(cy);
    if (c.secs.delete(cy)) this.stats.sections--;
    c.light.delete(cy);
    const ob = c.conn?.get(cy); if (ob !== undefined) { c.conn.delete(cy); if (ob !== 0x7fff) this._connDirty = this._connGain = true; }   // back to unknown (open)
  }
  // region buffers fragment as sections re-mesh and leave: one region a frame is checked (round robin) and, when a pool's
  // freed ranges or spare capacity pass a quarter of it and it has been at rest for 2.5 s, packed into a right-sized buffer
  // (one upload of that pool)
  compactTick(t0, budget) {
    if (performance.now() - t0 > budget || !this.groups.size) return;
    const keys = this._cmpK && this._cmpI < this._cmpK.length ? this._cmpK : (this._cmpI = 0, this._cmpK = [...this.groups.keys()]);
    const g = this.groups.get(keys[this._cmpI++]); if (!g) return;
    for (const part in g.pools) {
      const pl = g.pools[part]; let used = 0;
      for (const sk in g.secr) used += g.secr[sk][part]?.[1] || 0;
      if (pl.cap < 2048 || (pl.cap - used) < pl.cap / 4 || t0 - (pl.t || 0) < 2500) continue;   // at rest for 2.5 s (no grow / pack thrash while streaming)
      const list = []; for (const sk in g.secr) { const r = g.secr[sk][part]; if (r) list.push([sk, r[0], r[1]]); }
      list.sort((a, b) => a[1] - b[1]);
      const starts = pl.compact(list.map(([, s, n]) => [s, n]), used);
      list.forEach(([sk], i) => { g.secr[sk][part][0] = starts[i]; });
      g.ranges = null; g.cullSig = null; this.stats.compacts = (this.stats.compacts || 0) + 1;
      this._bytes += pl.bytes();
    }
    if (g.ranges === null) this.applyCull(g);
  }
  dropRegion(g) { this.disposeGroup(g); this.groups.delete(g.key); this.fading.delete(g); }
  // the band is in (geometry and blocks): the column is ready - gameplay, the far-view hand-over and the dither-in start
  checkReady(c) {
    if (c.ready || !c.sent.length || this.cols.get(this.key(c.cx, c.cz)) !== c) return false;
    c.has ||= new Set(); c.sb ||= new Map();
    const b = this.band(c);
    for (const cy of c.sent) if ((!b || (cy >= b[0] && cy <= b[1])) && (!c.has.has(cy) || !c.secs.has(cy))) return false;
    c.ready = true; c.gotData = true; this.chunks.set(this.key(c.cx, c.cz), c); this._lc = null; this.game.onChunkLoaded?.(c);
    // meshed and lit: dither in from now (lod.js hands over on this clock); instant while the world loads
    const now = performance.now(), frozen = this.game.player?.frozen || c.early || this.nearPlayer(c);   // round the player: shown already (held)
    c.fadeT = frozen ? now - 1e4 : now;
    for (const cy of c.has) {
      if (b && (cy < b[0] || cy > b[1])) continue;
      const g = this.region(c.cx, cy, c.cz, false), R = g?.secr[c.cx + ',' + c.cz + ',' + cy]; if (!R) continue;
      if (!frozen) { c.sb.set(cy, now / 1000); for (const part in R) g.pools[part].fill('born', R[part][0], R[part][1], now / 1000); this.fadeRegion(g, now + FADE_MS); }
      g.cullSig = null; this._cullTouch.add(g);
    }
    return true;
  }
  // a mesh message's sections: [cx, cz, cy] each with its range per part ({ part: [start, count] }); a listed section
  // with no range in a part is empty there. m.secs (worker.js postBatch) lists them; older 2x2 group messages (and the
  // tests' stubs) list their column's sections in m.list and every member's drawn ones in the parts' secr
  msgSecs(m) {
    const out = new Map(), at = (x, z, y) => { const k = x + ',' + z + ',' + y; let e = out.get(k); if (!e) out.set(k, e = { cx: x, cz: z, cy: y, rg: {} }); return e; };
    if (m.secs) for (const cy of m.secs) at(m.cx, m.cz, cy);
    else for (const cy of m.list || []) at(m.cx, m.cz, cy);
    for (const part of ['opaque', 'cutout', 'trans']) for (const [x, z, y, s, n, lq] of m.mesh?.[part]?.secr || []) at(x, z, y).rg[part] = lq ? [s, n, lq] : [s, n];
    return out;
  }
  doSwap(e) {
    const ms = e.ms || [e.m], vols = e.vols || {};
    const t0 = performance.now();
    this._cullTouch ||= new Set();
    const touched = new Set(), cols = new Set();
    let t1 = t0;
    for (const m of ms) {
      if (m.dim !== this.dim || !this.cols.has(this.key(m.cx, m.cz))) continue;
      const org = m.ox !== undefined ? [m.ox, m.baseY, m.oz] : [m.gx * 2 * CW, m.baseY, m.gz * 2 * CW];
      for (const s of this.msgSecs(m).values()) {
        const mc = this.cols.get(this.key(s.cx, s.cz));
        if (!mc || !mc.want.has(s.cy)) continue;   // left the window meanwhile
        const sk = s.cx + ',' + s.cz + ',' + s.cy;
        touched.add(this.putSec(mc, s.cy, m.mesh || {}, s.rg, org, vols, m.es)); cols.add(mc);
        const ov = this.overrides.get(sk);
        if (ov) { if (ov.seq <= (m.es ?? -1)) this.dropOverride(sk); else this.collapse(this.region(s.cx, s.cy, s.cz), sk); }
      }
      // section-ready latency (Leif: chunk loading must be instant): from main's request to the frame the geometry is in,
      // split into waiting for a worker (request -> job start), worker work (start -> posted), transfer (posted -> main
      // inbox) and main (inbox -> swapped: frame pacing, staging, swap order). Streaming jobs only (urgent edits: editMs)
      if (m.qt && !m.urgent && m.st && (m.secs ? m.secs.length : 1)) {
        const o = performance.timeOrigin + performance.now(), L = this.readyLog ||= [];
        L.push([o - m.qt, m.st - m.qt, m.wt - m.st, m.at - m.wt, o - m.at]); if (L.length > 600) L.splice(0, 300);
      }
    }
    t1 = performance.now();
    // light volumes that came with the sections ('cx,cz,cy'): a slot already holding one keeps showing it until the
    // paced queue (pump) uploads the new one; a fresh slot got it staged ahead (stageVols) or gets it now
    for (const k in vols) {
      const [vx, vz, cy] = k.split(',').map(Number), mc = this.cols.get(this.key(vx, vz));
      const slot = mc?.slots.get(cy);
      if (slot === undefined) continue;
      mc.needVol.delete(cy);
      const st = e.staged?.get(k);
      if (st && st.mc === mc && st.slot === slot && this.lv?.filled?.has(slot)) { this.standIn.delete(slot); continue; }
      this.standIn.delete(slot);
      if (this.lv?.filled?.has(slot)) (this.volQ ||= new Map()).set(slot, { vol: vols[k], lv: this.lv });
      else { this.volQ?.delete(slot); this.lvUpload(slot, vols[k]); }
    }
    // staged slots whose section was not drawn after all (left the window, or no lit geometry): back to the pool
    if (e.staged) for (const [k, st] of e.staged) { const cy = +k.split(',')[2]; if (st.mc.slots.get(cy) === st.slot && !st.mc.has?.has(cy)) { this.lvFree(st.slot); st.mc.slots.delete(cy); } }
    for (const mc of cols) { this.checkReady(mc); if (mc.ready && !mc.jobs && mc.needVol.size) this.job(mc, 1, {}); }
    for (const g of this._cullTouch) touched.add(g); this._cullTouch.clear();
    for (const g of touched) if (this.groups.get(g.key) === g) this.applyCull(g);
    // new connectivity (a dug tunnel) marks the next flood in onMsg, where it lands
    // where main-thread time goes per swap (max since the last perf sample): sections + volume uploads
    const st = this.stats, t2 = performance.now();
    st.swapGeoMs = Math.max(st.swapGeoMs || 0, t1 - t0); st.swapVolMs = Math.max(st.swapVolMs || 0, t2 - t1);
  }

  // surface band of a column from the generator's cheap 2D sample, plus placed blocks above it
  band(c) {
    if (!c.band) {
      const g = this.game.gen;
      let lo = Infinity, hi = -Infinity;
      if (g && g.lodSample) {
        for (const [ox, oz] of [[0, 0], [15, 0], [0, 15], [15, 15], [8, 8]]) {
          const s = g.lodSample(this.dim, c.cx * 16 + ox, c.cz * 16 + oz);
          if (!(s.h >= -1e9) || s.h < -1e8 || (this.dim === 2 && s.h < 0)) continue;
          lo = Math.min(lo, s.h); hi = Math.max(hi, s.h, s.water ?? -Infinity);
        }
      }
      c.band = lo === Infinity ? null : [Math.floor((lo - BAND_BELOW) / 16), Math.floor((hi + BAND_ABOVE) / 16)];
    }
    // with the edit tops folded in, cached per column until an edit top changes (world.update asks for every column of
    // the ring each frame: the 'dim|cx,cz' string and the lookup were a good part of its cost; FPS builder 2026-12-03)
    if (c._bv === this.editTops.ver && c._bb === c.band && c._bd === this.dim) return c._bo;
    const et = this.editTops.get(this.dim + '|' + c.cx + ',' + c.cz);
    c._bv = this.editTops.ver; c._bb = c.band; c._bd = this.dim;
    return (c._bo = et === undefined ? c.band : !c.band ? [et, et] : [c.band[0], Math.max(c.band[1], et)]);
  }

  // Streaming order (Leif: "prioritise the chunks I'm facing"): in view first, nearest first; in front but outside
  // the view next, then the sides; behind the player last (the 2 columns around you count as in view).
  // Leif 2026-11-29: "always generate the one the player wants to move into first, in the direction of travel, so moving
  // is never ever limited". The columns on the path the player will cover in the next 2-4 s (this._path, from the
  // velocity: a segment from the player's column to the predicted one, 1.5 columns wide) come before everything else,
  // nearest along the path first; then the ring in view, then the sides and behind (viewPrio below). null: not on it
  pathPrio(dx, dz) {
    const P = this._path; if (!P) return null;
    const t = Math.max(0, Math.min(1, (dx * P.ax + dz * P.az) / P.l2)), ex = dx - t * P.ax, ez = dz - t * P.az;
    if (ex * ex + ez * ez > 2.25) return null;
    return -30 + t * Math.sqrt(P.l2) + Math.sqrt(ex * ex + ez * ez);
  }
  viewPrio(dx, dz, d2, vis, fx, fz, ax = 0, az = 0, ready = false) {
    const pp = this.pathPrio(dx, dz); if (pp !== null) return pp;
    const d = Math.sqrt(d2), cos = d ? (dx * fx + dz * fz) / d : 1;
    if (this.viewFirst === false) { const ahead = (dx - ax) * (dx - ax) + (dz - az) * (dz - az); return Math.min(d2, ahead) + (vis ? 0 : 24) - (ready ? 0 : 2) - Math.max(0, Math.min(3, dx * fx + dz * fz)); }   // v0.51 order (A/B: ?viewfirst=0)
    if (d2 <= 4.5) return d2 - 8;                                   // the ground around you, any side
    const ahead = (dx - ax) * (dx - ax) + (dz - az) * (dz - az), base0 = Math.min(d2, ahead) - (ready ? 0 : 1);
    // moving fast (sprint, flying, elytra): streaming cannot fill the whole ring in time, so what lies along the way
    // comes first and the sides and back wait (up to 3x their cost at 16+ b/s); the movement direction, not the camera
    const sp = this._speed || 0, mv = this._mv;
    const mcos = sp > 2 && mv && d2 > 0 ? (dx * mv[0] + dz * mv[1]) / Math.sqrt(d2) : 1;
    const base = base0 * (1 + Math.min(2, sp / 8) * (1 - mcos) * 0.5);
    if (vis) return base * (1.15 - 0.15 * cos);
    // off screen: a cost that grows with how far it is outside the view (radians past the frustum's half width), so a
    // near column just past the edge (shown by the next small turn or step) still beats far in-view ones, and behind
    // you comes last. The old buckets (+60 / +300 / +900) left the near sides unloaded while walking (holes).
    const out = Math.max(0, Math.acos(Math.max(-1, Math.min(1, cos))) - (this._hHalf ?? 0.9));
    return base * (1.15 + 0.5 * out) + 6 + 30 * out;
  }
  // the column the crosshair points at within the ring: the camera ray in 4-block steps against the generator's 2D ground
  // height (gen.col: a direct-mapped cache), at most 4 times a second; [cx, cz] or null (sky, or nothing within the ring)
  aimColumn(cam, pcx, pcz, rd) {
    if (!cam || !this.game.gen?.col || this.dim !== 0) return null;
    const now = performance.now(); if (now - (this._aimT || 0) < 250) return this._aim;
    this._aimT = now;
    const farOn = this.farAimOn ??= !/[?&]faraim=0(&|$)/.test(globalThis.location?.search || '');
    const d = _dir.set(0, 0, -1).applyQuaternion(cam.quaternion), o = cam.position, reach = Math.max(rd * CW, farOn ? FAR_AIM : 0);
    let hit = null;
    try {
      for (let t = 4; t <= reach; t += 4) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        const c = this.game.gen.col(Math.floor(x), Math.floor(z));
        if (y <= Math.max(c.h, c.water ?? -1e9) + 1) { hit = [Math.floor(x / CW), Math.floor(z / CW)]; break; }
      }
    } catch { hit = null; }
    // beyond the ring: the far aim (farAimTick) once the crosshair has rested on the same column for FAR_AIM_DWELL
    let far = null;
    if (hit && (hit[0] - pcx) * (hit[0] - pcx) + (hit[1] - pcz) * (hit[1] - pcz) > rd * rd + 1) { far = hit; hit = null; }
    const fk = far ? this.key(far[0], far[1]) : null;
    if (fk !== this._aimFarK) { this._aimFarK = fk; this._aimFarT = now; }
    if (fk && now - this._aimFarT >= (this.farAimDwell ?? FAR_AIM_DWELL)) {
      const F = this.farAim || (this.farAim = new Map()), e = F.get(fk);
      if (e) e.t = now; else { F.set(fk, { cx: far[0], cz: far[1], t: now }); this.stats.farAimAsked = (this.stats.farAimAsked || 0) + 1; }
      if (F.size > FAR_AIM_MAX) { let ok = null, ot = Infinity; for (const [k, v] of F) if (v.t < ot) { ot = v.t; ok = k; } if (ok) F.delete(ok); }
    }
    return (this._aim = hit);
  }
  // the far-aim columns (aimColumn): outside the ring they are created, asked for their surface band only (one job out at a
  // time, past the cap like the ground, bounded by GROUND_OUT), spared by the eviction and by cancelStale while held, and
  // forgotten FAR_AIM_HOLD after the crosshair left them (the eviction then takes the column). Inside the ring the ring
  // loop owns the column. Edits made into them persist (setMany: modified + the workers' overlay) whatever has landed.
  farAimTick(pcx, pcz, rd) {
    const F = this.farAim; if (!F?.size) { if (this.stats.farAimHeld) this.stats.farAimHeld = 0; return; }
    const now = performance.now(); let out = 0;
    for (const o of this.out.values()) if (F.has(o.k)) out++;
    for (const [k, e] of F) {
      if (now - e.t > FAR_AIM_HOLD) { F.delete(k); continue; }
      const dx = e.cx - pcx, dz = e.cz - pcz; if (dx * dx + dz * dz <= rd * rd + 1) continue;   // the ring loop has it
      let c = this.cols.get(k);
      if (!c) { c = { cx: e.cx, cz: e.cz, fadeT: null, secs: new Map(), light: new Map(), conn: new Map(), slots: new Map(), needVol: new Set(), has: new Set(), sb: new Map(), meshes: [], sent: [], sig: '', want: new Set(), jobs: 0, ready: false, band: undefined }; this.cols.set(k, c); }
      if (c.jobs || out >= 1) continue;
      const b = this.band(c); if (!b) continue;
      // data only while outside the ring (onMsg keeps the blocks, light and connectivity, no geometry): an isolated real
      // column drew as a stone pillar on the pixel-art mountainside (its sides meshed against unloaded neighbours, the LOD
      // cell under it collapsed; r15/own/faraim3). The ring loop clears the mark and asks for the geometry (the worker's
      // mesh cache has it) when the ring reaches the column
      c.farOnly = true;
      const list = []; for (let cy = b[0]; cy <= b[1]; cy++) list.push(cy);
      const sig = 'far:' + list.join();
      if (c.sig === sig) continue;
      const want = new Set(list);
      for (const cy of new Set([...c.has, ...c.secs.keys()])) if (!want.has(cy)) this.dropSec(c, cy);
      c.want = want; c.sent = list; c.sig = sig; this._lc = null;
      const data = list.filter(cy => !c.secs.has(cy)), need = list.filter(cy => !c.has.has(cy));
      if (!data.length && !need.length) { this.checkReady(c); continue; }
      const vp = list.map(cy => +Math.abs(cy - b[1]).toFixed(2));   // the top of the band (what the crosshair sees) first
      if (this.job(c, -6, { data, need, list, vp, stream: true, ground: true, vol: this.lvOn ? [...need] : [] }) !== false) out++;
      else c.sig = '';
    }
    this.stats.farAimHeld = F.size; this.stats.farAimOut = out;
  }
  // jobs already queued in the workers follow the view: when the camera turns, their priority is sent again
  // (not cancelled), so what you now face is meshed before what you turned away from
  reprioritise(pcx, pcz, fx, fz) {
    const now = performance.now(); if (now - (this._rpT || 0) < 200) return; this._rpT = now;
    const yawKey = Math.round(Math.atan2(fx, fz) * 8); if (yawKey === this._rpYaw && pcx === this._rpX && pcz === this._rpZ) return;
    this._rpYaw = yawKey; this._rpX = pcx; this._rpZ = pcz;
    const per = new Map();
    for (const o of this.out.values()) {
      if (o.u) continue;
      const c = this.cols.get(o.k); if (!c) continue;
      const dx = c.cx - pcx, dz = c.cz - pcz, d2 = dx * dx + dz * dz;
      _box.min.set(c.cx * 16, (c.sent[0] ?? 0) * 16, c.cz * 16); _box.max.set(c.cx * 16 + 16, ((c.sent[c.sent.length - 1] ?? 8) + 1) * 16, c.cz * 16 + 16);
      const p = this.viewPrio(dx, dz, d2, _frustum.intersectsBox(_box), fx, fz) ?? 2000;
      if (o.s) o.p = p;   // main's copy too: cancelOutranked compares the jobs out by their current priority
      let l = per.get(o.w); if (!l) per.set(o.w, l = []); l.push([c.cx, c.cz, p]);
    }
    for (const [w, list] of per) w.postMessage({ t: 'prio', dim: this.dim, list });
  }
  update(px, pz, py = this.game.player?.pos.y ?? 64) {
    const pcx = Math.floor(px / CW), pcz = Math.floor(pz / CW), pcy = Math.floor(py / 16);
    this._upN = (this._upN + 1) | 0;
    // the player entered another column: the band sections already in of the not-ready columns round them show now (held)
    if (pcx !== this._heldX || pcz !== this._heldZ) {
      this._heldX = pcx; this._heldZ = pcz; this._cullTouch ||= new Set();
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const c = this.cols.get(this.key(pcx + dx, pcz + dz)); if (!c || c.ready || c.early || !c.has?.size) continue;
        for (const cy of c.has) { const g = this.region(c.cx, cy, c.cz, false); if (g) this._cullTouch.add(g); }
      }
    }
    if (this.rdCur > this.rd) this.rdCur = this.rd;
    const rd = this.rdCur;
    const cam = this.game.camera;
    if (cam) { _m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _frustum.setFromProjectionMatrix(_m4); this._hHalf = Math.atan(Math.tan((cam.fov || 70) * Math.PI / 360) * (cam.aspect || 1.78)); }
    // the flood's verdict ranks sections (sealed caves last): it must be the one from where the camera is now (a fall or a
    // teleport would otherwise rank the sections around you by the old place's flood: hidden, asked last)
    this.cull(performance.now());
    const cand = [];
    // predictive streaming: rank columns by distance to where the player will be in ~1.5 s too,
    // and put what the camera sees first
    // vel is blocks per tick (20 ticks/s). Look further ahead the faster you go: walking ~1.5 s, sprinting ~2 s, flying
    // and elytra up to 4 s (capped at the ring), so the columns you are heading into are queued before you see them
    const v = this.game.player?.vel, sp = v ? hypR(v.x, v.z) * 20 : 0, la = Math.min(4, 2 + sp / 12) * 20;
    let ax = v ? (px + v.x * la) / CW - pcx : 0, az = v ? (pz + v.z * la) / CW - pcz : 0;
    { const al = hypR(ax, az), lim = Math.max(1, rd - 1); if (al > lim) { ax *= lim / al; az *= lim / al; } }
    this._speed = sp; this._mv = sp > 0.5 ? [v.x * 20 / sp, v.z * 20 / sp] : null;
    // the path ahead (pathPrio) once moving faster than a stroll; its vertical end too (falling, climbing, flying up)
    this._path = sp > 1 && ax * ax + az * az > 0.25 ? { ax, az, l2: ax * ax + az * az } : null;
    const pcyAhead = v ? Math.floor((py + Math.max(-64, Math.min(64, v.y * la))) / 16) : pcy;
    const fx = cam ? -Math.sin(this.game.player?.yaw || 0) : 0, fz = cam ? -Math.cos(this.game.player?.yaw || 0) : 0;
    // the column under the crosshair (round 14; Leif: "so detailed but I can't interact with it", "why doesn't the real thing
    // load"): the view ray marched against the generator's 2D ground, 4 times a second; that column ranks with the ground
    // ring (tier 0), so the real blocks where the player aims come before the rest of the ring
    const aim = this.aimColumn(cam, pcx, pcz, rd);
    for (let dz = -rd; dz <= rd; dz++) for (let dx = -rd; dx <= rd; dx++) {
      const d2 = dx * dx + dz * dz;
      if (d2 > rd * rd + 1) continue;
      const cx = pcx + dx, cz = pcz + dz;
      let c = this.cols.getN(cx, cz), k = c?._k;   // numeric lookup: no 'cx,cz' string per column per frame
      if (c && !k) k = c._k = this.key(cx, cz);
      // has: sections whose geometry landed (drawn, or empty); sb: per-section dither-in clock (s)
      if (!c) { k = this.key(cx, cz); c = { cx, cz, fadeT: null, secs: new Map(), light: new Map(), conn: new Map(), slots: new Map(), needVol: new Set(), has: new Set(), sb: new Map(), meshes: [], sent: [], sig: '', want: new Set(), jobs: 0, ready: false, band: undefined, _k: k }; this.cols.set(k, c); }
      else if (c.farOnly) { c.farOnly = false; c.sig = ''; }   // a far-aim column (data only) now inside the ring: its geometry is asked for below
      // wanted sections: vertical window around the player + the surface band
      const vw = d2 <= NEAR_R2 ? VW_NEAR : VW_FAR;
      const b = this.band(c);
      // standing above this column's ground: only one section below the player, so the caves
      // underneath stay unloaded (and undrawn) until you go down
      const below = b && pcy > b[0] + 1 ? 1 : vw;
      // far below the ground (The Deep, deep mines: more than 12 sections under the band) the surface band is not streamed:
      // nothing of it can be seen from down there, and its sections took the worker turns the deep sections around the player
      // needed (3000 blocks down, every column still asked for its surface band)
      const bw = b && pcy >= b[0] - 12 ? b : null;
      // the window depends only on (pcy, below, vw, band): cached per column, so the ~450 columns of the ring no longer
      // build a Set, a sorted list and a joined string every tick (world.update was 2-3.8 ms a tick on Leif's M1)
      const wk = ((((pcy + 64) * 128 + (bw ? bw[0] + 64 : 0)) * 128 + (bw ? bw[1] + 64 : 127)) * 32 + below) * 32 + vw;
      if (c._wk !== wk) {
        const ws = new Set();
        for (let cy = pcy - below; cy <= pcy + vw; cy++) ws.add(cy);
        if (bw) for (let cy = bw[0]; cy <= bw[1]; cy++) ws.add(cy);
        c._wk = wk; c._ww = ws; c._wl = [...ws].sort((a, b2) => a - b2); c._ws = c._wl.join();
      }
      const want = c._ww, list = c._wl, sig = c._ws;
      if (c.retryAt && performance.now() < c.retryAt) continue;
      if (sig === c.sig && c.ready && !c.jobs && c.needVol.size) { this.volAsk(c, d2 + 1); continue; }   // volumes still owed
      // stuck: asked, nothing out or queued for it, yet a section it shows has no geometry or no blocks (a reply lost,
      // capped or failed): it would stay a hole (or unready: LOD showing, world.get -1) for good - ask again
      // (a column found whole is not checked again until its sent list, has or secs change, or 64 updates pass)
      if (sig === c.sig && !c.jobs && !this.swapQ.has(k)) {
        const okN = (c.has?.size || 0) * 65536 + c.secs.size;
        if (c._okS !== c.sent || c._okN !== okN || ((this._upN + c.cx) & 63) === 0) {
          if (c.sent.some(cy => !c.has?.has(cy) || !c.secs.has(cy))) { c.sig = ''; c._okS = null; this.stats.stuck = (this.stats.stuck || 0) + 1; }
          else { c._okS = c.sent; c._okN = okN; }
        }
      }
      if (sig === c.sig || c.jobs) continue;
      let vis = true;
      if (cam) { _box.min.set(cx * 16, list[0] * 16, cz * 16); _box.max.set(cx * 16 + 16, list[list.length - 1] * 16 + 16, cz * 16 + 16); vis = _frustum.intersectsBox(_box); }
      let p = this.viewPrio(dx, dz, d2, vis, fx, fz, ax, az, c.ready);
      if (p === null) continue;   // behind the player beyond 2 columns: later, when you turn
      const aimed = !!aim && cx === aim[0] && cz === aim[1]; if (aimed) p = Math.min(p, -7);
      // per section: the vertical distance from the player (air above a little later), the surface band cheap (the far
      // view hands over on it), and what the visibility flood cannot reach (sealed caves) last
      // on the path: the height the player will be at counts as theirs (the sections they are about to enter first)
      const onPath = this._path && this.pathPrio(dx, dz) !== null;
      const vpOf = (cy) => { const dy = onPath && Math.abs(cy - pcyAhead) < Math.abs(cy - pcy) ? cy - pcyAhead : cy - pcy; let o = 0.35 * dy * dy + (dy > 0 ? 0.5 * dy : 0); if (b && cy >= b[0] && cy <= b[1]) o = Math.min(o, 3); if (!this.visAt(cx, cz, cy)) o += 40; return o; };
      const vps = new Map(list.map(cy => [cy, vpOf(cy)]));
      let best = Infinity; for (const cy of list) if (!c.has?.has(cy)) best = Math.min(best, vps.get(cy));
      cand.push({ c, list, sig, want, p: p + (best === Infinity ? 0 : best), p0: p, vps, dx, dz, d2, aimed });
    }
    cand.sort((a, b) => a.p - b.p);
    if (cam) this.reprioritise(pcx, pcz, fx, fz);
    this.cancelStale(pcx, pcz, rd);
    // Dispatch in strict priority order (round 13; Leif 2026-11-30: "we're not even trying to load because other things
    // hundreds of chunks away are being forwarded in the queue", "not a single resource loading the current chunk").
    // Every 8 x 8-column tile belongs to one worker (jobWorker), so the columns ahead of the player usually all queue on
    // one or two workers. The old loop skipped a column whose worker had 7 jobs out and gave the slot to the next one
    // down the list: the columns behind and to the sides (other tiles, other workers) took every slot while the ones in
    // front and the one under the player waited, and turning round "loaded faster" because then the idle workers'
    // tiles were in front. Now:
    //  - tier 0 (the ground under and around the player, and the path just ahead: viewPrio < -3) always goes out, past
    //    every cap (a worker runs its queue by priority, so it is next on its worker);
    //  - the rest go out in order while there is room; once a better column is held back (its worker full, or no room),
    //    lower ones only go to a worker with less than 2 jobs out (no core idles, but nothing worse fills the slots);
    //  - a held-back column takes the slot of a much worse job still queued on its worker (cancelOutranked).
    // Round 14 (Leif's v0.53.134 dumps, 2026-12-02 030902: "why is it loading and scheduling and not cancelling work OVER
    // THERE when I'm over here?? we're not even trying to load the current chunk I'm in"; 101-121 jobs out on 5 workers,
    // 0 of 47 columns round him ready, two workers at 0 queued while the others held 46 / 22 / 16):
    //  - tier 0 is only the ground ring (d2 <= 4.5) and the first ~3 columns of the path, at most GROUND_OUT past the cap
    //    (the whole predicted path counted before);
    //  - while the 5 x 5 round the player is not in, columns behind them beyond 3 are not asked at all (behindHeld), and
    //    cancelStale takes their queued jobs back;
    //  - a dealt 2x2 group that is idle may move to an idle worker (stealGroup).
    let room = Math.max(0, this.workers.length * (this.game.mobile ? 4 : 6) - this.stats.inflight);
    const perW = new Map(), capW = this.game.mobile ? 5 : 7, held = [];
    for (const o of this.out.values()) if (!o.cx) perW.set(o.w, (perW.get(o.w) || 0) + 1);
    // nh: the 5 x 5 round the player is not in; held at most 15 s at a stretch, so a column that can never become ready
    // does not starve what lies behind for good
    const nhNow = performance.now(), nh0 = this.nearHoles(pcx, pcz) > 0;
    if (!nh0) this._nhSince = 0; else if (!this._nhSince) this._nhSince = nhNow;
    const nh = nh0 && nhNow - this._nhSince < 15000, mvOn = this._speed > 2 && this._mv;
    const bx = mvOn ? this._mv[0] : fx, bz = mvOn ? this._mv[1] : fz;   // "behind": against the movement when moving, else the view
    this._behind = [bx, bz, nh]; let behindHeld = 0;
    for (const q of cand) {
      const c = q.c, onGround = q.d2 <= 4.5 || q.aimed, t0 = q.p0 < -3 && (onGround || q.p0 < -26);
      if (nh && !onGround && q.d2 > 9 && q.dx * bx + q.dz * bz < -0.3 * Math.sqrt(q.d2)) { behindHeld++; continue; }
      let qw = this.jobWorker(c.cx, c.cz), nw = perW.get(qw) || 0;
      if (nw >= 2) { const sw = this.stealGroup(c, perW, nw); if (sw) { qw = sw; nw = perW.get(sw) || 0; } }
      if (!t0) {
        if (held.length && nw >= 2) { held.push([q, qw]); continue; }
        if (room <= 0 && nw >= 2) { held.push([q, qw]); continue; }
        if (nw >= capW) { held.push([q, qw]); continue; }
      }
      perW.set(qw, nw + 1);
      // sections leaving the window go now, each on its own (geometry range, light slot, blocks, light)
      c.has ||= new Set(); c.sb ||= new Map();
      for (const cy of new Set([...c.has, ...c.secs.keys()])) if (!q.want.has(cy)) this.dropSec(c, cy);
      c.want = q.want; c.sent = q.list; c.sig = q.sig;
      this._lc = null;
      // blocks and geometry of the sections main lacks; the job lists every shown section (the worker refreshes stale
      // ones), nearest-first by section priority (vp: the worker ranks the job by its next section)
      const data = q.list.filter(cy => !c.secs.has(cy)), need = q.list.filter(cy => !c.has.has(cy));
      if (!data.length && !need.length && !c.needVol.size) { this.checkReady(c); continue; }   // only left the window: no job
      const order = [...q.list].sort((a, b) => q.vps.get(a) - q.vps.get(b));
      // volumes for sections coming back into view (their mesh may be cached in the worker)
      // p: the column's own priority (the worker adds each section's vp itself: it was counted twice)
      if (this.job(c, q.p0, { data, need, list: order, vp: order.map(cy => +q.vps.get(cy).toFixed(2)), stream: true, ground: t0, vol: this.lvOn ? [...new Set([...c.needVol, ...need])] : [] }) === false) { perW.set(qw, nw); continue; }
      room--;
    }
    this.stats.held = held.length; this.stats.behindHeld = behindHeld;
    // chunk workers with a streaming job out right now (the LOD worker budget, lod.js: at most cores - 2 busy workers in all)
    { let bw = 0; for (const n of perW.values()) if (n > 0) bw++; this.stats.busyWorkers = bw; this.stats.workersN = this.workers.length; }
    if (held.length) this.cancelOutranked(held);
    // grow the ring once the current one is (nearly) in
    if (!cand.length && this.stats.inflight < this.workers.length * 2 && this.rdCur < this.rd) this.rdCur++;
    if (!cand.length) this.pregenTick(pcx, pcz, fx, fz);   // only with the whole ring in (it must never take CPU from it)
    this.prewarmTick();
    this.farAimTick(pcx, pcz, rd);
    const drop = [], tDrop = performance.now(), FA = this.farAim;
    for (const [k, c] of this.cols) {
      const dx = c.cx - pcx, dz = c.cz - pcz;
      // eviction is time-sliced (~3 ms a call, the rest next call): a fast flight or a teleport left hundreds of
      // columns at once, every section freed in one frame (world.update 0.2-0.55 s on Leif's M1)
      if (dx * dx + dz * dz > (this.rd + 3) * (this.rd + 3) && !FA?.has(k) && (drop.length < 2 || performance.now() - tDrop < 3)) {
        // every section goes on its own (its range in the region buffers, its light slot, its blocks)
        for (const cy of new Set([...(c.has || []), ...c.secs.keys()])) this.dropSec(c, cy);
        { const pre = c.cx + ',' + c.cz + ','; for (const ok of [...this.overrides.keys()]) if (ok.startsWith(pre)) this.dropOverride(ok); }   // its instant-edit meshes too
        this.disposeChunk(c); this.freeSlots(c); this.stats.sections -= c.secs.size;
        this.cols.delete(k); this.chunks.delete(k); this.swapQ.delete(k); drop.push(k);
      }
    }
    if (drop.length) { this._lc = null; this.worker.postMessage({ t: 'unload', dim: this.dim, keys: drop }); }
    this.flushCull();
  }
  // Work stealing at the 2x2 group level (round 13): the columns ahead of the player usually lie in one or two 8 x 8 tiles,
  // i.e. one or two workers, while the others sit idle (Leif's v0.53.100 dumps: 2 of 5 workers with 0 jobs, 7-10 queued
  // on the others). A 2x2 group that no worker has ever been asked for (no meshes, no group list anywhere) may go to
  // the least busy worker instead of its tile's owner, for good, the way the spawn ring is dealt (jobWorker). Its
  // neighbours may then be generated twice (once in each worker): extra work on cores that were idle.
  stealGroup(c, perW, nw) {
    if (/[?&]steal=0(&|$)/.test(globalThis.location?.search || '')) return null;   // A/B: ?steal=0
    const gk = (c.cx >> 1) + ',' + (c.cz >> 1);
    if (this._siteGroups?.has('g' + gk)) return null;   // bound to its structure's worker (siteWorker): never moved
    if (this._gAsked?.has(gk) || this.tileOwner.has('g' + gk)) {
      // a group already dealt may move again while it is idle (no column of it ready or with a job out: nothing to split,
      // nothing to cancel) and its worker has 4+ queued (round 14: Leif's v0.53.134, two workers at 0 while 84 jobs waited)
      if (nw < 4) return null;
      const gx = (c.cx >> 1) * 2, gz = (c.cz >> 1) * 2;
      for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) { const gc = this.cols.get(this.key(gx + dx, gz + dz)); if (gc && (gc.ready || gc.jobs || gc.has?.size)) return null; }
    }
    let bi = -1, bn = Infinity;
    this.workers.forEach((w, i) => { const n = perW.get(w) || 0; if (n < bn) { bn = n; bi = i; } });
    if (bi < 0 || bn >= 2 || bn >= nw - 1) return null;
    this.tileOwner.set('g' + gk, bi); this.stats.stolen = (this.stats.stolen || 0) + 1;
    return this.workers[bi];
  }
  // Streaming jobs of columns the player has left take their worker turns from the ground round them (Leif 235903, v0.53.73:
  // flying, 27 of 30 slots held by columns behind him at 1-2.7 s a job on his M1, the 49 columns round him never asked:
  // minutes of LOD only). Twice a second: queued jobs of columns outside the current ring go back. The worker answers each
  // with a skip (worker.js 'cancel'), which frees its slot; a started job finishes as before.
  // (Until round 13 it also took back the farthest jobs on any worker while near columns waited: the near columns were
  // waiting for their own worker, the freed slots went to more far columns, which were cancelled again: 1,795-2,142
  // cancels in Leif's v0.53.100 sessions. cancelOutranked below replaces that rule.)
  cancelStale(pcx, pcz, rd) {
    const now = performance.now(); if (now - (this._cxT || 0) < 500) return; this._cxT = now;
    const per = new Map(), B = this._behind, nh = !!(B && B[2]);
    let behind = 0;
    for (const [id, o] of this.out) {
      if (o.u || o.cx) continue;
      const c = o.c || this.cols.get(o.k); if (!c) continue;
      const dx = c.cx - pcx, dz = c.cz - pcz, d2 = dx * dx + dz * dz;
      let take = d2 > (rd + 1) * (rd + 1) && !this.farAim?.has(o.k);   // a far-aim column's job stays
      // round 14: while the ground round the player is missing, streaming jobs of columns behind them beyond 3 go back too
      // (the worker stops a started one at its next section); update() does not ask for them again until the ground is in
      if (!take && nh && o.s && d2 > 9 && dx * B[0] + dz * B[1] < -0.3 * Math.sqrt(d2)) { take = true; behind++; }
      if (take) { o.cx = true; let l = per.get(o.w); if (!l) per.set(o.w, l = []); l.push(id); }
    }
    if (behind) this.stats.cancelledBehind = (this.stats.cancelledBehind || 0) + behind;
    this.postCancel(per);
  }
  postCancel(per) {
    let n = 0; for (const [w, ids] of per) { w.postMessage({ t: 'cancel', ids }); n += ids.length; }
    if (n) this.stats.cancelled = (this.stats.cancelled || 0) + n;
    return n;
  }
  // A column held back (its worker full, or no room) takes the slot of a queued streaming job that ranks far below it:
  // on its own worker when that worker is full, else the worst job out anywhere. Only clearly worse jobs (12 priority
  // units: about 3 columns of distance, or in view against behind) and at most one per held column, four times a second;
  // the taken-back column is asked again later in its turn. A started job finishes (the worker ignores the cancel).
  cancelOutranked(held) {
    const now = performance.now(); if (now - (this._coT || 0) < 250) return 0; this._coT = now;
    const MARGIN = 12, per = new Map(), taken = new Set();
    const jobs = []; for (const [id, o] of this.out) if (o.s && !o.u && !o.cx && o.p !== undefined) jobs.push([id, o]);
    if (!jobs.length) return 0;
    jobs.sort((a, b) => b[1].p - a[1].p);   // worst first
    for (const [q, qw] of held.slice(0, 16)) {
      const full = jobs.filter(([id, o]) => o.w === qw && !taken.has(id)).length >= (this.game.mobile ? 5 : 7);
      const pick = jobs.find(([id, o]) => !taken.has(id) && (!full || o.w === qw) && o.p > q.p0 + MARGIN);
      if (!pick) continue;
      const [id, o] = pick; taken.add(id); o.cx = true;
      let l = per.get(o.w); if (!l) per.set(o.w, l = []); l.push(id);
    }
    const n = this.postCancel(per);
    if (n) this.stats.outranked = (this.stats.outranked || 0) + n;
    return n;
  }
  // regions whose sections left: their draw groups redone once per frame, not per section
  flushCull() {
    if (!this._cullTouch?.size) return;
    for (const g of this._cullTouch) if (this.groups.get(g.key) === g) this.applyCull(g);
    this._cullTouch.clear();
  }

  // Generation ahead (Leif: never wait for chunks): while the near ring is calm, idle workers generate the columns just
  // beyond the ring in the direction you move (or face), and around your bed when you are far from it, into their
  // sections and the generation cache; arriving there only costs light and a mesh. Lowest priority in the worker
  // (only when its queue is empty), at most 48 columns per worker, the newest list replaces the last.
  pregenTick(pcx, pcz, fx, fz) {
    const now = performance.now(); if (now - (this._pgT || 0) < 500) return; this._pgT = now;
    // fly bench (ops-1, capped CPU): run while the ring still streamed, it took CPU from the ring (nothing ready ahead
    // 50 % vs 20 % without); now only when the ring is complete and almost nothing is in flight
    // OFF by default (?pregen=1): one generated section in a new region can plan that region for seconds in one call, so
    // a pregen column blocked its worker just as the next real job came (walk bench: nothing ready ahead 29 % with it,
    // 1 % without, 3 of 3 A/B pairs). Turn on once worldgen plans regions once and shared (agent-e8).
    if (!/[?&]pregen=1/.test(globalThis.location?.search || '') || this.game.player?.frozen || this.stats.inflight > Math.max(1, this.workers.length >> 1)) return;
    const mv = this._speed > 1 && this._mv ? this._mv : [fx, fz], ml = hypR(mv[0], mv[1]); if (!ml) return;
    const hx = mv[0] / ml, hz = mv[1] / ml, rd = this.rd, want = [];
    const key = pcx + ',' + pcz + ',' + Math.round(Math.atan2(hx, hz) * 4); if (key === this._pgKey) return; this._pgKey = key;
    for (let d = rd + 1; d <= rd + 5; d++) for (let l = -3; l <= 3; l++) {   // the line of travel, not the whole front
      const cx = Math.round(pcx + hx * d - hz * l), cz = Math.round(pcz + hz * d + hx * l);
      if (!this.cols.has(this.key(cx, cz))) want.push([cx, cz, d * d + l * l]);
    }
    const bed = this.game.player?.spawn?.bed;
    if (bed) { const bx = Math.floor(bed[0] / 16), bz = Math.floor(bed[2] / 16); if ((bx - pcx) ** 2 + (bz - pcz) ** 2 > (rd + 6) ** 2) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) want.push([bx + dx, bz + dz, 1e6]); }
    want.sort((a, b) => a[2] - b[2]);
    const bands = this._pgBand ||= new Map(), per = new Map();
    for (const [cx, cz] of want) {
      const k = cx + ',' + cz; let b = bands.get(k);
      if (b === undefined) { b = this.band({ cx, cz, band: undefined }) || null; bands.set(k, b); if (bands.size > 4000) bands.delete(bands.keys().next().value); }
      if (!b) continue;
      const w = this.jobWorker(cx, cz); let l = per.get(w); if (!l) per.set(w, l = []);
      if (l.length < 48) l.push([cx, cz, b[0], b[1]]);
    }
    for (const [w, list] of per) w.postMessage({ t: 'pregen', dim: this.dim, list });
    this.stats.pregenSent = (this.stats.pregenSent || 0) + want.length;
  }

  // Plan ahead (handoff emberwild-diagnosis 2026-12-03, finding 1, fix c; Leif 2026-12-03: "currently the gameplay is shit
  // because of the lag"). Road tiles and scene regions are planned inside whichever worker job first touches them (0.1-9 s
  // in one call, that worker's whole queue frozen). Idle workers now plan where the player will be in ~4 s, sent again on
  // every 512-block road tile the look-ahead point enters (its 3x3 road tiles and its one 2048-block scene region, only while moving), so those calls happen before a job needs them. Plans are a pure
  // function of (seed, position): blocks, saves and multiplayer do not change. Off with ?prewarm=0 (A/B).
  prewarmTick() {
    if (this.dim !== 0 || /[?&]prewarm=0(&|$)/.test(globalThis.location?.search || '')) return;
    const now = performance.now(); if (now - (this._pwT || 0) < 500) return; this._pwT = now;
    const pl = this.game.player, p = pl?.pos; if (!p) return;
    // only while moving (> 1 block/s): standing still, the ring's own jobs plan where you are (setDim sends that once)
    const v = pl.vel; if (!v || Math.hypot(v.x, v.z) * 20 < 1) return;
    const pt = prewarmPoint(p, v);
    if (pt.key === this._pwKey) return; this._pwKey = pt.key;
    this.worker.postMessage({ t: 'prewarm', dim: 0, x: pt.x, z: pt.z, sr: 0 });   // sr 0: the 3x3 road tiles around that point and its one scene region
    this.stats.prewarmSent = (this.stats.prewarmSent || 0) + 1;
  }

  // x,z (column ready) or x,y,z (that section's blocks are loaded)
  loadedAt(x, z, y) {
    const cx = Math.floor(x) >> 4, cz = Math.floor(z) >> 4;
    // x,y,z: the section's blocks are here, ready column or not (cubic chunks land section by section)
    const c = this.column(cx, cz) || (y === undefined ? null : this.cols.getN(cx, cz));
    if (!c) return false;
    return y === undefined ? true : c.secs.has(Math.floor(y) >> 4);
  }
  // no string keys on the hot path (every world.get of every system, every tick: the 'cx,cz' strings were a large part of the
  // garbage behind Leif's heap growth): the last column by number, then the maps' numeric index (ColMap)
  column(cx, cz) {
    const lc = this._lc;
    if (lc && this._lcx === cx && this._lcz === cz && this._lv === this.chunks.ver) return lc;
    const c = this.chunks.getN(cx, cz);
    if (c) { this._lc = c; this._lcx = cx; this._lcz = cz; this._lv = this.chunks.ver; }
    return c;
  }
  // the same fallback as getRaw (a section landed before its column is ready): an edit to a block the raycast could hit must
  // land in the same data. Leif 2026-12-01 215156 (v0.53.134): "the chunk didn't update so I could keep breaking the same
  // copper 20 times" - get() read the ore from the not-yet-ready column, setMany() looked only in the ready ones and dropped
  // the edit, the block stayed, and every swing dropped copper again
  section(x, y, z) { const c = this.column(x >> 4, z >> 4) || this.cols.getN(x >> 4, z >> 4); return c ? c.secs.get(y >> 4) : undefined; }

  // block id at any integer position; -1 = not loaded (physics treats it as solid). Facing variants
  // of orientable blocks read as their base id, so gameplay code compares ids as before; getRaw()
  // gives the stored id (the mesher and collision boxes use that).
  get(x, y, z) {
    const v = this.getRaw(x, y, z);
    return v >= OR.ORIENT_FIRST && v <= OR.ORIENT_LAST ? (OR.BASE[v] ?? v) : v;
  }
  getRaw(x, y, z) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4) || this.cols.getN(x >> 4, z >> 4);   // a section landed before its column is ready
    if (!c) return -1;
    const s = c.secs.get(y >> 4);
    return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : -1;
  }
  def(x, y, z) { const b = this.get(x, y, z); return b < 0 ? BLOCKS[1] : blockOf(b); }

  // light 0..15 at a cell from the last lighting pass (sky light ignores time of day): max of sky
  // and block light; skyLightAt / blockLightAt give the parts. -1 when that section has no light yet.
  _light(x, y, z) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    const g = c && c.light.get(y >> 4);
    if (g === undefined) return -1;
    return typeof g === 'number' ? g : g[(x & 15) + ((z & 15) << 4) + ((y & 15) << 8)];
  }
  // how bright a point looks right now: sky light scaled by the hour, block light as is (0.06 floor so night is not pitch black)
  brightnessAt(x, y, z) {
    const v = this._light(x, y, z);
    if (v < 0) return 1;
    const sky = (v >> 4) / 15, blk = (v & 15) / 15, day = this.uniforms.daylight.value;
    return Math.max(0.06, Math.max(Math.pow(sky, 1.5) * day, Math.pow(blk, 1.35)));
  }
  lightAt(x, y, z) { const v = this._light(x, y, z); return v < 0 ? -1 : Math.max(v >> 4, v & 15); }
  skyLightAt(x, y, z) { const v = this._light(x, y, z); return v < 0 ? -1 : v >> 4; }
  blockLightAt(x, y, z) { const v = this._light(x, y, z); return v < 0 ? -1 : v & 15; }

  // Batched edits: set many blocks, then remesh only the sections whose blocks or light changed.
  set(x, y, z, b, opts = {}) { this.setMany([[x, y, z, b]], opts); }
  setMany(list, opts = {}) {
    const sent = [], jobs = new Map();   // column key -> { cx, cz, geo:Set, lit:Set }
    const job = (cx, cz) => { const k = this.key(cx, cz); let j = jobs.get(k); if (!j) jobs.set(k, j = { cx, cz, geo: new Set(), lit: new Set() }); return j; };
    const hasSky = this.dim !== 1;
    let first = null, fluidOnly = true;   // flowing water/lava: batched, worker-meshed (sloped surfaces), no instant mesh
    for (let [x0, y0, z0, b] of list) {
      const x = Math.floor(x0), y = Math.floor(y0), z = Math.floor(z0);
      const cx = x >> 4, cy = y >> 4, cz = z >> 4;
      const sec = this.section(x, y, z);
      const i = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
      if (!sec) {
        // round 15: an edit into a section not loaded here (a far-aim column still landing, a system acting far off) is
        // kept: in modified (saved; re-applied to the data when it lands, onMsg) and in the workers' edit overlay (their
        // generation of that section carries it). Before it was dropped silently (QA 2026-12-03 faredit: "edits to unloaded
        // sections are silently dropped"). Generated fixes are not kept (the generator reproduces them)
        if (!opts.generated && b >= 0) {
          const mk = this.dim + '|' + secKey(cx, cy, cz);
          let mm = this.modified.get(mk); if (!(mm instanceof Map)) this.modified.set(mk, mm = new Map());
          mm.set(i, b); (this._modDirty ||= new Set()).add(mk);
          if (b) { const ek = this.dim + '|' + cx + ',' + cz; if (!(this.editTops.get(ek) >= cy)) this.editTops.set(ek, cy); }
          this.worker.postMessage({ t: 'set', dim: this.dim, list: [[x, y, z, b]] });
          this.game.saveDirty = true; this.stats.unloadedEdits = (this.stats.unloadedEdits || 0) + 1;
        }
        continue;
      }
      const old = sec.get(i);
      if (!(BLOCKS[old]?.liquid || BLOCKS[b]?.liquid)) fluidOnly = false;
      // an orientable base id written over a facing variant keeps the facing (kiln <-> kiln_lit, ...)
      if (b >= 0 && old >= OR.ORIENT_FIRST && OR.facingOf(old) && OR.orientable(b) && OR.facingOf(b) === 0) b = OR.orientedId(b, OR.facingOf(old));
      if (old === b) continue;
      const lightChange = lightKey(BLOCKS[old]) !== lightKey(BLOCKS[b]);
      // the sky beam below this cell changes too: find where it stops (loaded blocks only)
      let yLow = y;
      if (lightChange && hasSky && this.skyExposed(x, y, z)) {
        yLow = y - 1;
        for (let n = 0; n < 512; n++, yLow--) { const id = this.get(x, yLow, z); if (id < 0 || (BLOCKS[id] && BLOCKS[id].opaque)) break; }
      }
      sec.set(i, b);
      const mk = this.dim + '|' + secKey(cx, cy, cz);
      let mm = this.modified.get(mk);
      if (!(mm instanceof Map) && !opts.generated) this.modified.set(mk, mm = new Map());
      if (!opts.generated) { mm.set(i, b); (this._modDirty ||= new Set()).add(mk); }   // generated: a fix the generator reproduces on every load (support settling), not a player's change: not saved   // the backup sends only the sections changed since the last one
      if (b) { const ek = this.dim + '|' + cx + ',' + cz; if (!(this.editTops.get(ek) >= cy)) this.editTops.set(ek, cy); }
      sent.push([x, y, z, b]);
      if (!first) first = [cx, cz, cy];
      // geometry: the section holding the block and any section within one block of it
      const sx = new Set([(x - 1) >> 4, cx, (x + 1) >> 4]), sz = new Set([(z - 1) >> 4, cz, (z + 1) >> 4]);
      const sy = new Set([(y - 1) >> 4, cy, (y + 1) >> 4]);
      for (const a of sx) for (const cc of sz) { const j = job(a, cc); for (const s of sy) j.geo.add(s); }
      // light: every section the light change can reach
      if (lightChange) {
        const R = LIGHT_REACH;
        const ys0 = (yLow - R) >> 4, ys1 = (y + R) >> 4;
        for (let a = (x - R) >> 4; a <= (x + R) >> 4; a++) for (let cc = (z - R) >> 4; cc <= (z + R) >> 4; cc++) {
          const j = job(a, cc); for (let s = ys0; s <= ys1; s++) j.lit.add(s);
        }
      }
      for (const f of this.blockListeners) f(x, y, z, OR.baseOf(old), OR.baseOf(b));
      if (!fluidOnly || !(BLOCKS[old]?.liquid || BLOCKS[b]?.liquid)) this.pinAround(x, y, z, this.dim, 1, 1);   // the player's places keep their terrain (3x3x3 around an edit; chests, beds, spawn get 5x5x5)
      if ((x & 15) === 0 || (x & 15) === 15 || (z & 15) === 0 || (z & 15) === 15) this.game.dirty = true;
    }
    if (!sent.length) return;
    this.worker.postMessage({ t: 'set', dim: this.dim, list: sent });
    this.game.saveDirty = true;
    // fluid flow: one re-mesh per column per frame (flushed in pump); the old mesh stays until it lands, so the
    // surface never flickers and levels never show the instant mesher's flat (unsloped) water
    if (fluidOnly) {
      for (const j of jobs.values()) {
        const k = this.key(j.cx, j.cz); let f = this.fluidJobs.get(k);
        if (!f) this.fluidJobs.set(k, f = { cx: j.cx, cz: j.cz, geo: new Set(), lit: new Set() });
        for (const s of j.geo) f.geo.add(s); for (const s of j.lit) f.lit.add(s);
      }
      return;
    }
    // player-sized edits show this frame: re-mesh the touched sections here (the worker's re-mesh follows)
    this.editSeq++;
    // a frame's budget for instant meshes (pump resets it): a player's edit always meshes now; ticks, growth, fire and
    // support settling share ~3 ms a frame and otherwise wait for the worker's re-mesh a frame or two later (each instant
    // section is ~1-5 ms of main-thread meshing: the parity_support / aura / fluids spikes, r5 perf builder)
    // round 11 (perf builder: support pops 5-10 ms each, up to 98; random-tick frames 37-57 ms): generated fixes (support
    // settling) and random-tick growth never instant-mesh; their old mesh stays until the worker's re-mesh lands
    const bg = !opts.player && (opts.generated || this.tickEdits);
    if (sent.length <= 8 && !bg && this.instantEdits && this.game.settings?.instantEdits !== false && (opts.player || (this._instBudget ?? 3) > 0)) {
      // the edited sections first; a neighbour section only when the edit sits on its border (its face there opens or
      // closes) and the frame budget (~2 ms) allows. The old path re-meshed every geo section (up to 27) and stuttered.
      const t0 = performance.now(), own = new Map(), nb = new Map();
      for (const [x, y, z] of sent) {
        const k = (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4); (own.get(k) || own.set(k, []).get(k)).push([x, y, z]);
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const n = ((x + dx) >> 4) + ',' + ((y + dy) >> 4) + ',' + ((z + dz) >> 4); if (n !== k) (nb.get(n) || nb.set(n, []).get(n)).push([x, y, z]);
        }
      }
      // round 14 (perf builder: game-system edits still re-meshed instantly, ticks up to 73 ms): an edit that is not the
      // player's meshes its first section now and the rest only within ~1.5 ms; the worker's re-mesh carries the rest
      let nOwn = 0;
      for (const [k, cells] of own) { if (!opts.player && nOwn++ && performance.now() - t0 > 1.5) break; const [a, b2, c2] = k.split(',').map(Number); this.instantSection(a, b2, c2, cells); }
      for (const [k, cells] of nb) { if (own.has(k) || performance.now() - t0 > 1.5) continue; const [a, b2, c2] = k.split(',').map(Number); this.instantSection(a, b2, c2, cells); }
      this.stats.instantEditMs = Math.max(this.stats.instantEditMs || 0, performance.now() - t0);   // perf sample: worst edit cost
      if (!opts.player) this._instBudget = (this._instBudget ?? 3) - (performance.now() - t0);
    }
    const [fcx, fcz, fsy] = first;
    // the edited section goes first, on its own, so the change shows within a frame or two
    const fc = this.chunks.get(this.key(fcx, fcz));
    // A player's edit (opts.player: dig, place, bucket, hoe) re-meshes every touched section of every touched column
    // at once, at the front of the queue and past the cap (p -3): the edited section and the neighbours whose faces
    // it uncovers land together, so digging never shows caves or sky through the ground. Other small edits (ticks,
    // growth, fire) go through the normal merged path.
    const urgent = !!opts.player && sent.length <= 8 && fc && fc.want.has(fsy);
    if (urgent) fc.editT = performance.now();
    for (const j of jobs.values()) {
      const c = this.chunks.get(this.key(j.cx, j.cz));
      if (!c) continue;
      const own = j.cx === fcx && j.cz === fcz;
      const geo = [...j.geo].filter(s => c.want.has(s));
      const remesh = [...new Set([...j.lit, ...j.geo])].filter(s => c.want.has(s));
      if (!remesh.length) continue;
      if (urgent && (own || geo.length)) { this.job(c, -3, { remesh, geo }); continue; }
      this.job(c, own ? -2 : -1, { remesh, geo });
    }
  }

  remeshAll() {
    const p = this.game.player.pos;
    for (const c of this.chunks.values()) {
      const dx = c.cx - Math.floor(p.x / 16), dz = c.cz - Math.floor(p.z / 16);
      this.job(c, dx * dx + dz * dz, { geo: c.sent, force: true });
    }
  }

  // highest solid block at x,z at or below `from` among loaded sections (-1 if none)
  top(x, z, from = Infinity) {
    x = Math.floor(x); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    if (!c) return -1;
    const lx = x & 15, lz = z & 15;
    // the column's section heights, highest first, kept while its section set is the same size (sections are only added or
    // dropped, never renumbered): top() sorted a fresh array on every call
    let cys = c._cys;
    if (!cys || cys.n !== c.secs.size) { cys = c._cys = [...c.secs.keys()].sort((a, b) => b - a); cys.n = c.secs.size; }
    for (const cy of cys) {
      if (!c.secs.has(cy)) { c._cys = null; return this.top(x, z, from); }   // replaced set of the same size: rebuild
      if (cy * 16 > from) continue;
      const s = c.secs.get(cy);
      const yTop = Math.min(cy * 16 + 15, Math.floor(from));
      if (s.d === null) { if (s.id > 0 && blockOf(s.id).solid) return yTop; continue; }
      for (let y = yTop; y >= cy * 16; y--) { const b = s.get(lx + (lz << 4) + ((y & 15) << 8)); if (b > 0 && blockOf(b).solid) return y; }
    }
    return -1;
  }
  // nothing opaque above x,y,z among loaded sections (unloaded sky above the surface band counts as open)
  skyExposed(x, y, z) {
    x = Math.floor(x); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    if (!c) return true;
    const lx = x & 15, lz = z & 15;
    // any opaque block above answers it, so the sections are walked in map order without building / sorting a list
    // (29 callers, the cave-audio mouth search calls it ~500 times a probe)
    let n = 0, top = -1e9;
    for (const [cy, s] of c.secs) {
      if (cy * 16 + 15 <= y) continue;
      n++; if (cy > top) top = cy;
      if (s.d === null) { if (s.id > 0 && blockOf(s.id).opaque) return false; continue; }
      for (let yy = Math.max(cy * 16, Math.floor(y) + 1); yy < cy * 16 + 16; yy++) {
        const b = s.get(lx + (lz << 4) + ((yy & 15) << 8));
        if (b > 0 && blockOf(b).opaque) return false;
      }
    }
    // above the loaded sections: open if we are above the generated surface band
    const b = this.band(c);
    return !b || n === 0 || top >= b[1] || y > b[1] * 16;
  }
  lightNear(x, y, z, r = 7) {
    for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const b = this.get(x + dx, y + dy, z + dz);
      if (b > 0 && BLOCKS[b].light >= 10 && Math.abs(dx) + Math.abs(dy) + Math.abs(dz) <= r + 3) return true;
    }
    return false;
  }
  // n random voxels per loaded non-uniform section of column cx,cz; fn(x, y, z, id) for each non-air hit
  randomBlocks(cx, cz, n, fn) {
    const c = this.chunks.get(this.key(cx, cz));
    if (!c) return;
    const R = Math.random;
    for (const [cy, sec] of [...c.secs]) {
      if (sec.d === null) continue;
      for (let k = 0; k < n; k++) {
        const i = (R() * 4096) | 0, id = sec.get(i);
        if (id) fn(cx * 16 + (i & 15), cy * 16 + (i >> 8), cz * 16 + ((i >> 4) & 15), OR.baseOf(id));
      }
    }
  }
  // columns that should be drawn (inside the current ring, in view) but have no voxels yet
  holes() {
    const p = this.game.player, cam = this.game.camera;
    if (!p || !cam) return 0;
    _m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _frustum.setFromProjectionMatrix(_m4);
    const pcx = Math.floor(p.pos.x / CW), pcz = Math.floor(p.pos.z / CW), r = Math.max(1, this.rdCur - 1);
    let n = 0;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dz * dz > r * r) continue;
      const cx = pcx + dx, cz = pcz + dz;
      if (this.chunks.has(this.key(cx, cz))) continue;
      _box.min.set(cx * 16, p.pos.y - 24, cz * 16); _box.max.set(cx * 16 + 16, p.pos.y + 24, cz * 16 + 16);
      if (_frustum.intersectsBox(_box)) n++;
    }
    return n;
  }
  // Water screen copy (water builder, Leif 2026-11-29: "water reflection and a lot better texture and transparency"):
  // when the first water mesh of a render draws into the composer's scene target, blit that target's colour + depth
  // (resolving the MSAA) into this.copy - one blit a frame, before any water or glass - and point the water material at
  // it: refraction, real-depth absorption, contact foam and screen-space reflections (world.js FRAG, WATERONLY). Any
  // other target (shadow / probe / preview renders), the camera under water or ?ssr=0 / world.grabOff: no copy, the
  // water blends as before.
  grabScene(r) {
    const u = this.mats.water.uniforms, f = r.info.render.frame;
    if (this._grabF === f) return;
    this._grabF = f; u.sceneOn.value = 0;
    const comp = this.game?.composer, rt = r.getRenderTarget();
    if (this.grabOff || !comp || !rt || (rt !== comp.renderTarget1 && rt !== comp.renderTarget2) || this.uniforms.uw.value > 0.5) return;
    const sky = this.game.sky?.skyRT; u.skyPr.value = sky ? sky.texture : null; u.skyPrOn.value = sky ? 1 : 0;
    const w = rt.width, h = rt.height, props = r.properties;
    let cp = this.copy;
    if (!cp) {
      cp = this.copy = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
      cp.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);   // DEPTH_COMPONENT24, the format of the composer's depth buffer (blit needs a match)
    } else if (cp.width !== w || cp.height !== h) cp.setSize(w, h);
    let dst = props.get(cp).__webglFramebuffer;
    if (!dst) { r.initRenderTarget(cp); dst = props.get(cp).__webglFramebuffer; }
    const sp = props.get(rt), src = sp.__webglMultisampledFramebuffer || sp.__webglFramebuffer;
    if (!src || !dst) return;
    const gl = r.getContext(), st = r.state, sc = r.getScissorTest();
    if (sc) st.setScissorTest(false);
    st.bindFramebuffer(gl.READ_FRAMEBUFFER, src); st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst);
    if (!this._grabChecked) for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) { /* drain older errors before the one-time check */ }
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    st.bindFramebuffer(gl.FRAMEBUFFER, src);   // back to the scene target (three's cache stays true: READ and DRAW = src)
    if (sc) st.setScissorTest(true);
    // the first blit is checked once (one sync getError): a driver that refuses the format match turns the copy off for
    // good, and the water blends as before instead of refracting an empty texture
    if (!this._grabChecked) { this._grabChecked = true; const e = gl.getError(); if (e !== gl.NO_ERROR) { this.grabOff = true; console.warn('water screen copy off: blit error', e); return; } }
    u.sceneCol.value = cp.texture; u.sceneDep.value = cp.depthTexture; u.sceneRes.value.set(w, h); u.sceneOn.value = 1;
  }
  // the meshes that draw one part's geometry (water builder): opaque and cutout one each (leaves after the opaque
  // terrain); the translucent buffer becomes a depth-writing 'water' mesh and/or a blending 'trans' mesh (glass,
  // portals, ice; drawn after the water) by what it holds - fx.y is the anim id, water = 2 - sharing the geometry
  meshesFor(g, part, p, fade = false) {
    // every chunk mesh carries its part (collapse, triangles, audits): the material alone no longer says (opaque / opaqueFade)
    const tag = (m) => { m.userData.part = part; return m; };
    if (part !== 'trans') { const m = tag(new THREE.Mesh(g, part === 'opaque' && fade ? this.mats.opaqueFade : this.mats[part])); if (part === 'cutout') m.renderOrder = 1; return [m]; }
    const fx = p.fx; let water = false, other = false;
    for (let i = 1; i < fx.length && !(water && other); i += 2) { if (fx[i] === 2) water = true; else other = true; }
    if (water && !g.attributes.wf) {   // instant-edit meshes (mesh-js.js) carry no shore/depth: calm, 3 deep, far from shore until the worker's mesh lands
      const wf = new Uint8Array(p.v * 2); for (let i = 0; i < wf.length; i += 2) { wf[i] = 200; wf[i + 1] = 51; }
      g.setAttribute('wf', new THREE.BufferAttribute(wf, 2, false));
    }
    const out = [];
    if (water) { const m = tag(new THREE.Mesh(g, this.mats.water)); m.renderOrder = 2; out.push(m); }
    if (other || !water) { const m = tag(new THREE.Mesh(g, this.mats.trans)); m.renderOrder = 3; out.push(m); }
    return out;
  }
  // triangles in the world meshes (all drawn sections, before frustum culling)
  triangles() {
    const t = { opaque: 0, cutout: 0, trans: 0, water: 0, meshes: 0 };
    for (const g of this.groups.values()) for (const part in g.pools) {
      const pl = g.pools[part]; let n = 0;
      for (const sk in g.secr) { if (g.hid?.has(sk)) continue; const r = g.secr[sk][part]; if (r) n += r[1]; }
      const tri = n / 2;
      if (part !== 'trans') t[part] += tri; else { if (pl.water) t.water += tri; if (pl.other || !pl.water) t.trans += tri; }
      t.meshes += pl.meshes.length;
    }
    return t;
  }
  // memory actually held by loaded block data (bytes), and what flat 16-bit sections would take
  memory() {
    let b = 0, n = 0; for (const c of this.chunks.values()) for (const s of c.secs.values()) { b += s.bytes(); n++; }
    let meshes = 0; for (const g of this.groups.values()) for (const part in g.pools) meshes += g.pools[part].bytes();   // pooled region buffers (water + glass meshes share one)
    return { bytes: b, sections: n, flat: n * 8192, columns: this.chunks.size, meshBytes: meshes };
  }
}
