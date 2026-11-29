// People: hearthfolk (profession outfits), the wayfarer, the sworn, the bellward, the raider bands, the empire
// casters, the hagglers of the Ember Realm. Our own faces: brows, a soft nose, eyes with a glint.
import { part, pivot, P, Pa, biped, eyes, edge, tone, band, hex, mix, shade, feet, all, faceLit } from '../kit.js';

const S = {};
const def = (id, o) => (S[id] = Object.assign({ id }, o));
const T = [0, 0, 0, 0];

// hair on a head net: top, back, a fringe and sideburns; style 0 short, 1 long, 2 bald crown, 3 tied
function hair(net, c, style = 0) {
  if (!c) return;
  c = hex(c);
  const dk = shade(c, 0.8);
  if (style !== 2) net.rect('py', 0, 0, net.W, net.D, (x, y) => ((x + y) % 3 ? c : dk));
  else net.rect('py', 0, 0, net.W, 2, c);
  net.rect('pz', 0, 0, net.W, style === 1 ? net.H - 1 : 4, (x, y) => (x % 2 ? c : dk));
  for (const f of ['px', 'nx']) net.rect(f, 0, 0, net.f[f].w, style === 1 ? 6 : 3, (x, y) => ((x + y) % 2 ? c : dk));
  net.rect('nz', 0, 0, net.W, 1, c);
  if (style === 3) net.rect('pz', 3, 4, 2, 2, dk);
}
// a person's face on an 8x8 head (classic read: a brow line, eyes with a glint, a big nose as its own part, a mouth).
// L.grim (raider bands): a heavy unibrow, a frown, hollow cheeks. Every face gets a lit floor (faceLit) so it is never
// a black box with two eyes at night; the grim keep theirs low (L.faceLit).
function personFace(L) {
  return net => {
    hair(net, L.hair, L.hairStyle);
    const skin = hex(L.skin), dk = shade(skin, 0.6), browC = hex(L.brow || shade(hex(L.hair || '#3a2a1a'), 0.7));
    if (L.grim) {
      net.rect('nz', 1, 2, 6, 1, browC); net.fp('nz', 3, 3, browC); net.fp('nz', 4, 3, browC);   // one heavy brow, knotted over the nose
      eyes(net, 'nz', { y: 3, w: 2, h: 1, sep: 2, white: L.eyeWhite || '#d8d0c8', iris: L.eye || '#1a1a1a', pupil: null, glow: L.glowEye });
      net.fp('nz', 1, 4, dk); net.fp('nz', 6, 4, dk);   // hollow cheeks
      net.crect('nz', 0, 6, 2, 1, dk); net.mirror('nz', 1.5, 7, 1, 1, dk);   // a frown: the corners hang lower than the middle
    } else {
      net.rect('nz', 1, 2, 6, 1, mix(skin, browC, 0.55));   // the soft brow line of the classic villager
      eyes(net, 'nz', { y: 3, w: 2, h: 1, sep: 2, white: '#f4f0ea', iris: L.eye || '#3a5a2a', pupil: null, glow: L.glowEye });
      net.mirror('nz', 3, 5, 1, 1, mix(skin, hex('#e07a6a'), 0.25));
      net.crect('nz', 0, 6, 2, 1, dk);
    }
    if (L.beard) { net.rect('nz', 1, 5, 6, 3, hex(L.beard)); net.crect('nz', 0, 6, 2, 1, shade(hex(L.beard), 0.6)); for (const f of ['px', 'nx']) net.rect(f, f === 'px' ? net.f[f].w - 3 : 0, 4, 3, 4, hex(L.beard)); }
    if (L.specs) { net.mirror('nz', 2, 3, 3, 1, hex('#3a2a1a')); }
    if (L.patch) net.rect('nz', 1, 2, 3, 2, hex('#1a1414'));
    if (L.scar) net.rect('nz', 5, 2, 1, 3, mix(skin, hex('#e8d8c8'), 0.6));
    faceLit(net, L.faceLit ?? 0.22);
  };
}
// the big nose: h tall, d deep, hanging from between the eyes to the mouth (classic 2x4x2; the raiders' longer)
const nose = (skin, h = 4, d = 2, lit = 0.22) => part('nose', 'head', [0, 3, -4], [2, h, d], [0, -0.5, -d / 2], P({ c: skin, kind: 'skin' }, net => { net.crect('nz', 0, h - 1, 2, 1, shade(hex(skin), 0.85)); faceLit(net, lit); }));

// ---------- hearthfolk: one body, sixteen outfits ----------
const SKIN = ['#f0c8a8', '#d8a07a', '#b07850', '#8a5a3a', '#5e3e2a', '#e8b890'];
const HAIR = ['#2a1a10', '#5a3a1a', '#a87a3a', '#d8c090', '#8a8a8a', '#a8461a'];
export const OUTFIT = {
  '':            { robe: '#7a5a3a', trim: '#5a4030' },
  simple:        { robe: '#3a7a2a', trim: '#2a5a1a' },
  farmer:        { robe: '#8a6a3a', trim: '#6a4a2a', hat: 'brim', hatC: '#d8c060', band: '#b03a2a' },
  fisherman:     { robe: '#3a5a7a', trim: '#2a405a', hat: 'bucket', hatC: '#2a4a6a', apron: '#c8b890' },
  shepherd:      { robe: '#a03a4a', trim: '#7a2a3a', hat: 'cap', hatC: '#e8e0d0', knit: true },
  fletcher:      { robe: '#5a7a3a', trim: '#3a5a2a', hat: 'cap', hatC: '#6a8a3a', feather: '#e04a3a' },
  cartographer:  { robe: '#c8bc98', trim: '#8a7a5a', hat: 'cap', hatC: '#e8dcb8', specs: true },
  librarian:     { robe: '#6a2a2a', trim: '#d8b060', hat: 'cap', hatC: '#3a2a1a', specs: true, belt: '#3a2a1a' },
  cleric:        { robe: '#6a2a7a', trim: '#e0b850', hat: 'tall', hatC: '#c8a040' },
  armorer:       { robe: '#2a2a30', trim: '#8a8a94', hat: 'cap', hatC: '#5a5a66', apron: '#4a3a2a' },
  weaponsmith:   { robe: '#202024', trim: '#5a5a60', hat: 'cap', hatC: '#1a1a1a', patch: true, apron: '#3a2a1a' },
  toolsmith:     { robe: '#4a3a2a', trim: '#2a2018', apron: '#6a4a2a' },
  smith:         { robe: '#3a3a3a', trim: '#2a2a2a', apron: '#5a3a1a' },
  butcher:       { robe: '#d8d0c0', trim: '#a8a090', hat: 'cap', hatC: '#a02020', apron: '#f0ece4', stain: '#a02a2a' },
  leatherworker: { robe: '#6a3a1a', trim: '#4a2a10', hat: 'cap', hatC: '#8a5a2a', apron: '#8a5a2a' },
  mason:         { robe: '#7a7a80', trim: '#5a5a60', hat: 'cap', hatC: '#8a8a8a', apron: '#a8a8a0' },
};
function folkParts(L) {
  const O = OUTFIT[L.outfit] || OUTFIT[''];
  const tunic = P({ c: O.robe, kind: O.knit ? 'knit' : 'cloth' }, net => {
    // a light linen shirt at the neck, the trade's colour over it, a belt
    net.crect('nz', 0, 0, 4, 2, hex(L.shirt)); net.crect('nz', 0, 2, 2, 1, hex(L.shirt));
    band(net, 0, 1, O.trim, ['px', 'nx', 'pz']); band(net, 8, 1, O.belt || '#3a2a1a'); net.crect('nz', 0, 8, 2, 1, hex('#c8a050'));
    if (O.belt) band(net, 7, 1, O.belt);
    if (O.apron) { net.crect('nz', 0, 3, 6, net.H - 3, hex(O.apron)); net.crect('nz', 0, 3, 6, 1, shade(hex(O.apron), 0.8)); if (O.stain) { net.fp('nz', 3, 6, hex(O.stain)); net.fp('nz', 4, 7, hex(O.stain)); net.fp('nz', 2, 9, hex(O.stain)); } }
  });
  const skirt = P({ c: O.robe, kind: 'cloth' }, net => { band(net, -1, 1, O.trim); if (O.apron) net.crect('nz', 0, 0, 6, net.H - 1, hex(O.apron)); });
  const sleeve = P({ c: O.robe, kind: 'cloth' }, net => { for (const f of ['px', 'nx']) net.rect(f, 0, 0, 4, 4, hex(L.skin)); });
  const Lf = Object.assign({}, L, { specs: O.specs || L.specs, patch: O.patch });
  // shorter than the classic 32 px (Leif: "make villagers shorter and less creepy"): legs 10, body 11, head 8
  const LH = 10, BH = 11;
  const ps = biped({ bd: 6, noArms: true, lh: LH, bh: BH,
    leg: P({ c: L.pants, kind: 'cloth' }, feet('#2a1e14', 2)),
    body: tunic,
    head: P({ c: L.skin, kind: 'skin' }, personFace(Lf)) });
  const hat = (n, at, box, off, c, { paint, kind } = {}) => part(n, 'hat', at, box, off, P({ c, kind: 'cloth' }, paint), { show: L2 => (OUTFIT[L2.outfit] || {}).hat === kind });
  ps.push(
    part('robe', null, [0, LH, 0], [8.6, 7, 6.6], [0, -3.5, 0], skirt),
    part('folded', null, [0, LH + BH - 3, -3], [12, 4, 4], [0, -2, -1], sleeve, { rot: [-0.25, 0, 0] }),
    nose(L.skin, 4),
    pivot('hat', 'head', [0, 8, 0]),
    hat('brim', [0, 0, 0], [12, 1, 12], [0, 0, 0], O.hatC || '#d8c060', { kind: 'brim' }),
    hat('crown', [0, 0, 0], [8, 3, 8], [0, 1.5, 0], O.hatC || '#d8c060', { kind: 'brim', paint: net => O.band && band(net, -1, 1, O.band) }),
    hat('bucket', [0, -1, 0], [9, 3, 9], [0, 1.5, 0], O.hatC || '#2a4a6a', { kind: 'bucket', paint: net => band(net, -1, 1, shade(hex(O.hatC || '#2a4a6a'), 0.8)) }),
    hat('bucketBrim', [0, -1, 0], [10, 1, 10], [0, 0, 0], O.hatC || '#2a4a6a', { kind: 'bucket' }),
    hat('cap', [0, -2, 0], [8.6, 3, 8.6], [0, 1.5, 0], O.hatC || '#7a5a3a', { kind: 'cap', paint: net => O.knit && band(net, -1, 1, '#c8c0b0') }),
    hat('mitre', [0, -1, 0], [7, 6, 7], [0, 3, 0], O.hatC || '#c8a040', { kind: 'tall', paint: net => { net.crect('nz', 0, 0, 1, net.H, hex('#f0e0a0')); net.crect('nz', 0, 2, 3, 1, hex('#f0e0a0')); } }),
    part('feather', 'hat', [3.5, 0, 1], [1, 5, 2], [0, 2.5, 0], P({ c: O.feather || '#e04a3a', kind: 'feather' }), { show: L2 => !!(OUTFIT[L2.outfit] || {}).feather, rot: [0.4, 0, -0.2] }),
  );
  return ps;
}
const PROFS = Object.keys(OUTFIT);
def('hearthfolk', {
  variants: 12, outfits: PROFS, folk: true, scale: 0.92,
  look: (v, r, outfit) => ({ shirt: ['#e0d4bc', '#d8cfc0', '#e8dcc4'][v % 3], pants: ['#3a3a4a', '#4a3a2a', '#2e3a2e', '#3a2e2a'][v % 4], skin: SKIN[v % 6], hair: HAIR[(v * 5 + 1) % 6], hairStyle: [0, 1, 0, 3, 2, 0][Math.floor(v / 2) % 6], eye: ['#3a6a2a', '#5a3a1a', '#3a5a8a', '#2a2a2a'][v % 4], beard: v % 5 === 4 ? HAIR[(v * 5 + 1) % 6] : null, outfit }),
  parts: folkParts,
});
def('wayfarer', {   // the wandering trader: a blue hooded cloak, a pack
  variants: 6, scale: 0.92,
  look: v => ({ shirt: '#e0d4bc', pants: '#2a2a3a', skin: SKIN[(v + 2) % 6], hair: HAIR[v % 6], eye: '#3a6a2a', outfit: '' }),
  parts(L) {
    const cloak = P({ c: '#2a4a8a', kind: 'cloth' }, net => { band(net, 0, 1, '#d8c060'); net.crect('nz', 0, 0, 2, net.H, hex('#d8c060')); });
    const ps = folkParts(L).filter(p => !['hat', 'brim', 'crown', 'bucket', 'bucketBrim', 'cap', 'mitre', 'feather'].includes(p.n));
    for (const p of ps) if (p.n === 'body' || p.n === 'robe' || p.n === 'folded') p.paint = cloak;
    ps.push(part('hood', 'head', [0, 0, 0.5], [9, 9, 9], [0, 4.5, 0], P({ c: '#2a4a8a', kind: 'cloth' }, net => { net.rect('nz', 1, 1, 7, 8, T); band(net, -1, 1, '#d8c060'); })),
      part('pack', null, [0, 16, 3], [7, 8, 3], [0, 0, 1.5], P({ c: '#7a5228', kind: 'hide' }, net => band(net, 2, 1, '#4a2e14'))));
    return ps;
  },
});
def('sworn', {   // a follower: tabard over mail, a gold band, a blade
  variants: 6,
  look: v => ({ skin: SKIN[v % 6], hair: HAIR[(v + 3) % 6], eye: '#3a5a8a', beard: v % 3 === 1 ? HAIR[(v + 3) % 6] : null }),
  parts(L) {
    const mail = P({ c: '#8a8a94', kind: 'metal' });
    const ps = biped({ leg: P({ c: '#3a3028', kind: 'cloth' }, feet('#2a1e14', 3)), arm: P({ c: '#4a5a6a', kind: 'cloth' }, net => band(net, -2, 2, L.skin)),
      body: P({ c: '#8a8a94', kind: 'metal' }, net => { net.crect('nz', 0, 0, 6, 10, hex('#8a2a2a')); net.crect('nz', 0, 2, 2, 4, hex('#d8c060')); net.crect('pz', 0, 0, 6, 10, hex('#8a2a2a')); band(net, 9, 1, '#4a2e14'); }),
      head: P({ c: L.skin, kind: 'skin' }, all(personFace(L), net => band(net, 1, 1, '#d8c060'))) });
    ps.push(nose(L.skin, 3), part('blade', 'armL', [0, -8, -1], [1, 1.5, 12], [0, 0, -5], P({ c: '#c8ccd4', kind: 'metal' })), part('hilt', 'blade', [0, 0, 0], [3, 1, 1], [0, 0, 0], P({ c: '#d8c060', kind: 'metal' })));
    void mail;
    return ps;
  },
});
def('bellward', {   // the settlement's guardian: plated stone and iron, vines, a long face
  variants: 2, scale: 1.2, heavyArms: true,
  look: v => [{ c: '#c8c4b8', vine: '#4a7a2a', flower: '#d84a3a' }, { c: '#b8b4ac', vine: '#3a6a2a', flower: '#e8c040' }][v],
  parts(L) {
    const plate = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'metal', patches: { c: '#a8a49a', n: 3, size: 2 } }, x), net => net.each((f, u, v, F, x, y) => ((x * 13 + y * 7) % 23 === 0) ? hex(L.vine) : null));
    const ps = biped({ lw: 6, lh: 11, bw: 18, bh: 12, bd: 8, aw: 4, ah: 30, ad: 6, hw: 8, hh: 10, hd: 8, leg: plate({}), arm: plate({}, null),
      body: plate({}, net => { net.crect('nz', 3, 2, 3, 8, hex(L.vine)); net.fp('nz', 10, 4, hex(L.flower)); }),
      head: plate({ patches: null }, net => { eyes(net, 'nz', { y: 3, w: 2, h: 1, sep: 2, style: 'glow', iris: '#c83020' }); net.crect('nz', 0, 1, 6, 1, shade(hex(L.c), 0.7)); }) });
    for (const p of ps) if (p.role === 'arm') { p.at[0] = Math.sign(p.at[0]) * 11; p.at[1] = 21; p.off = [0, -13, 0]; }
    ps.push(part('nose', 'head', [0, 4, -4], [2, 5, 2], [0, -1, -1], plate({ patches: null })), part('waist', null, [0, 11, 0], [10, 4, 6], [0, 1, 0], plate({})));
    return ps;
  },
});

// ---------- the player: a medieval adventurer (our own skin; drawn in the inventory preview, in the first-person
// arm (src/mobs/art/index.js playerArm) and, one day, in third person). Forest-green tunic with leather shoulders
// and a belted waist, a satchel strap, bracers, brown trousers, boots; a warm face with a brow line and a nose shade.
const PLAYER_LOOKS = [
  { skin: '#e2b48c', hair: '#4a2e1a', eye: '#3a5a8a', tunic: '#3f6b35', trim: '#2c4a26', leather: '#6b4423', belt: '#4a2e14', pants: '#5a4634', boot: '#3a2616', shirt: '#e8dcc4' },
  { skin: '#c98e66', hair: '#2a1a10', eye: '#3a2a1a', tunic: '#7a3a2a', trim: '#5a2a1e', leather: '#5a3a1e', belt: '#3a2210', pants: '#3a3a4a', boot: '#2a1c12', shirt: '#e0d4bc' },
  { skin: '#f0cfae', hair: '#a87a3a', eye: '#4a7a3a', tunic: '#34568a', trim: '#24406a', leather: '#6b4423', belt: '#4a2e14', pants: '#4a3a2a', boot: '#3a2616', shirt: '#ece4d0' },
];
def('player', {
  variants: PLAYER_LOOKS.length, player: true,
  look: v => Object.assign({ hairStyle: 0, faceLit: 0.22 }, PLAYER_LOOKS[v]),
  parts(L) {
    const skin = hex(L.skin), leather = hex(L.leather), tunic = hex(L.tunic), dk = shade(tunic, 0.8);
    const body = P({ c: L.tunic, kind: 'cloth' }, net => {
      band(net, 0, 2, L.leather);                                   // leather shoulders
      net.crect('nz', 0, 0, 4, 2, hex(L.shirt)); net.crect('nz', 0, 2, 2, 1, hex(L.shirt)); net.fp('nz', 3, 3, dk); net.fp('nz', 4, 3, dk);   // the open collar, laces
      for (let k = 0; k < 8; k++) net.fp('nz', 7 - k, k + 1, shade(leather, 0.9));   // the satchel strap
      net.rect('pz', 0, 1, net.W, 7, (x, y) => (x === 1 + y ? shade(leather, 0.9) : null));
      band(net, 8, 1, L.belt); net.crect('nz', 0, 8, 2, 1, hex('#c8a050')); band(net, 9, 1, L.trim);   // belt, buckle, hem
      net.rect('px', 0, 9, 4, 3, leather); net.fp('px', 1, 10, shade(leather, 1.15));                   // the satchel on the hip
    });
    const arm = P({ c: L.tunic, kind: 'cloth' }, net => {
      band(net, 6, 1, L.leather); band(net, 7, 1, shade(leather, 0.85));   // the bracer cuff
      band(net, 8, 4, L.skin);
      for (const f of ['nz', 'pz', 'px', 'nx']) { net.rect(f, 0, 11, net.f[f].w, 1, shade(skin, 0.86)); }   // the fingers' fold
      net.rect('nz', 0, 9, 4, 1, (x) => (x % 2 ? shade(skin, 1.08) : shade(skin, 0.94)));                 // knuckles on the back of the hand
      net.rect('nx', 0, 8, 1, 2, shade(skin, 1.06));                                                     // the thumb
    });
    const leg = P({ c: L.pants, kind: 'cloth' }, net => { feet(L.boot, 3)(net); band(net, 9, 1, shade(hex(L.boot), 1.25)); band(net, 11, 1, shade(hex(L.boot), 0.7)); });
    const head = P({ c: L.skin, kind: 'skin' }, all(personFace(L), net => { net.crect('nz', 0, 4, 2, 2, shade(skin, 0.88)); net.crect('nz', 0, 5, 2, 1, shade(skin, 0.8)); }));   // a soft nose, not a box
    return biped({ leg, body, head, arm });
  },
});

// ---------- raider bands: grey skin, leather, a long nose and heavy brows ----------
const GREY = '#7a8a8a';
function raider(id, o) {
  def(id, {
    variants: 3,
    look: v => Object.assign({ skin: [GREY, '#6a7a7a', '#8a9494'][v], hair: ['#1a1a1a', '#2a2420', '#3a3a3a'][v], eye: o.eye || '#2a2a2a', brow: '#141414', glowEye: o.glowEye, scar: v === 1, grim: true, faceLit: 0.1 }, o),
    parts(L) {
      const coat = P({ c: L.shirt, kind: o.mail ? 'metal' : 'hide' }, net => { band(net, 8, 1, '#2a1e14'); net.crect('nz', 0, 8, 2, 1, hex('#a89060')); if (L.sash) { for (let k = 0; k < 8; k++) net.fp('nz', k, k + 1, hex(L.sash)); } });
      const ps = biped({ noArms: o.folded, leg: P({ c: L.pants, kind: 'cloth' }, feet('#1a1410', 3)), arm: P({ c: L.armc || L.shirt, kind: 'hide' }, net => band(net, -2, 2, L.skin)), body: coat,
        head: P({ c: L.skin, kind: 'skin' }, personFace(Object.assign({}, L, { hair: L.hood ? null : L.hair }))) });
      ps.push(nose(L.skin, 5, 3, 0.1));   // the long raider nose
      if (o.robe) ps.push(part('robe', null, [0, 12, 0], [8.6, 10, 4.6], [0, -4, 0], P({ c: L.shirt, kind: 'cloth' }, net => { band(net, -1, 1, L.trim || '#d8c070'); net.crect('nz', 0, 0, 2, net.H, hex(L.trim || '#d8c070')); })));
      if (o.folded) ps.push(part('folded', null, [0, 20, -2.5], [12, 4, 4], [0, -2, -1], P({ c: L.armc || L.shirt, kind: 'cloth' }, net => { for (const f of ['px', 'nx']) net.rect(f, 0, 0, 4, 4, hex(L.skin)); }), { rot: [-0.2, 0, 0] }));
      if (L.hood) ps.push(part('hood', 'head', [0, 0, 0.5], [9, 9, 9], [0, 4.5, 0], P({ c: L.hood, kind: 'cloth' }, net => { net.rect('nz', 1, 2, 7, 7, T); })));
      if (o.held) ps.push(part('held', 'armL', [0, -8, -1], [1.5, 1.5, 12], [0, 0, -4], P({ c: '#5a3a22', kind: 'bark' })), part('axe', 'held', [0, 0, -9], [1, 5, 3], [0, -1, 0], P({ c: o.held, kind: 'metal' })));
      if (o.crossbow) ps.push(
        part('stock', 'armL', [0, -8, -1], [1.5, 1.5, 9], [0, 0, -3], P({ c: '#5a3a22', kind: 'bark' })),
        part('limbs', 'stock', [0, 0, -7], [9, 1, 1.5], [0, 0, 0], P({ c: '#3a2a1a', kind: 'bark' }, net => band(net, 0, 1, '#d8d0c0'))),
        part('bolt', 'stock', [0, 1, -3], [1, 1, 8], [0, 0, 0], P({ c: '#b8b0a0', kind: 'smooth' }), { hidden: true }));
      if (o.banner) ps.push(
        part('pole', null, [0, 14, 3], [1, 26, 1], [0, 13, 0], P({ c: '#5a4030', kind: 'bark' })),
        part('flag', 'pole', [0, 26, 0.5], [10, 14, 1], [0, -7, 0], P({ c: '#d8d0c0', kind: 'cloth' }, net => { for (const f of ['nz', 'pz']) { net.crect(f, 0, 3, 4, 6, hex('#8a1a1a')); net.crect(f, 0, 5, 8, 2, hex('#2a2a30')); band(net, -1, 1, '#2a2a30', [f]); } }), { role: 'flag' }));
      if (o.crest) ps.push(part('crest', 'head', [0, 8, 0], [9, 3, 9], [0, 1, 0], P({ c: '#3a3440', kind: 'metal' }, net => band(net, 0, 1, '#9a9aa0'))), part('plume', 'head', [0, 11, 0.5], [2, 6, 7], [0, 3, 0], P({ c: '#8a1a1a', kind: 'shag' })));
      return ps;
    },
    post(m) { if (m.parts.bolt) m.bolt = m.parts.bolt; },
  });
}
raider('reaver', { shirt: '#5a4a3a', pants: '#3a3a44', armc: '#5a4a3a', hood: '#4a3a2a', crossbow: true });
raider('reaver_captain', { shirt: '#5a4a3a', pants: '#3a3a44', armc: '#5a4a3a', crossbow: true, banner: true, sash: '#8a1a1a' });
raider('cleaver', { shirt: '#2a2a30', pants: '#1a1a20', armc: '#2a2a30', held: '#8a8a90' });
raider('hexwright', { shirt: '#2a2a3a', pants: '#2a2a3a', armc: '#d8c070', robe: true, folded: true, trim: '#d8c070' });
raider('warlord', { shirt: '#1e1a22', pants: '#141018', armc: '#2a2430', held: '#9a9aa0', crest: true, eye: '#d02020', glowEye: true, mail: true });
raider('gloom_magus', { skin: '#5a6060', shirt: '#14101c', pants: '#14101c', armc: '#5a2a8a', robe: true, folded: true, hood: '#0e0a14', eye: '#b060ff', glowEye: true, trim: '#5a2a8a' });
raider('mirror_magus', { skin: '#5a6070', shirt: '#1a2a5a', pants: '#1a2a5a', armc: '#2a3a7a', robe: true, eye: '#a0c0ff', glowEye: true, trim: '#c8d8ff', held: '#c8d8ff' });
// a mirror image: the magus's look, lit through
def('mirror_image', Object.assign({}, S.mirror_magus, { id: 'mirror_image', post(m) { for (const k in m.mats) { m.mats[k].emissiveMap = null; m.mats[k].emissive.setHex(0x34488a); } } }));

// the bog crone: a swamp brewer in a stacked, bent hat, a warty nose, a bottle in her folded hands
def('bog_crone', {
  variants: 2,
  look: v => [{ skin: '#8a9a6a', robe: '#3a2a4a', trim: '#6a4a2a', hat: '#1a1a24', band: '#4a7a3a', eye: '#40ff60', hair: '#3a3a30' }, { skin: '#9a8a6a', robe: '#2a3a2a', trim: '#5a3a2a', hat: '#1a1a20', band: '#7a3a6a', eye: '#c060ff', hair: '#5a5a50' }][v],
  parts(L) {
    const robe = P({ c: L.robe, kind: 'cloth' }, net => { band(net, -1, 1, L.trim); band(net, 7, 1, L.trim); net.crect('nz', 0, 0, 2, net.H, shade(hex(L.robe), 0.75)); });
    const ps = biped({ noArms: true, bd: 5, leg: P({ c: L.robe, kind: 'cloth' }, feet('#1a1410', 2)), body: robe,
      head: P({ c: L.skin, kind: 'skin' }, all(personFace(Object.assign({}, L, { hairStyle: 1, grim: true, faceLit: 0.12, eyeWhite: '#c8c8a8', glowEye: true })), net => { net.fp('nz', 2, 6, shade(hex(L.skin), 0.7)); })) });
    ps.push(
      part('robe', null, [0, 12, 0], [8.6, 10, 5.6], [0, -4, 0], robe),
      part('folded', null, [0, 20, -2.5], [12, 4, 4], [0, -2, -1], P({ c: L.robe, kind: 'cloth' }, net => { for (const f of ['px', 'nx']) net.rect(f, 0, 0, 4, 4, hex(L.skin)); }), { rot: [-0.2, 0, 0] }),
      part('bottle', 'folded', [0, -1, -3.5], [2, 4, 2], [0, 1, 0], P({ c: '#60a060', kind: 'gel', alpha: 230, glow: true, glowK: 0.35 }, net => { net.rect('py', 0, 0, 2, 2, hex('#8a6a3a')); })),
      part('nose', 'head', [0, 3, -4], [2, 4, 2], [0, -0.5, -1], P({ c: L.skin, kind: 'skin' }, net => net.fp('nz', 1, 2, hex('#5a7a3a')))),
      pivot('hat', 'head', [0, 8, 0]),
      part('brim', 'hat', [0, 0, 0], [12, 1, 12], [0, 0, 0], P({ c: L.hat, kind: 'cloth' })),
      part('cone1', 'hat', [0, 1, 0], [8, 3, 8], [0, 1.5, 0], P({ c: L.hat, kind: 'cloth' }, net => band(net, -1, 1, L.band)), { rot: [0.08, 0, 0] }),
      part('cone2', 'cone1', [0, 3, 0.5], [5, 3, 5], [0, 1.5, 0], P({ c: L.hat, kind: 'cloth' }), { rot: [0.25, 0, 0] }),
      part('cone3', 'cone2', [0, 3, 0.5], [2, 3, 2], [0, 1.5, 0], P({ c: L.hat, kind: 'cloth' }), { rot: [0.35, 0, 0] }));
    return ps;
  },
});

// small winged sprites: the rift wisp (hostile) and the gleaner (helper)
function sprite(id, o) {
  def(id, {
    variants: 1, scale: o.scale, fly: true, wingBuzz: true,
    look: () => o,
    parts(L) {
      const glowP = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'smooth', glow: true, glowK: 0.6 }, x));
      return [
        part('body', null, [0, 6, 0], [4, 6, 3], [0, 3, 0], glowP({}), { role: 'body' }),
        part('head', null, [0, 12, 0], [6, 6, 6], [0, 3, 0], glowP({}, net => { eyes(net, 'nz', { y: 2, w: 1, h: 2, sep: 2, style: 'dot', pupil: L.eye }); }), { role: 'head' }),
        part('armR', null, [-3, 11, 0], [2, 5, 2], [0, -2, 0], glowP({}), { role: 'arm', ph: Math.PI }),
        part('armL', null, [3, 11, 0], [2, 5, 2], [0, -2, 0], glowP({}), { role: 'arm', ph: 0 }),
        part('tail', null, [0, 6, 0], [2, 4, 2], [0, -2, 0], glowP({}), { role: 'tail' }),
        part('wingR', null, [-1, 10, 1.5], [8, 6, 1], [-4, 1, 0], P({ c: L.wing, kind: 'gel', alpha: 160 }), { role: 'wing', mat: 'glass', side: -1 }),
        part('wingL', null, [1, 10, 1.5], [8, 6, 1], [4, 1, 0], P({ c: L.wing, kind: 'gel', alpha: 160 }), { role: 'wing', mat: 'glass', side: 1 }),
        ...(o.blade ? [part('blade', 'armL', [0, -4, -1], [1, 1, 6], [0, 0, -3], P({ c: '#c8d0e0', kind: 'metal' }))] : []),
      ];
    },
  });
}
sprite('rift_wisp', { c: '#b8c8e8', wing: '#d8e0f8', eye: '#1a2040', blade: true, scale: 0.8 });
sprite('gleaner', { c: '#80c8f8', wing: '#d8f0ff', eye: '#203050', scale: 0.7 });

// ---------- the Ember Realm's boar-folk ----------
function haggler(id, o) {
  def(id, {
    variants: o.looks.length,
    look: v => o.looks[v],
    parts(L) {
      const skin = (x, $a) => Pa($a, Object.assign({ c: L.skin, kind: o.rot ? 'rot' : 'skin', patches: L.rot ? { c: L.rot, n: 3, size: 1.5 } : null }, x));
      const ps = biped({ leg: P({ c: L.pants, kind: 'hide' }, feet('#2a1a10', 2)), arm: skin({}),
        body: P({ c: L.shirt, kind: o.armor ? 'metal' : 'hide' }, net => { band(net, 9, 1, L.trim); if (L.trim) net.crect('nz', 0, 2, 2, 2, hex(L.trim)); }),
        head: skin({}, net => { const dk = shade(hex(L.skin), 0.5); if (o.armor || o.rot) { net.rect('nz', 1, 2, 8, 1, dk); net.mirror('nz', 1, 3, 1, 1, dk); } eyes(net, 'nz', { y: 3, w: 2, h: 1, sep: 4, white: L.eyeWhite || '#f0e8d8', iris: L.eye, glow: !!o.glowEye }); if (o.armor || o.rot) { net.crect('nz', 0, 6, 4, 1, dk); net.mirror('nz', 2.5, 7, 1, 1, dk); } else net.crect('nz', 0, 7, 6, 1, shade(hex(L.skin), 0.6)); }) }).map(p => p.n === 'head' ? Object.assign(p, { box: [10, 8, 8] }) : p);
      ps.push(
        part('snout', 'head', [0, 3, -4], [4, 3, 1.5], [0, 0, -0.75], skin({}, net => net.mirror('nz', 0.5, 1, 1, 1, hex('#3a1a10')))),
        part('tuskR', 'head', [-2.5, 1, -4], [1, 2, 1], [0, 1, -0.5], P({ c: '#f0e0c0', kind: 'bone' })),
        part('tuskL', 'head', [2.5, 1, -4], [1, 2, 1], [0, 1, -0.5], P({ c: '#f0e0c0', kind: 'bone' })),
        part('earR', 'head', [-5, 7, 0], [1, 5, 4], [0, -2.5, 0], skin({}), { role: 'ear', rot: [0, 0, 0.5], side: -1 }),
        part('earL', 'head', [5, 7, 0], [1, 5, 4], [0, -2.5, 0], skin({}), { role: 'ear', rot: [0, 0, -0.5], side: 1 }));
      if (L.cap) ps.push(part('cap', 'head', [0, 6, 0], [10.4, 2.5, 8.4], [0, 0.5, 0], P({ c: L.cap, kind: 'metal', glow: { faces: ['nz'] }, glowK: 0.25 })));
      if (o.axe) ps.push(part('haft', 'armR', [0, -8, -1], [1, 12, 1], [0, -2, 0], P({ c: '#7a5a2a', kind: 'bark' })), part('axe', 'haft', [0, -7, -1.5], [1, 4, 4], [0, 0, 0], P({ c: '#f0c040', kind: 'metal', glow: true, glowK: 0.3 })));
      return ps;
    },
  });
}
haggler('ember_haggler', { looks: [
  { skin: '#d89a7a', shirt: '#7a3a1a', pants: '#4a2a10', trim: '#d8a838', eye: '#3a1a08', cap: '#c8a030' },
  { skin: '#c88a6a', shirt: '#5a2a14', pants: '#3a1e0a', trim: '#e8b840', eye: '#3a1a08' },
  { skin: '#e0a888', shirt: '#8a4a2a', pants: '#4a2a10', trim: '#d8a838', eye: '#3a1a08', cap: '#c8a030' },
] });
haggler('cinder_thane', { armor: true, axe: true, glowEye: true, looks: [{ skin: '#c8846a', shirt: '#3a2a28', pants: '#2a1608', trim: '#d8a838', eye: '#ffd040', cap: '#d8a838' }] });
haggler('greyed_haggler', { rot: true, looks: [{ skin: '#a8908a', rot: '#7a9a6a', shirt: '#5a4a44', pants: '#3a3030', trim: '#8a7a5a', eye: '#e8e0c8', eyeWhite: '#4a3a34', cap: '#8a7a5a' }] });

export default S;
