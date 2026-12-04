// Horror (Leif 2026-11-28: "make night and evil horrifying, like a horror game ... fear of the unknown; monsters
// deadly or feel deadly and powerful"). A fear meter rises at night in the open, in evil places, in dark caves
// and the deep, and with hunters near that you cannot see (behind you, out of your light). It drives:
//  - near-silence: the beds fall away as fear rises (A.hush), and a sudden hush for a few seconds when something
//    unseen comes close, before the heartbeat (a horror game's held breath)
//  - a heartbeat that quickens with an unseen monster's nearness
//  - a low drone that swells (a synthesized loop, positional nowhere: it is in your head)
//  - rare events, never constant (minutes apart): a far scream, breathing right behind you, footsteps behind
//    you that follow your own steps and stop when you stop, a rattle of bones in the dark
//  - the monsters' own sounds get a deep sub layer and a wet breath (audio.js mob() -> dreadLayer) while fear is up
// Every event is told to the game (game.events 'fear' {kind, x, y, z}, and 'dread' with the level whenever it
// moves a tenth) so the visual fear effects (the Fable power designer) follow the same moments.
import { BLOCKS } from '../blocks.js';
import { familyOf, materialSound } from './materials.js';
import { voiceOf, speak } from './voices.js';
import { SERVICES } from '../registry.js';
import { loopBuffer } from './loopjobs.js';

const R = Math.random, range = (a, b) => a + R() * (b - a);
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
// the fear a place carries (0 none .. 1 an evil place), pure
export function fearOf(s) {
  if (s.home) return 0;
  if (s.evil) return 1;
  if (s.deepWater) return 0.7;          // deep dark water (underwater.js): the eerie swells and groans
  if (s.dim === 1) return 0.55;
  if ((s.deep || 0) > 0.15) return 0.75;
  if ((s.cave || 0) > 0.3) return s.dark ? 0.6 : 0.25;
  if ((s.day ?? 1) < 0.35 && s.dim === 0) return s.dark ? 0.55 : 0.4;
  return 0;
}
// a low drone: two detuned sines on a sub, a slow swell baked in (12 s, seamless)
export function droneLoop(ctx, sec = 12) {
  const sr = ctx.sampleRate, n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const t = i / sr, ph = t / sec * 2 * Math.PI, swell = 0.45 + 0.55 * (0.5 - 0.5 * Math.cos(ph)) * (0.7 + 0.3 * Math.sin(ph * 3 + 1));
    d[i] = (Math.sin(2 * Math.PI * 52 * t) * 0.5 + Math.sin(2 * Math.PI * 55.3 * t) * 0.35 + Math.sin(2 * Math.PI * 26 * t) * 0.3 + Math.sin(2 * Math.PI * 104.7 * t) * 0.08 * Math.sin(ph * 5)) * swell * 0.8;
  }
  return b;
}
export class Horror {
  constructor(A) { this.A = A; this.fear = 0; this.told = 0; this.t = { scream: range(60, 150), breath: range(120, 260), steps: range(70, 180), bones: range(90, 220), hush: 0 }; this.beat = 0; this.hushUntil = 0; this.hushAt = -99; this.follow = null; this.walk = 0; this.n = 0; this.drone = null; }
  due(k, dt, a, b) { if ((this.t[k] -= dt) > 0) return false; this.t[k] = range(a, b); return true; }
  tell(game, kind, pos) { this.n++; try { game.events?.emit?.('fear', { kind, x: pos?.x ?? 0, y: pos?.y ?? 0, z: pos?.z ?? 0, fear: +this.fear.toFixed(2) }); } catch {} }
  // The Sudden Breath-Hold (dark fantasy audio): drop ambient beds into a brief vacuum right before a ghost wail or unseen ambush
  triggerHush(game, dur = 2.2, kind = 'silence') {
    const A = this.A; if (!A) return false;
    const now = A.now ? A.now() : 0;
    if (now - this.hushAt <= 35 || this.t.hush > 0) return false;
    this.hushAt = now;
    this.hushUntil = now + Math.max(1.2, Math.min(4, dur));
    this.t.hush = 20;
    this.tell(game, kind, game?.player?.pos);
    return true;
  }
  // where the listener looks, and whether a point is out of view (behind, or in the dark beyond the light)
  unseen(game, pos) {
    const p = game.player, L = this.A.L, yaw = p?.yaw || 0, pitch = p?.pitch || 0;
    const fx = -Math.sin(yaw) * Math.cos(pitch), fz = -Math.cos(yaw) * Math.cos(pitch), dx = pos.x - L.x, dz = pos.z - L.z, d = Math.hypot(dx, dz) || 1;
    return (fx * dx + fz * dz) / d < 0.45;
  }
  behind(game, d0, d1) { const p = game.player, yaw = p?.yaw || 0, d = range(d0, d1), e = this.A.ambience.env; return { x: e.x + Math.sin(yaw) * d + range(-1.5, 1.5), y: e.y + 0.3, z: e.z + Math.cos(yaw) * d + range(-1.5, 1.5) }; }
  tick(game, dt = 0.05) {
    const A = this.A, e = A.ambience?.env, p = game.player; if (!A.ctx || !e || !p?.pos) return;
    const now = A.now(), TB = game.tickBy; let tq = TB ? performance.now() : 0;
    const lap = TB ? (k) => { const t = performance.now(); TB['audio.horror.' + k] = (TB['audio.horror.' + k] || 0) + t - tq; game.budget?.rec?.('audio.horror.' + k, t - tq, true); tq = t; } : () => {};   // the parts (round 5: a 590 ms horror tick in flight)
    // the evil of the place (src/magic/polarity.js SERVICES.power.evilAt) and the player's own dread meter (src/magic/dread.js p.dread)
    let evilHere = 0; if (now - (this.evilAt || -9) > 1) { this.evilAt = now; try { evilHere = SERVICES.power?.evilAt?.(game, p.pos.x, p.pos.y, p.pos.z, true)?.evil || 0; } catch { evilHere = 0; } this.evilHere = evilHere; } else evilHere = this.evilHere || 0;
    const evil = A.moods?.place === 'evil' || A.moods?.place === 'evil_castle' || (game.ambientFx?.env?.evil || 0) > 0.35 || evilHere > 0.5;
    lap('evil'); const dreadM = clamp(p.dread || 0);
    const base = Math.max(fearOf({ home: e.home, evil, dim: e.dim, deep: e.deep, cave: e.cave, dark: e.dark, day: game.daylight ?? e.day, deepWater: e.under && e.waterPlace === 'deep' }), e.home ? 0 : Math.max(evilHere * 0.9, dreadM * 0.8));
    // hunters you cannot see, and how close the nearest is
    let near = 99, unseenN = 0, dreadHunter = false;
    if (base > 0) for (const m of game.entities?.list || []) {
      if (m.dead || !m.pos || !m.def?.hostile) continue;
      const hx = m.pos.x - p.pos.x, hy = m.pos.y - p.pos.y, hz = m.pos.z - p.pos.z, d = Math.sqrt(hx * hx + hy * hy + hz * hz); if (d > 18) continue;
      if (this.unseen(game, m.pos) || e.dark) {
        unseenN++; if (d < near) near = d;
        if (d < 11 && (m.type === 'ghost' || m.type === 'nightfiend' || m.type === 'void_watcher' || m.type === 'void_gaunt' || m.type === 'redmaw')) dreadHunter = true;
      }
    }
    if (dreadHunter && base > 0.25) this.triggerHush(game, range(1.8, 2.6), 'ambush');
    lap('hunt'); const target = base * (0.5 + 0.5 * clamp(1 - near / 18)) * (unseenN ? 1 : 0.75);   // the place alone carries dread (evil, the deep water); unseen hunters take it to the full
    this.fear += (target - this.fear) * Math.min(1, dt * (target > this.fear ? 0.5 : 0.15));
    if (Math.abs(this.fear - this.told) >= 0.1) { this.told = this.fear; try { game.events?.emit?.('dread', +this.fear.toFixed(2)); } catch {} }
    const f = this.fear;
    // the beds fall away as fear rises; a sudden hush when something unseen comes close, or a tall horror closes in
    if (f > 0.4 && near < 6) this.triggerHush(game, range(2.2, 3.5), 'silence');
    this.t.hush -= dt;
    const hushT = now < this.hushUntil ? 1 : f * 0.6;
    A.hush = (A.hush || 0) + (hushT - (A.hush || 0)) * Math.min(1, dt * (hushT > (A.hush || 0) ? 3 : 0.4));
    // the drone, swelling with fear (a bed, so it is budgeted and lifted like the others)
    const amb = A.ambience; if (amb?.bed) { if (!this.drone && this.drone !== false) { try { this.drone = loopBuffer(A.ctx, 'horror:drone', { fn: 'drone' }, () => droneLoop(A.ctx), (b) => { b.id = 'horror:drone'; }); } catch { this.drone = false; } } if (this.drone) amb.bed('horror:drone', f > 0.08 ? 0.03 * f * f : 0, { buf: this.drone, nofilt: true }); }   // the drone: built in the synth worker (audio/loopjobs.js, 90 ms here)
    lap('drone'); if (f < 0.12) { this.follow = null; return; }
    // the heartbeat: with an unseen hunter near, quickening as it closes (after the hush it is all you hear)
    if (near < 12 && f > 0.3) { this.beat -= dt; if (this.beat <= 0) { this.beat = 1.15 - 0.65 * clamp(1 - near / 12); this.heartbeat(0.12 + 0.2 * f * clamp(1 - near / 12)); } } else this.beat = Math.min(this.beat, 0.3);
    // rare events: the gaps are minutes, so each one lands
    const dark = e.dark || e.cave > 0.3 || (game.daylight ?? 1) < 0.35;
    if (this.due('scream', dt, 90, 240) && f > 0.3 && dark) this.scream(game);
    if (this.due('breath', dt, 120, 300) && f > 0.45) this.breath(game);
    if (this.due('bones', dt, 100, 260) && f > 0.5 && dark) this.bones(game);
    this.followSteps(game, dt, f); lap('events');
  }
  // the dread power's body (src/magic/dread.js): audio.fear('heart' | 'breath', k 0..1)
  fear_(kind, k = 0.5) {
    const A = this.A; if (!A.ctx) return false;
    if (kind === 'breath') { const v = A.voice(1, null, 0, 0.08 + 0.12 * clamp(k), 'amb'); if (!v) return false; A.noise(v, v.t, { type: 'bandpass', f: 600 + 300 * k, to: 350, q: 1.6, dur: 1.4 + 0.8 * (1 - k), att: 0.5, buf: 'pink', g: 0.8, hold: true }); A.noise(v, v.t + 1.5 + 0.6 * (1 - k), { type: 'bandpass', f: 380, to: 520, q: 1.4, dur: 1.1, att: 0.3, buf: 'pink', g: 0.5 }); A.done(v); return true; }
    this.heartbeat(0.1 + 0.22 * clamp(k)); return true;
  }
  // the dread power's whisper moments ('creepy' events): a whisper from where it says, out of view
  creepy(game, o) { if (!o || o.kind !== 'whisper') return; const pos = { x: o.x, y: o.y, z: o.z }; this.A.ambience?.whisper?.([pos.x - 0.5, pos.y - 1, pos.z - 0.5]); this.tell(game, 'whisper', pos); }
  heartbeat(vol) {
    const A = this.A, v = A.voice(1, null, 0, vol, 'amb'); if (!v) return;
    for (const at of [0, 0.28]) A.osc(v, v.t + at, { f: 48, to: 32, dur: 0.17, w: 'sine', g: at ? 0.65 : 0.9, env: 'perc' });
    A.noise(v, v.t, { type: 'lowpass', f: 130, q: 1, dur: 0.46, buf: 'brown', grains: 2, gap: 0.28, g: 0.4 }); A.done(v);
  }
  // a scream at the edge of hearing, far and low-passed: a hurt cry of something not human
  scream(game) {
    const A = this.A, e = A.ambience.env, a = R() * 6.2832, d = range(60, 110), pos = { x: e.x + Math.cos(a) * d, y: e.y + range(0, 8), z: e.z + Math.sin(a) * d };
    speak(A, voiceOf('warp', {}), 'hurt', { pos, vol: 0.09 + 0.06 * this.fear, pitch: range(0.8, 1.1) }); this.tell(game, 'scream', pos);
  }
  // breathing right behind you: the shadow figure's breath (audio.js), that stops the moment you turn to it
  breath(game) { const pos = this.behind(game, 2.5, 4.5); pos.y += 1.2; this.A.figureBreath?.(pos); this.tell(game, 'breath', pos); }
  // a rattle of bones in the dark, a few blocks off, out of view
  bones(game) {
    const A = this.A, pos = this.behind(game, 5, 9), v = A.voice(0, pos, 20, 0.14, 'amb'); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: range(1800, 2600), q: 4, dur: 0.6, grains: 5 + ((R() * 5) | 0), gap: range(0.05, 0.09), g: 0.7 });
    A.osc(v, v.t + 0.1, { f: 160, to: 110, dur: 0.12, w: 'triangle', g: 0.25, env: 'perc' }); A.done(v); this.tell(game, 'bones', pos);
  }
  // footsteps behind you that walk when you walk and stop when you stop (a follower for a few steps, then gone)
  followSteps(game, dt, f) {
    const A = this.A, p = game.player, wd = p.walkDist || 0, moving = wd !== this.walk; this.walk = wd;
    if (!this.follow) { if (f > 0.4 && moving && this.due('steps', dt, 70, 180)) { this.follow = { left: 4 + ((R() * 5) | 0), d: range(6, 11), last: wd, idle: 0 }; this.tell(game, 'steps', this.behind(game, 6, 11)); } return; }
    const F = this.follow;
    if (!moving) { F.idle += dt; if (F.idle > 2.5) this.follow = null; return; }          // you stopped: it stopped; after a while it is gone
    F.idle = 0;
    if (wd - F.last < 1.5) return;
    F.last = wd; if (--F.left < 0) { this.follow = null; return; }
    const pos = this.behind(game, F.d - 0.5, F.d + 0.5), w = game.world, under = w?.get ? w.get(Math.floor(pos.x), Math.floor(pos.y - 0.6), Math.floor(pos.z)) : 0;
    const famn = under > 0 && BLOCKS[under] ? familyOf(BLOCKS[under]) : 'dirt';
    A.later(A.now() + range(0.22, 0.4), () => { try { materialSound(A, famn, 'step', { pos, vol: 0.55 + 0.3 * f, bus: 'mob', speed: 'walk' }); } catch {} }, 'horror');
  }
  // the monsters' own sounds while fear is up: a sub growl under them, a wet breath for the close ones
  dreadLayer(pos, kind, wt = 1) {
    const A = this.A, f = this.fear; if (f < 0.2 || !A.ctx) return;
    const v = A.voice(1, pos, 30, 0.22 * f * Math.min(1.4, 0.6 + wt * 0.4), 'mob'); if (!v) return;
    const f0 = 38 + R() * 14;
    A.osc(v, v.t, { f: f0, to: f0 * 0.8, dur: kind === 'attack' ? 0.7 : 1.1, w: 'sawtooth', lp: 160, am: [range(9, 14), 0.5], att: 0.05, g: 0.8, env: 'hold' });
    if (kind !== 'idle' || (pos && A.dist(pos) < 6)) A.noise(v, v.t + 0.05, { type: 'bandpass', f: 420, q: 2, dur: 0.5, buf: 'pink', am: [range(5, 8), 0.7], g: 0.3, hold: true });   // wet breath
    A.done(v);
  }
}
