// Final look: sun shafts (screen-space light scattering), split-tone colour grade, gentle filmic curve,
// vibrance and vignette. One full-screen pass after bloom. The bloom's own full-screen additive blend is
// folded into this pass (it re-read and re-wrote the whole scene target, costly on tiled GPUs like the M1).
import * as THREE from '../vendor/three.module.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from '../vendor/jsm/postprocessing/Pass.js';

// Glow: a cheap bloom in 5 tiny passes (dual-filter downsample chain), replacing UnrealBloomPass, which drew
// 13 passes a frame (1 threshold, 10 blurs, composite, full-screen blend) and measured 77-90% of the GPU
// frame on Leif's M1 (v0.4-v0.6 samples, pass 's'). Every render-target switch costs a tile flush on Apple
// GPUs, so the pass count matters more than the pixel count.
//   A0 = bright parts at 1/4 res (16 taps, threshold per tap), A1..A3 = 1/8, 1/16, 1/32 (5-tap dual filter),
//   U  = A0 + tent-upsampled A1..A3 at 1/4 res, weighted like the old mips; the grade pass adds U.
const FSV = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const EXTRACT = `uniform sampler2D src; uniform vec2 ts; uniform float threshold; varying vec2 vUv;
vec3 b(vec2 o){ vec3 c = texture2D(src, vUv + o * ts).rgb; return c * smoothstep(threshold, threshold + 0.05, dot(c, vec3(0.299, 0.587, 0.114))); }
void main(){ gl_FragColor = vec4((b(vec2(-1.0,-1.0)) + b(vec2(1.0,-1.0)) + b(vec2(-1.0,1.0)) + b(vec2(1.0,1.0))) * 0.25, 1.0); }`;
const DOWN = `uniform sampler2D src; uniform vec2 ts; varying vec2 vUv;
void main(){ vec3 c = texture2D(src, vUv).rgb * 4.0 + texture2D(src, vUv + vec2(-ts.x, -ts.y)).rgb + texture2D(src, vUv + vec2(ts.x, -ts.y)).rgb
  + texture2D(src, vUv + vec2(-ts.x, ts.y)).rgb + texture2D(src, vUv + vec2(ts.x, ts.y)).rgb; gl_FragColor = vec4(c * 0.125, 1.0); }`;
const COMBINE = `uniform sampler2D a0, a1, a2, a3; uniform vec2 t1, t2, t3; uniform float strength; varying vec2 vUv;
vec3 tent(sampler2D t, vec2 s){ return (texture2D(t, vUv + vec2(-s.x, -s.y)).rgb + texture2D(t, vUv + vec2(s.x, -s.y)).rgb + texture2D(t, vUv + vec2(-s.x, s.y)).rgb + texture2D(t, vUv + vec2(s.x, s.y)).rgb) * 0.25; }
void main(){ gl_FragColor = vec4(strength * (texture2D(a0, vUv).rgb * 0.7 + tent(a1, t1) * 0.65 + tent(a2, t2) * 0.6 + tent(a3, t3) * 1.0), 1.0); }`;

export class Glow extends Pass {
  constructor(strength = 0.5, threshold = 0.97) {
    super();
    this.strength = strength; this.threshold = threshold; this.needsSwap = false;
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

const GRADE = {
  uniforms: {
    tDiffuse: { value: null }, sunUV: { value: new THREE.Vector2(0.5, 0.5) }, sunOn: { value: 0 }, sunTint: { value: new THREE.Color(1, 0.85, 0.6) },
    shafts: { value: 0.35 }, vibrance: { value: 0.25 }, warm: { value: new THREE.Color(1.04, 1.0, 0.94) }, cool: { value: new THREE.Color(0.94, 0.98, 1.06) },
    vignette: { value: 0.28 }, aspect: { value: 1.7 }, underwater: { value: 0 },
    tBloom: { value: null }, bloomOn: { value: 0 }, rays: { value: 12 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
uniform sampler2D tDiffuse, tBloom; uniform vec2 sunUV; uniform float sunOn, shafts, vibrance, vignette, aspect, underwater, bloomOn, rays;
uniform vec3 sunTint, warm, cool;
varying vec2 vUv;
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  if (bloomOn > 0.5) c += texture2D(tBloom, vUv).rgb;
  // god rays: march toward the sun and gather the bright sky that leaks between leaves, peaks and clouds
  if (sunOn > 0.01) {
    vec2 dir = (sunUV - vUv) / rays;
    vec2 p = vUv; float acc = 0.0, w = 1.0;
    for (int i = 0; i < 12; i++) {
      if (float(i) >= rays) break;
      p += dir;
      vec3 s = texture2D(tDiffuse, clamp(p, 0.0, 1.0)).rgb;
      acc += smoothstep(0.75, 1.1, luma(s)) * w; w *= 0.9;
    }
    float fall = 1.0 - smoothstep(0.0, 0.9, length((vUv - sunUV) * vec2(aspect, 1.0)));
    c += sunTint * acc / rays * shafts * sunOn * fall * 2.0;
  }
  // split tone: warm light, cool shade
  float l = luma(c);
  c *= mix(cool, warm, smoothstep(0.15, 0.7, l));
  // soft filmic shoulder so bright skies and lava never clip to flat white
  c = c / (1.0 + max(c - 1.0, 0.0) * 0.6);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.18);
  // vibrance: lift weak colours more than strong ones
  float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(luma(c)), c, 1.0 + vibrance * (1.0 - sat));
  if (underwater > 0.5) c = mix(c, c * vec3(0.55, 0.85, 1.15), 0.6);
  vec2 v = (vUv - 0.5) * vec2(aspect, 1.0);
  c *= 1.0 - vignette * smoothstep(0.35, 1.05, length(v));
  gl_FragColor = vec4(c, 1.0);
}`,
};

export class Post {
  // bloom: the glow pass ahead of this one (Glow, or an UnrealBloomPass whose last step, the additive blend onto
  // the scene, is skipped); its result is sampled here instead. One full-screen pass fewer.
  constructor(composer, bloom) {
    this.pass = new ShaderPass(GRADE); composer.addPass(this.pass); this.u = this.pass.uniforms;
    this.bloom = bloom; this._p = new THREE.Vector3(); this._f = new THREE.Vector3();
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
    if (dim === 1) { u.warm.value.setRGB(1.1, 0.98, 0.88); u.cool.value.setRGB(1.0, 0.9, 0.9); }
    else if (dim === 2) { u.warm.value.setRGB(1.02, 0.96, 1.08); u.cool.value.setRGB(0.9, 0.92, 1.12); }
    else { u.warm.value.setRGB(1.04, 1.0, 0.94); if (daylight < 0.4) u.cool.value.setRGB(0.88, 0.95, 1.12); else u.cool.value.setRGB(0.94, 0.98, 1.06); }
  }
}
