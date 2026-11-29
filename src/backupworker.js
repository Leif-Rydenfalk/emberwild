// The server backup off the main thread (world.js serverBackup): this worker keeps its own copy of the stored
// full sections (sent once, then only new ones), and on each backup turns meta + edits + full sections into JSON
// and posts it to /api/worldsave itself. Stringifying a multi-MB save on the main thread every 2 minutes and on
// every chest close was a GC and frame-time spike (Leif's M1, v0.48+).
import { encodeBackup } from './backupcodec.js';
const pinned = new Map(), mods = new Map();   // mods: every edited section ('dim|cx,cy,cz' -> Map(index -> id)), kept across backups
let busy = false, next = null;
async function send(m) {
  busy = true;
  try {
    if (m.full !== false) mods.clear();   // world.js sends every section on the first backup (full), then only the changed ones
    for (const [k, is, bs] of m.mods) { if (!is) { mods.delete(k); continue; } const mm = new Map(); for (let j = 0; j < is.length; j++) mm.set(is[j], bs[j]); mods.set(k, mm); }
    const body = JSON.stringify(encodeBackup(m.meta, mods, pinned));
    const r = await fetch(m.url, { method: 'POST', body });
    postMessage({ t: 'sent', status: r.status, bytes: body.length });
  } catch (e) { postMessage({ t: 'sent', status: 0, error: String(e?.message || e) }); }
  busy = false;
  if (next) { const n = next; next = null; send(n); }
}
onmessage = (e) => {
  const m = e.data;
  if (m.t === 'reset') { pinned.clear(); for (const [k, msg] of m.pinned) pinned.set(k, msg); }
  else if (m.t === 'pins') { for (const [k, msg] of m.list) pinned.set(k, msg); }
  else if (m.t === 'backup') { if (busy) next = next && m.full === false ? Object.assign(m, { mods: next.mods.concat(m.mods), full: next.full }) : m; else send(m); }   // one in flight; the newest waits (a waiting one's changed sections carry over)
};
