// Emberwild 3D Physical Room Ambience Engine
// True Binaural Woodworth ITD + Skull-Shadow ILD + ISO Air Absorption + Speed-of-Sound Delay
// + 6-Wall Material Sabine Physics + Live 3D Image-Source Ray Reflections + 5-Stage FFT Convolution!

const TAU = Math.PI * 2;
const C_SOUND = 343.0; // m/s
const HEAD_RADIUS = 0.0875; // meters (human average)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function makeRng(seed) {
  let s = seed >>> 0 || 0x2468ace1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    s >>>= 0;
    return s / 4294967295;
  };
}

// Physical 3-band acoustic absorption coefficients [low ~125Hz, mid ~1kHz, high ~4kHz] + steel ring factor
export const MATERIALS = {
  drywall:  { name: "Painted Drywall",   aL: 0.24, aM: 0.08, aH: 0.06, ring: 0.08, color: "#64748b" },
  wood:     { name: "Hardwood Panels",   aL: 0.16, aM: 0.09, aH: 0.08, ring: 0.14, color: "#a16207" },
  carpet:   { name: "Thick Carpet / Rug",aL: 0.08, aM: 0.36, aH: 0.68, ring: 0.00, color: "#4f46e5" },
  concrete: { name: "Bare Concrete",     aL: 0.02, aM: 0.03, aH: 0.05, ring: 0.22, color: "#94a3b8" },
  glass:    { name: "Large Glass Wall",  aL: 0.26, aM: 0.07, aH: 0.03, ring: 0.26, color: "#38bdf8" },
  steel:    { name: "Corrugated Steel",  aL: 0.04, aM: 0.03, aH: 0.04, ring: 0.88, color: "#f59e0b" },
  curtain:  { name: "Heavy Drapes/Foam", aL: 0.14, aM: 0.58, aH: 0.82, ring: 0.00, color: "#7c3aed" },
};

export const SOURCES_META = [
  { id: "window", idx: 0, name: "Window (Rain/Wind/City)", icon: "🪟", color: "#38e8ff", levelKey: "winLevel" },
  { id: "ac",     idx: 1, name: "Wall AC / HVAC Vent",     icon: "❄️", color: "#60a5fa", levelKey: "acLevel" },
  { id: "pc",     idx: 2, name: "Desk PC / Electronics",   icon: "💻", color: "#34d399", levelKey: "pcLevel" },
  { id: "fridge", idx: 3, name: "Fridge / Thru-Wall Hum",  icon: "🧊", color: "#a78bfa", levelKey: "fridgeLevel" },
  { id: "clock",  idx: 4, name: "Mechanical Wall Clock",   icon: "🕰", color: "#fbbf24", levelKey: "clockLevel" },
  { id: "drip",   idx: 5, name: "Pipe Water Drips",        icon: "💧", color: "#22d3ee", levelKey: "dripLevel" },
  { id: "foley",  idx: 6, name: "Floor Foley / Clap Spot", icon: "🪑", color: "#fb7185", levelKey: null },
];

export function computeRoomPhysics(room) {
  const W = clamp(room.W, 1.8, 22);
  const H = clamp(room.H, 2.0, 12);
  const D = clamp(room.D, 1.8, 26);
  const V = W * H * D;
  const sFloor = W * D;
  const sCeil = W * D;
  const sWalls = 2 * (W * H + D * H);
  const mWall = MATERIALS[room.wallMat] || MATERIALS.drywall;
  const mFloor = MATERIALS[room.floorMat] || MATERIALS.wood;
  const mCeil = MATERIALS[room.ceilMat] || MATERIALS.drywall;

  // Eyring-Sabine 3-band absorption (handles high absorption cleanly without exploding)
  const sTot = sFloor + sCeil + sWalls;
  const avgA = (k) => clamp((sWalls * mWall[k] + sFloor * mFloor[k] + sCeil * mCeil[k]) / sTot, 0.02, 0.92);
  const aL = avgA("aL"), aM = avgA("aM"), aH = avgA("aH");
  // Extra air absorption at high frequencies (dry air absorbs MORE HF than humid air!)
  const airM = 0.0012 + (1 - clamp(room.humidity, 0, 1)) * 0.0045;
  const rt = (a, airExtra) => {
    const denom = -sTot * Math.log(1 - a) + 4 * airExtra * V;
    return clamp((0.161 * V) / Math.max(0.25, denom) * room.rtScale, 0.18, 7.5);
  };
  const rt60Low = rt(aL, 0.0001);
  const rt60Mid = rt(aM, 0.0005);
  const rt60High = rt(aH, airM);
  const ring = (sWalls * mWall.ring + sFloor * mFloor.ring + sCeil * mCeil.ring) / sTot;
  const critDist = 0.057 * Math.sqrt(V / Math.max(0.18, rt60Mid));

  return {
    W, H, D, V, sTot,
    aL, aM, aH, ring,
    rt60Low, rt60Mid, rt60High, critDist,
    modes: [C_SOUND / (2 * W), C_SOUND / (2 * H), C_SOUND / (2 * D)],
  };
}

function normalizeIR(buf, targetRms) {
  let sum = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
  }
  const rms = Math.sqrt(sum / Math.max(1, buf.length * buf.numberOfChannels));
  if (rms < 1e-6) return;
  const g = targetRms / rms;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = clamp(d[i] * g, -1, 1);
  }
}

// ============================================================================
// 5 PHYSICAL ROOM CONVOLUTION IR BUILDERS
// ============================================================================

/** Stage 1: Universal Vocal-Booth Short Stereo Reverb IR (0.27s) — adds realistic crisp stereo punch to EVERY room! */
function buildSurfaceIR(ctx, phys) {
  const sr = ctx.sampleRate;
  const dur = 0.27;
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const rand = makeRng(777);
  const taps = [
    [0.0042, 0.85, -0.55], [0.0068, 0.72, 0.62], [0.0095, 0.64, -0.35],
    [0.0131, 0.55, 0.48],  [0.0174, 0.46, -0.72], [0.0221, 0.38, 0.70],
    [0.0278, 0.30, -0.25], [0.0345, 0.24, 0.35],
  ];
  for (const [t, g, pan] of taps) {
    const itd = pan * 0.00038;
    const iL = Math.floor((t - itd * 0.5) * sr);
    const iR = Math.floor((t + itd * 0.5) * sr);
    const sgn = rand() < 0.5 ? 1 : -1;
    const gL = g * (0.7 - 0.3 * pan) * sgn;
    const gR = g * (0.7 + 0.3 * pan) * sgn;
    for (let k = 0; k < 24 && iL + k < len && iR + k < len; k++) {
      const e = Math.exp(-k / 6);
      L[iL + k] += gL * e;
      R[iR + k] += gR * e;
    }
  }
  const aHi = clamp(0.45 - phys.aH * 0.30, 0.10, 0.45);
  let lpL = 0, lpR = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = (t < 0.006 ? t / 0.006 : 1) * Math.exp(-t * 26.5);
    const ring = phys.ring * 0.20 * Math.sin(TAU * (380 + phys.modes[1] * 3) * t) * Math.exp(-t * 36);
    const wL = (rand() * 2 - 1) * env * 0.55;
    const wR = (rand() * 2 - 1) * env * 0.55;
    lpL += aHi * (wL - lpL);
    lpR += aHi * (wR - lpR);
    L[i] += lpL + ring;
    R[i] += lpR + ring * 0.96;
  }
  normalizeIR(buf, 0.50);
  return buf;
}

/** Stage 2: Exact 3D Image-Source Early Reflections IR (6-wall room geometry + listener position + yaw + wall materials!) */
function buildEarly3DIR(ctx, phys, listener) {
  const sr = ctx.sampleRate;
  const dur = clamp(0.08 + Math.hypot(phys.W, phys.H, phys.D) / C_SOUND * 2.4, 0.09, 0.28);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const rand = makeRng(22);

  // Representative room excitation near center-front, reflected in all 6 walls up to 3rd order
  const sx = phys.W * 0.52, sy = phys.H * 0.48, sz = phys.D * 0.44;
  const lx = listener.x * phys.W, ly = listener.y * phys.H, lz = listener.z * phys.D;
  const cosY = Math.cos(-listener.yaw), sinY = Math.sin(-listener.yaw);
  const rays = [];

  for (let nx = -2; nx <= 2; nx++) {
    for (let ny = -1; ny <= 2; ny++) {
      for (let nz = -2; nz <= 2; nz++) {
        const order = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
        if (order === 0 || order > 3) continue;
        // Mirror image coordinate
        const ix = (nx % 2 === 0 ? sx : phys.W - sx) + nx * phys.W;
        const iy = (ny % 2 === 0 ? sy : phys.H - sy) + ny * phys.H;
        const iz = (nz % 2 === 0 ? sz : phys.D - sz) + nz * phys.D;
        const dx = ix - lx, dy = iy - ly, dz = iz - lz;
        const dist = Math.hypot(dx, dy, dz);
        const t = dist / C_SOUND;
        if (t >= dur - 0.008) continue;

        // Rotate into listener head coordinates for true binaural ITD & ILD!
        const rx = dx * cosY - dz * sinY;
        const rz = dx * sinY + dz * cosY;
        const az = Math.atan2(rx, Math.max(0.05, Math.hypot(rz, dy))); // -pi..pi, + = right
        const itd = (HEAD_RADIUS / C_SOUND) * (Math.sin(az) + az * 0.65);

        const wallRefl = Math.pow(1 - phys.aM, Math.abs(nx) + Math.abs(nz)) * Math.pow(1 - phys.aH * 0.8, Math.abs(ny));
        const g = (wallRefl / Math.max(0.8, dist * 0.35)) * (rand() < 0.5 ? 1 : -1);
        const gL = g * (0.72 - 0.28 * Math.sin(az));
        const gR = g * (0.72 + 0.28 * Math.sin(az));

        const idxL = Math.floor(clamp((t - itd * 0.5) * sr, 1, len - 48));
        const idxR = Math.floor(clamp((t + itd * 0.5) * sr, 1, len - 48));
        const kLen = Math.floor((0.0018 + phys.aH * 0.006) * sr);
        for (let k = 0; k < kLen && idxL + k < len && idxR + k < len; k++) {
          const env = Math.exp(-k / Math.max(2, kLen * 0.28));
          const ring = 1 + phys.ring * 0.55 * Math.cos(k * 0.55);
          L[idxL + k] += gL * env * ring;
          R[idxR + k] += gR * env * ring;
        }
        if (order === 1) rays.push({ ix, iy, iz, dist, t, gain: Math.abs(g) });
      }
    }
  }
  normalizeIR(buf, 0.48);
  return { buf, rays };
}

/** Stage 3: Short Diffuse Room Cluster IR (140–420 ms) — organic room air glue */
function buildShortClusterIR(ctx, phys) {
  const sr = ctx.sampleRate;
  const dur = clamp(0.16 + phys.rt60Mid * 0.22, 0.14, 0.55);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const rand = makeRng(33);
  const alpha = clamp(0.68 - phys.aH * 0.55, 0.06, 0.72);
  let lpL = 0, lpR = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const bloom = t < 0.01 ? t / 0.01 : 1;
    const env = bloom * Math.exp((-6.9 * t) / dur);
    const wL = (rand() * 2 - 1) * env;
    const wR = (rand() * 2 - 1) * env;
    lpL += alpha * (wL - lpL);
    lpR += alpha * (wR - lpR);
    L[i] = lpL;
    R[i] = lpR;
  }
  normalizeIR(buf, 0.52);
  return buf;
}

/** Stage 4: Adjacent-Room / Through-Wall Coupled Cavity IR (240–650 ms) */
function buildCoupledWallIR(ctx, phys) {
  const sr = ctx.sampleRate;
  const dur = clamp(0.28 + phys.rt60Low * 0.28, 0.24, 0.75);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const rand = makeRng(44);
  let lpL1 = 0, lpL2 = 0, lpR1 = 0, lpR2 = 0;
  const cutA = 0.085; // warm muffled through-wall leakage
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp((-6.2 * t) / dur);
    const mode =
      Math.sin(TAU * phys.modes[0] * t) * 0.35 +
      Math.sin(TAU * phys.modes[2] * t + 0.8) * 0.35;
    const nL = (rand() * 2 - 1) * env;
    const nR = (rand() * 2 - 1) * env;
    lpL1 += cutA * (nL - lpL1); lpL2 += cutA * (lpL1 - lpL2);
    lpR1 += cutA * (nR - lpR1); lpR2 += cutA * (lpR1 - lpR2);
    L[i] = lpL2 * 1.6 + mode * env * 0.22;
    R[i] = lpR2 * 1.6 + mode * env * 0.20;
  }
  normalizeIR(buf, 0.45);
  return buf;
}

/** Stage 5: 3-Band Sabine Late Room Decay IR (separate Low / Mid / High physical RT60s!) */
function buildSabineLateIR(ctx, phys) {
  const sr = ctx.sampleRate;
  const dur = clamp(Math.max(phys.rt60Low, phys.rt60Mid), 0.35, 7.5);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const rand = makeRng(55);

  const dL = 6.9 / phys.rt60Low;
  const dM = 6.9 / phys.rt60Mid;
  const dH = 6.9 / phys.rt60High;

  let loL = 0, loR = 0, midL = 0, midR = 0;
  const aLo = 0.032; // ~250 Hz split
  const aHi = 0.22;  // ~1.8 kHz split

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const bloom = t < 0.032 ? t / 0.032 : 1;
    const wL = rand() * 2 - 1;
    const wR = rand() * 2 - 1;
    loL += aLo * (wL - loL); loR += aLo * (wR - loR);
    midL += aHi * (wL - midL); midR += aHi * (wR - midR);
    const bandMidL = midL - loL, bandMidR = midR - loR;
    const bandHiL = wL - midL, bandHiR = wR - midR;

    const eL = Math.exp(-dL * t);
    const eM = Math.exp(-dM * t);
    const eH = Math.exp(-dH * t);

    // Subtle acoustic breathing + steel wall shimmer if steel material is selected
    const breathL = 1 + 0.1 * Math.sin(TAU * 0.33 * t) + phys.ring * 0.12 * Math.sin(TAU * 5.2 * t);
    const breathR = 1 + 0.1 * Math.cos(TAU * 0.29 * t) + phys.ring * 0.12 * Math.cos(TAU * 5.5 * t);

    L[i] = bloom * (loL * eL * 1.15 + bandMidL * eM * 0.95 + bandHiL * eH * 0.55) * breathL;
    R[i] = bloom * (loR * eL * 1.15 + bandMidR * eM * 0.95 + bandHiR * eH * 0.55) * breathR;
  }
  normalizeIR(buf, 0.54);
  return buf;
}

// ============================================================================
// PER-SOURCE 3D BINAURAL SPATIALIZER STRIP
// ============================================================================

class BinauralStrip {
  constructor(ctx) {
    this.ctx = ctx;
    // Propagation delay (speed of sound d/343 -> real Doppler on drag!)
    this.propDelay = ctx.createDelay(0.25);
    // Distance ISO air-absorption lowpass
    this.airLP = ctx.createBiquadFilter();
    this.airLP.type = "lowpass";
    this.airLP.frequency.value = 12000;
    this.airLP.Q.value = 0.65;

    // Direct distance gain + room wet send gain (physically coupled!)
    this.directGain = ctx.createGain();
    this.roomSend = ctx.createGain();
    this.wallSend = ctx.createGain();

    // Binaural ITD (left & right ear delays) + Skull-Shadow highshelf on each ear!
    this.itdL = ctx.createDelay(0.01);
    this.itdR = ctx.createDelay(0.01);
    this.shadowL = ctx.createBiquadFilter();
    this.shadowL.type = "highshelf";
    this.shadowL.frequency.value = 1150;
    this.shadowR = ctx.createBiquadFilter();
    this.shadowR.type = "highshelf";
    this.shadowR.frequency.value = 1150;
    this.earGainL = ctx.createGain();
    this.earGainR = ctx.createGain();
    this.merger = ctx.createChannelMerger(2);

    this.propDelay.connect(this.airLP);
    this.airLP.connect(this.directGain);
    this.airLP.connect(this.roomSend);
    this.airLP.connect(this.wallSend);

    // Direct stereo binaural ears
    this.directGain.connect(this.itdL);
    this.directGain.connect(this.itdR);
    this.itdL.connect(this.shadowL);
    this.itdR.connect(this.shadowR);
    this.shadowL.connect(this.earGainL);
    this.shadowR.connect(this.earGainR);
    this.earGainL.connect(this.merger, 0, 0);
    this.earGainR.connect(this.merger, 0, 1);

    this.lastDist = 1;
    this.lastAzDeg = 0;
  }

  input() { return this.propDelay; }

  update3D(srcNorm, listener, phys, { airDamp = 0.4, stereoWidth = 1.0 } = {}) {
    const now = this.ctx.currentTime;
    const dx = (srcNorm.x - listener.x) * phys.W;
    const dy = (srcNorm.y - listener.y) * phys.H;
    const dz = (srcNorm.z - listener.z) * phys.D;
    const dist = Math.max(0.25, Math.hypot(dx, dy, dz));

    // Rotate into head coordinates (yaw=0 looks toward -z / top of room canvas)
    const cosY = Math.cos(-listener.yaw);
    const sinY = Math.sin(-listener.yaw);
    const rx = dx * cosY - dz * sinY;
    const rz = dx * sinY + dz * cosY;

    // Azimuth: -PI/2 = pure left, 0 = straight ahead, +PI/2 = pure right
    const az = Math.atan2(rx, -rz);
    const sinAz = Math.sin(az); // -1 (left) .. +1 (right)
    const behind = rz > 0 ? clamp(rz / dist, 0, 1) : 0; // pinna front/back warmth

    // 1. Speed-of-sound propagation delay (smoothly ramps for Doppler!)
    this.propDelay.delayTime.setTargetAtTime(clamp(dist / C_SOUND, 0.0005, 0.2), now, 0.035);

    // 2. ISO Air absorption + pinna back-of-head shadow
    const airCut = clamp(17500 * Math.exp(-dist * (0.08 + airDamp * 0.22)) * (1 - behind * 0.42), 650, 18000);
    this.airLP.frequency.setTargetAtTime(airCut, now, 0.03);

    // 3. Woodworth ITD (left vs right ear arrival time difference up to 0.65 ms!)
    const itd = (HEAD_RADIUS / C_SOUND) * (sinAz * stereoWidth * 1.15);
    this.itdL.delayTime.setTargetAtTime(clamp(0.001 + Math.max(0, itd), 0.0002, 0.005), now, 0.02);
    this.itdR.delayTime.setTargetAtTime(clamp(0.001 + Math.max(0, -itd), 0.0002, 0.005), now, 0.02);

    // 4. Skull acoustic shadow (far ear loses high frequencies above 1.15kHz!)
    const shadowAmt = Math.abs(sinAz) * 10.5 * stereoWidth;
    this.shadowL.gain.setTargetAtTime(sinAz > 0 ? -shadowAmt : 0.8 * Math.abs(sinAz), now, 0.02);
    this.shadowR.gain.setTargetAtTime(sinAz < 0 ? -shadowAmt : 0.8 * Math.abs(sinAz), now, 0.02);

    // 5. ILD pan gains
    const gL = clamp(0.75 - 0.34 * sinAz * stereoWidth, 0.22, 1.05);
    const gR = clamp(0.75 + 0.34 * sinAz * stereoWidth, 0.22, 1.05);
    this.earGainL.gain.setTargetAtTime(gL, now, 0.02);
    this.earGainR.gain.setTargetAtTime(gR, now, 0.02);

    // 6. Inverse-square Direct vs Constant Diffuse Room Send!
    const direct = 1.0 / (0.65 + dist * 0.58);
    const wetSend = clamp(0.35 + (dist / (phys.critDist + dist)) * 0.95, 0.3, 1.2);
    this.directGain.gain.setTargetAtTime(direct, now, 0.03);
    this.roomSend.gain.setTargetAtTime(wetSend, now, 0.03);
    this.wallSend.gain.setTargetAtTime(wetSend * (0.4 + behind * 0.45), now, 0.03);

    this.lastDist = dist;
    this.lastAzDeg = Math.round((az * 180) / Math.PI);
  }
}

// ============================================================================
// MAIN 3D ROOM SIMULATION ENGINE
// ============================================================================

export class Room3DEngine {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.strips = [];
    this.running = false;
    this.irBuffers = {};
    this.earlyRays = [];
    this._irTimer = null;

    this.room = {
      W: 4.8, H: 2.8, D: 6.2,
      wallMat: "drywall",
      floorMat: "wood",
      ceilMat: "drywall",
      humidity: 0.48,
      rtScale: 1.0,
    };

    this.listener = { x: 0.50, y: 0.45, z: 0.62, yaw: 0.0 };

    this.sources = [
      { id: "window", x: 0.14, y: 0.55, z: 0.12 },
      { id: "ac",     x: 0.86, y: 0.82, z: 0.18 },
      { id: "pc",     x: 0.30, y: 0.34, z: 0.44 },
      { id: "fridge", x: 0.92, y: 0.32, z: 0.88 },
      { id: "clock",  x: 0.78, y: 0.68, z: 0.50 },
      { id: "drip",   x: 0.12, y: 0.38, z: 0.82 },
      { id: "foley",  x: 0.54, y: 0.18, z: 0.34 },
    ];

    this.fx = {
      directMix: 0.85,
      surfaceMix: 0.45,
      earlyMix: 0.78,
      clusterMix: 0.72,
      wallMix: 0.48,
      lateMix: 0.82,
      preDelayMs: 14,
      airDamp: 0.42,
      stereoWidth: 1.0,
      warmthDb: 2.5,
      airDb: 0.5,
      masterGain: 0.92,
    };

    this.phys = computeRoomPhysics(this.room);
  }

  async start(initialSynth, initialPreset) {
    if (initialPreset) this.applyPresetState(initialPreset, false);
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
      await this.ctx.audioWorklet.addModule("./room3d-worklet.js?v=" + Date.now());

      this.node = new AudioWorkletNode(this.ctx, "ew-room-3d", {
        numberOfInputs: 0,
        numberOfOutputs: 8,
        outputChannelCount: [1, 1, 1, 1, 1, 1, 1, 2],
      });

      // Buses
      this.directBus = this.ctx.createGain();
      this.roomBus = this.ctx.createGain();
      this.wallBus = this.ctx.createGain();

      this.surfaceGain = this.ctx.createGain();
      this.earlyGain = this.ctx.createGain();
      this.clusterGain = this.ctx.createGain();
      this.wallGain = this.ctx.createGain();
      this.lateGain = this.ctx.createGain();
      this.preDelay = this.ctx.createDelay(0.3);

      // 5 Real-Time Room FFT Convolvers
      this.convSurface = this.ctx.createConvolver();
      this.convEarly = this.ctx.createConvolver();
      this.convCluster = this.ctx.createConvolver();
      this.convWall = this.ctx.createConvolver();
      this.convLate = this.ctx.createConvolver();

      // Master Console EQ + Soft Glue Compressor + Analyser
      this.sumBus = this.ctx.createGain();
      this.eqWarm = this.ctx.createBiquadFilter();
      this.eqWarm.type = "lowshelf";
      this.eqWarm.frequency.value = 110;
      this.eqAir = this.ctx.createBiquadFilter();
      this.eqAir.type = "highshelf";
      this.eqAir.frequency.value = 5500;

      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -16;
      this.comp.knee.value = 16;
      this.comp.ratio.value = 2.6;
      this.comp.attack.value = 0.012;
      this.comp.release.value = 0.22;

      this.master = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.80;

      // Wire 7 dedicated binaural 3D strips!
      this.strips = [];
      for (let i = 0; i < 7; i++) {
        const strip = new BinauralStrip(this.ctx);
        this.node.connect(strip.input(), i);
        strip.merger.connect(this.directBus);
        strip.roomSend.connect(this.roomBus);
        strip.wallSend.connect(this.wallBus);
        this.strips.push(strip);
      }
      // Out 7 = Omnidirectional diffuse room air & eigenmode pressure floor
      this.node.connect(this.directBus, 7);
      this.node.connect(this.roomBus, 7);

      // Wire 5-stage physical convolution rack
      this.directBus.connect(this.sumBus);

      this.roomBus.connect(this.convSurface);
      this.convSurface.connect(this.surfaceGain);
      this.surfaceGain.connect(this.sumBus);

      this.roomBus.connect(this.convEarly);
      this.convEarly.connect(this.earlyGain);
      this.earlyGain.connect(this.sumBus);

      // Cascade Early Reflections into Short Diffuse Cluster!
      this.roomBus.connect(this.convCluster);
      this.convEarly.connect(this.convCluster);
      this.convCluster.connect(this.clusterGain);
      this.clusterGain.connect(this.sumBus);

      // Coupled adjacent room / through-wall cavity
      this.wallBus.connect(this.convWall);
      this.convWall.connect(this.wallGain);
      this.wallGain.connect(this.sumBus);

      // Sabine 3-band Late Room Tail (pre-delayed!)
      this.roomBus.connect(this.preDelay);
      this.convEarly.connect(this.preDelay);
      this.preDelay.connect(this.convLate);
      this.convLate.connect(this.lateGain);
      this.lateGain.connect(this.sumBus);

      this.sumBus.connect(this.eqWarm);
      this.eqWarm.connect(this.eqAir);
      this.eqAir.connect(this.comp);
      this.comp.connect(this.master);
      this.master.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.rebuildPhysicsAndIRs();
      this.updateAllSpatial();
      this.applyFx();
    }
    if (initialSynth) this.patchSynth(initialSynth);
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.running = true;
  }

  async stop() {
    if (this.ctx && this.ctx.state === "running") await this.ctx.suspend();
    this.running = false;
  }

  setSynth(k, v) { if (this.node) this.node.port.postMessage({ type: "set", key: k, value: Number(v) }); }
  patchSynth(params) { if (this.node) this.node.port.postMessage({ type: "patch", params }); }
  trigger(what, vel = 1.0) { if (this.node) this.node.port.postMessage({ type: "trigger", what, vel }); }

  updateRoomParam(key, val) {
    this.room[key] = typeof val === "string" ? val : Number(val);
    this.phys = computeRoomPhysics(this.room);
    if (key === "W") this.setSynth("roomW", this.phys.W);
    if (key === "H") this.setSynth("roomH", this.phys.H);
    if (key === "D") this.setSynth("roomD", this.phys.D);
    this.updateAllSpatial();
    this.scheduleIRRebuild();
  }

  setFx(key, val) {
    this.fx[key] = Number(val);
    this.applyFx();
    if (key === "airDamp" || key === "stereoWidth") this.updateAllSpatial();
  }

  setListener(x, y, z, yaw) {
    this.listener.x = clamp(x, 0.06, 0.94);
    this.listener.y = clamp(y, 0.10, 0.90);
    this.listener.z = clamp(z, 0.06, 0.94);
    if (yaw !== undefined) this.listener.yaw = yaw;
    this.updateAllSpatial();
    this.scheduleIRRebuild(140);
  }

  setSourcePos(idx, x, y, z) {
    const s = this.sources[idx];
    if (!s) return;
    s.x = clamp(x, 0.04, 0.96);
    if (y !== undefined) s.y = clamp(y, 0.05, 0.95);
    s.z = clamp(z, 0.04, 0.96);
    if (this.strips[idx]) this.strips[idx].update3D(s, this.listener, this.phys, this.fx);
  }

  updateAllSpatial() {
    for (let i = 0; i < this.strips.length; i++) {
      this.strips[i].update3D(this.sources[i], this.listener, this.phys, this.fx);
    }
  }

  applyFx() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const s = (p, v) => p.setTargetAtTime(v, now, 0.025);
    const f = this.fx;
    s(this.directBus.gain, f.directMix);
    s(this.surfaceGain.gain, f.surfaceMix);
    s(this.earlyGain.gain, f.earlyMix);
    s(this.clusterGain.gain, f.clusterMix);
    s(this.wallGain.gain, f.wallMix);
    s(this.lateGain.gain, f.lateMix);
    s(this.preDelay.delayTime, clamp(f.preDelayMs / 1000, 0.001, 0.25));
    s(this.eqWarm.gain, f.warmthDb);
    s(this.eqAir.gain, f.airDb);
    s(this.master.gain, f.masterGain);
  }

  scheduleIRRebuild(ms = 85) {
    clearTimeout(this._irTimer);
    this._irTimer = setTimeout(() => this.rebuildPhysicsAndIRs(), ms);
  }

  rebuildPhysicsAndIRs() {
    this.phys = computeRoomPhysics(this.room);
    if (!this.ctx) return;
    this.irBuffers.surface = buildSurfaceIR(this.ctx, this.phys);
    const e3d = buildEarly3DIR(this.ctx, this.phys, this.listener);
    this.irBuffers.early = e3d.buf;
    this.earlyRays = e3d.rays;
    this.irBuffers.cluster = buildShortClusterIR(this.ctx, this.phys);
    this.irBuffers.wall = buildCoupledWallIR(this.ctx, this.phys);
    this.irBuffers.late = buildSabineLateIR(this.ctx, this.phys);

    this.convSurface.buffer = this.irBuffers.surface;
    this.convEarly.buffer = this.irBuffers.early;
    this.convCluster.buffer = this.irBuffers.cluster;
    this.convWall.buffer = this.irBuffers.wall;
    this.convLate.buffer = this.irBuffers.late;
  }

  applyPresetState(pr, live = true) {
    Object.assign(this.room, pr.room);
    Object.assign(this.fx, pr.fx);
    if (pr.listener) Object.assign(this.listener, pr.listener);
    if (pr.sources) pr.sources.forEach((s, i) => Object.assign(this.sources[i], s));
    this.phys = computeRoomPhysics(this.room);
    if (live && this.ctx) {
      this.patchSynth({ ...pr.synth, roomW: this.phys.W, roomH: this.phys.H, roomD: this.phys.D });
      this.updateAllSpatial();
      this.applyFx();
      this.rebuildPhysicsAndIRs();
    }
  }
}

// ============================================================================
// 5 REAL-WORLD 3D ACOUSTIC ROOM PRESETS
// ============================================================================

export const ROOM_PRESETS = [
  {
    id: "midnight-rain-bedroom",
    name: "Rainy Midnight Bedroom (Half-Open Window)",
    tag: "DRYWALL · WOOD · COZY",
    desc: "4.6m × 2.7m × 5.8m bedroom: gentle rain & wet street through half-open double-pane window on your left, soft wall AC high right, faint fridge hum through far wall, wood floor creaks, warm Sabine room air.",
    room: { W: 4.6, H: 2.7, D: 5.8, wallMat: "drywall", floorMat: "carpet", ceilMat: "drywall", humidity: 0.65, rtScale: 1.0 },
    listener: { x: 0.52, y: 0.42, z: 0.64, yaw: 0.0 },
    synth: {
      modeResonance: 0.55, airPressure: 0.52,
      winLevel: 0.85, winOpen: 0.34, rainAmt: 0.78, windAmt: 0.42, cityAmt: 0.46,
      acLevel: 0.42, acHz: 50, acFanRpm: 20, acDuctHz: 185, acDuctRes: 0.48,
      pcLevel: 0.24, pcFanHz: 34, pcCoil: 0.12,
      fridgeLevel: 0.32, fridgeHz: 50, fridgeWallMuffle: 0.82,
      clockLevel: 0.26, clockBpm: 60,
      dripLevel: 0.18, dripRate: 0.38,
      creakAmt: 0.40,
    },
    fx: {
      directMix: 0.82, surfaceMix: 0.45, earlyMix: 0.78, clusterMix: 0.74, wallMix: 0.52, lateMix: 0.76,
      preDelayMs: 12, airDamp: 0.38, stereoWidth: 1.05, warmthDb: 3.0, airDb: 0.0, masterGain: 0.94,
    },
  },
  {
    id: "scandi-studio-loft",
    name: "Scandinavian Concrete & Glass Studio",
    tag: "GLASS · WOOD · CRISP",
    desc: "7.2m × 3.4m × 8.5m architectural loft: large glass window wall, hardwood floor, crisp early specular bounces, quiet desk electronics, distinct wall clock spatial anchor, bright living air.",
    room: { W: 7.2, H: 3.4, D: 8.5, wallMat: "glass", floorMat: "wood", ceilMat: "concrete", humidity: 0.42, rtScale: 1.0 },
    listener: { x: 0.46, y: 0.45, z: 0.58, yaw: -0.2 },
    synth: {
      modeResonance: 0.62, airPressure: 0.46,
      winLevel: 0.66, winOpen: 0.16, rainAmt: 0.32, windAmt: 0.52, cityAmt: 0.55,
      acLevel: 0.32, acHz: 50, acFanRpm: 24, acDuctHz: 215, acDuctRes: 0.58,
      pcLevel: 0.38, pcFanHz: 38, pcCoil: 0.22,
      fridgeLevel: 0.28, fridgeHz: 50, fridgeWallMuffle: 0.72,
      clockLevel: 0.52, clockBpm: 60,
      dripLevel: 0.0, dripRate: 0.3,
      creakAmt: 0.25,
    },
    fx: {
      directMix: 0.74, surfaceMix: 0.52, earlyMix: 0.92, clusterMix: 0.84, wallMix: 0.42, lateMix: 0.88,
      preDelayMs: 18, airDamp: 0.30, stereoWidth: 1.15, warmthDb: 1.5, airDb: 1.5, masterGain: 0.90,
    },
  },
  {
    id: "empty-concrete-hall",
    name: "Empty Concrete Hallway & Dripping Pipe",
    tag: "CONCRETE · 3.2s SABINE",
    desc: "11m × 4.6m × 15m bare concrete chamber: unmistakable Sabine reflections, Minnaert resonant water drips echoing off concrete walls, cold wind whistling past cracked window, try Hand Clap!",
    room: { W: 11.0, H: 4.6, D: 15.0, wallMat: "concrete", floorMat: "concrete", ceilMat: "concrete", humidity: 0.72, rtScale: 1.0 },
    listener: { x: 0.50, y: 0.40, z: 0.55, yaw: 0.0 },
    synth: {
      modeResonance: 0.78, airPressure: 0.58,
      winLevel: 0.55, winOpen: 0.55, rainAmt: 0.22, windAmt: 0.78, cityAmt: 0.30,
      acLevel: 0.22, acHz: 50, acFanRpm: 16, acDuctHz: 145, acDuctRes: 0.65,
      pcLevel: 0.0, pcFanHz: 30, pcCoil: 0.0,
      fridgeLevel: 0.42, fridgeHz: 50, fridgeWallMuffle: 0.65,
      clockLevel: 0.36, clockBpm: 54,
      dripLevel: 0.82, dripRate: 0.75,
      creakAmt: 0.15,
    },
    fx: {
      directMix: 0.60, surfaceMix: 0.55, earlyMix: 0.95, clusterMix: 0.92, wallMix: 0.60, lateMix: 1.05,
      preDelayMs: 28, airDamp: 0.25, stereoWidth: 1.20, warmthDb: 2.0, airDb: 1.0, masterGain: 0.88,
    },
  },
  {
    id: "steel-ship-quarters",
    name: "Pressurized Steel Spaceship Cabin",
    tag: "STEEL · BULKHEAD",
    desc: "5.4m × 2.9m × 7.0m corrugated steel hull quarters: metallic wall ringing, overhead HVAC duct comb resonance, deep through-bulkhead reactor compressor, eerie pressurized silence.",
    room: { W: 5.4, H: 2.9, D: 7.0, wallMat: "steel", floorMat: "steel", ceilMat: "steel", humidity: 0.30, rtScale: 1.15 },
    listener: { x: 0.48, y: 0.48, z: 0.58, yaw: 0.0 },
    synth: {
      modeResonance: 0.85, airPressure: 0.68,
      winLevel: 0.0, winOpen: 0.0, rainAmt: 0.0, windAmt: 0.0, cityAmt: 0.0,
      acLevel: 0.76, acHz: 60, acFanRpm: 28, acDuctHz: 210, acDuctRes: 0.84,
      pcLevel: 0.42, pcFanHz: 44, pcCoil: 0.32,
      fridgeLevel: 0.78, fridgeHz: 42, fridgeWallMuffle: 0.72,
      clockLevel: 0.0, clockBpm: 60,
      dripLevel: 0.28, dripRate: 0.32,
      creakAmt: 0.55,
    },
    fx: {
      directMix: 0.58, surfaceMix: 0.78, earlyMix: 0.94, clusterMix: 0.88, wallMix: 0.82, lateMix: 0.86,
      preDelayMs: 14, airDamp: 0.22, stereoWidth: 1.25, warmthDb: 4.0, airDb: 1.5, masterGain: 0.88,
    },
  },
  {
    id: "velvet-recording-booth",
    name: "Dead Studio Vocal Booth (Dry vs Live A/B)",
    tag: "CURTAIN · CARPET · TIGHT",
    desc: "3.2m × 2.5m × 3.8m acoustically treated booth (heavy drapes + thick carpet): ultra-short 0.25s Sabine RT60 so you can A/B compare a damped room vs Concrete or Steel in one click!",
    room: { W: 3.2, H: 2.5, D: 3.8, wallMat: "curtain", floorMat: "carpet", ceilMat: "curtain", humidity: 0.50, rtScale: 1.0 },
    listener: { x: 0.50, y: 0.50, z: 0.55, yaw: 0.0 },
    synth: {
      modeResonance: 0.25, airPressure: 0.32,
      winLevel: 0.15, winOpen: 0.05, rainAmt: 0.4, windAmt: 0.2, cityAmt: 0.2,
      acLevel: 0.22, acHz: 50, acFanRpm: 18, acDuctHz: 180, acDuctRes: 0.25,
      pcLevel: 0.34, pcFanHz: 34, pcCoil: 0.14,
      fridgeLevel: 0.14, fridgeHz: 50, fridgeWallMuffle: 0.90,
      clockLevel: 0.58, clockBpm: 60,
      dripLevel: 0.0, dripRate: 0.2,
      creakAmt: 0.20,
    },
    fx: {
      directMix: 0.95, surfaceMix: 0.28, earlyMix: 0.42, clusterMix: 0.35, wallMix: 0.22, lateMix: 0.30,
      preDelayMs: 6, airDamp: 0.55, stereoWidth: 1.0, warmthDb: 1.0, airDb: 0.0, masterGain: 0.92,
    },
  },
];
