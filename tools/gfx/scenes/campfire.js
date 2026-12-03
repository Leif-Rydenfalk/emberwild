// A lit, a spent and a soul campfire on a stone floor right in front of the camera (R164, R299). For
// `node tools/gfxshot.mjs 0,_,18,0,-0.45,18500 --setup tools/gfx/scenes/campfire.js`
const { BY_NAME: B } = await import('./src/blocks.js').catch(() => import(new URL('src/blocks.js', location.href).href));
const g = window.game, w = g.world, p = g.player;
const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
const cx = Math.floor(p.pos.x + fx * 6), cz = Math.floor(p.pos.z + fz * 6), y = Math.floor(p.pos.y) - 4;
for (let x = -6; x <= 6; x++) for (let z = -6; z <= 6; z++) { w.set(cx + x, y - 1, cz + z, B.stone_bricks); for (let h = 0; h < 8; h++) w.set(cx + x, y + h, cz + z, 0); }
const rx = -fz, rz = fx;
['campfire', 'campfire_out', 'soul_campfire'].forEach((n, i) => w.set(cx + Math.round(rx * (i - 1) * 2), y, cz + Math.round(rz * (i - 1) * 2), B[n]));
p.pos.set(cx + 0.5 - fx * 3.6, y + 0.6, cz + 0.5 - fz * 3.6); p.prev?.copy?.(p.pos); p.pitch = -0.45;
return [cx, y, cz];
