// Composition layer (worldgen v6): deliberate, story-carrying scenes composed from modular elements.
//
// API (all deterministic, cheap after the first call per 2048-block region):
//   planRegion(gen, rx, rz)          -> { scenes } for region (rx, rz); planned once, cached
//   scenesIn(gen, x0, z0, x1, z1)    -> scenes touching a box
//   sceneAt(gen, x, z)               -> the scene whose element footprint/belt covers (x, z), or null
//   elementsIn(gen, x0, z0, x1, z1)  -> placed elements touching a box:
//        { name, kind, renderer: 'worldgen'|'structgen'|'flora', x, y, z, r, belt, edge, facing?, ends? (trails),
//          id, scene, inscription? (from src/lore), def }
//   transitionAt(gen, x, z)          -> { kind, mix, weight, a, b } the join belt at (x, z) or null
//   also on WorldGen: gen.sceneAt(x,z), gen.sceneElementsIn(x0,z0,x1,z1), gen.transitionAt(x,z)
//
// Extending: registerElement(def), registerScene(template), registerTransition(rule) (see registry.js),
// registerRenderer('structgen' | 'flora', { build(cv, el, scene, gen) }) to render your own elements:
// worldgen calls the renderer for every element of that renderer touching the chunk being generated
// (cv: { in, get, set, add, foot, ox, oz } over the 16 x 384 x 16 column, world coordinates).
//   structgen: castle_ruin, siege_camp, burned_village, ruined_watchtower, wayshrine, hermitage,
//              sunken_shrine, broken_bridge (each with facing, story theme/people/era and an inscription)
//   flora:     dead_grove (also raises climate.blight in flora ctx), bloom_glade; and every column gets
//              ctx.compose = { kind, weight } of the transition belt it stands in
// Scenes: last_watch, siege, plague_village, pilgrimage, hermitage, old_wood, drowned_shrine, war_crossing.
import './elements.js';
import './scenes.js';
import './transitions.js';
export { ELEMENTS, SCENES, TRANSITIONS, RENDERERS, registerElement, registerScene, registerTransition, registerRenderer } from './registry.js';
export { planRegion, scenesIn, elementsIn, sceneAt, transitionAt, distTo, REGION } from './planner.js';
