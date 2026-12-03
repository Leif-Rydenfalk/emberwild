// Horror monsters (README "Horror monsters", Leif 2026-12-01): the voidling family (Voidling, Gaunt, Watcher: the
// enderman role in three sizes) and the Nightfiend (a tall demon that vanishes by day). Light fights evil: they spawn
// only in the dark, the voidlings teleport out of daylight and torch light into darkness (or fade when there is
// none near), the Nightfiend burns off at sunrise. Also here: the risen's flesh comes rotten and cursed (src/itemprops.js),
// and the nausea view (the 'nausea' effect: the view sways and swims).
// Main thread; imported by main.js after the other mob packages (it reads their defs). Looks: src/mobs/art/species/horror.js.
import { MOBS } from '../entities.js';
import { HOOKS, system } from '../registry.js';
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { SPAWNS, addSpawn } from '../spawns.js';
import { ROLES } from '../systems/parity/ai/brain.js';
import { vanish, diffRank } from './death.js';
import { MOB_VOICES, MOB_SAMPLES } from '../audio/voices.js';
import { biped } from './hostile.js';
import { playGhost } from '../audio/ghost.js';

// ---------------------------------------------------------------- loot rules (def.loot: src/mobs/death.js rollLoot)
// eyes: rarer and harder than before; a bigger one gives more, and a harder world more (Leif: "the now more rare
// enderman dropping 2 eyes, or at least 1 eye, is more difficult")
export const EYES = {
  voidling: { sure: 0, first: [0.35, 0.5, 0.65], second: [0, 0, 0] },
  void_gaunt: { sure: 1, first: [1, 1, 1], second: [0.15, 0.25, 0.5] },
  void_watcher: { sure: 1, first: [1, 1, 1], second: [0.4, 0.6, 1] },
};
export function eyeCount(type, ctx) {
  const t = EYES[type]; if (!t) return 0;
  const d = diffRank(ctx.difficulty), L = ctx.looting || 0, r = ctx.rng || Math.random;
  let n = 0;
  if (r() < Math.min(1, t.first[d] + 0.1 * L)) n++;
  if (n && t.second[d] > 0 && r() < Math.min(1, t.second[d] + 0.1 * L)) n++;
  return n;
}
const range = (r, a, b) => a + Math.floor(r() * (b - a + 1));
export const LOOT = {
  voidling: (e, c) => [[B.void_eye, eyeCount('voidling', c)], [B.obsidian, (c.rng() < 0.5 ? 1 : 0)]],
  void_gaunt: (e, c) => [[B.void_eye, eyeCount('void_gaunt', c)], [B.obsidian, range(c.rng, 0, 2)]],
  void_watcher: (e, c) => [[B.void_eye, eyeCount('void_watcher', c)], [B.obsidian, range(c.rng, 1, 3)], [B.crying_obsidian ?? B.obsidian, c.rng() < 0.2 ? 1 : 0]],
  nightfiend: (e, c) => [[B.ember_core, range(c.rng, 1, 2) + (c.looting ? range(c.rng, 0, c.looting) : 0)], [B.obsidian, range(c.rng, 0, 2)], [B.skycrystal, c.rng() < 0.08 + 0.02 * (c.looting || 0) ? 1 : 0], [B.bone, range(c.rng, 1, 3)]],
};

// ---------------------------------------------------------------- the new defs
const tall = (o) => () => { const m = biped({ skin: o.c, shirt: o.c, pants: o.c, eye: o.eye, glow: false }); m.legs.forEach(l => (l.scale.y = o.k)); m.arms.forEach(a => (a.scale.y = o.k)); m.root.children.forEach(c => { if (!m.legs.includes(c)) c.position.y += (o.k - 1) * 0.75; }); return m; };   // the old box model (?noart)
Object.assign(MOBS, {
  void_gaunt: { display: 'Gaunt', w: 0.6, h: 3.9, health: 60, speed: 0.13, ai: 'enderman', damage: 9, hostile: true, dims: [0], teleports: true, shunsLight: true, death: 'dissolve', undead: false, xpBonus: 5,
    drops: [[B.void_eye, 1, 1, 1]], loot: LOOT.void_gaunt, model: tall({ c: '#120a1e', eye: '#ff60d0', k: 2.1 }) },
  void_watcher: { display: 'Watcher', w: 0.7, h: 5.3, health: 90, speed: 0.12, ai: 'enderman', damage: 12, hostile: true, dims: [0], teleports: true, shunsLight: true, death: 'dissolve', knockResist: 0.5, xpBonus: 10,
    drops: [[B.void_eye, 1, 2, 1]], loot: LOOT.void_watcher, model: tall({ c: '#0c0816', eye: '#f0f0ff', k: 3 }) },
  nightfiend: { display: 'Nightfiend', w: 1.4, h: 4.4, health: 80, speed: 0.09, ai: 'zombie', damage: 13, hostile: true, dims: [0], vanish: 'day', knockResist: 0.8, xpBonus: 20, doors: 'break',
    drops: [[B.ember_core, 1, 2, 1]], loot: LOOT.nightfiend, model: tall({ c: '#1a0c0c', eye: '#ff7a20', k: 1.8 }) },
});
if (MOBS.voidling) Object.assign(MOBS.voidling, { shunsLight: true, death: 'dissolve', loot: LOOT.voidling });
Object.assign(ROLES, { void_gaunt: 'enderman', void_watcher: 'enderman', nightfiend: 'zombie' });   // the parity brains (stare, anger, chase)
// voices: the family's warp voice lower and slower for the taller ones; the fiend roars
Object.assign(MOB_VOICES, { void_gaunt: ['warp', 0.8], void_watcher: ['warp', 0.62], nightfiend: ['roar', 0.6] });
Object.assign(MOB_SAMPLES, { void_gaunt: { s: 'mob_ghost', rate: 0.8 }, void_watcher: { s: 'mob_ghost', rate: 0.6, lp: 2200 }, nightfiend: { s: 'mob_roar', rate: 0.6, attack: 'mob_roar', lp: 2500 } });

// ---------------------------------------------------------------- spawning (dark only; the tall ones need room)
for (const r of SPAWNS.overworld?.monster || []) if (r.type === 'voidling' && r.base) r.w = 5;   // rarer than before (was 8 / 10)
export const ROWS = [
  addSpawn('overworld', 'monster', { type: 'void_gaunt', w: 2, n: [1, 1], minDanger: 0.6, room: 4, cap: 2 }),
  addSpawn('overworld', 'monster', { type: 'void_watcher', w: 0.6, n: [1, 1], minDanger: 1, night: true, cave: false, darkMoon: true, room: 6, cap: 1 }),
  addSpawn('overworld', 'monster', { type: 'nightfiend', w: 1, n: [1, 1], minDanger: 0.8, night: true, cave: false, room: 5, cap: 1, capR: 64 }),
];

// ---------------------------------------------------------------- light fights evil
// what light the mob stands in: 'torch' (block light over 7 at its feet or head), 'sun' (day and open sky, or bright
// daylight reaching into a cave mouth), or null (dark enough)
export function exposure(g, e) {
  const w = g.world; if (!w || w.dim !== 0 && w.dim !== undefined) return null;
  const h = e.h || 2, ys = [e.pos.y + 0.5, e.pos.y + h * 0.85];
  let bl = 0, sl = 0;
  for (const y of ys) { bl = Math.max(bl, w.blockLightAt?.(e.pos.x, y, e.pos.z) ?? 0); sl = Math.max(sl, w.skyLightAt?.(e.pos.x, y, e.pos.z) ?? 0); }
  if (bl > 7) return 'torch';
  const day = (g.daylight ?? 1) > 0.5;
  if (day && (w.skyExposed?.(e.pos.x, e.pos.y + h * 0.85, e.pos.z) || sl * (g.daylight ?? 1) >= 11)) return 'sun';
  return null;
}
const solidAt = (w, x, y, z) => { const b = w.get(x, y, z); return b > 0 && !!BLOCKS[b]?.solid; };
// a dark place it can stand within reach: a floor, room for its height, no sky, block light <= 3 (caves first: the
// search walks each column down from a little above it)
export function darkSpot(g, e, rng = Math.random, tries = 24, R = 24) {
  const w = g.world, h = Math.ceil(e.h || 2), day = (g.daylight ?? 1);
  for (let k = 0; k < tries; k++) {
    const x = Math.floor(e.pos.x + (rng() - 0.5) * 2 * R), z = Math.floor(e.pos.z + (rng() - 0.5) * 2 * R);
    if (w.loadedAt && !w.loadedAt(x, z)) continue;
    let run = 0;
    for (let y = Math.floor(e.pos.y) + 8; y > e.pos.y - 48; y--) {
      if (solidAt(w, x, y, z)) {
        if (run >= h) {
          const fy = y + 1, top = fy + h - 1;
          const bl = Math.max(w.blockLightAt?.(x, fy, z) ?? 0, w.blockLightAt?.(x, top, z) ?? 0), sl = (w.skyLightAt?.(x, top, z) ?? 0) * day;
          const liquid = BLOCKS[w.get(x, fy, z)]?.liquid || BLOCKS[w.get(x, y, z)]?.liquid;
          if (!liquid && bl <= 3 && sl <= 4 && !w.skyExposed?.(x, top, z)) return { x: x + 0.5, y: fy, z: z + 0.5 };
        }
        run = 0;
      } else if (BLOCKS[w.get(x, y, z)]?.liquid) run = 0; else run++;
    }
  }
  return null;
}
export function blinkTo(E, e, s) {
  const g = E.game;
  g.particles?.burst?.(e.pos.x, e.pos.y + (e.h || 2) / 2, e.pos.z, 0x6030a0, 16);
  e.pos.set(s.x, s.y, s.z); e.prev.copy(e.pos); e.vel?.set?.(0, 0, 0);
  g.audio?.play?.('teleport');
}
// once a second per mob (staggered): voidlings flee light into darkness, else fade; a Nightfiend burns off by day
export function shunTick(E, e, rng = Math.random) {
  const g = E.game, def = e.def;
  if (e.dead || e.noShun || (g.world?.dim ?? 0) !== 0) return null;   // noShun: galleries and screenshots pin one in place
  if (def.vanish === 'day' && (g.daylight ?? 1) > 0.5) { vanish(E, e, 'burn'); playGhost(g, 'sigh', { x: e.pos.x, y: e.pos.y + (e.h || 2) * 0.7, z: e.pos.z }, 0.05); return 'vanish'; }
  if (def.vanish === 'sun' && exposure(g, e) === 'sun') { vanish(E, e, 'fade'); playGhost(g, 'sigh', { x: e.pos.x, y: e.pos.y + (e.h || 2) * 0.7, z: e.pos.z }, 0.04); return 'vanish'; }
  if (!def.shunsLight) return null;
  const x = exposure(g, e); if (!x) { e.shunFail = 0; return null; }
  const s = darkSpot(g, e, rng);
  if (s) { blinkTo(E, e, s); e.shunFail = 0; return 'blink'; }
  if ((e.shunFail = (e.shunFail || 0) + 1) >= (x === 'sun' ? 2 : 6)) { vanish(E, e, 'fade'); playGhost(g, 'sigh', { x: e.pos.x, y: e.pos.y + (e.h || 2) * 0.7, z: e.pos.z }, 0.04); return 'vanish'; }   // no dark near: by day it is simply not there
  return 'wait';
}
system({
  name: 'horror_mobs',
  tick(g) {
    const E = g.entities; if (!E?.list?.length) return;
    const t = g.ticks | 0;
    for (const e of E.list) if ((e.def?.shunsLight || e.def?.vanish) && ((t + (e.id | 0)) % 20 === 0)) shunTick(E, e);
  },
});

// ---------------------------------------------------------------- the risen's flesh is rotten and cursed
export const ROTTEN = { pr: { rotten: 3, cursed: 1 } };
export const isRisen = (type, d) => !!(d?.hostile && (d.burns || d.undead || /walker|greyed|risen|drowned|husk|bog_body|hollowed/.test(type)) && !/archer|skeleton|bone/.test(type));
export function rotFlesh(mobs = MOBS) {
  let n = 0;
  for (const [type, d] of Object.entries(mobs)) {
    if (!isRisen(type, d) || !Array.isArray(d.drops)) continue;
    d.drops = d.drops.map(r => (r[0] === B.raw_meat && !r[4] ? (n++, [r[0], r[1], r[2], r[3], ROTTEN]) : r));
  }
  return n;
}
rotFlesh();

// ---------------------------------------------------------------- nausea: the view sways and swims
HOOKS.render.push((g, dt) => {
  const p = g.player, cam = g.camera, l = p?.fx?.level?.('nausea') || 0;
  const N = g._nausea ||= { k: 0, t: 0 };
  N.k += ((l ? Math.min(1, 0.6 + 0.2 * l) : 0) - N.k) * Math.min(1, (dt || 0.016) * 1.5);
  if (N.k < 0.01 || !cam) return;
  N.t += dt || 0.016;
  const k = N.k, t = N.t;
  cam.rotation.z += Math.sin(t * 1.3) * 0.09 * k + Math.sin(t * 2.9) * 0.025 * k;
  cam.rotation.x += Math.sin(t * 0.9 + 1) * 0.04 * k;
  cam.rotation.y += Math.sin(t * 0.7) * 0.035 * k;
  cam.fov += Math.sin(t * 1.7) * 7 * k; cam.updateProjectionMatrix(); cam.fov -= Math.sin(t * 1.7) * 7 * k;   // the swim, without drifting the base fov
});
