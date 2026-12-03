// Rain (classic path, cheap): thousands of thin motion-blurred streaks, one instanced draw, no CPU per drop.
// Each instance is a seed; the vertex shader places it in nested rings around the camera (dense near, sparse to
// ~48 blocks), lets it fall on a loop (speed per drop, slanted by the wind), stretches it along its velocity
// (1/24 block wide, 0.3-0.8 block long) and hides it below the rain heightmap (the highest solid block of each
// column around you, rebuilt a few rows a frame), so no rain falls through roofs or under trees. The count follows
// the local rain (sky.js localRain): a drizzle is a few hundred streaks, a storm all of them.
// Snow keeps its own flakes (ambientfx.js).
import * as THREE from '../vendor/three.module.js';
import { TONE_GLSL } from './sky.js';

const HM = 96;   // heightmap: 96 x 96 columns around the camera
const V = `
attribute float seed;
uniform float time, windX, windZ, top, pxAng; uniform vec3 camC; uniform sampler2D hmap; uniform vec2 hmOrigin;
varying float vT; varying float vA; varying float vB;
float h1(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
void main(){
  float r0 = h1(seed), r1 = h1(seed + 1.7), r2 = h1(seed + 3.1), r3 = h1(seed + 5.3);
  float rad = mix(1.5, 48.0, r0 * r0), ang = r1 * 6.2832;               // dense near, sparse far
  float speed = 14.0 + r2 * 8.0, H = 30.0;
  float fall = mod(time * speed + r3 * H, H);
  vec3 p = vec3(camC.x + cos(ang) * rad, camC.y + 14.0 - fall, camC.z + sin(ang) * rad);
  p.x += windX * (H - fall) * 0.12; p.z += windZ * (H - fall) * 0.12;   // slanted by the wind
  // under a roof / tree: the highest solid block of this column (rain heightmap)
  vec2 hc = floor(p.xz) - hmOrigin;
  float ground = (hc.x >= 0.0 && hc.y >= 0.0 && hc.x < ${HM}.0 && hc.y < ${HM}.0) ? texelFetch(hmap, ivec2(hc), 0).r : -1e6;
  vec3 vel = normalize(vec3(windX * 0.12 * speed, -speed, windZ * 0.12 * speed));
  // r15 procedural streaks: length, brightness and phase all seeded per drop (hash of the instance seed), the head brighter than the tail
  float r4 = h1(seed + 8.9), r5 = h1(seed + 11.3);
  float len = mix(0.22, 0.95, r4 * r4 * 0.6 + (speed - 14.0) / 8.0 * 0.4); vB = floor(r5 * 3.0) / 2.0;   // three brightness steps
  // a thin quad along the velocity, turned to face the camera
  vec3 side = normalize(cross(vel, normalize(p - cameraPosition))) * max(1.0 / 24.0, length(p - cameraPosition) * pxAng);   // never thinner than one rendered pixel: a hard pixel streak at any distance
  vec3 w = p + side * position.x + vel * (position.y * len);
  vT = position.y + 0.5; vA = p.y < ground + 1.0 ? 0.0 : 1.0;
  gl_Position = vA < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const F = `
uniform vec3 skyLight, ambient; uniform float alpha;
varying float vT; varying float vA; varying float vB;
${TONE_GLSL}
void main(){
  // hard-edged pixel streak (no soft motion-blur gradient: the shared pixel filter, post.js pxArt, snaps it to the big pixel lattice);
  // a bright head pixel run, a dimmer body, a short faded tail in two steps, three brightness levels per drop
  float tail = vT < 0.2 ? 0.0 : vT < 0.45 ? 0.5 : 1.0, head = vT > 0.85 ? 1.6 : 1.0;
  float a = alpha * (0.7 + 0.8 * vB) * tail; if (a < 0.01) discard;
  gl_FragColor = vec4(ewOut((skyLight * 0.7 + ambient + vec3(0.02)) * vec3(0.85, 0.9, 1.0) * head * (0.8 + 0.5 * vB)), a);
}`;

export class Rain {
  constructor(game) {
    this.game = game;
    const N = this.N = game.mobile ? 2500 : 7000;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(N); for (let i = 0; i < N; i++) seeds[i] = i * 1.618 + 0.37;
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 1)); g.instanceCount = 0; this.geo = g;
    this.hdata = new Float32Array(HM * HM).fill(-1e6);
    this.htex = new THREE.DataTexture(this.hdata, HM, HM, THREE.RedFormat, THREE.FloatType); this.htex.minFilter = this.htex.magFilter = THREE.NearestFilter; this.htex.needsUpdate = true;
    const wu = game.world.uniforms;
    this.u = { time: wu.time, windX: { value: 0.5 }, windZ: { value: 0.3 }, top: { value: 0 }, camC: { value: new THREE.Vector3() }, hmap: { value: this.htex }, hmOrigin: { value: new THREE.Vector2() }, pxAng: { value: 0.004 },
      skyLight: wu.skyLight, ambient: wu.ambient, alpha: { value: 0.35 }, exposure: wu.exposure, toneInline: wu.toneInline };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: V, fragmentShader: F, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));   // rain is pixel art too (post.js pxArt mask)
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.name = 'rain'; game.scene.add(this.mesh);
    this.row = 0; this.org = [1e9, 1e9];
  }
  update(dt) {
    const g = this.game, w = g.world, cam = g.camera.position, sky = g.sky;
    const rain = (sky?.localRain ?? sky?.weather?.rain ?? 0) * (w.dim === 0 ? 1 : 0);
    const cold = /snow|frozen|ice|frost|taiga|tundra|fir|peaks|glacier/.test(sky?._air?.name || '');
    const n = cold ? 0 : Math.round(this.N * Math.min(1, rain * 1.2));
    this.geo.instanceCount = n; this.mesh.visible = n > 0;
    if (!n) return;
    this.u.camC.value.set(cam.x, cam.y, cam.z);
    { const db = g.renderer?.getDrawingBufferSize?.(this._db ||= new THREE.Vector2()); if (db && db.y > 0) this.u.pxAng.value = 2 / (g.camera.projectionMatrix.elements[5] * db.y); }   // one buffer pixel as an angle
    const W = g.wind; if (W) { this.u.windX.value = W.dir[0] * W.strength; this.u.windZ.value = W.dir[1] * W.strength; }
    // the heightmap follows the camera; rebuild 8 rows a frame (a full refresh every 12 frames)
    const ox = Math.floor(cam.x) - HM / 2, oz = Math.floor(cam.z) - HM / 2;
    if (Math.abs(ox - this.org[0]) > 8 || Math.abs(oz - this.org[1]) > 8) { this.org = [ox, oz]; this.row = 0; this.u.hmOrigin.value.set(ox, oz); }
    const [x0, z0] = this.org, from = Math.floor(cam.y) + 40;
    for (let k = 0; k < 8; k++, this.row = (this.row + 1) % HM) {
      const z = z0 + this.row;
      for (let x = 0; x < HM; x++) { const t = w.top ? w.top(x0 + x, z, from) : -1e6; this.hdata[this.row * HM + x] = t > -1e8 ? t : -1e6; }
    }
    this.htex.needsUpdate = true;
  }
}
