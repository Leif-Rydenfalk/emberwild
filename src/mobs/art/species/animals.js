// Animal looks: farm, wild, water. Our own designs on classic box anatomy (real names in the displays).
// Every species: { id, variants, look(v, r) -> L, parts(L) -> part list, anim flags }. Variants change paint only.
import { part, pivot, P, Pa, legs4, eyes, sideEyes, nostrils, edge, tone, band, hex, mix, shade, feet, face, all, pick } from '../kit.js';

const S = {};
const def = (id, o) => (S[id] = Object.assign({ id }, o));

// ---------- horses, donkeys, mules ----------
const HORSE_COATS = [
  { n: 'bay', c: '#8a4f2a', mane: '#241610', legs: '#2a1a12' }, { n: 'chestnut', c: '#a2582c', mane: '#6a3216' },
  { n: 'black', c: '#2c2624', mane: '#141010' }, { n: 'grey', c: '#a4a4a0', mane: '#4a4a4c', dapple: true },
  { n: 'white', c: '#e6e2da', mane: '#c8c0b2' }, { n: 'buckskin', c: '#c9a466', mane: '#261a12', legs: '#2a1c14' },
  { n: 'palomino', c: '#d6ac5c', mane: '#f2ead6' }, { n: 'dun', c: '#b39566', mane: '#3a2a1a', dorsal: '#4a3622' },
];
const MARKS = ['none', 'socks', 'blaze', 'pinto', 'spots'];
function horseFrame(L, o) {
  const leg = o.leg, bw = o.bw, bl = o.bl, bh = o.bh, by = leg + bh / 2 - 1;
  const coat = (x = {}) => P(Object.assign({ c: L.c, kind: 'fur', belly: L.belly, dapple: L.dapple, back: L.dorsal, backAt: 0.08 }, x));
  const legPaint = P({ c: L.legs || L.c, kind: 'fur', socks: L.marks === 'socks' || L.marks === 'pinto' ? { c: '#ece6da', frac: 0.45 } : null }, feet(o.hoof || '#3a2e28', 2));
  const pinto = L.marks === 'pinto' ? { c: '#ece6da', n: 5, size: 4 } : null, spots = L.marks === 'spots' ? { c: '#f0ebe0', n: 16, size: 1.2 } : null;
  return [
    ...legs4({ lw: o.lw, lh: leg + 1, bw, bl, ix: 0.5, iz: 1.5, paint: legPaint }),
    part('body', null, [0, by, 0], [bw, bh, bl], [0, 0, 0], coat({ patches: pinto, spots, cross: L.cross }), { role: 'body' }),
    part('neck', null, [0, by + bh / 2 - 2, -bl / 2 + 2], [o.nw, o.nh, o.nd], [0, o.nh / 2, 0], coat({ patches: pinto ? { c: '#ece6da', n: 2, size: 3 } : null }), { rot: [-o.nr, 0, 0], role: 'neck' }),
    part('mane', 'neck', [0, 0, o.nd / 2 - 0.5], [2, o.nh + 1, 2], [0, o.nh / 2, 0.5], P({ c: L.mane, kind: 'shag' }), {}),
    part('head', 'neck', [0, o.nh - 1, -0.5], [o.hw, o.hh, o.hd], [0, 0, -o.hd / 2 + 1.5], coat({}, ), { rot: [o.nr - 0.4, 0, 0], role: 'head' }),
    part('muzzle', 'head', [0, -0.5, -o.hd + 1.5], [o.hw - 1, o.hh - 1, 3], [0, 0, -1.5], P({ c: o.muzzle ? o.muzzle : mix(hex(L.c), [40, 30, 26, 255], 0.35).map(Math.round), kind: 'smooth' }, net => { nostrils(net, 'nz', '#1a1210', 1, 1); net.crect('nz', 0, net.H - 1, 2, 1, hex('#3a2a24')); }), {}),
    part('earR', 'head', [-1.5, o.hh / 2, 1], [o.ew, o.eh, 1], [0, o.eh / 2, 0], P({ c: L.c, kind: 'fur', tip: o.earTip ? { c: o.earTip, frac: 0.3 } : null }), { role: 'ear', rot: [0.15, 0, -0.12], side: -1 }),
    part('earL', 'head', [1.5, o.hh / 2, 1], [o.ew, o.eh, 1], [0, o.eh / 2, 0], P({ c: L.c, kind: 'fur', tip: o.earTip ? { c: o.earTip, frac: 0.3 } : null }), { role: 'ear', rot: [0.15, 0, 0.12], side: 1 }),
    part('forelock', 'head', [0, o.hh / 2, 0.5], [3, 1, 3], [0, 0, -1], P({ c: L.mane, kind: 'shag' })),
    part('tail', null, [0, by + bh / 2 - 1.5, bl / 2], [o.tw, o.th, o.tw], [0, -o.th / 2, 0.5], P({ c: L.mane, kind: 'shag', tip: o.tuft ? null : null, socks: o.tuft ? { c: shade(hex(L.mane), 0.7), frac: 0.3 } : null }), { rot: [-0.38, 0, 0], role: 'tail' }),
    part('saddle', null, [0, by + bh / 2, -1], [bw + 0.4, 2, 8], [0, 0.6, 0], P({ c: '#5a321a', kind: 'hide', belly: '#3a2010' }, net => { band(net, 0, 1, '#7a4a26'); net.crect('py', 0, 3, 2, 2, hex('#d8b048'), true); }), { hidden: true }),
    part('packs', null, [0, by + 1, 3], [bw + 7, 7, 7], [0, 0, 0], P({ c: '#7a5228', kind: 'cloth', back: '#5a3a1a' }, net => { band(net, 2, 1, '#4a2e14'); net.mirror('px', 0, 2, 1, 1, hex('#c8a040')); }), { hidden: true }),
  ];
}
// blaze / star on the head front and the eye on each side of the long head
const horseFace = (L, o) => (net) => {
  sideEyes(net, { v: 1, inset: 2, w: 1, h: 2, c: '#1a1210', glint: '#f0e8d8' });
  if (L.marks === 'blaze' || L.marks === 'pinto') net.crect('py', 0, 0, 1, net.D, hex('#ece6da'));
  if (L.marks === 'blaze') net.crect('nz', 0, 0, 1, net.H, hex('#ece6da'));
};
const horseLike = (id, coats, o) => def(id, {
  variants: coats.length * (o.marks ? o.marks.length : 1), grazes: true, earTwitch: true, tailSwish: true, mount: true,
  look(v) { const c = coats[v % coats.length], marks = o.marks ? o.marks[Math.floor(v / coats.length)] : 'none'; return { ...c, marks, belly: c.belly || (o.belly ? o.belly : null), cross: o.cross }; },
  parts(L) {
    const ps = horseFrame(L, o);
    const h = ps.find(p => p.n === 'head'), base = h.paint; h.paint = all(base, horseFace(L, o));
    if (o.dorsalCross) { const b = ps.find(p => p.n === 'body'), bp = b.paint; b.paint = all(bp, net => { net.crect('py', 0, 0, 1, net.D, shade(hex(L.c), 0.6)); }); }
    return ps;
  },
});
horseLike('dunrunner', HORSE_COATS, { leg: 12, bw: 10, bh: 10, bl: 22, lw: 4, nw: 4, nh: 11, nd: 6, nr: 0.72, hw: 5, hh: 5, hd: 10, ew: 1.5, eh: 3, tw: 3, th: 13, marks: MARKS });
horseLike('longear', [
  { n: 'grey', c: '#8c8072', mane: '#3a3028', belly: '#d8d0c2', dorsal: '#4a4038' }, { n: 'brown', c: '#6a5444', mane: '#2a201a', belly: '#cfc4b0', dorsal: '#3a2c22' },
  { n: 'dark', c: '#4a3e36', mane: '#1a1612', belly: '#bdb2a2' }, { n: 'pale', c: '#ab9e8c', mane: '#4a4036', belly: '#e8e2d6', dorsal: '#5a4c40' },
], { leg: 10, bw: 9, bh: 9, bl: 18, lw: 3.5, nw: 4, nh: 8, nd: 5, nr: 0.8, hw: 5, hh: 5, hd: 8, ew: 2, eh: 7, earTip: '#2a2420', tw: 1, th: 10, tuft: true, muzzle: '#d8d0c2', dorsalCross: true });
horseLike('muleling', [
  { n: 'bay', c: '#5c3a24', mane: '#1e140c', belly: '#8a6a50' }, { n: 'dark', c: '#3a2618', mane: '#140e0a', belly: '#6a5040' },
  { n: 'sorrel', c: '#7c4a2a', mane: '#3a200e', belly: '#a8805a' }, { n: 'grey', c: '#7a7068', mane: '#2a2622', belly: '#b8b0a6' },
], { leg: 12, bw: 9.5, bh: 9, bl: 19, lw: 3.5, nw: 4, nh: 9, nd: 5, nr: 0.75, hw: 5, hh: 5, hd: 9, ew: 1.5, eh: 5, tw: 2, th: 11, tuft: true, muzzle: '#b8a890' });

// ---------- farm ----------
def('lowhorn', {   // cow
  variants: 6, grazes: true, earTwitch: true, tailSwish: true,
  look: v => [
    { c: '#f0ece4', patches: { c: '#24201e', n: 6, size: 3.5 }, face: '#f0ece4', muzzle: '#e8b8b0' },   // pied black and white
    { c: '#6a4430', face: '#6a4430', muzzle: '#c8a090', blaze: true },                              // brown, white face
    { c: '#a24a28', patches: { c: '#f0e8dc', n: 4, size: 3 }, face: '#f0e8dc', muzzle: '#e8b8a8' },   // red pied
    { c: '#b8946a', face: '#b8946a', muzzle: '#4a3a30' },                                               // dun, dark nose
    { c: '#2a2624', belted: '#ece6dc', face: '#2a2624', muzzle: '#5a4a44' },                           // belted
    { c: '#a8622e', shag: true, face: '#a8622e', muzzle: '#6a3a20', fringe: '#c87a3a' },                // shaggy highland-like
  ][v],
  parts(L) {
    const kind = L.shag ? 'shag' : 'hide';
    const bodyP = P({ c: L.c, kind, patches: L.patches, belly: L.patches ? null : shade(hex(L.c), 1.08), bellyAt: 0.85 }, net => { if (L.belted) { const F = net.f.px; for (const f of ['px', 'nx']) net.rect(f, Math.floor(net.f[f].w / 2) - 2, 0, 4, net.f[f].h, hex(L.belted)); net.rect('py', 0, Math.floor(net.D / 2) - 2, net.W, 4, hex(L.belted)); net.rect('ny', 0, Math.floor(net.D / 2) - 2, net.W, 4, hex(L.belted)); } });
    return [
      ...legs4({ lw: 4, lh: 12, bw: 12, bl: 18, ix: 0.5, iz: 1, paint: P({ c: L.c, kind, patches: L.patches ? { ...L.patches, n: 1 } : null }, feet('#3a2e26', 2)) }),
      part('body', null, [0, 16.5, 0], [12, 10, 18], [0, 0, 0], bodyP, { role: 'body' }),
      part('udder', null, [0, 11.5, 5], [4, 1, 5], [0, 0, 0], P({ c: '#e8b0a8', kind: 'skin' })),
      part('head', null, [0, 19.5, -8.5], [8, 8, 6], [0, 0.5, -3], P({ c: L.face, kind, patches: L.patches ? { ...L.patches, n: 2, notFront: true } : null }, net => {
        if (L.blaze) { net.crect('nz', 0, 0, 4, net.H, hex('#f0ece4')); net.crect('py', 0, 2, 4, net.D - 2, hex('#f0ece4')); }
        eyes(net, 'nz', { y: 2, w: 2, h: 2, sep: 4, white: '#f4efe6', iris: '#2a1a12', glint: '#ffffff' });
        if (L.fringe) net.rect('nz', 0, 0, net.W, 2, hex(L.fringe));
      }), { role: 'head' }),
      part('muzzle', 'head', [0, -2, -6], [6, 4, 2], [0, 0, -1], P({ c: L.muzzle, kind: 'skin' }, net => { nostrils(net, 'nz', '#3a2420', 1, 2); })),
      part('hornR', 'head', [-3.5, 3.5, -2.5], [2, 1.5, 1.5], [-1, 0, 0], P({ c: '#e6dcc2', kind: 'bone' }), {}),
      part('hornR2', 'hornR', [-2, 0, 0], [1, 2.5, 1], [-0.5, 1, 0], P({ c: '#e6dcc2', kind: 'bone', tip: { c: '#8a8070', frac: 0.4 } })),
      part('hornL', 'head', [3.5, 3.5, -2.5], [2, 1.5, 1.5], [1, 0, 0], P({ c: '#e6dcc2', kind: 'bone' }), {}),
      part('hornL2', 'hornL', [2, 0, 0], [1, 2.5, 1], [0.5, 1, 0], P({ c: '#e6dcc2', kind: 'bone', tip: { c: '#8a8070', frac: 0.4 } })),
      part('earR', 'head', [-4, 2, -1.5], [3, 2, 1], [-1.5, 0, 0], P({ c: L.face, kind: 'fur', front: '#d8a0a0' }), { role: 'ear', rot: [0, 0, 0.25], side: -1 }),
      part('earL', 'head', [4, 2, -1.5], [3, 2, 1], [1.5, 0, 0], P({ c: L.face, kind: 'fur', front: '#d8a0a0' }), { role: 'ear', rot: [0, 0, -0.25], side: 1 }),
      part('tail', null, [0, 20.5, 9], [1, 10, 1], [0, -5, 0.5], P({ c: L.c, kind: 'fur' }), { role: 'tail', rot: [-0.12, 0, 0] }),
      part('tuft', 'tail', [0, -10, 0.5], [2, 3, 2], [0, -1, 0], P({ c: L.patches ? '#24201e' : shade(hex(L.c), 0.6), kind: 'shag' })),
    ];
  },
});
def('woolback', {   // sheep: the wool is one dyed material (src/animals.js tints root.children[0]); shearing hides it
  variants: 4, grazes: true, earTwitch: true, tintFirst: true,
  look: v => [{ face: '#e6d6be', eye: '#2a2018' }, { face: '#3a3430', eye: '#d8c890' }, { face: '#7a5a40', eye: '#1a1410' }, { face: '#e6d6be', speck: '#2a2420', eye: '#2a2018' }][v],
  parts(L) {
    const wool = P({ c: '#f2f0ec', kind: 'wool' });
    const skin = P({ c: '#dcc4ac', kind: 'skin', belly: '#c8ac94' });
    return [
      ...legs4({ lw: 3, lh: 9, bw: 10, bl: 14, ix: 1, iz: 1, paint: P({ c: L.face, kind: 'fur', spots: L.speck ? { c: L.speck, n: 2, size: 0.8 } : null }, feet('#2e2420', 1)) }),
      part('shorn', null, [0, 12.5, 0], [8, 7, 13], [0, 0, 0], skin, { role: 'body' }),
      part('fleece', null, [0, 13, 0.5], [11, 10, 15], [0, 0, 0], wool, { role: 'wool', mat: 'tint' }),
      part('legWoolR', null, [-3, 8.5, -5], [4, 3, 4], [0, 0, 0], wool, { role: 'wool', mat: 'tint' }),
      part('legWoolL', null, [3, 8.5, -5], [4, 3, 4], [0, 0, 0], wool, { role: 'wool', mat: 'tint' }),
      part('legWoolBR', null, [-3, 8.5, 5], [4, 3, 4], [0, 0, 0], wool, { role: 'wool', mat: 'tint' }),
      part('legWoolBL', null, [3, 8.5, 5], [4, 3, 4], [0, 0, 0], wool, { role: 'wool', mat: 'tint' }),
      part('head', null, [0, 15.5, -6.5], [6, 6, 7], [0, 0.5, -3.5], P({ c: L.face, kind: 'smooth', spots: L.speck ? { c: L.speck, n: 3, size: 0.8 } : null }, net => {
        eyes(net, 'nz', { y: 1, w: 2, h: 1, sep: 2, white: null, iris: L.eye, pupil: '#101010' });
        nostrils(net, 'nz', shade(hex(L.face), 0.55), 4, 1);
        net.crect('nz', 0, 5, 2, 1, shade(hex(L.face), 0.7));
      }), { role: 'head' }),
      part('cap', 'head', [0, 3, -2], [7, 3, 6], [0, 0.5, 0], wool, { role: 'wool', mat: 'tint' }),
      part('earR', 'head', [-3, 1.5, -2], [3, 1, 2], [-1.5, 0, 0], P({ c: L.face, kind: 'smooth', under: '#c89a90' }), { role: 'ear', rot: [0, 0, 0.45], side: -1 }),
      part('earL', 'head', [3, 1.5, -2], [3, 1, 2], [1.5, 0, 0], P({ c: L.face, kind: 'smooth', under: '#c89a90' }), { role: 'ear', rot: [0, 0, -0.45], side: 1 }),
      part('tail', null, [0, 15, 8], [3, 4, 2], [0, -1.5, 0.5], wool, { role: 'tail', mat: 'tint' }),
    ];
  },
});
def('snoutling', {   // pig
  variants: 5, grazes: true, earTwitch: true, tailWag: 0.4,
  look: v => [
    { c: '#f0a6ac', snout: '#f4b8bc' }, { c: '#f0a6ac', patches: { c: '#3a2a2c', n: 4, size: 2.6 }, snout: '#f4b8bc' },
    { c: '#c8703a', snout: '#e09a70' }, { c: '#2e2828', snout: '#f0a6ac', socks: '#f0e6e0' }, { c: '#8a6a50', snout: '#b08a74', stripes: '#5a4434' },
  ][v],
  parts(L) {
    const coat = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'skin', patches: L.patches, belly: shade(hex(L.c), 1.06), stripes: L.stripes ? { c: L.stripes, every: 4, w: 2, top: false } : null }, x));
    return [
      ...legs4({ lw: 4, lh: 6, bw: 10, bl: 15, ix: 0, iz: 1, paint: P({ c: L.c, kind: 'skin', socks: L.socks ? { c: L.socks, frac: 0.5 } : null }, feet('#5a4038', 1)) }),
      part('body', null, [0, 10.5, 0], [10, 9, 15], [0, 0, 0], coat({}), { role: 'body' }),
      part('head', null, [0, 12, -7], [8, 8, 7], [0, 0.5, -3.5], coat({ stripes: null }), { role: 'head' }),
      part('snout', 'head', [0, -1, -7], [4, 3, 2], [0, 0, -1], P({ c: L.snout, kind: 'skin' }, net => { nostrils(net, 'nz', '#7a3a40', 1, 0); })),
      part('eyesP', 'head', [0, 0, 0], null, null, null),
      part('earR', 'head', [-2.5, 4.5, -4], [3, 3, 1], [0, 1.5, 0], coat({ stripes: null, front: shade(hex(L.c), 0.85) }), { role: 'ear', rot: [-0.7, 0, 0.25], side: -1 }),
      part('earL', 'head', [2.5, 4.5, -4], [3, 3, 1], [0, 1.5, 0], coat({ stripes: null, front: shade(hex(L.c), 0.85) }), { role: 'ear', rot: [-0.7, 0, -0.25], side: 1 }),
      part('tail', null, [0, 13, 7.5], [1, 2, 2], [0, 0, 1], coat({}), { role: 'tail', rot: [0.6, 0, 0] }),
      part('saddle', null, [0, 15, 0], [10.4, 1.5, 7], [0, 0.4, 0], P({ c: '#5a321a', kind: 'hide' }, net => net.crect('py', 0, 2, 2, 2, hex('#d8b048'))), { hidden: true }),
      part('packs', null, [0, 10, 0.5], [13, 6, 6], [0, 0, 0], P({ c: '#7a5228', kind: 'cloth' }), { hidden: true }),
    ].filter(p => p.n !== 'eyesP').map(p => p.n === 'head' ? Object.assign(p, { paint: all(p.paint, net => eyes(net, 'nz', { y: 2, w: 2, h: 2, sep: 4, white: '#f6f0ec', iris: '#3a2a20', glint: '#ffffff' })) }) : p);
  },
});
def('cluckling', {   // chicken
  variants: 5, grazes: true, peck: true, flapFall: true,
  look: v => [{ c: '#f4f0e6' }, { c: '#a86a3a', spots: '#6a3a1a', breast: '#c88a50' }, { c: '#2a2a30', sheen: '#2a4a3a' }, { c: '#e0b878', breast: '#ecd0a0' }, { c: '#8a8a86', bars: '#3a3a3c' }][v],
  parts(L) {
    const feather = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'feather', spots: L.spots ? { c: L.spots, n: 10, size: 0.8 } : null, stripes: L.bars ? { c: L.bars, every: 3, dir: 'h' } : null, front: L.breast, back: L.sheen }, x));
    const leg = P({ c: '#e8a030', kind: 'skin' });
    return [
      part('legR', null, [-1.5, 5, 0.5], [1, 5, 1], [0, -2.5, 0], leg, { role: 'leg', ph: 0 }),
      part('legL', null, [1.5, 5, 0.5], [1, 5, 1], [0, -2.5, 0], leg, { role: 'leg', ph: Math.PI }),
      part('footR', 'legR', [0, -5, -0.5], [3, 1, 3], [0, 0.5, -0.5], leg),
      part('footL', 'legL', [0, -5, -0.5], [3, 1, 3], [0, 0.5, -0.5], leg),
      part('body', null, [0, 8, 0.5], [6, 6, 8], [0, 0, 0], feather({}), { role: 'body' }),
      part('wingR', null, [-3, 10.5, 0], [1, 4, 6], [-0.5, -2, 0.5], feather({ front: null }), { role: 'wing', side: -1 }),
      part('wingL', null, [3, 10.5, 0], [1, 4, 6], [0.5, -2, 0.5], feather({ front: null }), { role: 'wing', side: 1 }),
      part('tail', null, [0, 10, 4], [4, 5, 2], [0, 1.5, 1], feather({ front: null }), { role: 'tail', rot: [-0.35, 0, 0] }),
      part('head', null, [0, 10, -3], [4, 6, 3], [0, 3, -1.5], feather({ kind: 'smooth', front: null }, net => { eyes(net, 'nz', { y: 1, w: 1, h: 1, sep: 2, style: 'dot', pupil: '#101010' }); sideEyes(net, { v: 1, inset: 0, c: '#101010' }); }), { role: 'head' }),
      part('beak', 'head', [0, 3.5, -3], [2, 1.5, 2], [0, 0, -1], P({ c: '#f0a828', kind: 'smooth', under: '#c87818' })),
      part('wattle', 'head', [0, 2.5, -3], [1, 2, 1], [0, -0.5, -0.5], P({ c: '#d8302c', kind: 'skin' })),
      part('comb', 'head', [0, 6, -1.5], [1, 2, 3], [0, 1, 0], P({ c: '#e0342e', kind: 'skin' }, net => { net.fp('px', 1, 0, [0, 0, 0, 0]); net.fp('nx', 1, 0, [0, 0, 0, 0]); })),
    ];
  },
});
def('burrowkit', {   // rabbit
  variants: 6, hop: true, earTwitch: true,
  look: v => [{ c: '#8a6a4a', belly: '#d8c8b0', eye: '#2a1a10' }, { c: '#f2eee8', eye: '#c8303a' }, { c: '#2c2826', belly: '#4a4440', eye: '#e0b040' },
    { c: '#f2eee8', patches: { c: '#2a2624', n: 3, size: 2.4 }, eye: '#2a1a10' }, { c: '#d8a860', belly: '#f0dcb0', eye: '#2a1a10' }, { c: '#6a645e', spots: { c: '#d8d0c8', n: 10, size: 0.7 }, eye: '#2a1a10' }][v],
  parts(L) {
    const coat = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'fur', belly: L.belly, patches: L.patches, spots: L.spots }, x));
    return [
      part('legBR', null, [-2, 3, 2.5], [2, 3, 5], [0, -1.5, 0], coat({}), { role: 'leg', ph: 0, k: 0.7 }),
      part('legBL', null, [2, 3, 2.5], [2, 3, 5], [0, -1.5, 0], coat({}), { role: 'leg', ph: 0, k: 0.7 }),
      part('legFR', null, [-1.5, 3, -2.5], [1, 3, 1], [0, -1.5, 0], coat({}), { role: 'leg', ph: 0 }),
      part('legFL', null, [1.5, 3, -2.5], [1, 3, 1], [0, -1.5, 0], coat({}), { role: 'leg', ph: 0 }),
      part('body', null, [0, 4.5, 0.5], [5, 5, 7], [0, 0, 0], coat({}), { role: 'body', rot: [0.15, 0, 0] }),
      part('head', null, [0, 5.5, -2.5], [5, 5, 4], [0, 1.5, -2], coat({ patches: null, belly: null }, net => { eyes(net, 'nz', { y: 1, w: 1, h: 2, sep: 3, style: 'dot', pupil: L.eye, glint: '#ffffff' }); net.crect('nz', 0, 3, 1, 1, hex('#e8a0a8')); net.mirror('nz', 1, 4, 1, 1, hex(L.belly || '#f0ece6')); }), { role: 'head' }),
      part('earR', 'head', [-1.5, 4, -1], [2, 4, 1], [0, 2, 0], coat({ patches: null, belly: null }, net => net.rect('nz', 0, 1, 1, 3, hex('#e8b0b0'))), { role: 'ear', rot: [0.25, 0, -0.18], side: -1 }),
      part('earL', 'head', [1.5, 4, -1], [2, 4, 1], [0, 2, 0], coat({ patches: null, belly: null }, net => net.rect('nz', 1, 1, 1, 3, hex('#e8b0b0'))), { role: 'ear', rot: [0.25, 0, 0.18], side: 1 }),
      part('tail', null, [0, 5, 4], [2, 2, 2], [0, 0, 0.5], P({ c: '#f2f0ea', kind: 'wool' }), { role: 'tail' }),
    ];
  },
});

// ---------- pets and the wild ----------
const COLLAR = P({ c: '#f0f0f0', kind: 'smooth' }, net => net.crect('nz', 0, 0, 1, 1, hex('#d8b048')));
def('greymaw', {   // wolf
  variants: 5, tailWag: 1, earTwitch: true, collar: true,
  look: v => [{ c: '#9a9690', back: '#5e5a56', belly: '#dcd8d0' }, { c: '#e8e6e0', back: '#c8c4bc', belly: '#f6f4f0' }, { c: '#2e2c2c', back: '#1e1c1c', belly: '#4a4646' },
    { c: '#a07048', back: '#5a4030', belly: '#e0c8a8' }, { c: '#7a7470', back: '#4a4440', belly: '#b8b0a8' }][v],
  parts(L) {
    const coat = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'fur', back: L.back, belly: L.belly }, x));
    return [
      ...legs4({ lw: 2, lh: 8, bw: 6, bl: 13, ix: 0, iz: 1, paint: coat({ back: null, socks: { c: L.belly, frac: 0.3 } }) }),
      part('body', null, [0, 10, 2], [6, 6, 9], [0, 0, 0], coat({}), { role: 'body' }),
      part('ruff', null, [0, 10.5, -3.5], [8, 7, 6], [0, 0, 0], coat({ kind: 'shag' }), {}),
      part('head', null, [0, 11.5, -6.5], [6, 6, 4], [0, 0, -2], coat({ backAt: 0.3 }, net => {
        eyes(net, 'nz', { y: 2, w: 2, h: 1, sep: 2, white: null, iris: '#c8a040', pupil: '#101010' });
        net.rect('nz', 0, 1, 1, 1, hex(L.belly)); net.rect('nz', net.W - 1, 1, 1, 1, hex(L.belly));
      }), { role: 'head' }),
      part('snout', 'head', [0, -1.5, -4], [3, 3, 4], [0, 0, -2], coat({ back: null, belly: L.belly, bellyAt: 0.5 }, net => { net.crect('nz', 0, 0, 3, 1, hex('#1a1616')); net.crect('py', 0, 3, 3, 1, hex('#1a1616')); })),
      part('earR', 'head', [-2, 3, -1.5], [2, 2, 1], [0, 1, 0], coat({ front: '#3a3030' }), { role: 'ear', side: -1 }),
      part('earL', 'head', [2, 3, -1.5], [2, 2, 1], [0, 1, 0], coat({ front: '#3a3030' }), { role: 'ear', side: 1 }),
      part('collar', 'head', [0, -2.5, 0.5], [6.6, 1.5, 2.6], [0, 0, 0], COLLAR, { mat: 'collar', hidden: true }),
      part('tail', null, [0, 12, 6.5], [2, 8, 2], [0, -4, 0], coat({ socks: { c: L.back, frac: 0.3 } }), { role: 'tail', rot: [-0.65, 0, 0] }),
    ];
  },
});
def('hearthcat', {   // cat breeds
  variants: 9, tailWag: 0.5, earTwitch: true, collar: true,
  look: v => [
    { n: 'tabby', c: '#9a8468', stripes: '#4a3a2a', belly: '#d8ccb8', eye: '#8ac040' }, { n: 'ginger', c: '#d8843a', stripes: '#a85a20', belly: '#f0d8b0', eye: '#e0b030' },
    { n: 'black', c: '#24221f', eye: '#e8c040' }, { n: 'white', c: '#f2f0ea', eye: '#60a8e8' }, { n: 'tuxedo', c: '#24221f', belly: '#f2f0ea', face: true, socks: true, eye: '#8ac040' },
    { n: 'colorpoint', c: '#e8dcc4', point: '#5a4030', eye: '#5aa0f0' }, { n: 'calico', c: '#f2f0ea', patches: [{ c: '#d8843a' }, { c: '#24221f' }], eye: '#e0b030' },
    { n: 'blue', c: '#7a8088', eye: '#e0a030' }, { n: 'tortie', c: '#2e2420', spots: '#c8703a', eye: '#e0b030' },
  ][v],
  parts(L) {
    const coat = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'fur', belly: L.belly, stripes: L.stripes ? { c: L.stripes, every: 3, top: true } : null,
      patches: L.patches ? { c: L.patches[0].c, n: 3, size: 2 } : null, spots: L.patches ? { c: L.patches[1].c, n: 3, size: 1.5 } : L.spots ? { c: L.spots, n: 14, size: 0.9 } : null }, x));
    const pt = L.point;
    return [
      ...legs4({ lw: 2, lh: 6, bw: 4, bl: 13, ix: 0, iz: 1, paint: coat({ socks: L.socks ? { c: '#f2f0ea', frac: 0.4 } : pt ? { c: pt, frac: 0.6 } : null, stripes: null }) }),
      part('body', null, [0, 8, 0.5], [4, 5, 13], [0, 0, 0], coat({}), { role: 'body' }),
      part('head', null, [0, 9.5, -6], [5, 4, 5], [0, 0.5, -2.5], coat({ stripes: L.stripes ? { c: L.stripes, every: 2, dir: 'h', top: true } : null, spots: null }, net => {
        if (L.face) net.crect('nz', 0, 2, 3, 2, hex('#f2f0ea'));
        if (pt) { net.crect('nz', 0, 1, 3, 3, hex(pt)); }
        eyes(net, 'nz', { y: 1, w: 1, h: 1, sep: 1, style: 'slit', white: L.eye, pupil: '#101010' });
      }), { role: 'head' }),
      part('muzzle', 'head', [0, -1, -5], [3, 2, 1], [0, 0, -0.5], P({ c: L.face ? '#f2f0ea' : pt || shade(hex(L.c), 1.1), kind: 'smooth' }, net => net.crect('nz', 0, 0, 1, 1, hex('#d88a90')))),
      part('earR', 'head', [-1.5, 2.5, -1.5], [1, 2, 2], [0, 0.5, 0], coat({ front: '#d8a0a0', stripes: null, socks: null, ...(pt ? { c: pt } : {}) }), { role: 'ear', side: -1 }),
      part('earL', 'head', [1.5, 2.5, -1.5], [1, 2, 2], [0, 0.5, 0], coat({ front: '#d8a0a0', stripes: null, socks: null, ...(pt ? { c: pt } : {}) }), { role: 'ear', side: 1 }),
      part('collar', 'head', [0, -1.5, 0], [5.6, 1, 2.6], [0, 0, 0], COLLAR, { mat: 'collar', hidden: true }),
      part('tail', null, [0, 10, 7], [1, 1, 7], [0, 0, 3.5], coat({ ...(pt ? { c: pt } : {}) }), { role: 'tail', rot: [-0.3, 0, 0] }),
      part('tailTip', 'tail', [0, 0, 7], [1, 1, 5], [0, 0, 2.5], coat({ ...(pt ? { c: pt } : {}), socks: null }), { rot: [-0.45, 0, 0] }),
    ];
  },
});
def('duskfox', {
  variants: 3, tailWag: 0.35, earTwitch: true,
  look: v => [{ c: '#d4642a', belly: '#f2e6d8', dark: '#2a1a14' }, { c: '#ece8e0', belly: '#ffffff', dark: '#8a8078' }, { c: '#4a4644', belly: '#c8c4c0', dark: '#1a1818' }][v],
  parts(L) {
    const coat = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'fur', belly: L.belly }, x));
    return [
      ...legs4({ lw: 2, lh: 6, bw: 6, bl: 10, ix: 0, iz: 1, paint: coat({ belly: null, socks: { c: L.dark, frac: 0.6 } }) }),
      part('body', null, [0, 8.5, 1], [6, 6, 10], [0, 0, 0], coat({}), { role: 'body' }),
      part('head', null, [0, 9.5, -4], [8, 6, 6], [0, 0.5, -3], coat({ belly: L.belly, bellyAt: 0.6 }, net => {
        eyes(net, 'nz', { y: 2, w: 1, h: 1, sep: 3, style: 'dot', pupil: '#1a1010' });
        net.rect('nz', 0, 4, 2, 2, hex(L.belly)); net.rect('nz', net.W - 2, 4, 2, 2, hex(L.belly));
      }), { role: 'head' }),
      part('snout', 'head', [0, -1.5, -6], [4, 2, 3], [0, 0, -1.5], coat({ c: L.belly, belly: null }, net => net.crect('nz', 0, 0, 2, 1, hex('#1a1010')))),
      part('earR', 'head', [-2.5, 3.5, -2.5], [2, 2, 1], [0, 1, 0], coat({ tip: { c: L.dark, frac: 0.5 }, belly: null }), { role: 'ear', side: -1 }),
      part('earL', 'head', [2.5, 3.5, -2.5], [2, 2, 1], [0, 1, 0], coat({ tip: { c: L.dark, frac: 0.5 }, belly: null }), { role: 'ear', side: 1 }),
      part('tail', null, [0, 10, 6], [4, 4, 9], [0, -0.5, 4.5], coat({ belly: null }, net => { for (const f of ['px', 'nx']) { const F = net.f[f], u0 = f === 'px' ? 0 : F.w - 3; net.rect(f, u0, 0, 3, F.h, hex(L.belly)); } net.rect('pz', 0, 0, net.W, net.H, hex(L.belly)); }), { role: 'tail', rot: [0.45, 0, 0] }),
    ];
  },
});
def('craghorn', {   // goat
  variants: 4, grazes: true, earTwitch: true,
  look: v => [{ c: '#ece8e0', horn: '#b0a89a' }, { c: '#8a8884', horn: '#5a544c' }, { c: '#8a5a34', back: '#1e1a18', legs: '#1e1a18', horn: '#4a4038' }, { c: '#e0d4bc', legs: '#5a4a3a', horn: '#a09888' }][v],
  parts(L) {
    const coat = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'shag', back: L.back }, x));
    return [
      ...legs4({ lw: 3, lh: 10, bw: 8, bl: 13, ix: 0, iz: 1, paint: P({ c: L.legs || L.c, kind: 'fur' }, feet('#3a3430', 1)) }),
      part('body', null, [0, 14, 0], [8, 9, 13], [0, 0, 0], coat({}), { role: 'body' }),
      part('neck', null, [0, 17, -5.5], [4, 6, 4], [0, 2, -0.5], coat({ kind: 'shag' }), { role: 'neck', rot: [-0.35, 0, 0] }),
      part('head', 'neck', [0, 5, -1], [5, 5, 6], [0, 0.5, -2.5], coat({ kind: 'fur', back: null }, net => { sideEyes(net, { v: 1, inset: 2, w: 2, h: 1, c: '#d8a830', glint: '#1a1410' }); net.crect('py', 0, 0, 1, net.D, shade(hex(L.c), 0.7)); edge(net, 'nz', shade(hex(L.c), 0.55), 'lr'); }), { role: 'head', rot: [0.15, 0, 0] }),
      part('muzzle', 'head', [0, -1, -5.5], [4, 3, 2], [0, 0, -1], P({ c: mix(hex(L.c), [240, 232, 220, 255], 0.45).map(Math.round), kind: 'smooth' }, net => { nostrils(net, 'nz', '#3a2a24', 0, 1); net.crect('nz', 0, 2, 2, 1, hex('#5a4a40')); })),
      part('beard', 'muzzle', [0, -1.5, -1], [2, 3, 1], [0, -1.5, 0], coat({ kind: 'shag', back: null })),
      part('hornR', 'head', [-1.5, 4, -1], [1.5, 3, 2], [0, 1.5, 0], P({ c: L.horn, kind: 'bone', stripes: { c: shade(hex(L.horn), 0.7), every: 2, dir: 'h' } }), { rot: [0.45, 0, -0.15] }),
      part('hornR2', 'hornR', [0, 3, 0], [1, 3, 1.5], [0, 1.5, 0.2], P({ c: L.horn, kind: 'bone', tip: { c: shade(hex(L.horn), 0.6), frac: 0.4 } }), { rot: [0.8, 0, 0] }),
      part('hornL', 'head', [1.5, 4, -1], [1.5, 3, 2], [0, 1.5, 0], P({ c: L.horn, kind: 'bone', stripes: { c: shade(hex(L.horn), 0.7), every: 2, dir: 'h' } }), { rot: [0.45, 0, 0.15] }),
      part('hornL2', 'hornL', [0, 3, 0], [1, 3, 1.5], [0, 1.5, 0.2], P({ c: L.horn, kind: 'bone', tip: { c: shade(hex(L.horn), 0.6), frac: 0.4 } }), { rot: [0.8, 0, 0] }),
      part('earR', 'head', [-2.5, 2.5, -2], [3, 1, 2], [-1.5, 0, 0], coat({ kind: 'fur', back: null }), { role: 'ear', rot: [0, 0, 0.35], side: -1 }),
      part('earL', 'head', [2.5, 2.5, -2], [3, 1, 2], [1.5, 0, 0], coat({ kind: 'fur', back: null }), { role: 'ear', rot: [0, 0, -0.35], side: 1 }),
      part('tail', null, [0, 18, 6.5], [2, 3, 1], [0, 1, 0.5], coat({}), { role: 'tail', rot: [0.3, 0, 0] }),
    ];
  },
});
def('packhorn', {   // llama
  variants: 5, grazes: false, earTwitch: true, mount: true,
  look: v => [{ c: '#d8c8a8' }, { c: '#8a6a48' }, { c: '#f0ece4' }, { c: '#5a4a3a' }, { c: '#8a6a48', patches: { c: '#f0ece4', n: 4, size: 3 } }][v],
  parts(L) {
    const wool = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'wool', patches: L.patches }, x));
    return [
      ...legs4({ lw: 3, lh: 12, bw: 10, bl: 15, ix: 0.5, iz: 1, paint: P({ c: L.c, kind: 'shag' }, feet('#3a3028', 1)) }),
      part('body', null, [0, 17, 0], [10, 10, 16], [0, 0, 0], wool({}), { role: 'body' }),
      part('neck', null, [0, 20, -6], [4, 13, 4], [0, 6.5, 0], wool({ patches: null }), { role: 'neck', rot: [-0.12, 0, 0] }),
      part('head', 'neck', [0, 13, 0], [5, 5, 5], [0, 1, -1.5], P({ c: L.c, kind: 'fur' }, net => { sideEyes(net, { v: 1, inset: 1, w: 1, h: 2, c: '#1a1410', glint: '#f0e8d8' }); }), { role: 'head', rot: [0.12, 0, 0] }),
      part('muzzle', 'head', [0, -0.5, -4], [3, 3, 3], [0, 0, -1.5], P({ c: shade(hex(L.c), 0.9), kind: 'smooth' }, net => { nostrils(net, 'nz', '#2a1a14', 0, 1); net.crect('nz', 0, 2, 1, 1, hex('#2a1a14')); })),
      part('earR', 'head', [-1.5, 3.5, 0], [1, 4, 1], [0, 2, 0], P({ c: L.c, kind: 'fur' }), { role: 'ear', rot: [0, 0, -0.18], side: -1 }),
      part('earL', 'head', [1.5, 3.5, 0], [1, 4, 1], [0, 2, 0], P({ c: L.c, kind: 'fur' }), { role: 'ear', rot: [0, 0, 0.18], side: 1 }),
      part('tail', null, [0, 20, 8], [3, 5, 2], [0, -2, 0.5], wool({ patches: null }), { role: 'tail', rot: [-0.4, 0, 0] }),
      part('saddle', null, [0, 22, 0], [10.6, 1.5, 9], [0, 0.4, 0], P({ c: '#a03030', kind: 'knit', stripes: { c: '#e8c050', every: 3, dir: 'h' } }), { hidden: true }),
      part('packs', null, [0, 17, 1], [13, 6, 6], [0, 0, 0], P({ c: '#7a5228', kind: 'cloth' }), { hidden: true }),
    ];
  },
});
def('frostbear', {
  variants: 3, earTwitch: true,
  look: v => [{ c: '#eeece4' }, { c: '#e4dac0' }, { c: '#d8d8d4', back: '#f4f4f0' }][v],
  parts(L) {
    const coat = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'shag', back: L.back, belly: shade(hex(L.c), 0.9) }, x));
    return [
      ...legs4({ lw: 5, lh: 10, bw: 14, bl: 20, ix: 0, iz: 1, paint: coat({ back: null }, feet('#2a2a2a', 1)) }),
      part('body', null, [0, 16, 0], [14, 12, 20], [0, 0, 0], coat({}), { role: 'body' }),
      part('hump', null, [0, 22, -5], [12, 2, 8], [0, 0.5, 0], coat({})),
      part('head', null, [0, 18, -10], [9, 8, 7], [0, 0, -3.5], coat({ back: null }, net => { eyes(net, 'nz', { y: 2, w: 1, h: 1, sep: 5, style: 'dot', pupil: '#121212' }); }), { role: 'head' }),
      part('snout', 'head', [0, -1.5, -7], [5, 4, 3], [0, 0, -1.5], coat({ kind: 'fur', back: null }, net => { net.crect('nz', 0, 0, 3, 2, hex('#1e1c1c')); net.crect('nz', 0, 3, 1, 1, hex('#3a3030')); })),
      part('earR', 'head', [-3.5, 4, -2], [2, 2, 1], [0, 1, 0], coat({ front: '#3a3434' }), { role: 'ear', side: -1 }),
      part('earL', 'head', [3.5, 4, -2], [2, 2, 1], [0, 1, 0], coat({ front: '#3a3434' }), { role: 'ear', side: 1 }),
      part('tail', null, [0, 18, 10], [3, 3, 2], [0, 0, 1], coat({}), { role: 'tail' }),
    ];
  },
});

// ---------- water ----------
def('tidesong', {   // dolphin
  variants: 3, swim: true,
  look: v => [{ c: '#6a7c90', belly: '#ccd4dc' }, { c: '#4a5a78', belly: '#b8c4d4' }, { c: '#8a98a8', belly: '#e4e8ec' }][v],
  parts(L) {
    const skin = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'smooth', belly: L.belly, bellyAt: 0.6 }, x));
    return [
      part('body', null, [0, 4, 0], [8, 7, 12], [0, 0, 0], skin({}), { role: 'body' }),
      part('head', 'body', [0, 0, -6], [7, 6, 6], [0, -0.5, -3], skin({}, net => sideEyes(net, { v: 2, inset: 2, c: '#101418', glint: '#ffffff' })), { role: 'head' }),
      part('beak', 'head', [0, -2, -6], [3, 2, 4], [0, 0, -2], skin({ belly: L.belly, bellyAt: 0.5 })),
      part('fin', 'body', [0, 3.5, 0], [1, 4, 5], [0, 2, 1], skin({ belly: null }), { rot: [0.5, 0, 0] }),
      part('flipR', 'body', [-4, -2.5, -3], [4, 1, 3], [-2, 0, 0], skin({ belly: null }), { role: 'fin', rot: [0, 0.3, 0.4], side: -1 }),
      part('flipL', 'body', [4, -2.5, -3], [4, 1, 3], [2, 0, 0], skin({ belly: null }), { role: 'fin', rot: [0, -0.3, -0.4], side: 1 }),
      part('tail', 'body', [0, 0, 6], [5, 5, 7], [0, 0, 3.5], skin({}), { role: 'tail' }),
      part('fluke', 'tail', [0, 0, 7], [10, 1, 4], [0, 0, 2], skin({ belly: null })),
    ];
  },
});
def('inkling', {   // squid; the last variant is the glow squid
  variants: 4, tentacles: true, swim: true,
  look: v => [{ c: '#26365a', spot: '#3a4e7a' }, { c: '#3a2a4a', spot: '#5a4070' }, { c: '#2a3a40', spot: '#3a5a60' }, { c: '#164a54', spot: '#60f0e0', glow: true }][v],
  parts(L) {
    const skin = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'smooth', spots: { c: L.spot, n: 12, size: 0.8 } }, x), L.glow ? net => net.each((f, u, v, F, x, y) => { const c = net.get(x, y); if (c[1] > 180) net.lit(x, y, c); return null; }) : null);
    const ps = [part('body', null, [0, 9, 0], [10, 14, 10], [0, 2, 0], skin({}, ), { role: 'body' }),
      part('head', 'body', [0, -5, 0], [10, 2, 10], [0, 0, 0], skin({}, ), { role: 'headless' })];
    ps[0].paint = all(ps[0].paint, net => { for (const f of ['px', 'nx', 'nz', 'pz']) { net.mirror(f, 0, net.H - 5, 2, 2, hex('#f0f0f0'), L.glow ? hex('#a0fff0') : null); net.crect(f, 0, net.H - 4, 2, 1, hex('#101010')); } });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, x = Math.cos(a) * 3.5, z = Math.sin(a) * 3.5;
      ps.push(part('tent' + i, null, [x, 3, z], [2, 10, 2], [0, -5, 0], skin({ spots: null, socks: { c: shade(hex(L.c), 0.8), frac: 0.4 } }), { role: 'tent', ph: a, side: a }));
    }
    return ps;
  },
});
def('shellback', {   // turtle
  variants: 3, swim: true,
  look: v => [{ shell: '#4a6a32', skin: '#6a9a4a', plate: '#2e4a22' }, { shell: '#5a5a2a', skin: '#8a9a5a', plate: '#3a3a1a' }, { shell: '#6a4a2a', skin: '#7a8a5a', plate: '#3a2a18' }][v],
  parts(L) {
    const skin = (x, $a) => Pa($a, Object.assign({ c: L.skin, kind: 'scale' }, x));
    const shell = P({ c: L.shell, kind: 'stone', belly: '#d8c890', bellyAt: 0.9 }, net => { net.each((f, u, v, F, x, y) => (f === 'py' && ((u % 5 === 0) || (v % 5 === 0))) ? hex(L.plate) : null); });
    return [
      part('legFR', null, [-5, 2, -5], [6, 1, 3], [-2.5, -0.5, 0], skin({}), { role: 'leg', ph: 0, rot: [0, 0.3, 0] }),
      part('legFL', null, [5, 2, -5], [6, 1, 3], [2.5, -0.5, 0], skin({}), { role: 'leg', ph: Math.PI, rot: [0, -0.3, 0] }),
      part('legBR', null, [-4, 2, 5], [4, 1, 3], [-1.5, -0.5, 0], skin({}), { role: 'leg', ph: Math.PI }),
      part('legBL', null, [4, 2, 5], [4, 1, 3], [1.5, -0.5, 0], skin({}), { role: 'leg', ph: 0 }),
      part('body', null, [0, 2, 0], [11, 2, 13], [0, 0, 0], P({ c: '#d8c890', kind: 'stone' }), { role: 'body' }),
      part('shell', null, [0, 4.5, 0], [12, 4, 14], [0, 0, 0], shell),
      part('head', null, [0, 3, -7], [4, 4, 5], [0, 0, -2.5], skin({}, net => { sideEyes(net, { v: 1, inset: 1, c: '#101010' }); net.crect('nz', 0, 3, 2, 1, hex('#2a3a1a')); }), { role: 'head' }),
      part('tail', null, [0, 2.5, 7], [2, 1, 3], [0, 0, 1.5], skin({}), { role: 'tail' }),
    ];
  },
});
def('mireling', {   // axolotl
  variants: 5, swim: true, gillWave: true,
  look: v => [{ c: '#f4a8c0', gill: '#e04a80' }, { c: '#7a5a3a', gill: '#4a3020', spots: '#3a2a1a' }, { c: '#e8c050', gill: '#d88a20' }, { c: '#78c8e0', gill: '#3a8ab0' }, { c: '#4a5ad0', gill: '#e8e060' }][v],
  parts(L) {
    const skin = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'smooth', belly: shade(hex(L.c), 1.1), spots: L.spots ? { c: L.spots, n: 8, size: 0.7 } : null }, x));
    const gill = P({ c: L.gill, kind: 'smooth' });
    const ps = [
      ...legs4({ lw: 2, lh: 2, bw: 8, bl: 10, ix: -1, iz: 1, paint: skin({}) }),
      part('body', null, [0, 3, 0], [8, 4, 10], [0, 0, 0], skin({}), { role: 'body' }),
      part('head', null, [0, 3, -5], [8, 5, 5], [0, 0.5, -2.5], skin({}, net => { eyes(net, 'nz', { y: 1, w: 1, h: 1, sep: 4, style: 'dot', pupil: '#1a1010' }); net.crect('nz', 0, 3, 4, 1, shade(hex(L.c), 0.6)); }), { role: 'head' }),
      part('tail', null, [0, 3, 5], [1, 4, 8], [0, 0, 4], P({ c: L.c, kind: 'smooth', alpha: 255 }), { role: 'tail' }),
      part('fin', null, [0, 5, -2], [1, 1, 8], [0, 0.5, 2], gill),
    ];
    for (const s of [-1, 1]) for (const [k, y, rz] of [[0, 3, 0.6], [1, 1.5, 0], [2, 0, -0.5]]) ps.push(part('gill' + s + k, 'head', [s * 4, y, -1.5], [3, 1, 1], [s * 1.5, 0, 0], gill, { role: 'gill', rot: [0, 0, s * rz], side: s }));
    return ps;
  },
});
def('croaker', {   // frog
  variants: 3, hop: true,
  look: v => [{ c: '#c87838', belly: '#f0dcb8', spots: '#8a4a1a' }, { c: '#e0d8c0', belly: '#f8f4ea', spots: '#8a7a5a' }, { c: '#5a8a3a', belly: '#c8d8a0', spots: '#3a5a22' }][v],
  parts(L) {
    const skin = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'smooth', belly: L.belly, spots: { c: L.spots, n: 6, size: 0.8 } }, x));
    return [
      part('legFR', null, [-2.5, 3, -2.5], [1, 3, 1], [0, -1.5, 0], skin({}), { role: 'leg', ph: 0 }),
      part('legFL', null, [2.5, 3, -2.5], [1, 3, 1], [0, -1.5, 0], skin({}), { role: 'leg', ph: 0 }),
      part('legBR', null, [-3.5, 2, 2.5], [3, 2, 5], [0, -1, 0], skin({}), { role: 'leg', ph: 0, k: 0.6 }),
      part('legBL', null, [3.5, 2, 2.5], [3, 2, 5], [0, -1, 0], skin({}), { role: 'leg', ph: 0, k: 0.6 }),
      part('body', null, [0, 3.5, 1], [7, 4, 8], [0, 0, 0], skin({}), { role: 'body' }),
      part('head', null, [0, 4, -3], [7, 3, 5], [0, 0, -2.5], skin({ spots: null }, net => { net.crect('nz', 0, 2, 5, 1, shade(hex(L.c), 0.6)); }), { role: 'head' }),
      part('eyeR', 'head', [-2.5, 1.5, -2], [2, 2, 2], [0, 1, 0], skin({ spots: null, belly: null }, net => { net.rect('nz', 0, 0, 2, 2, hex('#1a1410')); net.fp('nz', 0, 0, hex('#f0e8c0')); net.rect('py', 0, 1, 2, 1, hex('#1a1410')); })),
      part('eyeL', 'head', [2.5, 1.5, -2], [2, 2, 2], [0, 1, 0], skin({ spots: null, belly: null }, net => { net.rect('nz', 0, 0, 2, 2, hex('#1a1410')); net.fp('nz', 1, 0, hex('#f0e8c0')); net.rect('py', 0, 1, 2, 1, hex('#1a1410')); })),
    ];
  },
});
def('bloomwing', {   // bee (one round body: the eyes are on its front)
  variants: 1, fly: true, wingBuzz: true, headless: true,
  look: () => ({}),
  parts() {
    const fuzz = P({ c: '#e8b830', kind: 'fur', stripes: { c: '#2a2018', every: 4, w: 2, dir: 'v' } }, net => {
      eyes(net, 'nz', { y: 1, w: 2, h: 3, sep: 1, style: 'dot', pupil: '#1a1418', glint: '#5a5a6a' });
    });
    return [
      part('body', null, [0, 5, 0], [7, 7, 10], [0, 0, 0], (net, r, L) => {
        // stripes run round the body (across the length): paint by z on every face
        fuzz(net, r, L);
        const c1 = hex('#2a2018');
        for (const f of ['px', 'nx']) { const F = net.f[f]; for (const z of [3, 4, 7, 8]) net.rect(f, F.w - 1 - z, 0, 1, F.h, c1); }
        for (const f of ['py', 'ny']) { const F = net.f[f]; for (const z of [3, 4, 7, 8]) net.rect(f, 0, f === 'py' ? F.h - 1 - z : z, F.w, 1, c1); }
        net.rect('nz', 0, 0, net.W, net.H, hex('#e8b830')); eyes(net, 'nz', { y: 1, w: 2, h: 3, sep: 1, style: 'dot', pupil: '#1a1418', glint: '#6a6a7a' });
        net.rect('pz', 0, 0, net.W, net.H, hex('#2a2018'));
      }, { role: 'body' }),
      part('sting', null, [0, 4, 5], [1, 1, 2], [0, 0, 1], P({ c: '#3a3030', kind: 'smooth' })),
      part('antR', null, [-1.5, 8, -5], [1, 3, 1], [0, 1.5, 0], P({ c: '#2a2018', kind: 'smooth' }), { rot: [-0.6, 0, 0] }),
      part('antL', null, [1.5, 8, -5], [1, 3, 1], [0, 1.5, 0], P({ c: '#2a2018', kind: 'smooth' }), { rot: [-0.6, 0, 0] }),
      part('wingR', null, [-1, 8.5, -1], [6, 1, 5], [-3, 0, 0], P({ c: '#e4f2ff', kind: 'gel', alpha: 150 }), { role: 'wing', mat: 'glass', side: -1 }),
      part('wingL', null, [1, 8.5, -1], [6, 1, 5], [3, 0, 0], P({ c: '#e4f2ff', kind: 'gel', alpha: 150 }), { role: 'wing', mat: 'glass', side: 1 }),
      ...[-2, 0, 2].flatMap((z, i) => [-1.5, 1.5].map(x => part('leg' + i + x, null, [x, 1.5, z], [1, 2, 1], [0, -1, 0], P({ c: '#2a2018', kind: 'smooth' }), { role: 'leg', ph: i * 2 }))),
    ];
  },
});
// fish: body, head, tail fin (it swishes), dorsal, pectorals
function fishParts(L, o) {
  const skin = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'scale', belly: L.belly, back: L.back, stripes: L.stripes, spots: L.spots ? { c: L.spots, n: o.nspots || 8, size: 0.7 } : null }, x));
  const fin = P({ c: L.fin, kind: 'smooth', alpha: 255 });
  return [
    part('body', null, [0, o.h / 2 + 1, 0], [o.w, o.h, o.l], [0, 0, 0], skin({}), { role: 'body' }),
    part('head', 'body', [0, 0, -o.l / 2], [o.w, o.h - 1, o.hl], [0, -0.5, -o.hl / 2], skin({ stripes: null }, net => { sideEyes(net, { v: 1, inset: 1, c: '#101010', white: o.eyeWhite ? '#f0f0e8' : null }); net.crect('nz', 0, net.H - 2, Math.min(2, net.W), 1, shade(hex(L.c), 0.5)); }), { role: 'head' }),
    part('tail', 'body', [0, 0, o.l / 2], [1, o.h, o.tl], [0, 0, o.tl / 2], fin, { role: 'tail' }),
    part('dorsal', 'body', [0, o.h / 2, 0], [1, o.dh || 2, Math.ceil(o.l / 2)], [0, (o.dh || 2) / 2, 0.5], fin),
    part('pecR', 'body', [-o.w / 2, -1, -o.l / 4], [2, 1, 2], [-1, 0, 0], fin, { role: 'fin', side: -1 }),
    part('pecL', 'body', [o.w / 2, -1, -o.l / 4], [2, 1, 2], [1, 0, 0], fin, { role: 'fin', side: 1 }),
  ];
}
def('silverfin', { variants: 2, swim: true, fish: true, look: v => [{ c: '#a89a70', belly: '#e4dcc4', back: '#7a6e4e', spots: '#6a5e3e', fin: '#8a7c58' }, { c: '#9aa2a8', belly: '#e8ecee', back: '#6a7278', spots: '#5a6268', fin: '#7a8288' }][v],
  parts: L => fishParts(L, { w: 4, h: 5, l: 9, hl: 3, tl: 4 }) });
def('rosefin', { variants: 2, swim: true, fish: true, look: v => [{ c: '#b8484a', belly: '#e0d4cc', back: '#6a3a3e', spots: '#3a2a2a', fin: '#8a3a30' }, { c: '#c86a50', belly: '#f0e0d0', back: '#7a4a3a', spots: '#4a2a20', fin: '#a04a38' }][v],
  parts: L => fishParts(L, { w: 4, h: 6, l: 12, hl: 3, tl: 4, nspots: 14 }) });
const TROP = ['#f0d040', '#3a90e0', '#e86080', '#60e0a0', '#f08030', '#b060e0', '#f4f4f0', '#30c0c8'];
def('glassfish', { variants: 12, swim: true, fish: true,
  look: (v) => { const c = TROP[v % TROP.length], c2 = TROP[(v * 3 + 2) % TROP.length], pat = ['stripes', 'spots', 'twotone', 'band'][v % 4];
    return { c, fin: c2, stripes: pat === 'stripes' ? { c: c2, every: 3, w: 1 } : pat === 'band' ? { c: '#1a1a20', every: 6, w: 2 } : null, spots: pat === 'spots' ? c2 : null, back: pat === 'twotone' ? c2 : null }; },
  parts: L => fishParts(L, { w: 2, h: 6, l: 6, hl: 2, tl: 3, dh: 3, eyeWhite: true }) });
def('spinepuff', { variants: 1, swim: true, fish: true, look: () => ({ c: '#e0c050', belly: '#f4ecc8', back: '#8a9a40', spots: '#5a6a20', fin: '#c8a030' }),
  parts: L => {
    const ps = fishParts(L, { w: 6, h: 6, l: 6, hl: 2, tl: 2, eyeWhite: true });
    const sp = P({ c: '#f0ecd8', kind: 'bone' });
    for (const [x, y, z] of [[-3, 1, 0], [3, 1, 0], [-3, -1, 2], [3, -1, 2], [0, 3, 1], [0, 3, -2], [-3, 2, -2], [3, 2, -2]]) ps.push(part('spine' + x + y + z, 'body', [x, y, z], [1, 1, 1], [Math.sign(x) * 0.5, Math.sign(y) * 0.5 * (x ? 0 : 1), 0], sp));
    return ps;
  } });

export default S;
