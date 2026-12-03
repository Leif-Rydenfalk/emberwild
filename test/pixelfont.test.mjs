// Every word the player sees is in the pixel font (R260, Leif: "We need pixel interfces"): no system font in the game's
// own pages. Developer tools and the audio studio are not covered.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = ['index.html', 'style.css', ...walk('src').filter((f) => /\.js$/.test(f) && !/^src\/(audio|devtools|editor)\//.test(f))];
// a font declaration (CSS font / font-family, canvas .font) that starts with a system face
const SYSTEM = /(?:\bfont(?:-family)?\s*:|\.font\s*=\s*['"`])\s*(?:(?:bold|italic|\d00)\s+)?(?:[\d.]+px(?:\/[\d.]+)?\s+)?(?:ui-monospace|monospace|system-ui|sans-serif|serif|Arial|Helvetica)\b/;

test('no player-visible text asks for a system font first', () => {
  const bad = files.flatMap((f) => fs.readFileSync(path.join(root, f), 'utf8').split('\n').map((l, i) => (SYSTEM.test(l) ? `${f}:${i + 1}` : '')).filter(Boolean));
  assert.deepEqual(bad, []);
});
