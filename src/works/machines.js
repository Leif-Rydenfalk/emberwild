// Powered builds: the machines on the one surroundings model (src/works/surround.js). Each machine is a profile
// (what counts, how much, when it wakes) plus its effects; all are quiet until sought and exactly classic bare.
//
//  forge     every kiln (kiln, fast ore kiln, food oven). Needs something burning by it. Lava beside and near it,
//            magma, soul fire, fire, the walls and roof round it (any masonry; forge bricks most, wood a little), a
//            chimney, bellows, anvils, a second kiln, shelves (a library-forge: tool racks most) and the place's power.
//            Effects in src/magic/forge.js (speed, fuel, extra ingots, forge-only melts, empowered metal).
//  enchant   the enchanting table. The classic ring stays classic (15 shelves = level 30); the HALL wakes with shelves
//            beyond the ring, any special shelf (crystal, relic, potion) or holy and dark things, and then the room,
//            the candles, the books and the place deepen the table's field (src/enchant.js growField: higher
//            modified levels, flatter rarities, the place's lean).
//  brew      the brewing stand. Wakes with a cauldron or a potion shelf near. Cauldrons, potion shelves, books, water,
//            a fire under, the room and the place: faster brews, fuel that lasts, potions that last longer (ess-free:
//            stack.bh 1..3, +15% duration each).
//  mill      the millstone (src/content/works.js). Runs only on running water beside it or on wind (open sky, height
//            and sails of wool); grinds grain to flour, cobble to gravel to sand, bone to more meal, ore blocks to two
//            raw ores. A bare millstone in a cellar does nothing; a great mill is about three times a small one.
// Numbers are ideas, not law: tuned to feel right in play (README "Powered builds and machinery").
import { strength, meterOf, labelOf } from './surround.js';

const sat = (x, h) => 1 - Math.exp(-Math.max(0, x) / h);
// term: [weight, half, x(s)?, ease]
export const PROFILES = {
  forge: {
    need: s => s.heat > 0.05,
    first: 'heatAdj',
    terms: {
      heatAdj: [0.55, 2.5],                           // lava, magma, fire right by it
      heat: [0.45, 8],                                // and around it (a lava moat, braziers)
      wall: [0.4, 30],                                // walls and roof of anything solid (masonry 1, obsidian 1.3, forge bricks 2, wood 0.5)
      encl: [0.3, 0.5],                               // closed in
      chimney: [0.25, 4],
      bellows: [0.2, 1.2],
      smithy: [0.18, 1],
      station: [0.15, 1.2],
      shelf: [0.15, 6, s => s.shelf + 0.5 * s.tool],  // a library-forge; tool racks count half again
      deco: [0.4, 0.35, s => s.deco || 0],            // what the place looks like and is made of (src/works/place.js placePower)
    },
    place: 0.75, scale: 2,
    labels: [[0, 'Kiln'], [0, 'Hot kiln'], [0.25, 'Forge'], [0.48, 'Great furnace'], [0.7, 'Legend forge']],
    top: ['Hellforge', 'Sunforge'],
  },
  enchant: {
    // ring: the classic ring's own shelves (shelves.js enchantPower), set on s by the caller
    need: s => (s.extraBook || 0) > 0.5 || s.crystal + s.relic + s.potion > 0 || s.holy + s.dark >= 2 || (s.deco || 0) >= 0.3,
    first: 'extraBook',
    terms: {
      extraBook: [0.5, 14, s => s.extraBook || 0],    // shelves beyond the classic ring
      special: [0.45, 4, s => 1.2 * s.crystal + s.relic + 0.6 * s.potion],
      candle: [0.18, 5, s => s.holy + s.dark],
      encl: [0.2, 0.5],
      wall: [0.12, 40],
      magic: [0.2, 30, s => s.magic || 0],            // enchanted books and gear kept near (shelves.js magicNear)
      deco: [0.4, 0.35, s => s.deco || 0],            // a marble library, art, wealth (placePower)
    },
    place: 0.6, scale: 1.6,
    labels: [[0, 'Enchanting Table'], [0, 'Study'], [0.3, 'Library'], [0.46, 'Great library'], [0.75, 'Arcane hall']],
    top: ['Black library', 'Holy hall'],
  },
  brew: {
    need: s => s.cauldron > 0 || s.potion > 0,
    first: 'cauldron',
    terms: {
      cauldron: [0.4, 2],
      potion: [0.4, 5],
      book: [0.15, 8],
      water: [0.1, 3],
      heat: [0.12, 1.5],
      encl: [0.15, 0.5],
      candle: [0.12, 4, s => s.holy + s.dark],
      deco: [0.3, 0.35, s => s.deco || 0],
    },
    place: 0.45, scale: 1.4,
    labels: [[0, 'Brewing Stand'], [0, 'Still room'], [0.28, 'Brewery'], [0.42, 'Brewing hall'], [0.72, "Alchemist's hall"]],
    top: ['Poisoner\'s hall', 'Healer\'s hall'],
  },
  mill: {
    // wind: open sky over it and height; water: running water beside it
    need: s => s.flow > 0.4 || windOf(s) > 0.05,
    first: 'flow',
    terms: {
      flow: [0.7, 3],
      wind: [0.55, 0.5, s => windOf(s)],
      sail: [0.35, 8, s => windOf(s) > 0.05 ? s.sail : 0],
      wall: [0.15, 25],                               // the mill house and its frame
      smithy: [0.06, 1],                              // gears (a grindstone)
      deco: [0.1, 0.4, s => s.deco || 0],
    },
    place: 0.15, scale: 1.3,
    labels: [[0, 'Millstone'], [0, 'Quern'], [0.3, 'Mill'], [0.55, 'Great mill']],
  },
};
// wind at a millstone: open sky above it (at least 6) and height over the sea (64)
export function windOf(s) { return (s.sky || 0) < 6 ? 0 : +Math.min(1, Math.max(0, ((s.y || 0) - 66) / 40) * Math.min(1, (s.sky || 0) / 12)).toFixed(3); }

export const KINDS = Object.keys(PROFILES);
// the strength record of a machine from a scan and a place: { S, tier, label, lean, power, parts, next, meter }
export function machineOf(kind, s, place = null) {
  const P = PROFILES[kind]; if (!P) return null;
  const r = strength(P, s, place);
  r.kind = kind; r.meter = +meterOf(P, r.S).toFixed(3);
  return r;
}
export const labelFor = (kind, S, lean = 0) => labelOf(PROFILES[kind], S, lean);

// ---- enchant hall: the table's field deepened (enchant.js placeBias reads power, good, dark, mag)
export const HALL = { POWER: 0.55, LEAN: 0.35, NEUTRAL: 0.06 };
export function hallField(field, h) {
  if (!h || !(h.S > 0)) return field;
  const f = field || { asp: {}, mag: 0, power: 0 };
  const lean = h.lean || 0;
  return { ...f, power: +(1 - (1 - (f.power || 0)) * (1 - HALL.POWER * h.S)).toFixed(4), mag: Math.max(f.mag || 0, HALL.NEUTRAL),
    good: +Math.min(1, (f.good || 0) + HALL.LEAN * h.S * Math.max(0, lean)).toFixed(4), dark: +Math.min(1, (f.dark || 0) + HALL.LEAN * h.S * Math.max(0, -lean)).toFixed(4), hall: h.S };
}

// ---- brew hall
export const BREW = { SPEED: 1.5, FUEL_KEEP: 0.4, DUR: 0.15 };
export const brewGrade = S => S >= 0.72 ? 3 : S >= 0.42 ? 2 : S >= 0.28 ? 1 : 0;
// extra ticks a brew advances this tick (fractional, rolled): the brew takes BREW_TICKS / (1 + SPEED x S)
export const brewSpeed = S => 1 + BREW.SPEED * Math.max(0, S || 0);
export const brewDurMul = st => 1 + BREW.DUR * Math.min(3, st?.bh | 0);

// ---- mill
export const MILL = { NEED: 200, RATE: 2.5 };
// input name -> [output name, count, extra chance at full strength, min S]
export const MILL_RECIPES = {
  wheat: ['wheat_flour', 1, 0.5, 0], rye: ['wheat_flour', 1, 0.3, 0], barley: ['wheat_flour', 1, 0.3, 0], oats: ['wheat_flour', 1, 0.3, 0],
  cobblestone: ['gravel', 1, 0, 0], gravel: ['sand', 1, 0.15, 0], bone: ['bone_meal', 4, 0.5, 0], stone: ['cobblestone', 1, 0, 0],
  iron_ore: ['raw_iron', 2, 0.5, 0.3], copper_ore: ['raw_copper', 3, 1, 0.3], gold_ore: ['raw_gold', 2, 0.5, 0.3],
  coal_ore: ['coal', 2, 0.5, 0.3], azurite_ore: ['azurite', 6, 2, 0.3], wool: ['string', 4, 0, 0], white_wool: ['string', 4, 0, 0],
};
// progress per tick at strength S (0 = it does not turn)
export const millRate = S => S > 0 ? MILL.RATE * S : 0;
// -> { out name, n } for one item at S, roll 0..1; null when the mill cannot grind it (yet)
export function millResult(inName, S, roll = 0.5) {
  const r = MILL_RECIPES[inName]; if (!r || !(S > 0) || S < r[3]) return null;
  const x = r[2] * S, extra = Math.floor(x) + (roll < x - Math.floor(x) ? 1 : 0);
  return { out: r[0], n: r[1] + extra };
}

// ---- what a station is to the kingdom's sim (SERVICES.works.serviceOf): a smith's goods, a mill's flour, a
// library's scholars. One factor each, 1 at a bare station, never more than 1.6: the sim keeps its own economy.
export const serviceOf = (kind, S) => {
  const s = Math.max(0, Math.min(1, S || 0));
  return { speed: +(1 + 0.6 * s).toFixed(3), quality: +(1 + 0.5 * s * s).toFixed(3), grade: Math.round(4 * s) };
};
export { sat };
