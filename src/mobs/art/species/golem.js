// The bellward (our iron golem), dark-fantasy pass (Leif 2026-11-29: "the iron golem is too short and needs to look
// more horrifying"). ~3 blocks tall (hitbox 2.98, src/mobs/folk.js; 3 so it still fits every 3-high spawn and the
// empire cage), hunched: the torso leans forward from a heavy pelvis, massive pauldrons ride above a small head sunk
// between them, the arms hang to the knees and the fists nearly drag. Weathered iron plates: seams, rivets, rust
// blooms and rust tears under the rivets, scraped scars, dents, cracks with roots and moss growing through them and
// a faint glow leaking out of the torso's cracks. The face is a dark hollow under a heavy brow with two deep-set eyes;
// the chest is a rib cage with a banked core inside. Variant 0 burns ember, variant 1 cold (pale blue). Glow pixels sit
// in the emissive layer (atlas glowTex): they stay full while the body darkens with the light, so they bloom at night.
// Animation (sp.anim, called by anim.js after the shared rig): a slow lumbering gait with a torso roll and a dip on every
// footfall, a ground shake for a player close by (game.quake, main.js camera) and dust off the feet, a slow head turn
// toward the nearest threat (hostile mob, or a player who is close or has angered it), an attack that lifts both arms
// overhead and slams them down (quake + dust at the fists), a broken shackle chain and vines that sway.
import { part, P, coat, hex, mix, shade, faceLit } from '../kit.js';

const S = {};
const LOOKS = [
  { c: '#7c776e', rust: '#8a4422', rustHi: '#b4642e', rustDk: '#4a2414', vine: '#2e4a1a', leaf: '#4f7d2c', moss: '#3e5a24', flower: '#9a1e1e', glow: '#ff7424', glowHi: '#ffc070', cav: '#120b08' },
  { c: '#6c7178', rust: '#7a4026', rustHi: '#a45a32', rustDk: '#3e2216', vine: '#26421c', leaf: '#46703a', moss: '#36502a', flower: '#5a1a3a', glow: '#7fd6ff', glowHi: '#e0f6ff', cav: '#080c10' },
];
const SIDE = ['px', 'nx', 'pz', 'nz'];
const ALL = ['px', 'nx', 'pz', 'nz', 'py', 'ny'];

// weathered iron on every face of a net: seams with rivets, rust, scars, dents, cracks with roots; o.glowCracks lets the
// core's light leak through the cracks (torso), o.pitch the plate height, o.moss the share of moss on top faces
function iron(L, o = {}) {
  return (net, r) => {
    coat(net, { c: L.c, kind: 'smooth', seed: (r() * 1e9) | 0, patches: { c: L.rust, n: o.rustN ?? 2, size: o.rustS ?? 2 } }, r);
    const base = hex(L.c), rust = hex(L.rust), rustHi = hex(L.rustHi), rustDk = hex(L.rustDk), vine = hex(L.vine), leaf = hex(L.leaf), moss = hex(L.moss);
    const glow = hex(L.glow), pitch = o.pitch ?? 6, crackC = mix(hex(L.cav), base, 0.22);
    for (const f of ALL) {
      const F = net.f[f], side = SIDE.includes(f);
      if (side && F.h >= 4) {
        // plates: each row its own tone (a patchwork of castings), a lit bevel under every seam, a shadow over it,
        // rivets at the plate corners (and every 4 on a wide plate), a vertical joint offset row to row
        const off = 1 + ((r() * (pitch - 1)) | 0);
        let top = 0;
        for (let v = off; v <= F.h; v += pitch) {
          const k = 0.93 + r() * 0.14, vs = 2 + ((r() * Math.max(1, F.w - 4)) | 0);
          for (let y = top; y < Math.min(v, F.h); y++) for (let u = 0; u < F.w; u++) net.fp(f, u, y, shade(net.fget(f, u, y), k * (y === top && top > 0 ? 1.14 : y === v - 1 ? 0.86 : 1)));
          if (F.w >= 7 && v - top >= 3) for (let y = top + 1; y < Math.min(v, F.h); y++) net.fp(f, vs, y, shade(net.fget(f, vs, y), 0.7));
          if (v < F.h) {
            for (let u = 0; u < F.w; u++) net.fp(f, u, v, shade(net.fget(f, u, v), 0.55));
            for (let u = 1; u < F.w - 1; u++) if (u === 1 || u === F.w - 2 || (F.w > 9 && u % 4 === 1)) {
              net.fp(f, u, v + 1, shade(base, 1.42)); net.fp(f, u, v + 2, shade(net.fget(f, u, v + 2), 0.78));   // a rivet head, its shadow
              if (r() < 0.22) for (let q = 3, n = 3 + ((r() * 3) | 0); q < n + 2; q++) net.fp(f, u, v + q, mix(net.fget(f, u, v + q), q === 3 ? rustDk : rust, 0.7 - (q - 3) * 0.15));   // a rust tear
            }
          }
          top = v + 1;
        }
      }
      const area = F.w * F.h;
      for (let s = 0, n = Math.round(area / 140 * (o.scars ?? 1)); s < n; s++) {   // scraped scars: short bright diagonals
        let u = r() * F.w, v = r() * F.h; const du = r() < 0.5 ? 1 : -1, len = 2 + ((r() * 3) | 0);
        for (let k = 0; k < len; k++, u += du, v += 1) net.fp(f, u, v, shade(net.fget(f, u, v), 1.32));
      }
      for (let s = 0, n = Math.round(area / 220); s < n; s++) { const u = r() * F.w, v = r() * (F.h - 1); net.fp(f, u, v, shade(net.fget(f, u, v), 0.74)); net.fp(f, u, v + 1, shade(net.fget(f, u, v + 1), 1.2)); }   // dents
      for (let s = 0, n = Math.round(area / 160); s < n; s++) { const u = r() * F.w, v = r() * F.h; net.fp(f, u, v, rustHi); net.fp(f, u + 1, v, rust); net.fp(f, u, v + 1, rustDk); }   // rust blooms
      // cracks: jagged walks, roots and moss in them, the core's light through some (torso)
      for (let s = 0, n = Math.round(area / 300 * (o.cracks ?? 1)); s < n; s++) {
        let u = r() * F.w, v = r() * F.h * 0.6; const len = 3 + ((r() * 5) | 0), lit = o.glowCracks && r() < 0.7;
        for (let k = 0; k < len; k++) {
          net.fp(f, u, v, lit ? mix(crackC, glow, 0.35) : crackC, lit ? shade(glow, 0.3 + 0.3 * (k % 2)) : null);
          if (!lit && r() < 0.35) net.fp(f, u + 1, v, r() < 0.5 ? vine : moss);
          u += r() < 0.5 ? -1 : 1; v += r() < 0.8 ? 1 : 0;
        }
      }
      // roots and vines creeping down a side
      for (let s = 0, n = side ? Math.round(F.w / 16 * (o.vines ?? 1) + (r() < 0.3 ? 1 : 0)) : 0; s < n; s++) {
        let u = r() * F.w, v = r() < 0.6 ? 0 : r() * F.h * 0.4; const len = 4 + ((r() * F.h * 0.6) | 0);
        for (let k = 0; k < len && v < F.h; k++) {
          net.fp(f, u, v, (k + s) % 4 === 0 ? shade(vine, 0.75) : vine);
          if (r() < 0.2) net.fp(f, u + (r() < 0.5 ? -1 : 1), v, leaf);
          if (r() < 0.02 && L.flower) net.fp(f, u + 1, v, hex(L.flower));
          v += 1; if (r() < 0.3) u += r() < 0.5 ? -1 : 1;
        }
      }
      if (f === 'py' && (o.moss ?? 0.15) > 0) net.rect('py', 0, 0, F.w, F.h, (x, y) => (((x * 7 + y * 13 + ((x * y) % 5)) % 11) / 11 < (o.moss ?? 0.15) ? mix(moss, leaf, ((x + y) % 3) / 4) : null));
    }
    o.after?.(net, r, L);
  };
}

// the hollow face: a dark socket under the brow, two deep-set eyes, a faint ring of their light, a cracked iron rim
function faceOf(L) {
  return net => {
    const F = net.f.nz, cav = hex(L.cav), glow = hex(L.glow), hi = hex(L.glowHi);
    net.rect('nz', 1, 0, F.w - 2, F.h - 2, (x, y) => shade(mix(cav, hex(L.c), 0.06 + 0.05 * (y > 4 ? 1 : 0)), 1));
    net.rect('nz', 1, 0, F.w - 2, 1, shade(hex(L.c), 0.32));
    faceLit(net, 0.06);   // a floor of light for the whole head first, so the eyes' glow below is not overwritten
    // eyes: 2 x 1 each, set wide and deep, a white-hot pixel to the inside and a dim halo round them
    for (const [u, inner] of [[1, 2], [F.w - 3, F.w - 3]]) {
      const dim = shade(glow, 0.16);
      net.fp('nz', u - 1, 3, dim, dim); net.fp('nz', u + 2, 3, dim, dim); net.rect('nz', u, 4, 2, 1, dim, dim);
      net.rect('nz', u, 2, 2, 2, glow, glow); net.fp('nz', inner, 2, hi, hi); net.fp('nz', inner, 3, hi, hi);
    }
    // a split down the face, a seam where a nose was
    net.fp('nz', F.w / 2, 4, shade(hex(L.c), 0.45)); net.fp('nz', F.w / 2, 5, shade(hex(L.c), 0.4)); net.fp('nz', F.w / 2 - 1, 6, cav);
  };
}
// the chest: a cage of ribs over a dark cavity, a banked core glowing in it
function chestOf(L) {
  return net => {
    const F = net.f.nz, cav = hex(L.cav), glow = hex(L.glow), hi = hex(L.glowHi);
    const u0 = 3, u1 = F.w - 3, v0 = 2, v1 = F.h - 3, cu = F.w / 2 - 0.5, cv = (v0 + v1) / 2 + 0.5;
    for (let v = v0; v < v1; v++) for (let u = u0; u < u1; u++) {
      const d = Math.hypot((u - cu) / 3.2, (v - cv) / 2.6), k = Math.max(0, 1 - d);
      const c = mix(cav, glow, k * k * 0.85);
      net.fp('nz', u, v, c, k > 0.05 ? shade(glow, 0.08 + k * k * 0.95) : null);
    }
    const mid = Math.floor(F.w / 2) - (F.w % 2 ? 0 : 1);   // one hot seam down the middle (two side by side would read as a second pair of eyes)
    for (let v = Math.round(cv) - 2; v <= Math.round(cv) + 1; v++) net.fp('nz', mid + (v % 2), v, v === Math.round(cv) ? hi : mix(hi, glow, 0.5), v === Math.round(cv) ? hi : mix(hi, glow, 0.5));
    // the rims of the opening: a dark inner lip, a bright torn edge
    for (let u = u0 - 1; u <= u1; u++) { net.fp('nz', u, v0 - 1, shade(hex(L.c), 1.25)); net.fp('nz', u, v1, shade(hex(L.c), 0.5)); }
    for (let v = v0; v < v1; v++) { net.fp('nz', u0 - 1, v, shade(hex(L.c), 0.55)); net.fp('nz', u1, v, shade(hex(L.c), 1.2)); }
  };
}

S.bellward = {
  id: 'bellward', variants: 2, scale: 1.3, swing: 0.42, walkRef: 2.2, turn: 2.6, armourSound: 'clank',
  look: v => LOOKS[v],
  parts(L) {
    const plate = (o, after) => iron(L, Object.assign({}, o, { after }));
    const bar = P({ c: L.c, kind: 'metal' }, net => { net.each((f, u, v) => (u + v) % 5 === 0 ? hex(L.rust) : null); });
    const vinePaint = P({ c: L.vine, kind: 'leaf' }, net => net.each((f, u, v) => (v % 3 === 1 ? hex(L.leaf) : (u + v) % 7 === 0 && L.flower ? hex(L.flower) : null)));
    const chain = P({ c: '#5a5650', kind: 'metal' }, net => net.each((f, u, v) => (v % 2 ? hex('#2a2622') : (v % 4 === 0 ? hex(L.rust) : null))));
    const LH = 14, BY = 18, ARM = [11, 30, -2.5];
    const fist = plate({ pitch: 3, scars: 2 }, net => { for (let u = 1; u < 9; u += 2) { net.fp('nz', u, 1, shade(hex(L.c), 1.35)); net.fp('nz', u, 2, shade(hex(L.c), 0.7)); } for (let u = 0; u < 9; u++) net.fp('ny', u, 1 + (u % 3), shade(hex(L.c), 0.6)); });
    const shackle = net => { for (const f of SIDE) net.rect(f, 0, 6, net.f[f].w, 2, (x, y) => shade(hex('#4a4640'), y ? 0.8 : 1.15)); };
    return [
      // legs: thick pillars on wide iron feet
      part('legR', null, [-4.5, LH, 0], [7, LH, 7], [0, -LH / 2, 0], plate({ vines: 1.5 }), { role: 'leg', ph: 0, side: -1 }),
      part('legL', null, [4.5, LH, 0], [7, LH, 7], [0, -LH / 2, 0], plate({}), { role: 'leg', ph: Math.PI, side: 1 }),
      part('footR', 'legR', [0, -LH, -0.5], [8.4, 3, 9.4], [0, 1.5, -0.6], plate({ pitch: 9, moss: 0.3 })),
      part('footL', 'legL', [0, -LH, -0.5], [8.4, 3, 9.4], [0, 1.5, -0.6], plate({ pitch: 9, moss: 0.3 })),
      part('waist', null, [0, LH, 0.5], [12, 5, 8], [0, 2, 0], plate({ pitch: 3 })),
      // the torso leans forward from the pelvis (the hunch); head, pauldrons, ribs and hump ride on it
      part('body', null, [0, BY, 1], [16, 16, 10], [0, 8, 0], plate({ glowCracks: true, cracks: 2, vines: 1.2 }, chestOf(L)), { role: 'body', rot: [-0.28, 0, 0] }),
      part('hump', 'body', [0, 12, 4], [13, 7, 5], [0, 0, 1], plate({ pitch: 4, moss: 0.45, vines: 2 })),
      part('shoulderR', 'body', [-9.5, 12.5, 0.5], [9, 6, 11], [0, 0, 0], plate({ pitch: 3, moss: 0.35 }), { rot: [0, 0, 0.2] }),
      part('shoulderL', 'body', [9.5, 12.5, 0.5], [9, 6, 11], [0, 0, 0], plate({ pitch: 3, moss: 0.35 }), { rot: [0, 0, -0.2] }),
      part('rib0', 'body', [0, 12, -5.4], [11, 1.2, 1.4], [0, 0, 0], bar),
      part('rib1', 'body', [0, 9, -5.4], [10, 1.2, 1.4], [0, 0, 0], bar),
      part('rib2', 'body', [0, 6, -5.4], [9, 1.2, 1.4], [0, 0, 0], bar),
      // the small head sunk between the pauldrons, tipped back up against the hunch so it glares forward
      part('head', 'body', [0, 14.5, -4], [8, 8, 8], [0, 3.5, -1], plate({ pitch: 9, scars: 2, moss: 0.3 }, faceOf(L)), { role: 'head', rot: [0.2, 0, 0] }),
      part('brow', 'head', [0, 6.6, -5], [9, 2.4, 3], [0, 0, -0.4], plate({ pitch: 9, moss: 0.6 })),
      part('jaw', 'head', [0, 1.2, -4], [7, 3, 5], [0, -0.6, -0.6], plate({ pitch: 9 }, net => { const F = net.f.nz; for (let u = 0; u < F.w; u++) net.fp('nz', u, 0, u % 2 ? hex(L.cav) : shade(hex(L.c), 1.2)); })),
      // arms: upper arm, a heavier forearm with a broken shackle, a fist big as a block, nearly on the ground
      part('armR', null, [-ARM[0], ARM[1], ARM[2]], [6, 12, 6], [0, -5, 0], plate({}), { role: 'arm', ph: Math.PI, side: -1, rot: [0.06, 0, 0.05] }),
      part('armL', null, [ARM[0], ARM[1], ARM[2]], [6, 12, 6], [0, -5, 0], plate({ vines: 1.6 }), { role: 'arm', ph: 0, side: 1, rot: [0.06, 0, -0.05] }),
      part('foreR', 'armR', [0, -10, 0], [8, 11, 8], [0, -5, 0], plate({ glowCracks: true, cracks: 1.5 }, shackle), { rot: [0.14, 0, 0] }),
      part('foreL', 'armL', [0, -10, 0], [8, 11, 8], [0, -5, 0], plate({ vines: 1.5 }), { rot: [0.14, 0, 0] }),
      part('fistR', 'foreR', [0, -11, -0.5], [9, 6, 9], [0, -2.5, 0], fist),
      part('fistL', 'foreL', [0, -11, -0.5], [9, 6, 9], [0, -2.5, 0], fist),
      part('chain', 'foreR', [2.5, -4.5, 4.1], [1.4, 9, 1.4], [0, -4.5, 0], chain, { role: 'hair', ph: 1.3 }),
      // vines hanging off the pauldrons and across the chest
      part('vine1', 'body', [-5.5, 15.5, -5.4], [2, 13, 1], [0, -6.5, 0], vinePaint, { role: 'hair', ph: 0.4, rot: [0, 0, 0.08] }),
      part('vine2', 'shoulderL', [3, -3, -5.5], [1.5, 10, 1.5], [0, -5, 0], vinePaint, { role: 'hair', ph: 2.1 }),
      part('vine3', 'shoulderR', [-3.5, -3, 5], [1.5, 7, 1.5], [0, -3.5, 0], vinePaint, { role: 'hair', ph: 3.3 }),
    ];
  },
  anim: golemAnim,
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
// after the shared rig (anim.js): the weight, the slow head, the slam
function golemAnim(e, m, c) {
  const { U, t, dt, ph, A, Amax, pd, near, g, dead } = c;
  if (dead) return;
  const k = rate => 1 - Math.exp(-dt * rate);
  const P = m.parts, body = P.body, head = m.head, step = clamp(A / (Amax || 0.42), 0, 1);
  // ---- the lumber: the torso rolls over the planted leg and dips on each footfall
  const s = Math.sin(ph), dip = Math.abs(Math.cos(ph));
  if (body) {
    const u = body.userData;
    body.rotation.z = u.r0.z + s * 0.07 * step;
    body.rotation.x = u.r0.x - (1 - dip) * 0.05 * step + Math.sin(t * 1.1 + (e.id || 0)) * 0.015;
  }
  if (m.inner) m.inner.position.y -= (1 - dip) * 0.05 * step;
  m.root.rotation.z += s * 0.025 * step;
  // ---- footfalls: the ground shakes near the player, dust off the foot
  const cs = Math.cos(ph) > 0 ? 1 : -1;
  if (U.gc !== undefined && cs !== U.gc && step > 0.3 && e.onGround !== false && near) {
    if (pd < 16 && g) g.quake = Math.max(g.quake || 0, 0.55 * (1 - pd / 16));
    if (pd < 20 && g?.particles?.burst) {
      const side = cs > 0 ? -1 : 1, yaw = U.yaw || 0, lx = side * 5 / 16 * 1.3;
      g.particles.burst(e.pos.x + lx * Math.cos(yaw), e.pos.y + 0.05, e.pos.z - lx * Math.sin(yaw), 0x6a5e50, 5, 0.06);
    }
  }
  U.gc = cs;
  // ---- the slam: lift both arms overhead (0.25 s), bring them down hard (0.08 s), hold and recover (0.5 s)
  if (U.atk > (U.gAtkPrev ?? 0) + 0.5) U.gAtk0 = t;
  U.gAtkPrev = U.atk;
  let lift = 0, lean = 0, slam = false;
  if (U.gAtk0 !== undefined) {
    const q = (t - U.gAtk0) / 0.85;
    if (q >= 1) U.gAtk0 = undefined;
    else if (q < 0.3) { const a = q / 0.3; lift = 2.75 * (1 - (1 - a) * (1 - a)); lean = 0.14 * a; }
    else if (q < 0.4) { const a = (q - 0.3) / 0.1; lift = 2.75 + (0.95 - 2.75) * a * a; lean = 0.14 - 0.38 * a; if (!U.gSlam) { slam = a > 0.6; } }
    else { const a = (q - 0.4) / 0.6; lift = 0.95 * (1 - a * a * (3 - 2 * a)); lean = -0.24 * (1 - a); }
    if (q < 0.3) U.gSlam = false;
  }
  if (slam) {
    U.gSlam = true;
    if (g && pd < 18) g.quake = Math.max(g.quake || 0, 1.0 * (1 - pd / 18));
    const yaw = U.yaw || 0, fx = -Math.sin(yaw) * 1.3, fz = -Math.cos(yaw) * 1.3;
    if (g?.particles?.burst && pd < 24) { g.particles.burst(e.pos.x + fx, e.pos.y + 0.1, e.pos.z + fz, 0x6a5e50, 14, 0.14); for (let n = 0; n < 3; n++) g.particles.smoke?.(e.pos.x + fx + (Math.random() - 0.5), e.pos.y + 0.2, e.pos.z + fz + (Math.random() - 0.5), 1.2, 0.3); }
  }
  // arms: a short heavy swing with the gait (they hang, they don't pump), the slam over it; the forearms lag
  for (const a of m.arms) {
    const u = a.userData;
    a.rotation.x = u.r0.x + Math.sin(ph + u.ph) * A * 0.55 + lift;
    a.rotation.z = u.r0.z + (u.side || 0) * (0.04 + lift * 0.06) + Math.sin(t * 0.9 + (e.id || 0)) * 0.01;
  }
  for (const [n, sd] of [['foreR', -1], ['foreL', 1]]) { const f = P[n]; if (f) f.rotation.x = f.userData.r0.x + Math.max(0, -Math.sin(ph + (sd < 0 ? Math.PI : 0))) * A * 0.3 - lift * 0.08; }
  if (body) body.rotation.x += lean;
  if (P.jaw) P.jaw.rotation.x = P.jaw.userData.r0.x + (lift > 0.5 ? 0.25 : 0) + Math.max(0, Math.sin(t * 0.31 + (e.id || 0))) ** 8 * 0.12;
  // ---- the head: turns slowly toward the nearest threat and holds it there
  if (head) {
    U.gScan = (U.gScan ?? 0) - dt;
    if (U.gScan <= 0) {
      U.gScan = 0.4; let best = null, bd = 14;
      for (const o of g?.entities?.list || []) { if (!o.def?.hostile || o.dead || o === e) continue; const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z); if (d < bd) { bd = d; best = o; } }
      const p = g?.player;
      if (!best && p?.pos && !p.dead && (pd < 9 || e.ai?.angry > 0)) best = p;
      U.gT = best;
    }
    let ty = Math.sin(t * 0.21 + (e.id || 0)) * 0.25, tp = 0;
    const o = U.gT;
    if (o?.pos) {
      const dx = o.pos.x - e.pos.x, dz = o.pos.z - e.pos.z, dy = o.pos.y + (o === g?.player ? 1.6 : (o.h || 1) * 0.7) - (e.pos.y + 2.7);
      ty = wrap(Math.atan2(-dx, -dz) - (U.yaw || 0)); tp = Math.atan2(dy, Math.hypot(dx, dz) || 1);
    }
    U.gy = (U.gy ?? 0) + (clamp(ty, -1.15, 1.15) - (U.gy ?? 0)) * k(1.4);
    U.gp = (U.gp ?? 0) + (clamp(tp, -0.5, 0.4) - (U.gp ?? 0)) * k(1.6);
    const u = head.userData;
    head.rotation.y = u.r0.y + U.gy * 0.75;
    head.rotation.x = u.r0.x + U.gp;
    if (body) body.rotation.y = body.userData.r0.y + U.gy * 0.22;
  }
}

export default S;
