// QA far-edit test (seed 7, creative): can the player edit / persist blocks at far structures? 6 shots:
//   0 start    find nearest castle (else village) via g.gen.st.near, tp 400 blocks away on the side of home, fly-state, probe @400
//   1 stop300  sprint-fly toward it, stop at 300, probe     2 stop200  same at 200     3 stop100  same at 100, then CONTROL:
//              fly to ~5 blocks, wait for the real column, edit with the real attackOrMine()/use() path (positive control)
//   4 persist  await g.saveWorld(), read IndexedDB 'emberwild'/'chunks' for every recorded edit
//   5 revisit  tp 700 away until the edit columns unload, tp back, re-read world.get at every edit (in-session round trip;
//              a real page reload across shots is not possible in the debshot spec format: there is no reload/url option per shot)
//   node faredit.mjs <version e.g. v0.53.76> <outDir>
// Per-probe fields (key: meaning):
//   d        horizontal distance to the structure when probing        reach   creative reach in blocks (src/main.js:1007, read from code)
//   colReady world.chunks has the ready column at the edit x,z        colHeld  world.cols holds it (sections landed, column maybe not ready)
//   loadAt   world.loadedAt(x,z,y) for the edit cell                  loadMs   ms from probe start until loadedAt turned true (null = not within 6 s)
//   ly,y0    LOD terrain height used before load / real top solid y found after load (null if never loaded)
//   realHit  game.target().hit after aiming the camera at the cell (real raycast, reach-limited): null = out of reach
//   rb,rp    world.get at the break / place cell before and after the REAL attackOrMine(true) / use(true) calls
//   sb,sp    world.get at the break / place cell before and after world.set (the closest API; setMany skips unloaded sections)
//   mod      world.modified.size before/after the edit (an applied edit adds an entry, src/world.js:3011)
//   editMs   world.stats.editMs / editMsMax 1.5 s after the edit (time from edit to the remeshed section landing, src/world.js:2365)
//   lod      game.lod.stats.tiles/built before/after (src/lod.js:164): the far LOD has no edit hook, counters only show if it rebuilt
// persist: per edit  mem = world.modified value, idb = value stored in IndexedDB record (null = no record / index absent)
// revisit: per edit  unloadMs = ms until the column left world.chunks, back = world.get after the return (expected = expected value)
import fs from 'fs'; import path from 'path';
const ROOT = '.';
const [V, out] = process.argv.slice(2);
if (!V || !out) { console.error('usage: faredit.mjs <version> <outDir>'); process.exit(2); }
const src = fs.readFileSync(path.join(ROOT, 'tools/soak.mjs'), 'utf8');
const a = src.indexOf('function soakLib(QUICK) {'), b = src.indexOf('\n}\n', a);
const lib = `(${src.slice(a, b + 2)})(false);`;
const qa = `
if (!window.__qa) { const g = window.game, S = window.__soak, W = g.world, now = () => performance.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), frame = () => new Promise((r) => requestAnimationFrame(r));
  const Q = window.__qa = { E: [], P: [], log: [] };
  const R = (v) => Math.round(v);
  Q.find = () => {
    const [hx, hz] = S.home; let best = null;
    try { const list = g.gen.st.near(W.dim, hx - 3000, hz - 3000, hx + 3000, hz + 3000);
      for (const want of [['castle', 'citadel', 'fortress'], ['settlement', 'village', 'town', 'hamlet', 'city']]) {
        for (const kind of want) { for (const s of list) if ((s.kind || s.type) === kind) { const d = Math.hypot(s.x - hx, s.z - hz); if (d > 450 && (!best || d < best.d)) best = { kind, x: R(s.x), z: R(s.z), d: R(d) }; } if (best) break; }
        if (best) break; }
    } catch (e) { Q.err = String(e.message).slice(0, 100); }
    return best;
  };
  Q.face = () => { const p = g.player; p.yaw = Math.atan2(-(Q.T.x - p.pos.x), -(Q.T.z - p.pos.z)); };
  Q.dist = () => R(Math.hypot(Q.T.x - g.player.pos.x, Q.T.z - g.player.pos.z));
  Q.fly = async (ms, stopAt) => {   // as flight.mjs: W + sprint, jump / sneak to hold ~14-22 blocks over the ground ahead
    const p = g.player; p.flying = true; const t0 = now();
    while (now() - t0 < ms && Q.dist() > stopAt) {
      Q.face(); const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
      let hi = S.top(p.pos.x, p.pos.z) + 14; for (const k of [20, 40, 70, 100]) hi = Math.max(hi, S.top(p.pos.x + dx * k, p.pos.z + dz * k) + 22);
      g.forceInput = { forward: 1, sprint: true, jump: p.pos.y < hi - 1, sneak: p.pos.y > hi + 8 };
      p.flying = true; await frame();
    }
    g.forceInput = null; p.vel?.set?.(0, 0, 0); return R((now() - t0));
  };
  // pitch sign: does a positive game.player.pitch look up?
  Q.pitchSign = async () => { const p = g.player; p.pitch = 0.5; await frame(); await frame(); const v = g.camera.position.clone(); g.camera.getWorldDirection(v); return v.y > 0 ? 1 : -1; };
  Q.aim = async (x, y, z) => { const p = g.player, dx = x - p.pos.x, dz = z - p.pos.z, dy = y - (p.pos.y + p.eye);
    p.yaw = Math.atan2(-dx, -dz); p.pitch = Q.sign * Math.atan2(dy, Math.hypot(dx, dz)); await frame(); await frame();
    return Math.sqrt(dx * dx + dy * dy + dz * dz); };
  Q.topAt = (x, z) => { const t = S.top(x, z) | 0; for (let y = t + 48; y > t - 30; y--) { const id = W.get(x, y, z); if (id > 0 && !(g.constructor && 0)) return y; } return null; };
  Q.hold = () => { const p = g.player; p.inv[p.sel] = null; p.give(1, 64); };
  // one probe at the current distance: i = stop index
  Q.probe = async (i, label, real) => {
    const p = g.player, ex = Q.T.x + 3 * i, ez = Q.T.z, cx = ex >> 4, cz = ez >> 4, r = { l: label, d: Q.dist(), reach: g.player.mode === 'creative' ? 5 : 4.5 };
    const t0 = now(); let ly = S.top(ex, ez) | 0; r.ly = ly;
    r.colReady = !!W.chunks.getN(cx, cz); r.colHeld = !!W.cols.getN(cx, cz); r.loadAt = W.loadedAt(ex, ez, ly);
    while (!W.loadedAt(ex, ez, ly) && now() - t0 < 6000) await sleep(200);
    r.loadMs = W.loadedAt(ex, ez, ly) ? R(now() - t0) : null;
    const y0 = r.loadMs != null ? Q.topAt(ex, ez) : null; r.y0 = y0;
    const yb = y0 ?? ly, yp = yb + 1, pb = [ex, yb, ez], pp = [ex, yp, ez];
    const lodB = g.lod && g.lod.stats ? [g.lod.stats.tiles, g.lod.stats.built] : null, modB = W.modified.size;
    // real path: aim at the cell, ask the real raycast, then the real click handlers
    r.eyeDist = R(await Q.aim(ex + 0.5, yb + 0.5, ez + 0.5)); const tg = g.target(); r.realHit = tg.hit ? [tg.hit.x, tg.hit.y, tg.hit.z] : null;
    r.rb = [W.get(...pb)]; r.rp = [W.get(...pp)]; Q.hold(); g.attackOrMine(true); g.mouse.left = false; g.mining = null; g.use(true);
    r.rb.push(W.get(...pb)); r.rp.push(W.get(...pp));
    // closest API: world.set (break = 0 at the cell, place = stone above it); skipped silently when the section is not loaded
    r.sb = [W.get(...pb)]; r.sp = [W.get(...pp)]; const bb = r.sb[0], bp = r.sp[0];
    W.set(pb[0], pb[1], pb[2], 0, { player: true }); W.set(pp[0], pp[1], pp[2], 1, { player: true });
    r.sb.push(W.get(...pb)); r.sp.push(W.get(...pp));
    await sleep(1500); r.editMs = [R(W.stats.editMs || 0), R(W.stats.editMsMax || 0)];
    r.mod = [modB, W.modified.size]; if (lodB && g.lod.stats) r.lod = [lodB, [g.lod.stats.tiles, g.lod.stats.built]];
    r.applied = r.sb[1] === 0 && r.sp[1] === 1 && bb !== -1;
    Q.E.push({ i, applied: r.applied, e: [[pb[0], pb[1], pb[2], 0], [pp[0], pp[1], pp[2], 1]], from: label });
    return r;
  };
  Q.out = (o) => { let s = JSON.stringify(o); if (s.length > 3900) s = s.slice(0, 3900); return s; };
}`;
const start = `${lib}${qa}
const g = window.game, S = window.__soak, Q = window.__qa, W = g.world;
if (!S.home) { const sp = g.player.pos; S.home = [Math.round(sp.x), Math.round(sp.z), g.player.yaw]; }
S.begin('start'); Q.T = Q.find(); if (!Q.T) return 'no target ' + (Q.err || '');
const [hx, hz] = S.home; let ux = hx - Q.T.x, uz = hz - Q.T.z; const L = Math.hypot(ux, uz) || 1; ux /= L; uz /= L;
const sx = Math.round(Q.T.x + ux * 400), sz = Math.round(Q.T.z + uz * 400);
const tpMs = await S.tp(sx, sz, 30000); g.player.flying = true; g.player.pos.y += 28; Q.face(); Q.sign = await Q.pitchSign(); g.player.pitch = -0.06;
const r = await Q.probe(0, 'd400');
return Q.out({ target: Q.T, tpMs, pitchSign: Q.sign, mode: g.player.mode, r });`;
const seg = (i, stop) => `const g = window.game, S = window.__soak, Q = window.__qa, W = g.world; if (!Q || !Q.T) return 'no target';
const flyMs = await Q.fly(40000, ${stop}); Q.face(); g.player.pitch = -0.06;
const r = await Q.probe(${i}, 'd${stop}');
${i === 3 ? `// positive control: fly in to the edit, wait for the real column, edit with the real click path from 3 blocks away
const E = Q.E[Q.E.length - 1], ex = Q.T.x + 3 * 3 + 6, ez = Q.T.z; const keepT = Q.T; Q.T = { x: ex, z: ez };
const ctl = { fromD: Q.dist() }; ctl.flyMs = await Q.fly(30000, 5); const t0 = performance.now(); const cx = ex >> 4, cz = ez >> 4;
while (!W.loadedAt(ex, ez, S.top(ex, ez) | 0) && performance.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 200));
ctl.loadMs = Math.round(performance.now() - t0); ctl.ready = !!W.chunks.getN(cx, cz);
const y0 = Q.topAt(ex, ez); ctl.y0 = y0;
if (y0 != null) { const p = g.player; p.frozen = false; p.pos.set(ex + 2.5, y0 + 3, ez + 0.5); p.prev.copy(p.pos); p.vel.set(0, 0, 0); p.flying = true;
  const A = [ex, y0, ez], B = [ex + 1, y0, ez], P = [ex + 1, y0 + 1, ez]; Q.hold();
  ctl.eyeDist = Math.round((await Q.aim(ex + 0.5, y0 + 0.5, ez + 0.5)) * 10) / 10; const t1 = g.target(); ctl.hitA = t1.hit ? [t1.hit.x, t1.hit.y, t1.hit.z] : null;
  ctl.a0 = W.get(...A); g.attackOrMine(true); g.mouse.left = false; g.mining = null; await new Promise((r) => setTimeout(r, 300)); ctl.a1 = W.get(...A);
  await Q.aim(B[0] + 0.5, B[1] + 1, B[2] + 0.5); const t2 = g.target(); ctl.hitB = t2.hit ? [t2.hit.x, t2.hit.y, t2.hit.z, t2.hit.n] : null;
  ctl.p0 = W.get(...P); g.use(true); await new Promise((r) => setTimeout(r, 300)); ctl.p1 = W.get(...P);
  await new Promise((r) => setTimeout(r, 1500)); ctl.editMs = [Math.round(W.stats.editMs || 0), Math.round(W.stats.editMsMax || 0)];
  Q.E.push({ i: 9, applied: ctl.a1 === 0 && ctl.p1 > 0, e: [[A[0], A[1], A[2], 0], [P[0], P[1], P[2], ctl.p1 > 0 ? ctl.p1 : 1]], from: 'real-click' }); }
Q.T = keepT; r.ctl = ctl;` : ''}
return Q.out({ flyMs, r });`;
const persist = `const g = window.game, S = window.__soak, Q = window.__qa, W = g.world; if (!Q) return 'no qa';
const o = { name: g.meta && g.meta.name, dim: W.dim, edits: Q.E.length }; let t0 = performance.now();
try { await Promise.race([g.saveWorld(), new Promise((_, rj) => setTimeout(() => rj(new Error('save timeout 25s')), 25000))]); o.saveMs = Math.round(performance.now() - t0); } catch (e) { o.saveErr = String(e.message).slice(0, 80); }
const idb = await new Promise((res) => { const r = indexedDB.open('emberwild'); r.onerror = () => res(null); r.onsuccess = () => res(r.result); });
const rows = [];
for (const E of Q.E) for (const [x, y, z, v] of E.e) {
  const mk = W.dim + '|' + (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4), li = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8), m = W.modified.get(mk);
  let st = null;
  if (idb) st = await new Promise((res) => { const q = idb.transaction('chunks').objectStore('chunks').get(o.name + '|' + mk); q.onerror = () => res('err'); q.onsuccess = () => { const rec = q.result; if (!rec) return res(null); const k = Array.from(rec.i || []).indexOf(li); res(k < 0 ? null : rec.b[k]); }; });
  rows.push([E.from, E.applied ? 'ap' : 'no', x, y, z, 'exp', v, 'mem', m instanceof Map && m.has(li) ? m.get(li) : null, 'idb', st]);
}
o.rows = rows; o.modifiedSecs = W.modified.size; o.saveDirty = g.saveDirty;
return Q.out(o);`;
const revisit = `const g = window.game, S = window.__soak, Q = window.__qa, W = g.world; if (!Q) return 'no qa'; S.begin('revisit');
const live = Q.E.filter((E) => E.applied); if (!live.length) return Q.out({ note: 'no applied edit to revisit', E: Q.E.map((E) => [E.from, E.applied]) });
const [x0, , z0] = live[live.length - 1].e[0]; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const o = {};
const col = (x, z) => !!W.chunks.getN(x >> 4, z >> 4) || !!W.cols.getN(x >> 4, z >> 4);
o.tpAwayMs = await S.tp(x0 + 700, z0, 25000); let t0 = performance.now(); while (live.some((E) => col(E.e[0][0], E.e[0][2])) && performance.now() - t0 < 12000) await sleep(250);
o.unloadMs = live.some((E) => col(E.e[0][0], E.e[0][2])) ? null : Math.round(performance.now() - t0);
o.unloadedNow = live.map((E) => !col(E.e[0][0], E.e[0][2]));
o.tpBackMs = await S.tp(x0, z0, 25000); t0 = performance.now(); while (!live.every((E) => W.loadedAt(E.e[0][0], E.e[0][2], E.e[0][1])) && performance.now() - t0 < 15000) await sleep(250);
o.reloadMs = Math.round(performance.now() - t0);
o.rows = []; for (const E of Q.E) for (const [x, y, z, v] of E.e) o.rows.push([E.from, E.applied ? 'ap' : 'no', x, y, z, 'exp', v, 'back', W.get(x, y, z)]);
g.player.flying = true; g.player.pos.y += 6; g.player.pitch = -0.4; await sleep(1500);
return Q.out(o);`;
const spec = { seed: 7, mode: 'creative', w: 1440, h: 778, query: '&qa=1', fresh: true, timeout: 600000, format: 'jpeg',
  settings: { rd: 12, fpsCap: 0, scale: 1, clouds: true, bloom: 0.5, adaptive: true },
  shots: [{ name: 'fe-0-d400', settle: false, wait: 0, after: 0, js: start },
    { name: 'fe-1-d300', settle: false, wait: 0, after: 0, js: seg(1, 300) },
    { name: 'fe-2-d200', settle: false, wait: 0, after: 0, js: seg(2, 200) },
    { name: 'fe-3-d100-control', settle: false, wait: 0, after: 0, js: seg(3, 100) },
    { name: 'fe-4-persist', settle: false, wait: 0, after: 0, js: persist },
    { name: 'fe-5-revisit', settle: false, wait: 0, after: 0, js: revisit }] };
fs.mkdirSync(out, { recursive: true });
const sp = path.join(out, 'spec.json'); fs.writeFileSync(sp, JSON.stringify(spec));
const { warm } = await import(path.join(ROOT, 'tools/ewrender/client.mjs'));
process.env.DEBSHOT_CALLER ||= 'qa-playtest';
process.exit(await warm(sp, out, `https://play.ce-net.com/_iter/${V}/`));
