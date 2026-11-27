// Versioned copies of a whole world folder: <backups>/<UTC stamp>-<tag>/. Kept: everything from the last 7 days,
// the first copy of every UTC day for ever, and every 'start' copy (taken before a server - maybe with new code -
// opens the world) for ever. Nothing else is ever deleted.
import fs from 'node:fs';
import path from 'node:path';

const DAY = 86_400_000;
export function backupWorld(dir, root, tag = 'hourly', now = Date.now()) {
  if (!fs.existsSync(dir)) return null;
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  const dest = path.join(root, `${stamp}-${tag}`);
  fs.mkdirSync(root, { recursive: true });
  fs.cpSync(dir, dest, { recursive: true, filter: (p) => !/\.tmp\d+$/.test(p) });
  thin(root, now);
  return dest;
}
export function thin(root, now = Date.now()) {
  const all = fs.readdirSync(root).map(n => { const m = /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d+Z)-(\w+)$/.exec(n); if (!m) return null; const t = Date.parse(m[1].replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z/, 'T$1:$2:$3.$4Z')); return { n, t, tag: m[2] }; }).filter(Boolean).sort((a, b) => a.t - b.t);
  const firstOfDay = new Set();
  for (const b of all) { const d = Math.floor(b.t / DAY); if (!firstOfDay.has(d)) { firstOfDay.add(d); b.daily = true; } }
  let removed = 0;
  for (const b of all) if (b.tag !== 'start' && !b.daily && now - b.t > 7 * DAY) { fs.rmSync(path.join(root, b.n), { recursive: true, force: true }); removed++; }
  return removed;
}
