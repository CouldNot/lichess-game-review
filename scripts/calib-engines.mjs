// Three-way comparison on games reviewed by chess.com with both engines: Torch Human
// (calibration/chesscom-evals.jsonl), Stockfish (calibration/chesscom-evals-stockfish.jsonl), and ours.
import fs from 'node:fs';
import { Chess } from 'chess.js';
import { CLASSIFY } from '../extension/core/config.js';
import { preparePlies, classificationInput, labelPlies } from '../extension/core/analyze.js';
import { parsePgn, readJsonl } from './calib-lib.mjs';
import { parseEvals } from './calib-evals.mjs';

const evals = new Map();
for (const l of fs.readFileSync(process.env.CACHE || 'calibration/cache/evals.jsonl', 'utf8').split('\n')) if (l) { const r = JSON.parse(l); evals.set(r.fen, r.lines); }
const book = JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8'));
const reviews = new Map(readJsonl('calibration/chesscom-reviews.jsonl', fs).map((g) => [g.url, g]));
const torch = new Map(readJsonl('calibration/chesscom-evals.jsonl', fs).map((g) => [g.url, g]));
const sf = readJsonl('calibration/chesscom-evals-stockfish.jsonl', fs);
const P = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : CLASSIFY;

const clamp = (s) => ('mate' in s ? (s.mate > 0 ? 1000 : -1000) : Math.max(-1000, Math.min(1000, s.cp)));
const d = { 'torch-sf': [], 'ours-sf': [], 'ours-torch': [] };
const agree = { 'torch=sf': 0, 'ours=sf': 0, 'ours=torch': 0, n: 0 };
for (const g of sf) {
  const meta = reviews.get(g.url), t = torch.get(g.url);
  const sans = parsePgn(meta.pgn);
  const es = parseEvals(g.moves), et = parseEvals(t.moves);
  const c = new Chess();
  const ours = sans.map((san) => { c.move(san); const e = evals.get(c.fen())?.[0]; return e ? (c.turn() === 'w' ? e.score : 'mate' in e.score ? { mate: -e.score.mate } : { cp: -e.score.cp }) : null; });
  const input = classificationInput(preparePlies(sans, book), evals).map((p) => ({ ...p, rating: meta[p.color].rating }));
  const labels = labelPlies(input, P);
  sans.forEach((_, i) => {
    const [a, b, o] = [et[i], es[i], ours[i]];
    if (a && b) d['torch-sf'].push(Math.abs(clamp(a) - clamp(b)));
    if (o && b) d['ours-sf'].push(Math.abs(clamp(o) - clamp(b)));
    if (o && a) d['ours-torch'].push(Math.abs(clamp(o) - clamp(a)));
    const [lt, ls, lo] = [t.moves[i].label, g.moves[i].label, labels[i].label];
    if (!lt || !ls) return;
    agree.n++;
    if (lt === ls) agree['torch=sf']++;
    if (lo === ls) agree['ours=sf']++;
    if (lo === lt) agree['ours=torch']++;
  });
}
const med = (x) => { const s = [...x].sort((p, q) => p - q); return s[s.length >> 1]; };
console.log('evaluation difference after each move (centipawns, clamped to +-1000):');
for (const [k, v] of Object.entries(d)) console.log(`  ${k.padEnd(11)} median ${String(med(v)).padStart(4)}   over 100: ${(100 * v.filter((x) => x > 100).length / v.length).toFixed(0).padStart(2)}%   (${v.length} moves)`);
console.log(`labels, same move (${agree.n} moves):`);
for (const k of ['torch=sf', 'ours=sf', 'ours=torch']) console.log(`  ${k.padEnd(11)} ${(100 * agree[k] / agree.n).toFixed(1)}%`);
