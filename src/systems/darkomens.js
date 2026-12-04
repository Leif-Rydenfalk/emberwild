// Dark Omens: the Dusk Bell, the Witching Hush and Dawn Relief (dark fantasy atmosphere).
// Grounded in Emberwild's canon (src/lore/world.js): the Hearthfolk ring their bells at dusk to loosen Soul Silt;
// dead settlements answer with silence or a single cracked toll; at the dead of night or on a New Moon outside home
// shelter, pale wicks rise off the ground; and surviving a red-moon or high-dread night awake brings a quiet dawn
// release as the sky remembers the sun.
// Costs one look every two seconds (40 ticks) in the Overworld; uses only soft site lookups so it never plans cold
// structures on the main thread. Pure helpers (bellKindFor, duskBell, witchingHush, dawnRelief, tickOmens) are tested.
import { system, SERVICES } from '../registry.js';
import { W, moonPhase } from '../weather.js';
import { hash3 } from '../noise.js';
import { playGhost } from '../audio/ghost.js';
import { state as rareState } from './rarenights.js';

export const OMEN_HOURS = {
  dusk: [11800, 12450],       // twilight: the Dusk Bell
  witching: [17600, 18600],   // deep midnight: the Witching Hush
  dawn: [23100, 23800],       // sunrise: Dawn Relief after enduring dread or a Red Moon
};
export const OMEN_CFG = {
  every: 40,
  surfaceY: 40,
  dreadDawnMin: 0.4,
  dawnClear: 0.25,
  homeSafe: 0.35,
  ruinTollChance: 0.5,
  moteMinD: 6,
  moteMaxD: 14,
};

export const OMEN_LINES = {
  livingBell: 'The dusk bell rings. Fire frees a wick; a bell loosens the silt.',
  redDawn: 'The sky remembers the sun. The red moon fades.',
};

// classify a structure site for the Dusk Bell: 'living' | 'belfry' | 'ruined' | null
export function bellKindFor(site) {
  if (!site) return null;
  const kind = String(typeof site === 'string' ? site : site.kind || site.type || '');
  const ruin = site.ruin || site.story?.ruin || site.plan?.story?.ruin || null;
  const occupied = site.state === 'occupied' || ruin === 'evil';
  if (occupied || ruin === 'looted' || /ruin|burned_farmstead|plague_pit|battlefield|grave/.test(kind)) return 'ruined';
  if (/lone_belfry|belfry|castle|citadel|tower|chapel|monastery|sanctum/.test(kind)) return 'belfry';
  if (/^(village|settlement|town|city|homestead|waystation|manor|estate)$/.test(kind)) {
    if (site.story?.living === false || site.plan?.story?.living === false) return 'ruined';
    return 'living';
  }
  return null;
}

export const omenState = {
  duskDay: -1,
  witchDay: -1,
  dawnDay: -1,
  toldLivingBell: false,
  toldRedDawn: false,
  nightPeakDread: 0,
  sawRedNight: false,
};

export function resetOmens(saved = null) {
  omenState.duskDay = saved?.duskDay ?? -1;
  omenState.witchDay = saved?.witchDay ?? -1;
  omenState.dawnDay = saved?.dawnDay ?? -1;
  omenState.toldLivingBell = !!saved?.toldLivingBell;
  omenState.toldRedDawn = !!saved?.toldRedDawn;
  omenState.nightPeakDread = saved?.nightPeakDread ?? 0;
  omenState.sawRedNight = !!saved?.sawRedNight;
}

const inWindow = (t, [a, b]) => t >= a && t <= b;
const seedOf = (g) => (g.gen?.seed ?? g.seed ?? 0) | 0;

function spawnMotes(g, color, count, rng) {
  const p = g.player?.pos, P = g.particles, w = g.world;
  if (!p || !P?.glints) return 0;
  let made = 0;
  for (let k = 0; k < count; k++) {
    const a = rng() * Math.PI * 2, d = OMEN_CFG.moteMinD + rng() * (OMEN_CFG.moteMaxD - OMEN_CFG.moteMinD);
    const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
    const top = w?.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(p.y) + 8) : p.y - 1;
    if (!(top > -1e8) || Math.abs(top - p.y) > 10) continue;
    P.glints(x, top + 1.15 + rng() * 1.1, z, color, 1, 0.22);
    made++;
  }
  return made;
}

function softSiteAt(g, p) {
  try {
    if (g.gen?.structureAtSoft) return g.gen.structureAtSoft(0, Math.floor(p.x), Math.floor(p.z));
    if (g.gen?.structureAt && !g.gen?.st?.softOk) return g.gen.structureAt(0, Math.floor(p.x), Math.floor(p.z));
  } catch { /* worldgen not ready */ }
  return null;
}

function placeInfo(g, p) {
  let evil = 0, home = 0;
  try {
    const e = SERVICES.power?.evilAt?.(g, p.x, p.y, p.z, true);
    if (e) {
      evil = e.evil || 0;
      if (e.field && e.field.good > 0.2) home = e.field.good * (0.5 + 0.5 * (e.field.enclosure || 0));
    }
  } catch { /* power service not ready */ }
  return { evil, home };
}

// The Dusk Bell: tolls once at twilight if near a living settlement, belfry/keep, or (half the time) a ruined place.
export function duskBell(g, day = W.day) {
  const p = g.player?.pos;
  if (!p || p.y < OMEN_CFG.surfaceY || omenState.duskDay === day) return null;
  const site = softSiteAt(g, p);
  let kind = bellKindFor(site);
  if (!kind && g.audio?.moods?.place === 'town') kind = 'living';
  else if (!kind && g.audio?.moods?.place === 'castle') kind = 'belfry';
  else if (!kind && g.audio?.moods?.place === 'ruins') kind = 'ruined';
  if (!kind) return null;
  omenState.duskDay = day;
  if (kind === 'ruined' && hash3(day | 0, 509, 19, seedOf(g)) >= OMEN_CFG.ruinTollChance) return 'silent';
  const pos = site && Number.isFinite(site.x) && Number.isFinite(site.z)
    ? { x: site.x + 0.5, y: p.y + 8, z: site.z + 0.5 }
    : { x: p.x + 18, y: p.y + 8, z: p.z - 14 };
  if (kind === 'living') {
    g.audio?.play?.('bell', { pitch: 0.92, pos });
    if (!omenState.toldLivingBell) { omenState.toldLivingBell = true; g.ui?.toast?.(OMEN_LINES.livingBell, 'lore'); }
  } else if (kind === 'belfry') {
    g.audio?.play?.('bell', { pitch: 0.62, pos });
  } else {
    if (!playGhost(g, 'toll', pos, 0.045)) g.audio?.play?.('bell', { pitch: 0.45, pos });
  }
  g.events?.emit?.('omen', { kind: 'dusk_bell', bell: kind, day });
  return kind;
}

// The Witching Hush: at the dead of night outside a safe hearth, pale wicks drift up from the dark;
// on a New Moon or in cursed land, a faint distant Hush sound answers.
export function witchingHush(g, day = W.day, rng = Math.random) {
  const p = g.player?.pos;
  if (!p || omenState.witchDay === day) return null;
  if (g.world?.skyExposed && !g.world.skyExposed(Math.floor(p.x), Math.floor(p.y) + 1, Math.floor(p.z))) return null;
  const { evil, home } = placeInfo(g, p);
  if (home >= OMEN_CFG.homeSafe) return null;
  const newMoon = moonPhase(g) === 4;
  const dread = Math.max(g.player?.dread || 0, evil);
  if (!newMoon && dread < 0.25 && rareState.on !== 'red') return null;
  omenState.witchDay = day;
  const a = rng() * Math.PI * 2, r = 18 + rng() * 16;
  const pos = { x: p.x + Math.cos(a) * r, y: p.y + 1.5, z: p.z + Math.sin(a) * r };
  const sound = newMoon ? 'dread' : 'whisper';
  if (!playGhost(g, sound, pos, 0.035 + 0.025 * Math.min(1, dread))) g.audio?.play?.('whisper');
  const motes = spawnMotes(g, newMoon ? 0xa4c8e8 : 0xc0b8dc, newMoon ? 6 : 4, rng);
  g.events?.emit?.('omen', { kind: 'witching_hush', newMoon, dread: +dread.toFixed(2), motes, day });
  return { newMoon, sound, motes };
}

// Dawn Relief: surviving a Red Moon or high-dread night awake outdoors gently lifts lingering dread and warms the air.
export function dawnRelief(g, day = W.day, rng = Math.random) {
  const p = g.player;
  if (!p?.pos || p.dead || omenState.dawnDay === day) return null;
  const hard = omenState.sawRedNight || omenState.nightPeakDread >= OMEN_CFG.dreadDawnMin;
  if (!hard) return null;
  if (g.world?.skyExposed && !g.world.skyExposed(Math.floor(p.pos.x), Math.floor(p.pos.y) + 1, Math.floor(p.pos.z))) return null;
  omenState.dawnDay = day;
  const redNight = omenState.sawRedNight;
  if (p.dread > 0) p.dread = +Math.max(0, p.dread - OMEN_CFG.dawnClear).toFixed(4);
  const motes = spawnMotes(g, 0xffd888, 6, rng);
  if (redNight && !omenState.toldRedDawn) { omenState.toldRedDawn = true; g.ui?.toast?.(OMEN_LINES.redDawn, 'lore'); }
  g.events?.emit?.('omen', { kind: 'dawn_relief', redNight, peakDread: +omenState.nightPeakDread.toFixed(2), motes, day });
  omenState.nightPeakDread = 0;
  omenState.sawRedNight = false;
  return { redNight, motes };
}

export function tickOmens(g, day = W.day, rng = Math.random) {
  if (!g?.player?.pos || (g.world?.dim | 0) !== 0 || g.rules?.darkOmens === false) return null;
  const t = ((g.time | 0) % 24000 + 24000) % 24000;
  // track whether the player endured a dark or red-moon night awake
  if (t >= 12800 && t < 23100) {
    omenState.nightPeakDread = Math.max(omenState.nightPeakDread, g.player.dread || 0);
    if (rareState.on === 'red') omenState.sawRedNight = true;
  } else if (t > 1200 && t < 11000) {
    // midday resets night memory cleanly if dawn relief was skipped (e.g. player slept or stayed underground)
    omenState.nightPeakDread = 0;
    omenState.sawRedNight = false;
  }
  if (inWindow(t, OMEN_HOURS.dusk)) return duskBell(g, day);
  if (inWindow(t, OMEN_HOURS.witching)) return witchingHush(g, day, rng);
  if (inWindow(t, OMEN_HOURS.dawn)) return dawnRelief(g, day, rng);
  return null;
}

export const darkOmens = system({
  name: 'dark_omens',
  tick(g) { if (g.ticks % OMEN_CFG.every === 13) tickOmens(g); },
  save: () => ({ ...omenState }),
  load(o) { resetOmens(o); },
});
