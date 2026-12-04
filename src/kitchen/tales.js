// What the old folk say of each fruit. A tale is told the first time the fruit is in your hands; every tale heard is
// kept in the Orchard Ledger (p.tales, saved with the player). Original text; pure data.
export const FRUIT_TALES = {
  apple: ['The Gatekeeper\'s Apple', 'When the sun first faltered, one orchard-keeper would not leave his trees. He grafted lamp-oil into the bark to warm it. The trees lived. He is still among them, short and bent, and a ripe apple is warm for a moment after you pick it.'],
  pear: ['The Tall Mourner', 'A widow stood at the road so long, watching for a man who walked east, that her feet took hold. The pear grows narrow, as she stood, and hangs its fruit heavy at the bottom, like tears that never fell.'],
  plum: ['Two Brothers', 'They split their father\'s field with a rope and swore never to cross it. The plum seeded itself on the line and forked, one head over each. Neither dared cut it. Their children married under it.'],
  cherries: ['The Paired Dead', 'Cherries come two to a stalk. In the plague year the villages buried their dead in pairs, so that none should go alone. Sow a stone on the grave, they said, and the pairs keep each other.'],
  grapes: ['The Vintner\'s Rope', 'A vine cannot stand alone. The first vintner tied his to the posts of a gallows, there being no other timber, and the wine of that year made the whole valley tell the truth.'],
  blackcurrants: ['Night\'s Rosary', 'A priest who had forgotten the words counted them on a currant string instead. Every bead he ate was a name he could not recall. When the branch was bare he slept for the first time in a year.'],
  gooseberries: ['The Thorn Goose', 'Under the low canes a goose hid her eggs from the long night. The thorns kept the dark things off. The eggs never hatched, but turned green and striped and sour, and still hang where she left them.'],
  nightshade_berries: ['The Beautiful Lady', 'She asked only to be looked at. Those who met her eye saw the dark clearly ever after, and little else. The star beneath each berry is where she keeps what she took.'],
  bramble_berries: ['What the Bramble Holds', 'Brambles grow first on a burned house. They are said to hold the doorway shut so that nothing else moves in, and they pay in berries those who come to remember who lived there.'],
  glow_berries: ['Lamps Below', 'Miners who never came up are said to hang their lamps from the roof for the next shift. Eat one and thank them aloud. It costs nothing, and they hear very little down there.'],
  melon_slice: ['The Rain Hoard', 'In a summer without rain the melon drank what the well could not find, and kept it under a green hide. The first to split one wept, and put the tears back in the ground with the seeds.'],
  pumpkin: ['The Hollow Neighbour', 'Set a face in it and the walking dead take you for already visited. Do not give the face a mouth too wide. Some have answered.'],
  cocoa_beans: ['Bitter Coin', 'The canopy folk paid their ferryman in beans, for gold sank the boat. He still accepts them, and complains that they are bitter, and rows anyway.'],
  strawberry: ['Heart on the Ground', 'It wears its seeds outside, having nothing to hide. Lovers who could not marry planted one at each threshold; the runners crossed the lane at night and met.'],
  raspberry: ['The Bowed Cane', 'The cane bends until its tip touches earth, and roots there, and rises again. Old soldiers carry a leaf. They say it is the only drill worth learning.'],
  bilberry: ['Blue Mouths', 'Children lost in the northern woods were found by their blue mouths. Searchers learned to call the colour hope, and plant it where paths divide.'],
  elderberry: ['Ask the Elder', 'Never cut an elder without asking. Wait for the wind. If the flat white heads nod, take what you need; if they are still, go home, and be glad you asked.'],
  quince: ['The Unsweet Bride', 'Hard and sour on the branch, golden and fragrant only after long fire. The hearth-folk give one to every bride and say nothing, having learned that she will understand by the ninth winter.'],
  fig: ['The Hidden Flower', 'The fig never blooms where it can be seen. Its flowers open inward, in the dark of the fruit, as the Keepers said the Dawn Heart still burns inside the Warden\'s fist.'],
  cinderberry: ['The Last Ember', 'When the Heart was torn away, one splinter fell on a dry thorn and did not go out. Its berries are the colour of that day. They are warm in the hand, and the thorn has never once put out a leaf.'],
};
export const tellOrder = Object.keys(FRUIT_TALES);
export const ledgerPages = heard => { const got = tellOrder.filter(k => heard?.has(k)); return got.length ? got.map(k => `${FRUIT_TALES[k][0]}\n\n${FRUIT_TALES[k][1]}`) : ['Blank pages, ruled for an orchard. Nothing has been told to you yet.']; };
