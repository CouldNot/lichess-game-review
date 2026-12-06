// Dumps one row per marked move (chess.com label, mover's rating, our engine numbers) for analysis.
import fs from 'node:fs';
import { preparePlies, classificationInput } from '../extension/core/analyze.js';
import { expectedPoints } from '../extension/core/winprob.js';
import { parsePgn, readJsonl } from './calib-lib.mjs';
const file = process.argv[2] || 'calibration/chesscom-reviews.jsonl';
const evals = new Map();
for (const l of fs.readFileSync(process.env.CACHE || 'calibration/cache/evals.jsonl', 'utf8').split('\n')) if (l) { const r = JSON.parse(l); evals.set(r.fen, r.lines); }
const book = JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8'));
const cpOf = (s) => ('mate' in s ? (s.mate > 0 ? 1000 : -1000) : Math.max(-1000, Math.min(1000, s.cp)));
const rows = [];
for (const g of readJsonl(file, fs)) {
  const input = classificationInput(preparePlies(parsePgn(g.pgn), book), evals);
  const truth = new Map();
  for (const m of g.marked_moves) { const mm = /^(\d+)(\.\.\.|\.)/.exec(m.move); truth.set(2 * Number(mm[1]) - (mm[2] === '.' ? 1 : 0), m.label); }
  for (const p of input) {
    if (p.legalMoves === 1) continue;
    const isTop = p.uci === p.best.uci;
    const played = isTop ? p.best.score : p.played;
    rows.push({ url: g.url, tc: g.time_control, ply: p.ply, san: p.san, side: p.color, rating: g[p.color].rating, label: truth.get(p.ply) ?? null,
      cpBest: cpOf(p.best.score), cpPlayed: cpOf(played), cpSecond: p.second ? cpOf(p.second.score) : null, isTop, book: p.book,
      lossEp: expectedPoints(p.best.score) - expectedPoints(played), material: p.playedMaterial, sacrifice: p.sacrifice,
      bestRaw: p.best.score, playedRaw: played, secondRaw: p.second?.score ?? null,
      captured: p.captured, to: p.to, check: /[+#]/.test(p.san), legal: p.legalMoves });
  }
}
fs.writeFileSync(process.argv[3] || 'calibration/cache/moves.json', JSON.stringify(rows));
console.log(rows.length, 'moves');
