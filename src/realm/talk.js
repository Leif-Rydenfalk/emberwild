// Talking to people: no dialogue screen. Sneak and use a villager (Leif: "you manually talk to people and get
// followers and create orders, and more and more people respond and notice you and answer and help you").
//   empty hand     they answer you: a gesture (hearts, a warm glint, a grey shake), a short line in the lore voice
//                  (a subtitle for a moment) from what they think of you and how their place fares. The first time,
//                  they know your face (deed 'met').
//   a gift         an emerald (lumen_shard), gold, a diamond (skycrystal), food: given one at a time, it is remembered
//                  (deed 'gift' by its worth) and the settlement is the richer for it.
//   a sign         a spoken order, shown by what you hold (vanilla things): a torch (light the lamps), wheat
//                  (sow the fields), cobblestone or bricks (build), a sword (take up arms: a small levy), a book
//                  (teach the children), a hearth bell or a bed (take in the fleeing), gravel (lay roads), a blank chart (send a
//                  scout the way you face). Whether they do it is their willingness (src/realm/standing.js:
//                  standing x your power x the medium, a spoken word weighs least); a yes is a nod and green motes
//                  and the order joins the settlement's own life (a spoken law that fades unless it is renewed, or
//                  a job on its work queue); a no is a shake.
//   a writ or law  handed over to be carried: they take it to the place it names (a messenger on the roads,
//                  src/realm/law.js posts), or to their own hall when it names none.
// Without sneaking, villagers trade and take food as before (src/mobs/folk.js).
import { MOBS } from '../entities.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { R, onRealm, nameOf, pledgedSet } from './state.js';
import { standing, willing, deed, bucket, pledged as isPledged } from './standing.js';
import { lineFor, answer, LINES } from './voice.js';
import { rngOf, pick } from '../lore/fragments.js';
const thanks = k => pick(rngOf(k | 0), LINES.thanks);
import { deliverLaw, postJob, readTerms } from './law.js';
import { nearest } from './model.js';
import { baseline } from '../magic/power.js';
import { sealedOf, postItem } from './items.js';
import { orderByHand } from './orders.js';
import { isSignificant, identity } from './places.js';
import { returnHeirloom } from './heirlooms.js';
import { respectStage, activeCommission, collectCommission, debtOf, repayDebt, requestVillageProject, memoryLine, folkName } from '../villagers/respect.js';
import { recruit } from '../army/followers.js';

export const TALK = { say: 3200, giftWorth: { lumen_shard: 1, gold_ingot: 0.6, gold_nugget: 0.08, skycrystal: 2.5, bread: 0.15, steak: 0.15, baked_potato: 0.1, iron_ingot: 0.3 } };
// held thing -> the spoken order it shows
export const SIGNS_HELD = {
  torch: ['law', 'light'], lantern: ['law', 'light'], glow_lamp: ['law', 'light'], wheat: ['law', 'farm'], wheat_seeds: ['law', 'farm'],
  cobblestone: ['job', 'build'], bricks: ['job', 'build'], stone_bricks: ['job', 'walls'], stone: ['job', 'walls'],
  iron_sword: ['job', 'levy', 12], stone_sword: ['job', 'levy', 6], wooden_sword: ['job', 'levy', 3], skycrystal_sword: ['job', 'levy', 24],
  book: ['law', 'school'], bookshelf: ['law', 'school'], hearth_bell: ['law', 'sanctuary'], bed: ['law', 'sanctuary'], gravel: ['law', 'roads'], trodden_path: ['law', 'roads'],
  chart: ['job', 'scout'], lumen_block: ['law', 'trade'],
};
const VERB_STANDING = { light: 'help', farm: 'help', build: 'build', walls: 'build', levy: 'fight', school: 'help', sanctuary: 'help', roads: 'build', scout: 'scout', trade: 'trade' };
const nameOfId = id => ITEMS[id]?.name || BLOCKS[id]?.name;

function settlementOf(g, e) {
  const W = R.W; if (!W) return -1;
  const sid = e.folk?.sid; if (sid != null) { const i = R.links.get(String(sid)); if (i !== undefined) return i; }
  return nearest(W.S, W.G, e.pos.x, e.pos.z, 160);
}
function say(g, e, text, tone) {
  if (!text) return;
  const t = g.ticks | 0; if (e._realmSaid && t - e._realmSaid < 30) return; e._realmSaid = t;
  try { g.ui?.toast?.(text, 'realm-say'); } catch {}
  const x = e.pos.x, y = e.pos.y + 2.1, z = e.pos.z;
  if (tone === 'warm') g.particles?.hearts?.(x, y, z, 2);
  else if (tone === 'yes') g.particles?.glints?.(x, y, z, 0x60e080, 5);
  else if (tone === 'no') g.particles?.burst?.(x, y, z, 0x606060, 5);
  else g.particles?.glints?.(x, y, z, 0xffc070, 3);
  try { g.audio?.mob?.(e.type, 'idle', g.player.pos.distanceTo?.(e.pos) ?? 4); } catch {}
}

export function talk(g, e, stack) {
  const W = R.W, p = g.player; if (!W || !p) return false;
  if (e.realmMsg) return true;                    // a messenger: comes to you on its own
  const i = settlementOf(g, e), S = W.S;
  const who = e.folk ? e : i >= 0 ? 's:' + i : null; if (!who) return false;
  const B = bucket(g), key = e.folk ? 'f:' + e.folk.fid : 's:' + i;
  if (!B.recs[key] || B.recs[key].k < 0.1) deed(g, 'met', 1, who);
  const st = standing(g, who), name = stack ? nameOfId(stack.id) : null;
  const place = i >= 0 ? { threat: S.threat[i], hungry: S.food[i] < S.pop(i) * 2.4 * 1.5, grief: S.grief[i], prosper: S.prosper[i], held: S.owner[i] >= 0 } : {};
  // a sealed writ or law to carry
  const sealed = stack && sealedOf(stack);
  if (sealed) {
    if (e.folk && orderByHand(g, e, stack)) { say(g, e, answer(true, g.ticks), 'yes'); deed(g, 'answered', 0.1, who); R.dirty = true; return true; }   // a standing order, or an oath (orders.js)
    const w = willing(g, who, { verb: 'help', authority: sealed.a, from: sealed.from });
    if (Math.random() < Math.max(0.15, w)) { postItem(g, W, stack, i, e); p.consumeHeld(); say(g, e, answer(true, g.ticks), 'yes'); deed(g, 'answered', 0.1, who); }
    else say(g, e, answer(false, g.ticks), 'no');
    return true;
  }
  // an heirloom of their family, brought home (heirlooms.js)
  if (stack && e.folk && returnHeirloom(g, e, stack, who)) { say(g, e, thanks(g.ticks), 'warm'); R.dirty = true; return true; }
  // B.8: collect a ready commission directly on talk
  if (e.folk) {
    const comm = activeCommission(g, e.folk);
    if (comm && (g.ticks | 0) >= comm.due) { collectCommission(g, e.folk); say(g, e, `Here is your ${comm.name}.`, 'warm'); return true; }
  }
  // B.7: emerald gifted while owing village debt repays debt first
  if (name === 'lumen_shard' && e.folk?.sid && debtOf(g, e.folk.sid) > 0) {
    p.consumeHeld(1);
    const rep = repayDebt(g, e.folk.sid, 1);
    say(g, e, rep.cleared ? 'Your word is gold. The debt is paid.' : `${rep.remaining} still owed. We trust you.`, 'warm');
    return true;
  }
  // A.5: from Protector onward, villagers volunteer to follow/guard/carry for free when shown a shield or chest
  if (e.folk && !e.folk.baby && !e.folk.wayfarer && !e.folk.simple && (name === 'shield' || name === 'chest' || name === 'bundle')) {
    const { stage } = respectStage(g, e.folk.sid || e);
    if (stage >= 2 || e.folk.savedBy) {
      const r = recruit(g, e, Math.random, { paid: true });
      if (r === 'ok') { say(g, e, `${folkName(e.folk)} steps up beside you: "I will walk with you."`, 'yes'); return true; }
      if (r === 'few') { say(g, e, 'Too few of us are left to spare a hand.', 'no'); return true; }
      if (r === 'cap') { say(g, e, 'Your band is already full.', 'no'); return true; }
    } else {
      say(g, e, 'Prove yourself to our village first.', 'no');
      return true;
    }
  }
  // A.6 & Idea #8: voice in the village — leader direct expansion directives (watch post, farm, yard, workshop, gatehouse, silo)
  const DIRECT_PROJ = { oak_fence: 'watchpost', iron_hoe: 'farm', stone_hoe: 'farm', wooden_hoe: 'farm', skycrystal_hoe: 'farm', oak_log: 'yard', crafting_table: 'workshop', anvil: 'workshop', barrel: 'silo', straw_bale: 'silo', oak_door: 'gatehouse' };
  if (e.folk?.sid && name && DIRECT_PROJ[name]) {
    const fs = g.folk?.state?.settlements?.[e.folk.sid];
    const dir = p.yaw !== undefined ? [-Math.sin(p.yaw), -Math.cos(p.yaw)] : null;
    const r = fs ? requestVillageProject(g, fs, DIRECT_PROJ[name], dir) : { ok: false, reason: 'none' };
    if (r.ok) { say(g, e, answer(true, g.ticks), 'yes'); return true; }
    if (r.reason === 'stage') { say(g, e, answer(false, g.ticks), 'no'); return true; }
  }
  // a gift
  const worth = name && TALK.giftWorth[name];
  if (worth && !(SIGNS_HELD[name])) {
    p.consumeHeld(1);
    deed(g, 'gift', worth, who);
    if (i >= 0) { if (name === 'lumen_shard') S.emerald[i] += 1; else if (/bread|steak|potato/.test(name)) S.food[i] += worth * 40; else S.goods[i] += worth * 10; }
    say(g, e, thanks(g.ticks), 'warm');
    return true;
  }
  // a spoken order
  const sign = name && SIGNS_HELD[name];
  if (sign && i >= 0) {
    const [how, verb, n] = sign;
    const pw = baseline(p), w = willing(g, who, { verb: VERB_STANDING[verb] || 'help', from: 'word', authority: 0.2 + pw, settlement: String(i) });
    const yes = Math.random() < w;
    if (yes) {
      if (how === 'law') deliverLaw(W, i, { terms: { [verb]: 1 }, a: Math.min(0.5, 0.15 + pw * 0.6), from: 'word', by: 'p' }, w);
      else {
        const dir = verb === 'scout' ? [-Math.sin(p.yaw || 0), -Math.cos(p.yaw || 0)] : null;
        postJob(W, { verb, i, n: n ?? null, a: Math.min(0.5, 0.15 + pw * 0.6), from: 'word', dir, by: 'p' });
        if (verb === 'scout') p.consumeHeld(1);
      }
      deed(g, 'answered', 0.05, who); R.dirty = true;
      // A.6: also queue a real block-by-block village build project when Protector+ asks for walls, watchpost, or farm
      if (e.folk?.sid) {
        const fs = g.folk?.state?.settlements?.[e.folk.sid];
        const proj = verb === 'walls' || verb === 'build' ? 'wall' : verb === 'farm' ? 'farm' : verb === 'light' && name === 'lantern' ? 'watchpost' : null;
        if (fs && proj) requestVillageProject(g, fs, proj);
      }
      say(g, e, answer(true, g.ticks), 'yes');
    } else say(g, e, answer(false, g.ticks), 'no');
    return true;
  }
  // revered in a place of power, its people share their art: a while of its aspect (once a day)
  if (i >= 0 && isSignificant(W, i) && st.respect > 0.7 && st.trust > 0.5 && S.owner[i] < 0 && !(S.flags[i] & 32)) {
    const id = identity(W, i), day = Math.floor((g.ticks || 0) / 24000), B2 = bucket(g);
    B2.granted ||= {};
    if (id.fx && B2.granted[i] !== day && p.fx?.add) { B2.granted[i] = day; p.fx.add(id.fx, 1 + Math.round(id.tier), 3600); g.particles?.runes?.(p.pos.x, p.pos.y + 1, p.pos.z, 0xc8a8ff, 8, 0.8, 1.2); }
  }
  // only words: personal rescue memory & standing-stage greeting when respected, else classic lore line
  const rInfo = e.folk ? respectStage(g, e.folk.sid || e) : null;
  const mem = e.folk && (e.folk.savedBy || (rInfo && rInfo.stage >= 1)) ? memoryLine(g, e.folk) : null;
  say(g, e, mem || lineFor({ s: st, place, pledged: i >= 0 && isPledged(g, String(i)), seed: (g.ticks / 200) | 0 ^ (e.id | 0) }), st.respect > 0.6 || (rInfo && rInfo.stage >= 2) ? 'warm' : st.known < 0.12 ? 'no' : null);
  return true;
}

// sneak-use on folk: talk; otherwise what folk always did
for (const t of ['hearthfolk', 'wayfarer']) {
  const d = MOBS[t]; if (!d || d._realmTalk) continue;
  const prev = d.onInteract;
  d.onInteract = (o) => { const { game: g, ent: e, stack } = o; if ((g.player?.sneak || e.realmMsg) && R.W) { try { if (talk(g, e, stack)) return; } catch (err) { console.error(err); } } return prev?.(o); };
  d._realmTalk = true;
}
export { readTerms };
