// The kingdom's things (content in src/content/kingdom.js): Leif 2026-11-29: "write the law or order (book and quill,
// paper) -> craft your sigil (diamonds + gold) -> empower it at the enchanting table with magic power and XP ->
// combine sigil and law in a crafting grid -> deliver."
//   writing      use a Note (paper and ink, the Pile's), a Scroll or a Book and Quill: a page opens to write on.
//                What you write is what the order says: the words are read for what it asks (law.js readTerms:
//                light, farm, defend, build, school, sanctuary, levy, tribute, roads, trade; and for a writ the
//                deeds: walls, levy 200, muster wizards, march to <a place>, scout north, send tribute ...).
//   the sigil    gold ingots round a diamond (shaped), plain until you empower it: use it on an enchanting table
//                and it takes your experience levels (up to 30) and a tenth of your magic power into itself, its
//                power the more for both (stack.sigil.p 0..1; it can be empowered again).
//   sealing      a written Note + the sigil -> a Sealed Writ; a written Scroll + the sigil -> a Sealed Scroll; a
//                written Book and Quill + the sigil -> a Book of Law (the sigil is spent: "That's one law").
//                stack.order = { kind, text, terms, verbs, to, dir, a (the sigil's power), from, by, title }.
//   delivery     use the sealed thing on a lectern in a settlement: a law becomes one of its laws, a writ posts its
//                jobs, a scroll is copied by the hall's clerks to every settlement it names or to all near
//                (within SCROLL_R). Or hand it to a villager (sneak-use, talk.js) to carry: a messenger.
//   standing     used on a pot (sneaking), farmland or a chest it is a standing order there instead (src/realm/orders.js:
//                cook, feast, farm, move, trade); handed to a villager with "follow / join my army" it swears them in.
// The order's medium weighs its authority (standing.js MEDIUM: paper < scroll < book).
import { BLOCKS, BY_NAME as B, ITEMS } from '../blocks.js';
import { HOOKS } from '../registry.js';
import { shaped, shapeless } from '../recipes.js';
import { R, nameOf } from './state.js';
import { readTerms, deliverLaw, postJob } from './law.js';
import { willing, pkeyOf } from './standing.js';
import { nearest, FLAG } from './model.js';
import { baseline } from '../magic/power.js';

export const ITEM = { maxLevels: 30, potShare: 0.1, SCROLL_R: 1500, LECTERN_R: 160 };
const SEALED = { sealed_writ: 'paper', sealed_scroll: 'scroll', law_book: 'book' };
const WRITABLE = new Set(['note', 'scroll', 'quill_book']);
const cl = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const nameOfId = id => ITEMS[id]?.name || BLOCKS[id]?.name;
export const sealedOf = st => (st && SEALED[nameOfId(st.id)] && st.order ? st.order : null);

// ---------- the sigil ----------
// empower: levels and a share of the pot go into it; its power p grows with both (diminishing)
export function empowerGain(levels, pts) { return cl(1 - Math.exp(-(levels / 24 + pts / 4000))); }
export function empower(p, st) {
  const lv = Math.min(ITEM.maxLevels, p.level | 0); if (lv < 1 && p.mode !== 'creative') return null;
  const pot = p.pot ||= { v: 1, pts: 0, by: {} }, take = Math.floor((pot.pts || 0) * ITEM.potShare);
  const gain = empowerGain(lv, take) * (0.5 + 0.5 * cl(baseline(p) / 0.4));
  const s = st.sigil ||= { p: 0, lv: 0, pts: 0, by: null };
  s.p = +(1 - (1 - s.p) * (1 - gain)).toFixed(4); s.lv += lv; s.pts += take; s.by = s.by || 'p';
  p.spendLevels(lv); pot.pts -= take; pot.by.sigil = (pot.by.sigil || 0) - take;
  st.lore = s.p > 0.75 ? 'heavy with you; it hums' : s.p > 0.4 ? 'warm in the hand' : 'faintly warm';
  return s;
}

// ---------- the writing page ----------
export function writeScreen(g, st) {
  const ui = g.ui; if (!ui?.show || typeof document === 'undefined') return false;
  const panel = document.createElement('div'); panel.className = 'panel book realm-write';
  const title = document.createElement('input'); title.className = 'book-title'; title.maxLength = 40; title.value = st.title || ''; title.placeholder = '';
  const ta = document.createElement('textarea'); ta.className = 'page'; ta.maxLength = 600; ta.rows = 9; ta.value = st.text || '';
  ta.style.cssText = 'width:100%;min-height:12em;background:transparent;border:0;resize:none;font:inherit;color:inherit;outline:none';
  title.style.cssText = 'width:100%;background:transparent;border:0;font:inherit;color:inherit;outline:none;text-align:center';
  const done = document.createElement('button'); done.className = 'btn small'; done.textContent = 'Done';
  const keep = () => { st.text = ta.value.slice(0, 600); st.title = title.value.slice(0, 40) || undefined; };
  for (const el of [ta, title]) el.addEventListener('keydown', e => { e.stopPropagation(); if (e.code === 'Escape') { keep(); ui.close(); } });
  done.onclick = () => { keep(); g.audio?.play?.('page'); ui.close(); };
  panel.append(title, ta, done);
  const scr = ui.show(panel); if (scr) scr.onClose = keep;
  setTimeout(() => ta.focus?.(), 30);
  return true;
}

// ---------- sealing in the grid ----------
function sealOrder(g, st, units) {
  const sig = units.find(u => u && nameOfId(u.id) === 'sigil'), page = units.find(u => u && WRITABLE.has(nameOfId(u.id)));
  const kind = nameOfId(st.id), from = SEALED[kind];
  const text = page?.text || '', p = g?.player;
  const names = R.W && p?.pos ? knownNamesNear(g, p.pos.x, p.pos.z) : null;
  const read = readTerms(text, [], names);
  st.order = { kind, from, text, title: page?.title || null, terms: read.terms, verbs: read.verbs, to: read.to, dir: read.dir, a: +(sig?.sigil?.p || 0.05).toFixed(4), by: g ? pkeyOf(g) : 'p' };
  if (page?.title) st.name = page.title;
  st.lore = text ? text.slice(0, 40) + (text.length > 40 ? '...' : '') : 'blank, but sealed';
}
function knownNamesNear(g, x, z, r = 6000) {
  const W = R.W, out = [];
  for (const i of W.G.near(x, z, r)) if (W.S.alive[i]) { const n = nameOf(i); if (n) out.push([n, i]); }
  out.sort((a, b) => b[0].length - a[0].length);
  return out;
}

// ---------- delivery ----------
// what a sealed thing does when it reaches settlement i (by its lectern, or carried there)
export function deliverOrder(g, W, i, o) {
  if (!o || !(i >= 0)) return null;
  const w = willing(g, 's:' + i, { verb: o.kind === 'law_book' ? 'law' : 'help', authority: o.a, from: o.from, settlement: String(i) });
  const out = { i, w, law: null, jobs: [] };
  if (Object.keys(o.terms || {}).length && (o.kind !== 'sealed_writ' || !o.verbs?.length)) out.law = deliverLaw(W, i, { terms: o.terms, a: o.a, from: o.from, by: o.by, title: o.title }, w);
  if (o.kind !== 'law_book') for (const v of o.verbs || []) { const j = postJob(W, { verb: v.verb, n: v.n, farm: v.farm, i, to: o.to ?? null, dir: o.dir, a: o.a, from: o.from, by: o.by }); if (j) out.jobs.push(j); }
  return out;
}
// a scroll: to every settlement it names, else to all near the hall it reaches (messengers walk each copy)
export function scrollTargets(W, i, o) {
  if (o.to != null) return [o.to];
  const S = W.S, out = [];
  for (const j of W.G.near(S.x[i], S.z[i], ITEM.SCROLL_R)) if (j !== i && S.alive[j] && !(S.flags[j] & FLAG.evil) && S.owner[j] < 0 && Math.hypot(S.x[j] - S.x[i], S.z[j] - S.z[i]) < ITEM.SCROLL_R) out.push(j);
  return out;
}
function atLectern(g, hit, st) {
  const W = R.W, o = sealedOf(st); if (!W || !o) return false;
  const i = nearest(W.S, W.G, hit.x, hit.z, ITEM.LECTERN_R, j => !(W.S.flags[j] & FLAG.evil)); if (i < 0) return false;
  const p = g.player;
  const res = deliverOrder(g, W, i, o); R.dirty = true;
  if (o.kind === 'sealed_scroll') for (const j of scrollTargets(W, i, o)) (W.posts ||= []).push({ kind: 'scroll', from: i, to: j, law: Object.keys(o.terms || {}).length ? { terms: o.terms, a: o.a, from: o.from, by: o.by, title: o.title } : null, writ: o.verbs?.length ? { verbs: o.verbs, a: o.a, from: o.from, to: null, dir: o.dir, by: o.by } : null, at: W.hour, t: 0 });
  p.consumeHeld(1);
  const x = hit.x + 0.5, y = hit.y + 1.2, z = hit.z + 0.5;
  g.particles?.runes?.(x, y, z, res.w > 0.4 ? 0xe8c040 : 0x8080a0, 6, 0.6, 1);
  g.audio?.play?.(res.w > 0.4 ? 'page' : 'click');
  g.events?.emit?.('realm', 'delivered', { i, kind: o.kind, w: res.w });
  return true;
}
// hand a sealed thing to a villager: they carry it (to the place it names, or home)
export function postItem(g, W, st, i, e) {
  const o = sealedOf(st); if (!o) return;
  R.dirty = true;
  const to = o.to ?? i; if (!(to >= 0)) return;
  const law = Object.keys(o.terms || {}).length && o.kind !== 'sealed_writ' ? { terms: o.terms, a: o.a, from: o.from, by: o.by, title: o.title } : (o.kind === 'sealed_writ' && !o.verbs?.length && Object.keys(o.terms || {}).length ? { terms: o.terms, a: o.a, from: o.from, by: o.by } : null);
  const writ = o.kind !== 'law_book' && o.verbs?.length ? { verbs: o.verbs, a: o.a, from: o.from, to: o.to ?? null, dir: o.dir, by: o.by } : null;
  if (to === i && i >= 0) { deliverOrder(g, W, i, o); }
  else (W.posts ||= []).push({ kind: o.kind, from: i, to, law, writ, at: W.hour, t: 0, at0: e?.pos ? { x: e.pos.x, z: e.pos.z } : undefined });
  if (o.kind === 'sealed_scroll') for (const j of scrollTargets(W, to, o)) (W.posts ||= []).push({ kind: 'scroll', from: to, to: j, law, writ, at: W.hour, t: 0 });
  if (e && to !== i) { const S = W.S; e.realmGoal = [S.x[to], S.z[to]]; e.realmStop = 1; setTimeout?.(() => { if (e.realmGoal && !e.dead) e.realmGoal = null; }, 60000); }
}

// ---------- wiring ----------
function wire() {
  const D = n => ITEMS[B[n]];
  if (D('sigil')) D('sigil').useOnBlock = ({ game: g, hit, stack }) => {
    if (!hit || BLOCKS[g.world.get(hit.x, hit.y, hit.z)]?.ui !== 'enchant') return false;
    const s = empower(g.player, stack);
    const x = hit.x + 0.5, y = hit.y + 1.1, z = hit.z + 0.5;
    if (!s) { g.particles?.burst?.(x, y, z, 0x606060, 5); g.audio?.play?.('click'); return true; }
    g.particles?.runes?.(x, y + 0.4, z, 0x9a70ff, 10, 0.8, 1.4); g.audio?.play?.('enchant'); g.events?.emit?.('flag', 'enchanted');
    g.ui?.refresh?.();
    return true;
  };
  for (const n of Object.keys(SEALED)) if (D(n)) D(n).useOnBlock = ({ game: g, hit, stack }) => {
    if (!hit) return false;
    if (BLOCKS[g.world.get(hit.x, hit.y, hit.z)]?.name !== 'lectern') return !!R.postOrder?.(g, hit, stack);   // a standing order at a pot, a field, a chest (orders.js)
    return atLectern(g, hit, stack);
  };
  for (const n of WRITABLE) if (D(n) && !D(n).onUse) D(n).onUse = ({ game: g, stack }) => { if (stack.n > 1) return; writeScreen(g, stack); };
}
wire();
// recipes: the sigil; sealing (HOOKS.craft fills the order from the inputs)
if (B.sigil !== undefined && B.gold_ingot !== undefined && B.skycrystal !== undefined) shaped([' G ', 'GDG', ' G '], { G: B.gold_ingot, D: B.skycrystal }, B.sigil, 1, 'kingdom');
for (const [page, out] of [['note', 'sealed_writ'], ['scroll', 'sealed_scroll'], ['quill_book', 'law_book']]) if (B[page] !== undefined && B[out] !== undefined && B.sigil !== undefined) shapeless([B[page], B.sigil], B[out], 1, 'kingdom');
HOOKS.craft.push((st, units) => { if (st && SEALED[nameOfId(st.id)]) sealOrder(R.game, st, units || []); });
export { SEALED, WRITABLE };
