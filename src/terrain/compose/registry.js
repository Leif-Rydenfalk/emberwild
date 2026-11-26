// Composition registries: elements (things that can sit in a scene), scene templates (small graphs of
// elements with relations and one story) and transition rules (how any element's edge joins its neighbour).
export const ELEMENTS = {};      // name -> element definition
export const SCENES = [];        // scene templates
export const TRANSITIONS = [];   // ordered rules: first match wins
export const RENDERERS = {};     // renderer name -> { build(cv, el, scene, gen) } (worldgen registers 'worldgen'; structgen/flora plug in)

// Element definition:
// { name, kind: 'landform'|'feature'|'flora'|'structure'|'story',
//   r: footprint radius (blocks), belt: transition belt width beyond r,
//   needs: { slope: [min,max], alt: [min,max] (above sea), water: 'near'|'in'|'dry', biomes: [...]|null, magic: [min,max], blight: [min,max] },
//   edge: transition class of its rim ('talus','rubble','overgrowth','ash','shingle','litter','bloom','glow','mud','bones','path'),
//   tags: [...], renderer: 'worldgen'|'structgen'|'flora', story: lore kind for inscriptions }
export function registerElement(def) { ELEMENTS[def.name] = Object.assign({ r: 6, belt: 8, needs: {}, edge: 'rubble', tags: [], renderer: 'worldgen' }, def); return ELEMENTS[def.name]; }

// Scene template:
// { name, story: { theme, people, era, topic }, weight, biomes|null, anchor: element name,
//   parts: [{ el, rel: 'on'|'shoulder'|'below'|'overlooks'|'frames'|'guards'|'leads_to'|'hides'|'near'|'around', of: index (0 = anchor), dist: [a,b], count }] }
export function registerScene(t) { SCENES.push(Object.assign({ weight: 1, biomes: null, parts: [] }, t)); return t; }

// Transition rule: { when(a, b) -> bool (a,b = edge classes, b may be null = open land), kind, blocks: {...} }
export function registerTransition(rule) { TRANSITIONS.push(rule); return rule; }
export function registerRenderer(name, impl) { RENDERERS[name] = impl; }
