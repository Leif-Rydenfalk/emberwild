// Particles (2026-11-29; Leif: "particles need to be reworked and look realistic, like those small colorful circular ones
// that don't fit the rest of the game; I think they have to do with the magic system"): one renderer for every
// particle in the game, pixel art like the blocks.
//   - instanced camera-facing quads (one draw call, 4000 at most, cheap on phones), each an 8x8-texel sprite from the
//     procedural particle atlas below, or a 4x4-texel window of a block's own texture (break / dig chips, classic)
//   - alpha-tested, opaque, depth-written: no sorting, composites right with water and glass (they draw after it
//     and read the depth). Fading dissolves the sprite texel by texel instead of blending; chips shrink (classic)
//   - lit by the light field where they are (sky.js lightRGBAt: dark at night, warm by a torch); emissive ones carry
//     HDR colour and bloom softly (kept near 1-2x, never a glowing blob)
//   - motion: gravity, air drag (embers slow, smoke reaches a terminal rise), buoyancy (negative gravity), wind drift
//     and flutter (flag 2), a slow swirl round the spawn point for magic, spin for leaves and runes, frame animation
//     (smoke puffs grow and tear, flames lick, moths beat)
//   - magic reads mysterious: faint runes and slow motes that fade, never confetti
// Public surface kept from the old sky.js Particles (main.js, ambientfx.js, mobs, magic call it): add(), chips(),
// burst(), dust(), crit(), puff(), sparks(), knock(), sweep(), smoke(), spark(), update(), setAtlas(), u.cols, max, n,
// pos (mobile.js caps by pos.length / 3), flag, nearKill, wind, world. New: emit(o) and the named emitters below.
import * as THREE from '../vendor/three.module.js';
import * as core from './core/core.js';
import { TONE_GLSL, lightRGBAt } from './sky.js';

// sprite indices in the particle atlas (16 x 16 sprites of 8 x 8 texels; frames of one kind sit side by side)
export const SPR = { SHARD: 0, SMOKE: 1, FLAME: 4, DUST: 7, SPARK: 8, DROP: 9, RING: 10, BUBBLE: 11, STAR: 12, FLAKE: 13, LEAF: 14, PETAL: 15,
  RUNE: 16, WISP: 24, MOTE: 33, ASH: 26, MOTH: 27, HEART: 29, GLINT: 30, GLOOM: 31, FEATHER: 32, STREAK: 35 };
// MOTE is a pixel glimmer (a tiny cross that twinkles down to one texel), not the old round dot (25, kept unused)
export const RUNES = 8, SMOKE_FRAMES = 3, FLAME_FRAMES = 3, MOTH_FRAMES = 2, MOTE_FRAMES = 2;
// magic colour, muted: pulled toward its own grey and kept dim, so a place's colour reads as a hint, never confetti
export function mute(c, k = 1, m = 0.45) {
  const l = c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
  return c.setRGB((c.r + (l - c.r) * m) * k, (c.g + (l - c.g) * m) * k, (c.b + (l - c.b) * m) * k);
}
// the art: '#' full, '+' 0.8, '-' 0.6, ':' 0.4 of the particle's colour; '.' transparent
const ART = [
  /* 0 SHARD */ ['........', '..###...', '.#####..', '.####+..', '.####...', '..##....', '...#....', '........'],
  /* 1 SMOKE */ ['........', '...##...', '..#+##..', '..####..', '.#####..', '..###...', '........', '........'],
  /* 2 */ ['..####..', '.#+####.', '##++###.', '#######.', '.######.', '.#####..', '..###...', '........'],
  /* 3 */ ['.##.###.', '#+#####.', '##.#####', '#######.', '.##.###.', '.######.', '..#.##..', '........'],
  /* 4 FLAME */ ['........', '...:....', '...-....', '..-+-...', '..+#+...', '.-###-..', '.-###-..', '..---...'],
  /* 5 */ ['...:....', '...-....', '..:+:...', '..-#-...', '.-+#+-..', '.-###-..', '..###...', '..---...'],
  /* 6 */ ['........', '....:...', '...-....', '..:+-...', '..-#+...', '.-###...', '.-##-...', '..--....'],
  /* 7 DUST */ ['........', '..-.-...', '.-+-+-..', '.-+++-..', '..-+-...', '...-....', '........', '........'],
  /* 8 SPARK */ ['........', '........', '...#....', '..###...', '...#....', '........', '........', '........'],
  /* 9 DROP */ ['........', '...#....', '...#....', '..###...', '..###...', '...#....', '........', '........'],
  /* 10 RING */ ['........', '..####..', '.#....#.', '.#....#.', '.#....#.', '..####..', '........', '........'],
  /* 11 BUBBLE */ ['........', '..----..', '.-#..-..', '.-...-..', '.-...-..', '..---...', '........', '........'],
  /* 12 STAR */ ['........', '...#....', '..-#-...', '.##+##..', '..-#-...', '...#....', '........', '........'],
  /* 13 FLAKE */ ['...#....', '.#.#.#..', '..-#-...', '###+###.', '..-#-...', '.#.#.#..', '...#....', '........'],
  /* 14 LEAF */ ['........', '....###.', '..#####.', '.######.', '.#####..', '.###....', '#-......', '........'],
  /* 15 PETAL */ ['........', '........', '..##....', '.####...', '.####...', '..##....', '........', '........'],
  /* 16 RUNE */ ['..#.....', '..##....', '..#.#...', '..#..#..', '..#.#...', '..##....', '..#.....', '........'],
  /* 17 */ ['.#...#..', '..#.#...', '...#....', '...#....', '...#....', '...#....', '........', '........'],
  /* 18 */ ['..####..', '..#.....', '..####..', '.....#..', '..####..', '........', '........', '........'],
  /* 19 */ ['...#....', '..#.#...', '.#...#..', '.#####..', '...#....', '...#....', '........', '........'],
  /* 20 */ ['...##...', '..##....', '.##.....', '..###...', '....##..', '.....#..', '..###...', '........'],
  /* 21 */ ['...#....', '..#.#...', '.#.#.#..', '..#.#...', '...#....', '...#....', '........', '........'],
  /* 22 */ ['.#...#..', '..#.#...', '...#....', '..#.#...', '.#...#..', '...#....', '...#....', '........'],
  /* 23 */ ['..###...', '.#...#..', '.#.#.#..', '.#...#..', '..###...', '...#....', '........', '........'],
  /* 24 WISP */ ['........', '...:....', '..:-:...', '.:-+-:..', '.:+#+:..', '.:-+-:..', '..:-:...', '...:....'],
  /* 25 MOTE */ ['........', '........', '...::...', '..:##:..', '..:##:..', '...::...', '........', '........'],
  /* 26 ASH */ ['........', '........', '..##....', '.###....', '..#.....', '........', '........', '........'],
  /* 27 MOTH */ ['........', '.#...#..', '.##.##..', '..###...', '..###...', '.#...#..', '........', '........'],
  /* 28 */ ['........', '........', '..#.#...', '..###...', '..###...', '..#.#...', '........', '........'],
  /* 29 HEART */ ['........', '.##.##..', '#######.', '#######.', '.#####..', '..###...', '...#....', '........'],
  /* 30 GLINT */ ['........', '...#....', '...-....', '.#-#-#..', '...-....', '...#....', '........', '........'],
  /* 31 GLOOM */ ['........', '..##....', '.####...', '.##.##..', '..####..', '...##...', '........', '........'],
  /* 32 FEATHER */ ['........', '.....#..', '....##..', '...##...', '..###...', '.##.....', '#.......', '........'],
  /* 33 MOTE */ ['........', '........', '...:....', '..:#:...', '...:....', '........', '........', '........'],
  /* 34 */ ['........', '........', '........', '...+....', '........', '........', '........', '........'],
  /* 35 STREAK */ ['...:....', '...-....', '...-....', '...+....', '...+....', '...#....', '...#....', '........'],
];
const SHADE = { '#': 255, '+': 204, '-': 153, ':': 102 };
// the particle atlas: 128 x 128, grey shades with alpha; coloured per particle in the shader
export function buildParticleAtlas() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const ctx = cv.getContext('2d'); if (!ctx) return null;
  const img = ctx.createImageData(128, 128), d = img.data;
  ART.forEach((rows, i) => {
    const ox = (i % 16) * 8, oy = Math.floor(i / 16) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const ch = rows[y]?.[x] || '.', v = SHADE[ch]; if (v === undefined) continue;
      const o = ((oy + y) * 128 + ox + x) * 4; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
    }
  });
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = true;
  return t;
}

// kinds (iUvw.z): 0 flat lit square, 1 block chip (4x4 texels of the block atlas), 2 flat emissive, 3 sprite lit, 4 sprite emissive
const PART_VERT = `
attribute vec3 iPos; attribute vec3 iCol; attribute vec4 iUvw; attribute vec3 iLit; attribute vec3 iMisc;
varying vec3 vC; varying vec3 vLit; varying vec4 vUvw; varying vec2 vQ; varying float vFade;
void main(){
  vC = iCol; vLit = iLit; vUvw = iUvw; vQ = position.xy + 0.5; vFade = iMisc.z;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float s = iMisc.x * 0.8, cr = cos(iMisc.y), sr = sin(iMisc.y);   // 0.8: the old point size was size * 520 px at 1 m (fov 70)
  vec2 c = position.xy * s;
  mv.xy += vec2(c.x * cr - c.y * sr, c.x * sr + c.y * cr);
  gl_Position = projectionMatrix * mv;
}`;
const PART_FRAG = `
uniform sampler2D atlas, patlas; uniform float cols, rows;
varying vec3 vC; varying vec3 vLit; varying vec4 vUvw; varying vec2 vQ; varying float vFade;
${TONE_GLSL}
float phash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  float kind = vUvw.z; vec3 c = vC;
  vec2 tex = floor(vQ * 8.0);
  if (kind > 2.5) {                                   // a sprite of the particle atlas: 8x8 texels, grey x colour
    vec2 t = (vUvw.xy * 8.0 + vec2(tex.x, 7.0 - tex.y) + 0.5) / 128.0;
    vec4 s = texture2D(patlas, vec2(t.x, 1.0 - t.y));
    if (s.a < 0.5) discard;
    c *= s.r;
  } else if (kind > 0.5 && kind < 1.5) {              // a chip of the block's own texture: 4x4 texels
    vec2 t = vUvw.xy + floor(vec2(vQ.x, 1.0 - vQ.y) * 4.0) / 16.0;
    vec4 tx = texture2D(atlas, vec2(t.x / cols, 1.0 - t.y / rows));
    if (tx.a < 0.3) discard;
    c = tx.rgb * vC;
  }
  if (vFade < 1.0 && phash(tex + vUvw.w) > vFade) discard;   // dissolve texel by texel at the end of the life
  bool em = kind > 3.5 || (kind > 1.5 && kind < 2.5);
  gl_FragColor = vec4(ewOut(em ? c : c * vLit), 0.0);        // alpha 0: pixel art (the mask of post.js pxArt; opaque, no blending)        // lit by the light field where it is; emissive ones glow
}`;

// flags: 1 emissive, 2 wind drift + flutter, 4 ambient (ambientfx.js: near-killed at the eye, counted against its
// cap), 8 grow over the life (smoke), 16 shrink at the end (chips, classic), 32 no dissolve
const F = (n) => new Float32Array(n);
export class Particles {
  constructor(scene) {
    this.max = 4000; this.n = 0; const M = this.max;
    this.pos = F(M * 3); this.col = F(M * 3); this.uv = F(M * 4); this.lit = F(M * 3).fill(1); this.misc = F(M * 3);
    this.vel = F(M * 3); this.life = F(M); this.life0 = F(M); this.size0 = F(M); this.grav = F(M); this.drag = F(M); this.spin = F(M);
    this.org = F(M * 2); this.swirl = F(M); this.base = F(M); this.anim = new Uint8Array(M); this.flag = new Uint8Array(M);
    this._lc = [0, 0, 0]; this._turn = 0; this._tc = new Map(); this._c = new THREE.Color(); this._c2 = new THREE.Color();
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const ia = (arr, k) => { const a = new THREE.InstancedBufferAttribute(arr, k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('iPos', ia(this.pos, 3)); g.setAttribute('iCol', ia(this.col, 3)); g.setAttribute('iUvw', ia(this.uv, 4)); g.setAttribute('iLit', ia(this.lit, 3)); g.setAttribute('iMisc', ia(this.misc, 3));
    g.instanceCount = 0; this.geo = g;
    this.sprites = buildParticleAtlas();
    this.u = { atlas: { value: null }, patlas: { value: this.sprites }, light: { value: 1 }, cols: { value: 32 }, rows: { value: 32 }, exposure: { value: 0.42 }, toneInline: { value: 0 } };   // main.js shares exposure / toneInline
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: false, depthWrite: true, vertexShader: PART_VERT, fragmentShader: PART_FRAG });
    this.points = new THREE.Mesh(g, mat); this.points.frustumCulled = false; this.points.name = 'particles';
    scene.add(this.points);
    this.world = null;
  }
  setAtlas(tex, cols, rows = cols) { this.u.atlas.value = tex; this.u.cols.value = cols; this.u.rows.value = rows; this._tc.clear(); }
  // the average colour of a block tile (linear), from the atlas canvas; cached per tile
  tileColor(tile) {
    let c = this._tc.get(tile); if (c) return c;
    c = [0.6, 0.6, 0.6];
    try {
      const cv = this.u.atlas.value?.image, cols = this.u.cols.value, px = cv?.getContext?.('2d')?.getImageData((tile % cols) * 16, Math.floor(tile / cols) * 16, 16, 16).data;
      if (px) { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 25) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; } if (n) c = [Math.pow(r / n / 255, 2.2), Math.pow(g / n / 255, 2.2), Math.pow(b / n / 255, 2.2)]; }
    } catch (e) { /* no canvas (worker, smoke) */ }
    this._tc.set(tile, c); return c;
  }
  // the general entry. o: x y z vx vy vz c (Color | hex | {r,g,b}) life size; spr (sprite index) | chip ([u, v] tile window);
  // em (emissive), grav (default 0.4), drag, flags, frames (sprite frames from spr), rot, spin, swirl (a slow circle round
  // ox, oz: the spawn point unless given), grow, shrink, nofade
  emit(o) {
    if (this.n >= this.max) return -1;
    const i = this.n++, j = i * 3, k = i * 4, c = o.c;
    const C = typeof c === 'number' ? this._c.setHex(c) : c;
    this.pos[j] = o.x; this.pos[j + 1] = o.y; this.pos[j + 2] = o.z;
    this.vel[j] = o.vx || 0; this.vel[j + 1] = o.vy || 0; this.vel[j + 2] = o.vz || 0;
    this.col[j] = C.r; this.col[j + 1] = C.g; this.col[j + 2] = C.b;
    const em = !!(o.em || (o.flags & 1));
    if (o.chip) { this.uv[k] = o.chip[0]; this.uv[k + 1] = o.chip[1]; this.uv[k + 2] = 1; }
    else if (o.spr !== undefined && o.spr !== null && this.sprites) { this.uv[k] = o.spr % 16; this.uv[k + 1] = Math.floor(o.spr / 16); this.uv[k + 2] = em ? 4 : 3; }
    else { this.uv[k] = 0; this.uv[k + 1] = 0; this.uv[k + 2] = em ? 2 : 0; }
    this.uv[k + 3] = Math.random() * 64; this.base[i] = this.uv[k];
    if (this.world?.uniforms) { lightRGBAt(this.world, o.x, o.litY ?? o.y, o.z, this._lc); this.lit[j] = this._lc[0]; this.lit[j + 1] = this._lc[1]; this.lit[j + 2] = this._lc[2]; } else { this.lit[j] = this.lit[j + 1] = this.lit[j + 2] = 1; }
    this.life[i] = this.life0[i] = o.life || 1; this.size0[i] = o.size || 0.06; this.grav[i] = o.grav ?? 0.4; this.drag[i] = o.drag || 0;
    this.misc[j] = this.size0[i]; this.misc[j + 1] = o.rot || 0; this.misc[j + 2] = 1; this.spin[i] = o.spin || 0;
    this.org[i * 2] = o.ox ?? o.x; this.org[i * 2 + 1] = o.oz ?? o.z; this.swirl[i] = o.swirl || 0; this.anim[i] = o.frames || 0;
    this.flag[i] = (o.flags || 0) | (em ? 1 : 0) | (o.grow ? 8 : 0) | (o.shrink ? 16 : 0) | (o.nofade ? 32 : 0);
    return i;
  }
  // legacy entry (sky.js shape): flat squares become small shards; emissive ones small motes
  add(x, y, z, vx, vy, vz, c, life, size, chip, grav = 0.4, flags = 0) {
    const em = !!(flags & 1), C = em && !chip ? mute(this._c2.copy(typeof c === 'number' ? this._c.setHex(c) : c), 0.9) : c;
    return this.emit({ x, y, z, vx, vy, vz, c: C, life, size, chip, grav, flags, spr: chip ? null : em ? SPR.MOTE : SPR.SHARD, frames: em && !chip ? MOTE_FRAMES : 0, drag: em ? 0.6 : 0, shrink: !!chip, rot: chip ? 0 : Math.random() * 6.283 });
  }
  // ---- blocks
  // tile = atlas tile index of the block's face; chips fly from the whole block (break) or from the hit face (dig)
  chips(x, y, z, tile, cols, n, face, tint = 1) {
    const tc = tile % cols, tr = Math.floor(tile / cols), c = new THREE.Color(tint, tint, tint);
    for (let k = 0; k < n; k++) {
      const chip = [tc + ((Math.random() * 12) | 0) / 16, tr + ((Math.random() * 12) | 0) / 16];
      let px = x + Math.random(), py = y + Math.random(), pz = z + Math.random();
      if (face) { px = x + 0.5 + face[0] * 0.55 + (face[0] ? 0 : Math.random() - 0.5); py = y + 0.5 + face[1] * 0.55 + (face[1] ? 0 : Math.random() - 0.5); pz = z + 0.5 + face[2] * 0.55 + (face[2] ? 0 : Math.random() - 0.5); }
      const sp = face ? 0.05 : 0.12;
      this.emit({ x: px, y: py, z: pz, vx: (Math.random() - 0.5) * sp * 2 + (face ? face[0] * 0.04 : 0), vy: Math.random() * sp * 1.6 + 0.04, vz: (Math.random() - 0.5) * sp * 2 + (face ? face[2] * 0.04 : 0),
        c, life: 0.5 + Math.random() * 0.6, size: 0.11 + Math.random() * 0.06, chip, grav: 0.9, shrink: true, nofade: true });
    }
  }
  blockBreak(x, y, z, colors) {   // legacy: flat colours -> shards
    for (let k = 0; k < 16; k++) this.emit({ x: x + Math.random(), y: y + Math.random(), z: z + Math.random(), vx: (Math.random() - 0.5) * 0.12, vy: Math.random() * 0.15, vz: (Math.random() - 0.5) * 0.12, c: colors[(Math.random() * colors.length) | 0], life: 0.5 + Math.random() * 0.5, size: 0.09, spr: SPR.SHARD, grav: 0.9, rot: Math.random() * 6.283, shrink: true });
  }
  dust(x, y, z, tile, cols, n = 6) { this.chips(x - 0.5, y - 0.5, z - 0.5, tile, cols, n, null, 0.85); }
  // soft blocks (dirt, sand, gravel, leaves, wool): a small dust puff in the block's own colour, hanging a moment
  puff(x, y, z, tile, cols, n = 6) {
    const t = this.tileColor(tile), c = new THREE.Color(t[0] * 1.1, t[1] * 1.1, t[2] * 1.1);
    for (let k = 0; k < n; k++) this.emit({ x: x + 0.5 + (Math.random() - 0.5) * 0.9, y: y + 0.3 + Math.random() * 0.5, z: z + 0.5 + (Math.random() - 0.5) * 0.9, vx: (Math.random() - 0.5) * 0.04, vy: 0.01 + Math.random() * 0.02, vz: (Math.random() - 0.5) * 0.04,
      c, life: 0.7 + Math.random() * 0.5, size: 0.14 + Math.random() * 0.08, spr: SPR.DUST, grav: -0.01, drag: 1.5, grow: true, rot: Math.random() * 6.283, spin: (Math.random() - 0.5) * 0.6 });
  }
  // ---- generic
  // a handful of small shards in a colour (hurt, potions, dirt kicked up, item use). Lit, never glowing
  burst(x, y, z, color, n = 12, speed = 0.15) {
    const c = new THREE.Color(color), sat = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
    // a saturated colour (potions, magic, spawns) is a liquid or a breath, not confetti: muted, fewer, and half of it a
    // slow lit mist of that colour hanging where it burst
    if (sat > 0.35) {
      mute(c, 0.85, 0.35); n = Math.min(n, 12);
      for (let k = 0, m = Math.max(1, Math.round(n * 0.35)); k < m; k++) this.emit({ x: x + (Math.random() - 0.5) * 0.7, y: y + (Math.random() - 0.5) * 0.5, z: z + (Math.random() - 0.5) * 0.7,
        vx: (Math.random() - 0.5) * speed * 0.6, vy: Math.random() * speed * 0.3, vz: (Math.random() - 0.5) * speed * 0.6, c: c.clone().multiplyScalar(0.8 + Math.random() * 0.3),
        life: 0.9 + Math.random() * 0.6, size: 0.16 + Math.random() * 0.08, spr: SPR.DUST, grav: -0.01, drag: 1.8, grow: true, rot: Math.random() * 6.283, spin: (Math.random() - 0.5) * 0.6 });
      n = Math.round(n * 0.6);
    }
    for (let k = 0, m = Math.max(2, Math.round(n * 0.7)); k < m; k++) {
      const v = c.clone().multiplyScalar(0.6 + Math.random() * 0.4);
      this.emit({ x: x + (Math.random() - 0.5) * 0.6, y: y + (Math.random() - 0.5) * 0.6, z: z + (Math.random() - 0.5) * 0.6, vx: (Math.random() - 0.5) * speed * 2, vy: Math.random() * speed * 2, vz: (Math.random() - 0.5) * speed * 2,
        c: v, life: 0.6 + Math.random() * 0.6, size: 0.07 + Math.random() * 0.05, spr: SPR.SHARD, grav: 0.4, drag: 0.8, rot: Math.random() * 6.283, spin: (Math.random() - 0.5) * 4 });
    }
  }
  // crit: a few small bright stars off the target
  crit(x, y, z) { for (let k = 0; k < 8; k++) this.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.3, vy: Math.random() * 0.24, vz: (Math.random() - 0.5) * 0.3, c: this._c.setRGB(1.6, 1.45, 0.9), life: 0.45, size: 0.09, spr: SPR.STAR, em: true, grav: 0.25, drag: 1 }); }
  // pickaxe on stone or metal: a few hot sparks off the hit face (emissive, gravity, short)
  sparks(x, y, z, face, n = 5) {
    for (let k = 0; k < n; k++) this.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.14 + (face?.[0] || 0) * 0.08, vy: Math.random() * 0.12 + 0.04, vz: (Math.random() - 0.5) * 0.14 + (face?.[2] || 0) * 0.08, c: this._c.setRGB(2.0, 1.2, 0.45), life: 0.25 + Math.random() * 0.2, size: 0.04, spr: SPR.SPARK, em: true, grav: 0.9 });
  }
  // melee: small dark-red shards off the mob, away from the hitter
  knock(x, y, z, dx, dz, n = 5) {
    for (let k = 0; k < n; k++) this.emit({ x: x + (Math.random() - 0.5) * 0.3, y: y + (Math.random() - 0.5) * 0.3, z: z + (Math.random() - 0.5) * 0.3, vx: dx * 0.08 + (Math.random() - 0.5) * 0.06, vy: Math.random() * 0.1, vz: dz * 0.08 + (Math.random() - 0.5) * 0.06, c: this._c.setRGB(0.55, 0.1, 0.08), life: 0.35 + Math.random() * 0.2, size: 0.06, spr: SPR.SHARD, grav: 0.9, rot: Math.random() * 6.283, spin: 6 });
  }
  // sword sweep: a faint arc of glints in front of the player
  sweep(x, y, z, yaw) {
    for (let k = 0; k < 10; k++) { const a = yaw + (k / 9 - 0.5) * 1.8, fx = -Math.sin(a), fz = -Math.cos(a); this.emit({ x: x + fx * 1.6, y, z: z + fz * 1.6, vx: fx * 0.02, vz: fz * 0.02, c: this._c.setRGB(1.3, 1.3, 1.2), life: 0.22, size: 0.08, spr: SPR.GLINT, em: true, grav: 0 }); }
  }
  // ---- fire and smoke
  // a smoke puff: grey, lit, buoyant, drags to a slow rise, grows and tears as it goes (3 frames)
  smoke(x, y, z, scale = 1, dark = 0) {
    const v = (0.3 + Math.random() * 0.2) * (1 - dark * 0.7);
    this.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.012, vy: 0.02 + Math.random() * 0.012, vz: (Math.random() - 0.5) * 0.012, c: this._c.setRGB(v, v, v * 1.05), life: (1.6 + Math.random() * 0.8) * scale, size: (0.12 + Math.random() * 0.05) * scale, spr: SPR.SMOKE, frames: SMOKE_FRAMES, grav: -0.03, drag: 1.2, grow: true, rot: Math.random() * 6.283, spin: (Math.random() - 0.5) * 0.8, flags: 2 });
  }
  // flame licks above a fire (or on a burning thing): short, bright, rising, shrinking
  flame(x, y, z, n = 1, scale = 1) {
    for (let k = 0; k < n; k++) this.emit({ x: x + (Math.random() - 0.5) * 0.25 * scale, y, z: z + (Math.random() - 0.5) * 0.25 * scale, vx: (Math.random() - 0.5) * 0.01, vy: 0.035 + Math.random() * 0.02, vz: (Math.random() - 0.5) * 0.01, c: this._c.setRGB(1.9, 1.0 + Math.random() * 0.3, 0.3), life: 0.35 + Math.random() * 0.3, size: (0.1 + Math.random() * 0.05) * scale, spr: SPR.FLAME, frames: FLAME_FRAMES, em: true, grav: -0.02, drag: 2, shrink: true });
  }
  // an ember off a fire: a hot speck that rises, flutters in the air and slows, dimming as it dies
  ember(x, y, z, c = 0xff7a28) {
    this.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.015, vy: 0.025 + Math.random() * 0.015, vz: (Math.random() - 0.5) * 0.015, c: this._c.setHex(c).multiplyScalar(1.9), life: 0.9 + Math.random() * 0.8, size: 0.035, spr: SPR.SPARK, em: true, grav: -0.012, drag: 0.6, flags: 2 });
  }
  // ---- magic: mysterious and subtle
  // runes: faint glyphs drifting slowly up and round the place, turning a little, dissolving at the end
  runes(x, y, z, color, n = 2, r = 0.6, k = 1.0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, d = r * (0.4 + Math.random() * 0.6);
      this.emit({ x: x + Math.cos(a) * d, y: y + (Math.random() - 0.3) * 0.6, z: z + Math.sin(a) * d, vx: 0, vy: 0.006 + Math.random() * 0.005, vz: 0, c: mute(this._c.setHex(color), k, 0.3), life: 2.5 + Math.random() * 2.5, size: 0.09 + Math.random() * 0.03,
        spr: SPR.RUNE + ((Math.random() * RUNES) | 0), em: true, grav: 0, drag: 0.5, ox: x, oz: z, swirl: 0.5 + Math.random() * 0.5, rot: (Math.random() - 0.5) * 0.4, spin: (Math.random() - 0.5) * 0.3 });
    }
  }
  // motes: tiny slow points of the place's colour, a soft glow (never bright), fading away
  motes(x, y, z, color, n = 1, r = 0.4, k = 1.3) {
    for (let i = 0; i < n; i++) this.emit({ x: x + (Math.random() - 0.5) * r * 2, y: y + (Math.random() - 0.5) * r, z: z + (Math.random() - 0.5) * r * 2, vx: (Math.random() - 0.5) * 0.006, vy: 0.008 + Math.random() * 0.006, vz: (Math.random() - 0.5) * 0.006, c: mute(this._c.setHex(color), Math.min(k, 1.0)), life: 1.5 + Math.random() * 1.5, size: 0.05, spr: SPR.MOTE, frames: MOTE_FRAMES, em: true, grav: 0, drag: 0.3, ox: x, oz: z, swirl: 0.3 });
  }
  // the enchanting table (classic): a glyph lifts off a bookshelf and drifts in a slow arc down into the table top,
  // pale and dim, turning a little; it dissolves as it arrives. (fx, fy, fz) the shelf face, (tx, ty, tz) the table top
  glyphFlow(fx, fy, fz, tx, ty, tz, color = 0xd8d0b0) {
    // update(): vel.y -= grav * dt, pos += vel * dt * 20. Over the life T a parabola h above the straight line ends at the table
    const T = 1.6 + Math.random() * 0.8, h = 0.4 + Math.random() * 0.3, g = 8 * h / (20 * T * T);
    this.emit({ x: fx, y: fy, z: fz, vx: (tx - fx) / (20 * T), vy: (ty - fy) / (20 * T) + g * T / 2, vz: (tz - fz) / (20 * T), c: mute(this._c.setHex(color), 0.95, 0.3),
      life: T, size: 0.08 + Math.random() * 0.03, spr: SPR.RUNE + ((Math.random() * RUNES) | 0), em: true, grav: g, drag: 0, rot: (Math.random() - 0.5) * 0.4, spin: (Math.random() - 0.5) * 0.5 });
  }

  // mist: a potion's or an elixir's vapour, a slow lit puff of its muted colour that grows and thins (never a bright dot)
  mist(x, y, z, color, n = 1, r = 0.2) {
    for (let i = 0; i < n; i++) this.emit({ x: x + (Math.random() - 0.5) * r * 2, y: y + Math.random() * r * 0.5, z: z + (Math.random() - 0.5) * r * 2, vx: (Math.random() - 0.5) * 0.008, vy: 0.006 + Math.random() * 0.006, vz: (Math.random() - 0.5) * 0.008,
      c: mute(this._c.setHex(color), 0.85, 0.35), life: 1.2 + Math.random() * 0.8, size: 0.13 + Math.random() * 0.06, spr: SPR.DUST, grav: -0.005, drag: 1.5, grow: true, rot: Math.random() * 6.283, spin: (Math.random() - 0.5) * 0.5 });
  }
  // a soul wisp: pale, gliding, leaving no confetti behind it
  wisp(x, y, z, vx, vy, vz, c, life = 0.9, size = 0.1) { this.emit({ x, y, z, vx, vy, vz, c, life, size, spr: SPR.WISP, em: true, grav: 0, drag: 0.5 }); }
  // gloom: dark smoke rising off cursed ground or an evil thing; lit, so black in the dark and dim grey-violet in light
  gloom(x, y, z, n = 1, size = 0.12) {
    for (let i = 0; i < n; i++) this.emit({ x: x + (Math.random() - 0.5) * 0.3, y, z: z + (Math.random() - 0.5) * 0.3, vx: (Math.random() - 0.5) * 0.006, vy: 0.012 + Math.random() * 0.008, vz: (Math.random() - 0.5) * 0.006, c: this._c.setRGB(0.07, 0.04, 0.09), life: 1.6 + Math.random() * 1.2, size, spr: SPR.GLOOM, grav: -0.015, drag: 1.0, grow: true, rot: Math.random() * 6.283, spin: (Math.random() - 0.5) * 0.6 });
  }
  // glints: a few twinkles (a thing finished, a trade, a level): short, small, emissive
  glints(x, y, z, color = 0xfff0c0, n = 4, r = 0.5) {
    for (let i = 0; i < n; i++) this.emit({ x: x + (Math.random() - 0.5) * r * 2, y: y + (Math.random() - 0.5) * r, z: z + (Math.random() - 0.5) * r * 2, vy: 0.01, c: this._c.setHex(color).multiplyScalar(1.3), life: 0.3 + Math.random() * 0.4, size: 0.07, spr: SPR.GLINT, em: true, grav: 0 });
  }
  // hearts: breeding, feeding, a pet's love (classic)
  hearts(x, y, z, n = 4) {
    for (let i = 0; i < n; i++) this.emit({ x: x + (Math.random() - 0.5) * 0.8, y: y + Math.random() * 0.4, z: z + (Math.random() - 0.5) * 0.8, vx: (Math.random() - 0.5) * 0.006, vy: 0.02 + Math.random() * 0.01, vz: (Math.random() - 0.5) * 0.006, c: this._c.setRGB(0.95, 0.15, 0.25), life: 1.0 + Math.random() * 0.5, size: 0.12, spr: SPR.HEART, grav: -0.005, drag: 1.5 });
  }
  // a small glowing mote (the old 'spark'): burning things, trails, kilns (grey -> smoke), the unseen (dark -> gloom)
  spark(x, y, z, color) {
    const c = this._c.setHex(color), lum = c.r * 0.299 + c.g * 0.587 + c.b * 0.114, sat = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
    if (lum < 0.18) return this.gloom(x, y, z, 1, 0.1);
    if (sat < 0.08) return this.smoke(x, y, z, 0.7);
    // warm (fire, sparks, sun-gold): an ember. Cold (magic, the void, souls): a faint muted glimmer, slow, twinkling out
    const mx = Math.max(c.r, c.g, c.b);
    if (c.r === mx && c.b < c.r * 0.6) return this.ember(x, y, z, color);
    mute(c, 0.9 / 1.3);
    this.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.02, vy: 0.02 + Math.random() * 0.02, vz: (Math.random() - 0.5) * 0.02, c: c.multiplyScalar(1.3), life: 0.7 + Math.random() * 0.4, size: 0.05, spr: SPR.MOTE, frames: MOTE_FRAMES, em: true, grav: 0.02, drag: 0.6 });
  }
  // ---- water
  // a splash: drops thrown up that fall back, and a ring on the surface
  splash(x, y, z, n = 8, speed = 0.1) {
    for (let i = 0; i < n; i++) this.emit({ x: x + (Math.random() - 0.5) * 0.4, y, z: z + (Math.random() - 0.5) * 0.4, vx: (Math.random() - 0.5) * speed * 2, vy: speed * (1 + Math.random()), vz: (Math.random() - 0.5) * speed * 2, c: this._c.setRGB(0.72, 0.82, 0.95), life: 0.4 + Math.random() * 0.3, size: 0.05, spr: SPR.DROP, grav: 0.9, nofade: true, shrink: true });
    this.emit({ x, y: y + 0.01, z, c: this._c.setRGB(0.8, 0.88, 1.0), life: 0.4, size: 0.2 + speed, spr: SPR.RING, grav: 0, grow: true });
  }
  bubble(x, y, z, vy = 0.03, life = 1) { this.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.012, vy, vz: (Math.random() - 0.5) * 0.012, c: this._c.setRGB(0.85, 0.95, 1.0), life, size: 0.04 + Math.random() * 0.03, spr: SPR.BUBBLE, grav: -0.15, drag: 2 }); }
  // the classic water splash (src/splashes.js sizes it): little blue-white drops thrown up and out round the entry
  // ring that fall back and vanish into the water, foam flecks and a ring on the surface, bubbles under it.
  // k = { drops, foam, bubbles, rings } (splashes.js counts()), o.r the radius of the thing that went in
  waterSplash(x, y, z, size = 0.5, k = null, o = {}) {
    const R = Math.random, r0 = o.r ?? 0.3, s = Math.min(1.5, Math.max(0.05, size)); k ||= { drops: Math.round(3 + 15 * s), foam: Math.round(2 + 5 * s), bubbles: s >= 0.3 ? Math.round(2 + 6 * s) : 0, rings: s > 0.7 ? 2 : 1 };
    for (let i = 0; i < k.drops; i++) {
      const a = R() * 6.283, cx = Math.cos(a), cz = Math.sin(a), rr = r0 * (0.4 + 0.7 * R()), out = 0.02 + 0.07 * s * (0.4 + R());
      const vy = (0.07 + 0.2 * Math.min(1, s)) * (0.5 + 0.7 * R()), grav = 1.0, w = R();
      this.emit({ x: x + cx * rr, y: y + 0.02, z: z + cz * rr, litY: y + 0.6, vx: cx * out, vy, vz: cz * out, c: this._c.setRGB(0.78 + 0.22 * w, 0.88 + 0.12 * w, 1.0), life: 2 * vy / grav + 0.06, size: 0.06 + 0.04 * R() * (0.6 + s * 0.5), spr: R() < 0.7 ? SPR.DROP : SPR.SPARK, grav, nofade: true, shrink: true });
    }
    for (let i = 0; i < k.foam; i++) {
      const a = R() * 6.283, rr = r0 * (0.5 + 0.6 * R()), out = 0.006 + 0.018 * s * R();
      this.emit({ x: x + Math.cos(a) * rr, y: y + 0.13, z: z + Math.sin(a) * rr, litY: y + 0.6, vx: Math.cos(a) * out, vz: Math.sin(a) * out, c: this._c.setRGB(0.95, 0.98, 1.0), life: 0.45 + 0.45 * R(), size: 0.06 + 0.04 * R(), spr: SPR.DUST, grav: 0, drag: 3, rot: R() * 6.283 });
    }
    for (let i = 0; i < (k.rings || 0); i++) this.emit({ x, y: y + 0.13, z, litY: y + 0.6, c: this._c.setRGB(0.92, 0.96, 1.0), life: 0.3 + 0.15 * i, size: (r0 * 1.1 + 0.12 * s) * (1 + 0.45 * i), spr: SPR.RING, grav: 0, grow: true });
    if (o.under !== false) for (let i = 0; i < (k.bubbles || 0); i++) {
      const d = 0.25 + R() * (0.4 + 0.8 * s), vy = 0.02 + R() * 0.03;
      this.bubble(x + (R() - 0.5) * r0 * 2, y - d, z + (R() - 0.5) * r0 * 2, vy, Math.max(0.2, d / (vy * 20)));
    }
  }
  // a rain drop on open water: a tiny ring and one or two pips jumping up
  waterPip(x, y, z) {
    const R = Math.random;
    this.emit({ x, y: y + 0.13, z, litY: y + 0.6, c: this._c.setRGB(0.85, 0.92, 1.0), life: 0.28, size: 0.09, spr: SPR.RING, grav: 0, grow: true });
    for (let i = R() < 0.5 ? 1 : 2; i-- > 0;) { const vy = 0.03 + R() * 0.03; this.emit({ x, y: y + 0.02, z, vx: (R() - 0.5) * 0.03, vy, vz: (R() - 0.5) * 0.03, litY: y + 0.6, c: this._c.setRGB(0.85, 0.92, 1.0), life: 2 * vy + 0.04, size: 0.03, spr: SPR.SPARK, grav: 1.0, nofade: true }); }
  }
  // swimming fast at the surface: drips flicked up behind you
  waterDrip(x, y, z, vx = 0, vz = 0, n = 2) {
    const R = Math.random;
    for (let i = 0; i < n; i++) { const vy = 0.04 + R() * 0.05; this.emit({ x: x + (R() - 0.5) * 0.5, y, z: z + (R() - 0.5) * 0.5, vx: vx + (R() - 0.5) * 0.03, vy, vz: vz + (R() - 0.5) * 0.03, litY: y + 0.6, c: this._c.setRGB(0.82, 0.9, 1.0), life: 2 * vy + 0.05, size: 0.035 + R() * 0.02, spr: SPR.DROP, grav: 1.0, nofade: true, shrink: true }); }
    if (R() < 0.35) this.emit({ x, y: y + 0.13, z, litY: y + 0.6, c: this._c.setRGB(0.88, 0.94, 1.0), life: 0.5, size: 0.07, spr: SPR.DUST, grav: 0, drag: 3 });
  }
  drop(x, y, z, c = 0x9ab8e0, life = 1.4) { this.emit({ x, y, z, vy: -0.02, c, life, size: 0.05, spr: SPR.DROP, grav: 0.9, nofade: true }); }
  // ---- the step
  update(dt) {
    if (!this.n && !this._n) return;
    const w = this.world;
    if (this.n > 0 && core.hasParticlesStep()) {
      const t0 = performance.now();
      const res = core.particlesStep(this, dt);
      this.n = res.n;
      // Resolve rare voxel collisions for falling chips/drops (grav > 0.5) with exact 1:1 parity
      if (w && res.colN > 0) {
        const cIdx = res.colIdx, cOld = res.colOld;
        for (let k = 0; k < res.colN; k++) {
          const i = cIdx[k], j = i * 3, co = k * 3;
          let nx = this.pos[j], ny = this.pos[j + 1], nz = this.pos[j + 2];
          const ox = cOld[co], oy = cOld[co + 1], oz = cOld[co + 2];
          const b = w.get(nx, ny, nz);
          if (b > 0 && w.def(nx, ny, nz).solid) {
            ny = oy;
            this.vel[j + 1] = this.vel[j + 1] < -0.05 ? -this.vel[j + 1] * 0.3 : 0;
            this.vel[j] *= 0.6; this.vel[j + 2] *= 0.6;
            const oldSpin = this.spin[i];
            this.spin[i] = oldSpin * 0.5;
            this.misc[j + 1] -= (oldSpin - this.spin[i]) * dt;
            if (w.get(nx, oy, nz) > 0 && w.def(nx, oy, nz).solid) { nx = ox; nz = oz; }
            this.pos[j] = nx; this.pos[j + 1] = ny; this.pos[j + 2] = nz;
          }
        }
      }
      if (w?.uniforms) {
        const lc = this._lc, turn = this._turn;
        for (let i = (-turn) & 7; i < this.n; i += 8) {
          const j = i * 3;
          lightRGBAt(w, this.pos[j], this.pos[j + 1], this.pos[j + 2], lc);
          this.lit[j] = lc[0]; this.lit[j + 1] = lc[1]; this.lit[j + 2] = lc[2];
        }
      }
      this.wasmMs = performance.now() - t0;
    } else {
      const step = dt * 20, swap = (i, last) => {
        for (const arr of [this.pos, this.vel, this.col, this.lit, this.misc]) { arr[i * 3] = arr[last * 3]; arr[i * 3 + 1] = arr[last * 3 + 1]; arr[i * 3 + 2] = arr[last * 3 + 2]; }
        for (let q = 0; q < 4; q++) this.uv[i * 4 + q] = this.uv[last * 4 + q];
        this.org[i * 2] = this.org[last * 2]; this.org[i * 2 + 1] = this.org[last * 2 + 1];
        for (const arr of [this.life, this.life0, this.size0, this.grav, this.drag, this.spin, this.swirl, this.base, this.anim, this.flag]) arr[i] = arr[last];
      };
      for (let i = 0; i < this.n; i++) {
        this.life[i] -= dt;
        if (this.life[i] <= 0) { swap(i, --this.n); i--; continue; }
        const j = i * 3, fl = this.flag[i];
        this.vel[j + 1] -= dt * this.grav[i];
        if (this.drag[i] > 0) { const k = Math.max(0, 1 - dt * this.drag[i]); this.vel[j] *= k; this.vel[j + 1] *= k; this.vel[j + 2] *= k; }
        if (this.swirl[i] > 0) {   // magic: a slow circle round the spawn point
          const dx = this.pos[j] - this.org[i * 2], dz = this.pos[j + 2] - this.org[i * 2 + 1], s = this.swirl[i] * dt * 0.05;
          this.vel[j] += -dz * s; this.vel[j + 2] += dx * s;
        }
        if (fl & 4 && this.nearKill) {   // ambient (flag 4): gone once it drifts within reach of the eye
          const K = this.nearKill, ex = this.pos[j] - K.x, ey = this.pos[j + 1] - K.y, ez = this.pos[j + 2] - K.z, D = this.nearKillD || 2.4;
          if (ex * ex + ey * ey + ez * ez < D * D) this.life[i] = Math.min(this.life[i], 0.001);
        }
        if (fl & 2) {   // wind drift + flutter (the grass wind field, grass.js)
          const W = this.wind, ph = i * 1.7 + this.life[i] * 3.1;
          this.vel[j] += ((W ? W.x * W.s : 0.02) * 0.05 + Math.sin(ph) * 0.012 - this.vel[j]) * Math.min(1, dt * 2);
          this.vel[j + 2] += ((W ? W.z * W.s : 0.01) * 0.05 + Math.cos(ph * 1.3) * 0.012 - this.vel[j + 2]) * Math.min(1, dt * 2);
          this.vel[j + 1] = Math.max(this.vel[j + 1], -0.035);   // terminal speed: they float down
        }
        let nx = this.pos[j] + this.vel[j] * step, ny = this.pos[j + 1] + this.vel[j + 1] * step, nz = this.pos[j + 2] + this.vel[j + 2] * step;
        // chips land on blocks and slide to a stop instead of falling through the world
        if (w && this.grav[i] > 0.5) {
          const b = w.get(nx, ny, nz);
          if (b > 0 && w.def(nx, ny, nz).solid) { ny = this.pos[j + 1]; this.vel[j + 1] = this.vel[j + 1] < -0.05 ? -this.vel[j + 1] * 0.3 : 0; this.vel[j] *= 0.6; this.vel[j + 2] *= 0.6; this.spin[i] *= 0.5; if (w.get(nx, this.pos[j + 1], nz) > 0 && w.def(nx, this.pos[j + 1], nz).solid) { nx = this.pos[j]; nz = this.pos[j + 2]; } }
        }
        this.pos[j] = nx; this.pos[j + 1] = ny; this.pos[j + 2] = nz;
        if (w?.uniforms && ((i + this._turn) & 7) === 0) { lightRGBAt(w, nx, ny, nz, this._lc); this.lit[j] = this._lc[0]; this.lit[j + 1] = this._lc[1]; this.lit[j + 2] = this._lc[2]; }   // 1/8 per frame
        const f = this.life[i] / this.life0[i], u = 1 - f;
        let s = this.size0[i];
        if (fl & 16) s *= f < 0.3 ? f / 0.3 : 1;             // shrink away at the end, like the classic chips
        if (fl & 8) s *= 1 + u * 0.9;                        // smoke and dust grow as they thin
        this.misc[j] = s; this.misc[j + 1] += this.spin[i] * dt;
        this.misc[j + 2] = fl & 32 ? 1 : f < 0.35 ? f / 0.35 : 1;   // dissolve texel by texel over the last third
        if (this.anim[i] > 1) this.uv[i * 4] = this.base[i] + Math.min(this.anim[i] - 1, Math.floor(u * this.anim[i]));
      }
      this.wasmMs = 0;
    }
    // upload only the live particles (the buffers hold 4000)
    const n = this.n; if (!n && !this._n) return;
    this.geo.instanceCount = n; this._n = n;
    if (!n) return;
    this._turn = (this._turn + 1) & 7;
    for (const k of ['iPos', 'iCol', 'iUvw', 'iLit', 'iMisc']) { const a = this.geo.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
}
