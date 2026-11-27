// Block mechanics: falling blocks as entities (they hurt what they land on, break onto torches and slabs),
// anvil wear (use and fall), iron doors that open only by power, gel bounce and honey stick, crawl/swim pose.
import * as BAL from '../../balance.js';
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, HOOKS } from '../../registry.js';
import { boxFree } from '../../physics.js';
import { orientedId, facingOf, baseOf } from '../../orient.js';

// ---------------------------------------------------------------- falling blocks
export const FALLING = [];
export const ANVIL = BAL.PARITY.ANVIL;   // classic numbers live in src/balance.js   // classic: 2 per block fallen up to 40; 5% + 5%/block; 12% per use
const fallThrough = b => b === 0 || (b > 0 && (BLOCKS[b].liquid || BLOCKS[b].replaceable || BLOCKS[b].shape === 'none'));
const isAnvil = id => /anvil$/.test(BLOCKS[baseOf(id)]?.name || '');
// the next wear step of an anvil (keeps its facing); 0 when it breaks apart
export function wornAnvil(id) {
  const n = BLOCKS[baseOf(id)]?.name, next = n === 'anvil' ? B.chipped_anvil : n === 'chipped_anvil' ? B.damaged_anvil : 0;
  return next ? orientedId(next, facingOf(id)) : 0;
}

export function startFalls(g) {
  const w = g.world, now = g.ticks, keep = [];
  for (const q of g.fallQueue) {
    if (q[3] > now) { keep.push(q); continue; }
    const [x, y, z] = q, id = w.get(x, y, z);
    if (id <= 0 || !BLOCKS[id].gravity) continue;
    if (!fallThrough(w.get(x, y - 1, z))) continue;   // supported (an unloaded section below is -1: waits)
    w.set(x, y, z, 0);
    const f = { id, x: x + 0.5, y, z: z + 0.5, vy: 0, y0: y, age: 0, mesh: null };
    if (g.itemMesh && g.entities?.group) { f.mesh = g.itemMesh(baseOf(id)); f.mesh.scale.setScalar(0.98); f.mesh.position.set(f.x, y + 0.5, f.z); g.entities.group.add(f.mesh); }
    FALLING.push(f);
  }
  g.fallQueue = keep;
}
function land(g, f, cy) {
  const w = g.world, x = Math.floor(f.x), z = Math.floor(f.z), d = BLOCKS[f.id], dist = f.y0 - cy;
  if (f.mesh) f.mesh.parent?.remove(f.mesh);
  FALLING.splice(FALLING.indexOf(f), 1);
  // things in the landing cell are hit (anvils hurt; dripstone-like spikes too)
  const hurt = d.fallHurt ?? (isAnvil(f.id) ? ANVIL.perBlock : 0);
  if (hurt && dist > 0) {
    const dmg = Math.min(d.fallMax ?? ANVIL.max, Math.ceil(dist * hurt)), p = g.player;
    if (p && !p.dead && Math.abs(p.pos.x - f.x) < 0.8 && Math.abs(p.pos.z - f.z) < 0.8 && p.pos.y < cy + 1 && p.pos.y + p.h > cy) p.hurt(dmg, 'anvil');
    for (const e of g.entities?.list || []) if (!e.dead && Math.abs(e.pos.x - f.x) < 0.5 + e.w / 2 && Math.abs(e.pos.z - f.z) < 0.5 + e.w / 2 && e.pos.y < cy + 1 && e.pos.y + e.h > cy) g.entities.damage(e, dmg, null, 0);
  }
  if (f.shatter) { if (d.drop) g.entities?.dropItem?.(baseOf(d.drop), 1, f.x, cy + 0.5, f.z); g.audio?.play?.('glass'); return; }   // pointed things break where they land
  let id = f.id;
  if (isAnvil(id) && dist > 0 && Math.random() < ANVIL.landWear + ANVIL.landWear * dist) id = wornAnvil(id);
  if (!id) { g.audio?.play?.('anvil_break'); return; }
  const cur = w.get(x, cy, z);
  if (fallThrough(cur)) { w.set(x, cy, z, id); g.audio?.place?.(BLOCKS[id].sound); }
  else if (d.drop) g.entities?.dropItem?.(baseOf(d.drop), 1, f.x, cy + 0.5, f.z);   // onto a torch, slab or plant: it breaks into its item
}
export function tickFalling(g) {
  startFalls(g);
  const w = g.world;
  for (const f of [...FALLING]) {
    f.age++;
    f.vy = (f.vy - 0.04) * 0.98;
    const ny = f.y + f.vy, x = Math.floor(f.x), z = Math.floor(f.z);
    let stop = null;
    for (let cy = Math.floor(f.y) - 1; cy >= Math.floor(ny); cy--) { const b = w.get(x, cy, z); if (b < 0) { stop = Math.floor(f.y); break; } if (!fallThrough(b) && BLOCKS[b].solid !== false) { stop = cy + 1; break; } if (!fallThrough(b)) { stop = cy; break; } }
    if (stop !== null || f.age > 2400) { land(g, f, stop ?? Math.floor(f.y)); continue; }
    f.y = ny;
    if (f.mesh) f.mesh.position.set(f.x, f.y + 0.5, f.z);
  }
}

// ---------------------------------------------------------------- anvil use wear
function onAnvilUsed(g) {
  const a = g._lastAnvil; if (!a || g.player?.mode === 'creative') return;
  const id = g.world.get(a[0], a[1], a[2]); if (!isAnvil(id)) return;
  if (Math.random() < ANVIL.useWear) { const nx = wornAnvil(id); g.world.set(a[0], a[1], a[2], nx); g.audio?.play?.(nx ? 'anvil' : 'anvil_break'); if (!nx) g.ui?.close?.(); }
}

// ---------------------------------------------------------------- gel bounce, honey stick, crawl/swim pose
const under = (p, w) => BLOCKS[Math.max(0, w.get(p.pos.x, p.pos.y - 0.2, p.pos.z))];
export function poseHook(p, input) {
  const w = p.game.world;
  // gel bounces you back up with the speed you hit it with (unless sneaking)
  const u = p.onGround ? under(p, w) : null;
  if (p._fs != null && p.fallStart === null && u?.bounce && !input.sneak) { const h = p._fs - p.pos.y; if (h > 0.5) { p.vel.y = Math.sqrt(2 * 0.08 * h) * (u.bounce || 0.8) + 0.05; p.onGround = false; } }
  // honey on a wall: slide down slowly, no fall damage
  if (!p.onGround && p.vel.y < -0.05) for (const [ox, oz] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) { const b = BLOCKS[Math.max(0, w.get(p.pos.x + ox, p.pos.y + 0.5, p.pos.z + oz))]; if (b?.name === 'honey_block') { p.vel.y = -0.05; p.fallStart = null; break; } }
  p._fs = p.fallStart;
  // pose: swimming (sprint with the head under water) and crawling (no room to stand) use a 0.6-high box
  if (!p.flying && p.mode !== 'spectator') {
    const fits = h => boxFree(w, p.pos.x - 0.3, p.pos.y + 0.001, p.pos.z - 0.3, p.pos.x + 0.3, p.pos.y + h, p.pos.z + 0.3);
    const swim = p.headInWater && p.sprint;
    const want = swim || !fits(1.8) ? 'crawl' : null;
    if (want && fits(0.6)) { p.pose = 'crawl'; p.h = 0.6; }
    else if (p.pose && fits(1.8)) { p.pose = null; p.h = 1.8; }
    if (p.pose && swim) { const cp = Math.cos(p.pitch || 0); p.vel.x += -Math.sin(p.yaw) * cp * 0.012; p.vel.z += -Math.cos(p.yaw) * cp * 0.012; p.vel.y += Math.sin(p.pitch || 0) * 0.02; }
    if (p.pose && !swim) p.sprint = false;
  }
  return undefined;
}
HOOKS.playerMove.push(poseHook);
// gel takes the fall
HOOKS.playerHurt.push((p, amount, cause) => (cause === 'fall' && under(p, p.game.world)?.bounce ? 0 : undefined));

// ---------------------------------------------------------------- install
for (const d of BLOCKS) if (d && /^iron_door_/.test(d.name) && d.door) d.powerOnly = true;
let installed = null, restore = [];
system({
  name: 'parity_blocks',
  tick(g) {
    if (installed !== g) {
      installed = g;
      if (g.tickFalling) g.tickFalling = () => tickFalling(g);   // falling blocks become entities
      g.events?.on?.('anvil', () => onAnvilUsed(g));
      g.mods?.hooks?.use?.push((hit) => { if (hit && isAnvil(hit.id ?? g.world.get(hit.x, hit.y, hit.z))) g._lastAnvil = [hit.x, hit.y, hit.z]; });
    }
    if (restore.length && g.player && !g.player.frozen) restore = restore.filter(([x, y, z, id]) => { const c = g.world.get(x, y, z); if (c < 0) return true; if (fallThrough(c)) g.world.set(x, y, z, id); else g.entities?.dropItem?.(baseOf(BLOCKS[id]?.drop ?? id), 1, x + 0.5, y + 1, z + 0.5); return false; });   // saved mid-fall
  },
  save() { return { falling: FALLING.map(f => [Math.floor(f.x), Math.floor(f.y), Math.floor(f.z), f.id]) }; },
  load(o) { for (const f of FALLING) f.mesh?.parent?.remove(f.mesh); FALLING.length = 0; restore = o?.falling || []; },
});
export { ITEMS };
