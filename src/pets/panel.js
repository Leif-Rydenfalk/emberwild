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

// ---------- the horse's inventory (classic): saddle slot, armour slot (horses), packs (donkeys, mules, llamas) ----------
// sneak + use on a tamed horse, or the inventory key while riding it. The slots stay the horse's own while open.
import { ITEMS, BY_NAME as B } from '../blocks.js';
const isSaddle = st => !!st && st.id === B.saddle;
const isBarding = st => !!st && !!ITEMS[st.id]?.barding;
export function horseScreen(g, e, rows = []) {
  const ui = g.ui; if (typeof document === 'undefined' || !ui?.grid || !ui.show) return false;
  const canArmour = e.type === 'dunrunner', canSaddle = !!e.def?.mount && !e.def.mount.lava && e.type !== 'packhorn';
  const S = [e.saddled ? { id: B.saddle, n: 1 } : null], A = [e.barding ? { ...e.barding } : null];
  const sync = () => {
    if (canSaddle) e.saddled = isSaddle(S[0]);
    if (canArmour) e.barding = isBarding(A[0]) ? { ...A[0], n: 1 } : null;
  };
  const panel = document.createElement('div'); panel.className = 'panel horse-screen';
  const top = document.createElement('div'); top.style.cssText = 'display:flex;gap:14px;align-items:flex-start';
  const gear = document.createElement('div'); gear.style.cssText = 'display:flex;flex-direction:column;gap:4px';
  const redraws = [];
  if (canSaddle) { const gs = ui.grid(S, 0, 1, 1, (c) => isSaddle(c), sync, 'horse-saddle'); gear.appendChild(gs); redraws.push(gs.redraw); }
  if (canArmour) { const ga = ui.grid(A, 0, 1, 1, (c) => isBarding(c), sync, 'horse-armour'); gear.appendChild(ga); redraws.push(ga.redraw); }
  top.appendChild(gear);
  const card = document.createElement('div'); card.style.cssText = 'min-width:90px;font-size:14px;line-height:1.35;letter-spacing:1px';
  for (const [glyph, value, tint] of rows) { const r = document.createElement('div'); r.style.color = tint || '#e8e0d0'; r.textContent = glyph + ' ' + value; card.appendChild(r); }
  top.appendChild(card);
  if (e.chest) { const gc = ui.grid(e.chest, 0, e.chest.length, Math.min(5, e.chest.length), null, null, 'horse-packs'); top.appendChild(gc); redraws.push(gc.redraw); }
  panel.append(top, ui.playerInvSection(redraws));
  const scr = ui.show(panel);
  scr.horse = e; scr.redraw = () => redraws.forEach(f => f());
  scr.pools = e.chest ? [e.chest] : [];
  scr.quickMove = (arr, i, src = arr) => {
    const st = arr[i]; if (!st) return;
    if (arr === S || arr === A || arr === e.chest) { const left = ui.toInv(st); if (!left) arr[i] = null; sync(); return; }
    if (canSaddle && !S[0] && isSaddle(st)) { S[0] = { ...st, n: 1 }; if (!--st.n) arr[i] = null; sync(); return; }
    if (canArmour && !A[0] && isBarding(st)) { A[0] = { ...st, n: 1 }; if (!--st.n) arr[i] = null; sync(); return; }
    if (e.chest) { ui.moveInto(st, e.chest, 0, e.chest.length, true); if (st.n) ui.moveInto(st, e.chest, 0, e.chest.length); if (!st.n) arr[i] = null; }
  };
  HORSE_SCREEN.sync = sync; HORSE_SCREEN.e = e;
  g.audio?.play?.('chest');
  return true;
}
export const HORSE_SCREEN = { sync: null, e: null };

// ---------- the riding HUD (classic): the mount's hearts over the food bar, the jump bar over the XP bar ----------
let hudEl = null, styled = false;
export function rideHud(g, e) {
  if (typeof document === 'undefined') return;
  if (HORSE_SCREEN.sync && g.ui?.screen?.horse === HORSE_SCREEN.e) HORSE_SCREEN.sync();   // the open horse screen writes back every frame
  const hud = g.ui?.hud; if (!hud) return;
  if (!styled) { styled = true; const st = document.createElement('style'); st.textContent = '.hud.riding-mount .foods{display:none}.hud.riding-jump .xp{opacity:0}.mount-hearts{display:flex;flex-wrap:wrap-reverse;justify-content:flex-end;max-width:180px}.mount-hearts img{width:18px;height:18px;image-rendering:pixelated;filter:hue-rotate(-20deg) saturate(1.3)}.jump-bar{position:absolute;left:50%;transform:translateX(-50%);height:10px;border:2px solid #1a1410;background:#2a2218;display:none}.jump-bar div{height:100%;width:0;background:linear-gradient(#e8c050,#c08020)}'; document.head.appendChild(st); }
  const hp = !!e && !!e.def && !e.dead, jumper = hp && !!e.def.mount?.jump && e.tamed && e.saddled;
  // not riding and nothing shown: touch nothing (xp.offsetWidth below forced a style + layout flush in every frame;
  // FPS builder 2026-12-03, gfxshot --prof: rideHud 0.2 ms a frame on debian with no mount at all)
  if (!hp && hudEl && hudEl.shown === false) return;
  if (hudEl) hudEl.shown = hp;
  hud.classList.toggle('riding-mount', hp); hud.classList.toggle('riding-jump', jumper);
  if (!hudEl) {
    const right = hud.querySelector('.row.right'), xp = hud.querySelector('.xp');
    if (!right || !xp) return;
    hudEl = { hearts: document.createElement('div'), bar: document.createElement('div'), key: '' };
    hudEl.hearts.className = 'mount-hearts'; right.appendChild(hudEl.hearts);
    hudEl.bar.className = 'jump-bar'; hudEl.bar.appendChild(document.createElement('div')); xp.parentNode.insertBefore(hudEl.bar, xp);
  }
  const xp = hud.querySelector('.xp');
  if (jumper && xp && hudEl.bar.style.width !== xp.offsetWidth + 'px') { hudEl.bar.style.width = xp.offsetWidth + 'px'; hudEl.bar.style.top = xp.offsetTop + 'px'; }
  hudEl.bar.style.display = jumper ? 'block' : 'none';
  hudEl.hearts.style.display = hp ? 'flex' : 'none';
  if (!hp) return;
  const RIDE = g._ride;   // set by the parity vehicles (charged jump ticks)
  if (jumper) hudEl.bar.firstChild.style.width = Math.min(100, ((RIDE?.jumpT || 0) / 18) * 100) + '%';
  const max = e.maxHealth || e.def.health || 20, k = Math.ceil(e.health) + '/' + max;
  if (k !== hudEl.key) {
    hudEl.key = k;
    const src = hud.querySelector('.hearts img')?.src || '', srcs = [...hud.querySelectorAll('.hearts img')].map(i => i.src);
    const full = srcs[0] || src, half = srcs.find(s => s !== full) || full;
    let h = ''; for (let i = 0; i < Math.ceil(max / 2); i++) { const v = Math.ceil(e.health) - i * 2; h += `<img src="${v >= 2 ? full : v === 1 ? half : full}" style="opacity:${v >= 1 ? 1 : 0.25}">`; }
    hudEl.hearts.innerHTML = h;
  }
}
