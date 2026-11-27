// Final look: sun shafts (screen-space light scattering), a near-neutral grade (subtle dusk warmth and night
// coolness only, so the pixel palette reads as painted), a soft shoulder above white and a light vignette.
// Nothing in the grade depends on the adaptive quality level, so colours never jump when it changes (its effects
// tier only lowers the god-ray taps and switches bloom off). One full-screen pass after bloom. The bloom's own full-screen additive blend is
// folded into this pass (it re-read and re-wrote the whole scene target, costly on tiled GPUs like the M1).
import * as THREE from '../vendor/three.module.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from '../vendor/jsm/postprocessing/Pass.js';

// Colour pipeline (one rule for every pass): every colour is a display value (sRGB-encoded, as painted) and is
// used raw. Textures are sampled raw (CanvasTexture, no colour space), light is a plain multiplier in that same
// space (classic block-game lighting: full daylight on a top face = the texture exactly, = the inventory icon),
// the renderer writes raw (outputColorSpace Linear = no encode), and the grade below is the only curve.
// three.js would otherwise linearise every hex colour (material.color = 0xd8a27a, light colours, particle
// colours) and never re-encode it, so hand, mobs and sparks came out darker and more saturated than painted.
// Set here at import, before the game builds any material.
THREE.ColorManagement.enabled = false;

// Glow: a cheap bloom in 5 tiny passes (dual-filter downsample chain), replacing UnrealBloomPass, which drew
// 13 passes a frame (1 threshold, 10 blurs, composite, full-screen blend) and measured 77-90% of the GPU
// frame on Leif's M1 (v0.4-v0.6 samples, pass 's'). Every render-target switch costs a tile flush on Apple
// GPUs, so the pass count matters more than the pixel count.
//   A0 = bright parts at 1/4 res (16 taps, threshold per tap), A1..A3 = 1/8, 1/16, 1/32 (5-tap dual filter),
//   U  = A0 + tent-upsampled A1..A3 at 1/4 res, weighted like the old mips; the grade pass adds U.
const FSV = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const EXTRACT = `uniform sampler2D src; uniform vec2 ts; uniform float threshold; varying vec2 vUv;
// only the light above the threshold glows (soft knee): lit snow, sand and clouds at 1.0 add nothing, so the
// glow never lays a grey veil over the scene; emissive blocks, the sun and lava (above 1.0) do
vec3 b(vec2 o){ vec3 c = texture2D(src, vUv + o * ts).rgb; float l = dot(c, vec3(0.299, 0.587, 0.114)); float k = max(l - threshold, 0.0); return c * (k * k / (k + 0.08)) / max(l, 1e-3); }
void main(){ gl_FragColor = vec4((b(vec2(-1.0,-1.0)) + b(vec2(1.0,-1.0)) + b(vec2(-1.0,1.0)) + b(vec2(1.0,1.0))) * 0.25, 1.0); }`;
const DOWN = `uniform sampler2D src; uniform vec2 ts; varying vec2 vUv;
void main(){ vec3 c = texture2D(src, vUv).rgb * 4.0 + texture2D(src, vUv + vec2(-ts.x, -ts.y)).rgb + texture2D(src, vUv + vec2(ts.x, -ts.y)).rgb
  + texture2D(src, vUv + vec2(-ts.x, ts.y)).rgb + texture2D(src, vUv + vec2(ts.x, ts.y)).rgb; gl_FragColor = vec4(c * 0.125, 1.0); }`;
const COMBINE = `uniform sampler2D a0, a1, a2, a3; uniform vec2 t1, t2, t3; uniform float strength; varying vec2 vUv;
vec3 tent(sampler2D t, vec2 s){ return (texture2D(t, vUv + vec2(-s.x, -s.y)).rgb + texture2D(t, vUv + vec2(s.x, -s.y)).rgb + texture2D(t, vUv + vec2(-s.x, s.y)).rgb + texture2D(t, vUv + vec2(s.x, s.y)).rgb) * 0.25; }
void main(){ gl_FragColor = vec4(strength * (texture2D(a0, vUv).rgb * 0.7 + tent(a1, t1) * 0.65 + tent(a2, t2) * 0.6 + tent(a3, t3) * 1.0), 1.0); }`;

export class Glow extends Pass {
  constructor(strength = 0.5, threshold = 1.0) {
    super();
    // the threshold sits at full daylight white: nothing a lit texture can reach (<= 1.0) glows
    this.strength = strength; this.threshold = Math.max(1.0, threshold); this.needsSwap = false;
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rts = [rt(), rt(), rt(), rt()]; this.out = rt(); this.texture = this.out.texture;
    const mat = (f, u) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: FSV, fragmentShader: f, depthTest: false, depthWrite: false });
    this.extract = mat(EXTRACT, { src: { value: null }, ts: { value: new THREE.Vector2() }, threshold: { value: threshold } });
    this.down = [1, 2, 3].map(() => mat(DOWN, { src: { value: null }, ts: { value: new THREE.Vector2() } }));
    this.combine = mat(COMBINE, { a0: { value: this.rts[0].texture }, a1: { value: this.rts[1].texture }, a2: { value: this.rts[2].texture }, a3: { value: this.rts[3].texture },
      t1: { value: new THREE.Vector2() }, t2: { value: new THREE.Vector2() }, t3: { value: new THREE.Vector2() }, strength: { value: strength } });
    this.quad = new FullScreenQuad(null);
  }
  setSize(w, h) {
    this.extract.uniforms.ts.value.set(1 / w, 1 / h);
    for (let i = 0; i < 4; i++) this.rts[i].setSize(Math.max(1, Math.round(w / (4 << i))), Math.max(1, Math.round(h / (4 << i))));
    this.out.setSize(this.rts[0].width, this.rts[0].height);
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
    draw(this.extract, this.rts[0]);
    for (let i = 1; i < 4; i++) { this.down[i - 1].uniforms.src.value = this.rts[i - 1].texture; draw(this.down[i - 1], this.rts[i]); }
    this.combine.uniforms.strength.value = this.strength;
    draw(this.combine, this.out);
    renderer.autoClear = auto;
  }
  dispose() { for (const r of [...this.rts, this.out]) r.dispose(); this.quad.dispose(); }
}

// Look presets: multiplier on the lights (> mid grey) and on the shade; Classic is neutral with a tiny warmth.
export const LOOKS = {
  classic: { hi: [1.008, 1.0, 0.99], lo: [1.0, 1.0, 1.0] },
  warm: { hi: [1.045, 1.0, 0.93], lo: [1.03, 0.99, 0.95] },
  cold: { hi: [0.97, 1.0, 1.04], lo: [0.95, 0.99, 1.06] },
};
const GRADE = {
  uniforms: {
    tDiffuse: { value: null }, sunUV: { value: new THREE.Vector2(0.5, 0.5) }, sunOn: { value: 0 }, sunTint: { value: new THREE.Color(1, 0.85, 0.6) },
    shafts: { value: 0.25 }, warm: { value: new THREE.Color(1, 1, 1) }, cool: { value: new THREE.Color(1, 1, 1) },
    vignette: { value: 0.12 }, aspect: { value: 1.7 }, underwater: { value: 0 },
    tBloom: { value: null }, bloomOn: { value: 0 }, rays: { value: 12 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
uniform sampler2D tDiffuse, tBloom; uniform vec2 sunUV; uniform float sunOn, shafts, vignette, aspect, underwater, bloomOn, rays;
uniform vec3 sunTint, warm, cool;
varying vec2 vUv;
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  if (bloomOn > 0.5) c += texture2D(tBloom, vUv).rgb;
  // god rays: march toward the sun and gather the bright sky that leaks between leaves, peaks and clouds
  if (sunOn > 0.01) {
    // rays = taps (12, or 6 on the effects tier / mobile): the same 12-step reach and falloff either way, and the
    // sum is weight-normalised (0.598 = sum of 0.9^i over 12 taps / 12), so fewer taps only coarsen the shafts
    vec2 dir = (sunUV - vUv) / rays;
    vec2 p = vUv; float acc = 0.0, w = 1.0, ws = 0.0, k = pow(0.9, 12.0 / rays);
    for (int i = 0; i < 12; i++) {
      if (float(i) >= rays) break;
      p += dir;
      vec3 s = texture2D(tDiffuse, clamp(p, 0.0, 1.0)).rgb;
      acc += smoothstep(1.05, 1.4, luma(s)) * w;   // only the sun and its glow, not lit snow, sand or clouds (<= 1.0)
      ws += w; w *= k;
    }
    float fall = 1.0 - smoothstep(0.0, 0.9, length((vUv - sunUV) * vec2(aspect, 1.0)));
    c += sunTint * acc * (0.598 / ws) * shafts * sunOn * fall * 2.0;
  }
  // look: split tone, lights x warm, shade x cool (Post.update: look preset, dusk warmth, night coolness)
  c *= mix(cool, warm, smoothstep(0.1, 0.6, luma(c)));
  // shoulder on the brightest channel (hue kept): identity up to 0.93, then rolls off toward 1.0, so torch-lit
  // snow, sunset sand and lava keep their texel steps instead of clipping to flat white or flat orange
  float m = max(c.r, max(c.g, c.b));
  if (m > 0.93) c *= (0.93 + 0.07 * (1.0 - exp(-(m - 0.93) / 0.07))) / m;
  if (underwater > 0.5) c *= vec3(0.86, 0.96, 1.04);   // the fog does the murk; this only cools the shade a touch
  vec2 v = (vUv - 0.5) * vec2(aspect, 1.0);
  c *= 1.0 - vignette * smoothstep(0.45, 1.1, length(v));
  gl_FragColor = vec4(c, 1.0);
}`,
};
// JS mirror of the grade's colour part (split tone + shoulder) for node checks (bench colour check)
export function gradeJS(c, u) {
  const l = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114, t = Math.min(1, Math.max(0, (l - 0.1) / 0.5)), k = t * t * (3 - 2 * t);
  const w = u.warm.value, o = u.cool.value;
  c = [c[0] * (o.r + (w.r - o.r) * k), c[1] * (o.g + (w.g - o.g) * k), c[2] * (o.b + (w.b - o.b) * k)];
  const m = Math.max(...c);
  if (m > 0.93) c = c.map(v => v * (0.93 + 0.07 * (1 - Math.exp(-(m - 0.93) / 0.07))) / m);
  return c;
}

export class Post {
  // bloom: the glow pass ahead of this one (Glow, or an UnrealBloomPass whose last step, the additive blend onto
  // the scene, is skipped); its result is sampled here instead. One full-screen pass fewer.
  constructor(composer, bloom) {
    this.pass = new ShaderPass(GRADE); composer.addPass(this.pass); this.u = this.pass.uniforms;
    this.bloom = bloom; this._p = new THREE.Vector3(); this._f = new THREE.Vector3();
    this.look = 'classic';   // settings.look: classic | warm | cold
    if (bloom?.texture) this.u.tBloom.value = bloom.texture;
    else if (bloom?.blendMaterial) {       // UnrealBloomPass: skip its own blend, sample its composite here
      const q = bloom.fsQuad, r = q.render.bind(q);
      q.render = (renderer) => { if (q.material !== bloom.blendMaterial) r(renderer); };
      this.u.tBloom.value = bloom.renderTargetsHorizontal[0].texture;
    }
  }
  update(cam, sunDir, daylight, dim, underwater, aspect, sunTint) {
    const u = this.u;
    u.aspect.value = aspect; u.underwater.value = underwater ? 1 : 0;
    u.bloomOn.value = this.bloom && this.bloom.enabled ? 1 : 0;
    const p = this._p.copy(cam.position).addScaledVector(sunDir, 1000).project(cam);
    const facing = this._f.set(0, 0, -1).applyQuaternion(cam.quaternion).dot(sunDir);
    u.sunUV.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    u.sunOn.value = dim === 0 && facing > 0 && sunDir.y > -0.05 ? Math.min(1, facing * 1.5) * Math.min(1, (sunDir.y + 0.05) * 6) : 0;
    if (sunTint) u.sunTint.value.copy(sunTint);
    // realms keep their own mood through sky, fog and ambient light; the grade stays neutral there
    const dusk = dim === 0 && sunDir.y > -0.3 ? Math.max(0, 1 - Math.abs(sunDir.y) * 4) : 0;
    const night = dim === 0 ? Math.max(0, Math.min(1, (0.5 - daylight) / 0.3)) : 0;
    const L = LOOKS[this.look] || LOOKS.classic;
    u.warm.value.setRGB(L.hi[0] * (1 + 0.03 * dusk), L.hi[1], L.hi[2] * (1 - 0.04 * dusk));
    u.cool.value.setRGB(L.lo[0] * (1 - 0.04 * night), L.lo[1] * (1 - 0.01 * night), L.lo[2] * (1 + 0.05 * night));
  }
}

