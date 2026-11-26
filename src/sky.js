// Sky dome with day/night gradient, sun, moon, stars, blocky drifting clouds, realm moods; particles.
import * as THREE from '../vendor/three.module.js';
import { Simplex } from './noise.js';

const SKY_V = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`;
const SKY_F = `
uniform vec3 top, horizon, sunDir, sunCol, camPos, cloudLit, cloudShade; uniform float stars, time, cloudOn, cloudSteps;
varying vec3 vDir;
float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
const float C0 = 420.0, C1 = 560.0;
float density(vec3 p){
  vec3 q = p * 0.0022 + vec3(time * 0.004, 0.0, time * 0.0015);
  float cover = 0.52 + 0.12 * sin(p.x * 0.00025 + 1.3) * cos(p.z * 0.0002);   // weather fronts: clear and overcast regions
  float base = fbm(q);
  float hgt = (p.y - C0) / (C1 - C0);
  float profile = smoothstep(0.0, 0.18, hgt) * smoothstep(1.0, 0.45, hgt);   // flat bottoms, billowing tops
  float d = (base - (1.0 - cover)) * 2.4 * profile;
  d -= (1.0 - fbm(q * 3.1 + 4.0)) * 0.22;                                      // eroded wisps
  return clamp(d, 0.0, 1.0);
}
void main(){
  vec3 d = normalize(vDir);
  float t = clamp(d.y * 1.4 + 0.15, 0.0, 1.0);
  vec3 c = mix(horizon, top, pow(t, 0.8));
  float s = max(dot(d, sunDir), 0.0);
  c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.6 + pow(s, 900.0) * 3.0);
  if (stars > 0.0 && d.y > 0.0) {
    vec3 q = floor(d * 220.0);
    float r = h(q);
    if (r > 0.9965) c += vec3(0.9, 0.95, 1.0) * stars * (0.6 + 0.4 * sin(time * 2.0 + r * 80.0));
  }
  if (cloudOn > 0.5 && abs(d.y) > 0.001) {
    float ta = (C0 - camPos.y) / d.y, tb = (C1 - camPos.y) / d.y;
    float t0 = max(min(ta, tb), 0.0), t1 = max(ta, tb);
    if (t1 > 0.0) {
      t1 = min(t1, t0 + 1600.0);
      float far = min(t0, 9000.0);
      float steps = cloudSteps, dt = (t1 - t0) / steps;
      float jitter = h(vec3(gl_FragCoord.xy, time));
      vec3 acc = vec3(0.0); float trans = 1.0;
      for (int i = 0; i < 48; i++) {
        if (float(i) >= steps || trans < 0.03) break;
        vec3 p = camPos + d * (t0 + (float(i) + jitter) * dt);
        float den = density(p);
        if (den > 0.002) {
          float toward = density(p + sunDir * 40.0) + density(p + sunDir * 110.0) * 0.6;
          float light = exp(-toward * 2.2);
          float powder = 1.0 - exp(-den * 4.0);                                  // dark edges, bright cores toward the sun
          float phase = 0.6 + 0.9 * pow(max(dot(d, sunDir), 0.0), 8.0);          // silver lining
          vec3 col = mix(cloudShade, cloudLit * phase, light * mix(0.6, 1.0, powder));
          float a = den * dt * 0.018;
          acc += col * a * trans; trans *= exp(-a * 1.6);
        }
      }
      float fade = exp(-far * 0.00018);
      c = mix(c, acc / max(1.0 - trans, 0.001), (1.0 - trans) * fade);
    }
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const MOODS = {
  0: { dayTop: [0.25, 0.55, 1.0], dayHor: [0.68, 0.85, 1.0], nightTop: [0.01, 0.015, 0.05], nightHor: [0.04, 0.06, 0.14], sunset: [1.0, 0.45, 0.2] },
  1: { fixed: true, top: [0.22, 0.03, 0.02], hor: [0.55, 0.12, 0.04], fog: [0.45, 0.1, 0.04], skyLight: [0, 0, 0], ambient: [0.32, 0.18, 0.14] },
  2: { fixed: true, top: [0.03, 0.0, 0.06], hor: [0.12, 0.05, 0.18], fog: [0.1, 0.05, 0.16], skyLight: [0.55, 0.45, 0.75], ambient: [0.12, 0.1, 0.16], stars: 1 },
};

export class Sky {
  constructor(scene) {
    this.u = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunCol: { value: new THREE.Color(1, 0.9, 0.7) }, stars: { value: 0 }, time: { value: 0 },
      camPos: { value: new THREE.Vector3() }, cloudLit: { value: new THREE.Color(1, 1, 1) }, cloudShade: { value: new THREE.Color(0.5, 0.55, 0.65) },
      cloudOn: { value: 1 }, cloudSteps: { value: 28 } };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 16), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false }));
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    scene.add(this.dome);
    const sq = (col, size) => new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color: col, fog: false, depthWrite: false, transparent: true }));
    this.sun = sq(0xfff2b0, 40); this.moon = sq(0xdde6ff, 26);
    this.sunGlow = sq(0xffc070, 110); this.sunGlow.material.opacity = 0.25;
    const gc = document.createElement('canvas'); gc.width = gc.height = 64;
    const gg = gc.getContext('2d'), grad = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = grad; gg.fillRect(0, 0, 64, 64);
    this.sunGlow.material.map = new THREE.CanvasTexture(gc);
    for (const m of [this.sun, this.moon, this.sunGlow]) { m.renderOrder = -9; scene.add(m); }
    // clouds: one blocky layer from noise, drifting
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), n = new Simplex(42);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const v = n.fbm2(x / 18, y / 18, 3);
      if (v > 0.18) { g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(x, y, 1, 1); }
    }
    const tex = new THREE.CanvasTexture(c); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    this.cloudTex = tex;
    this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(1536, 1536), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.9 }));
    this.clouds.rotation.x = -Math.PI / 2; tex.repeat.set(1, 1);
    this.clouds.visible = false; // the old flat layer; clouds are raymarched in the sky shader now
    this.out = { fog: new THREE.Color(), skyLight: new THREE.Color(), ambient: new THREE.Color(), daylight: 1 };
  }

  // time: 0..24000 (0 = sunrise), returns lighting for the world shader
  update(time, dim, cam, dawnRestored) {
    const M = MOODS[dim];
    this.dome.position.copy(cam.position);
    const out = this.out;
    this.u.time.value = performance.now() / 1000;
    const show = dim === 0;
    this.sun.visible = this.moon.visible = this.sunGlow.visible = show;
    this.u.camPos.value.copy(cam.position);
    this.u.cloudOn.value = show && this.cloudsEnabled !== false ? 1 : 0;
    if (M.fixed) {
      this.u.top.value.setRGB(...M.top); this.u.horizon.value.setRGB(...M.hor);
      this.u.sunCol.value.setRGB(0, 0, 0); this.u.stars.value = M.stars || 0;
      out.fog.setRGB(...M.fog); out.skyLight.setRGB(...M.skyLight); out.ambient.setRGB(...M.ambient);
      out.daylight = dim === 2 ? 1 : 0;
      return out;
    }
    const a = (time / 24000) * Math.PI * 2;
    const sunDir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0.25).normalize();
    this.u.sunDir.value.copy(sunDir);
    const day = THREE.MathUtils.smoothstep(sunDir.y, -0.18, 0.25);
    const dusk = Math.max(0, 1 - Math.abs(sunDir.y) * 4) * (sunDir.y > -0.3 ? 1 : 0);
    const lerp = (A, Bc, t) => [A[0] + (Bc[0] - A[0]) * t, A[1] + (Bc[1] - A[1]) * t, A[2] + (Bc[2] - A[2]) * t];
    let top = lerp(M.nightTop, M.dayTop, day), hor = lerp(M.nightHor, M.dayHor, day);
    hor = lerp(hor, M.sunset, dusk * 0.65);
    if (!dawnRestored) { top = lerp(top, [top[0] * 0.9 + 0.05, top[1] * 0.85, top[2] * 0.8], 0.25); }
    this.u.top.value.setRGB(...top); this.u.horizon.value.setRGB(...hor);
    this.u.sunCol.value.setRGB(1.0, 0.75 + day * 0.2, 0.45 + day * 0.4).multiplyScalar(Math.max(0, sunDir.y + 0.2));
    this.u.stars.value = Math.max(0, 1 - day * 1.6);
    out.fog.setRGB(...hor);
    out.daylight = 0.12 + day * 0.88;
    out.skyLight.setRGB(...lerp([0.55, 0.62, 0.95], [0.97, 0.95, 0.88], day)).lerp(new THREE.Color(1.1, 0.7, 0.45), dusk * 0.5);
    out.ambient.setRGB(0.035, 0.04, 0.07);
    const place = (m, dir, dist) => { m.position.copy(cam.position).addScaledVector(dir, dist); m.lookAt(cam.position); };
    place(this.sun, sunDir, 300); place(this.sunGlow, sunDir, 310); place(this.moon, sunDir.clone().negate(), 300);
    this.sunGlow.material.opacity = 0.18 + dusk * 0.3;
    this.clouds.position.set(cam.position.x, 132, cam.position.z);
    this.cloudTex.offset.set((cam.position.x / 1536) + time * 0.00002, -(cam.position.z / 1536));
    // clouds take the light of the hour: white at noon, gold and rose at the edges of the day, slate at night
    this.u.cloudLit.value.setRGB(...lerp([0.16, 0.18, 0.28], [1.05, 1.02, 0.98], day)).lerp(new THREE.Color(1.25, 0.62, 0.38), dusk * 0.8);
    this.u.cloudShade.value.setRGB(...lerp([0.05, 0.06, 0.1], [0.52, 0.58, 0.72], day)).lerp(new THREE.Color(0.45, 0.28, 0.4), dusk * 0.6);
    return out;
  }
}

export class Particles {
  constructor(scene) {
    this.max = 3000; this.n = 0;
    this.pos = new Float32Array(this.max * 3); this.col = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3); this.life = new Float32Array(this.max); this.size = new Float32Array(this.max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
      vertexShader: `attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * 300.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 q = abs(gl_PointCoord - 0.5); if (max(q.x,q.y) > 0.5) discard; gl_FragColor = vec4(vC, 1.0); }`,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false;
    scene.add(this.points);
  }
  add(x, y, z, vx, vy, vz, c, life, size) {
    if (this.n >= this.max) return;
    const i = this.n++, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = c.r; this.col[j + 1] = c.g; this.col[j + 2] = c.b;
    this.life[i] = life; this.size[i] = size;
  }
  burst(x, y, z, color, n = 12, speed = 0.15) {
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const v = c.clone().multiplyScalar(0.7 + Math.random() * 0.5);
      this.add(x + (Math.random() - 0.5) * 0.6, y + (Math.random() - 0.5) * 0.6, z + (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * speed * 2, Math.random() * speed * 2, (Math.random() - 0.5) * speed * 2, v, 0.6 + Math.random() * 0.6, 0.06 + Math.random() * 0.05);
    }
  }
  blockBreak(x, y, z, colors) {
    for (let k = 0; k < 24; k++) {
      const c = colors[(Math.random() * colors.length) | 0];
      this.add(x + Math.random(), y + Math.random(), z + Math.random(), (Math.random() - 0.5) * 0.12, Math.random() * 0.15, (Math.random() - 0.5) * 0.12, c, 0.5 + Math.random() * 0.5, 0.07);
    }
  }
  spark(x, y, z, color) {
    this.add(x, y, z, (Math.random() - 0.5) * 0.03, 0.04 + Math.random() * 0.03, (Math.random() - 0.5) * 0.03, new THREE.Color(color), 0.6, 0.05);
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const last = --this.n;
        for (const arr of [this.pos, this.vel, this.col]) { arr[i * 3] = arr[last * 3]; arr[i * 3 + 1] = arr[last * 3 + 1]; arr[i * 3 + 2] = arr[last * 3 + 2]; }
        this.life[i] = this.life[last]; this.size[i] = this.size[last]; i--; continue;
      }
      const j = i * 3;
      this.vel[j + 1] -= dt * 0.4;
      this.pos[j] += this.vel[j] * dt * 20; this.pos[j + 1] += this.vel[j + 1] * dt * 20; this.pos[j + 2] += this.vel[j + 2] * dt * 20;
    }
    this.geo.setDrawRange(0, this.n);
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true; this.geo.attributes.size.needsUpdate = true;
  }
}
