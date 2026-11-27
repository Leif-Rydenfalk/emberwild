# Texture sources and licences

Emberwild paints almost every texture procedurally in code (src/textures.js and the content painters); that art is
the project's own. A small set of tiles comes from an openly licensed texture pack, baked by
`assets/textures/bake.mjs` into `src/texture_pack_data.js` and harmonised at atlas build time (palette
compression with calm() and the Emberwild lighting curve; concrete is re-laid flat from the pack colour).
`TILE_SOURCE` in src/textures.js switches any tile between the pack tile ('pack') and our painter ('proc').

## Packs

### Pixel Perfection Community Edition
- Source: https://github.com/Athemis/PixelPerfectionCE (archive of the master branch, downloaded 2026-11-27)
- Author: XSSheep (original), Pixel Perfection CE contributors
- Licence: CC-BY-SA-4.0 (https://creativecommons.org/licenses/by-sa/4.0/); the full licence text is LICENSE.md inside the pack archive
- Verified: licence stated on the GitHub repository page and in the archive's LICENSE.md; the pack forbids copying Minecraft content and tracks offenders in content_with_issues.md
- Excluded: entity/banner/globe.png (listed in content_with_issues.md) (no such tile is used here)
- Share-alike: the tiles below (and the harmonised versions in the atlas) are adaptations of CC-BY-SA-4.0 material and are
  shared under CC-BY-SA-4.0. Attribution: "Pixel Perfection by XSSheep and the Pixel Perfection CE contributors, CC-BY-SA-4.0".
  Share-alike applies to these tiles only, not to the rest of Emberwild's code or procedural art.

## Per-tile mapping (Emberwild tile name -> pack texture)

| Emberwild tile | Pack texture (block/) | Copy in this folder |
|---|---|---|
| white_wool | white_wool.png | ppce/white_wool.png |
| white_fired_clay | white_terracotta.png | ppce/white_terracotta.png |
| white_glazed_tiles | white_glazed_terracotta.png | ppce/white_glazed_terracotta.png |
| white_plaster | white_concrete.png | ppce/white_concrete.png |
| white_plaster_powder | white_concrete_powder.png | ppce/white_concrete_powder.png |
| light_gray_wool | light_gray_wool.png | ppce/light_gray_wool.png |
| light_gray_fired_clay | light_gray_terracotta.png | ppce/light_gray_terracotta.png |
| light_gray_glazed_tiles | light_gray_glazed_terracotta.png | ppce/light_gray_glazed_terracotta.png |
| light_gray_plaster | light_gray_concrete.png | ppce/light_gray_concrete.png |
| light_gray_plaster_powder | light_gray_concrete_powder.png | ppce/light_gray_concrete_powder.png |
| gray_wool | gray_wool.png | ppce/gray_wool.png |
| gray_fired_clay | gray_terracotta.png | ppce/gray_terracotta.png |
| gray_glazed_tiles | gray_glazed_terracotta.png | ppce/gray_glazed_terracotta.png |
| gray_plaster | gray_concrete.png | ppce/gray_concrete.png |
| gray_plaster_powder | gray_concrete_powder.png | ppce/gray_concrete_powder.png |
| black_wool | black_wool.png | ppce/black_wool.png |
| black_fired_clay | black_terracotta.png | ppce/black_terracotta.png |
| black_glazed_tiles | black_glazed_terracotta.png | ppce/black_glazed_terracotta.png |
| black_plaster | black_concrete.png | ppce/black_concrete.png |
| black_plaster_powder | black_concrete_powder.png | ppce/black_concrete_powder.png |
| brown_wool | brown_wool.png | ppce/brown_wool.png |
| brown_fired_clay | brown_terracotta.png | ppce/brown_terracotta.png |
| brown_glazed_tiles | brown_glazed_terracotta.png | ppce/brown_glazed_terracotta.png |
| brown_plaster | brown_concrete.png | ppce/brown_concrete.png |
| brown_plaster_powder | brown_concrete_powder.png | ppce/brown_concrete_powder.png |
| red_wool | red_wool.png | ppce/red_wool.png |
| red_fired_clay | red_terracotta.png | ppce/red_terracotta.png |
| red_glazed_tiles | red_glazed_terracotta.png | ppce/red_glazed_terracotta.png |
| red_plaster | red_concrete.png | ppce/red_concrete.png |
| red_plaster_powder | red_concrete_powder.png | ppce/red_concrete_powder.png |
| orange_wool | orange_wool.png | ppce/orange_wool.png |
| orange_fired_clay | orange_terracotta.png | ppce/orange_terracotta.png |
| orange_glazed_tiles | orange_glazed_terracotta.png | ppce/orange_glazed_terracotta.png |
| orange_plaster | orange_concrete.png | ppce/orange_concrete.png |
| orange_plaster_powder | orange_concrete_powder.png | ppce/orange_concrete_powder.png |
| yellow_wool | yellow_wool.png | ppce/yellow_wool.png |
| yellow_fired_clay | yellow_terracotta.png | ppce/yellow_terracotta.png |
| yellow_glazed_tiles | yellow_glazed_terracotta.png | ppce/yellow_glazed_terracotta.png |
| yellow_plaster | yellow_concrete.png | ppce/yellow_concrete.png |
| yellow_plaster_powder | yellow_concrete_powder.png | ppce/yellow_concrete_powder.png |
| lime_wool | lime_wool.png | ppce/lime_wool.png |
| lime_fired_clay | lime_terracotta.png | ppce/lime_terracotta.png |
| lime_glazed_tiles | lime_glazed_terracotta.png | ppce/lime_glazed_terracotta.png |
| lime_plaster | lime_concrete.png | ppce/lime_concrete.png |
| lime_plaster_powder | lime_concrete_powder.png | ppce/lime_concrete_powder.png |
| green_wool | green_wool.png | ppce/green_wool.png |
| green_fired_clay | green_terracotta.png | ppce/green_terracotta.png |
| green_glazed_tiles | green_glazed_terracotta.png | ppce/green_glazed_terracotta.png |
| green_plaster | green_concrete.png | ppce/green_concrete.png |
| green_plaster_powder | green_concrete_powder.png | ppce/green_concrete_powder.png |
| cyan_wool | cyan_wool.png | ppce/cyan_wool.png |
| cyan_fired_clay | cyan_terracotta.png | ppce/cyan_terracotta.png |
| cyan_glazed_tiles | cyan_glazed_terracotta.png | ppce/cyan_glazed_terracotta.png |
| cyan_plaster | cyan_concrete.png | ppce/cyan_concrete.png |
| cyan_plaster_powder | cyan_concrete_powder.png | ppce/cyan_concrete_powder.png |
| light_blue_wool | light_blue_wool.png | ppce/light_blue_wool.png |
| light_blue_fired_clay | light_blue_terracotta.png | ppce/light_blue_terracotta.png |
| light_blue_glazed_tiles | light_blue_glazed_terracotta.png | ppce/light_blue_glazed_terracotta.png |
| light_blue_plaster | light_blue_concrete.png | ppce/light_blue_concrete.png |
| light_blue_plaster_powder | light_blue_concrete_powder.png | ppce/light_blue_concrete_powder.png |
| blue_wool | blue_wool.png | ppce/blue_wool.png |
| blue_fired_clay | blue_terracotta.png | ppce/blue_terracotta.png |
| blue_glazed_tiles | blue_glazed_terracotta.png | ppce/blue_glazed_terracotta.png |
| blue_plaster | blue_concrete.png | ppce/blue_concrete.png |
| blue_plaster_powder | blue_concrete_powder.png | ppce/blue_concrete_powder.png |
| purple_wool | purple_wool.png | ppce/purple_wool.png |
| purple_fired_clay | purple_terracotta.png | ppce/purple_terracotta.png |
| purple_glazed_tiles | purple_glazed_terracotta.png | ppce/purple_glazed_terracotta.png |
| purple_plaster | purple_concrete.png | ppce/purple_concrete.png |
| purple_plaster_powder | purple_concrete_powder.png | ppce/purple_concrete_powder.png |
| magenta_wool | magenta_wool.png | ppce/magenta_wool.png |
| magenta_fired_clay | magenta_terracotta.png | ppce/magenta_terracotta.png |
| magenta_glazed_tiles | magenta_glazed_terracotta.png | ppce/magenta_glazed_terracotta.png |
| magenta_plaster | magenta_concrete.png | ppce/magenta_concrete.png |
| magenta_plaster_powder | magenta_concrete_powder.png | ppce/magenta_concrete_powder.png |
| pink_wool | pink_wool.png | ppce/pink_wool.png |
| pink_fired_clay | pink_terracotta.png | ppce/pink_terracotta.png |
| pink_glazed_tiles | pink_glazed_terracotta.png | ppce/pink_glazed_terracotta.png |
| pink_plaster | pink_concrete.png | ppce/pink_concrete.png |
| pink_plaster_powder | pink_concrete_powder.png | ppce/pink_concrete_powder.png |
| fired_clay | terracotta.png | ppce/terracotta.png |
| door_top | oak_door_top.png | ppce/oak_door_top.png |
| door_bottom | oak_door_bottom.png | ppce/oak_door_bottom.png |
| oak_trapdoor | oak_trapdoor.png | ppce/oak_trapdoor.png |
| pine_door_top | spruce_door_top.png | ppce/spruce_door_top.png |
| pine_door_bottom | spruce_door_bottom.png | ppce/spruce_door_bottom.png |
| pine_trapdoor | spruce_trapdoor.png | ppce/spruce_trapdoor.png |
| birch_door_top | birch_door_top.png | ppce/birch_door_top.png |
| birch_door_bottom | birch_door_bottom.png | ppce/birch_door_bottom.png |
| birch_trapdoor | birch_trapdoor.png | ppce/birch_trapdoor.png |
| kapok_door_top | jungle_door_top.png | ppce/jungle_door_top.png |
| kapok_door_bottom | jungle_door_bottom.png | ppce/jungle_door_bottom.png |
| kapok_trapdoor | jungle_trapdoor.png | ppce/jungle_trapdoor.png |
| acacia_door_top | acacia_door_top.png | ppce/acacia_door_top.png |
| acacia_door_bottom | acacia_door_bottom.png | ppce/acacia_door_bottom.png |
| acacia_trapdoor | acacia_trapdoor.png | ppce/acacia_trapdoor.png |
| duskwood_door_top | dark_oak_door_top.png | ppce/dark_oak_door_top.png |
| duskwood_door_bottom | dark_oak_door_bottom.png | ppce/dark_oak_door_bottom.png |
| duskwood_trapdoor | dark_oak_trapdoor.png | ppce/dark_oak_trapdoor.png |
| emberheart_door_top | crimson_door_top.png | ppce/crimson_door_top.png |
| emberheart_door_bottom | crimson_door_bottom.png | ppce/crimson_door_bottom.png |
| emberheart_trapdoor | crimson_trapdoor.png | ppce/crimson_trapdoor.png |
| glimmerwood_door_top | warped_door_top.png | ppce/warped_door_top.png |
| glimmerwood_door_bottom | warped_door_bottom.png | ppce/warped_door_bottom.png |
| glimmerwood_trapdoor | warped_trapdoor.png | ppce/warped_trapdoor.png |
| ladder | ladder.png | ppce/ladder.png |
| iron_bars | iron_bars.png | ppce/iron_bars.png |
| iron_chain | chain.png | ppce/chain.png |
| coal_block | coal_block.png | ppce/coal_block.png |
| scaffold_side | scaffolding_side.png | ppce/scaffolding_side.png |
| scaffold_top | scaffolding_top.png | ppce/scaffolding_top.png |
| barrel_top | barrel_top.png | ppce/barrel_top.png |
| barrel_side | barrel_side.png | ppce/barrel_side.png |
| composter_top | composter_top.png | ppce/composter_top.png |
| composter_side | composter_side.png | ppce/composter_side.png |
| loom_top | loom_top.png | ppce/loom_top.png |
| loom_side | loom_side.png | ppce/loom_side.png |
| cauldron_top | cauldron_top.png | ppce/cauldron_top.png |
| cauldron_side | cauldron_side.png | ppce/cauldron_side.png |
| jukebox_top | jukebox_top.png | ppce/jukebox_top.png |
| jukebox_side | jukebox_side.png | ppce/jukebox_side.png |
| anvil_top | anvil_top.png | ppce/anvil_top.png |
| anvil_side | anvil.png | ppce/anvil.png |
| chipped_anvil_top | chipped_anvil_top.png | ppce/chipped_anvil_top.png |
| damaged_anvil_top | damaged_anvil_top.png | ppce/damaged_anvil_top.png |
| lectern_top | lectern_top.png | ppce/lectern_top.png |
| lectern_side | lectern_sides.png | ppce/lectern_sides.png |
| grindstone_side | grindstone_side.png | ppce/grindstone_side.png |
| stonecutter_top | stonecutter_top.png | ppce/stonecutter_top.png |
| stonecutter_side | stonecutter_side.png | ppce/stonecutter_side.png |
| lantern | lantern.png | ppce/lantern.png |
| blue_ice | blue_ice.png | ppce/blue_ice.png |
| item_frame | item_frame.png | ppce/item_frame.png |

Tiles named here that no block uses yet (wood doors/trapdoors other than oak, lantern, blue_ice, item_frame) are baked so
they show up as soon as those blocks are registered.

## Regenerate
`node assets/textures/bake.mjs <path to an extracted PixelPerfectionCE-master>` (reads PNG files only).
