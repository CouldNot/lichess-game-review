import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root));
const json = (file) => JSON.parse(read(file));
const published = process.argv[2];

function versionParts(version) {
  assert.match(version ?? '', /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,3}$/, 'Provide the version shown in the Chrome Web Store dashboard.');
  const parts = version.split('.').map(Number);
  while (parts.length < 4) parts.push(0);
  assert(parts.every((part) => part <= 65535), 'Invalid Chrome extension version.');
  return parts;
}

const manifest = json('extension/manifest.json');
const pkg = json('package.json');
const lock = json('package-lock.json');
const previous = versionParts(published);
const candidate = versionParts(manifest.version);
const firstDifference = candidate.findIndex((part, index) => part !== previous[index]);
assert(firstDifference >= 0 && candidate[firstDifference] > previous[firstDifference],
  `Release ${manifest.version} must be greater than published version ${published}.`);
assert.equal(pkg.version, manifest.version, 'Package and extension versions must match.');
assert.equal(lock.version, manifest.version, 'Package lock version must match.');
assert.equal(lock.packages[''].version, manifest.version, 'Root package lock version must match.');

assert.equal(manifest.action?.default_popup, 'settings.html', 'Toolbar customization popup is missing.');
assert(manifest.content_scripts.some(({ js }) => js.includes('settings.js')), 'Review settings script is missing.');
assert(read('extension/icons/icon128.png').equals(read('docs/readme-logo.png')), 'Extension and README logos differ.');

const required = [
  'settings.html', 'settings.js', 'settings-popup.js', 'settings.css',
  'offscreen.html', 'offscreen.js', 'data/book.json', 'vendor/chess.js',
  'vendor/stockfish/stockfish-19-lite-single.js', 'vendor/stockfish/stockfish-19-lite-single.wasm',
  manifest.background.service_worker, ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon), ...manifest.content_scripts.flatMap(({ js }) => js),
];
for (const file of new Set(required)) {
  assert(statSync(new URL(`extension/${file}`, root)).isFile(), `Missing release file: ${file}`);
}

console.log(`Release ${manifest.version} passed checks against published version ${published}.`);
