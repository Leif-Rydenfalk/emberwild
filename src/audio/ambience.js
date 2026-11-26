// Ambience: looping beds (wind, rain, flowing water, ocean, lava, cave rumble, portal/beacon hum) whose levels
// follow the place you stand in, and sparse one-shots (birdsong, owls, crickets, frogs, cicadas, rustling
// leaves, waves, cave drips and moans, fire crackle, lava pops, crystal shimmer, thunder, the deep city's
// heartbeat, the Ember Realm's roar, the Void's whistle). Sources in the world are positional.
// The world is sampled sparsely: a dozen random blocks a tick around the player, a few sky checks a second.
import { BLOCKS } from '../blocks.js';

const SEA = 120, R = Math.random;
export const CAT = { NONE: 0, FLOW: 1, STILL: 2, LAVA: 3, FIRE: 4, FURNACE: 5, PORTAL: 6, BEACON: 7, LEAVES: 8, DEEP: 9, CRYSTAL: 10, PLANT: 11 };
const NCAT = 12;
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

export class Ambience {
  constructor(A) {
    this.A = A; this.cat = null; this.catMap = new Map(); this.beds = {};
    this.env = { dim: 0, x: 0, y: 64, z: 0, exposed: true, open: 1, cave: 0, biome: 'plains', temp: 0.5, h: 64, coast: 0, river: 0, day: 1, time: 6000, rain: 0, thunder: 0, snow: false, dry: false, under: false, deep: 0, speed: 0 };
    this.src = []; for (let c = 0; c < NCAT; c++) this.src.push({ n: 0, sx: 0, sy: 0, sz: 0, w: 0, x: 0, y: 0, z: 0, pts: [] });
    this.samples = 0; this.ticks = 0; this.gust = 1; this.wave = 0;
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
    this.scan(game, 12);
    if (this.ticks % 20 === 0) this.settle(game);
    if (this.ticks % 10 === 1) { this.sense(game); this.beds_(game); }
    this.oneShots(game, dt);
  }

  // ---------- sampling ----------
  scan(game, n) {
    const p = game.player.pos, w = game.world;
    for (let k = 0; k < n; k++) {
      const dx = (R() * 2 - 1) * 18, dy = (R() * 2 - 1) * 12, dz = (R() * 2 - 1) * 18;
      const x = Math.floor(p.x + dx), y = Math.floor(p.y + 1 + dy), z = Math.floor(p.z + dz);
      this.samples++;
      const c = this.catId(w.get(x, y, z));
      if (!c) continue;
      const s = this.src[c]; s.n++; s.sx += x + 0.5; s.sy += y + 0.5; s.sz += z + 0.5;
      if (c === CAT.FIRE || c === CAT.FURNACE || c === CAT.LAVA || c === CAT.PORTAL || c === CAT.BEACON || c === CAT.CRYSTAL) {
        if (!s.pts.some(q => q[0] === x && q[1] === y && q[2] === z)) { if (s.pts.length >= 4) s.pts.shift(); s.pts.push([x, y, z, 0]); }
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
  }

  // ---------- beds ----------
  beds_(game) {
    const e = this.env, s = this.src, A = this.A;
    this.gust = clamp(this.gust + (R() - 0.5) * 0.35, 0.45, 1.6);
    const quiet = 1 - e.deep * 0.9;
    // wind: altitude, open sky, peaks and snow, storms, speed; the Void has its own low wind
    const alt = clamp((e.y - SEA - 10) / 120);
    let wind = 0, wf = 380;
    if (e.dim === 0) {
      wind = (0.02 + alt * 0.22 + (/peaks/.test(e.biome) ? 0.08 : 0) + (e.snow ? 0.04 : 0) + (e.dry ? 0.03 : 0) + e.rain * 0.04 + e.thunder * 0.06) * (0.25 + e.open * 0.75) * (1 - e.cave);
      wf = 300 + alt * 700;
    } else if (e.dim === 2) { wind = 0.16; wf = 180; }
    wind += clamp((e.speed - 0.5) * 0.25, 0, 0.25);
    this.bed('wind', wind * this.gust * quiet, { f: wf * (0.8 + this.gust * 0.3), q: 0.7 });
    // rain: muffled under a roof, a hush on snow
    const rain = e.rain * (e.snow ? 0.12 : 1) * (e.exposed ? 0.2 : e.cave ? 0.02 : 0.1);
    this.bed('rain', rain, { f: e.exposed ? 2600 : 650, q: e.exposed ? 0.35 : 0.6 });
    // flowing water (rivers, falls) at its centroid; the sea at the coast with slow swells
    this.bed('water', s[CAT.FLOW].w * 0.22, { pos: s[CAT.FLOW], f: 700 + s[CAT.FLOW].w * 500, q: 0.6 });
    this.wave += 0.5 / 7;
    const swell = 0.55 + 0.45 * Math.sin(this.wave * Math.PI * 2);
    this.bed('ocean', e.coast * 0.16 * swell * (1 - e.cave * 0.8) * (e.under ? 0.4 : 1), { f: 380 + swell * 260, q: 0.6 });
    this.bed('lava', s[CAT.LAVA].w * 0.2, { pos: s[CAT.LAVA], f: 240, q: 0.8 });
    // room tone: caves rumble softly; the Ember Realm breathes; the deep city is almost silent
    const rum = e.dim === 1 ? 0.07 + 0.04 * Math.sin(this.ticks / 90) : e.cave * 0.035 + e.deep * 0.02;
    this.bed('rumble', rum, { f: e.dim === 1 ? 90 : 120, q: 0.7 });
    // hum: the nearest portal or beacon
    const P = s[CAT.PORTAL], B = s[CAT.BEACON], hp = P.pts[0] ? P : B.pts[0] ? B : null;
    const kind = hp === P ? 'portal' : 'beacon';
    if (this.beds.hum && hp && this.beds.hum.sub !== kind) this.dropBed('hum');
    const hpos = hp ? { x: hp.pts[0][0] + 0.5, y: hp.pts[0][1] + 0.5, z: hp.pts[0][2] + 0.5 } : null;
    this.bed('hum', hp ? (kind === 'portal' ? 0.11 : 0.06) : 0, { pos: hpos, kind });
    // the sounds of every bed follow the reverb and underwater state
    A.setEnv({ cave: Math.max(e.cave, e.dim === 2 ? 0.5 : 0), under: e.under, deep: e.deep });
    for (const k in this.beds) { const b = this.beds[k]; if (b.target <= 0.002 && A.now() - b.zeroAt > 5) this.dropBed(k); }
  }
  bed(kind, level, o) {
    const A = this.A, now = A.now();
    let b = this.beds[kind];
    const pos = o.pos && (o.pos.pts ? (o.pos.w > 0.01 ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : null) : o.pos);
    let g = level;
    if (pos) g *= A.att(pos, 40);
    if (!b) { if (g <= 0.003) return; b = this.beds[kind] = this.makeBed(kind, o); if (!b) { delete this.beds[kind]; return; } }
    if (g <= 0.002 && b.target > 0.002) b.zeroAt = now;
    b.target = g;
    b.gain.gain.setTargetAtTime(g, now, kind === 'ocean' ? 1.2 : 0.8);
    if (b.filt && o.f) { b.filt.frequency.setTargetAtTime(o.f, now, 1); if (o.q) b.filt.Q.setTargetAtTime(o.q, now, 1); }
    if (b.pan && pos) A.place(b.pan, pos, 0.5);
  }
  makeBed(kind, o) {
    const A = this.A, c = A.ctx, positional = kind === 'water' || kind === 'lava' || kind === 'hum';
    const n = kind === 'hum' ? 5 : positional ? 4 : 3;
    if (!A.bedAlloc(n)) return null;
    const gain = A.mk('gain'); gain.gain.value = 0.0001;
    let filt, srcs;
    if (kind === 'hum') {
      const a = A.mk('osc'), b = A.mk('osc');
      if (o.kind === 'beacon') { a.type = 'sine'; a.frequency.value = 196; b.type = 'sine'; b.frequency.value = 294.3; }
      else { a.type = 'sawtooth'; a.frequency.value = 55; b.type = 'sine'; b.frequency.value = 82.6; }
      filt = A.mk('filter'); filt.type = 'lowpass'; filt.frequency.value = o.kind === 'beacon' ? 900 : 380; filt.Q.value = 1.5;
      a.connect(filt); b.connect(filt); srcs = [a, b];
    } else {
      const s = A.mk('src'); s.buffer = A.buf(kind === 'ocean' || kind === 'lava' || kind === 'rumble' ? 'brown' : kind === 'rain' ? 'white' : 'pink'); s.loop = true;
      s.playbackRate.value = 0.9 + R() * 0.2;
      filt = A.mk('filter'); filt.type = kind === 'ocean' || kind === 'lava' || kind === 'rumble' ? 'lowpass' : 'bandpass'; filt.frequency.value = o.f || 400; filt.Q.value = o.q || 0.7;
      s.connect(filt); srcs = [s];
    }
    filt.connect(gain);
    let pan = null;
    if (positional) { pan = A.mk('panner'); A.setupPanner(pan); gain.connect(pan); pan.connect(A.ambBus); } else gain.connect(A.ambBus);
    const t = c.currentTime;
    for (const s of srcs) s.start(t, s.buffer ? R() * 1.5 : 0);
    return { kind, n, gain, filt, pan, srcs, target: 0, zeroAt: t, sub: o.kind };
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
    const e = this.env, A = this.A, s = this.src;
    const over = e.dim === 0, surface = over && e.cave < 0.3 && !e.under, calm = e.rain < 0.3;
    const quiet = e.deep > 0.15;
    const night = e.day < 0.35, dusk = e.day < 0.7 && e.day > 0.15;
    const forest = (FOREST[e.biome] || 0) * (1 + s[CAT.LEAVES].w), grassy = (GRASSY[e.biome] || 0) + s[CAT.PLANT].w * 0.5;
    if (!quiet) {
      // birds by day, a dawn chorus at first light
      const dawn = e.time > 22800 || e.time < 1800;
      if (this.due('bird', dt, dawn ? 0.8 : 2.5, dawn ? 3 : 9) && surface && calm && e.day > 0.5 && R() < Math.min(1, forest + 0.15)) this.bird(BIRDS[e.biome] || ['warbler']);
      if (this.due('owl', dt, 14, 40) && surface && calm && night && forest > 0.3) this.owl();
      if (this.due('insect', dt, 1.2, 3.5) && surface && calm && (night || dusk) && e.temp > 0.15 && R() < grassy) this.cricket();
      if (this.due('cicada', dt, 14, 30) && surface && calm && e.day > 0.7 && e.temp > 0.65 && R() < 0.6) this.cicada();
      if (this.due('frog', dt, 2, 6) && surface && (night || dusk) && e.temp > 0.1 && (s[CAT.STILL].w > 0.12 || e.river > 0.25 || e.biome === 'swamp')) this.frog(s[CAT.STILL]);
      if (this.due('rustle', dt, 3, 8) && surface && s[CAT.LEAVES].w > 0.08 && (this.beds.wind?.target || 0) > 0.02) this.rustle(s[CAT.LEAVES]);
      if (this.due('wave', dt, 5, 10) && surface && e.coast > 0.2) this.waveCrash();
      if (this.due('lap', dt, 3, 7) && s[CAT.STILL].w > 0.15 && e.coast < 0.3 && !e.under) this.lap(s[CAT.STILL]);
      if (this.due('thunder', dt, 15, 45) && over && e.thunder > 0.5) this.thunder(this.around(80, 200), true);
      if (this.due('voidw', dt, 12, 30) && e.dim === 2) this.voidWhistle();
      if (this.due('ember', dt, 20, 60) && e.dim === 1) this.emberRoar();
    }
    // underground: drips, rumbles and moans; the deep city's heartbeat
    if (this.due('drip', dt, 2, 7) && (e.cave > 0.3 || e.dim === 1 && R() < 0.2) && !e.under) this.drip();
    if (this.due('rumble', dt, 40, 120) && e.cave > 0.5) this.rumble();
    if (this.due('moan', dt, 60, 150) && e.cave > 0.6 && !quiet) this.moan();
    if (this.due('heart', dt, 6, 14) && quiet) this.heartbeat();
    if (this.due('whisper', dt, 25, 60) && (quiet || s[CAT.PORTAL].pts.length)) this.whisper(s[CAT.PORTAL].pts[0]);
    if (this.due('bubble', dt, 1, 3) && e.under) this.bubbles();
    // point sources: fire, furnaces, lava, crystals
    for (const q of s[CAT.FIRE].pts) if (R() < dt * 1.6) this.crackle(q, 1);
    for (const q of s[CAT.FURNACE].pts) if (R() < dt * 0.7) this.crackle(q, 0.6);
    for (const q of s[CAT.LAVA].pts) if (R() < dt * 0.35) this.lavaPop(q);
    for (const q of s[CAT.CRYSTAL].pts) if (R() < dt * 0.06) this.shimmer(q);
  }

  bird(palette) {
    const A = this.A, kind = palette[(R() * palette.length) | 0], pos = this.around(8, 26, 3, 10);
    const v = A.voice(0, pos, 48, 0.32, 'amb'); if (!v) return;
    const notes = [];
    if (kind === 'warbler') { let f = range(2600, 4200); const n = 6 + (R() * 8 | 0); for (let k = 0; k < n; k++) { const f1 = f * range(1.05, 1.35); notes.push([k * 0.065, f, f1, 0.045, 0.5 + R() * 0.5]); f = clamp(f * range(0.85, 1.15), 2200, 5200); } }
    else if (kind === 'thrush') { const n = 3 + (R() * 3 | 0); let f = range(1700, 2600); for (let k = 0; k < n; k++) { notes.push([k * 0.24, f, f * range(0.9, 1.25), range(0.12, 0.2), 0.8]); f *= [1, 1.125, 1.25, 0.89, 1.5][(R() * 5) | 0]; f = clamp(f, 1500, 3600); } }
    else if (kind === 'tit') { const f = range(3600, 4100); notes.push([0, f, f * 0.98, 0.16, 0.7], [0.22, f * 0.84, f * 0.83, 0.2, 0.6]); if (R() < 0.5) notes.push([0.5, f, f * 0.98, 0.16, 0.6], [0.72, f * 0.84, f * 0.83, 0.2, 0.5]); }
    else if (kind === 'dove') { const f = range(480, 600); notes.push([0, f, f * 0.95, 0.35, 0.6], [0.5, f * 1.06, f, 0.5, 0.8], [1.1, f, f * 0.92, 0.3, 0.5]); }
    else if (kind === 'lark') { let f = range(3000, 4500); for (let k = 0; k < 14; k++) { notes.push([k * 0.05, f, f * range(0.8, 1.3), 0.035, 0.5 + R() * 0.4]); f = clamp(f * range(0.85, 1.18), 2500, 6000); } }
    else if (kind === 'jungle') { const f = range(900, 1600); notes.push([0, f, f * 2.2, 0.25, 0.7], [0.35, f * 2, f * 0.9, 0.3, 0.6]); }
    else if (kind === 'gull') { const f = range(1300, 1700); notes.push([0, f, f * 1.4, 0.18, 0.6], [0.25, f * 1.3, f * 0.8, 0.3, 0.5]); }
    else { const f = range(1800, 2600); notes.push([0, f, f * 1.5, 0.5, 0.6], [0.7, f * 1.5, f * 1.33, 0.7, 0.5]); }      // ethereal: slow glides
    A.seq(v, v.t, { w: 'sine', notes, vib: kind === 'ethereal' ? [6, 15] : kind === 'thrush' ? [28, 40] : null, g: kind === 'dove' ? 0.22 : 0.09 });
    A.done(v);
  }
  owl() {
    const A = this.A, v = A.voice(0, this.around(18, 40, 4, 12), 60, 0.45, 'amb'); if (!v) return;
    const f = range(360, 410);
    A.seq(v, v.t, { w: 'sine', g: 0.28, notes: [[0, f, f * 0.93, 0.38, 0.8], [0.85, f * 1.02, f * 0.96, 0.18, 0.6], [1.1, f * 1.02, f * 0.96, 0.18, 0.6], [1.36, f, f * 0.9, 0.45, 0.75]] });
    A.done(v);
  }
  cricket() {
    const A = this.A, v = A.voice(0, this.around(5, 18, -1, 1), 28, 0.2, 'amb'); if (!v) return;
    const f = range(4200, 4800), notes = [], groups = 5 + (R() * 6 | 0), gap = range(0.32, 0.5);
    for (let g = 0; g < groups; g++) for (let k = 0; k < 3; k++) notes.push([g * gap + k * 0.028, f, f * 0.99, 0.014, 0.9]);
    A.seq(v, v.t, { w: 'sine', g: 0.1, notes }); A.done(v);
  }
  cicada() { const A = this.A, v = A.voice(0, this.around(10, 24, 2, 8), 40, 0.16, 'amb'); if (!v) return; A.noise(v, v.t, { type: 'bandpass', f: range(4300, 5200), q: 6, dur: range(2.5, 4.5), att: 1, am: [range(40, 55), 0.75], g: 0.5, hold: true }); A.done(v); }
  frog(still) {
    const A = this.A, pos = still.w > 0.05 ? { x: still.x + range(-4, 4), y: still.y, z: still.z + range(-4, 4) } : this.around(6, 16, -1, 0);
    const v = A.voice(0, pos, 32, 0.3, 'amb'); if (!v) return;
    const f = range(105, 160), n = 2 + (R() * 3 | 0), notes = [];
    for (let k = 0; k < n; k++) notes.push([k * 0.16, f, f * 0.85, 0.09, 0.8]);
    A.seq(v, v.t, { w: 'sawtooth', g: 0.3, notes, form: [range(550, 800), 4] }); A.done(v);
  }
  rustle(l) { const A = this.A, v = A.voice(0, { x: l.x + range(-3, 3), y: l.y, z: l.z + range(-3, 3) }, 32, 0.18, 'amb'); if (!v) return; A.noise(v, v.t, { type: 'highpass', f: range(1600, 2400), q: 0.5, dur: range(1.2, 2.2), att: 0.6, buf: 'pink', grains: 0, g: 0.35, hold: true }); A.done(v); }
  waveCrash() {
    const A = this.A, v = A.voice(0, null, 0, 0.1 + this.env.coast * 0.12, 'amb'); if (!v) return;
    A.noise(v, v.t, { type: 'lowpass', f: 1300, to: 300, q: 0.6, dur: 2.6, att: 0.9, buf: 'pink', g: 0.7, hold: true });
    A.noise(v, v.t + 1, { type: 'highpass', f: 2500, q: 0.5, dur: 1.8, att: 0.3, g: 0.12 }); A.done(v);
  }
  lap(s) { const A = this.A, v = A.voice(0, { x: s.x + range(-2, 2), y: s.y, z: s.z + range(-2, 2) }, 24, 0.2, 'amb'); if (!v) return; A.noise(v, v.t, { type: 'lowpass', f: 650, to: 350, q: 1, dur: 0.6, att: 0.15, buf: 'pink', g: 0.5 }); A.done(v); }
  drip() {
    const A = this.A, v = A.voice(0, this.around(3, 12, 2, 6), 24, 0.22, 'amb'); if (!v) return;
    const f = range(1300, 2700);
    A.seq(v, v.t, { w: 'sine', g: 0.25, notes: [[0, f, f * 0.55, 0.06, 1]] });
    A.done(v);
  }
  rumble() { const A = this.A, v = A.voice(0, null, 0, 0.4, 'amb'); if (!v) return; A.noise(v, v.t, { type: 'lowpass', f: 110, to: 60, q: 0.8, dur: range(3, 5), att: 1.5, buf: 'brown', g: 0.8, hold: true }); A.done(v); }
  moan() {
    const A = this.A, v = A.voice(0, this.around(10, 30, -6, 2), 48, 0.16, 'amb'); if (!v) return;
    const f = range(65, 110); A.osc(v, v.t, { f, mid: [f * range(1.1, 1.3), 0.5], to: f * 0.9, dur: range(4, 6), w: 'triangle', form: [[f * 3, 2]], vib: [range(3, 6), f * 0.02], att: 1.5, g: 0.4 }); A.done(v);
  }
  heartbeat() {
    const A = this.A, v = A.voice(0, null, 0, 0.32, 'amb'); if (!v) return;
    for (const at of [0, 0.3]) { A.osc(v, v.t + at, { f: 50, to: 34, dur: 0.18, w: 'sine', g: at ? 0.6 : 0.8, env: 'perc' }); }
    A.noise(v, v.t, { type: 'lowpass', f: 140, q: 1, dur: 0.5, buf: 'brown', grains: 2, gap: 0.3, g: 0.5 }); A.done(v);
  }
  whisper(pt) {
    const A = this.A, pos = pt ? { x: pt[0] + 0.5, y: pt[1] + 1, z: pt[2] + 0.5 } : this.around(6, 14, 0, 3), v = A.voice(0, pos, 32, 0.12, 'amb'); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: range(500, 900), to: range(1200, 2200), q: 5, dur: range(1.5, 2.5), att: 0.6, buf: 'pink', am: [range(5, 9), 0.6], g: 0.8, hold: true }); A.done(v);
  }
  bubbles() { const A = this.A, v = A.voice(0, null, 0, 0.14, 'amb'); if (!v) return; const n = 2 + (R() * 3 | 0), notes = []; for (let k = 0; k < n; k++) { const f = range(350, 800); notes.push([k * range(0.06, 0.14), f, f * 1.9, 0.05, 0.8]); } A.seq(v, v.t, { w: 'sine', g: 0.25, notes }); A.done(v); }
  voidWhistle() { const A = this.A, v = A.voice(0, this.around(20, 50, -10, 10), 80, 0.12, 'amb'); if (!v) return; const f = range(600, 900); A.seq(v, v.t, { w: 'sine', g: 0.3, vib: [4, 8], notes: [[0, f, f * 1.5, 1.4, 0.8], [1.4, f * 1.5, f * 0.8, 1.8, 0.7]] }); A.done(v); }
  emberRoar() {
    const A = this.A, v = A.voice(0, this.around(40, 90, -10, 10), 140, 0.4, 'amb', { air: true }); if (!v) return;
    A.osc(v, v.t, { f: 46, mid: [52, 0.4], to: 38, dur: 4, w: 'sawtooth', form: [[200, 2], [420, 3]], am: [8, 0.3], att: 1.2, g: 0.6 });
    A.noise(v, v.t, { type: 'lowpass', f: 200, q: 0.7, dur: 4, att: 1.2, buf: 'brown', g: 0.5, hold: true }); A.done(v);
  }
  crackle(q, k) {
    const A = this.A, v = A.voice(0, { x: q[0] + 0.5, y: q[1] + 0.5, z: q[2] + 0.5 }, 16, 0.22 * k, 'amb'); if (!v) return;
    A.noise(v, v.t, { type: 'highpass', f: range(2200, 3400), q: 0.8, dur: 0.18, grains: 2 + (R() * 4 | 0), gap: range(0.02, 0.05), g: 0.6 }); A.done(v);
  }
  lavaPop(q) {
    const A = this.A, v = A.voice(0, { x: q[0] + 0.5, y: q[1] + 1, z: q[2] + 0.5 }, 20, 0.3, 'amb'); if (!v) return;
    A.osc(v, v.t, { f: range(110, 170), to: 55, dur: 0.14, w: 'sine', g: 0.5, env: 'perc' });
    A.noise(v, v.t + 0.04, { type: 'highpass', f: 4000, q: 0.6, dur: 0.25, g: 0.15 }); A.done(v);
  }
  shimmer(q) {
    const A = this.A, v = A.voice(0, { x: q[0] + 0.5, y: q[1] + 0.5, z: q[2] + 0.5 }, 14, 0.12, 'amb'); if (!v) return;
    A.ring(v, v.t, { f: 1046.5 * [1, 1.125, 1.25, 1.5, 1.667, 2][(R() * 6) | 0], ratios: [1, 2.01, 3.03], dur: 2.2, g: 0.3 }); A.done(v);
  }
  thunder(pos, distant) {
    const A = this.A, d = A.dist(pos), v = A.voice(1, pos, 400, distant ? 0.5 : 0.9, 'amb', { air: true, delay: Math.min(4, d / 110) }); if (!v) return;
    if (d < 60 && !distant) A.noise(v, v.t, { type: 'lowpass', f: 7000, to: 1500, q: 0.6, dur: 0.45, g: 0.8 });
    A.noise(v, v.t + 0.05, { type: 'lowpass', f: 320, to: 70, q: 0.7, dur: range(4, 6), buf: 'brown', grains: 4, gap: 0.9, g: 1 });
    A.done(v);
  }
}
