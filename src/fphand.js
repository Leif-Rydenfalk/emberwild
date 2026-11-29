// First-person hand (Leif 2026-11-29: "fix the hand sword holding; maybe do a pixelated capture of a real human hand
// for the hand in game; meant to feel like a dream").
// A small voxel model of a real right hand at half a block pixel (1 px = 1/32 block): palm, four fingers of three
// phalanges, a thumb, the wrist, a linen shirt cuff, a laced leather bracer and the green tunic sleeve of our medieval
// adventurer (src/mobs/art/species/people.js PLAYER_LOOKS). Every 1 px cell of every face is painted procedurally as
// pixel art of a real hand: skin dither, knuckle light, creases, nails with pale tips, faint veins on the back of the
// hand and the inner wrist. One SkinnedMesh (17 bones, one draw call, ~2.4k quads); the fingers curl around what
// they hold: solveGrip() finds per finger the joint angles that wrap a handle of a given radius (no penetration,
// contact on every phalanx), cached per radius; the thumb closes over the fingers. Grip types (gripOf): empty (open
// relaxed hand, slow dreamy finger drift), sword / tool (hammer grip, blade up-forward like classic), bow (stave
// through the fist, drawn = tilted, pulled in, trembling when full), block (palm up, the cube resting on it), flat
// (food, ingots ...: held up between thumb and fingers).
// Drawing: the hand and its item stay in the main scene under game.handRoot (drawn last, after the water copy); their
// vertex shader squeezes depth into the nearest 1% of the depth range (fpDepth), so the hand always draws over the
// world yet the fingers occlude the handle and each other correctly, with no depth clear and no extra pass.
// Light: main.js handLight scales material colour by the light where you stand; the hand adds a soft warm rim
// (fresnel, ~subsurface skin) that breathes slowly, scaled by the same light, a touch over 1 so the Glow pass
// (src/post.js) gives it a faint dreamy halo.
import * as THREE from '../vendor/three.module.js';

export const PX = 0.75 / 32;   // one hand pixel in camera space (the old 4 px arm at scale 0.9 was 0.225 wide; the palm is 8 px)
const LOOK0 = { skin: '#d8a88c', tunic: '#3f6b35', trim: '#2c4a26', leather: '#6b4423', belt: '#4a2e14', shirt: '#e8dcc4' };

// ---------- the skeleton (px, palm space: wrist at the origin, fingers +y, palm side -z, back of hand +z, thumb -x)
export const PALM = { x0: -4, x1: 4, y1: 9, z: 1.5 };
export const FINGERS = [
  { name: 'index', x: -3, base: 9, len: [4, 2.5, 2] },
  { name: 'middle', x: -1, base: 9, len: [4, 3, 2] },
  { name: 'ring', x: 1, base: 9, len: [4, 2.5, 2] },
  { name: 'pinky', x: 3, base: 8, len: [3, 2, 2] },
];
export const FH = 1;   // finger half thickness
export const THUMB = { at: [-3, 1.5, -0.6], len: [4, 3, 2.5], w: [3, 2.4, 2.2], d: [2.8, 2.2, 2] };

// ---------- pixel painting
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };   // sRGB hex -> linear (vertex colours are linear)
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

function painters(look) {
  const S = lin(look.skin), P = mix(S, lin('#f2c2ae'), 0.35), VEIN = lin('#8c9cc0'), ROSE = mix(S, lin('#e89a92'), 0.35);
  const NAIL = mix(lin('#f4d2c8'), S, 0.25), NAILTIP = lin('#fbefe6'), NAILEDGE = mix(S, lin('#b07a68'), 0.5);
  const LINEN = lin(look.shirt), LEATHER = lin(look.leather), BELT = lin(look.belt), TUNIC = lin(look.tunic), TRIM = lin(look.trim);
  const dither = (c, p, k = 0.035) => mul(c, 1 + (hash(Math.floor(p[0] * 2), Math.floor(p[1] * 2), Math.floor(p[2] * 2)) - 0.5) * 2 * k);
  const side = (c, f) => (f === 'px' || f === 'nx' ? mul(c, 0.94) : f === 'ny' ? mul(c, 0.86) : c);
  return {
    palm(f, p) {
      let c = S; const [x, y] = p;
      if (f === 'pz') {   // the back of the hand: knuckle light, valleys, two faint veins running up from the wrist
        const k = Math.floor(x - PALM.x0);
        if (y > PALM.y1 - 1 || (x > 2 && y > 7)) c = mul(S, k % 2 ? 1.04 : 1.1);
        else if (y > PALM.y1 - 2 && k % 2) c = mul(S, 0.93);
        const v1 = -0.6 - (y - 1) * 0.28, v2 = 0.9 + (y - 1) * 0.18 + (y > 5 ? (y - 5) * 0.3 : 0);
        if (y < 7.5 && (Math.abs(x - v1) < 0.5 || Math.abs(x - v2) < 0.5)) c = mix(c, VEIN, 0.16);
        if (y < 2 && Math.abs(x) < 3) c = mix(c, mul(S, 1.06), 0.5);   // the wrist bones catch the light
      } else if (f === 'nz') {   // the palm: pinker, heart / head / life lines, a fleshy thumb mound
        c = P;
        if (x < -1.2 && y < 5) c = mix(c, ROSE, 0.3);
        const xi = Math.floor(x), yi = Math.floor(y);
        if ((yi === 6 && xi >= -1) || (yi === 5 && xi >= -4 && xi <= 1) || (xi === -2 && yi >= 2 && yi <= 4) || (xi === -1 && yi <= 1)) c = mul(c, 0.8);
      } else c = side(S, f);
      return dither(c, p);
    },
    finger(f, p, seg, len) {
      let c = S; const ly = p[1];   // local along the phalanx
      if (f === 'pz') {
        if (seg > 0 && ly < 0.7) c = mul(S, 0.86);                               // the wrinkle over the joint
        if (seg === 0 && ly < 0.7) c = mul(S, 1.08);                             // the knuckle
        if (seg === 2 && ly > len - 1.6) { c = ly > len - 0.5 ? NAILTIP : NAIL; if (p[0] < 0) c = mul(c, 1.05); }   // the nail
        if (seg === 2 && ly > len - 1.9 && ly <= len - 1.6) c = NAILEDGE;
      } else if (f === 'nz') {
        c = seg === 2 ? mix(P, ROSE, 0.3) : P;
        if (ly < 0.6) c = mul(c, 0.82);                                          // the crease
      } else if (f === 'py') c = seg === 2 ? ROSE : S;
      else c = side(S, f);
      return dither(c, p);
    },
    wrist(f, p) {
      let c = side(S, f);
      if (f === 'nz' && (Math.abs(p[0] + 1) < 0.5 || Math.abs(p[0] - 1.2) < 0.5)) c = mix(c, VEIN, 0.22);   // the inner wrist
      return dither(c, p);
    },
    cuff(f, p) { const k = Math.floor(p[0] + p[2] + 10); return dither(side(mul(LINEN, k % 2 ? 0.92 : 1.02), f), p, 0.02); },   // a gathered linen cuff
    bracer(f, p, y0, y1) {
      const y = p[1]; let c = LEATHER;
      if (y < y0 + 1 || y > y1 - 1) c = BELT;                                    // the hems
      else {
        const u = f === 'pz' || f === 'nz' ? p[0] : p[2], a = Math.floor(u + 8), b = Math.floor(y + 30);
        if (Math.abs(u) < 1.2 && (a + b) % 2 === 0) c = mix(LEATHER, LINEN, 0.45);   // the lacing
        else if ((a * 3 + b) % 7 === 0) c = mul(LEATHER, 1.15);
      }
      return dither(side(c, f), p, 0.05);
    },
    sleeve(f, p, y1) {
      const y = p[1]; let c = TUNIC;
      if (y > y1 - 1) c = TRIM;
      else { const w = (Math.floor(p[0] * 1 + 20) + Math.floor(y + 40) + Math.floor(p[2] + 20)) % 2; c = mul(TUNIC, w ? 1.04 : 0.95); if (Math.floor(y + 40) % 6 === 0) c = mul(c, 0.86); }
      return dither(side(c, f), p, 0.04);
    },
  };
}

// one box, every face split into ~1 px cells, each cell its own flat colour; rigid to one bone
function box(G, bone, at, min, max, paint) {
  for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
    const ua = (a + 1) % 3, va = (a + 2) % 3, f = (s > 0 ? 'p' : 'n') + 'xyz'[a];
    const nu = Math.max(1, Math.round(max[ua] - min[ua])), nv = Math.max(1, Math.round(max[va] - min[va]));
    const du = (max[ua] - min[ua]) / nu, dv = (max[va] - min[va]) / nv, w = s > 0 ? max[a] : min[a];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const q = [], cc = [0, 0, 0]; cc[a] = w; cc[ua] = min[ua] + (i + 0.5) * du; cc[va] = min[va] + (j + 0.5) * dv;
      const col = paint(f, cc);
      const corners = s > 0 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1], [1, 0]];
      const o = G.pos.length / 3;
      for (const [cu, cv] of corners) {
        const v = [0, 0, 0]; v[a] = w; v[ua] = min[ua] + (i + cu) * du; v[va] = min[va] + (j + cv) * dv;
        G.pos.push(v[0] + at[0], v[1] + at[1], v[2] + at[2]);
        const n = [0, 0, 0]; n[a] = s; G.nor.push(...n); G.col.push(...col); G.si.push(bone, 0, 0, 0); G.sw.push(1, 0, 0, 0);
        q.push(o);
      }
      G.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
  }
}

// ---------- the hand shader: depth squeezed to the near 1% (always over the world, self-occluding) and a dreamy rim
export function fpDepth(mat, rim) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tgl_Position.z = (-1.0 + 0.01 * (gl_Position.z / gl_Position.w * 0.5 + 0.5)) * gl_Position.w;');
    if (rim) {
      sh.uniforms.fpRim = rim;
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform vec3 fpRim;\nvoid main() {')
        .replace('#include <opaque_fragment>', 'outgoingLight += fpRim * diffuseColor.rgb * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);\n\t#include <opaque_fragment>');
    }
  };
  mat.customProgramCacheKey = () => (rim ? 'fphand-rim' : 'fphand');
  mat.depthTest = true; mat.depthWrite = true; mat.transparent = true;
  return mat;
}

// ---------- grip classification: which pose and where the item sits
const TOOLS = new Set(['pick', 'axe', 'shovel', 'hoe']);
// alpha(x, y) -> icon texel opaque (16 x 16, y up) or null. Returns { type, r (handle radius px), rot (icon z turn
// that lays its handle along the hand -x), gp (the icon point gripped, unit icon coords) }
export function gripOf(d, isCube, alpha) {
  if (!d) return { type: 'empty' };
  if (isCube) return { type: 'block' };
  const n = d.name || '';
  if (n === 'bow' || n === 'crossbow' || /_bow$/.test(n)) return { type: 'bow', r: 1.5, rot: Math.PI / 4, gp: [0.19, 0.06] };
  if (d.tool === 'sword') return { type: 'sword', r: 1, rot: 3 * Math.PI / 4, gp: [-0.3, -0.3] };
  if (TOOLS.has(d.tool) || /(fishing_rod|_rod$|shears|flint_striker|_staff$|_wand$|spear|trident|_hammer$|_sickle$)/.test(n)) return { type: 'tool', r: 1, rot: 3 * Math.PI / 4, gp: [-0.28, -0.28] };
  // anything else long and thin (sticks, torches, rods from mods): its principal axis from the icon, gripped low
  if (alpha) {
    let n0 = 0, mx = 0, my = 0;
    const pts = [];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (alpha(x, y)) { pts.push([x, y]); mx += x; my += y; n0++; }
    if (n0 >= 6) {
      mx /= n0; my /= n0; let sxx = 0, syy = 0, sxy = 0;
      for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
      const tr = (sxx + syy) / n0, det = (sxx * syy - sxy * sxy) / (n0 * n0), disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
      const l1 = tr / 2 + disc, l2 = tr / 2 - disc;
      if (l1 > 5 * Math.max(l2, 0.25) && l1 > 9) {
        let ax = sxy !== 0 ? l1 - syy : (sxx >= syy ? 1 : 0), ay = sxy !== 0 ? sxy : (sxx >= syy ? 0 : 1);
        const L = Math.hypot(ax, ay); ax /= L; ay /= L;
        if (ay < 0 || (ay === 0 && ax < 0)) { ax = -ax; ay = -ay; }   // toward the head: up (the handle end is the low one)
        let lo = Infinity; for (const [x, y] of pts) lo = Math.min(lo, (x - mx) * ax + (y - my) * ay);
        const t = lo + 2.5;   // grip 2.5 px up from the low end
        const gx = (mx + ax * t + 0.5) / 16 - 0.5, gy = (my + ay * t + 0.5) / 16 - 0.5;
        return { type: 'tool', r: 1, rot: Math.PI - Math.atan2(ay, ax), gp: [gx, gy] };
      }
    }
  }
  return { type: 'flat' };
}

// ---------- the grip solver: per finger, the curl (radians, + toward the palm) of its three joints that wraps a handle
// lying along x at (yh, zh) in palm space with radius r: every phalanx touches it, none goes through it or the palm
const segDist = (py, pz, ay, az, by, bz) => {   // distance from (py,pz) to segment a-b
  const dy = by - ay, dz = bz - az, L2 = dy * dy + dz * dz, t = L2 > 0 ? Math.max(0, Math.min(1, ((py - ay) * dy + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(py - ay - dy * t, pz - az - dz * t);
};
export function fingerChain(base, len, a) {   // joint points in (y, z) for curls a
  const pts = [[base, 0]]; let phi = 0, y = base, z = 0;
  for (let i = 0; i < 3; i++) { phi += a[i]; y += Math.cos(phi) * len[i]; z -= Math.sin(phi) * len[i]; pts.push([y, z]); }
  return pts;
}
export function handleAt(r) { return [PALM.y1 - r - FH - 0.15, -PALM.z - r - 0.1]; }
// coarse-to-fine grid search: 10 degree steps, then 2.5 degree steps around the best (~5 ms a radius, cached)
function gridMin(lo, hi, cost) {
  const n = lo.length, D = Math.PI / 180; let best = null, bc = Infinity;
  const walk = (lo2, hi2, step) => {
    const a = lo2.slice();
    const rec = (k) => {
      if (k === n) { const c = cost(a.map((v) => v * D)); if (c < bc) { bc = c; best = a.slice(); } return; }
      for (let v = lo2[k]; v <= hi2[k] + 1e-9; v += step) { a[k] = v; rec(k + 1); }
    };
    rec(0);
  };
  walk(lo, hi, 10);
  const b0 = best.slice();
  walk(b0.map((v, k) => Math.max(lo[k], v - 10)), b0.map((v, k) => Math.min(hi[k], v + 10)), 2.5);
  return { a: best.map((v) => v * D), cost: bc };
}
const solveCache = new Map();
export function solveGrip(r) {
  if (solveCache.has(r)) return solveCache.get(r);
  const [yh, zh] = handleAt(r), want = r + FH;
  const out = FINGERS.map((F) => gridMin([0, 0, 0], [110, 120, 100], (a) => {
    const p = fingerChain(F.base, F.len, a);
    let c = 0;
    for (let i = 0; i < 3; i++) {
      const d = segDist(yh, zh, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]), w = i === 0 ? 0.6 : 1;
      c += w * (d - want) ** 2;
      if (d < want - 0.15) c += 60 * (want - 0.15 - d) ** 2;
    }
    const tip = p[3]; if (tip[1] > -PALM.z - FH && tip[0] < PALM.y1) c += 60 * (tip[1] + PALM.z + FH) ** 2;   // not into the palm
    return c + 0.1 * (a[0] + a[1] + a[2]);   // the least curl that does it
  }).a);
  solveCache.set(r, out);
  return out;
}
// the thumb: [rx, ry, rz] of its root (Euler XYZ) and the curls of its two joints that bring the tip to a target point
// (palm space), staying out of the palm and, when gripping, out of the handle
export function thumbChain(T) {
  const e = new THREE.Euler(T[0], T[1], T[2], 'XYZ'), q = new THREE.Quaternion().setFromEuler(e), [L0, L1, L2] = THUMB.len;
  const c1 = T[3], c2 = T[3] + T[4], root = new THREE.Vector3(...THUMB.at);
  const pts = [[0, 0, 0], [0, L0, 0], [0, L0 + L1 * Math.cos(c1), -L1 * Math.sin(c1)], [0, L0 + L1 * Math.cos(c1) + L2 * Math.cos(c2), -L1 * Math.sin(c1) - L2 * Math.sin(c2)]];
  return pts.map((p) => new THREE.Vector3(...p).applyQuaternion(q).add(root));
}
const inPalm = (p, m) => Math.max(0, Math.min(p.x - PALM.x0 + m, PALM.x1 + m - p.x, p.y + m, PALM.y1 + m - p.y, p.z + PALM.z + m, PALM.z + m - p.z));
export const THUMB_TARGET = { grip: [-1.5, 0.5, -3], empty: [-7.5, 7.5, -2.5], block: [-8, 6, -2.5], flat: [-2.5, 8.5, -5.5] };
const thumbCache = new Map();
export function solveThumb(kind, r = 0) {
  const key = kind + r; if (thumbCache.has(key)) return thumbCache.get(key);
  let tg = THUMB_TARGET[kind] || THUMB_TARGET.empty, hy = 0, hz = 0;
  if (kind === 'grip') { [hy, hz] = handleAt(r); tg = [tg[0], hy + tg[1], hz - r + tg[2]]; }
  const T = new THREE.Vector3(...tg), D = Math.PI / 180;
  const res = gridMin([-100, -70, 0], [20, 50, 100], (a) => {
    // root angles first; the joint curls per root are searched in an inner loop (coarse)
    let bc = Infinity;
    for (let c1 = 0; c1 <= 70; c1 += 10) for (let c2 = 0; c2 <= 70; c2 += 10) {
      const P = thumbChain([a[0], a[1], a[2], c1 * D, c2 * D]);
      let c = P[3].distanceToSquared(T) + 0.002 * (c1 + c2);
      for (let i = 1; i < 4; i++) {
        const m = P[i].clone().lerp(P[i - 1], 0.5);
        for (const q of i === 1 ? [P[i]] : [P[i], m]) {
          c += 20 * inPalm(q, 1.1) ** 2;
          if (kind === 'grip') { const d = Math.hypot(q.y - hy, q.z - hz); if (d < r + 1.1) c += 20 * (r + 1.1 - d) ** 2; }
        }
      }
      if (c < bc) bc = c;
    }
    return bc;
  });
  // the curls for the best root
  let best = null, bc = Infinity;
  for (let c1 = 0; c1 <= 80; c1 += 2.5) for (let c2 = 0; c2 <= 80; c2 += 2.5) {
    const t = [res.a[0], res.a[1], res.a[2], c1 * D, c2 * D], P = thumbChain(t);
    let c = P[3].distanceToSquared(T) + 0.002 * (c1 + c2);
    for (let i = 1; i < 4; i++) { c += 20 * inPalm(P[i], 1.1) ** 2; if (kind === 'grip') { const d = Math.hypot(P[i].y - hy, P[i].z - hz); if (d < r + 1.1) c += 20 * (r + 1.1 - d) ** 2; } }
    if (c < bc) { bc = c; best = t; }
  }
  thumbCache.set(key, best);
  return best;
}

// ---------- poses: finger curls [proximal, middle, distal] x4, spread (z turn) x4, thumb [rx, ry, rz, c1, c2], wrist [rx, rz]
export function poseFor(type, r) {
  if (type === 'sword' || type === 'tool' || type === 'bow') {
    const f = solveGrip(r);
    return { fingers: f, spread: [0, 0, 0, 0], thumb: solveThumb('grip', r) };
  }
  if (type === 'block') return { fingers: [[0.35, 0.3, 0.2], [0.3, 0.3, 0.2], [0.35, 0.35, 0.25], [0.45, 0.4, 0.3]], spread: [0.06, 0.02, -0.02, -0.08], thumb: solveThumb('block') };
  if (type === 'flat') return { fingers: [[0.8, 0.9, 0.5], [1.0, 1.1, 0.7], [1.2, 1.2, 0.8], [1.3, 1.2, 0.8]], spread: [0.03, 0, -0.02, -0.05], thumb: solveThumb('flat') };
  return { fingers: [[0.2, 0.3, 0.2], [0.25, 0.35, 0.22], [0.3, 0.42, 0.25], [0.38, 0.5, 0.3]], spread: [0.08, 0.02, -0.04, -0.11], thumb: solveThumb('empty') };
}

// ---------- placement in camera space: origin (the grip point / the palm's middle) and two of the hand's axes (the
// first exact, the second orthogonalised): x the pinky side (a grip: -x is the blade's way), y the fingers (straight),
// z the back of the hand; arm: the forearm's way from the wrist to the elbow (the wrist bends up to 50 degrees)
// sword / tool: the blade up and left in the screen like classic, the knuckles forward, the forearm out to the lower right
export const PLACE = {
  empty: { o: [0.36, -0.34, -0.66], y: [-0.35, 0.35, -0.87], z: [0.45, 0.75, 0.3], arm: [0.45, -0.5, 0.74] },
  sword: { o: [0.33, -0.27, -0.66], x: [0.45, -0.89, 0], y: [-0.3, -0.15, -0.9], arm: [0.55, -0.45, 0.7] },
  tool: { o: [0.33, -0.27, -0.66], x: [0.5, -0.86, 0.05], y: [-0.3, -0.17, -0.9], arm: [0.55, -0.45, 0.7] },
  bow: { o: [0.24, -0.22, -0.66], x: [0.25, -0.95, 0.1], y: [-0.2, -0.16, -1], arm: [0.4, -0.45, 0.8] },
  block: { o: [0.36, -0.36, -0.66], y: [-0.4, 0.1, -0.9], z: [0, -1, 0], arm: [0.45, -0.5, 0.74] },
  flat: { o: [0.34, -0.32, -0.64], y: [-0.25, 0.75, -0.6], z: [0.85, 0.3, 0], arm: [0.45, -0.5, 0.74] },
};
export function placeQuat(type, q = new THREE.Quaternion()) {
  const P = PLACE[type] || PLACE.empty, V = (a) => a && new THREE.Vector3(...a);
  let X = V(P.x), Y = V(P.y), Z = V(P.z);
  if (X) { X.normalize(); Y.addScaledVector(X, -Y.dot(X)).normalize(); Z = new THREE.Vector3().crossVectors(X, Y); }
  else { Y.normalize(); Z.addScaledVector(Y, -Z.dot(Y)).normalize(); X = new THREE.Vector3().crossVectors(Y, Z); }
  return q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}

// ---------- classic-like animation offsets (camera space): swing f 0..1, eat e 0..1 (+ time), bow pull 0..1
export function animOffset(st, out = { p: [0, 0, 0], r: [0, 0, 0] }) {
  const p = out.p, r = out.r; p[0] = p[1] = p[2] = 0; r[0] = r[1] = r[2] = 0;
  const f = st.swing || 0;
  if (f > 0 && f < 1) {   // classic: out, up and in, the blade chops down and across
    const s1 = Math.sin(Math.sqrt(f) * Math.PI), s2 = Math.sin(Math.sqrt(f) * Math.PI * 2), s3 = Math.sin(f * Math.PI), s4 = Math.sin(f * f * Math.PI);
    p[0] -= 0.16 * s1; p[1] += 0.08 * s2; p[2] -= 0.1 * s3;
    r[0] -= 1.05 * s1; r[1] -= 0.3 * s4; r[2] += 0.4 * s1;
  }
  const e = st.eat || 0;
  if (e > 0) {   // to the mouth, bobbing as you chew
    const bob = Math.abs(Math.cos((st.t || 0) * 9)) * 0.035 * e;
    p[0] -= 0.3 * e; p[1] += 0.14 * e + bob; p[2] += 0.12 * e; r[0] += 0.3 * e; r[1] += 0.5 * e;
  }
  const b = st.pull || 0;
  if (b > 0) {   // the bow comes in toward the middle and tilts; it trembles at full draw
    const tr = b >= 1 ? Math.sin((st.t || 0) * 43) * 0.0035 : 0;
    p[0] -= 0.2 * b; p[1] += 0.04 * b + tr; p[2] += 0.1 * b; r[2] += 0.32 * b; r[1] += 0.15 * b;
  }
  return out;
}

// ---------- the rig
export class FirstPersonHand {
  constructor(look = LOOK0) {
    this.look = Object.assign({}, LOOK0, look);
    this.root = new THREE.Group(); this.root.name = 'fphand';
    this.scaler = new THREE.Group(); this.scaler.scale.setScalar(PX); this.root.add(this.scaler);
    this.offset = new THREE.Group(); this.scaler.add(this.offset);
    this.rim = { value: new THREE.Color(0, 0, 0) };
    this.build();
    this.type = 'empty'; this.pose = poseFor('empty'); this.grip = { type: 'empty' };
    this.swingF = 1; this._sw = 0; this.eatK = 0; this.pullK = 0; this.equip = 1;
    this.baseQ = new THREE.Quaternion(); this.anim = { p: [0, 0, 0], r: [0, 0, 0] };
    this.item = null; this.applyPose(0);
  }
  build() {
    const G = { pos: [], nor: [], col: [], si: [], sw: [], idx: [] }, P = painters(this.look), bones = [], at = {};
    const bone = (name, parent, pos) => { const b = new THREE.Bone(); b.name = name; b.position.set(...pos); if (parent) parent.add(b); b.userData.i = bones.length; bones.push(b); at[name] = parent ? at[parent.name].map((v, k) => v + pos[k]) : pos.slice(); return b; };
    const arm = bone('arm', null, [0, 0, 0]), palm = bone('palm', arm, [0, 0, 0]);
    // the arm: wrist skin, the linen cuff, the bracer, the tunic sleeve running off-screen
    box(G, 0, at.arm, [-3.4, -3, -1.6], [3.4, 0.01, 1.6], P.wrist);
    box(G, 0, at.arm, [-4.2, -4.5, -2.5], [4.2, -3, 2.5], P.cuff);
    box(G, 0, at.arm, [-4, -11, -2.3], [4, -4.5, 2.3], (f, p) => P.bracer(f, p, -11, -4.5));
    box(G, 0, at.arm, [-4.5, -24, -2.8], [4.5, -11, 2.8], (f, p) => P.sleeve(f, p, -11));
    // the palm (the pinky side a pixel lower)
    box(G, 1, at.palm, [PALM.x0, 0, -PALM.z], [2, PALM.y1, PALM.z], P.palm);
    box(G, 1, at.palm, [2, 0, -PALM.z], [PALM.x1, PALM.y1 - 1, PALM.z], P.palm);
    this.fingerBones = FINGERS.map((F) => {
      const b0 = bone(F.name + '0', palm, [F.x, F.base, 0]), b1 = bone(F.name + '1', b0, [0, F.len[0], 0]), b2 = bone(F.name + '2', b1, [0, F.len[1], 0]);
      [b0, b1, b2].forEach((b, s) => { const w = F.name === 'pinky' ? 0.9 : FH; box(G, b.userData.i, at[b.name], [-w, 0, -FH], [w, F.len[s], FH], (f, p) => P.finger(f, p, s, F.len[s])); });
      return [b0, b1, b2];
    });
    const t0 = bone('thumb0', palm, THUMB.at), t1 = bone('thumb1', t0, [0, THUMB.len[0], 0]), t2 = bone('thumb2', t1, [0, THUMB.len[1], 0]);
    this.thumbBones = [t0, t1, t2];
    this.thumbBones.forEach((b, s) => { const w = THUMB.w[s] / 2, d = THUMB.d[s] / 2; box(G, b.userData.i, at[b.name], [-w, s === 0 ? 0.5 : 0, -d], [w, THUMB.len[s], d], (f, p) => P.finger(f, p, s, THUMB.len[s])); });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(G.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(G.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(G.sw, 4));
    g.setIndex(G.idx);
    const mat = fpDepth(new THREE.MeshLambertMaterial({ vertexColors: true }), this.rim);
    mat.userData = { handOwn: true, base: new THREE.Color(1, 1, 1) };   // main.js handLight scales its colour, never clones it
    const mesh = new THREE.SkinnedMesh(g, mat);
    mesh.add(arm); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
    mesh.frustumCulled = false; mesh.renderOrder = 1000;
    this.mesh = mesh; this.bones = bones; this.palmBone = palm; this.armBone = arm; this.quads = G.idx.length / 6;
    this.mount = new THREE.Group(); palm.add(this.mount);       // tools and bows: the grip point, in palm space
    this.free = new THREE.Group(); this.root.add(this.free);     // blocks and flat things: camera-aligned, by the palm
    this.offset.add(mesh);
  }
  // pose the bones; k: idle time (s) for the open hand's drift, sq: extra squeeze (swing impact)
  applyPose(t = 0, sq = 0) {
    const P = this.pose, idle = this.type === 'empty' ? 1 : this.type === 'block' || this.type === 'flat' ? 0.35 : 0;
    this.fingerBones.forEach((bs, i) => {
      const c = P.fingers[i], drift = idle * (0.07 * Math.sin(t * 0.7 + i * 0.9) + 0.03 * Math.sin(t * 1.9 + i * 2.1));
      bs.forEach((b, s) => { b.rotation.set(-(c[s] + drift * (s + 1) * 0.6 + sq * 0.08), 0, 0); });
      bs[0].rotation.z = P.spread[i] * (1 + idle * 0.3 * Math.sin(t * 0.5 + i));
    });
    const T = P.thumb, td = idle * 0.05 * Math.sin(t * 0.6 + 2);
    this.thumbBones[0].rotation.set(T[0] - td, T[1], T[2] + td);
    this.thumbBones[1].rotation.set(-(T[3] + sq * 0.05), 0, 0); this.thumbBones[2].rotation.set(-T[4], 0, 0);
  }
  gripPoint() { const r = this.grip.r || 1, [yh, zh] = handleAt(r); return new THREE.Vector3(0, yh, zh); }
  // hold an item mesh (or null) with grip g (gripOf)
  setItem(mesh, g = { type: mesh ? 'flat' : 'empty' }) {
    if (this.item) this.item.parent?.remove(this.item);
    this.item = mesh; this.grip = g; this.type = g.type; this.pose = poseFor(g.type, g.r);
    this.applyPose(0);
    placeQuat(this.type, this.baseQ);
    // the wrist: the forearm (the arm bone) turns toward PLACE.arm, the palm turns back so the hand keeps its place
    const F = new THREE.Vector3(...(PLACE[this.type] || PLACE.empty).arm).normalize().applyQuaternion(this.baseQ.clone().invert());
    const down = new THREE.Vector3(0, -1, 0), ang = down.angleTo(F), lim = 50 * Math.PI / 180;
    if (ang > lim) F.copy(down).applyAxisAngle(new THREE.Vector3().crossVectors(down, F).normalize(), lim);
    this.armBone.quaternion.setFromUnitVectors(down, F); this.palmBone.quaternion.copy(this.armBone.quaternion).invert();
    this.wristAngle = Math.min(ang, lim);
    // the grip point (or the palm's middle) sits at the rig origin
    const gp = this.type === 'sword' || this.type === 'tool' || this.type === 'bow' ? this.gripPoint() : new THREE.Vector3(0, 4.5, -PALM.z);
        this.offset.position.copy(gp).negate();
    if (!mesh) return;
    if (this.type === 'sword' || this.type === 'tool' || this.type === 'bow') {
      // the icon in the hand's xy plane, its handle along -x through the fist; 1 icon px = 1 hand px
      mesh.scale.setScalar(16); mesh.rotation.set(0, 0, g.rot);
      const off = new THREE.Vector3(g.gp[0] * 16, g.gp[1] * 16, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), g.rot);
      mesh.position.copy(this.gripPoint()).sub(off);
      this.mount.add(mesh);
    } else if (this.type === 'block') {   // a small cube resting on the open palm, turned like a classic held block
      mesh.scale.setScalar(8 * PX); mesh.position.set(0.01, 0.075, -0.02); mesh.rotation.set(0.12, Math.PI / 4 + 0.15, 0);
      this.free.add(mesh);
    } else {   // food, ingots, gems: upright between thumb and fingers, facing you
      mesh.scale.setScalar(13 * PX); mesh.position.set(-0.05, 0.11, -0.05); mesh.rotation.set(0, -0.35, 0.12);
      this.free.add(mesh);
    }
  }
  // st: { dt, t, swing (game ticks left of 6), eating (bool), pull 0..1, walkX, walkY, equip }
  update(st) {
    const dt = Math.min(0.1, st.dt || 0);
    if ((st.swing || 0) > this._sw) this.swingF = 0;   // a new swing (game.swing jumps back to 6)
    this._sw = st.swing || 0;
    this.swingF = Math.min(1, this.swingF + dt / 0.3);
    this.eatK += ((st.eating ? 1 : 0) - this.eatK) * Math.min(1, dt * 10);
    this.pullK += ((st.pull || 0) - this.pullK) * Math.min(1, dt * 14);
    const a = animOffset({ swing: this.swingF < 1 ? this.swingF : 0, eat: this.eatK, pull: this.pullK, t: st.t }, this.anim);
    const P = PLACE[this.type] || PLACE.empty, t = st.t || 0;
    const breathe = Math.sin(t * 1.3) * 0.006, sway = Math.cos(t * 0.9) * 0.004;   // the dream: the hand floats a little
    this.root.position.set(P.o[0] + a.p[0] + (st.walkX || 0) + sway, P.o[1] + a.p[1] + (st.walkY || 0) + breathe - (st.equip || 0) * 0.4, P.o[2] + a.p[2]);
    const e = (this._e ||= new THREE.Euler()), q = (this._q ||= new THREE.Quaternion());
    e.set(a.r[0] + breathe * 0.6, a.r[1], a.r[2] + sway, 'XYZ'); q.setFromEuler(e);
    this.root.quaternion.copy(q).multiply(this.baseQ);
    this.free.quaternion.copy(this.baseQ).invert();   // blocks and flat items keep camera axes (they swing with the root)
    const imp = this.swingF < 1 ? Math.sin(this.swingF * Math.PI) : 0;
    this.applyPose(t, imp);
  }
  // light: hl the hand light colour (linear, main.js), G the open-sky light the scene lights carry
  light(hl, G, t = 0) {
    // the rim term multiplies the lit colour (hl / G x skin) but skips the scene lights (x G): scale by G back
    const k = (0.26 + 0.05 * Math.sin(t * 0.8)) * Math.max(0.02, G);   // a soft warm rim that breathes
    this.rim.value.setRGB(k * 1.2, k * 0.98, k * 0.8);
  }
}
