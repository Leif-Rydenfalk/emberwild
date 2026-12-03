// Mob art pass: every mob with a look in src/mobs/art/species gets its painted, atlas-skinned box model and its
// animation (imported by src/main.js after all the mob packages, so it sees every def). A def keeps its old builder
// as def.legacyModel. Model contract kept for the other systems: root, head, legs, arms, wings, body, heads (the
// triad), lid (pale shell), bolt (reavers), collar (wolves, cats; src/pets), saddle and packs (horses, donkeys,
// mules, llamas, pigs), rods (lampwraith), and root.children[0] carrying the dyed wool of a sheep (src/animals.js).
// Variants: def.model(seed) picks a look from the seed (src/entities.js spawn passes one and keeps it as e.skin;
// e.skin persists with the animal), m.reskin(seed, outfit) changes it in place (folk professions: src/mobs/folk.js).
import { MOBS, RENDER_HOOKS } from '../../entities.js';
import { SERVICES } from '../../registry.js';
import { PlayerPreview } from './preview.js';
import { MobBatch } from './batch.js';
import { instance, warm, variantOf, blueprint } from './rig.js';
import { atlas } from './atlas.js';
import * as THREE from '../../../vendor/three.module.js';
import { animate } from './anim.js';
import { lookOrder } from './look.js';
import { warmStep, warmQueued, ART_T } from './rig.js';
import { startMobPaint, MP } from '../../mobpaint.js';
import { system } from '../../registry.js';
import { stats } from './atlas.js';
import ANIMALS from './species/animals.js';
import MONSTERS from './species/monsters.js';
import PEOPLE, { OUTFIT } from './species/people.js';
import GOLEM from './species/golem.js';
import FOREST from './species/forest.js';
import HORROR from './species/horror.js';   // the voidling family's tall kin, the Nightfiend (README "Horror monsters")

export const SPECIES = Object.assign({}, ANIMALS, MONSTERS, PEOPLE, GOLEM, FOREST, HORROR);
export { OUTFIT, stats as atlasStats, variantOf };
export const outfitOf = prof => (prof && OUTFIT[prof] ? prof : '');

export function artModel(id, seed = (Math.random() * 2 ** 31) | 0, outfit = '') {
  const sp = SPECIES[id]; if (!sp) return null;
  const m = instance(sp, seed, outfit);
  const P = m.parts;
  if (P.collar) m.collar = P.collar;
  if (P.saddle) m.saddle = P.saddle;
  if (P.packs) m.packs = P.packs;
  if (P.lid) m.lid = P.lid;
  if (P.ring) m.rods = Object.keys(P).filter(k => /^rod\d/.test(k)).map(k => P[k]);
  m.anim = (e, t, g, a) => animate(e, m, t, g, a);
  return m;
}
export function install(mobs = MOBS) {
  let n = 0;
  for (const id in SPECIES) {
    const d = mobs[id]; if (!d || d.artModel) continue;
    d.legacyModel = d.model;
    d.model = (seed, outfit) => artModel(id, seed, outfit);
    d.artModel = true; n++;
  }
  return n;
}
export const covered = () => Object.keys(MOBS).filter(k => MOBS[k].artModel);
export const missing = () => Object.keys(MOBS).filter(k => typeof MOBS[k].model === 'function' && !MOBS[k].artModel);
export { warm };
// ?noart keeps the old builders (before/after proof, bisecting)
let noart = false; try { noart = new URLSearchParams(globalThis.location?.search || '').has('noart'); } catch {}
if (!noart) install();
// round 4 (performance): every look is painted in the mob paint worker (src/mobpaintworker.js) from boot, the land's
// animals first; a species' first mob then only places its own look, and 'mob_art' builds the species' other looks in
// the tick's spare budget (src/budget.js), uploading the atlas once per species
export const FIRST_LOOKS = ['woolback', 'lowhorn', 'snoutling', 'cluckling', 'dunrunner', 'burrowkit', 'fallow_deer', 'wild_boar', 'songbird', 'barn_owl', 'firefly', 'hearthfolk', 'bellward', 'reaver', 'reaver_captain', 'cleaver', 'warlord', 'wayfarer', 'sworn', 'hollowed_folk', 'crawler', 'bone_archer', 'bloomer', 'duskfox', 'longear', 'craghorn', 'packhorn', 'muleling', 'gloomwolf', 'hollowstag'];
if (!noart) {
  startMobPaint(lookOrder(SPECIES, FIRST_LOOKS));
  system({ name: 'mob_art', tick(g) {
    const T = ART_T, B = g.budget;   // what the blueprints and models cost since the last tick (spawns in other systems included)
    if (B && T.n + T.inst > 0) { B.rec('mob_art.paint', T.paint, true); B.rec('mob_art.place', T.place, true); B.rec('mob_art.geo', T.geo, true); B.rec('mob_art.models', T.inst, true); }
    T.paint = T.place = T.geo = T.inst = 0; T.n = 0;
    if (warmQueued()) warmStep(B?.deadline ? B.deadline(1) : performance.now() + 1);
  } });
}
export { MP as mobPaintStats };
// instanced drawing of the art mobs (batch.js); ?nobatch draws each mob on its own
let nobatch = false; try { nobatch = new URLSearchParams(globalThis.location?.search || '').has('nobatch'); } catch {}
if (!noart && !nobatch) RENDER_HOOKS.mobBatch = group => new MobBatch(group);

// ---- the player (species 'player', people.js): the model for the inventory preview and the first-person arm
export const playerModel = (seed = 0) => artModel('player', seed);
export { PlayerPreview };
SERVICES.playerPreview = PlayerPreview;   // ui.js builds the inventory preview through the registry (no import of the art from the UI)
// the first-person arm: the player's right arm (its painted sleeve, bracer cuff and hand) as a group whose origin is
// the wrist and whose +y runs up the arm to the shoulder; main.js places it so the arm comes up from the lower right
// (classic) and hangs the held item beside the fist. Lit by main.js handLight like everything in the hand.
export function playerArm(seed = 0) {
  const sp = SPECIES.player; if (!sp) return null;
  const bp = blueprint(sp, variantOf(sp, seed), ''), geo = bp.geo.armR; if (!geo) return null;
  const a = atlas();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: a.tex, emissiveMap: a.glowTex, emissive: 0xffffff, alphaTest: 0.5 }));
  mesh.position.y = 12 / 32;   // the 4 x 12 x 4 px arm: the hand (bottom rows) at the wrist, the shoulder up +y
  const g = new THREE.Group(); g.name = 'playerArm'; g.add(mesh);
  return g;
}
