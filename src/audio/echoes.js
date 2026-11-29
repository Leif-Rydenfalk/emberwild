// Echoes and the far field (Leif 2026-11-29: "we need echo against mountains and realistic sounds and reverb in
// environments where that is suiting"; "explosions and loud sounds need more reverb, like standard convolution laws").
//
// The room probe (acoustics.js) hears 24 blocks around the head. This one hears the land out to RANGE blocks: 32 rays
// (16 directions x 2 elevations) march over the loaded world and, past it, the generator's heightmap. A ray that meets
// a large surface (a mountain face, a cliff, a castle wall, the far side of a valley) returns its distance, how tall
// the face is and how hard it is. From the hits comes one convolution impulse response, the far field:
//   - a discrete echo per surface: delay 2d/343 s (a block is a metre), level by face size and hardness over the
//     path length, darker the farther it went (air absorption), panned to the side it comes from
//   - flutter: two facing walls (a canyon, a gorge) bounce the sound between them, repeats every 2W/343 s
//   - a diffuse tail that suits the place: open land a long low rumble, forest a short diffuse wash, mountains and
//     valleys a darker roll, caves a huge dark cavern tail, halls and cathedrals a long bright one
// Every sound sends into it by its size: footsteps only faintly, shouts and roars clearly, explosions, thunder and
// bells fully, so a loud sound blooms into the place while everyday sounds stay nearly dry.
// Pure (no Web Audio): castRay/farProbe/echoPlan/tailParams/renderFar are tested on fake worlds (test/audio.test.mjs).
import { BLOCKS } from '../blocks.js';
import { familyOf } from './materials.js';
import { ABSORB } from './acoustics.js';

export const SPEED = 343;              // m/s; a block is a metre
export const RANGE = 300;              // blocks a ray travels
export const ROOM = 8;                 // hits nearer than this are the room (acoustics.js), not an echo
export const AZ = 16, ELEV = [0, 0.12];
export const RAYS = ELEV.flatMap((e, j) => Array.from({ length: AZ }, (_, i) => {
  const a = (i + j * 0.5) * 2 * Math.PI / AZ, n = Math.hypot(1, e);
  return { az: a, el: e, dx: Math.cos(a) / n, dy: e / n, dz: Math.sin(a) / n, i, j };
}));
// what a block is to an echo: 0 air (foliage scatters, it does not mirror), else how much it reflects
const FOLIAGE = /^(leaves|plant)$/;
const rcache = new Map();
export function reflOf(id) {
  let r = rcache.get(id);
  if (r === undefined) {
    const d = BLOCKS[id];
    if (!d || !(d.solid || d.liquid)) r = 0;
    else { const f = familyOf(d); r = FOLIAGE.test(f) ? -2 : 1 - (ABSORB[f] ?? 0.3) * 0.8; }   // -2: foliage
    rcache.set(id, r);
  }
  return r;
}
// a sampler over the world (loaded blocks) and past it the generator's heightmap: 0 air, -1 unknown, -2 foliage,
// else the surface's reflectivity 0..1. budget caps the heightmap reads per probe (they cost a column each).
export function sampler(world, gen, o = {}) {
  const cols = new Map(); let budget = o.budget ?? 400;
  const hOf = (x, z) => {
    const k = (Math.floor(x / 4) * 4) + ',' + (Math.floor(z / 4) * 4);
    let h = cols.get(k);
    if (h === undefined) { h = null; if (budget-- > 0) try { h = gen.column(Math.floor(x), Math.floor(z))?.h ?? null; } catch { h = null; } cols.set(k, h); }
    return h;
  };
  return (x, y, z) => {
    const id = world.get(x, y, z);
    if (id >= 0) return id === 0 ? 0 : reflOf(id);
    if (!gen?.column || (world.dim | 0) !== 0) return -1;
    const h = hOf(x, z); if (h == null) return -1;
    return y < h ? 0.75 : 0;         // terrain past the loaded world: stone and earth
  };
}
// one ray from the head: the first big surface past the room, { d, h (0..4 how tall the face stands), r, leaf }
export function castRay(sample, x, y, z, ray, max = RANGE) {
  let t = 1, leaf = 0, tp = 0;
  while (t <= max) {
    let px = x + ray.dx * t, py = y + ray.dy * t, pz = z + ray.dz * t, s = sample(px, py, pz);
    if (s > 0 && t - tp > 1) {        // the coarse steps overshoot: find the face to within half a block
      let lo = tp, hi = t, sh = s;
      while (hi - lo > 0.5) { const m = (lo + hi) / 2, v = sample(x + ray.dx * m, y + ray.dy * m, z + ray.dz * m); if (v > 0) { hi = m; sh = v; } else lo = m; }
      t = hi; s = sh; px = x + ray.dx * t; py = y + ray.dy * t; pz = z + ray.dz * t;
    }
    if (s === -1) return { d: 0, leaf };
    if (s === -2) leaf++;
    else if (s > 0) {
      if (t < ROOM) return { d: 0, leaf, room: true };
      let h = 0; for (const up of [3, 7, 14, 28]) { const u = sample(px, py + up, pz); if (u > 0 || u === -2) h++; else break; }
      // the face's normal from the solid around the hit: an echo comes back strongest from a face square to the ray
      const st = Math.max(2, t / 24), occ = (ox, oy, oz) => (sample(px + ox, py + oy, pz + oz) > 0 ? 1 : 0);
      let nx = occ(-st, 0, 0) - occ(st, 0, 0), ny = occ(0, -st, 0) - occ(0, st, 0), nz = occ(0, 0, -st) - occ(0, 0, st);
      const nl = Math.hypot(nx, ny, nz); let cos = 0.6;
      if (nl > 0) cos = Math.max(0, -(ray.dx * nx + ray.dy * ny + ray.dz * nz) / nl);
      // and how wide: a tree trunk or a post scatters, a wall or a mountain face mirrors
      const ws = Math.max(2, t / 16), wide = (1 + occ(-ray.dz * ws, 0, ray.dx * ws) + occ(ray.dz * ws, 0, -ray.dx * ws)) / 3;
      return { d: t, h, r: s * (0.15 + 0.85 * cos * cos) * wide * wide, leaf, cos, wide };
    }
    tp = t; t += t < 16 ? 1 : t < 64 ? 2 : t < 128 ? 4 : 8;
  }
  return { d: 0, leaf };
}
// the whole far probe (or a slice of it: rays i..i+n, round robin) into `into` (an array by ray index)
export function farProbe(sample, x, y, z, into = new Array(RAYS.length).fill(null), from = 0, n = RAYS.length) {
  for (let k = 0; k < n; k++) { const i = (from + k) % RAYS.length; into[i] = castRay(sample, x, y, z, RAYS[i]); }
  return into;
}
// hits -> echoes [{ delay s, level, lp Hz, pan -1..1, d }] heard by a listener facing yaw; adjacent rays on the same
// face join into one wider (louder) echo that arrives first from its nearest point (the face square to you); two facing walls add flutter
export function echoPlan(hits, yaw = 0, o = {}) {
  const per = new Array(AZ).fill(null);
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i]; if (!h || !(h.d > 0)) continue;
    const r = RAYS[i], k = Math.round(r.az / (2 * Math.PI / AZ)) % AZ;
    if (!per[k] || h.d < per[k].d || (h.d < per[k].d * 1.15 && h.h > per[k].h)) per[k] = { ...h, az: r.az };
  }
  const groups = [];
  for (let k = 0; k < AZ; k++) {
    const h = per[k]; if (!h) continue;
    const g = groups[groups.length - 1];
    if (g && g.last === k - 1 && Math.abs(h.d - g.dl) < g.dl * 0.15) { g.n++; g.d = Math.min(g.d, h.d); g.dl = h.d; g.h = Math.max(g.h, h.h); g.r = Math.max(g.r, h.r); g.sx += Math.cos(h.az); g.sz += Math.sin(h.az); g.last = k; g.ks.push(k); }
    else groups.push({ n: 1, d: h.d, dl: h.d, h: h.h, r: h.r, sx: Math.cos(h.az), sz: Math.sin(h.az), last: k, ks: [k] });
  }
  // the first and last direction are neighbours too
  if (groups.length > 1) { const a = groups[0], b = groups[groups.length - 1]; if (a.ks[0] === 0 && b.last === AZ - 1 && Math.abs(per[0].d - per[AZ - 1].d) < per[0].d * 0.15) { a.n += b.n; a.d = Math.min(a.d, b.d); a.h = Math.max(a.h, b.h); a.sx += b.sx; a.sz += b.sz; a.ks.push(...b.ks); groups.pop(); } }
  const out = [];
  for (const g of groups) {
    const az = Math.atan2(g.sz, g.sx), pan = Math.max(-1, Math.min(1, Math.cos(az + yaw)));
    const level = Math.min(0.7, g.r * (0.3 + 0.7 * g.h / 4) * Math.sqrt(g.n) * 22 / (22 + g.d) * (o.level ?? 0.6));
    out.push({ delay: 2 * g.d / SPEED, level, lp: Math.max(1200, 16000 / (1 + g.d / 45)), pan, d: g.d, k: g.ks[0] });
  }
  // flutter between two facing walls: the sound runs W = d1 + d2 and back, again and again
  for (let k = 0; k < AZ / 2; k++) {
    const a = per[k], b = per[k + AZ / 2]; if (!a || !b || a.d > 120 || b.d > 120) continue;
    const W = a.d + b.d, r = Math.min(a.r, b.r) * (0.3 + 0.7 * Math.min(a.h, b.h) / 4), near = Math.min(a.d, b.d);
    for (let m = 1; m <= 3; m++) {
      const delay = (2 * near + m * 2 * W) / SPEED; if (delay > 2.6) break;
      const level = Math.min(0.4, Math.pow(r * 0.8, m) * 22 / (22 + near + m * W) * (o.level ?? 0.6));
      if (level < 0.02) break;
      out.push({ delay, level, lp: Math.max(900, 16000 / (1 + (near + m * W) / 45)), pan: (m & 1 ? -1 : 1) * 0.3 * Math.cos(Math.atan2(Math.sin(per[k].az), Math.cos(per[k].az)) + yaw), d: near + m * W, flutter: m });
    }
  }
  out.sort((a, b) => b.level - a.level);
  while (out.length && out[out.length - 1].level < 0.008) out.pop();   // a bush or a post: nothing to hear
  return out.slice(0, o.max ?? 14).sort((a, b) => a.delay - b.delay);
}
// the tail for the place: { decay s (T60), damp Hz, level, pre s, kind }
// room: the acoustics probe ({ enclosure, free, open, absorb }); leaf: foliage met by the far rays; echoes: echoPlan
export function tailParams(room = {}, o = {}) {
  const enc = room.enclosure ?? 0, open = room.open ?? 1, free = room.free ?? 24, refl = 1 - (room.absorb ?? 1), echoes = o.echoes || [];
  const under = !!o.under, hall = !!o.hall, leaf = o.leaf || 0;
  if (under) return { kind: 'water', decay: 0.6, damp: 500, level: 0.12, pre: 0.01 };
  if (enc > 0.7 && open < 0.35) {
    if (hall) return { kind: 'hall', decay: Math.min(5.5, 2.6 + free * 0.18), damp: 6500, level: 0.5, pre: 0.03 };
    return { kind: 'cave', decay: Math.min(6.5, 2.2 + free * 0.22 * (0.5 + refl)), damp: 2200, level: 0.55, pre: 0.025 };
  }
  if (enc > 0.55 && open < 0.6) return { kind: 'room', decay: 1.2 + free * 0.08, damp: 4500, level: 0.32, pre: 0.015 };
  const big = echoes.filter(e => e.level > 0.06).length;
  if (big >= 3) return { kind: 'mountains', decay: 3.2, damp: 1400, level: 0.3, pre: 0.06 };
  if (leaf > 6) return { kind: 'forest', decay: 1.3, damp: 4200, level: 0.24, pre: 0.012 };
  if (big >= 1) return { kind: 'valley', decay: 2.8, damp: 1100, level: 0.24, pre: 0.05 };
  return { kind: 'open', decay: 2.6, damp: 650, level: 0.2, pre: 0.04 };   // the ground and the air: a long low rumble
}
// a key so the impulse is only rebuilt when the place changes enough to hear (echo delays in 20 ms steps, levels in
// 3 dB steps, the pan in eighths, the tail by kind and decay)
export function farKey(echoes, tail) {
  return tail.kind + ':' + Math.round(tail.decay * 4) + '|' + echoes.map(e => Math.round(e.delay * 50) + '.' + Math.round(20 * Math.log10(Math.max(1e-4, e.level)) / 3) + '.' + Math.round(e.pan * 4)).join(',');
}
// the far field as an impulse response: echoes as short smeared bursts (a real face is not a mirror), then the tail;
// energy-normalised so each echo carries level^2 and the tail tail.level^2. ctx: { sampleRate, createBuffer }
const TAILS = new Map();
// time-sliced (frame-rate builder 2026-11-29: one tail build was 40-75 ms on ops-1, a 200-350 ms tick:audio spike on
// Leif's M1): renderFarSteps yields every ~24k samples of tail work, its return value is the buffer; audio.js steps it
// a few ms at a time in idle time. renderFar runs it to the end (tests, fallback)
export function renderFar(ctx, echoes, tail) { const it = renderFarSteps(ctx, echoes, tail); for (;;) { const r = it.next(); if (r.done) return r.value; } }
export function* renderFarSteps(ctx, echoes, tail) {
  const sr = ctx.sampleRate, last = echoes.reduce((m, e) => Math.max(m, e.delay + 0.25), 0);
  const len = Math.min(7, Math.max(last, tail.pre + tail.decay * 1.05 + 0.05)), n = Math.max(1, Math.floor(sr * len)), b = ctx.createBuffer(2, n, sr);
  const L = b.getChannelData(0), Rr = b.getChannelData(1);
  let seed = 0x5eed1;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  // the tail: decorrelated noise, -60 dB at decay, darkening as it goes (cached per place kind: only the echoes change)
  const tk = sr + ':' + tail.kind + ':' + tail.decay.toFixed(2) + ':' + Math.round(tail.damp) + ':' + tail.level.toFixed(3) + ':' + tail.pre;
  let tl = TAILS.get(tk);
  if (!tl) {
    tl = [new Float32Array(n), new Float32Array(n)];
    const k = Math.exp(-Math.log(1000) / (tail.decay * sr)), p0 = Math.floor(tail.pre * sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = tl[ch]; let lp = 0, lp2 = 0, e = 0, amp = 1, a = 1;
      for (let i = p0; i < n; i++) {
        if (((i - p0) & 63) === 0) { const t = (i - p0) / sr, cut = tail.damp * Math.exp(-t * 1.6 / Math.max(0.3, tail.decay)); a = Math.min(1, 2 * Math.PI * Math.max(120, cut) / sr); }
        lp += a * (rnd() - lp); lp2 += a * (lp - lp2); amp *= k;
        const j = i - p0, v = lp2 * amp * (j < sr * 0.03 ? j / (sr * 0.03) : 1); d[i] = v; e += v * v;
        if ((j & 32767) === 32767) yield;
      }
      const s = e > 0 ? tail.level / Math.sqrt(e) : 0;
      for (let i = p0; i < n; i++) d[i] *= s;
      yield;
    }
    TAILS.set(tk, tl); if (TAILS.size > 8) TAILS.delete(TAILS.keys().next().value);
  }
  for (let i = 0, m = Math.min(n, tl[0].length); i < m; i++) { L[i] = tl[0][i]; Rr[i] = tl[1][i]; }
  // the echoes
  for (const ec of echoes) {
    const i0 = Math.floor(ec.delay * sr); if (i0 >= n) continue;
    const smear = 0.004 + ec.d / 3500, m = Math.min(n - i0, Math.floor(smear * sr * 4) + 8), a = Math.min(1, 2 * Math.PI * ec.lp / sr);
    const burst = new Float32Array(m); let lp = 0, e = 0;
    for (let j = 0; j < m; j++) { const env = Math.exp(-j / (smear * sr)); lp += a * ((j === 0 ? 6 : rnd()) * env - lp); burst[j] = lp; e += lp * lp; }
    const s = e > 0 ? ec.level / Math.sqrt(e) : 0, gl = Math.cos((ec.pan + 1) * Math.PI / 4) * Math.SQRT2, gr = Math.sin((ec.pan + 1) * Math.PI / 4) * Math.SQRT2;
    for (let j = 0; j < m; j++) { L[i0 + j] += burst[j] * s * gl * 0.75; Rr[i0 + j] += burst[j] * s * gr * 0.75; }
  }
  b.far = { echoes: echoes.length, len, tail: tail.kind, decay: tail.decay };
  return b;
}
// how much of a sound goes to the far field, by its size: explosions and thunder 1, bells ~0.6, roars and shouts
// ~0.4, hits ~0.15, footsteps 0.04 (the bus sends give every world sound a little: audio.js FAR_BUS)
export const BIG = {
  explode: 1, tnt: 1, thunder: 0.9, lightning: 1, bell: 0.65, anvil: 0.4, anvil_land: 0.45, golem: 0.45, roar: 0.5, raid_horn: 0.8, horn: 0.7,
  wither: 0.8, dragon: 0.9, ghast: 0.5, warden: 0.6, firework: 0.6, gate: 0.4, beacon_on: 0.3, portal: 0.25, crit: 0.12, hurt: 0.1, door: 0.06, chest: 0.05, step: 0.04,
};
