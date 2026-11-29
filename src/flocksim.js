// Bird flocks: a boids simulation (Leif 2026-11-29: "make bird flocks run a boids algorithm and make birds a lot
// more, like hundreds or thousands of birds sometimes; make bird flocks a lot more variable").
// The whole simulation is FLOCK_SIM below, one self-contained function (no outer references): it runs in a Blob
// worker made from its source text (no build entry needed, it survives minification), or inline on the main thread
// when there are no workers (node tests). src/birds.js owns it: spawns flocks, feeds the height grid, renders.
//   per bird (structure of arrays): position, velocity, species, flock, state (fly / perched), timer, phase, rank
//   neighbours: a spatial hash (4-block cells, counting sort into one index array, capped at maxN per bird)
//   forces: separation, alignment, cohesion (local + a weak pull to the flock centre), goal seeking, V slots
//           (geese), terrain / water clearance from the height grid with look-ahead, predator scatter (the player,
//           hawks), perching on trees / roofs (songbirds, crows) and taking off, rain sending birds to cover
//   flocks: form (spawn), split (big flocks now and then, and after a hawk dive), merge (same species close by)
// Messages in:  init {max} | spawn {f} | grid {ox, oz, step, n, h} | step {dt, cam, rain, buf} | clear
// Message out:  frame {buf, n, flocks: [slot, id, sp, n, cx, cy, cz, speed, perched, takeoffs, fled, mode], ms}
// Frame layout, 8 floats per bird: x, y, z, species + phase * 0.99, vx, vy, vz, slot + 32 * state.
export const SPECIES = ['starling', 'goose', 'crow', 'songbird', 'gull', 'swift', 'bat', 'raven', 'hawk'];
export const SP = Object.fromEntries(SPECIES.map((s, i) => [s, i]));
export const FRAME = 8, SLOTS = 32;

export function FLOCK_SIM(port) {
  // species: [vMin, vMax, accel, sepR, aliR, wSep, wAli, wCoh, wCentre, wGoal, maxN, clear, flee, jitter]
  const T = [
    [8, 14, 22, 1.1, 3.6, 2.2, 1.4, 1.0, 0.25, 0.5, 9, 6, 14, 3],     // starling: tight, fast turning, murmurations
    [9, 12, 6, 1.4, 3.0, 1.6, 0.6, 0.0, 0.0, 0.8, 4, 30, 22, 0],      // goose: V slots do the work
    [5, 8, 7, 3.0, 6.0, 1.2, 0.3, 0.35, 0.05, 0.6, 6, 8, 12, 1.5],    // crow: loose
    [3.5, 7, 14, 1.0, 3.0, 1.5, 0.6, 0.6, 0.1, 1.2, 5, 1.5, 7, 4],    // songbird: flits tree to tree
    [6, 9, 5, 2.5, 6.0, 1.0, 0.2, 0.15, 0.03, 0.7, 5, 10, 10, 0.5],   // gull: soaring circles over the coast
    [14, 22, 28, 1.8, 5.0, 1.4, 0.5, 0.3, 0.05, 0.7, 6, 14, 6, 9],    // swift: speed, sharp turns
    [4, 8, 20, 1.0, 2.5, 1.6, 0.3, 0.3, 0.1, 1.0, 5, 2, 5, 10],       // bat: jittery
    [5, 8, 4, 4.0, 8.0, 1.0, 0.2, 0.1, 0.02, 0.6, 4, 14, 14, 0.3],    // raven: slow circling
    [9, 18, 12, 3.0, 3.0, 1.0, 0.0, 0.0, 0.0, 1.0, 2, 10, 0, 0.5],    // hawk: hunts the flocks
  ];
  const HAWK = 8, GOOSE = 1, SONG = 3, CROW = 2, BAT = 6, GULL = 4, RAVEN = 7, STAR = 0;
  let MAX = 0, n = 0, px, py, pz, vx, vy, vz, sp, fl, st, tm, ph, rk, out;
  const TBL = 8192, CS = 4, cnt = new Int32Array(TBL + 1), cur = new Int32Array(TBL + 1);
  let idx = new Int32Array(0), key = new Int32Array(0);
  const flocks = new Map(); let nextId = 1; const slotUsed = new Uint8Array(32);
  let grid = null, gOX = 0, gOZ = 0, gStep = 4, gN = 0;
  const rnd = Math.random;
  function alloc(max) {
    MAX = max; n = 0;
    px = new Float32Array(MAX); py = new Float32Array(MAX); pz = new Float32Array(MAX);
    vx = new Float32Array(MAX); vy = new Float32Array(MAX); vz = new Float32Array(MAX);
    sp = new Uint8Array(MAX); fl = new Int32Array(MAX); st = new Uint8Array(MAX); tm = new Float32Array(MAX); ph = new Float32Array(MAX); rk = new Int16Array(MAX);
    idx = new Int32Array(MAX); key = new Int32Array(MAX);
  }
  // terrain height (blocks) under x, z from the grid main sends (terrain or water surface); -1e9 off the grid
  function H(x, z) {
    if (!grid) return -1e9;
    const gx = Math.floor((x - gOX) / gStep), gz = Math.floor((z - gOZ) / gStep);
    if (gx < 0 || gz < 0 || gx >= gN || gz >= gN) return -1e9;
    return grid[gx + gz * gN];
  }
  function newFlock(o) {
    let slot = 0; while (slot < 32 && slotUsed[slot]) slot++;
    if (slot >= 32) return null;
    slotUsed[slot] = 1;
    const f = { id: nextId++, slot, sp: o.sp, mode: o.mode || 'wander', gx: o.gx ?? o.x, gy: o.gy ?? o.y, gz: o.gz ?? o.z, hx: o.x, hy: o.y, hz: o.z, life: o.life || 120, age: 0, perches: o.perches || [], swirl: o.swirl || 0, alt: o.alt || 0, n: 0, cx: o.x, cy: o.y, cz: o.z, speed: 0, perched: 0, takeoffs: 0, fled: 0, leader: -1, splitT: 20 + rnd() * 40, hawkHit: 0, ux: 0, uz: 0, vxs: 0, vzs: 0 };
    flocks.set(f.id, f); return f;
  }
  function spawn(o) {
    const f = newFlock(o); if (!f) return;
    const t = T[o.sp], hd = o.hd ?? rnd() * 6.283, spd = (t[0] + t[1]) * 0.5, cnum = Math.min(o.n | 0, MAX - n);
    for (let k = 0; k < cnum; k++) {
      const i = n++, s = o.spread || 4;
      sp[i] = o.sp; fl[i] = f.id; st[i] = 0; tm[i] = 0; ph[i] = rnd(); rk[i] = k;
      if (o.sp === GOOSE) {   // already in a V
        const row = Math.ceil(k / 2), side = k % 2 ? 1 : -1, c = Math.cos(hd), s2 = Math.sin(hd);
        px[i] = o.x - c * row * 1.6 - s2 * side * row * 1.3; pz[i] = o.z - s2 * row * 1.6 + c * side * row * 1.3; py[i] = o.y + (rnd() - 0.5) * 0.3;
      } else {
        const r = s * Math.cbrt(rnd()), a = rnd() * 6.283, b = Math.acos(2 * rnd() - 1);
        px[i] = o.x + r * Math.sin(b) * Math.cos(a); py[i] = o.y + r * Math.cos(b) * 0.5; pz[i] = o.z + r * Math.sin(b) * Math.sin(a);
      }
      const jit = o.sp === GOOSE ? 0 : 0.5;
      vx[i] = Math.cos(hd) * spd + (rnd() - 0.5) * spd * jit; vy[i] = (rnd() - 0.5) * jit; vz[i] = Math.sin(hd) * spd + (rnd() - 0.5) * spd * jit;
      if (o.perched && f.perches.length) { const p = f.perches[k % f.perches.length]; px[i] = p[0] + (rnd() - 0.5) * 0.8; py[i] = p[1]; pz[i] = p[2] + (rnd() - 0.5) * 0.8; st[i] = 1; tm[i] = 2 + rnd() * 10; vx[i] *= 0.001; vy[i] = 0; vz[i] *= 0.001; }
    }
  }
  function kill(i) {   // swap-remove
    const j = --n; if (i === j) return;
    px[i] = px[j]; py[i] = py[j]; pz[i] = pz[j]; vx[i] = vx[j]; vy[i] = vy[j]; vz[i] = vz[j];
    sp[i] = sp[j]; fl[i] = fl[j]; st[i] = st[j]; tm[i] = tm[j]; ph[i] = ph[j]; rk[i] = rk[j];
  }
  function hashOf(x, y, z) { return (((Math.floor(x / CS) * 73856093) ^ (Math.floor(y / CS) * 19349663) ^ (Math.floor(z / CS) * 83492791)) >>> 0) & (TBL - 1); }
  function rebuild() {
    cnt.fill(0);
    for (let i = 0; i < n; i++) { const k = hashOf(px[i], py[i], pz[i]); key[i] = k; cnt[k + 1]++; }
    for (let k = 0; k < TBL; k++) cnt[k + 1] += cnt[k];
    cur.set(cnt);   // write cursors
    for (let i = 0; i < n; i++) idx[cur[key[i]]++] = i;
  }
  // flock goals: wander targets, murmuration swirl, perch hops, leaving, cover in rain
  function goals(dt, cam, rain) {
    for (const f of flocks.values()) {
      f.age += dt;
      if (f.n === 0 && f.age > 1) { slotUsed[f.slot] = 0; flocks.delete(f.id); continue; }
      if (f.age > f.life && f.mode !== 'leave') {   // done here: fly off out of range
        f.mode = 'leave'; const a = Math.atan2(f.cz - cam[2], f.cx - cam[0]) + (rnd() - 0.5);
        f.gx = f.cx + Math.cos(a) * 600; f.gz = f.cz + Math.sin(a) * 600; f.gy = Math.max(f.cy, cam[1] + 30);
      }
      if (rain > 0.5 && f.mode !== 'leave' && f.mode !== 'cover' && f.sp !== GULL && f.sp !== GOOSE) {   // rain sends them to cover
        if (f.perches.length && (f.sp === SONG || f.sp === CROW)) { f.mode = 'perch'; f.restK = 4; }
        else { f.mode = 'leave'; const a = rnd() * 6.283; f.gx = f.cx + Math.cos(a) * 500; f.gz = f.cz + Math.sin(a) * 500; f.gy = f.cy; }
      }
      const t = f.age;
      if (f.mode === 'murmur') {   // a swirling cloud over its field: the goal runs lissajous loops with a slow drift
        const r = f.swirl;
        f.gx = f.hx + Math.sin(t * 0.21) * r + Math.sin(t * 0.67) * r * 0.35;
        f.gz = f.hz + Math.cos(t * 0.17) * r + Math.sin(t * 0.53 + 1) * r * 0.35;
        f.gy = f.hy + Math.sin(t * 0.31) * 8 + Math.sin(t * 0.9) * 3;
      } else if (f.mode === 'circle') {   // gulls, ravens, hawks soaring round a point
        const r = f.swirl || 18, w = (f.sp === RAVEN ? 0.12 : 0.18) * (f.id % 2 ? 1 : -1);
        f.gx = f.hx + Math.cos(t * w) * r; f.gz = f.hz + Math.sin(t * w) * r; f.gy = f.hy + Math.sin(t * 0.13) * 4;
      } else if (f.mode === 'wander') {
        const dx = f.gx - f.cx, dz = f.gz - f.cz;
        if (dx * dx + dz * dz < 64 || rnd() < dt * 0.02) { const a = rnd() * 6.283, r = 30 + rnd() * 60; f.gx = f.hx + Math.cos(a) * r; f.gz = f.hz + Math.sin(a) * r; const h = H(f.gx, f.gz); f.gy = Math.max(f.hy, h + T[f.sp][11] + 4); }
      } else if (f.mode === 'bat') {
        f.gx = f.hx + Math.sin(t * 0.9) * 7 + Math.sin(t * 2.3) * 2; f.gz = f.hz + Math.cos(t * 0.7) * 7; f.gy = f.hy + Math.sin(t * 1.3) * 2;
      }
    }
  }
  const hawks = [], O3 = [0, -1, 1];
  function stepBirds(dt, cam, rain) {
    rebuild();
    hawks.length = 0;
    for (let i = 0; i < n; i++) if (sp[i] === HAWK) hawks.push(i);
    const cx = cam[0], cy = cam[1], cz = cam[2];
    for (const f of flocks.values()) { f.leader = -1; f.lr = 1e9; }
    for (let i = 0; i < n; i++) { const f = flocks.get(fl[i]); if (f && f.sp === GOOSE && rk[i] < f.lr) { f.lr = rk[i]; f.leader = i; } }
    for (let i = n - 1; i >= 0; i--) {
      const s = sp[i], t = T[s], f = flocks.get(fl[i]);
      if (!f) { kill(i); continue; }
      const x = px[i], y = py[i], z = pz[i];
      const dcx = x - cx, dcy = y - cy, dcz = z - cz, dc2 = dcx * dcx + dcy * dcy + dcz * dcz;
      if (dc2 > 320 * 320 || (f.mode === 'leave' && dc2 > 240 * 240)) { kill(i); continue; }
      // predators: the player on foot, hawks diving
      let fx = 0, fy = 0, fz = 0, scared = 0;
      const fr = t[12];
      if (fr > 0 && dc2 < fr * fr) { const d = Math.sqrt(dc2) + 0.01, k = (fr - d) / fr; fx += dcx / d * k; fy += Math.max(0.3, dcy / d) * k; fz += dcz / d * k; scared = k; }
      if (s !== HAWK) for (const h of hawks) {
        const hx = x - px[h], hy = y - py[h], hz = z - pz[h], d2 = hx * hx + hy * hy + hz * hz;
        if (d2 < 100) { const d = Math.sqrt(d2) + 0.01, k = (10 - d) / 10; fx += hx / d * k * 1.5; fy += hy / d * k * 1.5; fz += hz / d * k * 1.5; scared = Math.max(scared, k); f.hawkHit = 1; }
      }
      if (st[i] === 1) {   // perched: sit, hop now and then, take off when scared, rested, or the flock moves on
        tm[i] -= dt;
        if (s === SONG && rnd() < dt * 0.4) { px[i] += (rnd() - 0.5) * 0.5; pz[i] += (rnd() - 0.5) * 0.5; vx[i] = (rnd() - 0.5) * 0.002; vz[i] = (rnd() - 0.5) * 0.002; }
        if (scared > 0.05 || (tm[i] <= 0 && rain < 0.5) || f.mode === 'leave') {
          st[i] = 0; f.takeoffs++;
          const a = scared > 0.05 ? Math.atan2(dcz, dcx) + (rnd() - 0.5) : rnd() * 6.283, v = t[1];
          vx[i] = Math.cos(a) * v * 0.7; vz[i] = Math.sin(a) * v * 0.7; vy[i] = v * 0.6;
          if (f.mode === 'perch' && rain < 0.5) f.mode = 'flit';
        }
        continue;
      }
      // neighbours from the hash (27 cells, capped)
      let sx = 0, sy = 0, sz = 0, ax = 0, ay = 0, az = 0, qx = 0, qy = 0, qz = 0, cN = 0, seen = 0;
      const sepR2 = t[3] * t[3], aliR2 = t[4] * t[4], maxN = t[10];
      const bx = Math.floor(x / CS), by = Math.floor(y / CS), bz = Math.floor(z / CS);
      scan: for (let a1 = 0; a1 < 3 && cN < maxN; a1++) for (let a2 = 0; a2 < 3 && cN < maxN; a2++) for (let a3 = 0; a3 < 3 && cN < maxN; a3++) {
        const ox = O3[a1], oy = O3[a2], oz = O3[a3];   // own cell first, so a capped scan is not lopsided
        const k = ((((bx + ox) * 73856093) ^ ((by + oy) * 19349663) ^ ((bz + oz) * 83492791)) >>> 0) & (TBL - 1);
        for (let q = cnt[k], e = cnt[k + 1]; q < e; q++) {
          const j = idx[q]; if (j === i || j >= n) continue;
          const dx = px[j] - x, dy = py[j] - y, dz = pz[j] - z, d2 = dx * dx + dy * dy + dz * dz;
          if (++seen > 64) break scan;   // dense cores: enough looked at
          if (d2 > aliR2) continue;
          if (d2 < sepR2 && d2 > 1e-6) { sx -= dx / d2; sy -= dy / d2; sz -= dz / d2; }
          if (sp[j] === s && st[j] === 0) { ax += vx[j]; ay += vy[j]; az += vz[j]; qx += dx; qy += dy; qz += dz; if (++cN >= maxN) break; }
        }
      }
      let ux = sx * t[5], uy = sy * t[5], uz = sz * t[5];
      if (cN > 0) { ux += (ax / cN - vx[i]) * t[6] * 0.5; uy += (ay / cN - vy[i]) * t[6] * 0.5; uz += (az / cN - vz[i]) * t[6] * 0.5; ux += qx / cN * t[7]; uy += qy / cN * t[7]; uz += qz / cN * t[7]; }
      // goal and flock centre
      const vMax = t[1];
      let gx = f.gx, gy = f.gy, gz = f.gz;
      if (s === GOOSE && f.leader >= 0 && f.leader !== i) {   // V slot behind the leader
        const L = f.leader, lv = Math.hypot(vx[L], vz[L]) + 1e-4, fxl = vx[L] / lv, fzl = vz[L] / lv, row = Math.ceil(rk[i] / 2), side = rk[i] % 2 ? 1 : -1;
        gx = px[L] - fxl * row * 1.6 - fzl * side * row * 1.3; gz = pz[L] - fzl * row * 1.6 + fxl * side * row * 1.3; gy = py[L] - row * 0.05;
        const ex = gx - x, ey = gy - y, ez = gz - z;
        ux += ex * 1.5 + (vx[L] - vx[i]) * 1.2; uy += ey * 1.5 + (vy[L] - vy[i]) * 1.2; uz += ez * 1.5 + (vz[L] - vz[i]) * 1.2;
      } else if (f.mode === 'perch' || f.mode === 'flit') {   // to a perch: each bird its own branch
        const P = f.perches[(rk[i] + (f.hop | 0)) % Math.max(1, f.perches.length)];
        if (P) {
          const ex = P[0] - x, ey = P[1] - y, ez = P[2] - z, d = Math.hypot(ex, ey, ez) + 1e-3;
          const want = Math.min(t[1], d * 1.2 + 0.8);
          ux += (ex / d * want - vx[i]) * 2.5; uy += (ey / d * want - vy[i]) * 2.5; uz += (ez / d * want - vz[i]) * 2.5;
          if (d < 0.6 && f.mode === 'perch') { st[i] = 1; px[i] = P[0] + (rnd() - 0.5) * 0.6; py[i] = P[1]; pz[i] = P[2] + (rnd() - 0.5) * 0.6; tm[i] = (f.restK || 1) * (3 + rnd() * 12); vx[i] *= 0.001; vy[i] = 0; vz[i] *= 0.001; continue; }
        }
      } else {
        const ex = gx - x, ey = gy - y, ez = gz - z, d = Math.hypot(ex, ey, ez) + 1e-3, w = t[9];
        ux += (ex / d * vMax - vx[i]) * w; uy += (ey / d * vMax - vy[i]) * w * 0.6; uz += (ez / d * vMax - vz[i]) * w;
        if (f.mode === 'murmur') {   // a murmuration keeps a sharp edge: free inside its radius, pulled hard back from outside
          const ex = f.cx - x, ey = f.cy - y, ez = f.cz - z, R = 3 + Math.cbrt(f.n) * 1.3, d = Math.hypot(ex, ey * 1.3, ez) + 1e-3;
          if (d > R) { const k = Math.min(30, (d - R) * 1.5); ux += ex / d * k; uy += ey / d * k; uz += ez / d * k; }
        } else if (s !== HAWK) { ux += (f.cx - x) * t[8] * 0.1; uy += (f.cy - y) * t[8] * 0.1; uz += (f.cz - z) * t[8] * 0.1; }
      }
      if (s === HAWK) {   // hunt: dive at the nearest flock's centre now and then
        let best = null, bd = 1e12;
        for (const g of flocks.values()) if (g.sp !== HAWK && g.n > 8) { const d2 = (g.cx - x) ** 2 + (g.cz - z) ** 2; if (d2 < bd) { bd = d2; best = g; } }
        if (best && bd < 120 * 120 && Math.sin(f.age * 0.15 + ph[i] * 6) > 0.2) { const ex = best.cx - x, ey = best.cy - y, ez = best.cz - z, d = Math.hypot(ex, ey, ez) + 1e-3; ux += (ex / d * t[1] - vx[i]) * 2; uy += (ey / d * t[1] - vy[i]) * 2; uz += (ez / d * t[1] - vz[i]) * 2; }
      }
      if (t[13] > 0) { ux += (rnd() - 0.5) * t[13]; uy += (rnd() - 0.5) * t[13] * 0.5; uz += (rnd() - 0.5) * t[13]; }
      if (scared > 0) { const k = t[2] * 2.5; ux += fx * k; uy += fy * k; uz += fz * k; f.fled++; }
      // terrain: stay clear of the ground (and ahead of it); a hard floor; a ceiling
      const clear = f.mode === 'perch' || f.mode === 'flit' ? 0.5 : t[11];
      const h0 = H(x, z), h1 = H(x + vx[i] * 1.5, z + vz[i] * 1.5), h = Math.max(h0, h1), floor = h + clear;
      const above = h > -1e8 && y > h0 - 3 && !(s === BAT && f.mode === 'bat');   // birds in a cave (bats at home) are under the grid's surface
      if (above && y < floor) uy += (floor - y) * 3 + Math.max(0, -vy[i]) * 2;
      if (y > 300) uy -= (y - 300);
      // integrate with an acceleration cap, then clamp speed
      const am = Math.hypot(ux, uy, uz), acap = t[2] * (scared > 0 ? 2 : 1);
      if (am > acap) { const k = acap / am; ux *= k; uy *= k; uz *= k; }
      let nvx = vx[i] + ux * dt, nvy = vy[i] + uy * dt, nvz = vz[i] + uz * dt;
      let spd = Math.hypot(nvx, nvy, nvz) + 1e-6;
      const lo = f.mode === 'perch' || f.mode === 'flit' ? 1 : t[0], hi = t[1] * (scared > 0 ? 1.4 : 1);
      if (spd > hi) { const k = hi / spd; nvx *= k; nvy *= k; nvz *= k; } else if (spd < lo) { const k = lo / spd; nvx *= k; nvy *= k; nvz *= k; }
      if (Math.abs(nvy) > spd * 0.7) nvy *= 0.9;   // no birds flying straight up or down for long
      vx[i] = nvx; vy[i] = nvy; vz[i] = nvz;
      px[i] = x + nvx * dt; py[i] = above ? Math.max(y + nvy * dt, h0 + 0.3) : y + nvy * dt; pz[i] = z + nvz * dt;
    }
  }
  // per flock: centre, speed, counts; perch flocks move on; splits and merges
  let orgT = 0;
  function summarize(dt) {
    for (const f of flocks.values()) { f.n = 0; f.sx = 0; f.sy = 0; f.sz = 0; f.ss = 0; f.perched = 0; }
    for (let i = 0; i < n; i++) {
      const f = flocks.get(fl[i]); if (!f) continue;
      f.n++; f.sx += px[i]; f.sy += py[i]; f.sz += pz[i]; f.ss += Math.hypot(vx[i], vy[i], vz[i]); if (st[i] === 1) f.perched++;
    }
    for (const f of flocks.values()) if (f.n) {
      f.cx = f.sx / f.n; f.cy = f.sy / f.n; f.cz = f.sz / f.n; f.speed = f.ss / f.n;
      if (f.mode === 'flit' && (rnd() < dt * 0.15)) { f.mode = 'perch'; f.hop = (f.hop | 0) + 1 + ((rnd() * 5) | 0); }   // off to other branches
      if (f.mode === 'perch' && f.perched === f.n && rnd() < dt * 0.02) f.mode = 'flit';
    }
    if ((orgT -= dt) > 0) return; orgT = 1;
    const list = [...flocks.values()];
    for (const f of list) {   // split: a big flock, now and then, or after a hawk dive tore it
      if (!f.n || f.mode === 'leave' || f.sp === GOOSE || f.sp === HAWK) continue;
      f.splitT -= 1;
      if (f.n >= 24 && (f.splitT <= 0 || (f.hawkHit && rnd() < 0.3))) {
        f.splitT = 25 + rnd() * 60; f.hawkHit = 0;
        const g = newFlock({ sp: f.sp, mode: f.mode, x: f.cx, y: f.cy, z: f.cz, life: f.life - f.age + 20, perches: f.perches, swirl: f.swirl * (0.6 + rnd() * 0.6) });
        if (!g) continue;
        const a = rnd() * 6.283, dx = Math.cos(a), dz = Math.sin(a);
        g.hx = f.hx + dx * (20 + rnd() * 40); g.hz = f.hz + dz * (20 + rnd() * 40); g.hy = f.hy + (rnd() - 0.5) * 10; g.gx = g.hx; g.gy = g.hy; g.gz = g.hz; g.age = f.age * rnd();
        const frac = 0.2 + rnd() * 0.3; let moved = 0;
        for (let i = 0; i < n; i++) if (fl[i] === f.id && st[i] === 0 && ((px[i] - f.cx) * dx + (pz[i] - f.cz) * dz) > 0 && moved < f.n * frac) { fl[i] = g.id; moved++; }
        g.n = moved; f.n -= moved;
      } else f.hawkHit = 0;
    }
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {   // merge: same species, centres close
      const f = list[a], g = list[b];
      if (f.sp !== g.sp || !f.n || !g.n || f.sp === GOOSE || f.sp === HAWK || f.mode === 'leave' || g.mode === 'leave' || !flocks.has(f.id) || !flocks.has(g.id)) continue;
      const d2 = (f.cx - g.cx) ** 2 + (f.cy - g.cy) ** 2 + (f.cz - g.cz) ** 2;
      if (d2 < 100) { const [big, small] = f.n >= g.n ? [f, g] : [g, f]; for (let i = 0; i < n; i++) if (fl[i] === small.id) fl[i] = big.id; small.n = 0; }
    }
  }
  function frame(buf) {
    const o = new Float32Array(buf), m = Math.min(n, (o.length / 8) | 0);
    for (let i = 0; i < m; i++) {
      const b = i * 8, f = flocks.get(fl[i]);
      o[b] = px[i]; o[b + 1] = py[i]; o[b + 2] = pz[i]; o[b + 3] = sp[i] + ph[i] * 0.99;
      o[b + 4] = vx[i]; o[b + 5] = vy[i]; o[b + 6] = vz[i]; o[b + 7] = (f ? f.slot : 0) + 32 * st[i];
    }
    return m;
  }
  port.onmessage = (ev) => {
    const d = ev.data;
    if (d.t === 'init') alloc(d.max);
    else if (d.t === 'spawn') spawn(d.f);
    else if (d.t === 'clear') { n = 0; flocks.clear(); slotUsed.fill(0); }
    else if (d.t === 'grid') { grid = d.h; gOX = d.ox; gOZ = d.oz; gStep = d.step; gN = d.n; }
    else if (d.t === 'step') {
      const t0 = performance.now(), dt = Math.min(0.1, d.dt);
      if (MAX) { goals(dt, d.cam, d.rain || 0); stepBirds(dt, d.cam, d.rain || 0); summarize(dt); }
      const m = MAX ? frame(d.buf) : 0, fs = [];
      for (const f of flocks.values()) if (f.n) { fs.push([f.slot, f.id, f.sp, f.n, f.cx, f.cy, f.cz, f.speed, f.perched, f.takeoffs, f.fled, f.mode]); f.takeoffs = 0; f.fled = 0; }
      port.postMessage({ t: 'frame', buf: d.buf, n: m, flocks: fs, ms: performance.now() - t0 }, [d.buf]);
    }
  };
}

// a worker running FLOCK_SIM from its own source (a Blob URL), or the same code inline when workers are missing
export function startFlockSim(onFrame, max) {
  let port = null;
  try {
    if (typeof Worker === 'function' && typeof Blob === 'function' && typeof URL?.createObjectURL === 'function') {
      const url = URL.createObjectURL(new Blob([`(${FLOCK_SIM.toString()})(self);`], { type: 'text/javascript' }));
      const w = new Worker(url); w.onmessage = (e) => onFrame(e.data); w.onerror = (e) => { console.warn('flock worker', e.message); };
      port = { post: (m, tr) => w.postMessage(m, tr || []), worker: w, kind: 'worker' };
    }
  } catch (e) { port = null; }
  if (!port) {   // inline: the sim's port is a pair of plain objects; results come back synchronously
    const inner = { onmessage: null, postMessage: (m) => onFrame(m) };
    FLOCK_SIM(inner);
    port = { post: (m) => inner.onmessage({ data: m }), kind: 'inline' };
  }
  port.post({ t: 'init', max });
  return port;
}
