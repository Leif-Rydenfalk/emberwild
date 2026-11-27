// The Lumen Growth: rare underground crystal networks. Lore: in High Lumen the Keepers drew starlight down
// through lenses; when a great lens shattered in the Sundering its shards fell and kept growing, feeding on
// the warmth of the stone. A network is a tree of halls joined by tunnels, spanning a few hundred blocks:
//   core   - overgrown halls: crystal pillars floor to ceiling, the shard-altar the growth started from
//   mature - prisms on floors and ceilings, thick veins in the walls
//   young  - sparse clusters, thin veins spreading through the rock, geode-like buds around them
// It touches the surface only where it is marked: a sealed stone circle over a stair shaft (the Keepers'
// entrance) and one breach where the growth broke out as a crystal outcrop. The composition layer publishes
// both as one scene with one story.
import { hash3, mulberry } from '../noise.js';
import { BY_NAME as B } from '../blocks.js';

const SEA = 120;
export const NET_CELL = 3200;
const rngOf = (k, seed) => mulberry((hash3(k, 4521, 9, seed) * 4294967296) >>> 0);

export function networkPlan(g, gx, gz) {
  const m = g._netCache || (g._netCache = new Map());
  const key = gx * 65537 + gz;
  if (m.has(key)) return m.get(key);
  let N = null;
  const seed = g.seed + 60601;
  if (hash3(gx, 1, gz, seed) < 0.4) {
    for (let t = 0; t < 4 && !N; t++) {
      const cx = Math.round(gx * NET_CELL + 400 + hash3(gx, 2 + t, gz, seed) * (NET_CELL - 800)), cz = Math.round(gz * NET_CELL + 400 + hash3(gx, 10 + t, gz, seed) * (NET_CELL - 800));
      const c = g.col(cx, cz);
      if (c.water >= 0 || c.h < SEA + 25 || c.settle > 0) continue;
      N = buildPlan(g, cx, cz, c.h, (hash3(gx, 20, gz, seed) * 2147483647) | 0);
    }
  }
  if (m.size > 2000) m.clear();
  m.set(key, N);
  return N;
}

function buildPlan(g, cx, cz, h, id) {
  const r = rngOf(id, g.seed), y0 = Math.max(26, Math.min(h - 45, 40 + Math.floor(r() * 35)));
  const nodes = [{ x: cx, y: y0, z: cz, r: 18 + r() * 8, gen: 0, parent: -1 }];
  const want = 8 + Math.floor(r() * 8);
  for (let k = 0; k < want * 3 && nodes.length < want; k++) {
    const p = nodes[Math.floor(r() * nodes.length)];
    if (p.gen >= 4) continue;
    const a = r() * 6.283, d = 32 + r() * 34, nr = Math.max(7, p.r * (0.62 + r() * 0.25));
    const n = { x: Math.round(p.x + Math.cos(a) * d), y: Math.round(Math.max(18, p.y + (r() - 0.45) * 22)), z: Math.round(p.z + Math.sin(a) * d), r: nr, gen: p.gen + 1, parent: nodes.indexOf(p) };
    if (nodes.some(o => Math.hypot(o.x - n.x, o.z - n.z, (o.y - n.y) * 2) < (o.r + n.r) * 0.9)) continue;
    const top = g.col(n.x, n.z).h;
    if (n.y + n.r * 0.6 > top - 10) n.y = Math.round(top - 10 - n.r * 0.6);
    if (n.y < 14) continue;
    nodes.push(n);
  }
  for (const n of nodes) { n.stage = n.gen === 0 ? 'overgrown' : n.gen <= 2 ? 'mature' : 'young'; n.ry = n.r * 0.62; }
  // pillars in overgrown halls, buds around young ones
  for (const n of nodes) {
    n.pillars = [];
    const np = n.stage === 'overgrown' ? 5 + (r() * 5 | 0) : n.stage === 'mature' ? 1 + (r() * 2 | 0) : 0;
    for (let k = 0; k < np; k++) { const a = r() * 6.283, d = r() * n.r * 0.7; n.pillars.push({ x: n.x + Math.cos(a) * d, z: n.z + Math.sin(a) * d, rad: 1.2 + r() * (n.stage === 'overgrown' ? 2.2 : 1) }); }
    n.buds = [];
    if (n.stage === 'young') for (let k = 0; k < 2 + (r() * 3 | 0); k++) { const a = r() * 6.283, d = n.r + 6 + r() * 10; n.buds.push({ x: Math.round(n.x + Math.cos(a) * d), y: Math.round(n.y + (r() - 0.5) * 10), z: Math.round(n.z + Math.sin(a) * d), r: 2.5 + r() * 2.5 }); }
  }
  const tunnels = nodes.filter(n => n.parent >= 0).map(n => ({ a: nodes[n.parent], b: n, rad: 2.6 + r() * 1.6 }));
  // the marked entrance: a mature hall nearest the core, shaft straight up to a sealed circle
  const mature = nodes.filter(n => n.stage === 'mature');
  const ent = mature.length ? mature[Math.floor(r() * mature.length)] : nodes[0];
  const entTop = g.col(ent.x, ent.z).h;
  const entrance = { x: ent.x, z: ent.z, y: entTop, fromY: Math.round(ent.y), node: nodes.indexOf(ent) };
  // the breach: the young hall closest to the surface rises into an outcrop
  const young = nodes.filter(n => n.stage === 'young').sort((p, q) => (g.col(p.x, p.z).h - p.y) - (g.col(q.x, q.z).h - q.y));
  const br = young[0] || nodes[nodes.length - 1];
  const breach = { x: br.x, z: br.z, y: g.col(br.x, br.z).h, fromY: Math.round(br.y), node: nodes.indexOf(br) };
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const n of nodes) { const R = n.r + 18; x0 = Math.min(x0, n.x - R); x1 = Math.max(x1, n.x + R); z0 = Math.min(z0, n.z - R); z1 = Math.max(z1, n.z + R); }
  return { id, x: cx, z: cz, nodes, tunnels, entrance, breach, x0, z0, x1, z1 };
}

export function networksNear(g, x0, z0, x1, z1) {
  const out = [];
  for (let gx = Math.floor((x0 - 400) / NET_CELL); gx <= Math.floor((x1 + 400) / NET_CELL); gx++) for (let gz = Math.floor((z0 - 400) / NET_CELL); gz <= Math.floor((z1 + 400) / NET_CELL); gz++) {
    const N = networkPlan(g, gx, gz);
    if (N && N.x1 >= x0 && N.x0 <= x1 && N.z1 >= z0 && N.z0 <= z1) out.push(N);
  }
  return out;
}
// the growth stage at a point (for flora, lighting hints, debug): 'overgrown'|'mature'|'young'|null
export function growthAt(g, x, y, z) {
  for (const N of networksNear(g, x, z, x, z)) for (const n of N.nodes) if (Math.hypot(x - n.x, (y - n.y) * 1.6, z - n.z) < n.r + 8) return n.stage;
  return null;
}

// ---------- building into one 16 x H x 16 column ----------
export function placeNetworks(g, d, cx, cz, H) {
  const ox = cx * 16, oz = cz * 16;
  const nets = networksNear(g, ox, oz, ox + 15, oz + 15);
  if (!nets.length) return;
  const isRock = id => id === B.stone || id === B.duskstone || id === B.cobbled_duskstone || id === B.gravel || id === B.dirt || id === B.coal_ore || id === B.iron_ore || id === B.copper_ore || id === B.dusk_iron_ore || id === B.sandstone;
  const I = (x, y, z) => (x - ox) + ((z - oz) << 4) + (y << 8);
  const inC = (x, z) => x >= ox && x < ox + 16 && z >= oz && z < oz + 16;
  for (const N of nets) {
    // tunnels
    for (const t of N.tunnels) {
      const L = Math.hypot(t.b.x - t.a.x, t.b.y - t.a.y, t.b.z - t.a.z);
      if (Math.max(t.a.x, t.b.x) + 8 < ox || Math.min(t.a.x, t.b.x) - 8 > ox + 15 || Math.max(t.a.z, t.b.z) + 8 < oz || Math.min(t.a.z, t.b.z) - 8 > oz + 15) continue;
      for (let s = 0; s <= L; s += 1) {
        const u = s / L, px = t.a.x + (t.b.x - t.a.x) * u + Math.sin(u * 9 + N.id) * 3, py = t.a.y + (t.b.y - t.a.y) * u, pz = t.a.z + (t.b.z - t.a.z) * u + Math.cos(u * 7 + N.id) * 3;
        if (px + 6 < ox || px - 6 > ox + 15 || pz + 6 < oz || pz - 6 > oz + 15) continue;
        const R = t.rad;
        for (let x = Math.floor(px - R - 2); x <= px + R + 2; x++) for (let z = Math.floor(pz - R - 2); z <= pz + R + 2; z++) {
          if (!inC(x, z)) continue;
          for (let y = Math.max(2, Math.floor(py - R - 2)); y <= Math.min(H - 1, py + R + 2); y++) {
            const dd = Math.hypot(x - px, (y - py) * 1.2, z - pz), i = I(x, y, z);
            if (dd <= R) d[i] = 0;
            else if (dd <= R + 2 && isRock(d[i]) && hash3(x, y, z, N.id) < 0.22) d[i] = B.cave_crystal;
          }
        }
      }
    }
    // halls
    for (const n of N.nodes) {
      const R = n.r + 8;
      if (n.x + R < ox || n.x - R > ox + 15 || n.z + R < oz || n.z - R > oz + 15) continue;
      const deepF = 1 + Math.max(0, 60 - n.y) / 60;   // deeper growth is bigger
      for (let x = Math.max(ox, Math.floor(n.x - R)); x <= Math.min(ox + 15, n.x + R); x++) for (let z = Math.max(oz, Math.floor(n.z - R)); z <= Math.min(oz + 15, n.z + R); z++) {
        for (let y = Math.max(2, Math.floor(n.y - n.ry - 8)); y <= Math.min(H - 1, n.y + n.ry + 8); y++) {
          const q = Math.hypot((x - n.x) / n.r, (y - n.y) / n.ry, (z - n.z) / n.r) + (hash3(x, y, z, 77) - 0.5) * 0.08, i = I(x, y, z);
          if (q < 1) {
            let b = 0;
            for (const p of n.pillars) if (Math.hypot(x - p.x, z - p.z) < p.rad * (1 + 0.25 * Math.sin(y * 0.5))) b = B.cave_crystal;
            const floor = y < n.y - n.ry * 0.72, ceil = y > n.y + n.ry * 0.78;
            if (!b && floor && n.stage !== 'young') b = hash3(x, y, z, 78) < 0.4 ? B.cave_crystal : (B.calcite ?? B.cloudstone);
            d[i] = b;
          } else if (q < 1 + 8 / n.r) {
            const shell = (q - 1) * n.r, o = d[i];
            if (!isRock(o) && o !== B.lava && o !== B.water) continue;
            const pv = (n.stage === 'overgrown' ? 0.6 : n.stage === 'mature' ? 0.35 : 0.15) * Math.max(0, 1 - shell / 8);
            if (hash3(x, y, z, N.id + 3) < pv) d[i] = B.cave_crystal;
            else if (o === B.lava || o === B.water) d[i] = B.polished_duskstone;
          }
        }
        // prisms and clusters on floor/ceiling
        for (let y = Math.max(3, Math.floor(n.y - n.ry - 1)); y <= Math.min(H - 2, n.y + n.ry + 1); y++) {
          const i = I(x, y, z);
          if (d[i] !== 0) continue;
          const below = d[i - 256], above = d[i + 256], hh = hash3(x, y, z, N.id + 5);
          const pr = n.stage === 'overgrown' ? 0.06 : n.stage === 'mature' ? 0.04 : 0.015;
          if (below && below !== B.crystal_cluster && hh < pr * deepF) { const len = Math.round((2 + hh * 60) * deepF * (n.stage === 'young' ? 0.5 : 1)); for (let k = 0; k < len && y + k < H && d[i + (k << 8)] === 0; k++) d[i + (k << 8)] = k === len - 1 ? B.crystal_cluster : B.cave_crystal; }
          else if (below && hh < pr * 3) d[i] = B.crystal_cluster;
          else if (above && hh > 1 - pr * 1.5) d[i] = B.crystal_cluster;
        }
      }
      // the shard altar at the heart of the growth
      if (n.stage === 'overgrown' && inC(n.x, n.z)) {
        const fy = Math.round(n.y - n.ry * 0.72);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (inC(n.x + a, n.z + b)) { d[I(n.x + a, fy, n.z + b)] = B.lumen_bricks; d[I(n.x + a, fy + 1, n.z + b)] = 0; }
        d[I(n.x, fy + 1, n.z)] = B.lumen_pillar; d[I(n.x, fy + 2, n.z)] = B.cave_crystal; d[I(n.x, fy + 3, n.z)] = B.crystal_cluster;
        if (inC(n.x + 1, n.z)) d[I(n.x + 1, fy + 1, n.z)] = B.chest;
        if (inC(n.x - 1, n.z)) d[I(n.x - 1, fy + 1, n.z)] = B.lore_tablet;
      }
      // buds: small closed geodes in the rock around young halls
      for (const bd of n.buds) {
        if (bd.x + 6 < ox || bd.x - 6 > ox + 15 || bd.z + 6 < oz || bd.z - 6 > oz + 15) continue;
        for (let x = Math.floor(bd.x - bd.r); x <= bd.x + bd.r; x++) for (let z = Math.floor(bd.z - bd.r); z <= bd.z + bd.r; z++) for (let y = Math.floor(bd.y - bd.r); y <= bd.y + bd.r; y++) {
          if (!inC(x, z) || y < 2 || y >= H) continue;
          const dd = Math.hypot(x - bd.x, y - bd.y, z - bd.z);
          if (dd > bd.r) continue;
          d[I(x, y, z)] = dd > bd.r - 1 ? (B.smooth_basalt ?? B.polished_duskstone) : dd > bd.r - 2 ? (B.calcite ?? B.cave_crystal) : (hash3(x, y, z, 79) < 0.3 ? B.crystal_cluster : 0);
        }
      }
    }
    // the Keepers' shaft: a stair well from the entrance hall up to the sealed circle
    shaft(d, N.entrance, ox, oz, I, inC, H, true);
    // the breach: a ragged crystal chimney to the surface
    shaft(d, N.breach, ox, oz, I, inC, H, false);
  }
}
function shaft(d, e, ox, oz, I, inC, H, built) {
  if (e.x + 6 < ox || e.x - 6 > ox + 15 || e.z + 6 < oz || e.z - 6 > oz + 15) return;
  const R = built ? 2.5 : 2;
  for (let x = e.x - 4; x <= e.x + 4; x++) for (let z = e.z - 4; z <= e.z + 4; z++) {
    if (!inC(x, z)) continue;
    const dd = Math.hypot(x - e.x, z - e.z);
    for (let y = e.fromY; y <= Math.min(H - 1, e.y + (built ? -1 : 0)); y++) {
      const i = I(x, y, z), wob = built ? 0 : Math.sin(y * 0.4) * 1.2;
      if (dd <= R + wob * 0.5) {
        if (built) { const ang = Math.atan2(z - e.z, x - e.x), step = ((Math.round((ang + Math.PI) / (Math.PI / 4)) - y) % 8 + 8) % 8; d[i] = dd > 1.2 && step === 0 ? B.stone_bricks : 0; }
        else d[i] = 0;
      } else if (dd <= R + 1.5 + wob * 0.5) d[i] = built ? (hash3(x, y, z, 81) < 0.3 ? B.mossy_stone_bricks : B.stone_bricks) : B.cave_crystal;
    }
  }
}
