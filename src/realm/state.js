// Shared live state of the realm package (one object, so the glue's modules share it without import cycles):
// R.W the world model (src/realm/world.js), R.game the game, R.handlers the hooks the parts register with onRealm
// (called with ('tick', g), ('hour', events), ('kill', entity, byPlayer), ('pledge' | 'unpledge', i)).
import { FLAG, nameOfSettlement } from './model.js';
import { pledges } from './standing.js';
export const R = { W: null, game: null, saved: null, phase: 0, base: null, links: new Map(), ctx: {}, lastPledge: 0, ready: false, seed: null, listeners: new WeakSet(), handlers: [], refined: null };
export function onRealm(fn) { R.handlers.push(fn); }
export function emitRealm(kind, a, b) { for (const h of R.handlers) try { h(kind, a, b); } catch (err) { console.error(err); } }
export const pledgedSet = g => new Set(pledges(g).map(s => +s).filter(Number.isInteger));
// a settlement's name (a warlord's seat is called by its own name)
export function nameOf(i) {
  const W = R.W; if (!W || !(i >= 0 && i < W.S.n)) return null;
  const S = W.S;
  if (S.flags[i] & FLAG.seat) { const l = W.lords.find(l => l.sid === i); if (l) return l.seat.name; }
  if (S.link[i] && typeof S.link[i] === 'object' && S.link[i].name) return S.link[i].name;      // a city of the Deep
  return nameOfSettlement(S, i);
}
