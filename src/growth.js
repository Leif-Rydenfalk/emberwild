// Growth by world time, not frame rate (Leif 2026-11-30: "Growing should depend on delta time and server, not
// client-side performance."). README: Farming > Growth by world time.
//
// One world clock (meta.growth.now, in world ticks) advances by one per world tick that runs plus the world time the
// tick clock dropped under load (game.growthTick). Every column of the random-tick ring keeps the clock time it was
// simulated to (meta.growth.cols['dim:cx,cz']); the rounds it owes (one round = RT.perSection random voxels in each
// non-empty 16^3 section, vanilla's 3 a game tick) are paid round robin within the caller's time budget, and what the
// budget does not reach stays owed (carried, never dropped). A column owing more than RT.sweepAt rounds pays its last
// RT.cap rounds as real random ticks and the rest in closed form (sweep): every growing block gets its Poisson share
// of the missed ticks, each run through the block's own rule. Spreading and decaying processes get only the real part.
// The real rounds are run by the caller's tick(x, y, z, id) (main.js randomTicks), so every package's randomTick rule
// (farming, fire, weather, flora, kitchen ...) is paid by world time without knowing about this file.
// Pure over a small game interface: g.meta, g.world { dim, chunks, key?, randomBlocks, get }, g.player.pos; tests in
// test/growth.test.mjs.
import { BLOCKS, BY_NAME as B } from './blocks.js';
import { CROP } from './farming.js';
import { ESTATE } from './realm/estate.js';

export const RT = {
  perSection: 3,     // random voxels per non-empty section per round (vanilla randomTickSpeed 3)
  ring: 4,           // columns out from the player's (9 x 9, as before)
  cap: 200,          // rounds a column keeps as real random ticks after a long gap (10 s)
  sweepAt: 600,      // a column owing more than this (30 s) is swept in closed form down to `cap`
  hcap: 512,         // most missed random ticks one block gets in a sweep (a year away is capped, not stalled; a ripe
                     // crop stops early, so this bounds only the slowest growers)
  keep: 4096,        // columns remembered in the save (oldest dropped: that column starts fresh)
  warm: 20,          // ticks a column must be in view this session before it is swept (light and neighbours land first)
};

// ---------- the clock ----------
export function growthState(g) {
  const m = g.meta || (g._growthMeta ||= {});   // (no world yet: a scratch clock, never g.meta: saveWorld checks it)
  const s = m.growth;
  if (s && typeof s.now === 'number' && s.cols && typeof s.cols === 'object') return s;
  return (m.growth = { v: 1, now: 0, n: 0, cols: {} });
}
// advance the world clock by `ticks` world ticks (one per world tick, plus dropped world time)
export function advance(g, ticks) {
  if (!(ticks > 0)) return growthState(g).now;
  const s = growthState(g);
  s.now += ticks;
  return s.now;
}
// the integer world tick the scheduler keys on (main.js schedNow)
export const worldTick = (g) => Math.floor(growthState(g).now);

// ---------- what grows in a sweep ----------
let GROWERS = null, GROWN = -1;
export function isGrower(id) {
  if (!GROWERS || GROWN !== BLOCKS.length) {   // (re)built when blocks were registered (packs, mods)
    GROWN = BLOCKS.length;
    GROWERS = new Uint8Array(Math.max(BLOCKS.length, 1));
    for (const d of BLOCKS) {
      if (!d || !(d.id >= 0)) continue;
      if (d.crop !== undefined || CROP[d.id] || d.saplingOf) GROWERS[d.id] = 1;
    }
    for (const n of ['oak_sapling', 'reeds', 'cactus', 'bamboo', 'bamboo_shoot', 'kelp']) if (B[n] !== undefined) GROWERS[B[n]] = 1;
  }
  return id > 0 && GROWERS[id] === 1;
}
// a crop at its last stage with nothing more to make (stems keep setting fruit): the sweep stops ticking it
export function isRipe(id) {
  const d = BLOCKS[id]; if (!d) return true;
  if (d.crop !== undefined && !CROP[id]) return d.crop >= 3;
  const c = CROP[id];
  return !!c && c.stage >= c.stages - 1 && !c.rule?.fruit;
}
export function resetGrowers() { GROWERS = null; }   // tests / late block registrations

// Poisson(lambda) sample, capped (Knuth below 30, normal approximation above)
export function poisson(lambda, rng = Math.random, cap = Infinity) {
  if (!(lambda > 0)) return 0;
  if (lambda < 30) {
    const L = Math.exp(-lambda); let k = 0, p = 1;
    do { k++; p *= rng(); } while (p > L && k <= cap);
    return Math.min(k - 1, cap);
  }
  if (lambda > cap * 4) return cap;
  const u = Math.max(1e-12, rng()), v = rng();
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.max(0, Math.min(cap, Math.round(lambda + Math.sqrt(lambda) * z)));
}

// estates (src/realm/estate.js) credit a base's output while you are away: no closed-form catch-up there
export function nearEstate(g, dim, cx, cz) {
  if (dim !== 0) return false;
  const homes = g.meta?.homes; if (!homes?.length) return false;
  const x = cx * 16 + 8, z = cz * 16 + 8, r = ESTATE.R + 16;
  for (const h of homes) if (h?.bed && (h.dim | 0) === 0 && Math.abs(h.bed[0] - x) <= r && Math.abs(h.bed[2] - z) <= r) return true;
  return false;
}

// closed-form catch-up of `rounds` missed rounds in one column: every growing block gets Poisson(perSection *
// rounds / 4096) of them (at most RT.hcap), each run through tick(); -> blocks touched
export function sweepColumn(g, cx, cz, rounds, tick, rng = Math.random) {
  const w = g.world, c = w.chunks?.get(w.key ? w.key(cx, cz) : cx + ',' + cz);
  if (!c?.secs || !(rounds > 0)) return 0;
  const lambda = RT.perSection * rounds / 4096;
  let touched = 0;
  for (const [cy, sec] of [...c.secs]) {
    if (!sec || sec.d === null) continue;
    for (let i = 0; i < 4096; i++) {
      const id0 = sec.get(i);
      if (!isGrower(id0) || isRipe(id0)) continue;
      const x = cx * 16 + (i & 15), y = cy * 16 + (i >> 8), z = cz * 16 + ((i >> 4) & 15);
      const h = poisson(lambda, rng, RT.hcap);
      if (!h) continue;
      touched++;
      let id = id0;
      for (let k = 0; k < h; k++) {
        tick(x, y, z, id);
        id = w.get(x, y, z);
        if (!isGrower(id) || isRipe(id)) break;   // grown into a tree, ripe, eaten, broken
      }
    }
  }
  return touched;
}

// ---------- paying the debt ----------
// Run owed rounds in the ring around (pcx, pcz) within budgetMs (now: a ms clock). tick(x, y, z, id) is one random
// tick. Returns { rounds, swept, owed } (owed: rounds still owed in the ring after this call).
export function runRandomTicks(g, tick, { pcx, pcz, budgetMs = 1.5, now = () => performance.now(), rng = Math.random, ring = RT.ring } = {}) {
  const s = growthState(g), w = g.world, dim = w.dim | 0, clock = s.now;
  const side = ring * 2 + 1, N = side * side;
  const seen = (g._rtSeen && g._rtSeenMeta === s) ? g._rtSeen : (g._rtSeenMeta = s, g._rtSeen = new Map());
  const out = { rounds: 0, swept: 0, owed: 0 };
  const t0 = now();
  let i = (g._rtI || 0) % N, over = false, sweptCol = false;
  // passes over the ring: each pass gives every column that owes one round (at a steady 20 ticks/s that is one pass,
  // exactly the old behaviour); further passes only while the budget lasts
  for (let pass = 0; !over; pass++) {
    let any = false;
    for (let k = 0; k < N; k++, i = (i + 1) % N) {
      const cx = pcx + (i % side) - ring, cz = pcz + Math.floor(i / side) - ring;
      const key = dim + ':' + cx + ',' + cz;
      if (!w.chunks?.has(w.key ? w.key(cx, cz) : cx + ',' + cz)) continue;   // not loaded: it keeps owing
      let st = s.cols[key];
      if (st === undefined) { s.cols[key] = st = clock; s.n = (s.n | 0) + 1; if (s.n > RT.keep * 1.25) prune(s); seen.set(key, clock); continue; }   // first sight: fresh
      if (!seen.has(key)) seen.set(key, clock);
      let owed = clock - st;
      if (owed < 1) continue;
      if (owed > RT.sweepAt) {
        if (clock - seen.get(key) < RT.warm) continue;   // just arrived: let light and neighbours land
        if (sweptCol) continue;                          // one sweep a call (a sweep is ~0.5-2 ms): the next waits a tick
        sweptCol = true;
        const excess = Math.floor(owed - RT.cap);
        if (!nearEstate(g, dim, cx, cz)) { const tw = w.tickEdits; w.tickEdits = true; try { out.swept += sweepColumn(g, cx, cz, excess, tick, rng); } finally { w.tickEdits = tw; } }
        st += excess; owed -= excess; s.cols[key] = st;
        if (now() - t0 > budgetMs) { over = true; i = (i + 1) % N; break; }
      }
      w.randomBlocks(cx, cz, RT.perSection, tick);
      s.cols[key] = st + 1; out.rounds++; any = true;
      if (now() - t0 > budgetMs) { over = true; i = (i + 1) % N; break; }
    }
    if (!any) break;
  }
  g._rtI = i;
  for (let k = 0; k < N; k++) {
    const cx = pcx + (k % side) - ring, cz = pcz + Math.floor(k / side) - ring, st = s.cols[dim + ':' + cx + ',' + cz];
    if (st !== undefined && clock - st >= 1) out.owed += Math.floor(clock - st);
  }
  return out;
}
// keep the RT.keep most recently simulated columns
function prune(s) {
  const ks = Object.keys(s.cols);
  if (ks.length > RT.keep) { ks.sort((a, b) => s.cols[a] - s.cols[b]); for (const k of ks.slice(0, ks.length - RT.keep)) delete s.cols[k]; }
  s.n = Math.min(ks.length, RT.keep);
}
