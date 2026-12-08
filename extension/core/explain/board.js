// Board geometry, safety, exchange, and piece-threat primitives for the coach explainer.
import { Chess } from '../../vendor/chess.js';
import { exchangeGain } from '../exchange.js';

export const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
export const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const RAYS = { b: DIAG, r: ORTH, q: [...DIAG, ...ORTH] };

export function toMoveObj(uci) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}

export function sqName(file, rankIdx) {
  return String.fromCharCode(97 + file) + String(8 - rankIdx);
}

export function scoreToCp(score) {
  if (!score) return null;
  if ('mate' in score) return score.mate > 0 ? 10000 : -10000;
  return score.cp;
}

/** True if `sq` (occupied by the side that just moved) can be captured profitably or for free. */
export function isHangingAfter(chessAfter, sq) {
  try {
    const piece = chessAfter.get(sq);
    if (!piece) return false;
    const caps = chessAfter.moves({ verbose: true }).filter((x) => x.to === sq && x.captured);
    if (!caps.length) return false;
    // Lower-value attacker can take profitably
    if (caps.some((x) => VAL[x.piece] < VAL[piece.type])) return true;
    // Otherwise check if `sq` is undefended after the cheapest capture
    caps.sort((a, b) => VAL[a.piece] - VAL[b.piece]);
    const c2 = new Chess(chessAfter.fen());
    c2.move({ from: caps[0].from, to: caps[0].to, promotion: caps[0].promotion });
    return !c2.moves({ verbose: true }).some((x) => x.to === sq && x.captured);
  } catch { return false; }
}

/** True if the side to move in `chess` has NO legal recapture after capturing on `move.to`. */
export function isUndefendedCapture(probe, move) {
  try {
    const after = new Chess(probe.fen());
    const cap = after.move({ from: move.from, to: move.to, promotion: move.promotion });
    if (!cap) return false;
    return !after.moves({ verbose: true }).some((x) => x.to === cap.to && x.captured);
  } catch { return false; }
}

/** True if `sq` (occupied by `sideColor`) is defended by a friendly pawn. */
export function isDefendedByPawn(board, sq, sideColor) {
  const f = sq.charCodeAt(0) - 97;
  const r = 8 - Number(sq[1]);
  const pr = sideColor === 'w' ? r + 1 : r - 1;
  if (pr < 0 || pr > 7) return false;
  for (const df of [-1, 1]) {
    const pf = f + df;
    if (pf < 0 || pf > 7) continue;
    const p = board[pr][pf];
    if (p && p.color === sideColor && p.type === 'p') return true;
  }
  return false;
}

/** Fast geometric check: true if `sq` is defended by another piece of `sideColor` on `board` (immune to check-masking). */
export function isSquareDefendedBy(board, sq, sideColor) {
  const f0 = sq.charCodeAt(0) - 97;
  const r0 = 8 - Number(sq[1]);
  // Pawns
  const pr = sideColor === 'w' ? r0 + 1 : r0 - 1;
  if (pr >= 0 && pr <= 7) {
    for (const df of [-1, 1]) {
      const pf = f0 + df;
      if (pf >= 0 && pf <= 7) {
        const p = board[pr][pf];
        if (p && p.color === sideColor && p.type === 'p') return true;
      }
    }
  }
  // Knights
  for (const [df, dr] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) {
    const f = f0 + df, r = r0 + dr;
    if (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const p = board[r][f];
      if (p && p.color === sideColor && p.type === 'n') return true;
    }
  }
  // King
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (df === 0 && dr === 0) continue;
      const f = f0 + df, r = r0 + dr;
      if (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
        const p = board[r][f];
        if (p && p.color === sideColor && p.type === 'k') return true;
      }
    }
  }
  // Diagonal sliders (bishop / queen)
  for (const [df, dr] of DIAG) {
    for (let step = 1; step < 8; step++) {
      const f = f0 + df * step, r = r0 + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      const p = board[r][f];
      if (!p) continue;
      if (p.color === sideColor && (p.type === 'b' || p.type === 'q')) return true;
      break;
    }
  }
  // Orthogonal sliders (rook / queen)
  for (const [df, dr] of ORTH) {
    for (let step = 1; step < 8; step++) {
      const f = f0 + df * step, r = r0 + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      const p = board[r][f];
      if (!p) continue;
      if (p.color === sideColor && (p.type === 'r' || p.type === 'q')) return true;
      break;
    }
  }
  return false;
}

// ---------------- Tier 1: Concrete Tactical Motifs ----------------

export function netCaptureValue(move) {
  return move?.captured ? VAL[move.captured] - exchangeGain(new Chess(move.after), move.to) : 0;
}

export function moveOnBoard(fen, uci) {
  try {
    return new Chess(fen).move(toMoveObj(uci));
  } catch { return null; }
}
