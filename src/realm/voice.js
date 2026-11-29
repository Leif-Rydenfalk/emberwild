// The realm's voice: the few words people say to you and the letters they send. Short, plain, worn (the lore voice:
// src/lore/voice.js), never explaining a mechanic. Spoken lines show for a moment as a subtitle; letters are
// written books (the only place the realm writes more than a line). Pure: data and small deterministic helpers.
import { rngOf, pick, wear } from '../lore/fragments.js';
import { nameOf } from './state.js';

export const LINES = {
  stranger: ['...', 'We do not know you.', 'Keep to the road, traveller.', 'The well is for the village.', 'Another one from the hills.'],
  known: ['You again.', 'They say you cleared the old road.', 'Light your way home.', 'Mind the dark past the fields.'],
  liked: ['Good to see you.', 'The bell rang well for you.', 'Sit, if you like. There is bread.', 'They talk of you in the market.'],
  revered: ['Keeper.', 'We heard. All of us heard.', 'Say the word.', 'The children ask about you.'],
  feared: ['We want no trouble.', 'Take what you came for.', 'Please.'],
  pledged: ['We are yours, if you will have us.', 'Your sign hangs in the hall.', 'Our lamps are lit for you.'],
  hungry: ['The granary is low.', 'Little bread this week.', 'The fields did not come in.'],
  threat: ['They are on the east road.', 'Drums at night. Three nights now.', 'Banners on the ridge.', 'The host is coming.'],
  grief: ['We buried four this week.', 'They came from the burned place with nothing.', 'Do not ask about the mill.'],
  held: ['Not here. Not with them watching.', '...'],
  thriving: ['Good year.', 'The caravan came in heavy.', 'They are building again by the river.'],
  yes: ['It will be done.', 'Aye.', 'As you say.', 'We will see to it.'],
  no: ['Not for you.', 'Who are you to ask?', 'No.', 'Ask the bell, not us.'],
  thanks: ['For us?', 'This will feed a house.', 'We will not forget.'],
};
// what a person says to you (one line), from what they think of you and how their place fares
export function lineFor({ s, place = {}, pledged = false, seed = 0 }) {
  const r = rngOf(seed | 0);
  const pool = [];
  if (place.held) return pick(r, LINES.held);
  if (s.fear > 0.55 && s.respect < 0.5) pool.push(...LINES.feared);
  else if (pledged) pool.push(...LINES.pledged);
  else if (s.known < 0.12) pool.push(...LINES.stranger);
  else if (s.respect > 0.7 && s.trust > 0.5) pool.push(...LINES.revered);
  else if (s.respect > 0.4 && s.trust > 0.35) pool.push(...LINES.liked);
  else pool.push(...LINES.known);
  if (place.threat > 0.4) pool.push(...LINES.threat, ...LINES.threat);
  if (place.hungry) pool.push(...LINES.hungry);
  if (place.grief > 0.4) pool.push(...LINES.grief);
  if (place.prosper > 0.75 && !place.threat) pool.push(...LINES.thriving);
  return pick(r, pool);
}
export const answer = (yes, seed = 0) => pick(rngOf(seed | 0), yes ? LINES.yes : LINES.no);

// letters: { title, text, pages } for a messenger's post (kind: tribute, pledge, plea) or a scout's report
export function letterFor(g, W, e) {
  const from = e.from >= 0 ? nameOf(e.from) : null, r = rngOf(((e.from | 0) * 977 + (W.hour | 0)) | 0);
  if (e.kind === 'tribute') return null;      // tribute comes as it is: a purse
  if (e.kind === 'pledge') return { title: from || 'A letter', text: pick(r, [`${from} is yours, if you will have us. We send what we can spare.`, `The elders of ${from} have met. Our bell rings for you now.`, `From ${from}. We have heard enough. We will follow.`]) };
  if (e.kind === 'plea') {
    const S = W.S, i = e.from, lord = nearestLord(W, S.x[i], S.z[i]);
    const who = lord ? `the ${lord.banner.sign}` : 'a host';
    const line = pick(r, [`${who} is on the road to ${from}. Our walls are low. Come.`, `To the one who keeps the light: ${who} has been seen from ${from}. We send this and pray it is enough.`, `${from} asks. Drums at night, ${who} on the hills. We cannot hold alone.`]);
    return { title: `From ${from}`, text: wear(line, r, 0.03) };
  }
  return null;
}
export function nearestLord(W, x, z) {
  let best = null, bd = Infinity;
  for (const l of W.lords || []) { if (l.fallen) continue; const d = Math.hypot(l.seat.x - x, l.seat.z - z); if (d < bd) { bd = d; best = l; } }
  return best;
}
