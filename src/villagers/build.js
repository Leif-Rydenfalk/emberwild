// The folk build their own houses with the structure generator: a living house spec of the local biome's
// materials (structgen houseSpec / placeHouse, a fresh palette from the biome), rasterised once into an
// ordered list of block steps (clearing, then foundation and walls from the ground up, roof, then doors,
// lights and furniture last). A build job places one step at a time from the materials in the settlement's
// stock, raises scaffold posts at the corners while it climbs, and takes them down when the roof is on.
// Never a player's voxel: a step whose voxel the player edited is skipped, and sites near player builds are
// refused unless invited.
import { BLOCKS, BY_NAME as B, BED } from '../blocks.js';
import { Plan, Rand } from '../structgen/core.js';
import { makePalette } from '../structgen/palette.js';
import { storyFor } from '../structgen/story.js';
import { houseSpec, placeHouse } from '../structgen/houses.js';
import { well } from '../structgen/castle.js';
import { surfaceFor } from '../structgen/arch.js';
import { biomeGroup } from '../structgen/palette.js';

// ---------- materials ----------
// every block a step writes costs one unit of a material class; earth (dirt, grass, sand from levelling) and
// clearing are free. 'craft' (glass, lamps, beds, wool) is made from one wood and one stone when needed.
export function matOf(id) {
  if (!id) return null;
  const n = BLOCKS[id]?.name || '';
  if (/^(dirt|grass|sand|red_sand|snowy_grass|coarse_dirt|podzol|mud|gravel|trodden_path|farmland)$/.test(n)) return null;
  if (/plank|_log|wood|oak_|birch_|pine_|dusk|amber|canopy|fence|door|ladder|trapdoor|barrel|chest|bookshelf|crafting|thatch|composter|lectern|loom|hay|straw/.test(n)) return 'wood';
  if (/stone|cobble|brick|sandstone|clay|tile|slate|plinth|terracotta|granite|andesite|diorite|tuff|basalt|flint|daub/.test(n)) return 'stone';
  return 'craft';
}
export const COST = { wood: 1, stone: 1, craft: 1 };
export function canPay(stock, mat) {
  if (!mat) return true;
  if ((stock[mat] || 0) >= 1) return true;
  return mat === 'craft' && (stock.wood || 0) >= 1 && (stock.stone || 0) >= 1;
}
export function pay(stock, mat) {
  if (!mat) return true;
  if ((stock[mat] || 0) >= 1) { stock[mat]--; return true; }
  if (mat === 'craft' && (stock.wood || 0) >= 1 && (stock.stone || 0) >= 1) { stock.wood--; stock.stone--; return true; }
  return false;
}
// what a list of steps costs in total
export function bill(steps) { const o = { wood: 0, stone: 0, craft: 0 }; for (const s of steps) { const m = matOf(s[3]); if (m) o[m]++; } return o; }

// ---------- rasterise a plan into steps ----------
const LATE = id => { const d = BLOCKS[id]; return !!d && (!d.solid || d.bed || d.shape === 'boxes' && !/slab|stairs|fence/.test(d.name) || d.light > 0); };
// sink over the live world: reads fall through to it; writes are captured in order
function capture(get) {
  const m = new Map();
  return { m, get: (x, y, z) => { const k = x + ',' + y + ',' + z; return m.has(k) ? m.get(k) : get(x, y, z); }, set: (x, y, z, b) => { const k = x + ',' + y + ',' + z; if (b === 0 && !m.has(k) && get(x, y, z) === 0) return; m.set(k, b); } };
}
// steps: [x, y, z, block]; only voxels that change. order: clearing top down, then solids bottom up (walls
// before roof by height), then late pieces (doors, lamps, beds, furniture)
export function stepsOf(plan, get, room = null) {
  const cap = capture(get), b = plan.bb;
  plan.emit(cap, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  return finish(cap, get, room);
}
function finish(cap, get, room) {
  if (room) ensureBed(cap, room);
  const clear = [], solid = [], late = [];
  for (const [k, v] of cap.m) {
    const [x, y, z] = k.split(',').map(Number), now = get(x, y, z);
    if (now === v || now < 0) continue;
    if (v === 0) clear.push([x, y, z, 0]); else if (LATE(v)) late.push([x, y, z, v]); else solid.push([x, y, z, v]);
  }
  clear.sort((a, c) => c[1] - a[1]); solid.sort((a, c) => a[1] - c[1] || a[0] - c[0] || a[2] - c[2]); late.sort((a, c) => a[1] - c[1]);
  return clear.concat(solid, late);
}
// steps from cells planned elsewhere (a worker): flat [x, y, z, b, ...], diffed against the live world here
export function stepsFromCells(cells, get, room = null) {
  const cap = capture(get);
  for (let i = 0; i + 3 < cells.length; i += 4) cap.m.set(cells[i] + ',' + cells[i + 1] + ',' + cells[i + 2], cells[i + 3]);
  return finish(cap, get, room);
}
// rasterising a whole house takes a few milliseconds: done a column at a time inside the tick budget instead.
// A plan's ops are clipped to the query box, so columns give exactly the blocks of one big emit.
const PLANS = new Map();                                   // job id -> { plan, cap, cols, ci, room } (not saved)
export function beginSteps(job, planned, get) {
  const b = planned.plan.bb, cols = [], c = planned.clip;   // clip: only these columns (one house of a village plan)
  for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) if (!c || (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1)) cols.push([x, z]);
  if (!cols.length) cols.push([b.x0, b.z0]);
  PLANS.set(job.id, { plan: planned.plan, cap: capture(get), cols, ci: 0, room: job.kind === 'house' ? { ...planned.box, door: job.door } : null });
  job.steps = []; job.planning = true;
}
// emit columns until `ms` is spent (at least one); true when the steps are ready
export function stepSome(job, get, ms = 0.2, clock = () => performance.now()) {
  const P = PLANS.get(job.id); if (!P) return !job.planning;
  const t0 = clock(), b = P.plan.bb;
  do { const [x, z] = P.cols[P.ci++]; P.plan.emit(P.cap, x, b.y0, z, x, b.y1, z); } while (P.ci < P.cols.length && clock() - t0 < ms);
  if (P.ci < P.cols.length) return false;
  job.steps = finish(P.cap, get, P.room); job.planning = false; PLANS.delete(job.id);
  return true;
}
export const isPlanning = job => !!job.planning && PLANS.has(job.id);
// every house they build has at least one bed (a home is a bed): two free floor cells away from the door
function ensureBed(cap, r) {
  const y = r.y + 1;
  for (let x = r.x0 + 1; x < r.x1; x++) for (let z = r.z0 + 1; z < r.z1; z++) if (BLOCKS[cap.get(x, y, z)]?.bed) return;
  for (let x = r.x0 + 1; x < r.x1; x++) for (let z = r.z0 + 1; z + 1 < r.z1; z++) {
    if (r.door && Math.abs(x - r.door[0]) + Math.abs(z - r.door[2]) <= 3) continue;
    if (cap.get(x, y, z) === 0 && cap.get(x, y, z + 1) === 0 && cap.get(x, y + 1, z) === 0 && cap.get(x, y + 1, z + 1) === 0 && BLOCKS[cap.get(x, y - 1, z)]?.solid) {
      cap.set(x, y, z, BED[0][0]); cap.set(x, y, z + 1, BED[1][0]); return;
    }
  }
}
// ---------- house plans in the local style ----------
// terrain view for structgen over the live world: ground = top natural solid below `from`
export function groundAt(get, x, z, from) {
  for (let y = Math.floor(from); y > from - 64; y--) {
    const id = get(x, y, z); if (id < 0) return -Infinity;
    const d = BLOCKS[id];
    if (d && d.solid && !d.leaves && !/_log$|leaves|fence/.test(d.name)) return y;
  }
  return -Infinity;
}
export function worldTerrainView(get, biome, yHint) {
  return { ground: (x, z) => { const g = groundAt(get, x, z, yHint + 24); return g === -Infinity ? yHint : g; }, water: () => -1, biome: () => biome };
}
// a house for a settlement: role (hut | cottage | farmhouse | ...), at (x, z) on ground y, door toward `door`
export function planHouse({ x, z, y, biome = 'plains', seed = 1, role = 'cottage', door = 2, get, pal = {} }) {
  const id = (seed * 31 + x * 7 + z * 13) | 0;
  const site = { type: 'settlement', kind: 'settlement', id, x, z, y, r: 12, living: true, biome };
  const T = worldTerrainView(get, biome, y);
  const plan = new Plan(site, T), rng = new Rand(id, 7301, seed);
  const story = storyFor('settlement', rng.sub(1), { biome, living: true });
  story.living = true; story.severity = 0; story.age = 'pristine'; story.flags = {};
  const P = makePalette(rng.sub(2), biome, story, { age: 'pristine', ...pal });   // pal: better stone and roofs in a prosperous place (realm.js)
  const spec = houseSpec(rng.sub(3), role, P, story);
  spec.cellar = false;                                   // they dig no cellars
  const s = placeHouse(plan, spec, x, z, y, door, { P, D: null, story, rng: rng.sub(4), seed: id, ground: surfaceFor(biomeGroup(biome)), margin: 1 });
  return { plan, spec: s, box: { x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, y }, role, P };
}
// the size a role's footprint can take (for site search before planning)
export const FOOT = { hut: 7, cottage: 9, farmhouse: 12, townhouse: 10, longhouse: 15, shop: 8 };
export function planWell({ x, z, y, biome = 'plains', seed = 1 }) {
  const id = (seed * 17 + x * 3 + z * 5) | 0;
  const plan = new Plan({ type: 'settlement', kind: 'settlement', id, x, z, y, r: 4, living: true }, { ground: () => y, water: () => -1, biome: () => biome });
  const rng = new Rand(id, 7401, seed), story = { living: true, flags: {}, severity: 0, age: 'pristine' };
  well(plan, x, z, y, makePalette(rng, biome, story, { age: 'pristine' }), story);
  return { plan, box: { x0: x - 2, z0: z - 2, x1: x + 2, z1: z + 2, y } };
}

// ---------- site search ----------
// a flat enough patch of size f x f on natural ground near `at`, clear of player builds (claims), other
// houses (taken boxes, padded) and water; returns {x, z, y, door} or null. `door` faces the centre.
export function findSite(get, at, f, o = {}) {
  const taken = o.taken || [], claims = o.claims, w = o.world, ticks = o.ticks || 0;
  const half = f >> 1, pad = o.pad ?? 3, r0 = o.r0 ?? 8, r1 = o.r1 ?? 40;
  // o.from / o.tries: look at only some candidates per call (o.next tells where to go on; 0 = all seen)
  let idx = 0; const from = o.from || 0, until = o.tries ? from + o.tries : Infinity; o.next = 0;
  for (let r = r0; r <= r1; r += 3) {
    const n = Math.max(8, Math.round(r * 0.8));
    for (let k = 0; k < n; k++) {
      if (idx++ < from) continue;
      if (idx > until) { o.next = idx - 1; return null; }
      const a = (k / n) * 6.283 + r * 0.37 + (o.seed || 0) * 0.011, x = Math.round(at[0] + Math.cos(a) * r), z = Math.round(at[2] + Math.sin(a) * r);
      const box = { x0: x - half - 1, z0: z - half - 1, x1: x + half + 1, z1: z + half + 1 };
      if (taken.some(t => box.x0 <= t.x1 + pad && box.x1 >= t.x0 - pad && box.z0 <= t.z1 + pad && box.z1 >= t.z0 - pad)) continue;
      if (claims && w && claims.claimed(w, x, z, o.claimR ?? 10 + half, ticks)) continue;
      // flatness: corners and centre within 2 of the centre, all on solid ground, no water on top
      let ok = true, ys = [];
      for (const [px, pz] of [[x, z], [box.x0, box.z0], [box.x1, box.z0], [box.x0, box.z1], [box.x1, box.z1], [x, box.z0], [x, box.z1], [box.x0, z], [box.x1, z]]) {
        const gy = groundAt(get, px, pz, at[1] + 16);
        if (gy === -Infinity || BLOCKS[get(px, gy + 1, pz)]?.liquid || BLOCKS[get(px, gy, pz)]?.liquid) { ok = false; break; }
        ys.push(gy);
      }
      if (!ok || Math.max(...ys) - Math.min(...ys) > 2) continue;
      if (claims && w && claims.touches(w, box.x0, ys[0], box.z0, box.x1, ys[0] + 8, box.z1)) continue;
      const dx = at[0] - x, dz = at[2] - z;
      const door = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 1) : (dz > 0 ? 2 : 3);
      return { x, z, y: ys[0], door };
    }
  }
  return null;
}

// ---------- a build job ----------
// job: { id, kind ('house' | 'well'), role, box, y, steps, i, placed (count), scaffold [[x,y,z]], done, virt }
// o.lazy: the steps are rasterised over the next ticks (stepSome); o.params: how to plan it again after a load
export function makeJob(id, kind, planned, get, o = {}) {
  const door = planned.spec ? doorOf(planned.spec) : null;
  const { lazy, ...rest } = o;
  const job = { id, kind, role: planned.role || kind, box: planned.box, y: planned.box.y, steps: [], i: 0, ap: 0, placed: 0, skipped: 0, scaffold: [], done: false, door, beds: 0, ...rest };
  if (lazy) beginSteps(job, planned, get);
  else job.steps = stepsOf(planned.plan, get, kind === 'house' ? { ...planned.box, door } : null);
  return job;
}
function doorOf(s) { const D = [[1, 0], [-1, 0], [0, 1], [0, -1]][s.door]; return [D[0] ? (D[0] > 0 ? s.x1 + 1 : s.x0 - 1) : (s.x0 + s.x1) >> 1, s.y + 1, D[1] ? (D[1] > 0 ? s.z1 + 1 : s.z0 - 1) : (s.z0 + s.z1) >> 1]; }
// the next step's material (null for free steps, undefined when finished)
export const nextMat = job => (job.i < job.steps.length ? matOf(job.steps[job.i][3]) : undefined);
// place up to n steps: w (get/set world), claims, stock; returns steps placed. A voxel the player edited is
// skipped (never broken); a voxel already right is passed over; an unloaded voxel waits. Steps paid for while
// the place was far away (advanceFar) are placed first, without paying again.
export function advance(job, w, claims, stock, n = 1) {
  let k = 0;
  if (job.planning) return 0;
  const refund = (b, paid) => { const m = paid && b ? matOf(b) : null; if (m) stock[m] = (stock[m] || 0) + 1; };
  while (k < n && job.ap < job.steps.length) {
    const [x, y, z, b] = job.steps[job.ap], now = w.get(x, y, z), paid = job.ap < job.i;
    if (now < 0) break;
    const next = () => { job.ap++; if (job.ap > job.i) job.i = job.ap; };
    if (now === b) { refund(b, paid); next(); continue; }
    if ((claims && claims.player(w, x, y, z)) || (b !== 0 && now !== 0 && !soft(now) && claims && !claims.free(w, x, y, z))) { refund(b, paid); job.skipped++; next(); continue; }
    const m = b === 0 ? null : matOf(b);
    if (!paid) { if (!canPay(stock, m)) break; pay(stock, m); }
    if (b === 0 && now > 0) { const g = matOf(now); if (g) stock[g] = (stock[g] || 0) + 1; }   // what was cleared is kept
    w.set(x, y, z, b);
    claims?.mark(x, y, z);                              // every voxel the folk write is theirs
    if (BLOCKS[b]?.bed && BLOCKS[b].bed.part === 0) job.beds++;
    next(); job.placed++; k++;
    scaffoldTo(job, w, claims, y);
  }
  if (job.ap >= job.steps.length && !job.done) { job.done = true; takeDown(job, w, claims); }
  return k;
}
// far away (the place is not loaded): the builders work on, paying for steps that are placed on the next visit
export function advanceFar(job, stock, n) {
  let k = 0;
  while (k < n && job.i < job.steps.length) { const m = job.steps[job.i][3] ? matOf(job.steps[job.i][3]) : null; if (!canPay(stock, m)) break; pay(stock, m); job.i++; k++; }
  return k;
}
export const pending = job => job.i - job.ap;
const soft = id => { const d = BLOCKS[id]; return !d || !d.solid || /tall_grass|flower|fern|shrub|bush|snow_layer|mushroom/.test(d.name); };
// scaffold posts at the four outer corners, up to the height being worked on
export const SCAFFOLD = () => B.oak_fence;
function scaffoldTo(job, w, claims, y) {
  const bx = job.box; if (!bx || job.kind !== 'house') return;
  const top = Math.min(y, job.y + 12);
  job.sTop ??= job.y;
  if (top <= job.sTop) return;
  for (const [x, z] of [[bx.x0 - 2, bx.z0 - 2], [bx.x1 + 2, bx.z0 - 2], [bx.x0 - 2, bx.z1 + 2], [bx.x1 + 2, bx.z1 + 2]]) {
    for (let yy = job.sTop + 1; yy <= top; yy++) {
      if (w.get(x, yy, z) !== 0 || (claims && claims.player(w, x, yy, z))) continue;
      w.set(x, yy, z, SCAFFOLD()); job.scaffold.push([x, yy, z]); claims?.mark(x, yy, z);
    }
  }
  job.sTop = top;
}
function takeDown(job, w, claims) {
  for (const [x, y, z] of job.scaffold.reverse()) if (w.get(x, y, z) === SCAFFOLD()) { w.set(x, y, z, 0); claims?.mark(x, y, z); }
  job.scaffold = [];
}
// the voxels of a finished job that are no longer what was built (and not the player's doing)
export function damaged(job, w, claims, max = 4, from = 0) {
  const out = [];
  if (!job.done) return out;
  for (let n = 0, i = from % Math.max(1, job.steps.length); n < job.steps.length && out.length < max; n++, i = (i + 1) % job.steps.length) {
    const [x, y, z, b] = job.steps[i];
    if (!b) continue;
    const now = w.get(x, y, z);
    if (now < 0 || now === b) continue;
    if (now === 0 && (!claims || !claims.player(w, x, y, z))) out.push(job.steps[i]);
  }
  return out;
}
