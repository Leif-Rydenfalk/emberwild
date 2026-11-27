// Render an area of the 2D world plan to an RGB image (review tool; bench/planmap.mjs writes it as PNG).
//   renderPlan(gen, { x, z, size, px, layers, labels }) -> { w, h, rgb: Uint8Array, legend }
// terrain shading (biome colour, hillshade, water depth, rivers), state borders and tint, culture tint (mode),
// trunk routes (realm roads, highways, sea routes), fine routes (road / trail / bridge / ford), burgs by rank
// and fate, points of interest by kind, the guarded valley; labels (burg names) in a tiny bitmap font.
import { BIOMES, SEA } from '../worldgen.js';
import { CULTURES } from './atlas.js';

const WAR = /battle|siege|burned|war_camp|ruined_gate|raider/, PLAGUE = /plague/, HOLY = /shrine|tomb|hermit|waystone/, CAMP = /camp|outpost|tower|watchtower/;
const POI_COL = k => WAR.test(k) ? [200, 40, 30] : PLAGUE.test(k) ? [90, 140, 40] : HOLY.test(k) ? [250, 220, 90] : /inn|waystation|well|fishing|lighthouse|homestead/.test(k) ? [240, 240, 240]
  : CAMP.test(k) ? [150, 90, 60] : /scene/.test(k) ? [190, 90, 220] : /landform/.test(k) ? [120, 120, 120] : [70, 60, 90];
// structgen layout mask colours (layout2d M: alley street main square castle wall plot field water building yard gate)
const LAYOUT_COL = { 1: [150, 130, 100], 2: [130, 110, 85], 3: [110, 90, 70], 4: [200, 185, 150], 5: [120, 40, 40], 6: [70, 70, 75], 7: [175, 165, 120], 8: [160, 180, 90], 10: [150, 80, 60], 11: [185, 175, 140], 12: [240, 200, 80] };
const hue = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h >>>= 0; const a = (h % 360) / 60, f = a - Math.floor(a), q = 1 - f; return [[1, f, 0], [q, 1, 0], [0, 1, f], [0, q, 1], [f, 0, 1], [1, 0, q]][Math.floor(a) % 6].map(v => 90 + v * 150); };

export function renderPlan(gen, o = {}) {
  const size = o.size || 4096, px = o.px || 512, x0 = o.x ?? -size / 2, z0 = o.z ?? -size / 2, s = size / px;
  const L = new Set(o.layers || ['terrain', 'states', 'trunk', 'burgs', ...(size <= 4096 ? ['routes', 'pois'] : []), 'valley', 'labels']);
  const rgb = new Uint8Array(px * px * 3), H = new Float32Array(px * px), W = new Uint8Array(px * px), ST = new Array(px * px);
  const P = gen.plan;
  for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
    const x = Math.floor(x0 + (i + 0.5) * s), z = Math.floor(z0 + (j + 0.5) * s), c = gen.col(x, z), k = i + j * px;
    H[k] = c.h; W[k] = c.water > c.h ? 1 : 0;
    let col;
    if (W[k]) { const dpt = Math.min(1, (c.water - c.h) / 40); col = c.river < 1.2 && c.h > SEA - 8 ? [70, 130, 210] : [30 + 50 * (1 - dpt), 70 + 70 * (1 - dpt), 140 + 60 * (1 - dpt)]; }
    else { const b = BIOMES[c.biome].col || [0.4, 0.6, 0.3]; col = b.map(v => v * 255); if (c.road) col = [150, 120, 80]; }
    if (L.has('states') || L.has('cultures')) {
      const a = P.atlas(x, z); ST[k] = L.has('cultures') ? a.culture.key : a.state.id;
      const t = L.has('cultures') ? CULTURES[a.culture.key].col : hue(a.state.id);
      if (!W[k]) col = col.map((v, q) => v * 0.72 + t[q] * 0.28);
    }
    rgb[k * 3] = col[0]; rgb[k * 3 + 1] = col[1]; rgb[k * 3 + 2] = col[2];
  }
  // hillshade (light from the north-west) and borders
  for (let j = 1; j < px; j++) for (let i = 1; i < px; i++) {
    const k = i + j * px; if (W[k]) continue;
    const sh = Math.max(-0.35, Math.min(0.35, (H[k] - H[k - 1 - px]) / (s * 1.5) * 0.25));
    for (let q = 0; q < 3; q++) rgb[k * 3 + q] = Math.max(0, Math.min(255, rgb[k * 3 + q] * (1 + sh)));
    if (ST[k] !== undefined && (ST[k] !== ST[k - 1] || ST[k] !== ST[k - px])) { rgb[k * 3] = 50; rgb[k * 3 + 1] = 30; rgb[k * 3 + 2] = 40; }
  }
  const put = (x, z, c, a = 1) => { const i = Math.floor((x - x0) / s), j = Math.floor((z - z0) / s); if (i < 0 || j < 0 || i >= px || j >= px) return; const k = (i + j * px) * 3; for (let q = 0; q < 3; q++) rgb[k + q] = rgb[k + q] * (1 - a) + c[q] * a; };
  const line = (pts, c, w = 1, dash = 0) => {
    let t = 0;
    for (let n = 0; n < pts.length - 1; n++) {
      const [ax, az] = pts[n], [bx, bz] = pts[n + 1], L2 = Math.hypot(bx - ax, bz - az), st = Math.max(1, Math.ceil(L2 / (s * 0.5)));
      for (let u = 0; u <= st; u++, t++) {
        if (dash && Math.floor(t / dash) % 2) continue;
        const x = ax + (bx - ax) * u / st, z = az + (bz - az) * u / st;
        for (let dw = -(w >> 1); dw <= (w >> 1); dw++) { put(x + dw * s, z, c); if (w > 1) put(x, z + dw * s, c); }
      }
    }
  };
  const disc = (x, z, r, c) => { const R = Math.max(1, r / s); for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) if (di * di + dj * dj <= R * R) put(x + di * s, z + dj * s, c); };
  const x1 = x0 + size, z1 = z0 + size, legend = {};
  if (L.has('routes')) for (const r of P.query('routes', x0, z0, x1, z1)) {
    if (r.type === 'junction') { if (r.params.deg >= 3) disc(r.geom.x, r.geom.z, s, [240, 220, 180]); continue; }
    legend[r.type] = (legend[r.type] || 0) + 1;
    line(r.geom.pts, r.type === 'road' ? [120, 80, 40] : [175, 140, 95], r.type === 'road' && s < 8 ? 2 : 1, r.type === 'trail' ? 3 : 0);
    for (const sg of r.params.segs) if (sg.kind !== 'way') { legend[sg.kind] = (legend[sg.kind] || 0) + 1; const lg = r.params.legacy; const a = pt(lg, sg.u0), b = pt(lg, sg.u1); line([a, b], sg.kind === 'bridge' ? [250, 250, 250] : [120, 200, 230], 2); }
  }
  if (L.has('trunk')) for (const r of P.query('trunk', x0, z0, x1, z1)) {
    legend[r.type] = (legend[r.type] || 0) + 1;
    if (r.type === 'sea_route') line(r.geom.pts, [230, 240, 255], 1, 4); else if (r.type === 'highway') line(r.geom.pts, [90, 60, 40], 1, 6); else if (!L.has('routes')) line(r.geom.pts, [140, 100, 60], 1, 2);
  }
  if (L.has('valley')) for (const v of P.query('valley', x0, z0, x1, z1)) { line(v.geom.pts, [40, 20, 50], 3); disc(v.params.castle.x, v.params.castle.z, 2 * s, [20, 10, 20]); legend.valley = 1; }
  if (L.has('pois')) for (const p of P.query('pois', x0, z0, x1, z1)) { if (p.type === 'valley' || p.params.under) continue; legend.pois = (legend.pois || 0) + 1; disc(p.geom.x, p.geom.z, Math.max(s, Math.min(3 * s, p.geom.r / 3)), POI_COL(p.type)); }
  const burgs = L.has('burgs') ? P.query('burgs', x0, z0, x1, z1) : [];
  for (const b of burgs) {
    legend.burgs = (legend.burgs || 0) + 1;
    const r = b.params.capital ? 4 : b.params.rank === 'castle' ? 2.5 : b.params.rank === 'city' || b.params.rank === 'town' ? 3 : 2;
    disc(b.geom.x, b.geom.z, (r + 1) * Math.max(s, 6), [20, 20, 20]);
    disc(b.geom.x, b.geom.z, r * Math.max(s, 6), b.params.living ? (b.params.capital ? [250, 210, 60] : [250, 250, 250]) : [170, 60, 50]);
    if (s < 12 && b.geom.r > 4 * s) { const n = 48; const ring = []; for (let a = 0; a <= n; a++) ring.push([b.geom.x + Math.cos(a / n * 6.283) * b.geom.r, b.geom.z + Math.sin(a / n * 6.283) * b.geom.r]); line(ring, [30, 30, 30], 1, 2); }
    // the settlement layout sub-layer, when structgen has registered one (lanes as lines, plots as boxes)
    const lay = s <= 2 ? P.sub('layout', b) : null;
    if (lay && lay.grid) {   // the layout's 1-block mask: lanes, squares, walls, plots, buildings, fields
      const { x0: gx0, z0: gz0, N, mask } = lay.grid;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const m = mask[j * N + i], c = LAYOUT_COL[m]; if (c) put(gx0 + i, gz0 + j, c, m === 8 ? 0.35 : 0.9); }
      legend.layouts = (legend.layouts || 0) + 1;
    }
  }
  if (L.has('labels')) for (const b of burgs) if (b.params.capital || b.params.rank === 'city' || b.params.rank === 'town' || s <= 8) text(rgb, px, Math.floor((b.geom.x - x0) / s) + 6, Math.floor((b.geom.z - z0) / s) - 3, b.params.name.toUpperCase(), b.params.capital ? [255, 230, 120] : [255, 255, 255]);
  return { w: px, h: px, rgb, legend };
}
function pt(r, u) {
  let i = 1; while (i < r.cum.length - 1 && r.cum[i] < u) i++;
  const a = r.pts[i - 1], b = r.pts[i], L = r.cum[i] - r.cum[i - 1] || 1, f = Math.max(0, Math.min(1, (u - r.cum[i - 1]) / L));
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
// 3x5 bitmap font (uppercase, digits, a few marks), drawn with a dark outline
const F = { A: '25755', B: '65656', C: '74447', D: '65556', E: '74747', F: '74744', G: '74557', H: '55755', I: '72227', J: '11157', K: '55655', L: '44447', M: '57755', N: '65555', O: '75557', P: '75744', Q: '75571', R: '75765', S: '74717', T: '72222', U: '55557', V: '55552', W: '55775', X: '55255', Y: '55222', Z: '71247', ' ': '00000', '-': '00700', "'": '22000', '0': '75557', '1': '26227', '2': '71747', '3': '71717', '4': '55711', '5': '74717', '6': '74757', '7': '71111', '8': '75757', '9': '75717' };
function text(rgb, px, x, y, s, col) {
  for (const pass of [0, 1]) for (let n = 0; n < s.length; n++) {
    const g = F[s[n]] || F[' '];
    for (let r = 0; r < 5; r++) { const bits = parseInt(g[r], 16); for (let c = 0; c < 3; c++) if (bits & (4 >> c)) {
      const cx = x + n * 4 + c, cy = y + r;
      for (const [dx, dy] of pass ? [[0, 0]] : [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const X = cx + dx, Y = cy + dy; if (X < 0 || Y < 0 || X >= px || Y >= px) continue; const k = (X + Y * px) * 3; const cc = pass ? col : [20, 15, 20]; rgb[k] = cc[0]; rgb[k + 1] = cc[1]; rgb[k + 2] = cc[2]; }
    } }
  }
}
