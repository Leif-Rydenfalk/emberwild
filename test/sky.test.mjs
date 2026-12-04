// Sky (src/sky.js) without a GPU: the light the clouds get through the day (air-mass sun colour, the moon taking over with
// no jump), no NaN anywhere in the per-frame outputs, the CPU noise twin's shape, and the weather field's JS mirror.
import test from 'node:test';
import assert from 'node:assert/strict';
const ctx = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}) });
globalThis.document ||= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
globalThis.window ||= { devicePixelRatio: 1 };
const THREE = await import('../vendor/three.module.js');
const { Sky, SKY_N, CONSTELLATIONS, CONSTELLATION_GLSL, computeStarMood, shouldBakeSky } = await import('../src/sky.js');

const make = () => { const sky = new Sky(new THREE.Scene()); const cam = new THREE.PerspectiveCamera(); cam.position.set(0, 80, 0); return { sky, cam }; };
const lit = (sky) => { const c = sky.u.cloudLit.value; return [c.r, c.g, c.b]; };
const lum = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

test('clouds: white at noon, warm toward sunset, dim and cool at night', () => {
  const { sky, cam } = make();
  sky.update(6000, 0, cam, true); const noon = lit(sky);
  sky.update(11300, 0, cam, true); const gold = lit(sky);   // the sun ~10 degrees up
  sky.update(18000, 0, cam, true); const night = lit(sky);
  assert.ok(Math.abs(noon[0] - noon[2]) / noon[0] < 0.1, 'noon light is near white ' + noon);
  assert.ok(gold[0] > gold[1] && gold[1] > gold[2] * 1.5, 'golden hour light is warm ' + gold);
  assert.ok(lum(gold) < lum(noon), 'golden hour light is dimmer than noon');
  assert.ok(lum(night) < lum(noon) * 0.3 && night[2] > night[0], 'night light is dim and cool ' + night);
});

test('clouds: the light never jumps through sunset (the sun fades out before the moon fades in)', () => {
  const { sky, cam } = make();
  let prev = null, worst = 0;
  for (let t = 11000; t <= 13600; t += 10) {
    sky.update(t, 0, cam, true); const c = lit(sky);
    for (const v of c) assert.ok(Number.isFinite(v), 'finite at ' + t);
    if (prev) worst = Math.max(worst, Math.abs(lum(c) - lum(prev)));
    prev = c;
  }
  assert.ok(worst < 0.06, 'largest step between 10-tick frames ' + worst.toFixed(4));
});

test('per-frame outputs stay finite through a day, a storm and a flash', () => {
  const { sky, cam } = make();
  for (let t = 0; t < 24000; t += 500) {
    sky.setWeather({ rain: t > 12000 ? 1 : 0, thunder: t > 18000 ? 1 : 0, flash: t === 20000 ? 1 : 0, moon: (t / 3000) | 0 });
    const out = sky.update(t, 0, cam, true);
    for (const c of [out.fog, out.skyLight, out.keyRad, sky.u.top.value, sky.u.horizon.value, sky.u.cloudLit.value, sky.u.cloudShade.value])
      for (const v of [c.r, c.g, c.b]) assert.ok(Number.isFinite(v) && v >= 0, `t ${t}: ${v}`);
    assert.ok(Number.isFinite(sky.u.ccover.value) && sky.u.ccover.value > 0.2 && sky.u.ccover.value < 0.9, 'cover ' + sky.u.ccover.value);
  }
});

test('cloud noise CPU twin: a 32^3 repeat-wrapped 3D texture with spread in every channel', () => {
  const { sky } = make();
  const t = sky.makeNoise3();
  assert.ok(t.isData3DTexture); assert.equal(t.image.width, 32); assert.equal(t.image.depth, 32);
  assert.equal(t.wrapR, THREE.RepeatWrapping);
  const d = t.image.data;
  for (let ch = 0; ch < 4; ch++) { let lo = 255, hi = 0; for (let i = ch; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } assert.ok(hi - lo > 100, `channel ${ch} spread ${lo}..${hi}`); }
});

test('the storm fronts JS mirror follows the bias', () => {
  const { sky } = make();
  sky.u.stormBias.value = 0; const calm = sky.frontAt(100, 200);
  sky.u.stormBias.value = 1; const storm = sky.frontAt(100, 200);
  assert.ok(storm > calm && storm > 0.5, `${calm} -> ${storm}`);
});

test('night light: full moon in a clear sky is readable, new moon under overcast is near black', () => {
  const { sky, cam } = make();
  const night = (moon, storm) => { sky.setWeather({ rain: 0, thunder: 0, flash: 0, moon }); let out;
    for (let i = 0; i < 200; i++) { sky.u.stormBias.value = storm; out = sky.update(16000, 0, cam, true); sky._nl.t = sky.u.time.value - 0.25; }
    return out.skyLight.r + out.skyLight.g + out.skyLight.b + (out.keyRad.r + out.keyRad.g + out.keyRad.b) * Math.max(0, out.keyDir.y); };
  const clearFull = night(0, 0), darkOvercast = night(4, 1);
  assert.ok(clearFull > 0.02, 'full moon light ' + clearFull);
  assert.ok(darkOvercast < clearFull * 0.12, `overcast new moon ${darkOvercast} vs clear full ${clearFull}`);
});

test('celestial skyRot stays orthogonal and rotates the sky pixel grid with the stars', () => {
  const { sky, cam } = make();
  sky.update(18000, 0, cam, true);
  const m1 = sky.u.skyRot.value.clone();
  // skyRot is orthogonal (R^T * R = I) and maps R * v back to v
  const v = new THREE.Vector3(0.3, 0.7, -0.6).normalize();
  const rotMat = new THREE.Matrix4().makeRotationFromEuler(sky.stars.rotation);
  const worldV = v.clone().applyMatrix4(rotMat);
  const backV = worldV.clone().applyMatrix3(m1);
  assert.ok(backV.distanceTo(v) < 1e-5, 'skyRot inverts stars.rotation cleanly: ' + backV.distanceTo(v));
  sky.update(18500, 0, cam, true);
  const m2 = sky.u.skyRot.value;
  const diff = m1.elements.reduce((s, x, i) => s + Math.abs(x - m2.elements[i]), 0);
  assert.ok(diff > 0.05, 'skyRot advances smoothly with time of night: ' + diff);
  // SKYOBJ preserves destination alpha (1.0) so sky sprites never trigger post.js pxArt()
  assert.equal(sky.moon.material.blendSrcAlpha, THREE.ZeroFactor);
  assert.equal(sky.moon.material.blendDstAlpha, THREE.OneFactor);
  assert.equal(sky.sun.material.blendSrcAlpha, THREE.ZeroFactor);
  assert.equal(sky.sun.material.blendDstAlpha, THREE.OneFactor);
  assert.equal(sky.u.starFade, sky.starU.fade, 'SKY_DOME_F starFade shares starU.fade');
});

test('folklore constellations sit strictly inside seam-safe celestial cells and compile to GLSL', () => {
  assert.ok(CONSTELLATIONS.length >= 6, 'at least 6 named constellations');
  const seen = new Set();
  const limit = SKY_N / 2 - 2;
  for (const c of CONSTELLATIONS) {
    assert.ok(c.name && c.face >= 0 && c.face <= 5 && c.stars.length >= 5, c.name);
    for (const [x, y, big, col] of c.stars) {
      assert.ok(Number.isInteger(x) && Number.isInteger(y), `integer cell ${x},${y}`);
      assert.ok(Math.abs(x) <= limit && Math.abs(y) <= limit, `seam-safe cell ${x},${y} within ±${limit}`);
      assert.ok(big === 0 || big === 1);
      assert.equal(col.length, 3);
      for (const ch of col) assert.ok(ch > 0.3 && ch <= 1.3);
      const key = `${c.face}:${x}:${y}`;
      assert.ok(!seen.has(key), 'unique constellation cell ' + key);
      seen.add(key);
    }
  }
  assert.ok(CONSTELLATION_GLSL.includes('bool loreStar(int fc, ivec2 ic'), 'generates loreStar GLSL');
});

test('rare-night star mood leaves ordinary nights untouched and tints red/green/silver nights cleanly', () => {
  assert.deepEqual(computeStarMood(null, 1), [1, 1, 1, 1]);
  assert.deepEqual(computeStarMood({ tint: [1.5, 0.32, 0.24], bright: 1.1 }, 0), [1, 1, 1, 1]);
  const red = computeStarMood({ tint: [1.5, 0.32, 0.24], bright: 1.1 }, 1);
  assert.ok(red[0] > red[2] && red[3] < 0.85, 'red moon warms tint and mutes faint stars: ' + red);
  const green = computeStarMood({ tint: [0.7, 1.25, 0.85], bright: 1.0 }, 1);
  assert.ok(green[1] > green[0] && green[1] > green[2], 'green fire leans jade: ' + green);
  const silver = computeStarMood({ tint: [1.15, 1.2, 1.3], bright: 1.6 }, 1);
  assert.ok(silver[2] > silver[0] && silver[3] > 1.15, 'silver night boosts crisp stars: ' + silver);
});

test('adaptive skyRT bake cadence skips steady frames and bakes immediately on changes', () => {
  const base = { dim: 0, sunY: 0.7, rain: 0, storm: 0, haze: 0.25, moodK: 0, aurora: 0, rainbow: 0, flash: 0, camX: 0, camZ: 0 };
  assert.equal(shouldBakeSky(null, base, 0, false), true, 'first frame always bakes');
  assert.equal(shouldBakeSky(base, base, 1, false), false, 'steady frame 1 skips');
  assert.equal(shouldBakeSky(base, base, 5, false), false, 'steady frame 5 skips');
  assert.equal(shouldBakeSky(base, base, 6, false), true, 'steady frame 6 refreshes');
  assert.equal(shouldBakeSky(base, { ...base, aurora: 0.4 }, 3, false), true, 'animated aurora bakes at cadence 3');
  assert.equal(shouldBakeSky(base, { ...base, flash: 0.5 }, 1, false), true, 'lightning flash bakes immediately');
  assert.equal(shouldBakeSky(base, { ...base, dim: 1 }, 1, false), true, 'realm switch bakes immediately');
  assert.equal(shouldBakeSky(base, { ...base, sunY: 0.71 }, 1, false), true, 'sun angle shift bakes immediately');
  assert.equal(shouldBakeSky(base, { ...base, camX: 40 }, 1, false), true, 'large camera move bakes immediately');
});

test('multi-frame celestial unison: locked star cells stay invariant under skyRot across 16 steps', () => {
  const { sky, cam } = make();
  const v = new THREE.Vector3(0.41, 0.72, -0.56).normalize();
  for (let step = 0; step < 16; step++) {
    sky.update(18000 + step * 15, 0, cam, true);
    const R = new THREE.Matrix4().makeRotationFromEuler(sky.stars.rotation);
    const worldDir = v.clone().applyMatrix4(R);
    const backLocal = worldDir.clone().applyMatrix3(sky.u.skyRot.value);
    assert.ok(backLocal.distanceTo(v) < 1e-5, `step ${step}: locked celestial dir drifted ${backLocal.distanceTo(v)}`);
  }
});
