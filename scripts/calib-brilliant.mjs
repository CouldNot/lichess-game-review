// Brilliant diagnostics: per-move comparison of our Brilliant rule with chess.com's Brilliants.
//   node scripts/calib-brilliant.mjs [file] [params.json]
import fs from 'node:fs';
import { CLASSIFY } from '../extension/core/config.js';
import { preparePlies, classificationInput, labelPlies } from '../extension/core/analyze.js';
import { expectedPoints, mapScore } from '../extension/core/winprob.js';
import { parsePgn, readJsonl } from './calib-lib.mjs';
import { Chess } from '../extension/vendor/chess.js';
import { MATERIAL } from '../extension/core/config.js';

// static exchange on one square, side to move captures (same as analyze.js)
function exchangeGain(chess, square) {
  const captures = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!captures.length) return 0;
  const value = (p) => (p === 'k' ? 100 : MATERIAL.values[p]);
  captures.sort((a, b) => value(a.piece) - value(b.piece));
  chess.move(captures[0]);
  const gain = MATERIAL.values[captures[0].captured] - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}
// most the side NOT to move in `fen`... computed with `color` = owner of the pieces, opponent to move
function hanging(fen, color) {
  let chess;
  try { chess = new Chess(fen); } catch { return 0; }
  let most = 0;
  for (const row of chess.board()) for (const sq of row) {
    if (!sq || sq.color !== color || sq.type === 'p' || sq.type === 'k') continue;
    most = Math.max(most, exchangeGain(chess, sq.square));
  }
  return most;
}
// the position with the other side to move (null move); null if the side to move is in check
function nullMove(fen) {
  const f = fen.split(' ');
  const c = new Chess(fen);
  if (c.inCheck()) return null;
  f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-';
  return f.join(' ');
}

const pos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const file = pos[0] || 'calibration/chesscom-reviews.jsonl';
const P = pos[1] ? JSON.parse(fs.readFileSync(pos[1], 'utf8')) : CLASSIFY;
const evals = new Map();
for (const l of fs.readFileSync(process.env.CACHE || 'calibration/cache/evals.jsonl', 'utf8').split('\n')) if (l) { const r = JSON.parse(l); evals.set(r.fen, r.lines); }
const book = JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8'));

const rows = [];
for (const g of readJsonl(file, fs)) {
  const input = classificationInput(preparePlies(parsePgn(g.pgn), book), evals).map((p) => ({ ...p, rating: g[p.color].rating }));
  const labels = labelPlies(input, P);
  const truth = new Map();
  for (const m of g.marked_moves) { const mm = /^(\d+)(\.\.\.|\.)/.exec(m.move); truth.set(2 * Number(mm[1]) - (mm[2] === '.' ? 1 : 0), m.label); }
  input.forEach((p, i) => {
    if (p.legalMoves === 1 || !p.best) return;
    const k = P.winK * Math.exp((P.winKPerKRating ?? 0) * ((p.rating ?? P.refRating) - P.refRating) / 1000);
    const ep = (s) => expectedPoints(mapScore(s, P.evalMap), k);
    const isTop = p.uci === p.best.uci;
    const played = isTop ? p.best.score : p.played;
    rows.push({
      url: g.url, ply: p.ply, san: p.san, rating: p.rating, theirs: truth.get(p.ply) ?? null, ours: labels[i].label,
      isTop, loss: +(ep(p.best.score) - ep(played)).toFixed(3), epPlayed: +ep(played).toFixed(3),
      epSecond: p.second ? +ep(p.second.score).toFixed(3) : null, sacrifice: p.sacrifice, material: p.playedMaterial,
      piece: /^[NBRQK]/.test(p.san) ? p.san[0] : 'P', captured: p.captured, prevLabel: i ? labels[i - 1].label : null,
      prevTheirs: truth.get(p.ply - 1) ?? null, book: p.book,
      ...(() => {
        const me = p.color === 'white' ? 'w' : 'b';
        const nb = nullMove(p.fenBefore);
        const before = nb ? hanging(nb, me) : 0;  // already en prise before the move
        const chess = new Chess(p.fenAfter);
        const capVal = p.captured ? MATERIAL.values[new Chess(p.fenBefore).get(p.to)?.type ?? 'p'] ?? 1 : 0;
        const moved = chess.isGameOver() ? 0 : exchangeGain(chess, p.to) - capVal;  // the moved piece itself
        return { hangBefore: before, movedSac: moved };
      })(),
    });
  });
}
fs.writeFileSync(process.env.OUT || 'calibration/cache/brilliant-rows.json', JSON.stringify(rows));
const tp = rows.filter((r) => r.theirs === 'brilliant' && r.ours === 'brilliant');
const fn = rows.filter((r) => r.theirs === 'brilliant' && r.ours !== 'brilliant');
const fp = rows.filter((r) => r.theirs !== 'brilliant' && r.ours === 'brilliant');
console.log(`${file}: chess.com ${tp.length + fn.length}, ours ${tp.length + fp.length}, both ${tp.length}`);
const show = (name, xs) => { console.log(`\n-- ${name} (${xs.length})`); for (const r of xs) console.log(JSON.stringify({ san: r.san, ply: r.ply, ours: r.ours, theirs: r.theirs, top: r.isTop, loss: r.loss, epP: r.epPlayed, ep2: r.epSecond, sac: r.sacrifice, hb: r.hangBefore, mv: r.movedSac, mat: r.material, pc: r.piece, rt: r.rating })); };
if (process.argv.includes('--list')) { show('missed (chess.com Brilliant, ours not)', fn); show('extra (ours Brilliant, chess.com not)', fp); show('both', tp); }
