// Allow Cheats (src/cheats.js): cheat commands, the editor and the devtools need the world's switch; the switch
// marks the world; older worlds migrate to cheats on; in multiplayer operators have cheats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHEAT_COMMANDS, isCheatCommand, cheatsOn, migrateCheats, setCheats, installCheats } from '../src/cheats.js';
import { Editor } from '../src/editor/index.js';
import { Devtools } from '../src/devtools/index.js';

function fakeGame(meta) {
  const ran = [], said = [];
  const g = { meta, ran, said, ui: { chat: (m) => said.push(m) }, mods: { commands: { hello: { fn() {} }, nuke: { fn() {}, cheat: true } } }, player: { mode: 'creative' }, playing: true,
    command(text) { ran.push(text); return true; } };
  installCheats(g);
  return g;
}

test('which commands are cheats', () => {
  for (const c of ['restore', 'gamemode', 'give', 'tp', 'time', 'weather', 'gamerule', 'surface', 'structure', 'spawn', 'summon', 'effect', 'enchant', 'xp', 'kill', 'fill', 'clone']) assert.ok(CHEAT_COMMANDS.has(c), c);
  assert.ok(isCheatCommand('/give stone 64')); assert.ok(isCheatCommand('/TP 1 2 3'));
  for (const t of ['/help', '/seed', '/mods', '/stats', 'hello there', '/hello']) assert.ok(!isCheatCommand(t, { commands: { hello: {} } }), t);
  assert.ok(isCheatCommand('/nuke', { commands: { nuke: { cheat: true } } }), 'a mod command can say it is a cheat');
});

test('gating: without cheats a cheat command is refused, other commands and chat run; with cheats all run', () => {
  const g = fakeGame({ name: 'w', cheats: false });
  assert.equal(g.command('/restore'), false); assert.equal(g.command('/gamemode creative'), false); assert.equal(g.command('/nuke'), false);
  g.command('/help'); g.command('/seed'); g.command('hi'); g.command('/hello');
  assert.deepEqual(g.ran, ['/help', '/seed', 'hi', '/hello']); assert.match(g.said[0], /cheats are off/);
  setCheats(g, true); g.command('/restore'); g.command('/tp 0 80 0');
  assert.deepEqual(g.ran.slice(-2), ['/restore', '/tp 0 80 0']); assert.equal(g.meta.cheatsUsed, true, 'the world is marked');
  setCheats(g, false); assert.equal(g.command('/give stone'), false); assert.equal(g.meta.cheatsUsed, true, 'the mark stays');
});

test('migration: older worlds get cheats on and are marked; new worlds keep their choice', () => {
  const old = migrateCheats({ name: 'Leif', seed: '1' }, false); assert.equal(old.cheats, true); assert.equal(old.cheatsUsed, true);
  const fresh = migrateCheats({ name: 'new', cheats: false }, true); assert.equal(fresh.cheats, false); assert.equal(fresh.cheatsUsed, undefined);
  const freshOn = migrateCheats({ name: 'new', cheats: true }, true); assert.equal(freshOn.cheatsUsed, true);
  const kept = migrateCheats({ name: 'later', cheats: false }, false); assert.equal(kept.cheats, false, 'a world saved with cheats off stays off');
  assert.equal(migrateCheats({ cheats: undefined }, true).cheats, false, 'a new world without a choice starts off');
});

test('multiplayer: the server decides (operators), the client does not gate', () => {
  const g = fakeGame({ cheats: false });
  g.net = { welcome: { op: true } }; assert.ok(cheatsOn(g));
  g.net.welcome.op = false; assert.ok(!cheatsOn(g));
  g.command('/give stone'); assert.equal(g.ran.at(-1), '/give stone', 'sent on: the server refuses non-operators itself');
});

test('the editor and the devtools need cheats', () => {
  const g = fakeGame({ cheats: false });
  const ed = new Editor(g), dev = new Devtools(g);
  assert.equal(ed.allowed(), false); assert.equal(dev.allowed(), false);
  setCheats(g, true); assert.equal(ed.allowed(), true); assert.equal(dev.allowed(), true);
  g.player.mode = 'survival'; assert.equal(ed.allowed(), false, 'the editor also needs creative');
});
