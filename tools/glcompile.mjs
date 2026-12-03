// Real GLSL compile + link of chosen shaders in a WebGL2 context (headless Chromium, SwiftShader: ANGLE's own compiler,
// what Chrome runs on every GPU). tools/glcheck.mjs parses; this compiles: type errors (uint / int mixing, wrong
// overloads, unpackHalf2x16, usampler lookups) only show here. The sources get a three.js-like WebGL2 prefix.
//   node tools/glcompile.mjs          the far forest shaders (src/lod/farforest.js: the chunk shaders patched for the
//                                     tree library), opaque and LV variants; the grass field's ring, plant and leaf shaders
// Exit 0 when every program links. Kills only the Chromium it started.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { spawn } from 'child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// world.js shader literals, filled as tools/glcheck.mjs fills them
const sky = await import(path.join(ROOT, 'src/sky.js')), probe = await import(path.join(ROOT, 'src/render/vibrant/probeglsl.js'));
const flick = await import(path.join(ROOT, 'src/flicker.js')), wave = await import(path.join(ROOT, 'src/lod/watershade.js'));
const ctx = { FLICKER_GLSL: flick.FLICKER_GLSL, WAVE_GLSL: wave.WAVE_GLSL, TONE_GLSL: sky.TONE_GLSL, CLOUD_FIELD: sky.CLOUD_FIELD, EVIL_GLSL: sky.EVIL_GLSL, PROBE_GLSL: probe.PROBE_GLSL, W: { SEA: 64 }, HM: 96, FAR_R: 4200 };
const literals = (src) => { const out = {}, re = /const ([A-Z_0-9]+) = (?:\(\) => )?`([\s\S]*?)`;/g; let m; while ((m = re.exec(src))) out[m[1]] = m[2]; return out; };
const fill = (tpl) => tpl.replace(/\\\$\{/g, '${').replace(/\$\{([^}]+)\}/g, (_, e) => { try { return String(new Function(...Object.keys(ctx), 'return (' + e + ')')(...Object.values(ctx))); } catch { return '/*UNFILLED ' + e + '*/'; } });
const Wd = literals(fs.readFileSync(path.join(ROOT, 'src/world.js'), 'utf8'));
const ff = await import(path.join(ROOT, 'src/lod/farforest.js'));
const tv = ff.treeVertex(fill(Wd.VERT)), tf = ff.treeFragment(fill(Wd.FRAG));
if (!tv || !tf) { console.log('FAIL: farforest could not patch the chunk shaders'); process.exit(1); }
const PRE = 'precision highp float; precision highp int; precision highp sampler2DArray; precision highp usampler2DArray; precision highp sampler3D; precision highp isampler2D; precision highp usampler2D;\n';
const VP = '#version 300 es\n#define attribute in\n#define varying out\n#define texture2D texture\n' + PRE + 'uniform mat4 projectionMatrix, modelViewMatrix, viewMatrix, modelMatrix; uniform mat3 normalMatrix; uniform vec3 cameraPosition;\nin vec3 position; in vec3 normal; in vec2 uv;\n';
const FP = '#version 300 es\n#define varying in\n#define texture2D texture\nlayout(location = 0) out highp vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\n' + PRE + 'uniform mat4 viewMatrix; uniform vec3 cameraPosition;\n';
const defs = (d) => Object.entries(d).map(([k, v]) => `#define ${k} ${v}`).join('\n') + '\n';
const progs = [];
for (const d of [{ EW_SOLID: '', FAR_UNDER_SURF: '' }, { LV: '', EW_SOLID: '', FAR_UNDER_SURF: '' }]) progs.push({ name: 'farforest ' + JSON.stringify(d), vs: VP + defs(d) + tv, fs: FP + defs(d) + tf });

// the grass field's ring and plant shaders (src/grassfield.js; round 17: the view-window instance mapping)
{ const G = literals(fs.readFileSync(path.join(ROOT, 'src/grassfield.js'), 'utf8'));
  for (const [v, f] of [['VERT', 'FRAG'], ['PLANT_V', 'PLANT_F'], ['LEAF_V', 'LEAF_F']]) if (G[v] && G[f]) progs.push({ name: 'grassfield ' + v, vs: VP + fill(G[v]), fs: FP + fill(G[f]) }); else { console.log('FAIL: grassfield ' + v + ' not found'); process.exit(1); } }
progs.push({ name: 'selftest (must fail)', vs: VP + 'void main() { uint a = 1.0; gl_Position = vec4(float(a)); }', fs: FP + 'void main() { gl_FragColor = vec4(1.0); }' });
const PAGE = `<!doctype html><canvas id=c></canvas><script>
window.run = (progs) => { const gl = document.getElementById('c').getContext('webgl2'); if (!gl) return [{ name: 'webgl2', ok: false, log: 'no WebGL2' }];
  return progs.map(p => { const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return [o, gl.getShaderParameter(o, gl.COMPILE_STATUS), gl.getShaderInfoLog(o)]; };
    const v = sh(gl.VERTEX_SHADER, p.vs), f = sh(gl.FRAGMENT_SHADER, p.fs); const pr = gl.createProgram(); gl.attachShader(pr, v[0]); gl.attachShader(pr, f[0]); gl.linkProgram(pr);
    const ok = v[1] && f[1] && gl.getProgramParameter(pr, gl.LINK_STATUS); return { name: p.name, ok, log: ok ? '' : ('VS: ' + v[2] + ' FS: ' + f[2] + ' LINK: ' + gl.getProgramInfoLog(pr)).slice(0, 3000) }; }); };
</script>`;
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); }).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const dport = 9800 + Math.floor(Math.random() * 150), prof = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'glcompile-'));
const chrome = spawn('/usr/bin/chromium', ['--headless=new', '--no-sandbox', `--remote-debugging-port=${dport}`, `--user-data-dir=${prof}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
let url = null;
for (let i = 0; i < 60 && !url; i++) { await sleep(500); try { url = (await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json()).find((t) => t.type === 'page' && t.url.startsWith('http'))?.webSocketDebuggerUrl; } catch { /* starting */ } }
let fail = 1;
try {
  if (!url) throw new Error('chromium did not start');
  const ws = new WebSocket(url); await new Promise((r) => ws.addEventListener('open', r));
  let n = 0; const call = (expression) => new Promise((res) => { const i = ++n; const h = (e) => { const m = JSON.parse(e.data); if (m.id === i) { ws.removeEventListener('message', h); res(m); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); });
  for (let i = 0; i < 100 && (await call('typeof run')).result?.result?.value !== 'function'; i++) await sleep(200);   // the page's script is in
  const r = await call(`run(${JSON.stringify(progs)})`);
  const out = r.result?.result?.value || [];
  fail = out.length ? 0 : 1;
  for (const o of out) {
    if (o.name.startsWith('selftest')) { if (o.ok) { console.log('SELFTEST FAILED: a type error linked'); fail++; } continue; }
    console.log((o.ok ? 'ok   ' : 'FAIL ') + o.name + (o.ok ? '' : '\n' + o.log)); if (!o.ok) fail++;
  }
  if (!out.length) console.log('no result', JSON.stringify(r).slice(0, 500));
  ws.close();
} catch (e) { console.log('glcompile:', e.message); }
chrome.kill('SIGTERM'); server.close();
setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* exiting */ } console.log(fail ? 'FAIL' : 'ALL LINKED'); process.exit(fail ? 1 : 0); }, 1000);
