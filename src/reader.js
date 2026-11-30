// The reader: notes, scrolls, letters and books as real pages (Leif 2026-11-29: "the letters have each letter be its
// own page. Fix that and the rendering. Dark fantasy. Render it like a proper note and page, and books too").
//   paginate()  word wrap by measured width (canvas measureText with the page's own font), then lines per page from
//               the page box's real height. Input is a string, an array of paragraphs, or both nested; '\f' forces a
//               page break. A string is never indexed as pages (that was the one-letter-per-page bug: a chest note's
//               text is a plain string and the old reader used text[page]).
//   kinds       note   torn parchment with ink (one page, more if it runs long)
//               scroll rolled at top and bottom, the text between the rods
//               letter parchment folded once, a wax seal with the sender's sigil at the foot
//               book   a two-page spread in leather (one page at phone width), pages turn
//   readerKind() picks the kind from what is being read (opts.kind wins).
// ui.loreScreen(L, key) calls openReader; the Book of Works (src/works/ui.js) wears the same leather and vellum (style.css).
// Main thread only for openReader (document); paginate/wrap/readerKind are pure (tests).
import { sealSprite } from './menukit.js';

const $ = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- text -> paragraphs -> lines -> pages ----------
export const WORN = 'The words are worn away.';
export function paragraphs(x) {
  const out = [];
  const add = (v) => {
    if (v == null) return;
    if (Array.isArray(v)) { for (const y of v) add(y); return; }
    if (typeof v === 'object') { add(v.text ?? v.pages ?? ''); return; }
    String(v).split('\f').forEach((part, i) => { if (i) out.push('\f'); for (const p of part.split(/\n\s*\n/)) if (p.trim()) out.push(p.replace(/[ \t]+/g, ' ').trim()); });
  };
  add(x);
  while (out[0] === '\f') out.shift();
  return out.length ? out : [WORN];
}
// greedy word wrap; a word wider than the line is cut by characters; '\n' inside a paragraph is a hard break
export function wrap(par, width, measure = s => s.length) {
  const lines = [];
  for (const hard of String(par).split('\n')) {
    let cur = '';
    for (const w of hard.split(' ').filter(Boolean)) {
      const t = cur ? cur + ' ' + w : w;
      if (measure(t) <= width) { cur = t; continue; }
      if (cur) lines.push(cur);
      if (measure(w) <= width) { cur = w; continue; }
      let piece = '';
      for (const ch of w) { if (measure(piece + ch) > width && piece) { lines.push(piece); piece = ch; } else piece += ch; }
      cur = piece;
    }
    lines.push(cur);
  }
  return lines;
}
// pages: arrays of lines ('' = the gap between paragraphs); never a gap at the top of a page
export function paginate(input, { width = 30, lines = 12, measure } = {}) {
  const per = Math.max(3, lines | 0), pages = [];
  let page = [];
  const flush = () => { while (page.length && page[page.length - 1] === '') page.pop(); if (page.length) pages.push(page); page = []; };
  for (const p of paragraphs(input)) {
    if (p === '\f') { flush(); continue; }
    if (page.length) { if (page.length + 1 >= per) flush(); else page.push(''); }
    for (const l of wrap(p, width, measure)) { if (page.length >= per) flush(); page.push(l); }
  }
  flush();
  return pages.length ? pages : [[WORN]];
}

// ---------- which kind of thing is this ----------
export function readerKind(L = {}, nPages = 1) {
  if (L.kind && /^(note|scroll|letter|book)$/.test(L.kind)) return L.kind;
  const t = String(L.title || '');
  if (L.realm || L.seal || /letter|^from |note$|'s note/i.test(t)) return 'letter';
  if (/scroll|roll|decree|writ|chart|signpost|boundary|law|inscription|tally/i.test(t) || /signpost|boundary|waystone/.test(L.kindOf || '')) return 'scroll';
  if (/\bpage$|\bleaf$/i.test(t)) return 'note';
  if (L.book || /book|log|ledger|journal|saga|chronicle|tome|codex/i.test(t)) return 'book';
  return nPages > 2 ? 'book' : 'note';
}

// a torn edge for a note: a ragged polygon, the same for the same title
function tornClip(seed) {
  let s = (seed >>> 0) || 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pts = [], n = 14;
  for (let i = 0; i <= n; i++) pts.push(`${(i / n * 100).toFixed(1)}% ${(r() * 2.2).toFixed(1)}%`);
  for (let i = 1; i <= n; i++) pts.push(`${(100 - r() * 1.6).toFixed(1)}% ${(i / n * 100).toFixed(1)}%`);
  for (let i = n - 1; i >= 0; i--) pts.push(`${(i / n * 100).toFixed(1)}% ${(100 - r() * 3.2).toFixed(1)}%`);
  for (let i = n - 1; i >= 1; i--) pts.push(`${(r() * 1.6).toFixed(1)}% ${(i / n * 100).toFixed(1)}%`);
  return `polygon(${pts.join(',')})`;
}
const hashStr = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

// the page box's font, measured once per open (falls back to monospace counting without a canvas)
function measurer(el) {
  try {
    const cs = getComputedStyle(el), c = document.createElement('canvas').getContext('2d');
    if (!c?.measureText) return null;
    c.font = `${cs.fontWeight || 400} ${cs.fontSize} ${cs.fontFamily}`;
    const ls = parseFloat(cs.letterSpacing) || 0;
    const raw = (t) => c.measureText(t).width + ls * t.length;
    if (!(raw('MMMM') > 0)) return null;
    // the canvas may not have the page's font yet (or shapes it a little differently): a probe line in the page
    // itself gives the true width, and the canvas widths are scaled to it
    const probe = document.createElement('span'), ref = 'The quick brown fox jumps over the lazy dog, 0123456789. AWMQ';
    probe.textContent = ref; probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;left:0;top:0';
    el.appendChild(probe); const real = probe.getBoundingClientRect().width; probe.remove();
    const k = real > 0 ? real / raw(ref) : 1;
    return (t) => raw(t) * k;
  } catch { return null; }
}

// ---------- the screen ----------
// L: { title, pages | text, kind?, from?, seal?, realm? }; key: the lore event key (game.events 'lore')
export function openReader(ui, L, key) {
  const g = ui.game, title = String(L?.title || 'Inscription');
  const src = L?.pages ?? L?.text ?? WORN;
  const narrow = (globalThis.innerWidth || 1280) < 620;
  let kind = readerKind(L, paragraphs(src).length);
  const spread = kind === 'book' && !narrow;
  const seed = hashStr(title + '|' + (L?.from ?? ''));

  const panel = $('div', `reader r-${kind}${spread ? ' spread' : ''}`);
  const sheet = $('div', 'r-sheet');
  if (kind === 'note' || kind === 'letter') sheet.style.clipPath = tornClip(seed);
  const head = $('div', 'r-title', esc(title));
  const leaves = spread ? [$('div', 'r-page left'), $('div', 'r-page right')] : [$('div', 'r-page')];
  const body = $('div', 'r-body'); body.append(...leaves);
  sheet.append(head, body);
  if (kind === 'letter') { const s = $('img', 'r-seal'); s.src = sealSprite(seed); s.alt = ''; sheet.appendChild(s); }
  panel.appendChild(sheet);
  const nav = $('div', 'r-nav'), prev = $('button', 'btn small r-prev', '&#8249;'), pg = $('span', 'r-pg'), next = $('button', 'btn small r-next', '&#8250;'), shut = $('button', 'btn small r-close', '&#10005;');
  prev.setAttribute?.('aria-label', 'previous page'); next.setAttribute?.('aria-label', 'next page'); shut.setAttribute?.('aria-label', 'close');
  nav.append(prev, pg, next, shut); panel.appendChild(nav);

  const scr = ui.show(panel, { dark: true, reader: true });
  // measure the real page now that it is in the document; pages are laid out to fit it exactly
  let pages = [[WORN]];
  const layout = () => {
    for (const el of leaves) el.style.height = '';
    const box = leaves[0], m = measurer(box);
    const cs = (() => { try { return getComputedStyle(box); } catch { return null; } })();
    const fs = parseFloat(cs?.fontSize) || 14, lh = (parseFloat(cs?.lineHeight) || fs * 1.45);
    const w = (box.clientWidth || 0) - (parseFloat(cs?.paddingLeft) || 0) - (parseFloat(cs?.paddingRight) || 0);
    const h = (box.clientHeight || 0) - (parseFloat(cs?.paddingTop) || 0) - (parseFloat(cs?.paddingBottom) || 0);
    pages = m && w > 40 && h > 40 ? paginate(src, { width: w - 4, lines: Math.floor(h / lh), measure: m }) : paginate(src, { width: 32, lines: 11 });
  };
  // a one-page note or scroll sits snug around its words; anything longer keeps the full page
  const fit = () => { if (spread) return; const one = pages.length === 1; for (const el of leaves) el.style.height = one ? 'auto' : ''; };
  layout(); fit();
  const step = spread ? 2 : 1;
  let at = 0;
  const fill = (el, i) => { const ls = pages[i]; el.innerHTML = ls ? ls.map(l => l ? `<div class="r-line">${esc(l)}</div>` : '<div class="r-gap"></div>').join('') : ''; el.classList.toggle('blank', !ls); };
  const draw = () => {
    leaves.forEach((el, k) => fill(el, at + k));
    const last = at + step >= pages.length;
    prev.disabled = at === 0; next.disabled = last;
    const show = pages.length > step; prev.style.visibility = next.style.visibility = show ? '' : 'hidden';
    pg.textContent = show ? `${Math.floor(at / step) + 1} / ${Math.ceil(pages.length / step)}` : '';
  };
  let turning = false;
  const turn = (d) => {
    const to = at + d * step; if (turning || to < 0 || to >= pages.length) return;
    turning = true; g.audio?.play?.('page');
    const leaf = leaves[d > 0 ? leaves.length - 1 : 0];
    panel.classList.add(d > 0 ? 'turn-next' : 'turn-prev');
    setTimeout(() => { at = to; draw(); leaf.classList.add('settle'); panel.classList.remove('turn-next', 'turn-prev'); setTimeout(() => { leaf.classList.remove('settle'); turning = false; }, 160); }, 150);
  };
  prev.onclick = () => turn(-1); next.onclick = () => turn(1); shut.onclick = () => ui.close();
  // keys: arrows / A D / page keys turn, Enter or Space turn on (and close at the end); Esc closes (ui.escape)
  const onKey = (e) => {
    if (ui.screen !== scr) { removeEventListener('keydown', onKey, true); return; }
    const k = e.code;
    if (k === 'ArrowRight' || k === 'KeyD' || k === 'PageDown') { turn(1); e.preventDefault?.(); }
    else if (k === 'ArrowLeft' || k === 'KeyA' || k === 'PageUp') { turn(-1); e.preventDefault?.(); }
    else if (k === 'Enter' || k === 'Space') { if (at + step >= pages.length) ui.close(); else turn(1); e.preventDefault?.(); }
  };
  globalThis.addEventListener?.('keydown', onKey, true);
  if (scr) { const prevClose = scr.onClose; scr.onClose = () => { globalThis.removeEventListener?.('keydown', onKey, true); globalThis.removeEventListener?.('resize', onSize); prevClose?.(); }; }
  // a swipe turns the page on touch
  let sx = null;
  sheet.addEventListener?.('touchstart', (e) => { sx = e.touches?.[0]?.clientX ?? null; }, { passive: true });
  sheet.addEventListener?.('touchend', (e) => { const x = e.changedTouches?.[0]?.clientX; if (sx != null && x != null && Math.abs(x - sx) > 40) turn(x < sx ? 1 : -1); sx = null; }, { passive: true });
  draw();
  // fonts may land after the first layout, and a phone turns: lay out again (the same words stay in view)
  const relayout = () => {
    if (ui.screen !== scr) { globalThis.removeEventListener?.('resize', onSize); return; }
    const first = pages[at]?.find(Boolean), before = pages.slice(0, at).flat().filter(Boolean).length;
    layout(); fit();
    let i = 0, n = 0; while (i < pages.length - 1 && n + pages[i].filter(Boolean).length <= before) { n += pages[i].filter(Boolean).length; i++; }
    if (first && !pages[i]?.includes(first)) { const j = pages.findIndex(p => p.includes(first)); if (j >= 0) i = j; }
    at = i - (i % step); draw();
  };
  let rt = 0; const onSize = () => { clearTimeout(rt); rt = setTimeout(relayout, 120); };
  globalThis.addEventListener?.('resize', onSize);
  try { document.fonts?.ready?.then?.(relayout); } catch {}
  g.audio?.play?.(kind === 'letter' || kind === 'note' || /letter|chart/i.test(title) ? 'letter' : 'book_open');   // a note, book or letter opened (audio/moments.js)
  g.events?.emit?.('lore', key);
  return { scr, pages: () => pages, kind };
}
