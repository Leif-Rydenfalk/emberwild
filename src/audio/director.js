// The music director: a state machine that reads the situation (realm, depth, time, weather, the place you stand
// in, hunters near, a fight, a boss) and drives the player (player.js): which set of songs, how intense, when
// to crossfade at once (a boss, a fight, stepping into the Ember Realm) and when to let the song end and keep
// the classic silence (music is never constant: minutes of gaps). Stingers mark discoveries. Pure parts
// (situationOf, setFor, pickFrom) are tested. Modes: dynamic (this), shuffle (any song, short gaps), off.
import { SONGS } from './aetherplant-songs.js';
import { midiHz } from './player.js';
import { RECORDED, RECORDED_SETS } from './recorded.js';
const streams = () => typeof Audio !== 'undefined' && typeof document !== 'undefined';   // recorded tracks need a media element

const R = Math.random, range = (a, b) => a + R() * (b - a);
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
// the sets: situation -> songs (aetherplant-songs.js keys); a missing song is skipped, so the catalogue may grow
export const SETS = {
  day: ['swedenDream', 'sunflowerDawn', 'subwooferSky', 'aether', 'wetHandsDrift'],
  rain: ['wetHandsDrift', 'swedenDream', 'pianoNocturne'],
  night: ['pianoNocturne', 'wetHandsDrift', 'moogCityAlpha', 'subwooferDark'],
  snow: ['frostSpires', 'subwooferSky', 'pianoNocturne'],
  forest: ['glimmerwood', 'swedenDream', 'sunflowerDawn'],
  cave: ['oxygeneCave', 'deepVaults', 'mollAbyss', 'moogCityAlpha'],
  deep: ['subwooferDark', 'elegyOfDeath', 'deepVaults'],
  village: ['sunflowerDawn', 'swedenDream', 'wetHandsDrift', 'aether'],
  home: ['swedenDream', 'pianoNocturne', 'wetHandsDrift'],
  castle: ['fallenKeep', 'cathedralLight', 'pianoNocturne'],
  ruins: ['mollAbyss', 'moogCityAlpha', 'oxygeneCave'],
  holy: ['cathedralLight', 'heavenlySymphony', 'glimmerwood'],
  evil: ['elegyOfDeath', 'mollAbyss', 'subwooferDark'],
  combat: ['quantum', 'neon', 'overdrive'],
  boss: ['darkSiege', 'overdrive'],
  nether: ['emberForge', 'elegyOfDeath', 'subwooferDark'],
  nether_ash: ['elegyOfDeath', 'subwooferDark'], nether_glimmer: ['mollAbyss', 'oxygeneCave'], nether_cinder: ['emberForge', 'darkSiege'],
  end: ['voidIsles', 'aether', 'subwooferSky'],
  // under water (underwater.js waterPlace): the calm shallows, the vast ocean, the deep dread
  water_shallow: ['subwooferSky', 'aether', 'glimmerwood'], water_ocean: ['voidIsles', 'aether', 'heavenlySymphony'], water_deep: ['subwooferDark', 'elegyOfDeath', 'mollAbyss'],
};
// the recorded Aetherplant tracks (recorded.js) join every set
for (const [k, v] of Object.entries(RECORDED_SETS)) SETS[k] = [...(SETS[k] || []), ...v];
// the base intensity of each situation (the player gates bass and drums by it)
export const INTENSITY = { day: 0.45, rain: 0.4, night: 0.35, snow: 0.35, forest: 0.45, cave: 0.4, deep: 0.3, village: 0.55, home: 0.3, castle: 0.6, ruins: 0.4, holy: 0.5, evil: 0.5, combat: 0.85, boss: 1, nether: 0.65, nether_ash: 0.5, nether_glimmer: 0.45, nether_cinder: 0.7, end: 0.4, water_shallow: 0.3, water_ocean: 0.3, water_deep: 0.35 };
// these switch the music at once (a crossfade), the rest wait for the song to end
export const URGENT = new Set(['boss', 'combat', 'nether', 'nether_ash', 'nether_glimmer', 'nether_cinder', 'end', 'evil']);
// the Dread mixer (Rust) under these, sometimes: evil always, the deep and the Ember Realm by chance
export const DREAD = { evil: 1, deep: 0.35, nether: 0.4, nether_ash: 0.6, nether_cinder: 0.3, boss: 0.5, water_deep: 0.5 };
export const STINGS = {
  discover: { preset: 'heavenlyBell', midis: [72, 79, 84, 88], dur: 3, g: 0.5 },
  holy: { preset: 'celestialChoir', midis: [60, 67, 72, 76], dur: 4.5, g: 0.45 },
  evil: { preset: 'emberBrass', midis: [36, 37, 43], dur: 4, g: 0.55 },
  gate: { preset: 'voidCrystal', midis: [48, 55, 60, 66], dur: 4, g: 0.5 },
  victory: { preset: 'cathedralOrgan', midis: [48, 55, 60, 64, 67], dur: 4, g: 0.5 },
  castle: { preset: 'heavenlyHarp', midis: [55, 62, 67, 71], dur: 3, g: 0.4 },
  ruins: { preset: 'darkTapePad', midis: [45, 52, 56], dur: 4, g: 0.4 },
  home: { preset: 'feltPiano', midis: [60, 64, 67, 72], dur: 3, g: 0.4 },
};
const DISCOVER_FLAGS = /^(visited|house|crystals|enchanted|cured|brewed|smithed|disc|book_written|brushed|undying)$/;

// the situation from a flat snapshot (ambience env + extras), so it can be tested without a game
export function situationOf(s) {
  if (s.dim === 2) return 'end';
  if (s.dim === 1) return /ash/.test(s.embBiome || '') ? 'nether_ash' : /glimmer|emberwood/.test(s.embBiome || '') ? 'nether_glimmer' : /cinder|bastion|forge/.test(s.embBiome || '') ? 'nether_cinder' : 'nether';
  if (s.boss) return 'boss';
  if (s.combat && (s.hostiles || 0) > 0) return 'combat';
  if (s.under) return s.waterPlace === 'deep' ? 'water_deep' : s.waterPlace === 'shallow' ? 'water_shallow' : 'water_ocean';
  if (s.place === 'evil') return 'evil';
  if ((s.deep || 0) > 0.15) return 'deep';
  if ((s.cave || 0) > 0.3) return 'cave';
  if (s.place === 'temple' || s.place === 'magic') return 'holy';
  if (s.place === 'castle') return 'castle';
  if (s.place === 'ruins') return 'ruins';
  if (s.home) return 'home';
  if (s.town || s.place === 'town') return 'village';
  if (s.snow || /^snowy|frozen|peaks|tundra/.test(s.biome || '')) return 'snow';
  if (/gloam|elder|veil|glimmer/.test(s.biome || '')) return 'forest';
  if ((s.day ?? 1) < 0.35) return 'night';
  if ((s.rain || 0) > 0.3) return 'rain';
  return 'day';
}
export function setFor(sit) { return (SETS[sit] || SETS.day).filter(k => SONGS[k] || (RECORDED[k] && streams())); }
// a song from the set that was not just played (the last two), else any
export function pickFrom(list, history = []) {
  if (!list.length) return null;
  const fresh = list.filter(k => !history.slice(-2).includes(k));
  const l = fresh.length ? fresh : list; return l[(R() * l.length) | 0];
}

export class MusicDirector {
  constructor(A) {
    this.A = A; this.mode = 'dynamic'; this.sit = 'day'; this.intensity = 0.4; this.gap = range(6, 15); this.hold = 0; this.stungAt = -99;
    this.player = null; this.lastSit = null; this.sitSince = 0; this.combatAt = -99; this.seenPlaces = new Set(); this.hostiles = 0; this.boss = false; this.on = false;
    this.wanted = null;   // the next song, warmed during the gap
  }
  attach(player) { this.player = player; player.ended = (key, skipped) => this.onEnded(key, skipped); }
  setMode(m) { this.mode = m === 'shuffle' || m === 'off' ? m : 'dynamic'; if (m === 'off') this.player?.stop(1.5); else this.gap = Math.min(this.gap, range(3, 8)); }
  // outside holds (a lore moment, a death): the music stops and stays away for a while
  holdFor(sec) { const now = this.A.now(); this.hold = Math.max(this.hold, now + sec); this.player?.stop(1.2); this.gap = Math.max(this.gap, sec * 0.5); }
  snapshot(game) {
    const A = this.A, e = A.ambience?.env || {}, now = A.now(), p = game.player?.pos;
    let hostiles = 0, boss = false;
    if (p) for (const m of game.entities?.list || []) {
      if (m.dead || !m.pos || !m.def) continue;
      const d = Math.hypot(m.pos.x - p.x, m.pos.y - p.y, m.pos.z - p.z);
      if (m.def.boss && d < 48) boss = true; else if (m.def.hostile && d < 14) hostiles++;
    }
    this.hostiles = hostiles; this.boss = boss;
    const combat = (A.duckUntil || 0) > now - 6 && hostiles > 0;          // hit or dealt a blow lately, something near
    if (combat) this.combatAt = now;
    return { dim: e.dim, embBiome: e.embBiome, biome: e.biome, day: game.daylight ?? e.day ?? 1, rain: e.rain, snow: e.snow, cave: e.cave, deep: e.deep, home: e.home, boss, combat, hostiles, place: A.moods?.place || null, town: !!A.town?.beds?.size, under: !!e.under, waterPlace: e.waterPlace };
  }
  tick(game, dt = 0.05) {
    const A = this.A, P = this.player; if (!A.ctx || !P) return;
    const now = A.now();
    P.tick();
    if (this.mode === 'off') return;
    const snap = this.snapshot(game), sit = this.mode === 'shuffle' ? 'shuffle' : situationOf(snap);
    // the place stingers: the first time you step into a castle, a temple, ruins or an evil place this session
    const pl = snap.place; if (pl && pl !== this.lastPlace) { this.lastPlace = pl; if (/^(castle|temple|ruins|evil)$/.test(pl) && !this.seenPlaces.has(pl)) { this.seenPlaces.add(pl); this.sting(pl === 'temple' ? 'holy' : pl); } }
    // intensity: the situation's base, up with hunters and blows, eased
    const base = (INTENSITY[sit] ?? 0.45) + Math.min(0.3, snap.hostiles * 0.08) + (snap.combat ? 0.15 : 0);
    this.intensity += (clamp(base) - this.intensity) * Math.min(1, dt * (base > this.intensity ? 1.2 : 0.25));
    P.setIntensity(this.intensity);
    if (sit !== this.sit) {
      const urgent = URGENT.has(sit) || URGENT.has(this.sit);
      this.lastSit = this.sit; this.sit = sit; this.sitSince = now; this.wanted = null;
      if (urgent) {
        if (P.playing || P.dread) P.stop(URGENT.has(sit) ? 1.5 : 4);
        this.gap = URGENT.has(sit) ? range(0.5, 2) : range(8, 20);    // into danger at once; out of it, a breath, then calm
      }
    }
    const jukebox = (A.jukeboxUntil || 0) > now, held = this.hold > now;
    if ((jukebox || held) && (P.playing || P.dread)) { P.stop(1.5); return; }
    if (P.playing || P.dread || jukebox || held) return;
    this.gap -= dt;
    // warm the next song's buffers while the gap runs out (the worker renders them in the meantime)
    if (this.gap < 12 && !this.wanted) this.wanted = this.mode === 'shuffle' ? pickFrom(P.keys, P.history) : pickFrom(setFor(sit), P.history);
    if (this.wanted && this.gap < 12) { const r = P.warm(this.wanted, Math.max(0.7, this.intensity)); this.ready = r; if (r < 0.6 && this.gap <= 0) this.gap = 0.5; }
    if (this.gap > 0) return;
    this.start(sit);
  }
  start(sit) {
    const P = this.player, dread = this.mode === 'dynamic' ? DREAD[sit] || 0 : 0;
    if (dread && R() < dread && P.playDread({ dnb: /nether|boss/.test(sit), darkness: sit === 'evil' ? 0.92 : 0.8, danger: sit === 'boss' ? 0.95 : sit === 'evil' ? 0.6 : 0.4, level: sit === 'boss' ? 0.6 : 0.45 })) { this.wanted = null; return; }
    const key = this.wanted || (this.mode === 'shuffle' ? pickFrom(P.keys, P.history) : pickFrom(setFor(sit), P.history)); this.wanted = null;
    if (!key) { this.gap = 20; return; }
    P.play(key, { fade: URGENT.has(sit) ? 1.5 : 4, loops: sit === 'boss' || sit === 'combat' ? 6 : 2 + ((R() * 3) | 0), intensity: this.intensity });
  }
  onEnded(key, skipped) {
    const now = this.A.now(), recent = now - this.combatAt < 20;
    this.gap = skipped ? range(0.5, 1.5) : this.mode === 'shuffle' ? range(12, 35) : recent || URGENT.has(this.sit) ? range(6, 20) : range(40, 140);   // the classic silence between songs
  }
  next() { this.player?.skip(); }
  // a short rendered chord on the music bus for a discovery, a gate, a victory, a new kind of place
  sting(kind) {
    const A = this.A, P = this.player, S = STINGS[kind] || STINGS.discover, now = A.now(); if (!A.ctx || !P || now - this.stungAt < 12) return false;
    this.stungAt = now;
    const b = P.buf({ kind: 'chord', preset: S.preset, freqs: S.midis.map(midiHz), dur: S.dur, vel: 0.8, key: `sting:${kind}:${A.ctx.sampleRate | 0}` });
    const v = A.voice(2, null, 0, S.g, 'music'); if (!v) return false;
    if (b) A.sample(v, v.t, b, { g: 1 });
    else for (const m of S.midis) A.osc(v, v.t, { f: midiHz(m), dur: Math.min(2.5, S.dur), w: 'sine', g: 0.12, att: 0.4, env: 'hold' });
    A.done(v); return true;
  }
  // game events (audio.js attach): flags, gates, bosses, raids, homes
  onFlag(name) {
    if (name === 'emberGate' || name === 'voidGate') return this.sting('gate');
    if (name === 'boss' || name === 'raidWon') return this.sting('victory');
    if (name === 'home') return this.sting('home');
    if (DISCOVER_FLAGS.test(name)) return this.sting('discover');
  }
  state() { return { mode: this.mode, situation: this.sit, intensity: +this.intensity.toFixed(2), gap: +Math.max(0, this.gap).toFixed(0), track: this.player?.title || '', next: this.wanted ? (SONGS[this.wanted]?.name || this.wanted) : '' }; }
}
