// Vibrant path: the voxel occupancy volume around the player, for ray marching in the lighting passes.
// 128 x 64 x 128 cells (R8, 1 MB), toroidal: a cell (x, y, z) lives at texel (x mod 128, y mod 64, z mod 128), so
// moving never shifts data; a 16^3 section is one slot (8 x 4 x 8 slots). Each frame a few slots are (re)written
// from the world's sections: slots whose section changed (block edits), slots that now map to a different section
// as the window follows the player, and sections that had not streamed in yet.
// R: 255 opaque, ~150 leaves (light filters through), 200 partial solids (slabs, stairs), 0 air / water /
// glass / plants. The window (in world cells) is window.min .. window.min + size; outside it rays see air.
import * as THREE from '../../../vendor/three.module.js';
import * as core from '../../core/core.js';
import { BLOCKS } from '../../blocks.js';
import { lightColor } from '../../light.js';

export const VX = 128, VY = 64, VZ = 128;
const SX = VX / 16, SY = VY / 16, SZ = VZ / 16;

export class VoxelVolume {
  constructor(game) {
    this.game = game;
    // RGBA: R occupancy, GBA the block's average colour (sRGB) for one-bounce light (milestone b); 4 MB
    this.tex = new THREE.Data3DTexture(new Uint8Array(VX * VY * VZ * 4), VX, VY, VZ);
    this.tex.format = THREE.RGBAFormat; this.tex.type = THREE.UnsignedByteType;
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.unpackAlignment = 1; this.tex.needsUpdate = true;
    // emission (GI): rgb = the light colour x level / 15, a = level / 15, for every light-emitting block
    this.etex = new THREE.Data3DTexture(new Uint8Array(VX * VY * VZ * 4), VX, VY, VZ);
    this.etex.format = THREE.RGBAFormat; this.etex.type = THREE.UnsignedByteType;
    this.etex.minFilter = this.etex.magFilter = THREE.NearestFilter; this.etex.unpackAlignment = 1; this.etex.needsUpdate = true;
    this.ebuf = new Uint8Array(4096 * 4);
    this.occ = new Uint8Array(65536); this.alb = new Uint8Array(65536 * 3); this.emi = new Uint8Array(65536 * 4); this.refreshTable();
    this.slot = new Array(SX * SY * SZ).fill(null);       // section key held by each slot
    this.dirty = new Set();                                // section keys whose blocks changed
    this.buf = new Uint8Array(4096 * 4);
    this.min = new THREE.Vector3(); this.center = null;
    this.stats = { uploads: 0, ms: 0, wasmFills: 0 };
    this._wasmTbl = false; this._emiOn = false;
    game.world.blockListeners?.push((x, y, z) => this.dirty.add((x >> 4) + ',' + (y >> 4) + ',' + (z >> 4)));
  }
  refreshTable() {
    this._wasmTbl = false;
    this.occ.fill(0); this.alb.fill(128); this.emi.fill(0);
    let px = null, COLS = 32;
    try { const cv = this.game.atlasCanvas; COLS = cv.width / 16; px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height); } catch (e) { px = null; }
    for (const d of BLOCKS) {
      if (!d) continue;
      if (px && d.tiles) {   // average colour of the block's top tile (grass and leaves get a green, their tint is per biome)
        const t = d.tiles.top ?? d.tiles.side, x0 = (t % COLS) * 16, y0 = Math.floor(t / COLS) * 16; let r = 0, gg = 0, b = 0, n = 0;
        for (let y = 0; y < 16; y += 2) for (let x = 0; x < 16; x += 2) { const o = ((y0 + y) * px.width + x0 + x) * 4; if (px.data[o + 3] < 40) continue; r += px.data[o]; gg += px.data[o + 1]; b += px.data[o + 2]; n++; }
        if (n) { const tint = /grass|leaves|fern|vine/.test(d.name) ? [0.62, 1.0, 0.5] : [1, 1, 1]; this.alb[d.id * 3] = r / n * tint[0]; this.alb[d.id * 3 + 1] = gg / n * tint[1]; this.alb[d.id * 3 + 2] = b / n * tint[2]; }
      }
      if (d.light > 0) { const c = lightColor(d), k = d.light / 15; this.emi[d.id * 4] = c[0] * k * 255; this.emi[d.id * 4 + 1] = c[1] * k * 255; this.emi[d.id * 4 + 2] = c[2] * k * 255; this.emi[d.id * 4 + 3] = k * 255; }
      const leaf = /leaves/.test(d.name);
      // marker 6: a liquid emitter (lava): rays stop and take its glow without it blocking light
      this.occ[d.id] = d.liquid && d.light > 0 ? 6 : leaf ? 150 : d.liquid || d.translucent || d.shape === 'cross' || !d.solid ? 0 : d.opaque && d.shape === 'cube' ? 255 : d.opaque ? 200 : 0;
    }
  }
  // follow the player: the window is centred on the player's section (x, z) and spans 4 sections in y
  // withEmi: false when Vibrant GI is off (water reflections only read `tex`, never `etex` — skips 50% of 3D uploads)
  update(budget = 6, withEmi = true) {
    if (withEmi && !this._emiOn) { this._emiOn = true; this.slot.fill(null); this._done = false; }
    else if (!withEmi) this._emiOn = false;
    const g = this.game, w = g.world, p = g.camera.position, t0 = performance.now();
    const pcx = Math.floor(p.x / 16), pcy = Math.floor(p.y / 16), pcz = Math.floor(p.z / 16);
    const x0 = pcx - SX / 2, y0 = pcy - SY / 2 + 1, z0 = pcz - SZ / 2;   // one section below the eye's, two above it
    this.min.set(x0 * 16, y0 * 16, z0 * 16);
    // nothing to do (round 8, main-thread budget on Leif's M1): the same section as the last full pass, no block changed and
    // that pass found every slot current: skip the walk (it built a key string per slot every frame). A pass that left
    // slots waiting for their section looks again twice a second
    const now = performance.now(), here = pcx === this._px && pcy === this._py && pcz === this._pz;
    if (here && !this.dirty.size && this._done && (!this._waiting || now - this._scanT < 500)) return;
    this._px = pcx; this._py = pcy; this._pz = pcz; this._scanT = now;
    let n = 0, waiting = false;
    // nearest sections first: walk rings outward from the player's section
    const want = this._order || (this._order = (() => { const o = []; for (let z = 0; z < SZ; z++) for (let y = 0; y < SY; y++) for (let x = 0; x < SX; x++) o.push([x, y, z]); o.sort((a, b) => (Math.abs(a[0] - SX / 2 + 0.5) + Math.abs(a[1] - SY / 2 + 0.5) + Math.abs(a[2] - SZ / 2 + 0.5)) - (Math.abs(b[0] - SX / 2 + 0.5) + Math.abs(b[1] - SY / 2 + 0.5) + Math.abs(b[2] - SZ / 2 + 0.5))); return o; })());
    for (const [ix, iy, iz] of want) {
      if (n >= budget) break;
      const cx = x0 + ix, cy = y0 + iy, cz = z0 + iz, key = cx + ',' + cy + ',' + cz;
      const sx = ((cx % SX) + SX) % SX, sy = ((cy % SY) + SY) % SY, sz = ((cz % SZ) + SZ) % SZ, si = sx + (sy * SX) + sz * SX * SY;
      const held = this.slot[si];
      if (held === key && !this.dirty.has(key)) continue;
      const col = w.chunks?.get?.(w.key(cx, cz)), sec = col?.secs?.get(cy);
      if (!sec && held === key + '!') { waiting = true; continue; }   // still waiting for that section: already zeroed
      this.fill(sec, withEmi);
      this.upload(sx * 16, sy * 16, sz * 16, withEmi);
      this.slot[si] = sec ? key : key + '!'; this.dirty.delete(key); n++; if (!sec) waiting = true;
    }
    this._done = n < budget; this._waiting = waiting;
    if (this._done) this.dirty.clear();   // a full pass handled every changed section in the window; the rest lie outside it
    this.stats.uploads += n; this.stats.ms = this.stats.ms * 0.9 + (performance.now() - t0) * 0.1;
  }
  fill(sec, withEmi = true) {
    const b = this.buf, e = this.ebuf, O = this.occ, A = this.alb, M = this.emi;
    if (core.hasVoxFill()) {
      if (!this._wasmTbl) this._wasmTbl = core.voxSetTables(O, A, M);
      if (this._wasmTbl) {
        if (!sec) core.voxFill(-2, withEmi, b, e);
        else if (sec.d === null) core.voxFill(sec.id, withEmi, b, e);
        else {
          const dst = core.voxSecView();
          if (typeof sec.decode === 'function') sec.decode(dst, 0);
          else for (let i = 0; i < 4096; i++) dst[i] = sec.get(i);
          core.voxFill(-1, withEmi, b, e);
        }
        this.stats.wasmFills = (this.stats.wasmFills || 0) + 1;
        return;
      }
    }
    if (!sec) { b.fill(0); if (withEmi) e.fill(0); return; }
    const put = withEmi
      ? (o, id) => { b[o] = O[id] || 0; b[o + 1] = A[id * 3]; b[o + 2] = A[id * 3 + 1]; b[o + 3] = A[id * 3 + 2]; e[o] = M[id * 4]; e[o + 1] = M[id * 4 + 1]; e[o + 2] = M[id * 4 + 2]; e[o + 3] = M[id * 4 + 3]; }
      : (o, id) => { b[o] = O[id] || 0; b[o + 1] = A[id * 3]; b[o + 2] = A[id * 3 + 1]; b[o + 3] = A[id * 3 + 2]; };
    if (sec.d === null) { for (let i = 0; i < 4096; i++) put(i * 4, sec.id); return; }
    // section order is x + z*16 + y*256; the texture wants x + y*W + z*W*H inside the 16^3 block
    for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) { const s = z * 16 + y * 256, d = y * 16 + z * 256; for (let x = 0; x < 16; x++) put((d + x) * 4, sec.get(s + x)); }
  }
  upload(x, y, z, withEmi = true) {
    const r = this.game.renderer, gl = r.getContext();
    const uploadOne = (tex, data) => {
      let p = r.properties.get(tex);
      if (!p.__webglTexture) { r.initTexture(tex); p = r.properties.get(tex); }
      if (!p.__webglTexture) return;
      r.state.bindTexture(gl.TEXTURE_3D, p.__webglTexture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, x, y, z, 16, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, data);
    };
    uploadOne(this.tex, this.buf);
    if (withEmi) uploadOne(this.etex, this.ebuf);
  }
}
