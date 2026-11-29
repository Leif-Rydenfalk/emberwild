// Underwater sample pipeline (Leif 2026-11-28: "underwater sound effects and bubbles like Subnautica, actual samples
// you find, with our own effects in our own synths"). Takes the freely licensed hydrophone recordings listed in
// SOURCES (CC0 / public domain / CC BY 4.0, all from Wikimedia Commons; the exact file, author and licence of each
// is written to assets/sfx/LICENSES.md and manifest.json), runs them through our own chain (JS filters, granular
// stretch, pitch layers, and the Rust Aetherplant Long Hall FDN reverb from core/src/synth.rs) so what ships is
// ours, and writes Ogg Opus into assets/sfx/under + the manifest entries (category 'under', loaded lazily).
// Run: node tools/uwsamples.mjs <dir with the raw downloads>   (needs ffmpeg; ~1 min)
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as core from '../src/core/core.js';

const SR = 48000, RAW = process.argv[2] || 'uw/raw', OUT = 'assets/sfx/under';
mkdirSync(OUT, { recursive: true });
await core.ready();
if (!core.hasSynth()) throw new Error('wasm synth missing (npm run build:core)');

// the recordings (Commons titles) -> short ids; licence/author written to LICENSES.md
export const SOURCES = {
  carib: { file: '161691_felixblume_dolphin-screaming-underwater-in-caribbean-sea-mexico.wav', title: 'File:161691 felixblume dolphin-screaming-underwater-in-caribbean-sea-mexico.wav', author: 'Felix Blume (freesound.org/people/felix.blume)', lic: 'CC0 1.0' },
  hump: { file: 'Humpbackwhale2.ogg', title: 'File:Humpbackwhale2.ogg', author: 'Spyrogumas (own work)', lic: 'CC0 1.0' },
  humpAK: { file: 'Akhumphi1x.ogg', title: 'File:Akhumphi1x.ogg', author: 'NOAA PMEL Vents (US government work)', lic: 'Public domain' },
  beluga: { file: 'Beluga_vocalizations.ogg', title: 'File:Beluga vocalizations.ogg', author: 'Fisheries Research Agency Japan / NOAA NMFS (US government work)', lic: 'Public domain' },
  clicks: { file: 'Sperm_Whale_Ordinary_Clicks.ogg', title: 'File:Sperm Whale Ordinary Clicks.ogg', author: 'Kurzon (own work)', lic: 'CC0 1.0' },
  slowclicks: { file: 'Sperm_Whale_Slow_Clicks.ogg', title: 'File:Sperm Whale Slow Clicks.ogg', author: 'NOAA SWFSC (US government work)', lic: 'Public domain' },
  svalbard: { file: 'Svalbard_Sample_for_Wiki.ogg', title: 'File:Svalbard Sample for Wiki.ogg', author: 'Max Eastley (bearded seals and ice, Svalbard)', lic: 'Public domain (released by the author)' },
  bloop: { file: 'Bloop_real.ogg', title: 'File:Bloop real.ogg', author: 'NOAA PMEL (US government work)', lic: 'Public domain' },
  upsweep: { file: 'Upsweep_20_.ogg', title: 'File:Upsweep 20×.ogg', author: 'NOAA PMEL (US government work)', lic: 'Public domain' },
  chortle: { file: 'Water_bubbles_chortling.ogg', title: 'File:Water bubbles chortling.ogg', author: 'stephan (pdsounds.org)', lic: 'Public domain' },
  vapor: { file: 'Water_vaporizing_on_hot_stones.ogg', title: 'File:Water vaporizing on hot stones.ogg', author: 'natalie (pdsounds.org)', lic: 'Public domain' },
  river: { file: 'Underwater_sound_of_a_river.mp3', title: 'File:Underwater sound of a river.mp3', author: 'Thomas Bresson (own work)', lic: 'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)' },
};
const cache = new Map();
function load(id) {
  if (cache.has(id)) return cache.get(id);
  const p = join(RAW, SOURCES[id].file);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', p, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength >> 2).slice();
  cache.set(id, x); return x;
}
// ---------------------------------------------------------------- our chain
const sec = (s) => Math.floor(s * SR);
function lp(x, hz, passes = 1) { const k = Math.exp(-2 * Math.PI * hz / SR); let y = new Float32Array(x.length); for (let p = 0; p < passes; p++) { let s = 0; const src = p ? y : x; const out = new Float32Array(x.length); for (let i = 0; i < x.length; i++) { s = s * k + src[i] * (1 - k); out[i] = s; } y = out; } return y; }
function hp(x, hz) { const l = lp(x, hz); const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[i] - l[i]; return y; }
function bp(x, lo, hi) { return hp(lp(x, hi), lo); }
function gain(x, g) { const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[i] * g; return y; }
function mix(...xs) { const n = Math.max(...xs.map(x => x.length)), y = new Float32Array(n); for (const x of xs) for (let i = 0; i < x.length; i++) y[i] += x[i]; return y; }
function norm(x, peak = 0.9) { let m = 0; for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i])); return m > 0 ? gain(x, peak / m) : x; }
// resample by a ratio (pitch and length change together, like a tape)
function pitch(x, r) { const n = Math.floor(x.length / r), y = new Float32Array(n); for (let i = 0; i < n; i++) { const p = i * r, j = Math.floor(p), f = p - j; y[i] = (x[j] || 0) * (1 - f) + (x[j + 1] || 0) * f; } return y; }
// granular stretch: Hann grains read from the source at (position / stretch), written at a steady hop; pitch per grain
function granular(x, stretch, grainMs = 80, pr = 1, jitter = 0.3, seed = 7) {
  let s = seed >>> 0 || 1; const rnd = () => ((s ^= s << 13, s ^= s >>> 17, s ^= s << 5, (s >>> 0) / 4294967295));
  const g = sec(grainMs / 1000), hop = g >> 2, n = Math.floor(x.length * stretch), y = new Float32Array(n + g), win = new Float32Array(g);
  for (let i = 0; i < g; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / g);
  for (let o = 0; o < n; o += hop) {
    const src = Math.min(x.length - g * 2 - 2, Math.max(0, Math.floor(o / stretch + (rnd() - 0.5) * jitter * g)));
    for (let i = 0; i < g; i++) { const p = src + i * pr, j = Math.floor(p), f = p - j; y[o + i] += ((x[j] || 0) * (1 - f) + (x[j + 1] || 0) * f) * win[i]; }
  }
  return gain(y.subarray(0, n), 0.5);
}
// the Rust Aetherplant Long Hall FDN (core/src/synth.rs process_long_hall_inplace): returns mono (L+R)/2 of the wet mix
function hall(x, rt60 = 8, wet = 0.6, damp = 3000) {
  const st = core.synthLongHall(x, x, SR, rt60, wet, damp, 0.6); if (!st) return x;
  const y = new Float32Array(st.left.length); for (let i = 0; i < y.length; i++) y[i] = (st.left[i] + st.right[i]) * 0.5; return y;
}
// a seamless loop of `len` seconds: the tail crossfaded into the head
function loop(x, len, xf = 1.5) {
  const n = sec(len), f = sec(xf), y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = x[i % x.length];
  for (let i = 0; i < f; i++) { const a = i / f; y[i] = y[i] * a + (x[(n + i) % x.length] || 0) * (1 - a); }
  return y;
}
function fade(x, inS = 0.01, outS = 0.05) { const y = x.slice(), a = sec(inS), b = sec(outS); for (let i = 0; i < a && i < y.length; i++) y[i] *= i / a; for (let i = 0; i < b && i < y.length; i++) y[y.length - 1 - i] *= i / b; return y; }
// the loudest windows of a recording (by RMS), spread out: slices for one-shots
function slices(x, len, count, minGap = 1.5) {
  const n = sec(len), w = sec(0.25), rms = []; for (let o = 0; o + n < x.length; o += w) { let s = 0; for (let i = o; i < o + n; i += 8) s += x[i] * x[i]; rms.push([s, o]); }
  rms.sort((a, b) => b[0] - a[0]); const out = [];
  for (const [, o] of rms) { if (out.every(p => Math.abs(p - o) > sec(minGap))) out.push(o); if (out.length >= count) break; }
  return out.map(o => fade(x.slice(o, o + n), 0.01, 0.08));
}
function env(x, attack, release) { const y = x.slice(), a = sec(attack), r = sec(release); for (let i = 0; i < a && i < y.length; i++) y[i] *= i / a; for (let i = 0; i < r && i < y.length; i++) y[y.length - 1 - i] *= i / r; return y; }

// ---------------------------------------------------------------- the set
const man = JSON.parse(readFileSync('assets/sfx/manifest.json', 'utf8'));
for (const k of Object.keys(man)) if (man[k].cat === 'under') delete man[k];
function wav(x) { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2); return b; }
function emit(name, kind, list, src) {
  const files = [];
  list.forEach((x, i) => {
    const f = `under/${name}_${i}.ogg`, p = join('assets/sfx', f), tmp = join(OUT, `_${name}_${i}.wav`);
    writeFileSync(tmp, wav(norm(x, kind === 'loop' ? 0.8 : 0.9)));
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', tmp, '-c:a', 'libopus', '-b:a', kind === 'loop' ? '24k' : '32k', '-application', 'audio', p]); if (r.status) throw new Error('ffmpeg ' + name);
    execFileSync('rm', [tmp]);
    files.push({ f, dur: +(x.length / SR).toFixed(3), src });
  });
  man[name] = { cat: 'under', kind, files };
  console.log(`${name}: ${files.length} ${kind} ${files.map(f => f.dur).join('/')} s  <- ${src}`);
}
const S = (ids) => ids.map(i => `commons:${SOURCES[i].title}`).join(' + ');
const carib = load('carib'), hump = load('hump'), humpAK = pitch(load('humpAK'), 0.5), beluga = load('beluga'), clicks = load('clicks'), slow = load('slowclicks'), sval = load('svalbard'), bloop = load('bloop'), up = load('upsweep'), chortle = load('chortle'), vapor = load('vapor'), river = load('river');

// beds (loops)
emit('uw_shallow', 'loop', [loop(mix(bp(granular(carib, 1.3, 90, 1, 0.4), 350, 9000), gain(hp(granular(chortle, 1.6, 40, 1.6, 0.6, 3), 1800), 0.25)), 18)], S(['carib', 'chortle']));    // sunlit fizz, clicks, lapping heard from below
emit('uw_ocean', 'loop', [loop(hall(mix(lp(pitch(sval, 0.5), 1200), gain(lp(granular(hump, 2, 120, 0.7, 0.3), 900), 0.6)), 9, 0.7, 1800), 20)], S(['svalbard', 'hump']));             // the vast low drone, far trills
emit('uw_deep', 'loop', [loop(hall(mix(lp(pitch(up, 0.25), 420), gain(lp(granular(bloop, 3, 160, 0.5, 0.2, 5), 300), 0.8), gain(lp(pitch(sval, 0.3), 260), 0.4)), 13, 0.85, 900), 20)], S(['upsweep', 'bloop', 'svalbard']));   // sub rumble, eerie swells
emit('uw_current', 'loop', [loop(bp(river, 150, 3200), 16)], S(['river']));                                                                                                           // the current
emit('uw_vent', 'loop', [loop(mix(lp(vapor, 4000), gain(lp(pitch(chortle, 0.7), 1500), 0.7)), 16)], S(['vapor', 'chortle']));                                                        // bubbling hiss by lava
emit('uw_kelp', 'loop', [loop(hp(granular(chortle, 1.2, 25, 2.1, 0.8, 11), 1500), 16)], S(['chortle']));                                                                             // rustle of weed in the current
emit('uw_cave', 'loop', [loop(hall(bp(pitch(chortle, 1.15), 400, 6000), 2.6, 0.6, 5000), 16)], S(['chortle']));                                                                      // drips into pools, close stone

// one-shots
emit('uw_call', 'sfx', [...slices(hump, 4, 2, 6).map(x => hall(lp(x, 2500), 6, 0.5, 2000)), ...slices(humpAK, 4, 1).map(x => hall(lp(x, 2200), 7, 0.55, 1800)), ...slices(beluga, 4, 2, 3).map(x => hall(lp(pitch(x, 0.8), 2600), 6, 0.5, 2200))], S(['hump', 'humpAK', 'beluga']));
emit('uw_click', 'sfx', [...slices(pitch(clicks, 2), 1, 3, 4).map(x => hp(x, 600)), ...slices(slow, 1.4, 2, 5).map(x => hp(x, 400))], S(['clicks', 'slowclicks']));                       // fish and far clicks
emit('uw_creak', 'sfx', [...slices(pitch(sval, 0.35), 3.5, 3, 5).map(x => hall(lp(x, 1600), 10, 0.6, 1200)), hall(lp(pitch(slices(beluga, 2, 1)[0], 0.3), 900), 11, 0.7, 900)], S(['svalbard', 'beluga']));   // metallic groans in the deep
emit('uw_swell', 'sfx', [...slices(pitch(up, 0.5), 6, 2, 8).map(x => env(hall(lp(x, 700), 12, 0.8, 800), 1.5, 2)), env(slices(hall(lp(granular(bloop, 4, 200, 0.45, 0.2, 9), 400), 14, 0.9, 600), 7, 1)[0], 2, 3)], S(['upsweep', 'bloop']));   // eerie tonal swells (dread)
emit('uw_bubble', 'sfx', slices(hp(chortle, 250), 0.6, 6, 1.2), S(['chortle']));                                                                                                       // one burst of bubbles
emit('uw_bubble_burst', 'sfx', slices(hp(chortle, 200), 1.6, 3, 4).map((x, i) => pitch(x, 0.9 + i * 0.1)), S(['chortle']));                                                            // a long breath's worth
emit('uw_pop', 'sfx', slices(hp(pitch(chortle, 1.6), 500), 0.16, 4, 0.8), S(['chortle']));                                                                                             // pops at the surface
emit('uw_sand', 'sfx', slices(lp(granular(vapor, 1.4, 60, 0.6, 0.5, 13), 1500), 2.4, 3, 2).map(x => env(x, 0.5, 0.8)), S(['vapor']));                                                   // sand shifting on the floor
emit('uw_breath', 'sfx', [mix(env(lp(pitch(slices(chortle, 1.4, 1)[0], 0.8), 2500), 0.05, 0.5), gain(env(lp(slices(vapor, 1.4, 1)[0], 3000), 0.1, 0.6), 0.5)), mix(env(lp(pitch(slices(chortle, 1.4, 2)[1], 0.85), 2500), 0.05, 0.5), gain(env(lp(slices(vapor, 1.4, 2)[1], 3000), 0.1, 0.6), 0.5))], S(['chortle', 'vapor']));   // the breath out on surfacing

writeFileSync('assets/sfx/manifest.json', JSON.stringify(man));
console.log('manifest:', Object.keys(man).filter(k => man[k].cat === 'under').length, 'under entries');
