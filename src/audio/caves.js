// Caves by ear (Leif: "the ambience should let you find larger caves"; "caves should give off sounds").
// - Long rays (6 per half second, 48 directions in turn, up to 48 blocks) map the space around you: how far the
//   air goes in each direction, and whether water or lava lies that way. The strongest opening carries the sound
//   of what is beyond: an airy roar and drips of a cavern, flowing water, the heat of lava; it sits along that
//   direction, louder and wider as you get closer. A dead-end tunnel has none, so you can follow sound to caves.
// - Human silence: in a small closed space far from any opening the world falls away to what people hear as
//   silence (never digital silence): a warm low noise floor about -50 dBFS, the low pressure
//   of the little room, your own soft breathing (faster after effort, held while sneaking) and, in the dark, a
//   faint heartbeat (quicker with danger). As the tunnel opens out, this gives way to the cavern's space.
// - Cave mouths: from the surface, rays that pass from open air into dark air below ground mark an entrance; it
//   breathes the cave's sound outward (a hollow draught, deep drips, a cold low tone), bigger caves louder,
//   audible from 24-40 blocks.
// Pure parts (dirs, castRay, summarize, silenceOf, findMouths) are tested.
import { BLOCKS } from '../blocks.js';

export const DIRS = (() => {          // 48 directions, Fibonacci sphere, flattened a little toward the horizon
  const out = [];
  for (let i = 0; i < 48; i++) { const y = (1 - (i + 0.5) / 24) * 0.8, r = Math.sqrt(1 - y * y), a = i * 2.399963; out.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  return out;
})();
export const RAY_MAX = 48;
const isSolid = (id) => { if (id <= 0) return false; const d = BLOCKS[id]; return !!d?.solid; };
const kindOf = (id) => { const n = BLOCKS[id]?.name || ''; return /^(water|bubble_)/.test(n) ? 'water' : /^lava/.test(n) ? 'lava' : null; };
// how far the air goes along one direction, and the water or lava met on the way (first one, its distance)
export function castRay(world, x, y, z, d, max = RAY_MAX) {
  let free = max, found = null, fd = 0;
  for (let t = 1; t <= max; t += 1) {
    const id = world.get(x + d[0] * t, y + d[1] * t, z + d[2] * t);
    if (id < 0) { free = t; break; }
    const k = id > 0 ? kindOf(id) : null;
    if (k && !found) { found = k; fd = t; }
    if (isSolid(id)) { free = t; break; }
  }
  return { free, found, fd };
}
// from the rays: the room around you, the best opening (direction, length), water and lava directions
export function summarize(rays) {
  const list = rays.filter(Boolean); if (!list.length) return null;
  const frees = list.map(r => r.free).sort((a, b) => a - b), median = frees[frees.length >> 1];
  let best = null, water = null, lava = null;
  for (const r of list) {
    if (r.free >= Math.max(12, median * 2.2) && (!best || r.free > best.free)) best = r;
    if (r.found === 'water' && (!water || r.fd < water.fd)) water = r;
    if (r.found === 'lava' && (!lava || r.fd < lava.fd)) lava = r;
  }
  const mean = frees.reduce((a, b) => a + b, 0) / frees.length, maxFree = frees[frees.length - 1];
  return { median, mean, maxFree, best, water, lava, n: list.length };
}
// 0..1: how much this place is a small closed pocket with no way out heard (dead-end tunnel, a sealed room)
export function silenceOf(sum, env = {}) {
  if (!sum || env.exposed || env.under || (env.dim | 0) !== 0) return 0;
  const small = Math.max(0, Math.min(1, (8 - sum.median) / 5)), closed = sum.best ? 0 : 1, noWater = sum.water && sum.water.fd < 16 ? 0.3 : 1;
  return Math.max(0, Math.min(1, small * closed * noWater * (env.home ? 0.3 : 1)));
}
// the air you can reach: a flood through air cells from where you stand (as sound travels, round corners and
// along tunnels), amortised over ticks. It gives the volume, and the way toward the biggest far region (the
// cell 6 steps out that most far cells are reached through: the tunnel mouth the cue sits in), and the same
// for water and lava met on the way.
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export const FLOOD = { CAP: 3000, R: 40, NEAR: 6, FAR: 14 };
export class AirFlood {
  constructor() { this.done = true; this.result = null; }
  start(x, y, z) {
    this.o = [Math.floor(x), Math.floor(y), Math.floor(z)]; this.seen = new Map(); this.q = [[0, 0, 0, 0, -1]]; this.qi = 0; this.seen.set(0, 1);
    this.far = new Map(); this.farN = 0; this.farPts = []; this.water = null; this.lava = null; this.near = new Map(); this.done = false;
  }
  key(dx, dy, dz) { return (dx + 64) | ((dy + 64) << 7) | ((dz + 64) << 14); }
  step(world, budget = 600) {
    if (this.done) return true;
    const [ox, oy, oz] = this.o, q = this.q;
    while (this.qi < q.length && budget-- > 0) {
      const [dx, dy, dz, d, anc] = q[this.qi++];
      for (const [ax, ay, az] of N6) {
        const nx = dx + ax, ny = dy + ay, nz = dz + az;
        if (Math.abs(nx) > FLOOD.R || Math.abs(ny) > FLOOD.R || Math.abs(nz) > FLOOD.R) continue;
        const k = this.key(nx, ny, nz); if (this.seen.has(k)) continue; this.seen.set(k, 1);
        const id = world.get(ox + nx, oy + ny, oz + nz);
        if (id < 0) continue;
        const kind = id > 0 ? kindOf(id) : null, nd = d + 1;
        const a2 = nd === FLOOD.NEAR ? k : anc;
        if (nd === FLOOD.NEAR) this.near.set(k, [nx, ny, nz]);
        if (kind === 'water' && (!this.water || nd < this.water.d)) this.water = { d: nd, anc: a2, at: [nx, ny, nz] };
        if (kind === 'lava' && (!this.lava || nd < this.lava.d)) this.lava = { d: nd, anc: a2, at: [nx, ny, nz] };
        if (isSolid(id) || kind) continue;
        if (nd >= FLOOD.FAR && a2 >= 0) { this.far.set(a2, (this.far.get(a2) || 0) + 1); this.farN++; const c = [ox + nx + 0.5, oy + ny + 0.5, oz + nz + 0.5]; if (this.farPts.length < 12) this.farPts.push(c); else if (Math.random() < 12 / this.farN) this.farPts[(Math.random() * 12) | 0] = c; }
        if (this.seen.size < FLOOD.CAP) q.push([nx, ny, nz, nd, a2]);
      }
    }
    if (this.qi >= q.length || this.seen.size >= FLOOD.CAP) { this.done = true; this.result = this.summary(); }
    return this.done;
  }
  summary() {
    let best = null, bn = 0;
    for (const [k, n] of this.far) if (n > bn) { bn = n; best = k; }
    const [ox, oy, oz] = this.o, at = (k) => { const c = this.near.get(k); return c ? { x: ox + c[0] + 0.5, y: oy + c[1] + 0.5, z: oz + c[2] + 0.5 } : null; };
    const w = this.water && { pos: this.water.anc >= 0 ? at(this.water.anc) : { x: ox + this.water.at[0] + 0.5, y: oy + this.water.at[1] + 0.5, z: oz + this.water.at[2] + 0.5 }, d: this.water.d };
    const l = this.lava && { pos: this.lava.anc >= 0 ? at(this.lava.anc) : { x: ox + this.lava.at[0] + 0.5, y: oy + this.lava.at[1] + 0.5, z: oz + this.lava.at[2] + 0.5 }, d: this.lava.d };
    return { volume: this.seen.size, open: this.seen.size >= FLOOD.CAP, far: this.farN, farPts: this.farPts.slice(), way: best != null ? { pos: at(best), far: bn } : null, water: w, lava: l };
  }
}
// 0..1 from the flood: a small pocket with no far air and no water near
export function silenceFrom(f, env = {}) {
  if (!f || env.exposed || env.under || (env.dim | 0) !== 0) return 0;
  const small = Math.max(0, Math.min(1, (400 - f.volume) / 300)), closed = f.far > 20 ? 0 : 1, noWater = f.water && f.water.d < 12 ? 0.3 : 1;
  return Math.max(0, Math.min(1, small * closed * noWater * (env.home ? 0.3 : 1)));
}
// from the surface: points where a ray leaves open air into dark air below ground (a cave mouth), with the depth
// of the dark air it went on through
export function findMouths(world, x, y, z, dirs, max = 40) {
  const out = [];
  for (const d of dirs) {
    if (d[1] > 0.15) continue;                       // look along and below the horizon
    let under = 0, at = null;
    for (let t = 2; t <= max; t++) {
      const px = x + d[0] * t, py = y + d[1] * t, pz = z + d[2] * t, id = world.get(px, py, pz);
      if (id < 0 || isSolid(id)) break;
      const dark = !world.skyExposed?.(px, py, pz);
      if (dark) { if (!at) at = { x: px, y: py, z: pz, t }; under++; } else if (at) { at = null; under = 0; }
    }
    if (at && under >= 5) out.push({ ...at, size: under });
  }
  return out.sort((a, b) => b.size - a.size || a.t - b.t);
}

// ---------------------------------------------------------------- in the game
export class CaveScape {
  constructor(A) { this.A = A; this.flood = new AirFlood(); this.air = null; this.rays = new Array(DIRS.length).fill(null); this.k = 0; this.sum = null; this.silence = 0; this.beds = {}; this.breathAt = 0; this.heartAt = 0; this.exert = 0; this.mouths = []; this.mk = 0; }
  tick(game, env) {
    const A = this.A, p = game.player, w = game.world; if (!p?.pos || !w?.get || !A.ctx) return;
    const x = p.pos.x, y = p.pos.y + (p.eye || 1.6), z = p.pos.z;
    // the acoustics worker (audio/acousticsbridge.js) traces all 48 rays, the air flood and the mouths for this cell
    const sc = A.ax?.ready ? A.ax.scene : null;
    if (A.ax?.ready) {
      if (sc && A.probeT % 10 === 3) {
        this.rays = sc.rays; this.sum = summarize(this.rays);
        this.mouths = env.exposed && (w.dim | 0) === 0 ? sc.mouths.concat(this.mouths.filter(m => Math.hypot(m.x - x, m.z - z) < 48)).slice(0, 3) : [];
      }
      if (sc?.flood) this.air = sc.flood;
    }
    // amortised: 6 rays every 10 ticks, all 48 in 4 s
    else if (A.probeT % 10 === 3) {
      for (let k = 0; k < 6; k++) { const i = this.k++ % DIRS.length; try { this.rays[i] = castRay(w, x, y, z, DIRS[i]); } catch { this.rays[i] = null; } }
      this.sum = summarize(this.rays);
      if (env.exposed && (w.dim | 0) === 0) { try { this.mouths = findMouths(w, x, y, z, DIRS.slice((this.mk++ % 4) * 12, (this.mk % 4) * 12 + 12)).concat(this.mouths.filter(m => Math.hypot(m.x - x, m.z - z) < 48)).slice(0, 3); } catch {} }
      else this.mouths = [];
    }
    // the air flood: a fresh one every 2 s, 600 cells a tick
    if (A.ax?.ready) { /* the worker's flood */ }
    else if (this.flood.done) { if (this.flood.result) this.air = this.flood.result; if (!this.floodAt || A.probeT - this.floodAt >= 40) { this.floodAt = A.probeT; this.flood.start(x, y, z); } }
    else { try { this.flood.step(w, 600); } catch { this.flood.done = true; } }
    // effort: sprinting, being hurt, fighting raise the breath; it settles over ~20 s
    const sp = Math.hypot(p.vel?.x || 0, p.vel?.z || 0);
    this.exert = Math.max(0, Math.min(1, this.exert * 0.997 + (p.sprint ? 0.004 : 0) + (sp > 0.12 ? 0.001 : 0) + (A.duckUntil > A.now() ? 0.003 : 0)));
    const target = this.air ? silenceFrom(this.air, env) : silenceOf(this.sum, env);
    this.silence += (target - this.silence) * 0.02;            // smooth (a few seconds)
    A.silence = this.silence;
    if (A.probeT % 10 === 6) this.beds_(game, env, x, y, z);
    this.body(game, env, p);
  }
  // the cue toward the opening, the water or lava ahead, the cave mouths outside, the noise floor of silence
  beds_(game, env, x, y, z) {
    const s = this.sum, want = {};
    const f = this.air;
    if (f && !env.exposed && (game.world.dim | 0) === 0) {
      // the way toward the biggest far air: the cavern's airy roar and drips come through the tunnel mouth
      if (f.way?.pos && f.far > 40) want.cue = { pos: f.way.pos, level: Math.min(0.08, 0.012 + Math.sqrt(f.way.far) * 0.0015), cat: 'amb_8', sample: 'loop_drips', f: 1200 + Math.min(3000, f.way.far) };
      if (f.water?.pos && f.water.d > 3) want.cuewater = { pos: f.water.pos, level: 0.05 * Math.max(0.2, 1 - f.water.d / 40), sample: 'water_river', f: 2500 };
      if (f.lava?.pos && f.lava.d > 3) want.cuelava = { pos: f.lava.pos, level: 0.05 * Math.max(0.2, 1 - f.lava.d / 40), cat: 'amb_7', sample: 'bed_lava', f: 1500 };
    } else if (s && !env.exposed && (game.world.dim | 0) === 0) {
      if (s.best) { const i = this.rays.indexOf(s.best), d = Math.min(14, s.best.free * 0.5); want.cue = { pos: { x: x + DIRS[i][0] * d, y: y + DIRS[i][1] * d, z: z + DIRS[i][2] * d }, level: Math.min(0.07, 0.012 + s.best.free * 0.0012), cat: 'amb_8', sample: 'loop_drips', f: 1400 + s.best.free * 40 }; }
      if (s.water && s.water.fd > 3) { const i = this.rays.indexOf(s.water), d = Math.min(12, s.water.fd); want.cuewater = { pos: { x: x + DIRS[i][0] * d, y: y + DIRS[i][1] * d, z: z + DIRS[i][2] * d }, level: 0.04 * (1 - s.water.fd / RAY_MAX), sample: 'water_river', f: 2500 }; }
      if (s.lava && s.lava.fd > 3) { const i = this.rays.indexOf(s.lava), d = Math.min(12, s.lava.fd); want.cuelava = { pos: { x: x + DIRS[i][0] * d, y: y + DIRS[i][1] * d, z: z + DIRS[i][2] * d }, level: 0.04 * (1 - s.lava.fd / RAY_MAX), cat: 'amb_7', sample: 'bed_lava', f: 1500 }; }
    }
    this.mouths.forEach((m, k) => { if (k < 2) want['mouth' + k] = { pos: m, level: Math.min(0.06, 0.015 + m.size * 0.0015), cat: 'amb_8', sample: 'bed_cave', f: 900, rate: 0.8, maxD: 40 }; });
    // the floor of silence: warm noise and the low pressure of the room (no tones: a high ring read as a laser)
    want.floor = { level: this.silence > 0.05 ? 0.012 * this.silence : 0, floor: true, room: s ? s.median : 4 };
    const A = this.A, amb = A.ambience;
    for (const [k, o] of Object.entries(want)) {
      if (o.floor) { this.floorBed(o); continue; }
      amb.bed('cave:' + k, o.level, { ...o, synth: 'brown' });
    }
    for (const k of Object.keys(amb.beds)) if (k.startsWith('cave:') && !want[k.slice(5)]) amb.bed(k, 0, {});
  }
  floorBed(o) {
    const A = this.A, t = A.now();
    let b = this.beds.floor;
    if (!b && o.level > 0.0005) {
      A.prune(t); if (A.total() + 5 > 63) return;
      A.bedN += 5;
      const src = A.mk('src'), lp = A.mk('filter'), g = A.mk('gain'), bp = A.mk('filter'), gp = A.mk('gain');
      src.buffer = A.buf('brown'); src.loop = true; lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0; g.gain.value = 0.0001;
      bp.type = 'bandpass'; bp.frequency.value = 160; bp.Q.value = 2.5; gp.gain.value = 0.0001;
      src.connect(lp); lp.connect(g); src.connect(bp); bp.connect(gp);
      for (const n of [g, gp]) n.connect(A.ambBus || A.comp);              // through the ambience bus: the room's reverb, the muffle
      src.start(t);
      b = this.beds.floor = { src, g, gp, bp };
    }
    if (!b) return;
    const lv = o.level;
    b.g.gain.setTargetAtTime(Math.max(0.0001, lv), t, 1.2);
    b.gp.gain.setTargetAtTime(Math.max(0.0001, lv * 2.2), t, 1.2);                       // the room's pressure
    b.bp.frequency.setTargetAtTime(Math.max(70, 320 - (o.room || 4) * 30), t, 1);          // smaller room, higher
    if (lv <= 0.0005 && (this.floorZero ||= t) && t - this.floorZero > 4) { try { b.src.stop(t + 0.1); } catch {} this.beds.floor = null; A.bedN = Math.max(0, A.bedN - 5); this.floorZero = 0; }
    else if (lv > 0.0005) this.floorZero = 0;
  }
  // your own body in the quiet: breathing (held while sneaking), and a heartbeat in the dark
  body(game, env, p) {
    const A = this.A, t = A.now(), q = this.silence;
    if (q < 0.3) return;
    const period = 4.6 - this.exert * 2.6;
    if (!p.sneak && t > this.breathAt) {
      this.breathAt = t + period * (0.92 + Math.random() * 0.16);
      const v = A.voice(2, null, 0, (0.03 + this.exert * 0.03) * q, 'player'); if (v) {
        A.noise(v, v.t, { type: 'bandpass', f: 650, to: 900, q: 1.3, dur: period * 0.32, att: period * 0.12, buf: 'pink', hold: true, g: 1 });              // in
        A.noise(v, v.t + period * 0.38, { type: 'bandpass', f: 800, to: 520, q: 1.2, dur: period * 0.42, att: period * 0.08, buf: 'pink', hold: true, g: 0.8 }); // out
        A.done(v);
      }
    }
    const dark = env.dark || env.cave > 0.5, fear = env.danger ? Math.max(0, 1 - (env.nearest || 20) / 16) : 0;
    if (dark && t > this.heartAt) {
      this.heartAt = t + (1.05 - fear * 0.45 - this.exert * 0.25);
      const v = A.voice(2, null, 0, (0.05 + fear * 0.08) * q, 'player'); if (v) {
        const kick = A.catalogBuffer?.('drum_0');              // the synth's sub kick, muffled: a heartbeat, not a beep
        if (kick) { A.sample(v, v.t, kick, { rate: 0.5, g: 1, lp: 180 }); A.sample(v, v.t + 0.26, kick, { rate: 0.48, g: 0.7, lp: 160 }); }
        else { A.noise(v, v.t, { type: 'lowpass', f: 90, q: 0, dur: 0.16, buf: 'brown', g: 1 }); A.noise(v, v.t + 0.26, { type: 'lowpass', f: 80, q: 0, dur: 0.18, buf: 'brown', g: 0.7 }); }
        A.done(v);
      }
    }
  }
}
