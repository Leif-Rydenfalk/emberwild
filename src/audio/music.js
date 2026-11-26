// Generative score: sparse, nostalgic phrases (soft piano, harp plucks, bells, a low pad) with long silences
// between them. Mood by realm, depth, time of day and biome. One phrase at a time, never overlapping itself;
// a playing jukebox, the deep city or a lore moment hold it back. Notes are created just before they sound
// (the engine's scheduler), so a phrase never allocates all its nodes at once.
const R = Math.random, range = (a, b) => a + R() * (b - a);
const MOODS = {
  day:   { roots: [174.6, 196, 220, 261.6], scale: [0, 2, 4, 7, 9], beat: 0.95, rest: [70, 160], lead: ['piano', 'piano', 'harp'], pad: 0.5, prog: [[0, 5, 9, 7], [0, 7, 9, 5], [0, 4, 5, 0], [0, 9, 5, 7]] },
  night: { roots: [196, 220, 164.8], scale: [0, 2, 3, 7, 10], beat: 1.2, rest: [100, 220], lead: ['piano', 'bell'], pad: 0.6, prog: [[0, 8, 3, 10], [0, 5, 3, 7], [0, 10, 8, 7]] },
  snow:  { roots: [261.6, 293.7], scale: [0, 2, 4, 7, 9], beat: 1.1, rest: [90, 200], lead: ['bell', 'piano'], pad: 0.45, prog: [[0, 7, 9, 5], [0, 5, 0, 7]] },
  magic: { roots: [220, 246.9], scale: [0, 2, 4, 6, 7, 9, 11], beat: 1.15, rest: [80, 180], lead: ['bell', 'harp'], pad: 0.55, prog: [[0, 2, 7, 0], [0, 6, 2, 0]] },
  cave:  { roots: [146.8, 130.8], scale: [0, 2, 3, 7, 8], beat: 1.4, rest: [90, 200], lead: ['piano'], pad: 0.7, low: true, prog: [[0, 8, 5, 7], [0, 3, 8, 7]] },
  ember: { roots: [138.6, 123.5], scale: [0, 1, 5, 7, 8], beat: 1.3, rest: [80, 180], lead: ['bowed', 'piano'], pad: 0.8, low: true, prog: [[0, 1, 0, 8], [0, 5, 1, 0]] },
  void:  { roots: [123.5, 110], scale: [0, 6, 7, 11, 14], beat: 1.6, rest: [100, 220], lead: ['bell'], pad: 0.6, prog: [[0, 6, 0, 11], [0, 7, 6, 0]] },
};
export const MUSIC_MOODS = Object.keys(MOODS);
const semi = (f, s) => f * Math.pow(2, s / 12);

export class Music {
  constructor(A) { this.A = A; this.state = 'rest'; this.next = range(25, 50); this.endAt = 0; this.mood = null; this.dim = 0; this.holdUntil = 0; this.gen = 0; }
  refine(mood, env) {
    if (env?.deep > 0.15) return 'silent';
    if (env?.dim === 0 && (mood === 'day' || mood === 'night')) {
      if (/^snowy|peaks/.test(env.biome || '')) return mood === 'day' ? 'snow' : 'night';
      if (/gloam|elder|veil/.test(env.biome || '')) return 'magic';
    }
    return MOODS[mood] ? mood : 'day';
  }
  hold(sec) { const now = this.A.now(); this.holdUntil = Math.max(this.holdUntil, now + sec); if (this.state === 'play') this.stop(); }
  stop() {
    const A = this.A, now = A.now();
    this.gen++; A.cancel('music');
    if (A.musicFade) { A.musicFade.gain.setTargetAtTime(0.0001, now, 0.6); A.musicFade.gain.setTargetAtTime(1, now + 4, 0.1); }
    this.state = 'rest'; this.next = range(40, 90);
  }
  tick(dt, mood, env) {
    const A = this.A; if (!A.ctx) return;
    const now = A.now(), m = this.refine(mood, env), dim = env?.dim ?? 0;
    if (this.state === 'play') {
      if (dim !== this.dim || m === 'silent' || A.jukeboxUntil > now) this.stop();
      else if (now > this.endAt) { this.state = 'rest'; const r = MOODS[this.mood]?.rest || [80, 180]; this.next = range(r[0], r[1]); }
      return;
    }
    this.next -= dt;
    if (this.next > 0 || m === 'silent' || A.jukeboxUntil > now || this.holdUntil > now) return;
    this.dim = dim; this.phrase(m);
  }
  phrase(m) {
    const A = this.A, M = MOODS[m]; this.mood = m; this.state = 'play';
    const gen = ++this.gen, t0 = A.now() + 0.5, beat = M.beat * range(0.92, 1.08);
    const root = M.roots[(R() * M.roots.length) | 0] * (M.low ? 1 : 1), prog = M.prog[(R() * M.prog.length) | 0];
    const bars = Math.min(prog.length * (R() < 0.5 ? 2 : 1), 8), lead = M.lead[(R() * M.lead.length) | 0];
    const sc = M.scale, deg = (i) => { const o = Math.floor(i / sc.length); return sc[((i % sc.length) + sc.length) % sc.length] + 12 * o; };
    // a short motif, repeated with small changes: memorable rather than random
    const motif = []; let d = sc.length + ((R() * 3) | 0);
    for (let b = 0; b < 4 + ((R() * 3) | 0); b += 0) { const len = [1, 1, 2, 1.5, 0.5][(R() * 5) | 0]; motif.push([b, d, len]); b += len; d += [-2, -1, -1, 1, 1, 2, 0][(R() * 7) | 0]; d = Math.max(2, Math.min(sc.length * 2 + 2, d)); if (b >= 4) break; }
    for (let bar = 0; bar < bars; bar++) {
      const tb = t0 + bar * 4 * beat, chord = prog[bar % prog.length], cr = semi(root, chord);
      const third = sc.includes((chord + 4) % 12) ? 4 : sc.includes((chord + 3) % 12) ? 3 : 2;
      A.later(tb, (t) => { if (gen === this.gen) this.pad(t, cr / 2, 4 * beat + 1.5, M.pad, third); }, 'music');
      if (R() < 0.8) A.later(tb, (t) => { if (gen === this.gen) this.note('piano', t, cr / 2, 0.11, 3.5); }, 'music');
      const play = bar % 2 === 0 ? motif : motif.map(([b, dd, l], i) => [b, dd + (i === motif.length - 1 ? (R() < 0.5 ? 1 : -1) : 0), l]);
      if (bar === bars - 1) { A.later(tb + beat * 0.02, (t) => { if (gen === this.gen) this.note(lead, t, semi(root, chord + deg(sc.length) % 12 + 12), 0.1, 5); }, 'music'); continue; }
      for (const [b, dd, l] of play) {
        if (R() < (bar % 2 ? 0.45 : 0.25)) continue;
        const f = semi(root, deg(dd) + (M.low ? 0 : 0)), t = tb + b * beat + range(-0.03, 0.05);
        A.later(t, (tt) => { if (gen === this.gen) this.note(lead, tt, f, 0.09 + R() * 0.04, Math.max(1.2, l * beat * 2)); }, 'music');
      }
    }
    this.endAt = t0 + bars * 4 * beat + 5;
  }
  // instruments (all on the music bus)
  note(inst, t, f, vel, dur) {
    const A = this.A, v = A.voice(1, null, 0, vel, 'music', { at: t }); if (!v) return;
    if (inst === 'bell') A.ring(v, v.t, { f: f * 2, ratios: [1, 2, 3.01, 4.17], dur: dur * 1.2, g: 0.9 });
    else if (inst === 'harp') { A.osc(v, v.t, { f, dur: dur * 0.8, w: 'triangle', g: 1, env: 'perc', att: 0.003 }); A.osc(v, v.t, { f: f * 2, dur: dur * 0.3, w: 'sine', g: 0.2, env: 'perc' }); }
    else if (inst === 'bowed') A.osc(v, v.t, { f, dur, w: 'sawtooth', lp: 900, vib: [5, f * 0.006], att: dur * 0.3, g: 0.5, env: 'hold' });
    else { A.osc(v, v.t, { f, dur, w: 'triangle', g: 1, env: 'perc', att: 0.004 }); A.osc(v, v.t, { f: f * 2.001, dur: dur * 0.4, w: 'sine', g: 0.22, env: 'perc', att: 0.003 }); }
    A.done(v);
  }
  pad(t, f, dur, vel, third = 4) {
    const A = this.A, v = A.voice(1, null, 0, vel * 0.09, 'music', { at: t }); if (!v) return;
    A.osc(v, v.t, { f, dur, w: 'sawtooth', lp: 650, att: dur * 0.4, g: 0.6, env: 'hold' });
    A.osc(v, v.t + 0.3, { f: semi(f, 7 + (third === 2 ? 0 : 0)), dur: dur - 0.3, w: 'sine', att: dur * 0.4, g: 0.45, env: 'hold' });
    A.done(v);
  }
}
