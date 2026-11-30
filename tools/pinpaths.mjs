// Pin a release's index.html to its own build folder (npm run iter, releases only: V = v<digits>...).
//   node tools/pinpaths.mjs <V> <index.html>
// The live page is /emberwild/, a symlink that the publisher moves to the next _iter/<V>/ build. Pages that were
// loading while it moved fetched the old build's chunks, worker and core wasm from the new folder and got 404s
// (2026-11-29). Every asset URL in the page now names its build: dist/... -> /_iter/<V>/dist/..., style.css ->
// /_iter/<V>/style.css; the modules' own URLs (import.meta.url: chunks, workers, pkg/*.wasm) follow main.js, so a
// page keeps loading its own files after the symlink moves. Old builds stay served (npm run prune keeps six).
// Document-relative fetches (version.txt for the update glyph, mods/) still go through /emberwild/ on purpose.
import fs from 'fs';
export function pinPaths(html, V) {
  if (!/^v\d/.test(V)) return html;                       // shot bundles and other local builds keep relative paths
  return html.replace(/(src|href)="dist\//g, `$1="/_iter/${V}/dist/`).replace(/href="style\.css/g, `href="/_iter/${V}/style.css`);
}
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const [V, f] = process.argv.slice(2);
  if (!V || !f) { console.error('usage: node tools/pinpaths.mjs <V> <index.html>'); process.exit(2); }
  fs.writeFileSync(f, pinPaths(fs.readFileSync(f, 'utf8'), V));
}
