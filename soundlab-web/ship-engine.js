// Emberwild Walkable Multi-Room Spaceship & Live Symphony Acoustic Engine (v2)
// Physically grounded in real space-station (ISS / isogrid hull / stowage-bag) acoustics:
//   1. TIER 1: Per-Object Dedicated Short Cavity Convolver (console, duct, pipe, hull, turret, PA, vintage speaker)
//   2. TIER 2A: UNIVERSAL DEAD-VOCAL-BOOTH SHORT STEREO REVERB (0.26s, ALWAYS ON in EVERY room for realistic punch!)
//   3. TIER 2B: 4-Channel 360° True-Stereo Cross-Dispersing Room Space (realistic tight 0.4s–1.8s RT60s, damped by stowage bags!)
//   4. TIER 2C: NONLINEAR BASS & LOUD-TRANSIENT SOLID-METAL HULL RESONATOR
//               (240Hz low-band + loudness-threshold waveshaper -> long 1.8–2.8s ribbed isogrid metal hull ring!
//                Quiet sounds stay crisp in the vocal-booth short reverb; loud hits & heavy bass ring through the metal hull!)
//   5. Live Jazz / Symphony Music Player Mode: switch between Single Hi-Fi Speaker vs Multi-Room 360° Walkable Symphony!

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function makeRng(seed) {
  let s = seed >>> 0 || 0x71e3a92b;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    s >>>= 0;
    return s / 4294967295;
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

// Realistic, tight pressurized space-station room RT60s (NO bloated 5s washes!)
export const SHIP_ROOMS = [
  {
    id: "bridge", name: "Command Bridge", short: "BRIDGE",
    x0: 0.25, y0: 0.04, x1: 0.75, y1: 0.30,
    rt60: 0.68, steel: 0.38, damp: 0.62, globalLP: 8200, color: "#38e8ff",
    desc: "Equipment racks & acoustic console panels — tight vocal-booth presence + crisp 0.7s room",
  },
  {
    id: "corridor", name: "Armored Spine Corridor", short: "CORRIDOR",
    x0: 0.36, y0: 0.30, x1: 0.64, y1: 0.68,
    rt60: 1.15, steel: 0.76, damp: 0.42, globalLP: 6800, color: "#94a3b8",
    desc: "Ribbed steel pressure tube — short tight reflections + strong low-end hull conduction",
  },
  {
    id: "quarters", name: "Crew Quarters & Hi-Fi", short: "QUARTERS",
    x0: 0.04, y0: 0.32, x1: 0.36, y1: 0.68,
    rt60: 0.38, steel: 0.16, damp: 0.80, globalLP: 4600, color: "#a78bfa",
    desc: "Soft stowage bags & insulated cabin — ultra-real vocal-booth intimacy + warm jazz Hi-Fi",
  },
  {
    id: "gundeck", name: "Armored Gun Deck", short: "GUN DECK",
    x0: 0.64, y0: 0.32, x1: 0.96, y1: 0.68,
    rt60: 1.45, steel: 0.88, damp: 0.36, globalLP: 6000, color: "#ffb02e",
    desc: "Armored outer bulkhead — heavy broadsides excite long solid-metal hull bass resonance!",
  },
  {
    id: "engineering", name: "Reactor & Pump Bay", short: "REACTOR BAY",
    x0: 0.14, y0: 0.68, x1: 0.86, y1: 0.96,
    rt60: 1.85, steel: 0.72, damp: 0.44, globalLP: 5400, color: "#38f29c",
    desc: "Largest machinery module — tight booth clarity on valves + deep 36Hz structural metal ring",
  },
];

const ROOM_HOPS = {
  bridge:      { bridge: 0, corridor: 1, quarters: 2, gundeck: 2, engineering: 2 },
  corridor:    { bridge: 1, corridor: 0, quarters: 1, gundeck: 1, engineering: 1 },
  quarters:    { bridge: 2, corridor: 1, quarters: 0, gundeck: 2, engineering: 2 },
  gundeck:     { bridge: 2, corridor: 1, quarters: 2, gundeck: 0, engineering: 2 },
  engineering: { bridge: 2, corridor: 1, quarters: 2, gundeck: 2, engineering: 0 },
};

// 9 Positional Objects (6 Ship Systems + 3 Live Music Instrument Voices!)
export const SHIP_OBJECTS = [
  { id: "ui",       idx: 0, room: "bridge",      x: 0.50, y: 0.13, icon: "🎛", name: "Bridge Tactical Consoles",    irKind: "console", color: "#38e8ff", isMusic: false },
  { id: "vent",     idx: 1, room: "corridor",    x: 0.43, y: 0.44, icon: "❄️", name: "Spine HVAC Duct & Fans",      irKind: "duct",    color: "#60a5fa", isMusic: false },
  { id: "react",    idx: 2, room: "engineering", x: 0.50, y: 0.84, icon: "⚛️", name: "Reactor Core & Coolant Pumps",irKind: "pipe",    color: "#38f29c", isMusic: false },
  { id: "battle",   idx: 3, room: "gundeck",     x: 0.90, y: 0.46, icon: "💥", name: "Space Battle (Thru-Hull)",    irKind: "hull",    color: "#ff5c6c", isMusic: false },
  { id: "laser",    idx: 4, room: "gundeck",     x: 0.82, y: 0.60, icon: "⚡", name: "Point-Defense Turrets",       irKind: "turret",  color: "#ffb02e", isMusic: false },
  { id: "alert",    idx: 5, room: "corridor",    x: 0.57, y: 0.50, icon: "🔔", name: "NASA Caution Chime",          irKind: "console", color: "#f472b6", isMusic: false },
  // 3 Live Music Player / 360° Walkable Symphony Instrument Sources (Out 7, 8, 9!)
  { id: "rhodes",   idx: 7, room: "quarters",    x: 0.19, y: 0.46, icon: "🎹", name: "Rhodes Piano & Vinyl Player", irKind: "speaker", color: "#c084fc", isMusic: true },
  { id: "bass",     idx: 8, room: "quarters",    x: 0.24, y: 0.54, icon: "🎻", name: "Upright Bass & Sub Floor",    irKind: "wood",    color: "#fb923c", isMusic: true },
  { id: "ensemble", idx: 9, room: "quarters",    x: 0.16, y: 0.56, icon: "🎷", name: "Brush Drums, Horn & Strings", irKind: "speaker", color: "#facc15", isMusic: true },
];

export function roomAt(x, y) {
  for (const r of SHIP_ROOMS) {
    if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return r;
  }
  let best = SHIP_ROOMS[1], bestD = 999;
  for (const r of SHIP_ROOMS) {
    const d = Math.hypot(x - (r.x0 + r.x1) * 0.5, y - (r.y0 + r.y1) * 0.5);
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}

// ============================================================================
// TIER 1: PER-OBJECT SHORT INTERNAL CAVITY CONVOLUTION IRs
// ============================================================================

function buildObjectIR(ctx, kind) {
  const sr = ctx.sampleRate;
  const rand = makeRng(kind.length * 1337 + kind.charCodeAt(0) * 97);

  if (kind === "speaker") {
    // 28ms Warm Vintage Wood Hi-Fi Bookshelf Speaker Cabinet!
    const len = Math.floor(0.030 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [135, 310, 680, 1450];
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (95 + k * 60)) / (k + 1);
      const n = (rand() * 2 - 1) * Math.exp(-t * 140);
      lp += 0.34 * (n - lp);
      d[i] = (i === 0 ? 0.78 : 0) + lp * 0.45 + m * 0.28;
    }
    normalizeIR(buf, 0.46);
    return buf;
  }

  if (kind === "wood") {
    // 45ms Acoustic Upright Bass / Resonant Wood Body
    const len = Math.floor(0.048 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [98, 212, 420, 860];
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (55 + k * 35)) / (1 + k * 0.5);
      const n = (rand() * 2 - 1) * Math.exp(-t * 85);
      lp += 0.22 * (n - lp);
      d[i] = (i === 0 ? 0.72 : 0) + lp * 0.55 + m * 0.38;
    }
    normalizeIR(buf, 0.48);
    return buf;
  }

  if (kind === "console") {
    const len = Math.floor(0.022 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [680, 1420, 2890];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (120 + k * 75)) / (k + 1);
      d[i] = (i === 0 ? 0.85 : 0) + m * 0.4 + (rand() * 2 - 1) * Math.exp(-t * 200) * 0.32;
    }
    normalizeIR(buf, 0.45);
    return buf;
  }

  if (kind === "duct") {
    const len = Math.floor(0.052 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [165, 332, 498, 745];
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (52 + k * 26)) / (1 + k * 0.5);
      const n = (rand() * 2 - 1) * Math.exp(-t * 75);
      lp += 0.28 * (n - lp);
      d[i] = lp * 0.68 + m * 0.32;
    }
    normalizeIR(buf, 0.46);
    return buf;
  }

  if (kind === "pipe") {
    const len = Math.floor(0.072 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [92, 188, 345];
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (38 + k * 20)) / (1 + k * 0.4);
      const n = (rand() * 2 - 1) * Math.exp(-t * 54);
      lp += 0.16 * (n - lp);
      d[i] = lp * 0.78 + m * 0.4;
    }
    normalizeIR(buf, 0.48);
    return buf;
  }

  if (kind === "hull") {
    const len = Math.floor(0.24 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [44, 72, 116, 184];
    let lp1 = 0, lp2 = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const disp = Math.sin(TAU * (60 + 900 * Math.exp(-t * 34)) * t * 0.5) * Math.exp(-t * 18) * 0.45;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (10 + k * 6)) / (1 + k * 0.45);
      const n = (rand() * 2 - 1) * Math.exp(-t * 18);
      lp1 += 0.12 * (n - lp1); lp2 += 0.12 * (lp1 - lp2);
      d[i] = lp2 * 1.35 + m * 0.36 + disp;
    }
    normalizeIR(buf, 0.52);
    return buf;
  }

  // turret
  const len = Math.floor(0.088 * sr);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const modes = [210, 495, 980];
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let m = 0;
    for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (32 + k * 24)) / (1 + k * 0.5);
    const n = (rand() * 2 - 1) * Math.exp(-t * 42);
    lp += 0.24 * (n - lp);
    d[i] = lp * 0.68 + m * 0.42;
  }
  normalizeIR(buf, 0.48);
  return buf;
}

// ============================================================================
// TIER 2A: UNIVERSAL DEAD-STUDIO VOCAL-BOOTH SHORT STEREO REVERB (0.26s!)
// Added to EVERY room for that unmistakable tight, crisp, physical realism!
// ============================================================================

function buildVocalBoothStereoIR(ctx, stowageDamp = 0.65) {
  const sr = ctx.sampleRate;
  const dur = 0.27;
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const rand = makeRng(777);

  // Close 3.2m x 2.5m x 3.8m acoustic booth specular early taps (4..28ms) with binaural ITD!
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

  // Dense, velvety damped booth air tail (0.24s!)
  const aHi = clamp(0.45 - stowageDamp * 0.30, 0.10, 0.45);
  let lpL = 0, lpR = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = (t < 0.006 ? t / 0.006 : 1) * Math.exp(-t * 26.5);
    const wL = (rand() * 2 - 1) * env * 0.55;
    const wR = (rand() * 2 - 1) * env * 0.55;
    lpL += aHi * (wL - lpL);
    lpR += aHi * (wR - lpR);
    L[i] += lpL;
    R[i] += lpR;
  }
  normalizeIR(buf, 0.50);
  return buf;
}

// ============================================================================
// TIER 2B: 4-CHANNEL 360° CROSS-DISPERSING ROOM SPACE IRs (Tight & Realistic!)
// ============================================================================

function buildTrueStereoRoomIRs(ctx, { rt60 = 1.0, steel = 0.5, stowageDamp = 0.60 } = {}) {
  const sr = ctx.sampleRate;
  const dur = clamp(rt60, 0.32, 2.4); // Tight, realistic ship interiors — NEVER bloated 6s wash!

  const makeDiffuse = (seed, preS) => {
    const len = Math.floor(dur * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const rand = makeRng(seed);
    const pre = Math.floor(preS * sr);
    // High frequencies decay much faster when stowage bags & racks line the module!
    const dLo = 6.9 / dur;
    const dHi = 6.9 / Math.max(0.18, dur * (1 - stowageDamp * 0.72));
    let lo = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const bloom = t < 0.018 ? t / 0.018 : 1;
      const w = rand() * 2 - 1;
      lo += 0.065 * (w - lo);
      const hi = w - lo;
      const breath = 1 + 0.09 * Math.sin(TAU * 0.41 * t + seed) + steel * 0.08 * Math.sin(TAU * 6.1 * t);
      d[i] = bloom * (lo * Math.exp(-dLo * t) * 1.15 + hi * Math.exp(-dHi * t) * 0.48) * breath;
    }
    normalizeIR(buf, 0.48);
    return buf;
  };

  return {
    LL: makeDiffuse(5005, 0.012),
    LR: makeDiffuse(6006, 0.022), // cross-wall opposite ear!
    RL: makeDiffuse(7007, 0.024),
    RR: makeDiffuse(8008, 0.014),
  };
}

// ============================================================================
// TIER 2C: SOLID-METAL ISOGRID HULL RESONATOR IR (Long Bass & Loud-Impact Ring!)
// Physics: Vibrations travel through solid ribbed titanium/aluminum hull.
//          isogridDamping = 0 -> bare flat ringing metal plate (2.9s ring)
//          isogridDamping = 1 -> heavily ribbed ISS isogrid hull (1.2s tight structural throb)
// ============================================================================

function buildMetalHullResonanceIR(ctx, { isogridDamp = 0.55, steel = 0.75 } = {}) {
  const sr = ctx.sampleRate;
  const dur = clamp(2.85 - isogridDamp * 1.55, 1.0, 3.0);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const rand = makeRng(909);

  // Ribbed aerospace hull structural eigenmodes (deep bass + low-mid structural modes!)
  const modes = [
    [42.5, 1.00], [67.8, 0.85], [104.2, 0.70], [156.5, 0.52],
    [228.0, 0.34], [342.0, 0.20 * (1 - isogridDamp * 0.65)],
  ];
  let lpL1 = 0, lpL2 = 0, lpR1 = 0, lpR2 = 0;
  const cutA = 0.042; // Strictly bass/low-mid structural conduction (< 320Hz)!

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const bloom = t < 0.015 ? t / 0.015 : 1;
    let mL = 0, mR = 0;
    for (let k = 0; k < modes.length; k++) {
      const [f, w] = modes[k];
      // Lower frequencies ring MUCH longer in solid metal than higher modes!
      const modeDecay = (1.6 + k * 1.45) * (0.65 + isogridDamp * 1.15);
      const dec = Math.exp(-t * modeDecay);
      mL += Math.sin(TAU * f * t + k * 0.9) * w * dec;
      mR += Math.sin(TAU * f * 1.009 * t + k * 1.8) * w * dec;
    }
    const env = Math.exp((-6.2 * t) / dur);
    const nL = (rand() * 2 - 1) * env;
    const nR = (rand() * 2 - 1) * env;
    lpL1 += cutA * (nL - lpL1); lpL2 += cutA * (lpL1 - lpL2);
    lpR1 += cutA * (nR - lpR1); lpR2 += cutA * (lpR1 - lpR2);

    L[i] = bloom * (lpL2 * 1.9 + mL * (0.28 + steel * 0.35));
    R[i] = bloom * (lpR2 * 1.9 + mR * (0.28 + steel * 0.35));
  }
  normalizeIR(buf, 0.56);
  return buf;
}

/** Nonlinear loudness-threshold curve: quiet sounds barely excite hull resonance; LOUD impacts & heavy bass drive it! */
function makeLoudnessThresholdCurve(threshold = 0.16) {
  const n = 2048;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const ax = Math.abs(x);
    // Soft quadratic knee above threshold -> quiet sounds ~0.12x, loud peaks 1.4x!
    const y = ax < threshold
      ? x * 0.20
      : Math.sign(x) * (threshold * 0.20 + Math.pow((ax - threshold) / (1 - threshold), 1.35) * 1.15);
    curve[i] = clamp(y, -1, 1);
  }
  return curve;
}

// ============================================================================
// PER-OBJECT STRIP (Object Convolver -> Limiter -> Multi-Room Occlusion -> Direct + Booth/Space/Metal Sends)
// ============================================================================

class ShipObjectStrip {
  constructor(ctx, meta) {
    this.ctx = ctx;
    this.meta = meta;
    this.x = meta.x;
    this.y = meta.y;
    this.room = meta.room;

    this.inGain = ctx.createGain();
    this.objDry = ctx.createGain();
    this.objConv = ctx.createConvolver();
    this.objConv.buffer = buildObjectIR(ctx, meta.irKind);
    this.objWet = ctx.createGain();
    this.objSum = ctx.createGain();

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = meta.id === "alert" ? -20 : -11;
    this.limiter.knee.value = 12;
    this.limiter.ratio.value = meta.id === "alert" ? 8 : 3.5;
    this.limiter.attack.value = 0.004;
    this.limiter.release.value = 0.14;

    this.occ1 = ctx.createBiquadFilter();
    this.occ1.type = "lowpass";
    this.occ2 = ctx.createBiquadFilter();
    this.occ2.type = "lowpass";

    this.directGain = ctx.createGain();
    this.directPan = ctx.createStereoPanner();
    this.boothSend = ctx.createGain();
    this.boothPan = ctx.createStereoPanner();
    this.spaceSend = ctx.createGain();
    this.spacePan = ctx.createStereoPanner();
    this.metalSend = ctx.createGain();

    this.inGain.connect(this.objDry);
    this.inGain.connect(this.objConv);
    this.objDry.connect(this.objSum);
    this.objConv.connect(this.objWet);
    this.objWet.connect(this.objSum);

    this.objSum.connect(this.limiter);
    this.limiter.connect(this.occ1);
    this.occ1.connect(this.occ2);

    this.occ2.connect(this.directGain); this.directGain.connect(this.directPan);
    this.occ2.connect(this.boothSend);  this.boothSend.connect(this.boothPan);
    this.occ2.connect(this.spaceSend);  this.spaceSend.connect(this.spacePan);
    // Solid-metal conduction bypasses air occlusion slightly (vibrations travel through solid metal!)
    this.limiter.connect(this.metalSend);

    this.lastOccHz = 10000;
    this.lastDirectPct = 50;
    this.lastHops = 0;
  }

  updateSpatial(player, curRoom, doorsSealed, global) {
    const now = this.ctx.currentTime;
    const dx = (this.x - player.x) * 28.0;
    const dy = (this.y - player.y) * 22.0;
    const dist = Math.max(0.5, Math.hypot(dx, dy));
    const hops = (ROOM_HOPS[curRoom.id] && ROOM_HOPS[curRoom.id][this.room]) ?? 1;

    const wetScale = clamp(global.objConvAmt, 0, 1.5);
    const isHull = this.meta.irKind === "hull";
    this.objDry.gain.setTargetAtTime(isHull ? 0.24 : Math.max(0.22, 0.62 - wetScale * 0.22), now, 0.03);
    this.objWet.gain.setTargetAtTime((isHull ? 1.15 : 0.78) * wetScale, now, 0.03);

    // Multi-room air occlusion
    let occHz;
    if (hops === 0) occHz = clamp(15000 * Math.exp(-dist * 0.045), 2600, 15000);
    else if (hops === 1) occHz = doorsSealed ? 380 : 2200;
    else occHz = doorsSealed ? 210 : 760;
    if (this.meta.id === "battle") occHz = Math.min(occHz, hops === 0 ? 1200 : doorsSealed ? 240 : 480);

    this.occ1.frequency.setTargetAtTime(occHz, now, 0.05);
    this.occ2.frequency.setTargetAtTime(occHz * 1.18, now, 0.05);

    const rawPan = clamp(dx / Math.max(2.2, dist), -0.82, 0.82);
    const atten = 1 / (0.62 + dist * 0.16);
    const doorMult = hops === 0 ? 1.0 : hops === 1 ? (doorsSealed ? 0.24 : 0.56) : (doorsSealed ? 0.10 : 0.28);

    const direct = atten * doorMult * (1.0 - global.dispersion360 * 0.42);
    // Universal vocal-booth short stereo reverb is ALWAYS strong for crisp physical realism!
    const booth = atten * (0.55 + doorMult * 0.45);
    const space = clamp((0.45 + (1 - doorMult) * 0.50) * (0.45 + atten * 0.65), 0.16, 1.05);
    // Solid metal conducts heavy/bass vibrations across the WHOLE ship regardless of open/closed doors!
    const metalCouple = (this.meta.id === "battle" ? 1.35 : this.meta.id === "react" || this.meta.id === "bass" ? 0.95 : 0.35) * (0.45 + 0.55 * atten);

    this.directGain.gain.setTargetAtTime(direct, now, 0.05);
    this.directPan.pan.setTargetAtTime(rawPan * (hops === 0 ? 0.78 : 0.30), now, 0.05);
    this.boothSend.gain.setTargetAtTime(booth, now, 0.05);
    this.boothPan.pan.setTargetAtTime(rawPan * 0.55, now, 0.05);
    this.spaceSend.gain.setTargetAtTime(space, now, 0.05);
    this.spacePan.pan.setTargetAtTime(rawPan * (1 - global.dispersion360 * 0.65), now, 0.05);
    this.metalSend.gain.setTargetAtTime(metalCouple, now, 0.05);

    this.lastOccHz = Math.round(occHz);
    this.lastDirectPct = Math.round((direct / Math.max(0.01, direct + space)) * 100);
    this.lastHops = hops;
  }
}

// ============================================================================
// MAIN ENGINE
// ============================================================================

export class ShipEngine {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.strips = [];
    this.running = false;
    this.player = { x: 0.26, y: 0.50 }; // Start near Crew Quarters / Corridor so you hear the Jazz + Ship immediately!
    this.curRoom = roomAt(0.26, 0.50);
    this.doorsSealed = false;
    this.symphonySpread = false; // false = Hi-Fi Speaker in Quarters, true = 360° Walkable Multi-Room Symphony!
    this._irTimer = null;

    this.global = {
      objConvAmt: 0.95,      // Tier 1: Per-object cavity convolvers
      boothShortMix: 0.88,   // Tier 2A: UNIVERSAL Vocal-Booth tight stereo short reverb (the realism punch!)
      dispersion360: 0.82,   // Tier 2B: 360° cross-ear wall dispersion
      roomSpaceMix: 0.64,    // Tier 2B: Realistic tight room space reverb (NOT too long!)
      metalResMix: 0.82,     // Tier 2C: Nonlinear Bass & Loud-Impact solid-metal hull resonance!
      isogridDamp: 0.52,     // ISS ribbed isogrid hull damping (0=flat metal sheet ring, 1=heavily ribbed)
      stowageDamp: 0.65,     // ISS soft stowage-bag HF damping
      globalDepthHz: 7400,
      rtScale: 1.0,
      subDepthDb: 4.5,
      chorusMix: 0.22,       // Lush analog stereo chorus on music/ambience
      masterVol: 0.84,
    };
  }

  setMusicLayout(symphonySpread) {
    this.symphonySpread = !!symphonySpread;
    const rh = this.strips.find(s => s.meta.id === "rhodes");
    const bs = this.strips.find(s => s.meta.id === "bass");
    const en = this.strips.find(s => s.meta.id === "ensemble");
    if (!rh || !bs || !en) return;
    if (!this.symphonySpread) {
      // Vintage Hi-Fi Music Player sitting in Crew Quarters!
      Object.assign(rh, { x: 0.19, y: 0.46, room: "quarters" });
      Object.assign(bs, { x: 0.24, y: 0.54, room: "quarters" });
      Object.assign(en, { x: 0.16, y: 0.56, room: "quarters" });
    } else {
      // 360° Walkable Multi-Room Symphony around the whole ship!
      Object.assign(rh, { x: 0.19, y: 0.48, room: "quarters" });    // Rhodes in Crew Quarters
      Object.assign(bs, { x: 0.36, y: 0.82, room: "engineering" }); // Upright Bass vibrating in Reactor Bay
      Object.assign(en, { x: 0.62, y: 0.18, room: "bridge" });      // Horn, Brush Drums & Strings on Command Bridge!
    }
    this.updateAllStrips();
  }

  async start(initialSynth) {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
      await this.ctx.audioWorklet.addModule("./ship-worklet.js?v=" + Date.now());

      this.node = new AudioWorkletNode(this.ctx, "ew-ship-multiroom", {
        numberOfInputs: 0,
        numberOfOutputs: 10,
        outputChannelCount: [1, 1, 1, 1, 1, 1, 2, 1, 1, 1],
      });

      this.directBus = this.ctx.createGain();
      this.boothInBus = this.ctx.createGain();
      this.spaceInBus = this.ctx.createGain();
      this.metalInBus = this.ctx.createGain();

      // === TIER 2A: UNIVERSAL DEAD-STUDIO VOCAL-BOOTH SHORT STEREO REVERB (0.27s) ===
      this.convBooth = this.ctx.createConvolver();
      this.boothOutGain = this.ctx.createGain();
      this.boothInBus.connect(this.convBooth);
      this.convBooth.connect(this.boothOutGain);

      // === TIER 2B: 4-CHANNEL 360° CROSS-DISPERSING TIGHT ROOM SPACE ===
      this.splitter = this.ctx.createChannelSplitter(2);
      this.spaceInBus.connect(this.splitter);
      this.roomLL = this.ctx.createConvolver();
      this.roomLR = this.ctx.createConvolver();
      this.roomRL = this.ctx.createConvolver();
      this.roomRR = this.ctx.createConvolver();
      this.crossLR = this.ctx.createGain();
      this.crossRL = this.ctx.createGain();
      this.roomMerge = this.ctx.createChannelMerger(2);
      this.roomOutGain = this.ctx.createGain();

      this.splitter.connect(this.roomLL, 0); this.roomLL.connect(this.roomMerge, 0, 0);
      this.splitter.connect(this.roomLR, 0); this.roomLR.connect(this.crossLR); this.crossLR.connect(this.roomMerge, 0, 1);
      this.splitter.connect(this.roomRL, 1); this.roomRL.connect(this.crossRL); this.crossRL.connect(this.roomMerge, 0, 0);
      this.splitter.connect(this.roomRR, 1); this.roomRR.connect(this.roomMerge, 0, 1);

      this.globalSpaceFilter = this.ctx.createBiquadFilter();
      this.globalSpaceFilter.type = "lowpass";
      this.globalSpaceFilter.Q.value = 0.72;
      this.roomMerge.connect(this.roomOutGain);
      this.roomOutGain.connect(this.globalSpaceFilter);

      // === TIER 2C: NONLINEAR BASS & LOUD-IMPACT SOLID-METAL ISOGRID HULL RESONATOR ===
      // 240Hz Lowpass -> Loudness-Threshold Exciter -> Long Bass-Only Metal Hull Convolver!
      this.metalLP1 = this.ctx.createBiquadFilter();
      this.metalLP1.type = "lowpass"; this.metalLP1.frequency.value = 240; this.metalLP1.Q.value = 0.85;
      this.metalLP2 = this.ctx.createBiquadFilter();
      this.metalLP2.type = "lowpass"; this.metalLP2.frequency.value = 260; this.metalLP2.Q.value = 0.75;
      this.metalThresh = this.ctx.createWaveShaper();
      this.metalThresh.curve = makeLoudnessThresholdCurve(0.14);
      this.metalThresh.oversample = "2x";
      this.convMetalHull = this.ctx.createConvolver();
      this.metalOutGain = this.ctx.createGain();

      this.metalInBus.connect(this.metalLP1);
      this.metalLP1.connect(this.metalLP2);
      this.metalLP2.connect(this.metalThresh);
      this.metalThresh.connect(this.convMetalHull);
      this.convMetalHull.connect(this.metalOutGain);

      // Subtle lush analog stereo chorus on diffuse space
      this.chorusL = this.ctx.createDelay(0.05); this.chorusL.delayTime.value = 0.012;
      this.chorusR = this.ctx.createDelay(0.05); this.chorusR.delayTime.value = 0.016;
      this.chorusLfo = this.ctx.createOscillator(); this.chorusLfo.frequency.value = 0.36;
      this.chorusDL = this.ctx.createGain(); this.chorusDR = this.ctx.createGain();
      this.chorusLfo.connect(this.chorusDL); this.chorusLfo.connect(this.chorusDR);
      this.chorusDL.connect(this.chorusL.delayTime); this.chorusDR.connect(this.chorusR.delayTime);
      this.chorusLfo.start();
      this.chorusGain = this.ctx.createGain();
      const cSplit = this.ctx.createChannelSplitter(2), cMerge = this.ctx.createChannelMerger(2);
      this.globalSpaceFilter.connect(cSplit);
      cSplit.connect(this.chorusL, 0); cSplit.connect(this.chorusR, 1);
      this.chorusL.connect(cMerge, 0, 0); this.chorusR.connect(cMerge, 0, 1);
      cMerge.connect(this.chorusGain);

      // === MASTER CONSOLE: Warmth EQ -> Glue Comp -> True-Peak Brickwall Safety Limiter ===
      this.masterSum = this.ctx.createGain();
      this.directBus.connect(this.masterSum);
      this.boothOutGain.connect(this.masterSum);
      this.globalSpaceFilter.connect(this.masterSum);
      this.metalOutGain.connect(this.masterSum);
      this.chorusGain.connect(this.masterSum);

      this.subShelf = this.ctx.createBiquadFilter();
      this.subShelf.type = "lowshelf"; this.subShelf.frequency.value = 68;

      this.glueComp = this.ctx.createDynamicsCompressor();
      this.glueComp.threshold.value = -15; this.glueComp.knee.value = 14;
      this.glueComp.ratio.value = 2.4; this.glueComp.attack.value = 0.012; this.glueComp.release.value = 0.18;

      this.brickwall = this.ctx.createDynamicsCompressor();
      this.brickwall.threshold.value = -2.0; this.brickwall.knee.value = 2;
      this.brickwall.ratio.value = 20; this.brickwall.attack.value = 0.001; this.brickwall.release.value = 0.08;

      this.masterGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048; this.analyser.smoothingTimeConstant = 0.80;

      this.masterSum.connect(this.subShelf);
      this.subShelf.connect(this.glueComp);
      this.glueComp.connect(this.masterGain);
      this.masterGain.connect(this.brickwall);
      this.brickwall.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // Wire all 9 Positional Per-Object Strips (6 Ship + 3 Live Music Instruments!)
      this.strips = [];
      for (const meta of SHIP_OBJECTS) {
        const st = new ShipObjectStrip(this.ctx, meta);
        this.node.connect(st.inGain, meta.idx);
        st.directPan.connect(this.directBus);
        st.boothPan.connect(this.boothInBus);
        st.spacePan.connect(this.spaceInBus);
        st.metalSend.connect(this.metalInBus);
        this.strips.push(st);
      }
      // Out 6 = Omnidirectional Deep Hull Pressure Bed
      this.node.connect(this.directBus, 6);
      this.node.connect(this.boothInBus, 6);
      this.node.connect(this.metalInBus, 6);

      this.rebuildAllIRs();
      this.updatePlayer(this.player.x, this.player.y, true);
      this.applyGlobal();
    }
    if (initialSynth) this.patchSynth(initialSynth);
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.running = true;
  }

  async stop() { if (this.ctx && this.ctx.state === "running") await this.ctx.suspend(); this.running = false; }
  setSynth(k, v) { if (this.node) this.node.port.postMessage({ type: "set", key: k, value: Number(v) }); }
  patchSynth(params) { if (this.node) this.node.port.postMessage({ type: "patch", params }); }
  trigger(what, vel = 1.0) { if (this.node) this.node.port.postMessage({ type: "trigger", what, vel }); }

  setGlobal(k, v) {
    this.global[k] = Number(v);
    this.applyGlobal();
    this.updateAllStrips();
    if (["rtScale", "isogridDamp", "stowageDamp"].includes(k)) this.scheduleIRRebuild();
  }

  setDoorsSealed(sealed) {
    this.doorsSealed = !!sealed;
    if (this.running) this.trigger("airlock", 0.65);
    this.updateAllStrips();
  }

  updatePlayer(x, y, force = false) {
    this.player.x = clamp(x, 0.05, 0.95);
    this.player.y = clamp(y, 0.05, 0.95);
    const nextRoom = roomAt(this.player.x, this.player.y);
    const changed = force || nextRoom.id !== this.curRoom.id;
    this.curRoom = nextRoom;
    this.updateAllStrips();
    if (changed) {
      this.applyGlobal();
      this.scheduleIRRebuild(85);
    }
    return changed;
  }

  updateAllStrips() {
    for (const st of this.strips) st.updateSpatial(this.player, this.curRoom, this.doorsSealed, this.global);
  }

  applyGlobal() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const s = (p, v) => p.setTargetAtTime(v, now, 0.05);
    const g = this.global;
    const disp = clamp(g.dispersion360, 0, 1);

    s(this.boothOutGain.gain, g.boothShortMix);
    s(this.crossLR.gain, 0.30 + disp * 0.70);
    s(this.crossRL.gain, 0.30 + disp * 0.70);
    s(this.roomOutGain.gain, g.roomSpaceMix);
    s(this.metalOutGain.gain, g.metalResMix);
    s(this.chorusDL.gain, g.chorusMix * 0.0045);
    s(this.chorusDR.gain, -g.chorusMix * 0.0045);
    s(this.chorusGain.gain, g.chorusMix * 0.45);

    const roomLP = Math.min(g.globalDepthHz, this.curRoom.globalLP * (this.doorsSealed ? 0.75 : 1.0));
    s(this.globalSpaceFilter.frequency, clamp(roomLP, 600, 14000));
    s(this.subShelf.gain, g.subDepthDb);
    s(this.masterGain.gain, g.masterVol);
  }

  scheduleIRRebuild(ms = 100) {
    clearTimeout(this._irTimer);
    this._irTimer = setTimeout(() => this.rebuildAllIRs(), ms);
  }

  rebuildAllIRs() {
    if (!this.ctx) return;
    const r = this.curRoom;
    const g = this.global;
    this.convBooth.buffer = buildVocalBoothStereoIR(this.ctx, g.stowageDamp);
    const rm = buildTrueStereoRoomIRs(this.ctx, {
      rt60: r.rt60 * g.rtScale,
      steel: r.steel * (1 - g.isogridDamp * 0.4),
      stowageDamp: g.stowageDamp,
    });
    this.roomLL.buffer = rm.LL;
    this.roomLR.buffer = rm.LR;
    this.roomRL.buffer = rm.RL;
    this.roomRR.buffer = rm.RR;
    this.convMetalHull.buffer = buildMetalHullResonanceIR(this.ctx, {
      isogridDamp: g.isogridDamp,
      steel: r.steel,
    });
  }
}
