// Sky dome with day/night gradient, sun, moon, stars, blocky drifting clouds, realm moods; particles.
import * as THREE from '../vendor/three.module.js';
import { Simplex } from './noise.js';

const SKY_V = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`;
// Clouds are raymarched (up to 48 steps, two density lookups each) - the costliest pixels of the frame on an
// M1. They render into a small target (cloudScale of the screen, half by default) and the dome samples it.
const CLOUD_FN = `
uniform vec3 sunDir, camPos, cloudLit, cloudShade; uniform float time, cloudSteps, rain;
float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
const float C0 = 420.0, C1 = 560.0;
float density(vec3 p){
  p = floor(p / 8.0) * 8.0 + 4.0;                                              // pixel-art clouds: 8-block cells
  vec3 q = p * 0.0022 + vec3(time * 0.004, 0.0, time * 0.0015);
  float cover = 0.52 + 0.12 * sin(p.x * 0.00025 + 1.3) * cos(p.z * 0.0002) + rain * 0.38;   // weather fronts: clear and overcast regions; rain closes the sky
  float base = fbm(q);
  float hgt = (p.y - C0) / (C1 - C0);
  float profile = smoothstep(0.0, 0.18, hgt) * smoothstep(1.0, 0.45, hgt);   // flat bottoms, billowing tops
  float d = (base - (1.0 - cover)) * 2.4 * profile;
  d -= (1.0 - vnoise(q * 3.1 + 4.0)) * 0.22;                                    // eroded wisps (one octave)
  return clamp(d, 0.0, 1.0);
}
vec4 clouds(vec3 d){
  if (d.y > 0.015) {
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
          float toward = density(p + sunDir * 60.0) * 1.4;
          float light = exp(-toward * 2.2);
          float powder = 1.0 - exp(-den * 4.0);                                  // dark edges, bright cores toward the sun
          float phase = 0.6 + 0.9 * pow(max(dot(d, sunDir), 0.0), 8.0);          // silver lining
          float band = floor(light * mix(0.6, 1.0, powder) * 4.0 + 0.5) / 4.0;   // four flat light bands
          vec3 col = mix(cloudShade, cloudLit * phase, band);
          float a = den * dt * 0.018;
          acc += col * a * trans; trans *= exp(-a * 1.6);
        }
      }
      float fade = exp(-far * 0.00018);
      return vec4(acc / max(1.0 - trans, 0.001), 1.0) * ((1.0 - trans) * fade);
    }
  }
  return vec4(0.0);
}`;
const CLOUD_V = `varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const CLOUD_F = CLOUD_FN + `
uniform mat4 cloudMat; varying vec2 vNdc;
void main(){ vec4 p = cloudMat * vec4(vNdc, 1.0, 1.0); gl_FragColor = clouds(normalize(p.xyz / p.w - camPos)); }`;
const SKY_F = `
uniform vec3 top, horizon, sunDir, sunCol; uniform float stars, cloudOn; uniform sampler2D tClouds; uniform vec2 cloudRes;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float t = clamp(d.y * 1.4 + 0.15, 0.0, 1.0);
  vec3 c = mix(horizon, top, pow(t, 0.8));
  float s = max(dot(d, sunDir), 0.0);
  c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.6 + pow(s, 900.0) * 3.0);
  if (cloudOn > 0.5) { vec4 cl = texture2D(tClouds, gl_FragCoord.xy * cloudRes); c = c * (1.0 - cl.a) + cl.rgb; }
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
      cloudOn: { value: 1 }, cloudSteps: { value: 28 }, rain: { value: 0 },
      tClouds: { value: null }, cloudRes: { value: new THREE.Vector2(1, 1) }, cloudMat: { value: new THREE.Matrix4() } };
    // low-resolution cloud layer (see CLOUD_FN): one full-screen triangle into cloudRT, drawn before the frame
    this.cloudScale = 0.5;
    this.cloudRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.u.tClouds.value = this.cloudRT.texture;
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.cloudQuad = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: CLOUD_V, fragmentShader: CLOUD_F, depthTest: false, depthWrite: false }));
    this.cloudQuad.frustumCulled = false;
    this.cloudScene = new THREE.Scene(); this.cloudScene.name = 'clouds'; this.cloudScene.add(this.cloudQuad);
    this.cloudCam = new THREE.Camera(); this._db = new THREE.Vector2();
    this._sunDir = new THREE.Vector3(); this._moonDir = new THREE.Vector3();
    this._dusk = new THREE.Color(1.1, 0.7, 0.45); this._duskLit = new THREE.Color(1.25, 0.62, 0.38); this._duskShade = new THREE.Color(0.45, 0.28, 0.4);
    this.weather = { rain: 0, thunder: 0, flash: 0, moon: 0 };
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
    // stars: fixed points on a sphere, square pixels, no twinkle; the field turns slowly with the time of night
    const N = 1500, sp = new Float32Array(N * 3), sc = new Float32Array(N * 3), ss = new Float32Array(N);
    let seed = 1234567; const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) ^ Math.imul(seed + 0x6d2b79f5, 3266489917)) >>> 0) / 4294967296;
    for (let i = 0; i < N; i++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      sp.set([r * Math.cos(th) * 350, u * 350, r * Math.sin(th) * 350], i * 3);
      const b = 0.45 + rnd() ** 3 * 0.55, tint = rnd();
      sc.set(tint < 0.15 ? [b * 0.8, b * 0.88, b] : tint < 0.27 ? [b, b * 0.9, b * 0.72] : [b, b, b], i * 3);
      ss[i] = rnd() < 0.08 ? 3 : rnd() < 0.35 ? 2 : 1;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3)); sg.setAttribute('px', new THREE.BufferAttribute(ss, 1));
    this.starU = { fade: { value: 0 }, ratio: { value: 1 } };
    this.stars = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: this.starU, vertexColors: true, transparent: true, depthWrite: false,
      vertexShader: `attribute float px; uniform float ratio; varying vec3 vC; void main(){ vC = color; gl_PointSize = floor(px * ratio + 0.5); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999; }`,
      fragmentShader: `uniform float fade; varying vec3 vC; void main(){ gl_FragColor = vec4(vC, fade); }`,
    }));
    this.stars.renderOrder = -9; this.stars.frustumCulled = false; scene.add(this.stars);
  }

  // Draw the cloud layer for this frame (after update, before the main scene). Skipped when clouds are off,
  // outside the overworld, or when the camera looks so far down that no pixel can reach the cloud band.
  renderClouds(renderer, cam) {
    const u = this.u;
    if (u.cloudOn.value < 0.5) return;
    const db = renderer.getDrawingBufferSize(this._db);
    const w = Math.max(1, Math.round(db.x * this.cloudScale)), h = Math.max(1, Math.round(db.y * this.cloudScale));
    if (this.cloudRT.width !== w || this.cloudRT.height !== h) this.cloudRT.setSize(w, h);
    u.cloudRes.value.set(1 / db.x, 1 / db.y);
    cam.updateMatrixWorld();
    u.cloudMat.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.cloudRT); renderer.render(this.cloudScene, this.cloudCam); renderer.setRenderTarget(prev);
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
      this.u.rain.value = 0;
      this.u.top.value.setRGB(...M.top); this.u.horizon.value.setRGB(...M.hor);
      this.u.sunCol.value.setRGB(0, 0, 0); this.u.stars.value = M.stars || 0;
      out.fog.setRGB(...M.fog); out.skyLight.setRGB(...M.skyLight); out.ambient.setRGB(...M.ambient);
      out.daylight = dim === 2 ? 1 : 0;
      if (this.starU) { this.starU.fade.value = dim === 2 ? 0.9 : 0; this.stars.position.copy(cam.position); }
      return out;
    }
    const a = (time / 24000) * Math.PI * 2;
    const sunDir = this._sunDir.set(Math.cos(a), Math.sin(a), 0.25).normalize();
    this.u.sunDir.value.copy(sunDir);
    const day = THREE.MathUtils.smoothstep(sunDir.y, -0.18, 0.25);
    const dusk = Math.max(0, 1 - Math.abs(sunDir.y) * 4) * (sunDir.y > -0.3 ? 1 : 0);
    const lerp = (A, Bc, t) => [A[0] + (Bc[0] - A[0]) * t, A[1] + (Bc[1] - A[1]) * t, A[2] + (Bc[2] - A[2]) * t];
    let top = lerp(M.nightTop, M.dayTop, day), hor = lerp(M.nightHor, M.dayHor, day);
    hor = lerp(hor, M.sunset, dusk * 0.65);
    if (!dawnRestored) { top = lerp(top, [top[0] * 0.9 + 0.05, top[1] * 0.85, top[2] * 0.8], 0.25); }
    this.u.top.value.setRGB(...top); this.u.horizon.value.setRGB(...hor);
    this.u.sunCol.value.setRGB(1.0, 0.75 + day * 0.2, 0.45 + day * 0.4).multiplyScalar(Math.max(0, sunDir.y + 0.2));
    this.u.stars.value = 0;
    this.starU.fade.value = Math.max(0, 1 - day * 1.6) * (dim === 0 ? 1 : 0);
    this.starU.ratio.value = Math.max(1, Math.round(window.devicePixelRatio || 1) * 0.5 + 0.5);
    this.stars.position.copy(cam.position);
    this.stars.rotation.set(0.35, 0, a);                                          // turns with the night, tilted pole
    out.fog.setRGB(...hor);
    out.daylight = 0.12 + day * 0.88;
    out.skyLight.setRGB(...lerp([0.55, 0.62, 0.95], [0.97, 0.95, 0.88], day)).lerp(this._dusk, dusk * 0.5);
    out.ambient.setRGB(0.035, 0.04, 0.07);
    const place = (m, dir, dist) => { m.position.copy(cam.position).addScaledVector(dir, dist); m.lookAt(cam.position); };
    place(this.sun, sunDir, 300); place(this.sunGlow, sunDir, 310); place(this.moon, this._moonDir.copy(sunDir).negate(), 300);
    this.sunGlow.material.opacity = 0.18 + dusk * 0.3;
    this.clouds.position.set(cam.position.x, 132, cam.position.z);
    this.cloudTex.offset.set((cam.position.x / 1536) + time * 0.00002, -(cam.position.z / 1536));
    // clouds take the light of the hour: white at noon, gold and rose at the edges of the day, slate at night
    this.u.cloudLit.value.setRGB(...lerp([0.16, 0.18, 0.28], [1.05, 1.02, 0.98], day)).lerp(this._duskLit, dusk * 0.8);
    this.u.cloudShade.value.setRGB(...lerp([0.05, 0.06, 0.1], [0.52, 0.58, 0.72], day)).lerp(this._duskShade, dusk * 0.6);
    this.shadeWeather(out);
    return out;
  }
  // weather.js feeds this every tick: { rain 0..1, thunder 0..1, flash 0..1, moon phase 0..7 }
  setWeather(w) { if (w && typeof w === 'object') Object.assign(this.weather, w); }
  // rain greys and darkens the overworld sky, thunder more, a lightning flash lights it for a moment
  shadeWeather(out) {
    const { rain: r = 0, thunder: t = 0, flash: f = 0 } = this.weather, u = this.u;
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

// Particles: square chips. "Chip" particles carry a 4x4-texel window of a block's own texture (like breaking
// debris in the classic games); plain ones are flat-coloured squares (sparks, dust, crits). Points sprites,
// gravity, ground bounce, fade by shrinking, lit by the time of day.
export class Particles {
  constructor(scene) {
    this.max = 4000; this.n = 0;
    this.pos = new Float32Array(this.max * 3); this.col = new Float32Array(this.max * 3); this.uv = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3); this.life = new Float32Array(this.max); this.life0 = new Float32Array(this.max);
    this.size = new Float32Array(this.max); this.size0 = new Float32Array(this.max); this.grav = new Float32Array(this.max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1)); g.setAttribute('uvw', new THREE.BufferAttribute(this.uv, 3));
    this.geo = g;
    this.u = { atlas: { value: null }, light: { value: 1 }, cols: { value: 32 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexColors: true, transparent: false, depthWrite: true,
      vertexShader: `attribute float size; attribute vec3 uvw; varying vec3 vC; varying vec3 vUv;
        void main(){ vC = color; vUv = uvw; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * 520.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D atlas; uniform float light, cols; varying vec3 vC; varying vec3 vUv;
        void main(){
          vec3 c = vC;
          if (vUv.z > 0.5) {                                   // a chip of the block's texture: 4x4 texels
            vec2 t = (vUv.xy + floor(gl_PointCoord * 4.0) / 16.0 + vec2(0.0, 0.0)) ;
            vec4 tx = texture2D(atlas, vec2(t.x / cols, 1.0 - t.y / cols));
            if (tx.a < 0.3) discard;
            c = tx.rgb * vC;
          }
          gl_FragColor = vec4(c * light, 1.0);
        }`,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false;
    scene.add(this.points);
    this.world = null;
  }
  setAtlas(tex, cols) { this.u.atlas.value = tex; this.u.cols.value = cols; }
  add(x, y, z, vx, vy, vz, c, life, size, chip, grav = 0.4) {
    if (this.n >= this.max) return;
    const i = this.n++, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = c.r; this.col[j + 1] = c.g; this.col[j + 2] = c.b;
    if (chip) { this.uv[j] = chip[0]; this.uv[j + 1] = chip[1]; this.uv[j + 2] = 1; } else this.uv[j + 2] = 0;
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
  crit(x, y, z) { const c = new THREE.Color(1, 0.95, 0.7); for (let k = 0; k < 10; k++) this.add(x, y, z, (Math.random() - 0.5) * 0.25, Math.random() * 0.2, (Math.random() - 0.5) * 0.25, c, 0.45, 0.06, null, 0.2); }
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
        for (const arr of [this.pos, this.vel, this.col, this.uv]) { arr[i * 3] = arr[last * 3]; arr[i * 3 + 1] = arr[last * 3 + 1]; arr[i * 3 + 2] = arr[last * 3 + 2]; }
        this.life[i] = this.life[last]; this.life0[i] = this.life0[last]; this.size[i] = this.size[last]; this.size0[i] = this.size0[last]; this.grav[i] = this.grav[last]; i--; continue;
      }
      const j = i * 3;
      this.vel[j + 1] -= dt * this.grav[i];
      let nx = this.pos[j] + this.vel[j] * step, ny = this.pos[j + 1] + this.vel[j + 1] * step, nz = this.pos[j + 2] + this.vel[j + 2] * step;
      // chips land on blocks and slide to a stop instead of falling through the world
      if (w && this.grav[i] > 0.5) {
        const b = w.get(nx, ny, nz);
        if (b > 0 && w.def(nx, ny, nz).solid) { ny = this.pos[j + 1]; this.vel[j + 1] = 0; this.vel[j] *= 0.6; this.vel[j + 2] *= 0.6; if (w.get(nx, this.pos[j + 1], nz) > 0 && w.def(nx, this.pos[j + 1], nz).solid) { nx = this.pos[j]; nz = this.pos[j + 2]; } }
      }
      this.pos[j] = nx; this.pos[j + 1] = ny; this.pos[j + 2] = nz;
      const f = this.life[i] / this.life0[i];
      this.size[i] = this.size0[i] * (f < 0.3 ? f / 0.3 : 1);    // shrink away at the end, like the classic chips
    }
    // upload only the live particles (the buffers hold 4000; re-sending all of them every frame cost ~160 KB/frame)
    const n = this.n; if (!n && !this._n) return;
    this.geo.setDrawRange(0, n); this._n = n;
    if (!n) return;
    for (const k of ['position', 'color', 'size', 'uvw']) { const a = this.geo.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
}
