// Replay cached evaluations without starting Stockfish. With --input, replay only
// the selected previously classified positions and keep their stable corpus keys.
// Pass --corpus=/tmp/fresh.json to replay a cohort from prepare-coach-games.mjs.
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { classificationInput, labelPlies } from '../extension/core/analyze.js';
import { explainMoveDebug } from '../extension/core/explain.js';
import { arrowForPly } from '../extension/core/keymoments.js';
import { loadCorpus, prepareCachedPlies } from './coach-corpus.mjs';

function phaseOf({ fenBefore, ply }) {
  const material = fenBefore.split(' ')[0].match(/[rbnq]/gi) ?? [];
  if (material.length <= 4 || !material.some((piece) => piece.toLowerCase() === 'q')) return 'endgame';
  return ply <= 20 ? 'opening' : 'middlegame';
}

function explain({ key, ratings, args }) {
  const { primary, secondary, candidates, text, visuals, bestPreview } = explainMoveDebug(args, { includeVisuals: true });
  const arrow = arrowForPly({ ...args, best: args.bestUci, reply: args.replyUci, explainBranch: primary?.branch });
  // Repeated prepositions can be grammatical. Surface them for review without calling them violations.
  const repeatedPrepositions = [...text.matchAll(/\b(by|with|to)\b[^.!?]{1,35}\b\1\b/gi)].map((match) => match[0]);
  return { key, ratings, args, phase: phaseOf(args), primary, secondary, text, arrow, visuals, bestPreview, repeatedPrepositions,
    candidates: [...new Set(candidates.map(({ id }) => id))] };
}

if (!isMainThread) {
  const { games, book, evals, positions } = workerData;
  const rows = positions ?? games.flatMap((game) => {
    const prepared = prepareCachedPlies(game, book, evals);
    if (!prepared) return [];
    return labelPlies(classificationInput(prepared, evals), undefined, { lazyExplanations: true })
      .map(({ explainArgs: args }) => ({ key: `${game.id}/${args.ply}`, ratings: game.ratings, args }));
  });
  parentPort.postMessage(rows.map(explain));
} else {
  const started = performance.now();
  const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const input = option('input');
  const output = option('output');
  if (!output) throw new Error('Pass --output=/path/to/sweep.json');
  const data = input ? { positions: JSON.parse(fs.readFileSync(input, 'utf8')) } : {
    ...loadCorpus(option('corpus')), book: JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8')),
  };
  const source = data.positions ?? data.games;
  const workers = Math.min(availableParallelism(), 8, Math.max(1, source.length));
  const buckets = Array.from({ length: workers }, () => []);
  source.forEach((row, index) => buckets[index % workers].push(row));
  const results = await Promise.all(buckets.map((bucket) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: input ? { positions: bucket } : { ...data, games: bucket } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  const rows = results.flat().sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  fs.writeFileSync(output, JSON.stringify(rows) + '\n');
  const counts = (fn) => {
    const totals = new Map();
    for (const row of rows) {
      const key = fn(row);
      totals.set(key, (totals.get(key) ?? 0) + 1);
    }
    return Object.fromEntries(totals);
  };
  console.log(JSON.stringify({ plies: rows.length, seconds: Math.round(performance.now() - started) / 1000,
    labels: counts((row) => row.args.label), labelPhases: counts((row) => `${row.args.label}/${row.phase}`),
    repeatedPrepositionCandidates: rows.filter((row) => row.repeatedPrepositions.length).length,
    phases: counts((row) => row.phase), primary: counts((row) => row.primary?.id ?? 'fallback'),
    pairs: counts((row) => row.secondary ? `${row.primary.id}+${row.secondary.id}` : 'single') }, null, 2));
}
