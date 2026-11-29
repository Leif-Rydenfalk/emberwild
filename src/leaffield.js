// GPU leaf field (tree foliage builder, Leif 2026-11-29: "use the new foliage system for the leaves of trees instead of just
// blocks"). The same approach as the grass field (grassfield.js): every leaf is its own tiny pixel-art sprite generated in the
// vertex shader from its instance id; the CPU only keeps one record per leaf block near the camera.
// - CPU: per chunk column, the leaf blocks within the camera's height band (+-48): position, the species tile, the light next
//   to it (the brightest open neighbour), which of its six faces are open (air / plants / water, not leaves or solid cubes),
//   how many leaf blocks stand right above it. Rescanned when the chunk object changes (streamed in, remeshed data), when a
//   block in or next to it changes (a broken leaf vanishes the same frame), when the camera climbs, and one stale column every
//   half second (light). The lists are concatenated into two instance buffers: the 3 x 3 chunks around the camera (up to
//   `near` leaves per block) and the rest of the range (up to `far`).
// - GPU: instance = one leaf; gl_InstanceID % lpb is the leaf's index inside its block (the block record is an instanced
//   attribute with divisor lpb). A leaf exists while its index < the density at its distance (22 at your feet, 10 at 16
//   blocks, 5 at the range edge on desktops; far leaves grow to keep the crown's mass). Its place is hashed inside the block,
//   pushed out past the block's open faces by up to 0.3 (soft, irregular, non-cubic silhouettes) and pulled in at convex
//   corners (round crowns); blocks closed on all sides keep a third of the leaves, darker (seen only through the gaps).
// - Look: a camera-facing pixel sprite (hard texels, never under one screen pixel) cut to a leaf shape by hash: a pointed lens
//   with a midrib at one of 8 angles, a round leaf, or a 3-needle tuft for conifers (by species name). Its texels are the
//   species tile's own texels (the art director's leaf art and colours, tile variants included), holes filled with the
//   tile's mean tone; biome tint and the same per-tree tone noise as the chunk leaves, so the hand-over matches.
// - Light, once per leaf: sky light^2, the sun filtered through the canopy (sky-light mask x a sun-side term from the leaf's
//   outward direction), torch light, ambient; crown shade: dark deep in the block / under other leaves, bright at the open
//   faces and the top; a warm translucent rim toward the sun.
// - Wind: the grass field's travelling gusts move whole crown patches together (plus the chunk shader's slow ~5-block crown
//   lean), each leaf flutters on its own frequency and phase, and in gusts a few leaves flip to their paler underside.
// - Hand-over: the chunk shader (world.js, leafFR / leafCov) skips leaf-block faces in the chunk columns this field covers
//   within leafFR, and both cross-fade by the same 4x4 dither over the outer 20% of the range; beyond it the shaded cube faces
//   (and the LOD canopies further out) stay. The leaf blocks themselves stay for collision, light and interaction.
// Tiers follow the Grass Field option (full / some / off); phones get 'some' (R 20, 10 leaves per block at the feet).
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { isLeaf } from './core/mesh-js.js';
import { TONE_GLSL } from './sky.js';

export const LEAF_TIERS = {
  full: { R: 32, N: [22, 10, 5], knees: [6, 16], near: 22, far: 10, maxBlocks: 60000 },
  some: { R: 20, N: [10, 5, 3], knees: [5, 12], near: 10, far: 5, maxBlocks: 20000 },
  off: null,
};
export const CONIFER = /pine|spruce|fir\b|fir_|larch|cedar|hemlock|yew|cypress|conifer|juniper/;
export const STRIDE = 8;   // floats per block record: x, y, z, tile | light, open mask, leaves above, flags
export const COV = 8;      // the coverage map: COV x COV chunk slots (toroidal) around the camera

const VERT = `
uniform sampler2D atlas, tileInfo, tintMap; uniform float cols, rows, time, windStr, pxW, leafFR, lpb;
uniform vec2 windDir; uniform vec3 cnt; uniform vec2 knees;
uniform vec3 skyLight, ambient, keyDir, keyRad, torchLight; uniform float fogNear, fogFar;
attribute vec4 lb, lc;
varying vec2 vQ; varying vec3 vLight, vTint, vBase; varying vec3 vF;   // vF: fog, edge fade, rim
flat varying vec4 vS;   // nT (texels across), shape (0 lens, 1 round, 2 needles), angle, tile
flat varying vec4 vO;   // tile texel offset xy, flip (paler underside 0..1), midrib shade
vec4 hash44(vec4 p4){ p4 = fract(p4 * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
float lfh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lfn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lfh(i), lfh(i + vec2(1.0, 0.0)), f.x), mix(lfh(i + vec2(0.0, 1.0)), lfh(i + vec2(1.0, 1.0)), f.x), f.y); }   // = sky.js cfn (the chunk leaves' tone noise)
vec2 tileUV(float tile, vec2 f){ float tc = mod(tile, cols), tr = floor(tile / cols), e = 0.0005; return vec2((tc + e + f.x * (1.0 - 2.0 * e)) / cols, 1.0 - (tr + 1.0 - e - f.y * (1.0 - 2.0 * e)) / rows); }
void main(){
  float id = float(gl_InstanceID), k = mod(id, lpb);
  vec3 bp = lb.xyz, bc = bp + 0.5;
  float d = distance(bc, cameraPosition);
  int m = int(lc.y + 0.5);
  bool inner = m == 0;
  // density at this distance (leaves per block), a third for closed blocks; a leaf grows in as the density reaches it
  float n = d < knees.x ? cnt.x : d < knees.y ? mix(cnt.x, cnt.y, (d - knees.x) / (knees.y - knees.x)) : mix(cnt.y, cnt.z, clamp((d - knees.y) / max(leafFR - knees.y, 1.0), 0.0, 1.0));
  if (inner) n = max(1.0, n * 0.34);
  float grow = clamp(n - k, 0.0, 1.0);
  if (grow <= 0.0 || d > leafFR + 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 c0 = projectionMatrix * viewMatrix * vec4(bc, 1.0);
  float mx = 1.4 * projectionMatrix[0][0], my = 1.4 * projectionMatrix[1][1];
  if (c0.w < -1.5 || abs(c0.x) > c0.w + mx || abs(c0.y) > c0.w + my) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 hb = vec4(mod(bp, 4096.0), k);
  vec4 A = hash44(hb + 0.37), B = hash44(hb * 1.13 + 17.1), C = hash44(hb * 0.71 + 51.7);
  // place: hashed inside the block, pulled in at convex corners (round crowns), pushed past the open faces (soft silhouette)
  vec3 q = A.xyz - 0.5;
  vec3 oP = vec3((m & 1) != 0 ? 1.0 : 0.0, (m & 4) != 0 ? 1.0 : 0.0, (m & 16) != 0 ? 1.0 : 0.0);
  vec3 oN = vec3((m & 2) != 0 ? 1.0 : 0.0, (m & 8) != 0 ? 1.0 : 0.0, (m & 32) != 0 ? 1.0 : 0.0);
  vec3 side = mix(oN, oP, step(0.0, q));                     // 1 where the leaf sits on an open side of that axis
  vec3 edge = side * step(0.22, abs(q));
  float corner = edge.x + edge.y + edge.z;
  if (corner > 1.5) q *= corner > 2.5 ? 0.62 : 0.78;
  q += sign(q) * side * (B.xyz * B.xyz) * 0.3;
  // crown shade: how near the open faces this leaf is (0 deep, 1 at a face), the leaves above, the top
  vec3 ex = side * (0.5 + abs(q));
  float e = inner ? 0.0 : clamp(max(ex.x, max(ex.y, ex.z)), 0.0, 1.0);
  vec3 outD = vec3(oP - oN) + sign(q) * side * 0.6 + vec3(0.0, 0.15, 0.0);
  outD = dot(outD, outD) > 1e-4 ? normalize(outD) : vec3(0.0, 1.0, 0.0);
  float shade = (inner ? 0.42 : mix(0.5, 1.0, e)) * (1.0 - 0.1 * lc.z) * (oP.y > 0.5 && q.y > 0.1 ? 1.08 : 1.0);
  // wind: crown patches move together with the travelling gusts and a slow ~5-block lean; each leaf flutters on its own
  float along = dot(bc.xz, windDir);
  float g1 = sin(along * 0.35 - time * 2.2 + 2.0 * sin(dot(bc.xz, vec2(0.11, 0.07)) + time * 0.4));
  float g2 = sin(along * 1.1 - time * 3.7 + bc.y * 0.3);
  float gust = 0.45 + 0.45 * g1 + 0.2 * g2;
  float cph = sin(bc.x * 0.23 + 1.7) * 2.1 + cos(bc.z * 0.19) * 2.3 + sin((bc.x + bc.z) * 0.11) * 1.4;
  float crownSw = windStr * gust * 0.09 + sin(time * 0.7 + cph) * 0.035 * (0.3 + windStr) * (0.55 + 0.45 * gust);
  float fr = 3.0 + 4.0 * C.x, ph = C.y * 6.2832;
  float fl = (0.012 + 0.035 * windStr * (0.5 + gust)) * (0.4 + 0.6 * e);
  vec3 disp = vec3(windDir.x, 0.0, windDir.y) * crownSw + vec3(sin(time * fr + ph), 0.6 * sin(time * fr * 1.3 + ph * 2.0), cos(time * fr * 0.9 + ph)) * fl;
  disp.y -= abs(crownSw) * 0.15;
  vec3 pc = bc + q + disp;
  // the sprite: nT texels across, a texel never under one screen pixel; far leaves grow to keep the mass (fewer of them)
  bool con = mod(lc.w, 2.0) > 0.5;
  float shape = con ? 2.0 : (B.w < 0.22 ? 1.0 : 0.0);
  float nT = shape == 2.0 ? 6.0 + floor(C.z * 3.0) : shape == 1.0 ? 5.0 + floor(C.z * 2.0) : 5.0 + floor(C.z * 3.0);
  float sc = clamp(sqrt(22.0 / max(n, 1.0)), 1.0, 2.2) * (0.9 + 0.25 * C.w);
  float dist = max(distance(pc, cameraPosition), 1e-3);
  float tex = max(sc / 16.0, dist * pxW), S = tex * nT * grow;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 pw = pc + (right * position.x + up * position.y) * S;
  vQ = position.xy * nT;
  // colour: the species tile (a hashed variant), its texels; the mean of a few opaque texels fills the tile's holes
  float tile = lb.w;
  ivec2 TI = ivec2(int(mod(tile, 1024.0)), int(floor(tile / 1024.0)) * 8);
  vec4 info = floor(texelFetch(tileInfo, TI, 0) * 255.0 + 0.5);
  float vc = info.r;
  if (vc > 1.5) {
    int v = int(floor(lfh(bp.xz + bp.y * 7.31) * vc));
    vec4 tv = floor(texelFetch(tileInfo, TI + ivec2(0, 1 + v / 2), 0) * 255.0 + 0.5);
    float t2 = (v % 2 == 0) ? tv.r + tv.g * 256.0 : tv.b + tv.a * 256.0;
    if (t2 > 0.5) tile = t2;
  }
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int i = 0; i < 5; i++) {
    vec2 f = (floor(hash44(vec4(float(i) * 3.1, tile, 7.0, 1.0)).xy * 12.0) + 2.5) / 16.0;
    vec4 t = texture2D(atlas, tileUV(tile, f));
    if (t.a > 0.5) { acc += t.rgb; wsum += 1.0; }
  }
  vBase = wsum > 0.5 ? acc / wsum : vec3(0.12, 0.3, 0.08);
  float kind = mod(info.b, 128.0);
  vec3 tintDef = texelFetch(tileInfo, TI + ivec2(0, 7), 0).rgb * 2.55;
  vec3 tm = kind == 1.0 || kind == 2.0 ? tintDef * texelFetch(tintMap, ivec2(mod(bp.x, 1024.0), mod(bp.z, 1024.0)), 0).rgb * 2.0 : kind == 3.0 ? tintDef : vec3(1.0);
  tm = pow(tm, vec3(2.2));
  float hv = lfn(bp.xz / 5.3 + bp.y * 0.07 + 11.0) * 2.0 - 1.0;   // every tree its own tone (as the chunk leaves)
  tm *= vec3(1.0 + 0.16 * hv, 1.0 + 0.04 * hv, 1.0 - 0.14 * hv) * (0.9 + 0.18 * lfn(bp.xz / 3.7 + bp.y * 0.1 + 4.0));
  float sky = floor(lc.x / 16.0) / 15.0, blkL = mod(lc.x, 16.0) / 15.0;
  vTint = tm * shade * (0.9 + 0.2 * A.w) * mix(0.8, 1.0, smoothstep(0.15, 0.95, sky));
  // light once per leaf: sky light^2, the sun through the canopy (sky mask x the sun side), torch light, ambient
  float sunSide = 0.55 + 0.7 * max(dot(outD, keyDir), 0.0);
  float sunVis = smoothstep(0.35, 1.0, sky) * (inner ? 0.3 : mix(0.45, 1.0, e));
  vLight = skyLight * sky * sky + keyRad * 0.6 * sunVis * sunSide + torchLight * vec3(1.0, 0.48, 0.15) * blkL * blkL + ambient;
  float rim = 0.18 * sunVis * pow(max(dot(normalize(pc - cameraPosition), keyDir), 0.0), 4.0);
  float flip = smoothstep(0.82, 1.0, sin(time * fr * 0.37 + ph * 3.0)) * smoothstep(0.3, 0.9, windStr * gust) * e;
  vS = vec4(nT, shape, floor(B.w * 97.0), tile);
  vO = vec4(floor(C.zw * 16.0), flip, nT >= 6.0 ? 0.86 : 1.0);
  vF = vec3(smoothstep(fogNear, fogFar, dist), smoothstep(leafFR * 0.8, leafFR, d), rim);
  gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}`;
const FRAG = `
uniform sampler2D atlas; uniform float cols, rows; uniform vec3 keyRad, fogColor;
varying vec2 vQ; varying vec3 vLight, vTint, vBase; varying vec3 vF;
flat varying vec4 vS; flat varying vec4 vO;
${TONE_GLSL}
const int BAYER4[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayer4(vec2 fc){ ivec2 q = ivec2(fc) & 3; return (float(BAYER4[q.x + q.y * 4]) + 0.5) / 16.0; }
vec2 tileUV(float tile, vec2 f){ float tc = mod(tile, cols), tr = floor(tile / cols), e = 0.0005; return vec2((tc + e + f.x * (1.0 - 2.0 * e)) / cols, 1.0 - (tr + 1.0 - e - f.y * (1.0 - 2.0 * e)) / rows); }
float seg(vec2 p, vec2 b){ float h = clamp(dot(p, b) / dot(b, b), 0.0, 1.0); return length(p - b * h); }
void main(){
  if (bayer4(gl_FragCoord.xy) <= vF.y) discard;              // the range edge hands over to the cube faces (the same dither)
  float nT = vS.x, shape = vS.y, h = nT * 0.5;
  vec2 tx = floor(vQ + h), p = tx + 0.5 - h;                    // this texel of the leaf's pixel grid, centred
  float a = vS.z * 0.7854, cs = cos(a), sn = sin(a);
  vec2 ax = vec2(cs, sn);
  float u = dot(p, ax), v = dot(p, vec2(-sn, cs)), rib = 1.0;
  if (shape < 0.5) {             // a pointed lens with a midrib
    float L = h - 0.1, Wd = nT * 0.3;
    if (abs(u) > L || abs(v) > Wd * (1.0 - (u * u) / (L * L)) + 0.35) discard;
    if (abs(v) < 0.5 && abs(u) < L - 0.6) rib = vO.w;
  } else if (shape < 1.5) {      // a round leaf
    if (length(p) > h - 0.05) discard;
  } else {                       // three needles from the twig
    float r = h - 0.2;
    vec2 b1 = ax * r, b2 = vec2(cos(a + 2.1), sin(a + 2.1)) * r, b3 = vec2(cos(a + 4.2), sin(a + 4.2)) * r * 0.8;
    if (min(seg(p, b1), min(seg(p, b2), seg(p, b3))) > 0.5) discard;
  }
  // the species tile's own texel here (its art and colours); a hole takes the tile's mean tone
  vec2 ft = (mod(vO.xy + tx, 16.0) + 0.5) / 16.0;
  vec4 t = texture2D(atlas, tileUV(vS.w, ft));
  vec3 alb = (t.a > 0.5 ? t.rgb : vBase) * vTint * rib;
  alb *= 0.92 + 0.16 * clamp(p.y / max(h, 1.0) + 0.5, 0.0, 1.0);   // the upper texels catch the light
  alb = mix(alb, alb * vec3(1.25, 1.3, 1.05) + vec3(0.01, 0.012, 0.004), vO.z * 0.6);   // flipped by a gust: the paler underside
  vec3 light = vLight + keyRad * vF.z * vec3(1.0, 0.95, 0.55);
  gl_FragColor = vec4(ewOut(mix(alb * light, fogColor, vF.x)), 1.0);
}`;

function quad() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
  return g;
}

export class LeafField {
  constructor(game) {
    this.game = game; this.tier = 'off'; this.T = null; this.active = false;
    this.stats = { blocks: 0, near: 0, far: 0, instances: 0, chunks: 0, scanMs: 0 };
    const wu = game.world.uniforms, gu = game.grass?.u;
    for (const k of ['leafFR', 'leafCov']) if (!wu[k]) wu[k] = { value: k === 'leafFR' ? 0 : null };
    this.covData = new Uint8Array(COV * COV * 4);
    this.cov = new THREE.DataTexture(this.covData, COV, COV, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.cov.magFilter = this.cov.minFilter = THREE.NearestFilter; this.cov.generateMipmaps = false; this.cov.needsUpdate = true;
    wu.leafCov.value = this.cov;
    this.u = {
      time: wu.time || { value: 0 }, windStr: gu?.windStr || wu.windStr || { value: 0.6 }, windDir: gu?.windDir || wu.windDir || { value: new THREE.Vector2(0.8, 0.6) },
      pxW: { value: 0.002 }, leafFR: { value: 32 }, cnt: { value: new THREE.Vector3(22, 10, 5) }, knees: { value: new THREE.Vector2(6, 16) },
    };
    const share = (k, def) => { this.u[k] = wu[k] || { value: def }; };
    share('atlas', null); share('tileInfo', null); share('tintMap', null); share('cols', 32); share('rows', 64);
    share('skyLight', new THREE.Color(1, 0.97, 0.9)); share('ambient', new THREE.Color(0.05, 0.05, 0.08)); share('keyDir', new THREE.Vector3(0.3, 0.9, 0.3)); share('keyRad', new THREE.Color(1.5, 1.3, 1.0)); share('torchLight', new THREE.Color(2.2, 2.15, 2.1));
    share('fogColor', new THREE.Color(0.6, 0.8, 1)); share('fogNear', 200); share('fogFar', 400); share('exposure', 0.42); share('toneInline', 0);
    // two draws: the 3 x 3 chunks around the camera (more leaves per block) and the rest of the range
    this.bands = ['near', 'far'].map((name) => {
      const lpb = { value: 1 };
      const mesh = new THREE.Mesh(quad(), new THREE.ShaderMaterial({ uniforms: Object.assign({}, this.u, { lpb }), vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
      mesh.frustumCulled = false; mesh.renderOrder = 0.5; mesh.name = 'leaffield-' + name; mesh.visible = false;
      game.scene?.add(mesh);
      return { name, mesh, lpb, cap: 0, n: 0, buf: null, data: null };
    });
    this.lists = new Map();   // chunk key -> { ref, data: Float32Array, n, py, t }
    this._key = ''; this._py = null; this.queue = []; this.qi = 0; this.dirty = new Set(); this.needAssemble = false; this._assembleT = 0; this._refreshT = 0; this._ri = 0;
    this._nBlocks = -1; this.refreshIds();
    game.world.blockListeners?.push((x, y, z) => this.onBlock(x, y, z));
  }
  // per block id: leaf (1 broadleaf, 2 conifer), its tile; closed = a solid cube or a leaf (no face open there)
  refreshIds() {
    const n = BLOCKS.length; this._nBlocks = n;
    this.LF = new Uint8Array(Math.max(n, 65536)); this.TILE = new Uint16Array(this.LF.length); this.CLOSED = new Uint8Array(this.LF.length);
    BLOCKS.forEach((b, i) => {
      if (!b) return;
      if (isLeaf(b) && b.tiles) { this.LF[i] = CONIFER.test(b.name) ? 2 : 1; this.TILE[i] = b.tiles.side ?? b.tiles.top ?? 0; this.CLOSED[i] = 1; }
      else if (b.solid && b.shape === 'cube' && !b.cutout && !b.translucent) this.CLOSED[i] = 1;
    });
  }
  setTier(tier) {
    const T = LEAF_TIERS[tier] || null;
    if (T === this.T) return;
    this.T = T; this.tier = T ? tier : 'off'; this.active = !!T;
    if (!T) { for (const b of this.bands) { b.mesh.visible = false; b.mesh.geometry.instanceCount = 0; } this.game.world.uniforms.leafFR.value = 0; this.lists.clear(); this.covData.fill(0); this.cov.needsUpdate = true; return; }
    this.u.leafFR.value = T.R; this.u.cnt.value.set(...T.N); this.u.knees.value.set(...T.knees);
    this.bands[0].lpb.value = T.near; this.bands[1].lpb.value = T.far;
    for (const b of this.bands) b.cap = 0;   // a new divisor: fresh buffers
    this._key = ''; this.lists.clear(); this.needAssemble = true;
  }
  onBlock(x, y, z) {
    if (!this.active) return;
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16), lx = x - cx * 16, lz = z - cz * 16;
    const mark = (a, b) => { const k = a + ',' + b; if (this.lists.has(k)) this.dirty.add(k); };
    mark(cx, cz);
    if (lx === 0) mark(cx - 1, cz); if (lx === 15) mark(cx + 1, cz); if (lz === 0) mark(cx, cz - 1); if (lz === 15) mark(cx, cz + 1);
    this._editNow = true;   // the edit shows the same frame
  }
  // one chunk column: every leaf block in the height band as a record (see STRIDE)
  scanChunk(cx, cz, py) {
    const w = this.game.world, c = w.chunks?.get?.(w.key(cx, cz)); if (!c || !c.secs) return null;
    if (BLOCKS.length !== this._nBlocks) this.refreshIds();
    const LF = this.LF, TL = this.TILE, CL = this.CLOSED, yTop = Math.floor(py) + 48, yBot = Math.floor(py) - 48;
    const secs = c.secs, light = c.light;
    const cys = [...secs.keys()].filter((cy) => cy * 16 <= yTop && cy * 16 + 15 >= yBot).sort((a, b) => b - a);
    // any leaves at all? (most sections hold none: a uniform section is one id, a paletted one lists its ids)
    const out = []; const x0 = cx * 16, z0 = cz * 16;
    const at = (lx, y, lz) => {
      if (lx >= 0 && lx < 16 && lz >= 0 && lz < 16) { const s = secs.get(y >> 4); return s ? s.get(lx + (lz << 4) + ((y & 15) << 8)) : 0; }
      return w.get ? w.get(x0 + lx, y, z0 + lz) : 0;
    };
    const lightAt = (lx, y, lz) => {
      if (lx >= 0 && lx < 16 && lz >= 0 && lz < 16 && light) { const g = light.get(y >> 4); if (g === undefined) return -1; return typeof g === 'number' ? g : g[lx + (lz << 4) + ((y & 15) << 8)]; }
      return w._light ? w._light(x0 + lx, y, z0 + lz) : 0xF0;
    };
    for (const cy of cys) {
      const s = secs.get(cy);
      if (s.d === null && !LF[s.id]) continue;
      if (s.d !== null && s.pal && s.bits !== 16 && !s.pal.subarray(0, s.n).some((id) => LF[id])) continue;
      const y0 = Math.min(cy * 16 + 15, yTop), y1 = Math.max(cy * 16, yBot);
      for (let y = y0; y >= y1; y--) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
        const id = s.get(lx + (lz << 4) + ((y & 15) << 8)); if (!LF[id]) continue;
        const nb = [at(lx + 1, y, lz), at(lx - 1, y, lz), at(lx, y + 1, lz), at(lx, y - 1, lz), at(lx, y, lz + 1), at(lx, y, lz - 1)];
        let mask = 0; for (let i = 0; i < 6; i++) if (!CL[nb[i]] && !(nb[i] > 0 && BLOCKS[nb[i]] === undefined)) mask |= 1 << i;
        // the light next to it: the brightest open neighbour (top first), else its own cell
        let sky = -1, blk = 0;
        const take = (v) => { if (v >= 0) { sky = Math.max(sky, v >> 4); blk = Math.max(blk, v & 15); } };
        if (mask) { const D = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]; let got = 0; for (const i of [2, 0, 1, 4, 5, 3]) if (mask & (1 << i)) { take(lightAt(lx + D[i][0], y + D[i][1], lz + D[i][2])); if (++got >= 3) break; } }
        else take(lightAt(lx, y, lz));
        if (sky < 0) { sky = 15; blk = 0; }
        let above = 0; for (let k = 1; k <= 3; k++) { if (LF[at(lx, y + k, lz)]) above++; else break; }
        out.push(x0 + lx, y, z0 + lz, TL[id], sky * 16 + blk, mask, above, LF[id] === 2 ? 1 : 0);
      }
    }
    return { ref: c, data: new Float32Array(out), n: out.length / STRIDE, py };
  }
  // the two instance buffers from the chunk lists (nearest chunks first, capped) and the chunk coverage map for the chunk shader
  assemble() {
    const T = this.T, cam = this.game.camera.position, pcx = Math.floor(cam.x / 16), pcz = Math.floor(cam.z / 16);
    const keys = [...this.lists.keys()].map((k) => { const [x, z] = k.split(',').map(Number); return [k, x, z, Math.max(Math.abs(x - pcx), Math.abs(z - pcz))]; }).sort((a, b) => a[3] - b[3]);
    const parts = [[], []]; let total = 0; this.covData.fill(0);
    for (const [k, x, z, ch] of keys) {
      const L = this.lists.get(k); if (total + L.n > T.maxBlocks) continue;
      total += L.n; parts[ch <= 1 ? 0 : 1].push(L);
      const o = ((((z % COV) + COV) % COV) * COV + (((x % COV) + COV) % COV)) * 4; this.covData[o] = 255;
    }
    this.cov.needsUpdate = true;
    this.bands.forEach((b, i) => {
      const n = parts[i].reduce((s, L) => s + L.n, 0);
      if (n > b.cap || !b.buf || b.buf.meshPerAttribute !== b.lpb.value) {
        const cap = Math.max(1024, 1 << Math.ceil(Math.log2(n + 1)));
        b.data = new Float32Array(cap * STRIDE); b.buf = new THREE.InstancedInterleavedBuffer(b.data, STRIDE, b.lpb.value); b.buf.setUsage(THREE.DynamicDrawUsage);
        const g = quad(); g.setAttribute('lb', new THREE.InterleavedBufferAttribute(b.buf, 4, 0)); g.setAttribute('lc', new THREE.InterleavedBufferAttribute(b.buf, 4, 4));
        b.mesh.geometry.dispose(); b.mesh.geometry = g; b.cap = cap;
      }
      let o = 0; for (const L of parts[i]) { b.data.set(L.data, o); o += L.data.length; }
      b.buf.clearUpdateRanges?.(); b.buf.addUpdateRange?.(0, Math.max(o, STRIDE)); b.buf.needsUpdate = true;
      b.n = n; b.mesh.geometry.instanceCount = n * b.lpb.value;
    });
    this.stats.blocks = total; this.stats.near = this.bands[0].n; this.stats.far = this.bands[1].n; this.stats.chunks = keys.length;
    this.stats.instances = this.bands[0].mesh.geometry.instanceCount + this.bands[1].mesh.geometry.instanceCount;
    this.needAssemble = false;
  }
  update(dt) {
    const g = this.game, cam = g.camera, w = g.world;
    const on = this.active && g.playing && !g.player?.headInWater;
    for (const b of this.bands) b.mesh.visible = on && b.mesh.geometry.instanceCount > 0;
    w.uniforms.leafFR.value = on ? this.T.R : 0;   // the chunk shader hides the covered leaf faces only while the field draws
    if (!on) return;
    const t0 = performance.now(), T = this.T;
    const h = g.renderer?.domElement?.height || 1080; this.u.pxW.value = 2 * Math.tan((cam.fov || 75) * Math.PI / 360) / h;
    const pcx = Math.floor(cam.position.x / 16), pcz = Math.floor(cam.position.z / 16), rc = Math.ceil(T.R / 16);
    const key = pcx + ',' + pcz + ',' + w.dim;
    if (key !== this._key) {
      this._key = key; this.qi = 0; this.queue = [];
      for (let dz = -rc; dz <= rc; dz++) for (let dx = -rc; dx <= rc; dx++) this.queue.push([pcx + dx, pcz + dz]);
      this.queue.sort((a, b) => Math.hypot(a[0] - pcx, a[1] - pcz) - Math.hypot(b[0] - pcx, b[1] - pcz));
      const want = new Set(this.queue.map(([x, z]) => x + ',' + z));
      for (const k of [...this.lists.keys()]) if (!want.has(k)) { this.lists.delete(k); this.needAssemble = true; }
      this.needAssemble = true;   // the near / far bands follow the camera's chunk
    }
    if (this._py === null || Math.abs(cam.position.y - this._py) > 12) { this._py = cam.position.y; for (const k of this.lists.keys()) this.dirty.add(k); }
    // edits first (the same frame), then new / changed chunks, nearest first
    const per = g.mobile ? 1 : 2; let done = 0;
    for (const k of this.dirty) {
      if (done >= per && !this._editNow) break;
      const [cx, cz] = k.split(',').map(Number), L = this.scanChunk(cx, cz, cam.position.y);
      if (L) this.lists.set(k, L); else this.lists.delete(k);
      this.dirty.delete(k); this.needAssemble = true; done++;
    }
    const edit = this._editNow; this._editNow = false;
    for (let i = 0; i < this.queue.length && done < per; i++) {
      const [cx, cz] = this.queue[i], k = cx + ',' + cz, c = w.chunks?.get?.(w.key(cx, cz)), L = this.lists.get(k);
      if (!c) { if (L) { this.lists.delete(k); this.needAssemble = true; } continue; }
      if (L && L.ref === c) continue;
      const N = this.scanChunk(cx, cz, cam.position.y); if (N) { this.lists.set(k, N); this.needAssemble = true; } done++;
    }
    // light settles after a chunk arrives: refresh one column every half second, round robin
    this._refreshT += dt;
    if (done < per && this._refreshT > 0.5 && this.queue.length) {
      this._refreshT = 0; const [cx, cz] = this.queue[this._ri++ % this.queue.length], k = cx + ',' + cz;
      if (this.lists.has(k)) { const N = this.scanChunk(cx, cz, cam.position.y); if (N) { const O = this.lists.get(k); this.lists.set(k, N); if (!sameData(O.data, N.data)) this.needAssemble = true; } }
    }
    this._assembleT += dt;
    if (this.needAssemble && (edit || this._assembleT > 0.1)) { this._assembleT = 0; this.assemble(); }
    this.stats.scanMs = this.stats.scanMs * 0.9 + (performance.now() - t0) * 0.1;
  }
}
function sameData(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
