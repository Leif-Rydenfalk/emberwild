// Every sound is synthesized with Web Audio: material footsteps/digging, mobs, combat, portals,
// and a generative ambient soundtrack. No audio files.
const MAT = {
  stone: { f: 900, q: 1.2, dur: 0.09, hp: 300, tone: 0 }, wood: { f: 420, q: 4, dur: 0.11, hp: 120, tone: 180 },
  grass: { f: 2400, q: 0.7, dur: 0.1, hp: 900, tone: 0 }, gravel: { f: 1400, q: 0.8, dur: 0.14, hp: 400, tone: 0, grains: 4 },
  sand: { f: 3800, q: 0.5, dur: 0.12, hp: 1500, tone: 0 }, glass: { f: 3000, q: 8, dur: 0.18, hp: 1500, tone: 2400 },
  wool: { f: 500, q: 0.5, dur: 0.12, hp: 80, tone: 0 }, snow: { f: 2600, q: 0.4, dur: 0.14, hp: 1200, tone: 0 },
};

export class Audio {
  constructor() { this.ctx = null; this.vol = 0.7; this.musicVol = 0.35; this.musicNext = 4; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain(); this.master.gain.value = this.vol; this.master.connect(this.ctx.destination);
    this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = this.musicVol;
    const verb = this.ctx.createConvolver(); verb.buffer = this.impulse(2.8);
    const wet = this.ctx.createGain(); wet.gain.value = 0.5;
    this.musicBus.connect(this.master); this.musicBus.connect(verb); verb.connect(wet); wet.connect(this.master);
    this.sfxVerb = this.ctx.createGain(); this.sfxVerb.gain.value = 0; this.sfxVerb.connect(verb);
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  setMusic(v) { this.musicVol = v; if (this.musicBus) this.musicBus.gain.value = v; }
  impulse(sec) {
    const n = this.ctx.sampleRate * sec, b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.5); }
    return b;
  }
  env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  noise(t, { f, q, dur, hp }, vol, pitch = 1, dest) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = pitch;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * pitch; bp.Q.value = q;
    const h = this.ctx.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = hp;
    const g = this.ctx.createGain(); this.env(g, t, 0.004, vol, dur);
    s.connect(bp); bp.connect(h); h.connect(g); g.connect(dest || this.master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  tone(t, freq, dur, vol, type = 'sine', slide = 0, dest) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = this.ctx.createGain(); this.env(g, t, 0.005, vol, dur);
    o.connect(g); g.connect(dest || this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  material(kind, vol, pitch) {
    if (!this.ctx) return;
    const m = MAT[kind] || MAT.stone, t = this.ctx.currentTime, p = pitch * (0.9 + Math.random() * 0.2);
    for (let k = 0; k < (m.grains || 1); k++) this.noise(t + k * 0.025, m, vol / (m.grains ? 1.5 : 1), p);
    if (m.tone) this.tone(t, m.tone * p, m.dur * 1.3, vol * 0.25, 'triangle', 0.7);
  }
  step(kind) { this.material(kind, 0.12, 1); }
  dig(kind) { this.material(kind, 0.2, 0.75); }
  brk(kind) { this.material(kind, 0.35, 0.6); setTimeout(() => this.material(kind, 0.25, 0.8), 40); }
  place(kind) { this.material(kind, 0.3, 0.85); }
  play(name, x) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, R = Math.random;
    switch (name) {
      case 'click': this.tone(t, 900, 0.04, 0.15, 'square'); break;
      case 'pop': this.tone(t, 500 + R() * 300, 0.07, 0.18, 'sine', 2.2); break;
      case 'hurt': this.tone(t, 260, 0.18, 0.35, 'sawtooth', 0.5); this.noise(t, MAT.wool, 0.3, 0.6); break;
      case 'hit': this.noise(t, MAT.wool, 0.4, 0.7); this.tone(t, 160, 0.1, 0.3, 'square', 0.6); break;
      case 'crit': this.noise(t, MAT.glass, 0.25, 1.3); this.tone(t, 1200, 0.1, 0.15, 'triangle', 1.6); break;
      case 'xp': this.tone(t, 1400 + R() * 600, 0.12, 0.12, 'sine', 1.3); break;
      case 'level': [523, 659, 784, 1046].forEach((f, i) => this.tone(t + i * 0.08, f, 0.35, 0.15, 'triangle')); break;
      case 'eat': for (let i = 0; i < 3; i++) this.noise(t + i * 0.09, MAT.gravel, 0.25, 1.2 + R() * 0.3); break;
      case 'burp': this.tone(t, 140, 0.25, 0.25, 'sawtooth', 0.6); break;
      case 'splash': this.noise(t, { f: 1200, q: 0.3, dur: 0.5, hp: 200 }, 0.4, 1); break;
      case 'swim': this.noise(t, { f: 900, q: 0.6, dur: 0.25, hp: 200 }, 0.15, 1); break;
      case 'door': this.tone(t, 180, 0.12, 0.3, 'square', 0.7); this.noise(t, MAT.wood, 0.3, 0.6); break;
      case 'bow': this.tone(t, 300, 0.2, 0.2, 'triangle', 2.5); this.noise(t, MAT.sand, 0.2, 0.6); break;
      case 'arrowhit': this.noise(t, MAT.wood, 0.25, 1.4); break;
      case 'explode': {
        this.noise(t, { f: 300, q: 0.3, dur: 1.6, hp: 20 }, 0.9, 0.4); this.tone(t, 70, 1.2, 0.6, 'sine', 0.4);
        break;
      }
      case 'fuse': this.noise(t, { f: 5000, q: 0.3, dur: 1.2, hp: 3000 }, 0.25, 1); break;
      case 'portal': this.tone(t, 110, 2.5, 0.12, 'sawtooth', 2); this.tone(t, 165, 2.5, 0.1, 'sine', 1.5); break;
      case 'travel': this.tone(t, 220, 1.5, 0.25, 'sine', 4); this.noise(t, { f: 2000, q: 1, dur: 1.5, hp: 500 }, 0.3, 1); break;
      case 'ignite': this.noise(t, { f: 3000, q: 2, dur: 0.15, hp: 1000 }, 0.4, 1); this.tone(t + 0.05, 600, 0.8, 0.15, 'sine', 0.3); break;
      case 'enchant': [784, 988, 1175, 1568, 1976].forEach((f, i) => this.tone(t + i * 0.06, f, 0.6, 0.08, 'sine')); break;
      case 'chapter': [262, 330, 392, 523, 659].forEach((f, i) => this.tone(t + i * 0.18, f, 1.6, 0.12, 'triangle', 1, this.musicBus)); break;
      case 'chest': this.tone(t, 220, 0.25, 0.2, 'triangle', 1.4); this.noise(t, MAT.wood, 0.2, 0.5); break;
      case 'kiln': this.noise(t, { f: 600, q: 0.5, dur: 0.4, hp: 100 }, 0.12, 1); break;
      case 'shoot': this.tone(t, 500, 0.3, 0.2, 'sawtooth', 0.3); this.noise(t, { f: 1500, q: 0.5, dur: 0.3, hp: 400 }, 0.2, 1); break;
      case 'boss': this.tone(t, 55, 3, 0.4, 'sawtooth', 0.8); this.tone(t, 82, 3, 0.3, 'sine', 0.7); break;
      case 'teleport': this.tone(t, 800, 0.3, 0.2, 'sine', 0.2); this.tone(t, 300, 0.3, 0.2, 'sine', 3); break;
    }
  }
  mob(type, kind = 'idle', dist = 4) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.max(0, 0.35 * (1 - dist / 24));
    if (v <= 0.01) return;
    const R = Math.random;
    const voice = {
      woolback: () => { this.tone(t, 340 + R() * 40, 0.5, v, 'sawtooth', 0.9); this.tone(t, 680, 0.5, v * 0.3, 'sine', 0.92); },
      snoutling: () => { for (let i = 0; i < 2; i++) this.tone(t + i * 0.12, 220 + R() * 60, 0.1, v, 'square', 0.7); },
      cluckling: () => { for (let i = 0; i < 3; i++) this.tone(t + i * 0.07, 1100 + R() * 300, 0.05, v * 0.6, 'square', 1.4); },
      mirewalker: () => { this.tone(t, 90 + R() * 20, 0.9, v, 'sawtooth', 0.7); this.tone(t, 135, 0.9, v * 0.5, 'sawtooth', 0.75); },
      bone_archer: () => { for (let i = 0; i < 4; i++) this.noise(t + i * 0.05, MAT.wood, v * 0.7, 1.6); },
      crawler: () => { this.noise(t, { f: 2500, q: 3, dur: 0.4, hp: 1000 }, v, 1); },
      bloomer: () => { this.noise(t, { f: 4000, q: 0.5, dur: 0.6, hp: 2000 }, v * 0.6, 1); },
      cinder_imp: () => { this.tone(t, 600 + R() * 200, 0.4, v, 'triangle', 1.8); },
      magma_blob: () => { this.noise(t, { f: 300, q: 2, dur: 0.2, hp: 50 }, v, 0.8); },
      voidling: () => { this.tone(t, 180, 0.7, v, 'sine', 3); this.tone(t, 184, 0.7, v, 'sine', 0.33); },
      hollow_warden: () => { this.tone(t, 50, 2, v * 1.6, 'sawtooth', 0.6); this.tone(t, 75, 2, v, 'square', 0.6); },
    }[type];
    if (!voice) return;
    if (kind === 'hurt') { this.tone(t, 300, 0.15, v, 'square', 0.5); return; }
    if (kind === 'death') { this.tone(t, 200, 0.6, v, 'sawtooth', 0.25); return; }
    voice();
  }
  // generative soundtrack: soft pad chords and pentatonic plucks, mood per realm
  tickMusic(dt, mood) {
    if (!this.ctx) return;
    this.musicNext -= dt;
    if (this.musicNext > 0) return;
    this.musicNext = 40 + Math.random() * 60;
    const t = this.ctx.currentTime + 0.1;
    const roots = { day: [261.6, 293.7, 349.2, 392], night: [220, 246.9, 196, 174.6], ember: [146.8, 155.6, 130.8], void: [110, 116.5, 103.8], cave: [196, 207.7, 185] }[mood] || [261.6];
    const scale = mood === 'ember' || mood === 'void' ? [1, 1.2, 1.335, 1.5, 1.6] : [1, 1.125, 1.25, 1.5, 1.667];
    const bars = 6 + (Math.random() * 6) | 0;
    for (let b = 0; b < bars; b++) {
      const root = roots[(b + (Math.random() * 2 | 0)) % roots.length], tb = t + b * 3.2;
      for (const m of [1, 1.5, 2.5]) this.pad(tb, root * m / 2, 3.8, 0.035);
      for (let n = 0; n < 3; n++) if (Math.random() < 0.7) this.pluck(tb + n * 1.06 + Math.random() * 0.2, root * scale[(Math.random() * 5) | 0] * (Math.random() < 0.4 ? 2 : 1), 0.06);
    }
  }
  pad(t, f, dur, v) {
    const o = this.ctx.createOscillator(), o2 = this.ctx.createOscillator(), g = this.ctx.createGain(), lp = this.ctx.createBiquadFilter();
    o.type = 'sawtooth'; o2.type = 'sine'; o.frequency.value = f; o2.frequency.value = f * 1.003;
    lp.type = 'lowpass'; lp.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + dur * 0.4); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(this.musicBus);
    o.start(t); o2.start(t); o.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
  }
  pluck(t, f, v) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 2.3);
  }
}
