// Claiming relics and shrines (README "Claiming relics and shrines"; Leif 2026-11-30: "I want shrines and holy relics:
// when you go to them they give you power once you claim it. You get XP by exploring and learning from these holy
// relics, and also evil, deadly hell relics and sites.").
//   gesture  sneak + use the place's sacred stone (tablet, altar, idol, bell, crown ...) inside a relic place, a
//            sanctum, or a Hunger altar anywhere (the Deep, the underworld temples); plain use stays objectlore's
//   ritual   keep sneaking and stay put RITUAL[nature] ticks: motes rise, the place's caller blooms; standing up,
//            walking off or a hit breaks it quietly
//   claim    XP as orbs (lifetime XP -> fame), a lasting boon by nature (pot.boons), polarity (pot.grace / pot.shadow),
//            one lore line, a secret recipe at tier 2+, the relic's ability on held gear at tier 3; evil: defenders
//            first, then shadow, the craving and the hunt (HOOKS.spawnMul)
//   once     per player per relic (pot.relics); a claimed Hunger altar goes cold (hunger stone); claimed places
//            listed in game.meta.relicsClaimed (callers.js plays them quieter than visited ones)
// Pure parts (relicFor, relicKeyAt, claimRelic, boon helpers) are tested in test/claims.test.mjs with a fake game.
import { system, HOOKS } from '../../registry.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../../blocks.js';
import { hash3 } from '../../noise.js';
import { potOf, ABILITIES } from '../../magic/power.js';
import { addShadow, dreadOf, DREAD } from '../../magic/dread.js';
import { INSCRIPTIONS } from '../../lore/voice.js';
import { fragmentFor } from '../../lore/fragments.js';
import { STATE as SOULS, soulsFor } from './souls.js';

// ---------------------------------------------------------------- the table (ideas, not law: tune by feel)
export const RELICS = {
  pilgrim_graves: { nature: 'holy', tier: 1, xp: 30 },
  lone_belfry: { nature: 'holy', tier: 1, xp: 40 },
  candle_ossuary: { nature: 'holy', tier: 2, xp: 70 },
  sanctum: { nature: 'holy', tier: 3, xp: 160 },
  fallen_colossus: { nature: 'old', tier: 2, xp: 80 },
  god_bones: { nature: 'old', tier: 2, xp: 90 },
  hollow_god_shrine: { nature: 'evil', tier: 2, xp: 120, guards: ['grave_knight', 'bone_archer'] },
  thorn_crown: { nature: 'evil', tier: 2, xp: 130, guards: ['grave_knight', 'bone_archer'] },
  black_spire: { nature: 'evil', tier: 3, xp: 220, guards: ['grave_knight', 'grave_knight', 'bone_archer'] },
  hunger_altar: { nature: 'evil', tier: 3, xp: 260, hell: true, guards: ['deep_stalker', 'cinder_skeleton', 'cinder_skeleton'] },
};
export const CLAIM = {
  RITUAL: { holy: 80, old: 100, evil: 120 },       // ticks
  MOVE: 3,                                          // blocks you may drift during the ritual
  GUARD_R: 24, GUARD_SPAWN: [6, 10],
  BOON_MAX: 3,
  GRACE_MAX: 0.6, GRACE: 0.05, WASH: 0.12, SHADOW: 0.06, DIM: 0.05,   // x tier
  HUNT_T: 24000, HUNT_MUL: 1.5, HUNT_R: 48, HUNT_KEEP: 0.05, HUNT_KEEP_MAX: 0.15,
  MEND_REST: [90, 70, 50], MEND_T: 100,             // seconds; ticks
  CRAVE_EVERY: [6000, 4800, 3600], CRAVE_T: 160,
  SOULS: 0.15, EVERY: 20, ALTAR_CELL: 32,
};
// the sacred stone of a place: what you sneak-use
export const SACRED = /^(lore_tablet|altar_stone|hunger_altar|eclipse_stone|colossus_face|colossus_crown|funeral_bell|skull_candle|offering_bowl|pilgrim_staff|chained_stone|black_thorns|ossuary_wall)$/;
// secret recipes each nature teaches, in order (tier 2+)
export const TEACH = { holy: ['pilgrim_ash', 'mourning_bell'], old: ['saints_knucklebone'], evil: ['eclipse_lens', 'thorn_circlet'] };
const COLOR = { holy: 0xffe8a0, old: 0xd8ccb0, evil: 0x8a3aa8 };
const SITE_R = { sanctum: 44, pilgrim_graves: 20, lone_belfry: 18, candle_ossuary: 12, fallen_colossus: 34, god_bones: 34, hollow_god_shrine: 20, thorn_crown: 16, black_spire: 22 };

export const relicFor = kind => RELICS[kind] || null;
const claimed = p => { const pot = potOf(p); if (!pot) return {}; if (!pot.relics || typeof pot.relics !== 'object') pot.relics = {}; return pot.relics; };
export const isClaimed = (p, key) => !!claimed(p)[key];
export const boonLevel = (p, nature) => Math.min(CLAIM.BOON_MAX, p?.pot?.boons?.[nature] | 0);

// which relic a sneak-use at block (x, y, z) of id `id` reaches: { key, kind, relic, cx, cy, cz, callerId } or null
export function relicKeyAt(game, x, y, z, id) {
  const name = BLOCKS[id]?.name || ITEMS[id]?.name || '';
  if (!SACRED.test(name)) return null;
  const dim = game?.world?.dim | 0;
  if (name === 'hunger_altar') {
    const c = CLAIM.ALTAR_CELL;
    return { key: `altar:${dim}:${Math.floor(x / c)},${Math.floor(y / c)},${Math.floor(z / c)}`, kind: 'hunger_altar', relic: RELICS.hunger_altar, cx: x, cy: y, cz: z, callerId: null };
  }
  if (dim !== 0) return null;
  // soft first (never plans on the main thread); undefined = a cold spot the sites worker is still warming: on this one
  // click, plan it here (a sneak-use at a sacred stone is rare, and a relic you stand at must answer)
  let s = null;
  try { s = game.gen?.structureAtSoft ? game.gen.structureAtSoft(0, x, z) : undefined; if (s === undefined) s = game.gen?.structureAt?.(0, x, z) || null; } catch { s = null; }
  const kind = String(s?.kind || s?.type || ''), relic = RELICS[kind];
  if (!relic || Math.hypot(s.x - x, s.z - z) > (SITE_R[kind] || s.r || 16) + 2) return null;
  const callerId = kind + ':' + Math.round(s.x) + ',' + Math.round(s.z);
  return { key: 'site:' + callerId, kind, relic, cx: s.x, cy: y, cz: s.z, callerId };
}

// the lore line of a place, seeded by where it is
export function loreLine(kind, seed) {
  const pool = INSCRIPTIONS[kind];
  const r = Math.abs(seed | 0);
  if (pool?.length) return pool[r % pool.length];
  return fragmentFor(kind === 'hunger_altar' ? 'deep_city' : kind, r, { marks: 0, topic: kind === 'hunger_altar' ? 'ember' : undefined });
}

// grant a claim (no ritual, no timing: the ritual calls this at its end). Mutates the player. -> what happened
export function claimRelic(game, p, at) {
  if (!p || !at?.relic || isClaimed(p, at.key)) return null;
  const R = at.relic, pot = potOf(p), now = game?.ticks | 0;
  claimed(p)[at.key] = now || 1;
  const out = { key: at.key, kind: at.kind, nature: R.nature, xp: R.xp, line: null, taught: null, marked: null };
  // experience: orbs where you stand (counts toward lifetime XP through the 'xp' event)
  if (game?.xpOrbs) game.xpOrbs(R.xp); else p.addXp?.(R.xp);
  // the boon of its nature
  pot.boons ||= {}; pot.boons[R.nature] = Math.min(CLAIM.BOON_MAX, (pot.boons[R.nature] | 0) + 1);
  // polarity
  if (R.nature === 'holy') {
    pot.grace = +Math.min(CLAIM.GRACE_MAX, (pot.grace || 0) + CLAIM.GRACE * R.tier).toFixed(4);
    pot.shadow = +Math.max(0, (pot.shadow || 0) - CLAIM.WASH * R.tier).toFixed(4);
  } else if (R.nature === 'evil') {
    addShadow(p, CLAIM.SHADOW * R.tier);
    pot.grace = +Math.max(0, (pot.grace || 0) - CLAIM.DIM * R.tier).toFixed(4);
    pot.hunt = now + CLAIM.HUNT_T;
    p.fx?.add?.('hunger', 1, CLAIM.CRAVE_T);
  }
  // knowledge: the line (only now, the one claim), a secret recipe at tier 2+, the relic's ability at tier 3
  const seed = Math.floor(hash3(Math.floor(at.cx), Math.floor(at.cy), Math.floor(at.cz), ((game?.seed | 0) * 7 + 9151) | 0) * 2147483647);
  out.line = loreLine(at.kind, seed);
  if (R.tier >= 2) {
    p.known ||= new Set();
    const n = (TEACH[R.nature] || []).find(n => B[n] !== undefined && !p.known.has(B[n]));
    if (n) { p.known.add(B[n]); out.taught = n; }
  }
  if (R.tier >= 3) out.marked = markHeld(p, R.nature);
  // a Hunger altar goes cold
  if (at.kind === 'hunger_altar' && game?.world?.set && B.hunger_stone !== undefined) { try { game.world.set(at.cx, at.cy, at.cz, B.hunger_stone); } catch { /* read-only world */ } }
  // the place stops calling as loud (callers.js)
  if (at.callerId && game?.meta) { const a = Array.isArray(game.meta.relicsClaimed) ? game.meta.relicsClaimed : (game.meta.relicsClaimed = []); if (!a.includes(at.callerId)) a.push(at.callerId); game.saveDirty = true; }
  return out;
}
// the relic's ability on the held gear, when the gear takes it and has none
export function markHeld(p, nature) {
  const st = p?.held?.() ?? p?.inv?.[p?.sel | 0]; const d = st && ITEMS[st.id]; if (!d || st.ess?.k) return null;
  const order = { holy: ['warding', 'mending_touch'], evil: ['nightbite'], old: ['keen_sight'] }[nature] || [];
  const k = order.find(k => ABILITIES[k]?.gear(d)); if (!k) return null;
  st.ess = { ...(st.ess || {}), k };
  return k;
}

// ---------------------------------------------------------------- boons (each EVERY ticks; pure enough to test)
export function boonTick(g, p, t) {
  const b = p?.pot?.boons; if (!b) return;
  const H = boonLevel(p, 'holy'), O = boonLevel(p, 'old'), E = boonLevel(p, 'evil'), T = CLAIM.EVERY + 10;
  const mem = (p._boon ||= { mend: -1e9, crave: t });
  if (H) {
    const maxH = p.maxHealth || 20;
    if (p.health > 0 && p.health < maxH / 2 && t - mem.mend >= CLAIM.MEND_REST[H - 1] * 20) { mem.mend = t; p.fx?.add?.('mend', 1, CLAIM.MEND_T); }
    if (dreadOf(p) >= DREAD.MIN) p.fx?.add?.('ward', 1, T);
  }
  if (O) {
    const d = ITEMS[p.held?.()?.id];
    if (p.pos?.y < 48 && (d?.tool === 'pick' || d?.tool === 'shovel')) p.fx?.add?.('haste', 1, T);
  }
  if (E) {
    const tm = (g.time ?? 6000) % 24000, night = tm > 13000 && tm < 23000;
    if (night || p.pos?.y < 40) p.fx?.add?.('might', 1, T);
    if (t - mem.crave >= CLAIM.CRAVE_EVERY[E - 1]) { mem.crave = t; p.fx?.add?.('hunger', 1, CLAIM.CRAVE_T); }
  }
}
// the hunt: monsters spawn more round a player who took from the dark
export function huntMul(g, x, y, z) {
  const p = g?.player, pot = p?.pot; if (!pot?.boons?.evil || !p.pos) return 1;
  if (Math.hypot(p.pos.x - x, p.pos.z - z) > CLAIM.HUNT_R) return 1;
  let m = 1 + Math.min(CLAIM.HUNT_KEEP_MAX, CLAIM.HUNT_KEEP * boonLevel(p, 'evil'));
  if ((g.ticks | 0) < (pot.hunt | 0)) m *= CLAIM.HUNT_MUL;
  return m;
}

// ---------------------------------------------------------------- the ritual (game side)
const RIT = { cur: null, guards: new Map() };   // guards: key -> [entities]
export const ritualState = RIT;
function groundNear(w, x, y, z) {
  for (let dy = 6; dy >= -8; dy--) { const yy = Math.floor(y) + dy; if (w.get(x, yy - 1, z) > 0 && !(w.get(x, yy, z) > 0) && !(w.get(x, yy + 1, z) > 0)) return yy; }
  return null;
}
export function wakeGuards(g, at) {
  const list = [], R = at.relic, p = g.player, w = g.world;
  for (let i = 0; i < (R.guards || []).length; i++) {
    const a = Math.random() * Math.PI * 2, d = CLAIM.GUARD_SPAWN[0] + Math.random() * (CLAIM.GUARD_SPAWN[1] - CLAIM.GUARD_SPAWN[0]);
    const x = Math.floor(p.pos.x + Math.cos(a) * d), z = Math.floor(p.pos.z + Math.sin(a) * d), y = w?.get ? groundNear(w, x, p.pos.y, z) : Math.floor(p.pos.y);
    if (y === null) continue;
    const e = g.entities?.spawn?.(R.guards[i], x + 0.5, y, z + 0.5) || g.entities?.spawn?.('mirewalker', x + 0.5, y, z + 0.5);
    if (e) { list.push(e); g.particles?.burst?.(x + 0.5, y + 0.5, z + 0.5, 0x3a1a3a, 12, 0.08); }
  }
  RIT.guards.set(at.key, list);
  try { g.audio?.playCatalog?.('bell_toll', { vol: 0.35, prio: 1, bus: 'amb', lp: 1200 }); } catch { /* no audio */ }
  return list;
}
export const guardsLeft = (g, key, p) => (RIT.guards.get(key) || []).filter(e => !e.dead && e.health > 0 && (!p?.pos || Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y, e.pos.z - p.pos.z) < CLAIM.GUARD_R)).length;

// sneak-use: start a ritual (true: the use is taken)
export function trySneakUse(g, p, hit) {
  const id = hit.id ?? g.world?.get?.(hit.x, hit.y, hit.z);
  const at = relicKeyAt(g, hit.x, hit.y, hit.z, id); if (!at) return false;
  if (isClaimed(p, at.key)) { try { g.audio?.play?.('bell', { pitch: 0.5 }); } catch {} return true; }   // it has given what it had: a low bell
  if (at.relic.guards) {
    if (!RIT.guards.has(at.key)) { wakeGuards(g, at); return true; }
    if (guardsLeft(g, at.key, p) > 0) { try { g.audio?.play?.('whisper'); } catch {} return true; }
  }
  if (RIT.cur?.at.key === at.key) return true;
  RIT.cur = { at, t0: g.ticks | 0, x: p.pos.x, y: p.pos.y, z: p.pos.z, hp: p.health };
  try { const cs = g.audio?.callerSys; if (at.callerId && cs?.bloom) { cs.bloom.set(at.callerId, g.audio.now()); cs.markVisited?.(g, at.callerId); } } catch { /* no audio */ }
  try { g.audio?.play?.(at.relic.nature === 'evil' ? 'whisper' : 'bell', { pitch: 0.8 }); } catch {}
  return true;
}
// each tick while a ritual runs -> 'broken' | 'claimed' | 'running' | null
export function ritualTick(g) {
  const R = RIT.cur, p = g.player; if (!R) return null;
  const moved = Math.hypot(p.pos.x - R.x, p.pos.y - R.y, p.pos.z - R.z) > CLAIM.MOVE;
  if (!p.sneak || p.dead || moved || p.health < R.hp - 0.01) { RIT.cur = null; return 'broken'; }
  const nat = R.at.relic.nature, el = (g.ticks | 0) - R.t0, need = CLAIM.RITUAL[nat];
  if (el % 3 === 0) { const a = Math.random() * 6.28, r = 0.6 + 1.6 * Math.random() * (1 - el / need); g.particles?.motes?.(p.pos.x + Math.cos(a) * r, p.pos.y + 0.2 + 1.4 * (el / need), p.pos.z + Math.sin(a) * r, COLOR[nat], 2, 0.4, 1.3); }
  if (el < need) return 'running';
  RIT.cur = null;
  const res = claimRelic(g, p, R.at); if (!res) return 'broken';
  g.particles?.glints?.(p.pos.x, p.pos.y + 1.2, p.pos.z, COLOR[nat], 12, 0.9);
  try {
    if (nat === 'evil') { g.audio?.playCatalog?.('bell_toll', { vol: 0.3, prio: 1, bus: 'amb', lp: 900 }); g.audio?.play?.('whisper'); }
    else g.audio?.play?.('bell', { pitch: nat === 'holy' ? 1.3 : 0.8 });
  } catch { /* no audio */ }
  if (res.line) g.ui?.toast?.(res.line, 'lore');
  g.ui?.refresh?.();
  g.events?.emit?.('relic_claimed', res);
  return 'claimed';
}

// ---------------------------------------------------------------- wiring
HOOKS.click.push((game, what) => {
  if (what !== 'use') return undefined;
  const p = game.player; if (!p || !p.sneak || p.dead || !p.pos) return undefined;
  const hit = game.target?.()?.hit; if (!hit) return undefined;
  if (!trySneakUse(game, p, hit)) return undefined;
  game.swing = 6;
  return true;
});
HOOKS.spawnMul.push(huntMul);
HOOKS.recipes.push(({ shapeless }) => {
  const S = { secret: true };
  if (B.pilgrim_ash !== undefined) shapeless([B.bone_meal, B.bone_meal, B.candle], B.pilgrim_ash, 2, 'relics', S);
  if (B.mourning_bell !== undefined) shapeless([B.iron_ingot, B.iron_ingot, B.iron_ingot, B.gold_ingot, B.string], B.mourning_bell, 1, 'relics', S);
  if (B.saints_knucklebone !== undefined) shapeless([B.bone, B.gold_nugget, B.candle], B.saints_knucklebone, 1, 'relics', S);
  if (B.eclipse_lens !== undefined) shapeless([B.obsidian, B.glass, B.gold_ingot], B.eclipse_lens, 1, 'relics', S);
  if (B.thorn_circlet !== undefined) shapeless([B.black_thorns, B.black_thorns, B.black_thorns, B.gold_ingot], B.thorn_circlet, 1, 'relics', S);
});

// ---------------------------------------------------------------- dev: /relic [list|here|claim] (cheats), window.__emberwildClaims
const SITE_KINDS = Object.keys(RELICS).filter(k => k !== 'hunger_altar');
export function relicCommand(g, which = 'list') {
  const p = g.player; if (!p?.pos) return 'no player';
  if (which === 'claim') {
    const hit = g.target?.()?.hit; if (!hit) return 'look at the sacred stone';
    const at = relicKeyAt(g, hit.x, hit.y, hit.z, hit.id ?? g.world.get(hit.x, hit.y, hit.z)); if (!at) return 'not a relic';
    const r = claimRelic(g, p, at); if (!r) return 'already claimed';
    if (r.line) g.ui?.toast?.(r.line, 'lore');
    return `${r.kind} (${r.nature}) +${r.xp} XP${r.taught ? ', taught ' + r.taught : ''}${r.marked ? ', marked ' + r.marked : ''}`;
  }
  if ((g.world?.dim | 0) !== 0) return 'overworld only';
  let list = [];
  try { list = (g.gen?.st?.near?.(0, p.pos.x - 2500, p.pos.z - 2500, p.pos.x + 2500, p.pos.z + 2500) || []).filter(s => SITE_KINDS.includes(s.kind || s.type)); } catch { list = []; }
  const o = list.map(s => ({ s, k: s.kind || s.type, d: Math.hypot(s.x - p.pos.x, s.z - p.pos.z) })).sort((a, b) => a.d - b.d);
  if (!o.length) return 'no relic place within 2500 blocks';
  const tag = x => isClaimed(p, 'site:' + x.k + ':' + Math.round(x.s.x) + ',' + Math.round(x.s.z)) ? ' (claimed)' : '';
  if (which === 'here') {
    const x = o.find(x => !tag(x)) || o[0], gy = g.gen?.sectionTop ? g.gen.sectionTop(0, Math.floor(x.s.x) >> 4, Math.floor(x.s.z) >> 4) : 120;
    p.pos.set(x.s.x + 0.5, gy + 2, x.s.z + 4.5); p.prev?.copy?.(p.pos); p.vel?.set?.(0, 0, 0); p.fallStart = null; g.arrival = null; g.surfaceDrop = true;
    return `${x.k} (${RELICS[x.k].nature}, tier ${RELICS[x.k].tier})`;
  }
  return o.slice(0, 8).map(x => `${x.k} ${Math.round(x.d)}${tag(x)}`).join(', ');
}
if (typeof window !== 'undefined') window.__emberwildClaims = { RELICS, CLAIM, SACRED, relicKeyAt, claimRelic, isClaimed, trySneakUse, ritualTick, relicCommand, state: RIT };

let installed = null;
system({
  name: 'claims',
  tick(g) {
    const p = g.player; if (!p?.pos) return;
    if (installed !== g) {
      installed = g; RIT.cur = null; RIT.guards.clear();
      if (g.mods?.commands) g.mods.commands.relic = { fn: (a, gg) => gg.ui?.chat?.('✧ ' + relicCommand(gg, a[0] || 'list'), 'sys'), cheat: true, help: '/relic [list|here|claim]' };
      g.events?.on?.('kill', e => {
        const L = boonLevel(g.player, 'evil'); if (!L || e?.playerHitAt === undefined || (g.ticks ?? 0) - e.playerHitAt > 100) return;
        const s = soulsFor(e); if (s) SOULS.souls += Math.round(s * CLAIM.SOULS * L);
      });
    }
    const t = g.ticks | 0;
    if (RIT.cur) ritualTick(g);
    if (t % CLAIM.EVERY === 0) boonTick(g, p, t);
  },
});
