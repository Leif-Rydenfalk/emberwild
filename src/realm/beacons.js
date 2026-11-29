// The end: ten beacons and a million wizards. Leif 2026-11-29: "there's no one final boss. The final step is to create
// an army of 1 million+ wizards and have 10 beacons and stop evil for good."
//   sites     ten old beacon places per world (deterministic by seed), far apart, rings out from the world's heart:
//             hill-tops where the Lampward's fires once stood. They call to you (the sacred choir of
//             src/audio/callers.js, registered by the live glue), nothing is marked.
//   lighting  a vanilla beacon block set on its frame within a few blocks of the site, while no dark host stands
//             within `clearR` of it, lights the old fire: it is a ward (src/realm/armies.js wards: dark hosts inside
//             bleed morale and supply, warlords will not march on what lies under it, monsters spawn less) whose
//             reach grows with your power and the wizards of your realm.
//   the end   all ten lit and a million wizards in your realm (its settlements' wizards and your wizard regiments):
//             the dark is banished for good. Every warlord falls, every host scatters (W.banished).
// Pure: no DOM, no world.
import { rngOf, placeOf } from '../lore/fragments.js';
import { KINDS, ST } from './armies.js';
import { REALM, fall } from './war.js';

export const BEACON = { n: 10, ring0: 1200, ringStep: 1100, siteR: 12, clearR: 400, wardR: 1400, wardPer: 2600, wizards: 1e6 };
export function makeBeacons(seed, spawn = { x: 0, z: 0 }) {
  const r = rngOf(((seed | 0) ^ 0x6eac04) | 0), out = [], a0 = r() * Math.PI * 2;
  for (let k = 0; k < BEACON.n; k++) {
    const a = a0 + k * 2.399963 + (r() - 0.5) * 0.4, d = BEACON.ring0 + k * BEACON.ringStep + r() * 500;   // the golden angle: spread all round
    out.push({ id: k, x: Math.round(spawn.x + Math.cos(a) * d), z: Math.round(spawn.z + Math.sin(a) * d), name: placeOf('hearth', r), lit: false, litAt: -1, power: 0, by: null });
  }
  return out;
}
export const wardRadius = b => (b.lit ? BEACON.wardR + BEACON.wardPer * b.power : 0);
// Float64Array [x, z, r, ...] for tickRegiments
export function wards(W) {
  const lit = (W.beacons || []).filter(b => b.lit), a = new Float64Array(lit.length * 3);
  lit.forEach((b, k) => { a[k * 3] = b.x; a[k * 3 + 1] = b.z; a[k * 3 + 2] = wardRadius(b); });
  return a;
}
export function wardAt(W, x, z) { for (const b of W.beacons || []) if (b.lit && Math.hypot(b.x - x, b.z - z) < wardRadius(b)) return b; return null; }
// the beacon site within reach of x,z (a block placed there)
export function siteAt(W, x, z, r = BEACON.siteR) { for (const b of W.beacons || []) if (Math.hypot(b.x - x, b.z - z) <= r) return b; return null; }
export function hostsNear(W, x, z, r) { const A = W.A; let s = 0; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] >= 0 && Math.hypot(A.x[a] - x, A.z[a] - z) < r) s += A.count[a]; return s; }
// try to light beacon b with the lighter's power (0..1); -> 'lit' | 'dark' (a host too near) | 'already'
export function lightBeacon(W, b, power = 0, by = null) {
  if (!b) return null;
  if (b.lit) return 'already';
  if (hostsNear(W, b.x, b.z, BEACON.clearR) >= 1) return 'dark';
  b.lit = true; b.litAt = W.hour; b.power = Math.max(0, Math.min(1, power)); b.by = by;
  W.ev.push({ t: 'beacon', k: b.id, x: b.x, z: b.z, lit: (W.beacons || []).filter(q => q.lit).length });
  return 'lit';
}
export function douseBeacon(W, b) { if (!b?.lit) return; b.lit = false; W.ev.push({ t: 'douse', k: b.id, x: b.x, z: b.z }); }
// the wizards of your realm: in its settlements and in your regiments
export function wizardsOf(W, pledgedSet) {
  let s = 0; const S = W.S;
  if (pledgedSet) for (const i of pledgedSet) if (S.alive[i]) s += S.wizard[i];
  const A = W.A; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === REALM && KINDS[A.kind[a]]?.wiz) s += A.count[a];
  return s;
}
// once an hour: the beacons' power follows yours, the end comes when all are lit and the wizards are enough
export function tickBeacons(W, ctx = {}) {
  const B = W.beacons || [];
  for (const b of B) if (b.lit) b.power = Math.max(b.power, Math.min(1, (ctx.power || 0) * 0.6 + Math.min(0.4, (ctx.wizards || 0) / BEACON.wizards * 0.4)));
  const lit = B.filter(b => b.lit).length;
  if (W.banished || lit < BEACON.n) return false;
  const wiz = ctx.wizards ?? wizardsOf(W, ctx.pledgedSet);
  if (wiz < BEACON.wizards) return false;
  W.banished = { at: W.hour, wizards: Math.round(wiz) };
  (W.lords || []).forEach((l, k) => { if (!l.fallen) fall(W, k, 'banished'); l.banished = true; });
  const A = W.A; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] >= 0) A.kill(a);
  W.ev.push({ t: 'dawn', wizards: Math.round(wiz) });
  return true;
}
export { ST };
