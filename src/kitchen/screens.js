// Kitchen screens: icons, glyphs and bars only (no words). DOM is built only when a screen opens.
import { ITEMS, BLOCKS, BY_NAME as B } from '../blocks.js';
import * as POT from './pot.js';
import { fuelOf } from './install.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
function css() {
  if (document.getElementById('kit-css')) return;
  const s = el('style'); s.id = 'kit-css';
  s.textContent = `.kit-row{display:flex;gap:12px;align-items:center;justify-content:center;margin:6px 0 10px}
.kit-col{display:flex;flex-direction:column;align-items:center;gap:6px}
.kit-glyph{font-size:22px;opacity:.75;text-align:center;letter-spacing:4px}
.kit-vbar{width:8px;height:44px;background:rgba(0,0,0,.45);position:relative;border:1px solid rgba(255,255,255,.15)}
.kit-vbar i{position:absolute;left:0;right:0;bottom:0;height:calc(var(--v,0)*100%);background:var(--c,#ff8a30)}
.kit-hbar{width:54px;height:6px;background:rgba(0,0,0,.45);position:relative;border:1px solid rgba(255,255,255,.15)}
.kit-hbar i{position:absolute;left:0;top:0;bottom:0;width:calc(var(--v,0)*100%);background:var(--c,#e8e8e8)}
.kit-water{display:flex;flex-direction:column-reverse;gap:2px;cursor:pointer;padding:2px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.35)}
.kit-water b{display:block;width:14px;height:10px;background:rgba(255,255,255,.08)}.kit-water b.on{background:#3a78d0}
.kit-heat{font-size:18px;line-height:1;opacity:.25}.kit-heat.on{opacity:1;color:#ff9a40;text-shadow:0 0 6px #ff6a20}
.kit-left{font-size:12px;opacity:.8;min-height:14px}`;
  document.head.appendChild(s);
}
const bar = (cls, color) => { const b = el('div', cls), i = el('i'); b.style.setProperty('--c', color); b.append(i); b.set = (v, c) => { b.style.setProperty('--v', Math.max(0, Math.min(1, v))); if (c) b.style.setProperty('--c', c); }; return b; };
function outputSlot(ui, arr, i, onTake) {
  const g = ui.grid(arr, i, 1, 1, () => false);
  [...g.children][0].onmousedown = (e) => {
    e.preventDefault(); const s = arr[i]; if (!s || ui.cursor) return;
    ui.cursor = s; arr[i] = null; onTake?.(s); ui.drawCursor(); ui.refresh(); ui.screen?.redraw?.();
  };
  return g;
}
function shell(ui, glyph, body, redraws, quickMove) {
  css();
  const panel = el('div', 'panel');
  panel.append(el('div', 'kit-glyph', glyph), body, ui.playerInvSection(redraws));
  const scr = ui.show(panel);
  scr.redraw = () => redraws.forEach(f => f());
  scr.tick = scr.redraw;
  scr.quickMove = quickMove;
  return scr;
}

export function potScreen(game, be, x, y, z) {
  const ui = game.ui, p = game.player, s = be.slots, redraws = [];
  const kind = BLOCKS[game.world.get(x, y, z)]?.potKind || be.kind || 'wood', maxW = POT.POT[kind].water;
  const ing = ui.grid(s, 0, POT.ING_SLOTS, 3, st => ITEMS[st.id]?.name !== 'water_bucket');
  // water gauge: click it with a water bucket on the cursor
  const water = el('div', 'kit-water'), drops = [];
  for (let k = 0; k < maxW; k++) { const b = el('b'); water.append(b); drops.push(b); }
  water.onmousedown = (e) => {
    e.preventDefault(); const c = ui.cursor;
    if (c && ITEMS[c.id]?.name === 'water_bucket' && POT.addWater(be, kind)) { ui.cursor = p.mode === 'creative' ? c : { id: B.bucket, n: 1 }; game.audio?.play?.('splash'); ui.drawCursor(); scr.redraw(); }
  };
  const heat = el('div', 'kit-heat', '&#9832;');
  const prog = bar('kit-hbar', '#e8e0c8'), burn = bar('kit-hbar', '#3a2a20');
  const bowl = ui.grid(s, POT.BOWL_SLOT, 1, 1, st => st.id === B.bowl);
  const out = outputSlot(ui, s, POT.OUT_SLOT, () => POT.autoServe(be));
  const left = el('div', 'kit-left');
  const mid = el('div', 'kit-col'); mid.append(heat, prog, burn);
  const right = el('div', 'kit-col'); right.append(bowl, el('div', 'arrow', '&#8595;'), out, left);
  const body = el('div', 'kit-row'); body.append(ing, water, mid, right);
  redraws.push(ing.redraw, bowl.redraw, out.redraw, () => {
    drops.forEach((b, k) => b.classList.toggle('on', k < be.water));
    heat.classList.toggle('on', be.heat > 0);
    prog.set(be.cooked ? 1 : be.prog / POT.POT[kind].cook, be.cooked ? POT.currentProfile(be)?.color : '#e8e0c8');
    burn.set(be.burn || 0);
    left.textContent = be.cooked && be.portions > 0 ? '◆'.repeat(Math.min(be.portions, 12)) : '';
  });
  const scr = shell(ui, kind === 'metal' ? 'Cooking Pot' : 'Wooden Pot', body, redraws, (arr, i) => {
    const st = arr[i]; let l = st.n;
    if (arr === s) l = ui.moveInto(st, p.inv, 0, 36);
    else if (st.id === B.bowl) l = ui.moveInto(st, s, POT.BOWL_SLOT, POT.BOWL_SLOT + 1);
    else if (ITEMS[st.id]?.name === 'water_bucket') { if (POT.addWater(be, kind)) { arr[i] = { id: B.bucket, n: 1 }; scr.redraw(); return; } }
    else l = ui.moveInto(st, s, 0, POT.ING_SLOTS);
    if (!l) arr[i] = null; else st.n = l;
  });
  scr.redraw();
}

export function stoveScreen(game, be) {
  const ui = game.ui, p = game.player, s = be.slots, redraws = [];
  const fuel = ui.grid(s, 0, 1, 1, st => fuelOf(st.id) !== undefined);
  const flame = bar('kit-vbar', '#ff8a30');
  const body = el('div', 'kit-row'); body.append(flame, fuel);
  redraws.push(fuel.redraw, () => flame.set(be.burnMax ? be.burn / be.burnMax : 0));
  const scr = shell(ui, '&#9832;', body, redraws, (arr, i) => {
    const st = arr[i]; let l = st.n;
    if (arr === s) l = ui.moveInto(st, p.inv, 0, 36); else if (fuelOf(st.id) !== undefined) l = ui.moveInto(st, s, 0, 1);
    if (!l) arr[i] = null; else st.n = l;
  });
  scr.redraw();
}
