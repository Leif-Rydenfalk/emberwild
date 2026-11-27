// README screenshots on a machine with a GPU (debian): npm i puppeteer-core; CHROME=/path/to/chrome node tools/readme-shots.mjs https://play.ce-net.com:8443/emberwild/ docs/img/new
// README screenshots of the live build: boots ?autoplay headless (swiftshader), finds a castle and a town near spawn,
// shoots fixed poses at noon, sunset and night. node shots.mjs <url> <outDir>
import { createRequire } from 'module'; import fs from 'fs';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');
const [url, outDir] = process.argv.slice(2); fs.mkdirSync(outDir, { recursive: true });
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium', headless: 'new', protocolTimeout: 1800000,
  args: ['--no-sandbox', '--ignore-gpu-blocklist', '--window-size=1280,720'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0, 200)));
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('ew-settings', JSON.stringify({ rd: 6, bob: false, musicOn: false, particles: 'some' })); } catch {} });
await p.goto(url + '?autoplay&seed=7&mode=creative&vibrant=0', { waitUntil: 'load', timeout: 300000 });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const ev = (js) => p.evaluate(`(async function(){ ${js} })()`);
for (let i = 0; i < 150; i++) { if (await ev('return !!(window.game && game.playing && game.world.chunks.size > 20)')) break; await sleep(2000); }
console.log('playing');
const settle = async (ms) => { let q = 0; for (let i = 0; i < 40 && q < 3; i++) { await sleep(2000); q = (await ev('const w = game.world; return (w.inbox.length === 0 && !(w.stats.inflight > 0)) ? 1 : 0')) ? q + 1 : 0; } await sleep(ms); };
const kinds = await ev(`const st = game.gen.st, p = game.player.pos, out = {}; for (const s of st.near(0, p.x - 3000, p.z - 3000, p.x + 3000, p.z + 3000)) { const k = s.kind || s.type; const d = Math.hypot(s.x - p.x, s.z - p.z); if (!out[k] || out[k].d > d) out[k] = { x: Math.round(s.x), z: Math.round(s.z), y: s.y, d: Math.round(d) }; } return out;`);
console.log(Object.keys(kinds).join(' '));
const pick = (re) => Object.entries(kinds).filter(([k]) => re.test(k)).sort((a, b) => a[1].d - b[1].d)[0];
const pose = async (x, z, dist, h, yaw) => ev(`const p = game.player, y = game.world.top ? game.world.top(${x}, ${z}) : 80; game.command('/tp ${x} ' + (y + ${h}) + ' ${z}'); p.flying = true; p.pos.x = ${x} + Math.sin(${yaw}) * ${dist}; p.pos.z = ${z} + Math.cos(${yaw}) * ${dist}; p.yaw = ${yaw}; p.pitch = -0.28; return y;`);
const shot = async (name, t) => { const d = await ev(`game.time = ${t}; if (game.sky.weather) Object.assign(game.sky.weather, { rain: 0, thunder: 0, flash: 0 }); game.ui.close?.(); for (let i = 0; i < 4; i++) game.render(0.016, 1); return game.renderer.domElement.toDataURL('image/jpeg', 0.9);`); fs.writeFileSync(`${outDir}/${name}.jpg`, Buffer.from(d.split(',')[1], 'base64')); console.log('shot', name); };
const views = [['vista', 0.4, -0.18], ['valley', 2.2, -0.25], ['forest', 4.0, -0.12]];
for (const [name, yaw, pitch] of views) {
  try {
    await ev(`const p = game.player; p.flying = true; p.pos.y += 14; p.yaw = ${yaw}; p.pitch = ${pitch}; return 1`); await settle(6000);
    await shot(`${name}-noon`, 6000); await shot(`${name}-sunset`, 12300); if (name === 'vista') await shot(`${name}-night`, 18000);
    await ev(`game.player.pos.y -= 14; return 1`);
  } catch (e) { console.log('fail', name, e.message.slice(0, 120)); }
}
await b.close();
