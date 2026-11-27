#!/usr/bin/env node
// Emberwild multiplayer server (headless, authoritative).
//   node server-mp/main.js [--world NAME] [--seed SEED] [--host 127.0.0.1] [--port 8766] [--mode survival]
// Environment: EW_MP_PASSWORD (optional join password), EW_MP_OPS (comma-separated operator names; with
// none set, the first player ever to join becomes operator). World data: server-mp/worlds/<NAME>/.
// SIGINT / SIGTERM save the world and close every connection before exiting.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MPServer } from './lib/server.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const name = arg('world', process.env.EW_MP_WORLD || 'emberwild');
if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) { console.error('world name: letters, digits, _ and -'); process.exit(2); }
const srv = new MPServer({
  name, dir: path.join(HERE, 'worlds', name),
  seed: arg('seed', process.env.EW_MP_SEED || String((Math.random() * 1e9) | 0)),
  mode: arg('mode', 'survival'),
  host: arg('host', process.env.EW_MP_HOST || '127.0.0.1'),
  port: +arg('port', process.env.EW_MP_PORT || 8766),
  password: process.env.EW_MP_PASSWORD || '',
  ops: (process.env.EW_MP_OPS || '').split(',').map(s => s.trim()).filter(Boolean),
});
await srv.start();
let stopping = false;
const stop = async (sig) => { if (stopping) return; stopping = true; console.log(`[mp] ${sig}: saving`); try { await srv.stop(); } finally { process.exit(0); } };
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('uncaughtException', (e) => console.error('[mp] uncaught', e.stack || e));
process.on('unhandledRejection', (e) => console.error('[mp] unhandled', e?.stack || e));
