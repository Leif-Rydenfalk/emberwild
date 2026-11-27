// Ambient particle effects: everything spawns into the one pooled particle system (sky.js Particles: one
// draw call, pixel squares, lit by the light at the player, emissive ones glow in HDR) from cheap random
// sampling around the player, a fixed number of world lookups per frame, within the particle budget (Options:
// Particles all / some / minimal; phones half). Emitters:
//   falling leaves from canopies (species colour, more in gusts and autumn-tinted biomes), blossom petals from
//   cherry / blossom trees, fireflies at dusk over grass and swamps, dust motes in daylit rooms, snowflakes in
//   cold biomes when it precipitates, rain splashes on the ground, torch / fire / forge embers, Ember Realm ash,
//   cave drips, footstep dust and water splashes, a puff when a block is placed.
// Life and the uncanny (2026-11-27): butterflies by day in meadows and forests (colours by biome), gnat swarms near
// water, bees at flowers, moths round lights at night; magic motes where the magic climate and the aura of
// nearby blocks are strong (colour by polarity); demon embers, smoke wisps and ground shadows where evil is high
// (blighted / war lands, the Ember Realm, dark aura); and rare creepy events at night or in evil places: the
// earth cracks and a shadow hand rises out of the ground, reaches up and sinks back; ghost wisps drift past; a
// shadow figure stands at the edge of your light and is gone when you look at it. game.events 'creepy'
// { kind, x, y, z } lets the sound side whisper in sync.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { auraAt } from './magic.js';

const C = (hex) => new THREE.Color(hex);
const LEAF = { oak: C(0x5f8a2c), birch: C(0x86a84a), pine: C(0x2e5a34), spruce: C(0x2e5a34), fir: C(0x2e5a34), dark: C(0x3a5a22), jungle: C(0x4f9a2a), acacia: C(0x7a9a2a), mangrove: C(0x4a7a2a) };
const AUTUMN = [C(0xc8742a), C(0xd8a030), C(0xa84a22), C(0xb89a40)];
const PETAL = [C(0xf4b8cc), C(0xf8d0dc), C(0xffffff), C(0xe8a0b8)];
const WINGS = { meadow: [0xf0a030, 0xf8e060, 0xffffff, 0xd8603a], forest: [0x4a78d8, 0x8a5a30, 0xf0f0e0, 0xd8b040], jungle: [0x2a8af8, 0x30d070, 0xf04080, 0xf8d020], other: [0xf8f0e0, 0xf0c040, 0x9ab0f0] };

export class AmbientFX {
  constructor(game) {
    this.game = game; this.t = 0; this.step = 0;
    this.leafIds = new Set(); this.lightIds = new Set(); this.refresh();
    this._c = new THREE.Color();
    this.env = { magic: 0, evil: 0, polarity: 0, t: 0 }; this.creepyT = 30 + Math.random() * 60; this.events = [];
    // a placed block: a small puff of its own dust
    game.world.blockListeners?.push((x, y, z, old, b) => { if (b > 0 && !old && this.on()) { const d = BLOCKS[b]; if (d?.tiles) game.particles.chips(x, y, z, d.tiles.side, this.cols(), 6, null, 0.9); } });
  }
  cols() { return this.game.particles?.u?.cols?.value || 32; }
  refresh() {
    this.leafIds.clear(); this.lightIds.clear();
    this.flowerIds = new Set(); this.waterIds = new Set();
    for (const d of BLOCKS) { if (!d) continue; if (/leaves|blossom/.test(d.name) && d.shape === 'cube') this.leafIds.add(d.id); if (/torch|campfire|fire|lantern|kiln_lit|forge|brazier/.test(d.name) && d.light) this.lightIds.add(d.id);
      if (d.shape === 'cross' && /flower|daisy|bell|poppy|tulip|rose|lily|orchid|lavender|sunflower|blossom/.test(d.name)) this.flowerIds.add(d.id); if (d.liquid && /water/.test(d.name)) this.waterIds.add(d.id); }
  }
  on() { return this.game.settings?.particles !== 'off'; }
  rate() { const s = this.game.settings?.particles; return (s === 'minimal' ? 0.15 : s === 'some' ? 0.5 : 1) * (this.game.mobile ? 0.5 : 1); }
  update(dt) {
    const g = this.game, P = g.particles, w = g.world, p = g.player;
    if (!P || !w || !p || !g.playing || !this.on()) return;
    const R = this.rate(), rnd = Math.random;
    const W = g.grass?.u; P.wind = W ? { x: W.windDir.value.x, z: W.windDir.value.y, s: W.windStr.value } : null;
    const px = p.pos.x, py = p.pos.y, pz = p.pos.z, day = g.daylight ?? 1, sky = g.sky, rain = sky?.localRain ?? (sky?.weather?.rain || 0);   // local: under the storm clouds
    const biome = sky?._air?.name || '', cold = /snow|frozen|ice|frost|taiga|tundra|fir|peaks|glacier/.test(biome);
    const autumn = /birch|maple|autumn|dark_forest|old_growth/.test(biome) ? 0.45 : 0.08;
    const gust = W ? W.windStr.value : 0.6;
    const n = (k) => { let c = k * R; let m = Math.floor(c); if (rnd() < c - m) m++; return m; };
    // falling leaves and petals: sample cells in the canopy around you
    for (let k = n(6); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 32), y = Math.floor(py + rnd() * 18 - 3), z = Math.floor(pz + (rnd() - 0.5) * 32);
      const id = w.get(x, y, z);
      if (!this.leafIds.has(id) || w.get(x, y - 1, z) !== 0 || rnd() > 0.35 * gust) continue;
      const nm = BLOCKS[id].name, blossom = /cherry|blossom|apple/.test(nm);
      const col = blossom ? PETAL[(rnd() * 4) | 0] : rnd() < autumn ? AUTUMN[(rnd() * 4) | 0] : LEAF[Object.keys(LEAF).find(s => nm.includes(s)) || 'oak'];
      P.add(x + rnd(), y - 0.02, z + rnd(), 0, -0.01, 0, col, 5 + rnd() * 4, blossom ? 0.045 : 0.06, null, 0.02, 2);
    }
    // fireflies: dusk and night, near the ground over grass and in swamps / meadows
    if (day < 0.55 && w.dim === 0 && !cold) for (let k = n(/swamp|meadow|plains|forest|river|mangrove/.test(biome) ? 1.2 : 0.4); k-- > 0;) {
      const x = px + (rnd() - 0.5) * 24, z = pz + (rnd() - 0.5) * 24, top = w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(py) + 8) : py;
      if (!(top > -1e8) || Math.abs(top - py) > 10) continue;
      P.add(x, top + 1 + rnd() * 1.5, z, (rnd() - 0.5) * 0.01, 0.002, (rnd() - 0.5) * 0.01, this._c.setRGB(1.6, 2.4, 0.5).clone(), 3 + rnd() * 3, 0.04, null, -0.005, 3);
    }
    // dust motes: daylight indoors (under a roof, sky light around)
    if (day > 0.5 && rnd() < 0.25 * R && w.skyExposed && !w.skyExposed(px, py + 1.6, pz)) {
      P.add(px + (rnd() - 0.5) * 6, py + 0.5 + rnd() * 2.5, pz + (rnd() - 0.5) * 6, 0, 0.001, 0, this._c.setRGB(0.5, 0.46, 0.38).clone(), 5 + rnd() * 4, 0.025, null, -0.004, 3);
    }
    // weather: snowflakes in cold biomes, splashes elsewhere
    if (rain > 0.1 && w.dim === 0) {
      if (cold) for (let k = n(14 * rain); k-- > 0;) P.add(px + (rnd() - 0.5) * 28, py + 8 + rnd() * 8, pz + (rnd() - 0.5) * 28, 0, -0.02, 0, this._c.setRGB(0.95, 0.97, 1).clone(), 6, 0.04, null, 0.06, 2);
      else for (let k = n(6 * rain); k-- > 0;) {
        const x = px + (rnd() - 0.5) * 20, z = pz + (rnd() - 0.5) * 20, top = w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(py) + 20) : -1e9;
        if (!(top > -1e8) || Math.abs(top - py) > 14) continue;
        for (let m = 0; m < 2; m++) P.add(x, top + 1.02, z, (rnd() - 0.5) * 0.04, 0.05 + rnd() * 0.03, (rnd() - 0.5) * 0.04, this._c.setRGB(0.7, 0.8, 0.95).clone(), 0.35, 0.03, null, 0.9);
      }
    }
    // embers above torches, fires, forges and lanterns near you
    for (let k = n(8); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 20), y = Math.floor(py + (rnd() - 0.5) * 10), z = Math.floor(pz + (rnd() - 0.5) * 20);
      if (!this.lightIds.has(w.get(x, y, z)) || rnd() > 0.5) continue;
      P.add(x + 0.5 + (rnd() - 0.5) * 0.2, y + 0.75, z + 0.5 + (rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.01, 0.03 + rnd() * 0.02, (rnd() - 0.5) * 0.01, this._c.setRGB(3.2, 1.3, 0.35).clone(), 0.8 + rnd() * 0.6, 0.03, null, -0.02, 1);
    }
    // the Ember Realm: ash and glowing cinders drifting down
    if (w.dim === 1) for (let k = n(8); k-- > 0;) {
      const ember = rnd() < 0.12;
      P.add(px + (rnd() - 0.5) * 30, py + 6 + rnd() * 10, pz + (rnd() - 0.5) * 30, 0, -0.01, 0, ember ? this._c.setRGB(2.6, 0.9, 0.25).clone() : this._c.setRGB(0.32, 0.3, 0.3).clone(), 7, ember ? 0.03 : 0.045, null, 0.02, ember ? 3 : 2);
    }
    // cave drips: under a ceiling with no sky, from solid cells with air below
    if (w.skyExposed && !w.skyExposed(px, py + 1.6, pz)) for (let k = n(2); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 16), y = Math.floor(py + 2 + rnd() * 8), z = Math.floor(pz + (rnd() - 0.5) * 16);
      if (w.get(x, y, z) <= 0 || w.get(x, y - 1, z) !== 0 || rnd() > 0.06) continue;
      P.add(x + 0.3 + rnd() * 0.4, y - 0.02, z + 0.3 + rnd() * 0.4, 0, -0.02, 0, this._c.setRGB(0.35, 0.45, 0.6).clone(), 1.4, 0.03, null, 0.9);
    }
    this.life(dt, R, n, day, biome, cold);
    this.uncanny(dt, R, n, day);
    // footsteps: a little dust of the block underfoot, splashes in shallow water
    this.step += Math.hypot(p.vel.x, p.vel.z) * 20 * dt;
    if (p.onGround && this.step > 1.6) {
      this.step = 0;
      const below = w.get(Math.floor(px), Math.floor(py - 0.2), Math.floor(pz)), d = BLOCKS[below], inWater = BLOCKS[w.get(Math.floor(px), Math.floor(py + 0.1), Math.floor(pz))]?.liquid;
      if (inWater) P.burst?.(px, py + 0.2, pz, 0xb8d4f0, Math.ceil(5 * R), 0.08);
      else if (d?.tiles && R > 0.2) P.dust?.(Math.floor(px) + 0.5, Math.floor(py - 0.2) + 1, Math.floor(pz) + 0.5, d.tiles.top ?? d.tiles.side, this.cols(), Math.ceil(3 * R));
    }
  }
  // butterflies, gnats, bees, moths, magic motes, demon embers / wisps / shadows
  life(dt, R, n, day, biome, cold) {
    const g = this.game, P = g.particles, w = g.world, p = g.player, rnd = Math.random, px = p.pos.x, py = p.pos.y, pz = p.pos.z;
    const col = (hex, k = 1) => this._c.setHex(hex).multiplyScalar(k).clone();
    // the environment, sampled every 1.5 s: the magic climate and blight / war of the land, the aura of nearby blocks
    if ((this.env.t -= dt) <= 0) {
      this.env.t = 1.5; let magic = 0, evil = w.dim === 1 ? 0.7 : 0, pol = 0;
      try { const c = g.gen?.col?.(Math.floor(px), Math.floor(pz)); if (c && w.dim === 0) { magic = c.magic || 0; evil = Math.max(evil, c.blight || 0, c.war ? 0.6 : 0); } } catch (e) { /* worldgen not ready */ }
      try { const a = auraAt(w, Math.floor(px), Math.floor(py), Math.floor(pz), 6); magic += Math.min(1, a.power * 0.08); pol = a.polarity; if (a.polarity < 0) evil = Math.max(evil, Math.min(1, -a.polarity * 0.08)); } catch (e) { /* no aura */ }
      Object.assign(this.env, { magic: Math.min(1, magic), evil: Math.min(1, evil), polarity: pol });
    }
    const E = this.env, ground = (x, z) => (w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(py) + 10) : py - 1);
    // butterflies: daytime, meadows / plains / forests / jungles, fluttering (wind drift + flutter), wing colours by biome
    if (day > 0.6 && w.dim === 0 && !cold && /meadow|plains|forest|flower|jungle|rainforest|cherry|savanna|birch/.test(biome)) for (let k = n(0.25); k-- > 0;) {
      const x = px + (rnd() - 0.5) * 24, z = pz + (rnd() - 0.5) * 24, y = ground(x, z);
      if (!(y > -1e8) || Math.abs(y - py) > 10) continue;
      const set = WINGS[/meadow|plains|flower|cherry|savanna/.test(biome) ? 'meadow' : /jungle|rainforest/.test(biome) ? 'jungle' : /forest|birch/.test(biome) ? 'forest' : 'other'];
      const c = set[(rnd() * set.length) | 0];
      for (let m = 0; m < 2; m++) P.add(x + m * 0.06, y + 1.2 + rnd() * 1.2, z, (rnd() - 0.5) * 0.04, 0.004, (rnd() - 0.5) * 0.04, col(c), 7, 0.055, null, -0.003, 2);
    }
    // seeds and grass fluff drifting low over grassland in the wind (tiny pale squares)
    if (day > 0.4 && w.dim === 0 && /plains|meadow|savanna|forest|flower|cherry|birch/.test(biome)) for (let k = n(0.8); k-- > 0;)
      P.add(px + (rnd() - 0.5) * 26, py - 0.5 + rnd() * 2.5, pz + (rnd() - 0.5) * 26, 0, 0.002, 0, col(rnd() < 0.7 ? 0xe8e4c8 : 0xb8c890), 6 + rnd() * 4, 0.022, null, 0.004, 2);
    // gnat swarms over still water (dusk and day), bees at flowers (day), moths round lights (night)
    for (let k = n(3); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 20), y = Math.floor(py + (rnd() - 0.5) * 6), z = Math.floor(pz + (rnd() - 0.5) * 20), id = w.get(x, y, z);
      if (this.waterIds.has(id) && w.get(x, y + 1, z) === 0 && day > 0.3 && rnd() < 0.3) { for (let m = 0; m < 5; m++) P.add(x + 0.5 + (rnd() - 0.5) * 0.6, y + 1.4 + rnd() * 0.6, z + 0.5 + (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.02, 0, (rnd() - 0.5) * 0.02, col(0x1a1a14), 2.5, 0.02, null, -0.002, 2); }
      else if (this.flowerIds.has(id) && day > 0.6 && rnd() < 0.25) { P.add(x + 0.5, y + 0.7 + rnd() * 0.4, z + 0.5, (rnd() - 0.5) * 0.03, 0.002, (rnd() - 0.5) * 0.03, col(rnd() < 0.5 ? 0xe8b020 : 0x241a10), 3, 0.03, null, -0.002, 2); }
      else if (this.lightIds.has(id) && day < 0.45 && rnd() < 0.35) { P.add(x + 0.5 + (rnd() - 0.5) * 1.2, y + 0.6 + rnd(), z + 0.5 + (rnd() - 0.5) * 1.2, (rnd() - 0.5) * 0.03, 0.003, (rnd() - 0.5) * 0.03, col(0xd8d0c0), 3, 0.035, null, -0.001, 2); }
    }
    // magic motes: density with the magic field; light polarity gold / cyan, dark violet; they glow and rise
    if (E.magic > 0.15) for (let k = n(E.magic * 2.5); k-- > 0;) {
      const c = E.polarity < -1 ? (rnd() < 0.5 ? 0x9a40e0 : 0x5a20a0) : rnd() < 0.5 ? 0x60e0f0 : 0xf0d070;
      P.add(px + (rnd() - 0.5) * 18, py - 1 + rnd() * 4, pz + (rnd() - 0.5) * 18, (rnd() - 0.5) * 0.005, 0.008 + rnd() * 0.008, (rnd() - 0.5) * 0.005, col(c, 2.2), 3 + rnd() * 3, 0.03, null, -0.01, 3);
    }
    // evil places: smouldering red-black embers, smoke wisps, shadows creeping along the ground
    if (E.evil > 0.25) for (let k = n(E.evil * 3); k-- > 0;) {
      const x = px + (rnd() - 0.5) * 22, z = pz + (rnd() - 0.5) * 22, y = ground(x, z), r = rnd();
      if (!(y > -1e8) || Math.abs(y - py) > 12) continue;
      if (r < 0.4) P.add(x, y + 1 + rnd() * 2, z, (rnd() - 0.5) * 0.01, 0.01, (rnd() - 0.5) * 0.01, col(rnd() < 0.6 ? 0xb01808 : 0x200404, rnd() < 0.6 ? 1.8 : 1), 2.5, 0.03, null, -0.012, 3);
      else if (r < 0.7) P.add(x, y + 1.1, z, 0, 0.012, 0, col(0x302828), 4, 0.07, null, -0.01, 2);
      else for (let m = 0; m < 4; m++) P.add(x + m * 0.18 * (rnd() - 0.3), y + 1.02, z + m * 0.18 * (rnd() - 0.3), (rnd() - 0.5) * 0.02, 0, (rnd() - 0.5) * 0.02, col(0x050404), 2, 0.08, null, 0, 2);
    }
  }
  // rare creepy events: night or evil places, one at a time, every 40-120 s (sooner where evil is strong)
  uncanny(dt, R, n, day) {
    const g = this.game, w = g.world, p = g.player, cam = g.camera, rnd = Math.random;
    for (const e of this.events) e.update(dt);
    this.events = this.events.filter(e => !e.done);
    const evil = this.env.evil, dark = day < 0.4 || w.dim === 1 || !w.skyExposed?.(p.pos.x, p.pos.y + 1.6, p.pos.z);
    if (!(dark || evil > 0.35) || this.events.length || R < 0.2) return;
    if ((this.creepyT -= dt * (1 + evil * 2)) > 0) return;
    this.creepyT = 40 + rnd() * 80;
    const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    const pick = rnd(), emit = (kind, x, y, z) => g.events?.emit?.('creepy', { kind, x, y, z });
    if (pick < 0.4) {   // the earth cracks and a hand rises: ahead of you, 8-14 blocks, on open ground
      const a = (rnd() - 0.5) * 1.2, d = 8 + rnd() * 6, x = p.pos.x + (fwd.x * Math.cos(a) - fwd.z * Math.sin(a)) * d, z = p.pos.z + (fwd.z * Math.cos(a) + fwd.x * Math.sin(a)) * d;
      const y = w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(p.pos.y) + 6) : p.pos.y - 1;
      if (!(y > -1e8) || Math.abs(y - p.pos.y) > 6 || w.get(Math.floor(x), y + 1, Math.floor(z)) !== 0) return;
      this.events.push(new RisingHand(g, Math.floor(x) + 0.5, y + 1, Math.floor(z) + 0.5)); emit('hand', x, y + 1, z);
    } else if (pick < 0.7) {   // a ghost wisp drifts across, a few blocks away
      this.events.push(new Wisp(g, p.pos.x + fwd.z * 10, p.pos.y + 1.5, p.pos.z - fwd.x * 10, -fwd.z, fwd.x)); emit('ghost', p.pos.x, p.pos.y, p.pos.z);
    } else {   // a shadow figure at the edge of your light, off to the side of your view
      const a = (rnd() < 0.5 ? -1 : 1) * (0.75 + rnd() * 0.25), d = 12 + rnd() * 6, x = p.pos.x + (fwd.x * Math.cos(a) - fwd.z * Math.sin(a)) * d, z = p.pos.z + (fwd.z * Math.cos(a) + fwd.x * Math.sin(a)) * d;
      const y = w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(p.pos.y) + 6) : p.pos.y - 1;
      if (!(y > -1e8) || Math.abs(y - p.pos.y) > 6) return;
      this.events.push(new ShadowFigure(g, x, y + 1, z)); emit('figure', x, y + 1, z);
    }
  }
}

// a shadow hand: palm, four fingers and a thumb in dark bone-grey boxes, rising out of a crack, reaching up
// (fingers spread and curl), sinking back; harmless ambience (no collision), removed after ~6 s
class RisingHand {
  constructor(g, x, y, z) {
    this.g = g; this.t = 0; this.done = false;
    const m = new THREE.MeshLambertMaterial({ color: 0x2a2622 }), G = new THREE.Group(), box = (w, h, d, px, py, pz) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(px, py, pz); G.add(b); return b; };
    box(0.12, 0.5, 0.12, 0, -0.25, 0);                          // wrist
    box(0.28, 0.26, 0.1, 0, 0.12, 0);                          // palm
    this.fingers = [-0.105, -0.035, 0.035, 0.105].map((fx) => { const f = new THREE.Group(); f.position.set(fx, 0.25, 0); const seg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.2, 0.055), m); seg.position.y = 0.1; f.add(seg); G.add(f); return f; });
    this.thumb = new THREE.Group(); this.thumb.position.set(-0.15, 0.1, 0); { const s = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, 0.055), m); s.position.y = 0.08; this.thumb.add(s); } this.thumb.rotation.z = 0.8; G.add(this.thumb);
    G.position.set(x, y - 0.9, z); G.rotation.y = Math.random() * 6.283; this.obj = G; this.base = y;
    g.scene.add(G);
    for (let k = 0; k < 3; k++) g.particles?.dust?.(x, y, z, BLOCKS[g.world.get(Math.floor(x), Math.floor(y - 1), Math.floor(z))]?.tiles?.top ?? 0, g.particles.u.cols.value, 6);
  }
  update(dt) {
    this.t += dt; const t = this.t, G = this.obj;
    const rise = t < 1.6 ? t / 1.6 : t < 4.2 ? 1 : Math.max(0, 1 - (t - 4.2) / 1.6);
    G.position.y = this.base - 0.9 + rise * 0.95;
    const reach = Math.sin(Math.min(1, Math.max(0, (t - 1.2) / 2.5)) * Math.PI);
    this.fingers.forEach((f, i) => { f.rotation.x = -0.9 + reach * 0.9 + Math.sin(t * 6 + i) * 0.08; f.rotation.z = (i - 1.5) * 0.12 * reach; });
    G.rotation.x = -0.25 * reach;
    const b = this.g.world.brightnessAt?.(G.position.x, this.base, G.position.z) ?? 0.2;
    G.children.forEach(c => c.material && c.material.color.setScalar(0.04 + 0.18 * b));
    if (t > 6) { this.g.scene.remove(G); G.traverse(c => c.geometry?.dispose()); this.done = true; }
  }
}
// a ghost wisp: a pale glowing streak gliding across, leaving a short trail
class Wisp {
  constructor(g, x, y, z, dx, dz) { this.g = g; this.t = 0; this.done = false; this.p = new THREE.Vector3(x, y, z); this.v = new THREE.Vector3(dx, 0, dz).multiplyScalar(2.2); this.c = new THREE.Color(0.55, 0.9, 1.1); }
  update(dt) {
    this.t += dt; this.p.addScaledVector(this.v, dt); this.p.y += Math.sin(this.t * 2.3) * dt * 0.4;
    if (Math.random() < 0.8) this.g.particles?.add(this.p.x, this.p.y, this.p.z, 0, 0.002, 0, this.c, 0.9, 0.05, null, -0.005, 1);
    if (this.t > 5) this.done = true;
  }
}
// a shadow figure: a tall black silhouette at the edge of the light; it is gone the moment you look at it
class ShadowFigure {
  constructor(g, x, y, z) {
    this.g = g; this.t = 0; this.done = false;
    const m = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false });
    const G = new THREE.Group(), body = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 1.5), m), head = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), m);
    body.position.y = 0.75; head.position.y = 1.72; G.add(body, head); G.position.set(x, y, z); this.obj = G; g.scene.add(G);
  }
  update(dt) {
    this.t += dt; const cam = this.g.camera, G = this.obj;
    G.lookAt(cam.position.x, G.position.y, cam.position.z);
    const to = new THREE.Vector3().subVectors(G.position, cam.position).normalize(), fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
    const looked = fwd.dot(to) > 0.94;
    if (looked || this.t > 8) { this.fade = (this.fade || 0) + dt * (looked ? 6 : 1); G.children.forEach(c => (c.material.opacity = Math.max(0, 0.85 - this.fade))); }
    if ((this.fade || 0) >= 0.85) { this.g.scene.remove(G); G.traverse(c => c.geometry?.dispose()); this.done = true; }
  }
}
