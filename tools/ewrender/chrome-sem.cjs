// The one Chrome semaphore on debian: at most EW_CHROME_MAX (2) headless Chromes from Emberwild tooling at once, whatever
// client version started them. Installed (node tools/debshot.mjs --install) as ~/ewshot/chrome-sem.cjs and hooked into
// ~/ewshot/node_modules/puppeteer-core (every cold debshot run requires puppeteer from there, so no client can bypass it);
// the ew-render daemon takes its permit through the same file. A permit is a `flock` on ~/.cache/ew-chrome-sem/slot.N
// held by a child process whose stdin is our pipe: when the holder exits or crashes the pipe closes and the lock is free.
const { spawn } = require('child_process'); const fs = require('fs'); const path = require('path');
const DIR = path.join(process.env.HOME, '.cache', 'ew-chrome-sem'), MAX = +(process.env.EW_CHROME_MAX || 2);
function tryLock(i, label) {
  return new Promise((res) => {
    const f = path.join(DIR, 'slot.' + i);
    const c = spawn('flock', ['-n', '-E', '75', f, 'sh', '-c', 'echo ok; exec cat >/dev/null'], { stdio: ['pipe', 'pipe', 'ignore'] });
    let got = false;
    c.stdout.once('data', () => { got = true; try { fs.writeFileSync(f + '.info', JSON.stringify({ pid: process.pid, label, t: new Date().toISOString() }) + '\n'); } catch {} c.unref(); c.stdout.destroy(); c.stdin.unref?.(); res({ slot: i, release: () => { try { c.stdin.end(); c.kill(); } catch {} } }); });
    c.on('exit', () => { if (!got) res(null); });
  });
}
// acquire({ label, wait: true }) -> { slot, release() }, or null when wait is false and no permit is free
// only: one permit number. Permit 0 is the ew-render daemon's, the cold path (the hook) takes permit 1 (EW_CHROME_PERMIT
// overrides), so cold runs queue behind each other and can never lock the warm service out of its Chrome
async function acquire({ label = process.argv.slice(1).join(' ').slice(0, 200), wait = true, log = true, only = null } = {}) {
  fs.mkdirSync(DIR, { recursive: true });
  const t0 = Date.now(); let said = 0;
  for (;;) {
    for (let i = 0; i < MAX; i++) { if (only != null && i !== only) continue; const h = await tryLock(i, label); if (h) { if (said) console.log(`[chrome-sem] got permit ${i} after ${Math.round((Date.now() - t0) / 1000)} s`); return h; } }
    if (!wait) return null;
    if (log && Date.now() - said > 30000) { said = Date.now(); console.log(`[chrome-sem] Chrome permit ${only ?? 'any'} of ${MAX} on debian in use; waiting (${Math.round((Date.now() - t0) / 1000)} s)`); }
    await new Promise((r) => setTimeout(r, 1000 + Math.random() * 1000));
  }
}
module.exports = { acquire, MAX, DIR };
