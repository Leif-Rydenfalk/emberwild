// Emberwild: game loop, input, interaction (mine/place/use/attack), block entities, portals,
// random ticks, commands, saving.
import { topProps, foodMulOf } from './itemprops.js';
import * as MW from './magic/wire.js';   // magic/lore generator wiring; its generators lazy-load after the wasm core is up
import { FOLK_HOOKS as _FH } from './mobs/folk.js';
import { ready as coreReady } from './core/core.js';
const coreBoot = coreReady();   // stream-compile core_bg.wasm in parallel with module init so buildAtlas + workers use WASM immediately
import { endGatewayTick } from './systems/end_gateway.js';
import * as THREE from '../vendor/three.module.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { BLOCKS, ITEMS, BY_NAME as B, TEX, BED, BED_DIRS } from './blocks.js';
import { flicker, dreadFlicker, dreadColorShift, flickerKind, FK } from './flicker.js';   // light flicker noise (the held torch, dread gutters)
import { lightColor } from './light.js';
import { buildAtlas, TILE, COLS, ATLAS_ROWS, registerTextureVariants, loadTexturePack, repaintPack, atlasFingerprint } from './textures.js';
import { readBestAtlasCache, writeAtlasCache } from './atlas_cache.js';
import { SITE_RULES, SITE_RULES_NOW } from './siterules.js';
import { WorldGen } from './worldgen.js';
import { importSource } from './mcimport/blend.js';
import { seedFromString, hash3 } from './noise.js';
import { World } from './world.js';
import { Player, SATURATION } from './player.js';
import { raycast, rayAABB, boxFree, pickBoxes } from './physics.js';
import { knockExtra, resistOf, KNOCK } from './systems/parity/ai/knock.js';   // classic knockback
import { Entities, MOBS } from './entities.js';
import './mobs/hostile.js';   // WP5 hostile roster (registers into MOBS and AI)
import './mobs/forest.js';    // forest predators: gloomwolf packs, the hollowstag (stalker AI, spawn rows with minDanger)
import './mobs/folk.js';      // WP5 Hearthfolk, golems, wayfarer
import './villagers/index.js'; // autonomous villagers: needs, chores, survivors settling, building (src/villagers)
import './systems/livingshelves.js';   // shelves glow, whisper and quarrel by their books
import './systems/homebread.js';   // food remembers its field and kitchen; your own bread feeds your army
import './systems/rarenights.js';   // now and then a night with its own moon, warned at dusk
import './systems/darkomens.js';   // dusk bells, witching hush, pale wicks and dawn relief
import './systems/offerings.js';   // gravestone offerings & answered wishes (offering bowls)
import './systems/wards.js';       // skull-candle, soul-lantern & pilgrim's ash threshold wards
import './villagers/rumor.js';      // a village that heard well of you lights a lantern
import './villagers/respect.js';    // villager respect, leadership, Grateful trading blessing, commissions & credit
import './villagers/livedin.js'; // lived-in traces: worn paths, woodpiles burning and restacked, untended fields
import './mobs/raiders.js';   // WP5 raiders and patrols
import './mobs/realm.js';     // WP5 Ember Realm, void and deep mobs
import { cageMob, markGlimmer } from './mobs/realm_folk.js';
import { underCageMob } from './plan3d/living.js';   // cages in underworld sites spawn what their site keeps   // Lore & realms: classic piglin/hoglin/blaze roles, cage mobs
import './raids.js';          // WP5 omen and raid waves
import './empires/index.js';  // active empires and the world arc: seats, raids, the shadow, revival (src/empires, src/world/arc.js)
import './realm/index.js';    // the one world simulation: living settlements, caravans, warlords and their hosts, standing, laws, the beacons (src/realm)
import './mobs/animals.js';   // WP3 animals and fish
import './mobs/companions.js'; // pets and followers: donkey, mule, the sworn, collars (src/pets, src/army)
import './mobs/individual.js'; // every mob an individual: stats around classic, traits, defects, scars, abilities (e.ind)
import './mobs/ghost.js';     // ghosts: ruins, castles, tombs at night; skull face, fading, their own voices (README "Horror monsters")
import './mobs/nightfolk.js';   // the creatures of the rare nights: redmaw, mourner, moonstag (before mob art)
import './mobs/procession.js';  // the Long Walk: harmless shades cross the land on some nights (before mob art)
import './mobs/candle.js';        // the Corpse Candle: a pale flame that leads you somewhere on a quiet night (before mob art)
import './mobs/horror.js';     // the voidling family (Voidling, Gaunt, Watcher), the Nightfiend, rotten flesh, nausea (README "Horror monsters")
import './systems/dreadtrap.js'; // the rift trap of deadly evil castles and their dread sounds (README "Horror monsters" 6)
import './systems/shelfguard.js';   // haunted shelves defend their books (R349)
import './pets/index.js';      // pets: stats, bond, home field, lineage, horse stats, cat gifts, portals
import { Sky, litAt, openLight, lightRGBAt } from './sky.js';
import { Particles } from './particles.js';   // pixel-sprite particles (2026-11-29): one instanced, alpha-tested renderer
import { Grass } from './grass.js';   // pixel-blade plants with wind (look pass)
import { LeafField } from './leaffield.js';   // GPU leaf field: pixel leaves for every leaf block near the camera (tree foliage builder)
import { GrassField, defaultTier as grassFieldDefault } from './grassfield.js';   // GPU grass field: camera-facing pixel blades on every grass top (foliage builder)
import { AmbientFX } from './ambientfx.js';
import { Creatures } from './creatures.js';
import { Rain } from './rain.js';   // instanced rain streaks
import { VoxelVolume } from './render/vibrant/voxels.js';   // Vibrant path (milestone a): voxel volume + ray-marched sun shadows
import { VoxelShadowPass } from './render/vibrant/shadows.js';
import { PointLights } from './render/vibrant/lights.js';   // the nearest light blocks as traced point lights
import { LightHalos } from './render/vibrant/halos.js';   // halos round the traced lights (night air, cave dust)
import { ProbeGrid } from './render/vibrant/probes.js';   // voxel GI probe grid   // butterflies, birds, bats, fish, fireflies (animated pixel sprites)   // falling leaves, petals, fireflies, embers, ash, drips, weather and step particles
import { Lod } from './lod.js'; // LOD hook
import { Budget, sectionsHold } from './budget.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { Advancements } from './advancements.js';
import { Post, Glow } from './post.js';
import { setFilm, FILM_DEFAULT } from './oldfilm.js';   // the old-reel overlay over game + UI (art direction)
import { Perf, FramePacer } from './perf.js';
import { MOBILE, applyMobileProfile, installMobile, mobileOptions } from './mobile.js';   // mobile hook
import { SYSTEMS, BE_TYPES, BE_TICK, UI_SCREENS, HOOKS } from './registry.js';
import { isStoreKind, seedStore } from './storepile.js';
import './systems/parity/index.js';   // parity package: classic mechanics (combat gear, glimmer circuits, vehicles, maps...)
import './magic/forgesys.js';       // great furnaces: every kiln's tick, forge structures, empowered metal (src/magic/forge.js)
import './works/index.js';          // powered builds and machinery: one surroundings model for every station, the brewing hall, the mill, the Book of Works (src/works)
import './magic/aura.js';            // home aura: area fields from what is built and grown (enchanting, whispers, spawns, life, the Athanor)
// mob art (~142 KB / 16 modules): lazy-loaded right after first paint and awaited in startWorld() before any mob or hand renders
let _mobArt = null, _mobArtP = null;
const ensureMobArt = () => (_mobArtP ||= import('./mobs/art/index.js').then(m => (_mobArt = m)).catch(e => { console.warn('EW-mobart', e); return null; }));
import { wantsReset, resetAll } from './reset.js';
import { GFX_ON, installGfx, gfxSeed, parseCam } from './gfx.js';   // graphics-only mode (?gfx): renderer + world, no gameplay
import { FirstPersonHand, itemKind, fpDepth, heldFlame } from './fphand.js';   // the classic first-person arm and held item (the classic matrix stack)
import { applyNames } from './names.js';
import * as WGNS from './worldgen.js';
import { LORE } from './story.js';
import { ModHost } from './mods.js';
import { migrateCheats, installCheats } from './cheats.js';
import { SMELT, FUEL, registerLogSmelting, finalizeRecipes, smeltSource } from './recipes.js';
import { statDef, migrateMaterial } from './materials.js';   // per-stack material stats (tools, weapons, armour)
import { damageBonus, keepsArrow, arrowKnock, waterDigMul, gentleDrop, mendWithXp, sweepShare, countBookshelves, migrateStack, migrateStacks, smeltXp } from './enchant.js';
import { PICKUP_HOOKS, spawnXp } from './xporbs.js';
import { profileOf, applyProfile } from './kitchen/profile.js';
import * as BAL from './balance.js';   // classic combat, mining and food numbers
import { canWaterlog, setWaterlogged } from './fluids.js';
import * as Save from './save.js';
import { startSlicedSave } from './saveslice.js';
import { registerOrientations, orientedId, orientable, sixWay, facingToward, pillar, pillarDir } from './orient.js';
import { chestKind, linkChest, unlinkChest, chestStores } from './chests.js';
import { migrateSettings } from './settings_baseline.js';
import { stashAt, pileEmpty, tidyPile } from './pile.js';
import { addSmelted, joinsOutput, tailCopy } from './magic/essence.js';
import { furnishChestAt } from './magic/chestlore.js';   // no two chests alike
import './magic/objectlore.js';   // altars, graves, bells, books, statues and wells answer a rite (HOOKS.click)
import { warmShaders, warmShadersAsync } from './warmup.js';   // compile every built-in material program behind the loading screen
import * as Profile from './profile.js';   // who you are: shared profile on the server (inventory follows you into any world)
import { PXG, setPxGrid } from './pxgrid.js';   // the internal pixel grid: the 3D frame at half the canvas on desktop, nearest upscale
import { runTicks as runTicksClock, renderAlpha as renderAlphaClock } from './ticker.js';   // the 50 ms tick clock; dropped world ticks still move the player (round 6)
import './drinks_game.js';   // brewing in cauldrons, drink in barrels
import { runRandomTicks, advance as advanceGrowth, worldTick } from './growth.js';   // growth by world time, not frame rate (Leif 2026-11-30)
import { HandPixels } from './handpx.js';   // the hand and held item as pixel art (a half-resolution pass)
import { eatPrep } from './magic/freshness.js';   // food ages (per item, from its making time)   // what a station turns out carries its input's essence and the forge's power

// boot phases (ms since navigation start) for the perf samples: module evaluation done, then constructor steps
const BOOT = (globalThis.__ewBoot ||= {});
const bootMark = (k) => { BOOT[k] = Math.round(performance.now()); };
bootMark('eval');

class Events {
  constructor() { this.h = {}; }
  on(e, f) { (this.h[e] ||= []).push(f); }
  emit(e, ...a) { for (const f of this.h[e] || []) try { f(...a); } catch (err) { console.error(err); } }
}

// The real, editable blocks only near the player (rendering owner, round 8; Leif 2026-11-30 000230: "I almost think the LOD
// pixel art looks better than the real thing, especially from far away. You should only see and be able to edit blocks very
// near and close"). The chunks stream out to REAL_RD columns (96 blocks); beyond them the real blocks 1:1 of the surface ring
// and the far view, rendered as pixel art (src/lod.js, src/lod/farsurf.js). The fog keeps the setting's distance (no look
// change), and the setting still counts below this. ?realrd=N for A/B (16: the old full radius).
const REAL_RD = +(new URLSearchParams(globalThis.location?.search || '').get('realrd') || 6);
const realRd = (rd, mobile) => Math.min(rd, mobile ? Math.min(REAL_RD, rd) : REAL_RD);
const DEFAULT_SETTINGS = { scale: 1, rd: 8, fov: 70, sens: 1, vol: 0.7, music: 0.35, vibrance: 1.0, look: 'cinematic', contrast: 1, saturation: 1, bloom: 0.5, gui: 2, bob: true, clouds: true, fpsCap: 0, musicOn: false };   // fpsCap: 30/45/60, 0 = every vsync (the default since Leif's performance mode; older saves have none: vsync)

const RT_MS = 1.5;   // randomTicks' share of a tick (the columns go round robin, so every column still gets its turns)
class Game {
  constructor(cachedAtlas = null) {
    this.THREE = THREE;
    this.boot('Loading engine...', 0.3);   // one plain line until the title (Leif 2026-11-30)
    // skip fetching texture_pack_data.js on repeat visits when the IndexedDB atlas cache already holds the pack-baked atlas
    const pack = cachedAtlas?.packBaked ? null : loadTexturePack();   // the licensed pack tiles are fetched while the first atlas paints (not in the boot download)
    try { document.getElementById('ver').textContent = this.version; } catch {}
    applyNames();
    registerLogSmelting();   // after every package/flora block exists
    bootMark('names');
    this.version = document.querySelector('meta[name=ew-version]')?.content || 'dev';
    this.gfx = GFX_ON ? installGfx(this) : null;   // src/gfx.js
    if (this.gfx) this.gfx.boot = BOOT;   // the boot marks (ms since page start) in ewgfx.timings()
    this.events = new Events();
    this.settings = Object.assign({}, DEFAULT_SETTINGS);
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem('ew-settings') || '{}')); } catch {}
    if (!this.settings.lookV) { if (this.settings.vibrance === 1.15 || this.settings.vibrance === 1.25) this.settings.vibrance = 1; this.settings.lookV = 1; }   // look pass: old default saturation boost -> neutral (textures as painted)
    if (this.settings.lookV < 2) { if (!this.settings.look || this.settings.look === 'classic' || this.settings.look === 'warm' || this.settings.look === 'cold') this.settings.look = 'cinematic'; this.settings.lookV = 2; }   // HDR grade: Cinematic is the new default
    this.mobile = MOBILE; applyMobileProfile(this.settings, MOBILE);   setPxGrid(MOBILE);   // the internal pixel grid (src/pxgrid.js): desktop renders at half the canvas, shown as crisp 2 x 2 blocks   // mobile hook: phone/tablet quality profile (null on desktop)
    { // the settings baseline, once per SETTINGS_V (src/settings_baseline.js): keeps key bindings, volume, GUI scale, accessibility
      const m = migrateSettings(this.settings, { mobile: !!MOBILE });
      if (m.refreshed) { this.settings = m.settings; this.settingsRefreshed = true; try { localStorage.removeItem('ew-aq'); localStorage.setItem('ew-settings', JSON.stringify(this.settings)); } catch {} }   // adaptive quality starts again from its best level
    }
    const canvas = document.getElementById('c');
    // antialias: MSAA on the default framebuffer: Performance mode renders straight to the canvas, so its edges are
    // multisampled there (Leif: "the aliasing is extreme"); the composer path renders into its own targets
    // desktop: the frame is drawn in the composer's own (MSAA) targets and only the grade's full-screen pass reaches the
    // canvas, so a multisampled canvas (+ its depth) bought nothing visible and cost ~32 B a pixel of GPU memory (Leif's
    // M1 lost WebGL after GPU process crashes, 2026-11-29). Phones without the grade pass draw the scene to the canvas: MSAA
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !!MOBILE, depth: !!MOBILE, stencil: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);   // set from settings.scale in applySettings
    canvas.style.imageRendering = 'pixelated';   // the internal pixel grid (src/pxgrid.js): the half-resolution frame upscaled nearest, crisp 2 x 2 blocks
    // GPU context lost (the GPU process crashed or reset): stop drawing at once (no GL calls into a dead context), save,
    // and when the browser gives the context back rebuild every GPU resource by restarting from the save (the far ring
    // and pools free their CPU copies after upload, so they cannot be re-uploaded in place)
    canvas.addEventListener('webglcontextlost', () => { this.glLost = true; try { this.saveWorld(); } catch {} });
    canvas.addEventListener('webglcontextrestored', () => { const go = () => { try { sessionStorage.setItem('ew-resume', '1'); } catch {} location.reload(); }; Promise.resolve(this.saveWorld?.()).then(go, go); });
    // HDR (post.js): scene shaders write linear radiance into the composer's half-float target; the grade
    // tonemaps and encodes. three's own tone mapping + sRGB output only act on what renders straight to the
    // screen with built-in materials: the hand overlay, and on phones without the grade pass, mobs and items.
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    bootMark('gl');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.05, 1000);
    this.scene.add(this.camera);
    // lights for three.js-lit things (mobs, decor): only the classic face shading (top 1.0, sides ~0.7, bottom 0.5);
    // their level follows the open-sky light (post.js openLight) and entities scale by their own spot (litAt)
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x808080, Math.PI * 0.88); this.scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight(0xffffff, Math.PI * 0.12); this.sunLight.position.set(0.3, 1, 0.5); this.scene.add(this.sunLight);
    this.composer = new EffectComposer(this.renderer);
    { const rp = new RenderPass(this.scene, this.camera); rp.ewName = 'scene'; this.composer.addPass(rp); }
    // bloom: Glow (src/post.js), 5 tiny passes; UnrealBloomPass took 77-90% of the GPU frame on an M1
    this.bloom = new Glow(0.35, 2.2);   // HDR glow (Leif 2026-11-29: "bloom looks bad; make it HDR and less noticeable"): only light over 2.2x white after exposure
    this.bloom.ewName = 'bloom'; this.composer.addPass(this.bloom);
    this.post = new Post(this.composer, this.bloom); this.post.pass.ewName = 'grade'; this.post.game = this;   // the portal travel effect reads player.portalTime
    this._handPassWanted = true;   // inserted once the hand scene exists (below)
    // hand / held item overlay
    this.handScene = new THREE.Scene(); this.handCam = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
    this.handScene.add(new THREE.AmbientLight(0xffffff, 1.4)); const hl = new THREE.DirectionalLight(0xffffff, 1); hl.position.set(-1, 2, 1); this.handScene.add(hl);
    // the hand and held items live in the main scene, parented to the camera, drawn last in the transparent list
    // without depth test (always on top): no extra render pass and no mid-frame depth clear (9.9 ms on Leif's M1
    // as a separate pass). Lit through the scene's lights scaled by the local light (like mobs, see handLight)
    this.handRoot = new THREE.Group(); this.handRoot.name = 'hand'; this.camera.add(this.handRoot);
    this.hand = new THREE.Group(); this.handRoot.add(this.hand);
    try { this.handPx = new HandPixels(this); } catch (e) { console.warn('EW-handpx', e); this.handPx = null; }
    { const hp = new RenderPass(this.handScene, this.handCam); hp.clear = false; hp.clearDepth = true; hp.ewName = 'hand'; hp.enabled = false; this.composer.insertPass(hp, 1); this.handPass = hp; }
    this.audio = new Audio();
    registerTextureVariants();   // texture variants + tint tables (same call in the worker), before the atlas
    registerOrientations();      // facing variants of orientable blocks, ids 4000+ (same call in the worker)
    finalizeRecipes(true);       // after every block exists (orientations too): material tags, building and stone sets, the classic recipe list (src/classic)
    this.atlasCanvas = buildAtlas(null, cachedAtlas);
    this.atlas = new THREE.CanvasTexture(this.atlasCanvas); this.atlas.colorSpace = THREE.SRGBColorSpace;   // decoded to linear in hardware (HDR lighting)
    this.atlas.magFilter = THREE.NearestFilter; this.atlas.minFilter = THREE.NearestMipmapNearestFilter; this.atlas.generateMipmaps = true; this.atlas.flipY = true;   // mipmaps: the prefiltered per-tile means the chunk shader's pixel-art averaging reads (world.js atlasPx; levels <= 4 stay inside a 16 px tile)
    if (this.atlasCanvas.ewFromCache) {
      BOOT.atlasCached = this.atlasCanvas.ewPackBaked ? 'pack' : 'base';
      if (this.atlasCanvas.ewPackBaked) this.atlasCanvas.ewAtlasData = null;   // free duplicate CPU RGBA buffer
    } else if (this.atlasCanvas.ewAtlasData) {
      // persist base procedural atlas asynchronously so even a reload before pack finishes hits cache
      const baseKey = atlasFingerprint(false);
      const { width, height, ewAtlasData, ewPackAsked } = this.atlasCanvas;
      const saveBase = () => { if (!this.atlasCanvas.ewPackBaked) writeAtlasCache({ key: baseKey, width, height, data: ewAtlasData, packBaked: false, asked: ewPackAsked }).catch(() => {}); };
      if (typeof requestIdleCallback === 'function') requestIdleCallback(saveBase, { timeout: 1500 }); else setTimeout(saveBase, 250);
    }
    if (pack) {
      pack.then(() => {
        if (repaintPack(this.atlasCanvas)) {
          this.atlas.needsUpdate = true; this.ui?.clearIcons?.(); this.itemMeshCache = {};
          try { if (this.player) this.ui?.refresh?.(); } catch {}
        }
        // persist the final pack-baked atlas so subsequent loads skip both buildAtlas and loadTexturePack/repaintPack
        if (this.atlasCanvas.ewAtlasData) {
          const packKey = atlasFingerprint(true);
          const { width, height, ewAtlasData } = this.atlasCanvas;
          this.atlasCanvas.ewAtlasData = null;   // release CPU copy once handed off to cache writer
          const savePack = () => writeAtlasCache({ key: packKey, width, height, data: ewAtlasData, packBaked: true, asked: null }).catch(() => {});
          if (typeof requestIdleCallback === 'function') requestIdleCallback(savePack, { timeout: 1500 }); else setTimeout(savePack, 250);
        }
      }).catch(e => console.log('EW-pack', e));   // pack tiles redrawn in place: the atlas a build with the pack gives
    }
    bootMark('atlas');
    this.world = new World(this); this.world.setAtlas(this.atlas);
    bootMark('world');
    this.particles_pending = true;
    this.sky = new Sky(this.scene);
    this.sky.airAt = (dim, x, z) => this.gen?.biomeAirAt?.(dim, x, z);   // biome sky / fog / water colours
    this.sky.game = this;   // the live cloud field publishes game.wind (sky.js liveWeather)
    { const wu = this.world.uniforms;   // one exposure / inline-tone switch for every HDR shader
      for (const u of [this.sky.u, this.sky.starU, this.sky.u2]) if (u) { u.exposure = wu.exposure; u.toneInline = wu.toneInline; }   // sky.u2 may be gone (sky.js rewrite): never crash the boot on it
      this.post.u.exposure = this.bloom.extract.uniforms.exposure = this.bloom.combine.uniforms.exposure = wu.exposure; }
    this.lod = new Lod(this); // LOD hook: far terrain; resets itself on world start / dimension change (world.gen)
    this.particles = new Particles(this.scene);
    this.particles.setAtlas(this.atlas, COLS, ATLAS_ROWS); this.particles.world = this.world;
    this.particles.u.exposure = this.world.uniforms.exposure; this.particles.u.toneInline = this.world.uniforms.toneInline;
    this.grass = new Grass(this); this.grassField = new GrassField(this); this.leafField = new LeafField(this); this.ambientFx = new AmbientFX(this); this.creatures = new Creatures(this); this.rain = new Rain(this);
    { // Vibrant render path: the voxel volume and the low-res shadow pass ahead of the scene (off unless Graphics: Vibrant)
      this.voxels = new VoxelVolume(this);
      this.vibShadow = new VoxelShadowPass(this, this.voxels, this.mobile ? 1 / 3 : 0.5); this.vibShadow.enabled = false;
      this.composer.insertPass(this.vibShadow, 0);
      this.world.uniforms.shadowTex.value = this.vibShadow.shadowRT.texture;
      this.pointLights = new PointLights(this);
      this.halos = new LightHalos(this, this.pointLights);   // a soft glow in the air round each traced light
      const wu = this.world.uniforms; wu.pLights.value = this.pointLights.pos; wu.pLightCol.value = this.pointLights.col; wu.vox.value = this.voxels.tex;
      this.vibShadow.probes = this.probes = new ProbeGrid(this, this.voxels);
    }
    this.player = new Player(this);
    this.entities = new Entities(this);
    bootMark('lod');
    this.ui = new UI(this);
    this.adv = new Advancements(this);
    bootMark('ui');
    this.mods = new ModHost(this);
    this.modBlocks = new Map();
    this.time = 1000; this.ticks = 0; this.daylight = 1; this.fps = 60;
    this.blockEntities = new Map();
    this.enchantSeed = 1234;
    this.keys = {}; this.mouse = { left: false, right: false };
    this.mining = null; this.useCd = 0; this.swing = 0; this.eating = 0; this.bowPull = 0;
    this.fallQueue = [];
    this.sched = [];                      // min-heap of [due, x, y, z, kind] for the current dimension
    this.systems = SYSTEMS;
    this.world.blockListeners.push((x, y, z, old, b) => this.onBlockChanged(x, y, z, old, b));
    this.events.on('kill', (e) => { if (e.def.boss) this.onBossDead(e); });
    this.events.on('eat', (id) => this.player.tried?.eat.add(id));
    this.events.on('craft', (id) => { if (this.player.known && !this.player.known.has(id)) { this.player.known.add(id); } });
    // Rekindle: picked-up experience mends a worn enchanted item in hand or armour before it reaches the bar
    // experience paid out of the kiln, the grindstone and trades comes as orbs at the player (classic)
    this.xpOrbs = n => { const p = this.player; if (n > 0) spawnXp(this, p.pos.x, p.pos.y + 0.6, p.pos.z, n); };
    // classic pickup pop: the hotbar slot the item went into bounces briefly
    this.events.on?.('pickup', id => {
      const inv = this.player.inv, snap = this._hbSnap || [], els = this.ui.hotbar?.children;
      if (els) for (let i = 0; i < 9; i++) if (inv[i]?.id === id && (inv[i].n || 0) !== (snap[i] || 0)) els[i]?.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.22) translateY(-8%)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
      this._hbSnap = inv.slice(0, 9).map(st => st?.n || 0);
    });
    PICKUP_HOOKS.push((g, v) => { const p = g.player, worn = [p.held(), p.offhand?.[0], ...p.armor].filter(st => st?.ench?.rekindle && st.dmg); return worn.length ? mendWithXp(worn[(Math.random() * worn.length) | 0], v) : v; });
    this.buildSelection();
    this.applySettings();
    this.bindInput();
    addEventListener('resize', () => this.resize()); this.resize();
    this.mods.start();
    installCheats(this);
    bootMark('mods');
    if (new URLSearchParams(location.search).has('debug')) this.ui.setDebug(true);
    this.last = performance.now(); this.acc = 0;
    if (!this.mobile) this.pacer = new FramePacer(this.frameCap());
    this.perf = new Perf(this); this.perf.instrument(this.renderer, this.composer);
    this.shots = null;
    this.ensureShots = () => (this._shotsP ||= import('./shots.js').then(({ Shots }) => (this.shots = new Shots(this))).catch(() => null));
    this.perf.phases([[this.sky.dome, 'sky'], [this.world.mats?.opaque, 'chunks'], [this.world.mats?.opaqueFade, 'chunks'], [this.world.mats?.cutout, 'cutout'], [this.world.mats?.water, 'water'], [this.world.mats?.trans, 'trans']]); this.perf.markScene?.(); this.applyQuality();
    installMobile(this); this.mobileOptions = (sl, tg) => mobileOptions(this, sl, tg);   // mobile hook: touch layer, frame cap, compat
    requestAnimationFrame(t => this.frame(t));
    // non-boot devkit (editor + devtools), mob art species registry (~142 KB), and screenshot reporter load right after first paint
    this.ensureMobArt = ensureMobArt;
    ensureMobArt();
    import('./devkit.js').then(m => m.installDevkit(this)).catch(e => console.warn('EW-devkit', e));
    this.ensureShots();
    const q = new URLSearchParams(location.search);
    // a reload goes to the title like any page load (Leif 2026-11-30: "Loading engine...", the title, Start, then the world);
    // only the game's own reloads (the update glyph, a lost GPU context) step straight back into the world (ew-resume)
    const last = (() => { try { const r = sessionStorage.getItem('ew-resume'); sessionStorage.removeItem('ew-resume'); return r ? sessionStorage.getItem('ew-last-world') : null; } catch { return null; } })();
    if (q.has('reseed')) { this.reseedNext = true; history.replaceState(null, '', location.pathname); }
    if (this.gfx) { document.body.classList.add('nohud'); this.startWorld({ name: 'gfx', seed: gfxSeed(), mode: 'creative', isNew: true, cheats: true }); }
    else if (last && !q.has('autoplay')) { Save.listWorlds().then(ws => { const w = ws.find(x => x.name === last) || (this.reseedNext && ws.sort((a, b) => (b.played || 0) - (a.played || 0))[0]); if (w) this.startWorld(w); else this.showTitle(); }); this.boot('', 1, true); }
    else if (this.reseedNext) { Save.listWorlds().then(ws => { const w = ws.sort((a, b) => (b.played || 0) - (a.played || 0))[0]; if (w) this.startWorld(w); else this.showTitle(); }); }
    else if (q.has('autoplay')) this.startWorld({ name: q.get('world') || 'Autoplay', seed: q.get('seed') || '42', mode: q.get('mode') || 'survival', isNew: !q.has('world'), cheats: q.get('cheats') !== '0' });   // autoplay (benches, screenshots): cheats on unless cheats=0
    else this.showTitle();
    if (!q.has('autoplay')) this.boot('', 1, true);
    this.watchVersion();
    addEventListener('error', e => console.log('EW-ERROR', e.message, e.filename, e.lineno));
    addEventListener('unhandledrejection', e => console.log('EW-ERROR', String(e.reason?.stack || e.reason)));
  }

  // When a newer build is published at /play/, save and reload onto it. The world save (inventory,
  // progress) lives in this browser and carries over; only terrain is regenerated by newer generators.
  watchVersion() {
    if (!location.pathname.includes('/emberwild')) return;
    setInterval(async () => {
      try {
        const v = (await (await fetch('version.txt', { cache: 'no-store' })).text()).trim();
        // never interrupt play: a small glyph appears; the player chooses when to step into the new version
        if (v && v !== this.version && !this.updateEl) {
          const b = this.updateEl = document.createElement('div');
          b.textContent = '⟳'; b.title = v;
          b.style.cssText = 'position:fixed;right:8px;bottom:18px;z-index:99;font:20px var(--font,monospace);color:#ffb347;cursor:pointer;text-shadow:0 0 8px #ff7a20;pointer-events:auto';
          b.onclick = async () => { await this.saveWorld(); try { sessionStorage.setItem('ew-resume', '1'); } catch {} location.reload(); };
          document.body.appendChild(b);
        }
      } catch {}
    }, 20000);
  }

  // boot / loading overlay: visible from the first byte of HTML until the spawn area has streamed in
  // the loading screen: shown while the world is not playable (never the player floating in an empty sky); it goes
  // only after two frames have been drawn with the ground in (the first frame compiles shaders)
  boot(msg, frac, done) {
    const el = document.getElementById('boot'); if (!el) return;
    const tok = this._bootTok = (this._bootTok || 0) + 1;
    if (done) { if (!el.classList.contains('done')) requestAnimationFrame(() => requestAnimationFrame(() => { if (this._bootTok === tok) el.classList.add('done'); })); return; }
    el.classList.remove('done');
    el.querySelector('.b-msg').textContent = msg || (frac != null ? 'Loading world... ' + Math.round(Math.min(1, frac) * 100) + '%' : 'Loading engine...');
  }

  toggleFullscreen() {
    const d = document;
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else { const el = d.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: 'hide' })?.then?.(() => { navigator.keyboard?.lock?.(['Escape']).catch(() => {}); if (!this.ui.open) this.lock(); }).catch(() => {}); }
  }

  // ---------- atlas / items ----------
  rebuildAtlas() { this._extr?.clear(); this.grass?.refreshIds(); this.ambientFx?.refresh(); this.voxels?.refreshTable(); this.pointLights?.refresh(); this.world.buildTileInfo?.(); buildAtlas(this.atlasCanvas); this.atlas.needsUpdate = true; this.ui.clearIcons(); this.ui.refresh(); this.itemMeshCache = {}; }
  rebuildAtlasSoon() { clearTimeout(this._ra); this._ra = setTimeout(() => this.rebuildAtlas(), 50); }
  tileUV(t) { const c = t % COLS, r = Math.floor(t / COLS); return [c / COLS, 1 - (r + 1) / ATLAS_ROWS, (c + 1) / COLS, 1 - r / ATLAS_ROWS]; }
  itemMesh(id, stack) {
    const d = ITEMS[id];
    // a bundle shows its contents (ui.js bundleCanvas): one textured plane per contents signature
    const sig = stack && this.ui?.bundleSig?.(stack);
    if (sig) {
      const tc = (this._bundleTex ||= new Map());
      let mat = tc.get(sig);
      if (!mat) { const t = new THREE.CanvasTexture(this.ui.bundleCanvas(stack)); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; mat = new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.1, side: THREE.DoubleSide }); tc.set(sig, mat); }
      return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    }
    // glowing items (torches, lanterns, glowstone ...) light themselves: emissive with their own texture (HDR)
    const mat = d?.light ? (this._itemGlowMat ||= new THREE.MeshLambertMaterial({ map: this.atlas, emissiveMap: this.atlas, emissive: new THREE.Color(2.2, 2.2, 2.2), alphaTest: 0.1, side: THREE.DoubleSide }))
      : (this._itemMat ||= new THREE.MeshLambertMaterial({ map: this.atlas, alphaTest: 0.1, side: THREE.DoubleSide }));
    if (d?.isBlock && (d.shape === 'cube' || d.shape === 'liquid' || (d.shape === 'boxes' && !d.door && d.name !== 'torch' && d.name !== 'ladder'))) {
      const g = new THREE.BoxGeometry(1, 1, 1), uv = g.attributes.uv;
      const faces = [d.tiles.side, d.tiles.side, d.tiles.top, d.tiles.bottom, d.tiles.front, d.tiles.side];
      for (let f = 0; f < 6; f++) { const [u0, v0, u1, v1] = this.tileUV(faces[f]); for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0)); } }
      return new THREE.Mesh(g, mat);
    }
    // flat items (tools, swords, torches, sticks, food ...): an extruded voxel model of the icon (cached per tile)
    return new THREE.Mesh(this.extrudedIcon(d ? d.icon : 0), mat);
  }
  // Classic 3D item: the 16 x 16 icon as a 1/16-thick slab: a front and a back face (the icon, alpha-tested) and,
  // for every opaque texel on an edge, the side faces coloured by that texel (texture-mapped to its centre, so
  // the scene light shades them like blocks). One BufferGeometry per tile, cached; unit size, centred.
  extrudedIcon(tile) {
    const C = (this._extr ||= new Map()); let g = C.get(tile);
    if (g) return g;
    const [u0, v0, u1, v1] = this.tileUV(tile), T = 1 / 16, H = T / 2;
    const pos = [], uv = [], nor = [], idx = [];
    const quad = (a, b, c, d, n, uvs) => { const o = pos.length / 3; pos.push(...a, ...b, ...c, ...d); nor.push(...n, ...n, ...n, ...n); uv.push(...uvs); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    // front and back: the whole icon (alpha test drops the empty texels)
    quad([-0.5, -0.5, H], [0.5, -0.5, H], [0.5, 0.5, H], [-0.5, 0.5, H], [0, 0, 1], [u0, v0, u1, v0, u1, v1, u0, v1]);
    quad([0.5, -0.5, -H], [-0.5, -0.5, -H], [-0.5, 0.5, -H], [0.5, 0.5, -H], [0, 0, -1], [u1, v0, u0, v0, u0, v1, u1, v1]);
    let px = null;
    try { px = this.atlasCanvas.getContext('2d').getImageData((tile % COLS) * 16, Math.floor(tile / COLS) * 16, 16, 16).data; } catch (e) { px = null; }
    const op = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && px && px[((15 - y) * 16 + x) * 4 + 3] > 25;   // y up
    if (px) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (!op(x, y)) continue;
      const X0 = -0.5 + x * T, X1 = X0 + T, Y0 = -0.5 + y * T, Y1 = Y0 + T;
      const cu = u0 + (x + 0.5) * (u1 - u0) / 16, cvv = v0 + (y + 0.5) * (v1 - v0) / 16, c = [cu, cvv, cu, cvv, cu, cvv, cu, cvv];
      if (!op(x - 1, y)) quad([X0, Y0, -H], [X0, Y0, H], [X0, Y1, H], [X0, Y1, -H], [-1, 0, 0], c);
      if (!op(x + 1, y)) quad([X1, Y0, H], [X1, Y0, -H], [X1, Y1, -H], [X1, Y1, H], [1, 0, 0], c);
      if (!op(x, y - 1)) quad([X0, Y0, -H], [X1, Y0, -H], [X1, Y0, H], [X0, Y0, H], [0, -1, 0], c);
      if (!op(x, y + 1)) quad([X0, Y1, H], [X1, Y1, H], [X1, Y1, -H], [X0, Y1, -H], [0, 1, 0], c);
    }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeBoundingSphere(); C.set(tile, g);
    return g;
  }

  // ---------- settings ----------
  applySettings() {
    const s = this.settings;
    this.applyGraphics?.();
    this.world.rd = realRd(s.rd, this.mobile); this.camera.fov = s.fov;
    this.applyQuality();
    this.world.uniforms.fogFar.value = s.rd * 16 - 4; this.world.uniforms.fogNear.value = s.rd * 16 * 0.55;
    this.world.uniforms.vibrance.value = s.vibrance;
    this.post.look = 'cinematic'; this.post.userContrast = 1; this.post.userSaturation = 1;   // one look: no presets or user grade sliders (Leif 2026-11-29)
    this.bloom.strength = s.bloom;   // on/off: applyQuality (the effects tier can switch it off)
    this.audio.setVolume(s.vol); this.audio.setMusic(this.musicEnabled ? s.music : 0);
    // Leif 2026-11-29: "the VHS and retro look and feel and sound need to be more clear; make it very clear, I will tell
    // you when to make it less": once per save, raise both to the clear setting (Options changes after that stick)
    if (s.retroV !== 2) { s.retroV = 2; s.tape = true; s.tapeAmt = 0.85; s.oldFilm = 0.9; try { this.saveSettings?.(); } catch {} }
    this.audio.setTape?.(s.tape !== false, s.tapeAmt ?? 0.85);
    this.audio.setReverb?.(s.reverb !== false);   // Options: Big Reverb (audio.js setReverb), on by default   // Options: Tape character (audio/tape.js), on by default
    document.documentElement.style.setProperty('--gui', this.touch ? s.gui : this.ui.guiScale(s.gui));   // 0 = auto; never larger than fits
    this.sky.cloudsEnabled = !!s.clouds;
    this.camera.updateProjectionMatrix();
  }
  // Performance / Classic mode (Leif: "performance mode instead of looks mode"): Graphics Low / Performance, or
  // settings.performance. Everything extra off: no Vibrant passes, CLASSIC shader variants, plain sky, no blades,
  // few particles; and when glow is off the frame renders straight to the canvas (no composer passes at all)
  perfMode() { return false; }   // the Performance / Classic path is gone (Leif 2026-11-29: one look); kept for older callers
  // the Vibrant render path is on with Graphics: Vibrant (?vibrant=1 / =0 overrides for testing)
  vibrantOn() {
    if (this._vibQ === undefined) { let q = null; try { q = new URLSearchParams(location.search).get('vibrant'); } catch (e) { /* no location */ } this._vibQ = q; }
    if (this._vibQ === '1') return !this.vibAutoOff; if (this._vibQ === '0') return false;
    return false;   // the traced Vibrant path is off in the one look (too slow on the M1); ?vibrant=1 above still tests it
  }
  // Vibrant safety (lead.emberwild + Leif's M1 at 19 fps): if frames run over 20 ms for 2 s while the path is
  // on, or the optimizer reaches the lowest effects tier, the path turns off for the rest of the session
  // (volumetric clouds fall back to the blocky layer with it). Picking Graphics: Vibrant again clears it.
  vibrantWatch(dt) {
    if (this.vibAutoOff || !this.vibShadow?.enabled || !this.playing) { this._vibSlow = 0; return; }
    const lvl = this.perf?.adaptive?.level ?? 0, fx = this.perf?.quality?.()?.fx ?? 0;
    this._vibSlow = dt * 1000 > 20 ? (this._vibSlow || 0) + dt : Math.max(0, (this._vibSlow || 0) - dt * 0.5);
    if (this._vibSlow > 2 || fx >= 2) {
      this.vibAutoOff = true; this.vibShadow.enabled = false; this.world.uniforms.vibOn.value = 0; this.world.setVibrant?.(false); this.world.uniforms.pLightN.value = 0;
      if (this.sky?.cloudStyle === 'volumetric') this.sky.cloudStyle = 'fancy';
      console.log('EW-vibrant auto-off: frames ran long', { slowFor: +this._vibSlow.toFixed(2), level: lvl, fx });
    }
  }
  // renderer options from the settings baseline (src/settings_baseline.js v3), live on every change:
  // far view (+ range), cloud style, fog, volumetric, grass blades, fancy leaves, shadows / AO tier,
  // reflections, vignette, particles (ambience belongs to the sound side)
  applyGraphics() {
    const s = this.settings, u = this.world?.uniforms; if (!u) return;
    if (this.lod) { this.lod._urlOff ??= !this.lod.enabled; this.lod.enabled = s.farView !== false && !this.lod._urlOff; this.lod.setRange?.({ max: 1, far: 0.5, medium: 0.25, near: 0.12 }[s.farViewRange] ?? 1); }
    if (this.sky) this.sky.cloudStyle = this.vibAutoOff && s.cloudStyle === 'volumetric' ? 'fancy' : s.cloudStyle || (this.mobile ? 'fast' : 'volumetric');
    u.fogK.value = s.fog === false ? 0 : 1; u.scatterK.value = s.fog === false || s.volumetric === false ? 0 : 1;
    if (this.grass) this.grass.enabled = s.grass !== false && (this.world.uniforms.tier.value > 0.5 || !!this.mobile);   // blades off on the lowest effects tier
    this.grassField?.setTier(s.grassField ?? grassFieldDefault(!!this.mobile));   // the GPU grass field (replaces the ground tufts while on)
    this.leafField?.setTier(s.leafField ?? s.grassField ?? grassFieldDefault(!!this.mobile));   // the GPU leaf field follows the grass field unless set on its own
    u.leafFast.value = s.leaves === 'fast' ? 1 : 0;
    this.shadowTier = { high: 2, low: 1, off: 0 }[s.shadows] ?? 2;
    u.aoK.value = { high: 1, low: 0.5, off: 0 }[s.ao] ?? 1;
    u.reflOn.value = s.reflections === false ? 0 : 1;
    if (this.vibShadow) this.vibShadow.reflOn = s.reflections !== false;
    if (this.post) this.post.vignetteOn = s.vignette !== false;
    { const fk = s.oldFilm ?? FILM_DEFAULT; if (this.post) this.post.film = fk; setFilm(fk); }   // Options "Old Film" (0 = off)
    if (this.particles) this.particles.max = Math.min(this.particles.pos.length / 3, { all: 4000, some: 1500, minimal: 400 }[s.particles] ?? 4000);
    if (this.creatures) this.creatures.mesh.visible = true;
    this._perfMode = false;   // one look: no Performance path
  }
  // render scale and effect quality: the player's settings, lowered by the adaptive optimizer (src/perf.js)
  // while frames run long. Scale never drops below 0.75 of the player's own scale.
  applyQuality() {
    const s = this.settings, q = this.perf?.quality() || { scaleMul: 1, cloudScale: 0.5, cloudSteps: 28 };
    // one look (Leif 2026-11-29): the optimizer never touches the render scale or the render distance (nothing pops or
    // reloads mid-play); it steps cloud quality, then the effects tier, then the glow pass (perf.js LEVELS)
    const lvl = this.perf?.adaptOn ? (this.perf?.adaptive?.level ?? 0) : 0;
    const scale = +(s.scale * (q.scaleMul ?? 1) * PXG.K).toFixed(3);   // PXG.K: the internal pixel grid (src/pxgrid.js)
    this.world.rd = realRd(s.rd, this.mobile);
    if (this.sky) this.sky.cloudQ = Math.min(s.cloudQ ?? 2, q.cloudQ ?? 2);
    // the composer keeps its own pixel ratio (read once at construction, 1): without this the scene and post targets stayed at
    // the full canvas while the drawing buffer and the far pass were half (src/pxgrid.js), so the far composite sampled its
    // half-size image with full-size coordinates: the flat grey-blue rectangle and the streaks of Leif's 000738 (v0.53.74),
    // and the scene was drawn at 4x the pixels the grid meant to save (round 8)
    if (this.renderer.getPixelRatio() !== scale || this.composer._pixelRatio !== scale) { this.renderer.setPixelRatio(scale); this.composer.setPixelRatio?.(scale); this.resize?.(); }
    this.sky.cloudScale = q.cloudScale; this.sky.u.cloudSteps.value = q.cloudSteps;
    // effects tier (perf.js LEVELS fx): fewer god-ray taps, then no bloom; the grade never changes
    this.bloom.enabled = s.bloom > 0.01 && q.bloom !== false;
    this.world.uniforms.tier.value = Math.min(this.shadowTier ?? 2, this.mobile ? 0 : q.fx === 2 ? 0 : q.fx === 1 ? 1 : 2);   // HDR effects tier: smooth light + contact shadows, capped by Options 'Shadows'
    if (this.grass) this.grass.enabled = this.settings.grass !== false && !this._perfMode && (this.world.uniforms.tier.value > 0.5 || !!this.mobile);
    { const gt = this.settings.grassField ?? grassFieldDefault(!!this.mobile); this.grassField?.setTier(gt); } { const lt = this.settings.leafField ?? this.settings.grassField ?? grassFieldDefault(!!this.mobile); this.leafField?.setTier(lt); }   // never thinned by the optimizer (Leif 2026-11-29 loves the dense grass: it showed 'some' density whenever the adaptive ladder sat at its bottom levels on the M1)
    this.vibTier = q.vib ?? 3;   // Vibrant effects the adaptive optimizer allows: 3 all, 2 no AO / bounce, 1 shadows only, 0 off
    if (this.vibShadow) this.vibShadow.giOn = this.vibTier >= 3;
    if (this.post?.u?.rays) this.post.u.rays.value = q.rays || 12;
  }
  // desktop frame cap (mobile.js has its own governor): the setting, and at most 30 behind the title or pause menu
  frameCap() {
    const s = this.settings, cap = s.fpsCap ?? 0;
    return !this.playing || this.ui?.screen?.pause || this.ui?.screen?.titleScreen ? (cap ? Math.min(cap, 30) : 30) : cap;
  }
  saveSettings() { try { localStorage.setItem('ew-settings', JSON.stringify(this.settings)); } catch {} }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.camera.aspect = this.handCam.aspect = w / h; this.camera.updateProjectionMatrix(); this.handCam.updateProjectionMatrix();
  }

  // ---------- worlds ----------
  async showTitle() {
    this.playing = false;
    document.exitPointerLock();
    const worlds = await Save.listWorlds().catch(() => []);
    // the title is plain text buttons on a plain background (Leif 2026-11-30): nothing loads or draws behind it; Start
    // begins loading the world (the loading line shows its progress), then play
    this.ui.title(worlds, w => { if (this.meta && this.meta.name === w.name && this.playing) { this.ui.close(); this.ui.hud.style.display = ''; this.lock(); } else this.startWorld(w); });
    // warm GPU shader programs asynchronously on driver threads while the player is on the title screen
    if (!this._warmed && !this._warmStarted) setTimeout(() => { if (!this._warmed && !this._warmStarted && !this.playing) warmShadersAsync(this); }, 80);
  }
  async startWorld(w, behindTitle) {
    bootMark('start');
    if (!behindTitle) this.boot('Loading world...');   // Start pressed: the plain loading line until the ground is in (tickFrozen)
    if (!this.gfx) this.audio.start();
    bootMark('audio');
    const [worldsList] = await Promise.all([Save.listWorlds(), ensureMobArt()]);
    const existing = worldsList.find(x => x.name === w.name);
    bootMark('list');
    if (w.isNew && existing) { w.name += ' ' + ((Math.random() * 1000) | 0); }
    this.meta = w.isNew ? { name: w.name, seed: w.seed, mode: w.mode, created: Date.now(), cheats: !!w.cheats, siteRules: w.siteRules ?? SITE_RULES_NOW } : existing;
    migrateCheats(this.meta, w.isNew);   // Allow Cheats (src/cheats.js): older worlds get it on
    if (this.reseedNext && !w.isNew && this.meta) {
      // every item stored in chests, kilns and other containers rides along and waits in chests beside the new spawn
      this.reseedNext = false;
      const stash = [...(this.meta.stash || [])];
      // only containers that are truly the player's: ones they placed (a player edit at that spot, or flagged mine);
      // loot chests they merely opened in ruins and villages stay behind with the old world
      const edits = await Save.loadChunks(this.meta.name).catch(() => new Map());
      const mine = (k, be) => {
        if (be?.mine) return true;
        const m = /^(-?\d+):(-?\d+),(-?\d+),(-?\d+)$/.exec(k); if (!m) return false;
        const [x, y, z] = [+m[2], +m[3], +m[4]], sec = edits.get(m[1] + '|' + (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4));
        return !!sec?.has((x & 15) + ((z & 15) << 4) + ((y & 15) << 8));
      };
      for (const [k, be] of Object.entries(this.meta.be || {})) if (mine(k, be)) for (const it of [...(be.items || []), ...(be.slots || [])]) if (it && it.id) stash.push(it);
      Object.assign(this.meta, { seed: String((Math.random() * 2 ** 31) | 0), genVersion: -1, siteRules: SITE_RULES_NOW, worldSpawn: null, stash, be: {} });
      // a fresh world: drop every stored record of the old one (edits and pinned full sections), so nothing of the
      // old terrain is pasted into the new seed; the old world stays recoverable from the server backups
      await Save.clearChunks(this.meta.name).catch(() => {});
    }
    this.seed = seedFromString(String(this.meta.seed));
    SITE_RULES.v = this.meta.siteRules || 0;   // R112: only worlds made since choose village sites the new way
    for (const wk of this.world.workers || []) wk.postMessage({ t: 'rules', siteRules: SITE_RULES.v });
    this.gen = new WorldGen(this.seed);
    bootMark('gen');
    this.entities.clear();
    // imported worlds (src/mcimport): edits, block entities inside imported columns survive generator bumps
    const imp = this.meta.imported, impCols = [0, 1, 2].map(d => { const s = new Set(), a = imp?.cols?.[d] || []; for (let i = 0; i + 1 < a.length; i += 2) s.add(a[i] + ',' + a[i + 1]); return s; });
    const inImported = (d, cx, cz) => !!imp && impCols[d]?.has(cx + ',' + cz);
    // edits and stored full sections load together (two IndexedDB reads in parallel, not one after the other)
    [this.world.modified, this.world.pinned] = w.isNew ? [new Map(), new Map()] : await Promise.all([Save.loadChunks(this.meta.name, imp ? inImported : null), Save.loadFull(this.meta.name).catch(() => new Map())]);
    this.world.pinWant.clear(); this.world.pinNew.clear();
    if (imp) this.gen.setImported?.(importSource(imp));   // worldgen blends its terrain into the imported edge (src/plan2d/imported.js)
    bootMark('saves');
    this.world.init(this.seed, [...this.modBlocks.values()], imp ? { world: this.meta.name, cols: imp.cols, edges: imp.edges || [] } : null);
    if (this.world._initMsg) this.world._initMsg.siteRules = SITE_RULES.v;   // a restarted worker gets them too
    bootMark('worldInit');
    const profP = this.myProfile();   // never awaited before the world starts (a slow link must not delay the first frame)
    this.player = new Player(this);
    this.player.mode = this.meta.mode;
    this.adv = new Advancements(this);
    this.blockEntities = new Map(Object.entries(this.meta.be || {}));
    for (const be of this.blockEntities.values()) this.migrateBE(be);   // old enchantment keys are translated on load
    this.time = this.meta.time ?? 1000; this.ticks = this.meta.ticks ?? 0;
    this.enchantSeed = this.meta.enchantSeed ?? (this.seed & 0xffff);
    this.dawnRestored = !!this.meta.dawnRestored;
    this.flags = this.meta.flags || {};
    let dim = 0;
    const genVersion = WGNS.GEN_VERSION ?? 2;
    // Terrain from an older generator is dropped; the player (inventory, armour, XP, mode) and progress are kept.
    const regen = !w.isNew && this.meta.player && (this.meta.genVersion ?? 2) !== genVersion;
    if (regen && this.meta.genVersion === -1) this.world.modified = new Map();
    // what dropped containers held waits in chests beside the new spawn (never lost); see placeStash
    const stashBE = (keep) => { const st = this.meta.stash || (this.meta.stash = []); for (const [k, be] of this.blockEntities) if (!keep(k)) for (const it of [...(be.items || []), ...(be.slots || [])]) if (it && it.id) st.push(it); };
    if (regen && imp) {
      // keep what lies inside imported columns (the classic world itself is not regenerated)
      const keepKey = (k) => { const [d, rest] = k.split('|'); const [cx, , cz] = (rest || '').split(',').map(Number); return inImported(+d, cx, cz); };
      this.world.modified = new Map([...this.world.modified].filter(([k]) => keepKey(k)));
      const keepBE = (k) => { const [d, xyz] = k.split(':'); const [x, , z] = (xyz || '').split(',').map(Number); return inImported(+d, Math.floor(x / 16), Math.floor(z / 16)); };
      stashBE(keepBE);
      this.blockEntities = new Map([...this.blockEntities].filter(([k]) => { const [d, xyz] = k.split(':'); const [x, , z] = (xyz || '').split(',').map(Number); return inImported(+d, Math.floor(x / 16), Math.floor(z / 16)); }));
      this.meta.player.spawn = null;
    } else if (regen) {
      stashBE(() => false);
      this.world.modified = new Map(); this.blockEntities = new Map(); this.flags = {};
      this.meta.player.spawn = null;
    }
    this.worldSpawn = this.meta.worldSpawn && !regen ? this.meta.worldSpawn : this.gen.spawnPoint(0);
    if (this.meta.player) {
      this.player.load(this.meta.player); dim = regen ? 0 : this.meta.dim || 0;
      if (this.meta.adv) this.adv.load(this.meta.adv); else { this.adv.fromStory(this.meta.story); this.adv.load(this.adv.s); }
      for (const id of this.meta.story?.crafted || []) this.player.known.add(id);
      if (regen) { this.player.pos.set(...this.worldSpawn); this.player.prev.copy(this.player.pos); }
    } else { this.adv.load(null); this.player.pos.set(...this.worldSpawn); this.player.prev.copy(this.player.pos); this.player.yaw = Math.PI; }
    {   // the profile lands when the server answers; the world starts now
      const meta = this.meta, name = Profile.currentName(); this.profileName = null;
      profP.then(prof => { if (this.meta === meta && Profile.currentName() === name && this.player) this.applyProfile(prof); }).catch(() => {});
    }
    this.meta.genVersion = genVersion; this.meta.worldSpawn = this.worldSpawn;
    this.sched = []; if (!regen) for (const [d, x, y, z, k] of this.meta.sched || []) this.schedule(x, y, z, d, k);
    for (const s of this.systems) if (s.load) try { s.load(this.meta.systems?.[s.name]); } catch (e) { console.error(e); }
    try { sessionStorage.setItem('ew-last-world', this.meta.name); } catch {}
    // the player's places keep their terrain: spawn, bed/home, every chest/container
    if (this.worldSpawn) this.world.pinAround(this.worldSpawn[0], this.worldSpawn[1], this.worldSpawn[2], 0);
    if (this.player.spawn?.bed) this.world.pinAround(...this.player.spawn.bed, 0);
    for (const k of this.blockEntities.keys()) { const [d, xyz] = k.split(':'); const [x, y, z] = (xyz || '').split(',').map(Number); if (Number.isFinite(x)) this.world.pinAround(x, y, z, +d); }
    this.world.setDim(dim);
    if (!w.isNew) setTimeout(() => this.checkBackup(), 15000);
    this.player.frozen = true;
    if (!behindTitle) { this.ui.close(); this.ui.hud.style.display = ''; }
    this.playing = true;
    this.ui.refresh(); this.ui.needMigrate = true;   // one-family bundles, stack sizes: tidied once the ground is loaded (ui.js migrateInventory)
    if (!behindTitle && !this.gfx) this.lock();
    this.saveTimer = 0;
  }
  async saveWorld(sliced = false) {
    if (!this.meta || this.gfx) return;   // graphics-only mode writes nothing
    // the autosave (sliced: src/saveslice.js) writes a piece per tick; every other save is whole, at once, and cancels a running one
    if (sliced) { if (this._sv || this._svStarting) return; this._svStarting = true; try { if (await startSlicedSave(this)) return; } catch (e) { console.error('sliced save', e); } finally { this._svStarting = false; } }
    this._sv?.cancel();
    // (round 6) each system's save() is timed into the budget report as save.<name> (main.save reached 173-181 ms on the M1)
    const BG = this.budget, sv = (s) => { const t0 = performance.now(), v = s.save(); BG?.rec('save.' + s.name, performance.now() - t0, true); return v; };
    Object.assign(this.meta, { played: Date.now(), time: this.time, ticks: this.ticks, player: this.player.serialize(), adv: this.adv.s, systems: Object.fromEntries(this.systems.filter(s => s.save).map(s => [s.name, sv(s)])), sched: this.sched.map(e => [e[0] - this.schedNow(), e[1], e[2], e[3], e[4]]),
      dim: this.world.dim, be: Object.fromEntries(this.blockEntities), enchantSeed: this.enchantSeed, dawnRestored: this.dawnRestored, flags: this.flags, mode: this.player.mode });
    let t1 = performance.now(); const put = Save.saveWorld(this.meta); BG?.rec('save.meta', performance.now() - t1, true);
    await put;
    t1 = performance.now(); const ch = Save.saveChunks(this.meta.name, this.world.modified); BG?.rec('save.chunks', performance.now() - t1, true);
    await ch;
    // terrain register: full sections around the player's places (world.js pinAround), and the server copy
    if (this.world.pinNew?.size) { const only = new Set(this.world.pinNew); this.world.pinNew.clear(); await Save.saveFull(this.meta.name, this.world.pinned, only).catch(e => { console.error('saveFull', e); for (const k of only) this.world.pinNew.add(k); }); }
    this.world.serverBackup?.(this.meta);
    this.saveProfile();
    this.saveDirty = false;
  }
  async quitToTitle() { try { sessionStorage.removeItem('ew-last-world'); } catch {} await this.saveWorld(); this.ui.close(); this.entities.clear(); this.world.setDim(0); this.meta = null; this.showTitle(); }

  // ---------- input ----------
  lock() { if (this.touch) return; if (this.playing && !this.ui.open && !this.ui.chatOpen) try { this.renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); } catch {} }
  get locked() { return document.pointerLockElement === this.renderer.domElement || !!this.touch?.active || !!this.pad?.active; }   // pad: parity gamepad
  bindInput() {
    const c = this.renderer.domElement;
    c.addEventListener('mousedown', (e) => {
      if (!this.gfx) this.audio.start();
      if (!this.playing) return;
      if (!this.locked) { if (!this.ui.open) this.lock(); return; }
      if (e.button === 0) { this.mouse.left = true; this.attackOrMine(true); }
      if (e.button === 2) { this.mouse.right = true; this.use(true); }
      if (e.button === 1) this.pickBlock();
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.mouse.left = false; this.mining = null; }
      if (e.button === 2) { this.mouse.right = false; if (this.bowPull > 0) this.releaseBow(); this.eating = 0; this.useHeld = false; }
    });
    c.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked && this.playing && !this.ui.open && !this.ui.chatOpen) this.ui.pause();
      this.mouse.left = this.mouse.right = false;
    });
    addEventListener('mousemove', (e) => {
      if (!this.locked || this.player.dead) return;
      const s = 0.0022 * this.settings.sens;
      this.player.yaw -= e.movementX * s; this.player.pitch -= e.movementY * s;
      this.player.pitch = Math.max(-Math.PI / 2 + 0.001, Math.min(Math.PI / 2 - 0.001, this.player.pitch));
    });
    // classic: wheel down = next slot to the right, wrapping; sideways scrolls (deltaY 0) do nothing
    addEventListener('wheel', (e) => {
      if (!this.locked || !e.deltaY) return;
      // a container in hand: the wheel picks the thing inside it to use (Leif: "scroll through the books in the book
      // bundle"); sneaking switches hotbar slots as usual
      const h = this.player.held(); if (h && Array.isArray(h.items) && h.items.length > 1 && !this.player.sneak && !this.keys.ShiftLeft && this.ui.wheelHeld?.(e.deltaY)) return;
      this.player.sel = (this.player.sel + (e.deltaY > 0 ? 1 : 8)) % 9; this.ui.refresh();
    });
    addEventListener('keydown', (e) => {
      if (this.ui.chatOpen) return;
      const k = e.code;
      // Report (src/shots.js): Ctrl+B or Ctrl+Shift+B on Mac and PC, anywhere in the game (the Area panel stays plain B)
      if (k === 'KeyB' && e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); if (this.ui.screen?.el?.querySelector?.('.ew-report')) this.ui.close(); else (this.shots ? Promise.resolve(this.shots) : this.ensureShots()).then(s => s?.openReport()); return; }
      if (['F1', 'F3', 'F5', 'F11', 'Tab', 'Slash'].includes(k)) e.preventDefault();
      if (!this.playing) { if (k === 'Escape' && this.ui.open) this.ui.escape(); return; }   // title: Esc closes its Worlds pop, steps back from Options
      if (k === 'Escape') { if (this.ui.open) this.ui.escape(); return; }   // one step back (options -> pause), else close
      if (k === 'KeyE' && !this.player.dead) {
        if (this.ui.open && !this.ui.screen.pause && !this.ui.screen.dark) this.ui.close();
        else if (!this.ui.open && !HOOKS.inventory.some(h => h(this) === true)) this.ui.inventory();   // riding a horse: its own screen (src/pets)
        return;
      }
      if (this.ui.open) return;
      if (k === 'KeyW' && !e.repeat) { const t = performance.now(); if (t - (this.lastW || 0) < 280) this.keys.sprint2 = true; this.lastW = t; }
      if (k === 'Space' && !e.repeat && this.player.mode === 'creative') { const t = performance.now(); if (t - (this.lastSpace || 0) < 280) { this.player.flying = !this.player.flying; this.player.vel.y = 0; } this.lastSpace = t; }
      this.keys[k] = true;
      if (k.startsWith('Digit')) { const n = +k.slice(5); if (n >= 1 && n <= 9) { this.player.sel = n - 1; this.ui.refresh(); } }
      if (k === 'KeyQ') this.dropHeld(e.ctrlKey);
      if (k === 'KeyF') { const p = this.player; [p.inv[p.sel], p.offhand[0]] = [p.offhand[0], p.inv[p.sel]]; this.ui.refresh(); this.audio.play('click'); }
      if (k === 'KeyT' || k === 'Enter') { e.preventDefault(); this.ui.openChat(); }
      if (k === 'Slash') { this.ui.openChat('/'); }
      if (k === 'F3') this.ui.setDebug(!this.ui.debugOn);
      if (k === 'F8') { e.preventDefault(); (this.shots ? Promise.resolve(this.shots) : this.ensureShots()).then(s => s?.request('f8', null, true)); this.ui.chat('Screenshot sent to the builders', 'sys'); }
      if (k === 'F11') { e.preventDefault(); this.toggleFullscreen(); }
      if (k === 'KeyL') this.ui.advancementsScreen();
      if (k === 'KeyB') this.ui.toggleArea?.();   // the Area panel: numbers for this spot
      if (k === 'F1') document.body.classList.toggle('nohud');
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; if (e.code === 'KeyW') this.keys.sprint2 = false; });
    addEventListener('beforeunload', () => { if (this.playing) this.saveWorld(); });
  }
  input() {
    if (this.forceInput) return Object.assign({ forward: 0, strafe: 0, jump: false, sneak: false, sprint: false }, this.forceInput, { hitWall: this._hitWall });
    const k = this.keys, on = this.locked && !this.ui.open && !this.player.dead;
    const o = {
      forward: on ? (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) : 0, strafe: on ? (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) : 0,
      jump: on && !!k.Space, sneak: on && !!(k.ShiftLeft || k.ShiftRight), sprint: on && !!(k.ControlLeft || k.sprint2), hitWall: this._hitWall,
    };
    const t = this.touch ? this.touch.merge(o, on) : o;   // mobile hook: joystick + buttons
    return this.pad ? this.pad.merge(t, on) : t;   // gamepad (src/systems/parity/gamepad.js)
  }

  // ---------- frame / tick ----------
  frame(t) {
    requestAnimationFrame(t2 => this.frame(t2));
    if (this.glLost) return;   // the GPU context is gone until 'webglcontextrestored' (constructor)
    if (!this.playing && this.ui?.screen?.titleScreen) return;   // the title draws no world behind it (Leif 2026-11-30: "no image, just the UI")
    // the sim clock advances on every vsync, rendered or not (ticks are 50 ms of game time each)
    const rawDt = Math.max(0, (t - (this.lastSim ?? t)) / 1000), simDt = Math.min(0.25, rawDt); this.lastSim = t;
    if (this.playing) this.acc += simDt;
    // growth's world clock (src/growth.js): a frame of 0.25-1 s still owes its world time (longer: a pause / hidden tab)
    if (this.playing && rawDt > 0.25 && rawDt <= 1) this.lostTicks = (this.lostTicks || 0) + (rawDt - 0.25) / 0.05;
    // frame cap: skip this vsync's render, and use the idle vsync for at most one pending tick, so the sim's
    // work is spread across vsyncs instead of piling up in the rendered frame
    if (this.pacer) {
      this.pacer.setCap(this.frameCap()); this.perf?.adaptive.setBudget(this.pacer.budget);
      if (!this.pacer.tick(t)) {
        const a = performance.now();
        this.world.pump(this.player.frozen ? 14 : 4);
        if (this.playing) this.runTicks(1, 10);
        this.drainIdle(6 - (performance.now() - a));
        this.perf?.offFrame(performance.now() - a);
        return;
      }
    }
    let dt = (t - this.last) / 1000; this.last = t;
    if (dt > 0.25) dt = 0.25;
    this.fps = this.fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    this.perf?.begin();
    this.world.pump(this.player.frozen ? 14 : 4);
    this.perf?.lap('pump');
    if (this.playing) this.runTicks(3, 8);
    this.perf?.lap('tick');
    this.render(dt, renderAlphaClock(this));   // (round 6) src/ticker.js: smooth at any frame rate
    this.perf?.lap('render');
    // spare time in this frame (under ~10 ms of work so far) goes to queued idle work
    if (this.idleQ?.size && this.perf) { const used = performance.now() - this.perf.start; if (used < 10) this.drainIdle(Math.min(3, 10 - used)); this.perf.lap('idle'); }
    this.perf?.end(dt * 1000);
  }
  // tick timing for the perf samples and spike tracker (tickBy): adds the ms since t0 under name, returns now
  tb(name, t0) { const t = performance.now(), TB = this.tickBy ||= { n: 0 }; TB['main.' + name] = (TB['main.' + name] || 0) + t - t0; this.budget?.rec('main.' + name, t - t0); return t; }
  // Idle work queue for anything that need not happen in this frame (rebuilding a field, planning a structure,
  // refreshing records, painting a tooltip): game.idle(fn, key) queues fn once per key; queued work runs in
  // the spare time of rendered frames (at most ~3 ms), on vsyncs the frame cap skips (~6 ms) and when the
  // browser is idle. Each task should be small; split big jobs into steps that re-queue themselves.
  idle(fn, key) {
    const q = (this.idleQ ||= new Map());
    q.set(key ?? Symbol(), fn);
    if (!this._idleCb && typeof requestIdleCallback === 'function') this._idleCb = requestIdleCallback((d) => { this._idleCb = null; this.drainIdle(Math.max(1, d.timeRemaining() - 1)); });
  }
  drainIdle(ms) {
    const q = this.idleQ; if (!q?.size || !(ms > 0)) return 0;
    const t0 = performance.now(); let n = 0;
    for (const [k, fn] of q) {
      q.delete(k); n++;
      const t1 = performance.now();
      try { fn(this); } catch (e) { console.error(e); }
      // each task's time into the budget report by its key's family (idle.audio-ir, idle.realm-seat ...; round 4: 126-214 ms
      // 'idle' frames on debian had no name)
      this.budget?.rec('idle.' + (typeof k === 'string' ? k.replace(/[:-][^:-]*\d[^:-]*$/, '').replace(/:.*$/, '') : 'anon'), performance.now() - t1, true);
      if (performance.now() - t0 >= ms) break;
    }
    if (q.size && !this._idleCb && typeof requestIdleCallback === 'function') this._idleCb = requestIdleCallback((d) => { this._idleCb = null; this.drainIdle(Math.max(1, d.timeRemaining() - 1)); });
    return n;
  }
  // Run pending 50 ms ticks: always one when due, more only while this frame has spent under budgetMs on
  // ticks (a slow tick no longer makes a 2-3 tick frame). A backlog past 3 ticks is dropped: under heavy load
  // the world runs a little slow instead of stuttering to catch up.
  // (round 6) the backlog the world drops still moves the player: src/ticker.js (frame-rate independent movement)
  runTicks(max, budgetMs) { return runTicksClock(this, max, budgetMs); }
  // the player's own 50 ms step for a world tick that was dropped (src/ticker.js): input and player physics only
  playerStep() {
    const p = this.player;
    if (!p || p.frozen || p.dead || this.ui.screen?.titleScreen) return;
    const t0 = performance.now(), inp = this.input();
    p.tick(inp); this._hitWall = inp.hitWall;
    this.tb('player', t0);
  }
  tick() {
    const p = this.player, w = this.world;
    this.ticks++;
    // tick:other in the perf samples was the untimed paths below (the frozen wait, the shader warm-up on arrival, the
    // title screen, the void hold): each now has its own 'main.<name>' bucket (performance owner 2026-11-29)
    // graphics-only mode (src/gfx.js): the camera is placed once, then only the world streams (no physics, mobs, systems)
    if (this.gfx && !this.gfx.posed) { this.gfx.posed = true; this.gfx.pose(parseCam(new URLSearchParams(location.search).get('cam'))); this.gfx.mark('posed'); }
    if (p.frozen) { this.tickFrozen(p, w); return; }
    if (this.gfx) { if (this.gfx.marks.playable == null) this.gfx.mark('playable'); const t0 = performance.now(); w.update(p.pos.x, p.pos.z); this.tb('gfx', t0); return; }
    if (this.ui.screen?.titleScreen) { const t0 = performance.now(); w.update(p.pos.x, p.pos.z); this.tb('title', t0); return; }   // the world waits behind the name
    this.tickPlay(p, w);
  }
  tickFrozen(p, w) {
    let tq = performance.now();
    (this.tickBy ||= { n: 0 }).n++;   // a frozen tick is a tick: the perf sample's per-tick average counts it (main.frozen and the one-off
    // main.warmup at boot read as 5-40 ms 'every tick' when divided by the play ticks alone; performance round 3)
    {
      // wait for the 5x5 chunks around the player, then let go; the rest keeps streaming in while you play
      const cx = Math.floor(p.pos.x / 16), cz = Math.floor(p.pos.z / 16);
      let have = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (w.chunks.has(w.key(cx + dx, cz + dz))) have++;
      const behind = this.ui.screen?.titleScreen;
      // after the first boot nothing ever waits behind a loading screen (Leif 2026-11-29 ~22:20: "never have the
      // fullscreen 'shaping the world' popup; it must be fast and seamless and never stop movement or gameplay"): a
      // teleport, respawn, portal or fast travel lets go at once. The far view shows the place at once, physics treats
      // unloaded cells as the generator's ground (physics.js), and an arrival that needs real blocks (a surface drop, a
      // portal platform) stands on the generator's height now and is settled when its ground lands (tickPlay)
      if (this._playedOnce && !behind) {
        const pend = !!(this.arrival || this.surfaceDrop);
        if (pend) { try { const s = this.gen?.lodSample?.(w.dim, Math.floor(p.pos.x), Math.floor(p.pos.z)); if (this.surfaceDrop && s && s.h > -1e8 && w.dim === 0) { p.pos.y = Math.max(s.h, 62) + 1.01; p.prev.copy(p.pos); } } catch {} }
        p.frozen = false; p.vel.set(0, 0, 0); this.boot('', 1, true);
        if (have >= 9 && w.loadedAt(p.pos.x, p.pos.z, p.pos.y)) this.onArrive(); else if (pend) this._arrivePending = true;
        w.update(p.pos.x, p.pos.z); this.tb('arrive', tq); return;
      }
      if (!behind) this.boot('', have / 9);
      // the ground under you and the ring around it is enough; the rest streams in while you move
      // the 3 x 3 columns are enough (the section at the eye may be air nobody asked for: a spawn or a shot high in the
      // air hung at 'shaping the world... 90%'); unloaded cells are the generator's ground in physics.js
      if (have >= 9) {
        tq = this.tb('frozen', tq); this.gfx?.mark('ground');
        if (!this._warmed) { this._warmed = true; try { warmShaders(this); } catch (e) { console.warn('EW-warmup', e); } tq = this.tb('warmup', tq); this.gfx?.mark('warmed'); }   // first-use shader stalls happen here, not in play
        p.frozen = false; this._playedOnce = true; bootMark('playable'); this.boot('', 1, true); this.onArrive(); tq = this.tb('arrive', tq);
      }
      w.update(p.pos.x, p.pos.z);
      this.tb('frozen', tq);
    }
  }
  tickPlay(p, w) {
    // hard guarantee (Leif 2026-11-29): never walk, fall or fly into ground that is not there yet. When the section
    // around the player has not landed for 0.4 s (streaming fell behind), hold them in place behind the loading veil
    // until the ring around them is in (the frozen path above lets go again, as at world start)
    // (r5) no hold any more: unloaded cells are the generator's ground in physics.js, so the player never falls through
    // and is never stopped; the count stays as a measure of how often streaming fell behind the player
    if (p.mode !== 'spectator' && !w.loadedAt(p.pos.x, p.pos.z, p.pos.y)) {
      const now = performance.now(); this._voidT ||= now;
      if (now - this._voidT > 400) { this._voidT = 0; this.stats_voidHolds = (this.stats_voidHolds || 0) + 1; }
    } else this._voidT = 0;
    // an arrival that needed real ground (tickFrozen) settles once the 3 x 3 around the player is in
    if (this._arrivePending && w.loadedAt(p.pos.x, p.pos.z, p.pos.y)) {
      const cx = Math.floor(p.pos.x / 16), cz = Math.floor(p.pos.z / 16); let have = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (w.chunks.has(w.key(cx + dx, cz + dz))) have++;
      if (have >= 9) { this._arrivePending = false; this.onArrive(); }
    }
    this.time = (this.time + 1) % 24000;
    this.budget ||= new Budget();     // the tick's non-rendering budget (src/budget.js): every step below is timed into it
    let tq = performance.now();
    const inp = this.input();
    p.tick(inp); this._hitWall = inp.hitWall;
    tq = this.tb('player', tq);
    w.update(p.pos.x, p.pos.z);
    tq = this.tb('world.update', tq);
    { const t0 = performance.now(); this.entities.tick(); const TB = this.tickBy ||= { n: 0 }, d = performance.now() - t0; TB.entities = (TB.entities || 0) + d; TB.n++; this.budget.rec('entities', d); }
    tq = performance.now();
    if (this.mouse.left && this.locked) this.attackOrMine(false);
    if (this.mouse.right && this.locked) this.use(false);
    if (this.useCd > 0) this.useCd--;
    if (this.swing > 0) this.swing--;
    // attack cooldown: ticks since the last swing; switching the held item starts it again
    this.atkT = (this.atkT ?? 100) + 1;
    { const hk = p.sel + ':' + (p.held()?.id ?? 0); if (hk !== this.atkHeld) { if (this.atkHeld !== undefined) this.atkT = 0; this.atkHeld = hk; } }
    if (this.mineDelay > 0) this.mineDelay--;
    if (this.ticks % 5 === 0) this._hbSnap = p.inv.slice(0, 9).map(st => st?.n || 0);   // for the pickup pop
    this.cooldownGlyph();
    this.tickEating();
    if (this.bowPull > 0) this.bowPull++;
    tq = this.tb('input', tq);
    this.growthTick();   // the world clock growth and scheduled ticks run on (src/growth.js)
    this.tickBlockEntities();
    tq = this.tb('blockEntities', tq);
    this.randomTicks();
    tq = this.tb('randomTicks', tq);
    this.tickFalling();
    this.tickPortal();
    for (const f of this.mods.hooks.tick) try { f(this); } catch (e) { console.error(e); }
    tq = this.tb('mods+falling', tq);
    if (this.ui.screen?.tick) this.ui.screen.tick();
    if (this.ticks % 4 === 0) this.ui.hudTick();
    tq = this.tb('ui', tq);
    if (w.dim === 2 && this.ticks % 20 === 0) this.checkBoss();
    if (this.ticks % 20 === 0) this.adv.tick();
    if (this.ticks % 40 === 7) this.tickCages();
    tq = this.tb('adv+cages', tq);
    { const t0 = performance.now(); this.tickSchedule(); const TB = this.tickBy ||= { n: 0 }; TB.schedule = (TB.schedule || 0) + performance.now() - t0; TB.queued = this.sched.length; }
    { const TB = this.tickBy ||= { n: 0 }; this.budget.begin(); for (const s of this.systems) if (s.tick) { const t0 = performance.now(); try { s.tick(this); } catch (e) { console.error(e); } const d = performance.now() - t0; TB[s.name] = (TB[s.name] || 0) + d; this.budget.rec(s.name, d); } this.budget.run(); }   // tickBy: ms per system (perf samples)
    tq = performance.now();
    if (this.ticks % 80 === 3) this.tickBeacons();
    this.tickTraps();
    tq = this.tb('beacons+traps', tq);
    if (++this.saveTimer > 600 && this.saveDirty !== false) { this.saveTimer = 0; this.saveWorld(true); }
    if (this.ticks % 1200 === 0) this.snapshot('minute');
    tq = this.tb('save', tq);
    const mood = w.dim === 1 ? 'ember' : w.dim === 2 ? 'void' : p.pos.y < 90 && !w.skyExposed(p.pos.x, p.pos.y + 1.6, p.pos.z) ? 'cave' : this.daylight > 0.5 ? 'day' : 'night';
    // music is off until it is good enough (Leif 2026-11-26: "the music just ruins the experience")
    if (this.musicEnabled) this.audio.tickMusic(0.05, mood);
    this.tb('music', tq);
  }

  render(dt, alpha) {
    const p = this.player, cam = this.camera;
    const ip = (this._ip ||= new THREE.Vector3()).lerpVectors(p.prev, p.pos, Math.min(1, alpha));
    const walk = p.stepPhase !== undefined ? (p.prevStep ?? p.stepPhase) + (p.stepPhase - (p.prevStep ?? p.stepPhase)) * alpha : p.prevWalk + (p.walkDist - p.prevWalk) * alpha;   // the bob dips on every footstep (player.stepPhase: one per stride)
    cam.position.set(ip.x, ip.y + p.eye, ip.z);
    let bobX = 0, bobY = 0;
    // subtle bob (Leif: the old bob was annoying)
    if (this.settings.bob && p.onGround && !p.flying) { const sp = Math.min(1, Math.hypot(p.vel.x, p.vel.z) * 7); bobX = Math.sin(walk * Math.PI) * 0.018 * sp * (this.settings.bobAmt ?? 1); bobY = -Math.abs(Math.cos(walk * Math.PI)) * 0.028 * sp * (this.settings.bobAmt ?? 1); }
    cam.position.y += bobY;
    cam.rotation.set(0, 0, 0); cam.rotation.order = 'YXZ'; cam.rotation.y = p.yaw; cam.rotation.x = p.pitch; cam.rotation.z = bobX * 0.12;
    if (p.hurtTime > 0 && this.settings.bob !== false) { const k = p.hurtTime / 10, t = performance.now() * 0.06; cam.rotation.z += Math.sin(t) * 0.035 * k; cam.position.x += Math.sin(t * 1.7) * 0.025 * k; cam.position.y += Math.cos(t * 1.3) * 0.02 * k; }   // a brief shake when hurt
    if (this.fear?.shake > 0.01 && this.settings.bob !== false) { const k = Math.min(1, this.fear.shake), t = performance.now() * 0.011; cam.rotation.z += Math.sin(t * 2.3) * 0.006 * k; cam.position.x += Math.sin(t * 1.9) * 0.012 * k; cam.position.y += Math.sin(t * 3.1) * 0.008 * k; }   // fear: a slow tremble when monsters are near in the dark (src/magic/dread.js)
    if (this.quake > 0.004) {   // the ground shaking under something heavy close by (a bellward's footfall or slam: src/mobs/art/species/golem.js)
      if (this.settings.bob !== false) { const k = Math.min(1, this.quake), t = performance.now() * 0.045; cam.rotation.x += Math.sin(t * 2.7) * 0.007 * k; cam.rotation.z += Math.sin(t * 1.9) * 0.005 * k; cam.position.y += Math.sin(t * 3.3) * 0.035 * k; cam.position.x += Math.sin(t * 2.3) * 0.012 * k; }
      this.quake *= Math.exp(-dt * 10);
    }
    cam.translateX(bobX);
    { const k = this._vaultK = p.vaultCam?.(alpha) || 0; if (k) { cam.position.y -= 0.16 * k; cam.rotation.x -= 0.14 * k; cam.rotation.z += 0.03 * k; } }   // the vault's pull-up (player.js VAULT): a dip and a glance down at the fence
    const fovT = this.settings.fov * (p.sprint ? 1.12 : 1) * (this.bowPull ? 1 - Math.min(1, this.bowPull / 20) * 0.15 : 1) * (this.zoomMul || 1);   // zoomMul: spyglass, gliding (parity)
    cam.fov += (fovT - cam.fov) * Math.min(1, dt * 10); cam.updateProjectionMatrix();
    const skyTime = (this.time + (this.playing && !this.paused ? Math.min(1, Math.max(0, alpha || 0)) : 0)) % 24000;
    const L = this.sky.update(skyTime, this.world.dim, cam, this.dawnRestored);
    this.sky.feed(this.world.uniforms);   // key light, dome colours (HDR)
    this.daylight = L.daylight;
    const u = this.world.uniforms;
    u.time.value = performance.now() / 1000;
    const dreadNow = Math.min(1, Math.max(p.dread || 0, this.fear?.level || 0));
    this.world.flickField?.update(u.time.value, cam.position.x, cam.position.z, dreadNow);   // the light grid's flicker (flicker.js; deepens under dread)
    u.daylight.value = Math.max(L.daylight, p.fx.nightSight());
    u.skyLight.value.copy(L.skyLight).multiplyScalar(this.dawnRestored ? 1.04 : 1);
    u.ambient.value.copy(L.ambient);
    const under = p.headInWater, lava = BLOCKS[this.world.get(cam.position.x, cam.position.y, cam.position.z)]?.fluid === 'lava';
    if (under) { const wf = this.sky.waterFog(L.daylight, this.world.skyLightAt(cam.position.x, cam.position.y, cam.position.z)); u.fogColor.value.copy(wf.col); u.fogNear.value = wf.near; u.fogFar.value = wf.far; const su = this.sky.u; su.top.value.copy(wf.col); su.horizon.value.copy(wf.col); su.sunCol.value.setRGB(0, 0, 0); this.sky.starU.fade.value = 0; this.sky.sun.visible = this.sky.moon.visible = this.sky.sunGlow.visible = false; }   // the sky through water is the water itself   // biome water colour, 20-30 blocks clear by day (sky.js waterFog)
    else if (lava) { u.fogColor.value.setRGB(0.9, 0.3, 0.05); u.fogNear.value = 0; u.fogFar.value = 3; }
    u.fogSky.value = under || lava || this.world.dim !== 0 ? 0 : 1;   // open-air fog = the sky gradient (world.js)
    if (under || lava) {} else { u.fogColor.value.copy(L.fog); u.fogNear.value = this.world.dim === 1 ? 20 : (this.settings.rd || this.world.rd) * 16 * 0.55; u.fogFar.value = this.world.dim === 1 ? Math.min(90, (this.settings.rd || this.world.rd) * 16) : (this.settings.rd || this.world.rd) * 16 - 4; }
    if (u.uw) u.uw.value += ((under ? 1 : 0) - u.uw.value) * Math.min(1, dt * 8);
    const sight = p.fx.sightMul();   // blindness and gloom pull the fog in
    if (this.sky.clouds) this.sky.clouds.visible = this.sky.u.cloudOn.value > 0.5 && !under && !lava && sight >= 1 && this.settings.cloudStyle !== 'volumetric';   // volumetric: the raymarched layer replaces the boxes
    if (this.sky.clouds2) this.sky.clouds2.visible = this.sky.clouds.visible && this.settings.cloudStyle !== 'fast';
    if (this.sky.farClouds) { this.sky.farClouds[0].visible = this.sky.clouds.visible; this.sky.farClouds[1].visible = this.sky.clouds2.visible; }   // the deck continues to the horizon   // Options: fast clouds = the low layer only   // no sky layer through water, lava or blindness
    this.perf?.lap('sky');
    this.lod.update(!under && !lava && sight >= 1); // LOD hook: moves fog/camera far out to the LOD range in the overworld
    this.perf?.lap('lod');   // the far view alone; the rest of this block is 'vox' (point lights, voxel volume) and 'fields' (grass, leaves, halos)
    if (sight < 1) { u.fogSky.value = 0; u.fogNear.value *= sight; u.fogFar.value = Math.max(4, u.fogFar.value * sight); u.fogColor.value.multiplyScalar(0.15); }
    const pf = this.perf;
    let st = pf ? performance.now() : 0;
    this.post.update(cam, this.sky.u.sunDir.value, L.daylight, this.world.dim, under, cam.aspect, this.sky.u.sunCol.value, this.sky._air?.name);
    this.sky.adapt(this.world, cam, dt);                                  // eye adaptation (exposure)
    if (pf) { const t1 = performance.now(); pf.sub('vox', 'post', t1 - st); st = t1; }
    try { this.ambientFx?.update(dt); } catch (e) { /* never break a frame */ }
    if (pf) { const t1 = performance.now(); pf.sub('vox', 'ambFx', t1 - st); st = t1; }
    try { this.rain?.update(dt); } catch (e) { /* never break a frame */ }
    { // ground wetness: builds over ~a minute of local rain, dries over a few minutes after
      const r = this.world.dim === 0 ? (this.sky?.localRain ?? 0) : 0, wv = u.wet.value;
      u.wet.value = Math.max(0, Math.min(1, wv + (r > 0.1 ? dt / 60 * Math.min(1, r * 1.5) : -dt / 200))); }
    if (pf) { const t1 = performance.now(); pf.sub('vox', 'rain', t1 - st); st = t1; }
    // the light scan runs in every path: the halos need it (render/vibrant/halos.js); the traced lights read it only with
    // Vibrant on (pLightN below; 0 otherwise)
    this.pointLights?.update();
    if (pf) { const t1 = performance.now(); pf.sub('vox', 'lights', t1 - st); st = t1; }
    if (this.vibShadow) {   // Vibrant: keep the voxel volume filled around you, shadows on
      const on = this.vibShadow.enabled = this.vibrantOn() && (this.vibTier ?? 3) > 0;
      u.vibOn.value = on ? 1 : 0;
      this.world.setVibrant?.(on);
      this.vibrantWatch(dt);
      // water / ice reflections in the one look (water builder): the voxel volume also stays filled (fewer slots a frame)
      // while reflections are on, so water mirrors shores, trees and houses as voxels without the Vibrant passes
      const vr = !on && u.reflOn.value > 0.5 && this.world.dim === 0;
      if (u.voxOn) u.voxOn.value = on || vr ? 1 : 0;
      // round 15 (his M1 rows: 'vox' 4-11 ms a frame while moving, 3 section refills a frame of 4096 cells + two 3D uploads
      // each, for reflections of water that was often not on screen): 3 refills a frame only while water was drawn within
      // the last second (world.waterSeenT, the water material's onBeforeRender), else 1 keeps the volume warm; skip the
      // GI emission volume upload (etex) when Vibrant GI is off (50% fewer Metal 3D texture uploads)
      if (vr) { const ws = this.world.waterSeenT && performance.now() - this.world.waterSeenT < 1000; this.voxels.update(this.mobile ? (ws ? 2 : 1) : (ws ? 3 : 1), false); u.volMin.value.copy(this.voxels.min); }
      if (on) { this.voxels.update(this.mobile ? 3 : 6, true); u.volMin.value.copy(this.voxels.min); u.pLightN.value = Math.min(this.pointLights.n, this.vibTier >= 3 ? 32 : this.vibTier >= 2 ? 12 : 0); u.giOn.value = this.vibTier >= 3 ? 1 : 0; this.probes.on = this.vibTier >= 2; u.probeOn.value = this.probes.on ? 1 : 0; } else { u.pLightN.value = 0; u.probeOn.value = 0; }
    }
    if (pf) { pf.sub('vox', 'vol', performance.now() - st); }
    this.perf?.lap('vox');
    if (pf) st = performance.now();
    this.halos?.update(dt, this.bloom?.enabled !== false);   // a halo is part of the glow: off with it
    if (this.grass) { this.grass.update(dt); u.windDir.value.copy(this.grass.u.windDir.value); u.windStr.value = this.grass.u.windStr.value; u.grassR.value = this.grass.mesh.visible && !under ? this.grass.R : 0; }
    if (pf) { const t1 = performance.now(); pf.sub('fld', 'halos', t1 - st); st = t1; }
    this.grassField?.update(dt);
    if (pf) { const t1 = performance.now(); pf.sub('fld', 'grass', t1 - st); st = t1; }
    this.leafField?.update(dt);
    if (pf) { pf.sub('fld', 'leaf', performance.now() - st); }
    u.toneInline.value = this.post.pass.enabled ? 0 : 1;                  // phones without the grade: shaders finish the frame
    this.renderer.toneMappingExposure = u.exposure.value;
    { // open-sky light level and colour (the terrain's top-face light), see post.js
      // HDR: the hemisphere carries the sky ambient (radiance), the directional light the sun / moon from its
      // real direction; entities then scale by their own spot (litAt / openLight, entities.js)
      this.lightG = openLight(this.world);
      this.hemi.color.copy(u.skyLight.value).add(u.ambient.value); this.hemi.groundColor.copy(this.hemi.color).multiplyScalar(0.45); this.hemi.intensity = Math.PI;
      this.sunLight.color.copy(u.keyRad.value); this.sunLight.intensity = Math.PI; this.sunLight.position.copy(u.keyDir.value);
    }
    this.scene.background = null;
    // built-in materials (mobs, items, decor) fog like the terrain: the same colour and distances
    { const f = this.scene.fog || (this.scene.fog = new THREE.Fog(0xffffff, 80, 128)); f.color.copy(u.fogColor.value); f.near = u.fogNear.value; f.far = Math.max(u.fogNear.value + 1, u.fogFar.value); }
    // a torch (or anything glowing) in either hand lights the space around you
    if (u.heldLight) {
      const h0 = p.held(), h1 = p.offhand?.[0], lv = Math.max((h0 && BLOCKS[h0.id]?.light) || 0, (h1 && BLOCKS[h1.id]?.light) || 0);
      // the held flame flickers like a placed one (flicker.js noise, its own seed): the brightness breathes and the
      // light point sways a few centimetres with the flame, smoothly (no 10 Hz jumps), so traced shadows move softly
      const hd = BLOCKS[(h0 && BLOCKS[h0.id]?.light) ? h0.id : h1?.id], tk = flickerKind(hd), tf = u.time.value;
      const ff = dreadFlicker(tk, 0x51ed270b, tf, dreadNow), jx = (flicker(FK.FIRE, 0x2c1b3c6d, tf) - 1) * 0.4, jz = (flicker(FK.FIRE, 0x297a2d39, tf) - 1) * 0.4;
      u.heldLight.value.set(ip.x + jx, ip.y + 1.2 + Math.abs(jx) * 0.5, ip.z + jz, lv ? lv * 0.75 : 0);
      const hc = lightColor(hd || BLOCKS[0]), dc = dreadColorShift(dreadNow, ff), fp = Math.pow(ff, 1 / 2.2);   // the shaders decode the perceptual colour (2.2)
      u.heldLightColor?.value.setRGB(hc[0] * dc[0] * fp, hc[1] * dc[1] * fp, hc[2] * dc[2] * fp);   // light.js: a torch ~1900 K amber, a lantern ~2500 K, soul fire cyan; cools slightly when guttering under dread
    }
    this.perf?.lap('fields');
    if (pf) st = performance.now();
    this.entities.render(alpha, u.time.value);
    if (pf) { const t1 = performance.now(); pf.sub('ent', 'core', t1 - st); st = t1; }
    for (const h of HOOKS.render) try { h(this, dt, alpha); } catch (e) { console.error(e); }   // parity: vehicles, thrown things
    if (pf) { pf.sub('ent', 'hooks', performance.now() - st); }
    this.perf?.lap('ents');
    this.particles.update(dt);
    this.updateSelection();
    this.updateHand(dt);
    this.perf?.lap('fx');
    if (pf) st = performance.now();
    this.sky.renderClouds(this.renderer, cam);
    if (pf) { const t1 = performance.now(); pf.sub('ren', 'clouds', t1 - st); st = t1; }
    // the hand is a pass inside the composer (after the scene, before glow and grade): rendering it straight to
    // the screen after the grade cost a full framebuffer reload on tiled GPUs (5.5 ms on Leif's M1), and it now
    // gets the same HDR grade as the world
    if (this.handPass) this.handPass.enabled = false;
    this.handRoot.visible = !this.gfx && (!this.ui.open || !this.ui.screen?.titleScreen);   // no hand in graphics-only mode
    this.world.cull?.();   // visibility with this frame's camera (a section change re-floods before the draw)
    if (pf) { const t1 = performance.now(); pf.sub('ren', 'cull', t1 - st); st = t1; }
    try { this.lod?.renderFar?.(this.renderer, cam); } catch (e) { console.error('far pass', e); }   // the far view as pixel art, into its own low-res target (lod.js)
    if (pf) { const t1 = performance.now(); pf.sub('ren', 'far', t1 - st); st = t1; }
    try { this.handPx?.before(this.renderer, cam); } catch (e) { console.error('hand pass', e); }   // the hand as pixel art, into its own low-res target (handpx.js)
    if (pf) { const t1 = performance.now(); pf.sub('ren', 'hand', t1 - st); st = t1; }
    try { this.composer.render(); }   // one look: always the HDR composer (glow + AgX grade); phones without the grade pass tonemap inline
    catch (e) { if (!this.fillMissingUniforms(e)) throw e; }
    finally { this.handPx?.after(cam); }
    if (pf) { const t1 = performance.now(); pf.sub('ren', 'comp', t1 - st); st = t1; }
    try { this.shots?.afterRender(); } catch {}   // same task as the draw: the drawing buffer still holds this frame (src/shots.js)
    if (pf) { pf.sub('ren', 'shots', performance.now() - st); }
  }
  // A material uniform entry left undefined (`{ k: wu.k }` after k was renamed) throws inside three's upload on every frame and the
  // world never draws (v0.53.35 and v0.53.38 shipped that way while builders edited shared shader chunks). Give each
  // missing uniform a neutral value once, report which, and keep drawing.
  fillMissingUniforms(e) {
    if (!/needsUpdate/.test(e?.message || '')) return false;
    const fixed = [];
    this.scene.traverse((o) => { for (const m of [].concat(o.material || [])) {
      if (!m.uniforms) continue;
      const prog = this.renderer.properties.get(m)?.currentProgram; if (!prog) continue;
      for (const u of prog.getUniforms().seq) if (u.id in m.uniforms && m.uniforms[u.id] === undefined) { m.uniforms[u.id] = { value: this.world?.uniforms?.[u.id]?.value ?? null }; fixed.push(u.id); }
    } });
    for (const p of this.composer?.passes || []) { const m = p.material || p.fsQuad?.material; if (!m?.uniforms) continue;
      const prog = this.renderer.properties.get(m)?.currentProgram; if (!prog) continue;
      for (const u of prog.getUniforms().seq) if (u.id in m.uniforms && m.uniforms[u.id] === undefined) { m.uniforms[u.id] = { value: null }; fixed.push(u.id); } }
    if (!fixed.length) return false;
    console.error('missing shader uniforms filled: ' + [...new Set(fixed)].join(', '));
    return true;
  }

  // ---------- selection / cracks / hand ----------
  buildSelection() {
    this.sel = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6 }));
    this.scene.add(this.sel);
    this.crackTex = [];
    for (let s = 0; s < 10; s++) {
      const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d');
      let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
      g.fillStyle = `rgba(0,0,0,${(0.04 + s * 0.012).toFixed(3)})`; g.fillRect(0, 0, 16, 16);   // the face darkens a little as it breaks
      g.fillStyle = 'rgba(0,0,0,0.82)';
      for (let k = 0; k < (s + 1) * 6; k++) { let x = 8, y = 8; const a = rnd() * 6.28; for (let j = 0; j < 2 + s * 0.6; j++) { x += Math.cos(a + rnd() - 0.5) * 1.3; y += Math.sin(a + rnd() - 0.5) * 1.3; g.fillRect(x | 0, y | 0, 1, 1); } }
      const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; this.crackTex.push(t);
    }
    this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.004, 1.004, 1.004), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, fog: false }));
    this.crack.visible = false; this.scene.add(this.crack);
  }
  target() {
    const cam = this.camera, dir = this.touch?.aimDir() || new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);   // mobile hook: aim under finger
    const reach = this.player.mode === 'creative' ? 5 : 4.5;
    const hit = raycast(this.world, cam.position, dir, reach, (d) => !d.liquid);
    let ent = null, et = hit ? hit.t : reach;
    for (const e of this.entities.list) {
      if (e.dead) continue;
      const hw = e.w / 2, r = rayAABB(cam.position, dir, [e.pos.x - hw, e.pos.y, e.pos.z - hw], [e.pos.x + hw, e.pos.y + e.h, e.pos.z + hw]);
      if (r && r.t < et && r.t < (this.player.mode === 'creative' ? 5 : 3)) { et = r.t; ent = e; }   // classic entity reach: 3 survival, 5 creative
    }
    return { hit: ent ? null : hit, ent, dir };
  }
  updateSelection() {
    if (!this.playing || this.player.dead) { this.sel.visible = false; this.crack.visible = false; return; }
    const { hit } = this.target();
    this.curTarget = hit;
    if (!hit) { this.sel.visible = false; this.crack.visible = false; return; }
    const boxes = pickBoxes(hit.def);
    let lo = [16, 16, 16], hi = [0, 0, 0];
    for (const b of boxes) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], b[a]); hi[a] = Math.max(hi[a], b[a + 3]); }
    const sx = (hi[0] - lo[0]) / 16, sy = (hi[1] - lo[1]) / 16, sz = (hi[2] - lo[2]) / 16;
    this.sel.visible = true;
    this.sel.scale.set(sx + 0.004, sy + 0.004, sz + 0.004);
    this.sel.position.set(hit.x + (lo[0] + hi[0]) / 32, hit.y + (lo[1] + hi[1]) / 32, hit.z + (lo[2] + hi[2]) / 32);
    const m = this.mining;
    if (m && m.x === hit.x && m.y === hit.y && m.z === hit.z && m.progress > 0) {
      this.crack.visible = true; this.crack.position.copy(this.sel.position); this.crack.scale.set(sx, sy, sz);
      this.crack.material.map = this.crackTex[Math.min(9, Math.floor(m.progress * 10))]; this.crack.material.needsUpdate = true;
    } else this.crack.visible = false;
  }
  updateHand(dt) {
    const p = this.player, s0 = p.held(), s = s0?.items ? (this.ui.nextOf?.(s0)?.item || s0) : s0;   // a container in hand shows its next thing
    const key = s ? s.id + (s.ench ? 'e' : '') + (s.items ? this.ui.bundleSig?.(s) || '' : '') + (s0?.items ? ':' + (this.ui.selIndex?.(s0) ?? '') + (s.name || '') : '') : 'hand';
    if (key !== this.handKey) {
      this.handKey = key;
      this.hand.clear();
      // the classic first-person hand (src/fphand.js): the player's blocky arm when empty, the item alone when held
      const fp = (this.fpHand ||= new FirstPersonHand(_mobArt?.playerArm?.(0) || null));
      let it = null, g = 'empty';
      if (s) { it = this.itemMesh(s.id, s); g = itemKind(ITEMS[s.id], it.geometry.type === 'BoxGeometry'); }
      fp.setItem(it, g, s && ITEMS[s.id], this);
      this.hand.add(fp.root);
      this.equip = 1;
    }
    const oh = p.offhand?.[0], okey = oh ? 'o' + oh.id : '';
    if (okey !== this.offKey) {
      this.offKey = okey;
      if (this.offMesh) this.handRoot.remove(this.offMesh);
      this.offMesh = null;
      if (oh) { const om = this.itemMesh(oh.id); const isCube = om.geometry.type === 'BoxGeometry'; om.scale.setScalar(isCube ? 0.28 : 0.55); om.position.set(-0.5, -0.38, -0.7); om.rotation.set(0, isCube ? Math.PI / 4 : Math.PI / 2 - 0.3, isCube ? 0 : -Math.PI / 8); this.handRoot.add(om); this.offMesh = om; heldFlame(om, ITEMS[oh.id], this); }
    }
    if (this.offMesh) this.offMesh.position.y = -0.38 + (this.settings.bob ? Math.abs(Math.sin(p.walkDist * Math.PI)) * 0.02 : 0);
    if (!this.fpHand || !this.hand.children[0]) return;
    this.equip = Math.max(0, (this.equip || 0) - dt * 5);
    const walk = this.settings.bob ? Math.sin(p.walkDist * Math.PI) * 0.02 : 0, tt = performance.now() / 1000;
    const ed = this.eating > 0 ? ITEMS[(this.eatFrom ? (this.ui.nextOf?.(this.eatFrom)?.item || this.eatFrom) : s0)?.id] : null;
    this.fpHand.update({ dt, t: tt, swing: this.swing, eating: this.eating, eatMax: ed?.eatTicks ?? 32, bow: this.bowPull, yaw: p.yaw, pitch: p.pitch, walkX: walk, walkY: Math.abs(walk), equip: Math.max(this.equip, (this._vaultK || 0) * 0.35) });   // vaulting: the hand drops to push off the fence
    const c = this.world.uniforms.daylight.value;
    // the hand, particles and held item take the light where you stand (dark at night, warm near torches)
    // (Lambert divides by pi: ambient 0.72 + key 0.34 x cos gives top 1.0, front 0.86, side 0.72 at full light)
    // the hand and held item take the light the terrain gets at your eye: the light field (sky, block light warm)
    // plus the torch you hold (the terrain's dynamic held light), never below a readable floor (exposure-relative,
    // classic: items stay readable); a glowing held item lights itself (emissive, itemMesh)
    const wu = this.world.uniforms, L = this.world.brightnessAt ? lightRGBAt(this.world, p.pos.x, p.pos.y + 1.5, p.pos.z, this._handL ||= [0, 0, 0]) : [1, 1, 1];
    if (wu.heldLight && wu.heldLight.value.w > 0) { const hc = wu.heldLightColor.value; L[0] += 2.6 * Math.pow(hc.r, 2.2); L[1] += 2.6 * Math.pow(hc.g, 2.2); L[2] += 2.6 * Math.pow(hc.b, 2.2); }   // hc is perceptual (light.js)
    const uwF = 0.5 * (wu.uw?.value || 0), floor = 0.08 / Math.max(0.05, wu.exposure.value);   // was 0.35: a held apple glowed in the dark (Leif 2026-11-29 175204-736); classic items still read at light 0
    const hl = (this._handC ||= new THREE.Color()).setRGB(Math.max(L[0] + uwF, floor), Math.max(L[1] + uwF, floor), Math.max(L[2] + uwF, floor));
    const bright = (hl.r + hl.g + hl.b) / 3;
    // the scene lights carry open-sky light (hemi + sun); the hand's colour scales by its own light over that, per
    // channel (warm by your torch, dark in a cave); its materials depth-test among themselves in the nearest 1% of
    // the depth range (fphand.js fpDepth): always over the world, an item's own faces in order
    const G = Math.max(0.02, this.lightG || openLight(this.world));
    this.handRoot.traverse(o => {
      if (!o.isMesh) return;
      const m0 = o.material;
      if (!m0.userData.handOwn) {
        const mm = m0.clone(); mm.userData = { handOwn: true, base: (m0.color || new THREE.Color(1, 1, 1)).clone() };
        fpDepth(mm); o.material = mm; o.renderOrder = 1000; o.frustumCulled = false;
      }
      const b = o.material.userData.base; o.material.color?.setRGB(b.r * hl.r / G, b.g * hl.g / G, b.b * hl.b / G);
    });
    this.particles.u.light.value = bright * 0.92;
  }

  // ---------- interaction ----------
  // attack cooldown glyph under the crosshair (no text): a small blade over a filling bar, gone when charged
  cooldownGlyph() {
    if (typeof document === 'undefined') return;
    let g = this._cdGlyph;
    if (!g) {
      const ch = document.querySelector('.crosshair'); if (!ch) return;
      g = this._cdGlyph = document.createElement('div');
      g.className = 'atk-cd';
      g.style.cssText = 'position:absolute;left:50%;top:calc(50% + var(--gui, 2) * 8px);transform:translateX(-50%);width:calc(var(--gui, 2) * 9px);pointer-events:none;mix-blend-mode:difference;display:none';
      g.innerHTML = '<div style="margin:0 auto;width:calc(var(--gui, 2) * 1px);height:calc(var(--gui, 2) * 4px);background:#fff;box-shadow:0 calc(var(--gui, 2) * 1px) 0 calc(var(--gui, 2) * 0.5px) #fff"></div>'
        + '<div style="margin-top:calc(var(--gui, 2) * 2px);height:calc(var(--gui, 2) * 1px);background:rgba(255,255,255,.35)"><div class="atk-cd-fill" style="height:100%;width:0;background:#fff"></div></div>';
      ch.parentNode.insertBefore(g, ch.nextSibling);
      this._cdFill = g.querySelector('.atk-cd-fill');
    }
    const d = statDef(this.player.held());
    const c = BAL.attackCharge(this.atkT ?? 100, BAL.attackSpeedOf(d));
    const show = c < 1 && !this.ui.open && !this.player.dead;
    if (show !== this._cdShown) { g.style.display = show ? 'block' : 'none'; this._cdShown = show; }
    if (show) this._cdFill.style.width = (c * 100).toFixed(0) + '%';
  }
  attackOrMine(click) {
    const p = this.player;
    if (p.dead || this.ui.open) return;
    if (click) for (const h of HOOKS.click) if (h(this, 'attack') === true) return;   // carts, boats (parity)
    const { hit, ent } = this.target();
    if (ent) {
      if (click) {
        this.swing = 6;
        const s = p.held(), d = s && statDef(s);   // material stats on top of the classic tier
        if (d?.onHitEntity && d.onHitEntity({ game: this, ent, stack: s }) === false) return;
        // classic attack cooldown: the hit lands with the charge built up since the last swing
        const charge = BAL.attackCharge(this.atkT ?? 100, BAL.attackSpeedOf(d));
        this.atkT = 0;
        const bonus = damageBonus(s, ent.def);
        let dmg = BAL.chargedDamage(BAL.attackDamageOf(d) + p.fx.damageAdd(BAL.attackDamageOf(d)), charge, bonus) * MW.combatMul(s);   // deep props + rune-woven enchant (src/magic/wire.js)
        const crit = BAL.canCrit({ charge, onGround: p.onGround, falling: p.vel.y < 0, inWater: p.inWater, climbing: !!p.climbing, sprinting: p.sprint, flying: p.flying });
        if (crit) { dmg *= BAL.CRIT_MUL; this.audio.play('crit'); this.particles.crit(ent.pos.x, ent.pos.y + ent.h * 0.8, ent.pos.z); }
        this.lootBonus = s?.ench?.spoils || 0;
        const sprintHit = p.sprint && charge > BAL.CHARGE_FULL;
        if (this.entities.damage(ent, dmg, p.pos, BAL.KNOCKBACK.base, s?.ench?.flamebrand ? 80 * s.ench.flamebrand : 0)) {
          for (const f of HOOKS.melee || []) f(this, ent, s, dmg);   // the weapon's own touch: cold slows, warm sets alight (src/magic/provenance.js)
          // classic: a sprint hit / Knockback adds 0.5 a level along your facing, then you slow to 60% and stop sprinting
          { const lv = (sprintHit ? 1 : 0) + (s?.ench?.thrust || 0); if (lv > 0 && knockExtra(ent, p.yaw, lv, resistOf(ent.def))) { p.vel.x *= KNOCK.attackerSlow; p.vel.z *= KNOCK.attackerSlow; p.sprint = false; } }
          { const dx = ent.pos.x - p.pos.x, dz = ent.pos.z - p.pos.z, l = Math.hypot(dx, dz) || 1; this.particles.knock?.(ent.pos.x, ent.pos.y + ent.h * 0.6, ent.pos.z, dx / l, dz / l); }
          // a charged, grounded, walking sword swing sweeps the mobs beside the target (Wide Arc adds a share of the hit)
          if (BAL.canSweep({ tool: d?.tool, charge, onGround: p.onGround, sprinting: p.sprint, crit }) && (this.particles.sweep?.(p.pos.x, p.pos.y + p.eye * 0.75, p.pos.z, p.yaw), true)) for (const o of this.entities.list) {
            if (o === ent || o.dead || o.tamed || o.def?.ethereal || o.pos.distanceTo(p.pos) > BAL.SWEEP.playerReach) continue;
            if (Math.hypot(o.pos.x - ent.pos.x, o.pos.z - ent.pos.z) < BAL.SWEEP.radius + (o.w + ent.w) / 2 && Math.abs(o.pos.y - ent.pos.y) < 0.25 + ent.h) this.entities.damage(o, BAL.sweepDamage(dmg, sweepShare(s)), p.pos, BAL.SWEEP.knock);
          }
          if (s) p.tried?.hit.add(s.id);
          p.damageHeld(BAL.hitWear(d?.tool)); p.exhaustion += 0.1; if (sprintHit) p.sprint = false;
        }
      }
      return;
    }
    if (!hit) { if (click) { this.swing = 6; this.atkT = 0; } this.mining = null; return; }   // a swing at the air resets the cooldown too
    if (p.mode === 'creative') {
      if (click || !this.mining || this.mining.cd-- <= 0) { this.breakBlock(hit.x, hit.y, hit.z, false); this.mining = { x: hit.x, y: hit.y, z: hit.z, cd: 5, progress: 0 }; this.swing = 6; }
      return;
    }
    if (this.mineDelay > 0) return;   // classic: a short pause after each broken block
    const m = this.mining;
    if (!m || m.x !== hit.x || m.y !== hit.y || m.z !== hit.z) this.mining = { x: hit.x, y: hit.y, z: hit.z, progress: 0, t: 0 };
    const mm = this.mining;
    const { ticks } = this.breakInfo(hit.def);
    if (!isFinite(ticks)) return;
    mm.progress += 1 / ticks; mm.t++;
    if (mm.t % 4 === 1) { this.audio.dig(hit.def.sound); this.swing = 6; this.particles.chips(hit.x, hit.y, hit.z, hit.def.tiles[hit.n[1] > 0 ? 'top' : hit.n[1] < 0 ? 'bottom' : 'side'], COLS, 2, hit.n);
      if (ITEMS[this.player.held()?.id]?.tool === 'pickaxe' && /stone|metal/.test(hit.def.sound || '') && Math.random() < 0.5) this.particles.sparks?.(hit.x + 0.5 + hit.n[0] * 0.52, hit.y + 0.5 + hit.n[1] * 0.52, hit.z + 0.5 + hit.n[2] * 0.52, hit.n, 3); }
    if (mm.progress >= 1) { this.breakBlock(hit.x, hit.y, hit.z, true); this.mining = null; this.mineDelay = BAL.BREAK_DELAY; }
  }
  breakInfo(def) {
    // classic break time and harvest rule; numbers and the formula live in src/balance.js
    const p = this.player, s = p.held(), t = s && statDef(s);   // material mining speed on top of the classic tier
    if (def.hardness < 0) return { ticks: Infinity, harvest: false };
    if (def.hardness === 0) return { ticks: 1, harvest: true };
    const speed = BAL.toolSpeedFor(def, t), harvest = BAL.canHarvest(def, t);
    const ticks = BAL.breakTicks({ hardness: def.hardness, speed, harvest, efficiency: s?.ench?.swiftdig || 0, digMul: p.fx.digMul(),
      headInWater: p.headInWater, aqua: waterDigMul(p.armor[0]) > 1, airborne: !p.onGround && !p.flying });
    return { ticks, harvest };
  }
  breakBlock(x, y, z, survival) {
    const w = this.world, id = w.get(x, y, z); if (id <= 0) return;
    const def = BLOCKS[id];
    for (const f of this.mods.hooks.break) if (f(x, y, z, id) === false) return;
    if (def.onBreak?.({ x, y, z, game: this }) === false) return;
    this.particles.chips(x, y, z, def.tiles.side, COLS, 30);   // more chips, from the block's own texture
    if (/grass|gravel|sand|dirt|snow|cloth|wool|leaves/.test(def.sound || '')) this.particles.puff?.(x, y, z, def.tiles.side, COLS);
    this.audio.brk(def.sound);
    const edits = [[x, y, z, 0]];
    if (def.door) edits.push([x, y + (def.door.up ? -1 : 1), z, 0]);
    if (def.bed) { const o = this.bedOther(x, y, z, def); if (o) edits.push([o[0], o[1], o[2], 0]); }
    if (def.tall) { const oy = def.tall === 'bottom' ? y + 1 : y - 1, o = BLOCKS[this.world.get(x, oy, z)]; if (o?.tall && o.tall !== def.tall) edits.push([x, oy, z, 0]); }   // two-block plants go together
    // things that need support above
    for (let yy = y + 1; yy < y + 4; yy++) {
      const ab = BLOCKS[w.get(x, yy, z)] || BLOCKS[0];
      if (ab.shape === 'cross' || ab.name === 'torch' || ab.name === 'cactus' || ab.crop !== undefined || ab.name === 'reeds' || (ab.door && !ab.door.up && !def.door)) {
        edits.push([x, yy, z, 0]);
        if (survival && ab.drop) this.entities.dropItem(ab.drop, 1, x + 0.5, yy + 0.5, z + 0.5);
        if (ab.name !== 'cactus' && ab.name !== 'reeds') break;
      } else break;
    }
    const was = def.liquid ? 0 : id;
    let dropExtra; for (const f of HOOKS.blockDrop) { dropExtra = f(this, x, y, z, id); if (dropExtra) break; }   // the block's own essence (src/magic/aura.js)
    w.setMany(edits, { player: true });   // a player edit: its re-mesh jumps the queue (world.js setMany)
    // liquids flow into the hole on their own (fluids.js, through neighbour updates)
    const key = this.beKey(x, y, z), be = this.blockEntities.get(key);
    if (be?.pair) unlinkChest(this.chestWorld(), x, y, z);   // the other half of a double stays, single, with its own things
    if (be) { for (const s of be.items || be.slots || []) if (s) this.dropStack(s, x + 0.5, y + 0.5, z + 0.5); if (be.xp >= 1) spawnXp(this, x + 0.5, y + 0.5, z + 0.5, Math.floor(be.xp)); this.blockEntities.delete(key); }
    if (survival && this.player.mode !== 'creative') {
      const { harvest } = this.breakInfo(def);
      if (this.player.held()) this.player.tried?.dig.add(this.player.held().id);
      { const w = BAL.breakWear(ITEMS[this.player.held()?.id]?.tool, def.hardness); if (w) this.player.damageHeld(w); } this.player.exhaustion += 0.005;
      if (harvest) {
        let drop = def.drop, n = def.dropN ? def.dropN[0] + Math.floor(Math.random() * (def.dropN[1] - def.dropN[0] + 1)) : 1;
        if (def.dropChance !== undefined && Math.random() > def.dropChance) drop = 0;
        const bounty = this.player.held()?.ench?.bounty;
        // classic ore table (balance.js): raw metal, gems and dusts with their counts and Fortune (Bounty) rule
        const ore = BAL.oreDrop(def.name, bounty || 0);
        if (ore && B[ore.name] !== undefined) { drop = B[ore.name]; n = ore.n; }
        else if (bounty && def.xp) n *= 1 + Math.floor(Math.random() * (bounty + 1));
        if (def.name === 'gravel' && Math.random() < 0.12) drop = B.flint;
        // shears take the plant itself; by hand plants give their usual chance drops
        const shears = this.player.held()?.id === B.shears;
        if (shears && (def.shearDrop !== undefined || def.shearDrops)) {
          for (const [di, lo, hi, ch] of def.shearDrops || [[def.shearDrop, 1, 1, 1]]) if (di && Math.random() < (ch ?? 1)) this.entities.dropItem(di, lo + Math.floor(Math.random() * ((hi ?? lo) - lo + 1)), x + 0.5, y + 0.4, z + 0.5);
          drop = 0;
        } else
        // multi-drop blocks (compound plant cells, flora leaves: sapling/sticks/apples rolled separately)
        if (def.drops && !(this.player.held()?.ench?.gentlehand)) {
          for (const [di0, lo, hi, ch] of def.drops) { const di = typeof di0 === 'function' ? di0() : di0; if (di && Math.random() < ch) { const k = lo + Math.floor(Math.random() * (hi - lo + 1)); if (k > 0) this.entities.dropItem(di, k, x + 0.5, y + 0.4, z + 0.5); } }
          drop = 0;
        } else if (def.name.includes('leaves')) { if (Math.random() < 0.06) drop = def.saplingDrop ?? B.oak_sapling; else if (def.name === 'oak_leaves' && Math.random() < 0.02) drop = B.apple; }
        // Gentlehand: a block that drops something else (ore, glass, leaves, stone) drops itself, and gives no XP
        const gentle = (def.drop !== id || (ore && B[ore.name] !== undefined)) && !def.door && def.crop === undefined && !def.store && id !== B.kiln_lit ? gentleDrop(this.player.held(), def) : null;
        if (gentle) { drop = gentle; n = 1; }
        if (drop) this.popDrops(drop, n, x, y, z, dropExtra);
        if (!gentle) {   // classic ore XP as real orbs at the block (iron, gold and copper pay in the kiln instead)
          const xp = ore ? BAL.oreXp(def.name) : def.xp ? def.xp + Math.floor(Math.random() * 2) : 0;
          if (xp > 0) spawnXp(this, x + 0.5, y + 0.5, z + 0.5, xp);
        }
      }
    }
    this.events.emit('mine', was, x, y, z);
  }
  // a broken block's drop pops out of it with a little hop: one entity per item for small counts, so an ore
  // bursts into pieces (they merge into one stack once they settle), whole stacks for big counts
  popDrops(id, n, x, y, z, extra) {
    const P = BAL.DROP_POP, E = this.entities, pieces = n <= 9 ? n : 1;
    for (let k = 0; k < pieces; k++) {
      const c = pieces === 1 ? n : 1;
      E.dropItem(id, c, x + 0.5 + (Math.random() - 0.5) * 2 * P.spread, y + 0.5 + (Math.random() - 0.5) * 2 * P.spread, z + 0.5 + (Math.random() - 0.5) * 2 * P.spread, extra ? JSON.parse(JSON.stringify(extra)) : undefined);
      const d = E.drops[E.drops.length - 1];
      if (d?.id === id) d.vel.set((Math.random() - 0.5) * 2 * P.vx, P.vy + Math.random() * 0.05, (Math.random() - 0.5) * 2 * P.vx);
    }
  }
  dropStack(s, x, y, z) {
    const p = this.player;
    const thrown = x === undefined, d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    if (thrown) { x = p.pos.x + d.x * 0.3; y = p.pos.y + 1.32; z = p.pos.z + d.z * 0.3; }
    const { id, n, ...extra } = s;   // enchantments, damage, potion kind, trims, names all travel with the drop
    this.entities.dropItem(id, n, x, y, z, Object.keys(extra).length ? extra : null);
    if (thrown) this.throwLast(d);
  }
  throwLast(d) {
    const dr = this.entities.drops[this.entities.drops.length - 1]; if (!dr) return;
    const a = Math.random() * Math.PI * 2, f = Math.random() * 0.02;
    dr.vel.set(d.x * 0.3 + Math.cos(a) * f, d.y * 0.3 + 0.1, d.z * 0.3 + Math.sin(a) * f);
    dr.delay = 40;
  }
  dropHeld(all) {
    const p = this.player, s = p.held(); if (!s) return;
    const n = all ? s.n : 1;
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const { id, n: _n, ...extra } = tailCopy(s, n);   // the top n items, each with its own essence
    this.entities.dropItem(id, n, p.pos.x + d.x * 0.5, p.pos.y + 1.3, p.pos.z + d.z * 0.5, Object.keys(extra).length ? extra : null);
    this.throwLast(d);
    s.n -= n; if (!s.n) p.inv[p.sel] = null;
    this.ui.refresh();
  }
  pickBlock() {
    const { hit } = this.target(); if (!hit) return;
    let id = hit.def.orientBase ?? hit.id;   // facing and pillar variants pick their base block
    if (hit.def.bed) id = hit.def.bedSet ? hit.def.drop : B.bed; if (hit.def.door) id = hit.def.drop ?? B.oak_door; if (hit.def.stairs) id = 100 + hit.def.stairs.mat * 4; if (id === B.kiln_lit) id = B.kiln;
    this.ui.pickBlock(id);   // hotbar slot that has it, else swap in from the main inventory, else (creative) a new one
  }
  facing() { const fx = -Math.sin(this.player.yaw), fz = -Math.cos(this.player.yaw); return { fx, fz, xMajor: Math.abs(fx) > Math.abs(fz) }; }

  use(click, inner = false) {
    const p = this.player;
    if (p.dead || this.ui.open) return;
    if (click) for (const h of HOOKS.click) if (h(this, 'use') === true) return;   // carts, boats, mounts (parity)
    if (!click && this.useCd > 0) return;
    const s = p.held(), d = s && ITEMS[s.id];
    const { hit, ent } = this.target();
    // a container in hand acts as its next thing (Leif: "I can eat a food bunch and that means I eat the item that's
    // next"): food is eaten from it (the soonest to spoil first), anything else is used as if held (placing, planting,
    // drinking, throwing, a key on its lock); opening a block's screen still comes first
    if (s && !inner && Array.isArray(s.items) && this.ui.isBundle?.(s) && !(hit && hit.def.ui && (!p.sneak || hit.def.store))) {
      const nx = this.ui.nextOf(s); if (!nx) return;
      const nd = ITEMS[nx.item.id];
      if ((nd?.food || nd?.kitchenFood) && (p.food < 20 || nd.regen || p.mode === 'creative')) { this.eatFrom = s; if (!this.eating) this.eating = 1; this.useHeld = true; return; }
      if (nd?.food || nd?.kitchenFood) return;
      return this.ui.withNextInHand(() => this.use(click, true));
    }
    // items are asked first (planting, feeding, milking, bucketing a fish), then eating / bow are hold actions
    if (ent && d?.onUseEntity) { if (!click && this.useCd > 0) return; this.useCd = 4; d.onUseEntity({ game: this, ent, stack: s }); this.swing = 6; return; }
    if (hit && !p.sneak && hit.def.kitchenUse?.({ game: this, hit, stack: s, x: hit.x, y: hit.y, z: hit.z })) { this.useCd = 4; this.swing = 6; return; }
    if (hit && d?.useOnBlock?.({ game: this, hit, stack: s })) { this.useCd = 4; this.swing = 6; return; }
    if (d?.armor && click && !(hit && hit.def.ui && !p.sneak)) {
      const sl = d.armor.slot; [p.armor[sl], p.inv[p.sel]] = [p.inv[p.sel], p.armor[sl]];
      this.audio.play('equip_' + (d.name.split('_')[0] || 'iron')); this.audio.play('click'); this.ui.lastStats = null; this.ui.refresh(); this.swing = 6; return;
    }
    if (d?.food && (p.food < 20 || d.regen || p.mode === 'creative') && !(hit && hit.def.ui && !p.sneak)) { this.eatFrom = null; if (!this.eating) this.eating = 1; this.useHeld = true; return; }
    if (d?.name === 'bow') { if (!this.bowPull && (p.count(B.arrow) || p.inv.some(q => q && ITEMS[q.id]?.holds === 'arrows' && q.items?.length) || ITEMS[p.offhand?.[0]?.id]?.holds === 'arrows' || (B.tipped_arrow && p.count(B.tipped_arrow)) || (B.glimmer_arrow && p.count(B.glimmer_arrow)) || p.mode === 'creative')) { this.bowPull = 1; this.useHeld = true; } return; }
    if (!click && this.useCd > 0) return;
    this.useCd = 4;
    if (ent && ent.def.onInteract) { ent.def.onInteract({ game: this, ent, stack: s }); this.swing = 6; return; }
    if (ent && d?.name === 'wheat' && ent.def.ai === 'passive') { this.particles.hearts?.(ent.pos.x, ent.pos.y + 1, ent.pos.z, 5); p.consumeHeld(); this.entities.spawn(ent.type, ent.pos.x, ent.pos.y, ent.pos.z); this.swing = 6; return; }
    if (d?.onUse) { d.onUse({ game: this, hit, stack: s }); this.swing = 6; return; }
    // liquids for buckets
    if (d && (d.name === 'bucket')) {
      const cam = this.camera, dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      const lh = raycast(this.world, cam.position, dir, 5, (dd) => dd.liquid || dd.solid);
      if (lh && lh.def.liquid && (lh.def.flow ?? 0) === 0) { this.world.set(lh.x, lh.y, lh.z, 0, { player: true }); p.consumeHeld(); p.give((lh.def.fluid || lh.def.name) === 'water' ? B.water_bucket : B.lava_bucket, 1); this.audio.play('splash'); this.swing = 6; }
      return;
    }
    if (!hit) return;
    const hd = hit.def;
    if (d?.name === 'water_bucket' && canWaterlog(hd) && !p.sneak && this.world.dim !== 1) { setWaterlogged(this, hit.x, hit.y, hit.z, true); this.audio.play('splash'); p.consumeHeld(); if (p.mode !== 'creative') p.give(B.bucket); this.swing = 6; return; }
    if (hd.onUse && (!p.sneak || hd.sneakUse) && hd.onUse({ x: hit.x, y: hit.y, z: hit.z, game: this, stack: s, click }) !== false) { this.swing = 6; return; }
    for (const f of this.mods.hooks.use) if (f(hit, s) === false) return;
    if (!p.sneak || !s) {
      if (hd.door) { this.toggleDoor(hit.x, hit.y, hit.z); this.swing = 6; return; }
      if (hd.ui) { this.openBlockUI(hd, hit.x, hit.y, hit.z); return; }
    }
    if (d?.name === 'void_eye' && hd.name === 'rift_frame') { this.setEye(hit.x, hit.y, hit.z); p.consumeHeld(); this.swing = 6; return; }
    if (d?.name === 'flint_striker') {
      const ax = hit.x + hit.n[0], ay = hit.y + hit.n[1], az = hit.z + hit.n[2];
      if (hd.explosive) { this.world.set(hit.x, hit.y, hit.z, 0); this.entities.prime(hit.x, hit.y, hit.z, hd.explosive); p.damageHeld?.(1); }
      else if (this.tryPortal(ax, ay, az)) this.audio.play('ignite');
      else this.audio.play('ignite');
      p.damageHeld(1); this.swing = 6; return;
    }
    if (d?.tool === 'hoe' && (hd.name === 'grass' || hd.name === 'dirt') && this.world.get(hit.x, hit.y + 1, hit.z) === 0) {
      this.world.set(hit.x, hit.y, hit.z, B.farmland, { player: true }); this.audio.place('gravel'); p.damageHeld(1); this.swing = 6; return;
    }
    if (!d || !(d.isBlock || d.places)) {
      const o = p.offhand?.[0], od = o && ITEMS[o.id];
      if (this.useHeld) return;   // the press that ate or drew a bow stays that action until released (no offhand torches)
      if (od && (od.isBlock || od.places)) { const tmp = p.inv[p.sel]; p.inv[p.sel] = o; p.offhand[0] = null; try { this.use(true); } finally { const left = p.inv[p.sel]; p.inv[p.sel] = tmp; p.offhand[0] = left; this.ui.refresh(); } }
      return;
    }
    let place = d.isBlock ? d.id : d.places;
    if (!place) return;
    let x = hit.x + hit.n[0], y = hit.y + hit.n[1], z = hit.z + hit.n[2];
    if (hd.replaceable && !hd.liquid) { x = hit.x; y = hit.y; z = hit.z; }
    for (const h of HOOKS.place) { const r = h(this, { hit, stack: s, d, place, x, y, z }); if (r === true) return; if (typeof r === 'number') place = r; }   // wall torches and buttons, ladders, trapdoor halves, snow layers (parity)
    const cur = BLOCKS[Math.max(0, this.world.get(x, y, z))];
    if (!cur.replaceable) return;
    if (this.world.get(x, y, z) < 0) return;   // section not loaded (no height limit otherwise)
    const pd = BLOCKS[place];
    if (place === B.wheat_0 && this.world.get(x, y - 1, z) !== B.farmland) return;
    if ((pd.shape === 'cross' && pd.name !== 'reeds') && ![B.grass, B.dirt, B.farmland, B.ashsoil].includes(this.world.get(x, y - 1, z))) return;
    const { fx, fz, xMajor } = this.facing();
    if (pd.stairs) place = 100 + pd.stairs.mat * 4 + (xMajor ? (fx > 0 ? 0 : 1) : (fz > 0 ? 2 : 3));
    if (pd.bed) {
      const dir = xMajor ? (fx > 0 ? 2 : 3) : (fz > 0 ? 0 : 1), [dx, , dz] = BED_DIRS[dir];
      const hx = x + dx, hz = z + dz, hb = this.world.get(hx, y, hz);
      if (hb < 0 || !BLOCKS[hb]?.replaceable || !BLOCKS[Math.max(0, this.world.get(hx, y - 1, hz))]?.solid || !BLOCKS[Math.max(0, this.world.get(x, y - 1, z))]?.solid) return;
      const hw = p.w / 2, inBed = (ex, ez, w2, ey, h) => [[x, z], [hx, hz]].some(([bx, bz]) => bx < ex + w2 && bx + 1 > ex - w2 && y < ey + h && y + 0.56 > ey && bz < ez + w2 && bz + 1 > ez - w2);
      if (inBed(p.pos.x, p.pos.z, hw, p.pos.y, p.h)) return;
      this.world.setMany([[x, y, z, BED[0][dir]], [hx, y, hz, BED[1][dir]]]);
      this.audio.place('wool'); p.consumeHeld(); this.ui.refillHeld?.(s); this.swing = 6; return;
    }
    if (pd.door && !pd.door.up && !pd.door.open && !pd.door.axis) {   // every door family: base + axis*4 + open*2 + upper
      if (!BLOCKS[Math.max(0, this.world.get(x, y + 1, z))].replaceable) return;
      const axis = xMajor ? 1 : 0;
      place = place + axis * 4;
      this.world.setMany([[x, y, z, place], [x, y + 1, z, place + 1]]);
      this.audio.place('wood'); p.consumeHeld(); this.ui.refillHeld?.(s); this.swing = 6; return;
    }
    if (place === B.water && this.world.dim === 1) { this.audio.play('fuse'); this.particles.burst(x + 0.5, y + 0.5, z + 0.5, 0xdddddd, 12); p.consumeHeld(); p.give(B.bucket); return; }
    const solid = BLOCKS[place].solid && BLOCKS[place].shape !== 'cross';
    if (solid) {
      const hw = p.w / 2;
      const overlap = (ex, ey, ez, w2, h) => x < ex + w2 && x + 1 > ex - w2 && y < ey + h && y + 1 > ey && z < ez + w2 && z + 1 > ez - w2;
      if (overlap(p.pos.x, p.pos.y, p.pos.z, hw, p.h)) return;
      for (const e of this.entities.list) if (overlap(e.pos.x, e.pos.y, e.pos.z, e.w / 2, e.h)) return;
    }
    for (const f of this.mods.hooks.place) if (f(x, y, z, place) === false) return;
    // orientable blocks (kilns, benches, chests, lanterns...): the front looks back at the player
    const facePitch = Math.sin(p.pitch || 0);
    this.world.set(x, y, z, orientable(place) ? orientedId(place, pillar(place) ? pillarDir(hit.n) : facingToward(fx, facePitch, fz, sixWay(place))) : place, { player: true });
    if (place === B.kiln || BLOCKS[place].ui === 'chest' || chestKind(place) >= 0) this.blockEntity(x, y, z, BLOCKS[place].ui || 'chest', true);   // placed by you: empty, never loot
    if (chestKind(place) >= 0) linkChest(this.chestWorld(), x, y, z);   // classic double chest with a free neighbour
    if (place === B.beacon) this.blockEntity(x, y, z, 'beacon');
    if (place === B.ash_skull) this.trySummon(x, y, z);
    if (BLOCKS[place].onPlace) BLOCKS[place].onPlace({ x, y, z, game: this });
    // lava + water make obsidian / cobble
    if (place === B.water || place === B.lava) this.liquidContact(x, y, z);
    this.audio.place(BLOCKS[place].sound);
    if (d.name.endsWith('_bucket')) { p.consumeHeld(); if (p.mode !== 'creative') p.give(B.bucket); } else { p.consumeHeld(); this.ui.refillHeld?.(s); }   // optional hotbar refill (setting)
    this.swing = 6;
  }
  liquidContact(x, y, z) {
    const w = this.world, me = w.get(x, y, z);
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0]]) {
      const nb = w.get(x + dx, y + dy, z + dz);
      if (me === B.water && nb === B.lava) { w.set(x + dx, y + dy, z + dz, B.obsidian); this.audio.play('fuse'); this.particles.burst(x + dx + 0.5, y + dy + 1, z + dz + 0.5, 0xcccccc, 10); }
      if (me === B.lava && nb === B.water) { w.set(x, y, z, B.cobblestone); this.audio.play('fuse'); return; }
    }
  }
  toggleDoor(x, y, z, power) {
    const id = this.world.get(x, y, z), d = BLOCKS[id]?.door; if (!d) return;
    if (BLOCKS[id].powerOnly && !power) return;   // iron doors open by a glimmer signal only
    const fam = id - (d.axis * 4 + d.open * 2 + d.up), by = d.up ? y - 1 : y, base = fam + d.axis * 4 + (1 - d.open) * 2;   // keep the door's own family
    this.world.setMany([[x, by, z, base], [x, by + 1, z, base + 1]]);
    this.audio.play('door');
  }
  tickEating() {
    if (!this.eating) return;
    const p = this.player, held = p.held(), fromBasket = !!this.eatFrom && held === this.eatFrom;
    const nx = fromBasket ? this.ui.nextOf(held) : null, s = fromBasket ? nx?.item : held, d = s && ITEMS[s.id];   // from a container: its next food
    if (!this.mouse.right || !(d?.food || d?.kitchenFood) || (!fromBasket && this.eatFrom)) { this.eating = 0; this.eatFrom = null; return; }
    this.eating++;
    if (this.eating % 4 === 0) { this.audio.play('eat'); this.particles.burst(p.pos.x - Math.sin(p.yaw) * 0.4, p.pos.y + 1.4, p.pos.z - Math.cos(p.yaw) * 0.4, 0xc8702a, 3, 0.05); }
    if (this.eating >= (d.eatTicks ?? 32)) {
      const prof = profileOf(s);   // pot food carries its own nutrition, saturation and effects
      const eatenPr = prof ? null : topProps(s);   // the eaten item's properties (blessed bread: src/itemprops.js), read before it is used up
      // freshness (src/magic/freshness.js): never worse than classic; fresh and warm food give a little more on top
      const fz = eatPrep(s, this.ticks, true), fm = fz.mul;
      if (prof) applyProfile(p, fm < 1 ? { ...prof, nutrition: Math.round(prof.nutrition * fm), saturation: +(prof.saturation * fm).toFixed(2) } : prof);
      else { const fd = Math.max(fm < 1 || foodMulOf(eatenPr) < 1 ? 0 : 1, Math.round(d.food * fm * foodMulOf(eatenPr))); p.food = Math.min(20, p.food + fd); p.saturation = Math.min(p.food, p.saturation + fd * (d.sat ?? SATURATION[d.name] ?? 0.6) * 2); }   // rotten: a quarter (src/itemprops.js)
      for (const [k, l, t, ch] of d.eatFx || []) if (Math.random() < ch) p.fx?.add(k, l, t);   // golden apple: Regeneration II 5 s (balance.js)
      for (const [k, l, t, ch] of fz.fx) if (Math.random() < ch) p.fx?.add(k, l, t);   // warm or fresh: a short pleasant effect
      if (fz.sat) p.saturation = Math.min(p.food, (p.saturation || 0) + fz.sat);              // and a little more saturation
      if (fromBasket) { if (p.mode !== 'creative') s.n--; p.inv[p.sel] = this.ui.settleNext(held, nx, s); this.ui.refresh(); } else p.consumeHeld();   // an emptied bunch unwraps
      this.audio.play('burp'); this.eating = 0; this.eatFrom = null; this.ui.lastStats = null; this.events.emit('eat', d.id, eatenPr ? { pr: eatenPr } : undefined);
    }
  }
  releaseBow() {
    const p = this.player, s = p.held(), pull = Math.min(1, this.bowPull / 20);
    this.bowPull = 0;
    if (!s || ITEMS[s.id].name !== 'bow' || pull < 0.1) return;
    // a tipped arrow is shot first and carries its flask (kind in dmg); Boundless keeps the arrow
    let tip;
    const ti = B.tipped_arrow ? p.inv.findIndex(x => x?.id === B.tipped_arrow) : -1;
    let glim = false;   // a glimmer arrow (spectral role) is shot before plain arrows and marks what it hits (mobs/realm_folk.js)
    const qa = p.mode !== 'creative' && !keepsArrow(s) ? this.ui.quiverArrow?.() : null;   // a quiver first, its next arrow
    if (qa) { if (qa.id === B.tipped_arrow) tip = qa.dmg | 0; else if (qa.id === B.glimmer_arrow) glim = true; }
    else if (ti >= 0) { tip = p.inv[ti].dmg | 0; if (p.mode !== 'creative') { if (--p.inv[ti].n <= 0) p.inv[ti] = null; this.ui.refresh(); } }
    else if (B.glimmer_arrow && p.count(B.glimmer_arrow)) { glim = true; if (p.mode !== 'creative' && !keepsArrow(s)) { p.take(B.glimmer_arrow, 1); this.ui.refresh(); } }
    else if (p.mode !== 'creative') { if (!p.count(B.arrow)) return; if (!keepsArrow(s)) p.take(B.arrow, 1); }
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const power = pull * (1 + (s.ench?.power || 0) * 0.25);
    this.entities.shoot('arrow', this.camera.position.clone().addScaledVector(dir, 0.5), dir, p, power);
    const pr = this.entities.projectiles[this.entities.projectiles.length - 1];
    if (pr) { if (s.ench?.flame) pr.flame = true; pr.pot = tip; pr.knock = arrowKnock(s); if (glim) markGlimmer(pr); }
    p.damageHeld(1);
  }

  // ---------- block entities ----------
  beKey(x, y, z) { return `${this.world.dim}:${x},${y},${z}`; }
  // ---------- piles (src/pile.js): things nobody had room for are kept, never thrown on the ground ----------
  pileWorld() { return { get: (x, y, z) => this.world.get(x, y, z), set: (x, y, z, id) => this.world.set(x, y, z, id), peek: (x, y, z) => this.blockEntities.get(this.beKey(x, y, z)), be: (x, y, z) => this.blockEntity(x, y, z, 'pile') }; }
  stash(stacks, at) {
    const pos = at || this.player.pos, r = stashAt(this.pileWorld(), stacks, pos.x ?? pos[0], (pos.y ?? pos[1]) + 0.2, pos.z ?? pos[2]);
    if (r) { this.ui?.pileNotice?.(r); this.events.emit('pile', r); }
    return r;
  }
  giveOrStash(st, at) { const { id, n, ...ex } = st; const left = this.player.give(id, n, Object.keys(ex).length ? ex : null); if (left > 0 && !this.stash([{ ...st, n: left }], at)) this.dropStack({ ...st, n: left }); }
  // breaking a pile: it empties into the inventory first; what does not fit keeps the pile standing (and opens it)
  breakPile(x, y, z) {
    const k = this.beKey(x, y, z), be = this.blockEntities.get(k); if (!be || pileEmpty(be)) { this.blockEntities.delete(k); return true; }
    for (let i = 0; i < be.items.length; i++) { const s = be.items[i]; if (!s) continue; const { id, n, ...ex } = s; const left = this.player.give(id, n, Object.keys(ex).length ? ex : null); if (left > 0) s.n = left; else be.items[i] = null; }
    if (pileEmpty(be)) { this.blockEntities.delete(k); return true; }
    tidyPile(be); this.ui.pileScreen?.(be, x, y, z); return false;
  }
  removePile(x, y, z) { if (this.world.get(x, y, z) === B.pile) this.world.set(x, y, z, 0); this.blockEntities.delete(this.beKey(x, y, z)); }
  chestWorld() { return { get: (x, y, z) => this.world.get(x, y, z), peek: (x, y, z) => this.blockEntities.get(this.beKey(x, y, z)), be: (x, y, z) => this.blockEntity(x, y, z, 'chest') }; }
  blockEntity(x, y, z, type, placed = false) {
    const k = this.beKey(x, y, z);
    let be = this.blockEntities.get(k);
    if (!be) {
      be = BE_TYPES[type] ? Object.assign({ type }, BE_TYPES[type]()) : type === 'kiln' ? { type, slots: [null, null, null], burn: 0, burnMax: 0, progress: 0 } : type === 'beacon' ? { type, primary: null, secondary: null } : { type, items: new Array(27).fill(null) };
      if (placed) be.mine = true;   // the player's own container (reseed carries it over; backups treat it as precious)
      if (!placed && be.slots) { const st = this.gen.stateAt?.(x, y, z, this.world.dim)?.slots; if (st) st.forEach((it, i) => { if (it && i < be.slots.length) be.slots[i] = { ...it }; }); }
      const loot = type === 'chest' && !placed ? this.gen.lootAt?.(x, y, z, this.world.dim) : null;
      if (loot?.length) for (const it of loot) { let at = (it.slot ?? be.items.indexOf(null)) % 27; if (at < 0) continue; be.items[at] = { id: it.id, n: it.n, ...(it.dmg ? { dmg: it.dmg } : {}), ...(it.fr ? { fr: it.fr } : {}), ...(it.text ? { text: it.text } : {}), ...(it.title ? { title: it.title } : {}), ...(it.target ? { target: it.target } : {}), ...(it.ess ? { ess: it.ess } : {}), ...(Array.isArray(it.items) ? { items: it.items } : {}), ...(it.book ? { book: it.book } : {}), ...(it.ench ? { ench: it.ench } : {}), ...(it.dp ? { dp: it.dp } : {}), ...(it.pe ? { pe: it.pe } : {}), ...(it.name ? { name: it.name } : {}) }; }   // worn loot keeps its wear; letters and charts keep their words; essence, baskets' contents and books come along
      else if (type === 'chest' && !placed && this.isShrineChest(x, y, z)) this.fillLoot(be, x, y, z);
      if (type === 'chest' && !placed) for (const f of HOOKS.loot) f(this, be, x, y, z);   // books by place (src/magic/aura.js)
      if (type === 'chest' && !placed) furnishChestAt(this, be, x, y, z);   // its owner, keepsakes, a note, and every thing one of a kind (src/magic/chestlore.js)
      if (!placed && isStoreKind(type)) seedStore(be, this.world.get(x, y, z));   // a pile the world made holds what it shows
      this.blockEntities.set(k, be);
    }
    return be;
  }
  // every stack a block entity holds (chests, kilns, stations, pots, shelves, bundles inside them)
  migrateBE(be) {
    const walk = (v, d) => { if (!v || typeof v !== 'object' || d > 4) return; if (Array.isArray(v)) { for (const s of v) if (s && typeof s === 'object') { if (s.id !== undefined) { migrateStack(s); migrateMaterial(s); if (s.items) walk(s.items, d + 1); } else walk(s, d + 1); } } else for (const k in v) if (typeof v[k] === 'object') walk(v[k], d + 1); };
    walk(be, 0);
  }
  isShrineChest(x, y, z) { return this.world.dim === 0 && [B.stone_bricks, B.mossy_cobblestone].includes(this.world.get(x, y - 1, z)) && this.world.get(x + 2, y, z - 2) === B.lore_tablet; }
  fillLoot(be, x, y, z) {
    const r = (k) => hash3(x, y + k, z, this.seed);
    const pool = [[B.bread, 3], [B.apple, 3], [B.torch, 12], [B.iron_ingot, 3], [B.wheat_seeds, 6], [B.azurite, 4], [B.string, 4], [B.coal, 6], [B.flint, 2], [B.oak_sapling, 2], [B.book, 1], [B.golden_apple, 1]];
    for (let k = 0; k < 6; k++) { const [id, n] = pool[Math.floor(r(k) * pool.length)]; be.items[Math.floor(r(k + 9) * 27)] = { id, n: 1 + Math.floor(r(k + 20) * n) }; }
  }
  openBlockUI(def, x, y, z) {
    const p = this.player;
    switch (def.ui) {
      case 'craft': this.ui.craftingScreen(3, 'Crafting'); break;
      case 'chest': {
        const k = this.beKey(x, y, z), fresh = !this.blockEntities.has(k), be = this.blockEntity(x, y, z, 'chest');
        this.events.emit('chest', k, fresh && be.items.some(Boolean));
        this.ui.chestScreen(chestKind(this.world.get(x, y, z)) >= 0 ? chestStores(this.chestWorld(), x, y, z) : be.items, be.lore?.t || def.display || 'Chest', { accepts: def.accepts });   // a found chest says whose it was (src/magic/chestlore.js)   // [left, right] when doubled; a pantry shelf takes only food
        break;
      }
      case 'kiln': this.ui.kilnScreen(this.blockEntity(x, y, z, 'kiln')); break;
      case 'enchant': {
        // classic ring: shelves two away, two high, with open space between them and the table
        const shelves = countBookshelves((a, b, c) => this.world.get(a, b, c), x, y, z, id => id === B.bookshelf, id => id === 0 || !!BLOCKS[id]?.replaceable);
        this.ui.enchantScreen(shelves); break;
      }
      case 'lore': {
        const text = this.gen.loreAt?.(x, y, z, this.world.dim) || (() => { const sh = this.gen.shrineAt?.(Math.floor(x / 160), Math.floor(z / 160)); return LORE[(sh ? sh.chapter : 0) % LORE.length]; })();
        this.ui.loreScreen(text, `${this.world.dim}:${x},${y},${z}`); break;
      }
      case 'bed': this.sleep(x, y, z); break;
      default: if (UI_SCREENS[def.ui]) UI_SCREENS[def.ui](this, BE_TYPES[def.ui] ? this.blockEntity(x, y, z, def.ui) : null, x, y, z); break;
      case 'beacon': this.ui.beaconScreen(this.blockEntity(x, y, z, 'beacon'), this.beaconLevels(x, y, z)); break;
      case 'anvil': this.ui.anvilScreen(); break;
      case 'grindstone': this.ui.grindstoneScreen(); break;
    }
  }
  tickBlockEntities() {
    const prefix = this.world.dim + ':';
    for (const [k, be] of this.blockEntities) {
      if (BE_TICK[be.type] && k.startsWith(prefix)) { const [x, y, z] = k.slice(prefix.length).split(',').map(Number); if (this.world.loadedAt(x, z)) try { BE_TICK[be.type](this, be, x, y, z); } catch (e) { console.error(e); } continue; }
      // kilns tick through BE_TICK.kiln (src/magic/forgesys.js: classic smelting, great furnaces)
    }
  }

  // ---------- world updates ----------
  onBlockChanged(x, y, z, old, b) {
    const w = this.world;
    this.events.emit('neighbor', x, y, z, old, b);
    for (const s of this.systems) if (s.onNeighbor) {
      try { s.onNeighbor(this, x, y, z, old, b); for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) s.onNeighbor(this, x + dx, y + dy, z + dz, old, b, true); } catch (e) { console.error(e); }
    }
    if (!BLOCKS[b]?.solid || BLOCKS[b]?.liquid) { const ab = w.get(x, y + 1, z); if (ab > 0 && BLOCKS[ab].gravity) this.fallQueue.push([x, y + 1, z, this.ticks + 2]); }
    if (BLOCKS[b]?.gravity) this.fallQueue.push([x, y, z, this.ticks + 2]);
  }
  tickFalling() {
    if (!this.fallQueue.length) return;
    const w = this.world, now = this.ticks, keep = [];
    for (const q of this.fallQueue) {
      if (q[3] > now) { keep.push(q); continue; }
      const [x, y, z] = q, id = w.get(x, y, z);
      if (id <= 0 || !BLOCKS[id].gravity) continue;
      let yy = y - 1;
      // no world floor: a falling block stops on ground or at an unloaded section
      while (yy > y - 512) { const b = w.get(x, yy, z); if (b > 0 && (BLOCKS[b].solid && !BLOCKS[b].liquid)) break; if (b < 0) break; yy--; }
      if (yy + 1 < y) { w.setMany([[x, y, z, 0], [x, yy + 1, z, id]]); this.audio.place(BLOCKS[id].sound); this.ambientFx?.splashes?.fallInto?.(x, y, yy + 1, z); }   // through water: a splash where it went in (splashes.js)
    }
    this.fallQueue = keep;
  }
  randomTicks(budgetMs) {     // RT_MS a tick (1.5 ms since performance round 3: 3 ms a tick on Leif's M1 at 2.5, every tick over)
    const w = this.world, p = this.player, pcx = Math.floor(p.pos.x / 16), pcz = Math.floor(p.pos.z / 16);
    const R = Math.random;
    const rt = (this._rtSys && this._rtN === this.systems.length) ? this._rtSys : (this._rtN = this.systems.length, this._rtSys = this.systems.filter(s => s.randomTick));   // (cached: the list changes only when a package loads)
    const tick = (x, y, z, id) => {
      const d = BLOCKS[id];
      for (const s of rt) if (s.randomTick(this, x, y, z, id) === true) return;   // a package handled it
      if (d.crop !== undefined && d.crop < 3 && R() < 0.12) w.set(x, y, z, id + 1);
      else if (id === B.oak_sapling && R() < 0.06) this.growTree(x, y, z);
      else if (id === B.dirt && w.get(x, y + 1, z) === 0 && R() < 0.3) {
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (w.get(x + ox, y, z + oz) === B.grass || w.get(x + ox, y + 1, z + oz) === B.grass || w.get(x + ox, y - 1, z + oz) === B.grass) { w.set(x, y, z, B.grass); break; }
      } else if (id === B.grass && w.get(x, y + 1, z) > 0 && BLOCKS[w.get(x, y + 1, z)].opaque) w.set(x, y, z, B.dirt);
      else if (id === B.reeds && w.get(x, y + 1, z) === 0 && w.get(x, y - 2, z) !== B.reeds && R() < BAL.GROWTH.reedsPerTick) w.set(x, y + 1, z, B.reeds);
      else if (id === B.cactus && w.get(x, y + 1, z) === 0 && w.get(x, y - 2, z) !== B.cactus && R() < BAL.GROWTH.cactusPerTick) w.set(x, y + 1, z, B.cactus);
    };
    // 3 random voxels per non-uniform 16^3 section (uniform air/stone sections hold nothing that ticks)
    // a 1.5 ms budget a tick (frame-rate builder 2026-11-29: 113 ms randomTicks frames on the M1, a growth cascading into
    // remesh + light): the 81 columns go round robin from where the last tick stopped. Growth by world time (Leif
    // 2026-11-30, src/growth.js): each column pays the rounds it owes by the world clock; what the budget does not
    // reach stays owed and is paid in the next ticks and idle vsyncs, so a slow machine grows at the same rate
    w.tickEdits = true;   // round 11 (perf builder: random-tick frames of 37-57 ms): their edits skip the instant mesh (world.js setMany)
    let r;
    try { r = runRandomTicks(this, tick, { pcx, pcz, budgetMs: budgetMs ?? RT_MS }); } finally { w.tickEdits = false; }
    this.rtOwed = r.owed;
    if (r.owed > 0 && !this.headless && this.idle) this.idle(g => g.playing && !g.player?.frozen && !g.net && g.randomTicks(2), 'growth');   // catch-up in spare time
  }
  // the world clock (src/growth.js): one world tick, plus world time the tick clock dropped under load (ticker.js,
  // long frames). Multiplayer clients patch this out (net/client.js): the server's clock is the only one.
  growthTick() {
    const lost = this.lostTicks || 0; this.lostTicks = 0;
    advanceGrowth(this, 1 + Math.min(lost, 20 * 60));
  }
  // the integer world tick scheduled ticks are keyed on (the growth clock: dropped ticks are caught up, not lost)
  schedNow() { return worldTick(this); }
  growTree(x, y, z) {
    const w = this.world, h = 4 + ((Math.random() * 3) | 0), list = [];
    for (let k = 1; k <= h + 1; k++) if (w.get(x, y + k, z) !== 0 && k < h) return;
    for (let dy = h - 2; dy <= h + 1; dy++) {
      const r = dy >= h ? 1 : 2;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) === r && Math.abs(dz) === r && (dy >= h || Math.random() < 0.5)) continue;
        if (w.get(x + dx, y + dy, z + dz) === 0) list.push([x + dx, y + dy, z + dz, B.oak_leaves]);
      }
    }
    for (let k = 0; k < h; k++) list.push([x, y + k, z, B.oak_log]);
    w.setMany(list);
  }

  // ---------- sleeping / houses ----------
  sleep(x, y, z) {
    const p = this.player;
    if (this.world.dim !== 0) { this.entities.explode(x + 0.5, y + 0.5, z + 0.5, 4); return; }
    const def = BLOCKS[this.world.get(x, y, z)];
    if (def?.bed && def.bed.part === 1) { const o = this.bedOther(x, y, z, def); if (o) [x, y, z] = o; }   // the foot is the bed's position
    if (p.pos.distanceTo(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5)) > 3.5) { this.ui.chat('You may not rest now; the bed is too far away', 'sys'); return; }
    this.claimHome(x, y, z);
    // classic: using a bed sets the respawn point at any time of day
    if (!(p.spawn?.bed && p.spawn.bed[0] === x && p.spawn.bed[1] === y && p.spawn.bed[2] === z)) { p.spawn = { bed: [x, y, z] }; this.audio.play('click'); }
    const house = this.isHouse(x, y, z);
    // classic: night or a thunderstorm; no monster hostile to you within 8 blocks across and 5 up or down (chat, not a toast)
    if (this.daylight > 0.4 && !(this.sky?.weather?.thunder > 0.3)) { this.ui.chat('You can sleep only at night or during thunderstorms', 'sys'); if (house) this.events.emit('flag', 'house'); return; }
    if (this.entities.list.some(e => e.def.hostile && !e.dead && !e.tamed && !e.sworn && !e.friendTo && Math.abs(e.pos.x - (x + 0.5)) < 8 && Math.abs(e.pos.z - (z + 0.5)) < 8 && Math.abs(e.pos.y - y) < 5)) { this.ui.chat('You may not rest now; there are monsters nearby', 'sys'); return; }
    document.body.classList.add('sleeping');
    setTimeout(() => { this.time = 0; document.body.classList.remove('sleeping'); this.events.emit('sleep'); if (house) this.events.emit('flag', 'house'); }, 1800);
  }
  // sleeping in the bed of a vacant generated home makes it yours (villagers, empires and the aura read meta.homes)
  claimHome(x, y, z) {
    try {
      const s = this.gen.structureAt?.(this.world.dim, x, z), plan = s && this.gen.st?.planOf?.(s), h = plan?.home;
      if (!h || x < h.x0 || x > h.x1 || z < h.z0 || z > h.z1) return;
      const homes = this.meta.homes || (this.meta.homes = []);
      if (homes.some(o => o.x0 === h.x0 && o.z0 === h.z0)) return;
      homes.push({ dim: this.world.dim, x0: h.x0, z0: h.z0, x1: h.x1, z1: h.z1, y: h.y, bed: [x, y, z], at: this.ticks });
      this.events.emit('flag', 'home'); this.events.emit('homeClaimed', h);
      this.audio.play('click');
    } catch (e) { console.error(e); }
  }
  // the other half of a two-block bed, or null (old one-block beds have none)
  bedOther(x, y, z, def) {
    const { part, dir } = def.bed, s = part ? -1 : 1, [dx, , dz] = BED_DIRS[dir];
    const ox = x + dx * s, oz = z + dz * s, o = BLOCKS[this.world.get(ox, y, oz)];
    return o?.bed && o.bed.dir === dir && o.bed.part !== part ? [ox, y, oz] : null;
  }
  // where you wake after dying: beside your bed if it still stands and has room, else the world spawn
  respawnPoint() {
    const p = this.player, w = this.world, sp = p.spawn;
    const ws = this.worldSpawn || this.gen.spawnPoint(0);
    if (Array.isArray(sp)) return sp;                     // saves from before beds were two blocks
    if (sp?.anchor && sp.charges > 0 && w.dim === 1 && this.anchorPoint) return this.anchorPoint(sp);   // soul anchor (src/systems/parity/realm.js)
    if (!sp?.bed) return ws;
    const [bx, by, bz] = sp.bed, b = w.get(bx, by, bz);
    if (b < 0) return [bx + 0.5, by + 1, bz + 0.5];        // not loaded yet: arrive on the bed, the landing check settles it
    if (!BLOCKS[b]?.bed) { p.spawn = null; this.ui.toast?.('…'); return ws; }   // the bed is gone
    const free = (x, y, z) => !BLOCKS[Math.max(0, w.get(x, y, z))]?.solid && !BLOCKS[Math.max(0, w.get(x, y + 1, z))]?.solid && BLOCKS[Math.max(0, w.get(x, y - 1, z))]?.solid;
    const o = this.bedOther(bx, by, bz, BLOCKS[b]) || [bx, by, bz];
    for (const [cx, cz] of [[bx, bz], [o[0], o[2]]]) for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]])
      for (const dy of [0, -1, 1]) if (free(cx + dx, by + dy, cz + dz)) return [cx + dx + 0.5, by + dy, cz + dz + 0.5];
    return [bx + 0.5, by + 0.5625, bz + 0.5];             // no room around: on top of the bed
  }
  isHouse(bx, by, bz) {
    const w = this.world, seen = new Set(), q = [[bx, by + 1, bz]];
    const wall = (b) => b < 0 || (b > 0 && (BLOCKS[b].solid || BLOCKS[b].door || BLOCKS[b].name === 'glass_pane'));
    let roof = 0;
    while (q.length) {
      const [x, y, z] = q.pop(), k = x + ',' + y + ',' + z;
      if (seen.has(k)) continue; seen.add(k);
      if (seen.size > 900) return false;
      if (w.skyExposed(x, y, z)) return false;
      const b = w.get(x, y, z);
      if (wall(b) && !(x === bx && y === by && z === bz)) continue;
      if (BLOCKS[w.get(x, y + 1, z)]?.opaque) roof++;
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const nb = w.get(x + dx, y + dy, z + dz);
        if (!wall(nb)) q.push([x + dx, y + dy, z + dz]);
      }
    }
    return seen.size >= 6 && roof > 0;
  }

  // ---------- package hooks ----------
  schedule(x, y, z, delay, kind) {
    const h = this.sched, item = [this.schedNow() + Math.max(1, delay | 0), x, y, z, kind];   // world clock (src/growth.js)
    h.push(item);
    for (let i = h.length - 1; i > 0;) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
  }
  tickSchedule(max = 512) {
    const h = this.sched;
    const tEnd = performance.now() + 3, now = this.schedNow();   // a time budget too: what is left waits for the next tick (coalesced by the heap)
    for (let n = 0; n < max && h.length && h[0][0] <= now && ((n & 31) !== 31 || performance.now() < tEnd); n++) {
      const top = h[0], last = h.pop();
      if (h.length) { h[0] = last; for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } }
      const [, x, y, z, kind] = top;
      for (const s of this.systems) if (s.onScheduled) try { s.onScheduled(this, x, y, z, kind); } catch (e) { console.error(e); }
    }
  }
  // ---------- cages, traps, rift frames ----------
  tickCages() {
    const w = this.world, p = this.player, cage = B.spawner_cage;
    if (!cage || p.mode === 'creative') return;
    const cx = Math.floor(p.pos.x), cy = Math.floor(p.pos.y), cz = Math.floor(p.pos.z);
    this.cageCd ||= new Map();
    if (!this.cageNear(cx, cy, cz, cage)) return;   // (round 6) no section in reach can hold a cage: skip the 22869-cell walk
    for (let dy = -10; dy <= 10; dy++) for (let dz = -16; dz <= 16; dz++) for (let dx = -16; dx <= 16; dx++) {
      if (w.get(cx + dx, cy + dy, cz + dz) !== cage) continue;
      const x = cx + dx, y = cy + dy, z = cz + dz, k = x + ',' + y + ',' + z;
      if ((this.cageCd.get(k) || 0) > this.ticks) continue;
      this.cageCd.set(k, this.ticks + 200 + Math.random() * 600);
      const near = this.entities.list.filter(e => !e.dead && Math.abs(e.pos.x - x) < 9 && Math.abs(e.pos.z - z) < 9 && Math.abs(e.pos.y - y) < 5).length;
      if (near >= 6) continue;
      const st = this.gen.structureAt?.(w.dim, x, z), kind = typeof st === 'string' ? st : st?.kind || '';
      const type = (w.dim === 0 && underCageMob(this.gen, x, y, z)) || cageMob(w.dim, kind) || (w.dim === 1 ? 'magma_blob' : /city|sanctum/.test(kind) ? 'voidling' : /mine|dungeon/.test(kind) ? (Math.random() < 0.5 ? 'crawler' : 'mirewalker') : /manor|camp/.test(kind) ? 'bone_archer' : ['mirewalker', 'bone_archer', 'crawler'][(Math.random() * 3) | 0]);
      for (let n = 0; n < 1 + ((Math.random() * 3) | 0); n++) {
        const sx = x + 0.5 + (Math.random() - 0.5) * 6, sz = z + 0.5 + (Math.random() - 0.5) * 6;
        if (w.get(sx, y, sz) === 0 && w.get(sx, y + 1, sz) === 0) { this.entities.spawn(type, sx, y, sz); this.particles.burst(sx, y + 1, sz, 0x6a2a8a, 10); }
      }
    }
  }
  // (round 6) could any section within the cage scan box (16 sideways, 10 up and down) hold a cage? src/budget.js
  cageNear(cx, cy, cz, id) { return sectionsHold(this.world, cx - 16, cy - 10, cz - 16, cx + 16, cy + 10, cz + 16, id); }
  tickTraps() {
    const p = this.player, w = this.world, under = w.get(p.pos.x, p.pos.y - 0.2, p.pos.z);
    if (!B.pressure_tile || (under !== B.pressure_tile && w.get(p.pos.x, p.pos.y, p.pos.z) !== B.pressure_tile)) return;
    const bx = Math.floor(p.pos.x), by = Math.floor(p.pos.y), bz = Math.floor(p.pos.z);
    for (let dy = -4; dy <= 0; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++)
      if (w.get(bx + dx, by + dy, bz + dz) === B.blastkeg) { w.set(bx + dx, by + dy, bz + dz, 0); this.entities.prime(bx + dx, by + dy, bz + dz, 4); }
  }
  // three ash skulls on a T of ashsoil wake the Triad
  trySummon(x, y, z) {
    const w = this.world, S = B.ash_skull, A = B.ashsoil;
    for (const [ax, az] of [[1, 0], [0, 1]]) for (let o = -2; o <= 0; o++) {
      const cx = x + ax * (o + 1), cz = z + az * (o + 1);
      const sk = [-1, 0, 1].map(k => [cx + ax * k, y, cz + az * k]);
      if (!sk.every(([a, b, c]) => w.get(a, b, c) === S)) continue;
      const body = [-1, 0, 1].map(k => [cx + ax * k, y - 1, cz + az * k]).concat([[cx, y - 2, cz]]);
      if (!body.every(([a, b, c]) => w.get(a, b, c) === A)) continue;
      w.setMany(sk.concat(body).map(([a, b, c]) => [a, b, c, 0]));
      this.entities.spawn('ashen_triad', cx + 0.5, y - 2, cz + 0.5);
      this.audio.play('boss'); return true;
    }
    return false;
  }
  beaconLevels(x, y, z) {
    const w = this.world, ok = new Set([B.iron_block, B.gold_block, B.skycrystal_block, B.lumen_block, B.azurite_block]);
    let lv = 0;
    for (let L = 1; L <= 4; L++) {
      for (let dz = -L; dz <= L; dz++) for (let dx = -L; dx <= L; dx++) if (!ok.has(w.get(x + dx, y - L, z + dz))) return lv;
      lv = L;
    }
    return lv;
  }
  tickBeacons() {
    const p = this.player, prefix = this.world.dim + ':';
    this.beams ||= new Map();
    const seen = new Set();
    for (const [k, be] of this.blockEntities) {
      if (be.type !== 'beacon' || !k.startsWith(prefix)) continue;
      const [x, y, z] = k.slice(prefix.length).split(',').map(Number);
      if (Math.hypot(x - p.pos.x, z - p.pos.z) > 160 || this.world.get(x, y, z) !== B.beacon) continue;
      const lv = this.beaconLevels(x, y, z), lit = lv > 0 && this.world.skyExposed(x, y, z);
      if (lit) {
        seen.add(k);
        if (!this.beams.has(k)) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(0.35, 600, 0.35), new THREE.MeshBasicMaterial({ color: 0xbff8ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
          m.position.set(x + 0.5, y + 300.5, z + 0.5); this.scene.add(m); this.beams.set(k, m);
        }
        const r = 10 + lv * 10;
        if (Math.abs(p.pos.x - x) < r && Math.abs(p.pos.z - z) < r && Math.abs(p.pos.y - y) < r + 64) {
          const t = (9 + lv * 2) * 20;
          if (be.primary) p.fx.add(be.primary, be.secondary === be.primary ? 2 : 1, t);
          if (be.secondary && be.secondary !== be.primary) p.fx.add(be.secondary, 1, t);
        }
      }
    }
    for (const [k, m] of this.beams) if (!seen.has(k)) { this.scene.remove(m); this.beams.delete(k); }
  }
  // an eye in each of the twelve frames wakes the gate
  setEye(x, y, z) {
    const w = this.world;
    w.set(x, y, z, B.rift_frame_eyed); this.audio.play('ignite');
    const eyed = [];
    for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) if (w.get(x + dx, y, z + dz) === B.rift_frame_eyed) eyed.push([x + dx, z + dz]);
    if (eyed.length < 12) return;
    const mx = eyed.reduce((a, e) => a + e[0], 0) / eyed.length, mz = eyed.reduce((a, e) => a + e[1], 0) / eyed.length;
    const list = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) list.push([Math.round(mx) + dx, y, Math.round(mz) + dz, B.void_portal]);
    w.setMany(list); this.audio.play('portal'); this.events.emit('flag', 'voidGate');
  }

  // ---------- portals ----------
  tryPortal(x, y, z) {
    const w = this.world;
    if (w.get(x, y, z) !== 0) return false;
    for (const axis of [0, 2]) {
      const seen = new Set(), q = [[x, y, z]], cells = [];
      let frame = null, ok = true;
      while (q.length && ok) {
        const [cx, cy, cz] = q.pop(), k = cx + ',' + cy + ',' + cz;
        if (seen.has(k)) continue; seen.add(k);
        const b = w.get(cx, cy, cz);
        if (b === 0) {
          cells.push([cx, cy, cz]);
          if (cells.length > 84) { ok = false; break; }
          const nbs = axis === 0 ? [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]] : [[0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
          for (const [dx, dy, dz] of nbs) q.push([cx + dx, cy + dy, cz + dz]);
        } else if (b === B.obsidian || b === B.riftstone) { if (frame && frame !== b) ok = false; frame = b; }
        else ok = false;
      }
      if (!ok || !frame || cells.length < 6) continue;
      const ys = cells.map(c => c[1]), hs = cells.map(c => c[axis]);
      if (Math.max(...ys) - Math.min(...ys) < 2 || Math.max(...hs) - Math.min(...hs) < 1) continue;
      const portal = frame === B.obsidian ? B.ember_portal : B.void_portal;
      w.setMany(cells.map(([a, b2, c]) => [a, b2, c, portal]));
      this.events.emit('flag', portal === B.ember_portal ? 'emberGate' : 'voidGate');
      this.audio.play('portal');
      return true;
    }
    return false;
  }
  tickPortal() {
    const p = this.player, w = this.world;
    if (endGatewayTick(this)) return;   // End gateways (src/systems/end_gateway.js)
    const ids = [w.get(p.pos.x, p.pos.y + 0.2, p.pos.z), w.get(p.pos.x, p.pos.y + 1, p.pos.z)];
    const portal = ids.find(b => b === B.ember_portal || b === B.void_portal);
    if (!portal) { p.portalTime = 0; p.portalCooldown = 0; return; }
    if (p.portalCooldown) return;
    if (p.portalTime === 0) this.audio.play('portal');
    p.portalTime += p.mode === 'creative' ? 4 : 1;
    if (Math.random() < 0.15) this.particles.motes?.(p.pos.x, p.pos.y + Math.random() * 2, p.pos.z, portal === B.void_portal ? 0x40ffd0 : 0xb050ff, 1, 0.6, 0.85);
    if (p.portalTime >= 80) { p.portalTime = 0; this.travel(portal); }
  }
  travel(portal, forceDim) {
    const p = this.player, from = this.world.dim;
    let to, x = p.pos.x, z = p.pos.z;
    if (forceDim !== undefined) to = forceDim;
    else if (portal === B.ember_portal) { to = from === 1 ? 0 : 1; if (to === 1) { x /= 8; z /= 8; } else { x *= 8; z *= 8; } }
    else to = from === 2 ? 0 : 2;
    if (to === 2) [x, , z] = this.gen.spawnPoint(2);
    if (from === 2 && to === 0 && portal) { const sp = this.respawnPoint(); x = sp[0]; z = sp[2]; }
    this.audio.play('travel');
    this.entities.clear();
    this.world.setDim(to);
    p.pos.set(Math.floor(x) + 0.5, 100, Math.floor(z) + 0.5); p.prev.copy(p.pos); p.vel.set(0, 0, 0);
    p.frozen = true; p.portalCooldown = 1;
    this.arrival = { portal, to, fromVoid: from === 2 };
    this.events.emit('flag', 'visited' + to);
  }
  onArrive() {
    const p = this.player, w = this.world, a = this.arrival; this.arrival = null;
    const x = Math.floor(p.pos.x), z = Math.floor(p.pos.z);
    if (!a && this.surfaceDrop) { this.surfaceDrop = false; const t = w.dim === 1 ? this.safeY(x, z) - 1 : w.top(x, z, Math.floor(p.pos.y)); if (t > -1e9 && t !== -1) { p.pos.y = t + 1; p.prev.copy(p.pos); } return; }
    if (!a && this.meta?.stash?.length) this.placeStash();
    if (!a) { const solid = (yy) => { const b = w.get(p.pos.x, yy, p.pos.z); return b !== 0 && BLOCKS[b]?.solid; }; if (solid(p.pos.y) || solid(p.pos.y + 1)) p.pos.y = this.safeY(x, z); p.prev.copy(p.pos); return; }
    if (a.to === 2) {
      const [sx, sy, sz] = this.gen.spawnPoint(2);
      const list = [];
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { list.push([Math.floor(sx) + dx, sy - 1, Math.floor(sz) + dz, B.obsidian]); for (let k = 0; k < 3; k++) list.push([Math.floor(sx) + dx, sy + k, Math.floor(sz) + dz, 0]); }
      w.setMany(list); p.pos.set(sx, sy, sz); p.prev.copy(p.pos);
      p.portalCooldown = 0;
      return;
    }
    if (!a.portal || a.fromVoid) { p.pos.y = this.safeY(x, z); p.prev.copy(p.pos); p.portalCooldown = 0; return; }
    // find an existing portal nearby
    for (let r = 0; r <= 16; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      for (let y = Math.floor(p.pos.y) - 64; y < Math.floor(p.pos.y) + 64; y++) if (w.get(x + dx, y, z + dz) === a.portal && w.get(x + dx, y - 1, z + dz) !== a.portal) { p.pos.set(x + dx + 0.5, y, z + dz + 0.5); p.prev.copy(p.pos); return; }
    }
    // build one
    let y;
    if (a.to === 1) { y = 0; for (let yy = 90; yy > 33; yy--) if (w.get(x, yy, z) === 0 && w.get(x, yy + 1, z) === 0 && w.get(x, yy + 2, z) === 0 && BLOCKS[w.get(x, yy - 1, z)]?.solid) { y = yy; break; } if (!y) y = 64; }
    else { const t = w.top(x, z); y = t > 0 ? t + 1 : 70; }
    const frame = a.portal === B.ember_portal ? B.obsidian : B.riftstone, list = [];
    for (let dz = -2; dz <= 2; dz++) for (let dx = -1; dx <= 2; dx++) { { const cur = w.get(x + dx, y - 1, z + dz); list.push([x + dx, y - 1, z + dz, cur > 0 && BLOCKS[cur]?.solid ? cur : (a.to === 1 ? (B.ashsoil || B.cobblestone) : B.cobblestone)]); } for (let k = 0; k < 5; k++) list.push([x + dx, y + k, z + dz, 0]); }
    for (let dx = -1; dx <= 2; dx++) for (let k = -1; k <= 3; k++) {
      const edge = dx === -1 || dx === 2 || k === -1 || k === 3;
      if (edge && (dx === -1 || dx === 2) && (k === -1 || k === 3)) continue;   // classic frame: 10 obsidian, no corners, no platform
      list.push([x + dx, y + k, z, edge ? frame : a.portal]);
    }
    w.setMany(list);
    p.pos.set(x + 0.5, y, z + 1.5); p.prev.copy(p.pos);
  }
  // chests in a row beside the player holding what containers held before the world was regenerated
  placeStash() {
    const p = this.player, items = this.meta.stash; this.meta.stash = [];
    const x0 = Math.floor(p.pos.x) + 2, z = Math.floor(p.pos.z);
    for (let i = 0; i * 27 < items.length; i++) {
      const x = x0 + i, y = this.world.top(x, z, Math.floor(p.pos.y) + 4) + 1;
      this.world.setMany([[x, y, z, B.chest]]);
      const be = this.blockEntity(x, y, z, 'chest'); be.items = items.slice(i * 27, i * 27 + 27).concat(new Array(27).fill(null)).slice(0, 27);
    }
    this.saveDirty = true;
  }
  safeY(x, z) {
    const w = this.world;
    if (w.dim === 1 && this.gen.emberSafeY) return this.gen.emberSafeY(x, z);
    if (w.dim === 1) {
      for (let yy = 100; yy > 33; yy--) if (w.get(x, yy, z) === 0 && w.get(x, yy + 1, z) === 0 && BLOCKS[w.get(x, yy - 1, z)]?.solid) return yy;
      w.setMany([[x, 63, z, B.cinderstone], [x, 64, z, 0], [x, 65, z, 0]]); return 64;
    }
    const t = w.top(x, z); return t > 0 ? t + 1 : 70;
  }
  voidCrystals() {
    const out = [];
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2, px = Math.round(Math.cos(a) * 42), pz = Math.round(Math.sin(a) * 42), ph = 80 + (k * 37 % 5) * 5;
      if (this.world.get(px, ph + 1, pz) === B.void_crystal) out.push(new THREE.Vector3(px + 0.5, ph + 1.5, pz + 0.5));
    }
    return out;
  }
  checkBoss() {
    if (this.flags.bossDead) return;
    const crystals = this.voidCrystals();
    if (!crystals.length && this.world.loadedAt(42, 0) && this.world.loadedAt(-42, 0) && this.world.loadedAt(0, 42)) this.events.emit('flag', 'crystals');
    if (!this.entities.list.some(e => e.def.boss)) {
      const b = this.entities.spawn('hollow_warden', 0, 95, 0);
      this.audio.play('boss');
    }
  }
  onBossDead(e) {
    this.flags.bossDead = true;
    this.events.emit('flag', 'boss');
    this.events.emit('flag', 'crystals');
    const t = this.world.top(0, 0), y = t > 0 ? t + 1 : 66, list = [];
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) list.push([dx, y - 1, dz, Math.abs(dx) === 2 || Math.abs(dz) === 2 ? B.obsidian : B.void_portal]);
    list.push([0, y, 0, B.glow_lamp]);
    this.world.setMany(list);
    this.dawnRestored = true;
  }

  // ---------- life ----------
  // a copy of what you carry goes to the server: every minute and the moment you die (restore with /restore)
  snapshot(reason) {
    if (!this.meta) return;
    const body = JSON.stringify({ reason, at: Date.now(), world: this.meta.name, version: this.version, player: this.player.serialize() });
    Profile.api('/api/snapshot?world=' + encodeURIComponent(this.meta.name), { method: 'POST', body, keepalive: body.length < 60000 }).catch(() => {});
    this.saveProfile(true);
  }
  async restore(before) {
    const r = await Profile.api(`/api/snapshots?world=${encodeURIComponent(this.meta.name)}&before=${before || Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return false;
    const snap = await r.json(), o = snap.player; if (!o) return false;
    const p = this.player;
    p.inv = migrateStacks(o.inv); p.armor = migrateStacks(o.armor || p.armor); if (o.offhand) p.offhand = migrateStacks(o.offhand); p.level = o.level; p.xp = o.xp; for (const st of [...p.inv, ...p.armor, ...p.offhand]) migrateMaterial(st);
    this.ui.refresh(); this.ui.lastStats = null; this.saveWorld();
    return snap.at;
  }
  // ---------- player profile (src/profile.js): your name is your id; what you carry follows you everywhere ----------
  async myProfile() {
    const name = Profile.currentName(); if (!name) return null;
    const p = await Promise.race([Profile.loadProfile(name), new Promise(r => setTimeout(() => r(undefined), 6000))]);
    if (p === undefined) { console.warn('EW-profile: server not reachable, playing without profile', name); return { name, unknown: true }; }
    return p || { v: 1, name, at: 0, isNew: true };
  }
  // lay the profile over the world's own player record; what the world held before goes to the server first
  applyProfile(prof) {
    if (!prof || prof.unknown) { this.profileName = null; return; }   // unknown: no profile writes this session (they could overwrite a real one)
    this.profileName = prof.name;
    if (prof.isNew || !prof.player) { this.saveProfile(true); return; }   // first time: what you carry now becomes yours
    const before = this.player.serialize();
    if (JSON.stringify(before.inv) !== JSON.stringify(prof.player.inv) && (before.inv || []).some(Boolean))
      Profile.api('/api/snapshot?world=' + encodeURIComponent(this.meta.name), { method: 'POST', body: JSON.stringify({ reason: 'profile-join', at: Date.now(), world: this.meta.name, version: this.version, player: before }) }).catch(() => {});
    this.player.load(Profile.overlay(before, prof));
    if (prof.settings && !localStorage.getItem?.('ew-settings')) { Object.assign(this.settings, prof.settings); this.applySettings?.(); this.saveSettings(); }
    this.ui?.refresh?.();
  }
  // every snapshot, death, container close and save (at most every 10 s unless `now`)
  saveProfile(now = false) {
    const name = this.profileName; if (!name || !this.player || !this.meta) return;
    if (!now && Date.now() - (this._profT || 0) < 10000) return;
    this._profT = Date.now();
    Profile.saveProfile(Profile.profileFrom(name, this.player.serialize(), { settings: this.settings, world: this.meta.name })).catch(() => {});
  }
  // the title's "Who are you?": switch to another name (a known one brings its inventory; a new one starts empty)
  async selectPlayer(name) {
    name = Profile.cleanName(name); if (!name) return;
    const prev = this.profileName;
    if (prev && prev.toLowerCase() === name.toLowerCase()) { Profile.setName(name); return; }
    if (prev) this.saveProfile(true);
    Profile.setName(name);
    if (!this.player || !this.meta) return;
    let prof = await this.myProfile();
    if (prof?.isNew && prev) { const fresh = new Player(this).serialize(); prof = { ...Profile.profileFrom(name, fresh), at: 0 }; }   // someone new: empty hands
    this.applyProfile(prof);
    if (prof && !prof.isNew) this.saveProfile(true);
  }
  // restore the profile as it was before `before` (ms): /restore me [minutes]
  async restoreProfile(before) {
    if (!this.profileName) return false;
    const p = await Profile.loadProfile(this.profileName, { before: before || Date.now() });
    if (!p?.player) return false;
    this.player.load(Profile.overlay(this.player.serialize(), p)); this.ui.refresh(); this.ui.lastStats = null; this.saveProfile(true); this.saveWorld();
    return p.at || true;
  }
  // a world stored on the server (shared saves): the newer of the server copy and this browser's copy is played
  async openServerWorld(name) {
    const local = (await Save.listWorlds().catch(() => [])).find(x => x.name === name);
    const b = await this.world.fetchBackup(name).catch(() => null);
    if (b?.meta && (!local || (b.t || 0) > (local.played || 0) + 5000)) {
      const meta = { ...b.meta, name, played: b.t };
      await Save.saveWorld(meta);
      await Save.clearChunks(name).catch(() => {});
      await Save.saveChunks(name, b.modified);
      if (b.pinned?.size) await Save.saveFull(name, b.pinned, new Set(b.pinned.keys())).catch(() => {});
      return meta;
    }
    return local || null;
  }
  // the whole world from the server register (world.js serverBackup): chests and their items, homes, spawn,
  // flags, every player edit and the stored full sections around the player's places. /restore world [minutes]
  async restoreWorld(before) {
    if (!this.meta) return false;
    const b = await this.world.fetchBackup(this.meta.name, before || Infinity).catch(() => null);
    if (!b || !b.meta) return false;
    this.blockEntities = new Map(Object.entries(b.meta.be || {}));
    for (const be of this.blockEntities.values()) this.migrateBE?.(be);
    for (const k of ['be', 'stash', 'flags', 'worldSpawn', 'homes']) if (b.meta[k] !== undefined) this.meta[k] = b.meta[k];
    if (b.meta.flags) this.flags = b.meta.flags;
    if (b.meta.worldSpawn) this.worldSpawn = b.meta.worldSpawn;
    await Save.clearChunks(this.meta.name);   // the damaged local terrain records go; the backup's are written back
    this.world.modified = b.modified; this.world.pinned = b.pinned;
    this.world.pinWant.clear(); this.world.pinNew = new Set(b.pinned.keys());
    this.world.setDim(this.world.dim);   // reload every column from the restored edits and sections
    this.player.frozen = true;
    await this.saveWorld();
    return b.t;
  }
  // after loading: if the server holds a much fuller copy of this world (local storage lost or damaged), say so
  async checkBackup() {
    const name = this.meta?.name; if (!name) return;
    const b = await this.world.fetchBackup(name).catch(() => null);
    if (!b || !b.counts || this.meta?.name !== name) return;
    const edits = [...this.world.modified.values()].filter(m => m instanceof Map).length, boxes = this.blockEntities.size;
    if (b.counts.edits > edits * 1.5 + 10 || b.counts.containers > boxes) {
      const msg = `A fuller backup of this world exists (${b.counts.edits} edited sections, ${b.counts.containers} containers, ${new Date(b.t).toLocaleString()}): type /restore world`;
      console.warn('EW-backup', msg); this.ui.toast?.(msg); this.ui.say?.(msg);
    }
  }
  onDeath(cause) {
    const p = this.player; p.dead = true;
    this.snapshot('death');
    // keep inventory, armour and experience on death while the game is being balanced
    const score = p.level * 7 + Math.floor(p.xp);
    const msg = { fall: 'You hit the ground too hard', lava: 'You tried to swim in lava', drown: 'You drowned', starve: 'You starved', explosion: 'You were blown up', void: 'You fell out of the world', cactus: 'You were pricked to death', arrow: 'You were shot', magic: 'You were struck by void magic', burn: 'You burned' }[cause] || `You were slain by ${cause}`;
    this.ui.refresh();
    this.ui.death(msg, score);
  }
  respawn() {
    this.player.chill = 0;
    const p = this.player;
    Object.assign(p, { dead: false, health: 20, food: 20, saturation: 5, air: 300, fallStart: null });
    p.vel.set(0, 0, 0);
    const rd = p.spawn?.anchor && p.spawn.charges > 0 ? 1 : 0;   // a charged soul anchor brings you back in the Ember Realm (parity)
    if (this.world.dim !== rd) { this.entities.clear(); this.world.setDim(rd); }
    const sp = this.respawnPoint();
    p.pos.set(...sp); p.prev.copy(p.pos); p.frozen = true;
    this.ui.refresh(); this.ui.lastStats = null; this.lock();
  }
  stepSound(land) {
    const p = this.player, b = this.world.get(p.pos.x, p.pos.y - 0.2, p.pos.z);
    if (b > 0) this.audio.step(BLOCKS[b].sound);
    if (land && b > 0) this.audio.place(BLOCKS[b].sound);
  }

  // ---------- commands ----------
  command(text) {
    const p = this.player;
    if (!text.startsWith('/')) { this.ui.chat(`<${'Kindler'}> ${text}`); for (const f of this.mods.hooks.chat) f(text); return; }
    const [cmd, ...a] = text.slice(1).split(/\s+/);
    const say = (m) => this.ui.chat(m, 'sys');
    const find = (n) => { const id = B[n] ?? B[n + '_0'] ?? Object.values(ITEMS).find(d => d.display.toLowerCase() === n.replace(/_/g, ' '))?.id; return id; };
    const mc = this.mods.commands[cmd];
    if (mc) { try { mc.fn(a, this); } catch (e) { say('Error: ' + e.message); } return; }
    switch (cmd) {
      case 'help': say('/give <item> [n], /tp x y z, /time set day|night|<t>, /gamemode survival|creative, /dim overworld|ember|void, /spawn <mob>, /structure <name>, /heal, /xp <n>, /seed, /kill, /rd <n>, /mods, /chapter <n>' + Object.keys(this.mods.commands).map(c => ', /' + c).join('')); break;
      case 'give': { const id = find(a[0]); if (id === undefined) say('Unknown item ' + a[0]); else { p.give(id, +(a[1] || 1)); say(`Gave ${a[1] || 1} ${ITEMS[id].display}`); } break; }
      case 'tp': p.pos.set(+a[0], +a[1], +a[2]); p.prev.copy(p.pos); p.vel.set(0, 0, 0); p.frozen = true; break;
      case 'time': { const v = a[1]; this.time = v === 'day' ? 1000 : v === 'night' ? 13000 : v === 'noon' ? 6000 : +v || 0; say('Time set to ' + this.time); break; }
      case 'gamemode': p.mode = a[0]?.startsWith('c') ? 'creative' : 'survival'; if (p.mode === 'survival') p.flying = false; say('Game mode: ' + p.mode); this.ui.lastStats = null; break;
      case 'dim': { const d = { overworld: 0, ember: 1, void: 2 }[a[0]]; if (d === undefined) say('Realms: overworld, ember, void'); else this.travel(null, d); break; }
      case 'spawn': { if (!MOBS[a[0]]) { say('Mobs: ' + Object.keys(MOBS).join(', ')); break; } const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion); this.entities.spawn(a[0], p.pos.x + d.x * 3, p.pos.y + 1, p.pos.z + d.z * 3); break; }
      case 'structure': { const f = this.mods.structures[a[0]]; if (!f) { say('Structures: ' + (Object.keys(this.mods.structures).join(', ') || 'none (mods can add them)')); break; } const list = []; f((x, y, z, b) => list.push([x, y, z, b]), Math.floor(p.pos.x) + 2, Math.floor(p.pos.y), Math.floor(p.pos.z) + 2, this); this.world.setMany(list); say(`Built ${a[0]} (${list.length} blocks)`); break; }
      case 'heal': Object.assign(p, { health: 20, food: 20, saturation: 10 }); this.ui.lastStats = null; break;
      case 'xp': p.addXp(+a[0] || 10); break;
      case 'seed': say('Seed: ' + this.meta.seed); break;
      case 'surface': {                         // back up to open sky above where you stand
        const x = Math.floor(p.pos.x), z = Math.floor(p.pos.z);
        let y = this.gen?.sectionTop ? this.gen.sectionTop(this.world.dim, x >> 4, z >> 4) : (this.gen?.lodSample?.(this.world.dim, x, z).h ?? 200) + 40;
        p.pos.set(x + 0.5, y + 2, z + 0.5); p.prev.copy(p.pos); p.vel.set(0, 0, 0); p.fallStart = null; p.frozen = true;
        this.arrival = null; this.surfaceDrop = true; break;
      }
      case 'restore':
        if (a[0] === 'world') { this.restoreWorld(a[1] ? Date.now() - (+a[1]) * 60000 : 0).then(t => say(t ? 'World restored from ' + new Date(t).toLocaleString() + '.' : 'No world backup.')); break; }
        if (a[0] === 'me' || a[0] === 'profile') { this.restoreProfile(a[1] ? Date.now() - (+a[1]) * 60000 : 0).then(t => say(t ? 'Profile restored from ' + new Date(t).toLocaleString() + '.' : 'No profile backup.')); break; }
        this.restore(a[0] ? Date.now() - (+a[0]) * 60000 : 0).then(t => say(t ? 'Restored.' : 'Nothing to restore.')); break;
      case 'kill': p.health = 0; p.hurt(0.01, 'void'); this.onDeath('void'); break;
      case 'rd': this.settings.rd = Math.max(2, Math.min(16, +a[0] || 8)); this.applySettings(); this.saveSettings(); break;
      case 'mods': say([...this.mods.loaded.keys()].join(', ') || 'no mods'); break;
      default: say('Unknown command. Try /help');
    }
  }
}

if (wantsReset(location.search)) resetAll();
else {
  // register tile variants + orientations once before boot so we can hash TEX.names and read IndexedDB atlas cache in parallel with core_bg.wasm streaming compile
  registerTextureVariants();
  registerOrientations();
  const atlasCacheBoot = readBestAtlasCache(atlasFingerprint(true), atlasFingerprint(false)).catch(() => null);
  Promise.all([coreBoot.catch(() => false), atlasCacheBoot]).then(([, cachedAtlas]) => {
    window.game = new Game(cachedAtlas);
    { const r0 = _FH.rep; _FH.rep = (s, v) => (r0?.(s, v) || 0) + MW.regardBonus(window.game); }   // what you carry shapes how villagers regard you
    coreBoot.then(() => setTimeout(() => MW.load(), 2500)).catch(() => {});   // lazy: keeps boot light
    import('./net/client.js').then(m => m.install(globalThis.game)).catch(e => console.log('EW-net', e));   // multiplayer: connect glyph on the title (src/net)
    import('./mcimport.js').catch(e => console.log('EW-import', e));   // world import: glyph on the title (src/mcimport)
  });
}
