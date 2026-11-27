// The companion panel (browser only): a small glyph card for a pet or follower, opened by sneaking and using an
// empty hand on it. Rows come from src/pets/bond.js panelRows (what you know of it grows with the bond) or from
// src/army/followers.js. Glyphs and pips only, no text. Installed on game.ui by the pets system when a document exists.
export function showCompanionPanel(g, rows) {
  if (typeof document === 'undefined' || !g.ui?.show) return false;
  const el = document.createElement('div');
  el.className = 'panel companion-panel';
  el.style.cssText = 'min-width:120px;padding:10px 14px;font-size:18px;line-height:1.5;letter-spacing:2px;image-rendering:pixelated';
  for (const [glyph, value, tint] of rows) {
    const r = document.createElement('div');
    r.style.cssText = 'display:flex;gap:10px;align-items:center;white-space:nowrap';
    const a = document.createElement('span'); a.textContent = glyph; a.style.color = tint || '#e8e0d0'; a.style.minWidth = '1.2em';
    const b = document.createElement('span'); b.textContent = value; b.style.color = tint || '#e8e0d0'; b.style.opacity = '0.9';
    r.append(a, b); el.appendChild(r);
  }
  g.ui.show(el);
  g.audio?.play?.('click');
  return true;
}
export function installPanel(g) {
  if (!g?.ui || g.ui.companionPanel || typeof document === 'undefined') return;
  g.ui.companionPanel = rows => showCompanionPanel(g, rows);
}
