// The ambience's procedural loops as synth-worker jobs (src/synthworker.js, job kind 'loop'; audio/loopjobs.js asks for
// them): the same builders and seeds as on the main thread. Pure but for ctx.createBuffer.
import { windLoop, patterLoop, grain } from './weather.js';
import { bodyLoop, pressureLoop } from './waterscape.js';
import { droneLoop } from './horror.js';
// the ambience's procedural loops (audio/loopjobs.js): the same builders and seeds as on the main thread
const GRAINS = new Map();
export function loopJob(ctx, j) {
  if (j.fn === 'wind') return windLoop(ctx, j.k);
  if (j.fn === 'body') return bodyLoop(ctx, j.k);
  if (j.fn === 'drone') return droneLoop(ctx);
  if (j.fn === 'pressure') return pressureLoop(ctx);
  if (j.fn === 'patter') {
    const k = j.cls + ':' + ctx.sampleRate; let v = GRAINS.get(k);
    if (!v) { v = []; for (let i = 0; i < 5; i++) v.push(grain(j.cls, ctx.sampleRate, 11 + i * 37)); GRAINS.set(k, v); }
    return patterLoop(ctx, j.cls, j.density, v);
  }
  return null;
}
