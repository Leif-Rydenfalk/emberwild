// Procedural weather sound (Leif 2026-11-28: "water and wind and rain must all be affected by the environment;
// rain must sound different on all blocks and form an ambience procedurally").
// Rain is assembled from the surfaces around the listener: every half second a few dozen columns within 12
// blocks are sampled for their exposed top face (through portals.js skyAt, so leaves overhead give leaf patter
// and a roof gives drumming on the roof's own material), classified into a surface class (stone, wood, planks,
// leaves, soil, sand, snow, glass, metal, wool, water, lava), and each class with enough area gets a positional
// patter bed at its centroid: a looping buffer assembled here from that class's drop grains (each grain a few
// ms of synthesis: a plink, a thump, a patter, a fizz) at a density set by the rain. Close drops within a few
// blocks play as single positional grains for detail. Walk from the meadow under the trees and the patter
// moves into the leaves; onto a plank porch and it drums; by the pond it plinks.
// Wind is shaped the same way: an open roar on bare land, a hiss through leaves, a whistle at a narrow opening
// (positioned at the traced portal), a moan in caves, and quiet where the shelter trace says you are covered.
// Everything plays through the ambience beds (ambience.js bed(): budgeted, lifted, filtered) and the voice
// budget; synthesis is plain JS on tiny buffers (a grain is 1-6 k samples, a loop 3-6 s, cached per class and
// level), so nothing heavy ever runs per tick and no worker round trip is needed.
import { BLOCKS } from '../blocks.js';
import { familyOf } from './materials.js';
import { skyAt } from './portals.js';
import { loopBuffer } from './loopjobs.js';

const R = Math.random, range = (a, b) => a + R() * (b - a);
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
// block family (materials.js) -> rain surface class
export const SURFACE_OF = { stone: 'stone', duskstone: 'stone', cinder: 'stone', brick: 'stone', bone: 'stone', cloudstone: 'stone', wood: 'wood', planks: 'planks', bamboo: 'planks', leaves: 'leaves', plant: 'leaves', moss: 'soil', fungal: 'soil', grass: 'soil', dirt: 'soil', mud: 'soil', soulsilt: 'soil', gravel: 'sand', sand: 'sand', snow: 'snow', ice: 'glass', glass: 'glass', crystal: 'glass', metal: 'metal', wool: 'wool', water: 'water', lava: 'lava' };
export const SURFACES = ['stone', 'wood', 'planks', 'leaves', 'soil', 'sand', 'snow', 'glass', 'metal', 'wool', 'water', 'lava'];
// per class: drops per second at full rain over the whole patch, the bed's level and lowpass, the grain's loudness
const CLASS = {
  // levels tuned 2026-11-29 (the mix test: a storm's beds stay 6 dB under a step)
  stone: { rate: 26, level: 0.032, f: 7000, g: 0.7 }, wood: { rate: 18, level: 0.045, f: 3500, g: 1 }, planks: { rate: 20, level: 0.05, f: 4500, g: 1 },
  leaves: { rate: 34, level: 0.045, f: 6000, g: 0.8 }, soil: { rate: 22, level: 0.03, f: 2500, g: 0.8 }, sand: { rate: 26, level: 0.024, f: 5000, g: 0.6 },
  snow: { rate: 14, level: 0.014, f: 1200, g: 0.5 }, glass: { rate: 22, level: 0.036, f: 9000, g: 0.7 }, metal: { rate: 18, level: 0.045, f: 8000, g: 0.9 },
  wool: { rate: 12, level: 0.014, f: 900, g: 0.5 }, water: { rate: 24, level: 0.04, f: 6500, g: 0.9 }, lava: { rate: 6, level: 0.032, f: 4000, g: 0.8 },
};
const fam = new Map();
const familyId = (id) => { let f = fam.get(id); if (f === undefined) { const d = id > 0 ? BLOCKS[id] : null; f = d ? familyOf(d) : null; fam.set(id, f); } return f; };
const airy = (id) => id <= 0 || (!BLOCKS[id]?.solid && !BLOCKS[id]?.liquid);
const isLeafId = (id) => id > 0 && /leaves/.test(BLOCKS[id]?.name || '');

// ---------------------------------------------------------------- grains: one drop on one surface (mono, a few ms)
// a seeded random so a grain pool is the same every session
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967295); }; }
export function grain(cls, sr, seed = 1) {
  const r = rng(seed * 7919 + 17), ms = { stone: 28, wood: 70, planks: 60, leaves: 42, soil: 30, sand: 38, snow: 50, glass: 140, metal: 190, wool: 32, water: 80, lava: 160 }[cls] || 40;
  const n = Math.floor(sr * ms / 1000), d = new Float32Array(n), pv = r();
  // a one-pole resonant bandpass on noise (the body) and sines (rings)
  let lp = 0, bp = 0, hp = 0;
  const f0 = { stone: 3400, wood: 260, planks: 520, leaves: 4200, soil: 900, sand: 2600, snow: 500, glass: 3100, metal: 1700, wool: 380, water: 1500, lava: 2800 }[cls] * (0.85 + pv * 0.3);
  const ring = cls === 'glass' || cls === 'metal' || cls === 'water' || cls === 'wood' || cls === 'planks';
  const dec = { stone: 180, wood: 55, planks: 70, leaves: 70, soil: 110, sand: 90, snow: 60, glass: 28, metal: 20, wool: 100, water: 45, lava: 22 }[cls];
  const k = Math.exp(-2 * Math.PI * Math.min(0.45, f0 / sr)), ph = 2 * Math.PI * f0 / sr;
  for (let i = 0; i < n; i++) {
    const t = i / sr, env = Math.exp(-t * dec) * (cls === 'leaves' || cls === 'snow' ? Math.min(1, t * 400) : 1);
    const w = r() * 2 - 1;
    lp = lp * k + w * (1 - k); bp = (bp + w * 0.5) * 0.5; hp = w - lp;
    let s = 0;
    if (cls === 'leaves' || cls === 'snow' || cls === 'wool' || cls === 'soil' || cls === 'sand') s = (cls === 'sand' ? hp : lp) * 2.2 * env;   // noise bodies
    else if (cls === 'lava') s = (hp * 0.6 + w * 0.3) * env * (0.6 + 0.4 * Math.sin(t * 90));
    else if (cls === 'stone') s = (w * 0.5 * Math.exp(-t * 900) + Math.sin(ph * i) * 0.35 * env);
    if (ring) {
      const sweep = cls === 'water' ? Math.exp(-t * 18) * 0.9 + 0.6 : 1;         // a plink sweeps down
      s += Math.sin(ph * i * sweep) * env * (cls === 'water' ? 0.7 : 0.55) + Math.sin(ph * i * (cls === 'metal' ? 1.47 : cls === 'glass' ? 2.31 : 1.98)) * env * env * 0.3;
      if (i < sr * 0.003) s += w * 0.4 * (1 - i / (sr * 0.003));                  // the strike
    }
    d[i] = s;
  }
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0) { const g = 0.9 / peak; for (let i = 0; i < n; i++) d[i] *= g; }
  // a soft tail so no grain clicks off
  const tail = Math.min(n, Math.floor(sr * 0.004)); for (let i = 0; i < tail; i++) d[n - 1 - i] *= i / tail;
  return d;
}
// a seamless patter loop for a class at a density (drops per second), from its grains at random times and pitches
export function patterLoop(ctx, cls, density, variants, sec = 3) {
  const sr = ctx.sampleRate, n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), r = rng(Math.round(density * 100) + 3);
  const count = Math.max(2, Math.round(density * sec)), G = CLASS[cls]?.g ?? 0.8;
  for (let c = 0; c < count; c++) {
    const g = variants[Math.floor(r() * variants.length)], at = Math.floor(r() * n), rate = 0.8 + r() * 0.5, amp = G * (0.35 + r() * 0.65);
    for (let i = 0, j = 0; j < g.length; i++, j += rate) { const s = g[Math.floor(j)] * amp; d[(at + i) % n] += s; }   // wraps: seamless
  }
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0.95) { const g = 0.95 / peak; for (let i = 0; i < n; i++) d[i] *= g; }
  return b;
}
// a wind loop of a kind: coloured noise with gusts and flutter baked in (6 s, seamless by a crossfaded tail)
// the wind model (Leif 2026-11-29: "the howling is perfect for a storm but inside caves it gets too much ... play wind
// howling in the right moments"): from the weather's wind strength and the place, how much of each kind there is.
//  howl   only in storms, on high exposed ground, and at a narrow opening in strong wind; never in caves
//  air    soft broadband gusty air over open land on calm days (the leaves carry most of it where there are leaves)
//  leaves the hiss through foliage
//  whistle a narrow opening in strong wind
//  draught a faint distant draught near a cave mouth, nothing deep inside (caves get drips, rumble and air tone instead)
// the rain in front of the wind (Leif 2026-12-01, 180147: "rain is overpowered by wind"): at full rain the wind beds
// (air, howl) drop by duck (the leaf hiss by 30 %), every rain patter bed and the roof rise by up
export const RAIN_FRONT = { duck: 0.5, up: 1.45 };
export function windModel({ strength = 0.6, storm = false, exposed = true, open = 1, above = 0, peaks = false, shelter = 0, leaves = 0, cave = 0, reach = 1, narrow = false, deep = 0, depth = 0 }) {
  const st = clamp(strength, 0, 1.5), gale = clamp((st - 0.55) / 0.6), inCave = cave > 0.3;
  const high = peaks || above > 25;
  let howl = 0;
  if (!inCave) {
    if (storm) howl = 0.55 + 0.45 * clamp(st);
    else if (high && exposed) howl = gale * clamp(0.5 + above / 60);
    else if (narrow) howl = gale * 0.6 * reach;
    howl *= exposed ? 1 : clamp(reach) * 0.7;
  }
  const air = inCave ? 0 : clamp(st) * (0.4 + 0.6 * clamp(open)) * (1 - shelter * 0.85) * (1 - clamp(leaves) * 0.6) * (exposed ? 1 : reach < 0.04 ? 0 : 0.3 + reach * 0.6);
  const leaf = inCave ? 0 : clamp(leaves * 2.5) * clamp(st) * (exposed ? 1 : Math.max(0.1, reach));
  const whistle = narrow && !inCave ? clamp(st) * clamp(reach) * (1 - shelter * 0.5) * (0.4 + 0.6 * gale) : 0;
  const draught = inCave && deep < 0.15 ? clamp(reach) * clamp(st) * 0.5 * clamp(1 - depth / 30) : 0;
  return { howl: clamp(howl), air: clamp(air), leaves: clamp(leaf), whistle: clamp(whistle), draught: clamp(draught), gale };
}
export function windLoop(ctx, kind, sec = 6) {
  const sr = ctx.sampleRate, n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), r = rng(kind.length * 131 + 7);
  const f0 = { open: 180, air: 900, howl: 420, leaves: 2800, whistle: 820, moan: 110 }[kind] || 300, q = { open: 0.6, air: 0.5, howl: 6, leaves: 1.2, whistle: 18, moan: 9 }[kind] || 1;
  let low = 0, band = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, w = r() * 2 - 1;
    const gust = 0.55 + 0.45 * Math.sin(t * 0.9 + Math.sin(t * 0.31) * 2.5) * (kind === 'moan' ? 1 : 0.8) + 0.08 * Math.sin(t * 7.3);
    const fc = f0 * (1 + (kind === 'whistle' ? 0.12 * Math.sin(t * 1.7) : kind === 'moan' ? 0.25 * Math.sin(t * 0.5) : kind === 'howl' ? 0.35 * Math.sin(t * 0.6 + Math.sin(t * 0.17) * 2) : 0.4 * (gust - 0.5)));
    const g = 2 * Math.sin(Math.PI * Math.min(0.11, fc / sr)), rq = 1 / q;   // Chamberlin SVF (g kept under 0.7: stable at any q and sample rate)
    low += g * band; const hi = w - low - rq * band; band = Math.max(-3, Math.min(3, band + g * hi)); low = Math.max(-3, Math.min(3, low));
    const s = kind === 'open' ? low * 1.4 + band * 0.3 : kind === 'air' ? (low * 0.5 + band * 0.9 + hi * 0.15) : kind === 'howl' ? (band * 2.0 + low * 0.5) : kind === 'leaves' ? (hi * 0.5 + band * 0.9) : band * (kind === 'whistle' ? 2.6 : 2.2);
    b2 = b2 * 0.995 + s * 0.005;
    d[i] = Math.tanh((s - (kind === 'open' ? 0 : b2 * 0.5)) * gust * 1.1);
  }
  const x = Math.floor(sr * 0.4); for (let i = 0; i < x; i++) { const a = i / x; d[i] = d[i] * a + d[n - x + i] * (1 - a); }   // tail into head
  let peak = 0; for (let i = 0; i < n - x; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0) { const g = 0.9 / peak; for (let i = 0; i < n; i++) d[i] *= g; }
  b.duration_ = (n - x) / sr; return b;
}
// the looped length of a 6 s wind loop (its crossfaded tail cut off): set on a loop that comes back from the worker
export const windTail = (sr, sec = 6) => (Math.floor(sr * sec) - Math.floor(sr * 0.4)) / sr;

// ---------------------------------------------------------------- the surfaces around the listener
// one scan: `cols` random columns within r blocks; each column's exposed top face -> { cls, x, y, z, sky, w }
export function scanSurfaces(world, lx, ly, lz, cols = 28, r = 12, out = []) {
  for (let k = 0; k < cols; k++) {
    const a = R() * 6.2832, d = 0.8 + Math.sqrt(R()) * r, x = Math.floor(lx + Math.cos(a) * d), z = Math.floor(lz + Math.sin(a) * d);
    let y = Math.floor(ly) + 7, id = 0, found = false;
    for (; y > ly - 9; y--) { id = world.get(x, y, z); if (!airy(id)) { found = true; break; } }
    if (!found) continue;
    let cls = SURFACE_OF[familyId(id)] || null; if (!cls) continue;
    // under leaves the drops land on the leaves, not on the ground; a solid roof above the face keeps the rain off it
    const sky = skyAt(world, x, y, z, 20);
    if (sky < 0.03) continue;
    let yy = y + 1;
    if (sky < 0.5 && cls !== 'leaves') { let ly2 = y + 1; for (let kk = 1; kk <= 20; kk++) { const u = world.get(x, y + kk, z); if (isLeafId(u)) { ly2 = y + kk + 1; break; } } if (ly2 > y + 1) { cls = 'leaves'; yy = ly2; } }
    const dist = Math.hypot(x + 0.5 - lx, z + 0.5 - lz);
    out.push({ cls, x: x + 0.5, y: yy, z: z + 0.5, sky, w: Math.max(0.15, sky) / (1 + dist / 8) });
  }
  return out;
}
// the classes with their share and centroid from a list of samples
export function surfaceMix(samples) {
  const m = {}; let tot = 0;
  for (const s of samples) { const o = (m[s.cls] ||= { w: 0, x: 0, y: 0, z: 0, n: 0 }); o.w += s.w; o.x += s.x * s.w; o.y += s.y * s.w; o.z += s.z * s.w; o.n++; tot += s.w; }
  const list = [];
  for (const cls in m) { const o = m[cls]; list.push({ cls, share: tot ? o.w / tot : 0, x: o.x / o.w, y: o.y / o.w, z: o.z / o.w, n: o.n }); }
  return list.sort((a, b) => b.share - a.share);
}

export class WeatherScape {
  constructor(amb) { this.amb = amb; this.gustEnv = 0.6; this.gustTarget = 0.6; this.gustT = 0; this.grains = new Map(); this.loops = new Map(); this.winds = new Map(); this.samples = []; this.mix = []; this.t = 0; this.active = false; this.drops = 0; this.lastMs = 0; this.roof = null; this.pending = 0; }
  variants(cls) { const sr = this.amb.A.ctx.sampleRate, k = cls + ':' + sr; let v = this.grains.get(k); if (!v) { v = []; for (let i = 0; i < 5; i++) v.push(grain(cls, sr, 11 + i * 37)); this.grains.set(k, v); } return v; }
  variantsSoft(cls) {
    const sr = this.amb.A.ctx.sampleRate, k = cls + ':' + sr, v = this.grains.get(k); if (v) return v;
    const p = (this.grainsPart ||= new Map()), part = p.get(k) || []; part.push(grain(cls, sr, 11 + part.length * 37));
    if (part.length < 5) { p.set(k, part); return null; }
    p.delete(k); this.grains.set(k, part); return part;
  }
  loop(cls, level) {   // level 1..4 quantised rain
    const A = this.amb.A, k = `${cls}:${level}:${A.ctx.sampleRate}`; let b = this.loops.get(k);
    if (!b) {       // built in the synth worker (audio/loopjobs.js; the same grains and seed): null for the bed pass it takes
      const density = (CLASS[cls]?.rate || 20) * level / 4;
      b = loopBuffer(A.ctx, 'rain:' + k, { fn: 'patter', cls, density }, () => patterLoop(A.ctx, cls, density, this.variants(cls)), (x) => { x.id = 'rain:' + k; });
      if (b) this.loops.set(k, b);
    }
    return b;
  }
  wind(kind) {      // built in the synth worker (audio/loopjobs.js): null for the bed pass it takes
    const A = this.amb.A, k = kind + ':' + A.ctx.sampleRate; let b = this.winds.get(k);
    if (!b) { b = loopBuffer(A.ctx, 'wind:' + k, { fn: 'wind', k: kind }, () => windLoop(A.ctx, kind), (x) => { x.id = 'wind:' + k; x.duration_ ??= windTail(A.ctx.sampleRate); }); if (b) this.winds.set(k, b); }
    return b;
  }
  // every half second: sample the surfaces; keep a sliding window so the mix moves smoothly as you walk
  scan(world, e) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const fresh = scanSurfaces(world, e.x, e.y + 1.6, e.z, 28, 12);
    this.samples = this.samples.slice(-56).concat(fresh); this.mix = surfaceMix(this.samples);
    // the roof right overhead: its own material drums above you when you are under a thin one
    let roof = null;
    if (!e.exposed && (e.roof ?? 99) < 6) { for (let k = 1; k <= 8; k++) { const id = world.get(Math.floor(e.x), Math.floor(e.y + 1.6) + k, Math.floor(e.z)); if (!airy(id)) { roof = { cls: SURFACE_OF[familyId(id)] || 'stone', y: e.y + 1.6 + k + 1 }; break; } } }
    this.roof = roof;
    this.lastMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
  }
  // the gust envelope (every bed pass, 0.5 s): a new target every 3-9 s between a lull and the full strength, eased
  gusts(strength) {
    this.gustT -= 0.5;
    if (this.gustT <= 0) { this.gustT = range(3, 9); const lull = R() < 0.3; this.gustTarget = lull ? range(0.05, 0.25) : range(0.45, 1) * (0.6 + 0.4 * clamp(strength)); }
    this.gustEnv += (this.gustTarget - this.gustEnv) * 0.3;
    return this.gustEnv;
  }
  // called from the ambience bed pass (every 10 ticks): the patter beds, the roof drum, the wind kinds
  beds(game, e, s) {
    const amb = this.amb, A = amb.A, w = game.world; if (!A.ctx || !w?.get) return;
    const rain = e.dim === 0 && !e.snow && !e.under ? (e.rain || 0) : 0, reach = e.reach ?? (e.exposed ? 1 : 0);
    this.active = rain > 0.03;
    const keep = new Set();
    // wind by environment (windModel): the howl only where it belongs, soft gusty air on calm open land, the hiss in the
    // leaves, a whistle at a narrow opening in a gale, a faint draught at a cave mouth and nothing deep inside
    const PT = e.portal, windStr = Math.min(1.5, game.grass?.u?.windStr?.value ?? game.wind?.strength ?? 0.6), gust = this.gusts(windStr), cave = e.cave || 0;
    const narrow = e.dim === 0 && !e.exposed && PT && PT.reach > 0.08 && PT.area > 0.3 && PT.area < 4 && PT.dist < 24;
    const above = Math.max(0, (e.y ?? 64) - (e.h ?? 64)), storm = e.dim === 0 && ((e.rain || 0) > 0.5 || (e.thunder || 0) > 0.2);
    const W = e.dim === 0 && !e.under ? windModel({ strength: windStr, storm, exposed: !!e.exposed, open: e.open ?? 1, above, peaks: /peak|mountain|alp/.test(e.biome || ''), shelter: e.shelter || 0, leaves: s?.leaves || 0, cave, reach, narrow, deep: e.deep || 0, depth: Math.max(0, (e.h ?? 64) - (e.y ?? 64)) }) : { howl: 0, air: 0, leaves: 0, whistle: 0, draught: 0 };
    this.windNow = W;
    const at = (d) => PT ? { x: e.x + PT.dx * Math.min(d, PT.dist + 1), y: e.y + 1.6 + PT.dy * 2, z: e.z + PT.dz * Math.min(d, PT.dist + 1) } : null;
    const put = (k, lv, o) => { amb.bed('wind:' + k, lv, lv > 0 ? o : {}); if (lv > 0) keep.add('wind:' + k); };
    // the rain takes the front: the wind beds step back as it rains (Leif 2026-12-01, 180147), the rain beds step up
    const rainDuck = 1 - RAIN_FRONT.duck * clamp(rain), rainUp = RAIN_FRONT.up;
    put('air', 0.028 * W.air * gust * rainDuck, { buf: W.air > 0 ? this.wind('air') : null, nofilt: true, rate: 0.9 + 0.2 * clamp(windStr), keep: W.air > 0 });   // kept through lulls and indoors: a step outside only moves its gain
    put('howl', 0.04 * W.howl * (0.5 + 0.5 * gust) * rainDuck, { buf: W.howl > 0 ? this.wind('howl') : null, nofilt: true, rate: 0.85 + 0.3 * clamp(windStr), pos: narrow && !e.exposed ? at(6) : null });
    put('leaves', 0.035 * W.leaves * gust * (1 - 0.3 * clamp(rain)), { buf: W.leaves > 0 ? this.wind('leaves') : null, pos: s?.leafPos || null, nofilt: true });
    put('whistle', 0.03 * W.whistle * gust, { buf: W.whistle > 0 ? this.wind('whistle') : null, pos: at(6), nofilt: true });
    put('draught', 0.014 * W.draught * (0.6 + 0.4 * gust), { buf: W.draught > 0 ? this.wind('air') : null, pos: PT?.reach > 0.05 ? at(12) : null, nofilt: true, rate: 0.7 });
    if (this.active) {
      if (amb.ticks - (this.scanAt || -99) >= 10) { this.scanAt = amb.ticks; try { this.scan(w, e); } catch {} }
      const lvl = Math.max(1, Math.min(4, Math.ceil(rain * 4)));
      // drumming on the roof overhead in its own material (a plank roof drums, stone only hisses): first, it is the closest
      if (this.roof && (e.cave || 0) < 0.3) {
        const C = CLASS[this.roof.cls] || CLASS.stone, roofK = clamp(1 - (e.roof ?? 99) / 5) * (1 - reach * 0.5);
        const level = C.level * rain * roofK * (this.roof.cls === 'stone' || this.roof.cls === 'soil' ? 0.35 : 1.1) * rainUp;
        amb.bed('rain:roof', level, { buf: this.loop(this.roof.cls, Math.min(4, lvl + 1)), pos: { x: e.x, y: this.roof.y, z: e.z }, nofilt: true, keep: false }); keep.add('rain:roof');
      }
      // the strongest three classes with any area; the level of each follows its share, the rain and the openings
      let made = 0;
      for (const m of this.mix) {
        if (made >= 3 || m.share < 0.08) break;
        const C = CLASS[m.cls]; if (!C) continue;
        const kind = 'rain:' + m.cls, pos = { x: m.x, y: m.y, z: m.z };
        const open = e.exposed ? 1 : Math.max(0.15, reach);
        const level = C.level * rain * Math.sqrt(m.share) * open * (0.5 + 0.5 * open) * (1 - (e.cave || 0) * 0.9) * rainUp;   // indoors: quieter and duller through the openings
        amb.bed(kind, level, { buf: this.loop(m.cls, lvl), pos, nofilt: true, keep: false }); keep.add(kind); made++;
      }
    }
    for (const k in amb.beds) if ((k.startsWith('rain:') || k.startsWith('wind:')) && !keep.has(k)) amb.bed(k, 0, {});
  }
  // every tick while it rains: a few single drops close by, each on its own surface, positional
  tick(game, dt) {
    const amb = this.amb, A = amb.A, e = amb.env; if (!this.active || !A.ctx) return;
    const rain = e.rain || 0, near = this.samples.filter(s => Math.hypot(s.x - e.x, s.z - e.z) < 5);
    if (!near.length || R() > rain * dt * 10 * (e.exposed ? 1 : Math.max(0.1, e.reach || 0))) return;   // close drops: more of them (rain's own detail, 180147)
    if (A.total() > 52) return;
    const s = near[(R() * near.length) | 0], vs = this.variantsSoft(s.cls); if (!vs) return;      // the drop grains, one built a tick (2 ms each), not five at once
    const v = A.voice(0, { x: s.x + range(-0.4, 0.4), y: s.y, z: s.z + range(-0.4, 0.4) }, 10, 0.08 * (CLASS[s.cls]?.g || 0.8), 'amb'); if (!v) return;
    const g = vs[(R() * 5) | 0], buf = this.gbuf(s.cls, g);
    A.sample(v, v.t, buf, { rate: range(0.85, 1.25), g: 1 }); A.done(v); this.drops++;
  }
  gbuf(cls, g) { const A = this.amb.A, k = cls + ':' + g.length; let m = this.gb ||= new Map(), b = m.get(k); if (!b) { b = A.ctx.createBuffer(1, g.length, A.ctx.sampleRate); b.getChannelData(0).set(g); m.set(k, b); } return b; }
}
