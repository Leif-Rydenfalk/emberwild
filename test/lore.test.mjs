// Lore data: determinism, coverage of every structure kind, no empty fields, short fragments, name variety.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { STORIES, KINDS, SIGNS, storyFor, canonicalKind, templateCount } from '../src/lore/stories.js';
import { allFragments, CULTURES, nameOf, placeOf, BY_PLACE, SECRETS, mulberry } from '../src/lore/fragments.js';
import { ERAS, PEOPLES, PLACES } from '../src/lore/world.js';
import { RUNES, readRunes } from '../src/lore/magic.js';
import { BOSSES, LESSER } from '../src/lore/bosses.js';
import { SPECS } from '../src/structures.js';
import { EFFECTS } from '../src/effects.js';

const REQUIRED = ['village', 'lone_house', 'manor', 'castle', 'mine', 'dungeon', 'ruin_hall', 'tower', 'vault', 'sanctum', 'deep_city', 'shipwreck', 'citadel',
  'raider_camp', 'hermit_hut', 'snow_dome', 'tomb', 'jungle_shrine', 'trail_ruin', 'ruined_gate', 'bastion', 'ember_fortress', 'void_city', 'floating_ship', 'sky_island_ruins'];
// structures.js kind names in use today
const ENGINE = ['settlement', 'tower', 'hall', 'desert_ruin', 'jungle_ruin', 'sunken', 'watchtower', 'vault', 'waystone', 'ember_hall', 'void_city', 'bastion', 'void_ship', ...Object.keys(SPECS)];

test('every structure kind has 8-20 templates and every engine kind maps to one', () => {
  for (const k of REQUIRED) { assert.ok(STORIES[k], k); assert.ok(STORIES[k].length >= 8 && STORIES[k].length <= 20, k + ' ' + STORIES[k].length); }
  for (const k of Object.keys(STORIES)) assert.ok(KINDS[k], 'KINDS ' + k);
  for (const k of ENGINE) assert.ok(canonicalKind(k), 'engine kind ' + k);
});

test('templates: no empty fields, known signs, real loot items, short inscriptions', () => {
  for (const [k, list] of Object.entries(STORIES)) for (const [i, t] of list.entries()) {
    const at = k + '#' + i;
    for (const f of ['state', 'who', 'purpose', 'event']) assert.ok(typeof t[f] === 'string' && t[f].trim(), at + ' ' + f);
    assert.ok(['ruined', 'abandoned', 'living', 'haunted'].includes(t.state), at);
    assert.ok(t.physicalSigns.length >= 1 && t.lootHints.length >= 1 && t.inscriptions.length >= 1, at);
    for (const s of t.physicalSigns) assert.ok(SIGNS[s], at + ' sign ' + s);
    for (const l of t.lootHints) assert.ok(B[l] !== undefined, at + ' loot ' + l);
    for (const s of t.inscriptions) assert.ok(s.length > 0 && s.length <= 80, at + ' ' + s);
  }
});

test('most kinds are ruined; living variants are rare', () => {
  let living = 0, n = 0;
  for (const list of Object.values(STORIES)) for (const t of list) { n++; if (t.state === 'living') living++; }
  assert.ok(living > 0 && living / n < 0.1, living + '/' + n);
  const r = mulberry(7); let alive = 0;
  for (let i = 0; i < 2000; i++) if (storyFor('village', r).state === 'living') alive++;
  assert.ok(alive > 0 && alive < 2000 * 0.12, 'village living ' + alive);
  assert.equal(storyFor('castle', 3, { living: true }).state, 'living');
});

test('storyFor is deterministic and fills every placeholder', () => {
  for (const k of [...REQUIRED, ...ENGINE]) for (let s = 0; s < 40; s++) {
    const a = storyFor(k, s * 7919 + 1, { dir: 'toward the cold' }), b = storyFor(k, s * 7919 + 1, { dir: 'toward the cold' });
    assert.deepEqual(a, b, k);
    const txt = [a.who, a.purpose, a.event, ...a.clean, a.extra, a.secret?.text || ''].join(' ');
    assert.ok(!/\{\w+\}/.test(txt), k + ': ' + txt);
    assert.ok(a.who && a.event && a.physicalSigns.length && a.inscriptions.length);
  }
  assert.equal(storyFor('nonsense', 1), null);
  assert.notDeepEqual(storyFor('village', 1), storyFor('village', 2));
});

test('fragments: hundreds, short, non-empty', () => {
  const all = allFragments();
  assert.ok(all.length >= 400, 'count ' + all.length);
  for (const f of all) assert.ok(f.trim().length > 0, 'empty');
  const short = all.filter(f => f.length <= 80).length;
  assert.ok(short / all.length > 0.97, 'short ' + short + '/' + all.length);
  for (const k of REQUIRED) assert.ok(BY_PLACE[k]?.length >= 5, 'place pool ' + k);
  for (const s of Object.values(SECRETS)) assert.ok(s.steps.length >= 4 && s.answer);
});

test('name generators have variety per culture', () => {
  for (const c of Object.keys(CULTURES)) {
    const r = mulberry(c.length * 31 + 5), names = new Set(), places = new Set();
    for (let i = 0; i < 200; i++) { const n = nameOf(c, r); assert.ok(/^[A-Z][a-z]+$/.test(n), c + ' ' + n); names.add(n); places.add(placeOf(c, r)); }
    assert.ok(names.size >= 90, c + ' names ' + names.size);
    assert.ok(places.size >= 25, c + ' places ' + places.size);
  }
});

test('world, magic and bosses are complete', () => {
  assert.ok(ERAS.length >= 6 && ERAS.length <= 10);
  for (const e of ERAS) assert.ok(e.story && e.remains.length);
  for (const p of Object.values(PEOPLES)) assert.ok(p.name && p.story && p.fate);
  for (const b of ['plains', 'desert', 'swamp', 'ember', 'void', 'sky_meadow', 'gloamwood']) assert.ok(PLACES[b]);
  // every glyph the UI draws has a rune meaning
  for (const g of 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ') assert.ok(RUNES[g], g);
  for (const [k, e] of Object.entries(EFFECTS)) assert.ok(RUNES[e.glyph], 'effect glyph ' + k);
  assert.equal(readRunes('ᛖᛁ').length, 2);
  for (const id of ['hollow_warden', 'ashen_triad', 'listener', 'elder_sentinel']) { const b = BOSSES[id]; assert.ok(b.origin && b.guards && b.signs.length && b.props.length && b.lastWords.length, id); }
  for (const l of Object.values(LESSER)) assert.ok(l.origin);
});
