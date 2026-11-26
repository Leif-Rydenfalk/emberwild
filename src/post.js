// Final look: sun shafts (screen-space light scattering), split-tone colour grade, gentle filmic curve,
// vibrance and vignette. One full-screen pass after bloom.
import * as THREE from '../vendor/three.module.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';

const GRADE = {
  uniforms: {
    tDiffuse: { value: null }, sunUV: { value: new THREE.Vector2(0.5, 0.5) }, sunOn: { value: 0 }, sunTint: { value: new THREE.Color(1, 0.85, 0.6) },
    shafts: { value: 0.35 }, vibrance: { value: 0.25 }, warm: { value: new THREE.Color(1.04, 1.0, 0.94) }, cool: { value: new THREE.Color(0.94, 0.98, 1.06) },
    vignette: { value: 0.28 }, aspect: { value: 1.7 }, underwater: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
uniform sampler2D tDiffuse; uniform vec2 sunUV; uniform float sunOn, shafts, vibrance, vignette, aspect, underwater;
uniform vec3 sunTint, warm, cool;
varying vec2 vUv;
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  // god rays: march toward the sun and gather the bright sky that leaks between leaves, peaks and clouds
  if (sunOn > 0.01) {
    vec2 dir = (sunUV - vUv) / 28.0;
    vec2 p = vUv; float acc = 0.0, w = 1.0;
    for (int i = 0; i < 28; i++) {
      p += dir;
      vec3 s = texture2D(tDiffuse, clamp(p, 0.0, 1.0)).rgb;
      acc += smoothstep(0.75, 1.1, luma(s)) * w; w *= 0.95;
    }
    float fall = 1.0 - smoothstep(0.0, 0.9, length((vUv - sunUV) * vec2(aspect, 1.0)));
    c += sunTint * acc / 28.0 * shafts * sunOn * fall * 2.0;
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
  constructor(composer) { this.pass = new ShaderPass(GRADE); composer.addPass(this.pass); this.u = this.pass.uniforms; }
  update(cam, sunDir, daylight, dim, underwater, aspect, sunTint) {
    const u = this.u;
    u.aspect.value = aspect; u.underwater.value = underwater ? 1 : 0;
    const p = cam.position.clone().addScaledVector(sunDir, 1000).project(cam);
    const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).dot(sunDir);
    u.sunUV.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    u.sunOn.value = dim === 0 && facing > 0 && sunDir.y > -0.05 ? Math.min(1, facing * 1.5) * Math.min(1, (sunDir.y + 0.05) * 6) : 0;
    if (sunTint) u.sunTint.value.copy(sunTint);
    u.warm.value.setRGB(...(dim === 1 ? [1.1, 0.98, 0.88] : dim === 2 ? [1.02, 0.96, 1.08] : [1.04, 1.0, 0.94]));
    u.cool.value.setRGB(...(dim === 1 ? [1.0, 0.9, 0.9] : dim === 2 ? [0.9, 0.92, 1.12] : daylight < 0.4 ? [0.88, 0.95, 1.12] : [0.94, 0.98, 1.06]));
  }
}
