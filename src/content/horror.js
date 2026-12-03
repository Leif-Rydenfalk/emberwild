// The rift trap of deadly evil castles (Leif 2026-11-30, report 143705: "it's rare but it should teleport you somewhere.
// If you enter a deadly evil castle and go into a room you might end up a thousand blocks underground and have to get up
// somehow. This is done through a teleport enchant and magic. It's very expensive and rare"; README "Horror monsters" 6).
// ids 37400-37409, orient: false. Worker-safe (no three.js, no document): the placement is structgen/evil.js, the
// trigger is src/systems/dreadtrap.js.
//   37400 dread_sigil   a dark floor slab that almost looks like the castle floor, a faint violet rune cut in it
//   37401 spent_sigil   the same slab once its magic is spent (the rune cracked and dead)
import { registerBlock as R } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), c[3] ?? 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
const STONE = [hex('#2a2830'), hex('#34313a'), hex('#221f26')], RUNE = hex('#6a3a9a'), DEAD = hex('#3a3440');
// the rune: a broken circle with a spoke and three ticks (16 x 16), traced faintly into dark flagstone
const RUNE_PX = [];
for (let a = 0; a < 40; a++) { const t = a / 40 * Math.PI * 2; if (a % 13 === 6) continue; RUNE_PX.push([Math.round(7.5 + Math.cos(t) * 5), Math.round(7.5 + Math.sin(t) * 5)]); }
for (let k = -3; k <= 3; k++) RUNE_PX.push([7 + (k > 0 ? 1 : 0), 7 + k]);
RUNE_PX.push([4, 4], [11, 4], [7, 12]);
const slab = (rune, k) => paint((px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const seam = x === 0 || y === 0 || (x === 8 && y > 8) || (y === 8 && x < 8);
    px(x, y, seam ? sh(STONE[2], 0.7) : sh(STONE[(r() * 3) | 0], 0.9 + r() * 0.15));
  }
  for (const [x, y] of RUNE_PX) px(x, y, sh(rune, k * (0.8 + r() * 0.3)));
});
addPainter('dread_sigil', slab(RUNE, 0.75));
addPainter('spent_sigil', slab(DEAD, 0.9));
addPainter('dread_sigil_side', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, y === 0 ? sh(STONE[2], 0.7) : sh(STONE[(r() * 3) | 0], 0.85 + r() * 0.15)); }));

const SLAB = { orient: false, hardness: 50, tool: 'pick', tier: 3, sound: 'stone' };
R(37400, 'dread_sigil', { ...SLAB, tex: { top: 'dread_sigil', side: 'dread_sigil_side', bottom: 'dread_sigil_side' }, light: 1, drop: 0, display: 'Dread Sigil', dreadTrap: true });
R(37401, 'spent_sigil', { ...SLAB, hardness: 3, tex: { top: 'spent_sigil', side: 'dread_sigil_side', bottom: 'dread_sigil_side' }, display: 'Spent Sigil' });
