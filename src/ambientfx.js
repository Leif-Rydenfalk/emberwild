// Ambient particle effects: everything spawns into the one pooled particle system (sky.js Particles: one
// draw call, pixel squares, lit by the light at the player, emissive ones glow in HDR) from cheap random
// sampling around the player, a fixed number of world lookups per frame, within the particle budget (Options:
// Particles all / some / minimal; phones half). Emitters:
//   falling leaves from canopies (species colour, more in gusts and autumn-tinted biomes), blossom petals from
//   cherry / blossom trees, fireflies at dusk over grass and swamps, dust motes in daylit rooms, snowflakes in
//   cold biomes when it precipitates, rain splashes on the ground, torch / fire / forge embers, Ember Realm ash,
//   cave drips, footstep dust and water splashes, a puff when a block is placed.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';

const C = (hex) => new THREE.Color(hex);
const LEAF = { oak: C(0x5f8a2c), birch: C(0x86a84a), pine: C(0x2e5a34), spruce: C(0x2e5a34), fir: C(0x2e5a34), dark: C(0x3a5a22), jungle: C(0x4f9a2a), acacia: C(0x7a9a2a), mangrove: C(0x4a7a2a) };
const AUTUMN = [C(0xc8742a), C(0xd8a030), C(0xa84a22), C(0xb89a40)];
const PETAL = [C(0xf4b8cc), C(0xf8d0dc), C(0xffffff), C(0xe8a0b8)];

export class AmbientFX {
  constructor(game) {
    this.game = game; this.t = 0; this.step = 0;
    this.leafIds = new Set(); this.lightIds = new Set(); this.refresh();
    this._c = new THREE.Color();
    // a placed block: a small puff of its own dust
    game.world.blockListeners?.push((x, y, z, old, b) => { if (b > 0 && !old && this.on()) { const d = BLOCKS[b]; if (d?.tiles) game.particles.chips(x, y, z, d.tiles.side, this.cols(), 6, null, 0.9); } });
  }
  cols() { return this.game.particles?.u?.cols?.value || 32; }
  refresh() {
    this.leafIds.clear(); this.lightIds.clear();
    for (const d of BLOCKS) { if (!d) continue; if (/leaves|blossom/.test(d.name) && d.shape === 'cube') this.leafIds.add(d.id); if (/torch|campfire|fire|lantern|kiln_lit|forge|brazier/.test(d.name) && d.light) this.lightIds.add(d.id); }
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
    // footsteps: a little dust of the block underfoot, splashes in shallow water
    this.step += Math.hypot(p.vel.x, p.vel.z) * 20 * dt;
    if (p.onGround && this.step > 1.6) {
      this.step = 0;
      const below = w.get(Math.floor(px), Math.floor(py - 0.2), Math.floor(pz)), d = BLOCKS[below], inWater = BLOCKS[w.get(Math.floor(px), Math.floor(py + 0.1), Math.floor(pz))]?.liquid;
      if (inWater) P.burst?.(px, py + 0.2, pz, 0xb8d4f0, Math.ceil(5 * R), 0.08);
      else if (d?.tiles && R > 0.2) P.dust?.(Math.floor(px) + 0.5, Math.floor(py - 0.2) + 1, Math.floor(pz) + 0.5, d.tiles.top ?? d.tiles.side, this.cols(), Math.ceil(3 * R));
    }
  }
}
