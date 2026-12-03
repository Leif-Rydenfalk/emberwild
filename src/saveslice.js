// The autosave as budgeted pieces (performance round 7; QA: tick:main.save 179 ms on the live v0.53.134). Same data as
// main.js saveWorld, written the same way (src/save.js splitAll, chunkSlicer), but one step per budget slice:
//   head (player, flags) -> each system's save() -> meta assembled -> one small put per changed system record
//   -> the meta record last -> changed sections in batches -> pinned sections -> server backup -> profile
// Each step is timed into the budget report as save.<step>. A full saveWorld() (quit, reload, context loss) cancels a
// running sliced save and writes everything at once, as before.
import * as Save from './save.js';

export async function startSlicedSave(g) {
  const meta = g.meta, BG = g.budget;
  if (!meta || !BG?.add) return false;
  const d = await Save.openDb();
  const sv = { cancelled: false, cancel() { this.cancelled = true; } };
  const timed = (name, fn) => { const t0 = performance.now(); try { return fn(); } finally { BG.rec('save.' + name, performance.now() - t0, true); } };
  const sysList = g.systems.filter(s => s.save), sysOut = {};
  let head = null, wait = null, rec = null, pend = [], chunks = null;
  const q = [];   // steps: functions; one that returns a promise holds the queue until it settles
  q.push(() => timed('head', () => { head = { played: Date.now(), time: g.time, ticks: g.ticks, player: g.player.serialize(), adv: g.adv.s, sched: g.sched.map(e => [e[0] - g.schedNow(), e[1], e[2], e[3], e[4]]),
    dim: g.world.dim, be: Object.fromEntries(g.blockEntities), enchantSeed: g.enchantSeed, dawnRestored: g.dawnRestored, flags: g.flags, mode: g.player.mode }; }));
  for (const s of sysList) q.push(() => timed(s.name, () => { sysOut[s.name] = s.save(); }));
  q.push(() => timed('assemble', () => {
    Object.assign(meta, head, { systems: sysOut });
    const sp = Save.splitAll(meta); rec = sp.rec;
    q.unshift(...sp.out.map(([key, v]) => () => timed('sys', () => { pend.push(Save.putNow(d, 'chunks', [[key, v]]).then(() => Save.sysMarkWritten(key, v))); })),
      () => Promise.all(pend), () => timed('meta', () => Save.putNow(d, 'worlds', [[undefined, rec]])), () => { chunks = Save.chunkSlicer(d, meta.name, g.world.modified); });
  }));
  q.push(null);   // the chunk scan runs here until the slicer has been through every section
  const tail = [
    () => { if (g.world.pinNew?.size) { const only = new Set(g.world.pinNew); g.world.pinNew.clear(); return timed('full', () => Save.saveFull(meta.name, g.world.pinned, only)).catch(e => { console.error('saveFull', e); for (const k of only) g.world.pinNew.add(k); }); } },
    () => timed('backup', () => g.world.serverBackup?.(meta)),
    () => timed('profile', () => g.saveProfile()),
  ];
  return new Promise((res, rej) => {
    const fin = (ok, err) => { if (err) rej(err); else res(ok); };
    const job = (deadline) => {
      if (sv.cancelled) { fin(true); return false; }
      if (wait) return true;
      const fail = (e) => { wait = null; sv.cancelled = true; fin(false, e); };
      try {
        do {
          if (!q.length) { g.saveDirty = false; fin(true); return false; }
          if (q[0] === null) {
            if (chunks.step(deadline)) return true;
            q.shift(); wait = chunks.done().then(() => { wait = null; }, fail); q.push(...tail); return true;
          }
          const r = q.shift()();
          if (r && typeof r.then === 'function') { wait = r.then(() => { wait = null; }, fail); return true; }
        } while (performance.now() < deadline && !sv.cancelled);
        return true;
      } catch (e) { fail(e); return false; }
    };
    if (!BG.add('save', job, 8)) { fin(false); return; }
    g._sv = sv;
  }).finally(() => { if (g._sv === sv) g._sv = null; });
}
