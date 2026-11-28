// Sky dome with day/night gradient, sun, moon, stars, blocky drifting clouds, realm moods; particles.
import * as THREE from '../vendor/three.module.js';
import { Simplex } from './noise.js';
import { SERVICES } from './registry.js';   // SERVICES.power.evilAt (src/magic/polarity.js): the evil field (updateEvil)

// ---------- HDR look (see post.js): every scene shader writes LINEAR RADIANCE; textures decode sRGB in
// hardware; the grade exposes, tonemaps (ACES fit) and encodes. When the grade pass is off (phones), the same
// shaders finish the frame themselves through ewOut (toneInline = 1). Light units: noon sun ~1.9 on a face
// square to it, sky ambient ~0.75, sky dome ~2 (so the sky reads brighter than shade), torches ~3 at the
// source, emissive x5; exposure (auto, Sky.adapt) maps a sunny field to ~0.42.
export const TONE_GLSL = `
uniform float exposure, toneInline;
vec3 ewTone(vec3 x){ x = max(x, vec3(0.0)); return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 ewOut(vec3 c){
  if (toneInline > 0.5) { c = pow(ewTone(c * exposure), vec3(1.0 / 2.2)); float l = dot(c, vec3(0.299, 0.587, 0.114)); c = mix(vec3(l), c, 1.1); }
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
export const SKYK = 2.1, SUNK = 1.75, AMBK = 1.1;   // wider range (Leif: pop, dark really dark): stronger sun, less ambient fill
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
// Clouds: the classic flat layer of boxes. A 256x256 cell mask (each cell 12 x 12 blocks, 4 thick) wraps over the
// world and drifts east; one instanced draw of a 64 x 64 grid of unit boxes around the camera, every box placed,
// hidden (empty cell) and its inner side faces dropped (filled neighbour) in the vertex shader, so nothing is
// rebuilt on the CPU. Opaque, depth-tested against the terrain, drawn right after the world's opaque meshes; lit
// by the hour (cloudLit / cloudShade: white noon, gold dusk, slate night) with block-face shading, and faded into
// the sky colour of its own direction toward the edge of the grid (fog = sky, so the layer ends without a rim).
const CLOUD_CELL = 12, CLOUD_THICK = 4, CLOUD_GRID = 64, CLOUD_MASK = 256;
// Live cloud field (shared by the cloud layers, the chunk shader's cloud shadows and the dome's distant rain
// shafts; JS mirror: frontAt): weather fronts are a large noise field (~2.4 km) advected by the wind (windOff),
// biased up by the weather state (weather.js rain / thunder -> stormBias), so a storm rolls in from the
// horizon and clears after. Each cell's density morphs between two regions of the mask on its own slow phase,
// so clouds grow, merge and dissipate instead of only scrolling.
export const CLOUD_FIELD = `
uniform vec2 windOff; uniform float stormBias, cphase;
float cfh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cfn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cfh(i), cfh(i + vec2(1.0, 0.0)), f.x), mix(cfh(i + vec2(0.0, 1.0)), cfh(i + vec2(1.0, 1.0)), f.x), f.y); }
float stormAt(vec2 wp){ vec2 p = (wp + windOff) / 2400.0; return clamp((cfn(p) * 0.65 + cfn(p * 2.3 + 7.1) * 0.35) + stormBias - 0.55, 0.0, 1.0) * 1.8; }
float cellDensity(sampler2D mk, vec2 c){
  float a = texelFetch(mk, ivec2(mod(c, 256.0)), 0).r, b = texelFetch(mk, ivec2(mod(c + vec2(41.0, 17.0), 256.0)), 0).r;
  return mix(a, b, 0.5 + 0.5 * sin(cphase + cfh(floor(c / 3.0)) * 6.2832));
}`;
const FAR_F_SRC = () => `
uniform sampler2D cmask; uniform vec2 cmoff; uniform float cdrift, ccover, ccell, cfade, golden;
uniform vec3 top, horizon, sunDir, sunCol, cloudLit, cloudShade;
varying vec3 vQ; varying float vH;
\${TONE_GLSL}
\${CLOUD_FIELD}
\${SKY_AT}
void main(){
  vec3 dir = normalize(vQ - cameraPosition);
  if (abs(dir.y) < 1e-4) discard;
  float tr = (vH - cameraPosition.y) / dir.y; if (tr <= 0.0) discard;
  vec3 vW = cameraPosition + dir * tr;
  vec3 V = vW - cameraPosition; float hd = length(V.xz);
  if (hd < cfade * 0.7) discard;                                    // the box layer is here
  vec2 c = floor(vec2(vW.x + cdrift, vW.z) / ccell);
  float m = cellDensity(cmask, c + cmoff), cv = ccover - stormAt(vec2((c.x + 0.5) * ccell - cdrift, (c.y + 0.5) * ccell)) * 0.42;
  if (m <= cv) discard;
  vec3 col = mix(cloudShade, cloudLit, cameraPosition.y < vW.y ? 0.62 : 1.0) + vec3(1.5, 0.55, 0.3) * golden * 0.5;
  float f = 1.0 - exp(-hd / (${FAR_R.toFixed(1)} * 0.42));
  gl_FragColor = vec4(ewOut(mix(col, skyAt(normalize(V)), clamp(f, 0.0, 1.0))), 1.0);
}`;
// Volumetric clouds (Cloud Style 'volumetric', the Vibrant default): a short raymarch through the low cloud band
// (y 330..440) at a quarter of the screen resolution (an eighth on phones), per-pixel jittered start (blue-noise-
// like hash, new each frame) and linear upsampling; density = the live cloud field (the mask sampled smoothly,
// the weather fronts closing the sky, morphing cells) shaped by a height profile and eroded by 3D value noise;
// light: one sample toward the sun (silver lining, powder on edges), storm bellies dark. The dome composites the
// result behind the terrain; cloud shadows on the land come from the same field (world.js).
const VOL_V = `varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const VOL_F = `
uniform sampler2D cmask; uniform mat4 cloudMat; uniform vec3 camPos, sunDir, sunCol, cloudLit, cloudShade; uniform float time, cdrift, ccover, cy, frame;
varying vec2 vNdc;
${CLOUD_FIELD}
float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
const float B0 = 330.0, B1 = 440.0;
float dens(vec3 p){
  vec2 q = vec2(p.x + cdrift, p.z) / 12.0;
  float m = texture2D(cmask, q / 256.0).r * 0.6 + texture2D(cmask, (q + vec2(41.0, 17.0)) / 256.0).r * 0.4;
  float st = stormAt(p.xz);
  float cover = ccover - st * 0.42;
  float h = (p.y - B0) / (B1 - B0);
  float top = 0.35 + 0.65 * smoothstep(cover, 1.0, m) + st * 0.5;           // denser cells and storms reach higher
  float prof = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(top * 0.7, top, h));
  float d = (m - cover) * 3.0 * prof;
  d -= (1.0 - vn3(p * 0.045 + vec3(time * 0.02, 0.0, 0.0))) * 0.35;       // soft eroded edges
  return clamp(d, 0.0, 1.0);
}
void main(){
  vec4 pp = cloudMat * vec4(vNdc, 1.0, 1.0); vec3 d = normalize(pp.xyz / pp.w - camPos);
  vec4 o = vec4(0.0);
  if (abs(d.y) > 0.01) {
    float ta = (B0 - camPos.y) / d.y, tb = (B1 - camPos.y) / d.y;
    float t0 = max(min(ta, tb), 0.0), t1 = max(ta, tb);
    if (t1 > 0.0) {
      t1 = min(t1, t0 + 900.0);
      const int N = 12; float dt = (t1 - t0) / float(N);
      float j = fract(sin(dot(gl_FragCoord.xy + frame * 7.13, vec2(12.9898, 78.233))) * 43758.5453);
      vec3 acc = vec3(0.0); float tr = 1.0;
      float ph = 0.6 + 1.2 * pow(max(dot(d, sunDir), 0.0), 6.0);           // silver lining toward the sun
      for (int i = 0; i < N; i++) {
        if (tr < 0.03) break;
        vec3 p = camPos + d * (t0 + (float(i) + j) * dt);
        float den = dens(p);
        if (den > 0.003) {
          float toward = dens(p + sunDir * 40.0);
          float light = exp(-toward * 2.5) * (1.0 - exp(-den * 5.0) * 0.5);   // + powder on the edges
          float st = stormAt(p.xz);
          vec3 col = mix(cloudShade * (1.0 - 0.6 * st), cloudLit * ph, light);
          float a = 1.0 - exp(-den * dt * 0.045);
          acc += col * a * tr; tr *= 1.0 - a;
        }
      }
      float fade = exp(-t0 * 0.00022);
      o = vec4(acc, 1.0 - tr) * fade;
    }
  }
  gl_FragColor = o;
}`;
// Far clouds: the same cells continue as one flat textured plane per layer out to ~4 km (the box layer covers the
// near part), cell-exact (same mask, fronts, morphing), underside-shaded from below, faded into the sky colour of
// their direction by distance: the cloud deck reaches the horizon for one draw and a few ALU per sky pixel.
const FAR_R = 4200.0;
// drawn pulled in along the view ray to inside the camera's far plane (1000): the same direction on screen, so the
// deck reads 4 km away without a deeper depth range
// (the fragment re-finds its point on the cloud plane from the view ray, so the cells stay exact)
const FAR_V = `varying vec3 vQ; varying float vH; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vH = w.y;
  vec3 d = w.xyz - cameraPosition; float l = length(d); vQ = cameraPosition + d * min(1.0, 940.0 / max(l, 1.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(vQ, 1.0); }`;
const CLOUD_V = `
uniform sampler2D cmask; uniform vec2 cbase, cmoff; uniform float cdrift, ccover, cy, ccell, cthick, ctower;
attribute vec2 cell;
varying vec3 vW; flat varying float vFace; flat varying float vStorm;
${CLOUD_FIELD}
vec2 wpOf(vec2 c){ return vec2((c.x + 0.5) * ccell - cdrift, (c.y + 0.5) * ccell); }
float coverAt(vec2 c){ return ccover - stormAt(wpOf(c)) * 0.42; }   // storms close the sky
float occ(vec2 c){ return cellDensity(cmask, c + cmoff) > coverAt(c) ? 1.0 : 0.0; }
void main(){
  vec2 c = cbase + cell;
  vec3 n = normal;
  bool hide = occ(c) < 0.5 || (n.y == 0.0 && occ(c + n.xz) > 0.5);
  // fair-weather cumulus: denser cells taller (4..10 blocks); under a front they build into cumulonimbus towers
  float m = cellDensity(cmask, c + cmoff), cv = coverAt(c), st = stormAt(wpOf(c));
  float th = cthick + floor(smoothstep(cv, 1.0, m) * cthick * 1.5) + floor(st * st * smoothstep(cv, 1.0, m) * ctower);
  vStorm = st;
  vec3 w = vec3((c.x + position.x) * ccell - cdrift, cy + position.y * th, (c.y + position.z) * ccell);
  vW = w;
  vFace = n.y > 0.5 ? 0.0 : n.y < -0.5 ? 1.0 : n.x != 0.0 ? 2.0 : 3.0;
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const SKY_AT = `
vec3 skyAt(vec3 d){
  float t = clamp(d.y * 1.6, 0.0, 1.0);
  vec3 c = mix(horizon, top, pow(t, 0.7));
  float s = max(dot(d, sunDir), 0.0);
  return c + sunCol * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.6);
}`;
const CLOUD_F = `
uniform vec3 top, horizon, sunDir, sunCol, cloudLit, cloudShade; uniform float cfade, golden, flash, ccell, cdrift;
varying vec3 vW; flat varying float vFace; flat varying float vStorm;
${TONE_GLSL}
${CLOUD_FIELD}
${SKY_AT}
void main(){
  // top 1.0, x sides 0.86, z sides 0.8, underside 0.62 of the way from the shade colour to the lit colour
  float k = vFace < 0.5 ? 1.0 : vFace < 1.5 ? 0.62 : vFace < 2.5 ? 0.86 : 0.8;
  // fluffy, not flat (Leif: soft, volumetric-looking): half-block-stepped value noise over the deck (drifts with it) and
  // tops that darken toward the cell edge, so each box reads as a rounded puff; the sun-facing sides catch a silver lining
  vec2 dp = vec2(vW.x + cdrift, vW.z), cp = floor(dp * 2.0) / 2.0;
  float puff = cfn(cp * 0.21) * 0.6 + cfn(cp * 0.57 + 3.7) * 0.4;
  k *= 0.86 + 0.28 * puff;
  if (vFace < 0.5) { vec2 fe = fract(dp / ccell); float edge = min(min(fe.x, 1.0 - fe.x), min(fe.y, 1.0 - fe.y)); k *= 0.82 + 0.18 * smoothstep(0.0, 0.3, edge); }
  vec3 c = mix(cloudShade, cloudLit, min(k, 1.0));
  vec3 fn = normalize(cross(dFdx(vW), dFdy(vW)));
  c += sunCol * max(dot(fn, sunDir), 0.0) * 0.1 * (1.0 - vStorm);
  // the edges of the day light the undersides and the sun-facing sides in orange and pink; lightning flashes
  if (vFace > 0.5 && vFace < 1.5) c += vec3(1.5, 0.55, 0.3) * golden * 0.9;
  c += sunCol * golden * 0.25;
  // storm clouds: dark heavy bellies and sides, lightning flickering inside them
  c *= mix(1.0, vFace < 0.5 ? 0.6 : 0.3, clamp(vStorm, 0.0, 1.0));
  c += vec3(1.2, 1.25, 1.5) * flash * 3.0 * (0.3 + vStorm);
  vec3 V = vW - cameraPosition;
  float f = smoothstep(cfade * 0.62, cfade, length(V.xz));
  f = 1.0 - (1.0 - f) * exp(-length(V) / 1400.0 * 0.7);   // aerial perspective: far and high layers fade into the sky
  gl_FragColor = vec4(ewOut(mix(c, skyAt(normalize(V)), f)), 1.0);
}`;
// The sky (one dome, every effect a few ALU on sky pixels only; branches on uniforms, all radiance, HDR):
// - atmosphere: zenith / horizon by sun height (sky.js update), a Mie-like halo and glow around the sun, the
//   golden hour as orange / pink / purple bands stacked over the horizon on the sun's side, the blue hour after
// - night: a faint milky band with pixel grain, shooting stars, auroras (cold biomes), the stars are points
// - weather: high cirrus streaks (a second cloud layer, projected), distant rain shafts, a rainbow after rain
// - realms: Ember Realm smouldering glow and ash drift below, Void nebula veils
const SKY_F = `
uniform vec3 top, horizon, sunDir, sunCol; uniform float stars, time, rain;
uniform float golden, blueHour, night, aurora, rainbow, realm, cirrus, milky;
uniform vec3 meteorA, meteorB; uniform float meteorP;
uniform vec3 camPos;
varying vec3 vDir;
${CLOUD_FIELD}
${TONE_GLSL}
float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hsh(i), hsh(i + vec2(1.0, 0.0)), f.x), mix(hsh(i + vec2(0.0, 1.0)), hsh(i + vec2(1.0, 1.0)), f.x), f.y); }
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
  // sun: the wide warm glow here; the sharp halo and disc are added per pixel by the dome (SKY_DOME_F)
  c += sunCol * pow(s, 6.0) * 0.35;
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
    vec2 p = dq.xz / max(dq.y, 0.03) * 6.0 + vec2(time * 0.012, 0.0);
    float n = vn(vec2(p.x * 0.35, p.y * 2.4)) * 0.65 + vn(vec2(p.x * 0.9, p.y * 5.5) + 7.3) * 0.35;
    float k = smoothstep(0.58, 0.82, n) * smoothstep(0.03, 0.2, d.y) * cirrus;
    vec3 lit = horizon * 1.2 + vec3(1.6, 0.75, 0.45) * golden * 1.2 + sunCol * pow(s, 4.0) * 0.6;
    c = mix(c, lit, k * 0.55);
  }
  // distant rain shafts: grey columns hanging below the cloud base near the horizon
  if (d.y < 0.3 && d.y > -0.05) {
    // rain falls under the storms of the cloud field: where it is stormy ~900 blocks out in this direction
    float far = stormAt(camPos.xz + normalize(dq.xz + 1e-4) * 900.0);
    float a = atan(dq.z, dq.x);
    float col = step(0.5, vn(vec2(a * 9.0, 0.0) + floor(time * 0.05))) * smoothstep(0.3, 0.05, d.y) * smoothstep(-0.05, 0.03, d.y) * smoothstep(0.45, 0.8, far);
    float streak = 0.75 + 0.25 * hsh(vec2(floor(a * 400.0), floor(d.y * 200.0 + time * 6.0)));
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
    float band = exp(-pow(dot(d, normalize(vec3(0.35, 0.5, 0.79))) / 0.16, 2.0));
    float dust = vn(dq.xz * 38.0 + dq.y * 21.0) * 0.6 + hsh(floor(dq.xz * 300.0)) * 0.4;
    c += vec3(0.55, 0.55, 0.75) * band * dust * night * (0.05 + 0.12 * milky) * smoothstep(0.0, 0.25, d.y);   // the Milky Way on clear moonless nights
    if (aurora > 0.01 && d.y > 0.08) {
      float a = atan(dq.z, dq.x);
      float wave = sin(a * 5.0 + time * 0.25 + sin(a * 11.0 - time * 0.4) * 0.8);
      float curtain = smoothstep(0.35, 1.0, wave) * smoothstep(0.08, 0.2, d.y) * smoothstep(0.75, 0.3, d.y);
      float rays = 0.55 + 0.45 * vn(vec2(floor(a * 90.0), time * 0.6));
      vec3 ac = mix(vec3(0.15, 1.2, 0.55), vec3(0.75, 0.3, 1.0), smoothstep(0.25, 0.6, d.y));
      c += ac * curtain * rays * aurora * night * 0.35;
    }
    if (meteorP >= 0.0) {
      vec3 hd = normalize(mix(meteorA, meteorB, meteorP)), tl = normalize(mix(meteorA, meteorB, max(0.0, meteorP - 0.18)));
      vec3 ab = hd - tl; float u = clamp(dot(d - tl, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
      float dist = length(d - (tl + ab * u));
      c += vec3(1.4, 1.3, 1.1) * step(dist, 0.0022) * u * u * night * 2.0;
    }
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
// The dome: one texture read of the baked sky (Sky.renderClouds bakes it every 3 frames into a 512 x 256
// equirect target at radiance) plus the sun's halo and disc per pixel. The full sky above costs a fixed 131k
// pixels a bake instead of every screen pixel every frame (the dome is drawn first, so it shaded the whole
// screen: 13.8 ms on Leif's M1 at v0.29).
// Performance / Classic sky: a plain gradient with the sun's glow and disc, per pixel, no bake, no extras
// Classic+ (v0.54): the gradient and the sun as before, plus the cheap parts of the full sky per pixel (no bake,
// no render target): golden-hour bands on the sun's side, the blue hour, a horizon haze band, the Milky Way on clear
// moonless nights (two hashes) and distant rain shafts under storms (one front sample, rain only). ~30 ALU on sky
// pixels only; every branch is on a uniform, so a clear noon sky costs what the plain gradient did.
const SKY_SIMPLE_F = `
uniform vec3 top, horizon, sunDir, sunCol; uniform float golden, blueHour, night, milky, rain, time;
uniform vec3 camPos;
varying vec3 vDir;
${CLOUD_FIELD}
${TONE_GLSL}
float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hsh(i), hsh(i + vec2(1.0, 0.0)), f.x), mix(hsh(i + vec2(0.0, 1.0)), hsh(i + vec2(1.0, 1.0)), f.x), f.y); }
void main(){
  vec3 d = normalize(vDir); float t = clamp(d.y * 1.6, 0.0, 1.0);
  vec3 dq = floor(d * 160.0) / 160.0;   // pixel-art sky: ~0.35 degree steps for the patterns
  vec3 c = mix(horizon, top, pow(t, 0.7)); float s = max(dot(d, sunDir), 0.0);
  c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.8 + pow(s, 600.0) * 4.0);
  c += horizon * 0.1 * exp(-max(d.y, 0.0) * 14.0) * (1.0 - night * 0.85);   // haze band over the horizon (aerial perspective)
  if (golden > 0.01) {   // golden hour: orange / pink / purple bands stacked over the horizon on the sun's side
    float side = 0.35 + 0.65 * pow(max(dot(normalize(d.xz + 1e-4), normalize(sunDir.xz + 1e-4)), 0.0), 1.5);
    float h = max(d.y, -0.02);
    vec3 band = vec3(1.6, 0.62, 0.22) * exp(-h * 14.0) + vec3(1.1, 0.45, 0.62) * exp(-pow((h - 0.12) * 9.0, 2.0)) * 0.8 + vec3(0.42, 0.28, 0.75) * exp(-pow((h - 0.3) * 6.0, 2.0)) * 0.6;
    c += band * golden * side * 0.55;
  }
  if (blueHour > 0.01) c = mix(c, vec3(0.05, 0.09, 0.32) * (0.6 + 0.8 * t), blueHour * 0.55 * smoothstep(-0.05, 0.4, d.y));
  if (night > 0.01 && milky > 0.01) {   // the Milky Way: a tilted great circle of grainy pixel dust, clear moonless nights
    float band = exp(-pow(dot(d, normalize(vec3(0.35, 0.5, 0.79))) / 0.16, 2.0));
    float dust = vn(dq.xz * 38.0 + dq.y * 21.0) * 0.6 + hsh(floor(dq.xz * 300.0)) * 0.4;
    c += vec3(0.55, 0.55, 0.75) * band * dust * night * (0.05 + 0.12 * milky) * smoothstep(0.0, 0.25, d.y);
  }
  if (rain > 0.01 && d.y < 0.3 && d.y > -0.05) {   // distant rain shafts: grey columns under the storms ~900 blocks out
    float far = stormAt(camPos.xz + normalize(dq.xz + 1e-4) * 900.0);
    float a = atan(dq.z, dq.x);
    float col = step(0.5, vn(vec2(a * 9.0, 0.0) + floor(time * 0.05))) * smoothstep(0.3, 0.05, d.y) * smoothstep(-0.05, 0.03, d.y) * smoothstep(0.45, 0.8, far);
    float streak = 0.75 + 0.25 * hsh(vec2(floor(a * 400.0), floor(d.y * 200.0 + time * 6.0)));
    c = mix(c, horizon * 0.55, col * 0.6 * streak);
  }
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;
const SKY_BAKE_V = `varying vec2 vUv; varying vec3 vDir; void main(){ vUv = position.xy * 0.5 + 0.5; vDir = vec3(0.0, 1.0, 0.0); gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SKY_DOME_F = `
uniform sampler2D skyTex, volTex; uniform vec3 sunDir, sunCol; uniform float volOn; uniform vec2 volRes;
varying vec3 vDir;
${TONE_GLSL}
void main(){
  vec3 d = normalize(vDir);
  vec2 uv = vec2(atan(d.z, d.x) / 6.2832 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1416 + 0.5);
  vec3 c = texture2D(skyTex, uv).rgb;
  float s = max(dot(d, sunDir), 0.0);
  c += sunCol * (pow(s, 64.0) * 0.8 + pow(s, 600.0) * 4.0);
  if (volOn > 0.5) { vec4 v = texture2D(volTex, gl_FragCoord.xy * volRes); c = c * (1.0 - v.a) + v.rgb; }
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;

// Sky and light moods. Colours are display values (see post.js: one raw pipeline). fog = horizon always.
// Overworld light: dayLight is calibrated so a top face in full noon sun gets exactly 1.0 (texture = icon):
// dayLight * (1 + 0.04 bounce) + ambient = 1.0 per channel. Night is cool moonlight, dark but readable;
// ambient is what a sealed cave gets without a torch (nearly black, as it should be).
const MOODS = {
  0: { dayTop: [0.27, 0.49, 0.92], dayHor: [0.72, 0.83, 0.95], nightTop: [0.012, 0.018, 0.05], nightHor: [0.045, 0.065, 0.13], sunset: [0.96, 0.54, 0.3],
    dayLight: [0.928, 0.923, 0.904], nightLight: [0.78, 0.86, 1.05], ambient: [0.035, 0.04, 0.06] },
  // Ember Realm: a warm dark haze, light from below (lava) and a dim red ambient, never neon red
  1: { fixed: true, top: [0.13, 0.045, 0.03], hor: [0.34, 0.13, 0.07], skyLight: [0, 0, 0], ambient: [0.34, 0.22, 0.17] },
  // Void: cold purple
  2: { fixed: true, top: [0.022, 0.014, 0.05], hor: [0.1, 0.07, 0.17], skyLight: [0.6, 0.56, 0.84], ambient: [0.1, 0.09, 0.15], stars: 1 },
};

const lerpc = (A, B, t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
export class Sky {
  constructor(scene) {
    this.u = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunCol: { value: new THREE.Color(1, 0.9, 0.7) }, stars: { value: 0 }, time: { value: 0 },
      camPos: { value: new THREE.Vector3() }, cloudLit: { value: new THREE.Color(1, 1, 1) }, cloudShade: { value: new THREE.Color(0.5, 0.55, 0.65) },
      cloudOn: { value: 1 }, rain: { value: 0 },
      cloudSteps: { value: 0 },   // unused since the box clouds (perf.js / mobile.js still write it)
      cmask: { value: null }, cbase: { value: new THREE.Vector2() }, cdrift: { value: 0 }, ccover: { value: 0.5 },
      cy: { value: 330 }, cfade: { value: CLOUD_CELL * CLOUD_GRID * 0.5 - CLOUD_CELL }, ccell: { value: CLOUD_CELL }, cthick: { value: CLOUD_THICK }, cmoff: { value: new THREE.Vector2(0, 0) }, ctower: { value: 40 },
      windOff: { value: new THREE.Vector2() }, stormBias: { value: 0 }, cphase: { value: 0 },
      volTex: { value: null }, volOn: { value: 0 }, volRes: { value: new THREE.Vector2(1, 1) }, cloudMat: { value: new THREE.Matrix4() }, frame: { value: 0 },
      exposure: { value: 0.42 }, toneInline: { value: 0 },
      golden: { value: 0 }, blueHour: { value: 0 }, milky: { value: 0 }, night: { value: 0 }, aurora: { value: 0 }, rainbow: { value: 0 }, realm: { value: 0 }, cirrus: { value: 0.6 }, flash: { value: 0 },
      meteorA: { value: new THREE.Vector3(1, 0.5, 0) }, meteorB: { value: new THREE.Vector3(0, 0.4, 1) }, meteorP: { value: -1 } };   // main.js points these at world.uniforms' objects
    this.cloudScale = 0;   // unused since the box clouds (no render target any more)
    this._sunDir = new THREE.Vector3(); this._moonDir = new THREE.Vector3();
    // morning/evening light (warm, gold not orange) and the clouds at those hours
    this._dusk = new THREE.Color(1.08, 0.82, 0.58); this._duskLit = new THREE.Color(1.0, 0.7, 0.5); this._duskShade = new THREE.Color(0.42, 0.31, 0.4);
    this.weather = { rain: 0, thunder: 0, flash: 0, moon: 0 };
    // baked sky texture (radiance) and the pass that draws it
    this.skyRT = new THREE.WebGLRenderTarget(512, 256, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
    this.u.skyTex = { value: this.skyRT.texture };
    { const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      const bm = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SKY_BAKE_V, fragmentShader: 'varying vec2 vUv;\n' + SKY_F, defines: { BAKE: '' }, depthTest: false, depthWrite: false });
      this.bakeQuad = new THREE.Mesh(tri, bm); this.bakeQuad.frustumCulled = false;
      this.bakeScene = new THREE.Scene(); this.bakeScene.add(this.bakeQuad); this.bakeCam = new THREE.Camera(); this.bakeN = 0; }
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 16), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SKY_V, fragmentShader: SKY_DOME_F, side: THREE.BackSide, depthWrite: false }));
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    scene.add(this.dome);
    // sun, moon, glow and stars draw in the OPAQUE pass right after the dome (renderOrder -9), before the far
    // terrain (-8) and the world, alpha-blended but writing no depth: every mountain, LOD hill, block and cloud
    // then covers them. (As transparent objects they drew after everything and showed through far terrain,
    // whose depth is cleared before the near world.) CustomBlending = alpha blend without the transparent flag.
    const SKYOBJ = { depthWrite: false, transparent: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    const sq = (col, size) => new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color: col, fog: false, ...SKYOBJ }));
    this.sun = sq(0xfff2b0, 40); this.moon = sq(0xdde6ff, 26);
    this.sunGlow = sq(0xffc070, 110); this.sunGlow.material.opacity = 0.25;
    this.sun.material.color.multiplyScalar(24); this.moon.material.color.multiplyScalar(2.2); this.sunGlow.material.color.multiplyScalar(3);   // HDR: the disc blooms
    const gc = document.createElement('canvas'); gc.width = gc.height = 64;
    const gg = gc.getContext('2d'), grad = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = grad; gg.fillRect(0, 0, 64, 64);
    this.sunGlow.material.map = new THREE.CanvasTexture(gc);
    this.moonGlow = sq(0xb8c8ff, 70); this.moonGlow.material.map = this.sunGlow.material.map; this.moonGlow.material.opacity = 0;
    { // pixel sun: a round 16 px disc with a stepped rim (nearest filtered)
      const pc = document.createElement('canvas'); pc.width = pc.height = 16; const pg = pc.getContext('2d');
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const r = Math.hypot(x - 7.5, y - 7.5); if (r < 7.6) { const k = r < 5 ? 255 : r < 6.6 ? 215 : 160; pg.fillStyle = `rgba(255,255,255,${k / 255})`; pg.fillRect(x, y, 1, 1); } }
      const pt = new THREE.CanvasTexture(pc); pt.magFilter = pt.minFilter = THREE.NearestFilter; pt.generateMipmaps = false;
      this.sun.material.map = pt;
    }
    for (const m of [this.sun, this.moon, this.sunGlow, this.moonGlow]) { m.renderOrder = -9; scene.add(m); }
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
    this.starU = { fade: { value: 0 }, ratio: { value: 1 }, exposure: this.u.exposure, toneInline: this.u.toneInline };
    this.stars = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: this.starU, vertexColors: true, ...SKYOBJ,
      vertexShader: `attribute float px; uniform float ratio; varying vec3 vC; void main(){ vC = color; gl_PointSize = floor(px * ratio + 0.5); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999; }`,
      fragmentShader: `uniform float fade; varying vec3 vC; ${TONE_GLSL} void main(){ gl_FragColor = vec4(ewOut(vC * vC * 2.6), fade); }`,   // HDR stars: crisp, the brightest bloom a little
    }));
    this.stars.renderOrder = -9; this.stars.frustumCulled = false; scene.add(this.stars);
  }

  // The cloud layer (see CLOUD_V): mask texture (value noise, the cover threshold decides which cells fill), one
  // unit box with 6 faces, instanced over the 64 x 64 grid.
  buildClouds(scene) {
    const N = CLOUD_MASK, d = new Uint8Array(N * N), n = new Simplex(4242);
    // tileable over the mask (four shifted samples blended), then rank-equalised: the cover uniform is the
    // fraction of empty cells (0.6 = 40 % cloud), whatever the noise distribution
    const f = (x, y) => n.fbm2(x / 13, y / 13, 2), v = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, w = y / N;
      v[y * N + x] = (f(x, y) * (1 - u) + f(x - N, y) * u) * (1 - w) + (f(x, y - N) * (1 - u) + f(x - N, y - N) * u) * w;
    }
    let lo = Infinity, hi = -Infinity; for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; }
    const B = 4096, hist = new Uint32Array(B + 1), bin = (x) => Math.min(B - 1, ((x - lo) / (hi - lo + 1e-9) * B) | 0);
    for (const x of v) hist[bin(x) + 1]++;
    for (let k = 1; k <= B; k++) hist[k] += hist[k - 1];                         // cumulative: rank of each bin
    for (let k = 0; k < N * N; k++) d[k] = Math.min(255, (hist[bin(v[k])] / (N * N) * 256) | 0);
    const tex = new THREE.DataTexture(d, N, N, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.generateMipmaps = false; tex.needsUpdate = true;
    this.u.cmask.value = tex;
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0.5, 0.5, 0.5);
    const g = new THREE.InstancedBufferGeometry(); g.index = box.index;
    g.setAttribute('position', box.attributes.position); g.setAttribute('normal', box.attributes.normal);
    const cells = new Float32Array(CLOUD_GRID * CLOUD_GRID * 2);
    for (let j = 0; j < CLOUD_GRID; j++) for (let i = 0; i < CLOUD_GRID; i++) { cells[(j * CLOUD_GRID + i) * 2] = i; cells[(j * CLOUD_GRID + i) * 2 + 1] = j; }
    g.setAttribute('cell', new THREE.InstancedBufferAttribute(cells, 2)); g.instanceCount = CLOUD_GRID * CLOUD_GRID;
    this.clouds = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: CLOUD_V, fragmentShader: CLOUD_F, side: THREE.FrontSide }));
    this.clouds.frustumCulled = false; this.clouds.renderOrder = 1;   // after the world's opaque meshes (0), before water
    this.clouds.name = 'clouds'; scene.add(this.clouds);
    // the high layer: bigger, thinner cells (24 x 2 x 24) from another part of the mask, sparser, slower and
    // farther, drawn with the same shaders (own cell / thickness / drift uniforms); one more instanced draw
    this.u2 = Object.assign({}, this.u, { cy: { value: 520 }, ccell: { value: 24 }, cthick: { value: 2 }, ctower: { value: 0 }, cmoff: { value: new THREE.Vector2(97, 53) }, cbase: { value: new THREE.Vector2() }, cdrift: { value: 0 }, ccover: { value: 0.78 }, cfade: { value: 24 * CLOUD_GRID * 0.5 - 24 } });
    this.clouds2 = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u2, vertexShader: CLOUD_V, fragmentShader: CLOUD_F, side: THREE.FrontSide }));
    this.clouds2.frustumCulled = false; this.clouds2.renderOrder = 1; this.clouds2.name = 'clouds-high'; scene.add(this.clouds2);
    // far flat continuation of both layers
    const farF = FAR_F_SRC().replace('${TONE_GLSL}', TONE_GLSL).replace('${CLOUD_FIELD}', CLOUD_FIELD).replace('${SKY_AT}', SKY_AT);
    this.farClouds = [this.u, this.u2].map((uu, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(FAR_R * 2, FAR_R * 2), new THREE.ShaderMaterial({ uniforms: uu, vertexShader: FAR_V, fragmentShader: farF, side: THREE.DoubleSide, depthTest: false, depthWrite: false }));
      // drawn with the sky (before the world): the plane is squeezed into a 940-block shell, so its depth would put it
      // in front of far mountains (Leif: clouds in front of terrain); terrain now always draws over it
      m.rotation.x = -Math.PI / 2; m.frustumCulled = false; m.renderOrder = -8; m.name = i ? 'clouds-far-high' : 'clouds-far'; scene.add(m); return m;
    });
  }
  // kept for main.js: the box clouds need no pre-pass (the raymarched layer drew its render target here)
  // volumetric clouds into the low-res target (Cloud Style 'volumetric'), every frame
  renderVolume(renderer, cam) {
    const u = this.u, on = this.cloudStyle === 'volumetric' && u.cloudOn.value > 0.5 && cam;
    u.volOn.value = on ? 1 : 0;
    if (!on) return;
    if (!this.volRT) {
      this.volRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      u.volTex.value = this.volRT.texture;
      const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      this.volQuad = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VOL_V, fragmentShader: VOL_F, depthTest: false, depthWrite: false }));
      this.volQuad.frustumCulled = false; this.volScene = new THREE.Scene(); this.volScene.add(this.volQuad); this._db = new THREE.Vector2();
    }
    // every other frame at an eighth of the screen (a quarter of the pixels of v0.38: 'other' was 20 ms on the M1)
    if ((this._volN = (this._volN || 0) + 1) & 1) return;
    const db = renderer.getDrawingBufferSize(this._db), k = this.game?.mobile ? 0.1 : 0.125;
    const w = Math.max(1, Math.round(db.x * k)), h = Math.max(1, Math.round(db.y * k));
    if (this.volRT.width !== w || this.volRT.height !== h) this.volRT.setSize(w, h);
    u.volRes.value.set(1 / db.x, 1 / db.y); u.frame.value = (u.frame.value + 1) % 64;
    cam.updateMatrixWorld(); u.cloudMat.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(this.volRT); renderer.render(this.volScene, this.bakeCam); renderer.setRenderTarget(prev);
  }
  // (main.js calls this before the frame) bake the sky texture every 3rd frame
  // Performance / Classic: the plain dome, no sky bake, no volumetric clouds
  setClassic(on) {
    if (this.classic === !!on) return; this.classic = !!on;
    this._domeFull ||= this.dome.material;
    this._domeSimple ||= new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SKY_V, fragmentShader: SKY_SIMPLE_F, side: THREE.BackSide, depthWrite: false });
    this.dome.material = on ? this._domeSimple : this._domeFull;
  }
  renderClouds(renderer, cam) {
    if (!this.dome.visible || !renderer || this.classic) return;
    this.renderVolume(renderer, cam);
    if (this.bakeN-- > 0) return;
    this.bakeN = 2;
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(this.skyRT); renderer.render(this.bakeScene, this.bakeCam); renderer.setRenderTarget(prev);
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
    this.clouds.visible = this.clouds2.visible = this.u.cloudOn.value > 0.5;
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
    out.fog.setRGB(...hor);
    out.daylight = 0.25 + day * 0.75;                                            // night floor: moonlight you can read by
    out.skyLight.setRGB(...lerp(M.nightLight, M.dayLight, day)).lerp(this._dusk, dusk * 0.7);
    out.ambient.setRGB(...M.ambient);
    const place = (m, dir, dist) => { m.position.copy(cam.position).addScaledVector(dir, dist); m.lookAt(cam.position); };
    place(this.sun, sunDir, 300); place(this.sunGlow, sunDir, 310); place(this.moon, this._moonDir.copy(sunDir).negate(), 300);
    this.sunGlow.material.opacity = 0.18 + dusk * 0.3;
    this.skyDrama(sunDir, day, cam);
    {   // the layer drifts east about 1 block per 2 s; the grid follows the camera cell by cell
      const u = this.u, drift = u.cdrift.value = (this.u.time.value * 0.5) % (CLOUD_CELL * CLOUD_MASK), half = CLOUD_GRID / 2;
      u.cbase.value.set(Math.floor((cam.position.x + drift) / CLOUD_CELL) - half, Math.floor(cam.position.z / CLOUD_CELL) - half);
      u.ccover.value = 0.62;   // fair weather: ~40 % cloud; the storm field closes the sky locally (CLOUD_FIELD)
      this.liveWeather(cam);
      u.cy.value += ((330 - Math.min(1, this.frontAt(cam.position.x, cam.position.z)) * 45) - u.cy.value) * 0.01;   // the deck sinks under a storm
      const u2 = this.u2, d2 = u2.cdrift.value = (this.u.time.value * 0.8 + 7000) % (24 * CLOUD_MASK);   // high layer: faster wind aloft, another region of the mask
      u2.cbase.value.set(Math.floor((cam.position.x + d2) / 24) - half, Math.floor(cam.position.z / 24) - half);
      u2.ccover.value = 0.8 - this.weather.rain * 0.25;
      if (this.farClouds) { this.farClouds[0].position.set(cam.position.x, u.cy.value + 0.02, cam.position.z); this.farClouds[1].position.set(cam.position.x, u2.cy.value + 0.02, cam.position.z); }
    }
    // clouds take the light of the hour: white at noon, gold and rose at the edges of the day, slate at night
    // (lit cloud tops stay at or under 1.0 so they never trip the glow; the silver lining near the sun may)
    this.u.cloudLit.value.setRGB(...lerp([0.15, 0.17, 0.26], [0.96, 0.955, 0.94], day)).lerp(this._duskLit, dusk * 0.8);
    this.u.cloudShade.value.setRGB(...lerp([0.05, 0.06, 0.1], [0.6, 0.64, 0.74], day)).lerp(this._duskShade, dusk * 0.6);
    this.shadeWeather(out);
    // key light: the sun by day (warm, gold at the edges of the day), the moon by night (cool, faint)
    const sunUp = THREE.MathUtils.smoothstep(sunDir.y, -0.04, 0.18), moonUp = THREE.MathUtils.smoothstep(-sunDir.y, -0.04, 0.18);
    const rainDim = 1 - Math.min(0.85, this.weather.rain * 0.85);
    if (sunUp > 0.001) { out.keyDir.copy(sunDir); out.keyRad.setRGB(...linc(lerp([1.0, 0.93, 0.82], [1.0, 0.7, 0.42], dusk))).multiplyScalar(SUNK * sunUp * rainDim); }
    else { out.keyDir.copy(this._moonDir.copy(sunDir).negate()); out.keyRad.setRGB(0.6, 0.68, 0.85).multiplyScalar(0.11 * moonUp * rainDim * (this.nightDark() === 'pitch' ? 0.35 * this.moonLight() : this.nightDark() === 'dark' ? 0.6 + 0.4 * this.moonLight() : 1)); }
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
    const nightK = nd === 'pitch' ? 0.02 + 0.13 * this.moonLight() : nd === 'dark' ? 0.25 + 0.25 * this.moonLight() : 1;
    const nk = 1 - night * (1 - nightK);
    if (night > 0 && nd !== 'classic') { for (const c of [u.top.value, u.horizon.value, out.fog, u.cloudLit.value, u.cloudShade.value]) c.multiplyScalar(0.25 + 0.75 * nk); }
    if (dim === 0) out.skyLight.setRGB(...[0, 1, 2].map(i => (sl[i] * 0.55 + hl[i] * SKYK * 0.25) * dl * AMBK * nk));
    else out.skyLight.setRGB(...sl.map(v => v * 0.8));
    L(out.ambient, dim === 0 ? 0.6 : 1.6);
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
      sum += amb * s * s + key * 0.55 * (s > 0.9 ? 1 : 0) + 2.6 * b * b * 0.5 + floor; n++;
    }
    let R = n ? sum / n : amb + key * 0.55;
    if (d.y > 0) R = R * (1 - d.y * 0.5) + L(this.out.fog) * 0.6 * d.y * 0.5;    // looking at the sky
    // pitch nights: the eye adapts only a little (no night vision), so the dark stays dark and torches glow
    const nd = this.nightDark(), nightK = this.u.night ? this.u.night.value : 0;
    let eMax = nd === 'pitch' ? 4 - 2.9 * nightK : nd === 'dark' ? 4 - 1.8 * nightK : 4;
    if (this._dread > 0.005) eMax *= 1 - 0.5 * this._dread;   // under dread the eye will not open: the dark stays dark (src/magic/dread.js)
    // caves (no sky at the eye): the eye barely adapts, so a torch stays a small pool and the dark stays dark
    { const v = world._light ? world._light(cam.position.x, cam.position.y, cam.position.z) : -1; if (v >= 0 && (v >> 4) < 3) eMax = Math.min(eMax, 0.9); }
    const target = Math.min(eMax, Math.max(0.12, 0.42 * Math.pow(1.4 / Math.max(R, 0.004), 0.72)));
    if (!this._eInit) { e.value = target; this._eInit = true; }
    e.value += (target - e.value) * (1 - Math.exp(-Math.min(0.25, dt) / 0.9));
  }
  // golden hour, blue hour, night, aurora (cold biomes), rainbow after rain, shooting stars, cirrus, moon halo
  skyDrama(sunDir, day, cam) {
    const u = this.u, y = sunDir.y, dt = Math.min(0.1, this._lastT ? u.time.value - this._lastT : 0.016); this._lastT = u.time.value;
    const sm = THREE.MathUtils.smoothstep;
    u.golden.value = y > -0.12 ? Math.max(0, 1 - Math.abs(y - 0.06) / 0.24) : 0;      // a long golden hour around sunrise / sunset
    u.blueHour.value = y < -0.02 ? Math.max(0, 1 - Math.abs(y + 0.14) / 0.12) : 0;    // the blue hour just after / before
    const night = u.night.value = 1 - day;
    const r = this.weather.rain || 0;
    u.cirrus.value = (0.45 + 0.3 * Math.sin(u.time.value * 0.004)) * (1 - Math.min(1, r * 1.5));
    u.flash.value = this.weather.flash || 0;
    u.milky.value = (1 - this.moonLight()) * (1 - Math.min(1, r * 2));
    // aurora: cold biomes at night, eased
    const cold = /snow|frozen|ice|frost|taiga|tundra|fir|glacier|peaks/.test(this._air?.name || '') ? 1 : 0;
    u.aurora.value += (cold * night - u.aurora.value) * Math.min(1, dt * 0.3);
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
    const md = this._moonDir; this.moonGlow.visible = night > 0.05;
    this.moonGlow.position.copy(cam.position).addScaledVector(md, 305); this.moonGlow.lookAt(cam.position);
    this.moonGlow.material.opacity = 0.35 * night * (1 - r);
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
      wu.hfog.value = (0.0022 + 0.009 * mist * humid + 0.002 * night * humid + wf * (0.008 + 0.014 * Math.min(1, storm)) + 0.005 * after) * k;
      wu.hfogH.value = dim === 0 ? (38 - 24 * mist) * (1 - after * 0.5) + wf * 60 : 60;
    }
    if (wu.windOff) { wu.windOff.value.copy(u.windOff.value); wu.stormBias.value = u.stormBias.value; wu.cphase.value = u.cphase.value; }
    if (wu.cmask) { wu.cmask.value = u.cmask.value; wu.cdrift.value = u.cdrift.value; wu.ccover.value = u.ccover.value; wu.cy.value = u.cy.value; wu.cshadow.value = u.cloudOn.value > 0.5 && this.cloudStyle !== 'off' ? 0.55 * (1 - 0.5 * (this.weather.rain || 0)) : 0; }
    // Classic+ lighting tier for the Performance path (world.js cq): Options 'Shadows' off = texel-smooth sky + block
    // light only, low = + a 4-step contact shadow, high = 8 steps; the adaptive optimizer (perf.js level) sheds it
    // step by step before pixels go; phones keep the stepped light. stormHere: the front over the camera (cloud shadows)
    if (wu.cq) {
      const g = this.game, s = g?.settings || {}, lvl = g?.perf?.adaptOn ? (g.perf.adaptive?.level ?? 0) : 0;
      const want = { off: 1, low: 2, high: 3 }[s.shadows] ?? 2, shed = lvl >= 6 ? 0 : lvl >= 4 ? 1 : lvl >= 2 ? 2 : 3;
      wu.cq.value = g?.mobile ? 0 : Math.min(want, shed);
      if (wu.stormHere) { const c = g?.camera?.position; wu.stormHere.value = c ? Math.min(1, this.frontAt(c.x, c.z)) : 0; }
    }
    if (wu.evilTex) this.updateEvil(wu);
    wu.keyDir?.value.copy(o.keyDir); wu.keyRad?.value.copy(o.keyRad);
    wu.skyTop?.value.copy(u.top.value); wu.skyHor?.value.copy(u.horizon.value); wu.fogSun?.value.copy(u.sunCol.value);
  }
  // the live cloud field: weather.js's rain / thunder bias the fronts up; the front field drifts with the wind;
  // the rain you see and feel is local (stormAt under you); one wind for clouds, grass, particles and sound
  liveWeather(cam) {
    const u = this.u, w = this.weather, t = u.time.value;
    const ang = 0.6 + t * 0.004 + Math.sin(t * 0.0007) * 0.8, storm = (w.rain || 0) * 0.55 + (w.thunder || 0) * 0.3;
    u.stormBias.value += (storm - u.stormBias.value) * 0.01;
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
    const j = this.evilRow = (this.evilRow + 1) % N, z = this.evilOrg[1] + (j + 0.5) * C;
    for (let i = 0; i < N; i++) {
      let e = 0, h = 0;
      try { const r = evilAt(g, this.evilOrg[0] + (i + 0.5) * C, cam.y, z); e = r?.evil || 0; h = r?.holy || 0; } catch (err) { /* not ready */ }
      d[(j * N + i) * 2] = Math.max(0, Math.min(255, Math.round(e * 255))); d[(j * N + i) * 2 + 1] = Math.max(0, Math.min(255, Math.round(h * 255)));
    }
    this.evilTex.needsUpdate = true; wu.evilOn.value = 1;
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
    if (b.n-- <= 0) {
      b.n = 10; const acc = { sky: [0, 0, 0, 0], fog: [0, 0, 0, 0], water: [0, 0, 0, 0] };
      for (const [dx, dz] of [[0, 0], [32, 0], [-32, 0], [0, 32], [0, -32]]) {
        let a = null; try { a = this.airAt(dim, cam.position.x + dx, cam.position.z + dz); } catch (e) { /* worldgen not ready */ }
        if (!a) continue;
        if (!dx && !dz) b.name = a.biome;   // the biome you stand in (post.js BIOME_GRADE)
        for (const k of ['sky', 'fog', 'water']) if (a[k]) { const v = acc[k]; v[0] += a[k][0]; v[1] += a[k][1]; v[2] += a[k][2]; v[3]++; }
      }
      for (const k of ['sky', 'fog', 'water']) b.t[k] = acc[k][3] ? acc[k].slice(0, 3).map(v => v / acc[k][3]) : null;
    }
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
  out[0] = sl.r * s3 + (kr ? kr.r * key : 0) + 2.3 * tb + am.r;
  out[1] = sl.g * s3 + (kr ? kr.g * key : 0) + 1.55 * tb + am.g;
  out[2] = sl.b * s3 + (kr ? kr.b * key : 0) + 0.95 * tb + am.b;
  // the torch in hand (world.js heldLight): particles, chips and items near you light up like the terrain does
  const hl = u.heldLight?.value;
  if (hl && hl.w > 0) {
    const h = Math.max(0, 1 - Math.hypot(x - hl.x, y - hl.y, z - hl.z) / hl.w), hc = u.heldLightColor.value, k = Math.pow(h, 3.4) * 2.3 / 1.0;
    out[0] = Math.max(out[0], sl.r * s3 + am.r + hc.r * k); out[1] = Math.max(out[1], sl.g * s3 + am.g + hc.g * k); out[2] = Math.max(out[2], sl.b * s3 + am.b + hc.b * k);
  }
  // Vibrant: the traced light list (every light block within ~24 blocks) lights mobs, items and particles too,
  // with the same small-pool curve as the surfaces (no occlusion here)
  if (u.vibOn?.value > 0.5 && u.pLightN?.value > 0) {
    const P = u.pLights.value, Cc = u.pLightCol.value; let r = 0, g = 0, b2 = 0;
    for (let i = 0; i < u.pLightN.value; i++) { const l = P[i], d = Math.hypot(x - l.x, y - l.y, z - l.z), f = Math.max(0, 1 - d / (l.w * 0.75)), k = f * f * f * 2.3; r += Cc[i].x * k; g += Cc[i].y * k; b2 += Cc[i].z * k; }
    out[0] = Math.max(out[0], out[0] - 2.3 * tb + r); out[1] = Math.max(out[1], out[1] - 1.55 * tb + g); out[2] = Math.max(out[2], out[2] - 0.95 * tb + b2);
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

// Particles: square chips. "Chip" particles carry a 4x4-texel window of a block's own texture (like breaking
// debris in the classic games); plain ones are flat-coloured squares (sparks, dust, crits). Points sprites,
// gravity, ground bounce, fade by shrinking, lit by the time of day.
export class Particles {
  constructor(scene) {
    this.max = 4000; this.n = 0;
    this.pos = new Float32Array(this.max * 3); this.col = new Float32Array(this.max * 3); this.uv = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3); this.life = new Float32Array(this.max); this.life0 = new Float32Array(this.max);
    this.size = new Float32Array(this.max); this.size0 = new Float32Array(this.max); this.grav = new Float32Array(this.max);
    this.lit = new Float32Array(this.max * 3).fill(1); this._lc = [0, 0, 0]; this._turn = 0;   // per-particle light (lightRGBAt), refreshed in turns
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1)); g.setAttribute('uvw', new THREE.BufferAttribute(this.uv, 3)); g.setAttribute('plit', new THREE.BufferAttribute(this.lit, 3));
    this.geo = g;
    this.u = { atlas: { value: null }, light: { value: 1 }, cols: { value: 32 }, rows: { value: 32 }, exposure: { value: 0.42 }, toneInline: { value: 0 } };   // main.js shares exposure / toneInline
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexColors: true, transparent: false, depthWrite: true,
      vertexShader: `attribute float size; attribute vec3 uvw; attribute vec3 plit; varying vec3 vC; varying vec3 vUv; varying vec3 vLit;
        void main(){ vC = color; vUv = uvw; vLit = plit; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * 520.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D atlas; uniform float light, cols, rows; varying vec3 vC; varying vec3 vUv; varying vec3 vLit; ${TONE_GLSL}
        void main(){
          vec3 c = vC;
          if (vUv.z > 1.5) { gl_FragColor = vec4(ewOut(vC), 1.0); return; }   // emissive (fireflies, embers, sparks)
          if (vUv.z > 0.5) {                                   // a chip of the block's texture: 4x4 texels
            vec2 t = (vUv.xy + floor(gl_PointCoord * 4.0) / 16.0 + vec2(0.0, 0.0)) ;
            vec4 tx = texture2D(atlas, vec2(t.x / cols, 1.0 - t.y / rows));
            if (tx.a < 0.3) discard;
            c = tx.rgb * vC;
          }
          gl_FragColor = vec4(ewOut(c * vLit), 1.0);   // the light field where the particle is (warm by a torch, dark in the dark)
        }`,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false;
    scene.add(this.points);
    this.world = null;
  }
  setAtlas(tex, cols, rows = cols) { this.u.atlas.value = tex; this.u.cols.value = cols; this.u.rows.value = rows; }
  // flags: 1 = emissive (own light, HDR colour), 2 = drifts with the wind and flutters (leaves, petals, snow, ash),
  // 4 = ambient (ambientfx.js: kept out of reach of the eye, counted against the ambient cap)
  add(x, y, z, vx, vy, vz, c, life, size, chip, grav = 0.4, flags = 0) {
    if (this.n >= this.max) return;
    const i = this.n++, j = i * 3;
    (this.flag ||= new Uint8Array(this.max))[i] = flags;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = c.r; this.col[j + 1] = c.g; this.col[j + 2] = c.b;
    if (chip) { this.uv[j] = chip[0]; this.uv[j + 1] = chip[1]; this.uv[j + 2] = 1; } else this.uv[j + 2] = flags & 1 ? 2 : 0;
    if (this.world?.uniforms) { lightRGBAt(this.world, x, y, z, this._lc); this.lit[j] = this._lc[0]; this.lit[j + 1] = this._lc[1]; this.lit[j + 2] = this._lc[2]; }
    this.life[i] = this.life0[i] = life; this.size[i] = this.size0[i] = size; this.grav[i] = grav;
  }
  // tile = atlas tile index of the block's face; chips fly from the whole block (break) or from the hit face (dig)
  chips(x, y, z, tile, cols, n, face, tint = 1) {
    const tc = tile % cols, tr = Math.floor(tile / cols), c = new THREE.Color(tint, tint, tint);
    for (let k = 0; k < n; k++) {
      const chip = [tc + ((Math.random() * 12) | 0) / 16, tr + ((Math.random() * 12) | 0) / 16];
      let px = x + Math.random(), py = y + Math.random(), pz = z + Math.random();
      if (face) { px = x + 0.5 + face[0] * 0.55 + (face[0] ? 0 : Math.random() - 0.5); py = y + 0.5 + face[1] * 0.55 + (face[1] ? 0 : Math.random() - 0.5); pz = z + 0.5 + face[2] * 0.55 + (face[2] ? 0 : Math.random() - 0.5); }
      const sp = face ? 0.05 : 0.12;
      this.add(px, py, pz, (Math.random() - 0.5) * sp * 2 + (face ? face[0] * 0.04 : 0), Math.random() * sp * 1.6 + 0.04, (Math.random() - 0.5) * sp * 2 + (face ? face[2] * 0.04 : 0),
        c, 0.5 + Math.random() * 0.6, 0.11 + Math.random() * 0.06, chip, 0.9);
    }
  }
  blockBreak(x, y, z, colors) {   // legacy: flat colours
    for (let k = 0; k < 24; k++) {
      const c = colors[(Math.random() * colors.length) | 0];
      this.add(x + Math.random(), y + Math.random(), z + Math.random(), (Math.random() - 0.5) * 0.12, Math.random() * 0.15, (Math.random() - 0.5) * 0.12, c, 0.5 + Math.random() * 0.5, 0.09, null, 0.9);
    }
  }
  burst(x, y, z, color, n = 12, speed = 0.15) {
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const v = c.clone().multiplyScalar(0.7 + Math.random() * 0.5);
      this.add(x + (Math.random() - 0.5) * 0.6, y + (Math.random() - 0.5) * 0.6, z + (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * speed * 2, Math.random() * speed * 2, (Math.random() - 0.5) * speed * 2, v, 0.6 + Math.random() * 0.6, 0.07 + Math.random() * 0.05);
    }
  }
  dust(x, y, z, tile, cols, n = 6) { this.chips(x - 0.5, y - 0.5, z - 0.5, tile, cols, n, null, 0.85); }
  crit(x, y, z) { const c = new THREE.Color(2, 1.8, 1.1); for (let k = 0; k < 16; k++) this.add(x, y, z, (Math.random() - 0.5) * 0.3, Math.random() * 0.24, (Math.random() - 0.5) * 0.3, c, 0.5, 0.07, null, 0.25, 1); }   // crit stars: bright, emissive
  // soft blocks (dirt, sand, gravel, leaves, wool): a small dust puff in the block's own colour
  puff(x, y, z, tile, cols, n = 8) {
    const tc = tile % cols, tr = Math.floor(tile / cols), c = new THREE.Color(0.8, 0.8, 0.8);
    for (let k = 0; k < n; k++) this.add(x + 0.5 + (Math.random() - 0.5) * 0.9, y + 0.3 + Math.random() * 0.5, z + 0.5 + (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.04, 0.01 + Math.random() * 0.02, (Math.random() - 0.5) * 0.04, c, 0.7 + Math.random() * 0.5, 0.16 + Math.random() * 0.08, [tc + 0.4, tr + 0.4], -0.02);
  }
  // pickaxe on stone or metal: a few hot sparks off the hit face (emissive, gravity, short)
  sparks(x, y, z, face, n = 5) {
    const c = new THREE.Color(2.2, 1.3, 0.5);
    for (let k = 0; k < n; k++) this.add(x, y, z, (Math.random() - 0.5) * 0.14 + (face?.[0] || 0) * 0.08, Math.random() * 0.12 + 0.04, (Math.random() - 0.5) * 0.14 + (face?.[2] || 0) * 0.08, c, 0.25 + Math.random() * 0.2, 0.03, null, 0.9, 1);
  }
  // melee: small knockback chips off the mob, away from the hitter
  knock(x, y, z, dx, dz, n = 6) {
    const c = new THREE.Color(0.75, 0.12, 0.1);
    for (let k = 0; k < n; k++) this.add(x + (Math.random() - 0.5) * 0.3, y + (Math.random() - 0.5) * 0.3, z + (Math.random() - 0.5) * 0.3, dx * 0.08 + (Math.random() - 0.5) * 0.06, Math.random() * 0.1, dz * 0.08 + (Math.random() - 0.5) * 0.06, c, 0.35 + Math.random() * 0.2, 0.05, null, 0.9);
  }
  // sword sweep: a pale arc of motes in front of the player
  sweep(x, y, z, yaw) {
    const c = new THREE.Color(1.6, 1.6, 1.5);
    for (let k = 0; k < 16; k++) { const a = yaw + (k / 15 - 0.5) * 1.8, fx = -Math.sin(a), fz = -Math.cos(a); this.add(x + fx * 1.6, y, z + fz * 1.6, fx * 0.02, 0, fz * 0.02, c, 0.22, 0.07, null, 0, 1); }
  }
  smoke(x, y, z) { const v = 0.25 + Math.random() * 0.2; this.add(x, y, z, (Math.random() - 0.5) * 0.01, 0.025, (Math.random() - 0.5) * 0.01, new THREE.Color(v, v, v), 1.4, 0.08, null, -0.05); }
  spark(x, y, z, color) {
    this.add(x, y, z, (Math.random() - 0.5) * 0.03, 0.04 + Math.random() * 0.03, (Math.random() - 0.5) * 0.03, new THREE.Color(color), 0.6, 0.05, null, 0.1);
  }
  update(dt) {
    if (!this.n && !this._n) return;
    const w = this.world, step = dt * 20;
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const last = --this.n;
        for (const arr of [this.pos, this.vel, this.col, this.uv, this.lit]) { arr[i * 3] = arr[last * 3]; arr[i * 3 + 1] = arr[last * 3 + 1]; arr[i * 3 + 2] = arr[last * 3 + 2]; }
        if (this.flag) this.flag[i] = this.flag[last];
        this.life[i] = this.life[last]; this.life0[i] = this.life0[last]; this.size[i] = this.size[last]; this.size0[i] = this.size0[last]; this.grav[i] = this.grav[last]; i--; continue;
      }
      const j = i * 3;
      this.vel[j + 1] -= dt * this.grav[i];
      if (this.flag && this.flag[i] & 4 && this.nearKill) {   // ambient (flag 4): gone once it drifts within reach of the eye
        const K = this.nearKill, ex = this.pos[j] - K.x, ey = this.pos[j + 1] - K.y, ez = this.pos[j + 2] - K.z, D = this.nearKillD || 2.4;
        if (ex * ex + ey * ey + ez * ez < D * D) this.life[i] = Math.min(this.life[i], 0.001);
      }
      if (this.flag && this.flag[i] & 2) {   // wind drift + flutter (the grass wind field, grass.js)
        const W = this.wind, ph = i * 1.7 + this.life[i] * 3.1;
        this.vel[j] += ((W ? W.x * W.s : 0.02) * 0.05 + Math.sin(ph) * 0.012 - this.vel[j]) * Math.min(1, dt * 2);
        this.vel[j + 2] += ((W ? W.z * W.s : 0.01) * 0.05 + Math.cos(ph * 1.3) * 0.012 - this.vel[j + 2]) * Math.min(1, dt * 2);
        this.vel[j + 1] = Math.max(this.vel[j + 1], -0.035);   // terminal speed: they float down
      }
      let nx = this.pos[j] + this.vel[j] * step, ny = this.pos[j + 1] + this.vel[j + 1] * step, nz = this.pos[j + 2] + this.vel[j + 2] * step;
      // chips land on blocks and slide to a stop instead of falling through the world
      if (w && this.grav[i] > 0.5) {
        const b = w.get(nx, ny, nz);
        if (b > 0 && w.def(nx, ny, nz).solid) { ny = this.pos[j + 1]; this.vel[j + 1] = this.vel[j + 1] < -0.05 ? -this.vel[j + 1] * 0.3 : 0; this.vel[j] *= 0.6; this.vel[j + 2] *= 0.6; if (w.get(nx, this.pos[j + 1], nz) > 0 && w.def(nx, this.pos[j + 1], nz).solid) { nx = this.pos[j]; nz = this.pos[j + 2]; } }
      }
      this.pos[j] = nx; this.pos[j + 1] = ny; this.pos[j + 2] = nz;
      if (w?.uniforms && ((i + this._turn) & 7) === 0) { lightRGBAt(w, nx, ny, nz, this._lc); this.lit[j] = this._lc[0]; this.lit[j + 1] = this._lc[1]; this.lit[j + 2] = this._lc[2]; }   // 1/8 per frame
      const f = this.life[i] / this.life0[i];
      this.size[i] = this.size0[i] * (f < 0.3 ? f / 0.3 : 1);    // shrink away at the end, like the classic chips
    }
    // upload only the live particles (the buffers hold 4000; re-sending all of them every frame cost ~160 KB/frame)
    const n = this.n; if (!n && !this._n) return;
    this.geo.setDrawRange(0, n); this._n = n;
    if (!n) return;
    this._turn = (this._turn + 1) & 7;
    for (const k of ['position', 'color', 'size', 'uvw', 'plit']) { const a = this.geo.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
}
