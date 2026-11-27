// Cave mood: Emberwild's own uneasy sounds of the dark (all original, rendered by the Aetherplant synth,
// core/src/synth.rs, through its sfx / voice / material / weather renderers; no recordings, nothing copied).
// A mood meter rises while the cells around you are dark and enclosed (block and sky light low), falls in light
// and drains fast in a lit home; when it fills, one sound plays at a dark air cell nearby, through the room's
// own reverb (the acoustics probe picks Deep Stone Cavern / Grand Cathedral), and the meter resets.
// The set leans by depth (deeper is stranger), by realm (the Ember Realm hotter, the Void airy) and by the
// underworld site you are in. Pure parts (moodStep, moodPick, renderMood) are tested.
import * as core from '../core/core.js';
import { renderSfxBuffer, renderVoiceBuffer } from './aetherplant.js';

// recipe parts: { r: renderer, ...params, rate, at, g } mixed into one buffer
const sfx = (kind, pitch, dur, res, grit, bright, o = {}) => ({ r: 'sfx', kind, pitch, dur, res, grit, bright, ...o });
const voice = (preset, midi, dur, o = {}) => ({ r: 'voice', preset, midi, dur, ...o });
const mat = (m, act, o = {}) => ({ r: 'mat', m, act, ...o });
const wx = (kind, dur, intensity, bright, o = {}) => ({ r: 'weather', kind, dur, intensity, bright, ...o });
export const MOOD_SOUNDS = {
  stone_groan:   { name: 'Distant groaning stone', parts: [mat(1, 2, { rate: 0.32 }), sfx(0, 0.35, 2.4, 0.6, 0.7, 0.18, { at: 0.2, g: 0.6 })], lp: 700 },
  stone_settle:  { name: 'Stone settling far off', parts: [sfx(0, 0.42, 1.8, 0.55, 0.8, 0.22)], lp: 900 },
  breath:        { name: 'A breath in the dark', parts: [wx(0, 2.6, 0.35, 0.22, { rate: 0.7 })], lp: 1100, env: 'breath' },
  breath_deep:   { name: 'A slow deep breath', parts: [wx(0, 3.4, 0.4, 0.15, { rate: 0.55 })], lp: 800, env: 'breath' },
  drone_swell:   { name: 'Low detuned drone swell', parts: [voice('cathedralOrgan', 38, 5.5), voice('cathedralOrgan', 38.35, 5.5, { g: 0.8 })], lp: 1400, env: 'swell' },
  drone_under:   { name: 'A drone from beneath', parts: [voice('voidCrystal', 33, 6, { rate: 0.9 })], lp: 900, env: 'swell' },
  scrape:        { name: 'A far metallic scrape', parts: [sfx(3, 0.35, 1.8, 0.9, 0.8, 0.55, { rate: 0.6 })], lp: 2600 },
  scrape_drag:   { name: 'Something dragged on iron', parts: [mat(11, 1, { rate: 0.4 }), mat(11, 1, { rate: 0.36, at: 0.5, g: 0.7 })], lp: 2200 },
  drip_hall:     { name: 'A drip in a vast hall', parts: [sfx(9, 1.9, 0.4, 0.9, 0.05, 0.7)], lp: 6000 },
  drip_pair:     { name: 'Two drips, far apart', parts: [sfx(9, 1.6, 0.4, 0.9, 0.05, 0.65), sfx(9, 1.75, 0.4, 0.9, 0.05, 0.6, { at: 1.3, g: 0.7 })], lp: 6000 },
  whisper:       { name: 'A whisper-like breath of voices', parts: [voice('celestialChoir', 64, 2.6, { rate: 0.5 })], lp: 1800, env: 'breath' },
  whisper_close: { name: 'A whisper nearer than it should be', parts: [voice('celestialChoir', 69, 1.8, { rate: 0.45 }), wx(1, 1.8, 0.3, 0.8, { g: 0.4 })], lp: 2200, env: 'breath' },
  rumble:        { name: 'A distant rumble', parts: [sfx(6, 0.35, 3.5, 0.8, 0.5, 0.15)], lp: 400 },
  rumble_deep:   { name: 'The deep shifting', parts: [wx(3, 4, 0.5, 0.1, { rate: 0.6 })], lp: 300 },
  timber_creak:  { name: 'A creak of old timber', parts: [sfx(1, 0.4, 1.4, 0.8, 0.6, 0.3)], lp: 1800 },
  timber_strain: { name: 'Beams straining', parts: [mat(2, 3, { rate: 0.3 }), sfx(1, 0.33, 1.6, 0.85, 0.55, 0.25, { at: 0.4, g: 0.7 })], lp: 1500 },
  tunnel_wind:   { name: 'A hollow wind tone through a tunnel', parts: [wx(0, 4, 0.6, 0.4, { rate: 0.6 }), voice('forestFlute', 45, 4, { rate: 0.8, g: 0.35 })], lp: 900, env: 'swell' },
  choir_moan:    { name: 'A low choir-like moan', parts: [voice('celestialChoir', 48, 5, { rate: 0.85 })], lp: 1200, env: 'swell' },
  choir_deep:    { name: 'Voices under the stone', parts: [voice('celestialChoir', 41, 5.5, { rate: 0.94 }), voice('celestialChoir', 48.2, 5.5, { rate: 0.94, g: 0.7 })], lp: 900, env: 'swell' },
  knock:         { name: 'A sudden faint knock', parts: [mat(2, 0, { rate: 0.55 })], lp: 2400 },
  knock_stone:   { name: 'Stone knocked on stone', parts: [mat(0, 1, { rate: 0.5 }), mat(0, 1, { rate: 0.52, at: 0.35, g: 0.8 })], lp: 2000 },
  bell_far:      { name: 'A bell too deep to be a bell', parts: [sfx(3, 0.3, 3, 0.97, 0.05, 0.3)], lp: 1500 },
  strange_glow:  { name: 'A shimmer with no source', parts: [sfx(7, 0.45, 3, 0.9, 0.3, 0.3)], lp: 2500 },
  ember_breath:  { name: 'The hot breath of the Ember Realm', parts: [wx(7, 3, 0.6, 0.3, { rate: 0.7 }), sfx(6, 0.4, 3, 0.7, 0.6, 0.2, { g: 0.5 })], lp: 1200 },
  void_air:      { name: 'Thin air of the Void', parts: [wx(0, 4, 0.3, 0.9, { rate: 1.4 }), voice('voidCrystal', 71, 4, { g: 0.4 })], lp: 5000, env: 'swell' },
};
export const MOOD_IDS = Object.keys(MOOD_SOUNDS);
// sets by place: the ordinary dark, deeper layers, realms and underworld sites
const BASE = ['stone_groan', 'stone_settle', 'breath', 'drip_hall', 'drip_pair', 'rumble', 'timber_creak', 'tunnel_wind', 'knock', 'knock_stone', 'scrape', 'whisper'];
const DEEP = ['breath_deep', 'drone_swell', 'drone_under', 'choir_moan', 'choir_deep', 'bell_far', 'strange_glow', 'whisper_close', 'rumble_deep', 'scrape_drag', 'stone_groan'];
export const MOOD_SETS = {
  surface: BASE, deep: [...BASE.slice(0, 6), ...DEEP], abyss: DEEP,
  ember: ['ember_breath', 'stone_groan', 'rumble', 'rumble_deep', 'scrape', 'knock_stone', 'drone_under'],
  void: ['void_air', 'tunnel_wind', 'choir_moan', 'drone_under', 'strange_glow', 'whisper'],
  hall: ['drip_hall', 'drip_pair', 'choir_moan', 'choir_deep', 'bell_far', 'whisper'], echo: ['drip_hall', 'knock_stone', 'choir_moan', 'bell_far'],
  chant: ['choir_moan', 'choir_deep', 'whisper', 'whisper_close'], tomb: ['timber_creak', 'timber_strain', 'breath', 'breath_deep', 'whisper_close'],
  skitter: ['knock', 'knock_stone', 'scrape_drag', 'timber_creak'], silence: ['breath_deep', 'drone_under', 'whisper_close', 'strange_glow'],
  forge: ['scrape', 'scrape_drag', 'knock_stone', 'rumble'], water: ['drip_hall', 'drip_pair', 'tunnel_wind'], drip: ['drip_hall', 'drip_pair', 'stone_settle'],
  village: ['timber_creak', 'knock', 'drip_hall'], wind: ['tunnel_wind', 'breath', 'void_air'],
};
// which set: realm, site, depth (y below the surface)
export function moodSet({ dim = 0, site = null, depth = 0 } = {}) {
  if (dim === 1) return 'ember';
  if (dim === 2) return 'void';
  if (site?.tag && MOOD_SETS[site.tag]) return site.tag;
  return depth > 70 ? 'abyss' : depth > 30 ? 'deep' : 'surface';
}
export function moodPick(setName, rnd = Math.random) { const l = MOOD_SETS[setName] || BASE; return l[Math.floor(rnd() * l.length) % l.length]; }

// the meter: one sampled cell a tick. dark + enclosed fills it (about a minute and a half of real darkness),
// light lowers it, a lit home drains it; returns { mood, fire }
export const MOOD = { RISE: 0.0007, FALL: 0.003, HOME: 0.02, DARK: 3 };
export function moodStep(mood, s) {
  if (s.home) return { mood: Math.max(0, mood - MOOD.HOME), fire: false };
  if (!s.air) return { mood, fire: false };
  if (s.light <= MOOD.DARK) mood += MOOD.RISE * (0.4 + 0.6 * (s.enclosure ?? 1)) * (1 + (s.depthK || 0) * 0.5);
  else mood = Math.max(0, mood - MOOD.FALL * Math.min(3, (s.light - MOOD.DARK) / 4));
  if (mood >= 1) return { mood: 0, fire: true };
  return { mood, fire: false };
}

// ---------------------------------------------------------------- rendering (deterministic by seed)
const cache = new Map();
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
function part(ctx, p, seed) {
  const sr = ctx.sampleRate || 44100;
  if (p.r === 'sfx') return renderSfxBuffer(ctx, { kind: p.kind, pitch: p.pitch, dur: p.dur, resonance: p.res, grit: p.grit, brightness: p.bright }, seed);
  if (p.r === 'voice') return renderVoiceBuffer(ctx, p.preset, midiHz(p.midi), p.dur, 0.6, seed, false);
  const st = p.r === 'mat' ? core.synthRenderMaterial?.(sr, p.m, p.act, 1, 1, seed) : core.synthRenderWeather?.(sr, p.kind, p.dur, p.intensity, p.bright, seed);
  if (!st?.left?.length) return null;
  const b = ctx.createBuffer(2, st.left.length, sr); b.getChannelData(0).set(st.left); b.getChannelData(1).set(st.right); return b;
}
// one mood sound as a single buffer: its parts resampled (rate), offset, mixed, enveloped
export function renderMood(ctx, id, seed = 1) {
  const m = MOOD_SOUNDS[id]; if (!m || !ctx) return null;
  const key = id + ':' + (seed >>> 0) + ':' + (ctx.sampleRate | 0);
  if (cache.has(key)) return cache.get(key);
  let ready = false; try { ready = core.hasSynth(); } catch {}
  if (!ready) return null;
  const sr = ctx.sampleRate || 44100, bufs = [];
  m.parts.forEach((p, i) => { let b = null; try { b = part(ctx, p, (seed * 31 + i * 7919) >>> 0); } catch {} if (b) bufs.push([b, p]); });
  if (!bufs.length) return null;
  let len = 0;
  for (const [b, p] of bufs) len = Math.max(len, Math.floor((p.at || 0) * sr) + Math.ceil(b.length / (p.rate || 1)));
  const out = ctx.createBuffer(2, len, sr);
  for (const [b, p] of bufs) {
    const r = p.rate || 1, off = Math.floor((p.at || 0) * sr), g = p.g ?? 1;
    for (let ch = 0; ch < 2; ch++) {
      const s = b.getChannelData(Math.min(ch, (b.numberOfChannels ?? 2) - 1)), d = out.getChannelData(ch), n = Math.floor(s.length / r);
      for (let i = 0; i < n && i + off < len; i++) { const x = i * r, k = x | 0, f = x - k; d[i + off] += g * (s[k] + ((s[k + 1] ?? s[k]) - s[k]) * f); }
    }
  }
  // a dark low-pass (one-pole, twice), then the envelope: breaths swell in and out, swells rise slowly
  const a = 1 - Math.exp(-2 * Math.PI * (m.lp || 4000) / sr);
  let peak = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = out.getChannelData(ch); let y1 = 0, y2 = 0;
    for (let i = 0; i < len; i++) {
      y1 += a * (d[i] - y1); y2 += a * (y1 - y2);
      const t = i / len, e = m.env === 'breath' ? Math.sin(Math.PI * t) ** 1.5 : m.env === 'swell' ? Math.min(1, t * 2.5) * Math.min(1, (1 - t) * 3) : Math.min(1, (1 - t) * 8);
      d[i] = y2 * e; if (Math.abs(d[i]) > peak) peak = Math.abs(d[i]);
    }
  }
  if (peak > 0) for (let ch = 0; ch < 2; ch++) { const d = out.getChannelData(ch); for (let i = 0; i < len; i++) d[i] *= 0.9 / peak; }
  if (cache.size > 64) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- in the game
export class CaveMood {
  constructor(A) { this.A = A; this.mood = 0; this.last = null; this.n = 0; }
  // per tick: sample a random cell within 8 blocks; when the meter fills, play at that cell
  tick(game) {
    const A = this.A, p = game.player, w = game.world; if (!p?.pos || !w?.get || !A.ctx) return;
    const e = A.ambience?.env || {};
    const x = Math.floor(p.pos.x + (Math.random() * 2 - 1) * 8), y = Math.floor(p.pos.y + 1 + (Math.random() * 2 - 1) * 6), z = Math.floor(p.pos.z + (Math.random() * 2 - 1) * 8);
    const air = w.get(x, y, z) === 0;
    let light = 15;
    try { if (w.blockLightAt) light = Math.max(w.blockLightAt(x, y, z), Math.round(w.skyLightAt(x, y, z) * (game.daylight ?? 1))); } catch {}
    if (light < 0) light = 15;
    const depth = Math.max(0, (e.h ?? 64) - p.pos.y);
    const r = moodStep(this.mood, { air, light, enclosure: A.acoustic?.enclosure ?? (e.cave || 0), home: !!e.home, depthK: Math.min(1, depth / 60) });
    this.mood = r.mood;
    const set = moodSet({ dim: w.dim | 0, site: game.underAmbience, depth });
    // render the next one ahead, while idle, once the dark has nearly filled the meter (no hitch when it fires)
    if (this.mood > 0.8 && !this.next && !this.rendering) {
      this.rendering = true;
      let id = moodPick(set); if (id === this.last) id = moodPick(set);
      const seed = (Math.random() * 1e9) >>> 0;
      (globalThis.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 500 }) : setTimeout)(() => { this.next = { id, set, buf: renderMood(A.ctx, id, seed) }; this.rendering = false; }, 0);
    }
    if (!r.fire) return;
    let id, buf;
    if (this.next && this.next.set === set && this.next.buf) ({ id, buf } = this.next);
    else { id = moodPick(set); if (id === this.last) id = moodPick(set); buf = renderMood(A.ctx, id, (Math.random() * 1e9) >>> 0); }
    this.next = null; this.last = id; this.n++;
    if (!buf) return;
    const v = A.voice(1, { x: x + 0.5, y: y + 0.5, z: z + 0.5 }, 40, 0.22, 'sfx'); if (!v) return;   // a world sound: the room's reverb
    A.sample(v, v.t, buf, { g: 1 }); A.done(v);
  }
}
