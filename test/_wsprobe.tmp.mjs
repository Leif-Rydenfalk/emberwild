import './dom-stub.mjs';
import '../src/gameplay_blocks.js'; import '../src/mobs/raiders.js'; import '../src/mobs/empire.js';
import { SYSTEMS } from '../src/registry.js';
import { R, resetRealm } from '../src/realm/index.js';
resetRealm();
const g = { ticks: 0, seed: 728256663, gen: { seed: 728256663, st: null }, worldSpawn: [0, 70, 0], meta: {}, world: { dim: 0, loadedAt: () => false, get: () => 0, top: () => 64 },
  player: { pos: { x: 100, y: 65, z: 50, distanceTo: () => 3 }, level: 30, mode: 'survival', pot: { v: 1, pts: 0, by: {} }, inv: [], sel: 0 },
  events: { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...a) { for (const f of this.h[e] || []) f(...a); } },
  entities: { list: [], spawn: () => null, remove() {}, dropItem() {} }, folk: { state: { settlements: {} } }, particles: {}, ui: { toast() {} }, audio: {} };
const sys = SYSTEMS.find(s => s.name === 'world_sim');
const times = []; let worst = 0, worstT = 0;
for (let t = 0; t < 40000; t++) { g.ticks++; if (t === 20000) g.ticks += 8000; const t0 = performance.now(); sys.tick(g); const ms = performance.now() - t0; times.push(ms); if (ms > worst) { worst = ms; worstT = t; } }
const s = [...times].sort((a, b) => a - b); console.log('n settlements', R.W.S.n, 'hour', R.W.hour, 'p50', s[s.length >> 1].toFixed(3), 'p99', s[Math.floor(s.length * 0.99)].toFixed(2), 'p999', s[Math.floor(s.length * 0.999)].toFixed(2), 'max', worst.toFixed(1), 'at', worstT);
console.log('top ticks', times.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 12).map(([v, i]) => i + ':' + v.toFixed(1)).join(' '));
let t0 = performance.now(); const snap = sys.save(); const ms = performance.now() - t0; t0 = performance.now(); const js = JSON.stringify(snap); console.log('save()', ms.toFixed(1), 'ms; stringify', (performance.now() - t0).toFixed(1), 'ms', (js.length / 1024).toFixed(0), 'KB');
