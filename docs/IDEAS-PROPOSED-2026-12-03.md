# Ten ideas by Sonnet 5.5, proposed 2026-12-03 (the ideas are the AI's, not Leif's); Leif Rydenfalk approved all ("i like all of your ideas ... implement all of htis")

0. (Leif Rydenfalk's idea) Placeable storage piles, like bundles but blocks: woodpiles that hold a lot of wood; the same
   idea for other bulk goods.
1. (Sonnet 5.5) Lived-in traces: paths wear in where villagers walk, woodpiles shrink in winter, untended farms look neglected.
2. (Sonnet 5.5) House parts you can order: a sigil-signed paper gets a builder to add a barn, well or balcony with its path and fence.
3. (Sonnet 5.5) Buildings grow with the family: a child adds a bedroom, more harvest a granary, wealth a tower.
4. (Sonnet 5.5) Rooms power each other: library by the enchanting table, lava channels round a forge; no fixed blueprints.
5. (Sonnet 5.5) Calls from far away: a strong place of power is heard before seen, swelling as you walk toward it.
6. (Sonnet 5.5) Beacons of rumor: your deeds travel along roads; villages that heard of you light a lantern.
7. (Sonnet 5.5) Living bookshelves: each book changes the shelf's glow and whisper; opposing books argue; stolen ones scream.
8. (Sonnet 5.5) Bread with a history: food remembers field, farmer and kitchen; a feast from your own farms gives your army a bonus.
9. (Sonnet 5.5) The descent: a church floor going down thousands of blocks, each layer's light, sound and trade telling the depth.
10. (Sonnet 5.5) Nights that change their mind: rare nights with their own sky, moon and creatures, warned at dusk by birds, dogs, folk.

Rules: ideas to try and balance by feel; core Minecraft stays normal; nothing hurts the player without a warning and a way
out. Check what already exists first (several are partly built).

## State, 2026-12-03 night (node tests and smoke only; none of it seen or played in a browser yet)

- 0 built (src/storepile.js): woodpile, stone stack, coal heap, sack stack, earth heap; recipe 3 sticks + 1 of the good
  (woodpile: most logs; coal heap: coal or charcoal; the others only cobblestone, wheat, dirt). Silk Touch gives the empty pile.
  Use puts the held stack on or takes one off; sneak + use does everything; funnels work; breaking drops everything.
- 1 built (src/villagers/livedin.js; store woodpiles in village yards in new worlds only, siteRules 3).
- 2 built (realm/orders.js 'build', structgen/additions.js): a sealed writ saying "build a barn / well / balcony /
  granary / tower / bedroom", used on a wall or the ground; a willing villager near, wood and stone in a chest by it.
  Refused, sigil kept, when anything of yours is in the way.
- 3 built (src/villagers/grow.js): child -> bedroom, food -> granary, wealth -> tower.
- 4 built on the existing src/works surroundings model (8f1efd6).
- 5 built (182df06) on src/audio/callers.js and far.js.
- 6 built (src/villagers/rumor.js).
- 7 built (src/systems/livingshelves.js).
- 8 built (src/systems/homebread.js): crops you sowed come up Home-grown with the field's name; food crafted from them
  keeps field and kitchen; use it on one of your sworn (sneak: feast all within 10) for a day of +20% hits and nerve.
- 9 built (3df33c9, src/deep/depth.js; new worlds only, siteRules 4).
- 10 built (src/systems/rarenights.js): red, green and silver nights, each with its creature (src/mobs/nightfolk.js:
  redmaw, mourner, moonstag).
- Also: the Corpse Candle (src/mobs/candle.js): on some quiet nights a pale flame waits, leads you along a safe way
  and leaves a gift where it stops.
- Also: the Long Walk (src/mobs/procession.js), harmless shades crossing the land on some quiet nights.
