// Regression tests for distant-view and LOD glitch fixes (branch fix/lod-glitches):
// 1) farRT overscan (farPad) and edge-clamping guards eliminate bottom/left border vertical pixel smearing
// 2) LOD fog (skyAt) and LOD sea (lodWater) sample baked skyTex so dusk/dawn horizons and chunk-to-LOD water match seamlessly
// 3) BOX_VERT keeps water blue out of dry coastline corners and BOX_FRAG COLRAY tracks water hits (no glowing blue night spikes)
// 4) Cloud volume has no abs(d.y) <= 0.004 horizon slit; DECK_F owns the deck above cloud base and depth-tests against farDep
// 5) post.js pxArt skips out-of-bounds edge pixels and uses fine dithered tonal quantization (no ocean banding rings)
// 6) Impostors throttle smooth biome-easing light re-bakes and inset nearest-filtered UVs on reused render targets
// 7) lodworker queues near tree sprites from runTile() with deduplication so FarTrees never starves behind runStruct()
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('farRT overscan (farPad) and post.js pxArt prevent screen-edge pixel smear', () => {
  const fartaa = read('src/lod/fartaa.js');
  const lod = read('src/lod.js');
  const post = read('src/post.js');
  assert.match(fartaa, /uniform float farPad;/, 'COMPOSE_FRAG declares farPad overscan offset');
  assert.match(fartaa, /ivec2 b = j \* 2 \+ ivec2\(farPad \+ 0\.5\);/, 'blk() offsets into overscanned farRT');
  assert.match(lod, /const PAD = this\.taa\.on \? 0 : 4;/, 'renderFar pads farRT when TAA is off');
  assert.match(lod, /FU\.farPad\.value = PAD;/, 'renderFar passes PAD to farQuad');
  assert.match(post, /if \(tc\.x < 0 \|\| tc\.y < 0 \|\| tc\.x >= sz\.x \|\| tc\.y >= sz\.y\) continue;/, 'pxArt skips out-of-bounds edge pixels instead of clamping');
  assert.ok(!/floor\(L \* 4\.0 \+ 0\.5\) \* 0\.25/.test(post), 'harsh undithered quarter-stop quantization removed from pxArt');
});

test('LOD horizon fog, LOD water, and chunk water hand-over share skyTex and fade near-only effects', () => {
  const shaders = read('src/lod/shaders.js');
  const watershade = read('src/lod/watershade.js');
  const world = read('src/world.js');
  const lod = read('src/lod.js');
  assert.equal((shaders.match(/if \(skyTexOn > 0\.5\)/g) || []).length, 2, 'COMMON and SEC_COMMON skyAt() sample baked skyTex');
  assert.match(watershade, /uniform sampler2D skyTex;\s*uniform float skyTexOn;/, 'LOD_WATER_GLSL declares skyTex uniforms');
  assert.match(watershade, /skyTexOn > 0\.5/, 'lodWater() reflects baked skyTex');
  assert.match(lod, /this\.uniforms\.skyTexOn\.value = \(w\.dim === 0 && g\.sky\?_skyBaked\) \? 1 : 0;|this\.uniforms\.skyTexOn\.value = \(w\.dim === 0 && g\.sky\?\._skyBaked\) \? 1 : 0;/, 'LOD.update drives skyTexOn from baked overworld sky');
  assert.match(world, /float wfV = 1\.0 - smoothstep\(32\.0, 84\.0, length\(wp\.xz - cameraPosition\.xz\)\);/, 'chunk water fades vertex swell before chunk boundary');
  assert.match(world, /wS\.a \*= 1\.0 - smoothstep\(56\.0, 88\.0, vFog\);/, 'chunk water fades SSR before chunk boundary');
  assert.match(world, /screenSky\(rv\);[\s\S]*?\(1\.0 - smoothstep\(48\.0, 88\.0, vFog\)\)/, 'chunk water fades screenSky before chunk boundary');
  assert.match(world, /#ifdef WATERONLY\s*\n\s*fc = mix\(fc, skyProbe\(normalize\(vec3\(V\.x, max\(V\.y, 0\.0\), V\.z\)\)\), fogSky\);/, 'chunk water fog samples skyProbe to match LOD skyTex horizon');
});

test('coastline corners stay dry in BOX_VERT and BOX_FRAG COLRAY tracks water hits', () => {
  const shaders = read('src/lod/shaders.js');
  assert.match(shaders, /float dryN = \(1\.0 - w0\) \+ \(1\.0 - w1\) \+ \(1\.0 - w2\) \+ \(1\.0 - w3\);/, 'BOX_VERT counts dry neighbours at smooth corners');
  assert.match(shaders, /float cw = dryN > 0\.5 \? 0\.0 : 1\.0;/, 'BOX_VERT keeps dry coastline corners dry');
  assert.match(shaders, /bool isWater = vWet > 0\.5;/, 'BOX_FRAG splits blended shoreline cleanly into water/land');
  assert.match(shaders, /isWater = T\.g > 0\.0 && mod\(T\.a, 2\.0\) < 1\.0;/, 'BOX_FRAG COLRAY updates water state on hit');
});

test('cloud volume removes horizon slit and DECK_F depth-occludes against farDep', () => {
  const sky = read('src/sky.js');
  assert.ok(!/if \(abs\(d\.y\) > 0\.004\)/.test(sky), 'VOL_F no longer cuts a bright razor slit at abs(d.y) <= 0.004');
  assert.match(sky, /if \(volOn > 0\.5 && deckOn < 0\.5\)/, 'SKY_DOME_F hands full cloud layer to DECK_F when above cloud base');
  assert.match(sky, /uniform highp sampler2D farDep;/, 'DECK_F receives far-terrain depth texture');
  assert.match(sky, /a \*= smoothstep\(t - 120\.0, t \+ 60\.0, farDist\);/, 'DECK_F softens clouds behind distant mountain peaks');
});

test('impostors throttle smooth light re-bakes and inset reused-target UVs', () => {
  const imp = read('src/lod/impostors.js');
  assert.match(imp, /const lightDue = ls > 0\.25 \|\| \(ls > 0\.05 && now - im\.t >= 1\.0\);/, 'impostors rate-limit moderate light shifts');
  assert.match(imp, /const us = Math\.max\(0, \(j\.w - 0\.01\) \/ im\.tex\.width\), vs = Math\.max\(0, \(j\.h - 0\.01\) \/ im\.tex\.height\);/, 'impostors inset UV edge against NearestFilter bleed');
});

test('lodworker queues near tree sprites from runTile with deduplication', () => {
  const wk = read('src/lodworker.js');
  assert.match(wk, /const treeSent = new Set\(\), treeDone = new Set\(\);/, 'lodworker tracks completed tree tiles');
  assert.ok((wk.match(/postTrees\(job\);/g) || []).length >= 2, 'runTile queues postTrees on cached and fresh exact tiles');
  assert.match(wk, /if \(!pause\.near && !pause\.struct && siteWant && \(curSite \|\| sent\.size < 2\)\)/, 'lodworker fast-tracks first visible landmarks');
});

test('FarDraw matches skyTex horizon fog and COLRAY skips flat plains and heavy fog', () => {
  const fv = read('src/lod/farvert.js');
  const fd = read('src/lod/fardraw.js');
  const sh = read('src/lod/shaders.js');
  assert.match(fv, /export function farSkyFragment\(fs\)/, 'farvert exports farSkyFragment');
  assert.match(fd, /farSkyTex: L\.skyTex, farSkyOn: L\.skyTexOn/, 'fardraw binds baked skyTex uniforms');
  assert.match(fd, /m\.uniforms\.skyPr = L\.skyTex; m\.uniforms\.skyPrOn = L\.skyTexOn;/, 'fardraw binds skyPr on ring water');
  assert.match(sh, /vSpread > 0\.05 && fogS < 0\.94/, 'COLRAY skips flat terrain and heavy horizon fog');
});
