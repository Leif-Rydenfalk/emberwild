// The living dark powers of a mostly dead world: four empires that rose out of the Sundering and the Greying and
// still build, recruit and march. This is the truth behind their seats (src/structgen/empire.js) and their
// strategy (src/empires/sim.js); none of it is ever shown as text. The player meets it as places (a seat's
// throne, war table and summoning circle), banners, horns in the distance and the rare worn line on a tablet.
//
// Uniqueness rules (tested): every seat in a world has its own name, ruler and relic; a faction never holds two
// seats closer than FACTION_GAP; the archetype (mansion, citadel, cathedral) follows the faction but the plan is
// drawn per seat (wings, towers, rooms, garden), so no two seats are alike.
import { nameOf, placeOf, rngOf, wear } from '../lore/fragments.js';
import { hash3 } from '../noise.js';

export const FACTIONS = {
  hexwright_conclave: {
    name: 'The Hexwright Conclave', people: 'hexwrights', culture: 'reaver', archetype: { mansion: 5, cathedral: 1 },
    stone: 'gloom', wood: 'dusk', glass: 'purple_stained_glass', banner: 'sable', accent: 'purple',
    troops: { reaver: 3, cleaver: 3, hexwright: 1, gloom_magus: 1, ironhorn: 0.5 },
    magic: ['curse', 'spirits', 'omen'],
    wants: 'every lamp and lumen left in the world, paid to the rift for its favour',
    sundering: 'their founders marched for the Lampward, burned the Eclipse towers and kept the rift shards they found inside',
    deeds: ['the burning of the shuttered towers', 'the night the levies went unpaid', 'the first wisp called from a shard'],
    seat: ['Hall', 'Manse', 'House', 'Lodge'], rank: 'Magister',
  },
  silt_throne: {
    name: 'The Silt Throne', people: 'silt-lords', culture: 'hearth', archetype: { cathedral: 5, mansion: 1 },
    stone: 'bone', wood: 'dusk', glass: 'black_stained_glass', banner: 'sable', accent: 'black',
    troops: { reaver: 2, cleaver: 2, gloom_magus: 2, bog_crone: 1, hexwright: 0.5 },
    magic: ['wither', 'risen', 'corrupt'],
    wants: 'to hold every wick that cannot rise, and so be the only Round that is left',
    sundering: 'wick-readers of the Lampward who learned to hold a dying wick back from rising, and bled both sides of the war',
    deeds: ['the ossuary of the ninth winter', 'the silt drawn up from the plague pits', 'the vigil that never ended'],
    seat: ['Cathedral', 'Ossuary', 'Chantry', 'Vigil'], rank: 'Silt-Lord',
  },
  unbelled_host: {
    name: 'The Unbelled Host', people: 'reavers', culture: 'reaver', archetype: { citadel: 5, mansion: 1 },
    stone: 'basalt', wood: 'dusk', glass: 'red_stained_glass', banner: 'sable', accent: 'red',
    troops: { reaver: 4, cleaver: 3, ironhorn: 1, gloom_magus: 0.5 },
    magic: ['horns', 'darkness', 'siege'],
    wants: 'the Bell-Thrones\' land, every bell broken, and the levies\' debt paid in blood',
    sundering: 'the levies left unpaid when the war ended, who turned their spears on the thanes who had raised them',
    deeds: ['the breaking of the great bell', 'the march of the unpaid', 'the siege that starved a keep'],
    seat: ['Hold', 'Citadel', 'Bastion', 'Fastness'], rank: 'Warlord',
  },
  shuttered_court: {
    name: 'The Shuttered Court', people: 'shutterers', culture: 'pale', archetype: { citadel: 2, cathedral: 3 },
    stone: 'dusk', wood: 'dusk', glass: 'black_stained_glass', banner: 'sable', accent: 'black',
    troops: { cleaver: 3, reaver: 2, gloom_magus: 2, hexwright: 1 },
    magic: ['darkness', 'spirits', 'corrupt'],
    wants: 'to put out the last lamps so the world may sleep, as the Eclipse once covered the Heart',
    sundering: 'Eclipse shutterers who would not follow the Quiet One into the Void and stayed to finish the night',
    deeds: ['the hour no lamp was lit', 'the closing of the eyes', 'the court that stayed'],
    seat: ['Spire', 'Court', 'Cloister', 'Shutter'], rank: 'Shutterer',
  },
};
export const FACTION_KEYS = Object.keys(FACTIONS);
export const FACTION_GAP = 6000;
export const SEAT_CELL = 9000;    // structures.js STORY_SITES.empire_seat.cell (an outpost serves the seat of its seat cell)   // one faction's seats lie at least this far apart (else the seat is held by another)

const SEAT_NOUN = { mansion: ['Hall', 'Manse', 'House', 'Lodge'], citadel: ['Hold', 'Citadel', 'Bastion', 'Fastness'], cathedral: ['Cathedral', 'Ossuary', 'Chantry', 'Spire'] };
const SEAT_WORDS = ['of the Black Banner', 'of the Closed Eye', 'of Nine Skulls', 'of the Unlit', 'of the Ash Vow', 'of the Last Wick', 'of the Broken Bell', 'of Grey Silt'];
const RELICS = ['the Omen Standard', 'the Wick-Cage', 'the Shard Crown', 'the Silt Chalice', 'the Unrung Bell', 'the Shutter Key', 'the Black Lens', 'the Ninth Skull'];

const hpick = (a, h) => a[Math.floor(h * a.length) % a.length];
// the faction of the seat in world cell (gx, gz): a Latin square over the cells, (gx + 2 gz + o) mod 4, so the
// eight neighbouring cells always hold other factions and one faction's seats lie two cells (> FACTION_GAP) apart
export function factionOfCell(gx, gz, seed) {
  const o = Math.floor(hash3(7, 41, 3, seed + 9091) * 4), n = FACTION_KEYS.length;
  return FACTION_KEYS[(((gx + 2 * gz + o) % n) + n) % n];
}

// the whole story of one seat (deterministic by id and world seed): who holds it, what they want, what they did
export function seatLore(id, seed, faction = null) {
  const r = rngOf((id * 2654435761) ^ (seed * 40503) ^ 0x5eed);
  const fk = faction && FACTIONS[faction] ? faction : FACTION_KEYS[Math.floor(r() * FACTION_KEYS.length)];
  const F = FACTIONS[fk];
  const arch = wpick(r, F.archetype);
  const place = placeOf(F.culture, r), ruler = nameOf(F.culture, r), deed = F.deeds[Math.floor(r() * F.deeds.length)];
  const nouns = SEAT_NOUN[arch].concat(F.seat.filter(w => !Object.values(SEAT_NOUN).flat().includes(w)));
  const name = place + ' ' + nouns[Math.floor(r() * nouns.length)] + (r() < 0.5 ? ' ' + SEAT_WORDS[Math.floor(r() * SEAT_WORDS.length)] : '');
  const relic = RELICS[Math.floor(r() * RELICS.length)] + ' of ' + place;
  // inscriptions: short, worn, never explaining (tablets in the seat)
  const raw = [
    'by order of the ' + F.rank.toLowerCase(),
    ruler.toLowerCase() + ' keeps the ' + (arch === 'cathedral' ? 'vigil' : arch === 'citadel' ? 'gate' : 'house'),
    deed, 'no lamp past the gate', 'count the wicks', 'the banner goes before', 'march at the horn',
  ];
  const lines = raw.map(s => wear(s, r, 0.06)).slice(0, 4 + Math.floor(r() * 3));
  return { id, faction: fk, factionName: F.name, archetype: arch, name, ruler: ruler + ' the ' + F.rank, rank: F.rank, relic, wants: F.wants, sundering: F.sundering, deed, lines, people: F.people };
}
function wpick(r, w) { const e = Object.entries(w); let t = 0; for (const [, x] of e) t += x; let u = r() * t; for (const [k, x] of e) { u -= x; if (u <= 0) return k; } return e[0][0]; }

// a story object shaped like structgen/story.js storyFor (living, pristine, sable heraldry) plus the empire
export function seatStory(kind, lore, o = {}) {
  return {
    kind, lore: null, empire: lore, faction: lore.faction, state: 'living', fate: 'living', living: true, people: lore.people, era: 'after',
    who: lore.ruler, purpose: lore.wants, event: lore.deed, signs: new Set(['banners', 'cages', 'skulls']), lootHints: [['elixir_death', 2], ['undying_knot', 0.3], ['raider_pennant', 2]],
    title: lore.name, secret: null, names: [lore.ruler], lines: lore.lines.slice(), flags: {}, side: 0, severity: 0, age: 'pristine', heraldry: 3, outpost: !!o.outpost,
  };
}
export { hpick };
