// The life of the people and the animals, as sound (Leif 2026-11-29): "all people must make noises and create
// ambience. Individually the villagers make too much noise and too many 'hm' sounds, but we need ... forks and
// people eating and chattering, and sounds of things being towed around, and ropes and books and paper and all
// kinds of things from the blocks and the city and environment and the market and the people"; and "cats purring
// and people sounding pleased and happy, or sad and afraid and screaming; and like this for all the animals".
//   - the 'hm' grunts: rate-limited to greetings and rare contented hums (idleAllowed; audio.js mob())
//   - activity sounds per villager, by what it does (its folk record's act: eat, sleep, socialize, trade, haul,
//     chop, mine, farm, build, cook ...) and its job (smith, carpenter, weaver, scribe ...): cutlery and plates,
//     chewing, chairs, a wordless murmur of talk, hammers, saws, looms, quills on paper, pages, books closing,
//     ropes creaking, barrels rolling, cart wheels, hooves, crates set down
//   - emotional voices from their real state: contented hums, laughter, sighs, sobs, gasps, whimpers, screams
//     (raids, monsters, fire); cats purr when content or petted, meow for attention, hiss when afraid; dogs pant
//     and yip when happy, whine when hurt, growl at threats; farm animals call softly or in distress
//   - every sound is positional, goes through the propagation engine (audio.js voice) and is rate-limited:
//     a few activity starts a tick, one emotional voice per ~0.6 s, each creature its own cooldown
//   - crowd: what the nearby people are doing, for the city beds (town.js reads A.folk.crowd)
// Pure parts (actSounds, folkMood, animalMood, soundsFor) are tested in test/audio.test.mjs.
import { voiceOf, speak, vowel } from './voices.js';

const R = Math.random;
const S = (k, sample, rate, vol, o = {}) => ({ k, sample, rate, vol, ...o });
const Y = (k, synth, rate, vol, o = {}) => ({ k, synth, rate, vol, ...o });
// what an activity sounds like: rate per second per person, level (before the mob bus and distance)
export const ACTS = {
  eat: [S('chew', ['eat_soft', 'eat_crunch'], 0.22, 0.09), Y('cutlery', 'cutlery', 0.3, 0.08), Y('plate', 'plate', 0.06, 0.08), S('sip', 'drink_gulp', 0.05, 0.07), S('chair', 'creak', 0.025, 0.06, { rateMul: 1.4, lp: 3000 })],
  sleep: [Y('snore', 'snore', 0.05, 0.05)],
  socialize: [Y('murmur', 'murmur', 0.45, 0.07), S('chair', 'creak', 0.015, 0.05, { rateMul: 1.4, lp: 3000 })],
  trade: [Y('murmur', 'murmur', 0.4, 0.07), S('coins', 'coins', 0.08, 0.07), S('cloth', 'cloth', 0.06, 0.06), S('crate', 'place_wood', 0.04, 0.08, { rateMul: 0.8 })],
  haul: [S('rope', 'creak', 0.2, 0.07, { rateMul: 0.8, lp: 2500 }), Y('barrel', 'barrel', 0.08, 0.1), Y('cart', 'cartwheel', 0.12, 0.09), S('crate', 'place_wood', 0.06, 0.08, { rateMul: 0.8 }), S('hooves', 'town_trot', 0.03, 0.07)],
  chop: [S('chop', 'chop', 0.5, 0.11)],
  mine: [S('pick', 'dig_stone', 0.5, 0.1)],
  farm: [S('hoe', 'dig_soft', 0.3, 0.09), S('rustle', 'step_grass', 0.25, 0.06, { rateMul: 1.1 })],
  build: [S('hammer', 'place_wood', 0.35, 0.1, { rateMul: 1.2 }), S('stone', 'place_stone', 0.12, 0.09), S('saw', 'town_saw', 0.05, 0.08)],
  cook: [S('pot', 'place_wood', 0.12, 0.07, { rateMul: 1.4 }), S('bubble', 'bubble', 0.15, 0.06), S('chop', 'chop', 0.08, 0.07, { rateMul: 1.3 })],
  light: [S('fizz', 'ui_tick', 0.08, 0.04, { rateMul: 0.6 })],
  defend: [S('gear', 'metal_gear', 0.1, 0.07)],
};
ACTS.repair = ACTS.build;
// what a job sounds like at its station (the folk's econJob, else its profession)
export const WORK = {
  smith: [S('anvil', 'anvil', 0.45, 0.14, { burst: 3, gap: 0.5 }), Y('bellows', 'bellows', 0.06, 0.07)],
  smelter: [S('tongs', 'metal_gear', 0.1, 0.07), S('coal', 'step_gravel', 0.08, 0.07, { rateMul: 0.7 }), Y('bellows', 'bellows', 0.08, 0.07)],
  carpenter: [S('saw', 'town_saw', 0.12, 0.1), S('hammer', 'place_wood', 0.3, 0.1, { rateMul: 1.2 }), S('plane', 'dig_wood', 0.15, 0.07, { rateMul: 0.9 })],
  woodcutter: ACTS.chop,
  weaver: [S('loom', 'dig_wood', 0.25, 0.07, { rateMul: 1.3, burst: 3, gap: 0.18 }), S('cloth', 'cloth', 0.1, 0.06)],
  tanner: [S('hide', 'cloth', 0.2, 0.06), S('rack', 'creak', 0.05, 0.05)],
  baker: [S('pot', 'place_wood', 0.12, 0.07, { rateMul: 1.4 }), S('dough', 'dig_soft', 0.12, 0.07, { rateMul: 1.1 }), S('bubble', 'bubble', 0.08, 0.05)],
  miller: [S('grind', 'step_gravel', 0.15, 0.07, { rateMul: 0.5, lp: 2500 }), S('sack', 'cloth', 0.05, 0.06)],
  farmer: ACTS.farm,
  fisher: [S('splash', 'splash_small', 0.1, 0.07), S('line', 'creak', 0.05, 0.05, { rateMul: 1.2 })],
  herder: [S('rustle', 'step_grass', 0.1, 0.06), S('gate', 'creak', 0.05, 0.05)],
  miner: ACTS.mine,
  merchant: ACTS.trade,
  scribe: [Y('quill', 'quill', 0.35, 0.07), S('page', 'paper', 0.08, 0.07), S('book', 'book', 0.03, 0.08)],
  generic: [S('tidy', 'place_wood', 0.1, 0.07, { rateMul: 1.1 }), S('cloth', 'cloth', 0.08, 0.06)],
};
const PROF_WORK = { toolsmith: 'smith', armorer: 'smith', weaponsmith: 'smith', fletcher: 'carpenter', mason: 'miner', shepherd: 'weaver', butcher: 'baker', farmer: 'farmer', fisherman: 'fisher', leatherworker: 'tanner', librarian: 'scribe', cartographer: 'scribe', cleric: 'scribe' };
// the sounds of one villager right now: its act's list, 'work' by its job
export function actSounds(act, prof, job) {
  if (act === 'work') return WORK[job] || WORK[PROF_WORK[prof]] || WORK.generic;
  return ACTS[act] || null;
}

// ---------------------------------------------------------------- moods
// a villager's mood from its real state. v: the folk record (act, needs n, survivor), ctx: { threat 0..1
// (nearest hunter: 1 at its side, 0 at 12 blocks), raid, fire, night }
export function folkMood(v, ctx = {}) {
  const act = v?.act?.name, n = v?.n || {}, threat = ctx.threat || 0;
  if (ctx.fire || ctx.raid || threat > 0.6) return { mood: 'panic', k: Math.max(threat, ctx.raid ? 0.8 : 0, ctx.fire ? 1 : 0) };
  if (threat > 0.15 || act === 'flee' || act === 'shelter') return { mood: 'afraid', k: Math.max(threat, 0.4) };
  if (v?.survivor || v?.homeless) return { mood: 'sad', k: 0.7 };
  if ((n.food ?? 1) < 0.25 || (n.rest ?? 1) < 0.2) return { mood: 'tired', k: 1 - Math.min(n.food ?? 1, n.rest ?? 1) };
  if ((act === 'socialize' && (n.company ?? 0) > 0.4) || act === 'trade') return { mood: 'happy', k: 0.6 };
  if ((n.food ?? 0.5) > 0.6 && (n.rest ?? 0.5) > 0.5 && (n.safety ?? 0.5) > 0.6 && /^(eat|sleep|work|cook|farm)$/.test(act || '')) return { mood: 'content', k: 0.5 };
  return null;
}
// mood -> emotional voices [kind, rate per s, vol]
export const MOOD_VOICES = {
  panic: [['scream', 0.22, 0.42], ['gasp', 0.2, 0.2]],
  afraid: [['gasp', 0.08, 0.16], ['whimper', 0.06, 0.14]],
  sad: [['sob', 0.025, 0.14], ['sigh', 0.025, 0.12]],
  tired: [['sigh', 0.04, 0.12]],
  happy: [['laugh', 0.06, 0.16], ['hum', 0.01, 0.1]],
  content: [['hum', 0.012, 0.1]],
};
const COOL = { panic: [1.5, 3], afraid: [3, 6], sad: [8, 16], tired: [8, 16], happy: [6, 12], content: [10, 25] };
// an animal's mood: type and state (tamed, sit, love, hurt, burn), ctx: { threat, owner (distance to its owner), night, raid }
export const CATS = /cat$/, DOGS = /greymaw|hound|dog/, FARM = /^(woolback|lowhorn|cluckling|snoutling|dunrunner|longear|muleling|craghorn|packhorn|fallow_deer|burrowkit|duskfox|wild_boar)$/;
export function animalMood(e, ctx = {}) {
  const t = e?.type || '', threat = ctx.threat || 0;
  if (e?.burn > 0 || (ctx.raid && FARM.test(t))) return { mood: 'panic', k: 1 };
  if (CATS.test(t)) {
    if (threat > 0.3) return { mood: 'afraid', k: threat };
    if (e.tamed && (e.sit || (e.love || 0) > 0 || (ctx.owner ?? 99) < 2.5)) return { mood: 'content', k: 0.6 };
    if (e.tamed && !e.sit && (ctx.owner ?? 99) < 5) return { mood: 'wanting', k: 0.4 };
    return null;
  }
  if (DOGS.test(t)) {
    if (e.hurt > 0 || (e.health != null && e.maxHealth && e.health < e.maxHealth * 0.4)) return { mood: 'hurt', k: 0.6 };
    if (threat > 0.2) return { mood: 'guard', k: Math.max(threat, 0.4) };
    if (e.tamed && ((e.love || 0) > 0 || (ctx.owner ?? 99) < 3)) return { mood: 'happy', k: 0.6 };
    if (e.tamed && e.sit) return { mood: 'content', k: 0.4 };
    return null;
  }
  if (FARM.test(t)) {
    if (threat > 0.25 || e.hurt > 0) return { mood: 'afraid', k: Math.max(threat, 0.5) };
    if ((e.love || 0) > 0) return { mood: 'happy', k: 0.5 };
    return null;
  }
  return null;
}
// animal mood -> [what, rate per s, vol]: sample names (the recorded calls), or a synth kind
export const ANIMAL_VOICES = {
  cat: { content: [['mob_purr', 0.05, 0.14, { rate: 1, long: true }]], wanting: [['mob_cat', 0.03, 0.14, { rate: 1.08 }]], afraid: [['mob_hiss', 0.1, 0.2, { rate: 1 }]], panic: [['mob_cat', 0.3, 0.26, { rate: 1.3 }]] },
  dog: { happy: [['pant', 0.05, 0.12], ['yip', 0.025, 0.16]], content: [['pant', 0.03, 0.1]], hurt: [['whine', 0.08, 0.16]], guard: [['mob_growl', 0.12, 0.22, { rate: 1.1 }]], panic: [['whine', 0.3, 0.2]] },
  farm: { afraid: [['call', 0.15, 0.26, { rate: 1.22 }], ['flap', 0.1, 0.1]], happy: [['call', 0.04, 0.16, { rate: 1.1 }]], panic: [['call', 0.35, 0.3, { rate: 1.3 }], ['flap', 0.2, 0.12]] },
};

// ---------------------------------------------------------------- synth recipes (A: the engine, v: its voice)
const SYNTH = {
  cutlery(A, v, t, g) { A.ring(v, t, { f: 2600 + R() * 1600, ratios: [1, 1.73, 2.9], dur: 0.1 + R() * 0.06, g: g * 0.9 }); if (R() < 0.4) A.ring(v, t + 0.05 + R() * 0.06, { f: 3000 + R() * 1400, ratios: [1, 2.1], dur: 0.08, g: g * 0.6 }); },
  plate(A, v, t, g) { A.ring(v, t, { f: 1000 + R() * 400, ratios: [1, 2.3, 4.1, 5.7], dur: 0.22 + R() * 0.1, g }); A.noise(v, t, { type: 'bandpass', f: 1800, q: 1.5, dur: 0.03, g: g * 0.8 }); },
  quill(A, v, t, g) { A.noise(v, t, { type: 'bandpass', f: 3200 + R() * 800, q: 2.2, grains: 4 + ((R() * 4) | 0), gap: 0.05 + R() * 0.04, buf: 'white', g: g * 0.7 }); },
  barrel(A, v, t, g) { A.noise(v, t, { type: 'lowpass', f: 260, q: 0.7, dur: 0.6 + R() * 0.4, att: 0.08, buf: 'brown', am: [6 + R() * 3, 0.6], g: g * 1.6, hold: true }); A.osc(v, t, { f: 72, to: 60, dur: 0.5, w: 'sine', g: g * 0.5, att: 0.05, env: 'hold' }); },
  cartwheel(A, v, t, g) { A.noise(v, t, { type: 'lowpass', f: 320, q: 0.6, dur: 1 + R() * 0.6, att: 0.15, buf: 'brown', am: [4 + R() * 2, 0.5], g: g * 1.4, hold: true }); if (A.bank?.has('creak')) A.bank.layers(v, [['creak', 0.9 + R() * 0.2, 0.5, 0.3 + R() * 0.4]], { lp: 2200 }); },
  bellows(A, v, t, g) { A.noise(v, t, { type: 'lowpass', f: 700, to: 400, q: 0.5, dur: 0.6 + R() * 0.3, att: 0.25, buf: 'pink', g: g * 1.2, hold: true }); },
  snore(A, v, t, g) { A.osc(v, t, { f: 90 + R() * 20, to: 80, dur: 0.6 + R() * 0.3, w: 'sawtooth', form: vowel('u', 1), att: 0.15, am: [26, 0.8], g: g * 0.5, env: 'hold' }); },
  pant(A, v, t, g) { A.noise(v, t, { type: 'bandpass', f: 1100, q: 1.2, grains: 5 + ((R() * 3) | 0), gap: 0.2 + R() * 0.05, buf: 'pink', g: g * 0.9 }); },
  flap(A, v, t, g) { A.noise(v, t, { type: 'bandpass', f: 900, q: 0.8, grains: 4 + ((R() * 3) | 0), gap: 0.07, buf: 'pink', g: g * 1.1 }); },
  // a wordless murmur of talk: a few quick syllables in the speaker's own register, breathy, low (no words)
  murmur(A, v, t, g, p = 1) {
    const n = 2 + ((R() * 2) | 0), f0 = (118 + R() * 60) * p, vs = ['m', 'er', 'aw', 'u', 'o', 'e', 'ae'];   // two or three syllables (nodes: 4 each, one breath)
    let tt = t;
    for (let i = 0; i < n; i++) {
      const dur = 0.07 + R() * 0.1, f = f0 * (0.92 + R() * 0.2), vo = vs[(R() * vs.length) | 0], fs = Math.sqrt(p);
      A.osc(v, tt, { f, to: f * (0.9 + R() * 0.2), dur, w: 'sawtooth', form: vowel(vo, fs), att: 0.015, g: g * 0.55 });
      if (i === 0) A.noise(v, tt, { type: 'bandpass', f: vowel(vo, fs)[1][0], q: 1.6, dur: dur * n, att: 0.01, buf: 'pink', g: g * 0.22, hold: true });
      tt += dur + 0.02 + R() * 0.05;
    }
  },
  // emotions, people
  hum(A, v, t, g, p = 1) { A.osc(v, t, { f: 150 * p, mid: [172 * p, 0.4], to: 140 * p, dur: 0.5 + R() * 0.2, w: 'sawtooth', form: vowel('m', Math.sqrt(p)), att: 0.08, g: g * 0.7, env: 'hold' }); },
  laugh(A, v, t, g, p = 1) {
    const n = 3 + ((R() * 3) | 0); let tt = t, f = (220 + R() * 40) * p;
    for (let i = 0; i < n; i++) { A.osc(v, tt, { f, to: f * 0.9, dur: 0.09 + R() * 0.03, w: 'sawtooth', form: vowel(i % 2 ? 'a' : 'ae', Math.sqrt(p)), att: 0.012, g: g * (1 - i * 0.12) }); A.noise(v, tt, { type: 'bandpass', f: 1500, q: 1.2, dur: 0.08, att: 0.01, buf: 'pink', g: g * 0.35 }); tt += 0.13 + R() * 0.04; f *= 0.96; }
  },
  sigh(A, v, t, g, p = 1) { A.osc(v, t, { f: 200 * p, to: 135 * p, dur: 0.9, w: 'sawtooth', form: vowel('aw', Math.sqrt(p)), formTo: vowel('u', Math.sqrt(p)), att: 0.25, g: g * 0.5, env: 'hold' }); A.noise(v, t, { type: 'bandpass', f: 1100, to: 700, q: 1, dur: 1, att: 0.3, buf: 'pink', g: g * 0.6, hold: true }); },
  sob(A, v, t, g, p = 1) { let tt = t; for (let i = 0; i < 3; i++) { A.osc(v, tt, { f: 265 * p, to: 205 * p, dur: 0.17, w: 'sawtooth', form: vowel('u', Math.sqrt(p)), att: 0.03, am: [11, 0.6], g: g * 0.8 }); tt += 0.3 + R() * 0.08; } A.noise(v, tt, { type: 'highpass', f: 1800, q: 0.5, dur: 0.25, att: 0.1, buf: 'pink', g: g * 0.5 }); },
  gasp(A, v, t, g, p = 1) { A.noise(v, t, { type: 'highpass', f: 1500, q: 0.5, dur: 0.22, att: 0.03, buf: 'pink', g: g * 1.1 }); A.osc(v, t + 0.12, { f: 300 * p, to: 330 * p, dur: 0.1, w: 'sawtooth', form: vowel('a', Math.sqrt(p)), att: 0.01, g: g * 0.5 }); },
  whimper(A, v, t, g, p = 1) { A.osc(v, t, { f: 300 * p, to: 345 * p, dur: 0.4, w: 'sawtooth', form: vowel('u', Math.sqrt(p)), formTo: vowel('er', Math.sqrt(p)), att: 0.05, am: [9, 0.5], g: g * 0.7, env: 'hold' }); },
  scream(A, v, t, g, p = 1) { A.osc(v, t, { f: 420 * p, mid: [600 * p, 0.3], to: 520 * p, dur: 0.75, w: 'sawtooth', form: vowel('a', Math.sqrt(p)), att: 0.03, vib: [7, 25 * p], g: g * 1.1, env: 'hold' }); A.noise(v, t, { type: 'bandpass', f: 2500, q: 1.2, dur: 0.6, att: 0.04, buf: 'white', g: g * 0.5, hold: true }); },
  // emotions, dogs
  yip(A, v, t, g) { A.osc(v, t, { f: 700, to: 920, dur: 0.11, w: 'sawtooth', form: vowel('i', 1.2), att: 0.008, g: g * 1.2 }); if (R() < 0.5) A.osc(v, t + 0.16, { f: 760, to: 900, dur: 0.1, w: 'sawtooth', form: vowel('i', 1.2), att: 0.008, g: g }); },
  whine(A, v, t, g) { A.osc(v, t, { f: 620, mid: [880, 0.5], to: 560, dur: 0.6, w: 'sawtooth', form: vowel('u', 1.3), formTo: vowel('i', 1.3), att: 0.06, vib: [6, 12], g: g * 0.9, env: 'hold' }); },
};

// ---------------------------------------------------------------- in the game
const REACH = 28, STARTS = 3, VOICE_GAP = 0.6;
export class FolkLife {
  constructor(A) { this.A = A; this.seen = new WeakMap(); this.voiceAt = 0; this.greetAt = 0; this.crowd = { n: 0, talk: 0, eat: 0, work: 0, haul: 0, x: 0, y: 0, z: 0 }; this.n = 0; this.starts = 0; this.hushed = 0; this.err = null; }
  state(e) { let s = this.seen.get(e); if (!s) { s = { cool: 0, greet: 0 }; this.seen.set(e, s); } return s; }
  // the 'hm' (audio.js mob(type, 'idle')): a greeting (the villager turned to you: attackAnim) passes with its own
  // cooldown and a shared gap; the random idle grunt of a villager never does (its contented hum lives here)
  idleAllowed(e, now) {
    if (!e?.def?.folk) return true;
    const s = this.state(e);
    if (!(e.attackAnim > 0)) { this.hushed++; return false; }
    if (now < s.greet || now - this.greetAt < 2.5) { this.hushed++; return false; }
    s.greet = now + 8 + R() * 8; this.greetAt = now; return true;
  }
  tick(game, dt = 0.05) {
    const A = this.A, list = game.entities?.list, p = game.player?.pos; if (!list || !p || !A.ctx) return;
    const now = A.now(); this.starts = 0;
    // the hunters about, once: each creature's threat is its nearest one
    const hunters = [];
    for (let i = 0; i < list.length && i < 200; i++) { const h = list[i]; if (h.def?.hostile && !h.dead && h.pos && A.dist(h.pos) < REACH + 14) hunters.push(h); }
    const threatOf = (e) => { let b = 12; for (const h of hunters) { const d = Math.hypot(h.pos.x - e.pos.x, h.pos.y - e.pos.y, h.pos.z - e.pos.z); if (d < b) b = d; } return 1 - b / 12; };
    const raid = !!(game.raids?.active && (game.raids.near?.(p) || game.raids.anyActive?.()));
    const night = (game.daylight ?? 1) < 0.3;
    const C = { n: 0, talk: 0, eat: 0, work: 0, haul: 0, x: 0, y: 0, z: 0 }; let near = 0;
    for (let i = 0; i < list.length && i < 200; i++) {
      const e = list[i]; if (e.dead || !e.pos) continue;
      const d = A.dist(e.pos); if (d > REACH) continue;
      if (e.def?.folk) {
        const v = e.folk; near++;
        if (v) {
          const act = v.act?.name || 'wander';
          C.n++; C.x += e.pos.x; C.y += e.pos.y; C.z += e.pos.z;
          if (act === 'socialize' || act === 'trade') C.talk++; else if (act === 'eat') C.eat++; else if (act === 'haul') C.haul++; else if (/^(work|chop|mine|farm|build|repair|cook)$/.test(act)) C.work++;
          this.activity(e, v, act, d, dt, now);
          this.emote(e, folkMood(v, { threat: threatOf(e), raid: raid || !!(v.sid && game.raids?.active?.(v.sid)), fire: e.burn > 0, night }), d, dt, now, this.folkVoice(v));
        }
      } else if (CATS.test(e.type) || DOGS.test(e.type) || FARM.test(e.type)) {
        const owner = e.tamed ? d : 99;      // the player is every pet's owner here
        this.animal(e, animalMood(e, { threat: threatOf(e), owner, night, raid }), d, dt, now);
      }
    }
    this.n = near;
    if (C.n) { C.x /= C.n; C.y /= C.n; C.z /= C.n; }
    this.crowd = C;
  }
  // a hushed word to a neighbour as a stranger goes by (src/villagers/gaze.js): the murmur, quiet and short-reached
  whisper(e) { if (!e?.pos || !this.A.ctx) return; this.fire({ x: e.pos.x, y: e.pos.y + 1.5, z: e.pos.z }, { synth: 'murmur', vol: 0.05 }, 0, this.folkVoice(e.folk) * 1.04); }
  // a villager's register from its seed: two in five higher voices
  folkVoice(v) { const s = (v?.seed ?? 0) >>> 0; return ((s % 5) < 2 ? 1.22 : 0.92) * (0.94 + ((s >> 3) % 13) / 100); }
  activity(e, v, act, d, dt, now) {
    if (this.starts >= STARTS) return;
    const list = actSounds(act, v.prof, v.econJob); if (!list) return;
    const pos = { x: e.pos.x, y: e.pos.y + 0.9, z: e.pos.z };
    for (const r of list) {
      if (this.starts >= STARTS) break;
      if (R() >= r.rate * dt) continue;
      this.starts++; this.fire(pos, r, d, this.folkVoice(v));
    }
  }
  // one activity sound at pos: recorded where a recording fits, else its synth, on the mob bus (positional, through
  // the propagation engine), never a duck of the beds (prio 0)
  fire(pos, r, d, pitch = 1) {
    const A = this.A, v = A.voice(0, pos, 30, r.vol, 'mob', { air: true }); if (!v) return;
    if (r.synth) { SYNTH[r.synth]?.(A, v, v.t, 0.5, pitch); A.done(v); return; }
    const names = Array.isArray(r.sample) ? r.sample : [r.sample], name = names[(R() * names.length) | 0];
    if (!A.bank?.has(name)) { A.done(v); return; }
    const n = r.burst || 1, rate = (r.rateMul || 1) * (0.94 + R() * 0.12);
    A.bank.layers(v, Array.from({ length: n }, (_, k) => [name, rate * (k ? 0.97 + R() * 0.06 : 1), k ? 0.75 : 1, k * (r.gap || 0.3) * (0.85 + R() * 0.3)]), { lp: r.lp || 0 });
    A.done(v);
  }
  // one emotional voice when its mood, its cooldown and the shared gap allow
  emote(e, m, d, dt, now, pitch = 1) {
    if (!m) return;
    const s = this.state(e), vs = MOOD_VOICES[m.mood]; if (!vs || now < s.cool || now - this.voiceAt < VOICE_GAP) return;
    for (const [kind, rate, vol] of vs) {
      if (R() >= rate * dt * (0.5 + m.k)) continue;
      const A = this.A, pos = { x: e.pos.x, y: e.pos.y + 1.5, z: e.pos.z }, loud = kind === 'scream';
      const v = A.voice(loud ? 1 : 0, pos, loud ? 64 : 28, vol * (0.7 + m.k * 0.5), 'mob', { air: true }); if (!v) return;
      SYNTH[kind]?.(A, v, v.t, 0.5, pitch); A.done(v);
      const [c0, c1] = COOL[m.mood] || [6, 12]; s.cool = now + c0 + R() * (c1 - c0); this.voiceAt = now;
      return;
    }
  }
  animal(e, m, d, dt, now) {
    if (!m) return;
    const kind = CATS.test(e.type) ? 'cat' : DOGS.test(e.type) ? 'dog' : 'farm', vs = ANIMAL_VOICES[kind]?.[m.mood]; if (!vs) return;
    const s = this.state(e); if (now < s.cool || now - this.voiceAt < VOICE_GAP * 0.7) return;
    for (const [what, rate, vol, o = {}] of vs) {
      if (R() >= rate * dt * (0.5 + m.k)) continue;
      const A = this.A, pos = { x: e.pos.x, y: e.pos.y + (e.h || 0.8) * 0.7, z: e.pos.z }, baby = e.age < 0 ? 1.3 : 1;
      if (what === 'call') { A.mob(e.type, m.mood === 'happy' ? 'idle' : 'hurt', d); }     // its own recorded call, pitched by the engine
      else if (SYNTH[what]) { const v = A.voice(0, pos, 28, vol, 'mob', { air: true }); if (v) { SYNTH[what](A, v, v.t, 0.5, baby); A.done(v); } }
      else if (A.bank?.has(what)) { const v = A.voice(0, pos, 32, vol, 'mob', { air: true }); if (v) { A.bank.layers(v, [[what, (o.rate || 1) * baby * (0.96 + R() * 0.08), 1]], { lp: o.long ? 3500 : 0 }); A.done(v); } }
      else continue;
      const [c0, c1] = COOL[m.mood] || [5, 10]; s.cool = now + c0 + R() * (c1 - c0); this.voiceAt = now;
      return;
    }
  }
}
// the voice kinds this module renders (for tests and the catalogue)
export const EMOTE_KINDS = Object.keys(SYNTH);
export { speak, voiceOf };
