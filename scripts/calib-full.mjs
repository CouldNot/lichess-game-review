// Scores settings against the fully labelled games (calibration/chesscom-evals.jsonl): every move's
// chess.com label, not just the marked ones. Usage: node scripts/calib-full.mjs [params.json ...]
import fs from 'node:fs';
import { CLASSIFY } from '../extension/core/config.js';
import { preparePlies, classificationInput, labelPlies } from '../extension/core/analyze.js';
import { parsePgn, readJsonl } from './calib-lib.mjs';

const evals = new Map();
for (const l of fs.readFileSync(process.env.CACHE || 'calibration/cache/evals.jsonl', 'utf8').split('\n')) if (l) { const r = JSON.parse(l); evals.set(r.fen, r.lines); }
const book = JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8'));
const reviews = new Map(readJsonl('calibration/chesscom-reviews.jsonl', fs).map((g) => [g.url, g]));
const games = readJsonl('calibration/chesscom-evals.jsonl', fs).map((g) => {
  const meta = reviews.get(g.url);
  const input = classificationInput(preparePlies(parsePgn(meta.pgn), book), evals).map((p) => ({ ...p, rating: meta[p.color].rating }));
  return { input, truth: g.moves.map((m) => m.label) };
});

export function scoreFull(P) {
  let ok = 0, n = 0; const conf = {};
  for (const g of games) {
    labelPlies(g.input, P).forEach((p, i) => {
      const t = g.truth[i]; if (!t) return;
      n++; if (p.label === t) ok++; else conf[`${t} -> ${p.label}`] = (conf[`${t} -> ${p.label}`] || 0) + 1;
    });
  }
  return { agree: ok / n, n, conf };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sets = process.argv.slice(2).length ? process.argv.slice(2) : [null];
  for (const f of sets) {
    const P = f ? JSON.parse(fs.readFileSync(f, 'utf8')) : CLASSIFY;
    for (const carry of [false, true]) {
      const s = scoreFull({ ...P, carry });
      console.log(`${f ?? 'config.js'} carry=${carry}: ${(100 * s.agree).toFixed(1)}% of ${s.n} moves match`);
    }
  }
}
