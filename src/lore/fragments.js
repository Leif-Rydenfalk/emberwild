// Emberwild lore: the few words that remain. Short inscriptions (most well under 80 characters), grouped
// by place, era, people and topic, plus secret chains that point toward hidden things, and phonetic name
// generators for every culture. Pure data and small deterministic helpers: no DOM, no game imports.
// Voice: worn, half-erased, never explaining. '░' marks stone that has flaked away.

// ---------- tiny deterministic helpers ----------
export function mulberry(a) {
  a = a >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// accept an rng function, a number seed or a string seed
export function rngOf(r) {
  if (typeof r === 'function') return r;
  if (typeof r === 'string') { let h = 2166136261; for (let i = 0; i < r.length; i++) h = Math.imul(h ^ r.charCodeAt(i), 16777619); return mulberry(h); }
  return mulberry((r | 0) ^ 0x9E3779B9);
}
export const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
const lines = s => s.split('\n').map(x => x.trim()).filter(Boolean);

// wear a line away: each letter has chance p of being lost to '░' (spaces and marks survive)
export function wear(text, r, p = 0.15) {
  r = rngOf(r); let out = '';
  for (const ch of text) out += /[a-zA-Z]/.test(ch) && r() < p ? '░' : ch;
  return out.replace(/░{4,}/g, '░░░');
}

// ---------- the marks (older than words; see magic.js MARKS for meanings) ----------
export const MARKS = lines(`
  · | ·
  | | | |
  ◦ ◦ ·
  — · —
  ☼ · ·
  · ☼
  ◦ | ◦ |
  ‖ · ‖
  ☼ ◦ ☼
  ◦ ◦ ◦
  · · · · · · · · ·
  ☼ — ‖
  ‖ ◦ ‖
  — — ☼
  ◦ ☼ ◦
  | · | · |
  ·  ·  ◦
  ☼ ‖ ·
`);

// ---------- by place (structure kind) ----------
export const BY_PLACE = {
  village: lines(`
    ring at dusk.
    Ivo. Maren. the small one.
    for Aud, who walked east
    keep the lamps lit
    do not go below the stones
    the ninth winter
    ░░ did not come back from the high road
    traded the last lens for grain
    it was brighter, she said
    one more for the bell
    the well is sweet again. do not tell the reeve
    grey ring on the miller's door. we did not go in
    seven left. then five.
    the bell cracked in the cold. ring it anyway
    we burned the barley. it was grey at the root
    the children sing the counting song. let them
    Hedda kept the fire. now I keep it
    no strangers after the lamp is lit
    if the bell stops, go to the hill
    she sleeps under the apple. leave it standing
    the wayfarer did not come this spring
    the rye came up green. green!
    we are still here
  `),
  lone_house: lines(`
    gone to my sister's at ░░░
    the door sticks. lift it
    I nailed it shut from outside. forgive me
    three on the beam. one for each winter
    wood for the winter. the winter for wood
    do not eat the grey bread
    he went for water and the water kept him
    the dog knew first
    if you find this, the key is under the sill
    one bowl. one cup. one bed. enough
    the trees stopped whispering in autumn
    I heard the bell from here, once
  `),
  manor: lines(`
    the house remembers its guests
    dine at the ninth bell. do not be late
    the lord is not to be woken
    His Grace has taken the east wing for the rite
    the portraits face the wall now
    ░░ servants left in the night. I stayed
    the cellar is not a cellar
    count the doors. there is one more
    the hexwright pays in lumen. take it
    no lamps in the long gallery
    my lady laughs in the empty rooms
    the ironhorns are not to be fed by hand
  `),
  castle: lines(`
    the gate held nine days
    hold, said the thane. we held
    no quarter to the grey
    the bell-throne is empty. ring for it anyway
    to the last wall
    the banners were blue once
    they came up the well
    oil on the stair. then fire
    the siege lines are still out there. nobody in them
    pay the archers in bread. there is no coin
    seven towers. six. five.
    the keep is ours. only the keep
    we are the last lit wall. let them see us
  `),
  mine: lines(`
    shift 9. the seam ran deeper
    do not wake the silk
    the canary sings. keep digging
    rope to the ninth landing. no further
    the stone hums here
    blue in the wall. leave it for the Keepers
    Tam went down alone
    the props are rotten. so is the foreman
    we struck something that was not stone
    cart 4 stuck. walked out
    the deep pays, the deep takes
    lamp oil for two days. so, two days
  `),
  dungeon: lines(`
    · · ·
    it is still in there
    do not feed the cage
    caught at dusk. bound at dawn
    the ward is breaking
    the keepers kept this. why
    count them as they come
    ░░░ ░░░ ░░░
    let it out, it said. let it out
    I am the third warden. there was no fourth
  `),
  ruin_hall: lines(`
    …tended…
    KEEP░░S OF L░░EN
    by the ninth lamp
    not ours to ░░░
    it was given. it was
    we opened
    the quiet one wore the sigil
    ░░░ the heart ░░░
    the lenses drank and drank
    hall of the morning choir
    sit, and the light will find you
    the ninth lamp is out
    who spoke against the drawing? name them
    he said it was tired. it was only light, we said
  `),
  tower: lines(`
    from here you could see it rise
    measure the dawn. write it down
    shorter. again shorter
    the lens points east. it was moved
    I will not light it. let them take me
    ninety-nine stairs. I counted
    the heart was low today, low and red
    I have seen the hollow walk the sky
    keep the glass clean
  `),
  vault: lines(`
    SEALED
    not before dawn
    what we kept here, we
    who holds the key
    ░░░ ░░░ ░░░
    the wind is bound here. speak softly to it
    for after
    the light we did not spend
    by order of the ninth lamp
    open only when the bell rings in the sky
    three keys. two lost. one is enough
  `),
  sanctum: lines(`
    the door that waits
    twelve eyes, and it opens
    we sealed it from this side
    the eyes look outward
    the last council sat here
    he will feel you coming
    we built the door. we did not build the road
    a door is a promise
    here we chose
  `),
  deep_city: lines(`
    quiet.
    hush
    …they listened…
    it hears
    one word and it came
    we gave up our tongues to keep our lives
    the song is under the song
    the first light sings below us. we only wanted to hear it
    walk soft
    shhh
    they put out the lamps. the dark was safer
    the king listens still
  `),
  shipwreck: lines(`
    bound for ░░ with lamps
    the light went down with her
    the sea rose. we did not
    three days without the sun. the compass spins
    cargo: lenses, nine crates. do not drop
    she is called the ░░ and she is
    the reef was not on the chart
    the captain prayed to the tide court
    fresh water gone. salt in everything
    land. no. grey. not land
  `),
  citadel: lines(`
    the tide keeps it
    three elders, three tides
    the drowned lamp burns still
    the sea is a mirror. the mirror keeps the light
    our court is under the water now. it was always going to be
    pay the tide. then pass
    the elders do not sleep
    the weight is ours to bear
  `),
  raider_camp: lines(`
    take the lamps. leave the rest
    no bells
    the hollow took the sun. we take what is left
    three bells stolen. ring none
    the captain wants the hamlet by the ford
    the horn goes first
    the hexwright eats alone
    we were soldiers. once. ask no one for whom
    a lamp for every head
    burn the fields. they burn anyway
  `),
  hermit_hut: lines(`
    the frogs know
    ask the water
    wart for waking. bone for mending. cap for souring
    I left the village before the grey. so I lived
    the crone came by. we did not speak
    mushrooms do not need the sun. learn from them
    boil it twice
    do not drink the green one
    I talk to the reeds. they talk back, a little
  `),
  snow_dome: lines(`
    under the floor
    the cold keeps things
    the grey does not like the cold. remember that
    we came north to outlive it
    ice for the dead. they keep
    one more winter. one more
    light the stove. do not sleep yet
    the stars are sharper here
  `),
  tomb: lines(`
    step lightly
    here sleeps the sun-kept king
    he wanted the light buried with him. they gave it
    the floor remembers feet
    turn back. turn back
    gold for the boat to the dawn
    eat nothing you find here
    the queen did not want this
    the dune remembers
  `),
  jungle_shrine: lines(`
    three, then the fourth
    the roots remember
    grown over. let it.
    the green choir sang the heart into the leaves
    pull the vine that does not grow
    left, left, the stone with the eye
    we fed it rain
    the arrows are old. they still fly
  `),
  trail_ruin: lines(`
    ☼ ◦ ☼
    the road went on
    painted for the harvest
    a cup for the traveller
    here the carts stopped
    a sherd with a sun on it
    north road. south road. no road
    the potter's mark: an eye
    we buried the good bowls. we meant to come back
  `),
  ruined_gate: lines(`
    it burned through
    the ember came up the other way
    do not light it again
    nine went through. none came back
    we framed it for leaving
    the stone is still warm
    from below, the singing
  `),
  watchtower: lines(`
    no fires east tonight
    the last signal was not answered
    watch the gate
    the hill fire is lit. so they live
    two fires: raiders. three: the grey
    I can see the smoke from ░░░
    the relief did not come
    I count fires every night. fewer
  `),
  waystone: lines(`
    you are not the first
    follow the old road
    here we parted
    rest. then on
    the road remembers the Keepers
    water to the west
    a day to the bell
    those who walk, walk on
  `),
  desert_ruin: lines(`
    the sun was kept here
    water for the lamps
    ░░ ░░ ░░
    south, then down
    the mirror faced the heart
    sand in the lens. sand in everything
    the sun-kept do not die. they wait
  `),
  jungle_ruin: lines(`
    grown over. let it.
    the roots remember
    we left before ░░
    the leaves drank the light
    the green does not wither here. why
  `),
  sunken: lines(`
    the water rose. we
    below the tide line
    ░░ ░░░ ░
    the sea came up the street
    the bell is under the water. it still rings
    the night of the taking, the tide did not go out
  `),
  ember_fortress: lines(`
    they fell burning
    the bridge was for leaving
    ash. ash. ash.
    count the cores
    the host came down singing
    we came for the embers. the embers came for us
    hold the bridge
    the gate behind us is the only way
    nine hundred went down
    the silt is warm. do not lie down
  `),
  bastion: lines(`
    the gold stayed. we did not
    gold remembers the colour of the heart
    the thanes would not share
    pay the haggler. never pay the boar
    the treasure was the light, not the gold
    sealed by the cinder thanes
    the bridge fell with the brothers on it
  `),
  void_city: lines(`
    hollow
    it came home here
    the light was carried this way
    quiet. quiet.
    we followed him into the pale
    he only meant to keep it
    here nothing draws, and nothing dims
    our wicks for his
    the shells were our sentinels
  `),
  floating_ship: lines(`
    it sailed off the edge
    the wings were for the last of us
    no shore. no shore
    we followed the light up
    she drifts. we let her
    the void is not empty. it is waiting
  `),
  sky_island_ruins: lines(`
    nearer
    we climbed to keep it company
    the wind took the bridge
    from here it was warm even at night
    the island moved. we stayed
    the aerie does not come down
    we watched it carried away and could do nothing
    the meadow grows because it remembers
    feathers on the altar. one for each of us
  `),
  wild: lines(`
    ◦
    someone was here
    ░░░ was here
    the grey went this way
    rest
    turn back
    the old road
  `),
};

// ---------- by era (see world.js ERAS) ----------
export const BY_ERA = {
  unlit: lines(`
    before, there was the hush above and the ember below
    and nothing between
    the oldest stone does not remember light
    under everything, the bones of the first ones
  `),
  first_dawn: lines(`
    it fell as rain, the first light
    where it struck the stone, the stone kept it
    the crystal grows where the dawn fell
    first warmth. first green. first eyes
    the heart woke and the world turned to see it
  `),
  lamp: lines(`
    we gathered to tend it
    a lamp for every hearth
    the first Keepers wrote in light
    the wick rises and is rekindled
    nine lamps, nine orders, one heart
    we bound the stars into the blue stone
    the roads were laid in the Lamp Age
  `),
  high_lumen: lines(`
    there was no night that year
    the lenses were cut in the sky towers
    all the kingdoms shone
    the dune kings bought light by the cup
    the tide court kept its mirror
    we did not count what we took
    the aerie rose on the isles
  `),
  dimming: lines(`
    it is redder each spring
    shorter. again shorter
    the quiet one spoke against the drawing
    the deep choir went below
    the bells were cast in the dimming
    they say it is tired. it is only light
  `),
  sundering: lines(`
    the lens war
    keeper against keeper
    the bell-thrones marched for the lamp
    they fought for the last of the light
    the gate held nine days
    we burned the eclipse towers
    no one asked the hearthfolk which side
    the levies were never paid
    and then the sky went quiet
  `),
  greying: lines(`
    grey at the root
    the dead do not rise. they sink
    the silt drinks the living
    burn them, so they can go up
    the grey ring on the door
    the fields died standing
    the well is grey. dig another
    seven left. then five
    the bells keep it off. ring
    the host went down to bring back a sun
  `),
  long_dusk: lines(`
    the keepers are gone
    ring at dusk
    the thanes hold what they can
    the reavers come at harvest
    the roads are for the brave and the lost
    the wayfarer is the only news
  `),
  kindling: lines(`
    kindler
    you are not the first
    go further than we could
    the world is yours to rekindle
  `),
};

// ---------- by people (see world.js PEOPLES) ----------
export const BY_PEOPLE = {
  keeper: lines(`
    tend it
    by the ninth lamp
    in light we keep
    wick to wick, the light goes round
    for the heart, for the hearth
    the lamp asks nothing
    what is lit is not lost
    the glass between us and the dark
  `),
  hearth: lines(`
    ring at dusk
    one more for the bell
    bread, fire, door, bell
    keep the hearth and the hearth keeps you
    the bell remembers our names
    plant in grey, reap in grey
  `),
  reaver: lines(`
    no bells
    lamps or blood
    we owe nothing to the light
    the dark pays better
    a horn for the captain
    ash on the brow, steel in the hand
  `),
  tide: lines(`
    the tide gives, the tide keeps
    the mirror holds the light
    pay the water
    three tides, three elders
    what the sea takes it remembers
  `),
  hush: lines(`
    shh
    soft
    …
    listen
    do not answer it
    hand to lip, hand to heart
  `),
  dune: lines(`
    the sun is kept, the sun is kept
    water for the lamps, gold for the dead
    the dune remembers
    the king waits for the dawn boat
  `),
  root: lines(`
    the roots remember
    rain, root, leaf, light
    the green choir sings slow
    a vine for every year
  `),
  aerie: lines(`
    nearer
    feather and wind
    we do not come down
    the sky is a road
  `),
  mire: lines(`
    ask the water
    the frogs know
    a cap for sour, a bone for whole
    old mother sees
  `),
  cinder: lines(`
    gold is warm
    the thanes keep their hoard
    ember to ember
    trade, then run
  `),
  pale: lines(`
    hollow
    quiet
    our wicks for his
    nothing draws here
  `),
};

// ---------- by topic ----------
export const BY_TOPIC = {
  heart: lines(`
    ░░░ the heart ░░░
    the heart was low today
    it does not need the sky. the sky needs it
    hold it, and the sky will remember
    the dawn heart is not dead. it is kept
    the heart was given. it was not ours
    it beat once, they say, the night it was taken
  `),
  soul: lines(`
    the wick rises
    where do they go now
    the silt is full of names
    she is in the silt. I hear her
    skull to silt, silt to skull
    a soul is a small light. so is a candle
    burn me, so I go up
  `),
  void: lines(`
    the silence between stars
    the void is not empty
    it looks back
    pale and patient
    the eye sees far. the far sees the eye
  `),
  ember: lines(`
    the embers fell through the floor of the world
    hot and hungry
    the cores remember the sky
    four cores to see the void
    where water met fire, the black glass
  `),
  war: lines(`
    keeper against keeper
    the bell-thrones marched
    the siege lines are still out there
    hold
    we won. then the grey came
    nobody won
  `),
  plague: lines(`
    grey at the root
    the grey ring on the door
    do not eat the grey bread
    the cough comes first, then the quiet
    burn the bedding. burn the bed
    the pit is full. dig another
    the dead walked up out of the bog
    it took the old first. then everyone
    the bells. only the bells
  `),
  bell: lines(`
    ring at dusk
    the bell keeps the grey off
    when the bell stops, run
    one more for the bell
    a bell is a small voice of the heart
    the bellward guards the bell
  `),
  road: lines(`
    follow the old road
    the road remembers
    here we parted
    a day to the bell
    the keepers walked this way
  `),
  love: lines(`
    for Aud, who walked east
    I waited
    tell her I kept the lamp
    she sleeps under the apple
    I will come back for you
  `),
  warning: lines(`
    do not go below the stones
    turn back
    do not wake the silk
    do not answer it
    step lightly
    not before dawn
    do not light it again
  `),
};

// ---------- secrets: chains of fragments that lead somewhere (directions, riddles) ----------
// Each step is found at a place of `kind`; together they tell where or how. `answer` is never shown.
export const SECRETS = {
  nine_lamps: { name: 'The Nine Lamps', leads: 'sanctum', answer: 'the sanctum door opens with twelve void eyes; the ninth lamp is its key-stone',
    steps: [
      { kind: 'ruin_hall', text: 'the first lamp is the sun. it is out' },
      { kind: 'tower', text: 'the second lamp is the lens. it is broken' },
      { kind: 'waystone', text: 'the third lamp walks the road' },
      { kind: 'village', text: 'the fourth lamp is the hearth. keep it' },
      { kind: 'vault', text: 'the fifth lamp is sealed with the light we kept' },
      { kind: 'desert_ruin', text: 'the sixth lamp is under the sand' },
      { kind: 'sunken', text: 'the seventh lamp is under the sea' },
      { kind: 'deep_city', text: 'the eighth lamp is under the silence' },
      { kind: 'sanctum', text: 'the ninth lamp is you. go down' },
    ] },
  quiet_one: { name: 'The Quiet One', leads: 'void_city', answer: 'the Hollow Warden was a Keeper who carried the Heart away to stop the drawing',
    steps: [
      { kind: 'ruin_hall', text: 'the quiet one wore the sigil' },
      { kind: 'tower', text: 'he said it was tired' },
      { kind: 'sanctum', text: 'he spoke against the drawing. we did not listen' },
      { kind: 'void_city', text: 'he only meant to keep it' },
      { kind: 'void_city', text: 'nothing draws here, and nothing dims' },
      { kind: 'floating_ship', text: 'we followed him because he was right' },
    ] },
  kindling_three: { name: 'The Kindling Three', leads: 'ember_fortress', answer: 'the Ashen Triad are Ithrel, Caewen and Orsa, who bound their souls in silt to burn a new sun',
    steps: [
      { kind: 'ember_fortress', text: 'Ithrel. Caewen. Orsa. three lamps went down' },
      { kind: 'bastion', text: 'they asked the thanes for skulls. the thanes said no' },
      { kind: 'ember_fortress', text: 'skull to silt, silt to skull, three on the bar' },
      { kind: 'ruined_gate', text: 'they meant to come up with a sun' },
      { kind: 'hermit_hut', text: 'the three still burn. they do not know they failed' },
      { kind: 'tower', text: 'their star is clean. set it in glass and it shines' },
    ] },
  last_bell: { name: 'The Last Bell', leads: 'castle', answer: 'one or two castles are still manned; follow the bell-tone',
    steps: [
      { kind: 'village', text: 'if the bell stops, go to the hill' },
      { kind: 'watchtower', text: 'the hill fire is lit. so they live' },
      { kind: 'lone_house', text: 'I heard the bell from here, once' },
      { kind: 'trail_ruin', text: 'the bell road goes toward the cold' },
      { kind: 'castle', text: 'we are the last lit wall. let them see us' },
    ] },
  deep_song: { name: 'The Song Under the Song', leads: 'deep_city', answer: 'the deep city lies below the sixteenth stratum, where the crystal sings; walk soft',
    steps: [
      { kind: 'mine', text: 'the stone hums here' },
      { kind: 'mine', text: 'we struck something that was not stone' },
      { kind: 'dungeon', text: 'below the cages, the singing' },
      { kind: 'deep_city', text: 'the first light sings below us' },
      { kind: 'deep_city', text: 'one word and it came' },
    ] },
  drowned_lamp: { name: 'The Drowned Lamp', leads: 'citadel', answer: 'the tide court keeps a reflection of the heart under the deep sea; three elders hold it',
    steps: [
      { kind: 'shipwreck', text: 'cargo: lenses, nine crates. for the tide court' },
      { kind: 'sunken', text: 'the bell is under the water. it still rings' },
      { kind: 'citadel', text: 'the sea is a mirror. the mirror keeps the light' },
      { kind: 'citadel', text: 'three elders, three tides' },
    ] },
  riddles: { name: 'Riddles', leads: 'vault', answer: 'a lens; a bell; a wick; a door; the dark; a road; silt; a key',
    steps: [
      { kind: 'vault', text: 'I hold no fire and yet I keep the light' },
      { kind: 'village', text: 'I have a tongue and only speak when struck' },
      { kind: 'ruin_hall', text: 'I am in you. when you die I rise. now I sink' },
      { kind: 'sanctum', text: 'I am a promise made of stone' },
      { kind: 'deep_city', text: 'I am safer than the lamp' },
      { kind: 'waystone', text: 'I go on when you stop' },
      { kind: 'ember_fortress', text: 'I am full of names and warm to sleep on' },
      { kind: 'manor', text: 'I open one door and lock a hundred' },
    ] },
  directions: { name: 'Directions', leads: 'any', answer: 'fill {dir} with the real bearing to the nearest sanctum or vault',
    steps: [
      { kind: 'ruin_hall', text: 'below, {dir}' },
      { kind: 'waystone', text: 'three days {dir}' },
      { kind: 'trail_ruin', text: 'the lamps went {dir}' },
      { kind: 'tower', text: 'the lens points {dir}' },
      { kind: 'mine', text: 'the seam runs {dir}, then down' },
      { kind: 'tomb', text: 'the king faces {dir}' },
    ] },
};
export const DIRS = ['toward sunrise', 'toward the warm wind', 'toward sunset', 'toward the cold'];

// ---------- names: phonetic generators per culture ----------
// parts: a (onsets), b (middles, may be ''), c (endings); pattern letters pick from each.
export const CULTURES = {
  keeper: { a: ['Ael', 'Ser', 'Ith', 'Or', 'Lum', 'Cae', 'Ver', 'Thal', 'Is', 'Mir', 'El', 'Os', 'Ys', 'Al', 'Cal', 'Ev', 'Iss'],
    b: ['', '', 'a', 'e', 'i', 'o', 'ae', 'en', 'ar', 'il'], c: ['wen', 'ric', 'ane', 'iel', 'oth', 'is', 'en', 'ard', 'el', 'ith', 'ora', 'as', 'yn', 'aine', 'or'],
    pat: ['ac', 'abc', 'ac', 'abc'],
    titles: ['Lampwright', 'Lens-warden', 'Wick-reader', 'Keeper of the Ninth Lamp', 'High Lampwright', 'Glass-cutter', 'Waywarden', 'Keeper of the Shuttered Hour', 'Choir-keeper', 'Star-binder', 'Warden of the Wick'],
    pa: ['Lum', 'Aur', 'Sel', 'Ith', 'Cael', 'Ver', 'Oss', 'Thal', 'Brigh', 'Lan'], pb: ['ary', 'holm', 'mere', 'ion', 'wold', 'aster', 'enne', 'ath', 'iel', 'ford'] },
  hearth: { a: ['Iv', 'Mar', 'Au', 'Bry', 'Tor', 'Hal', 'Ed', 'Ros', 'Wil', 'Gun', 'Sig', 'Al', 'Bern', 'Ott', 'Ten', 'Hild', 'Ead', 'Wyn', 'Fen', 'Hed', 'Od', 'Ar', 'Col', 'Ger'],
    b: ['', '', '', 'e', 'a', 'i', 'el', 'in'], c: ['o', 'en', 'd', 'a', 'wyn', 'ric', 'ard', 'ja', 'mund', 'ny', 'in', 'da', 'win', 'gar', 'is', 'ey', 'bert', 'old', 'e'],
    pat: ['ac', 'ac', 'abc', 'ac'],
    titles: ['the reeve', 'the miller', 'bell-ringer', 'the smith', 'the elder', 'thane', 'goodwife', 'the shepherd', 'hedge-priest', 'bell-thane', 'the cooper', 'lamp-boy', 'grave-digger'],
    pa: ['Ash', 'Elm', 'Barrow', 'Thorn', 'Mill', 'Hay', 'Wend', 'Brack', 'Oak', 'Rye', 'Cold', 'Fern', 'Har', 'Lark', 'Stan', 'Wych', 'Grey', 'Kettle', 'Ember', 'Bell'],
    pb: ['stead', 'by', 'holm', 'ford', 'wick', 'ley', 'mere', 'fold', 'ham', 'thorpe', 'well', 'hollow', 'cot', 'ridge', 'den', 'hythe'] },
  reaver: { a: ['Krag', 'Vor', 'Ruk', 'Grend', 'Skar', 'Thrak', 'Hask', 'Brog', 'Dru', 'Gath', 'Mord', 'Sk', 'Ulf', 'Harr', 'Vek', 'Grim', 'Ros'],
    b: ['', '', 'a', 'u', 'o'], c: ['ek', 'ul', 'ag', 'ra', 'ost', 'im', 'ga', 'ash', 'orn', 'ik', 'ard', 'u', 'ot'],
    pat: ['ac', 'ac', 'abc', 'a'],
    titles: ['the Lampless', 'Cinder-tooth', 'Bell-breaker', 'the Unbelled', 'Horn-captain', 'Ashbrow', 'the Grey-handed', 'Lamp-taker', 'Oathless', 'the Paid', 'Ironhorn-rider'],
    pa: ['Black', 'Ash', 'Grim', 'Skull', 'Red', 'Crow', 'Gall', 'Rot'], pb: ['fen', 'scar', 'gate', 'hold', 'mire', 'pit', 'fang', 'camp'] },
  tide: { a: ['Ma', 'Ne', 'Se', 'Lo', 'Ul', 'Or', 'Thes', 'Cor', 'Mae', 'Na', 'Py', 'Sa', 'Va', 'Ili'],
    b: ['', 'r', 'l', 'ri', 'ne', 'la', 'ou'], c: ['ri', 'wen', 'ul', 'eth', 'ora', 'ais', 'ith', 'ae', 'une', 'is', 'mar', 'ion', 'el'],
    pat: ['ac', 'abc', 'abc'],
    titles: ['Elder of the First Tide', 'Elder of the Turning Tide', 'Elder of the Last Tide', 'mirror-keeper', 'pilot', 'tide-singer', 'salt-priest', 'harbourwarden', 'captain'],
    pa: ['Mer', 'Sal', 'Thal', 'Cor', 'Ner', 'Pel', 'Ula', 'Mae'], pb: ['ossa', 'ith', 'ane', 'rin', 'uth', 'is', 'ae', 'ond'] },
  hush: { a: ['Ss', 'Ash', 'Shu', 'Hes', 'Sil', 'Wis', 'Ves', 'Thu', 'Hush', 'Sha', 'Sel', 'Ush', 'Is', 'Fe'],
    b: ['', 'a', 'e', 'u', 'i'], c: ['ah', 'ess', 'im', 'u', 'eh', 'ael', 'ith', 'es', 'al', 'un', 'ha', 'is'],
    pat: ['ac', 'abc', 'ac'],
    titles: ['the Listener', 'choir-master', 'the tongueless', 'deep-singer', 'stone-ear', 'keeper of the hush', 'the soft-shod', 'echo-catcher'],
    pa: ['Shae', 'Ves', 'Sil', 'Hus', 'Ash', 'Sur'], pb: ['ul', 'enar', 'ith', 'uum', 'esh', 'al'] },
  dune: { a: ['Ak', 'Ha', 'Ses', 'Ush', 'Tam', 'Neb', 'Ket', 'Zar', 'Ib', 'Sha', 'Mer', 'Ath', 'Ka', 'Esh', 'Ur', 'Dar'],
    b: ['', 'a', 'e', 'u', 'ar', 'en'], c: ['ar', 'et', 'hun', 'esh', 'ut', 'ira', 'ahn', 'ek', 'ati', 'is', 'ad', 'umet'],
    pat: ['ac', 'abc', 'abc'],
    titles: ['the Sun-Kept', 'king of the dawn boat', 'mirror-priest', 'water-warden', 'queen of the long noon', 'embalmer', 'lamp-bearer', 'tomb-wright'],
    pa: ['Ak', 'Shar', 'Tam', 'Zer', 'Esh', 'Ha', 'Ib', 'Neb'], pb: ['ahd', 'ut', 'esh', 'arra', 'iyun', 'et', 'ash', 'anu'] },
  root: { a: ['Yal', 'Oma', 'Tuk', 'Wil', 'Nai', 'Eko', 'Lur', 'Ama', 'Yu', 'Ka', 'Tem', 'Ol', 'Mau', 'Iri'],
    b: ['', 'a', 'o', 'u', 'la', 'na'], c: ['ti', 'ka', 'lo', 'wa', 'ni', 'ru', 'ya', 'mo', 'e', 'uk', 'li'],
    pat: ['ac', 'abc', 'abc'],
    titles: ['singer of the green choir', 'rain-caller', 'root-mother', 'vine-keeper', 'the old leaf', 'shrine-wright'],
    pa: ['Yal', 'Oko', 'Tem', 'Wa', 'Lur', 'Na'], pb: ['tiku', 'mara', 'lo', 'anu', 'iwa', 'ka'] },
  aerie: { a: ['Ae', 'Ly', 'Syl', 'Iri', 'Fae', 'Cel', 'Wy', 'Ny', 'Eol', 'Ari', 'Zeph', 'Il', 'Phe'],
    b: ['', 'a', 'e', 'i', 'ou'], c: ['ra', 'ne', 'ith', 'ael', 'ys', 'wyn', 'ia', 'or', 'eth', 'is', 'an'],
    pat: ['ac', 'abc', 'ac'],
    titles: ['hermit of the high isle', 'wind-reader', 'feather-keeper', 'the one who stayed', 'sky-pilot', 'bridge-warden'],
    pa: ['Ae', 'Syl', 'Cel', 'Wy', 'Iri', 'Hei'], pb: ['ry', 'ane', 'stra', 'mont', 'is', 'reach'] },
  mire: { a: ['Gru', 'Mab', 'Nell', 'Ol', 'Bet', 'Gam', 'Tib', 'Mog', 'Wen', 'Hag', 'Mol', 'Pell', 'Ag'],
    b: ['', '', 'a', 'i', 'er'], c: ['ble', 'wick', 'sy', 'ey', 'kin', 'tha', 'gy', 'ret', 'na', 'by', 'wort'],
    pat: ['ac', 'abc', 'ac'],
    titles: ['Old Mother', 'Granny', 'the bog-wife', 'reed-witch', 'the crone', 'frog-speaker', 'Mother of Caps'],
    pa: ['Bog', 'Reed', 'Frog', 'Sedge', 'Moss', 'Peat', 'Black'], pb: ['wallow', 'end', 'mere', 'hole', 'carr', 'water', 'stool'] },
  cinder: { a: ['Ash', 'Kor', 'Vul', 'Brann', 'Char', 'Mor', 'Sco', 'Emb', 'Kiln', 'Gor', 'Sul', 'Ruh'],
    b: ['', 'a', 'o', 'u', 'ra'], c: ['goth', 'ax', 'urn', 'ek', 'orr', 'ag', 'ith', 'um', 'esk', 'ald'],
    pat: ['ac', 'abc', 'ac'],
    titles: ['cinder thane', 'gold-warden', 'haggler-chief', 'ember-lord', 'keeper of the hoard', 'the burnt one', 'bridge-captain of the Host'],
    pa: ['Cinder', 'Ash', 'Slag', 'Gold', 'Brand', 'Kiln', 'Soot'], pb: ['hold', 'deep', 'mouth', 'reach', 'span', 'cairn'] },
  pale: { a: ['Ve', 'Ny', 'Os', 'Iu', 'Ae', 'Qu', 'Sei', 'Ul', 'Eo', 'Hy'],
    b: ['', '', 'l', 'n', 'r'], c: ['th', 'on', 'iu', 'ae', 'l', 'is', 'en', 'ul', 'a'],
    pat: ['ac', 'abc', 'ac'],
    titles: ['of the shuttered hour', 'the hollowed', 'shell-warden', 'the one who followed', 'eclipse-sworn', 'the quiet'],
    pa: ['Pale', 'Hol', 'Still', 'Vey', 'Wan'], pb: ['spire', 'reach', 'isle', 'hall', 'drift'] },
};
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
function joinParts(x, y) {
  // smooth doubled vowels / consonant clusters a little
  if (!x || !y) return x + y;
  const a = x[x.length - 1], b = y[0];
  if (a === b) return x + y.slice(1);
  return x + y;
}
export function nameOf(culture, r) {
  const C = CULTURES[culture] || CULTURES.hearth; r = rngOf(r);
  const p = pick(r, C.pat); let s = '';
  for (const ch of p) s = joinParts(s, pick(r, C[ch]).toLowerCase());
  return cap(s);
}
export function placeOf(culture, r) {
  const C = CULTURES[culture] || CULTURES.hearth; r = rngOf(r);
  return cap(joinParts(pick(r, C.pa).toLowerCase(), pick(r, C.pb)));
}
export function titleOf(culture, r) { const C = CULTURES[culture] || CULTURES.hearth; return pick(rngOf(r), C.titles); }
export function fullNameOf(culture, r) {
  r = rngOf(r); const n = nameOf(culture, r), t = titleOf(culture, r);
  return t.startsWith('the ') || t.startsWith('of ') ? n + ' ' + t : n + ', ' + t;
}

// ---------- helpers ----------
// all fragments for a kind: place pool + people/topic pools it borrows from (see stories.js KINDS)
export function allFragments() {
  const out = [];
  for (const g of [BY_PLACE, BY_ERA, BY_PEOPLE, BY_TOPIC]) for (const k in g) out.push(...g[k]);
  for (const k in SECRETS) for (const s of SECRETS[k].steps) out.push(s.text);
  return out.concat(MARKS);
}
export function fragmentCount() { return allFragments().length; }
// a deterministic short inscription for a place kind, worn by `wearP`
export function fragmentFor(kind, r, opt = {}) {
  r = rngOf(r);
  const pool = BY_PLACE[kind] || BY_PLACE.wild;
  if (r() < (opt.marks ?? 0.2)) return pick(r, MARKS);
  const extra = [];
  if (opt.people && BY_PEOPLE[opt.people]) extra.push(...BY_PEOPLE[opt.people]);
  if (opt.era && BY_ERA[opt.era]) extra.push(...BY_ERA[opt.era]);
  if (opt.topic && BY_TOPIC[opt.topic]) extra.push(...BY_TOPIC[opt.topic]);
  const src = extra.length && r() < 0.35 ? extra : pool;
  const t = pick(r, src);
  return opt.wear ? wear(t, r, opt.wear) : t;
}
// a secret step found at this kind (or null): rare, deterministic
export function secretFor(kind, r, chance = 0.12) {
  r = rngOf(r);
  if (r() >= chance) return null;
  const opts = [];
  for (const id in SECRETS) SECRETS[id].steps.forEach((s, i) => { if (s.kind === kind) opts.push({ id, step: i, text: s.text }); });
  return opts.length ? pick(r, opts) : null;
}
