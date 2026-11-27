// Ways along the roads for caravans: gen.roadRoute(ax, az, bx, bz) (src/plan2d/routes.js) plans the road tiles of
// the corridor between two towns and can take a second or more cold, so it is never called on the game frame:
//   browser: one of the worldgen workers answers { t: 'route' } (src/worker.js; its gen has the plan warm) and
//            src/world.js hands the reply to SERVICES.routeReply
//   server / headless: asked between ticks (a timer), one route at a time
// requestRoute(g, ax, az, bx, bz, done): done(route | null) later, never in the same call.
// ask(g, msg, local, done): the same channel for other worker work (a town's fallen house, townpiece.js).
import { SERVICES } from '../registry.js';

const PENDING = new Map();
let nextId = 1, busy = false;
const QUEUE = [];
SERVICES.routeReply = (m) => { const f = PENDING.get(m.id); if (!f) return; PENDING.delete(m.id); f(m.r || null); };
export function requestRoute(g, ax, az, bx, bz, done) {
  const ws = g.world?.workers;
  if (ws?.length) {
    const id = nextId++; PENDING.set(id, done);
    ws[id % ws.length].postMessage({ t: 'route', id, ax: Math.round(ax), az: Math.round(az), bx: Math.round(bx), bz: Math.round(bz) });
    return id;
  }
  if (typeof g.gen?.roadRoute !== 'function') { setTimeout(() => done(null), 0); return 0; }
  QUEUE.push([g, ax, az, bx, bz, done]); pump();
  return -1;
}
function pump() {
  if (busy || !QUEUE.length) return;
  busy = true;
  setTimeout(() => {
    const [g, ax, az, bx, bz, done, local] = QUEUE.shift();
    let r = null;
    if (local) { try { r = local(); } catch (e) { r = null; } busy = false; done(r || null); pump(); return; }
    try { r = g.gen.roadRoute(ax, az, bx, bz); } catch (e) { r = null; }
    busy = false; done(r && r.pts ? { pts: r.pts, len: r.len } : null); pump();
  }, 0);
}
// any request the worldgen workers answer (msg.t: 'route' | 'townpiece'); local(): the same work done here, between
// ticks, where there are no workers (the server, tests)
export function ask(g, msg, local, done) {
  const ws = g.world?.workers;
  if (ws?.length) { const id = nextId++; PENDING.set(id, done); ws[id % ws.length].postMessage({ ...msg, id }); return id; }
  QUEUE.push([null, 0, 0, 0, 0, done, local]); pump();
  return -1;
}
export const pendingRoutes = () => PENDING.size + QUEUE.length;
