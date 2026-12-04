// A trailing comment once swallowed the statements after it on the same line (src/lod.js, 2026-12-03): the far composite
// never got its depth texture or pixel info. Guard: each far-composite uniform is assigned in code, not in a comment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the far composite uniforms are assigned in live code', () => {
  const code = readFileSync(new URL('../src/lod.js', import.meta.url), 'utf8').split('\n').map(l => l.replace(/(^|\s)\/\/.*$/, '$1')).join('\n');
  for (const u of ['farTex', 'farFull', 'farDep', 'pxInfo']) assert.match(code, new RegExp('FU\\.' + u + '\\.value'), u);
});
