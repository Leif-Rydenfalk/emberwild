// plan2d atlas: the world's political and cultural map, and its settlements.
//   cultures - large regions (one seed per ~7.7 km cell, the land at the seed picks the people: hearthfolk in
//              the temperate lands, the pale folk in the cold, dune folk in the hot dry lands, ...); each has
//              naming rules (src/lore CULTURES), a building style for structgen palettes, map colours, a faith
//   states   - the structures builder's realms (structgen/land.js realmOf, 4 x 4 landmark cells): capital,
//              banner, fate (fallen / rebuilding). A state's ruling power: its survivors, an empire faction
//              (src/empires, the seat cell it lies in) or no one. History: founding, the Sundering, the
//              Greying, the fall or the siege, the rekindling; a few legends tied to real places
//   burgs    - the landmark settlements, castles and manors structures.js builds (same cells, same spacing),
//              plus the old free cities; each with rank, population, wealth, habitability, culture, name
//   lakes    - the lakes worldgen carves (WorldGen._lake cells)
// Provinces are the burgs' catchments: a point belongs to the nearest burg (borders ragged by noise), its state
// is that burg's realm. Everything deterministic per seed and lazy per tile.
import { hash3 } from '../noise.js';
import { element } from './el.js';
import { REALM } from '../structgen/realm_grid.js';
import { realmOf } from '../structgen/land.js';
import { biomeGroup } from '../structgen/palette.js';
import { nameOf, placeOf, fullNameOf, mulberry } from '../lore/fragments.js';
import { FACTIONS, factionOfCell, SEAT_CELL } from '../empires/lore.js';
import { valleyPlan } from '../terrain/compose/valley.js';
import { networksNear } from '../terrain/crystal.js';

const SEA = 120, LM = 640, RS = REALM * LM, CG = 7680;   // landmark cell, realm (state) tile, culture cell
const rnd = (g, ...k) => mulberry((hash3(k[0] | 0, k[1] | 0, (k[2] | 0) + 7, g.seed + 62001) * 4294967296) >>> 0);
const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];

// ---------------- cultures ----------------
// style: structgen palette group + preferences (structgen/palette.js makePalette o.group / o.stone / wood / roof)
export const CULTURES = {
  hearth: { name: 'the hearthfolk', lore: 'hearth', style: { group: 'temperate', stone: 'grey', wood: 'oak', roof: 'thatch' }, col: [196, 150, 92], banner: 'crimson', faith: 'bell',
    forms: ['the Bell-Thanedom of {p}', 'the Reeveland of {p}', '{p} Hold', 'the March of {p}'] },
  pale: { name: 'the pale folk', lore: 'pale', style: { group: 'north', stone: 'rubble', wood: 'pine', roof: 'slate' }, col: [168, 190, 214], banner: 'azure', faith: 'frost',
    forms: ['the Frost-Hold of {p}', '{p} Longhall', 'the White March of {p}'] },
  dune: { name: 'the dune folk', lore: 'dune', style: { group: 'desert', stone: 'sand', wood: 'amber', roof: 'flat' }, col: [226, 190, 110], banner: 'gold', faith: 'sun',
    forms: ['the Well-Court of {p}', '{p} Sun-Kept', 'the Oasis Throne of {p}'] },
  tide: { name: 'the tide folk', lore: 'tide', style: { group: 'birch', stone: 'brick', wood: 'birch', roof: 'shingle' }, col: [96, 160, 176], banner: 'azure', faith: 'tide',
    forms: ['the Tide Court of {p}', 'the Harbour of {p}', '{p} Strand'] },
  root: { name: 'the root folk', lore: 'root', style: { group: 'jungle', stone: 'rubble', wood: 'canopy', roof: 'thatch' }, col: [92, 160, 86], banner: 'gold', faith: 'choir',
    forms: ['the Green Choir of {p}', '{p} Canopy', 'the Root-Moot of {p}'] },
  mire: { name: 'the mire folk', lore: 'mire', style: { group: 'wet', stone: 'rubble', wood: 'dusk', roof: 'thatch' }, col: [120, 132, 84], banner: 'sable', faith: 'fen',
    forms: ['the Fenmoot of {p}', '{p} Stilts', 'the Reed Court of {p}'] },
  aerie: { name: 'the aerie folk', lore: 'aerie', style: { group: 'north', stone: 'grey', wood: 'pine', roof: 'stone' }, col: [150, 140, 170], banner: 'azure', faith: 'wind',
    forms: ['the Eyrie of {p}', '{p} Heights', 'the Cloud-Hold of {p}'] },
  hush: { name: 'the hushed', lore: 'hush', style: { group: 'dark', stone: 'dusk', wood: 'dusk', roof: 'slate' }, col: [104, 96, 128], banner: 'sable', faith: 'quiet',
    forms: ['the Quiet March of {p}', '{p} Veil', 'the Shuttered Hold of {p}'] },
  keeper: { name: 'the Keepers of Lumen', lore: 'keeper', style: { group: 'birch', stone: 'brick', wood: 'birch', roof: 'slate' }, col: [236, 220, 150], banner: 'gold', faith: 'lamp',
    forms: ['the Lamp-Ward of {p}', '{p} Lens', 'the Ninth Lamp of {p}'] },
};
// faiths: the Kindle's folk faiths per culture; the Hunger's cults where an empire rules
export const FAITHS = {
  bell: { name: 'the Bell Faith', power: 'kindle', rite: 'a bell rung at dusk for every hearth' },
  frost: { name: 'the Hearth-Ward', power: 'kindle', rite: 'one fire kept through the winter, never let out' },
  sun: { name: 'the Sun-Kept Rite', power: 'kindle', rite: 'light carried down into the wells at noon' },
  tide: { name: 'the Tide Mother', power: 'kindle', rite: 'lamps set on the water for the drowned' },
  choir: { name: 'the Root Choir', power: 'kindle', rite: 'songs sung into the roots of the oldest tree' },
  fen: { name: 'the Reed Saints', power: 'kindle', rite: 'reed lanterns floated over the fen' },
  wind: { name: 'the Drift', power: 'kindle', rite: 'feathers given to the high wind' },
  quiet: { name: 'the Quiet Hour', power: 'kindle', rite: 'one hour a day without a word' },
  lamp: { name: 'the Nine Lamps', power: 'kindle', rite: 'wicks trimmed by the lens at first light' },
  hexwright_conclave: { name: 'the Rift Covenant', power: 'hunger', rite: 'lamps paid to the rift' },
  silt_throne: { name: 'the Silt Chalice', power: 'hunger', rite: 'silt drunk from the chalice' },
  unbelled_host: { name: 'the Horn of Want', power: 'hunger', rite: 'bells broken, horns blown' },
  shuttered_court: { name: 'the Shuttered Hour', power: 'hunger', rite: 'every window shut on the Heart' },
};
function cultureFromLand(g, x, z) {
  let water = 0, cold = 0, hot = 0, wet = 0, jungle = 0, dark = 0, high = 0, magic = 0, n = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const c = g.col(Math.round(x + i * 700), Math.round(z + j * 700)); n++;
    if (c.water > c.h) { water++; continue; }
    const grp = biomeGroup(g.biomes[c.biome].name);
    if (grp === 'north' || c.T < -0.35) cold++; else if (grp === 'desert' || grp === 'savanna') hot++; else if (grp === 'wet') wet++; else if (grp === 'jungle') jungle++; else if (grp === 'dark') dark++;
    if (c.h > 200) high++; if (c.magic > 0.5) magic++;
  }
  const land = n - water;
  if (land <= 2) return 'tide';
  if (magic >= 2) return 'keeper';
  const best = [['pale', cold], ['dune', hot], ['mire', wet], ['root', jungle], ['hush', dark], ['aerie', high - 1]].sort((a, b) => b[1] - a[1])[0];
  if (best[1] >= Math.max(2, land / 3)) return best[0];
  return water >= 3 ? 'tide' : 'hearth';
}
// the culture region of a point: nearest jittered seed (one per CG cell)
export function cultureAt(g, x, z) {
  const m = g._planCult || (g._planCult = new Map());
  const wx = x + g.nw3.n2(x / 2400, z / 2400) * 900, wz = z + g.nw4.n2(x / 2400, z / 2400) * 900;
  const gx = Math.floor(wx / CG), gz = Math.floor(wz / CG);
  let best = null, bd = 1e18;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const cx = gx + i, cz = gz + j, k = cx * 65537 + cz;
    let c = m.get(k);
    if (!c) {
      const sx = (cx + 0.2 + 0.6 * hash3(cx, 1, cz, g.seed + 62101)) * CG, sz = (cz + 0.2 + 0.6 * hash3(cx, 2, cz, g.seed + 62101)) * CG;
      const key = cultureFromLand(g, sx, sz);
      c = { key, x: Math.round(sx), z: Math.round(sz), cx, cz, id: 'atlas:culture:' + cx + ',' + cz, name: CULTURES[key].name };
      m.set(k, c);
    }
    const d = (wx - c.x) ** 2 + (wz - c.z) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

// ---------------- burgs (tile = one realm) ----------------
const POP = { hamlet: 40, village: 140, town: 480, city: 1500 }, GARRISON = { small: 20, medium: 60, large: 140, huge: 300 };
const HABIT = { temperate: 1, birch: 0.9, savanna: 0.7, north: 0.55, jungle: 0.5, wet: 0.45, dark: 0.35, desert: 0.3 };
function habitability(g, x, z) {
  const c = g.col(x, z);
  if (c.water > c.h) return 0;
  let v = HABIT[biomeGroup(g.biomes[c.biome].name)] ?? 0.5;
  if (c.river < 6) v += 0.3; else if (c.river < 20) v += 0.1;
  let coast = false; for (const [a, b] of [[60, 0], [-60, 0], [0, 60], [0, -60]]) { const n = g.col(x + a, z + b); if (n.water > n.h) coast = true; }
  if (coast) v += 0.2;
  if (c.h > 190) v -= 0.25; if (c.road) v += 0.1;
  return { v: Math.max(0.05, Math.min(1.6, v)), coast, river: c.river < 6 };
}
function buildBurgs(plan, rx, rz) {
  const g = plan.gen, st = g.st, out = [];
  const cul = cultureAt(g, (rx + 0.5) * RS, (rz + 0.5) * RS), C = CULTURES[cul.key];
  const stateId = 'atlas:state:' + rx + ',' + rz, used = new Set();
  const add = (s, src) => {
    const hb = habitability(g, s.x, s.z), r = rnd(g, s.x, s.z, 3);
    const rank = s.capital ? 'capital' : s.kind === 'castle' ? 'castle' : s.kind === 'manor' ? 'manor' : (s.size || 'village');
    const base = s.kind === 'castle' ? GARRISON[s.size] || 40 : s.kind === 'manor' ? 25 : POP[s.size] || 120;
    const former = Math.round(base * (0.6 + 0.8 * hb.v) * (0.8 + 0.4 * r()));
    const population = s.living ? Math.round(former * (s.state === 'rebuilding' ? 0.25 : 0.6)) : 0;
    const wealth = Math.round(100 * Math.min(1, (hb.v * 0.5 + (hb.river ? 0.15 : 0) + (hb.coast ? 0.15 : 0) + (s.capital ? 0.3 : 0)) * (s.living ? 1 : 0.35)));
    // half the places carry a founder's name (the culture's personal-name rules), half a land name
    const nm = k => { const h = Math.imul((s.id | 0) + k * 7919, 2654435761) ^ g.seed; return (h & 1) ? nameOf(C.lore, h) : placeOf(C.lore, h); };
    let name = nm(0);
    for (let k = 1; k < 12 && used.has(name); k++) name = nm(k);   // unique within the state (deterministic)
    used.add(name);
    const geom = { kind: 'circle', x: s.x, z: s.z, r: s.foot || s.r || 40 };
    out.push(element('burgs', 'burg', s.x + ',' + s.z, geom,
      { name, importBand: g.imp ? g.importDist(s.x, s.z) < 48 : false, kind: s.kind, size: s.size || null, rank, state: s.state || 'fallen', living: !!s.living, capital: !!s.capital, population, former, wealth, habit: +hb.v.toFixed(2), coast: hb.coast, river: hb.river, culture: cul.key, src, siteId: s.id, y: s.y },
      { culture: cul.key, people: C.lore, founded: hb.v > 0.8 ? 'lamp' : 'high_lumen', fate: s.state }, [stateId, cul.id]));
  };
  for (let i = 0; i < REALM; i++) for (let j = 0; j < REALM; j++) {
    const s = st._cell('landmark', rx * REALM + i, rz * REALM + j);
    if (s) add(s, 'landmark');
  }
  // the old free cities (structures.js settlement cells) whose centre lies in this realm
  const S = 3800;
  for (let gx = Math.floor(rx * RS / S); gx <= Math.floor(((rx + 1) * RS - 1) / S); gx++) for (let gz = Math.floor(rz * RS / S); gz <= Math.floor(((rz + 1) * RS - 1) / S); gz++) {
    const s = st._cell('settlement', gx, gz);
    if (s && Math.floor(s.x / RS) === rx && Math.floor(s.z / RS) === rz) add(Object.assign({ size: 'town', living: true, state: 'held', foot: (s.r || 40) + 18 }, s), 'settlement');
  }
  return out;
}

// ---------------- states (tile = one realm) ----------------
const ERA_ORDER = ['lamp', 'high_lumen', 'dimming', 'sundering', 'greying', 'long_dusk', 'kindling'];
function buildState(plan, rx, rz) {
  const g = plan.gen; let R = null; try { R = realmOf(g.st, rx, rz); } catch (e) { R = null; }
  const burgs = plan.tile('burgs', rx, rz);
  const cx = (rx + 0.5) * RS, cz = (rz + 0.5) * RS, cul = cultureAt(g, cx, cz), C = CULTURES[cul.key], r = rnd(g, rx, rz, 11);
  const id = 'atlas:state:' + rx + ',' + rz;
  const capital = burgs.find(b => b.params.capital) || burgs.slice().sort((a, b) => b.params.former - a.params.former)[0] || null;
  const realm = !!R;   // a realm of the structures builder (capital city, banner, fate)
  const fate = realm ? R.state : 'scattered';
  const seatCell = [Math.floor(cx / SEAT_CELL), Math.floor(cz / SEAT_CELL)], faction = factionOfCell(seatCell[0], seatCell[1], g.seed), F = FACTIONS[faction];
  let power, ruler, faith;
  if (fate === 'rebuilding') { power = 'survivors'; ruler = fullNameOf(C.lore, (rx * 7919 + rz * 104729) ^ g.seed); faith = C.faith; }
  else if (fate === 'fallen' && r() < 0.6) { power = faction; ruler = F.rank + ' ' + nameOf(F.culture, (rx * 31337 + rz) ^ g.seed); faith = faction; }
  else if (fate === 'fallen') { power = 'none'; ruler = null; faith = C.faith; }
  else { power = r() < 0.3 ? faction : 'none'; ruler = null; faith = power === 'none' ? C.faith : faction; }
  const placeName = capital ? capital.params.name : placeOf(C.lore, (rx * 92821 + rz * 68917) ^ g.seed);
  const name = realm ? pick(r, C.forms).replace('{p}', placeName) : 'the free holds of ' + placeName;
  // blight and war where the capital stands (the withered lands of worldgen)
  const cc = capital ? g.col(capital.geom.x, capital.geom.z) : g.col(Math.round(cx), Math.round(cz));
  const events = [];
  const ev = (era, kind, text, at, links = []) => events.push({ id: id + ':event:' + events.length, era, kind, text, at, links });
  const capRef = capital ? [capital.id] : [];
  const at = capital ? [capital.geom.x, capital.geom.z] : [Math.round(cx), Math.round(cz)];
  ev(r() < 0.5 ? 'lamp' : 'high_lumen', 'founding', `${C.name} raised ${placeName}`, at, capRef);
  ev('sundering', 'war', r() < 0.5 ? `${placeName} marched for the Lampward` : `${placeName} shut its gates on the Lens War`, at, capRef);
  if (cc.blight > 0.3 && !cc.war || r() < 0.35) ev('greying', 'plague', `the silt-sickness came to ${placeName}`, at, capRef);
  else ev('greying', 'endurance', `the bells of ${placeName} kept the Greying out`, at, capRef);
  for (const b of burgs) if (b.params.state === 'besieged') ev('long_dusk', 'siege', `${b.params.name} is besieged`, [b.geom.x, b.geom.z], [b.id]);
  if (fate === 'fallen') ev('long_dusk', 'fall', power !== 'none' ? `${placeName} fell to ${F.name}` : `${placeName} fell, and no one took it`, at, capRef);
  if (cc.war || burgs.some(b => b.params.kind === 'castle' && b.params.state === 'fallen')) ev('long_dusk', 'war', `${F.name} burned the march`, at, []);
  if (fate === 'rebuilding') ev('kindling', 'rebuilding', `fires are lit again in ${placeName}`, at, capRef);
  events.sort((a, b) => ERA_ORDER.indexOf(a.era) - ERA_ORDER.indexOf(b.era));
  // legends: a few, tied to real places (a lost burg, the valley's warden, a lumen growth, a battle)
  const legends = [];
  const lg = (kind, text, x, z, links = []) => legends.push({ id: id + ':legend:' + legends.length, kind, text, x, z, links });
  const lost = burgs.filter(b => !b.params.living && b.params.former > 100);
  if (lost.length) { const b = pick(r, lost); lg('lost_burg', pick(r, [`under ${b.params.name} the bells still ring at the wrong hour`, `${b.params.name} was not burned. it was emptied`, `count the doors of ${b.params.name}. one more than the houses`]), b.geom.x, b.geom.z, [b.id]); }
  try {
    const V = valleyPlan(g);
    if (V) { const H = V.pts[V.pts.length - 1]; if (Math.floor(H[0] / RS) === rx && Math.floor(H[1] / RS) === rz) lg('warden', 'the castle at the head of the valley was never taken. it was given', H[0], H[1], ['plan:valley']); }
  } catch (e) { /* no valley */ }
  try { for (const N of networksNear(g, rx * RS, rz * RS, (rx + 1) * RS, (rz + 1) * RS)) if (Math.floor(N.x / RS) === rx && Math.floor(N.z / RS) === rz) { lg('lumen', 'the stone here dreams of light. follow the pale marks down', N.x, N.z); break; } } catch (e) { /* none */ }
  const war = events.find(e => e.kind === 'war' && e.era === 'long_dusk');
  if (war && legends.length < 3) lg('battle', `the field remembers ${F.people}`, war.at[0], war.at[1], [war.id]);
  const geom = { kind: 'circle', x: capital ? capital.geom.x : Math.round(cx), z: capital ? capital.geom.z : Math.round(cz), r: RS * 0.6 };
  const ctxEra = fate === 'rebuilding' ? 'kindling' : 'long_dusk';
  const topic = events.some(e => e.kind === 'plague') ? 'plague' : events.some(e => e.kind === 'war' && e.era === 'long_dusk') ? 'war' : 'bell';
  return [element('atlas', 'state', rx + ',' + rz, geom,
    { name, rx, rz, realm, fate, power, powerName: power === 'survivors' ? 'its survivors' : power === 'none' ? 'no one' : FACTIONS[power].name, ruler, culture: cul.key, faith, faithName: FAITHS[faith].name,
      banner: realm ? R.heraldry : (capital?.params.siteId ?? 0) & 3, capital: capital ? capital.id : null, burgs: burgs.map(b => b.id), seatCell, faction },
    { people: C.lore, era: ctxEra, topic, events, legends }, [cul.id, ...(capital ? [capital.id] : [])])];
}

// ---------------- lakes (tile 520) ----------------
function buildLakes(plan, tx, tz) {
  const g = plan.gen, out = [];
  for (const size of [520, 160]) for (let gx = Math.floor(tx * 520 / size); gx <= Math.floor(((tx + 1) * 520 - 1) / size); gx++) for (let gz = Math.floor(tz * 520 / size); gz <= Math.floor(((tz + 1) * 520 - 1) / size); gz++) {
    const L = g._lake(gx, gz, size);
    if (L && Math.floor(L.x / 520) === tx && Math.floor(L.z / 520) === tz) out.push(element('water', 'lake', size + ':' + gx + ',' + gz, { kind: 'circle', x: Math.round(L.x), z: Math.round(L.z), r: Math.round(L.r) }, { level: L.lvl, depth: +L.depth.toFixed(1), mountain: L.mountain }));
  }
  return out;
}

// the atlas record at a point: province (nearest burg, ragged borders), state, culture, faith, power, story
function atlasAt(plan, x, z) {
  const g = plan.gen;
  const wx = x + g.nw3.n2(x / 700, z / 700) * 160, wz = z + g.nw4.n2(x / 700, z / 700) * 160;
  const rx = Math.floor(wx / RS), rz = Math.floor(wz / RS);
  let best = null, bd = 1e18;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of plan.tile('burgs', rx + i, rz + j)) {
    const d = (b.geom.x - wx) ** 2 + (b.geom.z - wz) ** 2 - (b.params.capital ? 2e5 : 0);
    if (d < bd) { bd = d; best = b; }
  }
  const [srx, srz] = best ? [Math.floor(best.geom.x / RS), Math.floor(best.geom.z / RS)] : [rx, rz];
  const state = plan.tile('atlas', srx, srz)[0];
  // the people of a place are its state's (names, building style); the land's own culture region is landCulture
  const land = cultureAt(g, x, z), cul = { key: state.params.culture, id: state.links[0] }, C = CULTURES[cul.key], c = g.col(Math.floor(x), Math.floor(z));
  const S = state.params;
  return {
    sea: c.water > c.h && c.h < SEA - 4,
    province: best ? { id: best.id, name: best.params.name, rank: best.params.rank, x: best.geom.x, z: best.geom.z } : null,
    state: { id: state.id, name: S.name, fate: S.fate, power: S.power, powerName: S.powerName, ruler: S.ruler, banner: S.banner, capital: S.capital },
    culture: { key: cul.key, id: cul.id, name: C.name, lore: C.lore, style: C.style, colour: C.col, banner: C.banner }, landCulture: land.key,
    faith: { key: S.faith, ...FAITHS[S.faith] },
    history: state.story.events, legends: state.story.legends,
    // ready-made context for src/lore fragmentFor / storyFor
    fragmentCtx: { people: C.lore, era: state.story.era, topic: state.story.topic },
  };
}

export const LAYERS = [
  { name: 'atlas', tile: RS, pad: RS, keep: 512, build: (p, tx, tz) => buildState(p, tx, tz), at: atlasAt },
  { name: 'burgs', tile: RS, pad: 320, keep: 512, build: buildBurgs },
  { name: 'water', tile: 520, pad: 120, keep: 2048, build: buildLakes },
];
