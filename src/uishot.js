// The UI in player screenshots and reports (Leif 2026-11-30: "why doesnt capture also capture inventory and ui";
// 2026-12-01: "Screenshots must include the ui and inventory and everything the player sees"). src/shots.js grabs the
// WebGL frame; this module paints the HTML overlay (HUD, hotbar, hearts, crosshair, open screens, tooltips, toasts,
// the carried stack, menus, the old-reel vignette) on top of it, so the picture is what the player saw.
// - how: the browser's own renderer, no new dependency. snapshotUI() clones the visible body children (everything but
//   the game canvas) in the same task as the frame grab (sync, ~1-3 ms); everything else is async and off the frame:
//   the page's style sheets (selectors html / body / :root / :hover rewritten onto wrapper divs and marks), only the
//   @font-face rules of fonts the page actually loaded (inlined as data URLs, fetched once), relative image URLs
//   inlined, all serialized into one SVG <foreignObject> image at the viewport's CSS size (so media queries, vw / vh
//   and rem match the page), decoded, and drawn over the frame by shots.js encode().
// - the moment, not the clone's first frame: CSS animations and transitions are frozen at their current computed values
//   (document.getAnimations()), hovered elements keep their :hover look, scrolled panels keep their scroll, inputs keep
//   their typed text, small UI canvases become images
// - left out: the game canvas (drawn under it), the Report panel and the pause menu it came from (shots.js passes them
//   as exclude), anything marked data-noshot, the film grain layer (mix-blend-mode cannot blend across into the frame;
//   the vignette stays)
// - fallback: any failure, a tainted canvas (old Safari) or more than UI_TIMEOUT_MS -> the game frame alone, as before
export const UI_TIMEOUT_MS = 1200;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'META', 'TITLE']);
const MAX_CANVAS_PX = 1024 * 1024;

// the body children that belong in the picture, in DOM (= paint, for equal z-index) order
export function uiRoots(body, gameCanvas, hidden = defaultHidden) {
  const out = [];
  for (const el of body?.children || []) {
    if (!el || el === gameCanvas || SKIP_TAGS.has(el.tagName)) continue;
    if (el.hasAttribute?.('data-noshot')) continue;
    if (el.id === 'boot' && el.classList?.contains('done')) continue;
    if (hidden(el)) continue;
    out.push(el);
  }
  return out;
}
function defaultHidden(el) {
  if (el.style?.display === 'none') return true;
  try { const cs = getComputedStyle(el); return cs.display === 'none' || cs.visibility === 'hidden'; } catch { return false; }
}

// selectors that name the page's root and body point at the wrapper divs; :hover at the hover marks
export function rewriteSelector(sel) {
  return String(sel)
    .replace(/:root\b/g, '.ew-html')
    .replace(/(^|[\s,>+~(])html(?=$|[\s,.:#[>+~)])/g, '$1.ew-html')
    .replace(/(^|[\s,>+~(])body(?=$|[\s,.:#[>+~)])/g, '$1.ew-body')
    .replace(/:hover\b/g, '[data-ewh]');
}

// the font a @font-face rule declares and a loaded FontFace, as one comparable key
export function fontKey(family, weight, range, style) {
  const f = String(family || '').replace(/["']/g, '').trim().toLowerCase();
  let w = String(weight || '400').trim().toLowerCase(); if (w === 'normal') w = '400'; if (w === 'bold') w = '700';
  const r = String(range || 'U+0-10FFFF').replace(/\s+/g, '').toUpperCase(), s = String(style || 'normal').trim().toLowerCase();
  return f + '|' + w + '|' + (r === 'U+0-10FFFF' || r === 'U+0000-10FFFF' ? '*' : r) + '|' + s;
}
// the keys of the fonts the page has loaded (only those go into the picture: the others cost bytes and parse time)
export function loadedFonts(fonts) {
  if (!fonts || typeof fonts[Symbol.iterator] !== 'function') return null;
  const out = new Set(); for (const f of fonts) if (f.status === 'loaded') out.add(fontKey(f.family, f.weight, f.unicodeRange, f.style)); return out;
}

// the url(...) references in a CSS text that are not already data: URLs
export function cssUrls(text) {
  const out = []; const re = /url\(\s*(["']?)([^"')]+)\1\s*\)/g; let m;
  while ((m = re.exec(String(text)))) if (!/^data:/i.test(m[2])) out.push(m[2]);
  return out;
}

const dataCache = new Map();   // absolute URL -> Promise<data URL | null>
function toData(url) {
  let p = dataCache.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.blob() : null)).then((b) => b && new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(b); })).catch(() => null);
    dataCache.set(url, p);
  }
  return p;
}
async function inlineUrls(text, base) {
  const urls = [...new Set(cssUrls(text))]; if (!urls.length) return text;
  const map = new Map(await Promise.all(urls.map(async (u) => { let abs = u; try { abs = new URL(u, base).href; } catch {} return [u, await toData(abs)]; })));
  return text.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (all, q, u) => (map.get(u) ? `url("${map.get(u)}")` : all));
}

// the page's CSS for the picture: rewritten selectors, loaded fonts only, no keyframes (animations are frozen)
function ruleText(r, fonts, out, base) {
  const T = r.type;
  if (T === 1 && !r.cssRules?.length) { out.push(rewriteSelector(r.selectorText) + '{' + r.style.cssText + '}'); return; }
  if (T === 5) {   // @font-face
    const st = r.style, k = fontKey(st.getPropertyValue('font-family'), st.getPropertyValue('font-weight'), st.getPropertyValue('unicode-range'), st.getPropertyValue('font-style'));
    if (!fonts || fonts.has(k)) out.push({ font: r.cssText, base });
    return;
  }
  if (T === 7) return;   // @keyframes
  if ((T === 4 || T === 12) && r.cssRules) {   // @media, @supports
    const inner = []; for (const x of r.cssRules) ruleText(x, fonts, inner, base);
    const head = T === 4 ? '@media ' + r.media.mediaText : '@supports ' + r.conditionText;
    out.push({ group: head, inner }); return;
  }
  out.push(r.cssText);
}
let cssMemo = null;
async function pageCss(doc) {
  const sheets = [...doc.styleSheets]; let sig = sheets.length + ':';
  for (const s of sheets) { try { sig += (s.cssRules?.length || 0) + ','; } catch { sig += 'x,'; } }
  const fonts = loadedFonts(doc.fonts); sig += fonts ? fonts.size : '-';
  if (cssMemo && cssMemo.sig === sig) return cssMemo.p;
  const p = (async () => {
    const parts = [];
    for (const s of sheets) {
      let rules; try { rules = s.cssRules; } catch { continue; }   // cross-origin sheet
      const base = s.href || doc.baseURI; for (const r of rules) ruleText(r, fonts, parts, base);
    }
    const flat = async (list) => (await Promise.all(list.map(async (x) => (typeof x === 'string' ? x : x.font ? inlineUrls(x.font, x.base) : x.group + '{' + (await flat(x.inner)) + '}')))).join('\n');
    return flat(parts);
  })();
  cssMemo = { sig, p }; return p;
}

const FREEZE_CSS = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';

// SYNC, in the same task as the frame grab: a clone of what is on screen now, with its moment frozen in
export function snapshotUI({ doc = globalThis.document, gameCanvas = null, exclude = [] } = {}) {
  if (!doc?.body || typeof doc.body.cloneNode !== 'function') return null;
  const t0 = performance.now(), win = doc.defaultView || globalThis;
  const roots = uiRoots(doc.body, gameCanvas); if (!roots.length) return null;
  const marks = [], mark = (el, k, v = '') => { el.setAttribute(k, v); marks.push([el, k]); };
  const inRoots = (el) => roots.some((r) => r === el || r.contains(el));
  for (const el of exclude) if (el?.setAttribute) mark(el, 'data-ewskip');
  for (const el of doc.querySelectorAll(':hover')) mark(el, 'data-ewh');
  // running animations / transitions: their current values go inline (the clone's own would restart at 0)
  const anim = [];
  try {
    for (const a of doc.getAnimations?.() || []) {
      const el = a.effect?.target; if (!el?.setAttribute || a.effect.pseudoElement || !inRoots(el)) continue;
      const props = new Set(); for (const kf of a.effect.getKeyframes?.() || []) for (const p of Object.keys(kf)) if (!['offset', 'easing', 'composite', 'computedOffset'].includes(p)) props.add(p);
      if (props.size) { const cs = win.getComputedStyle(el), i = anim.length; anim.push([...props].map((p) => { const css = p.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()); return [css, cs.getPropertyValue(css)]; })); mark(el, 'data-ewa', String(i)); }
    }
  } catch {}
  // canvases, typed text and scroll positions need the live element
  const live = [];
  for (const r of roots) for (const el of [r, ...r.getElementsByTagName('*')]) {
    const tag = el.tagName;
    if (tag === 'CANVAS' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.scrollTop || el.scrollLeft) { mark(el, 'data-ewl', String(live.length)); live.push(el); }
  }
  let clones;
  try { clones = roots.map((r) => r.cloneNode(true)); }
  finally { for (const [el, k] of marks) el.removeAttribute(k); }
  const html = doc.documentElement, body = doc.body;
  const wrap = doc.createElement('div'); wrap.className = 'ew-body ' + (body.className || ''); for (const c of clones) wrap.appendChild(c);
  const q = (s) => [...clones.flatMap((c) => (c.matches?.(s) ? [c] : [])), ...clones.flatMap((c) => [...c.querySelectorAll(s)])];
  for (const el of q('[data-ewskip]')) el.remove();
  for (const el of q('.ew-report')) (el.closest('.screen-wrap') || el).remove();
  for (const el of q('[data-noshot], #ew-film .g')) el.remove();
  for (const el of q('[data-ewa]')) { for (const [p, v] of anim[+el.getAttribute('data-ewa')] || []) if (v) el.style.setProperty(p, v); el.removeAttribute('data-ewa'); }
  for (const el of q('[data-ewl]')) {
    const o = live[+el.getAttribute('data-ewl')]; el.removeAttribute('data-ewl'); if (!o) continue;
    if (o.tagName === 'CANVAS') {
      const img = doc.createElement('img');
      for (const a of el.attributes) if (a.name !== 'width' && a.name !== 'height') img.setAttribute(a.name, a.value);
      img.style.width = o.offsetWidth + 'px'; img.style.height = o.offsetHeight + 'px';
      try { if (o.offsetWidth && o.width * o.height <= MAX_CANVAS_PX && o !== gameCanvas) img.setAttribute('src', o.toDataURL()); } catch {}
      el.replaceWith(img); continue;
    }
    if (o.tagName === 'INPUT') { if (o.type === 'checkbox' || o.type === 'radio') { if (o.checked) el.setAttribute('checked', ''); else el.removeAttribute('checked'); } else el.setAttribute('value', o.value); }
    else if (o.tagName === 'TEXTAREA') el.textContent = o.value;
    else if (o.tagName === 'SELECT') { const opts = el.querySelectorAll('option'); opts.forEach((x, i) => { if (i === o.selectedIndex) x.setAttribute('selected', ''); else x.removeAttribute('selected'); }); }
    if (o.scrollTop || o.scrollLeft) { el.style.overflow = 'hidden'; for (const c of el.children) c.style.translate = `${-o.scrollLeft}px ${-o.scrollTop}px`; }
  }
  const cs = win.getComputedStyle(html), bcs = win.getComputedStyle(body);
  return {
    wrap, W: win.innerWidth || html.clientWidth, H: win.innerHeight || html.clientHeight,
    htmlClass: html.className || '', htmlStyle: html.getAttribute('style') || '', bodyStyle: body.getAttribute('style') || '',
    rootFont: cs.fontSize, bodyFont: bcs.fontSize, base: doc.baseURI, doc, ms: performance.now() - t0,
  };
}

// the SVG document text for a snapshot (pure given its inputs: the tests check the frame of it)
export function buildSvg(W, H, css, inner, s = {}) {
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="font-size:${esc(s.rootFont || '16px')}">` +
    `<foreignObject x="0" y="0" width="${W}" height="${H}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" class="ew-html ${esc(s.htmlClass || '')}" style="${esc(s.htmlStyle || '')};position:relative;width:${W}px;height:${H}px;overflow:hidden;margin:0;background:transparent!important;font-size:${esc(s.rootFont || '16px')}">` +
    `<style>${(css + '\n' + FREEZE_CSS).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>` + inner + '</div></foreignObject></svg>';
}

// ASYNC, off the frame: the snapshot as a decoded image of W x H CSS px (or null)
export async function renderUI(snap) {
  if (!snap) return null;
  const t0 = performance.now(), { wrap, doc } = snap;
  wrap.setAttribute('style', `${snap.bodyStyle};position:relative;width:${snap.W}px;height:${snap.H}px;margin:0;overflow:hidden;background:transparent!important;font-size:${snap.bodyFont}`);
  // relative image and style URLs -> data URLs (the SVG image may not load anything)
  const jobs = [];
  for (const img of wrap.querySelectorAll('img[src]')) { const u = img.getAttribute('src'); if (!/^data:/i.test(u)) jobs.push((async () => { let a = u; try { a = new URL(u, snap.base).href; } catch {} const d = await toData(a); if (d) img.setAttribute('src', d); else img.removeAttribute('src'); })()); }
  for (const el of wrap.querySelectorAll('[style*="url("]')) { const st = el.getAttribute('style'); if (cssUrls(st).length) jobs.push(inlineUrls(st, snap.base).then((t) => el.setAttribute('style', t))); }
  let htmlStyle = snap.htmlStyle; if (cssUrls(htmlStyle).length) jobs.push(inlineUrls(htmlStyle, snap.base).then((t) => { htmlStyle = t; }));
  const [css] = await Promise.all([pageCss(doc), ...jobs]);
  const inner = new XMLSerializer().serializeToString(wrap);
  const svg = buildSvg(snap.W, snap.H, css, inner, { ...snap, htmlStyle });
  const img = new Image(); img.decoding = 'async';
  const loaded = new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('ui svg')); });
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await loaded; try { await img.decode?.(); } catch {}
  snap.bytes = svg.length; snap.renderMs = performance.now() - t0;
  return img;
}

// a promise that settles with p's value, or with null after ms (the shot never waits long on the UI)
export function within(p, ms = UI_TIMEOUT_MS) {
  return new Promise((res) => { const t = setTimeout(() => res(null), ms); Promise.resolve(p).then((v) => { clearTimeout(t); res(v ?? null); }, () => { clearTimeout(t); res(null); }); });
}
