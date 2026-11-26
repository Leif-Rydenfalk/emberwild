// Arcane enchantments: three offers per item, scaled by nearby bookshelves, paid in levels + azurite.
import { ITEMS } from './blocks.js';
import { mulberry } from './noise.js';

export const ENCHANTS = [
  { key: 'swiftdig', name: 'Swiftdig', max: 5, applies: d => ['pick', 'axe', 'shovel', 'hoe'].includes(d?.tool) },
  { key: 'bounty', name: 'Bounty', max: 3, applies: d => d?.tool === 'pick' || d?.tool === 'shovel' },
  { key: 'endurance', name: 'Endurance', max: 3, applies: d => !!d?.durability },
  { key: 'keen', name: 'Keen Edge', max: 5, applies: d => d?.tool === 'sword' || d?.tool === 'axe' },
  { key: 'flamebrand', name: 'Flamebrand', max: 2, applies: d => d?.tool === 'sword' },
  { key: 'thrust', name: 'Thrust', max: 2, applies: d => d?.tool === 'sword' },
  { key: 'spoils', name: 'Spoils', max: 3, applies: d => d?.tool === 'sword' },
  { key: 'power', name: 'Power', max: 5, applies: d => d?.name === 'bow' },
  { key: 'flame', name: 'Flame', max: 1, applies: d => d?.name === 'bow' },
  { key: 'warding', name: 'Warding', max: 4, applies: d => !!d?.armor },
  { key: 'featherstep', name: 'Featherstep', max: 4, applies: d => d?.armor?.slot === 3 },
  { key: 'gills', name: 'Gills', max: 3, applies: d => d?.armor?.slot === 0 },
];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
const GLYPH = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
export function enchantName(key, lvl) {
  const e = ENCHANTS.find(x => x.key === key);
  return (e ? e.name : key) + (e && e.max > 1 ? ' ' + ROMAN[lvl] : '');
}
export function rollEnchants(id, shelves, seed) {
  const d = ITEMS[id], r = mulberry(seed + id * 31);
  const pool = ENCHANTS.filter(e => e.applies(d));
  if (!pool.length) return [];
  const b = Math.min(15, shelves);
  const base = 1 + Math.floor(r() * 8) + Math.floor(b / 2) + Math.floor(r() * (b + 1));
  const levels = [Math.max(1, Math.floor(base / 3)), Math.floor(base * 2 / 3) + 1, Math.max(base, b * 2)];
  return levels.map((lv, k) => {
    const e = pool[Math.floor(r() * pool.length)];
    const lvl = Math.max(1, Math.min(e.max, Math.round((lv / 30) * e.max + r() * 0.8)));
    let bonus = null;
    if (k === 2 && pool.length > 1 && r() < 0.5) { const e2 = pool.filter(x => x !== e)[Math.floor(r() * (pool.length - 1))]; bonus = { key: e2.key, lvl: Math.max(1, Math.ceil(e2.max / 2)) }; }
    let glyphs = ''; for (let i = 0; i < 6; i++) glyphs += GLYPH[Math.floor(r() * GLYPH.length)];
    return { key: e.key, lvl, level: lv, glyphs, bonus };
  });
}
