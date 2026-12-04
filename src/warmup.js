// Shader warm-up: compile, behind the loading screen, every built-in material program the game creates
// on the fly (mobs, art-mob instancing, items, arrows, particles, avatars, sprites). three.js keys a program
// by its parameters (map, alphaTest, emissiveMap, vertex colours, instancing, side, fog, lights, tone
// mapping of the target), not by the material object, so one stand-in per combination is enough. Without it
// the first creature or dropped item of a kind costs a 200+ ms frame on phones (Leif's iPhone, v0.50).
import * as THREE from '../vendor/three.module.js';
import { warmMeshes as mobWarm } from './mobs/art/batch.js';
import { bindRenderer as mobAtlasGl } from './mobs/art/atlas.js';
import { IMP_VERT, IMP_FRAG } from './lod/impostors.js';

function variants() {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); tex.needsUpdate = true;
  const L = (o) => new THREE.MeshLambertMaterial(o), Bm = (o) => new THREE.MeshBasicMaterial(o);
  const mats = [];
  for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
    mats.push(L({ side }), L({ side, vertexColors: true }), L({ side, map: tex }), L({ side, map: tex, alphaTest: 0.5 }),
      L({ side, map: tex, emissive: 0xffffff }), L({ side, map: tex, emissiveMap: tex, emissive: 0xffffff, alphaTest: 0.5 }),
      L({ side, map: tex, emissiveMap: tex, emissive: 0xffffff, transparent: true, depthWrite: false, alphaTest: 0.02 }),
      Bm({ side }), Bm({ side, map: tex }), Bm({ side, map: tex, alphaTest: 0.1 }), Bm({ side, transparent: true, depthWrite: false }),
      Bm({ side, vertexColors: true }), Bm({ side, fog: false }), Bm({ side, transparent: true, fog: false }));
  }
  return { tex, mats };
}

const KEEP = [];

function buildWarmScenes(game) {
  const { renderer, scene, camera } = game;
  mobAtlasGl(renderer);   // round 12: the mob atlas uploads only its new nets once on the GPU
  const warm = new THREE.Scene(), farWarm = new THREE.Scene(), geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
  const { tex, mats } = variants();
  const at = camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(2));
  for (const m of mats) {
    const a = new THREE.Mesh(geo, m); a.position.copy(at); warm.add(a);
    const inst = new THREE.InstancedMesh(geo, m, 1); inst.position.copy(at); warm.add(inst);   // instanced art mobs, avatars
  }
  const sm = new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }), sp = new THREE.Sprite(sm); sp.position.copy(at); warm.add(sp);
  try { for (const im of mobWarm(geo)) { im.position.copy(at); warm.add(im); } } catch (e) { console.warn('EW-warmup mobs', e); }   // round 11: the art mobs' batch programs
  const pm = new THREE.PointsMaterial({ size: 1, vertexColors: true, transparent: true }), pts = new THREE.Points(geo, pm); pts.position.copy(at); warm.add(pts);
  const lm = new THREE.LineBasicMaterial({ transparent: true }), ln = new THREE.LineSegments(geo, lm); ln.position.copy(at); warm.add(ln);
  // every material already in the scene, visible or not (three's compile only walks visible objects, and the leaf /
  // grass fields, birds, rain, halos and far-ring stand-ins start hidden), plus the far ring / castle variants
  // (src/lod/fardraw.js, made lazily): their first use was a 1-3 s frame on Leif's M1 (v0.53.52 render spikes)
  const proxiedMain = new Set(), proxiedFar = new Set();
  const addProxy = (dst, seen, m, o) => {
    if (!m || seen.has(m) || !(m.isShaderMaterial || m.isMaterial)) return; seen.add(m);
    const x = o?.isInstancedMesh ? new THREE.InstancedMesh(geo, m, 1) : o?.isPoints ? new THREE.Points(geo, m) : o?.isLine ? new THREE.LineSegments(geo, m) : o?.isSprite ? new THREE.Sprite(m) : new THREE.Mesh(geo, m);
    x.position.copy(at); x.frustumCulled = false; dst.add(x);
  };
  try { scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) for (const m of [].concat(o.material || [])) addProxy(warm, proxiedMain, m, o); }); } catch (e) { console.warn('EW-warmup scene', e); }
  try { for (const m of Object.values(game.world?.mats || {})) addProxy(warm, proxiedMain, m, null); } catch (e) { console.warn('EW-warmup world mats', e); }
  // far-pass materials live in farWarm (only compiled against farScene on farRT, avoiding ~60 unused mob/sprite compiles on farRT)
  try { game.lod?.farScene?.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) for (const m of [].concat(o.material || [])) addProxy(farWarm, proxiedFar, m, o); }); } catch (e) { console.warn('EW-warmup far scene', e); }
  try { const L = game.lod; if (L) for (const k of ['box', 'boxS', 'boxF', 'boxFar', 'boxFarS', 'boxFarF', 'facet', 'facetF', 'struct', 'lights']) { const o = L[k]; if (o?.material) { addProxy(warm, proxiedMain, o.material, o); addProxy(farWarm, proxiedFar, o.material, o); } } } catch (e) { console.warn('EW-warmup lod', e); }
  try { const M = game.lod?.fdraw?.mats?.(); if (M) for (const set of Object.values(M)) for (const m of Object.values(set)) addProxy(farWarm, proxiedFar, m, null); } catch (e) { console.warn('EW-warmup far', e); }
  // castle impostor materials (lod/impostors.js)
  let impQuadScene = null;
  const imp = game.lod?.imp;
  try {
    if (imp && game.lod?.farScene && game.lod?.farRT) {
      imp.init();
      const iq = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { impTex: { value: imp.rt.texture }, lodProj: game.lod.uniforms.lodProj, impEye: { value: new THREE.Vector3() }, impZ: { value: 1 } }, vertexShader: IMP_VERT, fragmentShader: IMP_FRAG, side: THREE.DoubleSide }));
      iq.position.copy(at); impQuadScene = new THREE.Scene(); impQuadScene.add(iq);
      KEEP.push(iq);
    }
  } catch (e) { console.warn('EW-warmup impostors', e); }
  KEEP.push(warm, farWarm, geo, mats, sm, pm, lm, tex);
  const totalMaterials = mats.length + 3 + proxiedMain.size + proxiedFar.size;
  return { warm, farWarm, imp, impQuadScene, totalMaterials };
}

function mainTargets(game) {
  // farRT is only ever rendered with farScene (never main scene lights/fog), so it is NOT in mainTargets
  const targets = [null];
  const rt = game.composer?.readBuffer || game.composer?.renderTarget1;
  if (rt) targets.push(rt);
  return targets;
}

// Non-blocking parallel shader warmup using Three.js r170 compileAsync (KHR_parallel_shader_compile).
// Safe to kick off behind the title screen so shaders compile on driver threads before Start is clicked.
export function warmShadersAsync(game) {
  if (!game || game._warmPromise) return game?._warmPromise || Promise.resolve(0);
  const { renderer, scene, camera } = game;
  if (!renderer || !scene || !camera) return Promise.resolve(0);
  let syncOnly = false;
  try { syncOnly = new URLSearchParams(globalThis.location?.search || '').has('syncwarm'); } catch {}
  if (syncOnly || typeof renderer.compileAsync !== 'function') {
    const ms = warmShaders(game);
    return (game._warmPromise = Promise.resolve(ms));
  }
  const t0 = performance.now();
  const { warm, farWarm, imp, impQuadScene, totalMaterials } = buildWarmScenes(game);
  game._warmStarted = true;
  game._warmPromise = (async () => {
    const prev = renderer.getRenderTarget();
    let n = 0;
    try {
      for (const t of mainTargets(game)) {
        renderer.setRenderTarget(t);
        const res = await renderer.compileAsync(warm, camera, scene);
        n += res?.size || 0;
      }
      if (game.lod?.farScene && game.lod?.farRT) {
        renderer.setRenderTarget(game.lod.farRT);
        const res = await renderer.compileAsync(farWarm, camera, game.lod.farScene);
        n += res?.size || 0;
      }
      if (imp && impQuadScene && game.lod?.farScene && game.lod?.farRT) {
        renderer.setRenderTarget(imp.rt);
        n += (await renderer.compileAsync(imp.resolveScene, imp.ortho))?.size || 0;
        renderer.setRenderTarget(game.lod.farRT);
        n += (await renderer.compileAsync(impQuadScene, camera, game.lod.farScene))?.size || 0;
      }
    } catch (e) { console.warn('EW-warmup async', e); }
    finally { renderer.setRenderTarget(prev); }
    const ms = performance.now() - t0;
    game._warmed = true;
    game.stats_warm = { materials: totalMaterials, programs: n, ms: Math.round(ms), async: true };
    console.log('EW-warmup (async)', totalMaterials, 'materials,', n, 'compiled,', Math.round(ms), 'ms');
    return ms;
  })();
  return game._warmPromise;
}

// game: { renderer, scene, camera, composer? }. Compiles for the composer's target and for the canvas.
export function warmShaders(game) {
  if (game?._warmed && game?.stats_warm) return game.stats_warm.ms || 0;
  const { renderer, scene, camera } = game;
  if (!renderer?.compile || !scene || !camera) return 0;
  const t0 = performance.now();
  const { warm, farWarm, imp, impQuadScene, totalMaterials } = buildWarmScenes(game);
  const prev = renderer.getRenderTarget();
  let n = 0;
  try {
    for (const t of mainTargets(game)) {
      renderer.setRenderTarget(t);
      n += renderer.compile(warm, camera, scene)?.size || 0;   // warm already proxies every material in scene
    }
    // round 10: the far pass draws its own scene (lod.js farScene: no fog, no lights of the main scene) into farRT
    if (game.lod?.farScene && game.lod?.farRT) {
      renderer.setRenderTarget(game.lod.farRT);
      n += renderer.compile(farWarm, camera, game.lod.farScene)?.size || 0;
    }
    // round 12: the castle impostors' own programs (lod/impostors.js)
    if (imp && impQuadScene && game.lod?.farScene && game.lod?.farRT) {
      renderer.setRenderTarget(imp.rt);
      n += renderer.compile(imp.resolveScene, imp.ortho)?.size || 0;
      renderer.setRenderTarget(game.lod.farRT);
      n += renderer.compile(impQuadScene, camera, game.lod.farScene)?.size || 0;
    }
  } catch (e) { console.warn('EW-warmup', e); }
  finally { renderer.setRenderTarget(prev); }
  const ms = performance.now() - t0;
  game._warmed = true;
  console.log('EW-warmup', totalMaterials, 'materials,', n, 'compiled,', Math.round(ms), 'ms');
  game.stats_warm = { materials: totalMaterials, programs: n, ms: Math.round(ms), async: false };
  return ms;
}
