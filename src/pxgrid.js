// The internal pixel grid (rendering owner, 2026-11-30; Leif: "you don't need to use full-screen retina textures. That's 4K
// on a tiny GPU. Make lower-resolution pixelated textures. Then it's better too, because it follows our art style").
// Desktop renders the whole 3D frame at K = 1/2 of the canvas (Leif's 1440 x 778 -> 720 x 389): the scene target, the far
// pass, the glow chain, the hand and the clouds all follow the drawing buffer, and the canvas is shown with a nearest
// upscale (image-rendering: pixelated, main.js), so every rendered pixel is a crisp 2 x 2 block. The DOM UI and text stay
// at full resolution. BP = the pixel-art big pixel in drawing-buffer pixels, so big pixels keep their size on screen
// (4 x 4 screen pixels, 8 x 8 far away): the far view's lattice (lod.js renderFar, lod/fartaa.js COMPOSE_FRAG), the
// grade's pixel-art filter and the glow lattice (post.js PRE) all use it. ?px=1: the full-resolution frame, for A/B only.
export const PXG = { K: 1, BP: 4 };
export function setPxGrid(mobile) {
  const q = new URLSearchParams(globalThis.location?.search || '');
  PXG.K = mobile || q.get('px') === '1' ? 1 : 0.5;
  PXG.BP = Math.max(1, Math.round(4 * PXG.K));
  return PXG;
}
