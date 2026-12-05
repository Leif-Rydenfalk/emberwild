// Emberwild Walkable Multi-Room Spaceship Acoustic Engine
// Two-Tier Physical Convolution Architecture:
//   TIER 1: Dedicated Short Per-Object Internal Convolver (unique physical cavity IR inside EACH object!)
//   TIER 2: Global Multi-Room Ship Space Filter + True 4-Channel 360° Cross-Dispersing Stereo Convolution Matrix
//           (L->L, L->R, R->L, R->R so reverberant energy physically disperses off opposite walls & wraps around BOTH ears!)
// Plus: Walkable 5-room floorplan with bulkhead occlusion, door open/sealed toggle, per-bus alert limiter,
//       and broadcast brickwall master limiter so nothing ever clips or blasts your ears.

const TAU = Math.PI * 2;
const C_SOUND = 343.0;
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

// ============================================================================
// 5-ROOM SPACESHIP DECK FLOORPLAN (Normalized 0..1 x 0..1 = 28m x 22m deck)
// ============================================================================

export const SHIP_ROOMS = [
  {
    id: "bridge", name: "Command Bridge", short: "BRIDGE",
    x0: 0.25, y0: 0.04, x1: 0.75, y1: 0.30,
    rt60: 1.9, steel: 0.42, damp: 0.52, globalLP: 7800, color: "#38e8ff",
    desc: "Panoramic tactical consoles, damped acoustic panels, focused 1.9s space",
  },
  {
    id: "corridor", name: "Armored Spine Corridor", short: "CORRIDOR",
    x0: 0.36, y0: 0.30, x1: 0.64, y1: 0.68,
    rt60: 3.1, steel: 0.84, damp: 0.32, globalLP: 6200, color: "#94a3b8",
    desc: "Long steel pressure tube — high 360° dispersion, metallic reflections, distant PA",
  },
  {
    id: "quarters", name: "Crew Quarters", short: "QUARTERS",
    x0: 0.04, y0: 0.32, x1: 0.36, y1: 0.68,
    rt60: 1.1, steel: 0.20, damp: 0.74, globalLP: 3400, color: "#a78bfa",
    desc: "Insulated bulkhead cabin — battle & reactor muffled softly through armored walls",
  },
  {
    id: "gundeck", name: "Armored Gun Deck", short: "GUN DECK",
    x0: 0.64, y0: 0.32, x1: 0.96, y1: 0.68,
    rt60: 4.1, steel: 0.92, damp: 0.28, globalLP: 5400, color: "#ffb02e",
    desc: "Outer hull armor right next to the space battle — seismic through-hull broadsides!",
  },
  {
    id: "engineering", name: "Reactor & Pump Bay", short: "REACTOR BAY",
    x0: 0.14, y0: 0.68, x1: 0.86, y1: 0.96,
    rt60: 5.4, steel: 0.78, damp: 0.38, globalLP: 4600, color: "#38f29c",
    desc: "Massive cavernous engineering hall — 36Hz fusion core, 3-phase pumps, 5.4s deep tail",
  },
];

// Graph adjacency (distance in bulkhead hops between rooms)
const ROOM_HOPS = {
  bridge:      { bridge: 0, corridor: 1, quarters: 2, gundeck: 2, engineering: 2 },
  corridor:    { bridge: 1, corridor: 0, quarters: 1, gundeck: 1, engineering: 1 },
  quarters:    { bridge: 2, corridor: 1, quarters: 0, gundeck: 2, engineering: 2 },
  gundeck:     { bridge: 2, corridor: 1, quarters: 2, gundeck: 0, engineering: 2 },
  engineering: { bridge: 2, corridor: 1, quarters: 2, gundeck: 2, engineering: 0 },
};

export const SHIP_OBJECTS = [
  { id: "ui",     idx: 0, room: "bridge",      x: 0.50, y: 0.14, icon: "🎛", name: "Bridge Tactical Consoles",    irKind: "console",  color: "#38e8ff" },
  { id: "vent",   idx: 1, room: "corridor",    x: 0.44, y: 0.44, icon: "❄️", name: "Spine HVAC Duct & Fans",      irKind: "duct",     color: "#60a5fa" },
  { id: "react",  idx: 2, room: "engineering", x: 0.50, y: 0.84, icon: "⚛️", name: "Reactor Core & Coolant Pumps",irKind: "pipe",     color: "#38f29c" },
  { id: "battle", idx: 3, room: "gundeck",     x: 0.90, y: 0.46, icon: "💥", name: "Space Battle (Thru-Hull)",    irKind: "hull",     color: "#ff5c6c" },
  { id: "laser",  idx: 4, room: "gundeck",     x: 0.82, y: 0.60, icon: "⚡", name: "Point-Defense Turrets",       irKind: "turret",   color: "#ffb02e" },
  { id: "alert",  idx: 5, room: "corridor",    x: 0.56, y: 0.52, icon: "🚨", name: "Corridor PA Warning (Capped)",irKind: "pahorn",   color: "#f472b6" },
];

export function roomAt(x, y) {
  for (const r of SHIP_ROOMS) {
    if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return r;
  }
  // Nearest room fallback
  let best = SHIP_ROOMS[1], bestD = 999;
  for (const r of SHIP_ROOMS) {
    const cx = (r.x0 + r.x1) * 0.5, cy = (r.y0 + r.y1) * 0.5;
    const d = Math.hypot(x - cx, y - cy);
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}

// ============================================================================
// TIER 1: PER-OBJECT INTERNAL CAVITY / BODY CONVOLUTION IRs (15–260 ms!)
// Every sound gets convoluted INSIDE ITS OWN PHYSICAL OBJECT first!
// ============================================================================

function buildObjectIR(ctx, kind) {
  const sr = ctx.sampleRate;
  const rand = makeRng(kind.length * 1337 + kind.charCodeAt(0) * 97);

  if (kind === "console") {
    // 22ms Glass & Brushed Aluminum Console Bezel Cavity
    const len = Math.floor(0.024 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [680, 1420, 2890, 4650];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (110 + k * 75)) / (k + 1);
      d[i] = (i === 0 ? 0.85 : 0) + m * 0.45 + (rand() * 2 - 1) * Math.exp(-t * 190) * 0.35;
    }
    normalizeIR(buf, 0.45);
    return buf;
  }

  if (kind === "duct") {
    // 55ms Hollow Cylindrical Steel Ventilation Duct (standing-wave comb echoes inside duct!)
    const len = Math.floor(0.058 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [165, 332, 498, 745, 1120];
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (45 + k * 24)) / (1 + k * 0.5);
      const n = (rand() * 2 - 1) * Math.exp(-t * 68);
      lp += 0.28 * (n - lp);
      d[i] = lp * 0.7 + m * 0.35;
    }
    normalizeIR(buf, 0.46);
    return buf;
  }

  if (kind === "pipe") {
    // 78ms Pressurized Steel Hydraulic Pipe Manifold
    const len = Math.floor(0.082 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [92, 188, 345, 620];
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (32 + k * 18)) / (1 + k * 0.4);
      const n = (rand() * 2 - 1) * Math.exp(-t * 48);
      lp += 0.16 * (n - lp);
      d[i] = lp * 0.8 + m * 0.42;
    }
    normalizeIR(buf, 0.48);
    return buf;
  }

  if (kind === "hull") {
    // 260ms Thick Armored Titanium Hull Plate (dispersive flexural wave + structural bulkhead boom!)
    const len = Math.floor(0.28 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [44, 72, 116, 184, 295];
    let lp1 = 0, lp2 = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const disp = Math.sin(TAU * (62 + 950 * Math.exp(-t * 32)) * t * 0.5) * Math.exp(-t * 16) * 0.5;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (9 + k * 5)) / (1 + k * 0.45);
      const n = (rand() * 2 - 1) * Math.exp(-t * 16);
      lp1 += 0.12 * (n - lp1); lp2 += 0.12 * (lp1 - lp2);
      d[i] = lp2 * 1.4 + m * 0.38 + disp;
    }
    normalizeIR(buf, 0.52);
    return buf;
  }

  if (kind === "turret") {
    // 95ms Armored Turret Barrel & Recoil Housing
    const len = Math.floor(0.10 * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const modes = [210, 495, 980, 1840];
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < modes.length; k++) m += Math.sin(TAU * modes[k] * t) * Math.exp(-t * (28 + k * 22)) / (1 + k * 0.5);
      const n = (rand() * 2 - 1) * Math.exp(-t * 38);
      lp += 0.24 * (n - lp);
      d[i] = lp * 0.7 + m * 0.45;
    }
    normalizeIR(buf, 0.48);
    return buf;
  }

  // "pahorn": 44ms Recessed Corridor PA Speaker Grille & Metal Housing
  const len = Math.floor(0.046 * sr);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const horn = Math.sin(TAU * 620 * t) * Math.exp(-t * 75) * 0.45 + Math.sin(TAU * 1180 * t) * Math.exp(-t * 95) * 0.3;
    const n = (rand() * 2 - 1) * Math.exp(-t * 85);
    lp += 0.20 * (n - lp);
    d[i] = lp * 0.7 + horn;
  }
  normalizeIR(buf, 0.42);
  return buf;
}

// ============================================================================
// TIER 2: TRUE 4-CHANNEL 360° CROSS-DISPERSING GLOBAL SHIP SPACE IRs
// Sound from LEFT reflects off RIGHT walls into RIGHT ear & disperses 360°!
// ============================================================================

function buildTrueStereoSpaceIRs(ctx, { rt60 = 3.2, steel = 0.65, damp = 0.42, dispersion = 0.85 } = {}) {
  const sr = ctx.sampleRate;
  const shortDur = clamp(0.18 + rt60 * 0.08, 0.16, 0.48);
  const lateDur = clamp(rt60, 0.9, 6.8);

  const makeMonoDiffuse = (dur, seed, preDelayS, lowBias, steelRing) => {
    const len = Math.floor(dur * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const rand = makeRng(seed);
    const pre = Math.floor(preDelayS * sr);
    const dLo = 6.9 / dur;
    const dHi = 6.9 / Math.max(0.35, dur * (1 - damp * 0.62));
    let lo = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const bloom = t < 0.025 ? t / 0.025 : 1;
      const w = rand() * 2 - 1;
      lo += 0.055 * (w - lo);
      const hi = w - lo;
      const breath = 1 + 0.12 * Math.sin(TAU * 0.33 * t + seed) + steelRing * 0.14 * Math.sin(TAU * 4.7 * t);
      d[i] = bloom * (lo * Math.exp(-dLo * t) * lowBias + hi * Math.exp(-dHi * t) * 0.58) * breath;
    }
    normalizeIR(buf, 0.52);
    return buf;
  };

  // Same-side (L->L, R->R) arrive immediately (6ms); Cross-side (L->R, R->L) arrive 15ms later after opposite-wall bounce!
  return {
    // Short diffuse room cluster (always wraps around!)
    shortLL: makeMonoDiffuse(shortDur, 1001, 0.005, 1.05, steel),
    shortLR: makeMonoDiffuse(shortDur, 2002, 0.015, 1.00, steel * 0.9),
    shortRL: makeMonoDiffuse(shortDur, 3003, 0.016, 1.00, steel * 0.9),
    shortRR: makeMonoDiffuse(shortDur, 4004, 0.006, 1.05, steel),
    // Deep global cavernous ship tail (100% 360° enveloping!)
    lateLL:  makeMonoDiffuse(lateDur,  5005, 0.026, 1.35, steel * 0.65),
    lateLR:  makeMonoDiffuse(lateDur,  6006, 0.036, 1.35, steel * 0.65),
    lateRL:  makeMonoDiffuse(lateDur,  7007, 0.038, 1.35, steel * 0.65),
    lateRR:  makeMonoDiffuse(lateDur,  8008, 0.028, 1.35, steel * 0.65),
    dispersion,
  };
}

// ============================================================================
// PER-OBJECT STRIP (Object Internal Convolver -> Safety Limiter -> Occlusion -> Direct + 360° Space Send)
// ============================================================================

class ShipObjectStrip {
  constructor(ctx, meta) {
    this.ctx = ctx;
    this.meta = meta;

    // 1. TIER 1: Per-Object Short Internal Convolution (dry+wet blend inside the object!)
    this.inGain = ctx.createGain();
    this.objDry = ctx.createGain();
    this.objConv = ctx.createConvolver();
    this.objConv.buffer = buildObjectIR(ctx, meta.irKind);
    this.objWet = ctx.createGain();
    this.objSum = ctx.createGain();

    // Default: every object carries strong internal body resonance (zero dry synth!)
    this.objDry.gain.value = meta.irKind === "hull" ? 0.25 : 0.42;
    this.objWet.gain.value = meta.irKind === "hull" ? 1.15 : 0.82;

    // 2. Per-Object Safety Limiter (especially strict on Alert PA horn!)
    this.limiter = ctx.createDynamicsCompressor();
    if (meta.id === "alert") {
      this.limiter.threshold.value = -24;
      this.limiter.knee.value = 10;
      this.limiter.ratio.value = 10;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.18;
    } else {
      this.limiter.threshold.value = -10;
      this.limiter.knee.value = 12;
      this.limiter.ratio.value = 4;
      this.limiter.attack.value = 0.004;
      this.limiter.release.value = 0.12;
    }

    // 3. Multi-Room Bulkhead Occlusion 2-Pole Filter (morphs as you walk between rooms!)
    this.occ1 = ctx.createBiquadFilter();
    this.occ1.type = "lowpass";
    this.occ1.frequency.value = 10000;
    this.occ2 = ctx.createBiquadFilter();
    this.occ2.type = "lowpass";
    this.occ2.frequency.value = 12000;

    // 4. Direct localized path (weakens strongly when occluded or far!) vs 360° Dispersed Space Send!
    this.directGain = ctx.createGain();
    this.directPan = ctx.createStereoPanner();
    this.spaceSend = ctx.createGain();
    this.spacePan = ctx.createStereoPanner(); // feeds left/right into the 4-ch cross-dispersing matrix!

    this.inGain.connect(this.objDry);
    this.inGain.connect(this.objConv);
    this.objDry.connect(this.objSum);
    this.objConv.connect(this.objWet);
    this.objWet.connect(this.objSum);

    this.objSum.connect(this.limiter);
    this.limiter.connect(this.occ1);
    this.occ1.connect(this.occ2);

    this.occ2.connect(this.directGain);
    this.directGain.connect(this.directPan);

    this.occ2.connect(this.spaceSend);
    this.spaceSend.connect(this.spacePan);

    this.lastOccHz = 10000;
    this.lastDirectPct = 50;
    this.lastHops = 0;
  }

  updateSpatial(player, curRoom, doorsSealed, globalDispersion, objConvAmt) {
    const now = this.ctx.currentTime;
    const dx = (this.meta.x - player.x) * 28.0; // meters
    const dy = (this.meta.y - player.y) * 22.0;
    const dist = Math.max(0.5, Math.hypot(dx, dy));
    const hops = (ROOM_HOPS[curRoom.id] && ROOM_HOPS[curRoom.id][this.meta.room]) ?? 1;

    // Object internal convolution wet/dry blend
    const wetScale = clamp(objConvAmt, 0, 1.5);
    this.objDry.gain.setTargetAtTime(this.meta.irKind === "hull" ? 0.22 : Math.max(0.18, 0.55 - wetScale * 0.22), now, 0.03);
    this.objWet.gain.setTargetAtTime((this.meta.irKind === "hull" ? 1.15 : 0.85) * wetScale, now, 0.03);

    // Physical multi-room bulkhead occlusion cutoff!
    let occHz;
    if (hops === 0) {
      occHz = clamp(14500 * Math.exp(-dist * 0.05), 2400, 14500);
    } else if (hops === 1) {
      occHz = doorsSealed ? 360 : 2100;
    } else {
      occHz = doorsSealed ? 210 : 680;
    }
    // Space battle cannons ALWAYS come through the outer armored hull even in Gun Deck
    if (this.meta.id === "battle") occHz = Math.min(occHz, hops === 0 ? 1150 : doorsSealed ? 240 : 480);

    this.occ1.frequency.setTargetAtTime(occHz, now, 0.06);
    this.occ2.frequency.setTargetAtTime(occHz * 1.18, now, 0.06);

    // LOGICAL 360° DISPERSION:
    // - Same room & close -> noticeable localized direct + lush room reflections around both ears
    // - Far or behind bulkhead -> direct collapses, sound enters the ship mostly as 360° dispersed reverberation!
    const rawPan = clamp(dx / Math.max(2.5, dist), -0.82, 0.82);
    const atten = 1 / (0.65 + dist * 0.16);
    const doorMult = hops === 0 ? 1.0 : hops === 1 ? (doorsSealed ? 0.22 : 0.52) : (doorsSealed ? 0.10 : 0.26);
    const direct = atten * doorMult * (1.0 - globalDispersion * 0.55);
    const space = clamp((0.55 + (1 - doorMult) * 0.45) * (0.45 + atten * 0.65), 0.18, 1.15);

    // Pan narrows cleanly when sound is occluded/distant so you never hear distant reverb stuck in one ear!
    const directPanVal = rawPan * (hops === 0 ? 0.78 : 0.30);
    const spacePanVal = rawPan * (1 - globalDispersion * 0.65);

    this.directGain.gain.setTargetAtTime(direct, now, 0.05);
    this.directPan.pan.setTargetAtTime(directPanVal, now, 0.05);
    this.spaceSend.gain.setTargetAtTime(space, now, 0.05);
    this.spacePan.pan.setTargetAtTime(spacePanVal, now, 0.05);

    this.lastOccHz = Math.round(occHz);
    this.lastDirectPct = Math.round((direct / Math.max(0.01, direct + space)) * 100);
    this.lastHops = hops;
  }
}

// ============================================================================
// MAIN MULTI-ROOM SPACESHIP ENGINE
// ============================================================================

export class ShipEngine {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.strips = [];
    this.running = false;
    this.player = { x: 0.50, y: 0.20 }; // Start on the Command Bridge!
    this.curRoom = roomAt(0.50, 0.20);
    this.doorsSealed = false;
    this._irTimer = null;

    this.global = {
      objConvAmt: 1.0,       // Per-object internal convolution strength
      dispersion360: 0.85,   // Cross-ear wall dispersion (0 = stereo isolated, 1 = full 360° wrap!)
      shortSpaceMix: 0.82,   // Global short room dispersion layer
      lateSpaceMix: 0.92,    // Global cavernous ship tail layer
      globalDepthHz: 5600,   // Global space filter cutoff (darkness/depth of ship ambience)
      subDepthDb: 5.5,       // Deep sub-bass hull weight
      rtScale: 1.0,          // Room RT60 multiplier
      masterVol: 0.82,       // Master volume (before brickwall limiter)
    };
  }

  async start(initialSynth) {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
      await this.ctx.audioWorklet.addModule("./ship-worklet.js?v=" + Date.now());

      this.node = new AudioWorkletNode(this.ctx, "ew-ship-multiroom", {
        numberOfInputs: 0,
        numberOfOutputs: 7,
        outputChannelCount: [1, 1, 1, 1, 1, 1, 2],
      });

      this.directBus = this.ctx.createGain();
      this.spaceInBus = this.ctx.createGain();

      // TRUE 4-CHANNEL 360° CROSS-DISPERSING CONVOLUTION MATRIX (Short Cluster + Deep Late Tail!)
      this.splitter = this.ctx.createChannelSplitter(2);
      this.spaceInBus.connect(this.splitter);

      this.shortLL = this.ctx.createConvolver();
      this.shortLR = this.ctx.createConvolver();
      this.shortRL = this.ctx.createConvolver();
      this.shortRR = this.ctx.createConvolver();

      this.lateLL = this.ctx.createConvolver();
      this.lateLR = this.ctx.createConvolver();
      this.lateRL = this.ctx.createConvolver();
      this.lateRR = this.ctx.createConvolver();

      this.crossGainShort = this.ctx.createGain();
      this.crossGainLate = this.ctx.createGain();
      this.shortMerge = this.ctx.createChannelMerger(2);
      this.lateMerge = this.ctx.createChannelMerger(2);
      this.shortBusGain = this.ctx.createGain();
      this.lateBusGain = this.ctx.createGain();

      // Wire L -> (LL -> L, LR -> R) and R -> (RL -> L, RR -> R)!!
      this.splitter.connect(this.shortLL, 0); this.shortLL.connect(this.shortMerge, 0, 0);
      this.splitter.connect(this.shortLR, 0); this.shortLR.connect(this.crossGainShort);
      this.splitter.connect(this.shortRL, 1); this.shortRL.connect(this.crossGainShort);
      // Separate cross gains so L->R goes ONLY to R and R->L goes ONLY to L!
      this.crossLRShort = this.ctx.createGain();
      this.crossRLShort = this.ctx.createGain();
      this.shortLR.disconnect(); this.shortRL.disconnect();
      this.shortLR.connect(this.crossLRShort); this.crossLRShort.connect(this.shortMerge, 0, 1);
      this.shortRL.connect(this.crossRLShort); this.crossRLShort.connect(this.shortMerge, 0, 0);
      this.splitter.connect(this.shortRR, 1); this.shortRR.connect(this.shortMerge, 0, 1);

      this.crossLRLate = this.ctx.createGain();
      this.crossRLLate = this.ctx.createGain();
      this.splitter.connect(this.lateLL, 0); this.lateLL.connect(this.lateMerge, 0, 0);
      this.splitter.connect(this.lateLR, 0); this.lateLR.connect(this.crossLRLate); this.crossLRLate.connect(this.lateMerge, 0, 1);
      this.splitter.connect(this.lateRL, 1); this.lateRL.connect(this.crossRLLate); this.crossRLLate.connect(this.lateMerge, 0, 0);
      this.splitter.connect(this.lateRR, 1); this.lateRR.connect(this.lateMerge, 0, 1);

      // GLOBAL SPACE FILTER (shapes the entire reverberant ambience of the ship!)
      this.globalSpaceFilter = this.ctx.createBiquadFilter();
      this.globalSpaceFilter.type = "lowpass";
      this.globalSpaceFilter.Q.value = 0.72;

      this.shortMerge.connect(this.shortBusGain);
      this.lateMerge.connect(this.lateBusGain);
      this.shortBusGain.connect(this.globalSpaceFilter);
      this.lateBusGain.connect(this.globalSpaceFilter);

      // Master Console: Sub Depth EQ -> Glue Compressor -> Brickwall Safety Limiter -> Speakers!
      this.masterSum = this.ctx.createGain();
      this.directBus.connect(this.masterSum);
      this.globalSpaceFilter.connect(this.masterSum);

      this.subShelf = this.ctx.createBiquadFilter();
      this.subShelf.type = "lowshelf";
      this.subShelf.frequency.value = 68;

      this.glueComp = this.ctx.createDynamicsCompressor();
      this.glueComp.threshold.value = -15;
      this.glueComp.knee.value = 14;
      this.glueComp.ratio.value = 2.6;
      this.glueComp.attack.value = 0.012;
      this.glueComp.release.value = 0.18;

      // STRICT TRUE-PEAK BRICKWALL SAFETY LIMITER (never clips, never hurts your ears!)
      this.brickwall = this.ctx.createDynamicsCompressor();
      this.brickwall.threshold.value = -2.5;
      this.brickwall.knee.value = 2;
      this.brickwall.ratio.value = 20;
      this.brickwall.attack.value = 0.001;
      this.brickwall.release.value = 0.08;

      this.masterGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.80;

      this.masterSum.connect(this.subShelf);
      this.subShelf.connect(this.glueComp);
      this.glueComp.connect(this.masterGain);
      this.masterGain.connect(this.brickwall);
      this.brickwall.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // Wire 6 Per-Object Internal Convolution + Multi-Room Occlusion Strips!
      this.strips = [];
      for (const meta of SHIP_OBJECTS) {
        const st = new ShipObjectStrip(this.ctx, meta);
        this.node.connect(st.inGain, meta.idx);
        st.directPan.connect(this.directBus);
        st.spacePan.connect(this.spaceInBus);
        this.strips.push(st);
      }
      // Out 6 = Omnidirectional Deep Hull Pressure Bed (goes straight into both direct & 360° space!)
      this.node.connect(this.directBus, 6);
      this.node.connect(this.spaceInBus, 6);

      this.rebuildGlobalSpaceIRs();
      this.updatePlayer(this.player.x, this.player.y, true);
      this.applyGlobal();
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

  setGlobal(k, v) {
    this.global[k] = Number(v);
    this.applyGlobal();
    this.updateAllStrips();
    if (k === "rtScale") this.scheduleIRRebuild();
  }

  setDoorsSealed(sealed) {
    this.doorsSealed = !!sealed;
    if (this.running) this.trigger("airlock", 0.7);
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
      this.scheduleIRRebuild(90);
    }
    return changed;
  }

  updateAllStrips() {
    for (const st of this.strips) {
      st.updateSpatial(this.player, this.curRoom, this.doorsSealed, this.global.dispersion360, this.global.objConvAmt);
    }
  }

  applyGlobal() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const s = (p, v) => p.setTargetAtTime(v, now, 0.05);
    const g = this.global;
    const disp = clamp(g.dispersion360, 0, 1);

    // Cross-ear dispersion controls how strongly Left reflects into Right and Right reflects into Left!
    s(this.crossLRShort.gain, disp * 0.92);
    s(this.crossRLShort.gain, disp * 0.92);
    s(this.crossLRLate.gain,  0.45 + disp * 0.55); // late tail always wraps around both ears!
    s(this.crossRLLate.gain,  0.45 + disp * 0.55);

    s(this.shortBusGain.gain, g.shortSpaceMix);
    s(this.lateBusGain.gain, g.lateSpaceMix);

    // Blend global space filter with current room's physical brightness!
    const roomLP = Math.min(g.globalDepthHz, this.curRoom.globalLP * (this.doorsSealed ? 0.72 : 1.0));
    s(this.globalSpaceFilter.frequency, clamp(roomLP, 500, 14000));
    s(this.subShelf.gain, g.subDepthDb);
    s(this.masterGain.gain, g.masterVol);
  }

  scheduleIRRebuild(ms = 110) {
    clearTimeout(this._irTimer);
    this._irTimer = setTimeout(() => this.rebuildGlobalSpaceIRs(), ms);
  }

  rebuildGlobalSpaceIRs() {
    if (!this.ctx) return;
    const r = this.curRoom;
    const irs = buildTrueStereoSpaceIRs(this.ctx, {
      rt60: r.rt60 * this.global.rtScale,
      steel: r.steel,
      damp: r.damp,
      dispersion: this.global.dispersion360,
    });
    this.shortLL.buffer = irs.shortLL;
    this.shortLR.buffer = irs.shortLR;
    this.shortRL.buffer = irs.shortRL;
    this.shortRR.buffer = irs.shortRR;
    this.lateLL.buffer = irs.lateLL;
    this.lateLR.buffer = irs.lateLR;
    this.lateRL.buffer = irs.lateRL;
    this.lateRR.buffer = irs.lateRR;
  }
}
