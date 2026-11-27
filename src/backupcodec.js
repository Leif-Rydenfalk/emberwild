// Server backup encoding (server/src/main.rs /api/worldsave): JSON with typed arrays as base64.
// Used by src/backupworker.js (encoding off the main thread) and src/world.js (decode, tests).
const b64 = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s, T) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); };
export function encodeBackup(meta, modified, pinned) {
  const mod = [], pin = [];
  for (const [k, m] of modified || []) if (m instanceof Map) mod.push([k, b64(Uint16Array.from(m.keys())), b64(Uint16Array.from(m.values()))]);
  for (const [k, msg] of pinned || []) pin.push([k, typeof msg === 'number' ? msg : { b: msg.b, n: msg.n, pal: msg.pal ? b64(msg.pal) : null, d: b64(msg.d), d16: msg.d instanceof Uint16Array }]);
  return { v: 1, at: Date.now(), world: meta.name, meta, modified: mod, pinned: pin, counts: { edits: mod.length, pinned: pin.length, containers: Object.keys(meta.be || {}).length } };
}
export function decodeBackup(o) {
  const modified = new Map(), pinned = new Map();
  for (const [k, i, b] of o.modified || []) { const is = unb64(i, Uint16Array), bs = unb64(b, Uint16Array), m = new Map(); for (let j = 0; j < is.length; j++) m.set(is[j], bs[j]); modified.set(k, m); }
  for (const [k, s] of o.pinned || []) pinned.set(k, typeof s === 'number' ? s : { b: s.b, n: s.n, pal: s.pal ? unb64(s.pal, Uint16Array) : null, d: unb64(s.d, s.d16 ? Uint16Array : Uint8Array) });
  return { meta: o.meta, modified, pinned, counts: o.counts };
}
