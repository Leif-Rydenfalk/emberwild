// The forest predators (src/mobs/forest.js), dark-fantasy pass (Leif 2026-11-29: the forest must feel "dangerous";
// "Minecraft-like but more realistic, our own art"; monsters "deadly and powerful").
//   gloomwolf   lean and wrong: legs too long for the body (dog-legged hinds, a hock that bends back), a deep chest
//               over a starved waist, ragged black fur with torn edges (cut-out pixels), the spine broken through the
//               hide (vertebrae standing out of a raw seam, ribs showing), a long low head with pale eyes that glow,
//               a jaw too wide for the skull, hung open with rows of teeth and four long fangs. Three coats: soot,
//               ash, frost.
//   hollowstag  ~2.9 blocks at the antlers: a starved deer on stilt legs, hide stretched over ribs and hip bones, a
//               long neck thrust forward, the head a bare skull with empty sockets and a cold light deep in each,
//               a hanging jaw, and enormous dead antlers (four beam segments and five tines a side) hung with moss
//               and small bones. Two looks: cold blue light, grave green light.
// Glow pixels sit in the emissive layer (atlas glowTex): they stay full while the body darkens with the light, so
// the eyes bloom at night; e.evilK (individual.js applyEvil) burns them brighter in the realm's colour. Each also
// carries an eyeshine: two small additive quads in front of the eyes that only show in the dark and when the
// thing faces you (the shine of eyes between the trees before you see what they belong to).
// Animation (sp.anim, after the shared rig in anim.js) reads e.ai.mode from the stalker brain:
//   wolf  stalk = a low crouch (knees and hocks bent, head below the shoulders, creeping); freeze = dead still,
//         one forepaw lifted, tail stiff, jaw parted, no breath; circle = a trot leaning into the turn with the head
//         held on you; hunt = a low run; e.leap = the pounce: forelegs reach, hinds kick back, jaw wide; bite = snap
//   stag  a slow wrong gait (irregular leg phases, a lurching stride, high folding forelegs, the body skewed off its
//         heading), the head tilting over toward you and twitching, the neck tracking you far out; hunt = the
//         charge: neck down, antlers forward, the ground shaking with each step
import * as THREE from '../../../../vendor/three.module.js';
import { part, P, Pa, hex, mix, shade, faceLit } from '../kit.js';

const S = {};
const T = [0, 0, 0, 0];   // a cut-out pixel (ragged edges)
const SIDE = ['px', 'nx', 'pz', 'nz'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- shared painters
// ragged fur: a shag coat, torn bottom edges (cut-outs), darker tufts, a few pale scars
function ragged(L, o = {}) {
  return (net, r) => {
    const c0 = o.c || L.c;
    P({ c: c0, kind: 'shag', back: o.back === undefined ? L.back : o.back, backAt: 0.25, belly: o.belly === undefined ? L.belly : o.belly, bellyAt: 0.7, seed: (r() * 1e9) | 0 })(net, r, L);
    const dk = shade(hex(c0), 0.55), scar = mix(hex(c0), hex(L.bone), 0.45);
    for (const f of SIDE) {
      const F = net.f[f];
      if (o.tear !== false && F.h >= 3) for (let u = 0; u < F.w; u++) { const k = (u * 7 + F.w * 3 + (r() * 3 | 0)) % 5; if (k < 2) net.fp(f, u, F.h - 1, T); if (k === 0 && F.h > 4 && r() < 0.5) net.fp(f, u, F.h - 2, T); }
      for (let s = 0, n = Math.max(1, (F.w * F.h / 18) | 0); s < n; s++) { const u = r() * F.w, v = r() * F.h * 0.8; net.fp(f, u, v, dk); net.fp(f, u, v + 1, dk); }
      if (o.scars && F.w * F.h > 20) for (let s = 0; s < o.scars; s++) { let u = r() * F.w, v = r() * F.h * 0.6; for (let k = 0; k < 3; k++, u += 1, v += 1) net.fp(f, u, v, scar); }
    }
    o.after?.(net, r, L);
  };
}
// the spine broken through: a raw seam down the top face with bone knuckles in it (vertebrae parts stand on it too)
function spineSeam(L, w = 2) {
  return net => {
    const F = net.f.py, flesh = hex(L.flesh), bone = hex(L.bone), u0 = Math.floor((F.w - w) / 2);
    for (let v = 0; v < F.h; v++) for (let u = u0 - 1; u < u0 + w + 1; u++) {
      const edge = u === u0 - 1 || u === u0 + w;
      net.fp('py', u, v, edge ? shade(flesh, 0.7) : (v % 2 ? shade(bone, 0.8) : bone));
    }
  };
}
// starved ribs on the two long sides: bone arcs with dark hollows between
function ribs(L, o = {}) {
  return net => {
    const bone = hex(L.bone), hol = hex(L.hollow || '#0e0c0a');
    for (const f of ['px', 'nx']) {
      const F = net.f[f], v0 = o.v0 ?? 1, v1 = F.h - (o.v1 ?? 1);
      for (let u = o.u0 ?? 1; u < F.w - (o.u1 ?? 1); u++) {
        const rib = (u % 2) === 0;
        for (let v = v0; v < v1; v++) {
          const c = net.fget(f, u, v);
          net.fp(f, u, v, rib ? mix(c, bone, v === v0 ? 0.75 : 0.45) : mix(c, hol, 0.55));
        }
      }
    }
  };
}
// glowing eye pixels: a hot core, an inner white pixel, a dim halo (the halo is glow only at a low level)
function eyePix(net, f, u, v, L, w = 2, h = 1) {
  const g = hex(L.eye), hi = hex(L.eyeHi), dim = shade(g, 0.22);
  for (const [du, dv] of [[-1, 0], [w, 0], [0, -1], [w - 1, h]]) net.fp(f, u + du, v + dv, mix(net.fget(f, u + du, v + dv), g, 0.25), dim);
  net.rect(f, u, v, w, h, g, g);
  net.fp(f, u + (f === 'px' ? 0 : w - 1), v, hi, hi);
}
// eyeshine: two little additive quads just in front of the eyes, children of the head (not in m.meshes, so the batch
// leaves them alone); the species anim fades them in with the dark and with the thing facing the player
function eyeshine(m, head, L, at, sep, size) {
  if (!head) return;
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(L.eye), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const geo = new THREE.PlaneGeometry(size / 16, size / 16 * 0.6);
  const g = new THREE.Group(); g.name = 'eyeshine';
  // the light pass (entities.js) darkens every material of the mob with the light around it; the shine is light
  // itself, so its colour is put back right before it draws
  const eye = new THREE.Color(L.eye), keep = () => mat.color.copy(eye);
  for (const sx of [-1, 1]) { const q = new THREE.Mesh(geo, mat); q.position.set(sx * sep / 16, 0, 0); q.renderOrder = 3; q.onBeforeRender = keep; g.add(q); }
  g.position.set(at[0] / 16, at[1] / 16, at[2] / 16);
  head.add(g); m.eyeshine = g; m.shineMat = mat;
}
// how much the eyeshine shows: the dark, and the head facing the player
function shine(e, m, g, U, dt, pd) {
  if (!m.shineMat) return;
  const day = g?.daylight ?? 0.5, p = g?.player?.pos;
  let face = 0;
  if (p && pd < 48) {
    const yaw = (U.yaw || 0) + (m.head?.rotation.y || 0) * 0.8 + (m.parts.neck?.rotation.y || 0), dx = p.x - e.pos.x, dz = p.z - e.pos.z;
    face = clamp((Math.cos(wrap(Math.atan2(-dx, -dz) - yaw)) - 0.6) / 0.4, 0, 1);
  }
  const want = e.dead ? 0 : clamp((0.6 - day) / 0.45, 0, 1) * face * (0.75 + 0.25 * Math.sin(U.t * 1.7 + (e.id || 0))) * (1 + 0.6 * (m.evilK || 0)) * (pd < 3 ? pd / 3 : 1);
  U.sh = (U.sh ?? 0) + (want - (U.sh ?? 0)) * (1 - Math.exp(-dt * 6));
  m.shineMat.opacity = clamp(U.sh, 0, 1) * 0.85;
  m.eyeshine.visible = U.sh > 0.02;
}

// ---------------------------------------------------------------- the gloomwolf
const WOLF = [
  { n: 'soot', c: '#25252b', back: '#16161a', belly: '#33333a', bone: '#cdc4aa', flesh: '#5a1c1e', eye: '#d6f4ea', eyeHi: '#ffffff', gum: '#4a1418', teeth: '#e6dcc2', maw: '#120606', hollow: '#0a0a0c' },
  { n: 'ash', c: '#3a3430', back: '#242020', belly: '#4a4440', bone: '#d2c6a6', flesh: '#5e2018', eye: '#ffd88a', eyeHi: '#fff6dc', gum: '#501a16', teeth: '#e8dcbc', maw: '#140806', hollow: '#0c0a08' },
  { n: 'frost', c: '#4a4e56', back: '#2c2f36', belly: '#5c6068', bone: '#d8d4c4', flesh: '#4e1c24', eye: '#bfe8ff', eyeHi: '#ffffff', gum: '#44161e', teeth: '#eae6d6', maw: '#0e0608', hollow: '#0a0b0e' },
];
// leg geometry (model px): front pivot y 14 at z -5, hind pivot y 15 at z 6.5 (see the comment at legs())
const WF = { y: 14, z: -5, up: 7, fore: 6.5 }, WB = { y: 15, z: 6.5, th: 7, sh: 5, mt: 3.66, r: [0.4, -0.9, 0.5] };
S.gloomwolf = {
  id: 'gloomwolf', variants: WOLF.length, swing: 0.62, walkRef: 2.6, turn: 11, tailWag: 0.05, quiet: false,
  look: v => WOLF[v],
  parts(L) {
    const fur = o => ragged(L, o || {});
    const bone = P({ c: L.bone, kind: 'bone' }, net => net.each((f, u, v) => (f === 'ny' ? shade(hex(L.bone), 0.6) : null)));
    const paw = P({ c: L.back, kind: 'shag' }, net => { for (let u = 0; u < net.W; u += 1) net.fp('nz', u, net.H - 1, u % 2 ? hex(L.bone) : shade(hex(L.back), 0.6)); });   // claws
    const out = [];
    // legs too long for the body; the forelegs straight with a knob of an elbow, the hinds dog-legged (the hock bends
    // back): each a chain under a role 'leg' pivot so the shared stride swings it whole
    for (const [s, sx] of [['R', -1], ['L', 1]]) {
      out.push(part('legF' + s, null, [sx * 2, WF.y, WF.z], [2, WF.up, 2.4], [0, -WF.up / 2, 0], fur({ tear: false, back: null, belly: null }), { role: 'leg', ph: sx < 0 ? 0 : Math.PI, side: sx }));
      out.push(part('foreF' + s, 'legF' + s, [0, -WF.up, 0], [1.5, WF.fore, 1.5], [0, -WF.fore / 2, 0], fur({ tear: false, back: null, belly: null, c: L.back })));
      out.push(part('pawF' + s, 'foreF' + s, [0, -WF.fore, 0], [2, 1, 3], [0, 0, -0.6], paw));
      out.push(part('legB' + s, null, [sx * 2.1, WB.y, WB.z], [2.6, WB.th, 3], [0, -WB.th / 2, 0], fur({ tear: false, belly: null }), { role: 'leg', ph: sx < 0 ? Math.PI : 0, side: sx, rot: [WB.r[0], 0, 0] }));
      out.push(part('shinB' + s, 'legB' + s, [0, -WB.th, 0], [1.5, WB.sh, 1.6], [0, -WB.sh / 2, 0], fur({ tear: false, back: null, belly: null, c: L.back }), { rot: [WB.r[1], 0, 0] }));
      out.push(part('metaB' + s, 'shinB' + s, [0, -WB.sh, 0], [1.3, WB.mt, 1.3], [0, -WB.mt / 2, 0], fur({ tear: false, back: null, belly: null, c: L.back }), { rot: [WB.r[2], 0, 0] }));
      out.push(part('pawB' + s, 'metaB' + s, [0, -WB.mt, 0], [2, 1, 2.8], [0, 0, -0.6], paw));
    }
    // the body: a deep chest, a starved waist, narrow hips; the spine standing out of a raw seam along the top
    out.push(part('body', null, [0, 16, -1.5], [6, 7, 8], [0, 0, -1.5], fur({ scars: 2, after: ribs(L, { v0: 2, v1: 1, u0: 3, u1: 1 }) }), { role: 'body' }));
    out.push(part('waist', 'body', [0, 1.2, 2.5], [4, 4.6, 5], [0, 0, 2.5], fur({ scars: 1, after: (net, r) => { ribs(L, { v0: 0, v1: 1, u0: 0, u1: 1 })(net, r); spineSeam(L, 1)(net); } })));
    out.push(part('hips', 'body', [0, 0.8, 7.5], [5, 5, 4], [0, 0, 2], fur({ after: spineSeam(L, 1) })));
    for (let i = 0; i < 6; i++)   // the vertebrae: knuckles of bone through the fur, the tallest over the shoulders
      out.push(part('vert' + i, 'body', [0, i < 2 ? 3.6 : i < 5 ? 3.1 : 3.4, -4 + i * 2.4], [1.2, i < 2 ? 1.8 : 1.4, 1.1], [0, 0.4, 0], bone, { rot: [0.35, 0, 0] }));
    out.push(part('hipR', 'hips', [-2.2, 2.6, 0.8], [1.2, 1, 1.4], [0, 0, 0], bone));
    out.push(part('hipL', 'hips', [2.2, 2.6, 0.8], [1.2, 1, 1.4], [0, 0, 0], bone));
    // the ruff: ragged hackles round the neck, tatters under the chest and belly
    out.push(part('ruff', 'body', [0, 0.6, -5.3], [6.5, 6, 4], [0, 0, 0], fur({ scars: 1 }), { rot: [-0.25, 0, 0] }));
    out.push(part('hackles', 'body', [0, 3.6, -3.5], [3.5, 1.6, 5], [0, 0.3, 0], fur({ belly: null }), { rot: [0.25, 0, 0] }));
    out.push(part('tatter0', 'body', [-1.5, -3.5, -3], [2, 3, 1], [0, -1.5, 0], fur({ belly: null }), { role: 'hair', ph: 0.3 }));
    out.push(part('tatter1', 'body', [1.5, -3.5, -1], [2, 2.5, 1], [0, -1.25, 0], fur({ belly: null }), { role: 'hair', ph: 1.7 }));
    out.push(part('tatter2', 'waist', [0, -2.2, 1.5], [2.5, 2, 1], [0, -1, 0], fur({ belly: null }), { role: 'hair', ph: 2.9 }));
    // the head: long and low, a heavy brow over pale eyes, ears laid back, a long muzzle, and the jaw: wider than the
    // skull, longer than the muzzle, hung open on rows of teeth with four fangs
    const skull = fur({ tear: false, belly: null, after: net => {
      const F = net.f.nz, br = shade(hex(L.back), 0.55);
      faceLit(net, 0.05);
      net.rect('nz', 0, 0, F.w, 1, br);
      eyePix(net, 'nz', 0, 1, L, 2, 1); eyePix(net, 'nz', F.w - 2, 1, L, 2, 1);
      net.fp('nz', 1, 2, shade(hex(L.eye), 0.35), shade(hex(L.eye), 0.2)); net.fp('nz', F.w - 2, 2, shade(hex(L.eye), 0.35), shade(hex(L.eye), 0.2));   // the slant
      eyePix(net, 'px', 0, 1, L, 1, 1); eyePix(net, 'nx', net.f.nx.w - 1, 1, L, 1, 1);   // seen from the side too
    } });
    out.push(part('head', null, [0, 17, -9.5], [5, 4, 5], [0, -0.2, -1.5], skull, { role: 'head' }));
    out.push(part('muzzle', 'head', [0, -0.6, -4], [3, 2.2, 4.5], [0, 0, -2.25], fur({ tear: false, back: L.back, belly: null, after: net => {
      net.crect('nz', 0, 0, 3, 1, hex('#0c0a0a'));   // the nose
      for (const f of ['nz', 'px', 'nx']) { const F = net.f[f]; for (let u = 0; u < F.w; u++) net.fp(f, u, F.h - 1, (u % 2) ? hex(L.gum) : hex(L.teeth)); }   // the upper teeth along the lip
      net.rect('ny', 0, 0, 3, 5, hex(L.maw)); for (let v = 0; v < 4; v++) { net.fp('ny', 0, v, hex(L.teeth)); net.fp('ny', 2, v, hex(L.teeth)); }
    } })));
    const jaw = P({ c: L.back, kind: 'shag' }, net => {
      const F = net.f.py; net.rect('py', 0, 0, F.w, F.h, hex(L.maw));
      for (let v = 0; v < F.h; v++) { net.fp('py', 0, v, v % 2 ? hex(L.gum) : hex(L.teeth)); net.fp('py', F.w - 1, v, v % 2 ? hex(L.gum) : hex(L.teeth)); }   // teeth all down both sides
      net.rect('py', 1, F.h - 2, F.w - 2, 2, hex(L.gum)); net.fp('py', 1, 0, hex(L.teeth)); net.fp('py', F.w - 2, 0, hex(L.teeth));
      for (const f of ['px', 'nx', 'nz']) { const G = net.f[f]; for (let u = 0; u < G.w; u++) net.fp(f, u, 0, u % 2 ? hex(L.gum) : hex(L.teeth)); }
    });
    out.push(part('jaw', 'head', [0, -2.2, -2], [4.4, 1.2, 6], [0, -0.4, -2.8], jaw, { rot: [-0.3, 0, 0] }));   // r0 hangs it open (-x drops the front)
    const fang = P({ c: L.teeth, kind: 'bone' }, net => net.each((f, u, v, F) => (v === F.h - 1 && f !== 'py' ? shade(hex(L.teeth), 1.08) : null)));
    out.push(part('fangR', 'jaw', [-1.6, 0.2, -5.3], [0.5, 1.5, 0.5], [0, 0.75, 0], fang));
    out.push(part('fangL', 'jaw', [1.6, 0.2, -5.3], [0.5, 1.5, 0.5], [0, 0.75, 0], fang));
    out.push(part('fangUR', 'muzzle', [-1.1, -1.1, -4], [0.5, 1.5, 0.5], [0, -0.75, 0], fang));
    out.push(part('fangUL', 'muzzle', [1.1, -1.1, -4], [0.5, 1.5, 0.5], [0, -0.75, 0], fang));
    const ear = fur({ tear: false, belly: null, after: net => { net.rect('nz', 0, 1, net.W, net.H - 1, hex(L.maw)); net.fp('px', 0, 0, T); } });
    out.push(part('earR', 'head', [-1.8, 2.2, 0.5], [1.6, 3, 1], [0, 1.5, 0], ear, { role: 'ear', side: -1, rot: [0.75, 0, -0.25] }));
    out.push(part('earL', 'head', [1.8, 2.2, 0.5], [1.6, 3, 1], [0, 1.5, 0], ear, { role: 'ear', side: 1, rot: [0.75, 0, 0.25] }));
    // a thin ragged tail carried low
    out.push(part('tail', null, [0, 18, 11], [1.6, 9, 1.6], [0, -4.5, 0], fur({ belly: null, back: L.back }), { role: 'tail', rot: [-0.5, 0, 0] }));
    out.push(part('tailTip', 'tail', [0, -9, 0], [1.2, 2, 1.2], [0, -1, 0], P({ c: L.bone, kind: 'bone' })));   // the tail bone through the end
    return out;
  },
  post(m, L) {
    m.legLen = (WF.up + WF.fore + 1) / 16;   // the whole leg, not its top segment: the stride keeps the paws planted
    eyeshine(m, m.parts.head, L, [0, 0.55, -4.15], 1.55, 1.6);
  },
  anim: wolfAnim,
};

// ---------------------------------------------------------------- the hollowstag
const STAG = [
  { n: 'cold', c: '#2a2620', back: '#1c1915', belly: '#3a342c', bone: '#d6cdb4', flesh: '#4a2420', eye: '#cfe4ff', eyeHi: '#ffffff', hollow: '#070707', moss: '#3c4a26', mossHi: '#5c6c34', antler: '#6a604e', tine: '#a69c86', hang: '#c8bea6' },
  { n: 'grave', c: '#24201e', back: '#171412', belly: '#322c28', bone: '#c8bfa4', flesh: '#40221e', eye: '#a8ffd0', eyeHi: '#f0fff6', hollow: '#050605', moss: '#2e4024', mossHi: '#4c6230', antler: '#5e5646', tine: '#9a9078', hang: '#bab096' },
];
const SF = { y: 14.5, z: -5.5, up: 7.5, fore: 6.5 }, SB = { y: 15.5, z: 6, th: 7, sh: 5.5, mt: 3.9, r: [0.35, -0.95, 0.6] };
S.hollowstag = {
  id: 'hollowstag', variants: STAG.length, scale: 1.4, swing: 0.4, walkRef: 2.4, turn: 2.2, tailWag: 0.03,
  look: v => STAG[v],
  parts(L) {
    const hide = o => ragged(L, Object.assign({ scars: 1 }, o || {}));
    const bone = P({ c: L.bone, kind: 'bone' }, net => net.each((f, u, v, F) => (f === 'ny' ? shade(hex(L.bone), 0.6) : (u + v * 3) % 7 === 0 ? shade(hex(L.bone), 0.82) : null)));
    const hoof = P({ c: '#1a1612', kind: 'smooth' }, net => { for (let u = 0; u < net.W; u++) net.fp('nz', u, 0, shade(hex('#1a1612'), 1.6)); });
    const out = [];
    // stilt legs: a knob of a knee, bare cannon bones (bone showing through), split hooves; the hinds bend back at the hock
    // the gait phases are wrong on purpose (not the diagonal pairs of a walking animal): sp.anim warps them further
    const PH = { FR: 0, FL: 2.5, BR: 3.6, BL: 0.9 };
    for (const [s, sx] of [['R', -1], ['L', 1]]) {
      out.push(part('legF' + s, null, [sx * 2, SF.y, SF.z], [1.7, SF.up, 2], [0, -SF.up / 2, 0], hide({ tear: false, belly: null }), { role: 'leg', ph: PH['F' + s], side: sx }));
      out.push(part('knee' + s, 'legF' + s, [0, -SF.up, 0], [2, 1.4, 2.1], [0, 0, 0], bone));
      out.push(part('foreF' + s, 'legF' + s, [0, -SF.up, 0], [1.1, SF.fore, 1.1], [0, -SF.fore / 2, 0], bone));
      out.push(part('hoofF' + s, 'foreF' + s, [0, -SF.fore, 0], [1.6, 1, 1.8], [0, 0, -0.3], hoof));
      out.push(part('legB' + s, null, [sx * 2.1, SB.y, SB.z], [2.2, SB.th, 2.8], [0, -SB.th / 2, 0], hide({ tear: false, belly: null }), { role: 'leg', ph: PH['B' + s], side: sx, rot: [SB.r[0], 0, 0] }));
      out.push(part('shinB' + s, 'legB' + s, [0, -SB.th, 0], [1.3, SB.sh, 1.4], [0, -SB.sh / 2, 0], hide({ tear: false, back: null, belly: null, c: L.back }), { rot: [SB.r[1], 0, 0] }));
      out.push(part('metaB' + s, 'shinB' + s, [0, -SB.sh, 0], [1.1, SB.mt, 1.1], [0, -SB.mt / 2, 0], bone, { rot: [SB.r[2], 0, 0] }));
      out.push(part('hoofB' + s, 'metaB' + s, [0, -SB.mt, 0], [1.6, 1, 1.8], [0, 0, -0.3], hoof));
    }
    // the starved body: hide over a rib cage, a pinched waist, hip bones through the rump, the spine a row of knuckles
    out.push(part('body', null, [0, 17.5, -2.5], [5.5, 6.5, 8], [0, 0, 0], hide({ scars: 2, after: ribs(L, { v0: 1, v1: 2, u0: 1, u1: 2 }) }), { role: 'body' }));
    out.push(part('waist', 'body', [0, 0.9, 4.5], [3.6, 4.4, 4], [0, 0, 0], hide({ after: (net, r) => { ribs(L, { v0: 0, v1: 1, u0: 0, u1: 2 })(net, r); spineSeam(L, 1)(net); } })));
    out.push(part('hips', 'body', [0, 0.4, 8.2], [4.8, 5.2, 4.2], [0, 0, 0], hide({ after: spineSeam(L, 1) })));
    out.push(part('hipR', 'hips', [-2.3, 2.5, -0.6], [1.4, 1.4, 2], [0, 0, 0], bone));
    out.push(part('hipL', 'hips', [2.3, 2.5, -0.6], [1.4, 1.4, 2], [0, 0, 0], bone));
    for (let i = 0; i < 7; i++) out.push(part('vert' + i, 'body', [0, i < 3 ? 3.4 : i < 5 ? 3 : 3.1, -3.5 + i * 2], [1, i < 2 ? 1.8 : 1.2, 1], [0, 0.4, 0], bone, { rot: [0.3, 0, 0] }));
    out.push(part('tatter0', 'body', [-1.2, -3.2, 0], [1.6, 3.5, 1], [0, -1.75, 0], hide({ belly: null }), { role: 'hair', ph: 0.5 }));
    out.push(part('tatter1', 'waist', [1, -2.2, 0.5], [1.4, 3, 1], [0, -1.5, 0], hide({ belly: null }), { role: 'hair', ph: 2.2 }));
    out.push(part('tail', 'hips', [0, 1.5, 2.1], [1.4, 3, 1], [0, -1.5, 0.3], hide({ belly: null }), { role: 'tail', rot: [-0.2, 0, 0] }));
    // the neck thrust forward and the bare skull at the end of it
    out.push(part('neck', null, [0, 19.5, -6], [2.4, 7.5, 2.6], [0, 3.75, 0], hide({ tear: false, after: ribs(L, { v0: 1, v1: 1, u0: 0, u1: 0 }) }), { role: 'neck', rot: [-1.05, 0, 0] }));
    out.push(part('mane', 'neck', [0, 1, 1.3], [1.4, 6, 1.6], [0, 3, 0.4], hide({ belly: null, back: null, c: L.back })));
    const skull = P({ c: L.bone, kind: 'bone' }, net => {
      const F = net.f.nz, hol = hex(L.hollow), bn = hex(L.bone);
      faceLit(net, 0.05);
      // the empty sockets: wide black holes, a cold point of light deep in each, the brow cracked over them
      for (const u of [0, F.w - 2]) {
        net.rect('nz', u, 1, 2, 2, hol);
        const iu = u === 0 ? 1 : F.w - 2, g = hex(L.eye), dim = shade(g, 0.25);
        net.fp('nz', iu, 2, g, g); net.fp('nz', u === 0 ? 0 : F.w - 1, 2, mix(hol, g, 0.2), dim); net.fp('nz', iu, 1, mix(hol, g, 0.3), dim);
      }
      net.fp('nz', Math.floor(F.w / 2), 0, shade(bn, 0.5)); net.fp('nz', Math.floor(F.w / 2), 1, shade(bn, 0.6));
      for (const f of ['px', 'nx']) { const G = net.f[f], u = f === 'px' ? G.w - 1 : 0, g = hex(L.eye); net.rect(f, f === 'px' ? G.w - 2 : 0, 1, 2, 2, hol); net.fp(f, u, 2, shade(g, 0.6), shade(g, 0.5)); }
      for (let u = 0; u < F.w; u++) net.fp('py', u, (u * 3) % net.f.py.h, mix(bn, hex(L.moss), 0.5));   // moss in the cracks of the crown
    });
    out.push(part('head', 'neck', [0, 7.5, 0], [5, 4, 4], [0, 0.6, -0.6], skull, { role: 'head', rot: [0.75, 0, 0] }));   // with the neck: nose down 0.3
    out.push(part('muzzle', 'head', [0, -0.4, -2.6], [2.6, 2.3, 5], [0, -0.2, -2.5], P({ c: L.bone, kind: 'bone' }, net => {
      const F = net.f.nz, hol = hex(L.hollow);
      net.crect('nz', 0, 0, 2, 1, hol); net.crect('nz', 0, 1, 1, 1, hol);   // the nasal hole
      for (const f of ['px', 'nx']) { const G = net.f[f]; for (let u = 0; u < G.w; u++) net.fp(f, u, G.h - 1, u % 2 ? hol : shade(hex(L.bone), 1.1)); net.rect(f, 1, 0, 2, 1, shade(hex(L.bone), 0.7)); }
      void F;
    }), { rot: [-0.25, 0, 0] }));
    out.push(part('jaw', 'muzzle', [0, -1.4, 0.4], [2.1, 0.9, 5.2], [0, -0.45, -2.6], P({ c: L.bone, kind: 'bone' }, net => { const F = net.f.py; net.rect('py', 0, 0, F.w, F.h, hex(L.hollow)); for (let v = 0; v < F.h; v += 2) { net.fp('py', 0, v, shade(hex(L.bone), 1.1)); net.fp('py', F.w - 1, v, shade(hex(L.bone), 1.1)); } }), { rot: [-0.4, 0, 0] }));
    // the antlers: per side a beam of four segments sweeping out, back and up, then forward at the crown; five tines;
    // moss hanging in strands (role hair: they sway) with small bones tied in them
    const ant = P({ c: L.antler, kind: 'bark' }, net => net.each((f, u, v, F) => (f === 'py' ? hex(L.tine) : (u + v) % 5 === 0 ? shade(hex(L.antler), 0.7) : null)));
    const tip = P({ c: L.antler, kind: 'bark', tip: { c: L.tine, frac: 0.45 } });
    const moss = P({ c: L.moss, kind: 'leaf' }, net => net.each((f, u, v, F) => (v % 3 === 1 ? hex(L.mossHi) : v === F.h - 1 && u % 2 ? T : null)));
    const hang = P({ c: L.hang, kind: 'bone' }, net => net.each((f, u, v) => ((u + v) % 3 === 0 ? shade(hex(L.hang), 0.7) : null)));
    const headRot = -1.05 + 0.75;   // the head's pitch in the world (neck + head), for hanging things straight down
    for (const [s, sd] of [['R', -1], ['L', 1]]) {
      const out0 = -sd;   // +z rotation tips +y toward -x: the right antler (x < 0) spreads with +z
      const segs = [
        { len: 4, th: 1.5, rz: out0 * 1.15, rx: 0.3 },
        { len: 3.5, th: 1.25, rz: -out0 * 0.3, rx: -0.1 },
        { len: 3.2, th: 1.05, rz: -out0 * 0.45, rx: -0.35 },
        { len: 2.5, th: 0.85, rz: out0 * 0.15, rx: -0.3 },
      ];
      let parent = 'head', at = [sd * 1.4, 2.4, 0.6], cz = 0, cx = headRot;
      const name = i => 'ant' + s + i;
      segs.forEach((g, i) => {
        out.push(part(name(i), parent, at, [g.th, g.len, g.th], [0, g.len / 2, 0], i === 3 ? tip : ant, { rot: [g.rx, 0, g.rz] }));
        cz += g.rz; cx += g.rx;
        if (i === 1 || i === 2) {   // moss strands off the beam, hanging straight down whatever the beam does
          const len = i === 1 ? 5 : 3.5, mn = 'moss' + s + i;
          out.push(part(mn, name(i), [0, g.len * 0.7, 0], [0.8, len, 0.8], [0, -len / 2, 0], moss, { role: 'hair', ph: i * 1.3 + (sd > 0 ? 0.7 : 0), rot: [-cx, 0, -cz] }));
          if (i === 1) out.push(part('bone' + s, mn, [0, -len, 0], [1.1, 1.4, 1.1], [0, -0.7, 0], hang));
        }
        parent = name(i); at = [0, g.len, 0];
      });
      // tines: brow tine forward and up, a bez tine, two up off the beam, an outer crown point
      const tines = [
        ['brow', 0, 2.2, 3.2, -1.25, -out0 * 0.3],
        ['bez', 1, 1.4, 2.6, -0.9, -out0 * 0.5],
        ['trez', 1, 3.6, 3.2, -0.1, -out0 * 0.9],
        ['royal', 2, 2.2, 2.8, 0.2, -out0 * 0.8],
        ['crown', 2, 3.8, 2.4, 0.4, out0 * 0.5],
      ];
      for (const [n, seg, y, len, rx, rz] of tines) out.push(part(n + s, name(seg), [0, y, 0], [0.75, len, 0.75], [0, len / 2, 0], tip, { rot: [rx, 0, rz] }));
      // the moss on the brow tine: one short beard
      out.push(part('beard' + s, 'brow' + s, [0, 1.6, 0], [0.8, 2.5, 0.8], [0, -1.25, 0], moss, { role: 'hair', ph: 2.6 + sd, rot: [-(headRot + segs[0].rx + tines[0][4]), 0, -(segs[0].rz + tines[0][5])] }));
    }
    return out;
  },
  post(m, L) {
    m.legLen = (SF.up + SF.fore + 1) / 16 * 1.4;
    // the moss and the bones hang straight down from wherever they sit on the antlers (exactly: the inverse of the
    // parent's orientation in the model at rest), then sway from there (role hair)
    m.root.updateMatrixWorld(true);
    const q = new THREE.Quaternion(), r0 = new THREE.Quaternion();
    m.root.getWorldQuaternion(r0).invert();
    for (const n in m.parts) if (/^(moss|beard)[RL]/.test(n)) {
      const o = m.parts[n]; o.parent.getWorldQuaternion(q); o.quaternion.copy(q.premultiply(r0)).invert();
      o.userData.r0 = o.rotation.clone();
    }
    eyeshine(m, m.parts.head, L, [0, 0.6, -2.75], 1.5, 1.4);
  },
  anim: stagAnim,
};

// ---------------------------------------------------------------- the rare nights' own (src/mobs/nightfolk.js)
S.redmaw = { ...S.gloomwolf, id: 'redmaw', variants: 1, look: () => ({ ...WOLF[0], n: 'red', c: '#5a1512', back: '#380a08', belly: '#74231a', eye: '#ff5a30', eyeHi: '#ffd0a0' }) };
S.moonstag = { ...S.hollowstag, id: 'moonstag', variants: 1, look: () => ({ ...STAG[0], n: 'moon', c: '#c4cce0', back: '#aab2cc', belly: '#e4e8f4', bone: '#f4f4ff', flesh: '#8a90b0', eye: '#ffffff', hollow: '#38405a', moss: '#8aa0c0', mossHi: '#c0d4f0', antler: '#d0d8f0', tine: '#f0f4ff', hang: '#ffffff' }) };

// ---------------------------------------------------------------- animation
const ease = (dt, rate) => 1 - Math.exp(-dt * rate);
const HQ = new THREE.Quaternion(), HQ2 = new THREE.Quaternion(), HE = new THREE.Euler();
function setRx(o, x) { if (o) o.rotation.x = o.userData.r0.x + x; }

function wolfAnim(e, m, c) {
  const { U, t, dt, ph, A, Amax, swing, pd, g, dead } = c;
  shine(e, m, g, U, dt, pd);
  if (dead) return;
  const P = m.parts, ai = e.ai || {}, mode = ai.mode || 'roam', id = e.id || 0;
  const crouchT = { stalk: 1, freeze: 0.75, circle: 0.4, hunt: 0.3, roam: 0.12, flee: 0 }[mode] ?? 0.12;
  U.wc = (U.wc ?? 0) + (crouchT - (U.wc ?? 0)) * ease(dt, 4);
  U.wf = (U.wf ?? 0) + ((mode === 'freeze' ? 1 : 0) - (U.wf ?? 0)) * ease(dt, 12);   // the freeze snaps on
  const air = (e.leap > 0) || (mode === 'hunt' && e.onGround === false);
  U.wl = (U.wl ?? 0) + ((air ? 1 : 0) - (U.wl ?? 0)) * ease(dt, air ? 18 : 9);
  if (e.leap > 0 && !U.wLeapOn && g?.particles?.burst && pd < 24) g.particles.burst(e.pos.x, e.pos.y + 0.05, e.pos.z, 0x3a3228, 6, 0.08);   // the spring kicks up the litter
  U.wLeapOn = e.leap > 0;
  const cr = U.wc, fr = U.wf, lp = U.wl;
  // ---- the crouch: knees and hocks bend so the body comes down with the paws planted
  if (m.inner) m.inner.position.y -= cr * 2.3 / 16 * (1 - lp);
  const knee = Math.max(0, Math.cos(ph)), kneeB = Math.max(0, -Math.cos(ph));   // a foot folds up as it swings through
  for (const [s, sx] of [['R', -1], ['L', 1]]) {
    const lF = P['legF' + s], lB = P['legB' + s], off = sx < 0 ? 0 : Math.PI;
    const fold = Math.max(0, Math.sin(ph + off + Math.PI / 2)) * A;
    if (lF) lF.rotation.x += -cr * 0.6 * (1 - lp) + lp * 1.25 + (s === 'R' ? fr * 0.45 : 0);
    setRx(P['foreF' + s], cr * 1.1 * (1 - lp) * (s === 'R' ? 1 - fr : 1) + fold * 0.9 - lp * 0.2 + (s === 'R' ? -fr * 1.6 : 0));   // the lifted forepaw curls back under
    if (lB) lB.rotation.x += cr * 0.45 * (1 - lp) - lp * 1.1;
    setRx(P['shinB' + s], -cr * 0.7 * (1 - lp) - fold * 0.6 + lp * 0.5);
    setRx(P['metaB' + s], cr * 0.3 * (1 - lp) + fold * 0.3 + lp * 0.2);
  }
  void knee; void kneeB;
  // ---- the body: shoulders low in the stalk, the leap pitches it with the jump; no breath while frozen
  const body = P.body;
  if (body) {
    body.rotation.x = body.userData.r0.x - cr * 0.06 + lp * 0.08;
    if (fr > 0.5) body.position.y = body.userData.p0.y;
  }
  // a lean into the turn while circling (and running)
  const yr = U.wYaw === undefined || dt <= 0 ? 0 : wrap((U.yaw || 0) - U.wYaw) / dt; U.wYaw = U.yaw || 0;
  U.wLean = (U.wLean ?? 0) + (clamp(-yr * 0.12, -0.22, 0.22) * (mode === 'circle' || mode === 'hunt' ? 1 : 0.3) - (U.wLean ?? 0)) * ease(dt, 6);
  m.root.rotation.z += U.wLean;
  const vy = e.vel?.y || 0;
  m.root.rotation.x += lp * clamp(vy * 1.6, -0.35, 0.35);
  // ---- the head: low and level in the stalk (eyes up at you), dead still in the freeze, thrust out in the leap
  const h = m.head;
  if (h) {
    if (h.userData.p0) { h.position.y = h.userData.p0.y - cr * 2.2 / 16 + lp * 0.5 / 16; h.position.z = h.userData.p0.z - lp * 1 / 16 - swing * 0.12; }
    h.rotation.x += cr * 0.12 - lp * 0.15;
    if (fr > 0.01) { U.wHx ??= h.rotation.x; U.wHy ??= h.rotation.y; h.rotation.x = h.rotation.x * (1 - fr) + U.wHx * fr; h.rotation.y = h.rotation.y * (1 - fr) + U.wHy * fr; }   // locked on
    if (fr < 0.05) { U.wHx = h.rotation.x; U.wHy = h.rotation.y; }
  }
  // ---- the jaw: always hung a little open, a snarl in the freeze, gaping in the leap, a snap on the bite
  const snarl = Math.max(0, Math.sin(t * 0.7 + id)) ** 6 * 0.15;
  const bite = swing > 0 ? (swing > 0.5 ? -0.25 : 0.7) : 0;
  setRx(P.jaw, -(fr * 0.22 + lp * 0.75 + snarl + bite + (mode === 'hunt' ? 0.12 : 0)));   // -x opens
  // ---- ears: pricked in the freeze, pinned back in the hunt and the leap
  for (const ear of m.ears) ear.rotation.x = ear.userData.r0.x - fr * 0.6 + (mode === 'hunt' ? 0.3 : 0) + lp * 0.3;
  // ---- the tail: low and still while stalking, rigid out behind in the freeze, streaming in the leap
  const tl = P.tail;
  if (tl) {
    const u = tl.userData;
    tl.rotation.y = u.r0.y + (tl.rotation.y - u.r0.y) * (1 - Math.max(fr, cr * 0.6));
    tl.rotation.x = u.r0.x + cr * 0.15 - fr * 0.75 - lp * 0.9 - (mode === 'hunt' ? 0.35 : 0);
  }
  for (const n of ['tatter0', 'tatter1', 'tatter2']) if (P[n] && fr > 0.5) P[n].rotation.x = P[n].userData.r0.x;
  void Amax;
}

function stagAnim(e, m, c) {
  const { U, t, dt, ph, A, Amax, swing, pd, near, g, dead } = c;
  shine(e, m, g, U, dt, pd);
  if (dead) return;
  const P = m.parts, ai = e.ai || {}, mode = ai.mode || 'roam', id = e.id || 0, step = clamp(A / (Amax || 0.4), 0, 1);
  const charging = mode === 'hunt' && U.spd > 2;
  U.sc = (U.sc ?? 0) + ((charging ? 1 : 0) - (U.sc ?? 0)) * ease(dt, charging ? 5 : 2);
  const ch = U.sc;
  // ---- the wrong gait: each leg's phase warped (a lurch through the swing, a hang at the back), forelegs folding high
  for (const l of m.legs) {
    const u = l.userData, q = ph + u.ph, w = q + 0.6 * Math.sin(q);
    l.rotation.x = u.r0.x + Math.sin(w) * A * (1 + ch * 0.35);
  }
  for (const [s] of [['R'], ['L']]) {
    const lF = P['legF' + s], q = ph + (lF?.userData.ph || 0);
    setRx(P['foreF' + s], Math.max(0, Math.cos(q + 0.6 * Math.sin(q))) * A * 1.9);
    const lB = P['legB' + s], qb = ph + (lB?.userData.ph || 0);
    setRx(P['shinB' + s], -Math.max(0, -Math.cos(qb)) * A * 0.9);
  }
  // the body skewed off its heading, rolling and dipping on the lurch
  if (m.inner) { m.inner.rotation.y = 0.12 * Math.sin(id * 1.7) * (1 - ch); m.inner.position.y -= Math.abs(Math.sin(ph * 2 + 0.6 * Math.sin(ph))) * 0.05 * step; }
  m.root.rotation.z += Math.sin(ph + 0.6 * Math.sin(ph)) * 0.04 * step;
  // ---- footfalls of the charge: the ground shakes, the litter flies
  const cs = Math.cos(ph) > 0 ? 1 : -1;
  if (U.sgc !== undefined && cs !== U.sgc && ch > 0.4 && near && e.onGround !== false) {
    if (pd < 14 && g) g.quake = Math.max(g.quake || 0, 0.35 * (1 - pd / 14));
    if (pd < 20 && g?.particles?.burst) g.particles.burst(e.pos.x, e.pos.y + 0.05, e.pos.z, 0x4a3e30, 4, 0.06);
  }
  U.sgc = cs;
  // ---- the neck: tracks you far out (slowly, it never quite stops looking); in the charge it drops, antlers forward
  const neck = P.neck, head = m.head, p = g?.player;
  let ty = Math.sin(t * 0.17 + id) * 0.3, tp = 0;
  if (p?.pos && pd < 32 && !p.dead) {
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
    ty = wrap(Math.atan2(-dx, -dz) - (U.yaw || 0)); tp = Math.atan2(p.pos.y + 1.6 - (e.pos.y + 2.4), Math.hypot(dx, dz) || 1);
  }
  U.sy = (U.sy ?? 0) + (clamp(ty, -1.4, 1.4) * (1 - ch * 0.8) - (U.sy ?? 0)) * ease(dt, 1.2);
  U.sp = (U.sp ?? 0) + (clamp(tp, -0.4, 0.4) - (U.sp ?? 0)) * ease(dt, 1.5);
  if (neck) {
    const u = neck.userData;
    neck.rotation.y = u.r0.y + U.sy * 0.55;
    neck.rotation.x = u.r0.x + U.sp * 0.4 - ch * 0.5 - swing * 0.35 + Math.sin(t * 0.9 + id) * 0.02;
    neck.rotation.z = u.r0.z;
  }
  if (head) {
    const u = head.userData;
    // the tilt: the skull rolls over toward you, slow, and now and then twitches (a fast small jerk, then it holds)
    const tiltT = (pd < 24 ? 0.5 : 0.15) * (Math.sin(id * 2.3) > 0 ? 1 : -1) * (1 - ch);
    U.st = (U.st ?? 0) + (tiltT - (U.st ?? 0)) * ease(dt, 0.7);
    U.tw = (U.tw ?? (2 + (id % 5))) - dt;
    if (U.tw <= 0) { U.tw = 2.5 + ((t * 7.3 + id) % 4); U.twA = (((t * 13.1) % 1) - 0.5) * 0.5; U.twT = t; }
    const twitch = U.twT !== undefined && t - U.twT < 0.6 ? U.twA * (t - U.twT < 0.08 ? (t - U.twT) / 0.08 : 1 - (t - U.twT - 0.08) / 0.52) : 0;
    head.rotation.z = u.r0.z + U.st + twitch;
    head.rotation.y = u.r0.y + U.sy * 0.45;
    head.rotation.x = u.r0.x + U.sp * 0.5 - ch * 0.45 - swing * 0.6;   // the charge and the hook: crown down, antlers at you (-x = nose down)
  }
  // the jaw hangs and works slowly; wide on the charge
  setRx(P.jaw, -(Math.max(0, Math.sin(t * 0.5 + id)) ** 4 * 0.25 + ch * 0.3));
  // the moss and bones keep hanging straight down however the head tilts and turns, swaying a little
  if (near || e.walkPose !== undefined) {
    const hang = m.hang || (m.hang = Object.keys(P).filter(n => /^(moss|beard)[RL]/.test(n)).map(n => P[n]));
    m.root.updateMatrixWorld(true);
    for (const o of hang) {
      o.parent.getWorldQuaternion(HQ).invert();
      HE.set(Math.sin(t * 1.9 + o.userData.ph) * 0.12 + A * 0.25, 0, Math.sin(t * 1.3 + o.userData.ph * 2) * 0.08);
      o.quaternion.copy(HQ).multiply(HQ2.setFromEuler(HE));
    }
  }
  void dead;
}

export default S;
