// Sky (src/sky.js) without a GPU: the light the clouds get through the day (air-mass sun colour, the moon taking over with
// no jump), no NaN anywhere in the per-frame outputs, the CPU noise twin's shape, and the weather field's JS mirror.
import test from 'node:test';
import assert from 'node:assert/strict';
const ctx = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}) });
globalThis.document ||= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
globalThis.window ||= { devicePixelRatio: 1 };
const THREE = await import('../vendor/three.module.js');
const { Sky } = await import('../src/sky.js');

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

test('storms hide the sun disc and keep brooding cool-slate horizon/top', () => {
  const { sky, cam } = make();
  sky.setWeather({ rain: 0, thunder: 0, flash: 0, moon: 0 });
  sky.update(6000, 0, cam, true);
  assert.equal(sky.u.sunVis.value, 1);
  assert.equal(sky.sun.material.opacity, 1);
  sky.setWeather({ rain: 1, thunder: 1, flash: 0, moon: 0 });
  sky.localRain = 1;
  sky.u.stormBias.value = 0.9;
  for (let i = 0; i < 10; i++) sky.update(9000, 0, cam, true);
  assert.ok(sky.u.sunVis.value < 0.05 && sky.sun.material.opacity < 0.05, 'storm hides sun disc: ' + sky.u.sunVis.value);
  assert.ok(sky.u.top.value.b >= sky.u.top.value.r, 'storm zenith stays cool slate');
  assert.ok(sky.u.horizon.value.b >= sky.u.horizon.value.r, 'storm horizon stays cool slate');
});

test('sky moonDir and moonTint stay synced with the moon and rare-night zenith wash', () => {
  const { sky, cam } = make();
  sky.mood = { tint: [1.5, 0.32, 0.24], aurora: 0, bright: 1.1 };
  for (let i = 0; i < 40; i++) {
    sky._lastT = (sky.u.time.value || performance.now() / 1000) - 0.1;
    if (sky._nl) sky._nl.t = sky._lastT;
    sky.update(18000, 0, cam, true);
  }
  assert.ok(sky.u.moonDir.value.length() > 0.99, 'moonDir is unit length');
  assert.ok(sky.u.moonTint.value.r > sky.u.moonTint.value.b * 1.5, 'moonTint follows red moon: ' + sky.u.moonTint.value.toArray());
  assert.ok(sky.u.top.value.r > sky.u.top.value.g * 1.4, 'red moon washes zenith too: ' + sky.u.top.value.toArray());
});
