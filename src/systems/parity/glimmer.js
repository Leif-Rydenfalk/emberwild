// Glimmer circuits: the classic signal rules (redstone) on medieval parts. Signal strength 0-15.
//   sources: glimmer block, lever, buttons (stone 20 / wood 30 ticks), pressure plates (any / mobs / weighted),
//            glimmer torch (inverts the block it stands on, 2-tick delay, burns out after 8 flips in 60 ticks),
//            sun gauge (daylight, invertible), target block (by aim), snare hooks (tripwire), hush sensors (vibrations)
//   wire:    glimmer trace loses 1 per block, climbs and drops one block, powers the block under it and beside it
//   logic:   relay (1-4 redstone ticks, locked from the side, re-powers to 15), gauge (compare / subtract, reads
//            containers), watcher (2-tick pulse when the block it faces changes)
//   users:   lamp, doors / trapdoors / gates, rams (push 12, sticky pull, gel and honey drag their neighbours),
//            thrower (dispenser), spout (dropper), funnel (hopper, 8 ticks per item, locked by a signal),
//            crafting press (auto-crafter), chime block (note block), blastkeg
// Components look at their inputs whenever something near them changes (onNeighbor marks, scheduled delays).
// Solid opaque blocks conduct: strongly powered (by a torch below, a relay, a lever on them) they power wires too;
// weakly powered (by a wire) they power only the parts beside them.
import * as BAL from '../../balance.js';
import { canMerge, mixInto, tailCopy } from '../../magic/essence.js';   // similar things bundle; each item keeps its essence
import { isStoreKind, takes } from '../../storepile.js';
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, UI_SCREENS, BE_TYPES } from '../../registry.js';
import { shaped, shapeless, craftResult, FUEL } from '../../recipes.js';
import { orientedId, facingOf, baseOf, DIRS } from '../../orient.js';
import { trapToggle, gateToggle } from '../../building.js';
import { shear } from '../../animals.js';
import { freeContainer } from '../../stacking.js';

export const GLIM = BAL.PARITY.GLIM;   // classic numbers live in src/balance.js
const K = (x, y, z) => x + ',' + y + ',' + z;
const P = k => k.split(',').map(Number);
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// ---------------------------------------------------------------- state (per realm)
const STATES = new Map();
export function ST(g) {
  const d = g.world.dim ?? 0;
  if (!STATES.has(d)) STATES.set(d, { wire: new Map(), out: new Map(), timer: new Map(), level: new Map(), mode: new Map(), prev: new Map(), ext: new Set(), plates: new Map(), burn: new Map(), lock: new Set(), funnels: new Set(), sensors: new Set(), suns: new Set(), dirty: new Set() });
  return STATES.get(d);
}
export function resetGlimmer() { STATES.clear(); }

// ---------------------------------------------------------------- what a block is
const NAME = id => BLOCKS[baseOf(id)]?.name || '';
export function kindOf(id) {
  if (!(id > 0)) return null;
  const d = BLOCKS[id]; if (!d) return null;
  const n = NAME(id);
  if (d.circuit === 'trace') return 'trace';
  if (n === 'glimmer_block') return 'block';
  if (n === 'glimmer_torch' || n === 'glimmer_torch_off' || d.circuit === 'torch') return 'torch';
  if (d.lever) return 'lever';
  if (d.button) return 'button';
  if (/_pressure_plate$/.test(n)) return 'plate';
  if (d.circuit) return { relay: 'relay', gauge: 'gauge', lamp: 'lamp', ram: 'ram', watcher: 'watcher', sun: 'sun', thrower: 'thrower', dropper: 'dropper', funnel: 'funnel', crafter: 'crafter', sensor: 'sensor' }[d.circuit] || (n === 'snare_hook' ? 'hook' : null);
  if (n === 'target_block' || /^detector_track/.test(n)) return 'target';   // pressure tracks: a cart on them (vehicles.js)
  if (n === 'chime_block') return 'chime';
  if (d.door) return 'door';
  if (d.trapdoor) return 'trapdoor';
  if (d.gate) return 'gate';
  if (d.explosive) return 'keg';
  return null;
}
const conductor = id => { const d = id > 0 && BLOCKS[id]; return !!d && d.solid && d.opaque && !d.liquid && !kindOf(id); };
const front = id => DIRS[facingOf(id)] || DIRS[0];
// the block a part hangs on: the wall for wall mounts (their facing points at it), else the one below
export const attachOf = (id, x, y, z) => { if (BLOCKS[id]?.wallMount) { const f = front(id); return [x + f[0], y + f[1], z + f[2]]; } return [x, y - 1, z]; };
const litTorch = id => /^glimmer_(side_)?torch$/.test(NAME(id));
const leverOn = id => /^stone_(side_)?lever_on$/.test(NAME(id));
const torchId = (id, lit) => (BLOCKS[id]?.wallMount ? orientedId(lit ? B.glimmer_side_torch : B.glimmer_side_torch_off, facingOf(id)) : lit ? B.glimmer_torch : B.glimmer_torch_off);

// ---------------------------------------------------------------- emission
// what the part at s sends into the neighbour t: [direct level, strong into a block]
function emits(g, S, sx, sy, sz, tx, ty, tz, id = g.world.get(sx, sy, sz)) {
  const k = kindOf(id); if (!k) return 0;
  const dx = tx - sx, dy = ty - sy, dz = tz - sz, key = K(sx, sy, sz), now = g.ticks;
  switch (k) {
    case 'block': return 15;
    case 'lever': return leverOn(id) ? 15 : 0;
    case 'button': return (S.timer.get(key) || 0) > now ? 15 : 0;
    case 'plate': return S.plates.get(key)?.level || 0;
    case 'torch': { const a = attachOf(id, sx, sy, sz); return litTorch(id) && !(tx === a[0] && ty === a[1] && tz === a[2]) ? 15 : 0; }
    case 'relay': case 'gauge': case 'watcher': { const f = front(id); return dx === -f[0] && dy === -f[1] && dz === -f[2] ? (k === 'gauge' ? S.out.get(key) | 0 : S.out.get(key) ? 15 : 0) : 0; }
    case 'sun': return S.out.get(key) | 0;
    case 'target': case 'hook': case 'sensor': return (S.timer.get(key) || 0) > now ? S.level.get(key) || 15 : 0;
    case 'trace': return dy === 1 || (dy === 0 && !wirePoints(g, sx, sy, sz, dx, dz)) ? 0 : S.wire.get(key) || 0;   // into the block under it and the sides it points to
    default: return 0;
  }
}
// strong power the part at s puts into a conductor block at t (a lever or plate into the block under it, a torch into
// the block above, a relay / gauge / watcher into the block it points at)
function strongInto(g, S, sx, sy, sz, tx, ty, tz, id) {
  const k = kindOf(id), dy = ty - sy;
  if (k === 'lever' || k === 'button' || k === 'plate') { const a = attachOf(id, sx, sy, sz); return tx === a[0] && ty === a[1] && tz === a[2] ? emits(g, S, sx, sy, sz, sx, sy + 1, sz, id) : 0; }
  if (k === 'torch') return dy === 1 ? emits(g, S, sx, sy, sz, tx, ty, tz, id) : 0;
  if (k === 'relay' || k === 'gauge' || k === 'watcher') return emits(g, S, sx, sy, sz, tx, ty, tz, id);
  return 0;
}
// classic dust shape: a trace connects to traces (level, a step up or down) and to parts that take a signal;
// with no connection it is a dot and powers all four sides, with one it runs in a line through that side,
// otherwise it powers only the sides it connects to
const TAKES = new Set(['trace', 'block', 'lever', 'button', 'plate', 'torch', 'target', 'sensor', 'sun']);   // classic: dust links to sources, not to lamps, rams or doors
export function wireLinks(g, x, y, z) {
  const w = g.world, out = [];
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const id = w.get(x + dx, y, z + dz), k = kindOf(id);
    if (k && (TAKES.has(k) || ((k === 'relay' || k === 'gauge' || k === 'watcher') && Math.abs(front(id)[0]) === Math.abs(dx) && Math.abs(front(id)[2]) === Math.abs(dz)))) { out.push([dx, dz]); continue; }
    if (!conductor(w.get(x, y + 1, z)) && kindOf(w.get(x + dx, y + 1, z + dz)) === 'trace') { out.push([dx, dz]); continue; }
    if (!conductor(id) && kindOf(w.get(x + dx, y - 1, z + dz)) === 'trace') out.push([dx, dz]);
  }
  return out;
}
export function wirePoints(g, x, y, z, dx, dz) {
  const L = wireLinks(g, x, y, z);
  if (!L.length) return true;
  if (L.length === 1) return (L[0][0] === dx && L[0][1] === dz) || (L[0][0] === -dx && L[0][1] === -dz);
  return L.some(([a, b]) => a === dx && b === dz);
}
// quasi-connectivity: rams, throwers and spouts also wake when the cell above them would power a part there
export function quasi(g, S, x, y, z) {
  const ux = x, uy = y + 1, uz = z, up = g.world.get(ux, uy, uz);
  if (up < 0) return false;
  return N6.some(([dx, dy, dz]) => { if (dx === 0 && dy === -1 && dz === 0) return false; const nx = ux + dx, ny = uy + dy, nz = uz + dz, id = g.world.get(nx, ny, nz); if (id <= 0) return false; if (conductor(id)) return blockPower(g, S, nx, ny, nz)[0] > 0; return emits(g, S, nx, ny, nz, ux, uy, uz, id) > 0; });
}
// a conductor block's power: [strong, weak] (weak = from wires on top of it or pointing into it)
export function blockPower(g, S, x, y, z) {
  let strong = 0, weak = 0;
  for (const [dx, dy, dz] of N6) {
    const sx = x + dx, sy = y + dy, sz = z + dz, id = g.world.get(sx, sy, sz), k = kindOf(id); if (!k) continue;
    if (k === 'trace') { if (dy === 1 || (dy === 0 && wirePoints(g, sx, sy, sz, -dx, -dz))) weak = Math.max(weak, S.wire.get(K(sx, sy, sz)) || 0); }
    else strong = Math.max(strong, strongInto(g, S, sx, sy, sz, x, y, z, id));
  }
  return [strong, Math.max(strong, weak)];
}
// the signal a part at (x,y,z) receives; dirs limits the sides looked at; forWire: blocks count only when strong
export function inputAt(g, S, x, y, z, dirs = N6, forWire = false) {
  let best = 0;
  for (const [dx, dy, dz] of dirs) {
    const nx = x + dx, ny = y + dy, nz = z + dz, id = g.world.get(nx, ny, nz);
    if (id <= 0) continue;
    if (conductor(id)) { const [s, w] = blockPower(g, S, nx, ny, nz); best = Math.max(best, forWire ? s : w); }
    else if (!(forWire && kindOf(id) === 'trace')) best = Math.max(best, emits(g, S, nx, ny, nz, x, y, z, id));
    if (best >= 15) return 15;
  }
  return best;
}

// ---------------------------------------------------------------- wires
function wireNeighbours(g, x, y, z) {
  const w = g.world, out = [];
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (kindOf(w.get(x + dx, y, z + dz)) === 'trace') out.push([x + dx, y, z + dz]);
    else {
      if (!conductor(w.get(x, y + 1, z)) && kindOf(w.get(x + dx, y + 1, z + dz)) === 'trace') out.push([x + dx, y + 1, z + dz]);   // up a step
      if (!conductor(w.get(x + dx, y, z + dz)) && kindOf(w.get(x + dx, y - 1, z + dz)) === 'trace') out.push([x + dx, y - 1, z + dz]);   // down a step
    }
  }
  return out;
}
// recompute a whole connected trace network; returns the cells whose level changed
export function updateNetwork(g, S, x, y, z, seen) {
  const cells = [], idx = new Map();
  idx.set(K(x, y, z), 0); cells.push([x, y, z]);
  for (let i = 0; i < cells.length && cells.length < GLIM.maxWire; i++) for (const c of wireNeighbours(g, ...cells[i])) { const k = K(...c); if (!idx.has(k)) { idx.set(k, cells.length); cells.push(c); } }
  const lvl = cells.map(([cx, cy, cz]) => inputAt(g, S, cx, cy, cz, N6, true));
  const order = cells.map((_, i) => i).sort((a, b) => lvl[b] - lvl[a]);
  // spread: a cell is the best of its own input and a neighbour's level less one (largest first, so one pass of a bucket queue)
  const buckets = Array.from({ length: 16 }, () => []);
  for (const i of order) if (lvl[i] > 0) buckets[lvl[i]].push(i);
  for (let L = 15; L > 1; L--) for (const i of buckets[L]) { if (lvl[i] !== L) continue; for (const c of wireNeighbours(g, ...cells[i])) { const j = idx.get(K(...c)); if (j !== undefined && lvl[j] < L - 1) { lvl[j] = L - 1; buckets[L - 1].push(j); } } }
  const changed = [];
  cells.forEach(([cx, cy, cz], i) => {
    const k = K(cx, cy, cz); seen?.add(k);
    if ((S.wire.get(k) || 0) !== lvl[i]) { if (lvl[i]) S.wire.set(k, lvl[i]); else S.wire.delete(k); changed.push([cx, cy, cz]); }
  });
  for (const [cx, cy, cz] of changed) {
    const id = g.world.get(cx, cy, cz), on = (S.wire.get(K(cx, cy, cz)) || 0) > 0, want = on ? B.glimmer_trace_on : B.glimmer_trace;
    if (want !== undefined && id !== want) g.world.set(cx, cy, cz, want); else markAround(g, S, cx, cy, cz);
  }
  return changed;
}

// ---------------------------------------------------------------- marking and the update loop
export function markAround(g, S, x, y, z, r = 2) {
  for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > r) continue;
    const id = g.world.get(x + dx, y + dy, z + dz); if (kindOf(id)) S.dirty.add(K(x + dx, y + dy, z + dz));
  }
}
export function process(g, budget = GLIM.perTick) {
  const S = ST(g), seen = new Set();
  let n = 0;
  while (S.dirty.size && n < budget) {
    const k = S.dirty.values().next().value; S.dirty.delete(k); n++;
    const [x, y, z] = P(k), id = g.world.get(x, y, z), kind = kindOf(id);
    if (!kind) { if (S.wire.delete(k)) markAround(g, S, x, y, z); continue; }
    if (kind === 'trace') { if (!seen.has(k)) updateNetwork(g, S, x, y, z, seen); continue; }
    evaluate(g, S, x, y, z, id, kind);
  }
  return n;
}
const edge = (S, k, on) => { const was = !!S.prev.get(k); if (on) S.prev.set(k, 1); else S.prev.delete(k); return on && !was ? 'rise' : !on && was ? 'fall' : null; };
function setOut(g, S, x, y, z, v) { const k = K(x, y, z), was = S.out.get(k) || 0; if (was === v) return; if (v) S.out.set(k, v); else S.out.delete(k); markAround(g, S, x, y, z, 3); }

function evaluate(g, S, x, y, z, id, kind) {
  const w = g.world, k = K(x, y, z), now = g.ticks;
  switch (kind) {
    case 'lamp': { const on = inputAt(g, S, x, y, z) > 0, lit = NAME(id) === 'glimmer_lamp_lit'; if (on && !lit) w.set(x, y, z, B.glimmer_lamp_lit); else if (!on && lit) g.schedule(x, y, z, GLIM.lampOff, 'glim_lamp'); break; }   // classic: on at once, off after 4 ticks
    case 'torch': {   // stands on the block below: lit unless that block is powered
      const [ax, ay, az] = attachOf(id, x, y, z), under = w.get(ax, ay, az), powered = conductor(under) ? blockPower(g, S, ax, ay, az)[1] > 0 : emits(g, S, ax, ay, az, x, y, z, under) > 0;
      const lit = litTorch(id), want = !powered && !((S.burn.get(k)?.rest || 0) > now);
      if (want !== lit) g.schedule(x, y, z, 2, 'glim_torch');
      break;
    }
    case 'relay': case 'gauge': {
      const f = front(id), inX = x + f[0], inY = y + f[1], inZ = z + f[2];
      const sides = [[f[2], 0, -f[0]], [-f[2], 0, f[0]]];
      if (kind === 'relay') {
        const locked = sides.some(([dx, , dz]) => { const sid = w.get(x + dx, y, z + dz), sk = kindOf(sid); return (sk === 'relay' || sk === 'gauge') && emits(g, S, x + dx, y, z + dz, x, y, z, sid) > 0; });
        if (locked) { if (!S.lock.has(k)) S.lock.add(k); break; } S.lock.delete(k);
        const on = inputAt(g, S, x, y, z, [f]) > 0;
        if (on !== !!S.out.get(k)) g.schedule(x, y, z, 2 * (S.mode.get(k) || 1), on ? 'glim_on' : 'glim_off');
      } else {
        let rear = inputAt(g, S, x, y, z, [f]);
        const inv = containerSignal(g, inX, inY, inZ) ?? (conductor(w.get(inX, inY, inZ)) ? containerSignal(g, inX + f[0], inY + f[1], inZ + f[2]) : null);
        if (inv !== null && inv !== undefined) rear = Math.max(rear, inv);
        const side = Math.max(...sides.map(([dx, , dz]) => { const sid = w.get(x + dx, y, z + dz), sk = kindOf(sid); return sk === 'trace' ? S.wire.get(K(x + dx, y, z + dz)) || 0 : sk === 'relay' || sk === 'gauge' || sk === 'block' ? emits(g, S, x + dx, y, z + dz, x, y, z, sid) : 0; }));
        const out = S.mode.get(k) ? Math.max(0, rear - side) : rear >= side ? rear : 0;
        if (out !== (S.out.get(k) || 0)) { S.level.set(k, out); g.schedule(x, y, z, 2, 'glim_gauge'); }
      }
      break;
    }
    case 'ram': {
      const f = front(id), dirs = N6.filter(d => !(d[0] === f[0] && d[1] === f[1] && d[2] === f[2]));
      const on = inputAt(g, S, x, y, z, dirs) > 0 || quasi(g, S, x, y, z), ext = S.ext.has(k);
      if (on && !ext) extendRam(g, S, x, y, z, id); else if (!on && ext) retractRam(g, S, x, y, z, id);
      else if (ext && !BLOCKS[w.get(x + f[0], y + f[1], z + f[2])]?.ramHead) S.ext.delete(k);   // the head was broken
      break;
    }
    case 'door': case 'trapdoor': case 'gate': {
      let on = inputAt(g, S, x, y, z) > 0;
      if (kind === 'door') { const d = BLOCKS[id].door, oy = d.up ? y - 1 : y + 1; on = on || inputAt(g, S, x, oy, z) > 0; const e = edge(S, K(x, d.up ? y - 1 : y, z), on); if (e && !!d.open !== on) g.toggleDoor?.(x, y, z, true); break; }
      const e = edge(S, k, on); if (!e) break;
      const open = kind === 'trapdoor' ? !!BLOCKS[id].trapdoor.open : !!BLOCKS[id].gate.open;
      if (open !== on) { w.set(x, y, z, kind === 'trapdoor' ? trapToggle(id, 0) : gateToggle(id)); g.audio?.play?.('door'); }
      break;
    }
    case 'thrower': case 'dropper': case 'crafter': case 'chime': case 'keg': {
      const e = edge(S, k, inputAt(g, S, x, y, z) > 0 || ((kind === 'thrower' || kind === 'dropper') && quasi(g, S, x, y, z)));
      if (e !== 'rise') break;
      if (kind === 'chime') playChime(g, S, x, y, z);
      else if (kind === 'keg') { w.set(x, y, z, 0); if (g.entities?.prime) g.entities.prime(x, y, z, BLOCKS[id].explosive || 4); else { g.audio?.play?.('fuse'); g.schedule(x, y, z, 80, 'glim_keg:' + (BLOCKS[id].explosive || 4)); } }
      else g.schedule(x, y, z, 4, 'glim_act');   // the classic 4-tick delay
      break;
    }
    case 'funnel': { if (inputAt(g, S, x, y, z) > 0) S.lock.add(k); else S.lock.delete(k); S.funnels.add(k); break; }
    case 'sun': S.suns.add(k); sunLevel(g, S, x, y, z); break;
    case 'sensor': S.sensors.add(k); break;
    default: break;
  }
}

// ---------------------------------------------------------------- scheduled steps
function onScheduled(g, x, y, z, kind) {
  if (!kind?.startsWith?.('glim')) return;
  const S = ST(g), w = g.world, k = K(x, y, z), id = w.get(x, y, z), now = g.ticks;
  if (kind === 'glim_mark') { markAround(g, S, x, y, z, 3); return; }
  if (kind === 'glim_torch') {
    if (kindOf(id) !== 'torch') return;
    const [ax, ay, az] = attachOf(id, x, y, z), under = w.get(ax, ay, az), powered = conductor(under) ? blockPower(g, S, ax, ay, az)[1] > 0 : emits(g, S, ax, ay, az, x, y, z, under) > 0;
    const b = S.burn.get(k) || { flips: [], rest: 0 }; S.burn.set(k, b);
    const want = !powered && !(b.rest > now), lit = litTorch(id);
    if (want === lit) return;
    b.flips = b.flips.filter(t => now - t < GLIM.torchWindow); b.flips.push(now);
    if (b.flips.length > GLIM.torchBurn) { b.rest = now + GLIM.torchRest; b.flips = []; g.particles?.burst?.(x + 0.5, y + 0.7, z + 0.5, 0x555555, 6); g.audio?.play?.('fizz'); w.set(x, y, z, torchId(id, false)); g.schedule(x, y, z, GLIM.torchRest + 1, 'glim_mark'); return; }
    w.set(x, y, z, torchId(id, want)); return;
  }
  if (kind === 'glim_on' || kind === 'glim_off') {
    if (kindOf(id) !== 'relay' || S.lock.has(k)) return;
    const D = 2 * (S.mode.get(k) || 1);
    if (kind === 'glim_on') { S.onAt ||= new Map(); S.onAt.set(k, now); }
    else { const t0 = S.onAt?.get(k); if (t0 !== undefined && now - t0 < D) { g.schedule(x, y, z, D - (now - t0), 'glim_off'); return; } }   // classic: a short pulse comes out at least as long as the delay
    setOut(g, S, x, y, z, kind === 'glim_on' ? 15 : 0); S.dirty.add(k); return;
  }
  if (kind === 'glim_gauge') { if (kindOf(id) !== 'gauge') return; setOut(g, S, x, y, z, S.level.get(k) || 0); return; }
  if (kind === 'glim_pulse') { if (kindOf(id) !== 'watcher') return; if (!S.out.get(k)) { setOut(g, S, x, y, z, 15); g.schedule(x, y, z, 2, 'glim_pulse_off'); } return; }
  if (kind === 'glim_pulse_off') { setOut(g, S, x, y, z, 0); return; }
  if (kind === 'glim_act') { act(g, S, x, y, z, id); return; }
  if (kind === 'glim_lamp') { if (NAME(id) === 'glimmer_lamp_lit' && !(inputAt(g, S, x, y, z) > 0)) w.set(x, y, z, B.glimmer_lamp); return; }
  if (kind.startsWith('glim_keg:')) { g.entities?.explode?.(x + 0.5, y + 0.5, z + 0.5, +kind.slice(9) || 4); return; }
}

// ---------------------------------------------------------------- rams (pistons)
const immovable = (g, x, y, z, id) => { const d = BLOCKS[id]; return !d || d.hardness < 0 || d.hardness >= 50 || d.ramHead || !!g.blockEntities?.get?.(g.beKey?.(x, y, z)) || (kindOf(id) === 'ram' && ST(g).ext.has(K(x, y, z))); };
const pushable = id => id === 0 || (id > 0 && (BLOCKS[id].liquid || BLOCKS[id].replaceable));
// classic push reaction "destroy": torches, plants, carpets, buttons, trace and other non-solid parts break into their item
const breaksOnPush = id => { const d = id > 0 && BLOCKS[id]; return !!d && !d.liquid && !d.replaceable && (!d.solid || d.shape === 'cross') && !d.ramHead && !kindOf(id)?.match?.(/^(ram)$/); };
const noStick = id => /_glazed_tiles?$/.test(NAME(id));   // glazed tiles slide off gel and honey
const sticky = id => /^(gel_block|honey_block)$/.test(NAME(id));
// the blocks a ram facing f at (x,y,z) would push (null: blocked or more than 12)
export function pushSet(g, x, y, z, f, pullFrom) {
  const w = g.world, set = new Map(), q = [], broken = new Map();
  const add = (cx, cy, cz, line) => {
    const id = w.get(cx, cy, cz);
    if (cx === x && cy === y && cz === z) return true;
    if (id < 0) return false;
    if (pushable(id)) return true;
    const k = K(cx, cy, cz); if (set.has(k) || broken.has(k)) return true;
    if (breaksOnPush(id)) { if (line) broken.set(k, [cx, cy, cz, id]); return true; }
    if (immovable(g, cx, cy, cz, id)) return line ? false : true;
    set.set(k, [cx, cy, cz, id]); q.push([cx, cy, cz, id]);
    return set.size <= GLIM.ramLimit;
  };
  if (!add(...pullFrom, true)) return null;
  for (let i = 0; i < q.length; i++) {
    const [cx, cy, cz, id] = q[i];
    if (!add(cx + f[0], cy + f[1], cz + f[2], true)) return null;   // what is in front moves too
    if (sticky(id)) for (const [dx, dy, dz] of N6) { const nid = w.get(cx + dx, cy + dy, cz + dz); if (noStick(nid) || (sticky(nid) && NAME(nid) !== NAME(id)) || breaksOnPush(nid)) continue; if (!add(cx + dx, cy + dy, cz + dz, false)) return null; }   // gel and honey drag what touches them (classic: not each other, not glazed tiles)
  }
  if (set.size > GLIM.ramLimit) return null;
  const out = [...set.values()]; out.broken = [...broken.values()]; return out;
}
function moveBlocks(g, list, f) {
  for (const [bx, by, bz, bid] of list.broken || []) { g.world.set(bx, by, bz, 0); const dr = BLOCKS[bid]?.drop; if (dr) g.entities?.dropItem?.(baseOf(dr), 1, bx + 0.5, by + 0.5, bz + 0.5); }
  const w = g.world, edits = [], dest = new Set(list.map(([x, y, z]) => K(x + f[0], y + f[1], z + f[2])));
  for (const [x, y, z, id] of list) {
    const tx = x + f[0], ty = y + f[1], tz = z + f[2], cur = w.get(tx, ty, tz);
    if (cur > 0 && !list.some(c => c[0] === tx && c[1] === ty && c[2] === tz) && BLOCKS[cur].replaceable && !BLOCKS[cur].liquid && BLOCKS[cur].drop) g.entities?.dropItem?.(BLOCKS[cur].drop, 1, tx + 0.5, ty + 0.5, tz + 0.5);
    edits.push([tx, ty, tz, id]);
  }
  for (const [x, y, z] of list) if (!dest.has(K(x, y, z))) edits.unshift([x, y, z, 0]);
  w.setMany(edits);
}
export function extendRam(g, S, x, y, z, id) {
  const f = front(id), hx = x + f[0], hy = y + f[1], hz = z + f[2];
  const list = pushSet(g, x, y, z, f, [hx, hy, hz]); if (!list) return false;
  moveBlocks(g, list, f);
  const head = NAME(id) === 'sticky_ram_block' ? B.sticky_ram_head : B.ram_head;
  S.ext.add(K(x, y, z));
  g.world.set(hx, hy, hz, orientedId(head, facingOf(id)));
  g.audio?.play?.('piston_out') ; return true;
}
export function retractRam(g, S, x, y, z, id) {
  const f = front(id), hx = x + f[0], hy = y + f[1], hz = z + f[2], w = g.world;
  S.ext.delete(K(x, y, z));
  if (BLOCKS[w.get(hx, hy, hz)]?.ramHead) w.set(hx, hy, hz, 0);
  if (NAME(id) === 'sticky_ram_block') {
    const px = hx + f[0], py = hy + f[1], pz = hz + f[2], pid = w.get(px, py, pz);
    if (pid > 0 && !pushable(pid) && !immovable(g, px, py, pz, pid)) {
      const back = [-f[0], -f[1], -f[2]], list = sticky(pid) ? pushSet(g, x, y, z, back, [px, py, pz]) : [[px, py, pz, pid]];
      if (list?.length) moveBlocks(g, list, back);
    }
  }
  g.audio?.play?.('piston_in'); return true;
}

// ---------------------------------------------------------------- containers
export function containerAt(g, x, y, z) {
  const id = g.world.get(x, y, z); if (!(id > 0)) return null;
  const d = BLOCKS[id]; if (!d?.ui) return null;
  if (d.ui === 'chest' || d.ui === 'kiln' || d.ui === 'crafter' || BE_TYPES[d.ui]) { const be = g.blockEntity?.(x, y, z, d.ui === 'chest' ? 'chest' : d.ui); return be && (be.items || be.slots) ? be : null; }
  return null;
}
// what a gauge reads from a block that is not a container (classic: cake bites, a hive's honey, a frame with its eye, a jukebox's disc)
export const READS = {
  hive: (g, x, y, z) => { const be = g.blockEntities?.get?.(g.beKey?.(x, y, z)); return be ? Math.min(15, (be.honey || 0)) : 0; },
  rift_frame_eye: () => 15,
};
export function containerSignal(g, x, y, z) {
  const id0 = g.world.get(x, y, z), d0 = id0 > 0 && BLOCKS[id0];
  if (d0?.hive) return READS.hive(g, x, y, z);
  if (d0 && READS[NAME(id0)]) return READS[NAME(id0)](g, x, y, z);
  if (d0?.bites !== undefined) return Math.max(0, 14 - 2 * d0.bites);
  const be = containerAt(g, x, y, z); if (!be) return null;
  const arr = be.items || be.slots; let fill = 0, any = false;
  for (const s of arr) if (s) { any = true; fill += s.n / (ITEMS[s.id]?.maxStack || 64); }
  return any ? Math.floor(1 + fill / arr.length * 14) : 0;
}
// put one item of a stack into a container (from: 'top' | 'side' for kilns); true when it went in
const KILNS = new Set(['kiln', 'blast_kiln', 'smoke_oven']);
export function insertOne(be, st, from = 'top') {
  const arr = be.items || be.slots, one = tailCopy(st, 1), max = ITEMS[st.id]?.maxStack || 64;
  if (isStoreKind(be.type) && !takes(be.type, one)) return false;   // a woodpile takes only wood (src/storepile.js)
  if (be.slots && from !== 'top' && KILNS.has(be.type) && !FUEL[st.id]) return false;   // the fuel slot takes only fuel (classic)
  const idx = be.slots ? [from === 'top' ? 0 : 1] : arr.map((_, i) => i);
  for (const i of idx) { const s = arr[i]; if (s && s.id === st.id && s.n < max && !s.ench && !st.ench && !s.map && !st.map && !s.dmg && !st.dmg && canMerge(s, one)) { mixInto(s, one, 1); s.n++; return true; } }
  for (const i of idx) if (!arr[i]) { arr[i] = one; return true; }
  return false;
}
// a bundle tied for free (src/stacking.js freeContainer: quivers, ore sacks, book stacks...) is a wrapping, not a thing: a funnel,
// a dropper or a cart takes its things out one at a time, the top one first, so a kiln or a thrower behind it still gets
// raw ore, coal or an arrow and never the sack itself; the emptied wrapping goes
function pullOne(items) {
  for (let j = items.length - 1; j >= 0; j--) {
    const s = items[j]; if (!s || !(s.n > 0)) { items.splice(j, 1); continue; }
    if (Array.isArray(s.items) && freeContainer(s)) { const one = pullOne(s.items); if (!s.items.length) items.splice(j, 1); if (one) return one; continue; }
    const one = tailCopy(s, 1); s.n--; if (s.n <= 0) items.splice(j, 1); return one;
  }
  return null;
}
export function takeOne(be) {
  const arr = be.items || be.slots, idx = be.slots ? [2] : arr.map((_, i) => i);
  for (const i of idx) {
    const s = arr[i]; if (!s || !(s.n > 0)) continue;
    if (Array.isArray(s.items) && freeContainer(s)) { const one = pullOne(s.items); if (!s.items.length) arr[i] = null; if (one) return one; continue; }
    const one = tailCopy(s, 1); s.n--; if (s.n <= 0) arr[i] = null; return one;
  }
  return null;
}
const dropOut = (g, st, x, y, z, f) => { const { id, n, ...extra } = st; g.entities?.dropItem?.(id, n, x + 0.5 + f[0] * 0.7, y + 0.5 + f[1] * 0.7, z + 0.5 + f[2] * 0.7, Object.keys(extra).length ? extra : null); const d = g.entities?.drops?.[g.entities.drops.length - 1]; if (d?.vel?.set) d.vel.set(f[0] * 0.2, f[1] * 0.2 + 0.05, f[2] * 0.2); };

// what a thrower does with an item: name -> (g, ctx {x, y, z, tx, ty, tz, f, stack, use, be, i}) -> true when handled (vehicles.js adds carts and boats)
export const DISPENSE = {};
// ---------------------------------------------------------------- thrower, spout, crafting press, chime
function act(g, S, x, y, z, id) {
  const k = kindOf(id), f = front(id), w = g.world, tx = x + f[0], ty = y + f[1], tz = z + f[2];
  if (k === 'crafter') {
    const be = g.blockEntity?.(x, y, z, 'crafter'); if (!be) return;
    const r = craftResult(be.items, 3); if (!r) { g.audio?.play?.('click'); return; }
    for (let i = 0; i < 9; i++) if (be.items[i]) { if (--be.items[i].n <= 0) be.items[i] = null; }
    const into = containerAt(g, tx, ty, tz); let left = r.n;
    if (into) while (left > 0 && insertOne(into, r, 'top')) left--;
    if (left > 0) dropOut(g, tailCopy(r, left), x, y, z, f);
    g.audio?.play?.('craft'); return;
  }
  const be = g.blockEntity?.(x, y, z, 'chest'); if (!be?.items) return;
  const full = be.items.map((s, i) => (s ? i : -1)).filter(i => i >= 0); if (!full.length) { g.audio?.play?.('click'); return; }
  const i = full[Math.floor(Math.random() * full.length)];
  let s = be.items[i], d = ITEMS[s.id];
  let use = () => { if (--s.n <= 0) be.items[i] = null; };
  // a quiver in a thrower (a funnel can carry an auto-tied one here) shoots its next arrow, not itself
  const quiver = k === 'thrower' && d.holds === 'arrows' && s.items?.length ? s : null;
  if (quiver) {
    s = quiver.items[quiver.items.length - 1]; d = ITEMS[s.id];
    use = () => { if (--s.n <= 0) quiver.items.pop(); if (!quiver.items.length && freeContainer(quiver)) be.items[i] = null; };
  }
  if (k === 'dropper') { const into = containerAt(g, tx, ty, tz), sid = s.id; if (into) { if (insertOne(into, s)) { use(); g.events?.emit?.('funnel', x, y, z, sid); } return; } dropOut(g, tailCopy(s, 1), x, y, z, f); use(); g.events?.emit?.('funnel', x, y, z, sid); g.audio?.play?.('click'); return; }
  // thrower: the classic dispenser behaviours
  const cur = w.get(tx, ty, tz), T = g.THREE;
  if (DISPENSE[d.name]?.(g, { x, y, z, tx, ty, tz, f, stack: s, use, be, i })) return;
  if ((d.name === 'arrow' || d.name === 'tipped_arrow') && g.entities?.shoot) {
    const from = T ? new T.Vector3(tx + 0.5, ty + 0.5, tz + 0.5) : { x: tx + 0.5, y: ty + 0.5, z: tz + 0.5, clone() { return this; } };
    const dir = T ? new T.Vector3(f[0], f[1] + 0.1, f[2]) : { x: f[0], y: f[1] + 0.1, z: f[2] };
    g.entities.shoot('arrow', from, dir, null, 1.1); const pr = g.entities.projectiles?.[g.entities.projectiles.length - 1]; if (pr && d.name === 'tipped_arrow') pr.pot = s.dmg | 0;
    use(); return;
  }
  if ((d.name === 'water_bucket' || d.name === 'lava_bucket') && (cur === 0 || BLOCKS[cur]?.replaceable)) { w.set(tx, ty, tz, d.name === 'water_bucket' ? B.water : B.lava); be.items[i] = { id: B.bucket, n: 1 }; return; }
  if (d.name === 'bucket' && (cur === B.water || cur === B.lava)) { w.set(tx, ty, tz, 0); use(); const fill = { id: cur === B.water ? B.water_bucket : B.lava_bucket, n: 1 }; if (!insertOne(be, fill)) dropOut(g, fill, x, y, z, f); return; }
  if (d.name === 'bone_meal' && cur > 0 && BLOCKS[cur]?.onUse) { BLOCKS[cur].onUse({ x: tx, y: ty, z: tz, game: g, stack: s, machine: true }); use(); return; }
  if (d.name === 'flint_striker' && (cur === 0)) { if (B.fire !== undefined) w.set(tx, ty, tz, B.fire); s.dmg = (s.dmg || 0) + 1; if (s.dmg >= (d.durability || 64)) be.items[i] = null; return; }
  if (d.isBlock && BLOCKS[s.id]?.explosive && cur === 0) { use(); if (g.entities?.prime) g.entities.prime(tx, ty, tz, BLOCKS[s.id].explosive); else { g.audio?.play?.('fuse'); g.schedule(tx, ty, tz, 80, 'glim_keg:' + BLOCKS[s.id].explosive); } return; }
  if (d.armor && g.player && Math.abs(g.player.pos.x - (tx + 0.5)) < 1 && Math.abs(g.player.pos.z - (tz + 0.5)) < 1 && Math.abs(g.player.pos.y - ty) < 2 && !g.player.armor[d.armor.slot]) { g.player.armor[d.armor.slot] = { ...s, n: 1 }; use(); g.ui?.refresh?.(); return; }
  dropOut(g, tailCopy(s, 1), x, y, z, f); use(); g.audio?.play?.('click');
}
const INSTRUMENT = d => { const n = d?.name || '', s = d?.sound; if (!d) return 'harp'; if (/gold_block/.test(n)) return 'bell'; if (/clay/.test(n)) return 'flute'; if (/packed_ice|ice/.test(n)) return 'chime'; if (/wool/.test(n)) return 'guitar'; if (/bone/.test(n)) return 'xylophone'; if (/iron_block/.test(n)) return 'iron_xylophone'; if (/soul|ashsoil/.test(n)) return 'cow_bell'; if (/pumpkin/.test(n)) return 'didgeridoo'; if (/hay|bale/.test(n)) return 'banjo'; if (/sunshard|glow/.test(n)) return 'pling'; if (s === 'wood') return 'bass'; if (s === 'sand' || s === 'gravel') return 'snare'; if (s === 'glass') return 'hat'; if (s === 'stone') return 'basedrum'; return 'harp'; };
export function playChime(g, S, x, y, z) {
  const k = K(x, y, z), pitch = S.mode.get(k) || 0, inst = INSTRUMENT(BLOCKS[Math.max(0, g.world.get(x, y - 1, z))]);
  if (g.world.get(x, y + 1, z) !== 0) return null;   // muffled by a block on top
  g.events?.emit?.('note', x, y, z, inst, pitch); g.particles?.burst?.(x + 0.5, y + 1.2, z + 0.5, [0x40c040, 0xc0c040, 0xc04040, 0x4040c0][pitch % 4], 2, 0.05);
  noise(g, x, y, z, 6);
  return { inst, pitch };
}

// ---------------------------------------------------------------- inputs from the world: plates, snare lines, sun, targets, vibrations
function feetOf(e) { return [Math.floor(e.pos.x), Math.floor(e.pos.y + 0.05), Math.floor(e.pos.z)]; }
export function tickPlates(g, S) {
  const w = g.world, now = g.ticks, count = new Map();
  const visit = (e, mob) => { const [x, y, z] = feetOf(e), id = w.get(x, y, z); if (kindOf(id) !== 'plate') return; const k = K(x, y, z), c = count.get(k) || { mob: 0, any: 0, id }; c.any++; if (mob) c.mob++; count.set(k, c); };
  if (g.player && !g.player.dead && g.player.mode !== 'spectator') visit(g.player, true);
  for (const e of g.entities?.list || []) if (!e.dead) visit(e, true);
  for (const d of g.entities?.drops || []) visit(d, false);
  for (const [k, c] of count) {
    const n = NAME(c.id), lvl = n === 'light_weighted_pressure_plate' ? Math.min(15, c.any) : n === 'heavy_weighted_pressure_plate' ? Math.min(15, Math.ceil(c.any / 10)) : n === 'stone_pressure_plate' ? (c.mob ? 15 : 0) : 15;
    if (!lvl) continue;
    const was = S.plates.get(k); S.plates.set(k, { level: lvl, until: now + (/weighted/.test(n) ? 10 : GLIM.plateDelay) });
    if (!was || was.level !== lvl) { markAround(g, S, ...P(k), 3); g.audio?.play?.('click'); }
  }
  for (const [k, v] of S.plates) if (v.until <= now && !count.has(k)) { S.plates.delete(k); markAround(g, S, ...P(k), 3); }
}
export function tickSnares(g, S) {
  const w = g.world, now = g.ticks;
  const trip = (e) => {
    const [x, y, z] = feetOf(e); if (NAME(w.get(x, y, z)) !== 'snare_wire') return;
    for (const [ax, az] of [[1, 0], [0, 1]]) {
      const ends = [];
      for (const s of [1, -1]) for (let i = 1; i <= 40; i++) { const id = w.get(x + ax * s * i, y, z + az * s * i), n = NAME(id); if (n === 'snare_wire') continue; if (n === 'snare_hook') ends.push([x + ax * s * i, y, z + az * s * i]); break; }
      if (ends.length === 2) for (const [hx, hy, hz] of ends) { const k = K(hx, hy, hz), was = (S.timer.get(k) || 0) > now; S.timer.set(k, now + 10); S.level.set(k, 15); if (!was) { markAround(g, S, hx, hy, hz, 3); g.audio?.play?.('click'); } g.schedule(hx, hy, hz, 11, 'glim_mark'); }
    }
  };
  if (g.player && !g.player.dead && !g.player.sneak) trip(g.player);
  for (const e of g.entities?.list || []) if (!e.dead) trip(e);
}
export function sunLevel(g, S, x, y, z) {
  const k = K(x, y, z), day = g.world.dim === 0 ? Math.max(0, Math.min(1, ((g.daylight ?? 1) - 0.1) / 0.9)) : 0;
  const open = g.world.skyExposed ? g.world.skyExposed(x, y, z) : true, lvl = open ? Math.round(day * 15) : 0;
  setOut(g, S, x, y, z, S.mode.get(k) ? 15 - lvl : lvl);
}
// arrows that stuck in a bullseye: stronger nearer the middle of the face
export function tickTargets(g, S) {
  for (const pr of g.entities?.projectiles || []) {
    if (pr.stuck && pr.kind === 'arrow') {   // a stuck arrow keeps a wooden button or a wooden plate pressed (classic)
      const ax = Math.floor(pr.pos.x), ay = Math.floor(pr.pos.y), az = Math.floor(pr.pos.z), aid = g.world.get(ax, ay, az), an = NAME(aid), ak = K(ax, ay, az);
      if (/^wooden_(side_)?button$/.test(an)) { const was = (S.timer.get(ak) || 0) > g.ticks; S.timer.set(ak, g.ticks + 30); if (!was) markAround(g, S, ax, ay, az, 3); g.schedule(ax, ay, az, 31, 'glim_mark'); }
      else if (an === 'wooden_pressure_plate') { const was = S.plates.get(ak); S.plates.set(ak, { level: 15, until: g.ticks + GLIM.plateDelay }); if (!was) markAround(g, S, ax, ay, az, 3); }
    }
    if (!pr.stuck || pr._tgt) continue; pr._tgt = true;
    const x = Math.floor(pr.pos.x), y = Math.floor(pr.pos.y), z = Math.floor(pr.pos.z); if (NAME(g.world.get(x, y, z)) !== 'target_block') continue;
    hitTarget(g, S, x, y, z, pr.pos, pr.kind === 'arrow' ? 20 : 8);
  }
}
export function hitTarget(g, S, x, y, z, at, ticks = 20) {
  const fx = at.x - x - 0.5, fy = at.y - y - 0.5, fz = at.z - z - 0.5, ax = [Math.abs(fx), Math.abs(fy), Math.abs(fz)], m = ax.indexOf(Math.max(...ax));
  const off = Math.hypot(...ax.filter((_, i) => i !== m)), lvl = Math.max(1, Math.min(15, Math.ceil(15 * (1 - off / 0.5))));
  const k = K(x, y, z); S.timer.set(k, g.ticks + ticks); S.level.set(k, lvl); markAround(g, S, x, y, z, 3); g.schedule(x, y, z, ticks + 1, 'glim_mark');
  return lvl;
}
// vibrations: a hush sensor within 8 blocks wakes (stronger nearer); a tuned one only to its frequency
export const FREQ = { step: 1, swim: 1, projectile: 2, hit: 3, eat: 8, place: 13, break: 12, change: 11, note: 6, open: 10 };
export function noise(g, x, y, z, freq = 11) {
  const S = ST(g), now = g.ticks, R = GLIM.sensorRange;
  for (const k of [...S.sensors]) {
    const [sx, sy, sz] = P(k), id = g.world.get(sx, sy, sz); if (id < 0) continue; if (kindOf(id) !== 'sensor') { S.sensors.delete(k); continue; }
    const d = Math.hypot(sx + 0.5 - x, sy + 0.5 - y, sz + 0.5 - z); if (d > R || (S.timer.get(k) || 0) + GLIM.sensorCooldown > now) continue;   // active 30, then 10 of cooldown
    if (BLOCKS[id].tuned) { const f = front(id), want = inputAt(g, S, sx, sy, sz, [f]); if (want && want !== freq) continue; }
    S.timer.set(k, now + GLIM.sensorTicks); S.level.set(k, Math.max(1, 15 - Math.floor(d * 15 / (R + 1)))); markAround(g, S, sx, sy, sz, 3); g.schedule(sx, sy, sz, GLIM.sensorTicks + 1, 'glim_mark');
    g.events?.emit?.('vibration', sx, sy, sz, x, y, z);
  }
}
export function tickFunnels(g, S) {
  if (g.ticks % GLIM.funnelTicks) return;
  for (const k of [...S.funnels]) {
    const [x, y, z] = P(k), id = g.world.get(x, y, z); if (id < 0) continue; if (kindOf(id) !== 'funnel') { S.funnels.delete(k); continue; }
    if (S.lock.has(k)) continue;
    const me = g.blockEntity?.(x, y, z, 'chest'); if (!me?.items) continue;
    // push first (classic order), then pull; the spout feeds the container under it, else the one beside it
    const under = containerAt(g, x, y - 1, z), below = under || [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => kindOf(g.world.get(x + dx, y, z + dz)) === 'funnel' ? null : containerAt(g, x + dx, y, z + dz)).find(Boolean);
    // classic: a funnel above a kiln fills its input, one beside it its fuel; the first item that fits goes
    if (below) for (const s of me.items) if (s) { if (insertOne(below, s, under ? 'top' : 'side')) { const sid = s.id; s.n--; if (s.n <= 0) me.items[me.items.indexOf(s)] = null; g.events?.emit?.('funnel', x, y, z, sid); break; } }   // 'funnel': a transfer (sound)
    const above = containerAt(g, x, y + 1, z);
    if (above) { const one = takeOne(above); if (one) { if (insertOne(me, one)) g.events?.emit?.('funnel', x, y, z, one.id); else insertOne(above, one); } }
    else for (const d of [...(g.entities?.drops || [])]) {
      if (Math.floor(d.pos.x) !== x || Math.floor(d.pos.z) !== z || d.pos.y < y + 0.5 || d.pos.y > y + 2) continue;
      const st = { id: d.id, n: 1, ...(d.extra || {}) };
      if (insertOne(me, st)) { g.events?.emit?.('funnel', x, y, z, st.id); d.n--; if (d.n <= 0) { g.entities.group?.remove?.(d.mesh); g.entities.drops.splice(g.entities.drops.indexOf(d), 1); } }
      break;
    }
  }
}

// ---------------------------------------------------------------- use (levers, buttons, relays, gauges, sun gauges, chimes)
const markUse = (g, x, y, z) => { const S = ST(g); markAround(g, S, x, y, z, 3); return S; };
function useLever({ x, y, z, game: g }) { const id = g.world.get(x, y, z), on = leverOn(id); g.world.set(x, y, z, BLOCKS[id].wallMount ? orientedId(on ? B.stone_side_lever : B.stone_side_lever_on, facingOf(id)) : on ? B.stone_lever : B.stone_lever_on); g.audio?.play?.('click'); markUse(g, x, y, z); return true; }
function useButton({ x, y, z, game: g }) { const id = g.world.get(x, y, z), S = ST(g), k = K(x, y, z); if ((S.timer.get(k) || 0) > g.ticks) return true; const t = BLOCKS[id].button?.ticks || 20; S.timer.set(k, g.ticks + t); markAround(g, S, x, y, z, 3); g.schedule(x, y, z, t + 1, 'glim_mark'); g.audio?.play?.('click'); return true; }
function cycleMode(n) {   // n = 4: relay delay 1-4; n = 1: a two-way switch (gauge subtract, sun gauge invert)
  return ({ x, y, z, game: g }) => { const S = ST(g), k = K(x, y, z), cur = S.mode.get(k) || 0, v = n === 4 ? (Math.max(1, cur) % 4) + 1 : cur ? 0 : 1; if (v) S.mode.set(k, v); else S.mode.delete(k); g.audio?.play?.('click'); S.dirty.add(k); markAround(g, S, x, y, z, 2); return true; };
}
function useChime({ x, y, z, game: g, stack }) { if (g.player?.sneak && stack) return false; const S = ST(g), k = K(x, y, z); S.mode.set(k, ((S.mode.get(k) || 0) + 1) % 25); playChime(g, S, x, y, z); return true; }

// ---------------------------------------------------------------- crafting press screen
DISPENSE.glass_flask = (g, c) => { const b = g.world.get(c.tx, c.ty, c.tz); if (!(b > 0 && (BLOCKS[b].fluid || BLOCKS[b].name) === 'water' && BLOCKS[b].liquid) || B.potion === undefined) return false; c.use(); const fl = { id: B.potion, n: 1, dmg: 0 }; if (!insertOne(c.be, fl)) dropOut(g, fl, c.x, c.y, c.z, c.f); return true; };
DISPENSE.shears = (g, c) => { const e = (g.entities?.list || []).find(m => !m.dead && Math.floor(m.pos.x) === c.tx && Math.floor(m.pos.z) === c.tz && Math.abs(m.pos.y - c.ty) < 1.5 && m.wool !== undefined && !m.sheared); if (!e) return false; shear(g, e); c.stack.dmg = (c.stack.dmg || 0) + 1; return true; };
BE_TYPES.crafter = () => ({ items: new Array(9).fill(null) });
UI_SCREENS.crafter = (g, be) => {
  const ui = g.ui, box = document.createElement('div'), redraws = []; box.className = 'panel';
  const row = document.createElement('div'); row.className = 'craft-row';
  const out = [null], gridEl = ui.grid(be.items, 0, 9, 3, null, () => { out[0] = craftResult(be.items, 3); outG.redraw(); });
  const outG = ui.grid(out, 0, 1, 1, { preview: true }); out[0] = craftResult(be.items, 3);
  const arrow = document.createElement('div'); arrow.className = 'arrow'; arrow.innerHTML = '&#10140;';
  row.append(gridEl, arrow, outG); box.append(row, ui.playerInvSection(redraws));
  redraws.push(gridEl.redraw, outG.redraw);
  const scr = ui.show(box); scr.redraw = () => redraws.forEach(f => f());
};

// ---------------------------------------------------------------- install
const on = (n, f) => { if (B[n] !== undefined) BLOCKS[B[n]].onUse = f; };
on('stone_lever', useLever); on('stone_lever_on', useLever);
on('wooden_button', useButton); on('stone_button', useButton); on('stone_side_lever', useLever); on('stone_side_lever_on', useLever); on('wooden_side_button', useButton); on('stone_side_button', useButton);
on('glimmer_relay', cycleMode(4)); on('glimmer_gauge', cycleMode(1)); on('sun_gauge', cycleMode(1)); on('chime_block', useChime);
if (B.string !== undefined && B.snare_wire !== undefined && !ITEMS[B.string].places) ITEMS[B.string].places = B.snare_wire;   // string lays a snare line
if (B.glimmer_dust !== undefined && B.glimmer_trace !== undefined) ITEMS[B.glimmer_dust].places ??= B.glimmer_trace;
// recipes (classic shapes)
const R = (pat, key, out, n = 1) => { if (out !== undefined && Object.values(key).every(v => v !== undefined)) shaped(pat, key, out, n, 'parity'); };
R(['D', 'S'], { D: B.glimmer_dust, S: B.stick }, B.glimmer_torch);
R(['DDD', 'DDD', 'DDD'], { D: B.glimmer_dust }, B.glimmer_block);
if (B.glimmer_block !== undefined && B.glimmer_dust !== undefined) shapeless([B.glimmer_block], B.glimmer_dust, 9, 'parity');
R(['T', 'C'], { T: B.stick, C: B.cobblestone }, B.stone_lever);
R(['TDT', 'SSS'], { T: B.glimmer_torch, D: B.glimmer_dust, S: B.stone }, B.glimmer_relay);
R([' T ', 'TQT', 'SSS'], { T: B.glimmer_torch, Q: B.ember_quartz, S: B.stone }, B.glimmer_gauge);
R([' D ', 'DGD', ' D '], { D: B.glimmer_dust, G: B.sunshard }, B.glimmer_lamp);
R(['PPP', 'CIC', 'CDC'], { P: B.oak_planks, C: B.cobblestone, I: B.iron_ingot, D: B.glimmer_dust }, B.ram_block);
R(['G', 'R'], { G: B.gel_ball, R: B.ram_block }, B.sticky_ram_block);
R(['CCC', 'DDQ', 'CCC'], { C: B.cobblestone, D: B.glimmer_dust, Q: B.ember_quartz }, B.watcher_block);
R(['GGG', 'QQQ', 'WWW'], { G: B.glass, Q: B.ember_quartz, W: B.oak_slab ?? B.oak_planks }, B.sun_gauge);
R(['CCC', 'CBC', 'CDC'], { C: B.cobblestone, B: B.bow, D: B.glimmer_dust }, B.thrower);
R(['CCC', 'C C', 'CDC'], { C: B.cobblestone, D: B.glimmer_dust }, B.dropper);
R(['I I', 'ICI', ' I '], { I: B.iron_ingot, C: B.chest }, B.funnel);
R(['III', 'ITI', 'RDR'], { I: B.iron_ingot, T: B.crafting_table, R: B.glimmer_dust, D: B.dropper }, B.auto_crafter);
R([' D ', 'DHD', ' D '], { D: B.glimmer_dust, H: B.hay_bale ?? B.wheat }, B.target_block);
R(['PPP', 'PDP', 'PPP'], { P: B.oak_planks, D: B.glimmer_dust }, B.chime_block);
R(['SSS', 'HHH'], { S: B.hush_shard, H: B.hush_vein ?? B.stone }, B.hush_sensor);
R([' Q ', 'QSQ'], { Q: B.ember_quartz, S: B.hush_sensor }, B.tuned_hush_sensor);

let lastStep = 0, sunT = 0;
export const Glimmer = system({
  name: 'parity_glimmer',
  tick(g) {
    const S = ST(g);
    tickPlates(g, S); if (g.ticks % 2 === 0) tickSnares(g, S); tickTargets(g, S); tickFunnels(g, S);
    if (++sunT >= 20) { sunT = 0; for (const k of [...S.suns]) { const [x, y, z] = P(k), id = g.world.get(x, y, z); if (id < 0) continue; if (kindOf(id) !== 'sun') { S.suns.delete(k); continue; } sunLevel(g, S, x, y, z); } }
    const p = g.player;   // footsteps are vibrations (sneaking is silent)
    if (p && !p.dead && S.sensors.size && !p.sneak && p.walkDist - lastStep > 1.6) { lastStep = p.walkDist; noise(g, p.pos.x, p.pos.y, p.pos.z, p.inWater ? FREQ.swim : FREQ.step); }
    process(g);
  },
  onScheduled,
  onNeighbor(g, x, y, z, old, b, side) {
    if (side) return;
    const S = ST(g);
    markAround(g, S, x, y, z, 2);
    if (kindOf(old) === 'trace' && kindOf(b) !== 'trace') S.wire.delete(K(x, y, z));   // a trace taken away
    if (kindOf(b) === 'funnel') S.funnels.add(K(x, y, z));
    if (kindOf(b) === 'sensor') S.sensors.add(K(x, y, z));
    if (kindOf(b) === 'sun') S.suns.add(K(x, y, z));
    if (kindOf(old) === 'ram' && kindOf(b) !== 'ram' && S.ext.delete(K(x, y, z))) { const f = front(old), hx = x + f[0], hy = y + f[1], hz = z + f[2]; if (BLOCKS[g.world.get(hx, hy, hz)]?.ramHead) g.world.set(hx, hy, hz, 0); }
    // watchers facing this cell see the change
    for (const [dx, dy, dz] of N6) { const wx = x - dx, wy = y - dy, wz = z - dz, id = g.world.get(wx, wy, wz); if (kindOf(id) === 'watcher') { const f = front(id); if (f[0] === dx && f[1] === dy && f[2] === dz) g.schedule(wx, wy, wz, 2, 'glim_pulse'); } }
    if (S.sensors.size && old !== b) noise(g, x + 0.5, y + 0.5, z + 0.5, b === 0 ? FREQ.break : old === 0 ? FREQ.place : FREQ.change);
  },
  save() {
    const out = {};
    for (const [d, S] of STATES) out[d] = { out: [...S.out], timer: [], mode: [...S.mode], prev: [...S.prev], ext: [...S.ext], lock: [...S.lock], funnels: [...S.funnels], sensors: [...S.sensors], suns: [...S.suns], wire: [...S.wire] };
    return out;
  },
  load(o) {
    STATES.clear();
    for (const [d, v] of Object.entries(o || {})) { const S = { wire: new Map(v.wire || []), out: new Map(v.out || []), timer: new Map(), level: new Map(), mode: new Map(v.mode || []), prev: new Map(v.prev || []), ext: new Set(v.ext || []), plates: new Map(), burn: new Map(), lock: new Set(v.lock || []), funnels: new Set(v.funnels || []), sensors: new Set(v.sensors || []), suns: new Set(v.suns || []), dirty: new Set() }; STATES.set(+d, S); }
  },
});
