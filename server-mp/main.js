#!/usr/bin/env node
// Emberwild multiplayer server (headless, authoritative).
//   node server-mp/main.js [--world NAME] [--seed SEED] [--host 127.0.0.1] [--port 8766] [--mode survival]
// Environment: EW_MP_PASSWORD (optional join password), EW_MP_OPS (comma-separated operator names; with
// none set, the first player ever to join becomes operator). World data: server-mp/worlds/<NAME>/.
// SIGINT / SIGTERM save the world and close every connection before exiting.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MPServer } from './lib/server.js';
import { Gateway } from './lib/gateway.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const name = arg('world', process.env.EW_MP_WORLD || 'emberwild');
if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) { console.error('world name: letters, digits, _ and -'); process.exit(2); }
// --workers N (N >= 1): gateway + N region servers in worker threads (for hundreds to thousands of players);
// without it one process does everything (fine for a few dozen)
const workers = +arg('workers', process.env.EW_MP_WORKERS || 0);
// node server-mp/main.js grant --world NAME --name PLAYER [--op] [--days 365] [--page URL]: print a player's grant link
// (lib/grants.js; signed with the world's key in worlds/NAME/grant-key.pem). Revoke: add its nonce to
// worlds/NAME/revoked-grants.json.
if (process.argv[2] === 'grant') {
  const { worldKey, mint, grantLink, OP, JOIN } = await import('./lib/grants.js');
  const who = arg('name', ''); if (!who) { console.error('--name PLAYER'); process.exit(2); }
  const g = mint(worldKey(path.join(HERE, 'worlds', name)), { world: name, name: who, abilities: process.argv.includes('--op') ? [OP, JOIN] : [JOIN], ttlS: Math.round(+arg('days', 365) * 86400) });
  console.log(grantLink(arg('page', 'https://play.ce-net.com/emberwild/'), g));
  process.exit(0);
}
const opts = {
  name, dir: path.join(HERE, 'worlds', name),
  seed: arg('seed', process.env.EW_MP_SEED || String((Math.random() * 1e9) | 0)),
  mode: arg('mode', 'survival'),
  host: arg('host', process.env.EW_MP_HOST || '127.0.0.1'),
  port: +arg('port', process.env.EW_MP_PORT || 8766),
  password: process.env.EW_MP_PASSWORD || '',
  ops: (process.env.EW_MP_OPS || '').split(',').map(s => s.trim()).filter(Boolean),
  cell: +arg('cell', 256), lock: process.argv.includes('--lock'), autosaveTicks: +arg('autosave', 200), backupDir: path.join(HERE, '..', 'saves', 'mp-backups', name), genThreads: +arg('gen-threads', workers ? 1 : 0), simR: +arg('simr', workers ? 3 : 4), vr: +arg('vr', workers ? 1 : 2),
};
const srv = workers > 0 ? new Gateway({ ...opts, workers }) : new MPServer(opts);
await srv.start();
let stopping = false;
const stop = async (sig) => { if (stopping) return; stopping = true; console.log(`[mp] ${sig}: saving`); try { await srv.stop(); } finally { process.exit(0); } };
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('uncaughtException', (e) => console.error('[mp] uncaught', e.stack || e));
process.on('unhandledRejection', (e) => console.error('[mp] unhandled', e?.stack || e));
