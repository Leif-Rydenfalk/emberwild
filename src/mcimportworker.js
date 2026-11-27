// World import worker: reads a classic world (folder files or a .zip), writes full imported sections
// to IndexedDB (src/mcimport/store.js) region by region and posts progress, then the world pieces.
// Entry point next to worker.js so the dev URL and the bundled dist/ URL agree.
import './gameplay_blocks.js';
import './flora.js';      // flora families (planks, logs, leaves) for the wood mapping
import { importWorld } from './mcimport/importer.js';
import { zipEntries } from './mcimport/zip.js';
import { putColumns, deleteImported } from './mcimport/store.js';

onmessage = async (e) => {
  const m = e.data;
  if (m.t !== 'start') return;
  try {
    let files;
    if (m.zip) files = await zipEntries(m.zip);
    else files = m.files.map(({ path, file }) => ({ path, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) }));
    await deleteImported(m.world);
    let last = 0;
    const r = await importWorld(files, {
      sink: rows => putColumns(m.world, rows),
      onProgress: (p) => { const now = Date.now(); if (now - last > 120 || p.done >= 1) { last = now; postMessage({ t: 'progress', ...p }); } },
    });
    postMessage({ t: 'done', r });
  } catch (err) {
    postMessage({ t: 'error', msg: String(err && err.message || err) });
  }
};
