// Machine-wide queue for heavy test jobs (npm test, test:changed, test:slow, smoke): one at a time on the box.
// The lock is a directory (~/.cache/emberwild/test.lock, created atomically with mkdir) holding owner.json.
// A lock whose process is gone, or that is older than its owner's declared limit, is taken over.
//   import { acquire } from './lock.mjs'; await acquire('smoke', { maxMin: 10 });   // released on exit
// EW_NO_LOCK=1 skips the queue (a machine of your own); EW_LOCK_WAIT_MIN sets how long to wait (default 30).
import fs from 'fs';
import os from 'os';
import path from 'path';

const DIR = path.join(os.homedir(), '.cache/emberwild');
export const LOCK = path.join(DIR, 'test.lock');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const owner = () => { try { return JSON.parse(fs.readFileSync(path.join(LOCK, 'owner.json'), 'utf8')); } catch { return null; } };

function stale(o) {
  if (!o) {   // half-created (mkdir done, owner.json not yet written): give it a few seconds
    try { return Date.now() - fs.statSync(LOCK).mtimeMs > 10000; } catch { return false; }
  }
  if (o.host === os.hostname() && !alive(o.pid)) return 'its process is gone';
  if (Date.now() - o.t > (o.maxMin || 30) * 60e3) return `older than ${o.maxMin || 30} min`;
  return false;
}

export async function acquire(what, { maxMin = 30, quiet = false } = {}) {
  if (process.env.EW_NO_LOCK === '1') return () => {};
  fs.mkdirSync(DIR, { recursive: true });
  const waitMax = +(process.env.EW_LOCK_WAIT_MIN || 30) * 60e3, t0 = Date.now();
  let lastSay = 0;
  for (;;) {
    try {
      fs.mkdirSync(LOCK);
      fs.writeFileSync(path.join(LOCK, 'owner.json'), JSON.stringify({ pid: process.pid, host: os.hostname(), what, cwd: process.cwd(), t: Date.now(), maxMin }));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const o = owner(), why = stale(o);
      if (why) {
        // move the stale lock aside atomically; if it changed hands meanwhile, put it back
        const aside = `${LOCK}.stale-${process.pid}-${Date.now()}`;
        try { fs.renameSync(LOCK, aside); } catch { continue; }
        const moved = (() => { try { return JSON.parse(fs.readFileSync(path.join(aside, 'owner.json'), 'utf8')); } catch { return null; } })();
        if (o && moved && (moved.pid !== o.pid || moved.t !== o.t)) { try { fs.renameSync(aside, LOCK); } catch {} continue; }
        fs.rmSync(aside, { recursive: true, force: true });
        if (!quiet) console.log(`[queue] took over a stale test lock (${why})`);
        continue;
      }
      const waited = Date.now() - t0;
      if (waited > waitMax) { console.log(`[queue] gave up after ${Math.round(waited / 60e3)} min waiting for ${o?.what} (pid ${o?.pid}); EW_LOCK_WAIT_MIN raises the limit`); process.exit(2); }
      if (!quiet && Date.now() - lastSay >= 15000) {
        lastSay = Date.now();
        console.log(`[queue] waiting: ${o?.what || 'a test job'} (pid ${o?.pid}) has run ${Math.round((Date.now() - (o?.t || Date.now())) / 1000)} s; one heavy test job runs at a time on this box`);
      }
      await sleep(1000 + Math.random() * 1000);
    }
  }
  if (!quiet && Date.now() - t0 > 1500) console.log(`[queue] got the test lock after ${Math.round((Date.now() - t0) / 1000)} s`);
  let held = true;
  const release = () => { if (!held) return; held = false; try { if (owner()?.pid === process.pid) fs.rmSync(LOCK, { recursive: true, force: true }); } catch {} };
  process.on('exit', release);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => { release(); process.exit(130); });
  return release;
}
