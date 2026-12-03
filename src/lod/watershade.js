// One water look near and far (Leif v0.53.112: "lod water needs the same water shader ... one material and shader").
// The LOD sea used its own swell (three fixed headings at 7, 45 and 300 m) and its own Fresnel (0.06 + 0.5 Schlick^5,
// x 0.7: at most ~0.39 reflection), so the chunk sea (world.js, round 15: one wind-aligned wave field and Fresnel
// 0.05 + 0.95 (1 - cos)^2.6 capped by roughness) and the LOD sea met at a seam of different waves and a different sky
// mirror. This block is the chunk water's surface terms for the far drawers (lod/shaders.js):
//   - the same five wind-aligned sines (world.js waveSlope: 7 .. 1.2 blocks), each faded out as its wavelength nears
//     the pixel footprint (no moire, no grazing streaks), plus two long swells (45, 300 m) along the same heading
//   - the same Fresnel and grazing cap (open sea: rough 1), the same sky-mirror darkening at grazing views
//   - the same glint law (the key light: sun by day, moon by night), its tightness eased with the footprint so a far
//     pixel holds an averaged glitter path, not single-pixel sparks
// windDir / windStr are the chunk's uniform objects (lod.js bindDeclared binds a declared uniform to world.uniforms).
export const LOD_WATER_GLSL = `
uniform vec2 windDir; uniform float windStr;
vec2 lodSwell(vec2 p, float fw) {
  vec2 hd = windDir * (0.35 + 0.55 * windStr); float hl = length(hd); vec2 D = hl > 1e-3 ? hd / hl : vec2(1.0, 0.0);
  float sp = 0.6 + 0.8 * min(hl, 1.5);
  vec2 s = vec2(0.0);
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    // i < 5: world.js waveSlope's components (amplitude for the open sea, rough 1); 5, 6: the long swells
    float lam = i < 5 ? 7.0 / (1.0 + fi * 0.93 + fi * fi * 0.12) : (i == 5 ? 45.0 : 300.0);
    float fade = 1.0 - smoothstep(lam * 0.12, lam * 0.45, fw);
    if (fade <= 0.0) continue;
    float k = 6.2832 / lam, ang = (fract(fi * 0.618 + 0.13) - 0.5) * 0.9;
    vec2 Di = vec2(D.x * cos(ang) - D.y * sin(ang), D.x * sin(ang) + D.y * cos(ang));
    float a = i < 5 ? (0.9 - 0.13 * fi) : (i == 5 ? 0.5 : 0.35);
    s += Di * a * fade * cos(k * dot(Di, p) - time * sp * sqrt(k) * 1.1 + fi * 1.7);
  }
  return s * 0.75;
}
// wb: the lit water body (linear); V: the view ray (camera to point, normalised); returns the surface colour
vec3 lodWater(vec3 wb, vec3 V, vec2 q, float fw) {
  vec2 sl = lodSwell(q, fw) * 0.33;   // = world.js slope scale for the open sea (0.09 + 0.24 rough)
  vec3 wn = normalize(vec3(-sl.x, 1.0, -sl.y));
  vec3 R = reflect(V, wn); R.y = abs(R.y);
  float graze = smoothstep(0.35, 0.9, 1.0 - max(-V.y, 0.0));
  float fr = min(0.05 + 0.95 * pow(1.0 - max(dot(-V, wn), 0.0), 2.6), 0.58);
  vec3 refl = mix(skyHor, skyTop, pow(clamp(R.y * 1.6, 0.0, 1.0), 0.7)) * mix(1.0, 0.82, graze);
  float tight = mix(180.0, 40.0, smoothstep(0.5, 12.0, fw));
  vec3 H = normalize(keyDir - V);
  refl += keyRad * pow(max(dot(wn, H), 0.0), tight) * 18.0 * (tight / 180.0);
  return mix(wb, refl, fr);
}`;
