// Emberwild multiplayer wire protocol, shared by the browser client (src/net/client.js) and the
// headless server (server-mp/). One WebSocket per player.
//   text frames   JSON objects { t: '<type>', ... } for everything low-rate (join, edits, chat, UI,
//                 inventory, stats, time/weather);
//   binary frames the two high-rate streams, first byte = message id:
//     MOVE (client -> server, 20 Hz): pose + held buttons, 22 bytes;
//     SNAP (server -> client, 10 Hz): delta-compressed entity records (mobs, drops, projectiles, players).
// Positions in SNAP are fixed point (1/64 block), sent as a 16-bit delta against what that client last
// received for the entity when it fits, else absolute 32-bit. Unchanged fields are not sent at all.
// No dependencies; plain DataView, so it runs unchanged in node and in the browser.

export const PROTO = 1;
export const DEFAULT_PORT = 8766;
export const MSG = { MOVE: 1, SNAP: 2, EDITS: 3, ZJSON: 4 };
export const KIND = { mob: 0, drop: 1, proj: 2, player: 3 };
// MOVE flags
export const MF = { ground: 1, sneak: 2, sprint: 4, fly: 8, left: 16, right: 32, water: 64 };
// SNAP entity flags
export const EF = { hurt: 1, dead: 2, ground: 4, baby: 8, sneak: 16, burning: 32, swing: 64, fuse: 128 };
// SNAP record field mask
const M_CREATE = 1, M_ABS = 2, M_DELTA = 4, M_ROT = 8, M_HP = 16, M_FLAGS = 32, M_REMOVE = 64, M_COUNT = 128;
export const POS_Q = 64;          // fixed point: 1/64 block
const TAU = Math.PI * 2;

export const qYaw = (yaw) => ((Math.round((yaw / TAU) * 256) % 256) + 256) % 256;
export const dqYaw = (q) => (q / 256) * TAU;
export const qPitch = (p) => Math.max(-127, Math.min(127, Math.round((p / (Math.PI / 2)) * 127)));
export const dqPitch = (q) => (q / 127) * (Math.PI / 2);

// ---------- MOVE ----------
export const MOVE_BYTES = 22;
export function encodeMove({ seq = 0, x, y, z, yaw = 0, pitch = 0, flags = 0, sel = 0 }) {
  const b = new ArrayBuffer(MOVE_BYTES), v = new DataView(b);
  v.setUint8(0, MSG.MOVE); v.setUint16(1, seq & 0xffff);
  v.setFloat32(3, x); v.setFloat32(7, y); v.setFloat32(11, z);
  v.setUint16(15, Math.round((((yaw % TAU) + TAU) % TAU) / TAU * 65535));
  v.setInt16(17, Math.round(Math.max(-1, Math.min(1, pitch / (Math.PI / 2))) * 32767));
  v.setUint8(19, flags & 0xff); v.setUint8(20, sel & 0xff); v.setUint8(21, PROTO);
  return new Uint8Array(b);
}
export function decodeMove(u8) {
  if (u8.byteLength < MOVE_BYTES) return null;
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (v.getUint8(0) !== MSG.MOVE) return null;
  const m = { seq: v.getUint16(1), x: v.getFloat32(3), y: v.getFloat32(7), z: v.getFloat32(11),
    yaw: v.getUint16(15) / 65535 * TAU, pitch: v.getInt16(17) / 32767 * (Math.PI / 2), flags: v.getUint8(19), sel: v.getUint8(20) };
  if (![m.x, m.y, m.z].every(Number.isFinite)) return null;
  return m;
}

// ---------- SNAP ----------
class Writer {
  constructor(n = 256) { this.b = new Uint8Array(n); this.v = new DataView(this.b.buffer); this.o = 0; }
  room(n) { if (this.o + n <= this.b.length) return; let s = this.b.length * 2; while (s < this.o + n) s *= 2; const nb = new Uint8Array(s); nb.set(this.b); this.b = nb; this.v = new DataView(nb.buffer); }
  u8(x) { this.room(1); this.v.setUint8(this.o, x); this.o += 1; }
  i8(x) { this.room(1); this.v.setInt8(this.o, x); this.o += 1; }
  u16(x) { this.room(2); this.v.setUint16(this.o, x); this.o += 2; }
  i16(x) { this.room(2); this.v.setInt16(this.o, x); this.o += 2; }
  u32(x) { this.room(4); this.v.setUint32(this.o, x >>> 0); this.o += 4; }
  i32(x) { this.room(4); this.v.setInt32(this.o, x | 0); this.o += 4; }
  str(s) { const e = utf8(s).subarray(0, 255); this.u8(e.length); this.room(e.length); this.b.set(e, this.o); this.o += e.length; }
  done() { return this.b.slice(0, this.o); }
}
const TE = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null, TD = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
const utf8 = (s) => TE.encode(String(s));

// quantized state of one entity as the server sees it this snapshot
export function quantize(e) {
  return { x: Math.round(e.x * POS_Q), y: Math.round(e.y * POS_Q), z: Math.round(e.z * POS_Q), yaw: qYaw(e.yaw || 0), pitch: qPitch(e.pitch || 0),
    hp: Math.max(0, Math.min(65535, Math.round((e.hp || 0) * 10))), flags: e.flags & 0xff, n: Math.max(0, Math.min(255, e.n | 0)) };
}

// Builds one SNAP for one client. `base` is that client's Map(id -> last sent quantized state); it is
// updated in place, so the next snapshot only carries what changed since this one.
export class SnapBuilder {
  constructor(tick, base) { this.w = new Writer(); this.w.u8(MSG.SNAP); this.w.u32(tick); this.countAt = this.w.o; this.w.u16(0); this.n = 0; this.base = base; }
  // ent: { id, kind, type, x, y, z, yaw, pitch, hp, flags, n }
  put(ent) {
    const q = quantize(ent), b = this.base.get(ent.id);
    let mask = 0;
    if (!b) mask |= M_CREATE | M_ABS | M_ROT | M_HP | M_FLAGS | (ent.kind === KIND.drop ? M_COUNT : 0);
    else {
      const dx = q.x - b.x, dy = q.y - b.y, dz = q.z - b.z;
      if (dx || dy || dz) mask |= Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < 32768 ? M_DELTA : M_ABS;
      if (q.yaw !== b.yaw || q.pitch !== b.pitch) mask |= M_ROT;
      if (q.hp !== b.hp) mask |= M_HP;
      if (q.flags !== b.flags) mask |= M_FLAGS;
      if (q.n !== b.n) mask |= M_COUNT;
    }
    if (!mask) return false;
    const w = this.w;
    w.u32(ent.id); w.u8(mask);
    if (mask & M_CREATE) { w.u8(ent.kind); w.str(ent.type ?? ''); }
    if (mask & M_ABS) { w.i32(q.x); w.i32(q.y); w.i32(q.z); }
    else if (mask & M_DELTA) { w.i16(q.x - b.x); w.i16(q.y - b.y); w.i16(q.z - b.z); }
    if (mask & M_ROT) { w.u8(q.yaw); w.i8(q.pitch); }
    if (mask & M_HP) w.u16(q.hp);
    if (mask & M_FLAGS) w.u8(q.flags);
    if (mask & M_COUNT) w.u8(q.n);
    this.base.set(ent.id, q); this.n++;
    return true;
  }
  remove(id) { this.w.u32(id); this.w.u8(M_REMOVE); this.base.delete(id); this.n++; }
  // removes every baseline entity not in `seen` (out of range or gone)
  prune(seen) { for (const id of [...this.base.keys()]) if (!seen.has(id)) this.remove(id); }
  finish() { this.w.v.setUint16(this.countAt, this.n); return this.w.done(); }
}

// Client side: applies a SNAP to `state` (Map id -> { kind, type, x, y, z, yaw, pitch, hp, flags, n })
// and returns { tick, created: [ids], updated: [ids], removed: [ids] }.
export function decodeSnap(u8, state = new Map()) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let o = 0;
  if (v.getUint8(o++) !== MSG.SNAP) return null;
  const tick = v.getUint32(o); o += 4;
  const n = v.getUint16(o); o += 2;
  const out = { tick, created: [], updated: [], removed: [] };
  for (let k = 0; k < n; k++) {
    const id = v.getUint32(o); o += 4;
    const mask = v.getUint8(o++);
    if (mask & M_REMOVE) { state.delete(id); out.removed.push(id); continue; }
    let s = state.get(id);
    if (mask & M_CREATE) {
      const kind = v.getUint8(o++), len = v.getUint8(o++);
      const type = TD.decode(new Uint8Array(u8.buffer, u8.byteOffset + o, len)); o += len;
      s = { kind, type, qx: 0, qy: 0, qz: 0, yaw: 0, pitch: 0, hp: 0, flags: 0, n: 0 };
      state.set(id, s); out.created.push(id);
    } else if (!s) throw new Error('snap: update for unknown entity ' + id);
    else out.updated.push(id);
    if (mask & M_ABS) { s.qx = v.getInt32(o); s.qy = v.getInt32(o + 4); s.qz = v.getInt32(o + 8); o += 12; }
    else if (mask & M_DELTA) { s.qx += v.getInt16(o); s.qy += v.getInt16(o + 2); s.qz += v.getInt16(o + 4); o += 6; }
    if (mask & M_ROT) { s.yaw = dqYaw(v.getUint8(o)); s.pitch = dqPitch(v.getInt8(o + 1)); o += 2; }
    if (mask & M_HP) { s.hp = v.getUint16(o) / 10; o += 2; }
    if (mask & M_FLAGS) s.flags = v.getUint8(o++);
    if (mask & M_COUNT) s.n = v.getUint8(o++);
    s.x = s.qx / POS_Q; s.y = s.qy / POS_Q; s.z = s.qz / POS_Q;
  }
  return out;
}

// ---------- EDITS (server -> client): one realm's block edits of one tick, batched ----------
// u8 3, u8 dim, u8 mode, u16 count, then mode 1 (all within +-32767 of the first): i32 x0 y0 z0 and per
// edit i16 dx dy dz u16 id (8 bytes); mode 0: per edit i32 x y z u16 id (14 bytes).
export function encodeEdits(dim, flat) {
  const n = Math.min(65535, (flat.length / 4) | 0);
  let rel = n > 0;
  for (let i = 0; i < n * 4 && rel; i += 4) for (let k = 0; k < 3; k++) if (Math.abs(flat[i + k] - flat[k]) > 32767) rel = false;
  const w = new Writer(5 + (rel ? 12 + n * 8 : n * 14));
  w.u8(MSG.EDITS); w.u8(dim); w.u8(rel ? 1 : 0); w.u16(n);
  if (rel) { w.i32(flat[0]); w.i32(flat[1]); w.i32(flat[2]); for (let i = 0; i < n * 4; i += 4) { w.i16(flat[i] - flat[0]); w.i16(flat[i + 1] - flat[1]); w.i16(flat[i + 2] - flat[2]); w.u16(flat[i + 3]); } }
  else for (let i = 0; i < n * 4; i += 4) { w.i32(flat[i]); w.i32(flat[i + 1]); w.i32(flat[i + 2]); w.u16(flat[i + 3]); }
  return w.done();
}
export function decodeEdits(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (v.getUint8(0) !== MSG.EDITS) return null;
  const dim = v.getUint8(1), rel = v.getUint8(2) === 1, n = v.getUint16(3), list = new Array(n * 4);
  let o = 5;
  if (rel) { const x0 = v.getInt32(o), y0 = v.getInt32(o + 4), z0 = v.getInt32(o + 8); o += 12; for (let i = 0; i < n; i++, o += 8) { list[i * 4] = x0 + v.getInt16(o); list[i * 4 + 1] = y0 + v.getInt16(o + 2); list[i * 4 + 2] = z0 + v.getInt16(o + 4); list[i * 4 + 3] = v.getUint16(o + 6); } }
  else for (let i = 0; i < n; i++, o += 14) { list[i * 4] = v.getInt32(o); list[i * 4 + 1] = v.getInt32(o + 4); list[i * 4 + 2] = v.getInt32(o + 8); list[i * 4 + 3] = v.getUint16(o + 12); }
  return { dim, list };
}
// ZJSON: u8 4 + deflate-raw(JSON) for big messages (welcome, column edit sets). Packing is server side
// (node zlib); the browser unpacks with DecompressionStream.
export async function unpackZJSON(u8) {
  const s = new Blob([u8.subarray(1)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return dec(await new Response(s).text());
}

// ---------- JSON messages ----------
export const enc = (o) => JSON.stringify(o);
export function dec(s) { try { const o = JSON.parse(s); return o && typeof o === 'object' && typeof o.t === 'string' ? o : null; } catch { return null; } }

// ---------- edits ----------
// a section's sparse edits as a flat array [i0, id0, i1, id1, ...] (local index x + z*16 + y*256)
export const secKeyOf = (x, y, z) => (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4);
export const localIndex = (x, y, z) => (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
export function worldPos(sk, i) { const [cx, cy, cz] = sk.split(',').map(Number); return [cx * 16 + (i & 15), cy * 16 + (i >> 8), cz * 16 + ((i >> 4) & 15)]; }

// ---------- terrain checks ----------
// Clients generate terrain themselves (same seed, same GEN_VERSION); after a column streams in they send one hash
// per section, and the server answers only for sections whose content differs from its own (stored terrain from an
// older generator, edits made while the client was away): the full section, which the client applies as edits.
// FNV-1a over the 4096 block ids in local index order; `get(i)` reads one cell.
export function sectionHash(get) {
  let h = 0x811c9dc5;
  for (let i = 0; i < 4096; i++) { const v = get(i); h = Math.imul(h ^ (v & 0xff), 16777619); h = Math.imul(h ^ (v >>> 8), 16777619); }
  return h >>> 0;
}
const b64e = (u8) => { if (typeof Buffer !== 'undefined') return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64'); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64d = (s) => { if (typeof Buffer !== 'undefined') { const b = Buffer.from(s, 'base64'); const c = new Uint8Array(b.length); c.set(b); return c; } const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i); return u; };
// a whole section as 4096 ids, base64 of a Uint16Array (deflated with the rest of the message)
export function packSection(get) { const a = new Uint16Array(4096); for (let i = 0; i < 4096; i++) a[i] = get(i); return b64e(new Uint8Array(a.buffer)); }
export function unpackSection(s) { const u = b64d(s); return new Uint16Array(u.buffer, u.byteOffset, u.byteLength >> 1); }

// ---------- inventory accounting ----------
import { freeContainer } from '../stacking.js';
// Every stack a container holds, bundles opened up: [{ sig, n, id, plain }]. sig is the item id plus
// everything that makes it distinct (enchantments, potion kind, names) except count, wear and essence.
export function flattenStacks(v, out = [], d = 0) {
  if (!v || typeof v !== 'object' || d > 6) return out;
  if (Array.isArray(v)) { for (const s of v) flattenStacks(s, out, d + 1); return out; }
  if (typeof v.id === 'number' && typeof v.n === 'number') {
    const { id, n, dmg, items, ess, m, units, fr, pr, sel, ...extra } = v;   // pr: per-item properties (blessed bread is bread, src/itemprops.js)   // sel: a container's wheel selection (not part of the kind)   // per-item essence (and its run list) is not part of the kind: count n only
    // a container pressed together for free (bundle, book stack, folio, quiver...) is a wrapping, not an item: only
    // what it holds counts, so grouping and emptying are plain rearranging (src/stacking.js freeContainer)
    if (items && freeContainer(id)) { flattenStacks(items, out, d + 1); return out; }
    const ks = Object.keys(extra).sort(), plain = ks.length === 0;
    out.push({ sig: plain ? String(id) : id + JSON.stringify(ks.map(k => [k, extra[k]])), n: Math.max(0, n | 0), id, plain });
    if (items) flattenStacks(items, out, d + 1);
    return out;
  }
  for (const k in v) if (v[k] && typeof v[k] === 'object') flattenStacks(v[k], out, d + 1);
  return out;
}
export function tally(...containers) {
  const m = new Map();
  for (const c of containers) for (const s of flattenStacks(c)) m.set(s.sig, (m.get(s.sig) || 0) + s.n);
  return m;
}
// ingredient slots of a recipe: [Set(ids)] one per grid cell it uses
export function recipeSlots(r) {
  const opt = (x) => new Set((Array.isArray(x) ? x : [x]).map(Number));
  if (r.shapeless) return r.shapeless.map(opt);
  const slots = [];
  for (const row of r.pattern) for (const ch of row) if (ch !== ' ' && r.key[ch] !== undefined) slots.push(opt(r.key[ch]));
  return slots;
}
// Is `after` reachable from `before` by moving stacks around plus the listed crafts (each [outId, n])?
// `before`/`after` are tallies (Map sig -> count). Returns { ok, why }.
export function checkConservation(before, after, crafts = [], recipes = []) {
  const rest = new Map(before);
  const slots = [];
  for (const [id, n] of crafts) {
    const r = recipes.find(r => r.out === id && (r.n ?? 1) === n) || recipes.find(r => r.out === id);
    if (!r) return { ok: false, why: 'no recipe for ' + id };
    rest.set(String(id), (rest.get(String(id)) || 0) + (r.n ?? 1));
    slots.push(...recipeSlots(r));
  }
  // what disappeared must be exactly what the crafts ate
  const gone = new Map();
  for (const [sig, n] of new Map([...rest, ...after])) {
    const d = (rest.get(sig) || 0) - (after.get(sig) || 0);
    if (d < 0) return { ok: false, why: 'items appeared: ' + sig + ' +' + -d };
    if (d > 0) { if (!/^\d+$/.test(sig)) return { ok: false, why: 'items vanished: ' + sig }; gone.set(+sig, d); }
  }
  slots.sort((a, b) => a.size - b.size);
  for (const s of slots) {
    let took = false;
    for (const id of s) { const k = gone.get(id); if (k > 0) { gone.set(id, k - 1); took = true; break; } }
    if (!took) return { ok: false, why: 'ingredients missing' };
  }
  for (const [id, k] of gone) if (k > 0) return { ok: false, why: 'items vanished: ' + id + ' -' + k };
  return { ok: true };
}
