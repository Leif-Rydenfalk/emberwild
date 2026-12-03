// Bark stacks (R307), a fire block (R299) and torches on posts (R354) on a stone floor in front of the camera.
// `node tools/gfxshot.mjs 0,_,0,0,0,13500 --setup tools/gfx/scenes/art4.js`
const { BY_NAME: B } = await import('./src/blocks.js').catch(() => import(new URL('src/blocks.js', location.href).href));
const g = window.game, w = g.world, p = g.player;
const fx = 0, fz = -1, cx = Math.floor(p.pos.x), cz = Math.floor(p.pos.z) - 9, y = Math.floor(p.pos.y) + 30;
for (let x = -9; x <= 9; x++) for (let z = -4; z <= 12; z++) { w.set(cx + x, y - 1, cz + z, B.stone_bricks); for (let h = 0; h < 12; h++) w.set(cx + x, y + h, cz + z, 0); }
['birch_log', 'pine_log', 'oak_log'].forEach((n, i) => { for (let h = 0; h < 9; h++) for (let a = 0; a < 2; a++) w.set(cx - 6 + i * 3 + a, y + h, cz, B[n]); });
w.set(cx + 3, y, cz + 2, B.fire_0);
w.set(cx + 5, y, cz + 3, B.torch); w.set(cx + 1, y, cz + 4, B.torch);
if (B.soul_torch) w.set(cx + 6, y, cz + 1, B.soul_torch);
p.pos.set(cx + 0.5 - fx * 3, y + 1.8, cz + 9.5); p.prev?.copy?.(p.pos); p.yaw = 0; p.pitch = -0.02;
return [cx, y, cz];
