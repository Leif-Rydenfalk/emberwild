// One water look near and far (Leif v0.53.112: "lod water needs the same water shader ... one material and shader").
// This file is the single source of the water surface terms. world.js (the chunk water) and lod/shaders.js (the LOD sea,
// tiles and sections) both paste these blocks, so the two cannot drift apart:
//   WAVE_GLSL       waveSlope(p, flow, rough): the one wind-aligned wave field (five sines, 7 .. 1.2 blocks)
//                   waveFade(d): the waves calm to the mean surface from 32 to 120 blocks (beyond that a texel is a
//                   fraction of a pixel and the field aliases into moire rings or straight stripes)
//                   seaFresnel(cv, rough): Fresnel 0.05 + 0.95 (1 - cos)^2.6, capped 0.72 (calm) .. 0.58 (open sea)
//   LOD_WATER_GLSL  lodWater(): the chunk water's open-sea surface for the far drawers: the same waves with the same
//                   distance fade, the same Fresnel, the same sky darkening at grazing views and the same glint law
//                   (gated by the water-reflection option like the chunk glint)
// Review fix (round 16): the first LOD port added two long single-heading swells (45 m, 300 m) and faded the waves only
// at the pixel footprint. Those swells drew dead-straight parallel stripes over the whole far sea, and past 120 blocks
// the flat chunk water met a waved LOD sea. Now both sides calm with the same distance law, so at the hand-over both are
// the same flat mirror with the same Fresnel.
export const WAVE_GLSL = `
vec2 waveSlope(vec2 p, vec2 flow, float rough){
  // r15: ONE wave field (Leif: "small waves that follow the flow", "waves coherent"): five travelling sine components that all run
  // along the same heading (the wind, or the flow of a sloped river) with small angle offsets and incommensurate wavelengths
  // (7 .. 1.2 blocks), phase speed ~ sqrt(wavelength) like real water waves. The slope is the analytic derivative, so crests are
  // long, aligned and coherent (not scrolling noise). lod/watershade.js WAVE_GLSL: the chunk water and the LOD sea share it.
  vec2 hd = windDir * (0.35 + 0.55 * windStr) + flow * 1.2; float hl = length(hd); vec2 D = hl > 1e-3 ? hd / hl : vec2(1.0, 0.0);
  float sp = 0.6 + 0.8 * min(hl, 1.5);
  vec2 s = vec2(0.0);
  for (int i = 0; i < 5; i++) {
    float fi = float(i), lam = 7.0 / (1.0 + fi * 0.93 + fi * fi * 0.12), k = 6.2832 / lam, ang = (fract(fi * 0.618 + 0.13) - 0.5) * 0.9;
    vec2 Di = vec2(D.x * cos(ang) - D.y * sin(ang), D.x * sin(ang) + D.y * cos(ang));
    float a = (0.9 - 0.13 * fi) * (i < 3 ? 0.5 + 0.5 * rough : 0.6 + 0.4 * rough);
    s += Di * a * cos(k * dot(Di, p) - time * sp * sqrt(k) * 1.1 + fi * 1.7);
  }
  return s * 0.75;
}
float waveFade(float d){ return 1.0 - smoothstep(32.0, 120.0, d); }
float seaFresnel(float cv, float rough){ return min(0.05 + 0.95 * pow(1.0 - clamp(cv, 0.0, 1.0), 2.6), mix(0.72, 0.58, rough)); }
`;
export const LOD_WATER_GLSL = `
uniform vec2 windDir; uniform float windStr; uniform float reflOn;
uniform sampler2D skyTex; uniform float skyTexOn;
${WAVE_GLSL}
// wb: the lit water body (linear); V: the view ray (camera to point, normalised); p: world xz; d: distance to the
// camera; returns the surface colour. The open sea (rough 1), read at the 1/16-block texel centre like the chunk water.
vec3 lodWater(vec3 wb, vec3 V, vec2 p, float d) {
  float wf = waveFade(d);
  vec2 sl = wf > 0.0 ? waveSlope(floor(p * 16.0) / 16.0 + 1.0 / 32.0, vec2(0.0), 1.0) * 0.33 * wf : vec2(0.0);   // 0.33 = world.js 0.09 + 0.24 rough
  vec3 wn = normalize(vec3(-sl.x, 1.0, -sl.y));
  vec3 R = reflect(V, wn); R.y = abs(R.y);
  float graze = smoothstep(0.35, 0.9, 1.0 - max(-V.y, 0.0));
  // the chunk water: c = mix(c, refl, fr * 0.92) near, its weight easing to seaFresnel(flat) from 48 to 160 blocks
  float fr = seaFresnel(dot(-V, wn), 1.0) * mix(0.92, 1.0, smoothstep(48.0, 160.0, d));
  // sample the same baked skyRT (atmos + clouds) as chunk water's skyProbe(R) so the chunk-to-LOD sea hand-over has no brightness step
  vec3 skyR = skyTexOn > 0.5
    ? texture2D(skyTex, vec2(atan(R.z, R.x) / 6.2832 + 0.5, asin(clamp(R.y, -1.0, 1.0)) / 3.1416 + 0.5)).rgb
    : mix(skyHor, skyTop, pow(clamp(R.y * 1.6, 0.0, 1.0), 0.7));
  vec3 refl = skyR * mix(1.0, 0.82, graze);
  if (reflOn > 0.5) {
    // the chunk glint (rough 1: exponent 180, x 18); far out a pixel averages a broad path, so it widens and dims
    float fp = smoothstep(60.0, 400.0, d), tight = mix(180.0, 40.0, fp);
    vec3 H = normalize(keyDir - V);
    refl += keyRad * pow(max(dot(wn, H), 0.0), tight) * 18.0 * (tight / 180.0);
  }
  return mix(wb, refl, fr);
}`;
