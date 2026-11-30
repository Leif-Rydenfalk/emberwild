// Monster looks: the undead, crawlers, the bloomer, realm creatures and the bosses. Our own designs.
import { part, pivot, P, Pa, biped, legs4, eyes, sideEyes, edge, tone, band, hex, mix, shade, feet, all } from '../kit.js';

const S = {};
const def = (id, o) => (S[id] = Object.assign({ id }, o));
const T = [0, 0, 0, 0];   // a see-through pixel (cut-out)

// ---------- the risen (zombie-likes): sunken sockets with a pin of light, rotten cloth ----------
function risen(id, o) {
  def(id, {
    variants: o.looks.length, armsForward: true, risen: true,
    look: v => o.looks[v],
    parts(L) {
      const skin = (x, $a) => Pa($a, Object.assign({ c: L.skin, kind: 'rot', patches: L.moss ? { c: L.moss, n: 3, size: 1.6 } : null }, x));
      const cloth = (x, $a) => Pa($a, Object.assign({ c: L.shirt, kind: 'cloth' }, x), net => { if (o.wrap) { band(net, 1, 1, L.wrap); band(net, 5, 1, L.wrap); band(net, 9, 1, L.wrap); } else { net.each((f, u, v, F) => (f !== 'py' && f !== 'ny' && v === F.h - 1 && (u * 7) % 3 === 0) ? T : null); } });
      const head = skin({ cap: L.hair }, net => {
        // no smile (Leif): a heavy brow knotted over the sockets, pins of light low in black sockets, hollow cheeks,
        // a torn gash of a mouth whose corners drag down, broken teeth
        const dk = shade(hex(L.skin), 0.42), bone = hex('#d8d0b8');
        net.rect('nz', 1, 2, 2, 1, dk); net.rect('nz', 5, 2, 2, 1, dk); net.fp('nz', 3, 3, dk); net.fp('nz', 4, 3, dk);
        eyes(net, 'nz', { y: 3, w: 2, h: 2, sep: 2, style: 'socket', white: '#120f0c', iris: L.eye, glow: true });
        net.fp('nz', 1, 5, dk); net.fp('nz', 6, 5, dk);
        net.rect('nz', 1, 6, 6, 1, dk); net.fp('nz', 1, 7, dk); net.fp('nz', 6, 7, dk); net.fp('nz', 2, 6, bone); net.fp('nz', 5, 6, bone);
        if (L.hair) { net.rect('nz', 0, 0, net.W, 1, hex(L.hair)); for (const f of ['px', 'nx', 'pz']) net.rect(f, 0, 0, net.f[f].w, f === 'pz' ? 3 : 2, hex(L.hair)); }
        if (L.weed) { net.rect('nz', 1, 0, 1, 4, hex(L.weed)); net.rect('px', 2, 0, 1, 5, hex(L.weed)); }
      });
      const ps = biped({ armsForward: true, leg: P({ c: L.pants, kind: 'cloth' }, feet(L.boots || shade(hex(L.pants), 0.6), 2)), body: cloth({}), head, arm: skin({ cap: null, tip: { c: L.shirt, frac: 0.3 } }) });
      if (o.wrap) ps.find(p => p.n === 'head').paint = all(head, net => { band(net, 1, 1, L.wrap); band(net, 7, 1, L.wrap); });
      if (o.knight) {   // rusted plate over the rot, an open helm, a notched blade
        ps.find(p => p.n === 'body').paint = P({ c: L.plate, kind: 'metal', patches: { c: L.rust, n: 3, size: 1.6 } }, net => { band(net, 9, 1, '#3a2a1a'); band(net, 0, 1, '#a8783a'); net.crect('nz', 0, 2, 4, 1, hex('#b8883e')); net.crect('nz', 0, 3, 2, 3, hex('#b8883e')); net.crect('nz', 0, 6, 4, 1, hex('#8a5a2a')); });   // a bell-thane's soldier: the bronze bell of the Bell-Thrones (src/lore/world.js)
        ps.push(part('helm', 'head', [0, 4, 0], [9, 5, 9], [0, 2, 0], P({ c: L.plate, kind: 'metal', patches: { c: L.rust, n: 2, size: 1.2 } }, net => { net.rect('nz', 1, 4, 7, 1, T); net.crect('py', 0, 0, 1, 9, hex(L.crest)); })),
          part('blade', 'armL', [0, -8, -1], [1, 1.5, 13], [0, 0, -5], P({ c: '#a8a8b0', kind: 'metal' }, net => net.rect('py', 0, 3, 1, 1, T))), part('guard', 'blade', [0, 0, 1], [4, 1, 1], [0, 0, 0], P({ c: '#5a4a3a', kind: 'metal' })));
      }
      return ps;
    },
  });
}
risen('mirewalker', { looks: [
  { skin: '#6a9a5a', shirt: '#3a5a8a', pants: '#3a3060', eye: '#ff4a30', moss: '#4a6a2a', hair: '#2a3a1a' },
  { skin: '#7a8a6a', shirt: '#6a4a2a', pants: '#2a2a3a', eye: '#ff6030', hair: '#3a2a1a' },
  { skin: '#5a7a7a', shirt: '#6a2a2a', pants: '#3a3428', eye: '#ffa030', moss: '#3a5a3a' },
  { skin: '#5a8a4a', shirt: '#4a5a3a', pants: '#2e2a3a', eye: '#ff3a30', hair: '#1a1a14', moss: '#3a6a2a' },
] });
risen('dune_walker', { wrap: true, looks: [{ skin: '#c8aa70', shirt: '#a88a58', pants: '#7a6440', eye: '#ffb040', wrap: '#e8d8a8' }, { skin: '#b89a62', shirt: '#8a6a40', pants: '#6a5434', eye: '#ffc860', wrap: '#d8c898' }] });
risen('tidewalker', { looks: [{ skin: '#4a8a8a', shirt: '#2a5a6a', pants: '#24404a', eye: '#60f0ff', weed: '#2a6a3a', moss: '#3a7a5a' }, { skin: '#5a8a7a', shirt: '#4a4a3a', pants: '#2a3a3a', eye: '#80ffe0', weed: '#3a7a2a' }] });
risen('bog_body', { looks: [{ skin: '#6a5a3a', shirt: '#3a3a20', pants: '#2a2a18', eye: '#e0d060', moss: '#8a8a84', hair: '#2a2010', weed: '#3a4a1a' }, { skin: '#5a4a30', shirt: '#2e3020', pants: '#24241a', eye: '#d0c850', moss: '#7a7a76' }] });   // peat-tanned, greyed by the silt (the Greying)
risen('grave_knight', { knight: true, looks: [{ skin: '#8a8a90', shirt: '#6a6a74', pants: '#4a4a54', eye: '#ff5020', plate: '#7a7a84', rust: '#8a5a3a', crest: '#6a1a1a' }, { skin: '#7a8a7a', shirt: '#5a5a64', pants: '#3a3a44', eye: '#ff7030', plate: '#6a6a72', rust: '#7a4a2a', crest: '#2a2a3a' }] });
risen('hollowed_folk', { looks: [{ skin: '#5a8a5a', shirt: '#5a4a3a', pants: '#3a3020', eye: '#ff3030', hair: '#2a2418' }, { skin: '#6a8a6a', shirt: '#3a4a5a', pants: '#2a2a2a', eye: '#ff5030' }] });

// ---------- the bony: ribs you can read, a skull with teeth, thin limbs ----------
function bony(id, o) {
  def(id, {
    variants: o.looks.length, scale: o.scale,
    look: v => o.looks[v],
    parts(L) {
      const bone = (x, $a) => Pa($a, Object.assign({ c: L.bone, kind: 'bone', patches: L.moss ? { c: L.moss, n: 2, size: 1.5 } : null }, x), L.ember ? net => net.each((f, u, v, F, x, y) => ((x * 7 + y * 3) % 11 === 0 && f !== 'ny') ? (net.lit(x, y, hex(L.ember)), hex(L.ember)) : null) : null);
      const ribs = (net) => {
        for (const f of ['nz', 'pz']) { const F = net.f[f]; for (let v = 1; v < 9; v++) for (let u = 0; u < F.w; u++) if (v % 2 === 0 && u !== Math.floor(F.w / 2) && u !== Math.floor(F.w / 2) - 1) net.fp(f, u, v, T); }
        for (const f of ['px', 'nx']) for (let v = 1; v < 9; v += 2) net.rect(f, 0, v + 1, net.f[f].w, 1, T);
        if (L.cloak) { net.rect('pz', 0, 0, net.W, net.H, hex(L.cloak)); for (const f of ['px', 'nx']) net.rect(f, f === 'px' ? 0 : 1, 0, 3, 7, hex(L.cloak)); }
      };
      const ps = biped({ aw: 2, lw: 2,
        leg: bone({}), arm: bone({}), body: all(bone({}), ribs),
        head: all(bone({ cap: L.hat ? null : null }), net => {
          const dk = hex('#14110e');
          net.rect('nz', 1, 2, 2, 1, shade(hex(L.bone), 0.7)); net.rect('nz', 5, 2, 2, 1, shade(hex(L.bone), 0.7));   // the brow ridge
          eyes(net, 'nz', { y: 3, w: 2, h: 2, sep: 2, style: 'socket', white: '#14110e', iris: L.eye, glow: !!L.glowEye });
          net.crect('nz', 0, 5, 2, 1, dk);
          net.rect('nz', 1, 6, 6, 1, dk);   // the jaw hangs open: black behind the teeth
          for (let u = 1; u < 7; u++) net.fp('nz', u, 7, u % 2 ? dk : shade(hex(L.bone), 1.1));
          if (L.hood) { for (const f of ['px', 'nx', 'pz']) net.rect(f, 0, 0, net.f[f].w, 6, hex(L.hood)); net.rect('py', 0, 0, 8, 8, hex(L.hood)); net.rect('nz', 0, 0, 8, 2, hex(L.hood)); }
        }) });
      // a bow in the left hand, a blade in the right for the charred
      if (o.bow) ps.push(part('bow', 'armL', [0, -8, -1.5], [1, 12, 1], [0, 0, -1], P({ c: '#7a5432', kind: 'bark' }, net => { net.rect('nz', 0, 0, 1, 1, hex('#d8d0c0')); })), part('string', 'bow', [0, 0, 0.5], [1, 10, 1], [0, 0, 0], P({ c: '#e8e4d8', kind: 'smooth' })));
      if (o.blade) ps.push(part('blade', 'armR', [0, -8, -1], [1, 2, 12], [0, 0, -5], P({ c: o.blade, kind: 'stone' })));
      if (L.shroom) ps.push(part('shroom', 'head', [2, 8, 1], [3, 2, 3], [0, 1, 0], P({ c: L.shroom, kind: 'smooth', spots: { c: '#f0e8d0', n: 2, size: 0.6 } })));
      return ps;
    },
  });
}
bony('bone_archer', { bow: true, looks: [{ bone: '#e0dcd0', eye: '#2a2620' }, { bone: '#cfcabc', eye: '#2a2620' }] });
bony('frost_archer', { bow: true, looks: [{ bone: '#d8e4e8', eye: '#a0e0ff', glowEye: true, cloak: '#6a8a98', hood: '#7a9aa8' }] });
bony('bog_archer', { bow: true, looks: [{ bone: '#b8c09a', eye: '#a0ff60', glowEye: true, moss: '#4a6a3a', shroom: '#8a4a3a' }] });
bony('cinder_skeleton', { scale: 1.2, blade: '#2a2624', looks: [{ bone: '#2e2a26', eye: '#ff6020', glowEye: true, ember: '#ff7a20' }] });

// ---------- crawlers (spiders): a round abdomen, eight bent legs, a cluster of eyes ----------
function crawler(id, o) {
  def(id, {
    variants: o.looks.length, scale: o.scale, legsSideways: true,
    look: v => o.looks[v],
    parts(L) {
      const shell = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'chitin' }, x));
      const ps = [
        part('body', null, [0, 6, 0], [6, 5, 6], [0, 0, 0], shell({}), { role: 'body' }),
        part('abdomen', null, [0, 7, 3], [10, 8, 11], [0, 0, 5], shell({ kind: 'fur', back: L.mark ? null : null, stripes: L.band ? { c: L.band, every: 4, w: 1, dir: 'h' } : null, spots: L.glowSpot ? { c: L.glowSpot, n: 9, size: 0.8 } : L.spotsC ? { c: L.spotsC, n: 10, size: 0.9 } : null }, net => { if (L.mark) net.crect('py', 0, 3, 2, 4, hex(L.mark)); if (L.glowSpot) { const g = hex(L.glowSpot); net.each((f, u, v, F, x, y) => { const c = net.get(x, y); if (Math.abs(c[0] - g[0]) + Math.abs(c[1] - g[1]) + Math.abs(c[2] - g[2]) < 90) net.lit(x, y, c); return null; }); } }), { role: 'tail', rot: [0.15, 0, 0] }),
        part('head', null, [0, 6.5, -3], [8, 7, 6], [0, 0, -3], shell({}, net => {
          const g = hex(L.eye), n = L.eyes ?? 8;   // eye count by look: 2 big, 4, 6 or the full 8
          net.mirror('nz', 1.5, 2, 2, 2, g, true);
          if (n >= 4) net.mirror('nz', 3, 1, 1, 1, g, true);
          if (n >= 6) net.mirror('nz', 0.5, 0, 1, 1, g, true);
          if (n >= 8) net.mirror('nz', 3, 4, 1, 1, g, true);
          net.mirror('nz', 1.5, 6, 1, 1, hex('#d8d0b8'));
        }), { role: 'head' }),
      ];
      for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
        const z = -2 + i * 1.6, yaw = (i - 1.5) * 0.35 * s;
        ps.push(part('leg' + i + s, null, [s * 3, 7, z], [12, 1.5, 1.5], [s * 6, 0, 0], shell({ stripes: L.legBand ? { c: L.legBand, every: 4, w: 1 } : null }), { role: 'leg', axis: 'y', ph: (i % 2) * Math.PI + (s > 0 ? Math.PI / 2 : 0), rot: [0, -yaw, s * -0.55], side: s }));
      }
      return ps;
    },
  });
}
crawler('crawler', { scale: 1.1, looks: [
  { c: '#3a2a2a', eye: '#ff2a20', mark: '#8a2a20' },                                   // brown with a red saddle
  { c: '#1c1a1c', eye: '#ff4020', mark: '#c83020', eyes: 6 },                            // black, a red mark
  { c: '#4a3a2a', eye: '#ff3020', band: '#2a1e18', legBand: '#2a1e18' },                 // banded
  { c: '#5a4a38', eye: '#ffb020', glowSpot: null, spotsC: '#d8c8a0', eyes: 4 },           // spotted
  { c: '#c8c0b0', eye: '#a02020', legBand: '#8a8478', eyes: 2 },                          // pale cave
  { c: '#3a5a2a', eye: '#d0ff40', band: '#8ac030', legBand: '#1e3a14', eyes: 6 },        // venomous green
] });
crawler('glow_crawler', { scale: 0.85, looks: [{ c: '#1a3a3a', eye: '#60ffd0', glowSpot: '#60ffd0', legBand: '#2a5a5a' }, { c: '#1a2a3a', eye: '#80e0ff', glowSpot: '#80e0ff' }] });
crawler('vein_crawler', { scale: 0.7, looks: [{ c: '#1a3a4a', eye: '#40f0ff', legBand: '#2a5a6a' }] });

// ---------- the bloomer: a walking flower bud on root legs (bursts when close) ----------
// 2026-11-30 (Leif, report 095735-774: the creeper look): darker and more menacing, dark fantasy. Murky rot-greens, petals
// of old blood / blight-amber / nightshade with a black throat, thorns and pale veins on the stalk, slit eyes that glow a
// sick ember in the dark, a split maw with teeth. Same shape and size (the burst radius reads from the silhouette).
def('bloomer', {
  variants: 3, quiet: true,   // the creeper role: no voice while it closes in; the fuse hiss (anim.js) is the warning
  look: v => [
    { leaf: '#22341c', bud: '#2a3c22', petal: '#5a1222', tip: '#9a2434', eye: '#d8a020', vein: '#6a7a4a' },   // old blood
    { leaf: '#30331a', bud: '#383c1c', petal: '#5e4212', tip: '#a07a22', eye: '#c8d040', vein: '#7a7a4a' },   // blight
    { leaf: '#1a2a26', bud: '#22302c', petal: '#33173f', tip: '#6e3290', eye: '#b070ff', vein: '#5a7a6a' },   // nightshade
  ][v],
  parts(L) {
    const thorn = hex('#120e0a'), vein = hex(L.vein);
    const stalk = P({ c: L.leaf, kind: 'bark', stripes: { c: shade(hex(L.leaf), 0.6), every: 3, w: 1 } }, net => {
      for (const f of ['nz', 'pz', 'px', 'nx']) {   // thorns (dark with a lit tip) and a pale vein up each face
        const F = net.f[f];
        for (let v = 1; v < F.h; v += 3) { const u = (v * 5 + f.length * 3) % F.w; net.fp(f, u, v, thorn); net.fp(f, u, v - 1, shade(hex(L.leaf), 1.25)); }
        for (let v = 0; v < F.h; v++) if ((v + f.length) % 4 !== 0) net.fp(f, (F.w >> 1) + ((v >> 2) & 1 ? 0 : -1), v, shade(vein, 0.8 + (v % 3) * 0.08));
      }
    });
    const bud = P({ c: L.bud, kind: 'leaf' }, net => {
      // petals wrap the top half of the bud; their tips meet on top, a black throat between them
      net.each((f, u, v, F) => {
        if (f === 'py') return (u === 3 || u === 4) && (v === 3 || v === 4) ? hex('#0a0608') : ((u + v) % 3 === 0) ? hex(L.tip) : hex(L.petal);
        if (f === 'ny') return null;
        const t = v / F.h;
        if (t < 0.45 && (u + (v > 1 ? 1 : 0)) % 4 !== 0) return t < 0.15 ? hex(L.tip) : (u + v) % 5 === 0 ? shade(hex(L.petal), 0.6) : hex(L.petal);
        return (u * 3 + v) % 7 === 0 ? shade(hex(L.bud), 0.7) : null;   // mottled rot on the bud
      });
      // the face: deep sockets with slit eyes that glow, a split maw with pale teeth
      const dark = hex('#070806'), eye = hex(L.eye);
      net.mirror('nz', 1.5, 3, 2, 3, dark);
      net.mirror('nz', 1.5, 4, 1, 1, eye, true); net.mirror('nz', 1.5, 3, 1, 1, shade(eye, 0.55), true);
      net.mirror('nz', 2.5, 3, 1, 1, hex(L.petal));                                       // a heavy brow of petal over each eye
      for (let u = 1; u < 7; u++) net.fp('nz', u, 6, dark);
      for (let u = 2; u < 6; u++) net.fp('nz', u, 7, dark);
      for (const u of [1, 3, 4, 6]) net.fp('nz', u, 6, hex('#c8c0a0'));                       // upper fangs
      for (const u of [2, 5]) net.fp('nz', u, 7, hex('#a8a080'));                             // lower teeth
      net.fp('nz', 3, 7, hex('#5a0a10'), hex('#3a0608'));                                      // a wet ember in the throat
    });
    return [
      ...legs4({ lw: 3, lh: 5, bw: 7, bl: 7, ix: -0.5, iz: -0.5, paint: P({ c: '#3a2618', kind: 'bark' }) }),
      part('body', null, [0, 5, 0], [6, 12, 6], [0, 6, 0], stalk, { role: 'body' }),
      part('leafR', 'body', [-3, 8, 0], [5, 1, 3], [-2.5, 0, 0], P({ c: L.leaf, kind: 'leaf' }, net => band(net, 0, 1, shade(hex(L.leaf), 0.55))), { rot: [0, 0, 0.5] }),
      part('leafL', 'body', [3, 5, 0], [5, 1, 3], [2.5, 0, 0], P({ c: L.leaf, kind: 'leaf' }, net => band(net, 0, 1, shade(hex(L.leaf), 0.55))), { rot: [0, 0, -0.4] }),
      part('head', null, [0, 17, 0], [8, 8, 8], [0, 4, 0], bud, { role: 'head' }),
    ];
  },
});

// ---------- gel cubes: a see-through jelly round a core with a face ----------
for (const [id, px] of [['gel_cube_s', 8], ['gel_cube_m', 16], ['gel_cube_l', 32]]) def(id, {
  variants: 1, scale: px / 16, blob: true,
  look: () => ({ c: '#6ad86a', core: '#3a9a3a' }),
  parts(L) {
    return [
      part('body', null, [0, 8, 0], [16, 16, 16], [0, 0, 0], P({ c: L.c, kind: 'gel', alpha: 130 }, net => { for (const f of ['px', 'nx', 'nz', 'pz', 'py']) { const F = net.f[f]; net.rect(f, 1, 1, 2, 1, [220, 255, 220, 190]); net.rect(f, 1, 2, 1, 1, [220, 255, 220, 190]); } }), { role: 'body', mat: 'glass' }),
      part('core', null, [0, 8, 0], [10, 10, 10], [0, 0, 0], P({ c: L.core, kind: 'gel' }, net => { net.mirror('nz', 2, 2, 2, 1, hex('#1a4a1a')); net.mirror('nz', 2, 3, 2, 2, hex('#103a10')); net.crect('nz', 0, 7, 4, 1, hex('#103a10')); })),
      pivot('head', null, [0, 8, 0], { role: 'head' }),
    ];
  },
});
for (const [id, px] of [['magma_blob', 16], ['magma_blob_m', 8], ['magma_blob_s', 4]]) def(id, {
  variants: 1, scale: px / 16, blob: true,
  look: () => ({}),
  parts() {
    return [part('body', null, [0, 8, 0], [16, 16, 16], [0, 0, 0], P({ c: '#3a2420', kind: 'stone' }, net => {
      // crust plates over a molten heart: irregular cracks (a cell field on the band) glow, brighter where they meet
      const H = (a, b) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
      net.each((f, u, v, F, x, y) => {
        const cx = Math.floor(x / 5), cy = Math.floor((y + (cx % 2) * 2) / 4), jx = x % 5, jy = (y + (cx % 2) * 2) % 4;
        const edge = jx === 0 || jy === 0, hot = edge && H(cx, cy) > 0.35;
        if (!hot) return f === 'py' && H(x, y) > 0.9 ? hex('#5a3a30') : null;
        const c = jx === 0 && jy === 0 ? hex('#ffd060') : H(x, y) > 0.5 ? hex('#ff8a20') : hex('#e05a10');
        net.lit(x, y, c); return c;
      });
      net.mirror('nz', 3, 5, 3, 1, hex('#2a1410')); net.mirror('nz', 3, 6, 3, 2, hex('#ffe060'), true); net.mirror('nz', 2.5, 7, 1, 1, hex('#ff4a10'), true);
      for (let u = 4; u < 12; u++) net.fp('nz', u, 10 + (u % 3 === 0 ? 1 : 0), u % 2 ? hex('#ffb040') : hex('#2a1410'), u % 2 ? hex('#ffb040') : null);   // a molten grimace with dark cinder teeth
    }), { role: 'body' }), pivot('head', null, [0, 8, 0], { role: 'head' })];
  },
});

// ---------- voidling: tall, starry dark, a crown of floating shards ----------
def('voidling', {
  variants: 2,
  look: v => [{ c: '#1a1028', eye: '#d070ff', shard: '#b060ff' }, { c: '#120c1e', eye: '#70d0ff', shard: '#60b0ff' }][v],
  parts(L) {
    const dark = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'void' }, x), net => net.each((f, u, v, F, x, y) => { const c = net.get(x, y); if (c[0] + c[1] + c[2] > 300) net.lit(x, y, c); return null; }));
    return [
      ...biped({ lw: 2, lh: 30, aw: 2, ah: 30, leg: dark({}), arm: dark({}), body: dark({}),
        head: dark({}, net => { net.crect('nz', 0, 3, 6, 1, hex('#05030a')); eyes(net, 'nz', { y: 4, w: 3, h: 1, sep: 0, style: 'glow', iris: L.eye }); net.crect('nz', 0, 6, 2, 1, hex('#05030a')); }) }).map(p => p.n === 'head' ? Object.assign(p, { box: [8, 7, 8], off: [0, 3.5, 0] }) : p),
      ...[0, 1, 2].map(i => part('shard' + i, 'head', [(i - 1) * 3.5, 10 + (i % 2), 0], [1, 3, 1], [0, 1.5, 0], P({ c: L.shard, kind: 'smooth', glow: true }), { role: 'float', ph: i * 2 })),
    ];
  },
});

// ---------- realm fliers ----------
def('cinder_imp', {
  variants: 2, scale: 2.8, fly: true, wingFlap: true,
  look: v => [{ skin: '#d8602a', dark: '#5a1a10', eye: '#fff0a0', belly: '#ffb050' }, { skin: '#c84a20', dark: '#3a1008', eye: '#ffe080', belly: '#ff9030' }][v],
  parts(L) {
    const skin = (x, $a) => Pa($a, Object.assign({ c: L.skin, kind: 'skin', belly: L.belly }, x));
    return [
      part('body', null, [0, 8, 0], [6, 7, 4], [0, 3.5, 0], skin({}, net => net.each((f, u, v, F, x, y) => f === 'nz' && v > 2 ? (net.lit(x, y, hex(L.belly)), hex(L.belly)) : null)), { role: 'body' }),
      part('head', null, [0, 15, 0], [8, 8, 8], [0, 4, 0], skin({ belly: null }, net => {
        net.rect('nz', 1, 2, 2, 1, hex(L.dark)); net.rect('nz', 5, 2, 2, 1, hex(L.dark)); net.fp('nz', 3, 3, hex(L.dark)); net.fp('nz', 4, 3, hex(L.dark));   // a knotted brow
        eyes(net, 'nz', { y: 3, w: 2, h: 2, sep: 2, style: 'glow', iris: L.eye, pupil: '#ff2000' });
        net.rect('nz', 2, 6, 4, 1, hex('#3a0a04')); net.fp('nz', 2, 7, hex('#f0e0b0')); net.fp('nz', 5, 7, hex('#f0e0b0'));   // a sneer: a dark mouth, two fangs down
      }), { role: 'head' }),
      part('hornR', 'head', [-3, 8, -1], [1.5, 4, 1.5], [0, 2, 0], P({ c: L.dark, kind: 'bone' }), { rot: [0.3, 0, 0.35] }),
      part('hornL', 'head', [3, 8, -1], [1.5, 4, 1.5], [0, 2, 0], P({ c: L.dark, kind: 'bone' }), { rot: [0.3, 0, -0.35] }),
      part('armR', null, [-4, 14, 0], [2, 6, 2], [0, -3, 0], skin({ belly: null }), { role: 'arm', ph: Math.PI }),
      part('armL', null, [4, 14, 0], [2, 6, 2], [0, -3, 0], skin({ belly: null }), { role: 'arm', ph: 0 }),
      part('legR', null, [-1.5, 8, 0], [2, 5, 2], [0, -2.5, 0], skin({ belly: null }), { role: 'leg', ph: 0, rot: [0.3, 0, 0] }),
      part('legL', null, [1.5, 8, 0], [2, 5, 2], [0, -2.5, 0], skin({ belly: null }), { role: 'leg', ph: Math.PI, rot: [0.3, 0, 0] }),
      part('wingR', null, [-2, 13, 2], [8, 6, 1], [-4, 1, 0], P({ c: L.dark, kind: 'skin' }, net => { for (const f of ['nz', 'pz']) { const F = net.f[f]; for (let u = 0; u < F.w; u++) for (let v = F.h - 1 - (u % 3 === 0 ? 2 : 0); v < F.h; v++) net.fp(f, u, v, T); } }), { role: 'wing', side: -1 }),
      part('wingL', null, [2, 13, 2], [8, 6, 1], [4, 1, 0], P({ c: L.dark, kind: 'skin' }, net => { for (const f of ['nz', 'pz']) { const F = net.f[f]; for (let u = 0; u < F.w; u++) for (let v = F.h - 1 - (u % 3 === 0 ? 2 : 0); v < F.h; v++) net.fp(f, u, v, T); } }), { role: 'wing', side: 1 }),
      part('tail', null, [0, 9, 2], [1, 1, 8], [0, 0, 4], skin({ belly: null }), { role: 'tail', rot: [0.5, 0, 0] }),
      part('spade', 'tail', [0, 0, 8], [3, 1, 2], [0, 0, 1], P({ c: L.dark, kind: 'skin' })),
    ];
  },
});
def('lampwraith', {   // blaze role: a lantern head over a turning ring of glowing rods
  variants: 1, fly: true, rods: true,
  look: () => ({}),
  parts() {
    const brass = P({ c: '#d89a30', kind: 'metal' }, net => net.each((f, u, v, F, x, y) => (u === 0 || v === 0 || u === F.w - 1 || v === F.h - 1) ? null : (f !== 'py' && f !== 'ny' && (u + v) % 2 === 0 ? (net.lit(x, y, hex('#ffd060')), hex('#ffd060')) : null)));
    const ps = [
      part('head', null, [0, 21, 0], [8, 8, 8], [0, 2, 0], all(brass, net => { net.crect('nz', 0, 3, 6, 1, hex('#3a1a08')); net.mirror('nz', 1.5, 3, 1, 1, hex('#fff6c0'), true); }), { role: 'head' }),
      part('lamp', null, [0, 15, 0], [3, 3, 3], [0, 0, 0], P({ c: '#fff0a0', kind: 'smooth', glow: true }), { role: 'body' }),
      pivot('ring', null, [0, 12, 0], { role: 'spin' }),
    ];
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; ps.push(part('rod' + k, 'ring', [Math.cos(a) * 7, (k % 2) * 4, Math.sin(a) * 7], [2, 8, 2], [0, 0, 0], P({ c: k % 2 ? '#c8781e' : '#f0b040', kind: 'fire', glow: true, glowK: 0.45 }), { role: 'rod' })); }
    return ps;
  },
});
def('hushwing', {   // night flyer: a manta-bat with lit eyes
  variants: 1, fly: true, wingFlap: true,
  look: () => ({ c: '#3a4a7a', mem: '#5a6aa0', eye: '#80ff60' }),
  parts(L) {
    const skin = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'scale', belly: shade(hex(L.c), 0.8) }, x));
    const mem = P({ c: L.mem, kind: 'smooth', stripes: { c: L.c, every: 3, w: 1 } });
    return [
      part('body', null, [0, 3, 0], [5, 3, 9], [0, 0, 0], skin({}), { role: 'body' }),
      part('head', null, [0, 3.5, -4.5], [7, 3, 5], [0, 0, -2.5], skin({}, net => { eyes(net, 'nz', { y: 1, w: 2, h: 1, sep: 1, style: 'glow', iris: L.eye }); }), { role: 'head' }),
      part('wingR', null, [-2.5, 4, 0], [7, 1, 8], [-3.5, 0, 0], mem, { role: 'wing', side: -1 }),
      part('wingR2', 'wingR', [-7, 0, 0], [7, 1, 6], [-3.5, 0, 0.5], mem, { role: 'wing2', side: -1 }),
      part('wingL', null, [2.5, 4, 0], [7, 1, 8], [3.5, 0, 0], mem, { role: 'wing', side: 1 }),
      part('wingL2', 'wingL', [7, 0, 0], [7, 1, 6], [3.5, 0, 0.5], mem, { role: 'wing2', side: 1 }),
      part('tail', null, [0, 3, 4.5], [3, 2, 6], [0, 0, 3], skin({}), { role: 'tail' }),
      part('tail2', 'tail', [0, 0, 6], [1, 1, 6], [0, 0, 3], skin({}), {}),
    ];
  },
});
def('stone_mite', {
  variants: 1, crawl: true,
  look: () => ({ c: '#8a8f99' }),
  parts(L) {
    const sh = P({ c: L.c, kind: 'stone', belly: '#6a6e76' });
    const ps = [part('head', null, [0, 1.5, -3], [3, 2, 2], [0, 0, -1], P({ c: '#7a7f89', kind: 'stone' }, net => { net.mirror('nz', 0.5, 0, 1, 1, hex('#202020')); }), { role: 'head' }),
      part('antR', 'head', [-1, 1, -2], [1, 1, 3], [0, 0, -1.5], sh, { rot: [0.3, 0.4, 0] }), part('antL', 'head', [1, 1, -2], [1, 1, 3], [0, 0, -1.5], sh, { rot: [0.3, -0.4, 0] }),
      part('body', null, [0, 2, -1], [5, 4, 3], [0, 0, 0], sh, { role: 'body' })];
    let prev = 'body';
    for (const [k, w, h] of [[1, 6, 4], [2, 5, 3], [3, 3, 2]]) { ps.push(part('seg' + k, prev, [0, -0.5, 1.5], [w, h, 3], [0, 0, 1.5], sh, { role: 'seg', ph: k })); prev = 'seg' + k; }
    for (const z of [-1, 0.5, 2]) for (const s of [-1, 1]) ps.push(part('leg' + z + s, null, [s * 2.5, 1, z], [1, 1, 1], [0, -0.5, 0], sh, { role: 'leg', ph: z + (s > 0 ? Math.PI : 0) }));
    return ps;
  },
});
def('ash_strider', {
  variants: 1, hairSway: true,
  look: () => ({ c: '#9a3a2a', hair: '#5a1a10' }),
  parts(L) {
    const ps = [
      part('legR', null, [-3.5, 14, 0], [3, 14, 3], [0, -7, 0], P({ c: '#5a2a2a', kind: 'skin' }, feet('#2a1010', 1)), { role: 'leg', ph: 0 }),
      part('legL', null, [3.5, 14, 0], [3, 14, 3], [0, -7, 0], P({ c: '#5a2a2a', kind: 'skin' }, feet('#2a1010', 1)), { role: 'leg', ph: Math.PI }),
      part('body', null, [0, 19, 0], [14, 10, 14], [0, 0, 0], P({ c: L.c, kind: 'rot' }, net => { net.crect('nz', 0, 2, 8, 1, hex('#5a1a10')); eyes(net, 'nz', { y: 3, w: 2, h: 2, sep: 4, white: '#e8d8c0', iris: '#2a0a08' }); net.crect('nz', 0, 7, 4, 1, hex('#3a0a08')); net.mirror('nz', 2.5, 8, 1, 1, hex('#3a0a08')); }), { role: 'body' }),
      pivot('head', null, [0, 19, -7], { role: 'head' }),
    ];
    for (let k = 0; k < 6; k++) ps.push(part('hair' + k, 'body', [-5 + k * 2, 5, (k % 2) * 3 - 1.5], [1, 6, 1], [0, 3, 0], P({ c: L.hair, kind: 'shag' }), { role: 'hair', ph: k }));
    return ps;
  },
});
def('pale_shell', {   // turret box: the lid lifts (src/mobs/realm.js sets lid.position.y)
  variants: 1,
  look: () => ({ c: '#a898c0', lid: '#b8a8d0' }),
  parts(L) {
    const shell = c => P({ c, kind: 'stone', belly: shade(hex(c), 0.8) }, net => band(net, 0, 1, shade(hex(c), 1.15)));
    return [
      part('base', null, [0, 4, 0], [16, 8, 16], [0, 0, 0], shell(L.c), { role: 'body' }),
      part('lid', null, [0, 8, 0], [16, 8, 16], [0, 0, 0], shell(L.lid)),
      part('head', null, [0, 8, 0], [6, 6, 6], [0, 0, 0], P({ c: '#e8e0a0', kind: 'smooth' }, net => { net.mirror('nz', 1, 2, 1, 2, hex('#2a2a1a')); }), { role: 'head' }),
    ];
  },
});
def('listener', {   // the deep blind hunter: no eyes, a lit heart, horns that hear
  variants: 1, scale: 1.1,
  look: () => ({ c: '#0a3a4a', d: '#062430', glow: '#40e0e0' }),
  parts(L) {
    const hide = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'rot', belly: L.d }, x));
    const ps = biped({ lw: 6, lh: 13, bw: 14, bh: 18, bd: 8, aw: 5, ah: 20, hw: 12, hh: 12, hd: 10,
      leg: hide({}), arm: hide({}),
      body: hide({}, net => { const g = hex(L.glow); for (const v of [3, 6, 9]) net.crect('nz', 0, v, 10, 1, shade(g, 0.4)); net.crect('nz', 0, 5, 3, 3, g, true); }),
      head: hide({}, net => { net.crect('nz', 0, 7, 8, 3, hex('#041418')); for (let u = 3; u < 9; u += 2) net.fp('nz', u, 7, hex('#c8f0f0'), true); }) });
    ps.push(part('hornR', 'head', [-6, 9, 0], [1, 7, 5], [-0.5, 3.5, 0], P({ c: L.glow, kind: 'smooth', glow: true }), { role: 'ear', side: -1, rot: [0, 0, 0.3] }));
    ps.push(part('hornL', 'head', [6, 9, 0], [1, 7, 5], [0.5, 3.5, 0], P({ c: L.glow, kind: 'smooth', glow: true }), { role: 'ear', side: 1, rot: [0, 0, -0.3] }));
    return ps;
  },
});
def('gale_wisp', {
  variants: 1, fly: true, rings: true,
  look: () => ({}),
  parts() {
    const wind = (a) => P({ c: '#e0f4ff', kind: 'gel', alpha: a, stripes: { c: '#a8d8ff', every: 3, w: 1 } });
    return [
      part('body', null, [0, 23, 0], [8, 8, 8], [0, 0, 0], P({ c: '#c8e8ff', kind: 'gel', alpha: 220 }, net => { net.mirror('nz', 1.5, 3, 2, 1, hex('#2a5a9a'), true); }), { role: 'head', mat: 'glass' }),
      ...[0, 1, 2].map(k => part('ring' + k, null, [0, 16 - k * 5, 0], [10 - k * 3, 2, 10 - k * 3], [0, 0, 0], wind(150), { role: 'spin', ph: k, mat: 'glass' })),
    ];
  },
  post(m) { m.body = m.meshes.body; },
});
function sentinel(id, o) {
  def(id, {
    variants: 1, scale: o.scale, swim: true,
    look: () => o,
    parts(L) {
      const sh = P({ c: L.c, kind: 'scale', belly: shade(hex(L.c), 0.85) }, net => { for (const f of ['px', 'nx', 'pz']) net.rect(f, 2, 2, net.f[f].w - 4, net.f[f].h - 4, shade(hex(L.c), 0.9)); });
      const ps = [
        part('body', null, [0, 6.5, 0], [12, 12, 12], [0, 0, 0], sh, { role: 'body' }),
        part('head', null, [0, 6.5, -6], [4, 4, 1], [0, 0, -0.5], P({ c: '#f0f0d0', kind: 'smooth' }, net => { net.crect('nz', 0, 1, 2, 2, hex('#a83a2a'), true); net.crect('nz', 0, 1, 1, 1, hex('#1a0a08')); }), { role: 'head' }),
        part('tail', null, [0, 6.5, 6], [6, 6, 8], [0, 0, 4], sh, { role: 'tail' }),
        part('tail2', 'tail', [0, 0, 8], [4, 4, 6], [0, 0, 3], sh, { role: 'tail' }),
        part('fluke', 'tail2', [0, 0, 6], [1, 7, 5], [0, 0, 2.5], P({ c: o.fin, kind: 'smooth' })),
      ];
      for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [1, 1, -1], [-1, 1, -1], [1, -1, 1], [-1, -1, 1]]) ps.push(part(`sp${x}${y}${z}`, 'body', [x * 6, y * 6, z * 4], [2, 2, 2], [x, y, 0], P({ c: '#e8d8a0', kind: 'bone', tip: { c: '#8a6a3a', frac: 0.5 } }), { role: 'spike' }));
      return ps;
    },
  });
}
sentinel('tide_sentinel', { c: '#5a9a8a', fin: '#d88a40', scale: 1 });
sentinel('elder_sentinel', { c: '#c8c0b0', fin: '#7a6a8a', scale: 2.3 });

// ---------- realm beasts ----------
function boar(id, o) {
  def(id, {
    variants: o.looks.length, scale: o.scale, earTwitch: true,
    look: v => o.looks[v],
    parts(L) {
      const hide = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: o.kind || 'shag', belly: shade(hex(L.c), 0.85), patches: L.rot ? { c: L.rot, n: 4, size: 2.5 } : null }, x));
      return [
        ...legs4({ lw: o.lw, lh: o.leg, bw: o.bw, bl: o.bl, ix: 0, iz: 1, paint: hide({}, feet('#2a1a14', 2)) }),
        part('body', null, [0, o.leg + o.bh / 2 - 1, 0], [o.bw, o.bh, o.bl], [0, 0, 0], hide({}), { role: 'body' }),
        part('mane', null, [0, o.leg + o.bh - 1, -2], [2, Math.max(2, Math.round(o.bh * 0.3)), o.bl * 0.7], [0, Math.max(2, Math.round(o.bh * 0.3)) / 2 - 0.5, 0], P({ c: L.mane, kind: 'shag' })),
        part('head', null, [0, o.leg + o.bh * 0.6, -o.bl / 2], [o.hw, o.hh, o.hd], [0, 0, -o.hd / 2], hide({}, net => {
          eyes(net, 'nz', { y: 2, w: 2, h: 1, sep: o.hw - 6, style: L.glowEye ? 'glow' : 'dot', iris: L.eye, pupil: L.eye });
          net.crect('nz', 0, net.H - 4, 6, 3, hex(L.snout)); net.mirror('nz', 1, net.H - 3, 1, 1, hex('#1a0a08'));
        }), { role: 'head', rot: [-0.25, 0, 0] }),
        part('tuskR', 'head', [-o.hw / 2 + 1, -o.hh / 2 + 1, -o.hd], [1, o.tusk, 1], [0, o.tusk / 2, 0], P({ c: L.tusk, kind: 'bone' })),
        part('tuskL', 'head', [o.hw / 2 - 1, -o.hh / 2 + 1, -o.hd], [1, o.tusk, 1], [0, o.tusk / 2, 0], P({ c: L.tusk, kind: 'bone' })),
        ...(o.horns ? [part('hornR', 'head', [-o.hw / 2, o.hh / 4, -o.hd / 2], [3, 3, 3], [-1.5, 0, 0], P({ c: L.tusk, kind: 'bone' }), {}), part('hornR2', 'hornR', [-3, 0, 0], [2, 6, 2], [0, 3, 0], P({ c: L.tusk, kind: 'bone', tip: { c: '#6a6050', frac: 0.3 } }), { rot: [-0.3, 0, 0.3] }),
          part('hornL', 'head', [o.hw / 2, o.hh / 4, -o.hd / 2], [3, 3, 3], [1.5, 0, 0], P({ c: L.tusk, kind: 'bone' }), {}), part('hornL2', 'hornL', [3, 0, 0], [2, 6, 2], [0, 3, 0], P({ c: L.tusk, kind: 'bone', tip: { c: '#6a6050', frac: 0.3 } }), { rot: [-0.3, 0, -0.3] })] : [
          part('earR', 'head', [-o.hw / 2, o.hh / 2 - 1, -2], [4, 1, 3], [-2, 0, 0], hide({}), { role: 'ear', rot: [0, 0, 0.4], side: -1 }),
          part('earL', 'head', [o.hw / 2, o.hh / 2 - 1, -2], [4, 1, 3], [2, 0, 0], hide({}), { role: 'ear', rot: [0, 0, -0.4], side: 1 })]),
        part('tail', null, [0, o.leg + o.bh - 2, o.bl / 2], [1, 5, 1], [0, -2.5, 0.5], hide({}), { role: 'tail', rot: [-0.2, 0, 0] }),
      ];
    },
  });
}
boar('cinder_boar', { leg: 8, lw: 5, bw: 16, bh: 14, bl: 20, hw: 12, hh: 10, hd: 12, tusk: 4, looks: [{ c: '#a0604a', mane: '#b8642a', snout: '#d8907a', tusk: '#f0e0c0', eye: '#ff6020', glowEye: true }, { c: '#8a4a3a', mane: '#c8782a', snout: '#c87a68', tusk: '#f0e0c0', eye: '#ff7a20', glowEye: true }] });
boar('greyed_boar', { leg: 8, lw: 5, bw: 16, bh: 14, bl: 20, hw: 12, hh: 10, hd: 12, tusk: 4, kind: 'rot', looks: [{ c: '#b8a8a0', rot: '#7a9a6a', mane: '#d8d0c0', snout: '#a8988e', tusk: '#f0f0e0', eye: '#e8f0d8', glowEye: true }] });
boar('wild_boar', { leg: 5, lw: 3, bw: 9, bh: 8, bl: 14, hw: 7, hh: 6, hd: 6, tusk: 2, looks: [{ c: '#4a3428', mane: '#2a1c14', snout: '#6a4a3a', tusk: '#e8e0c8', eye: '#101010' }, { c: '#5a4434', mane: '#3a2a1c', snout: '#7a5a48', tusk: '#e8e0c8', eye: '#101010' }, { c: '#3a2e28', mane: '#1a1410', snout: '#5a443a', tusk: '#f0e8d0', eye: '#101010' }] });
boar('ironhorn', { scale: 1.1, leg: 14, lw: 7, bw: 22, bh: 18, bl: 30, hw: 14, hh: 14, hd: 14, tusk: 3, horns: true, kind: 'hide', looks: [{ c: '#5a5a5a', mane: '#2a2a2a', snout: '#3a3434', tusk: '#d8d0b8', eye: '#ff3020', glowEye: true }] });

// ---------- the deep and the burrows ----------
def('deep_stalker', {   // tall, gaunt, blind: a pale seam of a mouth, arms that hang to the knee
  variants: 1, scale: 1.15,
  look: () => ({ c: '#2a2e34', d: '#1a1e24', mouth: '#a8d8d0' }),
  parts(L) {
    const hide = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'rot', belly: L.d }, x));
    const ps = biped({ lw: 3, lh: 15, bw: 7, bh: 13, bd: 4, aw: 2, ah: 19, hw: 7, hh: 9, hd: 7, leg: hide({}), arm: hide({}, net => band(net, -3, 3, '#14181c')),
      body: hide({}, net => { for (let v = 2; v < 9; v += 2) net.crect('nz', 0, v, 5, 1, hex(L.d)); }),
      head: hide({}, net => { net.crect('nz', 0, 4, 1, 4, hex(L.mouth), hex(L.mouth)); net.mirror('nz', 1.5, 3, 1, 1, hex('#0e1014')); }) });
    ps.find(p => p.n === 'head').rot = [0.25, 0, 0];
    return ps;
  },
});
def('burrower', {   // a stone-grey digger: spade claws, a pink snout, pin eyes
  variants: 2,
  look: v => [{ c: '#7a6a5a', claw: '#e8e0c8', snout: '#d89090' }, { c: '#5a5450', claw: '#d8d0b8', snout: '#c88888' }][v],
  parts(L) {
    const fur = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'fur', belly: shade(hex(L.c), 0.8) }, x));
    return [
      ...legs4({ lw: 2, lh: 3, bw: 8, bl: 12, ix: 0, iz: 1.5, paint: fur({}) }),
      part('body', null, [0, 5, 0.5], [8, 6, 12], [0, 0, 0], fur({ stripes: { c: shade(hex(L.c), 0.85), every: 3, w: 1, top: true } }), { role: 'body' }),
      part('head', null, [0, 5, -5.5], [6, 5, 5], [0, 0, -2.5], fur({}, net => { net.mirror('nz', 1.5, 1, 1, 1, hex('#f0d060'), true); }), { role: 'head' }),
      part('snout', 'head', [0, -1, -5], [3, 2, 2], [0, 0, -1], P({ c: L.snout, kind: 'skin' }, net => net.mirror('nz', 0.5, 0, 1, 1, hex('#5a2a2a')))),
      part('tuskR', 'head', [-2, -2, -4.5], [1, 2, 1], [0, -0.5, 0], P({ c: L.claw, kind: 'bone' })), part('tuskL', 'head', [2, -2, -4.5], [1, 2, 1], [0, -0.5, 0], P({ c: L.claw, kind: 'bone' })),
      part('clawR', null, [-4.5, 3, -4], [3, 1, 4], [-1, -1, -1], P({ c: L.claw, kind: 'bone' }), { role: 'arm', ph: 0, side: -1, rot: [0, 0.3, 0.2] }),
      part('clawL', null, [4.5, 3, -4], [3, 1, 4], [1, -1, -1], P({ c: L.claw, kind: 'bone' }), { role: 'arm', ph: Math.PI, side: 1, rot: [0, -0.3, -0.2] }),
      part('tail', null, [0, 5, 6.5], [1, 1, 3], [0, 0, 1.5], fur({}), { role: 'tail' }),
    ];
  },
});
// the bone rider: a skeleton on a skeletal horse (one model; the rider sits, the horse walks)
def('bone_rider', {
  variants: 1,
  look: () => ({ bone: '#d8d4c4', dark: '#2a2622', eye: '#202020' }),
  parts(L) {
    const bone = (x, $a) => Pa($a, Object.assign({ c: L.bone, kind: 'bone' }, x));
    const ribs = net => { for (const f of ['px', 'nx']) for (let u = 1; u < net.f[f].w - 1; u += 2) net.rect(f, u, 1, 1, net.f[f].h - 3, T); net.rect('ny', 0, 0, net.W, net.D, T); };
    const horse = [
      ...legs4({ lw: 3, lh: 15, bw: 10, bl: 22, ix: 0, iz: 1.5, paint: bone({}, feet('#8a8478', 1)) }),
      part('hbody', null, [0, 19.5, 0], [10, 10, 22], [0, 0, 0], bone({}, ribs), {}),
      part('spine', null, [0, 25, 0], [2, 1, 22], [0, 0, 0], bone({})),
      part('neck', null, [0, 23, -10], [4, 12, 5], [0, 6, 0], bone({}, ribs), { rot: [-0.7, 0, 0] }),
      part('hhead', 'neck', [0, 12, -0.5], [5, 5, 11], [0, 0, -4], bone({}, net => { net.rect('px', 7, 1, 2, 2, hex(L.dark)); net.rect('nx', 2, 1, 2, 2, hex(L.dark)); net.crect('nz', 0, 3, 3, 1, hex(L.dark)); }), { rot: [0.3, 0, 0] }),
      part('htail', null, [0, 23, 11], [1, 9, 1], [0, -4.5, 0.5], bone({}), { role: 'tail', rot: [-0.4, 0, 0] }),
      pivot('seat', null, [0, 24.5, 1]),
    ];
    const rider = biped({ aw: 2, lw: 2, leg: bone({}), arm: bone({}), body: bone({}, net => { for (const f of ['nz', 'pz']) for (let v = 2; v < 9; v += 2) net.rect(f, 0, v, net.f[f].w, 1, T); }),
      head: bone({}, net => { eyes(net, 'nz', { y: 3, w: 2, h: 2, sep: 2, style: 'socket', white: '#14110e', iris: '#ff5020', glow: true }); for (let u = 1; u < 7; u++) net.fp('nz', u, 7, u % 2 ? hex('#14110e') : hex(L.bone)); }) });
    for (const p of rider) { p.p = 'seat'; p.at = [p.at[0], p.at[1] - 12, p.at[2]]; if (p.role === 'leg') { p.role = null; p.rot = [-1.35, 0, p.at[0] < 0 ? 0.35 : -0.35]; } }
    rider.push(part('bow', 'armL', [0, -8, -1.5], [1, 12, 1], [0, 0, -1], P({ c: '#5a4432', kind: 'bark' })));
    return [...horse, ...rider];
  },
});

// ---------- the wild: deer, songbirds, owls, fireflies ----------
def('fallow_deer', {   // spotted coats; bucks carry branched antlers (shown by look)
  variants: 4, grazes: true, earTwitch: true,
  look: v => [{ c: '#a86a38', spots: '#f0e0c0', buck: true }, { c: '#a86a38', spots: '#f0e0c0' }, { c: '#8a4a2a', buck: true }, { c: '#c8a878', spots: '#f4ecd8' }][v],
  parts(L) {
    const fur = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'fur', belly: '#f0e8d8', bellyAt: 0.8, spots: L.spots ? { c: L.spots, n: 14, size: 0.7 } : null }, x));
    const antler = (n, p, at, box, off, rot) => part(n, p, at, box, off, P({ c: '#d8c8a0', kind: 'bone' }), { rot, show: L2 => !!L2.buck });
    return [
      ...legs4({ lw: 2, lh: 14, bw: 7, bl: 15, ix: 0, iz: 1, paint: fur({ spots: null, belly: null }, feet('#2a2018', 1)) }),
      part('body', null, [0, 18, 0], [8, 8, 15], [0, 0, 0], fur({}), { role: 'body' }),
      part('neck', null, [0, 20, -6], [3, 9, 4], [0, 4.5, 0], fur({ spots: null }), { role: 'neck', rot: [-0.45, 0, 0] }),
      part('head', 'neck', [0, 9, 0], [4, 4, 7], [0, 0, -2.5], fur({ spots: null, belly: null }, net => { sideEyes(net, { v: 1, inset: 2, c: '#101010', glint: '#ffffff' }); net.crect('nz', 0, 2, 2, 1, hex('#1a1210')); }), { role: 'head', rot: [0.35, 0, 0] }),
      part('earR', 'head', [-2, 2, 0], [3, 1, 2], [-1.5, 0, 0], fur({ spots: null }), { role: 'ear', rot: [0, 0, 0.35], side: -1 }),
      part('earL', 'head', [2, 2, 0], [3, 1, 2], [1.5, 0, 0], fur({ spots: null }), { role: 'ear', rot: [0, 0, -0.35], side: 1 }),
      antler('antR', 'head', [-1, 2, 0.5], [1, 5, 1], [0, 2.5, 0], [0.3, 0, 0.35]), antler('antR2', 'antR', [0, 3, 0], [1, 3, 1], [0, 1.5, 0], [-0.7, 0, 0]), antler('antR3', 'antR', [0, 5, 0], [1, 3, 1], [0, 1.5, 0], [0.2, 0, 0.5]),
      antler('antL', 'head', [1, 2, 0.5], [1, 5, 1], [0, 2.5, 0], [0.3, 0, -0.35]), antler('antL2', 'antL', [0, 3, 0], [1, 3, 1], [0, 1.5, 0], [-0.7, 0, 0]), antler('antL3', 'antL', [0, 5, 0], [1, 3, 1], [0, 1.5, 0], [0.2, 0, -0.5]),
      part('tail', null, [0, 21, 7.5], [2, 3, 1], [0, -1, 0.5], P({ c: '#f4f0e8', kind: 'fur', back: '#2a2018', backAt: 0.3 }), { role: 'tail', rot: [-0.2, 0, 0] }),
    ];
  },
});
function bird(id, o) {
  def(id, {
    variants: o.looks.length, scale: o.scale, fly: true, wingFlap: true, peck: true,
    look: v => o.looks[v],
    parts(L) {
      const fe = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'feather', front: L.breast, belly: L.belly }, x));
      return [
        part('legR', null, [-1, 2, 0.5], [1, 2, 1], [0, -1, 0], P({ c: L.leg || '#c89040', kind: 'skin' }), { role: 'leg', ph: 0 }),
        part('legL', null, [1, 2, 0.5], [1, 2, 1], [0, -1, 0], P({ c: L.leg || '#c89040', kind: 'skin' }), { role: 'leg', ph: Math.PI }),
        part('body', null, [0, 2 + o.bh / 2, 0.5], [o.bw, o.bh, o.bl], [0, 0, 0], fe({}), { role: 'body', rot: [o.upright || 0, 0, 0] }),
        part('head', null, [0, 2 + o.bh - 0.5, -o.bl / 2 + 1], [o.hw, o.hh, o.hd], [0, o.hh / 2 - 0.5, -o.hd / 2 + 0.5], fe({ front: L.face, belly: null }, net => {
          if (o.owl) { net.rect('nz', 0, 0, net.W, net.H, hex(L.face)); edge(net, 'nz', L.c, 'lrt'); net.mirror('nz', 1, 1, 1, 2, hex('#14100c')); net.crect('nz', 0, 3, 1, 1, hex('#c8a060')); }
          else { sideEyes(net, { v: 1, inset: 1, c: '#101010', glint: '#ffffff' }); eyes(net, 'nz', { y: 1, w: 1, h: 1, sep: net.W - 2, style: 'dot', pupil: '#101010' }); }
        }), { role: 'head' }),
        ...(o.owl ? [] : [part('beak', 'head', [0, o.hh / 2 - 0.5, -o.hd + 0.5], [1, 1, 2], [0, 0, -1], P({ c: L.beak || '#e0a030', kind: 'smooth' }))]),
        part('wingR', null, [-o.bw / 2, 2 + o.bh - 0.5, 0.5], [1, o.bh - 1, o.bl - 1], [-0.5, -(o.bh - 1) / 2, 0], fe({ front: null, belly: null, c: L.wing || L.c }), { role: 'wing', side: -1 }),
        part('wingL', null, [o.bw / 2, 2 + o.bh - 0.5, 0.5], [1, o.bh - 1, o.bl - 1], [0.5, -(o.bh - 1) / 2, 0], fe({ front: null, belly: null, c: L.wing || L.c }), { role: 'wing', side: 1 }),
        part('tail', null, [0, 2 + o.bh * 0.4, o.bl / 2], [o.bw - 1, 1, 3], [0, 0, 1.5], fe({ front: null, belly: null, c: L.wing || L.c }), { role: 'tail', rot: [-0.3, 0, 0] }),
      ];
    },
  });
}
bird('songbird', { bw: 3, bh: 3, bl: 5, hw: 3, hh: 3, hd: 3, looks: [
  { c: '#8a6a4a', breast: '#e07a3a', belly: '#e8d8c0', wing: '#6a503a' }, { c: '#4a78c8', breast: '#d8a070', belly: '#f0e8e0', wing: '#3a5aa0' },
  { c: '#e8c840', breast: '#f0d860', wing: '#2a2a2a', face: '#2a2a2a' }, { c: '#9a7a5a', breast: '#c8b090', wing: '#6a5038', face: '#5a4a3a' }, { c: '#c83a2a', breast: '#d84a3a', wing: '#9a2a20', face: '#2a1a18', beak: '#f0a040' },
] });
bird('barn_owl', { owl: true, upright: -0.6, bw: 5, bh: 6, bl: 5, hw: 6, hh: 5, hd: 5, looks: [{ c: '#c8a070', face: '#f4ece0', belly: '#f0e8d8', wing: '#b08858' }, { c: '#7a5a3a', face: '#c8a880', belly: '#b89870', wing: '#5a4028' }] });
def('firefly', {
  variants: 2, fly: true, wingBuzz: true,
  look: v => [{ glow: '#e8ff80' }, { glow: '#ffd860' }][v],
  parts(L) {
    return [
      part('body', null, [0, 2, 0], [1, 1, 2], [0, 0, 0], P({ c: '#2a2418', kind: 'smooth' }), { role: 'body' }),
      part('lamp', 'body', [0, 0, 1.5], [1.5, 1.5, 1.5], [0, 0, 0], P({ c: L.glow, kind: 'smooth', glow: true })),
      pivot('head', null, [0, 2, -1], { role: 'head' }),
      part('wingR', null, [0, 2.5, 0], [2, 1, 1], [-1, 0, 0], P({ c: '#f0f4ff', kind: 'gel', alpha: 140 }), { role: 'wing', mat: 'glass', side: -1 }),
      part('wingL', null, [0, 2.5, 0], [2, 1, 1], [1, 0, 0], P({ c: '#f0f4ff', kind: 'gel', alpha: 140 }), { role: 'wing', mat: 'glass', side: 1 }),
    ];
  },
});

// ---------- bosses ----------
def('ashen_triad', {
  variants: 1, fly: true,
  look: () => ({ bone: '#3a3632', ember: '#ff5020' }),
  parts(L) {
    const bone = P({ c: L.bone, kind: 'bone' }, net => net.each((f, u, v, F, x, y) => ((x * 5 + y * 3) % 13 === 0) ? (net.lit(x, y, hex('#ff7a30')), hex('#ff7a30')) : null));
    const skull = all(bone, net => { eyes(net, 'nz', { y: Math.floor(net.H / 3), w: Math.max(1, Math.floor(net.W / 4)), h: Math.max(1, Math.floor(net.H / 5)), sep: Math.max(1, Math.floor(net.W / 6)), style: 'glow', iris: '#ffd060', pupil: '#ff5020' }); net.crect('nz', 0, net.H - 2, Math.floor(net.W / 2), 1, hex('#14100e')); });
    return [
      part('spine', null, [0, 19, 0], [4, 20, 4], [0, 0, 0], bone, { role: 'body' }),
      part('ribs', null, [0, 33, 0], [16, 4, 6], [0, 0, 0], bone),
      part('ribs2', null, [0, 27, 0], [12, 3, 6], [0, 0, 0], bone),
      part('head', null, [0, 44, 0], [9, 9, 9], [0, 0, 0], skull, { role: 'head' }),
      part('headR', null, [-13, 40, 0], [6, 6, 6], [0, 0, 0], skull, { role: 'head2' }),
      part('headL', null, [13, 40, 0], [6, 6, 6], [0, 0, 0], skull, { role: 'head2' }),
    ];
  },
  post(m) { m.heads = [m.parts.head, m.parts.headR, m.parts.headL]; },
});
def('hollow_warden', {
  variants: 1, fly: true, wingFlap: true, scale: 1.3,
  look: () => ({ c: '#201830', mem: '#3a2858', eye: '#b060ff' }),
  parts(L) {
    const hide = P({ c: L.c, kind: 'scale', belly: '#2a2040' });
    const mem = P({ c: L.mem, kind: 'smooth', stripes: { c: '#22183a', every: 6, w: 1 } }, net => { for (const f of ['py', 'ny']) { const F = net.f[f]; for (let u = 0; u < F.w; u++) if (u % 6 === 0) for (let v = 0; v < F.h; v++) net.fp(f, u, v, hex('#140e22')); } });
    return [
      part('body', null, [0, 32, 0], [16, 24, 10], [0, 0, 0], hide, { role: 'body' }),
      part('core', 'body', [0, 0, -5.5], [6, 6, 1], [0, 0, 0], P({ c: '#ffb040', kind: 'fire', glow: true })),
      part('head', null, [0, 51, 0], [14, 14, 14], [0, 6.4, 0], P({ c: '#2a2038', kind: 'scale' }, net => { net.rect('nz', 1, 4, 5, 1, hex('#0a0614')); net.rect('nz', 8, 4, 5, 1, hex('#0a0614')); eyes(net, 'nz', { y: 5, w: 3, h: 2, sep: 4, style: 'glow', iris: L.eye, pupil: '#ffffff' }); net.crect('nz', 0, 10, 10, 1, hex('#0a0614')); for (let u = 3; u < 11; u += 2) net.fp('nz', u, 11, hex('#c8c0d8')); }), { role: 'head' }),
      part('wingR', null, [-8, 48, 6], [40, 2, 18], [-20, 0, 0], mem, { role: 'wing', side: -1 }),
      part('wingL', null, [8, 48, 6], [40, 2, 18], [20, 0, 0], mem, { role: 'wing', side: 1 }),
      part('tail', null, [0, 22, 4], [6, 6, 14], [0, 0, 7], hide, { role: 'tail', rot: [0.4, 0, 0] }),
    ];
  },
});

export default S;
