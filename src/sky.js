// Sky dome with day/night gradient, sun, moon, stars, blocky drifting clouds, realm moods; particles.
import * as THREE from '../vendor/three.module.js';
import { Simplex } from './noise.js';

const SKY_V = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`;
// Clouds: the classic flat layer of boxes. A 256x256 cell mask (each cell 12 x 12 blocks, 4 thick) wraps over the
// world and drifts east; one instanced draw of a 64 x 64 grid of unit boxes around the camera, every box placed,
// hidden (empty cell) and its inner side faces dropped (filled neighbour) in the vertex shader, so nothing is
// rebuilt on the CPU. Opaque, depth-tested against the terrain, drawn right after the world's opaque meshes; lit
// by the hour (cloudLit / cloudShade: white noon, gold dusk, slate night) with block-face shading, and faded into
// the sky colour of its own direction toward the edge of the grid (fog = sky, so the layer ends without a rim).
const CLOUD_CELL = 12, CLOUD_THICK = 4, CLOUD_GRID = 64, CLOUD_MASK = 256;
const CLOUD_V = `
uniform sampler2D cmask; uniform vec2 cbase; uniform float cdrift, ccover, cy;
attribute vec2 cell;
varying vec3 vW; flat varying float vFace;
float occ(vec2 c){ return texelFetch(cmask, ivec2(mod(c, ${CLOUD_MASK}.0)), 0).r > ccover ? 1.0 : 0.0; }
void main(){
  vec2 c = cbase + cell;
  vec3 n = normal;
  bool hide = occ(c) < 0.5 || (n.y == 0.0 && occ(c + n.xz) > 0.5);
  vec3 w = vec3((c.x + position.x) * ${CLOUD_CELL}.0 - cdrift, cy + position.y * ${CLOUD_THICK}.0, (c.y + position.z) * ${CLOUD_CELL}.0);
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
uniform vec3 top, horizon, sunDir, sunCol, cloudLit, cloudShade; uniform float cfade;
varying vec3 vW; flat varying float vFace;
${SKY_AT}
void main(){
  // top 1.0, x sides 0.86, z sides 0.8, underside 0.62 of the way from the shade colour to the lit colour
  float k = vFace < 0.5 ? 1.0 : vFace < 1.5 ? 0.62 : vFace < 2.5 ? 0.86 : 0.8;
  vec3 c = mix(cloudShade, cloudLit, k);
  vec3 V = vW - cameraPosition;
  float f = smoothstep(cfade * 0.62, cfade, length(V.xz));
  gl_FragColor = vec4(mix(c, skyAt(normalize(V)), f), 1.0);
}`;
const SKY_F = `
uniform vec3 top, horizon, sunDir, sunCol; uniform float stars;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  // at and below the horizon the sky is exactly the horizon colour = the fog colour, so far terrain melts into it
  float t = clamp(d.y * 1.6, 0.0, 1.0);
  vec3 c = mix(horizon, top, pow(t, 0.7));
  float s = max(dot(d, sunDir), 0.0);
  c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.6 + pow(s, 900.0) * 3.0);
  gl_FragColor = vec4(c, 1.0);
}`;

// Sky and light moods. Colours are display values (see post.js: one raw pipeline). fog = horizon always.
// Overworld light: dayLight is calibrated so a top face in full noon sun gets exactly 1.0 (texture = icon):
// dayLight * (1 + 0.04 bounce) + ambient = 1.0 per channel. Night is cool moonlight, dark but readable;
// ambient is what a sealed cave gets without a torch (nearly black, as it should be).
const MOODS = {
  0: { dayTop: [0.36, 0.56, 0.92], dayHor: [0.72, 0.83, 0.95], nightTop: [0.012, 0.018, 0.05], nightHor: [0.045, 0.065, 0.13], sunset: [0.96, 0.54, 0.3],
    dayLight: [0.928, 0.923, 0.904], nightLight: [0.72, 0.84, 1.18], ambient: [0.035, 0.04, 0.06] },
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
      cy: { value: 330 }, cfade: { value: CLOUD_CELL * CLOUD_GRID * 0.5 - CLOUD_CELL } };
    this.cloudScale = 0;   // unused since the box clouds (no render target any more)
    this._sunDir = new THREE.Vector3(); this._moonDir = new THREE.Vector3();
    // morning/evening light (warm, gold not orange) and the clouds at those hours
    this._dusk = new THREE.Color(1.08, 0.82, 0.58); this._duskLit = new THREE.Color(1.0, 0.7, 0.5); this._duskShade = new THREE.Color(0.42, 0.31, 0.4);
    this.weather = { rain: 0, thunder: 0, flash: 0, moon: 0 };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 16), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false }));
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
    const gc = document.createElement('canvas'); gc.width = gc.height = 64;
    const gg = gc.getContext('2d'), grad = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = grad; gg.fillRect(0, 0, 64, 64);
    this.sunGlow.material.map = new THREE.CanvasTexture(gc);
    for (const m of [this.sun, this.moon, this.sunGlow]) { m.renderOrder = -9; scene.add(m); }
    this.buildClouds(scene);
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
      uniforms: this.starU, vertexColors: true, ...SKYOBJ,
      vertexShader: `attribute float px; uniform float ratio; varying vec3 vC; void main(){ vC = color; gl_PointSize = floor(px * ratio + 0.5); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999; }`,
      fragmentShader: `uniform float fade; varying vec3 vC; void main(){ gl_FragColor = vec4(vC, fade); }`,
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
    tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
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
  }
  // kept for main.js: the box clouds need no pre-pass (the raymarched layer drew its render target here)
  renderClouds() {}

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
    this.clouds.visible = this.u.cloudOn.value > 0.5;
    const air = this.biomeAir(cam, dim);
    if (M.fixed) {
      this.u.rain.value = 0;
      // realm biomes (Emberwood, Ash Vale, Basalt Scar ...; Void Heart ...) tint the haze around you
      const hor = air ? lerpc(M.hor, air.fog, 0.6) : M.hor, top = air ? lerpc(M.top, air.sky || air.fog.map(v => v * 0.35), 0.5) : M.top;
      this.u.top.value.setRGB(...top); this.u.horizon.value.setRGB(...hor);
      this.u.sunCol.value.setRGB(0, 0, 0); this.u.stars.value = M.stars || 0;
      out.fog.setRGB(...hor); out.skyLight.setRGB(...M.skyLight); out.ambient.setRGB(...M.ambient);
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
    // the biome around you shifts the day sky the classic way (warmer biomes paler, colder ones bluer), muted
    // to the calm palette; the horizon/fog follows the biome fog
    const dayTop = air?.sky ? lerp(M.dayTop, [air.sky[0] * 0.82, air.sky[1] * 0.88, air.sky[2] * 0.93], 0.6) : M.dayTop;
    const dayHor = air?.fog ? lerp(M.dayHor, [air.fog[0] * 0.95, air.fog[1] * 0.97, air.fog[2] * 0.95], 0.5) : M.dayHor;
    let top = lerp(M.nightTop, dayTop, day), hor = lerp(M.nightHor, dayHor, day);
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
    out.daylight = 0.25 + day * 0.75;                                            // night floor: moonlight you can read by
    out.skyLight.setRGB(...lerp(M.nightLight, M.dayLight, day)).lerp(this._dusk, dusk * 0.7);
    out.ambient.setRGB(...M.ambient);
    const place = (m, dir, dist) => { m.position.copy(cam.position).addScaledVector(dir, dist); m.lookAt(cam.position); };
    place(this.sun, sunDir, 300); place(this.sunGlow, sunDir, 310); place(this.moon, this._moonDir.copy(sunDir).negate(), 300);
    this.sunGlow.material.opacity = 0.18 + dusk * 0.3;
    {   // the layer drifts east about 1 block per 2 s; the grid follows the camera cell by cell
      const u = this.u, drift = u.cdrift.value = (this.u.time.value * 0.5) % (CLOUD_CELL * CLOUD_MASK), half = CLOUD_GRID / 2;
      u.cbase.value.set(Math.floor((cam.position.x + drift) / CLOUD_CELL) - half, Math.floor(cam.position.z / CLOUD_CELL) - half);
      u.ccover.value = 0.6 - this.weather.rain * 0.3;   // mask > cover fills (40 % cloud); rain closes the sky
    }
    // clouds take the light of the hour: white at noon, gold and rose at the edges of the day, slate at night
    // (lit cloud tops stay at or under 1.0 so they never trip the glow; the silver lining near the sun may)
    this.u.cloudLit.value.setRGB(...lerp([0.15, 0.17, 0.26], [0.96, 0.955, 0.94], day)).lerp(this._duskLit, dusk * 0.8);
    this.u.cloudShade.value.setRGB(...lerp([0.05, 0.06, 0.1], [0.6, 0.64, 0.74], day)).lerp(this._duskShade, dusk * 0.6);
    this.shadeWeather(out);
    return out;
  }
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
    out.col.setRGB((l + (w[0] - l) * 0.85) * k, (l + (w[1] - l) * 0.85) * k, (l + (w[2] - l) * 0.85) * k);
    out.near = 0; out.far = Math.min(36, 30 * clarity) * (0.55 + 0.45 * daylight) * (0.6 + 0.4 * depth);
    return out;
  }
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

// Scalar light for things three.js lights (mobs, hand, particles), on the terrain's scale: what a top face in
// that cell gets (sky light x daylight, or block light) plus ambient. openLight = the same in open sky.
// The scene lights carry openLight; entities multiply their colour by litAt / openLight (entities.js).
const lum = (c) => c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
export function litAt(world, x, y, z) {
  const b = world.brightnessAt ? world.brightnessAt(x, y, z) : 1;
  return b * 0.96 + lum(world.uniforms.ambient.value);
}
export function openLight(world) {
  const u = world.uniforms, open = world.dim === 1 ? 0 : u.daylight.value;   // the Ember Realm has no sky light
  return Math.max(0.04, open * 0.96 + lum(u.ambient.value));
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
    this.u = { atlas: { value: null }, light: { value: 1 }, cols: { value: 32 }, rows: { value: 32 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexColors: true, transparent: false, depthWrite: true,
      vertexShader: `attribute float size; attribute vec3 uvw; varying vec3 vC; varying vec3 vUv;
        void main(){ vC = color; vUv = uvw; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * 520.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D atlas; uniform float light, cols, rows; varying vec3 vC; varying vec3 vUv;
        void main(){
          vec3 c = vC;
          if (vUv.z > 0.5) {                                   // a chip of the block's texture: 4x4 texels
            vec2 t = (vUv.xy + floor(gl_PointCoord * 4.0) / 16.0 + vec2(0.0, 0.0)) ;
            vec4 tx = texture2D(atlas, vec2(t.x / cols, 1.0 - t.y / rows));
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
  setAtlas(tex, cols, rows = cols) { this.u.atlas.value = tex; this.u.cols.value = cols; this.u.rows.value = rows; }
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
