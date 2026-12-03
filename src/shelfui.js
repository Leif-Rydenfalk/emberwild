// The bookshelf, open (Leif 2026-11-30: "i should be able to open bookshelves and look inside like a chest and isnert
// and take out books. but with a nicer custom bookshelf ui for it ... differnet books and teh texture changes with the
// books and enchanted books must llook enchanted and the more power teh more pwoerful and special it shoudl look").
// The chest's own slots and rules (ui.chestScreen), drawn as wooden boards with the books standing as spines.
// spineSpec is pure; spineIcon paints it as 16x24 pixel art.
import { bookMeta, leafCount } from './stacking.js';

// leather colours of ordinary books
export const LEATHER = ['#6a2a22', '#2f4a30', '#27344f', '#5a4020', '#4a2848', '#38383c', '#6b4a2e', '#1f4a4a'];
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const enchSum = (st) => st?.items?.length ? st.items.reduce((t, x) => t + enchSum(x), 0) : Object.values(st?.ench || {}).reduce((t, l) => t + (l | 0), 0);

// one slot's look: { books: [{ color, h, gilt }] (1..4 spines), power: 0..3 (none, enchanted, strong, great), rarity }
export function spineSpec(st) {
  if (!st) return null;
  const leaves = []; const walk = (x) => { if (x?.items?.length) x.items.forEach(walk); else if (x) for (let i = 0; i < Math.min(4, x.n || 1); i++) leaves.push(x); };
  walk(st);
  const books = leaves.slice(0, 4).map((b, i) => {
    const m = bookMeta(b), h = hash(`${b.id}|${b.title || b.book?.title || ''}|${JSON.stringify(b.ench || '')}|${i}`);
    return { color: b.ench ? '#3a2466' : LEATHER[h % LEATHER.length], h: 17 + ((h >>> 5) % 6), gilt: m.rarity >= 2 || m.quality >= 2 };
  });
  const e = enchSum(st), rarity = Math.max(0, ...leaves.map(b => bookMeta(b).rarity));
  return { books, power: e <= 0 ? 0 : e < 3 ? 1 : e < 6 ? 2 : 3, rarity, n: st.items ? leafCount(st) : st.n || 1 };
}

const cache = new Map();
export function spineIcon(st) {
  const s = spineSpec(st); if (!s) return '';
  const key = JSON.stringify(s); let url = cache.get(key); if (url) return url;
  const c = document.createElement('canvas'); c.width = 16; c.height = 24;
  const g = c.getContext('2d'), px = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const wide = s.books.length === 1 ? 10 : s.books.length === 2 ? 6 : s.books.length === 3 ? 5 : 4;
  let x = Math.floor((16 - wide * s.books.length) / 2);
  for (const b of s.books) {
    const top = 24 - b.h;
    px(x, top, wide, b.h, '#0e0806');                       // outline
    px(x + 1, top + 1, wide - 2, b.h - 1, b.color);
    px(x + 1, top + 1, 1, b.h - 1, 'rgba(255,255,255,0.18)');   // the lit edge of the spine
    const band = b.gilt || s.power >= 2 ? '#e8c050' : '#c0b090';
    px(x + 1, top + 3, wide - 2, 1, band); px(x + 1, 21, wide - 2, 1, band);
    if (b.gilt) px(x + 1, top + 5, wide - 2, 1, '#b08828');
    if (s.power) for (let k = 0; k < s.power; k++) px(x + 1 + ((k + x) % Math.max(1, wide - 2)), top + 7 + k * 3, 1, 1, '#d8a8ff');   // runes, more of them with power
    x += wide;
  }
  url = c.toDataURL(); cache.set(key, url);
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return url;
}

// open the shelf: the chest screen with its slots turned into shelf places
export function openShelf(ui, slots, title, opts) {
  ui.chestScreen(slots, title, { accepts: 'books', ...opts });
  const el = ui.screen?.el; if (!el?.querySelector) return;
  const panel = el.querySelector('.panel'), part = el.querySelector('.chest-part'); if (!part) return;
  panel?.classList.add('shelfui');
  if (part.style) part.style.gridTemplateColumns = `repeat(${slots.length}, var(--slot))`;   // as wide as its places
  [...part.children].forEach((cell, i) => { cell._spine = true; ui.fillSlot(cell, slots[i]); cell._fk = ui.fillKey(slots[i]); });
}
