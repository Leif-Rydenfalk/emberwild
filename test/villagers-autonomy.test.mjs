// Autonomous villagers (src/villagers): needs and the scheduler, where survivors settle, houses built from
// structgen plans with gathered materials (never touching player blocks), persistence, far simulation and the
// per-tick budget. Run: node --test test/villagers-autonomy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { freshNeeds, tickNeeds, chooseAction, scoreActions } from '../src/villagers/needs.js';
import { foldAura, localField, placeScore, rankPlaces, decideSettle, survivorChance, survivorRoll, SETTLE_MIN } from '../src/villagers/settle.js';
import { Claims, recordEdit } from '../src/villagers/claims.js';
import { planHouse, makeJob, advance, advanceFar, findSite, bill, pending, matOf } from '../src/villagers/build.js';
import { fellTree, quarry, fieldTask, doField, findTree } from '../src/villagers/work.js';
import { coarseHour, catchUp, MAX_HOURS } from '../src/villagers/sim.js';
import { prosperity, repBonus, giftFor } from '../src/villagers/trade.js';
import { astar } from '../src/villagers/path.js';
import { syncStore, totals, tendPot, putItem, storeAllowed } from '../src/villagers/store.js';
import { newPot, potTick, autoServe } from '../src/kitchen/pot.js';

const folk = (o = {}) => ({ fid: 1, seed: 7, prof: null, n: freshNeeds(7), ...o });

test('needs: they drain and fill with what the folk does', () => {
  const n = { food: 1, rest: 1, safety: 1, comfort: 0.5, work: 0.5, company: 0.5 };
  for (let t = 0; t < 12000; t += 20) tickNeeds(n, { act: 'work', place: 0.9 }, 20);
  assert.ok(n.food < 0.25, 'hungry after half a day: ' + n.food);
  assert.ok(n.rest < 0.4, 'tired after half a day awake');
  assert.equal(n.work, 1, 'a day of work fills the wish to work');
  assert.ok(n.comfort > 0.85, 'a warm place comforts');
  for (let t = 0; t < 4500; t += 20) tickNeeds(n, { act: 'sleep' }, 20);
  assert.ok(n.rest > 0.95, 'a night of sleep: ' + n.rest);
  tickNeeds(n, { act: 'idle', threat: 0.9 }, 1); assert.ok(n.safety <= 0.1, 'a monster close is fear');
  for (let t = 0; t < 600; t += 20) tickNeeds(n, { act: 'idle' }, 20); assert.equal(n.safety, 1, 'fear passes');
});

test('schedule: hunger, night, fear and the day\'s chores decide what a folk does', () => {
  const day = { time: 4000, food: 20, wood: 30, stone: 30 };
  assert.equal(chooseAction(folk({ n: { ...freshNeeds(1), food: 0.1 } }), day).name, 'eat', 'a hungry folk eats');
  assert.equal(chooseAction(folk(), { ...day, time: 15000 }).name, 'sleep', 'night: to bed');
  assert.equal(chooseAction(folk(), { ...day, threat: 0.8 }).name, 'flee', 'fear first');
  assert.equal(chooseAction(folk({ prof: 'weaponsmith' }), { ...day, threat: 0.8 }).name, 'defend', 'the guard stands');
  assert.equal(chooseAction(folk({ prof: 'farmer', n: { ...freshNeeds(1), work: 0.2 } }), { ...day, fields: 10, trees: 3 }).name, 'farm');
  assert.equal(chooseAction(folk({ prof: 'mason', n: { ...freshNeeds(1), work: 0.2 } }), { ...day, fields: 2, rocks: 2, stone: 3 }).name, 'mine');
  assert.equal(chooseAction(folk({ prof: 'fletcher' }), { ...day, trees: 2, buildNeeds: 'wood', wood: 0 }).name, 'chop');
  assert.equal(chooseAction(folk(), { ...day, build: {} }).name, 'build', 'the jobless build');
  assert.equal(chooseAction(folk(), { ...day, full: 0.9, build: {} }).name, 'haul', 'full hands: to the store');
  assert.equal(chooseAction(folk({ prof: 'cleric' }), { ...day, time: 11500, dusk: true, dark: 1, torches: true }).name, 'light', 'torches at dusk');
  assert.equal(chooseAction(folk({ n: { ...freshNeeds(1), company: 0 } }), { ...day, time: 9500 }).name, 'socialize', 'evening at the bell');
  assert.equal(chooseAction(folk({ baby: true }), { ...day, build: {}, fields: 9 }).name !== 'build', true, 'children do no chores');
  // a station claimed and not reached: go and take the trade
  assert.equal(chooseAction(folk({ work: [1, 1, 1], want: 'librarian' }), day).name, 'work');
  // stickiness: a running chore is kept against a slightly better one
  const v = folk({ prof: 'farmer', act: { name: 'chop' } });
  const S = scoreActions(v, { ...day, fields: 3, trees: 2 });
  if (S.farm - S.chop < 0.6) assert.equal(chooseAction(v, { ...day, fields: 3, trees: 2 }).name, 'chop');
});

test('schedule over a whole day: a farmer eats, works the fields by day, socialises at dusk and sleeps at night', () => {
  const v = folk({ prof: 'farmer', work: [0, 0, 0] }); let food = 30; const seen = {};
  for (let t = 0; t < 24000; t += 20) {
    const c = { time: t, food, fields: 6, trees: 2, rocks: 1, wood: 30, stone: 30 };
    const a = chooseAction(v, c).name; v.act = { name: a }; seen[a] = (seen[a] || 0) + 1;
    if (a === 'eat' && food > 0) { food--; v.n.food = Math.min(1, v.n.food + 0.45); }
    if (a === 'sleep') (seen.sleepAt ||= []).push(t);
    tickNeeds(v.n, { act: a, place: 0.7, others: a === 'socialize' ? 2 : 0 }, 20);
  }
  assert.ok(seen.eat >= 1, 'ate'); assert.ok(seen.farm > 50, 'farmed: ' + seen.farm);
  assert.ok(seen.socialize > 10, 'met the others'); assert.ok(seen.sleep > 200, 'slept');
  assert.ok(seen.sleepAt.filter(t => t >= 12000).length / seen.sleepAt.length > 0.9, 'sleep is at night');
  assert.ok(v.n.food > 0.2, 'never starved');
});

test('settling: the home field, beds, light, safety and food rank the places a survivor could live', () => {
  assert.ok(foldAura({ warmth: 1, light: 1 }) > 0.7);
  assert.ok(foldAura({ asp: { warmth: 0.6 }, good: 0.7, dark: 0, lit: 0.8, enclosure: 1, life: 0.2 }) > 0.8, 'the home-aura field shape');
  assert.ok(foldAura({ asp: {}, good: 0, dark: 0.8, lit: 0, enclosure: 0, life: 0 }) < 0.25); assert.ok(foldAura({ decay: 1, dark: 1 }) < 0.3); assert.equal(foldAura({}), 0.5);
  // the local reading when there is no aura builder: a lit, warm room against a bone pit
  const w = FakeWorld.flat(B.grass, 0);
  for (const [x, z] of [[0, 0], [2, 2], [-2, 2]]) w.set(x, 1, z, B.torch);
  w.set(2, 1, 0, B.bed); w.set(-2, 1, 0, B.chest); w.set(0, 1, -2, B.kiln_lit ?? B.torch);
  const g2 = FakeWorld.flat(B.grass, 0); for (let x = -4; x <= 4; x += 2) for (let z = -4; z <= 4; z += 2) g2.set(x, 1, z, B.bone_pile ?? B.gravel);
  const warm = localField((x, y, z) => w.get(x, y, z), 0, 1, 0), grim = localField((x, y, z) => g2.get(x, y, z), 0, 1, 0);
  assert.ok(warm > 0.6 && grim < 0.5, `warm ${warm} > grim ${grim}`);
  const home = { key: 'home', field: 0.8, freeBeds: 1, light: 12, safety: 1, food: 10, folk: 1, dist: 40 };
  const ruin = { key: 'ruin', field: 0.3, freeBeds: 2, light: 2, safety: 0.3, food: 0, folk: 0, dist: 20 };
  const hamlet = { key: 'hamlet', field: 0.6, freeBeds: 0, light: 8, safety: 1, food: 30, folk: 5, dist: 200 };
  const r = rankPlaces([ruin, hamlet, home]);
  assert.deepEqual(r.map(p => p.key), ['home', 'hamlet', 'ruin']);
  assert.equal(decideSettle(home), 'move_in', 'a free bed: moves in');
  assert.equal(decideSettle({ ...home, freeBeds: 0 }), 'settle_near', 'no bed, a good place: settles near');
  assert.equal(decideSettle(ruin), 'leave', 'a grim place: walks on');
  assert.ok(placeScore({ ...home, field: 0.2 }) < placeScore(home) - 2, 'a cold home field counts heavily');
  // rare: a few in a hundred days, more far out and near old places
  assert.ok(survivorChance(0) < survivorChance(3000) && survivorChance(100, { settlement: true }) > survivorChance(100));
  let n = 0; for (let d = 0; d < 2000; d++) if (survivorRoll(5, d, 1, 2, 0.1)) n++;
  assert.ok(n > 140 && n < 260, 'the roll keeps its chance: ' + n);
});

test('settling live: a survivor moves into a free bed in your house, the next ones settle near, three found a hamlet', async () => {
  const V = await import('../src/villagers/index.js'); V.resetVillagers();
  const { FOLK_STATE } = await import('../src/mobs/folk.js');
  FOLK_STATE.settlements = {};
  const Y = 60, w = FakeWorld.flat(B.grass, Y);
  // the player's house: a floor, walls and two beds; the player sleeps in one
  const put = (x, y, z, b) => { w.set(x, y, z, b); recordEdit(w, x, y, z, b); };
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) { put(x, Y, z, B.oak_planks); if (Math.abs(x) === 3 || Math.abs(z) === 3) for (let y = Y + 1; y <= Y + 3; y++) if (!(x === 0 && z === 3 && y < Y + 3)) put(x, y, z, B.cobblestone); }
  put(-1, Y + 1, 0, B.bed); put(1, Y + 1, 0, B.bed); put(0, Y + 2, -2, B.torch);
  const g = fakeGame(w, [-1, Y + 1, 0]);
  const spawned = [];
  g.entities.spawn = (t, x, y, z) => { const e = { type: t, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, ai: {}, mesh: { scale: { setScalar() {} }, rotation: {} }, def: {} }; spawned.push(e); g.entities.list.push(e); return e; };
  const rec = (seed) => ({ v: { fid: 900 + seed, seed, alive: true, survivor: true, n: freshNeeds(seed) }, pos: [30, Y, 0], tried: [], born: 0 });
  const places = (r) => [{ key: 'home', at: [-1, Y + 1, 0], field: 0.8, freeBeds: r === 0 ? 1 : 0, beds: r === 0 ? [[1, Y + 1, 0]] : [], light: 12, safety: 1, food: 8, folk: 1, dist: 30 }];
  const a = rec(1), b = rec(2), c = rec(3);
  assert.equal(V.settleSurvivor(g, a, places(0)[0]), 'move_in');
  assert.deepEqual(a.v.bed, [1, Y + 1, 0], 'claimed the free bed, not the player\'s');
  const s = FOLK_STATE.settlements[a.v.sid];
  assert.ok(s && s.id.startsWith('ham:') && s.reserved[0].join() === [-1, Y + 1, 0].join(), 'the player\'s bed is reserved');
  assert.ok(Math.max(Math.abs(s.bell[0]), Math.abs(s.bell[2])) > 3 + 6, 'the plaza is outside the claim around your house: ' + s.bell);
  assert.equal(V.settleSurvivor(g, b, places(1)[0]), 'settle_near');
  assert.equal(b.v.sid, s.id, 'the same hamlet');
  assert.equal(s.vx.founded, false, 'two folk: not yet a hamlet');
  // the camp: a fire, a chest and a bedroll for the one who has no bed
  const fire = s.vx.camp.fire;
  assert.equal(w.get(...fire), B.campfire, 'a campfire burns at the camp');
  assert.ok(s.vx.stores.length === 1 && w.get(...s.vx.stores[0]) === B.chest, 'a store chest by the fire');
  assert.ok(b.v.bedroll && w.get(...b.v.bed) === (B.brown_carpet ?? B.white_carpet), 'a bedroll on the ground');
  // a player's chest outside their houses is never a store
  put(6, Y + 1, 6, B.chest); g.blockEntity(6, Y + 1, 6, 'chest').items[0] = { id: B.oak_planks, n: 20 };
  assert.equal(storeAllowed([6, Y + 1, 6], false, []), false);
  V.settleSurvivor(g, c, places(1)[0]);
  // the hamlet's upkeep runs in the system tick; the plaza lies within reach of the player
  g.player.pos = { x: s.bell[0], y: Y + 1, z: s.bell[2] };
  for (let i = 0; i < 1500; i++) { g.ticks++; g.time = (g.time + 1) % 24000; V.villagersSystem.tick(g); }
  assert.equal(s.vx.founded, true, 'three settlers found the hamlet');
  assert.equal(w.get(s.bell[0], s.bell[1], s.bell[2]), B.hearth_bell, 'a hearth bell rings on the plaza');
  assert.ok(s.vx.jobs.some(j => j.kind === 'well'), 'a well is planned');
  assert.ok(s.vx.fields.length >= 1, 'a field is laid out');
  assert.equal(w.get(fire[0], fire[1] + 1, fire[2]), B.cooking_pot, 'the hamlet sets a pot on the fire');
  assert.ok(s.vx.roads.length >= 1 && s.vx.roads[0].home, 'a road toward your home');
  assert.ok(s.vx.roads[0].laid >= 3, 'the road is being laid: ' + JSON.stringify(s.vx.roads[0]));
  for (const [k, v] of w.m) if (v === B.trodden_path) { const [x, , z] = k.split(',').map(Number); assert.ok(Math.max(Math.abs(x), Math.abs(z)) > 3 + 2, 'no road cell at your walls: ' + k); }
  assert.equal(g.blockEntity(6, Y + 1, 6, 'chest').items[0].n, 20, 'your chest is untouched');
  // the store chest holds what the folk own, as stacks
  const st = totals([g.blockEntity(...s.vx.stores[0], 'chest').items]);
  assert.ok(st.wood >= 1 && st.wood <= s.vx.stock.wood, 'wood in the chest: ' + JSON.stringify(st) + ' ' + JSON.stringify(s.vx.stock));
  assert.ok(s.vx.jobs.some(j => j.kind === 'house' && !j.planning && j.steps.length > 100), 'a house is planned for the folk without a bed');
  // a fourth survivor walks up on its own: it weighs the home and the hamlet and stays
  const d = rec(4); d.pos = [2, Y, 6]; d.think = 0; V.VS.survivors.push(d);
  for (let i = 0; i < 40; i++) { g.ticks++; V.villagersSystem.tick(g); }
  assert.ok(d.v.sid, 'it settled: ' + JSON.stringify(d.place && { key: d.place.key, score: d.place.score }));
  assert.equal(V.VS.survivors.length, 0);
  for (const j of s.vx.jobs) for (const [x, y, z] of j.steps) assert.ok(Math.max(Math.abs(x), Math.abs(z)) > 3 + 2 || y > Y + 6, 'no step inside your house');
});

function fakeGame(w, bed) {
  const h = {};
  return { world: w, seed: 3, ticks: 0, time: 3000, daylight: 1, player: { pos: { x: 0, y: 61, z: 0 }, spawn: { bed } },
    events: { on: (e, f) => (h[e] ||= []).push(f), emit: (e, ...a) => (h[e] || []).forEach(f => f(...a)) }, particles: { burst() {}, spark() {} }, audio: { play() {} },
    entities: { list: [], remove() {}, dropItem() {} }, gen: { column: () => ({ biome: 'plains' }) },
    bes: new Map(), blockEntity(x, y, z, type) { const k = x + ',' + y + ',' + z; let be = this.bes.get(k); if (!be) this.bes.set(k, be = type === 'kitchen_pot' ? newPot() : { type, items: new Array(27).fill(null) }); return be; } };
}

test('building: a house from a structgen plan, paid with gathered wood and stone, never touching a player block', () => {
  const Y = 40, w = new FakeWorld({ fill: (x, y) => (y > Y ? 0 : y === Y ? B.grass : y >= Y - 1 ? B.dirt : B.stone) }), get = (x, y, z) => w.get(x, y, z), claims = new Claims();
  // a player's fence post where the house will stand, and a player's wall nearby
  const post = [1, Y + 1, 1]; w.set(...post, B.oak_fence); recordEdit(w, ...post, B.oak_fence);
  for (let x = 20; x <= 24; x++) { w.set(x, Y + 1, 0, B.cobblestone); recordEdit(w, x, Y + 1, 0, B.cobblestone); }
  const planned = planHouse({ x: 0, z: 0, y: Y, biome: 'plains', seed: 11, role: 'hut', door: 2, get });
  const job = makeJob('h1', 'house', planned, get);
  assert.ok(job.steps.length > 150, 'a real house: ' + job.steps.length);
  assert.ok(job.steps.some(s => BLOCKS[s[3]]?.bed), 'it has a bed');
  const cost = bill(job.steps);
  assert.ok(cost.wood > 20 && cost.stone > 20, JSON.stringify(cost));
  // nothing in store: nothing is built but clearing and earthwork
  const stock = { wood: 0, stone: 0, craft: 0 };
  advance(job, w, claims, stock, 100000);
  assert.ok(!job.done && job.ap < job.steps.length, 'it waits for materials');
  // gather: fell trees (they replant) and quarry stone until the house is paid for
  let felled = 0, dug = 0, trees = 0;
  const tree = (x, z) => { for (let y = Y + 1; y <= Y + 5; y++) w.set(x, y, z, B.oak_log); trees++; };
  for (let k = 0; !job.done && k < 4000; k++) {
    if (stock.wood < 4) { const x = -28 + (trees % 8) * 3, z = -28 + Math.floor(trees / 8) * 3; tree(x, z); stock.wood += fellTree(w, claims, findTree(w, claims, [x, Y + 1, z], 0, 1) || [x, Y + 1, z]); felled++; assert.ok(w.get(x, Y + 1, z) === B.oak_sapling || w.get(x, Y + 1, z) === 0, 'replanted'); }
    if (stock.stone < 4) { const q = [-28 + (dug % 15) * 4, Y, 24 + Math.floor(dug / 15) * 4]; for (let i = 0; i < 40 && stock.stone < 12; i++) { const r = quarry(w, claims, q); if (r < 0) { dug++; break; } stock.stone += r; } }
    advance(job, w, claims, stock, 8);
  }
  if (!job.done) console.log('stalled', job.ap, job.steps.length, job.steps[job.ap], BLOCKS[job.steps[job.ap][3]]?.name, w.get(...job.steps[job.ap].slice(0,3)), stock);
  assert.equal(job.done, true, 'the house stands');
  assert.ok(felled > 3 && dug >= 2, `materials were gathered (${felled} trees, ${dug} quarry rounds)`);
  assert.equal(w.get(...post), B.oak_fence, 'the player\'s post still stands');
  assert.ok(job.skipped >= 1, 'its voxel was left alone');
  for (let x = 20; x <= 24; x++) assert.equal(w.get(x, Y + 1, 0), B.cobblestone, 'the player\'s wall is untouched');
  assert.ok(job.steps.filter(s => s[3] && !(s[0] === post[0] && s[1] === post[1] && s[2] === post[2])).every(s => w.get(s[0], s[1], s[2]) === s[3] || claims.player(w, s[0], s[1], s[2])), 'every other step is in place');
  assert.equal(job.scaffold.length, 0, 'the scaffold is down');
  assert.ok(![...w.m.values()].includes(B.oak_fence) || [...w.m.entries()].filter(([, v]) => v === B.oak_fence).every(([k]) => k === post.join() || job.steps.some(s => s.slice(0, 3).join() === k && s[3] === B.oak_fence)), 'no scaffold post is left');
  // a site search refuses land next to player builds
  const site = findSite(get, [22, Y, 0], 9, { claims, world: w, r0: 0, r1: 12 });
  assert.ok(!site || Math.hypot(site.x - 22, site.z) > 9, 'not on the player\'s ground');
});

test('fields: till, plant, harvest and replant; folk never take a player\'s crops', () => {
  const Y = 10, w = FakeWorld.flat(B.grass, Y), claims = new Claims(), get = (x, y, z) => w.get(x, y, z);
  const f = { x: 0, y: Y, z: 0 };
  let t = fieldTask(get, f); assert.equal(t.kind, 'till');
  let raw = 0;
  for (let i = 0; i < 48; i++) { t = fieldTask(get, f); if (!t) break; raw += doField(w, claims, f, t).raw; }
  assert.equal(w.get(0, Y, 0), B.water, 'water in the middle');
  assert.ok(fieldTask(get, f) === null, 'all tilled and planted');
  w.set(1, Y + 1, 1, B.wheat_3);
  t = fieldTask(get, f); assert.equal(t.kind, 'harvest');
  assert.equal(doField(w, claims, f, t).raw, 2); assert.equal(w.get(1, Y + 1, 1), B.wheat_0, 'replanted');
  // a tree the player planted is never felled
  for (let y = Y + 1; y < Y + 4; y++) { w.set(5, y, 5, B.oak_log); recordEdit(w, 5, y, 5, B.oak_log); }
  assert.equal(findTree(w, claims, [5, Y + 1, 5], 0, 3), null);
  assert.equal(fellTree(w, claims, [5, Y + 1, 5]), 0); assert.equal(w.get(5, Y + 1, 5), B.oak_log);
});

test('persistence and far simulation: jobs, stock, needs and survivors survive a save; a far hamlet keeps building', async () => {
  const V = await import('../src/villagers/index.js');
  const { SYSTEMS } = await import('../src/registry.js');
  const { FOLK_STATE } = await import('../src/mobs/folk.js');
  const folkSys = SYSTEMS.find(s => s.name === 'folk'), vSys = SYSTEMS.find(s => s.name === 'villagers');
  const Y = 30, w = FakeWorld.flat(B.grass, Y), get = (x, y, z) => w.get(x, y, z);
  FOLK_STATE.settlements = {}; V.resetVillagers();
  const g = fakeGame(w, null); g.ticks = 1000;
  const s = V.newSettlement(g, 'ham:0,31,0', [0, Y + 1, 0], 44);
  s.vx.founded = true;
  for (let k = 0; k < 4; k++) s.folk.push({ fid: 500 + k, seed: k, alive: true, prof: k === 0 ? 'farmer' : k === 1 ? 'mason' : null, n: freshNeeds(k), inv: { wood: k, stone: 0, raw: 0 }, bed: null });
  s.vx.fields.push({ x: 8, y: Y, z: 0 });
  const job = makeJob('house:x', 'house', planHouse({ x: -12, z: 0, y: Y, biome: 'plains', seed: 4, role: 'hut', door: 0, get }), get);
  s.vx.jobs.push(job);
  s.vx.stock = { wood: 0, stone: 0, craft: 0, raw: 0 }; s.food = 20;
  // far away: the hours pass coarsely
  const hours = catchUp(s, 0, 30 * 1000);
  assert.equal(hours, 30);
  assert.ok(job.i > 0 && pending(job) === job.i, 'builders paid for steps that wait for the next visit: ' + job.i);
  assert.ok(s.food > 0, 'they kept themselves fed');
  assert.equal(catchUp(s, 0, 1e9), MAX_HOURS, 'catching up is bounded');
  s.vx.jobs[0].i = Math.min(job.steps.length, job.i);
  // save through both systems, wipe, load
  const saved = JSON.parse(JSON.stringify({ folk: folkSys.save(), v: vSys.save() }));
  V.VS.claims.mark(1, 2, 3);
  const savedClaims = JSON.parse(JSON.stringify(vSys.save()));
  FOLK_STATE.settlements = {}; V.resetVillagers();
  folkSys.load(saved.folk); vSys.load(savedClaims);
  const s2 = FOLK_STATE.settlements['ham:0,31,0'];
  assert.ok(s2 && s2.vx, 'the hamlet is back');
  assert.equal(s2.vx.jobs[0].i, job.i); assert.equal(s2.vx.jobs[0].steps.length, job.steps.length);
  assert.equal(s2.folk[1].inv.wood, 1); assert.ok(s2.folk[0].n.food > 0);
  assert.ok(V.VS.claims.mine(1, 2, 3), 'the folk still know their own blocks');
  // the next visit: the paid steps go in
  const before = s2.vx.jobs[0].ap;
  advance(s2.vx.jobs[0], w, V.VS.claims, s2.vx.stock, 100000);
  assert.ok(s2.vx.jobs[0].ap >= s2.vx.jobs[0].i && s2.vx.jobs[0].ap > before, 'what was paid for while away now stands');
});

test('trade: prosperity moves prices, the well-liked get gifts', () => {
  const poor = { id: 'ham:1', folk: [{ alive: true }], food: 0, vx: { jobs: [], stock: {} } };
  const rich = { id: 'ham:2', folk: Array.from({ length: 9 }, () => ({ alive: true })), food: 40, vx: { jobs: Array.from({ length: 5 }, () => ({ done: true, kind: 'house' })), stock: { wood: 80, stone: 80 } } };
  const a = prosperity(poor, 0.4), b = prosperity(rich, 0.8);
  assert.ok(a < 0.25 && b > 0.85, `${a} ${b}`);
  assert.equal(repBonus(a), 0, 'an ordinary place trades by the classic numbers'); assert.equal(repBonus(0.5), 0);
  assert.ok(repBonus(b) >= 2 && repBonus(1) === 3, 'a thriving place is a little kinder, never dearer');
  assert.equal(giftFor(5, 'farmer', {}, 0.01), null, 'strangers get nothing');
  assert.ok(giftFor(40, 'farmer', {}, 0.01), 'friends get a gift');
});


test('path: the heap A* finds a way round a wall and stops at its budget with a partial way', () => {
  const w = FakeWorld.flat(B.grass, 0);
  for (let z = -3; z <= 3; z++) w.setMany([[3, 1, z, B.stone], [3, 2, z, B.stone]]);
  const get = (x, y, z) => w.get(x, y, z);
  const p = astar(get, [0, 1, 0], [8, 1, 0], 2000);
  assert.ok(p && !p.partial && p.some(([x, , z]) => x === 3 && Math.abs(z) > 3));
  const q = astar(get, [0, 1, 0], [400, 1, 0], 100);
  assert.ok(q && q.partial, 'a partial way toward a far goal');
});

test('store chests: real stacks, both ways; the player\'s hand shows in the ledger', () => {
  const chest = new Array(27).fill(null), vx = { stock: { wood: 6, stone: 3, raw: 0, craft: 0 } }, s = { food: 12 };
  syncStore(vx, s, [chest]);
  let t = totals([chest]);
  assert.equal(t.wood, 6); assert.equal(t.stone, 3); assert.equal(t.food, 10, 'two loaves in the chest');
  assert.equal(s.food, 12, 'and two points of larder not yet baked');
  vx.stock.wood -= 2; s.food -= 5; syncStore(vx, s, [chest]);                       // building and a meal
  t = totals([chest]); assert.equal(t.wood, 4); assert.equal(vx.stock.wood, 4); assert.equal(s.food, 7);
  const i = chest.findIndex(x => x?.id === B.oak_planks); chest[i].n -= 3;             // the player takes three planks
  putItem([chest], B.oak_log, 1);                                                      // and leaves a log
  syncStore(vx, s, [chest]);
  assert.equal(vx.stock.wood, 5, 'four for the log, one plank left');
  vx.stock.wood -= 2; syncStore(vx, s, [chest]);
  assert.equal(vx.stock.wood + 0, 3); assert.ok(totals([chest]).wood + vx.carry.wood === 3, 'a log is split when it must be');
});

test('cooking: a kitchen pot recipe filled from the store, watered, stirred, served into bowls', async () => {
  await import('../src/content/index.js');
  const chest = new Array(27).fill(null);
  for (const n of ['carrot', 'potato', 'beetroot', 'cabbage']) putItem([chest], B[n], 2);
  putItem([chest], B.bowl, 4);
  const be = newPot();
  let r = tendPot(be, 'metal', [chest], { water: true, ticks: 0 });
  assert.equal(r.filled, 'vegetable_soup', 'the folk know the kitchen\'s recipes');
  assert.ok(be.water > 0 && be.slots.slice(0, 4).every(Boolean));
  for (let t = 10; t < 200; t += 10) tendPot(be, 'metal', [chest], { water: true, ticks: t });
  for (let k = 0; k < 400 && !be.cooked; k++) potTick(be, 1, 'metal');
  assert.ok(be.cooked, 'it cooked on the fire');
  tendPot(be, 'metal', [chest], { ticks: 500 });                                       // bowls in
  autoServe(be);
  r = tendPot(be, 'metal', [chest], { ticks: 510 });
  assert.equal(r.served, 1, 'a bowl of soup into the store');
  assert.ok(chest.some(x => x && x.id === B.vegetable_soup), 'the soup stands in the chest');
  assert.ok(totals([chest]).food >= 6);
});

test('offline: the time the game was closed passes, bounded', async () => {
  const V = await import('../src/villagers/index.js');
  assert.equal(V.offlineTicks(0, 60000), 1200, 'a minute is 1200 ticks');
  assert.equal(V.offlineTicks(0, 1e12), MAX_HOURS * 1000, 'never more than the cap');
  const { FOLK_STATE } = await import('../src/mobs/folk.js');
  const { SYSTEMS } = await import('../src/registry.js');
  const vSys = SYSTEMS.find(x => x.name === 'villagers');
  FOLK_STATE.settlements = {}; V.resetVillagers();
  const w = FakeWorld.flat(B.grass, 30), g = fakeGame(w, null); g.ticks = 5000; g.player.pos = { x: 5000, y: 31, z: 5000 };
  const s = V.newSettlement(g, 'ham:0,31,0', [0, 31, 0], 44); s.vx.founded = true; s.vx.last = 5000; s.food = 40;
  for (let k = 0; k < 3; k++) s.folk.push({ fid: 700 + k, seed: k, alive: true, prof: null, n: freshNeeds(k), inv: { wood: 0, stone: 0, raw: 0 } });
  const saved = JSON.parse(JSON.stringify(vSys.save())); saved.savedAt = Date.now() - 10 * 60000;   // closed for ten minutes
  vSys.load(saved);
  const wood0 = s.vx.stock.wood;
  g.ticks++; vSys.tick(g);
  assert.ok(s.vx.hoursFar >= 11 && s.vx.hoursFar <= 13, 'about twelve folk hours passed: ' + s.vx.hoursFar);
  assert.ok(s.vx.stock.wood > wood0, 'they gathered while you were gone');
  g.ticks++; vSys.tick(g); assert.ok(s.vx.hoursFar <= 13, 'only once');
});

// ---------------------------------------------------------------- dormant villages, trade, shadow, multiplayer, realm
const ruinSite = (id, Y, fate) => ({ type: 'village_ruin', kind: 'village_ruin', id, x: 0, z: 0, y: Y, r: 30, living: false, biome: 'plains', fate });
async function ruinWorld(id, fate = 'fire') {
  const V = await import('../src/villagers/index.js'); V.resetVillagers();
  const { FOLK_STATE } = await import('../src/mobs/folk.js'); FOLK_STATE.settlements = {};
  const { fakeTerrain } = await import('../src/structgen/terrain.js');
  const Y = 60, w = FakeWorld.flat(B.grass, Y), g = fakeGame(w, null);
  g.gen.st = { T: fakeTerrain({ base: Y, amp: 0 }), seed: 5 };
  g.player.pos = { x: 2, y: Y + 1, z: 2 };
  w.blockListeners.push((x, y, z, old, b) => V.villagersSystem.onNeighbor(g, x, y, z, old, b));
  const step = n => { for (let i = 0; i < n; i++) { g.ticks++; g.time = (g.time + 1) % 24000; V.villagersSystem.tick(g); } };
  const s = V.dormantSettlement(g, ruinSite(id, Y, fate));
  return { V, w, g, s, Y, step, FOLK_STATE };
}
const { hiddenCount } = await import('../src/villagers/revive.js');
const RUIN_ID = [...Array(400).keys()].map(i => i + 1).find(i => hiddenCount(i) >= 2);
const RUIN_ID2 = [...Array(400).keys()].map(i => i + 2000).find(i => hiddenCount(i) >= 2);

test('dormant: a burned ruin hides its survivors; light, a bed and food wake it step by step', async () => {
  const { V, w, g, s, Y, step } = await ruinWorld(RUIN_ID, 'fire');
  const { FOLK_HOOKS } = await import('../src/mobs/folk.js');
  assert.ok(s.dormant && s.vx.dorm.stage === 0);
  assert.deepEqual(s.vx.dorm.lacks, ['bell', 'bed', 'light', 'food', 'cleansed'], 'the world arc\'s wake rule (src/world/arc.js)');
  assert.ok(s.folk.length >= 2 && s.folk.every(v => v.hidden), 'the survivors hide');
  assert.equal(FOLK_HOOKS.canTrade(s, s.folk[0]), false, 'nobody trades in a still village');
  step(400); assert.equal(s.vx.dorm.stage, 0, 'nothing supplied, nothing stirs');
  // a player lights it
  for (const [x, z] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { w.set(x, Y + 1, z, B.torch); recordEdit(w, x, Y + 1, z, B.torch); }
  step(400);
  assert.equal(s.vx.dorm.stage, 1, 'light: they stir');
  assert.ok(s.folk.every(v => !v.hidden && v.fearful), 'out of hiding, wary');
  assert.equal(FOLK_HOOKS.canTrade(s, s.folk[0]), false, 'wary folk do not trade');
  // a bed and bread thrown down by the well
  const { BED } = await import('../src/blocks.js');
  w.set(5, Y + 1, 5, BED[0][0]); recordEdit(w, 5, Y + 1, 5, BED[0][0]); w.set(5, Y + 1, 6, BED[1][0]); recordEdit(w, 5, Y + 1, 6, BED[1][0]);
  w.set(-2, Y + 1, -2, B.hearth_bell); recordEdit(w, -2, Y + 1, -2, B.hearth_bell);
  g.entities.drops = [{ id: B.bread, n: 3, pos: { x: 1, y: Y + 1, z: 1 } }];
  const events = []; g.events.on('folk', (k) => events.push(k));
  step(1200);
  assert.equal(g.entities.drops[0].n, 0, 'the bread was taken in');
  assert.equal(s.vx.dorm.stage, 3, 'everything it lacked: trading, then rebuilding');
  assert.ok(events.includes('revived'), 'the arc hears it woke');
  assert.ok(s.folk.every(v => !v.fearful)); assert.equal(FOLK_HOOKS.canTrade(s, s.folk[0]), true, 'now they trade');
  // rebuilding: a ruined house restored from the village's own plan
  step(600);
  const job = s.vx.jobs.find(j => j.kind === 'repair');
  assert.ok(job, 'a ruined house is being rebuilt');
  for (let k = 0; k < 2000 && job.planning; k++) step(1);
  assert.ok(job.steps.length > 0 && !job.planning, 'restoration steps from the restored plan');
  const P = job.params, c = { x0: -999 };
  assert.ok(job.steps.every(([x, , z]) => Math.abs(x) < 80 && Math.abs(z) < 80));
  s.vx.stock = { wood: 999, stone: 999, craft: 0, raw: 0 };
  advance(job, w, V.VS.claims, s.vx.stock, 100000);
  assert.ok(job.done && job.placed > 20, 'the house stands again: ' + job.placed);
  for (const [x, z] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) assert.equal(w.get(x, Y + 1, z), B.torch, 'the player\'s torches stay');
  assert.ok(V.VS.claims.player(w, 5, Y + 1, 5) && w.get(5, Y + 1, 5) === BED[0][0], 'and the player\'s bed');
});

test('restoration keeps the ruin\'s layout: the same houses in the same places', async () => {
  const { planVillage } = await import('../src/structgen/village.js');
  const { fakeTerrain } = await import('../src/structgen/terrain.js');
  const T = fakeTerrain({ base: 60, amp: 3 });
  for (const id of [11, 13, 99]) {
    const site = ruinSite(id, undefined); delete site.y;
    const a = planVillage({ ...site }, T, 5), b = planVillage({ ...site, restore: true }, T, 5);
    assert.deepEqual(b.pieces.map(p => [p.tag, p.x0, p.z0, p.x1, p.z1]), a.pieces.map(p => [p.tag, p.x0, p.z0, p.x1, p.z1]), 'village ' + id);
  }
});

test('trade kicks life: each trade lifts prosperity (bounded), joins the realm, gives light, and quickens a ruin', async () => {
  const { V, g, s } = await ruinWorld(RUIN_ID, 'siege');
  const { FOLK_HOOKS } = await import('../src/mobs/folk.js');
  const ARC = await import('../src/villagers/arc.js'); ARC.resetArc();
  const lit = []; g.arc = { light: (n, at, why) => lit.push([n, why]) };
  const p0 = prosperity(s, 0.5);
  for (let k = 0; k < 40; k++) FOLK_HOOKS.trade(s, s.folk[0], g);
  assert.equal(s.vx.trades, 40); assert.equal(s.vx.boost, 0.25, 'the boost is bounded');
  assert.ok(prosperity(s, 0.5) - p0 >= 0.24, 'prosperity rose');
  assert.ok(s.vx.realm.p, 'the place joined the trader\'s realm');
  assert.equal(lit.filter(x => x[1] === 'trade').length, 40, 'every trade is light for the arc');
  const { wakeScore } = await import('../src/villagers/revive.js');
  assert.ok(wakeScore({ light: true }, ['defence', 'bell', 'light'], 40) >= 0.66, 'trade carries a half-woken ruin on to trading');
  // classic prices: an ordinary place adds nothing, a thriving one at most three points, never dearer
  assert.equal(repBonus(0.4), 0); assert.ok(repBonus(1) === 3 && repBonus(0.7) >= 0);
});

test('shadow: an undefended place declines and falls still; a strong realm holds; near, the shadow raids', async () => {
  const { V, g, s, step } = await ruinWorld(RUIN_ID, 'fire');
  s.dormant = false; s.vx.kind = 'revived'; s.vx.dorm.stage = 4; s.food = 30; s.vx.stock = { wood: 50, stone: 50, craft: 0, raw: 10 };
  for (const v of s.folk) v.hidden = false;
  g.arc = { shadowAt: () => 0.95 };
  g.player.pos = { x: 5000, y: 61, z: 5000 };                  // nobody near
  for (let h = 0; h < 48 && s.folk.some(v => v.alive); h++) step(1000);
  assert.ok(s.food < 30 && s.vx.stock.wood < 50, 'food and stores are lost');
  assert.ok(s.folk.every(v => !v.alive), 'the folk left');
  assert.ok(s.dormant && s.vx.dorm.stage === 0, 'it is still again');
  // the same shadow against a well-guarded, prosperous place in a strong realm: nothing is lost
  const { resistance } = await import('../src/villagers/realm.js');
  const { declineHour } = await import('../src/villagers/revive.js');
  assert.equal(declineHour(0.95, resistance(0.9, 8, 80)), null, 'a strong realm holds');
  assert.ok(declineHour(0.95, resistance(0.1, 1, 0)), 'a weak one does not');
  // near a player, the shadow sends raiders instead
  const t = await ruinWorld(RUIN_ID + 1000, 'fire');
  t.s.dormant = false; t.s.folk.push({ fid: 1, seed: 1, alive: true, n: freshNeeds(1) });
  t.g.arc = { shadowAt: () => 0.95 }; const raids = []; t.g.raids = { start: (st) => raids.push(st.id), active: () => null };
  t.step(1001);
  assert.deepEqual(raids, [t.s.id], 'a raid on the undefended place');
});

test('multiplayer: one shared world of settlements, reputation per player, settlements run once a tick', async () => {
  const { V, g, s, step } = await ruinWorld(RUIN_ID, 'fire');
  const F = await import('../src/mobs/folk.js');
  const A = { pos: { x: 2, y: 61, z: 2 }, _session: { key: 'alice' } }, Bp = { pos: { x: 4, y: 61, z: 4 }, _session: { key: 'bob' } };
  g.sessions = new Set([{ player: A }, { player: Bp }]);
  const v = s.folk[0];
  g.player = A; F.gossipV(v, F.pidOf(g)).add('trading', 20); F.gossipOf(s, F.pidOf(g)).add('trading', 10); F.FOLK_HOOKS.trade(s, v, g);
  g.player = Bp;
  assert.ok(F.tradeRep(s, v, 'alice') > F.tradeRep(s, v, 'bob'), 'Alice\'s trading lowers her prices, not Bob\'s');
  assert.equal(F.tradeRep(s, v, null), 0, 'the single-player record is separate');
  assert.ok(s.vx.realm.alice && !s.vx.realm.bob, 'the place joined Alice\'s realm');
  // the server ticks systems once per player: the shared settlements advance once per game tick
  s.vx.dueWake = 0; let wakes = 0; const was = s.vx.dueWake;
  for (let i = 0; i < 10; i++) { g.ticks++; for (const p of [A, Bp]) { g.player = p; V.villagersSystem.tick(g); } }
  assert.ok(s.vx.dueWake > was && s.vx.dueWake - g.ticks <= 200, 'one upkeep per tick');
  const saved = JSON.parse(JSON.stringify(v));
  assert.ok(saved.gp.alice.trading === 20, 'per-player memory saves with the folk');
});

test('realm: trade raises the realm, gear tiers climb, prosperous places found daughter hamlets joined by roads', async () => {
  const R = await import('../src/villagers/realm.js');
  assert.deepEqual([0, 0.3, 0.5, 0.7, 0.9].map(R.tierOf), [0, 1, 2, 3, 4]);
  assert.deepEqual([0.1, 0.5, 0.9].map(p => R.gearOf(p).armor), [null, 'chain', 'skycrystal']);
  assert.ok(R.guardStats(0.9).damage > R.guardStats(0.1).damage && R.guards(0.9, 10) > R.guards(0.1, 10), 'more and stronger guards');
  assert.equal(R.houseRole(0.9, 3), 'townhouse'); assert.equal(R.houseRole(0.2, 3), 'cottage'); assert.ok(R.palettePick(0.8).stone);
  assert.ok(R.tradeSlots(1) === 13 && R.tradeSlots(0) === 4); assert.equal(R.apprenticeTier(0.9), 2, 'newcomers start as journeymen at most');
  const small = R.realmStrength([{ pop: 3, prosperity: 0.2, trades: 0 }]), big = R.realmStrength([{ pop: 12, prosperity: 0.9, trades: 40 }, { pop: 6, prosperity: 0.6, trades: 10 }], { field: 0.8, wealth: 0.5 });
  assert.ok(big > small * 3, `the realm grows with trade and people: ${small} -> ${big}`);
  // a thriving hamlet sends folk out to found a daughter
  const { V, g, w, s, step } = await ruinWorld(RUIN_ID, 'fire');
  s.dormant = false; s.vx.kind = 'revived'; s.vx.realm = { p: true }; s.food = 40; s.vx.boost = 0.25; s.vx.stock = { wood: 80, stone: 80, craft: 0, raw: 0 };
  for (let k = 0; k < 10; k++) s.folk.push({ fid: 2000 + k, seed: k, alive: true, n: freshNeeds(k), inv: { wood: 0, stone: 0, raw: 0 } });
  for (const v of s.folk) v.hidden = false;
  s.vx.dueField = 0; s.vx.dueRealm = 0;
  step(2);
  assert.ok(s.vx.prosperity >= 0.7, 'prosperous: ' + s.vx.prosperity);
  for (let k = 0; k < 40 && !s.vx.daughterAt; k++) { s.vx.dueRealm = 0; step(1); }
  const d = Object.values((await import('../src/mobs/folk.js')).FOLK_STATE.settlements).find(o => o.vx?.parent === s.id);
  assert.ok(d, 'a daughter hamlet');
  const far = Math.hypot(d.bell[0] - s.bell[0], d.bell[2] - s.bell[2]);
  assert.ok(far >= 55 && far <= 120, 'nearby, not on top: ' + far);
  assert.equal(d.folk.length, 3, 'three folk went'); assert.ok(d.vx.realm.p, 'it belongs to the same realm');
  assert.ok(s.vx.roads.some(r => r.to.join() === d.bell.join()), 'a road joins them');
  assert.ok(s.folk.some(v => v.guard), 'the mother keeps guards');
  assert.equal(s.vx.gear.armor, R.gearOf(s.vx.prosperity).armor, 'the folk are equipped for their prosperity');
});

test('the world arc: one wake rule, a survivor spawner it can call, light raising the odds, events it counts', async () => {
  const { V, g, s, step, w, Y } = await ruinWorld(RUIN_ID2, 'siege');
  const { Arc } = await import('../src/world/arc.js');
  const arc = g.arc = new Arc(); const counted = [];
  g.events.on('folk', (k) => counted.push(k)); g.events.on('trade', () => counted.push('trade'));
  assert.ok(s.vx.dorm.lacks.includes('defence'), 'a ruin that fell to siege also wants its monsters cleared');
  // the arc's gate is shut early in the world: everything brought, still only stirring
  const { BED } = await import('../src/blocks.js');
  w.set(0, Y + 1, 0, B.hearth_bell); w.set(4, Y + 1, 4, BED[0][0]); w.set(4, Y + 1, 5, BED[1][0]);
  for (let k = 0; k < 4; k++) { w.set(-3 + k, Y + 1, -4, B.torch); w.set(6 + k, Y, 0, B.farmland); }
  s.vx.dorm.kills = 2;
  step(1200);
  assert.equal(s.vx.dorm.stage, 1, 'the world has not begun to stir');
  arc.m.home = 0; arc.m.iron = 0;                              // a home and iron: stir 0.16, the wake gate opens
  assert.ok(arc.gates().wake);
  step(1200);
  assert.ok(s.vx.dorm.stage >= 3 && arc.counts.revived === 1 && arc.revived[RUIN_ID2] !== undefined, 'woken once, counted once: ' + JSON.stringify({ st: s.vx.dorm.stage, met: s.vx.dorm.met, c: arc.counts.revived, n: s.vx.dorm.needs, g: arc.gates() }));
  // the spawner other systems call
  const v = V.spawnSurvivorAt(g, [3, Y, 3], { sid: s.id });
  assert.ok(s.folk.includes(v) && counted.includes('settled'), 'a survivor joins and the arc hears of it');
  const lone = V.spawnSurvivorAt(g, [30, Y, 30]); assert.ok(lone.survivor && V.VS.survivors.some(r => r.v === lone));
  // a trade is an event the arc counts
  const { FOLK_HOOKS } = await import('../src/mobs/folk.js'); FOLK_HOOKS.trade(s, v, g);
  assert.ok(counted.includes('trade'));
  // light in the world brings more survivors out of the grey
  const { arcLight } = await import('../src/villagers/arc.js');
  arc.light = 0.8; assert.equal(arcLight(g), 0.8);
});

// ---------------------------------------------------------------- town economies
const E_ = await import('../src/villagers/economy.js');
const T_ = await import('../src/villagers/towns.js');
const bld = (spec) => Object.entries(spec).flatMap(([role, n]) => Array.from({ length: n }, () => ({ role })));
const TOWN = { field: 4, barn: 1, bakery: 1, smithy: 1, lumber_yard: 1, sawmill: 1, mine: 1, market_stall: 2, house: 8, chapel: 1, weaver: 1, tannery: 1 };
const days = (E, n) => { for (let h = 0; h < n * 24; h++) E_.economyHour(E, h % 24 >= 6 && h % 24 < 18), (E.hours % 24 === 0) && E_.economyDay(E); return E; };

test('economy: jobs per building, goods flow raw to processed to sold, a fed town grows', () => {
  const E = E_.newEconomy(bld(TOWN), 'thriving', 7);
  assert.equal(E.b.find(b => b.role === 'smithy').job, 'smelter'); assert.equal(E.b.find(b => b.role === 'bakery').job, 'baker');
  assert.equal(E.b.find(b => b.role === 'market_stall').job, 'merchant'); assert.equal(E.b.find(b => b.role === 'field').job, 'farmer');
  const pop0 = E.pop; days(E, 12);
  assert.ok(E.made.wheat > 0 && E.made.bread > 0, 'grain into bread');
  assert.ok(E.made.log > 0 && E.made.planks > 0, 'logs into planks');
  assert.ok(E.made.ore > 0 && E.made.ingot > 0, 'ore into iron');
  assert.ok(E.sold > 0 && E.coin > 0, 'the market sells the surplus');
  assert.ok(E.hunger < 0.1, 'nobody goes hungry');
  assert.ok(E.pop > pop0 && E.pop <= E_.room(E.b), `it grew into its houses: ${pop0} -> ${E.pop}`);
  assert.ok(E.prosperity > 0.55, 'prosperous: ' + E.prosperity.toFixed(2));
});

test('economy: prices follow supply and demand, but offers only ever meet classic prices', async () => {
  const { price } = await import('../src/trades.js');
  const hungry = E_.newEconomy(bld({ house: 8, market_stall: 1, smithy: 1 }), 'thriving', 3);
  hungry.stock.bread = 0; hungry.stock.wheat = 0; hungry.price = E_.prices(hungry);
  assert.ok(hungry.price.bread > 1.2, 'bread is dear where none is baked: ' + hungry.price.bread.toFixed(2));
  const glut = E_.newEconomy(bld({ field: 6, house: 2 }), 'thriving', 3); glut.stock.wheat = 500; glut.price = E_.prices(glut);
  assert.ok(glut.price.wheat < 0.8, 'grain is cheap where it piles up');
  const sellBread = { give: { id: B.lumen_shard, n: 1 }, take: { id: B.bread, n: 6 }, demand: 0, mult: 0.05, uses: 0, max: 16 };
  const buyWheat = { give: { id: B.wheat, n: 20 }, take: { id: B.lumen_shard, n: 1 }, demand: 0, mult: 0.05, uses: 0, max: 16 };
  T_.applyEconDemand(hungry, { offers: [sellBread] }); T_.applyEconDemand(glut, { offers: [buyWheat] });
  assert.ok(sellBread.demand > 0 && sellBread.demand <= E_.ECON_DEMAND_MAX, 'scarce bread: the classic demand rises (bounded)');
  assert.ok(buyWheat.demand > 0 && buyWheat.demand <= E_.ECON_DEMAND_MAX, 'glutted grain: they want more of it per shard');
  const classic = (o) => Math.max(1, Math.min(64, o.give.n + Math.max(0, Math.floor(o.give.n * o.demand * o.mult))));
  assert.equal(price(buyWheat, 0, 0), classic(buyWheat), 'the classic formula, nothing else');
  const o = { give: { id: B.lumen_shard, n: 1 }, take: { id: B.bread, n: 6 }, demand: 9, mult: 0.05 };
  T_.applyEconDemand(hungry, { offers: [o] }); assert.equal(o.demand, 9, 'never lowered below what classic restock left');
});

test('economy: a town without food shrinks and falls; a rebuilding town raises its buildings and thrives', () => {
  const starving = E_.newEconomy(bld({ house: 8, chapel: 1 }), 'thriving', 5); starving.stock.bread = 0; starving.stock.wheat = 0; starving.coin = 0;
  const p0 = starving.pop; days(starving, 40);
  assert.ok(starving.shrank > 0 && starving.pop < p0, 'people leave');
  assert.equal(starving.state, 'fallen', 'and in the end it falls');
  const R = E_.newEconomy(bld(TOWN), 'rebuilding', 11);
  const ruined0 = R.b.filter(b => b.ruined).length; assert.ok(ruined0 > 3);
  R.stock.planks = 400; R.stock.stone = 400;
  days(R, 30);
  assert.ok(R.b.filter(b => b.ruined).length < ruined0, 'buildings rise again');
  for (let k = 0; k < 6 && R.state === 'rebuilding'; k++) { R.stock.planks += 300; R.stock.stone += 300; days(R, 20); }
  assert.equal(R.state, 'thriving', 'rebuilt: it thrives');
});

test('towns live: workers per building near players, caravans on the road between towns, coarse when far', async () => {
  const V = await import('../src/villagers/index.js'); V.resetVillagers();
  const { FOLK_STATE } = await import('../src/mobs/folk.js'); FOLK_STATE.settlements = {};
  const w = FakeWorld.flat(B.grass, 60), g = fakeGame(w, null); g.ticks = 1000;
  let n = 0; const mk = (x, spec) => ({ type: 'town', kind: 'town', id: 700 + (n++), x, z: 0, y: 60, r: 40, buildings: bld(spec).map((b, i) => ({ ...b, box: { x0: x - 30 + (i % 8) * 8, z0: -10 + Math.floor(i / 8) * 8, x1: x - 25 + (i % 8) * 8, z1: -5 + Math.floor(i / 8) * 8, y0: 60 } })) });
  const farmTown = V.townSettlement(g, mk(0, { field: 8, barn: 1, house: 6, market_stall: 1 }));
  const smithTown = V.townSettlement(g, mk(300, { smithy: 2, mine: 1, house: 6, market_stall: 1 }));
  assert.ok(farmTown.vx.econ && smithTown.vx.econ && farmTown.abstract);
  // a player at the farm town: its workers come out, each to its building, in its classic trade
  g.player.pos = { x: 0, y: 61, z: 0 }; farmTown.vx.dueTown = 0;
  for (let i = 0; i < 3; i++) { g.ticks++; V.villagersSystem.tick(g); }
  const workers = farmTown.folk.filter(v => v.alive && v.econJob);
  assert.ok(workers.length >= 4 && workers.length <= 24, 'workers: ' + workers.length);
  assert.ok(workers.some(v => v.econJob === 'farmer' && v.prof === 'farmer') && workers.every(v => v.work), 'each at its building, in its trade');
  // far away now: hours pass coarsely; grain goes by caravan to the smiths' town
  g.player.pos = { x: 5000, y: 61, z: 5000 };
  const wheat0 = smithTown.vx.econ.stock.wheat;
  const t0 = performance.now();
  let departed = 0; for (let h = 0; h < 24 * 6; h++) { g.ticks += 1000; g.time = (g.time + 1000) % 24000; V.villagersSystem.tick(g); departed = Math.max(departed, V.VS.caravans.length); }
  const ms = performance.now() - t0;
  assert.ok(departed > 0, 'a caravan set out');
  assert.ok(smithTown.vx.econ.stock.wheat > wheat0 || smithTown.vx.econ.bought > 0, 'grain reached the smiths');
  assert.ok(farmTown.vx.econ.caravans > 0, 'the farm town was paid');
  assert.ok(farmTown.vx.roads.some(r => r.to.join() === smithTown.bell.join()), 'a road between them');
  assert.ok(ms < 400, 'six days of two towns, coarse: ' + ms.toFixed(1) + ' ms');
  // a big city costs little an hour
  const city = E_.newEconomy(bld({ field: 40, house: 120, market_stall: 12, smithy: 6, bakery: 6, mine: 4, lumber_yard: 4, sawmill: 4, chapel: 3, barracks: 4 }), 'thriving', 9);
  const t1 = performance.now(); days(city, 10); const per = (performance.now() - t1) / 240;
  assert.ok(per < 0.5, 'a city hour: ' + per.toFixed(3) + ' ms'); assert.ok(city.pop > 100);
});

test('gear shows: tools in workers\' hands and armour on guards, by the settlement\'s prosperity', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { biped } = await import('../src/mobs/hostile.js');
  const { equip, ARMOR_COLOR } = await import('../src/villagers/gear.js');
  const mk = () => { const model = biped({ skin: '#c8987a', shirt: '#7a5a3a', pants: '#5a4030', robe: true, folded: true }); return { model, health: 20, def: { health: 20 } }; };
  const colours = (e) => e.gearParts.map(p => '#' + p.material.color.getHexString());
  const poor = mk(); equip(poor, 0.1, false);
  assert.equal(poor.gear.tool, 'wooden'); assert.ok(poor.gearParts.length >= 1 && !poor.gear.armor, 'a poor worker: a wooden tool');
  const rich = mk(); equip(rich, 0.7, false); assert.equal(rich.gear.tool, 'iron');
  const g1 = mk(), g2 = mk(); equip(g1, 0.3, true); equip(g2, 0.9, true);
  assert.equal(g1.gear.armor, 'leather'); assert.equal(g2.gear.armor, 'skycrystal');
  assert.ok(colours(g1).includes(ARMOR_COLOR.leather) && colours(g2).includes(ARMOR_COLOR.skycrystal), 'the armour shows in its colour');
  assert.ok(g2.gearParts.some(p => p.parent === g2.model.head), 'a helmet on the head');
  assert.ok(g2.health > g1.health && g1.health > 20, 'better armour, more to break through');
  const n = g2.gearParts.length; assert.equal(equip(g2, 0.9, true), false, 'not rebuilt while nothing changed'); assert.equal(g2.gearParts.length, n);
  equip(g2, 0.3, true); assert.equal(g2.gear.armor, 'leather', 'a poorer place: poorer armour');
  assert.ok(!g2.model.root.children.some(c => c.material?.color && '#' + c.material.color.getHexString() === ARMOR_COLOR.skycrystal), 'the old pieces are taken off');
});
