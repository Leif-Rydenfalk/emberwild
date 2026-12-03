// QA streaming-direction test (Leif 2026-11-30: "chunks load in the wrong direction, nothing behind unloads, the current
// chunk gets no resources"). Seed 7, creative, Leif's settings. 6 shots:
//   0 boot: stand at spawn facing +X 10 s
//   1..4 for +X, -X, +Z, -Z: teleport to a fresh spot 3 km from spawn, stand 8 s facing the direction, then sprint-fly
//        (real input: W + sprint, altitude hold) 30 s along it. Screenshot = the view ahead at the end of the flight.
//   5 behind: turn 180 after the -Z flight, stand 5 s: what is behind you.
// Sampled every second (compact rows, see ROW below):
//   under  state of the column under you (0 nothing, 1 requested/queued, 2 data in, 3 ready/drawn)
//   ahead  states of the next 8 columns along the movement axis ("33332100")
//   run    consecutive ready columns ahead (0..20)
//   out    jobs out to workers: total / share whose column is ahead of you (dot with movement > 0)
//   new    columns that became ready this second: ahead / behind
//   cols   near columns held (cols map) / ready (chunks) / held beyond rd+3 (should be 0) / farthest held (blocks)
//   lod    LOD tiles held / ready / held >2 km from you / of those behind you / farthest tile (m)
// Per path column: time it became ready minus time you entered it (lead s; negative = you were there before it was).
//   node stream.mjs <version> <outDir>
import fs from 'fs'; import path from 'path';
const ROOT = '.';
const [V, out, ONLY] = process.argv.slice(2);   // ONLY: optional comma list of px,nx,pz,nz (default all four)
if (!V || !out) { console.error('usage: stream.mjs <version> <outDir>'); process.exit(2); }
const src = fs.readFileSync(path.join(ROOT, 'tools/soak.mjs'), 'utf8');
const a = src.indexOf('function soakLib(QUICK) {'), b = src.indexOf('\n}\n', a);
const lib = `(${src.slice(a, b + 2)})(false);`;
const st = `
if (!window.__st) { const g = window.game, S = window.__soak, W = g.world, now = () => performance.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), frame = () => new Promise((r) => requestAnimationFrame(r));
  const T = window.__st = {};
  T.state = (cx, cz) => { const k = W.key(cx, cz); if (W.chunks.has(k)) return 3; const c = W.cols.get(k); if (!c) return 0; return c.gotData ? 2 : 1; };
  T.readySet = () => new Set(W.chunks.keys ? W.chunks.keys() : []);
  T.sample = (dir, ctx) => {
    const p = g.player, pcx = Math.floor(p.pos.x / 16), pcz = Math.floor(p.pos.z / 16), [ux, uz] = dir;
    const under = T.state(pcx, pcz); let ah = '', run = 0, brk = false;
    for (let k = 1; k <= 20; k++) { const s = T.state(pcx + ux * k, pcz + uz * k); if (k <= 8) ah += s; if (!brk && s === 3) run++; else brk = true; }
    let oN = 0, oA = 0; for (const o of W.out.values()) { const c = W.cols.get(o.k); if (!c) continue; oN++; if ((c.cx - pcx) * ux + (c.cz - pcz) * uz > 0) oA++; }
    const rs = T.readySet(); let nA = 0, nB = 0;
    if (ctx.prev) for (const k of rs) if (!ctx.prev.has(k)) { const c = W.chunks.get(k); if (!c) continue; const d = (c.cx - pcx) * ux + (c.cz - pcz) * uz; if (d > 0) nA++; else if (d < 0) nB++; }
    ctx.prev = rs;
    const rd = W.rd; let beyond = 0, far = 0;
    for (const c of W.cols.values()) { const dx = c.cx - pcx, dz = c.cz - pcz, d2 = dx * dx + dz * dz; if (d2 > (rd + 3) * (rd + 3)) beyond++; far = Math.max(far, d2); }
    const L = g.lod; let lt = 0, lr = 0, l2 = 0, l2b = 0, lf = 0;
    if (L?.tiles) for (const t of L.tiles.values()) { lt++; if (t.ready) lr++; const s = t.size || 0, tx = (t.x ?? 0) + s / 2 - p.pos.x, tz = (t.z ?? 0) + s / 2 - p.pos.z, d = Math.hypot(tx, tz); lf = Math.max(lf, d); if (d > 2000) { l2++; if (tx * ux + tz * uz < 0) l2b++; } }
    // path columns: enter / ready times
    const P = ctx.path; const t = now();
    for (let k = -1; k <= 30; k++) { const cx = pcx + ux * k, cz = pcz + uz * k, kk = cx + ',' + cz; let e = P.get(kk); if (!e) P.set(kk, e = { i: P.size }); if (e.r == null && T.state(cx, cz) === 3) e.r = t; if (k === 0 && e.e == null) e.e = t; }
    return [Math.round((t - ctx.t0) / 1000), Math.round(p.pos.x), Math.round(p.pos.y), Math.round(p.pos.z), ctx.spd, ctx.fps, under, ah, run, oN + '/' + (oN ? Math.round(100 * oA / oN) : '-'), nA + '/' + nB, W.cols.size + '/' + W.chunks.size + '/' + beyond + '/' + Math.round(Math.sqrt(far) * 16), lt + '/' + lr + '/' + l2 + '/' + l2b + '/' + Math.round(lf), W.holes()].join(' ');
  };
  // stand or fly for ms along dir (yaw fixed), one sample a second
  T.go = async (dir, ms, fly, ctx) => {
    const p = g.player, [ux, uz] = dir; p.yaw = Math.atan2(-ux, -uz); p.pitch = -0.1; p.flying = true;
    const t0 = now(); let lt = t0, lx = p.pos.x, lz = p.pos.z, fr = 0;
    while (now() - t0 < ms) {
      if (fly) { let hi = S.top(p.pos.x, p.pos.z) + 14; for (const k of [20, 40, 70, 100]) hi = Math.max(hi, S.top(p.pos.x + ux * k, p.pos.z + uz * k) + 22);
        if (ctx.spd < 4 && now() - t0 > 2500) ctx.climbT = now() + 1500;   // stuck (tree canopy / building the terrain height does not see): climb
        const climb = (ctx.climbT || 0) > now(); if (climb) ctx.climbs = (ctx.climbs || 0) + 1;
        g.forceInput = { forward: 1, sprint: true, jump: climb || p.pos.y < hi - 1, sneak: !climb && p.pos.y > hi + 8 }; p.flying = true; }
      else { g.forceInput = null; p.vel?.set?.(0, 0, 0); }
      p.yaw = Math.atan2(-ux, -uz); await frame(); fr++;
      if (now() - lt >= 1000) { ctx.spd = Math.round(Math.hypot(p.pos.x - lx, p.pos.z - lz) * 1000 / (now() - lt)); ctx.fps = Math.round(fr * 1000 / (now() - lt)); fr = 0; lt = now(); lx = p.pos.x; lz = p.pos.z; ctx.rows.push(T.sample(dir, ctx)); }
    }
    g.forceInput = null; p.vel?.set?.(0, 0, 0);
  };
  T.run = async (name, dir, spot, standMs, flyMs) => {
    const ctx = { rows: [], path: new Map(), t0: now(), spd: 9, fps: 0 }, c = S.begin(name);
    let tp = null; if (spot) { tp = await S.tp(spot[0], spot[1], 30000); g.player.flying = true; g.player.pos.y += 25; ctx.t0 = now(); }
    ctx.rows.push('stand'); await T.go(dir, standMs, false, ctx);
    let lead = null;
    if (flyMs) { ctx.rows.push('fly'); ctx.path = new Map(); ctx.spd = 9; await T.go(dir, flyMs, true, ctx);
      lead = [...ctx.path.values()].filter((e) => e.e != null).map((e) => e.r == null ? 'never' : +((e.e - e.r) / 1000).toFixed(1)); }
    const o = S.end();
    return JSON.stringify({ name, tpMs: tp, rd: W.rd, rdCur: W.rdCur, fps: o.fps, ft: o.ft && [o.ft.p50, o.ft.p95, o.ft.p99], lt: o.lt?.max, ltTop: o.lt?.top?.slice(0, 2), holes: o.holes, own: o.own, errs: (o.errs || []).slice(0, 2),
      climbFrames: ctx.climbs || 0, leadS: lead, rows: ctx.rows }).slice(0, 3990);
  };
}`;
const pre = `${lib}${st}\nconst g = window.game, S = window.__soak, T = window.__st;\nif (!S.home) { const sp = g.player.pos; S.home = [Math.round(sp.x), Math.round(sp.z)]; }\nconst [hx, hz] = S.home;\n`;
const D = { px: [1, 0], nx: [-1, 0], pz: [0, 1], nz: [0, -1] };
const spots = { px: '[hx, hz + 3000]', nx: '[hx, hz - 3000]', pz: '[hx + 3000, hz]', nz: '[hx - 3000, hz]' };
const spec = { seed: 7, mode: 'creative', w: 1440, h: 778, query: '&qa=1', fresh: true, timeout: 600000, format: 'jpeg',
  settings: { rd: 12, fpsCap: 0, scale: 1, clouds: true, bloom: 0.5, adaptive: true },
  shots: [{ name: 'stream-0-boot-faceX', settle: false, wait: 0, after: 0, js: `${pre}return await T.run('boot', [1, 0], null, 10000, 0);` },
    ...Object.keys(D).filter((k) => !ONLY || ONLY.split(',').includes(k)).map((k) => ({ name: `stream-${Object.keys(D).indexOf(k) + 1}-${k}`, settle: false, wait: 0, after: 0, js: `${pre}return await T.run('${k}', ${JSON.stringify(D[k])}, ${spots[k]}, 8000, 30000);` })),
    { name: 'stream-5-behind', settle: false, wait: 0, after: 0, js: `${pre}return await T.run('behind', [0, 1], null, 5000, 0);` }] };
fs.mkdirSync(out, { recursive: true });
const sp = path.join(out, 'spec.json'); fs.writeFileSync(sp, JSON.stringify(spec));
const { warm } = await import(path.join(ROOT, 'tools/ewrender/client.mjs'));
process.env.DEBSHOT_CALLER ||= 'qa-playtest';
process.exit(await warm(sp, out, `https://play.ce-net.com/_iter/${V}/`));
