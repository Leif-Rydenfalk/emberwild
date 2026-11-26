// WP3 mob defs and box models for the new animals and fish (main thread only: uses three.js and adds to
// entities.MOBS). Behaviour is in src/animals.js (AI registry + breeding); this file is pure description.
import * as THREE from '../../vendor/three.module.js';
import { MOBS } from '../entities.js';
import { BY_NAME as B } from '../blocks.js';
import { interact, onAnimalSpawn } from '../animals.js';

const mats = new Map();
const mat = (c, glow) => { const k = c + (glow ? 'g' : ''); if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({ color: c, emissive: glow ? c : 0, emissiveIntensity: glow ? 0.6 : 0 })); return mats.get(k).clone(); };
function box(w, h, d, c, glow) { return new THREE.Mesh(new THREE.BoxGeometry(w / 16, h / 16, d / 16), mat(c, glow)); }
function limb(w, h, d, c, x, y, z) { const g = new THREE.Group(); g.position.set(x / 16, y / 16, z / 16); const m = box(w, h, d, c); m.position.y = -h / 32; g.add(m); return g; }
function eyes(head, hw, hh, hd, c = '#151515') {
  for (const s of [-1, 1]) { const e = box(1.2, 1.2, 0.4, c); e.position.set(s * hw / 40, hh / 80, -hd / 32 - 0.01); head.add(e); }
}
// four legs (or two), body first so animals.js can tint it (wool), optional extras on the head
function quad(o) {
  const g = new THREE.Group(), s = o.s || 1;
  const body = box(o.bw, o.bh, o.bl, o.body); body.position.set(0, (o.leg + o.bh / 2) / 16, 0); g.add(body);
  const head = new THREE.Group(); head.position.set(0, (o.leg + o.bh + (o.neck || 0)) / 16, -o.bl / 32);
  const hm = box(o.hw, o.hh, o.hd, o.head || o.body); hm.position.set(0, 0, -o.hd / 32); head.add(hm); eyes(hm, o.hw, o.hh, o.hd, o.eye);
  if (o.snout) { const sn = box(o.hw * 0.6, o.hh * 0.45, 2, o.snout); sn.position.set(0, -o.hh / 48, -o.hd / 32 - 1 / 16); hm.add(sn); }
  if (o.horns) for (const sx of [-1, 1]) { const h = box(1, 4, 1, o.horns); h.position.set(sx * o.hw / 40, o.hh / 32 + 2 / 16, 0); h.rotation.z = -sx * 0.3; hm.add(h); }
  if (o.ears) for (const sx of [-1, 1]) { const e = box(o.ears[0], o.ears[1], 1, o.earc || o.head || o.body); e.position.set(sx * o.hw / 48, o.hh / 32 + o.ears[1] / 32, 0); hm.add(e); }
  if (o.mane) { const m = box(2, o.bh * 0.7, o.bl * 0.5, o.mane); m.position.set(0, (o.leg + o.bh + 1) / 16, -o.bl / 64); g.add(m); }
  if (o.tail) { const t = box(o.tail[0], o.tail[1], o.tail[2], o.tailc || o.body); t.position.set(0, (o.leg + o.bh * 0.8) / 16, o.bl / 32 + o.tail[2] / 32); t.rotation.x = o.tailUp ? -0.8 : 0.4; g.add(t); }
  g.add(head);
  const legs = [], lx = o.bw / 2 - o.lw / 2, lz = o.bl / 2 - o.lw / 2;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const l = limb(o.lw, o.leg, o.lw, o.legc || o.body, sx * lx, o.leg, sz * lz); g.add(l); legs.push(l); }
  g.scale.setScalar(s);
  return { root: g, head, legs, arms: [] };
}
function fishModel(o) {
  const g = new THREE.Group();
  const body = box(o.w, o.h, o.l, o.body); body.position.y = o.h / 32 + 0.05; g.add(body);
  const tail = box(1, o.h * 0.9, 3, o.fin); tail.position.set(0, o.h / 32 + 0.05, o.l / 32 + 1.5 / 16); g.add(tail);
  const fin = box(1, 2, o.l * 0.5, o.fin); fin.position.set(0, o.h / 16 + 0.05, 0); g.add(fin);
  if (o.spines) for (const [x, y] of [[-1, 0], [1, 0], [0, 1]]) { const sp = box(0.6, 0.6, o.l * 0.8, o.spines); sp.position.set(x * o.w / 32, o.h / 32 + 0.05 + y * o.h / 32, 0); g.add(sp); }
  eyes(body, o.w, o.h, o.l);
  return { root: g, head: null, legs: [], arms: [] };
}
function beeModel() {
  const g = new THREE.Group();
  const body = box(7, 7, 10, '#e8b830'); body.position.y = 0.3; g.add(body);
  for (const z of [-1, 2]) { const s = box(7.2, 7.2, 1.5, '#2a2018'); s.position.set(0, 0.3, z / 16); g.add(s); }
  eyes(body, 7, 7, 10);
  const wings = [];
  for (const sx of [-1, 1]) { const wp = new THREE.Group(); wp.position.set(sx * 0.1, 0.55, 0); const wm = box(6, 0.5, 5, '#e0f0ff'); wm.material.transparent = true; wm.material.opacity = 0.6; wm.position.x = sx * 0.2; wp.add(wm); g.add(wp); wings.push(wp); }
  const st = box(1, 1, 2, '#2a2018'); st.position.set(0, 0.25, 0.38); g.add(st);
  return { root: g, head: null, legs: [], arms: [], wings };
}

const D = (o) => Object.assign({ dims: [0], xp: 2, onInteract: ({ game, ent }) => interact(game, ent), onSpawn: o.ai === 'fish' || o.ai === 'bee' ? undefined : onAnimalSpawn }, o);
Object.assign(MOBS, {
  lowhorn: D({ display: 'Cow', w: 0.9, h: 1.4, health: 10, speed: 0.07, ai: 'grazer', drops: [[B.raw_beef, 1, 3, 1], [B.leather, 0, 2, 1]],
    model: () => quad({ bw: 10, bh: 10, bl: 16, body: '#5a3a28', head: '#5a3a28', snout: '#c8a090', horns: '#e8e0c8', hw: 8, hh: 8, hd: 6, leg: 10, lw: 4, legc: '#4a2e20', tail: [1, 8, 1], s: 1 }) }),
  craghorn: D({ display: 'Goat', w: 0.9, h: 1.3, health: 10, speed: 0.08, ai: 'grazer', leaps: true, drops: [], fallImmune: 10,
    model: () => quad({ bw: 8, bh: 8, bl: 14, body: '#e8e4dc', head: '#d8d4cc', horns: '#a09a90', hw: 6, hh: 7, hd: 7, leg: 10, lw: 3, legc: '#c8c4bc', tail: [2, 2, 2] }) }),
  dunrunner: D({ display: 'Horse', w: 1.4, h: 1.6, health: 22, speed: 0.1, ai: 'grazer', drops: [[B.leather, 0, 2, 1]], xp: 3, mount: { speed: 0.3, jump: [0.4, 1.0] },
    model: () => quad({ bw: 10, bh: 10, bl: 20, body: '#8a5a30', head: '#8a5a30', mane: '#2a1a10', ears: [2, 3], hw: 6, hh: 8, hd: 12, neck: 4, leg: 14, lw: 4, legc: '#6a4220', tail: [3, 12, 3], tailc: '#2a1a10' }) }),
  burrowkit: D({ display: 'Rabbit', w: 0.4, h: 0.5, health: 3, speed: 0.09, ai: 'grazer', hops: true, drops: [[B.raw_rabbit, 0, 1, 1], [B.rabbit_hide, 0, 1, 1], [B.rabbit_foot, 1, 1, 0.1]], xp: 1,
    model: () => quad({ bw: 5, bh: 5, bl: 7, body: '#a8825a', head: '#a8825a', ears: [1.5, 5], earc: '#c89a70', hw: 4, hh: 4, hd: 4, leg: 3, lw: 2, tail: [2, 2, 2], tailc: '#f0f0f0' }) }),
  greymaw: D({ display: 'Wolf', w: 0.6, h: 0.85, health: 8, speed: 0.11, ai: 'pet', damage: 4, drops: [],
    model: () => quad({ bw: 6, bh: 6, bl: 11, body: '#b8b4b0', head: '#c8c4c0', snout: '#8a8682', ears: [2, 2], hw: 6, hh: 6, hd: 4, leg: 8, lw: 2, tail: [2, 2, 7], tailUp: false }) }),
  hearthcat: D({ display: 'Cat', w: 0.6, h: 0.7, health: 10, speed: 0.11, ai: 'pet', damage: 2, drops: [[B.string, 0, 2, 1]],
    model: () => quad({ bw: 4, bh: 5, bl: 12, body: '#d8a060', head: '#d8a060', ears: [1.5, 2], hw: 5, hh: 4, hd: 5, leg: 6, lw: 2, tail: [1, 1, 8], tailUp: true, eye: '#40c040' }) }),
  duskfox: D({ display: 'Fox', w: 0.6, h: 0.7, health: 10, speed: 0.11, ai: 'fox', drops: [],
    model: () => quad({ bw: 6, bh: 6, bl: 10, body: '#d0602a', head: '#d0602a', snout: '#f0e0d0', ears: [2, 3], earc: '#2a1a10', hw: 7, hh: 6, hd: 5, leg: 6, lw: 2, legc: '#2a1a10', tail: [4, 4, 9], tailc: '#e8e0d8' }) }),
  bloomwing: D({ display: 'Bee', w: 0.7, h: 0.6, health: 10, speed: 0.06, ai: 'bee', fly: true, drops: [], xp: 1, model: beeModel }),
  silverfin: D({ display: 'Cod', w: 0.5, h: 0.3, health: 3, speed: 0.05, ai: 'fish', fly: true, fishItem: true, drops: [[B.silverfin, 1, 1, 1], [B.bone_meal, 1, 1, 0.05]], xp: 1,
    model: () => fishModel({ w: 3, h: 4, l: 9, body: '#a8b8c8', fin: '#7a8a9a' }) }),
  rosefin: D({ display: 'Salmon', w: 0.7, h: 0.4, health: 3, speed: 0.06, ai: 'fish', fly: true, fishItem: true, drops: [[B.rosefin, 1, 1, 1], [B.bone_meal, 1, 1, 0.05]], xp: 1,
    model: () => fishModel({ w: 3, h: 5, l: 12, body: '#c05040', fin: '#6a2a20' }) }),
  glassfish: D({ display: 'Tropical Fish', w: 0.5, h: 0.4, health: 3, speed: 0.05, ai: 'fish', fly: true, fishItem: true, drops: [[B.glassfish, 1, 1, 1]], xp: 1,
    model: () => fishModel({ w: 2, h: 5, l: 6, body: ['#f0e060', '#40a0e0', '#e06080', '#60e0a0'][(Math.random() * 4) | 0], fin: '#f0f0f0' }) }),
  spinepuff: D({ display: 'Pufferfish', w: 0.7, h: 0.7, health: 3, speed: 0.04, ai: 'fish', fly: true, fishItem: true, drops: [[B.spinepuff, 1, 1, 1], [B.bone_meal, 1, 1, 0.05]], xp: 1,
    model: () => fishModel({ w: 6, h: 6, l: 7, body: '#e8c050', fin: '#6a8a30', spines: '#f0f0e0' }) }),
});
// the three original farm animals keep their built-in passive AI; they share breeding/eggs/shearing via animals.js
