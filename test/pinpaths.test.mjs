// A release's index.html names its own build folder for every asset (tools/pinpaths.mjs, npm run iter): a page that
// loads while the publisher moves the /emberwild/ symlink keeps fetching its own chunks, workers and wasm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pinPaths } from '../tools/pinpaths.mjs';
const html = '<link rel="stylesheet" href="style.css?v=v1.2.3">\n<link rel="modulepreload" href="dist/chunk-AB.js">\n<script type="module" src="dist/main.js?v=v1.2.3"></script><a href="version.txt">';
test('pinpaths: dist and style point into /_iter/<V>/ for releases', () => {
  const o = pinPaths(html, 'v1.2.3');
  assert.match(o, /href="\/_iter\/v1\.2\.3\/style\.css\?v=v1\.2\.3"/);
  assert.match(o, /href="\/_iter\/v1\.2\.3\/dist\/chunk-AB\.js"/);
  assert.match(o, /src="\/_iter\/v1\.2\.3\/dist\/main\.js\?v=v1\.2\.3"/);
  assert.match(o, /href="version\.txt"/, 'the update check still asks the live folder');
});
test('pinpaths: local bundles (shot-shared) keep relative paths', () => { assert.equal(pinPaths(html, 'shot-shared'), html); });
