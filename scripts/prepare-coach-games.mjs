// Evaluate an independent PGN cohort with the extension's local Stockfish settings.
// Usage: node scripts/prepare-coach-games.mjs cohort.pgn /tmp/cohort.json
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import { Chess } from '../extension/vendor/chess.js';
import { preparePlies, positionsToSearch } from '../extension/core/analyze.js';
import { createNodePool } from '../test/node-engine.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Pass a PGN input path and a JSON output path');
const book = JSON.parse(fs.readFileSync(new URL('../extension/data/book.json', import.meta.url)));
const games = [];
const fens = new Set();
const signatures = new Set();
for (const pgn of fs.readFileSync(input, 'utf8').split(/(?=^\[Event )/m).map((game) => game.trim()).filter(Boolean)) {
  const chess = new Chess();
  chess.loadPgn(pgn.replace(/\{[^}]*\}/g, ' '));
  const headers = chess.getHeaders();
  if (headers.SetUp === '1' || (headers.Variant && headers.Variant !== 'Standard')) continue;
  const sans = chess.history();
  const signature = sans.join(' ');
  if (!sans.length || signatures.has(signature)) continue;
  signatures.add(signature);
  const id = headers.GameId ?? headers.Site?.match(/lichess\.org\/(?:game\/)?([\w]{8})(?:\/|$)/)?.[1]
    ?? `${headers.White ?? 'White'}-${headers.Black ?? 'Black'}-${headers.Date ?? games.length}-${games.length}`;
  const ratings = [headers.WhiteElo, headers.BlackElo].map(Number).filter((rank) => rank > 0);
  games.push({ id, sans, ratings });
  for (const fen of positionsToSearch(preparePlies(sans, book))) fens.add(fen);
}
if (!games.length) throw new Error('The PGN contains no standard games from the starting position');
console.log(`Evaluating ${fens.size} positions from ${games.length} independent games.`);
const pool = await createNodePool(Math.min(availableParallelism(), 8));
try {
  const evals = await pool.evaluate([...fens], (count) => {
    if (count % 500 === 0) console.log(`Evaluated ${count} of ${fens.size} positions.`);
  });
  fs.writeFileSync(output, JSON.stringify({ games, evals: [...evals] }));
} finally {
  pool.terminate();
}
