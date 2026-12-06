// Analysis pipeline, independent of how the engine is run (browser workers or Node processes).
import { Chess } from '../vendor/chess.js';
import { classifyPlies } from './classify.js';
import { countLabels, popupCounters } from './counters.js';
import { positionKey } from './position.js';
import { negate } from './winprob.js';
import { CONFIG_VERSION, ENGINE, MATERIAL } from './config.js';

/** Material balance in pawns from `color`'s point of view ('w' or 'b'). */
export function materialBalance(fen, color) {
  let total = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = MATERIAL.values[ch.toLowerCase()];
    if (v === undefined) continue;
    total += (ch === ch.toUpperCase() ? 1 : -1) * v;
  }
  return color === 'w' ? total : -total;
}

/**
 * Follow an engine line from `fen` and return `color`'s material balance at the first quiet
 * point: after at least the first reply, where the next move in the line is not a capture
 * (so an exchange in progress is counted whole). Gives up at MATERIAL.plies half-moves and
 * uses the balance there; deeper parts of a fixed-node line are too unreliable.
 */
export function settledBalance(fen, pv, color) {
  const chess = new Chess(fen);
  const moves = (pv || []).slice(0, MATERIAL.plies);
  for (let k = 0; k < moves.length; k++) {
    try { chess.move({ from: moves[k].slice(0, 2), to: moves[k].slice(2, 4), promotion: moves[k][4] }); }
    catch { break; }
    const next = moves[k + 1];
    const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
    if (k >= 1 && !nextIsCapture) break;
  }
  return materialBalance(chess.fen(), color);
}

/** Replay SAN moves; record what classification needs for each ply. */
export function preparePlies(sans, book) {
  const chess = new Chess();
  return sans.map((san, i) => {
    const fenBefore = chess.fen();
    const legalMoves = chess.moves().length;
    const m = chess.move(san);
    const fenAfter = chess.fen();
    return {
      ply: i + 1,
      color: m.color === 'w' ? 'white' : 'black',
      san: m.san,
      uci: m.from + m.to + (m.promotion || ''),
      to: m.to,
      captured: Boolean(m.captured),
      legalMoves,
      book: Object.hasOwn(book, positionKey(fenAfter)),
      fenBefore,
      fenAfter,
      terminal: chess.isCheckmate() ? 'mate' : (chess.isStalemate() || chess.isInsufficientMaterial()) ? 'draw' : null,
    };
  });
}

/**
 * Positions the engine must search: the position before every non-book, non-forced move
 * (best and 2nd-best) and the position after it (score of the played move). Book moves
 * need nothing for the counters.
 */
export function positionsToSearch(prepared) {
  const fens = new Set();
  for (const p of prepared) {
    if (p.book || p.legalMoves === 1) continue;
    fens.add(p.fenBefore);
    if (!p.terminal) fens.add(p.fenAfter);
  }
  return [...fens];
}

/** evals: Map fen -> [{uci, score}, ...] (MultiPV lines, side-to-move POV). */
export function buildReview(prepared, evals) {
  const input = prepared.map((p) => {
    const before = evals.get(p.fenBefore);
    const after = evals.get(p.fenAfter);
    const me = p.color === 'white' ? 'w' : 'b';
    const base = materialBalance(p.fenBefore, me);
    return {
      ...p,
      best: before?.[0],
      second: before?.[1],
      // material the mover ends up with vs. before the move: after the played move and the
      // opponent's best reply line, and along the engine's best line instead
      playedMaterial: after ? settledBalance(p.fenAfter, after[0].pv, me) - base
        : materialBalance(p.fenAfter, me) - base,
      bestMaterial: before?.[0] ? settledBalance(p.fenBefore, before[0].pv, me) - base : 0,
      played: p.terminal === 'mate' ? { mate: 1 }
        : p.terminal === 'draw' ? { cp: 0 }
        : after ? negate(after[0].score) : undefined,
    };
  });
  const labels = classifyPlies(input);
  return input.map((p, i) => ({
    ply: p.ply, color: p.color, san: p.san, uci: p.uci,
    best: p.best ? p.best.uci : null,
    label: labels[i].label,
    loss: round(labels[i].loss),
    gap: round(labels[i].gap),
  }));
}

function round(x) { return Math.round(x * 1e4) / 1e4; }

/**
 * @param {{sans:string[], book:object, evaluate:(fens:string[], onDone:(n:number)=>void)=>Promise<Map>,
 *          onProgress?:(done:number,total:number)=>void}} args
 */
export async function analyzeGame({ sans, book, evaluate, onProgress = () => {} }) {
  const prepared = preparePlies(sans, book);
  const fens = positionsToSearch(prepared);
  onProgress(0, fens.length);
  const evals = await evaluate(fens, (done) => onProgress(done, fens.length));
  const plies = buildReview(prepared, evals);
  const summary = {};
  for (const color of ['white', 'black']) {
    const counts = countLabels(plies.filter((p) => p.color === color).map((p) => p.label));
    summary[color] = { counts, popup: popupCounters(counts) };
  }
  return { configVersion: CONFIG_VERSION, engine: { ...ENGINE }, positions: fens.length, plies, summary };
}
