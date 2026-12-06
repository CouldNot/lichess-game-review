// Runs the full pipeline in Node on a lichess-export-style JSON file and prints the labels.
// Usage: node scripts/review-game.mjs test/fixtures/reference-game.json [workers]
import { readFileSync } from 'node:fs';
import { analyzeGame } from '../extension/core/analyze.js';
import { chessComRating } from '../extension/core/rating.js';
import { createNodePool } from '../test/node-engine.mjs';

const game = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const book = JSON.parse(readFileSync(new URL('../extension/data/book.json', import.meta.url)));
const pool = await createNodePool(Number(process.argv[3]) || 4);
const t0 = Date.now();
// Fixtures from chess.com carry chess.com ratings already; pass --lichess to convert lichess ratings.
const toCc = process.argv.includes('--lichess') ? (r) => chessComRating(r, game.speed) : (r) => r;
const ratings = { white: toCc(game.players?.white?.rating), black: toCc(game.players?.black?.rating) };
const review = await analyzeGame({ sans: game.moves.split(' '), book, evaluate: pool.evaluate, ratings });
const ms = Date.now() - t0;
pool.terminate();
for (const p of review.plies) {
  const ref = game.chessCom?.[p.ply];
  const mark = ref ? (ref === p.label ? ' ✓' : ` ✗ chess.com: ${ref}`) : '';
  console.log(`${String(p.ply).padStart(3)} ${p.color === 'white' ? 'W' : 'B'} ${p.san.padEnd(6)} ${p.label.padEnd(10)} loss=${p.loss.toFixed(3)} gap=${p.gap.toFixed(3)}${mark}`);
}
for (const c of ['white', 'black']) console.log(c, JSON.stringify(review.summary[c].popup), JSON.stringify(review.summary[c].counts));
console.log(`${review.positions} positions in ${ms} ms`);
