// WP1 weather and sky: a seeded rain/thunder clock, rain or snow by biome temperature, lightning that
// sets fire and changes mobs, snow layers, freezing water, and 8 moon phases that set slime and spawn
// odds. The clock and the rules are pure (node tests); the visuals only run when game.sky/particles exist.
import { BLOCKS, BY_NAME as B } from './blocks.js';
import { system } from './registry.js';
import { ignite } from './fire.js';
import { farTick, fogFor } from './farstorm.js';
import { noteNewIce } from './systems/newice.js';
import { FAMILY } from './terrain/biomes.js';   // v9: biome variants inherit their parent's weather

const DAY = 24000;
// mulberry32 with explicit, saveable state
function next(s) { s.a = (s.a + 0x6D2B79F5) | 0; let t = s.a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

export class WeatherClock {
  constructor(seed = 1) {
    this.s = { a: (Number(seed) | 0) ^ 0x5eed1 };
    this.rain = false; this.thunder = false; this.locked = false;
    this.rainT = this.dur('clear'); this.thunderT = this.dur('calm');
  }
  dur(kind) {
    const r = next(this.s);
    return Math.floor({ clear: 12000 + r * 168000, rain: 12000 + r * 12000, calm: 12000 + r * 168000, storm: 3600 + r * 12000 }[kind]);
  }
  get state() { return this.rain ? (this.thunder ? 'thunder' : 'rain') : 'clear'; }
  step(n = 1) {
    for (let i = 0; i < n; i++) {
      if (--this.thunderT <= 0) { this.thunder = !this.thunder; this.thunderT = this.dur(this.thunder ? 'storm' : 'calm'); }
      if (--this.rainT <= 0) { this.rain = !this.rain; this.rainT = this.dur(this.rain ? 'rain' : 'clear'); }
    }
    return this.state;
  }
  // a command or sleeping sets the weather for `ticks` (default: a fresh random span)
  set(state, ticks) {
    this.rain = state !== 'clear'; this.thunder = state === 'thunder';
    this.rainT = ticks || this.dur(this.rain ? 'rain' : 'clear');
    this.thunderT = this.thunder ? this.rainT : (ticks || this.dur('calm'));
  }
  serialize() { return { a: this.s.a, rain: this.rain, thunder: this.thunder, rainT: this.rainT, thunderT: this.thunderT }; }
  load(o) { if (!o) return; this.s.a = o.a | 0; this.rain = !!o.rain; this.thunder = !!o.thunder; this.rainT = o.rainT || 1; this.thunderT = o.thunderT || 1; }
}

// ---------- shared weather state (one per game; overworld only) ----------
export const W = { clock: null, seed: null, pending: null, day: 0, lastTime: null, vis: { rain: 0, thunder: 0, flash: 0, fog: 0 }, moonDrawn: -1 };
function clockFor(game) {
  const seed = game.seed ?? game.gen?.seed ?? 1;
  if (!W.clock || W.seed !== seed) {
    W.clock = new WeatherClock(typeof seed === 'number' ? seed : hashStr(String(seed))); W.seed = seed;
    if (W.pending) { W.clock.load(W.pending); W.pending = null; }
  }
  return W.clock;
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h | 0; }
export function weatherState(game) { return (typeof game.world?.dim === 'number' ? game.world.dim : 0) === 0 ? clockFor(game).state : 'clear'; }
export function setWeather(game, state, ticks) { clockFor(game).set(state, ticks); }

// ---------- moon ----------
export const MOON_BRIGHTNESS = [1, 0.75, 0.5, 0.25, 0, 0.25, 0.5, 0.75];
export function moonPhase(game) { return ((W.day % 8) + 8) % 8; }
export function moonBrightness(game) { return MOON_BRIGHTNESS[moonPhase(game)]; }
// slimes in marshes spawn with the moon's brightness; hostile spawn pressure rises toward the full moon
export function slimeOdds(game) { return moonBrightness(game); }
export function spawnOdds(game) { return 0.75 + 0.5 * moonBrightness(game); }

// ---------- climate at a position ----------
const DRY = new Set(['desert', 'badlands', 'savanna']);
export function climateAt(game, x, z) {
  const g = game.gen;
  if (!g) return { temp: 0.5, biome: 'plains' };
  const c = g.col ? g.col(Math.floor(x), Math.floor(z)) : null;
  if (c) return { temp: c.T, biome: (g.biomes || [])[c.biome]?.name || '', h: c.h };
  const k = g.column(Math.floor(x), Math.floor(z));
  return { temp: k.climate?.temp ?? 0.5, biome: k.biome, h: k.h };
}
// what falls at (x, y, z) right now: 'rain', 'snow' or 'none'
export function precipAt(game, x, y, z) {
  if (weatherState(game) === 'clear') return 'none';
  const c = climateAt(game, x, z);
  if (DRY.has(c.biome) || DRY.has(FAMILY[c.biome])) return 'none';
  const t = c.temp - Math.max(0, y - Math.max(c.h ?? y, 170)) / 230;
  return t < -0.45 || c.biome.startsWith('snowy') ? 'snow' : 'rain';
}
const exposed = (game, x, y, z) => (game.world.skyExposed ? game.world.skyExposed(x, y, z) : true);
export function rainingAt(game, x, y, z) {
  if (!W.clock || weatherState(game) === 'clear') return false;
  return precipAt(game, x, y, z) === 'rain' && exposed(game, x, y, z);
}

// ---------- lightning ----------
// mob changes when struck (type -> new type, or a function that changes the mob in place); packages add rows
export const CONVERT = { bloomer: (e) => { e.charged = true; } };
export function strike(game, x, y, z) {
  const w = game.world;
  W.vis.flash = 1;
  game.events?.emit?.('lightning', x, y, z);
  game.audio?.play?.('explode');
  if (game.particles?.emit) for (let k = 0; k < 40; k++) game.particles.emit({ x: x + 0.5 + (Math.random() - 0.5) * 0.4, y: y + 1 + k * 0.8, z: z + 0.5 + (Math.random() - 0.5) * 0.4, vy: 0.02, c: { r: 1.7, g: 1.8, b: 2.0 }, life: 0.25 + Math.random() * 0.15, size: 0.22, spr: 35, em: true, grav: 0, nofade: true });   // the bolt's path: bright streaks (particles.js STREAK)
  else if (game.particles?.add) for (let k = 0; k < 40; k++) game.particles.add(x + 0.5, y + 1 + k * 0.8, z + 0.5, 0, 0.02, 0, { r: 0.85, g: 0.9, b: 1 }, 0.3, 0.25);
  const diff = game.rules?.difficultyLevel ?? 2;
  if (game.rules?.doFireTick !== false && diff >= 2) {
    ignite(game, x, y + 1, z);
    for (let k = 0; k < (diff >= 3 ? 4 : 2); k++) { const dx = Math.floor(Math.random() * 3) - 1, dz = Math.floor(Math.random() * 3) - 1; ignite(game, x + dx, y + 1 + Math.floor(Math.random() * 2) - 1, z + dz); }
  }
  const near = (p) => Math.abs(p.x - x - 0.5) < 3 && Math.abs(p.z - z - 0.5) < 3 && Math.abs(p.y - y - 1) < 6;
  const pl = game.player;
  if (pl && !pl.dead && pl.mode !== 'creative' && near(pl.pos)) { pl.hurt?.(5, 'lightning'); pl.burnT = Math.max(pl.burnT || 0, 160); }
  const ents = game.entities;
  for (const e of [...(ents?.list || [])]) {
    if (e.dead || !near(e.pos)) continue;
    const c = CONVERT[e.type];
    if (typeof c === 'function') c(e, game);
    else if (typeof c === 'string' && ents.spawn) { const n = ents.spawn(c, e.pos.x, e.pos.y, e.pos.z); if (n) { e.dead = 1; e.health = 0; ents.remove?.(e); continue; } }
    ents.damage?.(e, 5, null, 0, e.def?.fireproof ? 0 : 160);
  }
}

// ---------- snow, ice ----------
const MAX_SNOW = 2;   // layers that build up from snowfall alone
function surfaceRandomTick(game, x, y, z, id) {
  const w = game.world;
  const d = BLOCKS[id];
  if (!d) return false;
  if (id === B.water && w.get(x, y + 1, z) === 0) {
    const c = climateAt(game, x, z);
    if ((c.temp < -0.45 || c.biome.startsWith('snowy')) && exposed(game, x, y + 1, z) && Math.random() < 0.1) { w.set(x, y, z, B.ice); noteNewIce(x, y, z); return true; }
    return false;
  }
  if (d.snowLayer) {
    if (d.snowLayer < MAX_SNOW && precipAt(game, x, y, z) === 'snow' && exposed(game, x, y + 1, z) && Math.random() < 0.05) { w.set(x, y, z, id + 1); return true; }
    return false;
  }
  if (W.clock?.rain && d.solid && d.opaque && w.get(x, y + 1, z) === 0 && Math.random() < 0.08 && exposed(game, x, y + 1, z) && precipAt(game, x, y + 1, z) === 'snow') {
    w.set(x, y + 1, z, B.snow_layer_1); return true;
  }
  return false;
}

// ---------- visuals (browser only; everything is guarded) ----------
function hookSky(game) {
  const sky = game.sky;
  if (!sky || sky._wp1) return;
  sky._wp1 = true;
  if (typeof sky.setWeather === 'function') return;
  const orig = sky.update.bind(sky);
  sky.update = (time, dim, cam, dr) => { const out = orig(time, dim, cam, dr); if (dim === 0) shadeSky(sky, out); return out; };
}
function towards(c, g, k) { c.r += (g - c.r) * k; c.g += (g - c.g) * k; c.b += (g - c.b) * k; }
function shadeSky(sky, out) {
  const r = W.vis.rain, t = W.vis.thunder, f = W.vis.flash, mist = W.vis.fog;
  if (r < 0.01 && f < 0.01 && mist < 0.01) return;
  if (mist > 0.01) { const pale = 0.42 * (0.15 + out.daylight); towards(out.fog, pale, mist * 0.7); towards(sky.u.horizon.value, pale, mist * 0.6); }
  const dark = r * 0.5 + t * 0.3, u = sky.u;
  out.daylight *= 1 - dark * 0.55;
  out.skyLight.multiplyScalar(1 - dark * 0.5);
  const grey = 0.32 * (1 - t * 0.5) * (0.3 + out.daylight);
  towards(u.top.value, grey, dark); towards(u.horizon.value, grey * 1.1, dark); towards(out.fog, grey * 1.1, dark);
  u.sunCol.value.multiplyScalar(1 - Math.min(1, r * 1.2)); u.stars.value *= 1 - r;
  u.cloudLit.value.multiplyScalar(1 - dark * 0.6); u.cloudShade.value.multiplyScalar(1 - dark * 0.5);
  if (f > 0.01) { const k = f * 0.8; out.skyLight.r += k; out.skyLight.g += k; out.skyLight.b += k * 1.1; towards(u.top.value, 0.9, f * 0.6); out.daylight = Math.min(1, out.daylight + f * 0.5); }
  if (sky.sunGlow) sky.sunGlow.material.opacity *= 1 - r;
}
// the moon's face for each of the 8 phases (canvas texture made with the constructor three already gave us)
function drawMoon(game) {
  const sky = game.sky, ph = moonPhase(game);
  if (!sky?.moon || W.moonDrawn === ph || typeof document === 'undefined') return;
  const Tex = sky.sunGlow?.material?.map?.constructor;
  if (!Tex) return;
  W.moonDrawn = ph;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), img = g.createImageData(32, 32), lit = MOON_BRIGHTNESS[ph], waxing = ph > 4;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const nx = (x - 15.5) / 14, ny = (y - 15.5) / 14, rr = nx * nx + ny * ny, i = (y * 32 + x) * 4;
    if (rr > 1) { img.data[i + 3] = 0; continue; }
    const edge = Math.sqrt(1 - ny * ny), term = (1 - 2 * lit) * edge;   // terminator x at this row
    const on = ph === 0 ? true : ph === 4 ? false : waxing ? nx > -term : nx < term;
    const crater = ((x * 7 + y * 13) % 11 === 0) ? 0.85 : 1;
    const v = on ? 235 * crater : 28;
    img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = on ? 255 * crater : 40; img.data[i + 3] = on ? 255 : 70;
  }
  g.putImageData(img, 0, 0);
  const t = new Tex(c); t.magFilter = t.minFilter = 1003;   // NearestFilter
  const m = sky.moon.material; m.map?.dispose?.(); m.map = t; m.color?.setRGB?.(1, 1, 1); m.needsUpdate = true;
}
const topCache = new Map();
function groundY(game, x, z, from) {
  const k = x + ',' + z; let v = topCache.get(k);
  if (v === undefined) { v = game.world.top ? game.world.top(x, z, from) : -Infinity; topCache.set(k, v); }
  return v;
}
function precipFx(game) {
  const ps = game.particles, p = game.player;
  if (!ps?.add || !p || W.vis.rain < 0.02) return;
  if (game.ticks % 40 === 0) topCache.clear();
  const kind = precipAt(game, p.pos.x, p.pos.y, p.pos.z);
  if (kind === 'none') return;
  const n = Math.round((kind === 'snow' ? 12 : 26) * W.vis.rain);
  const RAIN = { r: 0.55, g: 0.65, b: 0.9 }, SNOW = { r: 0.95, g: 0.97, b: 1 };
  for (let i = 0; i < n; i++) {
    const x = Math.floor(p.pos.x + (Math.random() - 0.5) * 26), z = Math.floor(p.pos.z + (Math.random() - 0.5) * 26);
    const y0 = p.pos.y + 8 + Math.random() * 8, gy = groundY(game, x, z, Math.floor(y0) + 40);
    if (gy >= y0 - 1) continue;   // under a roof
    const fall = Math.min(y0 - gy - 1, 24), rx = x + Math.random(), rz = z + Math.random();
    // particles.js sprites: snow a turning flake on the wind (flag 2), rain a falling streak that does not dissolve
    if (ps.emit) { if (kind === 'snow') ps.emit({ x: rx, y: y0, z: rz, vx: (Math.random() - 0.5) * 0.02, vy: -0.06, vz: (Math.random() - 0.5) * 0.02, c: SNOW, life: Math.min(2.5, fall / 3), size: 0.07, spr: 13, grav: 0.4, flags: 2, rot: Math.random() * 6.283, spin: (Math.random() - 0.5) * 1.5 });
      else ps.emit({ x: rx, y: y0, z: rz, vy: -0.9, c: RAIN, life: Math.max(0.05, fall / 19), size: 0.16, spr: 35, grav: 0.4, nofade: true }); }
    else if (kind === 'snow') ps.add(rx, y0, rz, (Math.random() - 0.5) * 0.02, -0.06, (Math.random() - 0.5) * 0.02, SNOW, Math.min(2.5, fall / 3), 0.06);
    else ps.add(rx, y0, rz, 0, -0.9, 0, RAIN, Math.max(0.05, fall / 19), 0.04);
  }
}

export const Weather = system({
  name: 'weather',
  tick(game) {
    const clock = clockFor(game);
    // days pass when the clock wraps (or sleep sets it back): the moon follows
    if (W.lastTime !== null && game.time < W.lastTime - 1000) W.day++;
    W.lastTime = game.time;
    if (game.rules?.doWeatherCycle !== false) clock.step(1);
    const dim = typeof game.world?.dim === 'number' ? game.world.dim : 0;
    const want = dim === 0 && clock.rain ? 1 : 0, wantT = dim === 0 && clock.thunder && clock.rain ? 1 : 0;
    W.vis.rain += (want - W.vis.rain) * 0.01; W.vis.thunder += (wantT - W.vis.thunder) * 0.01; W.vis.flash *= 0.85;
    W.vis.fog += ((dim === 0 ? fogFor(W.clock && typeof W.seed === 'number' ? W.seed : hashStr(String(W.seed)), W.day, game.time) : 0) - W.vis.fog) * 0.01;
    if (dim === 0) farTick(game, clock.thunder && clock.rain, clock.rain, (k) => { W.vis.flash = Math.max(W.vis.flash, k); });
    game.weather = { state: clock.state, fog: W.vis.fog, rain: W.vis.rain, thunder: W.vis.thunder, moon: moonPhase(game), set: (s, t) => clock.set(s, t) };
    if (game.sky) {
      hookSky(game); drawMoon(game);
      if (typeof game.sky.setWeather === 'function') game.sky.setWeather({ fog: W.vis.fog, rain: W.vis.rain, thunder: W.vis.thunder, flash: W.vis.flash, moon: moonPhase(game) });
    }
    precipFx(game);
    // lightning near the player during a storm
    const p = game.player;
    if (dim === 0 && clock.thunder && clock.rain && p && Math.random() < 1 / 400) {
      const x = Math.floor(p.pos.x + (Math.random() - 0.5) * 128), z = Math.floor(p.pos.z + (Math.random() - 0.5) * 128);
      const y = game.world.top ? game.world.top(x, z, Math.floor(p.pos.y) + 96) : -1;
      if (Number.isFinite(y) && y > -1e9 && precipAt(game, x, y + 1, z) === 'rain') strike(game, x, y, z);
    }
  },
  randomTick(game, x, y, z, id) {
    if ((typeof game.world?.dim === 'number' ? game.world.dim : 0) !== 0 || id <= 0) return false;
    return surfaceRandomTick(game, x, y, z, id);
  },
  save() { return { clock: W.clock?.serialize(), day: W.day }; },
  // the saved clock is applied the first time the seed is known (clockFor)
  load(o) { W.clock = null; W.lastTime = null; W.moonDrawn = -1; W.day = o?.day || 0; W.vis.rain = W.vis.thunder = W.vis.flash = W.vis.fog = 0; W.pending = o?.clock || null; },
});
