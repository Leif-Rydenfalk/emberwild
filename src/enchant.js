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
  const pool = d?.name === 'book' ? ENCHANTS : ENCHANTS.filter(e => e.applies(d));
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

// ---------- anvil / grindstone ----------
const REPAIR_MAT = { wooden: 'oak_planks', stone: 'cobblestone', iron: 'iron_ingot', skycrystal: 'skycrystal' };
const isBook = (st) => ITEMS[st?.id]?.name === 'enchanted_book';
function repairMaterial(d) {
  for (const t in REPAIR_MAT) if (d.name.startsWith(t + '_')) return REPAIR_MAT[t];
  return null;
}
// -> { result, cost, use: number of right-hand items consumed, tooExpensive } or null when nothing happens
export function anvilCombine(left, right, rename, creative) {
  if (!left) return null;
  const ld = ITEMS[left.id], out = JSON.parse(JSON.stringify(left));
  let cost = 0, use = 0, changed = false;
  if (right) {
    const rd = ITEMS[right.id];
    const mat = ld.durability && repairMaterial(ld);
    if (mat && rd.name === mat && left.dmg > 0) {
      // each unit of the tool's own material mends a quarter
      let dmg = left.dmg;
      while (dmg > 0 && use < right.n) { dmg = Math.max(0, dmg - Math.ceil(ld.durability / 4)); use++; cost++; }
      out.dmg = dmg; changed = true;
    } else if (right.id === left.id || isBook(right)) {
      if (right.id === left.id && ld.durability) {
        const keep = (ld.durability - (left.dmg || 0)) + (ld.durability - (right.dmg || 0)) + Math.floor(ld.durability * 0.12);
        const dmg = Math.max(0, ld.durability - keep);
        if (dmg < (left.dmg || 0)) { out.dmg = dmg; cost += 2; changed = true; }
      }
      const re = right.ench || {};
      for (const k in re) {
        const e = ENCHANTS.find(x => x.key === k); if (!e) continue;
        if (!(isBook(left) || e.applies(ld))) { cost += 1; continue; }
        const cur = (out.ench || {})[k] || 0, add = re[k];
        const lvl = Math.min(e.max, cur === add ? cur + 1 : Math.max(cur, add));
        if (lvl !== cur) { out.ench = out.ench || {}; out.ench[k] = lvl; changed = true; }
        cost += lvl * (isBook(right) ? 1 : 2);
      }
      use = 1;
    } else return null;
  }
  if (rename !== undefined && rename !== (left.name || '')) { out.name = rename || undefined; cost += 1; changed = true; }
  if (!changed) return null;
  const work = Math.max(left.work || 0, right?.work || 0);
  cost += (2 ** (left.work || 0) - 1) + (right ? 2 ** (right.work || 0) - 1 : 0);
  out.work = work + 1;
  if (right && left.m !== undefined) out.m = +(((left.m || 0) + (right.m || 0)) / 2).toFixed(4);
  return { result: out, cost: Math.max(1, cost), use: Math.max(use, right ? 1 : 0), tooExpensive: cost >= 40 && !creative };
}
// grindstone: strip enchantments (books become plain books), return a little experience
export function grind(stack) {
  if (!stack?.ench) return null;
  let xp = 0; for (const k in stack.ench) xp += stack.ench[k] * 3;
  const out = JSON.parse(JSON.stringify(stack)); delete out.ench; out.work = 0;
  if (isBook(stack)) { out.id = ITEMS_BY_NAME('book'); }
  return { result: out, xp: Math.ceil(xp * (0.5 + Math.random() * 0.5)) };
}
function ITEMS_BY_NAME(n) { for (const id in ITEMS) if (ITEMS[id].name === n) return +id; return 0; }
