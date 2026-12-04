// Villager needs and the utility scheduler. Pure module (no DOM, no three.js): the multiplayer server and the
// node tests run it as is.
//
// Every folk carries six needs in [0, 1] (1 = met): food, rest, safety, comfort (warmth and a good home field),
// work (a day's labour) and company. They drift each tick by what the folk is doing and where it stands. The
// scheduler scores every action against the needs, the time of day, the folk's trade and what the settlement
// lacks, and keeps the current one unless another beats it by a margin (no dithering).
import { folkPhase } from '../mobs/folk.js';

export const NEED_KEYS = ['food', 'rest', 'safety', 'comfort', 'work', 'company'];
// change per tick: [awake drift, while the matching action runs]
export const DRIFT = {
  food: [-1 / 14000, 0],             // about two meals a day
  rest: [-1 / 15000, 1 / 4500],      // a night's sleep fills it
  safety: [1 / 600, 0],              // comes back quickly once no threat is near
  comfort: [0, 0],                   // follows the place (aura, light, shelter), see tickNeeds
  work: [-1 / 9000, 1 / 2500],
  company: [-1 / 12000, 1 / 1500],
};
export function freshNeeds(seed = 0) {
  const j = k => 0.6 + ((Math.imul((seed >>> 0) + k * 7919, 2654435761) >>> 0) % 1000) / 4000;
  return { food: j(1), rest: j(2), safety: 1, comfort: 0.6, work: j(3), company: j(4) };
}
const clamp = x => (x < 0 ? 0 : x > 1 ? 1 : x);
// ctx: { act, threat (0..1 nearness), place (0..1 comfort of where it stands), others (folk near) }
export function tickNeeds(n, ctx, dt = 1) {
  const a = ctx.act || 'idle';
  n.food = clamp(n.food + DRIFT.food[0] * dt);
  n.rest = clamp(n.rest + (a === 'sleep' ? DRIFT.rest[1] : a === 'rest' ? DRIFT.rest[1] / 3 : DRIFT.rest[0]) * dt);   // a seat by the fire restores a third as fast as a bed
  n.safety = ctx.threat > 0 ? clamp(Math.min(n.safety, 1 - ctx.threat)) : clamp(n.safety + DRIFT.safety[0] * dt);
  n.comfort = clamp(n.comfort + ((ctx.place ?? 0.5) - n.comfort) * Math.min(1, dt / 1200));
  n.work = clamp(n.work + (WORKISH.has(a) ? DRIFT.work[1] : DRIFT.work[0]) * dt);
  n.company = clamp(n.company + ((ctx.others || 0) > 0 && (a === 'socialize' || a === 'trade_folk') ? DRIFT.company[1] : (ctx.others || 0) > 1 ? DRIFT.company[1] / 4 : DRIFT.company[0]) * dt);
  return n;
}
export const WORKISH = new Set(['work', 'farm', 'chop', 'mine', 'build', 'haul', 'cook', 'repair', 'light', 'defend', 'craft', 'clear']);

// trade -> the chores it leans to (multiplier on the chore's score)
export const LEAN = {
  farmer: { farm: 1.6, cook: 1.1, clear: 1.2 }, shepherd: { farm: 1.2, craft: 1.3 }, fisherman: { farm: 1.0, cook: 1.2 }, butcher: { cook: 1.6 },
  mason: { mine: 1.6, build: 1.4, craft: 1.3 }, toolsmith: { repair: 1.5, build: 1.2, mine: 1.1, craft: 1.6 }, weaponsmith: { defend: 1.8, repair: 1.2, craft: 1.4 },
  armorer: { defend: 1.8, repair: 1.2, craft: 1.4 }, fletcher: { chop: 1.6, defend: 1.2, craft: 1.3 }, leatherworker: { cook: 1.2, haul: 1.2, craft: 1.3 },
  cleric: { light: 1.8, haul: 1.0 }, librarian: { haul: 1.3, light: 1.2 }, cartographer: { haul: 1.3, build: 1.1, clear: 1.2 },
  none: { chop: 1.3, mine: 1.2, build: 1.3, haul: 1.1, clear: 1.4, craft: 1.1 },
};
export const isGuard = v => !!(v && !v.baby && (v.guard || v.prof === 'weaponsmith' || v.prof === 'armorer'));

// ctx for scoring (all optional, 0 when unknown):
//   time, threat (0..1), inside (bool), dusk (bool), food (settlement food), wood, stone (stock),
//   build (an active build job with materials), buildNeeds ('wood' | 'stone' | null), fields (cells to tend),
//   trees, rocks (reachable), dark (unlit spots near houses), torches (can make), damaged (blocks to repair),
//   pot (a cooking pot), raw (raw crops in stock), full (carried load 0..1), carry (holds what a build lacks),
//   others (folk near), seats (chairs, stools and fires in the settlement), hurt (below 70% health)
export function scoreActions(v, c) {
  const n = v.n || freshNeeds(v.seed), phase = folkPhase(c.time ?? 6000), night = phase === 'sleep';
  const lean = LEAN[v.prof || 'none'] || {}, L = k => lean[k] || 1;
  const S = {};
  const hungry = 1 - n.food, tired = 1 - n.rest, idle = 1 - n.work, lonely = 1 - n.company;
  // fear first
  if (c.threat > 0) { if (isGuard(v)) S.defend = 9 + c.threat * 2 * L('defend'); else S.flee = 8 + c.threat * 3; }
  // body
  S.sleep = night ? 4 + tired * 3 : tired > 0.85 ? 3 + tired : 0;
  S.shelter = night && !c.inside ? 4.5 : (c.threat > 0 && !isGuard(v) ? 3 : 0);
  S.eat = (c.food > 0 ? 1 : 0.15) * hungry * hungry * 9;
  // a rest at home: evenings and when tired or hurt, on a chair or stool, else warming at the fire (villagers/rest.js); needs a seat or a fire to exist
  if (!night && c.seats > 0) S.rest = Math.max(phase === 'wander' ? 3.2 + tired : 0, phase === 'gather' ? 1.2 + tired * 3 : 0, tired > 0.55 ? 1.5 + tired * 2.5 : 0, c.hurt ? 3 : 0);
  if (night || v.baby || v.simple) {          // children and the simple folk never do chores
    S.socialize = night ? 0 : 1 + lonely * 2;
    S.wander = 0.6;
    return S;
  }
  const dayWork = phase === 'work' || phase === 'wake' ? 1 : phase === 'wander' ? 0.5 : 0.35;
  const w = (0.8 + idle * 2.2) * dayWork;      // the wish to be useful
  if (v.work && v.prof) S.work = w * 1.1 * (phase === 'work' ? 1.2 : 0.6);
  if (v.want && v.work) S.work = 3.2;          // a claimed station not reached yet: go and take the trade
  if (c.fields > 0) S.farm = w * L('farm') * Math.min(1.5, 0.6 + c.fields / 8);
  if (c.trees > 0) S.chop = w * L('chop') * (c.buildNeeds === 'wood' ? 1.4 : c.wood < 24 ? 0.9 : 0.35);
  if (c.rocks > 0) S.mine = w * L('mine') * (c.buildNeeds === 'stone' ? 1.4 : c.stone < 24 ? 0.8 : 0.3);
  if (c.build) S.build = w * L('build') * 1.35;
  if (c.clearSpots > 0) S.clear = w * L('clear') * (0.85 + Math.min(0.65, c.clearSpots / 12));
  if ((c.craftNeed || c.buildNeeds === 'craft') && (c.wood || 0) >= 2 && (c.stone || 0) >= 2) S.craft = w * L('craft') * (c.buildNeeds === 'craft' ? 1.5 : 1.15);
  if (c.full > 0.5) S.haul = 2 + c.full * 2 * L('haul');
  if (c.carry) S.haul = Math.max(S.haul || 0, 3.4);       // carrying what the builders are waiting for
  if (c.pot && c.raw >= 3 && c.food < 24) S.cook = w * L('cook') * 1.1;
  if (c.damaged > 0) S.repair = w * L('repair') * 1.1;
  if (c.dusk && c.dark > 0 && c.torches) S.light = 3 * L('light');
  S.socialize = (phase === 'gather' ? 2.6 : 0.4) + lonely * 2.4;
  if (phase === 'gather' && (c.others || 0) > 0 && c.full > 0) S.trade_folk = 1.6 + lonely;
  S.wander = 0.5;
  // Weather- & storm-reactive work schedule (1:1 parity with Rust schedule_batch)
  const storm = c.storm > 0 ? Math.min(1, c.storm) : 0;
  if (storm > 0.4) {
    const od = Math.max(0.25, 1 - 0.65 * storm);
    for (const oa of ['farm', 'chop', 'mine', 'clear', 'build']) if (S[oa] !== undefined) S[oa] *= od;
    if (S.craft !== undefined) S.craft += 0.9 * storm;
    if (S.cook !== undefined) S.cook += 0.9 * storm;
    if (S.work !== undefined) S.work += 0.6 * storm;
    if (S.repair !== undefined) S.repair += 0.5 * storm;
    if (S.rest !== undefined) S.rest += 0.8 * storm;
    if (!c.inside && !isGuard(v)) S.shelter = Math.max(S.shelter || 0, 1.8 * storm);
  }
  // Mastery preference: seasoned artisans slightly favor their mastered craft (+8% per tier)
  if (v.mastery) {
    let bestSkill = null, bestXp = 0;
    for (const k in v.mastery) if (v.mastery[k] > bestXp) { bestXp = v.mastery[k]; bestSkill = k; }
    const tier = bestXp >= 30 ? 3 : bestXp >= 15 ? 2 : bestXp >= 5 ? 1 : 0;
    if (tier > 0 && bestSkill && S[bestSkill] !== undefined) S[bestSkill] *= 1 + 0.08 * tier;
  }
  return S;
}
// pick the best action, keeping the current one unless another is clearly better
export const STICKY = 0.6;
export function chooseAction(v, c) {
  const S = scoreActions(v, c), cur = v.act?.name;
  let best = 'wander', bs = -Infinity;
  for (const k in S) { const s = S[k] + (k === cur ? STICKY : 0); if (s > bs) { bs = s; best = k; } }
  return { name: best, score: bs, scores: S };
}
