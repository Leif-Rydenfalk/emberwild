// Horror looks (README "Horror monsters"): the voidling family stretched taller and thinner (Gaunt, Watcher; the
// Voidling itself stays in monsters.js), the Nightfiend and the ghost. Our own designs.
// Eyes only in the dark (Leif 2026-12-01: "they prefer night where they just have eyes and are very tall in the
// darkness"): the eyes are their own glowing parts, and where the mob's light is low its body is not drawn (sp.anim;
// these models draw on their own, not batched, so a part can hide). A hit, a torch or the moon shows the whole thing.
import { part, P, Pa, biped, eyes, hex, shade, all } from '../kit.js';

const S = {};
const def = (id, o) => (S[id] = Object.assign({ id }, o));
const T = [0, 0, 0, 0];

// body hidden in the dark, the eyes (and shards) stay: shown in daylight or in a torch's light (block light 7+ at its
// head or feet), when hit or dying; a little hysteresis so it never flickers at the edge
export function lightOn(g, e) {
  const w = g?.world; if (!w?.blockLightAt) return 15;
  const day = Math.max(0, Math.min(1, ((g.daylight ?? 1) - 0.2) / 0.5)), h = e.h || 2;
  let best = 0;
  for (const y of [e.pos.y + 0.5, e.pos.y + h * 0.85]) {
    let bl = w.blockLightAt(e.pos.x, y, e.pos.z), sl = w.skyLightAt?.(e.pos.x, y, e.pos.z) ?? -1;
    if (bl < 0 || sl < 0) { bl = Math.max(0, bl); sl = w.skyExposed?.(e.pos.x, y, e.pos.z) ? 15 : 0; }   // a section whose light is not in yet
    best = Math.max(best, bl, sl * day);
  }
  const hl = w.uniforms?.heldLight?.value;   // the torch in your hand shows it within its reach
  if (hl && hl.w > 0) best = Math.max(best, 15 * Math.max(0, 1 - Math.hypot(e.pos.x - hl.x, e.pos.y + h * 0.5 - hl.y, e.pos.z - hl.z) / hl.w));
  return best;
}
export function eyesInDark(e, m, g, show = 7) {
  const U = e.anim || {};
  if (!(U.litT > 0)) { U.litT = 8; U.lv = lightOn(g, e); } else U.litT--;
  const want = !!e.dead || e.hurt > 0 || e.walkPose !== undefined || !g?.world || U.lv >= (U.shown ? show - 1 : show);
  if (U.shown === want) return want;
  U.shown = want;
  for (const n in m.meshes) if (!/^eye|^shard|^maw|^ember/.test(n)) m.meshes[n].visible = want;
  return want;
}
const kin = (id, o) => def(id, {
  variants: 2, shunsLight: true,
  look: v => [{ c: '#120a1e', eye: o.eye || '#d070ff', shard: '#9a50e8' }, { c: '#0c0816', eye: o.eye2 || '#70d0ff', shard: '#5090e0' }][v],
  parts(L) {
    const dark = (x, $a) => Pa($a, Object.assign({ c: L.c, kind: 'void' }, x), net => net.each((f, u, v, F, x, y) => { const c = net.get(x, y); if (c[0] + c[1] + c[2] > 300) net.lit(x, y, c); return null; }));
    const hw = o.hw || 8, hh = o.hh || 8;
    const ps = biped({ lw: 2, lh: o.lh, bw: o.bw || 7, bh: o.bh, bd: 3, aw: 2, ah: o.ah, hw, hh, hd: hw, leg: dark({}), arm: dark({}), body: dark({}, net => { if (o.ribs) for (let v = 2; v < 10; v += 2) net.crect('nz', 0, v, 5, 1, hex('#05030a')); }),
      head: dark({}, net => {
        net.crect('nz', 0, 2, hw - 2, 1, hex('#05030a'));                                      // a brow of nothing
        net.crect('nz', 0, hh - 3, 4, 2, hex('#020104'));                                      // a mouth that is only a hole
        for (let u = 1; u < hw - 1; u += 2) net.fp('nz', u, hh - 3, hex('#3a2a4a'));            // and needle teeth in it
      }) });
    const head = ps.find(p => p.n === 'head');
    // the eye pair: their own glowing parts, a little proud of the face so they read from any side in front
    const ey = hh * 0.45, ez = -hw / 2 - 0.35, sep = o.sep || 1.6;
    for (const s of [-1, 1]) ps.push(part(s < 0 ? 'eyeR' : 'eyeL', 'head', [s * sep, ey, ez], [o.ew || 2, 1, 0.6], [0, 0.5, 0], P({ c: L.eye, kind: 'smooth', glow: true })));
    // arms hang past the knees, long fingers
    for (const a of ['armR', 'armL']) ps.push(part(a + 'claw', a, [0, -o.ah + 2, -0.5], [2, 5, 1], [0, -2.5, 0], P({ c: '#05030a', kind: 'smooth' }, net => net.rect('ny', 0, 0, 2, 1, T))));
    ps.push(...[0, 1, 2, 3, 4].slice(0, o.shards || 3).map(i => part('shard' + i, 'head', [(i - (o.shards || 3) / 2 + 0.5) * 3.2, hh + 2 + (i % 2) * 1.5, 0], [1, 3 + (i % 2), 1], [0, 1.5, 0], P({ c: L.shard, kind: 'smooth', glow: true }), { role: 'float', ph: i * 2 })));
    head.off = [0, hh / 2, 0];
    return ps;
  },
  post(m) { m.noBatch = true; },
  anim(e, m, c) { eyesInDark(e, m, c.g); },
});
// Gaunt: 3.9 tall, ribbed, a longer head
kin('void_gaunt', { lh: 38, bh: 16, ah: 36, hw: 7, hh: 9, ribs: true, shards: 3, eye: '#ff60d0', eye2: '#b0f0ff' });
// Watcher: 5.4 tall, the eyes five blocks up, a crown of five shards
kin('void_watcher', { lh: 52, bh: 20, ah: 50, hw: 8, hh: 10, bw: 8, ribs: true, shards: 5, ew: 2, sep: 1.8, eye: '#f0f0ff', eye2: '#ff3a3a' });
S.void_watcher.scale = 1.02;

// ---------- the Nightfiend: a horned, hunched giant, black-red hide, ember eyes, a lit maw, claws to the knee ----------
def('nightfiend', {
  variants: 2, scale: 1.35,
  look: v => [{ hide: '#1a0c0c', dark: '#0a0404', vein: '#8a1a10', eye: '#ff7a20', horn: '#2a2420' }, { hide: '#140c14', dark: '#080408', vein: '#6a1a5a', eye: '#ff3a1a', horn: '#3a3028' }][v],
  parts(L) {
    const hide = (x, $a) => Pa($a, Object.assign({ c: L.hide, kind: 'hide' }, x), net => net.each((f, u, v, F, x, y) => ((u * 5 + v * 3) % 11 === 0 ? (net.lit(x, y, shade(hex(L.vein), 0.7)), hex(L.vein)) : null)));
    const bone = P({ c: L.horn, kind: 'bone' }, net => net.each((f, u, v) => (v % 3 === 0 ? shade(hex(L.horn), 0.7) : null)));
    const ps = [
      part('legR', null, [-3.5, 20, 0], [5, 20, 5], [0, -10, 0], hide({}, net => net.rect('nz', 0, 15, 5, 5, hex(L.dark))), { role: 'leg', ph: 0, side: -1 }),
      part('legL', null, [3.5, 20, 0], [5, 20, 5], [0, -10, 0], hide({}, net => net.rect('nz', 0, 15, 5, 5, hex(L.dark))), { role: 'leg', ph: Math.PI, side: 1 }),
      part('body', null, [0, 20, 0], [14, 19, 9], [0, 9.5, -1], hide({}, net => { for (let v = 3; v < 15; v += 3) net.crect('nz', 0, v, 8, 1, hex(L.dark)); }), { role: 'body', rot: [0.32, 0, 0] }),
      part('head', 'body', [0, 18, -6], [10, 9, 9], [0, 2, -3], hide({}, net => {
        net.crect('nz', 0, 1, 10, 2, hex(L.dark));                                                       // a heavy brow ridge
        eyes(net, 'nz', { y: 3, w: 2, h: 1, sep: 3, style: 'glow', iris: L.eye, pupil: '#fff0c0' });
        net.crect('nz', 0, 5, 8, 3, hex('#200404'));                                                       // the maw
        for (let u = 1; u < 9; u++) { if (u % 2) net.fp('nz', u, 5, hex('#e8dcc0')); else net.fp('nz', u, 7, hex('#e8dcc0')); }   // teeth up and down
        net.crect('nz', 0, 6, 4, 1, hex('#ff5a10'), true);                                                // fire inside it
      }), { role: 'head', rot: [-0.25, 0, 0] }),
      part('maw', 'head', [0, 0.5, -7.6], [5, 1, 0.5], [0, 0, 0], P({ c: '#ff6a18', kind: 'fire', glow: true })),
      part('armR', 'body', [-9, 16, -1], [4, 28, 4], [0, -12, 0], hide({}), { role: 'arm', ph: Math.PI, side: -1, rot: [-0.32, 0, 0.08] }),
      part('armL', 'body', [9, 16, -1], [4, 28, 4], [0, -12, 0], hide({}), { role: 'arm', ph: 0, side: 1, rot: [-0.32, 0, -0.08] }),
    ];
    for (const a of ['armR', 'armL']) for (const k of [-1, 0, 1]) ps.push(part(a + 'claw' + (k + 1), a, [k * 1.3, -26, -1], [1, 5, 1], [0, -2.5, -0.5], bone, { rot: [-0.4, 0, k * 0.15] }));
    // horns: two segments each, curling up and back; a smaller pair under them
    for (const s of [-1, 1]) {
      const n = s < 0 ? 'hornR' : 'hornL';
      ps.push(part(n, 'head', [s * 4, 5, -2], [2.5, 6, 2.5], [0, 3, 0], bone, { rot: [0.2, 0, -s * 0.55] }));
      ps.push(part(n + '2', n, [0, 6, 0], [2, 6, 2], [0, 3, 0], bone, { rot: [0.7, 0, s * 0.45] }));
      ps.push(part(n + '3', n + '2', [0, 6, 0], [1, 4, 1], [0, 2, 0], bone, { rot: [0.6, 0, s * 0.3] }));
      ps.push(part(n + 'low', 'head', [s * 5, 1, -1], [1.5, 3, 1.5], [0, 1.5, 0], bone, { rot: [0, 0, -s * 1.1] }));
    }
    // a ridge of spines down the back, a heavy tail
    for (let k = 0; k < 4; k++) ps.push(part('spine' + k, 'body', [0, 16 - k * 4, 4], [1.5, 3, 2], [0, 1.5, 0.5], bone, { rot: [-0.5, 0, 0] }));
    ps.push(part('tail', 'body', [0, 2, 4], [3, 3, 12], [0, 0, 6], hide({}), { role: 'tail', rot: [0.6, 0, 0] }));
    ps.push(part('ember0', 'body', [0, 10, -5.6], [3, 3, 0.5], [0, 0, 0], P({ c: '#ff4a10', kind: 'fire', glow: true })));   // a burning wound in its chest
    return ps;
  },
  post(m) { m.noBatch = true; },
  anim(e, m, c) {
    eyesInDark(e, m, c.g, 6);
    // the maw opens wider as it comes for you, the head drops on a swing
    const h = m.parts.head; if (h && !c.dead) h.rotation.x = h.userData.r0.x + Math.sin(c.t * 1.3 + (e.id || 0)) * 0.05 + (c.swing || 0) * 0.35;
  },
});

// ---------- the ghost: a torn see-through shroud, no legs, a skull face, a dropping jaw, long reaching arms ----------
def('ghost', {
  variants: 2, fly: true,
  look: v => [{ shroud: '#c8d4dc', bone: '#e0dccc', eye: '#a0f0ff' }, { shroud: '#a8b4a8', bone: '#d8d0b8', eye: '#ff4030' }][v],
  parts(L) {
    const shroud = (x, $a) => Pa($a, Object.assign({ c: L.shroud, kind: 'cloth', alpha: 120 }, x));
    const torn = net => net.each((f, u, v, F) => (f !== 'py' && v >= F.h - 2 && (u * 5 + v) % 3 === 0 ? T : null));
    const bone = P({ c: L.bone, kind: 'bone' });
    const ps = [
      part('body', null, [0, 12, 0], [8, 11, 5], [0, 5.5, 0], shroud({}, torn), { role: 'body', mat: 'glass' }),
      part('head', null, [0, 23, -0.5], [7, 8, 7], [0, 4, 0], P({ c: L.bone, kind: 'bone' }, net => {
        net.rect('nz', 1, 2, 2, 3, hex('#000000')); net.rect('nz', 4, 2, 2, 3, hex('#000000'));          // holes for eyes
        net.fp('nz', 2, 4, hex(L.eye), hex(L.eye)); net.fp('nz', 4, 4, hex(L.eye), hex(L.eye));            // pin-lights deep inside
        net.fp('nz', 3, 5, hex('#1a1612'));                                                                   // the nose hole
        for (let u = 1; u < 6; u++) net.fp('nz', u, 7, u % 2 ? hex('#f0ead8') : hex('#1a1612'));             // the upper teeth
        for (const f of ['px', 'nx']) net.rect(f, 2, 3, 2, 2, hex('#b8b0a0'));                              // sunken temples
      }), { role: 'head' }),
      part('jaw', 'head', [0, 0, -0.5], [6, 3, 6], [0, -1.5, -0.5], P({ c: L.bone, kind: 'bone' }, net => { for (let u = 1; u < 5; u++) net.fp('nz', u, 0, u % 2 ? hex('#f0ead8') : hex('#1a1612')); net.rect('nz', 0, 1, 6, 2, hex('#2a2620')); })),
      part('hood', 'head', [0, 0, 0.6], [9, 10, 8], [0, 4.5, 0], shroud({}, net => { net.rect('nz', 1, 1, 7, 9, T); torn(net); }), { mat: 'glass' }),
    ];
    // tattered strips under the shroud, swaying (no legs)
    for (let k = 0; k < 5; k++) ps.push(part('hem' + k, 'body', [-3.2 + k * 1.6, 0.5, (k % 2) - 0.5], [1.5, 6 + (k * 3) % 5, 1], [0, -(6 + (k * 3) % 5) / 2, 0], shroud({}, torn), { role: 'hair', ph: k * 1.3, mat: 'glass' }));
    // long thin arms reaching, claw fingers
    for (const s of [-1, 1]) {
      const n = s < 0 ? 'armR' : 'armL';
      ps.push(part(n, 'body', [s * 5, 10, 0], [2, 15, 2], [0, -7, 0], shroud({}), { role: 'arm', ph: s < 0 ? Math.PI : 0, side: s, mat: 'glass', rot: [1.15, 0, -s * 0.15] }));
      for (const k of [-1, 0, 1]) ps.push(part(n + 'f' + (k + 1), n, [k * 0.7, -14.5, 0], [0.6, 4, 0.6], [0, -2, 0], bone, { rot: [-0.3, 0, k * 0.25] }));
    }
    return ps;
  },
  post(m) { m.noBatch = true; for (const k in m.mats) { const mm = m.mats[k]; mm.transparent = true; mm.depthWrite = false; mm.needsUpdate = true; } },
  anim(e, m, c) {
    if (c.dead) return;
    const a = Math.max(0.05, e.ghostA ?? 1);
    for (const k in m.mats) m.mats[k].opacity = a * (k === 'glass' ? 1 : 0.85);
    const j = m.parts.jaw; if (j) j.rotation.x = (e.ghostJaw || 0) * 0.9 + Math.sin(c.t * 7 + (e.id || 0)) * 0.04 * (e.ghostJaw || 0);
    for (const n of ['armR', 'armL']) { const p = m.parts[n]; if (p) p.rotation.x = p.userData.r0.x + Math.sin(c.t * 1.7 + p.userData.side) * 0.12 + (c.swing || 0) * 0.5; }
    if (m.inner) m.inner.rotation.z = Math.sin(c.t * 0.8 + (e.id || 0)) * 0.05;
  },
});

// the green night's mourner (src/mobs/nightfolk.js): the ghost's shroud gone green
S.mourner = { ...S.ghost, id: 'mourner', variants: 1, look: () => ({ shroud: '#5aa882', bone: '#d0e4d4', eye: '#b0ffd8' }) };

// the Long Walk's shades (src/mobs/procession.js)
S.pilgrim_shade = { ...S.ghost, id: 'pilgrim_shade', variants: 1, look: () => ({ shroud: '#6a7488', bone: '#c8ccd4', eye: '#d8e4ff' }) };

export default S;
