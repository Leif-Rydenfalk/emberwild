// WP1 fire: the fire block (4 ages), spread odds per flammability, burnout, rain putting it out, the
// eternal pale flame on ashsoil, lava setting things alight, burning bodies. Pure logic over the World
// interface. Game rule: game.rules.doFireTick === false stops spread and burning (WP7 owns the rules).
import { shelfLike } from './shelflook.js';
import { BLOCKS, ITEMS, BY_NAME as B } from './blocks.js';
import { system } from './registry.js';
import { rainingAt } from './weather.js';
import { burnTimeMul } from './enchant.js';

const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const rnd = (game) => (game.rand ? game.rand() : Math.random());
const ri = (game, n) => Math.floor(rnd(game) * n);

// [encouragement (how readily fire spreads next to it), flammability (how fast it burns away)]
export function flammability(id) {
  if (id <= 0) return null;
  const d = BLOCKS[id];
  if (!d || d.liquid || d.fire || d.hardness < 0) return null;
  if (d.flammable !== undefined) return d.flammable || null;
  const n = shelfLike(d.name);
  if (d.explosive) return [15, 100];
  if (/leaves/.test(n)) return [30, 60];
  if (/wool|carpet/.test(n)) return [30, 60];
  if (n === 'bookshelf') return [30, 20];
  if (/vine/.test(n)) return [15, 100];
  if (/hay|thatch/.test(n)) return [60, 20];
  if (d.shape === 'cross' && (d.sound === 'grass' || d.crop !== undefined) && !/fungus|cap|mushroom|crystal/.test(n)) return [60, 100];
  if (/_log$|_wood$|^log_|stem$/.test(n) && d.sound === 'wood') return [5, 5];
  if (d.sound === 'wood' && !d.ui && !d.door) return [5, 20];
  return null;
}
const sturdy = (id) => id > 0 && !!BLOCKS[id]?.solid && !BLOCKS[id].liquid && BLOCKS[id].shape !== 'cross';
const isFire = (id) => id > 0 && !!BLOCKS[id]?.fire;
let FIRE = null;
const fireId = (age) => (FIRE ||= [B.fire_0, B.fire_1, B.fire_2, B.fire_3])[Math.max(0, Math.min(3, age))];
const ageOf = (id) => BLOCKS[id]?.age ?? 0;
// fire below which never goes out
export function eternalBase(id) { return id === B.ashsoil || id === B.magma_rock; }

function nearFlammable(game, x, y, z) {
  for (const [dx, dy, dz] of N6) if (flammability(game.world.get(x + dx, y + dy, z + dz))) return true;
  return false;
}
export function canSurvive(game, x, y, z, id = game.world.get(x, y, z)) {
  const below = game.world.get(x, y - 1, z);
  if (id === B.pale_flame) return below === B.ashsoil;
  return sturdy(below) || nearFlammable(game, x, y, z);
}

// dedupe per scheduler queue (a new world or realm gets a new game.sched and starts clean)
const QUEUED = new WeakMap();
const queuedOf = (game) => { const q = game.sched || game; let s = QUEUED.get(q); if (!s) QUEUED.set(q, (s = new Set())); return s; };
function queue(game, x, y, z) {
  const k = x + ',' + y + ',' + z;
  const queued = queuedOf(game);
  if (queued.has(k)) return;
  queued.add(k); game.schedule(x, y, z, 30 + ri(game, 10), 'fire');
}

// set (x,y,z) alight if it is air (or replaceable) and fire can stand there; returns true when placed
export function ignite(game, x, y, z, age = 0) {
  const w = game.world, cur = w.get(x, y, z);
  if (cur < 0) return false;
  if (cur !== 0 && !(BLOCKS[cur].replaceable && !BLOCKS[cur].liquid && !BLOCKS[cur].fire)) return false;
  const pale = w.get(x, y - 1, z) === B.ashsoil;
  const id = pale ? B.pale_flame : fireId(age);
  if (!pale && !canSurvive(game, x, y, z, id)) return false;
  w.set(x, y, z, id);
  queue(game, x, y, z);
  return true;
}

function burnOut(game, x, y, z, chance, age) {
  const w = game.world, id = w.get(x, y, z), f = flammability(id);
  if (!f || ri(game, chance) >= f[1]) return;
  const d = BLOCKS[id];
  if (ri(game, age * 5 + 10) < 5 && !rainingAt(game, x, y, z)) { w.set(x, y, z, fireId(Math.min(3, age + (ri(game, 5) >> 2)))); queue(game, x, y, z); }
  else w.set(x, y, z, 0);
  if (d.explosive && game.entities?.explode) { w.set(x, y, z, 0); game.entities.explode(x + 0.5, y + 0.5, z + 0.5, d.explosive); }
}
function igniteOdds(game, x, y, z) {
  if (game.world.get(x, y, z) !== 0) return 0;
  let m = 0;
  for (const [dx, dy, dz] of N6) { const f = flammability(game.world.get(x + dx, y + dy, z + dz)); if (f && f[0] > m) m = f[0]; }
  return m;
}

// one scheduled update of a fire cell (MC FireBlock.tick with ages 0..15 folded into 4 ids)
export function tickFire(game, x, y, z) {
  const w = game.world, id = w.get(x, y, z);
  if (!isFire(id)) return;
  if (!canSurvive(game, x, y, z, id)) { w.set(x, y, z, 0); return; }
  if (id === B.pale_flame) return;
  queue(game, x, y, z);
  if (game.rules?.doFireTick === false) return;
  const below = w.get(x, y - 1, z), eternal = eternalBase(below);
  let age = ageOf(id);
  if (!eternal && rainingAt(game, x, y, z) && rnd(game) < 0.2 + age * 5 * 0.03) { w.set(x, y, z, 0); return; }
  if (age < 3 && ri(game, 12) === 0) { age++; w.set(x, y, z, fireId(age)); }
  if (!eternal) {
    if (!nearFlammable(game, x, y, z)) { if (!sturdy(below) || age > 0) w.set(x, y, z, 0); return; }
    if (age === 3 && ri(game, 4) === 0 && !flammability(below)) { w.set(x, y, z, 0); return; }
  }
  const humid = game.gen?.col?.(x, z)?.Hm > 0.6 ? 50 : 0;
  for (const [dx, dy, dz] of N6) burnOut(game, x + dx, y + dy, z + dz, (dy ? 250 : 300) + humid, age);
  const diff = game.rules?.difficultyLevel ?? 2;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 4; dy++) {
    if (!dx && !dy && !dz) continue;
    const k = dy > 1 ? 100 + (dy - 1) * 100 : 100;
    const enc = igniteOdds(game, x + dx, y + dy, z + dz);
    if (!enc) continue;
    let l = (enc + 40 + diff * 7) / (age * 5 + 30);
    if (humid) l /= 2;
    if (l > 0 && ri(game, k) <= l && !rainingAt(game, x + dx, y + dy, z + dz)) ignite(game, x + dx, y + dy, z + dz, Math.min(3, age + (ri(game, 5) >> 2)));
  }
}

// lava random tick: sets flammable surroundings alight (MC LavaFluid.randomTick)
export function lavaIgnite(game, x, y, z) {
  if (game.rules?.doFireTick === false) return;
  const w = game.world, n = ri(game, 3);
  if (n > 0) {
    let px = x, py = y, pz = z;
    for (let i = 0; i < n; i++) {
      px += ri(game, 3) - 1; py += 1; pz += ri(game, 3) - 1;
      const b = w.get(px, py, pz);
      if (b < 0) return;
      if (b === 0) { if (nearFlammable(game, px, py, pz)) { ignite(game, px, py, pz); return; } }
      else if (sturdy(b)) return;
    }
  } else for (let i = 0; i < 3; i++) {
    const px = x + ri(game, 3) - 1, pz = z + ri(game, 3) - 1;
    if (w.get(px, y + 1, pz) === 0 && flammability(w.get(px, y, pz))) ignite(game, px, y + 1, pz);
  }
}

// the flint striker lights fire (keeps the old portal and keg behaviour)
const striker = ITEMS[B.flint_striker];
if (striker) striker.onUse = ({ game, hit }) => {
  if (!hit) return;
  const hd = hit.def, p = game.player, ax = hit.x + hit.n[0], ay = hit.y + hit.n[1], az = hit.z + hit.n[2];
  if (hd.explosive) { game.world.set(hit.x, hit.y, hit.z, 0); game.audio?.play('fuse'); setTimeout(() => game.entities.explode(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, hd.explosive), 2000); }
  else if (!game.tryPortal?.(ax, ay, az)) ignite(game, ax, ay, az);
  game.audio?.play('ignite');
  p?.damageHeld?.(1);
};

export const Fire = system({
  name: 'fire',
  onNeighbor(game, x, y, z, old, b, isNb) {
    const id = isNb ? game.world.get(x, y, z) : b;
    if (!isFire(id)) return;
    if (!canSurvive(game, x, y, z, id)) { game.world.set(x, y, z, 0); return; }
    if (!isNb) queue(game, x, y, z);
  },
  onScheduled(game, x, y, z, kind) {
    if (kind !== 'fire') return;
    queuedOf(game).delete(x + ',' + y + ',' + z);
    tickFire(game, x, y, z);
  },
  randomTick(game, x, y, z, id) {
    if (id === B.lava || BLOCKS[id]?.fluid === 'lava') { if (rnd(game) < 0.3) lavaIgnite(game, x, y, z); return false; }
    if (isFire(id)) { queue(game, x, y, z); return true; }
    return false;
  },
  // bodies standing in fire catch fire
  tick(game) {
    const p = game.player, w = game.world;
    if (p && !p.dead && p.mode !== 'creative') {
      const inFire = isFire(w.get(p.pos.x, p.pos.y + 0.1, p.pos.z)) || isFire(w.get(p.pos.x, p.pos.y + 1.2, p.pos.z));
      if (inFire) p.burnT = Math.max(p.burnT || 0, Math.round(160 * burnTimeMul(p.armor)));   // Emberward shortens burning
      if (p.burnT > 0) {
        if (p.inWater || p.inLava || rainingAt(game, p.pos.x, p.pos.y + 1, p.pos.z)) p.burnT = 0;
        else { p.burnT--; if (p.burnT % 20 === 0 || (inFire && game.ticks % 10 === 0)) p.hurt?.(1, 'burn'); if (rnd(game) < 0.3) game.particles?.spark?.(p.pos.x, p.pos.y + rnd(game) * 1.8, p.pos.z, 0xff8020); }
      }
    }
    for (const e of game.entities?.list || []) if (!e.dead && !e.def?.fireproof && isFire(w.get(e.pos.x, e.pos.y + 0.1, e.pos.z))) e.burn = Math.max(e.burn || 0, 160);
  },
});
