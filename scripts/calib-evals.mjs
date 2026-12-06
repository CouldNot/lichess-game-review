// Compares chess.com's per-move evaluations and labels (calibration/chesscom-evals.jsonl) with
// (a) labels computed from chess.com's own evaluations and (b) our engine's evaluations.
import fs from 'node:fs';
import { Chess } from 'chess.js';
import { parsePgn, readJsonl } from './calib-lib.mjs';

const evals = new Map();
for (const l of fs.readFileSync(process.env.CACHE || 'calibration/cache/evals.jsonl', 'utf8').split('\n')) if (l) { const r = JSON.parse(l); evals.set(r.fen, r.lines); }
const reviews = new Map(readJsonl('calibration/chesscom-reviews.jsonl', fs).map((g) => [g.url, g]));
const isMain = import.meta.url === `file://${process.argv[1]}`;
export const kArg = isMain && process.argv[2] ? JSON.parse(process.argv[2]) : { winK: 0.0057, perK: 0.4 };

// chess.com eval text -> {cp} or {mate}, from White's point of view. Mate has no sign on chess.com:
// the mating side is the one that was ahead in the previous evaluation.
export function parseEvals(moves) {
  let prev = { cp: 20 };
  return moves.map((m) => {
    const t = m.eval.trim();
    let s = null;
    if (/^-?M\d+$/.test(t)) {
      const n = Number(t.replace(/^-?M/, ''));
      const whiteAhead = 'mate' in prev ? prev.mate > 0 : prev.cp >= 0;
      s = { mate: t.startsWith('-') ? -n : whiteAhead ? n : -n };
    } else if (t !== '') s = { cp: Math.round(Number(t) * 100) };
    if (s) prev = s;
    return s;
  });
}
if (import.meta.url === `file://${process.argv[1]}`) {
const kFor = (rating) => kArg.winK * Math.exp(kArg.perK * (rating - 1500) / 1000);
const ep = (s, k) => ('mate' in s ? (s.mate > 0 ? 1 : 0) : 1 / (1 + Math.exp(-k * Math.max(-1000, Math.min(1000, s.cp)))));
const flip = (s) => ('mate' in s ? { mate: -s.mate } : { cp: -s.cp });
const byLoss = (loss) => (loss <= 0 ? 'best' : loss <= 0.02 ? 'excellent' : loss <= 0.05 ? 'good' : loss <= 0.10 ? 'inaccuracy' : loss <= 0.20 ? 'mistake' : 'blunder');
const PLAIN = new Set(['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder']);

const conf = {}, agree = { cc: 0, ours: 0, n: 0 };
const diffs = [];
for (const g of readJsonl('calibration/chesscom-evals.jsonl', fs)) {
  const meta = reviews.get(g.url);
  const sans = parsePgn(meta.pgn);
  if (sans.length !== g.moves.length) console.log('length mismatch', g.url, sans.length, g.moves.length);
  const cc = parseEvals(g.moves);
  const chess = new Chess();
  let ccPrev = { cp: 20 };  // chess.com's start-position eval is about +0.2
  sans.forEach((san, i) => {
    const before = chess.fen();
    chess.move(san);
    const after = chess.fen();
    const mover = i % 2 ? 'black' : 'white';
    const sgn = (s) => (mover === 'white' ? s : flip(s));
    const k = kFor(meta[mover].rating);
    const label = g.moves[i].label;
    const ccAfter = cc[i];
    // our engine: eval of the position after the move, side to move's POV -> White POV
    const oursAfterLine = evals.get(after)?.[0]?.score;
    const ourBefore = evals.get(before)?.[0]?.score;
    if (ccAfter && oursAfterLine && !('mate' in ccAfter) && !('mate' in oursAfterLine)) {
      const oursWhite = chess.turn() === 'w' ? oursAfterLine.cp : -oursAfterLine.cp;
      diffs.push(Math.abs(Math.max(-1000, Math.min(1000, oursWhite)) - Math.max(-1000, Math.min(1000, ccAfter.cp))));
    }
    if (ccAfter && PLAIN.has(label)) {
      const lossCc = ep(sgn(ccPrev), k) - ep(sgn(ccAfter), k);
      const predCc = byLoss(Math.round(lossCc * 1000) / 1000);
      let predOurs = null;
      if (ourBefore && oursAfterLine) {
        const lossOurs = ep(ourBefore, k) - ep(flip(oursAfterLine), k);
        predOurs = byLoss(Math.round(lossOurs * 1000) / 1000);
      }
      agree.n++; if (predCc === label) agree.cc++; if (predOurs === label) agree.ours++;
      const key = `${label} -> ${predCc}`; conf[key] = (conf[key] || 0) + 1;
    }
    if (ccAfter) ccPrev = ccAfter;
  });
}
diffs.sort((a, b) => a - b);
const q = (p) => diffs[Math.floor(p * (diffs.length - 1))];
console.log(`our engine vs chess.com, |difference| of the eval after each move (cp, both clamped to ±1000):`);
console.log(`  median ${q(0.5)}, 75th ${q(0.75)}, 90th ${q(0.9)}; within 30 cp: ${(100 * diffs.filter((d) => d <= 30).length / diffs.length).toFixed(0)}%, over 100 cp: ${(100 * diffs.filter((d) => d > 100).length / diffs.length).toFixed(0)}%  (${diffs.length} moves)`);
console.log(`plain labels (best..blunder) reproduced by the published cut-offs: with chess.com's evals ${(100 * agree.cc / agree.n).toFixed(1)}%, with ours ${(100 * agree.ours / agree.n).toFixed(1)}%  (${agree.n} moves, k=${JSON.stringify(kArg)})`);
console.log('disagreements using chess.com evals (chess.com label -> cut-off label):');
Object.entries(conf).filter(([k]) => k.split(' -> ')[0] !== k.split(' -> ')[1]).sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`));
}
