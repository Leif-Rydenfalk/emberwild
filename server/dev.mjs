// Dev server for builders (npm run dev): serves the repo with no caching, and reloads every open game page
// within ~100 ms of a save under src/, mods/, style.css or index.html. Runs the source modules directly, so
// there is no build step. The page keeps its place: the last world reopens after the reload (sessionStorage).
//   npm run dev                 http://<host>:8766/            (?debug, ?autoplay&seed=42 work as usual)
//   PORT=8770 HOST=127.0.0.1 npm run dev
// It does not touch the live game (emberwild-serve on 8765) and never writes files.
import http from 'http';
import fs from 'fs';
import path from 'path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const port = +(process.env.PORT || 8766), host = process.env.HOST || '0.0.0.0';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.ogg': 'audio/ogg', '.webm': 'audio/webm', '.wav': 'audio/wav', '.md': 'text/markdown; charset=utf-8', '.map': 'application/json' };
const RELOAD = `<script>(()=>{let t=0;const go=()=>{const es=new EventSource('/__dev/events');es.onmessage=e=>{if(e.data==='reload'){try{window.game?.saveWorld?.()}catch{}setTimeout(()=>location.reload(),60)}};es.onerror=()=>{es.close();setTimeout(go,Math.min(5000,500*++t))}};go()})()</script>`;
const clients = new Set();

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__dev/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 500\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
  }
  // the game posts metrics and errors to /api/*: accept and drop them here
  if (url.pathname.startsWith('/api/')) { req.resume(); res.writeHead(url.pathname === '/api/snapshots' ? 404 : 200, { 'Content-Type': 'application/json' }); res.end('{}'); return; }
  let p = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
    if (!url.pathname.endsWith('/')) { res.writeHead(301, { Location: url.pathname + '/' + url.search }); res.end(); return; }
    p = path.join(p, 'index.html');
  }
  fs.readFile(p, (err, body) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return; }
    const ext = path.extname(p);
    if (ext === '.html') body = Buffer.from(String(body).replace('</body>', RELOAD + '</body>'));
    res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': body.length });
    res.end(body);
  });
});

// one reload per burst of saves (editors write several files at once)
let pending = null;
const changed = (what) => { clearTimeout(pending); pending = setTimeout(() => { console.log(`[dev] ${what} changed, reloading ${clients.size} page(s)`); for (const c of clients) c.write('data: reload\n\n'); }, 80); };
for (const d of ['src', 'mods', 'vendor']) { try { fs.watch(path.join(root, d), { recursive: true }, (_, f) => f && !/\.(map|gz)$/.test(f) && changed(d + '/' + f)); } catch (e) { console.log(`[dev] cannot watch ${d}: ${e.message}`); } }
for (const f of ['style.css', 'index.html']) { try { fs.watch(path.join(root, f), () => changed(f)); } catch {} }
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 20000).unref();
server.listen(port, host, () => console.log(`[dev] Emberwild from ${root} on http://${host}:${port}/ (no cache, live reload)`));
