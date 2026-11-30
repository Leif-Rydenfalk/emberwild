// Recorded CC0 samples (assets/sfx, see LICENSES.md there): a lazy bank loaded by category, picked at random
// per play (never the same file twice in a row), with +-4 % pitch and +-2 dB of variation. Until a category
// has loaded (or when files are unavailable), callers fall back to the soft synthesis.
export const SAMPLE_BASE = globalThis.EW_SFX_BASE ?? '/assets/sfx/';
const EAGER = ['steps', 'blocks', 'ui', 'items', 'water'];

// material family -> action -> layers [sample, rate, gain]
export const MATERIAL_SAMPLES = {
  stone:      { step: [['step_stone', 1, 1]], dig: [['dig_stone', 1, 0.8]], break: [['dig_stone', 0.85, 1], ['step_gravel', 1, 0.5]], place: [['place_stone', 1, 0.9]] },
  duskstone:  { step: [['step_stone', 0.88, 1]], dig: [['dig_stone', 0.85, 0.85]], break: [['dig_stone', 0.75, 1], ['step_gravel', 0.85, 0.5]], place: [['place_stone', 0.85, 0.9]] },
  cinder:     { step: [['step_gravel', 1.1, 0.8]], dig: [['dig_stone', 1.1, 0.8]], break: [['dig_stone', 1, 1], ['step_gravel', 1.1, 0.6]], place: [['place_stone', 1.05, 0.9]] },
  brick:      { step: [['step_stone', 1.08, 1]], dig: [['dig_stone', 1.12, 0.8]], break: [['dig_stone', 1.05, 1], ['step_gravel', 1.1, 0.4]], place: [['place_stone', 1.1, 0.9]] },
  wood:       { step: [['step_wood', 0.92, 1]], dig: [['dig_wood', 0.9, 0.9]], break: [['break_wood', 0.95, 0.9]], place: [['place_wood', 0.92, 0.9]] },
  planks:     { step: [['step_wood', 1, 1]], dig: [['dig_wood', 1, 0.9]], break: [['break_wood', 1, 0.9]], place: [['place_wood', 1, 0.9]] },
  bamboo:     { step: [['step_wood', 1.2, 0.8]], dig: [['dig_wood', 1.25, 0.8]], break: [['break_wood', 1.2, 0.8]], place: [['place_wood', 1.2, 0.8]] },
  leaves:     { step: [['step_leaves', 1, 0.8]], dig: [['step_leaves', 1.15, 0.9]], break: [['step_leaves', 0.95, 1], ['dig_soft', 1.2, 0.4]], place: [['step_leaves', 1.05, 0.9]] },
  grass:      { step: [['step_grass', 1, 1]], dig: [['step_grass', 1.1, 1], ['dig_soft', 1.1, 0.35]], break: [['step_grass', 0.92, 1], ['dig_soft', 1, 0.5]], place: [['step_grass', 1.05, 1]] },
  plant:      { step: [['step_grass', 1.2, 0.5]], dig: [['step_leaves', 1.3, 0.6]], break: [['step_leaves', 1.25, 0.8]], place: [['step_grass', 1.25, 0.6]] },
  dirt:       { step: [['step_dirt', 1, 1]], dig: [['dig_soft', 0.9, 0.8], ['step_dirt', 1.05, 0.6]], break: [['break_soft', 1.05, 0.6], ['step_dirt', 1, 0.7], ['step_gravel', 1, 0.35]], place: [['dig_soft', 1.05, 0.8], ['step_dirt', 1.05, 0.4]] },   // a crunch, not a thump
  gravel:     { step: [['step_gravel', 1, 1]], dig: [['step_gravel', 1.1, 0.5]], break: [['step_gravel', 0.95, 0.55], ['dig_soft', 1, 0.3]], place: [['step_gravel', 1, 0.55]] },   // a dense crunch peaks hot: under the others
  sand:       { step: [['step_sand', 1, 1]], dig: [['step_sand', 1.1, 0.55]], break: [['step_sand', 0.95, 0.6], ['dig_soft', 1.15, 0.25]], place: [['step_sand', 1.05, 0.55]] },   // a hiss, not a blast
  snow:       { step: [['step_snow', 1, 1]], dig: [['step_snow', 1.1, 1]], break: [['step_snow', 0.9, 1], ['dig_soft', 1.2, 0.4]], place: [['step_snow', 1.05, 1]] },
  ice:        { step: [['step_ice', 1.05, 0.9]], dig: [['dig_glass', 0.8, 0.7]], break: [['break_glass', 0.85, 0.8]], place: [['dig_glass', 0.9, 0.7]] },
  glass:      { step: [['step_stone', 1.12, 0.8], ['dig_glass', 1.2, 0.2]], dig: [['dig_glass', 1, 0.8]], break: [['break_glass', 1, 0.9]], place: [['dig_glass', 1.05, 0.8]] },
  wool:       { step: [['step_wool', 1, 1]], dig: [['step_wool', 1.1, 1]], break: [['step_wool', 0.9, 1], ['dig_soft', 1.2, 0.4]], place: [['step_wool', 1, 1]] },
  metal:      { step: [['step_stone', 1.05, 0.9], ['dig_metal', 1.4, 0.12]], dig: [['dig_metal', 1, 0.7]], break: [['break_metal', 1, 0.7]], place: [['place_metal', 1, 0.8]] },
  crystal:    { step: [['step_stone', 1.1, 0.8], ['crystal', 1.5, 0.1]], dig: [['crystal', 1.2, 0.6]], break: [['break_glass', 1.1, 0.7], ['crystal', 1, 0.45]], place: [['crystal', 1.1, 0.6]] },
  bone:       { step: [['step_wood', 1.3, 0.8]], dig: [['dig_wood', 1.4, 0.8]], break: [['break_wood', 1.4, 0.8]], place: [['place_wood', 1.35, 0.8]] },
  mud:        { step: [['step_mud', 1, 1]], dig: [['step_mud', 1.1, 1]], break: [['step_mud', 0.9, 1], ['slime', 1, 0.4]], place: [['step_mud', 1, 1]] },
  moss:       { step: [['step_wool', 0.9, 0.9]], dig: [['dig_soft', 1.1, 0.8]], break: [['break_soft', 1.05, 0.8]], place: [['step_wool', 0.95, 1]] },
  fungal:     { step: [['step_mud', 1.15, 0.7]], dig: [['slime', 1.2, 0.5]], break: [['slime', 1, 0.7]], place: [['step_mud', 1.1, 0.8]] },
  soulsilt:   { step: [['step_sand', 0.85, 1]], dig: [['step_sand', 0.9, 1]], break: [['step_sand', 0.8, 1], ['dig_soft', 0.9, 0.4]], place: [['step_sand', 0.9, 1]] },
  cloudstone: { step: [['step_wool', 0.8, 0.9]], dig: [['step_snow', 0.9, 0.8]], break: [['step_snow', 0.8, 1], ['dig_soft', 0.9, 0.4]], place: [['step_wool', 0.85, 1]] },
  water:      { step: [['water_step', 1, 0.8]], dig: [['water_step', 1.1, 0.8]], break: [['water_splash', 1.1, 0.6]], place: [['water_splash', 1, 0.6]] },
  lava:       { step: [['step_mud', 0.7, 0.6]], dig: [['step_mud', 0.7, 0.8]], break: [['slime', 0.6, 0.6]], place: [['slime', 0.6, 0.6]] },
  fire:       { step: [['step_leaves', 1.3, 0.4]], dig: [['step_leaves', 1.4, 0.5]], break: [['step_leaves', 1.2, 0.6]], place: [['step_leaves', 1.3, 0.4]] },
};

export class SampleBank {
  constructor(A) { this.A = A; this.man = null; this.buf = {}; this.cats = {}; this.last = {}; this.loader = null; this.failed = false; this.fails = 0; this.loaded = 0; }
  // fetch the manifest, then the everyday categories; the rest load when first asked for
  init() {
    if (this.started || typeof fetch !== 'function' || !this.A.ctx) return;
    this.started = true;
    fetch(SAMPLE_BASE + 'manifest.json').then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(m => { this.man = m; for (const c of EAGER) this.load(c); })
      .catch(() => { this.failed = true; });
  }
  load(cat) {
    if (!this.man || this.cats[cat]) return;
    this.cats[cat] = 'loading';
    const jobs = [];
    for (const [name, e] of Object.entries(this.man)) {
      if (e.cat !== cat) continue;
      jobs.push(Promise.all(e.files.map(f => this.fetchOne(f.f).catch(() => { this.fails++; return null; }))).then(l => { const b = l.filter(Boolean); this.loaded += b.length; if (b.length) this.buf[name] = b; }));
    }
    Promise.all(jobs).then(() => { this.cats[cat] = 'ready'; });
  }
  async fetchOne(rel) {
    if (this.loader) return this.loader(rel);
    const r = await fetch(SAMPLE_BASE + rel); if (!r.ok) throw new Error(rel);
    return await this.A.ctx.decodeAudioData(await r.arrayBuffer());
  }
  set(name, buffers) { this.buf[name] = buffers; }
  // every recorded one-shot at the same loudness (Leif 2026-11-29: nothing jumps): the active part's RMS to -15 dBFS, capped 0.5..2.2
  static norm(buf) {
    if (!buf) return 1; if (buf._shot) return buf._shot;
    let sum = 0, n = 0; const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i += 4) { const x = d[i] * d[i]; if (x > 1e-4) { sum += x; n++; } }   // only the sounding part (above -40 dBFS)
    const rms = n > d.length / 40 ? Math.sqrt(sum / n) : 0;
    return (buf._shot = rms > 1e-4 ? Math.min(2.2, Math.max(0.5, 0.178 / rms)) : 1);
  }
  has(name) {
    if (this.buf[name]?.length) return true;
    const e = this.man?.[name]; if (e) this.load(e.cat);
    return false;
  }
  pick(name) {
    const l = this.buf[name]; if (!l?.length) return null;
    let i = (Math.random() * l.length) | 0;
    if (l.length > 1 && i === this.last[name]) i = (i + 1 + ((Math.random() * (l.length - 1)) | 0)) % l.length;
    this.last[name] = i; return l[i];
  }
  // one recording by index (a creature's own take: the same throat every time)
  take(name, i) { const l = this.buf[name]; return l?.length ? l[((i | 0) % l.length + l.length) % l.length] : null; }
  // play layers [[name, rate, gain], ...] into voice v; false (nothing played) when any layer is not loaded.
  // o.take: every layer of a name plays that one recording (index), o.same: layers of one name share one pick, so
  // an under-layer (an octave down) is the same throat and never a second person (Leif 2026-11-30: "his voice
  // sounds like many villagers stacked together": pick() avoids the last take, so two layers were two people);
  // o.wet: the voice's room send is set by the caller (A.voice o.wet)
  layers(v, list, o = {}) {
    for (const [n] of list) if (!this.has(n)) return false;
    const vr = 1 + (Math.random() * 2 - 1) * (o.take != null ? 0.012 : 0.04), vg = Math.pow(10, (Math.random() * 2 - 1) * 2 / 20), got = o.same || o.take != null ? {} : null;
    for (const [n, rate, g, at = 0] of list) { const b = got ? (got[n] ||= (o.take != null ? this.take(n, o.take) : this.pick(n))) : this.pick(n); this.A.sample(v, v.t + at, b, { rate: rate * vr * (o.rate || 1), g: g * vg * (this.man?.[n]?.kind === 'loop' ? 1 : SampleBank.norm(b)), lp: o.lp, hp: o.hp }); }
    return true;
  }
}
