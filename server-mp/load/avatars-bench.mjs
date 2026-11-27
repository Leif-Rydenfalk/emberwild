#!/usr/bin/env node
// Client-side cost of many visible players: CPU per frame for src/net/avatars.js (easing, limb swing,
// 16 detailed figures + instanced parts for the rest) and for decoding their 10 Hz snapshots.
// GPU cost is not measured here (no WebGL in node); draw calls are reported instead.
import '../lib/hooks.js';
import * as THREE from '../../vendor/three.module.js';
import { Avatars } from '../../src/net/avatars.js';
import { SnapBuilder, decodeSnap, KIND } from '../../src/net/protocol.js';

const out = [];
for (const N of [10, 100, 500, 1000, 2000]) {
  const scene = new THREE.Scene(), av = new Avatars(scene), cam = new THREE.Vector3(0, 70, 0);
  const st = Array.from({ length: N }, (_, i) => ({ id: 0xF0000000 + i, kind: KIND.player, type: 'p' + i, x: (Math.random() - 0.5) * 300, y: 64, z: (Math.random() - 0.5) * 300, yaw: 0, pitch: 0, hp: 20, flags: 4 }));
  for (const s of st) { av.add(s.id, s.type); av.update(s.id, s); }
  const base = new Map(), cli = new Map();
  let snapMs = 0, frameMs = 0, bytes = 0; const F = 120;
  for (let f = 0; f < F; f++) {
    if (f % 6 === 0) {   // a 10 Hz snapshot at 60 fps
      for (const s of st) { s.x += Math.sin(f + s.id) * 0.4; s.z += Math.cos(f + s.id) * 0.4; s.yaw += 0.05; }
      const b = new SnapBuilder(f, base); for (const s of st) b.put(s); const u8 = b.finish(); bytes += u8.byteLength;
      const t = performance.now(); const r = decodeSnap(u8, cli); for (const id of r.updated) av.update(id, cli.get(id)); snapMs += performance.now() - t;
    }
    const t = performance.now(); av.render(1 / 60, cam); frameMs += performance.now() - t;
  }
  const draws = 6 + Math.min(N, 16) * 7;
  out.push({ players: N, renderMsPerFrame: +(frameMs / F).toFixed(3), snapDecodeMsPerFrame: +(snapMs / F).toFixed(3), drawCalls: draws, snapKBs: +(bytes / (F / 60) / 1024).toFixed(1), full: av.stats.full, instanced: av.stats.instanced });
}
console.table(out);
