// released 2026-12-03 22:15 with the store-pile duplication fix (802ed7e)
// A one-time full reset (Leif 2026-12-03: "so reset the world and my inventory i dont care abotu any of it. reset
// everything once"). Opening the game with ?reset=all, after one confirm, deletes this browser's worlds, caches,
// settings and cached profile, then loads the game clean. Kept: the player name and the multiplayer token and grant
// (identity, not game data). The server's copy of a profile is separate (saves/.profiles/<name>).
const KEEP = new Set(['ew-player-name', 'ew-mp-grant', 'ew-mp-token']);
export const RESET_DBS = ['emberwild', 'emberwild-imported', 'ew-lod', 'ew-gencache', 'ew-atlas-cache'];
export const wantsReset = (search) => /[?&]reset=all(&|$)/.test(search || '');
export function clearStorage(ls) {
  const gone = [];
  for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith('ew-') && !KEEP.has(k)) gone.push(k); }
  for (const k of gone) ls.removeItem(k);
  return gone;
}
const drop = (idb, name) => new Promise((res) => {
  const r = idb.deleteDatabase(name);
  r.onsuccess = () => res(true); r.onerror = () => res(false); r.onblocked = () => res(false);
});
export async function resetAll(env = globalThis) {
  const ok = env.confirm('Reset everything? All worlds, your inventory and settings in this browser are deleted for good.');
  if (!ok) { env.location.replace(env.location.pathname); return false; }
  let clean = true;
  for (const n of RESET_DBS) clean = (await drop(env.indexedDB, n)) && clean;
  clearStorage(env.localStorage);
  try { env.sessionStorage.removeItem('ew-resume'); } catch {}
  if (!clean) env.alert('Some data is still open in another tab. Close every other Emberwild tab, then open the reset link again.');
  env.location.replace(env.location.pathname);   // the link works once: the address is clean afterwards
  return clean;
}
