// NPC motion metrics in a real generated village (Leif 2026-11-29: "NPCs spin around and jump constantly"; "they
// can discreetly look at me"): per-mob body-yaw turn rate, sign flips of the turn, jumps a minute, and how often
// a villager's body turns to face a passing player. Shared by test/npc-motion.test.mjs; run alone for a report:
//   node test/npc-motion.mjs [ticks]
import { villageWorld, liveGame, groundY, findBlocks } from './ai-village.mjs';

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
// a village by day with its folk; the player walks a loop through it (o.walk) or stands far off
export function villageMotion(id = 4242, ticks = 2400, o = {}) {
  const { w, sink } = villageWorld(id);
  const bell = findBlocks(sink, d => d.name === 'hearth_bell')[0];
  const route = [];
  for (let a = 0; a <= 6.283; a += 0.01) { const x = Math.round(bell[0] + Math.cos(a) * 9), z = Math.round(bell[2] + Math.sin(a) * 9), y = groundY(w, x, z, bell[1] + 12); const q = route.at(-1); if (y != null && !(q && q[0] === x + 0.5 && q[2] === z + 0.5)) route.push([x + 0.5, y, z + 0.5]); }
  const start = [bell[0] + 0.5, bell[1] + 40, bell[2] + 0.5];   // overhead while they settle in, then the walk
  const g = liveGame(w, { at: start, time: o.time ?? 3000, daylight: 1, systems: ['villagers'], settlement: { type: 'settlement', kind: 'settlement', x: bell[0], y: bell[1], z: bell[2], r: 44, id, living: true } });
  g.step(200);   // settle in
  // more folk than a fresh village has (a crowd at the bell is where they bump), and farm animals
  const folk0 = g.entities.list.find(e => e.folk);
  for (let k = 0; k < (o.extra ?? 6) && folk0; k++) { const a = k * 2.4, x = Math.floor(bell[0] + Math.cos(a) * 5), z = Math.floor(bell[2] + Math.sin(a) * 5), y = groundY(w, x, z, bell[1] + 8); if (y == null) continue; const e = g.entities.spawn('hearthfolk', x + 0.5, y, z + 0.5); if (e) e.folk = { ...folk0.folk, fid: 900 + k, eid: e.id, act: null, bed: null, work: null, want: null, n: null, inv: null }; }
  for (let k = 0; k < (o.animals ?? 4); k++) { const a = k * 1.7 + 0.5, x = Math.floor(bell[0] + Math.cos(a) * 12), z = Math.floor(bell[2] + Math.sin(a) * 12), y = groundY(w, x, z, bell[1] + 8); if (y != null) g.entities.spawn(['woolback', 'snoutling'][k % 2], x + 0.5, y, z + 0.5); }
  const S = new Map();
  let ri = 0;
  g.step(ticks, k => {
    if (o.walk) { ri = (ri + 0.2) % route.length; const a = route[Math.floor(ri)], b = route[(Math.floor(ri) + 1) % route.length], f = ri % 1; g.player.pos.set(a[0] + (b[0] - a[0]) * f, Math.max(a[1], b[1]), a[2] + (b[2] - a[2]) * f); }   // a walk, about 4 blocks a second
    for (const e of g.entities.list) {
      if (e.dead || e.def.hostile) continue;
      let s = S.get(e); if (!s) { S.set(e, s = { type: e.folk ? 'folk' : e.type, yaw: e.yaw, turn: 0, flips: 0, lastSign: 0, jumps: 0, ground: e.onGround, faced: 0, near: 0, maxStep: 0, n: 0 }); continue; }
      const d = wrap(e.yaw - s.yaw); s.yaw = e.yaw; s.n++;
      s.turn += Math.abs(d); s.maxStep = Math.max(s.maxStep, Math.abs(d));
      if (Math.abs(d) > 0.02) { const sg = Math.sign(d); if (s.lastSign && sg !== s.lastSign) s.flips++; s.lastSign = sg; }
      if (s.ground && !e.onGround && e.vel.y > 0.3) s.jumps++;
      s.ground = e.onGround;
      const p = g.player.pos, dx = p.x - e.pos.x, dz = p.z - e.pos.z, dist = Math.hypot(dx, dz);
      if (dist < 6) { s.near++; if (Math.abs(wrap(Math.atan2(-dx, -dz) - e.yaw)) < 0.35) s.faced++; }
      if (e.folk && dist < 9) { s.near9 = (s.near9 || 0) + 1; if (e.look) { s.looked = (s.looked || 0) + 1; s.lookMax = Math.max(s.lookMax || 0, e.lookMax ?? 0); } }
    }
  });
  const mobs = [...S.values()].filter(s => s.n > 100);
  const per = mobs.map(s => ({ type: s.type, turnDegS: s.turn / s.n * 20 * 57.3, flipsMin: s.flips / s.n * 1200, jumpsMin: s.jumps / s.n * 1200, maxStepDeg: s.maxStep * 57.3, faceFrac: s.near ? s.faced / s.near : 0, near: s.near, near9: s.near9 || 0, looked: s.looked || 0, lookMax: s.lookMax || 0 }));
  const folk = per.filter(p => p.type === 'folk'), animals = per.filter(p => p.type !== 'folk');
  const avg = (l, k) => l.reduce((a, b) => a + b[k], 0) / (l.length || 1), max = (l, k) => Math.max(0, ...l.map(p => p[k]));
  const sum = l => ({ n: l.length, turnDegS: avg(l, 'turnDegS'), turnDegSMax: max(l, 'turnDegS'), flipsMin: avg(l, 'flipsMin'), jumpsMin: avg(l, 'jumpsMin'), jumpsMinMax: max(l, 'jumpsMin'), maxStepDeg: max(l, 'maxStepDeg') });
  const n9 = folk.reduce((a, p) => a + p.near9, 0), lk = folk.reduce((a, p) => a + p.looked, 0);
  return { per, folk: { ...sum(folk), faceFrac: avg(folk.filter(p => p.near > 40), 'faceFrac'), lookFrac: n9 ? lk / n9 : 0, lookMax: max(folk, 'lookMax') }, animals: sum(animals) };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const T = +(process.argv[2] || 2400);
  for (const id of [4242, 777]) for (const walk of [false, true]) {
    const r = villageMotion(id, T, { walk });
    const { per, ...sum } = r;
    console.log(id, walk ? 'player walking' : 'player away', JSON.stringify(sum, (k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v));
  }
}
