// QA flight: fly like Leif (creative flight, sprint, real player physics via game.forceInput) from ~1.2 km straight at a
// castle / village, or 1.2 km through a forest, 6 shots: start view, 4 x 12 s of flight, arrival.
//   node flight.mjs <castle|village|forest> <version e.g. v0.53.76> <outDir>
// Reuses tools/soak.mjs's in-page collector (frames, long tasks, spike causes, holes, tris, calls, heap).
import fs from 'fs'; import path from 'path';
const ROOT = '.';
const [scen = 'castle', V, out] = process.argv.slice(2);
if (!V || !out) { console.error('usage: flight.mjs <castle|village|forest> <version> <outDir>'); process.exit(2); }
const src = fs.readFileSync(path.join(ROOT, 'tools/soak.mjs'), 'utf8');
const a = src.indexOf('function soakLib(QUICK) {'), b = src.indexOf('\n}\n', a);
const lib = `(${src.slice(a, b + 2)})(false);`;
const SEG = 12000;
const qa = `
if (!window.__qa) { const g = window.game, S = window.__soak, W = g.world, now = () => performance.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), frame = () => new Promise((r) => requestAnimationFrame(r));
  const Q = window.__qa = { scen: ${JSON.stringify(scen)}, blocked: [], log: [] };
  Q.find = () => {
    const [hx, hz] = S.home; let best = null;
    if (Q.scen === 'forest') return { kind: 'forest', x: 1531, z: 23 };
    const want = Q.scen === 'castle' ? ['castle', 'citadel', 'fortress'] : ['settlement', 'village', 'town', 'hamlet', 'city'];
    try { const list = g.gen.st.near(W.dim, hx - 3000, hz - 3000, hx + 3000, hz + 3000); Q.kinds = {};
      for (const s of list) { const k = s.kind || s.type; Q.kinds[k] = (Q.kinds[k] || 0) + 1; }
      for (const kind of want) { for (const s of list) if ((s.kind || s.type) === kind) { const d = Math.hypot(s.x - hx, s.z - hz); if (d > 150 && (!best || d < best.d)) best = { kind, x: Math.round(s.x), z: Math.round(s.z), d: Math.round(d) }; } if (best) break; }
    } catch (e) { Q.err = String(e.message).slice(0, 100); }
    return best || (Q.scen === 'castle' ? { kind: 'castle?', x: 820, z: 256 } : null);
  };
  Q.face = () => { const p = g.player, T = Q.T; p.yaw = Math.atan2(-(T.x - p.pos.x), -(T.z - p.pos.z)); };
  Q.dist = () => Math.round(Math.hypot(Q.T.x - g.player.pos.x, Q.T.z - g.player.pos.z));
  // real flight: W + sprint held, jump / sneak to hold ~28 blocks over the ground ahead; yaw steered at the target
  Q.fly = async (ms, stopAt) => {
    const p = g.player; p.flying = true; const t0 = now(); let lt = t0, lx = p.pos.x, lz = p.pos.z, d = 0, sprintF = 0, n = 0;
    while (now() - t0 < ms && (!stopAt || Q.dist() > stopAt)) {
      if (Q.scen === 'forest') {} else Q.face();
      const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
      let hi = S.top(p.pos.x, p.pos.z) + 14; for (const k of [20, 40, 70, 100]) hi = Math.max(hi, S.top(p.pos.x + dx * k, p.pos.z + dz * k) + 22); const want = hi;
      g.forceInput = { forward: 1, sprint: true, jump: p.pos.y < want - 1, sneak: p.pos.y > want + 8 };
      p.flying = true; await frame(); n++; if (p.sprint) sprintF++;
      if (now() - lt > 1000) { const m = Math.hypot(p.pos.x - lx, p.pos.z - lz); d += m; if (m < 4) Q.blocked.push([Math.round(p.pos.x), Math.round(p.pos.y), Math.round(p.pos.z), +m.toFixed(1), Math.round((now() - lt))]); lt = now(); lx = p.pos.x; lz = p.pos.z; }
    }
    g.forceInput = null; p.vel?.set?.(0, 0, 0);
    return { flown: Math.round(d + Math.hypot(p.pos.x - lx, p.pos.z - lz)), s: +((now() - t0) / 1000).toFixed(1), sprintShare: +(sprintF / Math.max(1, n)).toFixed(2), left: Q.dist(), pos: [Math.round(p.pos.x), Math.round(p.pos.y), Math.round(p.pos.z)] };
  };
  Q.seg = async (name, ms, stopAt) => { const c = S.begin(name); c.x = await Q.fly(ms, stopAt); g.player.pitch = -0.1; const o = S.end(); o.x.blocked = Q.blocked.splice(0); return o; };
}`;
const start = `${lib}${qa}
const g = window.game, S = window.__soak, Q = window.__qa;
if (!S.home) { const sp = g.player.pos; S.home = [Math.round(sp.x), Math.round(sp.z), g.player.yaw]; }
const c = S.begin('start'); Q.T = Q.find(); c.x.target = Q.T; c.x.kinds = Q.kinds && { castle: Q.kinds.castle, citadel: Q.kinds.citadel, village: Q.kinds.village, settlement: Q.kinds.settlement }; c.x.err = Q.err;
if (Q.T) { const [hx, hz] = S.home; let ux = hx - Q.T.x, uz = hz - Q.T.z; const L = Math.hypot(ux, uz) || 1; ux /= L; uz /= L;
  const sx = Math.round(Q.T.x + ux * 1200), sz = Math.round(Q.T.z + uz * 1200);
  if (Q.scen === 'forest') { Q.T = { x: Q.T.x + 1200, z: Q.T.z }; }
  c.x.start = [sx, sz]; c.x.tpMs = await S.tp(Q.scen === 'forest' ? 1531 - 100 : sx, Q.scen === 'forest' ? 23 : sz, 30000);
  g.player.flying = true; g.player.pos.y += 28; Q.face(); g.player.pitch = -0.06; c.x.dist0 = Q.dist();
  await S.stand(12000, 'start'); }
S.warmEnd = performance.now();
const o = S.end(); o.x.heapMB = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null; return S.result(o);`;
const seg = (i) => `const Q = window.__qa; if (!Q || !Q.T) return 'no target'; return window.__soak.result(await Q.seg('fly${i}', ${SEG}));`;
const arrive = `const g = window.game, S = window.__soak, Q = window.__qa; if (!Q || !Q.T) return 'no target';
const o1 = await Q.seg('final', 40000, ${scen === 'forest' ? 0 : 70});
const c = S.begin('arrive'); Q.face(); g.player.pitch = ${scen === 'forest' ? -0.25 : -0.12}; g.player.vel?.set?.(0, 0, 0); await S.stand(8000, 'arrive');
// menus: inventory open / close latency (two frames after the call)
const fr = () => new Promise((r) => requestAnimationFrame(r)); const ui = g.ui || {}; const t0 = performance.now(); let inv = null;
try { (ui.openInventory || ui.toggleInventory)?.call(ui); await fr(); await fr(); inv = Math.round(performance.now() - t0); (ui.closeAll || ui.close || ui.closeScreen)?.call(ui); await fr(); } catch (e) { inv = 'err ' + e.message.slice(0, 60); }
c.x.invOpenMs = inv; const o = S.end(); const all = S.sum((pi, t) => t >= S.warmEnd, 'all');
return S.result({ final: { flown: o1.x.flown, left: o1.x.left, s: o1.s, fps: o1.fps, ft: o1.ft, blocked: o1.x.blocked }, ph: o, all });`;
const spec = { seed: 7, mode: 'creative', w: 1440, h: 778, query: '&qa=1', fresh: true, timeout: 600000, format: 'jpeg',
  settings: { rd: 12, fpsCap: 0, scale: 1, clouds: true, bloom: 0.5, adaptive: true },
  shots: [{ name: `${scen}-0-start`, settle: false, wait: 0, after: 0, js: start },
    ...[1, 2, 3, 4].map((i) => ({ name: `${scen}-${i}-fly${i * 12}s`, settle: false, wait: 0, after: 0, js: seg(i) })),
    { name: `${scen}-5-arrive`, settle: false, wait: 0, after: 0, js: arrive }] };
fs.mkdirSync(out, { recursive: true });
const sp = path.join(out, 'spec.json'); fs.writeFileSync(sp, JSON.stringify(spec));
const { warm } = await import(path.join(ROOT, 'tools/ewrender/client.mjs'));
process.env.DEBSHOT_CALLER ||= 'qa-playtest';
process.exit(await warm(sp, out, `https://play.ce-net.com/_iter/${V}/`));
