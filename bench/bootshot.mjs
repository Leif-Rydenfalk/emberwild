// Headless boot check: opens a page in Chromium, waits, prints console errors and exceptions, saves a screenshot.
// Used before every publish: node bench/bootshot.mjs <url> <out.png> [waitMs=60000] [w=1100] [h=560]
// Run it capped: ~/dev/ce-fleet/bin/host-room demo ew-boot --cpu 300% --mem 3G -- node bench/bootshot.mjs ...
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [url, out, waitMs = 60000, w = 1100, h = 560] = process.argv.slice(2);
if (!url || !out) { console.error('usage: node bench/bootshot.mjs <url> <out.png> [waitMs] [w] [h]'); process.exit(2); }
const port = 19000 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-boot-'));
const ch = spawn('chromium', ['--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (code) => { try { ch.kill(); } catch {} fs.rmSync(profile, { recursive: true, force: true }); process.exit(code); };

let list;
for (let i = 0; i < 300 && !list; i++) { await sleep(200); try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch {} }
const tgt = list?.find((t) => t.type === 'page');
if (!tgt) { console.log('exception: chromium did not start'); done(1); }
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('console:', m.params.args.map((a) => a.value ?? a.description).join(' '));
  else if (m.method === 'Runtime.exceptionThrown') console.log('exception:', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
};
// every call gives up after 30 s (a dying renderer never answers)
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); setTimeout(() => { if (pend.delete(i)) r(null); }, 30000); try { ws.send(JSON.stringify({ id: i, method, params })); } catch { r(null); } });
ws.onclose = () => { for (const r of pend.values()) r(null); pend.clear(); };
await call('Runtime.enable'); await call('Page.enable');
await call('Page.navigate', { url });
await sleep(+waitMs);
const shot = await call('Page.captureScreenshot', { format: 'png' });
if (shot?.data) fs.writeFileSync(out, Buffer.from(shot.data, 'base64')); else console.log('exception: no screenshot');
done(0);
