// Allow Cheats (classic): a per-world switch. Chosen when a world is begun (the ⚑ on the title screen, off by
// default) and opened later from the pause screen; once on, the world is marked as having used cheats
// (meta.cheatsUsed: recorded, nothing is taken away, as in the classic game). Cheat commands, the editor and the
// devtools need it. In multiplayer the server decides: operators have cheats, everyone else does not.
// Worlds from before the switch existed get cheats on (they already used /restore and /surface).
export const CHEAT_COMMANDS = new Set(['restore', 'gamemode', 'give', 'tp', 'teleport', 'time', 'weather', 'gamerule', 'surface', 'structure', 'spawn', 'summon',
  'effect', 'enchant', 'xp', 'experience', 'kill', 'fill', 'clone', 'setblock', 'heal', 'dim', 'difficulty', 'ed', 'sel', 'undo', 'redo', 'locate']);
export const commandName = (text) => String(text || '').trim().replace(/^\//, '').split(/\s+/)[0].toLowerCase();
export const isCheatCommand = (text, mods) => String(text).startsWith('/') && (CHEAT_COMMANDS.has(commandName(text)) || !!mods?.commands?.[commandName(text)]?.cheat);
export function cheatsOn(g) {
  if (g?.net) return !!g.net.welcome?.op;   // the server's say: operators
  return !!g?.meta?.cheats;
}
// a world's meta when it is opened: new worlds keep what they were begun with, older ones get cheats on
export function migrateCheats(meta, isNew) {
  if (!meta) return meta;
  if (meta.cheats === undefined) { meta.cheats = !isNew; if (!isNew) meta.cheatsUsed = true; }
  if (meta.cheats) meta.cheatsUsed = true;
  return meta;
}
export function setCheats(g, on) { if (!g.meta) return false; g.meta.cheats = !!on; if (on) g.meta.cheatsUsed = true; g.saveDirty = true; return g.meta.cheats; }
// wrap game.command: a cheat command without cheats is refused with one glyph line
export function installCheats(g) {
  if (g._cheatsInstalled) return g.command;
  g._cheatsInstalled = true;
  const run = g.command.bind(g);
  g.command = function (text) {
    if (!g.net && isCheatCommand(text, g.mods) && !cheatsOn(g)) { g.ui?.chat?.('⚑ ✕ cheats are off in this world (pause: ⚑)', 'sys'); return false; }
    return run(text);
  };
  return g.command;
}
