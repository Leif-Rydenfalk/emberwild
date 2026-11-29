// Ground cover on the grass-block families (foliage builder, Leif 2026-11-29: "we need leaves and grass particles on grass"):
// fallen leaves, petals, twigs, pebbles, pine needles, spore dots and button caps, ember flakes, snow clumps, as tiny
// pixel-art sprites lying flat (some propped at an angle on the blades) on the top of every ground block the grass field
// knows. The same particle approach as grassfield.js: no per-piece CPU data, everything comes from the instance id and the
// field's surface map (ground type, height, light) and canopy map (a tree stands over this column: many more leaves).
// Each family has its own mix: meadow grass a few twigs and petals near the flower patches, leaves under trees; podzol
// needles and leaves; moss leaves and pebbles; mycelium-likes spore dots and button caps; nylium-likes glowing ember flakes
// and ash; snowy grass snow clumps and twigs; dirt / mud / withered pebbles, straw and twigs.
// Cost: K pieces per column within coverR (full 14: 28 x 28 x 4 = 3136 instances of 4 vertices, some 8: 1024), rejected in
// the vertex shader (no ground / beyond the family's count / off screen) before any work; the fragment is a few compares.
import * as THREE from '../vendor/three.module.js';
import { TONE_GLSL } from './sky.js';

export const COVER_K = 4;
const V = `
uniform sampler2D surf, cano, tintMap; uniform float surfS, coverR, time, windStr; uniform vec2 windDir;
uniform vec3 skyLight, ambient, keyDir, keyRad, torchLight; uniform float fogNear, fogFar;
varying vec3 vCol, vLight; varying vec2 vQ; varying vec4 vX;   // vQ: texel coordinates in the piece; vX: fog, kind, glow, size w
flat varying float vH; flat varying vec2 vSz;
vec4 hash42(vec2 p){ vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
float h21(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main(){
  float id = float(gl_InstanceID), side = coverR * 2.0, K = ${COVER_K}.0;
  float k = mod(id, K), ci = floor(id / K);
  vec2 cell = floor(cameraPosition.xz) + vec2(mod(ci, side), floor(ci / side)) - coverR;
  ivec2 ti = ivec2(mod(cell, surfS));
  vec4 T = floor(texelFetch(surf, ti, 0) * 255.0 + 0.5);
  float type = mod(T.b, 16.0), alt = T.b > 127.5 ? 1.0 : 0.0;
  if (type < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float ty = T.r * 256.0 + T.g - 32768.0 + 1.0;
  float d = length(cell + 0.5 - cameraPosition.xz);
  if (d > coverR || abs(ty - cameraPosition.y) > 40.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 c0 = projectionMatrix * viewMatrix * vec4(cell.x + 0.5, ty, cell.y + 0.5, 1.0);
  float mx = 1.2 * projectionMatrix[0][0], my = 1.2 * projectionMatrix[1][1];
  if (abs(c0.x) > c0.w + mx || abs(c0.y) > c0.w + my || c0.w < -1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  bool tree = texelFetch(cano, ti, 0).b > 0.002;
  vec4 H = hash42(cell * 1.91 + k * 17.3 + 5.0), G = hash42(cell * 0.73 + k * 7.9 + 91.0);
  // pieces per column by family (+ leaves under a tree); petals where the meadow's flower patches are (grassfield.js pat1)
  const float NB[11] = float[11](0.0, 0.35, 0.6, 2.6, 0.9, 0.55, 0.7, 1.7, 1.9, 1.6, 0.8);
  bool petals = type == 1.0 && h21(floor(cell / 7.0) + 5.1) > 0.6;
  float n = NB[int(type)] + (tree ? 2.6 : 0.0) + (petals ? 1.2 : 0.0);
  if (k + H.x > n) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // the piece: 0 leaf, 1 petal, 2 twig, 3 pebble, 4 needle, 5 spore dot, 6 button cap, 7 ember flake, 8 ash, 9 snow clump, 10 straw
  float r = G.x, kind;
  if (tree && r < 0.72 && type < 6.5) kind = type == 3.0 && r < 0.3 ? 4.0 : 0.0;
  else if (type == 1.0) kind = petals && r < 0.85 ? 1.0 : r < 0.6 ? 2.0 : 3.0;
  else if (type == 2.0) kind = r < 0.5 ? 0.0 : r < 0.8 ? 3.0 : 2.0;
  else if (type == 3.0) kind = r < 0.55 ? 4.0 : r < 0.8 ? 0.0 : 2.0;
  else if (type == 6.0) kind = r < 0.6 ? 9.0 : 2.0;
  else if (type == 7.0) kind = r < 0.6 ? 5.0 : r < 0.85 ? 6.0 : 3.0;
  else if (type == 8.0) kind = r < 0.55 ? 7.0 : r < 0.85 ? 8.0 : 3.0;
  else if (type == 9.0) kind = r < 0.5 ? 10.0 : r < 0.8 ? 2.0 : 3.0;
  else kind = r < 0.55 ? 3.0 : r < 0.8 ? 2.0 : 10.0;
  // size in texels (w along the piece, h across)
  vec2 sz = kind == 0.0 ? vec2(5.0, 3.0) + floor(G.y * 2.0) : kind == 1.0 ? vec2(2.0) : kind == 2.0 ? vec2(5.0 + floor(G.y * 4.0), 1.0) : kind == 3.0 ? vec2(2.0 + floor(G.y * 2.0))
          : kind == 4.0 ? vec2(4.0, 1.0) : kind == 5.0 ? vec2(1.0) : kind == 6.0 ? vec2(2.0) : kind == 7.0 ? vec2(2.0, 1.0) : kind == 8.0 ? vec2(2.0) : kind == 9.0 ? vec2(3.0 + floor(G.y * 2.0), 2.0) : vec2(4.0, 1.0);
  float yaw = H.y * 6.2832 + (kind < 1.5 ? sin(time * 2.7 + H.z * 6.0) * 0.12 * windStr * windStr : 0.0);
  // most lie flat; a few rest at an angle on the blades (leaves, twigs, needles, straw)
  float tilt = (kind == 0.0 || kind == 2.0 || kind == 4.0 || kind == 10.0) && G.z > 0.6 ? (G.z - 0.6) * 1.2 : 0.0;
  vec2 at = cell + 0.08 + H.zw * 0.84;
  vec3 ax = vec3(cos(yaw), 0.0, sin(yaw)), az = vec3(-sin(yaw), 0.0, cos(yaw));
  vec3 au = normalize(ax * cos(tilt) + vec3(0.0, sin(tilt), 0.0));
  vec2 q = position.xy * sz;                                       // texels from the piece's centre
  vec3 pw = vec3(at.x, ty + 0.006 + 0.004 * k + (tilt > 0.0 ? sz.x * 0.5 / 16.0 * sin(tilt) : 0.0), at.y) + au * q.x / 16.0 + az * q.y / 16.0;
  vQ = q + sz * 0.5; vH = G.w * 97.0; vSz = sz;
  // colour: leaves from the biome's tint toward autumn browns; petals one patch colour; the rest by kind / family
  vec3 tm = pow(texelFetch(tintMap, ivec2(mod(cell, 1024.0)), 0).rgb * 2.0, vec3(2.2));
  vec3 col; float glow = 0.0;
  if (kind == 0.0) col = mix(tm * vec3(0.3, 0.5, 0.2), mix(vec3(0.5, 0.2, 0.03), vec3(0.42, 0.3, 0.08), G.w), smoothstep(0.25, 0.75, H.x + (tree ? 0.0 : 0.4))) * (0.75 + 0.4 * G.y);
  else if (kind == 1.0) { float pk = floor(h21(floor(cell / 7.0) + 2.2) * 4.99); col = pk < 1.0 ? vec3(0.8, 0.78, 0.68) : pk < 2.0 ? vec3(0.75, 0.25, 0.35) : pk < 3.0 ? vec3(0.85, 0.6, 0.06) : pk < 4.0 ? vec3(0.45, 0.2, 0.7) : vec3(0.7, 0.08, 0.05); }
  else if (kind == 2.0) col = vec3(0.16, 0.1, 0.05) * (0.8 + 0.4 * G.y);
  else if (kind == 3.0) col = (type == 8.0 ? vec3(0.12, 0.08, 0.08) : vec3(0.28, 0.27, 0.25)) * (0.75 + 0.5 * G.y);
  else if (kind == 4.0) col = mix(vec3(0.3, 0.14, 0.04), vec3(0.12, 0.2, 0.06), G.y * G.y);
  else if (kind == 5.0) { col = alt > 0.5 ? vec3(0.55, 0.3, 0.9) : vec3(0.8, 0.75, 0.55); glow = 0.5; }
  else if (kind == 6.0) col = alt > 0.5 ? vec3(0.35, 0.15, 0.5) : vec3(0.55, 0.4, 0.3);
  else if (kind == 7.0) { col = alt > 0.5 ? vec3(0.25, 0.95, 0.8) : vec3(1.0, 0.4, 0.06); glow = 0.6 + 0.4 * sin(time * (1.0 + G.y) + G.w * 6.28); }
  else if (kind == 8.0) col = vec3(0.3, 0.29, 0.28) * (0.7 + 0.5 * G.y);
  else if (kind == 9.0) col = vec3(0.9, 0.93, 0.98);
  else col = vec3(0.5, 0.42, 0.2) * (0.8 + 0.4 * G.y);
  vCol = col;
  float sky = floor(T.a / 16.0) / 15.0, blkL = mod(T.a, 16.0) / 15.0, shade = floor(mod(T.b, 64.0) / 16.0) / 3.0;
  float sunVis = smoothstep(0.8, 1.0, sky) * shade;
  vLight = (skyLight * sky * sky + keyRad * 0.6 * max(keyDir.y, 0.15) * sunVis + torchLight * vec3(1.0, 0.48, 0.15) * blkL * blkL + ambient) * (tree ? 0.8 : 1.0);
  vX = vec4(smoothstep(fogNear, fogFar, distance(pw, cameraPosition)), kind, glow, smoothstep(coverR * 0.75, coverR, d));
  gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}`;
const F = `
uniform vec3 fogColor;
varying vec3 vCol, vLight; varying vec2 vQ; varying vec4 vX;
flat varying float vH; flat varying vec2 vSz;
${TONE_GLSL}
const int BAYER4[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayer4(vec2 fc){ ivec2 q = ivec2(fc) & 3; return (float(BAYER4[q.x + q.y * 4]) + 0.5) / 16.0; }
float h21(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main(){
  if (bayer4(gl_FragCoord.xy) < vX.w) discard;                    // the far edge dithers away
  vec2 t = floor(vQ);                                              // this texel of the piece
  float kind = vX.y, r = h21(t + vH);
  vec3 c = vCol * (0.88 + 0.24 * r);
  vec2 sz = vSz, m = sz - 1.0;
  if (kind == 0.0) {                                               // a leaf: pointed ends (the end columns keep the middle rows), a darker midrib
    float mr = floor(m.y * 0.5);
    if ((t.x < 0.5 || t.x > m.x - 0.5) && abs(t.y - mr) > 0.5 && (t.y < 0.5 || t.y > m.y - 0.5)) discard;
    if (abs(t.y - mr) < 0.5 && t.x > 0.5) c *= 0.8;
  } else if (kind == 1.0) {                                        // a petal: one corner rounded off
    if (t.x > 0.5 && t.y > 0.5 && r > 0.5) discard;
  } else if (kind == 3.0 || kind == 9.0 || kind == 6.0) {          // round pebbles, snow clumps, button caps
    if (sz.x > 2.5 && (t.x < 0.5 || t.x > m.x - 0.5) && (t.y < 0.5 || t.y > m.y - 0.5)) discard;   // corners off
    if (kind == 6.0 && r > 0.8) c = vec3(0.85, 0.8, 0.7);
  }
  vec3 col = c * vLight + c * vX.z * 2.0;
  gl_FragColor = vec4(ewOut(mix(col, fogColor, vX.x)), 1.0);
}`;

export class GroundCover {
  constructor(game, u) {
    this.game = game; this.u = u; u.coverR = u.coverR || { value: 0 };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, vertexShader: V, fragmentShader: F, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 0.5; this.mesh.name = 'grassfield-cover'; this.mesh.visible = false;
    game.scene.add(this.mesh);
  }
  setRadius(R) { this.u.coverR.value = R; this.mesh.geometry.instanceCount = R > 0 ? (2 * R) ** 2 * COVER_K : 0; }
  get instances() { return this.mesh.geometry.instanceCount; }
}
