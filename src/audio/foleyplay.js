// Plays the physical-model foley (src/foley/mechanics.js): a pool of three seeded variants per sound, rendered in the
// synth worker (render.js, never on the main thread; synchronous in node). Until one is ready the caller falls back
// to the old sound. Leif 11-28: the wood breaking must sound like wood breaking, the crossbow like its mechanism.
import { FOLEY } from '../foley/mechanics.js';
import { pooled } from './render.js';

export function foleyBuffer(ctx, name, seed = 1) {
  const fn = FOLEY[name]; if (!fn) return null;
  const d = fn(ctx.sampleRate, seed), b = ctx.createBuffer(1, d.length, ctx.sampleRate); b.getChannelData(0).set(d); return b;
}
// game sound name -> model and level; while the model is still rendering, SAMPLED[name] (sfx.js) plays
export const FOLEY_SFX = { crossbow_fire: { model: 'crossbowFire', vol: 0.5 }, crossbow_load: { model: 'crossbowLoad', vol: 0.4 } };
// wood families whose break is the model, with their pitch
export const FOLEY_BREAK = { wood: 0.94, planks: 1.04, bamboo: 1.22 };

export function foleyPlay(A, model, o = {}) {
  if (!A?.ctx) return false;
  const buf = pooled(A.ctx, { kind: 'foley', key: model }, 3, (i) => foleyBuffer(A.ctx, model, 101 + i * 7919));
  if (!buf) return false;
  const v = A.voice(o.prio ?? 2, o.pos, o.maxD ?? 32, o.vol ?? 0.5, o.bus || 'sfx'); if (!v) return false;
  const ok = A.sample(v, v.t, buf, { g: 1, rate: (o.rate ?? 1) * (0.96 + Math.random() * 0.08) });
  A.done(v);
  return ok;
}
