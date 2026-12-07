// Compare observed Chess.com choices with the local extension on controlled positions.
// Usage: node calibration/replay-coach-contrasts.mjs <cases.jsonl> [candidate-directory]
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Chess } from '../extension/vendor/chess.js';
import { createNodePool } from '../test/node-engine.mjs';

const [file, directory = '.'] = process.argv.slice(2);
if (!file) throw new Error('Pass a JSONL file containing fenBefore, san, and the observed review');
const root = path.resolve(directory);
const load = (file) => import(pathToFileURL(path.join(root, file)));
const { labelPlies, classificationInput, newSacrifice } = await load('extension/core/analyze.js');
const { CONFIG_VERSION, MATERIAL } = await load('extension/core/config.js');

const cases = (await fs.readFile(file, 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
if (!cases.length) throw new Error('The input must contain at least one position');
const positions = cases.map(({ fenBefore, san, ply = 1 }) => {
  const chess = new Chess(fenBefore);
  const legalMoves = chess.moves().length;
  const move = chess.move(san);
  const fenAfter = chess.fen();
  return {
    ply, color: move.color === 'w' ? 'white' : 'black', san: move.san, uci: move.lan,
    to: move.to, captured: Boolean(move.captured), legalMoves, book: false,
    fenBefore, fenAfter,
    terminal: chess.isCheckmate() ? 'mate' : chess.isStalemate() || chess.isInsufficientMaterial() ? 'draw' : null,
    sacrifice: chess.isGameOver() ? 0 : newSacrifice(fenBefore, fenAfter, move, MATERIAL.values[move.captured] ?? 0),
  };
});
const fens = [...new Set(positions.flatMap((p) => [p.fenBefore, p.fenAfter]))];
const engine = await createNodePool(Math.min(fens.length, 4));
try {
  const evals = await engine.evaluate(fens);
  for (const [i, position] of positions.entries()) {
    const { bestSan, replySan, label, explanation } = labelPlies(classificationInput([position], evals))[0];
    const { fenBefore, san, ...reference } = cases[i];
    console.log(JSON.stringify({ fenBefore, san, reference, local: { version: CONFIG_VERSION, bestSan, replySan, label, explanation } }));
  }
} finally {
  engine.terminate();
}
