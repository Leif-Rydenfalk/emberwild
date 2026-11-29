// The Deep (ids 33500-33519, orient: false): the masonry and the cursed lights of the evil civilization that lives
// below the floor of the world (src/deep builds the places). Worker-safe: no three.js, no document.
//   33500 dread_bricks     black-violet bricks with blood-dark mortar: walls of the deep cities, shafts and halls
//   33501 dread_tiles      polished black flags with a violet inlay: streets, temple and market floors
//   33502 dread_pillar     ribbed black columns of the cathedral caverns
//   33503 cursed_lantern   iron cage round a sick green flame (their own light; light fights evil, theirs is cursed)
//   33504 blood_lantern    iron cage round a red flame (temples, prisons)
//   33505 deep_rock        the stone below the bedrock, darker and harder than any stone above
//   33506 dread_gilt       dread bricks banded with old green-gold (trim of rich houses and temples)
import { registerBlock as R, BY_NAME as B } from '../blocks.js';
import { addPainter } from '../textures.js';
import { HOOKS } from '../registry.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), c[3] ?? 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
const grainAt = (pal, r, k = 0.55) => { const v = r(); return sh(pal[v < k ? 0 : v < 0.88 ? 1 : 2], 0.9 + r() * 0.16); };
const bricks = (pal, mortar, w = 8, h = 4) => paint((px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const row = Math.floor(y / h), off = (row & 1) ? w >> 1 : 0, edge = y % h === h - 1 || (x + off) % w === w - 1;
    px(x, y, edge ? sh(mortar, 0.9 + r() * 0.15) : grainAt(pal, r));
  }
});
const P = {
  dread: [hex('#2a2430'), hex('#221c28'), hex('#3a3242')], mortar: hex('#3a1016'),
  tile: [hex('#1e1c22'), hex('#18161c'), hex('#2a2830')], inlay: hex('#5a2a78'),
  rock: [hex('#26262c'), hex('#1e1e24'), hex('#34343c')],
  iron: hex('#2e2e34'), gilt: hex('#8a9a3a'),
};
addPainter('dread_bricks', bricks(P.dread, P.mortar, 8, 4));
addPainter('dread_tiles', paint((px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const seam = x === 0 || y === 0, diamond = Math.abs(x - 7.5) + Math.abs(y - 7.5) === 5.5 || Math.abs(x - 7.5) + Math.abs(y - 7.5) === 6;
    px(x, y, seam ? sh(P.tile[1], 0.7) : diamond ? sh(P.inlay, 0.85 + r() * 0.3) : grainAt(P.tile, r, 0.7));
  }
}));
addPainter('dread_pillar_side', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, x % 4 === 0 ? sh(P.mortar, 0.8 + r() * 0.2) : x % 4 === 2 ? sh(P.dread[2], 1.05) : grainAt(P.dread, r)); }));
addPainter('dread_pillar_top', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); px(x, y, Math.abs(d - 5) < 0.8 ? sh(P.inlay, 0.8) : grainAt(P.dread, r)); } }));
addPainter('deep_rock', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, r() < 0.04 ? sh(hex('#3a2a4a'), 0.9 + r() * 0.2) : grainAt(P.rock, r, 0.5)); }));
addPainter('dread_gilt', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, y === 6 || y === 9 ? sh(P.gilt, 0.8 + r() * 0.3) : y === 7 || y === 8 ? sh(P.mortar, 0.9) : grainAt(P.dread, r)); }));
const lantern = (glow, core) => paint((px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (x < 4 || x > 11 || y < 3 || y > 14) continue;
    const cage = x === 4 || x === 11 || y === 3 || y === 14 || (y === 8 && (x & 1)), inner = Math.hypot(x - 7.5, (y - 9.5) * 0.8) < 2.1;
    px(x, y, cage ? sh(P.iron, 0.9 + r() * 0.2) : inner ? sh(core, 0.95 + r() * 0.1) : sh(glow, 0.8 + r() * 0.25));
  }
  for (let y = 0; y < 3; y++) px(7, y, P.iron), px(8, y, P.iron);
});
addPainter('cursed_lantern', lantern(hex('#3a9a3a'), hex('#c8ff7a')));
addPainter('blood_lantern', lantern(hex('#8a1a1a'), hex('#ff6a4a')));

const STONE = { hardness: 2, tool: 'pick', sound: 'stone', orient: false };
const LANTERN = { orient: false, shape: 'boxes', boxes: [[4, 1, 4, 12, 12, 12], [6, 12, 6, 10, 14, 10], [7, 14, 7, 9, 16, 9]], hardness: 0.5, tool: 'pick', sound: 'stone', icon2d: true };
R(33500, 'dread_bricks', { ...STONE, display: 'Dread Bricks' });
R(33501, 'dread_tiles', { ...STONE, display: 'Dread Tiles' });
R(33502, 'dread_pillar', { ...STONE, hardness: 3, tex: { top: 'dread_pillar_top', side: 'dread_pillar_side' }, display: 'Dread Pillar' });
R(33503, 'cursed_lantern', { ...LANTERN, light: 12, display: 'Cursed Lantern' });
R(33504, 'blood_lantern', { ...LANTERN, light: 10, display: 'Blood Lantern' });
R(33505, 'deep_rock', { ...STONE, hardness: 4, tier: 1, display: 'Deep Rock' });
R(33506, 'dread_gilt', { ...STONE, display: 'Gilded Dread Bricks' });

HOOKS.recipes.push(({ shaped }) => {
  if (B.deep_rock !== undefined) shaped(['SS', 'SS'], { S: B.deep_rock }, B.dread_bricks, 4, 'deep');
  if (B.dread_bricks !== undefined) shaped(['SS', 'SS'], { S: B.dread_bricks }, B.dread_tiles, 4, 'deep');
});
