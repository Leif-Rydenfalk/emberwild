// Dark-fantasy atmospheric prototypes:
//  1. The Dying Wick: dread-reactive flame gutters, held-torch cooling and pale grave wicks (flicker.js, ambientfx.js)
//  2. Rare-night sky/moonlight wash (sky.js applyMoodWash) and Dark Omens: Dusk Bell, Witching Hush, Dawn Relief (systems/darkomens.js)
import test from 'node:test';
import assert from 'node:assert/strict';

const ctx = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}) });
globalThis.document ||= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
globalThis.window ||= { devicePixelRatio: 1 };

const THREE = await import('../vendor/three.module.js');
await import('../src/content/index.js');
const { BY_NAME: B } = await import('../src/blocks.js');
const { FK, flicker, dreadFlicker, dreadColorShift, FlickerField } = await import('../src/flicker.js');
const { Sky, applyMoodWash } = await import('../src/sky.js');
const { NIGHTS, state: rareState } = await import('../src/systems/rarenights.js');
const { Particles } = await import('../src/particles.js');
const { AmbientFX, MIN_D, AMBIENT_CAP } = await import('../src/ambientfx.js');
const { Creatures } = await import('../src/creatures.js');
const { W } = await import('../src/weather.js');
const { SERVICES } = await import('../src/registry.js');
const { OMEN_HOURS, OMEN_CFG, bellKindFor, tickOmens, resetOmens, omenState, darkOmens } = await import('../src/systems/darkomens.js');
const { OFFER_CFG, offeringOf, leaveOffering, onDesecrate, resetOfferings, offeringState, offerings } = await import('../src/systems/offerings.js');
const { WARD_CFG, isWardable, wardNear, tickWards } = await import('../src/systems/wards.js');
const { Horror } = await import('../src/audio/horror.js');

test('Dying Wick: dreadFlicker matches flicker at dread 0, deepens open flames under dread, and shields lanterns', () => {
  const seed = 0x51ed270b;
  for (const kind of Object.values(FK)) {
    for (let t = 0; t < 20; t += 0.7) {
      assert.equal(dreadFlicker(kind, seed, t, 0), flicker(kind, seed, t), `kind ${kind} at t=${t}`);
    }
  }
  let torchDip = 0, lanternDip = 0, minTorch = 9;
  for (let t = 0; t < 120; t += 0.25) {
    const baseT = flicker(FK.TORCH, seed, t), drT = dreadFlicker(FK.TORCH, seed, t, 1);
    const baseL = flicker(FK.LANTERN, seed, t), drL = dreadFlicker(FK.LANTERN, seed, t, 1);
    assert.ok(drT >= 0.52 && drT <= 1.35, 'bounded torch ' + drT);
    assert.ok(drL >= 0.52 && drL <= 1.35, 'bounded lantern ' + drL);
    torchDip += Math.max(0, baseT - drT);
    lanternDip += Math.max(0, baseL - drL);
    if (drT < minTorch) minTorch = drT;
    assert.equal(dreadFlicker(FK.STEADY, seed, t, 1), flicker(FK.STEADY, seed, t), 'steady unaffected');
    assert.equal(dreadFlicker(FK.MAGIC, seed, t, 1), flicker(FK.MAGIC, seed, t), 'magic unaffected');
  }
  assert.ok(torchDip > 12 && minTorch < 0.78, `torch gutters noticeably under dread: dip=${torchDip.toFixed(2)} min=${minTorch.toFixed(2)}`);
  assert.ok(lanternDip < torchDip * 0.5, `glass lantern resists dread better than bare torch: ${lanternDip.toFixed(2)} vs ${torchDip.toFixed(2)}`);
  assert.deepEqual(dreadColorShift(0, 0.7), [1, 1, 1]);
  const cool = dreadColorShift(0.9, 0.65);
  assert.ok(cool[0] < 1 && cool[2] > 1, 'dread gutter cools flame tint slightly: ' + cool);
});

test('FlickerField: dread dips the flame channel while keeping magic breathing unchanged', () => {
  const calm = new FlickerField(), dread = new FlickerField();
  let calmR = 0, dreadR = 0, calmG = 0, dreadG = 0;
  for (let t = 1; t <= 12; t++) {
    calm.update(t * 1.7, 0, 0, 0);
    dread.update(t * 1.7, 0, 0, 1);
    for (let i = 0; i < calm.data.length; i += 4) {
      calmR += calm.data[i]; dreadR += dread.data[i];
      calmG += calm.data[i + 1]; dreadG += dread.data[i + 1];
    }
  }
  assert.equal(calmG, dreadG, 'magic breathing channel untouched by dread');
  assert.ok(dreadR < calmR * 0.9, `flame grid dims under dread: ${dreadR} vs ${calmR}`);
});

test('AmbientFX: pale wicks rise off graves at night while keeping MIN_D, cap, and non-black colour invariants', () => {
  const grave = B.gravestone ?? B.bone_pile ?? B.soul_silt;
  assert.ok(grave > 0, 'grave block registered');
  const P = new Particles({ add() {} });
  const cam = new THREE.PerspectiveCamera(); cam.position.set(0, 101.6, 0);
  const U = (v) => ({ value: v });
  const world = {
    dim: 0, blockListeners: [],
    get: (x, y, z) => (y === 99 && (x * x + z * z) >= 25 ? grave : y < 99 ? 1 : 0),
    top: () => 99, skyExposed: () => true, _light: () => 0x20,
    uniforms: { time: U(0), skyLight: U(new THREE.Color()), keyRad: U(new THREE.Color()), keyDir: U(new THREE.Vector3(0, 1, 0)), ambient: U(new THREE.Color()), exposure: U(1), toneInline: U(0) },
  };
  const game = {
    world, scene: { add() {}, remove() {} }, camera: cam, particles: P, events: { emit() {} },
    gen: { col: () => ({ magic: 0, blight: 0 }) },
    player: { pos: new THREE.Vector3(0, 100, 0), vel: new THREE.Vector3(), onGround: true, dread: 0.5 },
    playing: true, settings: { particles: 'all' }, daylight: 0.25,
    sky: { weather: { rain: 0 }, localRain: 0, _air: { name: 'plains' }, mood: NIGHTS.red.mood },
  };
  game.creatures = new Creatures(game);
  const fx = new AmbientFX(game);
  let spawned = 0;
  for (let i = 0; i < 240; i++) {
    fx.update(1 / 30); P.update(1 / 30);
    let live = 0;
    for (let j = 0; j < P.n; j++) {
      if (!(P.flag[j] & 4)) continue;
      live++; spawned++;
      const d = Math.hypot(P.pos[j * 3] - cam.position.x, P.pos[j * 3 + 1] - cam.position.y, P.pos[j * 3 + 2] - cam.position.z);
      assert.ok(d >= MIN_D * 0.8 - 0.05 || P.life[j] <= 0.001);
      assert.ok(Math.max(P.col[j * 3], P.col[j * 3 + 1], P.col[j * 3 + 2]) > 0.12, 'non-black ambient particle');
    }
    assert.ok(live <= AMBIENT_CAP);
  }
  assert.ok(spawned > 0, 'graves emit pale wicks at night');
});

test('Rare-night sky wash tints moonlight, fog and clouds at night and leaves daytime untouched', () => {
  const mk = () => { const sky = new Sky(new THREE.Scene()); const cam = new THREE.PerspectiveCamera(); cam.position.set(0, 80, 0); return { sky, cam }; };
  const sampleNight = (mood) => {
    const { sky, cam } = mk();
    sky.mood = mood;
    let out;
    for (let i = 0; i < 60; i++) {
      sky._lastT = (sky.u.time.value || performance.now() / 1000) - 0.1;
      if (sky._nl) sky._nl.t = sky._lastT;
      out = sky.update(18000, 0, cam, true);
    }
    return { out, sky };
  };
  const plain = sampleNight(null);
  const red = sampleNight(NIGHTS.red.mood);
  const green = sampleNight(NIGHTS.green.mood);
  const silver = sampleNight(NIGHTS.silver.mood);
  assert.ok(red.out.keyRad.r > red.out.keyRad.b * 1.3, 'red moon casts crimson moonlight: ' + red.out.keyRad.toArray());
  assert.ok(red.out.fog.r > plain.out.fog.r, 'red moon warms nocturnal fog');
  assert.ok(green.out.keyRad.g > green.out.keyRad.r && green.out.keyRad.g > green.out.keyRad.b, 'green night casts jade moonlight: ' + green.out.keyRad.toArray());
  const lum = (c) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  assert.ok(lum(silver.out.keyRad) > lum(plain.out.keyRad) * 1.12, 'silver night brightens moonlight cleanly');
  // daytime: applyMoodWash must be a complete no-op
  const dummy = { keyRad: new THREE.Color(1, 1, 1), fog: new THREE.Color(0.5, 0.6, 0.8), skyLight: new THREE.Color(0.4, 0.5, 0.6) };
  assert.equal(applyMoodWash(dummy, null, NIGHTS.red.mood, 1, 0), false);
  assert.deepEqual(dummy.keyRad.toArray(), [1, 1, 1]);
});

test('Dark Omens: Dusk Bell, Witching Hush and Dawn Relief respect time windows, home safety and saves', () => {
  assert.equal(bellKindFor({ kind: 'village', story: { living: true } }), 'living');
  assert.equal(bellKindFor({ kind: 'village', story: { living: false } }), 'ruined');
  assert.equal(bellKindFor({ kind: 'lone_belfry' }), 'belfry');
  assert.equal(bellKindFor({ kind: 'castle', state: 'occupied' }), 'ruined');
  assert.equal(bellKindFor({ kind: 'ruined_watchtower' }), 'ruined');
  assert.equal(bellKindFor(null), null);

  resetOmens();
  const events = [], toasts = [], bells = [], glints = [];
  let site = { kind: 'village', x: 20, z: 20, story: { living: true } };
  let evilInfo = { evil: 0, holy: 0, field: { good: 0, enclosure: 0 } };
  const prevPower = SERVICES.power;
  SERVICES.power = { evilAt: () => evilInfo };
  try {
    const g = {
      seed: 7, time: OMEN_HOURS.dusk[0] + 50, ticks: 0,
      world: { dim: 0, top: () => 64, skyExposed: () => true },
      gen: { seed: 7, structureAtSoft: () => site },
      player: { pos: { x: 0, y: 65, z: 0 }, dread: 0, dead: false },
      audio: { play: (n, o) => bells.push([n, o]) },
      particles: { glints: (...a) => glints.push(a) },
      ui: { toast: (m) => toasts.push(m) },
      events: { emit: (k, d) => events.push([k, d]) },
    };

    // Dusk Bell in a living village: rings once, lore line once across multiple days
    W.day = 4; // also moonPhase === 4 (New Moon)
    assert.equal(tickOmens(g, 4), 'living');
    assert.equal(tickOmens(g, 4), null, 'does not ring twice the same dusk');
    assert.equal(toasts.length, 1);
    assert.equal(bells.length, 1);
    assert.equal(events.at(-1)[1].bell, 'living');

    // Next dusk: rings again, no repeat lore toast
    assert.equal(tickOmens(g, 5), 'living');
    assert.equal(toasts.length, 1, 'lore toast shown only once');
    assert.equal(bells.length, 2);

    // Lone belfry rings deeper iron pitch
    site = { kind: 'lone_belfry', x: 30, z: 10 };
    assert.equal(tickOmens(g, 6), 'belfry');
    assert.ok(bells.at(-1)[1].pitch < 0.7);

    // Witching Hush on New Moon (day 4, phase 4): blocked inside a safe home, fires outside
    g.time = OMEN_HOURS.witching[0] + 100;
    evilInfo = { evil: 0, holy: 0.6, field: { good: 0.8, enclosure: 1 } };
    assert.equal(tickOmens(g, 4), null, 'safe home blocks the Witching Hush');
    evilInfo = { evil: 0.3, holy: 0, field: { good: 0, enclosure: 0 } };
    const hush = tickOmens(g, 4, () => 0.5);
    assert.ok(hush && hush.newMoon && hush.motes > 0, 'Witching Hush triggers on New Moon in the open');
    assert.equal(tickOmens(g, 4, () => 0.5), null, 'fires at most once per night');

    // Endure a Red Moon night with dread, then greet sunrise -> Dawn Relief
    rareState.on = 'red';
    g.player.dread = 0.65;
    g.time = 19000;
    tickOmens(g, 4);
    assert.ok(omenState.sawRedNight && omenState.nightPeakDread >= 0.65);

    g.time = OMEN_HOURS.dawn[0] + 50;
    const savedBefore = darkOmens.save();
    const dawn = tickOmens(g, 5, () => 0.5);
    assert.ok(dawn && dawn.redNight && dawn.motes > 0, 'Dawn Relief triggers after surviving a Red Moon');
    assert.ok(g.player.dread <= 0.65 - OMEN_CFG.dawnClear + 1e-4, 'dread drops gently at sunrise');
    assert.ok(toasts.some(t => /red moon fades/i.test(t)), 'first survived red moon dawn shows line');

    // Save / load round-trip preserves state
    const snap = darkOmens.save();
    resetOmens();
    assert.equal(omenState.toldRedDawn, false);
    darkOmens.load(snap);
    assert.equal(omenState.toldRedDawn, true);
    assert.equal(omenState.toldLivingBell, true);
    assert.ok(savedBefore.sawRedNight);
  } finally {
    rareState.on = null;
    SERVICES.power = prevPower;
    resetOmens();
  }
});

test('Gravestone Offerings: leaving light/bread/gold eases dread with cooldown, and desecration chills the player', () => {
  assert.equal(offeringOf('torch').kind, 'light');
  assert.equal(offeringOf('bread').kind, 'remembrance');
  assert.equal(offeringOf('gold_ingot').kind, 'gold');
  assert.equal(offeringOf('dirt'), null);

  resetOfferings();
  const fxAdded = [], toasts = [], bells = [], bursts = [], events = [];
  let held = { id: B.torch, count: 2 }, consumed = 0, xpAdded = 0;
  const g = {
    ticks: 1000,
    world: { dim: 0 },
    player: {
      pos: { x: 0, y: 65, z: 0 }, dread: 0.7, dead: false, mode: 'survival', pot: { shadow: 0.1 },
      held: () => held,
      consumeHeld: (n) => { consumed += n; },
      addXp: (n) => { xpAdded += n; },
      fx: { add: (...a) => fxAdded.push(a) },
    },
    audio: { play: (n, o) => bells.push([n, o]) },
    particles: { burst: (...a) => bursts.push(a), glints: () => {} },
    ui: { toast: (m) => toasts.push(m) },
    events: { emit: (k, d) => events.push([k, d]) },
  };

  // light offering eases dread, adds grace + ward, consumes 1, enforces per-bowl cooldown
  assert.equal(leaveOffering(g, 10, 64, 10), 'light');
  assert.equal(consumed, 1);
  assert.ok(g.player.dread < 0.3, 'dread cleared by offering: ' + g.player.dread);
  assert.ok(fxAdded.some(f => f[0] === 'grace') && fxAdded.some(f => f[0] === 'ward'));
  assert.equal(leaveOffering(g, 10, 64, 10), 'cooldown', 'same bowl respects cooldown');

  // gold offering on a second bowl grants luck + ward + xp
  held = { id: B.gold_ingot, count: 1 };
  assert.equal(leaveOffering(g, 14, 64, 10), 'gold');
  assert.ok(xpAdded > 0 && fxAdded.some(f => f[0] === 'luck'));

  // save/load round-trip
  const snap = offerings.save();
  resetOfferings();
  assert.equal(offeringState.count, 0);
  offerings.load(snap);
  assert.equal(offeringState.count, 2);

  // desecrating a gravestone in survival chills dread & shadow; creative ignores it
  const d0 = g.player.dread, s0 = g.player.pot.shadow;
  assert.equal(onDesecrate(g, 10, 64, 10, B.gravestone), true);
  assert.ok(g.player.dread >= d0 + OFFER_CFG.chillDread - 1e-4);
  assert.ok(g.player.pot.shadow >= s0 + OFFER_CFG.chillShadow - 1e-4);
  g.player.mode = 'creative';
  assert.equal(onDesecrate(g, 10, 64, 10, B.offering_bowl), false);
  resetOfferings();
});

test('Soul-Candle Wards: minor undead & ghosts hesitate near skull candles or warded players, bosses ignore them', () => {
  const ghost = { type: 'ghost', dead: false, pos: { x: 4, y: 65, z: 0 }, vel: { x: 0, y: 0, z: 0 }, def: { hostile: true, undead: true }, fx: { got: [], add(n, l, t) { this.got.push([n, l, t]); } } };
  const boss = { type: 'warlord', dead: false, pos: { x: 4, y: 65, z: 0 }, vel: { x: 0, y: 0, z: 0 }, def: { hostile: true, undead: true, boss: true }, fx: { got: [], add(n, l, t) { this.got.push([n, l, t]); } } };
  const farUndead = { type: 'mirewalker', dead: false, pos: { x: 30, y: 65, z: 0 }, vel: { x: 0, y: 0, z: 0 }, def: { hostile: true, undead: true }, fx: { got: [], add(n, l, t) { this.got.push([n, l, t]); } } };
  assert.equal(isWardable(ghost), true);
  assert.equal(isWardable(boss), false);

  const skull = B.skull_candle;
  assert.ok(skull > 0, 'skull_candle registered');
  const world = { get: (x, y, z) => (x === 3 && y === 65 && z === 0 ? skull : 0) };
  assert.ok(wardNear(world, 4, 65, 0), 'detects nearby skull candle');
  const glints = [];
  const g = {
    world,
    player: { pos: { x: 0, y: 65, z: 0 }, fx: { level: () => 0 } },
    entities: { list: [ghost, boss, farUndead] },
    particles: { glints: (...a) => glints.push(a) },
    events: { emit() {} },
  };
  assert.equal(tickWards(g), 1);
  assert.equal(ghost.fx.got.length, 1);
  assert.equal(ghost.fx.got[0][0], 'slow');
  assert.ok(ghost.vel.x > 0, 'pushed gently away from skull candle');
  assert.equal(boss.fx.got.length, 0, 'bosses ignore threshold wards');
  assert.equal(farUndead.fx.got.length, 0, 'mobs far from player are skipped');
  assert.ok(glints.length > 0);

  // personal ward effect also hesitates close ghosts without a block
  const ghost2 = { type: 'ghost', dead: false, pos: { x: 2.5, y: 65, z: 0 }, vel: { x: 0, y: 0, z: 0 }, def: { hostile: true, undead: true }, fx: { got: [], add(n, l, t) { this.got.push([n, l, t]); } } };
  g.world = { get: () => 0 };
  g.player.fx.level = (n) => (n === 'ward' ? 1 : 0);
  g.entities.list = [ghost2];
  assert.equal(tickWards(g), 1);
  assert.equal(ghost2.fx.got[0][0], 'slow');
});

test('Sudden Breath-Hold: Horror.triggerHush drops ambient beds with cooldown', () => {
  let now = 100;
  const told = [];
  const H = new Horror({ now: () => now, L: { x: 0, y: 65, z: 0 } });
  const g = { player: { pos: { x: 0, y: 65, z: 0 } }, events: { emit: (k, d) => told.push([k, d]) } };
  assert.equal(H.triggerHush(g, 2.0, 'wail'), true);
  assert.ok(H.hushUntil >= 102);
  assert.equal(told.at(-1)[1].kind, 'wail');
  assert.equal(H.triggerHush(g, 2.0, 'ambush'), false, 'respects cooldown');
  now = 150; H.t.hush = 0;
  assert.equal(H.triggerHush(g, 2.0, 'ambush'), true, 'fires again after cooldown');
});
