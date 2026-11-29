
// --- ew chrome semaphore hook (appended by emberwild tools/debshot.mjs --install; see ~/ewshot/chrome-sem.cjs) ---
;(function () {
  try {
    const sem = require(require('path').join(process.env.HOME, 'ewshot', 'chrome-sem.cjs'));
    const real = exports.launch;
    const launch = async function (opts) {
      const h = await sem.acquire({ only: process.env.EW_CHROME_PERMIT != null ? +process.env.EW_CHROME_PERMIT : 1 });
      try { const b = await real(opts); b.once('disconnected', h.release); process.once('exit', h.release); return b; } catch (e) { h.release(); throw e; }
    };
    exports.launch = launch; if (exports.default) exports.default.launch = launch;
  } catch (e) { console.error('[chrome-sem] hook failed:', e.message); }
})();
