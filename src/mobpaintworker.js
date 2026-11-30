// The mob paint worker (src/mobpaint.js starts it): paints every mob look's part nets (src/mobs/art/look.js, the same
// painter the main thread uses) and sends them back one species at a time, so a mob's first spawn only places its
// sheet in the atlas (performance round 4: painting was up to 230 ms a species and ~1 s for a chunk's first herds in
// one tick). 'want' moves a species to the front. It closes itself when everything is painted (a few MB, ~1 s).
import ANIMALS from './mobs/art/species/animals.js';
import MONSTERS from './mobs/art/species/monsters.js';
import PEOPLE from './mobs/art/species/people.js';
import GOLEM from './mobs/art/species/golem.js';
import FOREST from './mobs/art/species/forest.js';
import { paintLook } from './mobs/art/look.js';

const SPECIES = Object.assign({}, ANIMALS, MONSTERS, PEOPLE, GOLEM, FOREST);
let queue = [], running = false;
const pump = async () => {
  if (running) return; running = true;
  while (queue.length) {
    const id = queue[0][0], batch = [], bufs = [];
    for (let i = 0; i < queue.length;) {   // the rest of this species' looks queued so far, in order
      if (queue[i][0] !== id) { i++; continue; }
      const [, v, o] = queue.splice(i, 1)[0], sp = SPECIES[id]; if (!sp) continue;
      try {
        const r = paintLook(sp, v, o), nets = r.nets.map(([, n]) => ({ data: n.data, glow: n.glow }));
        for (const n of nets) { bufs.push(n.data.buffer); if (n.glow) bufs.push(n.glow.buffer); }
        batch.push([r.key, nets]);
      } catch (e) { batch.push([id + ':' + v + ':' + o, null]); }
      if (batch.length >= 12) break;
    }
    self.postMessage({ looks: batch }, bufs);
    await new Promise((r) => setTimeout(r, 0));   // a 'want' can come in between
  }
  running = false;
  self.postMessage({ done: true });
};
self.onmessage = (e) => {
  const m = e.data;
  if (m.order) { queue = m.order.slice(); pump(); }
  if (m.want) { const front = queue.filter(q => q[0] === m.want); if (front.length) { queue = front.concat(queue.filter(q => q[0] !== m.want)); } }
};
