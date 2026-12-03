// gfxshot --setup: what the far pass draws, by part. For every direct child of the far scene's group (LOD terrain, the
// surface ring, far structures, far forest, lights ...) the far pass is drawn with only that child visible and the
// renderer's own counters read: triangles and draw calls per part, plus the whole pass. Nothing changes in the game.
// Usage: node tools/gfxshot.mjs vista far --setup tools/gfx/scenes/fartris.js
const g = window.game, L = g.lod, r = g.renderer, cam = g.camera;
// the far forest arrives last (its tiles after the terrain): wait up to 25 s for it, rendering so the LOD keeps streaming
for (let i = 0; i < 50 && !(L.forest?.stats?.trees > 0 && L.stats?.pending === 0); i++) { g.render(0.016, 1); await new Promise((res) => setTimeout(res, 500)); }
for (let i = 0; i < 4; i++) g.render(0, 1);
const info = r.info, auto = info.autoReset; info.autoReset = false;
const count = () => { info.reset(); L.renderFar(r, cam); return { tris: info.render.triangles, calls: info.render.calls }; };
const kids = [];
L.farScene.traverse((o) => { if (o.parent && (o.parent === L.group || o.parent === L.farScene) && o !== L.group) kids.push(o); });
const vis = kids.map((o) => o.visible), out = { all: count(), parts: {} };
for (let i = 0; i < kids.length; i++) {
  if (!vis[i]) continue;
  kids.forEach((o, j) => { o.visible = j === i; });
  const c = count(), k = kids[i].name || kids[i].type + i;
  if (c.calls) { const p = out.parts[k] || (out.parts[k] = { tris: 0, calls: 0 }); p.tris += c.tris; p.calls += c.calls; }
}
kids.forEach((o, j) => { o.visible = vis[j]; });
info.autoReset = auto; info.reset();
out.rt = [L.farRT.width, L.farRT.height]; out.forest = L.forest?.stats ? { trees: L.forest.stats.trees, tris: L.forest.stats.tris, draws: L.forest.stats.draws } : null;
return out;
