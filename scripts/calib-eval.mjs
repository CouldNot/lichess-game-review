// Runs the engine on every position of the games in the given JSONL files (book moves included,
// so book rules can be tuned too) and appends the results to calibration/cache/evals.jsonl.
// Resumable: positions already in the cache are skipped.
// Usage: node scripts/calib-eval.mjs calibration/chesscom-reviews.jsonl [more files] [--workers N]
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { Chess } from 'chess.js';
import { createNodePool } from '../test/node-engine.mjs';
import { ENGINE } from '../extension/core/config.js';
import { parsePgn } from './calib-lib.mjs';

const CACHE = 'calibration/cache/evals.jsonl';
const args = process.argv.slice(2);
const wi = args.indexOf('--workers');
const workers = wi >= 0 ? Number(args.splice(wi, 2)[1]) : 4;
const cached = new Set();
if (existsSync(CACHE)) for (const l of readFileSync(CACHE, 'utf8').split('\n')) if (l) cached.add(JSON.parse(l).fen);

const todo = [];
for (const file of args) for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
  const g = JSON.parse(line);
  const chess = new Chess();
  for (const san of parsePgn(g.pgn)) {
    const fen = chess.fen();
    if (!cached.has(fen)) { cached.add(fen); todo.push(fen); }
    chess.move(san);
  }
  const fen = chess.fen();
  if (!chess.isGameOver() && !cached.has(fen)) { cached.add(fen); todo.push(fen); }
}
console.log(`${todo.length} positions to search (${ENGINE.nodes} nodes each, ${workers} workers)`);
const pool = await createNodePool(workers);
const t0 = Date.now();
const BATCH = 200;
for (let i = 0; i < todo.length; i += BATCH) {
  const batch = todo.slice(i, i + BATCH);
  const res = await pool.evaluate(batch);
  appendFileSync(CACHE, batch.map((fen) => JSON.stringify({ fen, nodes: ENGINE.nodes, lines: res.get(fen) })).join('\n') + '\n');
  const done = Math.min(i + BATCH, todo.length), s = (Date.now() - t0) / 1000;
  console.log(`${done}/${todo.length}  ${s.toFixed(0)}s  eta ${((todo.length - done) * s / done / 60).toFixed(1)} min`);
}
pool.terminate();
