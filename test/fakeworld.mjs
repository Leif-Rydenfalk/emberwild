// Map-backed fake of the World interface for node tests (unbounded y, no chunks, no three.js).
// get(x,y,z) returns `fill(x,y,z)` for untouched voxels (default 0 = air); voxels outside `loaded` return -1.
export class FakeWorld {
  constructor({ fill = () => 0, loaded = null, dim = 0 } = {}) {
    this.m = new Map(); this.fill = fill; this.loaded = loaded; this.dim = dim;
    this.changes = []; this.blockListeners = [];
  }
  key(x, y, z) { return x + ',' + y + ',' + z; }
  get(x, y, z) {
    if (this.loaded && !this.loaded(x, y, z)) return -1;
    const v = this.m.get(this.key(x, y, z));
    return v === undefined ? this.fill(x, y, z) : v;
  }
  set(x, y, z, b) {
    if (this.loaded && !this.loaded(x, y, z)) return false;
    const old = this.get(x, y, z);
    this.m.set(this.key(x, y, z), b);
    this.changes.push([x, y, z, old, b]);
    for (const f of this.blockListeners) f(x, y, z, old, b);
    return true;
  }
  setMany(list) { for (const [x, y, z, b] of list) this.set(x, y, z, b); }
  // highest non-air voxel at or below `from` (searches down at most 4096); -Infinity when none
  top(x, z, from = Infinity) {
    if (from === Infinity) { from = 256; for (const k of this.m.keys()) { const y = +k.split(',')[1]; if (y > from) from = y; } }
    for (let y = Math.floor(from); y > from - 4096; y--) { const b = this.get(x, y, z); if (b > 0) return y; }
    return -Infinity;
  }
  skyExposed(x, y, z) { for (let k = y + 1; k < y + 256; k++) if (this.get(x, k, z) > 0) return false; return true; }
  loadedAt() { return true; }
  // a flat floor of block `b` at height y0 (everything at or below y0 is b)
  static flat(b, y0 = 0, opts = {}) { return new FakeWorld({ ...opts, fill: (x, y) => (y <= y0 ? b : 0) }); }
  count(b) { let n = 0; for (const v of this.m.values()) if (v === b) n++; return n; }
}
// Minimal game shell that mirrors the main.js package hooks: game.schedule (drained in due order,
// at most `max` per tick), onNeighbor for the changed voxel and its 6 neighbours, systems' tick().
// Pass `systems` (e.g. the SYSTEMS list from src/registry.js) and optionally `rand` for determinism.
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export function fakeGame(world, { seed = 1, systems = [], rand, max = 100000 } = {}) {
  const q = [];
  let seq = 0;
  const g = {
    world, seed, systems, ticks: 0, time: 6000, rules: {}, sched: q, rand,
    entities: { list: [], drops: [], dropped: [], dropItem(id, n, x, y, z) { this.dropped.push([id, n, x, y, z]); } },
    player: null, events: { list: [], emit(...a) { this.list.push(a); } },
    schedule(x, y, z, delay, kind) { q.push({ t: g.ticks + Math.max(1, delay | 0), s: seq++, x, y, z, kind }); },
    // run n ticks; each tick drains due scheduled entries in order, then calls every system's tick()
    run(n = 1) {
      for (let i = 0; i < n; i++) {
        g.ticks++; g.time = (g.time + 1) % 24000;
        q.sort((a, b) => a.t - b.t || a.s - b.s);
        let k = 0;
        while (q.length && q[0].t <= g.ticks && k++ < max) { const e = q.shift(); for (const s of g.systems) s.onScheduled?.(g, e.x, e.y, e.z, e.kind); }
        for (const s of g.systems) s.tick?.(g);
      }
    },
    // run until nothing is scheduled (or the tick budget runs out); returns ticks used
    settle(budget = 5000) { let n = 0; while (q.length && n < budget) { g.run(1); n++; } return n; },
  };
  world.blockListeners.push((x, y, z, old, b) => {
    for (const s of g.systems) if (s.onNeighbor) { s.onNeighbor(g, x, y, z, old, b); for (const [dx, dy, dz] of N6) s.onNeighbor(g, x + dx, y + dy, z + dz, old, b, true); }
  });
  return g;
}
