// Water regression gate (water builder; Leif 2026-11-29 on v0.53.48: "a river is not being rendered at all now; no water
// is shown"). 1) A real river from the generator (seed 7) holds water blocks and the mesher puts their surface into the
// translucent buffer with the water shading id (fx anim 2, the WATERONLY material's filter) and upward faces. 2) The
// chunk shader keeps the water paths that make it visible: the WATERONLY / NOWATER split filters on the same id, the
// screen-copy path has a body-colour floor and a depth fallback, and World.grabScene turns itself off on a blit error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/flora.js';
import { WorldGen, idx } from '../src/worldgen.js';
import { tablesFor, meshLocal } from '../src/editmesh.js';

test('a generated river holds water and meshes it as a water surface (trans buffer, anim 2, faces up)', () => {
  const g = new WorldGen(7);
  let R = null;
  for (let r = 16; r < 4000 && !R; r += 24) for (let a = 0; a < 6.283 && !R; a += 20 / r) {
    const x = Math.floor(Math.cos(a) * r), z = Math.floor(Math.sin(a) * r), c = g._compute(x, z);
    if (c.river < 0.6 && c.water > c.hf + 1) R = { x, z, w: c.water };
  }
  assert.ok(R, 'a river within 4 km of the origin');
  const cx = Math.floor(R.x / 16), cz = Math.floor(R.z / 16), cy = Math.floor((R.w - 1) / 16);
  const secs = new Map();
  const sec = (sx, sy, sz) => { const k = sx + ',' + sy + ',' + sz; if (!secs.has(k)) secs.set(k, g.generateSection(0, sx, sy, sz)); return secs.get(k); };
  const get = (x, y, z) => {
    const s = sec(Math.floor(x / 16), Math.floor(y / 16), Math.floor(z / 16));
    if (!s) return 0; if (s.uniform !== undefined) return s.uniform;
    return s[idx(((x % 16) + 16) % 16, ((y % 16) + 16) % 16, ((z % 16) + 16) % 16)];
  };
  assert.equal(get(R.x, R.w, R.z), B.water, 'water at the river surface block');
  const tb = tablesFor(BLOCKS, 32, 64);
  const mesh = meshLocal(get, () => 240, cx, cy, cz, tb);   // world-coordinate getter
  assert.ok(mesh?.trans, 'the river section has a translucent buffer');
  const { fx, pos: position } = mesh.trans;
  let water = 0, up = 0;
  for (let v = 0; v * 2 + 1 < fx.length; v++) if (fx[v * 2 + 1] === 2) water++;
  assert.ok(water >= 4, 'water vertices with shading id 2: ' + water);
  // top faces: 4 vertices of a quad share one y
  for (let v = 0; v + 3 < position.length / 3; v += 4) {
    if (fx[v * 2 + 1] !== 2) continue;
    const y0 = position[v * 3 + 1]; let flat = true;
    for (let k = 1; k < 4; k++) if (Math.abs(position[(v + k) * 3 + 1] - y0) > 0.2) flat = false;
    if (flat) up++;
  }
  assert.ok(up >= 1, 'flat water surface quads: ' + up);
});

test('chunk shader water paths stay visible (split filter, copy-path body floor + depth fallback, blit self-check)', () => {
  const src = readFileSync(new URL('../src/world.js', import.meta.url), 'utf8');
  assert.match(src, /#ifdef WATERONLY\n\s*if \(!\(an > 1\.5 && an < 2\.5\)\) discard;/);
  assert.match(src, /#ifdef NOWATER\n\s*if \(an > 1\.5 && an < 2\.5\) discard;/);
  // r15: the floor fades with thickness (mix(0.82, 0.55, ..)) and with distance (fog multiplier); the thick-water end must
  // still keep >= 40 % so the floor shows through (Leif: "you should see the floor")
  const wt = /wT = exp\([^;]*?\) \* (?:0\.(\d+)|mix\(0\.\d+, 0\.(\d+),)/.exec(src);
  assert.ok(wt && +('0.' + (wt[1] || wt[2])) >= 0.4, 'transmittance keeps >= 40 % body colour');
  assert.match(src, /t\.a = clamp\(0\.5 /, 'blend path alpha never below half');
  assert.match(src, /if \(bz < -tv\.z - 0\.02\) thick = vWater\.y/, 'depth-less copy falls back to the column depth');
  assert.match(src, /gl\.getError\(\); if \(e !== gl\.NO_ERROR\) \{ this\.grabOff = true;/, 'a failed blit turns the copy off');
  assert.match(src, /this\.mats\.water, 2\)/, 'region pools draw water with the water material');
  const fd = readFileSync(new URL('../src/lod/fardraw.js', import.meta.url), 'utf8');
  assert.match(fd, /'opaque', 'cutout', 'water'/, 'the surface ring draws its water part');
});

test('surface ring patches over a river carry the real water surface at every level (not left to the LOD cells)', async () => {
  const { setupBlocks, meshSource } = await import('../src/lod/farmesh.js');
  const { patchSteps, patchSource, PATCH } = await import('../src/lod/surfgen.js');
  setupBlocks([], null);
  const g = new WorldGen(7);
  let R = null;
  for (let r = 16; r < 4000 && !R; r += 24) for (let a = 0; a < 6.283 && !R; a += 20 / r) {
    const x = Math.floor(Math.cos(a) * r), z = Math.floor(Math.sin(a) * r), c = g._compute(x, z);
    if (c.river < 0.6 && c.water > c.hf + 1) R = { x, z };
  }
  const px = Math.floor(R.x / PATCH), pz = Math.floor(R.z / PATCH);
  const it = patchSteps(g, px, pz); let r; while (!(r = it.next()).done);
  const P = r.value;
  for (const f of [1, 2, 4]) {
    const m = meshSource(patchSource(P, g), f, px * PATCH, pz * PATCH, true);
    assert.ok(m?.water?.v >= 4, `level ${f}: water quads ${m?.water?.v / 4}`);
    let anim = 0; for (let i = 1; i < m.water.fx.length; i += 2) if (m.water.fx[i] === 2) anim++;
    assert.equal(anim, m.water.v, 'every ring water vertex has the water shading id');
    assert.ok(m.water.v / 4 < 3000, `merged: ${m.water.v / 4} quads`);
  }
});

// one water look near and far (Leif v0.53.112: "lod water needs the same water shader ... one material and shader"): the
// LOD sea takes the chunk water's wave field (same wavelengths along the wind) and Fresnel law from src/lod/watershade.js
test('the LOD sea uses the chunk water wave field and Fresnel (one look near and far)', async () => {
  const world = readFileSync(new URL('../src/world.js', import.meta.url), 'utf8');
  const lodSh = readFileSync(new URL('../src/lod/shaders.js', import.meta.url), 'utf8');
  const { LOD_WATER_GLSL: W } = await import('../src/lod/watershade.js');
  const lam = '7.0 / (1.0 + fi * 0.93 + fi * fi * 0.12)', fres = '0.05 + 0.95 * pow(1.0 - max(dot(';
  assert.ok(world.includes(lam) && W.includes(lam), 'the same five wavelengths (7 .. 1.2 blocks) near and far');
  assert.ok(world.includes(fres) && W.includes(fres), 'the same Fresnel law near and far');
  assert.match(W, /uniform vec2 windDir; uniform float windStr;/, 'far waves run with the shared wind');
  assert.ok((lodSh.match(/c = lodWater\(wb, V, vWorld\.xz, fw\);/g) || []).length === 2, 'both LOD water branches (tiles, sections) use it');
  assert.ok(!/0\.06 \+ 0\.5 \* pow\(1\.0 - clamp\(-V\.y/.test(lodSh), 'the old LOD-only Fresnel is gone');
});
