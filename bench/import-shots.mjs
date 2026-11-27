// Import showcase screenshots (docs/SHOWCASE.md). Serve the game with the world .zip under worlds/, then:
//   host-room demo ew-shots --cpu 300% --mem 3G -- node bench/import-shots.mjs <port> <zip> <out prefix>
// Headless showcase: import a world .zip through the real title-page flow, then photograph it from several angles.
// node shots.mjs <port> <zip name> <out prefix>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const [PORT, ZIP, OUT] = process.argv.slice(2);
const S = process.env.TMPDIR || '/tmp';
const port = 19700 + Math.floor(Math.random() * 200);
const ch = spawn('chromium', ['--headless=new', '--no-sandbox', '--single-process', '--no-zygote', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--in-process-gpu', '--disable-dev-shm-usage', '--enable-features=NetworkServiceInProcess2', '--disable-features=NetworkServiceSandbox', `--remote-debugging-port=${port}`, `--user-data-dir=${S}/cdp-shots-${port}`, '--window-size=960,540', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] }); ch.stderr.on('data', d => { const s = String(d); if (/FATAL|crash|Killed|terminat/i.test(s)) console.log('chromium:', s.slice(0, 300)); }); ch.on('exit', (c, sig) => console.log('chromium exit', c, sig));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ver; for (let i = 0; i < 60 && !ver; i++) { await sleep(250); try { ver = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch {} }
const ws = new WebSocket(ver.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map();
ws.onclose = () => { console.log('ws closed'); process.exit(2); };
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') console.log('exception:', m.params.exceptionDetails.exception?.description?.slice(0, 300)); };
const call = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => { const r = await call('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r?.result?.value; };
const shot = async (f) => { fs.writeFileSync(f, Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64')); console.log('shot', f); };
const until = async (x, ms = 120000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(x)) return true; await sleep(500); } return false; };
await call('Runtime.enable'); await call('Page.enable'); console.log('cdp up');
await call('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });
console.log('glyph', await until("!!document.querySelector('.mci-glyph')", 120000));
await ev("document.querySelector('.mci-glyph').click()"); await sleep(500);
await ev(`(async () => { const b = await (await fetch('worlds/${ZIP}')).blob(); const dt = new DataTransfer(); dt.items.add(new File([b], '${ZIP}'));
  document.querySelector('.mci-zone').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`);
console.log('imported', await until("!!document.querySelector('.mci-go')", 300000));
console.log('summary', await ev("document.querySelector('.mci-dim').textContent + ' | ' + document.querySelector('.mci-list').textContent.slice(0, 300)"));
await shot(OUT + '-summary.png');
await ev("document.querySelector('.mci-go').click()");
console.log('playing', await until("window.game && game.playing && game.player && game.meta && game.meta.imported", 120000)); await ev("try { game.settings.rd = 3; game.applySettings(); } catch (e) {}");
// imported area bounds and its top
const info = await ev(`(() => { const a = game.meta.imported.cols[0]; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); z0 = Math.min(z0, a[i + 1]); x1 = Math.max(x1, a[i]); z1 = Math.max(z1, a[i + 1]); }
  let hs = (game.meta.imported.edges || []).flatMap(e => [...e.h].filter(v => v > -30000)); hs.sort((a, b) => a - b);
  return { x0: x0 * 16, z0: z0 * 16, x1: x1 * 16 + 16, z1: z1 * 16 + 16, h: hs.length ? hs[hs.length >> 1] : 128, n: a.length / 2, pos: game.player.pos.toArray() }; })()`);
console.log('area', JSON.stringify(info));
await ev("game.player.mode = 'creative'; game.player.flying = true; if (game.ui && game.ui.hud) game.ui.hud.style.display = 'none'; game.time = 6000; document.querySelectorAll('.mci-hint,.toast').forEach(e => e.remove());");
const view = async (name, P, T, wait = 25000) => {
  const dx = T[0] - P[0], dy = T[1] - P[1], dz = T[2] - P[2], yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
  await ev(`game.player.pos.set(${P[0]}, ${P[1]}, ${P[2]}); game.player.prev.copy(game.player.pos); game.player.vel && game.player.vel.set(0, 0, 0); game.player.yaw = ${yaw}; game.player.pitch = ${pitch}; game.player.frozen = false; game.time = 6000;`);
  for (let t = 0; t < wait; t += 1000) { await ev(`game.player.pos.set(${P[0]}, ${P[1]}, ${P[2]}); game.player.yaw = ${yaw}; game.player.pitch = ${pitch}; game.player.vel && game.player.vel.set(0,0,0); game.time = 6000;`); await sleep(1000); }
  await shot(`${OUT}-${name}.png`);
};
const cx = (info.x0 + info.x1) / 2, cz = (info.z0 + info.z1) / 2, H = info.h, R = Math.max(info.x1 - info.x0, info.z1 - info.z0);
await view('aerial', [info.x1 + R * 0.25, H + R * 0.45, info.z1 + R * 0.25], [cx, H, cz], 40000);
await view('street', [cx + 6, H + 6, cz + 10], [cx - 20, H + 2, cz - 20]);
await view('border', [info.x1 + 10, H + 30, cz], [info.x1 + 60, H, cz + 15]);
await view('border2', [info.x1 + 70, H + 40, cz - 30], [info.x1 - 10, H, cz]);
console.log('stats', await ev("JSON.stringify(game.world.stats)"));
ch.kill(); process.exit(0);
