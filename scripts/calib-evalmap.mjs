// Fits a monotone map from our engine's evaluation to chess.com's, from the per-move evaluations in
// calibration/chesscom-evals.jsonl. Symmetric: |ours| -> |chess.com|, sign kept. Prints knots for
// CLASSIFY.evalMap. Usage: node scripts/calib-evalmap.mjs [--cache file]
import fs from 'node:fs';
import { Chess } from 'chess.js';
import { parsePgn, readJsonl } from './calib-lib.mjs';

const cache = process.env.CACHE || 'calibration/cache/evals.jsonl';
const evals = new Map();
for (const l of fs.readFileSync(cache, 'utf8').split('\n')) if (l) { const r = JSON.parse(l); evals.set(r.fen, r.lines); }
const reviews = new Map(readJsonl('calibration/chesscom-reviews.jsonl', fs).map((g) => [g.url, g]));
const pairs = [];
for (const g of readJsonl('calibration/chesscom-evals.jsonl', fs)) {
  const c = new Chess();
  parsePgn(reviews.get(g.url).pgn).forEach((san, i) => {
    c.move(san);
    const t = g.moves[i].eval;
    if (!/^[+-]?\d/.test(t)) return;
    const e = evals.get(c.fen())?.[0];
    if (!e || 'mate' in e.score) return;
    const ours = (c.turn() === 'w' ? 1 : -1) * e.score.cp;
    const cc = Math.round(Number(t) * 100);
    if (Math.sign(ours) * Math.sign(cc) >= 0) pairs.push([Math.abs(ours), Math.abs(cc)]);
  });
}
// Median chess.com value per bin of our value, then made non-decreasing (pool adjacent violators).
const edges = [0, 40, 80, 120, 160, 200, 260, 330, 420, 520, 650, 800, 1000, 1500];
let knots = [[0, 0]];
for (let b = 0; b + 1 < edges.length; b++) {
  const s = pairs.filter(([o]) => o >= edges[b] && o < edges[b + 1]);
  if (s.length < 8) continue;
  const os = s.map((p) => p[0]).sort((x, y) => x - y), cs = s.map((p) => p[1]).sort((x, y) => x - y);
  knots.push([os[os.length >> 1], cs[cs.length >> 1], s.length]);
}
for (let changed = true; changed;) {
  changed = false;
  for (let i = 1; i < knots.length; i++) if (knots[i][1] < knots[i - 1][1]) { const m = Math.round((knots[i][1] + knots[i - 1][1]) / 2); knots[i - 1][1] = m; knots[i][1] = m; changed = true; }
}
console.log(`${pairs.length} pairs (same sign)`);
console.log(JSON.stringify(knots.map(([o, c]) => [o, c])));
