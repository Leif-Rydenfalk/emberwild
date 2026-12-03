// Every sound is synthesized live with Web Audio (no files): material steps/digging/breaking/placing per block
// family, mob voices, item and UI sounds, positional ambience and a sparse generative score.
// Engine: buses (sfx, ambience, music) into a reverb whose send follows how enclosed you are, an underwater
// muffle, a compressor, and a hard node budget (< 64 live nodes) that every sound is accounted against.
// Recipes live in src/audio/*.js. The game drives it through the old API (play, mob, step, dig, brk, place,
// tickMusic, tone) plus game.events and the 'audio' system (registry SYSTEMS) for ambience and watchers.
import { system, UI_SCREENS } from './registry.js';
import { BLOCKS, ITEMS } from './blocks.js';
import { familyOf, familyOfSound, materialSound } from './audio/materials.js';
import { voiceOf, speak, mobStep, MOB_SAMPLES, mobSample } from './audio/voices.js';
import { Ambience } from './audio/ambience.js';
import { Music } from './audio/music.js';
import { SongPlayer } from './audio/player.js';
import { MusicDirector } from './audio/director.js';
import { Horror } from './audio/horror.js';
import { SFX, SAMPLED, NOTE_INSTRUMENTS, playNote } from './audio/sfx.js';
import { SampleBank } from './audio/samples.js';
import { TownScape } from './audio/town.js';
import { CaveMood, MoodScape, setMoodBank } from './audio/mood.js';
import { CaveScape } from './audio/caves.js';
import { Footwork, feelOf } from './audio/footwork.js';
import { FarCalls } from './audio/far.js';
import { Callers, callers as CALLERS } from './audio/callers.js';
import { startRenderWorker, asyncRenders, requestRender, pooled } from './audio/render.js';
import { foleyPlay, FOLEY_SFX } from './audio/foleyplay.js';
import { Emitters, LIMITS as EMIT_LIMITS } from './audio/emitters.js';
import { loudnessNorm } from './audio/ambience.js';
import { PATTERNS, bodyOf, gaitOf, cycleOf, contacts, footPos, weightOf } from './audio/gait.js';
import { FOLK_STATE } from './mobs/folk.js';
import { attachCoverage, watchCoverage } from './audio/coverage.js';
import { catalogBuffer, CATALOG_FOR_PLAY, CATALOG_FOR_FLAG, CATALOG_FOR_BED, HEARTH } from './audio/catalog.js';
import { probe, reverbParams, bucketed, irKey, makeIR, erTaps } from './audio/acoustics.js';
import { Propagation } from './audio/propagation.js';
import { AcousticBridge } from './audio/acousticsbridge.js';   // the ray tracing in a worker, in Rust (core/src/acoustics.rs)
import { FolkLife } from './audio/folk.js';
import { initAetherWasm, renderReverbIRBuffer, renderVoiceBuffer, renderBirdBuffer, renderSfxBuffer, hasWasmSynth } from './audio/aetherplant.js';
import { WasmMixer, mixerWanted, P as MP, F as MF } from './audio/mixer.js';
import { buildTape, TAPE } from './audio/tape.js';
import { sampler as farSampler, farProbe, echoPlan, tailParams, farKey, renderFar, renderFarSteps, RAYS as FAR_RAYS, BIG } from './audio/echoes.js';
import { blast } from './audio/sfx.js';
import { postMetrics } from './metricspost.js';   // the report trimmed under the server's 16 KB cap
import { ArcanaScape } from './audio/arcana.js';   // the magic places: breathing, whispers, far calls, hell's drones, heaven's choirs, by the field's character
import { MOMENTS, Moments } from './audio/moments.js';   // the UI and moment sounds: clicks, pages, toasts, level-ups, advancements, pledges, the title
// Aetherplant (core/src/synth.rs) effects that beat a recording: play name -> SFX preset
const CONV_KEEP = 6;     // convolvers kept, one per impulse (audio.js convFor)
export const AETHER_SFX = { enchant: 'enchantGlow', portal: 'portalHum', beacon_on: 'beaconPower', gate: 'heavenlyBless', travel: 'heavenlyBless' };

export const BUDGET = 63;
// the mix: a gain per bus (software buses on the two world nodes, so the node budget stays the same). Player
// actions and the world are punchy, mobs a little under them, ambience and weather beds well up (Leif: the
// ambience was far too quiet), UI dry and light. solo() in the reel measures each bus alone.
// Leif 2026-11-29: "I want to hear everything like eating and steps and breaking and animals moving around even over
// the howling wind, or it must be more nicely balanced": the foreground (player, world sfx, mobs) up, the beds down
// and with less low-mid, and a gentle duck of the bed bus only while foreground sounds play (DUCK_DB; 0 disables).
// Target levels (test/mix.test.mjs measures them per scene): foreground one-shot about -14 dBFS RMS, the sum of all
// beds -26..-20 dBFS (storm at the top), at least 6 dB under a step or a bite in every scene.
// Leif 2026-11-29 (later): "the sound of the player should be a tiny bit quieter ... you only hear your footsteps on
// gravel, not the zombie and enemies or the whole sprawling city around you": the player bus -3 dB, mobs (enemies,
// villagers' activity, animals) +2.3 dB, the beds as they were; the city and the people get their own sources
// (audio/folk.js, town.js) rather than a louder bed bus, and the duck under the foreground is gentler.
export const BUS = { player: 1.4, sfx: 1.45, mob: 1.7, amb: 2.2, weather: 2.0, music: 1, ui: 0.85 };
// looping beds sit under the one-shots: lifted on top of their bus so the world is always heard (-26..-20 dBFS)
export const BED_LIFT = 3.0;
// the far field (audio/echoes.js): echoes off mountains, cliffs and walls plus a tail that suits the place. Every world
// sound sends this much from its bus (footsteps by the ear only faintly); loud sounds add their own send by size (BIG)
export const FAR_BUS = { sfx: 0.08, near: 0.025 };
export const FAR_SEG = 1;          // s: the far impulse's piece per convolver (round 7: one short buffer set per idle task)
export const DUCK_DB = 3;             // the bed bus dips this much while a foreground sound plays (80 ms in, 600 ms out)
// make-up gain after the limiter (0.7 x 1.5 keeps the -1 dBFS ceiling under full scale with the glue's ~1-2 dB of reduction)
const MAKEUP = 1.5;
// headroom (Leif 2026-11-29: "the footsteps are heavily distorted"): every DynamicsCompressorNode adds its own make-up gain
// (the spec: (1 / its gain at 0 dBFS) ^ 0.6): the glue ~+1.8 dB and the brickwall ~+0.6 dB, which the node renderer
// (audio/offline.js) left out until 2026-11-30, so the mix in Chrome ran ~10 dB hotter than every reel measured and a
// close step or block peaked into the limiter, the tape's saturator and the soft clip. HEAD trims the world + music sum
// after the close leveler by the glue's and the limiter's make-up plus HEADROOM_DB, so a foreground step peaks round
// -8 dBFS and a break round -6 at the master (test/blocksounds.test.mjs)
export function compMakeupDb(th, knee, ratio) {
  const y = (v) => v <= th ? v : v <= th + knee ? v + (1 / ratio - 1) * (v - th) ** 2 / (2 * knee) : th + knee / 2 + knee / (2 * ratio) + (v - th - knee) / ratio;
  return -0.6 * y(0);
}
export const HEADROOM_DB = 4;
// the glue (Leif 2026-11-29: "use a compressor or something"): a gentle bus compressor on the whole mix, 1.5:1 over a
// wide knee with a slow release, so a busy city sums without the limiter working and nothing pumps (Leif 2026-11-26:
// levels must not change when other sounds play; at this ratio a loud step moves the rest by well under 1 dB)
export const GLUE = { threshold: -16, knee: 14, ratio: 1.5, attack: 0.03, release: 0.4 };
// before the glue the close leveler, after it the tape colour (audio/tape.js, Options "Tape Character"): a scene comes
// up +4.6..+7.2 dB (quiet ones most), the foreground lands at -20..-16 dBFS nominal RMS, a step moves the beds <= 0.25 dB
const BUS_NODE = { player: 'sfxBus', sfx: 'sfxBus', mob: 'sfxBus', amb: 'ambBus', weather: 'ambBus', music: 'musicBus', ui: 'uiBus' };              // live nodes, all buses and beds included
const CAPS = [54, 59, 63];             // by priority: background (mob idles, far steps; ambience 4 lower), normal, important (UI, the player's own steps: always room)
// one-shots keep room over the looping beds (Leif 2026-11-29: "the door doesn't always sound"): the beds could hold 56
// of the 63 nodes, which left a door or a block sound 7 and a normal sound 3, so without the WASM mixer (Leif's Chrome
// since v0.53.64) up to ~900 voices a minute were dropped (saves/metrics.jsonl). BED_CAP 51 keeps 12 for the important
// ones (a door, a break, a step), 8 for the normal ones; test/blocksounds.test.mjs plays them over full beds
const FIXED = 24, MUSIC_CAP = 26, BED_CAP = 51;    // FIXED: the core graph incl. the beds' low-mid cut     // music: ~13 rendered voices (player.js: a song is pads, lead, bass, drums)
const VCACHE = new Map();
const voiceFor = (type, def) => { let v = VCACHE.get(type); if (!v || v.def !== def) { v = { def, voice: voiceOf(type, def || {}) }; VCACHE.set(type, v); } return v.voice; };
const DRINKS = /potion|milk_bucket|honey_bottle/;
const R = Math.random;
const microtask = typeof queueMicrotask === 'function' ? queueMicrotask : (f) => Promise.resolve().then(f);
const clampF = f => Math.max(20, Math.min(20000, f));
export { NOTE_INSTRUMENTS };

export class Audio {
  constructor() {
    this.ctx = null; this.vol = 0.7; this.tapeOn = true; this.tapeAmt = TAPE.AMT; this.musicVol = 0.35; this.musicNext = 4;
    this.live = []; this.liveN = 0; this.musicN = 0; this.bedN = 0; this.made = 0; this.peak = 0; this.drops = 0;
    this.L = { x: 0, y: 64, z: 0 }; this.queue = [];
    this.game = null; this.ambience = new Ambience(this); this.music = new Music(this); this.bank = new SampleBank(this); this.town = new TownScape(this); this.caveMood = new CaveMood(this); this.caves = new CaveScape(this); this.footwork = new Footwork(this); this.farCalls = new FarCalls(this); this.callerSys = new Callers(this); this.callers = CALLERS; this.silence = 0; this.emitters = new Emitters(this); this.moods = new MoodScape(this); setMoodBank(this.bank); this.prop = new Propagation(this); this.ax = new AcousticBridge(this); this.ambience.portals.ax = this.ax; this.folk = new FolkLife(this);
    this.moments = new Moments(this); this.arcanaScape = new ArcanaScape(this); this.player = new SongPlayer(this); this.director = new MusicDirector(this); this.director.attach(this.player); this.horror = new Horror(this); this.hush = 0; this.BUS = BUS; this.BED_LIFT = BED_LIFT; this.loudnessNorm = loudnessNorm;
    this.irs = new Map(); this.irKey = null; this.irSlot = false; this.acoustic = null;
    this.muted = {}; this.muteQ = false; this.initErrors = []; this.deferred = []; this.flushQ = false;
    this.lastSet = null; this.brkAcc = null; this.jukeboxUntil = 0; this.lastTick = 0; this.paused = false;
    this.mobSeen = new WeakMap(); this.armorIds = null; this.bowWas = 0; this.inWaterWas = false; this.chestOpen = null; this.sneakStep = -1; this.craftAt = 0; this.probeT = 0; try { if (typeof location !== 'undefined' && /[?&]audiofull\b/.test(location.search)) this.stagger = false; } catch {} this.foot = 0; this.hsWas = 0; this.footEvt = new WeakSet(); this.far = { n: 0, x: 0, y: 0, z: 0 };
  }
  start() {
    if (this.ctx) { try { this.ctx.resume?.(); } catch {} return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
    // every step on its own: one failure is logged and never silences the rest (Leif's Chrome lost a step once)
    const step = (name, f) => { try { f(); return true; } catch (e) { this.initErrors.push(name + ': ' + (e?.message || e)); try { globalThis.window?.__ewErr?.('audio', 'init ' + name + ': ' + (e?.message || e)); } catch {} console.error('audio init', name, e); return false; } };
    try { this.ctx = new AC(); } catch (e) { this.initErrors.push('context: ' + e.message); try { globalThis.window?.__ewErr?.('audio', 'init context: ' + e.message); } catch {} return; }
    const c = this.ctx, g = (v) => { const n = this.mk('gain'); n.gain.value = v; return n; };
    // the core graph: master <- soft clip <- brickwall limiter <- tape colour <- glue <- close leveler <- muffle (under water) <- buses
    const core = step('master', () => {
      this.master = g(this.vol * MAKEUP); this.master.connect(c.destination);
      this.limiter = this.mk('comp'); this.limiter.threshold.value = -1; this.limiter.knee.value = 0; this.limiter.ratio.value = 20; this.limiter.attack.value = 0.001; this.limiter.release.value = 0.05;   // a transparent brickwall: only rare peaks
      // a soft clip after the limiter: nothing ever goes past full scale, it rounds instead of cracking
      this.clip = this.mk('shaper'); const cv = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1, m = Math.abs(x); cv[i] = m <= 0.85 ? x : Math.sign(x) * (0.85 + 0.15 * Math.tanh((m - 0.85) / 0.15)); }   // linear (transparent) up to -1.4 dBFS, then a soft knee
      this.clip.curve = cv; this.clip.oversample = '2x';   // (until 2026-11-29 this line sat inside the comment above: the clip had no curve)
      this.limiter.connect(this.clip); this.clip.connect(this.master);
      this.comp = this.mk('comp'); this.comp.threshold.value = GLUE.threshold; this.comp.knee.value = GLUE.knee; this.comp.ratio.value = GLUE.ratio; this.comp.attack.value = GLUE.attack; this.comp.release.value = GLUE.release;   // the mix sum through the glue (GLUE)
      // the tape character (audio/tape.js): the close leveler before the glue, the tape colour after it; UI skips both
      this.tape = buildTape(this, (k) => this.mk(k), this.limiter); this.comp.connect(this.tape.in);
      const C = TAPE.close; this.close = this.mk('comp'); this.close.threshold.value = C.threshold; this.close.knee.value = C.knee; this.close.ratio.value = 1; this.close.attack.value = C.attack; this.close.release.value = C.release;
      this.head = g(Math.pow(10, -(HEADROOM_DB + compMakeupDb(GLUE.threshold, GLUE.knee, GLUE.ratio) + compMakeupDb(-1, 0, 20)) / 20));   // HEADROOM_DB
      this.close.connect(this.head); this.head.connect(this.comp); this.tape.set(this.tapeOn, this.tapeAmt, this.close);
      this.muffle = this.mk('filter'); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 20000; this.muffle.Q.value = 0.5; this.muffle.connect(this.close);
      // world sounds: player actions, world SFX, mobs; a gentle low shelf (+2.5 dB under 150 Hz) for weight (Leif: more bassy)
      this.sfxShelf = this.mk('filter'); this.sfxShelf.type = 'lowshelf'; this.sfxShelf.frequency.value = 150; this.sfxShelf.gain.value = 2.5; this.sfxShelf.connect(this.muffle);
      this.sfxBus = g(1); this.sfxBus.connect(this.sfxShelf);
      // close sounds (within ~4 blocks): proximity bass (+3.5 dB under 120 Hz) and less room (40 % of the reverb send)
      this.nearBus = this.mk('filter'); this.nearBus.type = 'lowshelf'; this.nearBus.frequency.value = 120; this.nearBus.gain.value = 3.5; this.nearBus.connect(this.sfxShelf);
      this.ambShelf = this.mk('filter'); this.ambShelf.type = 'lowshelf'; this.ambShelf.frequency.value = 140; this.ambShelf.gain.value = 2; this.ambShelf.connect(this.muffle);   // ambience with weight under 140 Hz (Leif: bassy)
      this.ambCut = this.mk('filter'); this.ambCut.type = 'peaking'; this.ambCut.frequency.value = 320; this.ambCut.Q.value = 0.8; this.ambCut.gain.value = -3.5; this.ambCut.connect(this.ambShelf);   // less low-mid mud in the beds (Leif 2026-11-29)
      this.ambBus = g(1); this.ambBus.connect(this.ambCut);             // ambience and weather; ducked gently under the foreground (duck())
      this.musicFade = g(1); this.musicFade.connect(this.close);
      this.musicBus = g(this.musicVol); this.musicBus.connect(this.musicFade);
      this.uiBus = g(1); this.uiBus.connect(this.limiter);             // UI: dry, unmuffled, no tape
    });
    if (!core) return;
    // reverb on world sounds: two convolvers crossfaded when the room changes, damping, pre-delay (optional)
    const verbOk = step('reverb', () => {
      this.verbSend = g(0.02); this.sfxBus.connect(this.verbSend); this.nearSend = g(0.3); this.nearBus.connect(this.nearSend); this.nearSend.connect(this.verbSend); this.ambBus.connect(this.verbSend);
      this.gA = g(1); this.gB = g(0); this.convA = this.mk('convolver'); this.convB = this.mk('convolver');
      this.verbSend.connect(this.gA); this.verbSend.connect(this.gB); this.gA.connect(this.convA); this.gB.connect(this.convB);
      this.damp = this.mk('filter'); this.damp.type = 'lowpass'; this.damp.frequency.value = 8000; this.damp.Q.value = 0;
      this.predelay = this.mk('delay'); this.predelay.delayTime.value = 0.01;
      this.wet = g(1); this.convA.connect(this.damp); this.convB.connect(this.damp); this.damp.connect(this.predelay); this.predelay.connect(this.wet); this.wet.connect(this.close);
      startRenderWorker();                                         // synth renders off the main thread (render.js)
      let ir = null; if (!asyncRenders()) try { ir = renderReverbIRBuffer(c, 2, 3.2, 0.65, 0.55); } catch {}
      this.convA.buffer = ir || makeIR(c, 0.5, 6000); this.convB.buffer = this.convA.buffer;
      this.musicSend = g(0.45); this.musicFade.connect(this.musicSend); this.musicSend.connect(this.verbSend);
    });
    // the far field: two convolvers crossfaded as the place changes (audio/echoes.js renders the impulse), into the
    // muffle so under water it is muffled too
    step('far', () => {
      this.farIn = g(1); this.sfxFar = g(FAR_BUS.sfx); this.sfxBus.connect(this.sfxFar); this.sfxFar.connect(this.farIn);
      this.nearFar = g(FAR_BUS.near); this.nearBus.connect(this.nearFar); this.nearFar.connect(this.farIn);
      // (round 7) each slot is the impulse cut in FAR_SEG pieces, piece k a convolver behind a k * FAR_SEG delay: the
      // same sum, but a new place sets one short piece per idle task. One 3-7 s buffer set in one go was the 110 ms
      // average (554 ms worst) 'idle.audio-farswap' task every ~3.4 s on Leif's M1 (v0.53.134); the setter's cost
      // grows with the impulse's length (ops-1 Chrome: 7 s 76-165 ms, 1 s 9-17 ms)
      this.fA = g(1); this.fB = g(0); this.farOut = g(1);
      this.farSegs = [[], []]; this.farSeg(0, 0); this.farSeg(1, 0); this.farA = this.farSegs[0][0].conv; this.farB = this.farSegs[1][0].conv;
      this.farIn.connect(this.fA); this.farIn.connect(this.fB); this.farOut.connect(this.muffle);
      this.farHits = new Array(FAR_RAYS.length).fill(null); this.farRay = 0; this.farKey = null; this.farSlot = false; this.farAt = -9;
    });
    if (!verbOk) { for (const k of ['verbSend', 'gA', 'gB', 'convA', 'convB', 'damp', 'predelay', 'wet', 'musicSend']) { try { this[k]?.disconnect?.(); } catch {} this[k] = null; } }   // all or nothing
    // the WASM voice mixer (audio/mixer.js, core/src/mixer.rs): when it comes up every sample voice plays in it
    // (~1000 heard at once, thousands tracked); until then, and wherever AudioWorklet or wasm is missing, the
    // node-per-voice path below plays them as before
    step('mixer', () => this.startMixer());
    step('noise', () => { this.bufs = { white: this.noiseBuf('white'), pink: this.noiseBuf('pink'), brown: this.noiseBuf('brown') }; this.noiseBuffer = this.bufs.white; });
    // Chrome starts a context suspended when it is made without a gesture (the last world loads behind the title):
    // resume it on the very first key, click or touch anywhere
    step('resume', () => {
      const d = globalThis.document; if (!d?.addEventListener || c.state === 'running') return;
      const go = () => { try { c.resume?.(); } catch {} if (c.state === 'running') for (const e of ['keydown', 'pointerdown', 'mousedown', 'touchstart']) d.removeEventListener(e, go, true); };
      for (const e of ['keydown', 'pointerdown', 'mousedown', 'touchstart']) d.addEventListener(e, go, true);
    });
    step('moments', () => this.moments.warm(this.game));   // audio/moments.js: rendered in the synth worker, small ones first
    step('watchdog', () => { const iv = setInterval(() => this.watchdog(), 1000); iv?.unref?.(); });
    // sounds load after the game: recordings and pre-rendered synth sounds wait until the world is playable, so a
    // phone on a slow link spends its first seconds on the game (Leif); the synth covers anything played before
    const whenPlayable = (f) => {
      if (typeof document === 'undefined') return f();   // node (tests, reels): no page to wait for
      let n = 0; const t = () => (this.game?.playing && (this.game.world?.chunks?.size || 0) > 20) || ++n > 120 ? setTimeout(f, 2000) : setTimeout(t, 1000); t();
    };
    step('samples', () => whenPlayable(() => { try { this.bank.init(); } catch (e) { this.initErrors.push('samples: ' + e.message); } }));
    step('synth', () => initAetherWasm().then((ok) => {
      if (!ok || !this.ctx) return;
      // no prerender (v0.50.0: it put seconds of synth into play); every catalogue sound renders on first use in
      // the synth worker (render.js) while its fallback plays
      step('reverb ir', () => { const put = (ir) => { if (ir && this.convA && !this.irKey) { this.convA.buffer = ir; this.convB.buffer = ir; } };
        if (!requestRender(this.ctx, { kind: 'ir', args: [2, 3.6, 0.66, 0.65] }, put)) put(renderReverbIRBuffer(this.ctx, 2, 3.6, 0.66, 0.65)); });
    }).catch((e) => { this.initErrors.push('synth: ' + (e?.message || e)); }));
    step('expose', () => { this.aether = { renderVoiceBuffer, renderBirdBuffer, renderSfxBuffer, renderReverbIRBuffer }; globalThis.__emberwildAudio = this; });
  }
  startMixer() {
    const c = this.ctx; if (!c || this.mixer || this.mixerStarting || !mixerWanted()) return;
    this.mixerStarting = true;
    const m = new WasmMixer(c);
    m.init().then((ok) => {
      this.mixerStarting = false;
      if (!ok || this.ctx !== c) {
        this.mixerFailed = m.failed || 'off'; this.mixerTries = (this.mixerTries || 0) + 1;
        if (m.failed && !/no AudioWorklet/.test(m.failed)) console.warn('[audio] wasm mixer unavailable, node voices:', m.failed);
        if (this.mixerTries === 1) { try { globalThis.window?.__ewErr?.('audio', 'wasm mixer: ' + this.mixerFailed); } catch {} }
        // (round 7) a load that failed (a 404 or a cut connection mid-publish, a processor error) is tried twice more;
        // a missing AudioWorklet (plain http) cannot change in this page. The node voices play meanwhile.
        if (this.ctx === c && m.failed && !/no AudioWorklet|\?mixer|core wasm has no mixer/.test(m.failed) && this.mixerTries <= 2) setTimeout(() => { if (!this.mixer) this.startMixer(); }, this.mixerTries * 15000);
        return;
      }
      // outputs: world, near, ambience, ui, music, send A (the room convolvers straight), send B (the probed room)
      m.connect([this.sfxBus, this.nearBus || this.sfxBus, this.ambBus, this.uiBus, this.musicBus, this.gA ? [this.gA, this.gB] : null, this.verbSend]);
      this.mixer = m; this.mixBus = new Map([[this.sfxBus, 0], [this.nearBus, 1], [this.ambBus, 2], [this.uiBus, 3], [this.musicBus, 4]]);
      // the emitters at the mixer's scale: many more loops and one-shots heard, the rest still virtual
      Object.assign(EMIT_LIMITS, { LOOPS: 48, SHOTS: 192, STARTS: 12 });
    }).catch((e) => { this.mixerStarting = false; this.mixerFailed = String(e?.message || e); });
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v * MAKEUP; }
  // Options "Tape character" (settings.tape, on by default) and its amount (settings.tapeAmt, 0..1): audio/tape.js
  setTape(on, amt) { this.tapeOn = on !== false; if (typeof amt === 'number') this.tapeAmt = amt; return this.tape?.set(this.tapeOn, this.tapeAmt, this.close); }
  // Options "Big Reverb" (settings.reverb, on by default; Leif 11-28: "make it so that i can remove the huge reverb. i love the
  // huge reverb and you must use it but i want to hear the dry soudns too"): off silences the room, far-field and music sends, dry stays
  setReverb(on) {
    this.reverbOn = on !== false; if (!this.ctx) return; const t = this.now(), k = this.reverbOn ? 1 : 0;
    this.wet?.gain.setTargetAtTime(k, t, 0.15); this.musicSend?.gain.setTargetAtTime(0.45 * k, t, 0.15);
    this.farOut?.gain.setTargetAtTime((this.underWater ? 0.35 : 1) * k, t, 0.15);
  }
  setMusic(v) { this.musicVol = v; if (this.musicBus) this.musicBus.gain.value = v; }
  now() { return this.ctx ? this.ctx.currentTime : 0; }
  buf(k) { return this.bufs[k] || this.bufs.white; }
  impulse(sec) {
    const sr = this.ctx.sampleRate, n = Math.floor(sr * sec), b = this.ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (R() * 2 - 1) * Math.pow(1 - i / n, 2.8);
      for (const [ms, a] of [[17, 0.5], [31, 0.35], [53, 0.3], [79, 0.22]]) { const i = Math.floor(sr * (ms + ch * 3) / 1000); if (i < n) d[i] += a; }   // early reflections
    }
    return b;
  }
  noiseBuf(kind) {
    const sr = this.ctx.sampleRate, n = sr * 2, b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, last = 0, peak = 0;
    for (let i = 0; i < n; i++) {
      const w = R() * 2 - 1;
      if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = b0 + b1 + b2 + w * 0.1848; }
      else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last; }
      else d[i] = w;
      if (Math.abs(d[i]) > peak) peak = Math.abs(d[i]);
    }
    if (peak > 0) for (let i = 0; i < n; i++) d[i] /= peak;
    return b;
  }

  // ---------------------------------------------------------------- node budget
  mk(kind) {
    const c = this.ctx; this.made++;
    switch (kind) {
      case 'gain': return c.createGain();
      case 'filter': return c.createBiquadFilter();
      case 'osc': return c.createOscillator();
      case 'src': return c.createBufferSource();
      case 'panner': return c.createPanner();
      case 'comp': return c.createDynamicsCompressor();
      case 'convolver': return c.createConvolver();
      case 'delay': return c.createDelay(0.5);
      case 'shaper': return c.createWaveShaper();
    }
    throw new Error('node kind ' + kind);
  }
  total() { return FIXED + this.bedN + this.liveN; }
  prune(now) {
    const l = this.live; let j = 0;
    for (let i = 0; i < l.length; i++) { const e = l[i]; if (e.end < now) { this.liveN -= e.n; if (e.m) this.musicN -= e.n; } else l[j++] = e; }
    l.length = j;
  }
  take(v, n, end) {
    if (v.chainN) n += v.chainN;                     // a mixer voice's chain comes with its first synth part
    if (this.total() + n > CAPS[v.prio]) return false;
    if (v.music && this.musicN + n > MUSIC_CAP) return false;
    if (v.chainN) n -= v.chainN;                     // (chainOf counts its own nodes)
    this.live.push({ end: end + 0.05, n, m: v.music }); this.liveN += n; if (v.music) this.musicN += n;
    if (end > v.end) v.end = end;
    const t = this.total(); if (t > this.peak) this.peak = t;
    return true;
  }
  bedAlloc(n) { if (this.total() + n > BED_CAP) return false; this.bedN += n; return true; }
  bedFree(n) { this.bedN = Math.max(0, this.bedN - n); }
  liveNodes() { if (this.ctx) this.prune(this.ctx.currentTime); return this.total(); }

  // ---------------------------------------------------------------- space
  dist(p) { const L = this.L, dx = p.x - L.x, dy = p.y - L.y, dz = p.z - L.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }   // (not Math.hypot: it allocates on every call in V8; round 5)
  att(p, maxD = 32, d = this.dist(p)) { return (1 / Math.sqrt(1 + d * d / 36)) * (1 - Math.pow(Math.min(1, d / maxD), 3)); }
  setupPanner(p) { p.panningModel = 'equalpower'; p.distanceModel = 'linear'; p.refDistance = 1; p.maxDistance = 10000; p.rolloffFactor = 0; }
  setPos(p, pos, tc) {
    if (p.positionX) {
      if (tc) { const t = this.ctx.currentTime; p.positionX.setTargetAtTime(pos.x, t, tc); p.positionY.setTargetAtTime(pos.y, t, tc); p.positionZ.setTargetAtTime(pos.z, t, tc); }
      else { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    } else p.setPosition?.(pos.x, pos.y, pos.z);
  }
  updateListener(game) {
    const p = game.player; if (!p?.pos) return;
    const L = this.L; L.x = p.pos.x; L.y = p.pos.y + (p.eye || 1.6); L.z = p.pos.z;
    const yaw = p.yaw || 0, pitch = p.pitch || 0, fx = -Math.sin(yaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = -Math.cos(yaw) * Math.cos(pitch);
    const l = this.ctx.listener, t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(L.x, t, 0.02); l.positionY.setTargetAtTime(L.y, t, 0.02); l.positionZ.setTargetAtTime(L.z, t, 0.02);
      l.forwardX.setTargetAtTime(fx, t, 0.02); l.forwardY.setTargetAtTime(fy, t, 0.02); l.forwardZ.setTargetAtTime(fz, t, 0.02);
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else { l.setPosition?.(L.x, L.y, L.z); l.setOrientation?.(fx, fy, fz, 0, 1, 0); }
    if (this.mixer?.ready) { const v = p.vel || {}; this.mixer.listener(L.x, L.y, L.z, fx, fy, fz, (v.x || 0) * 20, (v.y || 0) * 20, (v.z || 0) * 20); }   // velocity in blocks/s (Doppler)
  }
  setEnv({ cave = 0, under = false }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime; this.underWater = under;
    this.muffle?.frequency.setTargetAtTime(under ? 560 : 20000, t, 0.15);
  }
  // under water the muffled world breathes: the lowpass swings slowly (420..700 Hz) with the pressure hum (no extra nodes)
  underTick() {
    if (!this.underWater || !this.muffle) return;
    const t = this.ctx.currentTime; if (t - (this.underAt || 0) < 0.25) return; this.underAt = t;
    this.muffle.frequency.setTargetAtTime(560 + 140 * Math.sin(t * 0.9) + 40 * Math.sin(t * 2.3), t, 0.3);
  }

  // ---------------------------------------------------------------- voices and primitives
  // a voice is one sound: its start time, gain, destination (bus, or a panner/air filter chain for positions)
  voice(prio, pos, maxD = 32, vol = 1, bus = 'sfx', o = {}) {
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') return null;   // a frozen clock: nothing would play, and nothing would ever be freed
    const now = this.ctx.currentTime; this.prune(now);
    let g = Math.min(vol, o.loud === true ? 1 : o.loud > 0 ? o.loud : 0.6) * (BUS[bus] ?? 1), d = 0, att = 1;   // loud: true (up to 1) or a ceiling (an explosion)
    if (pos) { d = this.dist(pos); if (!(d <= maxD)) return null; att = this.att(pos, maxD, d); g *= att; if (g < 0.003) return null; }
    // the propagation engine (audio/propagation.js): walls hide and darken the sound, a door lets it round (the voice
    // is then heard from the door); the player's own sounds and the UI never go through walls
    let occLp = 0;
    if (pos && bus !== 'player' && bus !== 'ui' && o.trace !== false && d > 1.5) {
      const pr = this.prop.at(pos, d);
      if (pr) { g *= pr.gain; if (g < 0.003) return null; if (pr.lp < 15000) occLp = pr.lp; if (pr.via) pos = pr.via; }
    }
    const air = !!(pos && ((o.air && d > 12) || occLp)), wet = !!(o.wet > 0.01 && this.gA), big = o.big > 0.05 && this.farIn ? o.big : 0, chain = (pos ? 1 : 0) + (air ? 1 : 0) + (wet ? 1 : 0) + (big ? 1 : 0);
    const music = bus === 'music', mix = this.mixer?.ready;
    // the node budget holds for node voices; with the mixer a voice's samples cost no nodes (its synth parts still
    // do: take() checks them, chain included, when they are made)
    if (!mix && (this.total() + chain + 2 > CAPS[prio] - (bus === 'amb' ? 4 : 0) || (music && this.musicN + chain + 2 > MUSIC_CAP))) { this.drops++; (this.dropBy ||= {})[bus + prio] = ((this.dropBy ||= {})[bus + prio] || 0) + 1; return null; }
    if ((bus === 'player' || bus === 'sfx' || bus === 'mob') && (!pos || d < 10) && prio >= 1) this.duck(now + 0.45);   // the beds dip under the foreground (duckTick)
    const v = { t: Math.max(now + 0.005, o.at || 0) + (o.delay || 0), g, prio, music, end: now, dest: (BUS_NODE[bus] || 'sfxBus') === 'sfxBus' && (!pos || d < 4) && this.nearBus ? this.nearBus : this[BUS_NODE[bus] || 'sfxBus'], pe: null, d, bus, occLp };
    if (mix && !big) {             // a big sound keeps its node chain: its own send into the far field
      // the node chain (panner, air, room send) only if a synth part asks for v.dest; a caller setting v.dest
      // (a song's own gain) keeps the voice on nodes
      const A = this, bus0 = v.dest; Object.assign(v, { mix: true, pos, att, maxD, air: !!(pos && o.air), wet: wet ? o.wet : 0, chainN: chain, bus0, _dest: chain ? null : bus0 });
      Object.defineProperty(v, 'dest', { configurable: true, enumerable: true, get() { if (!this._dest) A.chainOf(this, o.wet); return this._dest; }, set(x) { this._dest = x; this.custom = true; } });
      return v;
    }
    if (chain) {
      v.pe = { end: now + 30, n: chain, m: music }; this.live.push(v.pe); this.liveN += chain; if (music) this.musicN += chain;
      let out = v.dest;
      if (pos) { const p = this.mk('panner'); this.setupPanner(p); this.setPos(p, pos); p.connect(out); out = p; }
      if (air) { const lp = this.mk('filter'); lp.type = 'lowpass'; lp.frequency.value = Math.min(occLp || 20000, Math.max(400, d > 12 ? 16000 / (1 + (d - 12) / 12) : 20000)); lp.connect(out); out = lp; }
      if (wet) { const wg = this.mk('gain'); wg.gain.value = o.wet; out.connect(wg); wg.connect(this.gA); wg.connect(this.gB); }   // the emitter's own room
      if (big) { const bg = this.mk('gain'); bg.gain.value = big; out.connect(bg); bg.connect(this.farIn); v.big = big; }   // a loud sound blooms into the place (echoes.js)
      v.dest = out;
    }
    return v;
  }
  // a mixer voice's node chain, built when a synth part (osc, noise, ring, seq) first plays into it
  chainOf(v, wetAmt) {
    const now = this.ctx.currentTime, d = v.d, air = !!((v.air && d > 12) || v.occLp), wet = v.wet > 0.01 && this.gA, n = (v.pos ? 1 : 0) + (air ? 1 : 0) + (wet ? 1 : 0);
    let out = v.bus0;
    if (n) {
      v.pe = { end: now + 30, n, m: v.music }; this.live.push(v.pe); this.liveN += n; if (v.music) this.musicN += n;
      if (v.pos) { const p = this.mk('panner'); this.setupPanner(p); this.setPos(p, v.pos); p.connect(out); out = p; }
      if (air) { const lp = this.mk('filter'); lp.type = 'lowpass'; lp.frequency.value = Math.min(v.occLp || 20000, Math.max(400, d > 12 ? 16000 / (1 + (d - 12) / 12) : 20000)); lp.connect(out); out = lp; }
      if (wet) { const wg = this.mk('gain'); wg.gain.value = wetAmt ?? v.wet; out.connect(wg); wg.connect(this.gA); wg.connect(this.gB); }
    }
    v._dest = out; v.chainN = 0;
  }
  // a recorded or rendered buffer as a mixer voice: the same gain, rate, filter, place, air and room as the node
  // path, but the mixer keeps the distance, pan, air and Doppler up to date while it plays
  mixSample(v, t, buf, s) {
    const m = this.mixer, bus = this.mixBus.get(v.bus0); if (bus === undefined) return false;
    const params = [[MP.bus, bus], [MP.gain, (s.g ?? 1) * v.g / (v.att || 1)], [MP.rate, s.rate || 1]];
    const lp = v.occLp ? Math.min(v.occLp, s.lp || 20000) : s.lp;                             // the wall's low-pass (propagation.js) and the caller's, as one
    if (lp) params.push([MP.lp, lp]); else if (s.hp) params.push([MP.hp, s.hp]);              // one filter, as the node path
    let flags = 0;
    if (v.pos) { flags |= MF.pos | (v.air ? MF.air : 0); params.push([MP.x, v.pos.x], [MP.y, v.pos.y], [MP.z, v.pos.z], [MP.maxD, v.maxD || 32]); }
    if (v.wet) params.push([MP.sendA, v.wet]);
    const vid = m.play(buf, { prio: v.prio, flags, at: t, params }); if (!vid) return false;
    const end = t + (buf.duration || buf.length / (buf.sampleRate || 48000)) / (s.rate || 1) + 0.02; if (end > v.end) v.end = end;
    this.mixN = (this.mixN || 0) + 1;
    return true;
  }
  done(v) { if (v?.pe) v.pe.end = Math.max(v.end, this.ctx.currentTime) + 0.05; }
  env(p, t, att, peak, dur, hold) {
    p.setValueAtTime(0.0001, t);
    p.linearRampToValueAtTime(Math.max(0.0002, peak), t + att);
    if (hold) p.linearRampToValueAtTime(Math.max(0.0002, peak * 0.75), t + att + (dur - att) * 0.6);
    p.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  // oscillator: f, to, mid [f, frac], dur, w, g, att, env ('perc'|'hold'), form [[F,Q]], formTo, vib [rate, Hz], am [rate, depth], lp
  osc(v, t, s) {
    const dur = Math.max(0.02, s.dur || 0.1), att = Math.min(s.att ?? 0.005, dur * 0.5), nf = s.form ? s.form.length : 0;
    const n = 2 + nf + (s.vib ? 2 : 0) + (s.am ? 3 : 0) + (s.lp && !nf ? 1 : 0), end = t + dur + 0.03;
    if (!this.take(v, n, end)) return false;
    const o = this.mk('osc'); o.type = s.w || 'sine';
    const fr = o.frequency; fr.setValueAtTime(clampF(s.f), t);
    if (s.mid) fr.exponentialRampToValueAtTime(clampF(s.mid[0]), t + dur * s.mid[1]);
    if (s.to) fr.exponentialRampToValueAtTime(clampF(s.to), t + dur);
    const g = this.mk('gain'), hold = s.env ? s.env === 'hold' : s.k === 'v' && dur > 0.2;
    this.env(g.gain, t, att, (s.g ?? 0.3) * v.g * (nf ? 2.2 : 1), dur, hold);
    let src = o;
    if (s.am) {
      const ag = this.mk('gain'), lfo = this.mk('osc'), lg = this.mk('gain');
      ag.gain.value = 1 - s.am[1] / 2; lfo.frequency.value = s.am[0]; lg.gain.value = s.am[1] / 2;
      lfo.connect(lg); lg.connect(ag.gain); o.connect(ag); src = ag; lfo.start(t); lfo.stop(end);
    }
    if (s.vib) { const lfo = this.mk('osc'), lg = this.mk('gain'); lfo.frequency.value = s.vib[0]; lg.gain.value = s.vib[1]; lfo.connect(lg); lg.connect(fr); lfo.start(t); lfo.stop(end); }
    if (nf) for (let i = 0; i < nf; i++) {
      const bp = this.mk('filter'); bp.type = 'bandpass'; bp.frequency.setValueAtTime(clampF(s.form[i][0]), t); bp.Q.value = s.form[i][1];
      if (s.formTo?.[i]) bp.frequency.linearRampToValueAtTime(clampF(s.formTo[i][0]), t + dur);
      src.connect(bp); bp.connect(g);
    }
    else if (s.lp) { const lp = this.mk('filter'); lp.type = 'lowpass'; lp.frequency.value = s.lp; src.connect(lp); lp.connect(g); }
    else src.connect(g);
    g.connect(v.dest); o.start(t); o.stop(end);
    return true;
  }
  // noise: type, f, q, dur, buf, grains, gap, to (filter sweep), g, att, rate, am, hold
  noise(v, t, s) {
    const grains = s.grains > 1 ? s.grains | 0 : 1, gap = s.gap || 0.03;
    const dur = Math.max(0.015, grains > 1 ? Math.max(s.dur || 0, grains * gap * 1.2 + 0.03) : s.dur || 0.1), att = Math.min(s.att ?? 0.003, dur * 0.5);
    const n = 3 + (s.am ? 3 : 0), end = t + dur + 0.03;
    if (!this.take(v, n, end)) return false;
    const src = this.mk('src'); src.buffer = this.buf(s.buf); src.playbackRate.value = s.rate || 1; if (dur > 0.4) src.loop = true;
    const f = this.mk('filter'), type = s.type || 'bandpass', q = s.q ?? 1;
    f.type = type; f.frequency.setValueAtTime(clampF(s.f || 1000), t); f.Q.value = q;
    if (s.to) f.frequency.exponentialRampToValueAtTime(clampF(s.to), t + dur);
    const g = this.mk('gain'), peak = (s.g ?? 0.3) * v.g * (type === 'bandpass' ? 1 + q * 0.35 : 1);
    if (grains > 1) {
      const p = g.gain; p.setValueAtTime(0.0001, t); let tk = t;
      for (let k = 0; k < grains; k++) {
        p.setValueAtTime(0.0001, tk); p.linearRampToValueAtTime(peak * (0.45 + R() * 0.55), tk + 0.003); p.exponentialRampToValueAtTime(0.0001, tk + gap * 0.7);
        tk += gap * (0.8 + R() * 0.4);
      }
    } else this.env(g.gain, t, att, peak, dur, !!s.hold);
    let out = f;
    if (s.am) {
      const ag = this.mk('gain'), lfo = this.mk('osc'), lg = this.mk('gain');
      ag.gain.value = 1 - s.am[1] / 2; lfo.frequency.value = s.am[0]; lg.gain.value = s.am[1] / 2;
      lfo.connect(lg); lg.connect(ag.gain); f.connect(ag); out = ag; lfo.start(t); lfo.stop(end);
    }
    src.connect(f); out.connect(g); g.connect(v.dest);
    src.start(t, R() * 1.4, dur + 0.05); src.stop(end);
    return true;
  }
  // ring: inharmonic sine partials (bells, metal, glass, crystal); the low pair rings longer
  ring(v, t, s) {
    const r = s.ratios || [1], lo = Math.min(2, r.length), dur = Math.max(0.05, s.dur || 0.5), n = r.length + (r.length > lo ? 2 : 1), end = t + dur + 0.05;
    if (!this.take(v, n, end)) return false;
    const peak = (s.g ?? 0.2) * v.g / Math.sqrt(r.length);
    const g1 = this.mk('gain'); this.env(g1.gain, t, 0.002, peak, dur, false); g1.connect(v.dest);
    let g2 = null; if (r.length > lo) { g2 = this.mk('gain'); this.env(g2.gain, t, 0.002, peak * 0.7, Math.max(0.04, dur * 0.45), false); g2.connect(v.dest); }
    for (let i = 0; i < r.length; i++) { const o = this.mk('osc'); o.type = 'sine'; o.frequency.value = clampF(s.f * r[i]); o.connect(i < lo ? g1 : g2); o.start(t); o.stop(end); }
    return true;
  }
  // sample: a recorded buffer through an optional filter (src + gain [+ filter])
  sample(v, t, buf, s = {}) {
    if (!buf) return false;
    if (v.mix && !v.custom && this.mixer?.ready && this.mixSample(v, t, buf, s)) return true;
    const rate = s.rate || 1, dur = (buf.duration || buf.length / (buf.sampleRate || 48000)) / rate, n = 2 + (s.lp || s.hp ? 1 : 0), end = t + dur + 0.02;
    if (!this.take(v, n, end)) return false;
    const src = this.mk('src'), g = this.mk('gain'); src.buffer = buf; src.playbackRate.value = rate; g.gain.value = (s.g ?? 1) * v.g;
    if (s.lp || s.hp) { const f = this.mk('filter'); f.type = s.lp ? 'lowpass' : 'highpass'; f.frequency.value = s.lp || s.hp; f.Q.value = 0; src.connect(f); f.connect(g); } else src.connect(g);
    g.connect(v.dest); src.start(t); src.stop(end);
    return true;
  }
  // seq: one oscillator playing a run of short notes [dt, f0, f1, dur, gain] (birds, crickets, frogs, drips)
  seq(v, t, s) {
    const notes = s.notes; if (!notes?.length) return false;
    const last = notes[notes.length - 1], end = t + last[0] + last[3] + 0.05, n = 2 + (s.vib ? 2 : 0) + (s.form ? 1 : 0);
    if (!this.take(v, n, end)) return false;
    const o = this.mk('osc'), g = this.mk('gain'), fr = o.frequency, p = g.gain, peak = (s.g ?? 0.2) * v.g;
    o.type = s.w || 'sine'; fr.setValueAtTime(clampF(notes[0][1]), t); p.setValueAtTime(0.0001, t);
    let prev = t;
    for (const [dt, f0, f1, d, gr] of notes) {
      const tn = Math.max(prev + 0.002, t + dt), a = Math.min(0.012, d * 0.3);
      fr.setValueAtTime(clampF(f0), tn); fr.exponentialRampToValueAtTime(clampF(f1), tn + d);
      p.setValueAtTime(0.0001, tn); p.linearRampToValueAtTime(Math.max(0.0002, peak * (gr ?? 1)), tn + a); p.exponentialRampToValueAtTime(0.0001, tn + d);
      prev = tn + d;
    }
    if (s.vib) { const lfo = this.mk('osc'), lg = this.mk('gain'); lfo.frequency.value = s.vib[0]; lg.gain.value = s.vib[1]; lfo.connect(lg); lg.connect(fr); lfo.start(t); lfo.stop(end); }
    if (s.form) { const bp = this.mk('filter'); bp.type = 'bandpass'; bp.frequency.value = s.form[0]; bp.Q.value = s.form[1]; o.connect(bp); bp.connect(g); } else o.connect(g);
    g.connect(v.dest); o.start(t); o.stop(end);
    return true;
  }

  // ---------------------------------------------------------------- scheduler (music and delayed sounds)
  later(t, fn, tag) { this.queue.push({ t, fn, tag }); }
  cancel(tag) { this.queue = this.queue.filter(q => q.tag !== tag); }
  pump() {
    if (!this.ctx || !this.queue.length) return;
    const now = this.ctx.currentTime, q = this.queue; let j = 0;
    const run = [];
    for (let i = 0; i < q.length; i++) { if (q[i].t - now < 0.3) run.push(q[i]); else q[j++] = q[i]; }
    q.length = j;
    for (const e of run) try { e.fn(Math.max(e.t, now + 0.01)); } catch (err) { console.error(err); }
  }

  // ---------------------------------------------------------------- game API (kept compatible)
  tone(t, freq, dur, vol, type = 'sine', slide = 0, dest) {
    if (!this.ctx) return;
    if (dest !== this.musicBus && type === 'sine') {          // a bare sine for an effect (the magic aura): a designed sound in its place
      const now = this.ctx.currentTime; if (now < (this.toneAt || 0)) return; this.toneAt = now + 45;   // rare: a chord every few seconds read as a constant tone
      if (this.playCatalog(freq < 120 ? 'heav_void_halo' : 'heav_432', { vol: Math.min(0.06, vol * 8), prio: 0, bus: 'amb', lp: 2500 })) return;
      return;
    }
    const music = dest === this.musicBus, now = this.ctx.currentTime;
    if (music) this.jukeboxUntil = Math.max(this.jukeboxUntil, t + dur + 4);     // a jukebox is playing: the score waits
    if (t - now > 0.25) { this.later(t, (tt) => this.tone(tt, freq, dur, vol, type, slide, dest), music ? 'jukebox' : null); return; }   // notes far ahead wait in the scheduler
    const v = this.voice(1, null, 0, 1, music ? 'music' : 'sfx'); if (!v) return;
    if (dest && !music) v.dest = dest;
    this.osc(v, Math.max(t, v.t), { f: freq, to: slide ? freq * slide : 0, dur, w: type, g: vol, att: 0.005, env: 'perc' });
    this.done(v);
  }
  material(kind, vol, pitch) { if (this.ctx) materialSound(this, familyOfSound(kind), 'dig', { vol, pitch }); }
  // blocks: the family comes from the actual block when we can find it (mining target, the block just set,
  // the block under the player), else from the sound kind the caller passed
  step(kind) {
    if (!this.ctx) return;
    const g = this.game, p = g?.player;
    let fam = familyOfSound(kind), feel = null, speed = 'walk';
    if (p?.pos && g.world) {
      const w = g.world, top = w.get(p.pos.x, p.pos.y + 0.05, p.pos.z), under = w.get(p.pos.x, p.pos.y - 0.2, p.pos.z);
      const dt = top > 0 ? BLOCKS[top] : null, du = under > 0 ? BLOCKS[under] : null;
      if (dt && /carpet|snow_layer|powder_snow/.test(dt.name)) { fam = familyOf(dt); feel = feelOf(dt, du); }
      else if (du && du.sound === kind) { fam = familyOf(du); feel = feelOf(du); }
      speed = p.sneak ? 'sneak' : p.sprint ? 'sprint' : 'walk';
      if (p.fallStart != null) { const h = p.fallStart - p.pos.y; if (h > 1.2) { this.land(fam, h, feel); this.mute('place'); return; } }
    }
    this.footStep(fam, { speed }, feel);
  }
  // the player's feet: left and right alternate, a little to each side and each its own pitch
  feetPos(side) {
    const p = this.game?.player; if (!p?.pos) return null;
    const yaw = p.yaw || 0, rx = Math.cos(yaw), rz = -Math.sin(yaw);
    return { x: p.pos.x + rx * side * 0.22, y: p.pos.y + 0.05, z: p.pos.z + rz * side * 0.22 };
  }
  // every step, jump, landing, strafe, pivot, stop, step-up and climb is modelled per foot and per block (footwork.js)
  footStep(fam, o = {}, feel = null) { this.footwork.step(fam, feel, o); }
  land(fam, h, feel = null) { this.footwork.land(fam, feel, h); }
  dig(kind) { if (this.ctx) { const r = this.blockAt(this.game?.mining, kind); materialSound(this, r.fam, 'dig', { pos: r.pos, bus: 'player' }); } }
  brk(kind) {
    if (!this.ctx) return;
    const xp = this.game?._xpAt, at = xp ? { x: Math.floor(xp[0]), y: Math.floor(xp[1]), z: Math.floor(xp[2]) } : this.game?.mining;
    const r = this.blockAt(at, kind); materialSound(this, r.fam, 'break', { pos: r.pos, bus: 'player' });
  }
  place(kind) {
    if (!this.ctx || this.muted.place) return;
    const s = this.lastSet, d = s && s.b > 0 ? BLOCKS[s.b] : null;
    if (d && d.sound === kind) return materialSound(this, familyOf(d), 'place', { pos: { x: s.x + 0.5, y: s.y + 0.5, z: s.z + 0.5 }, bus: 'player' });
    const held = this.game?.player?.held?.(), hd = held && BLOCKS[held.id];
    materialSound(this, hd && hd.sound === kind ? familyOf(hd) : familyOfSound(kind), 'place', { bus: 'player' });
  }
  blockAt(at, kind) {
    const w = this.game?.world;
    if (at && w) { const id = w.get(at.x, at.y, at.z), d = id > 0 ? BLOCKS[id] : null; if (d && (!kind || d.sound === kind)) return { fam: familyOf(d), pos: { x: at.x + 0.5, y: at.y + 0.5, z: at.z + 0.5 } }; }
    return { fam: familyOfSound(kind), pos: null };
  }
  play(name, pos) {
    if (!this.ctx || this.muted[name]) return;
    const o = { pos: pos && typeof pos === 'object' ? (Array.isArray(pos) ? { x: pos[0], y: pos[1], z: pos[2] } : pos) : null };
    switch (name) {
      case 'hurt': case 'enchant': case 'explode': return this.defer(name, o);
      case 'xp': o.size = this.xpSize ?? 1; this.xpSize = null; break;
      case 'level': o.size = this.game?.player?.level; break;
      case 'door': { const s = this.lastSet, d = s && BLOCKS[s.b]; if (d && (d.door || d.trapdoor || d.gate)) { o.def = d; o.pos = { x: s.x + 0.5, y: s.y + 0.5, z: s.z + 0.5 }; } break; }
      case 'chest': if (this.chestAt) { Object.assign(o, this.chestAt); this.chestOpen = this.chestAt; this.chestAt = null; } break;
      case 'eat': case 'swim': case 'gulp': o.drink = this.drinking(); o.food = this.foodKind(); break;
      case 'kiln': o.pos = null; break;
      default: if (name.startsWith('equip_') && !SAMPLED[name]) { o.material = name.slice(6) === 'leather' ? 'cloth' : name.slice(6); return this.sfx('equip', o); }
    }
    this.sfx(name, o);
  }
  // a note-block style instrument: inst in NOTE_INSTRUMENTS, pitch 0..24, pos {x,y,z} (optional)
  note(inst, pitch, pos) { if (this.ctx) playNote(this, inst, pitch, pos); }
  sfx(name, o = {}) {
    const F = FOLEY_SFX[name]; if (F) { if (foleyPlay(this, F.model, { pos: o.pos, vol: F.vol, rate: o.rate })) return; }
    this.sfxOther(name, o);
  }
  sfxOther(name, o = {}) { if (this.ctx && MOMENTS[name] && this.moments.play(name, o)) return; if (this.ctx && !this.catalogSfx(name, o) && !this.aetherSfx(name, o) && !this.sampled(name, o) && SFX[name]) SFX[name](this, o); }
  // the Aetherplant catalogue (catalog.js): one rendered buffer per play (2 nodes); false when it cannot render
  playCatalog(ids, o = {}) {
    if (!this.ctx) return false;
    const list = Array.isArray(ids) ? ids : [ids], id = list[(Math.random() * list.length) | 0];
    const buf = catalogBuffer(this.ctx, id); if (!buf) return false;
    const v = this.voice(o.prio ?? 2, o.pos, o.maxD || 48, o.vol ?? 0.3, o.bus || 'sfx', { air: o.air, wet: o.wet, big: o.pos ? o.big : 0 }); if (!v) return true;
    const lp = o.lp || (/^heav_|chime|celesta|beacon/.test(id) ? 3200 : 0);    // bells and chimes: no high partials (they read as a laser whine)
    this.sample(v, v.t, buf, { rate: (o.rate || 1) * (0.97 + Math.random() * 0.06), g: 1, lp }); this.done(v);
    return true;
  }
  catalogSfx(name, o) { const ids = CATALOG_FOR_PLAY[name]; return !!ids && this.playCatalog(ids, { pos: o.pos, big: BIG[name], vol: /^(bow|bowdraw|arrowhit|shield|crit)$/.test(name) ? 0.26 : 0.3 }); }
  // a few rendered variants per Aetherplant effect, cached; false when the WASM synth is not there
  aetherSfx(name, o) {
    const key = AETHER_SFX[name]; if (!key) return false;
    if (!hasWasmSynth()) return false;
    const buf = pooled(this.ctx, { kind: 'sfx', key }, 3, (k) => renderSfxBuffer(this.ctx, key, 101 + k * 7919)); if (!buf) return false;   // rendered in the synth worker
    const v = this.voice(2, o.pos, 48, 0.32, 'sfx'); if (!v) return true;
    this.sample(v, v.t, buf, { rate: 0.97 + Math.random() * 0.06, g: 1 }); this.done(v);
    return true;
  }
  // a recorded sample for this sound when one fits and has loaded; true when it handled the sound
  sampled(name, o = {}) {
    const f = SAMPLED[name]; if (!f) return false;
    const e = f(o); if (!e.l.every(([n]) => this.bank.has(n))) return false;
    const pos = e.bus === 'ui' ? null : o.pos;
    const v = this.voice(2, pos, e.maxD || 32, e.v, e.bus || (name === 'thunder' ? 'amb' : 'sfx'), { loud: e.loud, air: e.air, big: pos ? (e.big ?? BIG[name] ?? 0) : 0, delay: o.delay || (e.air && o.pos ? Math.min(3, this.dist(o.pos) / 343) : 0) });
    if (v) { this.bank.layers(v, e.l, { lp: e.lp }); this.done(v); }
    return true;
  }
  // what is being eaten, by its name: crunchy, soft, meat, soup or drink
  foodKind() {
    const h = this.game?.player?.held?.(), n = (h && ITEMS[h.id]?.name) || '';
    return DRINKS.test(n) ? 'drink' : /stew|soup|broth|porridge/.test(n) ? 'soup' : /beef|pork|meat|chicken|mutton|rabbit|steak|fish|fin$|cod|salmon|venison|cinder_pork/.test(n) ? 'meat'
      : /bread|cake|pie|potato|bun|loaf|dumpling|honey/.test(n) ? 'soft' : 'crunchy';
  }
  drinking() { const h = this.game?.player?.held?.(), d = h && ITEMS[h.id]; return !!(d && DRINKS.test(d.name)); }
  mute(name) { this.muted[name] = true; if (!this.muteQ) { this.muteQ = true; microtask(() => { this.muted = {}; this.muteQ = false; }); } }
  defer(name, o) { this.deferred.push([name, o]); if (!this.flushQ) { this.flushQ = true; microtask(() => this.flush()); } }
  flush() {
    this.flushQ = false;
    const list = this.deferred; this.deferred = [];
    for (const [name, o] of list) {
      if (name === 'hurt') { o.size = this.hurtAmt ?? 3; this.sfx('hurt', o); }
      else if (name === 'enchant') { if (!this.anvilJust) this.sfx('enchant', o); }
      else if (name === 'explode') {
        const a = this.brkAcc;
        o.pos = o.pos || this.explodeAt || (a && a.n ? { x: a.sx / a.n, y: a.sy / a.n, z: a.sz / a.n } : null);
        o.size = this.explodeR || 3; o.dist = o.pos ? this.dist(o.pos) : 4; blast(this, o);   // the layered blast (sfx.js), TNT and creepers alike
      }
    }
    this.hurtAmt = null; this.anvilJust = false; this.explodeAt = null; this.explodeR = null; this.brkAcc = null;
  }
  mob(type, kind = 'idle', dist = 4) {
    if (!this.ctx) return;
    const e = this.findMob(type, kind, dist), def = e?.def || {};
    const folk = def.folk || /folk|villager|wayfarer/.test(type);
    if (kind === 'idle' && folk && !this.folk.idleAllowed(e, this.now())) return;   // far fewer 'hm's (audio/folk.js)
    const voice = voiceFor(type, e?.def), pos = e ? { x: e.pos.x, y: e.pos.y + (e.h || 1) * 0.75, z: e.pos.z } : null;
    let vol = kind === 'idle' ? 0.24 : 0.28;
    if (!pos) { if (dist > 40) return; vol *= 1 / Math.sqrt(1 + dist * dist / 36); }
    const baby = e?.age < 0 ? 1.35 : 1;
    // a villager: ONE voice, its own throat, never over itself (audio/folk.js say; Leif 2026-11-30)
    if (folk && this.folk.say(e, kind, pos, vol * 1.1, mobSample(type), baby)) return;
    if (e?.def?.hostile && this.horror.fear > 0.2) this.horror.dreadLayer(pos, kind, e ? weightOf(e) : 1);   // fear: a sub growl and a wet breath under the hunters (horror.js)
    if (this.mobRecorded(type, kind, e, pos, vol, baby)) return;
    speak(this, voice, kind, { pos, vol, pitch: baby, prio: kind === 'attack' && def.hostile ? 2 : undefined });
  }
  // a mob's recorded voice: its recording family, pitched and darkened by size; hurt higher, death lower and
  // slower, an attack its growl or hiss; false until the recordings have loaded (the formant synthesis plays then)
  mobRecorded(type, kind, e, pos, vol, baby = 1) {
    const r = mobSample(type) || (type === 'woolback' ? { s: 'sheep' } : null); if (!r) return false;
    const name = kind === 'attack' && r.attack ? r.attack : kind === 'idle' && r.idle2 && Math.random() < 0.3 ? r.idle2 : r.s;
    if (!this.bank.has(name)) return false;
    const wt = e ? weightOf(e) : 1, size = Math.pow(Math.max(0.2, wt), -0.12), rate = (r.rate || 1) * size * baby * (kind === 'hurt' ? 1.18 : kind === 'death' ? 0.8 : kind === 'attack' ? 1.05 : 1);
    // an enemy's attack has the top priority, like the player's own steps: never dropped for a bed (Leif 2026-11-29: the enemies must be heard over everything)
    const v = this.voice(kind === 'idle' ? 0 : kind === 'attack' && e?.def?.hostile ? 2 : 1, pos, 40, vol * 1.25, 'mob'); if (!v) return true;
    const n = r.burst || 1, lp = Math.min(r.lp || 16000, kind === 'death' ? 2500 : 16000, wt > 2 ? 5000 : 16000);
    const take = (Math.random() * 64) | 0;   // one throat: the octave under-layer below plays the same recording (it was a second take: two creatures)
    this.bank.layers(v, Array.from({ length: n }, (_, k) => [name, rate * (0.97 + Math.random() * 0.06), k ? 0.75 : 1, k * (r.gap || 0.06)]), n === 1 ? { lp: lp < 16000 ? lp : 0, take } : { lp: lp < 16000 ? lp : 0 });
    // fuller and deeper (Leif): the voice itself an octave down, under it, for attacks, hurts, deaths and growls; a
    // body thump under attacks and hurts; both scaled by the mob's size
    const big = Math.min(1.4, Math.max(0.3, wt));
    if (kind !== 'idle' || wt > 1.5) this.bank.layers(v, [[name, rate * 0.5, 0.35 * big]], n === 1 ? { lp: 900, take } : { lp: 900 });
    if ((kind === 'attack' || kind === 'hurt') && this.bank.has('hit_heavy')) this.bank.layers(v, [['hit_heavy', 0.5 / Math.sqrt(big), 0.4 * big]], { lp: 400 });
    this.done(v); return true;
  }
  findMob(type, kind, dist) {
    const list = this.game?.entities?.list, L = this.game?.player?.pos; if (!list || !L) return null;
    let best = null, bd = 1e9;
    for (const e of list) {
      if (e.type !== type && !(type === 'villager' && e.def?.folk)) continue;
      const d = Math.abs(Math.hypot(e.pos.x - L.x, e.pos.y - L.y, e.pos.z - L.z) - dist) + (kind === 'hurt' && e.hurt !== 10 ? 0.5 : 0) + (kind === 'death' && e.dead !== 1 ? 0.5 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    return bd < 2.5 || type === 'villager' ? best : null;
  }
  // the old tick entry from main.js: the score and the scheduler
  tickMusic(dt, mood) {
    if (!this.ctx) return;
    this.pump();
    this.music.tick(dt, mood, this.ambience.env);
  }
  pad(t, f, dur, v) { this.music.pad(t, f, dur, v / 0.035 * 0.5); }
  pluck(t, f, v) { this.music.note('harp', t, f, v * 1.5, 2.2); }

  // ---------------------------------------------------------------- the 'audio' system
  // GA-52: steady audio cost was ~2.9 ms of every 50 ms tick on the M1: the slow-moving systems (folk, emitters, horror,
  // arcana) run every 2nd-4th tick, each on its own phase so no tick carries them all, with dt scaled by the stride
  // (the same time passes, in fewer, larger steps). stagger=false (tests, ?audiofull) restores every-tick.
  stag(phase, every) { return this.stagger === false || this.tickN % every === phase; }
  tickSystem(game) {
    this.tickN = (this.tickN | 0) + 1;
    if (this.game !== game) this.attach(game);
    this.lastTick = Date.now();
    if (!this.ctx) return;
    if (this.paused) { this.paused = false; this.duckOn = null; this.ambBus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.5); }
    this.lastSet = null;
    // per-step cost into game.tickBy ('audio.<step>' ms per tick in the perf samples): the audio tick was 3.6 ms of
    // every 50 ms tick on Leif's M1 with no breakdown
    const TB = game.tickBy, now = () => performance.now(); let tq = now();
    const BG = game.budget;   // and into the budget's report as parts (sub: already counted under 'audio'): a spike's step by name in ctx.budget
    const lap = TB ? (k) => { const t = now(); TB['audio.' + k] = (TB['audio.' + k] || 0) + t - tq; BG?.rec('audio.' + k, t - tq, true); tq = t; } : () => {};
    this.updateListener(game);
    this.pump(); lap('listen');
    try { this.ax.tick(game); } catch (e) { if (!this.axErr) { this.axErr = true; console.error('audio acoustics bridge', e); } this.ax.fail(); }
    lap('ax');
    this.prop.tick(); lap('prop');   // (listen, ax and prop were one 'listen+prop' bucket: 1.9 ms a tick on debian)
    this.ambience.tick(game, 0.05); this.underTick(); this.duckTick(); lap('ambience');
    if (this.stag(0, 2)) try { this.folk.tick(game, 0.1); } catch (e) { if (!this.folkErr) { this.folkErr = true; console.error('audio folk', e); } }
    lap('folk');
    if (this.stag(1, 2)) try { this.emitters.tick(game, 0.1); } catch (e) { if (!this.emitErr) { this.emitErr = true; console.error('audio emitters', e); } }
    lap('emitters');
    // (far, callers and caves each their own step: 'far+caves' was one bucket of 470-2574 ms spikes on Leif's M1)
    try { this.farCalls.tick(game); } catch (e) { if (!this.farErr) { this.farErr = true; console.error('audio far calls', e); } }
    lap('far');
    try { this.callerSys.tick(game); } catch (e) { if (!this.callErr) { this.callErr = true; console.error('audio callers', e); } }   // sacred places sing (audio/callers.js)
    lap('callers');
    try { this.caves.tick(game, this.ambience.env); } catch (e) { if (!this.cavesErr) { this.cavesErr = true; console.error('audio caves', e); } }
    lap('caves');
    const pp = game.player?.pos, ck = pp ? Math.floor(pp.x) + ',' + Math.floor(pp.y + 1.6) + ',' + Math.floor(pp.z) : null;
    // with the acoustics worker a new cell's scene lands a tick after it is asked for (ax.fresh): the reverb follows then
    if (++this.probeT % 10 === 0 || (this.ax.ready && this.ax.fresh) || (!this.ax.ready && ck !== this.cellKey && this.probeT - (this.cellProbe || 0) >= 2)) { this.cellKey = ck; this.cellProbe = this.probeT; this.ax.fresh = false; this.updateReverb(game); }     // stepping through a door re-probes at once
    if (this.probeT % 10 === 5) this.town.update(game, FOLK_STATE.settlements);     // towns: what they sound like from here
    this.town.tick(0.05); lap('reverb+town');
    // the music: the player (player.js) under the director (director.js) when switched on in Options (settings.musicOn,
    // settings.musicMode dynamic|shuffle|off); main.js may also drive it
    const st = game.settings;
    if (st && st.musicOn && !game.musicEnabled) {
      if (this.musicBus && Math.abs(this.musicBus.gain.value - (st.music ?? 0.35)) > 0.01) this.musicBus.gain.value = st.music ?? 0.35;
      const mode = st.musicMode || 'dynamic'; if (this.director.mode !== mode) this.director.setMode(mode);
      this.pump();
      try { this.director.tick(game, 0.05); } catch (e) { if (!this.dirErr) { this.dirErr = true; console.error('audio director', e); } }
    } else if (st && !st.musicOn && !game.musicEnabled) { if (this.musicBus && this.musicBus.gain.value > 0) this.musicBus.gain.value = 0; if (this.player.playing || this.player.dread) this.player.stop(1); }
    lap('music');
    if (this.stag(0, 3)) try { this.horror.tick(game, 0.15); } catch (e) { if (!this.horrorErr) { this.horrorErr = true; console.error('audio horror', e); } }
    lap('horror');   // (round 4: horror+moods split; a 51 ms tick on debian had no breakdown)
    watchCoverage(this, game);
    this.watchBreath(game);
    this.caveMood.tick(game);
    lap('coverage+breath+caveMood');
    try { this.moods.tick(game); } catch (e) { if (!this.moodErr) { this.moodErr = true; console.error('audio moods', e); } }
    lap('moods');
    if (this.stag(2, 4)) try { this.arcanaScape.tick(game, 0.2); } catch (e) { if (!this.arcErr) { this.arcErr = true; console.error('audio arcana', e); } }
    lap('arcana');
    if (this.probeT === 100 || this.probeT % 600 === 0) this.sendReport(game);    // 5 s in, then every 30 s
    // F3: the mood meter under the debug lines (ui.js rewrites them every few ticks, before the systems run)
    if (game.ui?.debugOn && typeof document !== 'undefined') {
      const el = game.ui.hud?.querySelector?.('.debug');
      if (el && !el.innerHTML.includes('Mood:')) el.insertAdjacentHTML('beforeend', `<br>Mood: cave ${Math.round(this.caveMood.mood * 100)}% place ${this.moods.place || '-'} ${Math.round(this.moods.m.place * 100)}% life ${Math.round(this.moods.m.life * 100)}% dread ${Math.round(this.moods.m.dread * 100)}% &nbsp; sounds ${this.caveMood.n}+${this.moods.n.place}/${this.moods.n.life}/${this.moods.n.dread} &nbsp; emitters ${this.emitters.n} (${this.emitters.beds.size} loops, ${this.emitters.virtual} virtual) &nbsp; reverb ${this.acoustic?.decay ? this.acoustic.decay.toFixed(1) + ' s' : '-'}<br>Music: ${this.director.sit} ${this.player.title || '(silence ' + Math.max(0, this.director.gap).toFixed(0) + ' s)'} int ${Math.round(this.director.intensity * 100)}% &nbsp; fear ${Math.round(this.horror.fear * 100)}% &nbsp; rain ${(this.ambience.wx?.mix || []).slice(0, 3).map(m => m.cls + ' ' + Math.round(m.share * 100) + '%').join(', ') || '-'}`);
    }
    this.watchPlayer(game);
    this.watchMobs(game); lap('watch');
  }
  // acoustics: probe the room around the head, then steer the reverb (smoothly; the impulse response swaps
  // into the idle convolver and crossfades)
  updateReverb(game) {
    const p = game.player, w = game.world; if (!p?.pos || !w?.get) return;
    // the room probe: the acoustics worker's answer for this cell (cached), else traced here (no worker)
    const sc = this.ax.ready ? this.ax.scene : null;
    if (this.ax.ready && !sc?.probe) return;                  // the first scene is a tick away
    const probeHere = () => sc?.probe || probe(w, p.pos.x, p.pos.y + (p.eye || 1.6), p.pos.z);
    if (!this.verbSend) { this.acoustic = { ...probeHere() }; return; }
    const pr = probeHere(), rp = reverbParams(pr, { deep: this.ambience.env.deep || 0 });
    const fear = this.horror?.fear || 0; if (fear > 0.4 && pr.enclosure > 0.5) { rp.decay = Math.min(6, rp.decay * (1 + 0.7 * fear)); rp.wet = Math.min(0.6, rp.wet * (1 + 0.4 * fear)); }   // haunted: caves grow huge in the dark (horror.js)
    this.acoustic = { ...pr, ...rp };
    const t = this.ctx.currentTime, b = bucketed(rp.decay, rp.damp), preset = this.irPreset(game, pr, rp), key = irKey(b.decay, b.damp) + ':' + preset;
    if (key !== this.irKey) {
      let ir = this.irs.get(key);
      // a new impulse response is seconds of samples (tens of ms to render): build it in idle time, keep the
      // current reverb meanwhile; the next probe (10 ticks on) swaps to it from the cache
      if (!ir && asyncRenders()) {       // the synth worker renders it; the next probe swaps to it from the cache
        this.irPend ||= new Set();
        if (!this.irPend.has(key)) {
          this.irPend.add(key); const dec = b.decay, dmp = b.damp;
          requestRender(this.ctx, { kind: 'ir', args: [preset, Math.min(6, dec * 1.1), Math.min(0.95, Math.max(0.05, 1 - (dmp - 700) / 9000)), preset <= 1 ? 0.6 : 0] }, (w) => {
            this.irPend.delete(key); const r = w || makeIR(this.ctx, dec, dmp); r.t60 = dec; this.irs.set(key, r); if (this.irs.size > 24) this.irs.delete(this.irs.keys().next().value);
          });
        }
      } else if (!ir && typeof game.idle === 'function' && !this._irSync) {
        game.idle(() => { if (this.irs.has(key)) return; this._irSync = true; try { this.updateReverb(game); } finally { this._irSync = false; } }, 'audio-ir:' + key);
      } else if (!ir) {
        // the Aetherplant synth's impulse responses (Heavenly Shimmer for great halls), else the procedural one
        let wasm = null;
        try { if (hasWasmSynth()) wasm = renderReverbIRBuffer(this.ctx, preset, Math.min(6, b.decay * 1.1), Math.min(0.95, Math.max(0.05, 1 - (b.damp - 700) / 9000)), preset <= 1 ? 0.6 : 0); } catch { wasm = null; }
        if (wasm) wasm.t60 = b.decay;
        ir = wasm || makeIR(this.ctx, b.decay, b.damp); this.irs.set(key, ir); if (this.irs.size > 24) this.irs.delete(this.irs.keys().next().value);
      }
      if (ir) {
        // a ConvolverNode's buffer setter prepares the FFT partitions on the main thread (tens to hundreds of ms for a
        // multi-second impulse: the 'reverb+town' spikes on Leif's M1). Each impulse gets its own convolver, made once
        // in idle time and kept (CONV_KEEP, most recent); a room change only reconnects the gate to it
        const conv = this.convFor(game, key, ir);
        if (conv) {
          const [gate, on, off] = this.irSlot ? ['convA', this.gA, this.gB] : ['convB', this.gB, this.gA];
          if (this[gate] !== conv) { try { on.disconnect(); } catch {} on.connect(conv); this[gate] = conv; }
          this.irSlot = !this.irSlot; this.irKey = key;
          on.gain.setTargetAtTime(1, t + 0.03, 0.12); off.gain.setTargetAtTime(0.0001, t + 0.03, 0.12);
        }
      }
    }
    this.verbSend.gain.setTargetAtTime(Math.max(0.025, rp.wet), t, 0.1);    // never bone dry: even open land has a little air
    // the hybrid's early reflections: the room's walls as six taps in the mixer (core/src/mixer.rs), from the probe
    if (this.mixer?.ready) { try { this.mixer.er(erTaps(pr, { level: 0.32 * (1 - fear * 0.3) })); } catch {} }
    this.damp.frequency.setTargetAtTime(rp.damp, t, 0.1);
    this.predelay.delayTime.setTargetAtTime(rp.predelay, t, 0.1);
    try { this.updateFar(game, pr, this.irPreset(game, pr, rp)); } catch (e) { if (!this.farErr2) { this.farErr2 = true; console.error('audio far field', e); } }
  }
  // the convolver for an impulse: cached, else made in idle time (null until then; the current reverb stays meanwhile)
  convFor(game, key, ir) {
    const C = this.convs ||= new Map();
    let c = C.get(key);
    if (c) { C.delete(key); C.set(key, c); return c; }
    const make = () => {
      if (C.has(key) || !this.damp) return;
      const n = this.mk('convolver'); n.buffer = ir; n.connect(this.damp); C.set(key, n);
      for (const [k, old] of C) { if (C.size <= CONV_KEEP) break; if (old === this.convA || old === this.convB) continue; try { old.disconnect(); } catch {} C.delete(k); }
    };
    if (typeof game?.idle === 'function' && !this._irSync) { game.idle(make, 'audio-conv:' + key); return null; }
    make(); return C.get(key) || null;
  }
  // Leif 2026-11-26: "why does the volume of sounds change when other sounds play?" -> no sound ducks another sound.
  // Leif 2026-11-29: "hear everything ... even over the howling wind" -> only the bed bus (wind, rain, ambience loops)
  // dips DUCK_DB while a foreground sound plays (80 ms in, 600 ms out); one-shots never move. DUCK_DB = 0 turns it off.
  // the far field (audio/echoes.js): a quarter of the 32 far rays per room probe (the whole land every 2 s), then the
  // impulse for what they found, rebuilt only when the echoes or the place change enough to hear, and crossfaded in
  updateFar(game, pr, preset) {
    if (!this.farIn) return;
    const p = game.player, w = game.world, n = FAR_RAYS.length / 4;
    const far = this.ax.ready ? this.ax.scene?.far : null;
    if (far) this.farHits = far;                               // all 32 rays, traced in the acoustics worker
    else if (!this.ax.ready) {
      const smp = farSampler(w, game.gen, { budget: 96 });
      farProbe(smp, p.pos.x, p.pos.y + (p.eye || 1.6), p.pos.z, this.farHits, this.farRay, n); this.farRay = (this.farRay + n) % FAR_RAYS.length;
    }
    const leaf = this.farHits.reduce((s, h) => s + (h?.leaf || 0), 0) / 4, echoes = echoPlan(this.farHits, p.yaw || 0);
    const tail = tailParams(pr, { echoes, leaf, under: !!this.underWater, hall: preset === 2 || preset === 0 || (game.world?.dim | 0) !== 0 });
    this.farState = { echoes, tail, leaf };
    const t = this.ctx.currentTime, key = farKey(echoes, tail);
    this.farOut.gain.setTargetAtTime((this.underWater ? 0.35 : 1) * (this.reverbOn === false ? 0 : 1), t, 0.2);
    if (key === this.farKey || t - this.farAt < 0.6) return;
    // the slot that is silent now takes the new impulse (all its pieces), then the two cross over
    const slotOf = () => (this.farSlot ? 0 : 1);
    const cross = (ir) => {
      const tt = this.ctx.currentTime, [on, off] = this.farSlot ? [this.fA, this.fB] : [this.fB, this.fA];
      this.farSlot = !this.farSlot; this.farKey = key; this.farIR = ir;
      try { on.gain.cancelScheduledValues(tt); } catch {}
      on.gain.setTargetAtTime(1, tt + 0.03, 0.25); off.gain.setTargetAtTime(0.0001, tt + 0.03, 0.25);   // a smooth walk from one place into the next
      off.gain.setValueAtTime(0, tt + 3);       // (round 7) then truly silent: its convolvers stop working once their tail is out
    };
    const clearFrom = (slot, k) => { const S = this.farSegs[slot]; for (let j = k; j < S.length; j++) if (S[j].has) { S[j].conv.buffer = null; S[j].has = false; } };
    const swap = (ready) => {
      if (!this.ctx) return;
      const ir = ready || renderFar(this.ctx, echoes, tail), slot = slotOf(), K = this.farPieces(ir);
      for (let k = 0; k < K; k++) this.farPiece(slot, ir, k);
      clearFrom(slot, K); cross(ir);
    };
    this.farAt = t; this.farKey = key;
    // built in idle time, ~3 ms a step (renderFarSteps), never in one piece on the tick; a newer place abandons it
    if (typeof game.idle === 'function') {
      const it = renderFarSteps(this.ctx, echoes, tail), tok = this._farTok = (this._farTok || 0) + 1;
      const step = () => {
        if (tok !== this._farTok || !this.ctx) return;
        const t0 = performance.now();
        // (round 6) the convolver's buffer setter (its FFT partitions) is a task of its own: idle.audio-farswap
        // (round 7) and now one task per piece of the impulse (FAR_SEG s each), the crossover after the last
        for (;;) {
          const r = it.next();
          if (r.done) {
            const ir = r.value, slot = slotOf(), K = this.farPieces(ir); let k = 0;
            const put = () => { if (tok !== this._farTok || !this.ctx) return; if (slot !== slotOf()) return; if (k < K) { this.farPiece(slot, ir, k++); game.idle(put, 'audio-farswap'); return; } clearFrom(slot, K); cross(ir); };
            game.idle(put, 'audio-farswap'); return;
          }
          if (performance.now() - t0 > 3) break;
        }
        game.idle(step, 'audio-far');
      };
      game.idle(step, 'audio-far');
    } else swap();
  }
  // slot 0 (fA) or 1 (fB), piece k: [delay k * FAR_SEG ->] convolver -> farOut, made on first use
  farSeg(slot, k) {
    const S = this.farSegs[slot]; if (S[k]) return S[k];
    const cv = this.mk('convolver'); try { cv.normalize = false; } catch {}
    const inp = slot ? this.fB : this.fA; let dl = null;
    if (k > 0) { dl = this.ctx.createDelay(FAR_SEG * k + 1); this.made++; dl.delayTime.value = Math.round(FAR_SEG * this.ctx.sampleRate) * k / this.ctx.sampleRate; inp.connect(dl); dl.connect(cv); } else inp.connect(cv);
    cv.connect(this.farOut);
    return (S[k] = { conv: cv, dl, has: false });
  }
  // piece k of the impulse ir into the slot (null past its end or where it is all zeros)
  farPiece(slot, ir, k) {
    const sr = this.ctx.sampleRate, N = Math.round(FAR_SEG * sr), o = k * N, n = ir.length, m = Math.min(N, n - o), sg = this.farSeg(slot, k);
    let buf = null;
    if (m > 0) {
      const chs = Math.min(2, ir.numberOfChannels || 2), src = []; let any = false;
      for (let c = 0; c < chs; c++) { const d = ir.getChannelData(c).subarray(o, o + m); src.push(d); if (!any) for (let i = 0; i < m; i++) if (d[i] !== 0) { any = true; break; } }
      if (any) { buf = this.ctx.createBuffer(chs, m, sr); src.forEach((d, c) => buf.getChannelData(c).set(d)); }
    }
    if (buf || sg.has) { sg.conv.buffer = buf; sg.has = !!buf; }
  }
  farPieces(ir) { return Math.max(1, Math.ceil(ir.length / Math.round(FAR_SEG * this.ctx.sampleRate))); }
  // a blast pushes the world back for a moment (Leif: "make the creeper explosion louder"): the beds and the music dip
  // by k (0..1: how near and how big), the blast itself is not ducked; back over ~1.5 s
  slam(k, dur = 0.9) {
    if (!this.ctx || !(k > 0.02)) return;
    const now = this.ctx.currentTime; this.slamEnd = Math.max(this.slamEnd || 0, now + dur); this.slamG = Math.min(this.slamG ?? 1, Math.pow(10, -10 * Math.min(1, k) / 20));
    this.slamOn = null; this.duckTick();
    if (this.musicFade) { const mg = this.musicFade.gain; mg.cancelScheduledValues?.(now); mg.setTargetAtTime(Math.pow(10, -8 * Math.min(1, k) / 20), now, 0.02); mg.setTargetAtTime(1, now + dur, 0.5); }
  }
  duckAmb() {}
  duck(end) { this.duckEnd = Math.max(this.duckEnd || 0, end); }
  duckTick() {
    if (!this.ambBus || this.paused || !DUCK_DB) return;
    const now = this.ctx.currentTime, on = now < (this.duckEnd || 0), slam = now < (this.slamEnd || 0), target = (on ? Math.pow(10, -DUCK_DB / 20) : 1) * (slam ? this.slamG : 1);
    if (!slam) this.slamG = 1;
    if (on !== this.duckOn || slam !== this.slamOn) { const was = this.slamOn; this.duckOn = on; this.slamOn = slam; this.ambBus.gain.setTargetAtTime(target, now, slam ? 0.02 : on ? 0.08 : was ? 0.5 : 0.25); }
  }
  combat() { if (this.ctx) this.duckUntil = this.ctx.currentTime + 3; }
  // the dread power's body sounds (src/magic/dread.js): kind 'heart' | 'breath', k 0..1 (horror.js)
  fear(kind, k) { return this.ctx ? this.horror.fear_(kind, k) : false; }
  // which Aetherplant impulse suits the place (REVERB_IR_NAMES order)
  irPreset(game, pr, rp) {
    const dim = game.world?.dim | 0, site = game.underAmbience, e = this.ambience.env;
    if (dim === 1) return 6;                                                     // Ember Realm Vault
    if (dim === 2) return 7;                                                     // Void Spire
    if (site && /hall|echo|chant|silence|tomb/.test(site.tag) || (e.deep > 0.15) || ((this.horror?.fear || 0) > 0.5 && pr.enclosure > 0.6)) return 2;   // Grand Stone Cathedral (and the haunted dark)
    if (pr.enclosure > 0.8 && pr.free > 7 && pr.absorb < 0.2) return 4;          // Deep Stone Cavern
    if (pr.enclosure < 0.6 && /forest|wood|taiga|jungle|rainforest/.test(e.biome || '')) return 5;   // Deep Northern Forest
    if (pr.enclosure > 0.8 && pr.free > 5) return 0;                             // Long Concert Hall
    return 3;                                                                    // Minecraft Felt Room (small rooms)
  }
  // the shadow figure breathes at the edge of your light; the breath stops the moment you look at it
  figureBreath(pos) {
    if (!this.ctx) return;
    if (this.breath) this.endBreath(0.05);
    this.prune(this.ctx.currentTime);
    if (this.total() + 4 > BUDGET) return;       // a rare cue: it may use the top of the budget, like the player's steps
    this.bedN += 4;
    const t = this.ctx.currentTime, src = this.mk('src'), f = this.mk('filter'), g = this.mk('gain'), p = this.mk('panner');
    src.buffer = this.buf('pink'); src.loop = true; f.type = 'bandpass'; f.frequency.value = 750; f.Q.value = 1.4; g.gain.value = 0.0001;
    this.setupPanner(p); this.setPos(p, pos); src.connect(f); f.connect(g); g.connect(p); p.connect(this.ambBus);
    let tt = t + 0.4;
    for (let k = 0; k < 4; k++) {        // in, out, a pause
      g.gain.setTargetAtTime(0.05, tt, 0.35); f.frequency.setTargetAtTime(900, tt, 0.4);
      g.gain.setTargetAtTime(0.012, tt + 1.1, 0.15); g.gain.setTargetAtTime(0.04, tt + 1.3, 0.4); f.frequency.setTargetAtTime(600, tt + 1.3, 0.5);
      g.gain.setTargetAtTime(0.0001, tt + 2.6, 0.25); tt += 3.2;
    }
    src.start(t); src.stop(t + 13.5);
    this.breath = { src, g, pos, until: t + 13.5 };
  }
  endBreath(tc = 0.04) {
    const b = this.breath; if (!b) return; this.breath = null;
    const t = this.ctx.currentTime;
    b.g.gain.cancelScheduledValues(t); b.g.gain.setTargetAtTime(0.0001, t, tc);
    try { b.src.stop(t + 0.3); } catch {}
    this.bedFree(4);
  }
  watchBreath(game) {
    const b = this.breath; if (!b) return;
    if (this.ctx.currentTime > b.until) { this.breath = null; this.bedFree(4); return; }
    const p = game.player, yaw = p?.yaw || 0, pitch = p?.pitch || 0, L = this.L;
    const fx = -Math.sin(yaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = -Math.cos(yaw) * Math.cos(pitch);
    const dx = b.pos.x - L.x, dy = b.pos.y - L.y, dz = b.pos.z - L.z, d = Math.hypot(dx, dy, dz) || 1;
    if ((fx * dx + fy * dy + fz * dz) / d > 0.94) this.endBreath(0.03);      // looked at: gone
  }
  // what the audio is doing, for the perf log (saves/metrics.jsonl) so Leif's machine can be read from here
  report(game) {
    const c = this.ctx, beds = {};
    for (const [k, b] of Object.entries(this.ambience.beds)) beds[k] = [+b.target.toFixed(3), b.cat ? 'synth:' + b.cat : b.synth ? 'noise' : b.sample];
    for (const [k, b] of this.town.beds) beds['town:' + k] = [+(b.gain?.gain?.value ?? 0).toFixed(3), 'town'];
    let synth = false; try { synth = hasWasmSynth(); } catch {}
    return { kind: 'audio', t: Date.now(), ver: game?.version, state: c?.state, sr: c?.sampleRate, time: +(c?.currentTime ?? 0).toFixed(1), paused: this.paused,
      master: +(this.master?.gain.value ?? 0).toFixed(2), amb: +(this.ambBus?.gain.value ?? 0).toFixed(2), sfx: +(this.sfxBus?.gain.value ?? 0).toFixed(2), music: +(this.musicBus?.gain.value ?? 0).toFixed(2),
      beds, live: this.liveNodes?.() ?? null, mixer: this.mixer ? { ...this.mixer.report(), plays: this.mixN || 0 } : { ready: false, failed: this.mixerFailed || null, tries: this.mixerTries || 0, starting: !!this.mixerStarting }, peak: this.peak, drops: this.drops, made: this.made, ir: !!this.convA?.buffer, irKey: this.irKey, verb: +(this.verbSend?.gain.value ?? 0).toFixed(3),
      acoustic: this.acoustic && { decay: +(this.acoustic.decay ?? 0).toFixed(2), wet: +(this.acoustic.wet ?? 0).toFixed(2), enc: +(this.acoustic.enclosure ?? 0).toFixed(2), predelay: +(this.acoustic.predelay ?? 0).toFixed(3) },
      water: { cells: this.ambience.water?.map.cells.size ?? 0, queue: this.ambience.water?.map.queue.length ?? 0, src: (this.ambience.water?.src || []).map(q => `${q.kind}@${q.d | 0}`), ms: +(this.ambience.water?.stats.ms ?? 0).toFixed(2) },
      prop: { traces: this.prop.traces, hits: this.prop.hits, cache: this.prop.cache.size, ms: +this.prop.lastMs.toFixed(2) }, ax: this.ax.report(), folk: { near: this.folk.n, crowd: this.folk.crowd.n, talk: this.folk.crowd.talk, hushed: this.folk.hushed },
      samples: { loaded: this.bank.loaded, failed: this.bank.fails, sets: Object.keys(this.bank.buf).length, cats: this.bank.cats, manifest: !!this.bank.man, err: this.bank.failed }, synth, mood: +this.caveMood.mood.toFixed(2), initErrors: this.initErrors.slice(0, 8),
      score: this.director?.state?.(), fear: +(this.horror?.fear ?? 0).toFixed(2), weather: { rain: !!this.ambience.wx?.active, surfaces: (this.ambience.wx?.mix || []).slice(0, 4).map(m => m.cls + ' ' + Math.round(m.share * 100) + '%'), drops: this.ambience.wx?.drops || 0, scanMs: +(this.ambience.wx?.lastMs || 0).toFixed(1) } };
  }
  sendReport(game) {
    try { postMetrics(this.report(game)); } catch {}
  }
  watchdog() {
    try { this.tape?.tick(); } catch {}            // the tape's rare dropout (only at a high amount)
    try { this.moments.tick(this.game || globalThis.game); } catch {}   // the title screen's ambience (audio/moments.js)
    if (!this.ctx || this.paused || !this.lastTick || Date.now() - this.lastTick < 1500) return;
    this.paused = true; this.ambBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.4);     // the game is paused: the world goes quiet
  }
  watchPlayer(game) {
    const p = game.player; if (!p) return;
    // armour: a clink by material when a piece goes on
    const ids = (p.armor || []).map(a => a?.id || 0);
    if (this.armorIds) for (let i = 0; i < ids.length; i++) if (ids[i] && ids[i] !== this.armorIds[i]) { this.sfx('equip', { material: armorMaterial(ITEMS[ids[i]]?.name) }); break; }
    this.armorIds = ids;
    // the bow creaks as you draw it
    const bp = game.bowPull || 0; if (bp > 0 && !this.bowWas) this.sfx('bowdraw', {}); this.bowWas = bp;
    // sneaking steps (the game only steps when walking)
    if (p.sneak && p.onGround && !p.flying && p.walkDist !== undefined) {
      const k = Math.floor(p.walkDist / 1.6);
      if (this.sneakStep >= 0 && k !== this.sneakStep) { const b = game.world?.get(p.pos.x, p.pos.y - 0.2, p.pos.z); if (b > 0) this.footStep(familyOf(BLOCKS[b]), { speed: 'sneak' }, feelOf(BLOCKS[b])); }
      this.sneakStep = k;
    } else this.sneakStep = -1;
    // jumps, landings, stops, pivots, step-ups and climbing (per foot, per block)
    try { this.footwork.watch(game, BLOCKS); } catch (e) { if (!this.footErr) { this.footErr = true; console.error('audio footwork', e); } }
    // swimming: one stroke sound per stroke (the synth's water)
    if (p.inWater && !p.onGround) {
      this.swimDist = (this.swimDist || 0) + Math.hypot(p.vel?.x || 0, p.vel?.y || 0, p.vel?.z || 0);
      const tnow = this.now(); if (this.swimDist > 1.1 && tnow - (this.swimAt || 0) > 0.7) { this.swimDist = 0; this.swimAt = tnow; this.sfx('swim', { under: !!p.headInWater }); }   // a stroke per stroke, never faster than a real arm (it saturated the budget at sprint speed)   // a stroke per stroke (real recordings)
    } else this.swimDist = 0;
    // falling into water
    const iw = !!p.inWater; if (iw && !this.inWaterWas && (p.vel?.y || 0) < -0.25) this.sfx('splash', { size: Math.min(2, -p.vel.y * 2) }); this.inWaterWas = iw;
    // the lid comes down when the chest screen closes
    if (this.chestOpen && !game.ui?.open) { this.sfx('chestclose', this.chestOpen); this.chestOpen = null; }
  }
  watchMobs(game) {
    const list = game.entities?.list; if (!list) return;
    let steps = 0;
    for (let i = 0; i < list.length && i < 96; i++) {
      const e = list[i]; if (e.dead || !e.pos) continue;
      const d = this.dist(e.pos); if (d > 24) continue;
      let s = this.mobSeen.get(e);
      if (!s) { s = { a: e.attackAnim || 0, w: e.walk || 0 }; this.mobSeen.set(e, s); continue; }
      const a = e.attackAnim || 0;
      if (a > s.a && e.type === 'cinder_imp') this.sfx('ghast_charge', { pos: { x: e.pos.x, y: e.pos.y + (e.h || 1) * 0.75, z: e.pos.z } });
      // a villager's attackAnim is its greeting gesture (it turns to you), not an attack: it was voiced here as an
      // attack (a hum with a second take an octave under it and a body thump) on top of its greeting 'hm' from mob():
      // two and three voices from one villager (Leif 2026-11-30, 101631-490). Now it is the one greeting, gated.
      if (a > s.a && e.def?.folk && !e.def.hostile) { if (this.folk.idleAllowed(e, this.now())) this.folk.say(e, 'idle', { x: e.pos.x, y: e.pos.y + (e.h || 1) * 0.75, z: e.pos.z }, 0.26, mobSample(e.type), e.age < 0 ? 1.35 : 1); }
      else if (a > s.a && !this.mobRecorded(e.type, 'attack', e, { x: e.pos.x, y: e.pos.y + (e.h || 1) * 0.75, z: e.pos.z }, 0.26, e.age < 0 ? 1.35 : 1)) speak(this, voiceFor(e.type, e.def), 'attack', { pos: { x: e.pos.x, y: e.pos.y + (e.h || 1) * 0.75, z: e.pos.z }, vol: 0.26, pitch: e.age < 0 ? 1.4 : 1, prio: e.def?.hostile ? 2 : 1 });
      s.a = a;
      // footfalls per leg from the walk cycle (unless the mob's animation sends them as 'footfall' events)
      const w = e.walk || 0, dw = w - s.w; s.w = w;
      if (dw <= 0 || this.footEvt.has(e) || !(e.onGround || e.def?.fly)) continue;
      const vo = voiceFor(e.type, e.def), style = vo.arche.step, body = bodyOf(vo.name, style);
      if (body === 'none' && style !== 'wing') continue;
      const gait = gaitOf(body, Math.hypot(e.vel?.x || 0, e.vel?.z || 0)) || 'hop', pat = style === 'wing' ? PATTERNS.hop : PATTERNS[gait];
      const ph0 = s.ph || 0; s.ph = ph0 + dw / cycleOf(body, gait, e.w);
      const legs = contacts(ph0, s.ph, pat);
      if (!legs.length) continue;
      if (d > 16) { const f = this.far; f.n += legs.length; f.x += e.pos.x; f.y += e.pos.y; f.z += e.pos.z; f.m = (f.m || 0) + 1; continue; }
      for (const leg of legs) { if (steps >= 4) break; steps++; this.mobFoot(game, e, vo, style, body, leg, footPos(e, leg, body), weightOf(e)); }
    }
    // distant walkers share one soft, coarse step now and then
    const f = this.far;
    if (f.n && (this.probeT % 6 === 0)) { const m = f.m || 1; this.mobFoot(game, null, null, 'paw', 'quad', 0, { x: f.x / m, y: f.y / m, z: f.z / m }, 0.5, 0.5); this.far = { n: 0, x: 0, y: 0, z: 0 }; }
  }
  // one foot landing: the mob's step style on the material under that foot, by its weight
  mobFoot(game, e, vo, style, body, leg, pos, weight, gain = 1) {
    const id = e?.def?.fly ? 0 : game.world?.get(pos.x, pos.y - 0.2, pos.z);
    const wt = Math.min(4, Math.max(0.1, weight)), vol = (body === 'spider' ? 0.035 : 0.045 + 0.05 * Math.pow(wt, 0.6)) * gain;
    const pitch = (e?.age < 0 ? 1.3 : 1) * Math.pow(1 / Math.max(0.3, wt), 0.12) * (leg % 2 ? 1.02 : 0.98);
    mobStep(this, style, { pos, vol, pitch, prio: this.dist(pos) < 8 ? 1 : 0 }, materialSound, id > 0 ? familyOf(BLOCKS[id]) : 'stone');
  }

  // ---------------------------------------------------------------- events
  townSettlements() { return FOLK_STATE.settlements; }
  catalogBuffer(id) { return this.ctx ? catalogBuffer(this.ctx, id) : null; }
  speakAt(kind, pos, vol) { speak(this, voiceFor(kind, {}), 'idle', { pos, vol }); }
  attach(game) {
    this.game = game;
    import('./systems/parity/vehicles.js').then(m => { this.VEH = m.VEH; }).catch(() => {});   // carts on rails
    const ev = game.events; if (!ev?.on) return;
    attachCoverage(this, game);
    this.moments.attach(game);                       // toasts, button hovers, pledges, the first omen (audio/moments.js)
    // dev: /caller [far|near|here|next|list] jumps near the nearest calling place (audio/callers.js; needs cheats)
    if (game.mods?.commands) game.mods.commands.caller = { fn: (a, g) => g.ui?.chat?.('♪ ' + this.callerSys.jump(g, a[0] || 'far'), 'sys'), cheat: true, help: '/caller [far|near|here|next|list]' };
    const center = (x, y, z) => ({ x: x + 0.5, y: y + 0.5, z: z + 0.5 });
    ev.on('neighbor', (x, y, z, old, b) => {
      this.lastSet = { x, y, z, old, b };
      this.emitters?.invalidate(x, y, z);
      if (b === 0 && old > 0) { const a = this.brkAcc ||= { n: 0, sx: 0, sy: 0, sz: 0 }; a.n++; a.sx += x + 0.5; a.sy += y + 0.5; a.sz += z + 0.5; if (!this.flushQ) { this.flushQ = true; microtask(() => this.flush()); } }
      const nd = BLOCKS[b], od = BLOCKS[old];
      if (nd?.name === 'beacon' && od?.name !== 'beacon') this.sfx('beacon_on', { pos: center(x, y, z) });
      else if (od?.name === 'beacon' && nd?.name !== 'beacon') this.sfx('beacon_off', { pos: center(x, y, z) });
    });
    ev.on('lightning', (x, y, z) => { this.mute('explode'); this.ambience.thunder({ x: x + 0.5, y: y + 1, z: z + 0.5 }, false); });
    ev.on('explode', (x, y, z, r) => { this.explodeAt = { x, y, z }; this.explodeR = r; });      // wanted from entities.explode
    ev.on('chest', (k, fresh) => {
      const m = /^(-?\d+):(-?\d+),(-?\d+),(-?\d+)$/.exec(String(k)); if (!m) return;
      const x = +m[2], y = +m[3], z = +m[4];
      this.chestAt = { pos: center(x, y, z), def: BLOCKS[game.world?.get(x, y, z)] || null, fresh: !!fresh };
    });
    ev.on('xp', n => { this.xpSize = n; });
    // a mob animation's own footfalls (one per leg contact): { e, leg, x, y, z, weight }
    ev.on('footfall', (o) => {
      if (!o?.e || !this.ctx) return;
      this.footEvt.add(o.e);
      const pos = { x: o.x ?? o.e.pos.x, y: o.y ?? o.e.pos.y, z: o.z ?? o.e.pos.z }; if (this.dist(pos) > 20) return;
      const vo = voiceFor(o.e.type, o.e.def), style = o.style || vo.arche.step; if (!style) return;   // o.style: an ambient animation sound (flap, swish, clank: voices.js mobStep)
      this.mobFoot(game, o.e, vo, style, bodyOf(vo.name, style), o.leg | 0, pos, o.weight ?? weightOf(o.e));
    });
    ev.on('hurt', a => { this.hurtAmt = a; this.combat(); });
    ev.on('dealt', () => this.combat());
    ev.on('anvil', () => { this.anvilJust = true; this.sfx('anvil', {}); });
    ev.on('craft', () => { const t = this.now(); if (t - this.craftAt > 0.06) { this.craftAt = t; this.sfx('craft', {}); } });
    ev.on('smelt', () => { if (game.ui?.open) this.sfx('smelt', {}); });
    ev.on('trade', (v) => {
      const e = this.findMob('villager', 'idle', 2) || v, pos = e?.pos ? { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z } : null;
      if (e?.def?.folk || !e?.def) this.folk.say(e?.def ? e : null, 'yes', pos, 0.26, mobSample(e?.type || 'hearthfolk')); else speak(this, voiceOf(e.type, e.def), 'yes', { pos, vol: 0.26 });   // one voice (audio/folk.js)
      this.sfx('coins', { pos });
    });
    ev.on('lore', () => { this.music.hold(12); this.director.holdFor(12); this.sfx('lore', {}); });
    ev.on('raid', (kind) => { if (kind === 'start') { this.mute('boss'); this.sfx('raidhorn', {}); } else if (kind === 'won') { this.sfx('victory', {}); this.director.onFlag('raidWon'); } });
    ev.on('flag', (name) => { if (name === 'emberGate' || name === 'voidGate') this.sfx('gate', {}); else if (name === 'boss') { this.music.hold(20); this.sfx('boss_down', {}); } try { this.director.onFlag(name); } catch {} });   // discoveries: a stinger (director.js)
    ev.on('homeClaimed', () => { try { this.director.onFlag('home'); } catch {} });
    ev.on('creepy', (o) => { try { this.horror.creepy(game, o); } catch {} });    // the dread power's whispers (src/magic/dread.js)
    ev.on('sleep', () => { const t = this.now(); for (let k = 0; k < 4; k++) this.later(t + 0.5 + k * 0.7, () => this.ambience.bird(['thrush', 'warbler', 'tit'])); });
    ev.on('death', () => { this.music.hold(30); this.director.holdFor(30); this.sfx('death', {}); });
    ev.on('bell', (x, y, z) => { this.bellHeard = true; this.sfx('bell', { pos: center(x, y, z) }); });   // wanted from the bell screen
    ev.on('grind', () => this.sfx('grind', {}));
    ev.on('note', (x, y, z, inst, pitch) => this.note(inst, pitch, center(x, y, z)));   // for WP2 note blocks
    // the settlement bell rings where it hangs (the screen itself only shows a chapter chime)
    const bell = UI_SCREENS.bell;
    if (bell && !bell.audioWrapped) {
      const w = (g, be, x, y, z) => {
        this.bellHeard = false; this.mute('chapter');
        try { return bell(g, be, x, y, z); } finally { if (!this.bellHeard) this.sfx('bell', { pos: center(x, y, z) }); this.bellHeard = false; }
      };
      w.audioWrapped = true; UI_SCREENS.bell = w;
    }
  }
}

export function armorMaterial(name = '') {
  return /^iron/.test(name) ? 'iron' : /^skycrystal/.test(name) ? 'skycrystal' : /^embersteel/.test(name) ? 'embersteel' : /^gold/.test(name) ? 'gold' : 'cloth';
}

// ambience, watchers and the scheduler run as a registered system (20 TPS)
export const AudioSystem = system({ name: 'audio', tick(game) { game.audio?.tickSystem?.(game); } });
