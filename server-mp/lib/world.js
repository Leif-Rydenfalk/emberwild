// HeadlessWorld: the frozen World interface (README "Frozen interface: World") for the server, one per
// realm. Same sparse 16^3 sections as the client (chunkstore.js), generated from the same WorldGen and
// GEN_VERSION, so clients render terrain locally and only edits travel. No light, no meshes.
// Sections load around players within a per-tick time budget, nearest first, and unload when nobody is
// near; player edits stay in `modified` (shared by the three realms, keys 'dim|cx,cy,cz', like the client).
import { BLOCKS, blockOf } from '../../src/blocks.js';
import { Section, sectionFrom, secKey } from '../../src/chunkstore.js';
import { applyModgen, hasModgen } from '../../src/modgen.js';

export class HeadlessWorld {
  constructor(game, dim, modified) {
    this.game = game; this.dim = dim;
    this.chunks = new Map();          // 'cx,cz' -> { cx, cz, secs: Map(cy -> Section), want: Set }
    this.cols = this.chunks;
    this.modified = modified;         // shared: 'dim|cx,cy,cz' -> Map(localIndex -> id)
    this.colEdits = new Map();        // 'cx,cz' -> Set(secKey) of sections with edits (this realm)
    this.blockListeners = [];
    this.worker = { postMessage() {} };
    this.editTops = new Map();
    this.outbox = [];                 // [x, y, z, id] applied this tick (broadcast by the server)
    this.rd = 4; this.rdCur = 4;
    this.stats = { generated: 0, genMs: 0, sections: 0, unloaded: 0 };
    this.uniforms = {};
    this.queue = []; this.wanted = new Set(); this._lc = null; this._lk = ''; this.inflight = new Set();
    for (const k of modified.keys()) this.indexEdit(k);
  }
  indexEdit(mk) {
    const [d, sk] = mk.split('|'); if (+d !== this.dim) return;
    const [cx, , cz] = sk.split(',');
    const ck = cx + ',' + cz; let s = this.colEdits.get(ck); if (!s) this.colEdits.set(ck, s = new Set()); s.add(sk);
  }
  key(cx, cz) { return cx + ',' + cz; }
  setDim() {}
  remeshAll() {}
  setAtlas() {}
  pump() {}
  init() {}

  // ---------- loading ----------
  // interest: [{ x, y, z, r (columns), vr (sections up/down) }]; queues missing sections nearest first
  want(points) {
    const wanted = new Set(), need = [];
    for (const p of points) {
      const pcx = Math.floor(p.x) >> 4, pcz = Math.floor(p.z) >> 4, pcy = Math.floor(p.y) >> 4, r = p.r, vr = p.vr;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r + 1) continue;
        const ck = (pcx + dx) + ',' + (pcz + dz);
        for (let dy = -vr; dy <= vr; dy++) {
          const k = ck + ',' + (pcy + dy);
          if (wanted.has(k)) continue;
          wanted.add(k);
          const c = this.chunks.get(ck);
          if (!c || !c.secs.has(pcy + dy)) need.push([dx * dx + dz * dz + dy * dy * 4 - (p.urgent ? 1e6 : 0), pcx + dx, pcy + dy, pcz + dz]);
        }
      }
    }
    need.sort((a, b) => a[0] - b[0]);
    this.queue = need; this.wanted = wanted;
    // unload columns nobody is near (keep a margin so walking back and forth does not thrash)
    const keep = new Set();
    for (const p of points) { const pcx = Math.floor(p.x) >> 4, pcz = Math.floor(p.z) >> 4, r = p.r + 2; for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r) keep.add((pcx + dx) + ',' + (pcz + dz)); }
    for (const ck of this.chunks.keys()) if (!keep.has(ck)) { this.chunks.delete(ck); this.stats.unloaded++; this._lc = null; }
  }
  // generate queued sections for up to budgetMs; returns sections made. With a generation thread
  // (game.genPool, see gen-worker.js) the queue is handed over instead and nothing blocks the tick.
  load(budgetMs = 15) {
    const pool = this.game.genPool;
    if (pool) {
      const room = pool.room(); if (room <= 0 || !this.queue.length) return 0;
      const take = [];
      let i = 0;
      const T = this.game.terrain;
      while (i < this.queue.length && take.length < room) {
        const [, cx, cy, cz] = this.queue[i++], k = cx + ',' + cy + ',' + cz;
        if (this.inflight.has(k) || this.chunks.get(cx + ',' + cz)?.secs.has(cy)) continue;
        if (T?.has(this.dim, k)) { this.loadSection(cx, cy, cz); continue; }   // stored: from disk, never generated again
        this.inflight.add(k); take.push([this.dim, cx, cy, cz]);
      }
      this.queue = this.queue.slice(i);
      if (take.length) pool.request(take);
      return 0;
    }
    const t0 = performance.now(); let n = 0;
    let i = 0;
    while (i < this.queue.length && performance.now() - t0 < budgetMs) {
      const [, cx, cy, cz] = this.queue[i++];
      if (this.loadSection(cx, cy, cz)) n++;
    }
    if (i) this.queue = this.queue.slice(i);
    this.stats.genMs += performance.now() - t0;
    return n;
  }
  // a section generated elsewhere (gen-worker.js): kept only if someone still wants that column
  putSection(cx, cy, cz, sec) {
    this.inflight.delete(cx + ',' + cy + ',' + cz);
    if (!this.wanted.has(cx + ',' + cz + ',' + cy)) return false;
    return this.loadSection(cx, cy, cz, sec);
  }
  loadSection(cx, cy, cz, given) {
    const ck = cx + ',' + cz;
    let c = this.chunks.get(ck);
    if (c?.secs.has(cy)) return false;
    const t0 = performance.now();
    const T = this.game.terrain, sk0 = secKey(cx, cy, cz);
    let sec = T?.get(this.dim, sk0);   // the terrain register: what was generated the first time, for ever
    if (!sec) {
      sec = given || sectionFrom(this.game.gen.generateSection(this.dim, cx, cy, cz));
      if (hasModgen()) applyModgen(sec, this.dim, cx, cy, cz, this.game.gen);   // mod worldgen, as in the clients' workers
      T?.put(this.dim, sk0, sec);
    }
    const ed = this.modified.get(this.dim + '|' + secKey(cx, cy, cz));
    if (ed instanceof Map) for (const [i, id] of ed) sec.set(i, id);
    if (!c) { c = { cx, cz, secs: new Map(), light: new Map() }; this.chunks.set(ck, c); this._lc = null; }
    c.secs.set(cy, sec);
    this.stats.generated++; this.stats.lastGenMs = performance.now() - t0;
    if (++this.game.genSinceTrim > (this.game.shed?.trimEvery ?? 1500)) this.game.trimGen?.();
    return true;
  }
  // load everything queued now (tests, teleports)
  loadAll() { while (this.queue.length) { const [, cx, cy, cz] = this.queue.shift(); this.loadSection(cx, cy, cz); } }
  get sections() { let n = 0; for (const c of this.chunks.values()) n += c.secs.size; return n; }

  // ---------- reads ----------
  loadedAt(x, z, y) {
    const c = this.column(Math.floor(x) >> 4, Math.floor(z) >> 4);
    if (!c) return false;
    return y === undefined ? true : c.secs.has(Math.floor(y) >> 4);
  }
  column(cx, cz) {
    const k = cx + ',' + cz;
    if (this._lc && this._lk === k) return this._lc;
    const c = this.chunks.get(k);
    if (c) { this._lc = c; this._lk = k; }
    return c;
  }
  section(x, y, z) { const c = this.column(x >> 4, z >> 4); return c ? c.secs.get(y >> 4) : undefined; }
  get(x, y, z) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    if (!c) return -1;
    const s = c.secs.get(y >> 4);
    return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : -1;
  }
  def(x, y, z) { const b = this.get(x, y, z); return b < 0 ? BLOCKS[1] : blockOf(b); }
  top(x, z, from = Infinity) {
    x = Math.floor(x); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    if (!c) return -1;
    const lx = x & 15, lz = z & 15;
    for (const cy of [...c.secs.keys()].sort((a, b) => b - a)) {
      if (cy * 16 > from) continue;
      const s = c.secs.get(cy), yTop = Math.min(cy * 16 + 15, Math.floor(from));
      if (s.d === null) { if (s.id > 0 && blockOf(s.id).solid) return yTop; continue; }
      for (let y = yTop; y >= cy * 16; y--) { const b = s.get(lx + (lz << 4) + ((y & 15) << 8)); if (b > 0 && blockOf(b).solid) return y; }
    }
    return -1;
  }
  skyExposed(x, y, z) {
    x = Math.floor(x); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    if (!c) return true;
    const lx = x & 15, lz = z & 15;
    const cys = [...c.secs.keys()].filter(cy => cy * 16 + 15 > y).sort((a, b) => a - b);
    for (const cy of cys) {
      const s = c.secs.get(cy);
      if (s.d === null) { if (s.id > 0 && blockOf(s.id).opaque) return false; continue; }
      for (let yy = Math.max(cy * 16, Math.floor(y) + 1); yy < cy * 16 + 16; yy++) {
        const b = s.get(lx + (lz << 4) + ((yy & 15) << 8));
        if (b > 0 && blockOf(b).opaque) return false;
      }
    }
    // above the loaded sections: open when nothing generates higher than what we checked
    const top = this.game.gen.sectionTop?.(this.dim, c.cx, c.cz);
    const hi = cys.length ? cys[cys.length - 1] : Math.floor(y) >> 4;
    if (top === undefined) return true;
    return hi >= top || y > top * 16 + 15 || (this.game.gen.lodSample ? y > this.game.gen.lodSample(this.dim, x, z).h : true);
  }
  lightNear(x, y, z, r = 7) {
    for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const b = this.get(x + dx, y + dy, z + dz);
      if (b > 0 && BLOCKS[b].light >= 10 && Math.abs(dx) + Math.abs(dy) + Math.abs(dz) <= r + 3) return true;
    }
    return false;
  }
  randomBlocks(cx, cz, n, fn) {
    const c = this.chunks.get(cx + ',' + cz);
    if (!c) return;
    const R = Math.random;
    for (const [cy, sec] of [...c.secs]) {
      if (sec.d === null) continue;
      for (let k = 0; k < n; k++) {
        const i = (R() * 4096) | 0, id = sec.get(i);
        if (id) fn(cx * 16 + (i & 15), cy * 16 + (i >> 8), cz * 16 + ((i >> 4) & 15), id);
      }
    }
  }

  // ---------- writes ----------
  set(x, y, z, b) { this.setMany([[x, y, z, b]]); }
  // opts.remote: an edit another region server already applied (from the gateway): no broadcast, no
  // neighbour updates (the owner runs those), not ours to save
  setMany(list, opts) {
    let n = 0; const remote = !!opts?.remote;
    for (const [x0, y0, z0, b] of list) {
      const x = Math.floor(x0), y = Math.floor(y0), z = Math.floor(z0);
      const sec = this.section(x, y, z);
      const i = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
      const sk = secKey(x >> 4, y >> 4, z >> 4), mk = this.dim + '|' + sk;
      if (!sec) {   // not loaded here: only an edit from another region server is kept (for when we load it)
        if (remote) { let mm = this.modified.get(mk); if (!(mm instanceof Map)) { this.modified.set(mk, mm = new Map()); this.indexEdit(mk); } mm.set(i, b); }
        continue;
      }
      const old = sec.get(i);
      if (old === b) continue;
      sec.set(i, b);
      let mm = this.modified.get(mk);
      if (!(mm instanceof Map)) { this.modified.set(mk, mm = new Map()); this.indexEdit(mk); }
      mm.set(i, b);
      n++;
      if (remote) continue;
      this.outbox.push([x, y, z, b]);
      this.game.dirtySecs?.add(mk);
      this.game.editLog?.(this.dim, sk, i, b);
      for (const f of this.blockListeners) f(x, y, z, old, b);
    }
    if (n && !remote) this.game.saveDirty = true;
  }
  // sparse edits of every section in column cx,cz: { secKey: [i, id, i, id, ...] }
  editsForColumn(cx, cz) {
    const out = {}, ks = this.colEdits.get(cx + ',' + cz);
    if (!ks) return out;
    for (const sk of ks) { const m = this.modified.get(this.dim + '|' + sk); if (m?.size) { const a = []; for (const [i, id] of m) a.push(i, id); out[sk] = a; } }
    return out;
  }
  memory() { let b = 0, n = 0; for (const c of this.chunks.values()) for (const s of c.secs.values()) { b += s.bytes(); n++; } return { bytes: b, sections: n, columns: this.chunks.size }; }
}
