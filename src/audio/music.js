// Generative Symphonic & Piano Score powered by Rust/WASM Aetherplant DSP:
// Composes evolving multi-voice symphonies, Concert Grand Piano arpeggio sequences,
// Lush Symphonic Strings, Celestial Angelic Choirs, Golden Harps, and Heavenly Shimmer Bells.
// Mood by realm, depth, time of day and biome. One phrase/movement at a time, never overlapping;
// a playing jukebox, the deep city, or a lore moment hold it back.
// Every Rust-rendered voice plays through 1 AudioBufferSourceNode (2 Web Audio nodes),
// delivering full orchestral richness strictly inside Emberwild's 63-node budget.

import { renderVoiceBuffer, initAetherWasm } from './aetherplant.js';

const R = Math.random, range = (a, b) => a + R() * (b - a);

// Heavenly concert tunings & modal orchestral palettes per Emberwild mood
const MOODS = {
  day: {
    roots: [174.61, 196.0, 220.0, 261.63], // F3, G3, A3, C4
    scale: [0, 2, 4, 7, 9],
    beat: 0.88,
    rest: [28, 75],
    lead: ['grandPiano', 'heavenlyPiano', 'heavenlyHarp', 'forestFlute'],
    padInst: 'symphonyStrings',
    choirInst: 'celestialChoir',
    pad: 0.58,
    shimmer: 0.42,
    prog: [
      [0, 5, 9, 7],   // I - IV - vi - V (pastoral symphony)
      [0, 7, 9, 5],   // I - V - vi - IV (soaring anthem)
      [0, 4, 5, 7],   // I - iii - IV - V (sunrise ascent)
      [9, 5, 0, 7],   // vi - IV - I - V (nostalgic piano)
    ],
  },
  night: {
    roots: [196.0, 220.0, 164.81],
    scale: [0, 2, 3, 7, 10],
    beat: 1.12,
    rest: [38, 95],
    lead: ['heavenlyPiano', 'grandPiano', 'heavenlyBell'],
    padInst: 'celestialChoir',
    choirInst: 'symphonyStrings',
    pad: 0.62,
    shimmer: 0.55,
    prog: [
      [0, 8, 3, 10],  // i - VI - III - VII (nocturne)
      [0, 5, 3, 7],   // i - iv - III - v
      [0, 10, 8, 7],  // Andalusian twilight descent
    ],
  },
  snow: {
    roots: [261.63, 293.66, 220.0],
    scale: [0, 2, 4, 7, 9],
    beat: 1.02,
    rest: [35, 90],
    lead: ['glimmerCelesta', 'heavenlyBell', 'heavenlyPiano'],
    padInst: 'celestialChoir',
    choirInst: 'symphonyStrings',
    pad: 0.52,
    shimmer: 0.72,
    prog: [
      [0, 7, 9, 5],
      [0, 5, 0, 7],
      [0, 2, 7, 9],
    ],
  },
  magic: {
    roots: [220.0, 246.94, 264.0], // includes 528Hz harmonic root (264Hz)
    scale: [0, 2, 4, 6, 7, 9, 11], // Lydian heavenly mode
    beat: 1.05,
    rest: [30, 80],
    lead: ['heavenlyPiano', 'heavenlyBell', 'heavenlyHarp', 'glimmerCelesta'],
    padInst: 'celestialChoir',
    choirInst: 'symphonyStrings',
    pad: 0.65,
    shimmer: 0.85,
    prog: [
      [0, 2, 7, 0],   // I - II - V - I (Lydian radiance)
      [0, 6, 2, 7],   // I - #IV - II - V (celestial lift)
      [0, 4, 7, 11],  // Maj7#11 shimmer
    ],
  },
  cave: {
    roots: [146.83, 130.81],
    scale: [0, 2, 3, 7, 8],
    beat: 1.32,
    rest: [45, 110],
    lead: ['grandPiano', 'heavenlyBell'],
    padInst: 'symphonyStrings',
    choirInst: 'cathedralOrgan',
    pad: 0.68,
    shimmer: 0.35,
    low: true,
    prog: [
      [0, 8, 5, 7],
      [0, 3, 8, 7],
    ],
  },
  ember: {
    roots: [138.59, 123.47],
    scale: [0, 1, 5, 7, 8], // Phrygian dark epic
    beat: 1.20,
    rest: [40, 100],
    lead: ['emberBrass', 'grandPiano', 'symphonyStrings'],
    padInst: 'emberBrass',
    choirInst: 'cathedralOrgan',
    pad: 0.78,
    shimmer: 0.18,
    low: true,
    prog: [
      [0, 1, 0, 8],
      [0, 5, 1, 0],
    ],
  },
  void: {
    roots: [123.47, 110.0],
    scale: [0, 6, 7, 11, 14],
    beat: 1.48,
    rest: [45, 115],
    lead: ['heavenlyBell', 'voidCrystal', 'glimmerCelesta'],
    padInst: 'voidCrystal',
    choirInst: 'celestialChoir',
    pad: 0.66,
    shimmer: 0.90,
    prog: [
      [0, 6, 0, 11],
      [0, 7, 6, 0],
    ],
  },
};

export const MUSIC_MOODS = Object.keys(MOODS);
const semi = (f, s) => f * Math.pow(2, s / 12);

// Map legacy instrument names to Rust Aetherplant presets
const INST_MAP = {
  piano: 'grandPiano',
  harp: 'heavenlyHarp',
  bell: 'heavenlyBell',
  bowed: 'symphonyStrings',
  choir: 'celestialChoir',
  celesta: 'glimmerCelesta',
  brass: 'emberBrass',
  flute: 'forestFlute',
  organ: 'cathedralOrgan',
};

export class Music {
  constructor(A) {
    this.A = A;
    this.state = 'rest';
    this.next = 1.5; // Begin "Elegy of the Dead King" right upon entering Emberwild!
    this.endAt = 0;
    this.mood = null;
    this.dim = 0;
    this.holdUntil = 0;
    this.gen = 0;
    this.entryPlayed = false;
    this.movementCount = 0; // escalates dread intensity across 10+ minutes of play
    initAetherWasm();
  }

  refine(mood, env) {
    if (env?.deep > 0.15) return 'silent';
    if (env?.dim === 0 && (mood === 'day' || mood === 'night')) {
      if (/^snowy|peaks/.test(env.biome || '')) return mood === 'day' ? 'snow' : 'night';
      if (/gloam|elder|veil/.test(env.biome || '')) return 'magic';
    }
    return MOODS[mood] ? mood : 'day';
  }

  hold(sec) {
    const now = this.A.now();
    this.holdUntil = Math.max(this.holdUntil, now + sec);
    if (this.state === 'play') this.stop();
  }

  stop() {
    const A = this.A, now = A.now();
    this.gen++;
    A.cancel('music');
    if (A.musicFade) {
      A.musicFade.gain.setTargetAtTime(0.0001, now, 0.6);
      A.musicFade.gain.setTargetAtTime(1, now + 4, 0.1);
    }
    this.state = 'rest';
    this.next = range(25, 60);
  }

  tick(dt, mood, env) {
    const A = this.A;
    if (!A.ctx) return;
    const now = A.now(), m = this.refine(mood, env), dim = env?.dim ?? 0;
    if (this.state === 'play') {
      if (dim !== this.dim || m === 'silent' || A.jukeboxUntil > now) this.stop();
      else if (now > this.endAt) {
        this.state = 'rest';
        const r = MOODS[this.mood]?.rest || [35, 85];
        this.next = range(r[0], r[1]);
      }
      return;
    }
    this.next -= dt;
    if (this.next > 0 || m === 'silent' || A.jukeboxUntil > now || this.holdUntil > now) return;
    this.dim = dim;
    this.phrase(m);
  }

  /**
   * Compose a lush 4-to-8 bar Symphonic Movement + Concert Grand Piano Sequence.
   * Layers:
   *  1. Symphonic String / Celestial Choir harmonic pad swells
   *  2. Flowing Concert Grand Piano left-hand arpeggio sequence (root -> fifth -> octave -> tenth)
   *  3. Expressive melodic motif (with variation & soaring octave climax)
   *  4. Heavenly Shimmer Bell / Celesta sparkling overtones on phrase crests
   */
  phrase(m) {
    const A = this.A, M = MOODS[m] || MOODS.day;
    this.mood = m;
    this.state = 'play';
    const gen = ++this.gen;
    const t0 = A.now() + 0.4;
    // On first world entry, play the slow dark-moll "Elegy of the Dead King" opening (C#m7 -> Dmaj7 -> Bm7b5 -> G#7b9)
    // and escalate dread intensity across successive movements (10+ min arc) ending in a long 60s+ reverb swell rest!
    const isEntry = !this.entryPlayed;
    this.entryPlayed = true;
    const dread = Math.min(1, this.movementCount / 12); // ramps 0 -> 1 over ~10+ minutes
    this.movementCount = (this.movementCount + 1) % 14;
    const beat = isEntry ? 1.28 : M.beat * range(0.94, 1.06);
    const root = isEntry ? 138.59 : M.roots[(R() * M.roots.length) | 0]; // C#3 for Elegy of the Dead King
    const prog = isEntry ? [0, 1, 10, 7] : M.prog[(R() * M.prog.length) | 0];
    const bars = isEntry ? 8 : Math.min(prog.length * (R() < 0.65 ? 2 : 1), 8);
    const lead = isEntry ? 'grandPiano' : (dread > 0.72 ? 'emberBrass' : M.lead[(R() * M.lead.length) | 0]);
    const sc = isEntry ? [0, 1, 3, 5, 7, 8, 10] : M.scale;
    const deg = (i) => {
      const o = Math.floor(i / sc.length);
      return sc[((i % sc.length) + sc.length) % sc.length] + 12 * o;
    };

    // Compose a lyrical, memorable 4-beat motif
    const motif = [];
    let d = sc.length + ((R() * 3) | 0);
    for (let b = 0; b < 4;) {
      const len = [1, 1, 1.5, 0.5, 2][(R() * 5) | 0];
      motif.push([b, d, len]);
      b += len;
      d += [-2, -1, -1, 1, 1, 2, 0][(R() * 7) | 0];
      d = Math.max(2, Math.min(sc.length * 2 + 2, d));
    }

    // Choose piano arpeggio pattern for this movement
    const arpPattern = [
      [0, 7, 12, 16],  // classic Romantic piano arpeggio (1-5-8-10)
      [0, 7, 12, 14],  // nostalgic add9 piano roll (1-5-8-9)
      [0, 4, 7, 12],   // warm triad bloom
      [0, 12, 7, 16],  // open symphonic harp/piano spread
    ][(R() * 4) | 0];

    for (let bar = 0; bar < bars; bar++) {
      const tb = t0 + bar * 4 * beat;
      const chord = prog[bar % prog.length];
      const cr = semi(root, chord);
      const third = sc.includes((chord + 4) % 12) ? 4 : sc.includes((chord + 3) % 12) ? 3 : 2;
      const crescendo = 0.85 + 0.25 * Math.sin((bar / Math.max(1, bars - 1)) * Math.PI);

      // 1. Symphonic String / Celestial Choir Swell
      A.later(tb, (t) => {
        if (gen === this.gen) {
          this.pad(t, cr / 2, 4 * beat + 1.4, M.pad * crescendo, third, bar >= bars / 2 ? M.choirInst : M.padInst);
        }
      }, 'music');

      // 2. Flowing Concert Grand Piano Arpeggio Sequence (left hand)
      const pianoInst = M.shimmer > 0.55 ? 'heavenlyPiano' : 'grandPiano';
      arpPattern.forEach((iv, idx) => {
        const adj = iv === 16 && third === 3 ? 15 : iv === 4 && third === 3 ? 3 : iv;
        const tp = tb + idx * beat * 0.5 + range(-0.015, 0.02);
        const vel = (idx === 0 ? 0.14 : 0.085) * crescendo;
        A.later(tp, (t) => {
          if (gen === this.gen) this.note(pianoInst, t, semi(cr / 2, adj), vel, 3.2 - idx * 0.25);
        }, 'music');
      });

      // 3. Final cadence: heavenly resolving chord + bell shimmer
      if (bar === bars - 1) {
        const topF = semi(root, chord + (deg(sc.length) % 12) + 12);
        A.later(tb + beat * 0.04, (t) => {
          if (gen === this.gen) this.note(lead, t, topF, 0.12, 5.2);
        }, 'music');
        if (M.shimmer > 0.3) {
          A.later(tb + beat * 0.5, (t) => {
            if (gen === this.gen) this.note('heavenlyBell', t, topF * 2, 0.065 * M.shimmer, 4.5);
          }, 'music');
        }
        continue;
      }

      // 4. Expressive Melodic Motif (right hand / orchestral lead)
      const play = bar % 2 === 0
        ? motif
        : motif.map(([b, dd, l], i) => [b, dd + (i === motif.length - 1 ? (R() < 0.5 ? 1 : -1) : 0), l]);
      for (const [b, dd, l] of play) {
        if (R() < (bar % 2 ? 0.32 : 0.16)) continue;
        const octLift = bar >= bars / 2 && R() < 0.22 ? 12 : 0;
        const f = semi(root, deg(dd) + octLift);
        const t = tb + b * beat + range(-0.025, 0.035);
        const vel = (0.095 + R() * 0.045) * crescendo;
        A.later(t, (tt) => {
          if (gen === this.gen) this.note(lead, tt, f, vel, Math.max(1.4, l * beat * 2.1));
        }, 'music');
      }

      // 5. Occasional Heavenly Frequency Sparkle (octave/fifth celesta/bell on phrase crests)
      if (M.shimmer > 0.45 && bar % 2 === 1 && R() < 0.65) {
        const sf = semi(cr, 19); // octave + fifth (heavenly twelfth)
        A.later(tb + beat * 2.5, (t) => {
          if (gen === this.gen) this.note('glimmerCelesta', t, sf, 0.055 * M.shimmer, 3.4);
        }, 'music');
      }
    }

    this.endAt = t0 + bars * 4 * beat + 5.5;
  }

  // Trigger a single orchestral / piano / heavenly instrument note on the music bus.
  // Uses Rust/WASM Aetherplant DSP (1 AudioBufferSourceNode = 2 nodes!) when available,
  // with a clean Web Audio fallback when WASM hasn't initialized yet.
  note(inst, t, f, vel, dur) {
    const A = this.A;
    const v = A.voice(1, null, 0, vel, 'music', { at: t });
    if (!v) return;
    const presetKey = INST_MAP[inst] || inst;
    const buf = renderVoiceBuffer(A.ctx, presetKey, f, Math.min(dur, 4.5), 0.85);
    if (buf) {
      A.sample(v, v.t, buf, { g: 1.15 });
      A.done(v);
      return;
    }
    // Lightweight Web Audio fallback
    if (inst === 'bell' || inst === 'heavenlyBell') A.ring(v, v.t, { f: f * 2, ratios: [1, 2, 3.01, 4.17], dur: dur * 1.2, g: 0.9 });
    else if (inst === 'harp' || inst === 'heavenlyHarp') { A.osc(v, v.t, { f, dur: dur * 0.8, w: 'triangle', g: 1, env: 'perc', att: 0.003 }); A.osc(v, v.t, { f: f * 2, dur: dur * 0.3, w: 'sine', g: 0.2, env: 'perc' }); }
    else if (inst === 'bowed' || inst === 'symphonyStrings') A.osc(v, v.t, { f, dur, w: 'sawtooth', lp: 900, vib: [5, f * 0.006], att: dur * 0.3, g: 0.5, env: 'hold' });
    else { A.osc(v, v.t, { f, dur, w: 'triangle', g: 1, env: 'perc', att: 0.004 }); A.osc(v, v.t, { f: f * 2.001, dur: dur * 0.4, w: 'sine', g: 0.22, env: 'perc', att: 0.003 }); }
    A.done(v);
  }

  pad(t, f, dur, vel, third = 4, presetKey = 'symphonyStrings') {
    const A = this.A;
    const v = A.voice(1, null, 0, vel * 0.11, 'music', { at: t });
    if (!v) return;
    const bufRoot = renderVoiceBuffer(A.ctx, presetKey, f, Math.min(dur, 5.0), 0.82);
    if (bufRoot) {
      A.sample(v, v.t, bufRoot, { g: 0.95 });
      const bufFifth = renderVoiceBuffer(A.ctx, presetKey, semi(f, 7), Math.min(dur - 0.25, 4.8), 0.72);
      if (bufFifth) A.sample(v, v.t + 0.25, bufFifth, { g: 0.72 });
      A.done(v);
      return;
    }
    A.osc(v, v.t, { f, dur, w: 'sawtooth', lp: 650, att: dur * 0.4, g: 0.6, env: 'hold' });
    A.osc(v, v.t + 0.3, { f: semi(f, 7 + (third === 2 ? 0 : 0)), dur: dur - 0.3, w: 'sine', att: dur * 0.4, g: 0.45, env: 'hold' });
    A.done(v);
  }
}
