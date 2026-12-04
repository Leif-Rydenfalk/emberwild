// Tooltip lines for every kind of stack (Leif: "show the different properties and effects and state" ... "swords,
// tools, everything that has many effects: show them"). One shared layout: each line is { text, color?, dim?, cls? }
// and ui.js turns them into compact coloured rows. Pure (no DOM): tests read the lines directly.
//   stateLines   what this thing is like now: durability, freshness, charges, essence power, quality, rarity,
//                material, origin and maker, temperature or cooked, deeds
//   effectLines  every enchantment, aura/essence bonus and food effect, in real words, good green / bad red
//   runLines     a stack of individuals (stack.units): the one that comes out first and the next different one
//   contentLines a container (bundle, folio, book stack, pile, quiver): take-out order, the first two in full,
//                then a count by kind
import { propLines, propName } from './itemprops.js';
import { ITEMS, BY_NAME } from './blocks.js';
import { EFFECTS } from './effects.js';
import { itemLore } from './lore/voice.js';
import { isPlainShelf } from './shelves.js';
import { deepLines } from './magic/wire.js';
import { ENCH_BY_KEY } from './enchant.js';
import { unitsOf } from './magic/essence.js';
import { identityLines } from './magic/identity.js';
import { forgeLines } from './magic/forge.js';
import { stageOf, shelfLife, STAGES, STAGE_TINT } from './magic/freshness.js';
import { ASPECTS } from './magic/aspects.js';
import { kindOf, variantOf, effectsOf, FORM_DUR, formOf } from './brewing.js';
import { itemRarity, itemQuality, RARITY_NAMES5, QUALITY_NAMES, familyOf, bookMeta, leafCount, capacityOf, isCrate } from './stacking.js';

export const GOOD = '#7cf07c', BAD = '#ff6a5a', NOTE = '#c8bfa8';
export const RARITY_TEXT = ['#f2ecdf', '#7cf07c', '#5ab8ff', '#d088ff', '#ffc95a'];
const roman = (n) => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n] || String(n);
const pct = (f) => `${f >= 1 ? '+' : ''}${Math.round((f - 1) * 100)}%`;
const secs = (t) => `${Math.round((t || 0) / 20)}s`;
const nameOf = (id) => ITEMS[id]?.display || ITEMS[id]?.name || '?';

// what each enchantment does, in a few words (classic numbers)
export const ENCH_WORDS = {
  keen: l => `+${0.5 * l + 0.5} damage`, gravebane: l => `+${2.5 * l} damage to the undead`, chitinbane: l => `+${2.5 * l} damage to crawlers`,
  thrust: l => `knocks back ${l * 3} blocks`, flamebrand: l => `sets foes alight ${4 * l}s`, spoils: l => `+${l} creature drops`,
  widearc: l => `sweeping strikes ${Math.round(l / (l + 1) * 100)}%`, swiftdig: l => `digs faster (+${l * l + 1})`, gentlehand: () => 'blocks drop as themselves',
  bounty: l => `more ore drops (up to ×${l + 1})`, endurance: l => `wears ${l + 1}× slower`, power: l => `+${25 * (l + 1)}% arrow damage`,
  recoil: l => `arrows knock back ${l * 3} blocks`, flame: () => 'burning arrows', boundless: () => 'never uses arrows',
  warding: l => `-${4 * l}% damage taken`, emberward: l => `-${8 * l}% fire damage`, blastward: l => `-${8 * l}% blast damage`, shaftward: l => `-${8 * l}% arrow damage`,
  featherstep: l => `-${12 * l}% fall damage`, gills: l => `+${15 * l}s breath underwater`, tidehand: () => 'digs at full speed underwater',
  bramblehide: l => `${15 * l}% chance to hurt attackers`, tidestride: l => `faster in water (${l}/3)`, rimewalk: l => `freezes water underfoot (${l + 1} wide)`,
  soulstride: l => `faster on soul ground (${l})`, hushstep: l => `+${15 * l}% speed while sneaking`, deepluck: l => `better catches (+${l})`, lurecall: l => `bites ${5 * l}s sooner`,
  homing: l => `returns when thrown (${l})`, undertow: l => `carries you with it in rain or water (${l})`, stormcall: () => 'calls lightning in storms',
  harpoon: l => `+${2.5 * l} damage to sea creatures`, triadshot: () => 'three arrows at once', skewer: l => `arrows pass through ${l} foes`, quickdraw: l => `reloads ${(0.25 * l).toFixed(2)}s faster`,
  rekindle: () => 'experience mends it', clinging: () => 'cannot be taken off', fading: () => 'vanishes when you die',
  mending: () => 'experience mends it', mend: () => 'experience mends it',
};
const isCurse = (k) => /curse|bind|vanish|hex/.test(k) || ENCH_BY_KEY[k]?.curse;
export function enchantLine(k, lvl) {
  const e = ENCH_BY_KEY[k], words = ENCH_WORDS[k]?.(lvl);
  const name = `${e?.name || k}${(e?.max || 1) > 1 || lvl > 1 ? ' ' + roman(lvl) : ''}`;
  return { text: `✦ ${name}${words ? ' — ' + words : ''}`, color: isCurse(k) ? BAD : '#d8b0ff' };
}
export function effectLine(key, level = 1, ticks = 0, chance = 1, prefix = '  ') {
  const fx = EFFECTS[key], p = Math.round((chance ?? 1) * 100);
  return { text: `${prefix}${fx?.glyph || '•'} ${key.replace(/_/g, ' ')}${level > 1 ? ' ' + roman(level) : ''}${ticks ? ' ' + secs(ticks) : ''}${p < 100 ? ` (${p}%)` : ''}`, color: fx?.bad ? BAD : GOOD };
}
// the aura / essence an item carries (Leif: "don't show stuff like +1 damage when things are haunted"): never
// numbers, a word or two with its mood, its strength told by the glyph (◦ faint, • clear, ● strong, ✦ overwhelming)
export const ASPECT_WORDS = {
  nourish: 'hearty', warmth: 'warm to the touch', chill: 'cold as stone', ward: 'steadfast', swift: 'light in the hand', haste: 'quick',
  might: 'eager to strike', frailty: 'brittle', mend: 'soothing', decay: 'restless, stirs with the dead', poison: 'bitter', sight: 'clear-sighted',
  breath: 'smells of the sea', levity: 'feather-light', luck: 'lucky', light: 'faintly bright', dark: 'shadowed', binding: 'binding',
  cleanse: 'clean', lore: 'remembers', life: 'alive with green', comfort: 'homely',
};
const strengthGlyph = (v) => (v >= 0.25 ? '✦' : v >= 0.08 ? '●' : v >= 0.02 ? '•' : '◦');
const MOODS = { haunted: { text: 'Haunted', color: '#9a7ad8' }, cursed: { text: 'Cursed', color: '#c04a6a' }, blessed: { text: 'Blessed', color: '#ffe08a' }, deep: { text: 'From the deep', color: '#6a7ad8' } };
function essenceLines(ess, prefix = '') {
  if (!ess || typeof ess !== 'object') return [];
  const L = [], a = ess.a || {}, top = Object.entries(a).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).slice(0, 3);
  const mood = MOODS[ess.o]; if (mood) L.push({ text: `${prefix}${strengthGlyph(top[0]?.[1] || 0.05)} ${mood.text}`, color: mood.color });
  for (const [k, v] of top) L.push({ text: `${prefix}${strengthGlyph(v)} ${ASPECT_WORDS[k] || k}`, color: ASPECTS[k]?.color || NOTE, cls: 'mystic' });
  if (ess.p > 0) L.push({ text: `${prefix}${strengthGlyph(ess.p / 3)} humming with power${ess.pol ? (ess.pol > 0 ? ', bright' : ', dark') : ''}`, color: NOTE, dim: true, cls: 'mystic' });
  return L;
}
const ORIGIN = { remains: 'left by the dead', made: 'made by hand', found: 'found in a forgotten chest', fire: 'born in fire', frost: 'from the cold', blessed: 'from a holy place, and it knows it', cursed: 'from an evil place; something came with it', evil: 'from an evil place', charged: 'steeped in the place where it was kept', tree: 'from a living tree', cavern: 'from the great caverns', crystal: 'from where the First Dawn fell', holy: 'from a holy place', city: 'from the silent deep city', ember: 'from the Ember Realm', void: 'from the Void', haunted: 'from a haunted place', cave: 'from a cave', deep: 'from the deep', place: 'shaped by where it was made', craft: 'crafted', mixed: 'of mixed origin', sea: 'from the sea', sky: 'from the sky', wild: 'from the wild', ruin: 'from a ruin', trade: 'traded' };
// freshness of one item (fr) of kind id: only ever good news (Leif: food never goes off): still steaming, warm, fresh
function freshText(id, fr, now) {
  const span = shelfLife(id); if (!fr || !(span > 0) || span === Infinity) return null;
  const { stage } = stageOf(id, fr, now); if (stage >= 3) return null;
  return { stage, text: STAGES[stage], color: STAGE_TINT[stage] };
}

export function stateLines(st, d, ctx = {}) {
  const L = [], now = ctx.now ?? 0;
  if (d.durability) { const left = d.durability - (st.dmg || 0), f = left / d.durability; L.push({ text: `⚒ ${left}/${d.durability}`, color: f > 0.5 ? GOOD : f > 0.2 ? '#e0d080' : BAD }); }
  if (st.charges !== undefined || st.uses !== undefined) L.push({ text: `⚡ ${st.charges ?? st.uses} left`, color: NOTE });
  // freshness, per item when they differ (3 fresh · 2 stale)
  const runs = st.units ? unitsOf(st) : null;
  if (runs && runs.some(u => u.fr)) {
    const by = [0, 0, 0, 0]; for (const u of runs) { const t = freshText(st.id, u.fr, now); if (t) by[t.stage] += u.n; }
    const parts = by.slice(0, 3).map((n, k) => n ? `${n} ${STAGES[k]}` : '').filter(Boolean);
    if (parts.length) L.push({ text: `❀ ${parts.join(' · ')}`, color: STAGE_TINT[by.findIndex(n => n > 0)] || GOOD });
  } else { const t = freshText(st.id, st.fr, now); if (t) L.push({ text: `❀ ${t.text}`, color: t.color }); }
  const q = itemQuality(st), r = itemRarity(st);
  if (q !== null || r > 0) L.push({ text: [r > 0 ? RARITY_NAMES5[r] : '', q !== null ? QUALITY_NAMES[q] : ''].filter(Boolean).join(' · '), color: RARITY_TEXT[r] });
  if (st.mat?.of) L.push({ text: `◇ ${nameOf(BY_NAME[st.mat.of])}`, color: NOTE, dim: true });
  const o = st.ess?.from ? null : st.ess?.o; if (o || st.by) L.push({ text: [o ? ORIGIN[o] || '' : '', st.by ? `made by ${st.by}` : ''].filter(Boolean).join(', '), color: NOTE, dim: true });
  if (st.temp !== undefined) L.push({ text: `🌡 ${st.temp > 0.6 ? 'hot' : st.temp > 0.3 ? 'warm' : st.temp < -0.3 ? 'frozen' : 'cool'}`, color: st.temp > 0.3 ? '#ffa050' : '#9ad0f0' });
  if (/^cooked_|^roast|^baked/.test(d.name || '') || st.cooked) L.push({ text: '♨ cooked', color: '#e8b070', dim: true });
  if (st.deeds) { const D = { dig: 'blocks dug', kill: 'foes felled', hit: 'hits', block: 'blows blocked' }; const t = Object.entries(st.deeds).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${D[k] || k}`); if (t.length) L.push({ text: `☉ ${t.join(', ')}`, color: '#ffe08a' }); }
  if (st.papers?.length) L.push({ text: `▭ ${st.papers.length} paper${st.papers.length > 1 ? 's' : ''} bound in: ${st.papers.slice(0, 3).map(x => nameOf(x.id)).join(', ')}${st.papers.length > 3 ? '…' : ''}`, color: NOTE, dim: true });
  return L;
}

// a flask or a tipped arrow: what is in it, how strong and long (a splash lasts as long, a cloud a quarter, an arrow an eighth)
export function potionLines(st, d) {
  const c = st.dmg | 0, k = kindOf(c), v = variantOf(c), form = Math.max(0, formOf(st.id)), mul = FORM_DUR[form] ?? 1;
  const L = [{ text: `⚗ ${k.key.replace(/_/g, ' ')}${v === 1 ? ' (long)' : v === 2 ? ' (strong)' : ''}${['', ' · splash', ' · lingering', ' · on the tip'][form] || ''}`, color: k.base ? NOTE : (effectsOf(c).some(([key]) => EFFECTS[key]?.bad || key === 'harm') ? BAD : GOOD) }];
  if (k.base) L.push({ text: '  no effect yet: a base to brew from', dim: true });
  for (const [key, level, ticks] of effectsOf(c)) L.push(key === 'cure' ? { text: '  clears every effect', color: GOOD } : key === 'heal' || key === 'harm' ? { text: `  ${key === 'heal' ? '+' : '-'}${4 * 2 ** (level - 1)} health at once`, color: key === 'heal' ? GOOD : BAD } : effectLine(key, level, Math.round(ticks * mul)));
  return L;
}
// a charm, a ring, anything worn or held for a passive effect: what it gives while carried
export function charmLines(st, d) {
  const fx = st.charm?.fx || d.charm?.fx || d.passive || [], how = st.charm?.when || d.charm?.when || 'while carried';
  if (!fx.length) return [];
  return [{ text: `❖ ${how}:`, color: '#ffe08a' }, ...fx.map(e => { const [key, level, ticks, chance] = Array.isArray(e) ? e : [e.key, e.level, e.ticks, e.chance]; return effectLine(key, level || 1, ticks || 0, chance ?? 1); })];
}
export function effectLines(st, d) {
  const L = [];
  if (d.potion !== undefined) L.push(...potionLines(st, d));
  L.push(...charmLines(st, d));
  for (const k in st.ench || {}) L.push(enchantLine(k, st.ench[k] | 0));
  for (const l of identityLines(st.ess?.i, d)) if (l.kind === 'good' || l.kind === 'bad' || l.kind === 'rare') L.push({ text: `${l.kind === 'bad' ? '▾' : '▴'} ${l.text}`, color: l.kind === 'bad' ? BAD : l.kind === 'rare' ? RARITY_TEXT[3] : GOOD });   // a found thing's own make and trait (src/magic/identity.js)
  L.push(...deepLines(st));   // rune-woven enchantment, abilities, deep properties (src/magic/wire.js)
  if (!st.units) L.push(...essenceLines(st.ess));
  else if (st.aura) L.push(...essenceLines({ a: st.aura.a || st.aura }));
  for (const e of d.eatFx || []) { const [key, level, ticks, chance] = Array.isArray(e) ? e : [e.key, e.level, e.ticks, e.chance]; L.push(effectLine(key, level, ticks, chance)); }
  if (d.food) L.push({ text: `◆ +${d.food} food${d.sat ? `, +${d.sat} saturation` : ''}`, color: '#e8c070' });
  return L;
}

// ---- lore (Leif 2026-11-28: "everything has lore: where it came from, its story, and that decides its effect")
// One or two quiet lines: where the thing came from and what it went through, in words only (never a number).
// Remains carry their own record (src/systems/parity/remains.js: ess.from, ess.w); made things their maker and the
// place; the rest a line from what they are. The stronger the story, the stronger the thing (remainsStrength).
const KIND_LORE = [
  [/_ore$|^raw_/, 'Broken from the deep stone.'], [/_ingot$|_nugget$/, 'Smelted out of ore in a hot fire.'],
  [/^(diamond|emerald|skycrystal|azurite|amethyst|quartz)/, 'A clear stone grown slowly in the dark.'],
  [/_log$|_planks$|^stick$/, 'Cut from a tree that grew in the open.'], [/^bone/, 'Left behind by something that died.'],
  [/feather/, 'Shed from a wing.'], [/book/, 'Written by someone who wanted to be remembered.'],
  [/apple|bread|carrot|potato|berries|melon|wheat/, 'Grown in the soil under the sun.'],
  [/^golden_|^enchanted_golden/, 'Gold laid over something living.'],
];
const TIER_WORDS = ['lesser', 'common', 'mighty', 'legendary'];
export function loreLines(st, d) {
  const e = st.ess, L = [];
  if (e?.from) L.push({ text: `“${e.from[0].toUpperCase()}${e.from.slice(1)}${e.w ? `; ${e.w}` : ''}.”`, color: NOTE, dim: true, cls: 'lore' });
  else if (e?.i?.ln) for (const l of identityLines(e.i, d)) { if (l.kind === 'lore') L.push({ text: l.text, color: NOTE, dim: true, cls: 'lore' }); else if (l.kind === 'note') L.push({ text: l.text, color: NOTE, dim: true }); }   // its own story (src/magic/identity.js)
  else if (st.lore || d.lore) L.push({ text: `“${st.lore || d.lore}”`, color: NOTE, dim: true, cls: 'lore' });
  else {
    // the world's voice first (src/lore/voice.js: weapons, armour, tools, relics, remains), then the plain kind lines
    const v = itemLore(d.name || '', st.id), k = !v && KIND_LORE.find(([re]) => re.test(d.name || ''));
    if (v) L.push({ text: `“${v}”`, color: NOTE, dim: true, cls: 'lore' });
    else if (k && !d.tool && !d.armor) L.push({ text: `“${k[1]}”`, color: NOTE, dim: true, cls: 'lore' });
  }
  L.push(...forgeLines(st.ess));   // where each step of a forged thing happened (src/magic/forge.js)
  if (st.cench) L.push({ text: '✧ enchanted where it was made', color: '#d8b0ff', dim: true });
  if (Array.isArray(st.books) && isPlainShelf(st.id)) L.push({ text: st.books.length ? `▤ holds ${st.books.length} book${st.books.length > 1 ? 's' : ''} of its own` : '▤ empty', color: NOTE, dim: true });
  return L;
}
// one unit of a stack told in full: its origin, its standing among its kind (level), its rarity
function unitStory(st, u, label, ctx) {
  const L = [], e = u.ess, tier = e?.o === 'remains' ? e.t | 0 : -1;
  const r = e ? itemRarity({ id: st.id, n: 1, ess: e }) : 0;
  L.push({ text: `${label}${u.n > 1 ? ` (×${u.n})` : ''}${tier >= 0 ? ' · ' + TIER_WORDS[tier] : ''}${r > 0 ? ' · ' + RARITY_NAMES5[r] : ''}`, color: RARITY_TEXT[r] || '#ffe08a' });
  if (e?.from) L.push({ text: `  “${e.from}${e.w ? `; ${e.w}` : ''}”`, color: NOTE, dim: true, cls: 'lore' });
  else if (e?.i?.ln) L.push({ text: `  “${e.i.ln}”`, color: NOTE, dim: true, cls: 'lore' });
  const t = freshText(st.id, u.fr, ctx.now ?? 0); if (t) L.push({ text: `  ❀ ${t.text}`, color: t.color });
  L.push(...essenceLines(e, '  '));
  return L;
}
// a stack of individuals, browsed like books (Leif: "each bone's origin, level, rarity"): ctx.look picks the unit
// group shown in full (the ui scrolls it with the wheel while Shift is held); the default is the one that comes out first
export function runLines(st, d, ctx = {}) {
  if (!Array.isArray(st.units)) return [];
  const runs = unitsOf(st); if (runs.length < 2) return [];
  const n = runs.length, look = ((ctx.look ?? 0) % n + n) % n, at = n - 1 - look;
  const L = unitStory(st, runs[at], look === 0 ? `First of ${n}` : `${look + 1} of ${n}`, ctx);
  if (look === 0) L.push(...unitStory(st, runs[n - 2], 'Next', ctx));
  L.push({ text: 'Shift + wheel: look through them', dim: true });
  return L;
}
export const remainsTier = TIER_WORDS;

// a container: what comes out first (the top), the first two in full, then a count by kind
export function contentLines(st, ctx = {}) {
  const items = (st.items || []).filter(Boolean); if (!items.length) return [];
  const order = items.slice().reverse(), used = isCrate(st) ? items.reduce((t, x) => t + (x.n || 1), 0) : leafCount(st);
  const L = [{ text: `Σ ${leafCount(st)} inside · holds ${used}/${capacityOf(st)}`, color: NOTE }];
  const full = (x, label) => {
    const d = ITEMS[x.id] || {}, r = itemRarity(x), q = itemQuality(x), fam = familyOf(x.id);
    const cat = fam === 'books' ? bookMeta(x).cat : fam || (d.tool ? 'tool' : d.armor ? 'armour' : d.damage ? 'weapon' : d.food ? 'food' : d.isBlock ? 'block' : 'item');
    L.push({ text: `${label}: ${propName(x, d)}${x.n > 1 ? ' ×' + x.n : ''}${x.items ? ` (${leafCount(x)})` : ''}`, color: RARITY_TEXT[r] });
    L.push({ text: `  ${[cat, r > 0 ? RARITY_NAMES5[r] : '', q !== null ? QUALITY_NAMES[q] : ''].filter(Boolean).join(' · ')}`, dim: true });
    for (const e of effectLines(x, d).slice(0, 4)) L.push({ ...e, text: '  ' + e.text });
    // things with their own lines (pot food: what eating the next portion does) show them here too
    const t = d.potion === undefined ? d.tipOf?.(x) : null;
    if (t?.lines) for (const l of t.lines.slice(0, 6)) L.push({ ...l, color: l.color || t.tint, text: '  ' + l.text });
  };
  full(order[0], 'First'); if (order[1]) full(order[1], 'Next');
  if (order.length > 2) {
    const by = new Map(); for (const x of order.slice(2)) { const k = x.items ? `${nameOf(x.id)}` : nameOf(x.id); by.set(k, (by.get(k) || 0) + (x.items ? 1 : x.n)); }
    L.push({ text: [...by].map(([k, n]) => `${n} ${k}`).join(' · '), dim: true });
  }
  return L;
}

// everything below the header for one stack, in one order for every kind of thing
export function itemLines(st, d, ctx = {}) {
  return [...loreLines(st, d), ...propLines(st, d), ...stateLines(st, d, ctx), ...effectLines(st, d), ...runLines(st, d, ctx), ...(st.items?.length && !ctx.noContents ? contentLines(st, ctx) : [])];
}
