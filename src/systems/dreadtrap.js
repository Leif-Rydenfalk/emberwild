// The rift trap and the dread of evil castles (README "Horror monsters" 6; Leif 2026-11-30, report 143705).
//   trap     stand on a Dread Sigil (src/content/horror.js; placed by structgen/evil.js in rare deadly castles): a second
//            of dread (the swell, dark motes, the light goes), then you wake in a sealed pocket 300-1000 blocks down
//            with a little light, and have to dig your way up. The sigil is spent (it fires once).
//   dread    in evil places (p.dread from src/magic/dread.js) now and then a far toll, a swell, a whisper, breathing,
//            a scream far off: rare and irregular, one at a time (src/audio/ghost.js toll / dread and the arcana's)
// Pure helpers (onSigil, pickTarget, carvePocket) for the tests; the system is the game side.
import { system } from '../registry.js';
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { playGhost } from '../audio/ghost.js';

export const TRAP = { build: 24, down: [300, 1000], floor: -1000, hold: 600, spread: 6 };
// is the player standing on a live sigil? -> [x, y, z] of it or null
export function onSigil(w, p) {
  if (!p?.onGround && p?.onGround !== undefined) return null;
  const x = Math.floor(p.pos.x), y = Math.floor(p.pos.y - 0.05), z = Math.floor(p.pos.z);
  return w.get(x, y, z) === B.dread_sigil ? [x, y, z] : null;
}
// where it sends you: hundreds of blocks straight down (a little aside), never through the floor of the world
export function pickTarget(x, y, z, rng = Math.random) {
  const d = TRAP.down[0] + Math.floor(rng() * (TRAP.down[1] - TRAP.down[0]));
  return { x: Math.floor(x + (rng() - 0.5) * 2 * TRAP.spread), y: Math.max(TRAP.floor, Math.floor(y - d)), z: Math.floor(z + (rng() - 0.5) * 2 * TRAP.spread) };
}
// a sealed pocket: 3 x 3 x 3 of air, a solid floor and shell (liquid and air round it become stone), one weak light
export function carvePocket(w, x, y, z) {
  const STONE = B.stone, L = [];
  for (let a = -2; a <= 2; a++) for (let b = -1; b <= 3; b++) for (let c = -2; c <= 2; c++) {
    const inside = Math.abs(a) <= 1 && Math.abs(c) <= 1 && b >= 0 && b <= 2;
    const X = x + a, Y = y + b, Z = z + c;
    if (inside) L.push([X, Y, Z, 0]);
    else { const v = w.get(X, Y, Z); if (v === 0 || BLOCKS[v]?.liquid || !BLOCKS[v]?.solid) L.push([X, Y, Z, STONE]); }
  }
  const glow = B.glow_lichen ?? B.torch; if (glow !== undefined) L.push([x + 1, y, z + 1, glow]);
  if (w.setMany) w.setMany(L); else for (const [a, b, c, v] of L) w.set(a, b, c, v);
  return L.length;
}

const S = { phase: 'idle', t: 0, at: null, to: null, from: null, wait: 30 + Math.random() * 40 };
export const TRAP_STATE = S;
system({
  name: 'dreadtrap',
  tick(g) {
    const p = g.player, w = g.world; if (!p || !w || p.dead) return;
    const P = g.particles;
    if (S.phase === 'idle') {
      if ((w.dim ?? 0) !== 0 || p.mode === 'creative' || p.mode === 'spectator' || (g.ticks | 0) % 4) return dreadAmbience(g, p);
      const at = onSigil(w, p); if (!at) return dreadAmbience(g, p);
      S.phase = 'build'; S.t = 0; S.at = at; S.from = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      w.set(at[0], at[1], at[2], B.spent_sigil ?? B.stone);   // it fires once
      playGhost(g, 'rift', { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z }, 0.09);
      return;
    }
    if (S.phase === 'build') {
      S.t++;
      if (P?.gloom) for (let k = 0; k < 3; k++) P.gloom(p.pos.x + (Math.random() - 0.5) * 2, p.pos.y + Math.random() * 2, p.pos.z + (Math.random() - 0.5) * 2, 1, 0.14);
      if (S.t === 8) p.fx?.add?.('blindness', 1, 100);
      if (S.t < TRAP.build) return;
      S.to = pickTarget(p.pos.x, p.pos.y, p.pos.z); S.phase = 'hold'; S.t = 0;
    }
    if (S.phase === 'hold') {   // held in the dark until the place below is there, then the pocket is cut round you
      S.t++;
      const T = S.to;
      p.pos.set(T.x + 0.5, T.y + 0.01, T.z + 0.5); p.prev?.copy?.(p.pos); p.vel?.set?.(0, 0, 0); p.fallDistance = 0; p.fall = 0;
      if (w.loadedAt?.(T.x, T.z, T.y) && w.get(T.x, T.y - 1, T.z) >= 0) {
        carvePocket(w, T.x, T.y, T.z);
        p.fx?.add?.('blindness', 1, 40); g.events?.emit?.('riftTrap', { from: S.from, to: T });
        playGhost(g, 'dread', { x: T.x + 3, y: T.y + 1, z: T.z }, 0.06);
        S.phase = 'idle'; S.t = 0; return;
      }
      if (S.t > TRAP.hold) { const F = S.from; p.pos.set(F.x, F.y + 0.2, F.z); p.prev?.copy?.(p.pos); S.phase = 'idle'; S.t = 0; }   // it never loaded: back where you stood
    }
  },
});
// evil places are never silent: a sound now and then while dread holds you (rare, irregular, one at a time)
const SET = ['toll', 'dread', 'whisper', 'breath', 'moan', 'toll'];
function dreadAmbience(g, p) {
  const d = p.dread || 0; if (d < 0.25 || !g.audio?.ctx) return;
  if ((S.wait -= 0.05 * (0.5 + d)) > 0) return;
  S.wait = 25 + Math.random() * 50;
  const name = SET[(Math.random() * SET.length) | 0], a = Math.random() * 6.283, r = name === 'toll' ? 30 + Math.random() * 30 : name === 'dread' ? 12 : 4 + Math.random() * 5;
  playGhost(g, name, { x: p.pos.x + Math.cos(a) * r, y: p.pos.y + 1, z: p.pos.z + Math.sin(a) * r }, 0.03 + 0.03 * d);
}
