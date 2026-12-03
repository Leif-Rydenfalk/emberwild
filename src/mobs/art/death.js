// Death poses of the art models by body type (README "Horror monsters" 4; the styles and timing: src/mobs/death.js).
//   collapse  tip over sideways (eased), go limp, then slump and sink a little into the ground, fade at the end
//   crumble   tip part way, then the parts come apart: each drops to the ground, turns and slides out a little
//   burn      tips slowly and shrinks toward the ground while it chars (the char is the light pass in entities.js)
//   dissolve  stays upright, rises a little and thins to nothing (see-through), the motes are the particles
// Rigid parts only (no stretching). anim.js calls deathPose(e, m, alpha) on a dead mob and takes { rx, rz, iy }.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

function see(m, op) {
  if (!m.mats) return;
  m.dying = true;   // drawn on its own (batch.js): its own materials can fade
  for (const key in m.mats) { const mm = m.mats[key]; if (!mm.transparent) { mm.transparent = true; mm.depthWrite = false; mm.needsUpdate = true; } mm.opacity = op * (key === 'glass' ? 0.8 : 1); }
}
export function deathPose(e, m, alpha = 1) {
  const st = e.deathStyle || m.deathStyle || 'collapse', d = (e.dead || 1) - 1 + alpha, T = e.deathT || 28;
  const out = { rx: 0, rz: 0, iy: 0 };
  const fadeEnd = (k0) => { const f = clamp((d - (T - k0)) / k0, 0, 1); if (f > 0) see(m, 1 - f); };
  const inner = m.inner, U = e.anim || {};
  if (st === 'collapse') {
    const kk = Math.min(1, d / 7), ease = 1 - (1 - kk) * (1 - kk);
    out.rz = ease * Math.PI / 2 + (kk >= 1 ? Math.sin(Math.min(1, (d - 7) / 3) * Math.PI) * 0.06 : 0);   // a small bounce as it lands
    out.iy = -clamp((d - 10) / 14, 0, 1) * 0.18;   // slumps and sinks
    fadeEnd(8);
  } else if (st === 'crumble') {
    const kk = Math.min(1, d / 5), ease = 1 - (1 - kk) * (1 - kk);
    out.rz = ease * Math.PI / 5;
    const t = Math.max(0, d - 5);
    if (t > 0 && m.parts) {
      if (!U.dp) { U.dp = {}; for (const n in m.parts) { const p = m.parts[n]; U.dp[n] = { p: p.position.clone(), r: p.rotation.clone() }; } }
      const s = inner?.scale?.y || 1;
      let i = 0;
      for (const n in m.parts) {
        const p = m.parts[n], o = U.dp[n]; if (!o || p.parent !== inner) { i++; continue; }   // top-level parts fall; their children go with them
        const h = hash((e.id || 0) * 31 + i++), fall = Math.min(o.p.y - 0.05 / s, 0.5 * 9.8 * (t / 20) ** 2 / s * (0.7 + h * 0.6));
        p.position.set(o.p.x * (1 + Math.min(1, t / 10) * (0.4 + h * 0.5)), o.p.y - Math.max(0, fall), o.p.z + (h - 0.5) * Math.min(1, t / 10) * 0.3 / s);
        p.rotation.set(o.r.x + (h - 0.5) * Math.min(1, t / 8) * 1.6, o.r.y + (h - 0.3) * Math.min(1, t / 8), o.r.z + (h > 0.5 ? 1 : -1) * Math.min(1, t / 8) * 1.2);
      }
    }
    fadeEnd(8);
  } else if (st === 'burn') {
    const kk = Math.min(1, d / 16), ease = 1 - (1 - kk) * (1 - kk);
    out.rz = ease * Math.PI / 2 * 0.85;
    const k = clamp(1 - d / (T + 6), 0.25, 1);
    if (inner) { if (U.s0 === undefined) U.s0 = inner.scale.y; inner.scale.setScalar(U.s0 * k); }
    fadeEnd(6);
  } else {   // dissolve: upright, rises, thins
    out.iy = Math.min(0.5, d * 0.018);
    out.rx = Math.sin(d * 0.7 + (e.id || 0)) * 0.03;
    see(m, clamp(1 - d / (T - 4), 0, 1));
  }
  return out;
}
