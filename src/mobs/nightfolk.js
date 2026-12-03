// Creatures of the rare nights (Leif's approved idea 10, second half). Each belongs to one night, comes only while it
// lasts, only out in the open and the dark, and is gone with it:
//   red     Redmaw: a blood-furred wolf of the stalker brain. It circles while watched before it comes. It will not
//           step in on someone standing in lamplight (unless struck), and a bed ends the night.
//   green   Mourner: a green shade that will not hurt anyone. Speak to it (use) and it tells one thing and leaves a shard.
//   silver  Moonstag: a pale stag that bolts from a walker. Creep up (sneak) and touch it (use): it leaves a gift.
// Bounded (NIGHTKIN caps; the gifts of one night are capped too, and remembered across a save), looked after once every five seconds by the rare_nights system's own clock. No frame work.
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { BY_NAME as B } from '../blocks.js';
import { biped } from './hostile.js';
import { vanish } from './death.js';
import { state } from '../systems/rarenights.js';
import { MOB_VOICES } from '../audio/voices.js';
import { stalk } from './forest.js';
import { W } from '../weather.js';

export const NIGHTKIN = {
  red: { type: 'redmaw', cap: 2, say: 'Something red-furred moves out in the dark. It will not step into lamplight: stay by yours.' },
  green: { type: 'mourner', cap: 2, say: 'A green shape stands out in the grass. It seems to be waiting to be spoken to.' },
  silver: { type: 'moonstag', cap: 1, say: 'A pale stag walks under the moon. Go softly.' },
};
export const NEAR = 22, FAR = 34, DARK = 7;
export const WORDS = [
  '"I kept the lamp for them. I do not know which night they stopped coming."',
  '"Under the old church the stair goes on. We counted until counting stopped."',
  '"The bells were not for the hour. Remember that when you hear one far off."',
  '"We sowed the south field the week the sky turned. Someone should reap it."',
  '"There are ten fires that must not all be dark. I saw the ninth go."',
];

const look = (o) => () => { const m = biped(o); m.legs.forEach(l => (l.visible = false)); return m; };
const def = (name, o) => (MOBS[name] = Object.assign({ w: 0.6, h: 1.9, health: 20, speed: 0.1, xp: 0, drops: [], dims: [0] }, o));
def('redmaw', { ...MOBS.gloomwolf, ai: 'redmaw', display: 'Redmaw', health: 18, damage: 4, nightKin: 'red' });
def('mourner', { display: 'Mourner', ai: 'mourner', fly: true, health: 10, death: 'dissolve', nightKin: 'green', model: look({ skin: '#b0d8c0', shirt: '#5a8a70', pants: '#5a8a70' }), onInteract: speak });
def('moonstag', { display: 'Moonstag', w: 1.3, h: 2.6, health: 30, speed: 0.13, ai: 'moonstag', nightKin: 'silver', model: look({ skin: '#dfe8ff', shirt: '#c0ccea', pants: '#c0ccea' }), onInteract: touch });

Object.assign(MOB_VOICES, { mourner: ['wisp', 0.55], moonstag: ['wisp', 1.4] });
// what this night has already given: a green night leaves two shards, a silver night one stag's gift, however long you stay
export const given = { day: -1, n: {} };
const taken = (kind) => (given.day === W.day ? given.n[kind] || 0 : 0);
function gift(g, e, n) {
  const kind = e.def?.nightKin;
  if (kind) { given.n[kind] = taken(kind) + 1; if (given.day !== W.day) { given.day = W.day; given.n = { [kind]: 1 }; } }
  g.entities?.dropItem?.(B.lumen_shard, n, e.pos.x, e.pos.y + 1, e.pos.z);
  g.particles?.burst?.(e.pos.x, e.pos.y + 1.4, e.pos.z, e.type === 'mourner' ? 0x70ffb0 : 0xdfe8ff, 14, 0.08);
  vanish(g.entities, e);
}
export function speak({ game: g, ent: e }) {
  if (e.dead) return;
  g.ui?.toast?.(WORDS[(e.skin >>> 0) % WORDS.length]);
  gift(g, e, 1);
}
export function touch({ game: g, ent: e }) {
  if (e.dead) return;
  if (!g.player?.sneak) { e.ai.shy = 100; return; }
  g.ui?.toast?.('It lowers its antlers, and is moonlight.');
  gift(g, e, 3);
}

// lamplight where you stand holds the redmaw off; a blow from you ends its patience
AI.redmaw = (E, e, c) => {
  const p = c.game.player?.pos, ai = e.ai, struck = ai.angry > 0 || e.health < (ai.hp ?? e.def.health);
  if (!struck && p && (c.game.world.blockLightAt?.(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) ?? 0) > DARK) {
    c.face(c.dx, c.dz); ai.spd = 0.8; ai.hp = e.health;
    if (c.dist < 10) { ai.mode = 'circle'; return { mx: -c.dx, mz: -c.dz }; }
    ai.mode = 'freeze'; return { mx: 0, mz: 0 };
  }
  return stalk(E, e, c);
};
AI.mourner = (E, e, c) => {
  const w = c.game.world, gy = w.top ? w.top(Math.floor(e.pos.x), Math.floor(e.pos.z), e.pos.y + 2) : e.pos.y - 1;
  if (gy > 0) e.vel.y += Math.max(-0.02, Math.min(0.02, (gy + 1.2 - e.pos.y) * 0.02));
  e.ghostA = 0.75 + 0.2 * Math.sin((c.game.ticks | 0) * 0.05 + e.id);
  if (c.dist < 24) { c.face(c.dx, c.dz); if (c.dist > 6) { const k = 0.004 / (c.dist || 1); e.vel.x += c.dx * k; e.vel.z += c.dz * k; } }
  e.vel.multiplyScalar?.(0.9);
  return { mx: 0, mz: 0 };
};
AI.mourner.paritySafe = true;
AI.moonstag = (E, e, c) => {
  const p = c.game.player, ai = e.ai;
  if (e.hurt > 0 || (c.dist < 12 && !p?.sneak)) ai.shy = 100;
  if (ai.shy > 0) { ai.shy--; ai.mode = 'flee'; ai.spd = 1.7; c.face(-c.dx, -c.dz); return { mx: -c.dx, mz: -c.dz }; }
  ai.mode = 'freeze'; if (c.dist < 24) c.face(c.dx, c.dz);
  return { mx: 0, mz: 0 };
};

// one more of tonight's kind, somewhere open and dark round the player -> the entity or null
export function callKin(g, kind, rng = Math.random) {
  const K = NIGHTKIN[kind], E = g.entities, w = g.world, p = g.player?.pos;
  if (!K || !E?.list || !p || !w?.top) return null;
  if (MOBS[K.type].hostile && (g.rules?.difficulty ?? g.difficulty) === 'peaceful') return null;
  const out = E.list.filter(e => e.type === K.type && !e.dead).length;
  if (out + (kind === 'red' ? 0 : taken(kind)) >= K.cap) return null;
  for (let tries = 0; tries < 6; tries++) {
    const a = rng() * Math.PI * 2, d = NEAR + rng() * (FAR - NEAR);
    const x = Math.floor(p.x + Math.sin(a) * d), z = Math.floor(p.z + Math.cos(a) * d), y = w.top(x, z, p.y + 16);
    if (!(y > 0) || Math.abs(y + 1 - p.y) > 16 || w.get(x, y + 1, z) !== 0 || w.get(x, y + 2, z) !== 0) continue;
    if (w.skyExposed && !w.skyExposed(x, y + 1, z)) continue;
    if ((w.blockLightAt?.(x, y + 1, z) ?? 0) > DARK) continue;
    return E.spawn(K.type, x + 0.5, y + 1, z + 0.5);
  }
  return null;
}
const said = { kind: null };
export function tickKin(g, rng = Math.random) {
  const E = g.entities; if (!E?.list) return;
  const on = (g.world?.dim | 0) === 0 ? state.on : null;
  for (const e of E.list) if (e.def?.nightKin && !e.dead && e.def.nightKin !== on) vanish(E, e);   // the night is over
  if (!on) { said.kind = null; return; }
  if (callKin(g, on, rng) && said.kind !== on) { said.kind = on; g.ui?.toast?.(NIGHTKIN[on].say); g.audio?.mob?.('wolf', 'idle', 24); }
}
export const nightfolk = system({
  name: 'nightfolk',
  tick(g) { if (g.ticks % 100 === 0) tickKin(g); },
  save: () => ({ given }),
  load(o) { said.kind = null; given.day = o?.given?.day ?? -1; given.n = { ...(o?.given?.n || {}) }; },
});
