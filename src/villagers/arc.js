// The world arc (the empires builder's director: stir, light and shadow over the world's life). The villagers
// report the light they bring (a village woken, a trade, a house raised, a road joined) and read the shadow at a
// place. The director's API is read by duck typing so this works before and after it lands:
//   report: arc.event(kind, n) (src/world/arc.js) | arc.light(n, at, why) | arc.add('light', n, at, why) | arc.report({ kind: 'light', n, at, why })
//   shadow: arc.shadowAt(x, z) | arc.at(x, z).shadow | arc.shadow(x, z) | arc.shadow (a number)   -> 0..1
// Contributions made before the arc exists wait in a queue (bounded) and go in when it appears.
export const LIGHT = { trade: 1, wake: 4, house: 3, founded: 5, road: 2, day: 1 };
export const arcOf = g => g?.arc || g?.worldArc || null;
export const given = { total: 0, by: {} };
export function reportLight(g, n, at, why = 'folk') {
  if (!(n > 0)) return;
  given.total += n; given.by[why] = (given.by[why] || 0) + n;
  const a = arcOf(g);
  const Q = g ? (g.__arcQ ||= []) : [];                // per game: a world's deeds wait for that world's arc
  if (!a) { Q.push([n, at, why]); if (Q.length > 256) Q.shift(); return; }
  flush(a, Q);
  send(a, n, at, why);
}
// src/world/arc.js counts deeds by kind (arc.event): a woken village or a founded hamlet is 'revived'; settling
// and trades it counts itself from the 'folk'/'settled' and 'trade' events, so they are not sent twice; the
// realm's strength has no kind of its own and nudges arc.light directly (bounded).
const KIND = { wake: 'revived', founded: 'revived', daughter: 'revived' };
function send(a, n, at, why) {
  try {
    if (typeof a.event === 'function') {
      if (KIND[why]) return a.event(KIND[why], 1);
      if (why === 'realm' && typeof a.light === 'number') a.light = Math.min(1, a.light + Math.min(0.01, n * 0.0005));
      return;
    }
    if (typeof a.light === 'function') return a.light(n, at, why);
    if (typeof a.add === 'function') return a.add('light', n, at, why);
    if (typeof a.report === 'function') return a.report({ kind: 'light', n, at, why });
  } catch (e) { /* the director is optional */ }
}
function flush(a, Q) { while (Q.length) { const [n, at, why] = Q.shift(); send(a, n, at, why); } }
export function shadowAt(g, x, z) {
  const a = arcOf(g); if (!a) return 0;
  try {
    let v;
    if (typeof a.shadowAt === 'function') v = a.shadowAt(x, z);
    else if (typeof a.at === 'function') v = a.at(x, z)?.shadow;
    else if (typeof a.shadow === 'function') v = a.shadow(x, z);
    else v = a.shadow;
    return typeof v === 'number' ? Math.max(0, Math.min(1, v)) : 0;
  } catch (e) { return 0; }
}
export function resetArc() { given.total = 0; given.by = {}; }
// the arc's light (0..1): how much life has come back to the world
export function arcLight(g) { const a = arcOf(g); const v = a && (typeof a.light === 'number' ? a.light : a.light?.()); return typeof v === 'number' ? Math.max(0, Math.min(1, v)) : 0; }
// the arc's wake gate: villages wake only once the world has begun to stir (no arc: always)
export function wakeOpen(g) { const a = arcOf(g); try { return a?.gates ? !!a.gates().wake : true; } catch (e) { return true; } }
