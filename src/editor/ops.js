// Editor operations (pure: no DOM, no three.js). Every operation reads a world-like object
// ({ get, getRaw?, setMany }) and returns or applies a change list [[x, y, z, id], ...]. The in-game
// editor (src/editor/index.js), the modding API (api.editor) and node tests (test/editor.test.mjs)
// all use these. Ids are raw ids (facing variants kept), so a copied kiln still looks the way it did.
//
//   box(a, b)                    -> { x0, y0, z0, x1, y1, z1 } (inclusive, sorted corners)
//   fill / replace / hollow / walls / outline / clear (world, box, ...) -> change list
//   copy(world, box, origin)     -> clip { w, h, d, ox, oy, oz, data: Int32Array (-1 = keep) }
//   rotate(clip, turns) / mirror(clip, 'x' | 'z') / pasteList(clip, x, y, z, { air })
//   sphere / cylinder / noise / smooth / raise / lower / paint brushes -> change list
//   lineClone(clip, from, to, { count, step })                    -> change list
//   History: bounded undo / redo of applied change lists
import { BLOCKS, BY_NAME } from '../blocks.js';
import { baseOf, facingOf, orientedId, orientable, pillar } from '../orient.js';

export const MAX_OP = 1 << 21;          // blocks one operation may touch (2M); bigger ones are refused
const raw = (w, x, y, z) => (w.getRaw ? w.getRaw(x, y, z) : w.get(x, y, z));

export function box(a, b = a) {
  return { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), z0: Math.min(a[2], b[2]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]), z1: Math.max(a[2], b[2]) };
}
export const volume = (b) => (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) * (b.z1 - b.z0 + 1);
export const sizeOf = (b) => [b.x1 - b.x0 + 1, b.y1 - b.y0 + 1, b.z1 - b.z0 + 1];
function guard(n) { if (n > MAX_OP) throw new Error(`editor: ${n} blocks is more than one operation may change (${MAX_OP})`); }
function each(b, f) { for (let y = b.y0; y <= b.y1; y++) for (let z = b.z0; z <= b.z1; z++) for (let x = b.x0; x <= b.x1; x++) f(x, y, z); }
// a list of ids or one id; matching compares base ids (a kiln facing east is a kiln)
const matcher = (m) => { if (m == null) return () => true; const s = new Set([].concat(m).map(baseOf)); return (id) => s.has(baseOf(id)); };

export function fill(w, b, id) { guard(volume(b)); const out = []; each(b, (x, y, z) => { const o = raw(w, x, y, z); if (o >= 0 && o !== id) out.push([x, y, z, id]); }); return out; }
export function clear(w, b) { return fill(w, b, 0); }
export function replace(w, b, from, to) {
  guard(volume(b)); const m = matcher(from), out = [];
  each(b, (x, y, z) => { const o = raw(w, x, y, z); if (o >= 0 && o !== to && m(o)) out.push([x, y, z, to]); });
  return out;
}
// the shell of the box in `id`, the inside emptied (inner: id for the inside, default air)
export function hollow(w, b, id, inner = 0) {
  guard(volume(b)); const out = [];
  each(b, (x, y, z) => {
    const edge = x === b.x0 || x === b.x1 || y === b.y0 || y === b.y1 || z === b.z0 || z === b.z1;
    const v = edge ? id : inner, o = raw(w, x, y, z);
    if (o >= 0 && o !== v) out.push([x, y, z, v]);
  });
  return out;
}
// the four vertical sides only (floor and roof untouched)
export function walls(w, b, id) {
  guard(volume(b)); const out = [];
  each(b, (x, y, z) => { if (!(x === b.x0 || x === b.x1 || z === b.z0 || z === b.z1)) return; const o = raw(w, x, y, z); if (o >= 0 && o !== id) out.push([x, y, z, id]); });
  return out;
}
// the twelve edges of the box
export function outline(w, b, id) {
  guard(volume(b)); const out = [];
  each(b, (x, y, z) => {
    const ex = x === b.x0 || x === b.x1, ey = y === b.y0 || y === b.y1, ez = z === b.z0 || z === b.z1;
    if ((ex + ey + ez) < 2) return; const o = raw(w, x, y, z); if (o >= 0 && o !== id) out.push([x, y, z, id]);
  });
  return out;
}

// ---------- clipboard ----------
// origin: the point the clip is anchored to (where you stood / the first corner); the paste puts it at the target
export function copy(w, b, origin = [b.x0, b.y0, b.z0]) {
  const [W, H, D] = sizeOf(b); guard(W * H * D);
  const data = new Int32Array(W * H * D);
  let i = 0;
  for (let y = 0; y < H; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) data[i++] = raw(w, b.x0 + x, b.y0 + y, b.z0 + z);
  return { w: W, h: H, d: D, ox: origin[0] - b.x0, oy: origin[1] - b.y0, oz: origin[2] - b.z0, data };
}
export const at = (c, x, y, z) => c.data[x + c.w * (z + c.d * y)];
// facing remaps (orient.js dirs: 0 +z, 1 -z, 2 +x, 3 -x, 4 up, 5 down; stairs: 0 +x, 1 -x, 2 +z, 3 -z)
const ROT_ORIENT = [3, 2, 0, 1, 4, 5], ROT_STAIR = [2, 3, 1, 0];
const MIRX_ORIENT = [0, 1, 3, 2, 4, 5], MIRZ_ORIENT = [1, 0, 2, 3, 4, 5];
const MIRX_STAIR = [1, 0, 2, 3], MIRZ_STAIR = [0, 1, 3, 2];
const STAIR = /^(.*_stairs)_([0-3])$/;
function remapId(id, orientMap, stairMap, swapPillar) {
  if (id <= 0) return id;
  const b = baseOf(id), d = BLOCKS[b];
  if (!d) return id;
  const sm = STAIR.exec(d.name);
  if (sm) { const n = BY_NAME[sm[1] + '_' + stairMap[+sm[2]]]; return n ?? id; }
  if (!orientable(b)) return id;
  const f = facingOf(id);
  if (pillar(b)) return swapPillar && f ? orientedId(b, f === 1 ? 2 : 1) : id;   // 1 along z <-> 2 along x
  return orientedId(b, orientMap[f]);
}
// quarter turns around +y (positive: +z turns to -x, seen from above that is clockwise)
export function rotate(c, turns = 1) {
  turns = ((turns % 4) + 4) % 4;
  let cur = c;
  for (let t = 0; t < turns; t++) {
    const W = cur.d, D = cur.w, H = cur.h, data = new Int32Array(cur.data.length);
    for (let y = 0; y < H; y++) for (let z = 0; z < cur.d; z++) for (let x = 0; x < cur.w; x++) {
      const nx = cur.d - 1 - z, nz = x, v = cur.data[x + cur.w * (z + cur.d * y)];
      data[nx + W * (nz + D * y)] = remapId(v, ROT_ORIENT, ROT_STAIR, true);
    }
    cur = { ...cur, w: W, d: D, h: H, ox: cur.d - 1 - cur.oz, oz: cur.ox, data };
  }
  return turns ? cur : { ...c, data: c.data.slice() };
}
export function mirror(c, axis = 'x') {
  const data = new Int32Array(c.data.length), mx = axis === 'x', my = axis === 'y';
  const om = mx ? MIRX_ORIENT : MIRZ_ORIENT, sm = mx ? MIRX_STAIR : MIRZ_STAIR;
  for (let y = 0; y < c.h; y++) for (let z = 0; z < c.d; z++) for (let x = 0; x < c.w; x++) {
    const nx = mx ? c.w - 1 - x : x, ny = my ? c.h - 1 - y : y, nz = !mx && !my ? c.d - 1 - z : z, v = c.data[x + c.w * (z + c.d * y)];
    data[nx + c.w * (nz + c.d * ny)] = my ? v : remapId(v, om, sm, false);
  }
  return { ...c, data, ox: mx ? c.w - 1 - c.ox : c.ox, oy: my ? c.h - 1 - c.oy : c.oy, oz: !mx && !my ? c.d - 1 - c.oz : c.oz };
}
// the change list a paste makes with the clip's origin at (x, y, z); air: also paste air (default: skip it); -1 is never pasted
export function pasteList(c, x, y, z, { air = false, world = null } = {}) {
  guard(c.data.length);
  const out = [], bx = x - c.ox, by = y - c.oy, bz = z - c.oz;
  let i = 0;
  for (let dy = 0; dy < c.h; dy++) for (let dz = 0; dz < c.d; dz++) for (let dx = 0; dx < c.w; dx++) {
    const v = c.data[i++];
    if (v < 0 || (v === 0 && !air)) continue;
    const X = bx + dx, Y = by + dy, Z = bz + dz;
    if (world) { const o = raw(world, X, Y, Z); if (o < 0 || o === v) continue; }
    out.push([X, Y, Z, v]);
  }
  return out;
}
export const clipBox = (c, x, y, z) => ({ x0: x - c.ox, y0: y - c.oy, z0: z - c.oz, x1: x - c.ox + c.w - 1, y1: y - c.oy + c.h - 1, z1: z - c.oz + c.d - 1 });
// stack the clip from `from` toward `to`: count copies (default: as many whole clips as fit), step: the offset
// between copies (default: the clip size along the main axis of the line)
export function lineClone(c, from, to, { count = 0, step = null, air = false, world = null } = {}) {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
  if (!step) {
    const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
    step = ax >= ay && ax >= az ? [Math.sign(dx || 1) * c.w, 0, 0] : ay >= az ? [0, Math.sign(dy || 1) * c.h, 0] : [0, 0, Math.sign(dz || 1) * c.d];
    if (!count) { const len = Math.max(ax, ay, az), s = Math.abs(step[0] || step[1] || step[2]); count = Math.max(1, Math.floor(len / s) + 1); }
  }
  count = Math.max(1, Math.min(count || 1, 4096));
  const out = [];
  for (let k = 0; k < count; k++) out.push(...pasteList(c, from[0] + step[0] * k, from[1] + step[1] * k, from[2] + step[2] * k, { air, world }));
  return out;
}

// ---------- brushes ----------
function ball(cx, cy, cz, r, f) {
  const R = Math.ceil(r), r2 = (r + 0.5) * (r + 0.5);
  for (let y = -R; y <= R; y++) for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) if (x * x + y * y + z * z <= r2) f(cx + x, cy + y, cz + z, x, y, z);
}
const put = (w, out, x, y, z, id) => { const o = raw(w, x, y, z); if (o >= 0 && o !== id) out.push([x, y, z, id]); };
export function sphere(w, [cx, cy, cz], r, id, { hollow: hol = false } = {}) {
  guard(Math.pow(2 * r + 1, 3)); const out = [], inner = (r - 0.5) * (r - 0.5);
  ball(cx, cy, cz, r, (x, y, z, dx, dy, dz) => { if (hol && dx * dx + dy * dy + dz * dz < inner) return; put(w, out, x, y, z, id); });
  return out;
}
export function cylinder(w, [cx, cy, cz], r, h, id) {
  guard(Math.pow(2 * r + 1, 2) * h); const out = [], R = Math.ceil(r), r2 = (r + 0.5) * (r + 0.5);
  for (let y = 0; y < h; y++) for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) if (x * x + z * z <= r2) put(w, out, cx + x, cy + y, cz + z, id);
  return out;
}
// a lumpy blob: the sphere's radius wobbles with value noise (seeded, so a stroke is repeatable)
export function noise(w, [cx, cy, cz], r, id, seed = 1) {
  const out = [];
  ball(cx, cy, cz, r + 1, (x, y, z, dx, dy, dz) => {
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / Math.max(1, r);
    if (d <= 0.55 + 0.6 * vnoise(x * 0.35, y * 0.35, z * 0.35, seed)) put(w, out, x, y, z, id);
  });
  return out;
}
function h3(x, y, z, s) { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
  const L = (a, b, t) => a + (b - a) * (t * t * (3 - 2 * t));
  const c = (i, j, k) => h3(xi + i, yi + j, zi + k, s);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), fx), L(c(0, 1, 0), c(1, 1, 0), fx), fy), L(L(c(0, 0, 1), c(1, 0, 1), fx), L(c(0, 1, 1), c(1, 1, 1), fx), fy), fz);
}
const solid = (id) => id > 0 && !!BLOCKS[baseOf(id)] && !BLOCKS[baseOf(id)].liquid && BLOCKS[baseOf(id)].shape !== 'cross';
// the highest solid block of the column within [y - span, y + span], or null
export function surfaceY(w, x, z, y, span = 24) {
  for (let k = y + span; k >= y - span; k--) { const id = raw(w, x, k, z); if (solid(id)) return k; }
  return null;
}
function columns(cx, cz, r, f) { const R = Math.ceil(r), r2 = (r + 0.5) * (r + 0.5); for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) if (x * x + z * z <= r2) f(cx + x, cz + z, Math.sqrt(x * x + z * z) / Math.max(1, r)); }
// raise (amount > 0) or lower (amount < 0) the ground under the brush, strongest at the centre
export function raise(w, [cx, cy, cz], r, amount = 1, span = 24) {
  const out = [];
  columns(cx, cz, r, (x, z, d) => {
    const top = surfaceY(w, x, z, cy, span); if (top === null) return;
    const n = Math.round(amount * (1 - d * d)); if (!n) return;
    const surf = raw(w, x, top, z), fillId = n > 0 ? (raw(w, x, top - 1, z) > 0 ? raw(w, x, top - 1, z) : surf) : 0;
    if (n > 0) { for (let k = 1; k <= n; k++) put(w, out, x, top + k, z, k === n ? surf : fillId); put(w, out, x, top, z, fillId); }
    else { for (let k = 0; k < -n; k++) put(w, out, x, top - k, z, 0); put(w, out, x, top + n, z, surf); }
  });
  return out;
}
export const lower = (w, c, r, amount = 1, span) => raise(w, c, r, -Math.abs(amount), span);
// smooth: every column under the brush moves toward the mean height of its neighbours
export function smooth(w, [cx, cy, cz], r, span = 24) {
  const R = Math.ceil(r) + 1, H = new Map(), key = (x, z) => x + ',' + z;
  for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) H.set(key(cx + x, cz + z), surfaceY(w, cx + x, cz + z, cy, span));
  const out = [];
  columns(cx, cz, r, (x, z) => {
    const top = H.get(key(x, z)); if (top === null) return;
    let s = 0, n = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const t = H.get(key(x + dx, z + dz)); if (t !== null && t !== undefined) { s += t; n++; } }
    const want = Math.round(s / n);
    if (want === top) return;
    const surf = raw(w, x, top, z);
    if (want > top) { const under = raw(w, x, top - 1, z) > 0 ? raw(w, x, top - 1, z) : surf; for (let k = top; k < want; k++) put(w, out, x, k, z, under); put(w, out, x, want, z, surf); }
    else { for (let k = top; k > want; k--) put(w, out, x, k, z, 0); put(w, out, x, want, z, surf); }
  });
  return out;
}
// paint: replace the exposed top block of every column under the brush
export function paint(w, [cx, cy, cz], r, id, span = 24) {
  const out = [];
  columns(cx, cz, r, (x, z) => { const top = surfaceY(w, x, z, cy, span); if (top !== null) put(w, out, x, top, z, id); });
  return out;
}

// ---------- history ----------
// Each entry: { label, xs: Int32Array [x, y, z, old, new] * n }. limit: entries kept; maxBlocks: total kept
export class History {
  constructor({ limit = 64, maxBlocks = 4_000_000 } = {}) { this.undoStack = []; this.redoStack = []; this.limit = limit; this.maxBlocks = maxBlocks; this.blocks = 0; }
  // apply a change list to the world and remember it; returns the number of blocks changed
  apply(w, list, label = 'edit') {
    const rec = [];
    for (const [x, y, z, b] of list) { const o = raw(w, x, y, z); if (o < 0 || o === b) continue; rec.push(x, y, z, o, b); }
    if (!rec.length) return 0;
    const xs = Int32Array.from(rec), n = xs.length / 5;
    w.setMany(toList(xs, 4));
    this.push({ label, xs, n });
    this.redoStack = [];
    return n;
  }
  push(e) {
    this.undoStack.push(e); this.blocks += e.n;
    while (this.undoStack.length > this.limit || (this.blocks > this.maxBlocks && this.undoStack.length > 1)) this.blocks -= this.undoStack.shift().n;
  }
  undo(w) {
    const e = this.undoStack.pop(); if (!e) return null;
    this.blocks -= e.n; w.setMany(toList(e.xs, 3)); this.redoStack.push(e); return e;
  }
  redo(w) {
    const e = this.redoStack.pop(); if (!e) return null;
    w.setMany(toList(e.xs, 4)); this.push(e); return e;
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}
function toList(xs, k) { const out = []; for (let i = 0; i < xs.length; i += 5) out.push([xs[i], xs[i + 1], xs[i + 2], xs[i + k]]); return out; }
