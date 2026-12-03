// The UI in player screenshots (src/uishot.js, src/shots.js): which body children go into the picture, the selector
// rewrite onto the wrapper divs, loaded-fonts-only @font-face, url() discovery, the SVG frame, the timeout, and the
// shot falling back to the game frame alone when the UI cannot be drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { uiRoots, rewriteSelector, fontKey, loadedFonts, cssUrls, buildSvg, within } from '../src/uishot.js';
import { encode } from '../src/shots.js';

const el = (tagName, o = {}) => ({ tagName, id: o.id || '', classList: { contains: (c) => (o.cls || []).includes(c) }, hasAttribute: (k) => !!o.attrs?.[k], style: { display: o.display || '' } });

test('uiRoots: everything on screen but the game canvas, in DOM order', () => {
  const canvas = el('CANVAS', { id: 'c' }), ui = el('DIV', { id: 'ui' }), ver = el('DIV', { id: 'ver' }), boot = el('DIV', { id: 'boot', cls: ['done'] }), bootLive = el('DIV', { id: 'boot' });
  const script = el('SCRIPT'), style = el('STYLE'), cursor = el('DIV', { cls: ['cursor-stack'] }), tip = el('DIV', { cls: ['tooltip'] }), hiddenTip = el('DIV', { display: 'none' }), noshot = el('DIV', { attrs: { 'data-noshot': 1 } }), film = el('DIV', { id: 'ew-film' });
  const body = { children: [canvas, ui, ver, boot, script, style, cursor, tip, hiddenTip, noshot, film] };
  const hidden = (e) => e.style.display === 'none';
  assert.deepEqual(uiRoots(body, canvas, hidden), [ui, ver, cursor, tip, film]);
  assert.deepEqual(uiRoots({ children: [bootLive] }, canvas, hidden), [bootLive], 'a boot screen still up is what the player sees');
  assert.deepEqual(uiRoots(null, canvas, hidden), []);
});

test('rewriteSelector: html / body / :root / :hover onto the wrapper and marks, nothing else', () => {
  assert.equal(rewriteSelector(':root'), '.ew-html');
  assert.equal(rewriteSelector('html, body'), '.ew-html, .ew-body');
  assert.equal(rewriteSelector('body.sleeping .hud::after'), '.ew-body.sleeping .hud::after');
  assert.equal(rewriteSelector('.slot:hover::after'), '.slot[data-ewh]::after');
  assert.equal(rewriteSelector('.tbody-row, .bodyish, #html'), '.tbody-row, .bodyish, #html');
  assert.equal(rewriteSelector(':is(body) > .x'), ':is(.ew-body) > .x');
});

test('fonts: only the faces the page loaded', () => {
  assert.equal(fontKey('"Monocraft"', 'normal'), fontKey('Monocraft', '400'));
  assert.equal(fontKey('Monocraft', 'bold'), fontKey('Monocraft', '700'));
  assert.notEqual(fontKey('Pixelify Sans', '400', 'U+0000-00FF'), fontKey('Pixelify Sans', '400', 'U+0400-045F'));
  const set = loadedFonts([{ family: 'Monocraft', weight: '400', status: 'loaded' }, { family: 'Monocraft', weight: '700', status: 'unloaded' }]);
  assert.ok(set.has(fontKey("'Monocraft'", '400'))); assert.ok(!set.has(fontKey('Monocraft', '700')));
  assert.equal(loadedFonts(undefined), null, 'no FontFaceSet: every face goes');
});

test('cssUrls: relative references, never data: URLs', () => {
  assert.deepEqual(cssUrls(`src: url(vendor/fonts/a.woff2) format('woff2'), url("b.otf"); background: url('data:image/png;base64,AAA')`), ['vendor/fonts/a.woff2', 'b.otf']);
});

test('buildSvg: viewport-sized frame, transparent wrapper, frozen animations, XML-safe CSS', () => {
  const s = buildSvg(1280, 720, '.a > .b{content:"<&>"}', '<div xmlns="http://www.w3.org/1999/xhtml" class="ew-body"></div>', { rootFont: '16px', htmlStyle: '--f-x: url("data:a")' });
  assert.match(s, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1280" height="720" viewBox="0 0 1280 720"/);
  assert.match(s, /background:transparent!important/);
  assert.match(s, /animation:none!important/);
  assert.ok(s.includes('.a > .b{content:"&lt;&amp;>"}'), 'XML text: & and < escaped');
  assert.ok(s.includes('--f-x: url(&quot;data:a&quot;)'));
  assert.ok(s.endsWith('</div></foreignObject></svg>'));
});

test('within: the shot never waits long on the UI', async () => {
  assert.equal(await within(new Promise(() => {}), 20), null, 'a hung render -> null after the timeout');
  assert.equal(await within(Promise.reject(new Error('x')), 20), null, 'a failed render -> null');
  assert.equal(await within(Promise.resolve(7), 20), 7);
});

test('encode: UI drawn over the frame; a tainting draw throws so capture() falls back to the frame alone', async () => {
  const draws = [];
  globalThis.OffscreenCanvas = class { getContext() { return { drawImage: (x) => draws.push(x) }; }
    async convertToBlob({ type }) { if (draws.includes('tainted')) throw new Error('SecurityError'); return new Blob([new Uint8Array(4)], { type }); } };
  const b = await encode('frame', 4, 4, 'ui'); assert.equal(b.type, 'image/webp'); assert.deepEqual(draws, ['frame', 'ui'], 'frame first, UI over it');
  draws.length = 0; await assert.rejects(encode('frame', 4, 4, 'tainted'));
  draws.length = 0; await encode('frame', 4, 4, null); assert.deepEqual(draws, ['frame']);
  delete globalThis.OffscreenCanvas;
});
