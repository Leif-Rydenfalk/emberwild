// Building blocks for the species tables: part records and painters bound to them (see rig.js for the part format).
// Sizes in model pixels; the mob stands on y = 0 and faces -z.
import { coat, eyes, edge, tone, band, hex, mix, shade, ramp, SIDES } from './paint.js';

export { coat, eyes, edge, tone, band, hex, mix, shade, ramp, SIDES };
// a part: name, parent, pivot, box, box offset from the pivot, painter, extras
export const part = (n, p, at, box, off, paint, x = {}) => Object.assign({ n, p: p || null, at, box, off: off || [0, 0, 0], paint }, x);
export const pivot = (n, p, at, x = {}) => Object.assign({ n, p: p || null, at }, x);
// a painter: a coat, then features on top (fn(net, r, L))
export const P = (o, after) => (net, r, L) => { coat(net, Object.assign({ seed: (r() * 1e9) | 0 }, typeof o === 'function' ? o(L) : o), r); after?.(net, r, L); };
// the same with an extra features painter in front (species helpers: coat(x, after))
export const Pa = (a2, o, after) => P(o, (net, r, L) => { after?.(net, r, L); a2?.(net, r, L); });
// hooves / claws / boots: the bottom rows of a leg
export const feet = (c, rows = 2) => net => { band(net, -rows, rows, c); for (let v = 0; v < net.D; v++) net.rect('ny', 0, v, net.W, 1, shade(hex(c), 0.8)); };
// eyes on the two side faces near the front edge (horses, fish, birds): v row, inset from the front edge
export function sideEyes(net, o) {
  const c = hex(o.c || '#1a1410'), w = o.w ?? 1, h = o.h ?? 1, v = o.v ?? 1, inset = o.inset ?? 1;
  const F = net.f.px, g = o.glow ? c : null;
  net.rect('px', F.w - inset - w, v, w, h, c, g); net.rect('nx', inset, v, w, h, c, g);
  if (o.white) { net.fp('px', F.w - inset - w - 1, v, hex(o.white)); net.fp('nx', inset + w, v, hex(o.white)); }
  if (o.glint) { net.fp('px', F.w - inset - w, v, hex(o.glint)); net.fp('nx', inset + w - 1, v, hex(o.glint)); }
}
// a nose: nostrils on a muzzle front
export function nostrils(net, f = 'nz', c = '#2a1a18', y = 1, sep = 2) { net.mirror(f, (sep + 1) / 2, y, 1, 1, hex(c)); }
export function mouth(net, f, y, w, c = '#2a1414') { net.crect(f, 0, y, w, 1, hex(c)); }
export const blush = (net, y, sep, c = '#e88a8a') => { net.mirror('nz', sep, y, 1, 1, mix(net.fget('nz', 0, y), hex(c), 0.55)); };

// the standard four legs: lw x lh x lw at the corners of a body bw x bl (inset), gait pairs diagonal
export function legs4(o) {
  const { lw, lh, bw, bl, paint } = o, ix = o.ix ?? 0, iz = o.iz ?? 0, lx = bw / 2 - lw / 2 - ix, fz = -(bl / 2 - lw / 2 - iz) + (o.fz || 0), bz = bl / 2 - lw / 2 - iz + (o.bz || 0);
  const ld = o.ld ?? lw, y = o.y ?? lh;
  const mk = (n, x, z, ph, pt) => part(n, null, [x, y, z], [lw, lh, ld], [0, -lh / 2, 0], pt || paint, { role: 'leg', ph, side: x < 0 ? -1 : 1 });
  return [mk('legFR', -lx, fz, 0, o.front), mk('legFL', lx, fz, Math.PI, o.front), mk('legBR', -lx, bz, Math.PI, o.back), mk('legBL', lx, bz, 0, o.back)];
}
// the standard biped frame (classic proportions, our heads): legs 4x12, body 8x12x4 over them, head 8x8x8, arms at the shoulders.
// Rotation about x: positive swings a hanging arm toward -z (the way the mob faces); armsForward = +PI/2 (the risen reach for you)
export function biped(o = {}) {
  const lw = o.lw ?? 4, lh = o.lh ?? 12, bw = o.bw ?? 8, bh = o.bh ?? 12, bd = o.bd ?? 4, aw = o.aw ?? 4, ah = o.ah ?? 12, hy = lh + bh;
  const out = [
    part('legR', null, [-bw / 4, lh, 0], [lw, lh, o.ld ?? lw], [0, -lh / 2, 0], o.leg, { role: 'leg', ph: 0, side: -1 }),
    part('legL', null, [bw / 4, lh, 0], [lw, lh, o.ld ?? lw], [0, -lh / 2, 0], o.leg, { role: 'leg', ph: Math.PI, side: 1 }),
    part('body', null, [0, lh, 0], [bw, bh, bd], [0, bh / 2, 0], o.body, { role: 'body' }),
    part('head', null, [0, hy, 0], [o.hw ?? 8, o.hh ?? 8, o.hd ?? 8], [0, (o.hh ?? 8) / 2, 0], o.head, { role: 'head' }),
  ];
  if (!o.noArms) {
    const ax = bw / 2 + aw / 2, ay = hy - 2;
    out.push(part('armR', null, [-ax, ay, 0], [aw, ah, o.ad ?? aw], [0, -ah / 2 + 2, 0], o.arm, { role: 'arm', ph: Math.PI, side: -1, rot: o.armsForward ? [Math.PI / 2, 0, 0] : undefined }));
    out.push(part('armL', null, [ax, ay, 0], [aw, ah, o.ad ?? aw], [0, -ah / 2 + 2, 0], o.arm, { role: 'arm', ph: 0, side: 1, rot: o.armsForward ? [Math.PI / 2, 0, 0] : undefined }));
  }
  return out;
}
// a face on the front of a head: eyes plus optional mouth/nose/brows, in one call
export function face(o) {
  return (net) => {
    eyes(net, 'nz', o);
    if (o.mouth) net.crect('nz', 0, o.mouth.y, o.mouth.w, o.mouth.h ?? 1, hex(o.mouth.c || '#2a1414'));
    if (o.cheek) net.mirror('nz', o.cheek.sep, o.cheek.y, 1, 1, mix(net.fget('nz', 0, o.cheek.y), hex(o.cheek.c || '#e88a8a'), 0.5));
    if (o.mask) net.rect('nz', 0, o.mask.y, net.W, o.mask.h, hex(o.mask.c));
  };
}
// a lit floor under a face: a fraction of its own colour in the glow layer, so a head never reads as a black box
// with two eyes at night (Leif) while it still darkens with the light around it
export const faceLit = (net, k = 0.22) => { net.each((f, u, v, F, x, y) => { const c = net.get(x, y); if (c[3] > 40) net.lit(x, y, shade(c, k)); return null; }); };
// chain painters
export const all = (...fs) => (net, r, L) => { for (const f of fs) f && f(net, r, L); };
// random pick from a list by the look's rng
export const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
