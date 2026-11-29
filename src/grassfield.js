// GPU grass field (foliage builder, Leif 2026-11-28: "procedural real-time realistic stylized pixel grass with sprites
// facing the player like particles"; earlier "grass fuller, like John Lin's voxel engine", "grass growing out of bare
// grass blocks").
// No per-blade CPU work: the CPU only keeps a small surface map (one RGBA8 texel per world column (x, z) in a toroidal
// S x S window around the camera: the top ground block's height, its ground type, sky / block light above it, a
// 2-bit sun-contact shade, "a plant block stands here"), rebuilt one or two chunk columns per frame nearest first and
// when a block changes. Everything else is the vertex shader: the instance id picks a cell on one of three nested
// lattices around the camera (1/4, 1/2 and 1 block, growing with distance), the cell hashes into a blade (position jitter,
// sprite, mirror, scale, shade, phase), the surface texel places it on the ground and lights it, and a rank order over the
// fine lattice decides which blades exist at a given density (the coarse lattices are subsets of the fine one, so a
// blade never changes or jumps when its distance ring changes; it grows out of the ground as you approach).
// Sprites: 16 pixel-art blade shapes (tufts, tall grass, flowers) generated once into a 256 x 32 texture, cylinder
// billboards facing the camera that lean toward it when looked at from above, pixel-snapped (1/16 block) positions and
// sway, grey blades x the biome grass tint x a per-blade shade; flower heads keep their own colours (alpha 254, the
// atlas convention). Lit like the terrain: sky light^2, the key light where the sky is open times the contact shade, the
// cloud shadow cells, Vibrant's screen shadows when that path is on, torch light, root darkening, the same fog.
// Wind: gusts rolling along the wind plus per-blade flutter on the shared wind (grass.js). Pushers (player, mobs) bend
// the blades away and flatten them.
// Tiers (Options "Grass Field"): full = 3 lattices to 56 blocks (~34k instances, one draw), some = 2 lattices to 24
// blocks (~3.3k), off. Phones default to some, desktops to full.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, BY_NAME } from './blocks.js';
import { TONE_GLSL, CLOUD_FIELD } from './sky.js';

// ground types (surface texel B & 15): [block names, density multiplier, tint multiplier (over the biome tint), flowers allowed]
export const GROUND = [
  null,
  { names: ['grass', 'meadow_grass', 'lush_grass'], dens: 1, tint: [0.40, 0.70, 0.25], flowers: true, tall: true },
  { names: ['moss_block', 'moss_carpet', 'glow_moss', 'deep_moss', 'glowmoss_block'], dens: 0.7, tint: [0.30, 0.62, 0.30], flowers: false, tall: false, short: true },
  { names: ['podzol', 'coarse_dirt'], dens: 0.45, tint: [0.52, 0.56, 0.22], flowers: true, tall: true },
  { names: ['dirt', 'ashsoil'], dens: 0.12, tint: [0.50, 0.58, 0.26], flowers: false, tall: false },
  { names: ['mud', 'farmland'], dens: 0.22, tint: [0.44, 0.60, 0.30], flowers: false, tall: true },
  { names: ['snowy_grass'], dens: 0.10, tint: [0.62, 0.64, 0.50], flowers: false, tall: false, short: true },
];
const SPRITES = 16, SW = 16, SH = 32;   // atlas: 16 sprites of 16 x 32 texels, row 0 at the ground

// ---------- the sprite sheet: pixel-art blades, generated once (deterministic) ----------
export function bladeSheet() {
  const W = SPRITES * SW, data = new Uint8Array(W * SH * 4), ht = new Array(SPRITES).fill(0);
  let seed = 7331; const r = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const put = (s, x, y, v, a = 255) => { if (x < 0 || x > 15 || y < 0 || y >= SH) return; const o = ((y * W) + s * SW + x) * 4; data[o] = v[0]; data[o + 1] = v[1]; data[o + 2] = v[2]; data[o + 3] = a; ht[s] = Math.max(ht[s], y + 1); };
  const grey = (g) => [g, g, g];
  // one blade: a 1-px column from (x0, 0) rising h px, leaning `lean` px over its length with a curve, lighter to the tip
  const blade = (s, x0, h, lean, bright, wide = false, fork = false) => {
    for (let y = 0; y < h; y++) {
      const t = y / h, x = Math.round(x0 + lean * t * t);
      const v = Math.max(70, Math.min(240, Math.floor((120 + t * 105 + (r() - 0.5) * 20) * bright)));
      put(s, x, y, grey(v));
      if (wide && y < h * 0.45) put(s, x + (lean >= 0 ? 1 : -1), y, grey(Math.max(60, v - 25)));
      if (fork && y === h - 1) { put(s, x - 1, y, grey(Math.min(245, v + 10))); put(s, x + 1, y - 1, grey(v)); }
    }
  };
  // 0..7 grass tufts (bushy, thin, left lean, right lean, short, arched, forked, sparse)
  const tuftSpec = [
    { n: 12, h: [7, 15], lean: [-4, 4], wide: 0.5, spread: 12 }, { n: 8, h: [8, 16], lean: [-2, 2], wide: 0.25, spread: 8 }, { n: 10, h: [6, 13], lean: [-6, -1], wide: 0.4, spread: 10 },
    { n: 10, h: [6, 13], lean: [1, 6], wide: 0.4, spread: 10 }, { n: 11, h: [4, 9], lead: 0, lean: [-2, 2], wide: 0.6, spread: 12 }, { n: 9, h: [9, 14], lean: [-7, 7], wide: 0.3, spread: 8 },
    { n: 9, h: [8, 15], lean: [-3, 3], wide: 0.3, fork: true, spread: 10 }, { n: 7, h: [5, 12], lean: [-3, 3], wide: 0.2, spread: 12 },
  ];
  tuftSpec.forEach((sp, s) => {
    for (let b = 0; b < sp.n; b++) {
      // bases spread over the sprite, the tallest blades near the middle (a tuft, not a hedge)
      const x0 = 8 - sp.spread / 2 + Math.floor(r() * (sp.spread + 1)), mid = 1 - Math.abs(x0 - 7.5) / 8;
      const h = Math.max(3, Math.round(sp.h[0] + r() * (sp.h[1] - sp.h[0]) * (0.55 + 0.45 * mid))), lean = sp.lean[0] + r() * (sp.lean[1] - sp.lean[0]);
      blade(s, x0, h, lean * (0.5 + r() * 0.8) + (x0 - 7.5) * 0.25, 0.85 + r() * 0.3, r() < sp.wide, sp.fork && r() < 0.6);
    }
  });
  // 8, 9 tall grass: long blades with a pale seed head
  for (const s of [8, 9]) {
    for (let b = 0; b < 5; b++) {
      const x0 = 5 + Math.floor(r() * 6), h = 17 + Math.floor(r() * 10), lean = (r() - 0.5) * 8;
      blade(s, x0, h, lean, 0.9 + r() * 0.25, r() < 0.3);
      const tx = Math.round(x0 + lean), ty = h; for (let k = 0; k < 3; k++) put(s, tx + (k === 1 ? 0 : k === 0 ? -1 : 1), ty - k, grey(225 + k * 8));   // seed head
    }
  }
  // 10..15 flowers: a stem (tinted) and an untinted head (alpha 254)
  const head = (s, x, y, pat, cols) => pat.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') put(s, x + i - 1, y + (pat.length - 1 - j), cols[ch], 254); }));
  const flowers = [
    { pat: ['.W.', 'WYW', '.W.'], cols: { W: [222, 222, 205], Y: [235, 190, 60] } },                       // daisy
    { pat: ['RRR', 'RKR', '.R.'], cols: { R: [215, 45, 40], K: [40, 25, 30] } },                            // poppy
    { pat: ['.B.', 'BBB', '.B.'], cols: { B: [70, 110, 225] } },                                             // cornflower
    { pat: ['YYY', 'YYY', '.Y.'], cols: { Y: [250, 215, 50] } },                                             // dandelion
    { pat: ['.P.', 'PPP', 'PP.'], cols: { P: [225, 110, 190] } },                                            // clover
    { pat: ['.V.', 'V.V', '.V.', 'V.V'], cols: { V: [150, 90, 220] } },                                      // lavender
  ];
  flowers.forEach((f, k) => {
    const s = 10 + k, x0 = 7 + Math.floor(r() * 2), h = 8 + Math.floor(r() * 5), lean = (r() - 0.5) * 3;
    blade(s, x0, h, lean, 0.8);                                                                               // stem
    put(s, x0 - 1, 2 + Math.floor(r() * 2), grey(150)); put(s, x0 + 2, 3 + Math.floor(r() * 2), grey(165));   // two leaves
    head(s, Math.round(x0 + lean), h, f.pat, f.cols);
    for (let b = 0; b < 2; b++) blade(s, 3 + Math.floor(r() * 10), 4 + Math.floor(r() * 4), (r() - 0.5) * 3, 0.85);   // grass at the foot
  });
  return { data, w: W, h: SH, ht };
}

// ---------- shaders ----------
const VERT = `
uniform sampler2D surf; uniform float surfS, sFine, D0, gR, time, windStr, tilt;
uniform vec4 rings[3]; uniform float ringN;            // per lattice: spacing, half side (cells), chebyshev radius, first instance
uniform vec2 windDir; uniform vec4 push[8]; uniform float pushN;
uniform float sprH[16];                                  // sprite heights (px)
varying vec2 vUv; varying vec4 vL; varying vec3 vW; varying float vT; varying vec3 vVar; varying float vFog;
float h21(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main(){
  float id = float(gl_InstanceID);
  int r = 0; for (int k = 1; k < 3; k++) if (float(k) < ringN && id >= rings[k].w) r = k;
  vec4 R = rings[r];
  float s = R.x, side = R.y * 2.0, li = id - R.w;
  vec2 cc = floor(cameraPosition.xz / s) + vec2(mod(li, side), floor(li / side)) - R.y;   // lattice cell
  vec2 ctr = (cc + 0.5) * s, dxz = ctr - cameraPosition.xz;
  float cheb = max(abs(dxz.x), abs(dxz.y)), inner = r > 0 ? rings[r - 1].z : 0.0;
  vec2 fine = floor(cc * (s / sFine) + 0.5);            // the fine-lattice cell this blade belongs to (same blade from every ring)
  vec2 hp = mod(fine, 4096.0);
  float h1 = h21(hp), h2 = h21(hp + 17.3), h3 = h21(hp + 41.7), h4 = h21(hp + 93.1), h5 = h21(hp + 131.9);
  // rank of the fine cell inside its 4x4 block: 0 = the 1-block lattice, 1..3 the half-block one, 4..15 the rest;
  // a blade exists where rank + h < density(distance), so each coarser ring draws exactly the fine ring's survivors
  vec2 m4 = mod(fine, 4.0), m2 = mod(fine, 2.0);
  float rank;
  if (m4 == vec2(0.0)) rank = 0.0;
  else if (m2 == vec2(0.0)) rank = (m4.x > 1.5 ? 1.0 : 0.0) + (m4.y > 1.5 ? 2.0 : 0.0);   // 1, 2, 3
  else rank = 4.0 + h5 * 12.0;
  float th = rank + h3 * 0.5;                              // this blade's own threshold within its rank
  vec2 wp = (fine + vec2(h1, h2) * 0.85 + 0.075) * sFine;  // jittered inside the fine cell
  wp = floor(wp * 16.0 + 0.5) / 16.0;                        // pixel-snapped
  ivec2 ti = ivec2(mod(floor(wp), surfS));
  vec4 T = floor(texelFetch(surf, ti, 0) * 255.0 + 0.5);
  float type = mod(T.b, 16.0);
  float d = length(wp - cameraPosition.xz);
  // density per block by distance: D0 within 4 blocks, 4 at the first ring edge, 1 at the second (then the far ring is full)
  float dens = d < rings[0].z ? mix(D0, 4.0, smoothstep(4.0, rings[0].z, d)) : mix(4.0, 1.0, smoothstep(rings[0].z, ringN > 2.5 ? rings[1].z : rings[0].z + 8.0, d));
  const float DM[7] = float[7](0.0, 1.0, 0.7, 0.45, 0.12, 0.22, 0.10);
  float dm = DM[int(type)] * (T.b > 63.5 ? 0.5 : 1.0);     // fewer blades where a plant block already stands
  float grow = clamp((dens * dm - th) * 2.0, 0.0, 1.0);   // grows out of the ground as the density reaches this blade
  if (cheb < inner || cheb >= R.z || type < 0.5 || grow <= 0.0 || d > gR) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float ty = T.r * 256.0 + T.g - 32768.0 + 1.0;             // the blade's ground: the top face of the surface block
  if (abs(ty - cameraPosition.y) > 48.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // sprite: flowers on rank-0 cells in patches, tall grass on ranks 0..3, tufts elsewhere; moss / snow keep short tufts
  float pat1 = h21(floor(fine * sFine / 7.0) + 5.1), pat2 = h21(floor(fine * sFine / 5.0) + 9.7);
  float flowerOk = (type == 1.0 || type == 3.0) ? 1.0 : 0.0, tallOk = (type == 2.0 || type == 4.0 || type == 6.0) ? 0.0 : 1.0;
  float spr;
  if (rank < 0.5 && flowerOk > 0.5 && pat1 > 0.62 && h4 < 0.12) spr = 10.0 + floor(h21(floor(fine * sFine / 7.0) + 2.2) * 5.99);   // one flower kind per patch
  else if (rank < 3.5 && tallOk > 0.5 && pat2 > 0.7 && h4 < 0.45) spr = 8.0 + floor(h5 * 1.99);
  else spr = type == 2.0 || type == 6.0 ? (h4 < 0.5 ? 4.0 : 7.0) : floor(h4 * 7.99);
  float isFlower = spr > 9.5 ? 1.0 : 0.0, isTall = (spr > 7.5 && spr < 9.5) ? 1.0 : 0.0;
  float hpx = sprH[int(spr)];
  float scale = (0.625 + floor(h5 * 4.99) * 0.125) * (isFlower > 0.5 ? 0.8 : 1.0);   // 0.625 .. 1.125 in 1/8 steps: coherent pixel sizes
  float hgt = hpx / 16.0 * scale * grow, wid = scale;
  // wind: gusts rolling along the wind, flutter by the blade's phase; pushers bend and flatten
  float ph = h3 * 6.2832, w = position.y * position.y;
  float gust = 0.55 + 0.45 * sin(dot(wp, windDir) * 0.05 - time * 1.1 + sin(dot(wp, vec2(0.021, 0.034)) + time * 0.3) * 1.6);
  float sway = (sin(time * (1.4 + h1 * 1.1) + ph) * 0.35 + 0.65 * gust) * windStr * 0.33 * hgt * (isFlower > 0.5 ? 0.6 : 1.0);
  vec2 off = windDir * sway;
  float squash = 1.0;
  for (int k = 0; k < 8; k++) {
    if (float(k) >= pushN) break;
    vec4 P = push[k]; vec2 dp = wp - P.xz; float L = length(dp);
    if (L < P.w && abs(ty - P.y) < 1.6) { float f = 1.0 - L / P.w; off += dp / max(L, 0.05) * f * 0.5 * hgt; squash *= 1.0 - f * 0.4; }
  }
  off = floor(off * 16.0 + 0.5) / 16.0;                      // pixel steps
  hgt *= squash;
  vec2 toCam = cameraPosition.xz - wp; float dist = max(length(toCam), 1e-3); toCam /= dist;
  vec3 right = vec3(-toCam.y, 0.0, toCam.x);
  // seen from above the upright sprite would vanish: lean the top toward the camera by the view's steepness
  float down = clamp((cameraPosition.y - ty) / max(dist, 0.5) - 0.3, 0.0, 1.5) * tilt;
  vec3 base = vec3(wp.x, ty - 0.02, wp.y);
  vec3 pw = base + right * (position.x * wid) + vec3(off.x * w, position.y * hgt, off.y * w) + vec3(toCam.x, 0.0, toCam.y) * (down * hgt * w);
  vW = pw; vT = position.y;
  float sky = floor(T.a / 16.0) / 15.0, blk = mod(T.a, 16.0) / 15.0, shade = floor(mod(T.b, 64.0) / 16.0) / 3.0;
  vFog = 1.0 - smoothstep(gR * 0.7, gR, d);
  vL = vec4(sky, blk, shade, type);
  vVar = vec3(h2 - 0.5, isFlower, h4);
  vUv = vec2((spr + (h1 > 0.5 ? 1.0 - (position.x + 0.5) : position.x + 0.5)) / ${SPRITES}.0, position.y * hpx / ${SH}.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}`;
const FRAG = `
uniform sampler2D bladeTex, tintMap, cmask, shadowTex;
uniform vec3 skyLight, ambient, keyDir, keyRad, torchLight, fogColor; uniform float fogNear, fogFar, vibOn, shadowK; uniform vec2 shadowSize;
uniform float cshadow, cdrift, ccover, cy, stormHere;
uniform vec3 typeTint[7];
varying vec2 vUv; varying vec4 vL; varying vec3 vW; varying float vT; varying vec3 vVar; varying float vFog;
${TONE_GLSL}
${CLOUD_FIELD}
const int BAYER4[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayer4(vec2 fc){ ivec2 q = ivec2(fc) & 3; return (float(BAYER4[q.x + q.y * 4]) + 0.5) / 16.0; }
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
void main(){
  if (bayer4(gl_FragCoord.xy) > vFog) discard;                 // dithered distance fade (pixel art)
  vec4 t = texture2D(bladeTex, vUv);
  if (t.a < 0.3) discard;
  bool keep = abs(t.a * 255.0 - 254.0) < 0.5;                   // flower heads: painted colours
  vec3 tm = pow(texelFetch(tintMap, ivec2(mod(floor(vW.x), 1024.0), mod(floor(vW.z), 1024.0)), 0).rgb * 2.0, vec3(2.2));
  float dv = vVar.x;
  vec3 alb = keep ? t.rgb : t.rgb * typeTint[int(vL.w)] * tm * (1.0 + dv * 0.32) * vec3(1.0 + dv * 0.14, 1.0, 1.0 - dv * 0.12);
  alb *= mix(0.45, 1.0, vT);                                     // darker roots (the tuft shades itself)
  float sky = vL.x, b = vL.y * vL.y;
  float dist = distance(vW, cameraPosition);
  float sunVis = smoothstep(0.8, 1.0, sky) * vL.z;
  if (vibOn > 0.5 && dist < 60.0) sunVis = mix(vibShadow(dist), sunVis, smoothstep(48.0, 60.0, dist)) * smoothstep(0.05, 0.35, sky);
  if (cshadow > 0.0 && keyDir.y > 0.05 && vW.y < cy && dist < 160.0) {   // the cloud cell above this blade along the sun
    vec2 cp = vW.xz + keyDir.xz / keyDir.y * (cy - vW.y);
    if (cellDensity(cmask, floor(vec2(cp.x + cdrift, cp.y) / 12.0)) > ccover - stormHere * 0.42) sunVis *= 1.0 - cshadow;
  }
  vec3 light = skyLight * sky * sky + keyRad * 0.6 * max(keyDir.y, 0.15) * sunVis + torchLight * vec3(1.0, 0.66, 0.42) * b + ambient;
  // the key light through a translucent blade toward the sun: a warm rim
  if (!keep) light += keyRad * 0.25 * sunVis * pow(max(dot(normalize(vW - cameraPosition), keyDir), 0.0), 4.0) * vT;
  vec3 c = alb * light;
  float f = smoothstep(fogNear, fogFar, dist);
  gl_FragColor = vec4(ewOut(mix(c, fogColor, f)), 1.0);
}`;

// tiers: lattices [spacing, chebyshev radius], the field radius, the near density per block, the surface window
export const TIERS = {
  full: { rings: [[0.25, 12], [0.5, 28], [1, 56]], R: 56, D0: 14, S: 256 },
  some: { rings: [[0.5, 8], [1, 24]], R: 24, D0: 4, S: 128 },
  off: null,
};
export const defaultTier = (mobile) => (mobile ? 'some' : 'full');

export class GrassField {
  constructor(game) {
    this.game = game; this.tier = 'off'; this.active = false; this.stats = { instances: 0, scanMs: 0, cols: 0 };
    const wu = game.world.uniforms, gu = game.grass?.u;
    this.sheet = bladeSheet();
    const tex = new THREE.DataTexture(this.sheet.data, this.sheet.w, this.sheet.h, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
    this.S = 0; this.surf = null;
    this.u = {
      surf: { value: null }, surfS: { value: 256 }, sFine: { value: 0.25 }, D0: { value: 9 }, gR: { value: 56 }, tilt: { value: 0.6 },
      rings: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, ringN: { value: 3 },
      push: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, pushN: { value: 0 },
      sprH: { value: this.sheet.ht.map((h) => h) },
      bladeTex: { value: tex }, typeTint: { value: GROUND.map((g) => new THREE.Color(...(g ? g.tint : [1, 1, 1])).convertSRGBToLinear()) },
      time: wu.time, windStr: gu?.windStr || wu.windStr, windDir: gu?.windDir || wu.windDir,
      tintMap: wu.tintMap, skyLight: wu.skyLight, ambient: wu.ambient, keyDir: wu.keyDir, keyRad: wu.keyRad, torchLight: wu.torchLight,
      fogColor: wu.fogColor, fogNear: wu.fogNear, fogFar: wu.fogFar, exposure: wu.exposure, toneInline: wu.toneInline,
      vibOn: wu.vibOn, shadowK: wu.shadowK, shadowTex: wu.shadowTex, shadowSize: wu.shadowSize,
      cmask: wu.cmask, cshadow: wu.cshadow, cdrift: wu.cdrift, ccover: wu.ccover, cy: wu.cy, stormHere: wu.stormHere, cphase: wu.cphase, windOff: wu.windOff, stormBias: wu.stormBias,
    };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = 0; this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 0.5; this.mesh.name = 'grassfield'; this.mesh.visible = false;
    game.scene.add(this.mesh);
    this.type = new Uint8Array(65536); this.refreshIds();
    this.owner = new Map(); this.dirty = new Set(); this.queue = []; this.qi = 0; this._key = '';
    this.sunGen = 0; this._sunDir = new THREE.Vector3(0, 1, 0); this.stamp = new Map();
    game.world.blockListeners?.push((x, y, z) => { const k = (x >> 4) + ',' + (z >> 4); if (this.owner.has(k)) this.dirty.add(k); });
  }
  refreshIds() { this.type.fill(0); GROUND.forEach((g, i) => { if (g) for (const n of g.names) if (BY_NAME[n] !== undefined) this.type[BY_NAME[n]] = i; }); }
  setTier(tier) {
    if (tier === this.tier) return;
    const T = TIERS[tier] || null; this.tier = T ? tier : 'off'; this.active = !!T;
    if (!T) { this.mesh.visible = false; this.geo.instanceCount = 0; return; }
    let start = 0;
    T.rings.forEach(([s, r], i) => { const half = Math.ceil(r / s); this.u.rings.value[i].set(s, half, r, start); start += (half * 2) * (half * 2); });
    for (let i = T.rings.length; i < 3; i++) this.u.rings.value[i].set(1, 1, 1e9, start);
    this.u.ringN.value = T.rings.length; this.u.sFine.value = T.rings[0][0]; this.u.D0.value = T.D0; this.u.gR.value = T.R;
    this.geo.instanceCount = start; this.stats.instances = start; this.R = T.R;
    if (this.S !== T.S) {
      this.S = T.S; this.surfData = new Uint8Array(T.S * T.S * 4);
      this.surf?.dispose?.();
      this.surf = new THREE.DataTexture(this.surfData, T.S, T.S, THREE.RGBAFormat, THREE.UnsignedByteType);
      this.surf.magFilter = this.surf.minFilter = THREE.NearestFilter; this.surf.generateMipmaps = false; this.surf.needsUpdate = true;
      this.u.surf.value = this.surf; this.u.surfS.value = T.S;
      this.owner.clear(); this.stamp.clear(); this._key = '';
    }
  }
  // one chunk column into the surface window: the top ground block per (x, z) in the camera's height band
  scanColumn(cx, cz, py) {
    const w = this.game.world, c = w.chunks?.get?.(w.key(cx, cz)); if (!c || !c.secs) return false;
    const S = this.S, D = this.surfData, TY = this.type, kd = this.game.world.uniforms.keyDir.value;
    const yTop = Math.floor(py) + 40, yBot = Math.floor(py) - 40;
    const cys = [...c.secs.keys()].filter((cy) => cy * 16 <= yTop && cy * 16 + 15 >= yBot).sort((a, b) => b - a);
    const col = (lx, lz) => {
      // from the top down: the first solid cube with an open cell above it
      let above = -2;   // the cell above the one being looked at: -2 unknown (the band starts here)
      const open = (a) => a === 0 || (a > 0 && BLOCKS[a]?.shape === 'cross');
      for (const cy of cys) {
        const s = c.secs.get(cy);
        if (s.d === null) {   // a uniform section
          const id = s.id, def = BLOCKS[id];
          if (id > 0 && def?.solid && def.shape === 'cube' && open(above) && cy * 16 + 15 <= yTop) return [cy * 16 + 15, id, above];
          above = id; continue;
        }
        const y0 = Math.min(cy * 16 + 15, yTop), y1 = Math.max(cy * 16, yBot);
        for (let y = y0; y >= y1; y--) {
          const id = s.get(lx + (lz << 4) + ((y & 15) << 8));
          if (id > 0 && open(above)) { const def = BLOCKS[id]; if (def?.solid && def.shape === 'cube') return [y, id, above]; }
          above = id;
        }
      }
      return null;
    };
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      const x = cx * 16 + lx, z = cz * 16 + lz, o = (((z % S) + S) % S * S + ((x % S) + S) % S) * 4;
      const hit = col(lx, lz);
      let ty = 0;
      if (hit) {
        const [y, id, above] = hit; ty = TY[id];
        if (ty) {
          const v = w._light ? w._light(x, y + 1, z) : 0xF0, lit = v < 0 ? 0xF0 : v;
          // contact shade: march 6 steps of 0.75 blocks toward the sun from just above the ground
          let shade = 3;
          if (kd.y > 0.05) for (let i = 1; i <= 6; i++) {
            const bx = Math.floor(x + 0.5 + kd.x * i * 0.75), by = Math.floor(y + 1.1 + kd.y * i * 0.75), bz = Math.floor(z + 0.5 + kd.z * i * 0.75);
            const b = w.get(bx, by, bz); if (b > 0 && BLOCKS[b]?.solid && BLOCKS[b].shape === 'cube') { shade = i <= 2 ? 0 : i <= 4 ? 1 : 2; break; }
          }
          const yy = y + 32768;
          D[o] = (yy >> 8) & 255; D[o + 1] = yy & 255; D[o + 2] = ty | (shade << 4) | (above > 0 ? 64 : 0); D[o + 3] = lit;
        }
      }
      if (!ty) { D[o] = 0; D[o + 1] = 0; D[o + 2] = 0; D[o + 3] = 0; }
    }
    return true;
  }
  clearSlot(cx, cz) {
    const S = this.S, D = this.surfData;
    for (let lz = 0; lz < 16; lz++) { const z = cz * 16 + lz, row = ((z % S) + S) % S * S; for (let lx = 0; lx < 16; lx++) { const o = (row + (((cx * 16 + lx) % S) + S) % S) * 4; D[o] = D[o + 1] = D[o + 2] = D[o + 3] = 0; } }
  }
  slotKey(cx, cz) { const n = this.S >> 4; return (((cx % n) + n) % n) + ',' + (((cz % n) + n) % n); }
  // pushers: the player and the nearest mobs bend the blades away
  updatePushers() {
    const g = this.game, P = this.u.push.value, cam = g.camera.position; let n = 0;
    const add = (x, y, z, r) => { if (n < 8) P[n++].set(x, y, z, r); };
    const pp = g.player?.pos; if (pp) add(pp.x, pp.y, pp.z, 0.9);
    const cand = [];
    for (const list of [g.entities?.list, g.creatures?.list, g.animals?.list]) if (list) for (const e of list) { const p = e.pos; if (!p || e.dead) continue; const d = Math.hypot(p.x - cam.x, p.z - cam.z); if (d < 24) cand.push([d, p, e.w || e.r || 0.6]); }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, p, r] of cand) { if (n >= 8) break; add(p.x, p.y, p.z, Math.max(0.6, r + 0.3)); }
    this.u.pushN.value = n;
  }
  update(dt) {
    const g = this.game, cam = g.camera, w = g.world;
    const on = this.active && g.playing && !g.player?.headInWater;
    this.mesh.visible = on;
    if (!on) return;
    const t0 = performance.now();
    this.updatePushers();
    this.u.tilt.value = g.mobile ? 0.5 : 0.6;
    // the sun moved: the contact shades age out (rescanned at low priority, nearest first)
    const kd = w.uniforms.keyDir.value;
    if (kd.y > 0.05 && this._sunDir.dot(kd) < 0.996) { this._sunDir.copy(kd); this.sunGen++; }
    const pcx = Math.floor(cam.position.x / 16), pcz = Math.floor(cam.position.z / 16), rc = Math.ceil(this.R / 16) + 1;
    const key = pcx + ',' + pcz + ',' + w.dim;
    if (key !== this._key) {
      this._key = key; this.queue = []; this.qi = 0; this._missing = false; this._retryT = 0;
      for (let dz = -rc; dz <= rc; dz++) for (let dx = -rc; dx <= rc; dx++) this.queue.push([pcx + dx, pcz + dz]);
      this.queue.sort((a, b) => Math.hypot(a[0] - pcx, a[1] - pcz) - Math.hypot(b[0] - pcx, b[1] - pcz));
      // slots in range that still hold another chunk: cleared now (no grass from far away), scanned below
      let cleared = false;
      for (const [cx, cz] of this.queue) { const sk = this.slotKey(cx, cz), k = cx + ',' + cz; if (this.owner.get(sk) !== k && this.owner.has(sk)) { this.clearSlot(cx, cz); this.owner.delete(sk); cleared = true; } }
      if (cleared) this.surf.needsUpdate = true;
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
    if (done < per) {   // the sun moved since this column's scan: refresh one, nearest first
      for (const [cx, cz] of this.queue) { const k = cx + ',' + cz; if (this.owner.get(this.slotKey(cx, cz)) === k && (this.stamp.get(k) ?? -1) !== this.sunGen) { if (this.scanColumn(cx, cz, cam.position.y)) { this.stamp.set(k, this.sunGen); changed = true; } break; } }
    }
    if (changed) this.surf.needsUpdate = true;
    this.stats.cols = this.owner.size;
    this.stats.scanMs = this.stats.scanMs * 0.9 + (performance.now() - t0) * 0.1;
  }
}
