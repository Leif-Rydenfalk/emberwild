// Flock sounds: what the bird flocks (src/birds.js, src/flocksim.js) sound like, heard from where each flock is.
//   starlings   a murmuration's wingbeat whoosh as it sweeps past (louder the more birds), a twittering chatter,
//               the roar of hundreds taking off at once
//               and a rushing sweep when a turn or an agitation wave runs through it (frame ev bit 2)
//   geese       honks from the V in rhythm with the wingbeat (2.6 Hz): two or three birds trading calls on the
//               beat, a louder exchange when the lead goose changes (ev bit 1), heard far (160 blocks)
//   crows       caws (ravens: deeper, slower), gulls their cries over the coast, swifts screaming trills
//   songbirds   song from the branches they sit on (a dawn chorus at first light), a flutter when they take off
// Every call is positional (the flock's centre), goes through Audio.voice (node budget, propagation, the 'amb'
// bus) and is rate-limited per flock and per kind, so a thousand birds cost a handful of voices.
import { pooled } from './render.js';
import { renderBirdBuffer } from './aetherplant.js';

const R = Math.random, range = (a, b) => a + R() * (b - a);
const SONG = { forest: ['thrush', 'warbler', 'robin'], birch_forest: ['robin', 'warbler', 'finch'], meadow: ['skylark', 'finch', 'robin'], plains: ['skylark', 'finch', 'dove'], rainforest: ['nightingale', 'warbler'], pine_taiga: ['robin', 'thrush'], dark_forest: ['thrush'] };
// per species: [hear distance, min gap, max gap] (seconds between calls of one flock)
const CALL = { 0: [90, 1.6, 3.2], 1: [160, 2.2, 6], 2: [80, 3.5, 9], 3: [40, 2.5, 7], 4: [90, 4, 11], 5: [70, 5, 13], 7: [90, 6, 14] };

export class FlockSounds {
  constructor() { this.next = new Map(); this.kindNext = {}; this.calls = 0; }
  // flocks: the worker's summaries [slot, id, sp, n, cx, cy, cz, speed, perched, takeoffs, fled, mode]
  tick(game, flocks, env) {
    const A = game.audio; if (!A?.ctx || A.ctx.state !== 'running') return;
    const L = A.L, now = A.now();
    for (const f of flocks) {
      const [, id, sp, n, cx, cy, cz, speed, perched, takeoffs, , , ev] = f, c = CALL[sp];
      if (!c) continue;
      const pos = { x: cx, y: cy, z: cz }, d = Math.hypot(cx - L.x, cy - L.y, cz - L.z);
      if (takeoffs >= 6 && d < 50) this.takeoff(A, pos, sp, takeoffs);   // a flutter or roar when they lift off together
      if (d > c[0]) continue;
      if (ev & 1 && sp === 1 && (this.kindNext.lead ?? 0) <= now) { this.kindNext.lead = now + 4; this.honk(A, pos, n, true); this.next.set(id, now + range(2.5, 4)); continue; }
      if (ev & 2 && sp === 0 && n >= 60 && d < 70 && perched < n * 0.5 && (this.kindNext.sweep ?? 0) <= now) { this.kindNext.sweep = now + range(1.2, 2.2); this.whoosh(A, pos, n, speed * 1.25, d); continue; }
      const due = this.next.get(id) ?? 0;
      if (now < due) continue;
      if ((this.kindNext[sp] ?? 0) > now) continue;   // one call of a kind at a time across flocks
      let gap = range(c[1], c[2]);
      if (sp === 3 && env.dawn) gap *= 0.4;
      this.next.set(id, now + gap); this.kindNext[sp] = now + c[1] * 0.5;
      if (sp === 0) { if (n >= 40 && perched < n * 0.5) this.whoosh(A, pos, n, speed, d); }
      else if (sp === 1) this.honk(A, pos, n);
      else if (sp === 2 || sp === 7) this.caw(A, pos, sp === 7);
      else if (sp === 3) { if (!env.rain) this.song(A, pos, env.biome); }
      else if (sp === 4) this.sampled(A, pos, 'seagull', 0.5, 90, 1);
      else if (sp === 5) this.scream(A, pos, n);
      this.calls++;
    }
    if (this.next.size > 200) for (const [k, t] of this.next) if (t < now - 30) this.next.delete(k);
  }
  sampled(A, pos, species, g, maxD, rate) {
    const buf = pooled(A.ctx, { kind: 'bird', key: species }, 4, (k) => renderBirdBuffer(A.ctx, species, 101 + k * 7919));
    if (!buf) return false;
    const v = A.voice(0, pos, maxD, g, 'amb', { air: true }); if (!v) return true;
    A.sample(v, v.t, buf, { g: 0.9, lp: 8000, rate }); A.done(v); return true;
  }
  // a murmuration sweeping past: band-passed noise beating at the wing rate, swelling and falling
  whoosh(A, pos, n, speed, d) {
    const k = Math.min(1, 0.35 + n / 1500), v = A.voice(0, pos, 90, 0.22 + 0.3 * k, 'amb', { air: true }); if (!v) return;
    const dur = range(1.4, 2.6), f = range(600, 1100) * (0.8 + speed / 40);
    A.noise(v, v.t, { buf: 'pink', type: 'bandpass', f, to: f * 0.55, q: 0.6, dur, att: dur * 0.45, am: [range(14, 22), 0.6], g: 0.55 });
    if (d < 45) A.noise(v, v.t + 0.1, { buf: 'white', type: 'bandpass', f: range(3200, 4200), q: 3, grains: 18 + ((n / 80) | 0), gap: 0.05, g: 0.06 });   // the chatter
    A.done(v);
  }
  takeoff(A, pos, sp, k) {
    const v = A.voice(0, pos, 50, Math.min(0.5, 0.12 + k * 0.01), 'amb'); if (!v) return;
    const big = sp === 2 || sp === 7 || sp === 1;
    A.noise(v, v.t, { buf: 'pink', type: 'bandpass', f: big ? 500 : 1400, q: 0.8, grains: Math.min(40, 6 + k), gap: big ? 0.09 : 0.035, g: 0.4 });
    A.done(v);
  }
  // geese: nasal honks (a sawtooth through a formant) on the wingbeat (2.6 Hz, a call every one or two beats), two or
  // three birds of their own pitch trading calls, a bit loose; a lead change sets off a longer, louder exchange
  honk(A, pos, n, lead) {
    const v = A.voice(0, pos, 160, lead ? 0.42 : 0.34, 'amb', { air: true }); if (!v) return;
    const beat = 1 / 2.6, birds = 1 + Math.min(2, (n / 6) | 0), pitch = [], notes = [];
    for (let b = 0; b < birds; b++) pitch.push(range(280, 410));
    const calls = (lead ? 6 : 2) + ((R() * Math.min(lead ? 6 : 4, 1 + n / 6)) | 0);
    let t = 0;
    for (let k = 0; k < calls; k++) {
      const f = pitch[k % birds] * range(0.97, 1.03);
      notes.push([t, f, f * 0.82, 0.13, 0.8 + R() * 0.2]);
      if (R() < 0.35) notes.push([t + 0.16, f * 1.04, f * 0.86, 0.1, 0.6]);   // the "ah-honk" double
      t += beat * (R() < 0.7 ? 1 : 2) + range(-0.03, 0.03);
    }
    A.seq(v, v.t, { w: 'sawtooth', notes, form: [range(850, 1100), 2.5], g: 0.12 });
    A.done(v);
  }
  caw(A, pos, raven) {
    if (this.sampled(A, pos, 'crow', raven ? 0.5 : 0.42, 90, raven ? 0.72 : 1)) return;
    const v = A.voice(0, pos, 90, 0.3, 'amb', { air: true }); if (!v) return;
    const f = raven ? range(380, 460) : range(560, 700), notes = [], m = 2 + (R() * 3 | 0);
    for (let k = 0; k < m; k++) notes.push([k * (raven ? 0.5 : 0.34), f, f * 0.8, raven ? 0.3 : 0.22, 1]);
    A.seq(v, v.t, { w: 'sawtooth', notes, form: [raven ? 900 : 1300, 3], g: 0.1 });
    A.done(v);
  }
  song(A, pos, biome) {
    const pal = SONG[biome] || ['robin', 'warbler', 'finch'];
    this.sampled(A, { x: pos.x + range(-3, 3), y: pos.y, z: pos.z + range(-3, 3) }, pal[(R() * pal.length) | 0], 0.3, 40, 1);
  }
  // swifts: thin screaming trills from a party racing past
  scream(A, pos, n) {
    const v = A.voice(0, pos, 70, 0.2, 'amb', { air: true }); if (!v) return;
    const parts = 1 + Math.min(2, (n / 15) | 0);
    for (let p = 0; p < parts; p++) {
      const f = range(4800, 6200), notes = [], m = 8 + (R() * 8 | 0);
      for (let k = 0; k < m; k++) notes.push([k * 0.035, f * range(0.95, 1.05), f * 1.12, 0.03, 0.6 + R() * 0.4]);
      A.seq(v, v.t + p * range(0.1, 0.4), { w: 'sine', notes, g: 0.05 });
    }
    A.done(v);
  }
}
