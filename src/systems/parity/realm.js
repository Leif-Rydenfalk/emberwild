// Realm progression: the soul anchor (charge with sunshard, respawn in the Ember Realm, bursts anywhere else),
// the Hollow Warden rematch (four void crystals on the exit portal's rim) and rift gateways to the outer isles
// (one per Warden kill, up to 20, each leading to a far isle with a gateway back).
import * as BAL from '../../balance.js';
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system } from '../../registry.js';
import { shaped } from '../../recipes.js';

// ---------------------------------------------------------------- soul anchor
export const ANCHOR_MAX = 4;
export const anchorCharge = id => (id === B.soul_anchor ? 0 : BLOCKS[id]?.anchorCharge ?? -1);
export const anchorId = c => (c <= 0 ? B.soul_anchor : B['soul_anchor_' + Math.min(ANCHOR_MAX, c)]);
export function useAnchor({ x, y, z, game: g, stack }) {
  const w = g.world, p = g.player, c = anchorCharge(w.get(x, y, z));
  if (c < 0) return false;
  if (stack?.id === B.sunshard && c < ANCHOR_MAX) {
    w.set(x, y, z, anchorId(c + 1)); p.consumeHeld(1); g.audio?.play?.('ignite');
    if (p.spawn?.anchor && p.spawn.anchor.join() === [x, y, z].join()) p.spawn.charges = c + 1;
    return true;
  }
  if (c === 0) return false;
  if (w.dim !== 1) {   // anywhere but the Ember Realm the anchor bursts
    w.set(x, y, z, 0); g.entities.explode(x + 0.5, y + 0.5, z + 0.5, 5); return true;
  }
  if (!(p.spawn?.anchor && p.spawn.anchor.join() === [x, y, z].join())) { p.spawn = { anchor: [x, y, z], charges: c }; g.audio?.play?.('click'); g.ui?.toast?.('…'); }
  return true;
}
// where a respawn lands: beside the anchor; one charge is spent (the block catches up once it is loaded)
export function anchorPoint(g, sp) {
  sp.charges--; g._anchorSpent = (g._anchorSpent || 0) + 1;
  const [ax, ay, az] = sp.anchor, w = g.world;
  const free = (x, y, z) => { const a = w.get(x, y, z), b = w.get(x, y + 1, z), c = w.get(x, y - 1, z); return a >= 0 && !BLOCKS[Math.max(0, a)].solid && !BLOCKS[Math.max(0, b)].solid && BLOCKS[Math.max(0, c)]?.solid; };
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) for (const dy of [0, -1, 1]) if (free(ax + dx, ay + dy, az + dz)) return [ax + dx + 0.5, ay + dy, az + dz + 0.5];
  return [ax + 0.5, ay + 1, az + 0.5];
}
function settleAnchor(g) {   // spend the charges used by respawns on the block itself
  const sp = g.player?.spawn; if (!g._anchorSpent || !sp?.anchor || g.world.dim !== 1) return;
  const [x, y, z] = sp.anchor, id = g.world.get(x, y, z); if (id < 0) return;
  const c = anchorCharge(id);
  if (c < 0) { g.player.spawn = null; g._anchorSpent = 0; return; }   // the anchor is gone
  g.world.set(x, y, z, anchorId(Math.max(0, c - g._anchorSpent))); g._anchorSpent = 0;
}

// ---------------------------------------------------------------- Warden rematch
export function exitPortalY(g) {
  for (let y = 140; y > 0; y--) if (g.world.get(0, y, 0) === B.void_portal) return y;
  return null;
}
export const RIM = [[2, 0], [-2, 0], [0, 2], [0, -2]];
export function tryRematch(g) {
  if (g.world.dim !== 2 || !g.flags?.bossDead) return false;
  const py = exitPortalY(g); if (py === null) return false;
  if (!RIM.every(([dx, dz]) => g.world.get(dx, py + 1, dz) === B.void_crystal)) return false;
  const list = RIM.map(([dx, dz]) => [dx, py + 1, dz, 0]);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) list.push([dx, py, dz, B.obsidian]);   // the portal closes
  for (let k = 0; k < 8; k++) {   // the spire crystals come back
    const a = k / 8 * Math.PI * 2, px = Math.round(Math.cos(a) * 42), pz = Math.round(Math.sin(a) * 42), ph = 80 + (k * 37 % 5) * 5;
    if (g.world.get(px, ph + 1, pz) === 0) list.push([px, ph + 1, pz, B.void_crystal]);
  }
  g.world.setMany(list);
  for (const [dx, dz] of RIM) g.particles?.burst?.(dx + 0.5, py + 1.5, dz + 0.5, 0xc070ff, 20);
  g.flags.bossDead = false; g.flags.rematches = (g.flags.rematches || 0) + 1;
  g.audio?.play?.('boss');
  return true;
}

// ---------------------------------------------------------------- rift gateways
export const GATEWAY = BAL.PARITY.GATEWAY;   // classic numbers live in src/balance.js
export function gatewaySpot(i) { const a = (i * 18 + 9) * Math.PI / 180; return [Math.round(Math.cos(a) * GATEWAY.ring), GATEWAY.y, Math.round(Math.sin(a) * GATEWAY.ring)]; }
function buildGateway(g, x, y, z) {
  const list = [[x, y, z, B.rift_gateway]];
  for (const dy of [-1, 1]) list.push([x, y + dy, z, B.riftstone ?? B.obsidian]);
  g.world.setMany(list);
}
export function onWardenDead(g) {
  if (g.world.dim !== 2) return;
  const n = g.flags.gateways || 0; if (n >= GATEWAY.count) return;
  const [x, y, z] = gatewaySpot(n); g.flags.gateways = n + 1;
  buildGateway(g, x, y, z);
  if (!g.flags.eggGiven && B.void_egg !== undefined) { g.flags.eggGiven = true; const py = exitPortalY(g); if (py !== null) g.world.set(0, py + 2, 0, B.void_egg); }
}
// a far isle in the gateway's direction (from the realm's own isle layout)
export function farIsle(g, x, z) {
  const l = Math.hypot(x, z) || 1, tx = x / l * GATEWAY.far, tz = z / l * GATEWAY.far;
  const isles = g.gen?.voidIslesNear?.(tx - 160, tz - 160, tx + 160, tz + 160, 0)?.filter(i => !i.main) || [];
  isles.sort((a, b) => Math.hypot(a.x - tx, a.z - tz) - Math.hypot(b.x - tx, b.z - tz));
  const i = isles[0];
  return i ? [Math.round(i.x), Math.round(i.y), Math.round(i.z)] : [Math.round(tx), 70, Math.round(tz)];
}
function enterGateway(g, x, y, z) {
  const p = g.player, far = Math.hypot(x, z) > GATEWAY.ring * 2;
  const to = far ? (() => { const n = Math.max(0, (g.flags.gateways || 1) - 1); let best = gatewaySpot(0), bd = 1e9; for (let i = 0; i <= n; i++) { const s = gatewaySpot(i), d = Math.hypot(s[0] - x / GATEWAY.far * GATEWAY.ring, s[2] - z / GATEWAY.far * GATEWAY.ring); if (d < bd) { bd = d; best = s; } } return [best[0] + 2, best[1], best[2]]; })() : farIsle(g, x, z);
  p.pos.set(to[0] + 0.5, to[1] + 8, to[2] + 0.5); p.prev?.copy?.(p.pos); p.vel.set(0, 0, 0); p.fallStart = null;
  p.frozen = true; g.surfaceDrop = true; g._gatewayLand = { far: !far, from: [x, y, z] };
  g.audio?.play?.('travel');
}
function settleGateway(g) {   // after the far side loaded: stand on ground, and leave a gateway back
  const L = g._gatewayLand, p = g.player; if (!L || p.frozen) return;
  g._gatewayLand = null;
  const x = Math.floor(p.pos.x), z = Math.floor(p.pos.z), t = g.world.top(x, z, Math.floor(p.pos.y) + 16);
  if (!(t > -1e9) || t < 1) { const list = []; for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) list.push([x + dx, 69, z + dz, B.obsidian]); g.world.setMany(list); p.pos.y = 70; p.prev?.copy?.(p.pos); }
  if (L.far) { const bx = x + 3, bz = z, by = Math.floor(p.pos.y) + 1; if (g.world.get(bx, by, bz) !== B.rift_gateway) buildGateway(g, bx, by, bz); }
  g._gatewayCd = 60;
}

// ---------------------------------------------------------------- install
if (B.soul_anchor !== undefined) for (const id of [B.soul_anchor, 302, 303, 304, 305]) if (BLOCKS[id]) BLOCKS[id].onUse = useAnchor;
if (B.void_crystal !== undefined && B.wail_tear !== undefined) shaped(['GGG', 'GEG', 'GTG'], { G: B.glass, E: B.void_eye, T: B.wail_tear }, B.void_crystal, 1, 'parity');
if (B.soul_anchor !== undefined) shaped(['WWW', 'SSS', 'WWW'], { W: B.weeping_obsidian ?? B.obsidian, S: B.sunshard }, B.soul_anchor, 1, 'parity');
let installed = null;
system({
  name: 'parity_realm',
  tick(g) {
    if (installed !== g) { installed = g; g.anchorPoint = sp => anchorPoint(g, sp); g.events?.on?.('kill', e => { if (e?.def?.boss && e.type === 'hollow_warden') onWardenDead(g); }); }
    if (g.ticks % 10 === 0) settleAnchor(g);
    settleGateway(g);
    const p = g.player;
    if (g._gatewayCd > 0) g._gatewayCd--;
    else if (p && !p.dead && !p.frozen && g.world.dim === 2) {
      for (const dy of [0.2, 1.2]) { const x = Math.floor(p.pos.x), y = Math.floor(p.pos.y + dy), z = Math.floor(p.pos.z); if (g.world.get(x, y, z) === B.rift_gateway) { g._gatewayCd = 60; enterGateway(g, x, y, z); break; } }
    }
  },
  onNeighbor(g, x, y, z, old, b, side) { if (!side && b === B.void_crystal && g.world.dim === 2) tryRematch(g); },
});
export { ITEMS };
