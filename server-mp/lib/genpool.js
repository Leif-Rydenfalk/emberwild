// Generation threads for one server (gen-worker.js). Sections are requested in small batches and land
// in the realm's HeadlessWorld when they come back; at most `max` are in flight.
// WorldGen keeps derived data for every column and cell it has seen (hundreds of MB after a few
// thousand far-apart columns, more than its own trimming frees), so a thread whose heap passes
// `recycleMB` is retired: a fresh one takes new requests, the old one finishes what it has and exits.
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Section } from '../../src/chunkstore.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export class GenPool {
  constructor(game, { threads = 1, max = 48, batch = 6, trimHeapMB = 160, recycleMB = 256 } = {}) {
    Object.assign(this, { game, max, batch, trimHeapMB, recycleMB });
    this.inflight = 0; this.rr = 0; this.recycled = 0; this.made = 0; this.ms = 0;
    this.workers = Array.from({ length: threads }, () => this.spawn());
  }
  spawn() {
    const w = new Worker(path.join(HERE, 'gen-worker.js'), { workerData: { seed: this.game.meta.seed, siteRules: this.game.meta.siteRules || 0, trimHeapMB: this.trimHeapMB }, resourceLimits: { maxOldGenerationSizeMb: Math.max(256, this.recycleMB * 2) } });
    w.pending = 0; w.made = 0; w.ms = 0; w.heapMB = 0;
    w.on('message', (m) => this.done(m, w));
    w.on('error', (e) => { this.game.log?.('[mp] gen thread error', e.stack || e); this.inflight -= w.pending; w.pending = 0; this.replace(w); });
    return w;
  }
  replace(w) {
    const i = this.workers.indexOf(w); if (i < 0) return;
    this.workers[i] = this.spawn(); this.recycled++;
    w.retiring = true; this.made += w.made; this.ms += w.ms;
    if (!w.pending) w.terminate();
  }
  room() { return this.max - this.inflight; }
  request(list) {
    for (let i = 0; i < list.length; i += this.batch) {
      const part = list.slice(i, i + this.batch), w = this.workers[this.rr++ % this.workers.length];
      this.inflight += part.length; w.pending += part.length;
      w.postMessage({ t: 'gen', list: part });
    }
  }
  done(m, w) {
    this.inflight -= m.list.length; w.pending -= m.list.length; w.made = m.made; w.ms = m.ms; w.heapMB = m.heapMB;
    for (const [dim, cx, cy, cz, msg] of m.list) this.game.worlds[dim]?.putSection(cx, cy, cz, Section.fromMsg(msg));
    if (w.retiring) { if (!w.pending) w.terminate(); return; }
    if (m.heapMB > this.recycleMB) this.replace(w);
  }
  stats() {
    let made = this.made, ms = this.ms; for (const w of this.workers) { made += w.made; ms += w.ms; }
    return { threads: this.workers.length, inflight: this.inflight, made, msPerSection: made ? +(ms / made).toFixed(2) : 0, heapMB: +this.workers.reduce((a, w) => a + (w.heapMB || 0), 0).toFixed(0), recycled: this.recycled };
  }
  async close() { await Promise.all(this.workers.map(w => w.terminate())); }
}
