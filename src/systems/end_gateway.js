// End gateways (classic): a bedrock arch round a standing portal column on a Void isle (structgen/realm_end.js, marker
// {t:'gateway'}). Stand in it for a moment and it carries you to a paired outer isle, where its twin waits to bring you
// back. The pair is deterministic from the gateway's position; the twin is built on arrival. Returns true when handled.
import { BY_NAME as B } from '../blocks.js';

const links = new Map();   // "x,z" -> [x,y,z] of the twin (both ways), kept for the session
const key = (x, z) => x + ',' + z;

function gatewayAt(w, x, y, z) {   // the portal column cell the body stands in, with bedrock under the column
  for (const yy of [y, y + 1]) {
    if (w.get(x, yy, z) !== B.void_portal) continue;
    let b = yy; while (w.get(x, b, z) === B.void_portal) b--;
    if (w.get(x, b, z) === B.bedrock) return [x, b + 1, z];
  }
  return null;
}
function twinOf(game, g) {
  const k = key(g[0], g[2]); if (links.has(k)) return links.get(k);
  const h = Math.imul(g[0] * 73856093 ^ g[2] * 19349663, 2654435761) >>> 0, a = (h % 6283) / 1000, d = 500 + (h >>> 8) % 700;
  const tx = Math.round(g[0] + Math.cos(a) * d), tz = Math.round(g[2] + Math.sin(a) * d);
  const isles = game.gen.voidIslesNear(tx - 260, tz - 260, tx + 260, tz + 260, 40).filter(i => i.r >= 8);
  isles.sort((p, q) => Math.hypot(p.x - tx, p.z - tz) - Math.hypot(q.x - tx, q.z - tz));
  const is = isles[0]; if (!is) return null;
  const x = Math.round(is.x), z = Math.round(is.z), top = game.gen._voidTop(x, z);
  if (top < 0) return null;
  const t = [x, top + 1, z]; links.set(k, t); links.set(key(x, z), g); return t;
}
function buildTwin(w, t) {
  const [x, y, z] = t, list = [[x, y - 1, z, B.bedrock]];
  for (const sg of [-1, 1]) for (let q = 0; q <= 3; q++) list.push([x + sg, y - 1 + q, z, B.bedrock]);
  for (let a = -1; a <= 1; a++) list.push([x + a, y + 3, z, B.bedrock]);
  for (let q = 0; q < 3; q++) list.push([x, y + q, z, B.void_portal]);
  w.setMany(list);
}
export function endGatewayTick(game) {
  const p = game.player, w = game.world;
  if (w.dim !== 2 || p.gateCooldown > 0) { if (p.gateCooldown > 0) p.gateCooldown--; return false; }
  const g = gatewayAt(w, Math.floor(p.pos.x), Math.floor(p.pos.y + 0.2), Math.floor(p.pos.z));
  if (!g) { p.gateTime = 0; return false; }
  p.gateTime = (p.gateTime || 0) + 1;
  if (p.gateTime < 30) return true;   // a moment in the beam
  p.gateTime = 0;
  const t = twinOf(game, g); if (!t) return true;
  game.audio?.play('portal');
  w.loadedAt?.(t[0], t[2]);
  buildTwin(w, t);
  p.pos.set(t[0] + 0.5, t[1] + 4, t[2] + 2.5); p.prev?.copy(p.pos); p.vel?.set(0, 0, 0);
  p.gateCooldown = 100;
  return true;
}
