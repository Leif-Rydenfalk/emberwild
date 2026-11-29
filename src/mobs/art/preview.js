// The inventory's player preview (Leif: "it needs to follow the mouse in the inventory like in the first versions of
// Minecraft"): the player model (species 'player') in a small canvas of its own, lit like the gallery (hemisphere and
// a warm key), body and head turning toward the pointer, the head leading. ui.js attaches one per opened inventory
// screen and ticks it every frame; dispose() frees the GL context.
import * as THREE from '../../../vendor/three.module.js';
import { instance } from './rig.js';
import { animate } from './anim.js';
import { atlas } from './atlas.js';
import PEOPLE from './species/people.js';

// the player model on its own (no import of index.js: this file is reached through it, not the other way round,
// so the production bundle keeps one chunk order)
const playerModel = (seed = 0) => { const m = instance(PEOPLE.player, seed, ''); m.anim = (e, t, g, a) => animate(e, m, t, g, a); return m; };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class PlayerPreview {
  constructor(el, o = {}) {
    this.el = el; this.seed = o.seed || 0;
    const r = el.getBoundingClientRect();
    this.w = Math.max(32, Math.round(r.width || 52)); this.h = Math.max(48, Math.round(r.height || 144));
    this.canvas = document.createElement('canvas'); this.canvas.width = this.w; this.canvas.height = this.h;
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;image-rendering:pixelated';
    el.innerHTML = ''; el.appendChild(this.canvas);
    this.R = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
    this.R.setPixelRatio(1); this.R.setSize(this.w, this.h, false); this.R.outputColorSpace = THREE.SRGBColorSpace; this.R.toneMapping = THREE.ACESFilmicToneMapping; this.R.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x5a5048, Math.PI * 0.55));
    const key = new THREE.DirectionalLight(0xfff0d8, Math.PI * 0.6); key.position.set(0.6, 1, 1.2); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x8090c0, Math.PI * 0.25); rim.position.set(-0.8, 0.6, -1); this.scene.add(rim);
    this.m = playerModel(this.seed); this.scene.add(this.m.root);
    // the atlas as this renderer's own texture (uploads here on first use, and again when more skins were painted)
    const a = atlas(); this.tex = new THREE.CanvasTexture(a.canvas); this.glow = new THREE.CanvasTexture(a.glow);
    for (const t of [this.tex, this.glow]) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; }
    for (const k in this.m.mats) { const mm = this.m.mats[k]; mm.map = this.tex; mm.emissiveMap = this.glow; mm.needsUpdate = true; }
    this.cam = new THREE.PerspectiveCamera(28, this.w / this.h, 0.05, 20);
    this.cam.position.set(0, 1.05, 4.1); this.cam.lookAt(0, 0.92, 0);
    this.e = { id: 777, type: 'player', def: { h: 1.8, w: 0.6 }, model: this.m, mesh: this.m.root, pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, onGround: true, h: 1.8, w: 0.6 };
    this.yaw = 0; this.pitch = 0; this.t0 = performance.now() / 1000; this.last = this.t0;
  }
  // mx, my: the pointer on the page; the figure turns toward it (body a little, head more; eased)
  draw(mx, my) {
    const t = performance.now() / 1000, dt = clamp(t - this.last, 0, 0.1); this.last = t;
    const r = this.canvas.getBoundingClientRect();
    let ty = 0, tp = 0;
    if (mx !== undefined && r.width > 0) {
      const cx = r.left + r.width / 2, cy = r.top + r.height * 0.3;   // the eyes sit near the top third
      ty = clamp((mx - cx) / (r.width * 1.5), -1, 1); tp = clamp((my - cy) / (r.height * 1.2), -1, 1);
    }
    const k = 1 - Math.exp(-dt * 10);
    this.yaw += (ty - this.yaw) * k; this.pitch += (tp - this.pitch) * k;
    this.m.anim(this.e, t - this.t0, null, 1);
    // the pointer to the right (+x on screen): the figure turns its face that way (a -y rotation of a -z facing)
    this.m.root.rotation.y = -this.yaw * 0.55;
    if (this.m.head) { this.m.head.rotation.y += -this.yaw * 0.6; this.m.head.rotation.x += -this.pitch * 0.55; }
    for (const a of this.m.arms) a.rotation.x += 0; // arms hang; the walk swing is zero at rest
    this.R.render(this.scene, this.cam);
  }
  dispose() {
    try { this.R.dispose(); this.R.forceContextLoss?.(); } catch {}
    this.tex.dispose(); this.glow.dispose();
    this.canvas.remove();
  }
}
