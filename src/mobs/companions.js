// Mob defs and box models for the companions (main thread: three.js). Donkey (longear) and mule (muleling), the
// sworn follower, and the small pieces other animals wear: a collar on wolves and cats (dyed, shown when tamed),
// packs on a chested donkey or mule. Behaviour: src/animals.js, src/pets/index.js, src/army/followers.js.
import { MOBS } from '../entities.js';
import { HORSE } from '../balance.js';
import { BY_NAME as B } from '../blocks.js';
import { interact, onAnimalSpawn } from '../animals.js';
import { FOLLOWER_DEF } from '../army/followers.js';
import { quad, biped, cube } from './hostile.js';
import './animals.js';

function horseLike(o) {
  const m = quad({ bw: o.bw, bh: 9, bl: 18, body: o.body, head: o.body, hw: 6, hh: 7, hd: 10, leg: o.leg, lw: 3.5, legc: o.leg2 || o.body });
  for (const sx of [-1, 1]) { const ear = cube(1.5, o.ear, 1.5, o.body); ear.position.set(sx * 2 / 16, (7 / 2 + o.ear / 2) / 16, -2 / 16); m.head.add(ear); }
  const tail = cube(2, 9, 2, o.mane); tail.position.set(0, (o.leg + 5) / 16, 9.5 / 16); tail.rotation.x = 0.4; m.root.add(tail);
  const packs = new (m.root.constructor)(); packs.visible = false;
  for (const sx of [-1, 1]) { const c = cube(3, 7, 7, '#7a5228'); c.position.set(sx * (o.bw / 2 + 1.5) / 16, (o.leg + 5) / 16, 2 / 16); packs.add(c); }
  m.root.add(packs); m.packs = packs;
  return m;
}
const animal = o => Object.assign({ dims: [0], xp: 2, ai: 'grazer', w: 1.4, h: 1.5, health: 22, speed: 0.1, drops: [[B.leather, 0, 2, 1]], mount: { speed: 0.3, jump: [0.4, 1.0] },
  onInteract: ({ game, ent }) => interact(game, ent), onSpawn: onAnimalSpawn }, o);
Object.assign(MOBS, {
  longear: animal({ display: 'Donkey', model: () => horseLike({ bw: 9, body: '#7a6a5a', leg: 11, leg2: '#5a4a3a', ear: 6, mane: '#3a3028' }) }),
  muleling: animal({ display: 'Mule', h: 1.6, model: () => horseLike({ bw: 9.5, body: '#4a3020', leg: 13, leg2: '#3a2416', ear: 5, mane: '#1a120a' }) }),
  sworn: Object.assign({}, FOLLOWER_DEF, { model: () => {
    const m = biped({ skin: '#c8987a', shirt: '#4a5a6a', pants: '#3a3028', eye: '#3a6a2a', nose: true, armc: '#4a5a6a', held: '#9a9aa4' });
    const tabard = cube(8.4, 10, 1, '#8a2a2a'); tabard.position.set(0, 16 / 16, -2.6 / 16); m.root.add(tabard);
    const band = cube(8.6, 1.5, 8.6, '#d8c060'); band.position.y = 6 / 16; m.head.add(band);
    return m;
  } }),
});
// pigs take a saddle and follow a carrot on a stick (classic); llamas ride and carry packs like donkeys
if (MOBS.snoutling && MOBS.snoutling.ai === 'passive') Object.assign(MOBS.snoutling, { ai: 'grazer', mount: { saddle: true, stick: true, speed: HORSE.pig.speed } });
if (MOBS.packhorn) MOBS.packhorn.onInteract = ({ game, ent }) => interact(game, ent);
for (const t of ['packhorn', 'snoutling']) {
  const d = MOBS[t]; if (!d || d.decked) continue;
  const base = d.model; d.decked = true;
  d.model = () => { const m = base(); const G = m.root.constructor, packs = new G(); packs.visible = false; for (const sx of [-1, 1]) { const c = cube(3, 6, 6, '#7a5228'); c.position.set(sx * 0.36, 0.95, 0.05); packs.add(c); } m.root.add(packs); m.packs = packs; const seat = cube(8.2, 1.5, 7, '#5a3a1a'); seat.position.set(0, t === 'snoutling' ? 0.62 : 1.38, 0); seat.visible = false; m.root.add(seat); m.saddle = seat; return m; };
}
// collars: a thin band round the neck, hidden until tamed (src/pets shows it), tinted by dye (src/animals.js)
for (const t of ['greymaw', 'hearthcat']) {
  const d = MOBS[t]; if (!d || d.collared) continue;
  const base = d.model; d.collared = true;
  d.model = () => { const m = base(); if (m.head) { const c = cube(7, 1.2, 1.5, '#c03030'); c.position.set(0, -2.5 / 16, 0.5 / 16); c.visible = false; m.head.add(c); m.collar = c; } return m; };
}
