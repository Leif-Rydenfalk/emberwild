// World import worker: reads a classic world (folder files or a .zip), writes full imported sections
// to IndexedDB (src/mcimport/store.js) region by region and posts progress, then the world pieces.
// Every finished region is also kept as a part of the job, so an interrupted import resumes where it stopped.
// Entry point next to worker.js so the dev URL and the bundled dist/ URL agree.
import './gameplay_blocks.js';
import './flora.js';      // flora families (planks, logs, leaves) for the wood mapping
import { importWorld } from './mcimport/importer.js';
import { zipEntries } from './mcimport/zip.js';
import { putColumns, deleteImported, getJob, putJob, putPart, getParts, deleteJob } from './mcimport/store.js';

onmessage = async (e) => {
  const m = e.data;
  if (m.t !== 'start') return;
  try {
    let files;
    if (m.zip) files = await zipEntries(m.zip);
    else files = m.files.map(({ path, file }) => ({ path, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) }));
    const fp = m.fp, radius = m.radius ?? Infinity;
    const job = fp ? await getJob(fp) : null;
    let resume = [];
    if (job && job.world === m.world && job.radius === radius) { resume = await getParts(fp); postMessage({ t: 'resume', regions: resume.length }); }
    else { await deleteImported(m.world); if (fp) { await deleteJob(fp); await putJob(fp, { world: m.world, started: Date.now(), radius }); } }
    let last = 0;
    const r = await importWorld(files, {
      radius, resume,
      sink: rows => putColumns(m.world, rows),
      onRegion: fp ? (key, part) => putPart(fp, key, part) : null,
      onProgress: (p) => { const now = Date.now(); if (now - last > 120 || p.done >= 1) { last = now; postMessage({ t: 'progress', ...p }); } },
    });
    if (fp) await deleteJob(fp);
    postMessage({ t: 'done', r });
  } catch (err) {
    postMessage({ t: 'error', msg: String(err && err.message || err) });
  }
};
