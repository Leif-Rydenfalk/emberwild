// Player profiles and shared worlds on the ops-1 server (server/src/main.rs profile_api / worlds_list).
// No passwords yet (Leif 2026-11-27): you pick your name; the name is your user id. The profile holds what
// travels with you into any world: inventory, armour, offhand, XP, known recipes and enchantments, effects,
// books learned, a settings baseline and the last world. Every write is a new version on the server (history,
// restore by time); this browser keeps a cached copy, and the newer of the two wins.
//
// API base: the page's own origin when it serves /api (ops-1, the tailnet https URL), else the public server,
// so a local copy (http://localhost:8000 on Leif's Mac) still uses the shared saves.
export const PUBLIC_API = 'http://135.181.250.234:8090';
const raw = () => globalThis.__ewFetch || globalThis.fetch;
let baseP = null;
export function apiBase() {
  if (baseP) return baseP;
  baseP = (async () => {
    try { const q = new URLSearchParams(globalThis.location?.search || '').get('api'); if (q) return q.replace(/\/$/, ''); } catch {}
    if (!globalThis.location || !/^https?:/.test(location.protocol)) return PUBLIC_API;
    try {
      const r = await raw()('/api/profiles', { cache: 'no-store' });
      if (r.ok && /json/.test(r.headers.get('content-type') || '')) return '';
    } catch {}
    return PUBLIC_API;
  })();
  return baseP;
}
export async function api(path, opts) {
  const b = await apiBase();
  return raw()(b + path, opts);
}
const getJSON = async (path) => { try { const r = await api(path, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; } };

// ---------- who you are ----------
const NAME_KEY = 'ew-player-name';
export function currentName() { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } }
export function cleanName(n) { return String(n || '').replace(/[^\p{L}\p{N} \-_.']/gu, '').trim().slice(0, 32); }
export function setName(n) { n = cleanName(n); try { if (n) localStorage.setItem(NAME_KEY, n); else localStorage.removeItem(NAME_KEY); } catch {} return n; }
export async function listProfiles() { return (await getJSON('/api/profiles')) || []; }

// ---------- the profile ----------
const cacheKey = (n) => 'ew-profile:' + n.toLowerCase();
function cached(name) { try { return JSON.parse(localStorage.getItem(cacheKey(name)) || 'null'); } catch { return null; } }
function cache(p) { try { localStorage.setItem(cacheKey(p.name), JSON.stringify(p)); } catch {} }
// newest of server and browser copy (null: neither has one; undefined: unknown, the server could not be asked)
export async function loadProfile(name, { before } = {}) {
  name = cleanName(name); if (!name) return null;
  const q = '/api/profile?name=' + encodeURIComponent(name) + (before ? '&before=' + Math.floor(before) : '');
  let srv = null, reached = false;
  try { const r = await api(q, { cache: 'no-store' }); reached = r.ok || r.status === 404; if (r.ok) srv = await r.json(); } catch {}
  if (before) return srv;
  const loc = cached(name);
  if (!reached && !loc) return undefined;   // unknown (server unreachable, nothing cached): never treat as a new player
  const best = !srv ? loc : !loc ? srv : (loc.at || 0) > (srv.at || 0) ? loc : srv;
  if (best && best === loc && srv !== loc) saveProfile(best).catch(() => {});   // the server missed a write: send it
  return best;
}
export async function saveProfile(p) {
  if (!p?.name) return false;
  cache(p);
  try { const r = await api('/api/profile?name=' + encodeURIComponent(p.name), { method: 'POST', body: JSON.stringify(p), keepalive: JSON.stringify(p).length < 60000 }); return r.ok; } catch { return false; }
}
export async function profileHistory(name) { return (await getJSON('/api/profilehist?name=' + encodeURIComponent(cleanName(name)))) || []; }

// what of the player travels between worlds (position, health, food, spawn stay with the world)
const CARRY = ['inv', 'armor', 'offhand', 'xp', 'level', 'known', 'seen', 'tried', 'knownEnch', 'pot', 'knowledge', 'fx', 'sel'];
export function profileFrom(name, ser, { settings, world } = {}) {
  const player = {}; for (const k of CARRY) if (ser[k] !== undefined) player[k] = ser[k];
  return { v: 1, name, at: Date.now(), player, settings: settings || null, lastWorld: world || null };
}
// the world's own player record with the profile's carried state laid over it
export function overlay(ser, prof) {
  const o = { ...ser };
  for (const k of CARRY) if (prof?.player?.[k] !== undefined) o[k] = prof.player[k];
  return o;
}

// ---------- shared worlds ----------
export async function listServerWorlds() { return (await getJSON('/api/worlds')) || []; }
