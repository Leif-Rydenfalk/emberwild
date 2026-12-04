// Vibrant path: the nearest light-emitting blocks (torches, lanterns, lava, glow lichen, fires ...) become traced
// point lights in the chunk shader (up to 8): each lights only what it can see through the voxel volume (a short
// DDA toward it per texel), so walls block it and corners cast pixel shadows. Found by a scan of the sections
// around the player (palette check first), refreshed every 20 frames and on block edits nearby.
import * as THREE from '../../../vendor/three.module.js';
import { BLOCKS } from '../../blocks.js';
import { lightColor } from '../../light.js';
import { flicker, flickerKind, flickerSeed, FK } from '../../flicker.js';   // per-light noise flicker (never a sine)

// w of each colour: the halo weight by flicker kind (halos.js; the traced shaders read rgb only): open flames full,
// a pool of lava next to nothing (12 cells of it would be one hot blob: it blooms by itself), magic soft
const HALO_W = [0.8, 1.0, 0.9, 1.0, 1.15, 0.5, 0.08, 0.55];
export const MAX_LIGHTS = 32;   // every light block within ~24 blocks in practice (GI milestone 1)

export class PointLights {
  constructor(game) {
    this.game = game; this.n = 0; this.t = 0;
    this.pos = Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4());
    this.col = Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4());
    this.base = new Float32Array(MAX_LIGHTS * 3); this.kind = new Uint8Array(MAX_LIGHTS); this.seed = new Uint32Array(MAX_LIGHTS);
    this.emit = new Uint8Array(65536); this.refresh();
    game.world.blockListeners?.push(() => { this.t = 0; });
  }
  refresh() { this.emit.fill(0); this.kindOf = new Uint8Array(65536); for (const d of BLOCKS) if (d && d.light > 0) { this.emit[d.id] = d.light; this.kindOf[d.id] = flickerKind(d); } }
  // every frame: each light's colour = its base colour x its own flicker (flicker.js; the same signal the chunk
  // shader gives that block's flame, so the flame and its light pulse together)
  animate() {
    const t = this.game.world.uniforms.time.value, B = this.base;
    for (let k = 0; k < this.n; k++) { const f = flicker(this.kind[k], this.seed[k], t); this.col[k].set(B[k * 3] * f, B[k * 3 + 1] * f, B[k * 3 + 2] * f, HALO_W[this.kind[k]]); }
  }
  update() {
    if (this.t-- > 0) { this.animate(); return; }
    this.t = 20;
    const g = this.game, w = g.world, p = g.camera.position, E = this.emit, found = [];
    const pcx = Math.floor(p.x / 16), pcy = Math.floor(p.y / 16), pcz = Math.floor(p.z / 16);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const col = w.chunks?.get?.(w.key(pcx + dx, pcz + dz)); if (!col) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const cy = pcy + dy, s = col.secs?.get(cy); if (!s) continue;
        if (s.d === null) {
          const id = s.id, lv = E[id]; if (!lv) continue;
          // Uniform emitting section (e.g. lava ocean): emit nearest cell instead of 4096 identical cells
          const bx = (pcx + dx) * 16, by = cy * 16, bz = (pcz + dz) * 16;
          const nx = Math.max(bx, Math.min(bx + 15, Math.floor(p.x))) + 0.5;
          const ny = Math.max(by, Math.min(by + 15, Math.floor(p.y))) + 0.5;
          const nz = Math.max(bz, Math.min(bz + 15, Math.floor(p.z))) + 0.5;
          found.push([(nx - p.x) ** 2 + (ny - p.y) ** 2 + (nz - p.z) ** 2, nx, ny, nz, lv, id]);
          continue;
        }
        if (s.pal) { let any = false; for (let i = 0; i < s.n; i++) if (E[s.pal[i]]) { any = true; break; } if (!any) continue; }
        const dec = this._dec || (this._dec = new Uint16Array(4096));
        if (typeof s.decode === 'function') s.decode(dec, 0);
        else for (let i = 0; i < 4096; i++) dec[i] = s.get(i);
        const bx = (pcx + dx) * 16, by = cy * 16, bz = (pcz + dz) * 16;
        for (let i = 0; i < 4096; i++) {
          const id = dec[i], lv = E[id]; if (!lv) continue;
          const x = bx + (i & 15) + 0.5, y = by + (i >> 8) + 0.5, z = bz + ((i >> 4) & 15) + 0.5;
          found.push([(x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2, x, y, z, lv, id]);
        }
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    // a lava lake or a portal sheet is dozens of light cells: keep its nearest 6 (the light grid and its glow do the
    // rest), so the torches and lanterns around still get their traced light and halo
    { let lava = 0, magic = 0; const keep = [];
      for (const f of found) { const k = this.kindOf[f[5]]; if (k === FK.LAVA ? ++lava > 6 : k === FK.MAGIC ? ++magic > 12 : false) continue; keep.push(f); if (keep.length >= MAX_LIGHTS) break; }
      found.length = 0; found.push(...keep); }
    this.n = Math.min(MAX_LIGHTS, found.length);
    for (let k = 0; k < this.n; k++) {
      const [, x, y, z, lv, id] = found[k], c = lightColor(BLOCKS[id]);
      // lightColor is perceptual (sRGB-like, light.js); the traced lights add linear radiance, so decode (2.2) here
      this.pos[k].set(x, y, z, lv); this.base[k * 3] = Math.pow(c[0], 2.2); this.base[k * 3 + 1] = Math.pow(c[1], 2.2); this.base[k * 3 + 2] = Math.pow(c[2], 2.2);
      this.kind[k] = this.kindOf[id]; this.seed[k] = flickerSeed(Math.floor(x), Math.floor(y), Math.floor(z));
    }
    this.animate();
    const u = w.uniforms; if (u.pLightN) u.pLightN.value = this.n;
  }
}
