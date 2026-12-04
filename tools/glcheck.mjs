// tools/glcheck.mjs (lighting builder, v0.54): parse Emberwild's GLSL template literals (sky.js, world.js, post.js, rain.js) the way three.js compiles
// them for WebGL2 (#version 300 es prefix defines), run the preprocessor per define variant, and report syntax
// errors and undefined identifiers. Usage: node tools/glcheck.mjs [repo root, default .]  (needs devDependency @shaderfrog/glsl-parser)
import fs from 'fs';
import path from 'path';
import { parser } from '@shaderfrog/glsl-parser/index.js';
import { preprocess } from '@shaderfrog/glsl-parser/preprocessor/index.js';
const root = path.resolve(process.argv[2] || '.');
const sky = await import(path.join(root, 'src/sky.js'));
const probe = await import(path.join(root, 'src/render/vibrant/probeglsl.js'));
const flick = await import(path.join(root, 'src/flicker.js'));   // FLICKER_GLSL: light flicker noise (world.js, lod/shaders.js)
const wave = await import(path.join(root, 'src/lod/watershade.js'));   // WAVE_GLSL: the shared water surface (world.js, lod sea)
const postBicubic = /const BICUBIC_GLSL = `([\s\S]*?)`;/.exec(fs.readFileSync(path.join(root, 'src/post.js'), 'utf8'))?.[1] || '';   // BICUBIC_GLSL (glow upsampling; post.js imports three's jsm, read as text)
const ctx = { FLICKER_GLSL: flick.FLICKER_GLSL, WAVE_GLSL: wave.WAVE_GLSL, BICUBIC_GLSL: postBicubic, TONE_GLSL: sky.TONE_GLSL, CLOUD_FIELD: sky.CLOUD_FIELD, EVIL_GLSL: sky.EVIL_GLSL, PROBE_GLSL: probe.PROBE_GLSL, W: { SEA: 64 }, HM: 96, FAR_R: 4200, MAX_LIGHTS: 32 };
// template literals: const NAME = `...`;  (non-greedy over backticks; literals here contain no nested backticks)
function literals(src) {
  const out = {}, re = /const ([A-Z_0-9]+) = (?:\(\) => )?`([\s\S]*?)`;/g; let m;
  while ((m = re.exec(src))) out[m[1]] = m[2];
  return out;
}
function fill(tpl, extra = {}) {
  const c = { ...ctx, ...extra };
  return tpl.replace(/\\\$\{/g, '${').replace(/\$\{([^}]+)\}/g, (_, e) => { try { return String(new Function(...Object.keys(c), 'return (' + e + ')')(...Object.values(c))); } catch (err) { return '/*UNFILLED ' + e + '*/'; } });
}
const BUILTIN_VARS = new Set(['gl_FragColor', 'gl_FragCoord', 'gl_Position', 'gl_PointSize', 'gl_PointCoord', 'gl_FragDepth', 'gl_VertexID', 'gl_InstanceID', 'cameraPosition', 'projectionMatrix', 'modelViewMatrix', 'viewMatrix', 'modelMatrix', 'normalMatrix', 'position', 'normal', 'uv', 'color', 'pc_fragColor']);
const PRELUDE_F = `precision highp float; precision highp int; precision highp sampler3D;
uniform mat4 projectionMatrix, modelViewMatrix, viewMatrix, modelMatrix; uniform vec3 cameraPosition;
out vec4 gl_FragColor; vec4 gl_FragCoord; vec2 gl_PointCoord;
`;
const PRELUDE_V = `precision highp float; precision highp int;
uniform mat4 projectionMatrix, modelViewMatrix, viewMatrix, modelMatrix; uniform mat3 normalMatrix; uniform vec3 cameraPosition;
in vec3 position, normal, color; in vec2 uv; vec4 gl_Position; float gl_PointSize;
in mat4 instanceMatrix; in vec3 instanceColor;   // three.js declares these for an InstancedMesh (forestlife.js)
`;
const THREE_F = ['#define varying in', '#define texture2D texture', '#define attribute in'].join('\n') + '\n';
const THREE_V = ['#define attribute in', '#define varying out', '#define texture2D texture'].join('\n') + '\n';
let bad = 0;
function samplerCount(pre) {
  const names = [], re = /uniform\s+(?:(?:highp|mediump|lowp)\s+)?(?:sampler|isampler|usampler)\w*\s+([^;]+);/g; let m;
  const body = pre.replace(re, '');
  while ((m = re.exec(pre))) for (const n of m[1].split(',')) { const k = n.trim().replace(/\[.*$/, ''); if (k && new RegExp('\\b' + k + '\\b').test(body)) names.push(k); }
  return { n: names.length, names };
}
function check(name, src, stage, defines = {}) {
  const defs = Object.entries(defines).map(([k, v]) => `#define ${k} ${v}`).join('\n') + '\n';
  const full = (stage === 'f' ? THREE_F + PRELUDE_F : THREE_V + PRELUDE_V) + defs + src;
  let pre;
  try { pre = preprocess(full, { preserve: { version: () => true } }); } catch (e) { bad++; console.log(`[${name} ${stage} ${JSON.stringify(defines)}] PREPROCESS: ${e.message.split('\n')[0]}`); return; }
  const warns = [], cw = console.warn; console.warn = (...a) => warns.push(a.join(' '));
  try {
    parser.parse(pre, { quiet: false, failOnWarn: false, stage: stage === 'f' ? 'fragment' : 'vertex' });
  } catch (e) { console.warn = cw; bad++; console.log(`[${name} ${stage} ${JSON.stringify(defines)}] SYNTAX: ${e.message.split('\n').slice(0, 3).join(' | ')}`); return; }
  console.warn = cw;
  // parser quirk: `float a = 1.0, b = a;` reports a as undefined AND duplicate; drop both only for names that get both.
  // A real redefinition (a uniform declared twice: 'exposure' redefinition broke the boot on 2026-11-29) is only duplicate -> reported
  const undef = new Set(warns.map(w => /undefined variable: "([^"]+)"/.exec(w)?.[1]).filter(Boolean));
  const dup = new Set(warns.map(w => /duplicate variable declaration: "([^"]+)"/.exec(w)?.[1]).filter(Boolean));
  const quirk = new Set([...dup].filter(n => undef.has(n)));
  const real = warns.filter(w => { const m = /variable( declaration)?: "([^"]+)"/.exec(w); return !(m && (BUILTIN_VARS.has(m[2]) || quirk.has(m[2]))); });
  if (real.length) { bad++; console.log(`[${name} ${stage} ${JSON.stringify(defines)}]`); for (const w of [...new Set(real)]) console.log('   ' + w); }
  else console.log(`ok  ${name} ${stage} ${JSON.stringify(defines)}${stage === 'f' ? ' samplers ' + samplerCount(pre).n + (process.env.GL_NAMES ? ' ' + samplerCount(pre).names.join(' ') : '') : ''}`);
  // texture units (water builder, 2026-11-29: Leif's M1 failed the WATERONLY chunk shader with "texture image units count
  // exceeds MAX_TEXTURE_IMAGE_UNITS(16)" - water drew nothing; debian's GTX allows 32): Apple GPUs and phones allow 16
  // per stage. Count the samplers a variant declares AND uses (what the compiler keeps): > 16 fails, > 14 warns.
  const sc = samplerCount(pre);
  if (sc.n > 16) { bad++; console.log(`[${name} ${stage} ${JSON.stringify(defines)}] SAMPLERS ${sc.n} > 16 (Apple / phone limit): ${sc.names.join(' ')}`); }
  else if (sc.n > 14) console.log(`   warn ${name} ${stage} ${JSON.stringify(defines)}: ${sc.n} samplers (limit 16): ${sc.names.join(' ')}`);
}
const S = literals(fs.readFileSync(path.join(root, 'src/sky.js'), 'utf8'));
const skyF = (n, d) => check('sky.' + n, fill(S[n], { SKY_AT: S.SKY_AT, TONE_GLSL: sky.TONE_GLSL, SKY_N: sky.SKY_N, CONSTELLATION_GLSL: sky.CONSTELLATION_GLSL }), 'f', d);
check('sky.SKY_V', fill(S.SKY_V), 'v');
skyF('SKY_DOME_F'); skyF('DECK_F'); skyF('VOL_F'); skyF('WX_F'); skyF('NOISE_F');   // the GPU weather bake (clouds builder)
if (S.DECK_V) check('sky.DECK_V', fill(S.DECK_V), 'v');
if (S.MOON_F) { skyF('MOON_F'); skyF('HALO_F'); check('sky.MOON_V', fill(S.MOON_V), 'v'); }   // the moon disc and corona
check('sky.SKY_F', 'varying vec2 vUv;\n' + fill(S.SKY_F), 'f'); check('sky.SKY_F bake', 'varying vec2 vUv;\n' + fill(S.SKY_F), 'f', { BAKE: '' });
check('sky.VOL_V', fill(S.VOL_V), 'v');
const R = literals(fs.readFileSync(path.join(root, 'src/rain.js'), 'utf8'));
check('rain.V', fill(R.V), 'v'); check('rain.F', fill(R.F), 'f');
const Wd = literals(fs.readFileSync(path.join(root, 'src/world.js'), 'utf8'));
check('world.VERT', fill(Wd.VERT), 'v'); check('world.VERT LV', fill(Wd.VERT), 'v', { LV: '' });
{ const { farVertex, farFragment } = await import(path.join(root, 'src/lod/farvert.js')); const fv = farVertex(fill(Wd.VERT)); if (fv) { check('world.VERT far detail (lod/farvert.js)', fv, 'v', { OPAQUE: '' }); check('world.VERT far detail under ring', fv, 'v', { FADE: '', FAR_UNDER_SURF: '' }); check('world.VERT far detail tiles (LV)', fv, 'v', { LV: '', FADE: '' }); } else console.log('FAIL world.VERT far structures: chunk shader lines changed (src/lod/farvert.js)');
  const ff = farFragment(fill(Wd.FRAG)); if (ff) { check('world.FRAG far detail fade (lod/farvert.js)', ff, 'f', { FADE: '' }); check('world.FRAG far detail tiles fade (LV)', ff, 'f', { FADE: '', LV: '' });
    for (const d of [{ WATERONLY: '', FADE: '', LV: '' }, { WATERONLY: '', FADE: '', LV: '', FAR_UNDER_SURF: '' }, { WATERONLY: '', FADE: '' }, { NOWATER: '', FADE: '', LV: '', FAR_UNDER_SURF: '' }, { LV: '', EW_SOLID: '' }, { FADE: '', LV: '', FARLEAF: '' }, { LV: '', FARLEAF: '', FAR_UNDER_SURF: '' }]) check('world.FRAG far detail (ring/struct mats)', ff, 'f', d); } else console.log('FAIL world.FRAG far detail: chunk dither block changed (src/lod/farvert.js)'); }
for (const d of [{}, { LV: '' }, { LV: '', EW_VIBRANT: '' }, { LV: '', MOBILE: '' }, { LV: '', DEPTHONLY: '' }, { LV: '', OPAQUE: '' }, { LV: '', FADE: '' }, { LV: '', WATERONLY: '', FADE: '' }, { LV: '', WATERONLY: '', FADE: '', EW_VIBRANT: '' }, { LV: '', WATERONLY: '', FADE: '', MOBILE: '' }, { LV: '', NOWATER: '', FADE: '' }, { WATERONLY: '', FADE: '' }]) check('world.FRAG', fill(Wd.FRAG), 'f', d);
{ const G = literals(fs.readFileSync(path.join(root, 'src/grassfield.js'), 'utf8'));   // the GPU grass field (foliage builder)
  check('grassfield.VERT', fill(G.VERT), 'v'); check('grassfield.FRAG', fill(G.FRAG, { CLOUD_FIELD: sky.CLOUD_FIELD }), 'f');
  check('grassfield.LEAF_V', fill(G.LEAF_V), 'v'); check('grassfield.LEAF_F', fill(G.LEAF_F), 'f'); }
const P = fs.readFileSync(path.join(root, 'src/post.js'), 'utf8');
const Pl = literals(P);
check('post.EXTRACT', fill(Pl.EXTRACT), 'f'); check('post.DOWN', fill(Pl.DOWN), 'f'); check('post.COMBINE', fill(Pl.COMBINE), 'f'); check('post.FSV', fill(Pl.FSV), 'v');
{ const m = /fragmentShader: `([\s\S]*?)`,\n};/.exec(P); if (m) check('post.GRADE', fill(m[1]), 'f'); else console.log('post.GRADE not found'); }

// LOD terrain shaders (src/lod/shaders.js exports finished strings) and every other file that embeds TONE_GLSL: any
// template literal with a main() is checked (fragment when it writes gl_FragColor, else vertex); unknown ${...} parts
// are left as comments, so a warning here can be an unfilled interpolation - read it before acting
try {
  const lod = await import(path.join(root, 'src/lod/shaders.js'));
  for (const [k, v] of Object.entries(lod)) if (typeof v === 'string' && v.includes('void main')) check('lod.' + k, v, v.includes('gl_FragColor') ? 'f' : 'v');
} catch (e) { console.log('lod shaders not importable here:', e.message.split('\n')[0]); }
// far trees and the far pass's temporal averaging (src/lod/fartrees.js, fartaa.js)
try {
  const ft = await import(path.join(root, 'src/lod/fartrees.js')); check('fartrees.VERT', ft.TREE_VERT, 'v'); check('fartrees.FRAG', ft.TREE_FRAG, 'f');
  const ff = await import(path.join(root, 'src/lod/farforest.js'));   // far trees: the chunk shaders patched for vertex pulling from the tree library
  const tv = ff.treeVertex(fill(Wd.VERT)), tf = ff.treeFragment(fill(Wd.FRAG));
  if (!tv || !tf) { bad++; console.log('FAIL farforest: chunk shader lines changed (src/lod/farforest.js treeVertex / treeFragment)'); }
  else for (const d of [{ EW_SOLID: '', FAR_UNDER_SURF: '' }, { LV: '', EW_SOLID: '', FAR_UNDER_SURF: '' }]) { check('farforest.VERT (chunk VERT, pulled)', tv, 'v', d); check('farforest.FRAG (chunk FRAG, solid crowns)', tf, 'f', d); }
  const ta = await import(path.join(root, 'src/lod/fartaa.js')); check('fartaa.VERT', ta.TAA_VERT, 'v'); check('fartaa.FRAG', ta.TAA_FRAG, 'f'); check('fartaa.COMPOSE', ta.COMPOSE_FRAG, 'f');
} catch (e) { bad++; console.log('far tree / taa shaders:', e.message.split('\n')[0]); }
// far-site impostors (src/lod/impostors.js): the bake resolve and the sprite
try {
  const im = await import(path.join(root, 'src/lod/impostors.js'));
  check('impostors.RESOLVE_V', im.IMP_RESOLVE_VERT, 'v'); check('impostors.RESOLVE_F', im.IMP_RESOLVE_FRAG, 'f', { SS_N: '2' });
  check('impostors.VERT', im.IMP_VERT, 'v'); check('impostors.FRAG', im.IMP_FRAG, 'f');
} catch (e) { bad++; console.log('impostor shaders:', e.message.split('\n')[0]); }
for (const f of ['src/grassfield.js', 'src/leaffield.js', 'src/grass.js', 'src/creatures.js', 'src/birds.js', 'src/particles.js', 'src/render/vibrant/halos.js', 'src/forestlife.js', 'src/plantmodels.js', 'src/groundcover.js']) {
  let src = ''; try { src = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
  const L = literals(src);
  for (const [k, v] of Object.entries(L)) if (v.includes('void main')) check(f.replace('src/', '') + '.' + k, fill(v), v.includes('gl_FragColor') ? 'f' : 'v');
}
// the GPU bird flocks (src/gpuflock.js): GLSL3 compute passes (names ending in _V are vertex shaders) and the draw
try {
  const gf = await import(path.join(root, 'src/gpuflock.js'));
  for (const [k, v] of Object.entries(gf.SHADERS)) check('gpuflock.' + k, v, k.endsWith('_V') ? 'v' : 'f');
  const BV = literals(fs.readFileSync(path.join(root, 'src/birds.js'), 'utf8')).V;
  if (BV) check('gpuflock.draw (birds.js V on state textures)', gf.gpuBirdVertex(fill(BV)), 'v');
} catch (e) { bad++; console.log('gpuflock shaders:', e.message.split('\n')[0]); }
// self-test: an undefined identifier must be caught
{ const b0 = bad; check('selftest(must fail)', 'void main(){ gl_FragColor = vec4(nope); }', 'f'); if (bad === b0) { console.log('SELFTEST FAILED: undefined identifier not caught'); process.exit(2); } bad = b0; }
{ const b0 = bad; check('selftest2(must fail)', 'uniform float e; uniform float e; void main(){ gl_FragColor = vec4(e); }', 'f'); if (bad === b0) { console.log('SELFTEST FAILED: redefinition not caught'); process.exit(2); } bad = b0; }
console.log(bad ? `FAIL ${bad}` : 'ALL OK');
process.exit(bad ? 1 : 0);
