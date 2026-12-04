# Kitchen and orchard: gap list and what was built (2026-12-03)

Leif: "all of them should hae their own plants and bushes and story around them. all of the different fruits and berries
should ahve their own plants. add every featur and food from farmers delight mod all of the placable foods and beutiful
edible looking graphics and even more". All art, text and distinctive names here are our own. The feature list comes from
memory of how that style of cooking mod plays, not from its files.

"Before" is the state found; "Now" is after this round. Wild patches stand only in worlds made with site rule 6 or later
(src/siterules.js). Older worlds get every plant from farmers' trades.

## Fruit and berries

| Fruit | Before: own look / planted from / wild / story | Now |
|---|---|---|
| Grapes | trellis vine / cutting / yes / none | tale added |
| Apple | tree leaves only / nothing / wild trees / none | gnarled orchard tree, apple sapling, wild, tale |
| Pear | shared tree art / the fruit / none / none | tall narrow tree, pear sapling, wild, tale |
| Plum | shared tree art / the fruit / none / none | forked two-headed tree, plum sapling, wild, tale |
| Cherries | shared tree art / the fruit / cherry leaves / none | tiered limbs, sweet cherry sapling, wild, tale |
| Blackcurrants | shared shrub art / the berry / none / none | upright canes with strings, cutting, wild, tale |
| Gooseberries | shared shrub art / the berry / none / none | arching thorny mound, cutting, wild, tale |
| Nightshade | shared shrub art / the berry / none / none | forked stems with star cups, seeds, wild, tale |
| Strawberry | did not exist | ground rosette with runners, runner, wild, tale |
| Raspberry | did not exist | bowing pale canes, cane cutting, wild, tale |
| Bilberry | did not exist | low mat, sprig, wild, tale |
| Elderberry | did not exist | tall bush with flat flower plates, cutting, wild, tale, elder wine in the crock |
| Quince | did not exist | crooked downy tree, sapling, wild, tale |
| Fig | did not exist | pale limbs and lobed leaves, cutting, wild, tale |
| Cinderberry (ours) | did not exist | black thorn with glowing berries, seeds, wild in barren land, tale |
| Bramble | own bush / the berry / garden plots / none | wild patches, tale |
| Glow berries | own vine / the berry / caves / none | tale |
| Melon | shared stem / seeds / yes / none | own creeping vine art, tale |
| Pumpkin | stem / seeds / yes / none | tale |
| Cocoa | own pod / bean / jungle / none | tale |
| Pepper, cucumber | shared bush art | own plant art |

Tales (src/kitchen/tales.js) are told the first time the fruit is in your hands and kept in the Orchard Ledger, which
arrives with the first tale (or: 2 paper + string + apple). Prickly pear has no tale yet.

Planting: each orchard plant now grows from its own sapling, cutting, runner or seed, sold by farmers; two fruit also
craft into one. Breaking the plant gives that back (a ripe one its fruit too); picking by hand keeps the plant.

## Cooking features

| Feature | Before | Now |
|---|---|---|
| Cooking pot, stove, nourishment, comfort | present | present |
| Skillet | handheld only | partial: still no skillet set down on the stove |
| Cutting board, knives | present | knife also cuts straw from tall grass and takes more from a carcass |
| Cabinets | missing | oak, pine and duskwood larder cupboards (27 slots) |
| Produce crates, bags | straw bale only | 10 crates and 4 sacks, nine in, nine out |
| Basket | bundle item, no block | placeable berry basket feast; no basket that collects dropped items |
| Rich soil, organic compost | present | present |
| Wild crops | written but never generated | wild tomatoes, onions, cabbages, rice (new worlds) |
| Mushroom colonies | missing | brown and red: use a mushroom on rich soil (shade); cut again and again |
| Rope | present | tomatoes climb it |
| Safety net | missing | catches any fall |
| Canvas | block present | present; no canvas sign |
| Reed mat | missing | straw mat |
| Rice in water | present | present |
| Feasts served by the portion | present, block just narrowed | pies and cakes lose a quarter per slice; boards and baskets lose a heap |
| Pies and cakes by the slice | apple, berry, pumpkin, honey cake | + strawberry cream cake, bilberry pie, fig and quince tart, mourning tart, orchard board, berry basket |
| Part-eaten feast broken | the rest was lost | pies, cakes and boards drop the remaining portions (bowl feasts still do not) |
| Villager trades | present | farmers sell all saplings and cuttings |
| Horse feed, dog food | missing | missing |
| Knife enchantment, knife used against the back | missing | missing |
| Ropes ringing a bell | missing | missing |
| Stripping tree bark with a knife | missing | missing |

## Tall grass

Fruit, vines, bushes and trees never come from grass. In new worlds mushrooms no longer do either (they stand wild as
colonies). Older worlds keep mushrooms in grass, since it is their only source there. Field seeds and herbs stay.

## Checks

`test/orchard.test.mjs` (planting, looks, serving, crates, ropes, colonies, knife, tales and save, wild by site rule).
Art and play have not been checked in a browser.
