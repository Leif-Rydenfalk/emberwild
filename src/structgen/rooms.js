// Rooms with a purpose (Leif 2026-12-03: "the modular procedural building and accessories and rooms with purpose system.
// each room in the generation system has purpose. every thing like a farm too. and everything connects together all of the
// things someone needs to live there"; earlier: "each room and each part of the structure its own system and module with
// its own properties and random generation").
//
// A household (how many live there, their trade, their wealth) asks for what a person needs to live: sleep, cook, eat,
// heat, light, store, water, wash, work, grow food, waste. A room module (defineRoom) declares the needs it serves, the
// floor it likes, the least width it takes along the house and the furniture generator that fills it (interior.js). The
// program (programFor) turns the household into rooms, composeHouse sizes a house round them (homesteads), and layoutFloors
// cuts every storey into bays along the ridge, one room each, joined by real doors in plank partitions, the front door into
// the hearth room and the stair (or ladder) in an end bay, so every room is reached on foot from the front door. What a
// house cannot hold falls to another room (a pantry's shelves into the kitchen) or to the yard (yard.js: the well, the
// privy, the woodpile, the fields), and the house's record names where each need is met.
// Worlds since siteRules 5 only (siterules.js); deterministic: every draw from the household's own seeded stream.

export const NEEDS = ['sleep', 'cook', 'eat', 'heat', 'light', 'store', 'water', 'wash', 'work', 'grow', 'waste'];
// the needs a house itself must meet; the rest the yard or the village does (yard.js YARD_SERVES)
export const HOUSE_NEEDS = ['sleep', 'cook', 'eat', 'heat', 'light', 'store'];

export const ROOMS = Object.create(null);
// def: { needs, furnish (interior.js room type), min (least interior width along the ridge), pref (the width a composed
//        house gives it; a bedroom one more for each bed past the first), floor: ground|upper|any,
//        weight (share of spare width), opts(hh, room) -> furnish options }
export function defineRoom(name, def) { return (ROOMS[name] = Object.assign({ name, needs: [], min: 3, floor: 'any', weight: 1, opts: () => ({}) }, def)); }

// the one room of a small home: bed, hearth, table, chest all in one
defineRoom('living', { needs: ['sleep', 'cook', 'eat', 'heat', 'light', 'store'], furnish: 'cottage', min: 4, pref: 6, floor: 'ground', weight: 3, opts: (hh, r) => ({ beds: r.beds ?? hh.n, fire: true, noFootChest: true }) });
// the hearth room: the fire, the oven, the table, the pot; the front door opens into it
defineRoom('hearth', { needs: ['cook', 'eat', 'heat', 'light'], furnish: 'kitchen', min: 4, pref: 5, floor: 'ground', weight: 3, opts: hh => ({ hearth: true, fire: true, seats: hh.n }) });
defineRoom('bedroom', { needs: ['sleep', 'light'], furnish: 'bedroom', min: 3, pref: 4, floor: 'upper', weight: 2, opts: (hh, r) => ({ beds: r.beds }) });
defineRoom('pantry', { needs: ['store'], furnish: 'pantry', min: 3, pref: 3, floor: 'ground', weight: 0.6 });
defineRoom('workshop', { needs: ['work'], furnish: 'workshop', min: 3, pref: 4, floor: 'ground', weight: 2, opts: hh => ({ items: hh.items }) });
defineRoom('wash', { needs: ['wash', 'water'], furnish: 'wash', min: 3, pref: 3, floor: 'any', weight: 0.5 });
defineRoom('study', { needs: ['light'], furnish: 'library', min: 3, pref: 4, floor: 'upper', weight: 1 });
defineRoom('shrine', { needs: [], furnish: 'shrine', min: 3, pref: 3, floor: 'any', weight: 0.5 });
defineRoom('store', { needs: ['store'], furnish: 'storeroom', min: 3, pref: 3, floor: 'ground', weight: 1 });

// how much a household holds on to a room when the house is too small for all
const KEEP = { hearth: 100, living: 100, bedroom: 80, workshop: 70, pantry: 40, store: 30, wash: 20, study: 10, shrine: 5 };
// where a dropped room's needs go (a pantry's shelves into the kitchen, a workshop's bench by the hearth)
const FALLBACK = { pantry: 'hearth', store: 'hearth', workshop: 'hearth', wash: null, study: null, shrine: null };

// how many live in a house of a role, and what they do
const PEOPLE = { hut: [1, 2], cottage: [1, 3], farmhouse: [2, 5], longhouse: [3, 6], townhouse: [2, 4], villa: [3, 6], shop: [1, 3], workshop: [1, 3], manor: [4, 7], inn: [2, 4], tavern: [2, 4] };
const TRADE_ITEMS = { farmer: ['composter', 'barrel', 'crafting_table'], smith: ['anvil', 'grindstone', 'barrel'], weaver: ['loom', 'loom', 'barrel'], carpenter: ['crafting_table', 'stonecutter', 'barrel'], potter: ['kiln', 'flower_pot', 'barrel'], herbalist: ['brewing_stand', 'composter', 'flower_pot'], fletcher: ['fletching_table', 'barrel'], mason: ['stonecutter', 'barrel'], cartographer: ['cartography_table', 'lectern'], butcher: ['smoke_oven', 'barrel'], tanner: ['cauldron', 'barrel'], baker: ['smoke_oven', 'barrel', 'straw_bale'] };
const TRADE_OF = { farmhouse: 'farmer', longhouse: 'farmer', homestead: 'farmer', smithy: 'smith', weaver: 'weaver', carpenter: 'carpenter', potter: 'potter', herbalist: 'herbalist', fletcher: 'fletcher', mason: 'mason', masons_yard: 'mason', cartographer: 'cartographer', butchery: 'butcher', butcher: 'butcher', tannery: 'tanner', bakery: 'baker' };

// rng: the household's own stream; o: { role, trade, wealth, farm }
export function household(rng, o = {}) {
  const [a, b] = PEOPLE[o.role] || [1, 3];
  const n = rng.int(a, b), trade = o.trade ?? TRADE_OF[o.role] ?? (rng.chance(0.4) ? rng.pick(['weaver', 'carpenter', 'potter', 'fletcher', 'herbalist']) : null);
  const wealth = Math.max(0, Math.min(1, o.wealth ?? (rng.range(0.15, 0.7) + (o.role === 'villa' || o.role === 'manor' ? 0.3 : 0))));
  return { n, trade, wealth, farm: !!o.farm || trade === 'farmer', items: trade ? TRADE_ITEMS[trade] : null, shrine: rng.chance(0.3), roll: rng.f() };
}

// the rooms a household asks for, in order of need: [{ name, beds?, floor }]
export function programFor(hh) {
  const out = [{ name: 'hearth' }];
  if (hh.trade && hh.trade !== 'farmer') out.push({ name: 'workshop' });   // a craft's room before the bedrooms (it earns the bread)
  // a bed for everyone: the parents' room with two, the children's rooms with up to two each
  for (let left = hh.n; left > 0; left -= 2) out.push({ name: 'bedroom', beds: Math.min(2, left) });
  out.push({ name: 'pantry' });
  if (hh.wealth > 0.45 || hh.n >= 4) out.push({ name: 'wash' });
  if (hh.farm) out.push({ name: 'store' });
  if (hh.wealth > 0.7) out.push({ name: 'study' });
  if (hh.shrine && hh.wealth > 0.3) out.push({ name: 'shrine' });
  return out;
}

// split a program over storeys: the ground floor holds the hearth, workshop, pantry and store; upper floors the bedrooms,
// study, washroom and shrine (a one-storey house holds them all on one floor)
export function storeys(prog, nf) {
  if (nf <= 1) return [prog.slice()];
  const ground = [], up = [];
  for (const r of prog) (ROOMS[r.name].floor === 'ground' ? ground : up).push(r);
  const floors = [ground];
  for (let f = 1; f < nf; f++) floors.push([]);
  up.forEach((r, i) => floors[1 + (i % (nf - 1))].push(r));
  return floors;
}
const widthOf = rs => rs.reduce((t, r) => t + ROOMS[r.name].min, 0) + Math.max(0, rs.length - 1);
const prefOf = rs => rs.reduce((t, r) => t + ROOMS[r.name].pref + (r.name === 'bedroom' || r.name === 'living' ? Math.max(0, (r.beds || 1) - 1) : 0), 0) + Math.max(0, rs.length - 1);

// homesteads: size the house round its household (ridge length from the rooms' widths, one or two storeys), and set the
// rooms; spec: from houseSpec (keeps its style, roof, porch, chimney); returns the spec, changed in place
export function composeHouse(spec, hh, rng) {
  const prog = programFor(hh);
  const small = hh.n <= 2 && hh.wealth < 0.45 && spec.floors <= 1 && (!hh.trade || hh.trade === 'farmer');
  let floors;
  if (small && rng.chance(0.6)) { floors = [[{ name: 'living', beds: hh.n }, ...prog.filter(r => r.name === 'pantry' || r.name === 'store')]]; spec.floors = 1; }
  else {
    // one storey when it fits in 17 blocks of ridge, else two (or the role's own count)
    let nf = Math.max(1, spec.floors || 1);
    if (nf === 1 && prefOf(prog) + 2 > 17) nf = 2;
    floors = storeys(prog, nf); spec.floors = nf;
  }
  // (two more where the stair comes up through an end room: the run and the walk beside it)
  const along = Math.max(...floors.map(prefOf)) + 2 + (spec.floors > 1 ? 2 : 0), extra = rng.int(0, 1);
  spec.w = Math.max(5, Math.min(21, along + extra));
  // across: deep enough for a bed and the walk past it; a stair run up the end wall wants fh + 2 inside
  spec.d = Math.max(spec.floors > 1 ? (spec.fh || 4) + 4 : 7, rng.int(7, 8));
  spec.axisX = true;
  spec.program = floors; spec.household = hh;
  spec.rooms = floors.map(rs => rs.map(r => ROOMS[r.name].furnish));
  return spec;
}

// village houses: keep the plot's footprint (the ridge along its longer side), fit the household's rooms into it: who lives
// there is who has a bed in it
export function fitHousehold(spec, hh, nf) {
  const W = Math.max(spec.w, spec.d), D = Math.min(spec.w, spec.d), fh = spec.fh || 4;
  const g = { ix0: 0, iz0: 0, ix1: W - 3, iz1: D - 3, axisX: true, stairEnd: nf > 1 ? 1 : -1, cellarEnd: -1, stairExtra: nf > 1 && D - 2 >= fh + 2 ? 2 : 1, fh, nf };
  let floors = null;
  if (hh.drawn === undefined) hh.drawn = hh.n;
  for (let t = 0; t < 4; t++) {
    floors = storeys(programFor(hh), nf);
    const lay = layoutFloors(floors, hh, g), beds = lay.floors.reduce((a, F) => a + F.rooms.reduce((b, r) => b + (r.name === 'bedroom' || r.name === 'living' ? (r.beds || 0) : 0), 0), 0);
    if (beds >= hh.n) break;
    hh.n = Math.max(1, beds);
  }
  spec.program = floors; spec.household = hh;
  return spec;
}

// cut each storey into bays, one room each. g: the house geometry { ix0, iz0, ix1, iz1 (ground interior), axisX, dIn (the
// door's inside cell along the ridge), stairEnd (0 low, 1 high, -1 none), cellarEnd, fh, nf }; returns per storey
// [{ name, a0, a1, beds, needs }] and the partition coordinates, with what fell to other rooms in .merged
export function layoutFloors(program, hh, g) {
  const A0 = g.axisX ? g.ix0 : g.iz0, A1 = g.axisX ? g.ix1 : g.iz1, LA = A1 - A0 + 1, LC = (g.axisX ? g.iz1 - g.iz0 : g.ix1 - g.ix0) + 1;
  const merged = {}, out = [];
  for (let f = 0; f < program.length; f++) {
    let rs = program[f].slice();
    // drop what does not fit (last asked first), its needs fall to another room; beds of a dropped bedroom go to the others
    // a crowded storey lets its shrine, study and washroom go before a bedroom is squeezed below the width its beds want
    const sx = g.stairEnd >= 0 && (f < g.nf - 1 || f > 0) ? (g.stairExtra ?? 2) : 0;
    for (const opt of ['shrine', 'study', 'wash']) { if (prefOf(rs) + sx <= LA) break; const i = rs.findIndex(r => r.name === opt); if (i >= 0) { rs.splice(i, 1); merged[opt] = FALLBACK[opt]; } }
    const fits = list => widthOf(list) <= LA && list.every(r => (ROOMS[r.name].min <= LA));
    rs = rs.map(r => Object.assign({}, r));
    let lost = 0;
    while (rs.length > 1 && !fits(rs)) {
      // the least needed goes first (a shrine before a pantry before a bedroom; the hearth never), the last asked on a tie
      let i = -1; rs.forEach((r, j) => { if (r.name !== 'hearth' && (i < 0 || KEEP[r.name] <= KEEP[rs[i].name])) i = j; });
      if (i < 0) break;
      const [r] = rs.splice(i, 1);
      if (r.name === 'bedroom') { const other = rs.find(q => q.name === 'bedroom' || q.name === 'living'); if (other) other.beds = (other.beds || 0) + (r.beds || 0); else lost += r.beds || 0; }
      else merged[r.name] = FALLBACK[r.name] ?? null;
    }
    // the beds of a dropped bedroom with no other to go to: the hearth room becomes the one room they live in
    if (lost) { const hr = rs.find(q => q.name === 'hearth'); if (hr) { hr.name = 'living'; hr.beds = lost; } else merged.beds = (merged.beds || 0) + lost; }
    if (rs.length === 1 && rs[0].name === 'hearth' && f === 0 && program.length === 1) rs = [{ name: 'living', beds: hh.n }];
    // widths: the least each takes, the spare shared by weight
    const k = rs.length, mins = rs.map(r => ROOMS[r.name].min), spare = LA - (k - 1) - mins.reduce((a, b) => a + b, 0);
    const wsum = rs.reduce((t, r) => t + ROOMS[r.name].weight, 0), w = mins.slice();
    let left = spare;
    rs.forEach((r, i) => { const want = prefOf([r]) - w[i], add = Math.max(0, Math.min(want, left)); w[i] += add; left -= add; });   // first up to the width each wants
    const spare2 = left; rs.forEach((r, i) => { const add = Math.floor(spare2 * ROOMS[r.name].weight / wsum); w[i] += add; left -= add; });
    for (let i = 0; left > 0; i = (i + 1) % k, left--) w[i]++;
    // order: try every order (k <= 5) and a nudge of one cell, keep the best: the front door opens into the hearth room and
    // never onto a partition; the stair's end bay is three wide; no bedroom over the cellar hatch
    const perms = permute(rs.map((_, i) => i)).slice(0, 120);
    let best = null, bs = -1e9;
    const endBay = g.stairEnd === 0 ? 0 : g.stairEnd === 1 ? k - 1 : -1;
    for (const p of perms) for (let v = 0; v < 1 + 2 * (k - 1); v++) {
      const ws = p.map(i => w[i]);
      // the end bay the stair comes through loses its run (or the holes over it) and the walk beside it: two more cells
      if (endBay >= 0 && (f < g.nf - 1 || f > 0)) { let need = mins[p[endBay]] + (g.stairExtra ?? 2) - ws[endBay]; for (let q = k - 1; q >= 0 && need > 0; q--) { const qq = endBay === 0 ? k - 1 - q : q; if (qq === endBay) continue; const give = Math.min(need, ws[qq] - mins[p[qq]]); if (give > 0) { ws[qq] -= give; ws[endBay] += give; need -= give; } } }
      if (v) { const j = (v - 1) >> 1, d = (v & 1) ? 1 : -1; ws[j] += d; ws[j + 1] -= d; if (ws[j] < mins[p[j]] || ws[j + 1] < mins[p[j + 1]]) continue; }
      const bays = []; let a = A0;
      for (let q = 0; q < k; q++) { bays.push([a, a + ws[q] - 1]); a += ws[q] + 1; }
      const walls = bays.slice(0, -1).map(b => b[1] + 1);
      let sc = 0;
      if (g.dIn !== undefined && walls.includes(g.dIn)) sc -= 1000;   // (the balcony door over the front door too)
      if (f === 0 && g.dIn !== undefined) {
        const di = bays.findIndex(b => g.dIn >= b[0] && g.dIn <= b[1]), dn = di >= 0 ? rs[p[di]].name : null;
        if (dn === 'hearth' || dn === 'living') sc += 50; else if (dn === 'bedroom') sc -= 20;
      }
      if (endBay >= 0 && (f < g.nf - 1 || f > 0) && ws[endBay] < mins[p[endBay]] + (g.stairExtra ?? 2)) sc -= 200;
      if (endBay >= 0 && (f < g.nf - 1 || f > 0) && rs[p[endBay]].name === 'bedroom') sc -= 3;
      if (endBay >= 0 && f > 0 && rs[p[endBay]].name === 'wash') sc -= 5;   // the landing opens into a room, not the washroom
      if (f === 0 && g.cellarEnd >= 0) { const cb = g.cellarEnd === 0 ? 0 : k - 1; if (rs[p[cb]].name === 'bedroom') sc -= 10; if (rs[p[cb]].name === 'pantry' || rs[p[cb]].name === 'store') sc += 8; }
      if (sc > bs) { bs = sc; best = { p, ws, bays, walls }; }
    }
    const rooms = best.p.map((i, q) => ({ name: rs[i].name, beds: rs[i].beds, needs: ROOMS[rs[i].name].needs, a0: best.bays[q][0], a1: best.bays[q][1] }));
    // as many beds as a room holds with the walk round them (a living room keeps space for its fire and table too); the rest
    // to another bedroom of the storey with space, else no one sleeps there: the household is who has a bed
    let over = 0;
    for (const r of rooms) if (r.beds) { const c = bedsFit(r.name, r.a1 - r.a0 + 1, LC); if (r.beds > c) { over += r.beds - c; r.beds = c; } }
    for (const r of rooms) if (over && r.name === 'bedroom') { const add = Math.min(over, bedsFit(r.name, r.a1 - r.a0 + 1, LC) - r.beds); if (add > 0) { r.beds += add; over -= add; } }
    if (over) merged.beds = (merged.beds || 0) + over;
    out.push({ rooms, walls: best.walls, ok: bs > -100 });
  }
  return { floors: out, merged };
}
export function bedsFit(name, w, d) { const A = w * d; return name === 'living' ? Math.max(1, Math.floor((A - 15) / 6)) : Math.max(1, Math.floor((A - 6) / 5)); }
function permute(a) { if (a.length <= 1) return [a]; const r = []; a.forEach((x, i) => { for (const p of permute(a.slice(0, i).concat(a.slice(i + 1)))) r.push([x, ...p]); }); return r; }
