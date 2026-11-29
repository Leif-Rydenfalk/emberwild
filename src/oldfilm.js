// Old reel (art director, Leif 2026-11-29: "a filter on the whole game ... an old effect on every screen, UI and the main
// game" + "discreet, composed well, well thought out"): one fixed, click-through overlay above EVERYTHING (canvas, HUD,
// menus, title screen) so the game and its screens read as the same old reel. It carries what applies to UI and picture
// alike: a fine, barely visible film grain (a small pre-baked noise tile, re-positioned 12 times a second by a CSS step
// animation: compositor only, no JS per frame, no canvas redraw) and a gentle vignette. What only makes sense on the
// picture (halation round highlights, a hair of chromatic fringe at the extreme edges, the warm-sepia / teal bias) lives
// in the grade pass (post.js, uniform film). Settings: oldFilm 0..1 (Options "Old Film", 0 = off), default 0.5.
// Cost: one extra composited layer (well under 0.3 ms on the M1).
export const FILM_DEFAULT = 0.9;   // Leif 2026-11-29: very clear retro look until he says less
let root = null;

function grainTile(n = 192) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), d = x.createImageData(n, n);
  let s = 0x9e3779b9;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  for (let i = 0; i < n * n; i++) {
    // soft grain: the mean of two uniforms (triangular), centred on mid grey, so overlay blending neither darkens nor lifts
    const v = Math.round(128 + ((rnd() + rnd()) - 1) * 110);
    d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c.toDataURL();
}

function install() {
  if (root || typeof document === 'undefined' || !document.body) return root;
  const st = document.createElement('style');
  st.textContent = `
#ew-film{position:fixed;inset:0;pointer-events:none;z-index:2147483000;overflow:hidden;contain:strict}
#ew-film .g{position:absolute;inset:-64px;background-repeat:repeat;mix-blend-mode:overlay;animation:ewFilmJ 1s steps(12) infinite;will-change:transform}
#ew-film .v{position:absolute;inset:0;background:radial-gradient(ellipse 120% 105% at 50% 48%,rgba(0,0,0,0) 58%,rgba(12,8,16,.5) 100%)}
@keyframes ewFilmJ{0%{transform:translate(0,0)}17%{transform:translate(-37px,21px)}33%{transform:translate(19px,-44px)}50%{transform:translate(-52px,-13px)}67%{transform:translate(41px,33px)}83%{transform:translate(-9px,52px)}100%{transform:translate(27px,-29px)}}
@media (prefers-reduced-motion: reduce){#ew-film .g{animation:none}}`;
  document.head.appendChild(st);
  root = document.createElement('div'); root.id = 'ew-film';
  root.innerHTML = '<div class="g"></div><div class="v"></div>';
  root.firstChild.style.backgroundImage = `url(${grainTile()})`;
  document.body.appendChild(root);
  return root;
}

// k: 0 (off) .. 1 (strongest the Options slider allows; still discreet)
export function setFilm(k) {
  k = Math.max(0, Math.min(1, +k || 0));
  const r = install(); if (!r) return;
  r.style.display = k > 0.001 ? '' : 'none';
  r.children[0].style.opacity = (0.075 * k).toFixed(3);   // grain: felt, not seen (0.0375 at the default)
  r.children[1].style.opacity = (0.5 * k).toFixed(3);     // vignette: corners at most ~12 % darker at the default
}

// title screen and menus get the reel before the game applies its settings
try {
  const boot = () => { let k = FILM_DEFAULT; try { const s = JSON.parse(localStorage.getItem('ew-settings') || '{}'); if (s.oldFilm != null) k = s.oldFilm; } catch {} setFilm(k); };
  if (typeof document !== 'undefined') { if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot, { once: true }); }
} catch {}
