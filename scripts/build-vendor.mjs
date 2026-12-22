// Copies third-party runtime files into extension/vendor so the folder can be loaded unpacked.
import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const vendor = join(root, 'extension', 'vendor');
mkdirSync(join(vendor, 'stockfish'), { recursive: true });

const sfBin = join(dirname(require.resolve('stockfish/package.json')), 'bin');
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  cpSync(join(sfBin, f), join(vendor, 'stockfish', f));
}
cpSync(join(dirname(require.resolve('stockfish/package.json')), 'Copying.txt'), join(vendor, 'stockfish', 'COPYING.txt'));

const chessDir = dirname(require.resolve('chess.js/package.json'));
cpSync(join(chessDir, 'dist', 'esm', 'chess.js'), join(vendor, 'chess.js'));
cpSync(join(chessDir, 'LICENSE'), join(vendor, 'chess.js.LICENSE'));

console.log('vendor files copied to', vendor);
