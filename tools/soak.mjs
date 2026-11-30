// The play-test gate (Leif 2026-11-29: "the LOD system ... needs to be performant and playable, and the rendering and LOD
// system with chunks and updating chunks and loading chunks needs to be fucking reliable ... it's not a game, it's a buggy
// experience; we can never release this"). One scripted soak of the whole game the way Leif plays it, measured all the way
// through, judged against the release bar, with a pass/fail exit code.
//
//   node tools/soak.mjs [local | <url>] [--out DIR] [--quick]
//     local (default): a bundle of the working tree; <url>: a release, e.g. https://play.ce-net.com/emberwild/
//     exit 0 = passes the release bar, 1 = fails it (the table lists why), 75 = debian busy / another soak running (retry
//     later), 2 = the run itself broke (no numbers)
//   Writes DIR/report.json, DIR/report.txt (the table) and one screenshot per phase (DIR/1-boot-walk.jpg ...); appends one
//   line to bench/soak.jsonl. Default DIR: _iter/soak/<target>-<time>.
//
// How: the warm render service on debian (tools/ewrender/daemon.mjs, reached through tools/debshot.mjs) boots a fresh world
// (a soak-only boot key, so it never reuses another builder's page) at Leif's settings (1440 x 778, render distance 12,
// every effect on, adaptive quality as shipped) and runs six phases, one "shot" each (the service's per-call limit is 120 s):
//   1 boot-walk  stand 15 s (warm-up: settle), walk 100 blocks, sprint 200 (W held, jumping, as on a keyboard)
//   2 fly        fly 1 km straight out at 25 blocks/s and back (30 blocks over the ground)
//   3 turn-tp    four fast 360 degree turns, then teleport 2 km and stand while it loads
//   4 back-build teleport back, dig a 3 x 3 tunnel 30 blocks into the hill and walk it, build a 16 x 8 wall
//   5 river-castle stand at the nearest water edge (water drawn?), then at the nearest castle
//   6 night      day -> night in 40 s, stand in the dark; overall numbers
// A collector installed in the page records continuously: every rendered frame (interval and main-thread work), long tasks
// (PerformanceObserver) with their cause (the game's spike log: perf.js SpikeTracker), the game's 10 s perf samples (GPU ms
// per pass, triangles, draw calls, LOD pops / fades, memory), and twice a second: holes in view (world.holes), the player's
// own section and its neighbours (data in, geometry in, held, culled), far ring coverage (farsurf patches wanted vs shown),
// triangles / draws. Every 10 s one frame's pixels are read back right after the game drew it: black and magenta pixels.
// Errors: page errors, console errors / warnings (the service log) and the game's own error reports (window.__ewErr).
// The release bar (THRESHOLDS below) starts lenient but explicit; tighten it as the game gets there.
import fs from 'fs'; import path from 'path'; import os from 'os'; import { spawn, execFileSync } from 'child_process';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out') || 'local';
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = path.resolve(opt('--out') || path.join(ROOT, '_iter', 'soak', `${target === 'local' ? 'tree' : 'url'}-${stamp}`));
const QUICK = args.includes('--quick');   // shorter phases (a check that the soak itself works), never a release verdict

// ---------- the release bar ----------
export const THRESHOLDS = {
  ownMissing: 0,        // probes where the player's own section (or the ones under / above it) has blocks but is not drawn
  nbMissing: 0,         // the same for the 8 neighbour columns
  holesSettled: 0,      // columns in view inside the render distance with no voxels, after standing still 10 s
  farCover: 0.95,       // far ring coverage (surface patches shown / wanted) reached ...
  farCoverS: 20,        // ... within this many seconds of arriving (boot, teleport, teleport back)
  blackFrac: 0.0005,    // share of exactly-black pixels in any daylight frame read back
  pageErrors: 0,        // page errors, uncaught errors, shader errors, WebGL context loss
  fpsP50: 55,           // rendered frames per second at the median frame interval, after warm-up (debian GTX 1060)
  p99Ms: 50,            // 99th percentile frame interval after warm-up
  longTaskMs: 100,      // no long task longer than this after warm-up
  tpPlayableS: 15,      // teleport 2 km: playable again within this many seconds
  waterDrawn: 0.9,      // water blocks by the river whose section draws water
};

// ---------- the in-page collector and phases (serialised into the spec; runs in the game page) ----------
function soakLib(QUICK) {
  if (window.__soak) return;
  const g = window.game, P = g.perf, W = g.world, now = () => performance.now();
  const S = window.__soak = { t0: now(), pi: 0, ph: [], fr: [], wk: [], fp: [], ft: [], lt: [], spk: [], err: [], samp: [], pr: [], px: [], kinds: {}, warmEnd: Infinity, still: [] };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  // the soak's own samples never reach the live server's metrics / error logs
  const of = window.fetch; window.fetch = function (u) { if (typeof u === 'string' && /\/api\/(metrics|errors)/.test(u)) return Promise.resolve(new Response(null, { status: 204 })); return of.apply(this, arguments); };
  window.__ewErr = (k, m) => { if (S.err.length < 200) S.err.push([Math.round(now() - S.t0), S.pi, String(k), String(m).slice(0, 240)]); };
  // every rendered frame: interval, main-thread work, phase, time
  const pe = P.end.bind(P);
  P.end = function (ms) { S.fr.push(ms); S.wk.push(now() - P.start); S.fp.push(S.pi); S.ft.push(now()); return pe(ms); };
  const se = P.spikes.end.bind(P.spikes);
  P.spikes.end = function (...a) { const s = se(...a); if (s && S.spk.length < 4000) S.spk.push([now(), S.pi, s.ms, s.work, s.top]); return s; };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (S.lt.length < 3000) S.lt.push([e.startTime, e.duration, S.pi]); }).observe({ type: 'longtask', buffered: false }); } catch {}
  const pf = P.flush.bind(P);
  P.flush = function () {
    pf(); const s = P.last; if (!s || s === S._last) return; S._last = s;
    S.samp.push({ pi: S.pi, gpu: s.gpuP50, by: s.gpuBy, tris: s.tris, calls: s.calls, pops: s.lod?.popsPerMin, fades: s.lod?.fadesPerMin, cover: s.lod?.cover, heap: s.heapMB, mem: s.mem, aq: s.aq, ready: s.engine?.ready?.total, surfReady: s.lod?.surf?.ready, holesPerMin: s.holesPerMin, rd: s.ring });
  };
  // ---- probes ----
  const key = (x, z) => W.key(x, z);
  const hasAir = (sec) => { if (sec.uniform) return false; if (sec.bits === 16) return true; for (let k = 0; k < sec.n; k++) if (sec.pal[k] === 0) return true; return false; };   // mixed with air: it has faces to show
  // why a section that should show is not drawn: null when it is drawn (or has nothing to draw)
  const secWhy = (cx, cz, cy) => {
    const c = W.cols.get(key(cx, cz));
    if (!c || !c.gotData) return cy * 16 <= S.top(cx * 16 + 8, cz * 16 + 8) + 1 ? 'nodata' : null;   // no data: missing only where there is ground to show (not open air above it)
    const sec = c.secs.get(cy);
    if (!sec) return c.want?.has(cy) ? 'nosec' : null;
    if (sec.uniform) return null;           // all air or all solid: no faces
    if (!hasAir(sec)) return null;
    if (!c.has?.has(cy)) return 'nogeo';
    if (W.held?.(c, cy)) return 'held';
    if (W.visAt && !W.visAt(cx, cz, cy)) return 'culled';
    const gr = W.region?.(cx, cy, cz, false); if (gr && gr.meshes?.length && !gr.meshes.some((m) => m.visible)) return 'hidden';
    if (W.group && !W.group.visible) return 'hidden';
    return null;
  };
  const secMiss = () => {
    const p = g.player.pos, cx = Math.floor(p.x / 16), cz = Math.floor(p.z / 16), cy = Math.floor(p.y / 16), ey = Math.floor((p.y + 1.6) / 16);
    let own = 0, nb = 0;
    const note = (k, where) => { const e = S.kinds[k] ||= { n: 0, ex: null }; e.n++; if (!e.ex) e.ex = where + ' @' + Math.round(p.x) + ',' + Math.round(p.y) + ',' + Math.round(p.z) + ' ph' + S.pi; };
    for (const y of new Set([cy - 1, cy, ey])) { const w = secWhy(cx, cz, y); if (w) { own++; note(w, 'own' + (y - cy)); } }
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { if (!dx && !dz) continue; for (const y of [cy - 1, cy]) { const w = secWhy(cx + dx, cz + dz, y); if (w) { nb++; note(w, 'nb'); } } }
    return [own, nb];
  };
  const farCov = () => {
    const s = g.lod?.surf; if (!s || !s.enabled) return null;
    let shown = 0, miss = 0; for (const p of s.patches.values()) if (p.meshes.length) shown++;
    for (const [k, f] of s.asked) { if (!f) continue; const p = s.patches.get(k); if (!p || !p.meshes.length) miss++; }
    return shown + miss ? +(shown / (shown + miss)).toFixed(3) : 1;
  };
  S.probe = () => {
    if (!g.playing) return;
    const fz = !!g.player.frozen;
    let h = -1, own = -1, nb = -1; if (!fz) { try { h = W.holes(); } catch {} try { [own, nb] = secMiss(); } catch (e) { S.kinds.err = { n: 1, ex: e.message }; } }
    S.pr.push([now(), S.pi, fz ? 1 : 0, h, own, nb, farCov(), g.lod?.stats?.cover ?? null, W.rdCur, P.frameTris, P.frameCalls]);
  };
  setInterval(S.probe, 500);
  // pixels: right after the game drew a frame, read it back (one full read every 10 s, ~10 ms)
  const gr = g.render.bind(g);
  g.render = function (...a) {
    const r = gr(...a);
    if (S.wantPx) { S.wantPx = false; try {
      const R = g.renderer, gl = R.getContext(); R.setRenderTarget(null);
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, buf = S._pxBuf && S._pxBuf.length === w * h * 4 ? S._pxBuf : (S._pxBuf = new Uint8Array(w * h * 4));
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let n = 0, black = 0, mag = 0; const cells = new Uint32Array(16 * 9);
      for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const i = (y * w + x) * 4, R0 = buf[i], G0 = buf[i + 1], B0 = buf[i + 2]; n++;
        if (R0 === 0 && G0 === 0 && B0 === 0) { black++; cells[Math.min(8, (y * 9 / h) | 0) * 16 + Math.min(15, (x * 16 / w) | 0)]++; }
        else if (R0 > 240 && B0 > 240 && G0 < 16) mag++; }
      const night = (g.sky?.daylight ?? g.daylight ?? 1) < 0.35 || (((g.time % 24000) + 24000) % 24000 > 12800 && ((g.time % 24000) + 24000) % 24000 < 23200);
      S.px.push([now(), S.pi, +(black / n).toFixed(5), +(mag / n).toFixed(5), night ? 1 : 0, +(Math.max(...cells) / (n / 144)).toFixed(3)]);
    } catch (e) { S.px.push([now(), S.pi, -1, -1, 0, String(e.message).slice(0, 60)]); } }
    return r;
  };
  setInterval(() => { S.wantPx = true; }, 10000);

  // ---- summaries ----
  const q = (a, p) => { if (!a.length) return null; const s = Float64Array.from(a).sort(); return +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1); };
  const med = (a) => q(a.filter((x) => x != null && x >= 0), 0.5);
  const cause = (t0, d) => { const s = S.spk.find((x) => x[0] >= t0 && x[0] <= t0 + d + 60); return s ? s[4].map(([k, v]) => k + ' ' + Math.round(v)).join(', ') : 'between frames (worker messages, timers, GC)'; };
  S.sum = (sel, label) => {   // sel(pi, t) -> bool
    const fr = [], wk = []; let t0 = Infinity, t1 = 0;
    for (let i = 0; i < S.fr.length; i++) if (sel(S.fp[i], S.ft[i])) { fr.push(S.fr[i]); wk.push(S.wk[i]); t0 = Math.min(t0, S.ft[i]); t1 = Math.max(t1, S.ft[i]); }
    const dur = Math.max(0.001, (t1 - t0) / 1000), p50 = q(fr, 0.5);
    // frames per second in 1 s windows (what a player feels; the median interval alone hides a bimodal run)
    const win = new Map(); for (let i = 0; i < S.fr.length; i++) if (sel(S.fp[i], S.ft[i])) { const k = Math.floor(S.ft[i] / 1000); win.set(k, (win.get(k) || 0) + 1); }
    const ws = [...win.entries()].filter(([k]) => k > Math.floor(t0 / 1000) && k < Math.floor(t1 / 1000)).map(([, v]) => v);
    const lts = S.lt.filter((l) => sel(l[2], l[0])).sort((a, b) => b[1] - a[1]);
    const spk = S.spk.filter((s) => sel(s[1], s[0])), causes = {};
    for (const s of spk) for (const [k, v] of s[4]) causes[k] = (causes[k] || 0) + v;
    const sm = S.samp.filter((s) => sel(s.pi, Infinity) || label === 'all'), by = {};
    for (const s of sm) for (const k in s.by || {}) by[k] = +((by[k] || 0) + s.by[k] / sm.length).toFixed(2);
    const pr = S.pr.filter((p) => sel(p[1], p[0])), live = pr.filter((p) => !p[2]);
    const px = S.px.filter((p) => sel(p[1], p[0]) && p[2] >= 0);
    const err = S.err.filter((e) => sel(e[1], S.t0 + e[0]));
    return { ph: label, s: +dur.toFixed(1), frames: fr.length, fps: q(ws, 0.5), fps10: q(ws, 0.1), fpsAvg: +(fr.length / dur).toFixed(1),
      ft: { p50, p95: q(fr, 0.95), p99: q(fr, 0.99), max: q(fr, 1), work50: q(wk, 0.5), work95: q(wk, 0.95) },
      lt: { n: lts.length, n100: lts.filter((l) => l[1] > 100).length, max: lts.length ? Math.round(lts[0][1]) : 0, top: lts.slice(0, 3).map((l) => [Math.round(l[1]), cause(l[0], l[1]).slice(0, 90)]) },
      spikes: { n: spk.length, causes: Object.fromEntries(Object.entries(causes).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => [k, Math.round(v)])) },
      gpu: { p50: med(sm.map((s) => s.gpu)), by }, tris: med(pr.map((p) => p[9])), trisMax: pr.length ? Math.max(...pr.map((p) => p[9] || 0)) : null, calls: med(pr.map((p) => p[10])),
      holes: { max: live.length ? Math.max(...live.map((p) => p[3])) : null, share: live.length ? +(live.filter((p) => p[3] > 0).length / live.length).toFixed(2) : null },
      own: live.filter((p) => p[4] > 0).length, nb: live.filter((p) => p[5] > 0).length, frozenS: +(pr.filter((p) => p[2]).length / 2).toFixed(1),
      far: { min: pr.length ? Math.min(...pr.map((p) => p[6] ?? 1)) : null, end: pr.length ? pr[pr.length - 1][6] : null, lod: pr.length ? pr[pr.length - 1][7] : null },
      pops: med(sm.map((s) => s.pops)), popsMax: sm.length ? Math.max(...sm.map((s) => s.pops || 0)) : null, fades: med(sm.map((s) => s.fades)),
      px: { n: px.length, black: px.length ? Math.max(...px.filter((p) => !p[4]).map((p) => p[2]), 0) : null, blackNight: px.length ? Math.max(...px.filter((p) => p[4]).map((p) => p[2]), 0) : null, mag: px.length ? Math.max(...px.map((p) => p[3])) : null, cell: px.length ? Math.max(...px.map((p) => +p[5] || 0)) : null },
      err: err.length, errs: err.slice(0, 3).map((e) => e[2] + ': ' + e[3].slice(0, 120)),
      aq: P.adaptive?.level, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
  };
  // ---- phase helpers ----
  S.begin = (name) => { S.pi = S.ph.length + 1; S.ph.push({ name, t0: now() }); S.cur = { name, t0: now(), x: {} }; return S.cur; };
  S.end = () => { const c = S.cur; const out = S.sum((pi) => pi === S.pi, c.name); out.x = c.x;
    try { const r = W.readyLat(); out.lat = { n: r.n, p50: r.total.p50, p95: r.total.p95, max: r.total.max }; } catch {}
    const sr = g.lod?.surf?.stats?.ready; if (sr) out.surfLat = { p50: sr.p50, p95: sr.p95, late: sr.late };
    try { out.mem = P.last?.mem || null; } catch {}
    S.ph[S.ph.length - 1].out = out; return out; };
  // stand still for ms; returns when the world settled (no holes, own + neighbours drawn, far cover >= 0.95): ms from arrival
  S.stand = async (ms, tag) => {
    const t0 = now(), arr = S.cur.arrive ?? t0; let tCov = null, tSet = null;
    while (now() - t0 < ms) {
      await sleep(250); const p = S.pr[S.pr.length - 1]; if (!p || p[2]) continue;
      if (tCov == null && p[6] != null && p[6] >= 0.95) tCov = now() - arr;
      if (tSet == null && p[3] === 0 && p[4] === 0 && p[5] === 0 && (p[6] ?? 1) >= 0.95) tSet = now() - arr;
    }
    const last = S.pr.filter((p) => p[0] > now() - 2000 && !p[2]);
    S.still.push([tag, S.pi, last.length ? Math.max(...last.map((p) => p[3])) : null, last.length ? Math.max(...last.map((p) => p[4])) : null, last.length ? Math.max(...last.map((p) => p[5])) : null]);
    S.cur.x[tag] = { cov95: tCov == null ? null : Math.round(tCov), settled: tSet == null ? null : Math.round(tSet), holesEnd: S.still[S.still.length - 1][2], ownEnd: S.still[S.still.length - 1][3] };
  };
  S.top = (x, z) => { try { const s = g.gen.lodSample(W.dim, x, z); return Math.max(s.h, s.water ?? -1); } catch { return 80; } };
  S.tp = async (x, z, cap = 50000) => {
    const y = Math.ceil(S.top(x, z)) + 2; g.command(`/tp ${x} ${y} ${z}`); g.player.flying = false;
    const t0 = now(); S.cur.arrive = t0; await sleep(100);
    while (g.player.frozen && now() - t0 < cap) await sleep(100);
    return Math.round(now() - t0);
  };
  S.walk = async (blocks, sprint, capMs) => {
    const p = g.player; p.flying = false; g.forceInput = { forward: 1, jump: true, sprint: !!sprint };
    const t0 = now(); let d = 0, lx = p.pos.x, lz = p.pos.z, lastT = t0, lastD = 0;
    while (d < blocks && now() - t0 < capMs) {
      await frame(); d += Math.hypot(p.pos.x - lx, p.pos.z - lz); lx = p.pos.x; lz = p.pos.z;
      if (now() - lastT > 1500) { if (d - lastD < 1.5) p.yaw += 0.8; lastT = now(); lastD = d; }   // walled in: turn as a player would
    }
    g.forceInput = null; return Math.round(d);
  };
  S.fly = async (dist, speed, capMs) => {
    const p = g.player; p.flying = true; const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
    let d = 0, t = now(); const t0 = t;
    while (d < dist && now() - t0 < capMs) {
      await frame(); const n = now(), dt = Math.min(0.5, (n - t) / 1000); t = n;   // real time: at 4 fps a player still covers the ground (in jumps)
      const s = speed * dt; d += s; p.pos.x += dx * s; p.pos.z += dz * s;
      const want = S.top(p.pos.x + dx * 40, p.pos.z + dz * 40) + 30; p.pos.y += (Math.max(want, S.top(p.pos.x, p.pos.z) + 12) - p.pos.y) * Math.min(1, dt * 1.5);
      p.prev?.copy?.(p.pos); p.vel?.set?.(0, 0, 0);
    }
    return Math.round(d);
  };
  S.turns = async (n, ms) => { const p = g.player; for (let i = 0; i < n; i++) { const y0 = p.yaw, t0 = now(); while (now() - t0 < ms) { await frame(); p.yaw = y0 + 2 * Math.PI * Math.min(1, (now() - t0) / ms); } p.yaw = y0; await sleep(2500); } };
  // the service prints at most 4000 characters of a shot's return value: drop detail until it fits
  S.result = (o) => { let s = JSON.stringify(o); const cut = [(x) => { if (x.all) { for (const v of Object.values(x.all.kinds || {})) v.ex = String(v.ex).slice(0, 40); } }, (x) => { const a = x.all || x; a.errs = (a.errs || []).slice(0, 2).map((e) => e.slice(0, 80)); if (x.ph) x.ph.errs = []; }, (x) => { for (const p of [x, x.ph, x.all]) if (p?.gpu) p.gpu.by = Object.fromEntries(Object.entries(p.gpu.by).sort((a, b) => b[1] - a[1]).slice(0, 5)); }, (x) => { for (const p of [x, x.ph, x.all]) if (p?.lt) p.lt.top = p.lt.top.slice(0, 2).map(([a, b]) => [a, b.slice(0, 50)]); }, (x) => { if (x.ph) { delete x.ph.mem; delete x.ph.spikes; } delete x.mem; }, (x) => { if (x.all?.still) x.all.still = x.all.still.map((r) => r.slice(0, 3)); }];
    for (const f of cut) { if (s.length <= 3990) break; f(o); s = JSON.stringify(o); } return s; };
  S.phases = {
    async 1() {   // boot, warm-up settle, walk 100, sprint 200
      const c = S.begin('boot-walk'); c.arrive = S.t0; c.x.ver = g.version; c.x.rd = g.settings.rd; c.x.gpu = (() => { try { const gl = g.renderer.getContext(), d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL).slice(0, 60) : '?'; } catch { return '?'; } })();
      const sp = g.player.pos; S.home = [Math.round(sp.x), Math.round(sp.z), g.player.yaw];
      await S.stand(QUICK ? 6000 : 15000, 'boot'); S.warmEnd = now();
      c.x.walk = await S.walk(QUICK ? 30 : 100, false, QUICK ? 10000 : 32000);
      c.x.sprint = await S.walk(QUICK ? 60 : 200, true, QUICK ? 12000 : 40000);
      return S.end();
    },
    async 2() {   // fly 1 km out and back
      const c = S.begin('fly'); c.x.out = await S.fly(QUICK ? 250 : 1000, 25, 42000);
      g.player.yaw += Math.PI; c.x.back = await S.fly(QUICK ? 250 : 1000, 25, 42000);
      return S.end();
    },
    async 3() {   // fast turns, teleport 2 km
      const c = S.begin('turn-tp'); g.player.flying = false;
      await S.turns(QUICK ? 2 : 4, 1000);
      const [hx, hz] = S.home; c.x.tpMs = await S.tp(hx + 2000, hz + 300);
      await S.stand(QUICK ? 10000 : Math.max(20000, 80000 - (now() - c.t0)), 'tp');
      return S.end();
    },
    async 4() {   // teleport back, dig a tunnel and walk it, build a wall
      const c = S.begin('back-build'); const [hx, hz] = S.home; c.x.tpMs = await S.tp(hx, hz, 30000);
      await S.stand(QUICK ? 6000 : 15000, 'back');
      const p = g.player, x0 = Math.floor(p.pos.x), z0 = Math.floor(p.pos.z), y0 = Math.floor(S.top(x0, z0)) - 5;
      const stone = W.get(x0, y0 - 8, z0) > 0 ? W.get(x0, y0 - 8, z0) : 1;
      // tunnel: a shaft down, then 30 blocks along +x, 3 x 3, one slice every 0.3 s with the player walking behind the face
      const shaft = []; for (let y = y0; y <= y0 + 7; y++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) shaft.push([x0 + a, y, z0 + b, 0]);
      W.setMany(shaft, { player: true }); p.flying = false; p.pos.set(x0 + 0.5, y0 + 0.05, z0 + 0.5); p.prev?.copy?.(p.pos); p.vel?.set?.(0, 0, 0); p.yaw = -Math.PI / 2;
      let edits = 0, editMax = 0; const n = QUICK ? 10 : 30;
      for (let i = 2; i < n + 2; i++) {
        const sl = []; for (let y = y0; y <= y0 + 2; y++) for (let b = -1; b <= 1; b++) sl.push([x0 + i, y, z0 + b, 0]);
        W.setMany(sl, { player: true }); edits++;
        await sleep(300); editMax = Math.max(editMax, W.stats.editMs || 0, W.stats.instantMs || 0);
        p.pos.set(x0 + i - 1.5, y0 + 0.05, z0 + 0.5); p.prev?.copy?.(p.pos); p.yaw = -Math.PI / 2;
      }
      c.x.tunnel = edits; c.x.ownInTunnel = S.pr.filter((r) => r[1] === S.pi && r[0] > now() - n * 300 && r[4] > 0).length;
      // wall: back on the surface, 16 wide x 8 high, 4 blocks ahead, column by column
      await S.tp(hx, hz, 20000); const q0 = g.player.pos, wx = Math.floor(q0.x) + 4, wz = Math.floor(q0.z) - 8, wy = Math.floor(q0.y);
      g.player.yaw = -Math.PI / 2;
      for (let i = 0; i < 16; i++) { const col = []; for (let y = wy; y < wy + 8; y++) col.push([wx, y, wz + i, stone]); W.setMany(col, { player: true }); edits++; await sleep(250); editMax = Math.max(editMax, W.stats.editMs || 0, W.stats.instantMs || 0); }
      c.x.edits = edits; c.x.editMs = Math.round(editMax);
      await S.stand(5000, 'wall');
      return S.end();
    },
    async 5() {   // the nearest water edge, then the nearest castle
      const c = S.begin('river-castle'); const [hx, hz] = S.home;
      // water: a spiral of LOD samples (cheap 2D noise), yielding every 150 samples so the search is not a long task itself
      let wp = null, k = 0;
      for (let r = 48; r <= 1600 && !wp; r += 32) for (let a = 0; a < 2 * Math.PI && !wp; a += 24 / r) {
        const x = Math.round(hx + Math.cos(a) * r), z = Math.round(hz + Math.sin(a) * r), s = g.gen.lodSample(W.dim, x, z);
        if (s.water > s.h + 1 && !s.ice) wp = [x, z, s.water];
        if (++k % 150 === 0) await sleep(0);
      }
      if (wp) {
        // the land just beside it, facing the water
        let land = null; for (let r = 4; r <= 64 && !land; r += 4) for (let a = 0; a < 2 * Math.PI && !land; a += 0.4) { const x = Math.round(wp[0] + Math.cos(a) * r), z = Math.round(wp[1] + Math.sin(a) * r), s = g.gen.lodSample(W.dim, x, z); if (s.water <= s.h) land = [x, z]; }
        land ||= [wp[0], wp[1]];
        c.x.water = { at: wp.slice(0, 2), d: Math.round(Math.hypot(wp[0] - hx, wp[1] - hz)) };
        c.x.water.tpMs = await S.tp(land[0], land[1], 30000);
        g.player.yaw = Math.atan2(-(wp[0] - land[0]), -(wp[1] - land[1])); g.player.pitch = -0.35;
        await S.stand(QUICK ? 8000 : 25000, 'at-river');
        // water drawn: water-level cells within 40 blocks; the section holding each must have a water mesh range
        let pts = 0, drawn = 0; const ids = new Map();
        for (let dx = -40; dx <= 40; dx += 3) for (let dz = -40; dz <= 40; dz += 3) {
          const x = land[0] + dx, z = land[1] + dz, s = g.gen.lodSample(W.dim, x, z); if (!(s.water > s.h + 0.5)) continue;
          for (let y = Math.floor(s.water); y >= Math.floor(s.water) - 2; y--) { const id = W.get(x, y, z); if (id > 0) { ids.set(id, (ids.get(id) || 0) + 1); break; } }
        }
        const wid = [...ids.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        for (let dx = -40; dx <= 40 && wid; dx += 3) for (let dz = -40; dz <= 40; dz += 3) {
          const x = land[0] + dx, z = land[1] + dz, s = g.gen.lodSample(W.dim, x, z); if (!(s.water > s.h + 0.5)) continue;
          for (let y = Math.floor(s.water); y >= Math.floor(s.water) - 2; y--) if (W.get(x, y, z) === wid) {
            pts++; const cx = x >> 4, cy = y >> 4, cz = z >> 4, gr = W.region(cx, cy, cz, false), R = gr?.secr?.[cx + ',' + cz + ',' + cy];
            if (R && R.trans && (!W.visAt || W.visAt(cx, cz, cy))) drawn++; break;
          }
        }
        c.x.water.pts = pts; c.x.water.drawn = pts ? +(drawn / pts).toFixed(2) : null;
      } else c.x.water = null;
      // castle: the nearest within 2 km (else a citadel, manor, tower or hall)
      let best = null;
      try { const st = g.gen.st; const list = st.near(W.dim, hx - 2000, hz - 2000, hx + 2000, hz + 2000); const pref = ['castle', 'citadel', 'manor', 'tower', 'hall'];
        for (const kind of pref) { for (const s of list) if ((s.kind || s.type) === kind) { const d = Math.hypot(s.x - hx, s.z - hz); if (!best || d < best.d) best = { kind, x: Math.round(s.x), z: Math.round(s.z), d: Math.round(d) }; } if (best) break; } } catch (e) { c.x.castleErr = String(e.message).slice(0, 80); }
      if (best) {
        c.x.castle = best; const ax = best.x + 56, az = best.z + 24;
        c.x.castle.tpMs = await S.tp(ax, az, 30000);
        g.player.yaw = Math.atan2(-(best.x - ax), -(best.z - az)); g.player.pitch = -0.05;
        await S.stand(QUICK ? 8000 : Math.max(10000, 88000 - (now() - c.t0)), 'at-castle');
        c.x.castle.far = g.lod?.far ? { shown: g.lod.far.stats?.shown, sites: g.lod.far.sites?.size } : null;
      }
      return S.end();
    },
    async 6() {   // day -> night, stand in the dark; then the whole run
      const c = S.begin('night'); const t0 = now(), T0 = 6000, T1 = 18500, D = QUICK ? 10000 : 40000;
      while (now() - t0 < D) { await frame(); g.time = T0 + (T1 - T0) * Math.min(1, (now() - t0) / D); }
      await S.stand(QUICK ? 5000 : 12000, 'night');
      const ph = S.end();
      const all = S.sum((pi, t) => t >= S.warmEnd, 'all');
      all.still = S.still; all.kinds = S.kinds;
      all.errs = S.err.slice(0, 6).map((e) => e[2] + ': ' + e[3].slice(0, 160));
      return { ph, all };
    },
  };
}

// ---------- spec ----------
const lib = `(${soakLib.toString()})(${QUICK});`;
const shot = (i, name) => ({ name: `${i}-${name}`, settle: false, wait: 0, after: 0, js: (i === 1 ? lib : '') + `const r = await window.__soak.phases[${i}](); return window.__soak.result(r);` });
const spec = {
  seed: 7, mode: 'creative', w: 1440, h: 778, query: '&soak=1', fresh: true, timeout: 900000, format: 'jpeg',
  settings: { rd: 12, fpsCap: 0, scale: 1, clouds: true, bloom: 0.5, adaptive: true },
  shots: [shot(1, 'boot-walk'), shot(2, 'fly'), shot(3, 'turn-tp'), shot(4, 'back-build'), shot(5, 'river-castle'), shot(6, 'night')],
};

// ---------- run ----------
fs.mkdirSync(OUT, { recursive: true });
const lockDir = path.join(os.homedir(), '.cache', 'emberwild'); fs.mkdirSync(lockDir, { recursive: true });
const specPath = path.join(OUT, 'soak-spec.json'); fs.writeFileSync(specPath, JSON.stringify(spec));
const url = args.includes('--rejudge') ? (JSON.parse((() => { try { return fs.readFileSync(path.join(OUT, 'report.json'), 'utf8'); } catch { return '{}'; } })()).target || target) : target === 'local' ? 'local' : target;
console.log(`soak: ${url === 'local' ? 'working tree' : url} -> ${OUT}${QUICK ? ' (quick)' : ''}`);
const t0 = Date.now();
// debian's load while the soak runs (a 4-core box shared with other teams: frame numbers drop with it)
const health = async () => { for (const u of ['http://127.0.0.1:47390/health', 'http://127.0.0.1:47390/health']) { try { const r = await fetch(u, { signal: AbortSignal.timeout(5000) }); const o = await r.json(); return { load: o.load?.map((x) => +x.toFixed(1)), availMB: o.availMB, queue: o.queue }; } catch {} } return null; };
// --rejudge: judge an earlier run's log again (after a THRESHOLDS change) without touching debian
const REJ = args.includes('--rejudge');
let log = '', code = 0, hBefore = null, hAfter = null;
if (REJ) { log = fs.readFileSync(path.join(OUT, 'run.log'), 'utf8'); try { ({ before: hBefore, after: hAfter } = JSON.parse(fs.readFileSync(path.join(OUT, 'report.json'), 'utf8')).debian || {}); } catch {} }
else {
  hBefore = await health();
  const child = spawn('flock', ['-n', '-E', '75', path.join(lockDir, 'soak.lock'), process.execPath, path.join(ROOT, 'tools/debshot.mjs'), specPath, OUT, url],
    { cwd: ROOT, env: { ...process.env, DEBSHOT_CALLER: 'soak' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const tee = (s, d) => { log += d; for (const l of String(d).split('\n')) if (l && !l.startsWith('js ')) s.write(l.slice(0, 300) + '\n'); else if (l) s.write(l.slice(0, 120) + ' ...\n'); };
  child.stdout.on('data', (d) => tee(process.stdout, d)); child.stderr.on('data', (d) => tee(process.stderr, d));
  code = await new Promise((r) => child.on('close', r));
  fs.writeFileSync(path.join(OUT, 'run.log'), log);
  hAfter = await health();
}
if (code === 75 || /BUSY/.test(log)) { console.error('soak: debian busy or another soak is running; try again later'); process.exit(75); }

// ---------- parse ----------
const lines = log.split('\n');
const phases = [], ph6 = {};
for (const l of lines) {
  const m = l.match(/^js (\d)-[\w-]+ (.*)$/); if (!m) continue;
  try { const o = JSON.parse(m[2]); if (o.all) { phases.push(o.ph); Object.assign(ph6, o); } else phases.push(o); } catch (e) { phases.push({ ph: 'phase ' + m[1], broken: e.message + ' ' + m[2].slice(0, 200) }); }
}
const fails = lines.filter((l) => /^fail /.test(l));
const errLines = [...new Set(lines.filter((l) => /^(\(boot\) )?(PAGEERROR|PAGECRASH|UNCAUGHT|UNHANDLED|error|warning)\b/.test(l)).map((l) => l.slice(0, 300)))];
const pageErrs = errLines.filter((l) => /PAGEERROR|PAGECRASH|UNCAUGHT|UNHANDLED|shader error|context lost/i.test(l));
const bootLine = lines.find((l) => /^playing after|did not reach play/.test(l)) || '';
const bootMs = +(bootLine.match(/after (\d+)/)?.[1] || 0) || null;
const all = ph6.all || null;
// Leif's M1: his own samples from the live server (saves/metrics.jsonl), last 2 hours
function m1Real() {
  try {
    const f = path.join(ROOT, 'saves', 'metrics.jsonl'), sz = fs.statSync(f).size, fd = fs.openSync(f, 'r'), n = Math.min(sz, 3e6), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, sz - n); fs.closeSync(fd);
    const S = b.toString().split('\n').slice(1).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((s) => s && /Macintosh/.test(s.ua || '') && s.p50 && Date.now() - s.t < 2 * 3600e3);
    if (!S.length) return null;
    const ver = S[S.length - 1].ver, V = S.filter((s) => s.ver === ver), md = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : null; };
    return { ver, n: V.length, fps: md(V.map((s) => s.fps)), p50: md(V.map((s) => s.p50)), p95: md(V.map((s) => s.p95)), gpu: md(V.map((s) => s.gpuP50)), tris: md(V.map((s) => s.tris)), calls: md(V.map((s) => s.calls)), rd: md(V.map((s) => s.rd)), size: V[V.length - 1].w + 'x' + V[V.length - 1].h, last: new Date(V[V.length - 1].t).toISOString().slice(11, 16) + 'Z' };
  } catch { return null; }
}
const m1 = m1Real();
// M1 equivalent: GPU ms per million triangles on Leif's M1 vs on debian, applied to this run (frame-rate is GPU-bound there)
let m1eq = null;
if (all && m1 && m1.gpu && m1.tris && all.gpu.p50 && all.tris) {
  const k = (m1.gpu / (m1.tris / 1e6)) / (all.gpu.p50 / (all.tris / 1e6));
  const gpuEq = all.gpu.p50 * k; m1eq = { k: +k.toFixed(2), gpuMs: +gpuEq.toFixed(1), fps: +Math.min(all.fps || 999, 1000 / Math.max(gpuEq, all.ft.work50 || 0)).toFixed(1), note: 'debian GPU ms scaled by M1/debian GPU ms per M triangles (Leif samples, ' + m1.ver + ')' };
}

// ---------- judge ----------
const arrivals = phases.flatMap((p) => Object.entries(p.x || {}).filter(([, v]) => v && typeof v === 'object' && 'cov95' in v).map(([k, v]) => [p.ph + '/' + k, v]));
const checks = [];
const chk = (name, val, ok, bar) => checks.push({ name, val, ok: !!ok, bar });
const crashed = lines.some((l) => /PAGECRASH|page crashed/i.test(l));
const crashAt = (fails[0] || '').match(/^fail (\S+)/)?.[1];
chk('page never crashed', crashed ? `renderer crashed${crashAt ? ' during ' + crashAt : ''} (killed: out of memory?)` : 'no crash', !crashed, 'no crash');
if (!all) chk('run completed', fails.join(' | ').slice(0, 200) || 'no overall numbers', false, 'all 6 phases');
else {
  chk('own section missing (probes after warm-up)', all.own, all.own <= THRESHOLDS.ownMissing, '= 0');
  chk('neighbour sections missing (probes after warm-up)', all.nb, all.nb <= THRESHOLDS.nbMissing, '= 0');
  const hs = (all.still || []).map((s) => s[2] ?? 0); chk('holes after settle (max over stands)', Math.max(0, ...hs), Math.max(0, ...hs) <= THRESHOLDS.holesSettled, '= 0');
  const cov = arrivals.filter(([k]) => /^(boot|tp|back|at-river|at-castle)$/.test(k.split('/')[1]));
  const slow = cov.filter(([, v]) => v.cov95 == null || v.cov95 > THRESHOLDS.farCoverS * 1000);
  chk(`far cover >= ${THRESHOLDS.farCover * 100}% within ${THRESHOLDS.farCoverS} s`, cov.map(([k, v]) => k.split('/')[1] + ' ' + (v.cov95 == null ? 'never' : (v.cov95 / 1000).toFixed(1) + 's')).join(', '), !slow.length, `<= ${THRESHOLDS.farCoverS} s each`);
  const bl = Math.max(0, ...phases.map((p) => p.px?.black ?? 0)); chk('black pixels (daylight frames, max share)', bl, bl <= THRESHOLDS.blackFrac, `<= ${THRESHOLDS.blackFrac}`);
  const gameErr = (all.errs || []).filter((e) => /^(shader|webgl)/.test(e)), stalls = phases.flatMap((p) => (p.errs || []).filter((e) => /^stall/.test(e)).map((e) => p.ph + ': ' + e.slice(7, 60)));
  chk('page / shader errors', pageErrs.length + gameErr.length, pageErrs.length + gameErr.length <= THRESHOLDS.pageErrors, '= 0');
  chk('world stalls (game watchdog: not playable 20 s)', stalls.length ? stalls.length + ' (' + stalls[0] + ')' : 0, !stalls.length, '= 0');
  chk('fps p50 after warm-up (debian, 1 s windows)', all.fps, all.fps >= THRESHOLDS.fpsP50, `>= ${THRESHOLDS.fpsP50}`);
  chk('frame p99 after warm-up (ms)', all.ft.p99, all.ft.p99 < THRESHOLDS.p99Ms, `< ${THRESHOLDS.p99Ms}`);
  chk('longest task after warm-up (ms)', all.lt.max, all.lt.max <= THRESHOLDS.longTaskMs, `<= ${THRESHOLDS.longTaskMs}`);
  const tps = phases.flatMap((p) => [p.x?.tpMs, p.x?.water?.tpMs, p.x?.castle?.tpMs]).filter((x) => x != null); chk('teleports -> playable (s: 2 km, back, river, castle)', tps.map((x) => (x / 1000).toFixed(1)).join(', '), tps.every((x) => x <= THRESHOLDS.tpPlayableS * 1000), `<= ${THRESHOLDS.tpPlayableS}`);
  const wd = phases.find((p) => p.x?.water)?.x.water; chk('water drawn by the river', wd ? `${Math.round((wd.drawn || 0) * wd.pts)} of ${wd.pts} cells` : 'no water found', wd && wd.drawn != null && wd.drawn >= THRESHOLDS.waterDrawn, `>= ${THRESHOLDS.waterDrawn}`);
}
const pass = checks.length > 0 && checks.every((c) => c.ok) && !QUICK;

// ---------- report ----------
const report = { t: new Date().toISOString(), target: url, quick: QUICK, pass, ms: Date.now() - t0, bootMs, ver: phases[0]?.x?.ver, gpu: phases[0]?.x?.gpu, rd: phases[0]?.x?.rd, thresholds: THRESHOLDS, checks, phases, all, m1, m1eq, debian: { before: hBefore, after: hAfter }, errors: errLines.slice(0, 40), fails, out: OUT };
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const pad = (s, n) => String(s ?? '-').slice(0, n).padEnd(n);
const T = [];
T.push(`Emberwild soak ${report.t.slice(0, 16)}Z  ${url === 'local' ? 'working tree' : url}  ver ${report.ver || '?'}  ${report.gpu || ''}  rd ${report.rd ?? '?'}  1440x778  boot ${bootMs ? (bootMs / 1000).toFixed(1) + ' s' : '?'}  -> ${pass ? 'PASS' : QUICK ? 'QUICK (no verdict)' : 'FAIL'}`);
T.push(`debian load before ${hBefore?.load?.join(' ') ?? '?'} (${hBefore?.availMB ?? '?'} MB free), after ${hAfter?.load?.join(' ') ?? '?'} (${hAfter?.availMB ?? '?'} MB free)`);
T.push('');
T.push(pad('phase', 13) + pad('s', 6) + pad('fps50', 7) + pad('fps10', 7) + pad('p95ms', 7) + pad('p99ms', 7) + pad('maxms', 7) + pad('LT>100', 7) + pad('LTmax', 7) + pad('gpu ms', 8) + pad('Mtris', 7) + pad('draws', 6) + pad('holes', 6) + pad('own', 5) + pad('nb', 5) + pad('farEnd', 7) + pad('pops/m', 7) + pad('lat50/95', 11) + pad('black', 8) + pad('err', 4) + pad('aq', 3) + pad('heapMB', 6));
const row = (p) => pad(p.ph, 13) + pad(p.s, 6) + pad(p.fps, 7) + pad(p.fps10, 7) + pad(p.ft?.p95, 7) + pad(p.ft?.p99, 7) + pad(p.ft?.max, 7) + pad(p.lt?.n100, 7) + pad(p.lt?.max, 7) + pad(p.gpu?.p50, 8) + pad(p.tris != null ? (p.tris / 1e6).toFixed(2) : '-', 7) + pad(p.calls, 6) + pad(p.holes?.max, 6) + pad(p.own, 5) + pad(p.nb, 5) + pad(p.far?.end, 7) + pad(p.popsMax, 7) + pad(p.lat ? p.lat.p50 + '/' + p.lat.p95 : '-', 11) + pad(p.px?.black, 8) + pad(p.err, 4) + pad(p.aq, 3) + pad(p.heap, 6);
for (const p of phases) T.push(p.broken ? pad(p.ph, 13) + 'BROKEN ' + p.broken : row(p));
if (all) T.push(row({ ...all, ph: 'ALL (warm)' }));
T.push('');
T.push('release bar:');
for (const c of checks) T.push(`  ${c.ok ? 'ok  ' : 'FAIL'} ${pad(c.name, 46)} ${pad(c.val, 60)} (${c.bar})`);
T.push('');
if (all) {
  T.push('arrivals (ms from arriving: far cover >= 95% / all settled / holes, own at end):');
  for (const [k, v] of arrivals) T.push(`  ${pad(k, 26)} cover95 ${pad(v.cov95, 7)} settled ${pad(v.settled, 7)} holes ${pad(v.holesEnd, 4)} own ${pad(v.ownEnd, 4)}`);
  T.push('worst long tasks: ' + phases.flatMap((p) => (p.lt?.top || []).map((t) => `${p.ph} ${t[0]} ms (${t[1]})`)).sort((a, b) => +b.split(' ')[1] - +a.split(' ')[1]).slice(0, 6).join(' | '));
  T.push('spike causes (ms, all): ' + Object.entries(all.spikes?.causes || {}).map(([k, v]) => k + ' ' + v).join(', '));
  T.push('GPU ms by pass (all): ' + Object.entries(all.gpu?.by || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(', '));
  T.push('missing sections by kind: ' + (Object.entries(all.kinds || {}).map(([k, v]) => `${k} ${v.n} (first: ${v.ex})`).join('; ') || 'none'));
  const x = Object.fromEntries(phases.map((p) => [p.ph, p.x])); T.push('phase extras: ' + JSON.stringify(x).slice(0, 900));
  const mem = phases[phases.length - 1]?.mem; T.push(`memory: JS heap ${all.heap} MB` + (mem ? `, ${JSON.stringify(mem)}` : ''));
}
if (m1) T.push(`Leif's M1 (real, ${m1.n} samples ${m1.ver} until ${m1.last}, ${m1.size} rd ${m1.rd}): fps ${m1.fps}, frame p50 ${m1.p50} ms p95 ${m1.p95} ms, GPU ${m1.gpu} ms, ${(m1.tris / 1e6).toFixed(2)} M tris, ${m1.calls} draws`);
if (m1eq) T.push(`M1-equivalent of this run (estimate): GPU ${m1eq.gpuMs} ms -> ~${m1eq.fps} fps (k ${m1eq.k}: ${m1eq.note})`);
if (errLines.length) { T.push('errors / warnings (service log, first 8):'); for (const e of errLines.slice(0, 8)) T.push('  ' + e.slice(0, 220)); }
if (fails.length) T.push('phase failures: ' + fails.join(' | ').slice(0, 600));
T.push(`report: ${path.join(OUT, 'report.json')}  shots: ${OUT}`);
const text = T.join('\n');
fs.writeFileSync(path.join(OUT, 'report.txt'), text + '\n');
console.log('\n' + text);
if (!REJ) try { fs.appendFileSync(path.join(ROOT, 'bench', 'soak.jsonl'), JSON.stringify({ t: report.t, target: url, quick: QUICK, pass, ver: report.ver, fps: all?.fps, p99: all?.ft?.p99, ltMax: all?.lt?.max, gpu: all?.gpu?.p50, tris: all?.tris, checks: checks.map((c) => [c.name, c.ok ? 1 : 0, c.val]) }) + '\n'); } catch {}
process.exit(all ? (pass || QUICK ? 0 : 1) : 2);
