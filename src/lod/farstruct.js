// 1:1 far structures (Leif 2026-11-29: "real 1:1 castles in the distance, not these ugly LOD castles which are
// blocky"; "preload castles and structures in the distance"; "Why do we need 600k triangles for something miles
// away? ... I meant 1:1 but still optimize it"). Every castle, tower, village and settlement within FAR_R is preloaded
// by the LOD worker (src/lod/structures.js siteSections: the site's real blocks from plan.emit, exactly what chunk
// generation writes, interiors filled, its own lamps' light; cached in IndexedDB) and meshed there by the chunk
// mesher at the voxel resolution its distance needs (src/lodworker.js SITE_LEVELS: the real blocks to 400 m, then 2,
// 4 and 8 blocks per cell: still the real castle, ~1/4, 1/20, 1/100 of the faces; src/lod/farmesh.js). Here they
// are uploaded a slice per frame and drawn with the chunk material patched to the LOD pass (src/lod/fardraw.js):
// hidden per chunk where the real chunk or the real-block surface ring shows the same blocks; a level change
// cross-fades the old mesh into the new one. Their coarse boxes (src/lod.js fillStructs) are skipped once the mesh
// is up. Desktop only (phones keep the boxes); `?nofarstruct` turns it off.
import { FarDraw } from './fardraw.js';
// round 12 (perf builder: Math.hypot allocates on every call in V8, 24-46 MB/s of garbage in flight): sqrt in the per-frame paths
const hypR = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);

export const FAR_R = 3072;                 // blocks: sites preloaded and shown out to here (a block is ~0.2 px there)
const MAX_QUADS = 1500000;                 // over all shown far structures (~3 M triangles; with levels ~0.3 M is usual)
const GRID = 64;                           // cover grid cell (blocks) for the box skip test

export class FarStructs {
  constructor(lod) {
    this.lod = lod; this.enabled = !lod.game.mobile && !new URLSearchParams(location.search).has('nofarstruct');
    this.draw = lod.fdraw || (lod.fdraw = new FarDraw(lod));   // shared with the surface ring (one upload budget)
    this.sites = new Map();                // key -> { key, x0, z0, x1, z1, f, meshes, quads, lights, staged }
    this.quads = 0; this.grid = new Map(); this.lastWant = null;
    this.stats = { got: 0, shown: 0, quads: 0, meshMs: 0, failed: 0, err: null, levels: null };
  }
  get pending() { return this.draw.stage; }
  reset() {
    for (const s of this.sites.values()) this.draw.dispose(s.meshes);
    this.sites.clear(); this.secTop = null; this.topVer = (this.topVer || 0) + 1; this.quads = 0; this.grid.clear(); this.lastWant = null;
  }
  // what the worker should preload: sent when the player moved a good way or turned (worker 0 does structure work)
  want(px, pz, fx, fz, worker, epoch) {
    if (!this.enabled || !worker) return;
    const w = this.lastWant;
    if (w && hypR(px - w.x, pz - w.z) < 96 && fx * w.fx + fz * w.fz > 0.7) return;
    this.lastWant = { x: px, z: pz, fx, fz };
    worker.postMessage({ t: 'sites', epoch, want: { x: px, z: pz, r: FAR_R, fx, fz } });
    // out of range: dropped (the worker sends them again when they come back into range on a later want)
    const gone = [];
    for (const s of [...this.sites.values()]) if (hypR((s.x0 + s.x1) / 2 - px, (s.z0 + s.z1) / 2 - pz) > FAR_R * 1.3) { this.drop(s); this.addTops(s, 0); s.tops = null; this.sites.delete(s.key); gone.push(s.key); this.lod.structDirty = true; }
    if (gone.length) worker.postMessage({ t: 'sitedrop', epoch, keys: gone });
  }
  // a site's mesh at a level arrived: upload it, then cross-fade it with the level it replaces
  receive(m) {
    if (!this.enabled) return;
    if (m.err) { this.stats.failed++; this.stats.err = m.err; }
    this.stats.got++;
    const t0 = performance.now();
    let s = this.sites.get(m.key);
    if (!s) { s = { key: m.key, x0: m.x0, z0: m.z0, x1: m.x1, z1: m.z1, f: 0, meshes: [], quads: 0, lights: null, staged: null }; this.sites.set(m.key, s); }
    if (m.y1 != null) { s.y0 = m.y0; s.y1 = m.y1; }   // the box's height (impostors.js crops its bake to it)
    if (m.parts) { let a = 1e9, b = -1e9; for (const k of ['opaque', 'cutout', 'water']) { const p = m.parts[k]; if (p && p.y1 != null) { a = Math.min(a, p.y0); b = Math.max(b, p.y1); } } if (b >= a) { s.y0 = Math.floor(a); s.y1 = Math.ceil(b) - 1; } }   // the mesh's real height range (the plan box is 0..400)
    if (m.lights && m.lights.length) s.lights = m.lights;
    if (m.tops && !s.tops) { s.tops = m.tops; this.addTops(s, 1); }
    if (!m.parts) { if (!s.meshes.length && !s.staged) this.lod.structDirty = true; return; }
    if (this.quads + (m.quads || 0) - s.quads > MAX_QUADS && m.f <= s.f) return;   // over budget: a finer level waits
    const meshes = this.draw.build(m.parts, m.ox, m.oz, { x0: m.x0, y0: s.y0 ?? m.y0, z0: m.z0, x1: m.x1 + 1, y1: (s.y1 ?? m.y1) + 1, z1: m.z1 + 1 }, 'struct');
    if (!meshes.length) { this.stats.err = this.draw.err; return; }
    for (const me of meshes) me.userData.site = s;   // impostors.js: which site a mesh (or a fading old one) belongs to
    if (s.staged) this.draw.cancel(s.staged.meshes);                 // a newer level overtakes one still uploading
    const staged = s.staged = { meshes, f: m.f, quads: m.quads };
    this.draw.show(meshes, s.meshes, () => {
      if (s.staged !== staged) return;
      const had = s.meshes.length > 0;
      this.quads += staged.quads - s.quads;
      s.meshes = meshes; s.quads = staged.quads; s.f = staged.f; s.staged = null;
      if (!had) this.cover(s, true);
      this.lod.structDirty = true;
      this.count();
    });
    this.stats.meshMs += performance.now() - t0;
  }
  count() {
    const lv = {};
    for (const s of this.sites.values()) if (s.meshes.length) lv[s.f] = (lv[s.f] || 0) + 1;
    this.stats.shown = this.sites.size; this.stats.quads = this.quads; this.stats.levels = lv;
  }
  // per chunk column the highest section any known site writes ('cx,cz' -> sy): world.js band() extends a column's
  // surface band up to it, so the column hands over from the far mesh only when its real tower tops are in
  addTops(s, on) {
    const t = s.tops; if (!t) return;
    const T = this.secTop || (this.secTop = new Map());
    for (let i = 0; i < t.length; i += 3) {
      const k = t[i] + ',' + t[i + 1];
      if (on) { const v = T.get(k); if (v === undefined || t[i + 2] > v) T.set(k, t[i + 2]); continue; }
      T.delete(k);   // dropped sites are far out of range (FAR_R x 1.3), and so is any site overlapping them
    }
    this.topVer = (this.topVer || 0) + 1;
  }
  drop(s) {
    if (s.staged) { this.draw.cancel(s.staged.meshes); s.staged = null; }
    this.draw.hide(s.meshes);
    this.quads -= s.quads; s.meshes = []; s.quads = 0; this.cover(s, false);
    this.count();
  }
  cover(s, on) {
    for (let gz = Math.floor(s.z0 / GRID); gz <= Math.floor(s.z1 / GRID); gz++) for (let gx = Math.floor(s.x0 / GRID); gx <= Math.floor(s.x1 / GRID); gx++) {
      const k = gx * 65536 + gz; let a = this.grid.get(k);
      if (on) { if (!a) this.grid.set(k, a = []); if (!a.includes(s)) a.push(s); } else if (a) { const i = a.indexOf(s); if (i >= 0) a.splice(i, 1); if (!a.length) this.grid.delete(k); }
    }
  }
  // a coarse structure box at (x, z) belongs to a site shown as its real mesh: skip it
  covers(x, z) {
    if (!this.grid.size) return false;
    const a = this.grid.get(Math.floor(x / GRID) * 65536 + Math.floor(z / GRID));
    if (a) for (const s of a) if (x >= s.x0 - 1 && x <= s.x1 + 1 && z >= s.z0 - 1 && z <= s.z1 + 1) return true;
    return false;
  }
}
