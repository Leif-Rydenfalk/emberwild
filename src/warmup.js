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
// game: { renderer, scene, camera, composer? }. Compiles for the composer's target and for the canvas.
export function warmShaders(game) {
  const { renderer, scene, camera } = game;
  if (!renderer?.compile || !scene || !camera) return 0;
  const t0 = performance.now();
  mobAtlasGl(renderer);   // round 12: the mob atlas uploads only its new nets once on the GPU
  const warm = new THREE.Scene(), geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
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
  const proxied = new Set();
  const proxy = (m, o) => {
    if (!m || proxied.has(m) || !(m.isShaderMaterial || m.isMaterial)) return; proxied.add(m);
    const x = o?.isInstancedMesh ? new THREE.InstancedMesh(geo, m, 1) : o?.isPoints ? new THREE.Points(geo, m) : o?.isLine ? new THREE.LineSegments(geo, m) : o?.isSprite ? new THREE.Sprite(m) : new THREE.Mesh(geo, m);
    x.position.copy(at); x.frustumCulled = false; warm.add(x);
  };
  try { scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) for (const m of [].concat(o.material || [])) proxy(m, o); }); } catch (e) { console.warn('EW-warmup scene', e); }
  try { game.lod?.farScene?.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) for (const m of [].concat(o.material || [])) proxy(m, o); }); } catch (e) { console.warn('EW-warmup far scene', e); }   // the far pass's own scene (lod.js renderFar)
  // every chunk material, used or not yet (opaqueFade / cutout 'FADE LV' compiled mid-play on Leif's M1, v0.53.74 progNew), and
  // every LOD terrain variant (boxFar 'FAR_CELL' and the fading ones are only drawn once tiles of that kind show)
  try { for (const m of Object.values(game.world?.mats || {})) proxy(m, null); } catch (e) { console.warn('EW-warmup world mats', e); }
  try { const L = game.lod; if (L) for (const k of ['box', 'boxS', 'boxF', 'boxFar', 'boxFarS', 'boxFarF', 'facet', 'facetF', 'struct', 'lights']) { const o = L[k]; if (o?.material) proxy(o.material, o); } } catch (e) { console.warn('EW-warmup lod', e); }
  try { const M = game.lod?.fdraw?.mats?.(); if (M) for (const set of Object.values(M)) for (const m of Object.values(set)) proxy(m, null); } catch (e) { console.warn('EW-warmup far', e); }
  const prev = renderer.getRenderTarget();
  let n = 0;
  try {
    const targets = [null];
    const rt = game.composer?.readBuffer || game.composer?.renderTarget1; if (rt) targets.push(rt);
    if (game.lod?.farRT) targets.push(game.lod.farRT);
    for (const t of targets) {
      renderer.setRenderTarget(t);
      n += renderer.compile(warm, camera, scene).size || 0;   // the real scene's lights and fog
      n += renderer.compile(scene, camera).size || 0;          // and whatever is already in it
    }
    // round 10: the far pass draws its own scene (lod.js farScene: no fog, no lights of the main scene) into farRT; three keys a
    // program by the scene's fog and lights too, so far materials compiled against the main scene compiled again when first drawn
    // there (QA flights: 'EW_SOLID LV' / 'FADE LV', ~370 ms mid-play)
    if (game.lod?.farScene && game.lod?.farRT) { renderer.setRenderTarget(game.lod.farRT); n += renderer.compile(warm, camera, game.lod.farScene).size || 0; }
    // round 12: the castle impostors' own programs (lod/impostors.js: the bake resolve, SS_N, and the sprite quad) were made on the
    // first far castle's bake mid-flight (46-150 ms frames, new shader sources in the flight probe); compiled here once
    try {
      const imp = game.lod?.imp;
      if (imp && game.lod?.farScene && game.lod?.farRT) {
        imp.init();
        renderer.setRenderTarget(imp.rt); n += renderer.compile(imp.resolveScene, imp.ortho).size || 0;
        const iq = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { impTex: { value: imp.rt.texture }, lodProj: game.lod.uniforms.lodProj, impEye: { value: new THREE.Vector3() }, impZ: { value: 1 } }, vertexShader: IMP_VERT, fragmentShader: IMP_FRAG, side: THREE.DoubleSide }));
        iq.position.copy(at); const ws = new THREE.Scene(); ws.add(iq);
        renderer.setRenderTarget(game.lod.farRT); n += renderer.compile(ws, camera, game.lod.farScene).size || 0;
        KEEP.push(iq);
      }
    } catch (e) { console.warn('EW-warmup impostors', e); }
  } catch (e) { console.warn('EW-warmup', e); }
  finally { renderer.setRenderTarget(prev); }
  // kept alive on purpose: three frees a program when its last material is disposed, and the real ones come later
  KEEP.push(warm, geo, mats, sm, pm, lm, tex);
  const ms = performance.now() - t0;
  console.log('EW-warmup', mats.length + 3 + proxied.size, 'materials,', n, 'compiled,', Math.round(ms), 'ms');
  game.stats_warm = { materials: mats.length + 3 + proxied.size, programs: n, ms: Math.round(ms) };
  return ms;
}
