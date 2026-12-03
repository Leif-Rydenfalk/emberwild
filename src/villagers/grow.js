// Buildings grow with the family (Leif's approved idea 3): a child adds a bedroom to a house, a good harvest raises a
// granary beside one, wealth raises a tower. The parts are the modules of structgen/additions.js, planned against the
// live land (nothing built is replaced) and put up by the folk block by block like their houses. One look per
// planNext (every 200 ticks); costs nothing until a village has a reason to grow.
import { planAddition } from '../structgen/additions.js';
import { stepsFromCells } from './build.js';

export const GROW = { food: 40, wealth: 0.8, retry: 6000, bedrooms: 3 };
// what this village has grown a reason for, or null
export function growWant(s) {
  const vx = s.vx, g = vx.grown || {};
  const children = s.folk.filter((v) => v.alive && v.baby && !v.townKey).length;
  if (children > (g.bedroom || 0) && (g.bedroom || 0) < GROW.bedrooms) return 'bedroom';
  if (s.food >= GROW.food && !g.granary) return 'granary';
  if (vx.prosperity >= GROW.wealth && !g.tower) return 'tower';
  return null;
}
const overlaps = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.z0 <= b.z1 && a.z1 >= b.z0;
// the sides of a house box a part may stand at
export function sides(box) {
  const mx = (box.x0 + box.x1) >> 1, mz = (box.z0 + box.z1) >> 1, y = box.y + 1;
  return [
    { at: [box.x1, y, mz], face: [1, 0, 0] }, { at: [box.x0, y, mz], face: [-1, 0, 0] },
    { at: [mx, y, box.z1], face: [0, 0, 1] }, { at: [mx, y, box.z0], face: [0, 0, -1] },
  ];
}
// plan the wanted part beside one of the village's houses and queue it as a building job; returns the job or null
export function planGrowth(s, get, { claimed = () => false, taken = [], ticks = 0 } = {}) {
  const vx = s.vx; if (!vx || ticks < (vx.nextGrow || 0)) return null;
  if (vx.jobs.some((j) => j.kind === 'grow' && !j.done)) return null;   // one at a time
  const part = growWant(s); if (!part) return null;
  vx.nextGrow = ticks + GROW.retry;
  const houses = vx.jobs.filter((j) => j.done && j.kind === 'house' && j.box);
  for (let k = 0; k < houses.length; k++) {
    const house = houses[(k + (vx.grown?.[part] || 0)) % houses.length];
    for (const side of sides(house.box)) {
      const r = planAddition(part, { get, ...side });
      if (r.why || claimed((r.box.x0 + r.box.x1) >> 1, (r.box.z0 + r.box.z1) >> 1)) continue;
      if (taken.some((t) => t !== house.box && overlaps(r.box, t))) continue;
      const grown = vx.grown || (vx.grown = {});
      grown[part] = (grown[part] || 0) + 1;
      const job = { id: `grow:${s.id}:${part}:${grown[part]}`, kind: 'grow', role: part, box: r.box, y: r.box.y, steps: stepsFromCells(r.cells, get), i: 0, ap: 0, placed: 0, skipped: 0, scaffold: [], done: false, door: null, beds: 0 };
      vx.jobs.push(job);
      return job;
    }
  }
  return null;
}
