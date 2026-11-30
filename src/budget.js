// The main thread's non-rendering budget (performance owner 2026-11-29; Leif: "World update should be instant and run
// in parallel and never freeze"). Every tick the systems share BUDGET_MS (~2 ms) of the frame:
//   game.budget.begin()                    the systems' clock starts (main.js, before the systems loop; the player,
//                                          world update and entities before it are timed but not charged to it)
//   game.budget.rec(name, ms, sub)         what one system took this tick (main.js times every system and step);
//                                          sub: a part of a system already counted (its own telemetry only)
//   game.budget.deadline(cap)              performance.now() deadline for a sliced system: its own cap, but never past
//                                          what is left of the tick's budget (always at least MIN_SLICE_MS)
//   game.budget.left()                     ms left of the budget this tick
//   game.budget.add(name, fn, prio)        deferrable work: fn(deadline) -> true while there is more; run() gives it the
//                                          rest of the budget after the systems, lowest prio first, round robin
//   game.budget.report()                   per system: avg ms, max ms (and when), ticks over budget; the deferred jobs
//                                          (sub-entries: a system's parts, 'ent:<type>', and the frame's 'fx.*' ambient work)
// Reports carry report() (shots.js ctx.budget), so every Ctrl+B says which system spent the frame.
import { baseOf as orientBase } from './orient.js';
export const BUDGET_MS = 2, MIN_SLICE_MS = 0.25, JOB_CAP = 64;
export class Budget {
  constructor() { this.sys = new Map(); this.jobs = []; this.t0 = 0; this.used = 0; this.ticks = 0; this.overTicks = 0; this.rr = 0; }
  begin() { this.t0 = performance.now(); this.used = 0; this.ticks++; }
  rec(name, ms, sub = false) {
    let e = this.sys.get(name);
    if (!e) this.sys.set(name, e = { n: 0, ms: 0, max: 0, at: 0, over: 0, win: 0, winMax: 0 });
    e.n++; e.ms += ms; if (!sub) this.used += ms;
    if (ms > e.max) { e.max = ms; e.at = this.ticks; }
    if (ms > e.winMax) e.winMax = ms;
    if (ms > BUDGET_MS) e.over++;
  }
  left() { return Math.max(0, BUDGET_MS - (performance.now() - this.t0)); }
  deadline(cap = BUDGET_MS) { return performance.now() + Math.max(MIN_SLICE_MS, Math.min(cap, this.left())); }
  add(name, fn, prio = 5) {
    if (this.jobs.length >= JOB_CAP) return false;
    this.jobs.push({ name, fn, prio }); this.jobs.sort((a, b) => a.prio - b.prio); return true;
  }
  // the deferred jobs in what is left of the tick (at least one slice of the first job, so nothing starves)
  run() {
    const end = performance.now() - this.t0 > BUDGET_MS ? performance.now() + MIN_SLICE_MS : this.t0 + BUDGET_MS;
    let i = 0;
    while (this.jobs.length && i < this.jobs.length && performance.now() < end) {
      const j = this.jobs[i], t = performance.now(); let more = false;
      try { more = !!j.fn(end); } catch (e) { console.error('budget job ' + j.name, e); more = false; }
      this.rec('job:' + j.name, performance.now() - t);
      if (!more) this.jobs.splice(i, 1); else i++;
    }
    if (performance.now() - this.t0 > BUDGET_MS) this.overTicks++;
  }
  // the top systems by their worst tick, and (round 4) the top by average too, so a steady per-frame cost shows beside the spikes
  report(top = 32, topAvg = 12) {
    const rows = [...this.sys].map(([k, e]) => [k, { avg: +(e.ms / Math.max(1, e.n)).toFixed(3), max: +e.max.toFixed(1), at: e.at, over: e.over, win: +e.winMax.toFixed(1) }]);
    rows.sort((a, b) => b[1].max - a[1].max);
    const pick = rows.slice(0, top), have = new Set(pick.map(r => r[0]));
    for (const r of [...rows].sort((a, b) => b[1].avg - a[1].avg).slice(0, topAvg)) if (!have.has(r[0])) pick.push(r);
    for (const e of this.sys.values()) e.winMax = 0;          // the window max starts again after every report
    return { budgetMs: BUDGET_MS, ticks: this.ticks, overTicks: this.overTicks, jobs: this.jobs.map(j => j.name), sys: Object.fromEntries(pick) };
  }
}

// Could any loaded section that meets the box (x0..x1, y0..y1, z0..z1, blocks) hold block `id`? Uniform sections and
// section palettes are read directly (a palette may still list an id that was overwritten, so the answer is a
// superset); a raw 16-bit section (no palette) counts as yes. A box scan that would call world.get for every cell
// (main.js tickCages: 22869 cells every 2 s, up to 15 ms on Leif's M1) runs only when this says yes (round 6).
export function sectionsHold(w, x0, y0, z0, x1, y1, z1, id) {
  x0 = Math.floor(x0); y0 = Math.floor(y0); z0 = Math.floor(z0); x1 = Math.floor(x1); y1 = Math.floor(y1); z1 = Math.floor(z1);
  for (let sx = x0 >> 4; sx <= x1 >> 4; sx++) for (let sz = z0 >> 4; sz <= z1 >> 4; sz++) {
    const c = w.column?.(sx, sz) || w.cols?.getN?.(sx, sz); if (!c?.secs) continue;
    for (let sy = y0 >> 4; sy <= y1 >> 4; sy++) {
      const s = c.secs.get(sy); if (!s) continue;
      if (s.d === null) { if (orientBase(s.id) === id) return true; continue; }
      if (!s.pal) return true;
      for (let k = 0; k < s.n; k++) if (orientBase(s.pal[k]) === id) return true;
    }
  }
  return false;
}
