// Warlord generation: who the evil warlords of a world are. Deterministic by world seed and the warlord's index
// (the n-th warlord of a world is always the same person), pure data, no DOM, no game imports beyond the lore.
// Each warlord: a name in his people's tongue, a title and an epithet, a people (one of the dark factions of
// src/empires/lore.js), a temperament (cruel, cunning, zealous, hungry: it steers his strategy in src/realm/war.js), a
// domain and a seat (a fortress or cursed place far from spawn; the n-th rises further out), a history tied to the
// canon (the Sundering, the Greying, the Quiet One), lieutenants with names, and a banner (two colours and a sign).
// Nothing here is shown as text; the player meets it as banners, horns, worn lines on paper and what folk say.
import { nameOf, placeOf, rngOf, wear } from '../lore/fragments.js';
import { FACTIONS, FACTION_KEYS } from '../empires/lore.js';

export const TEMPERS = {
  cruel:   { burn: 1.0, siege: 0.7, raid: 1.2, risk: 0.6, word: 'burns what he cannot hold' },
  cunning: { burn: 0.3, siege: 1.1, raid: 0.8, risk: 0.3, word: 'waits until the walls are thin' },
  zealous: { burn: 0.6, siege: 1.0, raid: 0.7, risk: 0.9, word: 'marches for the dark itself' },
  hungry:  { burn: 0.5, siege: 0.8, raid: 1.4, risk: 0.5, word: 'takes the granaries first' },
};
export const TEMPER_KEYS = Object.keys(TEMPERS);
const EPITHETS = {
  cruel: ['the Flayer', 'Ash-hand', 'the Burner of Bells', 'Who Salts the Fields', 'the Red Winter', 'Skull-crowned'],
  cunning: ['the Patient', 'Who Counts the Wicks', 'the Grey Whisper', 'Lantern-thief', 'the Unseen Gate', 'Twice-sworn'],
  zealous: ['the Unlit', 'Voice of the Long Night', 'the Shutter-sworn', 'Who Closes Eyes', 'the Last Vigil', 'Herald of the Hollow'],
  hungry: ['the Gorger', 'Granary-wolf', 'the Ever-wanting', 'Bone-tithe', 'Who Eats the Harvest', 'the Black Mouth'],
};
const TITLES = ['Warlord', 'Tyrant', 'Dread Lord', 'Black Marshal', 'Overlord', 'Iron Despot', 'War-king', 'Lord of Hosts'];
const LIEUT_TITLES = ['Horn-captain', 'Banner-bearer', 'Hound-master', 'Siege-wright', 'Hex-marshal', 'Reaver-chief', 'Gaoler', 'Herald'];
const SEAT_KIND = ['fortress', 'black keep', 'cursed barrow', 'burned abbey', 'ash crater', 'drowned citadel', 'bone tower', 'shattered lens-tower'];
const SIGNS = ['closed eye', 'broken bell', 'black wick', 'nine skulls', 'red hand', 'antlered crown', 'cracked lens', 'iron horn'];
// dark banner pairs (field, charge) as 0xRRGGBB
const BANNERS = [[0x1a1418, 0xa02838], [0x100c14, 0x6a3aa0], [0x18140e, 0xc09030], [0x0c1012, 0x5a7a80], [0x201010, 0xe0d8c0], [0x0e0e0e, 0x7a1010], [0x141a10, 0x8aa040], [0x1c1420, 0xb0b0c8]];
// how the warlord's line runs back into the canon (short, worn; one is drawn per warlord)
const HISTORY = [
  ['sundering', 'his grandsires carried spears for the Lampward and were never paid'],
  ['sundering', 'he was born in the ash of a lens-tower that burned in the Sundering'],
  ['greying', 'his house held the granaries through the Greying and sold them dear'],
  ['greying', 'he drank from a well the Greying had touched and did not die'],
  ['taking', 'he swears the Quiet One left the sun to whoever takes it'],
  ['taking', 'he was a shutterer of the Eclipse who stayed when the Hollow One went into the Void'],
  ['dusk', 'he came out of the dusk-lands with no bell and no name'],
  ['dusk', 'his first host was the levies of a dead thane'],
];
const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];

// where the n-th warlord's seat lies: rings outward from spawn (the first far but reachable, later ones further)
export function seatPos(seed, n, spawn = { x: 0, z: 0 }) {
  const r = rngOf(((seed | 0) * 7919) ^ (n * 104729) ^ 0x3a17);
  const ring = 2400 + Math.sqrt(n) * 2600 + r() * 900, a = r() * Math.PI * 2;
  return { x: Math.round(spawn.x + Math.cos(a) * ring), z: Math.round(spawn.z + Math.sin(a) * ring) };
}

// the n-th warlord of world `seed` (deterministic). risen: the world hour he rose (filled by sim.js)
export function makeWarlord(seed, n, spawn = { x: 0, z: 0 }) {
  const r = rngOf(((seed | 0) * 2654435761) ^ (n * 40503) ^ 0x7e11);
  const faction = FACTION_KEYS[Math.floor(r() * FACTION_KEYS.length)], F = FACTIONS[faction];
  const culture = F.culture === 'hearth' ? (r() < 0.5 ? 'reaver' : 'hearth') : F.culture;
  const temper = TEMPER_KEYS[Math.floor(r() * TEMPER_KEYS.length)];
  const given = nameOf(culture, r), house = placeOf(culture, r);
  const title = r() < 0.5 ? F.rank : pick(r, TITLES), epithet = pick(r, EPITHETS[temper]);
  const pos = seatPos(seed, n, spawn), seatPlace = placeOf(culture, r), seatKind = pick(r, SEAT_KIND);
  const [era, line] = pick(r, HISTORY);
  const lieutenants = [];
  for (let k = 0, m = 2 + Math.floor(r() * 3); k < m; k++) lieutenants.push({ name: nameOf(k % 2 ? 'reaver' : culture, r), title: pick(r, LIEUT_TITLES), alive: true });
  const [field, charge] = BANNERS[Math.floor(r() * BANNERS.length)];
  return {
    id: n, seed: seed | 0, name: given, house, title, epithet, full: `${given} ${epithet}`, styled: `${title} ${given} of ${house}`,
    faction, people: F.people, culture, temper,
    seat: { x: pos.x, z: pos.z, name: `${seatPlace}`, kind: seatKind },
    domain: { x: pos.x, z: pos.z, r: 900 },
    history: { era, line, deed: pick(r, F.deeds), wants: F.wants },
    lieutenants, banner: { field, charge, sign: pick(r, SIGNS) },
    // live state (src/realm/war.js)
    risen: -1, fallen: false, banished: false, fell: null, wrath: 0, deeds: [], hostSize: 0, muster: 0, war: null, rest: 0, won: 0, lost: 0,
  };
}

// a worn line a scout, a refugee or a tablet might carry about him (only on paper or spoken, never on the HUD)
export function rumourOf(w, r = 1) {
  r = rngOf(r);
  const lines = [
    `the ${w.banner.sign} is on the road`,
    `${w.name.toLowerCase()} ${TEMPERS[w.temper].word}`,
    `${w.title.toLowerCase()} of ${w.house.toLowerCase()} has called the levies`,
    `they say ${w.history.line}`,
    `the ${w.seat.kind} at ${w.seat.name.toLowerCase()} is lit again`,
  ];
  return wear(pick(r, lines), r, 0.05);
}
