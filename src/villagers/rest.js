// Resting at home (architecture pass slice 2, 2026-12-03; Leif 2026-12-01: "why arent they more comfortable with furniture and
// sit on stairs ... they should use it to rest and replenish health"). Pure helpers, no DOM: a folk that wants a rest picks
// ONE spot when the rest begins (a free chair or stool, else the hearth to warm at), walks there, sits (e.sit, read by the
// rig in mobs/art/anim.js) or stands facing the fire, puts its tool away, and heals slowly. Nothing is scanned per frame:
// the settlement's seats and fires are collected by the slice scan (mobs/folk.js scanStep) once, and this file only walks
// those short lists when a rest starts.
import { BLOCKS, BY_NAME as B } from '../blocks.js';

export const SEAT_TOP = 0.5;                       // a chair or stool seat top, in blocks above its cell floor
export const REST_HEAL_TICKS = 100;                // one health point per this many ticks of sitting (60 asleep)
const DX = [1, -1, 0, 0], DZ = [0, 0, 1, -1];
export const isSeat = id => id === B.stool || (B.chair_0 !== undefined && id >= B.chair_0 && id <= B.chair_0 + 3);
export const isWarm = id => id === B.campfire;
// which way a sitter faces: a chair's back is on side d (0 +x, 1 -x, 2 +z, 3 -z), so it looks the other way; a stool looks at the fire
export function seatFacing(id, fid = 0) { if (id === B.stool) return [DX[fid & 3], DZ[fid & 3]]; const d = id - B.chair_0; return [-DX[d], -DZ[d]]; }
const dist = (p, x, y, z) => Math.hypot(p[0] + 0.5 - x, (p[1] - y) * 3, p[2] + 0.5 - z);   // a floor up or down counts three times
// the seat a folk would take: the nearest free one within `max` blocks on its storey or the next; null when none
export function pickSeat(s, v, e, max = 40) {
  let best = null, bd = max;
  for (const p of s.seats || []) {
    const d = dist(p, e.pos.x, e.pos.y, e.pos.z); if (d >= bd) continue;
    const k = p[0] + ',' + p[1] + ',' + p[2], by = s.seatBy?.get(k);
    if (by && by !== v && by.alive !== false && by.seat === k && by.act?.name === 'rest') continue;
    best = p; bd = d;
  }
  return best;
}
export function claimSeat(s, v, p) { const k = p[0] + ',' + p[1] + ',' + p[2]; (s.seatBy ||= new Map()).set(k, v); v.seat = k; }
export function freeSeat(s, v) { if (v.seat && s.seatBy?.get(v.seat) === v) s.seatBy.delete(v.seat); v.seat = null; }
export function pickWarm(s, e, max = 40) {
  let best = null, bd = max;
  for (const p of s.warm || []) { const d = dist(p, e.pos.x, e.pos.y, e.pos.z); if (d < bd) { best = p; bd = d; } }
  return best;
}
// put the body on the seat: feet on its top, still, facing out; the entity is placed again every tick it sits, so physics cannot
// push it into the chair
export function sitOn(e, p, id, fid = 0) {
  e.pos.x = p[0] + 0.5; e.pos.z = p[2] + 0.5; e.pos.y = p[1] + SEAT_TOP;
  e.vel.x = e.vel.y = e.vel.z = 0; e.sit = true; e.onGround = true;
  const [fx, fz] = seatFacing(id, fid); return [fx, fz];
}
export function standUp(e) { if (e.sit) e.sit = false; }
// slow healing while resting at home; the cap is the folk's own maximum
export function heal(e, ticks, every = REST_HEAL_TICKS) {
  const max = e.maxHealth ?? e.def?.health ?? 20;
  if (e.health < max && ticks % every === 0) e.health = Math.min(max, e.health + 1);
}
// a roof over the head: a solid, non-leaf block 2..5 cells above the feet (3 reads; run in the slow slot, not per frame)
export function indoors(world, e) {
  const x = Math.floor(e.pos.x), y = Math.floor(e.pos.y), z = Math.floor(e.pos.z);
  for (let k = 2; k <= 5; k++) { const b = world.get(x, y + k, z); if (b > 0) { const d = BLOCKS[b]; if (d && d.solid !== false && !/leaves|fence|ladder|chair|stool|table/.test(d.name)) return true; } }
  return false;
}
