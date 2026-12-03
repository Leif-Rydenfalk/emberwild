// Living bookshelves (Leif's approved idea 7): a shelf is what stands on it. Its motes take the colour of the books
// there are most of (thicker the rarer they are), now and then a page whispers, books that disagree quarrel, and a
// book taken from a village's shelf cries out (once; nothing else happens: put it back and it hushes).
// Only shelves that have been opened (they have a block entity) near the player are looked at, every two seconds.
import { system } from '../registry.js';
import { CATEGORIES } from '../magic/books.js';
import { isShelf } from '../shelves.js';

export const SHELVES = { every: 40, near: 12, folk: 16, whisper: 0.15, most: 6 };
export const OPPOSED = [['bestiary', 'herbalism'], ['bestiary', 'lore'], ['enchant', 'recipes'], ['alchemy', 'aspects']];
const colour = (cat) => parseInt(CATEGORIES[cat].color.slice(1), 16);
const booksIn = (items) => (items || []).flatMap((s) => (!s ? [] : Array.isArray(s.items) ? booksIn(s.items) : s.book && CATEGORIES[s.book.cat] ? [s.book] : []));

// what a shelf's books make it: { cat, color, power 1..4, argue: [a, b] | null } or null for plain paper
export function moodOf(items) {
  const books = booksIn(items); if (!books.length) return null;
  const n = {}; let power = 0;
  for (const b of books) { n[b.cat] = (n[b.cat] || 0) + 1; power = Math.max(power, (b.r | 0) + 1); }
  const cat = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  return { cat, color: colour(cat), power, argue: OPPOSED.find(([a, b]) => n[a] && n[b]) || null };
}

const seen = new Map();      // shelf key -> books there at the last look
const told = new Set();      // quarrelling shelves already spoken of
export function resetShelves() { seen.clear(); told.clear(); }

export function tickShelves(g, rnd = Math.random) {
  const p = g.player?.pos; if (!p || !g.blockEntities) return;
  const prefix = (g.world.dim | 0) + ':';
  let shown = 0;
  for (const [k, be] of g.blockEntities) {
    if (be.type !== 'bookshelf' || !k.startsWith(prefix)) continue;
    const [x, y, z] = k.slice(prefix.length).split(',').map(Number);
    if (Math.abs(x - p.x) > SHELVES.near || Math.abs(z - p.z) > SHELVES.near || Math.abs(y - p.y) > 6) { seen.delete(k); continue; }
    if (!isShelf(g.world.get(x, y, z))) { seen.delete(k); continue; }
    const count = booksIn(be.items).length, before = seen.get(k);
    seen.set(k, count);
    const village = !be.mine && (g.entities?.list || []).some((e) => !e.dead && (e.folk || e.def?.folk) && Math.hypot(e.pos.x - x, e.pos.z - z) < SHELVES.folk);
    if (village && before !== undefined && count < before) {
      g.audio?.mob?.('rift_wisp', 'hurt', Math.hypot(p.x - x, p.z - z)); g.particles?.glints?.(x + 0.5, y + 0.8, z + 0.5, 0xff4040, 12, 0.8);
      g.ui?.toast?.('The book cries out as it leaves its shelf. Put it back and it will hush.');
    }
    const m = moodOf(be.items); if (!m || shown >= SHELVES.most) continue;
    shown++;
    g.particles?.glints?.(x + 0.5, y + 1.1, z + 0.5, m.color, m.power, 0.5);
    if (m.argue) {
      g.particles?.glints?.(x + 0.2, y + 0.9, z + 0.5, colour(m.argue[0]), 2, 0.3); g.particles?.glints?.(x + 0.8, y + 0.9, z + 0.5, colour(m.argue[1]), 2, 0.3);
      if (!told.has(k)) { told.add(k); g.ui?.toast?.('Two books on this shelf do not agree.'); }
    } else told.delete(k);
    if (rnd() < (m.argue ? SHELVES.whisper * 3 : SHELVES.whisper)) g.audio?.play?.('page', { x: x + 0.5, y: y + 0.5, z: z + 0.5 });
  }
}
export const livingShelves = system({
  name: 'living_shelves',
  tick(g) { if (g.ticks % SHELVES.every === 0) tickShelves(g); },
  load() { resetShelves(); },
});
