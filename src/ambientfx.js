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
// 2026-11-28 (Leif: "particles like butterflies too", portals "with glow and particles", the eye "must fly toward the
// portal room with particles"): pollen and seed motes drifting on the wind over grass by day; portal breath (motes
// drawn into the gate, sparks off its frame) and the green glimmer of an eyed rift frame; flyEye(): the thrown void
// eye as a visible item gliding toward the sanctum with a violet trail, hovering, then dropping or shattering.
import { SERVICES } from './registry.js';
import { FlameField, flameKind } from './flamefield.js';   // pixel flames on campfires and fire (R164, R299)
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { shelfLikeId } from './shelflook.js';
import { auraAt, magicOf } from './magic.js';
import { WATER_SOUNDS } from './audio/coverage.js';
import { Splashes, isWater, surfaceY } from './splashes.js';   // classic water splashes: bodies, items, arrows, blocks, swim drips, rain pips   // water builder: dive / surface / bubble sfx names
import { SPR, SMOKE_FRAMES, MOTH_FRAMES, MOTE_FRAMES, mute } from './particles.js';   // pixel sprites (2026-11-29): leaves, flakes, drops, runes, motes, gloom
export const MIN_D = 3, AMBIENT_CAP = 260;   // no ambient particle within 3 blocks of the eye; at most 260 at once (full rate)

const C = (hex) => new THREE.Color(hex);
const LEAF = { oak: C(0x5f8a2c), birch: C(0x86a84a), pine: C(0x2e5a34), spruce: C(0x2e5a34), fir: C(0x2e5a34), dark: C(0x3a5a22), jungle: C(0x4f9a2a), acacia: C(0x7a9a2a), mangrove: C(0x4a7a2a) };
const AUTUMN = [C(0xc8742a), C(0xd8a030), C(0xa84a22), C(0xb89a40)];
const PETAL = [C(0xf4b8cc), C(0xf8d0dc), C(0xffffff), C(0xe8a0b8)];
const WINGS = { meadow: [0xf0a030, 0xf8e060, 0xffffff, 0xd8603a], forest: [0x4a78d8, 0x8a5a30, 0xf0f0e0, 0xd8b040], jungle: [0x2a8af8, 0x30d070, 0xf04080, 0xf8d020], other: [0xf8f0e0, 0xf0c040, 0x9ab0f0] };

export class AmbientFX {
  constructor(game) {
    this.game = game; this.t = 0; this.step = 0;
    this.splashes = new Splashes(game);
    this.wasUnder = false; this.bubbleT = 0;   // water builder: head-under-water edge (dive / surface), bubble timer
    this.leafIds = new Set(); this.lightIds = new Set(); this.refresh();
    this._c = new THREE.Color();
    this.env = { magic: 0, evil: 0, polarity: 0, t: 0 }; this.creepyT = 30 + Math.random() * 60; this.events = [];
    // a placed block: a small puff of its own dust
    game.world.blockListeners?.push((x, y, z, old, b) => { if (b > 0 && !old && this.on()) { const d = BLOCKS[b]; if (d?.tiles) game.particles.chips(x, y, z, d.tiles.side, this.cols(), 6, null, 0.9); } });
  }
  cols() { return this.game.particles?.u?.cols?.value || 32; }
  refresh() {
    this.leafIds.clear(); this.lightIds.clear();
    this.flowerIds = new Set(); this.waterIds = new Set(); this.grassIds = new Set(); this.portalIds = new Map(); this.eyedIds = new Set();
    this.graveIds = new Set();   // graves, ossuaries, bones, soul silt, blighted earth: pale wicks rise at night
    for (const d of BLOCKS) { if (!d) continue;
      if (d.shape === 'cube' && /^(grass|meadow_grass|lush_grass)$/.test(d.name)) this.grassIds.add(d.id);
      if (d.shape === 'portal') this.portalIds.set(d.id, /void/.test(d.name) ? 0x40ffd0 : 0xb050ff);
      if (d.eyed && d.riftFrame) this.eyedIds.add(d.id); if (/leaves|blossom/.test(d.name) && d.shape === 'cube') this.leafIds.add(d.id); if (/torch|campfire|fire|lantern|kiln_lit|forge|brazier/.test(d.name) && d.light) this.lightIds.add(d.id);
      if (d.shape === 'cross' && /flower|daisy|bell|poppy|tulip|rose|lily|orchid|lavender|sunflower|blossom/.test(d.name)) this.flowerIds.add(d.id); if (d.liquid && /water/.test(d.name)) this.waterIds.add(d.id);
      if (/gravestone|bone_pile|ossuary_wall|soul_silt|withered_grass|blighted_soil|skull_candle|colossus_face/.test(d.name)) this.graveIds.add(d.id); }
  }
  on() { return this.game.settings?.particles !== 'off'; }
  rate() { const s = this.game.settings?.particles; return (s === 'minimal' ? 0.15 : s === 'some' ? 0.5 : 1) * (this.game.mobile ? 0.5 : 1) * (this.game._perfMode ? 0.3 : 1); }   // Performance mode: few
  // every ambient particle has a source that makes sense and spawns at least MIN_D blocks from the eye
  // (Leif: "random black squares covering the screen is just annoying"); never black, never in open air
  // o: sprite options for particles.js emit() (spr, frames, spin, drag, swirl, grow...); without it the legacy shard / mote
  add(x, y, z, vx, vy, vz, c, life, size, grav, flags, o) {
    const cam = this.game.camera.position, dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    if (dx * dx + dy * dy + dz * dz < MIN_D * MIN_D) return false;
    if ((this._live >= 0 ? this._live : this.live()) >= this.cap()) return false;
    const P = this.game.particles;
    let i;
    if (o && P.emit) i = P.emit({ x, y, z, vx, vy, vz, c, life, size, grav, flags: (flags | 4) >>> 0, ...o });
    else i = P.add(x, y, z, vx, vy, vz, c, life, size, null, grav, flags | 4);
    if (this._live >= 0 && !(i < 0)) this._live++;   // the pool only appends between its updates (particles.js emit)
    return true;
  }
  live() { const P = this.game.particles, F = P.flag; if (!F) return 0; let n = 0; for (let i = 0; i < P.n; i++) if (F[i] & 4) n++; return n; }
  cap() { return Math.round(AMBIENT_CAP * this.rate()); }
  // per-frame cost by part into the tick budget's report (sub-entries 'fx.*', performance round 4: ambientfx was ~3 ms a
  // frame on Leif's M1 with no breakdown): fx.splashes, fx.ambient (the emitters here), fx.creatures (birds, forest life,
  // butterflies: creatures.js adds fx.birds / fx.forest), fx.diving
  update(dt) {
    const B = this.game.budget, t0 = performance.now();
    try { (this.flames ||= new FlameField(this.game)).update(dt); } catch (e) { if (!this._flameErr) { this._flameErr = true; console.error('flames', e); } }
    try { this.torchSmoke(dt); } catch (e) { if (!this._torchErr) { this._torchErr = true; console.error('torch smoke', e); } }
    try { this.update0(dt, B, t0); } finally { this._live = -1; B?.rec('fx.total', performance.now() - t0, true); }
  }
  // the near torches give off a thread of smoke and now and then a spark that climbs (R354)
  // under high dread (the Dying Wick), bare torches occasionally throw a pale ash-blue spark as the Greying draws on them
  torchSmoke(dt) {
    const g = this.game, L = this.flames?.nearTorches; if (!L?.length || !g.particles || !g.playing || !this.on()) return;
    const dread = Math.min(1, Math.max(g.player?.dread || 0, g.fear?.level || 0));
    const redNight = (g.sky?.mood?.tint?.[0] || 0) > 1.3;
    for (const v of L) {
      const r = Math.random();
      if (r < dt * 1.4) { const c = 0.14 + Math.random() * 0.08; this.add(v.x, v.y + 0.42, v.z, 0, 0.012 + Math.random() * 0.008, 0, new THREE.Color(c, c, c * 1.05), 1.2 + Math.random(), 0.07, -0.02, 2, { spr: SPR.SMOKE, frames: SMOKE_FRAMES, drag: 1.2, grow: true, rot: Math.random() * 6.283 }); }
      else if (r < dt * 2.6) {
        const chill = dread > 0.35 && Math.random() < dread * 0.45;
        const hex = v.w > 1.5 ? 0x55c8e8 : chill ? 0x82b8d8 : redNight && Math.random() < 0.35 ? 0xd83a28 : 0xff8a30;
        this.add(v.x, v.y + 0.2, v.z, (Math.random() - 0.5) * 0.02, 0.03 + Math.random() * 0.02, (Math.random() - 0.5) * 0.02, new THREE.Color(hex).multiplyScalar(1.9), 0.5 + Math.random() * 0.6, 0.03, -0.01, 3, { spr: SPR.SPARK, drag: 0.8 });
      }
    }
  }
  update0(dt, BU, t0) {
    const g = this.game, P = g.particles, w = g.world, p = g.player;
    try { this.splashes.update(dt); } catch (e) { if (!this._splErr) { this._splErr = true; console.error('splashes', e); } }
    let tq = performance.now(); BU?.rec('fx.splashes', tq - t0, true);
    if (!P || !w || !p || !g.playing || !this.on()) return;
    this._live = this.live();   // counted once a frame, then kept by add() (it was a scan of the whole pool per add)
    P.nearKill = g.camera.position; P.nearKillD = MIN_D * 0.8;   // ambient particles that drift close to the eye vanish (sky.js)
    const R = this.rate(), rnd = Math.random;
    const W = g.grass?.u; P.wind = W ? { x: W.windDir.value.x, z: W.windDir.value.y, s: W.windStr.value } : null;
    const px = p.pos.x, py = p.pos.y, pz = p.pos.z, day = g.daylight ?? 1, sky = g.sky, rain = sky?.localRain ?? (sky?.weather?.rain || 0);
    const biome = sky?._air?.name || '', cold = /snow|frozen|ice|frost|taiga|tundra|fir|peaks|glacier/.test(biome);
    const autumn = /birch|maple|autumn|dark_forest|old_growth/.test(biome) ? 0.45 : 0.08;
    const gust = W ? W.windStr.value : 0.6;
    const n = (k) => { const c = k * R; let m = Math.floor(c); if (rnd() < c - m) m++; return m; };
    const col = (hex, k = 1) => this._c.setHex(hex).multiplyScalar(k).clone();
    const mcol = (hex, k = 1) => mute(this._c.setHex(hex), k).clone();   // magic light: muted toward grey, dim (never confetti)
    // falling leaves and petals: from a canopy cell with air below (a tree overhead or nearby)
    for (let k = n(0.8); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 36), y = Math.floor(py + rnd() * 18 - 2), z = Math.floor(pz + (rnd() - 0.5) * 36);
      const id = w.get(x, y, z);
      if (!this.leafIds.has(id) || w.get(x, y - 1, z) !== 0 || rnd() > 0.5 * gust) continue;
      const nm = BLOCKS[id].name, blossom = /cherry|blossom|apple/.test(nm);
      const c = blossom ? PETAL[(rnd() * 4) | 0] : rnd() < autumn ? AUTUMN[(rnd() * 4) | 0] : LEAF[Object.keys(LEAF).find(s => nm.includes(s)) || 'oak'];
      this.add(x + rnd(), y - 0.02, z + rnd(), 0, -0.01, 0, c, 6 + rnd() * 4, blossom ? 0.08 : 0.11, 0.02, 2, { spr: blossom ? SPR.PETAL : SPR.LEAF, rot: rnd() * 6.283, spin: (rnd() - 0.5) * 3 });
    }
    // pollen and seed motes: by day, dry, over grass tops 5-20 blocks around, carried by the wind (flag 2), slowly rising
    if (w.dim === 0 && day > 0.5 && rain < 0.2 && !cold) for (let k = n(1.4); k-- > 0;) {
      const x = px + (rnd() - 0.5) * 40, z = pz + (rnd() - 0.5) * 40, top = w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(py) + 20) : -1e9;
      if (!(top > -1e8) || Math.abs(top - py) > 10 || !this.grassIds.has(w.get(Math.floor(x), top, Math.floor(z)))) continue;
      const seed = rnd() < 0.3;
      this.add(x, top + 1.1 + rnd() * 1.6, z, (rnd() - 0.5) * 0.01, 0.003 + rnd() * 0.004, (rnd() - 0.5) * 0.01, seed ? col(0xf4f0e0) : col(0xf8e8a0, 1.1), seed ? 7 : 5, seed ? 0.07 : 0.045, -0.002, 2, { spr: seed ? SPR.FEATHER : SPR.MOTE, rot: rnd() * 6.283, spin: seed ? (rnd() - 0.5) * 2 : 0 });
    }
    // portals breathe: motes drawn in toward the gate from both sides, sparks off its frame; an eyed rift frame glimmers green
    for (let k = n(1.6); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 28), y = Math.floor(py + (rnd() - 0.5) * 12), z = Math.floor(pz + (rnd() - 0.5) * 28), id = w.get(x, y, z);
      const pc = this.portalIds.get(id);
      if (pc !== undefined) {
        const axisX = w.get(x + 1, y, z) === id || w.get(x - 1, y, z) === id;   // the gate's plane runs along x (or z)
        const side = rnd() < 0.5 ? -1 : 1, off = 0.6 + rnd() * 1.4, cx = x + 0.5 + (axisX ? (rnd() - 0.5) * 0.9 : side * off), cz = z + 0.5 + (axisX ? side * off : (rnd() - 0.5) * 0.9), cy = y + rnd();
        const sp = 0.02 + rnd() * 0.02;
        this.add(cx, cy, cz, (x + 0.5 - cx) * sp, (y + 0.5 - cy) * sp * 0.5, (z + 0.5 - cz) * sp, mcol(pc, 0.8 + rnd() * 0.25), 1.8, 0.05, 0, 1, { spr: SPR.MOTE, frames: MOTE_FRAMES, ox: x + 0.5, oz: z + 0.5, swirl: 0.6 });
        if (rnd() < 0.12) this.add(x + rnd(), y + 1.02, z + rnd(), (rnd() - 0.5) * 0.02, 0.02 + rnd() * 0.02, (rnd() - 0.5) * 0.02, mcol(pc, 1.1), 0.5, 0.035, 0.3, 1, { spr: SPR.SPARK });   // a spark off the top of the gate
      } else if (this.eyedIds.has(id)) {
        this.add(x + 0.3 + rnd() * 0.4, y + 1.05, z + 0.3 + rnd() * 0.4, (rnd() - 0.5) * 0.004, 0.008 + rnd() * 0.006, (rnd() - 0.5) * 0.004, mcol(0x7ae0b0, 0.9), 1.8, 0.05, -0.004, 1, { spr: SPR.MOTE, frames: MOTE_FRAMES });
      }
    }
    // weather: snowflakes in cold biomes (from the sky, 6-24 blocks around), rain splashes on the ground
    if (rain > 0.1 && w.dim === 0) {
      if (cold) for (let k = n(3 * rain); k-- > 0;) this.add(px + (rnd() - 0.5) * 40, py + 6 + rnd() * 10, pz + (rnd() - 0.5) * 40, 0, -0.02, 0, col(0xf2f4ff), 7, 0.08, 0.06, 2, { spr: SPR.FLAKE, rot: rnd() * 6.283, spin: (rnd() - 0.5) * 1.5 });
      else for (let k = n(5 * rain); k-- > 0;) {   // many tiny splash droplets
        const x = px + (rnd() - 0.5) * 30, z = pz + (rnd() - 0.5) * 30, top = w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(py) + 20) : -1e9;
        if (!(top > -1e8) || Math.abs(top - py) > 14) continue;
        if (isWater(w.get(Math.floor(x), top + 1, Math.floor(z)))) { const s = surfaceY(w, x, top + 1, z); if (Math.abs(s - py) < 14 && rnd() < 0.6) this.splashes.pip(x, s + 0.01, z); continue; }   // open water: a pip on the surface, not a splash on the lake bed
        if (rnd() < 0.2) this.add(x, top + 1.02, z, 0, 0, 0, col(0xb8c8e0), 0.3, 0.1, 0, 0, { spr: SPR.RING, grow: true });   // a ring where a drop lands
        else this.add(x, top + 1.02, z, (rnd() - 0.5) * 0.04, 0.04, (rnd() - 0.5) * 0.04, col(0xb8c8e0), 0.3, 0.035, 0.9, 0, { spr: SPR.DROP, nofade: true, shrink: true });
      }
    }
    // embers above fires, torches, forges; moths at lights at night
    for (let k = n(3); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 24), y = Math.floor(py + (rnd() - 0.5) * 10), z = Math.floor(pz + (rnd() - 0.5) * 24);
      const lid = w.get(x, y, z); if (!this.lightIds.has(lid)) continue;
      const open = /campfire|^fire|brazier|forge/.test(BLOCKS[lid]?.name || ''), r = rnd();
      if (r < 0.4) this.add(x + 0.5 + (rnd() - 0.5) * 0.2, y + 0.75, z + 0.5 + (rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.012, 0.025 + rnd() * 0.012, (rnd() - 0.5) * 0.012, col(0xff7a28, 1.9), 0.9 + rnd() * 0.6, 0.035, -0.012, 3, { spr: SPR.SPARK, drag: 0.6 });   // an ember, fluttering up and slowing
      else if (r < 0.65 && open && !flameKind(BLOCKS[lid])) this.add(x + 0.5 + (rnd() - 0.5) * 0.3, y + 0.55, z + 0.5 + (rnd() - 0.5) * 0.3, 0, 0.03, 0, col(0xffb040, 1.7), 0.35 + rnd() * 0.25, 0.1, -0.02, 1, { spr: SPR.FLAME, frames: 3, drag: 2, shrink: true });   // a flame lick
      else if (r < 0.8 && open) { const v = 0.3 + rnd() * 0.2; this.add(x + 0.5 + (rnd() - 0.5) * 0.2, y + 1.1, z + 0.5 + (rnd() - 0.5) * 0.2, 0, 0.02 + rnd() * 0.01, 0, this._c.setRGB(v, v, v * 1.05).clone(), 2 + rnd(), 0.14, -0.03, 2, { spr: SPR.SMOKE, frames: SMOKE_FRAMES, drag: 1.2, grow: true, rot: rnd() * 6.283, spin: (rnd() - 0.5) * 0.6 }); }   // smoke
      else if (day < 0.45) this.add(x + 0.5 + (rnd() - 0.5) * 1.2, y + 0.6 + rnd(), z + 0.5 + (rnd() - 0.5) * 1.2, (rnd() - 0.5) * 0.03, 0.003, (rnd() - 0.5) * 0.03, col(0xe0d8c8), 3, 0.07, -0.001, 2, { spr: SPR.MOTH, frames: MOTH_FRAMES });   // a moth round the light
    }
    // the Ember Realm: ash and cinders falling from the dark (it is the realm itself that burns)
    if (w.dim === 1) for (let k = n(1.5); k-- > 0;) {
      const ember = rnd() < 0.25;
      this.add(px + (rnd() - 0.5) * 40, py + 6 + rnd() * 10, pz + (rnd() - 0.5) * 40, 0, -0.01, 0, ember ? col(0xff6020, 1.8) : col(0x8a8480), 7, ember ? 0.035 : 0.07, 0.02, ember ? 3 : 2, { spr: ember ? SPR.SPARK : SPR.ASH, rot: rnd() * 6.283, spin: ember ? 0 : (rnd() - 0.5) * 2 });
    }
    // cave drips: from a ceiling cell with air below, in caves
    if (w.skyExposed && !w.skyExposed(px, py + 1.6, pz)) for (let k = n(0.6); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 18), y = Math.floor(py + 2 + rnd() * 8), z = Math.floor(pz + (rnd() - 0.5) * 18);
      if (w.get(x, y, z) <= 0 || w.get(x, y - 1, z) !== 0 || rnd() > 0.1) continue;
      this.add(x + 0.3 + rnd() * 0.4, y - 0.02, z + 0.3 + rnd() * 0.4, 0, -0.02, 0, col(0x9ab8e0), 1.4, 0.05, 0.9, 0, { spr: SPR.DROP, nofade: true });
    }
    this.life(dt, R, n, day, biome, cold);
    this.uncanny(dt, R, n, day);
    { const t = performance.now(); BU?.rec('fx.ambient', t - tq, true); tq = t; }
    if (!this.game._perfMode) this.game.creatures?.update(dt, { day, biome, cold, R, evil: this.env.evil, magic: this.env.magic });
    { const t = performance.now(); BU?.rec('fx.creatures', t - tq, true); tq = t; }
    // footsteps: a splash in shallow water only (dust underfoot read as dark squares at the screen edge)
    this.step += Math.hypot(p.vel.x, p.vel.z) * 20 * dt;
    if (p.onGround && this.step > 1.6) {
      this.step = 0;
      const inWater = BLOCKS[w.get(Math.floor(px), Math.floor(py + 0.1), Math.floor(pz))]?.liquid;
      if (inWater) P.splash?.(px, py + 0.2, pz, Math.ceil(4 * R), 0.06);
    }
    this.diving(dt, R, n);
    BU?.rec('fx.tail', performance.now() - tq, true);
  }
  // diving and surfacing (water builder): when the head goes under, a splash ring at the surface and a plume of
  // bubbles sinking with you then rising; when it comes up, a smaller splash, drops running down the lens (post.js
  // drip) and a surface sound; under water a trickle of bubbles rises from the mouth and pops at the surface.
  // These are not ambient particles (no flag 4): they live right at the eye and are not near-killed.
  diving(dt, R, n) {
    const g = this.game, P = g.particles, w = g.world, p = g.player, rnd = Math.random;
    const under = !!p.headInWater, px = p.pos.x, py = p.pos.y, pz = p.pos.z, hy = py + p.eye;
    const surfaceAbove = () => { let sy = Math.floor(hy); for (let k = 0; k < 4 && BLOCKS[w.get(Math.floor(px), sy, Math.floor(pz))]?.liquid; k++) sy++; return sy - 0.125; };   // top of the water column over the head
    const col = (hex, k = 1) => this._c.setHex(hex).multiplyScalar(k).clone();
    if (under !== this.wasUnder) {
      this.wasUnder = under;
      const surf = surfaceAbove(), speed = Math.min(1, Math.abs(p.vel.y) * 2.5);
      if (under) {
        if (this.splashes.t - this.splashes.lastAt > 0.6) P.splash?.(px, surf + 0.04, pz, Math.ceil((8 + speed * 16) * R), 0.1 + speed * 0.2);   // the feet already splashed (splashes.js): only the bubbles and the plunge
        for (let k = n(10 + speed * 20); k-- > 0;) P.bubble?.(px + (rnd() - 0.5) * 0.9, hy - rnd() * 1.4, pz + (rnd() - 0.5) * 0.9, 0.02 + rnd() * 0.04, 0.7 + rnd() * 1.3);
        g.audio?.sfx?.(WATER_SOUNDS.dive, { size: 1.5 + speed * 2 });
      } else {
        P.splash?.(px, surf + 0.04, pz, Math.ceil(6 * R), 0.1);
        if (g.post) { g.post.drip = 1; g.post.dripSeed = Math.floor(rnd() * 1000); }
        g.audio?.sfx?.(WATER_SOUNDS.surface, {});
      }
    }
    if (!under) return;
    if ((this.bubbleT -= dt) > 0) return;
    this.bubbleT = 0.2 + rnd() * 0.55;
    const f = g.camera.getWorldDirection(this._dir ||= new THREE.Vector3()), surf = surfaceAbove();
    const bx = px + f.x * 0.35, by = hy - 0.25, bz = pz + f.z * 0.35, rise = 0.02 + rnd() * 0.03;
    for (let k = n(1 + rnd() * 2); k-- > 0;) P.bubble?.(bx + (rnd() - 0.5) * 0.15, by, bz + (rnd() - 0.5) * 0.15, rise, Math.min(2.5, Math.max(0.3, (surf - by) / (rise * 20 + 0.3))));   // life: pops at the surface
    if (rnd() < 0.25) g.audio?.sfx?.(WATER_SOUNDS.bubble, { vol: 0.15 });
  }
  // magic motes at magic blocks (shrines, essence, enchanting); evil embers rising from cursed ground
  life(dt, R, n, day, biome, cold) {
    const g = this.game, w = g.world, p = g.player, rnd = Math.random, px = p.pos.x, py = p.pos.y, pz = p.pos.z;
    const col = (hex, k = 1) => mute(this._c.setHex(hex), k).clone();   // magic and evil light: muted, dim
    if ((this.env.t -= dt) <= 0) {
      this.env.t = 1.5; let magic = 0, evil = w.dim === 1 ? 0.7 : 0, pol = 0;
      try { const c = g.gen?.col?.(Math.floor(px), Math.floor(pz)); if (c && w.dim === 0) { magic = c.magic || 0; evil = Math.max(evil, c.blight || 0, c.war ? 0.6 : 0); } } catch (e) { /* worldgen not ready */ }
      try { const a = auraAt(w, Math.floor(px), Math.floor(py), Math.floor(pz), 6); magic += Math.min(1, a.power * 0.08); pol = a.polarity; if (a.polarity < 0) evil = Math.max(evil, Math.min(1, -a.polarity * 0.08)); } catch (e) { /* no aura */ }
      // the one power model (src/magic/polarity.js): evil-held ruins, bone shrines, the realms; the hands, wisps and shadows below follow it
      try { const pw = SERVICES.power?.evilAt?.(g, px, py, pz, true); /* soft: a cold site or field is asked again (round 5: a cold castle here was a 1 s frame) */ if (pw) { evil = Math.max(evil, pw.evil); if (pw.field) pol = pw.field.good - pw.field.dark; } } catch (e) { /* not ready */ }
      Object.assign(this.env, { magic: Math.min(1, magic), evil: Math.min(1, evil), polarity: pol });
    }
    // motes rise from the magic blocks themselves (magicOf(id).power > 0) within 14 blocks
    // (2026-11-29: faint runes turning slowly round the block and small slow motes, dim, few: mysterious, never confetti)
    for (let k = n(1.2); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 28), y = Math.floor(py + (rnd() - 0.5) * 10), z = Math.floor(pz + (rnd() - 0.5) * 28), id = w.get(x, y, z);
      if (id <= 0) continue;
      let m = null; try { m = magicOf(id); } catch (e) { m = null; }
      if (!m || !(m.power > 0) || rnd() > 0.5) continue;
      const c = m.polarity < 0 ? 0x8a40c8 : rnd() < 0.5 ? 0x60d0e0 : 0xe0c870, rune = rnd() < 0.4;
      this.add(x + 0.5 + (rnd() - 0.5) * 0.9, y + 1.05 + rnd() * 0.3, z + 0.5 + (rnd() - 0.5) * 0.9, 0, 0.006 + rnd() * 0.005, 0, col(c, rune ? 0.85 : 0.9), rune ? 3.5 + rnd() * 2 : 2.5, rune ? 0.1 : 0.05, 0, 3,
        { spr: rune ? SPR.RUNE + ((rnd() * 8) | 0) : SPR.MOTE, frames: rune ? 0 : MOTE_FRAMES, ox: x + 0.5, oz: z + 0.5, swirl: 0.5 + rnd() * 0.5, drag: 0.4, rot: rune ? (rnd() - 0.5) * 0.4 : 0, spin: rune ? (rnd() - 0.5) * 0.3 : 0 });
    }
    this.enchanting(dt, R);
    // cursed ground: embers rising from it, 8-24 blocks away, only where evil is high
    if (this.env.evil > 0.35) for (let k = n(this.env.evil * 0.8); k-- > 0;) {
      const a = rnd() * 6.283, d = 8 + rnd() * 16, x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
      const y = w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(py) + 10) : py - 1;
      if (!(y > -1e8) || Math.abs(y - py) > 12) continue;
      if (rnd() < 0.25) this.add(x, y + 1.05, z, (rnd() - 0.5) * 0.01, 0.012, (rnd() - 0.5) * 0.01, this._c.setHex(0xb02010).multiplyScalar(1.2).clone(), 2.5, 0.035, -0.012, 3, { spr: SPR.SPARK, drag: 0.3 });   // a dim ember
      else this.add(x, y + 1.05, z, (rnd() - 0.5) * 0.006, 0.012 + rnd() * 0.008, (rnd() - 0.5) * 0.006, this._c.setRGB(0.14, 0.1, 0.18).clone(), 2 + rnd(), 0.13, -0.015, 2, { spr: SPR.GLOOM, drag: 1, grow: true, rot: rnd() * 6.283, spin: (rnd() - 0.5) * 0.6 });   // dark violet mist off the cursed ground
    }
    // pale wicks: at night or under dread, faint blue-grey soul wicks rise off graves, ossuaries, bones and soul silt
    const wickOn = (w.dim === 0 && day < 0.45) || this.env.evil > 0.3 || (g.player?.dread || 0) > 0.35;
    if (wickOn && this.graveIds?.size) for (let k = n(1.1); k-- > 0;) {
      const x = Math.floor(px + (rnd() - 0.5) * 30), y = Math.floor(py + (rnd() - 0.5) * 10), z = Math.floor(pz + (rnd() - 0.5) * 30);
      const id = w.get(x, y, z);
      if (!this.graveIds.has(id) || w.get(x, y + 1, z) !== 0) continue;
      this.add(x + 0.5 + (rnd() - 0.5) * 0.6, y + 1.08, z + 0.5 + (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.004, 0.007 + rnd() * 0.006, (rnd() - 0.5) * 0.004, col(rnd() < 0.65 ? 0x9ec8dc : 0xc0b0d8, 0.9), 3.2 + rnd() * 1.8, 0.06, -0.004, 3, { spr: SPR.MOTE, frames: MOTE_FRAMES, ox: x + 0.5, oz: z + 0.5, swirl: 0.45, drag: 0.35 });
    }
  }
  // the enchanting table (classic): while you stand within 5 blocks, glyphs lift off the bookshelves of its ring (two away,
  // one or two high) and drift in a slow arc down into the table. The table and its shelves are found every 1.5 s
  enchanting(dt, R) {
    const g = this.game, w = g.world, p = g.player, P = g.particles;
    if (!P?.glyphFlow) return;
    if ((this._enT = (this._enT || 0) - dt) <= 0) {
      this._enT = 1.5; this._en = null;
      const tid = this._tableId ??= (BLOCKS.find(d => d && d.ui === 'enchant')?.id ?? -1), sid = this._shelfId ??= (BLOCKS.find(d => d && d.name === 'bookshelf')?.id ?? -1), isSid = (id) => shelfLikeId(id) === sid;   // enchanted looks too
      if (tid > 0) {
        const bx = Math.floor(p.pos.x), by = Math.floor(p.pos.y), bz = Math.floor(p.pos.z);
        for (let dy = -2; dy <= 2 && !this._en; dy++) for (let dx = -5; dx <= 5 && !this._en; dx++) for (let dz = -5; dz <= 5; dz++) if (w.get(bx + dx, by + dy, bz + dz) === tid) {
          const t = [bx + dx, by + dy, bz + dz], shelves = [];
          for (let ox = -2; ox <= 2; ox++) for (let oz = -2; oz <= 2; oz++) if (Math.max(Math.abs(ox), Math.abs(oz)) === 2) for (let oy = 0; oy <= 1; oy++) if (isSid(w.get(t[0] + ox, t[1] + oy, t[2] + oz))) shelves.push([t[0] + ox, t[1] + oy, t[2] + oz]);
          this._en = { t, shelves }; break;
        }
      }
    }
    const E = this._en; if (!E || !E.shelves.length) return;
    if (Math.random() > dt * 6 * R) return;   // about 6 a second at full rate, spread over the ring
    const s = E.shelves[(Math.random() * E.shelves.length) | 0], t = E.t;
    const fx = s[0] + 0.5 + Math.sign(t[0] - s[0]) * 0.55 + (Math.random() - 0.5) * 0.6, fz = s[2] + 0.5 + Math.sign(t[2] - s[2]) * 0.55 + (Math.random() - 0.5) * 0.6;
    P.glyphFlow(fx, s[1] + 0.3 + Math.random() * 0.5, fz, t[0] + 0.5 + (Math.random() - 0.5) * 0.3, t[1] + 0.8, t[2] + 0.5 + (Math.random() - 0.5) * 0.3, Math.random() < 0.75 ? 0xd8d0b0 : 0x9ad0d8);
  }
  // the thrown void eye (structgen/eye.js): a visible item gliding along the flight path with a violet trail; at the end
  // it hovers a moment, then drops as an item (or shatters). Returns false when nothing can be shown (then the caller
  // falls back to its own timeline).
  flyEye(flight, itemId) {
    if (!this.on() || !this.game.scene?.add) return false;
    try { this.events.push(new EyeFlight(this.game, flight, itemId)); } catch (e) { return false; }
    return true;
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
  constructor(g, x, y, z, dx, dz) { this.g = g; this.t = 0; this.done = false; this.p = new THREE.Vector3(x, y, z); this.v = new THREE.Vector3(dx, 0, dz).multiplyScalar(2.2); this.c = new THREE.Color(0.5, 0.8, 0.95); }
  update(dt) {
    this.t += dt; this.p.addScaledVector(this.v, dt); this.p.y += Math.sin(this.t * 2.3) * dt * 0.4;
    if (Math.random() < 0.8) this.g.particles?.wisp?.(this.p.x, this.p.y, this.p.z, 0, 0.002, 0, this.c, 0.9, 0.11);
    if (this.t > 5) this.done = true;
  }
}
// the thrown eye: the item itself glides up and along the path toward the sanctum (2.6 s), spins slowly, trails violet
// motes, hovers at the end (0.6 s), then drops as a pickable item or (1 in 5) shatters in a flash
class EyeFlight {
  constructor(g, flight, itemId) {
    this.g = g; this.t = 0; this.done = false; this.f = flight; this.id = itemId; this.c = mute(new THREE.Color(0.55, 0.35, 1.0), 0.9);
    const path = flight.path, a = path[0], b = path[path.length - 1];
    this.a = new THREE.Vector3(a.x, a.y, a.z); this.b = new THREE.Vector3(b.x, Math.max(b.y, a.y + 0.5), b.z); this.p = this.a.clone();
    this.mesh = g.itemMesh ? g.itemMesh(itemId) : null;
    if (this.mesh) { this.mesh.scale.setScalar(0.3); this.mesh.position.copy(this.p); g.scene.add(this.mesh); }
    try { g.audio?.play?.('portal'); } catch (e) { /* no sound */ }
  }
  update(dt) {
    this.t += dt; const T = 2.6, H = 0.6, t = this.t;
    const g = this.g;
    if (t < T) {
      const u = t / T, e = u * u * (3 - 2 * u);                                   // eases out of the hand and into the hover
      this.p.lerpVectors(this.a, this.b, e); this.p.y += Math.sin(u * Math.PI) * 1.6;
    } else if (t < T + H) { this.p.y += Math.sin(t * 9) * 0.004; }
    else {
      if (this.mesh) { g.scene.remove(this.mesh); }
      if (Math.random() < 0.2) { g.particles?.burst?.(this.p.x, this.p.y, this.p.z, 0xc8a0ff, 18, 0.08); try { g.audio?.play?.('glass'); } catch (e) { /* no sound */ } }
      else g.entities?.dropItem?.(this.id, 1, this.p.x, this.p.y, this.p.z);
      this.done = true; return;
    }
    if (this.mesh) { this.mesh.position.copy(this.p); this.mesh.rotation.y += dt * 2.5; this.mesh.rotation.x = Math.sin(t * 3) * 0.3; }
    if (Math.random() < 0.6) { const P = g.particles; if (P?.wisp) P.wisp(this.p.x + (Math.random() - 0.5) * 0.15, this.p.y + (Math.random() - 0.5) * 0.15, this.p.z + (Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.01, 0.004, (Math.random() - 0.5) * 0.01, this.c, 0.6 + Math.random() * 0.3, 0.07); else P?.add(this.p.x, this.p.y, this.p.z, 0, 0.004, 0, this.c, 0.7, 0.045, null, -0.01, 1); }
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
