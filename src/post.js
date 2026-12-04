// Final look (HDR): the scene renders LINEAR RADIANCE into a half-float target (no clamping anywhere before
// this pass). Glow takes only what is brighter than white after exposure; this one pass then adds glow and sun
// shafts, exposes (auto exposure: sky.js adapt), white-balances per biome and hour, tonemaps (ACES fit),
// encodes to sRGB and grades for film: lift / gamma / gain, a gentle S-curve, warm highlights / cool shadows,
// saturation with vibrance (skin- and wood-like hues protected), vignette. The adaptive quality level only
// lowers the shaft taps and switches glow off, so colours never jump. Phones without this pass finish the
// frame in each scene shader (sky.js TONE_GLSL ewOut).
import * as THREE from '../vendor/three.module.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from '../vendor/jsm/postprocessing/Pass.js';
import { TONE_GLSL } from './sky.js';
import { PXG } from './pxgrid.js';   // the internal pixel grid: big pixel in buffer pixels (BP)   // the AgX tonemap shared with the scene shaders

// three.js colour management stays ON: hex colours on materials, lights and particles are sRGB and become
// linear, like the textures (the atlas decodes sRGB in hardware, main.js).

// Glow: a cheap bloom in 5 tiny passes (dual-filter downsample chain), replacing UnrealBloomPass, which drew
// 13 passes a frame (1 threshold, 10 blurs, composite, full-screen blend) and measured 77-90% of the GPU
// frame on Leif's M1 (v0.4-v0.6 samples, pass 's'). Every render-target switch costs a tile flush on Apple
// GPUs, so the pass count matters more than the pixel count.
//   A0 = bright parts at 1/4 res (16 taps, threshold per tap), A1..A3 = 1/8, 1/16, 1/32 (5-tap dual filter),
//   U  = A0 + tent-upsampled A1..A3 at 1/4 res, weighted like the old mips; the grade pass adds U.
// cubic B-spline sampling from 4 bilinear taps (GPU Gems 2, ch. 20): smooth magnification of the glow levels
export const BICUBIC_GLSL = `vec3 bicubic(sampler2D t, vec2 uv, vec2 ts){
  vec2 p = uv / ts - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (i - 0.5 + w1 / g0) * ts, h1 = (i + 1.5 + w3 / g1) * ts;
  return (texture2D(t, vec2(h0.x, h0.y)).rgb * g0.x + texture2D(t, vec2(h1.x, h0.y)).rgb * g1.x) * g0.y
       + (texture2D(t, vec2(h0.x, h1.y)).rgb * g0.x + texture2D(t, vec2(h1.x, h1.y)).rgb * g1.x) * g1.y;
}`;
const FSV = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const EXTRACT = `uniform sampler2D src; uniform vec2 ts; uniform float threshold, exposure; varying vec2 vUv;
// HDR glow: only light brighter than white AFTER exposure (soft knee) glows - the sun, lava, torches up close,
// emissive blocks, sun glints on water; lit snow, sand and clouds stay out, so no grey veil. Output in radiance.
vec3 b(vec2 o){ vec3 c = texture2D(src, vUv + o * ts).rgb;
  // a NaN / Inf pixel (half-float overflow, a 0/0 in some shader) must not enter the chain: every downsample spreads it
  // and the glow came back as big black screen-aligned boxes (boot, over canopies)
  if (any(isnan(c)) || any(isinf(c)) || !(c.r == c.r && c.g == c.g && c.b == c.b) || max(c.r, max(c.g, c.b)) > 6e4) c = vec3(0.0);
  float l = dot(c, vec3(0.299, 0.587, 0.114)) * exposure; float k = max(l - threshold, 0.0); return c * (k * k / (k + 0.25)) / max(l, 1e-3); }
// Karis average (each tap weighted 1 / (1 + its exposed luma)): one hot pixel (a sun glint, a spark, a far torch
// covering 1-2 px) cannot dominate its block, so small highlights do not shimmer or pop as the camera moves
vec4 kw(vec3 c){ return vec4(c, 1.0) / (1.0 + dot(c, vec3(0.299, 0.587, 0.114)) * exposure); }
void main(){ vec4 s = kw(b(vec2(-1.0,-1.0))) + kw(b(vec2(1.0,-1.0))) + kw(b(vec2(-1.0,1.0))) + kw(b(vec2(1.0,1.0))); gl_FragColor = vec4(s.rgb / s.a, 1.0); }`;
const DOWN = `uniform sampler2D src; uniform vec2 ts; varying vec2 vUv;
void main(){ vec3 c = texture2D(src, vUv).rgb * 4.0 + texture2D(src, vUv + vec2(-ts.x, -ts.y)).rgb + texture2D(src, vUv + vec2(ts.x, -ts.y)).rgb
  + texture2D(src, vUv + vec2(-ts.x, ts.y)).rgb + texture2D(src, vUv + vec2(ts.x, ts.y)).rgb; gl_FragColor = vec4(c * 0.125, 1.0); }`;
// PRE (2026-11-30, rendering owner; Leif: "colour grade ... a quick math operation and can be heavily optimized ... bloom
// can be optimized a lot too"): ONE quarter-resolution pass reads the scene once, 16 texels per big pixel on the pixel-art
// lattice (anchored to the view direction, pxOff), and writes two targets at once (MRT):
//   0: the glow's bright pass (the old EXTRACT: four 2 x 2 means, soft-knee threshold, Karis-weighted), the chain's A0
//   1: the big pixel's mask-weighted mean colour, which the grade's pixel-art filter used to gather with 16 full-resolution
//      fetches per masked pixel (far view, water, particles: most of the screen); now one fetch
// The glow chain therefore lives on the big-pixel lattice too; the grade maps screen uv to it with b2 (scale, offset).
const PRE_V = `void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const PRE_F = `precision highp float;
#ifndef BP
#define BP 4
#endif
uniform sampler2D src; uniform float threshold, exposure; uniform vec2 pxOff;
layout(location = 0) out vec4 oGlow;
layout(location = 1) out vec4 oPx;
vec3 safe(vec3 c){ return (any(isnan(c)) || any(isinf(c)) || max(c.r, max(c.g, c.b)) > 6e4) ? vec3(0.0) : c; }
vec4 kw(vec3 c){ float l = dot(c, vec3(0.299, 0.587, 0.114)) * exposure, k = max(l - threshold, 0.0);
  c = c * (k * k / (k + 0.25)) / max(l, 1e-3); return vec4(c, 1.0) / (1.0 + dot(c, vec3(0.299, 0.587, 0.114)) * exposure); }
void main(){
  ivec2 sz = textureSize(src, 0), o = ivec2(pxOff), b = ivec2(gl_FragCoord.xy) * BP + o - 2 * BP;
  vec3 acc = vec3(0.0), q4[4] = vec3[4](vec3(0.0), vec3(0.0), vec3(0.0), vec3(0.0)); float ws = 0.0;
  for (int j = 0; j < BP; j++) for (int i = 0; i < BP; i++) {
    ivec2 tc = b + ivec2(i, j);
    vec4 q = texelFetch(src, clamp(tc, ivec2(0), sz - 1), 0); vec3 c = safe(q.rgb);
    if (tc.x >= 0 && tc.y >= 0 && tc.x < sz.x && tc.y < sz.y) {
      float w = 1.0 - clamp(q.a, 0.0, 1.0); acc += max(c, vec3(0.0)) * w; ws += w;
    }
    q4[(j * 2 / BP) * 2 + (i * 2 / BP)] += c;
  }
  float qn = 4.0 / float(BP * BP);
  vec4 g = kw(q4[0] * qn) + kw(q4[1] * qn) + kw(q4[2] * qn) + kw(q4[3] * qn);
  oGlow = vec4(g.rgb / g.a, 1.0);
  oPx = vec4(acc / max(ws, 1e-4), ws / float(BP * BP));
}`;
// COMBINE also gathers the sun shafts (god rays) here at quarter resolution from the bright-pass target: the
// grade used to march 12 full-resolution taps per pixel (the costliest part of it on a 2x display)
const COMBINE = `uniform sampler2D a0, a1, a2, a3; uniform vec2 t1, t2, t3; uniform float strength; varying vec2 vUv;
uniform vec2 sunUV; uniform float sunOn, shafts, rays, aspect, exposure; uniform vec3 sunTint; uniform vec4 b2;   // b2: screen uv -> the glow lattice's uv (PRE)
${BICUBIC_GLSL}
void main(){
  // the coarse levels upsample with a cubic B-spline (4 bilinear taps, C2 smooth): magnified 2-8x a tent showed
  // diamond-shaped steps around torches and lava at night; now every halo is a round, filmic falloff
  // subtle and wide (Leif 2026-11-29: "less noticeable and distracting"): the tight levels that put a halo on every lit edge
  // weigh little, the soft wide ones carry the glow
  vec3 c = strength * (texture2D(a0, vUv).rgb * 0.22 + bicubic(a1, vUv, t1) * 0.38 + bicubic(a2, vUv, t2) * 0.6 + bicubic(a3, vUv, t3) * 0.9);
  if (sunOn > 0.01) {
    vec2 sb = sunUV * b2.xy + b2.zw, dir = (sb - vUv) / rays, p = vUv; float acc = 0.0, w = 1.0, ws = 0.0, k = pow(0.9, 12.0 / rays);
    for (int i = 0; i < 12; i++) {
      if (float(i) >= rays) break;
      p += dir;
      acc += min(dot(texture2D(a0, clamp(p, 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114)) * exposure, 2.0) * w;
      ws += w; w *= k;
    }
    float fall = 1.0 - smoothstep(0.0, 0.9, length((vUv - sb) / b2.xy * vec2(aspect, 1.0)));
    c += sunTint * acc * (0.598 / ws) * shafts * sunOn * fall * 2.0;
  }
  gl_FragColor = vec4(c, 1.0);
}`;

export class Glow extends Pass {
  constructor(strength = 0.5, threshold = 1.0) {
    super();
    // the threshold sits at full daylight white: nothing a lit texture can reach (<= 1.0) glows
    this.strength = strength; this.threshold = Math.max(1.0, threshold); this.needsSwap = false;
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rts = [new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, count: 2 }), rt(), rt(), rt()]; this.out = rt();
    this.rts[0].textures[1].minFilter = this.rts[0].textures[1].magFilter = THREE.NearestFilter;   // MRT: [0] the glow's bright pass, [1] the big pixels' means (PRE)
    this.pxTex = this.rts[0].textures[1]; this.b2 = new THREE.Vector4(1, 1, 0, 0); this.size = new THREE.Vector2(1, 1); this.texture = this.out.texture; this.texel = new THREE.Vector2(1, 1);   // texel: the grade samples the glow bicubic
    const mat = (f, u) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: FSV, fragmentShader: f, depthTest: false, depthWrite: false });
    this.extract = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, defines: { BP: PXG.BP }, uniforms: { src: { value: null }, threshold: { value: threshold }, exposure: { value: 0.42 }, pxOff: { value: new THREE.Vector2() } },
      vertexShader: PRE_V, fragmentShader: PRE_F, depthTest: false, depthWrite: false });   // PRE: bright pass + big-pixel means in one read of the scene (main.js shares exposure, Post shares pxOff)
    this.down = [1, 2, 3].map(() => mat(DOWN, { src: { value: null }, ts: { value: new THREE.Vector2() } }));
    this.combine = mat(COMBINE, { a0: { value: this.rts[0].texture }, a1: { value: this.rts[1].texture }, a2: { value: this.rts[2].texture }, a3: { value: this.rts[3].texture },
      t1: { value: new THREE.Vector2() }, t2: { value: new THREE.Vector2() }, t3: { value: new THREE.Vector2() }, strength: { value: strength }, b2: { value: this.b2 } });
    this.quad = new FullScreenQuad(null);
  }
  setSize(w, h) {
    // the glow lattice = the big-pixel lattice: texel k covers buffer pixels BP k + o - 2 BP .. + BP - 1 (o = pxOff, 0 .. 2 BP - 1)
    const B = PXG.BP, W = Math.floor((w - 1 + 2 * B) / B) + 1, H = Math.floor((h - 1 + 2 * B) / B) + 1;
    this.size.set(w, h);
    for (let i = 0; i < 4; i++) this.rts[i].setSize(Math.max(1, Math.round(W / (1 << i))), Math.max(1, Math.round(H / (1 << i))));
    this.out.setSize(this.rts[0].width, this.rts[0].height); this.texel.set(1 / this.rts[0].width, 1 / this.rts[0].height);
    for (let i = 1; i < 4; i++) {
      const s = this.rts[i - 1], d = this.rts[i];
      this.down[i - 1].uniforms.ts.value.set(1 / s.width, 1 / s.height);
      this.combine.uniforms['t' + i].value.set(1 / d.width, 1 / d.height);
    }
  }
  render(renderer, writeBuffer, readBuffer) {
    const auto = renderer.autoClear; renderer.autoClear = false;
    const draw = (m, target) => { this.quad.material = m; renderer.setRenderTarget(target); this.quad.render(renderer); };
    this.extract.uniforms.src.value = readBuffer.texture; this.extract.uniforms.threshold.value = this.threshold;
    { const B = PXG.BP, W = this.rts[0].width, H = this.rts[0].height, o = this.extract.uniforms.pxOff.value;   // screen uv -> lattice uv (the grade and the shafts)
      this.b2.set(this.size.x / (B * W), this.size.y / (B * H), (2 * B - o.x) / (B * W), (2 * B - o.y) / (B * H)); }
    draw(this.extract, this.rts[0]);
    for (let i = 1; i < 4; i++) { this.down[i - 1].uniforms.src.value = this.rts[i - 1].texture; draw(this.down[i - 1], this.rts[i]); }
    this.combine.uniforms.strength.value = this.strength;
    draw(this.combine, this.out);
    renderer.autoClear = auto;
  }
  dispose() { for (const r of [...this.rts, this.out]) r.dispose(); this.quad.dispose(); }
}

// Look presets (white balance of highlights / shadows, linear) and the film grade.
// Look presets (Options: Look, plus Contrast / Saturation sliders that scale con / sat): split tone (hi = warm
// highlights, lo = teal-cool shadows, linear), saturation, S-curve strength, midtone detail factor (mid < 1 eases
// midtone contrast only, black and white points stay), vignette. Cinematic is the default (Leif 2026-11-27:
// "vibrant, high contrast and saturation, HDR all the way"; v0.26.0 values).
export const LOOKS = {
  // Leif 2026-11-29 11:2x: "increase saturation and contrast and the color depth... make it more cartoony and medieval dark fantasy" -> cinematic sat 1.06 -> 1.32, con 1.08 -> 1.22, no lifted blacks
  // ONE LOOK (Leif 2026-11-29): the film grade. hi / lo = split tone (warm highlights, teal shadows, linear, subtle), sat =
  // plain saturation, con = contrast exponent about middle grey (1 = neutral), lift = filmic black floor, vig = vignette.
  // The AgX tonemap (sky.js TONE_GLSL) does the highlight roll-off; the grade only shapes mood. Vivid / natural are
  // taste variants of the same chain; 'classic' (older saves) is the one look.
  // Art direction 2026-11-29 (README "Look"; Leif: "like the Minecraft movie ... dark fantasy ... a dream"): golden
  // highlights, deep blue-violet shadows, vibrance (vib: extra saturation for muted colours only) on a moderate
  // saturation so colour depth is rich without neon greens, a firm S about middle grey, true blacks, a soft vignette.
  // Leif 2026-11-29 14:0x: "the terrain and landscape colour correction looks like zero saturation... raw dark fantasy with amazing, deep colours": sat 1.14 -> 1.36, vibrance 0.5 -> 0.85, contrast 1.2 -> 1.24
  // Leif 2026-11-29 17:xx: "the colours and world need even more light and dark contrast and saturation and popping colours"
  // (and the arm looked too orange by day): con 1.24 -> 1.34, vibrance 0.85 -> 1.2 (muted colours gain, vivid ones do not),
  // plain saturation held at 1.36 and eased on skin / wood oranges in the grade (orangeK) so they never go orange
  cinematic: { hi: [1.07, 1.0, 0.88], lo: [0.84, 0.92, 1.18], sat: 1.36, vib: 1.2, con: 1.34, lift: 0.0, vig: 0.18 },   // vig: the old-reel overlay (oldfilm.js) adds its own gentle vignette
};
// ONE look (Leif 2026-11-29: "one look which is how the game looks, the one we work on"): every old name maps to it
LOOKS.classic = LOOKS.vivid = LOOKS.natural = LOOKS.warm = LOOKS.cold = LOOKS.cinematic;
// Biome palettes for the grade (blended by the biome around the player, sky.js biomeAir): white balance,
// saturation, contrast. Desert hot and bright, jungle saturated and humid, taiga cool and blue, swamp murky
// green, badlands orange-red, cherry soft pink, frozen crisp cyan. Unlisted biomes: neutral.
export const BIOME_GRADE = {
  desert: { wb: [1.07, 1.0, 0.86], sat: 1.12, con: 1.08, exp: 1.08 }, badlands: { wb: [1.1, 0.97, 0.84], sat: 1.2, con: 1.1, exp: 1.04 },
  wooded_badlands: { wb: [1.08, 0.98, 0.86], sat: 1.15, con: 1.08 }, eroded_badlands: { wb: [1.1, 0.97, 0.84], sat: 1.2, con: 1.1 },
  savanna: { wb: [1.06, 1.0, 0.88], sat: 1.06, con: 1.05, exp: 1.04 }, savanna_plateau: { wb: [1.06, 1.0, 0.88], sat: 1.06, con: 1.05 },
  rainforest: { wb: [0.98, 1.04, 0.94], sat: 1.28, con: 1.02 }, jungle: { wb: [0.98, 1.04, 0.94], sat: 1.28, con: 1.02 },
  sparse_jungle: { wb: [0.99, 1.03, 0.95], sat: 1.2 }, bamboo_thicket: { wb: [0.98, 1.05, 0.93], sat: 1.25 },
  pine_taiga: { wb: [0.94, 1.0, 1.08], sat: 0.95, con: 1.04 }, taiga: { wb: [0.94, 1.0, 1.08], sat: 0.95, con: 1.04 },
  old_growth_pine_taiga: { wb: [0.93, 1.0, 1.09], sat: 0.93, con: 1.05 }, old_growth_spruce_taiga: { wb: [0.93, 1.0, 1.09], sat: 0.93, con: 1.05 },
  snowy_taiga: { wb: [0.92, 0.99, 1.1], sat: 0.92, con: 1.06 }, fir_grove: { wb: [0.93, 1.0, 1.08], sat: 0.95, con: 1.05 },
  swamp: { wb: [0.97, 1.03, 0.9], sat: 0.96, con: 1.02, exp: 0.94 }, mangrove_swamp: { wb: [0.97, 1.04, 0.9], sat: 0.98, con: 1.02, exp: 0.94 },
  cherry_grove: { wb: [1.05, 0.97, 1.03], sat: 1.04, con: 0.97, exp: 1.04 },
  snowy_tundra: { wb: [0.92, 1.0, 1.1], sat: 1.05, con: 1.1 }, snowy_plains: { wb: [0.92, 1.0, 1.1], sat: 1.05, con: 1.1 },
  snowy_slopes: { wb: [0.92, 1.0, 1.1], sat: 1.05, con: 1.1 }, frozen_peaks: { wb: [0.9, 1.0, 1.12], sat: 1.08, con: 1.12 },
  frost_spires: { wb: [0.88, 1.0, 1.14], sat: 1.12, con: 1.12 }, ice_spikes: { wb: [0.88, 1.0, 1.14], sat: 1.12, con: 1.12 },
  frozen_ocean: { wb: [0.9, 1.0, 1.12], sat: 1.08, con: 1.08 }, frozen_river: { wb: [0.9, 1.0, 1.12], sat: 1.08, con: 1.08 },
  dark_forest: { wb: [0.96, 1.01, 1.03], sat: 1.06, con: 1.08, exp: 0.94 }, meadow: { wb: [1.03, 1.0, 0.96], sat: 1.1 },
  flower_forest: { wb: [1.02, 1.0, 0.98], sat: 1.15 }, plains: { wb: [1.03, 1.0, 0.95], sat: 1.08 }, sunflower_plains: { wb: [1.04, 1.0, 0.94], sat: 1.1 },
  mushroom_isles: { wb: [1.03, 0.97, 1.04], sat: 1.15 }, warm_ocean: { wb: [0.98, 1.02, 1.0], sat: 1.15 },
};
const GRADE = {
  uniforms: {
    tDiffuse: { value: null }, sunUV: { value: new THREE.Vector2(0.5, 0.5) }, sunOn: { value: 0 }, sunTint: { value: new THREE.Color(1, 0.85, 0.6) },
    shafts: { value: 0.25 }, warm: { value: new THREE.Color(1, 1, 1) }, cool: { value: new THREE.Color(1, 1, 1) }, wb: { value: new THREE.Color(1, 1, 1) },
    vignette: { value: 0.22 }, aspect: { value: 1.7 }, underwater: { value: 0 }, exposure: { value: 0.42 },
    sat: { value: 1.07 }, vib: { value: 0.0 }, nightG: { value: 0 }, chromaK: { value: 0 }, film: { value: 0.5 }, con: { value: 0.05 }, mid: { value: 0.8 }, lift: { value: 0.012 }, gain: { value: 1.0 }, gam: { value: 1.0 },
    tBloom: { value: null }, bloomOn: { value: 0 }, bloomTs: { value: new THREE.Vector2(1, 1) }, rays: { value: 12 },   // bloomTs: the glow's texel size (Glow.texel)
    portalT: { value: 0 }, time: { value: 0 },   // portal travel: 0..1 while the player stands in a portal (Post.portal)
    uwT: { value: 0 }, drip: { value: 0 }, dripSeed: { value: 0 },   // water builder: eased under-water amount; drops running down the lens after surfacing (0..1, decays)
    pxOn: { value: 1 },   // the shared pixel-art filter (pxArt below); ?pxpost=0 turns it off
    pxOff: { value: new THREE.Vector2(0, 0) },   // the big-pixel lattice's origin in buffer pixels (0 .. 2 BP - 1): anchored to the view direction (lod.js renderFar)
    pxT: { value: null }, pxPre: { value: 0 }, b2: { value: new THREE.Vector4(1, 1, 0, 0) },   // the big pixels' means from the glow's PRE pass (one fetch instead of BP x BP), screen uv -> glow-lattice uv
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
uniform sampler2D tDiffuse, tBloom; uniform vec2 bloomTs; uniform vec2 sunUV; uniform float sunOn, shafts, vignette, aspect, underwater, bloomOn, rays;   // exposure, toneInline: TONE_GLSL below
uniform float sat, vib, film, con, mid, lift, gain, gam, portalT, time, uwT, drip, dripSeed, nightG, chromaK, pxOn, pxPre; uniform vec2 pxOff; uniform sampler2D pxT; uniform vec4 b2;
#ifndef BP
#define BP 4
#endif
uniform vec3 sunTint, warm, cool, wb;
${BICUBIC_GLSL}
varying vec2 vUv;
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// water builder: the picture seen through water sways a little (two slow sines, stronger toward the edges); after
// surfacing, drops run down the lens: a few columns, each a lens that bends the picture and catches a highlight
vec2 waterLens(vec2 uv, inout float hl){
  if (uwT > 0.002) {
    vec2 e = (uv - 0.5) * vec2(aspect, 1.0); float r = length(e);
    uv += vec2(sin(uv.y * 9.0 + time * 1.7) * 0.6 + sin(uv.y * 23.0 - time * 2.9) * 0.4, sin(uv.x * 11.0 - time * 2.1) * 0.6 + cos(uv.x * 19.0 + time * 1.3) * 0.4) * 0.0035 * uwT * (0.5 + r);
  }
  if (drip > 0.002) {
    float cols = 14.0, cx = floor(uv.x * cols * aspect), fx = fract(uv.x * cols * aspect) - 0.5;
    float seed = h21(vec2(cx, dripSeed)), on = step(0.55, seed);
    float fall = (1.0 - drip) * (1.0 - drip) * (1.4 + seed * 1.2);   // the drop's head slides down as drip decays
    float head = 1.0 - fall * (0.6 + 0.4 * h21(vec2(cx, dripSeed + 3.0)));
    float w = 0.16 + 0.1 * seed, dy = uv.y - head;
    float body = on * (1.0 - smoothstep(0.0, w, abs(fx))) * (smoothstep(-0.03, 0.0, dy) * (1.0 - smoothstep(0.0, 0.45, dy)) * 0.6 + (1.0 - smoothstep(0.0, 0.05, abs(dy))));
    uv += vec2(fx, dy) * body * 0.06 * drip;
    hl += body * drip * 0.12;
  }
  return uv;
}
${TONE_GLSL}
// THE SHARED PIXEL-ART FILTER (Leif 2026-11-29 ~20:45: "all LOD stuff and mountains should be rendered with a similar or the
// same pixel-art filter effect as the sky is. And the water too. And particles. It makes it look like vibrant visuals").
// A screen-space filter on the already rendered image, never on textures. The scene target's ALPHA is the mask: 1 = crisp
// (near solid blocks, entities, the hand, the sky, which has its own grid), 0 = pixel art. Opaque and cutout chunk faces,
// grass, leaves and the sky write 1; the far view's composite (lod.js farQuad), the water (world.js mats.water), the
// particles (particles.js) and rain (rain.js) multiply it by (1 - their coverage), so a pixel is masked by how much of it
// they cover. Each masked pixel takes the average of the masked real pixels of its 4 x 4 block (an area filter: the
// anti-aliasing; the far view arrives already averaged, 8 x 8 beyond 900 blocks, lod/fartaa.js),
// then the sky's character (sky.js SKY_DOME_F): light in quarter-stop bands of the exposed image with a 4 x 4 ordered dither
// keyed to the big pixel, and a little extra colour. Crisp edges, one flat colour per big pixel.
float pxBay(ivec2 q){ q &= 3; int i = q.x + q.y * 4;
  return (float(i == 0 ? 0 : i == 1 ? 8 : i == 2 ? 2 : i == 3 ? 10 : i == 4 ? 12 : i == 5 ? 4 : i == 6 ? 14 : i == 7 ? 6 : i == 8 ? 3 : i == 9 ? 11 : i == 10 ? 1 : i == 11 ? 9 : i == 12 ? 15 : i == 13 ? 7 : i == 14 ? 13 : 5) + 0.5) / 16.0; }
// Leif ~21:45 (214356, 214540: "sometimes sharp and sometimes not", "not enough pixelation", "it shouldn't look blurry"):
// big pixels of 4 x 4 screen pixels on one fixed grid (the far view's own grid, lod/fartaa.js: its 8 x 8 blocks far away
// stay whole: their 4 x 4 quarters have the same mean, and the dither is keyed per 8 x 8), a pixel the mask touches at all
// takes its big pixel's flat colour (no partial mix: a hard edge), and its glow is read once per big pixel (bu) too
vec3 pxArt(vec3 c, vec2 uv, inout vec2 bu){
  ivec2 sz = textureSize(tDiffuse, 0), p = clamp(ivec2(uv * vec2(sz)), ivec2(0), sz - 1);
  float m = 1.0 - clamp(texelFetch(tDiffuse, p, 0).a, 0.0, 1.0);
  if (m < 0.004) return c;
  ivec2 o = ivec2(pxOff), k = (p - o + 2 * BP) / BP, b = k * BP + o - 2 * BP; vec3 a;   // the lattice the far view uses (anchored to the view direction: no crawl while turning)
  if (pxPre > 0.5) a = texelFetch(pxT, k, 0).rgb;   // the big pixel's mask-weighted mean, gathered once at quarter resolution (Glow PRE)
  else {
    vec3 acc = vec3(0.0); float ws = 0.0;
    for (int j = 0; j < BP; j++) for (int i = 0; i < BP; i++) {
      ivec2 tc = b + ivec2(i, j);
      if (tc.x < 0 || tc.y < 0 || tc.x >= sz.x || tc.y >= sz.y) continue;
      vec4 q = texelFetch(tDiffuse, tc, 0); float w = 1.0 - clamp(q.a, 0.0, 1.0);
      acc += max(q.rgb, vec3(0.0)) * w; ws += w;
    }
    a = acc / max(ws, 1e-4);
  }
  float l = dot(a, vec3(0.299, 0.587, 0.114));
  a = max(mix(vec3(l), a, 1.1), vec3(0.0));                                           // vibrant: a little more colour
  float L = log2(max(l * exposure, 1e-6));
  // fine dithered 1/12-stop bands (~6% step): keeps crisp big-pixel pixel art without harsh contour rings on distant seas/haze
  a *= exp2(floor(L * 12.0 + pxBay(k)) / 12.0 - L);
  bu = (vec2(b) + 0.5 * float(BP)) / vec2(sz);
  return a;
}
void main(){
  // portal travel (portalT > 0): the picture twists toward the centre and ripples outward, the colour channels pull
  // apart a little, and a violet veil closes in from the edges; all of it eases in and out with portalT
  vec2 suv = vUv; vec3 c;
  if (portalT > 0.001) {
    // restrained (Leif: mysterious, never goofy): a slow quarter-turn drift at most, a soft breathing ripple, a hair of colour pull
    vec2 dd = (vUv - 0.5) * vec2(aspect, 1.0); float r = length(dd), ang = atan(dd.y, dd.x) + portalT * 0.3 * (1.0 - smoothstep(0.0, 0.9, r)) * sin(time * 0.5);
    vec2 tw = vec2(cos(ang), sin(ang)) * r / vec2(aspect, 1.0) + 0.5;
    suv = tw + (vUv - 0.5) * sin(r * 9.0 - time * 2.2) * 0.004 * portalT;
    vec2 ca = (vUv - 0.5) * 0.004 * portalT;
    c = vec3(texture2D(tDiffuse, suv + ca).r, texture2D(tDiffuse, suv).g, texture2D(tDiffuse, suv - ca).b);
  } else if (uwT > 0.002 || drip > 0.002) { float hl = 0.0; suv = waterLens(vUv, hl); c = texture2D(tDiffuse, suv).rgb * (1.0 + hl); }   // water builder: sway under water, drops after surfacing
  else if (film > 0.001) {
    // old reel (src/oldfilm.js): a hair of lateral chromatic fringe, only toward the extreme edges (none in the centre:
    // the voxel picture stays crisp where you look)
    vec2 e = vUv - 0.5; float fr = film * 0.0028 * smoothstep(0.5, 0.75, length(e * vec2(aspect, 1.0)) / aspect * 1.2);
    c = fr > 1e-5 ? vec3(texture2D(tDiffuse, vUv - e * fr).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + e * fr).b) : texture2D(tDiffuse, vUv).rgb;
  }
  else c = texture2D(tDiffuse, vUv).rgb;                   // linear radiance, unclamped
  vec2 bu = suv;
  if (pxOn > 0.5) c = pxArt(c, suv, bu);                   // far view, water, particles as pixel art (alpha mask)
  if (bloomOn > 0.5) { vec3 bl = bicubic(tBloom, bu * b2.xy + b2.zw, bloomTs); c += bl + bl * vec3(0.2, 0.05, 0.0) * film; }   // + old-reel halation: highlights glow a little warm-red   // the quarter-res glow, B-spline magnified: no square steps
  // sun shafts arrive with the glow (Glow COMBINE, quarter resolution)
  c = max(c, vec3(0.0)) * exposure * wb;
  // split tone in linear light: shadows lean cool, highlights warm (look preset, dusk warmth, night coolness)
  float L = luma(c);
  c *= mix(cool, warm, smoothstep(0.03, 0.5, L));
  if (uwT > 0.002) { vec2 e = (vUv - 0.5) * vec2(aspect, 1.0); c *= mix(vec3(1.0), vec3(0.8, 0.95, 1.06) * (1.0 - 0.35 * smoothstep(0.45, 1.1, length(e))), uwT); }   // under water: cool cast, the edges of the mask darken (water builder)
  // AgX filmic tonemap (sky.js TONE_GLSL: hue-preserving highlights, no per-channel clip), then the film grade in
  // display-linear light: contrast about middle grey, saturation, lift (the look preset x the player's sliders)
  // vibrance (art direction, README "Look"): muted colours gain more saturation than already vivid ones, so greys and
  // stone pick up colour depth while lime grass and orange sunsets do not go neon
  // night builder (Leif 2026-11-29: "lighting things at night ... look very bad because of low contrast and badly saturated
  // colors"). Chroma keep: AgX greys saturated light (a torch pool at radiance 1.5 came out (219, 188, 139), orange-grey);
  // blend toward a ratio-preserving tone of the brightest channel, fading out in the shoulder so light cores still roll to
  // white. chromaK: a little by day, most at night (Post.update)
  vec3 tm = ewTone(c);
  if (chromaK > 0.001) { float m = max(c.r, max(c.g, c.b)), tmm = ewTone(vec3(m)).g;
    float warmth = smoothstep(0.15, 0.55, (c.r - c.b) / max(m, 1e-6));   // warm light only (torches, lanterns, fire, dusk): greens and moonlit blues keep AgX's natural roll (a full keep went neon on leaves)
    tm = mix(tm, c / max(m, 1e-6) * tmm, chromaK * warmth * (1.0 - smoothstep(0.55, 0.92, tmm))); }
  c = ewGradeP(tm, 1.0, con, 0.0);
  // night curve: a bounded S on the encoded luminance about a low pivot (sRGB ~0.13, under moonlit tops): moonlit tops and edges lift out of
  // the dark, shade sinks, highlights never clip; the colour rides along (ratio), so hue and chroma hold
  if (nightG > 0.001) { float l0 = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-6), e = pow(l0, 1.0 / 2.2), pv = 0.13, a = 1.0 + 0.32 * nightG;
    float e2 = e < pv ? pv * pow(e / pv, 1.0 + 0.45 * (a - 1.0)) : 1.0 - (1.0 - pv) * pow((1.0 - e) / (1.0 - pv), a);   // gentler below the pivot: AgX's toe already sinks the shade
    c *= pow(e2, 2.2) / l0; c = min(c, vec3(1.0)); }
  { float mx = max(c.r, max(c.g, c.b)), s0 = mx > 1e-4 ? (mx - min(c.r, min(c.g, c.b))) / mx : 0.0;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // skin and wood (warm oranges: r > g > b, g about 0.45-0.85 of r) keep a gentler saturation: deep greens, golds, blues
    // and reds pop, the arm and the planks never turn orange
    float og = mx > 1e-4 ? c.g / mx : 0.0, orangeK = step(c.b, c.g) * step(c.g, c.r) * smoothstep(0.35, 0.5, og) * (1.0 - smoothstep(0.78, 0.9, og)) * smoothstep(0.15, 0.35, s0);
    // foliage greens (green the strongest, red over blue: grass, leaves) keep a gentler saturation too: the boost turned the
    // new deep greens lime (tree builder / Leif 2026-11-29: "deep natural greens")
    float rg = mx > 1e-4 ? c.r / mx : 0.0, limeK = step(c.r, c.g) * step(c.b, c.g) * step(c.b, c.r) * smoothstep(0.3, 0.5, rg) * smoothstep(0.15, 0.35, s0);
    c = clamp(mix(vec3(l), c, sat * (1.0 + vib * (1.0 - s0) * (1.0 - s0)) * (1.0 - 0.22 * orangeK) * (1.0 - 0.2 * limeK)), 0.0, 1.0);   // (night: no extra saturation on top of the cinematic 1.36 / vib 0.85 - leaves went neon; the chroma keep and the night S carry it) (AgX's toe greys them)
    c = (c + lift * (1.0 - c)) * gain;
    c += nightG * vec3(0.0007, 0.0006, 0.0019) * (1.0 - c); }   // night blacks: deep, with a hint of blue-violet (~sRGB 9, 8, 15)
  // old reel bias (dark fantasy): shadows lean teal, highlights lean warm sepia; subtle, scaled by the Old Film amount
  if (film > 0.001) { float fl = dot(c, vec3(0.2126, 0.7152, 0.0722)); c *= mix(vec3(1.0), mix(vec3(0.96, 1.0, 1.04), vec3(1.04, 1.0, 0.93), smoothstep(0.04, 0.55, fl)), film * 0.7); }
  vec2 v = (vUv - 0.5) * vec2(aspect, 1.0);
  c *= 1.0 - vignette * smoothstep(0.4, 1.15, length(v));
  if (portalT > 0.001) { float r = length((vUv - 0.5) * vec2(aspect, 1.0)); c = mix(c, c * vec3(0.5, 0.42, 0.7) + vec3(0.02, 0.01, 0.05), portalT * smoothstep(0.3, 1.0, r) * 0.6); }   // a deep, soft veil closing in from the edges
  vec3 srgb = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  // 1-LSB interleaved gradient noise dither in 8-bit sRGB space: eliminates gradient banding across dark night & twilight skies
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(clamp(srgb + (ign - 0.5) / 255.0, 0.0, 1.0), 1.0);   // sRGB encode, the only clamp in the chain
}`,
};
// JS mirror of the grade's colour part (no shafts / bloom / vignette) for node checks: radiance in, display out
export function gradeJS(c, u) {
  const v = (k) => u[k].value, wb = v('wb'), w = v('warm'), o = v('cool'), e = v('exposure');
  c = [c[0] * e * wb.r, c[1] * e * wb.g, c[2] * e * wb.b];
  const L = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114, t = Math.min(1, Math.max(0, (L - 0.03) / 0.47)), k = t * t * (3 - 2 * t);
  c = [c[0] * (o.r + (w.r - o.r) * k), c[1] * (o.g + (w.g - o.g) * k), c[2] * (o.b + (w.b - o.b) * k)];
  const ck = u.chromaK ? v('chromaK') : 0, ng = u.nightG ? v('nightG') : 0;
  let tm = agxJS(c);
  if (ck > 0.001) { const m = Math.max(...c, 1e-6), tmm = agxJS([m, m, m])[1], q = Math.min(1, Math.max(0, (tmm - 0.55) / 0.37)), wq = Math.min(1, Math.max(0, ((c[0] - c[2]) / m - 0.15) / 0.4)), w = ck * wq * wq * (3 - 2 * wq) * (1 - q * q * (3 - 2 * q));
    tm = tm.map((x, i) => x + (c[i] / m * tmm - x) * w); }
  c = tm.map(x => Math.min(1, 0.18 * Math.pow(Math.max(0, x) / 0.18, v('con'))));
  if (ng > 0.001) { const l0 = Math.max(1e-6, c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722), e = Math.pow(l0, 1 / 2.2), pv = 0.13, a = 1 + 0.32 * ng;
    const e2 = e < pv ? pv * Math.pow(e / pv, 1 + 0.45 * (a - 1)) : 1 - (1 - pv) * Math.pow((1 - e) / (1 - pv), a); c = c.map(x => Math.min(1, x * Math.pow(e2, 2.2) / l0)); }
  const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, mx = Math.max(...c), s0 = mx > 1e-4 ? (mx - Math.min(...c)) / mx : 0;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, og = mx > 1e-4 ? c[1] / mx : 0;
  const orangeK = (c[2] <= c[1] && c[1] <= c[0] ? 1 : 0) * sm(0.35, 0.5, og) * (1 - sm(0.78, 0.9, og)) * sm(0.15, 0.35, s0);
  const rg = mx > 1e-4 ? c[0] / mx : 0, limeK = (c[0] <= c[1] && c[2] <= c[1] && c[2] <= c[0] ? 1 : 0) * sm(0.3, 0.5, rg) * sm(0.15, 0.35, s0);
  const kv = v('sat') * (1 + ((u.vib ? v('vib') : 0)) * (1 - s0) * (1 - s0)) * (1 - 0.22 * orangeK) * (1 - 0.2 * limeK), nb = [0.0007, 0.0006, 0.0019];
  c = c.map((x, i) => { const y = Math.min(1, Math.max(0, l + (x - l) * kv)), z = (y + v('lift') * (1 - y)) * v('gain'); return z + ng * nb[i] * (1 - z); });
  return c.map(x => Math.pow(Math.min(1, Math.max(0, x)), 1 / 2.2));
}
// JS mirror of TONE_GLSL ewTone (AgX): exposed linear radiance -> display-linear
export function agxJS(c) {
  const M = [0.842479062253094, 0.0784335999999992, 0.0792237451477643, 0.0423282422610123, 0.878468636469772, 0.0791661274605434, 0.0423756549057051, 0.0784336, 0.879142973793104];
  const I = [1.19687900512017, -0.0980208811401368, -0.0990297440797205, -0.0528968517574562, 1.15190312990417, -0.0989611768448433, -0.0529716355144438, -0.0980434501171241, 1.15107367264116];
  const mul = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  const sig = (x) => { const x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; };
  let x = mul(M, c.map(a => Math.max(a, 1e-6))).map(a => Math.min(1, Math.max(0, (Math.log2(a) + 12.47393) / 16.5))).map(sig);
  return mul(I, x).map(a => Math.pow(Math.min(1, Math.max(0, a)), 2.2));
}

export class Post {
  // bloom: the glow pass ahead of this one (Glow, or an UnrealBloomPass whose last step, the additive blend onto
  // the scene, is skipped); its result is sampled here instead. One full-screen pass fewer.
  constructor(composer, bloom) {
    this.pass = new ShaderPass(GRADE); this.pass.needsSwap = false; composer.addPass(this.pass); this.u = this.pass.uniforms;   // the grade draws to the canvas: no swap (the composer keeps one scene target, setMSAA)
    // no MSAA (Leif 2026-11-29: "instead of normal anti-aliasing we can simply render noisy details and features and terrain as
    // pixel art like the sky"): the scene target is single-sampled; the far view is pixel art at half resolution (lod.js
    // renderFar). 4x MSAA cost 4 colour + depth samples a pixel, a resolve, and the water copy's MSAA blit every frame
    this.setMSAA(composer, 0);
    this.u.pxOn.value = /[?&]pxpost=0(&|$)/.test(globalThis.location?.search || '') ? 0 : 1;
    this.bloom = bloom; this._p = new THREE.Vector3(); this._f = new THREE.Vector3();
    this.look = 'cinematic';   // settings.look: cinematic | vivid | natural | classic (+ userContrast / userSaturation)
    this.biome = { wb: [1, 1, 1], sat: 1, con: 1, exp: 1 };   // eased biome palette (update)
    if (bloom?.texture) { this.u.tBloom.value = bloom.texture; if (bloom.texel) this.u.bloomTs.value = bloom.texel; }
    this.pass.material.defines = Object.assign(this.pass.material.defines || {}, { BP: PXG.BP }); this.pass.material.needsUpdate = true;
    if (bloom?.pxTex) { this.u.pxT.value = bloom.pxTex; this.u.b2.value = bloom.b2; bloom.extract.uniforms.pxOff = this.u.pxOff; }   // one lattice origin (lod.js renderFar sets it)
    if (bloom?.combine) for (const k of ['sunUV', 'sunOn', 'shafts', 'rays', 'aspect', 'sunTint', 'exposure']) bloom.combine.uniforms[k] = this.u[k];   // shafts live in the glow pass
    else if (bloom?.blendMaterial) {       // UnrealBloomPass: skip its own blend, sample its composite here
      const q = bloom.fsQuad, r = q.render.bind(q);
      q.render = (renderer) => { if (q.material !== bloom.blendMaterial) r(renderer); };
      this.u.tBloom.value = bloom.renderTargetsHorizontal[0].texture;
    }
  }
  // The composer's ping-pong targets become multisampled (4x) half-float targets: the scene pass draws into tile memory
  // with MSAA and three resolves it when the glow pass reads the texture, so the composer path has the same smooth
  // edges as the straight-to-canvas path (Performance mode with the glow on). Cost on a tiled GPU: the resolve only.
  setMSAA(composer, samples = 4) {
    const old = composer.renderTarget1; if (!old || (composer._ewMSAA === samples)) return; composer._ewMSAA = samples;
    const w = old.width, h = old.height, mk = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, depthBuffer: true, stencilBuffer: false });
    // GPU memory (Leif's M1 2026-11-29: GPU out of memory showed as flat / white / black garbage in the near world): only ONE
    // target is ever drawn into. The scene pass renders into readBuffer, the glow reads it and keeps its own targets, the
    // grade (needsSwap off below) reads it and draws to the canvas, so the composer never swaps and writeBuffer is never
    // touched. It was a second full-size 4x MSAA half-float colour + depth pair (~215 MB at 2880 x 1556) that the old swap
    // after the grade alternated with the first, frame by frame. Now a 1 x 1 stand-in that never grows: the identical image.
    const b = mk(), a = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    a.setSize = () => {};
    a.texture.name = 'EffectComposer.rt1 (unused)'; b.texture.name = 'EffectComposer.rt2';
    composer.renderTarget1.dispose(); composer.renderTarget2.dispose();
    composer.renderTarget1 = a; composer.renderTarget2 = b; composer.writeBuffer = a; composer.readBuffer = b;
  }
  update(cam, sunDir, daylight, dim, underwater, aspect, sunTint, biome) {
    const u = this.u;
    // biome palette, eased over ~3 s so crossing a border fades the grade
    const g = (biome && BIOME_GRADE[biome]) || {}, b = this.biome, k = 0.02;
    for (let i = 0; i < 3; i++) b.wb[i] += ((g.wb ? g.wb[i] : 1) - b.wb[i]) * k;
    b.sat += ((g.sat ?? 1) - b.sat) * k; b.con += ((g.con ?? 1) - b.con) * k; b.exp += ((g.exp ?? 1) - b.exp) * k;
    u.wb.value.setRGB(b.wb[0] * b.exp, b.wb[1] * b.exp, b.wb[2] * b.exp);
    const LK = LOOKS[this.look] || LOOKS.cinematic, uc = this.userContrast ?? 1, us = this.userSaturation ?? 1;
    u.sat.value = LK.sat * b.sat * us; u.vib.value = LK.vib ?? 0; u.con.value = 1 + (LK.con * b.con - 1) * uc; u.lift.value = LK.lift ?? 0.004;   // contrast is an exponent about middle grey (1 = neutral)
    u.vignette.value = this.vignetteOn === false ? 0 : LK.vig; u.film.value = this.film ?? 0.5;   // film: Options "Old Film" (main.js applyGraphics)
    // fear (src/magic/dread.js sets post.fear 0..1): the colour drains and the edges close in; eased
    const fr = this._fear = (this._fear || 0) + ((this.fear || 0) - (this._fear || 0)) * 0.04;
    if (fr > 0.005) { u.sat.value *= 1 - 0.55 * fr; u.vignette.value = Math.max(u.vignette.value, 0.22) + 0.3 * fr; u.con.value += 0.08 * fr; }
    u.aspect.value = aspect; u.underwater.value = underwater ? 1 : 0;
    // water builder: eased under-water amount (the sway fades in over ~0.3 s); surfacing starts the lens drips (ambientfx
    // sets post.drip = 1 and a new seed), which run out over ~2 s
    u.uwT.value += ((underwater ? 1 : 0) - u.uwT.value) * 0.12; if (u.uwT.value < 0.002) u.uwT.value = 0;
    if (this.drip > 0) { u.drip.value = this.drip; u.dripSeed.value = this.dripSeed || 0; this.drip = Math.max(0, this.drip - 1 / 120); } else u.drip.value = 0;
    // portal travel: main.js sets post.portal = 1 while the player stands in a portal (0 otherwise); eased both ways
    // (or, with post.game set, read straight from the player's portal timer: 0..80 ticks standing in the gate)
    const pt = this.portal ?? (this.game?.player?.portalTime ? Math.min(1, this.game.player.portalTime / 40) : 0);
    u.portalT.value += (Math.min(1, Math.max(0, pt || 0)) - u.portalT.value) * 0.08; if (u.portalT.value < 0.002) u.portalT.value = 0;
    u.time.value = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    u.bloomOn.value = this.bloom && this.bloom.enabled ? 1 : 0; u.pxPre.value = u.bloomOn.value && this.bloom.pxTex ? 1 : 0;   // the big-pixel means come with the glow's PRE pass
    const p = this._p.copy(cam.position).addScaledVector(sunDir, 1000).project(cam);
    const facing = this._f.set(0, 0, -1).applyQuaternion(cam.quaternion).dot(sunDir);
    u.sunUV.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    u.sunOn.value = dim === 0 && facing > 0 && sunDir.y > -0.05 ? Math.min(1, facing * 1.5) * Math.min(1, (sunDir.y + 0.05) * 6) : 0;
    if (sunTint) u.sunTint.value.copy(sunTint);
    // realms keep their own mood through sky, fog and ambient light; the grade stays neutral there
    const dusk = dim === 0 && sunDir.y > -0.3 ? Math.max(0, 1 - Math.abs(sunDir.y) * 4) : 0;
    const night = dim === 0 ? Math.max(0, Math.min(1, (0.5 - daylight) / 0.25)) : 0;   // daylight floors at 0.25 (sky.js): full night there
    const L = LOOKS[this.look] || LOOKS.cinematic;
    { const nh = 0.7 * night;   // night: highlights go neutral (the warm split turned the moon cream; torches bring their own amber)
      u.warm.value.setRGB((L.hi[0] * (1 + 0.03 * dusk)) * (1 - nh) + nh, L.hi[1], (L.hi[2] * (1 - 0.04 * dusk)) * (1 - nh) + nh); }   // art director: the sky already paints dusk gold; the grade only nudges it
    u.cool.value.setRGB(L.lo[0] * (1 - 0.04 * night), L.lo[1] * (1 - 0.03 * night), L.lo[2] * (1 + 0.08 * night));   // night shade: deep blue-violet
    // night builder: the per-hour grade. nightG eases in through dusk (smoothstep of the night amount: no step at the
    // blue hour), chromaK keeps colour in saturated light (a little by day, most at night)
    const ng = night * night * (3 - 2 * night);
    u.nightG.value = this.nightGrade === false ? 0 : ng; u.chromaK.value = this.nightGrade === false ? 0 : 0.3 + 0.25 * ng;   // by day too: golds, sunsets and lamp light keep their depth (Leif: "amazing colours and deep colours")
  }
}

