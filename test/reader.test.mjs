// The reader (src/reader.js): a note's text as one string is word-wrapped into pages, never one character per page
// (the bug Leif saw 2026-11-29: "the letters have each letter be its own page"); lines fit the measured width.
import test from 'node:test';
import assert from 'node:assert/strict';
import { paginate, paragraphs, wrap, readerKind, WORN } from '../src/reader.js';

test('a string is paragraphs, not pages of single letters', () => {
  const s = 'Brann, the well is bad. Do not drink from it. We go north at dawn.';
  const pages = paginate(s, { width: 24, lines: 10 });
  assert.equal(pages.length, 1);
  assert.ok(pages[0].every(l => l.length <= 24));
  assert.equal(pages[0].join(' '), s);
  assert.deepEqual(paragraphs(s), [s]);
});
test('long text flows onto more pages; every line fits the measured width', () => {
  const s = Array.from({ length: 60 }, (_, i) => 'word' + i).join(' ');
  const m = t => t.length * 7;   // 7 px a character
  const pages = paginate(s, { width: 140, lines: 5, measure: m });
  assert.ok(pages.length > 1);
  for (const p of pages) { assert.ok(p.length <= 5); for (const l of p) assert.ok(m(l) <= 140, l); }
  assert.equal(pages.flat().filter(Boolean).join(' '), s);
});
test('arrays are paragraphs; \\f breaks a page; empty is worn', () => {
  assert.deepEqual(paginate(['X, under the sand', 'toward sunrise, far'], { width: 40, lines: 8 }), [['X, under the sand', '', 'toward sunrise, far']]);
  assert.equal(paginate('one\ftwo', { width: 40, lines: 8 }).length, 2);
  assert.deepEqual(paginate('', {}), [[WORN]]);
  assert.deepEqual(paginate(null, {}), [[WORN]]);
});
test('a word longer than the line is cut, not lost', () => {
  const l = wrap('aaaaaaaaaaaaaaaaaaaa', 8);
  assert.ok(l.every(x => x.length <= 8)); assert.equal(l.join(''), 'a'.repeat(20));
});
test('kinds: letters, scrolls, books, notes', () => {
  assert.equal(readerKind({ title: "Old Brann's note" }), 'letter');
  assert.equal(readerKind({ title: 'From Hollowmere' }), 'letter');
  assert.equal(readerKind({ title: 'Tide chart' }), 'scroll');
  assert.equal(readerKind({ title: 'Logbook page' }), 'note');
  assert.equal(readerKind({ title: 'The Saga of the Rekindling' }), 'book');
  assert.equal(readerKind({ title: 'Inscription' }), 'scroll');
  assert.equal(readerKind({ title: 'Something', kind: 'book' }), 'book');
});
