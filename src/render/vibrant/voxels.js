// Vibrant path: the voxel occupancy volume around the player, for ray marching in the lighting passes.
// 128 x 64 x 128 cells (R8, 1 MB), toroidal: a cell (x, y, z) lives at texel (x mod 128, y mod 64, z mod 128), so
// moving never shifts data; a 16^3 section is one slot (8 x 4 x 8 slots). Each frame a few slots are (re)written
// from the world's sections: slots whose section changed (block edits), slots that now map to a different section
// as the window follows the player, and sections that had not streamed in yet.
// Values: 255 opaque, ~150 leaves (light filters through), 200 partial solids (slabs, stairs), 0 air / water /
// glass / plants. The window (in world cells) is window.min .. window.min + size; outside it rays see air.
import * as THREE from '../../../vendor/three.module.js';
import { BLOCKS } from '../../blocks.js';

export const VX = 128, VY = 64, VZ = 128;
const SX = VX / 16, SY = VY / 16, SZ = VZ / 16;

export class VoxelVolume {
  constructor(game) {
    this.game = game;
    this.tex = new THREE.Data3DTexture(new Uint8Array(VX * VY * VZ), VX, VY, VZ);
    this.tex.format = THREE.RedFormat; this.tex.type = THREE.UnsignedByteType;
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.unpackAlignment = 1; this.tex.needsUpdate = true;
    this.occ = new Uint8Array(65536); this.refreshTable();
    this.slot = new Array(SX * SY * SZ).fill(null);       // section key held by each slot
    this.dirty = new Set();                                // section keys whose blocks changed
    this.buf = new Uint8Array(4096);
    this.min = new THREE.Vector3(); this.center = null;
    this.stats = { uploads: 0, ms: 0 };
    game.world.blockListeners?.push((x, y, z) => this.dirty.add((x >> 4) + ',' + (y >> 4) + ',' + (z >> 4)));
  }
  refreshTable() {
    this.occ.fill(0);
    for (const d of BLOCKS) {
      if (!d) continue;
      const leaf = /leaves/.test(d.name);
      this.occ[d.id] = leaf ? 150 : d.liquid || d.translucent || d.shape === 'cross' || !d.solid ? 0 : d.opaque && d.shape === 'cube' ? 255 : d.opaque ? 200 : 0;
    }
  }
  // follow the player: the window is centred on the player's section (x, z) and spans 4 sections in y
  update(budget = 6) {
    const g = this.game, w = g.world, p = g.camera.position, t0 = performance.now();
    const pcx = Math.floor(p.x / 16), pcy = Math.floor(p.y / 16), pcz = Math.floor(p.z / 16);
    const x0 = pcx - SX / 2, y0 = pcy - SY / 2 + 1, z0 = pcz - SZ / 2;   // one section below the eye's, two above it
    this.min.set(x0 * 16, y0 * 16, z0 * 16);
    let n = 0;
    // nearest sections first: walk rings outward from the player's section
    const want = this._order || (this._order = (() => { const o = []; for (let z = 0; z < SZ; z++) for (let y = 0; y < SY; y++) for (let x = 0; x < SX; x++) o.push([x, y, z]); o.sort((a, b) => (Math.abs(a[0] - SX / 2 + 0.5) + Math.abs(a[1] - SY / 2 + 0.5) + Math.abs(a[2] - SZ / 2 + 0.5)) - (Math.abs(b[0] - SX / 2 + 0.5) + Math.abs(b[1] - SY / 2 + 0.5) + Math.abs(b[2] - SZ / 2 + 0.5))); return o; })());
    for (const [ix, iy, iz] of want) {
      if (n >= budget) break;
      const cx = x0 + ix, cy = y0 + iy, cz = z0 + iz, key = cx + ',' + cy + ',' + cz;
      const sx = ((cx % SX) + SX) % SX, sy = ((cy % SY) + SY) % SY, sz = ((cz % SZ) + SZ) % SZ, si = sx + sx * 0 + (sy * SX) + sz * SX * SY;
      const held = this.slot[si];
      if (held === key && !this.dirty.has(key)) continue;
      const col = w.chunks?.get?.(w.key(cx, cz)), sec = col?.secs?.get(cy);
      if (!sec && held === key + '!') continue;              // still waiting for that section: already zeroed
      this.fill(sec);
      this.upload(sx * 16, sy * 16, sz * 16);
      this.slot[si] = sec ? key : key + '!'; this.dirty.delete(key); n++;
    }
    this.stats.uploads += n; this.stats.ms = this.stats.ms * 0.9 + (performance.now() - t0) * 0.1;
  }
  fill(sec) {
    const b = this.buf, O = this.occ;
    if (!sec) { b.fill(0); return; }
    if (sec.d === null) { b.fill(O[sec.id] || 0); return; }
    // section order is x + z*16 + y*256; the texture wants x + y*W + z*W*H inside the 16^3 block
    for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) { const s = z * 16 + y * 256, d = y * 16 + z * 256; for (let x = 0; x < 16; x++) b[d + x] = O[sec.get(s + x)] || 0; }
  }
  upload(x, y, z) {
    const r = this.game.renderer, gl = r.getContext(), tex = this.tex;
    let p = r.properties.get(tex);
    if (!p.__webglTexture) { r.initTexture(tex); p = r.properties.get(tex); }
    if (!p.__webglTexture) return;
    r.state.bindTexture(gl.TEXTURE_3D, p.__webglTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, x, y, z, 16, 16, 16, gl.RED, gl.UNSIGNED_BYTE, this.buf);
  }
}
