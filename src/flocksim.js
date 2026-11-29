// Bird flocks: a boids simulation (Leif 2026-11-29: "make bird flocks run a boids algorithm and make birds a lot
// more, like hundreds or thousands of birds sometimes; make bird flocks a lot more variable"; later: "the bird
// formations don't look as natural as I imagine").
// The whole simulation is FLOCK_SIM below, one self-contained function (no outer references): it runs in a Blob
// worker made from its source text (no build entry needed, it survives minification), or inline on the main thread
// when there are no workers (node tests). src/birds.js owns it: spawns flocks, feeds the height grid, renders.
// Where WebGL2 has float render targets the same model runs on the GPU instead (src/gpuflock.js); this is the fallback
// and the reference its tables are tested against.
//   per bird (structure of arrays): position, velocity, species, flock, state (fly / perched), timer, wing phase,
//           rank, bank, excitation, gait (flap / glide / fold / flare) and its timer, effort, own speed factor
//   neighbours: TOPOLOGICAL, as in real starlings (Ballerini 2008): each bird follows its K nearest (7 for
//           starlings) found through a spatial hash (4-block cells, counting sort), not everyone in a radius;
//           separation stays a short radius
//   forces: separation, alignment, cohesion (stronger for birds on the flock's edge, so edges stay sharp), cruise
//           speed per bird, goals, V slots (geese), terrain / water clearance from the height grid with look-ahead,
//           predator scatter (the player, hawks), perching (landing flare) and taking off (a hop), rain to cover
//   murmurations (StarDisplay-like, Hemelrijk & Hildenbrandt): a roost they circle over; turns started by the birds
//           on one side and carried through the flock by alignment alone (so it folds, stretches into ribbons and
//           balls up again); agitation waves (an excitable medium: a bird copies a neighbour's escape roll ~30 ms
//           later, then is refractory) running through as dark bands, with speed and density waves; the whole
//           flock breathing (spacing and speed swell and ease on slow cycles); a hawk starts waves where it dives;
//           in its last half minute it funnels down into the roost and the birds vanish into the reeds
//   gaits per species: flap bursts and glides (starling flap-flap-glide, crow rowing with short glides, songbird
//           bounding with folded wings, swift flicker-and-glide, gull / raven / hawk soaring), wingbeat rate by
//           species, own speed and effort (climbing, accelerating, fleeing); banking from the turn rate
//   geese: a V of two arms (often uneven, a J), each goose a slot back and out by its row, offset to ride the
//           wingtip upwash, slots drifting and undulating; wingbeats phase-locked down the arm with a lag; the lead
//           goose drops back to the end of the shorter arm now and then and the next one takes over
//   flocks: form (spawn), split (big flocks now and then, and after a hawk dive), merge (same species close by)
// Messages in:  init {max} | spawn {f} | grid {ox, oz, step, n, h} | step {dt, cam, rain, buf} | clear
// Message out:  frame {buf, n, flocks: [slot, id, sp, n, cx, cy, cz, speed, perched, takeoffs, fled, mode, ev, r], ms}
//   ev bits: 1 the lead goose changed, 2 a murmuration wave / turn started; r: the flock's rms radius
// Frame layout, 8 floats per bird: x, y, z, species + wing phase * 0.99, vx, vy, vz, packed (see packW / FRAME_W).
export const SPECIES = ['starling', 'goose', 'crow', 'songbird', 'gull', 'swift', 'bat', 'raven', 'hawk'];
export const SP = Object.fromEntries(SPECIES.map((s, i) => [s, i]));
export const FRAME = 8, SLOTS = 32;
// float 7 of a bird: slot (5 bits) + 32 perched + 64 gait (2 bits: 0 flap, 1 glide, 2 folded, 3 flare)
//   + 256 bank (6 bits, -1.3..1.3 rad) + 16384 effort (4 bits, 0.5..1.5)
export const FRAME_W = { perched: 32, gait: 64, bank: 256, effort: 16384, bankMax: 1.3 };
export function unpackW(w) {
  return { slot: w % 32, perched: Math.floor(w / 32) % 2, gait: Math.floor(w / 64) % 4, bank: ((Math.floor(w / 256) % 64) / 63 * 2 - 1) * 1.3, effort: 0.5 + Math.floor(w / 16384) / 15 };
}

export function FLOCK_SIM(port) {
  // species: [vMin, vMax, accel, sepR, aliR, wSep, wAli, wCoh, wCentre, wGoal, K (neighbours), clear, flee, jitter]
  const T = [
    [8, 15, 26, 1.0, 7.0, 2.4, 3.2, 1.2, 0.25, 0.5, 7, 6, 14, 1.2],   // starling: 7 topological neighbours
    [9, 12, 6, 1.4, 3.0, 1.6, 0.6, 0.0, 0.0, 0.8, 4, 30, 22, 0],      // goose: V slots do the work
    [5, 8, 7, 3.0, 6.0, 1.2, 0.3, 0.35, 0.05, 0.6, 5, 8, 12, 1.5],    // crow: loose
    [3.5, 7, 14, 1.0, 3.0, 1.5, 0.6, 0.6, 0.1, 1.2, 4, 1.5, 7, 3],    // songbird: flits tree to tree
    [6, 9, 5, 2.5, 6.0, 1.0, 0.2, 0.15, 0.03, 0.7, 4, 10, 10, 0.5],   // gull: soaring circles over the coast
    [14, 22, 28, 1.8, 5.0, 1.4, 0.5, 0.3, 0.05, 0.7, 5, 14, 6, 9],    // swift: speed, sharp turns
    [4, 8, 20, 1.0, 2.5, 1.6, 0.3, 0.3, 0.1, 1.0, 4, 2, 5, 10],       // bat: jittery
    [5, 8, 4, 4.0, 8.0, 1.0, 0.2, 0.1, 0.02, 0.6, 3, 14, 14, 0.3],    // raven: slow circling
    [9, 18, 12, 3.0, 3.0, 1.0, 0.0, 0.0, 0.0, 1.0, 2, 10, 0, 0.5],    // hawk: hunts the flocks
  ];
  // gaits: [wingbeat Hz (same as the shader's fly().y), flaps min, flaps max (beats; 0 = never glides),
  //         glide min s, glide max s, glide kind (1 wings held open, 2 folded: bounding)]
  const G = [
    [6.0, 3, 9, 0.25, 0.7, 1],     // starling: flap-flap-glide
    [2.6, 0, 0, 0, 0, 1],          // goose: steady
    [3.2, 5, 12, 0.4, 1.4, 1],     // crow: rowing, short glides
    [11, 3, 6, 0.16, 0.38, 2],     // songbird: bounding, wings shut between bursts
    [2.2, 2, 5, 2.0, 6.0, 1],      // gull: soaring
    [9.0, 4, 11, 0.8, 2.6, 1],     // swift: flicker and glide
    [9.5, 0, 0, 0, 0, 1],          // bat: always flapping
    [2.4, 3, 8, 1.0, 3.2, 1],      // raven
    [3.0, 2, 5, 3.0, 8.0, 1],      // hawk: soaring
  ];
  const HAWK = 8, GOOSE = 1, SONG = 3, CROW = 2, BAT = 6, GULL = 4, RAVEN = 7, STAR = 0;
  let MAX = 0, n = 0, stepNo = 0, nbC, nbN, px, py, pz, vx, vy, vz, sp, fl, st, tm, ph, rk, bk, ex, gm, gt, ef, pv;
  const TBL = 8192, CS = 4, cnt = new Int32Array(TBL + 1), cur = new Int32Array(TBL + 1);
  let idx = new Int32Array(0), key = new Int32Array(0);
  const nbJ = new Int32Array(16), nbD = new Float32Array(16);
  const flocks = new Map(); let nextId = 1; const slotUsed = new Uint8Array(32);
  let grid = null, gOX = 0, gOZ = 0, gStep = 4, gN = 0;
  const rnd = Math.random;
  function alloc(max) {
    MAX = max; n = 0;
    px = new Float32Array(MAX); py = new Float32Array(MAX); pz = new Float32Array(MAX);
    vx = new Float32Array(MAX); vy = new Float32Array(MAX); vz = new Float32Array(MAX);
    sp = new Uint8Array(MAX); fl = new Int32Array(MAX); st = new Uint8Array(MAX); tm = new Float32Array(MAX); ph = new Float32Array(MAX); rk = new Int16Array(MAX);
    nbC = new Int32Array(MAX * 10); nbN = new Uint8Array(MAX);
    bk = new Float32Array(MAX); ex = new Float32Array(MAX); gm = new Uint8Array(MAX); gt = new Float32Array(MAX); ef = new Float32Array(MAX); pv = new Float32Array(MAX);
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
    const f = { id: nextId++, slot, sp: o.sp, mode: o.mode || 'wander', gx: o.gx ?? o.x, gy: o.gy ?? o.y, gz: o.gz ?? o.z, hx: o.x, hy: o.y, hz: o.z, life: o.life || 120, age: 0, perches: o.perches || [], swirl: o.swirl || 0, alt: o.alt || 0, n: 0, cx: o.x, cy: o.y, cz: o.z, speed: 0, perched: 0, takeoffs: 0, fled: 0, leader: -1, splitT: 20 + rnd() * 40, hawkHit: 0, ev: 0, rr: 4,
      // murmuration: breathing, turns started on one side, agitation waves
      bth: 0, bph: rnd() * 6.283, turnT: 1 + rnd() * 2, tOn: 0, tdx: 1, tdy: 0, tdz: 0, tax: 1, taz: 0, waveT: 2 + rnd() * 3, wTrig: 0, wax: 1, waz: 0, wSign: 1,
      // geese: lead changes
      rotT: 25 + rnd() * 45 };
    flocks.set(f.id, f); return f;
  }
  function flapTime(s) { const g = G[s]; return g[2] ? (g[1] + rnd() * (g[2] - g[1])) / g[0] : 1e9; }
  function spawn(o) {
    const f = newFlock(o); if (!f) return;
    const t = T[o.sp], hd = o.hd ?? rnd() * 6.283, spd = (t[0] + t[1]) * 0.5, cnum = Math.min(o.n | 0, MAX - n);
    const armP = 0.3 + rnd() * 0.4, arm = [0, 0];   // geese: uneven arms (a J now and then)
    for (let k = 0; k < cnum; k++) {
      const i = n++, s = o.spread || 4;
      sp[i] = o.sp; fl[i] = f.id; st[i] = 0; tm[i] = 0; ph[i] = rnd(); rk[i] = k;
      nbN[i] = 0; bk[i] = 0; ex[i] = 0; gm[i] = 0; gt[i] = flapTime(o.sp) * rnd(); ef[i] = 1; pv[i] = 0.9 + rnd() * 0.2;
      if (o.sp === GOOSE) {   // already in a V: rank = row * 2 + side
        let row = 0, sd = 0;
        if (k > 0) { sd = rnd() < armP ? 1 : 0; if (arm[sd] > arm[1 - sd] + 3) sd = 1 - sd; row = ++arm[sd]; }
        rk[i] = k ? row * 2 + sd : 0;
        const side = sd ? 1 : -1, c = Math.cos(hd), s2 = Math.sin(hd);
        px[i] = o.x - c * row * 1.25 - s2 * side * row * 1.45; pz[i] = o.z - s2 * row * 1.25 + c * side * row * 1.45; py[i] = o.y + (rnd() - 0.5) * 0.3;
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
    nbC.copyWithin(i * 10, j * 10, j * 10 + 10); nbN[i] = nbN[j];
    bk[i] = bk[j]; ex[i] = ex[j]; gm[i] = gm[j]; gt[i] = gt[j]; ef[i] = ef[j]; pv[i] = pv[j];
  }
  function hashOf(x, y, z) { return (((Math.floor(x / CS) * 73856093) ^ (Math.floor(y / CS) * 19349663) ^ (Math.floor(z / CS) * 83492791)) >>> 0) & (TBL - 1); }
  function rebuild() {
    cnt.fill(0);
    for (let i = 0; i < n; i++) { const k = hashOf(px[i], py[i], pz[i]); key[i] = k; cnt[k + 1]++; }
    for (let k = 0; k < TBL; k++) cnt[k + 1] += cnt[k];
    cur.set(cnt);   // write cursors
    for (let i = 0; i < n; i++) idx[cur[key[i]]++] = i;
  }
  // flock goals: wander targets, murmuration turns / waves / breathing, perch hops, leaving, cover in rain
  function goals(dt, cam, rain) {
    for (const f of flocks.values()) {
      f.age += dt;
      if (f.n === 0 && f.age > 1) { slotUsed[f.slot] = 0; flocks.delete(f.id); continue; }
      if (f.age > f.life && f.mode !== 'leave' && !(f.mode === 'murmur' && f.age < f.life + 12)) {   // done here: fly off out of range
        f.mode = 'leave'; const a = Math.atan2(f.cz - cam[2], f.cx - cam[0]) + (rnd() - 0.5);
        f.gx = f.cx + Math.cos(a) * 600; f.gz = f.cz + Math.sin(a) * 600; f.gy = Math.max(f.cy, cam[1] + 30);
      }
      if (rain > 0.5 && f.mode !== 'leave' && f.mode !== 'cover' && f.sp !== GULL && f.sp !== GOOSE) {   // rain sends them to cover
        if (f.perches.length && (f.sp === SONG || f.sp === CROW)) { f.mode = 'perch'; f.restK = 4; }
        else { f.mode = 'leave'; const a = rnd() * 6.283; f.gx = f.cx + Math.cos(a) * 500; f.gz = f.cz + Math.sin(a) * 500; f.gy = f.cy; }
      }
      const t = f.age;
      if (f.mode === 'murmur') {
        // the last half minute: the flock pours down into its roost (reeds, a wood) and is gone
        f.roost = Math.max(0, Math.min(1, (t - (f.life - 30)) / 24)); if (f.roost > 0 && f.hg == null) { const hg = H(f.hx, f.hz); f.hg = hg > -1e8 ? hg : f.hy - 30; }
        // breathing: two slow cycles, the flock swelling and drawing in
        f.bth = Math.sin(t * 0.45 + f.bph) * 0.6 + Math.sin(t * 0.17 + f.bph * 2) * 0.4;
        f.gy = f.hy + Math.sin(t * 0.23 + f.bph) * 7 + Math.sin(t * 0.71) * 2.5;
        // a turn: a heading for the birds on one side; everyone else only follows their neighbours
        f.tOn -= dt;
        if ((f.turnT -= dt) <= 0) {
          f.turnT = 1.6 + rnd() * 3.6; f.tOn = 0.5 + rnd() * 0.8; f.ev |= 2;
          const dh = Math.hypot(f.hx - f.cx, f.hz - f.cz), far = dh > f.swirl * 0.9;
          let a = far ? Math.atan2(f.hz - f.cz, f.hx - f.cx) + (rnd() - 0.5) * 0.8 : rnd() * 6.283;
          const hi = f.cy - Math.max(H(f.cx, f.cz), f.hy - 40) > 24, dive = rnd() < 0.25 ? (rnd() < 0.5 && hi ? -0.45 : 0.4) : (f.gy - f.cy) * 0.03;   // now and then a swoop down or a climb
          f.tdx = Math.cos(a); f.tdz = Math.sin(a); f.tdy = Math.max(-0.5, Math.min(0.5, dive));
          const m = Math.hypot(f.tdx, f.tdy, f.tdz); f.tdx /= m; f.tdy /= m; f.tdz /= m;
          const b = a + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd() * 1.6);   // the starting side: towards the turn, or off a flank
          f.tax = Math.cos(b); f.taz = Math.sin(b);
        }
        // an agitation wave from one edge, now and then (at once when a hawk is in)
        f.wTrig = 0;
        if ((f.waveT -= dt) <= 0 || (f.hawkHit && f.waveT < 1.2)) {
          f.waveT = 1.2 + rnd() * 4; f.wTrig = 1; f.ev |= 2;
          const a = rnd() * 6.283; f.wax = Math.cos(a); f.waz = Math.sin(a); f.wSign = rnd() < 0.5 ? 1 : -1;
        }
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
  const hawks = [], O3 = [0, -1, 1], DX = new Float32Array(3), DY = new Float32Array(3), DZ = new Float32Array(3);
  const h0Roost = (f) => f.hg ?? -1e9;
  const hyp2 = (a, b) => Math.sqrt(a * a + b * b), hyp3 = (a, b, c) => Math.sqrt(a * a + b * b + c * c);
  function stepBirds(dt, cam, rain) {
    rebuild(); stepNo++;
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
        tm[i] -= dt; bk[i] = 0; gm[i] = 0;
        if (s === SONG && rnd() < dt * 0.4) { px[i] += (rnd() - 0.5) * 0.5; pz[i] += (rnd() - 0.5) * 0.5; vx[i] = (rnd() - 0.5) * 0.002; vz[i] = (rnd() - 0.5) * 0.002; }
        if (scared > 0.05 || (tm[i] <= 0 && rain < 0.5) || f.mode === 'leave') {
          st[i] = 0; f.takeoffs++;
          const a = scared > 0.05 ? Math.atan2(dcz, dcx) + (rnd() - 0.5) : rnd() * 6.283, v = t[1];
          // the take-off hop: a jump up, then hard flapping for half a second
          vx[i] = Math.cos(a) * v * 0.55; vz[i] = Math.sin(a) * v * 0.55; vy[i] = v * 0.7 + 1.5; py[i] += 0.12;
          gm[i] = 0; gt[i] = 0.45 + rnd() * 0.3; ef[i] = 1.5;
          if (f.mode === 'perch' && rain < 0.5) f.mode = 'flit';
        }
        continue;
      }
      const g = G[s], vxi = vx[i], vyi = vy[i], vzi = vz[i];
      // neighbours: the K nearest of its own kind (topological), from the hash (27 cells, own cell first, capped)
      let sx = 0, sy = 0, sz = 0, nk = 0, seen = 0;
      const sepR = t[3] * (s === STAR && f.mode === 'murmur' ? 1 + 0.35 * f.bth : 1), sepR2 = sepR * sepR, aliR2 = t[4] * t[4], K = t[10];
      const bx = Math.floor(x / CS), by = Math.floor(y / CS), bz = Math.floor(z / CS);
      // how far each neighbouring cell's nearest face is (per axis); a cell beyond the K-th nearest so far is skipped
      const lx = x - bx * CS, ly = y - by * CS, lz = z - bz * CS;
      DX[1] = lx * lx; DX[2] = (CS - lx) * (CS - lx); DY[1] = ly * ly; DY[2] = (CS - ly) * (CS - ly); DZ[1] = lz * lz; DZ[2] = (CS - lz) * (CS - lz);
      // big flocks reuse each bird's neighbour list for two steps out of three (a third refreshed a step; lists
      // change slowly at 30-60 steps a second); separation is then taken from the cached nearest
      const NB = i * 10, fresh = f.n < 200 || nbN[i] === 0 || (i + stepNo) % 3 === 0;
      if (!fresh) for (let p = 0, m = nbN[i]; p < m; p++) {
        const j = nbC[NB + p]; if (j === i || j >= n || sp[j] !== s || st[j] !== 0) continue;
        const dx = px[j] - x, dy = py[j] - y, dz = pz[j] - z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < sepR2 && d2 > 1e-6) { sx -= dx / d2; sy -= dy / d2; sz -= dz / d2; }
        if (d2 > aliR2 * 2.25) continue;
        nbD[nk] = d2; nbJ[nk++] = j;
      }
      else scan: for (let a1 = 0; a1 < 3; a1++) for (let a2 = 0; a2 < 3; a2++) for (let a3 = 0; a3 < 3; a3++) {
        const fd = DX[a1] + DY[a2] + DZ[a3];
        if (fd > aliR2 || (nk === K && fd > nbD[K - 1] && fd > sepR2)) continue;
        const k = ((((bx + O3[a1]) * 73856093) ^ ((by + O3[a2]) * 19349663) ^ ((bz + O3[a3]) * 83492791)) >>> 0) & (TBL - 1);
        for (let q = cnt[k], e = cnt[k + 1]; q < e; q++) {
          const j = idx[q]; if (j === i || j >= n) continue;
          const dx = px[j] - x, dy = py[j] - y, dz = pz[j] - z, d2 = dx * dx + dy * dy + dz * dz;
          if (++seen > 40) break scan;   // dense cores: enough looked at
          if (d2 > aliR2) continue;
          if (d2 < sepR2 && d2 > 1e-6) { sx -= dx / d2; sy -= dy / d2; sz -= dz / d2; }
          if (sp[j] !== s || st[j] !== 0) continue;
          if (nk < K) { let p = nk++; while (p > 0 && nbD[p - 1] > d2) { nbD[p] = nbD[p - 1]; nbJ[p] = nbJ[p - 1]; p--; } nbD[p] = d2; nbJ[p] = j; }
          else if (d2 < nbD[K - 1]) { let p = K - 1; while (p > 0 && nbD[p - 1] > d2) { nbD[p] = nbD[p - 1]; nbJ[p] = nbJ[p - 1]; p--; } nbD[p] = d2; nbJ[p] = j; }
        }
      }
      if (fresh) { for (let p = 0; p < nk; p++) nbC[NB + p] = nbJ[p]; nbN[i] = nk; }
      let ux = sx * t[5], uy = sy * t[5], uz = sz * t[5];
      const murmur = s === STAR && f.mode === 'murmur';
      let border = 0, wave = 0;
      if (nk > 0) {
        let ax = 0, ay = 0, az = 0, qx = 0, qy = 0, qz = 0, dm = 0, hot = 0;
        for (let p = 0; p < nk; p++) {
          const j = nbJ[p]; ax += vx[j]; ay += vy[j]; az += vz[j]; qx += px[j] - x; qy += py[j] - y; qz += pz[j] - z; dm += Math.sqrt(nbD[p]);
          const e = ex[j]; if (e > 0.4 && e < 0.93) hot = 1;   // a neighbour rolled 30-270 ms ago
        }
        ax /= nk; ay /= nk; az /= nk; qx /= nk; qy /= nk; qz /= nk; dm /= nk;
        // edge birds have all their neighbours to one side: pull them in harder, so the edge stays sharp
        border = Math.min(1, hyp3(qx, qy, qz) / (dm + 1e-3));
        const wc = t[7] * (1 + 2.5 * border * border);
        ux += (ax - vxi) * t[6] * 0.5 + qx * wc; uy += (ay - vyi) * t[6] * 0.5 + qy * wc; uz += (az - vzi) * t[6] * 0.5 + qz * wc;
        if (murmur && hot && ex[i] === 0) ex[i] = 1;
      }
      // murmuration excitation: set off at one edge, copied from neighbours, refractory after
      if (murmur) {
        if (f.wTrig && ex[i] === 0 && ((x - f.cx) * f.wax + (z - f.cz) * f.waz) > f.rr * 0.9) ex[i] = 1;
        if (scared > 0.2 && ex[i] === 0) ex[i] = 1;
        if (ex[i] > 0) { ex[i] -= dt * 2.2; if (ex[i] <= 0) ex[i] = -0.6; } else if (ex[i] < 0) { ex[i] += dt * 1.5; if (ex[i] > 0) ex[i] = 0; }
        wave = ex[i] > 0 ? ex[i] : 0;
      }
      // goal and flock centre
      const vMax = t[1], hs0 = hyp2(vxi, vzi) + 1e-4;
      let gx = f.gx, gy = f.gy, gz = f.gz, flare = 0;
      if (s === GOOSE && f.leader >= 0 && f.leader !== i) {   // V slot behind the leader, out to its side, riding the upwash
        const L = f.leader, lv = hyp2(vx[L], vz[L]) + 1e-4, fxl = vx[L] / lv, fzl = vz[L] / lv, row = rk[i] >> 1, side = rk[i] & 1 ? 1 : -1;
        const tt = f.age, back = row * 1.25 + 0.22 * Math.sin(tt * 0.13 + pv[i] * 31), lat = row * 1.45 + 0.16 * Math.sin(tt * 0.17 + pv[i] * 23);
        gx = px[L] - fxl * back - fzl * side * lat; gz = pz[L] - fzl * back + fxl * side * lat;
        gy = py[L] - row * 0.04 + 0.22 * Math.sin(tt * 0.8 - row * 0.55);   // a slow ripple down the arm
        const ex2 = gx - x, ey = gy - y, ez = gz - z;
        ux += ex2 * 1.5 + (vx[L] - vxi) * 1.2; uy += ey * 1.5 + (vy[L] - vyi) * 1.2; uz += ez * 1.5 + (vz[L] - vzi) * 1.2;
        // wingbeats locked to the leader's, lagging down the arm (a wave of wings), loosely
        let dp = (ph[L] - row * 0.17) - ph[i]; dp -= Math.round(dp); ph[i] += dp * Math.min(1, dt * 1.2);
      } else if (f.mode === 'perch' || f.mode === 'flit') {   // to a perch: each bird its own branch
        const P = f.perches[(rk[i] + (f.hop | 0)) % Math.max(1, f.perches.length)];
        if (P) {
          const ex2 = P[0] - x, ey = P[1] - y, ez = P[2] - z, d = hyp3(ex2, ey, ez) + 1e-3;
          const want = Math.min(t[1], d * 1.2 + 0.8);
          ux += (ex2 / d * want - vxi) * 2.5; uy += (ey / d * want - vyi) * 2.5; uz += (ez / d * want - vzi) * 2.5;
          if (f.mode === 'perch' && d < 2.6) { flare = 1; uy += 1.5; }   // landing: body up, wings spread, braking
          if (d < 0.6 && f.mode === 'perch') { st[i] = 1; px[i] = P[0] + (rnd() - 0.5) * 0.6; py[i] = P[1]; pz[i] = P[2] + (rnd() - 0.5) * 0.6; tm[i] = (f.restK || 1) * (3 + rnd() * 12); vx[i] *= 0.001; vy[i] = 0; vz[i] *= 0.001; bk[i] = 0; gm[i] = 0; continue; }
        }
      } else if (murmur) {
        // cruise speed of its own, faster in a wave, swelling with the breath
        const spd0 = hyp3(vxi, vyi, vzi) + 1e-4, v0 = 11.5 * pv[i] * (1 + 0.3 * wave) * (1 + 0.07 * f.bth);
        const kv = (v0 - spd0) * 2.2; ux += vxi / spd0 * kv; uy += vyi / spd0 * kv; uz += vzi / spd0 * kv;
        // the roost: circle over it; outside its radius steer back (sideways turns, not a pull to a point)
        const rx = f.hx - x, rz = f.hz - z, dh = hyp2(rx, rz) + 1e-3, R0 = f.swirl * (1 - 0.8 * (f.roost || 0));
        if (dh > R0) { const k = Math.min(9, (dh - R0) * 0.35); ux += rx / dh * k; uz += rz / dh * k; }
        const rf = f.roost || 0, gyT = rf > 0 ? f.gy * (1 - rf) + (f.hg + 1) * rf : f.gy;
        if (rf > 0.3 && (dh < R0 + 10 || rf >= 1) && y < h0Roost(f) + 2.5) { kill(i); continue; }   // into the reeds
        uy += (gyT - y) * (0.12 + rf * 0.5) - vyi * 0.1;
        // the turn's starting side takes the new heading; the rest follow neighbours
        if (f.tOn > 0 && ((x - f.cx) * f.tax + (z - f.cz) * f.taz) > f.rr * 0.45) {
          ux += (f.tdx * v0 - vxi) * 1.5; uy += (f.tdy * v0 - vyi) * 1.1; uz += (f.tdz * v0 - vzi) * 1.5;
        }
        // in a wave: a quick roll and swerve to one side, and a dip (the dark band, bunching up)
        if (wave > 0) { const k = wave * 6 * f.wSign; ux += -vzi / hs0 * k; uz += vxi / hs0 * k; uy -= wave * 3; }
        // stragglers far off come back
        const ox = f.cx - x, oy = f.cy - y, oz = f.cz - z, od = hyp3(ox, oy, oz) + 1e-3, R = 6 + Math.cbrt(f.n) * 2.2;
        ux += ox * 0.05; uy += oy * 0.05; uz += oz * 0.05;
        if (od > R) { const k = Math.min(16, (od - R) * 0.5); ux += ox / od * k; uy += oy / od * k; uz += oz / od * k; }
      } else {
        const ex2 = gx - x, ey = gy - y, ez = gz - z, d = hyp3(ex2, ey, ez) + 1e-3, w = t[9], vg = vMax * (0.85 + 0.15 * pv[i]);
        ux += (ex2 / d * vg - vxi) * w; uy += (ey / d * vg - vyi) * w * 0.6; uz += (ez / d * vg - vzi) * w;
        if (s !== HAWK) { ux += (f.cx - x) * t[8] * 0.1; uy += (f.cy - y) * t[8] * 0.1; uz += (f.cz - z) * t[8] * 0.1; }
      }
      if (s === HAWK) {   // hunt: dive at the nearest flock's centre now and then
        let best = null, bd = 1e12;
        for (const q of flocks.values()) if (q.sp !== HAWK && q.n > 8) { const d2 = (q.cx - x) ** 2 + (q.cz - z) ** 2; if (d2 < bd) { bd = d2; best = q; } }
        if (best && bd < 120 * 120 && Math.sin(f.age * 0.15 + pv[i] * 30) > 0.2) { const ex2 = best.cx - x, ey = best.cy - y, ez = best.cz - z, d = hyp3(ex2, ey, ez) + 1e-3; ux += (ex2 / d * t[1] - vxi) * 2; uy += (ey / d * t[1] - vyi) * 2; uz += (ez / d * t[1] - vzi) * 2; scared = Math.max(scared, 0.01); }
      }
      if (t[13] > 0) { ux += (rnd() - 0.5) * t[13]; uy += (rnd() - 0.5) * t[13] * 0.5; uz += (rnd() - 0.5) * t[13]; }
      if (scared > 0) { const k = t[2] * 2.5; ux += fx * k; uy += fy * k; uz += fz * k; f.fled++; }
      // terrain: stay clear of the ground (and ahead of it); a hard floor; a ceiling
      const clear = f.mode === 'perch' || f.mode === 'flit' ? 0.5 : t[11] * (1 - (f.roost || 0));
      const h0 = H(x, z), h1 = H(x + vxi * 1.5, z + vzi * 1.5), h = Math.max(h0, h1), floor = h + clear;
      const above = h > -1e8 && y > h0 - 3 && !(s === BAT && f.mode === 'bat');   // birds in a cave (bats at home) are under the grid's surface
      const low = above && y < floor;
      if (low) uy += (floor - y) * 3 + Math.max(0, -vyi) * 2;
      if (y > 300) uy -= (y - 300);
      // integrate with an acceleration cap, then clamp speed
      const am = hyp3(ux, uy, uz), acap = t[2] * (scared > 0 || wave > 0 ? 2 : 1);
      if (am > acap) { const k = acap / am; ux *= k; uy *= k; uz *= k; }
      let nvx = vxi + ux * dt, nvy = vyi + uy * dt, nvz = vzi + uz * dt;
      // gait: flap bursts and glides; effort sets the wingbeat rate
      const climb = nvy / vMax, eft = Math.max(0.6, Math.min(1.5, 0.95 + climb * 0.7 + Math.min(am, acap) / acap * 0.25 + scared * 0.6 + wave * 0.4 + flare * 0.3));
      ef[i] += (eft - ef[i]) * Math.min(1, dt * 4);
      if (flare) gm[i] = 3;
      else if (gm[i] === 3) { gm[i] = 0; gt[i] = flapTime(s); }
      if (gm[i] === 0) {
        ph[i] += dt * g[0] * pv[i] * ef[i]; ph[i] -= Math.floor(ph[i]);
        if ((gt[i] -= dt) <= 0) {
          if (g[2] && climb < 0.3 && scared === 0 && wave === 0 && !low && s !== BAT) { gm[i] = g[5]; gt[i] = (g[3] + rnd() * (g[4] - g[3])) * (climb < -0.15 ? 1.6 : 1); }
          else gt[i] = flapTime(s) * 0.5;
        }
        if (s === SONG) nvy += 5.5 * dt;   // the lift of a burst, paid back by the fall with wings shut
      } else if (gm[i] !== 3) {
        if (gm[i] === 2) nvy -= 7 * dt;   // bounding: a short ballistic fall
        else { nvy -= 0.6 * dt; const dr = 1 - 0.06 * dt; nvx *= dr; nvz *= dr; }   // a glide sinks and slows a little
        if ((gt[i] -= dt) <= 0 || scared > 0 || wave > 0 || low || climb > 0.45) { gm[i] = 0; gt[i] = flapTime(s); ph[i] = 0.75 + rnd() * 0.1; }
      } else { ph[i] += dt * g[0] * 1.4; ph[i] -= Math.floor(ph[i]); }
      let spd = hyp3(nvx, nvy, nvz) + 1e-6;
      const lo = f.mode === 'perch' || f.mode === 'flit' ? 1 : t[0], hi = t[1] * (scared > 0 ? 1.4 : wave > 0 ? 1.25 : 1);
      if (spd > hi) { const k = hi / spd; nvx *= k; nvy *= k; nvz *= k; spd = hi; } else if (spd < lo) { const k = lo / spd; nvx *= k; nvy *= k; nvz *= k; spd = lo; }
      if (Math.abs(nvy) > spd * 0.7) nvy *= 0.9;   // no birds flying straight up or down for long
      // bank into the turn: roll from the turn rate (centripetal acceleration against gravity), a wave rolls harder
      const hs1 = hyp2(nvx, nvz) + 1e-4, yaw = (vxi * nvz - vzi * nvx) / (hs0 * hs1 * dt + 1e-6);
      let bt = Math.atan(yaw * hs1 / 9.8 * 1.3) + wave * 0.9 * f.wSign;
      bt = Math.max(-1.25, Math.min(1.25, bt));
      bk[i] += (bt - bk[i]) * Math.min(1, dt * 7);
      vx[i] = nvx; vy[i] = nvy; vz[i] = nvz;
      px[i] = x + nvx * dt; py[i] = above ? Math.max(y + nvy * dt, h0 + 0.3) : y + nvy * dt; pz[i] = z + nvz * dt;
    }
  }
  // per flock: centre, size, speed, counts; perch flocks move on; lead geese change; splits and merges
  let orgT = 0;
  function summarize(dt) {
    for (const f of flocks.values()) { f.n = 0; f.sx = 0; f.sy = 0; f.sz = 0; f.sq = 0; f.ss = 0; f.perched = 0; }
    for (let i = 0; i < n; i++) {
      const f = flocks.get(fl[i]); if (!f) continue;
      f.n++; f.sx += px[i]; f.sy += py[i]; f.sz += pz[i]; f.sq += px[i] * px[i] + py[i] * py[i] + pz[i] * pz[i]; f.ss += Math.hypot(vx[i], vy[i], vz[i]); if (st[i] === 1) f.perched++;
    }
    for (const f of flocks.values()) if (f.n) {
      f.cx = f.sx / f.n; f.cy = f.sy / f.n; f.cz = f.sz / f.n; f.speed = f.ss / f.n;
      f.rr = Math.sqrt(Math.max(1, f.sq / f.n - f.cx * f.cx - f.cy * f.cy - f.cz * f.cz));
      if (f.mode === 'flit' && (rnd() < dt * 0.15)) { f.mode = 'perch'; f.hop = (f.hop | 0) + 1 + ((rnd() * 5) | 0); }   // off to other branches
      if (f.mode === 'perch' && f.perched === f.n && rnd() < dt * 0.02) f.mode = 'flit';
    }
    if ((orgT -= dt) > 0) return; orgT = 1;
    const list = [...flocks.values()];
    for (const f of list) {   // the lead goose drops back to the end of the shorter arm; the front of the longer one leads
      if (f.sp !== GOOSE || f.n < 5 || (f.rotT -= 1) > 0) continue;
      f.rotT = 25 + rnd() * 50;
      const len = [0, 0]; let lead = -1;
      for (let i = 0; i < n; i++) if (fl[i] === f.id) { if (rk[i] === 0) lead = i; else len[rk[i] & 1] = Math.max(len[rk[i] & 1], rk[i] >> 1); }
      if (lead < 0) continue;
      const A = len[1] >= len[0] ? 1 : 0, B = 1 - A;
      for (let i = 0; i < n; i++) if (fl[i] === f.id && rk[i] > 0 && (rk[i] & 1) === A) rk[i] = rk[i] - 2 === A ? 0 : rk[i] - 2;
      rk[lead] = (len[B] + 1) * 2 + B;
      f.ev |= 1;
    }
    for (const f of list) {   // split: a big flock, now and then, or after a hawk dive tore it
      if (!f.n || f.mode === 'leave' || f.sp === GOOSE || f.sp === HAWK || f.roost > 0) continue;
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
      const bq = Math.round((Math.max(-1.3, Math.min(1.3, bk[i])) / 1.3 * 0.5 + 0.5) * 63), eq = Math.max(0, Math.min(15, Math.round((ef[i] - 0.5) * 15)));
      o[b] = px[i]; o[b + 1] = py[i]; o[b + 2] = pz[i]; o[b + 3] = sp[i] + ph[i] * 0.99;
      o[b + 4] = vx[i]; o[b + 5] = vy[i]; o[b + 6] = vz[i];
      o[b + 7] = (f ? f.slot : 0) + 32 * st[i] + 64 * (st[i] ? 0 : gm[i]) + 256 * (st[i] ? 32 : bq) + 16384 * eq;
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
      for (const f of flocks.values()) if (f.n) { fs.push([f.slot, f.id, f.sp, f.n, f.cx, f.cy, f.cz, f.speed, f.perched, f.takeoffs, f.fled, f.mode, f.ev, f.rr]); f.takeoffs = 0; f.fled = 0; f.ev = 0; }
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
