# Forest / far trees: Leif's direction (2026-12-03, verbatim)

"small voxel tre? what do you mean it should be the 1:1 real tree and so quick to genreate less then 1 miliscond for
tohusaands for trees in the distance to genreate and then rednered as the real voxels. the approach in teh game uses
voxelrepresentations in the chlorophyl engine but since we are makng a voxel game why not take this all the wya?"

In-game, v0.53.151: "loads so sloyl and lod doesnt use the enw highly detailed voxel representation with atual textured
voxels which cw need."

## What it requires
1. A far tree IS the real tree: the same voxels, block for block, the near chunks will hold. No stand-in model.
2. Rendered as real textured voxels (the block textures), not a flat-coloured miniature.
3. Thousands of distant trees generated in under 1 ms. Per tree the CPU may only decide (position, which tree, rotation);
   the voxels of each tree exist once (a library) and are instanced, never regenerated per tree.
4. Quality only goes up: no popping, no coarse block walls near the camera.

## Consequence to handle
If today's worldgen grows a unique tree per position, 1:1 and <1 ms cannot both hold. Then the near world must take its
trees from the same library (position hash picks species, variant, rotation). That changes only never-visited land
(explored chunks and edits stay as saved); say so in the commit and regenerate golden hashes.

## LOD must not be noticeable (Leif, 2026-12-03, verbatim)
"theres way too big difference betwen the look of the lod and the look of the real things. it sohudl look very similar and
transition a lot more smoothly. somehow. wiht smoothly i mean visually smooth i dont mean a animation which ruins the
illusion frther. the concept of lod hould not be visal fortheplayer they shoould not notice"

Applies to everything LOD (terrain, trees, structures, water): same colours, textures, lighting and shape on both sides
of the hand-over; no fade or dissolve animations. Proof = screenshots across the boundary where it cannot be pointed out.
