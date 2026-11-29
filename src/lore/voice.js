// The world's voice in things: one or two worn lines per kind of object, epitaphs, shrine whispers and the
// inscriptions of the relic places (src/structgen/relics.js). Pure data (no DOM). The voice is our own: short,
// concrete, ending on an image, never explaining (README "Lore canon"). Every line reads as if someone in the
// world wrote or said it; none of them is the narrator. Names come from the canon only (Dawn Heart, Kindle,
// Hunger, Hush, Ember, the Round, the Keepers, the Quiet One, the Greying, Orlhame).
import { hash3 } from '../noise.js';

// item lore by name pattern, first match wins; several lines per kind, one is chosen by the item id so a kind
// always says the same thing (a sword is not a different sword each time you hover it)
export const ITEM_LORE = [
  // weapons
  [/^wooden_sword$/, ['A child\'s first oath was cut from this wood.', 'It has never tasted anything but bark.']],
  [/^stone_sword$/, ['Grey and honest. The old wars began with these.', 'Knapped by a hand that could not afford iron.']],
  [/^iron_sword$/, ['Iron forgets nothing it has cut.', 'The Keepers\' guards carried such blades, and laid them down last.']],
  [/^golden_sword$/, ['Soft as a promise. It was never meant for war.', 'Gold holds a wick; this one still listens.']],
  [/^(skycrystal|diamond)_sword$/, ['Clear as the sky was before it reddened.', 'It rings when the Hush is near.']],
  [/_sword$/, ['A blade remembers the last hand that held it.']],
  [/_axe$/, ['For trees first. Then for doors. Then for kings.', 'The woodcutters of the Long Noon never sharpened it twice.']],
  [/^bow$|crossbow/, ['Strung with patience, loosed with regret.', 'The hunters of the fallen kingdoms aimed always at the heart.']],
  [/arrow/, ['It flies the way a wick rises: once.']],
  [/spear|trident/, ['Held at the gate while the bells still rang.']],
  [/mace/, ['Made for the walking dead, who do not feel an edge.']],
  [/shield/, ['Scarred on the face, smooth on the side that was loved.']],
  // armour
  [/_helmet$/, ['It kept one head on its shoulders. Not the last one.', 'The visor is worn where a thumb lifted it to see the sun.']],
  [/_chestplate$/, ['Over the heart, where the wick burns.', 'Dented once, deeply. Its owner did not mend it.']],
  [/_leggings$/, ['They marched to the edge of the Greying and back.']],
  [/_boots$/, ['Soled with the dust of a hundred roads.', 'They walked out of a kingdom that no longer has a name.']],
  [/^chain_/, ['Each ring was closed by hand, in the light of a forge that is cold now.']],
  // tools
  [/_pickaxe$/, ['Dig, and the dead ages answer.', 'The deep remembers every blow.']],
  [/_shovel$/, ['Gravediggers sang to keep the shovel honest.']],
  [/_hoe$/, ['The Kindle grows where a hoe has been.']],
  [/^fishing_rod$/, ['The sea rose over a kingdom. Something down there still bites.']],
  [/^shears$/, ['Clip, and the Round is not broken: the sheep lives.']],
  [/^flint_and_steel$/, ['Every hearth began as this spark. So did every pyre.']],
  [/compass/, ['It points home. Nobody agrees where that is.']],
  [/clock/, ['The hours of the Long Dusk were longer.']],
  // relics, books, remains, things of the old world
  [/^keeper_token$/, ['A Keeper\'s token. The eye on it is scratched out.']],
  [/^lens_shard$/, ['Glass that once bent the Dawn Heart. It is still warm.']],
  [/^faded_letter$/, ['"If the bell stops, do not wait for me."']],
  [/^old_coin$/, ['A crowned head, worn smooth. Whose, no one remembers.', 'Minted in a kingdom that drowned.']],
  [/^tarnished_key$/, ['It opens a door that has already been opened.']],
  [/^ancient_bone_block$|^bone_block$/, ['Too large to have walked. And yet it walked.']],
  [/^bone_pile$/, ['Left where they fell, because no one was left to bury them.']],
  [/skull/, ['It smiles because it no longer has to.']],
  [/^candle/, ['Lit for the dead, so the wick knows the way up.']],
  [/^gravestone$/, ['The names wear away first. Then the stone.']],
  [/^lore_tablet$/, ['Words cut deep, in a hand that knew they would be the last.']],
  [/bell/, ['A bell rang every hour of the Long Noon. Then one by one they stopped.']],
  [/^iron_chain$/, ['What was chained here was never meant to be let go.']],
  [/^soul_/, ['Fire that burns cold, fed on what would not rise.']],
  [/^obsidian$/, ['The Ember\'s tears, cooled.']],
  [/^ashsoil$/, ['Grey earth. Everything that burned is here.']],
  [/^gold_(ingot|block|nugget)$/, ['Gold holds the light; that is why the dead love it.']],
];
const LORE_HASH = 81731;
// one line for a thing by its registry name and id (null: nothing to say)
export function itemLore(name = '', id = 0) {
  for (const [re, lines] of ITEM_LORE) if (re.test(name)) return lines[Math.floor(hash3(id | 0, 3, 7, LORE_HASH) * lines.length)];
  return null;
}

// epitaphs for pilgrim graves, ossuaries and lone graves: who lies here, said by whoever buried them
export const EPITAPHS = [
  'Walked from the sea to here. No further.', 'She carried her lamp to the end of the road.', 'He asked the way to the Dawn. We did not know it.',
  'Here lies one who rang the bell.', 'Name worn away. Kindness remembered.', 'Seven pilgrims. One grave. The road was long.',
  'Do not light a candle; he hated the dark less than the cold.', 'We buried her shoes beside her. She will need them.',
  'Rest. The Round will come for you.', 'Our child, who never saw a sunrise without ash.', 'He kept nothing. Everything he had, he gave.',
  'Left an offering. Take one, if you must.', 'Not dead. Gone ahead.', 'The wick rose. The body stayed to keep the stone company.',
  'Bell-ringer of a town that is not there.', 'She came looking for the Quiet One. She found the quiet.',
];
// whispers at shrines and set pieces: heard, not read (the HUD shows them like the dread whispers)
export const WHISPERS = {
  forgotten_god: ['...we had a name for it once...', '...it does not hear. it never heard...', '...kneel, and it will forget you too...', '...the face was taken so it could not weep...'],
  colossus: ['...he was taller than the bells...', '...the crown would not come off...', '...he looked at the sun until it was gone...'],
  ossuary: ['...count us...', '...keep the candles lit...', '...we are only bones; the rest went up...', '...one more, one more...'],
  belfry: ['...ring for them...', '...the last ringer is still on the rope...', '...the hour that never ended...'],
  spire: ['...it grew in one night...', '...the Hunger built it, not hands...', '...look up. it is looking down...'],
  bones: ['...it fell from the sky...', '...it is still dying...', '...a god is a long time dead...'],
  thorns: ['...the crown chose him...', '...it grows from what is held too long...', '...every thorn a promise kept...'],
  pilgrim: ['...the road goes on...', '...walk lightly; we are under you...', '...bring the light home...'],
};
// worn inscriptions by relic-place kind (structgen/relics.js puts them in plan.story.lines; loreAt shows one)
export const INSCRIPTIONS = {
  fallen_colossus: ['HE WHO HELD THE NOON', 'his crown is his chain', 'we raised him; we could not lower him', 'the king looked up, and the sun went red', 'a kingdom, and the stone that remembers it'],
  god_bones: ['it came down burning', 'the sky had gods once', 'do not take the bones; they are still counting', 'the Round could not lift this one'],
  black_spire: ['it was not built', 'one night, and then it was here', 'the Hunger reaches up as well as down', 'bring nothing here you wish to keep'],
  lone_belfry: ['ring at dusk, for the ones on the road', 'the bell was cast from every ring in the town', 'when it stops, we stop', 'the last hour'],
  candle_ossuary: ['keep them lit', 'here the Keepers laid their dead in rows', 'every skull a wick gone up', 'count, but do not touch'],
  pilgrim_graves: ['the road to the Dawn', 'they walked toward the light and lay down in it', 'leave an offering; take only what you need'],
  hollow_god_shrine: ['THE NAME WAS', 'no face, so it cannot look away', 'we forgot it so it would forget us', 'the eclipse is its eye'],
  thorn_crown: ['the crown grew where the king sat', 'he would not let go; so the thorns held on', 'kneel, and it will be yours'],
};
// the canon the README note sums up (tests read it so the note and the data cannot drift apart)
export const CANON = {
  ages: ['Before Light', 'First Dawn', 'Lamp Age', 'Long Noon', 'Reddening', 'Sundering', 'Taking', 'Greying', 'Long Dusk', 'Rekindling'],
  powers: { good: 'Kindle', evil: 'Hunger', both: 'Twin Binding' },
  souls: 'every living thing carries a wick of the Dawn Heart\'s light; at death it rises (the Round); held back, it sinks as soul silt',
  places: Object.keys(INSCRIPTIONS),
};
export function whisperFor(kind, k = 0) { const w = WHISPERS[kind]; return w ? w[((k % w.length) + w.length) % w.length] : null; }
export function epitaphFor(k = 0) { return EPITAPHS[((k % EPITAPHS.length) + EPITAPHS.length) % EPITAPHS.length]; }
