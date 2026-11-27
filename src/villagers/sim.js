// Far away: a settlement nobody watches is simulated by the hour (1000 ticks) instead of by the tick. The folk
// gather by their leanings, eat, and their builders pay for build steps that are put in place on the next
// visit (build.js advanceFar / advance). Bounded: at most MAX_HOURS are caught up per visit, and an hour costs
// a few dozen operations whatever the size of the place.
import { LEAN } from './needs.js';
import { advanceFar } from './build.js';

export const HOUR = 1000, MAX_HOURS = 72;               // three days of catching up at most
export const EAT_PER_HOUR = 0.12;                       // food a folk eats in an hour (about three a day)
// one hour of work by the folk of settlement record s (s.vx holds stock and jobs; s.food the larder)
export function coarseHour(s, hourOfDay = 8) {
  const vx = s.vx; if (!vx) return;
  const st = vx.stock;
  const adults = s.folk.filter(v => v.alive && !v.baby);
  const day = hourOfDay >= 6 && hourOfDay < 18;
  s.food = Math.max(0, (s.food || 0) - EAT_PER_HOUR * s.folk.filter(v => v.alive).length);
  vx.hoursFar = (vx.hoursFar || 0) + 1;
  if (!day) return;
  const job = vx.jobs.find(j => !j.done && j.i < j.steps.length);
  for (const v of adults) {
    if (v.simple) continue;
    const L = LEAN[v.prof || 'none'] || {};
    const pick = best(L, job, st, s);
    if (pick === 'farm') { st.raw = (st.raw || 0) + 0.8 * Math.min(2, vx.fields.length); s.food = Math.min(64, s.food + 0.15 * vx.fields.length); }
    else if (pick === 'cook') { if ((st.raw || 0) >= 3) { st.raw -= 3; s.food = Math.min(64, s.food + 5); } }
    else if (pick === 'chop') st.wood = (st.wood || 0) + 6;
    else if (pick === 'mine') st.stone = (st.stone || 0) + 5;
    else if (pick === 'build' && job) advanceFar(job, st, 18);
  }
}
// what an unwatched folk does with its hour: food first when the larder is thin, then what the build lacks
function best(L, job, st, s) {
  if ((s.food || 0) < 8) return (st.raw || 0) >= 3 ? 'cook' : 'farm';
  const need = job ? needOf(job, st) : null;
  if (need === 'wood') return 'chop';
  if (need === 'stone') return 'mine';
  if (job) return (L.build || 1) >= (L.farm || 1) ? 'build' : 'farm';
  const w = (st.wood || 0) < 40, r = (st.stone || 0) < 40;
  return w && (L.chop || 1) >= (L.mine || 1) ? 'chop' : r ? 'mine' : (L.farm || 0) > 1 ? 'farm' : 'chop';
}
// the material the next unpaid steps of a job are short of
export function needOf(job, st) {
  for (let i = job.i, n = 0; i < job.steps.length && n < 40; i++, n++) {
    const b = job.steps[i][3]; if (!b) continue;
    const m = matOfCached(b);
    if (m === 'wood' && (st.wood || 0) < 1) return 'wood';
    if (m === 'stone' && (st.stone || 0) < 1) return 'stone';
    if (m === 'craft' && (st.craft || 0) < 1 && ((st.wood || 0) < 1 || (st.stone || 0) < 1)) return (st.wood || 0) < 1 ? 'wood' : 'stone';
  }
  return null;
}
import { matOf } from './build.js';
const MC = new Map();
const matOfCached = b => { let m = MC.get(b); if (m === undefined) MC.set(b, m = matOf(b)); return m; };
// catch up from `last` to `now` ticks; returns hours simulated
export function catchUp(s, last, now) {
  if (!(now > last)) return 0;
  const hours = Math.min(MAX_HOURS, Math.floor((now - last) / HOUR));
  const h0 = Math.floor(((last % 24000) + 24000) % 24000 / HOUR);
  for (let h = 0; h < hours; h++) coarseHour(s, (h0 + h + 6) % 24);
  return hours;
}
