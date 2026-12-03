// Ambience: looping beds (wind, rain, flowing water, ocean, lava, cave rumble, portal/beacon hum) whose levels
// follow the place you stand in, and sparse one-shots (birdsong, owls, crickets, frogs, cicadas, rustling
// leaves, waves, cave drips and moans, fire crackle, lava pops, crystal shimmer, thunder, the deep city's
// heartbeat, the Ember Realm's roar, the Void's whistle). Sources in the world are positional.
// The world is sampled sparsely: a dozen random blocks a tick around the player, a few sky checks a second.
import { pooled } from './render.js';
import { BLOCKS } from '../blocks.js';
import { BUS, BED_LIFT } from '../audio.js';
import { Portals } from './portals.js';
import { Scatter } from './scatter.js';
import { WeatherScape } from './weather.js';
import { UnderwaterScape } from './underwater.js';
import { WaterScape, pressureLoop } from './waterscape.js';
import { loopBuffer } from './loopjobs.js';
import { ambientLayers, pickBeds, gustAt, baseBed } from './layers.js';
import { voiceOf, speak } from './voices.js';
import { catalogBuffer, CATALOG_FOR_BED, HEARTH } from './catalog.js';
import { renderBirdBuffer } from './aetherplant.js';

const SEA = 120, R = Math.random;
const BIRD_TO_SPECIES = {
  warbler: 'warbler', thrush: 'thrush', tit: 'robin', dove: 'dove',
  lark: 'skylark', jungle: 'nightingale', gull: 'seagull', ethereal: 'glimmerbird',
};
export const CAT = { NONE: 0, FLOW: 1, STILL: 2, LAVA: 3, FIRE: 4, FURNACE: 5, PORTAL: 6, BEACON: 7, LEAVES: 8, DEEP: 9, CRYSTAL: 10, PLANT: 11 };
const NCAT = 12;
const SYNTH_ONESHOTS = false;      // the synthesized wildlife and cave one-shots are dormant (Leif: mostly silence)
const LOOPS = { wind: 'loop_wind', rain: 'loop_rain', water: 'water_river', ocean: 'water_shore', crickets: 'loop_crickets', drips: 'loop_drips' };
export function categoryOf(d) {
  if (!d || !d.name) return CAT.NONE;
  const n = d.name;
  if (/^(water_flow|water_fall|bubble_)/.test(n)) return CAT.FLOW;
  if (n === 'water') return CAT.STILL;
  if (/^lava/.test(n) || n === 'magma_rock') return CAT.LAVA;
  if (/^(fire|pale_flame)|^campfire$/.test(n)) return CAT.FIRE;
  if (/_lit$/.test(n)) return CAT.FURNACE;
  if (/_portal$/.test(n)) return CAT.PORTAL;
  if (n === 'beacon') return CAT.BEACON;
  if (/leaves/.test(n)) return CAT.LEAVES;
  if (/^hush_|vault_seal|duskstone_bricks|polished_duskstone|dusk_tiles/.test(n)) return CAT.DEEP;
  if (/cave_crystal|crystal_cluster|void_crystal/.test(n)) return CAT.CRYSTAL;
  if (d.shape === 'cross' && d.sound === 'grass') return CAT.PLANT;
  return CAT.NONE;
}
const FOREST = { forest: 1, birch_forest: 1, dark_forest: 0.8, pine_taiga: 0.7, rainforest: 1, swamp: 0.5, meadow: 0.7, plains: 0.5, savanna: 0.5, gloamwood: 0.9, elderwood: 1, veilwood: 0.9, mushroom_isles: 0.2, snowy_tundra: 0.15, river: 0.4, beach: 0.25 };
const GRASSY = { plains: 1, meadow: 1, forest: 0.8, birch_forest: 0.8, savanna: 1, swamp: 0.9, rainforest: 0.9, dark_forest: 0.6, pine_taiga: 0.4, river: 0.6, elderwood: 0.8, gloamwood: 0.7, veilwood: 0.7 };
const BIRDS = { forest: ['thrush', 'warbler', 'tit'], birch_forest: ['tit', 'warbler', 'thrush'], dark_forest: ['thrush'], pine_taiga: ['tit', 'thrush'], rainforest: ['jungle', 'warbler', 'jungle'],
  swamp: ['warbler'], meadow: ['warbler', 'dove', 'lark'], plains: ['dove', 'lark', 'warbler'], savanna: ['dove', 'jungle'], river: ['warbler', 'dove'], beach: ['gull'],
  gloamwood: ['ethereal', 'thrush'], elderwood: ['thrush', 'ethereal'], veilwood: ['ethereal'], snowy_tundra: ['tit'], mushroom_isles: ['ethereal'] };
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const range = (a, b) => a + R() * (b - a);

// a loop's gain to an average of -20 dBFS (measured once per buffer, on every 16th sample); capped both ways
export function loudnessNorm(buf) {
  if (!buf) return 1;
  if (buf._norm) return buf._norm;
  let sum = 0, n = 0;
  for (let ch = 0; ch < Math.min(2, buf.numberOfChannels ?? 1); ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < d.length; i += 16) { sum += d[i] * d[i]; n++; } }
  const rms = Math.sqrt(sum / Math.max(1, n)), k = rms > 1e-6 ? 0.1 / rms : 1;
  return (buf._norm = Math.min(8, Math.max(0.25, k)));
}
export class Ambience {
  constructor(A) {
    this.A = A; this.cat = null; this.catMap = new Map(); this.beds = {};
    this.env = { dim: 0, x: 0, y: 64, z: 0, exposed: true, open: 1, cave: 0, biome: 'plains', temp: 0.5, h: 64, coast: 0, river: 0, day: 1, time: 6000, rain: 0, thunder: 0, snow: false, dry: false, under: false, deep: 0, speed: 0 };
    this.src = []; for (let c = 0; c < NCAT; c++) this.src.push({ n: 0, sx: 0, sy: 0, sz: 0, w: 0, x: 0, y: 0, z: 0, pts: [] });
    this.portals = new Portals(); this.scatter = new Scatter(this); this.wx = new WeatherScape(this); this.uw = new UnderwaterScape(this); this.water = new WaterScape(this); this.samples = 0; this.ticks = 0; this.gust = 1; this.wave = 0;
    this.timers = { bird: 3, owl: 20, insect: 4, cicada: 15, frog: 8, rustle: 6, wave: 5, lap: 4, drip: 4, rumble: 45, moan: 70, heart: 8, ember: 20, voidw: 12, crystal: 10, thunder: 25, bubble: 2, whisper: 30 };
  }
  catId(id) {
    if (id <= 0) return 0;
    let c = this.catMap.get(id);
    if (c === undefined) { c = categoryOf(BLOCKS[id]); this.catMap.set(id, c); }
    return c;
  }
  tick(game, dt) {
    const A = this.A, p = game.player, w = game.world;
    if (!p || !w || !A.ctx) return;
    this.ticks++;
    // per-step cost into game.tickBy ('audio.amb.<step>', sub-steps of audio.ambience: 400+ ms ambience spikes on
    // Leif's M1 had no breakdown)
    const TB = game.tickBy; let tq = TB ? performance.now() : 0;
    const BG = game.budget;   // and into the budget's report as parts (sub: already counted under 'audio'), so a report says which step spiked
    const lap = TB ? (k) => { const t = performance.now(); TB['audio.amb.' + k] = (TB['audio.amb.' + k] || 0) + t - tq; BG?.rec('audio.amb.' + k, t - tq, true); tq = t; } : () => {};
    this.scan(game, 12);
    if (this.ticks % 20 === 0) this.settle(game);
    lap('scan');
    // the beds follow the place every 10 ticks, and at once when you step under or out from a roof (Leif: rain must
    // kick in as you walk outside, not 2 s later)
    const due = this.ticks % 10 === 1; let now = due;
    if (!now && this.env.dim === 0) { try { const q = p.pos, ex = w.skyExposed ? !!w.skyExposed(q.x, q.y + 1.6, q.z) : true; now = ex !== this.env.exposed; } catch {} }
    // (round 6) the periodic pass leaves the far water's beds (2-6.5 ms a pass) to the third tick after it, so one tick
    // in ten no longer carries the whole bed pass; a step under or out from a roof still runs all of it at once
    if (now) { this.sense(game); lap('sense'); this.beds_(game, lap, due); lap('beds'); }
    else if (this.waterDue && this.ticks % 10 === 4) { this.waterDue = false; try { this.water.beds(game, this.env); } catch (err) { if (!this.waterErr) { this.waterErr = true; console.error('audio water beds', err); } } lap('beds.water'); }
    this.oneShots(game, dt); lap('oneShots');
    try { this.wx.tick(game, dt); } catch (err) { if (!this.wxErr) { this.wxErr = true; console.error('audio weather', err); } }
    lap('weather');
    try { this.uw.tick(game, dt); } catch (err) { if (!this.uwErr) { this.uwErr = true; console.error('audio underwater', err); } }
    lap('under');
    try { this.water.tick(game, dt); } catch (err) { if (!this.waterErr) { this.waterErr = true; console.error('audio water', err); } }
    lap('water');
  }

  // ---------- sampling ----------
  scan(game, n) {
    const p = game.player.pos, w = game.world; this.game_world = w;
    for (let k = 0; k < n; k++) {
      const dx = (R() * 2 - 1) * 18, dy = (R() * 2 - 1) * 12, dz = (R() * 2 - 1) * 18;
      const x = Math.floor(p.x + dx), y = Math.floor(p.y + 1 + dy), z = Math.floor(p.z + dz);
      this.samples++;
      const c = this.catId(w.get(x, y, z));
      if (!c) continue;
      const s = this.src[c]; s.n++; s.sx += x + 0.5; s.sy += y + 0.5; s.sz += z + 0.5;
      if (c === CAT.FIRE || c === CAT.FURNACE || c === CAT.LAVA || c === CAT.PORTAL || c === CAT.BEACON || c === CAT.CRYSTAL) {
        if (!s.pts.some(q => q[0] === x && q[1] === y && q[2] === z)) { if (s.pts.length >= 4) s.pts.shift(); s.pts.push([x, y, z, 0]); }
      } else if ((c === CAT.FLOW || c === CAT.STILL) && !s.pts.some(q => Math.abs(q[0] - x) + Math.abs(q[2] - z) < 5)) {   // water: points spread out along it
        if (s.pts.length >= 10) s.pts.shift(); s.pts.push([x, y, z, 0, BLOCKS[this.game_world?.get?.(x, y, z)]?.name === 'water_fall' ? 1 : 0]);
      }
    }
  }
  settle(game) {
    const w = game.world, n = Math.max(1, this.samples);
    const K = [0, 30, 3, 25, 30, 30, 20, 30, 5, 10, 25, 6];
    for (let c = 1; c < NCAT; c++) {
      const s = this.src[c], now = clamp(s.n / n * K[c]);
      s.w = s.w * 0.55 + now * 0.45;
      if (s.n) { const ix = s.sx / s.n, iy = s.sy / s.n, iz = s.sz / s.n; if (s.w > 0.02 && now > 0) { s.x = s.x * 0.5 + ix * 0.5; s.y = s.y * 0.5 + iy * 0.5; s.z = s.z * 0.5 + iz * 0.5; } else { s.x = ix; s.y = iy; s.z = iz; } }
      s.n = s.sx = s.sy = s.sz = 0;
      s.pts = s.pts.filter(q => ++q[3] < 12 && this.catId(w.get(q[0], q[1], q[2])) === c);
    }
    this.samples = 0;
  }
  sense(game) {
    const e = this.env, p = game.player, w = game.world, pos = p.pos;
    e.dim = typeof w.dim === 'number' ? w.dim : 0; e.x = pos.x; e.y = pos.y; e.z = pos.z;
    const hy = pos.y + 1.6, sky = (x, z) => { try { return w.skyExposed ? !!w.skyExposed(x, hy, z) : true; } catch { return true; } };
    e.exposed = e.dim === 1 ? false : sky(pos.x, pos.z);
    // ray-traced openings to the outside: every tick, the same tick you step through a door (portals.js)
    try {
      const P = e.dim === 0 ? this.portals.update(w, pos.x, hy, pos.z, 0.05, game.wind?.dir) : { reach: 0, open: 0, dist: 99, dx: 0, dy: 1, dz: 0, roof: 99, enclosed: true };
      e.reach = P.reach; e.portal = P; e.roof = P.roof; e.shelter = e.dim === 0 ? this.portals.shelter : 0;
    } catch { e.reach = e.exposed ? 1 : 0; }
    let o = e.exposed ? 1 : 0;
    if (this.ticks % 20 === 1) { for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) o += sky(pos.x + dx, pos.z + dz) ? 1 : 0; e.open = e.dim === 1 ? 0 : o / 5; }
    if (e.dim === 0 && game.gen?.column && this.ticks % 40 === 1) {
      try {
        const c = game.gen.column(Math.floor(pos.x), Math.floor(pos.z));
        e.biome = c.biome || 'plains'; e.temp = c.climate?.temp ?? 0.5; e.h = c.h ?? SEA;
        let oc = 0, rv = 0;
        for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4, r = k & 1 ? 44 : 22, q = game.gen.column(Math.floor(pos.x + Math.cos(a) * r), Math.floor(pos.z + Math.sin(a) * r));
          if (q.ocean) oc++; if (q.river || q.lake) rv++;
        }
        e.coast = c.ocean ? 1 : oc / 8; e.river = (c.river || c.lake ? 0.5 : 0) + rv / 16;
      } catch { /* the generator may not be ready */ }
    }
    if (e.dim !== 0) { e.biome = e.dim === 1 ? 'ember' : 'void'; e.coast = 0; e.river = 0; }
    if (e.dim === 1 && this.ticks % 40 === 1) { try { e.embBiome = game.gen?.column?.(Math.floor(pos.x), Math.floor(pos.z))?.biome || null; } catch { e.embBiome = null; } }
    const depth = (e.h ?? SEA) - pos.y;
    e.cave = e.dim === 0 ? (!e.exposed && e.open < 0.4 ? clamp((depth - 3) / 10) : 0) : e.dim === 1 ? 0.35 : 0;
    e.day = game.daylight ?? 1; e.time = game.time ?? 6000;
    const wx = game.weather || {};
    e.dry = /desert|badlands|savanna/.test(e.biome);
    e.snow = e.temp < -0.45 || /^snowy/.test(e.biome);
    e.rain = e.dim === 0 && !e.dry ? (wx.rain || 0) : 0; e.thunder = e.dim === 0 ? (wx.thunder || 0) : 0;
    e.under = !!p.headInWater;
    const v = p.vel || { x: 0, y: 0, z: 0 }; e.speed = Math.hypot(v.x, v.y, v.z);
    e.deep = this.src[CAT.DEEP].w > 0.12 && e.cave > 0.3 ? clamp(this.src[CAT.DEEP].w * 2) : 0;
    // hunters near, darkness, a lit home
    let near = 99, n = 0;
    for (const m of game.entities?.list || []) { if (m.dead || !m.def?.hostile || !m.pos) continue; const d = Math.hypot(m.pos.x - pos.x, m.pos.y - pos.y, m.pos.z - pos.z); if (d < 20) { n++; if (d < near) near = d; } }
    e.danger = n > 0 && near < 16; e.nearest = near;
    let bl = 15, sl = 15;
    try { if (w.blockLightAt) { bl = w.blockLightAt(Math.floor(pos.x), Math.floor(hy), Math.floor(pos.z)); sl = w.skyLightAt(Math.floor(pos.x), Math.floor(hy), Math.floor(pos.z)); } } catch {}
    const held = p.held?.(), hl = held && BLOCKS[held.id]?.light || 0;
    e.dark = bl >= 0 && Math.max(bl, hl, sl * e.day) <= 3;
    e.home = e.dim === 0 && !e.exposed && e.cave < 0.3 && bl >= 9;
    // alone in the wild: no town within 60 blocks of its edge and nobody about (layers.js wild shots; Leif 2026-11-30:
    // "when alone and not in a town they should make more sound")
    e.wild = e.dim === 0 && (this.A.town?.nearD ?? Infinity) > 60 && !(this.A.folk?.n > 0);
  }

  // ---------- beds ----------
  // beds are recorded CC0 loops (assets/sfx/amb, assets/sfx/biome) at very low levels, chosen from the place
  // (layers.js) plus the base weather and water beds; the strongest few play, the rest fade out
  beds_(game, lap = () => {}, deferWater = false) {     // lap: sub-steps into tickBy (audio.amb.beds.*; the bed pass was 2.3 ms on debian)
    const e = this.env, s = this.src, A = this.A;
    const quiet = 1 - e.deep * 0.95, night = e.day < 0.35, surface = e.dim === 0 && e.cave < 0.3 && !e.under;
    // the wind follows the grass: the same gusts roll over the land (grass.js), its strength the weather's
    const ws = game.grass?.u?.windStr?.value ?? game.wind?.strength ?? 0.6, wd = game.wind?.dir;
    const tsec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    // real wind: the rolling gust front, slow swells and lulls over tens of seconds, and quick flutter; weather sets the strength
    const swell = 0.5 + 0.5 * Math.sin(tsec * 0.11 + Math.sin(tsec * 0.037) * 2.1), flutter = 0.5 + 0.5 * Math.sin(tsec * 1.7 + Math.sin(tsec * 0.53) * 3);
    this.gust = (0.3 + 0.75 * gustAt(e.x, e.z, tsec, wd) * (0.35 + 0.65 * swell) + 0.12 * flutter * swell) * (0.6 + 0.9 * Math.min(1.5, ws));
    const alt = clamp((e.y - SEA - 10) / 120);
    let wind = 0;
    if (e.dim === 0) wind = (0.012 + alt * 0.06 + (/peaks/.test(e.biome) ? 0.025 : 0) + (e.snow ? 0.012 : 0) + e.thunder * 0.02) * e.reach * (1 - 0.7 * (e.shelter || 0)) * (1 - e.cave);
    else if (e.dim === 2) wind = 0.02;
    wind += (A.town?.eerie || 0) * 0.025;            // a fallen town: the wind through empty streets
    const envL = { ...e, flow: s[CAT.FLOW].w, leaves: s[CAT.LEAVES].w, plants: s[CAT.PLANT].w, site: game.underAmbience || null, wind: this.gust * quiet + (A.town?.eerie || 0), reach: e.reach, shelter: e.shelter };
    const L = ambientLayers(envL);
    // the base layer is always there, and drifts slowly so it never sounds like a loop
    this.drift = clamp((this.drift ?? 1) + (R() - 0.5) * 0.12, 0.7, 1.3);
    const base = baseBed(envL, A.acoustic || {});
    const has = (k) => L.beds.some(x => x.key === k);
    const cand = L.beds.filter(x => !/^(rain|roofrain|leafrain)$/.test(x.key)).map(x => ({ ...x, kind: x.key }));
    // rain: the wide bed, the roof drumming and the leaf patter all run while it rains anywhere near (indoors too,
    // muffled), so a step outside only opens a filter and moves gains (never a new bed, never a slow fade)
    const wet = e.rain > 0.02 && !e.snow && e.dim === 0, leafy = (s[CAT.LEAVES].w > 0.1) || /forest|taiga|jungle|wood|grove/.test(e.biome || '');
    const inside = !e.exposed, cav = e.cave;
    const rr = e.reach ?? (inside ? 0 : 1), roofK = clamp(1 - (e.roof ?? 99) / 5) * (1 - rr);   // thin roof overhead drums; rock does not
    // the recorded rain beds are the distant hiss under the procedural per-surface rain (weather.js: drops on the real
    // surfaces around you); the roof and leaf recordings only stand in until the procedural beds exist
    const proc = this.wx?.mix?.length > 0, procRoof = !!this.wx?.roof, procLeaves = !!this.wx?.mix?.some(m => m.cls === 'leaves');
    cand.push({ kind: 'rain', sample: 'loop_rain', keep: wet, level: wet ? e.rain * (0.004 + 0.066 * rr) * (1 - cav * 0.9) * (proc ? 0.7 : 1) : 0,   /* the distance: rain over the whole land, under the near patter (180147) */ f: 500 + 5500 * rr, rate: 0.9 });
    cand.push({ kind: 'roofrain', sample: 'bed_rain_roof', keep: wet, level: wet && cav < 0.3 && !procRoof && !(proc && e.exposed) ? 0.06 * e.rain * Math.max(roofK, rr * 0.25) * (proc ? 0.5 : 1) : 0, f: 2500 + 2500 * rr });
    cand.push({ kind: 'leafrain', sample: 'bed_rain_leaves', keep: wet, level: wet && leafy && !procLeaves ? 0.07 * e.rain * (0.1 + 0.9 * rr) * (proc ? 0.5 : 1) : 0, f: 1000 + 8000 * rr });
    cand.push({ ...base, kind: 'base', level: Math.max(base.level, wind * this.gust * quiet) * this.drift, f: base.f * (0.85 + this.drift * 0.15) });
    // wind coming in through the traced opening (door, window, cave mouth): it comes from there, not from everywhere
    const PT = e.portal, inWind = e.dim === 0 && !e.exposed && PT && PT.reach > 0.04 && PT.dist < 90 && !e.under && e.cave < 0.3;   // a door or window; a cave mouth gets weather.js's faint draught instead
    cand.push({ kind: 'windport', sample: 'loop_wind', level: inWind ? Math.min(0.05, wind * this.gust * quiet * 0.9) : 0, pos: inWind ? { x: e.x + PT.dx * Math.min(8, PT.dist + 1), y: e.y + 1.6 + PT.dy * 2, z: e.z + PT.dz * Math.min(8, PT.dist + 1) } : null, f: 700 + 4000 * (PT?.reach || 0) / (1 + (PT?.dist || 0) / 6), rate: 0.9 });
    // water (Leif: real, soothing water): recordings at the water itself. Up to three emitters along the river or
    // brook (the nearest water points, spread out), falls where water falls, lakes lap at their still water, the
    // shore by how near the coast is (gentle waves, then surf), all with distance low-pass (bed()).
    const fl = s[CAT.FLOW], st = s[CAT.STILL], riverHere = e.river > 0.2 && st.w > 0.03 && !e.under;
    // anchored (Leif 2026-12-01, 001553: the water was "stuck to my head"): each emitter keeps its own water cell
    // until it is 30+ blocks away or no longer water; the points are re-sampled round you every few seconds, and the
    // beds used to take the nearest one each pass, so the sound walked with you. Now walking past water pans and
    // fades it like a real source (anchors() below)
    const W = game.world, running = this.anchors('run', 3, [...fl.pts, ...(riverHere ? st.pts : [])], W).map(q => q && { q }), big = fl.w > 0.12 || riverHere;
    for (let k = 0; k < 3; k++) {
      const r = running[k];
      cand.push({ kind: 'water' + k, sample: big ? 'water_river' : 'water_brook', level: r && !e.under ? (big ? 0.045 : 0.035) * (k ? 0.7 : 1) : 0, pos: r ? { x: r.q[0] + 0.5, y: r.q[1] + 0.8, z: r.q[2] + 0.5 } : null, f: 7500, dist: true });
    }
    const falls = this.anchors('falls', 1, fl.pts.filter(q => q[4]), W)[0];
    cand.push({ kind: 'falls', sample: 'water_falls', level: falls && !e.under ? 0.05 : 0, pos: falls ? { x: falls[0] + 0.5, y: falls[1] + 0.5, z: falls[2] + 0.5 } : null, f: 7500, dist: true });
    const lakeQ = this.anchors('lake', 1, st.pts, W)[0], lake = !riverHere && e.coast < 0.3 && !e.under && lakeQ ? { q: lakeQ } : null;
    cand.push({ kind: 'lake', sample: 'water_lake', level: lake && st.w > 0.04 ? 0.03 * Math.min(1, 0.4 + st.w * 2) : 0, pos: lake ? { x: lake.q[0] + 0.5, y: lake.q[1] + 0.8, z: lake.q[2] + 0.5 } : null, f: 6000, dist: true });
    const shoreQ = lakeQ, shoreAt = shoreQ ? { q: shoreQ } : null;
    cand.push({ kind: 'ocean', sample: e.coast > 0.7 ? 'water_surf' : 'water_shore', level: e.coast * 0.05 * (1 - e.cave * 0.9) * (e.under ? 0.3 : 1) * (this.water?.src?.some(q => q.kind === 'surf') ? 0.45 : 1), pos: shoreAt && e.coast > 0.2 ? { x: shoreAt.q[0] + 0.5, y: shoreAt.q[1] + 0.8, z: shoreAt.q[2] + 0.5 } : null, f: 6500, dist: true });
    // the place's evolving synth bed (mood.js), two slots so a new take crossfades in
    const pb = A.moods?.placeBed;
    for (const sl of ['A', 'B']) cand.push({ kind: 'placebed' + sl, cat: pb && pb.slot === sl ? pb.cat : null, sample: null, level: pb && pb.slot === sl ? pb.level * quiet : 0, f: pb?.f || 5000, pick: 0 });
    cand.push({ kind: 'crickets', sample: 'loop_crickets', level: (surface || e.home) && (night || e.day < 0.55) && e.temp > 0.15 && e.rain < 0.3 && !e.danger ? (e.home ? 0.02 : 0.025 * Math.min(1, (GRASSY[e.biome] || 0.2) + s[CAT.PLANT].w)) * quiet : 0, f: e.home ? 1100 : 7000 });
    // under water: a pressure hum in the ears (a loop built here: sub beat, slow swell), under the muffled world
    cand.push({ kind: 'pressure', buf: e.under ? this.pressureHum() : null, nofilt: true, level: e.under ? 0.045 : 0 });
    cand.push({ kind: 'drips', sample: 'loop_drips', level: (e.cave > 0.4 && e.deep < 0.15 ? 0.04 * e.cave : 0), f: 5000 });
    const keep = new Set(pickBeds(cand.map(c => ({ ...c, key: c.kind })).filter(c => (c.level > 0.002 || c.kind === 'base') && !c.keep), 6).map(c => c.key));
    for (const c of cand) if (c.keep) keep.add(c.kind);
    for (const c of cand) this.bed(c.kind, keep.has(c.kind) ? c.level : 0, c);
    for (const k in this.beds) if (!k.includes(':') && !cand.some(c => c.kind === k)) this.bed(k, 0, {});   // 'rain:', 'wind:', 'horror:', 'cave:' beds have their own owners
    lap('beds.mine');
    const lv = s[CAT.LEAVES];
    try { this.wx.beds(game, e, { leaves: lv.w, leafPos: lv.w > 0.02 ? { x: lv.x, y: lv.y, z: lv.z } : null }); } catch (err) { if (!this.wxErr) { this.wxErr = true; console.error('audio weather beds', err); } }
    lap('beds.weather');
    try { this.uw.beds(game, e); } catch (err) { if (!this.uwErr) { this.uwErr = true; console.error('audio underwater beds', err); } }
    lap('beds.under');
    if (deferWater) this.waterDue = true;            // (round 6) on the tick % 10 === 4 (tick() above)
    else { this.waterDue = false; try { this.water.beds(game, e); } catch (err) { if (!this.waterErr) { this.waterErr = true; console.error('audio water beds', err); } } }   // long-range water (waterscape.js)
    lap('beds.water');
    this.layerShots = L.shots;
    // the sounds of every bed follow the reverb and underwater state
    A.setEnv({ cave: Math.max(e.cave, e.dim === 2 ? 0.5 : 0), under: e.under, deep: e.deep });
    for (const k in this.beds) { const b = this.beds[k]; if (!b.keep && b.target <= (b.lo ?? 0.002) && A.now() - b.zeroAt > 5) this.dropBed(k); }
  }
  // n anchored water cells for one family of emitters (key): a cell stays while within 30 blocks and still water; a
  // free slot takes the nearest fresh point at least 7 blocks from the others and 2.5 from your feet (a source, not
  // your own head)
  anchors(key, n, pool, w) {
    const e = this.env, S = (this.anch ||= {})[key] ||= [];
    const wet = (q) => { try { const c = this.catId(w.get(q[0], q[1], q[2])); return c === CAT.FLOW || c === CAT.STILL; } catch { return true; } };
    const dist = (q) => Math.hypot(q[0] + 0.5 - e.x, q[2] + 0.5 - e.z);
    for (let k = 0; k < n; k++) { const q = S[k]; if (q && (dist(q) > 30 || (w && !wet(q)))) S[k] = null; }
    const cand = pool.filter(q => dist(q) > 2.5).sort((a, b) => dist(a) - dist(b));
    for (let k = 0; k < n; k++) if (!S[k]) { const q = cand.find(c => S.every(a => !a || Math.abs(a[0] - c[0]) + Math.abs(a[2] - c[2]) >= 7)); if (q) S[k] = q.slice(); }
    return S.slice(0, n);
  }
  bed(kind, level, o) {
    const A = this.A, now = A.now();
    let b = this.beds[kind];
    const pos = o.pos && (o.pos.pts ? (o.pos.w > 0.01 ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : null) : o.pos);
    let g = level;
    if (pos && !o.raw) g *= A.att(pos, 40);          // raw: the caller's own distance law (waterscape.js: water carries hundreds of blocks)
    if (b && (!!b.pan !== !!pos || (o.sample && b.sample && b.sample !== o.sample && !b.synth) || (b.cat || null) !== (o.cat || null) || (o.buf && b.bufId && b.bufId !== (o.buf.id || o.buf))) && g > (o.raw ? 0.0006 : 0.003)) { this.dropBed(kind); b = null; }
    if (b && b.synth && o.sample && A.bank?.has(o.sample)) { this.dropBed(kind); b = null; }   // the recording arrived: swap the noise stand-in for it
    const lo = o.raw ? 0.0004 : 0.002;           // far water is quiet but there: its beds live down to -68 dB (bed units)
    if (!b) { if (g <= lo * 1.5 && !o.keep) return; b = this.beds[kind] = this.makeBed(kind, { ...o, pos }); if (!b) { delete this.beds[kind]; return; } }
    b.keep = !!o.keep; b.lo = lo;
    if (g <= lo && b.target > lo) b.zeroAt = now;
    b.target = g;
    if (!kind.startsWith('cave:')) g *= 1 - 0.92 * (A.silence || 0);         // human silence: the world falls away
    if (!kind.startsWith('horror:')) g *= 1 - 0.95 * (A.hush || 0);          // fear's hush (horror.js): everything but the drone in your head
    const busGain = /^(rain|leafrain|roofrain|snow|rush|base|wind|moan|high|cold|voidwind|shaft)$|^(rain|wind):/.test(kind) ? BUS.weather : BUS.amb;   // the mix (audio.js BUS)
    const tc = /^(rain|roofrain|leafrain|snow|rush)$|^rain:/.test(kind) ? 0.05 : kind === 'ocean' ? 0.6 : 0.25;   // place changes are fast parameter moves (~0.15 s for weather)
    b.gain.gain.setTargetAtTime(g * busGain * BED_LIFT * (b.norm || 1), now, tc);
    const fEff = o.f && o.dist && pos ? o.f / (1 + A.dist(pos) / 14) : o.f;            // further water is darker
    if (b.filt && fEff) b.filt.frequency.setTargetAtTime(Math.max(400, fEff), now, tc);
    if (o.rate && b.srcs?.[0]) b.srcs[0].playbackRate.setTargetAtTime(o.rate, now, 0.3);
    if (b.pan && pos) A.setPos(b.pan, pos, 0.5);
  }
  makeBed(kind, o) {
    const A = this.A, c = A.ctx, name = o.sample || LOOPS[kind];
    let buf = o.buf || (o.cat ? catalogBuffer(c, o.cat, o.pick ?? R()) : null), synth = false;   // a loop built here (weather.js, horror.js), else the synth's own loop where one is named (water: river, waves)
    if (!buf) buf = name && A.bank?.has(name) ? A.bank.pick(name) : null;
    if (!buf && CATALOG_FOR_BED[name]) { buf = catalogBuffer(c, CATALOG_FOR_BED[name], 0); synth = !!buf; }   // the procedural weather loop (Aetherplant) while the recording loads
    if (!buf && o.synth) { buf = A.buf(o.synth); synth = true; }    // the base layer never waits for a download
    if (!buf) return null;                        // not loaded yet: silence
    const positional = !!o.pos, n = (positional ? 4 : 3) - (o.nofilt ? 1 : 0);
    if (A.mixer?.ready) {     // the WASM mixer (audio/mixer.js): the same chain as one mixer voice, no nodes; the params below drive it
      const mb = A.mixer.bed(buf, { bus: 'amb', pos: positional ? o.pos : null, rate: (o.rate || 1) * (0.97 + R() * 0.06), lp: o.nofilt ? 0 : (o.f || 8000), gain: 0.0001, offset: R() * Math.max(0, (buf.duration || 2) - 0.5), loopEnd: buf.duration_ || 0 });
      if (mb) return { kind, n: 0, gain: mb.gain, filt: o.nofilt ? null : mb.filt, pan: mb.pan, srcs: [mb.src], target: 0, zeroAt: c.currentTime, sample: name, synth, cat: o.cat || null, norm: loudnessNorm(buf), bufId: o.buf ? (o.buf.id || o.buf) : null, mix: true };
    }
    if (!A.bedAlloc(n)) return null;
    const gain = A.mk('gain'); gain.gain.value = 0.0001;
    const src = A.mk('src'); src.buffer = buf; src.loop = true; src.playbackRate.value = (o.rate || 1) * (0.97 + R() * 0.06);
    if (buf.duration_) { src.loopStart = 0; src.loopEnd = buf.duration_; }     // a loop with a crossfaded tail (weather.js windLoop)
    let filt = null;
    if (o.nofilt) src.connect(gain);                                              // a loop built at its brightness (weather.js, horror.js): no filter node
    else { filt = A.mk('filter'); filt.type = 'lowpass'; filt.frequency.value = o.f || 8000; filt.Q.value = 0; src.connect(filt); filt.connect(gain); }
    const norm = loudnessNorm(buf);         // every loop at the same average level, so a level means the same for all
    let pan = null;
    if (positional) { pan = A.mk('panner'); A.setupPanner(pan); gain.connect(pan); pan.connect(A.ambBus); } else gain.connect(A.ambBus);
    const t = c.currentTime;
    src.start(t, R() * Math.max(0, (buf.duration || 2) - 0.5));
    return { kind, n, gain, filt, pan, srcs: [src], target: 0, zeroAt: t, sample: name, synth, cat: o.cat || null, norm, bufId: o.buf ? (o.buf.id || o.buf) : null };
  }
  pressureHum() {     // waterscape.js pressureLoop, built in the synth worker (audio/loopjobs.js); null for the bed pass it takes
    return this.pressureBuf || (this.pressureBuf = loopBuffer(this.A.ctx, 'water:pressure', { fn: 'pressure' }, () => pressureLoop(this.A.ctx), (b) => { b.id = 'water:pressure'; }));
  }
  dropBed(k) {
    const b = this.beds[k]; if (!b) return;
    const t = this.A.now();
    for (const s of b.srcs) { try { s.stop(t + 0.05); } catch {} }
    setTimeout?.(() => { try { b.gain.disconnect(); b.pan?.disconnect(); } catch {} }, 200);
    this.A.bedFree(b.n); delete this.beds[k];
  }
  stopAll() { for (const k in this.beds) this.dropBed(k); }

  // ---------- one-shots ----------
  around(r0, r1, dy0 = 0, dy1 = 0) {
    const e = this.env, a = R() * Math.PI * 2, r = range(r0, r1);
    return { x: e.x + Math.cos(a) * r, y: e.y + range(dy0, dy1), z: e.z + Math.sin(a) * r };
  }
  due(k, dt, a, b) { if ((this.timers[k] -= dt) > 0) return false; this.timers[k] = range(a, b); return true; }
  oneShots(game, dt) {
    const e = this.env;
    if (SYNTH_ONESHOTS) return this.synthOneShots(game, dt);
    const surface = e.dim === 0 && e.cave < 0.3 && !e.under, forest = (FOREST[e.biome] || 0) * (1 + this.src[CAT.LEAVES].w);
    if (this.due('bird', dt, 18, 45) && surface && e.rain < 0.3 && e.day > 0.5 && e.deep < 0.15 && R() < Math.min(1, forest)) this.birdSample();
    if (this.due('thunder', dt, 30, 80) && e.dim === 0 && e.thunder > 0.5) this.thunder(this.around(104, 260), true);
    try { this.scatter.tick(this.A.game || game, dt, this.gust); } catch (err) { if (!this.scatErr) { this.scatErr = true; console.error('audio scatter', err); } }
    for (const s of this.layerShots || []) if ((s.outdoor ? (e.reach ?? 1) : 1) > 0.02 && R() < s.rate * dt) this.layerShot(s);
    // flying past terrain or trees: a whoosh, brighter and higher the faster you go
    const ac = this.A.acoustic;
    if (e.speed > 0.5 && ac && ac.near < 3.5 && this.A.now() > (this.whooshAt || 0)) { this.whooshAt = this.A.now() + 0.7; this.layerShot({ sample: 'whoosh', vol: Math.min(0.22, 0.06 + e.speed * 0.06), rateMul: 0.8 + Math.min(1, e.speed * 0.25), dist: [1.5, 3], up: [-1, 1] }); }
  }
  layerShot(s) {
    const A = this.A;
    if (s.hearth) { const q = this.src[CAT.FIRE].pts[0] || this.src[CAT.FURNACE].pts[0]; if (!q) return; if (!A.playCatalog?.('amb_6', { pos: { x: q[0] + 0.5, y: q[1] + 0.5, z: q[2] + 0.5 }, vol: 0.1, prio: 0, bus: 'amb', maxD: 16 })) this.crackle(q, 0.8); return; }
    if (s.cat) { if (A.playCatalog?.(s.cat, { pos: this.around(...(s.dist || [20, 40]), 0, 6), vol: s.vol ?? 0.1, prio: 0, bus: 'amb', maxD: 80, lp: s.lp })) return; if (!s.sample) return; }
    if (s.voice) { const [d0, d1] = s.dist || [50, 90]; speak(A, voiceOf(s.voice, {}), s.kind || 'idle', { pos: this.around(d0, d1, 0, 6), vol: s.vol ?? 0.08, pitch: 0.85 + R() * 0.2 }); return; }
    if (!A.bank?.has(s.sample)) return;
    if (s.behind) {          // behind the listener, a few blocks off: a twig, then steps that stop
      const p = this.A.game?.player, yaw = p?.yaw || 0, d = range(6, 12), e = this.env;
      const pos = { x: e.x + Math.sin(yaw) * d + range(-2, 2), y: e.y + 0.2, z: e.z + Math.cos(yaw) * d + range(-2, 2) };
      const v = A.voice(0, pos, 20, s.vol ?? 0.09, 'amb'); if (!v) return;
      const [st, n, gap] = s.then || [];
      A.bank.layers(v, [[s.sample, s.rateMul || 1, 1], ...(st && A.bank.has(st) ? Array.from({ length: n }, (_, k) => [st, 0.9 + R() * 0.1, 0.55, 0.45 + k * gap]) : [])], { lp: 4000 });
      A.done(v); return;
    }
    const [d0, d1] = s.dist || (s.far ? [30, 70] : [6, 18]), [u0, u1] = s.up || [0, 4];
    const v = A.voice(0, s.at || this.around(d0, d1, u0, u1), s.far ? 160 : 60, s.vol ?? 0.12, 'amb', { air: !!s.far }); if (!v) return;
    const n = s.burst || 1;
    A.bank.layers(v, Array.from({ length: n }, (_, k) => [s.sample, (s.rateMul || 1) * (0.96 + R() * 0.08), k ? 0.7 : 1, k * (s.gap || 0.3)]), { lp: s.lp });
    A.done(v);
  }
  birdSample() {
    const A = this.A;
    const palette = BIRDS[this.env.biome] || ['robin', 'warbler', 'thrush'];
    // Blend Rust/WASM bio-acoustic parametric bird chirps with recorded CC0 birdsong
    if (!A.bank?.has('bird') || R() < 0.65) {
      const kind = palette[(R() * palette.length) | 0];
      if (kind === 'ethereal') { A.arcanaScape?.call('sprite'); return; }   // the magic woods' "bird": a far call through the arcana gate (audio/arcana.js), never a squeak
      const species = BIRD_TO_SPECIES[kind] || 'robin';
      const buf = pooled(A.ctx, { kind: 'bird', key: species }, 4, (k) => renderBirdBuffer(A.ctx, species, 101 + k * 7919));
      if (buf) {
        const v = A.voice(0, this.around(12, 32, 4, 12), 48, 0.16, 'amb');
        if (v) { A.sample(v, v.t, buf, { g: 0.85, lp: 8500 }); A.done(v); return; }
      }
    }
    if (!A.bank?.has('bird')) return;
    const v = A.voice(0, this.around(14, 34, 4, 12), 48, 0.12, 'amb'); if (!v) return;
    A.bank.layers(v, [['bird', 0.97 + R() * 0.06, 1]], { lp: 7000 }); A.done(v);
  }
  synthOneShots(game, dt) {
    const e = this.env, A = this.A, s = this.src;
    const over = e.dim === 0, surface = over && e.cave < 0.3 && !e.under, calm = e.rain < 0.3;
    const quiet = e.deep > 0.15;
    const night = e.day < 0.35, dusk = e.day < 0.7 && e.day > 0.15;
    const forest = (FOREST[e.biome] || 0) * (1 + s[CAT.LEAVES].w), grassy = (GRASSY[e.biome] || 0) + s[CAT.PLANT].w * 0.5;
    if (!quiet) {
      // birds by day, a dawn chorus at first light
      const dawn = e.time > 22800 || e.time < 1800;
      if (this.due('bird', dt, dawn ? 1.2 : 4.25, dawn ? 4.5 : 15.3) && surface && calm && e.day > 0.5 && R() < Math.min(1, forest + 0.15)) this.bird(BIRDS[e.biome] || ['warbler']);
      if (this.due('owl', dt, 23.8, 68) && surface && calm && night && forest > 0.3) this.owl();
      if (this.due('insect', dt, 2.04, 5.95) && surface && calm && (night || dusk) && e.temp > 0.15 && R() < grassy) this.cricket();
      if (this.due('cicada', dt, 23.8, 51) && surface && calm && e.day > 0.7 && e.temp > 0.65 && R() < 0.6) this.cicada();
      if (this.due('frog', dt, 3.4, 10.2) && surface && (night || dusk) && e.temp > 0.1 && (s[CAT.STILL].w > 0.12 || e.river > 0.25 || e.biome === 'swamp')) this.frog(s[CAT.STILL]);
      if (this.due('rustle', dt, 5.1, 13.6) && surface && s[CAT.LEAVES].w > 0.08 && (this.beds.wind?.target || 0) > 0.02) this.rustle(s[CAT.LEAVES]);
      if (this.due('wave', dt, 8.5, 17) && surface && e.coast > 0.2) this.waveCrash();
      if (this.due('lap', dt, 5.1, 11.9) && s[CAT.STILL].w > 0.15 && e.coast < 0.3 && !e.under) this.lap(s[CAT.STILL]);
      if (this.due('thunder', dt, 25.5, 76.5) && over && e.thunder > 0.5) this.thunder(this.around(104, 260), true);
      if (this.due('voidw', dt, 20.4, 51) && e.dim === 2) this.voidWhistle();
      if (this.due('ember', dt, 34, 102) && e.dim === 1) this.emberRoar();
    }
    // underground: drips, rumbles and moans; the deep city's heartbeat
    if (this.due('drip', dt, 3.4, 11.9) && (e.cave > 0.3 || e.dim === 1 && R() < 0.2) && !e.under) this.drip();
    if (this.due('rumble', dt, 68, 204) && e.cave > 0.5) this.rumble();
    if (this.due('moan', dt, 102, 255) && e.cave > 0.6 && !quiet) this.moan();
    if (this.due('heart', dt, 10.2, 23.8) && quiet) this.heartbeat();
    if (this.due('whisper', dt, 42.5, 102) && (quiet || s[CAT.PORTAL].pts.length)) this.whisper(s[CAT.PORTAL].pts[0]);
    if (this.due('bubble', dt, 1.7, 5.1) && e.under) this.bubbles();
    // point sources: fire, furnaces, lava, crystals
    for (const q of s[CAT.FIRE].pts) if (R() < dt * 0.9) this.crackle(q, 1);
    for (const q of s[CAT.FURNACE].pts) if (R() < dt * 0.4) this.crackle(q, 0.6);
    for (const q of s[CAT.LAVA].pts) if (R() < dt * 0.22) this.lavaPop(q);
    for (const q of s[CAT.CRYSTAL].pts) if (R() < dt * 0.06) this.shimmer(q);
  }

  bird(palette) {
    const A = this.A, kind = palette[(R() * palette.length) | 0], pos = this.around(10.4, 33.8, 3, 10);
    const v = A.voice(0, pos, 48, 0.21, 'amb'); if (!v) return;
    const species = BIRD_TO_SPECIES[kind] || kind;
    const buf = pooled(A.ctx, { kind: 'bird', key: species }, 4, (k) => renderBirdBuffer(A.ctx, species, 101 + k * 7919));
    if (buf) { A.sample(v, v.t, buf, { g: 0.9, lp: 9000 }); A.done(v); return; }
    const notes = [];
    if (kind === 'warbler') { let f = range(2600, 4200); const n = 6 + (R() * 8 | 0); for (let k = 0; k < n; k++) { const f1 = f * range(1.05, 1.35); notes.push([k * 0.065, f, f1, 0.045, 0.5 + R() * 0.5]); f = clamp(f * range(0.85, 1.15), 2200, 5200); } }
    else if (kind === 'thrush') { const n = 3 + (R() * 3 | 0); let f = range(1700, 2600); for (let k = 0; k < n; k++) { notes.push([k * 0.24, f, f * range(0.9, 1.25), range(0.12, 0.2), 0.8]); f *= [1, 1.125, 1.25, 0.89, 1.5][(R() * 5) | 0]; f = clamp(f, 1500, 3600); } }
    else if (kind === 'tit') { const f = range(3600, 4100); notes.push([0, f, f * 0.98, 0.16, 0.7], [0.22, f * 0.84, f * 0.83, 0.2, 0.6]); if (R() < 0.5) notes.push([0.5, f, f * 0.98, 0.16, 0.6], [0.72, f * 0.84, f * 0.83, 0.2, 0.5]); }
    else if (kind === 'dove') { const f = range(480, 600); notes.push([0, f, f * 0.95, 0.35, 0.6], [0.5, f * 1.06, f, 0.5, 0.8], [1.1, f, f * 0.92, 0.3, 0.5]); }
    else if (kind === 'lark') { let f = range(3000, 4500); for (let k = 0; k < 14; k++) { notes.push([k * 0.05, f, f * range(0.8, 1.3), 0.035, 0.5 + R() * 0.4]); f = clamp(f * range(0.85, 1.18), 2500, 6000); } }
    else if (kind === 'jungle') { const f = range(900, 1600); notes.push([0, f, f * 2.2, 0.25, 0.7], [0.35, f * 2, f * 0.9, 0.3, 0.6]); }
    else if (kind === 'gull') { const f = range(1300, 1700); notes.push([0, f, f * 1.4, 0.18, 0.6], [0.25, f * 1.3, f * 0.8, 0.3, 0.5]); }
    else { const f = range(360, 470); notes.push([0, f, f * 0.75, 0.7, 0.5], [1.1, f * 0.84, f * 0.6, 0.9, 0.4]); }      // ethereal: two low sinking calls (was 1.8-3.9 kHz: Leif's "mouse")
    A.seq(v, v.t, { w: 'sine', notes, vib: kind === 'ethereal' ? [6, 15] : kind === 'thrush' ? [28, 40] : null, g: kind === 'dove' ? 0.22 : 0.09 });
    A.done(v);
  }
  owl() {
    const A = this.A, v = A.voice(0, this.around(23.4, 52, 4, 12), 60, 0.29, 'amb'); if (!v) return;
    const f = range(360, 410);
    A.seq(v, v.t, { w: 'sine', g: 0.28, notes: [[0, f, f * 0.93, 0.38, 0.8], [0.85, f * 1.02, f * 0.96, 0.18, 0.6], [1.1, f * 1.02, f * 0.96, 0.18, 0.6], [1.36, f, f * 0.9, 0.45, 0.75]] });
    A.done(v);
  }
  cricket() {
    const A = this.A, v = A.voice(0, this.around(6.5, 23.4, -1, 1), 28, 0.13, 'amb'); if (!v) return;
    const f = range(4200, 4800), notes = [], groups = 5 + (R() * 6 | 0), gap = range(0.32, 0.5);
    for (let g = 0; g < groups; g++) for (let k = 0; k < 3; k++) notes.push([g * gap + k * 0.028, f, f * 0.99, 0.014, 0.9]);
    A.seq(v, v.t, { w: 'sine', g: 0.1, notes }); A.done(v);
  }
  cicada() { const A = this.A, v = A.voice(0, this.around(13, 31.2, 2, 8), 40, 0.1, 'amb'); if (!v) return; A.noise(v, v.t, { type: 'bandpass', f: range(4300, 5200), q: 6, dur: range(2.5, 4.5), att: 1, am: [range(40, 55), 0.75], g: 0.5, hold: true }); A.done(v); }
  frog(still) {
    const A = this.A, pos = still.w > 0.05 ? { x: still.x + range(-4, 4), y: still.y, z: still.z + range(-4, 4) } : this.around(7.8, 20.8, -1, 0);
    const v = A.voice(0, pos, 32, 0.2, 'amb'); if (!v) return;
    const f = range(105, 160), n = 2 + (R() * 3 | 0), notes = [];
    for (let k = 0; k < n; k++) notes.push([k * 0.16, f, f * 0.85, 0.09, 0.8]);
    A.seq(v, v.t, { w: 'sawtooth', g: 0.3, notes, form: [range(550, 800), 4] }); A.done(v);
  }
  rustle(l) { const A = this.A, v = A.voice(0, { x: l.x + range(-3, 3), y: l.y, z: l.z + range(-3, 3) }, 32, 0.12, 'amb'); if (!v) return; A.noise(v, v.t, { type: 'highpass', f: range(1600, 2400), q: 0.5, dur: range(1.2, 2.2), att: 0.6, buf: 'pink', grains: 0, g: 0.35, hold: true }); A.done(v); }
  waveCrash() {
    const A = this.A, v = A.voice(0, null, 0, 0.1 + this.env.coast * 0.12, 'amb'); if (!v) return;
    A.noise(v, v.t, { type: 'lowpass', f: 1300, to: 300, q: 0.6, dur: 2.6, att: 0.9, buf: 'pink', g: 0.7, hold: true });
    A.noise(v, v.t + 1, { type: 'highpass', f: 2500, q: 0.5, dur: 1.8, att: 0.3, g: 0.12 }); A.done(v);
  }
  lap(s) { const A = this.A, v = A.voice(0, { x: s.x + range(-2, 2), y: s.y, z: s.z + range(-2, 2) }, 24, 0.13, 'amb'); if (!v) return; A.noise(v, v.t, { type: 'lowpass', f: 650, to: 350, q: 1, dur: 0.6, att: 0.15, buf: 'pink', g: 0.5 }); A.done(v); }
  drip() {
    const A = this.A, v = A.voice(0, this.around(3.9, 15.6, 2, 6), 24, 0.14, 'amb'); if (!v) return;
    const f = range(1300, 2700);
    A.seq(v, v.t, { w: 'sine', g: 0.25, notes: [[0, f, f * 0.55, 0.06, 1]] });
    A.done(v);
  }
  rumble() { const A = this.A, v = A.voice(0, null, 0, 0.26, 'amb'); if (!v) return; A.noise(v, v.t, { type: 'lowpass', f: 110, to: 60, q: 0.8, dur: range(3, 5), att: 1.5, buf: 'brown', g: 0.8, hold: true }); A.done(v); }
  moan() {
    const A = this.A, v = A.voice(0, this.around(13, 39, -6, 2), 48, 0.1, 'amb'); if (!v) return;
    const f = range(65, 110); A.osc(v, v.t, { f, mid: [f * range(1.1, 1.3), 0.5], to: f * 0.9, dur: range(4, 6), w: 'triangle', form: [[f * 3, 2]], vib: [range(3, 6), f * 0.02], att: 1.5, g: 0.4 }); A.done(v);
  }
  heartbeat() {
    const A = this.A, v = A.voice(0, null, 0, 0.21, 'amb'); if (!v) return;
    for (const at of [0, 0.3]) { A.osc(v, v.t + at, { f: 50, to: 34, dur: 0.18, w: 'sine', g: at ? 0.6 : 0.8, env: 'perc' }); }
    A.noise(v, v.t, { type: 'lowpass', f: 140, q: 1, dur: 0.5, buf: 'brown', grains: 2, gap: 0.3, g: 0.5 }); A.done(v);
  }
  whisper(pt) {
    const A = this.A, pos = pt ? { x: pt[0] + 0.5, y: pt[1] + 1, z: pt[2] + 0.5 } : this.around(7.8, 18.2, 0, 3), v = A.voice(0, pos, 32, 0.08, 'amb'); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: range(500, 900), to: range(1200, 2200), q: 5, dur: range(1.5, 2.5), att: 0.6, buf: 'pink', am: [range(5, 9), 0.6], g: 0.8, hold: true }); A.done(v);
  }
  bubbles() { const A = this.A, v = A.voice(0, null, 0, 0.09, 'amb'); if (!v) return; const n = 2 + (R() * 3 | 0), notes = []; for (let k = 0; k < n; k++) { const f = range(350, 800); notes.push([k * range(0.06, 0.14), f, f * 1.9, 0.05, 0.8]); } A.seq(v, v.t, { w: 'sine', g: 0.25, notes }); A.done(v); }
  voidWhistle() { const A = this.A, v = A.voice(0, this.around(26, 65, -10, 10), 80, 0.08, 'amb'); if (!v) return; const f = range(600, 900); A.seq(v, v.t, { w: 'sine', g: 0.3, vib: [4, 8], notes: [[0, f, f * 1.5, 1.4, 0.8], [1.4, f * 1.5, f * 0.8, 1.8, 0.7]] }); A.done(v); }
  emberRoar() {
    const A = this.A, v = A.voice(0, this.around(52, 117, -10, 10), 140, 0.26, 'amb', { air: true }); if (!v) return;
    A.osc(v, v.t, { f: 46, mid: [52, 0.4], to: 38, dur: 4, w: 'sawtooth', form: [[200, 2], [420, 3]], am: [8, 0.3], att: 1.2, g: 0.6 });
    A.noise(v, v.t, { type: 'lowpass', f: 200, q: 0.7, dur: 4, att: 1.2, buf: 'brown', g: 0.5, hold: true }); A.done(v);
  }
  crackle(q, k) {
    const A = this.A, v = A.voice(0, { x: q[0] + 0.5, y: q[1] + 0.5, z: q[2] + 0.5 }, 16, 0.14 * k, 'amb'); if (!v) return;
    A.noise(v, v.t, { type: 'highpass', f: range(2200, 3400), q: 0.8, dur: 0.18, grains: 2 + (R() * 4 | 0), gap: range(0.02, 0.05), g: 0.6 }); A.done(v);
  }
  lavaPop(q) {
    const A = this.A, v = A.voice(0, { x: q[0] + 0.5, y: q[1] + 1, z: q[2] + 0.5 }, 20, 0.2, 'amb'); if (!v) return;
    A.osc(v, v.t, { f: range(110, 170), to: 55, dur: 0.14, w: 'sine', g: 0.5, env: 'perc' });
    A.noise(v, v.t + 0.04, { type: 'highpass', f: 4000, q: 0.6, dur: 0.25, g: 0.15 }); A.done(v);
  }
  shimmer(q) {
    const A = this.A, v = A.voice(0, { x: q[0] + 0.5, y: q[1] + 0.5, z: q[2] + 0.5 }, 14, 0.08, 'amb'); if (!v) return;
    A.ring(v, v.t, { f: 1046.5 * [1, 1.125, 1.25, 1.5, 1.667, 2][(R() * 6) | 0], ratios: [1, 2.01, 3.03], dur: 2.2, g: 0.3 }); A.done(v);
  }
  thunder(pos, distant) {
    const A = this.A, d = A.dist(pos);
    if (A.bank?.has('explosion_far')) { A.sfx('thunder', { pos, dist: d, delay: Math.min(4, d / 110) }); return; }
    const v = A.voice(1, pos, 400, distant ? 0.5 : 0.9, 'amb', { air: true, delay: Math.min(4, d / 110), loud: !distant, big: 0.9 }); if (!v) return;
    if (d < 60 && !distant) A.noise(v, v.t, { type: 'lowpass', f: 7000, to: 1500, q: 0.6, dur: 0.45, g: 0.8 });
    A.noise(v, v.t + 0.05, { type: 'lowpass', f: 320, to: 70, q: 0.7, dur: range(4, 6), buf: 'brown', grains: 4, gap: 0.9, g: 1 });
    A.done(v);
  }
}
