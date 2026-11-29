// Shader defines three.js reserves (black foliage bug, 2026-11-29): three's WebGLProgram writes `#define OPAQUE` into
// the fragment prefix of every non-transparent ShaderMaterial (NormalBlending, no alphaToCoverage). The chunk shader
// used OPAQUE as its own "no discard" switch, so the cutout material (not transparent) compiled without
// `if (t.a < 0.08) discard;` and every see-through texel of plants, leaves and lanterns drew near-black. Our shaders
// must never test a define three sets on its own; the opaque switch is EW_SOLID.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
// defines three.js adds to ShaderMaterial prefixes by itself (WebGLProgram parameters), which a game shader must not reuse
const RESERVED = ['OPAQUE', 'DITHERING', 'PREMULTIPLIED_ALPHA', 'USE_ALPHATEST', 'DOUBLE_SIDED', 'FLIP_SIDED', 'TONE_MAPPING', 'USE_FOG', 'FOG_EXP2', 'USE_LOGDEPTHBUF'];
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|mjs|glsl)$/.test(e.name)) files.push(p); } })(path.join(root, 'src'));

test('no game shader tests a define three.js sets itself', () => {
  const bad = [];
  const re = new RegExp(`#\\s*(?:ifn?def\\s+(${RESERVED.join('|')})\\b|(?:el)?if\\b[^\\n]*defined\\s*\\(\\s*(${RESERVED.join('|')})\\s*\\))`, 'g');
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(re)) bad.push(path.relative(root, f) + ': ' + m[0]);
  }
  assert.deepEqual(bad, [], 'three.js defines these itself; use an EW_ name');
});

test('the chunk cutout material keeps its alpha discard', async () => {
  const src = fs.readFileSync(path.join(root, 'src/world.js'), 'utf8');
  assert.ok(/#ifndef EW_SOLID\s[\s\S]{0,600}if \(t\.a < 0\.08\) discard;/.test(src), 'the discard sits under #ifndef EW_SOLID');
  assert.ok(/\{ EW_SOLID: '' \}/.test(src), 'only the opaque material sets EW_SOLID');
  assert.ok(!/OPAQUE: ''/.test(src), 'no material sets OPAQUE (three.js owns it)');
});
