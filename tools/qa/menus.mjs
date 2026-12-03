// QA menu-flow test: boot screen -> title -> Start (continue) -> loading line -> play -> pause -> options -> inventory -> play.
//   node menus.mjs <version> <outDir>       (the PARENT runs it: it talks to the shared debian render service)
// What the render service cannot do: ?autoplay is ALWAYS appended to the URL (tools/ewrender/daemon.mjs:192), and with
// autoplay main.js:262 calls startWorld() straight away, so the title screen is never shown on its own. So the flow is
// driven in the page after that boot: game.quitToTitle() (main.js:589) shows the real title, then a real click on the
// real Start button (ui.js:2170) runs the real "continue" path (startWorld on the saved world). The first autoplay start
// is the "new world" path (main.js:262 isNew:true); its timings come from the boot marks and a MutationObserver on #boot.
// 6 shots (service cap): 0 boot "Loading engine..." (bootShots), 1 title, 2 loading line after Start, 3 pause,
// 4 options, 5 inventory. Per step: ms (performance.now deltas), visible text, errors (window error / unhandledrejection /
// console.error+warn inside the page; the service also prints its own console errors in its log).
import fs from 'fs'; import path from 'path';
const ROOT = '.';
const [V, out] = process.argv.slice(2);
if (!V || !out) { console.error('usage: menus.mjs <version> <outDir>'); process.exit(2); }

// installed at boot time (bootShots js runs right after DOMContentLoaded, before `game` exists: touches only the DOM)
const install = `
if (!window.__mn) {
  const M = window.__mn = { errs: [], boot: [], ei: 0 }, now = () => performance.now();
  const err = (k, t) => { if (M.errs.length < 40) M.errs.push(k + ': ' + String(t).slice(0, 160)); };
  addEventListener('error', (e) => err('error', e.message)); addEventListener('unhandledrejection', (e) => err('reject', e.reason?.message || e.reason));
  for (const k of ['error', 'warn']) { const o = console[k]; console[k] = (...a) => { err('console.' + k, a.map(String).join(' ')); return o.apply(console, a); }; }
  const el = document.getElementById('boot');
  const rec = () => { const m = el.querySelector('.b-msg')?.textContent || '', d = el.classList.contains('done') ? 1 : 0, L = M.boot[M.boot.length - 1];
    if (!L || L[1] !== m || L[2] !== d) M.boot.push([Math.round(now()), m, d]); };
  if (el) { rec(); new MutationObserver(rec).observe(el, { subtree: true, childList: true, characterData: true, attributes: true }); }
  M.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  M.waitFor = async (fn, ms) => { const t = now(); while (now() - t < ms) { let v; try { v = fn(); } catch (e) { v = false; } if (v) return Math.round(now() - t); await M.sleep(20); } return -1; };
  M.vis = () => { const g = window.game, o = [], b = document.getElementById('boot');
    if (b && getComputedStyle(b).display !== 'none') o.push('[boot] ' + b.innerText.replace(/\\s+/g, ' ').trim());
    const s = g?.ui?.screen?.el; if (s) o.push('[screen] ' + s.innerText.replace(/\\s+/g, ' ').trim());
    return o.join(' | ').slice(0, 330); };
  M.newErrs = () => { const r = M.errs.slice(M.ei); M.ei = M.errs.length; return r.slice(0, 6); };
  M.playable = () => { const g = window.game; return !!(g && g.playing && g.player && !g.player.frozen); };
  M.bootDone = () => document.getElementById('boot')?.classList.contains('done');
  M.btn = (t) => [...document.querySelectorAll('.screen-wrap button')].find((b) => b.textContent.trim().startsWith(t));
  M.btns = () => [...document.querySelectorAll('.screen-wrap button')].map((b) => b.textContent.trim().slice(0, 28)).slice(0, 14);
  M.tl = () => { const r = [], seen = new Set(); for (const e of M.boot) { const k = e[1].replace(/\\d+%/, 'N%') + e[2]; if (seen.has(k) && e[1].startsWith('Loading world')) { r[r.length - 1] = e; continue; } seen.add(k); r.push(e); } return r.slice(0, 14); };
}
return JSON.stringify({ installedAtMs: Math.round(performance.now()), initial: window.__mn.boot, ver: document.getElementById('ver')?.textContent || null });`;

const P = `const g = window.game, M = window.__mn, now = () => performance.now(); const R = (o) => JSON.stringify({ ...o, errs: M.newErrs() }).slice(0, 3900);\n`;
const shots = [
  // 1 title: the game is already playing (the service waits for it); record boot, then go to the title through the game's own function
  { name: 'menus-1-title', js: `${P}
    const boot = { ewBoot: window.__ewBoot, ttfr: g.world?.stats?.ttfr, playedOnce: g._playedOnce };
    const bootTl = M.tl(), playingText = M.vis(), hudShown = g.ui.hud.style.display !== 'none';
    const t0 = now(); g.quitToTitle();
    const ms = await M.waitFor(() => g.ui.screen?.titleScreen && document.querySelector('.title-screen .title-btns button'), 30000);
    await M.sleep(250);
    return R({ step: 'title', playingBefore: { text: playingText, hudShown }, boot, bootTl, titleMs: ms, text: M.vis(), buttons: M.btns(), hudShownAfter: g.ui.hud.style.display !== 'none', playing: g.playing, bootEl: document.getElementById('boot')?.className, fps: Math.round(g.perf?.fps || 0) });`,
    settle: false, wait: 0, after: 150 },
  // 2 Start pressed (a real click on the real button): the loading line right after the click
  { name: 'menus-2-loading-after-start', js: `${P}
    const b = M.btn('Start'); if (!b) return R({ step: 'start', err: 'no Start button', buttons: M.btns() });
    const before = M.boot.length; M.tClick = now(); b.click();
    await M.sleep(60); const t60 = M.vis(); await M.sleep(140);
    return R({ step: 'start', afterMs: Math.round(now() - M.tClick), text60ms: t60, text200ms: M.vis(), titleStillUp: !!document.querySelector('.title-screen'), playing: g.playing, frozen: g.player?.frozen, bootNew: M.boot.slice(before).slice(0, 10) });`,
    settle: false, wait: 0, after: 0 },
  // 3 playable again (time from the click), then the pause menu via the game's own ui.pause()
  { name: 'menus-3-pause', js: `${P}
    const ms = await M.waitFor(() => M.playable() && M.bootDone() && !document.querySelector('.title-screen'), 60000);
    const total = Math.round(now() - M.tClick), marks = window.__ewBoot;
    await M.sleep(300); const playText = M.vis();
    const t0 = now(); g.ui.pause(); const mk = Math.round(now() - t0); await M.sleep(150);
    return R({ step: 'pause', startToPlayableMs: ms < 0 ? 'TIMEOUT 60s' : total, startMark: marks.start && marks.playable ? [marks.start, marks.playable] : null, playedOnce: g._playedOnce,
      bootTl: M.tl(), playText, pauseOpenMs: mk, uiOpen: g.ui.open, isPause: !!g.ui.screen?.pause, text: M.vis(), buttons: M.btns() });`,
    settle: false, wait: 0, after: 150 },
  // 4 Options from the pause menu (real click on Options)
  { name: 'menus-4-options', js: `${P}
    const b = M.btn('Options'); if (!b) return R({ step: 'options', err: 'no Options button', text: M.vis(), buttons: M.btns() });
    const t0 = now(); b.click(); const ms = await M.waitFor(() => document.querySelector('.screen-wrap .menu.wide'), 5000); await M.sleep(150);
    const sc = document.querySelector('.screen-wrap .menu.wide');
    return R({ step: 'options', openMs: ms, text: M.vis().slice(0, 240), sliders: sc?.querySelectorAll('input[type=range]').length, buttons: M.btns(), uiOpen: g.ui.open });`,
    settle: false, wait: 0, after: 150 },
  // 5 back (Done -> pause, Return -> play), then the inventory with a real KeyE keydown (main.js:634-638); shot shows it open
  { name: 'menus-5-inventory', js: `${P}
    const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    const o = { step: 'inventory' };
    let t0 = now(); M.btn('Done')?.click(); o.doneToPauseMs = await M.waitFor(() => g.ui.screen?.pause, 3000); o.afterDone = M.vis().slice(0, 100);
    t0 = now(); M.btn('Return')?.click(); o.returnToPlayMs = await M.waitFor(() => !g.ui.open, 3000); o.playingAfterReturn = g.playing && !g.player.frozen && !g.ui.open; o.hudShown = g.ui.hud.style.display !== 'none';
    // Escape from pause also resumes: pause, Escape, closed?
    g.ui.pause(); key('Escape'); o.escClosesPause = await M.waitFor(() => !g.ui.open, 2000);
    t0 = now(); key('KeyE'); o.invOpenMs = await M.waitFor(() => g.ui.open, 3000); await M.sleep(150); o.invText = M.vis().slice(0, 240); o.invDark = !!g.ui.screen?.dark;
    key('KeyE'); o.keyECloses = await M.waitFor(() => !g.ui.open, 1500);
    if (g.ui.open) { key('Escape'); o.escClosesInv = await M.waitFor(() => !g.ui.open, 1500); }
    o.backInPlay = g.playing && !g.ui.open && !g.player.frozen;
    key('KeyE'); await M.waitFor(() => g.ui.open, 3000); await M.sleep(150);   // reopened for the screenshot
    o.shotShowsInventory = g.ui.open; o.mode = g.player.mode;
    return R(o);`,
    settle: false, wait: 0, after: 150 },
];
const spec = { seed: 7, mode: 'survival', w: 1440, h: 778, fresh: true, timeout: 420000, format: 'jpeg', query: '&qa=1', settings: { rd: 12, fpsCap: 0, scale: 1, clouds: true, bloom: 0.5, adaptive: true },
  // shot 0: the "Loading engine..." page itself, 0 ms after DOMContentLoaded (daemon.mjs:195-199: [ms, js, name]); counts as a shot
  bootShots: [[0, install, 'menus-0-loading-engine']],
  shots };
fs.mkdirSync(out, { recursive: true });
const sp = path.join(out, 'spec.json'); fs.writeFileSync(sp, JSON.stringify(spec));
const { warm } = await import(path.join(ROOT, 'tools/ewrender/client.mjs'));
process.env.DEBSHOT_CALLER ||= 'qa-playtest';
process.exit(await warm(sp, out, `https://play.ce-net.com/_iter/${V}/`));
