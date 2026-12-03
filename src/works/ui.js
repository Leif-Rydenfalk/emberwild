// Powered builds: the screens. The Book of Works (a recipe-book companion for larger builds: one page per work, what
// makes it stronger as block icons with bars, example builds drawn layer by layer with block counts, what you have
// reached and what is next), the millstone's screen, and the title strip every station's screen wears (its name, a
// thin meter to the next name, and the block that would help most next). Minimal text, readable.
// Main thread only (document); ui.js and src/works/index.js import it.
import { ITEMS, BY_NAME as B } from '../blocks.js';
import { PROFILES, MILL_RECIPES } from './machines.js';
import { PLANS, PLAN_NAMES, TERM_ICON, STATION_OF, WORK_NAME, planCounts, planLayers, pagesFor } from './book.js';

const el = (tag, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// a block name as an icon id (liquids as their buckets)
const ICON_AS = { lava: 'lava_bucket', water: 'water_bucket' };
const iconId = n => B[ICON_AS[n] || (/^water_/.test(n) ? 'water_bucket' : /^lava_/.test(n) ? 'lava_bucket' : n)] ?? B[n];
const nameOf = n => ITEMS[B[n]]?.display || String(n).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
function img(ui, n, px = 16, extra = '') {
  const id = iconId(n); if (id === undefined) return `<span style="display:inline-block;width:${px}px;height:${px}px"></span>`;
  return `<img src="${ui.icon(id)}" title="${esc(nameOf(n))}" style="width:${px}px;height:${px}px;image-rendering:pixelated;vertical-align:middle;${extra}">`;
}
const LEAN_COL = l => l <= -0.35 ? '#b070e0' : l >= 0.35 ? '#ffd870' : '#ff9a40';
const meterBar = (f, col, w = 120) => `<span style="display:inline-block;width:${w}px;height:5px;background:#0006;border:1px solid #0008;vertical-align:middle;margin:0 6px"><span style="display:block;height:100%;width:${Math.round(100 * Math.max(0, Math.min(1, f)))}%;background:${col};box-shadow:0 0 4px ${col}"></span></span>`;

// ---- the title strip on a station's screen: name, meter, the next helping block
// rec: { kind, S, label, meter, next, lean } (a forge's be.forge { nm, S, m, nx, l } works too)
export function stationTitle(ui, rec, fallback = '') {
  const t = el('div', 'label works-title');
  if (!rec || !(rec.S > 0)) { t.textContent = fallback || rec?.label || ''; return t; }
  const name = rec.label || rec.nm || fallback, m = rec.meter ?? rec.m ?? 0, nx = rec.next ?? rec.nx, lean = rec.lean ?? rec.l ?? 0;
  const ic = nx && TERM_ICON[nx] ? img(ui, TERM_ICON[nx][0], 14, 'opacity:0.85;margin-left:2px') : '';
  t.innerHTML = `<span style="color:${LEAN_COL(lean)};text-shadow:0 0 6px ${LEAN_COL(lean)}88">${esc(name)}</span>${meterBar(m, LEAN_COL(lean), 70)}${ic ? `<span title="${esc(TERM_ICON[nx][1])}">+${ic}</span>` : ''}${rec.lent ? `<span class="dim" title="lent by a room near"> + ${esc(rec.lent.join(', '))}</span>` : ''}`;
  return t;
}

// ---- the millstone
export function millScreen(game, be, x, y, z) {
  const ui = game.ui, panel = el('div', 'panel'), redraws = [];
  const slots = be.slots;
  const canMill = s => !!MILL_RECIPES[ITEMS[s.id]?.name];
  const inG = ui.grid(slots, 0, 1, 1, canMill), outG = ui.grid(slots, 1, 1, 1, () => false);
  const prog = el('div', 'prog'); const mid = el('div', 'kiln-mid'); mid.append(inG, prog, outG);
  let title = stationTitle(ui, { kind: 'mill', S: be.S, label: be.nm, meter: be.m, next: be.nx }, 'Millstone');
  const still = el('div', 'dim', '');
  const gauge = () => {
    prog.style.setProperty('--p', Math.max(0, Math.min(1, (be.progress || 0) / 200))); prog.classList.toggle('lit', (be.progress || 0) > 0);
    still.innerHTML = be.S > 0 ? '' : `${img(ui, 'water_bucket', 16)} / ${img(ui, 'white_wool', 16)} ?`;   // it needs running water or wind
  };
  redraws.push(inG.redraw, outG.redraw, gauge);
  panel.append(title, mid, still, ui.playerInvSection(redraws));
  const scr = ui.show(panel);
  scr.redraw = () => redraws.forEach(f => f());
  let sig = '', tsig = '';
  scr.tick = () => {
    gauge(); const n = JSON.stringify(slots); if (n !== sig) { sig = n; inG.redraw(); outG.redraw(); }
    const ts = `${be.nm}|${be.m}|${be.nx}`; if (ts !== tsig) { tsig = ts; const t2 = stationTitle(ui, { kind: 'mill', S: be.S, label: be.nm, meter: be.m, next: be.nx }, 'Millstone'); title.replaceWith(t2); title = t2; }
  };
  scr.quickMove = (arr, i, src = arr, si = i) => {
    const s = arr[i]; if (!s) return; let left;
    if (src === slots) { left = ui.toInv(s); if (!left) arr[i] = null; return; }
    if (canMill(s)) left = ui.moveInto(s, slots, 0, 1); else return ui.invQuickMove(arr, i, src, si, false);
    if (!left) arr[i] = null;
  };
  game.audio?.play?.('chest');
}

// ---- the Book of Works
const PAGE_CSS = 'max-width:min(760px,94vw);max-height:84vh;overflow:auto;';
export function bookScreen(game, at = null) {
  const ui = game.ui, p = game.player;
  const panel = el('div', 'panel works-book'); panel.style.cssText = PAGE_CSS;
  const head = el('div', 'label', `${img(ui, 'book_of_works', 18)} ${esc(ITEMS[B.book_of_works]?.display || 'Book of Works')}`);
  const body = el('div', ''); body.style.cssText = 'display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap';
  const tabs = el('div', ''); tabs.style.cssText = 'display:flex;flex-direction:column;gap:4px;min-width:150px';
  const page = el('div', ''); page.style.cssText = 'flex:1;min-width:260px';
  body.append(tabs, page); panel.append(head, body);
  const pages = pagesFor(p);
  let cur = at?.kind || pages.find(q => q.open)?.kind || pages[0].kind;
  const draw = () => {
    tabs.innerHTML = '';
    for (const q of pages) {
      const b = el('button', 'btn small' + (q.kind === cur ? ' on' : ''));
      b.style.cssText = 'text-align:left;display:flex;align-items:center;gap:6px;' + (q.kind === cur ? 'outline:1px solid #ffd87088' : '');
      b.innerHTML = q.open ? `${img(ui, STATION_OF[q.kind], 20)}<span>${esc(WORK_NAME[q.kind])}<br><span class="dim" style="font-size:0.85em">${esc(q.label || '')}</span></span>`
        : `${img(ui, STATION_OF[q.kind], 20, 'filter:brightness(0);opacity:0.45')}<span class="dim">?</span>`;
      b.onclick = () => { cur = q.kind; game.audio?.play?.('click'); draw(); };
      tabs.appendChild(b);
    }
    page.innerHTML = '';
    page.appendChild(drawPage(ui, pages.find(q => q.kind === cur), at?.kind === cur ? at.rec : null));
  };
  draw();
  const scr = ui.show(panel);
  game.audio?.play?.('page');
  return scr;
}
function drawPage(ui, q, rec) {
  const P = PROFILES[q.kind], box = el('div', '');
  if (!q.open) {   // never met: only the station's shadow and where to look
    box.innerHTML = `<div style="text-align:center;padding:24px">${img(ui, STATION_OF[q.kind], 64, 'filter:brightness(0);opacity:0.4')}<div class="dim" style="margin-top:8px">?</div></div>`;
    return box;
  }
  const L = P.labels;
  // your best, and this one (when the book was opened on a station)
  const tier = q.tier, nextName = q.maxed ? '' : L[tier + 1][1];
  const frac = q.maxed ? 1 : (q.best - (tier ? L[tier][0] : 0)) / Math.max(1e-6, L[tier + 1][0] - (tier ? L[tier][0] : 0));
  let html = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">${img(ui, STATION_OF[q.kind], 32)}<div><b>${esc(q.label || L[0][1])}</b>${meterBar(frac, '#ffd870', 110)}<span class="dim">${esc(nextName)}</span></div></div>`;
  if (rec) html += `<div style="margin:4px 0 8px;padding:4px 6px;background:#0003;border-left:2px solid ${LEAN_COL(rec.lean || 0)}">${img(ui, STATION_OF[q.kind], 16)} <b style="color:${LEAN_COL(rec.lean || 0)}">${esc(rec.label)}</b>${meterBar(rec.meter || 0, LEAN_COL(rec.lean || 0), 80)}${rec.next && TERM_ICON[rec.next] ? `+ ${img(ui, TERM_ICON[rec.next][0], 16)} <span class="dim">${esc(TERM_ICON[rec.next][1])}</span>` : ''}</div>`;
  // what makes it stronger: each term's block, a word, a bar by its weight (filled by this station's share)
  const terms = Object.entries(P.terms).map(([k, t]) => [k, t[0]]); if (P.place) terms.push(['place', P.place]);
  const wmax = Math.max(...terms.map(t => t[1]));
  html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:3px 10px;margin-bottom:8px">';
  for (const [k, w] of terms) {
    const ic = TERM_ICON[k]; if (!ic) continue;
    const fill = rec ? Math.min(1, (rec.parts?.[k] || 0) / w) : 0;
    html += `<div title="${esc(ic[1])}">${img(ui, ic[0], 16)} <span style="font-size:0.85em">${esc(ic[1])}</span><br><span style="display:inline-block;width:${Math.round(110 * w / wmax)}px;height:4px;background:#0005;margin-left:20px"><span style="display:block;height:100%;width:${Math.round(100 * fill)}%;background:#ffd870"></span></span></div>`;
  }
  html += '</div>';
  box.innerHTML = html;
  // example builds: the ones this player has opened, the rest as a locked card with the name to reach
  PLANS[q.kind].forEach((mk, i) => {
    const card = el('div', ''); card.style.cssText = 'margin:6px 0;padding:6px;background:#0002;border:1px solid #0004';
    if (!q.plans.includes(i)) { card.innerHTML = `<span class="dim">${img(ui, STATION_OF[q.kind], 16, 'filter:brightness(0);opacity:0.4')} ${esc(PLAN_NAMES[q.kind][i])} ?</span>`; box.appendChild(card); return; }
    const plan = mk(), counts = planCounts(plan);
    let h = `<div><b>${esc(PLAN_NAMES[q.kind][i])}</b> <span class="dim" style="font-size:0.85em">${plan.length}</span></div>`;
    h += `<div style="display:flex;flex-wrap:wrap;gap:4px 10px;margin:3px 0">${counts.map(([n, c]) => `<span>${img(ui, n, 16)}×${c}</span>`).join('')}</div>`;
    h += '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end">';
    const layers = planLayers(plan), cell = layers[0]?.rows[0]?.length > 7 ? 9 : 12;
    for (const ly of layers) {
      h += `<div style="display:inline-block;text-align:center"><div style="display:grid;grid-template-columns:repeat(${ly.rows[0].length},${cell}px);gap:0;background:#0004;border:1px solid #0006">`;
      for (const row of ly.rows) for (const n of row) h += n ? `<span style="width:${cell}px;height:${cell}px">${img(ui, n, cell)}</span>` : `<span style="width:${cell}px;height:${cell}px"></span>`;
      h += `</div><div class="dim" style="font-size:0.7em">${ly.dy >= 0 ? '+' : ''}${ly.dy}</div></div>`;
    }
    h += '</div>';
    card.innerHTML = h; box.appendChild(card);
  });
  return box;
}
