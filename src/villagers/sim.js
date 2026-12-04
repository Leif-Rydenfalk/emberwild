// Far away: a settlement nobody watches is simulated by the hour (1000 ticks) instead of by the tick. The folk
// gather by their leanings, eat, and their builders pay for build steps that are put in place on the next
// visit (build.js advanceFar / advance). Bounded: at most MAX_HOURS are caught up per visit, and an hour costs
// a few dozen operations whatever the size of the place.
import { LEAN } from './needs.js';
import { advanceFar, matOf } from './build.js';
import { hasVillagers, villCoarseSim } from '../core/core.js';

const PROF_CODE = { none: 0, farmer: 1, shepherd: 2, fisherman: 3, butcher: 4, mason: 5, toolsmith: 6, weaponsmith: 7, armorer: 8, fletcher: 9, leatherworker: 10, cleric: 11, librarian: 12, cartographer: 13 };
const MAT_CODE = { wood: 1, stone: 2, craft: 3 };
const COARSE_STATE = new Float32Array(16);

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
const MC = new Map();
const matOfCached = b => { let m = MC.get(b); if (m === undefined) MC.set(b, m = matOf(b)); return m; };
// catch up from `last` to `now` ticks; uses Rust/WASM villCoarseSim when loaded, else JS coarseHour; returns hours simulated
export function catchUp(s, last, now) {
  if (!(now > last)) return 0;
  const hours = Math.min(MAX_HOURS, Math.floor((now - last) / HOUR));
  if (hours <= 0) return 0;
  const h0 = Math.floor(((last % 24000) + 24000) % 24000 / HOUR);
  const vx = s.vx;
  if (vx && hasVillagers()) {
    const st = vx.stock;
    const adults = s.folk.filter(v => v.alive && !v.baby);
    const popTotal = s.folk.filter(v => v.alive).length;
    const job = vx.jobs.find(j => !j.done && j.i < j.steps.length);
    const folkBytes = new Uint8Array(adults.length);
    for (let i = 0; i < adults.length; i++) folkBytes[i] = adults[i].simple ? 255 : (PROF_CODE[adults[i].prof || 'none'] ?? 0);
    const rem = job ? Math.max(0, job.steps.length - job.i) : 0;
    const mats = new Uint8Array(rem);
    for (let k = 0; k < rem; k++) { const b = job.steps[job.i + k][3]; mats[k] = b ? (MAT_CODE[matOfCached(b)] || 0) : 0; }
    COARSE_STATE.fill(0);
    COARSE_STATE[0] = s.food || 0;
    COARSE_STATE[1] = st.wood || 0;
    COARSE_STATE[2] = st.stone || 0;
    COARSE_STATE[3] = st.craft || 0;
    COARSE_STATE[4] = st.raw || 0;
    COARSE_STATE[5] = vx.fields?.length || 0;
    COARSE_STATE[6] = popTotal;
    COARSE_STATE[7] = (h0 + 6) % 24;
    COARSE_STATE[8] = hours;
    COARSE_STATE[9] = 0;
    COARSE_STATE[10] = rem;
    const r = villCoarseSim(COARSE_STATE, folkBytes, mats);
    if (r) {
      s.food = r.state[0];
      st.wood = r.state[1];
      st.stone = r.state[2];
      st.craft = r.state[3];
      st.raw = r.state[4];
      if (job && r.paid > 0) job.i = Math.min(job.steps.length, job.i + r.paid);
      vx.hoursFar = (vx.hoursFar || 0) + hours;
      return hours;
    }
  }
  for (let h = 0; h < hours; h++) coarseHour(s, (h0 + h + 6) % 24);
  return hours;
}
