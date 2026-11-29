// Getting around: tracks and mine carts (plain, chest, funnel, blastkeg; gilded, pressure and trigger tracks),
// boats (and boats with a chest), riding (saddles, horse barding, a charged horse jump, the ash strider steered
// with a fungus on a stick across the lava), drift wings (classic gliding) with sky rocket boosts.
import * as BAL from '../../balance.js';
import { canMerge, mixInto, tailCopy } from '../../magic/essence.js';   // similar things bundle; each item keeps its essence
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, HOOKS, AI } from '../../registry.js';
import { move, boxFree, rayAABB } from '../../physics.js';
import { shaped } from '../../recipes.js';
import { tag } from '../../materials.js';
import { orientedId, facingOf, baseOf, DIRS } from '../../orient.js';
import { ST, inputAt, markAround, DISPENSE, containerAt, takeOne, insertOne } from './glimmer.js';
import { lookDir } from './thrown.js';
import { SPECIES } from '../../animals.js';   // animals.js saves its own saddled animals (horses, pigs, llamas)

export const CART = BAL.PARITY.CART;   // classic numbers live in src/balance.js
export const BOAT = BAL.PARITY.BOAT;   // classic numbers live in src/balance.js
export const GLIDE = BAL.PARITY.GLIDE;   // classic numbers live in src/balance.js
export const VEH = [];   // { kind: 'cart'|'boat', sub, pos, prev, vel, yaw, dim, items?, rail?, hits, mesh }
export const RIDE = { on: null, input: null, jumpT: 0 };   // on: { kind: 'mob'|'veh', ref }

// ---------------------------------------------------------------- tracks
const railDef = id => (id > 0 ? BLOCKS[id]?.rail : null);
const H = d => [d[0], d[2]];   // horizontal [dx, dz] of an orient dir
const rot = ([dx, dz]) => [dz, -dx];
const eq = (a, b) => a[0] === b[0] && a[1] === b[1];
const neg = a => [-a[0], -a[1]];
// the two ways out of a track cell: [{ d: [dx, dz], up: 0|1 }, ...]
export function exits(id) {
  const r = railDef(id); if (!r) return null;
  const f = facingOf(id), d = H(DIRS[f] || DIRS[0]);
  if (r.curve) return [{ d, up: 0 }, { d: rot(d), up: 0 }];
  if (r.slope) return [{ d, up: 1 }, { d: neg(d), up: 0 }];
  return f >= 2 && f <= 3 ? [{ d: [1, 0], up: 0 }, { d: [-1, 0], up: 0 }] : [{ d: [0, 1], up: 0 }, { d: [0, -1], up: 0 }];
}
const BASES = { plain: 'mine_track', powered: 'gilded_track', detector: 'detector_track', trigger: 'trigger_track' };
const dirIndex = d => DIRS.findIndex(v => v[0] === d[0] && v[1] === 0 && v[2] === d[1]);
// classic auto-shaping: connect to neighbouring tracks (curves for plain track, slopes up to a track one higher)
export function shapeTrack(g, x, y, z) {
  const w = g.world, id = w.get(x, y, z), r = railDef(id); if (!r) return id;
  const con = [];
  for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + d[0], nz = z + d[1];
    if (railDef(w.get(nx, y + 1, nz))) con.push({ d, up: 1 });
    else if (railDef(w.get(nx, y, nz))) con.push({ d, up: 0 });
    else { const lo = w.get(nx, y - 1, nz), le = exits(lo); if (le && railDef(lo).slope && le.some(e => e.up && eq(e.d, neg(d)))) con.push({ d, up: 0 }); }
  }
  let want = null;
  const up = con.find(c => c.up);
  if (up) want = orientedId(B[BASES[r.kind] + '_slope'], dirIndex(up.d));
  else if (con.length >= 2) {
    const a = con[0].d, opp = con.find(c => eq(c.d, neg(a)));
    if (opp || r.kind !== 'plain') { const ax = opp ? a : a; want = orientedId(B[BASES[r.kind]], ax[0] ? 2 : 0); }
    else { const b = con[1].d; for (let f = 0; f < 4; f++) { const d = H(DIRS[f]); if ((eq(d, a) && eq(rot(d), b)) || (eq(d, b) && eq(rot(d), a))) want = orientedId(B.mine_track_curve, f); } }
  } else if (con.length === 1) want = orientedId(B[BASES[r.kind]], con[0].d[0] ? 2 : 0);
  if (want !== null && want !== undefined && want !== id) w.set(x, y, z, want);
  return want ?? id;
}
// a track cell at (x, y, z) or the slope one lower that rises toward us (dir from the cell we left)
function trackAt(g, x, y, z, enterDir) {
  const w = g.world, id = w.get(x, y, z);
  if (railDef(id)) return { id, y };
  const lo = w.get(x, y - 1, z), le = exits(lo);
  if (le && railDef(lo).slope && le.some(e => e.up && eq(e.d, neg(enterDir)))) return { id: lo, y: y - 1 };
  return null;
}
function railPoint(c, t) {   // position along a cell path: entry edge -> centre -> exit edge
  const [x, y, z] = c.cell, from = c.from, to = c.to, hy = e => y + 0.0625 + (e.up ? 1 : 0);
  const ex = e => [x + 0.5 + e.d[0] * 0.5, hy(e), z + 0.5 + e.d[1] * 0.5], mid = [x + 0.5, y + 0.0625 + (from.up || to.up ? 0.5 : 0), z + 0.5];
  const a = t < 0.5 ? ex(from) : mid, b = t < 0.5 ? mid : ex(to), u = t < 0.5 ? t * 2 : t * 2 - 1;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}
// put a cart on the track under it, heading the way it moves (or the way it was looking)
export function snapToTrack(g, v, hint = [v.vel.x, v.vel.z]) {
  const x = Math.floor(v.pos.x), y = Math.floor(v.pos.y + 0.1), z = Math.floor(v.pos.z);
  const t = trackAt(g, x, y, z, [0, 0]); if (!t) return false;
  const ex = exits(t.id); const dot = e => e.d[0] * hint[0] + e.d[1] * hint[1];
  const to = dot(ex[0]) >= dot(ex[1]) ? ex[0] : ex[1], from = to === ex[0] ? ex[1] : ex[0];
  v.rail = { cell: [x, t.y, z], from, to, t: 0.5 };
  v.speed = Math.hypot(hint[0], hint[1]) > 0.01 ? Math.hypot(v.vel.x, v.vel.z) : 0;
  return true;
}
export function tickCart(g, v) {
  const w = g.world, S = ST(g);
  if (!v.rail && !snapToTrack(g, v)) return freeMove(g, v, 0.5);
  const R = v.rail, [cx, cy, cz] = R.cell, id = w.get(cx, cy, cz), rd = railDef(id);
  if (!rd) { v.rail = null; return freeMove(g, v, 0.5); }
  // forces: slope, gilded track, rider push, drag
  if (R.from.up || R.to.up) v.speed += R.to.up ? -CART.slope : CART.slope;
  const powered = (rd.kind === 'powered' || rd.kind === 'trigger') && inputAt(g, S, cx, cy, cz) > 0;
  if (rd.kind === 'powered') {
    if (powered) { if (v.speed < 0.01) { const back = R.from.d; if (BLOCKS[w.get(cx + back[0], cy, cz + back[1])]?.solid) v.speed = 0.02; } v.speed = v.speed > 0.005 ? v.speed + CART.boost : v.speed; }
    else { v.speed *= CART.brake; if (Math.abs(v.speed) < 0.03) v.speed = 0; }
  }
  if (rd.kind === 'detector') { const k = `${cx},${cy},${cz}`; if (!((S.timer.get(k) || 0) > g.ticks)) markAround(g, S, cx, cy, cz, 3); S.timer.set(k, g.ticks + 20); S.level.set(k, 15); g.schedule?.(cx, cy, cz, 21, 'glim_mark'); }
  if (rd.kind === 'trigger' && powered) { if (riding(v)) dismount(g); if (v.sub === 'keg' && !v.fuse) v.fuse = 80; v.locked = true; } else if (rd.kind === 'trigger') v.locked = false;
  const rider = riding(v);
  if (rider && RIDE.input?.forward) { const L = lookDir(g.player), dot = (R.to.d[0] * L.x + R.to.d[1] * L.z) * RIDE.input.forward; v.speed += CART.push * Math.sign(dot || 1) * (Math.abs(dot) > 0.2 ? 1 : 0); }
  if (v.sub === 'kiln' && v.fuel > 0) { v.fuel--; if (v.push) { const dot = R.to.d[0] * v.push[0] + R.to.d[1] * v.push[1]; if (dot < 0 && v.speed < 0.01) { [R.from, R.to] = [R.to, R.from]; R.t = 1 - R.t; } } v.speed = Math.max(v.speed, CART.kilnSpeed); if (g.ticks % 4 === 0) g.particles?.spark?.(v.pos.x, v.pos.y + 1, v.pos.z, 0x555555); }
  v.speed *= rider ? CART.drag : CART.dragEmpty;
  v.speed = Math.max(-CART.max * (v.spd || 1), Math.min(CART.max * (v.spd || 1), v.speed));   // a forged cart runs faster (src/magic/forge.js)
  if (v.speed < 0) { [R.from, R.to] = [R.to, R.from]; R.t = 1 - R.t; v.speed = -v.speed; }
  // advance along the track, cell by cell
  let s = v.speed;
  for (let guard = 0; s > 1e-6 && guard < 8; guard++) {
    const left = 1 - R.t;
    if (s < left) { R.t += s; s = 0; break; }
    s -= left;
    const to = R.to, nx = R.cell[0] + to.d[0], ny = R.cell[1] + (to.up ? 1 : 0), nz = R.cell[2] + to.d[1];
    const next = trackAt(g, nx, ny, nz, to.d);
    const ex = next && exits(next.id), back = ex && ex.find(e => eq(e.d, neg(to.d)));
    if (!back) {   // the track ends: roll off it
      const p = railPoint(R, 1); v.pos.x = p[0]; v.pos.y = p[1]; v.pos.z = p[2];
      v.vel.x = to.d[0] * v.speed; v.vel.z = to.d[1] * v.speed; v.vel.y = 0; v.rail = null; return;
    }
    R.cell = [nx, next.y, nz]; R.from = back; R.to = ex.find(e => e !== back); R.t = 0;
  }
  const p = railPoint(R, R.t); v.pos.x = p[0]; v.pos.y = p[1]; v.pos.z = p[2];
  v.vel.x = R.to.d[0] * v.speed; v.vel.z = R.to.d[1] * v.speed; v.vel.y = 0;
  v.yaw = Math.atan2(-R.to.d[0], -R.to.d[1]);
}
function freeMove(g, v, friction) {
  const box = { pos: v.pos, w: v.kind === 'boat' ? BOAT.w : 0.98, h: v.kind === 'boat' ? BOAT.h : 0.7 };
  v.vel.y = (v.vel.y - 0.04) * 0.98;
  const r = move(g.world, box, v.vel.x, v.vel.y, v.vel.z, 0);
  if (r.hitY) v.vel.y = 0;
  if (r.onGround) { v.vel.x *= friction; v.vel.z *= friction; } else { v.vel.x *= 0.95; v.vel.z *= 0.95; }
  if (r.hitX) v.vel.x = 0; if (r.hitZ) v.vel.z = 0;
  v.onGround = r.onGround;
}

// ---------------------------------------------------------------- boats
const waterAt = (w, x, y, z) => { const b = w.get(x, y, z); return b > 0 && (BLOCKS[b].fluid || BLOCKS[b].name) === 'water' && BLOCKS[b].liquid; };
export function tickBoat(g, v) {
  const w = g.world, x = v.pos.x, z = v.pos.z, inW = waterAt(w, x, v.pos.y + 0.1, z), onW = !inW && waterAt(w, x, v.pos.y - 0.15, z);
  const rider = riding(v), I = rider ? RIDE.input : null;
  if (I) {
    v.yaw += (I.strafe < 0 ? 1 : I.strafe > 0 ? -1 : 0) * BOAT.turn;
    const a = (I.forward > 0 ? BOAT.accel : I.forward < 0 ? -BOAT.back : 0) * (v.spd || 1);   // a forged boat (src/magic/forge.js ess.L) is faster
    v.vel.x += -Math.sin(v.yaw) * a; v.vel.z += -Math.cos(v.yaw) * a;
  }
  const col = BLOCKS[Math.max(0, w.get(x, v.pos.y - 0.2, z))]?.bubble ?? BLOCKS[Math.max(0, w.get(x, v.pos.y + 0.1, z))]?.bubble;
  if (col === -1) { v.vel.y = Math.max(-0.3, v.vel.y - 0.03); if (riding(v) && v.pos.y < (v.sinkFrom ?? (v.sinkFrom = v.pos.y)) - 1) dismount(g); }   // classic: a boat over a magma vent is pulled under
  else if (col === 1) { v.vel.y = Math.min(0.7, v.vel.y + 0.1); v.sinkFrom = undefined; }   // over soul silt it is thrown up
  else if (inW) { v.vel.y = Math.min(v.vel.y + 0.06, 0.1); v.sinkFrom = undefined; }
  else if (onW) { v.vel.y = Math.max(0, v.vel.y * 0.5); v.sinkFrom = undefined; }
  else v.vel.y = (v.vel.y - 0.04) * 0.98;
  const box = { pos: v.pos, w: BOAT.w, h: BOAT.h };
  const r = move(w, box, v.vel.x, v.vel.y, v.vel.z, 0);
  if (r.hitY) v.vel.y = 0; if (r.hitX) v.vel.x = 0; if (r.hitZ) v.vel.z = 0;
  const under = BLOCKS[Math.max(0, w.get(v.pos.x, v.pos.y - 0.1, v.pos.z))];
  const f = inW || onW ? BOAT.water : r.onGround ? (under?.slip ? 0.989 : BOAT.land) : 0.95;
  v.vel.x *= f; v.vel.z *= f;
}

// ---------------------------------------------------------------- spawning, breaking, contents
export function spawnVehicle(g, kind, sub, x, y, z, yaw = 0) {
  const v = { kind, sub: sub || null, pos: { x, y, z }, prev: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, yaw, dim: g.world.dim, hits: 0, speed: 0, rail: null };
  if (sub === 'chest') v.items = new Array(27).fill(null);
  if (sub === 'funnel') v.items = new Array(5).fill(null);
  VEH.push(v); makeMesh(g, v);
  return v;
}
// a vehicle made of forged wood or metal keeps its essence and runs faster: speed x (1 + 0.36 x legend), legend <= 1
export function forged(v, stack) { const e = stack?.ess; if (!e?.L) return v; v.ess = e; if (stack.name) v.name = stack.name; v.spd = +(1 + 0.36 * Math.max(0, Math.min(1, e.L))).toFixed(3); return v; }
const ITEM_OF = v => v.item ?? (v.kind === 'boat' ? (v.sub === 'chest' ? B.chest_boat : B.boat) : { chest: B.chest_cart, funnel: B.funnel_cart, keg: B.blastkeg_cart }[v.sub] ?? B.mine_cart);
export function breakVehicle(g, v, drop = true) {
  if (riding(v)) dismount(g);
  if (drop) { g.entities?.dropItem?.(ITEM_OF(v), 1, v.pos.x, v.pos.y + 0.5, v.pos.z, v.ess ? { ess: v.ess, ...(v.name ? { name: v.name } : {}) } : null); const inside = (v.items || []).filter(Boolean); if (inside.length && g.stash?.(inside, v.pos)) v.items = []; for (const s of v.items || []) if (s) { const { id, n, ...extra } = s; g.entities?.dropItem?.(id, n, v.pos.x, v.pos.y + 0.5, v.pos.z, Object.keys(extra).length ? extra : null); } }   // contents into a pile (src/pile.js)
  const i = VEH.indexOf(v); if (i >= 0) VEH.splice(i, 1);
  if (v.mesh) v.mesh.parent?.remove(v.mesh);
}
function placeCart({ game: g, hit, stack }) {
  if (!hit || !railDef(g.world.get(hit.x, hit.y, hit.z))) return false;
  const d = ITEMS[stack.id], v = spawnVehicle(g, 'cart', d.cart, hit.x + 0.5, hit.y + 0.0625, hit.z + 0.5); v.item = stack.id; forged(v, stack);
  snapToTrack(g, v, [lookDir(g.player).x, lookDir(g.player).z]); v.speed = 0;
  g.player.consumeHeld(1); g.audio?.place?.('wood'); return true;
}
function placeBoat({ game: g, hit, stack }) {
  const p = g.player, L = lookDir(p);
  let at = null;
  for (let t = 0.5; t < 5 && !at; t += 0.25) { const x = p.pos.x + L.x * t, y = p.pos.y + p.eye + L.y * t, z = p.pos.z + L.z * t, b = g.world.get(x, y, z); if (waterAt(g.world, x, y, z) && !waterAt(g.world, x, y + 1, z)) at = [x, Math.floor(y) + 0.9, z]; else if (b > 0 && BLOCKS[b].solid) at = hit ? [hit.x + 0.5 + hit.n[0], hit.y + hit.n[1], hit.z + 0.5 + hit.n[2]] : null; }
  if (!at) return false;
  const bv = spawnVehicle(g, 'boat', ITEMS[stack.id].boat, at[0], at[1], at[2], p.yaw); bv.item = stack.id; forged(bv, stack);
  p.consumeHeld(1); g.audio?.place?.('wood'); return true;
}
// the vehicle under the crosshair, nearer than the block there
export function aimedVehicle(g) {
  const p = g.player, L = lookDir(p), o = { x: p.pos.x, y: p.pos.y + p.eye, z: p.pos.z };
  let best = null, bt = 4.5;
  try { const { hit } = g.target?.() || {}; if (hit) bt = Math.min(bt, Math.hypot(hit.x + 0.5 - o.x, hit.y + 0.5 - o.y, hit.z + 0.5 - o.z)); } catch { /* no world target in tests */ }
  for (const v of VEH) {
    if (v.dim !== g.world.dim || riding(v)) continue;
    const hw = (v.kind === 'boat' ? BOAT.w : 0.98) / 2, h = v.kind === 'boat' ? BOAT.h : 0.7;
    const r = rayAABB(o, L, [v.pos.x - hw, v.pos.y, v.pos.z - hw], [v.pos.x + hw, v.pos.y + h, v.pos.z + hw]);
    if (r && r.t < bt) { bt = r.t; best = v; }
  }
  return best;
}
export function clickVehicle(g, what, v = aimedVehicle(g)) {
  if (!v) return false;
  const p = g.player, s = p.held();
  if (what === 'attack') { g.swing = 6; v.hits++; v.shake = 10; g.audio?.play?.('hit'); if (v.hits >= 2 || p.mode === 'creative') breakVehicle(g, v, p.mode !== 'creative'); return true; }
  if (v.items && (v.kind === 'cart' || p.sneak)) { g.ui?.chestScreen?.(v.items); return true; }
  if (v.sub === 'keg') { if (s && ITEMS[s.id]?.name === 'flint_striker') { v.fuse = 80; g.audio?.play?.('fuse'); p.damageHeld?.(1); } return true; }
  if (v.sub === 'kiln') { if (s && (s.id === B.coal || s.id === B.charcoal)) { v.fuel = (v.fuel || 0) + CART.kilnFuel; v.push = [lookDir(p).x, lookDir(p).z]; p.consumeHeld(1); g.audio?.play?.('ignite'); } return true; }   // classic furnace cart: 3600 ticks a coal, pushed away from you
  mount(g, { kind: 'veh', ref: v });
  return true;
}
HOOKS.click.push((g, what) => clickVehicle(g, what));

// ---------------------------------------------------------------- riding
export const riding = ref => RIDE.on && RIDE.on.ref === ref;
export function mount(g, on) {
  if (RIDE.on) dismount(g);
  RIDE.on = on; RIDE.jumpT = 0;
  if (on.kind === 'mob') { on.ref.rider = g.player; on.ref.persist = true; }
  g.audio?.play?.('click');
  return true;
}
export function dismount(g) {
  const on = RIDE.on; if (!on) return;
  RIDE.on = null; if (on.kind === 'mob') on.ref.rider = null;
  const p = g.player, base = on.ref.pos;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
    const x = base.x + dx * 1.2, z = base.z + dz * 1.2, y = Math.floor(base.y + 0.5);
    if (boxFree(g.world, x - 0.3, y, z - 0.3, x + 0.3, y + 1.8, z + 0.3)) { p.pos.set(x, y, z); break; }
  }
  p.prev?.copy?.(p.pos); p.vel.set(0, 0, 0); p.fallStart = null;
}
const seat = on => on.kind === 'mob' ? [on.ref.pos.x, on.ref.pos.y + (on.ref.h || 1.6) * 0.72, on.ref.pos.z] : [on.ref.pos.x, on.ref.pos.y + (on.ref.kind === 'boat' ? 0.15 : 0.3), on.ref.pos.z];
export function rideHook(p, input) {
  const on = RIDE.on; if (!on) return undefined;
  const ref = on.ref;
  if (input.sneak || ref.dead || (on.kind === 'veh' && !VEH.includes(ref))) { dismount(p.game); return undefined; }
  RIDE.input = { forward: input.forward, strafe: input.strafe, jump: input.jump };
  const [x, y, z] = seat(on); p.pos.set(x, y, z); p.vel.set(0, 0, 0); p.onGround = true; p.fallStart = null; p.sprint = false;
  return true;
}
HOOKS.playerMove.push(rideHook);
const STICKS = () => [B.fungus_on_a_stick, B.carrot_on_a_stick].filter(v => v !== undefined);
// a saddled mount under its rider: horses follow the keys, striders follow the stick
export function steer(e, g) {
  // e.hs: a horse's own classic stats (src/pets): speed scales the pace, jump strength the leap
  const m = e.def.mount, I = RIDE.input; if (!m || !e.rider || !e.saddled || !I) return false;
  const p = g.player, yaw = p.yaw;
  let f = 0, s = 0;
  if (m.lava || m.stick) { const held = p.held(); if (!held || !STICKS().includes(held.id)) return false; f = 1; }
  else { f = I.forward; s = I.strafe; }
  const boost = (e.boostT || 0) > 0 ? (e.boostT--, 2) : 1;
  const sp = (m.speed || 0.2) * (e.hs ? e.hs.speed / BAL.HORSE.baseSpeed : 1) * boost * 0.454, wx = -Math.sin(yaw) * f + Math.cos(yaw) * s, wz = -Math.cos(yaw) * f - Math.sin(yaw) * s, l = Math.hypot(wx, wz);
  if (l > 0.01) { e.vel.x += wx / l * sp; e.vel.z += wz / l * sp; }
  e.yaw = yaw;
  if (m.jump) {   // hold to charge, let go to leap
    if (I.jump) RIDE.jumpT = Math.min(20, RIDE.jumpT + 1);
    else if (RIDE.jumpT > 0) { if (e.onGround) e.vel.y = e.hs ? e.hs.jump * BAL.jumpCharge(RIDE.jumpT) : m.jump[0] + (m.jump[1] - m.jump[0]) * (RIDE.jumpT / 20); RIDE.jumpT = 0; }
  }
  return true;
}
function wrapAI(name) {
  const orig = AI[name]; if (!orig || orig.parityMount) return;
  const w = (E, e, c) => { const r = orig(E, e, c); return e.rider && steer(e, c.game) ? { mx: 0, mz: 0 } : r; };
  w.parityMount = true; AI[name] = w;
}
function useSaddle({ game: g, ent, stack }) {
  const m = ent?.def?.mount; if (!m || ent.saddled || !(ent.tamed || m.saddle) || ent.age < 0) return false;
  ent.saddled = true; ent.persist = true; g.player.consumeHeld(1); g.audio?.play?.('equip_leather'); return true;
}
function useBarding({ game: g, ent, stack }) {
  if (ent?.type !== 'dunrunner' || !ent.tamed) return false;
  const old = ent.barding; ent.barding = { ...stack, n: 1 }; g.player.consumeHeld(1);
  if (old) g.player.give(old.id, 1); g.audio?.play?.('equip_iron'); return true;
}
function useStick({ game: g }) { const on = RIDE.on; if (on?.kind === 'mob' && on.ref.saddled && (on.ref.def.mount?.lava || on.ref.def.mount?.stick) && !(on.ref.boostT > 0)) { on.ref.boostT = 40; g.player.damageHeld(ITEMS[g.player.held()?.id]?.name === 'carrot_on_a_stick' ? 7 : 1); /* classic: fungus stick 1 per boost, carrot stick 7 */ } return true; }

// ---------------------------------------------------------------- drift wings
export function wingsOn(p) { const a = p.armor[1]; return a && ITEMS[a.id]?.name === 'drift_wings' && (a.dmg || 0) < (ITEMS[a.id].durability || 432) - 1; }
export const GL = { on: false, t: 0, boost: 0, prevJump: false };
export function glideHook(p, input) {
  const g = p.game;
  const jumpPress = input.jump && !GL.prevJump; GL.prevJump = input.jump;
  if (!GL.on) {
    if (jumpPress && !p.onGround && !p.inWater && !p.flying && p.vel.y < 0 && wingsOn(p) && !RIDE.on) { GL.on = true; GL.t = 0; }
    else return undefined;
  }
  if (p.onGround || p.inWater || p.inLava || p.flying || !wingsOn(p)) { GL.on = false; p.pose = null; p.h = 1.8; return undefined; }
  const L = lookDir(p), v = p.vel, pitch = p.pitch || 0;   // classic elytra flight (pitch is up-positive here)
  const hl = Math.hypot(L.x, L.z), hv = Math.hypot(v.x, v.z), cp = Math.cos(pitch), c2 = cp * cp;
  v.y += -0.08 + c2 * 0.06;
  if (v.y < 0 && hl > 0) { const lift = v.y * -0.1 * c2; v.x += L.x * lift / hl; v.y += lift; v.z += L.z * lift / hl; }
  if (pitch > 0 && hl > 0) { const y = hv * Math.sin(pitch) * 0.04; v.x -= L.x * y / hl; v.y += y * 3.2; v.z -= L.z * y / hl; }
  if (hl > 0) { v.x += (L.x / hl * hv - v.x) * 0.1; v.z += (L.z / hl * hv - v.z) * 0.1; }
  if (GL.boost > 0) { GL.boost--; v.x += L.x * 0.1 + (L.x * GLIDE.rocket - v.x) * 0.5; v.y += L.y * 0.1 + (L.y * GLIDE.rocket - v.y) * 0.5; v.z += L.z * 0.1 + (L.z * GLIDE.rocket - v.z) * 0.5; }
  v.x *= 0.99; v.y *= 0.98; v.z *= 0.99;
  p.pose = 'crawl'; p.h = 0.6;
  const before = Math.hypot(v.x, v.z), r = move(g.world, p, v.x, v.y, v.z, 0);
  if (r.hitX) v.x = 0; if (r.hitZ) v.z = 0; if (r.hitY) v.y = 0;
  const lost = before - Math.hypot(v.x, v.z);
  if ((r.hitX || r.hitZ) && lost * 10 - 3 > 0) p.hurt(lost * 10 - 3, 'fall');   // flying into a wall
  p.onGround = r.onGround; p.fallStart = null;
  if (++GL.t % GLIDE.wearEvery === 0 && p.mode !== 'creative') { const a = p.armor[1]; a.dmg = (a.dmg || 0) + 1; }
  if (p.onGround) { GL.on = false; p.pose = null; p.h = 1.8; }
  return true;
}
HOOKS.playerMove.push(glideHook);
function useRocket({ game: g, stack }) {
  const p = g.player;
  if (GL.on) { GL.boost = GLIDE.rocketTicks; p.consumeHeld(1); g.audio?.play?.('shoot'); return true; }
  return false;
}

// ---------------------------------------------------------------- meshes
function makeMesh(g, v) {
  const T = g.THREE; if (!T || !g.scene) return;
  const grp = new T.Group(), wood = new T.MeshLambertMaterial({ color: 0x8a6038 }), iron = new T.MeshLambertMaterial({ color: 0x5a5a64 });
  const box = (w, h, d, m, x, y, z) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); grp.add(b); };
  if (v.kind === 'boat') {
    box(1.375, 0.1, 1.0, wood, 0, 0.05, 0); box(1.375, 0.4, 0.08, wood, 0, 0.3, 0.5); box(1.375, 0.4, 0.08, wood, 0, 0.3, -0.5); box(0.08, 0.4, 1.0, wood, 0.66, 0.3, 0); box(0.08, 0.4, 1.0, wood, -0.66, 0.3, 0);
    if (v.sub === 'chest') box(0.6, 0.55, 0.6, new T.MeshLambertMaterial({ color: 0x6a4a2a }), 0.4, 0.4, 0);
    grp.children.forEach(c => c.rotateY(Math.PI / 2));
  } else {
    box(0.98, 0.08, 0.98, iron, 0, 0.12, 0); for (const [x, z, w, d] of [[0.45, 0, 0.08, 0.98], [-0.45, 0, 0.08, 0.98], [0, 0.45, 0.98, 0.08], [0, -0.45, 0.98, 0.08]]) box(w, 0.5, d, iron, x, 0.4, z);
    const fill = { chest: 0x6a4a2a, funnel: 0x8a8a94, keg: 0xb03020, kiln: 0x5a5a60 }[v.sub]; if (fill) box(0.8, 0.6, 0.8, new T.MeshLambertMaterial({ color: fill }), 0, 0.45, 0);
  }
  g.scene.add(grp); v.mesh = grp;
}
function renderVehicles(g, dt, alpha) {
  for (const v of VEH) {
    if (!v.mesh) makeMesh(g, v); if (!v.mesh) continue;
    v.mesh.visible = v.dim === g.world.dim;
    const a = Math.min(1, alpha ?? 1);
    v.mesh.position.set(v.prev.x + (v.pos.x - v.prev.x) * a, v.prev.y + (v.pos.y - v.prev.y) * a, v.prev.z + (v.pos.z - v.prev.z) * a);
    v.mesh.rotation.set(v.shake > 0 ? Math.sin(v.shake) * 0.1 : 0, v.yaw, 0);
  }
}
HOOKS.render.push(renderVehicles);

// ---------------------------------------------------------------- install
// every item with a vehicle mark places (the importer's per-wood boats, chest boats, rafts and the kiln cart too)
for (const d of Object.values(ITEMS)) { if (d?.vehicle === 'cart') d.useOnBlock = placeCart; else if (d?.vehicle === 'boat') { d.onUse = placeBoat; d.useOnBlock = placeBoat; } }
if (B.saddle !== undefined) ITEMS[B.saddle].onUseEntity = useSaddle;
for (const n of ['leather_barding', 'iron_barding', 'golden_barding', 'skycrystal_barding']) if (B[n] !== undefined) ITEMS[B[n]].onUseEntity = useBarding;
for (const id of STICKS()) ITEMS[id].onUse = useStick;
if (B.sky_rocket !== undefined) ITEMS[B.sky_rocket].onUse = useRocket;
if (B.drift_wings !== undefined) ITEMS[B.drift_wings].armor ||= { slot: 1, points: 0, toughness: 0 };
const PL = tag('planks');
const RC = (pat, key, out, n = 1) => { if (out !== undefined && Object.values(key).every(v => v !== undefined)) shaped(pat, key, out, n, 'parity'); };
RC(['I I', 'ISI', 'I I'], { I: B.iron_ingot, S: B.stick }, B.mine_track, 16);
RC(['G G', 'GSG', 'GDG'], { G: B.gold_ingot, S: B.stick, D: B.glimmer_dust }, B.gilded_track, 6);
RC(['I I', 'IPI', 'IDI'], { I: B.iron_ingot, P: B.stone_pressure_plate, D: B.glimmer_dust }, B.detector_track, 6);
RC(['ISI', 'ITI', 'ISI'], { I: B.iron_ingot, S: B.stick, T: B.glimmer_torch }, B.trigger_track, 6);
RC(['I I', 'III'], { I: B.iron_ingot }, B.mine_cart);
RC(['C', 'M'], { C: B.chest, M: B.mine_cart }, B.chest_cart);
RC(['F', 'M'], { F: B.funnel, M: B.mine_cart }, B.funnel_cart);
RC(['K', 'M'], { K: B.blastkeg, M: B.mine_cart }, B.blastkeg_cart);
RC(['P P', 'PPP'], { P: PL }, B.boat);
RC(['C', 'B'], { C: B.chest, B: B.boat }, B.chest_boat);
RC(['R ', ' W'], { R: B.fishing_rod, W: B.ember_wart }, B.fungus_on_a_stick);
RC(['L  ', 'LLL', 'L L'], { L: B.leather }, B.leather_barding);
RC(['PG', 'B '], { P: B.paper, G: B.blast_powder, B: B.blast_powder }, B.sky_rocket, 3);

// throwers set carts on tracks and boats on water in front of them
for (const n of ['mine_cart', 'chest_cart', 'funnel_cart', 'blastkeg_cart']) DISPENSE[n] = (g, c) => { if (!railDef(g.world.get(c.tx, c.ty, c.tz))) return false; const v = spawnVehicle(g, 'cart', ITEMS[c.stack.id].cart, c.tx + 0.5, c.ty + 0.0625, c.tz + 0.5); snapToTrack(g, v, [c.f[0], c.f[2]]); c.use(); return true; };
for (const n of ['boat', 'chest_boat']) DISPENSE[n] = (g, c) => { if (!waterAt(g.world, c.tx, c.ty, c.tz) && !waterAt(g.world, c.tx, c.ty - 1, c.tz)) return false; spawnVehicle(g, 'boat', ITEMS[c.stack.id].boat, c.tx + 0.5, c.ty + 0.9, c.tz + 0.5, Math.atan2(-c.f[0], -c.f[2])); c.use(); return true; };
let installed = null, restoreMounts = [];
system({
  name: 'parity_vehicles',
  tick(g) {
    if (installed !== g) {
      installed = g;
      g.mount = e => (e.saddled || !e.def?.mount?.saddle ? mount(g, { kind: 'mob', ref: e }) : false);
      g.dismount = () => dismount(g);   // pets/index.js: an untamed horse bucks its rider off
      g.dismount = () => dismount(g);   // an untamed horse throws its rider (src/pets ride-taming)
      g._ride = RIDE;                    // the riding HUD reads the charged jump (src/pets/panel.js)
      for (const name of ['grazer', 'strider']) wrapAI(name);
      const E = g.entities;
      if (E?.damage && !E.damage.parityBarding) { const d0 = E.damage.bind(E); E.damage = (e, amt, ...r) => d0(e, e?.barding ? amt * (1 - Math.min(20, ITEMS[e.barding.id]?.barding || 0) * 0.04) : amt, ...r); E.damage.parityBarding = true; }
      g.events?.on?.('kill', e => { if (e?.saddled && B.saddle !== undefined) g.entities.dropItem(B.saddle, 1, e.pos.x, e.pos.y + 0.5, e.pos.z); if (e?.barding) { const { id, n, ...x } = e.barding; g.entities.dropItem(id, n, e.pos.x, e.pos.y + 0.5, e.pos.z, Object.keys(x).length ? x : null); } if (RIDE.on?.ref === e) dismount(g); });
    }
    const MOBS_ = g.entities?.list || [];
    for (const e of MOBS_) if (e.def?.mount && !e.def.onInteract && !e.def.parityRide) { e.def.parityRide = true; e.def.onInteract = ({ game, ent }) => (ent.saddled ? mount(game, { kind: 'mob', ref: ent }) : false); }
    if (restoreMounts.length && g.player && !g.player.frozen) { for (const o of restoreMounts) if (o.dim === g.world.dim) { const e = g.entities.spawn(o.type, o.x, o.y, o.z); if (e) Object.assign(e, { saddled: true, persist: true, health: o.health || e.health, barding: o.barding || undefined }); } restoreMounts = restoreMounts.filter(o => o.dim !== g.world.dim); }
    for (const v of [...VEH]) {
      v.prev.x = v.pos.x; v.prev.y = v.pos.y; v.prev.z = v.pos.z;
      if (v.shake > 0) v.shake--;
      if (v.dim !== g.world.dim || g.world.get(v.pos.x, v.pos.y, v.pos.z) < 0) continue;
      if (v.kind === 'cart') tickCart(g, v); else tickBoat(g, v);
      if (v.fuse > 0 && --v.fuse === 0) { breakVehicle(g, v, false); g.entities?.explode?.(v.pos.x, v.pos.y + 0.5, v.pos.z, 4); continue; }
      if (v.sub === 'funnel' && !v.locked && g.ticks % 4 === 0) {   // classic hopper cart: pulls from a container above it, one item every 4 ticks
        const above = containerAt(g, Math.floor(v.pos.x), Math.floor(v.pos.y) + 1, Math.floor(v.pos.z));
        if (above) { const one = takeOne(above); if (one) { const k = v.items.findIndex(s => !s || (s.id === one.id && s.n < (ITEMS[one.id]?.maxStack || 64) && canMerge(s, one))); if (k >= 0) { if (v.items[k]) { mixInto(v.items[k], one, 1); v.items[k].n++; } else v.items[k] = one; } else insertOne(above, one); } }
      }
      if (v.sub === 'funnel' && !v.locked && g.ticks % 4 === 0) for (const d of [...(g.entities?.drops || [])]) {
        if (Math.abs(d.pos.x - v.pos.x) > 0.8 || Math.abs(d.pos.z - v.pos.z) > 0.8 || d.pos.y < v.pos.y || d.pos.y > v.pos.y + 1.5) continue;
        const k = v.items.findIndex(s => !s || (s.id === d.id && s.n < (ITEMS[d.id]?.maxStack || 64) && canMerge(s, { id: d.id, ...(d.extra || {}) }))); if (k < 0) break;
        if (v.items[k]) { mixInto(v.items[k], { ...(d.extra || {}), n: d.n }, 1); v.items[k].n++; } else v.items[k] = tailCopy({ ...(d.extra || {}), id: d.id, n: d.n }, 1);
        if (--d.n <= 0) { g.entities.group?.remove?.(d.mesh); g.entities.drops.splice(g.entities.drops.indexOf(d), 1); } break;
      }
      if (v.sub === 'keg' && v.kind === 'cart' && v.lastSpeed > 0.3 && v.speed < 0.05) v.fuse = 1;   // a hard stop sets it off
      v.lastSpeed = v.speed;
      // walking into an empty cart pushes it
      const p = g.player;
      if (v.kind === 'cart' && !riding(v) && p && Math.abs(p.pos.x - v.pos.x) < 0.8 && Math.abs(p.pos.z - v.pos.z) < 0.8 && Math.abs(p.pos.y - v.pos.y) < 1) { const dx = v.pos.x - p.pos.x, dz = v.pos.z - p.pos.z; if (v.rail) { const R = v.rail, dot = R.to.d[0] * dx + R.to.d[1] * dz; v.speed += dot >= 0 ? 0.02 : -0.02; } else { v.vel.x += dx * 0.05; v.vel.z += dz * 0.05; } }
    }
  },
  onNeighbor(g, x, y, z, old, b, side) {
    if (side || old === b) return;
    if (railDef(b) && baseOf(b) === baseOf(old)) return;   // our own reshaping
    if (railDef(b) || railDef(old)) { shapeTrack(g, x, y, z); for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, -1, 0], [-1, -1, 0], [0, -1, 1], [0, -1, -1]]) { const n = g.world.get(x + dx, y + dy, z + dz); if (railDef(n) && connections(g, x + dx, y + dy, z + dz) < 2) shapeTrack(g, x + dx, y + dy, z + dz); } }
  },
  save() {
    const mounts = (installed?.entities?.list || []).filter(e => e.saddled && !e.dead && !SPECIES[e.type]).map(e => ({ type: e.type, x: e.pos.x, y: e.pos.y, z: e.pos.z, dim: installed.world.dim, health: e.health, barding: e.barding || null }));
    return { veh: VEH.map(v => ({ kind: v.kind, sub: v.sub, pos: v.pos, yaw: v.yaw, dim: v.dim, items: v.items || null, item: v.item ?? null, fuel: v.fuel || 0, ...(v.ess ? { ess: v.ess, spd: v.spd, name: v.name || null } : {}) })), mounts: [...restoreMounts, ...mounts] };
  },
  load(o) {
    for (const v of VEH) v.mesh?.parent?.remove(v.mesh); VEH.length = 0; RIDE.on = null;
    for (const s of o?.veh || []) { const v = { kind: s.kind, sub: s.sub, pos: { ...s.pos }, prev: { ...s.pos }, vel: { x: 0, y: 0, z: 0 }, yaw: s.yaw || 0, dim: s.dim, hits: 0, speed: 0, rail: null }; if (s.items) v.items = s.items; if (s.item !== null && s.item !== undefined) v.item = s.item; if (s.fuel) v.fuel = s.fuel; if (s.ess) { v.ess = s.ess; v.spd = s.spd || 1; if (s.name) v.name = s.name; } VEH.push(v); }
    restoreMounts = o?.mounts || [];
  },
});
function connections(g, x, y, z) { const ex = exits(g.world.get(x, y, z)); if (!ex) return 0; let n = 0; for (const e of ex) { const t = trackAt(g, x + e.d[0], y + (e.up ? 1 : 0), z + e.d[1], e.d); if (t && exits(t.id).some(f => eq(f.d, neg(e.d)))) n++; } return n; }
