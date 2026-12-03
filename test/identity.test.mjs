// Unique loot (src/magic/identity.js, chestlore.js, objectlore.js; Leif 2026-11-29: "all things in the world should
// have special effects and a story and an RNG associated with them; all things you loot and all chests must be
// different"): no two chests alike over many chests, effects held to their bounds, deterministic per world seed,
// identities survive save/load and stacking, world objects answer once and are rate-limited.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { mulberry } from '../src/noise.js';
import { TABLES, tableFor, rollTable } from '../src/structgen/loot.js';
import { makeIdentity, stampIdentity, stampBought, identityFactors, identityLines, identSeed, TRAITS, IDENT } from '../src/magic/identity.js';
import { furnishChest, chestPrint, CHARACTERS, characterFor } from '../src/magic/chestlore.js';
import { answer, riteOf, mayRite, remember, useObject, RITES, kindOfBlock, againOf } from '../src/magic/objectlore.js';
import { HOOKS } from '../src/registry.js';
import { migrateEssence, canMerge, mixInto, unitsOf } from '../src/magic/essence.js';
import { statDef } from '../src/matstats.js';
import { itemRarity } from '../src/stacking.js';
import { itemLines } from '../src/tiplines.js';

const NAMES = ['house', 'bedroom', 'kitchen', 'armoury', 'barracks', 'library', 'crypt', 'treasury', 'smithy', 'cellar', 'watchtower', 'sanctum', 'cache', 'vault', 'hermit_hut', 'battlefield', 'shipwreck', 'mine', 'dungeon'];
const KIND = { house: 'settlement', bedroom: 'manor', kitchen: 'settlement', armoury: 'castle', barracks: 'castle', library: 'tower', crypt: 'tomb', treasury: 'castle', smithy: 'settlement', cellar: 'homestead', watchtower: 'watchtower', sanctum: 'sanctum', cache: null, vault: 'deep_city', hermit_hut: 'hermit_hut', battlefield: 'battlefield', shipwreck: 'shipwreck', mine: 'mine', dungeon: 'dungeon' };
const CLASSIC = new Set(['shipwreck', 'mine', 'dungeon']);
function chest(seed, i, o = {}) {
  const table = NAMES[i % NAMES.length], x = (i * 37) % 900 - 450, y = 40 + (i % 50), z = Math.floor(i / 7) * 13 - 300;
  const r = mulberry((seed * 977 + i * 131) >>> 0), items = new Array(27).fill(null);
  const t = tableFor(table); let base = [];
  try { base = t ? rollTable(t, r, { group: 'temperate', y, dist: 600, flags: {}, kind: KIND[table], living: false }, [], true) : []; } catch { base = []; }
  for (const st of base) { const at = (st.slot ?? items.indexOf(null)) % 27; if (at >= 0 && !items[at]) { const { slot, src, ...s } = st; items[at] = s; } }
  const info = furnishChest(items, { seed, x, y, z, table, kind: KIND[table], classic: CLASSIC.has(table), depth: 64 - y, evil: o.evil ?? (i % 11 === 0 ? 0.6 : 0), holy: o.holy ?? (i % 13 === 0 ? 0.5 : 0), story: { names: { name: 'Edric' }, ruin: i % 5 === 0 ? 'looted' : null } });
  return { items, info, table };
}

test('no two chests alike over 600 chests, and the story chests differ even in what they hold', () => {
  const prints = new Set(), kinds = new Set(), chars = {};
  let stories = 0, multisets = new Set(), nStory = 0;
  for (let i = 0; i < 600; i++) {
    const { items, info, table } = chest(1234, i);
    prints.add(chestPrint(items));
    chars[info.character] = (chars[info.character] || 0) + 1;
    if (!CLASSIC.has(table)) { nStory++; multisets.add(JSON.stringify(items.filter(Boolean).map(s => [s.id, s.n]).sort((a, b) => a[0] - b[0] || a[1] - b[1]))); }
    for (const st of items) if (st && !st.text) { assert.ok(st.ess?.i, `every thing has an identity (${ITEMS[st.id]?.name})`); kinds.add(st.ess.i.s); if (st.ess.i.ln) stories++; }
  }
  assert.equal(prints.size, 600, 'every chest is different');
  assert.ok(multisets.size / nStory >= 0.97, `story chests differ in their contents themselves (${multisets.size}/${nStory})`);
  assert.ok(Object.keys(chars).length >= 10, `many characters of chest (${Object.keys(chars).join(' ')})`);
  assert.ok(stories > 1000 && kinds.size >= stories * 0.98, 'every item has its own seed and story');
  for (const k of Object.keys(chars)) assert.ok(CHARACTERS[k], k);
});

test('the place colours the chest: evil places hold cult caches and evil-touched gear, holy places offerings', () => {
  let cult = 0, offer = 0, evilGear = 0;
  for (let i = 0; i < 200; i++) {
    if (chest(7, i, { evil: 0.8, holy: 0 }).info.character === 'cult') cult++;
    const h = chest(7, i, { evil: 0, holy: 0.6 }); if (h.info.character === 'offering') offer++;
    for (const st of chest(7, i, { evil: 0.8, holy: 0 }).items) if (st?.ess?.i?.or === 'evil' && ITEMS[st.id].maxStack <= 1 && (ITEMS[st.id].durability || ITEMS[st.id].armor)) { evilGear++; assert.ok(st.ess.a.dark > 0, 'evil gear whispers dark'); }
  }
  assert.ok(cult > 120, `most chests in an evil place are cult caches (${cult}/200)`);
  assert.ok(offer > 60 && offer < 160, `about half the chests in a holy place are offering boxes (${offer}/200)`);
  assert.ok(evilGear > 20, 'gear from an evil place carries it');
  assert.equal(characterFor({ table: 'armoury', s: 1 }) !== undefined, true);
});

test('effects stay bounded and the make is a fair bell (classic on average)', () => {
  const gear = ['iron_sword', 'iron_pickaxe', 'iron_chestplate', 'bow', 'stone_axe', 'leather_boots'].map(n => B[n]).filter(v => v !== undefined);
  let traits = 0, strong = 0, mq = 0, n = 0, dur = 0;
  for (let k = 0; k < 6000; k++) {
    const id = gear[k % gear.length], i = makeIdentity(identSeed(99, k, 7, -k, k % 27, id), id, { origin: k % 3 ? null : 'fire', strong: k % 4 === 0 });
    const f = identityFactors(i);
    if (f) for (const key of ['dur', 'spd', 'dmg', 'ench']) assert.ok(f[key] >= IDENT.MIN && f[key] <= IDENT.MAX, `${key} ${f[key]}`);
    if (i.tr) { traits++; assert.ok(TRAITS[i.tr].gear(ITEMS[id]), `trait ${i.tr} fits ${ITEMS[id].name}`); if (TRAITS[i.tr].strong) strong++; }
    mq += i.mq; n++;
    const st = stampIdentity({ id, n: 1 }, i.s, { origin: 'fire' }), d = ITEMS[id], v = statDef(st);
    if (d.durability) { const r = v.durability / d.durability; assert.ok(r >= 0.85 && r <= 1.2, `durability ratio ${r}`); dur += r; }
    if (d.damage) { const r = v.damage / d.damage; assert.ok(r >= 0.85 && r <= 1.2, `damage ratio ${r}`); }
    for (const a in st.ess.a) assert.ok(st.ess.a[a] <= IDENT.ORIGIN_MAX + 1e-9, 'half a whisper at most');
  }
  assert.ok(Math.abs(mq / n) < 0.05, `make mean ${mq / n}`);
  assert.ok(traits / n > 0.06 && traits / n < 0.14, `traits ${traits / n}`);
  assert.ok(strong / n > 0.004 && strong / n < 0.025, `strong traits ${strong / n}`);
  assert.ok(Math.abs(dur / n - 1) < 0.03, `durability mean ${dur / n}`);
});

test('deterministic per world seed; another world gives other things', () => {
  const a = chest(555, 42), b = chest(555, 42), c = chest(556, 42);
  assert.equal(chestPrint(a.items), chestPrint(b.items));
  assert.deepEqual(a.items, b.items);
  assert.notEqual(chestPrint(a.items), chestPrint(c.items));
});

test('identities survive save and load, and stacks follow the stack rules', () => {
  const { items } = chest(31, 3);
  const back = JSON.parse(JSON.stringify(items)).map(s => s && migrateEssence(s));
  assert.deepEqual(back, items, 'round trip');
  const sword = id => stampIdentity({ id: B.iron_sword, n: 1 }, id);
  assert.equal(canMerge(sword(1), sword(2)), false, 'unique gear never stacks');
  const bread1 = stampIdentity({ id: B.bread, n: 3 }, 11), bread2 = stampIdentity({ id: B.bread, n: 2 }, 12);
  assert.equal(canMerge(bread1, bread2), true, 'similar things still bundle');
  mixInto(bread1, bread2, 2); bread1.n += 2;
  const runs = unitsOf(bread1);
  assert.equal(runs.length, 2, 'two buckets in one stack'); assert.equal(runs[0].ess.i.s, 11); assert.equal(runs[1].ess.i.s, 12);
  const re = JSON.parse(JSON.stringify(bread1)); migrateEssence(re); assert.deepEqual(unitsOf(re).map(u => u.ess.i.s), [11, 12]);
  assert.equal(stampIdentity({ ...bread1 }, 77).ess.i.s, bread1.ess.i.s, 'a thing keeps the identity it has');
});

test('words, not numbers: the story shows in the tooltip; traits raise rarity', () => {
  let shown = 0;
  for (let k = 0; k < 300; k++) {
    const st = stampIdentity({ id: B.iron_sword, n: 1 }, identSeed(3, k, 0, 0, 0, B.iron_sword), { place: 'in a soldier\'s footlocker', site: 'in a fallen castle', origin: 'frost' });
    const L = identityLines(st.ess.i, ITEMS[st.id]);
    for (const l of L) if (l.kind !== 'lore') assert.ok(!/\d/.test(l.text), `no numbers: ${l.text}`);
    const tip = itemLines(st, ITEMS[st.id], {}).map(l => l.text).join('\n');
    if (tip.includes(st.ess.i.ln)) shown++;
    if (st.ess.i.tr) assert.ok(itemRarity(st) >= 2);
  }
  assert.equal(shown, 300);
});

test('world objects: a seeded story, a bounded answer, once a day each and once a minute per kind', () => {
  assert.equal(kindOfBlock('altar_stone'), 'altar'); assert.equal(kindOfBlock('gravestone'), 'grave'); assert.equal(kindOfBlock('funeral_bell'), 'bell'); assert.equal(kindOfBlock('bluebell'), null); assert.equal(kindOfBlock('lectern'), 'book');
  assert.equal(riteOf('altar', null), 'prayer'); assert.equal(riteOf('altar', { id: B.bread, n: 1 }), 'offering'); assert.equal(riteOf('well', { id: B.old_coin, n: 1 }), 'wish');
  const lines = new Set();
  for (let s = 0; s < 400; s++) for (const [kind, rite] of [['altar', 'prayer'], ['altar', 'offering'], ['grave', 'respects'], ['bell', 'ring'], ['book', 'read'], ['statue', 'touch'], ['well', 'drink'], ['well', 'wish']]) {
    const A = answer(kind, rite, s * 7919, { evil: s % 3 === 0 ? 0.6 : 0, holy: s % 3 === 1 ? 0.6 : 0 }, kind === 'statue' ? { sub: 'knight' } : null);
    assert.ok(A.line && A.line.length > 8); lines.add(A.line);
    for (const [n, lv, t] of A.fx || []) { assert.ok(lv >= 1 && lv <= 2, n); assert.ok(t > 0 && t <= 1800 * 1.25, `${n} ${t}`); }
    assert.ok((A.xp || 0) <= 6);
  }
  assert.ok(lines.size > 200, `objects tell many stories (${lines.size})`);
  // the rate limit, through the real use path on a fake game
  const p = { pot: null, fx: { on: {}, add(n, l, t) { this.on[n] = [l, t]; } }, held: () => null, inv: [], sel: 0, mode: 'survival', addXp() {} };
  const game = { seed: 5, ticks: 1000, world: { dim: 0, get: () => B.altar_stone }, gen: null };
  const hit = { x: 3, y: 64, z: 9, id: B.altar_stone };
  const r1 = useObject(game, p, hit); assert.equal(r1.done, true);
  const r2 = useObject(game, p, hit); assert.equal(r2.done, false, 'not twice in a day'); assert.ok(r2.again && r2.msg && r2.line !== r1.line, 'a return visit shows another line and an in-world sign');
  game.ticks += RITES.KIND_CD - 1; assert.equal(useObject(game, p, { ...hit, x: 4 }).done, false, 'one altar a minute');
  game.ticks += 2; assert.equal(useObject(game, p, { ...hit, x: 4 }).done, true, 'another altar after a minute');
  game.ticks = 1000 + RITES.DAY + 5; assert.equal(useObject(game, p, hit).done, true, 'the first one again the next day');
  assert.ok(JSON.parse(JSON.stringify(p.pot)).rites, 'the memory is saved with the player (pot)');
  for (let k = 0; k < 200; k++) remember(p, 'x' + k, 'altar', k);
  assert.ok(Object.keys(p.pot.rites).length <= RITES.MAX_MEM + 8, 'bounded memory');
  assert.equal(mayRite({ pot: null }, 'a', 'altar', 0), null);
});

test('world objects: coming back is never an error (Leif 2026-12-01: "no error message like popups")', () => {
  const ERR = /nothing (more|new)|has nothing|already|not now|try again|cannot|can't|error/i;
  const book = B.bookshelf ?? B.lectern; assert.ok(book !== undefined);
  // pure: every kind, many seeds, the return line differs from the first and the sign reads as the world, not the UI
  for (let s = 0; s < 300; s++) for (const kind of ['altar', 'grave', 'bell', 'book', 'statue', 'well']) {
    const A = answer(kind, 'read', s * 7919, {}, kind === 'statue' ? { sub: 'king' } : null);
    for (let n = 0; n < 4; n++) {
      const G = againOf(kind, s * 7919, kind === 'statue' ? { sub: 'king' } : null, '', n);
      assert.ok(G.line && G.line.length > 8 && G.sign && G.sign.length > 8, kind);
      assert.notEqual(G.line, A.line, `${kind} ${s}: another line on return`);
      assert.ok(!ERR.test(G.line) && !ERR.test(G.sign), `${kind}: ${G.sign}`);
    }
    if (A.none) assert.ok(!ERR.test(A.none), A.none);
  }
  // through the real click hook: a book read twice; both toasts are the lore style, never the error/system classes
  const toasts = [], p = { pot: null, fx: { add() {} }, held: () => null, inv: [], sel: 0, mode: 'survival', addXp() {}, sneak: false, dead: false };
  const game = { seed: 11, ticks: 5000, player: p, world: { dim: 0, get: () => book }, gen: null, target: () => ({ hit: { x: 20, y: 70, z: -4, id: book } }), ui: { toast: (m, c) => toasts.push([m, c]), refresh() {} }, audio: null };
  const use = () => { for (const h of HOOKS.click) { const r = h(game, 'use'); if (r !== undefined) return r; } };
  use(); game.ticks += 40; use(); game.ticks += 40; use();
  assert.equal(toasts.length, 3, 'every read says something');
  for (const [m, c] of toasts) { assert.ok(/\blore\b/.test(c) && !/\b(err|mod|big)\b/.test(c), c); assert.ok(m.length > 8 && !ERR.test(m), m); }
  assert.ok(/\bagain\b/.test(toasts[1][1]), 'the second read is the same voice, marked as a return');
  assert.notEqual(toasts[0][0], toasts[1][0], 'the second read shows something new');
});

test('bought gear: the villager\'s own hand, new, one of a kind per sale; bought commons stay plain', () => {
  const v = { seed: 991, prof: 'armorer', xp: 0 }, o = { tier: 1, uses: 0 }, id = B.iron_sword ?? B.iron_chestplate;
  const seen = new Set(); let bench = 0;
  for (let k = 0; k < 40; k++) {
    o.uses = k % 12; v.xp = Math.floor(k / 12) * 10;
    const st = stampBought({ id, n: 1 }, v, o), i = st.ess.i;
    assert.equal(i.w, 0, 'new, not worn'); assert.ok(!st.dmg); assert.equal(i.ag, 7);
    if (/an armorer's bench/.test(i.ln)) bench++;
    seen.add(i.s);
    assert.equal(i.mk, stampBought({ id, n: 1 }, v, o).ess.i.mk, 'one maker per villager');
    assert.deepEqual(stampBought({ id, n: 1 }, v, o).ess.i, i, 'deterministic');
  }
  assert.equal(seen.size, 40, 'every sale its own thing'); assert.ok(bench >= 20, `most say where they were bought (${bench})`);
  const bread = stampBought({ id: B.bread, n: 6 }, v, o); assert.ok(!bread.ess, 'commons stay plain');
});
