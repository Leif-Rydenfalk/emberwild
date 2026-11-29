// GPU bird flocks (Leif 2026-11-29: "do the bird simulation on the GPU instead; then it should be instant, right, and we
// can do tens of thousands of birds"; "keep everything only on the GPU and not copy back and forth"). The same boids as
// src/flocksim.js (topological neighbours, edge pull, own cruise speed, murmuration turns started on one side, agitation
// waves, breathing, roost descent, hawk dives, geese V with upwash offsets and leader rotation, perching with a landing
// flare, take-off hops, rain to cover, per-species gaits, bank), run as WebGL2 fragment passes on float textures.
// Bird state never leaves the GPU: no readPixels in the frame loop; the CPU only uploads flock parameters (8 vec4 per
// flock, 4 KB a step), perches at spawn, and new terrain-height cells (2 KB rows) as you travel.
//   state      4 RGBA32F textures, ping-ponged (MRT): S0 pos + (state 0 dead / 1 flying / 2 perched + 4 * species),
//              S1 vel + (flock slot + 32 * rank), S2 wing phase, bank, excitation, effort, S3 gait, gait timer, perch timer
//   grid       sort-free spatial hash (3-block cells, 256 x 128 table): NS = 4 point-scatter passes, each keeps the bird
//              with the lowest per-step random key above the previous pass's (depth test LESS) and writes the bird itself
//              (position, index + species) into its RGBA32F table: up to 4 birds per cell read without a dependent
//              fetch; random keys each step, so a crowded cell shows a different 4 each step (no bias); a bird takes
//              its K nearest of the up-to-108 it sees (topological)
//   flocks     FP 8 x 32 params per flock slot (species, mode, texel range, goal, home, roost, turn / wave triggers,
//              leader, perches), PER perches, STAT per-flock centre / count / rms radius / speed reduced on the GPU
//              (two passes, 128 chunks then 1), read back by the sim the next step and never by the CPU
//   terrain    HM 128 x 128 toroidal cells of 4 blocks (height, cell x, cell z, valid), refilled near-first as you move
//   events     spawn (one flock a step, initialised on the GPU from the flock's params: no bird data uploaded), split
//              (half-plane through the flock centre), merge, lead-goose rotation, all one-step uniforms
//   draw       an instanced voxel bird per texel (birds.js V with its attributes replaced by texelFetch of the state)
// The CPU keeps per flock a proxy (goal, home, a dead-reckoned centre) for spawning decisions, audio and light.
// Profile: gpu.prof (GPU ms per pass by EXT_disjoint_timer_query_webgl2, main-thread ms), gpu.bench(n) in a page.
// Fallback: no float render targets (or no WebGL2) -> src/flocksim.js in a worker, as before.
import * as THREE from '../vendor/three.module.js';
import { SP, FLOCK_SIM, FRAME, unpackW } from './flocksim.js';

export const GSLOTS = 32, TW = 256, CS = 3, GW = 256, GH = 128, NS = 4, HMN = 128, HMS = 4, CH = 128, NPER = 16;
export const MODE = { wander: 0, murmur: 1, circle: 2, bat: 3, perch: 4, flit: 5, leave: 6, cross: 7, free: 8 };
const MODE_NAME = Object.fromEntries(Object.entries(MODE).map(([k, v]) => [v, k]));
// species tables (same as flocksim.js T and G)
export const T = [
  [8, 15, 26, 1.0, 7.0, 2.4, 3.2, 1.2, 0.25, 0.5, 7, 6, 14, 1.2], [9, 12, 6, 1.4, 3.0, 1.6, 0.6, 0.0, 0.0, 0.8, 4, 30, 22, 0],
  [5, 8, 7, 3.0, 6.0, 1.2, 0.3, 0.35, 0.05, 0.6, 5, 8, 12, 1.5], [3.5, 7, 14, 1.0, 3.0, 1.5, 0.6, 0.6, 0.1, 1.2, 4, 1.5, 7, 3],
  [6, 9, 5, 2.5, 6.0, 1.0, 0.2, 0.15, 0.03, 0.7, 4, 10, 10, 0.5], [14, 22, 28, 1.8, 5.0, 1.4, 0.5, 0.3, 0.05, 0.7, 5, 14, 6, 9],
  [4, 8, 20, 1.0, 2.5, 1.6, 0.3, 0.3, 0.1, 1.0, 4, 2, 5, 10], [5, 8, 4, 4.0, 8.0, 1.0, 0.2, 0.1, 0.02, 0.6, 3, 14, 14, 0.3],
  [9, 18, 12, 3.0, 3.0, 1.0, 0.0, 0.0, 0.0, 1.0, 2, 10, 0, 0.5]];
export const G = [[6.0, 3, 9, 0.25, 0.7, 1], [2.6, 0, 0, 0, 0, 1], [3.2, 5, 12, 0.4, 1.4, 1], [11, 3, 6, 0.16, 0.38, 2], [2.2, 2, 5, 2.0, 6.0, 1],
  [9.0, 4, 11, 0.8, 2.6, 1], [9.5, 0, 0, 0, 0, 1], [2.4, 3, 8, 1.0, 3.2, 1], [3.0, 2, 5, 3.0, 8.0, 1]];
const f1 = (a) => a.flat().map((v) => (Number.isInteger(v) ? v + '.0' : String(v))).join(', ');

// geese: the rank (row * 2 + side) of the k-th goose of n with nA on side 1: arms alternate, the longer one takes the rest
export function gooseRank(k, n, nA) {
  if (k === 0) return 0;
  const m = n - 1, nB = m - nA, mn = Math.min(nA, nB), j = k - 1;
  if (j < 2 * mn) return ((j >> 1) + 1) * 2 + (j & 1);
  return (mn + (j - 2 * mn) + 1) * 2 + (nA > nB ? 1 : 0);
}
// the lead goose drops back to the end of the shorter arm; the front of the longer one leads (flocksim.js summarize)
export function rotateGeese(ranks, len) {
  const A = len[1] >= len[0] ? 1 : 0, B = 1 - A; let lead = -1;
  for (let k = 0; k < ranks.length; k++) {
    const r = ranks[k];
    if (r === 0) ranks[k] = (len[B] + 1) * 2 + B;
    else if ((r & 1) === A) { if (r - 2 === A) lead = k; ranks[k] = r - 2 === A ? 0 : r - 2; }
  }
  len[A]--; len[B]++;
  return { A, lenB: len[B] - 1, lead };
}
// first-fit ranges over the state texels, coalesced on free
export class RangeAlloc {
  constructor(n) { this.n = n; this.free = [[0, n]]; this.hi = 0; }
  alloc(k) {
    for (let i = 0; i < this.free.length; i++) {
      const [a, len] = this.free[i];
      if (len >= k) { if (len === k) this.free.splice(i, 1); else this.free[i] = [a + k, len - k]; this.hi = Math.max(this.hi, a + k); return a; }
    }
    return -1;
  }
  release(a, k) {
    this.free.push([a, k]); this.free.sort((p, q) => p[0] - q[0]);
    for (let i = 0; i + 1 < this.free.length;) { const p = this.free[i], q = this.free[i + 1]; if (p[0] + p[1] === q[0]) { p[1] += q[1]; this.free.splice(i + 1, 1); } else i++; }
  }
  used() { return this.n - this.free.reduce((s, r) => s + r[1], 0); }
}

const COMMON = `
precision highp float; precision highp int; precision highp sampler2D;
uniform int texW, uSeed;
ivec2 tcOf(int i){ return ivec2(i % texW, i / texW); }
uint hsh(uint x){ x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float hr(int i, int salt){ return float(hsh(uint(i) * 0x9E3779B9u ^ hsh(uint(salt) * 0x85ebca6bu + uint(uSeed))) >> 8) / 16777216.0; }
float hc(int i, int salt){ return float(hsh(uint(i) * 0x9E3779B9u ^ hsh(uint(salt) * 0x85ebca6bu)) >> 8) / 16777216.0; }
ivec2 cellPixC(ivec3 c){ uint h = (uint(c.x) * 73856093u) ^ (uint(c.y) * 19349663u) ^ (uint(c.z) * 83492791u); h = h % ${GW * GH}u; return ivec2(int(h % ${GW}u), int(h / ${GW}u)); }
ivec3 cellOf(vec3 p){ return ivec3(floor(p / ${CS}.0)); }
`;
// the grid scatter: pass 0 keeps the lowest key in each cell, pass k the lowest above pass k-1's
const GRID_V = `${COMMON}
uniform sampler2D S0, PREV; uniform int pass;
flat out vec4 vD;
float keyOf(int i){ return float(hsh(uint(i) ^ (uint(uSeed) * 0x27d4eb2du)) >> 8) / 16777216.0; }
void main(){
  int i = gl_VertexID; vec4 s0 = texelFetch(S0, tcOf(i), 0);
  gl_PointSize = 1.0;
  float st = mod(s0.w, 4.0);
  vD = vec4(s0.xyz, float(i + 1) + 65536.0 * floor(s0.w / 4.0 + 0.01));   // the bird itself: position, index + 1, species
  if (st < 0.5 || st > 1.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  ivec2 c = cellPixC(cellOf(s0.xyz)); float k = keyOf(i);
  if (pass > 0) { float pj = texelFetch(PREV, c, 0).w; if (pj < 0.5 || k <= keyOf(int(mod(pj, 65536.0) + 0.5) - 1)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } }
  gl_Position = vec4((vec2(c) + 0.5) / vec2(${GW}.0, ${GH}.0) * 2.0 - 1.0, k * 2.0 - 1.0, 1.0);
}`;
const GRID_F = `precision highp float;
flat in vec4 vD; layout(location = 0) out vec4 o0;
void main(){ o0 = vD; }`;
const QUAD_V = `uniform float uRows, uH;
void main(){ gl_Position = vec4(position.x, -1.0 + (position.y * 0.5 + 0.5) * 2.0 * uRows / uH, 0.0, 1.0); }`;

// one boids step per bird texel (flocksim.js stepBirds, line for line where it can be)
const SIM_F = `${COMMON}
uniform sampler2D S0, S1, S2, S3, FP, PER, STAT, G0, G1, G2, G3, HM;
uniform float dt, rain; uniform vec3 cam;
uniform ivec4 spawnU; uniform vec4 spawnP, spawnQ;   // slot, start, count, on | x, y, z, spread | heading, perched, nA (geese), n
uniform ivec4 splitU; uniform vec4 splitD;           // from, to, on | dx, dz, share
uniform ivec4 mergeU, rotU, hawkI;                   // from, to, on | slot, A, lenB, on | hawk texels (-1 none)
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2; layout(location = 3) out vec4 o3;
const float TT[126] = float[126](${f1(T)});
const float GG[54] = float[54](${f1(G)});
float Tf(int s, int k){ return TT[s * 14 + k]; }
float Gf(int s, int k){ return GG[s * 6 + k]; }
const int STAR = 0, GOOSE = 1, CROW = 2, SONG = 3, GULL = 4, SWIFT = 5, BAT = 6, RAVEN = 7, HAWK = 8;
vec4 FPf(int c, int slot){ return texelFetch(FP, ivec2(c, slot), 0); }
float Hgt(float x, float z){
  ivec2 c = ivec2(floor(vec2(x, z) / ${HMS}.0)); vec4 h = texelFetch(HM, ivec2(c.x & ${HMN - 1}, c.y & ${HMN - 1}), 0);
  return (h.a > 0.5 && h.g == float(c.x) && h.b == float(c.y)) ? h.r : -1e9;
}
float flapTime(int s, int i, int salt){ return Gf(s, 2) > 0.0 ? (Gf(s, 1) + hr(i, salt) * (Gf(s, 2) - Gf(s, 1))) / Gf(s, 0) : 1e9; }
void dead(){ o0 = vec4(0.0); o1 = vec4(0.0); o2 = vec4(0.0); o3 = vec4(0.0); }
int gooseRank(int k, int n, int nA){
  if (k == 0) return 0;
  int m = n - 1, nB = m - nA, mn = min(nA, nB), j = k - 1;
  if (j < 2 * mn) return ((j >> 1) + 1) * 2 + (j & 1);
  return (mn + (j - 2 * mn) + 1) * 2 + (nA > nB ? 1 : 0);
}
void spawnBird(int i, int k){
  int slot = spawnU.x; vec4 P0 = FPf(0, slot), P6 = FPf(6, slot); int s = int(P0.x);
  float hd = spawnQ.x, spd = (Tf(s, 0) + Tf(s, 1)) * 0.5, sprd = spawnP.w; vec3 p; float rk = float(k);
  if (s == GOOSE) {
    int r = gooseRank(k, int(spawnQ.w), int(spawnQ.z)); rk = float(r);
    float row = float(r >> 1), side = (r & 1) == 1 ? 1.0 : -1.0, c = cos(hd), s2 = sin(hd);
    p = vec3(spawnP.x - c * row * 1.25 - s2 * side * row * 1.45, spawnP.y + (hr(i, 1) - 0.5) * 0.3, spawnP.z - s2 * row * 1.25 + c * side * row * 1.45);
  } else {
    float r = sprd * pow(hr(i, 2), 1.0 / 3.0), a = hr(i, 3) * 6.283, b = acos(2.0 * hr(i, 4) - 1.0);
    p = spawnP.xyz + vec3(r * sin(b) * cos(a), r * cos(b) * 0.5, r * sin(b) * sin(a));
  }
  float jit = s == GOOSE ? 0.0 : 0.5;
  vec3 v = vec3(cos(hd) * spd + (hr(i, 5) - 0.5) * spd * jit, (hr(i, 6) - 0.5) * jit, sin(hd) * spd + (hr(i, 7) - 0.5) * spd * jit);
  float st = 1.0, tm = 0.0;
  int nP = int(P6.w);
  if (spawnQ.y > 0.5 && nP > 0) { vec3 pp = texelFetch(PER, ivec2(k % nP, slot), 0).xyz; p = pp + vec3((hr(i, 8) - 0.5) * 0.8, 0.0, (hr(i, 9) - 0.5) * 0.8); st = 2.0; tm = 2.0 + hr(i, 10) * 10.0; v = vec3(v.x * 0.001, 0.0, v.z * 0.001); }
  o0 = vec4(p, st + 4.0 * float(s)); o1 = vec4(v, float(slot) + 32.0 * rk);
  o2 = vec4(hr(i, 11), 0.0, 0.0, 1.0); o3 = vec4(0.0, flapTime(s, i, 12) * hr(i, 13), tm, 0.0);
}
void main(){
  ivec2 tc = ivec2(gl_FragCoord.xy); int i = tc.x + tc.y * texW;
  if (spawnU.w == 1 && i >= spawnU.y && i < spawnU.y + spawnU.z) { spawnBird(i, i - spawnU.y); return; }
  vec4 s0 = texelFetch(S0, tc, 0);
  float st = mod(s0.w, 4.0);
  if (st < 0.5) { dead(); return; }
  vec4 s1 = texelFetch(S1, tc, 0), s2 = texelFetch(S2, tc, 0), s3 = texelFetch(S3, tc, 0);
  int slot = int(mod(s1.w, 32.0) + 0.5); float rk = floor(s1.w / 32.0 + 0.001);
  if (mergeU.z == 1 && slot == mergeU.x) slot = mergeU.y;
  vec4 P0 = FPf(0, slot); int mode = int(P0.y + 0.5);
  if (mode >= 8) { dead(); return; }
  vec3 p = s0.xyz, v = s1.xyz;
  if (splitU.z == 1 && slot == splitU.x && st < 1.5) {
    vec4 C = texelFetch(STAT, ivec2(0, slot), 0);
    if ((p.x - C.x) * splitD.x + (p.z - C.z) * splitD.y > 0.0 && hc(i, 77) < splitD.z) { slot = splitU.y; P0 = FPf(0, slot); mode = int(P0.y + 0.5); }
  }
  if (rotU.w == 1 && slot == rotU.x) {   // lead goose to the end of the shorter arm (rotateGeese)
    int r = int(rk + 0.5), A = rotU.y, B = 1 - A;
    if (r == 0) rk = float((rotU.z + 1) * 2 + B); else if ((r & 1) == A) rk = float(r - 2 == A ? 0 : r - 2);
  }
  int s = int(P0.x + 0.5);
  float ph = s2.x, bk = s2.y, ex = s2.z, ef = s2.w, gm = s3.x, gt = s3.y, tm = s3.z;
  vec4 P1 = FPf(1, slot), P2 = FPf(2, slot), P3 = FPf(3, slot), P4 = FPf(4, slot), P5 = FPf(5, slot), P6 = FPf(6, slot);
  float pv = 0.9 + 0.2 * hc(i, 99), age = P5.x;
  vec3 dc = p - cam; float dc2 = dot(dc, dc);
  if (dc2 > 320.0 * 320.0 || (mode == 6 && dc2 > 240.0 * 240.0)) { dead(); return; }
  // predators: the player on foot, hawks diving
  vec3 fv = vec3(0.0); float scared = 0.0, fr = Tf(s, 12);
  if (fr > 0.0 && dc2 < fr * fr) { float d = sqrt(dc2) + 0.01, k = (fr - d) / fr; fv += vec3(dc.x / d * k, max(0.3, dc.y / d) * k, dc.z / d * k); scared = k; }
  if (s != HAWK) for (int h = 0; h < 4; h++) {
    int hi = hawkI[h]; if (hi < 0) continue;
    vec3 hd = p - texelFetch(S0, tcOf(hi), 0).xyz; float d2 = dot(hd, hd);
    if (d2 < 100.0) { float d = sqrt(d2) + 0.01, k = (10.0 - d) / 10.0; fv += hd / d * k * 1.5; scared = max(scared, k); }
  }
  if (st > 1.5) {   // perched: sit, hop now and then, take off when scared, rested, or the flock moves on
    tm -= dt; bk = 0.0; gm = 0.0;
    if (s == SONG && hr(i, 20) < dt * 0.4) { p.x += (hr(i, 21) - 0.5) * 0.5; p.z += (hr(i, 22) - 0.5) * 0.5; v = vec3((hr(i, 23) - 0.5) * 0.002, 0.0, (hr(i, 24) - 0.5) * 0.002); }
    if (scared > 0.05 || (tm <= 0.0 && rain < 0.5) || mode == 6) {
      st = 1.0;
      float a = scared > 0.05 ? atan(dc.z, dc.x) + (hr(i, 25) - 0.5) : hr(i, 25) * 6.283, vm = Tf(s, 1);
      v = vec3(cos(a) * vm * 0.55, vm * 0.7 + 1.5, sin(a) * vm * 0.55); p.y += 0.12;   // the take-off hop
      gm = 0.0; gt = 0.45 + hr(i, 26) * 0.3; ef = 1.5;
    }
    o0 = vec4(p, st + 4.0 * float(s)); o1 = vec4(v, float(slot) + 32.0 * rk); o2 = vec4(ph, bk, ex, ef); o3 = vec4(gm, gt, tm, 0.0);
    return;
  }
  bool murmur = s == STAR && mode == 1;
  vec4 C = texelFetch(STAT, ivec2(0, slot), 0), C2 = texelFetch(STAT, ivec2(1, slot), 0);
  if (C.w < 0.5) { C = vec4(P2.xyz, 0.0); C2 = vec4(4.0, 0.0, 0.0, 0.0); }
  float rr = C2.x, bth = P3.x;
  // neighbours: the K nearest of its own kind among the birds the grid shows in the 27 cells around (topological)
  float sepR = Tf(s, 3) * (murmur ? 1.0 + 0.35 * bth : 1.0), sepR2 = sepR * sepR, aliR2 = Tf(s, 4) * Tf(s, 4);
  int K = int(Tf(s, 10)), nk = 0;
  float nbD[8]; int nbJ[8]; vec3 nbP[8];
  vec3 sep = vec3(0.0);
  ivec3 bc = cellOf(p); vec3 l = p - vec3(bc) * ${CS}.0;
  for (int b1 = 0; b1 < 3; b1++) for (int b2 = 0; b2 < 3; b2++) for (int b3 = 0; b3 < 3; b3++) {   // own cell first
    int a1 = b1 == 2 ? 1 : -b1, a2 = b2 == 2 ? 1 : -b2, a3 = b3 == 2 ? 1 : -b3;
    float fx = a1 < 0 ? l.x : a1 > 0 ? ${CS}.0 - l.x : 0.0, fy = a2 < 0 ? l.y : a2 > 0 ? ${CS}.0 - l.y : 0.0, fz = a3 < 0 ? l.z : a3 > 0 ? ${CS}.0 - l.z : 0.0;
    float fd = fx * fx + fy * fy + fz * fz;
    if (fd > aliR2 || (nk == K && fd > nbD[K - 1] && fd > sepR2)) continue;
    ivec2 cp = cellPixC(bc + ivec3(a1, a2, a3));
    vec4 t0 = texelFetch(G0, cp, 0); if (t0.w < 0.5) continue;
    for (int q = 0; q < ${NS}; q++) {   // the grid holds the birds themselves: no dependent fetch per candidate
      if (q == 1) t0 = texelFetch(G1, cp, 0); else if (q == 2) t0 = texelFetch(G2, cp, 0); else if (q == 3) t0 = texelFetch(G3, cp, 0);
      if (t0.w < 0.5) break;
      int j = int(mod(t0.w, 65536.0) + 0.5) - 1; if (j == i) continue;
      vec3 d = t0.xyz - p; float d2 = dot(d, d);
      if (d2 > aliR2) continue;
      if (d2 < sepR2 && d2 > 1e-6) sep -= d / d2;
      if (int(t0.w / 65536.0) != s) continue;
      if (nk < K || d2 < nbD[K - 1]) {
        int m = nk < K ? nk : K - 1; if (nk < K) nk++;
        for (int z = 7; z > 0; z--) { if (z > m) continue; if (nbD[z - 1] <= d2) break; nbD[z] = nbD[z - 1]; nbJ[z] = nbJ[z - 1]; nbP[z] = nbP[z - 1]; m = z - 1; }
        nbD[m] = d2; nbJ[m] = j; nbP[m] = d;
      }
    }
  }
  vec3 u = sep * Tf(s, 5);
  float border = 0.0, wave = 0.0;
  if (nk > 0) {
    vec3 al = vec3(0.0), q = vec3(0.0); float dm = 0.0; bool hot = false;
    for (int k = 0; k < 8; k++) {
      if (k >= nk) break;
      ivec2 tj = tcOf(nbJ[k]); al += texelFetch(S1, tj, 0).xyz; q += nbP[k]; dm += sqrt(nbD[k]);
      float e = texelFetch(S2, tj, 0).z; if (e > 0.4 && e < 0.93) hot = true;   // a neighbour rolled 30-270 ms ago
    }
    float fn = float(nk); al /= fn; q /= fn; dm /= fn;
    border = min(1.0, length(q) / (dm + 1e-3));   // edge birds: all neighbours to one side, pulled in harder
    float wc = Tf(s, 7) * (1.0 + 2.5 * border * border);
    u += (al - v) * Tf(s, 6) * 0.5 + q * wc;
    if (murmur && hot && ex == 0.0) ex = 1.0;
  }
  if (murmur) {   // excitation: set off at one edge, copied from neighbours, refractory after
    if (P3.z > 0.5 && ex == 0.0 && dot(p.xz - C.xz, P5.zw) > rr * 0.9) ex = 1.0;
    if (scared > 0.2 && ex == 0.0) ex = 1.0;
    if (ex > 0.0) { ex -= dt * 2.2; if (ex <= 0.0) ex = -0.6; } else if (ex < 0.0) { ex += dt * 1.5; if (ex > 0.0) ex = 0.0; }
    wave = max(ex, 0.0);
  }
  float vMax = Tf(s, 1), hs0 = length(v.xz) + 1e-4, flare = 0.0, rf = P2.w;
  vec3 goalP = P1.xyz;
  if (s == GOOSE && P6.x >= 0.0 && int(P6.x + 0.5) != i) {   // V slot behind the leader, out to its side, riding the upwash
    ivec2 tl = tcOf(int(P6.x + 0.5)); vec4 l0 = texelFetch(S0, tl, 0), l1 = texelFetch(S1, tl, 0), l2 = texelFetch(S2, tl, 0);
    if (mod(l0.w, 4.0) > 0.5) {
      float lv = length(l1.xz) + 1e-4; vec2 fl = l1.xz / lv; float row = floor(rk / 2.0 + 0.01), side = mod(rk, 2.0) > 0.5 ? 1.0 : -1.0;
      float back = row * 1.25 + 0.22 * sin(age * 0.13 + pv * 31.0), lat = row * 1.45 + 0.16 * sin(age * 0.17 + pv * 23.0);
      vec3 g = vec3(l0.x - fl.x * back - fl.y * side * lat, l0.y - row * 0.04 + 0.22 * sin(age * 0.8 - row * 0.55), l0.z - fl.y * back + fl.x * side * lat);
      u += (g - p) * 1.5 + (l1.xyz - v) * 1.2;
      float dp = (l2.x - row * 0.17) - ph; dp -= floor(dp + 0.5); ph += dp * min(1.0, dt * 1.2);   // wingbeats locked down the arm
    }
  } else if (mode == 4 || mode == 5) {   // to a perch: each bird its own branch
    int nP = int(P6.w + 0.5);
    if (nP > 0) {
      vec3 pp = texelFetch(PER, ivec2(int(mod(rk + P6.z, float(nP))), slot), 0).xyz;
      vec3 e = pp - p; float d = length(e) + 1e-3, want = min(Tf(s, 1), d * 1.2 + 0.8);
      u += (e / d * want - v) * 2.5;
      if (mode == 4 && d < 2.6) { flare = 1.0; u.y += 1.5; }   // landing: body up, wings spread, braking
      if (d < 0.6 && mode == 4) {
        p = pp + vec3((hr(i, 27) - 0.5) * 0.6, 0.0, (hr(i, 28) - 0.5) * 0.6); tm = max(1.0, P6.y) * (3.0 + hr(i, 29) * 12.0);
        o0 = vec4(p, 2.0 + 4.0 * float(s)); o1 = vec4(v.x * 0.001, 0.0, v.z * 0.001, float(slot) + 32.0 * rk); o2 = vec4(ph, 0.0, ex, ef); o3 = vec4(0.0, gt, tm, 0.0);
        return;
      }
    }
  } else if (murmur) {
    // cruise speed of its own, faster in a wave, swelling with the breath
    float spd0 = length(v) + 1e-4, v0 = 11.5 * pv * (1.0 + 0.3 * wave) * (1.0 + 0.07 * bth);
    u += v / spd0 * (v0 - spd0) * 2.2;
    // the roost: circle over it; outside its radius steer back
    vec2 r = P2.xz - p.xz; float dh = length(r) + 1e-3, R0 = P1.w * (1.0 - 0.8 * rf);
    if (dh > R0) u.xz += r / dh * min(9.0, (dh - R0) * 0.35);
    float hg = P4.w, gyT = rf > 0.0 ? P1.y * (1.0 - rf) + (hg + 1.0) * rf : P1.y;
    if (rf > 0.3 && (dh < R0 + 10.0 || rf >= 1.0) && p.y < hg + 2.5) { dead(); return; }   // into the reeds
    u.y += (gyT - p.y) * (0.12 + rf * 0.5) - v.y * 0.1;
    if (P3.y > 0.0) {   // a turn: the birds on its starting side take the new heading; the rest follow neighbours
      vec2 hc2 = P2.xz - C.xz; bool isFar = length(hc2) > P1.w * 0.9;
      float a = isFar ? atan(hc2.y, hc2.x) + (P4.x - 0.5) * 0.8 : P4.x * 6.283;
      bool hi = C.y - max(Hgt(C.x, C.z), P2.y - 40.0) > 24.0;
      float dive = P4.y < 0.25 ? (fract(P4.y * 13.7) < 0.5 && hi ? -0.45 : 0.4) : (P1.y - C.y) * 0.03;
      vec3 td = normalize(vec3(cos(a), clamp(dive, -0.5, 0.5), sin(a)));
      float b = a + P4.z;
      if (dot(p.xz - C.xz, vec2(cos(b), sin(b))) > rr * 0.45) u += vec3((td.x * v0 - v.x) * 1.5, (td.y * v0 - v.y) * 1.1, (td.z * v0 - v.z) * 1.5);
    }
    if (wave > 0.0) { float k = wave * 6.0 * P3.w; u.x += -v.z / hs0 * k; u.z += v.x / hs0 * k; u.y -= wave * 3.0; }   // the dark band
    vec3 o = C.xyz - p; float od = length(o) + 1e-3, R = 6.0 + pow(max(C.w, 1.0), 1.0 / 3.0) * 2.2;
    u += o * 0.05;
    if (od > R) u += o / od * min(16.0, (od - R) * 0.5);
  } else {
    vec3 e = goalP - p; float d = length(e) + 1e-3, w = Tf(s, 9), vg = vMax * (0.85 + 0.15 * pv);
    u += vec3((e.x / d * vg - v.x) * w, (e.y / d * vg - v.y) * w * 0.6, (e.z / d * vg - v.z) * w);
    if (s != HAWK && C.w > 0.5) u += (C.xyz - p) * Tf(s, 8) * 0.1;
  }
  if (s == HAWK) {   // hunt: dive at the nearest flock's centre now and then
    float bd = 1e12; vec3 bp = vec3(0.0);
    for (int q = 0; q < ${GSLOTS}; q++) {
      vec4 Q0 = FPf(0, q); if (Q0.y > 7.5 || int(Q0.x + 0.5) == HAWK) continue;
      vec4 Qc = texelFetch(STAT, ivec2(0, q), 0); if (Qc.w <= 8.0) continue;
      vec2 e = Qc.xz - p.xz; float d2 = dot(e, e); if (d2 < bd) { bd = d2; bp = Qc.xyz; }
    }
    if (bd < 120.0 * 120.0 && sin(age * 0.15 + pv * 30.0) > 0.2) { vec3 e = bp - p; float d = length(e) + 1e-3; u += (e / d * Tf(s, 1) - v) * 2.0; scared = max(scared, 0.01); }
  }
  float jt = Tf(s, 13); if (jt > 0.0) u += vec3(hr(i, 30) - 0.5, (hr(i, 31) - 0.5) * 0.5, hr(i, 32) - 0.5) * jt;
  if (scared > 0.0) u += fv * Tf(s, 2) * 2.5;
  // terrain: stay clear of the ground (and ahead of it); a hard floor; a ceiling
  float clr = (mode == 4 || mode == 5) ? 0.5 : Tf(s, 11) * (1.0 - rf);
  float h0 = Hgt(p.x, p.z), h1 = Hgt(p.x + v.x * 1.5, p.z + v.z * 1.5), h = max(h0, h1), floorY = h + clr;
  bool above = h > -1e8 && p.y > h0 - 3.0 && !(s == BAT && mode == 3);
  bool low = above && p.y < floorY;
  if (low) u.y += (floorY - p.y) * 3.0 + max(0.0, -v.y) * 2.0;
  if (p.y > 300.0) u.y -= p.y - 300.0;
  // integrate with an acceleration cap, then clamp speed
  float am = length(u), acap = Tf(s, 2) * (scared > 0.0 || wave > 0.0 ? 2.0 : 1.0);
  if (am > acap) u *= acap / am;
  vec3 nv = v + u * dt;
  // gait: flap bursts and glides; effort sets the wingbeat rate
  float climb = nv.y / vMax, eft = clamp(0.95 + climb * 0.7 + min(am, acap) / acap * 0.25 + scared * 0.6 + wave * 0.4 + flare * 0.3, 0.6, 1.5);
  ef += (eft - ef) * min(1.0, dt * 4.0);
  if (flare > 0.0) gm = 3.0; else if (gm > 2.5) { gm = 0.0; gt = flapTime(s, i, 40); }
  if (gm < 0.5) {
    ph = fract(ph + dt * Gf(s, 0) * pv * ef);
    gt -= dt;
    if (gt <= 0.0) {
      if (Gf(s, 2) > 0.0 && climb < 0.3 && scared == 0.0 && wave == 0.0 && !low && s != BAT) { gm = Gf(s, 5); gt = (Gf(s, 3) + hr(i, 41) * (Gf(s, 4) - Gf(s, 3))) * (climb < -0.15 ? 1.6 : 1.0); }
      else gt = flapTime(s, i, 42) * 0.5;
    }
    if (s == SONG) nv.y += 5.5 * dt;   // the lift of a burst, paid back by the fall with wings shut
  } else if (gm < 2.5) {
    if (gm > 1.5) nv.y -= 7.0 * dt;   // bounding: a short ballistic fall
    else { nv.y -= 0.6 * dt; nv.xz *= 1.0 - 0.06 * dt; }   // a glide sinks and slows a little
    gt -= dt;
    if (gt <= 0.0 || scared > 0.0 || wave > 0.0 || low || climb > 0.45) { gm = 0.0; gt = flapTime(s, i, 43); ph = 0.75 + hr(i, 44) * 0.1; }
  } else ph = fract(ph + dt * Gf(s, 0) * 1.4);
  float spd = length(nv) + 1e-6, lo = (mode == 4 || mode == 5) ? 1.0 : Tf(s, 0), hiS = vMax * (scared > 0.0 ? 1.4 : wave > 0.0 ? 1.25 : 1.0);
  if (spd > hiS) { nv *= hiS / spd; spd = hiS; } else if (spd < lo) { nv *= lo / spd; spd = lo; }
  if (abs(nv.y) > spd * 0.7) nv.y *= 0.9;   // no birds flying straight up or down for long
  // bank into the turn: roll from the turn rate (centripetal acceleration against gravity), a wave rolls harder
  float hs1 = length(nv.xz) + 1e-4, yaw = (v.x * nv.z - v.z * nv.x) / (hs0 * hs1 * dt + 1e-6);
  float bt = clamp(atan(yaw * hs1 / 9.8 * 1.3) + wave * 0.9 * P3.w, -1.25, 1.25);
  bk += (bt - bk) * min(1.0, dt * 7.0);
  vec3 np = p + nv * dt; if (above) np.y = max(np.y, h0 + 0.3);
  o0 = vec4(np, 1.0 + 4.0 * float(s)); o1 = vec4(nv, float(slot) + 32.0 * rk); o2 = vec4(ph, bk, ex, ef); o3 = vec4(gm, gt, tm, 0.0);
}`;
// per-flock sums, 128 chunks of each flock's texel range, then one pixel per flock
const RED1_F = `${COMMON}
uniform sampler2D S0, S1, FP;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
void main(){
  int c = int(gl_FragCoord.x), slot = int(gl_FragCoord.y);
  vec4 P0 = texelFetch(FP, ivec2(0, slot), 0); o0 = vec4(0.0); o1 = vec4(0.0);
  if (P0.y > 7.5) return;
  int start = int(P0.z + 0.5), cnt = int(P0.w + 0.5), per = (cnt + ${CH - 1}) / ${CH}, a = start + c * per, b = min(start + cnt, a + per);
  vec3 H0 = texelFetch(FP, ivec2(2, slot), 0).xyz;
  for (int k = 0; k < 4096; k++) {
    int j = a + k; if (j >= b) break;
    ivec2 tj = tcOf(j); vec4 t0 = texelFetch(S0, tj, 0); float st = mod(t0.w, 4.0); if (st < 0.5) continue;
    vec4 t1 = texelFetch(S1, tj, 0); if (int(mod(t1.w, 32.0) + 0.5) != slot) continue;
    vec3 d = t0.xyz - H0; o0 += vec4(d, 1.0); o1 += vec4(dot(d, d), length(t1.xyz), st > 1.5 ? 1.0 : 0.0, 0.0);
  }
}`;
const RED2_F = `precision highp float; precision highp sampler2D;
uniform sampler2D R0, R1, FP; layout(location = 0) out vec4 o0;
void main(){
  int x = int(gl_FragCoord.x), slot = int(gl_FragCoord.y);
  vec4 A = vec4(0.0), B = vec4(0.0);
  for (int c = 0; c < ${CH}; c++) { A += texelFetch(R0, ivec2(c, slot), 0); B += texelFetch(R1, ivec2(c, slot), 0); }
  vec3 H0 = texelFetch(FP, ivec2(2, slot), 0).xyz;
  float n = max(A.w, 1.0); vec3 m = A.xyz / n;
  if (x == 0) o0 = vec4(H0 + m, A.w);
  else o0 = vec4(sqrt(max(1.0, B.x / n - dot(m, m))), B.y / n, B.z, A.w);
}`;
// the draw: birds.js V with its two instance attributes read from the state textures instead
export function gpuBirdVertex(V) {
  const head = `uniform sampler2D S0, S1, S2, S3; uniform int texW; uniform float cullD;
vec4 bA, bB;
bool fetchBird(){
  int i = gl_InstanceID; ivec2 tc = ivec2(i % texW, i / texW);
  vec4 s0 = texelFetch(S0, tc, 0); float st = mod(s0.w, 4.0);
  if (st < 0.5 || length(cameraPosition - s0.xyz) > cullD) return false;
  vec4 s1 = texelFetch(S1, tc, 0), s2 = texelFetch(S2, tc, 0), s3 = texelFetch(S3, tc, 0);
  float perched = st > 1.5 ? 1.0 : 0.0, sp = floor(s0.w / 4.0 + 0.01), slot = mod(s1.w, 32.0);
  bA = vec4(s0.xyz, sp + fract(s2.x) * 0.99);
  float gait = perched > 0.5 ? 0.0 : s3.x, bq = perched > 0.5 ? 32.0 : floor((clamp(s2.y, -1.3, 1.3) / 1.3 * 0.5 + 0.5) * 63.0 + 0.5), eq = clamp(floor((s2.w - 0.5) * 15.0 + 0.5), 0.0, 15.0);
  bB = vec4(s1.xyz, floor(slot + 0.5) + 32.0 * perched + 64.0 * gait + 256.0 * bq + 16384.0 * eq);
  return true;
}
`;
  const out = V.replace(/attribute vec4 bA;[^\n]*\n/, head).replace(/attribute vec4 bB;[^\n]*\n/, '').replace('void main(){', 'void main(){\n  if (!fetchBird()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vFade = 0.0; return; }');
  if (out === V || !out.includes('fetchBird()')) throw new Error('gpuflock: bird vertex shader layout changed');
  return out;
}

const rnd = Math.random;
export class GpuFlocks {
  // capable: WebGL2 with float colour attachments (EXT_color_buffer_float); everything else uses the worker
  static capable(renderer) {
    try { const gl = renderer.getContext(); return !!(renderer.capabilities.isWebGL2 && gl.getExtension('EXT_color_buffer_float')); } catch (e) { return false; }
  }
  constructor(game, parent, opts) {
    this.game = game; const r = this.renderer = game.renderer; this.gl = r.getContext();
    this.MAX = opts.max; this.TH = Math.ceil(this.MAX / TW); this.alloc = new RangeAlloc(this.TH * TW);
    const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false, ...o });
    this.st = [rt(TW, this.TH, { count: 4 }), rt(TW, this.TH, { count: 4 })]; this.cur = 0;
    this.gridRT = Array.from({ length: NS }, () => rt(GW, GH, { depthBuffer: true }));
    this.red1 = rt(CH, GSLOTS, { count: 2 }); this.stat = rt(2, GSLOTS);
    const dtex = (w, h) => { const t = new THREE.DataTexture(new Float32Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
    this.fp = dtex(8, GSLOTS); this.per = dtex(NPER, GSLOTS); this.hm = dtex(HMN, HMN);
    for (let s = 0; s < GSLOTS; s++) this.fp.image.data[s * 32 + 1] = MODE.free;
    this.hmKey = new Int32Array(HMN * HMN * 2).fill(0x7fffffff); this.hmDirty = new Uint8Array(HMN); this.hmAny = false;
    const common = { texW: { value: TW }, uSeed: { value: 1 } };
    const mat = (o) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...o });
    this.uSim = { ...common, S0: { value: null }, S1: { value: null }, S2: { value: null }, S3: { value: null }, FP: { value: this.fp }, PER: { value: this.per }, STAT: { value: this.stat.texture }, G0: { value: this.gridRT[0].texture }, G1: { value: this.gridRT[1].texture }, G2: { value: this.gridRT[2].texture }, G3: { value: this.gridRT[3].texture }, HM: { value: this.hm },
      dt: { value: 0 }, rain: { value: 0 }, cam: { value: new THREE.Vector3() }, spawnU: { value: new THREE.Vector4() }, spawnP: { value: new THREE.Vector4() }, spawnQ: { value: new THREE.Vector4() },
      splitU: { value: new THREE.Vector4() }, splitD: { value: new THREE.Vector4() }, mergeU: { value: new THREE.Vector4() }, rotU: { value: new THREE.Vector4() }, hawkI: { value: new THREE.Vector4(-1, -1, -1, -1) }, uRows: { value: 1 }, uH: { value: this.TH } };
    this.mSim = mat({ uniforms: this.uSim, vertexShader: QUAD_V, fragmentShader: SIM_F });
    this.uGrid = { ...common, S0: { value: null }, PREV: { value: null }, pass: { value: 0 } };
    this.mGrid = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.uGrid, vertexShader: GRID_V, fragmentShader: GRID_F, depthTest: true, depthWrite: true, depthFunc: THREE.LessDepth, blending: THREE.NoBlending });
    this.uRed1 = { ...common, S0: { value: null }, S1: { value: null }, FP: { value: this.fp }, uRows: { value: GSLOTS }, uH: { value: GSLOTS } };
    this.mRed1 = mat({ uniforms: this.uRed1, vertexShader: QUAD_V, fragmentShader: RED1_F });
    this.uRed2 = { R0: { value: this.red1.textures[0] }, R1: { value: this.red1.textures[1] }, FP: { value: this.fp }, uRows: { value: GSLOTS }, uH: { value: GSLOTS } };
    this.mRed2 = mat({ uniforms: this.uRed2, vertexShader: QUAD_V, fragmentShader: RED2_F });
    this.cam = new THREE.Camera();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mSim); this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.name = 'birds-gpu'; this.qScene.add(this.quad);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.TH * TW * 3), 3));
    this.pts = new THREE.Points(pg, this.mGrid); this.pts.frustumCulled = false;
    this.pScene = new THREE.Scene(); this.pScene.name = 'birds-gpu'; this.pScene.add(this.pts);
    // the draw
    const g = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'part', 'shade']) g.setAttribute(k, opts.geo.attributes[k]); if (opts.geo.index) g.setIndex(opts.geo.index);
    g.instanceCount = 0; this.geo = g;
    this.lit = Array.from({ length: GSLOTS }, () => new THREE.Vector3(1, 1, 1));
    this.uDraw = { ...opts.uniforms, simAge: { value: 0 }, flockLit: { value: this.lit }, S0: { value: null }, S1: { value: null }, S2: { value: null }, S3: { value: null }, texW: { value: TW }, cullD: { value: 400 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uDraw, vertexShader: gpuBirdVertex(opts.V), fragmentShader: opts.F, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.name = 'birds-gpu'; parent.add(this.mesh);
    // flocks (CPU side: parameters and proxies only)
    this.slots = new Array(GSLOTS).fill(null); this.cool = new Int32Array(GSLOTS); this.nextId = 1; this.groups = new Map();
    this.queue = []; this.ev = {}; this.stepNo = 0; this.inited = false;
    this.prof = { gridMs: 0, simMs: 0, redMs: 0, drawMs: 0, mainMs: 0, hmMs: 0, steps: 0, uploads: 0 };
    this.tq = this.gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.qs = []; this.profOn = false;
    this.mesh.onBeforeRender = () => this.qBegin('draw'); this.mesh.onAfterRender = () => this.qEnd();
    this.setUniformTex();
  }
  // --- timer queries (only on frames where src/perf.js is not timing, so queries never nest) ---
  qBegin(name) {
    if (!this.profOn || !this.tq || this.qOpen || this.game.perf?.open || this.game.perf?.timing) return;
    const q = this.gl.createQuery(); this.gl.beginQuery(this.tq.TIME_ELAPSED_EXT, q); this.qOpen = [q, name];
  }
  qEnd() { if (!this.qOpen) return; this.gl.endQuery(this.tq.TIME_ELAPSED_EXT); this.qs.push(this.qOpen); this.qOpen = null; }
  qPoll() {
    const gl = this.gl; if (!this.tq || !this.qs.length) return;
    if (gl.getParameter(this.tq.GPU_DISJOINT_EXT)) { for (const [q] of this.qs) gl.deleteQuery(q); this.qs.length = 0; return; }
    while (this.qs.length && gl.getQueryParameter(this.qs[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [q, name] = this.qs.shift(), ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q);
      const k = name + 'Ms'; this.prof[k] = this.prof[k] ? this.prof[k] * 0.9 + ms * 0.1 : ms;
    }
  }
  setUniformTex() {
    const a = this.st[this.cur].textures, b = this.uDraw;
    b.S0.value = a[0]; b.S1.value = a[1]; b.S2.value = a[2]; b.S3.value = a[3];
  }
  pass(rt, material, rows, H) {
    this.quad.material = material; material.uniforms.uRows.value = rows; material.uniforms.uH.value = H;
    this.renderer.setRenderTarget(rt); this.renderer.renderBufferDirect(this.cam, this.qScene, this.quad.geometry, material, this.quad, null);   // no scene walk
  }
  // --- terrain: near cells first, one 2 KB row per changed texture row ---
  heightTick(cam, colH, budgetMs = 0.25) {
    const t0 = performance.now(), ccx = Math.floor(cam.x / HMS), ccz = Math.floor(cam.z / HMS), H2 = HMN >> 1, d = this.hm.image.data, K = this.hmKey;
    if (this.hmCx === ccx && this.hmCz === ccz && this.hmDone) return;
    this.hmCx = ccx; this.hmCz = ccz; let done = true;
    outer: for (let r = 0; r < HMN; r++) {
      const cz = ccz + (r & 1 ? (r + 1) >> 1 : -(r >> 1)), tz = cz & (HMN - 1);
      for (let c = 0; c < HMN; c++) {
        const cx = ccx - H2 + c, tx = cx & (HMN - 1), k = tz * HMN + tx;
        if (K[k * 2] === cx && K[k * 2 + 1] === cz) continue;
        if ((c & 7) === 0 && performance.now() - t0 > budgetMs) { done = false; break outer; }
        const h = colH(cx * HMS + 2, cz * HMS + 2);
        K[k * 2] = cx; K[k * 2 + 1] = cz; d[k * 4] = h; d[k * 4 + 1] = cx; d[k * 4 + 2] = cz; d[k * 4 + 3] = 1;
        this.hmDirty[tz] = 1; this.hmAny = true;
      }
    }
    this.hmDone = done; this.prof.hmMs = this.prof.hmMs * 0.95 + (performance.now() - t0) * 0.05;
  }
  ground(x, z) {
    const cx = Math.floor(x / HMS), cz = Math.floor(z / HMS), k = (cz & (HMN - 1)) * HMN + (cx & (HMN - 1));
    return this.hmKey[k * 2] === cx && this.hmKey[k * 2 + 1] === cz ? this.hm.image.data[k * 4] : null;
  }
  uploadHeights() {
    if (!this.hmAny) return;
    const D = this.hmDirty; this.hmAny = false;
    const p = this.renderer.properties.get(this.hm);
    if (!p.__webglTexture) { this.hm.needsUpdate = true; D.fill(0); return; }   // first upload: three does it whole
    const gl = this.gl; this.renderer.state.bindTexture(gl.TEXTURE_2D, p.__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (let a = 0; a < HMN; a++) {   // each run of changed rows: one sub-upload
      if (!D[a]) continue; let b = a; while (b + 1 < HMN && D[b + 1]) b++;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, a, HMN, b - a + 1, gl.RGBA, gl.FLOAT, this.hm.image.data, a * HMN * 4);
      this.prof.uploads += (b - a + 1) * HMN * 16; D.fill(0, a, b + 1); a = b;
    }
  }
  // --- flocks ---
  freeSlot() { for (let s = 0; s < GSLOTS; s++) if (!this.slots[s] && this.cool[s] <= 0) return s; return -1; }
  spawn(o) {
    const n = Math.min(o.n | 0, this.MAX); if (n < 1) return null;
    const slot = this.freeSlot(); if (slot < 0) return null;
    const start = this.alloc.alloc(n); if (start < 0) return null;
    const grp = { start, n, refs: 1 }; this.groups.set(grp, 1);
    const hd = o.hd ?? rnd() * 6.283, t = T[o.sp];
    const f = { id: this.nextId++, slot, grp, sp: o.sp, mode: o.mode || 'wander', n, n0: n, gx: o.gx ?? o.x, gy: o.gy ?? o.y, gz: o.gz ?? o.z, hx: o.x, hy: o.y, hz: o.z, cx: o.x, cy: o.y, cz: o.z,
      life: o.life || 120, age: 0, perches: (o.perches || []).slice(0, NPER), swirl: o.swirl || 0, speed: (t[0] + t[1]) / 2, perched: o.perched ? n : 0, takeoffs: 0, ev: 0, rr: 4, hop: 0, restK: 1,
      bth: 0, bph: rnd() * 6.283, turnT: 1 + rnd() * 2, tOn: 0, ta: 0, tdive: 1, tside: 1, waveT: 2 + rnd() * 3, wTrig: 0, wax: 1, waz: 0, wSign: 1, rotT: 25 + rnd() * 45, splitT: 20 + rnd() * 40, hd, roost: 0, hg: null, leader: -1 };
    if (o.sp === SP.goose) {
      const nA = Math.max(0, Math.min(n - 1, Math.round((n - 1) * (0.3 + rnd() * 0.4))));
      f.ranks = new Int32Array(n); for (let k = 0; k < n; k++) f.ranks[k] = gooseRank(k, n, nA);
      f.len = [n - 1 - nA, nA]; f.leader = start; f.nA = nA;
    }
    this.slots[slot] = f; this.cool[slot] = 0;
    this.queue.push({ f, perched: !!o.perched, spread: o.spread || 4 });
    this.writeFlock(f); this.writePerches(f);
    return f;
  }
  writePerches(f) {
    const d = this.per.image.data; for (let k = 0; k < NPER; k++) { const P = f.perches[k], b = (f.slot * NPER + k) * 4; d[b] = P ? P[0] : 0; d[b + 1] = P ? P[1] : 0; d[b + 2] = P ? P[2] : 0; d[b + 3] = P ? 1 : 0; }
    this.per.needsUpdate = true; this.prof.uploads += NPER * 16;
  }
  writeFlock(f) {
    const d = this.fp.image.data, b = f.slot * 32, M = MODE[f.mode] ?? 0;
    // c0 species, mode, texel range (the group's, shared by split-off lobes) | c1 goal, swirl | c2 home, roost |
    // c3 breath, turn on, wave trigger, wave side | c4 turn randoms (heading, dive, starting side), roost ground |
    // c5 age, life, wave edge | c6 leader texel, rest factor, perch hop, perches
    d.set([f.sp, M, f.grp.start, f.grp.n, f.gx, f.gy, f.gz, f.swirl, f.hx, f.hy, f.hz, f.roost, f.bth, f.tOn, f.wTrig, f.wSign, f.ta, f.tdive, f.tside, f.hg ?? -1e9,
      f.age, f.life, f.wax, f.waz, f.leader, f.restK, f.hop, f.perches.length, 0, 0, 0, 0], b);
  }
  release(f) {
    this.slots[f.slot] = null; this.cool[f.slot] = 4; const d = this.fp.image.data; d.fill(0, f.slot * 32, f.slot * 32 + 32); d[f.slot * 32 + 1] = MODE.free;
    if (--f.grp.refs <= 0) { const g = f.grp; this.pendingFree = this.pendingFree || []; this.pendingFree.push([g.start, g.n, 4]); this.groups.delete(g); }
  }
  clear() {
    for (const f of this.slots) if (f) this.release(f);
    this.queue.length = 0; this.clearState = true;
  }
  flocks() { return this.slots.filter(Boolean); }
  count(sp) { let k = 0; for (const f of this.slots) if (f && f.sp === sp) k++; return k; }
  birds() { let k = 0; for (const f of this.slots) if (f) k += f.n; return k; }
  summaries() {
    const out = [];
    for (const f of this.slots) if (f) { out.push([f.slot, f.id, f.sp, Math.round(f.n), f.cx, f.cy, f.cz, f.speed, f.perched, f.takeoffs, 0, f.mode, f.ev, f.rr]); f.takeoffs = 0; f.ev = 0; }
    return out;
  }
  // flock-level logic (flocksim.js goals / summarize), with a dead-reckoned centre instead of the birds' real one
  goals(dt, cam, rain) {
    const H = (x, z) => this.ground(x, z) ?? cam.y - 20;
    for (const f of this.slots) {
      if (!f) continue;
      f.age += dt;
      const t = f.age, tt = T[f.sp];
      if (f.age > f.life && f.mode !== 'leave' && !(f.mode === 'murmur' && f.age < f.life + 12)) {
        if (f.mode === 'murmur') { this.release(f); continue; }   // roosted
        f.mode = 'leave'; const a = Math.atan2(f.cz - cam.z, f.cx - cam.x) + (rnd() - 0.5);
        f.gx = f.cx + Math.cos(a) * 600; f.gz = f.cz + Math.sin(a) * 600; f.gy = Math.max(f.cy, cam.y + 30); f.leaveT = 0;
      }
      if (rain > 0.5 && f.mode !== 'leave' && f.mode !== 'cover' && f.sp !== SP.gull && f.sp !== SP.goose) {
        if (f.perches.length && (f.sp === SP.songbird || f.sp === SP.crow)) { if (f.mode !== 'perch') { f.mode = 'perch'; f.restK = 4; } }
        else { f.mode = 'leave'; const a = rnd() * 6.283; f.gx = f.cx + Math.cos(a) * 500; f.gz = f.cz + Math.sin(a) * 500; f.gy = f.cy; f.leaveT = 0; }
      }
      f.wTrig = 0;
      if (f.mode === 'murmur') {
        f.roost = Math.max(0, Math.min(1, (t - (f.life - 30)) / 24)); if (f.roost > 0 && f.hg == null) f.hg = H(f.hx, f.hz);
        f.bth = Math.sin(t * 0.45 + f.bph) * 0.6 + Math.sin(t * 0.17 + f.bph * 2) * 0.4;
        f.gy = f.hy + Math.sin(t * 0.23 + f.bph) * 7 + Math.sin(t * 0.71) * 2.5;
        f.tOn -= dt;
        if ((f.turnT -= dt) <= 0) { f.turnT = 1.6 + rnd() * 3.6; f.tOn = 0.5 + rnd() * 0.8; f.ev |= 2; f.ta = rnd(); f.tdive = rnd(); f.tside = (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd() * 1.6); }
        if ((f.waveT -= dt) <= 0) { f.waveT = 1.2 + rnd() * 4; f.wTrig = 1; f.ev |= 2; const a = rnd() * 6.283; f.wax = Math.cos(a); f.waz = Math.sin(a); f.wSign = rnd() < 0.5 ? 1 : -1; }
        f.cx = f.hx; f.cy = f.gy * (1 - f.roost) + (f.hg ?? f.gy) * f.roost; f.cz = f.hz; f.speed = 11.5; f.n = f.n0 * (1 - Math.max(0, f.roost - 0.3) / 0.7);
        f.rr = 6 + Math.cbrt(f.n) * 1.5;
      } else if (f.mode === 'circle') {
        const r = f.swirl || 18, w = (f.sp === SP.raven ? 0.12 : 0.18) * (f.id % 2 ? 1 : -1);
        f.gx = f.hx + Math.cos(t * w) * r; f.gz = f.hz + Math.sin(t * w) * r; f.gy = f.hy + Math.sin(t * 0.13) * 4;
        f.cx = f.gx; f.cy = f.gy; f.cz = f.gz;
      } else if (f.mode === 'bat') {
        f.gx = f.hx + Math.sin(t * 0.9) * 7 + Math.sin(t * 2.3) * 2; f.gz = f.hz + Math.cos(t * 0.7) * 7; f.gy = f.hy + Math.sin(t * 1.3) * 2;
        f.cx = f.gx; f.cy = f.gy; f.cz = f.gz;
      } else if (f.mode === 'perch' || f.mode === 'flit') {
        if (f.mode === 'flit' && rnd() < dt * 0.15) { f.mode = 'perch'; f.hop = (f.hop | 0) + 1 + ((rnd() * 5) | 0); }
        else if (f.mode === 'perch' && rnd() < dt * 0.02) f.mode = 'flit';
        const dx = cam.x - f.hx, dz = cam.z - f.hz;   // the player walking up flushes them (a flutter)
        const near = dx * dx + dz * dz < tt[12] * tt[12];
        if (near && !f.flushed) { f.takeoffs += f.n; f.flushed = true; if (f.mode === 'perch' && rain < 0.5) f.mode = 'flit'; } else if (!near) f.flushed = false;
        f.perched = f.mode === 'perch' ? f.n : 0;
      } else {   // wander, cross, leave: head for the goal at cruise speed
        const ex = f.gx - f.cx, ey = f.gy - f.cy, ez = f.gz - f.cz, d = Math.hypot(ex, ey, ez), v = tt[1] * 0.9;
        if (d > 2) { const k = Math.min(1, v * dt / d); f.cx += ex * k; f.cy += ey * k; f.cz += ez * k; }
        f.speed = v;
        if (f.mode === 'wander' && (d < 8 || rnd() < dt * 0.02)) { const a = rnd() * 6.283, r = 30 + rnd() * 60; f.gx = f.hx + Math.cos(a) * r; f.gz = f.hz + Math.sin(a) * r; f.gy = Math.max(f.hy, H(f.gx, f.gz) + tt[11] + 4); }
        if (f.mode === 'leave') {
          f.leaveT = (f.leaveT || 0) + dt;
          if (Math.hypot(f.cx - cam.x, f.cz - cam.z) > 250 || f.leaveT > 70) { this.release(f); continue; }
        }
      }
      if (f.sp === SP.goose && f.n >= 5 && (f.rotT -= dt) <= 0 && !this.ev.rot) {   // the lead goose drops back
        f.rotT = 25 + rnd() * 50; const r = rotateGeese(f.ranks, f.len);
        if (r.lead >= 0) { this.ev.rot = [f.slot, r.A, r.lenB]; f.leader = f.grp.start + r.lead; f.ev |= 1; }
      }
      if (f.n >= 24 && f.mode !== 'leave' && f.sp !== SP.goose && f.sp !== SP.hawk && !(f.roost > 0) && !f.parent && (f.splitT -= dt) <= 0 && !this.ev.split) {
        f.splitT = 25 + rnd() * 60; this.split(f);
      }
      if (f.parent && (f.mergeT -= dt) <= 0 && !this.ev.merge) {   // the lobe rejoins the main body
        const P = f.parent;
        if (this.slots[P.slot] === P) { this.ev.merge = [f.slot, P.slot]; P.n += f.n; P.n0 += f.n0; this.release(f); continue; }
        else { f.parent = null; }
      }
      if (this.slots[f.slot] === f && Math.hypot(f.cx - cam.x, f.cz - cam.z) > 330 && f.age > 5) this.release(f);
    }
  }
  split(f) {   // a lobe breaks off on one side and circles a roost of its own for a while, then rejoins
    const slot = this.freeSlot(); if (slot < 0) return;
    const a = rnd() * 6.283, dx = Math.cos(a), dz = Math.sin(a), share = 0.2 + rnd() * 0.3;
    const g = { ...f, id: this.nextId++, slot, parent: f, mergeT: 15 + rnd() * 30, n: f.n * share * 0.5, n0: f.n0 * share * 0.5, ranks: null, takeoffs: 0, ev: 0 };
    g.hx = f.hx + dx * (20 + rnd() * 40); g.hz = f.hz + dz * (20 + rnd() * 40); g.hy = f.hy + (rnd() - 0.5) * 10; g.gx = g.hx; g.gy = g.hy; g.gz = g.hz;
    g.swirl = f.swirl * (0.6 + rnd() * 0.6); g.turnT = 1 + rnd() * 2; g.waveT = 1 + rnd() * 3; g.splitT = 1e9; g.bph = rnd() * 6.283;
    f.n -= g.n; f.n0 -= g.n0; f.grp.refs++;
    this.slots[slot] = g; this.cool[slot] = 0; this.writeFlock(g); this.writePerches(g);
    this.ev.split = [f.slot, slot, dx, dz, share * 2];
  }
  // --- one GPU step: grid, sim, reduction; then the draw reads the new state ---
  step(dt, cam, rain) {
    const t0 = performance.now(), r = this.renderer, U = this.uSim;
    this.qPoll();
    for (let s = 0; s < GSLOTS; s++) if (this.cool[s] > 0) this.cool[s]--;
    if (this.pendingFree) { for (const e of this.pendingFree) if (--e[2] <= 0) this.alloc.release(e[0], e[1]); this.pendingFree = this.pendingFree.filter((e) => e[2] > 0); }
    this.ev = {};
    this.goals(dt, cam, rain);
    const prevRT = r.getRenderTarget(), ac = r.autoClear, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), xr = r.xr.enabled, sh = r.shadowMap.autoUpdate;
    r.autoClear = false; r.xr.enabled = false; r.shadowMap.autoUpdate = false; r.setClearColor(0x000000, 0);
    if (!this.inited || this.clearState) {   // all birds dead (a new dimension, a fresh start)
      for (const rt of this.st) { r.setRenderTarget(rt); r.clear(true, false, false); }
      if (this.clearState) { this.alloc = new RangeAlloc(this.TH * TW); this.pendingFree = []; }
      this.inited = true; this.clearState = false;
    }
    for (const f of this.slots) if (f) this.writeFlock(f);
    this.fp.needsUpdate = true; this.prof.uploads += GSLOTS * 8 * 16;
    this.uploadHeights();
    const hi = this.alloc.hi, rows = Math.max(1, Math.ceil(hi / TW));
    const seed = (++this.stepNo * 2654435761) | 0; U.uSeed.value = seed; this.uGrid.uSeed.value = seed;
    const src = this.st[this.cur], dst = this.st[1 - this.cur];
    if (hi > 0) {
      // grid: NS scatter passes, then the combine
      this.qBegin('grid');
      this.uGrid.S0.value = src.textures[0]; this.pts.geometry.setDrawRange(0, hi);
      for (let k = 0; k < NS; k++) {
        this.uGrid.pass.value = k; this.uGrid.PREV.value = this.gridRT[k === 0 ? NS - 1 : k - 1].texture;   // pass 0 never reads it (and must not sample its own target)
        r.setRenderTarget(this.gridRT[k]); r.clear(true, true, false); r.renderBufferDirect(this.cam, this.pScene, this.pts.geometry, this.mGrid, this.pts, null);
      }
      this.qEnd();
    }
    // sim (with this step's events)
    let sp = this.queue.shift(); while (sp && this.slots[sp.f.slot] !== sp.f) sp = this.queue.shift();
    if (sp) {
      const f = sp.f; U.spawnU.value.set(f.slot, f.grp.start, f.n0, 1); U.spawnP.value.set(f.hx, f.hy, f.hz, sp.spread); U.spawnQ.value.set(f.hd, sp.perched ? 1 : 0, f.nA || 0, f.n0);
    } else U.spawnU.value.set(0, 0, 0, 0);
    const e = this.ev;
    if (e.split) { U.splitU.value.set(e.split[0], e.split[1], 1, 0); U.splitD.value.set(e.split[2], e.split[3], e.split[4], 0); } else U.splitU.value.set(0, 0, 0, 0);
    if (e.merge) U.mergeU.value.set(e.merge[0], e.merge[1], 1, 0); else U.mergeU.value.set(0, 0, 0, 0);
    if (e.rot) U.rotU.value.set(e.rot[0], e.rot[1], e.rot[2], 1); else U.rotU.value.set(0, 0, 0, 0);
    const hk = [-1, -1, -1, -1]; let nh = 0; for (const f of this.slots) if (f && f.sp === SP.hawk && nh < 4) hk[nh++] = f.grp.start;
    U.hawkI.value.set(...hk);
    U.dt.value = Math.min(0.1, dt);   // as the worker U.rain.value = rain; U.cam.value.set(cam.x, cam.y, cam.z);
    U.S0.value = src.textures[0]; U.S1.value = src.textures[1]; U.S2.value = src.textures[2]; U.S3.value = src.textures[3];
    if (hi > 0 || sp) {
      this.qBegin('sim'); this.pass(dst, this.mSim, rows, this.TH); this.qEnd();
      this.cur = 1 - this.cur; this.setUniformTex();
      const nw = this.st[this.cur].textures; this.uRed1.S0.value = nw[0]; this.uRed1.S1.value = nw[1];
      this.qBegin('red'); this.pass(this.red1, this.mRed1, GSLOTS, GSLOTS); this.pass(this.stat, this.mRed2, GSLOTS, GSLOTS); this.qEnd();
    }
    r.setRenderTarget(prevRT); r.autoClear = ac; r.setClearColor(cc, ca); r.xr.enabled = xr; r.shadowMap.autoUpdate = sh;
    this.geo.instanceCount = this.alloc.hi; this.prof.steps++;
    this.prof.mainMs = this.prof.mainMs * 0.95 + (performance.now() - t0) * 0.05;
  }
  // a page probe: n starlings in one murmuration in front of the camera; returns after `ms` with the averages
  async bench(n, ms = 4000, keep = false) {
    const g = this.game, cam = g.camera.position, dir = g.camera.getWorldDirection(new THREE.Vector3()), D = 50 + Math.cbrt(n) * 2;
    const x = cam.x + dir.x * D, z = cam.z + dir.z * D, y = (this.ground(x, z) ?? cam.y - 20) + 30;
    this.profOn = true;
    const f = this.spawn({ sp: SP.starling, n, x, y: Math.max(y, cam.y + 10), z, spread: 2.2 * Math.cbrt(n) + 6, mode: 'murmur', swirl: 30 + Math.cbrt(n), life: 90 });   // short-lived: the warm render page is shared
    await new Promise((res) => setTimeout(res, 1200));
    for (const k of ['gridMs', 'simMs', 'redMs', 'drawMs']) this.prof[k] = 0;
    const s0 = this.prof.steps, m0 = performance.now(); let main = 0, fr = 0;
    const tick = () => new Promise((res) => requestAnimationFrame(res));
    while (performance.now() - m0 < ms) { await tick(); fr++; main += this.prof.mainMs; }
    const out = { n, birds: this.birds(), steps: this.prof.steps - s0, fps: Math.round(fr / ((performance.now() - m0) / 1000)), frameMs: +((performance.now() - m0) / fr).toFixed(2), mainMs: +(main / fr).toFixed(3), gridMs: +this.prof.gridMs.toFixed(3), simMs: +this.prof.simMs.toFixed(3), redMs: +this.prof.redMs.toFixed(3), drawMs: +this.prof.drawMs.toFixed(3), timer: !!this.tq, memMB: +this.memMB().toFixed(1) };
    if (!keep && f && this.slots[f.slot] === f) this.release(f);
    return out;
  }
  // frame time and fps over ms (the page as it is), for the bench's baseline
  async frames(ms = 2000) {
    const tick = () => new Promise((res) => requestAnimationFrame(res)), m0 = performance.now(); let fr = 0, main = 0;
    while (performance.now() - m0 < ms) { await tick(); fr++; main += this.prof.mainMs; }
    const s = (performance.now() - m0) / 1000; return { fps: Math.round(fr / s), frameMs: +(s * 1000 / fr).toFixed(2), mainMs: +(main / fr).toFixed(3) };
  }
  memMB() { const st = 2 * 4 * TW * this.TH * 16, grid = NS * GW * GH * (16 + 4), small = (CH * 2 + 2) * GSLOTS * 16 + (8 + NPER) * GSLOTS * 16 + HMN * HMN * 16, pts = TW * this.TH * 12; return (st + grid + small + pts) / 1048576; }
  // the same murmuration stepped on the GPU and in the worker sim (inline), high above the ground, compared by the
  // flock's shape over time: alive, rms radius, aspect range (shape change), banked and gliding shares, speed.
  // Test / debug only: it reads the GPU state back (never done in the frame loop) and pauses the ecology meanwhile.
  parity(n = 1500, steps = 300, dt = 1 / 30) {
    const cam = this.game.camera.position.clone(), o = { sp: SP.starling, n, x: cam.x, y: cam.y + 150, z: cam.z, spread: 14, mode: 'murmur', swirl: 25, life: 900, hd: 0 };
    const B = this.game.creatures?.birds, keepT = B ? B.spawnT : 0; if (B) B.spawnT = 1e9;
    const saved = this.slots.map((f) => f); for (const f of saved) if (f) this.release(f);
    for (let k = 0; k < 5; k++) this.step(dt, cam, 0);   // the released flocks die, their slots cool down
    const f = this.spawn(o); const stats = (P, V, W, m) => {   // P, V: xyz arrays; W: [bank, gait] per bird
      let cx = 0, cz = 0, sp = 0; for (let i = 0; i < m; i++) { cx += P[i * 3]; cz += P[i * 3 + 2]; sp += Math.hypot(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]); } cx /= m; cz /= m;
      let xx = 0, zz = 0, xz = 0, rr = 0, bank = 0, glide = 0;
      for (let i = 0; i < m; i++) { const dx = P[i * 3] - cx, dz = P[i * 3 + 2] - cz; xx += dx * dx; zz += dz * dz; xz += dx * dz; rr += dx * dx + dz * dz; if (Math.abs(W[i * 2]) > 0.5) bank++; if (W[i * 2 + 1] === 1) glide++; }
      const tr = (xx + zz) / m, det = (xx * zz - xz * xz) / m / m, e = Math.sqrt(Math.max(0, tr * tr / 4 - det));
      return { n: m, rr: Math.sqrt(rr / m), aspect: Math.sqrt((tr / 2 + e) / Math.max(1e-3, tr / 2 - e)), bank: bank / m, glide: glide / m, speed: sp / m };
    };
    const gpuS = () => { const r = this.readBack(), P = [], V = [], W = []; for (let i = 0; i < r.n; i++) { if (r.s0[i * 4 + 3] % 4 < 0.5) continue; P.push(r.s0[i * 4], r.s0[i * 4 + 1], r.s0[i * 4 + 2]); V.push(r.s1[i * 4], r.s1[i * 4 + 1], r.s1[i * 4 + 2]); W.push(r.s2[i * 4 + 1], r.s3[i * 4]); } return stats(P, V, W, P.length / 3); };
    let last = null; const port = { onmessage: null, postMessage: (m) => { last = m; } }; FLOCK_SIM(port);
    const post = (m) => port.onmessage({ data: m }); post({ t: 'init', max: n + 16 }); post({ t: 'spawn', f: o });
    let buf = new ArrayBuffer((n + 16) * FRAME * 4);
    const cpuS = () => { const a = new Float32Array(buf), P = [], V = [], W = []; for (let i = 0; i < last.n; i++) { const b = i * 8, w = unpackW(a[b + 7]); P.push(a[b], a[b + 1], a[b + 2]); V.push(a[b + 4], a[b + 5], a[b + 6]); W.push(w.bank, w.gait); } return stats(P, V, W, last.n); };
    const rows = [];
    for (let k = 1; k <= steps; k++) {
      this.step(dt, cam, 0); post({ t: 'step', dt, cam: [cam.x, cam.y, cam.z], rain: 0, buf }); buf = last.buf;
      if (k % 30 === 0) rows.push({ t: +(k * dt).toFixed(1), gpu: gpuS(), cpu: cpuS() });
    }
    if (f && this.slots[f.slot] === f) this.release(f);
    if (B) B.spawnT = keepT;
    const agg = (side, key) => rows.map((r) => r[side][key]);
    const sum = {};
    for (const side of ['gpu', 'cpu']) { const a = agg(side, 'aspect'); sum[side] = { n: rows.at(-1)[side].n, rr: +(agg(side, 'rr').reduce((x, y) => x + y) / rows.length).toFixed(1), aspectRange: +(Math.max(...a) / Math.min(...a)).toFixed(2), bank: +(agg(side, 'bank').reduce((x, y) => x + y) / rows.length).toFixed(3), glide: +(agg(side, 'glide').reduce((x, y) => x + y) / rows.length).toFixed(3), speed: +(agg(side, 'speed').reduce((x, y) => x + y) / rows.length).toFixed(2) }; }
    return { sum, rows };
  }
  // test / debug only (never in the frame loop): the live birds' state, read back
  readBack() {
    const r = this.renderer, gl = this.gl, rt = this.st[this.cur], n = this.alloc.hi, rows = Math.max(1, Math.ceil(n / TW)), out = [], prev = r.getRenderTarget();
    r.setRenderTarget(rt);
    for (let k = 0; k < 4; k++) { const b = new Float32Array(TW * rows * 4); gl.readBuffer(gl.COLOR_ATTACHMENT0 + k); gl.readPixels(0, 0, TW, rows, gl.RGBA, gl.FLOAT, b); out.push(b); }
    gl.readBuffer(gl.COLOR_ATTACHMENT0); r.setRenderTarget(prev);
    return { n, s0: out[0], s1: out[1], s2: out[2], s3: out[3] };
  }
  modeName(m) { return MODE_NAME[m]; }
}
// every shader, for tools/glcheck.mjs
export const SHADERS = { GRID_V, GRID_F, QUAD_V, SIM_F, RED1_F, RED2_F };
