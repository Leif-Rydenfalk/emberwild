// Long-range water (Leif 2026-11-29: "in real life rivers can be heard from hundreds of meters away, and water from a
// long distance, so it should be the same here to create the ambience"). The near beds in ambience.js hear the water
// blocks within ~18 blocks; this hears the world plan's water out to REACH (~420 blocks):
//   1. the map: the generator's columns (gen.col: water level, ground, lake, the river field rt) on a 16-block grid
//      around the player, filled nearest first a few dozen columns a tick and kept as you move (only new cells cost).
//      A cell near a river (rt < 8: rt is the distance to the channel in half-widths) finds the channel itself from
//      the field's gradient: centre = p - rt * grad / |grad|^2, half-width = 1 / |grad|, flow direction across it;
//      lakes and the sea are their wet cells, their shore the wet cells with a dry neighbour (the sea's exposure is
//      how much open water lies behind that shore); waterfalls are the plan's springs (gen.waterfallsNear) by drop.
//   2. the sources, every half second: a river is a line source: the point of the channel nearest you plus two
//      emitters up and down the course (snapped to the real channel), spread wider the further you are, so it reads
//      as a wide band of sound that slides along with you; a second river, the falls (a point, a roar from far), the
//      nearest lake shore (lapping), the sea's surf at the nearest shore and one along the coast.
//   3. each source: a line law (3 dB per doubling: a river carries) or a point law (6 dB: falls, lake), a reach
//      taper, the air (the highs go: babble near, a hiss then a low rumble far, the far take played a little slower),
//      the hills between (a heightfield ray over the map: each block of hill over the line hides and darkens it),
//      walls when near (propagation.js voxel rays), rain and wind raising the surf. A synth body (a slow-swelling
//      brown-noise loop) lies under the falls and the big rivers' far take.
//   4. the mix: the beds are 'water:*' ambience beds on the amb bus (ducked, lifted, normalised like every bed),
//      their sum kept under -31 dBFS so a step is always 8+ dB over it (test/water.test.mjs, test/mix.test.mjs).
// Pure parts (gainOf, lpOf, hillOcclusion, channelOf, sources) are tested on a fake generator.
import { loopBuffer } from './loopjobs.js';
import { sites } from '../sitescan.js';
const WAIT = [];   // a spring tile the sites worker is answering
const R = Math.random, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const STEP = 16, REACH = 480, BUDGET = 24, SEA = 120;
// per kind: base level (bed units, as ambience.js beds), reach (blocks), law (line 0.5 / point 1), source brightness,
// recorded loop, and whether a synth body joins it far away
export const KIND = {
  river: { level: 0.04, reach: 520, law: 0.5, f: 7500, sample: 'water_river', body: true },
  brook: { level: 0.036, reach: 220, law: 0.5, f: 7500, sample: 'water_brook', body: false },
  falls: { level: 0.06, reach: 520, law: 1, f: 8000, sample: 'water_falls', body: true },
  lake: { level: 0.028, reach: 150, law: 1, f: 6000, sample: 'water_lake', body: false },
  surf: { level: 0.05, reach: 520, law: 0.5, f: 6500, sample: 'water_surf', body: true },
};
// level at distance d: near-field flat to r0, then the law, then the reach taper; size scales level and reach
export function gainOf(kind, d, size = 1) {
  const K = KIND[kind]; if (!K) return 0;
  const reach = K.reach * clamp(0.6 + 0.4 * size, 0.5, 1.4), r0 = K.law < 1 ? 20 : 25;
  if (d >= reach) return 0;
  const law = Math.pow(1 + Math.max(0, d) / r0, -K.law), u = clamp((reach - d) / (0.35 * reach)), taper = u * u * (3 - 2 * u);   // full to 65 % of the reach, then a smooth fade
  return K.level * clamp(Math.sqrt(size), 0.5, 1.5) * law * taper;
}
// the air and the ground take the highs with distance: 4 kHz at 50 blocks, 2 kHz at 150, 1.2 kHz at 300; rain more
export function lpOf(kind, d, wet = 0) { return Math.max(450, Math.min(KIND[kind]?.f || 7000, 9000 / Math.pow(1 + d / (40 - wet * 12), 0.9))); }
// the far take a little slower (the rumble of a river you cannot see): 1 near, 0.88 at 300+
export const rateOf = (d) => 1 - 0.12 * clamp((d - 40) / 260);
// hills between: the most a heightfield rises over the straight line from the head L to the source S (blocks),
// skipping the ends (the bank you stand on, the bank the water lies in); the answer: gain and a low-pass
export function hillOcclusion(heightAt, L, S, step = 12) {
  const dx = S.x - L.x, dz = S.z - L.z, d = Math.hypot(dx, dz); let ex = 0;
  if (d < 24) return { gain: 1, lp: 20000, excess: 0 };
  const n = Math.ceil(d / step);
  for (let i = 1; i < n; i++) {
    const t = i / n; if (t * d < 8 || (1 - t) * d < 8) continue;
    const h = heightAt(L.x + dx * t, L.z + dz * t); if (h == null) continue;
    const line = L.y + (S.y - L.y) * t; if (h - 1 - line > ex) ex = h - 1 - line;   // a block of grace: the bank lip, the grid
  }
  return { gain: Math.max(0.1, 1 / (1 + ex / 5)), lp: ex > 0 ? Math.max(350, 9000 / (1 + ex / 2.5)) : 20000, excess: ex };
}
// one generator cell: what water it is. gen: { col(x, z) } (worldgen.js). Rivers find their channel from the field.
export function cellOf(gen, x, z) {
  const c = gen.col(x, z), wet = c.water > c.h, rec = { x, z, h: wet ? c.water : c.h, ground: c.h, k: 0, mtn: c.mtn || 0 };
  if (wet && c.lake) rec.k = 2;
  else if (wet && c.water === SEA && c.h < SEA - 3 && !(c.river < 1.5)) rec.k = 3;
  if (rec.k !== 2 && c.river < 8) { const ch = channelOf(gen, x, z, c); if (ch) { rec.ch = ch; if (!rec.k && wet) rec.k = 1; } }
  return rec;
}
export function channelOf(gen, x, z, c = gen.col(x, z)) {
  const rt = c.river, e = 4, gx = (gen.col(x + e, z).river - gen.col(x - e, z).river) / (2 * e), gz = (gen.col(x, z + e).river - gen.col(x, z - e).river) / (2 * e);
  const g2 = gx * gx + gz * gz, g = Math.sqrt(g2);
  let cx = x, cz = z, hw = 4;
  if (g > 0.01 && g < 3 && rt < 8) { cx = x - rt * gx / g2; cz = z - rt * gz / g2; hw = clamp(1 / g, 1, 40); }
  else if (!(rt < 1)) return null;
  if (Math.hypot(cx - x, cz - z) > STEP * 1.5) return null;
  const q = gen.col(Math.round(cx), Math.round(cz)); if (!(q.water > q.h)) return null;
  const tx = g > 0.01 ? -gz / g : 1, tz = g > 0.01 ? gx / g : 0;           // along the channel
  // speed: narrow and steep land runs fast (mountain streams), broad lowland rivers slow and heavy
  const speed = clamp(0.25 + (c.mtn || 0) * 1.2 + (q.h > SEA + 6 ? 0.3 : 0) + (hw < 3 ? 0.25 : 0));
  return { x: cx, z: cz, y: q.water, hw, tx, tz, speed };
}

export class WaterMap {
  constructor() { this.cells = new Map(); this.queue = []; this.cx = null; this.cz = null; this.falls = []; this.fallsAt = null; this.filled = 0; }
  key(gx, gz) { return gx * 65536 + gz; }
  heightAt(x, z) {       // bilinear over the map's ground/water heights (null outside it)
    const fx = x / STEP, fz = z / STEP, gx = Math.floor(fx), gz = Math.floor(fz), u = fx - gx, v = fz - gz;
    const a = this.cells.get(this.key(gx, gz)), b = this.cells.get(this.key(gx + 1, gz)), c = this.cells.get(this.key(gx, gz + 1)), d = this.cells.get(this.key(gx + 1, gz + 1));
    if (!a || !b || !c || !d) return a ? a.h : null;
    return (a.h * (1 - u) + b.h * u) * (1 - v) + (c.h * (1 - u) + d.h * u) * v;
  }
  // re-plan when the player moved a cell: queue the missing cells nearest first, forget the ones out of reach
  plan(px, pz) {
    const cx = Math.floor(px / STEP), cz = Math.floor(pz / STEP);
    if (cx === this.cx && cz === this.cz) return;
    this.cx = cx; this.cz = cz;
    const r = Math.ceil(REACH / STEP), q = [];
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { const dd = dx * dx + dz * dz; if (dd > r * r) continue; const k = this.key(cx + dx, cz + dz); if (!this.cells.has(k)) q.push([dd, cx + dx, cz + dz]); }
    q.sort((a, b) => a[0] - b[0]); this.queue = q;
    const keep = (r + 4) * (r + 4);
    for (const [k, c] of this.cells) { const ddx = c.x / STEP - cx, ddz = c.z / STEP - cz; if (ddx * ddx + ddz * ddz > keep) { this.cells.delete(k); this.touch(c.x / STEP, c.z / STEP); } }
  }
  fill(gen, n = BUDGET, ms = 2) {         // at most n cells and about ms milliseconds a call
    let done = 0; const now = () => (typeof performance !== 'undefined' ? performance.now() : 0), t0 = now();
    while (done < n && this.queue.length && (done < 2 || now() - t0 < ms)) {
      const [, gx, gz] = this.queue.shift(), k = this.key(gx, gz); if (this.cells.has(k)) continue;
      try { this.cells.set(k, cellOf(gen, gx * STEP, gz * STEP)); } catch { this.cells.set(k, { x: gx * STEP, z: gz * STEP, h: SEA, ground: SEA, k: 0 }); }
      this.touch(gx, gz);
      done++; this.filled++;
    }
    return done;
  }
  // the plan's springs (gen.waterfallsNear), one 256-block tile per call (a cold tile costs a few ms: never all at once)
  updateFalls(gen, px, pz, tiles = 1) {
    if (!gen.waterfallsNear) return;
    const T = 256, r = Math.ceil(REACH / T), tx = Math.floor(px / T), tz = Math.floor(pz / T);
    const ft = this.fallTiles || (this.fallTiles = new Map());
    for (let n = 0; n < tiles; n++) {
      let best = null, bd = 1e9;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { const k = (tx + dx) * 65536 + (tz + dz); if (ft.has(k)) continue; const dd = dx * dx + dz * dz; if (dd < bd) { bd = dd; best = [tx + dx, tz + dz, k]; } }
      if (!best) break;
      const keep = (list) => (list || []).filter(f => f.x >= best[0] * T && f.x < best[0] * T + T && f.z >= best[1] * T && f.z < best[1] * T + T), args = [best[0] * T, best[1] * T, best[0] * T + T - 1, best[1] * T + T - 1], k = best[2];
      // a cold tile is the generator's spring plan (the 132 ms audio.amb.water tick at a start on debian): the sites worker
      // answers it (round 4); the tile is empty until then. Without a worker it is asked here as before
      if (this.game && sites.call(this.game, 'waterfallsNear', args, (list) => { if (ft.get(k) === WAIT) { if (list) { ft.set(k, keep(list)); this.falls = [].concat(...[...ft.values()].filter(v => v !== WAIT)); } else ft.delete(k); } })) { ft.set(k, WAIT); continue; }
      let list = []; try { list = gen.waterfallsNear(...args) || []; } catch {}
      ft.set(k, keep(list));
    }
    for (const [k, l] of ft) { const kx = Math.round(k / 65536), kz = k - kx * 65536; if (Math.abs(kx - tx) > r + 1 || Math.abs(kz - tz) > r + 1) ft.delete(k); }
    this.falls = [].concat(...[...ft.values()].filter(v => v !== WAIT));
  }
  // a cell came or went: the shore counts of the wet cells within 2 are stale (lists() recounts only those)
  touch(gx, gz) { for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const n = this.cells.get(this.key(gx + dx, gz + dz)); if (n && n.k >= 2) n.nb = (n.nb | 0) + 1; } }
  // the lists the sources come from (every bed pass: a wet cell's shore count is kept until a neighbour comes or goes;
  // recounting 25 neighbours of every wet cell was 1-3 ms a pass by the sea; performance round 3)
  lists() {
    const river = [], lake = [], sea = [];
    for (const c of this.cells.values()) {
      if (c.ch) river.push(c.ch);
      if (c.k === 2 || c.k === 3) {
        let dry, open;
        if (c.sh !== undefined && c.shv === (c.nb | 0)) { dry = c.sh; open = c.so; }
        else {
          const gx = c.x / STEP, gz = c.z / STEP; dry = 0; open = 0;
          for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const n = this.cells.get(this.key(gx + dx, gz + dz)); if (!n) continue; if (n.k === c.k) open++; else if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1 && !n.k) dry++; }
          c.sh = dry; c.so = open; c.shv = c.nb | 0;
        }
        if (dry) (c.k === 2 ? lake : sea).push({ x: c.x, z: c.z, y: c.h, expo: clamp((open - 4) / 14) });
      }
    }
    return { river, lake, sea };
  }
}

// the sources for a listener at L from the map's lists: [{ id, kind, x, y, z, size, d }]
export function sources(L, { river = [], lake = [], sea = [], falls = [] }, o = {}) {
  const out = [], D = (p) => Math.hypot(p.x - L.x, p.z - L.z);
  const nearestOf = (list, not) => { let b = null, bd = 1e9; for (const p of list) { if (not && not(p)) continue; const d = D(p); if (d < bd) { bd = d; b = p; } } return b; };
  const snap = (list, x, z, r) => { let b = null, bd = r; for (const p of list) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; b = p; } } return b; };
  // rivers: a line source of three along the course
  const same = new Set();          // the channel points of the rivers already placed (flood-connected within 28 blocks)
  // (the channel points in 28-block buckets: a flood looks at the 3 x 3 buckets round a point, not every point; the same
  // component as the all-pairs walk, which was O(n^2) on a map with a big river)
  let grid = null; const bk = (x, z) => Math.floor(x / 28) * 1048576 + Math.floor(z / 28);
  const near28 = (a) => {
    if (!grid) { grid = new Map(); for (const b of river) { const k = bk(b.x, b.z); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(b); } }
    const out = [], gx = Math.floor(a.x / 28), gz = Math.floor(a.z / 28);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const l = grid.get((gx + dx) * 1048576 + gz + dz); if (l) for (const b of l) out.push(b); }
    return out;
  };
  const connect = (P) => { const st = [P]; same.add(P); while (st.length) { const a = st.pop(); for (const b of near28(a)) if (!same.has(b) && Math.abs(b.x - a.x) < 28 && Math.abs(b.z - a.z) < 28) { same.add(b); st.push(b); } } };
  for (let r = 0; r < 2; r++) {
    const P = nearestOf(river, (p) => same.has(p)); if (!P) break;
    connect(P);
    const big = P.hw >= 3, kind = big ? 'river' : 'brook', size = clamp(P.hw / 6, 0.4, 1.6) * (0.75 + 0.5 * P.speed);
    // the foot of the listener on the channel line, kept near the data
    const s = clamp((L.x - P.x) * P.tx + (L.z - P.z) * P.tz, -12, 12), F = { x: P.x + P.tx * s, z: P.z + P.tz * s, y: P.y };
    const d = D(F); if (d > KIND[kind].reach * 1.4) break;
    out.push({ id: `r${r}c`, kind, x: F.x, y: F.y + 0.6, z: F.z, size, d });
    if (r === 0) {
      const S = clamp(10 + d * 0.5, 12, 90);
      for (const sg of [-1, 1]) {
        const q = snap(river, F.x + P.tx * S * sg, F.z + P.tz * S * sg, Math.max(24, S * 0.6));
        if (q && Math.hypot(q.x - F.x, q.z - F.z) > 8) out.push({ id: `r${r}${sg < 0 ? 'a' : 'b'}`, kind, x: q.x, y: q.y + 0.6, z: q.z, size: size * 0.8, d: D(q) });
      }
    }
  }
  // falls: the nearest two by their loudness at you
  const fs = falls.map(f => ({ f, d: Math.hypot(f.baseX - L.x, f.baseZ - L.z), size: clamp(f.drop / 10, 0.5, 2.5) })).sort((a, b) => gainOf('falls', b.d, b.size) - gainOf('falls', a.d, a.size)).slice(0, 2);
  fs.forEach((q, i) => { if (gainOf('falls', q.d, q.size) > 0) out.push({ id: 'f' + i, kind: 'falls', x: q.f.baseX + 0.5, y: q.f.baseY + 1, z: q.f.baseZ + 0.5, size: q.size, d: q.d }); });
  // the lake shore nearest you
  const lk = nearestOf(lake); if (lk && D(lk) < KIND.lake.reach) out.push({ id: 'l0', kind: 'lake', x: lk.x, y: lk.y + 0.6, z: lk.z, size: 1, d: D(lk) });
  // the sea: the surf at the nearest shore, and a second one along the coast for width; storm and wind raise it
  const storm = clamp((o.wind ?? 0.6) * 0.5 + (o.rain || 0) * 0.5 + (o.thunder || 0) * 0.5, 0, 1.5);
  const s0 = nearestOf(sea);
  if (s0) {
    const size = (0.5 + 0.7 * s0.expo) * (0.8 + 0.6 * storm), d0 = D(s0);
    out.push({ id: 's0', kind: 'surf', x: s0.x, y: s0.y + 0.8, z: s0.z, size, d: d0 });
    const S = clamp(16 + d0 * 0.5, 24, 110);
    const s1 = nearestOf(sea, (p) => { const k = Math.hypot(p.x - s0.x, p.z - s0.z); return k < S * 0.6 || k > S * 1.6; });
    if (s1) out.push({ id: 's1', kind: 'surf', x: s1.x, y: s1.y + 0.8, z: s1.z, size: (0.5 + 0.7 * s1.expo) * (0.8 + 0.6 * storm) * 0.8, d: D(s1) });
  }
  return out;
}

// a slow-swelling brown-noise loop: the body of far falling or running water (synth; built once per kind)
export function bodyLoop(ctx, kind = 'river') {
  const sr = ctx.sampleRate, sec = 6, n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), fade = Math.floor(sr * 0.5);
  let br = 0, br2 = 0; const tilt = kind === 'falls' ? 0.06 : kind === 'surf' ? 0.025 : 0.035;
  for (let i = 0; i < n; i++) {
    const t = i / sr, ph = t / sec * 2 * Math.PI;
    br = (br + tilt * (R() * 2 - 1)) / (1 + tilt * 0.5); br2 = br2 * 0.7 + br * 0.3;
    const sw = kind === 'surf' ? 0.55 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(ph * 1), 2) : 0.8 + 0.2 * Math.sin(ph * 2 + Math.sin(ph * 3) * 0.8);
    d[i] = br2 * sw * 2.2;
  }
  for (let i = 0; i < fade; i++) { const a = i / fade; d[n - fade + i] = d[n - fade + i] * (1 - a) + d[i] * a; }   // seamless loop: the tail crossfades into the head
  b.duration_ = sec - 0.5; b.id = 'water:body:' + kind; return b;
}

// the pressure hum in the ears under water (8 s: a sub beat, a slow swell); ambience.js plays it as a bed
export function pressureLoop(ctx) {
  const sr = ctx.sampleRate, sec = 8, n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0); let br = 0;
  for (let i = 0; i < n; i++) { const t = i / sr, ph = t / sec * 2 * Math.PI, sw = 0.6 + 0.4 * Math.sin(ph) * Math.sin(ph * 2 + 0.7); br = (br + 0.02 * (R() * 2 - 1)) / 1.02; d[i] = (Math.sin(2 * Math.PI * 46 * t) * 0.45 + Math.sin(2 * Math.PI * 47.3 * t) * 0.3 + br * 0.9) * sw * 0.8; }
  b.id = 'water:pressure'; return b;
}
// ---------------------------------------------------------------- the engine in the game
export class WaterScape {
  constructor(amb) { this.amb = amb; this.map = new WaterMap(); this.src = []; this.occ = new Map(); this.t = 0; this.bodies = {}; this.live = new Set(); this.babbleT = 2; this.stats = { n: 0, ms: 0 }; }
  // every tick: fill the map a little (nearest cells first)
  tick(game, dt) {
    const e = this.amb.env, gen = game.gen;
    if (e.dim !== 0 || !gen?.col) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.map.game = game; this.map.plan(e.x, e.z); const n = this.map.fill(gen, BUDGET); if (n < BUDGET / 2 || (this.amb.ticks & 7) === 0) this.map.updateFalls(gen, e.x, e.z);
    this.stats.ms = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    this.babble(dt);
  }
  // with the beds (every half second): the sources and their beds
  beds(game, e) {
    const amb = this.amb, A = amb.A, L = A.L || { x: e.x, y: e.y + 1.6, z: e.z };
    const off = e.dim !== 0 || e.under || !game.gen?.col;
    const want = new Map();
    // (round 7) the parts into ctx.budget (audio.water.*): a 180 ms audio.amb.beds.water pass (debian, v0.53.134) had no name
    const BG = game.budget; let tq = performance.now(), tOcc = 0, tProp = 0;
    const lap = (k) => { const n = performance.now(); BG?.rec('audio.water.' + k, n - tq, true); tq = n; };
    if (!off) {
      const lists = { ...this.map.lists(), falls: this.map.falls }; lap('lists');
      this.src = sources(L, lists, { wind: game.wind?.strength ?? 0.6, rain: e.rain, thunder: e.thunder }); lap('sources');
      const inside = clamp(e.reach ?? 1, 0.15, 1), cave = 1 - (e.cave || 0) * 0.92, wet = clamp(e.rain || 0);
      let sum = 0; const rows = [];
      for (const s of this.src) {
        const d = Math.hypot(s.x - L.x, s.y - L.y, s.z - L.z);
        let g = gainOf(s.kind, d, s.size) * inside * cave, lp = lpOf(s.kind, d, wet);
        const t1 = performance.now(), oc = this.occlusion(s, L), t2 = performance.now(); tOcc += t2 - t1; g *= oc.gain; lp = Math.min(lp, oc.lp);
        if (d < 48 && A.prop?.at) { const pr = A.prop.at({ x: s.x, y: s.y, z: s.z }, d); if (pr) { g *= pr.gain; lp = Math.min(lp, pr.lp); } }
        tProp += performance.now() - t2;
        if (!(e.reach ?? 1)) lp = Math.min(lp, 900);
        rows.push({ s, g, lp, d }); sum += g * g;
      }
      // never over the ceiling (-31 dBFS for the water together, measured like test/mix.test.mjs: gain x lift x 0.1)
      const lift = (A.BUS?.amb ?? 2.2) * (A.BED_LIFT ?? 3), cap = 0.028 / (lift * 0.1), tot = Math.sqrt(sum), k = tot > cap ? cap / tot : 1;
      for (const r of rows) {
        const K = KIND[r.s.kind], g = r.g * k, pos = { x: r.s.x, y: r.s.y, z: r.s.z };
        want.set('water:' + r.s.id, { level: g, o: { sample: K.sample, pos, f: r.lp, rate: rateOf(r.d), raw: true } });
        // the synth body under far big water: grows with distance as the recording's detail goes
        if (K.body && r.d > 60) want.set('water:' + r.s.id + ':body', { level: g * 0.5 * clamp((r.d - 60) / 140), o: { buf: this.body(A, r.s.kind), pos, f: Math.min(r.lp, 700), raw: true } });
      }
      this.stats.n = rows.length; this.stats.sum = tot * k;
      BG?.rec('audio.water.occ', tOcc, true); BG?.rec('audio.water.prop', tProp, true); tq = performance.now();
    }
    for (const [key, w] of want) amb.bed(key, w.level, w.o);
    lap('apply');
    for (const key of this.live) if (!want.has(key)) amb.bed(key, 0, {});
    this.live = new Set(want.keys());
    for (const k in amb.beds) if (k.startsWith('water:') && !this.live.has(k)) { const b = amb.beds[k]; if (b.target <= 0.0004 && A.now() - b.zeroAt > 5) amb.dropBed(k); }
  }
  // built in the synth worker (audio/loopjobs.js): null for the one bed pass it takes
  body(A, kind) { return this.bodies[kind] || (this.bodies[kind] = loopBuffer(A.ctx, 'water:body:' + kind, { fn: 'body', k: kind }, () => bodyLoop(A.ctx, kind), (b) => { b.duration_ = 5.5; b.id = 'water:body:' + kind; }) || undefined); }
  occlusion(s, L) {
    const k = `${s.id}|${Math.round(s.x / 8)},${Math.round(s.z / 8)}|${Math.round(L.x / 8)},${Math.round(L.y / 4)},${Math.round(L.z / 8)}`, now = this.amb.A.now();
    let c = this.occ.get(k);
    if (!c || now - c.t > 3) { c = { t: now, r: hillOcclusion((x, z) => this.map.heightAt(x, z), L, s) }; this.occ.set(k, c); if (this.occ.size > 256) { for (const [kk, v] of this.occ) if (now - v.t > 6) this.occ.delete(kk); } }
    return c.r;
  }
  // near a river or the surf: now and then a splash, a gurgle, a wave's slap at the water's edge near you
  babble(dt) {
    const A = this.amb.A, e = this.amb.env; if ((this.babbleT -= dt) > 0) return;
    this.babbleT = 0.8 + R() * 2.2;
    if (!A.bank?.has?.('water_splash') || e.under || e.dim !== 0) return;
    const s = this.src.find(q => q.d < 40 && (q.kind === 'river' || q.kind === 'brook' || q.kind === 'surf' || q.kind === 'falls')); if (!s) return;
    const pos = { x: s.x + (R() - 0.5) * 10, y: s.y, z: s.z + (R() - 0.5) * 10 }, fast = s.kind !== 'river' || s.size > 1;
    const v = A.voice(0, pos, 48, s.kind === 'falls' ? 0.08 : 0.05, 'amb', { air: true }); if (!v) return;
    A.bank.layers(v, [['water_splash', (fast ? 0.9 : 0.7) + R() * 0.3, 0.7]], { lp: 2500 + R() * 2500 }); A.done(v);
  }
}
