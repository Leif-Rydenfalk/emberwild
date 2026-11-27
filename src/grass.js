// Pixel-blade vegetation with wind (the renderer side of VEGF v1, src/flora/vegparams.js).
// Every small plant with a vegetation species (grass tufts, tall grass, ferns, flowers, bushes, reeds,
// cattails, seagrass, kelp, vines, mushrooms) is drawn near the camera as its own blades instead of the
// mesher's two crossed planes. vegBlades(id, x, y, z) rebuilds the plant from its position hash (no two alike):
// per blade base (px), height (px), tip offset, curl, width, shade, flower head, part, up/hanging. A blade is a
// column of 1-pixel segments; segment k sits at base + tip * t^(1+curl), t = (k+0.5)/h, w pixels wide,
// billboarded around the vertical, coloured from the plant's own texture (a texture column per blade, rows
// by height, so flower heads keep their painted petals).
// Wind (vertex shader): weight = t^1.5 * sway * (1 - 0.7 * stiffness) per segment, times a global wind
// (direction, strength; game.wind or a slow drift; rain raises it), gusts rolling across the land as a
// low-frequency wave, flutter by the instance phase; water plants follow a slow current. Displacements and
// time are quantised (1/16 block, 8 Hz) so the motion stays pixel art.
// Budget: one instanced draw per geometry size (16 or 32 segments), plants within R (desktop 24, phones 12)
// rescanned one or two chunk columns per frame (the section palette skips columns without plants), blades
// fade out (dithered) over the last 40 % of R while the chunk shader fades the crossed planes in over the same
// band (world.js, tileInfo flag 16).
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { TONE_GLSL } from './sky.js';
import { vegSpec, vegBlades, vegInstance, BLADE_STRIDE, I_SWAY, I_STIFF, I_PHASE, I_WATER } from './flora/vegparams.js';

// a plant drawn as blades (its crossed planes fade out near the camera): any block with a VEGF species,
// including the draw-nothing top halves of two-block plants
export const isBladePlant = (d) => { if (!d || d.shape !== 'cross') return false; try { return !!vegSpec(d.id); } catch (e) { return false; } };
const STRIDE = 20;

const VERT = (SEGS) => `
attribute vec4 ipos;     // x, y, z (block bottom-centre of the base, world), height px
attribute vec4 itip;     // tip offset x, z (px), curl, width px
attribute vec4 iveg;     // wind weight at the tip (blocks), phase 0..1, water 0/1, up (+1) / hanging (-1)
attribute vec4 iinfo;    // atlas tile, texture column 0..15, shade -1..1, part
attribute vec2 ilight;   // sky 0..1, block 0..1
attribute float seg;     // segment index 0..${SEGS - 1}
uniform float time, gR, windStr; uniform vec2 windDir;
varying vec2 vUv; varying vec2 vL; varying float vFade; varying float vTile; varying vec3 vW; varying float vT; varying float vShade;
void main(){
  float h = ipos.w, k = seg;
  if (k >= h) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }        // unused segments collapse
  float t = (k + 0.5) / h, bend = pow(t, 1.0 + itip.z), ts = floor(time * 8.0) / 8.0;
  // gusts roll across the land along the wind; flutter from the instance phase
  float gust = 0.5 + 0.5 * sin(dot(ipos.xz, windDir) * 0.045 - ts * 1.25 + sin(dot(ipos.xz, vec2(0.023, 0.037)) + ts * 0.35) * 1.8);
  float ph = iveg.y * 6.2832;
  float wv = iveg.z > 0.5 ? (0.6 + 0.4 * sin(ts * 0.9 + ph + dot(ipos.xz, vec2(0.21, 0.17))))
                         : windStr * (0.35 + 0.65 * gust) + windStr * 0.35 * sin(ts * 3.3 + ph);
  vec2 wd = iveg.z > 0.5 ? vec2(0.8, 0.6) : windDir;
  vec2 d = wd * (pow(t, 1.5) * iveg.x * 16.0 * wv);                  // weight is in block units at the tip
  vec2 off = (itip.xy * bend + d) / 16.0;
  off = floor(off * 16.0 + 0.5) / 16.0;                                 // pixel steps
  vec3 base = vec3(ipos.x + off.x, ipos.y + (iveg.w > 0.0 ? (k + position.y) / 16.0 : 1.0 - (k + position.y) / 16.0), ipos.z + off.y);
  vec2 toCam = cameraPosition.xz - base.xz; float dist = length(toCam); toCam /= max(dist, 1e-3);
  vec3 w = base + vec3(-toCam.y, 0.0, toCam.x) * (position.x * itip.w / 16.0);
  vW = w; vT = t; vShade = iinfo.z;
  vUv = vec2((iinfo.y + 0.5) / 16.0, iveg.w > 0.0 ? t : 1.0 - t);   // texture rows by height: flower heads keep their petals
  vTile = iinfo.x; vL = ilight;
  vFade = 1.0 - smoothstep(gR * 0.6, gR, dist);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const FRAG = `
uniform sampler2D atlas, tileInfo, tintMap; uniform float cols, rows;
uniform vec3 skyLight, ambient, keyDir, keyRad, torchLight, fogColor; uniform float fogNear, fogFar;
varying vec2 vUv; varying vec2 vL; varying float vFade; varying float vTile; varying vec3 vW; varying float vT; varying float vShade;
${TONE_GLSL}
float dith(vec2 p){ return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  if (dith(gl_FragCoord.xy) > vFade) discard;                // dithered fade (the crossed planes fade in, world.js)
  float tc = mod(vTile, cols), tr = floor(vTile / cols);
  float row = clamp(floor(vUv.y * 16.0), 0.0, 15.0);
  vec2 uv = vec2((tc + vUv.x) / cols, 1.0 - (tr + 1.0 - (row + 0.5) / 16.0) / rows);
  vec4 t = texture2D(atlas, uv);
  if (t.a < 0.3) {                                            // the painted column is empty here: nearest opaque texel below
    t = texture2D(atlas, vec2((tc + 0.5) / cols, uv.y));
    if (t.a < 0.3) t = texture2D(atlas, vec2((tc + vUv.x) / cols, 1.0 - (tr + 1.0 - 0.5 / 16.0) / rows));
    if (t.a < 0.3) discard;
  }
  // grass / foliage tint exactly like the chunk shader (tileInfo kind + default tint, biome tint map)
  ivec2 TI = ivec2(int(mod(vTile, 1024.0)), int(floor(vTile / 1024.0)) * 8);
  vec4 info = floor(texelFetch(tileInfo, TI, 0) * 255.0 + 0.5);
  int kind = int(info.b);
  if (abs(t.a * 255.0 - 254.0) > 0.5 && kind > 0) {
    vec3 tintDef = texelFetch(tileInfo, TI + ivec2(0, 7), 0).rgb * 2.55;
    vec3 tm = (kind == 1 || kind == 2) ? tintDef * texelFetch(tintMap, ivec2(mod(floor(vW.x), 1024.0), mod(floor(vW.z), 1024.0)), 0).rgb * 2.0 : tintDef;
    t.rgb *= pow(tm, vec3(2.2));
  }
  t.rgb *= 1.0 + vShade * 0.22;                               // the blade's own shade along the palette
  // HDR light (world.js units): sky ambient, the key light through the translucent blade, torches; darker
  // toward the root (self-shadow of the tuft)
  float sky = vL.x, b = vL.y * vL.y;
  float root = mix(0.5, 1.0, vT);
  vec3 light = (skyLight * sky * sky + keyRad * 0.6 * smoothstep(0.8, 1.0, sky) * max(keyDir.y, 0.15) + torchLight * vec3(1.0, 0.66, 0.42) * b + ambient) * root;
  vec3 c = t.rgb * light;
  float f = smoothstep(fogNear, fogFar, distance(vW, cameraPosition));
  gl_FragColor = vec4(ewOut(mix(c, fogColor, f)), 1.0);
}`;

function bladeGeometry(SEGS) {
  const pos = [], segA = [], idx = [];
  for (let s = 0; s < SEGS; s++) {
    const b = s * 4;
    pos.push(-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0); segA.push(s, s, s, s);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('seg', new THREE.Float32BufferAttribute(segA, 1)); g.setIndex(idx);
  return g;
}

export class Grass {
  constructor(game) {
    this.game = game;
    const mob = !!game.mobile;
    this.R = mob ? 12 : 24; this.maxBlades = mob ? 8 : 12; this.max = mob ? 12000 : 60000;
    this.enabled = true;
    const wu = game.world.uniforms;
    this.u = { time: wu.time, gR: { value: this.R }, windStr: { value: 0.6 }, windDir: { value: new THREE.Vector2(0.8, 0.6) },
      atlas: wu.atlas, tileInfo: wu.tileInfo, tintMap: wu.tintMap, cols: wu.cols, rows: wu.rows,
      skyLight: wu.skyLight, ambient: wu.ambient, keyDir: wu.keyDir, keyRad: wu.keyRad, torchLight: wu.torchLight,
      fogColor: wu.fogColor, fogNear: wu.fogNear, fogFar: wu.fogFar, exposure: wu.exposure, toneInline: wu.toneInline };
    // two sizes: 16 segments (plants up to one block) and 32 (two-block plants), each one instanced draw
    this.sets = [16, 32].map((S) => {
      const g = bladeGeometry(S), data = new Float32Array((S === 16 ? this.max : this.max >> 3) * STRIDE);
      const ib = new THREE.InstancedInterleavedBuffer(data, STRIDE); ib.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('ipos', new THREE.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute('itip', new THREE.InterleavedBufferAttribute(ib, 4, 4));
      g.setAttribute('iveg', new THREE.InterleavedBufferAttribute(ib, 4, 8)); g.setAttribute('iinfo', new THREE.InterleavedBufferAttribute(ib, 4, 12));
      g.setAttribute('ilight', new THREE.InterleavedBufferAttribute(ib, 2, 16));
      g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT(S), fragmentShader: FRAG, side: THREE.DoubleSide }));
      mesh.frustumCulled = false; mesh.renderOrder = 0.5; mesh.name = 'grass' + S;
      game.scene.add(mesh);
      return { S, g, data, ib, mesh, cap: data.length / STRIDE };
    });
    this.mesh = this.sets[0].mesh;   // main.js reads .visible
    this.plant = new Uint8Array(65536);
    this.refreshIds();
    this.cols = new Map(); this.queue = []; this.dirty = false; this.frame = 0; this.qi = 0;
    this.stats = { blades: 0, tall: 0, scanMs: 0 };
    this._bl = [];
    // columns are scanned once when they come into range and again only after a block in them changes
    this.dirtyCols = new Set();
    game.world.blockListeners?.push((x, y, z) => { const k = (x >> 4) + ',' + (z >> 4); if (this.cols.has(k)) this.dirtyCols.add(k); });
  }
  refreshIds() { this.plant.fill(0); for (const d of BLOCKS) if (isBladePlant(d)) this.plant[d.id] = 1; this._opaque = new Map(); }
  // texture columns of a tile that hold any opaque pixel (blades take their colours from those)
  columnsOf(tile) {
    let v = this._opaque.get(tile); if (v) return v;
    v = [];
    try {
      const cv = this.game.atlasCanvas, COLS = this.u.cols.value, g = cv.getContext('2d');
      const px = g.getImageData((tile % COLS) * 16, Math.floor(tile / COLS) * 16, 16, 16).data;
      for (let x = 0; x < 16; x++) { let any = false; for (let y = 0; y < 16; y++) if (px[(y * 16 + x) * 4 + 3] > 80) { any = true; break; } if (any) v.push(x); }
    } catch (e) { /* no canvas (tests) */ }
    if (!v.length) v = [6, 7, 8, 9];
    this._opaque.set(tile, v); return v;
  }
  // one chunk column: blade instances [short..., tall...] for plants in the sections near the camera's height
  scanColumn(cx, cz, py) {
    const w = this.game.world, c = w.chunks?.get?.(w.key(cx, cz)) || w.column?.(cx, cz);
    const short = [], tall = [];
    if (!c || !c.secs) return { short, tall };
    const P = this.plant, bl = this._bl, inst = new Float32Array(16);
    for (const [cy, s] of c.secs) {
      if (Math.abs(cy * 16 + 8 - py) > 28) continue;
      if (s.d === null) { if (!P[s.id]) continue; }
      else if (s.pal) { let any = false; for (let i = 0; i < s.n; i++) if (P[s.pal[i]]) { any = true; break; } if (!any) continue; }
      for (let i = 0; i < 4096; i++) {
        const id = s.get(i); if (!P[id]) continue;
        const x = cx * 16 + (i & 15), y = cy * 16 + (i >> 8), z = cz * 16 + ((i >> 4) & 15);
        if (!vegInstance(id, x, y, z, inst)) continue;             // top half of a two-block plant: nothing
        const n = Math.min(this.maxBlades, vegBlades(id, x, y, z, bl));
        const d = BLOCKS[id], tile = d.tiles?.side ?? 0, colsT = this.columnsOf(tile);
        const v = w._light ? w._light(x, y, z) : 0xF0, sky = v < 0 ? 1 : (v >> 4) / 15, blk = v < 0 ? 0 : (v & 15) / 15;
        const weight = inst[I_SWAY] * (1 - 0.7 * inst[I_STIFF]), phase = inst[I_PHASE], water = inst[I_WATER] ? 1 : 0;
        for (let b = 0; b < n; b++) {
          const o = b * BLADE_STRIDE, h = Math.max(1, Math.min(32, Math.round(bl[o + 2])));
          const main = bl[o + 10] === 1 && bl[o + 8] > 0;
          const col = main ? 8 : colsT[(b * 7 + (Math.abs(x * 31 + z * 17) | 0)) % colsT.length];
          (h > 16 ? tall : short).push(x + bl[o] / 16, y, z + bl[o + 1] / 16, h, bl[o + 3], bl[o + 4], bl[o + 5], bl[o + 6],
            weight, phase, water, bl[o + 11], tile, col, bl[o + 7], bl[o + 10], sky, blk, 0, 0);
        }
      }
    }
    return { short, tall };
  }
  update(dt) {
    const g = this.game, cam = g.camera, w = g.world;
    const on = this.enabled && g.playing;
    for (const st of this.sets) st.mesh.visible = on;
    if (!on) return;
    const t0 = performance.now();
    // wind: game.wind = { dir: [x, z], strength } (weather) or a slow drifting breeze; rain raises it
    const tm = this.u.time.value, wd = g.wind?.dir, ws = g.wind?.strength;
    if (wd) this.u.windDir.value.set(wd[0], wd[1]).normalize(); else this.u.windDir.value.set(Math.cos(tm * 0.01 + 0.6), Math.sin(tm * 0.01 + 0.6));
    this.u.windStr.value = ws ?? (0.6 + 0.3 * Math.sin(tm * 0.05) + (g.sky?.weather?.rain || 0) * 0.7);
    const pcx = Math.floor(cam.position.x / 16), pcz = Math.floor(cam.position.z / 16), rc = Math.ceil(this.R / 16);
    const key = pcx + ',' + pcz + ',' + w.dim;
    if (key !== this._key) {
      this._key = key; this.queue = [];
      for (let dz = -rc; dz <= rc; dz++) for (let dx = -rc; dx <= rc; dx++) this.queue.push([pcx + dx, pcz + dz]);
      this.queue.sort((a, b) => Math.hypot(a[0] - pcx, a[1] - pcz) - Math.hypot(b[0] - pcx, b[1] - pcz));
      for (const k of [...this.cols.keys()]) { const [x, z] = k.split(',').map(Number); if (Math.abs(x - pcx) > rc || Math.abs(z - pcz) > rc) { this.cols.delete(k); this.dirty = true; } }
      this.qi = 0;
    }
    // scan columns not yet seen (nearest first; a column that has not streamed in yet is retried), and columns
    // where a block changed; at most one or two per frame. Steady state: no scanning at all.
    const per = g.mobile ? 1 : 2; let done = 0;
    for (const k of this.dirtyCols) { if (done >= per) break; const [cx, cz] = k.split(',').map(Number); this.cols.set(k, this.scanColumn(cx, cz, cam.position.y)); this.dirtyCols.delete(k); this.dirty = true; done++; }
    while (done < per && this.qi < this.queue.length) {
      const [cx, cz] = this.queue[this.qi++], k = cx + ',' + cz;
      if (this.cols.has(k)) continue;
      const col = w.chunks?.get?.(w.key(cx, cz)); if (!col) { this.queue.push([cx, cz]); if (this.queue.length > 400) this.qi = this.queue.length; continue; }
      this.cols.set(k, this.scanColumn(cx, cz, cam.position.y)); this.dirty = true; done++;
    }
    // the eye moved a lot vertically (a cliff, a cave): rescan everything at the new height band
    if (Math.abs(cam.position.y - (this._py ?? cam.position.y)) > 12) { this._py = cam.position.y; this.cols.clear(); this.qi = 0; this.dirty = true; }
    this._py ??= cam.position.y;
    if (this.dirty && (this.frame++ % 4 === 0)) {
      for (const [si, st] of this.sets.entries()) {
        let o = 0; const D = st.data, cap = st.cap * STRIDE;
        for (const r of this.cols.values()) { const a = si ? r.tall : r.short, m = Math.min(a.length, cap - o); for (let i = 0; i < m; i++) D[o + i] = a[i]; o += m; if (o >= cap) break; }
        st.g.instanceCount = o / STRIDE; st.ib.clearUpdateRanges(); st.ib.addUpdateRange(0, o); st.ib.needsUpdate = true;
      }
      this.stats.blades = this.sets[0].g.instanceCount; this.stats.tall = this.sets[1].g.instanceCount; this.dirty = false;
    }
    this.stats.scanMs = this.stats.scanMs * 0.9 + (performance.now() - t0) * 0.1;
  }
}
