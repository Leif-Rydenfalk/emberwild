// The backup list (R015): the world's server backups (world.js serverBackup / backups), from Options and the title.
// Restoring puts blocks and containers back as /restore world does (main.js restoreWorld); the player and the
// inventory stay. A way back first: the world as it stands is backed up before anything is replaced.
const KB = 1024;
export function ago(t, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - t) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
export function backupRows(list, now = Date.now()) {
  return (Array.isArray(list) ? list : []).filter(b => b && b.t > 0).sort((a, b) => b.t - a.t)
    .map(b => ({ t: b.t, label: new Date(b.t).toLocaleString(), note: `${ago(b.t, now)} · ${b.bytes >= KB * KB ? (b.bytes / KB / KB).toFixed(1) + ' MB' : Math.max(1, Math.round((b.bytes || 0) / KB)) + ' KB'}` }));
}
const wait = (ms) => new Promise(r => setTimeout(r, ms));
// back up the world as it is, then restore the backup of time t
export async function restoreAt(g, t, pause = 2500) {
  await g.saveWorld(); g.world.serverBackup(g.meta, true);
  await wait(pause);   // the worker encodes and posts it
  return g.restoreWorld(t);
}
// from the title: wait until `name` is loaded and the player stands, then restore (false: it never got there)
export async function restoreWhenReady(g, name, t, { step = 500, tries = 360, pause } = {}) {
  for (let i = 0; i < tries; i++) {
    if (g.playing && g.meta?.name === name && g.player && !g.player.frozen) return restoreAt(g, t, pause);
    await wait(step);
  }
  return false;
}
