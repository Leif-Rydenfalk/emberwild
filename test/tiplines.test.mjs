// Shared tooltip lines (src/tiplines.js): state, every effect in words, per-unit runs, container contents.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { ITEMS, BY_NAME: B } = await import('../src/blocks.js');
const T = await import('../src/tiplines.js');
const { DAY } = await import('../src/magic/freshness.js');
const txt = (L) => L.map(l => l.text).join('\n');

test('weapons and tools: every enchantment in words with its level, curses in red, essence bonuses with arrows', () => {
  const sword = { id: B.iron_sword, n: 1, dmg: 50, ench: { keen: 3, endurance: 2 }, ess: { v: 1, o: 'cave', t: 1, a: { might: 0.03, haste: 0.02 } } };
  const L = T.effectLines(sword, ITEMS[sword.id]);
  assert.match(txt(L), /Sharpness III — \+2 damage/); assert.match(txt(L), /Unbreaking II — wears 3× slower/);
  assert.equal(L.find(l => /Sharpness/.test(l.text)).color, '#d8b0ff');
  assert.match(txt(L), /eager to strike/); assert.ok(!L.filter(l => l.cls === 'mystic').some(l => /\d/.test(l.text)), 'the aura in words, never numbers (Leif)');
  const S = T.stateLines(sword, ITEMS[sword.id], {});
  assert.match(txt(S), /⚒ 200\/250/); assert.match(txt(S), /from a cave/);
  assert.equal(T.enchantLine('curse_vanish', 1).color, T.BAD);
});

test('state: charges, temperature, cooked, deeds, quality and rarity names', () => {
  const st = { id: B.cooked_meat, n: 1, temp: 0.8, charges: 3, deeds: { dig: 4 }, rarity: 2, quality: 3 };
  const L = txt(T.stateLines(st, ITEMS[st.id], {}));
  assert.match(L, /⚡ 3 left/); assert.match(L, /hot/); assert.match(L, /♨ cooked/); assert.match(L, /4 blocks dug/); assert.match(L, /rare · masterwork/);
});

test('a stack of individuals: warm and fresh counted per unit (never stale), the first out and the next different one', () => {
  const now = 100 * DAY, id = B.cooked_meat ?? B.bread;
  const fr = (ticks) => ({ t: now - ticks });
  const st = { id, n: 9, units: [{ ess: null, n: 3, fr: fr(30 * DAY) }, { ess: { v: 1, o: 'wild', a: { life: 0.02 } }, n: 2, fr: fr(DAY) }, { ess: null, n: 4, fr: fr(600) }] };
  const S = txt(T.stateLines(st, ITEMS[id], { now }));
  assert.match(S, /4 still steaming · 2 fresh/); assert.ok(!/stale|spoiled|rotten/.test(S), 'food never goes off');
  const R = T.runLines(st, ITEMS[id], { now });
  assert.match(R[0].text, /First of 3 \(×4\)/); assert.match(txt(R), /still steaming/); assert.match(txt(R), /Next \(×2\)/); assert.match(txt(R), /alive with green/);
  assert.match(txt(R), /Shift \+ wheel/);
  // browsed like books (Leif): ctx.look shows the 3rd unit group in full
  assert.match(T.runLines(st, ITEMS[id], { now, look: 2 })[0].text, /3 of 3 \(×3\)/);
});

test('lore on everything: remains tell their origin and level in words, crafted enchantments and shelf books are told, no "charged" label', () => {
  const e = { v: 1, o: 'remains', t: 3, a: { dark: 0.03 }, q: 1, from: 'from a warlord in the deep', w: 'restless, proud' };
  const L = txt(T.itemLines({ id: B.bone, n: 1, ess: e }, ITEMS[B.bone]));
  assert.match(L, /From a warlord in the deep; restless, proud/); assert.ok(!/\d/.test(L.replace(/[×]\d+/g, '')), 'no numbers in the lore');
  assert.ok(!/charged/i.test(txt(T.itemLines({ id: B.bone, n: 1, ess: { v: 1, o: 'charged', t: 1, a: { dark: 0.01 } } }, ITEMS[B.bone]))));
  assert.match(txt(T.itemLines({ id: B.iron_ingot, n: 1 }, ITEMS[B.iron_ingot])), /Smelted out of ore/);
  assert.match(txt(T.itemLines({ id: B.stick, n: 1, ench: { keen: 1 }, cench: { keen: 1 } }, ITEMS[B.stick])), /enchanted where it was made/);
  assert.match(txt(T.itemLines({ id: B.bookshelf, n: 1, books: [{ id: B.enchanted_book, n: 1, ench: { keen: 3 } }] }, ITEMS[B.bookshelf])), /holds 1 book of its own/);
});

test('a container: take-out order, the first two in full (title, category, rarity, quality, effects), then a count by kind', () => {
  const tome = (q, r, name) => ({ id: B.written_book, n: 1, name, book: { v: 1, cat: 'lore', r, q, pages: ['a'] } });
  const bs = { id: B.book_stack, n: 1, items: [tome(0, 0, 'Old Notes'), tome(1, 1, 'Ash Saga'), { id: B.enchanted_book, n: 1, ench: { keen: 2 } }, tome(3, 3, 'The Last Kiln')] };
  const L = T.contentLines(bs);
  assert.match(L[0].text, /Σ 4 inside/);
  assert.match(L[1].text, /First: The Last Kiln/); assert.equal(L[1].color, T.RARITY_TEXT[4]);
  assert.match(txt(L), /lore · legendary · masterwork/);
  assert.match(txt(L), /Next: Enchanted Book/); assert.match(txt(L), /Sharpness II/);
  assert.match(L[L.length - 1].text, /1 Written Book|2 Written Book/, 'the rest counted by kind');
});

test('food effects in words, good green and bad red', () => {
  const L = [T.effectLine('swift', 2, 600, 0.5), T.effectLine('poison', 1, 100)];
  assert.match(L[0].text, /swift II 30s \(50%\)/); assert.equal(L[0].color, T.GOOD); assert.equal(L[1].color, T.BAD);
});

test('every enchantment has words (none falls back to a bare name)', async () => {
  const { ENCHANTS } = await import('../src/enchant.js');
  const missing = ENCHANTS.filter(e => typeof T.ENCH_WORDS[e.key] !== 'function').map(e => e.key);
  assert.deepEqual(missing, []);
  for (const e of ENCHANTS) assert.match(T.enchantLine(e.key, 1).text, / — \S/, e.key);
});

test('flasks and tipped arrows: kind, strength, form, every effect with its real duration', async () => {
  const BR = await import('../src/brewing.js');
  const swiftLong = { id: B.potion, n: 2, dmg: BR.code('swift', 1) };
  const L = txt(T.effectLines(swiftLong, ITEMS[B.potion]));
  assert.match(L, /⚗ swift \(long\)/); assert.match(L, /swift 480s/);
  const arrow = { id: B.tipped_arrow, n: 8, dmg: BR.code('poison', 0) };
  const A = T.effectLines(arrow, ITEMS[B.tipped_arrow]);
  assert.match(txt(A), /on the tip/); assert.match(txt(A), /poison 6s/, 'an arrow carries an eighth'); assert.equal(A[0].color, T.BAD);
  assert.match(txt(T.effectLines({ id: B.potion, n: 1, dmg: BR.code('heal', 2) }, ITEMS[B.potion])), /\+8 health at once/);
  assert.match(txt(T.effectLines({ id: B.potion, n: 1, dmg: BR.code('water') }, ITEMS[B.potion])), /a base to brew from/);
});

test('charms: what they give while carried, in words', () => {
  const L = T.charmLines({ id: B.stick, n: 1, charm: { fx: [['swift', 1], ['luck', 2, 0, 0.5]], when: 'while worn' } }, ITEMS[B.stick]);
  assert.match(L[0].text, /❖ while worn/); assert.match(txt(L), /swift/); assert.match(txt(L), /luck II \(50%\)/);
  assert.deepEqual(T.charmLines({ id: B.stick, n: 1 }, ITEMS[B.stick]), []);
});

test('haunted things: a mood word in cold violet and strength by glyph, never "+1 damage"', () => {
  const st = { id: B.iron_sword, n: 1, dmg: 0, ess: { v: 1, o: 'haunted', t: 2, a: { dark: 0.24, decay: 0.08, might: 0.06 } } };
  const L = T.effectLines(st, ITEMS[st.id]), t = txt(L);
  assert.match(t, /● Haunted/); assert.equal(L.find(l => /Haunted/.test(l.text)).color, '#9a7ad8');
  assert.match(t, /● shadowed/); assert.match(t, /● restless, stirs with the dead/); assert.match(t, /• eager to strike/);
  assert.ok(!/%|\+\d|▲|▼/.test(t), 'no percentages, no plus numbers, no arrows');
  assert.match(txt(T.stateLines(st, ITEMS[st.id], {})), /from a haunted place/);
});
